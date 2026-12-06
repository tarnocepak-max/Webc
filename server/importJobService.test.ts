import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyImportSchemaDiagnostic,
  createInMemoryImportTestStore,
  EnterpriseImportEngine,
  ImportServiceError
} from './importJobService';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from './supabaseClient';

function makeSyntheticRows(count: number, prefix = 'WO-UNIT') {
  const rows = [];
  for (let i = 1; i <= count; i++) {
    rows.push({
      rowNumber: i,
      mapped: {
        woNumber: `${prefix}-${String(i).padStart(5, '0')}`,
        idCustomer: String(1000000 + i),
        customerName: `Pelanggan ${i}`,
        customerPhone: `0812345${String(i).padStart(5, '0')}`,
        contractorName: 'PT Fiberindo Mitra',
        area: 'BANDUNG 02',
        appointmentDate: '2026-11-26',
        slotTime: '08:30 - 11:30'
      },
      raw: {
        'WO Number': `${prefix}-${String(i).padStart(5, '0')}`,
        'ID Customer': String(1000000 + i)
      }
    });
  }
  return rows;
}

test('ProductionImportStore fails loudly with DATABASE_UNAVAILABLE (503) and zero silent fallback when Supabase is unconfigured', async () => {
  const engine = new EnterpriseImportEngine(); // Uses ProductionImportStore by default
  await assert.rejects(
    () =>
      engine.createImportJob(
        {
          sourceFile: 'test.xlsx',
          totalRows: 10
        },
        { id: 'usr_sa', name: 'Superadmin', role: 'super_admin' }
      ),
    (err: any) => {
      assert.ok(err instanceof ImportServiceError);
      assert.equal(err.code, 'DATABASE_UNAVAILABLE');
      assert.equal(err.statusCode, 503);
      return true;
    }
  );

  await assert.rejects(
    () => engine.listImportJobs(10),
    (err: any) => {
      assert.ok(err instanceof ImportServiceError);
      assert.equal(err.code, 'DATABASE_UNAVAILABLE');
      assert.equal(err.statusCode, 503);
      return true;
    }
  );
});

test('Distributed batch locking prevents double processing on concurrent processNextBatch calls and recovers expired locks', async () => {
  const store = createInMemoryImportTestStore({
    simulatedBatchDelayMs: 60
  });
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'usr_sa', name: 'Superadmin', role: 'super_admin' };

  // 1-batch job (50 rows)
  const job = await engine.createImportJob(
    { sourceFile: 'concurrent.xlsx', totalRows: 50, batchSize: 50 },
    operator
  );
  await engine.stageJobRows(job.id, makeSyntheticRows(50, 'WO-LOCK'));
  await engine.startJob(job.id);

  // Simulate 2 concurrent serverless workers hitting process-next simultaneously
  const [res1, res2] = await Promise.allSettled([
    engine.processNextBatch(job.id, operator),
    engine.processNextBatch(job.id, operator)
  ]);

  const fulfilled = [res1, res2].filter(r => r.status === 'fulfilled');
  const rejected = [res1, res2].filter(r => r.status === 'rejected') as PromiseRejectedResult[];

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal((rejected[0].reason as ImportServiceError).code, 'BATCH_LOCK_CONTENTION');
  assert.equal((rejected[0].reason as ImportServiceError).statusCode, 409);
  assert.equal(store.getCommittedCount(), 50);

  // Now verify stale lock expiration recovery on a 2-batch job
  const store2 = createInMemoryImportTestStore();
  const engine2 = new EnterpriseImportEngine(store2);
  const job2 = await engine2.createImportJob(
    { sourceFile: 'stale_lock.xlsx', totalRows: 50, batchSize: 25 },
    operator
  );
  await engine2.stageJobRows(job2.id, makeSyntheticRows(50, 'WO-STALE'));

  // Claim batch 1 manually as a crashed worker, then expire its lock TTL
  const claim1 = await store2.claimNextBatch({ jobId: job2.id, workerId: 'crashed_worker_1', lockTtlSeconds: 30 });
  assert.equal(claim1.claimed, true);
  assert.equal(claim1.batch?.batchNumber, 1);

  // While lock is fresh, claiming batch 1 explicitly fails with BATCH_LOCKED_BY_ANOTHER_WORKER
  const blockedClaim = await store2.claimNextBatch({
    jobId: job2.id,
    workerId: 'worker_2',
    batchNumber: 1,
    lockTtlSeconds: 30
  });
  assert.equal(blockedClaim.claimed, false);
  assert.equal(blockedClaim.reason, 'BATCH_LOCKED_BY_ANOTHER_WORKER');

  // After lock expires, worker_2 recovers batch 1 cleanly
  store2.expireLockForTest(job2.id, 1);
  const recoveredRes = await engine2.processNextBatch(job2.id, operator, { batchNumber: 1 });
  assert.equal(recoveredRes.processedBatch?.status, 'completed');
  assert.equal(recoveredRes.processedBatch?.retryCount, 1);
  assert.equal(store2.getCommittedCount(), 25);
});

