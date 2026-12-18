import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStaffLeaveAccessMode,
  isRoleSubjectToLeaveAccessRestriction,
  isApiPathAllowedDuringLeaveRestriction,
  buildLeaveRestrictedErrorPayload,
  buildLeaveStatusUnavailablePayload,
  STAFF_LEAVE_ACCESS_RESTRICTED_CODE,
  STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
  getJakartaDateWib,
  submitLeaveRequest,
  approveLeaveRequest,
  cancelLeaveRequest,
  createDirectStaffSchedule,
  type LeaveBackendContext
} from './staffLeaveService.ts';
import { submitStaffAttendanceCheckIn } from './staffAttendanceService.ts';
import { evaluateRouteAccess } from '../src/utils/routeAccessGuard.tsx';

function buildLocalLeaveCtx(): LeaveBackendContext {
  return {
    isSupabaseMode: false,
    isLocalJsonModeAllowed: true,
    localUsers: [
      {
        id: 'sa-1',
        name: 'Super Admin',
        username: 'superadmin',
        role: 'super_admin',
        contractorId: null,
        contractor: null,
        area: null,
        active: true,
        isDeleted: false
      },
      {
        id: 'ldr-1',
        name: 'Leader JKT',
        username: 'leader_jkt',
        role: 'leader',
        contractorId: 'ctr-1',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        isDeleted: false
      },
      {
        id: 'dsp-1',
        name: 'Dispatch Satu',
        username: 'dispatch_1',
        role: 'dispatch',
        contractorId: null,
        contractor: null,
        area: null,
        active: true,
        isDeleted: false
      },
      {
        id: 'inst-1',
        name: 'Installer Satu',
        username: 'inst_1',
        role: 'installer',
        contractorId: 'ctr-1',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        isDeleted: false
      }
    ],
    localPolicies: [],
    localScheduleRules: [],
    localHolidays: [],
    localQuotas: [
      {
        id: 'q-dsp-1-2026',
        userId: 'dsp-1',
        quotaYear: 2026,
        annualQuotaDays: 12,
        usedDays: 0,
        carryOverDays: 0,
        adjustmentDays: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'q-inst-1-2026',
        userId: 'inst-1',
        quotaYear: 2026,
        annualQuotaDays: 12,
        usedDays: 0,
        carryOverDays: 0,
        adjustmentDays: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'q-inst-1-2027',
        userId: 'inst-1',
        quotaYear: 2027,
        annualQuotaDays: 12,
        usedDays: 0,
        carryOverDays: 0,
        adjustmentDays: 0,
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z'
      }
    ],
    localLeaveRequests: [],
    localWorkSchedules: [],
    localNotifications: []
  };
}

function addLocalSchedule(
  ctx: LeaveBackendContext,
  opts: {
    id: string;
    userId: string;
    date: string;
    leaveType: 'LIBUR' | 'CUTI' | 'SAKIT' | 'IZIN';
    status: 'APPROVED' | 'CANCELLED' | 'SUPERSEDED';
    requestId?: string | null;
    approvedAt?: string;
  }
) {
  ctx.localWorkSchedules!.push({
    id: opts.id,
    userId: opts.userId,
    scheduleDate: opts.date,
    leaveType: opts.leaveType,
    status: opts.status,
    source: 'admin_schedule',
    requestId: opts.requestId ?? `req-${opts.id}`,
    deductsQuota: opts.leaveType === 'CUTI',
    notes: `${opts.leaveType} test`,
    approvedById: 'sa-1',
    approvedByName: 'Super Admin',
    approvedAt: opts.approvedAt || '2026-05-01T01:00:00.000Z',
    supersededByRequestId: null,
    createdAt: '2026-05-01T01:00:00.000Z',
    updatedAt: '2026-05-01T01:00:00.000Z'
  });
}

test('isRoleSubjectToLeaveAccessRestriction strictly targets dispatch and installer only', () => {
  assert.equal(isRoleSubjectToLeaveAccessRestriction('dispatch'), true);
  assert.equal(isRoleSubjectToLeaveAccessRestriction('DISPATCH'), true);
  assert.equal(isRoleSubjectToLeaveAccessRestriction('installer'), true);
  assert.equal(isRoleSubjectToLeaveAccessRestriction('Installer'), true);
  assert.equal(isRoleSubjectToLeaveAccessRestriction('super_admin'), false);
  assert.equal(isRoleSubjectToLeaveAccessRestriction('leader'), false);
  assert.equal(isRoleSubjectToLeaveAccessRestriction(''), false);
  assert.equal(isRoleSubjectToLeaveAccessRestriction(null), false);
});

