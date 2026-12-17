import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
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
import { register } from 'node:module';
import {
  computeClientKpiSummary,
  computeInstallerPrimaryKpiCounts,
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

// ============================================================================
// T1.1.2: SINGLE-INSTANCE REACT TRANSITION HARNESS (LIVE -> ERROR -> LIVE)
// ============================================================================

interface AppContextMountOptions {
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
}

class FakeStyleMap {
  private map = new Map<string, string>();

  private toKebab(prop: string): string {
    if (prop.startsWith('--')) return prop;
    return prop.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`);
  }

  setProperty(name: string, value: string | null | undefined) {
    const key = this.toKebab(name);
    if (value === null || value === undefined || String(value) === '') {
      this.map.delete(key);
    } else {
      this.map.set(key, String(value));
    }
  }

  getPropertyValue(name: string): string {
    return this.map.get(this.toKebab(name)) ?? '';
  }

  removeProperty(name: string): string {
    const key = this.toKebab(name);
    const prev = this.map.get(key) ?? '';
    this.map.delete(key);
    return prev;
  }

  get cssText(): string {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}:${v}`)
      .join(';');
  }

  set cssText(raw: string) {
    this.map.clear();
    if (!raw) return;
    for (const part of String(raw).split(';')) {
      const idx = part.indexOf(':');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k && v) this.setProperty(k, v);
    }
  }
}

function createStyleProxy(backing: FakeStyleMap): CSSStyleDeclaration {
  return new Proxy(backing as unknown as CSSStyleDeclaration, {
    get(target, prop) {
      if (prop === 'cssText') return backing.cssText;
      if (prop === 'setProperty') return backing.setProperty.bind(backing);
      if (prop === 'getPropertyValue') return backing.getPropertyValue.bind(backing);
      if (prop === 'removeProperty') return backing.removeProperty.bind(backing);
      if (typeof prop === 'string') return backing.getPropertyValue(prop);
      return (target as any)[prop];
    },
    set(_target, prop, value) {
      if (prop === 'cssText') {
        backing.cssText = String(value ?? '');
        return true;
      }
      if (typeof prop === 'string') {
        backing.setProperty(prop, value == null ? '' : String(value));
        return true;
      }
      return true;
    }
  });
}

function escapeHtmlAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlText(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

class FakeNode {
  nodeType: number;
  nodeName: string;
  ownerDocument: FakeDocument;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  protected _nodeValue: string | null = null;

  constructor(nodeType: number, nodeName: string, ownerDocument: FakeDocument) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.ownerDocument = ownerDocument;
  }

  get parentElement(): FakeElement | null {
    return this.parentNode && this.parentNode.nodeType === 1 ? (this.parentNode as FakeElement) : null;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[idx + 1] : null;
  }

  get previousSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
  }

  get nodeValue(): string | null {
    return this._nodeValue;
  }

  set nodeValue(val: string | null) {
    this._nodeValue = val === null ? null : String(val);
  }

  get textContent(): string {
    if (this.nodeType === 3) return this._nodeValue ?? '';
    if (this.nodeType === 8) return '';
    return this.childNodes.map(c => c.textContent).join('');
  }

  set textContent(val: string) {
    for (const c of [...this.childNodes]) {
      this.removeChild(c);
    }
    if (val !== '') {
      this.appendChild(this.ownerDocument.createTextNode(String(val)));
    }
  }

  appendChild<T extends FakeNode>(child: T): T {
    return this.insertBefore(child, null);
  }

  insertBefore<T extends FakeNode>(newNode: T, refNode: FakeNode | null): T {
    if (newNode.nodeType === 11) {
      for (const fragChild of [...newNode.childNodes]) {
        this.insertBefore(fragChild, refNode);
      }
      return newNode;
    }
    if (newNode.parentNode) {
      newNode.parentNode.removeChild(newNode);
    }
    newNode.parentNode = this;
    if (!refNode) {
      this.childNodes.push(newNode);
    } else {
      const idx = this.childNodes.indexOf(refNode);
      if (idx === -1) {
        this.childNodes.push(newNode);
      } else {
        this.childNodes.splice(idx, 0, newNode);
      }
    }
    return newNode;
  }

  removeChild<T extends FakeNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  contains(other: FakeNode | null): boolean {
    if (!other) return false;
    let cur: FakeNode | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  addEventListener(_type: string, _fn: any) {}
  removeEventListener(_type: string, _fn: any) {}
  dispatchEvent(_evt: any): boolean {
    return true;
  }
}

class FakeText extends FakeNode {
  constructor(text: string, ownerDocument: FakeDocument) {
    super(3, '#text', ownerDocument);
    this._nodeValue = String(text);
  }

  get data(): string {
    return this._nodeValue ?? '';
  }

  set data(v: string) {
    this._nodeValue = String(v);
  }
}

class FakeComment extends FakeNode {
  constructor(text: string, ownerDocument: FakeDocument) {
    super(8, '#comment', ownerDocument);
    this._nodeValue = String(text);
  }
}

class FakeDocumentFragment extends FakeNode {
  constructor(ownerDocument: FakeDocument) {
    super(11, '#document-fragment', ownerDocument);
  }
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

class FakeElement extends FakeNode {
  tagName: string;
  namespaceURI: string;
  private attrs = new Map<string, string>();
  private styleBacking = new FakeStyleMap();
  style: CSSStyleDeclaration;
  value: any = '';
  defaultValue: any = '';
  checked = false;
  defaultChecked = false;
  disabled = false;
  selected = false;
  multiple = false;
  tabIndex = 0;
  options: any[] = [];

  constructor(tagName: string, ownerDocument: FakeDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    const isHtml = namespaceURI === 'http://www.w3.org/1999/xhtml';
    const normalized = isHtml ? tagName.toUpperCase() : tagName;
    super(1, normalized, ownerDocument);
    this.tagName = normalized;
    this.namespaceURI = namespaceURI;
    this.style = createStyleProxy(this.styleBacking);
  }

  get id(): string {
    return this.attrs.get('id') ?? '';
  }

  set id(val: string) {
    this.setAttribute('id', val);
  }

  get className(): string {
    return this.attrs.get('class') ?? '';
  }

  set className(val: string) {
    if (!val) this.attrs.delete('class');
    else this.attrs.set('class', String(val));
  }

  get classList() {
    const getTokens = () => new Set(this.className.split(/\s+/).filter(Boolean));
    const save = (set: Set<string>) => {
      this.className = Array.from(set).join(' ');
    };
    return {
      add: (...cls: string[]) => {
        const s = getTokens();
        cls.forEach(c => s.add(c));
        save(s);
      },
      remove: (...cls: string[]) => {
        const s = getTokens();
        cls.forEach(c => s.delete(c));
        save(s);
      },
      contains: (c: string) => getTokens().has(c),
      toggle: (c: string) => {
        const s = getTokens();
        if (s.has(c)) s.delete(c);
        else s.add(c);
        save(s);
      }
    };
  }

  setAttribute(name: string, value: string) {
    const key = String(name);
    if (key === 'style') {
      this.styleBacking.cssText = String(value);
      return;
    }
    this.attrs.set(key, String(value));
  }

  getAttribute(name: string): string | null {
    if (name === 'style') {
      const css = this.styleBacking.cssText;
      return css ? css : null;
    }
    return this.attrs.has(name) ? this.attrs.get(name)! : null;
  }

  removeAttribute(name: string) {
    if (name === 'style') {
      this.styleBacking.cssText = '';
      return;
    }
    this.attrs.delete(name);
  }

  hasAttribute(name: string): boolean {
    if (name === 'style') return this.styleBacking.cssText !== '';
    return this.attrs.has(name);
  }

  getAttributeNames(): string[] {
    const names = Array.from(this.attrs.keys());
    if (this.styleBacking.cssText !== '') names.push('style');
    return names;
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  blur() {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null;
    }
  }

  click() {}
  scrollIntoView() {}
  getBoundingClientRect() {
    return { top: 0, left: 0, bottom: 40, right: 100, width: 100, height: 40 };
  }

  querySelectorAllByTestId(testId: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (node: FakeNode) => {
      if (node.nodeType === 1) {
        const el = node as FakeElement;
        if (el.getAttribute('data-testid') === testId) {
          found.push(el);
        }
      }
      for (const child of node.childNodes) {
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  get innerHTML(): string {
    return this.childNodes.map(c => serializeFakeNode(c)).join('');
  }

  set innerHTML(raw: string) {
    if (raw === '') {
      for (const c of [...this.childNodes]) {
        this.removeChild(c);
      }
      return;
    }
    this.textContent = raw;
  }

  get outerHTML(): string {
    return serializeFakeNode(this);
  }
}

function serializeFakeNode(node: FakeNode): string {
  if (node.nodeType === 3) {
    return escapeHtmlText(node.nodeValue ?? '');
  }
  if (node.nodeType === 8) {
    return '';
  }
  if (node.nodeType === 11) {
    return node.childNodes.map(serializeFakeNode).join('');
  }
  if (node.nodeType !== 1) return '';
  const el = node as FakeElement;
  const tag = el.namespaceURI === 'http://www.w3.org/2000/svg' ? el.tagName : el.tagName.toLowerCase();
  const attrParts: string[] = [];
  for (const name of el.getAttributeNames()) {
    const val = el.getAttribute(name);
    if (val !== null) {
      attrParts.push(`${name}="${escapeHtmlAttr(val)}"`);
    }
  }
  const attrStr = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';
  if (VOID_TAGS.has(tag.toLowerCase())) {
    return `<${tag}${attrStr}/>`;
  }
  const childrenHtml = el.childNodes.map(serializeFakeNode).join('');
  return `<${tag}${attrStr}>${childrenHtml}</${tag}>`;
}

class FakeDocument extends FakeNode {
  documentElement: FakeElement;
  head: FakeElement;
  body: FakeElement;
  defaultView: any = null;
  activeElement: FakeElement | null = null;
  visibilityState = 'visible';

  constructor() {
    super(9, '#document', null as any);
    this.ownerDocument = this;
    this.documentElement = new FakeElement('html', this);
    this.head = new FakeElement('head', this);
    this.body = new FakeElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this, 'http://www.w3.org/1999/xhtml');
  }

  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this, ns);
  }