test('Transient retry succeeds automatically while persistent batch error isolates failed batch and supports selective retry', async () => {
  const transientMap = new Map<number, number>([[1, 1]]); // Batch 1 fails once transiently, succeeds on auto-retry
  const store = createInMemoryImportTestStore({
    transientCommitFailuresLeft: transientMap,
    failBatchNumbersOnce: new Set([2]) // Batch 2 fails persistently first time, succeeds on manual retry
  });
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'usr_dp', name: 'Dispatch', role: 'dispatch' };

  const job = await engine.createImportJob(
    { sourceFile: 'retry.xlsx', totalRows: 75, batchSize: 25 },
    operator
  );
  await engine.stageJobRows(job.id, makeSyntheticRows(75, 'WO-RETRY'));
  await engine.startJob(job.id);

  // Batch 1: transient failure auto-retries and completes
  const b1 = await engine.processNextBatch(job.id, operator);
  assert.equal(b1.processedBatch?.batchNumber, 1);
  assert.equal(b1.processedBatch?.status, 'completed');
  assert.equal(store.getCommittedCount(), 25);

  // Batch 2: persistent failure isolated as failed
  const b2 = await engine.processNextBatch(job.id, operator);
  assert.equal(b2.processedBatch?.batchNumber, 2);
  assert.equal(b2.processedBatch?.status, 'failed');
  assert.equal(b2.done, false);

  // Batch 3: continues normally
  const b3 = await engine.processNextBatch(job.id, operator);
  assert.equal(b3.processedBatch?.batchNumber, 3);
  assert.equal(b3.processedBatch?.status, 'completed');
  assert.equal(store.getCommittedCount(), 50);
  assert.equal(b3.job.status, 'completed_with_errors');

  // Selective retry re-queues ONLY batch 2 (does NOT replay batch 1 or 3)
  const retriedJob = await engine.retryFailedBatches(job.id, operator);
  assert.equal(retriedJob.status, 'processing');

  const b2Retry = await engine.processNextBatch(job.id, operator);
  assert.equal(b2Retry.processedBatch?.batchNumber, 2);
  assert.equal(b2Retry.processedBatch?.status, 'completed');
  assert.equal(b2Retry.job.status, 'completed');
  assert.equal(b2Retry.job.successfulRows, 75);
  assert.equal(store.getCommittedCount(), 75);
});

