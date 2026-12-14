import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Ticket as TicketIcon } from 'lucide-react';
import { runSidebarContrastAudit } from '../scripts/sidebarContrastAudit.ts';
import { DEFAULT_CANONICAL_CATEGORIES, DEFAULT_NAVIGATION_DOC, DEFAULT_UI_CONFIG } from '../src/constants/defaultConfig.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import { ROLE_NAVIGATION_LAYOUTS } from '../src/constants/roleNavigationLayout.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import { FASE_3B_CATEGORY_NAMES, migrateLegacyCategoryName, normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { doesMenuMatchSearch, resolveSidebarMenuWorkspace } from '../src/utils/menuAccessRules.ts';
import { evaluateRouteAccess } from '../src/utils/routeAccessGuard.tsx';
import { WORKSPACE_ACCORDION_DEFS } from '../src/utils/uiLayoutHelpers.ts';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import {
  Sidebar,
  computeInitialOpenWorkspaceGroups,
  computeVisibleRoleMenuCount
} from '../src/components/layout/Sidebar.tsx';
import {
  SidebarUserProfile,
  resolveProfileMenuNextIndex,
  resolveUserScopeSubtitle
} from '../src/components/layout/sidebar/SidebarUserProfile.tsx';
import { StandaloneMenuItem } from '../src/components/layout/sidebar/StandaloneMenuItem.tsx';
import { AccordionSubmenu } from '../src/components/layout/sidebar/AccordionSubmenu.tsx';
import { normalizeSidebarBadgeColor } from '../src/components/layout/sidebar/SidebarTypes.ts';
import type { User, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function createMockUser(role: UserRole, overrides: Partial<User> = {}): User {
  const names: Record<UserRole, string> = {
    super_admin: 'Alya Dispatcher',
    dispatch: 'Budi Dispatch',
    leader: 'Citra Leader',
    installer: 'Dedi Teknisi'
  };
  return {
    id: `usr_${role}_3b`,
    username: `user_${role}`,
    name: names[role],
    role,
    active: true,
    ...overrides
  };
}

function renderSidebarSsr(options: {
  role: UserRole;
  userOverrides?: Partial<User>;
  sidebarState?: 'expanded' | 'minimized';
  isMobileView?: boolean;
  extraPermissions?: string[];
  activeTab?: string;
  initialSearchQuery?: string;
}) {
  const {
    role,
    userOverrides,
    sidebarState = 'expanded',
    isMobileView = false,
    extraPermissions = [],
    activeTab = 'dashboard',
    initialSearchQuery = ''
  } = options;
  const user = createMockUser(role, userOverrides);
  const perms = new Set<string>([...(DEFAULT_ROLE_PERMISSIONS[role] || []), ...extraPermissions]);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [],
    coverageAreas: [],
    headerMappings: [],
    rootCauseCategories: [],
    tickets: [],
    scopedTickets: [],
    overdueSummary: {
      totalOverdue: 0,
      criticalCount: 0,
      highCount: 0,
      warningCount: 0,
      overdueTickets: []
    },
    todayWIB: '2026-12-11',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: string) => perms.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS },
    totalLiveChatUnreadCount: 0,
    ticketMyRepublicCount: 0
  };

  const mockUiConfigValue: any = {
    isMobileView,
    config: DEFAULT_UI_CONFIG,
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings
  };

  return renderToStaticMarkup(
    React.createElement(ToastProvider, {
      children: React.createElement(OfflineSyncProvider, {
        children: React.createElement(
          UIConfigContext.Provider,
          { value: mockUiConfigValue },
          React.createElement(
            AppContext.Provider,
            { value: mockAppValue },
            React.createElement(Sidebar, {
              activeTab,
              onNavigate: () => {},
              sidebarState,
              onChangeState: () => {},
              initialSearchQuery
            })
          )
        )
      })
    })
  );
}

