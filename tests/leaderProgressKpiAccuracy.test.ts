import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { KpiCard } from '../src/components/common/KpiCard.tsx';

import type { Ticket, User } from '../src/types/index.ts';
import {
  KPI_DEFINITIONS,
  LEADER_PROGRESS_KPI_ITEMS,
  LEADER_PROGRESS_LIFECYCLE_ITEMS
} from '../src/constants/kpiDefinitions.ts';
import {
  classifyLeaderProgressLifecycle,
  computeClientKpiSummary,
  computeExclusivePercentagesLargestRemainder,
  computeFieldDispatchCounts,
  computeInstallerPrimaryKpiCounts,
  computeLeaderProgressBaseTickets,
  computeLeaderProgressDistribution,
  computeLeaderProgressStatCounts,
  computeSharedOperationalMetrics,
  dedupeTicketsByCanonicalId,
  filterLeaderProgressDistributionTickets,
  filterLeaderProgressTickets,
  getLeaderProgressKpiKeyForCategory,
  getWibPeriodBoundsCanonical,
  isTicketVisibleToInstallerToday,
  LEADER_PROGRESS_LIFECYCLE_ORDER,
  mapKpiDrilldownToLifecycleCategory,
  matchesKpiFilter,
  resolveKpiFreshnessStatus,
  resolveLeaderProgressDisplayState,
  scopeTicketsForRoleClient,
  type LeaderProgressCategoryKey,
  type LeaderProgressLifecycleCategoryKey
} from '../src/services/woLifecycleService.ts';
import { sortDataArray } from '../src/utils/tableSorting.ts';
import { getJakartaDateStringCanonical } from '../shared/woKpiEngine.ts';

const TODAY_WIB = '2026-12-11';
const YESTERDAY_WIB = '2026-12-10';
const TOMORROW_WIB = '2026-12-12';

const LEADER_USER: User = {
  id: 'leader_1',
  username: 'leader_bdg01',
  name: 'Leader Bandung 01',
  role: 'leader',
  contractorId: 'ctr_1',
  contractor: 'PT Fiberindo',
  area: 'Bandung 01',
  active: true
};

const SUPER_ADMIN_USER: User = {
  id: 'sa_1',
  username: 'superadmin',
  name: 'Super Admin',
  role: 'super_admin',
  active: true
};

const DISPATCH_USER: User = {
  id: 'disp_1',
  username: 'dispatch_1',
  name: 'Dispatch Officer',
  role: 'dispatch',
  active: true
};

const INSTALLER_A: User = {
  id: 'inst_a',
  username: 'inst_a',
  name: 'Teknisi Andi',
  role: 'installer',
  contractorId: 'ctr_1',
  contractor: 'PT Fiberindo',
  area: 'Bandung 01',
  active: true
};

function makeTicket(overrides: Partial<Ticket> & { id: string }): Ticket {
  return {
    id: overrides.id,
    woNumber: overrides.woNumber || `WO-${overrides.id.toUpperCase()}`,
    appointmentDate: TODAY_WIB,
    customerName: `Pelanggan ${overrides.id}`,
    idCustomer: `CUST-${overrides.id}`,
    address: 'Jl. Dago No. 1',
    area: 'Bandung 01',
    contractorId: 'ctr_1',
    contractorName: 'PT Fiberindo',
    contactorName: 'PT Fiberindo',
    leaderName: 'Leader Bandung 01',
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'Assigned',
    createdAt: '2026-12-11T01:00:00Z',
    updatedAt: '2026-12-11T02:00:00Z',
    ...overrides
  } as Ticket;
}

const FIXTURE_TICKETS: Ticket[] = [
  // 1. Unassigned
  makeTicket({
    id: 'LP01',
    woNumber: 'WO-LP-001',
    installerId: '',
    installerName: '',
    statusWOInstaller: 'Unassigned'
  }),

  // 2. Assigned belum check-in (plus duplicate same DB id)
  makeTicket({
    id: 'LP02',
    woNumber: 'WO-LP-002',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Assigned'
  }),
  makeTicket({
    id: 'LP02',
    woNumber: 'WO-LP-002',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Assigned',
    updatedAt: '2026-12-11T01:30:00Z'
  }),

  // 3. Checked-in in progress (plus duplicate different id, same woNumber)
  makeTicket({
    id: 'LP03',
    woNumber: 'WO-LP-003',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'On Site',
    checkInAt: '2026-12-11T02:10:00Z',
    workSessionStatus: 'Sedang Dikerjakan',
    houseLocation: {
      latitude: -6.91,
      longitude: 107.61,
      photoUrl: 'https://cdn.example/house-lp03.jpg',
      geotagStatus: 'valid',
      capturedAt: '2026-12-11T02:10:00Z',
      slotKey: 'customer_house'
    },
    updatedAt: '2026-12-11T03:00:00Z'
  }),
  makeTicket({
    id: 'LP03_DUP_WO',
    woNumber: 'WO-LP-003',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Assigned',
    updatedAt: '2026-12-11T01:10:00Z'
  }),

  // 4a. Butuh Approval (Checked-in + Report COMPLETE)
  makeTicket({
    id: 'LP04',
    woNumber: 'WO-LP-004',
    installerId: 'inst_b',
    installerName: 'Teknisi Budi',
    statusWOInstaller: 'Completed',
    checkInAt: '2026-12-11T02:00:00Z',
    checkOutAt: '2026-12-11T03:00:00Z',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'BUTUH APPROVAL'
  }),

  // 4b. Butuh Approval WITHOUT checkInAt (must NOT enter Check-in / Progress or Tugas Baru)
  makeTicket({
    id: 'LP04b',
    woNumber: 'WO-LP-004B',
    installerId: 'inst_b',
    installerName: 'Teknisi Budi',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'BUTUH APPROVAL'
  }),

  // 5. Complete (Approved - Done & Closed)
  makeTicket({
    id: 'LP05',
    woNumber: 'WO-LP-005',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Completed',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    checkInAt: '2026-12-11T02:00:00Z',
    checkOutAt: '2026-12-11T03:20:00Z',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done'
  }),

  // 6a. Pending (Open Pending Technical / Report PENDING)
  makeTicket({
    id: 'LP06',
    woNumber: 'WO-LP-006',
    installerId: 'inst_b',
    installerName: 'Teknisi Budi',
    statusWOInstaller: 'Pending Technical',
    checkInAt: '2026-12-11T02:00:00Z',
    reportStatusLabel: 'PENDING',
    remarksWOInstaller: 'Tiang ODP penuh'
  }),

  // 6b. Pending (Approved - Pending & Closed)
  makeTicket({
    id: 'LP06b',
    woNumber: 'WO-LP-006B',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Pending Technical',
    statusWOAgent: 'Pending',
    ticketResult: 'Closed',
    checkInAt: '2026-12-11T02:00:00Z',
    checkOutAt: '2026-12-11T02:40:00Z',
    reportStatusLabel: 'PENDING',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Pending'
  }),

  // 7a. Reschedule (Approved - Reschedule & Closed -> MUST NOT enter Pending!)
  makeTicket({
    id: 'LP07',
    woNumber: 'WO-LP-007',
    installerId: 'inst_b',
    installerName: 'Teknisi Budi',
    statusWOInstaller: 'Pending Technical',
    statusWOAgent: 'Reschedule',
    ticketResult: 'Closed',
    checkInAt: '2026-12-11T02:00:00Z',
    checkOutAt: '2026-12-11T02:20:00Z',
    reportStatusLabel: 'RESCHEDULE',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Reschedule'
  }),

  // 7b. Reschedule (Waiting Approval, not checked in -> MUST NOT enter Pending or Tugas Baru!)
  makeTicket({
    id: 'LP07b',
    woNumber: 'WO-LP-007B',
    installerId: 'inst_b',
    installerName: 'Teknisi Budi',
    statusWOInstaller: 'Pending Technical',
    reportStatusLabel: 'RESCHEDULE',
    approvalStatus: 'BUTUH APPROVAL'
  }),

  // 8. Cancel (Approved - Cancel & Closed)
  makeTicket({
    id: 'LP08',
    woNumber: 'WO-LP-008',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Failed / Cancelled',
    statusWOAgent: 'Cancel',
    ticketResult: 'Closed',
    checkInAt: '2026-12-11T02:00:00Z',
    checkOutAt: '2026-12-11T02:30:00Z',
    reportStatusLabel: 'CANCEL',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Cancel'
  }),

  // 9. Revision (COMPLETE report returned by Dispatch -> MUST NOT enter Pending!)
  makeTicket({
    id: 'LP09',
    woNumber: 'WO-LP-009',
    installerId: 'inst_b',
    installerName: 'Teknisi Budi',
    statusWOInstaller: 'Completed',
    checkInAt: '2026-12-11T02:00:00Z',
    checkOutAt: '2026-12-11T02:50:00Z',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'REJECTED',
    rejectionReason: 'Foto redaman OPM buram'
  }),

  // 10. Midnight WIB boundary IN: 2026-12-10T17:00:00Z === 2026-12-11 00:00:00 WIB
  makeTicket({
    id: 'LP_WIB_IN',
    woNumber: 'WO-LP-WIB-IN',
    appointmentDate: '2026-12-10T17:00:00Z',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Assigned'
  }),

  // 11. Midnight WIB boundary OUT: 2026-12-10T16:59:59Z === 2026-12-10 23:59:59 WIB
  makeTicket({
    id: 'LP_WIB_OUT',
    woNumber: 'WO-LP-WIB-OUT',
    appointmentDate: '2026-12-10T16:59:59Z',
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Assigned'
  }),

  // 12. Archived & Deleted (must be excluded)
  makeTicket({
    id: 'LP_ARCHIVED',
    woNumber: 'WO-LP-ARCH',
    isArchived: true,
    installerId: '',
    installerName: ''
  }),
  makeTicket({
    id: 'LP_DELETED',
    woNumber: 'WO-LP-DEL',
    isDeleted: true,
    installerId: 'inst_a',
    installerName: 'Teknisi Andi'
  }),

  // 13. Different Contractor ID with identical name + similar contractor name
  makeTicket({
    id: 'LP_OTHER_CTR_ID',
    woNumber: 'WO-LP-CTR2',
    contractorId: 'ctr_2',
    contractorName: 'PT Fiberindo',
    contactorName: 'PT Fiberindo',
    installerId: '',
    installerName: ''
  }),
  makeTicket({
    id: 'LP_SIMILAR_CTR',
    woNumber: 'WO-LP-CTRSIM',
    contractorId: 'ctr_3',
    contractorName: 'PT Fiberindo Barat',
    contactorName: 'PT Fiberindo Barat',
    installerId: '',
    installerName: ''
  }),

  // 14. Similar Area ('Bandung 010') and Different Area ('Jakarta Selatan')
  makeTicket({
    id: 'LP_SIMILAR_AREA',
    woNumber: 'WO-LP-AREA010',
    area: 'Bandung 010',
    installerId: '',
    installerName: ''
  }),
  makeTicket({
    id: 'LP_OTHER_AREA',
    woNumber: 'WO-LP-JKT',
    area: 'Jakarta Selatan',
    installerId: '',
    installerName: ''
  }),

  // 15. Outside WIB date: Yesterday & Tomorrow & Yesterday active check-in (visible to Installer, NOT Leader)
  makeTicket({
    id: 'LP_YESTERDAY',
    woNumber: 'WO-LP-YEST',
    appointmentDate: YESTERDAY_WIB,
    installerId: '',
    installerName: ''
  }),
  makeTicket({
    id: 'LP_TOMORROW',
    woNumber: 'WO-LP-TMR',
    appointmentDate: TOMORROW_WIB,
    installerId: '',
    installerName: ''
  }),
  makeTicket({
    id: 'LP_UNFINISHED_YESTERDAY',
    woNumber: 'WO-LP-MIDNIGHT-INST',
    appointmentDate: YESTERDAY_WIB,
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'On Site',
    checkInAt: '2026-12-10T16:30:00Z',
    workSessionStatus: 'Sedang Dikerjakan'
  })
];

