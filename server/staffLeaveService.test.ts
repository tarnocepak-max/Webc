import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCutiDeductionBreakdown,
  submitLeaveRequest,
  approveLeaveRequest,
  createDirectStaffSchedule,
  cancelLeaveRequest,
  previewAutoGenerateSchedules,
  publishAutoGenerateSchedules,
  publishMonthlyRosterSchedules,
  validateSelfProfileUpdatePayload,
  getJakartaDateWib,
  getRosterOffGroupForDate,
  getLeaveRosterMatrix,
  updateLeaveRoster,
  resetLeaveRoster,
  upsertScheduleRule,
  deleteScheduleRule,
  mergeUserLeaveGroupInSupabase,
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
  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };

  // Test 1: Past date auto schedule (2024-01-10 < todayWIB) superseded by direct schedule, then cancelled
  const todayWib = getJakartaDateWib();
  assert.ok('2024-01-10' < todayWib);

  const pastAutoPub = await publishAutoGenerateSchedules(ctx, leaderJakarta, {
    items: [{ userId: 'inst-1', scheduleDate: '2024-01-10', leaveType: 'LIBUR' }]
  });
  assert.equal(pastAutoPub.success, true);

  const pastOverride = await createDirectStaffSchedule(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    leaveType: 'SAKIT',
    startDate: '2024-01-10',
    endDate: '2024-01-10',
    reason: 'Sakit di tanggal lampau'
  });
  assert.equal(pastOverride.success, true);
  const pastAutoRow = ctx.localWorkSchedules!.find(s => s.scheduleDate === '2024-01-10' && s.source === 'auto')!;
  assert.equal(pastAutoRow.status, 'SUPERSEDED');

  const cancelPast = await cancelLeaveRequest(ctx, leaderJakarta, pastOverride.data!.request.id, 'Koreksi data');
  assert.equal(cancelPast.success, true);
  assert.equal(cancelPast.data?.restoredAutoScheduleCount, 0);
  assert.equal(pastAutoRow.status, 'SUPERSEDED');

  // Test 2: Future auto schedule superseded, PLUS another APPROVED schedule row on same date -> cancel must NOT restore auto
  await publishAutoGenerateSchedules(ctx, leaderJakarta, {
    items: [{ userId: 'inst-1', scheduleDate: '2099-05-01', leaveType: 'LIBUR' }]
  });
  const overrideFuture = await createDirectStaffSchedule(ctx, leaderJakarta, {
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
  const cancelFutureWithOther = await cancelLeaveRequest(ctx, leaderJakarta, overrideFuture.data!.request.id, 'Batalkan izin');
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

test('Tabel Libur 8-day cycle: exactly 1 group off per day in Dec 2026 and matches 1 Dec 2026 anchor', () => {
  // Anchor: Dec 1-2 = G3, Dec 3-4 = G4, Dec 5-6 = G1, Dec 7-8 = G2
  const expectedFirstEight: Array<[string, 1 | 2 | 3 | 4]> = [
    ['2026-12-01', 3],
    ['2026-12-02', 3],
    ['2026-12-03', 4],
    ['2026-12-04', 4],
    ['2026-12-05', 1],
    ['2026-12-06', 1],
    ['2026-12-07', 2],
    ['2026-12-08', 2]
  ];
  for (const [dt, grp] of expectedFirstEight) {
    assert.equal(getRosterOffGroupForDate(dt), grp, `Expected ${dt} to have offGroup G${grp}`);
  }

  // Every day in December 2026 maps to exactly one group in [1,2,3,4], cycling 8 days
  for (let day = 1; day <= 31; day++) {
    const dateStr = `2026-12-${String(day).padStart(2, '0')}`;
    const grp = getRosterOffGroupForDate(dateStr);
    assert.ok([1, 2, 3, 4].includes(grp));
    if (day + 8 <= 31) {
      const nextCycleDate = `2026-12-${String(day + 8).padStart(2, '0')}`;
      assert.equal(getRosterOffGroupForDate(nextCycleDate), grp);
    }
  }
});

test('Tabel Libur persistent groups do not shift when new staff are added and min_active_staff triggers daily alert', async () => {
  const ctx = buildLocalCtx();
  ctx.localScheduleRules = [
    {
      id: 'rule-jkt-min4',
      ruleName: 'Jakarta Min 4 Aktif',
      scopeType: 'contractor_area',
      roleCode: 'installer',
      contractorId: 'ctr-1',
      contractorName: 'PT Alpha',
      area: 'Jakarta',
      weeklyOffDays: 2,
      rotationMode: 'rotating',
      fixedWeekdays: [],
      rotationCycleDays: 8,
      minActiveStaff: 4,
      maxConcurrentOff: 1,
      respectNationalHolidays: true,
      isActive: true,
      priority: 5
    }
  ];
  ctx.localUsers = [
    ...ctx.localUsers!.filter(u => u.id !== 'inst-1'),
    {
      id: 'inst-g1',
      name: 'Bambang',
      username: 'bambang',
      role: 'installer',
      contractorId: 'ctr-1',
      contractor: 'PT Alpha',
      area: 'Jakarta',
      leaveGroup: 1,
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-g2',
      name: 'Candra',
      username: 'candra',
      role: 'installer',
      contractorId: 'ctr-1',
      contractor: 'PT Alpha',
      area: 'Jakarta',
      leaveGroup: 2,
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-g3',
      name: 'Dedi',
      username: 'dedi',
      role: 'installer',
      contractorId: 'ctr-1',
      contractor: 'PT Alpha',
      area: 'Jakarta',
      leaveGroup: 3,
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-g4',
      name: 'Eko',
      username: 'eko',
      role: 'installer',
      contractorId: 'ctr-1',
      contractor: 'PT Alpha',
      area: 'Jakarta',
      leaveGroup: 4,
      active: true,
      isDeleted: false
    }
  ];

  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };
  const beforeRes = await getLeaveRosterMatrix(ctx, leaderJakarta, {
    month: '2026-12',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  });
  assert.equal(beforeRes.success, true);

  // Verify exactly 1 staff off per day in Dec 2026 & active = 3 < minActiveStaff 4 => red alert
  for (let d = 0; d < 31; d++) {
    assert.equal(beforeRes.data!.dailySummary[d].offCount, 1);
    assert.equal(beforeRes.data!.dailySummary[d].activeCount, 3);
    assert.equal(beforeRes.data!.dailySummary[d].isBelowMinActive, true);
  }
  const snapshotOffDates = new Map<string, string[]>();
  for (const row of beforeRes.data!.staffRows) {
    snapshotOffDates.set(
      row.userId,
      row.cells.filter(c => c.code === 'OFF').map(c => c.date)
    );
  }

  // Add alphabetically FIRST user with no group ("Adi") -> list order shifts, existing groups MUST NOT shift
  ctx.localUsers!.push({
    id: 'inst-new',
    name: 'Adi Baru',
    username: 'adi_baru',
    role: 'installer',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta',
    leaveGroup: null,
    active: true,
    isDeleted: false
  });

  const afterAddRes = await getLeaveRosterMatrix(ctx, leaderJakarta, {
    month: '2026-12',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  });
  assert.equal(afterAddRes.success, true);
  assert.equal(afterAddRes.data!.staffRows[0].userId, 'inst-new');
  assert.equal(afterAddRes.data!.staffRows[0].leaveGroup, null);
  assert.equal(afterAddRes.data!.staffRows[0].cells.every(c => c.code === 'WORK'), true);

  for (const [uid, prevDates] of snapshotOffDates.entries()) {
    const row = afterAddRes.data!.staffRows.find(r => r.userId === uid)!;
    assert.deepEqual(
      row.cells.filter(c => c.code === 'OFF').map(c => c.date),
      prevDates
    );
  }

  // Assign group via updateLeaveRoster by Leader without shifting existing staff
  const setGrp = await updateLeaveRoster(ctx, leaderJakarta, { targetUserId: 'inst-new', leaveGroup: 2 });
  assert.equal(setGrp.success, true);
  assert.equal(setGrp.data?.leaveGroup, 2);

  const afterAssignRes = await getLeaveRosterMatrix(ctx, leaderJakarta, {
    month: '2026-12',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  });
  const newRow = afterAssignRes.data!.staffRows.find(r => r.userId === 'inst-new')!;
  assert.equal(newRow.leaveGroup, 2);
  assert.equal(newRow.cells.find(c => c.date === '2026-12-07')?.code, 'OFF');
});

test('Tabel Libur manual edit does NOT overwrite APPROVED CUTI, supports WORK/OFF/RESET overrides, and enforces leader scope', async () => {
  const ctx = buildLocalCtx();
  ctx.localUsers![2].leaveGroup = 3; // inst-1 (PT Alpha / Jakarta) -> off Dec 1-2, 9-10, 17-18...
  ctx.localUsers![3].leaveGroup = 1; // inst-2 (PT Beta / Bandung)
  const adminActor = { id: 'admin-1', role: 'super_admin', name: 'Super Admin' };
  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };
  const inst1Actor = { id: 'inst-1', role: 'installer', name: 'Teknisi Budi' };

  // Approve CUTI for inst-1 on 2026-12-15
  const cutiRes = await submitLeaveRequest(ctx, inst1Actor, {
    leaveType: 'CUTI',
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    reason: 'Keperluan keluarga'
  });
  assert.equal(cutiRes.success, true);
  const appRes = await approveLeaveRequest(ctx, leaderJakarta, cutiRes.data!.request.id);
  assert.equal(appRes.success, true);

  // Manual edit on 2026-12-15 MUST NOT overwrite CUTI
  const tryWorkOnCuti = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    date: '2026-12-15',
    status: 'WORK'
  });
  assert.equal(tryWorkOnCuti.success, false);
  assert.equal(tryWorkOnCuti.statusCode, 409);
  assert.equal(tryWorkOnCuti.code, 'PROTECTED_LEAVE_CELL');

  const tryOffOnCutiByLeader = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    date: '2026-12-15',
    status: 'OFF'
  });
  assert.equal(tryOffOnCutiByLeader.success, false);
  assert.equal(tryOffOnCutiByLeader.statusCode, 409);
  assert.equal(tryOffOnCutiByLeader.code, 'PROTECTED_LEAVE_CELL');

  // Superadmin CANNOT edit Installer cells -> 403 INSTALLER_MANAGED_BY_LEADER
  const tryOffByAdmin = await updateLeaveRoster(ctx, adminActor, {
    targetUserId: 'inst-1',
    date: '2026-12-15',
    status: 'OFF'
  });
  assert.equal(tryOffByAdmin.success, false);
  assert.equal(tryOffByAdmin.statusCode, 403);
  assert.equal(tryOffByAdmin.code, 'INSTALLER_MANAGED_BY_LEADER');

  // Leader can manually override inst-1 cycle OFF on 2026-12-01 -> WORK (green line) -> RESET back to OFF
  const overrideWork = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    date: '2026-12-01',
    status: 'WORK',
    reason: 'Masuk darurat tanggal 1 Des'
  });
  assert.equal(overrideWork.success, true);
  assert.equal(overrideWork.data?.cell?.code, 'WORK');
  assert.equal(overrideWork.data?.cell?.isManualOverride, true);

  // Leader can manually set OFF on 2026-12-03 (normally WORK for G3)
  const overrideOff = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    date: '2026-12-03',
    status: 'OFF',
    reason: 'Tukar libur ke tanggal 3 Des'
  });
  assert.equal(overrideOff.success, true);
  assert.equal(overrideOff.data?.cell?.code, 'OFF');
  assert.equal(overrideOff.data?.cell?.isManualOverride, true);

  const rosterForLeader = await getLeaveRosterMatrix(ctx, leaderJakarta, { month: '2026-12' });
  assert.equal(rosterForLeader.success, true);
  // Leader only sees PT Alpha / Jakarta installer (inst-1), never inst-2 (PT Beta / Bandung)
  assert.equal(rosterForLeader.data!.staffRows.length, 1);
  assert.equal(rosterForLeader.data!.staffRows[0].userId, 'inst-1');
  const inst1Cells = rosterForLeader.data!.staffRows[0].cells;
  assert.equal(inst1Cells.find(c => c.date === '2026-12-01')?.code, 'WORK');
  assert.equal(inst1Cells.find(c => c.date === '2026-12-01')?.isManualOverride, true);
  assert.equal(inst1Cells.find(c => c.date === '2026-12-03')?.code, 'OFF');
  assert.equal(inst1Cells.find(c => c.date === '2026-12-03')?.isManualOverride, true);
  assert.equal(inst1Cells.find(c => c.date === '2026-12-15')?.code, 'CUTI');
  assert.equal(inst1Cells.find(c => c.date === '2026-12-15')?.isProtected, true);

  // Reset 2026-12-01 back to 8-day cycle (OFF without manual override flag)
  const resetRes = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    date: '2026-12-01',
    status: 'RESET'
  });
  assert.equal(resetRes.success, true);
  assert.equal(resetRes.data?.cell?.code, 'OFF');
  assert.equal(resetRes.data?.cell?.isManualOverride, false);

  // Leader CANNOT edit out-of-scope inst-2 (PT Beta / Bandung) or non-installer (leader-1)
  const outScopeEdit = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-2',
    date: '2026-12-04',
    status: 'OFF'
  });
  assert.equal(outScopeEdit.success, false);
  assert.equal(outScopeEdit.statusCode, 403);
  assert.equal(outScopeEdit.code, 'OUT_OF_APPROVER_SCOPE');

  const nonInstallerEdit = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'leader-1',
    date: '2026-12-04',
    status: 'OFF'
  });
  assert.equal(nonInstallerEdit.success, false);
  assert.equal(nonInstallerEdit.statusCode, 403);
  assert.equal(nonInstallerEdit.code, 'TARGET_ROLE_OUT_OF_POLICY');

  // Installer sees 1-row self view only and cannot edit
  const instRoster = await getLeaveRosterMatrix(ctx, inst1Actor, { month: '2026-12' });
  assert.equal(instRoster.success, true);
  assert.equal(instRoster.data!.isSelfOnly, true);
  assert.equal(instRoster.data!.canEdit, false);
  assert.equal(instRoster.data!.staffRows.length, 1);
  assert.equal(instRoster.data!.staffRows[0].userId, 'inst-1');

  const instForbiddenEdit = await updateLeaveRoster(ctx, inst1Actor, {
    targetUserId: 'inst-1',
    date: '2026-12-04',
    status: 'OFF'
  });
  assert.equal(instForbiddenEdit.success, false);
  assert.equal(instForbiddenEdit.statusCode, 403);
  assert.equal(instForbiddenEdit.code, 'FORBIDDEN_ROLE');
});

