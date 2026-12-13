import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
import { DEFAULT_ROLE_PERMISSIONS, type Permission } from '../src/services/authService.ts';
import {
  computeClientKpiSummary,
  isKpiSummaryMatchedCanonical,
  resolveKpiFreshnessStatus,
  scopeTicketsForRoleClient
} from '../src/services/woLifecycleService.ts';
import { resolveSidebarMenuWorkspace } from '../src/utils/menuAccessRules.ts';
import { evaluateRouteAccess } from '../src/utils/routeAccessGuard.tsx';
import { Sidebar } from '../src/components/layout/Sidebar.tsx';
import { WoDistributionMixCard } from '../src/components/dashboard/WoDistributionMixCard.tsx';
import { DashboardKpiSummaryCards } from '../src/components/dashboard/DashboardKpiSummaryCards.tsx';
import { OpsCommandHero } from '../src/components/dashboard/OpsCommandHero.tsx';
import { DispatchVerificationDesk } from '../src/components/dashboard/DispatchVerificationDesk.tsx';
import { StitchOpsCommandCenter } from '../src/components/dashboard/StitchOpsCommandCenter.tsx';
import { StitchDispatchWorkspace } from '../src/components/dashboard/StitchDispatchWorkspace.tsx';
import type { KpiFreshnessStatus, Ticket, User, UserRole, WOKpiSummary } from '../src/types/index.ts';

const TODAY_WIB = '2026-12-13';
const noop = () => {};
const asyncNoop = async () => {};

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function getAllMenuIds(workspace: ReturnType<typeof resolveSidebarMenuWorkspace>): string[] {
  return [
    ...workspace.mainMenus.map(m => m.id),
    ...workspace.workspaceCategories.flatMap(c => c.submenus.map(s => s.id)),
    ...workspace.standaloneWorkspaceItems.map(s => s.item.id)
  ];
}

function makeUser(role: UserRole, overrides: Partial<User> = {}): User {
  return {
    id: `usr_${role}_t11`,
    name: `Mock ${role}`,
    username: `mock_${role}`,
    role,
    active: true,
    contractor: role === 'leader' || role === 'installer' ? 'PT Alpha' : undefined,
    contractorId: role === 'leader' || role === 'installer' ? 'ctr_alpha' : undefined,
    area: role === 'leader' || role === 'installer' ? 'Jakarta Selatan' : undefined,
    ...overrides
  };
}

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  const id = overrides.id || 'tkt_1';
  const woNumber = overrides.woNumber || `WO-${id.toUpperCase()}`;
  return {
    id,
    woNumber,
    idCustomer: `CUST-${id}`,
    customerName: `Pelanggan ${id}`,
    customerPhone: '08123456789',
    address: 'Jl. Telekomunikasi No. 1',
    streetName: 'Jl. Telekomunikasi',
    area: 'Jakarta Selatan',
    clusterName: 'Cluster JKS',
    oltCode: 'OLT-JKS-01',
    fatCode: 'FAT-JKS-01',
    contractorId: 'ctr_alpha',
    contractorName: 'PT Alpha',
    contactorName: 'PT Alpha',
    appointmentDate: TODAY_WIB,
    date: TODAY_WIB,
    slotTime: '09:00 - 11:00 WIB',
    installerName: 'Teknisi Satu',
    installerId: 'usr_installer_t11',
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
    ticketCategory: 'IKR',
    ...overrides
  } as unknown as Ticket;
}

function makeTrapSummary(overrides: Omit<Partial<WOKpiSummary>, 'counts'> & { counts?: Partial<WOKpiSummary['counts']> } = {}): WOKpiSummary {
  const baseCounts: WOKpiSummary['counts'] = {
    totalToday: 10000,
    unassigned: 27465,
    assigned: 19482,
    notCheckedIn: 14731,
    checkedInProgress: 21849,
    reportPending: 3173,
    reportComplete: 41892,
    reportReschedule: 1219,
    reportCancel: 891,
    butuhApproval: 38291,
    approved: 8340,
    approvedDone: 6190,
    approvedPending: 4541,
    approvedReschedule: 2321,
    approvedCancel: 1419,
    revisionRejected: 49173,
    revisionUnassigned: 76638,
    kendalaRevisi: 53237,
    closed: 6190,
    unmappedDistribution: 4321,
    approvalRatePct: 83.4,
    completionRatePct: 61.9,
    ...overrides.counts
  };
  return {
    dateWIB: TODAY_WIB,
    scopeRole: 'super_admin',
    scopeUserId: 'usr_super_admin_t11',
    contractorFilter: 'ALL',
    areaFilter: 'ALL',
    dataCompleteness: 'COMPLETE',
    generatedAt: `${TODAY_WIB}T05:00:00.000Z`,
    fieldDispatchCounts: {
      checkIn: 21849,
      complete: 41892,
      requested: 14731,
      reschedule: 1219,
      pending: 3173,
      cancel: 891
    },
    byVendor: [
      {
        contractorName: 'PT Sentinel Trap',
        total: 10000,
        unassigned: 27465,
        assigned: 19482,
        notCheckedIn: 14731,
        checkedInProgress: 21849,
        reportPending: 3173,
        reportComplete: 41892,
        reportReschedule: 1219,
        reportCancel: 891,
        butuhApproval: 38291,
        approved: 8340,
        revisionRejected: 49173,
        closed: 6190,
        unmapped: 4321
      }
    ],
    byArea: [
      {
        area: 'Area Trap Sentinel',
        total: 10000,
        unassigned: 27465,
        checkedInProgress: 21849,
        butuhApproval: 38291,
        approved: 8340,
        closed: 6190
      }
    ],
    byLeader: [
      {
        leaderName: 'Leader Trap Sentinel',
        contractorName: 'PT Sentinel Trap',
        total: 10000,
        unassigned: 27465,
        assigned: 19482,
        checkedInProgress: 21849,
        butuhApproval: 38291,
        closed: 6190
      }
    ],
    byInstaller: [
      {
        installerName: 'Installer Trap Sentinel',
        contractorName: 'PT Sentinel Trap',
        area: 'Area Trap Sentinel',
        total: 10000,
        checkedInProgress: 21849,
        butuhApproval: 38291,
        approved: 8340,
        revisionRejected: 49173,
        closed: 6190
      }
    ],
    ...overrides,
    counts: baseCounts
  };
}

