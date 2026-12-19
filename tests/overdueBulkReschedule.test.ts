import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { resetSupabaseBackendClientForTesting } from '../server/supabaseClient.ts';
import type { Ticket, User } from '../src/types/index.ts';
import {
  computePageSelectionState,
  evaluateOverdueRescheduleEligibility,
  reconcileSelectedIds,
  toggleSelectAllOnPage,
  toggleSingleSelectedId,
  validateBulkRescheduleInput
} from '../src/utils/overdueBulkRescheduleHelpers.ts';

function makeMockUser(overrides: Partial<User> = {}): User {
  return {
    id: 'u-disp-1',
    username: 'dispatch1',
    name: 'Dispatch Ops',
    role: 'dispatch',
    contractor: 'PT Mitra A',
    area: 'Jakarta Selatan',
    active: true,
    ...overrides
  };
}

function makeMockTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 't-1',
    woNumber: 'WO-1001',
    customerId: 'CUST-1',
    idCustomer: 'CUST-1',
    customerName: 'Pelanggan Test',
    customerPhone: '08123456789',
    address: 'Jl. Test',
    date: '2026-11-26',
    area: 'Jakarta Selatan',
    contactorName: 'PT Mitra A',
    contractorName: 'PT Mitra A',
    appointmentDate: '2026-11-26',
    slotTime: '09:00 - 11:00 WIB',
    ticketCategory: 'PSB',
    statusWOAgent: 'Pending',
    statusWOInstaller: 'Assigned',
    statusWhatsApp: 'ready',
    installerName: 'Teknisi A',
    isArchived: false,
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-26T00:00:00.000Z',
    ...overrides
  };
}

