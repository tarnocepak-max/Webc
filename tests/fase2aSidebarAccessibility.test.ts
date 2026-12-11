import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_NAVIGATION_DOC,
  DEFAULT_UI_CONFIG
} from '../src/constants/defaultConfig.ts';
import { LIGHT_THEME_ACCENT_IDS } from '../src/constants/lightThemePalettes.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { resolveSidebarMenuWorkspace } from '../src/utils/menuAccessRules.ts';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import {
  Sidebar,
  SIDEBAR_FOCUS_SEARCH_EVENT,
  dispatchSidebarFocusSearchEvent,
  resolveNavIcon
} from '../src/components/layout/Sidebar.tsx';
import { AccordionNavigation } from '../src/components/layout/sidebar/AccordionNavigation.tsx';
import {
  MobileNavigationDrawer,
  findInitialDrawerFocusTarget,
  getDrawerFocusableElements,
  trapDrawerTabNavigation
} from '../src/components/layout/sidebar/MobileNavigationDrawer.tsx';
import { SidebarUserProfile } from '../src/components/layout/sidebar/SidebarUserProfile.tsx';
import type { User, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockUser(role: UserRole = 'super_admin'): User {
  return {
    id: `usr_${role}_a11y`,
    name: 'Alya Dispatcher',
    username: `mock_${role}`,
    role,
    active: true
  };
}

function renderSidebarSsr(options: {
  role?: UserRole;
  sidebarState?: 'expanded' | 'minimized' | 'closed';
  isMobileView?: boolean;
}) {
  const { role = 'super_admin', sidebarState = 'expanded', isMobileView = false } = options;
  const user = createMockUser(role);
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
    overdueSummary: { totalOverdue: 0, criticalCount: 0, highCount: 0, warningCount: 0, overdueTickets: [] },
    todayWIB: '2026-12-11',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: string) => permSet.has(p),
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
              activeTab: 'dashboard',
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

// Lightweight mock DOM node builder for focus trap unit tests (Node has no DOM)
interface MockNode {
  tagName: string;
  attributes: Map<string, string>;
  disabled: boolean;
  parentElement: MockNode | null;
  children: MockNode[];
  focused: boolean;
  focusCount: number;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  focus(): void;
  querySelectorAll(selector: string): MockNode[];
  querySelector(selector: string): MockNode | null;
  contains(other: unknown): boolean;
}

function createMockNode(
  tagName: string,
  attrs: Record<string, string | boolean> = {},
  children: MockNode[] = []
): MockNode {
  const attrMap = new Map<string, string>();
  let disabled = false;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false) continue;
    if (k === 'disabled') {
      disabled = true;
      attrMap.set('disabled', '');
    } else if (v === true) {
      attrMap.set(k, '');
    } else {
      attrMap.set(k, String(v));
    }
  }

  const node: MockNode = {
    tagName: tagName.toUpperCase(),
    attributes: attrMap,
    disabled,
    parentElement: null,
    children,
    focused: false,
    focusCount: 0,
    hasAttribute(name: string) {
      return attrMap.has(name);
    },
    getAttribute(name: string) {
      return attrMap.get(name) ?? null;
    },
    focus() {
      node.focused = true;
      node.focusCount += 1;
    },
    querySelectorAll(selector: string) {
      const results: MockNode[] = [];
      const matchesSelector = (el: MockNode): boolean => {
        if (selector.includes('[data-sidebar-close="true"]') && el.getAttribute('data-sidebar-close') === 'true') {
          return true;
        }
        if (selector.includes('button[aria-label="Tutup Menu"]') && el.tagName === 'BUTTON' && el.getAttribute('aria-label') === 'Tutup Menu') {
          return true;
        }
        if (selector.includes('button:not([disabled])') && el.tagName === 'BUTTON' && !el.disabled && !el.hasAttribute('disabled')) {
          return true;
        }
        if (selector.includes('input:not([disabled])') && el.tagName === 'INPUT' && !el.disabled && !el.hasAttribute('disabled')) {
          return true;
        }
        if (selector.includes('a[href]') && el.tagName === 'A' && el.hasAttribute('href')) {
          return true;
        }
        if (selector.includes('[tabindex]:not([tabindex="-1"])')) {
          const ti = el.getAttribute('tabindex');
          if (ti !== null && ti !== '-1') return true;
        }
        return false;
      };
      const walk = (curr: MockNode) => {
        for (const child of curr.children) {
          if (matchesSelector(child)) results.push(child);
          walk(child);
        }
      };
      walk(node);
      return results;
    },
    querySelector(selector: string) {
      return node.querySelectorAll(selector)[0] ?? null;
    },
    contains(other: unknown) {
      if (!other || typeof other !== 'object') return false;
      let curr: MockNode | null = other as MockNode;
      while (curr) {
        if (curr === node) return true;
        curr = curr.parentElement;
      }
      return false;
    }
  };

  for (const child of children) {
    child.parentElement = node;
  }
  return node;
}

