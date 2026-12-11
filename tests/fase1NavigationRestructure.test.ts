import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_CANONICAL_CATEGORIES,
  DEFAULT_NAVIGATION_DOC,
  DEFAULT_STANDALONE_MENUS,
  DEFAULT_SUBMENU_ITEMS,
  DEFAULT_UI_CONFIG
} from '../src/constants/defaultConfig.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import { ROLE_NAVIGATION_LAYOUTS } from '../src/constants/roleNavigationLayout.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import {
  DEFAULT_ROLE_PERMISSIONS,
  type Permission
} from '../src/services/authService.ts';
import { isSyncIndicatorAllowedOnTab } from '../src/services/globalRealtimeSyncService.ts';
import {
  DISPATCH_REJECTED_BY_SCREEN_OR_API_PERMISSIONS,
  SETUP_HUB_ONLY_MENU_IDS,
  canAccessSidebarMenuId,
  doesMenuMatchSearch,
  resolveMenuDisplayLabel,
  resolveSidebarMenuWorkspace
} from '../src/utils/menuAccessRules.ts';
import {
  GuardedHubRoute,
  evaluateRouteAccess
} from '../src/utils/routeAccessGuard.tsx';
import { Sidebar } from '../src/components/layout/Sidebar.tsx';
import { SetupHubView } from '../src/components/setup/SetupHubView.tsx';
import { DataSyncHubView } from '../src/components/database/DataSyncHubView.tsx';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncContext } from '../src/context/OfflineSyncContext.tsx';
import { ToastContext } from '../src/context/ToastContext.tsx';
import { AnimationContext } from '../src/context/AnimationContext.tsx';
import { SoundContext } from '../src/context/SoundContext.tsx';
import {
  PHASE0_BASELINE_MENU_SNAPSHOT,
  PHASE1_MENU_SNAPSHOT
} from './sidebarBaselineSnapshot.test.ts';
import type { NavigationConfigDoc, Ticket, User, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockUser(role: UserRole): User {
  return {
    id: `usr_${role}_1`,
    name: `Mock ${role}`,
    username: `mock_${role}`,
    role,
    active: true,
    contractor: role === 'leader' ? 'PT Fiberindo Mitra' : undefined,
    contractorId: role === 'leader' ? 'ctr_fm_01' : undefined,
    area: role === 'leader' ? 'Jakarta Selatan' : undefined
  };
}

function createLeaderUnassignedTicket(id: string, woNumber: string): Ticket {
  return {
    id,
    woNumber,
    idCustomer: `CUST-${id}`,
    customerName: `Pelanggan ${id}`,
    customerPhone: '081234567890',
    area: 'Jakarta Selatan',
    clusterName: 'Cluster Alpha',
    contractorId: 'ctr_fm_01',
    contactorName: 'PT Fiberindo Mitra',
    appointmentDate: '2026-12-11',
    date: '2026-12-11',
    slotTime: '09:00-11:00',
    installerName: 'Unassigned',
    installerId: '',
    statusWOAgent: 'OPEN',
    statusWOInstaller: '',
    statusWhatsApp: 'OPEN',
    isArchived: false,
    isDeleted: false,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    ticketCategory: 'IKR'
  } as unknown as Ticket;
}

function createProvidersWrapper(options: {
  role: UserRole;
  perms?: Permission[];
  tickets?: Ticket[];
  overdueTotal?: number;
  liveChatUnread?: number;
  ticketMyRepublicCount?: number;
}) {
  const {
    role,
    perms = DEFAULT_ROLE_PERMISSIONS[role] || [],
    tickets = [],
    overdueTotal = 0,
    liveChatUnread = 0,
    ticketMyRepublicCount = 0
  } = options;
  const permSet = new Set<string>(perms);
  const user = createMockUser(role);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [{ id: 'ctr_fm_01', name: 'PT Fiberindo Mitra' }],
    coverageAreas: [{ id: 'area_1', name: 'Jakarta Selatan' }],
    headerMappings: [],
    rootCauseCategories: [],
    tickets,
    scopedTickets: tickets,
    overdueSummary: {
      totalOverdue: overdueTotal,
      criticalCount: 0,
      highCount: 0,
      warningCount: overdueTotal,
      overdueTickets: []
    },
    todayWIB: '2026-12-11',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: Permission) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, [role]: perms },
    totalLiveChatUnreadCount: liveChatUnread,
    ticketMyRepublicCount,
    databaseStatus: 'connected',
    globalSyncStatus: { state: 'connected', label: 'Live SSE', detailLabel: 'Realtime active' },
    lastSyncTime: '2026-12-11T01:00:00.000Z',
    refreshDatabaseData: async () => {},
    googleSheetsConfig: {
      spreadsheetId: 'sheet_demo',
      sheetName: 'Work_Orders',
      lastSyncStatus: 'Connected'
    },
    updateGoogleSheetsConfig: async () => {},
    notifications: [],
    unreadAlertsCount: 0,
    auditLogs: [],
    loginLogs: [],
    staffAttendanceRecords: [],
    waTemplates: [],
    workflows: []
  };

  const mockUiConfigValue: any = {
    isMobileView: false,
    config: DEFAULT_UI_CONFIG,
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings,
    lastCloudSyncTime: '2026-12-11T01:00:00.000Z'
  };

  const mockOfflineValue: any = {
    isOnline: true,
    networkOnline: true,
    serverReachable: true,
    isSimulatedOffline: false,
    toggleSimulatedOffline: () => {},
    isSyncing: false,
    activePendingCount: 0,
    failedCount: 0,
    pendingItems: [],
    syncHistory: [],
    lastSyncedAt: null,
    lastSyncError: null,
    syncVisualState: {
      status: 'SYNCED',
      pendingCount: 0,
      failedCount: 0,
      totalQueuedCount: 0,
      label: 'Synced',
      badgeText: 'Synced'
    },
    conflictStrategy: 'server_wins',
    setConflictStrategy: () => {},
    autoSyncOnReconnect: true,
    setAutoSyncOnReconnect: () => {},
    storageStats: { quota: 0, usage: 0, pendingBytes: 0, historyCount: 0 },
    syncNow: async () => {},
    retryFailed: async () => {},
    retrySingleItem: async () => {},
    removeQueueItem: async () => {},
    clearQueue: async () => {},
    exportBackup: async () => '',
    importBackup: async () => {},
    clearLocalDatabase: async () => {},
    cleanupStaleCache: async () => {},
    checkServerConnectivity: async () => true
  };

  const noopToast: any = {
    toast: {
      success: () => {},
      error: () => {},
      info: () => {},
      warning: () => {}
    },
    showToast: () => {}
  };

  const mockAnimation: any = {
    isAnimating: false,
    triggerRefresh: async (fn: () => Promise<void>) => fn(),
    withFloatingLoading: async (fn: () => Promise<void>) => fn()
  };

  const mockSound: any = {
    playClick: () => {},
    playSuccess: () => {},
    playError: () => {}
  };

  return function renderWithProviders(element: React.ReactElement): string {
    return renderToStaticMarkup(
      React.createElement(
        ToastContext.Provider,
        { value: noopToast },
        React.createElement(
          AnimationContext.Provider,
          { value: mockAnimation },
          React.createElement(
            SoundContext.Provider,
            { value: mockSound },
            React.createElement(
              OfflineSyncContext.Provider,
              { value: mockOfflineValue },
              React.createElement(
                UIConfigContext.Provider,
                { value: mockUiConfigValue },
                React.createElement(
                  AppContext.Provider,
                  { value: mockAppValue },
                  element
                )
              )
            )
          )
        )
      )
    );
  };
}