function renderWithAppContext(
  element: React.ReactElement,
  options: {
    user?: User;
    perms?: Permission[];
    hasPermissionFn?: (p: Permission) => boolean;
    tickets?: Ticket[];
    kpiSummary?: WOKpiSummary | null;
    kpiError?: string | null;
    lastKpiUpdatedAt?: string | null;
    isKpiLoading?: boolean;
    isDataLoading?: boolean;
    kpiContractorFilter?: string;
    kpiAreaFilter?: string;
    overdueSummary?: {
      totalOverdue: number;
      criticalCount: number;
      highCount: number;
      warningCount: number;
      criticalOverdueGt7Days: number;
      overdueTickets: Ticket[];
    };
  } = {}
): string {
  const user = options.user || makeUser('super_admin');
  const tickets = options.tickets || [];
  const scopedTickets = scopeTicketsForRoleClient(tickets, user);
  const perms = options.perms ?? DEFAULT_ROLE_PERMISSIONS[user.role] ?? [];
  const permSet = new Set<string>(perms);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [
      { id: 'ctr_alpha', name: 'PT Alpha' },
      { id: 'ctr_beta', name: 'PT Beta' },
      { id: 'ctr_alpha_prima', name: 'PT Alpha Prima' }
    ],
    contractorsList: ['PT Alpha', 'PT Alpha Prima', 'PT Beta'],
    areasList: ['Bandung 01', 'Jakarta Selatan', 'Jakarta Selatan 2'],
    coverageAreas: [
      { id: 'a1', name: 'Jakarta Selatan' },
      { id: 'a2', name: 'Jakarta Selatan 2' },
      { id: 'a3', name: 'Bandung 01' }
    ],
    headerMappings: [],
    rootCauseCategories: [],
    tickets,
    scopedTickets,
    kpiSummary: options.kpiSummary === undefined ? null : options.kpiSummary,
    kpiError: options.kpiError ?? null,
    lastKpiUpdatedAt: options.lastKpiUpdatedAt ?? `${TODAY_WIB}T05:00:00.000Z`,
    isKpiLoading: options.isKpiLoading ?? false,
    isDataLoading: options.isDataLoading ?? false,
    kpiContractorFilter: options.kpiContractorFilter ?? 'ALL',
    kpiAreaFilter: options.kpiAreaFilter ?? 'ALL',
    setKpiContractorFilter: noop,
    setKpiAreaFilter: noop,
    setActiveKpiDrilldown: noop,
    setActiveImportBatchFilter: noop,
    overdueSummary: options.overdueSummary ?? {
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
    hasPermission: options.hasPermissionFn ?? ((p: Permission) => permSet.has(p)),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, [user.role]: perms },
    totalLiveChatUnreadCount: 0,
    ticketMyRepublicCount: 0,
    databaseStatus: 'connected',
    globalSyncStatus: { state: 'connected', label: 'Live SSE', detailLabel: 'Realtime active' },
    lastSyncTime: `${TODAY_WIB}T05:00:00.000Z`,
    refreshDatabaseData: asyncNoop,
    refreshKpiSummary: asyncNoop,
    refreshTicketById: async () => null,
    verifyTechnicalReport: async () => ({ success: true }),
    bulkVerifyTechnicalReports: async () => ({ success: true, succeededIds: [], failed: [] }),
    approveProgressReport: async () => ({ success: true }),
    bulkApproveProgressReports: async () => ({ success: true, succeededIds: [], failed: [] }),
    rejectProgressReport: async () => ({ success: true }),
    updateTicket: () => ({ success: true }),
    getMessagesForTicket: () => [],
    googleSheetsConfig: { spreadsheetId: '', sheetName: '', lastSyncStatus: '' },
    updateGoogleSheetsConfig: asyncNoop,
    notifications: [],
    unreadAlertsCount: 0,
    auditLogs: [],
    loginLogs: [],
    staffAttendanceRecords: [],
    waTemplates: [],
    workflows: [],
    toast: {
      success: noop,
      error: noop,
      info: noop,
      warning: noop
    }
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

test('4A.1 [useMemo Dependency Audit] DashboardKpiSummaryCards buildCardFromDef includes isKpiHardError and zero ESLint suppressions', () => {
  const src = readSrc('src/components/dashboard/DashboardKpiSummaryCards.tsx');

  // Must not suppress react-hooks/exhaustive-deps anywhere
  assert.equal(src.includes('eslint-disable'), false);
  assert.equal(src.includes('exhaustive-deps'), false);

  // Extract buildCardFromDef useMemo block and verify its dependency array includes isKpiHardError
  const match = src.match(/const buildCardFromDef = useMemo\(\(\) => \{[\s\S]*?\}, \[([^\]]+)\]\);/);
  assert.ok(match, 'buildCardFromDef useMemo block must exist');
  const deps = match[1].split(',').map(s => s.trim());
  assert.ok(deps.includes('isKpiHardError'), 'buildCardFromDef dependency array must include isKpiHardError');
  assert.ok(deps.includes('approvalRateDisplay'), 'buildCardFromDef dependency array must include approvalRateDisplay');
  assert.ok(deps.includes('completionRateDisplay'), 'buildCardFromDef dependency array must include completionRateDisplay');
  assert.ok(deps.includes('isInstaller'), 'buildCardFromDef dependency array must include isInstaller');
  assert.ok(deps.includes('todayWIB'), 'buildCardFromDef dependency array must include todayWIB');
  assert.ok(deps.includes('valueMap'), 'buildCardFromDef dependency array must include valueMap');

  // Ensure unused unscoped tickets destructuring was removed
  assert.equal(/\btickets,\n/.test(src.slice(0, 3500)), false);
});

test('4A.2 [KPI Freshness Transitions] LIVE -> STALE -> LIVE, LIVE -> ERROR -> LIVE, and ESTIMASI never labeled LIVE', () => {
  const user = makeUser('super_admin');
  const liveSummary = makeTrapSummary({ dataCompleteness: 'COMPLETE' });

  // 1. LIVE
  const s1: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: liveSummary,
    kpiError: null,
    isMatchedFilter: true,
    hasLocalTickets: true
  });
  assert.equal(s1, 'LIVE');

  // 2. LIVE -> STALE (refresh error while previous matched COMPLETE summary exists)
  const s2: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: liveSummary,
    kpiError: 'Network timeout',
    isMatchedFilter: true,
    hasLocalTickets: true
  });
  assert.equal(s2, 'STALE');

  // 3. STALE -> LIVE (after refresh succeeds)
  const s3: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: liveSummary,
    kpiError: null,
    isMatchedFilter: true,
    hasLocalTickets: true
  });
  assert.equal(s3, 'LIVE');

  // 4. LIVE -> ERROR (incomplete summary or failed fetch without local fallback)
  const s4Incomplete: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: { ...liveSummary, dataCompleteness: 'INCOMPLETE' },
    kpiError: null,
    isMatchedFilter: true,
    hasLocalTickets: true
  });
  assert.equal(s4Incomplete, 'ERROR');

  const s4HardError: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: null,
    kpiError: 'HTTP 503',
    isMatchedFilter: false,
    hasLocalTickets: false
  });
  assert.equal(s4HardError, 'ERROR');

  // 5. ERROR -> LIVE (after retry succeeds)
  const s5Recovered: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: liveSummary,
    kpiError: null,
    isMatchedFilter: true,
    hasLocalTickets: true
  });
  assert.equal(s5Recovered, 'LIVE');

  // 6. ESTIMASI (local tickets exist while backend KPI is unavailable or mismatched) -> NEVER labeled LIVE
  const s6Estimasi: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: null,
    kpiError: null,
    isMatchedFilter: false,
    hasLocalTickets: true
  });
  assert.equal(s6Estimasi, 'ESTIMASI');
  assert.notEqual(s6Estimasi, 'LIVE');

  const s6EstimasiMismatchWithError: KpiFreshnessStatus = resolveKpiFreshnessStatus({
    kpiSummary: liveSummary,
    kpiError: 'HTTP 503',
    isMatchedFilter: false,
    hasLocalTickets: true
  });
  assert.equal(s6EstimasiMismatchWithError, 'ESTIMASI');
  assert.notEqual(s6EstimasiMismatchWithError, 'LIVE');

  // Verify OpsCommandHero renders ESTIMASI badge & banner (never kpi-freshness-badge-live)
  const estimasiHeroHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'overview',
      onChangeView: noop,
      onNavigate: noop
    }),
    {
      user,
      tickets: [makeTicket({ id: 'e1' })],
      kpiSummary: null,
      kpiError: null
    }
  );
  assert.ok(estimasiHeroHtml.includes('data-testid="kpi-freshness-badge-estimasi"'));
  assert.ok(estimasiHeroHtml.includes('data-testid="kpi-reliability-banner-estimasi"'));
  assert.equal(estimasiHeroHtml.includes('data-testid="kpi-freshness-badge-live"'), false);

  // Verify LIVE -> ERROR -> LIVE transition in DashboardKpiSummaryCards updates labels & masks invalid numbers
  const pendingTicket = makeTicket({
    id: 'op_1',
    woNumber: 'WO-OP-LIVE-CHECK',
    approvalStatus: 'BUTUH APPROVAL',
    dispatchApprovalStatus: 'NONE',
    reportStatusLabel: 'COMPLETE'
  });

  const htmlLive1 = renderWithAppContext(
    React.createElement(DashboardKpiSummaryCards, {
      sectionMode: 'unified_compact',
      hideErrorBanner: true,
      onDrillDown: noop
    }),
    {
      user,
      tickets: [pendingTicket],
      kpiSummary: liveSummary,
      kpiError: null
    }
  );
  assert.ok(htmlLive1.includes('data-target-value="10000"'));
  assert.ok(htmlLive1.includes('data-target-value="38291"'));
  assert.ok(htmlLive1.includes('data-target-value="83.4"'));
  assert.ok(htmlLive1.includes('data-target-value="61.9"'));

  // Transition to ERROR (incomplete backend summary)
  const htmlError = renderWithAppContext(
    React.createElement(DashboardKpiSummaryCards, {
      sectionMode: 'unified_compact',
      hideErrorBanner: true,
      onDrillDown: noop
    }),
    {
      user,
      tickets: [pendingTicket],
      kpiSummary: makeTrapSummary({ dataCompleteness: 'INCOMPLETE' }),
      kpiError: 'Data KPI tidak lengkap'
    }
  );
  for (const trap of ['10000', '38291', '27465', '49173', '6190', '83.4', '61.9', 'PT Sentinel Trap', 'Area Trap Sentinel']) {
    assert.equal(htmlError.includes(trap), false, `ERROR state must mask trap value ${trap}`);
  }
  assert.ok(htmlError.includes('Approval: Tidak tersedia'));
  assert.ok(htmlError.includes('Tidak tersedia'));
  assert.equal(htmlError.includes('Antrean Bersih'), false);
  assert.equal(htmlError.includes('Terdisposisi'), false);

  // Transition back ERROR -> LIVE after retry
  const htmlLive2 = renderWithAppContext(
    React.createElement(DashboardKpiSummaryCards, {
      sectionMode: 'unified_compact',
      hideErrorBanner: true,
      onDrillDown: noop
    }),
    {
      user,
      tickets: [pendingTicket],
      kpiSummary: liveSummary,
      kpiError: null
    }
  );
  assert.ok(htmlLive2.includes('data-target-value="10000"'));
  assert.ok(htmlLive2.includes('data-target-value="38291"'));
});

