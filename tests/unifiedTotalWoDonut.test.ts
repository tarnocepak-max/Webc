import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { AnimationProvider } from '../src/context/AnimationContext.tsx';
import { MoraJawsSoundProvider } from '../src/context/SoundContext.tsx';
import { DEFAULT_UI_CONFIG, DEFAULT_NAVIGATION_DOC } from '../src/constants/defaultConfig.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';
import {
  computeKpiCountsFromScopedTickets,
  computeSharedOperationalMetrics,
  scopeTicketsForRoleClient
} from '../src/services/woLifecycleService.ts';
import {
  buildExclusiveDonutSegmentsFromCounts,
  buildExclusiveDonutSegmentsFromTickets,
  computeDonutCompletionPct,
  computeSvgDonutArcs,
  TotalWoDonutIndicator
} from '../src/components/dashboard/TotalWoDonutIndicator.tsx';
import { WoDistributionMixCard } from '../src/components/dashboard/WoDistributionMixCard.tsx';
import { OpsCommandHero } from '../src/components/dashboard/OpsCommandHero.tsx';
import type { Ticket, User, UserRole, WOKpiSummary } from '../src/types/index.ts';

register(
  `data:text/javascript,${encodeURIComponent(
    'export function load(url, context, nextLoad) { if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true }; return nextLoad(url, context); }'
  )}`
);

const TODAY_WIB = '2026-12-16';
const noop = () => {};
const asyncNoop = async () => {};

function ensureSsrWindowForLeaflet() {
  if (typeof (globalThis as any).document === 'undefined') {
    const noopEl = () => ({ style: {}, setAttribute: noop, appendChild: noop });
    (globalThis as any).document = {
      documentElement: { style: {}, classList: { contains: () => false } },
      createElement: noopEl,
      getElementsByTagName: () => []
    };
  }
  if (typeof (globalThis as any).window === 'undefined') {
    (globalThis as any).window = {
      navigator: (globalThis as any).navigator,
      document: (globalThis as any).document,
      screen: { deviceXDPI: 96, logicalXDPI: 96 },
      addEventListener: noop,
      removeEventListener: noop,
      setTimeout,
      clearTimeout
    };
  }
}

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeUser(role: UserRole, overrides: Partial<User> = {}): User {
  return {
    id: `usr_${role}_donut`,
    name: `User ${role}`,
    username: `user_${role}`,
    role,
    active: true,
    contractor: role === 'leader' || role === 'installer' ? 'PT Alpha' : undefined,
    contractorId: role === 'leader' || role === 'installer' ? 'ctr_alpha' : undefined,
    area: role === 'leader' || role === 'installer' ? 'Jakarta Selatan' : undefined,
    ...overrides
  };
}

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  const id = overrides.id || 'tkt_donut_1';
  return {
    id,
    woNumber: overrides.woNumber || `WO-${id.toUpperCase()}`,
    idCustomer: `CUST-${id}`,
    customerName: `Pelanggan ${id}`,
    customerPhone: '081234567890',
    address: 'Jl. Kemang Raya No. 1',
    streetName: 'Jl. Kemang Raya',
    area: 'Jakarta Selatan',
    clusterName: 'Cluster Kemang',
    oltCode: 'OLT-JKS-01',
    fatCode: 'FAT-JKS-01',
    contractorId: 'ctr_alpha',
    contractorName: 'PT Alpha',
    contactorName: 'PT Alpha',
    appointmentDate: TODAY_WIB,
    date: TODAY_WIB,
    slotTime: '09:00 - 11:00 WIB',
    installerName: 'Teknisi Alpha 1',
    installerId: 'usr_installer_donut',
    leaderName: 'Leader Alpha',
    statusWOAgent: 'OPEN',
    statusWOInstaller: 'Assigned',
    approvalStatus: 'NONE',
    dispatchApprovalStatus: 'NONE',
    statusWhatsApp: 'OPEN',
    isArchived: false,
    isDeleted: false,
    createdAt: `${TODAY_WIB}T01:00:00.000Z`,
    updatedAt: `${TODAY_WIB}T03:00:00.000Z`,
    ticketCategory: 'PSB',
    ...overrides
  } as unknown as Ticket;
}

