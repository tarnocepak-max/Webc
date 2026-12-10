import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_NAVIGATION_DOC,
  DEFAULT_STANDALONE_MENUS,
  DEFAULT_SUBMENU_ITEMS
} from '../src/constants/defaultConfig.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import {
  ROLE_NAVIGATION_LAYOUTS,
  applyRoleNavigationLayout,
  buildRoleNavigationWorkspace,
  getRoleNavigationLayoutConfig
} from '../src/constants/roleNavigationLayout.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { DEFAULT_ROLE_PERMISSIONS, canAccessVerificationDesk, hasPermission } from '../src/services/authService.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';
import type { UserRole, NavigationConfigDoc } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * Mirrors Sidebar.tsx access filtering so Stage 1 layout projection tests run
 * against realistic persisted or default navigation_doc payloads.
 */
function simulateSidebarForRole(
  doc: NavigationConfigDoc,
  role: UserRole,
  overridePermissions?: string[]
) {
  if (role === 'installer') {
    return buildRoleNavigationWorkspace([], [], role);
  }

  const permSet = new Set(overridePermissions ?? DEFAULT_ROLE_PERMISSIONS[role] ?? []);
  const checkPerm = (p: string) => permSet.has(p as any);

  const canAccessMenuId = (menuId: string): boolean => {
    if (menuId === 'tickets') return ['super_admin', 'dispatch'].includes(role);
    if (menuId === 'verification_desk') return canAccessVerificationDesk(role, checkPerm as any);
    if (menuId === 'overdue_wo') return ['super_admin', 'dispatch', 'leader'].includes(role);
    if (menuId === 'quota_settings') return role === 'super_admin' || role === 'leader';
    if (menuId === 'staff_attendance' || menuId === 'login_logs') return role === 'super_admin';
    if (menuId === 'staff_leave_schedule') return ['super_admin', 'dispatch', 'leader'].includes(role);
    if (menuId === 'installer_mgmt') return role === 'super_admin' || role === 'leader';
    if (menuId === 'database_management' || menuId === 'data_deletion') {
      return role === 'super_admin' || (role === 'dispatch' && checkPerm('delete_wo_data'));
    }
    if (role === 'super_admin') return true;
    const permMap: Record<string, string> = {
      audit_logs: 'view_audit_logs',
      templates: 'manage_whatsapp_templates',
      database_management: 'database_management',
      ui_builder: 'ui_configuration',
      users: 'manage_users',
      import: 'import_data',
      import_excel: 'import_data',
      droplist_management: 'setting_droplist',
      setting_droplist: 'setting_droplist',
      system_health: 'system_health'
    };
    const reqPerm = permMap[menuId];
    return reqPerm ? checkPerm(reqPerm) : true;
  };

  const filteredStandalone = (doc.standaloneMenus || []).filter(item => {
    if (!item || item.visible === false) return false;
    if (item.id === 'login_logs' && role !== 'super_admin') return false;
    if (item.id === 'quota_settings' && role !== 'super_admin' && role !== 'leader') return false;
    if (item.id === 'templates' && role !== 'super_admin' && role !== 'dispatch') return false;
    if (item.id === 'database_management') return canAccessMenuId('database_management');
    if (Array.isArray(item.roles) && item.roles.length > 0 && !item.roles.includes(role)) return false;
    return canAccessMenuId(item.id);
  });

  const isDispatchOrLeader = role === 'dispatch' || role === 'leader';
  const filteredCats = (doc.categories || [])
    .filter(cat => {
      if (!cat || cat.isActive === false) return false;
      const catId = String(cat.id || '').toLowerCase();
      const catName = String(cat.name || '').toLowerCase();
      if (isDispatchOrLeader && (catId === 'cat_installer' || catId === 'installer' || catName.includes('installer'))) {
        return false;
      }
      if (
        role === 'leader' &&
        (catId === 'menu_tambahan' ||
          catId === 'cat_tambahan' ||
          catId === 'system_admin' ||
          catId.includes('setting') ||
          catName.includes('setting') ||
          catName.includes('menu tambahan') ||
          catName === 'setup')
      ) {
        return false;
      }
      return true;
    })
    .map(cat => {
      const submenus = (doc.submenuItems || []).filter(sub => {
        if (!sub || sub.categoryId !== cat.id || sub.visible === false) return false;
        const subId = String(sub.id || '');
        if (
          role === 'leader' &&
          (subId === 'report_installer' ||
            subId === 'offline_sync' ||
            subId === 'setup' ||
            subId === 'nav_config' ||
            subId === 'ui_builder' ||
            subId === 'management_role' ||
            subId === 'droplist_management' ||
            subId === 'setting_droplist' ||
            subId === 'sound_settings' ||
            (subId !== 'quota_settings' && subId.includes('setting')))
        ) {
          return false;
        }
        if (subId === 'login_logs' && role !== 'super_admin') return false;
        if (subId === 'quota_settings' && role !== 'super_admin' && role !== 'leader') return false;
        if (subId === 'templates' && role !== 'super_admin' && role !== 'dispatch') return false;
        if (subId === 'database_management') return canAccessMenuId('database_management');
        if (Array.isArray(sub.roles) && sub.roles.length > 0 && !sub.roles.includes(role)) return false;
        return canAccessMenuId(subId);
      });
      return { ...cat, submenus };
    })
    .filter(cat => cat.submenus.length > 0);

  return buildRoleNavigationWorkspace(filteredStandalone, filteredCats, role);
}