test('Fase 1E preserves baseline access, applies 1D labels, consolidates system_admin, and enforces accordion_min_2 across all roles', () => {
  const flattenIds = (snap: typeof PHASE0_BASELINE_MENU_SNAPSHOT.super_admin) => [
    ...snap.mainMenus.map(m => m.id),
    ...snap.workspaceGroups.flatMap(g => g.items.map(i => i.id))
  ];

  // 1. Super Admin: 3 sync menus merged -> data_sync; 9 hub-only items consolidated -> Pusat pengaturan (setup);
  // separate screens (audit_logs, login_logs, staff_attendance, templates) remain; groupRule is accordion_min_2.
  const saBase = flattenIds(PHASE0_BASELINE_MENU_SNAPSHOT.super_admin);
  const saPhase1E = flattenIds(PHASE1_MENU_SNAPSHOT.super_admin);
  for (const id of saBase) {
    if (id === 'database_sync' || id === 'offline_sync' || id === 'sheets_sync') {
      assert.ok(saPhase1E.includes('data_sync'));
    } else if (SETUP_HUB_ONLY_MENU_IDS.has(id)) {
      assert.ok(saPhase1E.includes('setup'), `Hub-only item ${id} consolidated under setup`);
      assert.equal(saPhase1E.includes(id), false, `Hub-only item ${id} must be removed from sidebar`);
    } else {
      assert.ok(saPhase1E.includes(id), `Super Admin lost baseline access to ${id}`);
    }
  }
  assert.equal(ROLE_NAVIGATION_LAYOUTS.super_admin.groupRule, 'accordion_min_2');
  for (const separateId of ['setup', 'audit_logs', 'login_logs', 'staff_attendance', 'templates']) {
    assert.ok(saPhase1E.includes(separateId), `super_admin must keep separate item ${separateId}`);
  }
  assert.equal(
    PHASE1_MENU_SNAPSHOT.super_admin.workspaceGroups.some(g => g.items.length === 0 || g.id === 'reports_analytics'),
    false,
    'Empty groups (including reports_analytics) must never be created'
  );

  // 2. Dispatch: 1D labels + consolidated Pusat pengaturan; 9 hub-only items absent
  const dispIds = flattenIds(PHASE1_MENU_SNAPSHOT.dispatch);
  assert.ok(dispIds.includes('setup'));
  assert.ok(dispIds.includes('templates'));
  for (const hubOnlyId of SETUP_HUB_ONLY_MENU_IDS) {
    assert.equal(dispIds.includes(hubOnlyId), false);
  }

  // 3. Leader: exactly 4 main menus with Dashboard Leader + 2 workspace groups + no setup
  assert.deepEqual(
    PHASE1_MENU_SNAPSHOT.leader.mainMenus.map(m => ({ id: m.id, label: m.label })),
    [
      { id: 'dashboard', label: 'Dashboard Leader' },
      { id: 'wo_assignment', label: 'Assign WO' },
      { id: 'overdue_wo', label: 'Overdue WO' },
      { id: 'contact_centre', label: 'LiveChat' }
    ]
  );
  assert.equal(flattenIds(PHASE1_MENU_SNAPSHOT.leader).includes('setup'), false);

  // 4. Installer: isolated 4-item bottom nav unchanged
  assert.deepEqual(PHASE1_MENU_SNAPSHOT.installer, PHASE0_BASELINE_MENU_SNAPSHOT.installer);
});

