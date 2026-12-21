import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildLiveChatRequestId,
  logLiveChatTiming,
  runLiveChatPostDeliveryPipeline
} from '../server.ts';
import {
  compareTicketMessagesChronological,
  getTicketMessagesPaginatedFromSupabase
} from '../server/supabaseAdapter.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  isTicketRefreshStillCurrent,
  mergeTicketMessagesSafe
} from '../src/components/chat/liveChatStateHelpers.ts';
import { apiFetchJson } from '../src/utils/apiClient.ts';
import type { TicketMessage } from '../src/types/index.ts';

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function makeMsg(id: string, timestamp: string, overrides: Partial<TicketMessage> = {}): TicketMessage {
  return {
    id,
    ticketId: overrides.ticketId ?? 'wo-lat-1',
    woNumber: overrides.woNumber ?? 'WO-LAT-001',
    senderId: overrides.senderId ?? 'inst-1',
    senderName: overrides.senderName ?? 'Teknisi Lapangan',
    senderRole: overrides.senderRole ?? 'installer',
    text: overrides.text ?? `pesan ${id}`,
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

function evalCond(row: Record<string, any>, cond: string): boolean {
  const c = cond.trim();
  if (c.startsWith('and(') && c.endsWith(')')) {
    return splitTopLevelCommas(c.slice(4, -1)).every(part => evalCond(row, part));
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

function createHistoryMockSupabase(rows: Array<Record<string, any>>, options?: { queryDelayMs?: number; failSelect?: boolean }) {
  const stats = { selectCalls: 0, countCalls: 0, limits: [] as number[] };
  const client: any = {
    from(table: string) {
      assert.equal(table, 'ticket_messages');
      const state = {
        isCountHead: false,
        orGroups: [] as string[],
        ltFilters: [] as Array<[string, string]>,
        orders: [] as Array<{ col: string; ascending: boolean }>,
        limitVal: null as number | null
      };
      const exec = async () => {
        if (options?.queryDelayMs) await delay(options.queryDelayMs);
        if (state.isCountHead) {
          stats.countCalls += 1;
        } else {
          stats.selectCalls += 1;
          if (state.limitVal !== null) stats.limits.push(state.limitVal);
          if (options?.failSelect) {
            return { data: null, error: { code: '57014', message: 'statement timeout' } };
          }
        }
        let matched = rows.slice();
        for (const group of state.orGroups) {
          const parts = splitTopLevelCommas(group);
          matched = matched.filter(r => parts.some(p => evalCond(r, p)));
        }
        for (const [col, val] of state.ltFilters) {
          matched = matched.filter(r => evalCond(r, `${col}.lt.${val}`));
        }
        if (state.isCountHead) return { count: matched.length, data: null, error: null };
        if (state.orders.length > 0) {
          matched.sort((a, b) => {
            for (const o of state.orders) {
              const cmp =
                o.col === 'created_at'
                  ? compareTicketMessagesChronological({ created_at: a.created_at, id: '' }, { created_at: b.created_at, id: '' })
                  : String(a[o.col] ?? '').localeCompare(String(b[o.col] ?? ''));
              if (cmp !== 0) return o.ascending ? cmp : -cmp;
            }
            return 0;
          });
        }
        if (state.limitVal !== null) matched = matched.slice(0, state.limitVal);
        return { data: matched, error: null };
      };
      const builder: any = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact' && opts?.head === true) state.isCountHead = true;
          return builder;
        },
        or(expr: string) {
          state.orGroups.push(expr);
          return builder;
        },
        lt(col: string, val: string) {
          state.ltFilters.push([col, val]);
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
        then(resolve: any, reject: any) {
          return exec().then(resolve, reject);
        }
      };
      return builder;
    }
  };
  return { client, stats };
}

describe('LIVECHAT-02B1R7R2 Unit Tests — Delivery Pipeline & Timing Safety', () => {
  test('insert success broadcasts immediately BEFORE count, monotonic update, and WO metadata update complete', async () => {
    const timeline: string[] = [];
    const dispatchReceived: TicketMessage[] = [];
    const superadminReceived: TicketMessage[] = [];
    let metadataPreloadedPassed = false;
    let countResolved = false;
    let metaResolved = false;
    const t0 = Date.now();
    let broadcastAtMs = -1;

    const ticket = { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 10 };
    const newMsg = makeMsg('msg_11', '2026-12-21T10:00:00.000Z', { clientMessageId: 'cli-11' });

    const result = await runLiveChatPostDeliveryPipeline({
      ticketData: { ...ticket },
      prevTicketSnapshot: { ...ticket },
      newMsg,
      insertSucceeded: true,
      isDeduplicated: false,
      ticketUpdates: { lastMessageAt: newMsg.timestamp, lastMessageSnippet: newMsg.text, updatedBy: 'Teknisi' },
      broadcastMessageInsert: (msg) => {
        broadcastAtMs = Date.now() - t0;
        timeline.push(`broadcast:countResolved=${countResolved}:metaResolved=${metaResolved}`);
        // Simulate SSE delivery to both Dispatch and Superadmin subscribers
        dispatchReceived.push(msg);
        superadminReceived.push(msg);
      },
      broadcastWorkOrderUpdate: () => {
        timeline.push('wo_update_broadcast');
      },
      countMessages: async () => {
        await delay(60);
        countResolved = true;
        timeline.push('count_done');
        return { success: true, data: { count: 11 } };
      },
      updateCountMonotonic: async (_id, count) => {
        await delay(40);
        timeline.push(`mono_done:${count}`);
        return { success: true, data: { updated: true, count: 11, currentCount: 11 } };
      },
      updateWorkOrderMetadata: async (_id, updates, opts) => {
        metadataPreloadedPassed = opts.preloadedExistingTicket?.id === 'wo-lat-1';
        await delay(50);
        metaResolved = true;
        timeline.push('meta_done');
        return { success: true, data: { ...ticket, ...updates, chatMessagesCount: 10 } };
      }
    });

    assert.equal(result.broadcastCalled, true);
    assert.equal(timeline[0], 'broadcast:countResolved=false:metaResolved=false');
    assert.equal(broadcastAtMs < 40, true, `Expected immediate broadcast before delayed count/meta, got ${broadcastAtMs}ms`);
    assert.equal(dispatchReceived.length, 1);
    assert.equal(superadminReceived.length, 1);
    assert.equal(dispatchReceived[0].id, 'msg_11');
    assert.equal(superadminReceived[0].id, 'msg_11');
    assert.equal(metadataPreloadedPassed, true, 'Metadata update must pass preloadedExistingTicket');
    assert.equal(result.authoritativeCount, 11);
    assert.equal(result.chatMessagesCountSource, 'server_exact');
    assert.equal(result.chatMessagesCountIsExact, true);
    assert.equal(result.ticketData.chatMessagesCount, 11);
    assert.equal(timeline[timeline.length - 1], 'wo_update_broadcast');
  });

  test('insert failure never broadcasts message and never runs secondary metadata/count writes', async () => {
    let broadcastCount = 0;
    let countCalls = 0;
    let metaCalls = 0;
    const res = await runLiveChatPostDeliveryPipeline({
      ticketData: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 5 },
      prevTicketSnapshot: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 5 },
      newMsg: makeMsg('msg_fail', '2026-12-21T10:00:00.000Z'),
      insertSucceeded: false,
      isDeduplicated: false,
      ticketUpdates: { lastMessageSnippet: 'should not run' },
      broadcastMessageInsert: () => { broadcastCount += 1; },
      broadcastWorkOrderUpdate: () => { broadcastCount += 1; },
      countMessages: async () => { countCalls += 1; return { success: true, data: { count: 6 } }; },
      updateCountMonotonic: async () => ({ success: true, data: { currentCount: 6 } }),
      updateWorkOrderMetadata: async () => { metaCalls += 1; return { success: true, data: {} }; }
    });
    assert.equal(res.broadcastCalled, false);
    assert.equal(broadcastCount, 0);
    assert.equal(countCalls, 0);
    assert.equal(metaCalls, 0);
  });

  test('duplicate clientMessageId never broadcasts duplicate SSE event', async () => {
    let broadcastCount = 0;
    let countCalls = 0;
    const res = await runLiveChatPostDeliveryPipeline({
      ticketData: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 5 },
      prevTicketSnapshot: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 5 },
      newMsg: makeMsg('msg_dup', '2026-12-21T10:00:00.000Z', { clientMessageId: 'cli-dup' }),
      insertSucceeded: true,
      isDeduplicated: true,
      ticketUpdates: {},
      broadcastMessageInsert: () => { broadcastCount += 1; },
      broadcastWorkOrderUpdate: () => { broadcastCount += 1; },
      countMessages: async () => { countCalls += 1; return { success: true, data: { count: 6 } }; },
      updateCountMonotonic: async () => ({ success: true, data: { currentCount: 6 } }),
      updateWorkOrderMetadata: async () => ({ success: true, data: {} })
    });
    assert.equal(res.broadcastCalled, false);
    assert.equal(broadcastCount, 0);
    assert.equal(countCalls, 0);
  });

  test('metadata failure and count failure after successful insert preserve broadcast and unknown count provenance', async () => {
    let broadcastCount = 0;
    const res = await runLiveChatPostDeliveryPipeline({
      ticketData: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 8 },
      prevTicketSnapshot: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 8 },
      newMsg: makeMsg('msg_9', '2026-12-21T10:01:00.000Z'),
      insertSucceeded: true,
      isDeduplicated: false,
      ticketUpdates: { lastMessageSnippet: 'uji error metadata' },
      broadcastMessageInsert: () => { broadcastCount += 1; },
      broadcastWorkOrderUpdate: () => {},
      countMessages: async () => {
        await delay(20);
        throw new Error('COUNT_TIMEOUT');
      },
      updateCountMonotonic: async () => {
        throw new Error('SHOULD_NOT_BE_CALLED_WHEN_COUNT_FAILED');
      },
      updateWorkOrderMetadata: async () => {
        throw new Error('META_UPDATE_FAILED');
      }
    });
    assert.equal(broadcastCount, 1);
    assert.equal(res.broadcastCalled, true);
    assert.equal(res.authoritativeCount, null);
    assert.equal(res.chatMessagesCountSource, 'unknown');
    assert.equal(res.chatMessagesCountIsExact, false);
    assert.equal(res.ticketData.lastMessageSnippet, 'uji error metadata');
    assert.equal(res.ticketData.chatMessagesCount, 8, 'Existing higher count must not be regressed');
  });

  test('monotonic guard preserves higher concurrent count even when metadata snapshot returns stale lower count', async () => {
    const res = await runLiveChatPostDeliveryPipeline({
      ticketData: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 10 },
      prevTicketSnapshot: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 10 },
      newMsg: makeMsg('msg_11', '2026-12-21T10:02:00.000Z'),
      insertSucceeded: true,
      isDeduplicated: false,
      ticketUpdates: { lastMessageSnippet: 'halo' },
      broadcastMessageInsert: () => {},
      broadcastWorkOrderUpdate: () => {},
      countMessages: async () => ({ success: true, data: { count: 11 } }),
      updateCountMonotonic: async () => ({ success: true, data: { updated: false, currentCount: 13 } }),
      updateWorkOrderMetadata: async () => ({
        success: true,
        data: { id: 'wo-lat-1', woNumber: 'WO-LAT-001', chatMessagesCount: 10, lastMessageSnippet: 'halo' }
      })
    });
    assert.equal(res.authoritativeCount, 13);
    assert.equal(res.ticketData.chatMessagesCount, 13);
  });

  test('logLiveChatTiming and buildLiveChatRequestId omit sensitive data and produce correlated IDs', () => {
    const reqId = buildLiveChatRequestId('post');
    assert.match(reqId, /^lc_post_/);
    const origInfo = console.info;
    const logs: string[] = [];
    console.info = (...args: any[]) => logs.push(args.map(String).join(' '));
    try {
      logLiveChatTiming({
        requestId: reqId,
        route: 'POST /api/tickets/:id/messages',
        role: 'installer',
        status: 200,
        timings: { authGpsMs: 12, insertMs: 34, broadcastMs: 0, countMs: 55, totalMs: 90 }
      });
    } finally {
      console.info = origInfo;
    }
    assert.equal(logs.length, 1);
    assert.ok(logs[0].includes(reqId));
    assert.ok(!logs[0].toLowerCase().includes('token'));
    assert.ok(!logs[0].toLowerCase().includes('password'));
    assert.ok(!logs[0].toLowerCase().includes('secret'));
  });
});

