import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canCloseLeaveOverrideModal,
  executeLeaveOverrideSubmission,
  extractInstallerLeaveConflict,
  type LeaveOverrideModalState,
  type LeaveOverrideRetryResult
} from '../src/utils/staffLeaveHelpers.ts';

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

function makeConflict(workOrderId: string, woNumber: string) {
  return {
    code: 'INSTALLER_ON_LEAVE' as const,
    installerId: 'inst-101',
    installerName: 'Teknisi Cuti',
    leaveType: 'CUTI' as const,
    scheduleDate: '2026-12-19',
    workOrderId,
    woNumber
  };
}

function extractModalBlock(src: string): string {
  const start = src.indexOf('<LeaveOverrideConfirmModal');
  assert.ok(start !== -1, 'Expected <LeaveOverrideConfirmModal JSX block');
  const end = src.indexOf('/>', start);
  assert.ok(end !== -1, 'Expected closing /> for <LeaveOverrideConfirmModal');
  return src.slice(start, end + 2);
}

function extractSetLeaveConflictCalls(src: string): string[] {
  const blocks: string[] = [];
  let cursor = 0;
  while (true) {
    const idx = src.indexOf('setLeaveConflictModal({', cursor);
    if (idx === -1) break;
    let depth = 0;
    let started = false;
    let endIdx = idx;
    for (let i = idx; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{') {
        depth += 1;
        started = true;
      } else if (ch === '}') {
        depth -= 1;
        if (started && depth === 0) {
          endIdx = i + 1;
          break;
        }
      }
    }
    blocks.push(src.slice(idx, endIdx));
    cursor = endIdx;
  }
  return blocks;
}

test('Success contract distinguishes { success: true }, { success: false, error }, reject, and void', async () => {
  // 1. Promise resolves { success: true } -> closes only after resolve
  {
    let resolveFn!: (v: LeaveOverrideRetryResult) => void;
    const p = new Promise<LeaveOverrideRetryResult>(r => {
      resolveFn = r;
    });
    const harness = createStateHarness({
      isOpen: true,
      conflict: makeConflict('wo-ok', 'WO-OK'),
      errorMessage: 'Konflik awal.',
      isSubmitting: false,
      retryAction: () => p
    });
    const inFlightRef = { current: false };
    const run = executeLeaveOverrideSubmission({
      getState: harness.getState,
      setState: harness.setState,
      inFlightRef,
      overrideReason: 'Darurat jaringan VIP'
    });

    assert.equal(harness.getState()?.isOpen, true);
    assert.equal(harness.getState()?.isSubmitting, true);
    assert.equal(canCloseLeaveOverrideModal(harness.getState(), inFlightRef.current), false);
    assert.equal(inFlightRef.current, true);

    resolveFn({ success: true });
    const res = await run;
    assert.equal(res.closed, true);
    assert.equal(harness.getState(), null);
    assert.equal(inFlightRef.current, false);
    assert.deepEqual(
      harness.snapshots.map(s => (s ? s.isSubmitting : 'CLOSED')),
      [false, true, 'CLOSED']
    );
  }

  // 2. Promise resolves { success: false, error } -> keeps modal open with actual error
  {
    const harness = createStateHarness({
      isOpen: true,
      conflict: makeConflict('wo-fail', 'WO-FAIL'),
      errorMessage: 'Konflik awal.',
      isSubmitting: false,
      retryAction: async () => ({ success: false, error: 'Server menolak override: alasan tidak sah.' })
    });
    const inFlightRef = { current: false };
    const res = await executeLeaveOverrideSubmission({
      getState: harness.getState,
      setState: harness.setState,
      inFlightRef,
      overrideReason: 'Alasan pendek'
    });

    assert.equal(res.closed, false);
    assert.equal(res.error, 'Server menolak override: alasan tidak sah.');
    assert.equal(harness.getState()?.isOpen, true);
    assert.equal(harness.getState()?.isSubmitting, false);
    assert.equal(harness.getState()?.errorMessage, 'Server menolak override: alasan tidak sah.');
    assert.equal(inFlightRef.current, false);
    assert.equal(canCloseLeaveOverrideModal(harness.getState(), inFlightRef.current), true);
  }

  // 3. Promise rejects -> keeps modal open with actual thrown message & clears guard via finally
  {
    const harness = createStateHarness({
      isOpen: true,
      conflict: makeConflict('wo-rej', 'WO-REJ'),
      errorMessage: 'Konflik awal.',
      isSubmitting: false,
      retryAction: async () => {
        throw new Error('HTTP 503 database unavailable');
      }
    });
    const inFlightRef = { current: false };
    const res = await executeLeaveOverrideSubmission({
      getState: harness.getState,
      setState: harness.setState,
      inFlightRef,
      overrideReason: 'Alasan darurat lapangan'
    });

    assert.equal(res.closed, false);
    assert.equal(res.error, 'HTTP 503 database unavailable');
    assert.equal(harness.getState()?.isOpen, true);
    assert.equal(harness.getState()?.isSubmitting, false);
    assert.equal(harness.getState()?.errorMessage, 'HTTP 503 database unavailable');
    assert.equal(inFlightRef.current, false);
  }

  // 4. Promise resolves void (undefined) -> helper treats void as success (demonstrates why callers must NOT swallow failures!)
  {
    const harness = createStateHarness({
      isOpen: true,
      conflict: makeConflict('wo-void', 'WO-VOID'),
      errorMessage: 'Konflik awal.',
      isSubmitting: false,
      retryAction: async () => {
        return undefined;
      }
    });
    const inFlightRef = { current: false };
    const res = await executeLeaveOverrideSubmission({
      getState: harness.getState,
      setState: harness.setState,
      inFlightRef,
      overrideReason: 'Alasan void test'
    });

    assert.equal(res.closed, true);
    assert.equal(harness.getState(), null);
    assert.equal(inFlightRef.current, false);
  }
});