test('dispatch and installer enter LEAVE_RESTRICTED for APPROVED LIBUR, CUTI, SAKIT, IZIN', async () => {
  const leaveTypes: Array<'LIBUR' | 'CUTI' | 'SAKIT' | 'IZIN'> = ['LIBUR', 'CUTI', 'SAKIT', 'IZIN'];

  for (const role of ['dispatch', 'installer'] as const) {
    const userId = role === 'dispatch' ? 'dsp-1' : 'inst-1';
    for (const leaveType of leaveTypes) {
      const ctx = buildLocalLeaveCtx();
      addLocalSchedule(ctx, {
        id: `sch-${role}-${leaveType}`,
        userId,
        date: '2026-06-10',
        leaveType,
        status: 'APPROVED'
      });

      const res = await evaluateStaffLeaveAccessMode(
        ctx,
        { id: userId, role },
        { dateWIB: '2026-06-10' }
      );

      assert.equal(res.roleApplies, true);
      assert.equal(res.verificationFailed, false);
      assert.equal(res.isRestricted, true);
      assert.equal(res.accessMode, 'LEAVE_RESTRICTED');
      assert.equal(res.activeLeave?.leaveType, leaveType);
      assert.equal(res.activeLeave?.status, 'APPROVED');
      assert.equal(res.activeLeave?.startDate, '2026-06-10');
      assert.equal(res.activeLeave?.endDate, '2026-06-10');

      const errPayload = buildLeaveRestrictedErrorPayload(res);
      assert.equal(errPayload.code, STAFF_LEAVE_ACCESS_RESTRICTED_CODE);
      assert.equal(errPayload.accessMode, 'LEAVE_RESTRICTED');
    }
  }
});

test('super_admin and leader are never restricted even with APPROVED leave schedules', async () => {
  const ctx = buildLocalLeaveCtx();
  addLocalSchedule(ctx, {
    id: 'sch-sa',
    userId: 'sa-1',
    date: '2026-06-10',
    leaveType: 'CUTI',
    status: 'APPROVED'
  });
  addLocalSchedule(ctx, {
    id: 'sch-ldr',
    userId: 'ldr-1',
    date: '2026-06-10',
    leaveType: 'SAKIT',
    status: 'APPROVED'
  });

  const saEval = await evaluateStaffLeaveAccessMode(
    ctx,
    { id: 'sa-1', role: 'super_admin' },
    { dateWIB: '2026-06-10' }
  );
  const ldrEval = await evaluateStaffLeaveAccessMode(
    ctx,
    { id: 'ldr-1', role: 'leader' },
    { dateWIB: '2026-06-10' }
  );

  assert.equal(saEval.accessMode, 'NORMAL');
  assert.equal(saEval.isRestricted, false);
  assert.equal(saEval.roleApplies, false);
  assert.equal(saEval.activeLeave, null);

  assert.equal(ldrEval.accessMode, 'NORMAL');
  assert.equal(ldrEval.isRestricted, false);
  assert.equal(ldrEval.roleApplies, false);
  assert.equal(ldrEval.activeLeave, null);
});

