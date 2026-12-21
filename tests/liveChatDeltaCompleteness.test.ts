import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DELTA_MESSAGES_DEFAULT_CHUNK_SIZE,
  DELTA_MESSAGES_DEFAULT_MAX_CHUNKS_PER_REQUEST,
  encodeTicketMessagesDeltaCursor,
  getTicketMessagesDeltaForTicketsFromSupabase,
  parseTicketMessagesDeltaCursor
} from '../server/supabaseAdapter.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import { shouldAdvanceWatermark } from '../src/services/globalRealtimeSyncService.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function parseCompositeBeforeOr(expr: string): { createdAt: string; id: string } | null {
  const m = expr.match(
    /^created_at\.lt\."?([^",)]+)"?,and\(created_at\.eq\."?([^",)]+)"?,id\.lt\."?([^",)]+)"?\)$/
  );
  if (!m) return null;
  return { createdAt: m[1], id: m[3] };
}

function compareLex(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function createKeysetMockSupabase(
  rows: any[],
  options?: {
    failAtCall?: number;
    failOnProbe?: boolean;
    failError?: any;
    queryDelayMs?: number;
    enforceDbMaxRows?: number;
  }
) {
  const capturedQueries: Array<{
    selectCols: string;
    ticketIds: string[];
    gteVal?: string;
    orExpr?: string;
    limitVal?: number;
    isProbe: boolean;
  }> = [];
  let callIdx = 0;

  const client = {
    from(table: string) {
      assert.equal(table, 'ticket_messages');
      let selectCols = '';
      let ticketIds: string[] = [];
      let gteVal: string | undefined;
      let orExpr: string | undefined;
      let limitVal: number | undefined;

      const builder: any = {
        select(cols: string) {
          selectCols = String(cols || '');
          return builder;
        },
        in(col: string, vals: string[]) {
          assert.equal(col, 'ticket_id');
          ticketIds = vals.map(String);
          return builder;
        },
        gte(col: string, val: string) {
          assert.equal(col, 'created_at');
          gteVal = String(val);
          return builder;
        },
        or(expr: string) {
          orExpr = String(expr);
          return builder;
        },
        order() {
          return builder;
        },
        limit(n: number) {
          limitVal = Number(n);
          return builder;
        },
        then(resolve: any, reject: any) {
          return execute().then(resolve, reject);
        }
      };

      const execute = async () => {
        callIdx += 1;
        const isProbe = selectCols === 'id' && limitVal === 1;
        capturedQueries.push({
          selectCols,
          ticketIds: [...ticketIds],
          gteVal,
          ...(orExpr ? { orExpr } : {}),
          limitVal,
          isProbe
        });
        if (options?.queryDelayMs && options.queryDelayMs > 0) {
          await new Promise(resolve => setTimeout(resolve, options.queryDelayMs));
        }
        if (options?.failOnProbe && isProbe) {
          return { data: null, error: options.failError || { code: '57014', message: 'probe timeout' } };
        }
        if (options?.failAtCall && callIdx === options.failAtCall) {
          return { data: null, error: options.failError || { code: '57014', message: 'statement timeout' } };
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
              if (cMs === beforeMs && compareLex(String(r.id), before.id) < 0) return true;
              return false;
            }
            return true;
          })
          .sort((a, b) => {
            const diff = Date.parse(String(b.created_at)) - Date.parse(String(a.created_at));
            if (diff !== 0) return diff;
            return compareLex(String(b.id), String(a.id));
          });

        const requestedLimit = limitVal ?? matched.length;
        const effectiveLimit =
          options?.enforceDbMaxRows !== undefined
            ? Math.min(requestedLimit, options.enforceDbMaxRows)
            : requestedLimit;
        return { data: matched.slice(0, effectiveLimit), error: null };
      };

      return builder;
    }
  };

  return { client, capturedQueries };
}

