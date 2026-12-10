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
  DEFAULT_SUBMENU_ITEMS
} from '../src/constants/defaultConfig.ts';
import { buildRoleNavigationWorkspace } from '../src/constants/roleNavigationLayout.ts';
import {
  normalizeNavigationDoc,
  sanitizeNavCategories,
  sanitizeStandaloneMenus,
  sanitizeSubmenuItems
} from '../src/utils/navigationDocSanitizer.ts';
import { DEFAULT_ROLE_PERMISSIONS, canAccessVerificationDesk } from '../src/services/authService.ts';
import { InstallerBottomNav } from '../src/components/layout/InstallerBottomNav.tsx';
import type { NavigationConfigDoc, UserRole } from '../src/types/index.ts';

export interface SnapshotMenuItem {
  order: number;
  id: string;
  label: string;
}

export interface SnapshotGroup {
  order: number;
  id: string;
  name: string;
  displayMode: 'accordion' | 'standalone';
  items: SnapshotMenuItem[];
}

export interface RoleMenuBaselineSnapshot {
  role: UserRole;
  hasSidebar: boolean;
  mainMenus: SnapshotMenuItem[];
  workspaceGroups: SnapshotGroup[];
  bottomNavItems?: SnapshotMenuItem[];
}

/**
 * Mirrors Sidebar.tsx (baseline pre-upgrade) RBAC filtering + buildRoleNavigationWorkspace
 * against the initial UIConfigContext navigation state (DEFAULT_CANONICAL_CATEGORIES /
 * DEFAULT_STANDALONE_MENUS / DEFAULT_SUBMENU_ITEMS).
 */
function resolveCurrentVisibleMenus(
  doc: NavigationConfigDoc,
  role: UserRole
): RoleMenuBaselineSnapshot {
  if (role === 'installer') {
    const ws = buildRoleNavigationWorkspace([], [], role);
    const html = renderToStaticMarkup(
      React.createElement(InstallerBottomNav, {
        activeTab: 'installer_dashboard',
        onTabChange: () => {}
      })
    );
    const labelMatches = Array.from(
      html.matchAll(/<span class="relative z-10[^"]*">([^<]+)<\/span>/g)
    ).map(m => m[1]);

    return {
      role,
      hasSidebar: ws.hasSidebar,
      mainMenus: [],
      workspaceGroups: [],
      bottomNavItems: [
        { order: 1, id: 'installer_dashboard', label: labelMatches[0] || 'Dashboard' },
        { order: 2, id: 'installer_tasks', label: labelMatches[1] || 'Tugas Saya' },
        { order: 3, id: 'installer_whatsapp', label: labelMatches[2] || 'WhatsApp' },
        { order: 4, id: 'installer_chat', label: labelMatches[3] || 'Live Chat' }
      ]
    };
  }

  const permSet = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);
  const hasPermission = (perm: string) => permSet.has(perm);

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

  const list = doc.standaloneMenus.map(m => ({ ...m }));
  if (!list.some(m => m && m.id === 'verification_desk') && (role === 'super_admin' || role === 'dispatch')) {
    const legacySub = doc.submenuItems.find(s => s && s.id === 'verification_desk');
    list.push({
      id: 'verification_desk',
      label: legacySub?.label || 'Antrean Verifikasi',
      icon: legacySub?.icon || 'Inbox',
      order: 5,
      visible: legacySub?.visible !== undefined ? legacySub.visible : true,
      roles:
        Array.isArray(legacySub?.roles) && legacySub.roles.length > 0
          ? legacySub.roles
          : ['super_admin', 'dispatch']
    });
  }

  const existingOverdueWo = list.find(m => m && m.id === 'overdue_wo');
  if (!existingOverdueWo && ['super_admin', 'dispatch', 'leader'].includes(role)) {
    list.push({
      id: 'overdue_wo',
      label: 'Overdue WO',
      icon: 'AlertTriangle',
      order: 4,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    });
  } else if (existingOverdueWo && String(existingOverdueWo.label || '').trim() === 'OVERDUE WO') {
    existingOverdueWo.label = 'Overdue WO';
  }

  const filteredStandalone = list
    .filter(item => {
      if (!item || item.visible === false) return false;
      const itemId = String(item.id || '').toLowerCase();
      if (itemId === 'schedule' || itemId === 'schedule_calendar') return false;
      if (item.id === 'login_logs' && role !== 'super_admin') return false;
      if (item.id === 'quota_settings' && role !== 'super_admin' && role !== 'leader') return false;
      if (item.id === 'templates' && role !== 'super_admin' && role !== 'dispatch') return false;
      if (item.id === 'database_management') return canAccessMenuId('database_management');
      if (role === 'dispatch' && DISPATCH_GRANTABLE_PERM_MAP[item.id]) return canAccessMenuId(item.id);
      if (Array.isArray(item.roles) && item.roles.length > 0 && !item.roles.includes(role)) return false;
      if (!canAccessMenuId(item.id)) return false;
      return true;
    })
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const isDispatchOrLeader = role === 'dispatch' || role === 'leader';
  const filteredCats = doc.categories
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
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(cat => {
      const catId = String(cat.id || '');
      const matchingSubmenus = doc.submenuItems
        .filter(sub => {
          if (!sub || String(sub.categoryId || '') !== catId) return false;
          if (sub.visible === false) return false;
          const subId = String(sub.id || '');
          const subCatId = String(sub.categoryId || '');
          if (subId === 'schedule' || subId === 'schedule_calendar' || subId === 'verification_desk') {
            return false;
          }
          if (role === 'dispatch' && (subCatId === 'installer' || subId === 'report_installer' || subId === 'installer_mgmt')) {
            return false;
          }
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
          if (!canAccessMenuId(subId)) return false;
          return true;
        })
        .sort((a, b) => (a.order || 0) - (b.order || 0));

      return { ...cat, submenus: matchingSubmenus };
    })
    .filter(cat => cat.submenus.length > 0);

  const ws = buildRoleNavigationWorkspace(filteredStandalone, filteredCats, role);

  return {
    role,
    hasSidebar: ws.hasSidebar,
    mainMenus: ws.mainMenus.map((item, idx) => ({
      order: idx + 1,
      id: item.id,
      label: item.label
    })),
    workspaceGroups: ws.workspaceCategories.map((cat, gIdx) => ({
      order: gIdx + 1,
      id: cat.id,
      name: cat.name,
      displayMode: cat.displayMode,
      items: cat.submenus.map((sub, sIdx) => ({
        order: sIdx + 1,
        id: sub.id,
        label: sub.label
      }))
    }))
  };
}