  createTextNode(text: string): FakeText {
    return new FakeText(text, this);
  }

  createComment(text: string): FakeComment {
    return new FakeComment(text, this);
  }

  createDocumentFragment(): FakeDocumentFragment {
    return new FakeDocumentFragment(this);
  }

  createEvent(_type: string) {
    return { initEvent: noop };
  }
}

function installTestDomShim() {
  const savedDescriptors = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (key: string, value: any) => {
    if (!savedDescriptors.has(key)) {
      savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    }
    Object.defineProperty(globalThis, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true
    });
  };

  const doc = new FakeDocument();
  const fakeWindow: any = {
    document: doc,
    navigator: { onLine: false, userAgent: 'node-test-morajaws', clipboard: { writeText: asyncNoop } },
    location: { href: 'http://localhost:3000/', assign: noop },
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: noop,
      removeEventListener: noop,
      addListener: noop,
      removeListener: noop
    }),
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: () => true,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    requestAnimationFrame: (() => {
      let id = 1;
      return (_cb: FrameRequestCallback) => id++;
    })(),
    cancelAnimationFrame: noop,
    getComputedStyle: () => ({}),
    visualViewport: {
      height: 800,
      width: 1280,
      offsetTop: 0,
      addEventListener: noop,
      removeEventListener: noop
    },
    Node: FakeNode,
    Element: FakeElement,
    HTMLElement: FakeElement,
    SVGElement: FakeElement,
    HTMLIFrameElement: class FakeHTMLIFrameElement extends FakeElement {},
    HTMLInputElement: class FakeHTMLInputElement extends FakeElement {},
    HTMLTextAreaElement: class FakeHTMLTextAreaElement extends FakeElement {},
    HTMLSelectElement: class FakeHTMLSelectElement extends FakeElement {},
    HTMLButtonElement: class FakeHTMLButtonElement extends FakeElement {},
    HTMLFormElement: class FakeHTMLFormElement extends FakeElement {},
    Text: FakeText,
    Comment: FakeComment,
    DocumentFragment: FakeDocumentFragment,
    Document: FakeDocument,
    AbortSignal: globalThis.AbortSignal,
    AbortController: globalThis.AbortController,
    Event: class FakeEvent {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    },
    CustomEvent: class FakeCustomEvent {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    }
  };
  doc.defaultView = fakeWindow;

  setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setGlobal('window', fakeWindow);
  setGlobal('document', doc);
  setGlobal('navigator', fakeWindow.navigator);
  setGlobal('requestAnimationFrame', fakeWindow.requestAnimationFrame);
  setGlobal('cancelAnimationFrame', fakeWindow.cancelAnimationFrame);
  setGlobal('Node', FakeNode);
  setGlobal('Element', FakeElement);
  setGlobal('HTMLElement', FakeElement);
  setGlobal('SVGElement', FakeElement);
  setGlobal('HTMLIFrameElement', fakeWindow.HTMLIFrameElement);
  setGlobal('HTMLInputElement', fakeWindow.HTMLInputElement);
  setGlobal('HTMLTextAreaElement', fakeWindow.HTMLTextAreaElement);
  setGlobal('HTMLSelectElement', fakeWindow.HTMLSelectElement);
  setGlobal('HTMLButtonElement', fakeWindow.HTMLButtonElement);
  setGlobal('HTMLFormElement', fakeWindow.HTMLFormElement);
  setGlobal('Text', FakeText);
  setGlobal('Comment', FakeComment);
  setGlobal('DocumentFragment', FakeDocumentFragment);
  setGlobal('Document', FakeDocument);
  setGlobal('Event', fakeWindow.Event);
  setGlobal('CustomEvent', fakeWindow.CustomEvent);

  return {
    doc,
    restore() {
      for (const [key, desc] of savedDescriptors.entries()) {
        if (desc === undefined) {
          delete (globalThis as any)[key];
        } else {
          Object.defineProperty(globalThis, key, desc);
        }
      }
    }
  };
}

function buildMockAppContextValue(options: AppContextMountOptions) {
  const user = options.user || makeUser('super_admin');
  const tickets = options.tickets || [];
  const scopedTickets = scopeTicketsForRoleClient(tickets, user);
  const perms = options.perms ?? DEFAULT_ROLE_PERMISSIONS[user.role] ?? [];
  const permSet = new Set<string>(perms);

  return {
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
}

async function mountWithStatefulAppContext(
  renderElement: () => React.ReactElement,
  initialOptions: AppContextMountOptions
) {
  const dom = installTestDomShim();
  const container = dom.doc.createElement('div');
  dom.doc.body.appendChild(container);

  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const mockUiConfigValue: any = {
    isMobileView: false,
    config: DEFAULT_UI_CONFIG,
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings,
    lastCloudSyncTime: `${TODAY_WIB}T05:00:00.000Z`
  };

  let mountCount = 0;
  let unmountCount = 0;
  let renderCount = 0;
  const observedInstanceTokens: string[] = [];
  let setAppStateFn: ((updater: (prev: AppContextMountOptions) => AppContextMountOptions) => void) | null = null;

  const MountProbe: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const tokenRef = useRef(`inst_${Math.random().toString(36).slice(2, 10)}`);
    renderCount += 1;
    observedInstanceTokens.push(tokenRef.current);

    useEffect(() => {
      mountCount += 1;
      return () => {
        unmountCount += 1;
      };
    }, []);

    return React.createElement(React.Fragment, null, children);
  };

  const StatefulHarness: React.FC = () => {
    const [ctxOptions, setCtxOptions] = useState<AppContextMountOptions>(initialOptions);
    setAppStateFn = setCtxOptions;
    const mockAppValue = buildMockAppContextValue(ctxOptions);

    return React.createElement(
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
              React.createElement(
                AppContext.Provider,
                { value: mockAppValue as any },
                React.createElement(MountProbe, null, renderElement())
              )
            )
          )
        )
      )
    );
  };

  const runAct = async (fn: () => void | Promise<void>) => {
    try {
      await act(fn);
    } catch (err: any) {
      if (err && Array.isArray(err.errors) && err.errors.length > 0) {
        const details = err.errors
          .map((e: any, i: number) => `[${i}] ${e?.stack || e?.message || String(e)}`)
          .join('\n');
        throw new Error(`React act() AggregateError:\n${details}`);
      }
      throw err;
    }
  };

  let root: Root | null = null;
  await runAct(async () => {
    root = createRoot(container as unknown as HTMLElement);
    root.render(React.createElement(StatefulHarness));
  });

  return {
    container,
    getHtml: () => container.innerHTML,
    getText: () => container.textContent,
    queryByTestId: (testId: string) => container.querySelectorAllByTestId(testId)[0] ?? null,
    queryAllByTestId: (testId: string) => container.querySelectorAllByTestId(testId),
    getLifecycleStats: () => ({
      mountCount,
      unmountCount,
      renderCount,
      uniqueInstanceTokens: Array.from(new Set(observedInstanceTokens))
    }),
    updateContext: async (patch: Partial<AppContextMountOptions>) => {
      assert.ok(setAppStateFn, 'StatefulHarness must be mounted');
      await runAct(async () => {
        setAppStateFn!(prev => ({ ...prev, ...patch }));
      });
    },
    unmount: async () => {
      await runAct(async () => {
        root?.unmount();
      });
      dom.restore();
    }
  };
}

