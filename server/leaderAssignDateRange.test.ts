import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { setupIsolatedLocalDb } from '../tests/helpers/isolatedLocalDb.ts';
import {
  formatAppointmentDateShortDisplay,
  getTicketAppointmentDate,
  isTodayInJakarta,
  matchesWODateRange,
  validateWODateRange
} from '../src/services/appointmentDateParser.ts';
import {
  countLeaderUnsignWorkOrders,
  filterLeaderUnsignWorkOrders
} from '../src/services/assignmentClientHelpers.ts';
import {
  normalizeSlotIndex,
  reconcileDateRangeTickets
} from '../src/services/leaderQuotaService.ts';
import type { Ticket, User } from '../src/types/index.ts';

function makeTicket(overrides: Partial<Ticket>): Ticket {
  return {
    id: overrides.id || `wo-${Math.random().toString(36).slice(2, 8)}`,
    woNumber: overrides.woNumber || 'WO20260001',
    idCustomer: overrides.idCustomer || 'CUST-001',
    customerName: overrides.customerName || 'Pelanggan Uji',
    customerPhone: overrides.customerPhone || '08123456789',
    area: overrides.area || 'Jakarta Selatan',
    clusterName: overrides.clusterName || 'Cluster Melati',
    streetName: overrides.streetName || 'Jl. Sudirman No. 1',
    ticketCategory: overrides.ticketCategory || 'FTTH Installation',
    appointmentDate: overrides.appointmentDate || '2026-12-08',
    slotTime: overrides.slotTime || '09:00 - 11:00 WIB',
    contractorId: overrides.contractorId || 'c-mitra-a',
    contractorName: overrides.contractorName || 'PT Mitra A',
    contactorName: overrides.contactorName || overrides.contractorName || 'PT Mitra A',
    installerName: overrides.installerName || '',
    installerId: overrides.installerId || '',
    statusWOAgent: overrides.statusWOAgent || 'Open',
    statusWOInstaller: overrides.statusWOInstaller || 'Unassigned',
    createdAt: overrides.createdAt || '2026-12-08T01:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-12-08T01:00:00.000Z',
    isArchived: Boolean(overrides.isArchived),
    isDeleted: Boolean(overrides.isDeleted),
    ...overrides
  } as Ticket;
}

const leaderMitraA: Pick<User, 'id' | 'name' | 'role' | 'contractorId' | 'contractor' | 'area'> = {
  id: 'ldr-a',
  name: 'Leader Mitra A',
  role: 'leader',
  contractorId: 'c-mitra-a',
  contractor: 'PT Mitra A',
  area: 'Jakarta Selatan'
};

test('Test A & B: WIB Date Range validation, inclusive appointment_date filtering, and HARI INI indicator without UTC shift', () => {
  // Validation rules
  assert.equal(validateWODateRange('', '').valid, false);
  const inverted = validateWODateRange('2026-12-08', '2026-12-01');
  assert.equal(inverted.valid, false);
  assert.match(inverted.error || '', /Tanggal Akhir tidak boleh lebih kecil/i);

  const validSameDay = validateWODateRange('2026-12-08', '2026-12-08');
  assert.equal(validSameDay.valid, true);
  assert.equal(validSameDay.startDate, '2026-12-08');
  assert.equal(validSameDay.endDate, '2026-12-08');

  // Inclusive range check uses appointmentDate (NOT createdAt)
  const woCreatedLaterWithPastAppt = makeTicket({
    id: 't-1',
    woNumber: 'WO-001',
    appointmentDate: '2026-12-01',
    createdAt: '2026-12-08T10:00:00.000Z'
  });
  const woCreatedInRangeWithFutureAppt = makeTicket({
    id: 't-2',
    woNumber: 'WO-002',
    appointmentDate: '2026-12-10',
    createdAt: '2026-12-03T10:00:00.000Z'
  });
  const woBoundaryEnd = makeTicket({
    id: 't-3',
    woNumber: 'WO-003',
    appointmentDate: '2026-12-08'
  });

  assert.equal(matchesWODateRange(woCreatedLaterWithPastAppt, '2026-12-01', '2026-12-08'), true);
  assert.equal(matchesWODateRange(woCreatedInRangeWithFutureAppt, '2026-12-01', '2026-12-08'), false);
  assert.equal(matchesWODateRange(woBoundaryEnd, '2026-12-01', '2026-12-08'), true);

  // HARI INI indicator in Asia/Jakarta (WIB)
  const todayWIB = '2026-12-08';
  assert.equal(formatAppointmentDateShortDisplay('2026-12-08'), '8 Des 2026');
  assert.equal(isTodayInJakarta('2026-12-08', todayWIB), true);
  assert.equal(isTodayInJakarta('2026-12-07', todayWIB), false);
  assert.equal(isTodayInJakarta('2026-12-09', todayWIB), false);

  // UTC midnight shift protection:
  // 2026-12-07T17:30:00Z = 2026-12-08 00:30 WIB (TODAY in Jakarta)
  assert.equal(isTodayInJakarta('2026-12-07T17:30:00.000Z', todayWIB), true);
  assert.equal(formatAppointmentDateShortDisplay('2026-12-07T17:30:00.000Z'), '8 Des 2026');
  // 2026-12-07T16:30:00Z = 2026-12-07 23:30 WIB (YESTERDAY in Jakarta)
  assert.equal(isTodayInJakarta('2026-12-07T16:30:00.000Z', todayWIB), false);
  assert.equal(formatAppointmentDateShortDisplay('2026-12-07T16:30:00.000Z'), '7 Des 2026');
});

