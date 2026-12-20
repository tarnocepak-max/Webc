import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Ticket as TicketIcon } from 'lucide-react';
import { runSidebarContrastAudit } from '../scripts/sidebarContrastAudit.ts';
import { DEFAULT_NAVIGATION_DOC, DEFAULT_UI_CONFIG } from '../src/constants/defaultConfig.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { Sidebar } from '../src/components/layout/Sidebar.tsx';
import { StandaloneMenuItem } from '../src/components/layout/sidebar/StandaloneMenuItem.tsx';
import { AccordionSubmenu } from '../src/components/layout/sidebar/AccordionSubmenu.tsx';
import { CollapsedFloatingTooltip } from '../src/components/layout/sidebar/CollapsedFloatingTooltip.tsx';
import { SidebarBrand } from '../src/components/layout/sidebar/SidebarBrand.tsx';
import { SidebarUserProfile } from '../src/components/layout/sidebar/SidebarUserProfile.tsx';
import {
  formatSidebarBadgeText,
  resolveSidebarBadgeAriaLabel,
  SIDEBAR_MINI_TOOLTIP_ID
} from '../src/components/layout/sidebar/SidebarTypes.ts';
import { Ticket, User } from '../src/types/index.ts';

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

function createApprovalTicket(index: number): Ticket {
  return {
    id: `t-apr-${index}`,
    woNumber: `WO-APR-${index}`,
    customerName: `Pelanggan ${index}`,
    idCustomer: `CUST-${index}`,
    approvalStatus: 'BUTUH APPROVAL',
    isArchived: false,
    isDeleted: false
  } as Ticket;
}