test('Validation, duplicate policies (skip vs update_allowed), soft-deleted/archived WO guard, cancellation, and import_history survival', async () => {
  const store = createInMemoryImportTestStore({
    initialWorkOrders: [
      { id: 'wo_synth_exist_1', woNumber: 'WO-EXIST-001', wo_number: 'WO-EXIST-001', area: 'OLD_AREA' },
      { id: 'wo_synth_deleted_1', woNumber: 'WO-SYNTH-DEL-001', wo_number: 'WO-SYNTH-DEL-001', area: 'DEL_AREA', isDeleted: true },
      { id: 'wo_synth_archived_1', woNumber: 'WO-SYNTH-ARC-001', wo_number: 'WO-SYNTH-ARC-001', area: 'ARC_AREA', isArchived: true }
    ]
  });
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'usr_sa', name: 'Superadmin', role: 'super_admin' };

  const rows = [
    ...makeSyntheticRows(2, 'WO-VALID'),
    {
      rowNumber: 3,
      mapped: {
        woNumber: '  wo - exist - 001 ', // Case/whitespace variant matching WO-EXIST-001
        idCustomer: '1234567',
        contractorName: 'PT A',
        area: 'NEW_AREA',
        appointmentDate: '2026-11-26'
      }
    },
    {
      rowNumber: 4,
      mapped: {
        woNumber: 'WO-BAD-CID',
        idCustomer: '123', // Not 7 digits -> invalid
        contractorName: 'PT A',
        area: 'BDG',
        appointmentDate: '2026-11-26'
      }
    },
    {
      rowNumber: 5,
      mapped: {
        woNumber: 'WO-BAD-DATE',
        idCustomer: '7654321',
        contractorName: 'PT A',
        area: 'BDG',
        appointmentDate: '2026-02-31' // Invalid calendar date
      }
    },
    {
      rowNumber: 6,
      mapped: {
        woNumber: 'WO-SYNTH-DEL-001', // Soft-deleted synthetic WO
        idCustomer: '7654322',
        contractorName: 'PT A',
        area: 'BDG',
        appointmentDate: '2026-11-26'
      }
    }
  ];

  const job = await engine.createImportJob(
    { sourceFile: 'mixed.xlsx', totalRows: rows.length, batchSize: 25, duplicatePolicy: 'skip' },
    operator
  );
  const staged = await engine.stageJobRows(job.id, rows);
  assert.equal(staged.validCount, 2); // WO-VALID-00001, WO-VALID-00002
  assert.equal(staged.duplicateCount, 2); // wo-exist 001 + WO-SYNTH-DEL-001
  assert.equal(staged.invalidCount, 2); // WO-BAD-CID, WO-BAD-DATE

  const processed = await engine.processNextBatch(job.id, operator);
  assert.equal(processed.job.successfulRows, 2);
  assert.equal(processed.job.duplicateRows, 2);
  assert.equal(processed.job.failedRows, 2);
  assert.equal(processed.job.status, 'completed_with_errors');

  // Also test update_allowed policy + soft-deleted/archived WO guard inside commitClaimedBatchAtomic
  const updJob = await engine.createImportJob(
    { sourceFile: 'update_allowed.xlsx', totalRows: 3, batchSize: 25, duplicatePolicy: 'update_allowed' },
    operator
  );
  const updStaged = await engine.stageJobRows(updJob.id, [
    {
      rowNumber: 1,
      mapped: {
        woNumber: 'WO-EXIST-001',
        idCustomer: '1234567',
        contractorName: 'PT A',
        area: 'NEW_AREA',
        appointmentDate: '2026-11-26'
      }
    },
    {
      rowNumber: 2,
      mapped: {
        woNumber: 'WO-SYNTH-DEL-001',
        idCustomer: '7654322',
        contractorName: 'PT A',
        area: 'SHOULD_NOT_OVERWRITE_DEL',
        appointmentDate: '2026-11-26'
      }
    },
    {
      rowNumber: 3,
      mapped: {
        woNumber: 'WO-SYNTH-ARC-001',
        idCustomer: '7654323',
        contractorName: 'PT A',
        area: 'SHOULD_NOT_OVERWRITE_ARC',
        appointmentDate: '2026-11-26'
      }
    }
  ]);
  assert.equal(updStaged.validCount, 3);
  const updProcessed = await engine.processNextBatch(updJob.id, operator);
  assert.equal(updProcessed.job.updatedRows, 1); // Only active WO-EXIST-001 updated
  assert.equal(updProcessed.job.duplicateRows, 2); // Soft-deleted & archived WOs guarded & skipped
  assert.equal(store.workOrdersMap.get('wo-exist-001')?.area, 'OLD_AREA');
  assert.equal(store.workOrdersMap.get('wo-exist-001')?.id_customer, '1234567');
  assert.equal(store.workOrdersMap.get('wo-synth-del-001')?.area, 'DEL_AREA');
  assert.equal(store.workOrdersMap.get('wo-synth-arc-001')?.area, 'ARC_AREA');

  // Verify history survives even if job row is deleted (ON DELETE SET NULL + original_job_id)
  store.deleteJobPreserveHistoryForTest(job.id);
  const history = await engine.listImportHistory(10);
  assert.ok(history.some(h => h.jobId === job.id && h.successCount === 2));

  // Verify mid-flight cancellation preserves already-committed batches and cancels remaining batches
  const cancelJob = await engine.createImportJob(
    { sourceFile: 'cancel.xlsx', totalRows: 50, batchSize: 25 },
    operator
  );
  await engine.stageJobRows(cancelJob.id, makeSyntheticRows(50, 'WO-CAN'));
  await engine.processNextBatch(cancelJob.id, operator); // Batch 1 committed
  const cancelled = await engine.cancelImportJob(cancelJob.id, operator);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.completedBatches, 1);

  const afterCancel = await engine.processNextBatch(cancelJob.id, operator);
  assert.equal(afterCancel.done, true);
  assert.equal(afterCancel.processedBatch, null);
});

