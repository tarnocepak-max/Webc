import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCutiDeductionBreakdown,
  submitLeaveRequest,
  approveLeaveRequest,
  createDirectStaffSchedule,
  cancelLeaveRequest,
  publishAutoGenerateSchedules,
  validateSelfProfileUpdatePayload,
  getJakartaDateWib,
  type LeaveBackendContext,
  type StaffLeaveScheduleRule,
  type StaffNationalHoliday
} from './staffLeaveService.ts';

function buildLocalCtx(): LeaveBackendContext {
  return {
    isSupabaseMode: false,
    isLocalJsonModeAllowed: true,
    localUsers: [
      {
        id: 'admin-1',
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
        id: 'leader-1',
        name: 'Leader Jakarta',
        username: 'leader_jkt',
        role: 'leader',
        contractorId: 'ctr-1',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        isDeleted: false
      },
      {
        id: 'inst-1',
        name: 'Teknisi Budi',
        username: 'budi_tech',
        role: 'installer',
        contractorId: 'ctr-1',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        isDeleted: false
      },
      {
        id: 'inst-2',
        name: 'Teknisi Citra',
        username: 'citra_tech',
        role: 'installer',
        contractorId: 'ctr-2',
        contractor: 'PT Beta',
        area: 'Bandung',
        active: true,
        isDeleted: false
      }
    ],
    localQuotas: [],
    localHolidays: [],
    localLeaveRequests: [],
    localWorkSchedules: [],
    localNotifications: [],
    localScheduleRules: [
      {
        id: 'rule-rot-jkt',
        ruleName: 'Rotasi Jakarta',
        scopeType: 'contractor_area',
        roleCode: null,
        contractorId: 'ctr-1',
        contractorName: 'PT Alpha',
        area: 'Jakarta',
        weeklyOffDays: 1,
        rotationMode: 'rotating',
        fixedWeekdays: [],
        rotationCycleDays: 7,
        minActiveStaff: 1,
        maxConcurrentOff: 1,
        respectNationalHolidays: true,
        isActive: true,
        priority: 10
      },
      {
        id: 'rule-fixed-bdg',
        ruleName: 'Libur Minggu Bandung',
        scopeType: 'contractor_area',
        roleCode: null,
        contractorId: 'ctr-2',
        contractorName: 'PT Beta',
        area: 'Bandung',
        weeklyOffDays: 1,
        rotationMode: 'fixed',
        fixedWeekdays: [0], // Sunday
        rotationCycleDays: 7,
        minActiveStaff: 1,
        maxConcurrentOff: 1,
        respectNationalHolidays: true,
        isActive: true,
        priority: 10
      }
    ]
  };
}

test('calculateCutiDeductionBreakdown uses published APPROVED auto rows (no pool rotation formula), holidays, and fixed weekdays', () => {
  const rotatingRule: StaffLeaveScheduleRule = {
    id: 'r1',
    ruleName: 'Rotasi',
    scopeType: 'global',
    weeklyOffDays: 1,
    rotationMode: 'rotating',
    fixedWeekdays: [],
    rotationCycleDays: 7,
    minActiveStaff: 1,
    maxConcurrentOff: 1,
    respectNationalHolidays: true,
    isActive: true,
    priority: 100
  };
  const fixedRule: StaffLeaveScheduleRule = {
    ...rotatingRule,
    id: 'r2',
    rotationMode: 'fixed',
    fixedWeekdays: [0] // Sunday: 2026-12-20 is Sunday
  };
  const holidays: StaffNationalHoliday[] = [
    {
      id: 'h1',
      holidayDate: '2026-12-21',
      name: 'Libur Nasional Test',
      holidayType: 'national_holiday',
      isPaidLeave: true,
      deductAnnualQuota: false,
      isActive: true,
      applicableRoles: ['installer']
    },
    {
      id: 'h2',
      holidayDate: '2026-12-22',
      name: 'Hari Khusus Potong Cuti',
      holidayType: 'company_holiday',
      isPaidLeave: true,
      deductAnnualQuota: true,
      isActive: true,
      applicableRoles: []
    }
  ];

  // Rotating mode: NO pool-index deduction exclusion. Only published APPROVED 'auto' schedule excludes 2026-12-20, plus holiday 2026-12-21.
  const rotResult = calculateCutiDeductionBreakdown({
    leaveType: 'CUTI',
    startDate: '2026-12-20',
    endDate: '2026-12-23',
    user: { id: 'inst-1', role: 'installer' },
    rules: [rotatingRule],
    holidays,
    existingSchedules: [
      { scheduleDate: '2026-12-20', status: 'APPROVED', source: 'auto' },
      { scheduleDate: '2026-12-23', status: 'SUPERSEDED', source: 'auto' } // SUPERSEDED must not exclude
    ]
  });
  assert.equal(rotResult.totalCalendarDays, 4);
  assert.deepEqual(rotResult.excludedHolidayDates, ['2026-12-21']);
  assert.deepEqual(rotResult.excludedAutoScheduleDates, ['2026-12-20']);
  assert.deepEqual(rotResult.excludedWeeklyOffDates, []);
  assert.deepEqual(rotResult.deductibleDates, ['2026-12-22', '2026-12-23']);
  assert.equal(rotResult.deductibleDays, 2);

  // Without approved 'auto' schedule in rotating mode, all non-holiday days (including Sunday) deduct quota.
  const rotNoAutoResult = calculateCutiDeductionBreakdown({
    leaveType: 'CUTI',
    startDate: '2026-12-20',
    endDate: '2026-12-23',
    user: { id: 'inst-1', role: 'installer' },
    rules: [rotatingRule],
    holidays,
    existingSchedules: []
  });
  assert.deepEqual(rotNoAutoResult.excludedAutoScheduleDates, []);
  assert.deepEqual(rotNoAutoResult.deductibleDates, ['2026-12-20', '2026-12-22', '2026-12-23']);
  assert.equal(rotNoAutoResult.deductibleDays, 3);

  // Fixed mode excludes fixed_weekdays (Sunday 2026-12-20) even without auto row
  const fixedResult = calculateCutiDeductionBreakdown({
    leaveType: 'CUTI',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    user: { id: 'inst-2', role: 'installer' },
    rules: [fixedRule],
    holidays,
    existingSchedules: []
  });
  assert.deepEqual(fixedResult.excludedWeeklyOffDates, ['2026-12-20']);
  assert.deepEqual(fixedResult.excludedHolidayDates, ['2026-12-21']);
  assert.deepEqual(fixedResult.deductibleDates, ['2026-12-22']);
  assert.equal(fixedResult.deductibleDays, 1);

  // Non-CUTI always deducts 0
  const sakitResult = calculateCutiDeductionBreakdown({
    leaveType: 'SAKIT',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    user: { id: 'inst-1', role: 'installer' },
    rules: [rotatingRule],
    holidays
  });
  assert.equal(sakitResult.deductibleDays, 0);
  assert.deepEqual(sakitResult.deductibleDates, []);
});