test('3B.1: Indonesian workspace group names, idempotent DB migration, Header titles, and search aliases align cleanly', () => {
  const expectedNames = {
    work_order_ops: 'Operasi Work Order',
    contractor_field_ops: 'Kontraktor & lapangan',
    reports_analytics: 'Laporan & analitik',
    database_integrity: 'Database',
    system_admin: 'Administrasi sistem'
  } as const;

  for (const [id, name] of Object.entries(expectedNames)) {
    assert.equal(FASE_3B_CATEGORY_NAMES[id], name);
    assert.equal(DEFAULT_CANONICAL_CATEGORIES.find(c => c.id === id)?.name, name);
    assert.equal(DEFAULT_NAVIGATION_CONFIG.categories.find(c => c.id === id)?.name, name);
    assert.equal(WORKSPACE_ACCORDION_DEFS.find(c => c.id === id)?.name, name);
  }

  // Leader groups retain canonical Indonesian names
  assert.deepEqual(
    ROLE_NAVIGATION_LAYOUTS.leader.groups.map(g => g.name),
    ['Tim & kuota', 'Pantauan lapangan']
  );

  // Idempotent DB migration upgrades legacy English names while preserving custom renames
  assert.equal(migrateLegacyCategoryName('work_order_ops', 'Work Order Operations'), 'Operasi Work Order');
  assert.equal(migrateLegacyCategoryName('contractor_field_ops', 'Contractor & Field Operations'), 'Kontraktor & lapangan');
  assert.equal(migrateLegacyCategoryName('reports_analytics', 'Reports & Analytics'), 'Laporan & analitik');
  assert.equal(migrateLegacyCategoryName('database_integrity', 'Database & Data Integrity'), 'Database');
  assert.equal(migrateLegacyCategoryName('system_admin', 'System Administration'), 'Administrasi sistem');
  assert.equal(migrateLegacyCategoryName('work_order_ops', 'Operasi Kustom Saya'), 'Operasi Kustom Saya');

  const legacyDbDoc = {
    ...DEFAULT_NAVIGATION_DOC,
    categories: [
      { id: 'work_order_ops', name: 'Work Order Operations', icon: 'ClipboardList', order: 1, isActive: true, mode: 'accordion' as const },
      { id: 'contractor_field_ops', name: 'Contractor & Field Operations', icon: 'HardHat', order: 2, isActive: true, mode: 'accordion' as const },
      { id: 'reports_analytics', name: 'Reports & Analytics', icon: 'BarChart3', order: 3, isActive: true, mode: 'accordion' as const },
      { id: 'database_integrity', name: 'Database & Data Integrity', icon: 'Database', order: 4, isActive: true, mode: 'accordion' as const },
      { id: 'system_admin', name: 'System Administration', icon: 'Settings2', order: 5, isActive: true, mode: 'accordion' as const }
    ]
  };
  const docPass1 = normalizeNavigationDoc(legacyDbDoc);
  const docPass2 = normalizeNavigationDoc(docPass1);
  assert.deepEqual(docPass2.categories, docPass1.categories);
  for (const [id, name] of Object.entries(expectedNames)) {
    assert.equal(docPass1.categories.find(c => c.id === id)?.name, name);
  }

  const cfgPass1 = normalizeNavigationConfig({
    ...DEFAULT_NAVIGATION_CONFIG,
    categories: legacyDbDoc.categories.map(c => ({ id: c.id, name: c.name, icon: c.icon, order: c.order, visible: true, mode: c.mode }))
  });
  const cfgPass2 = normalizeNavigationConfig(cfgPass1);
  assert.deepEqual(cfgPass2, cfgPass1);
  for (const [id, name] of Object.entries(expectedNames)) {
    assert.equal(cfgPass1.categories.find(c => c.id === id)?.name, name);
  }

  // Standard terms remain intact in Header and default configs
  const headerSrc = readSrc('src/components/layout/Header.tsx');
  assert.ok(headerSrc.includes("tickets: 'Tiket WO'"));
  assert.ok(headerSrc.includes("verification_desk: 'Verifikasi'"));
  assert.ok(headerSrc.includes("contact_centre: 'LiveChat'"));
  assert.ok(headerSrc.includes("data_deletion: 'Penghapusan Data'"));
  assert.ok(headerSrc.includes("|| 'Operasi Work Order'"));

  // Search matches Indonesian group labels AND legacy English group aliases
  assert.equal(
    doesMenuMatchSearch({ id: 'import', label: 'Import WO' }, 'operasi work order', 'Operasi Work Order', 'work_order_ops'),
    true
  );
  assert.equal(
    doesMenuMatchSearch({ id: 'import', label: 'Import WO' }, 'work order operations', 'Operasi Work Order', 'work_order_ops'),
    true
  );
  assert.equal(
    doesMenuMatchSearch({ id: 'setup', label: 'Pusat pengaturan' }, 'administrasi sistem', 'Administrasi sistem', 'system_admin'),
    true
  );
  assert.equal(
    doesMenuMatchSearch({ id: 'setup', label: 'Pusat pengaturan' }, 'system administration', 'Administrasi sistem', 'system_admin'),
    true
  );
});

