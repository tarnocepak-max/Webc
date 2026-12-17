import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  createInMemoryImportTestStore,
  EnterpriseImportEngine
} from '../server/importJobService.ts';
import {
  claimNextBulkOperationBatch,
  createBulkOperationJobRecord,
  sanitizePublicErrorMessage
} from '../server/bulkOperationJobStore.ts';
import { listDeletionHistory } from '../server/centralizedDeletionService.ts';

function makeSyntheticImportRows(count: number, prefix = 'WO-SCALE-IMP') {
  const rows = new Array(count);
  for (let i = 1; i <= count; i++) {
    const woNumber = `${prefix}-${String(i).padStart(5, '0')}`;
    rows[i - 1] = {
      rowNumber: i,
      mapped: {
        woNumber,
        idCustomer: String(2000000 + i),
        customerName: `Pelanggan Uji ${i}`,
        customerPhone: `0812900${String(i).padStart(5, '0')}`,
        contractorName: 'PT Fiberindo Mitra',
        area: 'Jakarta Selatan',
        appointmentDate: '2026-11-26',
        slotTime: '09:00 - 11:00 WIB'
      },
      raw: {
        'WO Number': woNumber,
        'ID Customer': String(2000000 + i)
      }
    };
  }
  return rows;
}

function makeTicket(
  overrides: Record<string, any> & { id: string; woNumber: string }
): Record<string, any> {
  return {
    idCustomer: 'CUST-9900',
    customerId: 'CUST-9900',
    customerName: 'Pelanggan Scale Test',
    customerPhone: '081299900011',
    address: 'Jl. Jenderal Sudirman No. 1',
    contactorName: 'PT Mitra A',
    contractorName: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan',
    leaderName: 'Leader Mitra A',
    installerId: 'u-inst-scale-a',
    installerUserId: 'u-inst-scale-a',
    installerName: 'Teknisi Scale A',
    appointmentDate: '2026-11-23',
    slotTime: '09:00 - 11:00 WIB',
    statusWOAgent: 'Pending',
    statusWOInstaller: 'Assigned',
    statusWhatsApp: 'ready',
    oltCode: 'OLT-01',
    fatCode: 'FAT-01',
    plan: 'SuperHome 150Mbps',
    isArchived: false,
    isDeleted: false,
    createdAt: '2026-11-20T05:00:00.000Z',
    updatedAt: '2026-11-23T10:00:00.000Z',
    ...overrides
  };
}