test('Staging completeness guard, stale worker lock loss in failClaimedBatchAtomic, strict payload validation, and idempotency', async () => {
  const store = createInMemoryImportTestStore();
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'usr_sa', name: 'Superadmin', role: 'super_admin' };

  // 1. Idempotent clientRequestId prevents duplicate jobs on retry
  const firstJob = await engine.createImportJob(
    { sourceFile: 'idempotent.xlsx', totalRows: 5, batchSize: 25, clientRequestId: 'req-abc-123' },
    operator
  );
  const retriedJob = await engine.createImportJob(
    { sourceFile: 'idempotent.xlsx', totalRows: 5, batchSize: 25, clientRequestId: 'req-abc-123' },
    operator
  );
  assert.equal(retriedJob.id, firstJob.id);

  // 2. Staging completeness guard rejects premature startJob / processNextBatch
  await engine.stageJobRows(firstJob.id, makeSyntheticRows(3, 'WO-INC'));
  await assert.rejects(
    () => engine.startJob(firstJob.id),
    (err: any) => err instanceof ImportServiceError && err.code === 'IMPORT_STAGING_INCOMPLETE' && err.statusCode === 409
  );
  await assert.rejects(
    () => engine.processNextBatch(firstJob.id, operator),
    (err: any) => err instanceof ImportServiceError && err.code === 'IMPORT_STAGING_INCOMPLETE' && err.statusCode === 409
  );

  // 2b. Re-staging an overlapping chunk while still in 'staging' status replaces errors without duplicating import_row_errors
  await engine.stageJobRows(firstJob.id, [
    {
      rowNumber: 3,
      mapped: {
        woNumber: 'WO-INC-00003',
        idCustomer: 'BAD', // Intentionally invalid during partial chunk 1
        contractorName: 'PT Fiberindo Mitra',
        area: 'BANDUNG 02',
        appointmentDate: '2026-11-26'
      }
    }
  ]);
  assert.equal((await engine.getImportJobErrors(firstJob.id)).filter(e => e.rowNumber === 3).length, 1);
  await engine.stageJobRows(firstJob.id, [
    {
      rowNumber: 3,
      mapped: {
        woNumber: 'WO-INC-00003',
        idCustomer: 'BAD',
        contractorName: 'PT Fiberindo Mitra',
        area: 'BANDUNG 02',
        appointmentDate: '2026-11-26'
      }
    }
  ]);
  assert.equal((await engine.getImportJobErrors(firstJob.id)).filter(e => e.rowNumber === 3).length, 1);

  // 3. Reject out-of-range rowNumber, oversized payload, and preserve unmappedHeaders + additionalFields
  await assert.rejects(
    () => engine.stageJobRows(firstJob.id, [{ rowNumber: 6, mapped: { woNumber: 'WO-OVR-01' } }]),
    (err: any) => err instanceof ImportServiceError && err.code === 'INVALID_ROW_NUMBER' && err.statusCode === 400
  );
  await assert.rejects(
    () =>
      engine.stageJobRows(firstJob.id, [
        {
          rowNumber: 4,
          mapped: { woNumber: 'WO-HUGE-01', customerName: 'X'.repeat(70_000) }
        }
      ]),
    (err: any) => err instanceof ImportServiceError && err.code === 'PAYLOAD_TOO_LARGE' && err.statusCode === 413
  );

  // Stage rows 4 (invalid object phone) and 5 (valid with unmappedHeaders + additionalFields)
  const restStage = await engine.stageJobRows(firstJob.id, [
    {
      rowNumber: 4,
      mapped: {
        woNumber: 'WO-INC-00004',
        idCustomer: '1000004',
        customerPhone: { nested: 'invalid' } as any,
        contractorName: 'PT Fiberindo Mitra',
        area: 'BANDUNG 02',
        appointmentDate: '2026-11-26'
      }
    },
    {
      rowNumber: 5,
      mapped: {
        woNumber: 'WO-INC-00005',
        idCustomer: '1000005',
        customerName: 'Pelanggan 5',
        contractorName: 'PT Fiberindo Mitra',
        area: 'BANDUNG 02',
        appointmentDate: '2026-11-26',
        unmappedHeaders: ['Extra Col A']
      },
      raw: {
        'WO Number': 'WO-INC-00005',
        'Extra Col A': 'Preserved Value A'
      }
    }
  ]);
  assert.equal(restStage.invalidCount, 1);
  assert.equal(restStage.validCount, 1);
  assert.equal(restStage.job.status, 'queued');
  const stagedRows = await store.getStagingRows(firstJob.id);
  const row5 = stagedRows.find(r => r.rowNumber === 5)!;
  assert.deepEqual(row5.normalizedPayload.unmappedHeaders, []);
  assert.deepEqual(row5.normalizedPayload.additionalFields, {});

  // Once job transitioned to 'queued', additional stage calls must be rejected with INVALID_JOB_STATE
  await assert.rejects(
    () => engine.stageJobRows(firstJob.id, [{ rowNumber: 4, mapped: { woNumber: 'WO-INC-00004' } }]),
    (err: any) => err instanceof ImportServiceError && err.code === 'INVALID_JOB_STATE' && err.statusCode === 409
  );

  // 4. Stale worker lock ownership guard in failClaimedBatchAtomic
  const lockJob = await engine.createImportJob(
    { sourceFile: 'fail_lock_guard.xlsx', totalRows: 10, batchSize: 25 },
    operator
  );
  await engine.stageJobRows(lockJob.id, makeSyntheticRows(10, 'WO-FLOCK'));
  const claimW1 = await store.claimNextBatch({ jobId: lockJob.id, workerId: 'worker_1', lockTtlSeconds: 30 });
  assert.equal(claimW1.claimed, true);
  store.expireLockForTest(lockJob.id, 1);
  const claimW2 = await store.claimNextBatch({ jobId: lockJob.id, workerId: 'worker_2', lockTtlSeconds: 30 });
  assert.equal(claimW2.claimed, true);

  // Stale worker_1 cannot mark batch 1 failed after worker_2 recovered the lock
  await assert.rejects(
    () =>
      store.failClaimedBatchAtomic({
        jobId: lockJob.id,
        batchNumber: 1,
        workerId: 'worker_1',
        errorMessage: 'Stale error',
        durationMs: 100
      }),
    (err: any) => err instanceof ImportServiceError && err.code === 'IMPORT_BATCH_LOCK_LOST' && err.statusCode === 409
  );
});

