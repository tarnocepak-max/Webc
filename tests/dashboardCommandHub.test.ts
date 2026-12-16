import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  COMMAND_HUB_BRAND_RGB,
  COMMAND_HUB_FUNCTION_TONES,
  COMMAND_HUB_TONES,
  COMMAND_HUB_TONE_STYLES,
  assignDistinctCommandHubTones,
  resolveCommandHubTheme,
  resolveCommandHubTone,
  resolveFunctionTone
} from '../src/config/commandHubTheme';
import { DashboardCommandHub, formatWibHourMinute } from '../src/components/dashboard/DashboardCommandHub';

const noop = () => {};

test('src/index.css defines Slate Hero surface tokens for light & dark modes and scoped reduced-motion pulse rule', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

  // Light Slate tokens
  assert.ok(css.includes('--mj-hero-top: #FFFFFF;'));
  assert.ok(css.includes('--mj-hero-bottom: #E8EEF6;'));
  assert.ok(css.includes('--mj-hero-glow: #8AB4F8;'));

  // Dark Slate tokens
  assert.ok(css.includes('--mj-hero-top: #141D30;'));
  assert.ok(css.includes('--mj-hero-bottom: #0E1626;'));
  assert.ok(css.includes('--mj-hero-glow: #3B6FD8;'));

  // Core Hero classes & reduced motion guard
  assert.ok(css.includes('.mj-hero-surface'));
  assert.ok(css.includes('background-clip: padding-box, padding-box, border-box;'));
  assert.ok(css.includes('.mj-hero-graphic'));
  assert.ok(css.includes('linear-gradient(270deg, #000 0%, #000 25%, transparent 100%)'));
  assert.ok(css.includes('.mj-hero-emblem'));
  assert.ok(css.includes('.mj-hero-cta'));
  assert.ok(css.includes('transform: scale(0.985);'));
  assert.ok(css.includes('.mj-hero-tile'));
  assert.ok(css.includes('.mj-hero-tile-icon'));
  assert.ok(css.includes('.mj-hero-tab-active'));
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.mj-hero-live-dot\s*\{\s*animation:\s*none;/);
});

test('CommandHubTheme: all 4 roles share unified Purple brand identity, identical emblem, sentence-case labels, unique graphic motifs, and zero pink/blue/cyan classes', () => {
  const expected: Array<{
    role: 'super_admin' | 'dispatch' | 'leader' | 'installer';
    label: string;
    graphic: string;
  }> = [
    { role: 'super_admin', label: 'Super Admin', graphic: 'network' },
    { role: 'dispatch', label: 'Dispatch', graphic: 'route' },
    { role: 'leader', label: 'Leader', graphic: 'radar' },
    { role: 'installer', label: 'Installer', graphic: 'signal' }
  ];

  const themes = expected.map(entry => {
    const palette = resolveCommandHubTheme(entry.role);
    assert.equal(palette.roleBadgeLabel, entry.label);
    assert.equal(palette.graphic, entry.graphic);
    assert.equal(palette.a1, COMMAND_HUB_BRAND_RGB.primary);
    assert.equal(palette.a2, COMMAND_HUB_BRAND_RGB.lilac);
    assert.equal(palette.accentTone, 'violet');
    assert.equal(palette.colors.primary, '#7135B5');
    assert.equal(palette.colors.accent, '#A380FE');

    const serializedClasses = [
      palette.containerClass,
      palette.iconBoxClass,
      palette.roleTagClass,
      palette.roleTagTextClass,
      palette.primaryCtaClass,
      palette.quickActionClass
    ].join(' ');
    assert.equal(/\b(pink|blue|cyan|sky|indigo|teal)-/i.test(serializedClasses), false);
    return palette;
  });

  // Roles differ strictly by label, icon, and graphic motif — emblem class is identical
  assert.equal(new Set(themes.map(t => t.roleBadgeLabel)).size, 4);
  assert.equal(new Set(themes.map(t => t.graphic)).size, 4);
  assert.equal(new Set(themes.map(t => t.iconBoxClass)).size, 1);

  // Also ensure DashboardCommandHub & CommandHubGraphic introduce no pink/blue/cyan utility classes
  const hubSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/dashboard/DashboardCommandHub.tsx'), 'utf8');
  const graphicSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/dashboard/CommandHubGraphic.tsx'), 'utf8');
  assert.equal(/\b(bg|text|border|from|to|via)-(pink|blue|cyan|sky|indigo|teal)-/i.test(hubSrc + graphicSrc), false);
});

