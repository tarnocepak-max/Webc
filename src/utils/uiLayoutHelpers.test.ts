import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHotdeskModalViewportStyle,
  partitionSidebarNavigation,
  buildFloatingSidebarWorkspace,
  buildAppSettingCategories,
  mergeLeaderColumnsConfig,
  isForbiddenOperationalQueueActionId,
  sanitizeOperationalQueueActions,
  computeDropdownMenuPosition,
  normalizeAndroidCardSettings
} from './uiLayoutHelpers';

test('computeHotdeskModalViewportStyle adapts height and insets when soft keyboard opens', () => {
  const closed = computeHotdeskModalViewportStyle({
    viewportHeight: 844,
    viewportTop: 0,
    keyboardInset: 0,
    isKeyboardOpen: false
  });
  assert.equal(closed.dialogHeight, undefined);
  assert.equal(closed.backdropPaddingBottom, undefined);

  const open = computeHotdeskModalViewportStyle({
    viewportHeight: 510,
    viewportTop: 12,
    keyboardInset: 334,
    isKeyboardOpen: true
  });
  assert.equal(open.dialogHeight, '510px');
  assert.equal(open.dialogMaxHeight, '510px');
  assert.equal(open.backdropPaddingBottom, '334px');
  assert.equal(open.backdropPaddingTop, '12px');
});

test('sanitizeOperationalQueueActions excludes Delete/Archive actions while preserving operational actions', () => {
  assert.equal(isForbiddenOperationalQueueActionId('delete_wo'), true);
  assert.equal(isForbiddenOperationalQueueActionId('hapus_tiket'), true);
  assert.equal(isForbiddenOperationalQueueActionId('archive_ticket'), true);
  assert.equal(isForbiddenOperationalQueueActionId('detail_wo'), false);
  assert.equal(isForbiddenOperationalQueueActionId('dispatch_review'), false);

  const input = [
    { id: 'detail_wo', label: 'Buka Detail WO' },
    { id: 'dispatch_review', label: 'Dispatch Review' },
    { id: 'approve_wo', label: 'Approve' },
    { id: 'reassign', label: 'Reassign Teknisi' },
    { id: 'chat', label: 'Buka LiveChat' },
    { id: 'whatsapp', label: 'WhatsApp' },
    { id: 'maps', label: 'Google Maps' },
    { id: 'copy_wo', label: 'Salin No. WO' },
    { id: 'delete_wo', label: 'Hapus WO' },
    { id: 'archive_wo', label: 'Arsipkan WO' },
    { id: 'hidden_btn', label: 'Hidden', hidden: true }
  ];

  const output = sanitizeOperationalQueueActions(input);
  assert.deepEqual(
    output.map(a => a.id),
    ['detail_wo', 'dispatch_review', 'approve_wo', 'reassign', 'chat', 'whatsapp', 'maps', 'copy_wo']
  );
});

test('computeDropdownMenuPosition flips upward near bottom and respects 84px mobile bottom nav inset', () => {
  const desktopNearTop = computeDropdownMenuPosition({
    triggerTop: 120,
    triggerBottom: 152,
    triggerLeft: 1200,
    triggerRight: 1232,
    viewportWidth: 1440,
    viewportHeight: 900,
    menuWidth: 224,
    menuHeight: 260
  });
  assert.equal(desktopNearTop.top, 158);
  assert.equal(desktopNearTop.left, 1008);

  const mobileNearBottomNav = computeDropdownMenuPosition({
    triggerTop: 720,
    triggerBottom: 752,
    triggerLeft: 330,
    triggerRight: 366,
    viewportWidth: 390,
    viewportHeight: 844,
    menuWidth: 224,
    menuHeight: 240
  });
  // Usable bottom is 844 - 84 = 760, so menu flips upward above triggerTop (720 - 240 - 6 = 474)
  assert.equal(mobileNearBottomNav.top, 474);
  assert.ok(mobileNearBottomNav.top + 240 <= 760);
  assert.ok(mobileNearBottomNav.left >= 8 && mobileNearBottomNav.left + 224 <= 382);
});

test('normalizeAndroidCardSettings maps quick actions and card density defaults cleanly', () => {
  const defaults = normalizeAndroidCardSettings(null);
  assert.equal(defaults.layoutType, 'cards');
  assert.equal(defaults.touchTargetSize, 'comfortable');
  assert.equal(defaults.cardDensity, 'comfortable');
  assert.equal(defaults.showQuickCall, true);
  assert.equal(defaults.showQuickWhatsApp, true);
  assert.equal(defaults.showQuickDetail, true);
  assert.equal(defaults.highContrastBadges, true);

  const customized = normalizeAndroidCardSettings({
    layoutType: 'compact_list',
    touchTargetSize: 'standard',
    cardDensity: 'compact',
    showQuickCall: false,
    showQuickWhatsApp: false,
    showQuickDetail: false,
    highContrastBadges: false
  });
  assert.equal(customized.layoutType, 'compact_list');
  assert.equal(customized.touchTargetSize, 'standard');
  assert.equal(customized.cardDensity, 'compact');
  assert.equal(customized.showQuickCall, false);
  assert.equal(customized.showQuickWhatsApp, false);
  assert.equal(customized.showQuickDetail, false);
  assert.equal(customized.highContrastBadges, false);
});

