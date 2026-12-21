import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildTicketMessageBeforeFilter,
  compareTicketMessagesChronological,
  countTicketMessagesInSupabase,
  encodeTicketMessageCursor,
  getTicketMessagesPaginatedFromSupabase,
  parseTicketMessageCursor,
  updateWorkOrderChatCountMonotonicInSupabase,
  updateWorkOrderInSupabase
} from '../server/supabaseAdapter.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  computeSendTicketMessageReconciliation,
  createProcessedChatMessageLedger,
  getAuthoritativeChatMessageCount,
  resolvePaginationBeforeTarget
} from '../src/components/chat/liveChatStateHelpers.ts';
import type { Ticket, TicketMessage } from '../src/types/index.ts';

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: overrides.id ?? 'wo-race-1',
    woNumber: overrides.woNumber ?? 'WO-RACE-001',
    customerName: overrides.customerName ?? 'Pelanggan Test',
    chatMessagesCount: overrides.chatMessagesCount ?? 10,
    ...overrides
  } as Ticket;
}

function makeMsg(id: string, timestamp: string, overrides: Partial<TicketMessage> = {}): TicketMessage {
  return {
    id,
    ticketId: overrides.ticketId ?? 'wo-race-1',
    woNumber: overrides.woNumber ?? 'WO-RACE-001',
    senderId: overrides.senderId ?? 'u-1',
    senderName: overrides.senderName ?? 'Tester',
    senderRole: overrides.senderRole ?? 'installer',
    text: overrides.text ?? `msg ${id}`,
    attachments: overrides.attachments ?? [],
    timestamp,
    ...overrides
  };
}

function unquotePostgrestVal(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1);
  }
  return s;
}

