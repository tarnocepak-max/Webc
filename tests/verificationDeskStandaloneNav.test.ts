import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import {
  DEFAULT_STANDALONE_MENUS,
  DEFAULT_SUBMENU_ITEMS,
  DEFAULT_NAVIGATION_DOC
} from '../src/constants/defaultConfig.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import {
  normalizeNavigationDoc,
  sanitizeStandaloneMenus,
  sanitizeSubmenuItems
} from '../src/utils/navigationDocSanitizer.ts';
import { buildFloatingSidebarWorkspace } from '../src/utils/uiLayoutHelpers.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Verifikasi (verification_desk) is configured as Standalone Main Menu in both navigation schemas with zero duplication', () => {
  const v3Standalones = DEFAULT_NAVIGATION_CONFIG.standaloneMenus.filter(m => m.id === 'verification_desk');
  assert.equal(v3Standalones.length, 1);
  assert.equal(v3Standalones[0].name, 'Verifikasi');
  assert.equal(v3Standalones[0].icon, 'Inbox');
  assert.equal(v3Standalones[0].visible, true);
  assert.deepEqual(v3Standalones[0].roles, ['super_admin', 'dispatch']);
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.submenuItems.some(s => s.id === 'verification_desk'),
    false
  );

  const docStandalones = DEFAULT_STANDALONE_MENUS.filter(m => m.id === 'verification_desk');
  assert.equal(docStandalones.length, 1);
  assert.equal(docStandalones[0].label, 'Verifikasi');
  assert.equal(docStandalones[0].icon, 'Inbox');
  assert.equal(docStandalones[0].visible, true);
  assert.deepEqual(docStandalones[0].roles, ['super_admin', 'dispatch']);
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(s => s.id === 'verification_desk'),
    false
  );
  assert.equal(
    DEFAULT_NAVIGATION_DOC.submenuItems.some(s => s.id === 'verification_desk'),
    false
  );
});

test('normalizeNavigationConfig promotes legacy submenu verification_desk into standaloneMenus and preserves visibility/roles without duplicates', () => {
  const legacyV3 = {
    navigationVersion: 3,
    categories: DEFAULT_NAVIGATION_CONFIG.categories,
    standaloneMenus: [
      { id: 'dashboard', name: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'tickets', name: 'Ticket MyRepublic', icon: 'Ticket', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'contact_centre', name: 'Contact Centre', icon: 'MessageSquare', order: 3, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'overdue_wo', name: 'Overdue WO', icon: 'AlertTriangle', order: 4, visible: true, roles: ['super_admin', 'dispatch', 'leader'] }
    ],
    submenuItems: [
      {
        id: 'verification_desk',
        name: 'Antrean Verifikasi',
        icon: 'Inbox',
        categoryId: 'work_order_ops',
        order: 1,
        visible: false,
        roles: ['super_admin', 'dispatch', 'management_data', 'it_support']
      },
      { id: 'import', name: 'Import Data WO', icon: 'FileSpreadsheet', categoryId: 'work_order_ops', order: 2, visible: true, roles: ['super_admin'] }
    ]
  };

  const pass1 = normalizeNavigationConfig(legacyV3);
  const pass2 = normalizeNavigationConfig(pass1);

  assert.deepEqual(pass2, pass1);
  assert.deepEqual(pass2.standaloneMenus, pass1.standaloneMenus);
  assert.deepEqual(pass2.submenuItems, pass1.submenuItems);

  const promoted = pass1.standaloneMenus.filter(m => m.id === 'verification_desk');
  assert.equal(promoted.length, 1);
  assert.equal(promoted[0].name, 'Verifikasi');
  assert.equal(promoted[0].icon, 'Inbox');
  assert.equal(promoted[0].visible, false);
  assert.deepEqual(promoted[0].roles, ['super_admin', 'dispatch']);
  assert.equal(pass1.submenuItems.some(s => s.id === 'verification_desk'), false);
});

