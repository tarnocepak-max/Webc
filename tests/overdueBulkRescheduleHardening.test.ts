import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { resetSupabaseBackendClientForTesting } from '../server/supabaseClient.ts';
import {
  parseImportAppointmentDateStrict,
  parseOverdueExportWorksheetRows
} from '../src/utils/overdueImportHelpers.ts';

test('Strict import date parser handles Excel serials, ISO, named months, unambiguous DD/MM, and rejects ambiguous/invalid values', () => {
  // Excel serial number 46353 == 2026-11-27 (exact calendar date without timezone drift)
  const serialRes = parseImportAppointmentDateStrict(46353);
  assert.equal(serialRes.valid, true);
  assert.equal(serialRes.date, '2026-11-27');
  assert.equal(serialRes.formatDetected, 'excel_serial_number');

  // Numeric string serial
  const serialStrRes = parseImportAppointmentDateStrict('46354');
  assert.equal(serialStrRes.valid, true);
  assert.equal(serialStrRes.date, '2026-11-28');

  // YYYY-MM-DD
  const isoRes = parseImportAppointmentDateStrict('2026-12-03');
  assert.equal(isoRes.valid, true);
  assert.equal(isoRes.date, '2026-12-03');

  // Named Indonesian & English months
  assert.equal(parseImportAppointmentDateStrict('27 Nov 2026').date, '2026-11-27');
  assert.equal(parseImportAppointmentDateStrict('05 Des 2026').date, '2026-12-05');
  assert.equal(parseImportAppointmentDateStrict('15-Januari-2027').date, '2027-01-15');

  // Unambiguous DD/MM/YYYY (day > 12)
  const ddmmyyyy = parseImportAppointmentDateStrict('27/11/2026');
  assert.equal(ddmmyyyy.valid, true);
  assert.equal(ddmmyyyy.date, '2026-11-27');

  // Same day & month
  const sameDayMonth = parseImportAppointmentDateStrict('12/12/2026');
  assert.equal(sameDayMonth.valid, true);
  assert.equal(sameDayMonth.date, '2026-12-12');

  // Reject ambiguous DD/MM vs MM/DD (both <= 12 or MM/DD with day > 12)
  const amb1 = parseImportAppointmentDateStrict('04/05/2026');
  assert.equal(amb1.valid, false);
  assert.equal(amb1.isAmbiguous, true);

  const amb2 = parseImportAppointmentDateStrict('05/25/2026');
  assert.equal(amb2.valid, false);
  assert.equal(amb2.isAmbiguous, true);

  // Reject invalid calendar dates
  const badFeb = parseImportAppointmentDateStrict('2026-02-30');
  assert.equal(badFeb.valid, false);
  assert.equal(badFeb.isEmpty, false);

  // Reject empty & placeholders
  for (const emptyVal of ['', '   ', '-', null, undefined, 'Kosong / Invalid']) {
    const emptyRes = parseImportAppointmentDateStrict(emptyVal);
    assert.equal(emptyRes.valid, false);
    assert.equal(emptyRes.isEmpty, true);
  }
});

test('parseOverdueExportWorksheetRows supports exported 13-column XLSX round-trip, reordered columns, and New Appointment Date override', () => {
  // Workbook 1: Standard Overdue Export columns (Superadmin edits Appointment Date directly) + reordered columns + blank trailing row
  const exportedSheetRows = [
    {
      No: 1,
      'WO Number': 'WO-EXP-001',
      'Customer ID': 'CUST-101',
      'Customer Name': 'Budi Santoso',
      'Customer Phone': '0812345001',
      Address: 'Jl. Merdeka 1',
      Area: 'Jakarta Selatan',
      Contractor: 'PT Mitra A',
      'Appointment Date': '2026-11-29',
      'Slot Time': '09:00 - 11:00 WIB',
      'Status WO': 'Pending',
      'Status Installer': 'Assigned',
      Installer: 'Teknisi 1',
      'Days Overdue': 3
    },
    {
      // Reordered + Excel serial date in Appointment Date
      'Appointment Date': 46356, // 2026-11-30
      'Customer Name': 'Siti Aminah',
      'WO Number': 'WO-EXP-002',
      'Customer ID': 'CUST-102'
    },
    {
      // Blank row should be ignored
      'WO Number': '',
      'Appointment Date': ''
    }
  ];

  const wb1 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb1, XLSX.utils.json_to_sheet(exportedSheetRows), 'Overdue_WO');
  const buf1 = XLSX.write(wb1, { type: 'buffer', bookType: 'xlsx' });
  const reread1 = XLSX.read(buf1, { type: 'buffer', cellDates: false });
  const rawJson1 = XLSX.utils.sheet_to_json<Record<string, any>>(reread1.Sheets[reread1.SheetNames[0]], {
    defval: '',
    raw: true
  });

  const parsed1 = parseOverdueExportWorksheetRows(rawJson1);
  assert.equal(parsed1.detectedColumns.hasWoNumber, true);
  assert.equal(parsed1.detectedColumns.hasAppointmentDate, true);
  assert.equal(parsed1.detectedColumns.hasExplicitNewDate, false);
  assert.equal(parsed1.rows.length, 2);

  assert.equal(parsed1.rows[0].woNumber, 'WO-EXP-001');
  assert.equal(parsed1.rows[0].customerId, 'CUST-101');
  assert.equal(parseImportAppointmentDateStrict(parsed1.rows[0].newAppointmentDateRaw).date, '2026-11-29');

  assert.equal(parsed1.rows[1].woNumber, 'WO-EXP-002');
  assert.equal(parseImportAppointmentDateStrict(parsed1.rows[1].newAppointmentDateRaw).date, '2026-11-30');

  // Workbook 2: Sheet with explicit New Appointment Date column overriding Appointment Date
  const overrideSheetRows = [
    {
      'WO Number': 'WO-EXP-003',
      'Customer ID': 'CUST-103',
      'Appointment Date': '2026-11-24',
      'New Appointment Date': '2026-12-01',
      'Slot Time': '13:00 - 15:00 WIB',
      Reason: 'Permintaan pelanggan'
    }
  ];
  const wb2 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb2, XLSX.utils.json_to_sheet(overrideSheetRows), 'Overdue_WO');
  const buf2 = XLSX.write(wb2, { type: 'buffer', bookType: 'xlsx' });
  const reread2 = XLSX.read(buf2, { type: 'buffer', cellDates: false });
  const rawJson2 = XLSX.utils.sheet_to_json<Record<string, any>>(reread2.Sheets[reread2.SheetNames[0]], {
    defval: '',
    raw: true
  });

  const parsed2 = parseOverdueExportWorksheetRows(rawJson2);
  assert.equal(parsed2.detectedColumns.hasExplicitNewDate, true);
  assert.equal(parsed2.rows.length, 1);
  assert.equal(parsed2.rows[0].woNumber, 'WO-EXP-003');
  assert.equal(parsed2.rows[0].oldAppointmentDateRaw, '2026-11-24');
  assert.equal(parseImportAppointmentDateStrict(parsed2.rows[0].newAppointmentDateRaw).date, '2026-12-01');
  assert.equal(parsed2.rows[0].slotTime, '13:00 - 15:00 WIB');
  assert.equal(parsed2.rows[0].reason, 'Permintaan pelanggan');
});

