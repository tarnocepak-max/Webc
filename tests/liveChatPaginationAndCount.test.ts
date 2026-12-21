import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTicketMessageBeforeFilter,
  compareTicketMessagesChronological,
  countTicketMessagesInSupabase,
  encodeTicketMessageCursor,
  getTicketMessagesFromSupabase,
  getTicketMessagesPaginatedFromSupabase,
  parseTicketMessageCursor,
  TICKET_MESSAGES_NON_PAGINATED_LIMIT
} from '../server/supabaseAdapter.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';

type MockMsgRow = {
  id: string;
  ticket_id: string;
  wo_number: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  message_text: string;
  attachments: any[];
  payload: Record<string, any>;
  created_at: string;
};

function makeRow(id: string, createdAt: string, overrides: Partial<MockMsgRow> = {}): MockMsgRow {
  return {
    id,
    ticket_id: overrides.ticket_id ?? 'tkt-pg-1',
    wo_number: overrides.wo_number ?? 'WO-PG-001',
    sender_id: overrides.sender_id ?? 'u-1',
    sender_name: overrides.sender_name ?? 'Tester',
    sender_role: overrides.sender_role ?? 'installer',
    message_text: overrides.message_text ?? `Msg ${id}`,
    attachments: overrides.attachments ?? [],
    payload: overrides.payload ?? {},
    created_at: createdAt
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

function evalSimpleCondition(row: MockMsgRow, cond: string): boolean {
  const c = cond.trim();
  if (c.startsWith('and(') && c.endsWith(')')) {
    const inner = splitTopLevelCommas(c.slice(4, -1));
    return inner.every(part => evalSimpleCondition(row, part));
  }
  const m = c.match(/^([a-z_]+)\.(eq|lt|gt|gte|lte)\.([\s\S]+)$/);
  if (!m) throw new Error(`Unsupported mock PostgREST condition: ${c}`);
  const [, col, op, rawVal] = m;
  const val = unquotePostgrestVal(rawVal);
  const rowVal = String((row as any)[col] ?? '');

  if (col === 'created_at') {
    const cmp = compareTicketMessagesChronological(
      { created_at: rowVal, id: '' },
      { created_at: val, id: '' }
    );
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
 * PostgREST-faithful in-memory mock for `ticket_messages`:
 * - Enforces PostgREST default 1,000-row max cap per query
 * - Supports chained `.or()` clauses AND-ed together (matching PostgREST 9+)
 * - Supports `and(...)` inside `.or(...)` composite cursor expressions
 * - Supports `.order()` chaining with microsecond timestamp + code-unit ID tie-breaker
 * - Supports `{ count: 'exact', head: true }`
 * - Tracks query/count call stats and supports error injection + mid-pagination hooks
 */
function createPostgrestMockSupabase(
  rowsRef: MockMsgRow[],
  options?: {
    postgrestMaxRows?: number;
    failCountQuery?: boolean;
    onBeforeSelect?: (selectCount: number) => void;
    mutateRowsOnBoundary?: (rows: MockMsgRow[]) => MockMsgRow[];
  }
) {
  const maxRows = options?.postgrestMaxRows ?? 1000;
  const stats = {
    selectCalls: 0,
    countCalls: 0,
    orClauses: [] as string[][],
    limitsRequested: [] as number[]
  };

  const client: any = {
    from(table: string) {
      if (table !== 'ticket_messages') {
        throw new Error(`Unexpected table in mock: ${table}`);
      }
      const state: {
        isCountHead: boolean;
        orGroups: string[];
        ltFilters: Array<{ col: string; val: string }>;
        orders: Array<{ col: string; ascending: boolean }>;
        limitVal: number | null;
        rangeVal: [number, number] | null;
      } = {
        isCountHead: false,
        orGroups: [],
        ltFilters: [],
        orders: [],
        limitVal: null,
        rangeVal: null
      };

      const execute = async () => {
        if (state.isCountHead) {
          stats.countCalls += 1;
          if (options?.failCountQuery) {
            return { count: null, data: null, error: { message: 'COUNT_FAILED_SIMULATED', code: '57014' } };
          }
        } else {
          stats.selectCalls += 1;
          options?.onBeforeSelect?.(stats.selectCalls);
        }

        if (state.orGroups.length > 0) {
          stats.orClauses.push([...state.orGroups]);
        }
        if (state.limitVal !== null) {
          stats.limitsRequested.push(state.limitVal);
        }

        let matched = rowsRef.slice();
        // PostgREST AND-combines multiple .or() query parameters
        for (const group of state.orGroups) {
          const parts = splitTopLevelCommas(group);
          matched = matched.filter(r => parts.some(part => evalSimpleCondition(r, part)));
        }
        for (const f of state.ltFilters) {
          matched = matched.filter(r => evalSimpleCondition(r, `${f.col}.lt.${f.val}`));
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
                const av = String((a as any)[o.col] ?? '');
                const bv = String((b as any)[o.col] ?? '');
                cmp = av < bv ? -1 : av > bv ? 1 : 0;
              }
              if (cmp !== 0) return o.ascending ? cmp : -cmp;
            }
            return 0;
          });
        }

        if (state.rangeVal) {
          const [start, end] = state.rangeVal;
          matched = matched.slice(start, end + 1);
        } else if (state.limitVal !== null) {
          matched = matched.slice(0, Math.min(state.limitVal, maxRows));
        } else {
          matched = matched.slice(0, maxRows);
        }

        if (options?.mutateRowsOnBoundary) {
          matched = options.mutateRowsOnBoundary(matched);
        }

        return { data: matched, error: null };
      };

      const builder: any = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact' && opts?.head === true) {
            state.isCountHead = true;
          }
          return builder;
        },
        or(expr: string) {
          state.orGroups.push(expr);
          return builder;
        },
        lt(col: string, val: string) {
          state.ltFilters.push({ col, val });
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
        range(start: number, end: number) {
          state.rangeVal = [start, end];
          return builder;
        },
        then(resolve: any, reject: any) {
          return execute().then(resolve, reject);
        }
      };

      return builder;
    }
  };

  return { client, stats };
}

