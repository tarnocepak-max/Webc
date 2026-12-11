import test from 'node:test';
import assert from 'node:assert/strict';

import type { Ticket, User, WOKpiFilterKey } from '../src/types/index.ts';
import {
  getJakartaDateStringCanonical,
  normalizeStrictAppointmentDateCanonical,
  dedupeTicketsByCanonicalIdCanonical,
  scopeTicketsCanonical,
  hasValidLeaderScopeCanonical,
  hasValidHousePhotoCheckInCanonical,
  isFieldRequestedWoCanonical,
  isInstallerActiveCheckedInUnfinishedCanonical,
  isTicketVisibleToInstallerTodayCanonical,
  getCanonicalWoPrimaryStage,
  computeSharedOperationalMetricsCanonical,
  resolveKpiFreshnessStatus,
  formatWibTimestampShort
} from '../shared/woKpiEngine.ts';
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
