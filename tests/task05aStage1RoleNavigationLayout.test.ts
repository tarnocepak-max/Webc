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
import { DEFAULT_ROLE_PERMISSIONS, hasPermission } from '../src/services/authService.ts';
import { resolveSidebarMenuWorkspace } from '../src/utils/menuAccessRules.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';
import type { UserRole, NavigationConfigDoc } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function runProductionSidebarWorkspace(
  doc: NavigationConfigDoc,
  role: UserRole,
  overridePermissions?: string[]
) {
  const permSet = new Set<string>(overridePermissions ?? DEFAULT_ROLE_PERMISSIONS[role] ?? []);
  return resolveSidebarMenuWorkspace(doc, role, p => permSet.has(p));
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
  assert.equal(getRoleNavigationLayoutConfig('super_admin').groupRule, 'accordion_min_2');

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

test('Stage 1 Superadmin layout: groups with >=2 items use accordion, 1-item groups render standalone, and empty groups are hidden', () => {
  const normalized = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const res = runProductionSidebarWorkspace(normalized, 'super_admin');

  assert.equal(res.hasSidebar, true);
  assert.equal(res.groupRule, 'accordion_min_2');
  assert.deepEqual(
    res.mainMenus.map(m => m.id),
    ['dashboard', 'tickets', 'contact_centre', 'overdue_wo', 'verification_desk']
  );

  // Commit 3: 5 non-empty workspace groups including populated reports_analytics -> all accordion
  assert.equal(res.workspaceCategories.some(c => c.id === 'reports_analytics'), true);
  assert.equal(res.workspaceCategories.find(c => c.id === 'reports_analytics')?.displayMode, 'accordion');
  assert.equal(res.standaloneWorkspaceItems.length, 0);
  assert.ok(res.workspaceCategories.every(c => c.displayMode === 'accordion' && c.mode === 'accordion'));

  // A single-item group renders standalone (accordion_min_2) instead of creating a 1-item accordion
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
    [{ id: 'reports_analytics', displayMode: 'standalone' }]
  );
  assert.equal(singleGroupTest.standaloneWorkspaceItems.length, 1);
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
  const defaultDispatch = runProductionSidebarWorkspace(legacySavedDoc, 'dispatch');
  const allDefaultIds = [
    ...defaultDispatch.mainMenus.map(m => m.id),
    ...defaultDispatch.workspaceCategories.flatMap(c => c.submenus.map(s => s.id))
  ];
  assert.equal(allDefaultIds.includes('login_logs'), false);
  assert.equal(allDefaultIds.includes('quota_settings'), false);
  assert.equal(allDefaultIds.includes('database_management'), false);
  assert.equal(defaultDispatch.workspaceCategories.some(c => c.id === 'database_integrity'), false);
  assert.equal(defaultDispatch.workspaceCategories.some(c => c.id === 'reports_analytics'), true);
  assert.deepEqual(
    defaultDispatch.workspaceCategories.map(c => c.id),
    ['work_order_ops', 'contractor_field_ops', 'reports_analytics', 'system_admin']
  );
  assert.equal(
    defaultDispatch.workspaceCategories.find(c => c.id === 'work_order_ops')?.displayMode,
    'standalone'
  );
  assert.equal(
    defaultDispatch.workspaceCategories.find(c => c.id === 'contractor_field_ops')?.displayMode,
    'accordion'
  );
  assert.equal(
    defaultDispatch.workspaceCategories.find(c => c.id === 'reports_analytics')?.displayMode,
    'accordion'
  );
  assert.equal(
    defaultDispatch.workspaceCategories.find(c => c.id === 'system_admin')?.displayMode,
    'standalone'
  );
  assert.deepEqual(
    defaultDispatch.standaloneWorkspaceItems.map(i => i.item.id),
    ['form_sameday', 'setup']
  );

  // 2) Dispatch with delete_wo_data granted -> database_integrity has 1 menu -> becomes standalone!
  const dispatchWithDeletePerm = runProductionSidebarWorkspace(legacySavedDoc, 'dispatch', [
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
    ['form_sameday', 'database_management', 'setup']
  );
});

test('Stage 1 Leader layout: puts Assign WO in mainMenus (merged with leader_portal), splits Tim & kuota and Pantauan lapangan, shows quota_settings read-only, and promotes 1-menu groups to standalone', () => {
  // Even if legacy persisted doc lacked quota_settings or kept quota_settings super_admin-only
  const legacySavedDoc = normalizeNavigationDoc({
    ...DEFAULT_NAVIGATION_DOC,
    submenuItems: DEFAULT_SUBMENU_ITEMS.filter(s => s.id !== 'quota_settings')
  });

  const leaderWorkspace = runProductionSidebarWorkspace(legacySavedDoc, 'leader');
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
      s.categoryId === 'work_order_ops' || s.categoryId === 'contractor_field_ops' || s.categoryId === 'reports_analytics'
        ? { ...s, visible: s.id === 'wo_assignment' || s.id === 'reassign_wo' }
        : s
    )
  };
  const singleLeader = runProductionSidebarWorkspace(singleLeaderDoc, 'leader');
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
  const installerWorkspace = runProductionSidebarWorkspace(normalized, 'installer');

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
  const leaderHiddenQuota = runProductionSidebarWorkspace(hiddenQuotaDoc, 'leader');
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

  // Verify App.tsx route guards & 1A landing pages remain consistent
  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /resolvePostLoginLandingTab/);
  const loginLandingSrc = readSrc('src/utils/loginLanding.ts');
  assert.match(loginLandingSrc, /normRole === 'installer' \? 'installer_dashboard' : 'dashboard'/);
  assert.match(appSrc, /case 'login_logs':/);
  assert.match(appSrc, /currentUser\.role === 'dispatch' && hasPermission\('delete_wo_data'\)/);

  // Verify Leader quota_settings view is strictly read-only without contractor dropdown or edit triggers
  const quotaSettingsSrc = readSrc('src/components/workforce/QuotaSettingsView.tsx');
  const readOnlyStart = quotaSettingsSrc.indexOf('data-testid="leader-quota-readonly-view"');
  const superAdminStart = quotaSettingsSrc.indexOf('{isSuperAdminRole && (');
  assert.ok(readOnlyStart > 0 && superAdminStart > readOnlyStart);
  const readOnlyBlock = quotaSettingsSrc.slice(readOnlyStart, superAdminStart);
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
