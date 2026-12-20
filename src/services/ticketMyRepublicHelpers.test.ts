import test from 'node:test';
import assert from 'node:assert/strict';
import { Ticket } from '../types/index.ts';
import {
  MIN_REOPEN_REASON_LENGTH,
  buildTicketMyRepublicDailyMonitoringPayload,
  buildTicketMyRepublicWoAssignedPayload,
  cleanMeaningfulField,
  computeTicketMyRepublicSummary,
  computeWoAssignedSyncSignature,
  countTicketMyRepublicWoAssignedToday,
  evaluateTicketMyRepublicStatus,
  filterAndSortWoAssignedTickets,
  getDispatchApprovalHistoryList,
  getTicketCreatedWoDateWIB,
  getTicketLatestAssignmentTimestamp,
  getWibDayBoundsIso,
  isEligibleForVerificationQueue,
  isTanggalWoTodayWIB,
  isTicketAssignedToTechnician,
  isTicketAssignedTodayWIB,
  isTimestampInWibDate,
  scopeWoAssignedPool,
  toWoAssignedRow,
  validateReopenReason,
  validateWoAssignedDateRange
} from './ticketMyRepublicHelpers';

function makeBaseTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'ticket-1',
    woNumber: 'WO-20261128-001',
    idCustomer: '1234567',
    customerName: 'Budi Santoso',
    customerPhone: '081234567890',
    streetName: 'Jl. Melati No. 10',
    area: 'Jakarta Selatan',
    contactorName: 'PT Fiber Nusantara',
    appointmentDate: '2026-11-28',
    slotTime: '09:00 - 11:00 WIB',
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'SUBMITTED',
    statusWhatsApp: 'confirmed',
    approvalStatus: 'BUTUH APPROVAL',
    ticketResult: 'Open',
    createdAt: '2026-11-28T01:00:00.000Z',
    updatedAt: '2026-11-28T02:00:00.000Z',
    ...overrides
  } as Ticket;
}

test('validateReopenReason enforces minimum non-whitespace length', () => {
  assert.equal(validateReopenReason('').valid, false);
  assert.equal(validateReopenReason('         ').valid, false);
  assert.equal(validateReopenReason('pendek').valid, false);
  assert.equal(validateReopenReason('  123456789  ').valid, false);

  const ok = validateReopenReason('   Redaman OPM -29 dBm melewati batas toleransi   ');
  assert.equal(ok.valid, true);
  assert.ok(ok.trimmed.length >= MIN_REOPEN_REASON_LENGTH);
  assert.equal(ok.trimmed, 'Redaman OPM -29 dBm melewati batas toleransi');
});

test('isEligibleForVerificationQueue strictly excludes APPROVED and closed tickets', () => {
  const pendingApproval = makeBaseTicket({ approvalStatus: 'BUTUH APPROVAL' });
  const revision = makeBaseTicket({ id: 't-rev', approvalStatus: 'REVISI' });
  const approved = makeBaseTicket({
    id: 't-app',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvedAt: '2026-11-28T04:00:00.000Z'
  });
  const closedAgent = makeBaseTicket({
    id: 't-closed',
    approvalStatus: 'NONE',
    statusWOAgent: 'Closed',
    ticketResult: 'Closed'
  });
  const reopened = makeBaseTicket({
    id: 't-reopen',
    approvalStatus: 'BUTUH APPROVAL',
    statusWOAgent: 'In Progress',
    ticketResult: 'Open',
    reopenCount: 1,
    reopenReason: 'Perlu foto ulang rumah pelanggan'
  });

  assert.equal(isEligibleForVerificationQueue(pendingApproval), true);
  assert.equal(isEligibleForVerificationQueue(revision), true);
  assert.equal(isEligibleForVerificationQueue(approved), false);
  assert.equal(isEligibleForVerificationQueue(closedAgent), false);
  assert.equal(isEligibleForVerificationQueue(reopened), true);
});

test('evaluateTicketMyRepublicStatus enforces RBAC and prevents double re-open while preserving approval history', () => {
  const approvedTicket = makeBaseTicket({
    id: 't-app-1',
    woNumber: 'WO-APP-001',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvedAt: '2026-11-28T05:15:00.000Z',
    approvedBy: 'Dina Dispatch',
    approvalNotes: 'Foto dan OPM valid -19 dBm'
  });

  const dispatchEval = evaluateTicketMyRepublicStatus(approvedTicket, 'dispatch');
  assert.equal(dispatchEval.includeInTicketMyRepublic, true);
  assert.equal(dispatchEval.hasDispatchApprovalData, true);
  assert.equal(dispatchEval.isCurrentlyApproved, true);
  assert.equal(dispatchEval.isEligibleForReopen, true);
  assert.equal(dispatchEval.canActorReopen, true);
  assert.equal(dispatchEval.latestApproval?.approvedBy, 'Dina Dispatch');

  const leaderEval = evaluateTicketMyRepublicStatus(approvedTicket, 'leader');
  assert.equal(leaderEval.includeInTicketMyRepublic, true);
  assert.equal(leaderEval.isEligibleForReopen, true);
  assert.equal(leaderEval.canActorReopen, false);
  assert.ok(leaderEval.ineligibleReason?.includes('Dispatch'));

  const reopenedTicket = makeBaseTicket({
    id: 't-reopened-1',
    woNumber: 'WO-REOPEN-001',
    approvalStatus: 'BUTUH APPROVAL',
    statusWOAgent: 'In Progress',
    ticketResult: 'Open',
    reopenCount: 1,
    reopenedAt: '2026-11-28T06:00:00.000Z',
    reopenedBy: 'Dina Dispatch',
    reopenReason: 'SN ONT berbeda dengan label kemasan',
    approvalHistory: [
      {
        id: 'app_hist_1',
        timestamp: '2026-11-28T05:00:00.000Z',
        approvedBy: 'Dina Dispatch',
        approvalStatus: 'APPROVED',
        dispatchApprovalStatus: 'Approved - Done',
        woAgentStatus: 'Done',
        ticketResult: 'Closed',
        approvalNotes: 'Initial approval'
      }
    ],
    reopenHistory: [
      {
        id: 'reopen_hist_1',
        timestamp: '2026-11-28T06:00:00.000Z',
        performedBy: 'Dina Dispatch',
        performedByRole: 'dispatch',
        reason: 'SN ONT berbeda dengan label kemasan',
        previousApprovalStatus: 'APPROVED',
        previousDispatchApprovalStatus: 'Approved - Done',
        newApprovalStatus: 'BUTUH APPROVAL',
        newWoAgentStatus: 'In Progress',
        newTicketResult: 'Open'
      }
    ]
  });

  const reopenedEval = evaluateTicketMyRepublicStatus(reopenedTicket, 'super_admin');
  assert.equal(reopenedEval.includeInTicketMyRepublic, true);
  assert.equal(reopenedEval.hasDispatchApprovalData, true);
  assert.equal(reopenedEval.isCurrentlyApproved, false);
  assert.equal(reopenedEval.isCurrentlyReopened, true);
  assert.equal(reopenedEval.isEligibleForReopen, false);
  assert.equal(reopenedEval.canActorReopen, false);
  assert.equal(getDispatchApprovalHistoryList(reopenedTicket).length, 1);

  const summary = computeTicketMyRepublicSummary(
    [makeBaseTicket({ id: 't-open' }), approvedTicket, reopenedTicket],
    '2026-11-28',
    'dispatch'
  );
  assert.equal(summary.totalInCenter, 2);
  assert.equal(summary.totalApproved, 1);
  assert.equal(summary.totalEligibleForReopen, 1);
  assert.equal(summary.totalAlreadyReopened, 1);
  assert.equal(summary.approvedTodayWIB, 2);
  assert.equal(summary.reopenedTodayWIB, 1);
});

