import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canCloseLeaveOverrideModal,
  executeLeaveOverrideSubmission,
  type LeaveOverrideModalState
} from '../src/utils/staffLeaveHelpers.ts';
import {
  __resetModalStackForTests,
  getLayerZIndex,
  getTopmostModalLayerId,
  registerModalLayer
} from '../src/utils/modalStack.ts';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

function createStateHarness(initial: LeaveOverrideModalState) {
  let state: LeaveOverrideModalState | null = initial;
  const snapshots: Array<{ isOpen: boolean; isSubmitting: boolean; errorMessage: string } | null> = [];
  const record = () => {
    snapshots.push(
      state
        ? {
            isOpen: state.isOpen,
            isSubmitting: state.isSubmitting,
            errorMessage: state.errorMessage
          }
        : null
    );
  };
  record();
  return {
    getState: () => state,
    setState: (
      updater:
        | LeaveOverrideModalState
        | null
        | ((prev: LeaveOverrideModalState | null) => LeaveOverrideModalState | null)
    ) => {
      state = typeof updater === 'function' ? updater(state) : updater;
      record();
    },
    snapshots
  };
}

test('LeaveOverrideConfirmModal: retry succeeds closes modal only after promise resolves', async () => {
  let resolveRetry!: (val: { success: true } | { success: false; error: string }) => void;
  const retryPromise = new Promise<{ success: true } | { success: false; error: string }>(resolve => {
    resolveRetry = resolve;
  });

  const harness = createStateHarness({
    isOpen: true,
    conflict: {
      code: 'INSTALLER_ON_LEAVE',
      installerId: 'inst-1',
      installerName: 'Budi Teknisi',
      leaveType: 'CUTI',
      scheduleDate: '2026-12-18',
      workOrderId: 'wo-1',
      woNumber: 'WO-001'
    },
    errorMessage: 'Teknisi sedang cuti.',
    isSubmitting: false,
    retryAction: async () => retryPromise
  });
  const inFlightRef = { current: false };

  const pending = executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Darurat area pelanggan VIP'
  });

  // While request is in flight: modal MUST stay open, submitting=true, and close MUST be blocked
  assert.ok(harness.getState() !== null, 'Modal must remain open while retry is running');
  assert.equal(harness.getState()?.isOpen, true);
  assert.equal(harness.getState()?.isSubmitting, true);
  assert.equal(canCloseLeaveOverrideModal(harness.getState(), inFlightRef.current), false);

  resolveRetry({ success: true });
  const outcome = await pending;

  assert.equal(outcome.closed, true);
  assert.equal(harness.getState(), null, 'Modal must close only after retry succeeds');
  assert.equal(inFlightRef.current, false);
  assert.deepEqual(
    harness.snapshots.map(s => (s ? s.isSubmitting : 'CLOSED')),
    [false, true, 'CLOSED']
  );
});

test('LeaveOverrideConfirmModal: retry returning { success: false, error } keeps modal open with actual error and allows retry', async () => {
  let attempt = 0;
  const receivedReasons: string[] = [];

  const harness = createStateHarness({
    isOpen: true,
    conflict: {
      code: 'INSTALLER_ON_LEAVE',
      installerId: 'inst-2',
      installerName: 'Andi Teknisi',
      leaveType: 'IZIN',
      scheduleDate: '2026-12-18',
      workOrderId: 'wo-2',
      woNumber: 'WO-002'
    },
    errorMessage: 'Konflik awal izin teknisi.',
    isSubmitting: false,
    retryAction: async reason => {
      attempt += 1;
      receivedReasons.push(reason);
      if (attempt === 1) {
        return { success: false, error: 'Override ditolak server: alasan tidak memenuhi audit.' };
      }
      return { success: true };
    }
  });
  const inFlightRef = { current: false };

  // First attempt fails
  const first = await executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Alasan kurang lengkap'
  });

  assert.equal(first.closed, false);
  assert.equal(first.error, 'Override ditolak server: alasan tidak memenuhi audit.');
  assert.ok(harness.getState() !== null, 'Modal must stay open after retry failure');
  assert.equal(harness.getState()?.isOpen, true);
  assert.equal(harness.getState()?.isSubmitting, false);
  assert.equal(
    harness.getState()?.errorMessage,
    'Override ditolak server: alasan tidak memenuhi audit.'
  );
  assert.equal(canCloseLeaveOverrideModal(harness.getState(), inFlightRef.current), true);

  // User updates reason and retries successfully
  const second = await executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Disetujui Kepala Operasional untuk penanganan gangguan massal'
  });

  assert.equal(second.closed, true);
  assert.equal(harness.getState(), null);
  assert.deepEqual(receivedReasons, [
    'Alasan kurang lengkap',
    'Disetujui Kepala Operasional untuk penanganan gangguan massal'
  ]);
});

test('LeaveOverrideConfirmModal: thrown Error keeps modal open and surfaces actual error message', async () => {
  const harness = createStateHarness({
    isOpen: true,
    conflict: null,
    errorMessage: 'Konflik awal.',
    isSubmitting: false,
    retryAction: async () => {
      throw new Error('Koneksi database terputus (503)');
    }
  });
  const inFlightRef = { current: false };

  const outcome = await executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Override darurat lapangan'
  });

  assert.equal(outcome.closed, false);
  assert.ok(harness.getState() !== null);
  assert.equal(harness.getState()?.isSubmitting, false);
  assert.equal(harness.getState()?.errorMessage, 'Koneksi database terputus (503)');
  assert.equal(inFlightRef.current, false);
});

