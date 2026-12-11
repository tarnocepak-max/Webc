import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Ticket as TicketIcon } from 'lucide-react';
import { DEFAULT_NAVIGATION_DOC, DEFAULT_UI_CONFIG } from '../src/constants/defaultConfig.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { resolveSidebarMenuWorkspace } from '../src/utils/menuAccessRules.ts';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { Sidebar, ICON_REGISTRY as SIDEBAR_ICON_REGISTRY, resolveNavIcon as sidebarResolveNavIcon } from '../src/components/layout/Sidebar.tsx';
import { ICON_REGISTRY, resolveNavIcon } from '../src/components/layout/sidebar/iconRegistry.ts';
import { StandaloneMenuItem } from '../src/components/layout/sidebar/StandaloneMenuItem.tsx';
import { AccordionNavigation } from '../src/components/layout/sidebar/AccordionNavigation.tsx';
import { AccordionSubmenu } from '../src/components/layout/sidebar/AccordionSubmenu.tsx';
import type { User, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function getSidebarSourceFiles(): string[] {
  return [
    'src/components/layout/Sidebar.tsx',
    ...fs
      .readdirSync(path.join(ROOT, 'src/components/layout/sidebar'))
      .sort()
      .map(f => `src/components/layout/sidebar/${f}`)
  ];
}

function renderSidebarSsr(options: {
  role?: UserRole;
  activeTab?: string;
  sidebarState?: 'expanded' | 'minimized';
  isMobileView?: boolean;
}) {
  const {
    role = 'super_admin',
    activeTab = 'dashboard',
    sidebarState = 'expanded',
    isMobileView = false
  } = options;
  const user: User = {
    id: `usr_${role}_3a`,
    name: 'Alya Dispatcher',
    username: `mock_${role}`,
    role,
    active: true
  };
  const perms = DEFAULT_ROLE_PERMISSIONS[role] || [];
  const permSet = new Set<string>(perms);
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
    overdueSummary: { totalOverdue: 14, criticalCount: 14, highCount: 0, warningCount: 0, overdueTickets: [] },
    todayWIB: '2026-12-11',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: string) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS },
    totalLiveChatUnreadCount: 3,
    ticketMyRepublicCount: 245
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
              onChangeState: () => {}
            })
          )
        )
      })
    })
  );
}

test('3A.1: Sidebar.tsx and sidebar/* contain zero hover:-translate, activeGlowShadow, backdrop-blur, or linearGradient and remove legacy icon palette/tile files', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/layout/sidebar/navIconPalette.ts')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/layout/sidebar/ColoredNavIcon.tsx')), false);

  const forbiddenPatterns: Array<[string, RegExp]> = [
    ['hover:-translate', /hover:-translate/],
    ['activeGlowShadow', /activeGlowShadow/],
    ['backdrop-blur', /backdrop-blur/],
    ['linearGradient', /linearGradient/],
    ['ColoredNavIcon', /ColoredNavIcon/],
    ['SidebarIconGradientDefs', /SidebarIconGradientDefs/],
    ['navIconPalette', /navIconPalette/],
    ['active:translate', /active:translate/],
    ['hover:shadow', /hover:shadow/],
    ['uppercase', /\buppercase\b/],
    ['wide tracking', /tracking-\[/]
  ];

  for (const relPath of getSidebarSourceFiles()) {
    const content = readSrc(relPath);
    for (const [label, pattern] of forbiddenPatterns) {
      assert.equal(
        pattern.test(content),
        false,
        `${relPath} must not contain "${label}" after Fase 3A`
      );
    }
  }

  assert.equal(
    /navIconPalette/.test(readSrc('scripts/sidebarContrastAudit.ts')),
    false,
    'scripts/sidebarContrastAudit.ts must not reference navIconPalette.ts'
  );
  assert.equal(
    /navIconPalette/.test(readSrc('tests/fase2bSidebarAccessibility.test.ts')),
    false,
    'tests/fase2bSidebarAccessibility.test.ts must not reference navIconPalette.ts'
  );
});

test('3A.2: iconRegistry maps every navigation item cleanly and assigns unique icons per group across roles', () => {
  assert.equal(SIDEBAR_ICON_REGISTRY, ICON_REGISTRY);
  assert.equal(sidebarResolveNavIcon, resolveNavIcon);

  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  for (const role of ['super_admin', 'dispatch', 'leader'] as UserRole[]) {
    const permSet = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);
    const ws = resolveSidebarMenuWorkspace(doc, role, p => permSet.has(p));

    const mainIcons = ws.mainMenus.map(m => resolveNavIcon(m.id, m.icon));
    assert.equal(
      new Set(mainIcons).size,
      mainIcons.length,
      `Role "${role}" mainMenus must have unique icons per item`
    );

    for (const cat of ws.workspaceCategories) {
      const groupIcons = cat.submenus.map(sub => resolveNavIcon(sub.id, sub.icon));
      assert.equal(
        new Set(groupIcons).size,
        groupIcons.length,
        `Role "${role}" group "${cat.id}" submenus must each have a unique icon`
      );
    }
  }
});