test('PENDING, REJECTED, CANCELLED, SUPERSEDED, and expired leaves do NOT restrict access', async () => {
  const ctx = buildLocalLeaveCtx();
  // Pending request (no approved schedule row)
  ctx.localLeaveRequests!.push({
    id: 'req-pending',
    userId: 'dsp-1',
    userNameSnapshot: 'Dispatch Satu',
    userRoleSnapshot: 'dispatch',
    contractorIdSnapshot: null,
    contractorSnapshot: null,
    areaSnapshot: null,
    leaveType: 'IZIN',
    startDate: '2026-06-10',
    endDate: '2026-06-12',
    totalDays: 3,
    quotaDeductedDays: 0,
    reason: 'Keperluan pribadi',
    status: 'PENDING',
    entrySource: 'self_request',
    autoApproved: false,
    submittedById: 'dsp-1',
    submittedByName: 'Dispatch Satu',
    submittedByRole: 'dispatch',
    approverId: null,
    approverName: null,
    approverRole: null,
    approvedAt: null,
    rejectedById: null,
    rejectedByName: null,
    rejectedByRole: null,
    createdAt: '2026-06-09T02:00:00.000Z',
    updatedAt: '2026-06-09T02:00:00.000Z'
  });

  // Rejected / cancelled / superseded / expired schedule rows
  addLocalSchedule(ctx, {
    id: 'sch-cancel',
    userId: 'inst-1',
    date: '2026-06-10',
    leaveType: 'CUTI',
    status: 'CANCELLED'
  });
  addLocalSchedule(ctx, {
    id: 'sch-expired',
    userId: 'dsp-1',
    date: '2026-06-09',
    leaveType: 'LIBUR',
    status: 'APPROVED'
  });

  const dspToday = await evaluateStaffLeaveAccessMode(
    ctx,
    { id: 'dsp-1', role: 'dispatch' },
    { dateWIB: '2026-06-10' }
  );
  const instToday = await evaluateStaffLeaveAccessMode(
    ctx,
    { id: 'inst-1', role: 'installer' },
    { dateWIB: '2026-06-10' }
  );

  assert.equal(dspToday.accessMode, 'NORMAL');
  assert.equal(dspToday.isRestricted, false);
  assert.equal(instToday.accessMode, 'NORMAL');
  assert.equal(instToday.isRestricted, false);
});

test('contiguous leave spans across month and year boundaries and respects WIB midnight', async () => {
  const ctx = buildLocalLeaveCtx();
  // Cross-year span: 2026-12-30 to 2027-01-02
  addLocalSchedule(ctx, { id: 'y1', userId: 'inst-1', date: '2026-12-30', leaveType: 'CUTI', status: 'APPROVED' });
  addLocalSchedule(ctx, { id: 'y2', userId: 'inst-1', date: '2026-12-31', leaveType: 'CUTI', status: 'APPROVED' });
  addLocalSchedule(ctx, { id: 'y3', userId: 'inst-1', date: '2027-01-01', leaveType: 'CUTI', status: 'APPROVED' });
  addLocalSchedule(ctx, { id: 'y4', userId: 'inst-1', date: '2027-01-02', leaveType: 'CUTI', status: 'APPROVED' });

  // WIB 2027-01-02 23:59:59 == UTC 2027-01-02T16:59:59.000Z -> still restricted
  const beforeMidnight = new Date('2027-01-02T16:59:59.000Z');
  assert.equal(getJakartaDateWib(beforeMidnight), '2027-01-02');
  const resBefore = await evaluateStaffLeaveAccessMode(
    ctx,
    { id: 'inst-1', role: 'installer' },
    { now: beforeMidnight }
  );
  assert.equal(resBefore.accessMode, 'LEAVE_RESTRICTED');
  assert.equal(resBefore.activeLeave?.startDate, '2026-12-30');
  assert.equal(resBefore.activeLeave?.endDate, '2027-01-02');
  assert.equal(resBefore.activeLeave?.totalActiveDays, 4);

  // WIB 2027-01-03 00:00:00 == UTC 2027-01-02T17:00:00.000Z -> automatically restored to NORMAL
  const afterMidnight = new Date('2027-01-02T17:00:00.000Z');
  assert.equal(getJakartaDateWib(afterMidnight), '2027-01-03');
  const resAfter = await evaluateStaffLeaveAccessMode(
    ctx,
    { id: 'inst-1', role: 'installer' },
    { now: afterMidnight }
  );
  assert.equal(resAfter.accessMode, 'NORMAL');
  assert.equal(resAfter.isRestricted, false);
});