test('Stage 1 role layout config uses canonical super_admin identifier and defines all 4 role rules', () => {
  assert.deepEqual(Object.keys(ROLE_NAVIGATION_LAYOUTS), [
    'super_admin',
    'dispatch',
    'leader',
    'installer'
  ]);
  assert.equal((ROLE_NAVIGATION_LAYOUTS as any).superadmin, undefined);

  assert.equal(getRoleNavigationLayoutConfig('super_admin').hasSidebar, true);
  assert.equal(getRoleNavigationLayoutConfig('super_admin').groupRule, 'all_accordion');

  assert.equal(getRoleNavigationLayoutConfig('dispatch').hasSidebar, true);
  assert.equal(getRoleNavigationLayoutConfig('dispatch').groupRule, 'accordion_min_2');

  assert.equal(getRoleNavigationLayoutConfig('leader').hasSidebar, true);
  assert.equal(getRoleNavigationLayoutConfig('leader').groupRule, 'accordion_min_2');

  assert.equal(getRoleNavigationLayoutConfig('installer').hasSidebar, false);
  assert.equal(getRoleNavigationLayoutConfig('installer').groupRule, 'isolated_no_sidebar');

  // Every group defines name, icon, colorKey, order, and menuIds
  for (const roleKey of ['super_admin', 'dispatch', 'leader'] as const) {
    for (const grp of ROLE_NAVIGATION_LAYOUTS[roleKey].groups) {
      assert.ok(grp.id);
      assert.ok(grp.name);
      assert.ok(grp.icon);
      assert.ok(grp.colorKey);
      assert.equal(typeof grp.order, 'number');
      assert.ok(Array.isArray(grp.menuIds));
    }
  }
});