test('LEADER_PROGRESS_KPI_ITEMS uses Model B Operational KPI canonical filters without mixing Pending', () => {
  assert.equal(LEADER_PROGRESS_KPI_ITEMS.length, 6);

  const byCat = Object.fromEntries(LEADER_PROGRESS_KPI_ITEMS.map(item => [item.category, item]));
  assert.equal(byCat.unassign.kpiKey, 'unassigned');
  assert.equal(byCat.unassign.label, KPI_DEFINITIONS.unassigned.label);
  assert.equal(byCat.untouch.kpiKey, 'field_requested');
  assert.equal(byCat.untouch.label, KPI_DEFINITIONS.field_requested.label);
  assert.equal(byCat.assign.kpiKey, 'checked_in_progress');
  assert.equal(byCat.assign.label, KPI_DEFINITIONS.checked_in_progress.label);
  assert.equal(byCat.complete.kpiKey, 'report_complete');
  assert.equal(byCat.complete.label, KPI_DEFINITIONS.report_complete.shortLabel);
  assert.equal(byCat.uncomplete.kpiKey, 'report_pending');
  assert.equal(byCat.uncomplete.label, KPI_DEFINITIONS.report_pending.shortLabel);
  assert.equal(byCat.cancel.kpiKey, 'report_cancel');
  assert.equal(byCat.cancel.label, KPI_DEFINITIONS.report_cancel.shortLabel);
});

test('Leader Progress KPI counts match independent expected counts, exclude Reschedule/Revision from Pending, and guarantee 1:1 drilldown parity', () => {
  const baseTickets = computeLeaderProgressBaseTickets({
    tickets: FIXTURE_TICKETS,
    currentUser: LEADER_USER,
    todayJakarta: TODAY_WIB
  });

  const baseIds = baseTickets.map(t => t.id).sort();
  assert.deepEqual(baseIds, [
    'LP01',
    'LP02',
    'LP03',
    'LP04',
    'LP04b',
    'LP05',
    'LP06',
    'LP06b',
    'LP07',
    'LP07b',
    'LP08',
    'LP09',
    'LP_WIB_IN'
  ]);

  const counts = computeLeaderProgressStatCounts(baseTickets);

  // Independently derived expected counts & ID sets
  const expected: Record<LeaderProgressCategoryKey, string[]> = {
    unassign: ['LP01'],
    untouch: ['LP02', 'LP_WIB_IN'],
    assign: ['LP03', 'LP04', 'LP06', 'LP09'],
    complete: ['LP04', 'LP04b', 'LP05', 'LP09'],
    uncomplete: ['LP06', 'LP06b'],
    cancel: ['LP08']
  };

  assert.equal(counts.total, 13);
  for (const cat of Object.keys(expected) as LeaderProgressCategoryKey[]) {
    assert.equal(counts[cat], expected[cat].length, `Count mismatch for category ${cat}`);

    const drilldown = filterLeaderProgressTickets(baseTickets, { selectedCategory: cat });
    assert.equal(
      drilldown.length,
      counts[cat],
      `KPI Card Count (${counts[cat]}) !== Drilldown Result Count (${drilldown.length}) for ${cat}`
    );
    assert.deepEqual(
      drilldown.map(t => t.id).sort(),
      [...expected[cat]].sort(),
      `Drilldown IDs mismatch for category ${cat}`
    );

    const kpiKey = getLeaderProgressKpiKeyForCategory(cat);
    const viaEngine = baseTickets.filter(t => matchesKpiFilter(t, kpiKey));
    assert.deepEqual(
      drilldown.map(t => t.id).sort(),
      viaEngine.map(t => t.id).sort(),
      `Drilldown predicate diverges from canonical engine for ${cat} (${kpiKey})`
    );
  }

  // Explicit verification: Reschedule (LP07, LP07b) and Revision (LP09) NEVER enter Pending ('uncomplete')
  const pendingIds = filterLeaderProgressTickets(baseTickets, { selectedCategory: 'uncomplete' }).map(t => t.id);
  assert.equal(pendingIds.includes('LP07'), false, 'Approved Reschedule must NOT enter Pending');
  assert.equal(pendingIds.includes('LP07b'), false, 'Open Reschedule must NOT enter Pending');
  assert.equal(pendingIds.includes('LP09'), false, 'Revision of COMPLETE report must NOT enter Pending');

  // Explicit verification: Non-checked-in Butuh Approval (LP04b) and Unassigned (LP01) NEVER enter Assign or Untouch
  const assignIds = filterLeaderProgressTickets(baseTickets, { selectedCategory: 'assign' }).map(t => t.id);
  assert.equal(assignIds.includes('LP04b'), false, 'Non-checked-in Butuh Approval must NOT enter Check-in / Progress');
  const untouchIds = filterLeaderProgressTickets(baseTickets, { selectedCategory: 'untouch' }).map(t => t.id);
  assert.equal(untouchIds.includes('LP01'), false, 'Unassigned WO must NOT enter Tugas Baru / Untouch');
  assert.equal(untouchIds.includes('LP04b'), false, 'Butuh Approval WO must NOT enter Tugas Baru / Untouch');
  assert.equal(untouchIds.includes('LP07b'), false, 'Reschedule WO must NOT enter Tugas Baru / Untouch');

  // Secondary filter parity: installer filter inside a selected KPI card preserves subset accuracy
  const filteredInstallerAssign = filterLeaderProgressTickets(baseTickets, {
    selectedCategory: 'assign',
    installerFilter: 'Teknisi Budi'
  });
  assert.deepEqual(
    filteredInstallerAssign.map(t => t.id).sort(),
    ['LP04', 'LP06', 'LP09']
  );

  // Semua Status ('all') equals baseTickets total
  const allFiltered = filterLeaderProgressTickets(baseTickets, { selectedCategory: 'all' });
  assert.equal(allFiltered.length, counts.total);
});