describe('B1R7 Backend Pagination & Authoritative Count (Mock PostgREST Contract — NOT live DB)', () => {
  test('1-7: unique timestamps, identical timestamps across page boundary, zero skips/duplicates/overlap, final hasMore=false', async () => {
    const tSame = '2026-12-21T08:00:00.123456+00:00';
    const rows: MockMsgRow[] = [
      makeRow('msg_001', '2026-12-21T07:59:00.000Z'),
      makeRow('msg_002', tSame),
      makeRow('msg_003', tSame),
      makeRow('msg_004', tSame),
      makeRow('msg_005', tSame),
      makeRow('msg_006', tSame),
      makeRow('msg_007', tSame),
      makeRow('msg_008', '2026-12-21T08:01:00.000Z'),
      makeRow('msg_009', '2026-12-21T08:02:00.000Z'),
      makeRow('msg_010', '2026-12-21T08:03:00.000Z'),
      // Noise from another ticket MUST NOT leak
      makeRow('other_1', tSame, { ticket_id: 'tkt-other', wo_number: 'WO-OTHER' })
    ];

    const mock = createPostgrestMockSupabase(rows);
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const collected: any[] = [];
      const seenIds = new Set<string>();
      let cursor: string | undefined;
      let pages = 0;

      while (true) {
        pages += 1;
        assert.ok(pages <= 20, 'Pagination must never infinite loop');
        const res = await getTicketMessagesPaginatedFromSupabase('tkt-pg-1', {
          limit: 3,
          before: cursor
        });
        assert.equal(res.success, true);
        assert.ok(res.data);

        // First page fetches authoritative HEAD exact count; subsequent pages skip redundant count query
        if (pages === 1) {
          assert.equal(res.data.totalMessagesCount, 10);
          assert.equal(res.data.countSource, 'server_exact');
          assert.equal(res.data.countIsExact, true);
        } else {
          assert.equal(res.data.totalMessagesCount, undefined);
        }

        // Verify no overlap with previously collected pages
        for (const msg of res.data.messages) {
          assert.ok(!seenIds.has(msg.id), `Duplicate message across pages: ${msg.id}`);
          seenIds.add(msg.id);
        }
        // Prepend older page to keep chronological order
        collected.unshift(...res.data.messages);

        if (!res.data.hasMore) {
          assert.equal(res.data.nextCursor, null);
          break;
        }
        assert.ok(res.data.nextCursor?.startsWith('c1.'), 'nextCursor must be composite c1. token');
        assert.notEqual(res.data.nextCursor, cursor, 'Cursor must advance strictly');
        cursor = res.data.nextCursor!;
      }

      assert.equal(pages, 4);
      assert.equal(mock.stats.countCalls, 1, 'HEAD count must run only on initial page by default');
      assert.deepEqual(
        collected.map(m => m.id),
        [
          'msg_001',
          'msg_002',
          'msg_003',
          'msg_004',
          'msg_005',
          'msg_006',
          'msg_007',
          'msg_008',
          'msg_009',
          'msg_010'
        ]
      );
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('2-4: pagination remains stable when a new message arrives mid-pagination', async () => {
    const rows: MockMsgRow[] = [
      makeRow('m_01', '2026-12-21T08:00:00.000Z'),
      makeRow('m_02', '2026-12-21T08:00:00.000Z'),
      makeRow('m_03', '2026-12-21T08:00:00.000Z'),
      makeRow('m_04', '2026-12-21T08:01:00.000Z')
    ];
    const mock = createPostgrestMockSupabase(rows);
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const p1 = await getTicketMessagesPaginatedFromSupabase('tkt-pg-1', { limit: 2 });
      assert.equal(p1.success, true);
      assert.deepEqual(p1.data?.messages.map(m => m.id), ['m_03', 'm_04']);
      assert.equal(p1.data?.hasMore, true);

      // Concurrent new insert arrives BETWEEN page 1 and page 2
      rows.push(makeRow('m_05', '2026-12-21T08:02:00.000Z'));

      const p2 = await getTicketMessagesPaginatedFromSupabase('tkt-pg-1', {
        limit: 2,
        before: p1.data?.nextCursor || undefined
      });
      assert.equal(p2.success, true);
      assert.deepEqual(p2.data?.messages.map(m => m.id), ['m_01', 'm_02']);
      assert.equal(p2.data?.hasMore, false);
      assert.equal(p2.data?.isComplete, false, 'Older page alone must NOT declare full head completeness');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('8: non-paginated 20,000 cap reports hasMore=true, truncated=true, isComplete=false, valid nextCursor, and authoritative count', async () => {
    const baseMs = Date.parse('2026-12-20T00:00:00.000Z');
    const total = TICKET_MESSAGES_NON_PAGINATED_LIMIT + 5; // 20,005 rows
    const rows: MockMsgRow[] = [];
    for (let i = 0; i < total; i++) {
      rows.push(
        makeRow(`m_${String(i).padStart(5, '0')}`, new Date(baseMs + i * 1000).toISOString())
      );
    }
    const mock = createPostgrestMockSupabase(rows, { postgrestMaxRows: 1000 });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const fullRes = await getTicketMessagesFromSupabase('tkt-pg-1');
      assert.equal(fullRes.success, true);
      assert.equal(fullRes.data?.length, 20000);
      assert.equal(fullRes.hasMore, true, 'Must NOT silently report hasMore=false when rows remain past 20,000');
      assert.equal(fullRes.truncated, true);
      assert.equal(fullRes.isComplete, false);
      assert.equal(fullRes.totalMessagesCount, 20005);
      assert.equal(fullRes.countSource, 'server_exact');
      assert.equal(fullRes.countIsExact, true);
      assert.ok(fullRes.nextCursor?.startsWith('c1.'));

      // Verify all chunk requests stayed well below PostgREST 1,000-row cap
      assert.ok(mock.stats.limitsRequested.every(l => l <= 501));

      // Verify oldest retained row is m_00005 and nextCursor fetches the remaining 5 oldest rows cleanly
      assert.equal(fullRes.data?.[0].id, 'm_00005');
      assert.equal(fullRes.data?.[fullRes.data.length - 1].id, 'm_20004');

      const remainder = await getTicketMessagesPaginatedFromSupabase('tkt-pg-1', {
        limit: 10,
        before: fullRes.nextCursor!
      });
      assert.equal(remainder.success, true);
      assert.equal(remainder.data?.hasMore, false);
      assert.deepEqual(
        remainder.data?.messages.map(m => m.id),
        ['m_00000', 'm_00001', 'm_00002', 'm_00003', 'm_00004']
      );
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('9: invalid cursors are rejected safely with INVALID_CURSOR and never reset to page 1', async () => {
    const rows = [makeRow('m_1', '2026-12-21T08:00:00.000Z')];
    const mock = createPostgrestMockSupabase(rows);
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const badCases: Array<[string | undefined, string | undefined]> = [
        ['not-a-date', undefined],
        ['c1.!!!invalid-base64!!!', undefined],
        [`c1.${Buffer.from(JSON.stringify({ t: 'bad', id: 'm_1' })).toString('base64url')}`, undefined],
        [`c1.${Buffer.from(JSON.stringify({ t: '2026-12-21T08:00:00.000Z', id: '' })).toString('base64url')}`, undefined],
        [undefined, 'm_1'],
        ['2026-12-21T08:00:00.000Z', 'bad"id'],
        ['2026-12-21T08:00:00.000Z', 'x'.repeat(250)]
      ];
      for (const [before, beforeId] of badCases) {
        const parsed = parseTicketMessageCursor(before, beforeId);
        assert.equal(parsed.valid, false, `Expected invalid cursor for before=${before}, beforeId=${beforeId}`);
        const res = await getTicketMessagesPaginatedFromSupabase('tkt-pg-1', { before, beforeId });
        assert.equal(res.success, false);
        assert.equal(res.error?.code, 'INVALID_CURSOR');
      }
      assert.equal(mock.stats.selectCalls, 0, 'Invalid cursors must not hit Supabase');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('10: stalled cursor stops pagination safely instead of looping infinitely', async () => {
    const tSame = '2026-12-21T08:00:00.000Z';
    const cursor = encodeTicketMessageCursor(tSame, 'm_5')!;
    const rows = [
      makeRow('m_1', tSame),
      makeRow('m_2', tSame)
    ];
    // Simulate broken DB response repeating the exact same boundary row
    const mock = createPostgrestMockSupabase(rows, {
      mutateRowsOnBoundary: () => [makeRow('m_5', tSame), makeRow('m_6', tSame)]
    });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const res = await getTicketMessagesPaginatedFromSupabase('tkt-pg-1', {
        limit: 1,
        before: cursor
      });
      assert.equal(res.success, false);
      assert.equal(res.error?.code, 'CURSOR_STALLED');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('11, 13 & 14: authoritative HEAD exact count handles concurrent inserts and returns failure on count error', async () => {
    const rows: MockMsgRow[] = [
      makeRow('m_1', '2026-12-21T08:00:00.000Z'),
      makeRow('m_2', '2026-12-21T08:00:00.000Z')
    ];
    const mockOk = createPostgrestMockSupabase(rows);
    setSupabaseBackendClientForTesting(mockOk.client);
    try {
      // Simulate two concurrent inserts completing before count reads
      await Promise.all([
        Promise.resolve().then(() => rows.push(makeRow('m_3', '2026-12-21T08:01:00.000Z'))),
        Promise.resolve().then(() => rows.push(makeRow('m_4', '2026-12-21T08:01:00.000Z')))
      ]);
      const countRes = await countTicketMessagesInSupabase('tkt-pg-1');
      assert.equal(countRes.success, true);
      assert.equal(countRes.data?.count, 4);
      assert.equal(countRes.data?.source, 'server_exact');
      assert.equal(countRes.data?.isExact, true);
    } finally {
      resetSupabaseBackendClientForTesting();
    }

    // Count query failure -> never fake exact count
    const mockFail = createPostgrestMockSupabase(rows, { failCountQuery: true });
    setSupabaseBackendClientForTesting(mockFail.client);
    try {
      const failCount = await countTicketMessagesInSupabase('tkt-pg-1');
      assert.equal(failCount.success, false);

      const pageWithFailedCount = await getTicketMessagesPaginatedFromSupabase('tkt-pg-1', {
        limit: 2,
        includeCount: true
      });
      assert.equal(pageWithFailedCount.success, true);
      assert.equal(pageWithFailedCount.data?.hasMore, true);
      assert.equal(pageWithFailedCount.data?.totalMessagesCount, null);
      assert.equal(pageWithFailedCount.data?.countSource, 'unknown');
      assert.equal(pageWithFailedCount.data?.countIsExact, false);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('composite filter properly quotes PostgREST reserved chars (+ and :) in timestamps', () => {
    const parsed = parseTicketMessageCursor('2026-12-21T08:00:00.123456+07:00', 'msg_abc-1');
    assert.equal(parsed.valid, true);
    assert.equal(parsed.mode, 'composite');
    if (parsed.valid && parsed.mode === 'composite') {
      const filter = buildTicketMessageBeforeFilter({
        mode: 'composite',
        createdAt: parsed.createdAt,
        id: parsed.id
      });
      assert.equal(
        filter,
        'created_at.lt."2026-12-21T08:00:00.123456+07:00",and(created_at.eq."2026-12-21T08:00:00.123456+07:00",id.lt.msg_abc-1)'
      );
    }
  });
});