test('4B.1 [WoDistributionMixCard ERROR Integrity] Masks donut segments, totalToday, completionPct, and legend counts on ERROR', () => {
  const counts = makeTrapSummary().counts;

  const liveHtml = renderToStaticMarkup(
    React.createElement(WoDistributionMixCard, {
      counts,
      freshnessStatus: 'LIVE',
      onDrillDown: noop
    })
  );
  assert.ok(liveHtml.includes('stroke-dasharray='));
  assert.ok(liveHtml.includes('TOTAL WO'));
  assert.ok(liveHtml.includes('% Done'));
  assert.ok(liveHtml.includes('data-target-value="10000"'));
  assert.ok(liveHtml.includes('data-target-value="61.9"'));

  const errorHtml = renderToStaticMarkup(
    React.createElement(WoDistributionMixCard, {
      counts,
      freshnessStatus: 'ERROR',
      onDrillDown: noop
    })
  );
  assert.equal(errorHtml.includes('stroke-dasharray='), false, 'Donut arcs must not render during ERROR');
  assert.equal(errorHtml.includes('TOTAL WO'), false);
  assert.equal(errorHtml.includes('% Done'), false);
  for (const trap of ['10000', '21849', '6190', '38291', '76638', '61.9']) {
    assert.equal(errorHtml.includes(trap), false, `WoDistributionMixCard ERROR must hide ${trap}`);
  }
  assert.ok(errorHtml.includes('Data proporsi KPI gagal dimuat (ERROR)'));
  assert.ok(errorHtml.includes('Tidak tersedia'));
  assert.ok(errorHtml.includes('KPI Live Error'));
});

test('4B.2 [Overview Single ERROR Banner & No KPI Leakage] Super Admin and Dispatch Overview mask failed backend KPIs with exactly 1 ERROR banner', () => {
  const incompleteTrap = makeTrapSummary({ dataCompleteness: 'INCOMPLETE' });
  const trapValues = ['10000', '38291', '27465', '49173', '6190', '83.4', '61.9', 'PT Sentinel Trap'];

  // Verify DashboardOverview wires hideErrorBanner on DashboardKpiSummaryCards inside overviewTopSlot
  const overviewSrc = readSrc('src/components/dashboard/DashboardOverview.tsx');
  assert.match(overviewSrc, /<DashboardKpiSummaryCards[\s\S]*hideErrorBanner/);

  for (const role of ['super_admin', 'dispatch'] as const) {
    const user = makeUser(role);
    const overviewHtml = renderWithAppContext(
      React.createElement(OpsCommandHero, {
        activeView: 'overview',
        onChangeView: noop,
        onNavigate: noop,
        overviewTopSlot: React.createElement(DashboardKpiSummaryCards, {
          sectionMode: 'unified_compact',
          defaultPerspective: 'vendor',
          hideErrorBanner: true,
          onDrillDown: noop
        })
      }),
      {
        user,
        tickets: [],
        kpiSummary: incompleteTrap,
        kpiError: 'HTTP 503 Service Unavailable'
      }
    );

    // Exactly ONE ERROR banner on Overview (no duplicate banner from DashboardKpiSummaryCards)
    const bannerMatches = overviewHtml.match(/data-testid="kpi-reliability-banner-error"/g) || [];
    assert.equal(bannerMatches.length, 1, `[${role}] Overview must render exactly 1 ERROR banner`);
    assert.equal(
      overviewHtml.includes('verification-desk-kpi-reliability-banner'),
      false,
      `[${role}] Overview must not show Verification Desk banner`
    );
    assert.ok(overviewHtml.includes('data-testid="kpi-freshness-badge-error"'));
    assert.ok(overviewHtml.includes('Muat Ulang'));

    for (const trap of trapValues) {
      assert.equal(overviewHtml.includes(trap), false, `[${role}] Overview ERROR must not display ${trap}`);
    }
  }

  // Also test OpsCommandHero Queue tab & StitchOpsCommandCenter & StitchDispatchWorkspace directly in ERROR
  const queueHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'queue',
      onChangeView: noop,
      onNavigate: noop
    }),
    {
      user: makeUser('super_admin'),
      tickets: [],
      kpiSummary: incompleteTrap,
      kpiError: 'HTTP 503'
    }
  );
  assert.equal(queueHtml.includes('Pipeline WO Sparkline'), false);
  assert.ok(queueHtml.includes('Grafik KPI live tidak tersedia (ERROR)'));
  for (const trap of ['10000', '38291', '6190', '83.4', '61.9']) {
    assert.equal(queueHtml.includes(trap), false, `Queue tab ERROR must not display ${trap}`);
  }

  const stitchCenterHtml = renderWithAppContext(
    React.createElement(StitchOpsCommandCenter, {
      onNavigate: noop,
      onDrillDown: noop
    }),
    {
      user: makeUser('super_admin'),
      tickets: [],
      kpiSummary: incompleteTrap,
      kpiError: 'HTTP 503'
    }
  );
  assert.ok(stitchCenterHtml.includes('Mitra: Tidak tersedia'));
  assert.ok(stitchCenterHtml.includes('Beban vendor live tidak tersedia (ERROR)'));
  for (const trap of ['10000', '38291', '27465', '6190']) {
    assert.equal(stitchCenterHtml.includes(trap), false, `StitchOpsCommandCenter ERROR must not display ${trap}`);
  }

  const stitchDispatchHtml = renderWithAppContext(
    React.createElement(StitchDispatchWorkspace, {
      onNavigate: noop,
      onDrillDown: noop
    }),
    {
      user: makeUser('dispatch'),
      tickets: [],
      kpiSummary: incompleteTrap,
      kpiError: 'HTTP 503'
    }
  );
  assert.ok(stitchDispatchHtml.includes('KPI Live Error'));
  for (const trap of ['10000', '38291', '27465', '6190']) {
    assert.equal(stitchDispatchHtml.includes(trap), false, `StitchDispatchWorkspace ERROR must not display ${trap}`);
  }
});