function renderWithAppContext(
  element: React.ReactElement,
  options: {
    user: User;
    tickets: Ticket[];
    kpiSummary?: WOKpiSummary | null;
    kpiError?: string | null;
    isKpiLoading?: boolean;
    isDataLoading?: boolean;
    activeFilterKey?: string | null;
    kpiContractorFilter?: string;
    kpiAreaFilter?: string;
  }
): string {
  const scopedTickets = scopeTicketsForRoleClient(options.tickets, options.user);
  const perms = DEFAULT_ROLE_PERMISSIONS[options.user.role] ?? [];
  const permSet = new Set<string>(perms);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: options.user,
    users: [options.user],
    contractors: [
      { id: 'ctr_alpha', name: 'PT Alpha' },
      { id: 'ctr_beta', name: 'PT Beta' }
    ],
    contractorsList: ['PT Alpha', 'PT Beta'],
    areasList: ['Jakarta Selatan', 'Bandung 01'],
    coverageAreas: [
      { id: 'a1', name: 'Jakarta Selatan' },
      { id: 'a2', name: 'Bandung 01' }
    ],
    headerMappings: [],
    rootCauseCategories: [],
    tickets: options.tickets,
    scopedTickets,
    kpiSummary: options.kpiSummary === undefined ? null : options.kpiSummary,
    kpiError: options.kpiError ?? null,
    lastKpiUpdatedAt: `${TODAY_WIB}T05:00:00.000Z`,
    isKpiLoading: options.isKpiLoading ?? false,
    isDataLoading: options.isDataLoading ?? false,
    kpiContractorFilter: options.kpiContractorFilter ?? 'ALL',
    kpiAreaFilter: options.kpiAreaFilter ?? 'ALL',
    activeKpiDrilldown: options.activeFilterKey
      ? { filterKey: options.activeFilterKey, dateWIB: TODAY_WIB }
      : null,
    setKpiContractorFilter: noop,
    setKpiAreaFilter: noop,
    setActiveKpiDrilldown: noop,
    setActiveImportBatchFilter: noop,
    overdueSummary: {
      totalOverdue: 0,
      criticalCount: 0,
      highCount: 0,
      warningCount: 0,
      criticalOverdueGt7Days: 0,
      overdueTickets: []
    },
    todayWIB: TODAY_WIB,
    logout: noop,
    setIsSessionModalOpen: noop,
    setIsChangePasswordModalOpen: noop,
    hasPermission: (p: string) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, [options.user.role]: perms },
    totalLiveChatUnreadCount: 0,
    ticketMyRepublicCount: 0,
    databaseStatus: 'connected',
    globalSyncStatus: { state: 'connected', label: 'Live SSE', detailLabel: 'Realtime active' },
    lastSyncTime: `${TODAY_WIB}T05:00:00.000Z`,
    refreshDatabaseData: asyncNoop,
    refreshKpiSummary: asyncNoop,
    refreshTicketById: async () => null,
    sendTicketMessage: async () => ({ success: true }),
    updateTicketStatus: async () => ({ success: true }),
    updateTicket: () => ({ success: true }),
    getMessagesForTicket: () => [],
    toast: { success: noop, error: noop, info: noop, warning: noop }
  };

  const mockUiConfigValue: any = {
    isMobileView: false,
    config: DEFAULT_UI_CONFIG,
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings,
    lastCloudSyncTime: `${TODAY_WIB}T05:00:00.000Z`
  };

  return renderToStaticMarkup(
    React.createElement(
      ToastProvider,
      null,
      React.createElement(
        AnimationProvider,
        null,
        React.createElement(
          MoraJawsSoundProvider,
          null,
          React.createElement(
            OfflineSyncProvider,
            null,
            React.createElement(
              UIConfigContext.Provider,
              { value: mockUiConfigValue },
              React.createElement(AppContext.Provider, { value: mockAppValue }, element)
            )
          )
        )
      )
    )
  );
}