test('Approve CUTI overlapping published auto LIBUR supersedes auto without deducting quota for that day, and Cancel restores future auto row', async () => {
  const ctx = buildLocalCtx();
  const leaderActor = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };
  const instActor = {
    id: 'inst-1',
    role: 'installer',
    name: 'Teknisi Budi',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };

  // Publish an auto LIBUR schedule for inst-1 on 2099-03-10
  const pubRes = await publishAutoGenerateSchedules(ctx, leaderActor, {
    items: [{ userId: 'inst-1', scheduleDate: '2099-03-10', leaveType: 'LIBUR' }],
    batchNote: 'Batch Test'
  });
  assert.equal(pubRes.success, true);
  assert.equal(pubRes.data?.publishedCount, 1);

  const autoSched = ctx.localWorkSchedules!.find(
    s => s.userId === 'inst-1' && s.scheduleDate === '2099-03-10' && s.source === 'auto'
  );
  assert.ok(autoSched, 'Published auto schedule should exist');
  assert.equal(autoSched.status, 'APPROVED');

  // Installer submits CUTI covering 2099-03-10 .. 2099-03-12 (3 days, 1 of which is auto LIBUR)
  const submitRes = await submitLeaveRequest(ctx, instActor, {
    leaveType: 'CUTI',
    startDate: '2099-03-10',
    endDate: '2099-03-12',
    reason: 'Cuti keluarga tahunan'
  });
  assert.equal(submitRes.success, true);
  assert.equal(submitRes.data?.quotaBreakdown.deductibleDays, 2);
  assert.deepEqual(submitRes.data?.quotaBreakdown.excludedAutoScheduleDates, ['2099-03-10']);

  const reqId = submitRes.data!.request.id;

  // Leader approves CUTI -> should NOT fail with SCHEDULE_DATE_CONFLICT, should supersede 2099-03-10 auto row, deduct only 2 days
  const approveRes = await approveLeaveRequest(ctx, leaderActor, reqId);
  assert.equal(approveRes.success, true);
  assert.equal(approveRes.data?.quotaDeductedDays, 2);
  assert.equal(autoSched.status, 'SUPERSEDED');
  assert.equal(autoSched.supersededByRequestId, reqId);
  assert.equal(autoSched.deductsQuota, false);

  const quota2099 = ctx.localQuotas!.find(q => q.userId === 'inst-1' && q.quotaYear === 2099);
  assert.equal(quota2099?.usedDays, 2);

  // Attempting to submit/create another overlapping non-auto request must conflict (409)
  const conflictDirect = await createDirectStaffSchedule(ctx, leaderActor, {
    targetUserId: 'inst-1',
    leaveType: 'IZIN',
    startDate: '2099-03-11',
    endDate: '2099-03-11',
    reason: 'Overlap test'
  });
  assert.equal(conflictDirect.success, false);
  assert.equal(conflictDirect.statusCode, 409);
  assert.equal(conflictDirect.code, 'SCHEDULE_DATE_CONFLICT');

  // Leader cancels approved CUTI -> refunds 2 days AND restores 2099-03-10 auto schedule (SUPERSEDED -> APPROVED)
  const cancelRes = await cancelLeaveRequest(ctx, leaderActor, reqId, 'Rencana cuti ditunda');
  assert.equal(cancelRes.success, true);
  assert.equal(cancelRes.data?.quotaRefundedDays, 2);
  assert.equal(cancelRes.data?.restoredAutoScheduleCount, 1);
  assert.equal(quota2099?.usedDays, 0);
  assert.equal(autoSched.status, 'APPROVED');
  assert.equal(autoSched.supersededByRequestId, null);
});

