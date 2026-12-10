import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CANONICAL_CATEGORIES,
  DEFAULT_NAVIGATION_DOC,
  DEFAULT_STANDALONE_MENUS,
  DEFAULT_SUBMENU_ITEMS
} from '../src/constants/defaultConfig.ts';
import { buildRoleNavigationWorkspace } from '../src/constants/roleNavigationLayout.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { DEFAULT_ROLE_PERMISSIONS, canAccessVerificationDesk } from '../src/services/authService.ts';
import { isSyncIndicatorAllowedOnTab } from '../src/services/globalRealtimeSyncService.ts';
import { PHASE0_BASELINE_MENU_SNAPSHOT, PHASE1_MENU_SNAPSHOT } from './sidebarBaselineSnapshot.test.ts';
import type { NavigationConfigDoc, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function projectFase1SidebarWithPerms(
  doc: NavigationConfigDoc,
  role: UserRole,
  overridePerms?: string[]
) {
  if (role === 'installer') {
    return buildRoleNavigationWorkspace([], [], role);
  }
  const permSet = new Set<string>(overridePerms ?? DEFAULT_ROLE_PERMISSIONS[role] ?? []);
  const hasPermission = (p: string) => permSet.has(p);

  const DISPATCH_GRANTABLE_PERM_MAP: Record<string, string> = {
    audit_logs: 'view_audit_logs',
    ui_builder: 'ui_configuration',
    users: 'manage_users',
    import: 'import_data',
    import_excel: 'import_data',
    system_health: 'system_health'
  };

  const canAccessMenuId = (menuId: string): boolean => {
    if (menuId === 'tickets') return ['super_admin', 'dispatch'].includes(role);
    if (menuId === 'verification_desk') return canAccessVerificationDesk(role, hasPermission as any);
    if (menuId === 'overdue_wo') return ['super_admin', 'dispatch', 'leader'].includes(role);
    if (menuId === 'quota_settings') return role === 'super_admin' || role === 'leader';
    if (
      menuId === 'staff_attendance' ||
      menuId === 'login_logs' ||
      menuId === 'data_sync' ||
      menuId === 'database_sync' ||
      menuId === 'offline_sync' ||
      menuId === 'sheets_sync'
    ) {
      return role === 'super_admin';
    }
    if (menuId === 'staff_leave_schedule') return ['super_admin', 'dispatch', 'leader'].includes(role);
    if (menuId === 'installer_mgmt') return role === 'super_admin' || role === 'leader';
    if (menuId === 'database_management' || menuId === 'data_deletion') {
      return (
        role === 'super_admin' ||
        (role === 'dispatch' &&
          (hasPermission('delete_wo_data') || hasPermission('database_management')))
      );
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
    return reqPerm ? hasPermission(reqPerm) : true;
  };

  const filteredStandalone = (doc.standaloneMenus || []).filter(item => {
    if (!item || item.visible === false) return false;
    if (item.id === 'login_logs' && role !== 'super_admin') return false;
    if (item.id === 'quota_settings' && role !== 'super_admin' && role !== 'leader') return false;
    if (item.id === 'templates' && role !== 'super_admin' && role !== 'dispatch') return false;
    if (item.id === 'database_management') return canAccessMenuId('database_management');
    if (role === 'dispatch' && DISPATCH_GRANTABLE_PERM_MAP[item.id]) return canAccessMenuId(item.id);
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
    .map(cat => ({
      ...cat,
      submenus: (doc.submenuItems || []).filter(sub => {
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
        if (role === 'dispatch' && DISPATCH_GRANTABLE_PERM_MAP[subId]) return canAccessMenuId(subId);
        if (Array.isArray(sub.roles) && sub.roles.length > 0 && !sub.roles.includes(role)) return false;
        return canAccessMenuId(subId);
      })
    }))
    .filter(cat => cat.submenus.length > 0);

  return buildRoleNavigationWorkspace(filteredStandalone, filteredCats, role);
}

test('Fase 1 preserves every Fase 0 baseline access (except consolidated sync wrapper and merged leader_portal duplicate)', () => {
  const flattenIds = (snap: typeof PHASE0_BASELINE_MENU_SNAPSHOT.super_admin) => [
    ...snap.mainMenus.map(m => m.id),
    ...snap.workspaceGroups.flatMap(g => g.items.map(i => i.id))
  ];

  // 1. Super Admin: 3 sync menus wrapped into data_sync, everything else 1:1 preserved
  const saBase = flattenIds(PHASE0_BASELINE_MENU_SNAPSHOT.super_admin);
  const saPhase1 = flattenIds(PHASE1_MENU_SNAPSHOT.super_admin);
  for (const id of saBase) {
    if (id === 'database_sync' || id === 'offline_sync' || id === 'sheets_sync') {
      assert.ok(saPhase1.includes('data_sync'));
    } else {
      assert.ok(saPhase1.includes(id), `Super Admin lost baseline access to ${id}`);
    }
  }
  assert.ok(saPhase1.includes('report_installer'));
  assert.ok(saPhase1.includes('staff_attendance'));
  const saContractor = PHASE1_MENU_SNAPSHOT.super_admin.workspaceGroups.find(
    g => g.id === 'contractor_field_ops'
  );
  assert.ok(saContractor);
  const saMapsIdx = saContractor.items.findIndex(i => i.id === 'monitoring_maps');
  const saSlaIdx = saContractor.items.findIndex(i => i.id === 'sla_monitoring');
  assert.equal(saSlaIdx, saMapsIdx + 1, 'sla_monitoring must sit beside monitoring_maps');

  // 2. Dispatch: 100% baseline parity including setup ('App Setting') and sla_monitoring beside maps
  assert.deepEqual(PHASE1_MENU_SNAPSHOT.dispatch, PHASE0_BASELINE_MENU_SNAPSHOT.dispatch);
  const dispContractor = PHASE1_MENU_SNAPSHOT.dispatch.workspaceGroups.find(
    g => g.id === 'contractor_field_ops'
  );
  assert.ok(dispContractor);
  const dispMapsIdx = dispContractor.items.findIndex(i => i.id === 'monitoring_maps');
  const dispSlaIdx = dispContractor.items.findIndex(i => i.id === 'sla_monitoring');
  assert.equal(dispSlaIdx, dispMapsIdx + 1);

  // 3. Leader: baseline accesses preserved, leader_portal merged into wo_assignment (same screen)
  const leaderBase = flattenIds(PHASE0_BASELINE_MENU_SNAPSHOT.leader);
  const leaderPhase1 = flattenIds(PHASE1_MENU_SNAPSHOT.leader);
  for (const id of leaderBase) {
    if (id === 'leader_portal') {
      assert.ok(leaderPhase1.includes('wo_assignment'));
    } else {
      assert.ok(leaderPhase1.includes(id), `Leader lost baseline access to ${id}`);
    }
  }
  const leaderFieldMon = PHASE1_MENU_SNAPSHOT.leader.workspaceGroups.find(
    g => g.id === 'leader_field_monitoring'
  );
  assert.ok(leaderFieldMon);
  const leaderMapsIdx = leaderFieldMon.items.findIndex(i => i.id === 'monitoring_maps');
  const leaderSlaIdx = leaderFieldMon.items.findIndex(i => i.id === 'sla_monitoring');
  assert.equal(leaderSlaIdx, leaderMapsIdx + 1);

  // 4. Installer: 4-item bottom nav unchanged
  assert.deepEqual(PHASE1_MENU_SNAPSHOT.installer, PHASE0_BASELINE_MENU_SNAPSHOT.installer);
});

test('Fase 1 Dispatch dynamic permission visibility (permMap/hasPermission) unlocks Database, audit_logs, users, import, ui_builder, system_health while keeping login_logs blocked', () => {
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  // Default dispatch: none of those extra permissioned menus appear
  const defaultWs = projectFase1SidebarWithPerms(doc, 'dispatch');
  const defaultIds = new Set([
    ...defaultWs.mainMenus.map(m => m.id),
    ...defaultWs.workspaceCategories.flatMap(c => c.submenus.map(s => s.id))
  ]);
  for (const restricted of ['database_management', 'audit_logs', 'users', 'import', 'ui_builder', 'system_health', 'login_logs']) {
    assert.equal(defaultIds.has(restricted), false, `Default dispatch must not see ${restricted}`);
  }

  // Granted delete_wo_data + view_audit_logs + manage_users + import_data + ui_configuration + system_health
  const elevatedWs = projectFase1SidebarWithPerms(doc, 'dispatch', [
    ...DEFAULT_ROLE_PERMISSIONS.dispatch,
    'delete_wo_data',
    'view_audit_logs',
    'manage_users',
    'import_data',
    'ui_configuration',
    'system_health'
  ]);
  const elevatedIds = new Set([
    ...elevatedWs.mainMenus.map(m => m.id),
    ...elevatedWs.workspaceCategories.flatMap(c => c.submenus.map(s => s.id))
  ]);
  for (const unlocked of ['database_management', 'audit_logs', 'users', 'import', 'ui_builder', 'system_health']) {
    assert.equal(elevatedIds.has(unlocked), true, `Dispatch with permission must see ${unlocked}`);
  }
  assert.equal(elevatedIds.has('login_logs'), false, 'Dispatch must NEVER see login_logs');

  // Verify database_integrity becomes standalone when dispatch has delete_wo_data
  const dbGroup = elevatedWs.workspaceCategories.find(c => c.id === 'database_integrity');
  assert.ok(dbGroup);
  assert.equal(dbGroup.displayMode, 'standalone');
  assert.deepEqual(
    dbGroup.submenus.map(s => s.id),
    ['database_management']
  );
});

test('Fase 1 migration: legacy Supabase navigation_doc with database_sync/offline_sync/sheets_sync upgrades cleanly to data_sync and preserves visibility', () => {
  const legacyDoc: NavigationConfigDoc = {
    categories: DEFAULT_CANONICAL_CATEGORIES.map(c => ({ ...c })),
    standaloneMenus: DEFAULT_STANDALONE_MENUS.map(m => ({ ...m })),
    submenuItems: [
      ...DEFAULT_SUBMENU_ITEMS.filter(s => s.id !== 'data_sync'),
      {
        id: 'database_sync',
        label: 'Monitoring Sinkronisasi',
        icon: 'RefreshCw',
        categoryId: 'database_integrity',
        order: 2,
        visible: true,
        roles: ['super_admin']
      },
      {
        id: 'offline_sync',
        label: 'Offline Sync Engine',
        icon: 'RefreshCw',
        categoryId: 'database_integrity',
        order: 3,
        visible: true,
        roles: ['super_admin']
      },
      {
        id: 'sheets_sync',
        label: 'Google Sheets Sync',
        icon: 'FileSpreadsheet',
        categoryId: 'database_integrity',
        order: 4,
        visible: true,
        roles: ['super_admin']
      }
    ],
    accordionSettings: { allowMultipleOpenGroups: true },
    navigationVersion: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'LegacyUser'
  };

  const normalized = normalizeNavigationDoc(legacyDoc);
  const dataSyncSub = normalized.submenuItems.find(s => s.id === 'data_sync');
  assert.ok(dataSyncSub);
  assert.equal(dataSyncSub.label, 'Sinkronisasi data');
  assert.equal(dataSyncSub.categoryId, 'database_integrity');
  assert.deepEqual(dataSyncSub.roles, ['super_admin']);
  assert.equal(normalized.submenuItems.some(s => s.id === 'database_sync'), false);
  assert.equal(normalized.submenuItems.some(s => s.id === 'offline_sync'), false);
  assert.equal(normalized.submenuItems.some(s => s.id === 'sheets_sync'), false);

  const reportInst = normalized.submenuItems.find(s => s.id === 'report_installer');
  assert.deepEqual(reportInst?.roles, ['super_admin']);
});

test('Fase 1 DataSyncHubView wrapper, baseline label preservation, and route parity', () => {
  const hubSrc = readSrc('src/components/database/DataSyncHubView.tsx');
  assert.match(hubSrc, /DatabaseSyncMonitoringView/);
  assert.match(hubSrc, /OfflineSyncCenterView/);
  assert.match(hubSrc, /GoogleSheetsSyncView/);
  assert.match(hubSrc, /currentUser\?\.role !== 'super_admin'/);

  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /case 'data_sync':/);
  assert.match(appSrc, /<DataSyncHubView initialTab="database_sync"/);
  assert.match(appSrc, /<DataSyncHubView initialTab="offline_sync"/);
  assert.match(appSrc, /<DataSyncHubView initialTab="sheets_sync"/);
  assert.match(appSrc, /hasPermission\('import_data'\)/);
  assert.match(appSrc, /hasPermission\('view_audit_logs'\)/);

  const headerSrc = readSrc('src/components/layout/Header.tsx');
  assert.match(headerSrc, /data_sync:\s*'Sinkronisasi Data'/);

  const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
  assert.match(sidebarSrc, /Menu utama/);
  assert.match(sidebarSrc, /Ruang kerja/);
  assert.match(sidebarSrc, /DISPATCH_GRANTABLE_PERM_MAP/);
  assert.match(sidebarSrc, /activeTab === 'wo_assignment' \|\| activeTab === 'leader_portal'/);

  // Baseline item labels preserved (not yet renamed to Bottom Nav labels)
  const ticketsMenu = DEFAULT_STANDALONE_MENUS.find(m => m.id === 'tickets');
  const contactMenu = DEFAULT_STANDALONE_MENUS.find(m => m.id === 'contact_centre');
  const setupMenu = DEFAULT_SUBMENU_ITEMS.find(m => m.id === 'setup');
  assert.equal(ticketsMenu?.label, 'Ticket MyRepublic');
  assert.equal(contactMenu?.label, 'Contact Centre');
  assert.equal(setupMenu?.label, 'App Setting');

  // Realtime sync indicator allowed on data_sync and legacy sync IDs
  assert.equal(isSyncIndicatorAllowedOnTab('data_sync'), true);
  assert.equal(isSyncIndicatorAllowedOnTab('database_sync'), true);
  assert.equal(isSyncIndicatorAllowedOnTab('offline_sync'), true);
});
