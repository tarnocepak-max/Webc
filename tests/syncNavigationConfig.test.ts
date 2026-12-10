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

test('DEFAULT_NAVIGATION_DOC and DEFAULT_NAVIGATION_CONFIG align Data Intake & Reports order and remove Schedule', () => {
  const expectedDataIntake = [
    { id: 'import', order: 1 },
    { id: 'sheets_sync', order: 2 },
    { id: 'form_sameday', order: 3 }
  ];

  const docDataIntake = DEFAULT_SUBMENU_ITEMS.filter(item => item.categoryId === 'data_intake').sort(
    (a, b) => a.order - b.order
  );
  assert.deepEqual(
    docDataIntake.map(i => ({ id: i.id, order: i.order })),
    expectedDataIntake
  );

  const cfgDataIntake = DEFAULT_NAVIGATION_CONFIG.submenuItems
    .filter(item => item.categoryId === 'data_intake')
    .sort((a, b) => a.order - b.order);
  assert.deepEqual(
    cfgDataIntake.map(i => ({ id: i.id, order: i.order })),
    expectedDataIntake
  );

  // report_data_wo resides under v4 reports, never legacy reports_analytics
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(i => i.id === 'report_data_wo' && i.categoryId === 'reports'),
    true
  );
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(i => i.id === 'report_data_wo' && i.categoryId === 'reports_analytics'),
    false
  );
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.submenuItems.some(i => i.id === 'report_data_wo' && i.categoryId === 'reports_analytics'),
    false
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
  assert.equal(DEFAULT_CANONICAL_CATEGORIES.length, 8);
});

test('normalizeNavigationDoc idempotently migrates legacy 3-category Supabase doc, strips Schedule, and moves report_data_wo to reports', () => {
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
      { id: 'report_data_wo', label: 'Report Data WO', icon: 'FileSpreadsheet', categoryId: 'reports_analytics', order: 1, visible: false, roles: ['super_admin', 'dispatch'] },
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

  // Legacy 3-category IDs dropped, 8 v4 canonical + preserved custom category kept
  assert.equal(pass1.categories.some(c => c.id === 'contractor_area' || c.id === 'menu_tambahan'), false);
  assert.equal(pass1.categories.some(c => c.id === 'data_intake'), true);
  assert.equal(pass1.categories.some(c => c.id === 'custom_vendor_audit'), true);

  // Zero schedule / schedule_calendar anywhere
  assert.equal(pass1.standaloneMenus.some(m => isRemovedScheduleMenu(m.id, m.label)), false);
  assert.equal(pass1.submenuItems.some(s => isRemovedScheduleMenu(s.id, s.label)), false);

  // Single report_data_wo moved to v4 reports while preserving visibility & roles
  const reports = pass1.submenuItems.filter(s => s.id === 'report_data_wo');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].categoryId, 'reports');
  assert.equal(reports[0].visible, false);
  assert.deepEqual(reports[0].roles, ['super_admin', 'dispatch']);
});

test('sanitizeNavCategories, sanitizeStandaloneMenus, and sanitizeSubmenuItems remove schedule and deduplicate', () => {
  const cats = sanitizeNavCategories([]);
  assert.equal(cats.length, 8);
  assert.equal(cats[0].id, 'data_intake');

  const standalones = sanitizeStandaloneMenus([
    { id: 'dashboard', label: 'Monitoring Dashboard', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin'] },
    { id: 'schedule', label: 'Schedule', icon: 'Calendar', order: 2, visible: true, roles: ['super_admin'] },
    { id: 'schedule_calendar', label: 'Jadwal & Kalender', icon: 'Calendar', order: 3, visible: true, roles: ['super_admin'] }
  ]);
  assert.equal(standalones.some(s => isRemovedScheduleMenu(s.id, s.label)), false);

  const submenus = sanitizeSubmenuItems([
    { id: 'schedule', label: 'Schedule', icon: 'Calendar', categoryId: 'data_intake', order: 1, visible: true, roles: ['super_admin'] },
    { id: 'report_data_wo', label: 'WO Data Report', icon: 'Table', categoryId: 'menu_tambahan', order: 1, visible: true, roles: ['super_admin', 'dispatch'] }
  ]);
  assert.equal(submenus.some(s => isRemovedScheduleMenu(s.id, s.label)), false);
  const report = submenus.find(s => s.id === 'report_data_wo');
  assert.ok(report);
  assert.equal(report.categoryId, 'reports');
});

test('normalizeNavigationConfig strips schedule, deduplicates, and ensures v4 data_intake & reports categories', () => {
  const normalized = normalizeNavigationConfig({
    categories: [
      { id: 'reports_analytics', name: 'Reports & Analytics', icon: 'BarChart3', order: 1, visible: true, mode: 'accordion' }
    ],
    standaloneMenus: [
      { id: 'dashboard', name: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin'] },
      { id: 'schedule', name: 'Schedule', icon: 'Calendar', order: 2, visible: true, roles: ['super_admin'] }
    ],
    submenuItems: [
      { id: 'schedule_calendar', name: 'Jadwal & Kalender', categoryId: 'work_order_ops', order: 2, visible: true },
      { id: 'report_data_wo', name: 'Report Data WO', categoryId: 'reports_analytics', order: 1, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'report_data_wo', name: 'Report Data WO Duplicate', categoryId: 'reports_analytics', order: 2, visible: true }
    ]
  });

  assert.equal(normalized.standaloneMenus.some(m => isRemovedScheduleMenu(m.id, m.name)), false);
  assert.equal(normalized.submenuItems.some(s => isRemovedScheduleMenu(s.id, s.name)), false);
  const reportMatches = normalized.submenuItems.filter(s => s.id === 'report_data_wo');
  assert.equal(reportMatches.length, 1);
  assert.equal(reportMatches[0].categoryId, 'reports');
  assert.equal(normalized.categories.some(c => c.id === 'data_intake'), true);

  const pass2 = normalizeNavigationConfig(normalized);
  assert.deepEqual(pass2, normalized);
  const nullPass1 = normalizeNavigationConfig(null);
  assert.deepEqual(normalizeNavigationConfig(nullPass1), nullPass1);
});

test('Normalized navigation_doc renders Data Intake and Reports accurately in floating sidebar workspace and RBAC', () => {
  const normalized = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const categoriesWithSubs = normalized.categories.map(cat => ({
    ...cat,
    submenus: normalized.submenuItems
      .filter(s => s.categoryId === cat.id)
      .sort((a, b) => a.order - b.order)
  }));
  const workspace = buildFloatingSidebarWorkspace(normalized.standaloneMenus, categoriesWithSubs);

  const dataIntake = workspace.workspaceCategories.find(c => c.id === 'data_intake');
  assert.ok(dataIntake);
  assert.deepEqual(
    dataIntake.submenus.map(s => s.id),
    ['import', 'sheets_sync', 'form_sameday']
  );
  assert.equal(workspace.mainMenus.some(m => m.id === 'verification_desk'), true);
  assert.equal(workspace.workspaceCategories.some(c => c.id === 'reports_analytics'), false);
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