test('Caller adapter simulation: returning { success: false, error } prevents silent failure closure, allows reason fix & retry, blocks double submit', async () => {
  const simulateCallerAdapter = async (
    apiCall: (opts: { leaveOverride: boolean; leaveOverrideReason: string }) => Promise<{
      success: boolean;
      error?: string;
      code?: string;
      httpStatus?: number;
    }>,
    overrideReason: string
  ): Promise<LeaveOverrideRetryResult> => {
    try {
      const res = await apiCall({ leaveOverride: true, leaveOverrideReason: overrideReason });
      if (res.success) return { success: true };
      const lc = extractInstallerLeaveConflict(res, makeConflict('wo-sim', 'WO-SIM'));
      return {
        success: false,
        error: res.error || (lc.isConflict ? lc.errorMessage : undefined) || 'Gagal memproses override.'
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Gagal memproses override.' };
    }
  };

  let attempt = 0;
  let releaseSecond!: () => void;
  const reasonsSeen: string[] = [];

  const harness = createStateHarness({
    isOpen: true,
    conflict: makeConflict('wo-sim', 'WO-SIM'),
    errorMessage: 'Teknisi sedang CUTI.',
    isSubmitting: false,
    retryAction: async reason =>
      await simulateCallerAdapter(async opts => {
        attempt += 1;
        reasonsSeen.push(opts.leaveOverrideReason);
        if (attempt === 1) {
          return { success: false, error: 'Alasan override wajib menjelaskan urgensi pelanggan.' };
        }
        await new Promise<void>(resolve => {
          releaseSecond = resolve;
        });
        return { success: true };
      }, reason)
  });
  const inFlightRef = { current: false };

  // Attempt 1: server returns { success: false } without throwing -> modal MUST remain open
  const first = await executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Override dulu'
  });
  assert.equal(first.closed, false);
  assert.equal(harness.getState()?.isOpen, true);
  assert.equal(harness.getState()?.errorMessage, 'Alasan override wajib menjelaskan urgensi pelanggan.');

  // Attempt 2: user revises reason, triggers double submit -> only ONE request runs, close blocked
  const p2 = executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Urgensi gangguan massal disetujui Ops Head'
  });
  const p2Dup = executeLeaveOverrideSubmission({
    getState: harness.getState,
    setState: harness.setState,
    inFlightRef,
    overrideReason: 'Duplikat klik kedua'
  });
  assert.equal((await p2Dup).skipped, true);
  assert.equal(attempt, 2);
  assert.equal(canCloseLeaveOverrideModal(harness.getState(), inFlightRef.current), false);
  assert.equal(harness.getState()?.isSubmitting, true);

  releaseSecond();
  const second = await p2;
  assert.equal(second.closed, true);
  assert.equal(harness.getState(), null);
  assert.equal(inFlightRef.current, false);
  assert.deepEqual(reasonsSeen, [
    'Override dulu',
    'Urgensi gangguan massal disetujui Ops Head'
  ]);
});