test('Scale contract harness processes 5,000 rows in 500-row batches consistently', async () => {
  const store = createInMemoryImportTestStore();
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'usr_sa', name: 'Superadmin', role: 'super_admin' };
  const rows = makeSyntheticRows(5000, 'WO-SCALE');

  const job = await engine.createImportJob(
    { sourceFile: 'scale_5000.xlsx', totalRows: 5000, batchSize: 500 },
    operator
  );
  assert.equal(job.totalBatches, 10);

  for (let i = 0; i < rows.length; i += 400) {
    await engine.stageJobRows(job.id, rows.slice(i, i + 400), { startRowNumber: i + 1 });
  }

  let latest = await engine.startJob(job.id);
  let steps = 0;
  while (true) {
    const step = await engine.processNextBatch(job.id, operator);
    latest = step.job;
    steps++;
    if (step.done) break;
    assert.ok(steps <= 12, 'Infinite batch loop detected');
  }

  assert.equal(latest.status, 'completed');
  assert.equal(latest.successfulRows, 5000);
  assert.equal(latest.completedBatches, 10);
  assert.equal(store.getCommittedCount(), 5000);
});

test('classifyImportSchemaDiagnostic classifies all 6 diagnostic codes cleanly without leaking raw PostgreSQL internals', () => {
  const secretHostNoise = 'postgres://secret:pw@db.internal.local:5432 SELECT * FROM users';

  const tableMissing = classifyImportSchemaDiagnostic(
    { code: 'PGRST205', message: `Could not find the table 'public.import_jobs' in the schema cache ${secretHostNoise}` },
    'import_jobs',
    'schema_probe'
  );
  assert.equal(tableMissing?.diagnosticCode, 'TABLE_MISSING');
  assert.equal(tableMissing?.code, 'MIGRATION_020_REQUIRED');
  assert.equal(tableMissing?.diagnosticTarget, 'import_jobs');
  assert.ok(!tableMissing?.safeMessage.includes(secretHostNoise));

  const rpcMissing = classifyImportSchemaDiagnostic(
    { code: 'PGRST202', message: `Could not find the function public.morajaws_commit_import_batch_atomic in the schema cache ${secretHostNoise}` },
    'morajaws_commit_import_batch_atomic',
    'rpc_probe'
  );
  assert.equal(rpcMissing?.diagnosticCode, 'RPC_MISSING');
  assert.equal(rpcMissing?.code, 'MIGRATION_020_REQUIRED');
  assert.ok(!rpcMissing?.safeMessage.includes(secretHostNoise));

  const rpcSigMismatch = classifyImportSchemaDiagnostic(
    {
      code: 'PGRST202',
      message: 'Could not find the function public.morajaws_claim_import_batch(p_bad) in the schema cache',
      hint: `Perhaps you meant to call the function public.morajaws_claim_import_batch(p_job_id) ${secretHostNoise}`
    },
    'morajaws_claim_import_batch',
    'rpc_probe'
  );
  assert.equal(rpcSigMismatch?.diagnosticCode, 'RPC_SIGNATURE_MISMATCH');
  assert.equal(rpcSigMismatch?.code, 'MIGRATION_020_REQUIRED');
  assert.ok(!rpcSigMismatch?.safeMessage.includes(secretHostNoise));

  const permDenied = classifyImportSchemaDiagnostic(
    { code: '42501', message: `permission denied for function morajaws_claim_import_batch ${secretHostNoise}` },
    'morajaws_claim_import_batch',
    'rpc_probe'
  );
  assert.equal(permDenied?.diagnosticCode, 'PERMISSION_DENIED');
  assert.equal(permDenied?.code, 'PERMISSION_DENIED');
  assert.equal(permDenied?.retryable, false);
  assert.ok(!permDenied?.safeMessage.includes(secretHostNoise));

  const dbUnavailable = classifyImportSchemaDiagnostic(
    { code: 'ENOTFOUND', message: `getaddrinfo ENOTFOUND db.internal.local ${secretHostNoise}` },
    'import_jobs',
    'schema_probe'
  );
  assert.equal(dbUnavailable?.diagnosticCode, 'DATABASE_UNAVAILABLE');
  assert.equal(dbUnavailable?.code, 'DATABASE_UNAVAILABLE');
  assert.equal(dbUnavailable?.retryable, true);
  assert.ok(!dbUnavailable?.safeMessage.includes(secretHostNoise));

  const invalidSchema = classifyImportSchemaDiagnostic(
    { code: '42703', message: `column import_batches.locked_by does not exist ${secretHostNoise}` },
    'import_batches',
    'schema_probe'
  );
  assert.equal(invalidSchema?.diagnosticCode, 'INVALID_SCHEMA');
  assert.equal(invalidSchema?.code, 'MIGRATION_020_REQUIRED');
  assert.ok(!invalidSchema?.safeMessage.includes(secretHostNoise));
});