test('mergeUserLeaveGroupInSupabase merges ONLY users.payload.leaveGroup and keeps all other payload keys intact', async () => {
  const usersTable: Record<string, any> = {
    'inst-payload-1': {
      id: 'inst-payload-1',
      payload: {
        id: 'inst-payload-1',
        username: 'budi_p',
        passwordHash: '$2a$10$hashshouldstayintact',
        sessionVersion: 7,
        fcmToken: 'fcm_tok_999',
        customPreferences: { theme: 'night', compact: true },
        leaveGroup: 1
      },
      updated_at: '2026-01-01T00:00:00Z'
    }
  };

  let lastUpdatePayload: any = null;
  const mockClient: any = {
    from(table: string) {
      assert.equal(table, 'users');
      let filterId = '';
      const chain: any = {
        select: () => chain,
        eq: (col: string, val: any) => {
          if (col === 'id') filterId = val;
          return chain;
        },
        maybeSingle: async () => ({
          data: usersTable[filterId] ? { id: usersTable[filterId].id, payload: structuredClone(usersTable[filterId].payload) } : null,
          error: null
        }),
        update: (vals: any) => {
          lastUpdatePayload = vals;
          return {
            eq: async (_col: string, idVal: string) => {
              usersTable[idVal] = {
                ...usersTable[idVal],
                payload: vals.payload,
                updated_at: vals.updated_at
              };
              return { error: null };
            }
          };
        }
      };
      return chain;
    }
  };

  const assignRes = await mergeUserLeaveGroupInSupabase(mockClient, 'inst-payload-1', 4);
  assert.equal(assignRes.success, true);
  assert.equal(assignRes.data?.leaveGroup, 4);
  assert.equal(lastUpdatePayload.payload.leaveGroup, 4);
  assert.equal(usersTable['inst-payload-1'].payload.passwordHash, '$2a$10$hashshouldstayintact');
  assert.equal(usersTable['inst-payload-1'].payload.sessionVersion, 7);
  assert.equal(usersTable['inst-payload-1'].payload.fcmToken, 'fcm_tok_999');
  assert.deepEqual(usersTable['inst-payload-1'].payload.customPreferences, { theme: 'night', compact: true });

  // Clear group -> null, all other payload keys still intact
  const clearRes = await mergeUserLeaveGroupInSupabase(mockClient, 'inst-payload-1', null);
  assert.equal(clearRes.success, true);
  assert.equal(clearRes.data?.leaveGroup, null);
  assert.equal(usersTable['inst-payload-1'].payload.leaveGroup, null);
  assert.equal(usersTable['inst-payload-1'].payload.passwordHash, '$2a$10$hashshouldstayintact');
  assert.equal(usersTable['inst-payload-1'].payload.sessionVersion, 7);
});

