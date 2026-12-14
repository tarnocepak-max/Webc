import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CANONICAL_CATEGORIES,
  DEFAULT_STANDALONE_MENUS,
  DEFAULT_SUBMENU_ITEMS,
  DEFAULT_NAVIGATION_DOC
} from '../src/constants/defaultConfig.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import {
  isRemovedScheduleMenu,
  normalizeNavigationDoc,
  sanitizeNavCategories,
  sanitizeStandaloneMenus,
  sanitizeSubmenuItems
} from '../src/utils/navigationDocSanitizer.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import { buildFloatingSidebarWorkspace } from '../src/utils/uiLayoutHelpers.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('DEFAULT_NAVIGATION_DOC and DEFAULT_NAVIGATION_CONFIG align Work Order Operations order and remove Schedule', () => {
  const expectedWorkOrderOps = [
    { id: 'wo_assignment', order: 1 },
    { id: 'reassign_wo', order: 2 },
    { id: 'import', order: 3 },
    { id: 'form_sameday', order: 4 }
  ];

  const docWoOps = DEFAULT_SUBMENU_ITEMS.filter(item => item.categoryId === 'work_order_ops').sort(
    (a, b) => a.order - b.order
  );
  assert.deepEqual(
    docWoOps.map(i => ({ id: i.id, order: i.order })),
    expectedWorkOrderOps
  );

  const cfgWoOps = DEFAULT_NAVIGATION_CONFIG.submenuItems
    .filter(item => item.categoryId === 'work_order_ops')
    .sort((a, b) => a.order - b.order);
  assert.deepEqual(
    cfgWoOps.map(i => ({ id: i.id, order: i.order })),
    expectedWorkOrderOps
  );

  // report_data_wo lives in reports_analytics, not work_order_ops
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(i => i.id === 'report_data_wo' && i.categoryId === 'reports_analytics'),
    true
  );
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.submenuItems.some(i => i.id === 'report_data_wo' && i.categoryId === 'reports_analytics'),
    true
  );

  // Zero schedule / schedule_calendar in both default schemas
  for (const m of [...DEFAULT_STANDALONE_MENUS, ...DEFAULT_SUBMENU_ITEMS]) {
    assert.equal(isRemovedScheduleMenu(m.id, m.label), false);
  }
  for (const m of [...DEFAULT_NAVIGATION_CONFIG.standaloneMenus, ...DEFAULT_NAVIGATION_CONFIG.submenuItems]) {
    assert.equal(isRemovedScheduleMenu(m.id, m.name), false);
  }

  // Zero duplicate IDs in default sets
  const docSubIds = DEFAULT_SUBMENU_ITEMS.map(i => i.id);
  assert.equal(new Set(docSubIds).size, docSubIds.length);
  const cfgSubIds = DEFAULT_NAVIGATION_CONFIG.submenuItems.map(i => i.id);
  assert.equal(new Set(cfgSubIds).size, cfgSubIds.length);
  assert.equal(DEFAULT_NAVIGATION_DOC.categories.length, DEFAULT_CANONICAL_CATEGORIES.length);
});