function renderFullSidebarSsr(options: {
  sidebarState?: 'expanded' | 'minimized';
  butuhApprovalTickets?: number;
  unreadLiveChat?: number;
  totalOverdue?: number;
  ticketMyRepublicCount?: number;
}) {
  const {
    sidebarState = 'expanded',
    butuhApprovalTickets = 5,
    unreadLiveChat = 12,
    totalOverdue = 135,
    ticketMyRepublicCount = 420
  } = options;
  const user: User = {
    id: 'usr_super_admin_2b',
    name: 'Alya Dispatcher',
    username: 'mock_super_admin',
    role: 'super_admin',
    active: true
  };
  const perms = DEFAULT_ROLE_PERMISSIONS.super_admin || [];
  const permSet = new Set<string>(perms);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);
  const tickets = Array.from({ length: butuhApprovalTickets }, (_, idx) => createApprovalTicket(idx + 1));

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
      totalOverdue,
      criticalCount: totalOverdue,
      highCount: 0,
      warningCount: 0,
      overdueTickets: []
    },
    todayWIB: '2026-12-11',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: string) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS },
    totalLiveChatUnreadCount: unreadLiveChat,
    ticketMyRepublicCount,
    woAssignedTodayCount: ticketMyRepublicCount
  };

  const mockUiConfigValue: any = {
    isMobileView: false,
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

test('2B.1: Automated WCAG AA contrast audit passes for all 5 light themes and html.dark including Fase 3A icon pairs >= 3:1 (and fails on sub-threshold tokens)', () => {
  const report = runSidebarContrastAudit(path.join(ROOT, 'src/index.css'));

  assert.equal(report.themes.length, 6, 'Expected 5 light themes + html.dark');
  assert.ok(report.beforeFailures.length > 0, 'Expected baseline before-audit to capture original contrast failures');
  assert.equal(
    report.failures.length,
    0,
    `Sidebar WCAG AA contrast failures detected:\n${JSON.stringify(report.failures, null, 2)}`
  );
  assert.equal(report.passed, true);

  for (const theme of report.themes) {
    for (const pairId of ['icon_normal_on_panel', 'icon_normal_on_soft', 'icon_active_on_soft']) {
      const entry = report.results.find(r => r.theme === theme && r.pairId === pairId);
      assert.ok(entry, `Missing contrast audit pair "${pairId}" for theme "${theme}"`);
      assert.equal(entry.threshold, 3.0);
      assert.ok(entry.ratio >= 3.0 && entry.passed, `Expected ${theme}.${pairId} >= 3.0:1, got ${entry.ratio}:1`);
    }
  }

  // Verify audit actively fails when a pair falls below 4.5:1 / 3.0:1
  const originalCss = readSrc('src/index.css');
  const degradedCss = originalCss
    .replaceAll('--sb-text-secondary: #665A75;', '--sb-text-secondary: #B8B2C4;')
    .replaceAll('--sb-primary: #7135B5;', '--sb-primary: #D8CCF3;');
  const tmpFile = path.join(os.tmpdir(), `mj-contrast-neg-${Date.now()}.css`);
  fs.writeFileSync(tmpFile, degradedCss, 'utf8');
  try {
    const failedReport = runSidebarContrastAudit(tmpFile);
    assert.equal(failedReport.passed, false);
    assert.ok(
      failedReport.failures.some(
        f => f.theme === 'indigo' && f.pairId === 'text_secondary_on_panel' && f.ratio < 4.5
      ),
      'Expected audit to fail when indigo --sb-text-secondary drops below 4.5:1'
    );
    assert.ok(
      failedReport.failures.some(
        f => f.theme === 'indigo' && f.pairId === 'icon_active_on_soft' && f.ratio < 3.0
      ),
      'Expected audit to fail when indigo --sb-primary drops below 3.0:1 against --sb-soft'
    );
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

test('2B.2: Sidebar and sidebar/* contain zero sub-12px informative font sizes and guard truncated text with title', () => {
  const sub12Pattern = /text-\[(?:9|9\.5|10|10\.5|11)px\]/g;
  const files = getSidebarSourceFiles();

  for (const relPath of files) {
    const content = readSrc(relPath);
    const matches = content.match(sub12Pattern) || [];
    assert.deepEqual(
      matches,
      [],
      `${relPath} must not contain sub-12px Tailwind font classes (${matches.join(', ')})`
    );
  }

  const standaloneHtml = renderToStaticMarkup(
    React.createElement(StandaloneMenuItem, {
      id: 'dashboard',
      label: 'Dashboard Operasional Utama Yang Sangat Panjang Sekali',
      icon: TicketIcon,
      isActive: false,
      isMiniMode: false,
      isDrawerMode: false,
      badgeInfo: null,
      onClick: () => {}
    })
  );
  assert.ok(standaloneHtml.includes('truncate'));
  assert.ok(standaloneHtml.includes('title="Dashboard Operasional Utama Yang Sangat Panjang Sekali"'));

  const submenuHtml = renderToStaticMarkup(
    React.createElement(AccordionSubmenu, {
      id: 'verification_desk',
      categoryId: 'work_order_ops',
      label: 'Meja Verifikasi Laporan Teknisi Panjang',
      icon: TicketIcon,
      isActive: false,
      isDrawerMode: false,
      badgeInfo: null,
      onClick: () => {}
    })
  );
  assert.ok(submenuHtml.includes('truncate'));
  assert.ok(submenuHtml.includes('title="Meja Verifikasi Laporan Teknisi Panjang"'));
});

test('2B.3: src/index.css disables sidebar width, chevron, accordion, and tooltip motion under prefers-reduced-motion', () => {
  const css = readSrc('src/index.css');
  const reducedMotionMatch = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\n\}/g) || [];
  const sidebarReducedBlock = reducedMotionMatch.find(block => block.includes('.mj-floating-sidebar-surface'));

  assert.ok(sidebarReducedBlock, 'Expected @media (prefers-reduced-motion: reduce) block for sidebar in src/index.css');
  for (const selector of [
    '.mj-floating-sidebar-surface',
    '.mj-floating-sidebar-drawer',
    '.mj-sb-backdrop',
    '.mj-sb-accordion-panel',
    '.mj-sb-chevron',
    '.mj-sb-tooltip',
    '[data-testid="app-sidebar"]'
  ]) {
    assert.ok(
      sidebarReducedBlock.includes(selector),
      `Expected ${selector} inside sidebar prefers-reduced-motion block`
    );
  }
  assert.match(sidebarReducedBlock, /transition:\s*none\s*!important/);
  assert.match(sidebarReducedBlock, /animation:\s*none\s*!important/);
});

test('2B.4: Mini-mode tooltip triggers set aria-describedby to tooltip id only when visible', () => {
  const visibleTooltipHtml = renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(StandaloneMenuItem, {
        id: 'verification_desk',
        label: 'Meja Verifikasi',
        icon: TicketIcon,
        isActive: false,
        isMiniMode: true,
        isDrawerMode: false,
        badgeInfo: { text: 120, color: 'rose', ariaLabel: '120 menunggu verifikasi' },
        onClick: () => {},
        activeTooltipTriggerId: 'nav-verification_desk',
        tooltipId: SIDEBAR_MINI_TOOLTIP_ID
      }),
      React.createElement(StandaloneMenuItem, {
        id: 'dashboard',
        label: 'Dashboard',
        icon: TicketIcon,
        isActive: true,
        isMiniMode: true,
        isDrawerMode: false,
        badgeInfo: null,
        onClick: () => {},
        activeTooltipTriggerId: 'nav-verification_desk',
        tooltipId: SIDEBAR_MINI_TOOLTIP_ID
      }),
      React.createElement(CollapsedFloatingTooltip, {
        id: SIDEBAR_MINI_TOOLTIP_ID,
        tooltip: {
          triggerId: 'nav-verification_desk',
          label: 'Meja Verifikasi',
          badgeText: '99+',
          top: 120,
          left: 88
        }
      })
    )
  );

  assert.ok(
    visibleTooltipHtml.includes(`aria-label="Meja Verifikasi" aria-describedby="${SIDEBAR_MINI_TOOLTIP_ID}"`),
    'Active mini-mode trigger must link aria-describedby to floating tooltip id'
  );
  assert.ok(
    visibleTooltipHtml.includes(`id="${SIDEBAR_MINI_TOOLTIP_ID}" role="tooltip"`),
    'Floating tooltip must render matching id and role="tooltip"'
  );
  assert.ok(
    visibleTooltipHtml.includes('aria-label="Dashboard"') &&
      !visibleTooltipHtml.includes(`aria-label="Dashboard" aria-describedby="${SIDEBAR_MINI_TOOLTIP_ID}"`),
    'Inactive mini-mode trigger must omit aria-describedby'
  );

  const mockUser: User = {
    id: 'u-1',
    username: 'dispatcher',
    name: 'Alya Dispatcher',
    role: 'super_admin',
    active: true
  };
  const brandAndProfileHtml = renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(SidebarBrand, {
        isDrawerMode: false,
        isMiniMode: true,
        onExpand: () => {},
        onCollapse: () => {},
        onCloseDrawer: () => {},
        activeTooltipTriggerId: 'collapse-expand',
        tooltipId: SIDEBAR_MINI_TOOLTIP_ID
      }),
      React.createElement(SidebarUserProfile, {
        user: mockUser,
        userRole: 'super_admin',
        isMiniMode: true,
        isDrawerMode: false,
        onOpenProfile: () => {},
        onChangePassword: () => {},
        onOpenSessions: () => {},
        onLogout: () => {},
        activeTooltipTriggerId: 'profile-logout',
        tooltipId: SIDEBAR_MINI_TOOLTIP_ID
      })
    )
  );
  assert.ok(
    brandAndProfileHtml.includes(`aria-describedby="${SIDEBAR_MINI_TOOLTIP_ID}"`),
    'SidebarBrand/CollapseButton and SidebarUserProfile triggers must bind aria-describedby when active'
  );
});