function splitTopLevelCommas(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuotes = false;
  let cur = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '"' && expr[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      cur += ch;
    } else if (!inQuotes && ch === '(') {
      depth += 1;
      cur += ch;
    } else if (!inQuotes && ch === ')') {
      depth -= 1;
      cur += ch;
    } else if (!inQuotes && depth === 0 && ch === ',') {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function evalSimpleCondition(row: Record<string, any>, cond: string): boolean {
  const c = cond.trim();
  if (c.startsWith('and(') && c.endsWith(')')) {
    return splitTopLevelCommas(c.slice(4, -1)).every(part => evalSimpleCondition(row, part));
  }
  const m = c.match(/^([a-z_]+)\.(eq|lt|gt|gte|lte)\.([\s\S]+)$/);
  if (!m) throw new Error(`Unsupported mock condition: ${c}`);
  const [, col, op, rawVal] = m;
  const val = unquotePostgrestVal(rawVal);
  const rowVal = String(row[col] ?? '');
  if (col === 'created_at') {
    const cmp = compareTicketMessagesChronological({ created_at: rowVal, id: '' }, { created_at: val, id: '' });
    if (op === 'eq') return cmp === 0;
    if (op === 'lt') return cmp < 0;
    if (op === 'gt') return cmp > 0;
    if (op === 'lte') return cmp <= 0;
    if (op === 'gte') return cmp >= 0;
  }
  if (op === 'eq') return rowVal === val;
  if (op === 'lt') return rowVal < val;
  if (op === 'gt') return rowVal > val;
  if (op === 'lte') return rowVal <= val;
  if (op === 'gte') return rowVal >= val;
  return false;
}

/**
 * In-memory mock implementing PostgREST semantics for both `work_orders` and `ticket_messages`.
 * NOT a real PostgreSQL database; validates query predicates and race interleaving logic only.
 */
function createDualTableMockSupabase(seed: {
  workOrders?: Array<Record<string, any>>;
  ticketMessages?: Array<Record<string, any>>;
  failCountQuery?: boolean;
  failMonotonicUpdate?: boolean;
  onBeforeWorkOrderUpdate?: (patch: Record<string, any>, filters: string[]) => Promise<void> | void;
}) {
  const workOrders = (seed.workOrders || []).map(r => ({ ...r }));
  const ticketMessages = (seed.ticketMessages || []).map(r => ({ ...r }));
  const workOrderUpdates: Array<{ patch: Record<string, any>; eq: Array<[string, any]>; lt: Array<[string, any]> }> = [];

  const client: any = {
    from(table: string) {
      if (table !== 'work_orders' && table !== 'ticket_messages') {
        throw new Error(`Unexpected table: ${table}`);
      }
      const state: {
        mode: 'select' | 'update';
        patch: Record<string, any> | null;
        isCountHead: boolean;
        eqFilters: Array<[string, any]>;
        ltFilters: Array<[string, any]>;
        orGroups: string[];
        orders: Array<{ col: string; ascending: boolean }>;
        limitVal: number | null;
        singleMode: 'none' | 'single' | 'maybeSingle';
      } = {
        mode: 'select',
        patch: null,
        isCountHead: false,
        eqFilters: [],
        ltFilters: [],
        orGroups: [],
        orders: [],
        limitVal: null,
        singleMode: 'none'
      };

      const execute = async () => {
        const rows = table === 'work_orders' ? workOrders : ticketMessages;
        if (state.isCountHead) {
          if (seed.failCountQuery) {
            return { count: null, data: null, error: { code: '57014', message: 'COUNT_FAILED_SIMULATED' } };
          }
        }
        if (state.mode === 'update' && table === 'work_orders' && state.patch) {
          const isCountOnlyUpdate =
            Object.keys(state.patch).length === 1 && 'chat_messages_count' in state.patch;
          if (seed.failMonotonicUpdate && isCountOnlyUpdate) {
            return { data: null, error: { code: '57014', message: 'MONO_UPDATE_FAILED_SIMULATED' } };
          }
          workOrderUpdates.push({
            patch: { ...state.patch },
            eq: [...state.eqFilters],
            lt: [...state.ltFilters]
          });
          if (seed.onBeforeWorkOrderUpdate) {
            await seed.onBeforeWorkOrderUpdate(
              state.patch,
              state.ltFilters.map(([c, v]) => `${c}.lt.${v}`)
            );
          }
          const updated: Array<Record<string, any>> = [];
          for (const row of rows) {
            const matchEq = state.eqFilters.every(([col, val]) => row[col] === val);
            const matchLt = state.ltFilters.every(([col, val]) => {
              const rv = row[col];
              return typeof rv === 'number' && typeof val === 'number' ? rv < val : String(rv ?? '') < String(val ?? '');
            });
            if (matchEq && matchLt) {
              Object.assign(row, state.patch);
              updated.push({ ...row });
            }
          }
          if (state.singleMode === 'single') {
            return updated.length === 1
              ? { data: updated[0], error: null }
              : { data: null, error: { code: 'PGRST116', message: 'No row returned' } };
          }
          if (state.singleMode === 'maybeSingle') {
            return { data: updated[0] || null, error: null };
          }
          return { data: updated, error: null };
        }

        let matched = rows.slice();
        for (const [col, val] of state.eqFilters) {
          matched = matched.filter(r => r[col] === val);
        }
        for (const [col, val] of state.ltFilters) {
          matched = matched.filter(r => evalSimpleCondition(r, `${col}.lt.${val}`));
        }
        for (const group of state.orGroups) {
          const parts = splitTopLevelCommas(group);
          matched = matched.filter(r => parts.some(part => evalSimpleCondition(r, part)));
        }

        if (state.isCountHead) {
          return { count: matched.length, data: null, error: null };
        }
        if (state.orders.length > 0) {
          matched.sort((a, b) => {
            for (const o of state.orders) {
              let cmp = 0;
              if (o.col === 'created_at') {
                cmp = compareTicketMessagesChronological(
                  { created_at: a.created_at, id: '' },
                  { created_at: b.created_at, id: '' }
                );
              } else {
                const av = String(a[o.col] ?? '');
                const bv = String(b[o.col] ?? '');
                cmp = av < bv ? -1 : av > bv ? 1 : 0;
              }
              if (cmp !== 0) return o.ascending ? cmp : -cmp;
            }
            return 0;
          });
        }
        if (state.limitVal !== null) {
          matched = matched.slice(0, state.limitVal);
        }
        if (state.singleMode === 'single') {
          return matched.length === 1
            ? { data: { ...matched[0] }, error: null }
            : { data: null, error: { code: 'PGRST116', message: 'No row returned' } };
        }
        if (state.singleMode === 'maybeSingle') {
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        }
        return { data: matched.map(r => ({ ...r })), error: null };
      };

      const builder: any = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact' && opts?.head === true) {
            state.isCountHead = true;
          }
          return builder;
        },
        update(patch: Record<string, any>) {
          state.mode = 'update';
          state.patch = patch;
          return builder;
        },
        eq(col: string, val: any) {
          state.eqFilters.push([col, val]);
          return builder;
        },
        lt(col: string, val: any) {
          state.ltFilters.push([col, val]);
          return builder;
        },
        or(expr: string) {
          state.orGroups.push(expr);
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          state.orders.push({ col, ascending: opts?.ascending !== false });
          return builder;
        },
        limit(n: number) {
          state.limitVal = n;
          return builder;
        },
        single() {
          state.singleMode = 'single';
          return execute();
        },
        maybeSingle() {
          state.singleMode = 'maybeSingle';
          return execute();
        },
        then(resolve: any, reject: any) {
          return execute().then(resolve, reject);
        }
      };
      return builder;
    }
  };

  return { client, workOrders, ticketMessages, workOrderUpdates };
}