test('CommandHubTheme: backward-compatible tone helpers keep non-semantic tones on brand RGB', () => {
  assert.equal(COMMAND_HUB_TONES.length, 11);
  assert.equal(resolveCommandHubTone({ tone: 'default', role: 'dispatch' }), 'violet');
  assert.equal(resolveCommandHubTone({ tone: 'warning', role: 'leader' }), 'amber');
  assert.equal(resolveCommandHubTone({ tone: 'danger', role: 'leader' }), 'rose');
  assert.equal(resolveCommandHubTone({ tone: 'success', role: 'installer' }), 'emerald');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.verification, 'violet');
  assert.equal(resolveFunctionTone('Antrean Verifikasi QC'), 'violet');

  for (const brandTone of ['violet', 'indigo', 'pink', 'blue', 'sky', 'teal', 'cyan'] as const) {
    assert.equal(COMMAND_HUB_TONE_STYLES[brandTone].rgb, COMMAND_HUB_BRAND_RGB.primary);
  }

  assert.deepEqual(
    assignDistinctCommandHubTones(
      [
        { id: 'leader_maps', label: 'Monitoring Maps' },
        { id: 'leader_recap', label: 'Rekap Harian' }
      ],
      'leader'
    ),
    ['violet', 'violet']
  );
});

test('formatWibHourMinute returns HH.mm in Asia/Jakarta without seconds', () => {
  assert.equal(formatWibHourMinute('2026-12-11T07:05:49.000Z'), '14.05');
  assert.equal(formatWibHourMinute(null), '');
  assert.equal(formatWibHourMinute('not-a-date'), '');
});