function makeDeltaRow(
  id: string,
  ticketId: string,
  createdAtIso: string,
  updatedAtIso?: string
) {
  return {
    id,
    ticket_id: ticketId,
    wo_number: `WO-${ticketId}`,
    sender_id: 'inst-1',
    sender_name: 'Tech',
    sender_role: 'installer',
    message_text: `msg ${id}`,
    attachments: [],
    payload: {
      deliveredTo: ['inst-1'],
      readBy: ['inst-1'],
      updatedAt: updatedAtIso ?? createdAtIso
    },
    created_at: createdAtIso
  };
}

function generateRows(
  count: number,
  options?: {
    nowMs?: number;
    ticketIdFn?: (i: number) => string;
    oldReceiptAtOldest?: boolean;
    equalCreatedAt?: boolean;
  }
) {
  const nowMs = options?.nowMs ?? Date.now();
  const recentIso = new Date(nowMs - 1_500).toISOString();
  const fixedTs = new Date(nowMs - 30 * 60 * 1000).toISOString();
  return Array.from({ length: count }, (_, i) => {
    const isOldReceipt = Boolean(options?.oldReceiptAtOldest && i === 0);
    const createdAt = options?.equalCreatedAt
      ? fixedTs
      : new Date(nowMs - (count - i) * 1000).toISOString();
    const id = isOldReceipt
      ? 'msg-old-receipt-buried'
      : `msg-${String(i).padStart(6, '0')}`;
    const ticketId = options?.ticketIdFn ? options.ticketIdFn(i) : 'wo-1';
    return makeDeltaRow(id, ticketId, createdAt, isOldReceipt ? recentIso : createdAt);
  });
}

