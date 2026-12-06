import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BackgroundOperation,
  BackgroundOperationState,
  COMPACT_TOAST_DELAY_MS,
  COMPLETION_MESSAGES,
  DATA_LOADING_SUBTITLE,
  DATA_LOADING_TITLE,
  PERMANENT_DELETE_SUBTITLE,
  PERMANENT_DELETE_TITLE,
  TOAST_RING_CIRCUMFERENCE,
  buildOperationFromPermanentDeleteState,
  completeDataLoadingOperation,
  computeBackendProgressPercent,
  computeRingDashOffset,
  createDataLoadingOperation,
  createLoadingOperationId,
  createPendingPermanentDeleteOperation,
  failDataLoadingOperation,
  formatProcessedCountText,
  getOperationStatusLabel,
  getVisibleBackgroundOperations,
  isActiveOperationState,
  isTerminalOperationState,
  mapPermanentDeleteStatusToOpState,
  selectDisplayedOperation,
  updateDataLoadingOperation,
  upsertBackgroundOperation
} from '../src/services/backgroundOperationsService';
import type { PermanentDeleteOperationState } from '../src/services/deletionManagementService';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

function makePermDeleteBackendOp(
  overrides: Partial<PermanentDeleteOperationState> = {}
): PermanentDeleteOperationState {
  return {
    operationId: 'permop_test_1',
    fingerprint: 'fp_1',
    status: 'processing',
    stageLabel: 'Menghapus 15 dari 25 data...',
    actorUserId: 'usr_super',
    actorName: 'Superadmin',
    actorRole: 'super_admin',
    reason: 'Cleanup WO duplikat',
    confirmText: 'HAPUS PERMANEN 25 DATA',
    totalCount: 25,
    processedCount: 15,
    succeededCount: 12,
    alreadyDeletedCount: 1,
    blockedCount: 1,
    failedCount: 1,
    chunkSize: 5,
    nextIndex: 15,
    targets: [],
    results: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:10.000Z',
    ...overrides
  };
}

test('Supports all 7 operation states with consistent status labels & active/terminal classification', () => {
  const allStates: BackgroundOperationState[] = [
    'idle',
    'pending',
    'running',
    'completed',
    'partial_success',
    'failed',
    'cancelled'
  ];

  for (const state of allStates) {
    assert.ok(getOperationStatusLabel(state).length > 0);
  }

  assert.equal(isActiveOperationState('pending'), true);
  assert.equal(isActiveOperationState('running'), true);
  assert.equal(isActiveOperationState('idle'), false);
  assert.equal(isActiveOperationState('completed'), false);

  assert.equal(isTerminalOperationState('completed'), true);
  assert.equal(isTerminalOperationState('partial_success'), true);
  assert.equal(isTerminalOperationState('failed'), true);
  assert.equal(isTerminalOperationState('cancelled'), true);
  assert.equal(isTerminalOperationState('running'), false);
});