test('4B.3 [DispatchVerificationDesk ERROR vs Operational Queue] Hides unverified KPI aggregates during ERROR while keeping scoped operational queue counts visible and avoiding duplicate banners when embedded', () => {
  const dispatchUser = makeUser('dispatch');
  const opTickets: Ticket[] = [
    makeTicket({
      id: 'op_pend_1',
      woNumber: 'WO-OP-PEND-1',
      approvalStatus: 'BUTUH APPROVAL',
      dispatchApprovalStatus: 'NONE',
      reportStatusLabel: 'COMPLETE',
      statusWOInstaller: 'Completed',
      updatedAt: '2026-12-12T01:00:00.000Z'
    }),
    makeTicket({
      id: 'op_rev_1',
      woNumber: 'WO-OP-REV-1',
      approvalStatus: 'REVISI',
      dispatchApprovalStatus: 'REVISI',
      reportStatusLabel: 'COMPLETE',
      statusWOInstaller: 'Completed',
      rejectedAt: `${TODAY_WIB}T02:00:00.000Z`
    })
  ];
  const incompleteTrap = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    dataCompleteness: 'INCOMPLETE'
  });

  // 1. Standalone DispatchVerificationDesk renders its own ERROR banner
  const standaloneHtml = renderWithAppContext(
    React.createElement(DispatchVerificationDesk, {
      onNavigate: noop
    }),
    {
      user: dispatchUser,
      tickets: opTickets,
      kpiSummary: incompleteTrap,
      kpiError: 'HTTP 503'
    }
  );
  assert.ok(standaloneHtml.includes('data-testid="verification-desk-kpi-reliability-banner-error"'));
  assert.ok(standaloneHtml.includes('Muat Ulang'));
  assert.ok(standaloneHtml.includes('KPI Tidak tersedia'));
  assert.ok(standaloneHtml.includes('Ringkasan hasil KPI live tidak tersedia'));
  assert.ok(standaloneHtml.includes('KPI WO Today tidak tersedia'));

  // Trap backend aggregate numbers must NOT appear
  for (const trap of ['10000', '38291', '49173', '6190']) {
    assert.equal(standaloneHtml.includes(trap), false, `DispatchVerificationDesk ERROR must hide backend KPI ${trap}`);
  }

  // Valid operational queue derived from scoped tickets MUST stay visible with clear labels
  assert.ok(standaloneHtml.includes('Antrean operasional lokal: 1 tiket'));
  assert.ok(standaloneHtml.includes('Antrean revisi lokal: 1 tiket'));
  assert.ok(standaloneHtml.includes('WO-OP-PEND-1'));
  assert.ok(standaloneHtml.includes('Semua ('));
  assert.ok(standaloneHtml.includes('Kritis SLA ('));
  assert.ok(standaloneHtml.includes('Revisi Baru ('));

  // 2. Embedded inside OpsCommandHero verification tab: NO duplicate banner
  const embeddedHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'verification',
      onChangeView: noop,
      onNavigate: noop
    }),
    {
      user: dispatchUser,
      tickets: opTickets,
      kpiSummary: incompleteTrap,
      kpiError: 'HTTP 503'
    }
  );
  assert.equal((embeddedHtml.match(/data-testid="kpi-reliability-banner-error"/g) || []).length, 1);
  assert.equal(embeddedHtml.includes('verification-desk-kpi-reliability-banner'), false);
});

test('4C [Dispatch Vendor/Area Filter Consistency & Role Scope] Simultaneous intersection, exact matching, filter-change cache invalidation, and strict role scope', () => {
  const pool: Ticket[] = [
    makeTicket({
      id: 'f1',
      woNumber: 'WO-ALPHA-JKS',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    }),
    makeTicket({
      id: 'f2',
      woNumber: 'WO-ALPHA-BDG',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Bandung 01',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    }),
    makeTicket({
      id: 'f3',
      woNumber: 'WO-BETA-JKS',
      contractorId: 'ctr_beta',
      contractorName: 'PT Beta',
      contactorName: 'PT Beta',
      area: 'Jakarta Selatan',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    }),
    // Substring traps (must NEVER match PT Alpha or Jakarta Selatan)
    makeTicket({
      id: 'f4',
      woNumber: 'WO-ALPHAPRIMA-JKS2',
      contractorId: 'ctr_alpha_prima',
      contractorName: 'PT Alpha Prima',
      contactorName: 'PT Alpha Prima',
      area: 'Jakarta Selatan 2',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    })
  ];

  const dispatchUser = makeUser('dispatch');

  const renderDesk = (contractor: string, area: string, summaryOverride?: WOKpiSummary | null) =>
    renderWithAppContext(
      React.createElement(DispatchVerificationDesk, {
        onNavigate: noop
      }),
      {
        user: dispatchUser,
        tickets: pool,
        kpiContractorFilter: contractor,
        kpiAreaFilter: area,
        kpiSummary: summaryOverride ?? null
      }
    );

  // 1. Vendor ALL + Area ALL
  const allAll = renderDesk('ALL', 'ALL');
  assert.ok(allAll.includes('WO-ALPHA-JKS'));
  assert.ok(allAll.includes('WO-ALPHA-BDG'));
  assert.ok(allAll.includes('WO-BETA-JKS'));
  assert.ok(allAll.includes('WO-ALPHAPRIMA-JKS2'));

  // 2. Vendor specific + Area ALL
  const alphaAll = renderDesk('PT Alpha', 'ALL');
  assert.ok(alphaAll.includes('WO-ALPHA-JKS'));
  assert.ok(alphaAll.includes('WO-ALPHA-BDG'));
  assert.equal(alphaAll.includes('WO-BETA-JKS'), false);
  assert.equal(alphaAll.includes('WO-ALPHAPRIMA-JKS2'), false);

  // 3. Vendor ALL + Area specific
  const allJks = renderDesk('ALL', 'Jakarta Selatan');
  assert.ok(allJks.includes('WO-ALPHA-JKS'));
  assert.ok(allJks.includes('WO-BETA-JKS'));
  assert.equal(allJks.includes('WO-ALPHA-BDG'), false);
  assert.equal(allJks.includes('WO-ALPHAPRIMA-JKS2'), false);

  // 4. Simultaneous intersection: Vendor specific + Area specific
  const alphaJks = renderDesk('PT Alpha', 'Jakarta Selatan');
  assert.ok(alphaJks.includes('WO-ALPHA-JKS'));
  assert.equal(alphaJks.includes('WO-ALPHA-BDG'), false);
  assert.equal(alphaJks.includes('WO-BETA-JKS'), false);
  assert.equal(alphaJks.includes('WO-ALPHAPRIMA-JKS2'), false);

  // 5. Filter change while old kpiSummary (for ALL/ALL) is still in context -> stale old summary must NOT match or leak 9999
  const staleAllSummary = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    contractorFilter: 'ALL',
    areaFilter: 'ALL',
    dataCompleteness: 'COMPLETE'
  });
  assert.equal(
    isKpiSummaryMatchedCanonical(staleAllSummary, {
      dateWIB: TODAY_WIB,
      scopeRole: 'dispatch',
      scopeUserId: dispatchUser.id,
      contractorFilter: 'PT Alpha',
      areaFilter: 'Jakarta Selatan'
    }),
    false
  );
  const switchedHtml = renderDesk('PT Alpha', 'Jakarta Selatan', staleAllSummary);
  assert.equal(switchedHtml.includes('10000'), false, 'Old filter kpiSummary must not be used after filter change');
  assert.equal(switchedHtml.includes('38291'), false);
  assert.ok(switchedHtml.includes('WO-ALPHA-JKS'));

  // 6. Role scope cannot be bypassed by filter parameters
  const leaderUser = makeUser('leader', {
    contractorId: 'ctr_alpha',
    contractor: 'PT Alpha',
    area: 'Jakarta Selatan'
  });
  const leaderCrossVendorAttempt = computeClientKpiSummary(pool, leaderUser, {
    dateWIB: TODAY_WIB,
    contractorFilter: 'PT Beta',
    areaFilter: 'ALL'
  });
  assert.equal(leaderCrossVendorAttempt.counts.totalToday, 0, 'Leader must never see PT Beta via filter');

  const leaderSameVendorAllAreaAttempt = computeClientKpiSummary(pool, leaderUser, {
    dateWIB: TODAY_WIB,
    contractorFilter: 'ALL',
    areaFilter: 'Bandung 01'
  });
  assert.equal(leaderSameVendorAllAreaAttempt.counts.totalToday, 0, 'Leader must never see Bandung 01 via filter');

  const leaderAllowed = computeClientKpiSummary(pool, leaderUser, {
    dateWIB: TODAY_WIB,
    contractorFilter: 'ALL',
    areaFilter: 'ALL'
  });
  assert.equal(leaderAllowed.counts.totalToday, 1);

  const installerUser = makeUser('installer', {
    id: 'usr_installer_t11',
    contractorId: 'ctr_alpha',
    contractor: 'PT Alpha',
    area: 'Jakarta Selatan'
  });
  const installerCrossVendor = computeClientKpiSummary(pool, installerUser, {
    dateWIB: TODAY_WIB,
    contractorFilter: 'PT Beta',
    areaFilter: 'ALL'
  });
  assert.equal(installerCrossVendor.counts.totalToday, 0, 'Installer must never see PT Beta via filter');
});

