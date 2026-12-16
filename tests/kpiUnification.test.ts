import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { Ticket, User, WOKpiFilterKey } from '../src/types/index.ts';
import {
  KPI_DEFINITIONS,
  KPI_FILTER_LABELS,
  DASHBOARD_TIER1_HEADLINE_KEYS,
  DASHBOARD_TIER2_LIFECYCLE_KEYS,
  DASHBOARD_TIER3_APPROVAL_KEYS,
  INSTALLER_PRIMARY_KPI_KEYS,
  INSTALLER_FIELD_MATRIX_KEYS,
  LEADER_PROGRESS_KPI_ITEMS
} from '../src/constants/kpiDefinitions.ts';
import {
  computeClientKpiSummary,
  computeSharedOperationalMetrics,
  computeMapKpiStats,
  classifyWoMapStatus,
  computeFieldDispatchCounts,
  computeInstallerPrimaryKpiCounts,
  matchesKpiFilter
} from '../src/services/woLifecycleService.ts';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

const TODAY_WIB = '2026-12-11';

const SUPER_ADMIN: User = {
  id: 'usr_super_1',
  name: 'Super Admin Ops',
  username: 'superadmin',
  role: 'super_admin',
  active: true
};

const LEADER_USER: User = {
  id: 'usr_leader_1',
  name: 'Leader Bandung',
  username: 'leader_bdg',
  role: 'leader',
  contractor: 'PT Fiberindo',
  area: 'Bandung 01',
  active: true
};

function makeTicket(overrides: Partial<Ticket>): Ticket {
  return {
    id: overrides.id || `wo_${Math.random().toString(36).slice(2, 8)}`,
    woNumber: overrides.woNumber || 'WO-0001',
    idCustomer: 'CUST-1001',
    customerName: 'Pelanggan Uji',
    customerPhone: '081234567890',
    address: 'Jl. Merdeka No. 1',
    area: 'Bandung 01',
    contractorName: 'PT Fiberindo',
    contactorName: 'PT Fiberindo',
    leaderName: 'Leader Bandung',
    appointmentDate: TODAY_WIB,
    slotTime: '09:00-11:00',
    ticketCategory: 'PSB',
    status: 'OPEN',
    statusWOInstaller: 'Assigned',
    statusWOAgent: 'In Progress',
    createdAt: `${TODAY_WIB}T01:00:00.000Z`,
    updatedAt: `${TODAY_WIB}T02:00:00.000Z`,
    ...overrides
  } as Ticket;
}