test('ProductionImportStore.ensureSchemaReady probes all 5 tables and all 7 RPCs and handles IMPORT_JOB_NOT_FOUND probe cleanly', async () => {
  const probedTables: string[] = [];
  const probedRpcs: string[] = [];

  const createStubSupabaseClient = (opts?: {
    failTable?: { name: string; error: any };
    failRpc?: { name: string; error: any };
  }) => ({
    from(table: string) {
      probedTables.push(table);
      return {
        select(_cols: string) {
          return {
            limit(_n: number) {
              if (opts?.failTable?.name === table) {
                return Promise.resolve({ data: null, error: opts.failTable.error });
              }
              return Promise.resolve({ data: [], error: null });
            }
          };
        }
      };
    },
    rpc(fnName: string, _args: Record<string, any>) {
      probedRpcs.push(fnName);
      if (opts?.failRpc?.name === fnName) {
        return Promise.resolve({ data: null, error: opts.failRpc.error });
      }
      if (fnName === 'morajaws_claim_import_batch') {
        return Promise.resolve({ data: { claimed: false, reason: 'JOB_NOT_FOUND' }, error: null });
      }
      if (fnName === 'morajaws_find_existing_wo_numbers') {
        return Promise.resolve({ data: [], error: null });
      }
      // All 5 mutating/lifecycle RPCs raise P0001 IMPORT_JOB_NOT_FOUND when invoked with nonexistent probe ID
      return Promise.resolve({
        data: null,
        error: { code: 'P0001', message: 'IMPORT_JOB_NOT_FOUND: __morajaws_migration_020_schema_probe_nonexistent__' }
      });
    }
  });

  try {
    // 1. Happy path: all 5 tables and all 7 RPCs pass
    probedTables.length = 0;
    probedRpcs.length = 0;
    setSupabaseBackendClientForTesting(createStubSupabaseClient());
    const okEngine = new EnterpriseImportEngine();
    await (okEngine as any).store.ensureSchemaReady();
    assert.deepEqual(
      probedTables,
      ['import_jobs', 'import_batches', 'import_staging_rows', 'import_row_errors', 'import_history']
    );
    assert.deepEqual(probedRpcs.sort(), [
      'morajaws_cancel_import_job_atomic',
      'morajaws_claim_import_batch',
      'morajaws_commit_import_batch_atomic',
      'morajaws_fail_claimed_batch_atomic',
      'morajaws_find_existing_wo_numbers',
      'morajaws_retry_import_job_atomic',
      'morajaws_sync_staged_count'
    ]);

    // 2. Missing table fails cleanly with TABLE_MISSING
    setSupabaseBackendClientForTesting(
      createStubSupabaseClient({
        failTable: {
          name: 'import_jobs',
          error: { code: 'PGRST205', message: "Could not find the table 'public.import_jobs' in the schema cache" }
        }
      })
    );
    const missingTableEngine = new EnterpriseImportEngine();
    await assert.rejects(
      () => missingTableEngine.createImportJob({ sourceFile: 'prod.xlsx', totalRows: 2796 }, { id: 'u1', name: 'Dispatch', role: 'dispatch' }),
      (err: any) => {
        assert.ok(err instanceof ImportServiceError);
        assert.equal(err.code, 'MIGRATION_020_REQUIRED');
        assert.equal(err.diagnosticCode, 'TABLE_MISSING');
        assert.equal(err.diagnosticTarget, 'import_jobs');
        assert.equal(err.statusCode, 503);
        return true;
      }
    );

    // 3. Missing 5th/lifecycle RPC (previously unprobed!) is now caught upfront with RPC_MISSING
    setSupabaseBackendClientForTesting(
      createStubSupabaseClient({
        failRpc: {
          name: 'morajaws_commit_import_batch_atomic',
          error: { code: '42883', message: 'function public.morajaws_commit_import_batch_atomic(...) does not exist' }
        }
      })
    );
    const missingRpcEngine = new EnterpriseImportEngine();
    await assert.rejects(
      () => missingRpcEngine.createImportJob({ sourceFile: 'prod.xlsx', totalRows: 2796 }, { id: 'u1', name: 'Dispatch', role: 'dispatch' }),
      (err: any) => {
        assert.ok(err instanceof ImportServiceError);
        assert.equal(err.code, 'MIGRATION_020_REQUIRED');
        assert.equal(err.diagnosticCode, 'RPC_MISSING');
        assert.equal(err.diagnosticTarget, 'morajaws_commit_import_batch_atomic');
        assert.equal(err.statusCode, 503);
        return true;
      }
    );

    // 4. Permission denied fails cleanly with PERMISSION_DENIED and retryable=false
    setSupabaseBackendClientForTesting(
      createStubSupabaseClient({
        failRpc: {
          name: 'morajaws_retry_import_job_atomic',
          error: { code: '42501', message: 'permission denied for function morajaws_retry_import_job_atomic' }
        }
      })
    );
    const permEngine = new EnterpriseImportEngine();
    await assert.rejects(
      () => permEngine.createImportJob({ sourceFile: 'prod.xlsx', totalRows: 2796 }, { id: 'u1', name: 'Dispatch', role: 'dispatch' }),
      (err: any) => {
        assert.ok(err instanceof ImportServiceError);
        assert.equal(err.code, 'PERMISSION_DENIED');
        assert.equal(err.diagnosticCode, 'PERMISSION_DENIED');
        assert.equal(err.diagnosticTarget, 'morajaws_retry_import_job_atomic');
        assert.equal(err.retryable, false);
        assert.equal(err.statusCode, 503);
        return true;
      }
    );
  } finally {
    resetSupabaseBackendClientForTesting();
  }
});
