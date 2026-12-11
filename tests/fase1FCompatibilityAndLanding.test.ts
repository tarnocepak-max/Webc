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
import { DEFAULT_ROLE_PERMISSIONS, type Permission } from '../src/services/authService.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import {
  PRODUCT_OWNER_RBAC_FINDINGS,
  resolveSidebarMenuWorkspace
} from '../src/utils/menuAccessRules.ts';
import {
  INSTALLER_ALLOWED_LANDING_TABS,
  clearLoginNavigationState,
  resolvePostLoginLandingTab,
  resolveSessionTabOnMount,
  type StorageLike
} from '../src/utils/loginLanding.ts';
import {
  GuardedHubRoute,
  evaluateRouteAccess,
  getRoleSafeHomeTab
} from '../src/utils/routeAccessGuard.tsx';
import { Header } from '../src/components/layout/Header.tsx';
import { SetupHubView } from '../src/components/setup/SetupHubView.tsx';
import { DataSyncHubView } from '../src/components/database/DataSyncHubView.tsx';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { AnimationProvider } from '../src/context/AnimationContext.tsx';
import { MoraJawsSoundProvider } from '../src/context/SoundContext.tsx';
import type { NavigationConfigDoc, User, UserRole } from '../src/types/index.ts';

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

function renderWithProviders(
  element: React.ReactElement,
  role: UserRole,
  perms: Permission[] = DEFAULT_ROLE_PERMISSIONS[role] || []
): string {
  const permSet = new Set<string>(perms);
  const user = createMockUser(role);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [{ id: 'ctr_fm_01', name: 'PT Fiberindo Mitra' }],
    contractorsList: [{ id: 'ctr_fm_01', name: 'PT Fiberindo Mitra' }],
    coverageAreas: [{ id: 'area_1', name: 'Jakarta Selatan' }],
    areasList: [{ id: 'area_1', name: 'Jakarta Selatan' }],
    headerMappings: [],
    rootCauseCategories: [
      { id: 'rc_1', category: 'Kendala Pelanggan', isActive: true, items: ['Rumah Kosong'] }
    ],
    tickets: [],
    scopedTickets: [],
    templates: [
      {
        id: 'tpl_1',
        name: 'Konfirmasi IKR',
        description: 'Konfirmasi jadwal teknisi',
        category: 'Konfirmasi',
        messageBody: 'Halo {{customerName}}, WO {{woNumber}} terjadwal.',
        availableVariables: ['customerName', 'woNumber'],
        isDefault: true,
        active: true,
        editableByRole: ['super_admin', 'dispatch'],
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
        createdBy: 'System',
        updatedBy: 'System'
      }
    ],
    waTemplates: [],
    workflows: [],
    overdueTickets: [],
    ticketMessages: [],
    hierarchicalStatuses: [],
    staffLeaveRequests: [],
    overdueSummary: {
      totalOverdue: 0,
      criticalCount: 0,
      highCount: 0,
      warningCount: 0,
      overdueTickets: []
    },
    todayWIB: '2026-12-11',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: Permission) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, [role]: perms },
    totalLiveChatUnreadCount: 0,
    ticketMyRepublicCount: 0,
    databaseStatus: 'connected',
    syncStatus: 'idle',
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
    staffAttendanceRecords: []
  };

  const mockUiConfigValue: any = {
    isMobileView: false,
    config: DEFAULT_UI_CONFIG,
    setSidebarState: () => {},
    displayMode: 'desktop',
    canSwitchDisplayMode: false,
    setDisplayMode: () => {},
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings,
    lastCloudSyncTime: '2026-12-11T01:00:00.000Z'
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

test('Item 1: Four context files revert raw createContext exports back to Phase 0 encapsulation', () => {
  const checks: Array<{ file: string; unexportedDecl: RegExp; forbiddenExport: RegExp }> = [
    {
      file: 'src/context/ToastContext.tsx',
      unexportedDecl: /^const ToastContext = createContext/m,
      forbiddenExport: /export const ToastContext\b/
    },
    {
      file: 'src/context/AnimationContext.tsx',
      unexportedDecl: /^const AnimationContext = createContext/m,
      forbiddenExport: /export const AnimationContext\b/
    },
    {
      file: 'src/context/SoundContext.tsx',
      unexportedDecl: /^const SoundContext = createContext/m,
      forbiddenExport: /export const SoundContext\b/
    },
    {
      file: 'src/context/OfflineSyncContext.tsx',
      unexportedDecl: /^const OfflineSyncContext = createContext/m,
      forbiddenExport: /export const OfflineSyncContext\b/
    }
  ];

  for (const c of checks) {
    const src = readSrc(c.file);
    assert.match(src, c.unexportedDecl, `${c.file} must keep its context object internal (const)`);
    assert.doesNotMatch(src, c.forbiddenExport, `${c.file} must NOT export raw context object`);
  }
});

test('Item 2 (1A): Post-login landing, login cleanup (hash + morajaws_active_tab_*), and refresh preservation across all 4 roles', () => {
  // 1. Landing tabs per role
  assert.equal(resolvePostLoginLandingTab('super_admin'), 'dashboard');
  assert.equal(resolvePostLoginLandingTab('dispatch'), 'dashboard');
  assert.equal(resolvePostLoginLandingTab('leader'), 'dashboard');
  assert.equal(resolvePostLoginLandingTab('installer'), 'installer_dashboard');

  for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
    assert.equal(getRoleSafeHomeTab(role), resolvePostLoginLandingTab(role));
  }

  // 2. Leader landing on 'dashboard' renders Dashboard Leader (StitchLeaderCommandHub + Header title)
  const dashboardOverviewSrc = readSrc('src/components/dashboard/DashboardOverview.tsx');
  assert.match(
    dashboardOverviewSrc,
    /if\s*\(currentUser\?\.role\s*===\s*'leader'\)\s*\{\s*return\s*\(\s*<StitchLeaderCommandHub/,
    'DashboardOverview must render StitchLeaderCommandHub when role === leader'
  );
  const leaderHeaderHtml = renderWithProviders(
    React.createElement(Header, { activeTab: 'dashboard', onNavigate: () => {} }),
    'leader'
  );
  assert.ok(
    leaderHeaderHtml.includes('Dashboard Leader'),
    'Header for leader on dashboard must display Dashboard Leader'
  );

  // 3. Login clears URL hash and all morajaws_active_tab_* localStorage keys while preserving session/auth keys
  const store = new Map<string, string>([
    ['morajaws_active_tab_usr_1', 'tickets'],
    ['morajaws_active_tab_leader_1', 'wo_assignment'],
    ['morajaws_logged_in', 'true'],
    ['morajaws_auth_session', '{"id":"usr_1"}']
  ]);
  const storageStub: StorageLike = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    }
  };
  let replacedUrl: string | URL | null | undefined;
  const locationStub = { pathname: '/app', search: '?v=1', hash: '#users' };
  const historyStub = {
    replaceState(_data: unknown, _unused: string, url?: string | URL | null) {
      replacedUrl = url;
    }
  };

  const removed = clearLoginNavigationState({
    storage: storageStub,
    locationObj: locationStub,
    historyObj: historyStub
  });
  assert.deepEqual(removed.sort(), ['morajaws_active_tab_leader_1', 'morajaws_active_tab_usr_1']);
  assert.equal(store.has('morajaws_active_tab_usr_1'), false);
  assert.equal(store.has('morajaws_active_tab_leader_1'), false);
  assert.equal(store.get('morajaws_logged_in'), 'true');
  assert.equal(store.get('morajaws_auth_session'), '{"id":"usr_1"}');
  assert.equal(replacedUrl, '/app?v=1');

  // Verify AppContext & App.tsx call clearLoginNavigationState at login (not on refresh)
  const appCtxSrc = readSrc('src/context/AppContext.tsx');
  assert.match(appCtxSrc, /clearLoginNavigationState\(\)/);
  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /clearLoginNavigationState\(\);\s*navigateTo\(resolvePostLoginLandingTab\(role\)\)/);
  assert.match(appSrc, /prevIsLoggedInRef/);
  assert.match(appSrc, /resolveSessionTabOnMount\(/);

  // 4. Refresh while already logged in restores last active tab across all 4 roles
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'super_admin', hash: '#import', savedTab: 'tickets' }),
    'import'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'super_admin', hash: '', savedTab: 'report_data_wo' }),
    'report_data_wo'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'dispatch', hash: '#verification_desk', savedTab: 'dashboard' }),
    'verification_desk'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'dispatch', hash: '', savedTab: 'tickets' }),
    'tickets'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'leader', hash: '#reassign_wo', savedTab: 'dashboard' }),
    'reassign_wo'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'leader', hash: '', savedTab: 'sla_monitoring' }),
    'sla_monitoring'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'installer', hash: '#installer_tasks', savedTab: 'installer_dashboard' }),
    'installer_tasks'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'installer', hash: '', savedTab: 'installer_whatsapp' }),
    'installer_whatsapp'
  );
  // Installer cannot restore disallowed staff route on refresh
  assert.equal(
    resolveSessionTabOnMount({
      isLoggedIn: true,
      role: 'installer',
      hash: '#setup',
      savedTab: 'tickets',
      installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
    }),
    'installer_dashboard'
  );
  // Removed schedule menu falls back safely on refresh
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'super_admin', hash: '#schedule', savedTab: '' }),
    'dashboard'
  );
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'leader', hash: '#schedule_calendar', savedTab: '' }),
    'dashboard'
  );
});

