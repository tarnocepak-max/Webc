import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import { DEFAULT_SUBMENU_ITEMS } from '../src/constants/defaultConfig.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import { buildFloatingSidebarWorkspace } from '../src/utils/uiLayoutHelpers.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('DEFAULT_NAVIGATION_CONFIG places report_data_wo solely under reports_analytics with expected order and roles', () => {
  const matches = DEFAULT_NAVIGATION_CONFIG.submenuItems.filter(item => item.id === 'report_data_wo');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].categoryId, 'reports_analytics');
  assert.equal(matches[0].order, 1);
  assert.deepEqual(matches[0].roles, ['super_admin', 'dispatch']);
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.submenuItems.some(
      item => item.id === 'report_data_wo' && item.categoryId === 'work_order_ops'
    ),
    false
  );
});

test('DEFAULT_SUBMENU_ITEMS places report_data_wo solely under reports_analytics with expected order and roles', () => {
  const matches = DEFAULT_SUBMENU_ITEMS.filter(item => item.id === 'report_data_wo');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].categoryId, 'reports_analytics');
  assert.equal(matches[0].order, 1);
  assert.deepEqual(matches[0].roles, ['super_admin', 'dispatch']);
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(
      item => item.id === 'report_data_wo' && item.categoryId === 'work_order_ops'
    ),
    false
  );
});

test('normalizeNavigationConfig migrates legacy report_data_wo from work_order_ops to reports_analytics', () => {
  const normalized = normalizeNavigationConfig({
    categories: DEFAULT_NAVIGATION_CONFIG.categories,
    standaloneMenus: DEFAULT_NAVIGATION_CONFIG.standaloneMenus,
    submenuItems: [
      { id: 'verification_desk', name: 'Verification Desk', categoryId: 'work_order_ops', order: 1, visible: true },
      { id: 'import', name: 'Import Data WO', categoryId: 'work_order_ops', order: 2, visible: true },
      { id: 'form_sameday', name: 'Form WO Sameday', categoryId: 'work_order_ops', order: 3, visible: true },
      {
        id: 'report_data_wo',
        name: 'Report Data WO',
        categoryId: 'work_order_ops',
        order: 3,
        visible: true,
        roles: ['super_admin', 'dispatch']
      }
    ]
  });

  const reportItem = normalized.submenuItems.find(item => item.id === 'report_data_wo');
  assert.ok(reportItem);
  assert.equal(reportItem.categoryId, 'reports_analytics');
  assert.equal(reportItem.order, 1);
});

test('buildFloatingSidebarWorkspace keeps report_data_wo inside reports_analytics alongside analytics items', () => {
  const workspace = buildFloatingSidebarWorkspace(
    [{ id: 'dashboard', label: 'Dashboard Monitoring', order: 1, visible: true }],
    [
      {
        id: 'work_order_ops',
        name: 'Operasi Work Order',
        order: 1,
        isActive: true,
        mode: 'accordion',
        submenus: [
          { id: 'wo_assignment', label: 'Assign WO', order: 1, visible: true },
          { id: 'import', label: 'Import WO', order: 3, visible: true }
        ]
      },
      {
        id: 'reports_analytics',
        name: 'Laporan & analitik',
        order: 3,
        isActive: true,
        mode: 'accordion',
        submenus: [
          { id: 'report_data_wo', label: 'Report WO', order: 1, visible: true },
          { id: 'contractor_recap', label: 'Rekap Total WO per Kontraktor', order: 2, visible: true }
        ]
      }
    ]
  );

  const reports = workspace.workspaceCategories.find(c => c.id === 'reports_analytics');
  assert.ok(reports);
  assert.equal(reports.submenus.filter(s => s.id === 'report_data_wo').length, 1);
  assert.equal(
    workspace.workspaceCategories.find(c => c.id === 'work_order_ops')?.submenus.some(s => s.id === 'report_data_wo'),
    false
  );
});

test('RBAC allows super_admin and dispatch for report_data_wo and denies leader and installer', () => {
  assert.equal(canRoleNavigateToTab('super_admin', 'report_data_wo'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'report_data_wo'), true);
  assert.equal(canRoleNavigateToTab('leader', 'report_data_wo'), false);
  assert.equal(canRoleNavigateToTab('installer', 'report_data_wo'), false);
});

test('App routing, iconRegistry, and UIConfigContext preserve report_data_wo route and migration', () => {
  const appSrc = readSrc('src/App.tsx');
  const iconRegistrySrc = readSrc('src/components/layout/sidebar/iconRegistry.ts');
  const uiConfigSrc = readSrc('src/context/UIConfigContext.tsx');

  assert.match(appSrc, /case\s+['"]report_data_wo['"]\s*:[\s\S]*?return\s+<ReportDataWOView\s*\/>/);
  assert.match(iconRegistrySrc, /report_data_wo\s*:\s*FileBarChart2/);
  assert.match(uiConfigSrc, /report_data_wo/);
});
