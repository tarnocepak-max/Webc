import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apiFetchJson,
  parseSafeApiResponse,
  runBoundedConcurrency,
  DEFAULT_API_TIMEOUT_MS,
  HEAVY_API_TIMEOUT_MS
} from '../src/utils/apiClient.ts';
import {
  startImportPurgeOperation,
  startBulkSoftDeleteOperation,
  stepSoftDeleteOperation,
  loadSoftDeleteOperation,
  getActiveOrRecentSoftDeleteOperations,
  validateImportDateRetentionWIB,
  DEFAULT_SOFT_DELETE_CHUNK_SIZE
} from './softDeleteJobService.ts';
import { PROTECTED_PRODUCTION_WO_IDS } from './supabaseAdapter.ts';
import { getJakartaDateStringServer } from './woClassificationService.ts';
import type { LocalStoreBridge } from './centralizedDeletionService.ts';

function createSoftDeleteTestBridge(seedTickets: any[] = []): {
  bridge: LocalStoreBridge;
  audits: any[];
  broadcasts: any[];
} {
  const audits: any[] = [];
  const broadcasts: any[] = [];
  const db: any = {
    tickets: seedTickets,
    assignmentHistory: [],
    technicalReports: [],
    ticketMessages: [],
    attachments: [],
    storageMetadata: [],
    importHistory: [],
    importJobs: [],
    importStagingRows: [],
    users: [],
    contractors: [],
    coverageAreas: [],
    templates: [],
    deletionLogs: [],
    deletionOperations: [],
    softDeleteOperations: [],
    auditLogs: [],
    appSettings: {}
  };

  const bridge: LocalStoreBridge = {
    db,
    saveDatabaseToDisk: () => {},
    logServerAuditAsync: async (action, entity, entityId, details, user, extra) => {
      audits.push({ action, entity, entityId, details, user, extra });
    },
    broadcastSupabaseChange: (table, event, payload) => {
      broadcasts.push({ table, event, payload });
    },
    revokeUserSessions: () => {},
    isSupabaseMode: () => false,
    isLocalJsonModeAllowed: () => true
  };

  return { bridge, audits, broadcasts };
}

function makeImportedWos(count: number, importDate: string, prefix = 'WO-IMP'): any[] {
  return Array.from({ length: count }, (_, idx) => {
    const seq = String(idx + 1).padStart(4, '0');
    return {
      id: `wo_imp_test_${prefix}_${seq}`,
      woNumber: `${prefix}-${seq}`,
      idCustomer: String(2000000 + idx),
      customerName: `Customer Uji ${seq}`,
      importDate,
      date: importDate,
      appointmentDate: importDate,
      status: 'Requested',
      isDeleted: false,
      isArchived: false
    };
  });
}

const SUPERADMIN = { id: 'sa-hardening-1', name: 'Super Admin Test', role: 'super_admin' };

// ==============================================================================
// 1. CLIENT API TRANSPORT & RESILIENCE TESTS
// ==============================================================================