export const PHASE0_BASELINE_MENU_SNAPSHOT: Record<UserRole, RoleMenuBaselineSnapshot> = {
  super_admin: {
    role: 'super_admin',
    hasSidebar: true,
    mainMenus: [
      { order: 1, id: 'dashboard', label: 'Dashboard Monitoring' },
      { order: 2, id: 'tickets', label: 'Ticket MyRepublic' },
      { order: 3, id: 'contact_centre', label: 'Contact Centre' },
      { order: 4, id: 'overdue_wo', label: 'Overdue WO' },
      { order: 5, id: 'verification_desk', label: 'Antrean Verifikasi' }
    ],
    workspaceGroups: [
      {
        order: 1,
        id: 'work_order_ops',
        name: 'Work Order Operations',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'import', label: 'Import Data WO' },
          { order: 2, id: 'report_data_wo', label: 'Report Data WO' }
        ]
      },
      {
        order: 2,
        id: 'contractor_field_ops',
        name: 'Contractor & Field Operations',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'leader_portal', label: 'Dashboard Leader' },
          { order: 2, id: 'progress_dashboard', label: 'Dashboard Progress WO' },
          { order: 3, id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor' },
          { order: 4, id: 'location_basecamp', label: 'Kontraktor & Basecamp' },
          { order: 5, id: 'monitoring_maps', label: 'Monitoring Maps' },
          { order: 6, id: 'sla_monitoring', label: 'Monitoring SLA Kontraktor & Vendor' },
          { order: 7, id: 'quota_settings', label: 'Pengaturan Kuota' },
          { order: 8, id: 'installer_mgmt', label: 'Management Installer' },
          { order: 9, id: 'report_installer', label: 'Report Installer' },
          { order: 10, id: 'staff_leave_schedule', label: 'Cuti & Jadwal Staf' }
        ]
      },
      {
        order: 3,
        id: 'database_integrity',
        name: 'Database & Data Integrity',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'database_management', label: 'Database Application' },
          { order: 2, id: 'database_sync', label: 'Monitoring Sinkronisasi' },
          { order: 3, id: 'offline_sync', label: 'Offline Sync Engine' },
          { order: 4, id: 'sheets_sync', label: 'Google Sheets Sync' }
        ]
      },
      {
        order: 4,
        id: 'system_admin',
        name: 'System Administration',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'users', label: 'Management User' },
          { order: 2, id: 'management_role', label: 'Management Role' },
          { order: 3, id: 'droplist_management', label: 'Kategori Report' },
          { order: 4, id: 'setup', label: 'App Setting' },
          { order: 5, id: 'nav_config', label: 'Konfigurasi Menu Navigasi' },
          { order: 6, id: 'ui_builder', label: 'UI Configuration Builder' },
          { order: 7, id: 'audit_logs', label: 'Audit Log & History' },
          { order: 8, id: 'login_logs', label: 'Login Log' },
          { order: 9, id: 'staff_attendance', label: 'Absensi & Monitoring Staf' },
          { order: 10, id: 'system_health', label: 'System Health' },
          { order: 11, id: 'templates', label: 'WhatsApp Templates' },
          { order: 12, id: 'workflows', label: 'Workflow Automation' },
          { order: 13, id: 'sound_settings', label: 'Pengaturan Notifikasi' }
        ]
      }
    ]
  },

  dispatch: {
    role: 'dispatch',
    hasSidebar: true,
    mainMenus: [
      { order: 1, id: 'dashboard', label: 'Dashboard Monitoring' },
      { order: 2, id: 'tickets', label: 'Ticket MyRepublic' },
      { order: 3, id: 'contact_centre', label: 'Contact Centre' },
      { order: 4, id: 'overdue_wo', label: 'Overdue WO' },
      { order: 5, id: 'verification_desk', label: 'Antrean Verifikasi' }
    ],
    workspaceGroups: [
      {
        order: 1,
        id: 'work_order_ops',
        name: 'Work Order Operations',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'form_sameday', label: 'Form Sameday' },
          { order: 2, id: 'report_data_wo', label: 'Report Data WO' }
        ]
      },
      {
        order: 2,
        id: 'contractor_field_ops',
        name: 'Contractor & Field Operations',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'progress_dashboard', label: 'Dashboard Progress WO' },
          { order: 2, id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor' },
          { order: 3, id: 'location_basecamp', label: 'Kontraktor & Basecamp' },
          { order: 4, id: 'monitoring_maps', label: 'Monitoring Maps' },
          { order: 5, id: 'sla_monitoring', label: 'Monitoring SLA Kontraktor & Vendor' },
          { order: 6, id: 'staff_leave_schedule', label: 'Cuti & Jadwal Staf' }
        ]
      },
      {
        order: 3,
        id: 'system_admin',
        name: 'System Administration',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'droplist_management', label: 'Kategori Report' },
          { order: 2, id: 'setup', label: 'App Setting' },
          { order: 3, id: 'templates', label: 'WhatsApp Templates' },
          { order: 4, id: 'workflows', label: 'Workflow Automation' },
          { order: 5, id: 'sound_settings', label: 'Pengaturan Notifikasi' }
        ]
      }
    ]
  },

  leader: {
    role: 'leader',
    hasSidebar: true,
    mainMenus: [
      { order: 1, id: 'dashboard', label: 'Dashboard Monitoring' },
      { order: 2, id: 'contact_centre', label: 'Contact Centre' },
      { order: 3, id: 'overdue_wo', label: 'Overdue WO' }
    ],
    workspaceGroups: [
      {
        order: 1,
        id: 'contractor_field_ops',
        name: 'Contractor & Field Operations',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'wo_assignment', label: 'Assign WO' },
          { order: 2, id: 'reassign_wo', label: 'Reassign WO' },
          { order: 3, id: 'leader_portal', label: 'Dashboard Leader' },
          { order: 4, id: 'progress_dashboard', label: 'Dashboard Progress WO' },
          { order: 5, id: 'installer_mgmt', label: 'Management Installer' },
          { order: 6, id: 'quota_settings', label: 'Pengaturan Kuota' },
          { order: 7, id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor' },
          { order: 8, id: 'location_basecamp', label: 'Kontraktor & Basecamp' },
          { order: 9, id: 'monitoring_maps', label: 'Monitoring Maps' },
          { order: 10, id: 'sla_monitoring', label: 'Monitoring SLA Kontraktor & Vendor' },
          { order: 11, id: 'staff_leave_schedule', label: 'Cuti & Jadwal Staf' }
        ]
      }
    ]
  },

  installer: {
    role: 'installer',
    hasSidebar: false,
    mainMenus: [],
    workspaceGroups: [],
    bottomNavItems: [
      { order: 1, id: 'installer_dashboard', label: 'Dashboard' },
      { order: 2, id: 'installer_tasks', label: 'Tugas Saya' },
      { order: 3, id: 'installer_whatsapp', label: 'WhatsApp' },
      { order: 4, id: 'installer_chat', label: 'Live Chat' }
    ]
  }
};