function buildUniqueDispatchFixture() {
  const recentIso = new Date(Date.now() - 4 * 60000).toISOString();
  const warnIso = new Date(Date.now() - 22 * 60000).toISOString();
  const critIso = new Date(Date.now() - 45 * 60000).toISOString();

  // 23 unique tickets yielding completely distinct percentages:
  // - 12 BUTUH APPROVAL: 5 (<15m), 4 (15-30m), 3 (>30m)
  //   => targetMetPct = 41.7% (5/12)
  //   => aging bars = 42% (optimal), 33% (warning), 25% (critical)
  // - 8 APPROVED + 3 REVISI (11 decided today)
  //   => ftrRatePct = 72.7% (8/11)
  //   => approvedSharePct = 73% (8/11)
  // - 23 submitted pool: 19 valid house geotag => geoCompliancePct = 82.6% (19/23)
  // - 23 submitted pool: 13 full 3-point proof => proofCompletePct = 56.5% (13/23)
  // - 22 checked-in today, 19 valid house geotag => geotagValidPct = 86% (19/22)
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
      id: `t112_disp_${idx}`,
      woNumber: `WO-T112-DISP-${idx}`,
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
      fatCode: opts.hasFull3PointProof ? `FAT-T112-${idx}` : '',
      ontSerialNumber: opts.hasFull3PointProof ? `SN-T112-${idx}` : '',
      technicalReport: {
        submittedAt: opts.updatedAt,
        workResult: 'COMPLETE',
        opticalPowerRx: opts.hasFull3PointProof ? -19.5 : undefined,
        deviceSerialNumber: opts.hasFull3PointProof ? `SN-T112-${idx}` : undefined
      } as any
    });

  const tickets: Ticket[] = [
    // 5 optimal (<15m) pending: geo=true, proof=true, checkedIn=true (cum: geo 5, proof 5, in 5)
    ...[1, 2, 3, 4, 5].map(i =>
      makeFixtureTicket(i, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true })
    ),
    // 4 warning (15-30m) pending: geo=true, proof=true, checkedIn=true (cum: geo 9, proof 9, in 9)
    ...[6, 7, 8, 9].map(i =>
      makeFixtureTicket(i, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: warnIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true })
    ),
    // 3 critical (>30m) pending: geo=true, proof=false, checkedIn=true (cum: geo 12, proof 9, in 12)
    ...[10, 11, 12].map(i =>
      makeFixtureTicket(i, { approvalStatus: 'BUTUH APPROVAL', dispatchApprovalStatus: 'NONE', updatedAt: critIso, hasGeo: true, hasFull3PointProof: false, checkedIn: true })
    ),
    // 4 APPROVED with full proof + geo + checkedIn (cum: geo 16, proof 13, in 16)
    ...[13, 14, 15, 16].map(i =>
      makeFixtureTicket(i, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: true, checkedIn: true })
    ),
    // 3 APPROVED with geo + checkedIn, no full proof (cum: geo 19, proof 13, in 19)
    ...[17, 18, 19].map(i =>
      makeFixtureTicket(i, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: true, hasFull3PointProof: false, checkedIn: true })
    ),
    // 1 APPROVED without geo/proof and NOT checked in (cum: geo 19, proof 13, in 19)
    makeFixtureTicket(20, { approvalStatus: 'APPROVED', dispatchApprovalStatus: 'DONE', updatedAt: recentIso, hasGeo: false, hasFull3PointProof: false, checkedIn: false }),
    // 3 REVISI without geo/proof, checkedIn=true (cum: geo 19, proof 13, in 22)
    ...[21, 22, 23].map(i =>
      makeFixtureTicket(i, { approvalStatus: 'REVISI', dispatchApprovalStatus: 'REVISI', updatedAt: recentIso, hasGeo: false, hasFull3PointProof: false, checkedIn: true })
    )
  ];

  return {
    tickets,
    expected: {
      targetMetPct: '41.7',
      optimalBarPct: '42',
      warningBarPct: '33',
      criticalBarPct: '25',
      approvedSharePct: '73',
      geotagValidPct: '86',
      geoCompliancePct: '82.6',
      ftrRatePct: '72.7',
      proofCompletePct: '56.5',
      pendingLocalCount: 12,
      revisionLocalCount: 3,
      criticalLocalCount: 7
    }
  };
}

function buildUniqueStitchOpsFixture() {
  // 13 today tickets: 11 checked-in, 7 valid house geotag => geotagPct = 64% (7/11)
  // 3 distinct OLTs (OLT-T112-1..3), 5 distinct FATs (FAT-T112-1..5)
  const opsTickets: Ticket[] = Array.from({ length: 13 }, (_, idx) => {
    const n = idx + 1;
    const isCheckedIn = n <= 11;
    const hasGeo = n <= 7;
    return makeTicket({
      id: `t112_ops_${n}`,
      woNumber: `WO-T112-OPS-${n}`,
      oltCode: `OLT-T112-${((idx % 3) + 1)}`,
      fatCode: `FAT-T112-${((idx % 5) + 1)}`,
      checkInAt: isCheckedIn ? `${TODAY_WIB}T02:${String(n).padStart(2, '0')}:00.000Z` : undefined,
      houseLocation: hasGeo
        ? {
            latitude: -6.213456 - idx * 0.001,
            longitude: 106.823456 + idx * 0.001,
            geotagStatus: 'valid',
            capturedAt: `${TODAY_WIB}T02:${String(n).padStart(2, '0')}:00.000Z`,
            slotKey: 'customer_house'
          }
        : undefined
    });
  });

  // Unique backend summary percentages:
  // - assignedPct = 74% (7400 / 10000)
  // - approvalPct = 41.3% (4130 / 10000 => round = 41% in Queue tab, 41.3% in Overview)
  // - completionPct = 28.7% (2870 / 10000 => round = 29% in Queue tab, 28.7% in Overview & Donut)
  // - vendorLoadPct = 68% (6800 / 10000)
  // - pipelineFillPct = 100% when approved > 0, or 83% when approved=0 & butuhApproval > 0
  const liveOverviewSummary = makeTrapSummary({
    dataCompleteness: 'COMPLETE',
    counts: {
      totalToday: 10000,
      assigned: 7400,
      unassigned: 2600,
      butuhApproval: 38291,
      approved: 4130,
      approvedDone: 2870,
      closed: 2870,
      approvalRatePct: 41.3,
      completionRatePct: 28.7
    },
    byVendor: [
      {
        contractorName: 'PT Sentinel Trap',
        total: 6800,
        unassigned: 27465,
        assigned: 19482,
        notCheckedIn: 14731,
        checkedInProgress: 21849,
        reportPending: 3173,
        reportComplete: 41892,
        reportReschedule: 1219,
        reportCancel: 891,
        butuhApproval: 38291,
        approved: 4130,
        revisionRejected: 49173,
        closed: 2870,
        unmapped: 4321
      }
    ]
  });

  const livePipeline83Summary = makeTrapSummary({
    dataCompleteness: 'COMPLETE',
    counts: {
      totalToday: 10000,
      assigned: 7400,
      unassigned: 2600,
      butuhApproval: 38291,
      approved: 0,
      approvedDone: 0,
      closed: 0,
      approvalRatePct: 0,
      completionRatePct: 0
    },
    byVendor: liveOverviewSummary.byVendor
  });

  return {
    opsTickets,
    liveOverviewSummary,
    livePipeline83Summary,
    overdueSummary: {
      totalOverdue: 17,
      criticalCount: 9,
      highCount: 4,
      warningCount: 4,
      criticalOverdueGt7Days: 9,
      overdueTickets: [] as Ticket[]
    }
  };
}