test('Leader Progress enforces strict scope, empty data zeroing, and loading/error anti-fake-zero guards', () => {
  // Unconfigured Leader (missing area or ambiguous contractor) fails closed to 0
  const missingAreaLeader: User = { ...LEADER_USER, area: '' };
  const wildcardAreaLeader: User = { ...LEADER_USER, area: 'ALL' };
  const missingCtrLeader: User = { ...LEADER_USER, contractorId: '', contractor: '' };

  for (const invalidLeader of [missingAreaLeader, wildcardAreaLeader, missingCtrLeader]) {
    const base = computeLeaderProgressBaseTickets({
      tickets: FIXTURE_TICKETS,
      currentUser: invalidLeader,
      todayJakarta: TODAY_WIB
    });
    assert.equal(base.length, 0, 'Invalid Leader scope must return 0 WOs');
    const c = computeLeaderProgressStatCounts(base);
    assert.deepEqual(c, { unassign: 0, untouch: 0, assign: 0, complete: 0, uncomplete: 0, cancel: 0, total: 0 });
  }

  // Legitimate empty data produces clean zeros
  const emptyBase = computeLeaderProgressBaseTickets({
    tickets: [],
    currentUser: LEADER_USER,
    todayJakarta: TODAY_WIB
  });
  assert.deepEqual(computeLeaderProgressStatCounts(emptyBase), {
    unassign: 0,
    untouch: 0,
    assign: 0,
    complete: 0,
    uncomplete: 0,
    cancel: 0,
    total: 0
  });
  const emptyState = resolveLeaderProgressDisplayState({
    isDataLoading: false,
    isKpiLoading: false,
    hasKpiSummary: true,
    kpiError: null,
    activePoolLength: 0,
    baseLeaderTicketCount: 0,
    freshnessStatus: 'LIVE'
  });
  assert.deepEqual(emptyState, { showLoadingPlaceholder: false, isHardErrorNoData: false });

  // Loading state prevents fake zeros even if summary arrived before tickets
  const loadingWithSummaryState = resolveLeaderProgressDisplayState({
    isDataLoading: true,
    isKpiLoading: false,
    hasKpiSummary: true,
    kpiError: null,
    activePoolLength: 0,
    baseLeaderTicketCount: 0,
    freshnessStatus: 'LIVE'
  });
  assert.equal(loadingWithSummaryState.showLoadingPlaceholder, true);

  // Hard error with no data flags isHardErrorNoData so cards render '—' instead of fake zeros
  const errorFreshness = resolveKpiFreshnessStatus({
    kpiSummary: null,
    kpiError: 'Supabase query timeout',
    isMatchedFilter: false,
    hasLocalTickets: false
  });
  assert.equal(errorFreshness, 'ERROR');
  const hardErrorState = resolveLeaderProgressDisplayState({
    isDataLoading: false,
    isKpiLoading: false,
    hasKpiSummary: false,
    kpiError: 'Supabase query timeout',
    activePoolLength: 0,
    baseLeaderTicketCount: 0,
    freshnessStatus: errorFreshness
  });
  assert.deepEqual(hardErrorState, { showLoadingPlaceholder: false, isHardErrorNoData: true });
});

test('Regression guard: Superadmin, Dispatch, and Installer canonical KPI behavior remains unchanged', () => {
  const superSummary = computeClientKpiSummary(FIXTURE_TICKETS, SUPER_ADMIN_USER, { dateWIB: TODAY_WIB });
  const dispatchSummary = computeClientKpiSummary(FIXTURE_TICKETS, DISPATCH_USER, { dateWIB: TODAY_WIB });

  // Superadmin & Dispatch see all 17 active today WOs across contractors & areas (13 + 4 external)
  assert.equal(superSummary.counts.totalToday, 17);
  assert.deepEqual(dispatchSummary.counts, superSummary.counts);
  assert.equal(superSummary.counts.butuhApproval, 3); // LP04, LP04b, LP07b
  assert.equal(superSummary.counts.reportReschedule, 2); // LP07, LP07b
  assert.equal(superSummary.counts.revisionRejected, 1); // LP09

  // Leader Hub summary parity with Leader Progress KPI counts
  const leaderSummary = computeClientKpiSummary(FIXTURE_TICKETS, LEADER_USER, { dateWIB: TODAY_WIB });
  const leaderBase = computeLeaderProgressBaseTickets({
    tickets: FIXTURE_TICKETS,
    currentUser: LEADER_USER,
    todayJakarta: TODAY_WIB
  });
  const leaderProgressCounts = computeLeaderProgressStatCounts(leaderBase);
  assert.equal(leaderProgressCounts.total, leaderSummary.counts.totalToday);
  assert.equal(leaderProgressCounts.unassign, leaderSummary.counts.unassigned);
  assert.equal(leaderProgressCounts.untouch, leaderSummary.fieldDispatchCounts.requested);
  assert.equal(leaderProgressCounts.assign, leaderSummary.counts.checkedInProgress);
  assert.equal(leaderProgressCounts.complete, leaderSummary.counts.reportComplete);
  assert.equal(leaderProgressCounts.uncomplete, leaderSummary.counts.reportPending);
  assert.equal(leaderProgressCounts.cancel, leaderSummary.counts.reportCancel);

  // Shared Operational Metrics parity on Leader base tickets
  const sharedOps = computeSharedOperationalMetrics(leaderBase);
  assert.equal(sharedOps.counts.totalToday, 13);

  // Installer sees own assigned today WOs (6) + midnight-crossing active check-in exception (LP_UNFINISHED_YESTERDAY -> 7 total)
  const installerSummary = computeClientKpiSummary(FIXTURE_TICKETS, INSTALLER_A, { dateWIB: TODAY_WIB });
  assert.equal(installerSummary.counts.totalToday, 7);
  const installerVisibleToday = dedupeTicketsByCanonicalId(
    scopeTicketsForRoleClient(FIXTURE_TICKETS, INSTALLER_A)
  ).filter(t => isTicketVisibleToInstallerToday(t, TODAY_WIB));
  assert.equal(installerVisibleToday.length, 7);
  assert.equal(installerVisibleToday.some(t => t.id === 'LP_UNFINISHED_YESTERDAY'), true);
  assert.equal(leaderBase.some(t => t.id === 'LP_UNFINISHED_YESTERDAY'), false);

  const fieldCounts = computeFieldDispatchCounts(leaderBase);
  const primaryInst = computeInstallerPrimaryKpiCounts(leaderBase, fieldCounts);
  assert.equal(primaryInst.tugasBaru, fieldCounts.requested);
  assert.equal(primaryInst.checkIn, fieldCounts.checkIn);

  // Verify Jakarta helper works cleanly
  assert.match(getJakartaDateStringCanonical(new Date('2026-12-10T17:00:00Z')), /^2026-12-11$/);
});

test('LeaderProgressDashboardView uses Exclusive Lifecycle Distribution 100.0% engine and removes legacy getTicketCategory', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/portals/LeaderProgressDashboardView.tsx');
  const src = fs.readFileSync(viewPath, 'utf8');

  assert.doesNotMatch(src, /const getTicketCategory\s*=/);
  assert.doesNotMatch(src, /#2E7D8B/);
  assert.match(src, /computeLeaderProgressDistribution/);
  assert.match(src, /filterLeaderProgressDistributionTickets/);
  assert.match(src, /classifyLeaderProgressLifecycle/);
  assert.match(src, /resolveLeaderProgressDisplayState/);
  assert.match(src, /LEADER_PROGRESS_LIFECYCLE_ITEMS/);
  assert.match(src, /fetchLeaderWorkOrdersByDateRange/);
  assert.match(src, /reconcileDateRangeTickets/);
  assert.match(src, /leader-distribution-summary/);
  assert.match(src, /leader-distribution-validation/);
});

