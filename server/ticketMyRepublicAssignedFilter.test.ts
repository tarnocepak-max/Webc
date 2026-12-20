import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { Ticket } from '../src/types/index.ts';
import { setupIsolatedLocalDb } from '../tests/helpers/isolatedLocalDb.ts';

function makeAssignedTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: overrides.id || 'wo-tmr-1',
    woNumber: overrides.woNumber || 'WO-20261208-001',
    date: overrides.date ?? '2026-12-08',
    ticketDate: overrides.ticketDate ?? (overrides.date ?? '2026-12-08'),
    appointmentDate: overrides.appointmentDate ?? '2026-12-12',
    customerName: overrides.customerName || 'Budi Santoso',
    customerPhone: '081234567890',
    idCustomer: overrides.idCustomer || 'CUST-001',
    customerId: overrides.customerId || overrides.idCustomer || 'CUST-001',
    streetName: 'Jl. Kemang No. 1',
    area: overrides.area || 'Area A',
    clusterName: overrides.clusterName || 'Cluster 01',
    slotTime: '09:00 - 11:00',
    ticketCategory: 'New Installation',
    contractorId: overrides.contractorId || 'ctr-x',
    contractorName: overrides.contractorName || 'Contractor X',
    contactorName: overrides.contactorName || overrides.contractorName || 'Contractor X',
    installerId: overrides.installerId ?? 'inst-b',
    installerName: overrides.installerName ?? 'Teknisi B',
    statusWOAgent: 'In Progress',
    statusWOInstaller: overrides.statusWOInstaller || 'Assigned',
    statusWhatsApp: 'confirmed',
    approvalStatus: 'NONE',
    ticketResult: 'Open',
    isDeleted: false,
    isArchived: false,
    createdAt: overrides.createdAt || '2026-12-08T01:00:00.000Z',
    updatedAt: '2026-12-08T02:00:00.000Z',
    ...overrides
  } as Ticket;
}