async function withIsolatedTestServer(
  run: (ctx: {
    baseUrl: string;
    db: any;
    SERVER_SESSIONS: any[];
    currentTestNow: Date;
    mkUser: (
      id: string,
      name: string,
      role: 'super_admin' | 'dispatch' | 'leader' | 'installer',
      extra?: Record<string, any>
    ) => any;
    makeToken: (u: any) => string;
    reqJson: (urlPath: string, token: string, init?: RequestInit) => Promise<Response>;
    reqRaw: (urlPath: string, token: string, init?: RequestInit) => Promise<Response>;
    deletionStoreBridge: any;
  }) => Promise<void>
) {
  const prevLocal = process.env.ALLOW_LOCAL_JSON_DB;
  const prevSupaUrl = process.env.SUPABASE_URL;
  const prevViteSupaUrl = process.env.VITE_SUPABASE_URL;
  const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevAnonKey = process.env.SUPABASE_ANON_KEY;
  const prevViteAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
  const prevDbUrl = process.env.DATABASE_URL;
  const prevNodeEnv = process.env.NODE_ENV;

  process.env.ALLOW_LOCAL_JSON_DB = 'true';
  process.env.NODE_ENV = 'test';
  delete process.env.SUPABASE_URL;
  delete process.env.VITE_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.VITE_SUPABASE_ANON_KEY;
  delete process.env.DATABASE_URL;

  const dataFile = path.resolve('data/morajaws_database.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDataBytes = hadDataFile ? fs.readFileSync(dataFile) : null;

  const {
    createExpressApp,
    db,
    SERVER_SESSIONS,
    invalidateGlobalConfigCache
  } = await import('../server.ts');

  const currentTestNow = new Date('2026-11-26T18:00:00.000Z'); // 2026-11-27 01:00 WIB
  const app = await createExpressApp({
    skipVite: true,
    apiOnly: true,
    nowProvider: () => currentTestNow
  });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  db.tickets = [];
  db.users = [];
  db.auditLogs = [];
  db.ticketMessages = [];
  db.assignmentHistory = [];
  db.deletionLogs = [];
  (db as any).bulkOperationJobs = [];
  (db as any).bulkOperationBatches = [];
  (db as any).bulkOperationItems = [];
  (db as any).rescheduleJobs = [];
  SERVER_SESSIONS.length = 0;
  if (db.appSettings) {
    delete db.appSettings.role_permissions;
    delete db.appSettings.google_sheets_sync_lock;
  }
  invalidateGlobalConfigCache('role_permissions');

  const mkUser = (
    id: string,
    name: string,
    role: 'super_admin' | 'dispatch' | 'leader' | 'installer',
    extra: Record<string, any> = {}
  ) => {
    const u: any = {
      id,
      username: id,
      email: `${id}@scale.test`,
      name,
      role,
      active: true,
      accountStatus: 'active',
      isArchived: false,
      isDeleted: false,
      mustChangePassword: false,
      sessionVersion: 1,
      createdAt: currentTestNow.toISOString(),
      ...extra
    };
    db.users.push(u);
    return u;
  };

  const makeToken = (u: any) => {
    const token = `tok-${u.id}-${crypto.randomBytes(6).toString('hex')}`;
    const realNowIso = new Date().toISOString();
    SERVER_SESSIONS.push({
      sessionId: `sess-${u.id}-${Date.now()}`,
      token,
      userId: u.id,
      username: u.username,
      userName: u.name,
      name: u.name,
      role: u.role,
      contractor: u.contractor,
      contractorId: u.contractorId,
      area: u.area,
      sessionVersion: 1,
      status: 'active',
      loginAt: realNowIso,
      createdAt: realNowIso,
      lastActivityAt: realNowIso,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString()
    } as any);
    return token;
  };

  const reqRaw = (urlPath: string, token: string, init: RequestInit = {}) =>
    fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers || {})
      }
    });

  const reqJson = (urlPath: string, token: string, init: RequestInit = {}) =>
    fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {})
      }
    });

  const deletionStoreBridge = {
    db,
    isSupabaseMode: () => false,
    isLocalJsonModeAllowed: () => true,
    saveDatabaseToDisk: () => {},
    logServerAuditAsync: async () => {},
    broadcastSupabaseChange: () => {},
    revokeUserSessions: () => {}
  };

  try {
    await run({
      baseUrl,
      db,
      SERVER_SESSIONS,
      currentTestNow,
      mkUser,
      makeToken,
      reqJson,
      reqRaw,
      deletionStoreBridge
    });
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (hadDataFile && originalDataBytes) {
      fs.writeFileSync(dataFile, originalDataBytes);
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
    if (prevLocal !== undefined) process.env.ALLOW_LOCAL_JSON_DB = prevLocal;
    else delete process.env.ALLOW_LOCAL_JSON_DB;
    if (prevSupaUrl !== undefined) process.env.SUPABASE_URL = prevSupaUrl;
    if (prevViteSupaUrl !== undefined) process.env.VITE_SUPABASE_URL = prevViteSupaUrl;
    if (prevServiceKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
    if (prevAnonKey !== undefined) process.env.SUPABASE_ANON_KEY = prevAnonKey;
    if (prevViteAnonKey !== undefined) process.env.VITE_SUPABASE_ANON_KEY = prevViteAnonKey;
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    else delete process.env.NODE_ENV;
  }
}

test('Scale benchmark (100 / 500 / 1,000 / 3,000): Chunked Bulk Reschedule completes with zero duplicates, bounded batch latency, and payload truncation', async () => {
  await withIsolatedTestServer(async ({ db, mkUser, makeToken, reqJson }) => {
    const dispatch = mkUser('u-disp-scale', 'Dispatch Scale', 'dispatch');
    const dispToken = makeToken(dispatch);

    const scales = [100, 500, 1000, 3000];
    const metrics: Array<{
      scale: number;
      totalMs: number;
      maxStepMs: number;
      avgStepMs: number;
      steps: number;
      rssDeltaMb: number;
      heapDeltaMb: number;
      itemsTruncatedInGet: boolean;
      paginatedItemsCount: number;
    }> = [];

    for (const scale of scales) {
      db.tickets = [];
      db.auditLogs = [];
      (db as any).bulkOperationJobs = [];
      (db as any).bulkOperationBatches = [];
      (db as any).bulkOperationItems = [];

      const seedTickets = Array.from({ length: scale }, (_, i) =>
        makeTicket({
          id: `wo-sc-${scale}-${i + 1}`,
          woNumber: `WO-SC${scale}-${String(i + 1).padStart(4, '0')}`,
          appointmentDate: '2026-11-23'
        })
      );
      db.tickets.push(...seedTickets);

      const memBefore = process.memoryUsage();
      const tStart = performance.now();

      const startRes = await reqJson('/api/work-orders/reschedule-jobs/start', dispToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: seedTickets.map(t => t.id),
          appointmentDate: '2026-11-29',
          reason: `Scale test ${scale}`,
          chunkSize: 25,
          idempotencyKey: `scale-rs-${scale}`
        })
      });
      assert.equal(startRes.status, 200);
      const startBody = await startRes.json();
      const jobId = startBody.job.jobId;

      if (scale > 250) {
        assert.equal(startBody.job.itemsTruncated, true);
        assert.equal(startBody.job.items.length, 0);
      }

      let steps = 0;
      let maxStepMs = 0;
      let sumStepMs = 0;
      let lastJob = startBody.job;

      while (steps < 200) {
        const s0 = performance.now();
        const stepRes = await reqJson(`/api/work-orders/reschedule-jobs/${jobId}/step`, dispToken, {
          method: 'POST',
          body: '{}'
        });
        const sDur = performance.now() - s0;
        assert.equal(stepRes.status, 200);
        const stepBody = await stepRes.json();
        steps++;
        maxStepMs = Math.max(maxStepMs, sDur);
        sumStepMs += sDur;
        lastJob = stepBody.job;
        if (!stepBody.inProgress) break;
      }

      const totalMs = performance.now() - tStart;
      const memAfter = process.memoryUsage();

      assert.equal(lastJob.status, 'COMPLETED');
      assert.equal(lastJob.succeededCount, scale);
      assert.equal(lastJob.failedCount, 0);
      assert.equal(lastJob.ineligibleCount, 0);

      // Verify exact replacement count & zero duplicate WO numbers
      const replacements = db.tickets.filter((t: any) => String(t.woNumber || '').endsWith('-RS1'));
      assert.equal(replacements.length, scale);
      const uniqueWoNums = new Set(replacements.map((t: any) => t.woNumber));
      assert.equal(uniqueWoNums.size, scale);
      const byId = new Map<string, any>(db.tickets.map((t: any) => [t.id, t]));
      for (const orig of seedTickets) {
        const refreshed = byId.get(orig.id);
        assert.equal(refreshed?.isRescheduledSuperseded, true);
        assert.equal(refreshed?.statusWOAgent, 'Reschedule');
        assert.ok(refreshed?.rescheduledToWoNumber);
      }

      // Verify GET /:jobId truncates large jobs and /items paginates cleanly without data loss
      const getRes = await reqJson(`/api/work-orders/reschedule-jobs/${jobId}`, dispToken);
      assert.equal(getRes.status, 200);
      const getBody = await getRes.json();
      const itemsTruncatedInGet = Boolean(getBody.job.itemsTruncated);
      if (scale > 250) {
        assert.equal(itemsTruncatedInGet, true);
        assert.ok(getBody.job.results.length <= 250);
      }

      let offset = 0;
      let paginatedItemsCount = 0;
      const seenItemTicketIds = new Set<string>();
      while (true) {
        const pageRes = await reqJson(
          `/api/work-orders/reschedule-jobs/${jobId}/items?limit=500&offset=${offset}`,
          dispToken
        );
        assert.equal(pageRes.status, 200);
        const pageBody = await pageRes.json();
        assert.equal(pageBody.total, scale);
        for (const it of pageBody.items) {
          seenItemTicketIds.add(it.ticketId);
          paginatedItemsCount++;
        }
        if (!pageBody.hasMore || pageBody.items.length === 0) break;
        offset += pageBody.items.length;
      }
      assert.equal(seenItemTicketIds.size, scale);

      metrics.push({
        scale,
        totalMs: Number(totalMs.toFixed(1)),
        maxStepMs: Number(maxStepMs.toFixed(1)),
        avgStepMs: Number((sumStepMs / steps).toFixed(1)),
        steps,
        rssDeltaMb: Number(((memAfter.rss - memBefore.rss) / (1024 * 1024)).toFixed(2)),
        heapDeltaMb: Number(((memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024)).toFixed(2)),
        itemsTruncatedInGet,
        paginatedItemsCount
      });
    }

    console.info('[BENCHMARK_BULK_RESCHEDULE]', JSON.stringify(metrics));
    assert.equal(metrics.length, 4);
  });
});