test('TicketDetailModal wires safe LeaveOverrideConfirmModal handlers and explicit retry result adapter', () => {
  const src = read('src/components/tickets/TicketDetailModal.tsx');
  assert.ok(src.includes('useState<LeaveOverrideModalState | null>(null)'), 'Must type state as LeaveOverrideModalState');
  assert.ok(src.includes('leaveOverrideInFlightRef'), 'Must track in-flight guard via ref');
  assert.equal(
    /setLeaveConflictModal\(null\);\s*await\s+retry/.test(src),
    false,
    'TicketDetailModal must NOT close modal before awaiting retry'
  );

  const modalBlock = extractModalBlock(src);
  assert.ok(
    modalBlock.includes('canCloseLeaveOverrideModal(leaveConflictModal, leaveOverrideInFlightRef.current)'),
    'onClose must guard via canCloseLeaveOverrideModal'
  );
  assert.ok(modalBlock.includes('executeLeaveOverrideSubmission({'), 'onConfirmOverride must call executeLeaveOverrideSubmission');
  assert.ok(modalBlock.includes('inFlightRef: leaveOverrideInFlightRef'), 'Must pass leaveOverrideInFlightRef');

  const calls = extractSetLeaveConflictCalls(src);
  assert.equal(calls.length, 1, 'TicketDetailModal should have 1 setLeaveConflictModal call site');
  assert.match(calls[0], /retryAction:\s*async\s+overrideReason\s*=>\s*\{\s*return await runInlineAssign\(/);

  // Verify runInlineAssign explicitly returns success/failure and catches errors
  assert.match(src, /const runInlineAssign = async[\s\S]*?\):\s*Promise<LeaveOverrideRetryResult>/);
  assert.ok(src.includes('if (res.success) {\n                                      return { success: true };'));
  assert.ok(src.includes("error: err?.message || 'Gagal menugaskan teknisi ke Work Order ini.'"));
});

test('LeaderPortal wires safe LeaveOverrideConfirmModal handlers and explicit retry result adapters on ALL 7 call sites', () => {
  const src = read('src/components/portals/LeaderPortal.tsx');
  assert.ok(src.includes('useState<LeaveOverrideModalState | null>(null)'), 'Must type state as LeaveOverrideModalState');
  assert.ok(src.includes('leaveOverrideInFlightRef'), 'Must track in-flight guard via ref');
  assert.equal(
    /setLeaveConflictModal\(null\);\s*await\s+retry/.test(src),
    false,
    'LeaderPortal must NOT close modal before awaiting retry'
  );

  const modalBlock = extractModalBlock(src);
  assert.ok(
    modalBlock.includes('canCloseLeaveOverrideModal(leaveConflictModal, leaveOverrideInFlightRef.current)'),
    'onClose must guard via canCloseLeaveOverrideModal'
  );
  assert.ok(modalBlock.includes('executeLeaveOverrideSubmission({'), 'onConfirmOverride must call executeLeaveOverrideSubmission');
  assert.ok(modalBlock.includes('inFlightRef: leaveOverrideInFlightRef'), 'Must pass leaveOverrideInFlightRef');

  const calls = extractSetLeaveConflictCalls(src);
  assert.equal(calls.length, 7, 'LeaderPortal must have all 7 setLeaveConflictModal call sites audited');
  for (const [idx, call] of calls.entries()) {
    assert.match(
      call,
      /retryAction:\s*async\s+overrideReason\s*=>\s*\{\s*return await /,
      `LeaderPortal setLeaveConflictModal call #${idx + 1} must return awaited retry result`
    );
  }

  for (const fnName of [
    'executeTwoStepReassign',
    'handleAssignTicket',
    'executeBulkAssignModal',
    'executeBulkQuickAssign',
    'executeDirectBulkAssign',
    'executeBulkReassign',
    'runUploadAssign'
  ]) {
    assert.match(
      src,
      new RegExp(`const ${fnName} = async[\\s\\S]*?\\): Promise<LeaveOverrideRetryResult>`),
      `${fnName} must return Promise<LeaveOverrideRetryResult>`
    );
  }

  // Verify role workflow invariant preserved
  assert.ok(src.includes("const canAssignOrReassign = isLeaderRole || isSuperAdminRole;"));
});

test('StitchLeaderCommandHub wires safe LeaveOverrideConfirmModal handlers and explicit retry result adapter', () => {
  const src = read('src/components/portals/StitchLeaderCommandHub.tsx');
  assert.ok(src.includes('useState<LeaveOverrideModalState | null>(null)'), 'Must type state as LeaveOverrideModalState');
  assert.ok(src.includes('leaveOverrideInFlightRef'), 'Must track in-flight guard via ref');
  assert.equal(
    /setLeaveConflictModal\(null\);\s*await\s+retry/.test(src),
    false,
    'StitchLeaderCommandHub must NOT close modal before awaiting retry'
  );

  const modalBlock = extractModalBlock(src);
  assert.ok(
    modalBlock.includes('canCloseLeaveOverrideModal(leaveConflictModal, leaveOverrideInFlightRef.current)'),
    'onClose must guard via canCloseLeaveOverrideModal'
  );
  assert.ok(modalBlock.includes('executeLeaveOverrideSubmission({'), 'onConfirmOverride must call executeLeaveOverrideSubmission');
  assert.ok(modalBlock.includes('inFlightRef: leaveOverrideInFlightRef'), 'Must pass leaveOverrideInFlightRef');

  const calls = extractSetLeaveConflictCalls(src);
  assert.equal(calls.length, 1, 'StitchLeaderCommandHub should have 1 setLeaveConflictModal call site');
  assert.match(calls[0], /retryAction:\s*async\s+overrideReason\s*=>\s*\{\s*return await executeManualAssign\(/);

  assert.match(src, /const executeManualAssign = async[\s\S]*?\):\s*Promise<LeaveOverrideRetryResult>/);
  assert.ok(src.includes("error: err?.message || 'Gagal menyimpan disposisi penugasan teknisi.'"));

  // Verify role workflow invariant preserved
  assert.ok(src.includes("if (currentUser.role !== 'leader' && currentUser.role !== 'super_admin')"));
});
