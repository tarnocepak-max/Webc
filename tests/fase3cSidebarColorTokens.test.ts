import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  loadSidebarThemeTokensFromCss,
  runSidebarContrastAudit
} from '../scripts/sidebarContrastAudit.ts';
import { DEFAULT_NAVIGATION_DOC, DEFAULT_UI_CONFIG } from '../src/constants/defaultConfig.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { Sidebar } from '../src/components/layout/Sidebar.tsx';
import type { User, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();
const readRel = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function getSidebarSourceFiles(): string[] {
  const sidebarDir = path.join(ROOT, 'src/components/layout/sidebar');
  return [
    'src/components/layout/Sidebar.tsx',
    ...fs.readdirSync(sidebarDir).sort().map(f => `src/components/layout/sidebar/${f}`)
  ];
}

// Daftar pengecualian eksplisit untuk literal hex data (kosong — seluruh hex UI & data di sidebar telah dipindah ke token)
const ALLOWED_HEX_DATA_EXCLUSIONS: Record<string, string[]> = {};

function createMockUser(role: UserRole = 'super_admin'): User {
  return {
    id: `usr_${role}_3c`,
    username: `user_${role}`,
    name: 'Alya Dispatcher',
    role,
    active: true
  };
}

function renderSidebarSsr(options: {
  role?: UserRole;
  sidebarState?: 'expanded' | 'minimized';
  isMobileView?: boolean;
  initialSearchQuery?: string;
  tickets?: Array<{ woNumber: string; customerId?: string; customerName?: string; contractor?: string; status: string }>;
}) {
  const {
    role = 'super_admin',
    sidebarState = 'expanded',
    isMobileView = false,
    initialSearchQuery = '',
    tickets = []
  } = options;
  const user = createMockUser(role);
  const perms = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [],
    coverageAreas: [],
    headerMappings: [],
    rootCauseCategories: [],
    tickets,
    scopedTickets: tickets,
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
    totalLiveChatUnreadCount: 4,
    ticketMyRepublicCount: 3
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
              onChangeState: () => {},
              initialSearchQuery
            })
          )
        )
      })
    })
  );
}