test('Bulk Overdue Selection & Validation pure helpers behave accurately', () => {
  const dispatchUser = makeMockUser({ role: 'dispatch' });
  const leaderSame = makeMockUser({ id: 'u-ldr-1', role: 'leader', contractor: 'PT Mitra A', area: 'Jakarta Selatan' });

  const eligibleWo = makeMockTicket({ id: 't-elig', woNumber: 'WO-ELIG' });
  const activeCheckInWo = makeMockTicket({
    id: 't-checkin',
    woNumber: 'WO-CHECKIN',
    checkInAt: '2026-11-26T08:00:00.000Z',
    statusWOInstaller: 'PROGRESS'
  });
  const closedWo = makeMockTicket({ id: 't-closed', woNumber: 'WO-CLOSED', statusWOAgent: 'Done', ticketResult: 'Closed' });
  const alreadyReschedWo = makeMockTicket({
    id: 't-resched',
    woNumber: 'WO-RESCHED',
    rescheduledToWoNumber: 'WO-RESCHED-RS1',
    isRescheduledSuperseded: true
  });
  const otherContractorWo = makeMockTicket({
    id: 't-other',
    woNumber: 'WO-OTHER',
    contactorName: 'PT Mitra B',
    contractorName: 'PT Mitra B',
    area: 'Jakarta Barat'
  });

  // Eligibility checks
  assert.equal(
    evaluateOverdueRescheduleEligibility(eligibleWo, {
      canRoleReschedule: true,
      role: 'dispatch',
      user: dispatchUser,
      viewMode: 'overdue'
    }).eligible,
    true
  );
  assert.equal(
    evaluateOverdueRescheduleEligibility(eligibleWo, {
      canRoleReschedule: true,
      role: 'dispatch',
      user: dispatchUser,
      viewMode: 'exception'
    }).code,
    'EXCEPTION_VIEW_MODE'
  );
  assert.equal(
    evaluateOverdueRescheduleEligibility(activeCheckInWo, {
      canRoleReschedule: true,
      role: 'dispatch',
      user: dispatchUser,
      viewMode: 'overdue'
    }).code,
    'WO_ACTIVE_CHECKIN'
  );
  assert.equal(
    evaluateOverdueRescheduleEligibility(closedWo, {
      canRoleReschedule: true,
      role: 'dispatch',
      user: dispatchUser,
      viewMode: 'overdue'
    }).code,
    'WO_CLOSED'
  );
  assert.equal(
    evaluateOverdueRescheduleEligibility(alreadyReschedWo, {
      canRoleReschedule: true,
      role: 'dispatch',
      user: dispatchUser,
      viewMode: 'overdue'
    }).code,
    'ALREADY_RESCHEDULED'
  );
  assert.equal(
    evaluateOverdueRescheduleEligibility(otherContractorWo, {
      canRoleReschedule: true,
      role: 'leader',
      user: leaderSame,
      viewMode: 'overdue'
    }).code,
    'OUT_OF_LEADER_SCOPE'
  );

  // Toggle single selection ignores ineligible & toggles eligible
  let selected = toggleSingleSelectedId([], 't-checkin', false);
  assert.deepEqual(selected, []);
  selected = toggleSingleSelectedId(selected, 't-elig', true);
  assert.deepEqual(selected, ['t-elig']);
  selected = toggleSingleSelectedId(selected, 't-elig', true);
  assert.deepEqual(selected, []);

  // Select All on active page only toggles eligible IDs on that page, keeping other-page selections intact
  selected = ['t-page2-elig'];
  selected = toggleSelectAllOnPage(selected, ['t-elig-1', 't-elig-2']);
  assert.deepEqual(selected, ['t-page2-elig', 't-elig-1', 't-elig-2']);

  // Indeterminate check when 1 of 2 on page selected
  const partialPageState = computePageSelectionState(['t-elig-1', 't-elig-2'], new Set(['t-elig-1']));
  assert.equal(partialPageState.allSelected, false);
  assert.equal(partialPageState.indeterminate, true);

  // Toggle off active page
  selected = toggleSelectAllOnPage(selected, ['t-elig-1', 't-elig-2']);
  assert.deepEqual(selected, ['t-page2-elig']);

  // Reconciliation removes filtered-out or newly-ineligible IDs
  const reconciled = reconcileSelectedIds(['t-elig-1', 't-filtered-out', 't-elig-2'], new Set(['t-elig-1', 't-elig-2']));
  assert.deepEqual(reconciled, ['t-elig-1', 't-elig-2']);

  // Form validation
  assert.equal(validateBulkRescheduleInput([], '2026-11-27').valid, false);
  assert.equal(validateBulkRescheduleInput([eligibleWo], '2026-02-30').valid, false);
  assert.equal(validateBulkRescheduleInput([eligibleWo], '2026-11-26').valid, false);
  const partialSameDate = validateBulkRescheduleInput(
    [eligibleWo, makeMockTicket({ id: 't-2', woNumber: 'WO-1002', appointmentDate: '2026-11-25' })],
    '2026-11-26'
  );
  assert.equal(partialSameDate.valid, true);
  assert.equal(partialSameDate.sameDateCount, 1);
  assert.equal(validateBulkRescheduleInput([activeCheckInWo], '2026-11-27').valid, false);
});