test('LeaveOverrideConfirmModal: double submission is prevented while retry is in flight', async () => {
  let calls = 0;
  let releaseRetry!: () => void;

  const harness = createStateHarness({
    isOpen: true,
    conflict: null,
    errorMessage: 'Konflik.',
    isSubmitting: false,
    retryAction: async () => {
      calls += 1;
      await new Promise<void>(resolve => {
        releaseRetry = resolve;
      });
      return { success: true };
    }
  });
  const inFlightRef = { current: false };

  const p1 = executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Alasan valid 1'
  });
  const p2 = executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Alasan valid 2'
  });

  const r2 = await p2;
  assert.equal(r2.skipped, true);
  assert.equal(calls, 1, 'Retry action must execute only once during double submit');
  assert.equal(canCloseLeaveOverrideModal(harness.getState(), inFlightRef.current), false);

  releaseRetry();
  const r1 = await p1;
  assert.equal(r1.closed, true);
  assert.equal(calls, 1);
  assert.equal(harness.getState(), null);
});

test('OverdueWorkOrdersView wires safe LeaveOverrideConfirmModal submission without premature null reset', () => {
  const overdueSrc = read('src/components/tickets/OverdueWorkOrdersView.tsx');
  assert.ok(overdueSrc.includes('executeLeaveOverrideSubmission'), 'Must use executeLeaveOverrideSubmission');
  assert.ok(overdueSrc.includes('canCloseLeaveOverrideModal'), 'Must guard onClose via canCloseLeaveOverrideModal');
  assert.ok(overdueSrc.includes('leaveOverrideInFlightRef'), 'Must guard double submission via ref');

  const modalSlice = overdueSrc.slice(overdueSrc.indexOf('<LeaveOverrideConfirmModal'));
  const handlerSlice = modalSlice.slice(0, modalSlice.indexOf('/>'));
  assert.equal(
    /setLeaveConflictModal\(null\);\s*await\s+retry/.test(handlerSlice),
    false,
    'Must NOT clear modal state before awaiting retry'
  );
});

test('Staff Leave modals: nested modalStack layer priority & ref-counted document scroll lock', () => {
  const prevDoc = (globalThis as any).document;
  const mockDoc = {
    documentElement: { style: { overflow: '' } },
    body: { style: { overflow: '', overscrollBehavior: '' } }
  };
  (globalThis as any).document = mockDoc;
  try {
    __resetModalStackForTests();

    const releaseParent = registerModalLayer('leave-detail-modal', {
      tier: 'modal',
      lockScroll: true
    });
    assert.equal(getTopmostModalLayerId(), 'leave-detail-modal');
    assert.equal(mockDoc.body.style.overflow, 'hidden');
    assert.equal(mockDoc.documentElement.style.overflow, 'hidden');

    const releaseNested = registerModalLayer('leave-reject-nested', {
      tier: 'nested',
      lockScroll: true
    });
    assert.equal(getTopmostModalLayerId(), 'leave-reject-nested');
    assert.ok(
      getLayerZIndex('leave-reject-nested', 'nested') > getLayerZIndex('leave-detail-modal', 'modal'),
      'Nested modal must stack strictly above parent modal'
    );

    // Closing nested keeps parent scroll lock intact and restores top to parent
    releaseNested();
    assert.equal(getTopmostModalLayerId(), 'leave-detail-modal');
    assert.equal(mockDoc.body.style.overflow, 'hidden');

    // Closing parent unlocks scroll completely
    releaseParent();
    assert.equal(getTopmostModalLayerId(), null);
    assert.equal(mockDoc.body.style.overflow, '');
    assert.equal(mockDoc.documentElement.style.overflow, '');
  } finally {
    __resetModalStackForTests();
    (globalThis as any).document = prevDoc;
  }
});

test('Staff Leave modal components wire useModalLayerInfo, useDialogA11y, portal, busy close guards, and 92dvh fallback', () => {
  const cssSrc = read('src/index.css');
  assert.match(cssSrc, /@supports not \(height:\s*1dvh\)[\s\S]*?\.mj-dialog-max-92[\s\S]*?max-height:\s*92vh;/);

  const modalFiles = [
    'src/components/leave/StaffLeaveSettingsModal.tsx',
    'src/components/leave/AutoSchedulePreviewModal.tsx',
    'src/components/leave/LeaveRosterTab.tsx',
    'src/components/leave/LeaveApprovalPanel.tsx'
  ];

  for (const rel of modalFiles) {
    const src = read(rel);
    assert.ok(src.includes('useModalLayerInfo'), `${rel} must use useModalLayerInfo`);
    assert.ok(src.includes('useDialogA11y'), `${rel} must use useDialogA11y`);
    assert.ok(src.includes('createPortal'), `${rel} must portal modal layers to document.body`);
    assert.ok(src.includes('trapFocus: true'), `${rel} must enable focus trap`);
    assert.ok(src.includes('restoreFocus: true'), `${rel} must enable focus restoration`);
    assert.ok(src.includes('lockScroll: true'), `${rel} must enable scroll lock`);
    assert.ok(src.includes('max-h-[92dvh]'), `${rel} must use 92dvh dynamic viewport sizing`);
    assert.ok(src.includes('mj-dialog-max-92'), `${rel} must include legacy 92vh fallback class`);
    assert.equal(
      src.includes("window.addEventListener('keydown', onKeyDown)"),
      false,
      `${rel} should delegate Escape handling solely to useDialogA11y`
    );
  }
});