test('1. Reusable TotalWoDonutIndicator preserves Superadmin SVG donut geometry, semantic tokens, and states', () => {
  const tickets: Ticket[] = [
    // Approved Done (1)
    makeTicket({
      id: 't_done',
      checkInAt: `${TODAY_WIB}T02:00:00.000Z`,
      statusWOInstaller: 'Completed',
      statusWOAgent: 'Done',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED'
    }),
    // Checked-In AND Butuh Approval -> MUST count ONLY in approval, NOT checked-in progress (1)
    makeTicket({
      id: 't_approval',
      checkInAt: `${TODAY_WIB}T02:10:00.000Z`,
      statusWOInstaller: 'Completed',
      approvalStatus: 'BUTUH APPROVAL',
      dispatchApprovalStatus: 'BUTUH APPROVAL'
    }),
    // Checked-In in progress (1)
    makeTicket({
      id: 't_checkin',
      checkInAt: `${TODAY_WIB}T02:20:00.000Z`,
      statusWOInstaller: 'In Progress',
      approvalStatus: 'NONE'
    }),
    // Unassigned / Idle (1)
    makeTicket({
      id: 't_idle',
      installerName: '',
      installerId: '',
      statusWOInstaller: 'Unassigned',
      approvalStatus: 'NONE'
    })
  ];

  const html = renderToStaticMarkup(
    React.createElement(TotalWoDonutIndicator, {
      testId: 'test-donut',
      totalWo: 4,
      completedCount: 1,
      tickets,
      freshnessStatus: 'LIVE',
      onTotalClick: noop,
      isTotalSelected: true,
      showSegmentLegend: true
    })
  );

  // Full circular SVG donut matching Superadmin reference
  assert.ok(html.includes('viewBox="0 0 120 120"'));
  assert.ok(html.includes('r="46"'));
  assert.ok(html.includes('stroke-width="14"'));
  assert.ok(html.includes('-rotate-90'));
  assert.ok(html.includes('card-3d-lavender'));
  assert.ok(html.includes('w-28 h-28 min-[360px]:w-32 min-[360px]:h-32 sm:w-36 sm:h-36'));
  assert.ok(html.includes('motion-reduce:transition-none'));
  assert.ok(html.includes('role="img"'));
  assert.ok(html.includes('aria-label="WO Distribution Donut Chart"'));
  assert.ok(html.includes('data-target-value="4"'));
  assert.ok(html.includes('TOTAL WO'));
  assert.ok(html.includes('data-target-value="25"'));
  assert.ok(html.includes('% Done'));
  assert.ok(html.includes('aria-current="location"'));
  assert.ok(html.includes('data-selected="true"'));
  assert.ok(html.includes('Dipilih'));

  // Loading state
  const loadingHtml = renderToStaticMarkup(
    React.createElement(TotalWoDonutIndicator, {
      totalWo: 4,
      completedCount: 1,
      tickets,
      isLoading: true,
      onTotalClick: noop
    })
  );
  assert.ok(loadingHtml.includes('aria-busy="true"'));
  assert.equal(loadingHtml.includes('data-target-value="4"'), false);

  // Error state
  const errorHtml = renderToStaticMarkup(
    React.createElement(TotalWoDonutIndicator, {
      totalWo: 99,
      completedCount: 55,
      tickets,
      freshnessStatus: 'ERROR',
      onTotalClick: noop
    })
  );
  assert.ok(errorHtml.includes('Tidak tersedia'));
  assert.ok(errorHtml.includes('KPI Live Error'));
  assert.equal(errorHtml.includes('stroke-dasharray='), false);
  assert.equal(errorHtml.includes('data-target-value="99"'), false);

  // Empty state (Total WO = 0 -> empty donut + 0 + "—" for % Done, no fake 0% Done)
  const emptyHtml = renderToStaticMarkup(
    React.createElement(TotalWoDonutIndicator, {
      totalWo: 0,
      completedCount: 0,
      tickets: [],
      freshnessStatus: 'LIVE'
    })
  );
  assert.ok(emptyHtml.includes('data-target-value="0"'));
  assert.equal(emptyHtml.includes('stroke-dasharray='), false);
  assert.equal(computeDonutCompletionPct(0, 0, false), null);
  assert.equal(computeDonutCompletionPct(10, 5, true), null);
  assert.equal(computeDonutCompletionPct(8, 3, false), 37.5);
});