test('2B.5: Badges render meaningful aria-label, tabular-nums, and 99+ truncation > 99 in Sidebar SSR while preserving exact WO counts and data-testids', () => {
  assert.equal(formatSidebarBadgeText({ text: 5, color: 'rose' }), '5');
  assert.equal(formatSidebarBadgeText({ text: 100, color: 'rose' }), '99+');
  assert.equal(formatSidebarBadgeText({ text: 1250, color: 'purple', exact: true }), '1250');
  assert.equal(formatSidebarBadgeText({ text: '1250 Unsign', color: 'amber' }), '1250 Unsign');

  assert.equal(
    resolveSidebarBadgeAriaLabel('verification_desk', { text: 5, color: 'rose' }),
    '5 menunggu verifikasi'
  );
  assert.equal(
    resolveSidebarBadgeAriaLabel('verification_desk', { text: 142, color: 'rose' }),
    '142 menunggu verifikasi'
  );

  const fullExpandedHtml = renderFullSidebarSsr({
    sidebarState: 'expanded',
    butuhApprovalTickets: 5,
    unreadLiveChat: 12,
    totalOverdue: 135,
    ticketMyRepublicCount: 420
  });
  assert.ok(fullExpandedHtml.includes('aria-label="5 menunggu verifikasi"'));
  assert.ok(fullExpandedHtml.includes('aria-label="12 pesan belum dibaca"'));
  assert.ok(fullExpandedHtml.includes('aria-label="135 work order overdue"'));
  assert.ok(fullExpandedHtml.includes('aria-label="420 work order aktif"'));
  assert.ok(fullExpandedHtml.includes('>99+<'));
  assert.ok(fullExpandedHtml.includes('>420<'));
  assert.ok(fullExpandedHtml.includes('tabular-nums'));
  for (const testId of [
    'app-sidebar',
    'sidebar-global-search',
    'sidebar-section-operational',
    'sidebar-section-workspace',
    'sidebar-workspace-accordions'
  ]) {
    assert.ok(fullExpandedHtml.includes(`data-testid="${testId}"`), `Missing preserved data-testid="${testId}"`);
  }

  const fullMiniHtml = renderFullSidebarSsr({
    sidebarState: 'minimized',
    butuhApprovalTickets: 142,
    unreadLiveChat: 7,
    totalOverdue: 108,
    ticketMyRepublicCount: 1250
  });
  assert.ok(fullMiniHtml.includes('aria-label="142 menunggu verifikasi"'));
  assert.ok(fullMiniHtml.includes('aria-label="7 pesan belum dibaca"'));
  assert.ok(fullMiniHtml.includes('aria-label="108 work order overdue"'));
  assert.ok(fullMiniHtml.includes('aria-label="1250 work order aktif"'));
  assert.ok(fullMiniHtml.includes('>99+<'));
  assert.ok(fullMiniHtml.includes('>1250<'));

  // Submenu > 99 truncates to 99+ with meaningful aria-label and tabular-nums
  const submenuBadgeHtml = renderToStaticMarkup(
    React.createElement(AccordionSubmenu, {
      id: 'overdue_wo',
      categoryId: 'work_order_ops',
      label: 'Overdue WO',
      icon: TicketIcon,
      isActive: false,
      isDrawerMode: false,
      badgeInfo: { text: 108, color: 'rose', ariaLabel: '108 work order overdue' },
      onClick: () => {}
    })
  );
  assert.ok(submenuBadgeHtml.includes('aria-label="108 work order overdue"'));
  assert.ok(submenuBadgeHtml.includes('tabular-nums'));
  assert.ok(submenuBadgeHtml.includes('>99+<'));
});