test('normalizeNavigationDoc idempotently migrates legacy 3-category Supabase doc, strips Schedule, and moves report_data_wo', () => {
  const legacyDoc = {
    navigationVersion: 2,
    categories: [
      { id: 'contractor_area', name: 'Contractor & Area', icon: 'Building2', order: 1, isActive: true, mode: 'accordion' as const },
      { id: 'installer', name: 'Installer', icon: 'Wrench', order: 2, isActive: true, mode: 'accordion' as const },
      { id: 'menu_tambahan', name: 'Menu Tambahan', icon: 'Layers', order: 3, isActive: true, mode: 'accordion' as const },
      { id: 'custom_vendor_audit', name: 'Vendor Audit', icon: 'Shield', order: 9, isActive: true, mode: 'accordion' as const }
    ],
    standaloneMenus: [
      { id: 'dashboard', label: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'verification_desk', label: 'Antrean Verifikasi', icon: 'Inbox', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'import', label: 'Import Data WO', icon: 'FileSpreadsheet', order: 3, visible: true, roles: ['super_admin'] },
      { id: 'schedule', label: 'Schedule', icon: 'CalendarDays', order: 4, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'schedule_calendar', label: 'Jadwal & Kalender', icon: 'Calendar', order: 5, visible: true, roles: ['super_admin', 'dispatch'] }
    ],
    submenuItems: [
      { id: 'schedule', label: 'Schedule', icon: 'Calendar', categoryId: 'work_order_ops', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'report_data_wo', label: 'Report Data WO', icon: 'FileSpreadsheet', categoryId: 'work_order_ops', order: 3, visible: false, roles: ['super_admin', 'dispatch'] },
      { id: 'report_data_wo', label: 'Report Data WO Duplicate', icon: 'FileSpreadsheet', categoryId: 'menu_tambahan', order: 9, visible: true, roles: ['super_admin'] },
      { id: 'custom_audit_item', label: 'Custom Audit', icon: 'Activity', categoryId: 'custom_vendor_audit', order: 1, visible: true, roles: ['super_admin'] }
    ]
  };

  const pass1 = normalizeNavigationDoc(legacyDoc);
  const pass2 = normalizeNavigationDoc(pass1);

  // Strictly idempotent for categories, standaloneMenus, submenuItems
  assert.deepEqual(pass2.categories, pass1.categories);
  assert.deepEqual(pass2.standaloneMenus, pass1.standaloneMenus);
  assert.deepEqual(pass2.submenuItems, pass1.submenuItems);

  // Legacy 3-category IDs dropped, 5 canonical + preserved custom category kept
  assert.equal(pass1.categories.some(c => c.id === 'contractor_area' || c.id === 'menu_tambahan'), false);
  assert.equal(pass1.categories.some(c => c.id === 'work_order_ops'), true);
  assert.equal(pass1.categories.some(c => c.id === 'custom_vendor_audit'), true);

  // Zero schedule / schedule_calendar anywhere
  assert.equal(pass1.standaloneMenus.some(m => isRemovedScheduleMenu(m.id, m.label)), false);
  assert.equal(pass1.submenuItems.some(s => isRemovedScheduleMenu(s.id, s.label)), false);

  // Single report_data_wo moved to reports_analytics order 1 while preserving visibility & roles
  const reports = pass1.submenuItems.filter(s => s.id === 'report_data_wo');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].categoryId, 'reports_analytics');
  assert.equal(reports[0].order, 1);
  assert.equal(reports[0].visible, false);
  assert.deepEqual(reports[0].roles, ['super_admin', 'dispatch']);
});

