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

export const PHASE0_BASELINE_MENU_SNAPSHOT: Record<UserRole, RoleMenuBaselineSnapshot> = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/sidebarBaselinePhase0.json'), 'utf8')
);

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
        name: 'Operasi Work Order',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'wo_assignment', label: 'Assign WO' },
          { order: 2, id: 'reassign_wo', label: 'Reassign WO' },
          { order: 3, id: 'import', label: 'Import WO' }
        ]
      },
      {
        order: 2,
        id: 'contractor_field_ops',
        name: 'Kontraktor & lapangan',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'location_basecamp', label: 'Kontraktor & Basecamp' },
          { order: 2, id: 'monitoring_maps', label: 'Monitoring Maps' },
          { order: 3, id: 'installer_mgmt', label: 'Management Installer' },
          { order: 4, id: 'quota_settings', label: 'Pengaturan Kuota' },
          { order: 5, id: 'staff_leave_schedule', label: 'Jadwal' },
          { order: 6, id: 'staff_attendance', label: 'Absensi & Monitoring Staf' }
        ]
      },
      {
        order: 3,
        id: 'reports_analytics',
        name: 'Laporan & analitik',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'report_data_wo', label: 'Report WO' },
          { order: 2, id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor' },
          { order: 3, id: 'history_progress', label: 'Riwayat Progress WO' },
          { order: 4, id: 'sla_monitoring', label: 'Monitoring SLA Kontraktor & Vendor' },
          { order: 5, id: 'progress_dashboard', label: 'Dashboard Progress WO' }
        ]
      },
      {
        order: 4,
        id: 'database_integrity',
        name: 'Database',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'database_management', label: 'Database Application' },
          { order: 2, id: 'data_sync', label: 'Sinkronisasi data' },
          { order: 3, id: 'management_data_portal', label: 'Audit Kualitas Data & Backup' }
        ]
      },
      {
        order: 5,
        id: 'system_admin',
        name: 'Administrasi sistem',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'setup', label: 'Pusat pengaturan' },
          { order: 2, id: 'audit_logs', label: 'Audit Log & History' },
          { order: 3, id: 'login_logs', label: 'Login Log' }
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
        name: 'Operasi Work Order',
        displayMode: 'standalone',
        items: [
          { order: 1, id: 'form_sameday', label: 'Form Sameday' }
        ]
      },
      {
        order: 2,
        id: 'contractor_field_ops',
        name: 'Kontraktor & lapangan',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'location_basecamp', label: 'Kontraktor & Basecamp' },
          { order: 2, id: 'monitoring_maps', label: 'Monitoring Maps' },
          { order: 3, id: 'staff_leave_schedule', label: 'Jadwal' }
        ]
      },
      {
        order: 3,
        id: 'reports_analytics',
        name: 'Laporan & analitik',
        displayMode: 'accordion',
        items: [
          { order: 1, id: 'report_data_wo', label: 'Report WO' },
          { order: 2, id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor' },
          { order: 3, id: 'history_progress', label: 'Riwayat Progress WO' },
          { order: 4, id: 'sla_monitoring', label: 'Monitoring SLA Kontraktor & Vendor' },
          { order: 5, id: 'progress_dashboard', label: 'Dashboard Progress WO' }
        ]
      },
      {
        order: 4,
        id: 'system_admin',
        name: 'Administrasi sistem',
        displayMode: 'standalone',
        items: [
          { order: 1, id: 'setup', label: 'Pusat pengaturan' }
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
          { order: 4, id: 'staff_leave_schedule', label: 'Jadwal' }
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

test('Fase 1F Navigation Snapshot: production menuAccessRules output matches Fase 1F snapshot across all 4 roles', () => {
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
    updatedBy: 'Fase1F'
  };
  const normalizedDoc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  for (const role of ['super_admin', 'dispatch', 'leader', 'installer'] as const) {
    const fromInitial = resolveSnapshotFromProduction(initialDoc, role);
    const fromNormalized = resolveSnapshotFromProduction(normalizedDoc, role);
    assert.deepEqual(fromInitial, fromNormalized, `Initial vs normalized doc mismatch for ${role}`);
    assert.deepEqual(
      fromInitial,
      PHASE1_MENU_SNAPSHOT[role],
      `Fase 1F menu snapshot mismatch for ${role}`
    );
  }
});

test('Fase 1F Diff against frozen sidebarBaselinePhase0.json asserts every intentional change across all 4 roles', () => {
  const flatten = (snap: RoleMenuBaselineSnapshot) => [
    ...snap.mainMenus.map(m => ({ ...m, zone: 'main' as const, groupId: 'main', displayMode: 'standalone' as const })),
    ...snap.workspaceGroups.flatMap(g =>
      g.items.map(i => ({ ...i, zone: 'group' as const, groupId: g.id, displayMode: g.displayMode }))
    )
  ];

  const computeRoleDiff = (role: UserRole) => {
    const baseItems = flatten(PHASE0_BASELINE_MENU_SNAPSHOT[role]);
    const nextItems = flatten(PHASE1_MENU_SNAPSHOT[role]);
    const baseMap = new Map(baseItems.map(i => [i.id, i]));
    const nextMap = new Map(nextItems.map(i => [i.id, i]));

    const removed = baseItems.filter(i => !nextMap.has(i.id)).map(i => i.id).sort();
    const added = nextItems.filter(i => !baseMap.has(i.id)).map(i => i.id).sort();
    const renamed = nextItems
      .filter(i => baseMap.has(i.id) && baseMap.get(i.id)!.label !== i.label)
      .map(i => ({ id: i.id, from: baseMap.get(i.id)!.label, to: i.label }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const moved = nextItems
      .filter(i => baseMap.has(i.id) && baseMap.get(i.id)!.groupId !== i.groupId)
      .map(i => ({ id: i.id, fromGroup: baseMap.get(i.id)!.groupId, toGroup: i.groupId }))
      .sort((a, b) => a.id.localeCompare(b.id));

    return { removed, added, renamed, moved };
  };

  // 1. Super Admin intentional diff vs Phase 0 (Commit 3 7-group consolidation)
  const saDiff = computeRoleDiff('super_admin');
  assert.deepEqual(saDiff.removed, [
    'database_sync',
    'droplist_management',
    'leader_portal',
    'management_role',
    'nav_config',
    'offline_sync',
    'report_installer',
    'sheets_sync',
    'sound_settings',
    'system_health',
    'templates',
    'ui_builder',
    'users',
    'workflows'
  ]);
  assert.deepEqual(saDiff.added, [
    'data_sync',
    'history_progress',
    'management_data_portal',
    'reassign_wo',
    'wo_assignment'
  ]);
  assert.deepEqual(saDiff.renamed, [
    { id: 'contact_centre', from: 'Contact Centre', to: 'LiveChat' },
    { id: 'import', from: 'Import Data WO', to: 'Import WO' },
    { id: 'report_data_wo', from: 'Report Data WO', to: 'Report WO' },
    { id: 'setup', from: 'App Setting', to: 'Pusat pengaturan' },
    { id: 'staff_leave_schedule', from: 'Cuti & Jadwal Staf', to: 'Jadwal' },
    { id: 'tickets', from: 'Ticket MyRepublic', to: 'Tiket WO' },
    { id: 'verification_desk', from: 'Antrean Verifikasi', to: 'Verifikasi' }
  ]);
  assert.deepEqual(saDiff.moved, [
    { id: 'contractor_recap', fromGroup: 'contractor_field_ops', toGroup: 'reports_analytics' },
    { id: 'progress_dashboard', fromGroup: 'contractor_field_ops', toGroup: 'reports_analytics' },
    { id: 'report_data_wo', fromGroup: 'work_order_ops', toGroup: 'reports_analytics' },
    { id: 'sla_monitoring', fromGroup: 'contractor_field_ops', toGroup: 'reports_analytics' },
    { id: 'staff_attendance', fromGroup: 'system_admin', toGroup: 'contractor_field_ops' }
  ]);

  // 2. Dispatch intentional diff vs Phase 0 (Commit 3: reports_analytics added, work_order_ops -> standalone form_sameday)
  const dispDiff = computeRoleDiff('dispatch');
  assert.deepEqual(dispDiff.removed, [
    'droplist_management',
    'sound_settings',
    'templates',
    'workflows'
  ]);
  assert.deepEqual(dispDiff.added, ['history_progress']);
  assert.deepEqual(dispDiff.renamed, [
    { id: 'contact_centre', from: 'Contact Centre', to: 'LiveChat' },
    { id: 'report_data_wo', from: 'Report Data WO', to: 'Report WO' },
    { id: 'setup', from: 'App Setting', to: 'Pusat pengaturan' },
    { id: 'staff_leave_schedule', from: 'Cuti & Jadwal Staf', to: 'Jadwal' },
    { id: 'tickets', from: 'Ticket MyRepublic', to: 'Tiket WO' },
    { id: 'verification_desk', from: 'Antrean Verifikasi', to: 'Verifikasi' }
  ]);
  assert.deepEqual(dispDiff.moved, [
    { id: 'contractor_recap', fromGroup: 'contractor_field_ops', toGroup: 'reports_analytics' },
    { id: 'progress_dashboard', fromGroup: 'contractor_field_ops', toGroup: 'reports_analytics' },
    { id: 'report_data_wo', fromGroup: 'work_order_ops', toGroup: 'reports_analytics' },
    { id: 'sla_monitoring', fromGroup: 'contractor_field_ops', toGroup: 'reports_analytics' }
  ]);
  assert.equal(
    PHASE0_BASELINE_MENU_SNAPSHOT.dispatch.workspaceGroups.find(g => g.id === 'system_admin')?.displayMode,
    'accordion'
  );
  assert.equal(
    PHASE1_MENU_SNAPSHOT.dispatch.workspaceGroups.find(g => g.id === 'system_admin')?.displayMode,
    'standalone'
  );
  assert.equal(
    PHASE1_MENU_SNAPSHOT.dispatch.workspaceGroups.find(g => g.id === 'work_order_ops')?.displayMode,
    'standalone'
  );

  // 3. Leader intentional diff vs Phase 0
  const leaderDiff = computeRoleDiff('leader');
  assert.deepEqual(leaderDiff.removed, ['leader_portal']);
  assert.deepEqual(leaderDiff.added, []);
  assert.deepEqual(leaderDiff.renamed, [
    { id: 'contact_centre', from: 'Contact Centre', to: 'LiveChat' },
    { id: 'dashboard', from: 'Dashboard Monitoring', to: 'Dashboard Leader' },
    { id: 'staff_leave_schedule', from: 'Cuti & Jadwal Staf', to: 'Jadwal' }
  ]);
  assert.deepEqual(leaderDiff.moved, [
    { id: 'contractor_recap', fromGroup: 'contractor_field_ops', toGroup: 'leader_field_monitoring' },
    { id: 'installer_mgmt', fromGroup: 'contractor_field_ops', toGroup: 'leader_team_quota' },
    { id: 'location_basecamp', fromGroup: 'contractor_field_ops', toGroup: 'leader_field_monitoring' },
    { id: 'monitoring_maps', fromGroup: 'contractor_field_ops', toGroup: 'leader_field_monitoring' },
    { id: 'progress_dashboard', fromGroup: 'contractor_field_ops', toGroup: 'leader_field_monitoring' },
    { id: 'quota_settings', fromGroup: 'contractor_field_ops', toGroup: 'leader_team_quota' },
    { id: 'reassign_wo', fromGroup: 'contractor_field_ops', toGroup: 'leader_team_quota' },
    { id: 'sla_monitoring', fromGroup: 'contractor_field_ops', toGroup: 'leader_field_monitoring' },
    { id: 'staff_leave_schedule', fromGroup: 'contractor_field_ops', toGroup: 'leader_team_quota' },
    { id: 'wo_assignment', fromGroup: 'contractor_field_ops', toGroup: 'main' }
  ]);

  // 4. Installer intentional diff vs Phase 0: zero changes
  assert.deepEqual(PHASE1_MENU_SNAPSHOT.installer, PHASE0_BASELINE_MENU_SNAPSHOT.installer);
});

test('Fase 3C styling threshold: Sidebar.tsx and sidebar/* enforce 0 dark:*-[#hex] classes', () => {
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

  assert.equal(
    counts['src/components/layout/Sidebar.tsx'].darkHexClasses,
    0,
    `Sidebar.tsx darkHexClasses (${counts['src/components/layout/Sidebar.tsx'].darkHexClasses}) must be 0 in Fase 3C`
  );
  assert.equal(
    totalDarkHex,
    0,
    `Total sidebar darkHexClasses (${totalDarkHex}) must be 0 in Fase 3C`
  );
});
