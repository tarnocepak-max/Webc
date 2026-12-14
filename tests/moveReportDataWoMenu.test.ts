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

test('DEFAULT_NAVIGATION_CONFIG places report_data_wo solely under work_order_ops with expected order and roles', () => {
  const matches = DEFAULT_NAVIGATION_CONFIG.submenuItems.filter(item => item.id === 'report_data_wo');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].categoryId, 'work_order_ops');
  assert.equal(matches[0].order, 3);
  assert.deepEqual(matches[0].roles, ['super_admin', 'dispatch']);
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.submenuItems.some(
      item => item.id === 'report_data_wo' && item.categoryId === 'reports_analytics'
    ),
    false
  );
});

test('DEFAULT_SUBMENU_ITEMS places report_data_wo solely under work_order_ops with expected order and roles', () => {
  const matches = DEFAULT_SUBMENU_ITEMS.filter(item => item.id === 'report_data_wo');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].categoryId, 'work_order_ops');
  assert.equal(matches[0].order, 3);
  assert.deepEqual(matches[0].roles, ['super_admin', 'dispatch']);
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(
      item => item.id === 'report_data_wo' && item.categoryId === 'reports_analytics'
    ),
    false
  );
});

test('normalizeNavigationConfig migrates legacy report_data_wo from reports_analytics to work_order_ops', () => {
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
        categoryId: 'reports_analytics',
        order: 1,
        visible: true,
        roles: ['super_admin', 'dispatch']
      }
    ]
  });

  const reportItem = normalized.submenuItems.find(item => item.id === 'report_data_wo');
  assert.ok(reportItem);
  assert.equal(reportItem.categoryId, 'work_order_ops');
  assert.equal(reportItem.order, 3);
});

test('buildFloatingSidebarWorkspace moves persisted report_data_wo into work_order_ops and omits empty reports_analytics', () => {
  const workspace = buildFloatingSidebarWorkspace(
    [{ id: 'dashboard', label: 'Dashboard Monitoring', order: 1, visible: true }],
    [
      {
        id: 'work_order_ops',
        name: 'Work Order Operations',
        order: 1,
        isActive: true,
        mode: 'accordion',
        submenus: [
          { id: 'verification_desk', label: 'Verification Desk', order: 1, visible: true },
          { id: 'import', label: 'Import Data WO', order: 2, visible: true },
          { id: 'form_sameday', label: 'Form WO Sameday', order: 3, visible: true }
        ]
      },
      {
        id: 'reports_analytics',
        name: 'Reports & Analytics',
        order: 2,
        isActive: true,
        mode: 'accordion',
        submenus: [{ id: 'report_data_wo', label: 'Report Data WO', order: 1, visible: true }]
      }
    ]
  );

  assert.equal(workspace.workspaceCategories.some(c => c.id === 'reports_analytics'), false);
  const woOps = workspace.workspaceCategories.find(c => c.id === 'work_order_ops');
  assert.ok(woOps);
  const reportMatches = woOps.submenus.filter(s => s.id === 'report_data_wo');
  assert.equal(reportMatches.length, 1);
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