test('mergeLeaderColumnsConfig enforces mandatory columns and preserves custom ordering', () => {
  const defaults = [
    { id: 'wo', label: 'No. WO', visible: true, canHide: false },
    { id: 'customer', label: 'Pelanggan', visible: true, canHide: true },
    { id: 'action', label: 'ACTION', visible: true, canHide: false }
  ];
  const saved = [
    { id: 'action', label: 'ACTION', visible: false },
    { id: 'customer', label: 'Pelanggan', visible: false }
  ];
  const merged = mergeLeaderColumnsConfig(saved, defaults);
  assert.deepEqual(
    merged.map(c => ({ id: c.id, visible: c.visible })),
    [
      { id: 'action', visible: true },
      { id: 'customer', visible: false },
      { id: 'wo', visible: true }
    ]
  );
});

test('partitionSidebarNavigation separates operational and admin menus and buildAppSettingCategories drops empty categories', () => {
  const partitioned = partitionSidebarNavigation(
    [
      { id: 'tickets', label: 'Work Order' },
      { id: 'setup', label: 'App Setting' }
    ],
    [
      {
        id: 'app_setting',
        name: 'App Setting',
        submenus: [{ id: 'users', label: 'Users' }]
      },
      {
        id: 'ops',
        name: 'Operations',
        submenus: [{ id: 'sameday', label: 'Same Day' }]
      }
    ]
  );

  assert.equal(partitioned.operationalStandalone.map(i => i.id).join(','), 'tickets');
  assert.equal(partitioned.adminStandalone.map(i => i.id).join(','), 'setup');
  assert.equal(partitioned.operationalCategories.map(c => c.id).join(','), 'ops');
  assert.equal(partitioned.adminCategories.map(c => c.id).join(','), 'app_setting');

  const cats = buildAppSettingCategories(
    [{ key: 'app_config' }, { key: 'ui_builder' }],
    [
      { id: 'c1', code: '01', title: 'General', tabKeys: ['app_config'] },
      { id: 'c2', code: '02', title: 'Empty', tabKeys: ['workflows'] },
      { id: 'c3', code: '03', title: 'Appearance', tabKeys: ['ui_builder'] }
    ]
  );
  assert.deepEqual(
    cats.map(c => c.id),
    ['c1', 'c3']
  );
});

test('buildFloatingSidebarWorkspace maps legacy 3-category and 8-standalone navigation into 4 Main + 5 Workspace Accordion categories without mutating inputs', () => {
  const legacyStandalone = [
    { id: 'overdue_wo', label: 'Overdue WO', order: 5, visible: true },
    { id: 'import', label: 'Import Data WO', order: 4, visible: true },
    { id: 'tickets', label: 'Ticket MyRepublic', order: 2, visible: true },
    { id: 'dashboard', label: 'Dashboard Monitoring', order: 1, visible: true },
    { id: 'monitoring_maps', label: 'Monitoring Maps', order: 3, visible: true },
    { id: 'contact_centre', label: 'Contact Centre', order: 6, visible: true },
    { id: 'verification_desk', label: 'Antrean Verifikasi', order: 1.5, visible: true },
    { id: 'setup', label: 'App Setting', order: 8, visible: true }
  ];
  const legacyCategories = [
    {
      id: 'contractor_area',
      name: 'Contractor & Area',
      order: 1,
      isActive: true,
      mode: 'accordion' as const,
      submenus: [
        { id: 'leader_portal', label: 'Portal Leader', order: 1, visible: true },
        { id: 'wo_assignment', label: 'WO Assignment', order: 2, visible: true }
      ]
    },
    {
      id: 'installer',
      name: 'Installer',
      order: 2,
      isActive: true,
      mode: 'accordion' as const,
      submenus: [{ id: 'installer_mgmt', label: 'Manajemen Teknisi', order: 1, visible: true }]
    },
    {
      id: 'menu_tambahan',
      name: 'Menu Tambahan',
      order: 3,
      isActive: true,
      mode: 'accordion' as const,
      submenus: [
        { id: 'report_data_wo', label: 'Report Data WO', order: 1, visible: true },
        { id: 'database_sync', label: 'Database Sync', order: 2, visible: true },
        { id: 'users', label: 'Manajemen User', order: 3, visible: true }
      ]
    },
    {
      id: 'custom_vendor_hub',
      name: 'Custom Vendor Hub',
      order: 9,
      isActive: true,
      mode: 'accordion' as const,
      submenus: [{ id: 'custom_vendor_tool', label: 'Vendor Tool', order: 1, visible: true }]
    }
  ];

  const snapshotStandalone = JSON.stringify(legacyStandalone);
  const snapshotCategories = JSON.stringify(legacyCategories);

  const result = buildFloatingSidebarWorkspace(legacyStandalone, legacyCategories);

  assert.equal(JSON.stringify(legacyStandalone), snapshotStandalone);
  assert.equal(JSON.stringify(legacyCategories), snapshotCategories);

  assert.deepEqual(
    result.mainMenus.map(m => m.id),
    ['dashboard', 'tickets', 'contact_centre', 'overdue_wo', 'verification_desk']
  );

  assert.deepEqual(
    result.workspaceCategories.map(c => c.id),
    [
      'work_order_ops',
      'contractor_field_ops',
      'reports_analytics',
      'database_integrity',
      'system_admin',
      'custom_vendor_hub'
    ]
  );

  const byId = Object.fromEntries(result.workspaceCategories.map(c => [c.id, c.submenus.map(s => s.id)]));
  assert.deepEqual(byId.work_order_ops, ['leader_portal', 'wo_assignment', 'import']);
  assert.deepEqual(byId.contractor_field_ops, ['installer_mgmt', 'monitoring_maps']);
  assert.deepEqual(byId.reports_analytics, ['report_data_wo']);
  assert.deepEqual(byId.database_integrity, ['database_sync']);
  assert.deepEqual(byId.system_admin, ['users', 'setup']);
  assert.deepEqual(byId.custom_vendor_hub, ['custom_vendor_tool']);
});