test('publishMonthlyRosterSchedules persists cycle OFF into staff_work_schedules (source auto) without overwriting APPROVED CUTI or SET_WORK', async () => {
  const ctx = buildLocalCtx();
  ctx.localUsers![2].leaveGroup = 3; // inst-1 (PT Alpha / Jakarta) cycle OFF Dec 1-2, 9-10, 17-18, 25-26
  const adminActor = { id: 'admin-1', role: 'super_admin', name: 'Super Admin' };
  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };
  const inst1Actor = { id: 'inst-1', role: 'installer', name: 'Teknisi Budi' };

  // Approve CUTI on Dec 1 (overlapping cycle OFF date)
  const cutiRes = await submitLeaveRequest(ctx, inst1Actor, {
    leaveType: 'CUTI',
    startDate: '2026-12-01',
    endDate: '2026-12-01',
    reason: 'Urusan keluarga tanggal 1 Des'
  });
  assert.equal(cutiRes.success, true);
  await approveLeaveRequest(ctx, leaderJakarta, cutiRes.data!.request.id);

  // Manual SET_WORK on Dec 9 (overlapping another cycle OFF date)
  await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    date: '2026-12-09',
    status: 'WORK',
    reason: 'Masuk khusus 9 Des'
  });

  // Before publish: Dec 2 has NOT been written to staff_work_schedules -> attendance/WO sees NO active leave
  const preRoster = await getLeaveRosterMatrix(ctx, leaderJakarta, { month: '2026-12' });
  assert.equal(preRoster.success, true);
  assert.equal(preRoster.data!.publicationStatus, 'NOT_PUBLISHED');
  assert.equal(preRoster.data!.staffRows[0].cells.find(c => c.date === '2026-12-02')?.isPublished, false);
  assert.equal(ctx.localWorkSchedules!.some(s => s.userId === 'inst-1' && s.scheduleDate === '2026-12-02' && s.status === 'APPROVED'), false);

  // Publish month via leaderJakarta
  const pubRes = await publishMonthlyRosterSchedules(ctx, leaderJakarta, { month: '2026-12' });
  assert.equal(pubRes.success, true);
  assert.equal(pubRes.data!.publicationStatus, 'PUBLISHED');
  assert.equal(pubRes.data!.skippedProtectedCount, 1); // Dec 1 CUTI protected
  assert.equal(pubRes.data!.skippedManualWorkCount, 1); // Dec 9 SET_WORK preserved
  assert.ok(pubRes.data!.publishedCount >= 6); // Dec 2, 10, 17, 18, 25, 26

  // Verify staff_work_schedules now has source='auto' on Dec 2, CUTI stays intact on Dec 1, and Dec 9 stays without LIBUR
  const dec2Sched = ctx.localWorkSchedules!.find(s => s.userId === 'inst-1' && s.scheduleDate === '2026-12-02' && s.status === 'APPROVED');
  assert.ok(dec2Sched);
  assert.equal(dec2Sched.source, 'auto');
  assert.equal(dec2Sched.leaveType, 'LIBUR');

  const dec1Sched = ctx.localWorkSchedules!.find(s => s.userId === 'inst-1' && s.scheduleDate === '2026-12-01' && s.status === 'APPROVED');
  assert.equal(dec1Sched?.leaveType, 'CUTI');

  const dec9Sched = ctx.localWorkSchedules!.find(s => s.userId === 'inst-1' && s.scheduleDate === '2026-12-09' && s.status === 'APPROVED');
  assert.equal(dec9Sched, undefined);

  // Superadmin CANNOT publish Installer-only Bandung team -> 403 INSTALLER_MANAGED_BY_LEADER
  const blockedAdminPub = await publishMonthlyRosterSchedules(ctx, adminActor, {
    month: '2026-12',
    contractor: 'PT Beta',
    area: 'Bandung'
  });
  assert.equal(blockedAdminPub.success, false);
  assert.equal(blockedAdminPub.statusCode, 403);
  assert.equal(blockedAdminPub.code, 'INSTALLER_MANAGED_BY_LEADER');

  // Idempotent second publish by leaderJakarta does not duplicate rows
  const pubRes2 = await publishMonthlyRosterSchedules(ctx, leaderJakarta, {
    month: '2026-12',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  });
  assert.equal(pubRes2.success, true);
  assert.equal(pubRes2.data!.publishedCount, 0);
  assert.equal(pubRes2.data!.alreadyPublishedCount, pubRes.data!.publishedCount);
});

