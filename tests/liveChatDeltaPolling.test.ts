import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildSyncDeltaRequestId,
  logSyncDeltaTiming
} from '../server.ts';
import {
  filterTicketMessagesDeltaSince,
  getTicketMessagesDeltaForTicketsFromSupabase
} from '../server/supabaseAdapter.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  diffChangedDeltaTicketMessages,
  mergeTicketMessagesSafe
} from '../src/components/chat/liveChatStateHelpers.ts';
import {
  GLOBAL_AUTO_SYNC_INTERVAL_MS,
  shouldAdvanceWatermark
} from '../src/services/globalRealtimeSyncService.ts';
import {
  clearInFlightFetch,
  dedupedFetch
} from '../src/services/woSyncEngine.ts';
import type { TicketMessage } from '../src/types/index.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeMsg(id: string, timestamp: string, overrides: Partial<TicketMessage> = {}): TicketMessage {
  return {
    id,
    ticketId: overrides.ticketId ?? 'wo-delta-1',
    woNumber: overrides.woNumber ?? 'WO-DELTA-001',
    senderId: overrides.senderId ?? 'inst-1',
    senderName: overrides.senderName ?? 'Teknisi',
    senderRole: overrides.senderRole ?? 'installer',
    text: overrides.text ?? `pesan ${id}`,
    attachments: overrides.attachments ?? [],
    timestamp,
    ...overrides
  };
}

function parseCompositeBeforeOr(expr: string): { createdAt: string; id: string } | null {
  const m = expr.match(
    /^created_at\.lt\."?([^",)]+)"?,and\(created_at\.eq\."?([^",)]+)"?,id\.lt\."?([^",)]+)"?\)$/
  );
  if (!m) return null;
  return { createdAt: m[1], id: m[3] };
}

function createMockDeltaSupabaseClient(rows: any[], options?: { failError?: any; queryDelayMs?: number }) {
  const capturedQueries: Array<{
    ticketIds: string[];
    gteCol?: string;
    gteVal?: string;
    orExpr?: string;
    limitVal?: number;
    range?: [number, number];
  }> = [];

  const client = {
    from(table: string) {
      assert.equal(table, 'ticket_messages');
      let ticketIds: string[] = [];
      let gteCol: string | undefined;
      let gteVal: string | undefined;
      let orExpr: string | undefined;
      let limitVal: number | undefined;
      let rangeStart = 0;
      let rangeEnd: number | undefined;

      const builder: any = {
        select() { return builder; },
        in(col: string, vals: string[]) {
          assert.equal(col, 'ticket_id');
          ticketIds = vals.map(String);
          return builder;
        },
        gte(col: string, val: string) {
          gteCol = col;
          gteVal = String(val);
          return builder;
        },
        or(expr: string) {
          orExpr = String(expr);
          return builder;
        },
        order() { return builder; },
        limit(n: number) {
          limitVal = Number(n);
          return builder;
        },
        range(start: number, end: number) {
          rangeStart = start;
          rangeEnd = end;
          return execute();
        },
        then(resolve: any, reject: any) {
          return execute().then(resolve, reject);
        }
      };

      const execute = async () => {
        capturedQueries.push({
          ticketIds: [...ticketIds],
          gteCol,
          gteVal,
          ...(orExpr ? { orExpr } : {}),
          ...(limitVal !== undefined ? { limitVal } : {}),
          ...(rangeEnd !== undefined ? { range: [rangeStart, rangeEnd] as [number, number] } : {})
        });
        if (options?.queryDelayMs && options.queryDelayMs > 0) {
          await new Promise(resolve => setTimeout(resolve, options.queryDelayMs));
        }
        if (options?.failError) {
          return { data: null, error: options.failError };
        }
        const idSet = new Set(ticketIds);
        const sinceMs = gteVal ? Date.parse(gteVal) : 0;
        const before = orExpr ? parseCompositeBeforeOr(orExpr) : null;
        const beforeMs = before ? Date.parse(before.createdAt) : NaN;
        const matched = rows
          .filter(r => {
            if (!idSet.has(String(r.ticket_id))) return false;
            const cMs = Date.parse(String(r.created_at));
            if (sinceMs && !(Number.isFinite(cMs) && cMs >= sinceMs)) return false;
            if (before && Number.isFinite(beforeMs)) {
              if (cMs < beforeMs) return true;
              if (cMs === beforeMs && String(r.id) < before.id) return true;
              return false;
            }
            return true;
          })
          .sort((a, b) => {
            const diff = Date.parse(String(b.created_at)) - Date.parse(String(a.created_at));
            if (diff !== 0) return diff;
            if (String(a.id) < String(b.id)) return 1;
            if (String(a.id) > String(b.id)) return -1;
            return 0;
          });
        if (rangeEnd !== undefined) {
          return { data: matched.slice(rangeStart, rangeEnd + 1), error: null };
        }
        return { data: limitVal !== undefined ? matched.slice(0, limitVal) : matched, error: null };
      };

      return builder;
    }
  };

  return { client, capturedQueries };
}