test('3B.2: Sidebar badges are consolidated to max 3 tones (rose, amber, purple) with zero emerald badges', () => {
  assert.equal(normalizeSidebarBadgeColor('rose'), 'rose');
  assert.equal(normalizeSidebarBadgeColor('amber'), 'amber');
  assert.equal(normalizeSidebarBadgeColor('purple'), 'purple');
  assert.equal(normalizeSidebarBadgeColor('emerald'), 'purple');
  assert.equal(normalizeSidebarBadgeColor(undefined), 'purple');

  for (const rel of [
    'src/components/layout/sidebar/SidebarTypes.ts',
    'src/components/layout/sidebar/StandaloneMenuItem.tsx',
    'src/components/layout/sidebar/AccordionSubmenu.tsx',
    'src/constants/defaultNavigationConfig.ts'
  ]) {
    const src = readSrc(rel);
    assert.equal(
      src.includes('sb-badge-success') || /['"]emerald['"]/.test(src),
      false,
      `${rel} must not contain decorative emerald badge tones`
    );
  }

  // Legacy persisted emerald badge normalizes cleanly to purple
  const norm = normalizeNavigationConfig({
    ...DEFAULT_NAVIGATION_CONFIG,
    submenuItems: [
      ...DEFAULT_NAVIGATION_CONFIG.submenuItems.filter(s => s.id !== 'data_sync'),
      { id: 'data_sync', name: 'Sinkronisasi data', categoryId: 'database_integrity', order: 2, visible: true, badgeColor: 'emerald' as any }
    ]
  });
  assert.equal(norm.submenuItems.find(s => s.id === 'data_sync')?.badgeColor, 'purple');

  // Standalone & Submenu badges preserve aria-label, tabular-nums, and 99+
  const badgeHtml = renderToStaticMarkup(
    React.createElement(StandaloneMenuItem, {
      id: 'verification_desk',
      label: 'Verifikasi',
      icon: TicketIcon,
      isActive: false,
      isMiniMode: false,
      isDrawerMode: false,
      badgeInfo: { text: 120, color: 'rose', ariaLabel: '120 menunggu verifikasi' },
      onClick: () => {}
    })
  );
  assert.ok(badgeHtml.includes('aria-label="120 menunggu verifikasi"'));
  assert.ok(badgeHtml.includes('tabular-nums'));
  assert.ok(badgeHtml.includes('>99+<'));

  const subBadgeHtml = renderToStaticMarkup(
    React.createElement(AccordionSubmenu, {
      id: 'data_sync',
      label: 'Sinkronisasi data',
      icon: TicketIcon,
      isActive: false,
      isDrawerMode: false,
      badgeInfo: { text: 'Live', color: normalizeSidebarBadgeColor('emerald') },
      onClick: () => {}
    })
  );
  assert.ok(subBadgeHtml.includes('tabular-nums'));
  assert.ok(subBadgeHtml.includes('var(--sb-badge-neutral-bg)'));
});

test('3B.3: Footer is single-row with accessible ARIA menu popover across desktop, mini, and mobile drawer', () => {
  // Real scope helper: never invents data when missing
  assert.equal(resolveUserScopeSubtitle(createMockUser('super_admin')), '');
  assert.equal(
    resolveUserScopeSubtitle(createMockUser('leader', { contractor: 'PT Alpha', area: 'Jakarta Selatan' })),
    'PT Alpha • Jakarta Selatan'
  );
  assert.equal(
    resolveUserScopeSubtitle(createMockUser('leader', { contractor: '  ', area: 'Depok' })),
    'Depok'
  );

  // Keyboard arrow navigation wraps properly
  assert.equal(resolveProfileMenuNextIndex(-1, 'ArrowDown', 3), 0);
  assert.equal(resolveProfileMenuNextIndex(0, 'ArrowDown', 3), 1);
  assert.equal(resolveProfileMenuNextIndex(2, 'ArrowDown', 3), 0);
  assert.equal(resolveProfileMenuNextIndex(0, 'ArrowUp', 3), 2);
  assert.equal(resolveProfileMenuNextIndex(1, 'Home', 3), 0);
  assert.equal(resolveProfileMenuNextIndex(1, 'End', 3), 2);

  // Closed desktop footer has single row + aria-haspopup="menu" aria-expanded="false" + Keluar
  const closedHtml = renderToStaticMarkup(
    React.createElement(SidebarUserProfile, {
      user: createMockUser('leader', { contractor: 'PT Mitra Jaya', area: 'Bekasi' }),
      userRole: 'leader',
      isMiniMode: false,
      isDrawerMode: false,
      onOpenProfile: () => {},
      onChangePassword: () => {},
      onOpenSessions: () => {},
      onLogout: () => {}
    })
  );
  assert.ok(closedHtml.includes('data-testid="sidebar-user-footer"'));
  assert.ok(closedHtml.includes('PT Mitra Jaya • Bekasi'));
  assert.ok(closedHtml.includes('aria-haspopup="menu"'));
  assert.ok(closedHtml.includes('aria-expanded="false"'));
  assert.ok(closedHtml.includes('>Keluar<'));
  assert.equal(closedHtml.includes('role="menu"'), false);

  // Open desktop footer renders role="menu" + role="menuitem" items; super_admin sees Sesi, dispatch/leader do not
  const openSuperAdminHtml = renderToStaticMarkup(
    React.createElement(SidebarUserProfile, {
      user: createMockUser('super_admin'),
      userRole: 'super_admin',
      isMiniMode: false,
      isDrawerMode: false,
      onOpenProfile: () => {},
      onChangePassword: () => {},
      onOpenSessions: () => {},
      onLogout: () => {},
      defaultMenuOpen: true
    })
  );
  assert.ok(openSuperAdminHtml.includes('aria-expanded="true"'));
  assert.ok(openSuperAdminHtml.includes('role="menu"'));
  assert.equal((openSuperAdminHtml.match(/role="menuitem"/g) || []).length, 3);
  assert.ok(openSuperAdminHtml.includes('Profil Saya &amp; Cuti'));
  assert.ok(openSuperAdminHtml.includes('>Password<'));
  assert.ok(openSuperAdminHtml.includes('>Sesi<'));

  const openDispatchHtml = renderToStaticMarkup(
    React.createElement(SidebarUserProfile, {
      user: createMockUser('dispatch'),
      userRole: 'dispatch',
      isMiniMode: false,
      isDrawerMode: false,
      onOpenProfile: () => {},
      onChangePassword: () => {},
      onOpenSessions: () => {},
      onLogout: () => {},
      defaultMenuOpen: true
    })
  );
  assert.equal((openDispatchHtml.match(/role="menuitem"/g) || []).length, 2);
  assert.equal(openDispatchHtml.includes('>Sesi<'), false);

  // Mini mode open popover renders fixed side menu with role="menu" & role="menuitem"
  const openMiniHtml = renderToStaticMarkup(
    React.createElement(SidebarUserProfile, {
      user: createMockUser('super_admin'),
      userRole: 'super_admin',
      isMiniMode: true,
      isDrawerMode: false,
      onOpenProfile: () => {},
      onChangePassword: () => {},
      onOpenSessions: () => {},
      onLogout: () => {},
      defaultMenuOpen: true
    })
  );
  assert.ok(openMiniHtml.includes('aria-haspopup="menu" aria-expanded="true"'));
  assert.ok(openMiniHtml.includes('role="menu"'));
  assert.ok(openMiniHtml.includes('position:fixed'));

  // Mobile drawer touch targets are 44px on trigger, Keluar, and menu items
  const drawerHtml = renderToStaticMarkup(
    React.createElement(SidebarUserProfile, {
      user: createMockUser('leader'),
      userRole: 'leader',
      isMiniMode: false,
      isDrawerMode: true,
      onOpenProfile: () => {},
      onChangePassword: () => {},
      onOpenSessions: () => {},
      onLogout: () => {},
      defaultMenuOpen: true
    })
  );
  assert.ok(drawerHtml.includes('w-11 h-11'));
  assert.ok(drawerHtml.includes('min-h-[44px]'));

  // Drawer respects defaultPrevented so Escape closes popover before closing mobile drawer
  const drawerSrc = readSrc('src/components/layout/sidebar/MobileNavigationDrawer.tsx');
  assert.match(drawerSrc, /if\s*\(e\.defaultPrevented\)\s*\{\s*return;\s*\}/);

  // Reduced motion rules cover new popover/role-card/logout classes
  const css = readSrc('src/index.css');
  const reducedMotionMatch = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\n\}/g) || [];
  const sidebarReduced = reducedMotionMatch.find(b => b.includes('.mj-floating-sidebar-surface')) || '';
  for (const sel of ['.mj-sb-role-card', '.mj-sb-popover', '.mj-sb-popover-item', '.mj-sb-logout-btn', '.mj-sb-profile-card']) {
    assert.ok(sidebarReduced.includes(sel), `Expected ${sel} in prefers-reduced-motion block`);
  }
});