test('4D [4-Role RBAC & Import WO] Super Admin sees Import WO; Dispatch (even with import_data), Leader, and Installer cannot see or route to Import WO', () => {
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  // 1. Super Admin
  const superWorkspace = resolveSidebarMenuWorkspace(doc, 'super_admin', () => true);
  assert.ok(getAllMenuIds(superWorkspace).includes('import'));
  assert.equal(evaluateRouteAccess('import', 'super_admin', () => true).allowed, true);
  assert.equal(evaluateRouteAccess('import_excel', 'super_admin', () => true).allowed, true);

  const superHeroHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'overview',
      onChangeView: noop,
      onNavigate: noop
    }),
    {
      user: makeUser('super_admin'),
      hasPermissionFn: () => true
    }
  );
  assert.ok(superHeroHtml.includes('Import Data WO'));

  // 2. Dispatch WITH import_data permission -> MUST NOT see Import WO in Sidebar, Hero, or Route Guard
  const dispatchWithImportPerm = [...DEFAULT_ROLE_PERMISSIONS.dispatch, 'import_data' as Permission];
  const dispatchHasPerm = (p: Permission) => dispatchWithImportPerm.includes(p);

  const dispatchWorkspace = resolveSidebarMenuWorkspace(doc, 'dispatch', dispatchHasPerm);
  const dispatchMenuIds = getAllMenuIds(dispatchWorkspace);
  assert.equal(dispatchMenuIds.includes('import'), false);
  assert.equal(dispatchMenuIds.includes('import_excel'), false);
  assert.equal(evaluateRouteAccess('import', 'dispatch', () => true).allowed, false);
  assert.equal(evaluateRouteAccess('import_excel', 'dispatch', () => true).allowed, false);

  const dispatchSidebarHtml = renderWithAppContext(
    React.createElement(Sidebar, {
      activeTab: 'dashboard',
      onNavigate: noop,
      sidebarState: 'expanded',
      onChangeState: noop
    }),
    {
      user: makeUser('dispatch'),
      perms: dispatchWithImportPerm,
      hasPermissionFn: dispatchHasPerm
    }
  );
  assert.equal(dispatchSidebarHtml.includes('Import Data WO'), false);

  const dispatchHeroHtml = renderWithAppContext(
    React.createElement(OpsCommandHero, {
      activeView: 'overview',
      onChangeView: noop,
      onNavigate: noop
    }),
    {
      user: makeUser('dispatch'),
      perms: dispatchWithImportPerm,
      hasPermissionFn: () => true
    }
  );
  assert.equal(dispatchHeroHtml.includes('Import Data WO'), false);
  assert.ok(dispatchHeroHtml.includes('Antrean Verifikasi QC'));

  // 3. Leader -> Leader workflow, NO Import WO
  const leaderWorkspace = resolveSidebarMenuWorkspace(doc, 'leader', () => true);
  assert.equal(getAllMenuIds(leaderWorkspace).includes('import'), false);
  assert.equal(evaluateRouteAccess('import', 'leader', () => true).allowed, false);
  assert.equal(evaluateRouteAccess('wo_assignment', 'leader', () => true).allowed, true);
  assert.match(readSrc('src/components/dashboard/DashboardOverview.tsx'), /currentUser\?\.role === 'leader'[\s\S]*?<StitchLeaderCommandHub/);

  // 4. Installer -> Installer workflow, NO Import WO, NO Verification Desk
  const installerWorkspace = resolveSidebarMenuWorkspace(doc, 'installer', () => true);
  assert.equal(getAllMenuIds(installerWorkspace).includes('import'), false);
  assert.equal(evaluateRouteAccess('import', 'installer', () => true).allowed, false);
  assert.equal(evaluateRouteAccess('verification_desk', 'installer', () => true).allowed, false);
  assert.equal(evaluateRouteAccess('installer_tasks', 'installer', () => true).allowed, true);
});