test('Permanent Delete mapping uses real backend progress, exact count formatting, and exact completion copy', () => {
  const pending = createPendingPermanentDeleteOperation({
    operationId: 'permop_abc',
    totalCount: 25,
    reason: 'Cleanup data uji'
  });
  assert.equal(pending.kind, 'permanent_delete');
  assert.equal(pending.state, 'pending');
  assert.equal(pending.title, PERMANENT_DELETE_TITLE);
  assert.equal(pending.subtitle, PERMANENT_DELETE_SUBTITLE);
  assert.equal(pending.progressPercent, 0);
  assert.equal(pending.isIndeterminate, false);

  assert.equal(mapPermanentDeleteStatusToOpState('preparing'), 'pending');
  assert.equal(mapPermanentDeleteStatusToOpState('verifying'), 'running');
  assert.equal(mapPermanentDeleteStatusToOpState('processing'), 'running');
  assert.equal(mapPermanentDeleteStatusToOpState('completed'), 'completed');
  assert.equal(mapPermanentDeleteStatusToOpState('partial'), 'partial_success');
  assert.equal(mapPermanentDeleteStatusToOpState('failed'), 'failed');

  assert.equal(formatProcessedCountText(15, 25), '15 dari 25 data diproses');

  const runningOp = buildOperationFromPermanentDeleteState(
    makePermDeleteBackendOp({ status: 'processing', processedCount: 15, totalCount: 25 }),
    pending
  );
  assert.equal(runningOp.state, 'running');
  assert.equal(runningOp.title, 'Menghapus data permanen...');
  assert.equal(runningOp.subtitle, 'Proses berjalan di latar belakang...');
  assert.equal(runningOp.progressPercent, 60);
  assert.equal(runningOp.deleteMetrics?.succeededCount, 12);
  assert.equal(runningOp.deleteMetrics?.alreadyDeletedCount, 1);
  assert.equal(runningOp.deleteMetrics?.blockedCount, 1);
  assert.equal(runningOp.deleteMetrics?.failedCount, 1);

  const completedOp = buildOperationFromPermanentDeleteState(
    makePermDeleteBackendOp({
      status: 'completed',
      processedCount: 25,
      succeededCount: 25,
      alreadyDeletedCount: 0,
      blockedCount: 0,
      failedCount: 0
    }),
    runningOp
  );
  assert.equal(completedOp.state, 'completed');
  assert.equal(completedOp.title, COMPLETION_MESSAGES.permanent_delete.completed);
  assert.equal(completedOp.title, 'Penghapusan data berhasil diselesaikan.');
  assert.equal(completedOp.progressPercent, 100);

  const partialOp = buildOperationFromPermanentDeleteState(
    makePermDeleteBackendOp({
      status: 'partial',
      processedCount: 25,
      succeededCount: 20,
      blockedCount: 3,
      failedCount: 2
    }),
    runningOp,
    { needsResume: true, recoveredFromTimeout: true }
  );
  assert.equal(partialOp.state, 'partial_success');
  assert.equal(
    partialOp.title,
    'Penghapusan selesai dengan beberapa data gagal diproses.'
  );
  assert.equal(partialOp.deleteMetrics?.needsResume, true);
  assert.equal(partialOp.deleteMetrics?.recoveredFromTimeout, true);

  const failedOp = buildOperationFromPermanentDeleteState(
    makePermDeleteBackendOp({
      status: 'failed',
      processedCount: 5,
      succeededCount: 0,
      failedCount: 5,
      lastError: 'Constraint error'
    }),
    runningOp
  );
  assert.equal(failedOp.state, 'failed');
  assert.equal(failedOp.title, 'Penghapusan data gagal. Periksa detail operasi.');
  assert.equal(failedOp.errorMessage, 'Constraint error');
});

test('Data Loading uses indeterminate animation when total is unknown and real percentage when backend total is known', () => {
  assert.equal(computeBackendProgressPercent(10, null), null);
  assert.equal(computeBackendProgressPercent(null, 100), null);
  assert.equal(computeBackendProgressPercent(0, 0), null);
  assert.equal(computeBackendProgressPercent(250, 1000), 25);

  const id = createLoadingOperationId('op_load_test');
  assert.ok(id.startsWith('op_load_test_'));

  // Unknown total -> strictly indeterminate, progressPercent === null (no simulated %)
  let op = createDataLoadingOperation({
    operationId: id,
    moduleName: 'Work Orders & Master Data',
    sourceName: 'Supabase PostgreSQL',
    stage: 'Menghubungkan ke database'
  });
  assert.equal(op.kind, 'data_loading');
  assert.equal(op.state, 'running');
  assert.equal(op.title, DATA_LOADING_TITLE);
  assert.equal(op.subtitle, DATA_LOADING_SUBTITLE);
  assert.equal(op.isIndeterminate, true);
  assert.equal(op.progressPercent, null);

  op = updateDataLoadingOperation(op, {
    stage: 'Mengambil data',
    loadedCount: 250,
    totalCount: 1000
  });
  assert.equal(op.isIndeterminate, false);
  assert.equal(op.progressPercent, 25);
  assert.deepEqual(op.loadingMetrics?.stageHistory, [
    'Menghubungkan ke database',
    'Mengambil data'
  ]);

  op = updateDataLoadingOperation(op, {
    stage: 'Menyinkronkan data',
    loadedCount: 1000,
    totalCount: 1000
  });
  assert.equal(op.progressPercent, 100);

  const doneOp = completeDataLoadingOperation(op, {
    loadedCount: 1000,
    totalCount: 1000,
    stage: 'Memperbarui tampilan'
  });
  assert.equal(doneOp.state, 'completed');
  assert.equal(doneOp.title, 'Data berhasil dimuat.');
  assert.equal(doneOp.isIndeterminate, false);
  assert.equal(doneOp.progressPercent, 100);

  // Unknown-total completion keeps progressPercent null (renders completed 100% bar without fake mid-run %)
  const unknownTotalOp = createDataLoadingOperation({
    operationId: 'op_delta',
    moduleName: 'Sinkronisasi Work Order',
    stage: 'Mengambil data',
    loadedCount: 12,
    totalCount: null
  });
  assert.equal(unknownTotalOp.isIndeterminate, true);
  assert.equal(unknownTotalOp.progressPercent, null);

  const unknownDone = completeDataLoadingOperation(unknownTotalOp, {
    loadedCount: 12,
    totalCount: null
  });
  assert.equal(unknownDone.state, 'completed');
  assert.equal(unknownDone.title, 'Data berhasil dimuat.');
  assert.equal(unknownDone.isIndeterminate, false);

  const failedLoading = failDataLoadingOperation(unknownTotalOp, 'Timeout server');
  assert.equal(failedLoading.state, 'failed');
  assert.equal(failedLoading.title, 'Gagal memuat data. Silakan coba kembali.');
  assert.equal(failedLoading.errorMessage, 'Timeout server');
});