test('LEADER_PROGRESS_LIFECYCLE_ITEMS defines all 10 exclusive lifecycle categories in exact specification order', () => {
  assert.equal(LEADER_PROGRESS_LIFECYCLE_ITEMS.length, 10);
  assert.deepEqual(
    LEADER_PROGRESS_LIFECYCLE_ITEMS.map(item => [item.order, item.category, item.label]),
    [
      [1, 'belum_assign', 'Belum Assign'],
      [2, 'tugas_baru', 'Tugas Baru'],
      [3, 'checkin_progress', 'Check-in / Progress'],
      [4, 'report_complete', 'Report Complete'],
      [5, 'wo_selesai', 'WO Selesai'],
      [6, 'pending', 'Pending'],
      [7, 'reschedule', 'Reschedule'],
      [8, 'cancel', 'Cancel'],
      [9, 'perlu_revisi', 'Perlu Revisi'],
      [10, 'status_tidak_terpetakan', 'Status Tidak Terpetakan']
    ]
  );
  assert.deepEqual([...LEADER_PROGRESS_LIFECYCLE_ORDER], LEADER_PROGRESS_LIFECYCLE_ITEMS.map(i => i.category));
});

test('Exclusive Lifecycle Distribution covers all 10 categories with 100.0% sum, separates Report Complete vs WO Selesai, keeps Butuh Approval secondary, and guarantees 1:1 drilldown parity', () => {
  const fullPool: Ticket[] = [
    // 1. Belum Assign (raw DB default statusWOAgent: 'Pending' must NOT leak into Pending!)
    makeTicket({
      id: 'EX01',
      woNumber: 'WO-EX-001',
      installerId: '',
      installerName: '',
      statusWOAgent: 'Pending',
      statusWOInstaller: 'Unassigned'
    }),
    // 2. Tugas Baru (raw DB default statusWOAgent: 'Pending' with valid assignment, no check-in)
    makeTicket({
      id: 'EX02',
      woNumber: 'WO-EX-002',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOAgent: 'Pending',
      statusWOInstaller: 'Assigned'
    }),
    // 3. Check-in / Progress
    makeTicket({
      id: 'EX03',
      woNumber: 'WO-EX-003',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOAgent: 'In Progress',
      statusWOInstaller: 'On Site',
      checkInAt: '2026-12-11T02:10:00Z'
    }),
    // 4. Report Complete (COMPLETE submitted, NOT Approved - Done -> secondary Butuh Approval)
    makeTicket({
      id: 'EX04',
      woNumber: 'WO-EX-004',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOAgent: 'In Progress',
      statusWOInstaller: 'Completed',
      checkInAt: '2026-12-11T02:00:00Z',
      checkOutAt: '2026-12-11T03:00:00Z',
      reportStatusLabel: 'COMPLETE',
      approvalStatus: 'BUTUH APPROVAL'
    }),
    // 5. WO Selesai (Approved - Done & Closed -> must NEVER enter Report Complete or Butuh Approval)
    makeTicket({
      id: 'EX05',
      woNumber: 'WO-EX-005',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOAgent: 'Done',
      statusWOInstaller: 'Completed',
      ticketResult: 'Closed',
      checkInAt: '2026-12-11T02:00:00Z',
      checkOutAt: '2026-12-11T03:20:00Z',
      reportStatusLabel: 'COMPLETE',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Done'
    }),
    // 6a. Pending (valid Pending report)
    makeTicket({
      id: 'EX06',
      woNumber: 'WO-EX-006',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOInstaller: 'Pending Technical',
      checkInAt: '2026-12-11T02:00:00Z',
      reportStatusLabel: 'PENDING',
      approvalStatus: 'BUTUH APPROVAL'
    }),
    // 6b. Pending (Approved - Pending)
    makeTicket({
      id: 'EX06B',
      woNumber: 'WO-EX-006B',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOAgent: 'Pending',
      statusWOInstaller: 'Pending Technical',
      ticketResult: 'Closed',
      reportStatusLabel: 'PENDING',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Pending'
    }),
    // 7. Reschedule
    makeTicket({
      id: 'EX07',
      woNumber: 'WO-EX-007',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOAgent: 'Reschedule',
      statusWOInstaller: 'Pending Technical',
      ticketResult: 'Closed',
      reportStatusLabel: 'RESCHEDULE',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Reschedule'
    }),
    // 8. Cancel
    makeTicket({
      id: 'EX08',
      woNumber: 'WO-EX-008',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOAgent: 'Cancel',
      statusWOInstaller: 'Failed / Cancelled',
      ticketResult: 'Closed',
      reportStatusLabel: 'CANCEL',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Cancel'
    }),
    // 9. Perlu Revisi
    makeTicket({
      id: 'EX09',
      woNumber: 'WO-EX-009',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOInstaller: 'Completed',
      checkInAt: '2026-12-11T02:00:00Z',
      checkOutAt: '2026-12-11T02:50:00Z',
      reportStatusLabel: 'COMPLETE',
      approvalStatus: 'REJECTED',
      rejectionReason: 'Foto redaman buram'
    }),
    // 10a. Status Tidak Terpetakan (unknown status string -> NEVER silently into Pending)
    makeTicket({
      id: 'EX10',
      woNumber: 'WO-EX-010',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOAgent: 'MYSTERY_LEGACY_STATUS',
      statusWOInstaller: 'Assigned'
    }),
    // 10b. Status Tidak Terpetakan (conflicting Approved outcome vs Agent status)
    makeTicket({
      id: 'EX10B',
      woNumber: 'WO-EX-010B',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOAgent: 'Cancel',
      statusWOInstaller: 'Completed',
      ticketResult: 'Closed',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Done'
    }),
    // 10c. Status Tidak Terpetakan (checked-in without installer assignment)
    makeTicket({
      id: 'EX10C',
      woNumber: 'WO-EX-010C',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'On Site',
      checkInAt: '2026-12-11T02:15:00Z'
    }),
    // Missing Appointment Date -> excluded from denominator, surfaced in missingAppointmentDateCount
    makeTicket({
      id: 'EX_NODATE',
      woNumber: 'WO-EX-NODATE',
      appointmentDate: '',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Assigned'
    }),
    // Duplicate conflicting record for WO-EX-003 -> counted ONCE, surfaced in integrityAnomalies
    makeTicket({
      id: 'EX03_DUP',
      woNumber: 'WO-EX-003',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Assigned',
      updatedAt: '2026-12-11T01:00:00Z'
    }),
    // Archived & Deleted -> excluded from denominator
    makeTicket({
      id: 'EX_ARCH',
      woNumber: 'WO-EX-ARCH',
      isArchived: true
    }),
    makeTicket({
      id: 'EX_DEL',
      woNumber: 'WO-EX-DEL',
      isDeleted: true
    }),
    // Midnight WIB IN vs OUT
    makeTicket({
      id: 'EX_WIB_IN',
      woNumber: 'WO-EX-WIB-IN',
      appointmentDate: '2026-12-10T17:00:00Z',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Assigned'
    }),
    makeTicket({
      id: 'EX_WIB_OUT',
      woNumber: 'WO-EX-WIB-OUT',
      appointmentDate: '2026-12-10T16:59:59Z',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Assigned'
    })
  ];

  const dist = computeLeaderProgressDistribution({
    tickets: fullPool,
    currentUser: LEADER_USER,
    startDateWIB: TODAY_WIB,
    endDateWIB: TODAY_WIB,
    fallbackDateWIB: TODAY_WIB
  });

  // Denominator = 14 distinct active valid-date WOs (EX01..EX10C + EX_WIB_IN)
  assert.equal(dist.totalDistinctWo, 14);
  assert.equal(dist.validation.isValid, true);
  assert.equal(dist.validation.countSum, 14);
  assert.equal(dist.validation.percentageSumTenths, 1000);
  assert.equal(dist.validation.percentageSumDisplay, '100.0%');

  const expectedByCategory: Record<LeaderProgressLifecycleCategoryKey, string[]> = {
    belum_assign: ['EX01'],
    tugas_baru: ['EX02', 'EX_WIB_IN'],
    checkin_progress: ['EX03'],
    report_complete: ['EX04'],
    wo_selesai: ['EX05'],
    pending: ['EX06', 'EX06B'],
    reschedule: ['EX07'],
    cancel: ['EX08'],
    perlu_revisi: ['EX09'],
    status_tidak_terpetakan: ['EX10', 'EX10B', 'EX10C']
  };

  for (const cat of LEADER_PROGRESS_LIFECYCLE_ORDER) {
    assert.equal(dist.categoryCounts[cat], expectedByCategory[cat].length, `Count mismatch for ${cat}`);
    const drilldown = filterLeaderProgressDistributionTickets(dist.baseTickets, { selectedCategory: cat });
    assert.equal(drilldown.length, dist.categoryCounts[cat], `1:1 drilldown mismatch for ${cat}`);
    assert.deepEqual(
      drilldown.map(t => t.id).sort(),
      [...expectedByCategory[cat]].sort(),
      `Drilldown IDs mismatch for ${cat}`
    );
  }

  // Unmapped statuses NEVER leak into Pending
  const pendingDrillIds = filterLeaderProgressDistributionTickets(dist.baseTickets, {
    selectedCategory: 'pending'
  }).map(t => t.id);
  assert.equal(pendingDrillIds.includes('EX01'), false);
  assert.equal(pendingDrillIds.includes('EX02'), false);
  assert.equal(pendingDrillIds.includes('EX10'), false);
  assert.equal(pendingDrillIds.includes('EX10B'), false);
  assert.equal(pendingDrillIds.includes('EX10C'), false);

  // Report Complete !== WO Selesai
  assert.notEqual(
    classifyLeaderProgressLifecycle(fullPool.find(t => t.id === 'EX04')!).category,
    classifyLeaderProgressLifecycle(fullPool.find(t => t.id === 'EX05')!).category
  );

  // Butuh Approval is strictly secondary (EX04 + EX06 = 2) and NOT added to N_total or category sum
  assert.equal(dist.butuhApprovalCount, 2);
  const butuhApprovalDrill = filterLeaderProgressDistributionTickets(dist.baseTickets, {
    selectedCategory: 'butuh_approval'
  });
  assert.deepEqual(butuhApprovalDrill.map(t => t.id).sort(), ['EX04', 'EX06']);

  // Missing appointment date and duplicate integrity anomalies are surfaced cleanly
  assert.equal(dist.missingAppointmentDateCount, 1);
  assert.equal(dist.missingAppointmentDateTickets[0].id, 'EX_NODATE');
  assert.equal(dist.integrityAnomalies.length, 1);
  assert.equal(dist.integrityAnomalies[0].woNumber, 'WO-EX-003');
  assert.equal(dist.integrityAnomalies[0].conflictType, 'conflicting_date_or_status');
  assert.equal(dist.normalClassifiedCount, 11);
  assert.equal(dist.unmappedCount, 3);
});