test('normalizeNavigationDoc promotes legacy verification_desk from work_order_ops or menu_tambahan into standaloneMenus cleanly', () => {
  const legacyDoc = {
    navigationVersion: 4,
    categories: [
      { id: 'work_order_ops', name: 'Work Order Operations', order: 1, isActive: true, mode: 'accordion' as const },
      { id: 'menu_tambahan', name: 'Menu Tambahan', order: 2, isActive: true, mode: 'accordion' as const }
    ],
    standaloneMenus: [
      { id: 'dashboard', label: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'tickets', label: 'Ticket MyRepublic', icon: 'Ticket', order: 2, visible: true, roles: ['super_admin', 'dispatch'] },
      { id: 'contact_centre', label: 'Contact Centre', icon: 'MessageSquare', order: 3, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
      { id: 'overdue_wo', label: 'Overdue WO', icon: 'AlertTriangle', order: 4, visible: true, roles: ['super_admin', 'dispatch', 'leader'] }
    ],
    submenuItems: [
      {
        id: 'verification_desk',
        label: 'Antrean Verifikasi',
        icon: 'Inbox',
        categoryId: 'menu_tambahan',
        order: 1,
        visible: true,
        roles: ['super_admin', 'dispatch', 'management_data']
      },
      { id: 'import', label: 'Import Data WO', icon: 'FileSpreadsheet', categoryId: 'work_order_ops', order: 2, visible: true, roles: ['super_admin'] }
    ]
  };

  const pass1 = normalizeNavigationDoc(legacyDoc);
  const pass2 = normalizeNavigationDoc(pass1);

  assert.deepEqual(pass2.standaloneMenus, pass1.standaloneMenus);
  assert.deepEqual(pass2.submenuItems, pass1.submenuItems);

  const standaloneMatches = pass1.standaloneMenus.filter(m => m.id === 'verification_desk');
  assert.equal(standaloneMatches.length, 1);
  assert.equal(standaloneMatches[0].label, 'Verifikasi');
  assert.equal(standaloneMatches[0].icon, 'Inbox');
  assert.equal(standaloneMatches[0].visible, true);
  assert.deepEqual(standaloneMatches[0].roles, ['super_admin', 'dispatch']);
  assert.equal(pass1.submenuItems.some(s => s.id === 'verification_desk'), false);
  assert.equal(sanitizeSubmenuItems([{ id: 'verification_desk', label: 'Antrean Verifikasi', icon: 'Inbox', categoryId: 'work_order_ops', order: 1, visible: true, roles: ['super_admin'] }]).some(s => s.id === 'verification_desk'), false);
  assert.equal(sanitizeStandaloneMenus([]).some(m => m.id === 'verification_desk'), true);
});

test('buildFloatingSidebarWorkspace renders verification_desk inline in mainMenus and respects custom App Setting ordering', () => {
  const customOrderedStandalone = [
    { id: 'dashboard', label: 'Dashboard Monitoring', icon: 'LayoutDashboard', order: 1, visible: true },
    { id: 'verification_desk', label: 'Antrean Verifikasi', icon: 'Inbox', order: 2, visible: true },
    { id: 'tickets', label: 'Ticket MyRepublic', icon: 'Ticket', order: 3, visible: true },
    { id: 'contact_centre', label: 'Contact Centre', icon: 'MessageSquare', order: 4, visible: true },
    { id: 'overdue_wo', label: 'Overdue WO', icon: 'AlertTriangle', order: 5, visible: true }
  ];
  const canonicalCategories = [
    {
      id: 'work_order_ops',
      name: 'Work Order Operations',
      order: 1,
      isActive: true,
      mode: 'accordion' as const,
      submenus: [
        // Even if a stale submenu item remained, runtime workspace mapper promotes it cleanly without duplicating
        { id: 'verification_desk', label: 'Antrean Verifikasi', icon: 'Inbox', order: 1, visible: true },
        { id: 'import', label: 'Import Data WO', icon: 'FileSpreadsheet', order: 1, visible: true }
      ]
    }
  ];

  const workspace = buildFloatingSidebarWorkspace(customOrderedStandalone, canonicalCategories);
  assert.deepEqual(
    workspace.mainMenus.map(m => m.id),
    ['dashboard', 'verification_desk', 'tickets', 'contact_centre', 'overdue_wo']
  );
  const woOps = workspace.workspaceCategories.find(c => c.id === 'work_order_ops');
  assert.ok(woOps);
  assert.equal(woOps.submenus.some(s => s.id === 'verification_desk'), false);
  assert.deepEqual(woOps.submenus.map(s => s.id), ['import']);
});

test('RBAC allows super_admin and dispatch for verification_desk and denies leader and installer', () => {
  assert.equal(canRoleNavigateToTab('super_admin', 'verification_desk'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'verification_desk'), true);
  assert.equal(canRoleNavigateToTab('leader', 'verification_desk'), false);
  assert.equal(canRoleNavigateToTab('installer', 'verification_desk'), false);
});

test('Sidebar, menuAccessRules, App Setting views, Icon registries, Context guards, and server.ts consistently enforce standalone verification_desk', () => {
  const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
  const rulesSrc = readSrc('src/utils/menuAccessRules.ts');
  const navIconSrc = readSrc('src/components/common/NavigationIcon.tsx');
  const navConfigViewSrc = readSrc('src/components/setup/NavigationConfigView.tsx');
  const uiCtxSrc = readSrc('src/context/UIConfigContext.tsx');
  const navCtxSrc = readSrc('src/context/NavigationContext.tsx');
  const serverSrc = readSrc('server.ts');
  const appSrc = readSrc('src/App.tsx');

  assert.match(sidebarSrc, /resolveSidebarMenuWorkspace/);
  assert.match(rulesSrc, /subId === 'verification_desk'/);
  assert.match(navIconSrc, /\bInbox\b/);
  assert.match(navConfigViewSrc, /name:\s*'Inbox'/);
  assert.match(uiCtxSrc, /cleanId === 'verification_desk'/);
  assert.match(navCtxSrc, /cleanId === 'verification_desk'/);
  assert.match(serverSrc, /key === 'verification_desk'/);
  assert.match(appSrc, /case 'verification_desk':/);
});