test('Multi-operation store supports concurrent ops, priority selection, and dismiss without cancelling', () => {
  const loadOp = createDataLoadingOperation({
    operationId: 'op_load_1',
    moduleName: 'Audit Hapus Permanen',
    stage: 'Mengambil data'
  });
  const delOp = buildOperationFromPermanentDeleteState(
    makePermDeleteBackendOp({ operationId: 'perm_1', status: 'processing', processedCount: 5, totalCount: 10 })
  );

  let ops: BackgroundOperation[] = [];
  ops = upsertBackgroundOperation(ops, loadOp);
  ops = upsertBackgroundOperation(ops, delOp);
  assert.equal(ops.length, 2);
  assert.equal(getVisibleBackgroundOperations(ops).length, 2);

  // Active permanent deletion takes priority over active data loading when preferred is not set
  assert.equal(selectDisplayedOperation(ops)?.operationId, 'perm_1');
  // Explicit user selection switches displayed toast
  assert.equal(selectDisplayedOperation(ops, 'op_load_1')?.operationId, 'op_load_1');

  // Dismissing visual toast only hides it visually; operation state stays 'running'
  ops = ops.map(o => (o.operationId === 'perm_1' ? { ...o, isDismissed: true } : o));
  const hiddenPerm = ops.find(o => o.operationId === 'perm_1')!;
  assert.equal(hiddenPerm.state, 'running');
  assert.equal(hiddenPerm.isDismissed, true);
  assert.equal(getVisibleBackgroundOperations(ops).length, 1);
  assert.equal(selectDisplayedOperation(ops)?.operationId, 'op_load_1');
});

test('Architecture & UI invariants: no simulated progress, no perm-delete Cancel button, global recovery & cleanup wired', () => {
  const floatingSrc = read('src/components/common/FloatingLoadingIndicator.tsx');
  const modalSrc = read('src/components/common/BackgroundOperationDetailModal.tsx');
  const animCtxSrc = read('src/context/AnimationContext.tsx');
  const appSrc = read('src/App.tsx');
  const appCtxSrc = read('src/context/AppContext.tsx');
  const cssSrc = read('src/index.css');

  // Must NOT contain simulated asymptotic 0.92 progress loop
  assert.equal(floatingSrc.includes('0.92 - st.p'), false);
  assert.ok(floatingSrc.includes('mj-f-indet'));
  assert.ok(floatingSrc.includes('data-testid="floating-loading-indicator"'));
  assert.ok(floatingSrc.includes('floating-op-expand-btn'));
  assert.ok(floatingSrc.includes('floating-op-dismiss-btn'));
  assert.ok(floatingSrc.includes('floating-op-view-details-btn'));

  // Permanent deletion detail modal must NOT render a Cancel button
  assert.equal(modalSrc.includes('Batalkan Penghapusan'), false);
  assert.equal(modalSrc.includes('Cancel Delete'), false);
  assert.ok(modalSrc.includes('detail-perm-succeeded'));
  assert.ok(modalSrc.includes('detail-perm-already-deleted'));
  assert.ok(modalSrc.includes('detail-perm-blocked'));
  assert.ok(modalSrc.includes('detail-perm-failed'));

  // Global boot recovery & root runner wired in App.tsx & AnimationContext.tsx
  assert.ok(appSrc.includes('recoverActivePermanentDeleteOperations'));
  assert.ok(animCtxSrc.includes('morajaws:perm-delete-completed'));
  assert.ok(animCtxSrc.includes('removeBackgroundOperation'));

  // AppContext handles cleanup on abort/401/logout/session expiry & cross-route deletion sync
  assert.ok(appCtxSrc.includes('morajaws:perm-delete-completed'));
  assert.ok(appCtxSrc.includes("removeBackgroundOperation('op_load_central_data')"));
  assert.ok(appCtxSrc.includes("removeBackgroundOperation('op_load_delta_sync')"));

  // Light Mode & Dark Mode CSS tokens + gradient progress + rounded pill + v2 ring/radial styles preserved
  assert.ok(cssSrc.includes('--mj-load-float-bg'));
  assert.ok(cssSrc.includes('html.dark'));
  assert.ok(cssSrc.includes('border-radius: 99px'));
  assert.ok(cssSrc.includes('linear-gradient(90deg, #8d39ed, #6848ef, #35cfe6)'));
  assert.ok(cssSrc.includes('.mj-itoast.compact'));
  assert.ok(cssSrc.includes('.mj-itoast.detailed'));
  assert.ok(cssSrc.includes('.mj-it-bars'));
  assert.ok(cssSrc.includes('.mj-it-pct'));
  assert.ok(cssSrc.includes('--mj-it-tbg'));
  assert.ok(cssSrc.includes('prefers-reduced-motion: reduce'));
});