test('2. Donut segment integrity guarantees zero double counting and handles unmapped remainder', () => {
  // Ticket-level overlapping attributes: checkedIn + BUTUH APPROVAL, checkedIn + REVISION, checkedIn + PENDING, open
  const overlappingTickets: Ticket[] = [
    makeTicket({
      id: 'ov_1',
      checkInAt: `${TODAY_WIB}T01:00:00.000Z`,
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED',
      statusWOAgent: 'Done'
    }),
    makeTicket({
      id: 'ov_2',
      checkInAt: `${TODAY_WIB}T01:10:00.000Z`,
      approvalStatus: 'BUTUH APPROVAL',
      dispatchApprovalStatus: 'BUTUH APPROVAL',
      statusWOInstaller: 'Completed'
    }),
    makeTicket({
      id: 'ov_3',
      checkInAt: `${TODAY_WIB}T01:20:00.000Z`,
      approvalStatus: 'REVISI',
      dispatchApprovalStatus: 'REVISION'
    }),
    makeTicket({
      id: 'ov_4',
      checkInAt: `${TODAY_WIB}T01:30:00.000Z`,
      statusWOInstaller: 'Pending Technical',
      approvalStatus: 'NONE'
    }),
    makeTicket({
      id: 'ov_5',
      checkInAt: `${TODAY_WIB}T01:40:00.000Z`,
      statusWOInstaller: 'In Progress',
      approvalStatus: 'NONE'
    }),
    makeTicket({
      id: 'ov_6',
      statusWOInstaller: 'Assigned',
      approvalStatus: 'NONE'
    }),
    // Duplicate canonical ID must be deduplicated
    makeTicket({
      id: 'ov_6_dup',
      woNumber: 'WO-OV_6',
      statusWOInstaller: 'Assigned',
      approvalStatus: 'NONE'
    })
  ];

  const ticketSegments = buildExclusiveDonutSegmentsFromTickets(overlappingTickets);
  const ticketSegmentSum = ticketSegments.reduce((acc, s) => acc + s.count, 0);
  assert.equal(ticketSegmentSum, 6, 'Mutually exclusive ticket buckets must sum strictly to deduped Total WO (6)');
  const byKey = Object.fromEntries(ticketSegments.map(s => [s.key, s.count]));
  assert.equal(byKey.complete, 1);
  assert.equal(byKey.approval, 1);
  assert.equal(byKey.revision, 1);
  assert.equal(byKey.pending, 1);
  assert.equal(byKey.checkin, 1);
  assert.equal(byKey.idle, 1);

  // Aggregate counts with overlap: totalToday = 10, approvedDone = 2, butuhApproval = 3, checkedInProgress = 8 (overlaps!)
  const overlappingCounts: WOKpiSummary['counts'] = {
    totalToday: 10,
    unassigned: 1,
    assigned: 9,
    notCheckedIn: 1,
    checkedInProgress: 8,
    reportPending: 1,
    reportComplete: 6,
    reportReschedule: 0,
    reportCancel: 0,
    butuhApproval: 3,
    approved: 2,
    approvedDone: 2,
    approvedPending: 0,
    approvedReschedule: 0,
    approvedCancel: 0,
    approvalRatePct: 20,
    completionRatePct: 20,
    revisionRejected: 1,
    revisionUnassigned: 2,
    kendalaRevisi: 2,
    closed: 2,
    unmappedDistribution: 0
  };
  const countSegments = buildExclusiveDonutSegmentsFromCounts(overlappingCounts);
  const countSum = countSegments.reduce((acc, s) => acc + s.count, 0);
  assert.equal(countSum, 10, 'Count-derived exclusive segments must never exceed totalToday (no double counting)');
  const arcs = computeSvgDonutArcs(countSegments, 10);
  const pctSum = Math.round(arcs.reduce((acc, a) => acc + a.pct, 0) * 10) / 10;
  assert.equal(pctSum, 100, 'SVG arc percentages must sum to 100%');

  // Partial category counts must allocate remainder into idle ("Belum Check-in / Open")
  const partialCounts: WOKpiSummary['counts'] = {
    ...overlappingCounts,
    totalToday: 10,
    approvedDone: 3,
    butuhApproval: 0,
    revisionRejected: 0,
    reportPending: 0,
    checkedInProgress: 2
  };
  const partialSegments = buildExclusiveDonutSegmentsFromCounts(partialCounts);
  assert.equal(
    partialSegments.reduce((acc, s) => acc + s.count, 0),
    10,
    'Unallocated remainder must be represented as idle bucket totaling 10'
  );
  assert.equal(partialSegments.find(s => s.key === 'idle')?.count, 5);
});