test('Fase 1E Dispatch 8-condition RBAC matrix using production menuAccessRules hides 4 screen/API-rejected menus', () => {
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const extractIds = (perms?: Permission[]) => {
    const permSet = new Set<string>(perms ?? DEFAULT_ROLE_PERMISSIONS.dispatch);
    const ws = resolveSidebarMenuWorkspace(doc, 'dispatch', p => permSet.has(p));
    return {
      ws,
      ids: new Set([
        ...ws.mainMenus.map(m => m.id),
        ...ws.workspaceCategories.flatMap(c => c.submenus.map(s => s.id))
      ])
    };
  };

  assert.equal(DISPATCH_REJECTED_BY_SCREEN_OR_API_PERMISSIONS.length, 4);

  // Default dispatch baseline:
  const base = extractIds();
  assert.equal(base.ids.has('database_management'), false);
  assert.equal(base.ids.has('audit_logs'), false);
  assert.equal(base.ids.has('users'), false);
  assert.equal(base.ids.has('import'), false);
  assert.equal(base.ids.has('login_logs'), false);
  assert.equal(base.ids.has('setup'), true);
  assert.equal(base.ids.has('templates'), true);

  // Condition 1: delete_wo_data -> unlocks database_management (standalone)
  const withDelete = extractIds([...DEFAULT_ROLE_PERMISSIONS.dispatch, 'delete_wo_data']);
  assert.equal(withDelete.ids.has('database_management'), true);
  assert.equal(
    withDelete.ws.workspaceCategories.find(c => c.id === 'database_integrity')?.displayMode,
    'standalone'
  );

  // Conditions 2–5: database_management, view_audit_logs, manage_users, import_data -> ALL stay hidden in sidebar
  for (const rejectedEntry of DISPATCH_REJECTED_BY_SCREEN_OR_API_PERMISSIONS) {
    const withPerm = extractIds([...DEFAULT_ROLE_PERMISSIONS.dispatch, rejectedEntry.permission]);
    assert.equal(
      withPerm.ids.has(rejectedEntry.menuId),
      false,
      `Dispatch with ${rejectedEntry.permission} must hide ${rejectedEntry.menuId} because screen/API rejects dispatch`
    );
  }

  // Conditions 6–7: ui_configuration & system_health -> hub-only (never standalone sidebar items), accessible in SetupHubView
  for (const hubPerm of ['ui_configuration', 'system_health'] as Permission[]) {
    const withHubPerm = extractIds([...DEFAULT_ROLE_PERMISSIONS.dispatch, hubPerm]);
    assert.equal(withHubPerm.ids.has('ui_builder'), false);
    assert.equal(withHubPerm.ids.has('system_health'), false);
    assert.equal(withHubPerm.ids.has('setup'), true);
  }
  assert.equal(
    evaluateRouteAccess('ui_builder', 'dispatch', p => p === 'ui_configuration').allowed,
    true
  );
  assert.equal(
    evaluateRouteAccess('system_health', 'dispatch', p => p === 'system_health').allowed,
    true
  );

  // Condition 8: manage_whatsapp_templates revoked -> templates disappears & system_admin shrinks to 1 item -> standalone!
  const withoutWaTpl = extractIds(
    DEFAULT_ROLE_PERMISSIONS.dispatch.filter(p => p !== 'manage_whatsapp_templates')
  );
  assert.equal(withoutWaTpl.ids.has('templates'), false);
  const sysCatWithoutWa = withoutWaTpl.ws.workspaceCategories.find(c => c.id === 'system_admin');
  assert.ok(sysCatWithoutWa);
  assert.equal(sysCatWithoutWa.displayMode, 'standalone');
  assert.deepEqual(
    sysCatWithoutWa.submenus.map(s => s.id),
    ['setup']
  );

  // Security invariant: login_logs never visible to dispatch
  assert.equal(canAccessSidebarMenuId('login_logs', 'dispatch', () => true), false);
});