test('Ticket MyRepublic WO Assigned HTTP API: 5 combined filters, Tanggal WO date range, dynamic facets, WIB midnight rollover & RBAC isolation', async () => {
  const iso = setupIsolatedLocalDb({ prefix: 'morajaws-tmr-assigned-' });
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

    let fixedNow = new Date('2026-12-07T17:30:00.000Z'); // 2026-12-08 00:30:00 WIB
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
      makeAssignedTicket({
        id: 't-match',
        woNumber: 'WO-20261212-101',
        idCustomer: 'ID-9001',
        customerName: 'Rina Marlina',
        area: 'Area A',
        contractorName: 'Contractor X',
        contactorName: 'Contractor X',
        clusterName: 'Cluster 01',
        installerId: 'inst-b',
        installerName: 'Teknisi B',
        date: '2026-12-07T17:30:00.000Z', // 2026-12-08 WIB (TODAY)
        assignedAt: '2026-12-07T17:30:00.000Z', // 2026-12-08 00:30 WIB (TODAY)
        appointmentDate: '2026-12-14'
      }),
      makeAssignedTicket({
        id: 't-other-cluster',
        woNumber: 'WO-20261213-102',
        idCustomer: 'ID-9002',
        customerName: 'Tono Wijaya',
        area: 'Area A',
        contractorName: 'Contractor X',
        contactorName: 'Contractor X',
        clusterName: 'Cluster 02',
        installerId: 'inst-b',
        installerName: 'Teknisi B',
        date: '2026-12-13',
        assignedAt: '2026-12-07T16:59:59.999Z', // 2026-12-07 23:59:59.999 WIB (YESTERDAY)
        appointmentDate: '2026-12-15'
      }),
      makeAssignedTicket({
        id: 't-other-contractor',
        woNumber: 'WO-20261211-103',
        idCustomer: 'ID-9003',
        customerName: 'Siti Rahma',
        area: 'Area A',
        contractorName: 'Contractor Y',
        contactorName: 'Contractor Y',
        clusterName: 'Cluster 03',
        installerId: 'inst-c',
        installerName: 'Teknisi C',
        date: '2026-12-11',
        assignedAt: '2026-12-06T03:00:00.000Z',
        reassignedAt: '2026-12-08T02:00:00.000Z', // reassigned TODAY (2026-12-08 WIB)
        appointmentDate: '2026-12-16'
      }),
      makeAssignedTicket({
        id: 't-other-area',
        woNumber: 'WO-20261210-104',
        idCustomer: 'ID-9004',
        customerName: 'Hendra Gunawan',
        area: 'Area B',
        contractorName: 'Contractor Z',
        contactorName: 'Contractor Z',
        clusterName: 'Cluster 04',
        installerId: 'inst-d',
        installerName: 'Teknisi D',
        date: '2026-12-10',
        assignedAt: '2026-12-08T17:00:00.000Z', // 2026-12-09 00:00 WIB (TOMORROW)
        appointmentDate: '2026-12-12'
      }),
      // Unassigned, deleted, archived MUST NEVER be exposed even with filters
      makeAssignedTicket({
        id: 't-unassigned-leak',
        woNumber: 'WO-UNASSIGNED-999',
        area: 'Area A',
        contractorName: 'Contractor X',
        clusterName: 'Cluster 01',
        installerId: '',
        installerName: '',
        statusWOInstaller: 'Unassigned',
        date: '2026-12-08',
        appointmentDate: '2026-12-14'
      }),
      makeAssignedTicket({
        id: 't-deleted-leak',
        woNumber: 'WO-DELETED-999',
        area: 'Area A',
        contractorName: 'Contractor X',
        clusterName: 'Cluster 01',
        isDeleted: true,
        date: '2026-12-08',
        appointmentDate: '2026-12-14'
      }),
      makeAssignedTicket({
        id: 't-archived-leak',
        woNumber: 'WO-ARCHIVED-999',
        area: 'Area A',
        contractorName: 'Contractor X',
        clusterName: 'Cluster 01',
        isArchived: true,
        date: '2026-12-08',
        appointmentDate: '2026-12-14'
      })
    ];

    db.users = [
      {
        id: 'u-sa-tmr',
        username: 'sa_tmr',
        email: 'sa_tmr@test.local',
        name: 'SuperAdmin TMR',
        role: 'super_admin',
        active: true,
        accountStatus: 'active',
        isArchived: false,
        isDeleted: false,
        mustChangePassword: false,
        sessionVersion: 1
      },
      {
        id: 'u-disp-tmr',
        username: 'disp_tmr',
        email: 'disp_tmr@test.local',
        name: 'Dispatch TMR',
        role: 'dispatch',
        active: true,
        accountStatus: 'active',
        isArchived: false,
        isDeleted: false,
        mustChangePassword: false,
        sessionVersion: 1
      },
      {
        id: 'u-leader-tmr',
        username: 'leader_tmr',
        email: 'leader_tmr@test.local',
        name: 'Leader TMR',
        role: 'leader',
        contractorId: 'ctr-x',
        active: true,
        accountStatus: 'active',
        isArchived: false,
        isDeleted: false,
        mustChangePassword: false,
        sessionVersion: 1
      },
      {
        id: 'u-inst-tmr',
        username: 'inst_tmr',
        email: 'inst_tmr@test.local',
        name: 'Teknisi B',
        role: 'installer',
        contractorId: 'ctr-x',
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
      const token = `tok-${u.id}`;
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
        sessionVersion: 1,
        status: 'active',
        loginAt: realNowIso,
        createdAt: realNowIso,
        lastActivityAt: realNowIso,
        expiresAt: new Date(Date.now() + 3600_000).toISOString()
      } as any);
      return token;
    };

    const saToken = issueSession(db.users[0]);
    const dispToken = issueSession(db.users[1]);
    const leaderToken = issueSession(db.users[2]);
    const instToken = issueSession(db.users[3]);

    // 1. Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}/api/work-orders/ticket-myrepublic/assigned`);
    assert.equal(unauthRes.status, 401);

    // 2. Leader & Installer denied 403 even with multi-filters applied (cannot widen access)
    const leaderRes = await fetch(
      `${baseUrl}/api/work-orders/ticket-myrepublic/assigned?area=Area+A&tanggalWoFrom=2026-12-01&tanggalWoTo=2026-12-31`,
      { headers: { Authorization: `Bearer ${leaderToken}` } }
    );
    assert.equal(leaderRes.status, 403);

    const instRes = await fetch(
      `${baseUrl}/api/work-orders/ticket-myrepublic/assigned?installer=Teknisi+B`,
      { headers: { Authorization: `Bearer ${instToken}` } }
    );
    assert.equal(instRes.status, 403);

    // 3. Invalid Tanggal WO date range (end < start) -> 400 INVALID_DATE_RANGE
    const invalidRangeRes = await fetch(
      `${baseUrl}/api/work-orders/ticket-myrepublic/assigned?tanggalWoFrom=2026-12-15&tanggalWoTo=2026-12-10`,
      { headers: { Authorization: `Bearer ${dispToken}` } }
    );
    assert.equal(invalidRangeRes.status, 400);
    const invalidJson = await invalidRangeRes.json() as any;
    assert.equal(invalidJson.code, 'INVALID_DATE_RANGE');

    // 4. Combined 5-filter AND query + search + operationalDateWIB check (Appointment Date filter removed)
    const qs = new URLSearchParams({
      search: 'ID-9001',
      area: 'Area A',
      contractor: 'Contractor X',
      cluster: 'Cluster 01',
      installer: 'Teknisi B',
      tanggalWoFrom: '2026-12-08',
      tanggalWoTo: '2026-12-15'
    }).toString();

    const dispCombinedRes = await fetch(
      `${baseUrl}/api/work-orders/ticket-myrepublic/assigned?${qs}`,
      { headers: { Authorization: `Bearer ${dispToken}` } }
    );
    assert.equal(dispCombinedRes.status, 200);
    const combinedJson = await dispCombinedRes.json() as any;
    assert.equal(combinedJson.success, true);
    assert.equal(combinedJson.operationalDateWIB, '2026-12-08');
    assert.equal(combinedJson.total, 1);
    assert.equal(combinedJson.totalAssigned, 4); // Unassigned/deleted/archived strictly excluded
    assert.equal(combinedJson.totalAssignedToday, 2); // Only t-match & reassigned t-other-contractor on 2026-12-08 WIB
    assert.equal(combinedJson.tickets.length, 1);
    assert.equal(combinedJson.tickets[0].id, 't-match');
    // Dynamic dependent facets reflect Area A -> Contractor X -> Cluster 01
    assert.deepEqual(combinedJson.facets.contractors, ['Contractor X', 'Contractor Y']);
    assert.deepEqual(combinedJson.facets.clusters, ['Cluster 01', 'Cluster 02']);

    // 5. Midnight rollover on server: advance nowProvider past 2026-12-09 00:00 WIB
    fixedNow = new Date('2026-12-08T17:05:00.000Z'); // 2026-12-09 00:05 WIB
    const afterMidnightRes = await fetch(
      `${baseUrl}/api/work-orders/ticket-myrepublic/assigned`,
      { headers: { Authorization: `Bearer ${saToken}` } }
    );
    assert.equal(afterMidnightRes.status, 200);
    const afterMidnightJson = await afterMidnightRes.json() as any;
    assert.equal(afterMidnightJson.operationalDateWIB, '2026-12-09');
    assert.equal(afterMidnightJson.total, 4);
    assert.equal(afterMidnightJson.totalAssigned, 4);
    assert.equal(afterMidnightJson.totalAssignedToday, 1); // Only t-other-area assigned at 2026-12-09 00:00 WIB
    // 6. Verify WoAssignedTabView UI source keeps Area/Contractor/Cluster/Installer/Tanggal WO filters, >=44px touch targets, auto-scroll & Appointment Date column without Appointment Date filter
    const uiSrc = fs.readFileSync(path.resolve('src/components/tickets/WoAssignedTabView.tsx'), 'utf8');
    const ticketsTableSrc = fs.readFileSync(path.resolve('src/components/tickets/TicketsTable.tsx'), 'utf8');
    assert.equal(uiSrc.includes('Filter Appointment Date'), false);
    assert.equal(uiSrc.includes('appointmentDateFrom'), false);
    assert.equal(uiSrc.includes('appointmentDateTo'), false);
    assert.ok(uiSrc.includes('Filter Area'));
    assert.ok(uiSrc.includes('Filter Contractor'));
    assert.ok(uiSrc.includes('Filter Cluster'));
    assert.ok(uiSrc.includes('Filter Installer'));
    assert.ok(uiSrc.includes('Filter Tanggal WO Mulai'));
    assert.ok(uiSrc.includes('Filter Tanggal WO Akhir'));
    assert.ok(uiSrc.includes("label: 'Appointment Date'"));
    assert.ok(uiSrc.includes('TODAY'));
    assert.ok(uiSrc.includes('data-testid="wo-assigned-table-container"'));
    assert.ok(uiSrc.includes('scroll-mt-20 sm:scroll-mt-24'));
    assert.ok(uiSrc.includes('pendingScrollFilterKeyRef'));
    assert.ok(uiSrc.includes('scrollIntoView'));
    assert.ok(uiSrc.includes('min-h-[44px]'));
    assert.ok(ticketsTableSrc.includes('woAssignedTodayCount'));
    assert.ok(ticketsTableSrc.includes('onTotalAssignedTodayChange={handleTotalAssignedTodayChange}'));
  } finally {
    await iso.cleanup({
      server,
      db: dbRef,
      serverSessions: sessionsRef,
      invalidateGlobalConfigCache: invalidateCacheRef || undefined,
      label: 'ticketMyRepublicAssignedFilter'
    });
  }
});