describe('LIVECHAT-02B1R7R2 Mock PostgREST Tests — Bounded Initial History & Composite Cursor (NOT live DB)', () => {
  test('initial bounded load (limit=50, includeCount=false) issues 1 SELECT, 0 HEAD counts, and paginates identical timestamps cleanly', async () => {
    const tSame = '2026-12-21T08:00:00.123456+00:00';
    const baseMs = Date.parse('2026-12-21T07:00:00.000Z');
    const rows = Array.from({ length: 120 }, (_, i) => ({
      id: `m_${String(i + 1).padStart(3, '0')}`,
      ticket_id: 'wo-lat-1',
      wo_number: 'WO-LAT-001',
      sender_id: 'inst-1',
      sender_name: 'Teknisi',
      sender_role: 'installer',
      message_text: `msg ${i + 1}`,
      attachments: [],
      payload: {},
      created_at: i >= 65 && i <= 75 ? tSame : new Date(baseMs + i * 1000).toISOString()
    }));

    const mock = createHistoryMockSupabase(rows);
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const page1 = await getTicketMessagesPaginatedFromSupabase('wo-lat-1', {
        limit: 50,
        includeCount: false
      });
      assert.equal(page1.success, true);
      assert.equal(page1.data?.messages.length, 50);
      assert.equal(page1.data?.hasMore, true);
      assert.ok(page1.data?.nextCursor?.startsWith('c1.'));
      assert.equal(mock.stats.selectCalls, 1);
      assert.equal(mock.stats.countCalls, 0, 'Initial bounded load with includeCount=false must skip HEAD count');
      assert.equal(mock.stats.limits[0], 51);

      const page2 = await getTicketMessagesPaginatedFromSupabase('wo-lat-1', {
        limit: 50,
        before: page1.data!.nextCursorCreatedAt!,
        beforeId: page1.data!.nextCursorId!,
        includeCount: false
      });
      assert.equal(page2.success, true);
      assert.equal(page2.data?.messages.length, 50);
      assert.equal(page2.data?.hasMore, true);

      const page3 = await getTicketMessagesPaginatedFromSupabase('wo-lat-1', {
        limit: 50,
        before: page2.data!.nextCursor!,
        includeCount: false
      });
      assert.equal(page3.success, true);
      assert.equal(page3.data?.messages.length, 20);
      assert.equal(page3.data?.hasMore, false);

      const allIds = [...page3.data!.messages, ...page2.data!.messages, ...page1.data!.messages].map(m => m.id);
      assert.equal(allIds.length, 120);
      assert.equal(new Set(allIds).size, 120);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('slow/failed history query returns structured error cleanly', async () => {
    const mockFail = createHistoryMockSupabase([], { queryDelayMs: 25, failSelect: true });
    setSupabaseBackendClientForTesting(mockFail.client);
    try {
      const res = await getTicketMessagesPaginatedFromSupabase('wo-lat-1', {
        limit: 50,
        includeCount: false
      });
      assert.equal(res.success, false);
      assert.ok(res.error?.code);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });
});

describe('LIVECHAT-02B1R7R2 Unit Tests — SSE/HTTP Ordering, Stale Fetch & Retry Amplification', () => {
  test('SSE arriving during initial bounded GET and resolving after SSE preserves both messages with zero duplicates', () => {
    const initialPage = [
      makeMsg('m_01', '2026-12-21T08:00:00.000Z'),
      makeMsg('m_02', '2026-12-21T08:01:00.000Z')
    ];
    const sseMsg = makeMsg('m_03', '2026-12-21T08:02:00.000Z', { clientMessageId: 'cli-03' });
    const olderLoaded = makeMsg('m_00', '2026-12-21T07:59:00.000Z');

    // Existing state already contains an older loaded page AND an SSE message that arrived mid-fetch
    const duringFetchState = mergeTicketMessagesSafe([olderLoaded], [sseMsg]);
    // Non-destructive bounded refresh merges initialPage without replaceTicketIds
    const afterRefreshState = mergeTicketMessagesSafe(duringFetchState, initialPage);

    assert.deepEqual(
      afterRefreshState.map(m => m.id),
      ['m_00', 'm_01', 'm_02', 'm_03']
    );

    // HTTP response returning same message with same clientMessageId later does NOT duplicate
    const afterHttpResponse = mergeTicketMessagesSafe(afterRefreshState, [
      makeMsg('m_03', '2026-12-21T08:02:00.000Z', { clientMessageId: 'cli-03' })
    ]);
    assert.deepEqual(
      afterHttpResponse.map(m => m.id),
      ['m_00', 'm_01', 'm_02', 'm_03']
    );

    // Reconnect Delta Sync delivering missed message m_04 recovers it without duplicating m_01..m_03
    const afterDeltaSync = mergeTicketMessagesSafe(afterHttpResponse, [
      makeMsg('m_03', '2026-12-21T08:02:00.000Z', { clientMessageId: 'cli-03' }),
      makeMsg('m_04', '2026-12-21T08:03:00.000Z')
    ]);
    assert.deepEqual(
      afterDeltaSync.map(m => m.id),
      ['m_00', 'm_01', 'm_02', 'm_03', 'm_04']
    );
  });

  test('ticket switch invalidates stale refresh response', () => {
    assert.equal(
      isTicketRefreshStillCurrent({
        signalAborted: true,
        apiCancelled: false,
        capturedSessionEpoch: 1,
        currentSessionEpoch: 1,
        latestSeqForTicket: 2,
        requestSeq: 2
      }),
      false
    );
    assert.equal(
      isTicketRefreshStillCurrent({
        signalAborted: false,
        apiCancelled: false,
        capturedSessionEpoch: 1,
        currentSessionEpoch: 1,
        latestSeqForTicket: 5,
        requestSeq: 4
      }),
      false
    );
  });

  test('apiFetchJson enforces single attempt for maxRetries=0 GET timeout and non-idempotent POST', async () => {
    let getAttempts = 0;
    const getRes = await apiFetchJson('/api/tickets/wo-1/messages?limit=50&includeCount=false', {
      timeoutMs: 30,
      maxRetries: 0,
      fetchImpl: async (_url, init) => {
        getAttempts += 1;
        await new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        });
        throw new Error('unreachable');
      }
    });
    assert.equal(getRes.ok, false);
    assert.equal(getAttempts, 1, 'Timed-out GET with maxRetries=0 must NOT retry and amplify load');

    let postAttempts = 0;
    const postRes = await apiFetchJson('/api/tickets/wo-1/messages', {
      method: 'POST',
      timeoutMs: 30,
      body: JSON.stringify({ text: 'test' }),
      fetchImpl: async () => {
        postAttempts += 1;
        return new Response(JSON.stringify({ success: false, error: 'timeout' }), {
          status: 504,
          headers: { 'content-type': 'application/json' }
        });
      }
    });
    assert.equal(postRes.ok, false);
    assert.equal(postAttempts, 1, 'POST must NOT auto-retry on 504 and risk duplicates');
  });
});

describe('LIVECHAT-02B1R7R2 Static Wiring Tests — Latency & Cursor End-to-End', () => {
  const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

  test('server.ts decouples SSE INSERT broadcast from count/metadata and emits X-Request-Id timings', () => {
    const src = read('server.ts');
    assert.ok(src.includes('export async function runLiveChatPostDeliveryPipeline('));
    assert.ok(src.includes('await runLiveChatPostDeliveryPipeline({'));
    assert.ok(src.includes("res.setHeader('X-Request-Id', requestId);"));
    assert.ok(src.includes('updateWorkOrderChatCountMonotonicInSupabase'));
    assert.equal(src.includes('ticketUpdates.chatMessagesCount ='), false);
    assert.ok(src.includes('preloadedExistingTicket: ticketData'));
  });

  test('AppContext.tsx and supabaseDb.ts enforce bounded initial history and zero retry amplification', () => {
    const appCtx = read('src/context/AppContext.tsx');
    assert.ok(appCtx.includes('const LIVECHAT_INITIAL_HISTORY_LIMIT = 50;'));
    assert.ok(appCtx.includes('?limit=${LIVECHAT_INITIAL_HISTORY_LIMIT}&includeCount=false'));
    assert.ok(appCtx.includes('maxRetries: 0'));
    assert.ok(appCtx.includes('getTicketPaginationCursor'));
    assert.ok(appCtx.includes('commitTicketMessages(prev => mergeTicketMessagesSafe(prev, fetchedMsgs));'));

    const dbSrc = read('src/services/supabaseDb.ts');
    assert.ok(dbSrc.includes('{ maxRetries: 0 }'));
  });

  test('All 3 LiveChat UI callers retain composite cursor objects and chronological oldest fallback', () => {
    for (const rel of [
      'src/components/chat/TicketLiveChat.tsx',
      'src/components/contact/ContactCentreView.tsx',
      'src/components/portals/fullview/FullviewLiveChatSection.tsx'
    ]) {
      const comp = read(rel);
      assert.ok(comp.includes('nextCursorCreatedAt'), `${rel} must retain nextCursorCreatedAt`);
      assert.ok(comp.includes('nextCursorId'), `${rel} must retain nextCursorId`);
      assert.ok(comp.includes('toSafeMessageTimestampMs'), `${rel} must compute oldest persisted message chronologically`);
      assert.ok(comp.includes('loadOlderTicketMessages(') && comp.includes(', 50, beforeId)'), `${rel} must forward beforeId`);
    }
    const fullview = read('src/components/portals/fullview/FullviewLiveChatSection.tsx');
    assert.ok(fullview.includes('getTicketPaginationCursor'));
  });
});