test('T1.1.1-A [DispatchVerificationDesk Residual KPI Error Leakage] Hides all KPI percentages and progress bars on ERROR, preserves local queue, and restores exact values on ERROR -> LIVE', () => {
  const dispatchUser = makeUser('dispatch');
  const recentIso = new Date(Date.now() - 4 * 60000).toISOString();
  const warnIso = new Date(Date.now() - 22 * 60000).toISOString();
  const critIso = new Date(Date.now() - 45 * 60000).toISOString();

  // 14 unique tickets yielding distinct percentages:
  // - 7 BUTUH APPROVAL: 3 (<15m), 2 (15-30m), 2 (>30m) => targetMetPct = 42.9, aging bars = 43%, 29%, 29%
  // - 5 APPROVED + 2 REVISION => ftrRatePct = 71.4, approvedSharePct = 71
  // - 11/14 valid house geotag => geoCompliancePct = 78.6
  // - 9/14 complete 3-point proof (house + OPM + FAT/ONT) => proofCompletePct = 64.3
  // - 13/14 checked in => geotagValidPct = 85
  const makeFixtureTicket = (
    idx: number,
    opts: {
      approvalStatus: 'BUTUH APPROVAL' | 'APPROVED' | 'REVISI';
      dispatchApprovalStatus: string;
      updatedAt: string;
      hasGeo: boolean;
      hasFull3PointProof: boolean;
      checkedIn: boolean;
    }
  ): Ticket =>
    makeTicket({
      id: `t111_disp_${idx}`,
      woNumber: `WO-DISP-UNQ-${idx}`,
      approvalStatus: opts.approvalStatus,
      dispatchApprovalStatus: opts.dispatchApprovalStatus as any,
      reportStatusLabel: 'COMPLETE',
      statusWOInstaller: 'Completed',
      statusWOAgent: opts.approvalStatus === 'APPROVED' ? 'Done' : 'OPEN',
      updatedAt: opts.updatedAt,
      checkInAt: opts.checkedIn ? opts.updatedAt : undefined,
      houseLocation: opts.hasGeo
        ? { latitude: -6.213456, longitude: 106.823456, geotagStatus: 'valid', accuracyMeters: 8, capturedAt: opts.updatedAt, slotKey: 'customer_house' }
        : undefined,
      rosetRedamanDbm: opts.hasFull3PointProof ? -19.5 : undefined,
      fatCode: opts.hasFull3PointProof ? `FAT-D-${idx}` : '',
      ontSerialNumber: opts.hasFull3PointProof ? `SN-D-${idx}` : '',
      technicalReport: {
        submittedAt: opts.updatedAt,
        workResult: 'COMPLETE',
        opticalPowerRx: opts.hasFull3PointProof ? -19.5 : undefined,
        deviceSerialNumber: opts.hasFull3PointProof ? `SN-D-${idx}` : undefined
      } as any
    });

  const fixtureTickets: Ticket[] = [
    // 3 optimal (<15m) pending, all with full 3-point proof + geo + checkin
    makeFixtureTicket(1, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    makeFixtureTicket(2, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    makeFixtureTicket(3, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    // 2 warning (15-30m) pending, with full 3-point proof + geo + checkin
    makeFixtureTicket(4, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: warnIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    makeFixtureTicket(5, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: warnIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    // 2 critical (>30m) pending, with geo + checkin but incomplete proof (no OPM/FAT)
    makeFixtureTicket(6, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: critIso, hasGeo: true, hasFull3PointProof: false, checkedIn: true }),
    makeFixtureTicket(7, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: critIso, hasGeo: true, hasFull3PointProof: false, checkedIn: true }),
    // 5 APPROVED: 4 with full 3-point proof + geo + checkin, 1 without geo/proof & not checked in
    makeFixtureTicket(8, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    makeFixtureTicket(9, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    makeFixtureTicket(10, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    makeFixtureTicket(11, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true }),
    makeFixtureTicket(12, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: false, hasFull3PointProof: false, checkedIn: false }),
    // 2 REVISION: no geo, no full proof, checked in
    makeFixtureTicket(13, { approvalStatus: 'REVISI', dispatchApprovalStatus: 'REVISI', updatedAt: recentIso, hasGeo: false, hasFull3PointProof: false, checkedIn: true }),
    makeFixtureTicket(14, { approvalStatus: 'REVISI', dispatchApprovalStatus: 'REVISI', updatedAt: recentIso, hasGeo: false, hasFull3PointProof: false, checkedIn: true })
  ];

  const liveSummary = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    dataCompleteness: 'COMPLETE'
  });
  const errorSummary = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    dataCompleteness: 'INCOMPLETE'
  });

  // 1. LIVE state
  const liveHtml = renderWithAppContext(
    React.createElement(DispatchVerificationDesk, { onNavigate: noop }),
    {
      user: dispatchUser,
      tickets: fixtureTickets,
      kpiSummary: liveSummary,
      kpiError: null
    }
  );
  assert.ok(liveHtml.includes('42.9% Target Met'), 'LIVE must show targetMetPct 42.9%');
  assert.ok(liveHtml.includes('78.6% Valid'), 'LIVE must show geoCompliancePct 78.6%');
  assert.ok(liveHtml.includes('71.4%'), 'LIVE must show ftrRatePct 71.4%');
  assert.ok(liveHtml.includes('64.3%'), 'LIVE must show proofCompletePct 64.3%');
  assert.ok(liveHtml.includes('data-testid="dispatch-aging-bar-optimal"'));
  assert.ok(liveHtml.includes('width:43%'));
  assert.ok(liveHtml.includes('width:29%'));
  assert.ok(liveHtml.includes('data-testid="dispatch-compliance-geo-bar"'));
  assert.ok(liveHtml.includes('width:78.6%'));
  assert.ok(liveHtml.includes('data-testid="dispatch-compliance-ftr-bar"'));
  assert.ok(liveHtml.includes('width:71.4%'));
  assert.ok(liveHtml.includes('data-testid="dispatch-compliance-proof-bar"'));
  assert.ok(liveHtml.includes('width:64.3%'));
  assert.ok(liveHtml.includes('data-target-value="38291"'));

  // 2. ERROR state
  const errorHtml = renderWithAppContext(
    React.createElement(DispatchVerificationDesk, { onNavigate: noop }),
    {
      user: dispatchUser,
      tickets: fixtureTickets,
      kpiSummary: errorSummary,
      kpiError: 'HTTP 503'
    }
  );

  // All 6 percentages and invalid progress bars must be hidden
  for (const pctLeak of ['42.9', '78.6', '71.4', '64.3', '85%', '71%', 'width:43%', 'width:29%', 'width:78.6%', 'width:71.4%', 'width:64.3%']) {
    assert.equal(errorHtml.includes(pctLeak), false, `DispatchVerificationDesk ERROR must not leak ${pctLeak}`);
  }
  for (const barTestId of [
    'dispatch-aging-bar-optimal',
    'dispatch-aging-bar-warning',
    'dispatch-aging-bar-critical',
    'dispatch-compliance-geo-bar',
    'dispatch-compliance-ftr-bar',
    'dispatch-compliance-proof-bar'
  ]) {
    assert.equal(errorHtml.includes(`data-testid="${barTestId}"`), false, `ERROR must not render progress bar ${barTestId}`);
  }
  for (const trap of ['10000', '38291', '49173', '6190']) {
    assert.equal(errorHtml.includes(trap), false, `DispatchVerificationDesk ERROR must hide trap KPI ${trap}`);
  }
  assert.ok(errorHtml.includes('KPI tidak tersedia'));

  // Local operational queue counts and tickets must remain visible
  assert.ok(errorHtml.includes('Antrean operasional lokal: 7 tiket'));
  assert.ok(errorHtml.includes('Antrean revisi lokal: 2 tiket'));
  assert.ok(errorHtml.includes('4 Tiket Mendekati / Lewat SLA'));
  assert.ok(errorHtml.includes('Semua ('));
  assert.ok(errorHtml.includes('Kritis SLA ('));
  assert.ok(errorHtml.includes('Revisi Baru ('));
  assert.ok(errorHtml.includes('WO-DISP-UNQ-1'));
  assert.ok(errorHtml.includes('3 WO'));
  assert.ok(errorHtml.includes('2 WO'));

  // 3. Recovery ERROR -> LIVE
  const recoveredHtml = renderWithAppContext(
    React.createElement(DispatchVerificationDesk, { onNavigate: noop }),
    {
      user: dispatchUser,
      tickets: fixtureTickets,
      kpiSummary: liveSummary,
      kpiError: null
    }
  );
  assert.ok(recoveredHtml.includes('42.9% Target Met'));
  assert.ok(recoveredHtml.includes('78.6% Valid'));
  assert.ok(recoveredHtml.includes('71.4%'));
  assert.ok(recoveredHtml.includes('64.3%'));
  assert.ok(recoveredHtml.includes('width:43%'));
  assert.ok(recoveredHtml.includes('width:78.6%'));
  assert.ok(recoveredHtml.includes('data-target-value="38291"'));
});

