import test from 'node:test';
import assert from 'node:assert/strict';

import type { Ticket, User, WOKpiFilterKey } from '../src/types/index.ts';
import {
  getJakartaDateStringCanonical,
  normalizeStrictAppointmentDateCanonical,
  dedupeTicketsByCanonicalIdCanonical,
  dedupeTicketsWithDiagnosticsCanonical,
  isScopeTextMatchCanonical,
  doesContractorScopeMatchCanonical,
  doesAreaScopeMatchCanonical,
  isTicketInLeaderScopeCanonical,
  isTicketInInstallerScopeCanonical,
  scopeTicketsCanonical,
  hasValidLeaderScopeCanonical,
  hasValidHousePhotoCheckInCanonical,
  isFieldRequestedWoCanonical,
  isInstallerActiveCheckedInUnfinishedCanonical,
  isTicketVisibleToInstallerTodayCanonical,
  getCanonicalWoPrimaryStage,
  computeKpiCountsFromScopedCanonical,
  computeSharedOperationalMetricsCanonical,
  formatKpiMetricPct,
  isKpiSummaryMatchedCanonical,
  resolveKpiFreshnessStatus,
  formatWibTimestampShort,
  KPI_FIELD_METRIC_SEMANTICS
} from '../shared/woKpiEngine.ts';
import {
  isContractorMatch,
  isAreaMatch,
  doesContractorScopeMatch,
  doesAreaScopeMatch
} from '../server/appFlowHelpers.ts';
import {
  isScopeStringMatch,
  isContractorScopeMatchClient,
  isTicketInLeaderScope
} from '../src/services/assignmentClientHelpers.ts';
import { checkTicketAccess } from '../server.ts';
import {
  computeKpiSummary as computeServerKpiSummary,
  computeFieldDispatchCountsCanonical as computeServerFieldDispatchCounts,
  computeSharedOperationalMetricsCanonical as computeServerSharedMetrics,
  filterTicketsForKpiDrilldownCanonical as filterServerTicketsForDrilldown,
  matchesKpiFilter as matchesServerKpiFilter
} from '../server/woLifecycleService.ts';
import {
  computeClientKpiSummary,
  computeFieldDispatchCounts,
  computeInstallerPrimaryKpiCounts,
  computeSharedOperationalMetrics,
  filterTicketsForKpiDrilldown,
  hasValidLeaderScope,
  isInstallerActiveCheckedInUnfinished,
  isTicketVisibleToInstallerToday,
  matchesKpiFilter
} from '../src/services/woLifecycleService.ts';
import { getAllInstallerWorkOrdersFromSupabasePaginated } from '../server/supabaseAdapter.ts';

const TODAY_WIB = '2026-12-11';
const YESTERDAY_WIB = '2026-12-10';

const SUPER_ADMIN: User = {
  id: 'usr_sa_1',
  name: 'Super Admin',
  username: 'superadmin',
  role: 'super_admin',
  active: true
};

const DISPATCH_USER: User = {
  id: 'usr_disp_1',
  name: 'Dispatch Ops',
  username: 'dispatch1',
  role: 'dispatch',
  active: true
};

const LEADER_FIBERINDO_BDG: User = {
  id: 'usr_ldr_1',
  name: 'Leader Bandung',
  username: 'leader_bdg',
  role: 'leader',
  contractorId: 'ctr_fib',
  contractor: 'PT Fiberindo',
  area: 'Bandung 01',
  active: true
};

const LEADER_UNCONFIGURED: User = {
  id: 'usr_ldr_empty',
  name: 'Leader Tanpa Scope',
  username: 'leader_noscope',
  role: 'leader',
  contractor: '',
  contractorId: '',
  area: '',
  active: true
};

const INSTALLER_A: User = {
  id: 'inst_a',
  firebaseUid: 'fb_uid_inst_a',
  name: 'Teknisi A',
  username: 'teknisi_a',
  role: 'installer',
  contractorId: 'ctr_fib',
  contractor: 'PT Fiberindo',
  area: 'Bandung 01',
  active: true
};