test('3. Superadmin & Dispatch dashboards both render the unified Total WO donut with role-correct data', () => {
  const globalTickets: Ticket[] = [
    makeTicket({
      id: 'g1',
      contractorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED',
      statusWOAgent: 'Done',
      statusWOInstaller: 'Completed'
    }),
    makeTicket({
      id: 'g2',
      contractorName: 'PT Beta',
      area: 'Bandung 01',
      checkInAt: `${TODAY_WIB}T02:00:00.000Z`,
      approvalStatus: 'NONE',
      statusWOInstaller: 'In Progress'
    }),
    makeTicket({
      id: 'g3',
      contractorName: 'PT Beta',
      area: 'Bandung 01',
      approvalStatus: 'BUTUH APPROVAL',
      dispatchApprovalStatus: 'BUTUH APPROVAL',
      statusWOInstaller: 'Completed'
    }),
    makeTicket({
      id: 'g4',
      contractorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      approvalStatus: 'NONE',
      statusWOInstaller: 'Assigned'
    })
  ];

  // Superadmin
  const superHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'overview',
      onChangeView: noop,
      onNavigate: noop
    }),
    { user: makeUser('super_admin'), tickets: globalTickets }
  );
  assert.ok(superHtml.includes('data-testid="wo-distribution-mix"'));
  assert.ok(superHtml.includes('aria-label="WO Distribution Donut Chart"'));
  assert.ok(superHtml.includes('data-target-value="4"'));
  assert.ok(superHtml.includes('data-target-value="25"')); // 1/4 = 25% Done

  // Dispatch (same unified donut, preserves Dispatch workspace and zero Import Data WO)
  const dispatchHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'overview',
      onChangeView: noop,
      onNavigate: noop
    }),
    { user: makeUser('dispatch'), tickets: globalTickets }
  );
  assert.ok(dispatchHtml.includes('data-testid="wo-distribution-mix"'));
  assert.ok(dispatchHtml.includes('aria-label="WO Distribution Donut Chart"'));
  assert.ok(dispatchHtml.includes('data-target-value="4"'));
  assert.ok(dispatchHtml.includes('TOTAL WO'));
  assert.ok(dispatchHtml.includes('% Done'));
  assert.equal(dispatchHtml.includes('Import Data WO'), false);

  // Filtered Dispatch sees ONLY tickets matching active Dispatch contractor/area filters
  const scopedDispatchUser = makeUser('dispatch');
  const scopedDispatchHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'overview',
      onChangeView: noop,
      onNavigate: noop
    }),
    {
      user: scopedDispatchUser,
      tickets: globalTickets,
      kpiContractorFilter: 'PT Alpha',
      kpiAreaFilter: 'Jakarta Selatan'
    }
  );
  assert.ok(scopedDispatchHtml.includes('data-target-value="2"')); // Only g1 + g4 in PT Alpha / Jakarta Selatan
  assert.ok(scopedDispatchHtml.includes('data-target-value="50"')); // 1/2 = 50% Done
});