export const PHASE1_MENU_SNAPSHOT: Record<UserRole, RoleMenuBaselineSnapshot> = {
  super_admin: {
    role: 'super_admin',
    hasSidebar: true,
    mainMenus: PHASE0_BASELINE_MENU_SNAPSHOT.super_admin.mainMenus,
    workspaceGroups: [
      PHASE0_BASELINE_MENU_SNAPSHOT.super_admin.workspaceGroups[0],
      PHASE0_BASELINE_MENU_SNAPSHOT.super_admin.workspaceGroups[1],
      {
        order: 3,
        id: 'database_integrity',
        name: 'Database & Data Integrity',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'database_management', label: 'Database Application' },
          { order: 2, id: 'data_sync', label: 'Sinkronisasi data' }
        ]
      },
      PHASE0_BASELINE_MENU_SNAPSHOT.super_admin.workspaceGroups[3]
    ]
  },

  dispatch: PHASE0_BASELINE_MENU_SNAPSHOT.dispatch,

  leader: {
    role: 'leader',
    hasSidebar: true,
    mainMenus: [
      { order: 1, id: 'dashboard', label: 'Dashboard Monitoring' },
      { order: 2, id: 'wo_assignment', label: 'Assign WO' },
      { order: 3, id: 'overdue_wo', label: 'Overdue WO' },
      { order: 4, id: 'contact_centre', label: 'Contact Centre' }
    ],
    workspaceGroups: [
      {
        order: 1,
        id: 'leader_team_quota',
        name: 'Tim & kuota',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'reassign_wo', label: 'Reassign WO' },
          { order: 2, id: 'installer_mgmt', label: 'Management Installer' },
          { order: 3, id: 'quota_settings', label: 'Pengaturan Kuota' },
          { order: 4, id: 'staff_leave_schedule', label: 'Cuti & Jadwal Staf' }
        ]
      },
      {
        order: 2,
        id: 'leader_field_monitoring',
        name: 'Pantauan lapangan',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'progress_dashboard', label: 'Dashboard Progress WO' },
          { order: 2, id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor' },
          { order: 3, id: 'location_basecamp', label: 'Kontraktor & Basecamp' },
          { order: 4, id: 'monitoring_maps', label: 'Monitoring Maps' },
          { order: 5, id: 'sla_monitoring', label: 'Monitoring SLA Kontraktor & Vendor' }
        ]
      }
    ]
  },

  installer: PHASE0_BASELINE_MENU_SNAPSHOT.installer
};