test('Test C & E: Unassigned counter purity, slot counts, pre-pagination filter consistency, and 10s Global Sync preservation', () => {
  const dataset: Ticket[] = [
    makeTicket({ id: 'u1', woNumber: 'WO-101', appointmentDate: '2026-12-02', slotTime: '09:00 - 11:00 WIB', installerName: '' }),
    makeTicket({ id: 'u2', woNumber: 'WO-102', appointmentDate: '2026-12-05', slotTime: '11:00 - 13:00 WIB', installerName: 'Unassigned' }),
    makeTicket({ id: 'u3', woNumber: 'WO-103', appointmentDate: '2026-12-08', slotTime: '09:00 - 11:00 WIB', installerName: '' }),
    // Assigned WO in same range must NOT inflate Unassigned counters
    makeTicket({ id: 'a1', woNumber: 'WO-104', appointmentDate: '2026-12-05', slotTime: '09:00 - 11:00 WIB', installerName: 'Teknisi Budi', installerId: 'inst-1', statusWOInstaller: 'Assigned' }),
    // Cancelled WO in same range must NOT inflate Unassigned counters
    makeTicket({ id: 'c1', woNumber: 'WO-105', appointmentDate: '2026-12-06', slotTime: '13:00 - 15:00 WIB', installerName: '', statusWOAgent: 'Cancelled' }),
    // Out-of-range unassigned WO must NOT be counted
    makeTicket({ id: 'o1', woNumber: 'WO-106', appointmentDate: '2026-12-12', slotTime: '09:00 - 11:00 WIB', installerName: '' }),
    // Cross-contractor unassigned WO must NOT be counted for Leader A
    makeTicket({ id: 'x1', woNumber: 'WO-107', appointmentDate: '2026-12-05', contractorId: 'c-mitra-b', contractorName: 'PT Mitra B', contactorName: 'PT Mitra B', installerName: '' })
  ];

  const unassignedInRange = filterLeaderUnsignWorkOrders(dataset, leaderMitraA, {
    startDate: '2026-12-01',
    endDate: '2026-12-08'
  });
  assert.deepEqual(
    unassignedInRange.map(t => t.woNumber),
    ['WO-101', 'WO-102', 'WO-103']
  );
  assert.equal(
    countLeaderUnsignWorkOrders(dataset, leaderMitraA, { startDate: '2026-12-01', endDate: '2026-12-08' }),
    3
  );

  // Slot counts strictly from active unassigned filtered dataset
  const slot1Count = unassignedInRange.filter(t => normalizeSlotIndex(t.slotTime) === 1).length;
  const slot2Count = unassignedInRange.filter(t => normalizeSlotIndex(t.slotTime) === 2).length;
  assert.equal(slot1Count, 2);
  assert.equal(slot2Count, 1);

  // Filter BEFORE pagination check (e.g. 2 rows per page over 3 filtered items -> 2 pages, page 2 has 1 item)
  const pageSize = 2;
  const totalPages = Math.max(1, Math.ceil(unassignedInRange.length / pageSize));
  assert.equal(totalPages, 2);
  assert.deepEqual(unassignedInRange.slice(2, 4).map(t => t.woNumber), ['WO-103']);

  // 10s Global System Sync preservation:
  // Suppose searchedRangeTickets returned historical WOs (WO-101, WO-102, WO-103),
  // and Global Sync later refreshes liveTickets with only today's WOs (WO-103 updated + a new WO-108 for today)
  const searchedSnapshot = dataset.filter(t => ['u1', 'u2', 'u3', 'a1'].includes(t.id));
  const seenLive = new Set<string>(['u3', 'a1']); // historical u1, u2 were never in live active window

  const liveTick1: Ticket[] = [
    // WO-103 was just assigned in live sync!
    makeTicket({ id: 'u3', woNumber: 'WO-103', appointmentDate: '2026-12-08', installerName: 'Teknisi Budi', installerId: 'inst-1', statusWOInstaller: 'Assigned' }),
    // a1 stayed assigned
    makeTicket({ id: 'a1', woNumber: 'WO-104', appointmentDate: '2026-12-05', installerName: 'Teknisi Budi', installerId: 'inst-1', statusWOInstaller: 'Assigned' }),
    // New unassigned WO-108 arrived in range
    makeTicket({ id: 'u8', woNumber: 'WO-108', appointmentDate: '2026-12-08', installerName: '' })
  ];

  const reconciled = reconcileDateRangeTickets({
    searchedTickets: searchedSnapshot,
    liveTickets: liveTick1,
    startDate: '2026-12-01',
    endDate: '2026-12-08',
    seenInLiveIds: seenLive
  });

  // Historical WO-101 & WO-102 are preserved (not wiped by 10s sync!), WO-103 reflects live assignment, WO-108 is included
  const reconciledUnassigned = filterLeaderUnsignWorkOrders(reconciled, leaderMitraA, {
    startDate: '2026-12-01',
    endDate: '2026-12-08'
  });
  assert.deepEqual(
    reconciledUnassigned.map(t => t.woNumber).sort(),
    ['WO-101', 'WO-102', 'WO-108']
  );

  // Reset returns to todayWIB only
  const resetTodayOnly = filterLeaderUnsignWorkOrders(liveTick1, leaderMitraA, '2026-12-08');
  assert.deepEqual(resetTodayOnly.map(t => t.woNumber), ['WO-108']);
});