test('Superadmin VIEW-all / MANAGE-non-Installer split vs Leader verified-scope Installer-only rules', async () => {
  const ctx = buildLocalCtx();
  ctx.localUsers!.push(
    {
      id: 'disp-1',
      name: 'Dispatch Pusat',
      username: 'disp_1',
      role: 'dispatch',
      contractorId: 'ctr-1',
      contractor: 'PT Alpha',
      area: 'Jakarta',
      active: true,
      isDeleted: false,
      leaveGroup: null
    },
    {
      id: 'leader-bad',
      name: 'Leader Tanpa Area',
      username: 'leader_no_area',
      role: 'leader',
      contractorId: 'ctr-1',
      contractor: 'PT Alpha',
      area: '',
      active: true,
      isDeleted: false
    }
  );
  const adminActor = { id: 'admin-1', role: 'super_admin', name: 'Super Admin' };
  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };
  const leaderNoArea = {
    id: 'leader-bad',
    role: 'leader',
    name: 'Leader Tanpa Area',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: ''
  };

  // 1. Superadmin sees all active staff across all roles, with Installers marked READ ONLY
  const adminRoster = await getLeaveRosterMatrix(ctx, adminActor, { month: '2026-12' });
  assert.equal(adminRoster.success, true);
  const adminRoleSet = new Set(adminRoster.data!.staffRows.map(r => r.role));
  assert.equal(adminRoleSet.has('super_admin'), true);
  assert.equal(adminRoleSet.has('leader'), true);
  assert.equal(adminRoleSet.has('dispatch'), true);
  assert.equal(adminRoleSet.has('installer'), true);
  assert.equal(adminRoster.data!.canManageNonInstallers, true);
  assert.equal(adminRoster.data!.canManageInstallers, false);

  const inst1AdminRow = adminRoster.data!.staffRows.find(r => r.userId === 'inst-1')!;
  const disp1AdminRow = adminRoster.data!.staffRows.find(r => r.userId === 'disp-1')!;
  assert.equal(inst1AdminRow.canManage, false);
  assert.equal(inst1AdminRow.readOnlyReason, 'READ ONLY — MANAGED BY LEADER');
  assert.equal(disp1AdminRow.canManage, true);
  assert.equal(disp1AdminRow.readOnlyReason, null);

  // Contractor/Area filter is purely display filter for Superadmin
  const adminFiltered = await getLeaveRosterMatrix(ctx, adminActor, {
    month: '2026-12',
    contractor: 'PT Beta',
    area: 'Bandung'
  });
  assert.equal(adminFiltered.success, true);
  assert.deepEqual(
    adminFiltered.data!.staffRows.map(r => r.userId),
    ['inst-2']
  );

  // Superadmin CAN assign group, edit roster, direct schedule, & preview auto-generate for non-Installer roles
  const dispGroup = await updateLeaveRoster(ctx, adminActor, {
    targetUserId: 'disp-1',
    leaveGroup: 2
  });
  assert.equal(dispGroup.success, true);
  assert.equal(dispGroup.data?.leaveGroup, 2);

  const dispCellEdit = await updateLeaveRoster(ctx, adminActor, {
    targetUserId: 'disp-1',
    date: '2026-12-03',
    status: 'OFF',
    reason: 'Libur dispatch'
  });
  assert.equal(dispCellEdit.success, true);

  const adminPreview = await previewAutoGenerateSchedules(ctx, adminActor, {
    startDate: '2026-12-01',
    endDate: '2026-12-07'
  });
  assert.equal(adminPreview.success, true);
  assert.ok(adminPreview.data!.totalStaffEvaluated >= 2);
  assert.equal(
    adminPreview.data!.items.some(i => i.userRole === 'installer'),
    false,
    'Superadmin default auto-preview must exclude installer staff'
  );

  // Superadmin CANNOT mutate Installer schedules, groups, auto-generate, reset, or installer rules (403 INSTALLER_MANAGED_BY_LEADER)
  const adminMutateInstCell = await updateLeaveRoster(ctx, adminActor, {
    targetUserId: 'inst-1',
    date: '2026-12-03',
    status: 'OFF'
  });
  assert.equal(adminMutateInstCell.success, false);
  assert.equal(adminMutateInstCell.statusCode, 403);
  assert.equal(adminMutateInstCell.code, 'INSTALLER_MANAGED_BY_LEADER');

  const adminMutateInstGroup = await updateLeaveRoster(ctx, adminActor, {
    targetUserId: 'inst-1',
    leaveGroup: 1
  });
  assert.equal(adminMutateInstGroup.success, false);
  assert.equal(adminMutateInstGroup.statusCode, 403);
  assert.equal(adminMutateInstGroup.code, 'INSTALLER_MANAGED_BY_LEADER');

  const adminDirectInst = await createDirectStaffSchedule(ctx, adminActor, {
    targetUserId: 'inst-1',
    leaveType: 'LIBUR',
    startDate: '2026-12-10',
    endDate: '2026-12-10',
    reason: 'Blocked for superadmin'
  });
  assert.equal(adminDirectInst.success, false);
  assert.equal(adminDirectInst.statusCode, 403);
  assert.equal(adminDirectInst.code, 'INSTALLER_MANAGED_BY_LEADER');

  const adminPreviewInstRole = await previewAutoGenerateSchedules(ctx, adminActor, {
    startDate: '2026-12-01',
    endDate: '2026-12-07',
    roleFilter: 'installer'
  });
  assert.equal(adminPreviewInstRole.success, false);
  assert.equal(adminPreviewInstRole.statusCode, 403);
  assert.equal(adminPreviewInstRole.code, 'INSTALLER_MANAGED_BY_LEADER');

  const adminPreviewInstUser = await previewAutoGenerateSchedules(ctx, adminActor, {
    startDate: '2026-12-01',
    endDate: '2026-12-07',
    userIds: ['inst-1']
  });
  assert.equal(adminPreviewInstUser.success, false);
  assert.equal(adminPreviewInstUser.statusCode, 403);
  assert.equal(adminPreviewInstUser.code, 'INSTALLER_MANAGED_BY_LEADER');

  const adminPublishInstBatch = await publishAutoGenerateSchedules(ctx, adminActor, {
    items: [
      {
        userId: 'inst-1',
        scheduleDate: '2026-12-11',
        leaveType: 'LIBUR'
      }
    ]
  });
  assert.equal(adminPublishInstBatch.success, false);
  assert.equal(adminPublishInstBatch.statusCode, 403);
  assert.equal(adminPublishInstBatch.code, 'INSTALLER_MANAGED_BY_LEADER');

  const adminCreateInstRule = await upsertScheduleRule(ctx, adminActor, {
    ruleName: 'Rule Installer Terlarang',
    scopeType: 'role',
    roleCode: 'installer',
    weeklyOffDays: 2,
    rotationMode: 'rotating'
  });
  assert.equal(adminCreateInstRule.success, false);
  assert.equal(adminCreateInstRule.statusCode, 403);
  assert.equal(adminCreateInstRule.code, 'INSTALLER_MANAGED_BY_LEADER');

  const adminCreateDispatchRule = await upsertScheduleRule(ctx, adminActor, {
    ruleName: 'Rule Dispatch Pusat',
    scopeType: 'role',
    roleCode: 'dispatch',
    weeklyOffDays: 2,
    rotationMode: 'rotating'
  });
  assert.equal(adminCreateDispatchRule.success, true);
  const delDispRule = await deleteScheduleRule(ctx, adminActor, adminCreateDispatchRule.data!.id);
  assert.equal(delDispRule.success, true);

  // Leave Request/Approval workflow by Superadmin on Installer remains preserved!
  const instLeaveReq = await submitLeaveRequest(
    ctx,
    { id: 'inst-1', role: 'installer', name: 'Teknisi Budi' },
    { leaveType: 'IZIN', startDate: '2026-12-12', endDate: '2026-12-12', reason: 'Keperluan pribadi' }
  );
  assert.equal(instLeaveReq.success, true);
  const adminApproveInstReq = await approveLeaveRequest(ctx, adminActor, instLeaveReq.data!.request.id);
  assert.equal(adminApproveInstReq.success, true);

  // 2. Leader Jakarta sees ONLY installer in PT Alpha + Jakarta (inst-1), never leader/dispatch/inst-2
  const leaderRoster = await getLeaveRosterMatrix(ctx, leaderJakarta, { month: '2026-12' });
  assert.equal(leaderRoster.success, true);
  assert.equal(leaderRoster.data!.canManageInstallers, true);
  assert.equal(leaderRoster.data!.canManageNonInstallers, false);
  assert.deepEqual(
    leaderRoster.data!.staffRows.map(r => r.userId),
    ['inst-1']
  );

  // Leader CANNOT mutate non-Installer (disp-1)
  const leaderEditDisp = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'disp-1',
    date: '2026-12-04',
    status: 'OFF'
  });
  assert.equal(leaderEditDisp.success, false);
  assert.equal(leaderEditDisp.statusCode, 403);

  // Spoofing contractor/area in Leader query cannot bypass scope
  const leaderSpoofMatrix = await getLeaveRosterMatrix(ctx, leaderJakarta, {
    month: '2026-12',
    contractor: 'PT Beta',
    area: 'Bandung'
  });
  assert.equal(leaderSpoofMatrix.success, true);
  assert.equal(leaderSpoofMatrix.data!.staffRows.length, 0);

  // Leader spoofing preview userIds / contractor / roleFilter is rejected 403
  const leaderSpoofRole = await previewAutoGenerateSchedules(ctx, leaderJakarta, {
    startDate: '2026-12-01',
    endDate: '2026-12-07',
    roleFilter: 'dispatch'
  });
  assert.equal(leaderSpoofRole.success, false);
  assert.equal(leaderSpoofRole.statusCode, 403);

  const leaderSpoofUsers = await previewAutoGenerateSchedules(ctx, leaderJakarta, {
    startDate: '2026-12-01',
    endDate: '2026-12-07',
    userIds: ['inst-2']
  });
  assert.equal(leaderSpoofUsers.success, false);
  assert.equal(leaderSpoofUsers.statusCode, 403);

  // Leader without verified area sees only self (read-only), empty team, cannot edit or reset
  const unverifiedRoster = await getLeaveRosterMatrix(ctx, leaderNoArea, { month: '2026-12' });
  assert.equal(unverifiedRoster.success, true);
  assert.equal(unverifiedRoster.data!.canEdit, false);
  assert.equal(unverifiedRoster.data!.canManageInstallers, false);
  assert.equal(unverifiedRoster.data!.isSelfOnly, true);
  assert.equal(unverifiedRoster.data!.availableTeams.length, 0);
  assert.equal(unverifiedRoster.data!.staffRows.length, 1);
  assert.equal(unverifiedRoster.data!.staffRows[0].userId, leaderNoArea.id);
  assert.equal(unverifiedRoster.data!.staffRows[0].canManage, false);

  const unverifiedEdit = await updateLeaveRoster(ctx, leaderNoArea, {
    targetUserId: 'inst-1',
    date: '2026-12-03',
    status: 'OFF'
  });
  assert.equal(unverifiedEdit.success, false);
  assert.equal(unverifiedEdit.statusCode, 403);

  const unverifiedReset = await resetLeaveRoster(ctx, leaderNoArea, {
    month: '2026-12',
    dryRun: true
  });
  assert.equal(unverifiedReset.success, false);
  assert.equal(unverifiedReset.statusCode, 403);
});