test('3C.1 Guard: Sidebar.tsx dan sidebar/* memiliki 0 dark:*-[#hex], 0 kelas dark: warna, dan 0 hex literal UI', () => {
  const files = getSidebarSourceFiles();
  const darkHexSpecRegex = /dark:[a-z-]+-\[#/gi;
  const darkHexFullRegex = /dark:(?:[a-z0-9_-]+:)*[a-z0-9_-]+-\[[^\]]*#[0-9a-fA-F]{3,8}[^\]]*\]/g;
  const anyDarkClassRegex = /\bdark:[^\s"'`}]+/g;
  const literalHexRegex = /#[0-9a-fA-F]{3,8}\b/g;

  for (const rel of files) {
    const content = readRel(rel);

    const specMatches = content.match(darkHexSpecRegex) || [];
    assert.equal(specMatches.length, 0, `${rel} masih memiliki dark:*-[#: ${specMatches.join(', ')}`);

    const fullMatches = content.match(darkHexFullRegex) || [];
    assert.equal(fullMatches.length, 0, `${rel} masih memiliki dark hex class: ${fullMatches.join(', ')}`);

    const anyDarkMatches = content.match(anyDarkClassRegex) || [];
    assert.equal(anyDarkMatches.length, 0, `${rel} masih memiliki prefix dark:: ${anyDarkMatches.join(', ')}`);

    const rawHexMatches = content.match(literalHexRegex) || [];
    const allowed = ALLOWED_HEX_DATA_EXCLUSIONS[rel] || [];
    const disallowedHex = rawHexMatches.filter(hex => !allowed.includes(hex));
    assert.equal(disallowedHex.length, 0, `${rel} masih memiliki literal hex warna UI: ${disallowedHex.join(', ')}`);
  }
});

test('3C.2 Token completeness: semua var(--sb-*) di Sidebar.tsx, sidebar/*, dan blok CSS sidebar didefinisikan untuk ke-6 tema', () => {
  const cssPath = path.join(ROOT, 'src/index.css');
  const tokensByTheme = loadSidebarThemeTokensFromCss(cssPath);
  const themes = Object.keys(tokensByTheme) as Array<keyof typeof tokensByTheme>;
  assert.deepEqual(themes.sort(), ['blue', 'dark', 'emerald', 'indigo', 'slate', 'violet']);

  const referencedTokens = new Set<string>();
  for (const rel of getSidebarSourceFiles()) {
    const src = readRel(rel);
    for (const match of src.matchAll(/--sb-[a-z0-9-]+/g)) {
      referencedTokens.add(match[0]);
    }
  }

  const css = readRel('src/index.css');
  const sidebarCssStart = css.indexOf('/* ============================================================================\n * MORAJAWS — SIDEBAR SEMANTIC COLOR TOKENS');
  const sidebarCssEnd = css.indexOf('MORAJAWS — SCOPED LIVECHAT DARK DOODLE');
  assert.ok(sidebarCssStart > 0 && sidebarCssEnd > sidebarCssStart, 'Expected sidebar token CSS section markers');
  const sidebarCssBlock = css.slice(sidebarCssStart, sidebarCssEnd);
  for (const match of sidebarCssBlock.matchAll(/var\((--sb-[a-z0-9-]+)\)/g)) {
    referencedTokens.add(match[1]);
  }

  assert.ok(referencedTokens.size >= 40, `Expected semantic --sb-* token set, got ${referencedTokens.size}`);

  for (const token of [...referencedTokens].sort()) {
    for (const theme of themes) {
      assert.ok(
        Boolean(tokensByTheme[theme][token]),
        `Token ${token} harus terdefinisi pada tema "${theme}" di src/index.css`
      );
    }
  }
});

test('3C.3 Contrast audit: 0 kegagalan WCAG AA across all 6 themes including all new Fase 3C token pairs', () => {
  const report = runSidebarContrastAudit(path.join(ROOT, 'src/index.css'));
  assert.equal(report.passed, true, `Contrast failures: ${JSON.stringify(report.failures)}`);
  assert.equal(report.failures.length, 0);
  assert.deepEqual(report.themes, ['indigo', 'blue', 'emerald', 'slate', 'violet', 'dark']);

  const auditedPairIds = new Set(report.results.map(r => r.pairId));
  for (const expectedNewPair of [
    'mini_control_icon_on_bg',
    'drawer_close_icon_on_bg',
    'control_hover_text_on_hover_bg',
    'search_icon_on_bg',
    'search_input_text_on_bg',
    'search_focus_text_on_bg',
    'search_clear_hover_on_soft',
    'kbd_text_on_bg',
    'label_accent_on_panel',
    'search_count_on_panel',
    'search_group_on_panel',
    'search_error_on_panel',
    'wo_title_on_card',
    'wo_customer_on_card',
    'wo_meta_on_card',
    'wo_status_on_card',
    'wo_card_hover_title',
    'badge_neutral_solid',
    'tooltip_badge',
    'drawer_text_on_bg'
  ]) {
    assert.ok(auditedPairIds.has(expectedNewPair), `New token pair "${expectedNewPair}" must be audited`);
  }
});

test('3C.4 Behavior & data-testid preservation: expanded, minimized, search results, and mobile drawer retain testids and semantics', () => {
  const expandedHtml = renderSidebarSsr({ role: 'super_admin', sidebarState: 'expanded' });
  for (const testId of [
    'app-sidebar',
    'sidebar-global-search',
    'sidebar-role-card',
    'sidebar-section-operational',
    'sidebar-section-workspace',
    'sidebar-workspace-accordions',
    'sidebar-user-footer'
  ]) {
    assert.ok(expandedHtml.includes(`data-testid="${testId}"`), `Expanded missing data-testid="${testId}"`);
  }
  assert.ok(expandedHtml.includes('aria-label="Keluar"'));

  const miniHtml = renderSidebarSsr({ role: 'super_admin', sidebarState: 'minimized' });
  for (const testId of ['app-sidebar', 'sidebar-user-footer']) {
    assert.ok(miniHtml.includes(`data-testid="${testId}"`), `Minimized missing data-testid="${testId}"`);
  }
  assert.ok(miniHtml.includes('aria-label="Cari di Sidebar"'));
  assert.ok(miniHtml.includes('aria-label="Perluas Sidebar"'));

  const searchWithWoHtml = renderSidebarSsr({
    role: 'super_admin',
    sidebarState: 'expanded',
    initialSearchQuery: 'Tiket',
    tickets: [
      {
        woNumber: 'WO-2026-001',
        customerId: 'CUST-100',
        customerName: 'Tiket Pelanggan Test',
        contractor: 'PT Fiber Nusantara',
        status: 'Open'
      }
    ]
  });
  assert.ok(searchWithWoHtml.includes('data-testid="sidebar-search-results"'));
  assert.ok(searchWithWoHtml.includes('aria-label="Bersihkan pencarian"'));
  assert.ok(searchWithWoHtml.includes('Tiket WO'));
  assert.ok(searchWithWoHtml.includes('data-testid="sidebar-search-wo-empty"'));

  const searchEmptyHtml = renderSidebarSsr({
    role: 'super_admin',
    sidebarState: 'expanded',
    initialSearchQuery: 'zzzznotfound'
  });
  for (const testId of [
    'sidebar-search-results',
    'sidebar-search-menu-empty',
    'sidebar-search-wo-empty'
  ]) {
    assert.ok(searchEmptyHtml.includes(`data-testid="${testId}"`), `Empty search missing data-testid="${testId}"`);
  }

  const drawerHtml = renderSidebarSsr({
    role: 'dispatch',
    sidebarState: 'expanded',
    isMobileView: true
  });
  assert.ok(drawerHtml.includes('data-testid="app-sidebar"'));
  assert.ok(drawerHtml.includes('data-drawer-mode="true"'));
  assert.ok(drawerHtml.includes('data-sidebar-close="true"'));
  assert.ok(drawerHtml.includes('role="dialog"'));
});