test('T1.1.2-A [Single-Instance LIVE -> ERROR -> LIVE Transition] StitchOps Overview, Queue tab, Standalone StitchOpsCommandCenter, and StitchDispatchWorkspace transition on the SAME mounted React instance', async () => {
  const adminUser = makeUser('super_admin');
  const { opsTickets, liveOverviewSummary, livePipeline83Summary, overdueSummary } = buildUniqueStitchOpsFixture();
  const errorOverviewSummary: WOKpiSummary = { ...liveOverviewSummary, dataCompleteness: 'INCOMPLETE' };

  // 1. Mount OpsCommandHero Overview (WoDistributionMixCard + DashboardKpiSummaryCards + StitchOpsCommandCenter) ONCE
  const overviewApp = await mountWithStatefulAppContext(
    () =>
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
      user: adminUser,
      tickets: opsTickets,
      kpiSummary: liveOverviewSummary,
      kpiError: null,
      overdueSummary
    }
  );

  try {
    const initialStats = overviewApp.getLifecycleStats();
    assert.equal(initialStats.mountCount, 1);
    assert.equal(initialStats.unmountCount, 0);
    assert.equal(initialStats.uniqueInstanceTokens.length, 1);
    const instanceToken = initialStats.uniqueInstanceTokens[0];

    // Phase 1: LIVE assertions (all 6 StitchOps percentages + traps visible)
    const liveHtml = overviewApp.getHtml();
    assert.ok(overviewApp.queryByTestId('kpi-freshness-badge-live'));
    assert.ok(overviewApp.queryByTestId('ops-geotag-pct-badge'));
    assert.ok(liveHtml.includes('data-target-value="64"'), 'StitchOps geotagPct 64% must render in LIVE');
    assert.ok(liveHtml.includes('Sudah Assign:'), 'DashboardKpiSummaryCards assigned label must render in LIVE');
    assert.ok(liveHtml.includes('74%'), 'StitchOps assignedPct 74% must render in LIVE');
    assert.ok(liveHtml.includes('data-target-value="41.3"'), 'StitchOps approvalPct 41.3% must render in LIVE');
    assert.ok(liveHtml.includes('41.3%'), 'Approval Rate 41.3% must render in LIVE');
    assert.ok(liveHtml.includes('data-target-value="28.7"'), 'StitchOps completionPct 28.7% must render in LIVE');
    assert.ok(liveHtml.includes('28.7%'), 'Completion Rate 28.7% must render in LIVE');
    assert.equal(overviewApp.queryByTestId('ops-vendor-load-bar')?.getAttribute('style'), 'width:68%');
    assert.equal(overviewApp.queryByTestId('ops-pipeline-progress-track')?.getAttribute('style'), 'width:calc(100% - 6rem)');
    assert.ok(liveHtml.includes('PT Sentinel Trap'));
    assert.ok(liveHtml.includes('data-target-value="10000"'));

    // Phase 2: Transition SAME instance LIVE -> ERROR
    await overviewApp.updateContext({
      kpiSummary: errorOverviewSummary,
      kpiError: 'HTTP 503 Service Unavailable'
    });

    const errorStats = overviewApp.getLifecycleStats();
    assert.equal(errorStats.mountCount, 1, 'Component must NOT remount on LIVE -> ERROR');
    assert.equal(errorStats.unmountCount, 0, 'Component must NOT unmount on LIVE -> ERROR');
    assert.deepEqual(errorStats.uniqueInstanceTokens, [instanceToken]);

    const errorHtml = overviewApp.getHtml();
    assert.ok(overviewApp.queryByTestId('kpi-freshness-badge-error'));
    assert.equal(overviewApp.queryAllByTestId('kpi-reliability-banner-error').length, 1);
    assert.equal(overviewApp.queryByTestId('ops-geotag-pct-badge'), null, 'geotagPct badge must disappear on ERROR');
    assert.equal(overviewApp.queryByTestId('ops-vendor-load-bar'), null, 'vendorLoadPct bar must disappear on ERROR');
    assert.equal(overviewApp.queryByTestId('ops-pipeline-progress-track'), null, 'pipelineFillPct track must disappear on ERROR');

    for (const leak of [
      '64%',
      'data-target-value="64"',
      '74%',
      '41.3',
      '28.7',
      'width:68%',
      'calc(100% - 6rem)',
      '10000',
      '38291',
      '6800',
      '7400',
      '4130',
      '2870',
      'PT Sentinel Trap'
    ]) {
      assert.equal(errorHtml.includes(leak), false, `Overview ERROR must not leak ${leak}`);
    }
    assert.ok(errorHtml.includes('Approval: Tidak tersedia'));
    assert.ok(errorHtml.includes('KPI live tidak tersedia (ERROR)'));
    assert.ok(errorHtml.includes('Beban vendor live tidak tersedia (ERROR)'));
    // Local operational telemetry preserved
    assert.ok(errorHtml.includes('valid GPS (data lokal)'));
    assert.ok(errorHtml.includes('WO-T112-OPS-1'));
    assert.ok(errorHtml.includes('data-target-value="17"'));

    // Phase 3: Transition SAME instance ERROR -> LIVE
    await overviewApp.updateContext({
      kpiSummary: liveOverviewSummary,
      kpiError: null
    });

    const recoveredStats = overviewApp.getLifecycleStats();
    assert.equal(recoveredStats.mountCount, 1, 'Component must NOT remount on ERROR -> LIVE');
    assert.equal(recoveredStats.unmountCount, 0, 'Component must NOT unmount on ERROR -> LIVE');
    assert.deepEqual(recoveredStats.uniqueInstanceTokens, [instanceToken]);

    const recoveredHtml = overviewApp.getHtml();
    assert.ok(overviewApp.queryByTestId('kpi-freshness-badge-live'));
    assert.equal(overviewApp.queryByTestId('kpi-reliability-banner-error'), null);
    assert.ok(overviewApp.queryByTestId('ops-geotag-pct-badge'));
    assert.ok(recoveredHtml.includes('data-target-value="64"'));
    assert.ok(recoveredHtml.includes('74%'));
    assert.ok(recoveredHtml.includes('data-target-value="41.3"'));
    assert.ok(recoveredHtml.includes('data-target-value="28.7"'));
    assert.equal(overviewApp.queryByTestId('ops-vendor-load-bar')?.getAttribute('style'), 'width:68%');
    assert.equal(overviewApp.queryByTestId('ops-pipeline-progress-track')?.getAttribute('style'), 'width:calc(100% - 6rem)');
    assert.ok(recoveredHtml.includes('PT Sentinel Trap'));
  } finally {
    await overviewApp.unmount();
  }

  // 2. Standalone StitchOpsCommandCenter single-instance transition with distinct 83% pipelineFillPct
  const stitchOpsStandalone = await mountWithStatefulAppContext(
    () =>
      React.createElement(StitchOpsCommandCenter, {
        onNavigate: noop,
        onDrillDown: noop
      }),
    {
      user: adminUser,
      tickets: opsTickets,
      kpiSummary: livePipeline83Summary,
      kpiError: null,
      overdueSummary
    }
  );

  try {
    const token = stitchOpsStandalone.getLifecycleStats().uniqueInstanceTokens[0];
    assert.equal(stitchOpsStandalone.queryByTestId('ops-pipeline-progress-track')?.getAttribute('style'), 'width:calc(83% - 6rem)');
    assert.equal(stitchOpsStandalone.queryByTestId('ops-vendor-load-bar')?.getAttribute('style'), 'width:68%');
    assert.ok(stitchOpsStandalone.getHtml().includes('data-target-value="64"'));

    await stitchOpsStandalone.updateContext({
      kpiSummary: { ...livePipeline83Summary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    });
    assert.equal(stitchOpsStandalone.getLifecycleStats().mountCount, 1);
    assert.deepEqual(stitchOpsStandalone.getLifecycleStats().uniqueInstanceTokens, [token]);
    assert.equal(stitchOpsStandalone.queryByTestId('ops-pipeline-progress-track'), null);
    assert.equal(stitchOpsStandalone.queryByTestId('ops-vendor-load-bar'), null);
    assert.equal(stitchOpsStandalone.queryByTestId('ops-geotag-pct-badge'), null);
    assert.equal(stitchOpsStandalone.getHtml().includes('83%'), false);
    assert.equal(stitchOpsStandalone.getHtml().includes('68%'), false);
    assert.equal(stitchOpsStandalone.getHtml().includes('64%'), false);

    await stitchOpsStandalone.updateContext({
      kpiSummary: livePipeline83Summary,
      kpiError: null
    });
    assert.equal(stitchOpsStandalone.getLifecycleStats().mountCount, 1);
    assert.deepEqual(stitchOpsStandalone.getLifecycleStats().uniqueInstanceTokens, [token]);
    assert.equal(stitchOpsStandalone.queryByTestId('ops-pipeline-progress-track')?.getAttribute('style'), 'width:calc(83% - 6rem)');
    assert.equal(stitchOpsStandalone.queryByTestId('ops-vendor-load-bar')?.getAttribute('style'), 'width:68%');
    assert.ok(stitchOpsStandalone.getHtml().includes('data-target-value="64"'));
  } finally {
    await stitchOpsStandalone.unmount();
  }

  // 3. OpsCommandHero Queue tab single-instance transition (completionPct 29%, approvalPct 41%, sparkline)
  const queueApp = await mountWithStatefulAppContext(
    () =>
      React.createElement(OpsCommandHero, {
        activeView: 'queue',
        onChangeView: noop,
        onNavigate: noop
      }),
    {
      user: adminUser,
      tickets: opsTickets,
      kpiSummary: liveOverviewSummary,
      kpiError: null,
      overdueSummary
    }
  );

  try {
    const token = queueApp.getLifecycleStats().uniqueInstanceTokens[0];
    const qLive = queueApp.getHtml();
    assert.ok(qLive.includes('Pipeline WO Sparkline'));
    assert.ok(qLive.includes('data-target-value="29"'));
    assert.ok(qLive.includes('width:29%'));
    assert.ok(qLive.includes('data-target-value="41"'));

    await queueApp.updateContext({
      kpiSummary: errorOverviewSummary,
      kpiError: 'HTTP 503'
    });
    assert.equal(queueApp.getLifecycleStats().mountCount, 1);
    assert.deepEqual(queueApp.getLifecycleStats().uniqueInstanceTokens, [token]);
    const qErr = queueApp.getHtml();
    assert.equal(qErr.includes('Pipeline WO Sparkline'), false);
    assert.equal(qErr.includes('data-target-value="29"'), false);
    assert.equal(qErr.includes('width:29%'), false);
    assert.equal(qErr.includes('data-target-value="41"'), false);
    assert.ok(qErr.includes('width:0%'));
    assert.ok(qErr.includes('Grafik KPI live tidak tersedia (ERROR)'));

    await queueApp.updateContext({
      kpiSummary: liveOverviewSummary,
      kpiError: null
    });
    assert.equal(queueApp.getLifecycleStats().mountCount, 1);
    assert.deepEqual(queueApp.getLifecycleStats().uniqueInstanceTokens, [token]);
    const qRec = queueApp.getHtml();
    assert.ok(qRec.includes('Pipeline WO Sparkline'));
    assert.ok(qRec.includes('data-target-value="29"'));
    assert.ok(qRec.includes('width:29%'));
    assert.ok(qRec.includes('data-target-value="41"'));
  } finally {
    await queueApp.unmount();
  }

  // 4. StitchDispatchWorkspace single-instance transition LIVE -> ERROR -> LIVE
  const dispatchUser = makeUser('dispatch');
  const dispatchSummary: WOKpiSummary = {
    ...liveOverviewSummary,
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id
  };
  const dispatchWsApp = await mountWithStatefulAppContext(
    () =>
      React.createElement(StitchDispatchWorkspace, {
        onNavigate: noop,
        onDrillDown: noop
      }),
    {
      user: dispatchUser,
      tickets: opsTickets,
      kpiSummary: dispatchSummary,
      kpiError: null,
      overdueSummary
    }
  );

  try {
    const token = dispatchWsApp.getLifecycleStats().uniqueInstanceTokens[0];
    assert.ok(dispatchWsApp.getHtml().includes('PT Sentinel Trap'));
    assert.ok(dispatchWsApp.getHtml().includes('Leader Trap Sentinel'));
    assert.ok(dispatchWsApp.getHtml().includes('data-target-value="38291"'));

    await dispatchWsApp.updateContext({
      kpiSummary: { ...dispatchSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    });
    assert.equal(dispatchWsApp.getLifecycleStats().mountCount, 1);
    assert.deepEqual(dispatchWsApp.getLifecycleStats().uniqueInstanceTokens, [token]);
    const errWs = dispatchWsApp.getHtml();
    for (const trap of ['PT Sentinel Trap', 'Leader Trap Sentinel', '10000', '38291', '6800', '7400', '4130', '2870']) {
      assert.equal(errWs.includes(trap), false, `StitchDispatchWorkspace ERROR must hide ${trap}`);
    }
    assert.ok(errWs.includes('Data Vendor KPI Tidak Tersedia'));
    assert.ok(errWs.includes('WO-T112-OPS-1'));
    assert.ok(errWs.includes('data-target-value="17"'));

    await dispatchWsApp.updateContext({
      kpiSummary: dispatchSummary,
      kpiError: null
    });
    assert.equal(dispatchWsApp.getLifecycleStats().mountCount, 1);
    assert.deepEqual(dispatchWsApp.getLifecycleStats().uniqueInstanceTokens, [token]);
    assert.ok(dispatchWsApp.getHtml().includes('PT Sentinel Trap'));
    assert.ok(dispatchWsApp.getHtml().includes('Leader Trap Sentinel'));
    assert.ok(dispatchWsApp.getHtml().includes('data-target-value="38291"'));
  } finally {
    await dispatchWsApp.unmount();
  }
});

test('T1.1.2-B [Single-Instance DispatchVerificationDesk Transition] Verifies TargetMetPct, ApprovedSharePct, GeotagValidPct, GeoCompliancePct, FtrRatePct, ProofCompletePct, and all 6 progress bars on LIVE -> ERROR -> LIVE on the SAME React instance', async () => {
  const dispatchUser = makeUser('dispatch');
  const { tickets: fixtureTickets, expected } = buildUniqueDispatchFixture();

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

  const deskApp = await mountWithStatefulAppContext(
    () => React.createElement(DispatchVerificationDesk, { onNavigate: noop }),
    {
      user: dispatchUser,
      tickets: fixtureTickets,
      kpiSummary: liveSummary,
      kpiError: null
    }
  );

  try {
    const initialStats = deskApp.getLifecycleStats();
    assert.equal(initialStats.mountCount, 1);
    assert.equal(initialStats.unmountCount, 0);
    const token = initialStats.uniqueInstanceTokens[0];

    // Phase 1: LIVE — assert all visible percentage KPIs, all 6 progress bars, and backend KPI counts
    const assertDispatchLiveDom = (phaseLabel: string) => {
      const html = deskApp.getHtml();
      assert.equal(deskApp.queryByTestId('dispatch-aging-target-met')?.textContent, `${expected.targetMetPct}% Target Met`, `${phaseLabel}: targetMetPct`);
      assert.equal(deskApp.queryByTestId('dispatch-compliance-geo-value')?.textContent, `${expected.geoCompliancePct}% Valid`, `${phaseLabel}: geoCompliancePct`);
      assert.equal(deskApp.queryByTestId('dispatch-compliance-ftr-value')?.textContent, `${expected.ftrRatePct}%`, `${phaseLabel}: ftrRatePct`);
      assert.equal(deskApp.queryByTestId('dispatch-compliance-proof-value')?.textContent, `${expected.proofCompletePct}%`, `${phaseLabel}: proofCompletePct`);

      assert.equal(deskApp.queryByTestId('dispatch-aging-bar-optimal')?.getAttribute('style'), `width:${expected.optimalBarPct}%`, `${phaseLabel}: optimal bar`);
      assert.equal(deskApp.queryByTestId('dispatch-aging-bar-warning')?.getAttribute('style'), `width:${expected.warningBarPct}%`, `${phaseLabel}: warning bar`);
      assert.equal(deskApp.queryByTestId('dispatch-aging-bar-critical')?.getAttribute('style'), `width:${expected.criticalBarPct}%`, `${phaseLabel}: critical bar`);
      assert.equal(deskApp.queryByTestId('dispatch-compliance-geo-bar')?.getAttribute('style'), `width:${expected.geoCompliancePct}%`, `${phaseLabel}: geo bar`);
      assert.equal(deskApp.queryByTestId('dispatch-compliance-ftr-bar')?.getAttribute('style'), `width:${expected.ftrRatePct}%`, `${phaseLabel}: ftr bar`);
      assert.equal(deskApp.queryByTestId('dispatch-compliance-proof-bar')?.getAttribute('style'), `width:${expected.proofCompletePct}%`, `${phaseLabel}: proof bar`);

      assert.ok(html.includes('data-target-value="38291"'), `${phaseLabel}: backend butuhApproval`);
      assert.ok(html.includes('data-target-value="49173"'), `${phaseLabel}: backend revisionRejected`);
      assert.ok(html.includes('10000 WO Today'), `${phaseLabel}: backend totalToday`);
    };

    assertDispatchLiveDom('Initial LIVE');

    // Phase 2: Transition SAME instance LIVE -> ERROR
    await deskApp.updateContext({
      kpiSummary: errorSummary,
      kpiError: 'HTTP 503 Service Unavailable'
    });

    const errStats = deskApp.getLifecycleStats();
    assert.equal(errStats.mountCount, 1, 'DispatchVerificationDesk must NOT remount on LIVE -> ERROR');
    assert.equal(errStats.unmountCount, 0);
    assert.deepEqual(errStats.uniqueInstanceTokens, [token]);

    const errHtml = deskApp.getHtml();
    const errText = deskApp.getText();
    assert.ok(deskApp.queryByTestId('verification-desk-kpi-reliability-banner-error'));
    assert.equal(deskApp.queryByTestId('dispatch-aging-target-met')?.textContent, 'KPI tidak tersedia');
    assert.equal(deskApp.queryByTestId('dispatch-compliance-geo-value')?.textContent, 'KPI tidak tersedia');
    assert.equal(deskApp.queryByTestId('dispatch-compliance-ftr-value')?.textContent, 'KPI tidak tersedia');
    assert.equal(deskApp.queryByTestId('dispatch-compliance-proof-value')?.textContent, 'KPI tidak tersedia');

    for (const barId of [
      'dispatch-aging-bar-optimal',
      'dispatch-aging-bar-warning',
      'dispatch-aging-bar-critical',
      'dispatch-compliance-geo-bar',
      'dispatch-compliance-ftr-bar',
      'dispatch-compliance-proof-bar'
    ]) {
      assert.equal(deskApp.queryByTestId(barId), null, `ERROR must remove progress bar ${barId}`);
    }

    for (const textLeak of [
      expected.targetMetPct,
      expected.geoCompliancePct,
      expected.ftrRatePct,
      expected.proofCompletePct,
      `${expected.approvedSharePct}%`,
      `${expected.geotagValidPct}%`,
      '10000',
      '38291',
      '49173',
      '6190'
    ]) {
      assert.equal(errText.includes(textLeak), false, `ERROR rendered text must not leak ${textLeak}`);
    }

    for (const htmlLeak of [
      `${expected.targetMetPct}%`,
      `${expected.geoCompliancePct}%`,
      `${expected.ftrRatePct}%`,
      `${expected.proofCompletePct}%`,
      `${expected.approvedSharePct}%`,
      `${expected.geotagValidPct}%`,
      `width:${expected.optimalBarPct}%`,
      `width:${expected.warningBarPct}%`,
      `width:${expected.criticalBarPct}%`,
      `width:${expected.geoCompliancePct}%`,
      `width:${expected.ftrRatePct}%`,
      `width:${expected.proofCompletePct}%`,
      'data-target-value="10000"',
      'data-target-value="38291"',
      'data-target-value="49173"',
      'data-target-value="6190"'
    ]) {
      assert.equal(errHtml.includes(htmlLeak), false, `ERROR HTML must not leak ${htmlLeak}`);
    }

    // Local operational queue must remain intact during ERROR
    assert.ok(errHtml.includes(`Antrean operasional lokal: ${expected.pendingLocalCount} tiket`));
    assert.ok(errHtml.includes(`Antrean revisi lokal: ${expected.revisionLocalCount} tiket`));
    assert.ok(errHtml.includes(`${expected.criticalLocalCount} Tiket Mendekati / Lewat SLA`));
    assert.ok(errHtml.includes('WO-T112-DISP-1'));
    assert.ok(errHtml.includes('5 WO'));
    assert.ok(errHtml.includes('4 WO'));
    assert.ok(errHtml.includes('3 WO'));

    // Phase 3: Transition SAME instance ERROR -> LIVE
    await deskApp.updateContext({
      kpiSummary: liveSummary,
      kpiError: null
    });

    const recStats = deskApp.getLifecycleStats();
    assert.equal(recStats.mountCount, 1, 'DispatchVerificationDesk must NOT remount on ERROR -> LIVE');
    assert.equal(recStats.unmountCount, 0);
    assert.deepEqual(recStats.uniqueInstanceTokens, [token]);

    assert.equal(deskApp.queryByTestId('verification-desk-kpi-reliability-banner-error'), null);
    assertDispatchLiveDom('Recovered LIVE');
  } finally {
    await deskApp.unmount();
  }
});

test('T1.1.2-C [Single-Instance Operational Queue & Dynamic Vendor/Area Filter Consistency on ERROR] Preserves local queue, enforces exact Vendor/Area intersection, prevents cross-scope leakage, and recovers on ERROR -> LIVE', async () => {
  const dispatchUser = makeUser('dispatch');
  const recentIso = new Date(Date.now() - 4 * 60000).toISOString();
  const pool: Ticket[] = [
    makeTicket({
      id: 'q_alpha_jks',
      woNumber: 'WO-Q-ALPHA-JKS',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      updatedAt: recentIso,
      houseLocation: { latitude: -6.21, longitude: 106.82, geotagStatus: 'valid', capturedAt: recentIso, slotKey: 'customer_house' }
    }),
    makeTicket({
      id: 'q_alpha_bdg',
      woNumber: 'WO-Q-ALPHA-BDG',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Bandung 01',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      updatedAt: recentIso
    }),
    makeTicket({
      id: 'q_beta_jks',
      woNumber: 'WO-Q-BETA-JKS',
      contractorId: 'ctr_beta',
      contractorName: 'PT Beta',
      contactorName: 'PT Beta',
      area: 'Jakarta Selatan',
      approvalStatus: 'REVISI',
      dispatchApprovalStatus: 'REVISI',
      reportStatusLabel: 'COMPLETE',
      rejectedAt: recentIso
    }),
    // Substring traps
    makeTicket({
      id: 'q_alphaprima_jks2',
      woNumber: 'WO-Q-ALPHAPRIMA-JKS2',
      contractorId: 'ctr_alpha_prima',
      contractorName: 'PT Alpha Prima',
      contactorName: 'PT Alpha Prima',
      area: 'Jakarta Selatan 2',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      updatedAt: recentIso
    })
  ];

  const liveAllSummary = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    contractorFilter: 'ALL',
    areaFilter: 'ALL',
    dataCompleteness: 'COMPLETE'
  });

  const deskFilterApp = await mountWithStatefulAppContext(
    () => React.createElement(DispatchVerificationDesk, { onNavigate: noop }),
    {
      user: dispatchUser,
      tickets: pool,
      kpiContractorFilter: 'ALL',
      kpiAreaFilter: 'ALL',
      kpiSummary: liveAllSummary,
      kpiError: null
    }
  );

  try {
    const token = deskFilterApp.getLifecycleStats().uniqueInstanceTokens[0];
    assert.ok(deskFilterApp.getHtml().includes('WO-Q-ALPHA-JKS'));
    assert.ok(deskFilterApp.getHtml().includes('WO-Q-ALPHA-BDG'));
    assert.ok(deskFilterApp.getHtml().includes('WO-Q-BETA-JKS'));
    assert.ok(deskFilterApp.getHtml().includes('WO-Q-ALPHAPRIMA-JKS2'));

    // Transition to ERROR (ALL/ALL)
    await deskFilterApp.updateContext({
      kpiSummary: { ...liveAllSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    });
    assert.deepEqual(deskFilterApp.getLifecycleStats().uniqueInstanceTokens, [token]);
    assert.ok(deskFilterApp.getHtml().includes('Antrean operasional lokal: 3 tiket'));
    assert.ok(deskFilterApp.getHtml().includes('Antrean revisi lokal: 1 tiket'));

    // Filter Vendor = PT Alpha, Area = ALL during ERROR
    await deskFilterApp.updateContext({
      kpiContractorFilter: 'PT Alpha',
      kpiAreaFilter: 'ALL',
      kpiSummary: { ...liveAllSummary, contractorFilter: 'PT Alpha', dataCompleteness: 'INCOMPLETE' }
    });
    let html = deskFilterApp.getHtml();
    assert.ok(html.includes('WO-Q-ALPHA-JKS'));
    assert.ok(html.includes('WO-Q-ALPHA-BDG'));
    assert.equal(html.includes('WO-Q-BETA-JKS'), false);
    assert.equal(html.includes('WO-Q-ALPHAPRIMA-JKS2'), false);
    assert.ok(html.includes('Antrean operasional lokal: 2 tiket'));
    assert.equal(deskFilterApp.queryByTestId('dispatch-aging-bar-optimal'), null);

    // Filter Vendor = ALL, Area = Jakarta Selatan during ERROR
    await deskFilterApp.updateContext({
      kpiContractorFilter: 'ALL',
      kpiAreaFilter: 'Jakarta Selatan',
      kpiSummary: { ...liveAllSummary, areaFilter: 'Jakarta Selatan', dataCompleteness: 'INCOMPLETE' }
    });
    html = deskFilterApp.getHtml();
    assert.ok(html.includes('WO-Q-ALPHA-JKS'));
    assert.ok(html.includes('WO-Q-BETA-JKS'));
    assert.equal(html.includes('WO-Q-ALPHA-BDG'), false);
    assert.equal(html.includes('WO-Q-ALPHAPRIMA-JKS2'), false);
    assert.ok(html.includes('Antrean operasional lokal: 1 tiket'));
    assert.ok(html.includes('Antrean revisi lokal: 1 tiket'));

    // Intersection Filter Vendor = PT Alpha, Area = Jakarta Selatan during ERROR
    await deskFilterApp.updateContext({
      kpiContractorFilter: 'PT Alpha',
      kpiAreaFilter: 'Jakarta Selatan',
      kpiSummary: { ...liveAllSummary, contractorFilter: 'PT Alpha', areaFilter: 'Jakarta Selatan', dataCompleteness: 'INCOMPLETE' }
    });
    html = deskFilterApp.getHtml();
    assert.ok(html.includes('WO-Q-ALPHA-JKS'));
    assert.equal(html.includes('WO-Q-ALPHA-BDG'), false);
    assert.equal(html.includes('WO-Q-BETA-JKS'), false);
    assert.equal(html.includes('WO-Q-ALPHAPRIMA-JKS2'), false);
    assert.ok(html.includes('Antrean operasional lokal: 1 tiket'));
    assert.equal(html.includes('100% Target Met'), false);
    assert.equal(deskFilterApp.queryByTestId('dispatch-compliance-geo-bar'), null);

    // Recover ERROR -> LIVE on exact filtered intersection
    await deskFilterApp.updateContext({
      kpiSummary: {
        ...liveAllSummary,
        contractorFilter: 'PT Alpha',
        areaFilter: 'Jakarta Selatan',
        dataCompleteness: 'COMPLETE'
      },
      kpiError: null
    });
    assert.equal(deskFilterApp.getLifecycleStats().mountCount, 1);
    assert.deepEqual(deskFilterApp.getLifecycleStats().uniqueInstanceTokens, [token]);
    assert.equal(deskFilterApp.queryByTestId('dispatch-aging-target-met')?.textContent, '100% Target Met');
    assert.equal(deskFilterApp.queryByTestId('dispatch-compliance-geo-bar')?.getAttribute('style'), 'width:100%');
    assert.ok(deskFilterApp.getHtml().includes('WO-Q-ALPHA-JKS'));
    assert.equal(deskFilterApp.getHtml().includes('WO-Q-BETA-JKS'), false);
  } finally {
    await deskFilterApp.unmount();
  }
});

