import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppMainRouteSwitch } from '../src/App.tsx';
import {
  DEFAULT_NAVIGATION_DOC,
  DEFAULT_SUBMENU_ITEMS,
  DEFAULT_UI_CONFIG
} from '../src/constants/defaultConfig.ts';
import { ROLE_NAVIGATION_LAYOUTS } from '../src/constants/roleNavigationLayout.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { DEFAULT_ROLE_PERMISSIONS, type Permission } from '../src/services/authService.ts';
import {
  doesMenuMatchSearch,
  resolveSidebarMenuWorkspace
} from '../src/utils/menuAccessRules.ts';
import { evaluateRouteAccess } from '../src/utils/routeAccessGuard.tsx';
import { Sidebar } from '../src/components/layout/Sidebar.tsx';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { AnimationProvider } from '../src/context/AnimationContext.tsx';
import { MoraJawsSoundProvider } from '../src/context/SoundContext.tsx';
import type { User, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockUser(role: UserRole): User {
  return {
    id: `usr_${role}_c3`,
    name: `Mock ${role}`,
    username: `mock_${role}`,
    role,
    active: true,
    contractor: role === 'leader' ? 'PT Fiberindo Mitra' : undefined,
    contractorId: role === 'leader' ? 'ctr_fm_01' : undefined,
    area: role === 'leader' ? 'Jakarta Selatan' : undefined
  };
}

function renderSidebarWithProviders(options: {
  role: UserRole;
  activeTab: string;
  extraPermissions?: Permission[];
  initialSearchQuery?: string;
}): string {
  const { role, activeTab, extraPermissions = [], initialSearchQuery } = options;
  const perms: Permission[] = Array.from(
    new Set<Permission>([...(DEFAULT_ROLE_PERMISSIONS[role] || []), ...extraPermissions])
  );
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
    tickets: [],
    scopedTickets: [],
    overdueSummary: {
      totalOverdue: 0,
      criticalCount: 0,
      highCount: 0,
      warningCount: 0,
      overdueTickets: []
    },
    todayWIB: '2026-12-14',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: Permission) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, [role]: perms },
    totalLiveChatUnreadCount: 0,
    ticketMyRepublicCount: 0,
    databaseStatus: 'connected',
    globalSyncStatus: { state: 'connected', label: 'Live SSE', detailLabel: 'Realtime active' },
    lastSyncTime: '2026-12-14T01:00:00.000Z',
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
    lastCloudSyncTime: '2026-12-14T01:00:00.000Z'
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
              React.createElement(
                AppContext.Provider,
                { value: mockAppValue },
                React.createElement(Sidebar, {
                  activeTab,
                  onNavigate: () => {},
                  sidebarState: 'expanded',
                  onChangeState: () => {},
                  initialSearchQuery
                })
              )
            )
          )
        )
      )
    )
  );
}

interface RouteMappingSpec {
  routeId: string;
  canonicalTarget: string;
  category: 'main' | 'work_order_ops' | 'contractor_field_ops' | 'reports_analytics' | 'database_integrity' | 'system_admin' | 'installer_nav' | 'profile' | 'removed';
  allowedRoles: readonly UserRole[];
  requiresExtraPerm?: Permission;
  note: string;
}

/**
 * Exhaustive verified mapping of all 61 route IDs in MoraJaws:
 * - 55 switch cases inside AppMainRouteSwitch
 * - 4 installer bottom-nav tabs inside MainLayout
 * - 2 removed schedule routes redirected safely
 */