test('Largest Remainder (Hamilton) percentage allocation sums to exact 100.0% for odd denominators and returns empty state for N=0', () => {
  const zeroCounts = Object.fromEntries(
    LEADER_PROGRESS_LIFECYCLE_ORDER.map(k => [k, 0])
  ) as Record<LeaderProgressLifecycleCategoryKey, number>;

  // N = 3 (1, 1, 1) -> 33.4%, 33.3%, 33.3% = 100.0%
  const n3 = { ...zeroCounts, belum_assign: 1, tugas_baru: 1, checkin_progress: 1 };
  const res3 = computeExclusivePercentagesLargestRemainder(n3, 3);
  assert.equal(res3.sumTenths, 1000);
  assert.equal(res3.percentages.belum_assign, 33.4);
  assert.equal(res3.percentages.tugas_baru, 33.3);
  assert.equal(res3.percentages.checkin_progress, 33.3);

  // N = 7 -> sum tenths must equal 1000
  const n7 = {
    ...zeroCounts,
    belum_assign: 1,
    tugas_baru: 2,
    checkin_progress: 2,
    report_complete: 1,
    wo_selesai: 1
  };
  const res7 = computeExclusivePercentagesLargestRemainder(n7, 7);
  assert.equal(res7.sumTenths, 1000);

  // N = 13 across 7 categories -> sum tenths must equal 1000
  const n13 = {
    ...zeroCounts,
    belum_assign: 2,
    tugas_baru: 3,
    checkin_progress: 2,
    report_complete: 1,
    wo_selesai: 2,
    pending: 2,
    cancel: 1
  };
  const res13 = computeExclusivePercentagesLargestRemainder(n13, 13);
  assert.equal(res13.sumTenths, 1000);

  // N = 0 -> null percentages (rendered as '—'), no NaN/Infinity
  const res0 = computeExclusivePercentagesLargestRemainder(zeroCounts, 0);
  assert.equal(res0.sumTenths, 0);
  for (const key of LEADER_PROGRESS_LIFECYCLE_ORDER) {
    assert.equal(res0.percentages[key], null);
  }
  const dist0 = computeLeaderProgressDistribution({
    tickets: [],
    currentUser: LEADER_USER,
    startDateWIB: TODAY_WIB,
    endDateWIB: TODAY_WIB
  });
  assert.equal(dist0.totalDistinctWo, 0);
  assert.equal(dist0.validation.isValid, true);
  assert.equal(dist0.validation.percentageSumDisplay, '—');
});

test('Appointment Date (WIB) range bounds, reschedule cohort transitions, and post-appointment status updates keep exact consistency', () => {
  const bounds = getWibPeriodBoundsCanonical('2026-12-10', '2026-12-12');
  assert.equal(bounds.startDateWIB, '2026-12-10');
  assert.equal(bounds.endDateWIB, '2026-12-12');
  assert.equal(bounds.endExclusiveDateWIB, '2026-12-13');

  const woMoved = makeTicket({
    id: 'MV01',
    woNumber: 'WO-MV-001',
    appointmentDate: TODAY_WIB,
    installerId: 'inst_a',
    installerName: 'Teknisi Andi',
    statusWOInstaller: 'Assigned'
  });
  const woOther = makeTicket({
    id: 'MV02',
    woNumber: 'WO-MV-002',
    appointmentDate: TODAY_WIB,
    installerId: 'inst_b',
    installerName: 'Teknisi Budi',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'BUTUH APPROVAL'
  });

  // Initial cohort on TODAY_WIB = 2 WOs
  const day1Before = computeLeaderProgressDistribution({
    tickets: [woMoved, woOther],
    currentUser: LEADER_USER,
    startDateWIB: TODAY_WIB,
    endDateWIB: TODAY_WIB
  });
  assert.equal(day1Before.totalDistinctWo, 2);
  assert.equal(day1Before.categoryCounts.tugas_baru, 1);
  assert.equal(day1Before.categoryCounts.report_complete, 1);

  // Reschedule moves woMoved's appointmentDate to TOMORROW_WIB -> leaves TODAY_WIB and enters TOMORROW_WIB
  const woMovedRescheduled = { ...woMoved, appointmentDate: TOMORROW_WIB };
  const day1AfterResched = computeLeaderProgressDistribution({
    tickets: [woMovedRescheduled, woOther],
    currentUser: LEADER_USER,
    startDateWIB: TODAY_WIB,
    endDateWIB: TODAY_WIB
  });
  const day2AfterResched = computeLeaderProgressDistribution({
    tickets: [woMovedRescheduled, woOther],
    currentUser: LEADER_USER,
    startDateWIB: TOMORROW_WIB,
    endDateWIB: TOMORROW_WIB
  });
  const twoDayRange = computeLeaderProgressDistribution({
    tickets: [woMovedRescheduled, woOther],
    currentUser: LEADER_USER,
    startDateWIB: TODAY_WIB,
    endDateWIB: TOMORROW_WIB
  });
  assert.equal(day1AfterResched.totalDistinctWo, 1);
  assert.equal(day2AfterResched.totalDistinctWo, 1);
  assert.equal(twoDayRange.totalDistinctWo, 2);
  assert.equal(twoDayRange.validation.percentageSumDisplay, '100.0%');

  // Post-appointment status update: Dispatch approves woOther -> Report Complete (0) moves to WO Selesai (1), same denominator
  const woOtherApproved: Ticket = {
    ...woOther,
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Done'
  };
  const day1Approved = computeLeaderProgressDistribution({
    tickets: [woMovedRescheduled, woOtherApproved],
    currentUser: LEADER_USER,
    startDateWIB: TODAY_WIB,
    endDateWIB: TODAY_WIB
  });
  assert.equal(day1Approved.totalDistinctWo, 1);
  assert.equal(day1Approved.categoryCounts.report_complete, 0);
  assert.equal(day1Approved.categoryCounts.wo_selesai, 1);
  assert.equal(day1Approved.butuhApprovalCount, 0);
  assert.equal(day1Approved.validation.percentageSumDisplay, '100.0%');
});