test('Stage 1 Superadmin layout: all non-empty groups use accordion (including 1-item groups) and empty groups are hidden', () => {
  const normalized = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const res = simulateSidebarForRole(normalized, 'super_admin');

  assert.equal(res.hasSidebar, true);
  assert.equal(res.groupRule, 'all_accordion');
  assert.deepEqual(
    res.mainMenus.map(m => m.id),
    ['dashboard', 'tickets', 'contact_centre', 'overdue_wo', 'verification_desk']
  );

  // Empty reports_analytics is hidden
  assert.equal(res.workspaceCategories.some(c => c.id === 'reports_analytics'), false);

  // All rendered groups use accordion, zero standalone promotions
  assert.equal(res.standaloneWorkspaceItems.length, 0);
  assert.ok(res.workspaceCategories.every(c => c.displayMode === 'accordion' && c.mode === 'accordion'));

  // Even a single-item group for super_admin must remain accordion
  const singleGroupTest = applyRoleNavigationLayout(
    {
      mainMenus: [{ id: 'dashboard', label: 'Dashboard Monitoring', order: 1, visible: true }],
      workspaceCategories: [
        {
          id: 'reports_analytics',
          name: 'Reports & Analytics',
          order: 3,
          isActive: true,
          mode: 'accordion',
          submenus: [{ id: 'history_progress', label: 'History Progress', order: 1, visible: true }]
        },
        {
          id: 'database_integrity',
          name: 'Database & Data Integrity',
          order: 4,
          isActive: true,
          mode: 'accordion',
          submenus: []
        }
      ]
    },
    'super_admin'
  );
  assert.deepEqual(
    singleGroupTest.workspaceCategories.map(c => ({ id: c.id, displayMode: c.displayMode })),
    [{ id: 'reports_analytics', displayMode: 'accordion' }]
  );
  assert.equal(singleGroupTest.standaloneWorkspaceItems.length, 0);
});

test('Stage 1 Dispatch layout: blocks login_logs and quota_settings, gates database_management by delete_wo_data, and promotes 1-menu groups to standalone', () => {
  // Even if legacy Supabase navigation_doc erroneously grants dispatch login_logs or omits delete_wo_data
  const legacySavedDoc = normalizeNavigationDoc({
    ...DEFAULT_NAVIGATION_DOC,
    submenuItems: DEFAULT_SUBMENU_ITEMS.map(item =>
      item.id === 'login_logs' ? { ...item, roles: ['super_admin', 'dispatch'] } : item
    )
  });

  // 1) Default dispatch (without delete_wo_data)
  const defaultDispatch = simulateSidebarForRole(legacySavedDoc, 'dispatch');
  const allDefaultIds = [
    ...defaultDispatch.mainMenus.map(m => m.id),
    ...defaultDispatch.workspaceCategories.flatMap(c => c.submenus.map(s => s.id))
  ];
  assert.equal(allDefaultIds.includes('login_logs'), false);
  assert.equal(allDefaultIds.includes('quota_settings'), false);
  assert.equal(allDefaultIds.includes('database_management'), false);
  assert.equal(defaultDispatch.workspaceCategories.some(c => c.id === 'database_integrity'), false);
  assert.equal(defaultDispatch.workspaceCategories.some(c => c.id === 'reports_analytics'), false);
  assert.deepEqual(
    defaultDispatch.workspaceCategories.map(c => c.id),
    ['work_order_ops', 'contractor_field_ops', 'system_admin']
  );
  assert.ok(defaultDispatch.workspaceCategories.every(c => c.displayMode === 'accordion'));

  // 2) Dispatch with delete_wo_data granted -> database_integrity has 1 menu -> becomes standalone!
  const dispatchWithDeletePerm = simulateSidebarForRole(legacySavedDoc, 'dispatch', [
    ...DEFAULT_ROLE_PERMISSIONS.dispatch,
    'delete_wo_data'
  ]);
  const dbCat = dispatchWithDeletePerm.workspaceCategories.find(c => c.id === 'database_integrity');
  assert.ok(dbCat);
  assert.equal(dbCat.displayMode, 'standalone');
  assert.deepEqual(
    dbCat.submenus.map(s => s.id),
    ['database_management']
  );
  assert.deepEqual(
    dispatchWithDeletePerm.standaloneWorkspaceItems.map(i => i.item.id),
    ['database_management']
  );
});