test('4. Leader dashboard integrates TotalWoDonutIndicator with strict contractor+area scope and drilldown', async () => {
  ensureSsrWindowForLeaflet();
  const { StitchLeaderCommandHub } = await import('../src/components/portals/StitchLeaderCommandHub.tsx');
  const leaderSrc = readSrc('src/components/portals/StitchLeaderCommandHub.tsx');
  assert.ok(leaderSrc.includes("import { TotalWoDonutIndicator } from '../dashboard/TotalWoDonutIndicator'"));
  assert.ok(leaderSrc.includes('testId="leader-total-wo-donut"'));
  assert.ok(leaderSrc.includes('totalWo={metrics.total}'));
  assert.ok(leaderSrc.includes('completedCount={metrics.complete}'));
  assert.ok(leaderSrc.includes("onTotalClick={() => navigateWithDrilldown('total_today', 'all')}"));
  assert.ok(leaderSrc.includes("isTotalSelected={activeFilterKey === 'total_today'}"));

  // Verify strict Leader scope filtering excludes other contractor and other area tickets
  const leaderUser = makeUser('leader', {
    contractor: 'PT Alpha',
    contractorId: 'ctr_alpha',
    area: 'Jakarta Selatan'
  });
  const mixedTickets: Ticket[] = [
    makeTicket({
      id: 'l_ok_1',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED',
      statusWOAgent: 'Done'
    }),
    makeTicket({
      id: 'l_ok_2',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      checkInAt: `${TODAY_WIB}T02:00:00.000Z`,
      statusWOInstaller: 'In Progress'
    }),
    makeTicket({
      id: 'l_other_area',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      area: 'Bandung 01',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED',
      statusWOAgent: 'Done'
    }),
    makeTicket({
      id: 'l_other_contractor',
      contractorId: 'ctr_beta',
      contractorName: 'PT Beta',
      area: 'Jakarta Selatan',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED',
      statusWOAgent: 'Done'
    })
  ];

  const scopedForLeader = scopeTicketsForRoleClient(mixedTickets, leaderUser);
  assert.equal(scopedForLeader.length, 2, 'Leader scope must exclude other contractor & other area WOs');
  const shared = computeSharedOperationalMetrics(scopedForLeader);
  assert.equal(shared.counts.totalToday, 2);
  assert.equal(shared.counts.approvedDone, 1);

  const leaderHubHtml = renderWithAppContext(
    React.createElement(StitchLeaderCommandHub, {
      onNavigate: noop
    }),
    { user: leaderUser, tickets: mixedTickets, activeFilterKey: 'total_today' }
  );
  assert.ok(leaderHubHtml.includes('data-testid="leader-total-wo-donut"'));
  assert.ok(leaderHubHtml.includes('aria-label="WO Distribution Donut Chart"'));
  assert.ok(leaderHubHtml.includes('data-target-value="2"'));
  assert.ok(leaderHubHtml.includes('data-target-value="50"')); // 1/2 = 50% Done
  assert.equal(leaderHubHtml.includes('data-target-value="4"'), false);
});