test('WIB boundary & timestamp filtering: includes [00:00:00, 23:59:59.999 WIB] and excludes yesterday/tomorrow', () => {
  const targetWIB = '2026-11-29';
  const bounds = getWibDayBoundsIso(targetWIB);
  assert.equal(bounds.startIso, '2026-11-28T17:00:00.000Z');
  assert.equal(bounds.endIso, '2026-11-29T16:59:59.999Z');

  // 2026-11-28T16:59:59.999Z = 2026-11-28 23:59:59.999 WIB (yesterday) -> EXCLUDED
  assert.equal(isTimestampInWibDate('2026-11-28T16:59:59.999Z', targetWIB), false);
  // 2026-11-28T17:00:00.000Z = 2026-11-29 00:00:00.000 WIB (start of today) -> INCLUDED
  assert.equal(isTimestampInWibDate('2026-11-28T17:00:00.000Z', targetWIB), true);
  // 2026-11-29T16:59:59.999Z = 2026-11-29 23:59:59.999 WIB (end of today) -> INCLUDED
  assert.equal(isTimestampInWibDate('2026-11-29T16:59:59.999Z', targetWIB), true);
  // 2026-11-29T17:00:00.000Z = 2026-11-30 00:00:00.000 WIB (tomorrow) -> EXCLUDED
  assert.equal(isTimestampInWibDate('2026-11-29T17:00:00.000Z', targetWIB), false);
});

test('Daily monitoring filters strictly by Dispatch approval timestamp today WIB (ignoring appointmentDate & installer submit date)', () => {
  const targetWIB = '2026-11-29';

  // 1. Old appointmentDate (7 days ago), approved TODAY at 00:00 WIB -> INCLUDED
  const oldApptApprovedToday = makeBaseTicket({
    id: 't-old-appt-app-today',
    woNumber: 'WO-OLD-APPT-001',
    appointmentDate: '2026-11-22',
    date: '2026-11-22',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvedAt: '2026-11-28T17:00:00.000Z', // 00:00:00 WIB 2026-11-29
    approvedBy: 'Dina Dispatch',
    approvedById: 'disp-1'
  });

  // 2. Today appointmentDate, NOT approved yet (installer submitted today) -> EXCLUDED
  const todayApptNotApproved = makeBaseTicket({
    id: 't-today-not-app',
    woNumber: 'WO-TODAY-OPEN-002',
    appointmentDate: '2026-11-29',
    date: '2026-11-29',
    approvalStatus: 'BUTUH APPROVAL',
    ticketResult: 'Open',
    progressReports: [
      {
        id: 'rep-today',
        ticketId: 't-today-not-app',
        timestamp: '2026-11-29T03:00:00.000Z',
        submittedBy: 'Teknisi A',
        reportStatus: 'COMPLETE',
        reasonReport: '-',
        remarksReport: 'Done hari ini',
        approvalStatus: 'BUTUH APPROVAL'
      }
    ]
  });

  // 3. Approved YESTERDAY at 23:59:59 WIB -> EXCLUDED
  const approvedYesterday = makeBaseTicket({
    id: 't-app-yesterday',
    woNumber: 'WO-YEST-003',
    appointmentDate: '2026-11-29',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvedAt: '2026-11-28T16:59:59.999Z', // 23:59:59 WIB 2026-11-28
    approvedBy: 'Dina Dispatch',
    approvedById: 'disp-1'
  });

  // 4. Approved YESTERDAY and reopened TODAY without re-approval today -> EXCLUDED
  const yesterdayAppReopenedToday = makeBaseTicket({
    id: 't-yest-reopened-today',
    woNumber: 'WO-YEST-REOPEN-004',
    approvalStatus: 'BUTUH APPROVAL',
    statusWOAgent: 'In Progress',
    ticketResult: 'Open',
    reopenCount: 1,
    reopenedAt: '2026-11-29T02:00:00.000Z',
    approvalHistory: [
      {
        id: 'app-yest',
        timestamp: '2026-11-28T10:00:00.000Z', // 17:00 WIB yesterday
        approvedBy: 'Dina Dispatch',
        approvedById: 'disp-1',
        approvalStatus: 'APPROVED',
        dispatchApprovalStatus: 'Approved - Done',
        woAgentStatus: 'Done',
        ticketResult: 'Closed'
      }
    ],
    reopenHistory: [
      {
        id: 'reopen-today',
        timestamp: '2026-11-29T02:00:00.000Z',
        performedBy: 'Dina Dispatch',
        performedById: 'disp-1',
        reason: 'Validasi ulang foto FAT'
      }
    ]
  });

  const superAdminPayload = buildTicketMyRepublicDailyMonitoringPayload(
    [oldApptApprovedToday, todayApptNotApproved, approvedYesterday, yesterdayAppReopenedToday],
    { role: 'super_admin', id: 'sa-1' },
    targetWIB
  );

  assert.equal(superAdminPayload.tickets.length, 1);
  assert.equal(superAdminPayload.tickets[0].id, 't-old-appt-app-today');
  assert.equal(superAdminPayload.totalAuthorizedToday, 1);
  assert.equal(superAdminPayload.summary.totalInCenter, 1);
});

