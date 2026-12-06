import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  classifyWorkOrderServer,
  getJakartaDateStringServer,
  isTicketVisibleToInstallerToday
} from './woClassificationService.ts';

test('Objective A & B: Installer today-only isolation, WIB timezone rollover, SSE realtime sync, and Overdue WO appointment reschedule', async () => {
  process.env.ALLOW_LOCAL_JSON_DB = 'true';
  delete process.env.SUPABASE_URL;
  delete process.env.VITE_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.VITE_SUPABASE_ANON_KEY;
  delete process.env.DATABASE_URL;

  const dataFile = path.resolve('data/morajaws_database.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDataBytes = hadDataFile ? fs.readFileSync(dataFile) : null;

  // Dynamic import after setting env so server.ts loads in local test mode cleanly
  const {
    createExpressApp,
    db,
    SERVER_SESSIONS,
    invalidateGlobalConfigCache,
    backendRealtimeBus
  } = await import('../server.ts');

  // Clear stale state & test around a UTC-vs-WIB boundary:
  // 2026-11-26T18:00:00Z == 2026-11-27 01:00:00 WIB (UTC is still Nov 26, WIB is already Nov 27!)
  let currentTestNow = new Date('2026-11-26T18:00:00.000Z');
  const wibBeforeMidnight = new Date('2026-11-26T16:59:50.000Z'); // 2026-11-26 23:59:50 WIB
  const wibAfterMidnight = new Date('2026-11-26T17:00:10.000Z');  // 2026-11-27 00:00:10 WIB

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
  SERVER_SESSIONS.length = 0;
  if (db.appSettings) {
    delete db.appSettings.role_permissions;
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
      email: `${id}@test.local`,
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

  const superAdmin = mkUser('u-sa-test', 'SuperAdmin Test', 'super_admin');
  const dispatchUser = mkUser('u-disp-test', 'Dispatch Test', 'dispatch');
  const leaderSame = mkUser('u-ldr-same', 'Leader Mitra A', 'leader', {
    contractor: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan'
  });
  const leaderOther = mkUser('u-ldr-other', 'Leader Mitra B', 'leader', {
    contractor: 'PT Mitra B',
    contractorId: 'c-mitra-b',
    area: 'Jakarta Barat'
  });
  const installerA = mkUser('u-inst-a', 'Teknisi Budi', 'installer', {
    contractor: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan'
  });
  const installerB = mkUser('u-inst-b', 'Teknisi Sari', 'installer', {
    contractor: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan'
  });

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

  const saToken = makeToken(superAdmin);
  const dispToken = makeToken(dispatchUser);
  const ldrSameToken = makeToken(leaderSame);
  makeToken(leaderOther);
  const instAToken = makeToken(installerA);

  const mkTicket = (overrides: Record<string, any>): Record<string, any> => ({
    id: `wo-${crypto.randomBytes(4).toString('hex')}`,
    woNumber: `WO-TEST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    idCustomer: '1234567',
    customerId: '1234567',
    customerName: 'Pelanggan Uji',
    customerPhone: '081234567890',
    address: 'Jl. Kemang Raya No. 10',
    contactorName: 'PT Mitra A',
    contractorName: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan',
    leaderName: leaderSame.name,
    installerId: installerA.id,
    installerUserId: installerA.id,
    installerName: installerA.name,
    slotTime: '09:00 - 11:00',
    statusWOAgent: 'Pending',
    statusWOInstaller: 'Assigned',
    statusWhatsApp: 'ready',
    isArchived: false,
    isDeleted: false,
    createdAt: '2026-11-20T05:00:00.000Z',
    updatedAt: '2026-11-26T10:00:00.000Z',
    ...overrides
  });

  // WIB Today when currentTestNow = 2026-11-26T18:00:00Z is 2026-11-27
  const woTodayA = mkTicket({
    id: 'wo-today-a',
    woNumber: 'WO-TODAY-A',
    appointmentDate: '2026-11-27',
    customerName: 'Pelanggan Hari Ini'
  });
  const woYesterdayOverdueA = mkTicket({
    id: 'wo-overdue-a',
    woNumber: 'WO-OVERDUE-A',
    appointmentDate: '2026-11-26',
    customerName: 'Pelanggan Kemarin Overdue',
    oltCode: 'OLT-JKT-01',
    fatCode: 'FAT-KM-09',
    plan: 'MyGamer 250Mbps',
    progressReports: [{ id: 'pr-old-1', reportStatus: 'PENDING', timestamp: '2026-11-26T10:00:00.000Z' }],
    kendalaReports: [{ id: 'kr-old-1', reasonLabel: 'Rumah Kosong', createdAt: '2026-11-26T10:05:00.000Z' }],
    photoEvidenceCount: 2,
    rosetRedamanDbm: -19.5,
    rejectionReason: 'Revisi foto sebelumnya',
    approvalStatus: 'REJECTED',
    assignmentHistory: [{ id: 'ah-1', assignedInstaller: installerA.name, timestamp: '2026-11-26T07:00:00.000Z' }]
  });
  const woOverdueForLeaderFuture = mkTicket({
    id: 'wo-overdue-ldr-future',
    woNumber: 'WO-LDR-FUTURE',
    appointmentDate: '2026-11-25',
    customerName: 'Pelanggan Overdue Leader'
  });
  const woOverdueForConcurrent = mkTicket({
    id: 'wo-overdue-race',
    woNumber: 'WO-RACE-OVERDUE',
    appointmentDate: '2026-11-25',
    customerName: 'Pelanggan Race Guard'
  });
  const woOverdueForRollback = mkTicket({
    id: 'wo-overdue-rollback',
    woNumber: 'WO-ROLLBACK-TEST',
    appointmentDate: '2026-11-25',
    customerName: 'Pelanggan Rollback Guard'
  });
  const woTomorrowA = mkTicket({
    id: 'wo-tomorrow-a',
    woNumber: 'WO-TOMORROW-A',
    appointmentDate: '2026-11-28',
    customerName: 'Pelanggan Besok'
  });
  const woOtherInstallerToday = mkTicket({
    id: 'wo-today-b',
    woNumber: 'WO-TODAY-B',
    appointmentDate: '2026-11-27',
    installerId: installerB.id,
    installerUserId: installerB.id,
    installerName: installerB.name,
    customerName: 'Pelanggan Teknisi Lain'
  });
  const woActiveCheckInPast = mkTicket({
    id: 'wo-active-checkin',
    woNumber: 'WO-ACTIVE-CHECKIN',
    appointmentDate: '2026-11-26',
    checkInAt: '2026-11-26T15:30:00.000Z',
    workSessionStatus: 'Sedang Dikerjakan',
    statusWOInstaller: 'PROGRESS',
    customerName: 'Pelanggan Sedang Check-In'
  });
  const woClosedOverdue = mkTicket({
    id: 'wo-closed-old',
    woNumber: 'WO-CLOSED-OLD',
    appointmentDate: '2026-11-24',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvalStatus: 'APPROVED',
    customerName: 'Pelanggan Sudah Closed'
  });
  const woOtherContractorOverdue = mkTicket({
    id: 'wo-other-contr-overdue',
    woNumber: 'WO-OTHER-CONTR',
    appointmentDate: '2026-11-25',
    contactorName: 'PT Mitra B',
    contractorName: 'PT Mitra B',
    contractorId: 'c-mitra-b',
    area: 'Jakarta Barat',
    leaderName: leaderOther.name,
    installerId: 'u-inst-other',
    installerUserId: 'u-inst-other',
    installerName: 'Teknisi Mitra B'
  });

  db.tickets.push(
    woTodayA,
    woYesterdayOverdueA,
    woOverdueForLeaderFuture,
    woOverdueForConcurrent,
    woOverdueForRollback,
    woTomorrowA,
    woOtherInstallerToday,
    woActiveCheckInPast,
    woClosedOverdue,
    woOtherContractorOverdue
  );

  const reqJson = (urlPath: string, token?: string, init: RequestInit = {}) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((init.headers as Record<string, string>) || {})
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return fetch(`${baseUrl}${urlPath}`, { ...init, headers });
  };

  try {
    // 1. Timezone UTC vs WIB verification: 2026-11-26T18:00:00Z MUST resolve todayWIB = 2026-11-27
    assert.equal(getJakartaDateStringServer(currentTestNow), '2026-11-27');

    // Installer /api/tickets returns ONLY today WIB (2026-11-27) + active unfinished check-in exception
    const instTicketsRes = await reqJson('/api/tickets', instAToken);
    assert.equal(instTicketsRes.status, 200);
    const instTicketsBody = await instTicketsRes.json();
    assert.equal(instTicketsBody.operationalDateWIB, '2026-11-27');
    const instIds = (instTicketsBody.tickets || []).map((t: any) => t.id);
    assert.ok(instIds.includes(woTodayA.id), 'Today WIB WO must appear for Installer');
    assert.ok(instIds.includes(woActiveCheckInPast.id), 'Active unfinished Check-In WO across midnight must remain accessible');
    assert.equal(instIds.includes(woYesterdayOverdueA.id), false, 'Yesterday non-checked-in WO must NOT appear for Installer');
    assert.equal(instIds.includes(woTomorrowA.id), false, 'Tomorrow WO must NOT appear for Installer');
    assert.equal(instIds.includes(woOtherInstallerToday.id), false, 'Other Installer WO must NOT appear');

    // Check /api/work-orders/progressive, /api/supabase/work-orders, /api/work-orders, /api/work-orders/classifications
    for (const ep of [
      '/api/work-orders/progressive?phase=full&limit=50',
      '/api/supabase/work-orders?limit=25&page=1',
      '/api/work-orders',
      '/api/work-orders/classifications?category=TODAY'
    ]) {
      const r = await reqJson(ep, instAToken);
      assert.equal(r.status, 200, `${ep} should succeed for Installer today view`);
      const body = await r.json();
      const list = body.tickets || body.data || body.workOrders || [];
      const ids = list.map((t: any) => t.id);
      assert.equal(ids.includes(woYesterdayOverdueA.id), false, `${ep} must exclude yesterday WO`);
      assert.equal(ids.includes(woTomorrowA.id), false, `${ep} must exclude tomorrow WO`);
      assert.ok(ids.includes(woTodayA.id), `${ep} must include today WIB WO`);
    }

    // 2. Midnight 00:00 WIB rollover transition test (23:59:50 WIB -> 00:00:10 WIB)
    currentTestNow = wibBeforeMidnight; // 2026-11-26 WIB
    const beforeMidnightRes = await reqJson('/api/tickets', instAToken);
    const beforeMidnightBody = await beforeMidnightRes.json();
    assert.equal(beforeMidnightBody.operationalDateWIB, '2026-11-26');
    const beforeIds = (beforeMidnightBody.tickets || []).map((t: any) => t.id);
    assert.ok(beforeIds.includes(woYesterdayOverdueA.id), 'Before 00:00 WIB, 2026-11-26 WO is today task');
    assert.equal(beforeIds.includes(woTodayA.id), false, 'Before 00:00 WIB, 2026-11-27 WO is tomorrow and hidden');

    currentTestNow = wibAfterMidnight; // 2026-11-27 WIB
    const afterMidnightRes = await reqJson('/api/tickets', instAToken);
    const afterMidnightBody = await afterMidnightRes.json();
    assert.equal(afterMidnightBody.operationalDateWIB, '2026-11-27');
    const afterIds = (afterMidnightBody.tickets || []).map((t: any) => t.id);
    assert.equal(afterIds.includes(woYesterdayOverdueA.id), false, 'After 00:00 WIB, 2026-11-26 non-checked-in WO must drop automatically');
    assert.ok(afterIds.includes(woTodayA.id), 'After 00:00 WIB, 2026-11-27 WO must appear automatically');

    // Restore test reference clock to 2026-11-27 WIB
    currentTestNow = new Date('2026-11-26T18:00:00.000Z');

    // 3. Cross-date URL/query & endpoint bypass attempts by Installer MUST return 403
    const forbiddenInstallerUrls = [
      '/api/tickets?date=2026-11-26',
      '/api/tickets?appointmentDate=2026-11-28',
      '/api/tickets?startDate=2026-11-25&endDate=2026-11-28',
      '/api/work-orders/progressive?includeArchived=true',
      '/api/work-orders/progressive?includeOverdue=true',
      '/api/work-orders/progressive?showAll=true',
      '/api/supabase/work-orders?allDates=true',
      '/api/supabase/work-orders?dateScope=all',
      '/api/work-orders/classifications?category=OVERDUE',
      '/api/work-orders/overdue',
      '/api/tickets/search?q=WO-OVERDUE-A',
      `/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}`,
      `/api/supabase/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}`,
      `/api/tickets/${encodeURIComponent(woYesterdayOverdueA.id)}/messages`
    ];
    for (const url of forbiddenInstallerUrls) {
      const denyRes = await reqJson(url, instAToken);
      assert.equal(denyRes.status, 403, `Installer request to ${url} MUST be rejected with 403, got ${denyRes.status}`);
    }

    // Installer attempting to mutate appointmentDate on their own today's WO -> 403
    const instPatchDate = await reqJson(`/api/supabase/work-orders/${encodeURIComponent(woTodayA.id)}`, instAToken, {
      method: 'PATCH',
      body: JSON.stringify({ appointmentDate: '2026-11-28' })
    });
    assert.equal(instPatchDate.status, 403);
    assert.equal(woTodayA.appointmentDate, '2026-11-27');

    // 4. Objective B: Overdue Reschedule Authorization & Guards
    // Installer strictly forbidden on dedicated endpoint
    const instReschedTry = await reqJson(`/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}/reschedule-appointment`, instAToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-27' })
    });
    assert.equal(instReschedTry.status, 403);

    // Leader WITHOUT dynamic permission (default matrix) -> 403
    const ldrDeniedByPerm = await reqJson(`/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}/reschedule-appointment`, ldrSameToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-27' })
    });
    assert.equal(ldrDeniedByPerm.status, 403);

    // Grant Leader 'manage_leader_schedule' dynamically -> allowed ONLY in own contractor/area, forbidden for PT Mitra B!
    db.appSettings = db.appSettings || {};
    db.appSettings.role_permissions = {
      leader: ['login', 'view_contractor_wo', 'access_live_chat', 'assign_technician', 'create_installer', 'manage_leader_schedule']
    };
    invalidateGlobalConfigCache('role_permissions');

    const ldrDeniedCrossScope = await reqJson(`/api/work-orders/${encodeURIComponent(woOtherContractorOverdue.id)}/reschedule-appointment`, ldrSameToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-27' })
    });
    assert.equal(ldrDeniedCrossScope.status, 403, 'Leader must NOT reschedule WO outside their contractor/area');

    // Active Check-In WO cannot be rescheduled (409 WO_ACTIVE_CHECKIN) & preserves old date
    const activeCheckInResched = await reqJson(`/api/work-orders/${encodeURIComponent(woActiveCheckInPast.id)}/reschedule-appointment`, saToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-27' })
    });
    assert.equal(activeCheckInResched.status, 409);
    const activeCheckInBody = await activeCheckInResched.json();
    assert.equal(activeCheckInBody.code, 'WO_ACTIVE_CHECKIN');
    assert.equal(woActiveCheckInPast.appointmentDate, '2026-11-26');

    // Completed/Closed WO cannot be rescheduled (409 WO_ALREADY_COMPLETED)
    const closedResched = await reqJson(`/api/work-orders/${encodeURIComponent(woClosedOverdue.id)}/reschedule-appointment`, saToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-27' })
    });
    assert.equal(closedResched.status, 409);
    assert.equal(woClosedOverdue.appointmentDate, '2026-11-24');

    // Invalid calendar date or empty date -> 400 & preserves old appointmentDate
    for (const badDate of ['', '2026-02-30', 'not-a-date']) {
      const badRes = await reqJson(`/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}/reschedule-appointment`, dispToken, {
        method: 'POST',
        body: JSON.stringify({ appointmentDate: badDate })
      });
      assert.equal(badRes.status, 400, `Date "${badDate}" must fail with 400`);
      assert.equal(woYesterdayOverdueA.appointmentDate, '2026-11-26', 'Failed save must preserve old date');
    }

    // Same appointment date as old WO -> 400 SAME_APPOINTMENT_DATE
    const sameDateRes = await reqJson(`/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}/reschedule-appointment`, dispToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-26' })
    });
    assert.equal(sameDateRes.status, 400);
    const sameDateBody = await sameDateRes.json();
    assert.equal(sameDateBody.code, 'SAME_APPOINTMENT_DATE');

    // 5. Reschedule Overdue WO -> Creates NEW WO without Installer + Preserves Old WO as History + SSE INSERT & UPDATE
    const emittedEvents: any[] = [];
    const onBusChange = (evt: any) => emittedEvents.push(evt);
    backendRealtimeBus.on('change', onBusChange);
    let createdNewWoFromA: any = null;
    try {
      const reschedTodayRes = await reqJson(`/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}/reschedule-appointment`, dispToken, {
        method: 'POST',
        body: JSON.stringify({
          appointmentDate: '2026-11-27',
          reason: 'Pelanggan minta kunjungan ulang hari ini WIB',
          idempotencyKey: 'idem-overdue-a-1'
        })
      });
      assert.equal(reschedTodayRes.status, 200);
      const reschedTodayBody = await reschedTodayRes.json();
      assert.equal(reschedTodayBody.success, true);
      assert.equal(reschedTodayBody.oldAppointmentDate, '2026-11-26');
      assert.equal(reschedTodayBody.newAppointmentDate, '2026-11-27');

      createdNewWoFromA = reschedTodayBody.newTicket || reschedTodayBody.ticket;
      const updatedOldWoFromA = reschedTodayBody.oldTicket;
      assert.ok(createdNewWoFromA && updatedOldWoFromA, 'Response must return both newTicket and oldTicket');

      // New WO identity, appointment date, classification
      assert.notEqual(createdNewWoFromA.id, woYesterdayOverdueA.id, 'New WO MUST have a brand new primary ID');
      assert.notEqual(createdNewWoFromA.woNumber, woYesterdayOverdueA.woNumber, 'New WO MUST have a brand new WO Number');
      assert.equal(createdNewWoFromA.woNumber, 'WO-OVERDUE-A-RS1');
      assert.equal(createdNewWoFromA.appointmentDate, '2026-11-27');
      assert.equal(createdNewWoFromA.woClassification, 'TODAY');

      // New WO MUST have ZERO Installer assignment
      assert.equal(createdNewWoFromA.installerId, undefined);
      assert.equal(createdNewWoFromA.installerUid, undefined);
      assert.equal(createdNewWoFromA.assignedTo, undefined);
      assert.equal(createdNewWoFromA.assignedToUid, undefined);
      assert.equal(createdNewWoFromA.installerName, undefined);
      assert.equal(createdNewWoFromA.statusWOInstaller, 'Unassigned');
      assert.equal(createdNewWoFromA.statusWOAgent, 'Pending');
      assert.deepEqual(createdNewWoFromA.assignmentHistory, []);

      // New WO MUST inherit Leader Contractor/Area distribution
      assert.equal(createdNewWoFromA.leaderName, leaderSame.name);
      assert.equal(createdNewWoFromA.distributionStatus, 'distributed');

      // Business / Customer / Technical fields MUST be copied
      assert.equal(createdNewWoFromA.customerName, woYesterdayOverdueA.customerName);
      assert.equal(createdNewWoFromA.idCustomer, woYesterdayOverdueA.idCustomer);
      assert.equal(createdNewWoFromA.address, woYesterdayOverdueA.address);
      assert.equal(createdNewWoFromA.slotTime, woYesterdayOverdueA.slotTime);
      assert.equal(createdNewWoFromA.oltCode, 'OLT-JKT-01');
      assert.equal(createdNewWoFromA.fatCode, 'FAT-KM-09');
      assert.equal(createdNewWoFromA.plan, 'MyGamer 250Mbps');
      assert.equal(createdNewWoFromA.contactorName, 'PT Mitra A');
      assert.equal(createdNewWoFromA.area, 'Jakarta Selatan');

      // Old execution, report, evidence, approval histories MUST NOT be copied
      assert.deepEqual(createdNewWoFromA.progressReports, []);
      assert.deepEqual(createdNewWoFromA.kendalaReports, []);
      assert.equal(createdNewWoFromA.technicalReport, undefined);
      assert.equal(createdNewWoFromA.photoEvidenceCount, 0);
      assert.equal(createdNewWoFromA.rosetRedamanDbm, undefined);
      assert.equal(createdNewWoFromA.approvalStatus, 'NONE');
      assert.equal(createdNewWoFromA.rejectionReason, undefined);
      assert.equal(createdNewWoFromA.checkInAt, undefined);
      assert.equal(createdNewWoFromA.checkOutAt, undefined);
      assert.equal(createdNewWoFromA.workSessionStatus, 'Belum Check-in');

      // Lineage metadata on New WO
      assert.equal(createdNewWoFromA.rescheduledFromWoId, woYesterdayOverdueA.id);
      assert.equal(createdNewWoFromA.rescheduledFromWoNumber, woYesterdayOverdueA.woNumber);
      assert.equal(createdNewWoFromA.originalWoId, woYesterdayOverdueA.id);
      assert.equal(createdNewWoFromA.isRescheduledReplacement, true);

      // Old WO MUST stay preserved as non-deleted history
      assert.equal(updatedOldWoFromA.id, woYesterdayOverdueA.id);
      assert.equal(updatedOldWoFromA.woNumber, woYesterdayOverdueA.woNumber);
      assert.equal(updatedOldWoFromA.appointmentDate, '2026-11-26', 'Old appointmentDate must remain intact');
      assert.equal(updatedOldWoFromA.installerName, installerA.name, 'Old installer must stay on Old WO history');
      assert.equal(updatedOldWoFromA.progressReports.length, 1, 'Old progressReports must stay on Old WO history');
      assert.equal(updatedOldWoFromA.isDeleted, false);
      assert.equal(updatedOldWoFromA.statusWOAgent, 'Reschedule');
      assert.equal(updatedOldWoFromA.ticketResult, 'Closed');
      assert.equal(updatedOldWoFromA.rescheduledToWoId, createdNewWoFromA.id);
      assert.equal(updatedOldWoFromA.rescheduledToWoNumber, createdNewWoFromA.woNumber);
      assert.equal(updatedOldWoFromA.isRescheduledSuperseded, true);

      // SSE realtime events emitted for both INSERT (new WO) and UPDATE (old WO)
      const sseInsertEvt = emittedEvents.find(
        e => e.table === 'work_orders' && e.eventType === 'INSERT' && e.record?.id === createdNewWoFromA.id
      );
      const sseUpdateEvt = emittedEvents.find(
        e => e.table === 'work_orders' && e.eventType === 'UPDATE' && e.record?.id === woYesterdayOverdueA.id
      );
      assert.ok(sseInsertEvt, 'Realtime SSE work_orders INSERT event for NEW WO must be broadcast');
      assert.ok(sseUpdateEvt, 'Realtime SSE work_orders UPDATE event for OLD WO must be broadcast');
      assert.equal(sseInsertEvt.record.installerName, undefined);
      assert.equal(sseUpdateEvt.record.rescheduledToWoNumber, createdNewWoFromA.woNumber);
    } finally {
      backendRealtimeBus.off('change', onBusChange);
    }

    // Verify Old WO exited Overdue list AND New WO is NOT in Overdue list
    const overdueAfterTodayRes = await reqJson('/api/work-orders/overdue', dispToken);
    assert.equal(overdueAfterTodayRes.status, 200);
    const overdueAfterTodayBody = await overdueAfterTodayRes.json();
    assert.equal(
      (overdueAfterTodayBody.tickets || []).some((t: any) => t.id === woYesterdayOverdueA.id),
      false,
      'Superseded Old WO must exit Overdue WO list immediately'
    );
    assert.equal(
      (overdueAfterTodayBody.tickets || []).some((t: any) => t.id === createdNewWoFromA.id),
      false,
      'New WO scheduled for Today must NOT appear in Overdue WO list'
    );

    // Verify Old Installer does NOT see either Old WO (closed/yesterday) or New WO (unassigned!)
    const instAfterReschedRes = await reqJson('/api/tickets', instAToken);
    const instAfterReschedBody = await instAfterReschedRes.json();
    const instAfterIds = (instAfterReschedBody.tickets || []).map((t: any) => t.id);
    assert.equal(instAfterIds.includes(woYesterdayOverdueA.id), false);
    assert.equal(
      instAfterIds.includes(createdNewWoFromA.id),
      false,
      'Old Installer MUST NOT automatically receive the new Unassigned WO before Leader assigns it'
    );

    // Verify Leader sees New WO in Unassigned queue
    const ldrProgRes = await reqJson('/api/work-orders/progressive?phase=full&limit=50', ldrSameToken);
    assert.equal(ldrProgRes.status, 200);
    const ldrProgBody = await ldrProgRes.json();
    const foundNewForLeader = (ldrProgBody.tickets || []).find((t: any) => t.id === createdNewWoFromA.id);
    assert.ok(foundNewForLeader, 'New Unassigned WO must appear in scoped Leader work orders');
    assert.equal(foundNewForLeader.statusWOInstaller, 'Unassigned');

    // Verify Idempotent retry with same idempotencyKey does NOT create a second WO
    const countBeforeIdem = db.tickets.length;
    const idemRetryRes = await reqJson(`/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}/reschedule-appointment`, dispToken, {
      method: 'POST',
      body: JSON.stringify({
        appointmentDate: '2026-11-27',
        idempotencyKey: 'idem-overdue-a-1'
      })
    });
    assert.equal(idemRetryRes.status, 200);
    const idemRetryBody = await idemRetryRes.json();
    assert.equal(idemRetryBody.idempotent, true);
    assert.equal(db.tickets.length, countBeforeIdem, 'Idempotent retry must not insert duplicate WO');

    // Verify Double Reschedule on same Old WO (without idempotencyKey) -> 409 WO_ALREADY_RESCHEDULED
    const doubleReschedRes = await reqJson(`/api/work-orders/${encodeURIComponent(woYesterdayOverdueA.id)}/reschedule-appointment`, dispToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-28' })
    });
    assert.equal(doubleReschedRes.status, 409);
    const doubleReschedBody = await doubleReschedRes.json();
    assert.equal(doubleReschedBody.code, 'WO_ALREADY_RESCHEDULED');
    assert.equal(db.tickets.length, countBeforeIdem);

    // Verify Audit Log mentions BOTH Old WO and New WO
    const auditResched = db.auditLogs.find(
      (a: any) =>
        a.action === 'Overdue WO Rescheduled' &&
        (a.entityId === woYesterdayOverdueA.woNumber || a.target === woYesterdayOverdueA.woNumber)
    );
    assert.ok(auditResched, 'Audit log for Overdue WO Rescheduled must exist');
    assert.ok(String(auditResched.details || '').includes(woYesterdayOverdueA.woNumber));
    assert.ok(String(auditResched.details || '').includes(createdNewWoFromA.woNumber));

    // 6. Concurrent double-click test (two simultaneous requests on same WO without idempotencyKey)
    const countBeforeRace = db.tickets.length;
    const [raceA, raceB] = await Promise.all([
      reqJson(`/api/work-orders/${encodeURIComponent(woOverdueForConcurrent.id)}/reschedule-appointment`, dispToken, {
        method: 'POST',
        body: JSON.stringify({ appointmentDate: '2026-11-27' })
      }),
      reqJson(`/api/work-orders/${encodeURIComponent(woOverdueForConcurrent.id)}/reschedule-appointment`, dispToken, {
        method: 'POST',
        body: JSON.stringify({ appointmentDate: '2026-11-27' })
      })
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [200, 409], 'Concurrent reschedule race must permit exactly 1 success and reject duplicate with 409');
    assert.equal(db.tickets.length, countBeforeRace + 1, 'Concurrent race must create at most 1 replacement WO');

    // 7. Authorized Leader within own scope reschedules to Future date (2026-11-29) -> creates Unassigned UPCOMING WO
    const ldrReschedFuture = await reqJson(`/api/work-orders/${encodeURIComponent(woOverdueForLeaderFuture.id)}/reschedule-appointment`, ldrSameToken, {
      method: 'POST',
      body: JSON.stringify({ appointmentDate: '2026-11-29' })
    });
    assert.equal(ldrReschedFuture.status, 200);
    const ldrFutureBody = await ldrReschedFuture.json();
    assert.equal(ldrFutureBody.newTicket?.woClassification, 'UPCOMING');
    assert.equal(ldrFutureBody.newTicket?.installerName, undefined);
    assert.equal(ldrFutureBody.newTicket?.statusWOInstaller, 'Unassigned');
    assert.equal(ldrFutureBody.oldTicket?.statusWOAgent, 'Reschedule');

    const instAfterFutureRes = await reqJson('/api/tickets', instAToken);
    const instAfterFutureBody = await instAfterFutureRes.json();
    assert.equal(
      (instAfterFutureBody.tickets || []).some((t: any) => t.id === ldrFutureBody.newTicket.id),
      false,
      'Upcoming unassigned WO must NOT appear in Installer today view'
    );

    // 8. Compensating Rollback verification when step-2 Old WO update fails
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    const countBeforeRollback = db.tickets.length;
    try {
      const failStep2Res = await reqJson(`/api/work-orders/${encodeURIComponent(woOverdueForRollback.id)}/reschedule-appointment`, dispToken, {
        method: 'POST',
        body: JSON.stringify({
          appointmentDate: '2026-11-27',
          __testForceOldUpdateFailure: true
        })
      });
      assert.equal(failStep2Res.status, 500);
      assert.equal(db.tickets.length, countBeforeRollback, 'Compensating rollback must leave zero orphan replacement WOs');
      const untouchedOrig = db.tickets.find((t: any) => t.id === woOverdueForRollback.id);
      assert.ok(untouchedOrig);
      assert.equal(untouchedOrig.appointmentDate, '2026-11-25');
      assert.equal(untouchedOrig.statusWOAgent, 'Pending');
      assert.equal(untouchedOrig.rescheduledToWoId, undefined);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }

    // 9. Pure function sanity checks on classification & visibility
    assert.equal(
      isTicketVisibleToInstallerToday({ appointmentDate: '2026-11-27' }, '2026-11-27'),
      true
    );
    assert.equal(
      isTicketVisibleToInstallerToday({ appointmentDate: '2026-11-26' }, '2026-11-27'),
      false
    );
    assert.equal(
      classifyWorkOrderServer({ appointmentDate: '2026-11-26', statusWOAgent: 'Pending' }, '2026-11-27').classification,
      'OVERDUE'
    );

    // 10. Static UI verification: InstallerPortal, WorkOrderHeader & OverdueWorkOrdersView integrity
    const installerPortalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/portals/InstallerPortal.tsx'),
      'utf-8'
    );
    const workOrderHeaderSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/portals/WorkOrderHeader.tsx'),
      'utf-8'
    );
    assert.equal(installerPortalSrc.includes('Lihat Semua Tanggal'), false, 'InstallerPortal must NOT contain Lihat Semua Tanggal');
    assert.equal(workOrderHeaderSrc.includes('Lihat Semua Tanggal'), false, 'WorkOrderHeader must NOT contain Lihat Semua Tanggal');
    assert.ok(installerPortalSrc.includes('Work Order Lapangan'), 'InstallerPortal must preserve title Work Order Lapangan');
    assert.ok(installerPortalSrc.includes('<WorkOrderHeader'), 'InstallerPortal must render WorkOrderHeader');
    assert.ok(workOrderHeaderSrc.includes('Work Order Lapangan'), 'WorkOrderHeader must preserve default title Work Order Lapangan');
    assert.ok(workOrderHeaderSrc.includes("label: 'Semua'"), 'WorkOrderHeader must preserve Semua tab');
    assert.ok(workOrderHeaderSrc.includes("label: 'Requested'"), 'WorkOrderHeader must preserve Requested (Tugas Baru) tab');
    assert.ok(workOrderHeaderSrc.includes("label: 'Progress'"), 'WorkOrderHeader must preserve Progress (Dalam Proses) tab');
    assert.ok(workOrderHeaderSrc.includes("label: 'Approved'"), 'WorkOrderHeader must preserve Approved (Selesai) tab');
    assert.ok(workOrderHeaderSrc.includes('installer-realtime-status'), 'WorkOrderHeader must preserve realtime sync indicator');
    assert.ok(installerPortalSrc.includes('CARD VARIANT A: TUGAS BARU'), 'InstallerPortal must preserve Tugas Baru card variant');
    assert.ok(installerPortalSrc.includes("cardBucket === 'dalam_proses'"), 'InstallerPortal must preserve Dalam Proses card variant');
    assert.ok(installerPortalSrc.includes("cardBucket === 'selesai'") && installerPortalSrc.includes('Selesai'), 'InstallerPortal must preserve Selesai card variant');

    const overdueViewSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/tickets/OverdueWorkOrdersView.tsx'),
      'utf-8'
    );
    assert.ok(overdueViewSrc.includes('Reschedule (Buat WO Baru)'), 'OverdueWorkOrdersView must expose Reschedule (Buat WO Baru)');
    assert.ok(overdueViewSrc.includes('Konfirmasi Reschedule'), 'OverdueWorkOrdersView must expose Konfirmasi Reschedule button');
    assert.ok(overdueViewSrc.includes('Tanpa Installer (Unassigned)'), 'OverdueWorkOrdersView must clearly state Tanpa Installer (Unassigned)');
    assert.ok(
      overdueViewSrc.includes('Reschedule akan membuat Work Order baru tanpa assignment Installer. WO lama tetap disimpan sebagai histori dan tidak dihapus.'),
      'OverdueWorkOrdersView must display exact confirmation text'
    );
  } finally {
    server.closeAllConnections?.();
    server.close();
    delete process.env.ALLOW_LOCAL_JSON_DB;
    if (hadDataFile && originalDataBytes) {
      fs.writeFileSync(dataFile, originalDataBytes);
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
});
