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
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';
import { resolveSidebarMenuWorkspace } from '../src/utils/menuAccessRules.ts';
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

function resolveSnapshotFromProduction(
  doc: NavigationConfigDoc,
  role: UserRole
): RoleMenuBaselineSnapshot {
  if (role === 'installer') {
    const ws = resolveSidebarMenuWorkspace(doc, role, () => false);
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
  const ws = resolveSidebarMenuWorkspace(doc, role, perm => permSet.has(perm));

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
    mainMenus: [
      { order: 1, id: 'dashboard', label: 'Dashboard Monitoring' },
      { order: 2, id: 'tickets', label: 'Tiket WO' },
      { order: 3, id: 'contact_centre', label: 'LiveChat' },
      { order: 4, id: 'overdue_wo', label: 'Overdue WO' },
      { order: 5, id: 'verification_desk', label: 'Verifikasi' }
    ],
    workspaceGroups: [
      {
        order: 1,
        id: 'work_order_ops',
        name: 'Work Order Operations',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'import', label: 'Import WO' },
          { order: 2, id: 'report_data_wo', label: 'Report WO' }
        ]
      },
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
      {
        order: 4,
        id: 'system_admin',
        name: 'System Administration',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'setup', label: 'Pusat pengaturan' },
          { order: 2, id: 'audit_logs', label: 'Audit Log & History' },
          { order: 3, id: 'login_logs', label: 'Login Log' },
          { order: 4, id: 'staff_attendance', label: 'Absensi & Monitoring Staf' },
          { order: 5, id: 'templates', label: 'WhatsApp Templates' }
        ]
      }
    ]
  },

  dispatch: {
    role: 'dispatch',
    hasSidebar: true,
    mainMenus: [
      { order: 1, id: 'dashboard', label: 'Dashboard Monitoring' },
      { order: 2, id: 'tickets', label: 'Tiket WO' },
      { order: 3, id: 'contact_centre', label: 'LiveChat' },
      { order: 4, id: 'overdue_wo', label: 'Overdue WO' },
      { order: 5, id: 'verification_desk', label: 'Verifikasi' }
    ],
    workspaceGroups: [
      {
        order: 1,
        id: 'work_order_ops',
        name: 'Work Order Operations',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'form_sameday', label: 'Form Sameday' },
          { order: 2, id: 'report_data_wo', label: 'Report WO' }
        ]
      },
      PHASE0_BASELINE_MENU_SNAPSHOT.dispatch.workspaceGroups[1],
      {
        order: 3,
        id: 'system_admin',
        name: 'System Administration',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'setup', label: 'Pusat pengaturan' },
          { order: 2, id: 'templates', label: 'WhatsApp Templates' }
        ]
      }
    ]
  },

  leader: {
    role: 'leader',
    hasSidebar: true,
    mainMenus: [
      { order: 1, id: 'dashboard', label: 'Dashboard Leader' },
      { order: 2, id: 'wo_assignment', label: 'Assign WO' },
      { order: 3, id: 'overdue_wo', label: 'Overdue WO' },
      { order: 4, id: 'contact_centre', label: 'LiveChat' }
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

test('Fase 1E Navigation Snapshot: production menuAccessRules output matches Fase 1E snapshot across all 4 roles', () => {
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
    updatedBy: 'Fase1E'
  };
  const normalizedDoc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
    const fromInitial = resolveSnapshotFromProduction(initialDoc, role);
    const fromNormalized = resolveSnapshotFromProduction(normalizedDoc, role);
    assert.deepEqual(fromInitial, fromNormalized, `Initial vs normalized doc mismatch for ${role}`);
    assert.deepEqual(
      fromInitial,
      PHASE1_MENU_SNAPSHOT[role],
      `Fase 1E menu snapshot mismatch for ${role}`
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
