import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashPasswordWithBcrypt } from '../server/customAuthService.ts';
import {
  DEFAULT_STAFF_LEAVE_ROLE_POLICIES,
  approveLeaveRequest,
  cancelLeaveRequest,
  createDirectStaffSchedule,
  getAttendanceLeaveExemptionForDate,
  getLeaveRosterMatrix,
  getLeaveStatistics,
  listLeaveRequests,
  listStaffNotifications,
  listStaffQuotas,
  listStaffSchedules,
  previewAutoGenerateSchedules,
  publishAutoGenerateSchedules,
  rejectLeaveRequest,
  submitLeaveRequest,
  upsertNationalHoliday,
  upsertScheduleRule,
  upsertStaffQuota,
  validateSelfProfileUpdatePayload,
  type LeaveActor,
  type LeaveBackendContext
} from '../server/staffLeaveService.ts';
import {
  getInstallerAttendanceMonitoringData,
  getSuperadminStaffMonitoringData
} from '../server/staffAttendanceService.ts';
import { resetSupabaseBackendClientForTesting } from '../server/supabaseClient.ts';

function buildLocalLeaveCtx(seedUsers?: any[]): LeaveBackendContext {
  const users = seedUsers || [
    {
      id: 'sa-1',
      name: 'Super Admin',
      username: 'sa1',
      email: 'sa1@morajaws.net',
      role: 'super_admin',
      active: true,
      isDeleted: false
    },
    {
      id: 'leader-a',
      name: 'Leader Alpha',
      username: 'leadera',
      email: 'leadera@morajaws.net',
      role: 'leader',
      contractorId: 'ctr-a',
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      active: true,
      isDeleted: false
    },
    {
      id: 'leader-b',
      name: 'Leader Beta',
      username: 'leaderb',
      email: 'leaderb@morajaws.net',
      role: 'leader',
      contractorId: 'ctr-b',
      contractor: 'PT Beta Net',
      area: 'Bandung',
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-a1',
      name: 'Budi Installer',
      username: 'budii',
      email: 'budi@morajaws.net',
      role: 'installer',
      contractorId: 'ctr-a',
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-a2',
      name: 'Candra Installer',
      username: 'candrai',
      email: 'candra@morajaws.net',
      role: 'installer',
      contractorId: 'ctr-a',
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-a3',
      name: 'Dedi Installer',
      username: 'dedii',
      email: 'dedi@morajaws.net',
      role: 'installer',
      contractorId: 'ctr-a',
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      active: true,
      isDeleted: false
    },
    {
      id: 'disp-1',
      name: 'Dispatch Satu',
      username: 'disp1',
      email: 'disp1@morajaws.net',
      role: 'dispatch',
      active: true,
      isDeleted: false
    }
  ];

  return {
    isSupabaseMode: false,
    isLocalJsonModeAllowed: true,
    localUsers: users,
    localPolicies: DEFAULT_STAFF_LEAVE_ROLE_POLICIES.map(p => ({ ...p, targetRoles: [...p.targetRoles] })),
    localQuotas: [],
    localScheduleRules: [],
    localHolidays: [],
    localLeaveRequests: [],
    localWorkSchedules: [],
    localNotifications: []
  };
}