test('Role Data Scope: Superadmin sees ALL Dispatch accounts today; Dispatch sees ONLY own user.id (even with identical display names)', () => {
  const targetWIB = '2026-11-29';

  const approvedByDisp1 = makeBaseTicket({
    id: 't-d1',
    woNumber: 'WO-D1-001',
    area: 'Jakarta Selatan',
    contactorName: 'PT Alpha Fiber',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvedAt: '2026-11-29T02:00:00.000Z', // 09:00 WIB
    approvedBy: 'Dina Dispatch',
    approvedById: 'disp-user-1'
  });

  // Same display name ("Dina Dispatch"), DIFFERENT user.id!
  const approvedByDisp2SameName = makeBaseTicket({
    id: 't-d2',
    woNumber: 'WO-D2-002',
    area: 'Jakarta Barat',
    contactorName: 'PT Beta Net',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Pending',
    statusWOAgent: 'Pending',
    ticketResult: 'Closed',
    approvedAt: '2026-11-29T03:00:00.000Z', // 10:00 WIB
    approvedBy: 'Dina Dispatch',
    approvedById: 'disp-user-2'
  });

  // Legacy record with missing approvedById (only display name) -> Superadmin sees it, Dispatch MUST NOT
  const approvedWithoutId = makeBaseTicket({
    id: 't-no-id',
    woNumber: 'WO-NOID-003',
    area: 'Depok',
    contactorName: 'PT Gamma Tel',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Cancel',
    statusWOAgent: 'Cancel',
    ticketResult: 'Closed',
    approvedAt: '2026-11-29T04:00:00.000Z',
    approvedBy: 'Dina Dispatch',
    approvedById: undefined
  });

  const pool = [approvedByDisp1, approvedByDisp2SameName, approvedWithoutId];

  // Superadmin gets ALL 3 across all Dispatch accounts, areas, and contractors
  const superAdminRes = buildTicketMyRepublicDailyMonitoringPayload(
    pool,
    { role: 'super_admin', id: 'sa-1' },
    targetWIB
  );
  assert.equal(superAdminRes.roleScope, 'ALL_DISPATCH');
  assert.equal(superAdminRes.totalAuthorizedToday, 3);
  assert.deepEqual(
    superAdminRes.tickets.map(t => t.id),
    ['t-no-id', 't-d2', 't-d1']
  );
  assert.equal(superAdminRes.summary.totalInCenter, 3);
  assert.equal(superAdminRes.summary.approvedDone, 1);
  assert.equal(superAdminRes.summary.approvedPending, 1);
  assert.equal(superAdminRes.summary.approvedCancel, 1);

  // Dispatch 1 gets ONLY t-d1 (exact user.id match), never t-d2 (same display name) or t-no-id
  const dispatch1Res = buildTicketMyRepublicDailyMonitoringPayload(
    pool,
    { role: 'dispatch', id: 'disp-user-1' },
    targetWIB
  );
  assert.equal(dispatch1Res.roleScope, 'PERSONAL_DISPATCH');
  assert.equal(dispatch1Res.totalAuthorizedToday, 1);
  assert.deepEqual(dispatch1Res.tickets.map(t => t.id), ['t-d1']);
  assert.equal(dispatch1Res.summary.totalInCenter, 1);
  assert.equal(dispatch1Res.summary.approvedDone, 1);
  assert.equal(dispatch1Res.summary.approvedPending, 0);

  // Dispatch 2 gets ONLY t-d2
  const dispatch2Res = buildTicketMyRepublicDailyMonitoringPayload(
    pool,
    { role: 'dispatch', id: 'disp-user-2' },
    targetWIB
  );
  assert.equal(dispatch2Res.totalAuthorizedToday, 1);
  assert.deepEqual(dispatch2Res.tickets.map(t => t.id), ['t-d2']);
  assert.equal(dispatch2Res.summary.approvedPending, 1);
});

test('Same-day re-open and re-approval deduplicates WO rows while preserving latest approval & history', () => {
  const targetWIB = '2026-11-29';

  const reapprovedSameDay = makeBaseTicket({
    id: 't-reapp-1',
    woNumber: 'WO-REAPP-001',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvedAt: '2026-11-29T06:00:00.000Z',
    approvedBy: 'Dispatch B',
    approvedById: 'disp-b',
    approvalNotes: 'Re-approved setelah foto FAT diperbaiki',
    reopenCount: 1,
    approvalHistory: [
      {
        id: 'app-2',
        timestamp: '2026-11-29T06:00:00.000Z',
        approvedBy: 'Dispatch B',
        approvedById: 'disp-b',
        approvalStatus: 'APPROVED',
        dispatchApprovalStatus: 'Approved - Done',
        woAgentStatus: 'Done',
        ticketResult: 'Closed',
        approvalNotes: 'Re-approved setelah foto FAT diperbaiki'
      },
      {
        id: 'app-1',
        timestamp: '2026-11-29T02:00:00.000Z',
        approvedBy: 'Dispatch A',
        approvedById: 'disp-a',
        approvalStatus: 'APPROVED',
        dispatchApprovalStatus: 'Approved - Done',
        woAgentStatus: 'Done',
        ticketResult: 'Closed',
        approvalNotes: 'Initial approval'
      }
    ],
    reopenHistory: [
      {
        id: 'reopen-1',
        timestamp: '2026-11-29T04:00:00.000Z',
        performedBy: 'Dispatch A',
        performedById: 'disp-a',
        reason: 'Foto FAT buram, perlu revisi'
      }
    ]
  });

  // Duplicate reference in input array is deduplicated to 1 row
  const saRes = buildTicketMyRepublicDailyMonitoringPayload(
    [reapprovedSameDay, reapprovedSameDay],
    { role: 'super_admin', id: 'sa-1' },
    targetWIB
  );
  assert.equal(saRes.tickets.length, 1);
  assert.equal(saRes.summary.totalInCenter, 1);
  assert.equal(saRes.summary.totalAlreadyReopened, 1);
  assert.equal(getDispatchApprovalHistoryList(saRes.tickets[0]).length, 2);

  // Latest today approval belongs to Dispatch B
  const dispBRes = buildTicketMyRepublicDailyMonitoringPayload(
    [reapprovedSameDay],
    { role: 'dispatch', id: 'disp-b' },
    targetWIB
  );
  assert.equal(dispBRes.tickets.length, 1);

  const dispARes = buildTicketMyRepublicDailyMonitoringPayload(
    [reapprovedSameDay],
    { role: 'dispatch', id: 'disp-a' },
    targetWIB
  );
  assert.equal(dispARes.tickets.length, 0);
});