test('Stage 1 Leader layout: puts Assign WO in mainMenus (merged with leader_portal), splits Tim & kuota and Pantauan lapangan, shows quota_settings read-only, and promotes 1-menu groups to standalone', () => {
  // Even if legacy persisted doc lacked quota_settings or kept quota_settings super_admin-only
  const legacySavedDoc = normalizeNavigationDoc({
    ...DEFAULT_NAVIGATION_DOC,
    submenuItems: DEFAULT_SUBMENU_ITEMS.filter(s => s.id !== 'quota_settings')
  });

  const leaderWorkspace = simulateSidebarForRole(legacySavedDoc, 'leader');
  assert.equal(leaderWorkspace.hasSidebar, true);
  assert.deepEqual(
    leaderWorkspace.mainMenus.map(m => m.id),
    ['dashboard', 'wo_assignment', 'overdue_wo', 'contact_centre']
  );
  assert.deepEqual(
    leaderWorkspace.workspaceCategories.map(c => c.id),
    ['leader_team_quota', 'leader_field_monitoring']
  );
  const teamQuota = leaderWorkspace.workspaceCategories[0];
  const fieldMonitoring = leaderWorkspace.workspaceCategories[1];
  assert.equal(teamQuota.name, 'Tim & kuota');
  assert.equal(teamQuota.displayMode, 'accordion');
  assert.equal(teamQuota.submenus.some(s => s.id === 'reassign_wo'), true);
  assert.equal(teamQuota.submenus.some(s => s.id === 'installer_mgmt'), true);
  assert.equal(teamQuota.submenus.some(s => s.id === 'quota_settings'), true);
  assert.equal(fieldMonitoring.name, 'Pantauan lapangan');
  assert.equal(fieldMonitoring.displayMode, 'accordion');
  assert.equal(fieldMonitoring.submenus.some(s => s.id === 'progress_dashboard'), true);
  assert.equal(fieldMonitoring.submenus.some(s => s.id === 'sla_monitoring'), true);

  // Leader must never see login_logs, database_management, or system_admin items
  const allLeaderIds = [
    ...leaderWorkspace.mainMenus.map(m => m.id),
    ...leaderWorkspace.workspaceCategories.flatMap(c => c.submenus.map(s => s.id))
  ];
  assert.equal(allLeaderIds.includes('login_logs'), false);
  assert.equal(allLeaderIds.includes('database_management'), false);
  assert.equal(allLeaderIds.includes('setup'), false);
  assert.equal(allLeaderIds.includes('leader_portal'), false);

  // If Leader only has 1 visible item in a workspace group, it becomes standalone (not accordion)
  const singleLeaderDoc: NavigationConfigDoc = {
    ...legacySavedDoc,
    submenuItems: legacySavedDoc.submenuItems.map(s =>
      s.categoryId === 'contractor_field_ops'
        ? { ...s, visible: s.id === 'wo_assignment' || s.id === 'reassign_wo' }
        : s
    )
  };
  const singleLeader = simulateSidebarForRole(singleLeaderDoc, 'leader');
  assert.deepEqual(
    singleLeader.mainMenus.map(m => m.id),
    ['dashboard', 'wo_assignment', 'overdue_wo', 'contact_centre']
  );
  assert.equal(singleLeader.workspaceCategories.length, 1);
  assert.equal(singleLeader.workspaceCategories[0].id, 'leader_team_quota');
  assert.equal(singleLeader.workspaceCategories[0].displayMode, 'standalone');
  assert.deepEqual(
    singleLeader.standaloneWorkspaceItems.map(i => i.item.id),
    ['reassign_wo']
  );
});