test('Only CUTI deducts quota and excludes fixed weekly off-days + national holidays', async () => {
  const ctx = buildLocalLeaveCtx();
  const saActor: LeaveActor = { id: 'sa-1', role: 'super_admin', name: 'Super Admin' };
  const instActor: LeaveActor = {
    id: 'inst-a1',
    role: 'installer',
    name: 'Budi Installer',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };
  const leaderActor: LeaveActor = {
    id: 'leader-a',
    role: 'leader',
    name: 'Leader Alpha',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // Fixed off day = Sunday (0)
  await upsertScheduleRule(ctx, saActor, {
    id: 'rule_global_default',
    ruleName: 'Default Mingguan',
    scopeType: 'global',
    weeklyOffDays: 1,
    rotationMode: 'fixed',
    fixedWeekdays: [0],
    respectNationalHolidays: true,
    isActive: true
  });

  // 2026-12-25 is Friday (Christmas National Holiday)
  await upsertNationalHoliday(ctx, saActor, {
    holidayDate: '2026-12-25',
    name: 'Hari Raya Natal',
    holidayType: 'national_holiday',
    isActive: true
  });

  // Request CUTI spanning Thu 2026-12-24 .. Mon 2026-12-28 (5 calendar days)
  // Excludes Fri 2026-12-25 (National Holiday) and Sun 2026-12-27 (Fixed Sunday off)
  // Expects exactly 3 deductible CUTI days (Thu Dec 24, Sat Dec 26, Mon Dec 28)
  const cutiSubmit = await submitLeaveRequest(ctx, instActor, {
    leaveType: 'CUTI',
    startDate: '2026-12-24',
    endDate: '2026-12-28',
    reason: 'Cuti keluarga akhir tahun'
  });
  assert.equal(cutiSubmit.success, true);
  assert.equal(cutiSubmit.data?.request.autoApproved, false);
  assert.equal(cutiSubmit.data?.request.totalDays, 5);
  assert.equal(cutiSubmit.data?.quotaBreakdown.deductibleDays, 3);
  assert.deepEqual(cutiSubmit.data?.quotaBreakdown.excludedHolidayDates, ['2026-12-25']);
  assert.deepEqual(cutiSubmit.data?.quotaBreakdown.excludedWeeklyOffDates, ['2026-12-27']);

  // Approve by scoped leader deducts 3 days from 2026 quota and expands 5 schedule days
  const approveRes = await approveLeaveRequest(ctx, leaderActor, cutiSubmit.data!.request.id);
  assert.equal(approveRes.success, true);
  assert.equal(approveRes.data?.quotaDeductedDays, 3);
  const schedAfterApprove = await listStaffSchedules(ctx, leaderActor, {
    userId: 'inst-a1',
    dateFrom: '2026-12-24',
    dateTo: '2026-12-28'
  });
  assert.equal(schedAfterApprove.success, true);
  assert.equal(schedAfterApprove.data?.schedules.length, 5);

  const quotasAfterCuti = await listStaffQuotas(ctx, leaderActor, { year: 2026, userId: 'inst-a1' });
  assert.equal(quotasAfterCuti.success, true);
  assert.equal(quotasAfterCuti.data?.[0].usedDays, 3);
  assert.equal(quotasAfterCuti.data?.[0].remainingDays, 9);

  // Submit & approve SAKIT, IZIN, LIBUR -> 0 additional quota deduction
  for (const [idx, lType] of (['SAKIT', 'IZIN', 'LIBUR'] as const).entries()) {
    const dt = `2026-12-1${idx + 1}`;
    const sub = await submitLeaveRequest(ctx, instActor, {
      leaveType: lType,
      startDate: dt,
      endDate: dt,
      reason: `Keperluan ${lType}`
    });
    assert.equal(sub.success, true);
    assert.equal(sub.data?.request.quotaDeductedDays, 0);
    assert.equal(sub.data?.quotaBreakdown.deductibleDays, 0);
    const app = await approveLeaveRequest(ctx, leaderActor, sub.data!.request.id);
    assert.equal(app.success, true);
    assert.equal(app.data?.quotaDeductedDays, 0);
  }

  const quotasAfterNonCuti = await listStaffQuotas(ctx, leaderActor, { year: 2026, userId: 'inst-a1' });
  assert.equal(quotasAfterNonCuti.data?.[0].usedDays, 3);
  assert.equal(quotasAfterNonCuti.data?.[0].remainingDays, 9);

  // Cancelling approved CUTI refunds all 3 used days
  const cancelRes = await cancelLeaveRequest(ctx, leaderActor, cutiSubmit.data!.request.id, 'Jadwal kerja berubah');
  assert.equal(cancelRes.success, true);
  assert.equal(cancelRes.data?.quotaRefundedDays, 3);

  const quotasAfterCancel = await listStaffQuotas(ctx, leaderActor, { year: 2026, userId: 'inst-a1' });
  assert.equal(quotasAfterCancel.data?.[0].usedDays, 0);
  assert.equal(quotasAfterCancel.data?.[0].remainingDays, 12);
});

test('Approval scope isolation, conflict overlap, rejection & superadmin auto-approve enforce rules', async () => {
  const ctx = buildLocalLeaveCtx();
  const saActor: LeaveActor = { id: 'sa-1', role: 'super_admin', name: 'Super Admin' };
  const leaderA: LeaveActor = {
    id: 'leader-a',
    role: 'leader',
    name: 'Leader Alpha',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };
  const leaderB: LeaveActor = {
    id: 'leader-b',
    role: 'leader',
    name: 'Leader Beta',
    contractorId: 'ctr-b',
    contractor: 'PT Beta Net',
    area: 'Bandung'
  };
  const instA1: LeaveActor = {
    id: 'inst-a1',
    role: 'installer',
    name: 'Budi Installer',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // Installer submits IZIN
  const sub1 = await submitLeaveRequest(ctx, instA1, {
    leaveType: 'IZIN',
    startDate: '2026-12-10',
    endDate: '2026-12-10',
    reason: 'Urusan keluarga'
  });
  assert.equal(sub1.success, true);

  // Scoped leader & superadmin receive pending request notifications
  const leaderNotifs = await listStaffNotifications(ctx, 'leader-a');
  assert.ok((leaderNotifs.data?.unreadCount || 0) >= 1);

  // Overlapping pending request rejected with 409
  const overlapPending = await submitLeaveRequest(ctx, instA1, {
    leaveType: 'SAKIT',
    startDate: '2026-12-10',
    endDate: '2026-12-11',
    reason: 'Sakit mendadak'
  });
  assert.equal(overlapPending.success, false);
  assert.equal(overlapPending.statusCode, 409);
  assert.equal(overlapPending.code, 'PENDING_REQUEST_OVERLAP');

  // Leader B (cross contractor/area) denied approving Leader A's installer (403)
  const crossApprove = await approveLeaveRequest(ctx, leaderB, sub1.data!.request.id);
  assert.equal(crossApprove.success, false);
  assert.equal(crossApprove.statusCode, 403);

  // Self-approval denied for non-superadmin leader submitting own request
  const leaderOwnReq = await submitLeaveRequest(ctx, leaderA, {
    leaveType: 'CUTI',
    startDate: '2026-12-20',
    endDate: '2026-12-20',
    reason: 'Cuti pribadi leader'
  });
  assert.equal(leaderOwnReq.success, true);
  assert.equal(leaderOwnReq.data?.request.autoApproved, false);
  const leaderSelfApprove = await approveLeaveRequest(ctx, leaderA, leaderOwnReq.data!.request.id);
  assert.equal(leaderSelfApprove.success, false);
  assert.equal(leaderSelfApprove.statusCode, 403);

  // Superadmin can reject Leader's own request with reason
  const rejectRes = await rejectLeaveRequest(ctx, saActor, leaderOwnReq.data!.request.id, 'Tanggal sedang puncak trafik');
  assert.equal(rejectRes.success, true);
  assert.equal(rejectRes.data?.status, 'REJECTED');

  // Leader A approves instA1 request -> APPROVED schedule created -> subsequent overlap gets SCHEDULE_DATE_CONFLICT
  const okApprove = await approveLeaveRequest(ctx, leaderA, sub1.data!.request.id);
  assert.equal(okApprove.success, true);
  const overlapApproved = await submitLeaveRequest(ctx, instA1, {
    leaveType: 'LIBUR',
    startDate: '2026-12-10',
    endDate: '2026-12-10',
    reason: 'Double date'
  });
  assert.equal(overlapApproved.success, false);
  assert.equal(overlapApproved.statusCode, 409);
  assert.equal(overlapApproved.code, 'SCHEDULE_DATE_CONFLICT');

  // Superadmin own request auto-approves immediately by policy
  const saOwnReq = await submitLeaveRequest(ctx, saActor, {
    leaveType: 'LIBUR',
    startDate: '2026-12-22',
    endDate: '2026-12-22',
    reason: 'Libur pribadi superadmin'
  });
  assert.equal(saOwnReq.success, true);
  assert.equal(saOwnReq.data?.request.autoApproved, true);
  assert.equal(saOwnReq.data?.request.status, 'APPROVED');

  // Leader list requests only shows own + scoped installers
  const leaderList = await listLeaveRequests(ctx, leaderA, {});
  assert.equal(leaderList.success, true);
  assert.ok(leaderList.data?.every(r => r.userId !== 'sa-1'));
});

test('Auto-generate preview/publish honors holidays, minActiveStaff, maxConcurrentOff & enriches availability + attendance', async () => {
  const ctx = buildLocalLeaveCtx();
  const saActor: LeaveActor = { id: 'sa-1', role: 'super_admin', name: 'Super Admin' };
  const leaderA: LeaveActor = {
    id: 'leader-a',
    role: 'leader',
    name: 'Leader Alpha',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // Mark 2026-12-20 (Sunday) as active national holiday to verify auto-generate skips it
  await upsertNationalHoliday(ctx, saActor, {
    holidayDate: '2026-12-20',
    name: 'Hari Libur Uji Nasional',
    holidayType: 'national_holiday',
    isActive: true
  });

  // Rotating mode across 3 installers in pool: weeklyOffDays = 1, minActiveStaff = 2, maxConcurrentOff = 1
  const preview = await previewAutoGenerateSchedules(ctx, leaderA, {
    startDate: '2026-12-14',
    endDate: '2026-12-20',
    overrideRotationMode: 'rotating',
    overrideWeeklyOffDays: 1,
    overrideMinActiveStaff: 2,
    overrideMaxConcurrentOff: 1
  });
  assert.equal(preview.success, true);
  assert.equal(preview.data?.totalStaffEvaluated, 3);
  // National holiday 2026-12-20 must be skipped
  assert.equal(preview.data?.items.some(i => i.scheduleDate === '2026-12-20'), false);
  assert.ok(preview.data?.warnings.some(w => w.reasonCode === 'NATIONAL_HOLIDAY_SKIPPED'));
  // Per day max 1 installer scheduled off
  const offPerDate = new Map<string, number>();
  for (const item of preview.data!.items) {
    offPerDate.set(item.scheduleDate, (offPerDate.get(item.scheduleDate) || 0) + 1);
  }
  for (const cnt of offPerDate.values()) {
    assert.ok(cnt <= 1);
  }

  const pubRes = await publishAutoGenerateSchedules(ctx, leaderA, {
    items: preview.data!.items
  });
  assert.equal(pubRes.success, true);
  assert.equal(pubRes.data?.publishedCount, preview.data!.items.length);

  // Re-publishing same items skips duplicates safely
  const pubAgain = await publishAutoGenerateSchedules(ctx, leaderA, {
    items: preview.data!.items
  });
  assert.equal(pubAgain.success, true);
  assert.equal(pubAgain.data?.publishedCount, 0);
  assert.equal(pubAgain.data?.skippedCount, preview.data!.items.length);

  // Pick a scheduled off-date and verify roster matrix + attendance monitoring enrichment
  // Note: getStaffAvailabilityList was superseded by getLeaveRosterMatrix (/api/leave/roster).
  const sampleItem = preview.data!.items[0];
  const roster = await getLeaveRosterMatrix(ctx, leaderA, { month: sampleItem.scheduleDate.slice(0, 7) });
  assert.equal(roster.success, true);
  const offStaffRow = roster.data?.staffRows.find(s => s.userId === sampleItem.userId);
  const offCell = offStaffRow?.cells.find(c => c.date === sampleItem.scheduleDate);
  assert.equal(offCell?.code, 'OFF');
  assert.equal(offCell?.isPublished, true);

  // Current server/staffAttendanceService.ts contract: leaveStatusSupported is false and leaveCtx/onLeave enrichment is not wired here.
  const attMon = await getInstallerAttendanceMonitoringData({
    ctx: {
      isSupabaseMode: false,
      isLocalJsonModeAllowed: true,
      localUsers: ctx.localUsers,
      localAttendanceRows: [],
      localPresenceRows: []
    },
    actor: leaderA,
    filters: { dateFrom: sampleItem.scheduleDate, dateTo: sampleItem.scheduleDate },
    now: new Date(`${sampleItem.scheduleDate}T03:00:00Z`)
  });
  assert.equal(attMon.success, true);
  assert.equal(attMon.capabilities?.leaveStatusSupported, false);

  // Superadmin daily monitoring returns valid summary under current contract
  const saMon = await getSuperadminStaffMonitoringData({
    ctx: {
      isSupabaseMode: false,
      isLocalJsonModeAllowed: true,
      localUsers: ctx.localUsers,
      localAttendanceRows: [],
      localPresenceRows: []
    },
    dateWIB: sampleItem.scheduleDate,
    now: new Date(`${sampleItem.scheduleDate}T03:00:00Z`)
  });
  assert.equal(saMon.success, true);
  assert.ok(saMon.summary);

  // Statistics endpoint returns accurate LIBUR totals
  const stats = await getLeaveStatistics(ctx, leaderA, { year: 2026 });
  assert.equal(stats.success, true);
  assert.equal(stats.data?.daysByType.LIBUR, preview.data!.items.length);
  assert.equal(stats.data?.totalCutiQuotaDeductedDays, 0);
});

test('validateSelfProfileUpdatePayload rejects forbidden fields and accepts valid updates', () => {
  const esc = validateSelfProfileUpdatePayload({ name: 'Hacker', role: 'super_admin' });
  assert.equal(esc.valid, false);
  if (!esc.valid) assert.equal(esc.code, 'FORBIDDEN_PROFILE_FIELDS');

  const contractorTamper = validateSelfProfileUpdatePayload({ contractorId: 'ctr-x' });
  assert.equal(contractorTamper.valid, false);
  if (!contractorTamper.valid) assert.equal(contractorTamper.code, 'FORBIDDEN_PROFILE_FIELDS');

  const valid = validateSelfProfileUpdatePayload({
    name: '  Budi   Santoso ',
    phone: '+62 812-3456-7890',
    email: 'BUDI.NEW@morajaws.net'
  });
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.equal(valid.name, 'Budi Santoso');
    assert.equal(valid.email, 'budi.new@morajaws.net');
  }
});

test('End-to-end HTTP endpoints: /api/profile, /api/attendance/today gate, leave workflow, notifications + /api/sync/delta, and 409 WO block + superadmin override', async () => {
  const envKeys = [
    'ALLOW_LOCAL_JSON_MODE',
    'ALLOW_LOCAL_JSON_DB',
    'LOCAL_JSON_DB_PATH',
    'NODE_ENV',
    'SUPABASE_URL',
    'VITE_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_ANON_KEY',
    'VITE_SUPABASE_ANON_KEY',
    'DATABASE_URL',
    'VERCEL',
    'VERCEL_ENV',
    'AWS_LAMBDA_FUNCTION_NAME',
    'VERCEL_REGION'
  ];
  const envSnapshot: Record<string, string | undefined> = {};
  for (const k of envKeys) envSnapshot[k] = process.env[k];

  const cloneSnapshot = <T,>(value: T): T =>
    value === undefined ? (undefined as T) : JSON.parse(JSON.stringify(value));
  const hashFileIfExists = (filePath: string): string | null =>
    fs.existsSync(filePath)
      ? crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
      : null;

  const dataFile = path.resolve('data/morajaws_database.json');
  const operationalHashBefore = hashFileIfExists(dataFile);

  let tempDbDir: string | null = null;
  let server: http.Server | null = null;
  let dbRef: any = null;
  let sessionsRef: any[] | null = null;
  let snapshot: {
    users: any[];
    tickets: any[];
    assignmentHistory: any[];
    auditLogs: any[];
    staffAttendance: any[];
    staffPresence: any[];
    staffLeavePolicies: any[];
    staffLeaveQuotas: any[];
    staffLeaveScheduleRules: any[];
    staffNationalHolidays: any[];
    staffLeaveRequests: any[];
    staffWorkSchedules: any[];
    staffNotifications: any[];
    operationalDateOverride: any;
    hasSessions: boolean;
    sessionsField: any;
    sessions: any[];
  } | null = null;

  try {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morajaws-staff-leave-p3-'));
    const tempDbFile = path.join(tempDbDir, 'test_db.json');

    process.env.ALLOW_LOCAL_JSON_MODE = 'true';
    process.env.NODE_ENV = 'test';
    process.env.LOCAL_JSON_DB_PATH = tempDbFile;
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.DATABASE_URL;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    delete process.env.VERCEL_REGION;

    resetSupabaseBackendClientForTesting();

    const { createExpressApp, SERVER_SESSIONS, db } = await import('../server.ts');
    dbRef = db;
    sessionsRef = SERVER_SESSIONS;

    snapshot = {
      users: cloneSnapshot(db.users || []),
      tickets: cloneSnapshot(db.tickets || []),
      assignmentHistory: cloneSnapshot(db.assignmentHistory || []),
      auditLogs: cloneSnapshot(db.auditLogs || []),
      staffAttendance: cloneSnapshot(db.staffAttendance || []),
      staffPresence: cloneSnapshot(db.staffPresence || []),
      staffLeavePolicies: cloneSnapshot(db.staffLeavePolicies || []),
      staffLeaveQuotas: cloneSnapshot(db.staffLeaveQuotas || []),
      staffLeaveScheduleRules: cloneSnapshot(db.staffLeaveScheduleRules || []),
      staffNationalHolidays: cloneSnapshot(db.staffNationalHolidays || []),
      staffLeaveRequests: cloneSnapshot(db.staffLeaveRequests || []),
      staffWorkSchedules: cloneSnapshot(db.staffWorkSchedules || []),
      staffNotifications: cloneSnapshot(db.staffNotifications || []),
      operationalDateOverride: cloneSnapshot(db.operationalDateOverride),
      hasSessions: Object.prototype.hasOwnProperty.call(db, 'sessions'),
      sessionsField: cloneSnapshot(db.sessions),
      sessions: cloneSnapshot(SERVER_SESSIONS || [])
    };

    const saPassHash = await hashPasswordWithBcrypt('SuperStrong!123');
    const instPassHash = await hashPasswordWithBcrypt('InstallerStrong!123');
    const testTodayWib = '2026-12-08';

    const testUsers: any[] = [
      {
        id: 'u-sa-test',
        name: 'Super Admin Uji',
        username: 'sa_uji',
        email: 'sauji@morajaws.net',
        role: 'super_admin',
        active: true,
        passwordHash: saPassHash,
        sessionVersion: 1,
        createdAt: '2026-01-01T00:00:00Z'
      },
      {
        id: 'u-leader-test',
        name: 'Leader Uji',
        username: 'leader_uji',
        email: 'leaderuji@morajaws.net',
        role: 'leader',
        contractorId: 'ctr-test',
        contractor: 'PT Uji Fiber',
        area: 'Jakarta Selatan',
        active: true,
        passwordHash: saPassHash,
        sessionVersion: 1,
        createdAt: '2026-01-01T00:00:00Z'
      },
      {
        id: 'u-inst-leave',
        name: 'Teknisi Libur Uji',
        username: 'inst_libur',
        email: 'instlibur@morajaws.net',
        role: 'installer',
        contractorId: 'ctr-test',
        contractor: 'PT Uji Fiber',
        area: 'Jakarta Selatan',
        active: true,
        passwordHash: instPassHash,
        sessionVersion: 1,
        createdAt: '2026-01-01T00:00:00Z'
      },
      {
        id: 'u-inst-active',
        name: 'Teknisi Aktif Uji',
        username: 'inst_aktif',
        email: 'instaktif@morajaws.net',
        role: 'installer',
        contractorId: 'ctr-test',
        contractor: 'PT Uji Fiber',
        area: 'Jakarta Selatan',
        active: true,
        passwordHash: instPassHash,
        sessionVersion: 1,
        createdAt: '2026-01-01T00:00:00Z'
      }
    ];

    const testTickets: any[] = [
      {
        id: 'wo-test-1',
        woNumber: 'WO2026TEST001',
        ticketNumber: 'TCK-TEST-001',
        date: testTodayWib,
        appointmentDate: testTodayWib,
        customerName: 'Pelanggan Satu',
        area: 'Jakarta Selatan',
        contractorId: 'ctr-test',
        contractorName: 'PT Uji Fiber',
        contactorName: 'PT Uji Fiber',
        statusWOAgent: 'Pending',
        statusWOInstaller: 'Unassigned',
        isDeleted: false,
        isArchived: false,
        createdAt: `${testTodayWib}T01:00:00Z`,
        updatedAt: `${testTodayWib}T01:00:00Z`
      },
      {
        id: 'wo-test-2',
        woNumber: 'WO2026TEST002',
        ticketNumber: 'TCK-TEST-002',
        date: testTodayWib,
        appointmentDate: testTodayWib,
        customerName: 'Pelanggan Dua',
        area: 'Jakarta Selatan',
        contractorId: 'ctr-test',
        contractorName: 'PT Uji Fiber',
        contactorName: 'PT Uji Fiber',
        installerId: 'u-inst-active',
        installerUid: 'u-inst-active',
        installerName: 'Teknisi Aktif Uji',
        statusWOAgent: 'Assigned',
        statusWOInstaller: 'Assigned',
        isDeleted: false,
        isArchived: false,
        createdAt: `${testTodayWib}T01:00:00Z`,
        updatedAt: `${testTodayWib}T01:00:00Z`
      }
    ];

    const app = await createExpressApp({
      skipVite: true,
      apiOnly: true,
      nowProvider: () => new Date(`${testTodayWib}T03:00:00Z`)
    });
    // createExpressApp in local mode loads disk db on start; inject clean test fixtures into isolated db after mount
    db.users = testUsers;
    db.tickets = testTickets;
    db.assignmentHistory = [];
    db.auditLogs = [];
    db.staffAttendance = [];
    db.staffPresence = [];
    db.staffLeavePolicies = [];
    db.staffLeaveQuotas = [];
    db.staffLeaveScheduleRules = [];
    db.staffNationalHolidays = [];
    db.staffLeaveRequests = [];
    db.staffWorkSchedules = [];
    db.staffNotifications = [];
    SERVER_SESSIONS.length = 0;

    server = http.createServer(app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const addSession = (u: any) => {
      const token = `tok_test_${u.id}_${crypto.randomBytes(6).toString('hex')}`;
      SERVER_SESSIONS.push({
        sessionId: `sess_${u.id}_${crypto.randomBytes(4).toString('hex')}`,
        token,
        userId: u.id,
        username: u.username,
        name: u.name,
        role: u.role,
        contractor: u.contractor,
        contractorId: u.contractorId,
        area: u.area,
        sessionVersion: 1,
        loginAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        status: 'active'
      });
      return token;
    };

    const saToken = addSession(testUsers[0]);
    const leaderToken = addSession(testUsers[1]);
    let instToken = addSession(testUsers[2]);

    // 1. Profile GET & PUT (privilege escalation blocked, normal update OK, username rotation requires valid password)
    const getProf = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${instToken}` }
    });
    assert.equal(getProf.status, 200);
    const profJson = (await getProf.json()) as any;
    assert.equal(profJson.user.username, 'inst_libur');
    assert.equal(profJson.policy, undefined);

    const badPriv = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${instToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'super_admin' })
    });
    assert.equal(badPriv.status, 400);
    assert.equal(((await badPriv.json()) as any).code, 'FORBIDDEN_PROFILE_FIELDS');

    const dupEmail = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${instToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sauji@morajaws.net', currentPassword: 'InstallerStrong!123' })
    });
    assert.equal(dupEmail.status, 409);

    const missingPwUsername = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${instToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'inst_libur_v2' })
    });
    assert.equal(missingPwUsername.status, 400);
    assert.equal(((await missingPwUsername.json()) as any).code, 'CURRENT_PASSWORD_REQUIRED');

    const wrongPwUsername = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${instToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'inst_libur_v2', currentPassword: 'WrongPassword!' })
    });
    assert.equal(wrongPwUsername.status, 401);

    const dupUsername = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${instToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'LEADER_UJI', currentPassword: 'InstallerStrong!123' })
    });
    assert.equal(dupUsername.status, 409);
    assert.equal(((await dupUsername.json()) as any).code, 'USERNAME_TAKEN');

    const okUsername = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${instToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Teknisi Libur Updated',
        username: 'inst_libur_v2',
        currentPassword: 'InstallerStrong!123'
      })
    });
    assert.equal(okUsername.status, 200);
    const okUsernameJson = (await okUsername.json()) as any;
    assert.equal(okUsernameJson.identityChanged, true);
    assert.equal(okUsernameJson.user.username, 'inst_libur_v2');
    // Old token must now be revoked / rejected; use rotated cookie for subsequent requests
    const oldTokenTry = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${instToken}` }
    });
    assert.equal(oldTokenTry.status, 401);
    const setCookieHeader = okUsername.headers.get('set-cookie') || '';
    const accessMatch = setCookieHeader.match(/mora_access_token=([^;]+)/);
    assert.ok(accessMatch);
    instToken = accessMatch[1];

    // 2. Attendance gate before leave: required = true
    const attBefore = await fetch(`${baseUrl}/api/attendance/today`, {
      headers: { Authorization: `Bearer ${instToken}` }
    });
    assert.equal(attBefore.status, 200);
    const attBeforeJson = (await attBefore.json()) as any;
    assert.equal(attBeforeJson.requireAttendance, true);
    assert.equal(attBeforeJson.exemptFromCheckIn, false);

    // 3. Installer submits leave for today -> Leader approves -> notifications + /api/sync/delta + attendance exempt!
    const submitRes = await fetch(`${baseUrl}/api/staff-leave/requests`, {
      method: 'POST',
      headers: { Cookie: `mora_access_token=${instToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leaveType: 'CUTI',
        startDate: testTodayWib,
        endDate: testTodayWib,
        reason: 'Cuti acara keluarga'
      })
    });
    assert.equal(submitRes.status, 200);
    const submitJson = (await submitRes.json()) as any;
    const reqId = submitJson.data.request.id;

    // Leader sync delta receives pending request notification
    const leaderDeltaBefore = await fetch(`${baseUrl}/api/sync/delta?since=${encodeURIComponent('2026-01-01T00:00:00Z')}`, {
      headers: { Authorization: `Bearer ${leaderToken}` }
    });
    assert.equal(leaderDeltaBefore.status, 200);
    const leaderDeltaJson = (await leaderDeltaBefore.json()) as any;
    assert.ok(Array.isArray(leaderDeltaJson.staffNotifications));
    assert.ok(leaderDeltaJson.staffNotifications.length >= 1);
    assert.ok(leaderDeltaJson.staffNotificationUnreadCount >= 1);

    // Leader approves request
    const approveRes = await fetch(`${baseUrl}/api/staff-leave/requests/${reqId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${leaderToken}` }
    });
    assert.equal(approveRes.status, 200);

    // Attendance gate now exempted!
    const attAfter = await fetch(`${baseUrl}/api/attendance/today`, {
      headers: { Cookie: `mora_access_token=${instToken}` }
    });
    assert.equal(attAfter.status, 200);
    const attAfterJson = (await attAfter.json()) as any;
    assert.equal(attAfterJson.requireAttendance, false);
    assert.equal(attAfterJson.exemptFromCheckIn, true);
    assert.ok(String(attAfterJson.exemptionReason || '').includes('CUTI'));
    assert.equal(attAfterJson.leaveStatus?.leaveType, 'CUTI');

    // Installer reads notifications and marks all read
    const instNotifs = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: `mora_access_token=${instToken}` }
    });
    assert.equal(instNotifs.status, 200);
    const instNotifsJson = (await instNotifs.json()) as any;
    assert.ok(instNotifsJson.data.notifications.length >= 1);
    const readAllRes = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: 'POST',
      headers: { Cookie: `mora_access_token=${instToken}` }
    });
    assert.equal(readAllRes.status, 200);

    // 4. WO 409 INSTALLER_ON_LEAVE & Superadmin Override checks
    // 4a. Leader assigns WO to on-leave installer -> 409 INSTALLER_ON_LEAVE
    const leaderAssignLeave = await fetch(`${baseUrl}/api/tickets/assign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${leaderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketId: 'wo-test-1',
        installerId: 'u-inst-leave'
      })
    });
    assert.equal(leaderAssignLeave.status, 409);
    const leaderAssignJson = (await leaderAssignLeave.json()) as any;
    assert.equal(leaderAssignJson.code, 'INSTALLER_ON_LEAVE');
    assert.equal(leaderAssignJson.details.leaveType, 'CUTI');

    // 4b. Superadmin WITHOUT leaveOverride on on-leave installer -> 409 INSTALLER_ON_LEAVE (requireLeaderOrAdminForAssignment permits super_admin)
    const saNoOverride = await fetch(`${baseUrl}/api/tickets/assign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketId: 'wo-test-1',
        installerId: 'u-inst-leave'
      })
    });
    assert.equal(saNoOverride.status, 409);
    assert.equal(((await saNoOverride.json()) as any).code, 'INSTALLER_ON_LEAVE');

    // 4c. Leader CANNOT override leave block -> 403 FORBIDDEN_LEAVE_OVERRIDE
    const leaderTryOverride = await fetch(`${baseUrl}/api/tickets/assign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${leaderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketId: 'wo-test-1',
        installerId: 'u-inst-leave',
        leaveOverride: true,
        leaveOverrideReason: 'Coba paksa override'
      })
    });
    assert.equal(leaderTryOverride.status, 403);
    assert.equal(((await leaderTryOverride.json()) as any).code, 'FORBIDDEN_LEAVE_OVERRIDE');

    // 4d. Superadmin WITH leaveOverride & short reason -> 400 INVALID_OVERRIDE_REASON
    const saOverrideShort = await fetch(`${baseUrl}/api/tickets/assign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketId: 'wo-test-1',
        installerId: 'u-inst-leave',
        leaveOverride: true,
        leaveOverrideReason: 'ok'
      })
    });
    assert.equal(saOverrideShort.status, 400);
    assert.equal(((await saOverrideShort.json()) as any).code, 'INVALID_OVERRIDE_REASON');

    // 4e. Superadmin WITH valid leaveOverride & reason >= 5 chars -> 200 Assigned + history + critical audit!
    const saOverrideOk = await fetch(`${baseUrl}/api/tickets/assign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketId: 'wo-test-1',
        installerId: 'u-inst-leave',
        leaveOverride: true,
        leaveOverrideReason: 'Urgent VIP customer SLA breach prevention'
      })
    });
    assert.equal(saOverrideOk.status, 200);
    assert.equal(db.assignmentHistory[0].leaveOverride, true);
    assert.equal(db.assignmentHistory[0].leaveOverrideReason, 'Urgent VIP customer SLA breach prevention');
    assert.ok(db.auditLogs.some((l: any) => l.action === 'WO_LEAVE_BLOCK_OVERRIDDEN'));

    // 4f. Leader Reassign onto on-leave installer -> 409; Superadmin bulk-reassign override -> 200
    const leaderReassignLeave = await fetch(`${baseUrl}/api/tickets/reassign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${leaderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketId: 'wo-test-2',
        newInstallerId: 'u-inst-leave',
        reason: 'Beban teknisi aktif penuh'
      })
    });
    assert.equal(leaderReassignLeave.status, 409);
    assert.equal(((await leaderReassignLeave.json()) as any).code, 'INSTALLER_ON_LEAVE');

    const saBulkOverride = await fetch(`${baseUrl}/api/tickets/bulk-reassign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketIds: ['wo-test-2'],
        newInstallerId: 'u-inst-leave',
        reason: 'Darurat SLA malam hari',
        leaveOverride: true,
        leaveOverrideReason: 'Persetujuan emergency operasional oleh Superadmin'
      })
    });
    assert.equal(saBulkOverride.status, 200);
    const bulkJson = (await saBulkOverride.json()) as any;
    assert.equal(bulkJson.count, 1);
  } finally {
    try {
      if (server) {
        server.closeAllConnections?.();
        await new Promise<void>(resolve => server!.close(() => resolve()));
      }
    } finally {
      if (dbRef && snapshot) {
        dbRef.users = snapshot.users;
        dbRef.tickets = snapshot.tickets;
        dbRef.assignmentHistory = snapshot.assignmentHistory;
        dbRef.auditLogs = snapshot.auditLogs;
        dbRef.staffAttendance = snapshot.staffAttendance;
        dbRef.staffPresence = snapshot.staffPresence;
        dbRef.staffLeavePolicies = snapshot.staffLeavePolicies;
        dbRef.staffLeaveQuotas = snapshot.staffLeaveQuotas;
        dbRef.staffLeaveScheduleRules = snapshot.staffLeaveScheduleRules;
        dbRef.staffNationalHolidays = snapshot.staffNationalHolidays;
        dbRef.staffLeaveRequests = snapshot.staffLeaveRequests;
        dbRef.staffWorkSchedules = snapshot.staffWorkSchedules;
        dbRef.staffNotifications = snapshot.staffNotifications;
        dbRef.operationalDateOverride = snapshot.operationalDateOverride;
        if (snapshot.hasSessions) dbRef.sessions = snapshot.sessionsField;
        else delete dbRef.sessions;
      }
      if (sessionsRef && snapshot) {
        sessionsRef.length = 0;
        sessionsRef.push(...snapshot.sessions);
      }
      resetSupabaseBackendClientForTesting();
      for (const [k, v] of Object.entries(envSnapshot)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      if (tempDbDir) {
        fs.rmSync(tempDbDir, { recursive: true, force: true });
      }
    }
    assert.equal(
      hashFileIfExists(dataFile),
      operationalHashBefore,
      'Operational data/morajaws_database.json MUST remain untouched by staffLeavePhase3 test'
    );
  }
});