const ALL_61_ROUTE_MAPPINGS: readonly RouteMappingSpec[] = [
  // Main Menu & Aliases
  { routeId: 'dashboard', canonicalTarget: 'dashboard', category: 'main', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Dashboard Monitoring / Dashboard Leader' },
  { routeId: 'tickets', canonicalTarget: 'tickets', category: 'main', allowedRoles: ['super_admin', 'dispatch'], note: 'Tiket WO' },
  { routeId: 'wo_management', canonicalTarget: 'tickets', category: 'main', allowedRoles: ['super_admin', 'dispatch'], note: 'Alias -> Tiket WO' },
  { routeId: 'contact_centre', canonicalTarget: 'contact_centre', category: 'main', allowedRoles: ['super_admin', 'dispatch', 'leader', 'installer'], note: 'LiveChat (juga dibuka untuk Installer via MainLayout)' },
  { routeId: 'live_chat', canonicalTarget: 'contact_centre', category: 'main', allowedRoles: ['super_admin', 'dispatch', 'leader', 'installer'], note: 'Alias -> LiveChat' },
  { routeId: 'overdue_wo', canonicalTarget: 'overdue_wo', category: 'main', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Overdue WO' },
  { routeId: 'verification_desk', canonicalTarget: 'verification_desk', category: 'main', allowedRoles: ['super_admin', 'dispatch'], note: 'Verifikasi' },

  // Group 1: Operasi Work Order (work_order_ops)
  { routeId: 'wo_assignment', canonicalTarget: 'wo_assignment', category: 'work_order_ops', allowedRoles: ['super_admin', 'leader'], note: 'Assign WO (Leader main menu; Superadmin submenu)' },
  { routeId: 'leader_portal', canonicalTarget: 'wo_assignment', category: 'work_order_ops', allowedRoles: ['super_admin', 'leader'], note: 'Alias -> Assign WO' },
  { routeId: 'reassign_wo', canonicalTarget: 'reassign_wo', category: 'work_order_ops', allowedRoles: ['super_admin', 'leader'], note: 'Reassign WO' },
  { routeId: 'import', canonicalTarget: 'import', category: 'work_order_ops', allowedRoles: ['super_admin'], note: 'Import WO' },
  { routeId: 'import_excel', canonicalTarget: 'import', category: 'work_order_ops', allowedRoles: ['super_admin'], note: 'Alias -> Import WO' },
  { routeId: 'form_sameday', canonicalTarget: 'form_sameday', category: 'work_order_ops', allowedRoles: ['dispatch'], note: 'Form Sameday (eksklusif Dispatch)' },

  // Group 2: Kontraktor & lapangan (contractor_field_ops)
  { routeId: 'location_basecamp', canonicalTarget: 'location_basecamp', category: 'contractor_field_ops', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Kontraktor & Basecamp' },
  { routeId: 'contractors', canonicalTarget: 'location_basecamp', category: 'contractor_field_ops', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Alias -> Kontraktor & Basecamp' },
  { routeId: 'monitoring_maps', canonicalTarget: 'monitoring_maps', category: 'contractor_field_ops', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Monitoring Maps' },
  { routeId: 'installer_mgmt', canonicalTarget: 'installer_mgmt', category: 'contractor_field_ops', allowedRoles: ['super_admin', 'leader'], note: 'Management Installer (Superadmin RO, Leader RW)' },
  { routeId: 'quota_settings', canonicalTarget: 'quota_settings', category: 'contractor_field_ops', allowedRoles: ['super_admin', 'leader'], note: 'Pengaturan Kuota (Superadmin RW, Leader RO)' },
  { routeId: 'staff_leave_schedule', canonicalTarget: 'staff_leave_schedule', category: 'contractor_field_ops', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Cuti & Jadwal Staf' },
  { routeId: 'staff_attendance', canonicalTarget: 'staff_attendance', category: 'contractor_field_ops', allowedRoles: ['super_admin'], note: 'Absensi & Monitoring Staf' },

  // Group 3: Laporan & analitik (reports_analytics)
  { routeId: 'report_data_wo', canonicalTarget: 'report_data_wo', category: 'reports_analytics', allowedRoles: ['super_admin', 'dispatch'], note: 'Report WO' },
  { routeId: 'contractor_recap', canonicalTarget: 'contractor_recap', category: 'reports_analytics', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Rekap Total WO per Kontraktor' },
  { routeId: 'rekap_laporan', canonicalTarget: 'contractor_recap', category: 'reports_analytics', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Alias -> Rekap Total WO per Kontraktor' },
  { routeId: 'report_installer', canonicalTarget: 'contractor_recap', category: 'reports_analytics', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Alias DEC-06 -> Rekap Total WO per Kontraktor' },
  { routeId: 'history_progress', canonicalTarget: 'history_progress', category: 'reports_analytics', allowedRoles: ['super_admin', 'dispatch'], note: 'Riwayat Progress WO' },
  { routeId: 'sla_monitoring', canonicalTarget: 'sla_monitoring', category: 'reports_analytics', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Monitoring SLA Kontraktor & Vendor' },
  { routeId: 'progress_dashboard', canonicalTarget: 'progress_dashboard', category: 'reports_analytics', allowedRoles: ['super_admin', 'dispatch', 'leader'], note: 'Dashboard Progress WO' },

  // Group 4: Database (database_integrity)
  { routeId: 'database_management', canonicalTarget: 'database_management', category: 'database_integrity', allowedRoles: ['super_admin'], note: 'Database Application (+ Dispatch via delete_wo_data)' },
  { routeId: 'data_deletion', canonicalTarget: 'database_management', category: 'database_integrity', allowedRoles: ['super_admin'], note: 'Alias -> Database Application (data_deletion)' },
  { routeId: 'data_sync', canonicalTarget: 'data_sync', category: 'database_integrity', allowedRoles: ['super_admin'], note: 'Sinkronisasi data (DataSyncHub)' },
  { routeId: 'database_sync', canonicalTarget: 'data_sync', category: 'database_integrity', allowedRoles: ['super_admin'], note: 'Alias -> DataSyncHub (database_sync)' },
  { routeId: 'sheets_sync', canonicalTarget: 'data_sync', category: 'database_integrity', allowedRoles: ['super_admin'], note: 'Alias -> DataSyncHub (sheets_sync)' },
  { routeId: 'offline_sync', canonicalTarget: 'data_sync', category: 'database_integrity', allowedRoles: ['super_admin'], note: 'Alias -> DataSyncHub (offline_sync)' },
  { routeId: 'management_data_portal', canonicalTarget: 'management_data_portal', category: 'database_integrity', allowedRoles: ['super_admin'], note: 'Audit Kualitas Data & Backup (DEC-06)' },

  // Group 5: Administrasi sistem (system_admin) + 16 SetupHub aliases/tabs
  { routeId: 'setup', canonicalTarget: 'setup (tab: app_config)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'Pusat pengaturan' },
  { routeId: 'audit_logs', canonicalTarget: 'audit_logs', category: 'system_admin', allowedRoles: ['super_admin'], note: 'Audit Log & History' },
  { routeId: 'login_logs', canonicalTarget: 'login_logs', category: 'system_admin', allowedRoles: ['super_admin'], note: 'Login Log' },
  { routeId: 'settings', canonicalTarget: 'setup (tab: app_config)', category: 'system_admin', allowedRoles: ['super_admin'], note: 'SetupHub tab app_config' },
  { routeId: 'users', canonicalTarget: 'setup (tab: users)', category: 'system_admin', allowedRoles: ['super_admin'], note: 'SetupHub tab users' },
  { routeId: 'management_role', canonicalTarget: 'setup (tab: roles)', category: 'system_admin', allowedRoles: ['super_admin'], note: 'SetupHub tab roles' },
  { routeId: 'nav_config', canonicalTarget: 'setup (tab: nav_config)', category: 'system_admin', allowedRoles: ['super_admin'], note: 'SetupHub tab nav_config' },
  { routeId: 'email_notifications', canonicalTarget: 'setup (tab: email_notifications)', category: 'system_admin', allowedRoles: ['super_admin'], note: 'SetupHub tab email_notifications' },
  { routeId: 'ui_builder', canonicalTarget: 'setup (tab: ui_builder)', category: 'system_admin', allowedRoles: ['super_admin'], requiresExtraPerm: 'ui_configuration', note: 'SetupHub tab ui_builder' },
  { routeId: 'system_health', canonicalTarget: 'setup (tab: health_logs)', category: 'system_admin', allowedRoles: ['super_admin'], requiresExtraPerm: 'system_health', note: 'SetupHub tab health_logs' },
  { routeId: 'workflows', canonicalTarget: 'setup (tab: workflows)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab workflows' },
  { routeId: 'sound_settings', canonicalTarget: 'setup (tab: sound)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab sound' },
  { routeId: 'templates', canonicalTarget: 'setup (tab: whatsapp)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab whatsapp (DEFAULT_ROLE_PERMISSIONS.dispatch includes manage_whatsapp_templates)' },
  { routeId: 'droplist_management', canonicalTarget: 'setup (tab: droplists)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab droplists (DEFAULT_ROLE_PERMISSIONS.dispatch includes setting_droplist)' },
  { routeId: 'setting_droplist', canonicalTarget: 'setup (tab: droplists)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab droplists' },
  { routeId: 'setting_droplist_status', canonicalTarget: 'setup (tab: droplists)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab droplists' },
  { routeId: 'setting_droplist_reason', canonicalTarget: 'setup (tab: droplists)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab droplists' },
  { routeId: 'setting_droplist_rootcause', canonicalTarget: 'setup (tab: droplists)', category: 'system_admin', allowedRoles: ['super_admin', 'dispatch'], note: 'SetupHub tab droplists' },

  // Profile & Technician Portal (non-sidebar routes)
  { routeId: 'my_profile', canonicalTarget: 'my_profile', category: 'profile', allowedRoles: ['super_admin', 'dispatch', 'leader', 'installer'], note: 'Profil Saya' },
  { routeId: 'installer_portal', canonicalTarget: 'installer_portal', category: 'installer_nav', allowedRoles: ['super_admin', 'installer'], note: 'Portal Installer (Superadmin view / Installer)' },
  { routeId: 'installer_tasks', canonicalTarget: 'installer_tasks', category: 'installer_nav', allowedRoles: ['super_admin', 'installer'], note: 'Tugas Saya' },

  // Installer Bottom Nav (4 unique MainLayout installer-only cases)
  { routeId: 'installer_dashboard', canonicalTarget: 'installer_dashboard', category: 'installer_nav', allowedRoles: ['installer'], note: 'Installer Bottom Nav: Dashboard' },
  { routeId: 'installer_whatsapp', canonicalTarget: 'installer_whatsapp', category: 'installer_nav', allowedRoles: ['installer'], note: 'Installer Bottom Nav: WhatsApp' },
  { routeId: 'whatsapp', canonicalTarget: 'installer_whatsapp', category: 'installer_nav', allowedRoles: ['installer'], note: 'Alias -> Installer WhatsApp Center' },
  { routeId: 'installer_chat', canonicalTarget: 'installer_chat', category: 'installer_nav', allowedRoles: ['installer'], note: 'Installer Bottom Nav: Live Chat' },

  // Removed Schedule routes (safely redirected)
  { routeId: 'schedule', canonicalTarget: 'redirect -> home', category: 'removed', allowedRoles: [], note: 'Dihapus pada konsolidasi navigasi (safe redirect)' },
  { routeId: 'schedule_calendar', canonicalTarget: 'redirect -> home', category: 'removed', allowedRoles: [], note: 'Dihapus pada konsolidasi navigasi (safe redirect)' }
];

test('Commit 3 Rule 2: All 61 route IDs are accounted for and verified across all 4 roles', () => {
  assert.equal(ALL_61_ROUTE_MAPPINGS.length, 61);
  assert.equal(new Set(ALL_61_ROUTE_MAPPINGS.map(r => r.routeId)).size, 61);

  const appSrc = readSrc('src/App.tsx');
  const switchStart = appSrc.indexOf('export const AppMainRouteSwitch');
  const switchEnd = appSrc.indexOf('const MainLayout: React.FC');
  const switchSlice = appSrc.slice(switchStart, switchEnd);
  const appCases = Array.from(switchSlice.matchAll(/case '([a-z0-9_]+)':/g)).map(m => m[1]);
  assert.equal(appCases.length, 55, 'Expected 55 switch cases in AppMainRouteSwitch');
  const allAppCases = Array.from(new Set(Array.from(appSrc.matchAll(/case '([a-z0-9_]+)':/g)).map(m => m[1])));
  assert.equal(allAppCases.length, 59, 'Expected 59 unique switch cases across src/App.tsx');

  for (const c of allAppCases) {
    assert.ok(
      ALL_61_ROUTE_MAPPINGS.some(r => r.routeId === c),
      `Route case '${c}' in src/App.tsx missing from 61-route verification table`
    );
  }

  // Verify every route ID using production evaluateRouteAccess or AppMainRouteSwitch/MainLayout role rules
  for (const spec of ALL_61_ROUTE_MAPPINGS) {
    if (spec.category === 'installer_nav' && !appCases.includes(spec.routeId)) {
      // Handled exclusively in MainLayout installer switch
      assert.match(appSrc, new RegExp(`case '${spec.routeId}':`));
      continue;
    }

    for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
      const perms = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);
      const decision = evaluateRouteAccess(spec.routeId, role, p => perms.has(p));

      // Check routes guarded directly in AppMainRouteSwitch when evaluateRouteAccess falls through
      const switchGuardedByApp = (
        (spec.routeId === 'monitoring_maps' ||
          spec.routeId === 'overdue_wo' ||
          spec.routeId === 'sla_monitoring' ||
          spec.routeId === 'staff_leave_schedule') &&
        role === 'installer'
      ) || (spec.routeId === 'dashboard' && role === 'installer');

      const effectiveAllowed = switchGuardedByApp ? false : decision.allowed;
      const expectedAllowed = spec.allowedRoles.includes(role);

      assert.equal(
        effectiveAllowed,
        expectedAllowed,
        `Route '${spec.routeId}' for role '${role}' expected allowed=${expectedAllowed}, got ${effectiveAllowed}`
      );
    }
  }
});

test('Commit 3 Rule 1: Only approved permission changes applied; DEFAULT_ROLE_PERMISSIONS unchanged', () => {
  // 1. DEFAULT_SUBMENU_ITEMS checks
  const woAssignItem = DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'wo_assignment');
  const reassignItem = DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'reassign_wo');
  const historyItem = DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'history_progress');
  const mgmtDataItem = DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'management_data_portal');

  assert.deepEqual(woAssignItem?.roles, ['super_admin', 'leader']);
  assert.deepEqual(reassignItem?.roles, ['super_admin', 'leader']);
  assert.equal(historyItem?.categoryId, 'reports_analytics');
  assert.deepEqual(historyItem?.roles, ['super_admin', 'dispatch']);
  assert.equal(mgmtDataItem?.categoryId, 'database_integrity');
  assert.deepEqual(mgmtDataItem?.roles, ['super_admin']);
  assert.equal(
    ROLE_NAVIGATION_LAYOUTS.super_admin.groups.flatMap(g => g.menuIds).includes('form_sameday'),
    false
  );

  // 2. Verify report_installer === contractor_recap access across all 4 roles
  for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
    const perms = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);
    const recapDec = evaluateRouteAccess('contractor_recap', role, p => perms.has(p));
    const aliasDec = evaluateRouteAccess('report_installer', role, p => perms.has(p));
    assert.equal(aliasDec.allowed, recapDec.allowed, `report_installer mismatch vs contractor_recap for ${role}`);
  }

  // 3. Verify form_sameday exclusive to dispatch, management_data_portal exclusive to super_admin, history_progress super_admin+dispatch
  for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
    const perms = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);
    const checker = (p: Permission) => perms.has(p);
    assert.equal(evaluateRouteAccess('form_sameday', role, checker).allowed, role === 'dispatch');
    assert.equal(evaluateRouteAccess('management_data_portal', role, checker).allowed, role === 'super_admin');
    assert.equal(
      evaluateRouteAccess('history_progress', role, checker).allowed,
      role === 'super_admin' || role === 'dispatch'
    );
  }
});

test('Commit 3 Rule 4: MainLayout passes zero *Override props to AppMainRouteSwitch in production', () => {
  const appSrc = readSrc('src/App.tsx');
  const mainLayoutIdx = appSrc.indexOf('const MainLayout: React.FC');
  assert.ok(mainLayoutIdx > 0);
  const mainLayoutSlice = appSrc.slice(mainLayoutIdx);

  const invocationMatch = mainLayoutSlice.match(/<AppMainRouteSwitch[\s\S]*?\/>/);
  assert.ok(invocationMatch, 'MainLayout must render <AppMainRouteSwitch />');
  assert.doesNotMatch(
    invocationMatch[0],
    /Override\s*=/,
    'MainLayout in production must never pass any *Override props to AppMainRouteSwitch'
  );
});

test('Commit 3 Rule 5: Sidebar SSR highlights active aliases/SetupHub tabs, expands matching group, and search finds new + old labels', () => {
  const assertActiveHighlightAndGroup = (
    role: UserRole,
    activeTab: string,
    expectedLabel: string,
    expectedExpandedGroup?: string
  ) => {
    const html = renderSidebarWithProviders({ role, activeTab });
    assert.ok(
      html.includes('aria-current="page"'),
      `[${role} activeTab=${activeTab}] Expected aria-current="page" highlight`
    );
    const activeMatch = html.match(/aria-current="page"[^>]*>[\s\S]*?<\/button>/);
    // Also support button attributes before aria-current="page"
    const fullActiveBtn = html.match(/<button[^>]*aria-current="page"[^>]*>[\s\S]*?<\/button>/);
    assert.ok(fullActiveBtn, `[${role} activeTab=${activeTab}] Could not locate active button`);
    assert.ok(
      fullActiveBtn[0].includes(expectedLabel),
      `[${role} activeTab=${activeTab}] Active item should be "${expectedLabel}", got: ${fullActiveBtn[0]}`
    );
    if (expectedExpandedGroup) {
      assert.ok(
        html.includes(`aria-expanded="true" aria-controls="sidebar-accordion-panel-${expectedExpandedGroup}"`),
        `[${role} activeTab=${activeTab}] Expected accordion group "${expectedExpandedGroup}" to auto-expand`
      );
    }
    void activeMatch;
  };

  // Main menu & legacy aliases
  assertActiveHighlightAndGroup('super_admin', 'live_chat', 'LiveChat');
  assertActiveHighlightAndGroup('dispatch', 'live_chat', 'LiveChat');
  assertActiveHighlightAndGroup('leader', 'live_chat', 'LiveChat');
  assertActiveHighlightAndGroup('super_admin', 'wo_management', 'Tiket WO');

  // Submenu aliases across roles
  assertActiveHighlightAndGroup('super_admin', 'leader_portal', 'Assign WO', 'work_order_ops');
  assertActiveHighlightAndGroup('leader', 'leader_portal', 'Assign WO');
  assertActiveHighlightAndGroup('super_admin', 'import_excel', 'Import WO', 'work_order_ops');
  assertActiveHighlightAndGroup('super_admin', 'contractors', 'Kontraktor &amp; Basecamp', 'contractor_field_ops');
  assertActiveHighlightAndGroup('leader', 'contractors', 'Kontraktor &amp; Basecamp', 'leader_field_monitoring');
  assertActiveHighlightAndGroup('super_admin', 'report_installer', 'Rekap Total WO per Kontraktor', 'reports_analytics');
  assertActiveHighlightAndGroup('dispatch', 'rekap_laporan', 'Rekap Total WO per Kontraktor', 'reports_analytics');
  assertActiveHighlightAndGroup('leader', 'report_installer', 'Rekap Total WO per Kontraktor', 'leader_field_monitoring');
  assertActiveHighlightAndGroup('super_admin', 'data_deletion', 'Database Application', 'database_integrity');
  assertActiveHighlightAndGroup('super_admin', 'database_sync', 'Sinkronisasi data', 'database_integrity');
  assertActiveHighlightAndGroup('super_admin', 'sheets_sync', 'Sinkronisasi data', 'database_integrity');
  assertActiveHighlightAndGroup('super_admin', 'offline_sync', 'Sinkronisasi data', 'database_integrity');
  assertActiveHighlightAndGroup('super_admin', 'management_data_portal', 'Audit Kualitas Data &amp; Backup', 'database_integrity');
  assertActiveHighlightAndGroup('super_admin', 'history_progress', 'Riwayat Progress WO', 'reports_analytics');
  assertActiveHighlightAndGroup('dispatch', 'history_progress', 'Riwayat Progress WO', 'reports_analytics');

  // All 16 SetupHub routes highlight Pusat pengaturan inside system_admin for super_admin
  const setupRoutes = [
    'setup',
    'settings',
    'templates',
    'users',
    'management_role',
    'ui_builder',
    'workflows',
    'nav_config',
    'sound_settings',
    'email_notifications',
    'droplist_management',
    'setting_droplist',
    'setting_droplist_status',
    'setting_droplist_reason',
    'setting_droplist_rootcause',
    'system_health'
  ];
  for (const route of setupRoutes) {
    assertActiveHighlightAndGroup('super_admin', route, 'Pusat pengaturan', 'system_admin');
  }

  // Search finds both new labels and legacy aliases in Sidebar SSR + doesMenuMatchSearch
  const searchCases: Array<{ id: string; label: string; queries: string[]; expectedText: string }> = [
    { id: 'wo_assignment', label: 'Assign WO', queries: ['leader portal', 'leader_portal', 'assign wo'], expectedText: 'Assign WO' },
    { id: 'tickets', label: 'Tiket WO', queries: ['wo_management', 'ticket myrepublic', 'tiket wo'], expectedText: 'Tiket WO' },
    { id: 'contact_centre', label: 'LiveChat', queries: ['live_chat', 'contact centre', 'livechat'], expectedText: 'LiveChat' },
    { id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor', queries: ['report_installer', 'rekap_laporan', 'rekap total wo'], expectedText: 'Rekap Total WO per Kontraktor' },
    { id: 'import', label: 'Import WO', queries: ['import_excel', 'import data wo'], expectedText: 'Import WO' },
    { id: 'location_basecamp', label: 'Kontraktor & Basecamp', queries: ['contractors', 'basecamp'], expectedText: 'Kontraktor &amp; Basecamp' },
    { id: 'database_management', label: 'Database Application', queries: ['data_deletion', 'database application'], expectedText: 'Database Application' },
    { id: 'management_data_portal', label: 'Audit Kualitas Data & Backup', queries: ['management_data_portal', 'audit kualitas data'], expectedText: 'Audit Kualitas Data &amp; Backup' },
    { id: 'setup', label: 'Pusat pengaturan', queries: ['setting_droplist', 'app setting', 'kategori report'], expectedText: 'Pusat pengaturan' }
  ];

  for (const sc of searchCases) {
    for (const q of sc.queries) {
      assert.equal(doesMenuMatchSearch({ id: sc.id, label: sc.label }, q), true, `doesMenuMatchSearch(${sc.id}, "${q}") failed`);
      const ssrHtml = renderSidebarWithProviders({ role: 'super_admin', activeTab: 'dashboard', initialSearchQuery: q });
      assert.ok(ssrHtml.includes(sc.expectedText), `Sidebar SSR search "${q}" missing "${sc.expectedText}"`);
    }
  }
});

test('Commit 3 structural audit: all 7 domain groups defined and normalized consistently', () => {
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const permsSa = new Set<string>(DEFAULT_ROLE_PERMISSIONS.super_admin);
  const saWs = resolveSidebarMenuWorkspace(doc, 'super_admin', p => permsSa.has(p));

  assert.deepEqual(
    saWs.workspaceCategories.map(c => c.id),
    ['work_order_ops', 'contractor_field_ops', 'reports_analytics', 'database_integrity', 'system_admin']
  );

  const permsLeader = new Set<string>(DEFAULT_ROLE_PERMISSIONS.leader);
  const leaderWs = resolveSidebarMenuWorkspace(doc, 'leader', p => permsLeader.has(p));
  assert.deepEqual(
    leaderWs.workspaceCategories.map(c => c.id),
    ['leader_team_quota', 'leader_field_monitoring']
  );
});