test('POST /api/work-orders/bulk-reschedule-appointment E2E workflow, partial failure rollback, RBAC, scope, and idempotency', async () => {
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

  const dataFile = path.resolve('data/morajaws_database.json');
  const hashFile = (p: string) =>
    fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : null;
  const operationalHashBefore = hashFile(dataFile);
  const clone = <T,>(v: T): T => (v === undefined ? (undefined as T) : JSON.parse(JSON.stringify(v)));

  let tempDbDir: string | null = null;
  let server: http.Server | null = null;
  let dbRef: any = null;
  let sessionsRef: any[] | null = null;
  let invalidateCacheRef: ((k?: string) => void) | null = null;
  let realtimeBusRef: any = null;
  let snapshot: {
    tickets: any[];
    users: any[];
    auditLogs: any[];
    ticketMessages: any[];
    assignmentHistory: any[];
    hasRescheduleJobs: boolean;
    rescheduleJobs: any;
    hasBulkOpStore: boolean;
    bulkOpStore: any;
    hasRolePermissions: boolean;
    rolePermissions: any;
    hasSessions: boolean;
    sessionsField: any;
    sessions: any[];
  } | null = null;

  const realtimeEvents: Array<{ table: string; eventType: string; record: any }> = [];
  const onRealtimeChange = (ev: any) => {
    realtimeEvents.push({ table: ev.table, eventType: ev.eventType, record: ev.record });
  };

  try {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morajaws-bulk-resched-'));
    const tempDbFile = path.join(tempDbDir, 'test_db.json');

    process.env.ALLOW_LOCAL_JSON_MODE = 'true';
    process.env.ALLOW_LOCAL_JSON_DB = 'true';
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

    const {
      createExpressApp,
      db,
      SERVER_SESSIONS,
      invalidateGlobalConfigCache,
      backendRealtimeBus
    } = await import('../server.ts');

    dbRef = db;
    sessionsRef = SERVER_SESSIONS;
    invalidateCacheRef = invalidateGlobalConfigCache;
    realtimeBusRef = backendRealtimeBus;

    const hasRolePermissions = Boolean(
      db.appSettings && Object.prototype.hasOwnProperty.call(db.appSettings, 'role_permissions')
    );
    snapshot = {
      tickets: clone(db.tickets || []),
      users: clone(db.users || []),
      auditLogs: clone(db.auditLogs || []),
      ticketMessages: clone(db.ticketMessages || []),
      assignmentHistory: clone(db.assignmentHistory || []),
      hasRescheduleJobs: Object.prototype.hasOwnProperty.call(db, 'rescheduleJobs'),
      rescheduleJobs: clone((db as any).rescheduleJobs),
      hasBulkOpStore: Object.prototype.hasOwnProperty.call(db, 'bulkOpStore'),
      bulkOpStore: clone((db as any).bulkOpStore),
      hasRolePermissions,
      rolePermissions: hasRolePermissions ? clone(db.appSettings.role_permissions) : undefined,
      hasSessions: Object.prototype.hasOwnProperty.call(db, 'sessions'),
      sessionsField: clone(db.sessions),
      sessions: clone(SERVER_SESSIONS || [])
    };

    // 2026-11-26T18:00:00Z == 2026-11-27 01:00:00 WIB
    const currentTestNow = new Date('2026-11-26T18:00:00.000Z');
    const app = await createExpressApp({
      skipVite: true,
      apiOnly: true,
      nowProvider: () => currentTestNow
    });
    server = http.createServer(app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

  db.tickets = [];
  db.users = [];
  db.auditLogs = [];
  db.ticketMessages = [];
  db.assignmentHistory = [];
  (db as any).rescheduleJobs = [];
  (db as any).bulkOpStore = { jobs: {}, batches: {}, items: {} };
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

  const dispatchUser = mkUser('u-disp-bulk', 'Dispatch Bulk', 'dispatch');
  const leaderSame = mkUser('u-ldr-bulk-a', 'Leader Mitra A', 'leader', {
    contractor: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan'
  });
  const leaderOther = mkUser('u-ldr-bulk-b', 'Leader Mitra B', 'leader', {
    contractor: 'PT Mitra B',
    contractorId: 'c-mitra-b',
    area: 'Jakarta Barat'
  });
  const installerA = mkUser('u-inst-bulk-a', 'Teknisi Budi', 'installer', {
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

  const dispToken = makeToken(dispatchUser);
  const ldrSameToken = makeToken(leaderSame);
  const instToken = makeToken(installerA);

  const mkTicket = (overrides: Record<string, any>): Record<string, any> => ({
    id: `wo-${crypto.randomBytes(4).toString('hex')}`,
    woNumber: `WO-BLK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    idCustomer: '9988776',
    customerId: '9988776',
    customerName: 'Pelanggan Bulk',
    customerPhone: '081299988877',
    address: 'Jl. Melati No. 5',
    contactorName: 'PT Mitra A',
    contractorName: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan',
    leaderName: leaderSame.name,
    installerId: installerA.id,
    installerUserId: installerA.id,
    installerName: installerA.name,
    appointmentDate: '2026-11-26',
    slotTime: '09:00 - 11:00 WIB',
    statusWOAgent: 'Pending',
    statusWOInstaller: 'Assigned',
    statusWhatsApp: 'ready',
    oltCode: 'OLT-01',
    fatCode: 'FAT-09',
    plan: 'MyGamer 250Mbps',
    isArchived: false,
    isDeleted: false,
    createdAt: '2026-11-20T05:00:00.000Z',
    updatedAt: '2026-11-26T10:00:00.000Z',
    ...overrides
  });

  const woBulk1 = mkTicket({
    id: 'wo-bulk-1',
    woNumber: 'WO-BULK-001',
    slotTime: '09:00 - 11:00 WIB',
    progressReports: [{ id: 'pr-1', reportStatus: 'PENDING' }],
    kendalaReports: [{ id: 'kr-1', reasonLabel: 'Rumah Kosong' }],
    photoEvidenceCount: 2
  });
  const woBulk2 = mkTicket({
    id: 'wo-bulk-2',
    woNumber: 'WO-BULK-002',
    appointmentDate: '2026-11-25',
    slotTime: '11:00 - 13:00 WIB'
  });
  const woBulk3 = mkTicket({
    id: 'wo-bulk-3',
    woNumber: 'WO-BULK-003',
    appointmentDate: '2026-11-24',
    slotTime: '15:00 - 17:00 WIB'
  });
  const woBulkKeepSlot = mkTicket({
    id: 'wo-bulk-keep-slot',
    woNumber: 'WO-BULK-KEEP-SLOT',
    appointmentDate: '2026-11-25',
    slotTime: '13:00 - 15:00 WIB'
  });
  const woBulkCheckIn = mkTicket({
    id: 'wo-bulk-checkin',
    woNumber: 'WO-BULK-CHECKIN',
    checkInAt: '2026-11-26T14:00:00.000Z',
    statusWOInstaller: 'PROGRESS'
  });
  const woBulkClosed = mkTicket({
    id: 'wo-bulk-closed',
    woNumber: 'WO-BULK-CLOSED',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvalStatus: 'APPROVED'
  });
  const woBulkSuperseded = mkTicket({
    id: 'wo-bulk-superseded',
    woNumber: 'WO-BULK-SUPERSEDED',
    statusWOAgent: 'Reschedule',
    rescheduledToWoId: 'wo-already-new',
    rescheduledToWoNumber: 'WO-BULK-SUPERSEDED-RS1',
    isRescheduledSuperseded: true
  });
  const woBulkRollback = mkTicket({
    id: 'wo-bulk-rollback',
    woNumber: 'WO-BULK-ROLLBACK',
    appointmentDate: '2026-11-25'
  });
  const woBulkRace = mkTicket({
    id: 'wo-bulk-race',
    woNumber: 'WO-BULK-RACE',
    appointmentDate: '2026-11-25'
  });
  const woBulkOtherScope = mkTicket({
    id: 'wo-bulk-other-scope',
    woNumber: 'WO-BULK-OTHER-SCOPE',
    appointmentDate: '2026-11-25',
    contactorName: 'PT Mitra B',
    contractorName: 'PT Mitra B',
    contractorId: 'c-mitra-b',
    area: 'Jakarta Barat',
    leaderName: leaderOther.name,
    installerId: 'u-inst-other',
    installerUserId: 'u-inst-other',
    installerName: 'Teknisi B'
  });
  const woBulkSameScopeForLeader = mkTicket({
    id: 'wo-bulk-leader-ok',
    woNumber: 'WO-BULK-LDR-OK',
    appointmentDate: '2026-11-25'
  });

  db.tickets.push(
    woBulk1,
    woBulk2,
    woBulk3,
    woBulkKeepSlot,
    woBulkCheckIn,
    woBulkClosed,
    woBulkSuperseded,
    woBulkRollback,
    woBulkRace,
    woBulkOtherScope,
    woBulkSameScopeForLeader
  );

  const reqJson = (urlPath: string, token: string, init: RequestInit = {}) =>
    fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {})
      }
    });

  backendRealtimeBus.on('change', onRealtimeChange);
    // 1. RBAC: Installer forbidden
    const instForbidden = await reqJson('/api/work-orders/bulk-reschedule-appointment', instToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: [woBulk1.id], appointmentDate: '2026-11-27' })
    });
    assert.equal(instForbidden.status, 403);
    const instBody = await instForbidden.json();
    assert.equal(instBody.code, 'FORBIDDEN_RESCHEDULE_INSTALLER');

    // 2. Dynamic permission revocation blocks Dispatch without edit_wo_data/manage_leader_schedule
    db.appSettings = {
      ...(db.appSettings || {}),
      role_permissions: {
        dispatch: ['view_dashboard']
      }
    };
    invalidateGlobalConfigCache('role_permissions');
    const dispRevoked = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: [woBulk1.id], appointmentDate: '2026-11-27' })
    });
    assert.equal(dispRevoked.status, 403);
    const dispRevokedBody = await dispRevoked.json();
    assert.equal(dispRevokedBody.code, 'DYNAMIC_PERMISSION_DENIED');

    // Restore permissions
    delete db.appSettings.role_permissions;
    invalidateGlobalConfigCache('role_permissions');

    // 3. Batch validation errors (empty IDs, >200 IDs, invalid calendar date)
    const emptyIdsRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: [], appointmentDate: '2026-11-27' })
    });
    assert.equal(emptyIdsRes.status, 400);
    assert.equal((await emptyIdsRes.json()).code, 'EMPTY_TICKET_IDS');

    const overLimitIds = Array.from({ length: 201 }, (_, i) => `id-${i}`);
    const overLimitRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: overLimitIds, appointmentDate: '2026-11-27' })
    });
    assert.equal(overLimitRes.status, 400);
    assert.equal((await overLimitRes.json()).code, 'BATCH_LIMIT_EXCEEDED');

    const invalidDateRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({ ticketIds: [woBulk1.id], appointmentDate: '2026-02-30' })
    });
    assert.equal(invalidDateRes.status, 400);
    assert.equal((await invalidDateRes.json()).code, 'INVALID_DATE_FORMAT');

    // 4. Happy Path: Dispatch bulk reschedules 3 WOs with slot override & idempotency key
    realtimeEvents.length = 0;
    const bulkIdemKey = 'idem-bulk-happy-1';
    const happyRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: [woBulk1.id, woBulk2.id, woBulk3.id],
        appointmentDate: '2026-11-27',
        slotTime: '13:00 - 15:00 WIB',
        reason: 'Penjadwalan ulang batch pagi',
        idempotencyKey: bulkIdemKey
      })
    });
    assert.equal(happyRes.status, 200);
    const happyBody = await happyRes.json();
    assert.equal(happyBody.success, true);
    assert.equal(happyBody.allSucceeded, true);
    assert.equal(happyBody.partialSuccess, false);
    assert.equal(happyBody.totalSelected, 3);
    assert.equal(happyBody.succeededCount, 3);
    assert.equal(happyBody.failedCount, 0);
    assert.equal(happyBody.ineligibleCount, 0);
    assert.equal(happyBody.newTickets.length, 3);
    assert.equal(happyBody.oldTickets.length, 3);

    for (const nt of happyBody.newTickets) {
      assert.match(nt.woNumber, /-RS1$/);
      assert.equal(nt.appointmentDate, '2026-11-27');
      assert.equal(nt.slotTime, '13:00 - 15:00 WIB');
      assert.equal(nt.installerName, undefined);
      assert.equal(nt.statusWOInstaller, 'Unassigned');
      assert.equal(nt.statusWOAgent, 'Pending');
      assert.equal(nt.leaderName, leaderSame.name);
      assert.equal(nt.oltCode, 'OLT-01');
      assert.deepEqual(nt.progressReports, []);
      assert.deepEqual(nt.kendalaReports, []);
      assert.equal(nt.photoEvidenceCount, 0);
    }

    for (const ot of happyBody.oldTickets) {
      assert.equal(ot.statusWOAgent, 'Reschedule');
      assert.equal(ot.ticketResult, 'Closed');
      assert.equal(ot.isRescheduledSuperseded, true);
      assert.ok(ot.rescheduledToWoId);
    }

    // SSE broadcasts fired (3 INSERT + 3 UPDATE)
    const inserts = realtimeEvents.filter(e => e.table === 'work_orders' && e.eventType === 'INSERT');
    const updates = realtimeEvents.filter(e => e.table === 'work_orders' && e.eventType === 'UPDATE');
    assert.equal(inserts.length, 3);
    assert.equal(updates.length, 3);

    // Audit log written for consolidated batch
    const bulkAudit = db.auditLogs.find((a: any) => a.action === 'Overdue WO Bulk Rescheduled');
    assert.ok(bulkAudit, 'Consolidated bulk audit log must exist');

    // Old WOs exited Overdue queue; new WOs are unassigned in today's tickets (not assigned to old installer)
    const overdueAfterRes = await reqJson('/api/work-orders/overdue', dispToken);
    const overdueAfterBody = await overdueAfterRes.json();
    const overdueIds = new Set((overdueAfterBody.tickets || []).map((t: any) => t.id));
    assert.equal(overdueIds.has(woBulk1.id), false);
    assert.equal(overdueIds.has(woBulk2.id), false);
    assert.equal(overdueIds.has(woBulk3.id), false);

    const instTicketsAfter = await (await reqJson('/api/tickets', instToken)).json();
    const instIds = new Set((instTicketsAfter.tickets || []).map((t: any) => t.id));
    for (const nt of happyBody.newTickets) {
      assert.equal(instIds.has(nt.id), false, 'Unassigned rescheduled WO must NOT be visible to old Installer');
    }

    // 5. Idempotent replay with same idempotencyKey returns cached result & zero extra tickets
    const countAfterHappy = db.tickets.length;
    const replayRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: [woBulk1.id, woBulk2.id, woBulk3.id],
        appointmentDate: '2026-11-27',
        idempotencyKey: bulkIdemKey
      })
    });
    assert.equal(replayRes.status, 200);
    const replayBody = await replayRes.json();
    assert.equal(replayBody.idempotent, true);
    assert.equal(db.tickets.length, countAfterHappy);

    // 6. Partial Failure & Compensating Rollback (mix eligible + ineligible + missing + rollback fail)
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    const countBeforePartial = db.tickets.length;
    try {
      const partialRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: [
            woBulkKeepSlot.id,
            woBulkCheckIn.id,
            woBulkClosed.id,
            woBulkSuperseded.id,
            'non-existent-id-999',
            woBulkRollback.id
          ],
          appointmentDate: '2026-11-28',
          __testForceOldUpdateFailureTicketIds: [woBulkRollback.id]
        })
      });
      assert.equal(partialRes.status, 200);
      const partialBody = await partialRes.json();
      assert.equal(partialBody.success, false);
      assert.equal(partialBody.allSucceeded, false);
      assert.equal(partialBody.partialSuccess, true);
      assert.equal(partialBody.totalSelected, 6);
      assert.equal(partialBody.succeededCount, 1);
      assert.equal(partialBody.ineligibleCount, 3);
      assert.equal(partialBody.failedCount, 2);

      // Only 1 new WO was created (woBulkKeepSlot), and it kept its original slotTime!
      assert.equal(db.tickets.length, countBeforePartial + 1);
      assert.equal(partialBody.newTickets[0].slotTime, '13:00 - 15:00 WIB');

      // Rollback WO left completely untouched
      const rollbackAfter = db.tickets.find((t: any) => t.id === woBulkRollback.id);
      assert.equal(rollbackAfter.appointmentDate, '2026-11-25');
      assert.equal(rollbackAfter.statusWOAgent, 'Pending');
      assert.equal(rollbackAfter.rescheduledToWoId, undefined);

      // Verify per-item codes
      const byId = new Map(partialBody.results.map((r: any) => [r.ticketId, r]));
      assert.equal((byId.get(woBulkKeepSlot.id) as any).status, 'succeeded');
      assert.equal((byId.get(woBulkCheckIn.id) as any).status, 'ineligible');
      assert.equal((byId.get(woBulkCheckIn.id) as any).code, 'WO_ACTIVE_CHECKIN');
      assert.equal((byId.get(woBulkClosed.id) as any).status, 'ineligible');
      assert.equal((byId.get(woBulkClosed.id) as any).code, 'WO_ALREADY_COMPLETED');
      assert.equal((byId.get(woBulkSuperseded.id) as any).status, 'ineligible');
      assert.equal((byId.get(woBulkSuperseded.id) as any).code, 'WO_ALREADY_RESCHEDULED');
      assert.equal((byId.get('non-existent-id-999') as any).status, 'failed');
      assert.equal((byId.get('non-existent-id-999') as any).code, 'NOT_FOUND');
      assert.equal((byId.get(woBulkRollback.id) as any).status, 'failed');
      assert.equal((byId.get(woBulkRollback.id) as any).code, 'RESCHEDULE_TRANSACTION_FAILED');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }

    // 7. All Fail Batch -> zero new WOs created
    const countBeforeAllFail = db.tickets.length;
    const allFailRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: [woBulkCheckIn.id, woBulkClosed.id],
        appointmentDate: '2026-11-28'
      })
    });
    assert.equal(allFailRes.status, 200);
    const allFailBody = await allFailRes.json();
    assert.equal(allFailBody.success, false);
    assert.equal(allFailBody.allSucceeded, false);
    assert.equal(allFailBody.partialSuccess, false);
    assert.equal(allFailBody.succeededCount, 0);
    assert.equal(allFailBody.ineligibleCount, 2);
    assert.equal(db.tickets.length, countBeforeAllFail);

    // 8. Concurrent Double-Submit Race Guard -> creates exactly 1 replacement WO
    const countBeforeRace = db.tickets.length;
    const [race1, race2] = await Promise.all([
      reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
        method: 'POST',
        body: JSON.stringify({ ticketIds: [woBulkRace.id], appointmentDate: '2026-11-27' })
      }),
      reqJson('/api/work-orders/bulk-reschedule-appointment', dispToken, {
        method: 'POST',
        body: JSON.stringify({ ticketIds: [woBulkRace.id], appointmentDate: '2026-11-27' })
      })
    ]);
    const r1Body = await race1.json();
    const r2Body = await race2.json();
    assert.equal(r1Body.succeededCount + r2Body.succeededCount, 1, 'Concurrent race must allow exactly 1 success');
    assert.equal(db.tickets.length, countBeforeRace + 1);

    // 9. Leader RBAC & Scope Enforcement
    // 9a. Without edit_wo_data/manage_leader_schedule, Leader is denied (403)
    const ldrDeniedRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', ldrSameToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: [woBulkSameScopeForLeader.id],
        appointmentDate: '2026-11-28'
      })
    });
    assert.equal(ldrDeniedRes.status, 403);
    assert.equal((await ldrDeniedRes.json()).code, 'DYNAMIC_PERMISSION_DENIED');

    // 9b. When Leader is granted manage_leader_schedule, own contractor succeeds, cross-contractor blocked as FORBIDDEN_SCOPE
    db.appSettings = {
      ...(db.appSettings || {}),
      role_permissions: {
        leader: ['login', 'view_contractor_wo', 'assign_technician', 'manage_leader_schedule']
      }
    };
    invalidateGlobalConfigCache('role_permissions');

    const ldrScopeRes = await reqJson('/api/work-orders/bulk-reschedule-appointment', ldrSameToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: [woBulkSameScopeForLeader.id, woBulkOtherScope.id],
        appointmentDate: '2026-11-28'
      })
    });
    assert.equal(ldrScopeRes.status, 200);
    const ldrScopeBody = await ldrScopeRes.json();
    assert.equal(ldrScopeBody.succeededCount, 1);
    assert.equal(ldrScopeBody.ineligibleCount, 1);
    assert.equal(ldrScopeBody.partialSuccess, true);
    const crossItem = ldrScopeBody.results.find((r: any) => r.ticketId === woBulkOtherScope.id);
    assert.equal(crossItem.code, 'FORBIDDEN_SCOPE');
    const crossUntouched = db.tickets.find((t: any) => t.id === woBulkOtherScope.id);
    assert.equal(crossUntouched.appointmentDate, '2026-11-25');
    assert.equal(crossUntouched.statusWOAgent, 'Pending');

    delete db.appSettings.role_permissions;
    invalidateGlobalConfigCache('role_permissions');

    // 10. Static Source Verification for UI & Service
    const overdueViewSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/tickets/OverdueWorkOrdersView.tsx'),
      'utf-8'
    );
    for (const marker of [
      'overdue-select-all-checkbox',
      'overdue-select-all-mobile',
      'overdue-bulk-selection-toolbar',
      'overdue-bulk-reschedule-open',
      'overdue-bulk-date-input',
      'overdue-bulk-slot-select',
      'overdue-bulk-reschedule-submit',
      'overdue-bulk-result-body',
      'Reschedule (Buat WO Baru)',
      'Konfirmasi Reschedule',
      'Tanpa Installer (Unassigned)',
      'Reschedule akan membuat Work Order baru tanpa assignment Installer. WO lama tetap disimpan sebagai histori dan tidak dihapus.'
    ]) {
      assert.ok(overdueViewSrc.includes(marker), `OverdueWorkOrdersView.tsx missing marker: ${marker}`);
    }

    const supabaseDbSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/supabaseDb.ts'), 'utf-8');
    assert.ok(supabaseDbSrc.includes('bulkRescheduleWorkOrderAppointments'));
    assert.ok(supabaseDbSrc.includes('/api/work-orders/bulk-reschedule-appointment'));
  } finally {
    try {
      if (realtimeBusRef) {
        realtimeBusRef.off('change', onRealtimeChange);
      }
      if (server) {
        server.closeAllConnections?.();
        await new Promise<void>(resolve => server!.close(() => resolve()));
      }
    } finally {
      if (dbRef && snapshot) {
        dbRef.tickets = snapshot.tickets;
        dbRef.users = snapshot.users;
        dbRef.auditLogs = snapshot.auditLogs;
        dbRef.ticketMessages = snapshot.ticketMessages;
        dbRef.assignmentHistory = snapshot.assignmentHistory;
        if (snapshot.hasRescheduleJobs) dbRef.rescheduleJobs = snapshot.rescheduleJobs;
        else delete dbRef.rescheduleJobs;
        if (snapshot.hasBulkOpStore) dbRef.bulkOpStore = snapshot.bulkOpStore;
        else delete dbRef.bulkOpStore;
        if (snapshot.hasSessions) dbRef.sessions = snapshot.sessionsField;
        else delete dbRef.sessions;
        if (dbRef.appSettings) {
          if (snapshot.hasRolePermissions) dbRef.appSettings.role_permissions = snapshot.rolePermissions;
          else delete dbRef.appSettings.role_permissions;
        }
      }
      if (sessionsRef && snapshot) {
        sessionsRef.length = 0;
        sessionsRef.push(...snapshot.sessions);
      }
      invalidateCacheRef?.('role_permissions');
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
      hashFile(dataFile),
      operationalHashBefore,
      'Operational data/morajaws_database.json MUST remain untouched by bulk reschedule test'
    );
  }
});