test('T1.1.2-D [4-Role RBAC Single-Instance Transition & Strict Scope] Super Admin, Dispatch (with import_data), Leader, and Installer enforce permissions, scope isolation, and ERROR masking across LIVE -> ERROR -> LIVE', async () => {
  const crossScopePool: Ticket[] = [
    makeTicket({
      id: 'rbac_alpha_jks_mine',
      woNumber: 'WO-RBAC-ALPHA-JKS-MINE',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      installerId: 'usr_installer_t11',
      installerName: 'Teknisi Satu',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    }),
    makeTicket({
      id: 'rbac_alpha_jks_other_tech',
      woNumber: 'WO-RBAC-ALPHA-JKS-OTHERTECH',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Jakarta Selatan',
      installerId: 'usr_installer_other',
      installerName: 'Teknisi Lain',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    }),
    makeTicket({
      id: 'rbac_alpha_bdg',
      woNumber: 'WO-RBAC-ALPHA-BDG',
      contractorId: 'ctr_alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Bandung 01',
      installerId: 'usr_installer_t11',
      installerName: 'Teknisi Satu',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    }),
    makeTicket({
      id: 'rbac_beta_jks',
      woNumber: 'WO-RBAC-BETA-JKS',
      contractorId: 'ctr_beta',
      contractorName: 'PT Beta',
      contactorName: 'PT Beta',
      area: 'Jakarta Selatan',
      installerId: 'usr_installer_t11',
      installerName: 'Teknisi Satu',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    }),
    makeTicket({
      id: 'rbac_alphaprima_jks2',
      woNumber: 'WO-RBAC-ALPHAPRIMA-JKS2',
      contractorId: 'ctr_alpha_prima',
      contractorName: 'PT Alpha Prima',
      contactorName: 'PT Alpha Prima',
      area: 'Jakarta Selatan 2',
      installerId: 'usr_installer_t11',
      installerName: 'Teknisi Satu',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE'
    })
  ];

  // 1. Super Admin
  const superUser = makeUser('super_admin');
  const superLiveSummary = makeTrapSummary({
    scopeRole: 'super_admin',
    scopeUserId: superUser.id,
    counts: { totalToday: 9753, butuhApproval: 4321, approved: 4086, approvedDone: 3101, approvalRatePct: 41.9, completionRatePct: 31.8 }
  });
  const superApp = await mountWithStatefulAppContext(
    () =>
      React.createElement(OpsCommandHero, {
        activeView: 'overview',
        onChangeView: noop,
        onNavigate: noop,
        overviewTopSlot: React.createElement(DashboardKpiSummaryCards, {
          sectionMode: 'unified_compact',
          hideErrorBanner: true,
          onDrillDown: noop
        })
      }),
    {
      user: superUser,
      hasPermissionFn: () => true,
      tickets: crossScopePool,
      kpiSummary: superLiveSummary,
      kpiError: null
    }
  );
  try {
    assert.ok(superApp.getHtml().includes('Import Data WO'));
    assert.ok(superApp.getHtml().includes('data-target-value="9753"'));
    assert.ok(superApp.getHtml().includes('41.9%'));
    assert.ok(superApp.getHtml().includes('31.8%'));
    await superApp.updateContext({
      kpiSummary: { ...superLiveSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    });
    assert.equal(superApp.getLifecycleStats().mountCount, 1);
    const errSuperHtml = superApp.getHtml();
    const errSuperText = superApp.getText();
    for (const trap of ['9753', '4321', '41.9', '31.8', 'PT Sentinel Trap']) {
      assert.equal(errSuperText.includes(trap), false, `Super Admin ERROR text must not leak ${trap}`);
      assert.equal(errSuperHtml.includes(trap), false, `Super Admin ERROR HTML must not leak ${trap}`);
    }
    assert.ok(superApp.getHtml().includes('Import Data WO'));
    await superApp.updateContext({ kpiSummary: superLiveSummary, kpiError: null });
    assert.equal(superApp.getLifecycleStats().mountCount, 1);
    assert.ok(superApp.getHtml().includes('data-target-value="9753"'));
    assert.ok(superApp.getHtml().includes('41.9%'));
    assert.ok(superApp.getHtml().includes('31.8%'));
  } finally {
    await superApp.unmount();
  }

  // 2. Dispatch WITH import_data permission -> NEVER sees Import WO, transitions LIVE -> ERROR -> LIVE
  const dispatchUser = makeUser('dispatch');
  const dispatchWithImport = [...DEFAULT_ROLE_PERMISSIONS.dispatch, 'import_data' as Permission];
  const dispatchLiveSummary = makeTrapSummary({
    scopeRole: 'dispatch',
    scopeUserId: dispatchUser.id,
    counts: { totalToday: 8642, butuhApproval: 3219, approved: 3457, approvedDone: 2593, approvalRatePct: 42.6, completionRatePct: 31.4 }
  });
  const dispatchApp = await mountWithStatefulAppContext(
    () =>
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Sidebar, { activeTab: 'dashboard', onNavigate: noop, sidebarState: 'expanded', onChangeState: noop }),
        React.createElement(OpsCommandHero, {
          activeView: 'overview',
          onChangeView: noop,
          onNavigate: noop,
          overviewTopSlot: React.createElement(DashboardKpiSummaryCards, {
            sectionMode: 'unified_compact',
            hideErrorBanner: true,
            onDrillDown: noop
          })
        })
      ),
    {
      user: dispatchUser,
      perms: dispatchWithImport,
      hasPermissionFn: p => dispatchWithImport.includes(p),
      tickets: crossScopePool,
      kpiSummary: dispatchLiveSummary,
      kpiError: null
    }
  );
  try {
    assert.equal(dispatchApp.getHtml().includes('Import Data WO'), false, 'Dispatch with import_data must NEVER see Import WO');
    assert.ok(dispatchApp.getHtml().includes('Antrean Verifikasi QC'));
    assert.ok(dispatchApp.getHtml().includes('data-target-value="8642"'));
    assert.ok(dispatchApp.getHtml().includes('42.6%'));
    assert.ok(dispatchApp.getHtml().includes('31.4%'));
    await dispatchApp.updateContext({
      kpiSummary: { ...dispatchLiveSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    });
    assert.equal(dispatchApp.getLifecycleStats().mountCount, 1);
    assert.equal(dispatchApp.getHtml().includes('Import Data WO'), false);
    const errDispatchHtml = dispatchApp.getHtml();
    const errDispatchText = dispatchApp.getText();
    for (const trap of ['8642', '3219', '42.6', '31.4', 'PT Sentinel Trap']) {
      assert.equal(errDispatchText.includes(trap), false, `Dispatch ERROR text must not leak ${trap}`);
    }
    for (const htmlTrap of ['data-target-value="8642"', 'data-target-value="3219"', '42.6%', '31.4%', 'PT Sentinel Trap']) {
      assert.equal(errDispatchHtml.includes(htmlTrap), false, `Dispatch ERROR HTML must not leak ${htmlTrap}`);
    }
    await dispatchApp.updateContext({ kpiSummary: dispatchLiveSummary, kpiError: null });
    assert.equal(dispatchApp.getLifecycleStats().mountCount, 1);
    assert.ok(dispatchApp.getHtml().includes('data-target-value="8642"'));
    assert.ok(dispatchApp.getHtml().includes('42.6%'));
    assert.ok(dispatchApp.getHtml().includes('31.4%'));
  } finally {
    await dispatchApp.unmount();
  }

  // 3. Leader (PT Alpha / Jakarta Selatan) -> strict Vendor+Area isolation + single-instance transition
  const leaderUser = makeUser('leader', { contractorId: 'ctr_alpha', contractor: 'PT Alpha', area: 'Jakarta Selatan' });
  const leaderLiveSummary = makeTrapSummary({
    scopeRole: 'leader',
    scopeUserId: leaderUser.id,
    scopeContractorId: 'ctr_alpha',
    scopeContractor: 'PT Alpha',
    scopeArea: 'Jakarta Selatan',
    counts: { totalToday: 7531, butuhApproval: 2468, approved: 3012, approvedDone: 2259, approvalRatePct: 43.8, completionRatePct: 32.9 }
  });
  const leaderApp = await mountWithStatefulAppContext(
    () =>
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Sidebar, { activeTab: 'dashboard', onNavigate: noop, sidebarState: 'expanded', onChangeState: noop }),
        React.createElement(DashboardKpiSummaryCards, {
          sectionMode: 'operational_and_approval',
          defaultPerspective: 'approval_queue',
          onDrillDown: noop
        })
      ),
    {
      user: leaderUser,
      hasPermissionFn: () => true,
      tickets: crossScopePool,
      kpiContractorFilter: 'PT Beta',
      kpiAreaFilter: 'Bandung 01',
      kpiSummary: leaderLiveSummary,
      kpiError: null
    }
  );
  try {
    const liveLeaderHtml = leaderApp.getHtml();
    assert.equal(liveLeaderHtml.includes('Import Data WO'), false);
    assert.ok(liveLeaderHtml.includes('Scope:'));
    assert.ok(liveLeaderHtml.includes('PT Alpha'));
    assert.ok(liveLeaderHtml.includes('Jakarta Selatan'));
    assert.equal(liveLeaderHtml.includes('WO-RBAC-BETA-JKS'), false);
    assert.equal(liveLeaderHtml.includes('WO-RBAC-ALPHA-BDG'), false);
    assert.equal(liveLeaderHtml.includes('WO-RBAC-ALPHAPRIMA-JKS2'), false);
    // Reset filters to ALL/ALL so matched backend summary renders LIVE numbers
    await leaderApp.updateContext({ kpiContractorFilter: 'ALL', kpiAreaFilter: 'ALL' });
    assert.ok(leaderApp.getHtml().includes('data-target-value="7531"'));
    assert.ok(leaderApp.getHtml().includes('43.8%'));
    assert.ok(leaderApp.getHtml().includes('32.9%'));
    assert.ok(leaderApp.getHtml().includes('WO-RBAC-ALPHA-JKS-MINE'));
    assert.ok(leaderApp.getHtml().includes('WO-RBAC-ALPHA-JKS-OTHERTECH'));

    await leaderApp.updateContext({
      kpiSummary: { ...leaderLiveSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    });
    assert.equal(leaderApp.getLifecycleStats().mountCount, 1);
    const errLeaderHtml = leaderApp.getHtml();
    const errLeaderText = leaderApp.getText();
    for (const trap of ['7531', '2468', '43.8', '32.9', 'PT Sentinel Trap']) {
      assert.equal(errLeaderText.includes(trap), false, `Leader ERROR text must not leak ${trap}`);
    }
    for (const htmlTrap of ['data-target-value="7531"', 'data-target-value="2468"', '43.8%', '32.9%', 'PT Sentinel Trap']) {
      assert.equal(errLeaderHtml.includes(htmlTrap), false, `Leader ERROR HTML must not leak ${htmlTrap}`);
    }
    assert.ok(errLeaderHtml.includes('WO-RBAC-ALPHA-JKS-MINE'));
    assert.equal(errLeaderHtml.includes('WO-RBAC-BETA-JKS'), false);

    await leaderApp.updateContext({ kpiSummary: leaderLiveSummary, kpiError: null });
    assert.equal(leaderApp.getLifecycleStats().mountCount, 1);
    assert.ok(leaderApp.getHtml().includes('data-target-value="7531"'));
    assert.ok(leaderApp.getHtml().includes('43.8%'));
    assert.ok(leaderApp.getHtml().includes('32.9%'));
  } finally {
    await leaderApp.unmount();
  }

  // 4. Installer (usr_installer_t11, PT Alpha, Jakarta Selatan) -> only own assigned tickets, NO cross-installer/vendor/area
  const installerUser = makeUser('installer', {
    id: 'usr_installer_t11',
    contractorId: 'ctr_alpha',
    contractor: 'PT Alpha',
    area: 'Jakarta Selatan'
  });
  const installerLiveSummary = makeTrapSummary({
    scopeRole: 'installer',
    scopeUserId: installerUser.id,
    scopeContractorId: 'ctr_alpha',
    scopeContractor: 'PT Alpha',
    scopeArea: 'Jakarta Selatan',
    counts: { totalToday: 6420, butuhApproval: 1357, approved: 2568, approvedDone: 1926, approvalRatePct: 44.7, completionRatePct: 33.6 }
  });
  const installerApp = await mountWithStatefulAppContext(
    () =>
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Sidebar, { activeTab: 'dashboard', onNavigate: noop, sidebarState: 'expanded', onChangeState: noop }),
        React.createElement(DashboardKpiSummaryCards, {
          sectionMode: 'operational_and_approval',
          defaultPerspective: 'approval_queue',
          onDrillDown: noop
        })
      ),
    {
      user: installerUser,
      hasPermissionFn: () => true,
      tickets: crossScopePool,
      kpiSummary: installerLiveSummary,
      kpiError: null
    }
  );
  try {
    const liveInstHtml = installerApp.getHtml();
    assert.equal(liveInstHtml.includes('Import Data WO'), false);
    assert.equal(liveInstHtml.includes('Verification Desk'), false);
    assert.ok(liveInstHtml.includes('Total WO Saya Hari Ini'));
    assert.ok(liveInstHtml.includes('data-target-value="6420"'));
    assert.ok(liveInstHtml.includes('44.7%'));
    assert.ok(liveInstHtml.includes('33.6%'));
    assert.ok(liveInstHtml.includes('WO-RBAC-ALPHA-JKS-MINE'));
    assert.ok(liveInstHtml.includes('WO-RBAC-ALPHA-BDG'), 'Installer sees own assigned WO within same contractor regardless of area');
    assert.equal(liveInstHtml.includes('WO-RBAC-ALPHA-JKS-OTHERTECH'), false, 'Installer must NEVER see another technician ticket');
    assert.equal(liveInstHtml.includes('WO-RBAC-BETA-JKS'), false);
    assert.equal(liveInstHtml.includes('WO-RBAC-ALPHAPRIMA-JKS2'), false);

    await installerApp.updateContext({
      kpiSummary: { ...installerLiveSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    });
    assert.equal(installerApp.getLifecycleStats().mountCount, 1);
    const errInstHtml = installerApp.getHtml();
    const errInstText = installerApp.getText();
    for (const trap of ['6420', '1357', '44.7', '33.6', 'PT Sentinel Trap']) {
      assert.equal(errInstText.includes(trap), false, `Installer ERROR text must not leak ${trap}`);
    }
    for (const htmlTrap of ['data-target-value="6420"', 'data-target-value="1357"', '44.7%', '33.6%', 'PT Sentinel Trap']) {
      assert.equal(errInstHtml.includes(htmlTrap), false, `Installer ERROR HTML must not leak ${htmlTrap}`);
    }
    assert.ok(errInstHtml.includes('Approval: Tidak tersedia'));
    assert.ok(errInstHtml.includes('WO-RBAC-ALPHA-JKS-MINE'));
    assert.equal(errInstHtml.includes('WO-RBAC-ALPHA-JKS-OTHERTECH'), false);

    await installerApp.updateContext({ kpiSummary: installerLiveSummary, kpiError: null });
    assert.equal(installerApp.getLifecycleStats().mountCount, 1);
    assert.ok(installerApp.getHtml().includes('data-target-value="6420"'));
    assert.ok(installerApp.getHtml().includes('44.7%'));
    assert.ok(installerApp.getHtml().includes('33.6%'));
  } finally {
    await installerApp.unmount();
  }
});