test('resetLeaveRoster safely distinguishes manual/auto schedules from protected CUTI/IZIN/SAKIT/direct LIBUR and respects role management split', async () => {
  const ctx = buildLocalCtx();
  ctx.localUsers!.push(
    {
      id: 'disp-1',
      name: 'Dispatch Pusat',
      username: 'disp_1',
      role: 'dispatch',
      contractorId: 'ctr-1',
      contractor: 'PT Alpha',
      area: 'Jakarta',
      active: true,
      isDeleted: false,
      leaveGroup: 4 // cycle OFF Dec 3-4, ...
    },
    {
      id: 'leader-bdg',
      name: 'Leader Bandung',
      username: 'leader_bdg',
      role: 'leader',
      contractorId: 'ctr-2',
      contractor: 'PT Beta',
      area: 'Bandung',
      active: true,
      isDeleted: false
    }
  );
  ctx.localUsers![2].leaveGroup = 3; // inst-1 (PT Alpha / Jakarta) cycle OFF Dec 1-2, 9-10, 17-18, 25-26
  ctx.localUsers![3].leaveGroup = 4; // inst-2 (PT Beta / Bandung) cycle OFF Dec 3-4, 11-12, 19-20, 27-28

  const adminActor = { id: 'admin-1', role: 'super_admin', name: 'Super Admin' };
  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };
  const leaderBandung = {
    id: 'leader-bdg',
    role: 'leader',
    name: 'Leader Bandung',
    contractorId: 'ctr-2',
    contractor: 'PT Beta',
    area: 'Bandung'
  };
  const inst1Actor = { id: 'inst-1', role: 'installer', name: 'Teknisi Budi' };

  // 1. Protected records for inst-1:
  const cutiReq = await submitLeaveRequest(ctx, inst1Actor, {
    leaveType: 'CUTI',
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    reason: 'Cuti keluarga dilindungi'
  });
  assert.equal(cutiReq.success, true);
  await approveLeaveRequest(ctx, leaderJakarta, cutiReq.data!.request.id);

  const izinReq = await submitLeaveRequest(ctx, inst1Actor, {
    leaveType: 'IZIN',
    startDate: '2026-12-20',
    endDate: '2026-12-20',
    reason: 'Izin dilindungi'
  });
  await approveLeaveRequest(ctx, leaderJakarta, izinReq.data!.request.id);

  const sakitReq = await submitLeaveRequest(ctx, inst1Actor, {
    leaveType: 'SAKIT',
    startDate: '2026-12-21',
    endDate: '2026-12-21',
    reason: 'Sakit dilindungi'
  });
  await approveLeaveRequest(ctx, leaderJakarta, sakitReq.data!.request.id);

  // Dec 22: Non-auto, non-manual-roster direct approved LIBUR by Leader (must stay protected!)
  const directLibur = await createDirectStaffSchedule(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    leaveType: 'LIBUR',
    startDate: '2026-12-22',
    endDate: '2026-12-22',
    reason: 'Kompensasi lembur resmi non-otomatis'
  });
  assert.equal(directLibur.success, true);

  // Attempting single-cell RESET on direct approved non-auto LIBUR MUST be blocked 409
  const directResetCell = await updateLeaveRoster(ctx, leaderJakarta, {
    targetUserId: 'inst-1',
    date: '2026-12-22',
    status: 'RESET'
  });
  assert.equal(directResetCell.success, false);
  assert.equal(directResetCell.statusCode, 409);
  assert.equal(directResetCell.code, 'PROTECTED_LEAVE_CELL');

  // 2. Publish cycle OFF + add manual overrides:
  // - leaderJakarta manages inst-1 (Jakarta Installer)
  // - leaderBandung manages inst-2 (Bandung Installer)
  // - adminActor manages disp-1 (Non-Installer)
  await publishMonthlyRosterSchedules(ctx, leaderJakarta, { month: '2026-12' });
  await updateLeaveRoster(ctx, leaderJakarta, { targetUserId: 'inst-1', date: '2026-12-01', status: 'WORK', reason: 'Manual kerja 1 Des' });
  await updateLeaveRoster(ctx, leaderJakarta, { targetUserId: 'inst-1', date: '2026-12-05', status: 'OFF', reason: 'Manual libur 5 Des' });
  await updateLeaveRoster(ctx, leaderBandung, { targetUserId: 'inst-2', date: '2026-12-06', status: 'OFF', reason: 'Manual libur inst-2' });
  await updateLeaveRoster(ctx, adminActor, { targetUserId: 'disp-1', date: '2026-12-07', status: 'OFF', reason: 'Manual libur disp-1' });

  // Superadmin CANNOT target inst-1 in resetLeaveRoster -> 403 INSTALLER_MANAGED_BY_LEADER
  const blockedAdminResetInst = await resetLeaveRoster(ctx, adminActor, {
    month: '2026-12',
    targetUserId: 'inst-1',
    dryRun: true
  });
  assert.equal(blockedAdminResetInst.success, false);
  assert.equal(blockedAdminResetInst.statusCode, 403);
  assert.equal(blockedAdminResetInst.code, 'INSTALLER_MANAGED_BY_LEADER');

  // 3. Dry-run & execute single-staff reset for inst-1 via leaderJakarta
  const drySingle = await resetLeaveRoster(ctx, leaderJakarta, {
    month: '2026-12',
    targetUserId: 'inst-1',
    dryRun: true
  });
  assert.equal(drySingle.success, true);
  assert.equal(drySingle.data!.scopeStaffCount, 1);
  assert.equal(drySingle.data!.skippedProtectedCount, 4); // CUTI, IZIN, SAKIT, direct non-auto LIBUR
  assert.ok(drySingle.data!.resetManualCount >= 2); // Dec 1 WORK, Dec 5 OFF
  assert.ok(drySingle.data!.resetAutoCount >= 5); // published auto OFFs

  const execSingle = await resetLeaveRoster(ctx, leaderJakarta, {
    month: '2026-12',
    targetUserId: 'inst-1',
    dryRun: false,
    reason: 'Reset uji 1 staf'
  });
  assert.equal(execSingle.success, true);
  assert.equal(execSingle.data!.resetCount, drySingle.data!.resettableCount);
  assert.equal(execSingle.data!.skippedProtectedCount, 4);

  // Verify inst-1 manual & auto schedules reset cleanly, protected rows untouched, inst-2 & disp-1 untouched, and no hard deletes!
  const rosterAfterSingle = await getLeaveRosterMatrix(ctx, adminActor, { month: '2026-12' });
  const inst1Row = rosterAfterSingle.data!.staffRows.find(r => r.userId === 'inst-1')!;
  const inst2Row = rosterAfterSingle.data!.staffRows.find(r => r.userId === 'inst-2')!;
  const disp1Row = rosterAfterSingle.data!.staffRows.find(r => r.userId === 'disp-1')!;
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-01')?.code, 'OFF');
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-01')?.isManualOverride, false);
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-05')?.code, 'WORK');
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-05')?.isManualOverride, false);
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-02')?.isPublished, false);
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-15')?.code, 'CUTI');
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-20')?.code, 'IZIN');
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-21')?.code, 'SAKIT');
  assert.equal(inst1Row.cells.find(c => c.date === '2026-12-22')?.code, 'OFF');
  assert.equal(inst2Row.cells.find(c => c.date === '2026-12-06')?.code, 'OFF');
  assert.equal(inst2Row.cells.find(c => c.date === '2026-12-06')?.isManualOverride, true);
  assert.equal(disp1Row.cells.find(c => c.date === '2026-12-07')?.code, 'OFF');
  assert.equal(disp1Row.cells.find(c => c.date === '2026-12-07')?.isManualOverride, true);
  assert.ok(ctx.localWorkSchedules!.some(s => s.userId === 'inst-1' && s.status === 'CANCELLED'));

  // 4. Superadmin bulk reset resets ONLY non-Installer staff (disp-1) and NEVER touches Installer inst-2!
  const execBulkAdmin = await resetLeaveRoster(ctx, adminActor, {
    month: '2026-12',
    dryRun: false
  });
  assert.equal(execBulkAdmin.success, true);
  assert.ok(execBulkAdmin.data!.resetCount >= 1);
  const rosterAfterAdminBulk = await getLeaveRosterMatrix(ctx, adminActor, { month: '2026-12' });
  const disp1AfterAdminBulk = rosterAfterAdminBulk.data!.staffRows.find(r => r.userId === 'disp-1')!;
  const inst2AfterAdminBulk = rosterAfterAdminBulk.data!.staffRows.find(r => r.userId === 'inst-2')!;
  assert.equal(disp1AfterAdminBulk.cells.find(c => c.date === '2026-12-07')?.code, 'WORK');
  assert.equal(disp1AfterAdminBulk.cells.find(c => c.date === '2026-12-07')?.isManualOverride, false);
  // inst-2 Installer manual override MUST remain intact until Leader Bandung resets it!
  assert.equal(inst2AfterAdminBulk.cells.find(c => c.date === '2026-12-06')?.code, 'OFF');
  assert.equal(inst2AfterAdminBulk.cells.find(c => c.date === '2026-12-06')?.isManualOverride, true);

  // Leader Bandung bulk resets in-scope Installer inst-2
  const execBulkLeaderBdg = await resetLeaveRoster(ctx, leaderBandung, {
    month: '2026-12',
    dryRun: false
  });
  assert.equal(execBulkLeaderBdg.success, true);
  assert.ok(execBulkLeaderBdg.data!.resetCount >= 1);
  const rosterAfterBdgBulk = await getLeaveRosterMatrix(ctx, leaderBandung, { month: '2026-12' });
  const inst2AfterBdgBulk = rosterAfterBdgBulk.data!.staffRows.find(r => r.userId === 'inst-2')!;
  assert.equal(inst2AfterBdgBulk.cells.find(c => c.date === '2026-12-06')?.code, 'WORK');
  assert.equal(inst2AfterBdgBulk.cells.find(c => c.date === '2026-12-06')?.isManualOverride, false);
});