test('2A.1: src/index.css defines --sb-ring for all 5 light themes and dark mode, and sidebar files have no bare outline-none', () => {
  const css = readSrc('src/index.css');
  for (const accent of LIGHT_THEME_ACCENT_IDS) {
    const pattern = new RegExp(`html:not\\(\\.dark\\)\\[data-mj-accent="${accent}"\\][\\s\\S]{0,120}--sb-ring:\\s*#[0-9A-Fa-f]{6}`);
    assert.match(css, pattern, `Expected --sb-ring defined for light theme "${accent}"`);
  }
  assert.match(
    css,
    /html\.dark\s*\{[\s\S]{0,120}--sb-ring:\s*#[0-9A-Fa-f]{6}/,
    'Expected --sb-ring defined for html.dark'
  );

  const sidebarFiles = [
    'src/components/layout/Sidebar.tsx',
    ...fs
      .readdirSync(path.join(ROOT, 'src/components/layout/sidebar'))
      .map(f => `src/components/layout/sidebar/${f}`)
  ];
  for (const file of sidebarFiles) {
    const src = readSrc(file);
    assert.equal(
      /\boutline-none\b/.test(src),
      false,
      `${file} must not contain outline-none without replacement`
    );
  }

  for (const mode of ['expanded', 'minimized'] as const) {
    const html = renderSidebarSsr({ role: 'super_admin', sidebarState: mode });
    const buttonTags = html.match(/<(?:button|input)\b[^>]*>/g) || [];
    assert.ok(buttonTags.length > 0, `Expected buttons/inputs in ${mode} mode`);
    for (const tag of buttonTags) {
      assert.ok(
        tag.includes('focus-visible:outline-2') &&
          tag.includes('focus-visible:outline-offset-2') &&
          tag.includes('focus-visible:outline-[var(--sb-ring)]'),
        `Missing visible focus ring classes on element in ${mode} mode: ${tag}`
      );
    }
  }
});

test('2A.2: MobileNavigationDrawer SSR renders dialog ARIA attributes and focus-trap helpers wrap Tab/Shift+Tab while skipping inert', () => {
  const drawerHtml = renderSidebarSsr({
    role: 'super_admin',
    sidebarState: 'expanded',
    isMobileView: true
  });

  assert.ok(drawerHtml.includes('role="dialog"'));
  assert.ok(drawerHtml.includes('aria-modal="true"'));
  assert.ok(drawerHtml.includes('aria-label="Menu navigasi"'));
  assert.ok(drawerHtml.includes('data-testid="app-sidebar"'));
  assert.ok(drawerHtml.includes('data-drawer-mode="true"'));
  assert.ok(drawerHtml.includes('data-sidebar-close="true"'));
  assert.ok(drawerHtml.includes('aria-label="Tutup Menu"'));

  const directHtml = renderToStaticMarkup(
    React.createElement(MobileNavigationDrawer, {
      isOpen: true,
      onClose: () => {},
      children: React.createElement(
        'button',
        { type: 'button', 'data-sidebar-close': 'true', 'aria-label': 'Tutup Menu' },
        'Tutup'
      )
    })
  );
  assert.ok(directHtml.includes('role="dialog"'));
  assert.ok(directHtml.includes('aria-modal="true"'));
  assert.ok(directHtml.includes('aria-label="Menu navigasi"'));

  // Unit tests for focus-trap helpers
  const closeBtn = createMockNode('button', { 'data-sidebar-close': 'true', 'aria-label': 'Tutup Menu' });
  const searchInput = createMockNode('input', { type: 'text' });
  const inertChildBtn = createMockNode('button', { type: 'button' });
  const closedPanel = createMockNode('div', { inert: true, 'aria-hidden': 'true' }, [inertChildBtn]);
  const disabledBtn = createMockNode('button', { disabled: true });
  const logoutBtn = createMockNode('button', { 'aria-label': 'Keluar' });
  const container = createMockNode('aside', { role: 'dialog' }, [
    closeBtn,
    searchInput,
    closedPanel,
    disabledBtn,
    logoutBtn
  ]);

  const initialTarget = findInitialDrawerFocusTarget(container as unknown as ParentNode);
  assert.equal(initialTarget, closeBtn as unknown as HTMLElement);

  const focusables = getDrawerFocusableElements(container as unknown as ParentNode);
  assert.deepEqual(
    focusables,
    [closeBtn, searchInput, logoutBtn] as unknown as HTMLElement[],
    'Inert panel children and disabled buttons must not be focusable'
  );

  // Tab on last element wraps to first
  let prevented = false;
  const wrappedForward = trapDrawerTabNavigation(
    {
      key: 'Tab',
      shiftKey: false,
      preventDefault: () => {
        prevented = true;
      }
    },
    container as unknown as ParentNode,
    logoutBtn as unknown as Element
  );
  assert.equal(wrappedForward, true);
  assert.equal(prevented, true);
  assert.equal(closeBtn.focusCount, 1);

  // Shift+Tab on first element wraps to last
  prevented = false;
  const wrappedBackward = trapDrawerTabNavigation(
    {
      key: 'Tab',
      shiftKey: true,
      preventDefault: () => {
        prevented = true;
      }
    },
    container as unknown as ParentNode,
    closeBtn as unknown as Element
  );
  assert.equal(wrappedBackward, true);
  assert.equal(prevented, true);
  assert.equal(logoutBtn.focusCount, 1);

  // Tab on middle element does not preventDefault
  prevented = false;
  const middleTab = trapDrawerTabNavigation(
    {
      key: 'Tab',
      shiftKey: false,
      preventDefault: () => {
        prevented = true;
      }
    },
    container as unknown as ParentNode,
    searchInput as unknown as Element
  );
  assert.equal(middleTab, false);
  assert.equal(prevented, false);

  // Esc handling remains active in MobileNavigationDrawer source
  const drawerSrc = readSrc('src/components/layout/sidebar/MobileNavigationDrawer.tsx');
  assert.match(drawerSrc, /e\.key === 'Escape'/);
  assert.match(drawerSrc, /triggerEl\.focus\(\)/);
});

test('2A.3: AccordionNavigation SSR links trigger aria-controls to panel id and marks closed panels inert', () => {
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const permSet = new Set<string>(DEFAULT_ROLE_PERMISSIONS.super_admin);
  const ws = resolveSidebarMenuWorkspace(doc, 'super_admin', p => permSet.has(p));

  const html = renderToStaticMarkup(
    React.createElement(AccordionNavigation, {
      categories: ws.workspaceCategories,
      activeTab: 'dashboard',
      openGroups: { work_order_ops: true, database_integrity: false, system_admin: false },
      isDrawerMode: false,
      onToggleGroup: () => {},
      onItemClick: () => {},
      resolveIcon: resolveNavIcon,
      getBadge: () => null,
      isSubmenuActive: (subId, tab) => subId === tab
    })
  );

  // Open group: aria-expanded="true", aria-controls points to panel id, panel has no inert
  assert.ok(html.includes('aria-expanded="true" aria-controls="sidebar-accordion-panel-work_order_ops"'));
  assert.match(
    html,
    /<div id="sidebar-accordion-panel-work_order_ops"[^>]*aria-hidden="false"[^>]*>/
  );
  const openPanelTag = html.match(/<div id="sidebar-accordion-panel-work_order_ops"[^>]*>/)?.[0] || '';
  assert.equal(/\binert\b/.test(openPanelTag), false, 'Open accordion panel must not have inert');

  // Closed group: aria-expanded="false", aria-controls points to panel id, panel has inert and aria-hidden="true"
  assert.ok(html.includes('aria-expanded="false" aria-controls="sidebar-accordion-panel-system_admin"'));
  const closedPanelTag = html.match(/<div id="sidebar-accordion-panel-system_admin"[^>]*>/)?.[0] || '';
  assert.ok(closedPanelTag.includes('aria-hidden="true"'));
  assert.ok(/\binert\b/.test(closedPanelTag), 'Closed accordion panel must have inert');
});

test('2A.4: Mini mode profile avatar renders as button with tooltip handlers on hover and focus', () => {
  const miniProfileHtml = renderToStaticMarkup(
    React.createElement(SidebarUserProfile, {
      user: createMockUser('super_admin'),
      userRole: 'super_admin',
      isMiniMode: true,
      isDrawerMode: false,
      onOpenProfile: () => {},
      onChangePassword: () => {},
      onOpenSessions: () => {},
      onLogout: () => {},
      onTooltipShow: () => {},
      onTooltipHide: () => {}
    })
  );

  assert.match(
    miniProfileHtml,
    /<button type="button"[^>]*aria-label="Alya Dispatcher \(Super Admin\)"[^>]*>AD<\/button>/
  );
  assert.equal(
    /<div[^>]*>AD<\/div>/.test(miniProfileHtml),
    false,
    'Mini mode avatar must be a <button>, not a <div>'
  );

  const profileSrc = readSrc('src/components/layout/sidebar/SidebarUserProfile.tsx');
  const mouseEnterCount = (profileSrc.match(/onMouseEnter=/g) || []).length;
  const focusCount = (profileSrc.match(/onFocus=/g) || []).length;
  assert.equal(mouseEnterCount, focusCount, 'Every tooltip onMouseEnter must pair with onFocus');

  // Verify all mini-mode tooltip sources pair hover & focus, and closing tooltip never blurs/steals focus
  for (const relPath of [
    'src/components/layout/Sidebar.tsx',
    'src/components/layout/sidebar/SidebarBrand.tsx',
    'src/components/layout/sidebar/SidebarCollapseButton.tsx',
    'src/components/layout/sidebar/StandaloneMenuItem.tsx',
    'src/components/layout/sidebar/SidebarUserProfile.tsx'
  ]) {
    const fileSrc = readSrc(relPath);
    const enterMatches = (fileSrc.match(/onMouseEnter=/g) || []).length;
    const focusMatches = (fileSrc.match(/onFocus=/g) || []).length;
    const leaveMatches = (fileSrc.match(/onMouseLeave=/g) || []).length;
    const blurMatches = (fileSrc.match(/onBlur=/g) || []).length;
    assert.equal(enterMatches, focusMatches, `${relPath}: onMouseEnter must equal onFocus`);
    assert.equal(leaveMatches, blurMatches, `${relPath}: onMouseLeave must equal onBlur`);
  }
  const tooltipSrc = readSrc('src/components/layout/sidebar/CollapsedFloatingTooltip.tsx');
  assert.ok(tooltipSrc.includes('role="tooltip"'));
  assert.ok(tooltipSrc.includes('pointer-events-none'));
  const sidebarForTooltip = readSrc('src/components/layout/Sidebar.tsx');
  assert.match(sidebarForTooltip, /if \(e\.key === 'Escape'\)\s*\{\s*setFloatingTooltip\(null\);/);
  assert.equal(/\.blur\(\)/.test(sidebarForTooltip), false, 'Tooltip dismissal must never call .blur()');
});

test('2A.5: Sidebar replaces __mjFocusSidebarSearch with typed CustomEvent payload and marks search result counts aria-live="polite"', () => {
  const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
  assert.equal(
    sidebarSrc.includes('__mjFocusSidebarSearch'),
    false,
    'Sidebar.tsx must not reference window.__mjFocusSidebarSearch'
  );
  const appSrc = readSrc('src/App.tsx');
  assert.equal(
    appSrc.includes('__mjFocusSidebarSearch'),
    false,
    'src/App.tsx must not reference window.__mjFocusSidebarSearch'
  );
  assert.match(appSrc, /dispatchSidebarFocusSearchEvent\(\{/);

  // Verify custom event dispatch helper sends structured payload
  let capturedEvent: any = null;
  const prevWindow = (globalThis as any).window;
  (globalThis as any).window = {
    dispatchEvent(evt: Event) {
      capturedEvent = evt;
      return true;
    }
  };
  try {
    dispatchSidebarFocusSearchEvent({
      focusSearch: true,
      expandIfCollapsed: true,
      source: 'mini-button'
    });
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  }
  assert.ok(capturedEvent, 'Expected CustomEvent to be dispatched');
  assert.equal(capturedEvent.type, SIDEBAR_FOCUS_SEARCH_EVENT);
  assert.deepEqual(capturedEvent.detail, {
    focusSearch: true,
    expandIfCollapsed: true,
    source: 'mini-button'
  });

  // Verify aria-live="polite" for search result counts and preservation of all data-testids
  const politeCountMatches = sidebarSrc.match(/aria-live="polite"/g) || [];
  assert.ok(
    politeCountMatches.length >= 2,
    'Expected aria-live="polite" on both Menu & Fitur and Work Order search result counts'
  );

  const expandedHtml = renderSidebarSsr({ role: 'super_admin', sidebarState: 'expanded' });
  for (const testId of [
    'app-sidebar',
    'sidebar-global-search',
    'sidebar-section-operational',
    'sidebar-section-workspace',
    'sidebar-workspace-accordions'
  ]) {
    assert.ok(
      expandedHtml.includes(`data-testid="${testId}"`),
      `Preserved data-testid="${testId}" missing`
    );
  }
});