const SAMPLE_TICKETS: Ticket[] = [
  // 1. Unassigned
  makeTicket({
    id: 't_unassign',
    woNumber: 'WO-101',
    installerName: '',
    installerId: '',
    assignedTo: '',
    statusWOInstaller: 'Unassigned'
  }),
  // 2. Assigned, not checked in (Tugas Baru)
  makeTicket({
    id: 't_assigned',
    woNumber: 'WO-102',
    installerName: 'Teknisi A',
    installerId: 'inst_a',
    statusWOInstaller: 'Assigned'
  }),
  // 3. Checked-in / Progress with valid house photo
  makeTicket({
    id: 't_inprog',
    woNumber: 'WO-103',
    installerName: 'Teknisi A',
    installerId: 'inst_a',
    statusWOInstaller: 'In Progress',
    checkInAt: `${TODAY_WIB}T02:15:00.000Z`,
    workSessionStatus: 'Sedang Dikerjakan',
    houseLocation: {
      latitude: -6.9175,
      longitude: 107.6191,
      geotagStatus: 'valid',
      slotKey: 'customer_house',
      capturedAt: `${TODAY_WIB}T02:15:00.000Z`
    }
  }),
  // 4. Report Pending (Kendala)
  makeTicket({
    id: 't_pending',
    woNumber: 'WO-104',
    installerName: 'Teknisi B',
    installerId: 'inst_b',
    statusWOInstaller: 'Pending Technical',
    reportStatusLabel: 'PENDING',
    checkInAt: `${TODAY_WIB}T02:20:00.000Z`,
    houseLocation: {
      latitude: -6.9175,
      longitude: 107.6191,
      geotagStatus: 'valid',
      slotKey: 'customer_house',
      capturedAt: `${TODAY_WIB}T02:20:00.000Z`
    }
  }),
  // 5. Report Reschedule + Butuh Approval
  makeTicket({
    id: 't_resched',
    woNumber: 'WO-105',
    installerName: 'Teknisi B',
    installerId: 'inst_b',
    statusWOInstaller: 'Pending Technical',
    reportStatusLabel: 'RESCHEDULE',
    approvalStatus: 'BUTUH APPROVAL',
    checkInAt: `${TODAY_WIB}T02:30:00.000Z`
  }),
  // 6. Report Complete + Butuh Approval
  makeTicket({
    id: 't_approval',
    woNumber: 'WO-106',
    installerName: 'Teknisi A',
    installerId: 'inst_a',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'BUTUH APPROVAL',
    checkInAt: `${TODAY_WIB}T02:40:00.000Z`,
    checkOutAt: `${TODAY_WIB}T03:30:00.000Z`
  }),
  // 7. Approved Done + Closed
  makeTicket({
    id: 't_done',
    woNumber: 'WO-107',
    installerName: 'Teknisi A',
    installerId: 'inst_a',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'APPROVED',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    checkInAt: `${TODAY_WIB}T01:40:00.000Z`,
    checkOutAt: `${TODAY_WIB}T02:40:00.000Z`
  }),
  // 8. Approved Cancel + Closed
  makeTicket({
    id: 't_cancel',
    woNumber: 'WO-108',
    installerName: 'Teknisi C',
    installerId: 'inst_c',
    statusWOInstaller: 'Failed / Cancelled',
    reportStatusLabel: 'CANCEL',
    approvalStatus: 'APPROVED',
    statusWOAgent: 'Cancel',
    ticketResult: 'Closed'
  }),
  // 9. Revision Rejected
  makeTicket({
    id: 't_rev',
    woNumber: 'WO-109',
    installerName: 'Teknisi C',
    installerId: 'inst_c',
    statusWOInstaller: 'In Progress',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'REVISI',
    checkInAt: `${TODAY_WIB}T02:10:00.000Z`
  }),
  // 10. Different date (must be excluded from TODAY_WIB summary)
  makeTicket({
    id: 't_yesterday',
    woNumber: 'WO-110',
    appointmentDate: '2026-12-10',
    installerName: 'Teknisi A',
    installerId: 'inst_a'
  }),
  // 11. Deleted (must be excluded)
  makeTicket({
    id: 't_deleted',
    woNumber: 'WO-111',
    isDeleted: true,
    installerName: 'Teknisi A'
  })
];

test('Shared KPI Dictionary covers all WOKpiFilterKey entries with canonical terminology', () => {
  const expectedKeys: WOKpiFilterKey[] = [
    'total_today',
    'unassigned',
    'assigned',
    'not_checked_in',
    'checked_in_progress',
    'report_pending',
    'report_complete',
    'report_reschedule',
    'report_cancel',
    'butuh_approval',
    'approved',
    'approved_done',
    'approved_pending',
    'approved_reschedule',
    'approved_cancel',
    'revision_rejected',
    'revision_unassigned',
    'kendala_revisi',
    'closed',
    'unmapped_distribution',
    'field_checkin',
    'field_complete',
    'field_requested',
    'field_reschedule',
    'field_pending',
    'field_cancel'
  ];

  for (const key of expectedKeys) {
    const def = KPI_DEFINITIONS[key];
    assert.ok(def, `Missing KPI_DEFINITIONS entry for ${key}`);
    assert.equal(def.key, key);
    assert.ok(def.label.trim().length > 0, `Empty label for ${key}`);
    assert.ok(def.shortLabel.trim().length > 0, `Empty shortLabel for ${key}`);
    assert.ok(def.sublabel.trim().length > 0, `Empty sublabel for ${key}`);
    assert.equal(KPI_FILTER_LABELS[key], def.label, `KPI_FILTER_LABELS mismatch for ${key}`);
  }

  // Standardized canonical terms across menus
  assert.equal(KPI_DEFINITIONS.butuh_approval.label, 'Butuh Approval');
  assert.equal(KPI_DEFINITIONS.unassigned.label, 'Belum Assign');
  assert.equal(KPI_DEFINITIONS.checked_in_progress.label, 'Check-in / Progress');
  assert.equal(KPI_DEFINITIONS.revision_rejected.label, 'Perlu Revisi');
  assert.equal(KPI_DEFINITIONS.report_complete.shortLabel, 'Complete');
  assert.equal(KPI_DEFINITIONS.report_pending.shortLabel, 'Pending');
  assert.equal(KPI_DEFINITIONS.report_reschedule.shortLabel, 'Reschedule');
  assert.equal(KPI_DEFINITIONS.report_cancel.shortLabel, 'Cancel');

  // Tier groupings & role KPIs
  assert.deepEqual(DASHBOARD_TIER1_HEADLINE_KEYS, ['total_today', 'butuh_approval', 'unassigned']);
  assert.deepEqual(DASHBOARD_TIER2_LIFECYCLE_KEYS, [
    'checked_in_progress',
    'report_pending',
    'report_complete',
    'report_reschedule',
    'report_cancel'
  ]);
  assert.equal(DASHBOARD_TIER3_APPROVAL_KEYS.length, 8);
  assert.equal(INSTALLER_PRIMARY_KPI_KEYS.length, 4);
  assert.equal(INSTALLER_FIELD_MATRIX_KEYS.length, 6);
  assert.equal(LEADER_PROGRESS_KPI_ITEMS.length, 6);
});