test('Backend & routing RBAC contract: /api/work-orders/ticket-myrepublic restricts non-Dispatch/Admin and enforces server identity', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const guardSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/routeAccessGuard.tsx'), 'utf8');

  const routeIdx = serverSrc.indexOf("app.get('/api/work-orders/ticket-myrepublic'");
  assert.ok(routeIdx !== -1, 'GET /api/work-orders/ticket-myrepublic route must exist in server.ts');
  const routeSlice = serverSrc.slice(routeIdx, routeIdx + 2600);
  assert.ok(routeSlice.includes("user.role !== 'super_admin' && user.role !== 'dispatch'"));
  assert.ok(routeSlice.includes('res.status(403)'));
  assert.ok(routeSlice.includes('getJakartaDateStringServer(getNow())'));
  assert.ok(routeSlice.includes('buildTicketMyRepublicDailyMonitoringPayload'));
  assert.ok(routeSlice.includes('id: user.id'));

  const ticketsCaseIdx = appSrc.indexOf("case 'tickets':");
  assert.ok(ticketsCaseIdx !== -1, "case 'tickets': must exist in src/App.tsx");
  const ticketsCaseSlice = appSrc.slice(ticketsCaseIdx, ticketsCaseIdx + 650);
  assert.ok(ticketsCaseSlice.includes("case 'wo_management':"));
  assert.ok(ticketsCaseSlice.includes('evaluateRouteAccess(activeTab, currentUser.role, hasPermission)'));
  assert.ok(ticketsCaseSlice.includes('<RestrictedAccessView'));
  assert.ok(ticketsCaseSlice.includes('Akses Dibatasi: Tiket WO'));

  const guardIdx = guardSrc.indexOf("if (cleanRoute === 'tickets' || cleanRoute === 'wo_management')");
  assert.ok(guardIdx !== -1, 'tickets/wo_management route guard must exist in src/utils/routeAccessGuard.tsx');
  const guardSlice = guardSrc.slice(guardIdx, guardIdx + 450);
  assert.ok(guardSlice.includes("normRole !== 'super_admin' && normRole !== 'dispatch'"));
  assert.ok(guardSlice.includes('allowed: false'));
  assert.ok(guardSlice.includes('Akses Dibatasi: Tiket WO'));
});

test('WO Assigned: includes only active WOs with valid technician/installer assignment and excludes Unassigned, deleted, archived', () => {
  const assignedWithId = makeBaseTicket({
    id: 't-assigned-id',
    woNumber: 'WO-ASSIGN-001',
    installerId: 'inst-1',
    installerName: 'Andi Saputra',
    statusWOAgent: 'Assigned',
    statusWOInstaller: 'Assigned'
  });

  const assignedLegacyName = makeBaseTicket({
    id: 't-assigned-legacy',
    woNumber: 'WO-ASSIGN-002',
    installerId: undefined,
    assignedTo: 'Rudi Teknisi',
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'In Progress'
  });

  const unassignedExplicit = makeBaseTicket({
    id: 't-unassigned-1',
    woNumber: 'WO-UNASSIGN-003',
    installerId: undefined,
    installerName: undefined,
    assignedTo: undefined,
    statusWOAgent: 'Pending',
    statusWOInstaller: 'Unassigned'
  });

  const unassignedPlaceholder = makeBaseTicket({
    id: 't-unassigned-placeholder',
    woNumber: 'WO-UNASSIGN-004',
    installerId: '-',
    installerName: 'Belum Assign',
    assignedTo: 'null',
    statusWOInstaller: 'Assigned'
  });

  const unassignedStatusWithName = makeBaseTicket({
    id: 't-unassigned-status',
    woNumber: 'WO-UNASSIGN-005',
    installerId: 'inst-1',
    installerName: 'Andi Saputra',
    statusWOInstaller: 'Unassigned'
  });

  const deletedAssigned = makeBaseTicket({
    id: 't-deleted',
    woNumber: 'WO-DEL-006',
    installerId: 'inst-1',
    installerName: 'Andi Saputra',
    statusWOInstaller: 'Assigned',
    isDeleted: true
  });

  const archivedAssigned = makeBaseTicket({
    id: 't-archived',
    woNumber: 'WO-ARCH-007',
    installerId: 'inst-1',
    installerName: 'Andi Saputra',
    statusWOInstaller: 'Assigned',
    isArchived: true
  });

  assert.equal(cleanMeaningfulField('Unassigned'), '');
  assert.equal(cleanMeaningfulField('Andi Saputra'), 'Andi Saputra');
  assert.equal(isTicketAssignedToTechnician(assignedWithId), true);
  assert.equal(isTicketAssignedToTechnician(assignedLegacyName), true);
  assert.equal(isTicketAssignedToTechnician(unassignedExplicit), false);
  assert.equal(isTicketAssignedToTechnician(unassignedPlaceholder), false);
  assert.equal(isTicketAssignedToTechnician(unassignedStatusWithName), false);
  assert.equal(isTicketAssignedToTechnician(deletedAssigned), false);
  assert.equal(isTicketAssignedToTechnician(archivedAssigned), false);

  const pool = [
    assignedWithId,
    assignedLegacyName,
    unassignedExplicit,
    unassignedPlaceholder,
    unassignedStatusWithName,
    deletedAssigned,
    archivedAssigned
  ];

  // Role scope: Superadmin & Dispatch allowed; Leader & Installer excluded
  assert.equal(scopeWoAssignedPool(pool, pool, 'super_admin').length, 2);
  assert.equal(scopeWoAssignedPool(pool, pool, 'dispatch').length, 2);
  assert.equal(scopeWoAssignedPool(pool, pool, 'leader').length, 0);
  assert.equal(scopeWoAssignedPool(pool, pool, 'installer').length, 0);
});