test('LeaderProgressDashboardView removes numeric prefixes from all 10 KPI titles and ariaLabels while preserving order, badges, and clean rendering', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/portals/LeaderProgressDashboardView.tsx');
  const src = fs.readFileSync(viewPath, 'utf8');

  assert.doesNotMatch(src, /title=\{`\$\{item\.order\}\.\s*\$\{item\.label\}`\}/);
  assert.doesNotMatch(src, /ariaLabel=\{`\$\{item\.order\}\.\s*\$\{item\.label\}:/);
  assert.match(src, /title=\{item\.label\}/);
  assert.match(src, /ariaLabel=\{`\$\{item\.label\}:/);

  const expectedCleanLabels = [
    'Belum Assign',
    'Tugas Baru',
    'Check-in / Progress',
    'Report Complete',
    'WO Selesai',
    'Pending',
    'Reschedule',
    'Cancel',
    'Perlu Revisi',
    'Status Tidak Terpetakan'
  ];

  assert.deepEqual(
    LEADER_PROGRESS_LIFECYCLE_ITEMS.map(item => item.label),
    expectedCleanLabels
  );

  for (const item of LEADER_PROGRESS_LIFECYCLE_ITEMS) {
    const html = renderToStaticMarkup(
      React.createElement(KpiCard, {
        testId: `leader-lifecycle-card-${item.category}`,
        size: 'compact',
        interactive: true,
        selectable: true,
        selectionMode: 'toggle',
        selected: false,
        title: item.label,
        ariaLabel: `${item.label}: 1 WO (10.0%)`,
        value: 1,
        familyTag: item.isException
          ? React.createElement('span', null, 'Kualitas Data')
          : item.family === 'verification'
          ? React.createElement('span', null, 'Verified')
          : undefined,
        onClick: () => {}
      })
    );
    assert.ok(html.includes(item.label), `Rendered KpiCard must contain "${item.label}"`);
    assert.equal(
      new RegExp(`>${item.order}\\.\\s*${item.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(html),
      false,
      `Rendered KpiCard must NOT contain numeric prefix "${item.order}. "`
    );
    assert.equal(
      html.includes(`aria-label="${item.order}. `),
      false,
      `Rendered KpiCard aria-label must NOT start with "${item.order}. "`
    );
    if (item.isException) {
      assert.ok(html.includes('Kualitas Data'));
    }
    if (item.family === 'verification') {
      assert.ok(html.includes('Verified'));
    }
  }
});

test('Leader KPI drilldown navigation targets progress_dashboard in DashboardOverview and StitchLeaderCommandHub without breaking Assign WO or other roles', () => {
  const overviewPath = path.resolve(process.cwd(), 'src/components/dashboard/DashboardOverview.tsx');
  const overviewSrc = fs.readFileSync(overviewPath, 'utf8');
  const hubPath = path.resolve(process.cwd(), 'src/components/portals/StitchLeaderCommandHub.tsx');
  const hubSrc = fs.readFileSync(hubPath, 'utf8');

  // 1. DashboardOverview routes leader -> progress_dashboard, installer -> installer_tasks, others -> tickets
  assert.match(
    overviewSrc,
    /if\s*\(currentUser\?\.role === 'leader'\)\s*\{\s*onNavigate\('progress_dashboard'\);\s*\}\s*else if\s*\(currentUser\?\.role === 'installer'\)\s*\{\s*onNavigate\('installer_tasks'\);\s*\}\s*else\s*\{\s*onNavigate\('tickets'\);\s*\}/
  );

  // 2. StitchLeaderCommandHub navigateWithDrilldown fallback targets progress_dashboard
  const navHelperMatch = hubSrc.match(
    /const navigateWithDrilldown = [\s\S]*?\n  \};/
  );
  assert.ok(navHelperMatch, 'navigateWithDrilldown helper must exist in StitchLeaderCommandHub.tsx');
  const navHelperSrc = navHelperMatch[0];
  assert.doesNotMatch(navHelperSrc, /wo_assignment/);
  assert.match(navHelperSrc, /onSwitchLeaderTab\('progress_dashboard', leaderTabPreset\)/);
  assert.match(navHelperSrc, /onNavigate\('progress_dashboard'\)/);

  // 3. Operational Assign WO / Reassign WO controls stay intact (header quick actions + card buttons)
  assert.doesNotMatch(hubSrc, /label:\s*'Disposisi Instan WO'/);
  assert.match(hubSrc, /label:\s*'Monitoring Maps'[\s\S]*?onNavigate\('monitoring_maps'\)/);
  assert.match(hubSrc, /label:\s*'Rekap Harian'[\s\S]*?handleExportDailyRecap/);
  assert.match(hubSrc, /label:\s*'Assign WO'[\s\S]*?wo_assignment/);
  assert.match(hubSrc, /label:\s*'Reassign'[\s\S]*?reassign_wo/);
  assert.doesNotMatch(hubSrc, /Assign Sekarang/);
  assert.match(hubSrc, /Lihat Penugasan/);
  assert.match(hubSrc, /Buka Matriks Penugasan Assign WO/);
  assert.match(hubSrc, /Buka Reassign WO Sekarang/);
  assert.match(hubSrc, /Buka Matriks Assign WO/);
});