describe('LIVECHAT-02B1R7R3 Unit Tests — Delta Filtering, Diffing, Correlation & Single-Flight', () => {
  test('filterTicketMessagesDeltaSince keeps new messages and receipt-updated older messages while filtering unchanged 24h rows', () => {
    const sinceIso = '2026-12-21T10:00:00.000Z';
    const messages = [
      { id: 'old-unchanged', timestamp: '2026-12-21T02:00:00.000Z', updatedAt: '2026-12-21T02:00:00.000Z' },
      { id: 'old-receipt-updated', timestamp: '2026-12-21T03:00:00.000Z', updatedAt: '2026-12-21T10:00:02.000Z' },
      { id: 'new-msg', timestamp: '2026-12-21T10:00:05.000Z', updatedAt: '2026-12-21T10:00:05.000Z' },
      { id: 'unparseable-row', timestamp: 'not-a-date', updatedAt: '' }
    ];

    const filtered = filterTicketMessagesDeltaSince(messages, sinceIso);
    assert.deepEqual(filtered.map(m => m.id), ['old-receipt-updated', 'new-msg', 'unparseable-row']);

    // Fail-open on invalid/missing sinceIso
    assert.equal(filterTicketMessagesDeltaSince(messages, '').length, messages.length);
    assert.equal(filterTicketMessagesDeltaSince(messages, 'invalid-iso').length, messages.length);
  });

  test('diffChangedDeltaTicketMessages detects idle polls, new messages, receipt updates, and optimistic upgrades without duplicates', () => {
    const baseTime = '2026-12-21T10:00:00.000Z';
    const existing: TicketMessage[] = [
      makeMsg('m1', baseTime, { deliveredTo: ['inst-1'], readBy: ['inst-1'], updatedAt: baseTime, deliveryStatus: 'sent' }),
      makeMsg('optimistic_cli-2', '2026-12-21T10:00:02.000Z', { clientMessageId: 'cli-2', deliveryStatus: 'sending' })
    ];

    // Idle poll with identical message returns empty diff
    const idle = diffChangedDeltaTicketMessages(existing, [
      makeMsg('m1', baseTime, { deliveredTo: ['inst-1'], readBy: ['inst-1'], updatedAt: baseTime, deliveryStatus: 'sent' })
    ]);
    assert.equal(idle.allChanged.length, 0);
    assert.equal(idle.newMessages.length, 0);
    assert.equal(idle.changedMessages.length, 0);

    // Mixed poll: receipt change on m1, optimistic upgrade for cli-2, brand new m3 (duplicated in payload)
    const incoming: TicketMessage[] = [
      makeMsg('m1', baseTime, { deliveredTo: ['inst-1', 'disp-1'], readBy: ['inst-1'], updatedAt: '2026-12-21T10:00:04.000Z', deliveryStatus: 'sent' }),
      makeMsg('m2', '2026-12-21T10:00:02.000Z', { clientMessageId: 'cli-2', deliveryStatus: 'sent' }),
      makeMsg('m3', '2026-12-21T10:00:05.000Z', { senderId: 'inst-1', senderRole: 'installer' }),
      makeMsg('m3', '2026-12-21T10:00:05.000Z', { senderId: 'inst-1', senderRole: 'installer' })
    ];
    const diff = diffChangedDeltaTicketMessages(existing, incoming);
    assert.deepEqual(diff.newMessages.map(m => m.id), ['m3']);
    assert.deepEqual(diff.changedMessages.map(m => m.id), ['m1', 'm2']);
    assert.deepEqual(diff.allChanged.map(m => m.id), ['m1', 'm2', 'm3']);
  });

  test('SSE/Delta/HTTP merge produces single entry with unioned receipts and monotonic watermark', () => {
    const t0 = '2026-12-21T10:00:00.000Z';
    const t1 = '2026-12-21T10:00:10.000Z';
    const fromDelta = makeMsg('m-shared', t0, {
      clientMessageId: 'cid-shared',
      deliveredTo: ['inst-1', 'disp-1'],
      readBy: ['inst-1']
    });
    const fromSse = makeMsg('m-shared', t0, {
      clientMessageId: 'cid-shared',
      deliveredTo: ['inst-1', 'sa-1'],
      readBy: ['inst-1', 'sa-1']
    });
    const fromHttpRefresh = makeMsg('m-shared', t0, {
      clientMessageId: 'cid-shared',
      deliveredTo: ['inst-1'],
      readBy: ['inst-1']
    });

    const step1 = mergeTicketMessagesSafe([], [fromDelta]);
    const step2 = mergeTicketMessagesSafe(step1, [fromSse]);
    const step3 = mergeTicketMessagesSafe(step2, [fromHttpRefresh]);

    assert.equal(step3.length, 1);
    assert.deepEqual(new Set(step3[0].deliveredTo), new Set(['inst-1', 'disp-1', 'sa-1']));
    assert.deepEqual(new Set(step3[0].readBy), new Set(['inst-1', 'sa-1']));
    assert.equal(shouldAdvanceWatermark(t0, t1), true);
    assert.equal(shouldAdvanceWatermark(t1, t0), false);
    assert.equal(GLOBAL_AUTO_SYNC_INTERVAL_MS, 10_000);
  });

  test('buildSyncDeltaRequestId and logSyncDeltaTiming emit correlated non-PII logs', () => {
    const id1 = buildSyncDeltaRequestId();
    const id2 = buildSyncDeltaRequestId();
    assert.match(id1, /^sd_[a-z0-9]+_[0-9a-f]{8}$/);
    assert.notEqual(id1, id2);

    const captured: string[] = [];
    const origInfo = console.info;
    console.info = (...args: any[]) => {
      captured.push(args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
    try {
      logSyncDeltaTiming({
        requestId: id1,
        role: 'dispatch',
        transport: 'delta_polling',
        status: 200,
        timings: { totalMs: 42, rawMsgCount: 15, returnedMsgCount: 1, responseBytes: 820 }
      });
    } finally {
      console.info = origInfo;
    }

    assert.equal(captured.length, 1);
    assert.ok(captured[0].includes('[SyncDelta][Timing]'));
    assert.ok(captured[0].includes(id1));
    assert.ok(captured[0].includes('"returnedMsgCount":1'));
    assert.ok(!captured[0].includes('messageText'));
    assert.ok(!captured[0].includes('Authorization'));
  });

  test('single-flight dedupedFetch coalesces simultaneous online and reconnect delta requests into 1 call', async () => {
    clearInFlightFetch('sync:delta:r3test');
    let invocations = 0;
    const fetcher = async () => {
      invocations += 1;
      await new Promise(resolve => setTimeout(resolve, 25));
      return { ok: true };
    };
    const [r1, r2, r3] = await Promise.all([
      dedupedFetch('sync:delta:r3test', fetcher),
      dedupedFetch('sync:delta:r3test', fetcher),
      dedupedFetch('sync:delta:r3test', fetcher)
    ]);
    assert.equal(invocations, 1);
    assert.deepEqual(r1, { ok: true });
    assert.deepEqual(r2, { ok: true });
    assert.deepEqual(r3, { ok: true });
  });
});

describe('LIVECHAT-02B1R7R3 Mock PostgREST Query Tests — Delta Scope, 24h Lookback & Large Ticket Counts (NOT live DB)', () => {
  test('preserves 24h DB lookback while filtering unchanged older rows from returned payload', async () => {
    const now = Date.now();
    const oldUnchangedIso = new Date(now - 6 * 60 * 60 * 1000).toISOString();
    const oldReceiptUpdatedIso = new Date(now - 5 * 60 * 60 * 1000).toISOString();
    const recentIso = new Date(now - 2_000).toISOString();
    const sinceIso = new Date(now - 10_000).toISOString();

    const rows = [
      {
        id: 'msg-old-unchanged',
        ticket_id: 'wo-1',
        wo_number: 'WO-1',
        sender_id: 'inst-1',
        sender_name: 'Tech',
        sender_role: 'installer',
        message_text: 'lama tidak berubah',
        attachments: [],
        payload: { deliveredTo: ['inst-1'], readBy: ['inst-1'], updatedAt: oldUnchangedIso },
        created_at: oldUnchangedIso
      },
      {
        id: 'msg-old-receipt',
        ticket_id: 'wo-1',
        wo_number: 'WO-1',
        sender_id: 'inst-1',
        sender_name: 'Tech',
        sender_role: 'installer',
        message_text: 'lama ada receipt baru',
        attachments: [],
        payload: { deliveredTo: ['inst-1', 'disp-1'], readBy: ['inst-1'], updatedAt: recentIso },
        created_at: oldReceiptUpdatedIso
      },
      {
        id: 'msg-new',
        ticket_id: 'wo-1',
        wo_number: 'WO-1',
        sender_id: 'inst-1',
        sender_name: 'Tech',
        sender_role: 'installer',
        message_text: 'baru',
        attachments: [],
        payload: { deliveredTo: ['inst-1'], readBy: ['inst-1'], updatedAt: recentIso },
        created_at: recentIso
      },
      {
        id: 'msg-out-of-scope',
        ticket_id: 'wo-secret',
        wo_number: 'WO-SECRET',
        sender_id: 'inst-2',
        sender_name: 'Other',
        sender_role: 'installer',
        message_text: 'secret',
        attachments: [],
        payload: { updatedAt: recentIso },
        created_at: recentIso
      }
    ];

    const { client, capturedQueries } = createMockDeltaSupabaseClient(rows);
    setSupabaseBackendClientForTesting(client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso);
      assert.equal(res.success, true);
      assert.deepEqual((res.data || []).map(m => m.id), ['msg-old-receipt', 'msg-new']);
      assert.equal(res.meta?.rawCount, 3);
      assert.equal(res.meta?.returnedCount, 2);
      assert.equal(res.meta?.filteredOutCount, 1);
      assert.equal(res.meta?.lookbackHours, 24);
      assert.equal(res.meta?.filterApplied, true);

      // Verify 24h DB lookback was preserved (effectiveSince <= now - 23h59m)
      assert.equal(capturedQueries.length, 1);
      assert.equal(capturedQueries[0].gteCol, 'created_at');
      const gteMs = Date.parse(String(capturedQueries[0].gteVal));
      assert.ok(gteMs <= now - 23 * 60 * 60 * 1000, '24h lookback must not be reduced');

      // Opt-out filterChangedSince: false returns all 3 scoped rows
      const unfiltered = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso, {
        filterChangedSince: false
      });
      assert.equal(unfiltered.success, true);
      assert.equal(unfiltered.data?.length, 3);
      assert.equal(unfiltered.meta?.filterApplied, false);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('slices large active ticket sets (320 tickets -> 3 slices) with zero duplicate retrieval', async () => {
    const ticketIds = Array.from({ length: 320 }, (_, i) => `wo-${i + 1}`);
    const nowIso = new Date().toISOString();
    const sinceIso = new Date(Date.now() - 10_000).toISOString();
    const rows = [
      {
        id: 'm-slice-1',
        ticket_id: 'wo-5',
        wo_number: 'WO-5',
        sender_id: 'inst-1',
        sender_name: 'Tech',
        sender_role: 'installer',
        message_text: 'a',
        attachments: [],
        payload: { updatedAt: nowIso },
        created_at: nowIso
      },
      {
        id: 'm-slice-3',
        ticket_id: 'wo-315',
        wo_number: 'WO-315',
        sender_id: 'inst-2',
        sender_name: 'Tech2',
        sender_role: 'installer',
        message_text: 'b',
        attachments: [],
        payload: { updatedAt: nowIso },
        created_at: nowIso
      }
    ];

    const { client, capturedQueries } = createMockDeltaSupabaseClient(rows, { queryDelayMs: 2 });
    setSupabaseBackendClientForTesting(client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(ticketIds, sinceIso);
      assert.equal(res.success, true);
      assert.equal(capturedQueries.length, 3);
      assert.equal(res.meta?.slicesCount, 3);
      assert.deepEqual((res.data || []).map(m => m.id), ['m-slice-1', 'm-slice-3']);
      assert.ok((res.meta?.durationMs ?? -1) >= 0);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('returns structured failure cleanly when Supabase delta query errors', async () => {
    const { client } = createMockDeltaSupabaseClient([], {
      failError: { code: '57014', message: 'canceling statement due to statement timeout' }
    });
    setSupabaseBackendClientForTesting(client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], new Date().toISOString());
      assert.equal(res.success, false);
      assert.ok(res.error?.message);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });
});

describe('LIVECHAT-02B1R7R3 Static Wiring Tests — Scheduler Ownership, Parallel Delta & RBAC Unchanged', () => {
  test('server.ts parallelizes independent delta queries, sets X-Request-Id, and preserves RBAC and 10s poll hint', () => {
    const serverSrc = read('server.ts');
    assert.ok(serverSrc.includes('buildSyncDeltaRequestId'));
    assert.ok(serverSrc.includes('logSyncDeltaTiming'));
    assert.ok(serverSrc.includes("res.setHeader('X-Request-Id', requestId)"));
    assert.ok(serverSrc.includes('const rolePermPromise = (() => {'));
    assert.ok(serverSrc.includes('const staffNotifPromise = (() => {'));
    assert.ok(serverSrc.includes('recommendedPollMs: 10000'));
    assert.ok(serverSrc.includes('scopeTicketsForUser(headsRes.data, user, todayWIB)'));
  });

  test('AppContext.tsx enforces single-owner scheduler, diff-based delta commits, coalesced reconnect, and session cleanup', () => {
    const appCtx = read('src/context/AppContext.tsx');
    assert.ok(appCtx.includes('diffChangedDeltaTicketMessages'));
    assert.ok(appCtx.includes('deltaSyncInFlightRef'));
    assert.ok(appCtx.includes('scheduleNextDeltaPollRef'));
    assert.ok(appCtx.includes("if (payload.source === 'delta_sync') return;"));
    assert.ok(appCtx.includes("source: 'delta_sync'"));
    assert.ok(appCtx.includes('notifyIncomingChatMessages(newMessages, { fromDelta: true })'));
    assert.ok(!appCtx.includes('deltaSyncRetryTimerRef.current = setTimeout('));
    assert.ok(!appCtx.includes('deltaMessages.slice(-10).forEach'));
  });

  test('no component outside AppContext owns a duplicate /api/sync/delta polling loop', () => {
    const componentsDir = path.resolve(process.cwd(), 'src/components');
    const stack = [componentsDir];
    const hits: string[] = [];
    while (stack.length > 0) {
      const current = stack.pop()!;
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes('/api/sync/delta')) {
            hits.push(path.relative(process.cwd(), full));
          }
        }
      }
    }
    assert.deepEqual(hits, []);
  });
});