test('Fase 1E SSR <Sidebar /> renders canonical 1D labels, role isolation, Leader badges, and dispatch RBAC matrices', () => {
  // 1. SUPER_ADMIN SSR
  const saRender = createProvidersWrapper({ role: 'super_admin', ticketMyRepublicCount: 12 });
  const saHtml = saRender(
    React.createElement(Sidebar, {
      activeTab: 'dashboard',
      onNavigate: () => {},
      sidebarState: 'expanded',
      onChangeState: () => {}
    })
  );
  for (const expectedText of [
    'Menu utama',
    'Ruang kerja',
    'Dashboard Monitoring',
    'Tiket WO',
    'LiveChat',
    'Verifikasi',
    'Import WO',
    'Report WO',
    'Pusat pengaturan',
    'Audit Log &amp; History',
    'Login Log',
    'Absensi &amp; Monitoring Staf',
    'WhatsApp Templates'
  ]) {
    assert.ok(saHtml.includes(expectedText), `Superadmin SSR sidebar missing ${expectedText}`);
  }
  for (const removedLabel of ['UI Builder', 'System Health', 'Management User', 'Management Role']) {
    assert.equal(
      saHtml.includes(removedLabel),
      false,
      `Superadmin SSR sidebar must not expose SetupHub-only label "${removedLabel}"`
    );
  }

  // 2. LEADER SSR: 4 main menus + Dashboard Leader + amber Unsign badge + rose Overdue badge + rose LiveChat badge + NO setup
  const leaderRender = createProvidersWrapper({
    role: 'leader',
    tickets: [
      createLeaderUnassignedTicket('wo_1', 'WO-1001'),
      createLeaderUnassignedTicket('wo_2', 'WO-1002')
    ],
    overdueTotal: 4,
    liveChatUnread: 5
  });
  const leaderHtml = leaderRender(
    React.createElement(Sidebar, {
      activeTab: 'dashboard',
      onNavigate: () => {},
      sidebarState: 'expanded',
      onChangeState: () => {}
    })
  );
  assert.ok(leaderHtml.includes('Dashboard Leader'));
  assert.ok(leaderHtml.includes('Assign WO'));
  assert.ok(leaderHtml.includes('2 Unsign'));
  assert.ok(leaderHtml.includes('Overdue WO'));
  assert.ok(leaderHtml.includes('>4<'));
  assert.ok(leaderHtml.includes('LiveChat'));
  assert.ok(leaderHtml.includes('>5<'));
  assert.equal(leaderHtml.includes('Pusat pengaturan'), false);
  assert.equal(leaderHtml.includes('Tiket WO'), false);

  // 3. INSTALLER SSR: returns empty markup
  const instRender = createProvidersWrapper({ role: 'installer' });
  const instHtml = instRender(
    React.createElement(Sidebar, {
      activeTab: 'installer_dashboard',
      onNavigate: () => {},
      sidebarState: 'expanded',
      onChangeState: () => {}
    })
  );
  assert.equal(instHtml, '');

  // 4. DISPATCH SSR across each individual permission condition
  const dispatchBasePerms = DEFAULT_ROLE_PERMISSIONS.dispatch;
  const dispatchCases: Array<{
    name: string;
    perms: Permission[];
    expectPresent: string[];
    expectAbsent: string[];
  }> = [
    {
      name: 'default dispatch',
      perms: dispatchBasePerms,
      expectPresent: ['Tiket WO', 'Verifikasi', 'Report WO', 'Pusat pengaturan', 'WhatsApp Templates'],
      expectAbsent: ['Database Application', 'Audit Log', 'Import WO', 'Management User', 'Login Log']
    },
    {
      name: 'dispatch + delete_wo_data',
      perms: [...dispatchBasePerms, 'delete_wo_data'],
      expectPresent: ['Database Application', 'data-group-id="database_integrity" data-nav-mode="standalone"'],
      expectAbsent: ['Audit Log', 'Import WO', 'Management User']
    },
    {
      name: 'dispatch + database_management (screen/API mismatch -> hidden)',
      perms: [...dispatchBasePerms, 'database_management'],
      expectPresent: ['Pusat pengaturan'],
      expectAbsent: ['Database Application']
    },
    {
      name: 'dispatch + view_audit_logs (screen/API mismatch -> hidden)',
      perms: [...dispatchBasePerms, 'view_audit_logs'],
      expectPresent: ['Pusat pengaturan'],
      expectAbsent: ['Audit Log &amp; History']
    },
    {
      name: 'dispatch + manage_users (screen/API mismatch -> hidden)',
      perms: [...dispatchBasePerms, 'manage_users'],
      expectPresent: ['Pusat pengaturan'],
      expectAbsent: ['Management User']
    },
    {
      name: 'dispatch + import_data (screen mismatch -> hidden)',
      perms: [...dispatchBasePerms, 'import_data'],
      expectPresent: ['Pusat pengaturan'],
      expectAbsent: ['Import WO']
    },
    {
      name: 'dispatch + ui_configuration (hub-only)',
      perms: [...dispatchBasePerms, 'ui_configuration'],
      expectPresent: ['Pusat pengaturan'],
      expectAbsent: ['UI Builder']
    },
    {
      name: 'dispatch + system_health (hub-only)',
      perms: [...dispatchBasePerms, 'system_health'],
      expectPresent: ['Pusat pengaturan'],
      expectAbsent: ['System Health']
    },
    {
      name: 'dispatch without manage_whatsapp_templates (system_admin shrinks to standalone Pusat pengaturan)',
      perms: dispatchBasePerms.filter(p => p !== 'manage_whatsapp_templates'),
      expectPresent: ['Pusat pengaturan', 'data-group-id="system_admin" data-nav-mode="standalone"'],
      expectAbsent: ['WhatsApp Templates']
    }
  ];

  for (const tc of dispatchCases) {
    const renderFn = createProvidersWrapper({ role: 'dispatch', perms: tc.perms });
    const html = renderFn(
      React.createElement(Sidebar, {
        activeTab: 'tickets',
        onNavigate: () => {},
        sidebarState: 'expanded',
        onChangeState: () => {}
      })
    );
    for (const needle of tc.expectPresent) {
      assert.ok(html.includes(needle), `[${tc.name}] Expected SSR sidebar to include "${needle}"`);
    }
    for (const forbidden of tc.expectAbsent) {
      assert.equal(html.includes(forbidden), false, `[${tc.name}] SSR sidebar must NOT include "${forbidden}"`);
    }
  }
});