test('sanitizeNavCategories, sanitizeStandaloneMenus, and sanitizeSubmenuItems remove schedule and deduplicate', () => {
  const cats = sanitizeNavCategories([]);
  assert.equal(cats.length, 5);
  assert.equal(cats[0].id, 'work_order_ops');

  const standalones = sanitizeStandaloneMenus([
    { id: 'dashboard', label: 'Dashboard', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin'] },
    { id: 'schedule', label: 'Schedule', icon: 'Calendar', order: 2, visible: true, roles: ['super_admin'] },
    { id: 'schedule_calendar', label: 'Jadwal & Kalender', icon: 'Calendar', order: 3, visible: true, roles: ['super_admin'] }
  ]);
  assert.equal(standalones.some(s => isRemovedScheduleMenu(s.id, s.label)), false);

  const submenus = sanitizeSubmenuItems([
    { id: 'schedule', label: 'Schedule', icon: 'Calendar', categoryId: 'work_order_ops', order: 1, visible: true, roles: ['super_admin'] },
    { id: 'report_data_wo', label: 'Report Data WO', icon: 'FileSpreadsheet', categoryId: 'menu_tambahan', order: 1, visible: true, roles: ['super_admin', 'dispatch'] }
  ]);
  assert.equal(submenus.some(s => isRemovedScheduleMenu(s.id, s.label)), false);
  const report = submenus.find(s => s.id === 'report_data_wo');
  assert.ok(report);
  assert.equal(report.categoryId, 'reports_analytics');
  assert.equal(report.order, 1);
});

test('normalizeNavigationConfig strips schedule, deduplicates, and ensures work_order_ops & reports_analytics categories', () => {
  const normalized = normalizeNavigationConfig({
    categories: [
      { id: 'reports_analytics', name: 'Reports & Analytics', icon: 'BarChart3', order: 1, visible: true, mode: 'accordion' }
    ],
    standaloneMenus: [
      { id: 'dashboard', name: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin'] },
      { id: 'schedule', name: 'Schedule', icon: 'Calendar', order: 2, visible: true, roles: ['super_admin'] }
    ],
    submenuItems: [
      { id: 'import', name: 'Import Data WO', categoryId: 'work_order_ops', order: 1, visible: true, roles: ['super_admin'] },
      { id: 'schedule_calendar', name: 'Jadwal & Kalender', categoryId: 'work_order_ops', order: 2, visible: true },
      { id: 'report_data_wo', name: 'Report Data WO', categoryId: 'work_order_ops', order: 3, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'report_data_wo', name: 'Report Data WO Duplicate', categoryId: 'reports_analytics', order: 2, visible: true }
    ]
  });

  assert.equal(normalized.standaloneMenus.some(m => isRemovedScheduleMenu(m.id, m.name)), false);
  assert.equal(normalized.submenuItems.some(s => isRemovedScheduleMenu(s.id, s.name)), false);
  const reportMatches = normalized.submenuItems.filter(s => s.id === 'report_data_wo');
  assert.equal(reportMatches.length, 1);
  assert.equal(reportMatches[0].categoryId, 'reports_analytics');
  assert.equal(reportMatches[0].order, 1);
  assert.equal(normalized.categories.some(c => c.id === 'work_order_ops'), true);
  assert.equal(normalized.categories.some(c => c.id === 'reports_analytics'), true);

  const pass2 = normalizeNavigationConfig(normalized);
  assert.deepEqual(pass2, normalized);
  const nullPass1 = normalizeNavigationConfig(null);
  assert.deepEqual(normalizeNavigationConfig(nullPass1), nullPass1);
});

test('Normalized navigation_doc renders Work Order Operations & Reports Analytics accurately in floating sidebar workspace and RBAC', () => {
  const normalized = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const categoriesWithSubs = normalized.categories.map(cat => ({
    ...cat,
    submenus: normalized.submenuItems
      .filter(s => s.categoryId === cat.id)
      .sort((a, b) => a.order - b.order)
  }));
  const workspace = buildFloatingSidebarWorkspace(normalized.standaloneMenus, categoriesWithSubs);

  const woOps = workspace.workspaceCategories.find(c => c.id === 'work_order_ops');
  assert.ok(woOps);
  assert.deepEqual(
    woOps.submenus.map(s => s.id),
    ['wo_assignment', 'reassign_wo', 'import', 'form_sameday']
  );
  assert.equal(workspace.mainMenus.some(m => m.id === 'verification_desk'), true);
  assert.equal(workspace.workspaceCategories.some(c => c.id === 'reports_analytics'), true);
  assert.equal(
    workspace.workspaceCategories.some(c => c.submenus.some(s => isRemovedScheduleMenu(s.id, s.label))),
    false
  );
  assert.equal(canRoleNavigateToTab('super_admin', 'report_data_wo'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'report_data_wo'), true);
  assert.equal(canRoleNavigateToTab('leader', 'report_data_wo'), false);
  assert.equal(canRoleNavigateToTab('installer', 'report_data_wo'), false);
});

test('NavigationConfigView, UIConfigContext, NavigationManagementView, and server.ts preserve cancel, anti-Schedule guard, and server sanitization', () => {
  const uiCtxSrc = readSrc('src/context/UIConfigContext.tsx');
  const navViewSrc = readSrc('src/components/setup/NavigationConfigView.tsx');
  const navMgmtSrc = readSrc('src/components/settings/NavigationManagementView.tsx');
  const serverSrc = readSrc('server.ts');

  assert.match(uiCtxSrc, /cancelNavigationChanges/);
  assert.match(uiCtxSrc, /normalizeNavigationDoc/);
  assert.match(uiCtxSrc, /isRemovedScheduleMenu/);

  assert.match(navViewSrc, /cancelNavigationChanges/);
  assert.match(navViewSrc, /Batalkan/);
  assert.match(navViewSrc, /isRemovedScheduleMenu/);
  assert.doesNotMatch(navViewSrc, /useState\(['"]menu_tambahan['"]\)/);
  assert.doesNotMatch(navViewSrc, /useState<string>\(['"]contractor_area['"]\)/);

  assert.doesNotMatch(navMgmtSrc, /3 Kategori Accordion, 7 Menu Mandiri/);
  assert.doesNotMatch(navMgmtSrc, /Contractor & Area, Installer, dan Menu Tambahan/);

  assert.match(serverSrc, /id === 'schedule' \|\|[\s\S]*?id === 'schedule_calendar'/);
  assert.match(serverSrc, /String\(cleaned\.id \|\| ''\)\.trim\(\) === 'report_data_wo'/);
  assert.match(serverSrc, /sanitizeNavigationConfigRolesPayload\(rawSupabaseVal\)/);
});