test('WO Assigned: 12-column mapping, search, 6 filters, sorting, and server payload pagination work deterministically', () => {
  const t1 = makeBaseTicket({
    id: 'wo-1',
    woNumber: 'WO-20261129-101',
    date: '2026-11-28',
    idCustomer: '1112223',
    customerName: 'Sari Indah',
    contractorName: 'PT Alpha Fiber',
    contactorName: 'PT Alpha Fiber',
    area: 'Jakarta Selatan',
    clusterName: 'Kemang Timur',
    installerId: 'inst-a',
    installerName: 'Bambang',
    appointmentDate: '2026-11-29',
    slotTime: '09:00 - 11:00',
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'On Site',
    approvalStatus: 'NONE'
  });

  const t2 = makeBaseTicket({
    id: 'wo-2',
    woNumber: 'WO-20261129-102',
    date: '2026-11-29',
    idCustomer: '7654321',
    customerName: 'Agus Pratama',
    contractorName: 'PT Beta Net',
    contactorName: 'PT Beta Net',
    area: 'Jakarta Barat',
    clusterName: 'Puri Indah',
    installerId: 'inst-b',
    installerName: 'Cahyo',
    appointmentDate: '2026-11-30',
    slotTime: '13:00 - 15:00',
    statusWOAgent: 'Done',
    statusWOInstaller: 'Completed',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done'
  });

  const row1 = toWoAssignedRow(t1);
  assert.equal(row1.woNumber, 'WO-20261129-101');
  assert.equal(row1.tanggalWo, '2026-11-28');
  assert.equal(row1.idCustomer, '1112223');
  assert.equal(row1.customerName, 'Sari Indah');
  assert.equal(row1.contractorName, 'PT Alpha Fiber');
  assert.equal(row1.area, 'Jakarta Selatan');
  assert.equal(row1.cluster, 'Kemang Timur');
  assert.equal(row1.installer, 'Bambang');
  assert.equal(row1.appointmentDate, '2026-11-29');
  assert.equal(row1.slotTime, '09:00 - 11:00');
  assert.equal(row1.statusWo, 'In Progress');
  assert.equal(row1.statusApproval, 'Belum Verifikasi');

  const filteredBySearch = filterAndSortWoAssignedTickets(
    [t1, t2],
    {
      searchQuery: '7654321',
      area: 'ALL',
      contractor: 'ALL',
      cluster: 'ALL',
      installer: 'ALL',
      tanggalWoFrom: '',
      tanggalWoTo: ''
    },
    'woNumber',
    'asc'
  );
  assert.equal(filteredBySearch.length, 1);
  assert.equal(filteredBySearch[0].ticket.id, 'wo-2');

  const filteredByMulti = filterAndSortWoAssignedTickets(
    [t1, t2],
    {
      searchQuery: '',
      area: 'Jakarta Selatan',
      contractor: 'PT Alpha Fiber',
      cluster: 'Kemang Timur',
      installer: 'Bambang',
      tanggalWoFrom: '2026-11-28',
      tanggalWoTo: '2026-11-28'
    },
    'customerName',
    'asc'
  );
  assert.equal(filteredByMulti.length, 1);
  assert.equal(filteredByMulti[0].ticket.id, 'wo-1');

  // Server payload deduplicates, generates sorted facets, and paginates deterministically
  const payload = buildTicketMyRepublicWoAssignedPayload(
    [t1, t2, t1],
    { role: 'dispatch', id: 'disp-1' },
    { sortBy: 'woNumber', sortDir: 'asc', page: 2, limit: 1 }
  );
  assert.equal(payload.totalAssigned, 2);
  assert.equal(payload.total, 2);
  assert.equal(payload.totalPages, 2);
  assert.equal(payload.page, 2);
  assert.equal(payload.tickets.length, 1);
  assert.equal(payload.tickets[0].id, 'wo-2');
  assert.deepEqual(payload.facets.areas, ['Jakarta Barat', 'Jakarta Selatan']);
  assert.deepEqual(payload.facets.contractors, ['PT Alpha Fiber', 'PT Beta Net']);
  assert.deepEqual(payload.facets.clusters, ['Kemang Timur', 'Puri Indah']);
  assert.deepEqual(payload.facets.installers, ['Bambang', 'Cahyo']);
});

test('Backend RBAC contract: /api/work-orders/ticket-myrepublic/assigned restricts non-Dispatch/Admin', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

  const routeIdx = serverSrc.indexOf("app.get('/api/work-orders/ticket-myrepublic/assigned'");
  assert.ok(routeIdx !== -1, 'GET /api/work-orders/ticket-myrepublic/assigned route must exist in server.ts');
  const routeSlice = serverSrc.slice(routeIdx, routeIdx + 4500);
  assert.ok(routeSlice.includes("user.role !== 'super_admin' && user.role !== 'dispatch'"));
  assert.ok(routeSlice.includes('res.status(403)'));
  assert.ok(routeSlice.includes('validateWoAssignedDateRange'));
  assert.ok(routeSlice.includes('buildTicketMyRepublicWoAssignedPayload'));
  assert.ok(routeSlice.includes('getTicketMyRepublicAssignedCandidatesFromSupabase'));
});