test('Interactive Loading Toast v2: 3s auto-compact timing, ring circumference math, and auto-expand on partial/failed', () => {
  assert.equal(COMPACT_TOAST_DELAY_MS, 3000);
  assert.ok(Math.abs(TOAST_RING_CIRCUMFERENCE - 276.46) < 0.05);

  assert.ok(Math.abs(computeRingDashOffset(0, 'running') - TOAST_RING_CIRCUMFERENCE) < 0.01);
  assert.ok(Math.abs(computeRingDashOffset(50, 'running') - TOAST_RING_CIRCUMFERENCE / 2) < 0.01);
  assert.equal(computeRingDashOffset(100, 'running'), 0);
  assert.equal(computeRingDashOffset(null, 'completed'), 0);
  assert.equal(computeRingDashOffset(null, 'running'), TOAST_RING_CIRCUMFERENCE);

  // Operations start expanded (3s initial banner), not detailed
  const op = createPendingPermanentDeleteOperation({
    operationId: 'permop_v2',
    totalCount: 25
  });
  assert.equal(op.isExpanded, true);
  assert.equal(op.isDetailed, false);
  assert.equal(op.isDismissed, false);

  // Transition to partial_success or failed auto-opens detailed view and un-dismisses
  const runningCollapsed: BackgroundOperation = { ...op, state: 'running', isExpanded: false, isDetailed: false, isDismissed: true };
  const partialAuto = buildOperationFromPermanentDeleteState(
    makePermDeleteBackendOp({
      operationId: 'permop_v2',
      status: 'partial',
      processedCount: 25,
      succeededCount: 20,
      blockedCount: 3,
      failedCount: 2
    }),
    runningCollapsed
  );
  assert.equal(partialAuto.state, 'partial_success');
  assert.equal(partialAuto.isExpanded, true);
  assert.equal(partialAuto.isDetailed, true);
  assert.equal(partialAuto.isDismissed, false);

  const loadOp = createDataLoadingOperation({
    operationId: 'op_load_v2',
    moduleName: 'Work Orders',
    stage: 'Mengambil data'
  });
  assert.equal(loadOp.isExpanded, true);
  assert.equal(loadOp.isDetailed, false);
  const failedLoad = failDataLoadingOperation({ ...loadOp, isExpanded: false, isDismissed: true }, 'Network error');
  assert.equal(failedLoad.isExpanded, true);
  assert.equal(failedLoad.isDetailed, true);
  assert.equal(failedLoad.isDismissed, false);

  // Ensure AnimationContext schedules COMPACT_TOAST_DELAY_MS and never simulates fake progress
  const animCtxSrc = read('src/context/AnimationContext.tsx');
  assert.ok(animCtxSrc.includes('COMPACT_TOAST_DELAY_MS'));
  assert.ok(animCtxSrc.includes('scheduleCompactTransition'));
  assert.equal(animCtxSrc.includes('Math.random() <'), false);
});