test('All 10 Leader KPIs enforce strict 1:1 lifecycle filter parity, scope, sorting, pagination, and reset without mixing Report Complete and WO Selesai', () => {
  const scopedPool: Ticket[] = [
    makeTicket({
      id: 'DR1',
      woNumber: 'WO-DR-01',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'Pending'
    }),
    makeTicket({
      id: 'DR2',
      woNumber: 'WO-DR-02',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'Pending'
    }),
    makeTicket({
      id: 'DR3',
      woNumber: 'WO-DR-03',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'On Site',
      statusWOAgent: 'In Progress',
      checkInAt: '2026-12-11T02:00:00Z'
    }),
    makeTicket({
      id: 'DR4',
      woNumber: 'WO-DR-04',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'In Progress',
      checkInAt: '2026-12-11T02:00:00Z',
      reportStatusLabel: 'COMPLETE',
      approvalStatus: 'BUTUH APPROVAL'
    }),
    makeTicket({
      id: 'DR5',
      woNumber: 'WO-DR-05',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'Done',
      ticketResult: 'Closed',
      checkInAt: '2026-12-11T02:00:00Z',
      reportStatusLabel: 'COMPLETE',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Done'
    }),
    makeTicket({
      id: 'DR6',
      woNumber: 'WO-DR-06',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Pending Technical',
      reportStatusLabel: 'PENDING',
      approvalStatus: 'BUTUH APPROVAL'
    }),
    makeTicket({
      id: 'DR7',
      woNumber: 'WO-DR-07',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Pending Technical',
      reportStatusLabel: 'RESCHEDULE',
      approvalStatus: 'BUTUH APPROVAL'
    }),
    makeTicket({
      id: 'DR8',
      woNumber: 'WO-DR-08',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Failed / Cancelled',
      reportStatusLabel: 'CANCEL',
      approvalStatus: 'BUTUH APPROVAL'
    }),
    makeTicket({
      id: 'DR9',
      woNumber: 'WO-DR-09',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOInstaller: 'Completed',
      reportStatusLabel: 'COMPLETE',
      approvalStatus: 'REJECTED'
    }),
    makeTicket({
      id: 'DR10',
      woNumber: 'WO-DR-10',
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOInstaller: 'Custom Unknown Status' as any
    }),
    // Out-of-scope ticket for another contractor/area must never appear
    makeTicket({
      id: 'DR_OTHER',
      woNumber: 'WO-DR-OTHER',
      contractorId: 'ctr_other',
      contactorName: 'PT Kontraktor Lain',
      contractorName: 'PT Kontraktor Lain',
      area: 'Jakarta Timur',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Unassigned'
    })
  ];

  const dist = computeLeaderProgressDistribution({
    tickets: scopedPool,
    currentUser: LEADER_USER,
    startDateWIB: TODAY_WIB,
    endDateWIB: TODAY_WIB
  });
  assert.equal(dist.totalDistinctWo, 10);

  const lifecycleCases: Array<{
    filterKey: Parameters<typeof matchesKpiFilter>[1];
    lifecycleCategory: LeaderProgressLifecycleCategoryKey;
    expectedIds: string[];
  }> = [
    { filterKey: 'unassigned', lifecycleCategory: 'belum_assign', expectedIds: ['DR1'] },
    { filterKey: 'field_requested', lifecycleCategory: 'tugas_baru', expectedIds: ['DR2'] },
    { filterKey: 'checked_in_progress', lifecycleCategory: 'checkin_progress', expectedIds: ['DR3'] },
    { filterKey: 'report_complete', lifecycleCategory: 'report_complete', expectedIds: ['DR4'] },
    { filterKey: 'approved_done', lifecycleCategory: 'wo_selesai', expectedIds: ['DR5'] },
    { filterKey: 'report_pending', lifecycleCategory: 'pending', expectedIds: ['DR6'] },
    { filterKey: 'report_reschedule', lifecycleCategory: 'reschedule', expectedIds: ['DR7'] },
    { filterKey: 'report_cancel', lifecycleCategory: 'cancel', expectedIds: ['DR8'] },
    { filterKey: 'revision_rejected', lifecycleCategory: 'perlu_revisi', expectedIds: ['DR9'] },
    { filterKey: 'unmapped_distribution', lifecycleCategory: 'status_tidak_terpetakan', expectedIds: ['DR10'] }
  ];

  for (const c of lifecycleCases) {
    assert.equal(mapKpiDrilldownToLifecycleCategory(c.filterKey), c.lifecycleCategory);
    assert.equal(dist.categoryCounts[c.lifecycleCategory], c.expectedIds.length);

    // Filter when activeKpiDrilldown is set AND selectedCategory is synced (exact runtime behavior)
    const filteredSynced = filterLeaderProgressDistributionTickets(dist.baseTickets, {
      selectedCategory: c.lifecycleCategory,
      activeKpiDrilldown: {
        filterKey: c.filterKey,
        contractor: LEADER_USER.contractor,
        area: LEADER_USER.area
      }
    });
    assert.deepEqual(
      filteredSynced.map(t => t.id),
      c.expectedIds,
      `Synced drilldown mismatch for ${c.filterKey} (${c.lifecycleCategory})`
    );

    // Filter when only activeKpiDrilldown is passed (without selectedCategory)
    const filteredByDrilldownOnly = filterLeaderProgressDistributionTickets(dist.baseTickets, {
      selectedCategory: 'all',
      activeKpiDrilldown: {
        filterKey: c.filterKey,
        contractor: LEADER_USER.contractor,
        area: LEADER_USER.area
      }
    });
    assert.deepEqual(
      filteredByDrilldownOnly.map(t => t.id),
      c.expectedIds,
      `Drilldown-only mismatch for ${c.filterKey}`
    );
  }

  // Secondary/aggregate KPI keys also behave cleanly
  assert.deepEqual(
    filterLeaderProgressDistributionTickets(dist.baseTickets, {
      selectedCategory: 'all',
      activeKpiDrilldown: { filterKey: 'total_today', contractor: LEADER_USER.contractor, area: LEADER_USER.area }
    }).map(t => t.id),
    ['DR1', 'DR2', 'DR3', 'DR4', 'DR5', 'DR6', 'DR7', 'DR8', 'DR9', 'DR10']
  );
  assert.deepEqual(
    filterLeaderProgressDistributionTickets(dist.baseTickets, {
      selectedCategory: 'butuh_approval',
      activeKpiDrilldown: { filterKey: 'butuh_approval', contractor: LEADER_USER.contractor, area: LEADER_USER.area }
    }).map(t => t.id),
    ['DR4', 'DR6', 'DR7', 'DR8']
  );

  // Sorting & pagination over filtered category data (e.g. 12 Report Complete WOs, pageSize=10)
  const manyReportComplete = Array.from({ length: 12 }, (_, idx) =>
    makeTicket({
      id: `RC_${idx + 1}`,
      woNumber: `WO-RC-${String(12 - idx).padStart(2, '0')}`,
      installerId: 'inst_b',
      installerName: 'Teknisi Budi',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'In Progress',
      checkInAt: '2026-12-11T02:00:00Z',
      reportStatusLabel: 'COMPLETE',
      approvalStatus: 'BUTUH APPROVAL'
    })
  );
  const rcFiltered = filterLeaderProgressDistributionTickets([...manyReportComplete, ...dist.baseTickets], {
    selectedCategory: 'report_complete',
    activeKpiDrilldown: {
      filterKey: 'report_complete',
      contractor: LEADER_USER.contractor,
      area: LEADER_USER.area
    }
  });
  assert.equal(rcFiltered.length, 13); // 12 + DR4
  const rcSortedAsc = sortDataArray(rcFiltered, { column: 'woNumber', direction: 'asc' }, (t, col) =>
    col === 'woNumber' ? t.woNumber : ''
  );
  assert.equal(rcSortedAsc[0].woNumber, 'WO-DR-04');
  assert.equal(rcSortedAsc[1].woNumber, 'WO-RC-01');
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(rcSortedAsc.length / pageSize));
  assert.equal(totalPages, 2);
  assert.equal(rcSortedAsc.slice(0, pageSize).length, 10);
  assert.equal(rcSortedAsc.slice(pageSize, pageSize * 2).length, 3);

  // Reset filter restores full scoped cohort
  const resetFiltered = filterLeaderProgressDistributionTickets(dist.baseTickets, {
    selectedCategory: 'all',
    activeKpiDrilldown: null
  });
  assert.equal(resetFiltered.length, 10);
});