test('3B.4: Role card appears above <nav>, hides in mini mode, and shows exact RBAC + route-guard visible count', () => {
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  for (const [role, expectedLabel, extraPerms] of [
    ['super_admin', 'Super Admin', []],
    ['dispatch', 'Dispatch Ops', []],
    ['dispatch', 'Dispatch Ops', ['delete_wo_data']],
    ['leader', 'Leader Area', []]
  ] as Array<[UserRole, string, string[]]>) {
    const perms = new Set<string>([...(DEFAULT_ROLE_PERMISSIONS[role] || []), ...extraPerms]);
    const checker = (p: any) => perms.has(p);
    const ws = resolveSidebarMenuWorkspace(doc, role, checker);
    const expectedCount = computeVisibleRoleMenuCount(ws.mainMenus, ws.workspaceCategories, role, checker);
    const manualCount = new Set([
      ...ws.mainMenus.filter(m => evaluateRouteAccess(m.id, role, checker).allowed).map(m => m.id),
      ...ws.workspaceCategories
        .flatMap(c => c.submenus)
        .filter(s => evaluateRouteAccess(s.id, role, checker).allowed)
        .map(s => s.id)
    ]).size;
    assert.equal(expectedCount, manualCount);

    const html = renderSidebarSsr({ role, extraPermissions: extraPerms });
    const cardIdx = html.indexOf('data-testid="sidebar-role-card"');
    const navIdx = html.indexOf('<nav');
    assert.ok(cardIdx > 0 && navIdx > cardIdx, `Role card must appear above <nav> for ${role}`);
    assert.ok(html.includes(expectedLabel));
    assert.ok(html.includes(`${expectedCount} menu untuk peran ini`));
  }

  // Mini mode hides role card
  const miniHtml = renderSidebarSsr({ role: 'super_admin', sidebarState: 'minimized' });
  assert.equal(miniHtml.includes('data-testid="sidebar-role-card"'), false);
});