describe('LIVECHAT-02B1R7R4 Unit Tests — Cursor Codec, Boundary & Watermark Safety', () => {
  test('encodeTicketMessagesDeltaCursor and parseTicketMessagesDeltaCursor enforce strict validation', () => {
    const validRow = encodeTicketMessagesDeltaCursor({
      v: 1,
      mode: 'row',
      sl: 'wo-001',
      su: 'wo-150',
      t: '2026-12-21T10:00:00.000Z',
      id: 'msg-001',
      es: '2026-12-20T10:00:00.000Z',
      si: '2026-12-21T09:59:55.000Z',
      wt: '2026-12-21T10:00:05.000Z'
    });
    assert.ok(validRow && validRow.startsWith('d1.'));
    const parsedRow = parseTicketMessagesDeltaCursor(validRow);
    assert.equal(parsedRow.valid, true);
    assert.equal(parsedRow.cursor?.mode, 'row');
    assert.equal(parsedRow.cursor?.sl, 'wo-001');
    assert.equal(parsedRow.cursor?.su, 'wo-150');
    assert.equal(parsedRow.cursor?.wt, '2026-12-21T10:00:05.000Z');

    const validNextSlice = encodeTicketMessagesDeltaCursor({
      v: 1,
      mode: 'next_slice',
      su: 'wo-150',
      es: '2026-12-20T10:00:00.000Z',
      si: '2026-12-21T09:59:55.000Z'
    });
    assert.ok(validNextSlice);
    assert.equal(parseTicketMessagesDeltaCursor(validNextSlice).cursor?.mode, 'next_slice');

    // Reject sl > su
    assert.equal(
      encodeTicketMessagesDeltaCursor({
        v: 1,
        mode: 'row',
        sl: 'wo-999',
        su: 'wo-100',
        t: '2026-12-21T10:00:00.000Z',
        id: 'm1',
        es: '2026-12-20T10:00:00.000Z',
        si: '2026-12-21T09:59:55.000Z'
      }),
      null
    );

    // Reject malformed, tampered, wrong prefix, wrong version, bad timestamps, oversized
    assert.equal(parseTicketMessagesDeltaCursor('c1.abc').valid, false);
    assert.equal(parseTicketMessagesDeltaCursor('d1.!!!').valid, false);
    assert.equal(parseTicketMessagesDeltaCursor('d1. ' + validRow!.slice(3)).valid, false);
    const badVer = 'd1.' + Buffer.from(JSON.stringify({ v: 2, mode: 'next_slice', su: 'wo-1', es: '2026-12-20T10:00:00Z', si: '2026-12-21T10:00:00Z' })).toString('base64url');
    assert.equal(parseTicketMessagesDeltaCursor(badVer).code, 'INVALID_DELTA_CURSOR');
    const badTs = 'd1.' + Buffer.from(JSON.stringify({ v: 1, mode: 'next_slice', su: 'wo-1', es: 'not-a-date', si: '2026-12-21T10:00:00Z' })).toString('base64url');
    assert.equal(parseTicketMessagesDeltaCursor(badTs).valid, false);
    assert.equal(parseTicketMessagesDeltaCursor('d1.' + 'a'.repeat(2100)).valid, false);
    // Empty/null means no cursor
    assert.deepEqual(parseTicketMessagesDeltaCursor(null), { valid: true });
    assert.deepEqual(parseTicketMessagesDeltaCursor(''), { valid: true });
  });

  test('detects stalled boundary cursor and refuses to loop infinitely', async () => {
    const now = Date.now();
    const ts = new Date(now - 2_000).toISOString();
    const dupRow = makeDeltaRow('msg-same', 'wo-1', ts);
    const stalledClient = {
      from() {
        const builder: any = {
          select() { return builder; },
          in() { return builder; },
          gte() { return builder; },
          or() { return builder; },
          order() { return builder; },
          limit() { return builder; },
          then(resolve: any, reject: any) {
            return Promise.resolve({ data: [dupRow], error: null }).then(resolve, reject);
          }
        };
        return builder;
      }
    };
    setSupabaseBackendClientForTesting(stalledClient as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(
        ['wo-1'],
        new Date(now - 10_000).toISOString(),
        { chunkSize: 1, maxChunksPerRequest: 5 }
      );
      assert.equal(res.success, false);
      assert.equal(res.isComplete, false);
      assert.equal(res.error?.code, 'INVALID_CURSOR_BOUNDARY');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('watermark contract simulation keeps watermark pinned during incomplete recovery and advances only to page-1 ceiling on completion', () => {
    let watermark = '2026-12-21T10:00:00.000Z';
    const page1Ceiling = '2026-12-21T10:00:10.000Z';
    const page2ServerTime = '2026-12-21T10:00:14.000Z';

    // Page 1 incomplete
    const p1 = { isComplete: false, truncated: true, nextCursor: 'd1.p1', serverTime: page1Ceiling, watermarkCeiling: page1Ceiling };
    if (p1.isComplete && shouldAdvanceWatermark(watermark, p1.watermarkCeiling)) {
      watermark = p1.watermarkCeiling;
    }
    assert.equal(watermark, '2026-12-21T10:00:00.000Z', 'watermark must NOT advance on truncated page 1');

    // Page 2 completes -> advances strictly to pinned page1Ceiling, NOT newer page2ServerTime
    const p2 = { isComplete: true, truncated: false, nextCursor: null, serverTime: page2ServerTime, watermarkCeiling: page1Ceiling };
    if (p2.isComplete && shouldAdvanceWatermark(watermark, p2.watermarkCeiling)) {
      watermark = p2.watermarkCeiling;
    }
    assert.equal(watermark, page1Ceiling, 'watermark must advance only to page-1 start ceiling so concurrent writes are caught next poll');
  });
});

describe('LIVECHAT-02B1R7R4 Mock PostgREST High-Volume Completeness Tests (NOT live DB)', () => {
  test('9,999 rows complete in 1 request with zero probe and explicit completeness contract', async () => {
    const now = Date.now();
    const rows = generateRows(9_999, { nowMs: now });
    const { client, capturedQueries } = createKeysetMockSupabase(rows, { enforceDbMaxRows: 1000 });
    setSupabaseBackendClientForTesting(client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(
        ['wo-1'],
        new Date(now - 10_000).toISOString()
      );
      assert.equal(res.success, true);
      assert.equal(res.isComplete, true);
      assert.equal(res.truncated, false);
      assert.equal(res.hasMore, false);
      assert.equal(res.nextCursor, null);
      assert.equal(res.rawCount, 9_999);
      assert.equal(res.meta?.rawCount, 9_999);
      assert.equal(res.meta?.chunksCount, 10);
      assert.equal(res.meta?.probeCount, 0);
      assert.equal(capturedQueries.every(q => (q.limitVal ?? 0) <= DELTA_MESSAGES_DEFAULT_CHUNK_SIZE), true);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('10,000 exact rows complete in 1 request using 1-row lookahead probe (safe under db-max-rows=1000)', async () => {
    const now = Date.now();
    const rows = generateRows(10_000, { nowMs: now });
    const { client, capturedQueries } = createKeysetMockSupabase(rows, { enforceDbMaxRows: 1000 });
    setSupabaseBackendClientForTesting(client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(
        ['wo-1'],
        new Date(now - 10_000).toISOString()
      );
      assert.equal(res.success, true);
      assert.equal(res.isComplete, true);
      assert.equal(res.truncated, false);
      assert.equal(res.hasMore, false);
      assert.equal(res.nextCursor, null);
      assert.equal(res.rawCount, 10_000);
      assert.equal(res.meta?.chunksCount, 10);
      assert.equal(res.meta?.probeCount, 1);
      assert.equal(capturedQueries.filter(q => q.isProbe).length, 1);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('10,001 rows report incomplete on page 1 and recover buried receipt update on page 2 with zero duplicates', async () => {
    const now = Date.now();
    const sinceIso = new Date(now - 10_000).toISOString();
    const ceilingIso = new Date(now).toISOString();
    const rows = generateRows(10_001, { nowMs: now, oldReceiptAtOldest: true });
    const { client } = createKeysetMockSupabase(rows, { enforceDbMaxRows: 1000 });
    setSupabaseBackendClientForTesting(client as any);
    try {
      const p1 = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso, {
        watermarkCeiling: ceilingIso,
        filterChangedSince: false
      });
      assert.equal(p1.success, true);
      assert.equal(p1.isComplete, false);
      assert.equal(p1.truncated, true);
      assert.equal(p1.hasMore, true);
      assert.equal(p1.rawCount, 10_000);
      assert.ok(p1.nextCursor && p1.nextCursor.startsWith('d1.'));
      assert.equal(p1.meta?.truncationReason, 'chunk_limit');
      assert.equal(p1.meta?.watermarkCeiling, ceilingIso);
      assert.equal((p1.data || []).some(m => m.id === 'msg-old-receipt-buried'), false);

      // Page 2 resumes from continuation cursor and retrieves the buried row
      const p2 = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso, {
        cursor: p1.nextCursor,
        filterChangedSince: false
      });
      assert.equal(p2.success, true);
      assert.equal(p2.isComplete, true);
      assert.equal(p2.truncated, false);
      assert.equal(p2.hasMore, false);
      assert.equal(p2.nextCursor, null);
      assert.equal(p2.rawCount, 1);
      assert.equal(p2.meta?.resumedFromCursor, true);
      assert.equal(p2.meta?.watermarkCeiling, ceilingIso);

      const allIds = [...(p1.data || []), ...(p2.data || [])].map(m => m.id);
      assert.equal(allIds.length, 10_001);
      assert.equal(new Set(allIds).size, 10_001);
      assert.ok(allIds.includes('msg-old-receipt-buried'));
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('20,005 rows with default filterChangedSince=true recover buried old receipt update across 3 pages', async () => {
    const now = Date.now();
    const sinceIso = new Date(now - 5_000).toISOString();
    const ceilingIso = new Date(now).toISOString();
    const rows = generateRows(20_005, { nowMs: now, oldReceiptAtOldest: true });
    const { client } = createKeysetMockSupabase(rows, { enforceDbMaxRows: 1000 });
    setSupabaseBackendClientForTesting(client as any);
    try {
      let cursor: string | null = null;
      let pages = 0;
      let totalRaw = 0;
      const seenReturnedIds = new Set<string>();
      let isComplete = false;
      const seenCursors = new Set<string>();

      while (!isComplete && pages < 10) {
        pages += 1;
        const res = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso, {
          cursor,
          watermarkCeiling: cursor ? undefined : ceilingIso
        });
        assert.equal(res.success, true);
        totalRaw += res.rawCount || 0;
        for (const m of res.data || []) {
          assert.equal(seenReturnedIds.has(m.id), false, `duplicate returned id: ${m.id}`);
          seenReturnedIds.add(m.id);
        }
        isComplete = Boolean(res.isComplete);
        if (!isComplete) {
          assert.ok(res.nextCursor);
          assert.equal(seenCursors.has(res.nextCursor!), false, 'cursor must strictly progress');
          seenCursors.add(res.nextCursor!);
          cursor = res.nextCursor!;
        } else {
          assert.equal(res.nextCursor, null);
          assert.equal(res.meta?.watermarkCeiling, ceilingIso);
        }
      }

      assert.equal(pages, 3);
      assert.equal(isComplete, true);
      assert.equal(totalRaw, 20_005);
      assert.ok(seenReturnedIds.has('msg-old-receipt-buried'), 'buried receipt updated within window must be recovered');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('equal created_at timestamps across chunk and page boundaries have zero skips and zero duplicates', async () => {
    const now = Date.now();
    const rows = generateRows(25, { nowMs: now, equalCreatedAt: true });
    const { client } = createKeysetMockSupabase(rows);
    setSupabaseBackendClientForTesting(client as any);
    try {
      let cursor: string | null = null;
      let pages = 0;
      const collected: string[] = [];
      let isComplete = false;
      while (!isComplete && pages < 10) {
        pages += 1;
        const res = await getTicketMessagesDeltaForTicketsFromSupabase(
          ['wo-1'],
          new Date(now - 60 * 60 * 1000).toISOString(),
          {
            cursor,
            chunkSize: 5,
            maxChunksPerRequest: 2,
            filterChangedSince: false
          }
        );
        assert.equal(res.success, true);
        collected.push(...(res.data || []).map(m => m.id));
        isComplete = Boolean(res.isComplete);
        cursor = res.nextCursor || null;
      }
      assert.equal(pages, 3);
      assert.equal(isComplete, true);
      assert.equal(collected.length, 25);
      assert.equal(new Set(collected).size, 25);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('multiple ticket slices respect request-level chunk budget, resume across slices, and enforce mid-recovery RBAC revocation', async () => {
    const now = Date.now();
    const ticketsPage1 = Array.from({ length: 320 }, (_, i) => `wo-${String(i + 1).padStart(3, '0')}`);
    const sinceIso = new Date(now - 60_000).toISOString();
    const rows = [
      // 11 rows in slice 0 (wo-001..wo-150) — including a row on wo-050 that will be revoked on page 2
      ...Array.from({ length: 10 }, (_, i) =>
        makeDeltaRow(`s0-${String(i).padStart(2, '0')}`, 'wo-001', new Date(now - (20 - i) * 1000).toISOString())
      ),
      makeDeltaRow('s0-revoked', 'wo-050', new Date(now - 35_000).toISOString()),
      makeDeltaRow('s1-row', 'wo-200', new Date(now - 5_000).toISOString()),
      makeDeltaRow('s2-row', 'wo-315', new Date(now - 4_000).toISOString())
    ];
    const { client } = createKeysetMockSupabase(rows);
    setSupabaseBackendClientForTesting(client as any);
    try {
      const p1 = await getTicketMessagesDeltaForTicketsFromSupabase(ticketsPage1, sinceIso, {
        chunkSize: 5,
        maxChunksPerRequest: 2,
        sliceSize: 150,
        filterChangedSince: false
      });
      assert.equal(p1.success, true);
      assert.equal(p1.isComplete, false);
      assert.equal(p1.truncated, true);
      assert.equal(p1.meta?.chunksCount, 2);
      assert.equal(p1.meta?.slicesCount, 1);
      assert.ok(p1.nextCursor);

      // Simulate wo-050 being revoked/reassigned before page 2
      const ticketsPage2 = ticketsPage1.filter(id => id !== 'wo-050');
      const p2 = await getTicketMessagesDeltaForTicketsFromSupabase(ticketsPage2, sinceIso, {
        cursor: p1.nextCursor,
        chunkSize: 5,
        maxChunksPerRequest: 10,
        sliceSize: 150,
        filterChangedSince: false
      });
      assert.equal(p2.success, true);
      assert.equal(p2.isComplete, true);
      assert.equal(p2.nextCursor, null);
      const allIds = [...(p1.data || []), ...(p2.data || [])].map(m => m.id);
      assert.ok(allIds.includes('s1-row'));
      assert.ok(allIds.includes('s2-row'));
      assert.equal(allIds.includes('s0-revoked'), false, 'revoked ticket must NOT leak on continuation page');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('exact slice completion at request chunk budget emits next_slice cursor and never skips remaining slices', async () => {
    const now = Date.now();
    const tickets = ['wo-01', 'wo-02', 'wo-03', 'wo-04'];
    const rows = [
      ...Array.from({ length: 4 }, (_, i) =>
        makeDeltaRow(`a-${i}`, 'wo-01', new Date(now - (10 - i) * 1000).toISOString())
      ),
      makeDeltaRow('b-0', 'wo-04', new Date(now - 2_000).toISOString())
    ];
    const { client } = createKeysetMockSupabase(rows);
    setSupabaseBackendClientForTesting(client as any);
    try {
      const p1 = await getTicketMessagesDeltaForTicketsFromSupabase(
        tickets,
        new Date(now - 60_000).toISOString(),
        { sliceSize: 2, chunkSize: 2, maxChunksPerRequest: 2, filterChangedSince: false }
      );
      assert.equal(p1.success, true);
      assert.equal(p1.isComplete, false);
      assert.equal(p1.truncated, true);
      assert.ok(p1.nextCursor);
      const parsed = parseTicketMessagesDeltaCursor(p1.nextCursor);
      assert.equal(parsed.cursor?.mode, 'next_slice');

      const p2 = await getTicketMessagesDeltaForTicketsFromSupabase(
        tickets,
        new Date(now - 60_000).toISOString(),
        { cursor: p1.nextCursor, sliceSize: 2, chunkSize: 2, maxChunksPerRequest: 2, filterChangedSince: false }
      );
      assert.equal(p2.success, true);
      assert.equal(p2.isComplete, true);
      assert.deepEqual((p2.data || []).map(m => m.id), ['b-0']);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('fails closed on timeout, partial chunk failure, probe failure, and invalid cursor', async () => {
    const now = Date.now();
    const sinceIso = new Date(now - 60_000).toISOString();
    const rows = generateRows(15, { nowMs: now });

    // Partial failure on chunk 2
    const partial = createKeysetMockSupabase(rows, { failAtCall: 2 });
    setSupabaseBackendClientForTesting(partial.client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso, {
        chunkSize: 5,
        maxChunksPerRequest: 5
      });
      assert.equal(res.success, false);
      assert.equal(res.isComplete, false);
      assert.equal(res.nextCursor, null);
    } finally {
      resetSupabaseBackendClientForTesting();
    }

    // Probe failure at boundary
    const probeFail = createKeysetMockSupabase(rows, { failOnProbe: true });
    setSupabaseBackendClientForTesting(probeFail.client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso, {
        chunkSize: 5,
        maxChunksPerRequest: 1
      });
      assert.equal(res.success, false);
      assert.equal(res.isComplete, false);
    } finally {
      resetSupabaseBackendClientForTesting();
    }

    // Invalid cursor fails closed without querying Supabase
    const untouched = createKeysetMockSupabase(rows);
    setSupabaseBackendClientForTesting(untouched.client as any);
    try {
      const res = await getTicketMessagesDeltaForTicketsFromSupabase(['wo-1'], sinceIso, {
        cursor: 'd1.invalid_cursor'
      });
      assert.equal(res.success, false);
      assert.equal(res.error?.code, 'INVALID_DELTA_CURSOR');
      assert.equal(untouched.capturedQueries.length, 0);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });

  test('execution time budget stops cleanly with time_budget truncationReason and resumes to completion', async () => {
    const now = Date.now();
    const rows = generateRows(12, { nowMs: now });
    const { client } = createKeysetMockSupabase(rows, { queryDelayMs: 12 });
    setSupabaseBackendClientForTesting(client as any);
    try {
      const p1 = await getTicketMessagesDeltaForTicketsFromSupabase(
        ['wo-1'],
        new Date(now - 60_000).toISOString(),
        { chunkSize: 4, maxChunksPerRequest: 10, maxExecutionMs: 5, filterChangedSince: false }
      );
      assert.equal(p1.success, true);
      assert.equal(p1.isComplete, false);
      assert.equal(p1.truncated, true);
      assert.equal(p1.meta?.truncationReason, 'time_budget');
      assert.ok(p1.nextCursor);

      const p2 = await getTicketMessagesDeltaForTicketsFromSupabase(
        ['wo-1'],
        new Date(now - 60_000).toISOString(),
        { cursor: p1.nextCursor, chunkSize: 4, maxChunksPerRequest: 10, maxExecutionMs: 5_000, filterChangedSince: false }
      );
      assert.equal(p2.success, true);
      assert.equal(p2.isComplete, true);
      const ids = [...(p1.data || []), ...(p2.data || [])].map(m => m.id);
      assert.equal(ids.length, 12);
      assert.equal(new Set(ids).size, 12);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  });
});

describe('LIVECHAT-02B1R7R4 Static Wiring Tests — Server Completeness, Client Watermark & Retry Safety', () => {
  test('server.ts validates msgCursor, exposes completeness contract, logs non-PII counters, and preserves RBAC', () => {
    const serverSrc = read('server.ts');
    assert.ok(serverSrc.includes('parseTicketMessagesDeltaCursor'));
    assert.ok(serverSrc.includes('INVALID_DELTA_CURSOR'));
    assert.ok(serverSrc.includes('ticketMessagesComplete: msgIsComplete'));
    assert.ok(serverSrc.includes('ticketMessagesTruncated: msgTruncated'));
    assert.ok(serverSrc.includes('ticketMessagesNextCursor: msgNextCursor'));
    assert.ok(serverSrc.includes('msgProbeCount'));
    assert.ok(serverSrc.includes('msgMemoryRssDeltaBytes'));
    assert.ok(serverSrc.includes('watermarkCeiling: msgResumedFromCursor ? undefined : requestStartedIso'));
    assert.ok(serverSrc.includes('scopeTicketsForUser(headsRes.data, user, todayWIB)'));
    assert.ok(serverSrc.includes('recommendedPollMs: 10000'));
  });

  test('AppContext.tsx guards watermark advancement on incomplete/truncated responses and caps fast recovery', () => {
    const appCtx = read('src/context/AppContext.tsx');
    assert.ok(appCtx.includes('deltaRecoveryCursorRef'));
    assert.ok(appCtx.includes('deltaRecoverySinceRef'));
    assert.ok(appCtx.includes('deltaRecoveryAttemptsRef'));
    assert.ok(appCtx.includes('deltaRecoveryStalledRef'));
    assert.ok(appCtx.includes("deltaParams.set('msgCursor', activeRecoveryCursor)"));
    assert.ok(appCtx.includes('const MAX_FAST_RECOVERY_PAGES = 10;'));
    assert.ok(appCtx.includes('!deltaRecoveryCursorRef.current &&'));
    assert.ok(appCtx.includes('const safeWatermarkCandidate = activeRecoveryCursor'));
    assert.ok(appCtx.includes('deltaRecoveryStalledRef.current = nextAttempts >= MAX_FAST_RECOVERY_PAGES'));
    assert.ok(!appCtx.includes('deltaSyncRetryTimerRef.current = setTimeout('));
  });

  test('server/supabaseAdapter.ts preserves 24h lookback and bounded defaults safe for PostgREST db-max-rows=1000', () => {
    assert.equal(DELTA_MESSAGES_DEFAULT_CHUNK_SIZE, 1000);
    assert.equal(DELTA_MESSAGES_DEFAULT_MAX_CHUNKS_PER_REQUEST, 10);
    const adapterSrc = read('server/supabaseAdapter.ts');
    assert.ok(adapterSrc.includes('DELTA_MESSAGES_LOOKBACK_HOURS = 24'));
    assert.ok(adapterSrc.includes('.limit(1)'));
    assert.ok(adapterSrc.includes('buildTicketMessageBeforeFilter'));
  });
});