test('apiFetchJson distinguishes timeout vs caller abort cleanly', async () => {
  assert.ok(DEFAULT_API_TIMEOUT_MS > 0 && HEAVY_API_TIMEOUT_MS < 30_000);

  const slowFetch = (_url: string, init: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  const timeoutRes = await apiFetchJson('/api/test-timeout', {
    method: 'POST',
    timeoutMs: 30,
    fetchImpl: slowFetch
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.timedOut, true);
  assert.equal(timeoutRes.cancelled, false);
  assert.equal(timeoutRes.code, 'TIMEOUT');
  assert.equal(timeoutRes.status, 408);

  const userController = new AbortController();
  setTimeout(() => userController.abort(), 15);
  const cancelRes = await apiFetchJson('/api/test-cancel', {
    method: 'GET',
    timeoutMs: 5000,
    signal: userController.signal,
    fetchImpl: slowFetch
  });
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.cancelled, true);
  assert.equal(cancelRes.timedOut, false);
  assert.equal(cancelRes.code, 'CANCELLED');
});

test('parseSafeApiResponse and apiFetchJson guard against HTML warmup and 502 gateway pages', async () => {
  const warmupHtml = '<!doctype html><html><head><title>Starting server...</title></head><body>Please wait while your application starts</body></html>';
  const warmupResponse = new Response(warmupHtml, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
  const parsedWarmup = await parseSafeApiResponse(warmupResponse, '/api/sync/delta');
  assert.equal(parsedWarmup.ok, false);
  assert.equal(parsedWarmup.isHtml, true);
  assert.equal(parsedWarmup.isWarmupHtml, true);
  assert.equal(parsedWarmup.code, 'HTML_WARMUP_ERROR');
  assert.equal(parsedWarmup.isTransient, true);

  const badGatewayHtml = '<html><body><h1>502 Bad Gateway</h1></body></html>';
  const proxyRes = await apiFetchJson('/api/tickets/purge', {
    method: 'POST',
    fetchImpl: async () =>
      new Response(badGatewayHtml, {
        status: 502,
        headers: { 'Content-Type': 'text/html' }
      })
  });
  assert.equal(proxyRes.ok, false);
  assert.equal(proxyRes.isHtmlError, true);
  assert.equal(proxyRes.code, 'HTML_PROXY_ERROR');
  assert.equal(proxyRes.isTransient, true);
});

test('apiFetchJson retries safe GET/idempotent requests only and never double-submits unsafe POST', async () => {
  let getAttempts = 0;
  const getRes = await apiFetchJson<{ ok: boolean }>('/api/health-check', {
    method: 'GET',
    maxRetries: 2,
    retryDelayMs: 5,
    fetchImpl: async () => {
      getAttempts++;
      if (getAttempts < 2) {
        return new Response(JSON.stringify({ error: 'Temporary busy' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  });
  assert.equal(getRes.ok, true);
  assert.equal(getAttempts, 2);

  let unsafePostAttempts = 0;
  const postRes = await apiFetchJson('/api/tickets/unsafe-write', {
    method: 'POST',
    maxRetries: 3, // Must be ignored because POST without idempotent: true is unsafe
    retryDelayMs: 5,
    fetchImpl: async () => {
      unsafePostAttempts++;
      return new Response(JSON.stringify({ error: 'Gateway timeout' }), {
        status: 504,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  });
  assert.equal(postRes.ok, false);
  assert.equal(unsafePostAttempts, 1);

  let idempotentPostAttempts = 0;
  const idempotentRes = await apiFetchJson('/api/tickets/idempotent-step', {
    method: 'POST',
    idempotent: true,
    maxRetries: 1,
    retryDelayMs: 5,
    fetchImpl: async () => {
      idempotentPostAttempts++;
      if (idempotentPostAttempts === 1) {
        return new Response(JSON.stringify({ error: 'Retryable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  });
  assert.equal(idempotentRes.ok, true);
  assert.equal(idempotentPostAttempts, 2);
});

test('runBoundedConcurrency limits peak concurrency while preserving result ordering', async () => {
  let active = 0;
  let peak = 0;
  const items = Array.from({ length: 15 }, (_, i) => i + 1);

  const results = await runBoundedConcurrency(items, 4, async item => {
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 10));
    active--;
    return item * 2;
  });

  assert.ok(peak <= 4 && peak >= 1, `Expected peak concurrency <= 4, got ${peak}`);
  assert.deepEqual(
    results,
    items.map(x => x * 2)
  );
});

function wibDateDaysAgo(daysAgo = 0): string {
  return getJakartaDateStringServer(new Date(Date.now() - daysAgo * 86_400_000));
}

// ==============================================================================
// 2. SERVER CHUNKED SOFT-DELETE JOB ENGINE TESTS (1 WO -> 430 WOs)
// ==============================================================================

test('Soft delete import job enforces Superadmin RBAC, valid reason, and 7-day WIB retention window', async () => {
  const todayWIB = wibDateDaysAgo(0);
  const oldWIB = wibDateDaysAgo(10);
  const { bridge } = createSoftDeleteTestBridge(makeImportedWos(3, todayWIB));

  for (const role of ['dispatch', 'leader', 'installer']) {
    const res = await startImportPurgeOperation(
      bridge,
      { id: `u-${role}`, name: role, role },
      todayWIB,
      'Alasan valid hapus batch'
    );
    assert.equal(res.success, false);
    assert.equal(res.statusCode, 403);
    assert.equal(res.code, 'FORBIDDEN_ROLE');
  }

  const shortReason = await startImportPurgeOperation(bridge, SUPERADMIN, todayWIB, 'abc');
  assert.equal(shortReason.success, false);
  assert.equal(shortReason.statusCode, 400);
  assert.equal(shortReason.code, 'INVALID_REASON');

  const retentionCheck = validateImportDateRetentionWIB(oldWIB);
  assert.equal(retentionCheck.valid, false);
  assert.equal(retentionCheck.code, 'RETENTION_WINDOW_EXCEEDED');

  const oldRes = await startImportPurgeOperation(
    bridge,
    SUPERADMIN,
    oldWIB,
    'Hapus data lama melebihi 7 hari'
  );
  assert.equal(oldRes.success, false);
  assert.equal(oldRes.code, 'RETENTION_WINDOW_EXCEEDED');
});

test('Chunked import purge completes cleanly for 1 WO and 430 WOs without losing or duplicating records', async () => {
  const todayWIB = wibDateDaysAgo(0);
  const otherDateWIB = wibDateDaysAgo(1);

  // 1 WO case
  {
    const { bridge, audits } = createSoftDeleteTestBridge(makeImportedWos(1, todayWIB, 'WO-ONE'));
    const startRes = await startImportPurgeOperation(
      bridge,
      SUPERADMIN,
      todayWIB,
      'Hapus 1 tiket import uji coba'
    );
    assert.equal(startRes.success, true);
    assert.equal(startRes.operation?.totalCount, 1);

    const stepRes = await stepSoftDeleteOperation(bridge, SUPERADMIN, startRes.operation!.operationId);
    assert.equal(stepRes.success, true);
    assert.equal(stepRes.operation?.status, 'completed');
    assert.equal(stepRes.operation?.succeededCount, 1);
    assert.equal(bridge.db.tickets[0].isDeleted, true);
    assert.equal(audits.length, 1);
  }

  // 430 WOs regression case + unrelated date untouched
  {
    const target430 = makeImportedWos(430, todayWIB, 'WO-430');
    const keepOtherDay = makeImportedWos(12, otherDateWIB, 'WO-KEEP');
    const { bridge, audits } = createSoftDeleteTestBridge([...target430, ...keepOtherDay]);

    const startRes = await startImportPurgeOperation(
      bridge,
      SUPERADMIN,
      todayWIB,
      'Pembersihan 430 tiket import bermasalah'
    );
    assert.equal(startRes.success, true);
    assert.equal(startRes.operation?.totalCount, 430);
    assert.equal(startRes.operation?.chunkSize, DEFAULT_SOFT_DELETE_CHUNK_SIZE);

    let op = startRes.operation!;
    let steps = 0;
    while (op.status !== 'completed' && op.status !== 'partial' && op.status !== 'failed') {
      const stepRes = await stepSoftDeleteOperation(bridge, SUPERADMIN, op.operationId);
      assert.equal(stepRes.success, true);
      op = stepRes.operation!;
      steps++;
      assert.ok(steps <= 10, 'Loop safeguard exceeded');
    }

    assert.equal(steps, Math.ceil(430 / DEFAULT_SOFT_DELETE_CHUNK_SIZE)); // 6 chunks at 80/chunk
    assert.equal(op.status, 'completed');
    assert.equal(op.succeededCount, 430);
    assert.equal(op.processedCount, 430);
    assert.equal(op.failedCount, 0);

    const deletedTargetCount = bridge.db.tickets.filter(
      (t: any) => t.importDate === todayWIB && t.isDeleted === true
    ).length;
    const untouchedOtherCount = bridge.db.tickets.filter(
      (t: any) => t.importDate === otherDateWIB && t.isDeleted === false
    ).length;

    assert.equal(deletedTargetCount, 430);
    assert.equal(untouchedOtherCount, 12);
    assert.equal(audits.length, 1, 'Summary audit log must be recorded exactly once upon completion');
    assert.equal(bridge.db.deletionLogs.length, 1);
  }
});

test('Chunked soft delete resumes mid-way after simulated timeout/disconnect and deduplicates duplicate starts', async () => {
  const todayWIB = wibDateDaysAgo(0);
  const wos = makeImportedWos(430, todayWIB, 'WO-RESUME');
  const { bridge, audits } = createSoftDeleteTestBridge(wos);

  const startRes = await startImportPurgeOperation(
    bridge,
    SUPERADMIN,
    todayWIB,
    'Uji resume setelah timeout di tengah proses'
  );
  assert.equal(startRes.success, true);
  const opId = startRes.operation!.operationId;

  // Duplicate start while preparing/processing must reuse same operationId
  const dupRes = await startImportPurgeOperation(
    bridge,
    SUPERADMIN,
    todayWIB,
    'Uji resume setelah timeout di tengah proses'
  );
  assert.equal(dupRes.success, true);
  assert.equal(dupRes.reused, true);
  assert.equal(dupRes.operation?.operationId, opId);

  // Execute only 2 chunks (160 / 430) then simulate network timeout interruption
  await stepSoftDeleteOperation(bridge, SUPERADMIN, opId);
  await stepSoftDeleteOperation(bridge, SUPERADMIN, opId);

  const midState = await loadSoftDeleteOperation(bridge, opId);
  assert.ok(midState);
  assert.equal(midState!.status, 'processing');
  assert.equal(midState!.processedCount, 160);
  assert.equal(midState!.succeededCount, 160);

  const activeList = await getActiveOrRecentSoftDeleteOperations(bridge, SUPERADMIN);
  assert.ok(activeList.some(x => x.operationId === opId && x.status === 'processing'));

  // Resume remaining chunks
  let op = midState!;
  while (op.status === 'preparing' || op.status === 'processing') {
    const res = await stepSoftDeleteOperation(bridge, SUPERADMIN, op.operationId);
    assert.equal(res.success, true);
    op = res.operation!;
  }

  // Calling step again after completion is idempotent
  const extraStep = await stepSoftDeleteOperation(bridge, SUPERADMIN, op.operationId);
  assert.equal(extraStep.success, true);
  assert.equal(extraStep.operation?.succeededCount, 430);
  assert.equal(extraStep.operation?.status, 'completed');
  assert.equal(audits.length, 1);
});

test('Bulk soft delete protects PROTECTED_PRODUCTION_WO_IDS while deleting eligible records', async () => {
  const protectedId = Array.from(PROTECTED_PRODUCTION_WO_IDS)[0];
  const tickets = [
    {
      id: protectedId,
      woNumber: 'WO-PROTECTED-001',
      idCustomer: '9999999',
      customerName: 'Protected Record',
      isDeleted: false
    },
    ...makeImportedWos(4, wibDateDaysAgo(0), 'WO-BULK')
  ];
  const { bridge } = createSoftDeleteTestBridge(tickets);

  const startRes = await startBulkSoftDeleteOperation(
    bridge,
    SUPERADMIN,
    tickets.map(t => t.id),
    'Hapus massal dengan uji record dilindungi'
  );
  assert.equal(startRes.success, true);

  const stepRes = await stepSoftDeleteOperation(bridge, SUPERADMIN, startRes.operation!.operationId);
  assert.equal(stepRes.success, true);
  assert.equal(stepRes.operation?.status, 'partial');
  assert.equal(stepRes.operation?.succeededCount, 4);
  assert.equal(stepRes.operation?.protectedCount, 1);
  assert.equal(stepRes.operation?.failedCount, 1);

  const protectedRow = bridge.db.tickets.find((t: any) => t.id === protectedId);
  assert.equal(protectedRow.isDeleted, false);
});