test('Item 3: WhatsApp templates removed from sidebar for all roles while #templates opens SetupHub tab "whatsapp" (TemplateBuilder)', () => {
  // 1. Defaults & layouts contain zero 'templates' sidebar entries
  assert.equal(DEFAULT_SUBMENU_ITEMS.some(s => s.id === 'templates'), false);
  assert.equal(DEFAULT_NAVIGATION_CONFIG.submenuItems.some(s => s.id === 'templates'), false);
  assert.equal(ROLE_NAVIGATION_LAYOUTS.super_admin.groups.some(g => g.menuIds.includes('templates')), false);
  assert.equal(ROLE_NAVIGATION_LAYOUTS.dispatch.groups.some(g => g.menuIds.includes('templates')), false);

  // Even if DB doc still contains legacy 'templates', sidebar workspace strips it and dispatch system_admin becomes standalone
  const docWithTemplates: NavigationConfigDoc = {
    categories: DEFAULT_CANONICAL_CATEGORIES.map(c => ({ ...c })),
    standaloneMenus: DEFAULT_STANDALONE_MENUS.map(m => ({ ...m })),
    submenuItems: [
      ...DEFAULT_SUBMENU_ITEMS.map(s => ({ ...s })),
      {
        id: 'templates',
        label: 'WhatsApp Templates',
        icon: 'MessageSquare',
        categoryId: 'system_admin',
        order: 9,
        visible: true,
        roles: ['super_admin', 'dispatch']
      }
    ],
    accordionSettings: { allowMultipleOpenGroups: true },
    navigationVersion: 2,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'Test'
  };

  for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
    const ws = resolveSidebarMenuWorkspace(docWithTemplates, role, () => true);
    const allIds = [
      ...ws.mainMenus.map(m => m.id),
      ...ws.workspaceCategories.flatMap(g => g.submenus.map(s => s.id))
    ];
    assert.equal(allIds.includes('templates'), false, `${role} sidebar must never include templates`);
  }

  const dispatchWs = resolveSidebarMenuWorkspace(
    docWithTemplates,
    'dispatch',
    p => p === 'manage_whatsapp_templates'
  );
  const dispatchSysCat = dispatchWs.workspaceCategories.find(c => c.id === 'system_admin');
  assert.ok(dispatchSysCat);
  assert.equal(dispatchSysCat.displayMode, 'standalone');
  assert.deepEqual(dispatchSysCat.submenus.map(s => s.id), ['setup']);

  // 2. #templates alias opens SetupHub tab 'whatsapp' rendering the same TemplateBuilder component
  const renderTemplatesRoute = (role: UserRole, perms: Permission[]) => {
    const permSet = new Set(perms);
    return renderWithProviders(
      React.createElement(GuardedHubRoute, {
        route: 'templates',
        role,
        hasPermission: p => permSet.has(p),
        renderSetupHub: initialTab => React.createElement(SetupHubView, { initialTab }),
        renderDataSyncHub: initialTab => React.createElement(DataSyncHubView, { initialTab })
      }),
      role,
      perms
    );
  };

  const saTemplatesHtml = renderTemplatesRoute('super_admin', DEFAULT_ROLE_PERMISSIONS.super_admin);
  assert.equal(saTemplatesHtml.includes('data-testid="route-access-restricted"'), false);
  assert.ok(saTemplatesHtml.includes('WhatsApp Template Builder'));
  assert.ok(saTemplatesHtml.includes('Konfirmasi IKR'));

  const dispatchAllowedHtml = renderTemplatesRoute('dispatch', [
    ...DEFAULT_ROLE_PERMISSIONS.dispatch.filter(p => p !== 'manage_whatsapp_templates'),
    'manage_whatsapp_templates'
  ]);
  assert.equal(dispatchAllowedHtml.includes('data-testid="route-access-restricted"'), false);
  assert.ok(dispatchAllowedHtml.includes('WhatsApp Template Builder'));

  const dispatchDeniedHtml = renderTemplatesRoute(
    'dispatch',
    DEFAULT_ROLE_PERMISSIONS.dispatch.filter(p => p !== 'manage_whatsapp_templates')
  );
  assert.ok(dispatchDeniedHtml.includes('data-testid="route-access-restricted"'));
  assert.ok(dispatchDeniedHtml.includes('Akses Dibatasi'));
  assert.equal(dispatchDeniedHtml.includes('WhatsApp Template Builder'), false);

  for (const deniedRole of ['leader', 'installer'] as const) {
    const html = renderTemplatesRoute(deniedRole, DEFAULT_ROLE_PERMISSIONS[deniedRole]);
    assert.ok(html.includes('data-testid="route-access-restricted"'), `${deniedRole} #templates must show Akses Dibatasi`);
    assert.ok(html.includes('Akses Dibatasi'));
  }
});