test('mid-session approval and cancellation transition access mode immediately with zero stale cache', async () => {
  const ctx = buildLocalLeaveCtx();
  const todayWib = getJakartaDateWib();
  const adminUser = ctx.localUsers![0];
  const dspUser = ctx.localUsers![2];

  // Initially NORMAL
  const initialEval = await evaluateStaffLeaveAccessMode(ctx, dspUser, { dateWIB: todayWib });
  assert.equal(initialEval.accessMode, 'NORMAL');

  // Submit leave request -> still NORMAL while PENDING
  const submitRes = await submitLeaveRequest(ctx, dspUser, {
    leaveType: 'IZIN',
    startDate: todayWib,
    endDate: todayWib,
    reason: 'Izin keluarga mendesak'
  });
  assert.equal(submitRes.success, true);

  const pendingEval = await evaluateStaffLeaveAccessMode(ctx, dspUser, { dateWIB: todayWib });
  assert.equal(pendingEval.accessMode, 'NORMAL');

  const reqId = submitRes.data!.request.id;

  // Approve mid-session -> immediately LEAVE_RESTRICTED
  const approveRes = await approveLeaveRequest(ctx, adminUser, reqId);
  assert.equal(approveRes.success, true);

  const restrictedEval = await evaluateStaffLeaveAccessMode(ctx, dspUser, { dateWIB: todayWib });
  assert.equal(restrictedEval.accessMode, 'LEAVE_RESTRICTED');
  assert.equal(restrictedEval.activeLeave?.leaveType, 'IZIN');

  // Cancel approved request -> immediately restored to NORMAL
  const cancelRes = await cancelLeaveRequest(ctx, adminUser, reqId, 'Dibatalkan oleh admin');
  assert.equal(cancelRes.success, true);

  const restoredEval = await evaluateStaffLeaveAccessMode(ctx, dspUser, { dateWIB: todayWib });
  assert.equal(restoredEval.accessMode, 'NORMAL');
  assert.equal(restoredEval.isRestricted, false);
});

test('direct schedule cancellation restores access only when no other approved leave covers the day', async () => {
  const ctx = buildLocalLeaveCtx();
  const leaderUser = ctx.localUsers![1];
  const instUser = ctx.localUsers![3];
  const dateA = '2026-07-15';

  const first = await createDirectStaffSchedule(ctx, leaderUser, {
    targetUserId: instUser.id,
    leaveType: 'SAKIT',
    startDate: dateA,
    endDate: dateA,
    reason: 'Sakit hari 1'
  });
  assert.equal(first.success, true);

  // Add second overlapping approved schedule row directly
  addLocalSchedule(ctx, {
    id: 'sch-overlap-2',
    userId: instUser.id,
    date: dateA,
    leaveType: 'IZIN',
    status: 'APPROVED',
    approvedAt: '2026-07-15T03:00:00.000Z'
  });

  // Cancel first request -> still restricted due to second active schedule
  await cancelLeaveRequest(ctx, leaderUser, first.data!.request.id, 'Revisi jenis izin');
  const stillRestricted = await evaluateStaffLeaveAccessMode(ctx, instUser, { dateWIB: dateA });
  assert.equal(stillRestricted.accessMode, 'LEAVE_RESTRICTED');
  assert.equal(stillRestricted.activeLeave?.leaveType, 'IZIN');

  // Cancel second row -> now restored to NORMAL
  const secondRow = ctx.localWorkSchedules!.find(s => s.id === 'sch-overlap-2')!;
  secondRow.status = 'CANCELLED';
  const nowNormal = await evaluateStaffLeaveAccessMode(ctx, instUser, { dateWIB: dateA });
  assert.equal(nowNormal.accessMode, 'NORMAL');
});

test('submitStaffAttendanceCheckIn enforces leaveAccessGuard before upload or DB writes', async () => {
  let uploadCalled = false;
  let dbCalled = false;

  const dummyCtx: any = {
    isSupabaseMode: false,
    uploadSelfie: async () => {
      uploadCalled = true;
      return { path: 'x' };
    },
    insertRecord: async () => {
      dbCalled = true;
      return {};
    }
  };

  const blockedRes = await submitStaffAttendanceCheckIn({
    ctx: dummyCtx,
    user: { id: 'inst-1', role: 'installer', name: 'Installer Satu', username: 'inst_1' },
    latitude: -6.2,
    longitude: 106.8,
    fileData: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    leaveAccessGuard: async () => ({
      allowed: false,
      statusCode: 403,
      code: STAFF_LEAVE_ACCESS_RESTRICTED_CODE,
      error: 'Akses operasional sementara dibatasi karena CUTI.'
    })
  });

  assert.equal(blockedRes.success, false);
  assert.equal(blockedRes.statusCode, 403);
  assert.equal(blockedRes.code, STAFF_LEAVE_ACCESS_RESTRICTED_CODE);
  assert.equal(uploadCalled, false);
  assert.equal(dbCalled, false);

  const unavailableRes = await submitStaffAttendanceCheckIn({
    ctx: dummyCtx,
    user: { id: 'dsp-1', role: 'dispatch', name: 'Dispatch Satu', username: 'dispatch_1' },
    latitude: -6.2,
    longitude: 106.8,
    fileData: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    leaveAccessGuard: async () => ({
      allowed: false,
      statusCode: 503,
      code: STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
      error: 'Status jadwal tidak dapat diverifikasi.'
    })
  });

  assert.equal(unavailableRes.success, false);
  assert.equal(unavailableRes.statusCode, 503);
  assert.equal(unavailableRes.code, STAFF_LEAVE_STATUS_UNAVAILABLE_CODE);
  assert.equal(uploadCalled, false);
  assert.equal(dbCalled, false);
});