test('WO Assigned Multi-Filter (Scenarios 1-9): 5 filters (Area, Contractor, Cluster, Installer, Tanggal WO range), AND logic, search, and reset (Appointment Date filter removed)', () => {
  const dataset: Ticket[] = [
    makeBaseTicket({
      id: 'mf-1',
      woNumber: 'WO-20261210-001',
      idCustomer: 'CUST-101',
      customerName: 'Andi Wijaya',
      area: 'Area A',
      contractorName: 'Contractor X',
      contactorName: 'Contractor X',
      clusterName: 'Cluster 01',
      installerId: 'inst-b',
      installerName: 'Teknisi B',
      date: '2026-12-10',
      appointmentDate: '2026-12-12',
      createdAt: '2026-12-01T01:00:00.000Z',
      dateUpload: '2026-12-01',
      statusWOInstaller: 'Assigned'
    }),
    makeBaseTicket({
      id: 'mf-2',
      woNumber: 'WO-20261215-002',
      idCustomer: 'CUST-102',
      customerName: 'Budi Santoso',
      area: 'Area A',
      contractorName: 'Contractor X',
      contactorName: 'Contractor X',
      clusterName: 'Cluster 02',
      installerId: 'inst-b',
      installerName: 'Teknisi B',
      date: '2026-12-15',
      appointmentDate: '2026-12-18',
      createdAt: '2026-12-02T01:00:00.000Z',
      statusWOInstaller: 'In Progress'
    }),
    makeBaseTicket({
      id: 'mf-3',
      woNumber: 'WO-20261212-003',
      idCustomer: 'CUST-103',
      customerName: 'Citra Lestari',
      area: 'Area A',
      contractorName: 'Contractor Y',
      contactorName: 'Contractor Y',
      clusterName: 'Cluster 01',
      installerId: 'inst-c',
      installerName: 'Teknisi C',
      date: '2026-12-12',
      appointmentDate: '2026-12-15',
      statusWOInstaller: 'Assigned'
    }),
    makeBaseTicket({
      id: 'mf-4',
      woNumber: 'WO-20261213-004',
      idCustomer: 'CUST-104',
      customerName: 'Dedi Kurniawan',
      area: 'Area B',
      contractorName: 'Contractor Z',
      contactorName: 'Contractor Z',
      clusterName: 'Cluster 03',
      installerId: 'inst-b',
      installerName: 'Teknisi B',
      date: '2026-12-13',
      appointmentDate: '2026-12-14',
      statusWOInstaller: 'Assigned'
    }),
    makeBaseTicket({
      id: 'mf-5-empty-appt',
      woNumber: 'WO-20261212-005',
      idCustomer: 'CUST-105',
      customerName: 'Eka Putri',
      area: 'Area A',
      contractorName: 'Contractor X',
      contactorName: 'Contractor X',
      clusterName: 'Cluster 01',
      installerId: 'inst-b',
      installerName: 'Teknisi B',
      date: '2026-12-12',
      createdAt: '2026-12-14T02:00:00.000Z',
      dateUpload: '2026-12-14',
      appointmentDate: '',
      statusWOInstaller: 'Assigned'
    })
  ];

  // Snapshot original statuses to verify zero mutation during filtering
  const initialStatuses = dataset.map(t => `${t.id}:${t.statusWOInstaller}:${t.installerName}`);

  // 1. Filter Area saja
  const areaOnly = buildTicketMyRepublicWoAssignedPayload(dataset, { role: 'dispatch', id: 'd1' }, { area: 'Area A' });
  assert.equal(areaOnly.total, 4);
  assert.deepEqual(areaOnly.facets.contractors, ['Contractor X', 'Contractor Y']); // Dynamic: Contractor Z excluded
  assert.deepEqual(areaOnly.facets.clusters, ['Cluster 01', 'Cluster 02']);

  // 2. Filter Contractor saja
  const contractorOnly = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'dispatch', id: 'd1' },
    { contractor: 'Contractor X' }
  );
  assert.equal(contractorOnly.total, 3);
  assert.deepEqual(contractorOnly.facets.clusters, ['Cluster 01', 'Cluster 02']);

  // Dynamic Area + Contractor -> Cluster narrows further
  const areaAndContractor = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'dispatch', id: 'd1' },
    { area: 'Area A', contractor: 'Contractor Y' }
  );
  assert.deepEqual(areaAndContractor.facets.clusters, ['Cluster 01']);
  assert.deepEqual(areaAndContractor.facets.installers, ['Teknisi C']);

  // 3. Filter Cluster saja
  const clusterOnly = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'dispatch', id: 'd1' },
    { cluster: 'Cluster 01' }
  );
  assert.equal(clusterOnly.total, 3);

  // 4. Filter Installer saja
  const installerOnly = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'dispatch', id: 'd1' },
    { installer: 'Teknisi B' }
  );
  assert.equal(installerOnly.total, 4);

  // 5. Filter Tanggal WO range (inclusive boundaries 2026-12-10 .. 2026-12-15)
  const woRangeRes = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'dispatch', id: 'd1' },
    { tanggalWoFrom: '2026-12-10', tanggalWoTo: '2026-12-15', limit: 'ALL' }
  );
  assert.equal(woRangeRes.total, 5);
  const woRangeNarrow = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'dispatch', id: 'd1' },
    { tanggalWoFrom: '2026-12-10', tanggalWoTo: '2026-12-12', limit: 'ALL' }
  );
  assert.deepEqual(
    woRangeNarrow.tickets.map(t => t.id).sort(),
    ['mf-1', 'mf-3', 'mf-5-empty-appt']
  );

  // Appointment Date column & sorting remain intact even though Appointment Date filter was removed
  const sortedByAppt = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'dispatch', id: 'd1' },
    { sortBy: 'appointmentDate', sortDir: 'desc', limit: 'ALL' }
  );
  assert.equal(sortedByAppt.tickets[0].id, 'mf-2');
  assert.equal(toWoAssignedRow(sortedByAppt.tickets[0]).appointmentDate, '2026-12-18');

  // Validation rejects endDate < startDate
  assert.equal(validateWoAssignedDateRange('2026-12-15', '2026-12-10', 'Tanggal WO').valid, false);
  assert.equal(validateWoAssignedDateRange('2026-12-10', '2026-12-15', 'Tanggal WO').valid, true);

  // 6. Combined AND filter across all 5 remaining filters simultaneously (mf-5-empty-appt is NOT excluded by empty appointmentDate)
  const combinedAll5 = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'super_admin', id: 'sa1' },
    {
      area: 'Area A',
      contractor: 'Contractor X',
      cluster: 'Cluster 01',
      installer: 'Teknisi B',
      tanggalWoFrom: '2026-12-10',
      tanggalWoTo: '2026-12-15',
      sortBy: 'woNumber',
      sortDir: 'asc'
    }
  );
  assert.equal(combinedAll5.total, 2);
  assert.equal(combinedAll5.totalAssigned, 5);
  assert.deepEqual(
    combinedAll5.tickets.map(t => t.id),
    ['mf-1', 'mf-5-empty-appt']
  );

  // 7. Search bar (WO Number / Customer Name / Customer ID) combined with all 5 filters
  const searchMatchById = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'super_admin', id: 'sa1' },
    {
      search: 'CUST-101',
      area: 'Area A',
      contractor: 'Contractor X',
      cluster: 'Cluster 01',
      installer: 'Teknisi B',
      tanggalWoFrom: '2026-12-10',
      tanggalWoTo: '2026-12-15'
    }
  );
  assert.equal(searchMatchById.total, 1);
  assert.equal(searchMatchById.tickets[0].id, 'mf-1');

  const searchMismatch = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'super_admin', id: 'sa1' },
    {
      search: 'CUST-102', // belongs to Cluster 02, so AND with Cluster 01 yields 0
      area: 'Area A',
      contractor: 'Contractor X',
      cluster: 'Cluster 01',
      installer: 'Teknisi B',
      tanggalWoFrom: '2026-12-10',
      tanggalWoTo: '2026-12-15'
    }
  );
  assert.equal(searchMismatch.total, 0);

  // 8. Reset Filters restores full authorized count (Menampilkan: 5 / 5 WO)
  const resetPayload = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'super_admin', id: 'sa1' },
    {}
  );
  assert.equal(resetPayload.total, 5);
  assert.equal(resetPayload.totalAssigned, 5);

  // Verify zero mutation of WO records
  assert.deepEqual(
    dataset.map(t => `${t.id}:${t.statusWOInstaller}:${t.installerName}`),
    initialStatuses
  );
});