test('Item 4a: Legacy DB navigation config (old IDs, old labels, duplicates) sanitizes to canonical deduplicated menus', () => {
  const legacyDbDoc: NavigationConfigDoc = {
    categories: [
      { id: 'contractor_area', name: 'Contractor Area', icon: 'Truck', order: 1, isActive: true, mode: 'accordion', allowMultipleOpen: true },
      { id: 'installer', name: 'Installer Area', icon: 'Wrench', order: 2, isActive: true, mode: 'accordion', allowMultipleOpen: true },
      { id: 'menu_tambahan', name: 'Menu Tambahan', icon: 'FolderTree', order: 3, isActive: true, mode: 'accordion', allowMultipleOpen: true },
      { id: 'app_setting', name: 'App Setting', icon: 'Sliders', order: 4, isActive: true, mode: 'accordion', allowMultipleOpen: true },
      ...DEFAULT_CANONICAL_CATEGORIES.map(c => ({ ...c }))
    ],
    standaloneMenus: [
      { id: 'dashboard', label: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'wo_management', label: 'Work Order Management', icon: 'Ticket', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'tickets', label: 'Ticket MyRepublic', icon: 'Ticket', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'contact_centre', label: 'Contact Centre', icon: 'MessageSquare', order: 3, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'import_excel', label: 'Import Excel', icon: 'FileSpreadsheet', order: 4, visible: true, roles: ['super_admin'] },
      { id: 'rekap_laporan', label: 'Rekap Laporan', icon: 'BarChart3', order: 5, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'data_deletion', label: 'Hapus Data', icon: 'Trash2', order: 6, visible: true, roles: ['super_admin'] },
      { id: 'database_sync', label: 'Monitoring Sinkronisasi', icon: 'RefreshCw', order: 7, visible: true, roles: ['super_admin'] },
      { id: 'offline_sync', label: 'Offline Sync Engine', icon: 'RefreshCw', order: 8, visible: true, roles: ['super_admin'] },
      { id: 'sheets_sync', label: 'Google Sheets Sync', icon: 'FileSpreadsheet', order: 9, visible: true, roles: ['super_admin'] },
      { id: 'users', label: 'Management User', icon: 'Users', order: 10, visible: true, roles: ['super_admin'] },
      { id: 'templates', label: 'WhatsApp Templates', icon: 'MessageSquare', order: 11, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'installer_portal', label: 'Portal Installer', icon: 'Wrench', order: 12, visible: true, roles: ['installer'] },
      { id: 'schedule', label: 'Schedule', icon: 'Calendar', order: 13, visible: true, roles: ['super_admin'] }
    ],
    submenuItems: [
      { id: 'verification_desk', label: 'Antrean Verifikasi', icon: 'Inbox', categoryId: 'work_order_ops', order: 1, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'import_excel', label: 'Import Excel', icon: 'FileSpreadsheet', categoryId: 'menu_tambahan', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'import', label: 'Import Data WO', icon: 'FileSpreadsheet', categoryId: 'work_order_ops', order: 2, visible: true, roles: ['super_admin'] },
      { id: 'report_data_wo', label: 'Report Data WO', icon: 'FileText', categoryId: 'reports_analytics', order: 1, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'rekap_laporan', label: 'Rekap Laporan', icon: 'BarChart3', categoryId: 'contractor_area', order: 3, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'contractor_recap', label: 'Rekap Total WO', icon: 'BarChart3', categoryId: 'contractor_field_ops', order: 6, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'data_deletion', label: 'Hapus Data', icon: 'Trash2', categoryId: 'app_setting', order: 1, visible: true, roles: ['super_admin'] },
      { id: 'database_management', label: 'Data Deletion', icon: 'Database', categoryId: 'database_integrity', order: 1, visible: true, roles: ['super_admin'] },
      { id: 'database_sync', label: 'Monitoring Sinkronisasi', icon: 'RefreshCw', categoryId: 'database_integrity', order: 2, visible: true, roles: ['super_admin'] },
      { id: 'offline_sync', label: 'Offline Sync Engine', icon: 'RefreshCw', categoryId: 'database_integrity', order: 3, visible: true, roles: ['super_admin'] },
      { id: 'sheets_sync', label: 'Google Sheets Sync', icon: 'FileSpreadsheet', categoryId: 'database_integrity', order: 4, visible: true, roles: ['super_admin'] },
      { id: 'setup', label: 'App Setting', icon: 'Sliders', categoryId: 'system_admin', order: 1, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'users', label: 'Management User', icon: 'Users', categoryId: 'system_admin', order: 2, visible: true, roles: ['super_admin'] },
      { id: 'templates', label: 'WhatsApp Templates', icon: 'MessageSquare', categoryId: 'system_admin', order: 3, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'installer_portal', label: 'Tugas Saya', icon: 'Wrench', categoryId: 'installer', order: 1, visible: true, roles: ['installer'] }
    ],
    accordionSettings: { allowMultipleOpenGroups: true },
    navigationVersion: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'LegacyMigration'
  };

  const doc = normalizeNavigationDoc(legacyDbDoc);
  const standaloneIds = doc.standaloneMenus.map(m => m.id);
  const submenuIds = doc.submenuItems.map(s => s.id);

  // Zero duplicates across standalone & submenu
  assert.equal(new Set(standaloneIds).size, standaloneIds.length, 'standaloneMenus must have no duplicate IDs');
  assert.equal(new Set(submenuIds).size, submenuIds.length, 'submenuItems must have no duplicate IDs');
  for (const id of standaloneIds) {
    assert.equal(submenuIds.includes(id), false, `Menu ${id} cannot exist in both standaloneMenus and submenuItems`);
  }

  // Old IDs removed & consolidated cleanly
  for (const removedId of [
    'database_sync',
    'offline_sync',
    'sheets_sync',
    'users',
    'templates',
    'import_excel',
    'wo_management',
    'rekap_laporan',
    'data_deletion',
    'installer_portal',
    'schedule'
  ]) {
    assert.equal(standaloneIds.includes(removedId), false, `Legacy ID ${removedId} must not remain in standaloneMenus`);
    assert.equal(submenuIds.includes(removedId), false, `Legacy ID ${removedId} must not remain in submenuItems`);
  }

  // Canonical IDs & upgraded labels present
  assert.equal(doc.standaloneMenus.find(m => m.id === 'tickets')?.label, 'Tiket WO');
  assert.equal(doc.standaloneMenus.find(m => m.id === 'contact_centre')?.label, 'LiveChat');
  assert.equal(doc.standaloneMenus.find(m => m.id === 'verification_desk')?.label, 'Verifikasi');
  assert.equal(doc.submenuItems.find(s => s.id === 'import')?.label, 'Import WO');
  assert.equal(doc.submenuItems.find(s => s.id === 'report_data_wo')?.label, 'Report WO');
  assert.equal(doc.submenuItems.find(s => s.id === 'contractor_recap')?.label, 'Rekap Total WO per Kontraktor');
  assert.equal(doc.submenuItems.find(s => s.id === 'database_management')?.label, 'Database Application');
  assert.equal(doc.submenuItems.find(s => s.id === 'data_sync')?.label, 'Sinkronisasi data');
  assert.equal(doc.submenuItems.find(s => s.id === 'setup')?.label, 'Pusat pengaturan');

  // Strict idempotency
  assert.deepEqual(normalizeNavigationDoc(doc), doc);

  // navigationService.normalizeNavigationConfig produces identical legacy compatibility cleanup
  const legacyNavConfig = {
    categories: DEFAULT_NAVIGATION_CONFIG.categories,
    standaloneMenus: legacyDbDoc.standaloneMenus.map(m => ({ ...m, name: m.label })),
    submenuItems: legacyDbDoc.submenuItems.map(s => ({ ...s, name: s.label })),
    accordionSettings: DEFAULT_NAVIGATION_CONFIG.accordionSettings
  };
  const cfg = normalizeNavigationConfig(legacyNavConfig);
  const cfgStandaloneIds = cfg.standaloneMenus.map(m => m.id);
  const cfgSubmenuIds = cfg.submenuItems.map(s => s.id);
  assert.equal(new Set(cfgStandaloneIds).size, cfgStandaloneIds.length);
  assert.equal(new Set(cfgSubmenuIds).size, cfgSubmenuIds.length);
  for (const removedId of [
    'database_sync',
    'offline_sync',
    'sheets_sync',
    'users',
    'templates',
    'import_excel',
    'wo_management',
    'rekap_laporan',
    'data_deletion',
    'installer_portal'
  ]) {
    assert.equal(cfgStandaloneIds.includes(removedId), false);
    assert.equal(cfgSubmenuIds.includes(removedId), false);
  }
  assert.equal(cfg.standaloneMenus.find(m => m.id === 'tickets')?.name, 'Tiket WO');
  assert.equal(cfg.submenuItems.find(s => s.id === 'import')?.name, 'Import WO');
  assert.equal(cfg.submenuItems.find(s => s.id === 'contractor_recap')?.name, 'Rekap Total WO per Kontraktor');
  assert.equal(cfg.submenuItems.find(s => s.id === 'database_management')?.name, 'Database Application');
  assert.equal(cfg.submenuItems.find(s => s.id === 'data_sync')?.name, 'Sinkronisasi data');
  assert.equal(cfg.submenuItems.find(s => s.id === 'setup')?.name, 'Pusat pengaturan');
  assert.deepEqual(normalizeNavigationConfig(cfg), cfg);
});