test('buildFloatingSidebarWorkspace preserves canonical 5-category schema directly and drops empty categories', () => {
  const main = [
    { id: 'dashboard', label: 'Dashboard Monitoring', order: 1, visible: true },
    { id: 'tickets', label: 'Ticket MyRepublic', order: 2, visible: true },
    { id: 'contact_centre', label: 'Contact Centre', order: 3, visible: true },
    { id: 'overdue_wo', label: 'Overdue WO', order: 4, visible: true },
    { id: 'verification_desk', label: 'Antrean Verifikasi', order: 5, visible: true }
  ];
  const categories = [
    {
      id: 'work_order_ops',
      name: 'Work Order Operations',
      order: 1,
      isActive: true,
      mode: 'accordion' as const,
      submenus: [{ id: 'import', label: 'Import Data WO', order: 1, visible: true }]
    },
    {
      id: 'reports_analytics',
      name: 'Reports & Analytics',
      order: 3,
      isActive: true,
      mode: 'accordion' as const,
      submenus: []
    },
    {
      id: 'system_admin',
      name: 'System Administration',
      order: 5,
      isActive: true,
      mode: 'accordion' as const,
      submenus: [{ id: 'setup', label: 'App Setting', order: 4, visible: true }]
    }
  ];

  const result = buildFloatingSidebarWorkspace(main, categories);
  assert.deepEqual(
    result.mainMenus.map(m => m.id),
    ['dashboard', 'tickets', 'contact_centre', 'overdue_wo', 'verification_desk']
  );
  assert.deepEqual(
    result.workspaceCategories.map(c => c.id),
    ['work_order_ops', 'system_admin']
  );
});

test('computeDropdownMenuPosition keeps Management User kebab menu inside viewport across mobile (360x800), tablet (768x1024), and desktop (1440x900)', () => {
  // 360px narrow smartphone: trigger at far right edge of card
  const mobile360 = computeDropdownMenuPosition({
    triggerTop: 220,
    triggerBottom: 260,
    triggerLeft: 306,
    triggerRight: 346,
    viewportWidth: 360,
    viewportHeight: 800,
    menuWidth: 212,
    menuHeight: 230,
    align: 'right'
  });
  assert.ok(mobile360.left >= 8);
  assert.ok(mobile360.left + 212 <= 360 - 8);
  assert.ok(mobile360.top >= 8);
  assert.ok(mobile360.top + 230 <= 800 - 84);

  // 768px tablet near bottom
  const tabletBottom = computeDropdownMenuPosition({
    triggerTop: 940,
    triggerBottom: 976,
    triggerLeft: 700,
    triggerRight: 736,
    viewportWidth: 768,
    viewportHeight: 1024,
    menuWidth: 212,
    menuHeight: 230,
    align: 'right'
  });
  assert.ok(tabletBottom.left >= 8 && tabletBottom.left + 212 <= 760);
  assert.ok(tabletBottom.top < 940);
  assert.ok(tabletBottom.top + 230 <= 1024 - 12);

  // 1440px desktop table sticky AKSI column
  const desktop = computeDropdownMenuPosition({
    triggerTop: 310,
    triggerBottom: 346,
    triggerLeft: 1368,
    triggerRight: 1404,
    viewportWidth: 1440,
    viewportHeight: 900,
    menuWidth: 212,
    menuHeight: 230,
    align: 'right'
  });
  assert.equal(desktop.top, 352);
  assert.equal(desktop.left, 1192);
});