test('3A.3: Rendered icons are 20px stroke 1.75 currentColor without tiles/gradients, and active items use var(--sb-soft) + 3px var(--sb-primary) bar', () => {
  const expandedHtml = renderSidebarSsr({ role: 'super_admin', activeTab: 'dashboard', sidebarState: 'expanded' });
  const miniHtml = renderSidebarSsr({ role: 'super_admin', activeTab: 'dashboard', sidebarState: 'minimized' });
  const drawerHtml = renderSidebarSsr({ role: 'super_admin', activeTab: 'dashboard', sidebarState: 'expanded', isMobileView: true });

  // Panel radii: 14px
  assert.ok(expandedHtml.includes('rounded-[14px]') && expandedHtml.includes('w-[280px]'));
  assert.ok(miniHtml.includes('rounded-[14px]') && miniHtml.includes('w-[76px]'));
  assert.ok(drawerHtml.includes('rounded-r-[14px]'));

  // No SVG linearGradient defs in navigation items/icons (<nav>...</nav>)
  const expandedNavHtml = expandedHtml.match(/<nav\b[\s\S]*<\/nav>/)?.[0] || '';
  const miniNavHtml = miniHtml.match(/<nav\b[\s\S]*<\/nav>/)?.[0] || '';
  assert.ok(expandedNavHtml.length > 0 && miniNavHtml.length > 0);
  assert.equal(expandedNavHtml.includes('<linearGradient'), false);
  assert.equal(miniNavHtml.includes('<linearGradient'), false);

  // Icons: 20px (w-5 h-5), stroke 1.75, rounded ends, token states
  assert.ok(expandedHtml.includes('stroke-width="1.75"'));
  assert.ok(expandedHtml.includes('stroke-linecap="round"'));
  assert.ok(expandedHtml.includes('stroke-linejoin="round"'));
  assert.ok(expandedHtml.includes('w-5 h-5'));
  assert.ok(expandedHtml.includes('text-[var(--sb-primary)]'));
  assert.ok(expandedHtml.includes('text-[var(--sb-text-secondary)]'));
  assert.ok(expandedHtml.includes('group-hover:text-[var(--sb-text-primary)]'));

  // Active item: var(--sb-soft) + 3px var(--sb-primary) left bar
  assert.ok(expandedHtml.includes('bg-[var(--sb-soft)]'));
  assert.ok(expandedHtml.includes('w-[3px] rounded-r-full bg-[var(--sb-primary)]'));

  // Sizing: 38px desktop / 44px drawer, item radius 10px, item text 14px, section/group 12px sentence case
  assert.ok(expandedHtml.includes('min-h-[38px] h-[38px]') && expandedHtml.includes('rounded-[10px]') && expandedHtml.includes('text-[14px]'));
  assert.ok(drawerHtml.includes('min-h-[44px] h-[44px]') && drawerHtml.includes('rounded-[10px]') && drawerHtml.includes('text-[14px]'));
  assert.ok(expandedHtml.includes('text-[12px]') && expandedHtml.includes('>Menu utama<') && expandedHtml.includes('>Ruang kerja<'));
  assert.equal(/\buppercase\b/.test(expandedHtml), false);

  // Check StandaloneMenuItem & AccordionSubmenu active vs idle rendering directly
  const activeItemHtml = renderToStaticMarkup(
    React.createElement(StandaloneMenuItem, {
      id: 'tickets',
      label: 'Semua Work Order',
      icon: TicketIcon,
      isActive: true,
      isMiniMode: false,
      isDrawerMode: false,
      badgeInfo: { text: 245, color: 'purple', exact: true },
      onClick: () => {}
    })
  );
  assert.ok(activeItemHtml.includes('bg-[var(--sb-soft)]'));
  assert.ok(activeItemHtml.includes('w-[3px] rounded-r-full bg-[var(--sb-primary)]'));
  assert.ok(activeItemHtml.includes('text-[var(--sb-primary)]'));
  assert.ok(activeItemHtml.includes('min-w-0 text-left truncate whitespace-nowrap'));
  assert.ok(activeItemHtml.includes('shrink-0'));

  const submenuHtml = renderToStaticMarkup(
    React.createElement(AccordionSubmenu, {
      id: 'import',
      label: 'Import WO',
      icon: TicketIcon,
      isActive: true,
      isDrawerMode: true,
      badgeInfo: null,
      onClick: () => {}
    })
  );
  assert.ok(submenuHtml.includes('min-h-[44px] h-[44px]'));
  assert.ok(submenuHtml.includes('rounded-[10px]'));
  assert.ok(submenuHtml.includes('text-[14px]'));
  assert.ok(submenuHtml.includes('bg-[var(--sb-soft)]'));
  assert.ok(submenuHtml.includes('w-[3px] rounded-r-full bg-[var(--sb-primary)]'));
});