test('Fase 1E SSR Route Guards render "Akses Dibatasi" for unauthorized dispatch on #users, #data_sync, #database_sync, #sheets_sync and keep super_admin open', () => {
  const dispatchRender = createProvidersWrapper({
    role: 'dispatch',
    perms: DEFAULT_ROLE_PERMISSIONS.dispatch
  });
  const superAdminRender = createProvidersWrapper({ role: 'super_admin' });

  const renderHubRoute = (renderFn: ReturnType<typeof createProvidersWrapper>, role: UserRole, route: string, perms: string[]) => {
    const permSet = new Set(perms);
    return renderFn(
      React.createElement(GuardedHubRoute, {
        route,
        role,
        hasPermission: (p: Permission) => permSet.has(p),
        renderSetupHub: initialTab => React.createElement(SetupHubView, { initialTab }),
        renderDataSyncHub: initialTab => React.createElement(DataSyncHubView, { initialTab })
      })
    );
  };

  // 1. Dispatch without permission -> MUST show Akses Dibatasi (never fall back to another hub tab)
  for (const route of ['users', 'data_sync', 'database_sync', 'sheets_sync', 'offline_sync']) {
    const dispHtml = renderHubRoute(dispatchRender, 'dispatch', route, DEFAULT_ROLE_PERMISSIONS.dispatch);
    assert.ok(
      dispHtml.includes('data-testid="route-access-restricted"'),
      `Dispatch #${route} must render route-access-restricted`
    );
    assert.ok(
      dispHtml.includes('Akses Dibatasi'),
      `Dispatch #${route} must display "Akses Dibatasi"`
    );
    assert.equal(
      dispHtml.includes('data-testid="data-sync-hub-view"'),
      false,
      `Dispatch #${route} must NOT mount DataSyncHubView`
    );
    assert.equal(
      dispHtml.includes('APP SETTING'),
      false,
      `Dispatch #${route} must NOT fallback into SetupHubView tabs`
    );
  }

  // Also verify dispatch WITH manage_users still renders Akses Dibatasi for #users (screen/API reject dispatch)
  const dispatchWithManageUsers = createProvidersWrapper({
    role: 'dispatch',
    perms: [...DEFAULT_ROLE_PERMISSIONS.dispatch, 'manage_users']
  });
  const dispUsersHtml = renderHubRoute(dispatchWithManageUsers, 'dispatch', 'users', [
    ...DEFAULT_ROLE_PERMISSIONS.dispatch,
    'manage_users'
  ]);
  assert.ok(dispUsersHtml.includes('data-testid="route-access-restricted"'));
  assert.ok(dispUsersHtml.includes('Akses Dibatasi'));

  // 2. Super Admin -> MUST remain open on exact requested hub tab
  const saUsersHtml = renderHubRoute(superAdminRender, 'super_admin', 'users', DEFAULT_ROLE_PERMISSIONS.super_admin);
  assert.equal(saUsersHtml.includes('data-testid="route-access-restricted"'), false);
  assert.ok(saUsersHtml.includes('Pengguna &amp; Akun'));

  const syncRouteToTab = [
    { route: 'data_sync', tab: 'database_sync' },
    { route: 'database_sync', tab: 'database_sync' },
    { route: 'sheets_sync', tab: 'sheets_sync' },
    { route: 'offline_sync', tab: 'offline_sync' }
  ] as const;

  for (const { route, tab } of syncRouteToTab) {
    const saSyncHtml = renderHubRoute(
      superAdminRender,
      'super_admin',
      route,
      DEFAULT_ROLE_PERMISSIONS.super_admin
    );
    assert.equal(saSyncHtml.includes('data-testid="route-access-restricted"'), false);
    assert.ok(saSyncHtml.includes('data-testid="data-sync-hub-view"'));
    assert.ok(
      saSyncHtml.includes(`aria-selected="true" data-testid="data-sync-tab-${tab}"`),
      `Superadmin #${route} must select tab ${tab}`
    );
  }
});