test('Item 4b: Every legacy alias route opens its target destination or shows Akses Dibatasi according to permissions', () => {
  const noPerm = () => false;
  const allPerms = () => true;

  // DataSync hub aliases -> only super_admin
  for (const [route, expectedTab] of [
    ['data_sync', 'database_sync'],
    ['database_sync', 'database_sync'],
    ['sheets_sync', 'sheets_sync'],
    ['offline_sync', 'offline_sync']
  ] as const) {
    const sa = evaluateRouteAccess(route, 'super_admin', allPerms);
    assert.deepEqual({ allowed: sa.allowed, hub: sa.hub, initialTab: sa.initialTab }, { allowed: true, hub: 'data_sync', initialTab: expectedTab });
    for (const r of ['dispatch', 'leader', 'installer'] as const) {
      const denied = evaluateRouteAccess(route, r, allPerms);
      assert.equal(denied.allowed, false, `${r} must be denied on #${route}`);
      assert.match(denied.restrictedTitle || '', /Akses Dibatasi/);
    }
  }

  // SetupHub aliases -> super_admin & permitted dispatch; denied roles get Akses Dibatasi
  const setupAliasCases: Array<{
    route: string;
    expectedTab: string;
    dispatchPerm: Permission | 'always' | 'never';
  }> = [
    { route: 'setup', expectedTab: 'app_config', dispatchPerm: 'always' },
    { route: 'settings', expectedTab: 'app_config', dispatchPerm: 'never' },
    { route: 'nav_config', expectedTab: 'nav_config', dispatchPerm: 'never' },
    { route: 'users', expectedTab: 'users', dispatchPerm: 'never' },
    { route: 'management_role', expectedTab: 'roles', dispatchPerm: 'never' },
    { route: 'email_notifications', expectedTab: 'email_notifications', dispatchPerm: 'never' },
    { route: 'ui_builder', expectedTab: 'ui_builder', dispatchPerm: 'ui_configuration' },
    { route: 'system_health', expectedTab: 'health_logs', dispatchPerm: 'system_health' },
    { route: 'workflows', expectedTab: 'workflows', dispatchPerm: 'always' },
    { route: 'sound_settings', expectedTab: 'sound', dispatchPerm: 'always' },
    { route: 'droplist_management', expectedTab: 'droplists', dispatchPerm: 'setting_droplist' },
    { route: 'setting_droplist', expectedTab: 'droplists', dispatchPerm: 'setting_droplist' },
    { route: 'templates', expectedTab: 'whatsapp', dispatchPerm: 'manage_whatsapp_templates' }
  ];

  for (const tc of setupAliasCases) {
    const sa = evaluateRouteAccess(tc.route, 'super_admin', allPerms);
    assert.equal(sa.allowed, true, `super_admin must access #${tc.route}`);
    assert.equal(sa.hub, 'setup');
    assert.equal(sa.initialTab, tc.expectedTab);

    if (tc.dispatchPerm === 'always') {
      const disp = evaluateRouteAccess(tc.route, 'dispatch', noPerm);
      assert.equal(disp.allowed, true, `dispatch must access #${tc.route}`);
      assert.equal(disp.hub, 'setup');
      assert.equal(disp.initialTab, tc.route === 'setup' ? 'workflows' : tc.expectedTab);
    } else if (tc.dispatchPerm === 'never') {
      const disp = evaluateRouteAccess(tc.route, 'dispatch', allPerms);
      assert.equal(disp.allowed, false, `dispatch must be denied on #${tc.route}`);
      assert.match(disp.restrictedTitle || '', /Akses Dibatasi/);
    } else {
      const permNeeded = tc.dispatchPerm;
      const dispAllowed = evaluateRouteAccess(tc.route, 'dispatch', p => p === permNeeded);
      assert.equal(dispAllowed.allowed, true);
      assert.equal(dispAllowed.initialTab, tc.expectedTab);

      const dispDenied = evaluateRouteAccess(tc.route, 'dispatch', noPerm);
      assert.equal(dispDenied.allowed, false);
      assert.match(dispDenied.restrictedTitle || '', /Akses Dibatasi/);
    }

    for (const r of ['leader', 'installer'] as const) {
      const denied = evaluateRouteAccess(tc.route, r, allPerms);
      assert.equal(denied.allowed, false, `${r} must be denied on #${tc.route}`);
      assert.match(denied.restrictedTitle || '', /Akses Dibatasi/);
    }
  }

  // Standalone / legacy operation route aliases
  assert.equal(evaluateRouteAccess('wo_management', 'super_admin', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('wo_management', 'dispatch', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('wo_management', 'leader', allPerms).allowed, false);
  assert.equal(evaluateRouteAccess('wo_management', 'installer', allPerms).allowed, false);

  assert.equal(evaluateRouteAccess('import_excel', 'super_admin', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('import_excel', 'dispatch', allPerms).allowed, false);

  assert.equal(evaluateRouteAccess('rekap_laporan', 'super_admin', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('rekap_laporan', 'dispatch', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('rekap_laporan', 'leader', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('rekap_laporan', 'installer', allPerms).allowed, false);

  assert.equal(evaluateRouteAccess('contractors', 'super_admin', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('contractors', 'dispatch', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('contractors', 'leader', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('contractors', 'installer', allPerms).allowed, false);

  assert.equal(evaluateRouteAccess('data_deletion', 'super_admin', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('data_deletion', 'dispatch', p => p === 'delete_wo_data').allowed, true);
  assert.equal(evaluateRouteAccess('data_deletion', 'dispatch', noPerm).allowed, false);
  assert.equal(evaluateRouteAccess('data_deletion', 'leader', allPerms).allowed, false);

  assert.equal(evaluateRouteAccess('installer_portal', 'super_admin', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('installer_portal', 'installer', noPerm).allowed, true);
  assert.equal(evaluateRouteAccess('installer_portal', 'dispatch', allPerms).allowed, false);
  assert.equal(evaluateRouteAccess('installer_portal', 'leader', allPerms).allowed, false);

  assert.equal(evaluateRouteAccess('schedule', 'super_admin', allPerms).allowed, false);
  assert.equal(evaluateRouteAccess('schedule_calendar', 'dispatch', allPerms).allowed, false);

  // Verify App.tsx switches route aliases cleanly into guarded targets
  const appSrc = readSrc('src/App.tsx');
  assert.ok(/case 'tickets':[\s\S]*?case 'wo_management':[\s\S]*?evaluateRouteAccess\(activeTab/.test(appSrc), 'App.tsx must guard tickets/wo_management');
  assert.ok(/case 'import':[\s\S]*?case 'import_excel':/.test(appSrc), 'App.tsx must handle import/import_excel');
  assert.ok(/case 'contractor_recap':[\s\S]*?case 'rekap_laporan':/.test(appSrc), 'App.tsx must handle contractor_recap/rekap_laporan');
  assert.ok(/case 'database_management':[\s\S]*?case 'data_deletion':/.test(appSrc), 'App.tsx must handle database_management/data_deletion');
  assert.ok(/case 'installer_portal':[\s\S]*?case 'installer_tasks':/.test(appSrc), 'App.tsx must handle installer_portal/installer_tasks');
});

test('Item 7: Product Owner RBAC finding for droplists (Kategori Report) is recorded without altering dispatch tab or /api/config/global behavior', () => {
  const finding = PRODUCT_OWNER_RBAC_FINDINGS.find(
    f => f.id === 'droplists_dispatch_read_vs_global_post_403'
  );
  assert.ok(finding, 'RBAC finding must be recorded in menuAccessRules.ts');
  assert.equal(finding.actionStatus, 'reported_for_po_decision_do_not_fix');

  // Verify existing behavior preserved (not fixed):
  // 1) dispatch still opens SetupHubView droplists ("Kategori Report")
  const dispatchSetupHtml = renderWithProviders(
    React.createElement(SetupHubView, { initialTab: 'droplists' }),
    'dispatch'
  );
  assert.ok(dispatchSetupHtml.includes('Kategori Report'));

  // 2) server.ts /api/config/global POST still enforces requireSuperAdmin
  const serverSrc = readSrc('server.ts');
  assert.ok(
    /app\.post\(['"]\/api\/config\/global['"],\s*(?:requireAuth,\s*)?requireSuperAdmin,/.test(serverSrc),
    'POST /api/config/global must still enforce requireSuperAdmin'
  );
});