function makeWo(overrides: Partial<Ticket>): Ticket {
  return {
    id: overrides.id || `wo_${Math.random().toString(36).slice(2, 9)}`,
    woNumber: overrides.woNumber || 'WO-TEST-001',
    idCustomer: 'CUST-001',
    customerName: 'Pelanggan Test',
    customerPhone: '08123456789',
    address: 'Jl. Test No. 1',
    area: 'Bandung 01',
    contractorId: 'ctr_fib',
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

const VALID_HOUSE_LOC = {
  latitude: -6.9175,
  longitude: 107.6191,
  geotagStatus: 'valid' as const,
  slotKey: 'customer_house' as const,
  photoUrl: 'https://storage.morajaws.id/house.jpg',
  capturedAt: `${TODAY_WIB}T02:15:00.000Z`
};

const COMPREHENSIVE_FIXTURE: Ticket[] = [
  // 1. Unassigned
  makeWo({
    id: 'wo_unassigned',
    woNumber: 'WO-01',
    installerName: '',
    installerId: '',
    assignedTo: '',
    statusWOInstaller: 'Unassigned',
    leaderName: ''
  }),
  // 2. Assigned, belum check-in (field_requested)
  makeWo({
    id: 'wo_requested',
    woNumber: 'WO-02',
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Assigned'
  }),
  // 3. Valid Check-in dengan foto rumah + GPS sah (field_checkin + checked_in_progress)
  makeWo({
    id: 'wo_valid_checkin',
    woNumber: 'WO-03',
    installerId: 'fb_uid_inst_a', // matched via firebaseUid
    installerName: 'Teknisi A',
    statusWOInstaller: 'In Progress',
    workSessionStatus: 'Sedang Dikerjakan',
    checkInAt: `${TODAY_WIB}T02:15:00.000Z`,
    houseLocation: VALID_HOUSE_LOC,
    technicalReport: {
      photoSlots: [
        {
          slotKey: 'customer_house',
          url: 'https://storage.morajaws.id/house.jpg',
          latitude: -6.9175,
          longitude: 107.6191,
          geotagStatus: 'valid',
          uploadStatus: 'uploaded'
        }
      ]
    } as any
  }),
  // 4. Invalid Check-in: ada checkInAt & foto tapi GPS (0,0) -> NOT counted in field_checkin
  makeWo({
    id: 'wo_invalid_checkin_zero_gps',
    woNumber: 'WO-04',
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    statusWOInstaller: 'In Progress',
    workSessionStatus: 'Sedang Dikerjakan',
    checkInAt: `${TODAY_WIB}T02:20:00.000Z`,
    houseLocation: {
      latitude: 0,
      longitude: 0,
      geotagStatus: 'missing',
      slotKey: 'customer_house',
      photoUrl: 'https://storage.morajaws.id/bad.jpg',
      capturedAt: `${TODAY_WIB}T02:20:00.000Z`
    } as any
  }),
  // 5. Report COMPLETE + BUTUH APPROVAL
  makeWo({
    id: 'wo_complete_wait_approval',
    woNumber: 'WO-05',
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'BUTUH APPROVAL',
    checkInAt: `${TODAY_WIB}T02:00:00.000Z`,
    checkOutAt: `${TODAY_WIB}T03:00:00.000Z`,
    houseLocation: VALID_HOUSE_LOC
  }),
  // 6. Report PENDING
  makeWo({
    id: 'wo_pending',
    woNumber: 'WO-06',
    installerId: 'inst_b',
    installerName: 'Teknisi B',
    statusWOInstaller: 'Pending Technical',
    reportStatusLabel: 'PENDING',
    approvalStatus: 'BUTUH APPROVAL',
    checkInAt: `${TODAY_WIB}T02:25:00.000Z`,
    checkOutAt: `${TODAY_WIB}T03:10:00.000Z`
  }),
  // 7. Report RESCHEDULE + APPROVED
  makeWo({
    id: 'wo_reschedule_approved',
    woNumber: 'WO-07',
    installerId: 'inst_b',
    installerName: 'Teknisi B',
    statusWOInstaller: 'Pending Technical',
    reportStatusLabel: 'RESCHEDULE',
    approvalStatus: 'APPROVED',
    statusWOAgent: 'Reschedule',
    ticketResult: 'Closed',
    checkInAt: `${TODAY_WIB}T02:30:00.000Z`,
    checkOutAt: `${TODAY_WIB}T03:05:00.000Z`
  }),
  // 8. Report CANCEL + APPROVED
  makeWo({
    id: 'wo_cancel_approved',
    woNumber: 'WO-08',
    installerId: 'inst_b',
    installerName: 'Teknisi B',
    statusWOInstaller: 'Failed / Cancelled',
    reportStatusLabel: 'CANCEL',
    approvalStatus: 'APPROVED',
    statusWOAgent: 'Cancel',
    ticketResult: 'Closed'
  }),
  // 9. Revision Rejected (report submitted + REVISI)
  makeWo({
    id: 'wo_revision',
    woNumber: 'WO-09',
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    statusWOInstaller: 'In Progress',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'REVISI',
    rejectedAt: `${TODAY_WIB}T04:00:00.000Z`,
    checkInAt: `${TODAY_WIB}T01:30:00.000Z`,
    houseLocation: VALID_HOUSE_LOC
  }),
  // 10. Approved Done + Closed in another area/vendor (Jakarta Selatan / PT Nusantara)
  makeWo({
    id: 'wo_other_vendor',
    woNumber: 'WO-10',
    contractorId: 'ctr_nus',
    contractorName: 'PT Nusantara',
    contactorName: 'PT Nusantara',
    area: 'Jakarta Selatan',
    leaderName: 'Leader Jaksel',
    installerId: 'inst_nus_1',
    installerName: 'Teknisi Nusantara',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'APPROVED',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    checkInAt: `${TODAY_WIB}T01:10:00.000Z`,
    checkOutAt: `${TODAY_WIB}T02:10:00.000Z`,
    houseLocation: VALID_HOUSE_LOC
  }),
  // 11. Installer midnight active unfinished check-in WO from YESTERDAY_WIB -> MUST appear for installer
  makeWo({
    id: 'wo_midnight_active',
    woNumber: 'WO-11',
    appointmentDate: YESTERDAY_WIB,
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    statusWOInstaller: 'In Progress',
    workSessionStatus: 'Sedang Dikerjakan',
    checkInAt: `${YESTERDAY_WIB}T16:30:00.000Z`, // 23:30 WIB
    checkOutAt: undefined,
    houseLocation: VALID_HOUSE_LOC
  }),
  // 12. Yesterday WO already closed -> MUST NOT appear in TODAY_WIB even for installer
  makeWo({
    id: 'wo_yesterday_closed',
    woNumber: 'WO-12',
    appointmentDate: YESTERDAY_WIB,
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'APPROVED',
    statusWOAgent: 'Done',
    ticketResult: 'Closed',
    checkInAt: `${YESTERDAY_WIB}T08:00:00.000Z`,
    checkOutAt: `${YESTERDAY_WIB}T09:00:00.000Z`
  }),
  // 13. Archived WO -> MUST be excluded everywhere
  makeWo({
    id: 'wo_archived',
    woNumber: 'WO-13',
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    isArchived: true
  }),
  // 14. Deleted WO -> MUST be excluded everywhere
  makeWo({
    id: 'wo_deleted',
    woNumber: 'WO-14',
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    isDeleted: true
  }),
  // 15. Duplicate of wo_requested (same ID) -> MUST NOT be double-counted
  makeWo({
    id: 'wo_requested',
    woNumber: 'WO-02',
    installerId: 'inst_a',
    installerName: 'Teknisi A',
    statusWOInstaller: 'Assigned'
  })
];

test('1 & 6 & 7. Assigned vs Unassigned, Archived/Deleted exclusion, and Duplicate deduplication', () => {
  const deduped = dedupeTicketsByCanonicalIdCanonical(COMPREHENSIVE_FIXTURE);
  // 15 items minus 1 archived, 1 deleted, 1 duplicate id = 12 unique active tickets
  assert.equal(deduped.length, 12);
  assert.equal(deduped.some(t => t.id === 'wo_archived' || t.id === 'wo_deleted'), false);

  const todayAll = filterTicketsForKpiDrilldown(COMPREHENSIVE_FIXTURE, {
    dateWIB: TODAY_WIB,
    scopeRole: 'super_admin',
    filterKey: 'total_today'
  });
  // Today excludes wo_midnight_active (yesterday), wo_yesterday_closed, wo_archived, wo_deleted, duplicate
  assert.equal(todayAll.length, 10);

  const unassigned = filterTicketsForKpiDrilldown(COMPREHENSIVE_FIXTURE, {
    dateWIB: TODAY_WIB,
    scopeRole: 'super_admin',
    filterKey: 'unassigned'
  });
  const assigned = filterTicketsForKpiDrilldown(COMPREHENSIVE_FIXTURE, {
    dateWIB: TODAY_WIB,
    scopeRole: 'super_admin',
    filterKey: 'assigned'
  });
  assert.equal(unassigned.length, 1);
  assert.equal(unassigned[0].id, 'wo_unassigned');
  assert.equal(assigned.length, 9);
  assert.equal(unassigned.length + assigned.length, todayAll.length);
});

test('2 & 3. Valid vs Invalid Check-in, Field Requested, and Complete/Pending/Reschedule/Cancel reports', () => {
  const validCheckInWo = COMPREHENSIVE_FIXTURE.find(t => t.id === 'wo_valid_checkin')!;
  const invalidZeroGpsWo = COMPREHENSIVE_FIXTURE.find(t => t.id === 'wo_invalid_checkin_zero_gps')!;
  const requestedWo = COMPREHENSIVE_FIXTURE.find(t => t.id === 'wo_requested')!;

  assert.equal(hasValidHousePhotoCheckInCanonical(validCheckInWo), true);
  assert.equal(hasValidHousePhotoCheckInCanonical(invalidZeroGpsWo), false);
  assert.equal(isFieldRequestedWoCanonical(requestedWo), true);
  assert.equal(isFieldRequestedWoCanonical(validCheckInWo), false);

  // Failed photo upload slot without houseLocation fallback must fail valid check-in
  const failedUploadWo = makeWo({
    id: 'wo_failed_upload',
    checkInAt: `${TODAY_WIB}T02:00:00.000Z`,
    technicalReport: {
      photoSlots: [
        {
          slotKey: 'customer_house',
          url: 'https://storage.morajaws.id/tmp.jpg',
          latitude: -6.9,
          longitude: 107.6,
          geotagStatus: 'valid',
          uploadStatus: 'failed'
        }
      ]
    } as any
  });
  assert.equal(hasValidHousePhotoCheckInCanonical(failedUploadWo), false);

  const summary = computeClientKpiSummary(COMPREHENSIVE_FIXTURE, SUPER_ADMIN, { dateWIB: TODAY_WIB });
  assert.equal(summary.fieldDispatchCounts.requested, 1); // only wo_requested
  assert.equal(summary.fieldDispatchCounts.checkIn, 4); // wo_valid_checkin, wo_complete_wait_approval, wo_revision, wo_other_vendor
  assert.equal(summary.fieldDispatchCounts.complete, 3); // wo_complete_wait_approval, wo_revision, wo_other_vendor
  assert.equal(summary.fieldDispatchCounts.pending, 1); // wo_pending
  assert.equal(summary.fieldDispatchCounts.reschedule, 1); // wo_reschedule_approved
  assert.equal(summary.fieldDispatchCounts.cancel, 1); // wo_cancel_approved
});

test('4. Installer midnight-crossing active checked-in unfinished WO exception', () => {
  const installerSummary = computeClientKpiSummary(COMPREHENSIVE_FIXTURE, INSTALLER_A, { dateWIB: TODAY_WIB });
  // Installer A has 5 today WOs (wo_requested, wo_valid_checkin, wo_invalid_checkin_zero_gps, wo_complete_wait_approval, wo_revision)
  // + 1 active unfinished check-in from yesterday (wo_midnight_active) = 6
  // Excluded: wo_yesterday_closed, wo_archived, wo_deleted, duplicate, and other installer WOs
  assert.equal(installerSummary.counts.totalToday, 6);

  const midnightWo = COMPREHENSIVE_FIXTURE.find(t => t.id === 'wo_midnight_active')!;
  const closedYesterdayWo = COMPREHENSIVE_FIXTURE.find(t => t.id === 'wo_yesterday_closed')!;
  assert.equal(isInstallerActiveCheckedInUnfinished(midnightWo), true);
  assert.equal(isTicketVisibleToInstallerToday(midnightWo, TODAY_WIB), true);
  assert.equal(isInstallerActiveCheckedInUnfinished(closedYesterdayWo), false);
  assert.equal(isTicketVisibleToInstallerToday(closedYesterdayWo, TODAY_WIB), false);

  // Checked-out yesterday WO must also NOT carry over
  const checkedOutYesterday = makeWo({
    id: 'wo_checked_out_yesterday',
    appointmentDate: YESTERDAY_WIB,
    installerId: 'inst_a',
    checkInAt: `${YESTERDAY_WIB}T15:00:00.000Z`,
    checkOutAt: `${YESTERDAY_WIB}T16:00:00.000Z`
  });
  assert.equal(isInstallerActiveCheckedInUnfinishedCanonical(checkedOutYesterday), false);
  assert.equal(isTicketVisibleToInstallerTodayCanonical(checkedOutYesterday, TODAY_WIB), false);
});

test('5. WIB (Asia/Jakarta UTC+7) vs UTC date boundary normalization', () => {
  // 2026-12-10T16:59:59Z = 2026-12-10 23:59:59 WIB
  assert.equal(normalizeStrictAppointmentDateCanonical('2026-12-10T16:59:59.000Z'), '2026-12-10');
  // 2026-12-10T17:00:00Z = 2026-12-11 00:00:00 WIB
  assert.equal(normalizeStrictAppointmentDateCanonical('2026-12-10T17:00:00.000Z'), '2026-12-11');
  assert.equal(getJakartaDateStringCanonical(new Date('2026-12-10T17:00:00.000Z')), '2026-12-11');
  // Invalid date values return null safely
  assert.equal(normalizeStrictAppointmentDateCanonical('Invalid Date'), null);
  assert.equal(normalizeStrictAppointmentDateCanonical('-'), null);
});

test('8 & 9. Role scoping (Super Admin, Dispatch, Leader valid & unconfigured, Installer) + Contractor/Area filters', () => {
  assert.equal(hasValidLeaderScope(LEADER_FIBERINDO_BDG), true);
  assert.equal(hasValidLeaderScope(LEADER_UNCONFIGURED), false);
  assert.equal(hasValidLeaderScopeCanonical(LEADER_UNCONFIGURED), false);

  // Unconfigured leader MUST see 0 tickets (never fallback to first contractor)
  const unconfiguredLeaderSummary = computeClientKpiSummary(COMPREHENSIVE_FIXTURE, LEADER_UNCONFIGURED, {
    dateWIB: TODAY_WIB
  });
  assert.equal(unconfiguredLeaderSummary.counts.totalToday, 0);

  // Configured leader (PT Fiberindo / Bandung 01) excludes PT Nusantara / Jakarta Selatan (wo_other_vendor)
  const leaderSummary = computeClientKpiSummary(COMPREHENSIVE_FIXTURE, LEADER_FIBERINDO_BDG, {
    dateWIB: TODAY_WIB
  });
  assert.equal(leaderSummary.counts.totalToday, 9);

  // Super Admin filtered to PT Nusantara + Jakarta Selatan sees only 1 WO
  const filteredSuperAdmin = computeClientKpiSummary(COMPREHENSIVE_FIXTURE, SUPER_ADMIN, {
    dateWIB: TODAY_WIB,
    contractorFilter: 'PT Nusantara',
    areaFilter: 'Jakarta Selatan'
  });
  assert.equal(filteredSuperAdmin.counts.totalToday, 1);

  // Mutually exclusive primary stage assignment sums to exact totalToday for Leader
  const leaderToday = filterTicketsForKpiDrilldown(COMPREHENSIVE_FIXTURE, {
    dateWIB: TODAY_WIB,
    scopeRole: 'leader',
    contractorFilter: 'PT Fiberindo',
    areaFilter: 'Bandung 01',
    filterKey: 'total_today'
  });
  const stageSeen = new Set<string>();
  for (const wo of leaderToday) {
    const stage = getCanonicalWoPrimaryStage(wo);
    assert.ok(stage);
    stageSeen.add(wo.id);
  }
  assert.equal(stageSeen.size, leaderSummary.counts.totalToday);
});

test('10. Zero-denominator percentages return null (no fake 100% or 0%) and timestamp format handles empty', () => {
  const emptyMetrics = computeSharedOperationalMetrics([]);
  assert.equal(emptyMetrics.houseEligibleCount, 0);
  assert.equal(emptyMetrics.houseGeotagPct, null);
  assert.equal(emptyMetrics.ftrDenominator, 0);
  assert.equal(emptyMetrics.ftrRatePct, null);
  assert.equal(emptyMetrics.slaPct, null);
  assert.equal(emptyMetrics.approvalRatePct, null);

  // Unchecked-in assigned ticket without report must NOT count as FTR success
  const waitingOnly = [
    makeWo({
      id: 'wo_wait_only',
      installerId: 'inst_a',
      installerName: 'Teknisi A',
      statusWOInstaller: 'Assigned'
    })
  ];
  const waitMetrics = computeSharedOperationalMetrics(waitingOnly);
  assert.equal(waitMetrics.submittedReportsCount, 0);
  assert.equal(waitMetrics.ftrDenominator, 0);
  assert.equal(waitMetrics.ftrRatePct, null);
  assert.equal(waitMetrics.houseEligibleCount, 0);
  assert.equal(waitMetrics.houseGeotagPct, null);

  // Empty timestamp returns em-dash
  assert.equal(formatWibTimestampShort(null), '—');
  assert.equal(formatWibTimestampShort('not-a-date'), '—');
});

test('11. Installer >500 tickets pagination fetches all pages without stopping at 500', async () => {
  const totalTickets = 650;
  const page1 = Array.from({ length: 500 }, (_, i) =>
    makeWo({ id: `inst_bulk_${i + 1}`, woNumber: `WO-BULK-${i + 1}`, installerId: 'inst_a' })
  );
  // Page 2 includes 1 overlapping duplicate id (inst_bulk_500) + 150 new tickets = 151 rows
  const page2 = [
    page1[499],
    ...Array.from({ length: 150 }, (_, i) =>
      makeWo({ id: `inst_bulk_${501 + i}`, woNumber: `WO-BULK-${501 + i}`, installerId: 'inst_a' })
    )
  ];

  const requestedPages: number[] = [];
  const res = await getAllInstallerWorkOrdersFromSupabasePaginated(
    { appointmentDate: TODAY_WIB },
    async opts => {
      const page = opts.page || 1;
      requestedPages.push(page);
      return {
        success: true,
        data: {
          tickets: page === 1 ? page1 : page2,
          total: totalTickets,
          page,
          limit: 500,
          totalPages: 2
        }
      };
    }
  );

  assert.equal(res.success, true);
  assert.deepEqual(requestedPages, [1, 2]);
  assert.equal(res.data?.tickets.length, 650);

  const installer650Summary = computeClientKpiSummary(res.data!.tickets, INSTALLER_A, { dateWIB: TODAY_WIB });
  assert.equal(installer650Summary.counts.totalToday, 650);
});

test('12. Exact Backend <-> Frontend KPI summary parity across ALL roles on identical fixtures', () => {
  const roles: User[] = [SUPER_ADMIN, DISPATCH_USER, LEADER_FIBERINDO_BDG, LEADER_UNCONFIGURED, INSTALLER_A];

  for (const user of roles) {
    const serverScoped = scopeTicketsCanonical(COMPREHENSIVE_FIXTURE, user);
    const backendSummary = computeServerKpiSummary(serverScoped, {
      dateWIB: TODAY_WIB,
      scopeRole: user.role,
      contractorFilter: 'ALL',
      areaFilter: 'ALL'
    });
    const frontendSummary = computeClientKpiSummary(COMPREHENSIVE_FIXTURE, user, {
      dateWIB: TODAY_WIB,
      contractorFilter: 'ALL',
      areaFilter: 'ALL'
    });

    assert.deepEqual(frontendSummary.counts, backendSummary.counts, `Counts mismatch for role ${user.role}`);
    assert.deepEqual(
      frontendSummary.fieldDispatchCounts,
      backendSummary.fieldDispatchCounts,
      `Field counts mismatch for role ${user.role}`
    );
    assert.equal(
      frontendSummary.byVendor.length,
      backendSummary.byVendor.length,
      `Vendor breakdown mismatch for ${user.role}`
    );
    assert.equal(
      frontendSummary.byArea.length,
      backendSummary.byArea.length,
      `Area breakdown mismatch for ${user.role}`
    );

    // Server vs Client Shared Operational Metrics parity
    const serverMetrics = computeServerSharedMetrics(serverScoped);
    const clientMetrics = computeSharedOperationalMetrics(serverScoped);
    assert.deepEqual(clientMetrics.counts, serverMetrics.counts);
    assert.equal(clientMetrics.houseGeotagPct, serverMetrics.houseGeotagPct);
    assert.equal(clientMetrics.ftrRatePct, serverMetrics.ftrRatePct);
  }
});

test('13. Exact KPI Card <-> Drilldown 1:1 count parity and Freshness state transitions', () => {
  const summary = computeClientKpiSummary(COMPREHENSIVE_FIXTURE, SUPER_ADMIN, { dateWIB: TODAY_WIB });
  const fieldCounts = summary.fieldDispatchCounts;
  const c = summary.counts;

  const expectedByKey: Array<[WOKpiFilterKey, number]> = [
    ['total_today', c.totalToday],
    ['unassigned', c.unassigned],
    ['assigned', c.assigned],
    ['not_checked_in', c.notCheckedIn],
    ['checked_in_progress', c.checkedInProgress],
    ['report_pending', c.reportPending],
    ['report_complete', c.reportComplete],
    ['report_reschedule', c.reportReschedule],
    ['report_cancel', c.reportCancel],
    ['field_checkin', fieldCounts.checkIn],
    ['field_complete', fieldCounts.complete],
    ['field_requested', fieldCounts.requested],
    ['field_reschedule', fieldCounts.reschedule],
    ['field_pending', fieldCounts.pending],
    ['field_cancel', fieldCounts.cancel],
    ['butuh_approval', c.butuhApproval],
    ['approved', c.approved],
    ['approved_done', c.approvedDone],
    ['approved_pending', c.approvedPending],
    ['approved_reschedule', c.approvedReschedule],
    ['approved_cancel', c.approvedCancel],
    ['revision_rejected', c.revisionRejected],
    ['revision_unassigned', c.revisionUnassigned],
    ['kendala_revisi', c.kendalaRevisi],
    ['closed', c.closed],
    ['unmapped_distribution', c.unmappedDistribution]
  ];

  for (const [filterKey, cardCount] of expectedByKey) {
    const clientRows = filterTicketsForKpiDrilldown(COMPREHENSIVE_FIXTURE, {
      dateWIB: TODAY_WIB,
      scopeRole: 'super_admin',
      filterKey
    });
    const serverRows = filterServerTicketsForDrilldown(COMPREHENSIVE_FIXTURE, {
      dateWIB: TODAY_WIB,
      scopeRole: 'super_admin',
      filterKey
    });
    assert.equal(clientRows.length, cardCount, `Client drilldown count mismatch for ${filterKey}`);
    assert.equal(serverRows.length, cardCount, `Server drilldown count mismatch for ${filterKey}`);
    assert.equal(
      clientRows.every(r => matchesKpiFilter(r, filterKey) && matchesServerKpiFilter(r, filterKey)),
      true
    );
  }

  // Installer primary cards & Field matrix parity
  const installerTodayTickets = filterTicketsForKpiDrilldown(COMPREHENSIVE_FIXTURE, {
    dateWIB: TODAY_WIB,
    scopeRole: 'installer',
    filterKey: 'total_today'
  }).filter(t => t.installerId === INSTALLER_A.id || t.installerId === INSTALLER_A.firebaseUid);
  const instField = computeFieldDispatchCounts(installerTodayTickets);
  const instPrimary = computeInstallerPrimaryKpiCounts(installerTodayTickets, instField);
  assert.equal(instPrimary.tugasBaru, instField.requested);
  assert.equal(instPrimary.checkIn, instField.checkIn);
  assert.equal(instPrimary.selesai, instField.complete);
  assert.equal(computeServerFieldDispatchCounts(installerTodayTickets).checkIn, instField.checkIn);

  // Freshness Resolver transitions: LIVE, STALE, ESTIMASI, ERROR
  assert.equal(
    resolveKpiFreshnessStatus({ kpiSummary: summary, kpiError: null, isMatchedFilter: true }),
    'LIVE'
  );
  assert.equal(
    resolveKpiFreshnessStatus({ kpiSummary: summary, kpiError: 'Network timeout', isMatchedFilter: true }),
    'STALE'
  );
  assert.equal(
    resolveKpiFreshnessStatus({ kpiSummary: null, kpiError: null, isMatchedFilter: false, hasLocalTickets: true }),
    'ESTIMASI'
  );
  assert.equal(
    resolveKpiFreshnessStatus({ kpiSummary: null, kpiError: 'HTTP 500', isMatchedFilter: false, hasLocalTickets: false }),
    'ERROR'
  );
});

// ============================================================================
// PRODUCTION HARDENING & INDEPENDENT VALIDATION SUITES (TESTS 14 - 20)
// ============================================================================

test('14. [Security Scope] Rejects substring matches, mismatched contractor IDs, empty/ambiguous areas across shared/backend/frontend', () => {
  // Negative substring tests
  assert.equal(isScopeTextMatchCanonical('Fiberindo', 'Fiberindo Barat'), false);
  assert.equal(isScopeTextMatchCanonical('Fiberindo Barat', 'Fiberindo'), false);
  assert.equal(isScopeTextMatchCanonical('Bandung 01', 'Bandung 010'), false);
  assert.equal(isScopeTextMatchCanonical('Bandung 010', 'Bandung 01'), false);
  assert.equal(isScopeTextMatchCanonical('Bandung 01', 'Bandung 01 - Arcamanik'), false);

  // Backend & frontend helpers must stay 100% aligned with canonical matcher
  for (const [a, b, expected] of [
    ['PT Fiberindo', 'pt   fiberindo', true],
    ['Fiberindo', 'Fiberindo Barat', false],
    ['Bandung 01', 'Bandung 010', false],
    ['ALL', 'Bandung 01', false],
    ['*', 'PT Fiberindo', false],
    ['-', '-', false],
    ['null', 'null', false],
    ['', 'Bandung 01', false]
  ] as const) {
    assert.equal(isScopeTextMatchCanonical(a, b), expected);
    assert.equal(isContractorMatch(a, b), expected);
    assert.equal(isAreaMatch(a, b), expected);
    assert.equal(isScopeStringMatch(a, b), expected);
  }

  // Different contractorId MUST fail even when names are identical
  const diffIdSameName = {
    userContractorId: 'ctr_001',
    userContractorName: 'PT Fiberindo',
    targetContractorId: 'ctr_002',
    targetContractorName: 'PT Fiberindo'
  };
  assert.equal(doesContractorScopeMatchCanonical(diffIdSameName), false);
  assert.equal(doesContractorScopeMatch(diffIdSameName), false);
  assert.equal(
    isContractorScopeMatchClient(
      diffIdSameName.userContractorId,
      diffIdSameName.userContractorName,
      diffIdSameName.targetContractorId,
      diffIdSameName.targetContractorName
    ),
    false
  );

  // Same contractorId succeeds even if display name formatting differs
  assert.equal(
    doesContractorScopeMatchCanonical({
      userContractorId: 'ctr_001',
      userContractorName: 'PT Fiberindo',
      targetContractorId: 'CTR_001',
      targetContractorName: 'PT Fiberindo Nusantara'
    }),
    true
  );

  // Name fallback ONLY when ID is absent on at least one side, and strictly exact
  assert.equal(
    doesContractorScopeMatchCanonical({
      userContractorId: 'ctr_001',
      userContractorName: 'Fiberindo',
      targetContractorId: null,
      targetContractorName: 'Fiberindo'
    }),
    true
  );
  assert.equal(
    doesContractorScopeMatchCanonical({
      userContractorId: 'ctr_001',
      userContractorName: 'Fiberindo',
      targetContractorId: null,
      targetContractorName: 'Fiberindo Barat'
    }),
    false
  );

  // Empty or ambiguous area MUST fail closed (never widen access)
  for (const badArea of ['', '   ', null, undefined, 'ALL', 'all', '*', '-', '—', 'N/A', 'null', 'undefined', 'Semua Area']) {
    assert.equal(doesAreaScopeMatchCanonical(badArea as any, 'Bandung 01'), false, `userArea=${String(badArea)}`);
    assert.equal(doesAreaScopeMatch(badArea as any, 'Bandung 01'), false);
    assert.equal(doesAreaScopeMatchCanonical('Bandung 01', badArea as any), false, `targetArea=${String(badArea)}`);
  }

  // Leader with empty area is invalid & cannot access any WO
  const leaderEmptyArea: User = {
    id: 'usr_ldr_noarea',
    name: 'Leader Tanpa Area',
    username: 'ldr_noarea',
    role: 'leader',
    contractorId: 'ctr_fib',
    contractor: 'Fiberindo',
    area: '',
    active: true
  };
  assert.equal(hasValidLeaderScopeCanonical(leaderEmptyArea), false);

  const woFiberindoBdg01 = makeWo({
    id: 'wo_s1',
    woNumber: 'WO-S1',
    contractorId: 'ctr_fib',
    contractorName: 'Fiberindo',
    contactorName: 'Fiberindo',
    area: 'Bandung 01',
    installerId: 'inst_a'
  });
  const woFiberindoBarat = makeWo({
    id: 'wo_s2',
    woNumber: 'WO-S2',
    contractorId: '',
    contractorName: 'Fiberindo Barat',
    contactorName: 'Fiberindo Barat',
    area: 'Bandung 01',
    installerId: 'inst_a'
  });
  const woBandung010 = makeWo({
    id: 'wo_s3',
    woNumber: 'WO-S3',
    contractorId: 'ctr_fib',
    contractorName: 'Fiberindo',
    contactorName: 'Fiberindo',
    area: 'Bandung 010',
    installerId: 'inst_a'
  });
  const woDiffContractorId = makeWo({
    id: 'wo_s4',
    woNumber: 'WO-S4',
    contractorId: 'ctr_fib_clone',
    contractorName: 'Fiberindo',
    contactorName: 'Fiberindo',
    area: 'Bandung 01',
    installerId: 'inst_a'
  });

  const strictLeader: User = {
    id: 'usr_ldr_strict',
    name: 'Leader Strict',
    username: 'ldr_strict',
    role: 'leader',
    contractorId: 'ctr_fib',
    contractor: 'Fiberindo',
    area: 'Bandung 01',
    active: true
  };
  const strictInstaller: User = {
    id: 'inst_a',
    name: 'Teknisi A',
    username: 'inst_a',
    role: 'installer',
    contractorId: 'ctr_fib',
    contractor: 'Fiberindo',
    area: 'Bandung 01',
    active: true
  };

  assert.equal(isTicketInLeaderScopeCanonical(woFiberindoBdg01, leaderEmptyArea), false);
  assert.equal(isTicketInLeaderScope(woFiberindoBdg01, leaderEmptyArea), false);
  assert.equal(checkTicketAccess(woFiberindoBdg01, leaderEmptyArea as any), false);

  assert.deepEqual(
    scopeTicketsCanonical([woFiberindoBdg01, woFiberindoBarat, woBandung010, woDiffContractorId], strictLeader).map(t => t.id),
    ['wo_s1']
  );
  // Backend checkTicketAccess parity for Leader, Installer, Super Admin, Dispatch
  for (const wo of [woFiberindoBdg01, woFiberindoBarat, woBandung010, woDiffContractorId]) {
    assert.equal(checkTicketAccess(wo, strictLeader as any), isTicketInLeaderScopeCanonical(wo, strictLeader));
    assert.equal(checkTicketAccess(wo, strictInstaller as any), isTicketInInstallerScopeCanonical(wo, strictInstaller));
    assert.equal(checkTicketAccess(wo, SUPER_ADMIN as any), true);
    assert.equal(checkTicketAccess(wo, DISPATCH_USER as any), true);
  }

  // Installer sees own contractor WOs regardless of sub-area, excludes Fiberindo Barat & differing contractorId
  assert.deepEqual(
    scopeTicketsCanonical([woFiberindoBdg01, woFiberindoBarat, woBandung010, woDiffContractorId], strictInstaller).map(t => t.id),
    ['wo_s1', 'wo_s3']
  );
  // Super Admin and Dispatch retain full visibility
  assert.equal(scopeTicketsCanonical([woFiberindoBdg01, woFiberindoBarat, woBandung010, woDiffContractorId], SUPER_ADMIN).length, 4);
  assert.equal(scopeTicketsCanonical([woFiberindoBdg01, woFiberindoBarat, woBandung010, woDiffContractorId], DISPATCH_USER).length, 4);
});

test('15. [Deduplication] Order-invariant conflict resolution across duplicate IDs, duplicate WO numbers, cross-ID same WO, invalid keys, deleted/archived', () => {
  const olderSameId = makeWo({
    id: 'row_1',
    woNumber: 'WO-100',
    statusWOInstaller: 'Assigned',
    updatedAt: `${TODAY_WIB}T02:00:00.000Z`
  });
  const newerSameId = makeWo({
    id: 'row_1',
    woNumber: 'WO-100',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    updatedAt: `${TODAY_WIB}T05:00:00.000Z`
  });

  // Order invariance for duplicate ID
  assert.equal(dedupeTicketsByCanonicalIdCanonical([olderSameId, newerSameId])[0].statusWOInstaller, 'Completed');
  assert.equal(dedupeTicketsByCanonicalIdCanonical([newerSameId, olderSameId])[0].statusWOInstaller, 'Completed');

  // Different DB IDs sharing the same WO number (case/whitespace variation) -> merged deterministically
  const crossIdOld = makeWo({
    id: 'db_alpha',
    woNumber: 'wo-200',
    statusWOInstaller: 'Assigned',
    updatedAt: `${TODAY_WIB}T01:00:00.000Z`
  });
  const crossIdNew = makeWo({
    id: 'db_beta',
    woNumber: 'WO-200',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'APPROVED',
    updatedAt: `${TODAY_WIB}T06:00:00.000Z`
  });
  const forward = dedupeTicketsByCanonicalIdCanonical([crossIdOld, crossIdNew]);
  const reverse = dedupeTicketsByCanonicalIdCanonical([crossIdNew, crossIdOld]);
  assert.equal(forward.length, 1);
  assert.equal(reverse.length, 1);
  assert.equal(forward[0].id, 'db_beta');
  assert.equal(reverse[0].id, 'db_beta');

  // Duplicate WO number with empty DB ID: equal timestamp prefers record possessing real DB ID
  const noIdSameWo = { ...makeWo({ woNumber: 'WO-300', updatedAt: `${TODAY_WIB}T03:00:00.000Z` }), id: '' };
  const withIdSameWo = makeWo({ id: 'db_300', woNumber: 'WO-300', updatedAt: `${TODAY_WIB}T03:00:00.000Z` });
  assert.equal(dedupeTicketsByCanonicalIdCanonical([noIdSameWo, withIdSameWo]).length, 1);
  assert.equal(dedupeTicketsByCanonicalIdCanonical([noIdSameWo, withIdSameWo])[0].id, 'db_300');
  assert.equal(dedupeTicketsByCanonicalIdCanonical([withIdSameWo, noIdSameWo])[0].id, 'db_300');

  // Records without valid ID AND without valid WO number (including placeholders) are rejected
  const invalidRecords = [
    { id: '', woNumber: '' },
    { id: '   ', woNumber: '   ' },
    { id: 'null', woNumber: 'undefined' },
    { id: '-', woNumber: 'N/A' }
  ] as any[];

  // Deleted & archived records excluded; newer tombstone suppresses stale active copy
  const staleActiveTwin = makeWo({ id: 'db_del_twin', woNumber: 'WO-DEL', updatedAt: `${TODAY_WIB}T02:00:00.000Z` });
  const newerDeletedTwin = makeWo({ id: 'db_del_twin', woNumber: 'WO-DEL', isDeleted: true, updatedAt: `${TODAY_WIB}T04:00:00.000Z` });
  const archivedSnake = { ...makeWo({ id: 'db_arch_snake', woNumber: 'WO-ARCH' }), is_archived: true };

  const inputBatch = [...invalidRecords, staleActiveTwin, newerDeletedTwin, archivedSnake, crossIdOld, crossIdNew];
  const snapshotBefore = JSON.stringify(inputBatch);
  const { tickets: cleaned, stats } = dedupeTicketsWithDiagnosticsCanonical(inputBatch);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, 'db_beta');
  assert.equal(stats.invalidKeyCount, 4);
  assert.equal(stats.excludedCount, 3);
  assert.equal(stats.duplicateWoNumberCount, 1);
  // Original array and objects are never mutated
  assert.equal(JSON.stringify(inputBatch), snapshotBefore);
});

test('16. [Pagination & Completeness] Covers 500, 501, 1500, >25000 cap, empty last page, premature empty page, total drift, cross-page duplicate precedence, and mid-pagination errors', async () => {
  const buildSequentialFetcher = (totalCount: number, pageLimit = 500) => {
    const requestedPages: number[] = [];
    const totalPages = Math.max(1, Math.ceil(totalCount / pageLimit));
    const fetcher = async (opts: any) => {
      const page = opts.page || 1;
      requestedPages.push(page);
      const start = (page - 1) * pageLimit;
      const end = Math.min(totalCount, start + pageLimit);
      const tickets = Array.from({ length: Math.max(0, end - start) }, (_, idx) =>
        makeWo({ id: `p_${start + idx + 1}`, woNumber: `WO-P-${start + idx + 1}`, installerId: 'inst_a' })
      );
      return { success: true as const, data: { tickets, total: totalCount, page, limit: pageLimit, totalPages } };
    };
    return { fetcher, requestedPages };
  };

  // 500 records (1 page)
  const case500 = buildSequentialFetcher(500);
  const res500 = await getAllInstallerWorkOrdersFromSupabasePaginated({}, case500.fetcher);
  assert.equal(res500.success, true);
  assert.equal(res500.data?.isComplete, true);
  assert.equal(res500.data?.tickets.length, 500);
  assert.deepEqual(case500.requestedPages, [1]);

  // 501 records (2 pages)
  const case501 = buildSequentialFetcher(501);
  const res501 = await getAllInstallerWorkOrdersFromSupabasePaginated({}, case501.fetcher);
  assert.equal(res501.success, true);
  assert.equal(res501.data?.isComplete, true);
  assert.equal(res501.data?.tickets.length, 501);
  assert.deepEqual(case501.requestedPages, [1, 2]);

  // 1,500 records (3 pages)
  const case1500 = buildSequentialFetcher(1500);
  const res1500 = await getAllInstallerWorkOrdersFromSupabasePaginated({}, case1500.fetcher);
  assert.equal(res1500.success, true);
  assert.equal(res1500.data?.isComplete, true);
  assert.equal(res1500.data?.tickets.length, 1500);
  assert.deepEqual(case1500.requestedPages, [1, 2, 3]);

  // > 25,000 records (25,001 = 51 pages > default MAX_PAGES 50) -> MUST fail closed as INCOMPLETE
  const resOver25k = await getAllInstallerWorkOrdersFromSupabasePaginated({}, async opts => {
    const page = opts.page || 1;
    return {
      success: true,
      data: {
        tickets: [makeWo({ id: `big_${page}`, woNumber: `WO-BIG-${page}` })],
        total: 25001,
        page,
        limit: 500,
        totalPages: 51
      }
    };
  });
  assert.equal(resOver25k.success, false);
  assert.equal(resOver25k.error?.code, 'PAGINATION_LIMIT_EXCEEDED');
  assert.equal(resOver25k.data?.isComplete, false);
  assert.equal(resOver25k.data?.completenessStatus, 'INCOMPLETE');

  // Empty last page after server total shrank cleanly from 501 to 500 -> complete with drift flag
  const resEmptyLastShrank = await getAllInstallerWorkOrdersFromSupabasePaginated({}, async opts => {
    if (opts.page === 1) {
      return {
        success: true,
        data: {
          tickets: Array.from({ length: 500 }, (_, i) => makeWo({ id: `el_${i + 1}`, woNumber: `WO-EL-${i + 1}` })),
          total: 501,
          page: 1,
          limit: 500,
          totalPages: 2
        }
      };
    }
    return { success: true, data: { tickets: [], total: 500, page: 2, limit: 500, totalPages: 1 } };
  });
  assert.equal(resEmptyLastShrank.success, true);
  assert.equal(resEmptyLastShrank.data?.isComplete, true);
  assert.equal(resEmptyLastShrank.data?.totalChangedDuringPagination, true);
  assert.equal(resEmptyLastShrank.data?.tickets.length, 500);

  // Premature empty page before reaching last page while total remains 1,500 -> INCOMPLETE error
  const resPrematureEmpty = await getAllInstallerWorkOrdersFromSupabasePaginated({}, async opts => {
    if (opts.page === 1) {
      return {
        success: true,
        data: {
          tickets: Array.from({ length: 500 }, (_, i) => makeWo({ id: `pe_${i + 1}`, woNumber: `WO-PE-${i + 1}` })),
          total: 1500,
          page: 1,
          limit: 500,
          totalPages: 3
        }
      };
    }
    return { success: true, data: { tickets: [], total: 1500, page: opts.page || 2, limit: 500, totalPages: 3 } };
  });
  assert.equal(resPrematureEmpty.success, false);
  assert.equal(resPrematureEmpty.error?.code, 'PAGINATION_INCOMPLETE');
  assert.equal(resPrematureEmpty.data?.isComplete, false);

  // Total grows during pagination from 1,000 (2 pages) to 1,200 (3 pages) -> dynamically fetches page 3
  const driftPages: number[] = [];
  const resTotalGrew = await getAllInstallerWorkOrdersFromSupabasePaginated({}, async opts => {
    const page = opts.page || 1;
    driftPages.push(page);
    if (page === 1) {
      return {
        success: true,
        data: {
          tickets: Array.from({ length: 500 }, (_, i) => makeWo({ id: `dr_${i + 1}`, woNumber: `WO-DR-${i + 1}` })),
          total: 1000,
          page: 1,
          limit: 500,
          totalPages: 2
        }
      };
    }
    if (page === 2) {
      return {
        success: true,
        data: {
          tickets: Array.from({ length: 500 }, (_, i) => makeWo({ id: `dr_${501 + i}`, woNumber: `WO-DR-${501 + i}` })),
          total: 1200,
          page: 2,
          limit: 500,
          totalPages: 3
        }
      };
    }
    return {
      success: true,
      data: {
        tickets: Array.from({ length: 200 }, (_, i) => makeWo({ id: `dr_${1001 + i}`, woNumber: `WO-DR-${1001 + i}` })),
        total: 1200,
        page: 3,
        limit: 500,
        totalPages: 3
      }
    };
  });
  assert.equal(resTotalGrew.success, true);
  assert.equal(resTotalGrew.data?.isComplete, true);
  assert.equal(resTotalGrew.data?.totalChangedDuringPagination, true);
  assert.deepEqual(driftPages, [1, 2, 3]);
  assert.equal(resTotalGrew.data?.tickets.length, 1200);

  // Duplicate across pages must retain the NEWER record (not overwrite with stale page 2 copy)
  const newerOnPage1 = makeWo({ id: 'dup_x', woNumber: 'WO-DUP-X', statusWOInstaller: 'Completed', updatedAt: `${TODAY_WIB}T08:00:00.000Z` });
  const olderOnPage2 = makeWo({ id: 'dup_x', woNumber: 'WO-DUP-X', statusWOInstaller: 'Assigned', updatedAt: `${TODAY_WIB}T02:00:00.000Z` });
  const resCrossPageDup = await getAllInstallerWorkOrdersFromSupabasePaginated(
    {},
    async opts => ({
      success: true,
      data: {
        tickets: opts.page === 1
          ? [newerOnPage1, makeWo({ id: 'u_2', woNumber: 'WO-U-2' })]
          : [olderOnPage2, makeWo({ id: 'u_3', woNumber: 'WO-U-3' })],
        total: 3,
        page: opts.page || 1,
        limit: 2,
        totalPages: 2
      }
    }),
    { pageLimit: 2, maxPages: 10 }
  );
  assert.equal(resCrossPageDup.success, true);
  assert.equal(resCrossPageDup.data?.tickets.length, 3);
  assert.equal(resCrossPageDup.data?.tickets.find(t => t.id === 'dup_x')?.statusWOInstaller, 'Completed');
  assert.equal(resCrossPageDup.data?.dedupeStats?.duplicatesRemoved, 1);

  // Mid-pagination error return & thrown rejection -> never replaced with 0
  const resMidErr = await getAllInstallerWorkOrdersFromSupabasePaginated({}, async opts => {
    if (opts.page === 1) {
      return {
        success: true,
        data: { tickets: [makeWo({ id: 'ok_1', woNumber: 'WO-OK-1' })], total: 600, page: 1, limit: 500, totalPages: 2 }
      };
    }
    return { success: false, error: { code: 'TIMEOUT', message: 'Supabase timeout on page 2' } };
  });
  assert.equal(resMidErr.success, false);
  assert.equal(resMidErr.error?.code, 'TIMEOUT');

  const resMidThrow = await getAllInstallerWorkOrdersFromSupabasePaginated({}, async opts => {
    if (opts.page === 1) {
      return {
        success: true,
        data: { tickets: [makeWo({ id: 'ok_1', woNumber: 'WO-OK-1' })], total: 600, page: 1, limit: 500, totalPages: 2 }
      };
    }
    throw new Error('ECONNRESET');
  });
  assert.equal(resMidThrow.success, false);
  assert.equal(resMidThrow.error?.code, 'PAGINATION_FETCH_ERROR');
  assert.match(resMidThrow.error?.message || '', /ECONNRESET/);
});

test('17. [Independent Business Validation] Hardcoded expected KPI counts & drilldown IDs for all 26 WOKpiFilterKey across all 4 roles', () => {
  const HOUSE_SLOT_VALID = {
    photoSlots: [
      {
        slotKey: 'customer_house',
        url: 'https://storage.morajaws.id/house-ok.jpg',
        latitude: -6.9147,
        longitude: 107.6098,
        geotagStatus: 'valid',
        uploadStatus: 'uploaded'
      }
    ]
  } as any;

  const FIXTURE: Ticket[] = [
    // F01: Unassigned & unmapped distribution (Fiberindo / Bandung 01)
    makeWo({ id: 'F01', woNumber: 'WO-F01', installerId: '', installerName: '', statusWOInstaller: 'Unassigned', leaderName: '', distributionStatus: 'unmapped_leader' }),
    // F02: Assigned, belum check-in -> field_requested (inst_a)
    makeWo({ id: 'F02', woNumber: 'WO-F02', installerId: 'inst_a', installerName: 'Teknisi A', statusWOInstaller: 'Assigned' }),
    // F03: Checked-in with valid house photo + GPS, still in progress (inst_a)
    makeWo({ id: 'F03', woNumber: 'WO-F03', installerId: 'inst_a', installerName: 'Teknisi A', statusWOInstaller: 'In Progress', workSessionStatus: 'Sedang Dikerjakan', checkInAt: `${TODAY_WIB}T02:00:00.000Z`, houseLocation: VALID_HOUSE_LOC, technicalReport: HOUSE_SLOT_VALID }),
    // F04: Checked-in with GPS (0,0) -> checked_in_progress=true, field_checkin=false (inst_a)
    makeWo({ id: 'F04', woNumber: 'WO-F04', installerId: 'inst_a', installerName: 'Teknisi A', statusWOInstaller: 'In Progress', checkInAt: `${TODAY_WIB}T02:10:00.000Z`, houseLocation: { latitude: 0, longitude: 0, photoUrl: 'https://storage.morajaws.id/zero.jpg', geotagStatus: 'missing' } as any }),
    // F05: Submitted COMPLETE report + valid house check-in, BUTUH APPROVAL (inst_a) -> overlaps field_checkin & field_complete
    makeWo({ id: 'F05', woNumber: 'WO-F05', installerId: 'inst_a', installerName: 'Teknisi A', statusWOInstaller: 'Completed', reportStatusLabel: 'COMPLETE', approvalStatus: 'BUTUH APPROVAL', checkInAt: `${TODAY_WIB}T01:30:00.000Z`, checkOutAt: `${TODAY_WIB}T02:30:00.000Z`, houseLocation: VALID_HOUSE_LOC }),
    // F06: Submitted PENDING report, APPROVED - Pending, Closed (inst_b)
    makeWo({ id: 'F06', woNumber: 'WO-F06', installerId: 'inst_b', installerName: 'Teknisi B', statusWOInstaller: 'Pending Technical', reportStatusLabel: 'PENDING', approvalStatus: 'APPROVED', statusWOAgent: 'Pending', ticketResult: 'Closed', checkInAt: `${TODAY_WIB}T02:00:00.000Z`, checkOutAt: `${TODAY_WIB}T02:45:00.000Z` }),
    // F07: Submitted RESCHEDULE report, APPROVED - Reschedule, Closed (inst_b)
    makeWo({ id: 'F07', woNumber: 'WO-F07', installerId: 'inst_b', installerName: 'Teknisi B', statusWOInstaller: 'Pending Technical', reportStatusLabel: 'RESCHEDULE', approvalStatus: 'APPROVED', statusWOAgent: 'Reschedule', ticketResult: 'Closed' }),
    // F08: Submitted CANCEL report, APPROVED - Cancel, Closed (inst_b)
    makeWo({ id: 'F08', woNumber: 'WO-F08', installerId: 'inst_b', installerName: 'Teknisi B', statusWOInstaller: 'Failed / Cancelled', reportStatusLabel: 'CANCEL', approvalStatus: 'APPROVED', statusWOAgent: 'Cancel', ticketResult: 'Closed' }),
    // F09: Submitted COMPLETE report, REVISION / REJECTED, still checked in with valid house photo (inst_a)
    makeWo({ id: 'F09', woNumber: 'WO-F09', installerId: 'inst_a', installerName: 'Teknisi A', statusWOInstaller: 'In Progress', reportStatusLabel: 'COMPLETE', approvalStatus: 'REVISI', rejectedAt: `${TODAY_WIB}T04:00:00.000Z`, checkInAt: `${TODAY_WIB}T01:00:00.000Z`, houseLocation: VALID_HOUSE_LOC }),
    // F10: Submitted COMPLETE report, APPROVED - Done, Closed, valid house check-in in SIMILAR-NAME OTHER CONTRACTOR (PT Fiberindo Barat)
    makeWo({ id: 'F10', woNumber: 'WO-F10', contractorId: 'ctr_fib_barat', contractorName: 'PT Fiberindo Barat', contactorName: 'PT Fiberindo Barat', area: 'Bandung 01', installerId: 'inst_other', installerName: 'Teknisi Barat', statusWOInstaller: 'Completed', reportStatusLabel: 'COMPLETE', approvalStatus: 'APPROVED', statusWOAgent: 'Done', ticketResult: 'Closed', checkInAt: `${TODAY_WIB}T01:00:00.000Z`, checkOutAt: `${TODAY_WIB}T02:00:00.000Z`, houseLocation: VALID_HOUSE_LOC }),
    // F11: Assigned, open PENDING report (unapproved) in SIMILAR-NAME OTHER AREA (Bandung 010)
    makeWo({ id: 'F11', woNumber: 'WO-F11', contractorId: 'ctr_fib', contractorName: 'PT Fiberindo', contactorName: 'PT Fiberindo', area: 'Bandung 010', installerId: 'inst_b', installerName: 'Teknisi B', statusWOInstaller: 'Pending Technical', reportStatusLabel: 'PENDING', approvalStatus: 'NONE', checkInAt: `${TODAY_WIB}T03:00:00.000Z` }),
    // Traps that MUST NOT enter TODAY_WIB counts for Super Admin:
    // F12: Tomorrow WIB boundary (2026-12-11T17:00:00Z = 2026-12-12 00:00:00 WIB)
    makeWo({ id: 'F12_TOMORROW', woNumber: 'WO-F12', appointmentDate: `${TODAY_WIB}T17:00:00.000Z`, installerId: 'inst_a', installerName: 'Teknisi A' }),
    // F13: Yesterday unfinished active check-in (excluded for Super Admin/Dispatch/Leader, INCLUDED for Installer A)
    makeWo({ id: 'F13_MIDNIGHT', woNumber: 'WO-F13', appointmentDate: YESTERDAY_WIB, installerId: 'inst_a', installerName: 'Teknisi A', statusWOInstaller: 'In Progress', checkInAt: `${YESTERDAY_WIB}T16:45:00.000Z` }),
    // F14: Cross-ID duplicate of F02 with older timestamp -> MUST be merged away into F02
    makeWo({ id: 'F14_DUP_F02', woNumber: 'WO-F02', installerId: 'inst_a', installerName: 'Teknisi A', statusWOInstaller: 'Unassigned', updatedAt: `${TODAY_WIB}T00:01:00.000Z` }),
    // F15: Deleted, F16: Archived, F17: Empty ID & WO
    makeWo({ id: 'F15_DEL', woNumber: 'WO-F15', isDeleted: true }),
    makeWo({ id: 'F16_ARCH', woNumber: 'WO-F16', isArchived: true }),
    { id: '', woNumber: '', appointmentDate: TODAY_WIB } as any
  ];

  // Manually established expected drilldown IDs for Super Admin (and Dispatch) across ALL 26 WOKpiFilterKey
  const MANUAL_EXPECTED_SUPER_ADMIN: Record<WOKpiFilterKey, string[]> = {
    total_today: ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09', 'F10', 'F11'],
    unassigned: ['F01'],
    assigned: ['F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09', 'F10', 'F11'],
    not_checked_in: ['F01', 'F02'],
    checked_in_progress: ['F03', 'F04', 'F05', 'F09', 'F11'],
    report_pending: ['F06', 'F11'],
    report_complete: ['F05', 'F09', 'F10'],
    report_reschedule: ['F07'],
    report_cancel: ['F08'],
    butuh_approval: ['F05'],
    approved: ['F06', 'F07', 'F08', 'F10'],
    approved_done: ['F10'],
    approved_pending: ['F06'],
    approved_reschedule: ['F07'],
    approved_cancel: ['F08'],
    revision_rejected: ['F09'],
    revision_unassigned: ['F01', 'F09'],
    kendala_revisi: ['F09', 'F11'],
    closed: ['F06', 'F07', 'F08', 'F10'],
    unmapped_distribution: ['F01'],
    field_checkin: ['F03', 'F05', 'F09', 'F10'],
    field_complete: ['F05', 'F09', 'F10'],
    field_requested: ['F02'],
    field_reschedule: ['F07'],
    field_pending: ['F06', 'F11'],
    field_cancel: ['F08']
  };

  const all26Keys = Object.keys(MANUAL_EXPECTED_SUPER_ADMIN) as WOKpiFilterKey[];
  assert.equal(all26Keys.length, 26);

  for (const globalUser of [SUPER_ADMIN, DISPATCH_USER]) {
    const summary = computeClientKpiSummary(FIXTURE, globalUser, { dateWIB: TODAY_WIB });
    const actualCountMap: Record<WOKpiFilterKey, number> = {
      total_today: summary.counts.totalToday,
      unassigned: summary.counts.unassigned,
      assigned: summary.counts.assigned,
      not_checked_in: summary.counts.notCheckedIn,
      checked_in_progress: summary.counts.checkedInProgress,
      report_pending: summary.counts.reportPending,
      report_complete: summary.counts.reportComplete,
      report_reschedule: summary.counts.reportReschedule,
      report_cancel: summary.counts.reportCancel,
      butuh_approval: summary.counts.butuhApproval,
      approved: summary.counts.approved,
      approved_done: summary.counts.approvedDone,
      approved_pending: summary.counts.approvedPending,
      approved_reschedule: summary.counts.approvedReschedule,
      approved_cancel: summary.counts.approvedCancel,
      revision_rejected: summary.counts.revisionRejected,
      revision_unassigned: summary.counts.revisionUnassigned,
      kendala_revisi: summary.counts.kendalaRevisi,
      closed: summary.counts.closed,
      unmapped_distribution: summary.counts.unmappedDistribution,
      field_checkin: summary.fieldDispatchCounts.checkIn,
      field_complete: summary.fieldDispatchCounts.complete,
      field_requested: summary.fieldDispatchCounts.requested,
      field_reschedule: summary.fieldDispatchCounts.reschedule,
      field_pending: summary.fieldDispatchCounts.pending,
      field_cancel: summary.fieldDispatchCounts.cancel
    };

    for (const key of all26Keys) {
      const expectedIds = MANUAL_EXPECTED_SUPER_ADMIN[key];
      assert.equal(actualCountMap[key], expectedIds.length, `[${globalUser.role}] manual expected count mismatch for ${key}`);
      const scoped = scopeTicketsCanonical(FIXTURE, globalUser);
      const drillIds = filterServerTicketsForDrilldown(scoped, {
        dateWIB: TODAY_WIB,
        scopeRole: globalUser.role,
        filterKey: key
      }).map(t => t.id);
      assert.deepEqual(drillIds, expectedIds, `[${globalUser.role}] manual expected drilldown IDs mismatch for ${key}`);
    }

    // Manual percentage checks: approved=4/11 = 36.4%, approved_done=1/11 = 9.1%
    assert.equal(summary.counts.approvalRatePct, 36.4);
    assert.equal(summary.counts.completionRatePct, 9.1);
  }

  // Leader (PT Fiberindo / Bandung 01): excludes F10 (PT Fiberindo Barat) & F11 (Bandung 010) -> 9 WOs (F01..F09)
  const leaderSummary = computeClientKpiSummary(FIXTURE, LEADER_FIBERINDO_BDG, { dateWIB: TODAY_WIB });
  assert.equal(leaderSummary.counts.totalToday, 9);
  assert.equal(leaderSummary.counts.approved, 3); // F06, F07, F08
  assert.equal(leaderSummary.counts.approvedDone, 0); // 0/9 -> 0% (NOT null!)
  assert.equal(leaderSummary.counts.completionRatePct, 0);
  assert.equal(leaderSummary.counts.approvalRatePct, 33.3);

  // Installer A: F02, F03, F04, F05, F09 + midnight active F13_MIDNIGHT = 6 WOs
  const installerSummary = computeClientKpiSummary(FIXTURE, INSTALLER_A, { dateWIB: TODAY_WIB });
  assert.equal(installerSummary.counts.totalToday, 6);
  const instIds = filterServerTicketsForDrilldown(scopeTicketsCanonical(FIXTURE, INSTALLER_A), {
    dateWIB: TODAY_WIB,
    scopeRole: 'installer',
    filterKey: 'total_today'
  }).map(t => t.id);
  assert.deepEqual(instIds, ['F02', 'F03', 'F04', 'F05', 'F09', 'F13_MIDNIGHT']);

  // Section E semantics: field_checkin intentionally overlaps field_complete (F05, F09, F10)
  assert.equal(KPI_FIELD_METRIC_SEMANTICS.field_checkin.category, 'activity_non_exclusive');
  assert.equal(KPI_FIELD_METRIC_SEMANTICS.field_checkin.canSumIntoUniqueTotal, false);
  const reportStatusSets = [
    MANUAL_EXPECTED_SUPER_ADMIN.field_complete,
    MANUAL_EXPECTED_SUPER_ADMIN.field_pending,
    MANUAL_EXPECTED_SUPER_ADMIN.field_reschedule,
    MANUAL_EXPECTED_SUPER_ADMIN.field_cancel
  ];
  const flattened = reportStatusSets.flat();
  assert.equal(new Set(flattened).size, flattened.length, 'The 4 canonical report statuses must be mutually exclusive');

  // Unknown filter key fails closed
  assert.deepEqual(
    filterServerTicketsForDrilldown(FIXTURE, { dateWIB: TODAY_WIB, scopeRole: 'super_admin', filterKey: 'invalid_key' as any }),
    []
  );
});

test('18. [Metrics Representation] Strictly distinguishes 0%, null/zero-denominator (—/N/A), unavailable quota, and ERROR', () => {
  const emptyCounts = computeKpiCountsFromScopedCanonical([]);
  assert.equal(emptyCounts.approvalRatePct, null);
  assert.equal(emptyCounts.completionRatePct, null);

  const zeroApprovedCounts = computeKpiCountsFromScopedCanonical([
    makeWo({ id: 'z_1', woNumber: 'WO-Z-1', statusWOInstaller: 'Assigned' })
  ]);
  assert.equal(zeroApprovedCounts.approvalRatePct, 0);
  assert.equal(zeroApprovedCounts.completionRatePct, 0);

  assert.equal(formatKpiMetricPct(0), '0%');
  assert.equal(formatKpiMetricPct(62.5), '62.5%');
  assert.equal(formatKpiMetricPct(null), '—');
  assert.equal(formatKpiMetricPct(undefined), '—');
  assert.equal(formatKpiMetricPct(null, { naLabel: 'N/A' }), 'N/A');
  assert.equal(formatKpiMetricPct(null, { isUnavailable: true }), 'Belum tersedia');
  assert.equal(formatKpiMetricPct(0, { isError: true }), 'ERROR');
  assert.equal(formatKpiMetricPct(null, { isError: true }), 'ERROR');
});

test('19. [Freshness & Snapshot Scope Matching] Prevents cross-role/cross-user/cross-filter snapshot leakage and rejects incomplete summaries as LIVE', () => {
  const leaderSnapshot = {
    ...computeClientKpiSummary(COMPREHENSIVE_FIXTURE, LEADER_FIBERINDO_BDG, {
      dateWIB: TODAY_WIB,
      contractorFilter: 'PT Fiberindo',
      areaFilter: 'Bandung 01'
    }),
    scopeUserId: LEADER_FIBERINDO_BDG.id,
    scopeContractorId: LEADER_FIBERINDO_BDG.contractorId,
    scopeContractor: LEADER_FIBERINDO_BDG.contractor,
    scopeArea: LEADER_FIBERINDO_BDG.area,
    dataCompleteness: 'COMPLETE' as const
  };

  assert.equal(
    isKpiSummaryMatchedCanonical(leaderSnapshot, {
      dateWIB: TODAY_WIB,
      scopeRole: 'leader',
      scopeUserId: LEADER_FIBERINDO_BDG.id,
      scopeContractorId: 'ctr_fib',
      scopeContractor: 'PT Fiberindo',
      scopeArea: 'Bandung 01',
      contractorFilter: 'PT Fiberindo',
      areaFilter: 'Bandung 01'
    }),
    true
  );

  // Mismatches MUST return false
  assert.equal(isKpiSummaryMatchedCanonical(leaderSnapshot, { dateWIB: YESTERDAY_WIB, scopeRole: 'leader' }), false);
  assert.equal(isKpiSummaryMatchedCanonical(leaderSnapshot, { dateWIB: TODAY_WIB, scopeRole: 'dispatch' }), false);
  assert.equal(isKpiSummaryMatchedCanonical(leaderSnapshot, { dateWIB: TODAY_WIB, scopeRole: 'leader', scopeUserId: 'usr_other' }), false);
  assert.equal(isKpiSummaryMatchedCanonical(leaderSnapshot, { dateWIB: TODAY_WIB, scopeRole: 'leader', scopeArea: 'Bandung 010' }), false);
  assert.equal(isKpiSummaryMatchedCanonical(leaderSnapshot, { dateWIB: TODAY_WIB, scopeRole: 'leader', contractorFilter: 'PT Fiberindo Barat' }), false);
  assert.equal(isKpiSummaryMatchedCanonical(leaderSnapshot, { dateWIB: TODAY_WIB, scopeRole: 'leader', areaFilter: 'ALL' }), false);

  // Freshness transitions with mismatched/incomplete snapshots
  assert.equal(
    resolveKpiFreshnessStatus({ kpiSummary: leaderSnapshot, kpiError: 'HTTP 503', isMatchedFilter: false, hasLocalTickets: false }),
    'ERROR'
  );
  assert.equal(
    resolveKpiFreshnessStatus({ kpiSummary: leaderSnapshot, kpiError: 'HTTP 503', isMatchedFilter: false, hasLocalTickets: true }),
    'ESTIMASI'
  );
  assert.equal(
    resolveKpiFreshnessStatus({
      kpiSummary: { ...leaderSnapshot, dataCompleteness: 'INCOMPLETE' },
      kpiError: null,
      isMatchedFilter: true,
      hasLocalTickets: true
    }),
    'ERROR'
  );
});

test('20. [Drilldown Filter Preservation] Preserves WIB date, strict contractor, strict area, and installer filter without substring bleed', () => {
  const pool = [
    makeWo({ id: 'd1', woNumber: 'WO-D1', contractorId: 'ctr_1', contractorName: 'Fiberindo', contactorName: 'Fiberindo', area: 'Bandung 01', installerName: 'Budi' }),
    makeWo({ id: 'd2', woNumber: 'WO-D2', contractorId: 'ctr_2', contractorName: 'Fiberindo Barat', contactorName: 'Fiberindo Barat', area: 'Bandung 01', installerName: 'Budi' }),
    makeWo({ id: 'd3', woNumber: 'WO-D3', contractorId: 'ctr_1', contractorName: 'Fiberindo', contactorName: 'Fiberindo', area: 'Bandung 010', installerName: 'Budi' }),
    makeWo({ id: 'd4', woNumber: 'WO-D4', contractorId: 'ctr_1', contractorName: 'Fiberindo', contactorName: 'Fiberindo', area: 'Bandung 01', installerName: 'Budi Santoso' })
  ];
  const rows = filterTicketsForKpiDrilldown(pool, {
    dateWIB: TODAY_WIB,
    scopeRole: 'super_admin',
    contractorFilter: 'Fiberindo',
    areaFilter: 'Bandung 01',
    installerName: 'Budi',
    filterKey: 'total_today'
  });
  assert.deepEqual(rows.map(r => r.id), ['d1']);
  const rowsById = filterTicketsForKpiDrilldown(pool, {
    dateWIB: TODAY_WIB,
    scopeRole: 'super_admin',
    contractorFilter: 'ctr_1',
    areaFilter: 'Bandung 01',
    installerName: 'Budi',
    filterKey: 'total_today'
  });
  assert.deepEqual(rowsById.map(r => r.id), ['d1']);
});

