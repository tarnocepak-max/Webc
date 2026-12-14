import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import { DEFAULT_SUBMENU_ITEMS, DEFAULT_STANDALONE_MENUS } from '../src/constants/defaultConfig.ts';
import { DEFAULT_NAVIGATION_ITEMS, sanitizeNavigationItems } from '../src/context/UIConfigContext.tsx';
import { buildFloatingSidebarWorkspace } from '../src/utils/uiLayoutHelpers.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Default navigation configurations do not contain schedule menu entries and preserve work_order_ops items', () => {
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.standaloneMenus.some(m => m.id === 'schedule' || m.id === 'schedule_calendar'),
    false
  );
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.submenuItems.some(m => m.id === 'schedule' || m.id === 'schedule_calendar'),
    false
  );
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(m => m.id === 'schedule' || m.id === 'schedule_calendar'),
    false
  );
  assert.equal(
    DEFAULT_STANDALONE_MENUS.some(m => m.id === 'schedule' || m.id === 'schedule_calendar'),
    false
  );
  assert.equal(
    DEFAULT_NAVIGATION_ITEMS.some(m => m.id === 'schedule' || m.id === 'schedule_calendar'),
    false
  );

  const woOpsConfigItems = DEFAULT_NAVIGATION_CONFIG.submenuItems
    .filter(m => m.categoryId === 'work_order_ops')
    .sort((a, b) => a.order - b.order);
  assert.deepEqual(
    woOpsConfigItems.map(i => [i.id, i.order]),
    [
      ['wo_assignment', 1],
      ['reassign_wo', 2],
      ['import', 3],
      ['form_sameday', 4]
    ]
  );

  const woOpsDefaultSubmenus = DEFAULT_SUBMENU_ITEMS
    .filter(m => m.categoryId === 'work_order_ops')
    .sort((a, b) => a.order - b.order);
  assert.deepEqual(
    woOpsDefaultSubmenus.map(i => [i.id, i.order]),
    [
      ['wo_assignment', 1],
      ['reassign_wo', 2],
      ['import', 3],
      ['form_sameday', 4]
    ]
  );
  assert.equal(DEFAULT_STANDALONE_MENUS.some(m => m.id === 'verification_desk'), true);
  assert.equal(DEFAULT_NAVIGATION_CONFIG.standaloneMenus.some(m => m.id === 'verification_desk'), true);
});

test('sanitizeNavigationItems purges legacy schedule and schedule_calendar items', () => {
  const sanitized = sanitizeNavigationItems([
    { id: 'dashboard', label: 'Dashboard Monitoring', category: 'Mandiri', order: 1, visible: true, roles: ['super_admin'] },
    { id: 'schedule', label: 'Jadwal & Kalender', category: 'Mandiri', order: 2, visible: true, roles: ['super_admin', 'dispatch', 'leader'] },
    { id: 'schedule_calendar', label: 'Schedule', category: 'Mandiri', order: 3, visible: true, roles: ['dispatch'] }
  ]);
  assert.equal(sanitized.some(i => i.id === 'schedule' || i.id === 'schedule_calendar'), false);
});

test('buildFloatingSidebarWorkspace drops persisted schedule items and omits empty work_order_ops accordion', () => {
  const resultWithPersistedSchedule = buildFloatingSidebarWorkspace(
    [
      { id: 'dashboard', label: 'Dashboard Monitoring', order: 1, visible: true },
      { id: 'schedule', label: 'Schedule', order: 2, visible: true }
    ],
    [
      {
        id: 'work_order_ops',
        name: 'Work Order Operations',
        order: 1,
        isActive: true,
        mode: 'accordion',
        submenus: [{ id: 'schedule', label: 'Schedule', order: 2, visible: true }]
      },
      {
        id: 'contractor_field_ops',
        name: 'Contractor & Field Operations',
        order: 2,
        isActive: true,
        mode: 'accordion',
        submenus: [{ id: 'leader_portal', label: 'Dashboard Leader', order: 1, visible: true }]
      }
    ]
  );

  assert.deepEqual(resultWithPersistedSchedule.mainMenus.map(m => m.id), ['dashboard']);
  assert.deepEqual(resultWithPersistedSchedule.workspaceCategories.map(c => c.id), ['contractor_field_ops']);
});

test('Notification routing denies dispatch and leader navigation to removed schedule tab', () => {
  assert.equal(canRoleNavigateToTab('dispatch', 'schedule'), false);
  assert.equal(canRoleNavigateToTab('leader', 'schedule'), false);
  assert.equal(canRoleNavigateToTab('installer', 'schedule'), false);
  assert.equal(canRoleNavigateToTab('dispatch', 'tickets'), true);
});

test('App routing, Header, iconRegistry, and Sidebar contain no active schedule menu/route while preserving WO appointment & reschedule logic', () => {
  const appSrc = readSrc('src/App.tsx');
  const headerSrc = readSrc('src/components/layout/Header.tsx');
  const iconRegistrySrc = readSrc('src/components/layout/sidebar/iconRegistry.ts');
  const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
  const menuRulesSrc = readSrc('src/utils/menuAccessRules.ts');
  const appContextSrc = readSrc('src/context/AppContext.tsx');

  assert.doesNotMatch(appSrc, /ScheduleCalendarView/);
  assert.doesNotMatch(appSrc, /case\s+['"]schedule['"]\s*:/);
  assert.match(appSrc, /isRemovedScheduleTab|targetTab === 'schedule'/);
  assert.doesNotMatch(headerSrc, /\bschedule\s*:/);
  assert.doesNotMatch(iconRegistrySrc, /\bschedule\s*:/);
  assert.match(sidebarSrc, /resolveSidebarMenuWorkspace/);
  assert.match(menuRulesSrc, /isRemovedScheduleMenu\(itemId, item\.label\)/);
  assert.match(menuRulesSrc, /isRemovedScheduleMenu\(subId, sub\.label\)/);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/schedule/ScheduleCalendarView.tsx')), false);

  // Operational WO scheduling / appointment / reschedule features remain preserved
  assert.equal(fs.existsSync(path.join(ROOT, 'src/services/appointmentDateParser.ts')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/portals/InstallerSlotTimeBadge.tsx')), true);
  assert.match(appContextSrc, /rescheduleOverdueAppointment/);
  assert.match(appContextSrc, /manage_leader_schedule/);
});