describe('B1R7R1 Unit Tests — Cursor Resolution, Double-Count Prevention, and Ordering Comparator', () => {
  test('resolvePaginationBeforeTarget preserves c1. composite cursor, explicit beforeId, and derives smallest code-unit ID for persisted rows', () => {
    const tSame = '2026-12-21T08:00:00.123456+00:00';
    const encoded = encodeTicketMessageCursor(tSame, 'msg_002')!;

    // 1. Existing c1. token passes through untouched
    assert.deepEqual(
      resolvePaginationBeforeTarget({
        messages: [],
        ticketId: 'wo-race-1',
        beforeCursor: encoded
      }),
      { before: encoded }
    );

    // 2. Explicit (before, beforeId) passes through untouched
    assert.deepEqual(
      resolvePaginationBeforeTarget({
        messages: [],
        ticketId: 'wo-race-1',
        beforeCursor: tSame,
        beforeId: 'msg_003'
      }),
      { before: tSame, beforeId: 'msg_003' }
    );

    // 3. Legacy timestamp-only caller with loaded persisted rows resolves smallest code-unit ID (ignoring optimistic drafts)
    const derived = resolvePaginationBeforeTarget({
      messages: [
        makeMsg('tmp-opt-1', tSame, { deliveryStatus: 'sending' }),
        makeMsg('msg_004', tSame),
        makeMsg('msg_002', tSame),
        makeMsg('msg_003', tSame)
      ],
      ticketId: 'wo-race-1',
      beforeCursor: tSame
    });
    assert.deepEqual(derived, { before: tSame, beforeId: 'msg_002' });

    // 4. Legacy timestamp-only caller with NO matching persisted row falls back to timestamp-only (NOT safe for identical timestamps)
    const fallback = resolvePaginationBeforeTarget({
      messages: [makeMsg('msg_999', '2026-12-21T09:00:00.000Z')],
      ticketId: 'wo-race-1',
      beforeCursor: tSame
    });
    assert.deepEqual(fallback, { before: tSame });
    assert.equal('beforeId' in fallback, false);
  });

  test('HTTP and SSE do not double-count and unknown count is never promoted to server_exact', () => {
    const ledger = createProcessedChatMessageLedger();
    const ticket = makeTicket({ id: 'wo-race-1', chatMessagesCount: 10 });
    const msg = makeMsg('msg_11', '2026-12-21T08:05:00.000Z', { clientMessageId: 'cli-11' });

    // SSE arrives first
    const sseOutcome = ledger.recordWithOutcome('wo-race-1', msg);
    assert.equal(sseOutcome.isNewlyProcessed, true);

    // HTTP response arrives second for the SAME message with authoritative count = 11
    const httpOutcome = ledger.recordWithOutcome('wo-race-1', msg);
    assert.equal(httpOutcome.isNewlyProcessed, false);

    const reconciled = computeSendTicketMessageReconciliation({
      tickets: [ticket],
      ticketId: 'wo-race-1',
      savedMessage: msg,
      mergedMessages: [msg],
      serverTicket: { ...ticket, chatMessagesCount: 11 },
      deduplicated: false,
      isNewlyProcessed: httpOutcome.isNewlyProcessed,
      isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
      hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
      serverCountSource: 'server_exact',
      serverCountIsExact: true,
      serverAuthoritativeCount: 11,
      countInfoByTicketId: new Map()
    });
    assert.equal(reconciled.tickets[0].chatMessagesCount, 11);
    assert.equal(
      getAuthoritativeChatMessageCount(reconciled.tickets[0], reconciled.countInfoUpdates),
      11
    );

    // When backend count failed -> unknown provenance MUST NOT be reported as exact
    const unknownReconciled = computeSendTicketMessageReconciliation({
      tickets: [makeTicket({ id: 'wo-race-2', chatMessagesCount: 0 })],
      ticketId: 'wo-race-2',
      savedMessage: makeMsg('msg_u1', '2026-12-21T08:06:00.000Z', { ticketId: 'wo-race-2' }),
      mergedMessages: [makeMsg('msg_u1', '2026-12-21T08:06:00.000Z', { ticketId: 'wo-race-2' })],
      serverTicket: makeTicket({ id: 'wo-race-2', chatMessagesCount: 0 }),
      deduplicated: false,
      isNewlyProcessed: true,
      serverCountSource: 'unknown',
      serverCountIsExact: false,
      serverAuthoritativeCount: null,
      countInfoByTicketId: new Map()
    });
    assert.equal(
      getAuthoritativeChatMessageCount(unknownReconciled.tickets[0], unknownReconciled.countInfoUpdates),
      null
    );
  });

  test('compareTicketMessagesChronological handles microsecond timestamps, space+offset Postgres timestamps, ASCII, punctuation, and non-ASCII IDs', () => {
    // Microsecond precision (ISO Z and space +00 Postgres format)
    assert.ok(
      compareTicketMessagesChronological(
        { created_at: '2026-12-21T08:00:00.123456Z', id: 'msg_a' },
        { created_at: '2026-12-21T08:00:00.123457Z', id: 'msg_a' }
      ) < 0
    );
    assert.ok(
      compareTicketMessagesChronological(
        { created_at: '2026-12-21 08:00:00.123456+00', id: 'msg_a' },
        { created_at: '2026-12-21 08:00:00.123457+00', id: 'msg_a' }
      ) < 0
    );

    // JS code-unit ordering for ASCII, punctuation, and non-ASCII (note: DB glibc en_US.UTF-8 collation may differ!)
    const tSame = '2026-12-21T08:00:00.123456+00:00';
    const sortedIds = ['msga', 'msg_1', 'msgA', 'msg.1', 'msg-1', 'msg_é', 'msg_z', 'msg_😀']
      .map(id => ({ id, created_at: tSame }))
      .sort(compareTicketMessagesChronological)
      .map(m => m.id);
    assert.deepEqual(sortedIds, ['msg-1', 'msg.1', 'msgA', 'msg_1', 'msg_z', 'msg_é', 'msg_😀', 'msga']);

    // Cursor encode/decode round-trip preserves exact ID and microsecond timestamp
    for (const id of ['msg_1', 'msg-1', 'msg.1', 'msg_é', 'msg_😀']) {
      const token = encodeTicketMessageCursor(tSame, id);
      assert.ok(token?.startsWith('c1.'), `Expected valid token for id=${id}`);
      const parsed = parseTicketMessageCursor(token);
      assert.equal(parsed.valid, true);
      if (parsed.valid) {
        assert.equal(parsed.mode, 'composite');
        assert.equal(parsed.createdAt, tSame);
        assert.equal(parsed.id, id);
      }
    }
  });
});