test('Cancel does NOT restore past auto schedules or dates already holding another APPROVED schedule', async () => {
  const ctx = buildLocalCtx();
  const adminActor = { id: 'admin-1', role: 'super_admin', name: 'Super Admin' };

  // Test 1: Past date auto schedule (2024-01-10 < todayWIB) superseded by direct schedule, then cancelled
  const todayWib = getJakartaDateWib();
  assert.ok('2024-01-10' < todayWib);

  const pastAutoPub = await publishAutoGenerateSchedules(ctx, adminActor, {
    items: [{ userId: 'inst-1', scheduleDate: '2024-01-10', leaveType: 'LIBUR' }]
  });
  assert.equal(pastAutoPub.success, true);

  const pastOverride = await createDirectStaffSchedule(ctx, adminActor, {
    targetUserId: 'inst-1',
    leaveType: 'SAKIT',
    startDate: '2024-01-10',
    endDate: '2024-01-10',
    reason: 'Sakit di tanggal lampau'
  });
  assert.equal(pastOverride.success, true);
  const pastAutoRow = ctx.localWorkSchedules!.find(s => s.scheduleDate === '2024-01-10' && s.source === 'auto')!;
  assert.equal(pastAutoRow.status, 'SUPERSEDED');

  const cancelPast = await cancelLeaveRequest(ctx, adminActor, pastOverride.data!.request.id, 'Koreksi data');
  assert.equal(cancelPast.success, true);
  assert.equal(cancelPast.data?.restoredAutoScheduleCount, 0);
  assert.equal(pastAutoRow.status, 'SUPERSEDED');

  // Test 2: Future auto schedule superseded, PLUS another APPROVED schedule row on same date -> cancel must NOT restore auto
  await publishAutoGenerateSchedules(ctx, adminActor, {
    items: [{ userId: 'inst-1', scheduleDate: '2099-05-01', leaveType: 'LIBUR' }]
  });
  const overrideFuture = await createDirectStaffSchedule(ctx, adminActor, {
    targetUserId: 'inst-1',
    leaveType: 'IZIN',
    startDate: '2099-05-01',
    endDate: '2099-05-01',
    reason: 'Izin keperluan pribadi'
  });
  assert.equal(overrideFuture.success, true);

  // Simulate another APPROVED row on 2099-05-01 (different requestId)
  ctx.localWorkSchedules!.push({
    id: 'sws_manual_other',
    requestId: 'slr_manual_other',
    userId: 'inst-1',
    scheduleDate: '2099-05-01',
    leaveType: 'CUTI',
    deductsQuota: true,
    status: 'APPROVED',
    source: 'admin_schedule',
    supersededByRequestId: null
  });

  const futureAutoRow = ctx.localWorkSchedules!.find(s => s.scheduleDate === '2099-05-01' && s.source === 'auto')!;
  const cancelFutureWithOther = await cancelLeaveRequest(ctx, adminActor, overrideFuture.data!.request.id, 'Batalkan izin');
  assert.equal(cancelFutureWithOther.success, true);
  assert.equal(cancelFutureWithOther.data?.restoredAutoScheduleCount, 0);
  assert.equal(futureAutoRow.status, 'SUPERSEDED');
});

test('Scope enforcement & profile self-update payload guardrails', async () => {
  const ctx = buildLocalCtx();
  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };
  const outOfScopeAttempt = await createDirectStaffSchedule(ctx, leaderJakarta, {
    targetUserId: 'inst-2',
    leaveType: 'LIBUR',
    startDate: '2099-04-01',
    endDate: '2099-04-01',
    reason: 'Di luar scope'
  });
  assert.equal(outOfScopeAttempt.success, false);
  assert.equal(outOfScopeAttempt.statusCode, 403);
  assert.equal(outOfScopeAttempt.code, 'OUT_OF_APPROVER_SCOPE');

  const forbiddenProfile = validateSelfProfileUpdatePayload({
    name: 'Budi',
    role: 'super_admin'
  });
  assert.equal(forbiddenProfile.valid, false);
  if (!forbiddenProfile.valid) {
    assert.equal(forbiddenProfile.code, 'FORBIDDEN_PROFILE_FIELDS');
  }

  const validProfile = validateSelfProfileUpdatePayload({
    name: 'Teknisi Budi Santoso',
    phone: '+62 812-3456-7890',
    email: 'Budi@Example.COM',
    username: 'budi.santoso',
    currentPassword: 'Password123!'
  });
  assert.equal(validProfile.valid, true);
  if (validProfile.valid) {
    assert.equal(validProfile.email, 'budi@example.com');
    assert.equal(validProfile.username, 'budi.santoso');
  }
});