test('Stage 1 Installer isolation, explicit visibility overrides, and quota read-only guard hold end-to-end', () => {
  const normalized = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const installerWorkspace = simulateSidebarForRole(normalized, 'installer');

  assert.equal(installerWorkspace.hasSidebar, false);
  assert.equal(installerWorkspace.groupRule, 'isolated_no_sidebar');
  assert.deepEqual(installerWorkspace.mainMenus, []);
  assert.deepEqual(installerWorkspace.workspaceCategories, []);

  // Explicit visible: false in persisted navigation_doc must never be overridden by role layout
  const hiddenQuotaDoc: NavigationConfigDoc = {
    ...normalized,
    submenuItems: normalized.submenuItems.map(s =>
      s.id === 'quota_settings' ? { ...s, visible: false } : s
    )
  };
  const leaderHiddenQuota = simulateSidebarForRole(hiddenQuotaDoc, 'leader');
  assert.equal(
    leaderHiddenQuota.workspaceCategories.some(c =>
      c.submenus.some(s => s.id === 'quota_settings')
    ),
    false
  );

  // DEFAULT_STANDALONE_MENUS & DEFAULT_NAVIGATION_CONFIG alignment
  const loginLogDefault = DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'login_logs');
  assert.deepEqual(loginLogDefault?.roles, ['super_admin']);
  const quotaDefault = DEFAULT_SUBMENU_ITEMS.find(s => s.id === 'quota_settings');
  assert.deepEqual(quotaDefault?.roles, ['super_admin', 'leader']);
  const navCfgQuota = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(s => s.id === 'quota_settings');
  assert.deepEqual(navCfgQuota?.roles, ['super_admin', 'leader']);

  // Verify App.tsx route guards & landing pages remain unchanged
  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /if \(role === 'installer'\) return 'installer_dashboard';/);
  assert.match(appSrc, /if \(role === 'leader'\) return 'wo_assignment';/);
  assert.match(appSrc, /if \(role === 'dispatch'\) return 'tickets';/);
  assert.match(appSrc, /case 'login_logs':[\s\S]*?const canAccessLoginLogs = currentUser\.role === 'super_admin';/);
  assert.match(appSrc, /currentUser\.role === 'dispatch' && hasPermission\('delete_wo_data'\)/);

  // Verify Leader quota_settings view is strictly read-only without contractor dropdown or edit triggers
  const leaderPortalSrc = readSrc('src/components/portals/LeaderPortal.tsx');
  const readOnlyStart = leaderPortalSrc.indexOf('data-testid="leader-quota-readonly-view"');
  const superAdminStart = leaderPortalSrc.indexOf("{activeTab === 'quota_settings' && isSuperAdminRole && (");
  assert.ok(readOnlyStart > 0 && superAdminStart > readOnlyStart);
  const readOnlyBlock = leaderPortalSrc.slice(readOnlyStart, superAdminStart);
  assert.doesNotMatch(readOnlyBlock, /<select/);
  assert.doesNotMatch(readOnlyBlock, /<input/);
  assert.doesNotMatch(readOnlyBlock, /saveQuotaSettings/);
  assert.doesNotMatch(readOnlyBlock, /setSelectedQuotaContractor/);
  assert.doesNotMatch(readOnlyBlock, /setIsDailyLimitModalOpen/);

  // Verify Sidebar.tsx keeps Installer sidebar null and AccordionNavigation handles standalone mode
  const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
  assert.match(sidebarSrc, /if \(sidebarState === 'closed' \|\| isInstaller \|\| !hasSidebar\)/);
  const accSrc = readSrc('src/components/layout/sidebar/AccordionNavigation.tsx');
  assert.match(accSrc, /cat\.displayMode === 'standalone' && cat\.submenus\.length === 1/);

  // Verify existing permission helper still preserves default delete_wo_data restriction
  assert.equal(hasPermission('dispatch', 'delete_wo_data'), false);
  assert.equal(hasPermission('super_admin', 'delete_wo_data'), true);
  assert.equal(canRoleNavigateToTab('super_admin', 'login_logs'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'login_logs'), false);
  assert.equal(canRoleNavigateToTab('leader', 'quota_settings'), true);
});