test('Leader Hub & Monitoring Maps shared calculators produce identical numbers to computeClientKpiSummary', () => {
  const clientSummarySuper = computeClientKpiSummary(SAMPLE_TICKETS, SUPER_ADMIN, { dateWIB: TODAY_WIB });
  const clientSummaryLeader = computeClientKpiSummary(SAMPLE_TICKETS, LEADER_USER, { dateWIB: TODAY_WIB });

  // All 9 valid today tickets belong to PT Fiberindo / Bandung 01
  assert.equal(clientSummarySuper.counts.totalToday, 9);
  assert.deepEqual(clientSummaryLeader.counts, clientSummarySuper.counts);

  const todayActiveTickets = SAMPLE_TICKETS.filter(t => !t.isDeleted && !t.isArchived && t.appointmentDate === TODAY_WIB);

  // Leader Hub shared metrics
  const leaderSharedMetrics = computeSharedOperationalMetrics(todayActiveTickets);
  assert.deepEqual(leaderSharedMetrics.counts, clientSummarySuper.counts);
  assert.equal(leaderSharedMetrics.unassignedTickets.length, clientSummarySuper.counts.unassigned);

  // Monitoring Maps shared metrics
  const mapStats = computeMapKpiStats(todayActiveTickets, { totalTechCount: 3 });
  assert.equal(mapStats.total, clientSummarySuper.counts.totalToday);
  assert.equal(mapStats.unassigned, clientSummarySuper.counts.unassigned);
  assert.equal(mapStats.assigned, clientSummarySuper.counts.assigned);
  assert.equal(mapStats.qcPending, clientSummarySuper.counts.butuhApproval);
  assert.equal(mapStats.completed, clientSummarySuper.counts.closed);
  assert.equal(mapStats.problem, leaderSharedMetrics.kendalaRevisiCount);

  // Every active ticket maps to a valid map bucket and bucket counts sum cleanly to total
  const bucketCounts = {
    unassigned: 0,
    assigned: 0,
    checkin: 0,
    in_progress: 0,
    qc_pending: 0,
    completed: 0,
    problem: 0
  };
  for (const t of todayActiveTickets) {
    const bucket = classifyWoMapStatus(t);
    bucketCounts[bucket]++;
  }
  assert.equal(
    Object.values(bucketCounts).reduce((a, b) => a + b, 0),
    clientSummarySuper.counts.totalToday
  );
  assert.equal(bucketCounts.checkin, mapStats.checkin);
  assert.equal(bucketCounts.in_progress, mapStats.inProgress);
  assert.equal(bucketCounts.problem, mapStats.problem);

  // Check parity with matchesKpiFilter
  const filterChecks: Array<[WOKpiFilterKey, number]> = [
    ['total_today', clientSummarySuper.counts.totalToday],
    ['unassigned', clientSummarySuper.counts.unassigned],
    ['assigned', clientSummarySuper.counts.assigned],
    ['not_checked_in', clientSummarySuper.counts.notCheckedIn],
    ['checked_in_progress', clientSummarySuper.counts.checkedInProgress],
    ['report_pending', clientSummarySuper.counts.reportPending],
    ['report_complete', clientSummarySuper.counts.reportComplete],
    ['report_reschedule', clientSummarySuper.counts.reportReschedule],
    ['report_cancel', clientSummarySuper.counts.reportCancel],
    ['butuh_approval', clientSummarySuper.counts.butuhApproval],
    ['approved', clientSummarySuper.counts.approved],
    ['approved_done', clientSummarySuper.counts.approvedDone],
    ['approved_pending', clientSummarySuper.counts.approvedPending],
    ['approved_reschedule', clientSummarySuper.counts.approvedReschedule],
    ['approved_cancel', clientSummarySuper.counts.approvedCancel],
    ['revision_rejected', clientSummarySuper.counts.revisionRejected],
    ['closed', clientSummarySuper.counts.closed],
    ['kendala_revisi', leaderSharedMetrics.kendalaRevisiCount]
  ];
  for (const [filterKey, expectedCount] of filterChecks) {
    const matchedCount = todayActiveTickets.filter(t => matchesKpiFilter(t, filterKey)).length;
    assert.equal(matchedCount, expectedCount, `Filter parity mismatch for ${filterKey}`);
  }
});