test('3B.5: Search empty states display distinct, informative copy for Menu and Work Order', () => {
  const html = renderSidebarSsr({
    role: 'leader',
    initialSearchQuery: 'xyztidakada'
  });

  assert.ok(
    html.includes('Tidak ada menu untuk “xyztidakada” di peran ini. Coba kata lain.'),
    'Expected exact Indonesian menu empty state in Sidebar SSR'
  );
  assert.ok(
    html.includes('data-testid="sidebar-search-wo-empty"') &&
      html.includes('Tidak ada Work Order untuk “xyztidakada”. Coba nomor WO, ID pelanggan, atau nama pelanggan.'),
    'Expected distinct Work Order empty state copy in Sidebar SSR'
  );
});

test('3B.6: First workspace group opens automatically on login / role switch across roles', () => {
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  for (const [role, expectedFirstGroupId, expectedClosedGroupId] of [
    ['super_admin', 'work_order_ops', 'system_admin'],
    ['dispatch', 'contractor_field_ops', 'reports_analytics'],
    ['leader', 'leader_team_quota', 'leader_field_monitoring']
  ] as const) {
    const perms = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);
    const ws = resolveSidebarMenuWorkspace(doc, role, p => perms.has(p));
    const initialOpen = computeInitialOpenWorkspaceGroups(ws.workspaceCategories, 'dashboard');
    assert.equal(initialOpen[expectedFirstGroupId], true, `${role}: first group ${expectedFirstGroupId} must open`);
    assert.equal(initialOpen[expectedClosedGroupId], false, `${role}: non-first group ${expectedClosedGroupId} starts collapsed`);

    const html = renderSidebarSsr({ role, activeTab: 'dashboard' });
    assert.ok(html.includes(`aria-expanded="true" aria-controls="sidebar-accordion-panel-${expectedFirstGroupId}"`));
    assert.ok(html.includes(`aria-expanded="false" aria-controls="sidebar-accordion-panel-${expectedClosedGroupId}"`));
  }

  // Sidebar resets openGroups on currentUser?.id / userRole change
  const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
  assert.match(sidebarSrc, /lastUserRoleKeyRef\.current\s*!==\s*nextUserRoleKey/);
  assert.match(sidebarSrc, /setOpenGroups\(computeInitialOpenWorkspaceGroups\(workspaceCategories,\s*activeTab\)\)/);
});

test('3B.7: Contrast audit passes on all 6 themes and no backdrop-filter leaks onto menu items', () => {
  const report = runSidebarContrastAudit(path.join(ROOT, 'src/index.css'));
  assert.equal(report.passed, true, `Contrast failures: ${JSON.stringify(report.failures)}`);
  assert.equal(report.themes.length, 6);

  const css = readSrc('src/index.css');
  assert.equal(/\.mj-sb-(?:item|accordion-trigger|popover-item)[^{]*\{[^}]*backdrop-filter/i.test(css), false);
});