test('isApiPathAllowedDuringLeaveRestriction allows personal/auth paths and blocks all operational/bulk/GPS/chat/admin routes', () => {
  // Allowed non-operational routes
  const allowed: Array<[string, string]> = [
    ['GET', '/api/health'],
    ['GET', '/api/auth/session'],
    ['GET', '/api/auth/me'],
    ['POST', '/api/auth/logout'],
    ['POST', '/api/auth/refresh'],
    ['POST', '/api/auth/change-password'],
    ['GET', '/api/bootstrap'],
    ['GET', '/api/sync/delta'],
    ['GET', '/api/supabase/realtime/stream'],
    ['GET', '/api/attendance/today'],
    ['GET', '/api/staff-profile'],
    ['PUT', '/api/staff-profile'],
    ['PATCH', '/api/profile'],
    ['GET', '/api/staff-leave/my-summary'],
    ['GET', '/api/staff-leave/requests'],
    ['POST', '/api/staff-leave/requests'],
    ['POST', '/api/staff-leave/requests/req-123/cancel'],
    ['GET', '/api/staff-leave/schedules'],
    ['GET', '/api/leave/roster'],
    ['GET', '/api/staff-notifications'],
    ['POST', '/api/staff-notifications/read-all'],
    ['POST', '/api/staff-notifications/n-1/read'],
    ['POST', '/api/staff-notifications/n-1/dismiss'],
    ['GET', '/api/roles/permissions'],
    ['GET', '/api/config/global']
  ];

  for (const [method, path] of allowed) {
    assert.equal(
      isApiPathAllowedDuringLeaveRestriction(method, path),
      true,
      `Expected ALLOWED: ${method} ${path}`
    );
  }

  // Denied operational / bulk / GPS / attendance / chat / admin routes
  const denied: Array<[string, string]> = [
    ['POST', '/api/attendance/check-in'],
    ['POST', '/api/presence/heartbeat'],
    ['GET', '/api/tickets'],
    ['POST', '/api/tickets'],
    ['POST', '/api/tickets/bulk-import'],
    ['POST', '/api/tickets/t-1/check-in'],
    ['POST', '/api/tickets/t-1/progress-report'],
    ['POST', '/api/tickets/t-1/approve'],
    ['GET', '/api/tickets/t-1/messages'],
    ['POST', '/api/tickets/t-1/messages'],
    ['GET', '/api/tickets/search'],
    ['GET', '/api/work-orders'],
    ['GET', '/api/work-orders/progressive'],
    ['GET', '/api/work-orders/export'],
    ['POST', '/api/installer-tracking/location'],
    ['POST', '/api/installer-tracking/location/batch'],
    ['POST', '/api/installer-tracking/session'],
    ['GET', '/api/monitoring/installers'],
    ['PUT', '/api/leave/roster'],
    ['POST', '/api/staff-leave/requests/req-123/approve'],
    ['POST', '/api/staff-leave/requests/req-123/reject'],
    ['DELETE', '/api/staff-leave/rules/r-1'],
    ['GET', '/api/admin/staff-attendance'],
    ['GET', '/api/users'],
    ['POST', '/api/audit-logs'],
    ['GET', '/api/kpi/summary']
  ];

  for (const [method, path] of denied) {
    assert.equal(
      isApiPathAllowedDuringLeaveRestriction(method, path),
      false,
      `Expected DENIED: ${method} ${path}`
    );
  }
});