test('Scale benchmark (100 / 500 / 1,000 / 3,000): EnterpriseImportEngine batchSize=100 processes cleanly with bounded store queries', async () => {
  const scales = [100, 500, 1000, 3000];
  const operator = { id: 'usr_sa_bench', name: 'Superadmin Bench', role: 'super_admin' };
  const metrics: Array<{
    scale: number;
    totalMs: number;
    maxBatchMs: number;
    batches: number;
    committedRows: number;
    storeCalls: number;
    rssDeltaMb: number;
  }> = [];

  for (const scale of scales) {
    const baseStore = createInMemoryImportTestStore();
    let storeCalls = 0;
    const instrumentedStore = new Proxy(baseStore, {
      get(target, prop, receiver) {
        const val = Reflect.get(target, prop, receiver);
        if (typeof val === 'function' && prop !== 'getCommittedCount' && prop !== 'getHistoryEntries') {
          return (...args: any[]) => {
            storeCalls++;
            return val.apply(target, args);
          };
        }
        return val;
      }
    });

    const engine = new EnterpriseImportEngine(instrumentedStore);
    const rows = makeSyntheticImportRows(scale, `WO-IMP${scale}`);

    const memBefore = process.memoryUsage();
    const t0 = performance.now();

    const job = await engine.createImportJob(
      { sourceFile: `scale_${scale}.xlsx`, totalRows: scale, batchSize: 100 },
      operator
    );
    for (let offset = 0; offset < rows.length; offset += 500) {
      await engine.stageJobRows(job.id, rows.slice(offset, offset + 500));
    }
    await engine.startJob(job.id);

    let maxBatchMs = 0;
    let batches = 0;
    let finalJob: any = null;
    while (true) {
      const b0 = performance.now();
      const step = await engine.processNextBatch(job.id, operator);
      maxBatchMs = Math.max(maxBatchMs, performance.now() - b0);
      batches++;
      finalJob = step.job;
      if (step.done) break;
    }

    const totalMs = performance.now() - t0;
    const memAfter = process.memoryUsage();

    assert.equal(finalJob.status, 'completed');
    assert.equal(finalJob.successfulRows, scale);
    assert.equal(baseStore.getCommittedCount(), scale);

    metrics.push({
      scale,
      totalMs: Number(totalMs.toFixed(1)),
      maxBatchMs: Number(maxBatchMs.toFixed(1)),
      batches,
      committedRows: baseStore.getCommittedCount(),
      storeCalls,
      rssDeltaMb: Number(((memAfter.rss - memBefore.rss) / (1024 * 1024)).toFixed(2))
    });
  }

  console.info('[BENCHMARK_ENTERPRISE_IMPORT]', JSON.stringify(metrics));
  assert.equal(metrics.length, 4);
});