test('4B.4 [Portal KPI Parity & ERROR Masking] StitchLeaderCommandHub, InstallerDashboardView, and LeaderPortal reflect backend counts on LIVE and mask all KPI values on ERROR', async () => {
  register(
    `data:text/javascript,${encodeURIComponent(
      'export function load(url, context, nextLoad) { if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true }; return nextLoad(url, context); }'
    )}`
  );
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
  const { StitchLeaderCommandHub } = await import('../src/components/portals/StitchLeaderCommandHub.tsx');
  const { InstallerDashboardView } = await import('../src/components/portals/InstallerDashboardView.tsx');
  const { LeaderPortal } = await import('../src/components/portals/LeaderPortal.tsx');
  // 1. StitchLeaderCommandHub (Leader LIVE uses backend kpiSummary counts; ERROR masks all 6 primary & 4 secondary KPIs)
  const leaderUser = makeUser('leader', {
    id: 'usr_leader_parity',
    contractorId: 'ctr_alpha',
    contractor: 'PT Alpha',
    area: 'Jakarta Selatan'
  });
  const leaderTicket = makeTicket({
    id: 'ldr_t1',
    woNumber: 'WO-LDR-PARITY-1',
    contractorId: 'ctr_alpha',
    contractorName: 'PT Alpha',
    contactorName: 'PT Alpha',
    area: 'Jakarta Selatan'
  });
  const leaderLiveSummary = makeTrapSummary({
    scopeRole: 'leader',
    scopeUserId: leaderUser.id,
    scopeContractorId: 'ctr_alpha',
    scopeContractor: 'PT Alpha',
    scopeArea: 'Jakarta Selatan',
    counts: {
      totalToday: 10000,
      unassigned: 27465,
      assigned: 19482,
      notCheckedIn: 31786,
      checkedInProgress: 21849,
      butuhApproval: 38291,
      approvedDone: 6190,
      kendalaRevisi: 53237
    }
  });

  const leaderLiveHtml = renderWithAppContext(
    React.createElement(StitchLeaderCommandHub, {
      onNavigate: noop,
      onDrillDown: noop
    }),
    {
      user: leaderUser,
      tickets: [leaderTicket],
      kpiSummary: leaderLiveSummary,
      kpiError: null
    }
  );
  for (const val of ['10000', '27465', '21849', '38291', '6190', '53237']) {
    assert.ok(leaderLiveHtml.includes(`data-target-value="${val}"`), `StitchLeaderCommandHub LIVE must render backend count ${val}`);
  }

  const leaderErrorHtml = renderWithAppContext(
    React.createElement(StitchLeaderCommandHub, {
      onNavigate: noop,
      onDrillDown: noop
    }),
    {
      user: leaderUser,
      tickets: [leaderTicket],
      kpiSummary: { ...leaderLiveSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    }
  );
  for (const trap of ['10000', '27465', '19482', '21849', '38291', '6190', '53237']) {
    assert.equal(leaderErrorHtml.includes(`data-target-value="${trap}"`), false, `StitchLeaderCommandHub ERROR must mask ${trap}`);
  }
  assert.ok(leaderErrorHtml.includes('Tidak tersedia'));

  // 2. computeInstallerPrimaryKpiCounts prefers kpiCountsOverride.kendalaRevisi + InstallerDashboardView LIVE vs ERROR
  const instTicket = makeTicket({
    id: 'inst_t1',
    woNumber: 'WO-INST-PARITY-1',
    installerId: 'usr_installer_parity',
    installerName: 'Teknisi Parity',
    statusWOInstaller: 'Assigned'
  });
  const computedPrimary = computeInstallerPrimaryKpiCounts(
    [instTicket],
    { checkIn: 11, complete: 22, requested: 33, reschedule: 4, pending: 5, cancel: 6 },
    { kendalaRevisi: 77 }
  );
  assert.deepEqual(computedPrimary, { tugasBaru: 33, checkIn: 11, selesai: 22, kendala: 77 });

  const installerUser = makeUser('installer', {
    id: 'usr_installer_parity',
    name: 'Teknisi Parity',
    contractorId: 'ctr_alpha',
    contractor: 'PT Alpha',
    area: 'Jakarta Selatan'
  });
  const installerLiveSummary = makeTrapSummary({
    scopeRole: 'installer',
    scopeUserId: installerUser.id,
    scopeContractorId: 'ctr_alpha',
    scopeContractor: 'PT Alpha',
    scopeArea: 'Jakarta Selatan'
  });

  const installerLiveHtml = renderWithAppContext(
    React.createElement(InstallerDashboardView, {
      onNavigateTab: noop,
      onSelectTicket: noop,
      onOpenWhatsApp: noop,
      defaultShowAdvancedFieldMatrix: true
    }),
    {
      user: installerUser,
      tickets: [instTicket],
      kpiSummary: installerLiveSummary,
      kpiError: null
    }
  );
  for (const val of ['14731', '21849', '41892', '53237', '1219', '3173', '891']) {
    assert.ok(installerLiveHtml.includes(`data-target-value="${val}"`), `InstallerDashboardView LIVE must render backend count ${val}`);
  }

  const installerErrorHtml = renderWithAppContext(
    React.createElement(InstallerDashboardView, {
      onNavigateTab: noop,
      onSelectTicket: noop,
      onOpenWhatsApp: noop,
      defaultShowAdvancedFieldMatrix: true
    }),
    {
      user: installerUser,
      tickets: [instTicket],
      kpiSummary: { ...installerLiveSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    }
  );
  for (const trap of ['14731', '21849', '41892', '53237', '1219', '3173', '891']) {
    assert.equal(installerErrorHtml.includes(`data-target-value="${trap}"`), false, `InstallerDashboardView ERROR must mask ${trap}`);
  }
  assert.ok(installerErrorHtml.includes('Data tidak tersedia (ERROR)'));

  // 3. LeaderPortal renders STALE/ERROR banners and masks KPI strip on ERROR
  const leaderPortalStaleHtml = renderWithAppContext(
    React.createElement(LeaderPortal, {
      onSelectTicket: noop,
      activeLeaderTab: 'wo_assignment'
    }),
    {
      user: leaderUser,
      tickets: [leaderTicket],
      kpiSummary: leaderLiveSummary,
      kpiError: 'Timeout refresh'
    }
  );
  assert.ok(leaderPortalStaleHtml.includes('data-testid="leader-portal-kpi-banner-stale"'));
  assert.ok(leaderPortalStaleHtml.includes('Coba Lagi'));

  const leaderPortalErrorHtml = renderWithAppContext(
    React.createElement(LeaderPortal, {
      onSelectTicket: noop,
      activeLeaderTab: 'wo_assignment'
    }),
    {
      user: leaderUser,
      tickets: [leaderTicket],
      kpiSummary: { ...leaderLiveSummary, dataCompleteness: 'INCOMPLETE' },
      kpiError: 'HTTP 503'
    }
  );
  assert.ok(leaderPortalErrorHtml.includes('data-testid="leader-portal-kpi-banner-error"'));
  for (const trap of ['10000', '27465', '19482']) {
    assert.equal(leaderPortalErrorHtml.includes(`>${trap}<`), false, `LeaderPortal ERROR strip must mask ${trap}`);
  }
});