describe('B1R7R1 Query Tests — Mock PostgREST Contract (NOT live PostgreSQL/Supabase)', () => {
  test('concurrent count writes with reversed completion order NEVER regress work_orders.chat_messages_count', async () => {
    const mock = createDualTableMockSupabase({
      workOrders: [{ id: 'wo-race-1', wo_number: 'WO-RACE-001', chat_messages_count: 10, payload: {} }],
      ticketMessages: Array.from({ length: 11 }, (_, i) => ({
        id: `msg_${String(i + 1).padStart(3, '0')}`,
        ticket_id: 'wo-race-1',
        wo_number: 'WO-RACE-001',
        sender_id: 'u-1',
        sender_name: 'Tester',
        sender_role: 'installer',
        message_text: `m${i + 1}`,
        attachments: [],
        payload: {},
        created_at: `2026-12-21T08:00:${String(i).padStart(2, '0')}.000000+00:00`
      }))
    });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      // Request A reads older count = 11
      const countA = await countTicketMessagesInSupabase('wo-race-1');
      assert.equal(countA.success, true);
      assert.equal(countA.data?.count, 11);

      // Concurrent message B is inserted before Request B counts
      mock.ticketMessages.push({
        id: 'msg_012',
        ticket_id: 'wo-race-1',
        wo_number: 'WO-RACE-001',
        sender_id: 'u-2',
        sender_name: 'Tester 2',
        sender_role: 'dispatch',
        message_text: 'm12',
        attachments: [],
        payload: {},
        created_at: '2026-12-21T08:00:12.000000+00:00'
      });

      // Request B reads newer count = 12 and writes FIRST
      const countB = await countTicketMessagesInSupabase('wo-race-1');
      assert.equal(countB.success, true);
      assert.equal(countB.data?.count, 12);

      const writeB = await updateWorkOrderChatCountMonotonicInSupabase('wo-race-1', countB.data!.count);
      assert.equal(writeB.success, true);
      assert.equal(writeB.data?.updated, true);
      assert.equal(writeB.data?.currentCount, 12);
      assert.equal(mock.workOrders[0].chat_messages_count, 12);

      // Request A writes stale count = 11 LATER -> conditional WHERE chat_messages_count < 11 updates 0 rows
      const writeA = await updateWorkOrderChatCountMonotonicInSupabase('wo-race-1', countA.data!.count);
      assert.equal(writeA.success, true);
      assert.equal(writeA.data?.updated, false);
      assert.equal(writeA.data?.currentCount, 12);
      assert.equal(mock.workOrders[0].chat_messages_count, 12, 'DB count MUST NOT regress from 12 to 11');

      // Verify conditional lt predicate was sent on every monotonic write
      assert.ok(
        mock.workOrderUpdates.every(u => u.lt.some(([col]) => col === 'chat_messages_count')),
        'All monotonic count updates must include .lt(chat_messages_count, next)'
      );
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('updateWorkOrderInSupabase routes chatMessagesCount through monotonic guard and never writes it unconditionally', async () => {
    const mock = createDualTableMockSupabase({
      workOrders: [
        {
          id: 'wo-race-1',
          wo_number: 'WO-RACE-001',
          chat_messages_count: 12,
          last_message_snippet: 'msg 12',
          payload: {}
        }
      ]
    });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const res = await updateWorkOrderInSupabase('wo-race-1', {
        chatMessagesCount: 11,
        lastMessageSnippet: 'delayed snippet'
      });
      assert.equal(res.success, true);
      assert.equal(mock.workOrders[0].chat_messages_count, 12);
      assert.equal(res.data?.chatMessagesCount, 12);

      // Main metadata update MUST NOT contain chat_messages_count
      const mainUpdate = mock.workOrderUpdates.find(u => 'last_message_snippet' in u.patch);
      assert.ok(mainUpdate, 'Expected main metadata update');
      assert.equal('chat_messages_count' in mainUpdate.patch, false);

      // Explicit zero write must not regress existing count
      const zeroRes = await updateWorkOrderChatCountMonotonicInSupabase('wo-race-1', 0);
      assert.equal(zeroRes.success, true);
      assert.equal(zeroRes.data?.updated, false);
      assert.equal(zeroRes.data?.currentCount, 12);
      assert.equal(mock.workOrders[0].chat_messages_count, 12);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('count failure returns unknown provenance and monotonic helper rejects invalid inputs', async () => {
    const mockFail = createDualTableMockSupabase({
      workOrders: [{ id: 'wo-race-1', wo_number: 'WO-RACE-001', chat_messages_count: 12, payload: {} }],
      ticketMessages: [
        {
          id: 'msg_1',
          ticket_id: 'wo-race-1',
          wo_number: 'WO-RACE-001',
          sender_id: 'u-1',
          sender_name: 'Tester',
          sender_role: 'installer',
          message_text: 'm1',
          attachments: [],
          payload: {},
          created_at: '2026-12-21T08:00:00.000000+00:00'
        },
        {
          id: 'msg_2',
          ticket_id: 'wo-race-1',
          wo_number: 'WO-RACE-001',
          sender_id: 'u-1',
          sender_name: 'Tester',
          sender_role: 'installer',
          message_text: 'm2',
          attachments: [],
          payload: {},
          created_at: '2026-12-21T08:01:00.000000+00:00'
        }
      ],
      failCountQuery: true
    });
    setSupabaseBackendClientForTesting(mockFail.client);
    try {
      const page = await getTicketMessagesPaginatedFromSupabase('wo-race-1', {
        limit: 1,
        includeCount: true
      });
      assert.equal(page.success, true);
      assert.equal(page.data?.hasMore, true);
      assert.equal(page.data?.totalMessagesCount, null);
      assert.equal(page.data?.countSource, 'unknown');
      assert.equal(page.data?.countIsExact, false);

      const neg = await updateWorkOrderChatCountMonotonicInSupabase('wo-race-1', -5);
      assert.equal(neg.success, false);
      assert.equal(neg.error?.code, 'INVALID_COUNT');

      const missing = await updateWorkOrderChatCountMonotonicInSupabase('wo-missing', 5);
      assert.equal(missing.success, false);
      assert.equal(missing.error?.code, 'NOT_FOUND');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('composite cursor handles identical timestamps without skipping, while legacy timestamp_only documents its skip limitation', async () => {
    const tSame = '2026-12-21T08:00:00.123456+00:00';
    const messages = ['msg-1', 'msg.1', 'msg_1', 'msg_é'].map(id => ({
      id,
      ticket_id: 'wo-race-1',
      wo_number: 'WO-RACE-001',
      sender_id: 'u-1',
      sender_name: 'Tester',
      sender_role: 'installer',
      message_text: id,
      attachments: [],
      payload: {},
      created_at: tSame
    }));
    const mock = createDualTableMockSupabase({ ticketMessages: messages });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      // Composite cursor: zero skips across identical timestamp boundary
      const p1 = await getTicketMessagesPaginatedFromSupabase('wo-race-1', { limit: 2 });
      assert.equal(p1.success, true);
      assert.equal(p1.data?.hasMore, true);
      assert.equal(p1.data?.cursorMode, 'none');
      assert.ok(p1.data?.nextCursor?.startsWith('c1.'));

      const p2 = await getTicketMessagesPaginatedFromSupabase('wo-race-1', {
        limit: 2,
        before: p1.data!.nextCursorCreatedAt!,
        beforeId: p1.data!.nextCursorId!
      });
      assert.equal(p2.success, true);
      assert.equal(p2.data?.cursorMode, 'composite');
      assert.equal(p2.data?.hasMore, false);
      const collectedComposite = [...p2.data!.messages, ...p1.data!.messages].map(m => m.id);
      assert.equal(collectedComposite.length, 4);
      assert.equal(new Set(collectedComposite).size, 4);

      // Verify PostgREST composite filter quotes timestamp safely and includes id.lt
      const filter = buildTicketMessageBeforeFilter({
        mode: 'composite',
        createdAt: tSame,
        id: 'msg_1'
      });
      assert.ok(filter.includes('and(created_at.eq."2026-12-21T08:00:00.123456+00:00",id.lt.msg_1)'));

      // Legacy timestamp-only mode remains backward-compatible, BUT skips remaining identical-timestamp rows
      const legacyP2 = await getTicketMessagesPaginatedFromSupabase('wo-race-1', {
        limit: 2,
        before: p1.data!.nextCursorCreatedAt!
      });
      assert.equal(legacyP2.success, true);
      assert.equal(legacyP2.data?.cursorMode, 'timestamp_only');
      assert.equal(
        legacyP2.data?.messages.length,
        0,
        'timestamp_only MUST NOT be claimed safe for identical timestamps'
      );
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });
});

describe('B1R7R1 Static Wiring Tests — Source Integrity Across Backend, Service, Context, and Components', () => {
  const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

  test('server/supabaseAdapter.ts never writes chat_messages_count unconditionally inside updateWorkOrderInSupabase', () => {
    const src = read('server/supabaseAdapter.ts');
    assert.equal(src.includes('updateRow.chat_messages_count ='), false);
    assert.ok(src.includes('export async function updateWorkOrderChatCountMonotonicInSupabase('));
    assert.ok(src.includes(".lt('chat_messages_count', normalizedCount)"));
    assert.ok(src.includes('pendingMonotonicChatCount'));
  });

  test('server.ts POST /api/tickets/:id/messages uses monotonic count write and never puts chatMessagesCount in unconditional ticketUpdates', () => {
    const src = read('server.ts');
    assert.ok(src.includes('updateWorkOrderChatCountMonotonicInSupabase('));
    assert.equal(src.includes('ticketUpdates.chatMessagesCount ='), false);
  });

  test('supabaseDb.ts preserves nextCursor/nextCursorCreatedAt/nextCursorId verbatim and returns nulls on error', () => {
    const src = read('src/services/supabaseDb.ts');
    assert.ok(src.includes('nextCursorCreatedAt: null,'));
    assert.ok(src.includes('nextCursorId: null,'));
    assert.ok(src.includes("typeof json.nextCursor === 'string' && json.nextCursor ? json.nextCursor : null"));
  });

  test('AppContext.tsx and all LiveChat pagination callers preserve composite cursor and pass beforeId fallback', () => {
    const appCtx = read('src/context/AppContext.tsx');
    assert.ok(appCtx.includes('ticketPaginationCursorRef'));
    assert.ok(appCtx.includes('shouldReuseStoredComposite'));
    assert.ok(appCtx.includes('res.nextCursorCreatedAt === resolvedBoundary.before'));
    assert.ok(appCtx.includes('res.nextCursorId === resolvedBoundary.beforeId'));

    for (const rel of [
      'src/components/chat/TicketLiveChat.tsx',
      'src/components/contact/ContactCentreView.tsx',
      'src/components/portals/fullview/FullviewLiveChatSection.tsx'
    ]) {
      const comp = read(rel);
      assert.ok(
        comp.includes('loadOlderTicketMessages(') && comp.includes(', 50, beforeId)'),
        `${rel} must pass beforeId to loadOlderTicketMessages when no stored c1. token exists`
      );
      assert.ok(
        comp.includes('res.nextCursor'),
        `${rel} must retain backend res.nextCursor across pagination clicks`
      );
    }
  });
});