function cloneSnapshot<T>(value: T): T {
  if (value === undefined) return undefined as T;
  return JSON.parse(JSON.stringify(value));
}

function captureEnvSnapshot(keys: string[]): Record<string, string | undefined> {
  const snap: Record<string, string | undefined> = {};
  for (const k of keys) {
    snap[k] = process.env[k];
  }
  return snap;
}

function restoreEnvSnapshot(snap: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(snap)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

interface HardeningDbSnapshot {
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
}

function snapshotDbState(db: any, serverSessions: any[]): HardeningDbSnapshot {
  const hasRolePermissions = Boolean(
    db.appSettings && Object.prototype.hasOwnProperty.call(db.appSettings, 'role_permissions')
  );
  return {
    tickets: cloneSnapshot(db.tickets || []),
    users: cloneSnapshot(db.users || []),
    auditLogs: cloneSnapshot(db.auditLogs || []),
    ticketMessages: cloneSnapshot(db.ticketMessages || []),
    assignmentHistory: cloneSnapshot(db.assignmentHistory || []),
    hasRescheduleJobs: Object.prototype.hasOwnProperty.call(db, 'rescheduleJobs'),
    rescheduleJobs: cloneSnapshot(db.rescheduleJobs),
    hasBulkOpStore: Object.prototype.hasOwnProperty.call(db, 'bulkOpStore'),
    bulkOpStore: cloneSnapshot(db.bulkOpStore),
    hasRolePermissions,
    rolePermissions: hasRolePermissions ? cloneSnapshot(db.appSettings.role_permissions) : undefined,
    hasSessions: Object.prototype.hasOwnProperty.call(db, 'sessions'),
    sessionsField: cloneSnapshot(db.sessions),
    sessions: cloneSnapshot(serverSessions || [])
  };
}

function resetDbStateForTest(db: any, serverSessions: any[], invalidateGlobalConfigCache: (k?: string) => void) {
  db.tickets = [];
  db.users = [];
  db.auditLogs = [];
  db.ticketMessages = [];
  db.assignmentHistory = [];
  db.rescheduleJobs = [];
  db.bulkOpStore = { jobs: {}, batches: {}, items: {} };
  serverSessions.length = 0;
  if (db.appSettings) {
    delete db.appSettings.role_permissions;
  }
  invalidateGlobalConfigCache('role_permissions');
}

function restoreDbState(
  db: any,
  serverSessions: any[],
  snapshot: HardeningDbSnapshot,
  invalidateGlobalConfigCache: (k?: string) => void
) {
  db.tickets = snapshot.tickets;
  db.users = snapshot.users;
  db.auditLogs = snapshot.auditLogs;
  db.ticketMessages = snapshot.ticketMessages;
  db.assignmentHistory = snapshot.assignmentHistory;
  if (snapshot.hasRescheduleJobs) {
    db.rescheduleJobs = snapshot.rescheduleJobs;
  } else {
    delete db.rescheduleJobs;
  }
  if (snapshot.hasBulkOpStore) {
    db.bulkOpStore = snapshot.bulkOpStore;
  } else {
    delete db.bulkOpStore;
  }
  if (snapshot.hasSessions) {
    db.sessions = snapshot.sessionsField;
  } else {
    delete db.sessions;
  }
  if (db.appSettings) {
    if (snapshot.hasRolePermissions) {
      db.appSettings.role_permissions = snapshot.rolePermissions;
    } else {
      delete db.appSettings.role_permissions;
    }
  }
  serverSessions.length = 0;
  serverSessions.push(...snapshot.sessions);
  invalidateGlobalConfigCache('role_permissions');
}

const ISOLATED_ENV_KEYS = [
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

function applyIsolatedLocalEnv(tempDbFile: string) {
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
}

function hashFileIfExists(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

test('Async Chunked Bulk Reschedule Jobs & Superadmin Overdue Import E2E (checkpoints, 504 reconciliation, retry-failed, RBAC, mixed validation)', async () => {
  const envSnapshot = captureEnvSnapshot(ISOLATED_ENV_KEYS);
  const dataFile = path.resolve('data/morajaws_database.json');
  const operationalHashBefore = hashFileIfExists(dataFile);

  let tempDbDir: string | null = null;
  let server: http.Server | null = null;
  let dbRef: any = null;
  let sessionsRef: any[] | null = null;
  let invalidateCacheRef: ((k?: string) => void) | null = null;
  let dbSnapshot: HardeningDbSnapshot | null = null;

  try {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morajaws-hardening-e2e-'));
    const tempDbFile = path.join(tempDbDir, 'test_db.json');

    applyIsolatedLocalEnv(tempDbFile);
    resetSupabaseBackendClientForTesting();

    const {
      createExpressApp,
      db,
      SERVER_SESSIONS,
      invalidateGlobalConfigCache
    } = await import('../server.ts');

    dbRef = db;
    sessionsRef = SERVER_SESSIONS;
    invalidateCacheRef = invalidateGlobalConfigCache;
    dbSnapshot = snapshotDbState(db, SERVER_SESSIONS);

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

    resetDbStateForTest(db, SERVER_SESSIONS, invalidateGlobalConfigCache);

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

  const superAdmin = mkUser('u-sa-hard', 'Superadmin Ops', 'super_admin');
  const dispatchUser = mkUser('u-disp-hard', 'Dispatch Ops', 'dispatch');
  const dispatchOther = mkUser('u-disp-other', 'Dispatch Other', 'dispatch');
  const leaderA = mkUser('u-ldr-hard-a', 'Leader Mitra A', 'leader', {
    contractor: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan'
  });
  const installerA = mkUser('u-inst-hard-a', 'Teknisi Lapangan', 'installer', {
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
  const dispOtherToken = makeToken(dispatchOther);
  const ldrToken = makeToken(leaderA);
  const instToken = makeToken(installerA);

  const mkTicket = (overrides: Record<string, any>): Record<string, any> => ({
    id: `wo-${crypto.randomBytes(4).toString('hex')}`,
    woNumber: `WO-HRD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    idCustomer: 'CUST-8800',
    customerId: 'CUST-8800',
    customerName: 'Pelanggan Hardening',
    customerPhone: '081299988800',
    address: 'Jl. Gatot Subroto No. 1',
    contactorName: 'PT Mitra A',
    contractorName: 'PT Mitra A',
    contractorId: 'c-mitra-a',
    area: 'Jakarta Selatan',
    leaderName: leaderA.name,
    installerId: installerA.id,
    installerUserId: installerA.id,
    installerName: installerA.name,
    appointmentDate: '2026-11-25',
    slotTime: '09:00 - 11:00 WIB',
    statusWOAgent: 'Pending',
    statusWOInstaller: 'Assigned',
    statusWhatsApp: 'ready',
    oltCode: 'OLT-09',
    fatCode: 'FAT-12',
    plan: 'SuperHome 150Mbps',
    isArchived: false,
    isDeleted: false,
    createdAt: '2026-11-20T05:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
    ...overrides
  });

  const reqJson = (urlPath: string, token: string, init: RequestInit = {}) =>
    fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {})
      }
    });

    // =========================================================================
    // PART A: CHUNKED BULK RESCHEDULE HARDENING
    // =========================================================================
    // 12 overdue WOs processed across 3 chunks (chunkSize = 4)
    const bulk12 = Array.from({ length: 12 }, (_, idx) =>
      mkTicket({
        id: `wo-chunk-${idx + 1}`,
        woNumber: `WO-CHK-${String(idx + 1).padStart(3, '0')}`,
        idCustomer: `CUST-CHK-${idx + 1}`,
        customerId: `CUST-CHK-${idx + 1}`,
        appointmentDate: '2026-11-24'
      })
    );
    db.tickets.push(...bulk12);

    const startRes = await reqJson('/api/work-orders/reschedule-jobs/start', dispToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: bulk12.map(t => t.id),
        appointmentDate: '2026-11-28',
        reason: 'Hardening chunk test',
        chunkSize: 4,
        idempotencyKey: 'idem-job-12'
      })
    });
    assert.equal(startRes.status, 200);
    const startBody = await startRes.json();
    assert.equal(startBody.success, true);
    assert.equal(startBody.reused, false);
    const job12 = startBody.job;
    assert.equal(job12.status, 'QUEUED');
    assert.equal(job12.totalItems, 12);
    assert.equal(job12.chunkSize, 4);
    assert.equal(job12.progressPercent, 0);

    // Duplicate start with same idempotencyKey returns reused=true and does NOT create second job
    const dupStartRes = await reqJson('/api/work-orders/reschedule-jobs/start', dispToken, {
      method: 'POST',
      body: JSON.stringify({
        ticketIds: bulk12.map(t => t.id),
        appointmentDate: '2026-11-28',
        reason: 'Hardening chunk test',
        chunkSize: 4,
        idempotencyKey: 'idem-job-12'
      })
    });
    assert.equal(dupStartRes.status, 200);
    const dupStartBody = await dupStartRes.json();
    assert.equal(dupStartBody.reused, true);
    assert.equal(dupStartBody.job.jobId, job12.jobId);

    // Active job list shows job12 for dispatchUser, NOT for dispatchOther (and forbidden 403 on direct get)
    const activeList = await (await reqJson('/api/work-orders/reschedule-jobs/active', dispToken)).json();
    assert.ok(activeList.jobs.some((j: any) => j.jobId === job12.jobId));

    const otherGet = await reqJson(`/api/work-orders/reschedule-jobs/${job12.jobId}`, dispOtherToken);
    assert.equal(otherGet.status, 403);
    assert.equal((await otherGet.json()).code, 'FORBIDDEN_JOB_ACCESS');

    // Step 1/3 -> 4 processed
    const step1 = await (await reqJson(`/api/work-orders/reschedule-jobs/${job12.jobId}/step`, dispToken, { method: 'POST', body: '{}' })).json();
    assert.equal(step1.inProgress, true);
    assert.equal(step1.job.status, 'PROCESSING');
    assert.equal(step1.job.processedCount, 4);
    assert.equal(step1.job.succeededCount, 4);
    assert.equal(step1.job.progressPercent, 33);
    assert.equal(step1.chunkNewTickets.length, 4);

    // Step 2/3 -> 8 processed
    const step2 = await (await reqJson(`/api/work-orders/reschedule-jobs/${job12.jobId}/step`, dispToken, { method: 'POST', body: '{}' })).json();
    assert.equal(step2.inProgress, true);
    assert.equal(step2.job.status, 'PROCESSING');
    assert.equal(step2.job.processedCount, 8);
    assert.equal(step2.job.succeededCount, 8);
    assert.equal(step2.job.progressPercent, 67);

    // Step 3/3 -> 12 processed, COMPLETED
    const step3 = await (await reqJson(`/api/work-orders/reschedule-jobs/${job12.jobId}/step`, dispToken, { method: 'POST', body: '{}' })).json();
    assert.equal(step3.inProgress, false);
    assert.equal(step3.job.status, 'COMPLETED');
    assert.equal(step3.job.processedCount, 12);
    assert.equal(step3.job.succeededCount, 12);
    assert.equal(step3.job.progressPercent, 100);
    assert.equal(step3.job.auditLogged, true);

    // Calling step again after COMPLETED is a safe no-op with zero extra WOs
    const totalTicketsBeforeNoop = db.tickets.length;
    const stepNoop = await (await reqJson(`/api/work-orders/reschedule-jobs/${job12.jobId}/step`, dispToken, { method: 'POST', body: '{}' })).json();
    assert.equal(stepNoop.inProgress, false);
    assert.equal(stepNoop.chunkNewTickets.length, 0);
    assert.equal(db.tickets.length, totalTicketsBeforeNoop);

    // =========================================================================
    // PART B: MID-CHUNK 504 RECONCILIATION (NEVER DOUBLE-CREATE OR MISMARK INELIGIBLE)
    // =========================================================================
    const woReconcile1 = mkTicket({
      id: 'wo-rec-1',
      woNumber: 'WO-REC-001',
      appointmentDate: '2026-11-24'
    });
    const woReconcile2 = mkTicket({
      id: 'wo-rec-2',
      woNumber: 'WO-REC-002',
      appointmentDate: '2026-11-24'
    });
    db.tickets.push(woReconcile1, woReconcile2);

    const recStart = await (
      await reqJson('/api/work-orders/reschedule-jobs/start', dispToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: [woReconcile1.id, woReconcile2.id],
          appointmentDate: '2026-11-29',
          chunkSize: 5
        })
      })
    ).json();
    const recJobId = recStart.job.jobId;

    // Simulate woReconcile1 having succeeded right before a gateway 504 timeout (job cursor was still at 0)
    const simulatedRepl = mkTicket({
      id: 'wo-rec-1-repl',
      woNumber: 'WO-REC-001-RS1',
      appointmentDate: '2026-11-29',
      statusWOInstaller: 'Unassigned',
      installerName: undefined,
      installerId: undefined,
      installerUserId: undefined,
      rescheduledFromWoId: woReconcile1.id,
      rescheduledFromWoNumber: woReconcile1.woNumber,
      additionalFields: { rescheduleJobId: recJobId }
    });
    db.tickets.push(simulatedRepl);
    woReconcile1.rescheduledToWoId = simulatedRepl.id;
    woReconcile1.rescheduledToWoNumber = simulatedRepl.woNumber;
    woReconcile1.isRescheduledSuperseded = true;
    woReconcile1.statusWOAgent = 'Reschedule';
    woReconcile1.ticketResult = 'Closed';

    const countBeforeReconcileStep = db.tickets.length;
    const recStep = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${recJobId}/step`, dispToken, {
        method: 'POST',
        body: '{}'
      })
    ).json();
    assert.equal(recStep.job.status, 'COMPLETED');
    assert.equal(recStep.job.succeededCount, 2);
    assert.equal(recStep.job.ineligibleCount, 0);
    // Only woReconcile2 created a new ticket; woReconcile1 was reconciled cleanly without duplicating!
    assert.equal(db.tickets.length, countBeforeReconcileStep + 1);
    const rec1Result = recStep.job.results.find((r: any) => r.ticketId === woReconcile1.id);
    assert.equal(rec1Result.status, 'succeeded');
    assert.equal(rec1Result.idempotent, true);
    assert.equal(rec1Result.newWoId, simulatedRepl.id);

    // =========================================================================
    // PART C: PARTIAL FAILURE & RETRY FAILED ONLY
    // =========================================================================
    const woOkForRetryTest = mkTicket({ id: 'wo-pf-ok', woNumber: 'WO-PF-OK', appointmentDate: '2026-11-24' });
    const woFailForRetryTest = mkTicket({ id: 'wo-pf-fail', woNumber: 'WO-PF-FAIL', appointmentDate: '2026-11-24' });
    const woIneligForRetryTest = mkTicket({
      id: 'wo-pf-inelig',
      woNumber: 'WO-PF-INELIG',
      statusWOAgent: 'Done',
      ticketResult: 'Closed'
    });
    db.tickets.push(woOkForRetryTest, woFailForRetryTest, woIneligForRetryTest);

    const pfStart = await (
      await reqJson('/api/work-orders/reschedule-jobs/start', dispToken, {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: [woOkForRetryTest.id, woFailForRetryTest.id, woIneligForRetryTest.id],
          appointmentDate: '2026-11-29',
          chunkSize: 10
        })
      })
    ).json();
    const pfJobId = pfStart.job.jobId;

    const pfStep = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${pfJobId}/step`, dispToken, {
        method: 'POST',
        body: JSON.stringify({
          __testForceOldUpdateFailureTicketIds: [woFailForRetryTest.id]
        })
      })
    ).json();

    assert.equal(pfStep.job.status, 'PARTIAL_FAILED');
    assert.equal(pfStep.job.succeededCount, 1);
    assert.equal(pfStep.job.failedCount, 1);
    assert.equal(pfStep.job.ineligibleCount, 1);

    // Retry Failed Only -> creates child job containing ONLY woFailForRetryTest
    const retryStartRes = await reqJson(`/api/work-orders/reschedule-jobs/${pfJobId}/retry-failed`, dispToken, {
      method: 'POST',
      body: '{}'
    });
    assert.equal(retryStartRes.status, 200);
    const retryStartBody = await retryStartRes.json();
    assert.equal(retryStartBody.job.parentJobId, pfJobId);
    assert.equal(retryStartBody.job.totalItems, 1);
    assert.equal(retryStartBody.job.items[0].ticketId, woFailForRetryTest.id);

    const retryStep = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${retryStartBody.job.jobId}/step`, dispToken, {
        method: 'POST',
        body: '{}'
      })
    ).json();
    assert.equal(retryStep.job.status, 'COMPLETED');
    assert.equal(retryStep.job.succeededCount, 1);

    // =========================================================================
    // PART D: SUPERADMIN OVERDUE IMPORT RESCHEDULE (RBAC, PREVIEW, MIXED VALIDATION, MULTI-CHUNK XLSX EXECUTION)
    // =========================================================================
    // 1. Strict RBAC: Dispatch, Leader, Installer MUST receive 403 FORBIDDEN_ROLE on preview & start
    for (const nonSaToken of [dispToken, ldrToken, instToken]) {
      const pForb = await reqJson('/api/work-orders/overdue-import/preview', nonSaToken, {
        method: 'POST',
        body: JSON.stringify({ rows: [{ rowNumber: 2, woNumber: 'WO-ANY', newAppointmentDateRaw: '2026-11-29' }] })
      });
      assert.equal(pForb.status, 403);
      assert.equal((await pForb.json()).code, 'FORBIDDEN_ROLE');

      const sForb = await reqJson('/api/work-orders/overdue-import/start', nonSaToken, {
        method: 'POST',
        body: JSON.stringify({ rows: [{ rowNumber: 2, woNumber: 'WO-ANY', newAppointmentDateRaw: '2026-11-29' }] })
      });
      assert.equal(sForb.status, 403);
      assert.equal((await sForb.json()).code, 'FORBIDDEN_ROLE');
    }

    // 2. Seed WOs covering EVERY validation scenario + 12 valid import overdue WOs
    const importValidWos = Array.from({ length: 12 }, (_, idx) =>
      mkTicket({
        id: `wo-imp-valid-${idx + 1}`,
        woNumber: `WO-IMP-${String(idx + 1).padStart(3, '0')}`,
        idCustomer: `CUST-IMP-${idx + 1}`,
        customerId: `CUST-IMP-${idx + 1}`,
        appointmentDate: '2026-11-23'
      })
    );
    const woImpNoChange = mkTicket({
      id: 'wo-imp-nochange',
      woNumber: 'WO-IMP-NOCHG',
      idCustomer: 'CUST-NOCHG',
      customerId: 'CUST-NOCHG',
      appointmentDate: '2026-11-24'
    });
    const woImpToday = mkTicket({
      id: 'wo-imp-today',
      woNumber: 'WO-IMP-TODAY',
      idCustomer: 'CUST-TODAY',
      customerId: 'CUST-TODAY',
      appointmentDate: '2026-11-27' // Today WIB
    });
    const woImpClosed = mkTicket({
      id: 'wo-imp-closed',
      woNumber: 'WO-IMP-CLOSED',
      idCustomer: 'CUST-CLOSED',
      customerId: 'CUST-CLOSED',
      appointmentDate: '2026-11-22',
      statusWOAgent: 'Done',
      ticketResult: 'Closed'
    });
    const woImpCheckIn = mkTicket({
      id: 'wo-imp-checkin',
      woNumber: 'WO-IMP-CHECKIN',
      idCustomer: 'CUST-CHECKIN',
      customerId: 'CUST-CHECKIN',
      appointmentDate: '2026-11-22',
      checkInAt: '2026-11-26T08:00:00.000Z',
      statusWOInstaller: 'PROGRESS'
    });
    const woImpMismatch = mkTicket({
      id: 'wo-imp-mismatch',
      woNumber: 'WO-IMP-MISMATCH',
      idCustomer: 'CUST-REAL-999',
      customerId: 'CUST-REAL-999',
      appointmentDate: '2026-11-22'
    });
    const woImpDupTarget = mkTicket({
      id: 'wo-imp-dup',
      woNumber: 'WO-IMP-DUP',
      idCustomer: 'CUST-DUP',
      customerId: 'CUST-DUP',
      appointmentDate: '2026-11-22'
    });
    const woImpBadDate = mkTicket({
      id: 'wo-imp-baddate',
      woNumber: 'WO-IMP-BADDATE',
      idCustomer: 'CUST-BADDATE',
      customerId: 'CUST-BADDATE',
      appointmentDate: '2026-11-22'
    });
    const woImpProtected = mkTicket({
      id: 'wo_1793825457141_u4bnht',
      woNumber: 'WO-IMP-PROTECTED',
      idCustomer: 'CUST-PROT',
      customerId: 'CUST-PROT',
      appointmentDate: '2026-11-22'
    });

    db.tickets.push(
      ...importValidWos,
      woImpNoChange,
      woImpToday,
      woImpClosed,
      woImpCheckIn,
      woImpMismatch,
      woImpDupTarget,
      woImpBadDate,
      woImpProtected
    );

    // Build real Excel (.xlsx) workbook simulating Superadmin editing the exported Overdue file
    const excelExportRows: Array<Record<string, any>> = [
      ...importValidWos.map((w, idx) => ({
        No: idx + 1,
        'WO Number': w.woNumber,
        'Customer ID': w.customerId,
        'Customer Name': w.customerName,
        'Appointment Date': idx % 2 === 0 ? `2026-12-${String((idx % 5) + 1).padStart(2, '0')}` : 46358 + idx, // mix ISO & Excel serial dates
        'Slot Time': idx === 0 ? '13:00 - 15:00 WIB' : w.slotTime
      })),
      { 'WO Number': 'WO-DOES-NOT-EXIST', 'Customer ID': 'X', 'Appointment Date': '2026-12-02' },
      { 'WO Number': woImpDupTarget.woNumber, 'Customer ID': 'CUST-DUP', 'Appointment Date': '2026-12-02' },
      { 'WO Number': woImpDupTarget.woNumber, 'Customer ID': 'CUST-DUP', 'Appointment Date': '2026-12-03' },
      { 'WO Number': woImpNoChange.woNumber, 'Customer ID': 'CUST-NOCHG', 'Appointment Date': '2026-11-24' },
      { 'WO Number': woImpToday.woNumber, 'Customer ID': 'CUST-TODAY', 'Appointment Date': '2026-12-02' },
      { 'WO Number': woImpClosed.woNumber, 'Customer ID': 'CUST-CLOSED', 'Appointment Date': '2026-12-02' },
      { 'WO Number': woImpCheckIn.woNumber, 'Customer ID': 'CUST-CHECKIN', 'Appointment Date': '2026-12-02' },
      { 'WO Number': woImpMismatch.woNumber, 'Customer ID': 'CUST-WRONG-111', 'Appointment Date': '2026-12-02' },
      { 'WO Number': woImpBadDate.woNumber, 'Customer ID': 'CUST-BADDATE', 'Appointment Date': '04/05/2026' }, // Ambiguous DD/MM vs MM/DD
      { 'WO Number': woImpProtected.woNumber, 'Customer ID': 'CUST-PROT', 'Appointment Date': '2026-12-02' }
    ];

    const importWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(importWb, XLSX.utils.json_to_sheet(excelExportRows), 'Overdue_WO');
    const importBuf = XLSX.write(importWb, { type: 'buffer', bookType: 'xlsx' });
    const rereadWb = XLSX.read(importBuf, { type: 'buffer', cellDates: false });
    const rereadJson = XLSX.utils.sheet_to_json<Record<string, any>>(
      rereadWb.Sheets[rereadWb.SheetNames[0]],
      { defval: '', raw: true }
    );
    const parsedImport = parseOverdueExportWorksheetRows(rereadJson);

    // 3. Authoritative Superadmin Preview
    const previewRes = await reqJson('/api/work-orders/overdue-import/preview', saToken, {
      method: 'POST',
      body: JSON.stringify({ fileName: 'overdue_edit_nov.xlsx', rows: parsedImport.rows })
    });
    assert.equal(previewRes.status, 200);
    const previewBody = await previewRes.json();
    assert.equal(previewBody.success, true);
    assert.equal(previewBody.summary.totalRows, 22);
    assert.equal(previewBody.summary.readyCount, 12);
    assert.equal(previewBody.summary.notFoundCount, 1);
    assert.equal(previewBody.summary.duplicateCount, 2);
    assert.equal(previewBody.summary.noChangeCount, 1);
    assert.equal(previewBody.summary.notOverdueCount, 1);
    assert.equal(previewBody.summary.notEligibleCount, 3); // closed + checkin + protected
    assert.equal(previewBody.summary.conflictCount, 1); // customerId mismatch
    assert.equal(previewBody.summary.invalidDateCount, 1); // ambiguous date

    // 4. Execute Superadmin Import Job across 3 chunks (chunkSize: 5 -> 5 + 5 + 2)
    // Inject 1 temporary failure on the 12th WO so we also verify retry-failed on import jobs!
    const startImportRes = await reqJson('/api/work-orders/overdue-import/start', saToken, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'overdue_edit_nov.xlsx',
        rows: parsedImport.rows,
        reason: 'Import jadwal ulang akhir bulan',
        chunkSize: 5,
        idempotencyKey: 'idem-import-sa-1'
      })
    });
    assert.equal(startImportRes.status, 200);
    const startImportBody = await startImportRes.json();
    assert.equal(startImportBody.job.source, 'superadmin_import');
    assert.equal(startImportBody.job.totalItems, 12);
    assert.equal(startImportBody.job.importMeta.skippedOrErrorCount, 10);

    const impJobId = startImportBody.job.jobId;
    const iStep1 = await (await reqJson(`/api/work-orders/reschedule-jobs/${impJobId}/step`, saToken, { method: 'POST', body: '{}' })).json();
    assert.equal(iStep1.inProgress, true);
    assert.equal(iStep1.job.processedCount, 5);

    const iStep2 = await (await reqJson(`/api/work-orders/reschedule-jobs/${impJobId}/step`, saToken, { method: 'POST', body: '{}' })).json();
    assert.equal(iStep2.inProgress, true);
    assert.equal(iStep2.job.processedCount, 10);

    const iStep3 = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${impJobId}/step`, saToken, {
        method: 'POST',
        body: JSON.stringify({ __testForceInsertFailureTicketIds: [importValidWos[11].id] })
      })
    ).json();
    assert.equal(iStep3.inProgress, false);
    assert.equal(iStep3.job.status, 'PARTIAL_FAILED');
    assert.equal(iStep3.job.succeededCount, 11);
    assert.equal(iStep3.job.failedCount, 1);

    // Verify per-row dates and slot overrides on created -RS1 WOs
    const firstNewWo = db.tickets.find((t: any) => t.woNumber === 'WO-IMP-001-RS1');
    assert.ok(firstNewWo);
    assert.equal(firstNewWo.appointmentDate, '2026-12-01');
    assert.equal(firstNewWo.slotTime, '13:00 - 15:00 WIB');
    assert.equal(firstNewWo.statusWOInstaller, 'Unassigned');
    assert.equal(firstNewWo.installerName, undefined);

    const secondNewWo = db.tickets.find((t: any) => t.woNumber === 'WO-IMP-002-RS1');
    assert.ok(secondNewWo);
    // Serial 46358 + 1 = 46359 -> 2026-12-03
    assert.equal(secondNewWo.appointmentDate, '2026-12-03');

    // Old WOs closed as Reschedule/Closed
    const firstOldWo = db.tickets.find((t: any) => t.id === importValidWos[0].id);
    assert.equal(firstOldWo.statusWOAgent, 'Reschedule');
    assert.equal(firstOldWo.ticketResult, 'Closed');
    assert.equal(firstOldWo.isRescheduledSuperseded, true);

    // Retry the 1 failed import WO
    const impRetryStart = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${impJobId}/retry-failed`, saToken, {
        method: 'POST',
        body: '{}'
      })
    ).json();
    assert.equal(impRetryStart.job.totalItems, 1);
    assert.equal(impRetryStart.job.items[0].ticketId, importValidWos[11].id);

    const impRetryStep = await (
      await reqJson(`/api/work-orders/reschedule-jobs/${impRetryStart.job.jobId}/step`, saToken, {
        method: 'POST',
        body: '{}'
      })
    ).json();
    assert.equal(impRetryStep.job.status, 'COMPLETED');
    assert.equal(impRetryStep.job.succeededCount, 1);

    // Verify audit log for Superadmin Import exists
    const importAudit = db.auditLogs.find((a: any) => a.action === 'Overdue WO Import Rescheduled');
    assert.ok(importAudit, 'Consolidated Overdue WO Import Rescheduled audit log must exist');

    // =========================================================================
    // PART E: STATIC UI CONTRACT VERIFICATION
    // =========================================================================
    const overdueViewSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/tickets/OverdueWorkOrdersView.tsx'),
      'utf-8'
    );
    for (const marker of [
      'overdue-import-reschedule-open',
      'overdue-import-file-input',
      'overdue-import-modal-body',
      'overdue-import-execute-btn',
      'overdue-import-export-result-btn',
      'overdue-import-retry-failed-btn',
      'overdue-resumable-job-banner',
      'overdue-bulk-retry-failed-job',
      'overdue-bulk-job-progress',
      'isSuperAdmin &&'
    ]) {
      assert.ok(overdueViewSrc.includes(marker), `OverdueWorkOrdersView.tsx missing marker: ${marker}`);
    }
  } finally {
    try {
      if (server) {
        server.closeAllConnections?.();
        await new Promise<void>(resolve => server!.close(() => resolve()));
      }
    } finally {
      if (dbRef && sessionsRef && dbSnapshot && invalidateCacheRef) {
        restoreDbState(dbRef, sessionsRef, dbSnapshot, invalidateCacheRef);
      }
      resetSupabaseBackendClientForTesting();
      restoreEnvSnapshot(envSnapshot);
      if (tempDbDir) {
        fs.rmSync(tempDbDir, { recursive: true, force: true });
      }
    }
    assert.equal(
      hashFileIfExists(dataFile),
      operationalHashBefore,
      'Operational data/morajaws_database.json MUST remain untouched by isolated E2E test'
    );
  }
});