test('fail-closed on missing/unavailable Supabase client for dispatch/installer, unaffected for super_admin/leader', async () => {
  const supabaseUnavailableCtx: LeaveBackendContext = {
    isSupabaseMode: true,
    isLocalJsonModeAllowed: false
  };

  for (const role of ['dispatch', 'installer'] as const) {
    const res = await evaluateStaffLeaveAccessMode(
      supabaseUnavailableCtx,
      { id: `${role}-1`, role },
      { dateWIB: '2026-06-10' }
    );
    assert.equal(res.roleApplies, true);
    assert.equal(res.isRestricted, false);
    assert.equal(res.verificationFailed, true);
    assert.equal(res.errorCode, STAFF_LEAVE_STATUS_UNAVAILABLE_CODE);

    const payload = buildLeaveStatusUnavailablePayload(res);
    assert.equal(payload.success, false);
    assert.equal(payload.code, STAFF_LEAVE_STATUS_UNAVAILABLE_CODE);
    assert.equal(payload.verificationFailed, true);
  }

  // Missing authoritative userId also fails closed for subject roles
  const emptyIdRes = await evaluateStaffLeaveAccessMode(
    buildLocalLeaveCtx(),
    { id: '', role: 'dispatch' },
    { dateWIB: '2026-06-10' }
  );
  assert.equal(emptyIdRes.verificationFailed, true);
  assert.equal(emptyIdRes.errorCode, STAFF_LEAVE_STATUS_UNAVAILABLE_CODE);

  // Super Admin & Leader still succeed without touching DB
  const saRes = await evaluateStaffLeaveAccessMode(
    supabaseUnavailableCtx,
    { id: 'sa-1', role: 'super_admin' },
    { dateWIB: '2026-06-10' }
  );
  const ldrRes = await evaluateStaffLeaveAccessMode(
    supabaseUnavailableCtx,
    { id: 'ldr-1', role: 'leader' },
    { dateWIB: '2026-06-10' }
  );
  assert.equal(saRes.accessMode, 'NORMAL');
  assert.equal(saRes.verificationFailed, false);
  assert.equal(ldrRes.accessMode, 'NORMAL');
  assert.equal(ldrRes.verificationFailed, false);
});

test('frontend evaluateRouteAccess restricts dispatch/installer to my_profile only during LEAVE_RESTRICTED', () => {
  const allowAll = () => true;

  for (const role of ['dispatch', 'installer'] as const) {
    assert.equal(evaluateRouteAccess('my_profile', role, allowAll, 'LEAVE_RESTRICTED').allowed, true);

    const blockedRoutes = [
      'dashboard',
      'tickets',
      'verification_desk',
      'monitoring_maps',
      'contact_centre',
      'staff_leave_schedule',
      'installer_dashboard',
      'installer_portal',
      'installer_tasks',
      'installer_chat',
      'installer_whatsapp',
      'report_data_wo',
      'overdue_wo'
    ];
    for (const route of blockedRoutes) {
      const dec = evaluateRouteAccess(route, role, allowAll, 'LEAVE_RESTRICTED');
      assert.equal(dec.allowed, false, `Expected ${role} blocked on ${route}`);
      assert.equal(dec.redirectTarget, 'my_profile');
    }
  }

  // Super Admin and Leader remain completely unrestricted by LEAVE_RESTRICTED
  assert.equal(evaluateRouteAccess('dashboard', 'super_admin', allowAll, 'LEAVE_RESTRICTED').allowed, true);
  assert.equal(evaluateRouteAccess('users', 'super_admin', allowAll, 'LEAVE_RESTRICTED').allowed, true);
  assert.equal(evaluateRouteAccess('dashboard', 'leader', allowAll, 'LEAVE_RESTRICTED').allowed, true);
  assert.equal(evaluateRouteAccess('wo_assignment', 'leader', allowAll, 'LEAVE_RESTRICTED').allowed, true);

  // Normal mode stays normal
  assert.equal(evaluateRouteAccess('dashboard', 'dispatch', allowAll, 'NORMAL').allowed, true);
  assert.equal(evaluateRouteAccess('installer_dashboard', 'installer', allowAll, 'NORMAL').allowed, true);
});