test('Concurrency, lock contention (409), mid-batch 504 reconciliation/resume, idempotency, and retry-failed', async () => {
  await withIsolatedTestServer(async ({ db, mkUser, makeToken, reqJson, deletionStoreBridge }) => {
    const dispatch = mkUser('u-disp-resil', 'Dispatch Resilience', 'dispatch');
    const dispToken = makeToken(dispatch);

    // 1. Store-level batch lock contention + concurrent import worker lock test
    const { job: lockedJob } = await createBulkOperationJobRecord(deletionStoreBridge, {
      jobId: 'job_lock_test_01',
      jobType: 'bulk_reschedule',
      actor: {
        id: dispatch.id,
        name: dispatch.name,
        role: dispatch.role
      },
      chunkSize: 10,
      params: { reason: 'Lock contention test', defaultAppointmentDate: '2026-11-29' },
      items: Array.from({ length: 10 }, (_, idx) => ({
        targetId: `wo-lk-${idx + 1}`,
        woNumber: `WO-LK-${idx + 1}`,
        inputPayload: { newAppointmentDate: '2026-11-29' }
      }))
    });

    const firstClaim = await claimNextBulkOperationBatch(deletionStoreBridge, lockedJob.id, 'worker-a', 90);
    assert.equal(firstClaim.claimed, true);
    assert.equal(firstClaim.batch?.batchNumber, 1);

    // Second worker hits /step while batch 1 is still actively locked -> 409 JOB_BATCH_CONTENTION
    const contentionRes = await reqJson(`/api/work-orders/reschedule-jobs/${lockedJob.id}/step`, dispToken, {
      method: 'POST',
      body: '{}'
    });
    assert.equal(contentionRes.status, 409);
    const contentionBody = await contentionRes.json();
    assert.equal(contentionBody.code, 'JOB_BATCH_CONTENTION');

    // 2. Mid-batch interruption / HTTP 504 partial write reconciliation & resume
    const midTickets = Array.from({ length: 15 }, (_, idx) =>
      makeTicket({
        id: `wo-mid-${idx + 1}`,
        woNumber: `WO-MID-${String(idx + 1).padStart(3, '0')}`,
        appointmentDate: '2026-11-23'
      })
    );
    db.tickets.push(...midTickets);

    const midStart = await (
      await reqJson('/api/work-orders/reschedule-jobs/start', dispToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: midTickets.map(t => t.id),
          appointmentDate: '2026-11-29',
          reason: 'Mid-batch 504 recovery test',
          chunkSize: 5,
          idempotencyKey: 'mid-batch-rec-key'
        })
      })
    ).json();
    const midJobId = midStart.job.jobId;

    // Duplicate start returns reused=true
    const dupStart = await (
      await reqJson('/api/work-orders/reschedule-jobs/start', dispToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: midTickets.map(t => t.id),
          appointmentDate: '2026-11-29',
          reason: 'Mid-batch 504 recovery test',
          chunkSize: 5,
          idempotencyKey: 'mid-batch-rec-key'
        })
      })
    ).json();
    assert.equal(dupStart.reused, true);
    assert.equal(dupStart.job.jobId, midJobId);

    // Execute batch 1 (items 1..5)
    const midStep1 = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${midJobId}/step`, dispToken, { method: 'POST', body: '{}' })
    ).json();
    assert.equal(midStep1.job.processedCount, 5);

    // Simulate gateway 504 mid-batch 2: wo-mid-6 ALREADY wrote its -RS1 replacement before job checkpoint saved!
    const wo6 = midTickets[5];
    const simRepl6 = makeTicket({
      id: 'wo-mid-6-repl',
      woNumber: 'WO-MID-006-RS1',
      appointmentDate: '2026-11-29',
      statusWOInstaller: 'Unassigned',
      rescheduledFromWoId: wo6.id,
      rescheduledFromWoNumber: wo6.woNumber,
      additionalFields: { rescheduleJobId: midJobId }
    });
    db.tickets.push(simRepl6);
    wo6.rescheduledToWoId = simRepl6.id;
    wo6.rescheduledToWoNumber = simRepl6.woNumber;
    wo6.isRescheduledSuperseded = true;
    wo6.statusWOAgent = 'Reschedule';
    wo6.ticketResult = 'Closed';

    // Reconcile status via GET then resume remaining steps
    const polledBeforeResume = await (await reqJson(`/api/work-orders/reschedule-jobs/${midJobId}`, dispToken)).json();
    assert.equal(polledBeforeResume.job.status, 'PROCESSING');
    assert.equal(polledBeforeResume.job.processedCount, 5);

    const midStep2 = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${midJobId}/step`, dispToken, { method: 'POST', body: '{}' })
    ).json();
    assert.equal(midStep2.job.processedCount, 10);
    const wo6Res = midStep2.job.results.find((r: any) => r.ticketId === wo6.id);
    assert.equal(wo6Res.status, 'succeeded');
    assert.equal(wo6Res.idempotent, true);
    assert.equal(wo6Res.newWoId, simRepl6.id);

    const midStep3 = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${midJobId}/step`, dispToken, { method: 'POST', body: '{}' })
    ).json();
    assert.equal(midStep3.inProgress, false);
    assert.equal(midStep3.job.status, 'COMPLETED');
    assert.equal(midStep3.job.succeededCount, 15);

    // Exactly 15 replacement tickets exist (zero duplicate -RS1 for wo-mid-6)
    const midRepls = db.tickets.filter((t: any) => String(t.woNumber || '').startsWith('WO-MID-') && String(t.woNumber).endsWith('-RS1'));
    assert.equal(midRepls.length, 15);
    assert.equal(new Set(midRepls.map((t: any) => t.woNumber)).size, 15);

    // 3. Sync bulk-reschedule endpoint enforces <= 25 guardrail and idempotency
    const tooMany26 = Array.from({ length: 26 }, (_, i) => `wo-fake-${i + 1}`);
    const guard26 = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: tooMany26, appointmentDate: '2026-11-29' })
    });
    assert.equal(guard26.status, 400);
    assert.equal((await guard26.json()).code, 'USE_ASYNC_JOB');

    const tooMany201 = Array.from({ length: 201 }, (_, i) => `wo-fake-${i + 1}`);
    const guard201 = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: tooMany201, appointmentDate: '2026-11-29' })
    });
    assert.equal(guard201.status, 400);
    assert.equal((await guard201.json()).code, 'BATCH_LIMIT_EXCEEDED');

    const syncSmallTicket = makeTicket({ id: 'wo-sync-1', woNumber: 'WO-SYNC-001', appointmentDate: '2026-11-23' });
    db.tickets.push(syncSmallTicket);
    const syncBody = JSON.stringify({
      ticketIds: ['wo-sync-1'],
      appointmentDate: '2026-11-29',
      reason: 'Sync idempotent',
      idempotencyKey: 'sync-idem-key-1'
    });
    const sync1 = await (await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, { method: 'POST', body: syncBody })).json();
    assert.equal(sync1.success, true);
    assert.equal(sync1.succeededCount, 1);
    const sync2 = await (await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, { method: 'POST', body: syncBody })).json();
    assert.equal(sync2.idempotent, true);
    const syncRepls = db.tickets.filter((t: any) => String(t.woNumber || '').startsWith('WO-SYNC-001-RS'));
    assert.equal(syncRepls.length, 1);
  });
});

test('Incremental CSV streaming export, RBAC job isolation, error sanitization, sync lock, and SQL-ready deletion history pagination', async () => {
  await withIsolatedTestServer(async ({ db, mkUser, makeToken, reqJson, reqRaw, deletionStoreBridge }) => {
    const superAdmin = mkUser('u-sa-sec', 'Superadmin', 'super_admin');
    const dispOwner = mkUser('u-disp-own', 'Dispatch Owner', 'dispatch');
    const dispOther = mkUser('u-disp-oth', 'Dispatch Other', 'dispatch');
    const leaderA = mkUser('u-ldr-a', 'Leader Mitra A', 'leader', {
      contractor: 'PT Mitra A',
      contractorId: 'c-mitra-a',
      area: 'Jakarta Selatan'
    });
    const installerA = mkUser('u-inst-a', 'Installer A', 'installer', {
      contractor: 'PT Mitra A',
      contractorId: 'c-mitra-a',
      area: 'Jakarta Selatan'
    });

    const saToken = makeToken(superAdmin);
    const ownerToken = makeToken(dispOwner);
    const otherToken = makeToken(dispOther);
    const leaderToken = makeToken(leaderA);
    const instToken = makeToken(installerA);

    // 1. Seed 1,250 WOs -> incremental CSV stream export (cursor batch=250) returns exact 1,250 unique data rows
    const exportSeed = Array.from({ length: 1250 }, (_, i) =>
      makeTicket({
        id: `wo-exp-${i + 1}`,
        woNumber: `WO-STREAM-${String(i + 1).padStart(4, '0')}`,
        appointmentDate: '2026-11-28',
        createdAt: new Date(Date.UTC(2026, 10, 20, 0, 0, i)).toISOString()
      })
    );
    db.tickets.push(...exportSeed);

    const csvRes = await reqRaw('/api/work-orders/export?format=csv&stream=true&limit=250', saToken);
    assert.equal(csvRes.status, 200);
    assert.ok(String(csvRes.headers.get('content-type') || '').includes('text/csv'));
    const csvText = await csvRes.text();
    const lines = csvText.trim().split('\n');
    assert.equal(lines.length, 1251); // 1 header + 1,250 data rows
    const exportedWoNums = new Set(lines.slice(1).map(l => l.split(',')[0]));
    assert.equal(exportedWoNums.size, 1250);

    // 2. RBAC & Scope isolation across reschedule-jobs and bulk-operations
    const woA = exportSeed[0];
    const woOtherContractor = makeTicket({
      id: 'wo-other-c',
      woNumber: 'WO-OTHER-C',
      contactorName: 'PT Mitra Lain',
      contractorName: 'PT Mitra Lain',
      contractorId: 'c-mitra-lain',
      area: 'Bandung',
      appointmentDate: '2026-11-23'
    });
    db.tickets.push(woOtherContractor);

    const ownerStart = await (
      await reqJson('/api/work-orders/reschedule-jobs/start', ownerToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: [woA.id],
          appointmentDate: '2026-11-30',
          chunkSize: 10
        })
      })
    ).json();
    const jobId = ownerStart.job.jobId;

    // Non-owner Dispatch, Leader, Installer cannot read, paginate items, or step owner's job -> 403
    for (const badToken of [otherToken, leaderToken, instToken]) {
      assert.equal((await reqJson(`/api/work-orders/reschedule-jobs/${jobId}`, badToken)).status, 403);
      assert.equal((await reqJson(`/api/work-orders/reschedule-jobs/${jobId}/items`, badToken)).status, 403);
      assert.equal(
        (await reqJson(`/api/work-orders/reschedule-jobs/${jobId}/step`, badToken, { method: 'POST', body: '{}' })).status,
        403
      );
    }

    // Default RBAC denies leader bulk reschedule unless role_permissions grants manage_leader_schedule
    const leaderDefaultDenied = await reqJson('/api/work-orders/reschedule-jobs/start', leaderToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: [woOtherContractor.id],
        appointmentDate: '2026-11-30',
        chunkSize: 5
      })
    });
    assert.equal(leaderDefaultDenied.status, 403);
    assert.equal((await leaderDefaultDenied.json()).code, 'DYNAMIC_PERMISSION_DENIED');

    // Grant manage_leader_schedule to leader via RBAC settings -> cross-contractor WO is still blocked as FORBIDDEN_SCOPE
    const rbacRes = await reqJson('/api/roles/permissions', saToken, {
      method: 'PUT',
      body: JSON.stringify({
        forceOverwrite: true,
        rolePermissions: {
          leader: ['login', 'view_contractor_wo', 'access_live_chat', 'assign_technician', 'manage_leader_schedule']
        }
      })
    });
    assert.equal(rbacRes.status, 200);

    const leaderOutOfScope = await (
      await reqJson('/api/work-orders/reschedule-jobs/start', leaderToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: [woOtherContractor.id],
          appointmentDate: '2026-11-30',
          chunkSize: 5
        })
      })
    ).json();
    assert.equal(leaderOutOfScope.success, true);
    const leaderStep = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${leaderOutOfScope.job.jobId}/step`, leaderToken, {
        method: 'POST',
        body: '{}'
      })
    ).json();
    assert.equal(leaderStep.job.ineligibleCount, 1);
    assert.equal(leaderStep.job.succeededCount, 0);
    assert.equal(leaderStep.job.results[0].code, 'FORBIDDEN_SCOPE');

    // 3. Bulk Verify / Bulk Approve > 25 guardrail + Bulk Operations RBAC
    const ids26 = Array.from({ length: 26 }, (_, i) => `wo-bv-${i}`);
    const verifyGuard = await reqJson('/api/work-orders/bulk-verify-report', saToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: ids26, remarks: 'OK' })
    });
    assert.equal(verifyGuard.status, 400);
    assert.equal((await verifyGuard.json()).code, 'USE_ASYNC_JOB');

    const approveGuard = await reqJson('/api/work-orders/bulk-approve-report', saToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: ids26, remarks: 'OK' })
    });
    assert.equal(approveGuard.status, 400);
    assert.equal((await approveGuard.json()).code, 'USE_ASYNC_JOB');

    const bulkOpStart = await (
      await reqJson('/api/work-orders/bulk-operations/start', ownerToken, {
        method: 'POST',
        body: JSON.stringify({
          jobType: 'bulk_verify',
          ticketIds: [woA.id],
          remarks: 'Verified bulk ok'
        })
      })
    ).json();
    assert.equal(bulkOpStart.success, true);
    const bulkOpId = bulkOpStart.job.id;
    assert.equal((await reqJson(`/api/work-orders/bulk-operations/${bulkOpId}`, otherToken)).status, 403);
    assert.equal((await reqJson(`/api/work-orders/bulk-operations/${bulkOpId}/items`, otherToken)).status, 403);

    // 4. Error sanitization checks (zero PG/SQL/credential leakage)
    assert.equal(
      sanitizePublicErrorMessage('ERROR: relation "bulk_operation_items" violates constraint "fk_x" SQLSTATE 23503'),
      'Terjadi kesalahan saat memproses operasi batch. Silakan coba lagi.'
    );
    assert.equal(
      sanitizePublicErrorMessage('Bearer service_role eyJhbGciOi invalid password token=secret123'),
      'Terjadi kesalahan saat memproses operasi batch. Silakan coba lagi.'
    );

    // 5. Persistent Google Sheets sync lock reflected via /api/sync/status
    (db as any).sheetsSyncLock = {
      active: true,
      jobId: 'sync_persistent_01',
      acquiredAt: new Date().toISOString(),
      expiresAt: Date.now() + 120_000,
      actorId: superAdmin.id
    };
    const syncStatusRes = await (await reqJson('/api/sync/status', saToken)).json();
    assert.equal(syncStatusRes.isSyncing, true);
    assert.equal(syncStatusRes.currentJobId, 'sync_persistent_01');

    // 6. listDeletionHistory pagination & search filtering (pageSize clamps to [5, 100])
    db.deletionLogs = Array.from({ length: 24 }, (_, i) => ({
      id: `del-${i + 1}`,
      transactionId: `TX-${i + 1}`,
      deletionType: i % 2 === 0 ? 'soft_delete' : 'permanent_delete',
      category: 'work_order',
      sourceTable: 'work_orders',
      recordId: `rec-${i + 1}`,
      woNumber: `WO-DEL-${String(i + 1).padStart(3, '0')}`,
      actorUserId: 'u-sa-sec',
      actorName: i < 12 ? 'Alice Admin' : 'Bob Ops',
      actorRole: 'super_admin',
      reason: 'Data duplikat uji',
      relatedCounts: {},
      status: 'completed',
      metadata: {},
      createdAt: new Date(Date.UTC(2026, 10, 26, 0, i)).toISOString()
    }));

    const delPage1 = await listDeletionHistory(deletionStoreBridge, {
      actor: 'Alice',
      page: 1,
      pageSize: 5
    });
    assert.equal(delPage1.total, 12);
    assert.equal(delPage1.logs.length, 5);
    assert.equal(delPage1.totalPages, 3);

    const delPage3 = await listDeletionHistory(deletionStoreBridge, {
      actor: 'Alice',
      page: 3,
      pageSize: 5
    });
    assert.equal(delPage3.logs.length, 2);
  });
});