test('Concurrency guards prevent duplicate submitLeaveRequest & double approveLeaveRequest, and previewAutoGenerateSchedules reports before/after coverage', async () => {
  const ctx = buildLocalCtx();
  const inst1 = { id: 'inst-1', role: 'installer', name: 'Teknisi Budi' };
  const leaderJakarta = {
    id: 'leader-1',
    role: 'leader',
    name: 'Leader Jakarta',
    contractorId: 'ctr-1',
    contractor: 'PT Alpha',
    area: 'Jakarta'
  };

  // 1. Concurrent duplicate submitLeaveRequest race -> strictly 1 succeeds, 1 rejected with 409 PENDING_REQUEST_OVERLAP
  const [subA, subB] = await Promise.all([
    submitLeaveRequest(ctx, inst1, {
      leaveType: 'CUTI',
      startDate: '2026-11-10',
      endDate: '2026-11-11',
      reason: 'Uji race submit pertama'
    }),
    submitLeaveRequest(ctx, inst1, {
      leaveType: 'CUTI',
      startDate: '2026-11-10',
      endDate: '2026-11-11',
      reason: 'Uji race submit kedua'
    })
  ]);
  const submitSuccesses = [subA, subB].filter(r => r.success);
  const submitConflicts = [subA, subB].filter(r => !r.success && r.statusCode === 409 && r.code === 'PENDING_REQUEST_OVERLAP');
  assert.equal(submitSuccesses.length, 1);
  assert.equal(submitConflicts.length, 1);

  const reqId = submitSuccesses[0].data!.request.id;

  // 2. Concurrent double approveLeaveRequest race -> strictly 1 approves and deducts quota once
  const [appA, appB] = await Promise.all([
    approveLeaveRequest(ctx, leaderJakarta, reqId),
    approveLeaveRequest(ctx, leaderJakarta, reqId)
  ]);
  const appSuccesses = [appA, appB].filter(r => r.success);
  const appConflicts = [appA, appB].filter(r => !r.success && r.statusCode === 409 && r.code === 'INVALID_STATUS_TRANSITION');
  assert.equal(appSuccesses.length, 1);
  assert.equal(appConflicts.length, 1);
  const qRow = ctx.localQuotas!.find(q => q.userId === 'inst-1' && q.quotaYear === 2026);
  assert.ok(qRow);
  assert.equal(qRow!.usedDays, appSuccesses[0].data!.quotaDeductedDays);

  // 3. previewAutoGenerateSchedules reports activeBeforeAssign, offBeforeAssign, and dailyCoverageSummary
  const previewRes = await previewAutoGenerateSchedules(ctx, leaderJakarta, {
    startDate: '2026-11-10',
    endDate: '2026-11-12',
    overrideRotationMode: 'rotating',
    overrideWeeklyOffDays: 1,
    overrideMaxConcurrentOff: 1,
    overrideMinActiveStaff: 0
  });
  assert.equal(previewRes.success, true);
  assert.ok(Array.isArray(previewRes.data!.dailyCoverageSummary));
  assert.equal(previewRes.data!.dailyCoverageSummary!.length, 3);
  const day10Summary = previewRes.data!.dailyCoverageSummary!.find(d => d.date === '2026-11-10');
  assert.ok(day10Summary);
  // inst-1 already has CUTI on 2026-11-10, so offBefore should be >= 1
  assert.ok(day10Summary!.offBefore >= 1);
  assert.equal(day10Summary!.activeBefore + day10Summary!.offBefore, day10Summary!.totalStaff);
  assert.equal(day10Summary!.activeAfter + day10Summary!.offAfter, day10Summary!.totalStaff);
  for (const item of previewRes.data!.items) {
    assert.equal(typeof item.activeBeforeAssign, 'number');
    assert.equal(typeof item.offBeforeAssign, 'number');
  }
});