test('computeInstallerPrimaryKpiCounts aligns with computeFieldDispatchCounts and kendala_revisi filter', () => {
  const installerTickets = SAMPLE_TICKETS.filter(
    t => !t.isDeleted && !t.isArchived && t.appointmentDate === TODAY_WIB && t.installerId === 'inst_a'
  );
  const fieldCounts = computeFieldDispatchCounts(installerTickets);
  const primary = computeInstallerPrimaryKpiCounts(installerTickets, fieldCounts);

  assert.equal(primary.tugasBaru, fieldCounts.requested);
  assert.equal(primary.checkIn, fieldCounts.checkIn);
  assert.equal(primary.selesai, fieldCounts.complete);
  assert.equal(primary.kendala, installerTickets.filter(t => matchesKpiFilter(t, 'kendala_revisi')).length);
});

test('UI KPI Components follow single-source dictionary, 3-tier collapse, grid cap, and role contracts', () => {
  const dashboardKpiSrc = readWorkspaceFile('src/components/dashboard/DashboardKpiSummaryCards.tsx');
  assert.match(dashboardKpiSrc, /useState<boolean>\(false\)/);
  assert.match(dashboardKpiSrc, /DASHBOARD_TIER1_HEADLINE_KEYS/);
  assert.match(dashboardKpiSrc, /DASHBOARD_TIER2_LIFECYCLE_KEYS/);
  assert.match(dashboardKpiSrc, /DASHBOARD_TIER3_APPROVAL_KEYS/);
  assert.doesNotMatch(dashboardKpiSrc, /xl:grid-cols-[789]/);

  const leaderHubSrc = readWorkspaceFile('src/components/portals/StitchLeaderCommandHub.tsx');
  assert.match(leaderHubSrc, /computeSharedOperationalMetrics/);
  assert.match(leaderHubSrc, /KPI_DEFINITIONS/);

  const mapsSrc = readWorkspaceFile('src/components/maps/MonitoringMapsView.tsx');
  assert.match(mapsSrc, /computeMapKpiStats/);
  assert.match(mapsSrc, /classifyWoMapStatus/);
  assert.match(mapsSrc, /KPI_DEFINITIONS/);

  const installerSrc = readWorkspaceFile('src/components/portals/InstallerDashboardView.tsx');
  assert.match(installerSrc, /INSTALLER_PRIMARY_KPI_KEYS/);
  assert.match(installerSrc, /INSTALLER_FIELD_MATRIX_KEYS/);
  assert.match(installerSrc, /computeInstallerPrimaryKpiCounts/);
  assert.match(installerSrc, /useState\(false\)/);

  const leaderProgSrc = readWorkspaceFile('src/components/portals/LeaderProgressDashboardView.tsx');
  assert.match(leaderProgSrc, /LEADER_PROGRESS_LIFECYCLE_ITEMS/);
});