test('T1.1.1-B [StitchOpsCommandCenter Residual KPI Error Leakage] Hides geotagPct, vendorLoadPct bar, and pipelineFillPct track on ERROR while preserving local OLT/FAT/overdue counts and recovering on ERROR -> LIVE', () => {
  const adminUser = makeUser('super_admin');

  // 7 today tickets: 7 checked-in, 4 valid geotag => geotagPct = 57%, 2 distinct OLTs, 3 distinct FATs
  const opsTickets: Ticket[] = [
    makeTicket({
      id: 'ops_1',
      woNumber: 'WO-OPS-UNQ-1',
      oltCode: 'OLT-UNQ-1',
      fatCode: 'FAT-UNQ-1',
      checkInAt: `${TODAY_WIB}T02:00:00.000Z`,
      houseLocation: { latitude: -6.213456, longitude: 106.823456, geotagStatus: 'valid', capturedAt: `${TODAY_WIB}T02:00:00.000Z`, slotKey: 'customer_house' }
    }),
    makeTicket({
      id: 'ops_2',
      woNumber: 'WO-OPS-UNQ-2',
      oltCode: 'OLT-UNQ-1',
      fatCode: 'FAT-UNQ-2',
      checkInAt: `${TODAY_WIB}T02:05:00.000Z`,
      houseLocation: { latitude: -6.223456, longitude: 106.833456, geotagStatus: 'valid', capturedAt: `${TODAY_WIB}T02:05:00.000Z`, slotKey: 'customer_house' }
    }),
    makeTicket({
      id: 'ops_3',
      woNumber: 'WO-OPS-UNQ-3',
      oltCode: 'OLT-UNQ-2',
      fatCode: 'FAT-UNQ-3',
      checkInAt: `${TODAY_WIB}T02:10:00.000Z`,
      houseLocation: { latitude: -6.233456, longitude: 106.843456, geotagStatus: 'valid', capturedAt: `${TODAY_WIB}T02:10:00.000Z`, slotKey: 'customer_house' }
    }),
    makeTicket({
      id: 'ops_4',
      woNumber: 'WO-OPS-UNQ-4',
      oltCode: 'OLT-UNQ-2',
      fatCode: 'FAT-UNQ-3',
      checkInAt: `${TODAY_WIB}T02:15:00.000Z`,
      houseLocation: { latitude: -6.243456, longitude: 106.853456, geotagStatus: 'valid', capturedAt: `${TODAY_WIB}T02:15:00.000Z`, slotKey: 'customer_house' }
    }),
    makeTicket({
      id: 'ops_5',
      woNumber: 'WO-OPS-UNQ-5',
      oltCode: 'OLT-UNQ-2',
      fatCode: 'FAT-UNQ-3',
      checkInAt: `${TODAY_WIB}T02:20:00.000Z`
    }),
    makeTicket({
      id: 'ops_6',
      woNumber: 'WO-OPS-UNQ-6',
      oltCode: 'OLT-UNQ-2',
      fatCode: 'FAT-UNQ-3',
      checkInAt: `${TODAY_WIB}T02:25:00.000Z`
    }),
    makeTicket({
      id: 'ops_7',
      woNumber: 'WO-OPS-UNQ-7',
      oltCode: 'OLT-UNQ-2',
      fatCode: 'FAT-UNQ-3',
      checkInAt: `${TODAY_WIB}T02:30:00.000Z`
    })
  ];

  // Unique pipelineFillPct = 83% (closed=0, approved=0, butuhApproval=38291) & vendorLoadPct = 73% (7300 / 10000)
  const liveSummary = makeTrapSummary({
    dataCompleteness: 'COMPLETE',
    counts: {
      totalToday: 10000,
      butuhApproval: 38291,
      approved: 0,
      approvedDone: 0,
      closed: 0
    },
    byVendor: [
      {
        contractorName: 'PT Sentinel Trap',
        total: 7300,
        unassigned: 27465,
        assigned: 19482,
        notCheckedIn: 14731,
        checkedInProgress: 21849,
        reportPending: 3173,
        reportComplete: 41892,
        reportReschedule: 1219,
        reportCancel: 891,
        butuhApproval: 38291,
        approved: 0,
        revisionRejected: 49173,
        closed: 0,
        unmapped: 4321
      }
    ]
  });
  const errorSummary = { ...liveSummary, dataCompleteness: 'INCOMPLETE' as const };
  const overdueSummary = {
    totalOverdue: 17,
    criticalCount: 9,
    highCount: 4,
    warningCount: 4,
    criticalOverdueGt7Days: 9,
    overdueTickets: []
  };

  // 1. LIVE state
  const liveHtml = renderWithAppContext(
    React.createElement(StitchOpsCommandCenter, {
      onNavigate: noop,
      onDrillDown: noop
    }),
    {
      user: adminUser,
      tickets: opsTickets,
      kpiSummary: liveSummary,
      kpiError: null,
      overdueSummary
    }
  );
  assert.ok(liveHtml.includes('data-testid="ops-geotag-pct-badge"'));
  assert.ok(liveHtml.includes('data-target-value="57"'));
  assert.ok(liveHtml.includes('data-testid="ops-pipeline-progress-track"'));
  assert.ok(liveHtml.includes('calc(83% - 6rem)'));
  assert.ok(liveHtml.includes('data-testid="ops-vendor-load-bar"'));
  assert.ok(liveHtml.includes('width:73%'));
  assert.ok(liveHtml.includes('PT Sentinel Trap'));
  assert.ok(liveHtml.includes('data-target-value="38291"'));

  // 2. ERROR state
  const errorHtml = renderWithAppContext(
    React.createElement(StitchOpsCommandCenter, {
      onNavigate: noop,
      onDrillDown: noop
    }),
    {
      user: adminUser,
      tickets: opsTickets,
      kpiSummary: errorSummary,
      kpiError: 'HTTP 503',
      overdueSummary
    }
  );
  assert.equal(errorHtml.includes('data-testid="ops-geotag-pct-badge"'), false, 'Geotag % badge must be hidden on ERROR');
  assert.equal(errorHtml.includes('data-target-value="57"'), false, 'Geotag 57% must not leak on ERROR');
  assert.equal(errorHtml.includes('57%'), false);
  assert.equal(errorHtml.includes('data-testid="ops-pipeline-progress-track"'), false, 'Pipeline progress track must be hidden on ERROR');
  assert.equal(errorHtml.includes('83%'), false, 'pipelineFillPct 83% must not leak on ERROR');
  assert.equal(errorHtml.includes('data-testid="ops-vendor-load-bar"'), false, 'Vendor load progress bar must be hidden on ERROR');
  assert.equal(errorHtml.includes('width:73%'), false, 'Vendor load 73% must not leak on ERROR');
  for (const trap of ['10000', '38291', '7300', '27465', 'PT Sentinel Trap']) {
    assert.equal(errorHtml.includes(trap), false, `StitchOpsCommandCenter ERROR must not leak ${trap}`);
  }
  assert.ok(errorHtml.includes('KPI live tidak tersedia (ERROR)'));
  assert.ok(errorHtml.includes('Beban vendor live tidak tersedia (ERROR)'));

  // Local OLT, FAT, Foto Rumah, overdue, and local WO feed remain visible and labeled
  assert.ok(errorHtml.includes('valid GPS (data lokal)'));
  assert.ok(errorHtml.includes('data-target-value="4"'));
  assert.ok(errorHtml.includes('data-target-value="2"'));
  assert.ok(errorHtml.includes('data-target-value="3"'));
  assert.ok(errorHtml.includes('data-target-value="17"'));
  assert.ok(errorHtml.includes('data-target-value="9"'));
  assert.ok(errorHtml.includes('WO-OPS-UNQ-1'));

  // 3. Recovery ERROR -> LIVE
  const recoveredHtml = renderWithAppContext(
    React.createElement(StitchOpsCommandCenter, {
      onNavigate: noop,
      onDrillDown: noop
    }),
    {
      user: adminUser,
      tickets: opsTickets,
      kpiSummary: liveSummary,
      kpiError: null,
      overdueSummary
    }
  );
  assert.ok(recoveredHtml.includes('data-testid="ops-geotag-pct-badge"'));
  assert.ok(recoveredHtml.includes('data-target-value="57"'));
  assert.ok(recoveredHtml.includes('calc(83% - 6rem)'));
  assert.ok(recoveredHtml.includes('width:73%'));
  assert.ok(recoveredHtml.includes('PT Sentinel Trap'));
});