test('5. Installer dashboard renders TotalWoDonutIndicator strictly for installer WOs and Superadmin approvedDone completion %', async () => {
  ensureSsrWindowForLeaflet();
  const { InstallerDashboardView } = await import('../src/components/portals/InstallerDashboardView.tsx');
  const installerUser = makeUser('installer', {
    id: 'usr_inst_1',
    name: 'Teknisi Alpha 1',
    contractor: 'PT Alpha',
    area: 'Jakarta Selatan'
  });

  // 3 tickets assigned to Teknisi Alpha 1:
  // - 1 APPROVED Done
  // - 1 Report Complete waiting Dispatch Approval (BUTUH APPROVAL) -> MUST NOT inflate % Done!
  // - 1 Assigned (not started)
  // Plus 2 tickets belonging to another installer / unassigned -> MUST be excluded!
  const mixedTickets: Ticket[] = [
    makeTicket({
      id: 'i_done',
      installerId: 'usr_inst_1',
      installerName: 'Teknisi Alpha 1',
      checkInAt: `${TODAY_WIB}T01:00:00.000Z`,
      statusWOInstaller: 'Completed',
      statusWOAgent: 'Done',
      reportStatusLabel: 'COMPLETE',
      technicalReport: { mainCategory: 'COMPLETE', submittedAt: `${TODAY_WIB}T01:20:00.000Z` } as any,
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED'
    }),
    makeTicket({
      id: 'i_report_complete_unapproved',
      installerId: 'usr_inst_1',
      installerName: 'Teknisi Alpha 1',
      checkInAt: `${TODAY_WIB}T01:30:00.000Z`,
      statusWOInstaller: 'Completed',
      reportStatusLabel: 'COMPLETE',
      technicalReport: { mainCategory: 'COMPLETE', submittedAt: `${TODAY_WIB}T01:40:00.000Z` } as any,
      approvalStatus: 'BUTUH APPROVAL',
      dispatchApprovalStatus: 'BUTUH APPROVAL'
    }),
    makeTicket({
      id: 'i_assigned',
      installerId: 'usr_inst_1',
      installerName: 'Teknisi Alpha 1',
      statusWOInstaller: 'Assigned',
      approvalStatus: 'NONE'
    }),
    makeTicket({
      id: 'other_inst',
      installerId: 'usr_inst_2',
      installerName: 'Teknisi Lain',
      statusWOInstaller: 'Completed',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'APPROVED'
    }),
    makeTicket({
      id: 'unassigned_wo',
      installerId: '',
      installerName: '',
      statusWOInstaller: 'Unassigned',
      approvalStatus: 'NONE'
    })
  ];

  const scopedInstallerTickets = scopeTicketsForRoleClient(mixedTickets, installerUser);
  assert.equal(scopedInstallerTickets.length, 3, 'Installer scope must exclude other installers and unassigned WOs');
  const instCounts = computeKpiCountsFromScopedTickets(scopedInstallerTickets);
  assert.equal(instCounts.totalToday, 3);
  assert.equal(instCounts.approvedDone, 1);
  assert.equal(instCounts.reportComplete, 2); // Must NOT use 2/3 = 66.7%; must use 1/3 = 33.3%!

  const html = renderWithAppContext(
    React.createElement(InstallerDashboardView, {
      onNavigateTab: noop,
      onSelectTicket: noop,
      onOpenWhatsApp: noop
    }),
    { user: installerUser, tickets: mixedTickets, activeFilterKey: 'total_today' }
  );

  assert.ok(html.includes('data-testid="installer-total-wo-donut"'));
  assert.ok(html.includes('aria-label="WO Distribution Donut Chart"'));
  assert.ok(html.includes('data-target-value="3"'));
  assert.ok(html.includes('data-target-value="33.3"')); // 1 approvedDone / 3 totalToday = 33.3%
  assert.equal(html.includes('data-target-value="66.7"'), false, 'Installer donut must NEVER use Report Complete as % Done');
  assert.equal(html.includes('data-target-value="5"'), false, 'Installer donut must NEVER use global Total WO (5)');
  assert.ok(html.includes('aria-current="location"'));

  const installerSrc = readSrc('src/components/portals/InstallerDashboardView.tsx');
  assert.ok(installerSrc.includes("handleFieldKpiDrillDown('total_today')"));
  assert.equal(installerSrc.includes('Progress Pekerjaan Hari Ini'), false);
});

test('6. Responsive, Accessibility, Light/Dark theme, and Visual Token guardrails across all role components', () => {
  const files = [
    'src/components/dashboard/TotalWoDonutIndicator.tsx',
    'src/components/dashboard/WoDistributionMixCard.tsx',
    'src/components/dashboard/OpsCommandHero.tsx',
    'src/components/portals/StitchLeaderCommandHub.tsx',
    'src/components/portals/InstallerDashboardView.tsx'
  ];

  for (const rel of files) {
    const content = readSrc(rel);
    assert.equal(
      /#2E7D8B|sky-500|cyan-|teal-/i.test(content),
      false,
      `${rel} must adhere to MoraJaws semantic Purple/Lilac tokens (no cyan/teal)`
    );
  }

  const donutSrc = readSrc('src/components/dashboard/TotalWoDonutIndicator.tsx');
  const animatedCountSrc = readSrc('src/components/common/AnimatedCount.tsx');
  const cssSrc = readSrc('src/index.css');

  assert.ok(donutSrc.includes('motion-reduce:transition-none'));
  assert.ok(animatedCountSrc.includes('prefers-reduced-motion'));
  assert.ok(donutSrc.includes('var(--mj-surface-card)'));
  assert.ok(donutSrc.includes('var(--mj-text-primary)'));
  assert.ok(cssSrc.includes('.card-3d-lavender'));
  assert.ok(cssSrc.includes('html.dark'));
});