test('TODAY Indicator (Scenarios 10-14): strict Asia/Jakarta WIB comparison on Tanggal WO only & midnight rollover', () => {
  const todayWib = '2026-12-08';

  // 10. Tanggal WO = today WIB shows TODAY even if appointmentDate is a different date
  const woTodayDiffAppt = makeBaseTicket({
    id: 'today-1',
    date: '2026-12-08',
    appointmentDate: '2026-12-12'
  });
  assert.equal(isTanggalWoTodayWIB(woTodayDiffAppt, todayWib), true);
  assert.equal(isTanggalWoTodayWIB(toWoAssignedRow(woTodayDiffAppt).tanggalWo, todayWib), true);

  // Reverse: appointmentDate = today WIB, but Tanggal WO = yesterday -> must NOT show TODAY
  const apptTodayWoYesterday = makeBaseTicket({
    id: 'appt-today-wo-yest',
    date: '2026-12-07',
    appointmentDate: '2026-12-08'
  });
  assert.equal(isTanggalWoTodayWIB(apptTodayWoYesterday, todayWib), false);

  // 11. Tanggal WO yesterday -> NO TODAY
  const woYesterday = makeBaseTicket({ id: 'yest-1', date: '2026-12-07' });
  assert.equal(isTanggalWoTodayWIB(woYesterday, todayWib), false);

  // 12. Tanggal WO tomorrow -> NO TODAY
  const woTomorrow = makeBaseTicket({ id: 'tmr-1', date: '2026-12-09' });
  assert.equal(isTanggalWoTodayWIB(woTomorrow, todayWib), false);

  // 13. Tanggal WO empty or invalid -> NO TODAY (must NOT coerce 2026-02-30 or invalid text)
  const woEmpty = makeBaseTicket({
    id: 'empty-1',
    date: '',
    ticketDate: '',
    dateUpload: '',
    createdAt: ''
  });
  assert.equal(getTicketCreatedWoDateWIB(woEmpty), '');
  assert.equal(isTanggalWoTodayWIB(woEmpty, todayWib), false);
  assert.equal(isTanggalWoTodayWIB('', todayWib), false);
  assert.equal(isTanggalWoTodayWIB('-', todayWib), false);
  assert.equal(isTanggalWoTodayWIB('invalid-date', todayWib), false);
  assert.equal(isTanggalWoTodayWIB('2026-02-30', todayWib), false);
  assert.equal(isTanggalWoTodayWIB('99/99/2026', todayWib), false);
  const woInvalidFields = makeBaseTicket({
    id: 'invalid-fields',
    date: '2026-02-30',
    ticketDate: 'invalid',
    dateUpload: '-',
    createdAt: ''
  });
  assert.equal(getTicketCreatedWoDateWIB(woInvalidFields), '');
  assert.equal(isTanggalWoTodayWIB(woInvalidFields, todayWib), false);

  // 14. Asia/Jakarta UTC midnight rollover boundaries
  // 2026-12-07T16:59:59.999Z = 2026-12-07 23:59:59.999 WIB -> NOT today (2026-12-08)
  const utcJustBeforeJakartaMidnight = makeBaseTicket({
    id: 'utc-before',
    date: '2026-12-07T16:59:59.999Z',
    appointmentDate: '2026-12-08'
  });
  assert.equal(getTicketCreatedWoDateWIB(utcJustBeforeJakartaMidnight), '2026-12-07');
  assert.equal(isTanggalWoTodayWIB(utcJustBeforeJakartaMidnight, '2026-12-08'), false);

  // 2026-12-07T17:30:00.000Z = 2026-12-08 00:30:00.000 WIB -> TODAY (2026-12-08)
  const utcAfterJakartaMidnight = makeBaseTicket({
    id: 'utc-after',
    date: '2026-12-07T17:30:00.000Z',
    appointmentDate: '2026-12-09'
  });
  assert.equal(getTicketCreatedWoDateWIB(utcAfterJakartaMidnight), '2026-12-08');
  assert.equal(isTanggalWoTodayWIB(utcAfterJakartaMidnight, '2026-12-08'), true);

  // Automatic date rollover to next Jakarta day (2026-12-09):
  // 2026-12-08 WO stops showing TODAY and 2026-12-09 WO automatically shows TODAY
  assert.equal(isTanggalWoTodayWIB(utcAfterJakartaMidnight, '2026-12-09'), false);
  assert.equal(isTanggalWoTodayWIB(woTomorrow, '2026-12-09'), true);
});