test('T1.1.1-C [StitchDispatchWorkspace ERROR Leakage Guard & Local Triage Preservation] Masks vendor, leader, and lifecycle aggregates on ERROR while preserving local triage queue and recovering on ERROR -> LIVE', () => {
  const dispatchUser = makeUser('dispatch');
  const localTickets: Ticket[] = [
    makeTicket({ id: 'sdw_1', woNumber: 'WO-SDW-UNQ-1', approvalStatus: 'BUTUH APPROVAL', reportStatusLabel: 'COMPLETE' }),
    makeTicket({ id: 'sdw_2', woNumber: 'WO-SDW-UNQ-2', installerName: '', statusWOInstaller: 'Unassigned' }),
    makeTicket({ id: 'sdw_3', woNumber: 'WO-SDW-UNQ-3', statusWOInstaller: 'In Progress' })
  ];
  const liveSummary = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    dataCompleteness: 'COMPLETE'
  });
  const errorSummary = { ...liveSummary, dataCompleteness: 'INCOMPLETE' as const };
  const overdueSummary = {
    totalOverdue: 17,
    criticalCount: 4,
    highCount: 6,
    warningCount: 7,
    criticalOverdueGt7Days: 4,
    overdueTickets: []
  };

  const liveHtml = renderWithAppContext(
    React.createElement(StitchDispatchWorkspace, { onNavigate: noop, onDrillDown: noop }),
    { user: dispatchUser, tickets: localTickets, kpiSummary: liveSummary, kpiError: null, overdueSummary }
  );
  assert.ok(liveHtml.includes('PT Sentinel Trap'));
  assert.ok(liveHtml.includes('Leader Trap Sentinel'));
  assert.ok(liveHtml.includes('data-target-value="38291"'));
  assert.ok(liveHtml.includes('data-target-value="6190"'));

  const errorHtml = renderWithAppContext(
    React.createElement(StitchDispatchWorkspace, { onNavigate: noop, onDrillDown: noop }),
    { user: dispatchUser, tickets: localTickets, kpiSummary: errorSummary, kpiError: 'HTTP 503', overdueSummary }
  );
  for (const trap of ['PT Sentinel Trap', 'Leader Trap Sentinel', '10000', '38291', '6190', '27465', '19482', '21849', '41892']) {
    assert.equal(errorHtml.includes(trap), false, `StitchDispatchWorkspace ERROR must not leak ${trap}`);
  }
  assert.ok(errorHtml.includes('Data Vendor KPI Tidak Tersedia'));
  assert.ok(errorHtml.includes('Ringkasan beban leader tidak ditampilkan saat status KPI ERROR.'));
  assert.ok(errorHtml.includes('WO-SDW-UNQ-1'));
  assert.ok(errorHtml.includes('WO-SDW-UNQ-2'));
  assert.ok(errorHtml.includes('data-target-value="17"'));

  const recoveredHtml = renderWithAppContext(
    React.createElement(StitchDispatchWorkspace, { onNavigate: noop, onDrillDown: noop }),
    { user: dispatchUser, tickets: localTickets, kpiSummary: liveSummary, kpiError: null, overdueSummary }
  );
  assert.ok(recoveredHtml.includes('PT Sentinel Trap'));
  assert.ok(recoveredHtml.includes('Leader Trap Sentinel'));
  assert.ok(recoveredHtml.includes('data-target-value="38291"'));
});

test('T1.1.1-D [ERROR + Vendor/Area Filter Consistency] Preserves exact Vendor/Area filtering on local queue during ERROR without leaking KPI percentages or cross-scope tickets', () => {
  const dispatchUser = makeUser('dispatch');
  const recentIso = new Date(Date.now() - 5 * 60000).toISOString();
  const pool: Ticket[] = [
    makeTicket({
      id: 'ef1',
      woNumber: 'WO-ERR-ALPHA-JKS',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      updatedAt: recentIso,
      houseLocation: { latitude: -6.213456, longitude: 106.823456, geotagStatus: 'valid', capturedAt: recentIso, slotKey: 'customer_house' }
    }),
    makeTicket({
      id: 'ef2',
      woNumber: 'WO-ERR-BETA-JKS',
      contractorId: 'ctr_beta',
      contractorName: 'PT Beta',
      contactorName: 'PT Beta',
      area: 'Jakarta Selatan',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      updatedAt: recentIso
    }),
    makeTicket({
      id: 'ef3',
      woNumber: 'WO-ERR-ALPHAPRIMA-JKS2',
      contractorId: 'ctr_alpha_prima',
      contractorName: 'PT Alpha Prima',
      contactorName: 'PT Alpha Prima',
      area: 'Jakarta Selatan 2',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      updatedAt: recentIso
    })
  ];

  const errorSummary = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    contractorFilter: 'PT Alpha',
    areaFilter: 'Jakarta Selatan',
    dataCompleteness: 'INCOMPLETE'
  });

  const html = renderWithAppContext(
    React.createElement(DispatchVerificationDesk, { onNavigate: noop }),
    {
      user: dispatchUser,
      tickets: pool,
      kpiContractorFilter: 'PT Alpha',
      kpiAreaFilter: 'Jakarta Selatan',
      kpiSummary: errorSummary,
      kpiError: 'HTTP 503'
    }
  );

  assert.ok(html.includes('WO-ERR-ALPHA-JKS'));
  assert.equal(html.includes('WO-ERR-BETA-JKS'), false);
  assert.equal(html.includes('WO-ERR-ALPHAPRIMA-JKS2'), false);
  assert.ok(html.includes('Antrean operasional lokal: 1 tiket'));
  assert.equal(html.includes('100% Target Met'), false);
  assert.equal(html.includes('100% Valid'), false);
  assert.equal(html.includes('data-testid="dispatch-aging-bar-optimal"'), false);
  assert.equal(html.includes('data-testid="dispatch-compliance-geo-bar"'), false);
});