test('Bulk reschedule idempotency isolation: stale db.bulkOpStore does not leak across runs, same-test duplicate reuses job, and state restores cleanly', async () => {
  const envSnapshot = captureEnvSnapshot(ISOLATED_ENV_KEYS);
  const dataFile = path.resolve('data/morajaws_database.json');
  const operationalHashBefore = hashFileIfExists(dataFile);

  let tempDbDir: string | null = null;
  let dbRef: any = null;
  let sessionsRef: any[] | null = null;
  let invalidateCacheRef: ((k?: string) => void) | null = null;
  let preTestSnapshot: HardeningDbSnapshot | null = null;

  try {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morajaws-hardening-iso-'));
    const tempDbFile = path.join(tempDbDir, 'test_db.json');

    applyIsolatedLocalEnv(tempDbFile);
    resetSupabaseBackendClientForTesting();

    const { createExpressApp, db, SERVER_SESSIONS, invalidateGlobalConfigCache } = await import('../server.ts');
    dbRef = db;
    sessionsRef = SERVER_SESSIONS;
    invalidateCacheRef = invalidateGlobalConfigCache;

    preTestSnapshot = snapshotDbState(db, SERVER_SESSIONS);
    const staleJobId = 'job_stale_prior_run_idem_12';

    // Seed a stale job in db.bulkOpStore simulating state left behind by an earlier test
    (db as any).bulkOpStore = {
      jobs: {
        [staleJobId]: {
          id: staleJobId,
          jobType: 'bulk_reschedule',
          status: 'completed',
          idempotencyKey: 'idem-job-12',
          createdById: 'u-disp-iso',
          createdByName: 'Dispatch Iso',
          createdByRole: 'dispatch',
          chunkSize: 4,
          totalItems: 1,
          processedItems: 1,
          succeededItems: 1,
          failedItems: 0,
          skippedItems: 0,
          totalBatches: 1,
          completedBatches: 1,
          retryCount: 0,
          params: { appointmentDate: '2026-11-28', reason: 'Stale job' },
          summary: {},
          createdAt: '2026-11-26T17:00:00.000Z',
          updatedAt: '2026-11-26T17:00:00.000Z'
        }
      },
      batches: {},
      items: {}
    };
    const sentinelSnapshot = snapshotDbState(db, SERVER_SESSIONS);

    const runIsolatedCycle = async (label: string) => {
      const cycleEnvSnapshot = captureEnvSnapshot(ISOLATED_ENV_KEYS);
      let server: http.Server | null = null;
      const cycleSnapshot = snapshotDbState(db, SERVER_SESSIONS);
      try {
        applyIsolatedLocalEnv(tempDbFile);
        resetSupabaseBackendClientForTesting();

        const testNow = new Date('2026-11-26T18:00:00.000Z');
        const app = await createExpressApp({
          skipVite: true,
          apiOnly: true,
          nowProvider: () => testNow
        });
        server = http.createServer(app);
        await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
        const address = server.address() as { port: number };
        const baseUrl = `http://127.0.0.1:${address.port}`;

        resetDbStateForTest(db, SERVER_SESSIONS, invalidateGlobalConfigCache);

      const dispUser: any = {
        id: 'u-disp-iso',
        username: 'u-disp-iso',
        email: 'u-disp-iso@test.local',
        name: 'Dispatch Iso',
        role: 'dispatch',
        active: true,
        accountStatus: 'active',
        isArchived: false,
        isDeleted: false,
        mustChangePassword: false,
        sessionVersion: 1,
        createdAt: testNow.toISOString()
      };
      db.users.push(dispUser);
      db.tickets.push({
        id: `wo-iso-${label}`,
        woNumber: `WO-ISO-${label}`,
        idCustomer: `CUST-ISO-${label}`,
        customerId: `CUST-ISO-${label}`,
        customerName: 'Pelanggan Iso',
        customerPhone: '081200000001',
        address: 'Jl. Iso',
        contactorName: 'PT Mitra A',
        contractorName: 'PT Mitra A',
        contractorId: 'c-mitra-a',
        area: 'Jakarta Selatan',
        appointmentDate: '2026-11-24',
        slotTime: '09:00 - 11:00 WIB',
        statusWOAgent: 'Pending',
        statusWOInstaller: 'Assigned',
        statusWhatsApp: 'ready',
        isArchived: false,
        isDeleted: false,
        createdAt: '2026-11-20T05:00:00.000Z',
        updatedAt: '2026-11-25T10:00:00.000Z'
      });

      const token = `tok-iso-${crypto.randomBytes(6).toString('hex')}`;
      const realNowIso = new Date().toISOString();
      SERVER_SESSIONS.push({
        sessionId: `sess-iso-${Date.now()}`,
        token,
        userId: dispUser.id,
        username: dispUser.username,
        userName: dispUser.name,
        name: dispUser.name,
        role: dispUser.role,
        sessionVersion: 1,
        status: 'active',
        loginAt: realNowIso,
        createdAt: realNowIso,
        lastActivityAt: realNowIso,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString()
      } as any);

      const postStart = async () =>
        fetch(`${baseUrl}/api/work-orders/reschedule-jobs/start`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            ticketIds: [`wo-iso-${label}`],
            appointmentDate: '2026-11-28',
            reason: `Isolation check ${label}`,
            chunkSize: 4,
            idempotencyKey: 'idem-job-12'
          })
        });

      const firstRes = await postStart();
      assert.equal(firstRes.status, 200);
      const firstBody = await firstRes.json();
      assert.equal(firstBody.success, true);
      assert.equal(firstBody.reused, false, `Run ${label}: stale idempotency key must NOT leak`);
      assert.notEqual(firstBody.job.jobId, staleJobId);

      // Duplicate key within the same isolated test MUST still reuse the job
      const dupRes = await postStart();
      assert.equal(dupRes.status, 200);
      const dupBody = await dupRes.json();
      assert.equal(dupBody.success, true);
      assert.equal(dupBody.reused, true, `Run ${label}: duplicate key within same test must return reused=true`);
      assert.equal(dupBody.job.jobId, firstBody.job.jobId);

      return firstBody.job.jobId as string;
    } finally {
      try {
        if (server) {
          server.closeAllConnections?.();
          await new Promise<void>(resolve => server!.close(() => resolve()));
        }
      } finally {
        restoreDbState(db, SERVER_SESSIONS, cycleSnapshot, invalidateGlobalConfigCache);
        resetSupabaseBackendClientForTesting();
        restoreEnvSnapshot(cycleEnvSnapshot);
      }
    }
  };

    const jobA = await runIsolatedCycle('A');
    // Pre-existing sentinel snapshot in db.bulkOpStore MUST be intact after cycle A finishes
    assert.deepEqual((db as any).bulkOpStore, sentinelSnapshot.bulkOpStore);

    const jobB = await runIsolatedCycle('B');
    assert.notEqual(jobA, jobB);
    assert.deepEqual((db as any).bulkOpStore, sentinelSnapshot.bulkOpStore);
  } finally {
    if (dbRef && sessionsRef && preTestSnapshot && invalidateCacheRef) {
      restoreDbState(dbRef, sessionsRef, preTestSnapshot, invalidateCacheRef);
    }
    resetSupabaseBackendClientForTesting();
    restoreEnvSnapshot(envSnapshot);
    if (tempDbDir) {
      fs.rmSync(tempDbDir, { recursive: true, force: true });
    }
    assert.equal(
      hashFileIfExists(dataFile),
      operationalHashBefore,
      'Operational data/morajaws_database.json MUST remain untouched by idempotency isolation test'
    );
  }
});