test('WO Assigned Daily Count (WIB): strict verified assignment timestamps, deduplication, no fallback, midnight rollover & RBAC', () => {
  const todayWib = '2026-12-08';

  const assignedToday = makeBaseTicket({
    id: 'assign-today-1',
    woNumber: 'WO-DAILY-001',
    date: '2026-12-01', // old Tanggal WO
    appointmentDate: '2026-12-15', // future Appointment Date
    installerId: 'inst-1',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-12-08T02:00:00.000Z' // 09:00 WIB today
  });

  const assignedYesterdayOnly = makeBaseTicket({
    id: 'assign-yest-1',
    woNumber: 'WO-DAILY-002',
    date: '2026-12-08', // today Tanggal WO MUST NOT count!
    appointmentDate: '2026-12-08', // today Appointment Date MUST NOT count!
    installerId: 'inst-1',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-12-07T16:59:59.999Z', // 23:59:59.999 WIB yesterday
    updatedAt: '2026-12-08T05:00:00.000Z' // today updatedAt MUST NOT count!
  });

  const assignedExactWibStart = makeBaseTicket({
    id: 'assign-wib-start',
    woNumber: 'WO-DAILY-003',
    installerId: 'inst-2',
    installerName: 'Teknisi B',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-12-07T17:00:00.000Z' // 00:00:00.000 WIB today
  });

  const assignedExactWibEnd = makeBaseTicket({
    id: 'assign-wib-end',
    woNumber: 'WO-DAILY-004',
    installerId: 'inst-2',
    installerName: 'Teknisi B',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-12-08T16:59:59.999Z' // 23:59:59.999 WIB today
  });

  const assignedNextDayMidnight = makeBaseTicket({
    id: 'assign-next-day',
    woNumber: 'WO-DAILY-005',
    installerId: 'inst-2',
    installerName: 'Teknisi B',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-12-08T17:00:00.000Z' // 00:00:00.000 WIB tomorrow (2026-12-09)
  });

  const assignedYesterdayReassignedToday = makeBaseTicket({
    id: 'assign-yest-reassign-today',
    woNumber: 'WO-DAILY-006',
    installerId: 'inst-3',
    installerName: 'Teknisi C',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-12-06T03:00:00.000Z',
    reassignedAt: '2026-12-08T04:15:00.000Z'
  });

  const assignedAndReassignedSameDay = makeBaseTicket({
    id: 'assign-and-reassign-today',
    woNumber: 'WO-DAILY-007',
    installerId: 'inst-3',
    installerName: 'Teknisi C',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-12-08T01:00:00.000Z',
    reassignedAt: '2026-12-08T06:30:00.000Z'
  });

  const legacyDateAssignTechToday = makeBaseTicket({
    id: 'assign-legacy-today',
    woNumber: 'WO-DAILY-008',
    installerId: 'inst-4',
    installerName: 'Teknisi D',
    statusWOInstaller: 'Assigned',
    assignedAt: undefined,
    reassignedAt: undefined,
    dateAssignTechnician: '2026-12-08T03:00:00.000Z'
  });

  const noAssignmentTimestampFallbackTrap = makeBaseTicket({
    id: 'assign-no-ts',
    woNumber: 'WO-DAILY-009',
    date: '2026-12-08',
    ticketDate: '2026-12-08',
    dateUpload: '2026-12-08',
    appointmentDate: '2026-12-08',
    createdAt: '2026-12-08T01:00:00.000Z',
    updatedAt: '2026-12-08T02:00:00.000Z',
    installerId: 'inst-4',
    installerName: 'Teknisi D',
    statusWOInstaller: 'Assigned',
    assignedAt: undefined,
    reassignedAt: undefined,
    dateAssignTechnician: undefined
  });

  const invalidAssignmentTimestamp = makeBaseTicket({
    id: 'assign-invalid-ts',
    woNumber: 'WO-DAILY-010',
    installerId: 'inst-4',
    installerName: 'Teknisi D',
    statusWOInstaller: 'Assigned',
    assignedAt: '2026-02-30T10:00:00.000Z',
    reassignedAt: 'invalid-date',
    dateAssignTechnician: '-'
  });

  const unassignedToday = makeBaseTicket({
    id: 'unassigned-today',
    woNumber: 'WO-DAILY-011',
    installerId: '',
    installerName: '',
    statusWOInstaller: 'Unassigned',
    assignedAt: '2026-12-08T05:00:00.000Z'
  });

  const deletedToday = makeBaseTicket({
    id: 'deleted-today',
    woNumber: 'WO-DAILY-012',
    installerId: 'inst-1',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Assigned',
    isDeleted: true,
    assignedAt: '2026-12-08T05:00:00.000Z'
  });

  const archivedToday = makeBaseTicket({
    id: 'archived-today',
    woNumber: 'WO-DAILY-013',
    installerId: 'inst-1',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Assigned',
    isArchived: true,
    assignedAt: '2026-12-08T05:00:00.000Z'
  });

  // Duplicate event/row entries for the same WO ID on the same day must only count ONCE
  const pool = [
    assignedToday,
    { ...assignedToday },
    assignedYesterdayOnly,
    assignedExactWibStart,
    assignedExactWibEnd,
    assignedNextDayMidnight,
    assignedYesterdayReassignedToday,
    assignedAndReassignedSameDay,
    { ...assignedAndReassignedSameDay },
    legacyDateAssignTechToday,
    noAssignmentTimestampFallbackTrap,
    invalidAssignmentTimestamp,
    unassignedToday,
    deletedToday,
    archivedToday
  ];

  // Valid unique WOs assigned on 2026-12-08 WIB:
  // 001, 003, 004, 006, 007, 008 => 6
  assert.equal(isTicketAssignedTodayWIB(assignedToday, todayWib), true);
  assert.equal(isTicketAssignedTodayWIB(assignedYesterdayOnly, todayWib), false);
  assert.equal(isTicketAssignedTodayWIB(assignedExactWibStart, todayWib), true);
  assert.equal(isTicketAssignedTodayWIB(assignedExactWibEnd, todayWib), true);
  assert.equal(isTicketAssignedTodayWIB(assignedNextDayMidnight, todayWib), false);
  assert.equal(isTicketAssignedTodayWIB(assignedYesterdayReassignedToday, todayWib), true);
  assert.equal(isTicketAssignedTodayWIB(assignedAndReassignedSameDay, todayWib), true);
  assert.equal(isTicketAssignedTodayWIB(legacyDateAssignTechToday, todayWib), true);
  assert.equal(getTicketLatestAssignmentTimestamp(noAssignmentTimestampFallbackTrap), '');
  assert.equal(isTicketAssignedTodayWIB(noAssignmentTimestampFallbackTrap, todayWib), false);
  assert.equal(getTicketLatestAssignmentTimestamp(invalidAssignmentTimestamp), '');
  assert.equal(isTicketAssignedTodayWIB(invalidAssignmentTimestamp, todayWib), false);
  assert.equal(isTicketAssignedTodayWIB(unassignedToday, todayWib), false);
  assert.equal(isTicketAssignedTodayWIB(deletedToday, todayWib), false);
  assert.equal(isTicketAssignedTodayWIB(archivedToday, todayWib), false);

  assert.equal(countTicketMyRepublicWoAssignedToday(pool, pool, 'super_admin', todayWib), 6);
  assert.equal(countTicketMyRepublicWoAssignedToday(pool, pool, 'dispatch', todayWib), 6);
  assert.equal(countTicketMyRepublicWoAssignedToday(pool, pool, 'leader', todayWib), 0);
  assert.equal(countTicketMyRepublicWoAssignedToday(pool, pool, 'installer', todayWib), 0);

  // Payload exposes totalAssignedToday while preserving totalAssigned (10 valid active assigned WOs)
  const payloadToday = buildTicketMyRepublicWoAssignedPayload(
    pool,
    { role: 'super_admin', id: 'sa-1' },
    {},
    todayWib
  );
  assert.equal(payloadToday.totalAssigned, 10);
  assert.equal(payloadToday.totalAssignedToday, 6);

  // Rollover to 2026-12-09 WIB: only assign-next-day matches (1)
  const payloadTomorrow = buildTicketMyRepublicWoAssignedPayload(
    pool,
    { role: 'dispatch', id: 'disp-1' },
    {},
    '2026-12-09'
  );
  assert.equal(payloadTomorrow.totalAssigned, 10);
  assert.equal(payloadTomorrow.totalAssignedToday, 1);

  // Sync signature changes when assignment timestamp changes
  const sigBefore = computeWoAssignedSyncSignature([noAssignmentTimestampFallbackTrap]);
  const sigAfter = computeWoAssignedSyncSignature([
    { ...noAssignmentTimestampFallbackTrap, assignedAt: '2026-12-08T09:00:00.000Z' }
  ]);
  assert.notEqual(sigBefore, sigAfter);
});