test('Fase 1 Navigation Snapshot: visible menus (id + label + order) match approved Fase 1 structure and preserve baseline access', () => {
  const initialCategories = sanitizeNavCategories(DEFAULT_CANONICAL_CATEGORIES);
  const initialDoc: NavigationConfigDoc = {
    categories: initialCategories,
    standaloneMenus: sanitizeStandaloneMenus(DEFAULT_STANDALONE_MENUS),
    submenuItems: sanitizeSubmenuItems(
      DEFAULT_SUBMENU_ITEMS,
      new Set(initialCategories.map(c => c.id))
    ),
    accordionSettings: { allowMultipleOpenGroups: true },
    navigationVersion: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'Fase1'
  };
  const normalizedDoc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
    const fromInitial = resolveCurrentVisibleMenus(initialDoc, role);
    const fromNormalized = resolveCurrentVisibleMenus(normalizedDoc, role);
    assert.deepEqual(fromInitial, fromNormalized, `Initial vs normalized doc mismatch for ${role}`);
    assert.deepEqual(
      fromInitial,
      PHASE1_MENU_SNAPSHOT[role],
      `Fase 1 menu snapshot mismatch for ${role}`
    );
  }
});

test('Fase 0 Baseline styling metrics remain untouched during Fase 1 (Phase 2 handles styling)', () => {
  const root = process.cwd();
  const sidebarPath = path.join(root, 'src/components/layout/Sidebar.tsx');
  const sidebarDir = path.join(root, 'src/components/layout/sidebar');
  const files = [
    sidebarPath,
    ...fs.readdirSync(sidebarDir).sort().map(f => path.join(sidebarDir, f))
  ];

  const darkHexPattern = /dark:(?:[a-z0-9_-]+:)*[a-z0-9_-]+-\[[^\]]*#[0-9a-fA-F]{3,8}[^\]]*\]/g;
  const counts: Record<string, { lines: number; darkHexClasses: number }> = {};
  let totalDarkHex = 0;

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file).replace(/\\/g, '/');
    const lines = content.split(/\r?\n/).length;
    const matches = content.match(darkHexPattern) || [];
    counts[rel] = { lines, darkHexClasses: matches.length };
    totalDarkHex += matches.length;
  }

  assert.equal(counts['src/components/layout/Sidebar.tsx'].darkHexClasses, 38);
  assert.equal(totalDarkHex, 298);
});