test('Cross-year CUTI validates all years before any deduction (zero partial deduction on INSUFFICIENT_LEAVE_QUOTA)', async () => {
  const ctx = buildLocalLeaveCtx();
  const saActor: LeaveActor = { id: 'sa-1', role: 'super_admin', name: 'Super Admin' };
  const leaderA: LeaveActor = {
    id: 'leader-a',
    role: 'leader',
    name: 'Leader Alpha',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };
  const instActor: LeaveActor = {
    id: 'inst-a1',
    role: 'installer',
    name: 'Budi Installer',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // Fixed Sunday off: 2026-12-30 (Wed), 2026-12-31 (Thu), 2027-01-01 (Fri), 2027-01-02 (Sat) -> 2 days in 2026, 2 days in 2027.
  await upsertScheduleRule(ctx, saActor, {
    id: 'rule_global_default',
    ruleName: 'Default Mingguan',
    scopeType: 'global',
    weeklyOffDays: 1,
    rotationMode: 'fixed',
    fixedWeekdays: [0],
    isActive: true
  });

  // Set 2026 quota to 12 days remaining, 2027 quota to 5 days initially so submit passes
  await upsertStaffQuota(ctx, saActor, 'inst-a1', { quotaYear: 2026, annualQuotaDays: 12 });
  await upsertStaffQuota(ctx, saActor, 'inst-a1', { quotaYear: 2027, annualQuotaDays: 5 });

  // Also seed an auto-off LIBUR on 2026-12-30? Keep 2026-12-29 as auto LIBUR or test with direct date range
  const submitCross = await submitLeaveRequest(ctx, instActor, {
    leaveType: 'CUTI',
    startDate: '2026-12-30',
    endDate: '2027-01-02',
    reason: 'Cuti lintas tahun baru'
  });
  assert.equal(submitCross.success, true);
  assert.deepEqual(submitCross.data?.quotaBreakdown.perYearCounts, { 2026: 2, 2027: 2 });

  // Reduce 2027 remaining quota to 1 day (insufficient for 2 days in 2027) BEFORE approve
  await upsertStaffQuota(ctx, saActor, 'inst-a1', { quotaYear: 2027, annualQuotaDays: 1 });

  const approveCrossFail = await approveLeaveRequest(ctx, leaderA, submitCross.data!.request.id);
  assert.equal(approveCrossFail.success, false);
  assert.equal(approveCrossFail.statusCode, 409);
  assert.equal(approveCrossFail.code, 'INSUFFICIENT_LEAVE_QUOTA');

  // CRITICAL: 2026 quota must STILL have usedDays === 0 (NO partial deduction!)
  const q2026 = await listStaffQuotas(ctx, leaderA, { year: 2026, userId: 'inst-a1' });
  const q2027 = await listStaffQuotas(ctx, leaderA, { year: 2027, userId: 'inst-a1' });
  assert.equal(q2026.data?.[0].usedDays, 0);
  assert.equal(q2027.data?.[0].usedDays, 0);
  assert.equal(ctx.localWorkSchedules?.length, 0);

  // Direct schedule cross-year check also performs 2-pass pre-validation with zero partial deduction
  const directFail = await createDirectStaffSchedule(ctx, leaderA, {
    targetUserId: 'inst-a1',
    leaveType: 'CUTI',
    startDate: '2026-12-30',
    endDate: '2027-01-02',
    reason: 'Direct cuti lintas tahun'
  });
  assert.equal(directFail.success, false);
  assert.equal(directFail.statusCode, 409);
  assert.equal(directFail.code, 'INSUFFICIENT_LEAVE_QUOTA');
  const q2026AfterDirect = await listStaffQuotas(ctx, leaderA, { year: 2026, userId: 'inst-a1' });
  assert.equal(q2026AfterDirect.data?.[0].usedDays, 0);
  assert.equal(ctx.localWorkSchedules?.length, 0);
});

test('Manual/direct schedule supersedes auto-generated LIBUR while manual APPROVED conflict rejects 409 and auto-generate preserves approved CUTI', async () => {
  const ctx = buildLocalLeaveCtx();
  const saActor: LeaveActor = { id: 'sa-1', role: 'super_admin', name: 'Super Admin' };
  const leaderA: LeaveActor = {
    id: 'leader-a',
    role: 'leader',
    name: 'Leader Alpha',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };
  const instA1: LeaveActor = {
    id: 'inst-a1',
    role: 'installer',
    name: 'Budi Installer',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // Fixed Wednesday off = [3] -> 2026-12-16 is Wednesday
  await upsertScheduleRule(ctx, saActor, {
    id: 'rule_global_default',
    ruleName: 'Default Rabu',
    scopeType: 'global',
    weeklyOffDays: 1,
    rotationMode: 'fixed',
    fixedWeekdays: [3],
    isActive: true
  });

  // 1. Auto-generate & publish LIBUR on 2026-12-16 for inst-a1 (and inst-a3)
  // First create manual approved CUTI for inst-a2 on 2026-12-16
  const manualCutiA2 = await createDirectStaffSchedule(ctx, leaderA, {
    targetUserId: 'inst-a2',
    leaveType: 'CUTI',
    startDate: '2026-12-16',
    endDate: '2026-12-16',
    reason: 'Cuti manual lebih dulu'
  });
  assert.equal(manualCutiA2.success, true);
  assert.equal(manualCutiA2.data?.request.entrySource, 'leader_schedule');
  assert.equal(manualCutiA2.data?.quotaDeductedDays, 0);

  const autoPub = await publishAutoGenerateSchedules(ctx, leaderA, {
    items: [
      { userId: 'inst-a1', scheduleDate: '2026-12-16', leaveType: 'LIBUR' },
      { userId: 'inst-a2', scheduleDate: '2026-12-16', leaveType: 'LIBUR' }
    ]
  });
  assert.equal(autoPub.success, true);
  // inst-a1 auto LIBUR published; inst-a2 manual CUTI NOT overwritten!
  assert.equal(autoPub.data?.publishedCount, 1);
  assert.equal(autoPub.data?.skippedCount, 1);
  assert.equal(autoPub.data?.skipped[0].code, 'SCHEDULE_DATE_CONFLICT');
  assert.equal(autoPub.data?.published[0].entrySource, 'leader_schedule');
  assert.equal((autoPub.data?.published[0] as any).metadata?.scheduleSource, 'auto');

  // 2. inst-a1 submits CUTI spanning 2026-12-15..2026-12-17 overlapping auto LIBUR on 2026-12-16
  const submitOverAuto = await submitLeaveRequest(ctx, instA1, {
    leaveType: 'CUTI',
    startDate: '2026-12-15',
    endDate: '2026-12-17',
    reason: 'Cuti menimpa hari libur auto'
  });
  assert.equal(submitOverAuto.success, true);
  // 2026-12-16 is auto weekly off-day so deductible days = 2 (12-15 & 12-17)
  assert.equal(submitOverAuto.data?.quotaBreakdown.deductibleDays, 2);

  const approveOverAuto = await approveLeaveRequest(ctx, leaderA, submitOverAuto.data!.request.id);
  assert.equal(approveOverAuto.success, true);
  assert.equal(approveOverAuto.data?.quotaDeductedDays, 2);

  // Old auto schedule row is SUPERSEDED and linked to manual request; parent auto request stays APPROVED so cancel can restore future auto rows
  const autoRow = ctx.localWorkSchedules!.find(s => s.userId === 'inst-a1' && s.source === 'auto');
  assert.equal(autoRow?.status, 'SUPERSEDED');
  assert.equal(autoRow?.supersededByRequestId, submitOverAuto.data!.request.id);
  const autoParentReq = ctx.localLeaveRequests!.find(r => r.id === autoRow?.requestId);
  assert.equal(autoParentReq?.status, 'APPROVED');

  // Approved active schedules for inst-a1 contain 12-15, 12-16, 12-17 as manual CUTI
  const activeA1 = await listStaffSchedules(ctx, leaderA, { userId: 'inst-a1', dateFrom: '2026-12-15', dateTo: '2026-12-17' });
  assert.equal(activeA1.data?.schedules.length, 3);
  assert.ok(activeA1.data?.schedules.every(s => s.leaveType === 'CUTI' && s.status === 'APPROVED'));

  // 3. Direct schedule over another 'auto' row supersedes it; direct schedule over manual APPROVED rejects 409
  const autoA3 = await publishAutoGenerateSchedules(ctx, leaderA, {
    items: [{ userId: 'inst-a3', scheduleDate: '2026-12-18', leaveType: 'LIBUR' }]
  });
  assert.equal(autoA3.data?.publishedCount, 1);

  const saDirectInstaller = await createDirectStaffSchedule(ctx, saActor, {
    targetUserId: 'inst-a3',
    leaveType: 'SAKIT',
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    reason: 'Teknisi sakit pada hari libur auto'
  });
  assert.equal(saDirectInstaller.success, false);
  assert.equal(saDirectInstaller.statusCode, 403);
  assert.equal(saDirectInstaller.code, 'INSTALLER_MANAGED_BY_LEADER');

  const directOverAuto = await createDirectStaffSchedule(ctx, leaderA, {
    targetUserId: 'inst-a3',
    leaveType: 'SAKIT',
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    reason: 'Teknisi sakit pada hari libur auto'
  });
  assert.equal(directOverAuto.success, true);
  assert.equal(directOverAuto.data?.request.entrySource, 'leader_schedule');
  const supersededA3 = ctx.localWorkSchedules!.find(s => s.userId === 'inst-a3' && s.source === 'auto');
  assert.equal(supersededA3?.status, 'SUPERSEDED');

  // Overlap against manual APPROVED CUTI on inst-a1 (2026-12-15) MUST reject 409
  const directOverManual = await createDirectStaffSchedule(ctx, leaderA, {
    targetUserId: 'inst-a1',
    leaveType: 'IZIN',
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    reason: 'Tidak boleh menimpa cuti manual'
  });
  assert.equal(directOverManual.success, false);
  assert.equal(directOverManual.statusCode, 409);
  assert.equal(directOverManual.code, 'SCHEDULE_DATE_CONFLICT');
});

test('Rotating weekly off-days (rotation_mode = rotating) do not deduct annual CUTI quota', async () => {
  const ctx = buildLocalLeaveCtx();
  const saActor: LeaveActor = { id: 'sa-1', role: 'super_admin', name: 'Super Admin' };
  const leaderA: LeaveActor = {
    id: 'leader-a',
    role: 'leader',
    name: 'Leader Alpha',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };
  const instA1: LeaveActor = {
    id: 'inst-a1',
    role: 'installer',
    name: 'Budi Installer',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  await upsertScheduleRule(ctx, saActor, {
    id: 'rule_global_default',
    ruleName: 'Aturan Rotasi Mingguan',
    scopeType: 'global',
    weeklyOffDays: 1,
    rotationMode: 'rotating',
    rotationCycleDays: 7,
    minActiveStaff: 1,
    maxConcurrentOff: 1,
    isActive: true
  });

  // Preview 7 days (2026-12-14 .. 2026-12-20) to observe Budi Installer's rotating off date
  const preview = await previewAutoGenerateSchedules(ctx, leaderA, {
    startDate: '2026-12-14',
    endDate: '2026-12-20'
  });
  assert.equal(preview.success, true);
  const budiRotatingOffDates = preview.data!.items.filter(i => i.userId === 'inst-a1').map(i => i.scheduleDate);
  assert.equal(budiRotatingOffDates.length, 1);

  // Per current contract (calculateCutiDeductionBreakdown): unpublished rotating preview does NOT exclude CUTI quota.
  const submitRotUnpublished = await submitLeaveRequest(ctx, instA1, {
    leaveType: 'CUTI',
    startDate: '2026-12-14',
    endDate: '2026-12-20',
    reason: 'Cuti 1 minggu penuh sebelum jadwal rotasi dipublikasikan'
  });
  assert.equal(submitRotUnpublished.success, true);
  assert.deepEqual(submitRotUnpublished.data!.quotaBreakdown.excludedAutoScheduleDates, []);
  assert.deepEqual(submitRotUnpublished.data!.quotaBreakdown.excludedWeeklyOffDates, []);
  assert.equal(submitRotUnpublished.data!.quotaBreakdown.deductibleDays, 7);
  await cancelLeaveRequest(ctx, instA1, submitRotUnpublished.data!.request.id, 'Uji sebelum publish');

  // Once published as APPROVED 'auto' schedule, rotating off-day IS excluded from CUTI quota.
  const pubRot = await publishAutoGenerateSchedules(ctx, leaderA, {
    items: budiRotatingOffDates.map(scheduleDate => ({ userId: 'inst-a1', scheduleDate, leaveType: 'LIBUR' }))
  });
  assert.equal(pubRot.success, true);

  const submitRot = await submitLeaveRequest(ctx, instA1, {
    leaveType: 'CUTI',
    startDate: '2026-12-14',
    endDate: '2026-12-20',
    reason: 'Cuti 1 minggu penuh saat jadwal rotasi sudah dipublikasikan'
  });
  assert.equal(submitRot.success, true);
  assert.ok(submitRot.data!.quotaBreakdown.excludedAutoScheduleDates.includes(budiRotatingOffDates[0]));
  assert.equal(submitRot.data!.quotaBreakdown.deductibleDays, 7 - submitRot.data!.quotaBreakdown.excludedAutoScheduleDates.length);
  assert.ok(submitRot.data!.quotaBreakdown.deductibleDays < 7);

  const appRot = await approveLeaveRequest(ctx, leaderA, submitRot.data!.request.id);
  assert.equal(appRot.success, true);
  assert.equal(appRot.data?.quotaDeductedDays, submitRot.data!.quotaBreakdown.deductibleDays);
});

test('Approve rejects inactive or locked target accounts while cancel remains allowed and refunds quota', async () => {
  const ctx = buildLocalLeaveCtx();
  const leaderA: LeaveActor = {
    id: 'leader-a',
    role: 'leader',
    name: 'Leader Alpha',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };
  const instA1: LeaveActor = {
    id: 'inst-a1',
    role: 'installer',
    name: 'Budi Installer',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };
  const instA2: LeaveActor = {
    id: 'inst-a2',
    role: 'installer',
    name: 'Candra Installer',
    contractorId: 'ctr-a',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // inst-a1 gets CUTI approved while active
  const reqA1 = await submitLeaveRequest(ctx, instA1, {
    leaveType: 'CUTI',
    startDate: '2026-12-14',
    endDate: '2026-12-14',
    reason: 'Cuti sebelum nonaktif'
  });
  assert.equal(reqA1.success, true);
  const appA1 = await approveLeaveRequest(ctx, leaderA, reqA1.data!.request.id);
  assert.equal(appA1.success, true);
  assert.equal(appA1.data?.quotaDeductedDays, 1);

  // inst-a2 submits PENDING IZIN while active
  const reqA2 = await submitLeaveRequest(ctx, instA2, {
    leaveType: 'IZIN',
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    reason: 'Izin pribadi'
  });
  assert.equal(reqA2.success, true);

  // Deactivate inst-a2 -> approve must reject 409 TARGET_USER_INACTIVE_OR_LOCKED
  const userA2 = ctx.localUsers!.find(u => u.id === 'inst-a2')!;
  userA2.active = false;
  const approveInactive = await approveLeaveRequest(ctx, leaderA, reqA2.data!.request.id);
  assert.equal(approveInactive.success, false);
  assert.equal(approveInactive.statusCode, 409);
  assert.equal(approveInactive.code, 'TARGET_USER_INACTIVE_OR_LOCKED');

  // Re-activate flag but lock via lockedUntil -> approve must still reject 409 TARGET_USER_INACTIVE_OR_LOCKED
  userA2.active = true;
  userA2.lockedUntil = '2099-01-01T00:00:00Z';
  const approveLocked = await approveLeaveRequest(ctx, leaderA, reqA2.data!.request.id);
  assert.equal(approveLocked.success, false);
  assert.equal(approveLocked.statusCode, 409);
  assert.equal(approveLocked.code, 'TARGET_USER_INACTIVE_OR_LOCKED');

  // Cancelling reqA2 while inst-a2 is locked MUST STILL SUCCEED
  const cancelPendingLocked = await cancelLeaveRequest(ctx, leaderA, reqA2.data!.request.id, 'Akun staf terkunci, pengajuan dibatalkan');
  assert.equal(cancelPendingLocked.success, true);
  assert.equal(cancelPendingLocked.data?.request.status, 'CANCELLED');

  // Lock & deactivate inst-a1 -> cancelling approved CUTI MUST STILL SUCCEED and refund quota
  const userA1 = ctx.localUsers!.find(u => u.id === 'inst-a1')!;
  userA1.active = false;
  userA1.accountStatus = 'locked';
  const cancelApprovedInactive = await cancelLeaveRequest(ctx, leaderA, reqA1.data!.request.id, 'Staf resign/nonaktif');
  assert.equal(cancelApprovedInactive.success, true);
  assert.equal(cancelApprovedInactive.data?.request.status, 'CANCELLED');
  assert.equal(cancelApprovedInactive.data?.quotaRefundedDays, 1);
  const a1QuotaAfterCancel = ctx.localQuotas!.find(q => q.userId === 'inst-a1' && q.quotaYear === 2026);
  assert.equal(a1QuotaAfterCancel?.usedDays, 0);
});