test('DashboardCommandHub render: Slate surface, decorative aria-hidden SVG per role, sentence-case typography, 8px pulsing live dot, 2-col tiles with odd span-2 & inline red badge, and outside segmented tabs', () => {
  const iconNode = React.createElement('span', { 'aria-hidden': 'true' }, '*');

  const opsHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'super_admin',
      headline: 'Kendali Operasional',
      metadataItems: ['11 Des 2026', '5 vendor', 'Shift Pagi', 'Extra Hidden Meta'],
      statusIndicator: {
        status: 'LIVE',
        timeText: '14.05',
        title: 'Status KPI LIVE · 14.05 WIB',
        testId: 'kpi-freshness-badge-live'
      },
      primaryAction: {
        id: 'admin_import',
        label: 'Import Data WO',
        icon: iconNode,
        onClick: noop
      },
      quickActions: [
        { id: 'admin_maps', label: 'Monitoring Maps', icon: iconNode, onClick: noop },
        { id: 'admin_health', label: 'Sync Health', icon: iconNode, iconTone: 'success', onClick: noop },
        { id: 'admin_overdue', label: 'Overdue WO', icon: iconNode, badgeCount: 2362, badgeTone: 'danger', onClick: noop },
        { id: 'admin_tickets_nav', label: 'Ticket Master', icon: iconNode, onClick: noop },
        { id: 'extra_ignored', label: 'Extra Action', icon: iconNode, onClick: noop }
      ],
      tabs: [
        { id: 'overview', label: 'Operations Overview', shortLabel: 'Overview', icon: iconNode },
        { id: 'verification', label: 'Antrean Verifikasi QC', shortLabel: 'Verifikasi', icon: iconNode, badgeVariant: 'pending', count: 12 },
        { id: 'queue', label: 'Live Queue & Dispatch', shortLabel: 'Queue', icon: iconNode, badgeVariant: 'neutral', count: 37, showZeroCount: true }
      ],
      activeTabId: 'verification',
      onTabChange: noop,
      tabsAriaLabel: 'Ops Command View Switcher'
    })
  );

  // Surface, emblem, CTA classes & role-specific aria-hidden SVG graphic
  assert.ok(opsHtml.includes('mj-hero-surface'));
  assert.ok(opsHtml.includes('mj-hero-emblem'));
  assert.ok(opsHtml.includes('mj-hero-cta'));
  assert.match(opsHtml, /<svg[^>]*data-testid="command-hub-graphic-network"[^>]*aria-hidden="true"[^>]*viewBox="0 0 200 140"[^>]*fill="none"/);
  assert.ok(opsHtml.includes('>Super Admin<'));
  assert.equal(opsHtml.includes('data-testid="command-hub-sync-button"'), false);

  // 8px live pulsing dot + HH.mm without seconds + single-line mobile metadata cap
  assert.ok(opsHtml.includes('data-testid="kpi-freshness-badge-live"'));
  assert.ok(opsHtml.includes('w-2 h-2 rounded-full'));
  assert.ok(opsHtml.includes('mj-hero-live-dot'));
  assert.ok(opsHtml.includes('14.05'));
  assert.equal(opsHtml.includes('14.05:'), false);
  assert.equal(opsHtml.includes('Extra Hidden Meta'), false);
  assert.ok(opsHtml.includes('hidden sm:inline-flex'));

  // Quick actions: purple tile icon default, real-status Sync Health override, Overdue WO solid red inline badge + truncated label
  assert.equal(opsHtml.includes('data-testid="command-hub-action-extra_ignored"'), false);
  assert.match(opsHtml, /data-testid="command-hub-action-admin_maps"[^>]*data-icon-tone="default"/);
  assert.match(opsHtml, /data-testid="command-hub-action-admin_health"[^>]*data-icon-tone="success"/);
  assert.match(opsHtml, /data-testid="command-hub-action-admin_overdue"[^>]*data-icon-tone="default"[^>]*data-badge-tone="danger"/);
  assert.match(opsHtml, /data-testid="command-hub-action-badge-admin_overdue"[^>]*bg-\[#BA1A1A\] text-white/);
  assert.ok(opsHtml.includes('truncate break-normal [overflow-wrap:normal]'));

  // Segmented control tabs sit strictly outside </section> of HeroSurface with surface + accent outline active style
  const heroCloseIndex = opsHtml.indexOf('</section>');
  const tabListIndex = opsHtml.indexOf('data-testid="command-hub-tabs"');
  assert.ok(heroCloseIndex > 0 && tabListIndex > heroCloseIndex, 'Tabs must render outside Hero <section>');
  assert.match(opsHtml, /role="tab"[^>]*aria-selected="true"[^>]*data-testid="command-hub-tab-verification"[^>]*mj-hero-tab-active/);
  assert.match(opsHtml, /data-testid="command-hub-tab-badge-verification"[^>]*bg-\[#B45309\]/);
  assert.ok(opsHtml.includes('p-[3px] rounded-[12px]'));
  assert.ok(opsHtml.includes('min-h-[40px]'));

  // Odd tile count (Installer 3 tiles): last tile spans 2 columns on 2-col grid and renders signal motif
  const installerHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'installer',
      headline: 'Tugas Lapangan',
      metadataItems: ['11 Des 2026'],
      statusIndicator: { status: 'ONLINE' },
      primaryAction: { id: 'p', label: 'Buka Tugas Saya', icon: iconNode, onClick: noop },
      quickActions: [
        { id: 't1', label: 'Tugas Saya', icon: iconNode, onClick: noop },
        { id: 't2', label: 'LiveChat', icon: iconNode, onClick: noop },
        { id: 't3', label: 'Refresh Data', icon: iconNode, onClick: noop }
      ]
    })
  );
  assert.match(installerHtml, /data-testid="command-hub-graphic-signal"[^>]*aria-hidden="true"/);
  assert.match(installerHtml, /data-testid="command-hub-action-t3"[^>]*col-span-2/);

  // Dispatch (route) and Leader (radar with long headline) render distinct aria-hidden graphics
  const dispatchHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'dispatch',
      headline: 'Operasional Dispatch',
      metadataItems: ['11 Des 2026'],
      primaryAction: { id: 'd', label: 'Antrean Verifikasi QC', icon: iconNode, onClick: noop }
    })
  );
  assert.match(dispatchHtml, /data-testid="command-hub-graphic-route"[^>]*aria-hidden="true"/);

  const leaderHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'leader',
      headline: 'PT Infrastruktur Telekomunikasi Nusantara Wilayah Jabodetabek Selatan',
      metadataItems: ['7 area, Jakarta Selatan'],
      quickActions: [
        { id: 'leader_maps', label: 'Monitoring Maps', icon: iconNode, onClick: noop },
        { id: 'leader_assign_page', label: 'Assign WO', icon: iconNode, onClick: noop }
      ]
    })
  );
  assert.match(leaderHtml, /data-testid="command-hub-graphic-radar"[^>]*aria-hidden="true"/);
  assert.ok(leaderHtml.includes('PT Infrastruktur Telekomunikasi Nusantara Wilayah Jabodetabek Selatan'));
  assert.equal(leaderHtml.includes('data-testid="command-hub-primary-cta"'), false);
  assert.equal(leaderHtml.includes('sm:flex-row sm:items-center gap-2 min-w-0'), false);
  assert.match(leaderHtml, /data-testid="command-hub-action-leader_assign_page"/);
});