test('Test D: Server API /api/supabase/work-orders date range query, validation, and Leader/Installer RBAC isolation', async () => {
  const iso = setupIsolatedLocalDb({ prefix: 'morajaws-leader-range-' });
  let server: http.Server | null = null;
  let dbRef: any = null;
  let sessionsRef: any[] | null = null;
  let invalidateCacheRef: ((key?: string) => void) | null = null;

  try {
    const { createExpressApp, db, SERVER_SESSIONS, invalidateGlobalConfigCache } = await import('../server.ts');
    dbRef = db;
    sessionsRef = SERVER_SESSIONS;
    invalidateCacheRef = invalidateGlobalConfigCache;
    iso.captureDb(db, SERVER_SESSIONS);

    const fixedNow = new Date('2026-12-08T03:00:00.000Z'); // 2026-12-08 10:00 WIB
    const app = await createExpressApp({
      skipVite: true,
      apiOnly: true,
      nowProvider: () => fixedNow
    });

    server = http.createServer(app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;
    db.tickets = [
      makeTicket({
        id: 'srv-a-in-1',
        woNumber: 'WO-A-01',
        appointmentDate: '2026-12-01',
        contractorId: 'c-mitra-a',
        contractorName: 'PT Mitra A',
        contactorName: 'PT Mitra A',
        area: 'Jakarta Selatan',
        createdAt: '2026-12-08T01:00:00.000Z'
      }),
      makeTicket({
        id: 'srv-a-in-2',
        woNumber: 'WO-A-02',
        appointmentDate: '2026-12-08',
        contractorId: 'c-mitra-a',
        contractorName: 'PT Mitra A',
        contactorName: 'PT Mitra A',
        area: 'Jakarta Selatan'
      }),
      makeTicket({
        id: 'srv-a-out-range',
        woNumber: 'WO-A-OUT',
        appointmentDate: '2026-12-10',
        contractorId: 'c-mitra-a',
        contractorName: 'PT Mitra A',
        contactorName: 'PT Mitra A',
        area: 'Jakarta Selatan',
        createdAt: '2026-12-04T01:00:00.000Z'
      }),
      makeTicket({
        id: 'srv-a-other-area',
        woNumber: 'WO-A-BARAT',
        appointmentDate: '2026-12-05',
        contractorId: 'c-mitra-a',
        contractorName: 'PT Mitra A',
        contactorName: 'PT Mitra A',
        area: 'Jakarta Barat'
      }),
      makeTicket({
        id: 'srv-b-in-range',
        woNumber: 'WO-B-01',
        appointmentDate: '2026-12-05',
        contractorId: 'c-mitra-b',
        contractorName: 'PT Mitra B',
        contactorName: 'PT Mitra B',
        area: 'Jakarta Selatan'
      })
    ];

    db.users = [
      {
        id: 'u-sa-range',
        username: 'sa_range',
        email: 'sa_range@test.local',
        name: 'SuperAdmin Range',
        role: 'super_admin',
        active: true,
        accountStatus: 'active',
        isArchived: false,
        isDeleted: false,
        mustChangePassword: false,
        sessionVersion: 1
      },
      {
        id: 'u-ldr-range-a',
        username: 'ldr_range_a',
        email: 'ldr_range_a@test.local',
        name: 'Leader Range A',
        role: 'leader',
        contractorId: 'c-mitra-a',
        contractor: 'PT Mitra A',
        area: 'Jakarta Selatan',
        active: true,
        accountStatus: 'active',
        isArchived: false,
        isDeleted: false,
        mustChangePassword: false,
        sessionVersion: 1
      },
      {
        id: 'u-inst-range-a',
        username: 'inst_range_a',
        email: 'inst_range_a@test.local',
        name: 'Installer Range A',
        role: 'installer',
        contractorId: 'c-mitra-a',
        contractor: 'PT Mitra A',
        area: 'Jakarta Selatan',
        active: true,
        accountStatus: 'active',
        isArchived: false,
        isDeleted: false,
        mustChangePassword: false,
        sessionVersion: 1
      }
    ] as any[];

    SERVER_SESSIONS.length = 0;
    const issueSession = (u: any) => {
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
        contractorId: u.contractorId,
        contractor: u.contractor,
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

    const saToken = issueSession(db.users[0]);
    const leaderToken = issueSession(db.users[1]);
    const installerToken = issueSession(db.users[2]);

    // 1. Leader A queries valid inclusive date range -> receives ONLY Mitra A + Jakarta Selatan in [2026-12-01, 2026-12-08]
    const ldrRes = await fetch(
      `${baseUrl}/api/supabase/work-orders?appointmentDateFrom=2026-12-01&appointmentDateTo=2026-12-08&lightweight=true`,
      { headers: { Authorization: `Bearer ${leaderToken}` } }
    );
    assert.equal(ldrRes.status, 200);
    const ldrJson = await ldrRes.json();
    assert.equal(ldrJson.success, true);
    const ldrWos = (ldrJson.data || []).map((t: any) => t.woNumber).sort();
    assert.deepEqual(ldrWos, ['WO-A-01', 'WO-A-02']);

    // 2. Inverted range returns HTTP 400 INVALID_DATE_RANGE
    const invalidRangeRes = await fetch(
      `${baseUrl}/api/supabase/work-orders?appointmentDateFrom=2026-12-08&appointmentDateTo=2026-12-01`,
      { headers: { Authorization: `Bearer ${leaderToken}` } }
    );
    assert.equal(invalidRangeRes.status, 400);
    const invalidJson = await invalidRangeRes.json();
    assert.equal(invalidJson.error?.code || invalidJson.code, 'INVALID_DATE_RANGE');

    // 3. Installer attempting cross-date range query is strictly blocked (HTTP 403)
    const instRes = await fetch(
      `${baseUrl}/api/supabase/work-orders?appointmentDateFrom=2026-12-01&appointmentDateTo=2026-12-08`,
      { headers: { Authorization: `Bearer ${installerToken}` } }
    );
    assert.equal(instRes.status, 403);
    const instJson = await instRes.json();
    assert.equal(instJson.code, 'FORBIDDEN_CROSS_DATE_ACCESS');

    // 4. Superadmin querying same range sees all contractors/areas inside range (WO-A-01, WO-A-02, WO-A-BARAT, WO-B-01), excluding WO-A-OUT
    const saRes = await fetch(
      `${baseUrl}/api/supabase/work-orders?appointmentDateFrom=2026-12-01&appointmentDateTo=2026-12-08`,
      { headers: { Authorization: `Bearer ${saToken}` } }
    );
    assert.equal(saRes.status, 200);
    const saJson = await saRes.json();
    assert.deepEqual(
      (saJson.data || []).map((t: any) => t.woNumber).sort(),
      ['WO-A-01', 'WO-A-02', 'WO-A-BARAT', 'WO-B-01']
    );
    assert.equal(getTicketAppointmentDate(saJson.data[0]) !== null, true);

    // 5. Progressive endpoint also honors appointmentDateFrom/appointmentDateTo & Leader scope
    const progRes = await fetch(
      `${baseUrl}/api/work-orders/progressive?appointmentDateFrom=2026-12-01&appointmentDateTo=2026-12-08`,
      { headers: { Authorization: `Bearer ${leaderToken}` } }
    );
    assert.equal(progRes.status, 200);
    const progJson = await progRes.json();
    assert.deepEqual(
      (progJson.tickets || progJson.data || []).map((t: any) => t.woNumber).sort(),
      ['WO-A-01', 'WO-A-02']
    );
  } finally {
    await iso.cleanup({
      server,
      db: dbRef,
      serverSessions: sessionsRef,
      invalidateGlobalConfigCache: invalidateCacheRef || undefined,
      label: 'leaderAssignDateRange'
    });
  }
});