test('LeaderProgressDashboardView auto-scrolls directly to WO list section with KPI banner, resets page to 1, and serves filtered data to desktop table & mobile cards', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/portals/LeaderProgressDashboardView.tsx');
  const src = fs.readFileSync(viewPath, 'utf8');

  // 1. Scroll target ref and data-testid on WO list section
  assert.match(src, /const woListSectionRef = useRef<HTMLElement \| null>\(null\);/);
  assert.match(src, /<section\s+ref=\{woListSectionRef\}\s+data-testid="leader-wo-list-section"/);

  // 2. Active KPI Filter Banner lives inside leader-wo-list-section (after validation summary)
  const validationIdx = src.indexOf('data-testid="leader-distribution-validation"');
  const listSectionIdx = src.indexOf('data-testid="leader-wo-list-section"');
  const bannerIdx = src.indexOf('data-testid="leader-active-kpi-banner"');
  const mobileCardsIdx = src.indexOf("effectiveViewMode === 'cards'");
  assert.ok(validationIdx !== -1 && listSectionIdx !== -1 && bannerIdx !== -1 && mobileCardsIdx !== -1);
  assert.ok(validationIdx < listSectionIdx, 'WO list section must appear below validation summary');
  assert.ok(listSectionIdx < bannerIdx, 'KPI banner must appear inside leader-wo-list-section');
  assert.ok(bannerIdx < mobileCardsIdx, 'KPI banner must appear directly above the WO cards/table');

  // 3. Auto-scroll uses useEffect + requestAnimationFrame + scrollIntoView (no arbitrary setTimeout)
  const scrollEffectMatch = src.match(/useEffect\(\(\) => \{\s*if \(!drilldownSignature\)[\s\S]*?\}, \[drilldownSignature, showLoadingPlaceholder, isCustomPeriod, isRangeLoading\]\);/);
  assert.ok(scrollEffectMatch, 'Auto-scroll useEffect must exist');
  assert.match(scrollEffectMatch[0], /requestAnimationFrame/);
  assert.match(scrollEffectMatch[0], /scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
  assert.doesNotMatch(scrollEffectMatch[0], /setTimeout/);

  // 4. Sync effect sets selectedCategory via mapKpiDrilldownToLifecycleCategory and resets currentPage(1)
  assert.match(
    src,
    /useEffect\(\(\) => \{\s*if \(!activeKpiDrilldown\) return;\s*setSelectedCategory\(mappedDrilldownCategory \?\? 'all'\);\s*setCurrentPage\(1\);/
  );

  // 5. Reset Filter KPI & Semua Status clear both activeKpiDrilldown and selectedCategory('all')
  assert.match(
    src,
    /onClick=\{\(\) => \{\s*setActiveKpiDrilldown\(null\);\s*setSelectedCategory\('all'\);\s*setCurrentPage\(1\);\s*\}\}[\s\S]*?Reset Filter KPI/
  );
  assert.match(
    src,
    /const effectiveViewMode: 'cards' \| 'table' = isCompactUI \? 'cards' : 'table';/
  );
  // Both mobile cards and desktop table render paginatedTickets
  const paginatedUses = src.match(/paginatedTickets\.map\(/g) || [];
  assert.equal(paginatedUses.length, 2, 'Both mobile cards and desktop table must iterate paginatedTickets');
});

test('Leader Command Hub removes Disposisi Instan WO primaryAction and routes Belum Assign + Lihat Penugasan directly to Assign WO table', () => {
  const hubPath = path.resolve(process.cwd(), 'src/components/portals/StitchLeaderCommandHub.tsx');
  const hubSrc = fs.readFileSync(hubPath, 'utf8');

  // 1. Header <DashboardCommandHub /> has no primaryAction & no Disposisi Instan WO button
  const hubTagMatch = hubSrc.match(/<DashboardCommandHub[\s\S]*?\n      \/>/);
  assert.ok(hubTagMatch, '<DashboardCommandHub /> must exist in StitchLeaderCommandHub.tsx');
  assert.doesNotMatch(hubTagMatch[0], /primaryAction=/);
  assert.doesNotMatch(hubTagMatch[0], /Disposisi Instan WO/);

  // 2. Quick actions & operational modal function remain intact
  assert.match(hubTagMatch[0], /id:\s*'leader_maps'/);
  assert.match(hubTagMatch[0], /id:\s*'leader_recap'/);
  assert.match(hubTagMatch[0], /id:\s*'leader_assign_page'/);
  assert.match(hubTagMatch[0], /id:\s*'leader_reassign_page'/);
  assert.match(hubSrc, /const openQuickAssignModal =/);

  // 3. Single unified helper navigateToAssignWoUnassigned routes directly to wo_assignment + unassigned (never progress_dashboard / onDrillDown / Quick Assign modal)
  const assignHelperMatch = hubSrc.match(/const navigateToAssignWoUnassigned = \(\) => \{[\s\S]*?\n  \};/);
  assert.ok(assignHelperMatch, 'navigateToAssignWoUnassigned helper must exist');
  const assignHelperSrc = assignHelperMatch[0];
  assert.match(assignHelperSrc, /filterKey:\s*'unassigned'/);
  assert.match(assignHelperSrc, /onSwitchLeaderTab\('wo_assignment',\s*'unassigned'\)/);
  assert.match(assignHelperSrc, /onNavigate\('wo_assignment'\)/);
  assert.doesNotMatch(assignHelperSrc, /progress_dashboard/);
  assert.doesNotMatch(assignHelperSrc, /onDrillDown/);
  assert.doesNotMatch(assignHelperSrc, /openQuickAssignModal/);

  // 4. Card 2 (BELUM ASSIGN) click/keydown AND Lihat Penugasan button both invoke navigateToAssignWoUnassigned
  const card2Match = hubSrc.match(/\{\/\* Card 2: BELUM ASSIGN[\s\S]*?\{\/\* Card 3: CHECK-IN \/ PROGRESS/);
  assert.ok(card2Match, 'Card 2 BELUM ASSIGN block must exist');
  const card2Src = card2Match[0];
  assert.doesNotMatch(card2Src, /navigateWithDrilldown/);
  assert.doesNotMatch(card2Src, /openQuickAssignModal/);
  assert.doesNotMatch(card2Src, /Assign Sekarang/);
  const calls = card2Src.match(/navigateToAssignWoUnassigned\(\)/g) || [];
  assert.equal(calls.length, 3, 'Card 2 onClick, onKeyDown, and Lihat Penugasan button must share navigateToAssignWoUnassigned()');
  assert.match(card2Src, /e\.stopPropagation\(\);\s*navigateToAssignWoUnassigned\(\);/);
  assert.match(card2Src, />\s*Lihat Penugasan\s*<\/button>/);

  // 5. Other KPI cards in StitchLeaderCommandHub still use navigateWithDrilldown
  assert.match(hubSrc, /navigateWithDrilldown\('total_today',\s*'all'\)/);
  assert.match(hubSrc, /navigateWithDrilldown\('checked_in_progress',\s*'in_progress'\)/);
  assert.match(hubSrc, /navigateWithDrilldown\('butuh_approval',\s*'all'\)/);
  assert.match(hubSrc, /navigateWithDrilldown\('approved_done',\s*'completed'\)/);
  assert.match(hubSrc, /navigateWithDrilldown\('kendala_revisi',\s*'all'\)/);
});

test('LeaderPortal enforces eligible Unassigned filtering for Assign WO and auto-scrolls directly to table on desktop & mobile', async () => {
  const {
    filterLeaderUnsignWorkOrders,
    isTicketEligibleUnassignedForAssignWo
  } = await import('../src/services/assignmentClientHelpers.ts');

  const portalPath = path.resolve(process.cwd(), 'src/components/portals/LeaderPortal.tsx');
  const portalSrc = fs.readFileSync(portalPath, 'utf8');
  const panelPath = path.resolve(process.cwd(), 'src/components/portals/LeaderAssignMatrixPanel.tsx');
  const panelSrc = fs.readFileSync(panelPath, 'utf8');

  // 1. Source wiring: LeaderPortal clears stale non-unassigned drilldowns on wo_assignment & enforces isTicketEligibleUnassignedForAssignWo
  assert.match(
    portalSrc,
    /if \(activeTab === 'wo_assignment' && activeKpiDrilldown && activeKpiDrilldown\.filterKey !== 'unassigned'\)\s*\{\s*setActiveKpiDrilldown\(null\);\s*\}/
  );
  assert.match(
    portalSrc,
    /if \(activeTab === 'wo_assignment'\)\s*\{\s*if \(!isTicketEligibleUnassignedForAssignWo\(t\)\)\s*\{\s*return false;\s*\}/
  );

  // 2. Auto-scroll target and safe requestAnimationFrame effect exist without arbitrary setTimeout
  assert.match(portalSrc, /const assignWoTableSectionRef = useRef<HTMLDivElement \| null>\(null\);/);
  assert.match(
    portalSrc,
    /ref=\{assignWoTableSectionRef\}\s+data-testid="leader-assign-wo-table-section"/
  );
  const scrollEffectMatch = portalSrc.match(
    /useEffect\(\(\) => \{\s*if \(!assignUnassignedDrilldownSignature\)[\s\S]*?\}, \[assignUnassignedDrilldownSignature, showLoadingPlaceholder\]\);/
  );
  assert.ok(scrollEffectMatch, 'Assign WO auto-scroll useEffect must exist');
  assert.match(scrollEffectMatch[0], /requestAnimationFrame/);
  assert.match(scrollEffectMatch[0], /scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
  assert.doesNotMatch(scrollEffectMatch[0], /setTimeout/);

  // 3. LeaderAssignMatrixPanel keeps Semua Unassigned chip active when statusFilter === 'unassigned' & renders both desktop table + mobile cards
  assert.match(
    panelSrc,
    /\(statusFilter === 'all' \|\| statusFilter === 'unassigned'\) && categoryFilter === 'ALL'/
  );
  assert.match(panelSrc, /statusFilter !== 'all' && statusFilter !== 'unassigned'/);
  const panelPaginatedUses = panelSrc.match(/paginatedTickets\.map\(/g) || [];
  assert.equal(panelPaginatedUses.length, 2, 'Assign WO panel must serve filtered paginatedTickets to both mobile cards and desktop table');

  // 4. Data accuracy: eligible unassigned vs excluded/assigned/other-scope/other-date WOs
  const testTickets: Ticket[] = [
    makeTicket({
      id: 'UA_VALID_1',
      woNumber: 'WO-UA-01',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'Pending',
      appointmentDate: '2026-12-11',
      date: '2026-12-11'
    }),
    makeTicket({
      id: 'UA_VALID_2',
      woNumber: 'WO-UA-02',
      installerId: '',
      installerName: 'Unassigned',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'Pending',
      appointmentDate: '2026-12-11',
      date: '2026-12-11'
    }),
    makeTicket({
      id: 'UA_ASSIGNED',
      woNumber: 'WO-ASG-01',
      installerId: 'inst_a',
      installerName: 'Teknisi Andi',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'Pending',
      appointmentDate: '2026-12-11',
      date: '2026-12-11'
    }),
    makeTicket({
      id: 'UA_CANCELLED',
      woNumber: 'WO-CNC-01',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'Cancelled',
      appointmentDate: '2026-12-11',
      date: '2026-12-11'
    }),
    makeTicket({
      id: 'UA_COMPLETED',
      woNumber: 'WO-CMP-01',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'Done',
      ticketResult: 'Closed',
      appointmentDate: '2026-12-11',
      date: '2026-12-11'
    }),
    makeTicket({
      id: 'UA_OTHER_AREA',
      woNumber: 'WO-AREA-01',
      area: 'Bekasi',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'Pending',
      appointmentDate: '2026-12-11',
      date: '2026-12-11'
    }),
    makeTicket({
      id: 'UA_OTHER_DATE',
      woNumber: 'WO-DATE-01',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'Pending',
      appointmentDate: '2026-12-10',
      date: '2026-12-10'
    })
  ];

  assert.equal(isTicketEligibleUnassignedForAssignWo(testTickets[0]), true);
  assert.equal(isTicketEligibleUnassignedForAssignWo(testTickets[1]), true);
  assert.equal(isTicketEligibleUnassignedForAssignWo(testTickets[2]), false);
  assert.equal(isTicketEligibleUnassignedForAssignWo(testTickets[3]), false);
  assert.equal(isTicketEligibleUnassignedForAssignWo(testTickets[4]), false);

  const scopedUnassigned = filterLeaderUnsignWorkOrders(testTickets, LEADER_USER, '2026-12-11');
  assert.deepEqual(
    scopedUnassigned.map(t => t.id),
    ['UA_VALID_1', 'UA_VALID_2']
  );
});