test('Fase 1E 1D label migration, search aliases, SetupHub Kategori Report, and hybrid templates verification', () => {
  // 1. Canonical 1D defaults
  assert.equal(DEFAULT_STANDALONE_MENUS.find(m => m.id === 'tickets')?.label, 'Tiket WO');
  assert.equal(DEFAULT_STANDALONE_MENUS.find(m => m.id === 'contact_centre')?.label, 'LiveChat');
  assert.equal(DEFAULT_STANDALONE_MENUS.find(m => m.id === 'verification_desk')?.label, 'Verifikasi');
  assert.equal(DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'import')?.label, 'Import WO');
  assert.equal(DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'report_data_wo')?.label, 'Report WO');
  assert.equal(DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'setup')?.label, 'Pusat pengaturan');
  assert.equal(resolveMenuDisplayLabel('dashboard', 'Dashboard Monitoring', 'leader'), 'Dashboard Leader');
  assert.equal(resolveMenuDisplayLabel('dashboard', 'Dashboard Monitoring', 'super_admin'), 'Dashboard Monitoring');

  // 2. Header titles match 1D labels + Leader Dashboard Leader
  const headerSrc = readSrc('src/components/layout/Header.tsx');
  assert.match(headerSrc, /tickets:\s*'Tiket WO'/);
  assert.match(headerSrc, /verification_desk:\s*'Verifikasi'/);
  assert.match(headerSrc, /report_data_wo:\s*'Report WO'/);
  assert.match(headerSrc, /import:\s*'Import WO'/);
  assert.match(headerSrc, /contact_centre:\s*'LiveChat'/);
  assert.match(headerSrc, /setup:\s*'Pusat pengaturan'/);
  assert.match(headerSrc, /Dashboard Leader/);

  // 3. Search aliases find consolidated Pusat pengaturan and renamed 1D items
  const setupItem = { id: 'setup', label: 'Pusat pengaturan' };
  for (const term of ['droplist', 'kategori report', 'workflows', 'ui builder', 'users', 'system health', 'app setting']) {
    assert.equal(doesMenuMatchSearch(setupItem, term), true, `Search "${term}" should match Pusat pengaturan`);
  }
  assert.equal(doesMenuMatchSearch({ id: 'tickets', label: 'Tiket WO' }, 'ticket myrepublic'), true);
  assert.equal(doesMenuMatchSearch({ id: 'contact_centre', label: 'LiveChat' }, 'contact centre'), true);

  // 4. Legacy navigation_doc migration upgrades labels idempotently & strips SetupHub-only items
  const legacyDoc: NavigationConfigDoc = {
    categories: DEFAULT_CANONICAL_CATEGORIES.map(c => ({ ...c })),
    standaloneMenus: [
      { id: 'dashboard', label: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'tickets', label: 'Ticket MyRepublic', icon: 'Ticket', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'contact_centre', label: 'Contact Centre', icon: 'MessageSquare', order: 6, visible: true, roles: ['super_admin', 'dispatch', 'leader'] }
    ],
    submenuItems: [
      { id: 'import', label: 'Import Data WO', icon: 'FileSpreadsheet', categoryId: 'work_order_ops', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'report_data_wo', label: 'Report Data WO', icon: 'FileText', categoryId: 'work_order_ops', order: 3, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'setup', label: 'App Setting', icon: 'Sliders', categoryId: 'system_admin', order: 1, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'droplist_management', label: 'Droplist Management', icon: 'ListFilter', categoryId: 'system_admin', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'ui_builder', label: 'UI Builder', icon: 'Layers', categoryId: 'system_admin', order: 3, visible: true, roles: ['super_admin'] },
      { id: 'database_sync', label: 'Monitoring Sinkronisasi', icon: 'RefreshCw', categoryId: 'database_integrity', order: 2, visible: true, roles: ['super_admin'] }
    ],
    accordionSettings: { allowMultipleOpenGroups: true },
    navigationVersion: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'LegacyUser'
  };

  const normalizedDoc = normalizeNavigationDoc(legacyDoc);
  assert.equal(normalizedDoc.standaloneMenus.find(m => m.id === 'tickets')?.label, 'Tiket WO');
  assert.equal(normalizedDoc.standaloneMenus.find(m => m.id === 'contact_centre')?.label, 'LiveChat');
  assert.equal(normalizedDoc.standaloneMenus.find(m => m.id === 'verification_desk')?.label, 'Verifikasi');
  assert.equal(normalizedDoc.submenuItems.find(s => s.id === 'import')?.label, 'Import WO');
  assert.equal(normalizedDoc.submenuItems.find(s => s.id === 'report_data_wo')?.label, 'Report WO');
  assert.equal(normalizedDoc.submenuItems.find(s => s.id === 'setup')?.label, 'Pusat pengaturan');
  assert.equal(normalizedDoc.submenuItems.some(s => s.id === 'droplist_management'), false);
  assert.equal(normalizedDoc.submenuItems.some(s => s.id === 'ui_builder'), false);
  assert.ok(normalizedDoc.submenuItems.some(s => s.id === 'data_sync'));
  assert.deepEqual(normalizeNavigationDoc(normalizedDoc), normalizedDoc);

  // Legacy navigation_config also migrates idempotently
  const legacyCfg = {
    ...DEFAULT_NAVIGATION_CONFIG,
    standaloneMenus: DEFAULT_NAVIGATION_CONFIG.standaloneMenus.map(m =>
      m.id === 'tickets' ? { ...m, name: 'Ticket MyRepublic' } : m
    ),
    submenuItems: [
      ...DEFAULT_NAVIGATION_CONFIG.submenuItems.map(s =>
        s.id === 'setup' ? { ...s, name: 'App Setting' } : s
      ),
      {
        id: 'workflows',
        name: 'Workflows',
        icon: 'GitBranch',
        categoryId: 'system_admin',
        order: 9,
        visible: true,
        roles: ['super_admin', 'dispatch']
      }
    ]
  };
  const normalizedCfg = normalizeNavigationConfig(legacyCfg);
  assert.equal(normalizedCfg.standaloneMenus.find(m => m.id === 'tickets')?.name, 'Tiket WO');
  assert.equal(normalizedCfg.submenuItems.find(s => s.id === 'setup')?.name, 'Pusat pengaturan');
  assert.equal(normalizedCfg.submenuItems.some(s => s.id === 'workflows'), false);
  assert.deepEqual(normalizeNavigationConfig(normalizedCfg), normalizedCfg);

  // 5. Verify SetupHubView droplist tab name = "Kategori Report" & templates hybrid status (standalone TemplateBuilder + whatsapp tab in SetupHubView)
  const setupHubSrc = readSrc('src/components/setup/SetupHubView.tsx');
  assert.match(setupHubSrc, /key:\s*'droplists'[\s\S]*?label:\s*'Kategori Report'/);
  assert.match(setupHubSrc, /key:\s*'whatsapp'[\s\S]*?TemplateBuilder/);
  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /case\s+'templates':[\s\S]*?<TemplateBuilder\s*\/>/);

  // 6. Verify realtime sync indicator still allows data_sync & legacy aliases
  assert.equal(isSyncIndicatorAllowedOnTab('data_sync'), true);
  assert.equal(isSyncIndicatorAllowedOnTab('database_sync'), true);
  assert.equal(isSyncIndicatorAllowedOnTab('offline_sync'), true);
});
