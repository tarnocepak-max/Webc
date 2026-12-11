import test from 'node:test';
import assert from 'node:assert/strict';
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

test('CommandHubTheme: all 4 roles share unified Purple identity and identical flat role emblem tone', () => {
  const roles = ['super_admin', 'dispatch', 'leader', 'installer'] as const;
  const themes = roles.map(role => resolveCommandHubTheme(role));

  for (const palette of themes) {
    assert.equal(palette.a1, COMMAND_HUB_BRAND_RGB.primary);
    assert.equal(palette.a2, COMMAND_HUB_BRAND_RGB.lilac);
    assert.equal(palette.accentTone, 'violet');
    assert.equal(palette.colors.primary, '#7135B5');
    assert.equal(palette.colors.accent, '#A380FE');
    assert.equal(palette.primaryCtaClass.includes('bg-gradient-'), false);
    assert.equal(palette.primaryCtaClass.includes('inset_0_1px'), false);
    assert.equal(palette.containerClass.includes('inset_0_1px'), false);
  }

  // Roles differ strictly by label & icon; emblem tone is identical across all 4 roles
  assert.equal(new Set(themes.map(t => t.roleBadgeLabel)).size, 4);
  assert.equal(new Set(themes.map(t => t.iconBoxClass)).size, 1);
});

test('CommandHubTheme: explicit tone stays backward compatible, legacy tones map deterministically, and verification tab defaults to violet', () => {
  assert.equal(
    resolveCommandHubTone({ tone: 'pink', functionKey: 'overdue', label: 'Overdue WO', role: 'dispatch' }),
    'pink'
  );
  assert.equal(
    resolveCommandHubTone({ tone: 'cyan', label: 'Import WO', role: 'super_admin' }),
    'cyan'
  );

  assert.equal(resolveCommandHubTone({ tone: 'default', role: 'dispatch' }), 'violet');
  assert.equal(resolveCommandHubTone({ tone: 'warning', role: 'leader' }), 'amber');
  assert.equal(resolveCommandHubTone({ tone: 'danger', role: 'leader' }), 'rose');
  assert.equal(resolveCommandHubTone({ tone: 'success', role: 'installer' }), 'emerald');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'super_admin' }), 'violet');

  assert.equal(COMMAND_HUB_FUNCTION_TONES.overview, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.verification, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.queue, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.assign, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.reassign, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.overdue, 'rose');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.healthy, 'emerald');
  assert.equal(resolveFunctionTone('Antrean Verifikasi QC'), 'violet');
  assert.equal(resolveFunctionTone('Assign WO'), 'violet');
  assert.equal(resolveFunctionTone('Overdue WO'), 'rose');
  assert.equal(resolveFunctionTone('Sync Health'), 'emerald');
});

test('CommandHubTheme: all 11 backward-compatible tone styles use token-based adaptive surfaces', () => {
  assert.equal(COMMAND_HUB_TONES.length, 11);
  for (const tone of COMMAND_HUB_TONES) {
    const style = COMMAND_HUB_TONE_STYLES[tone];
    assert.ok(style, `Missing style definition for tone ${tone}`);
    assert.ok(style.actionCardClass.includes('--mj-'));
    assert.ok(style.metricCardClass.includes('--mj-'));
    assert.ok(style.tabActiveClass.includes('--mj-'));
    assert.ok(style.badgeSolidClass.includes('text-white'));
  }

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

test('DashboardCommandHub render: flat card without decorative layer or duplicate sync, inline HH.mm status, mobile 2-item metadata cap, real-status quick actions, non-overlapping badge, and separated Purple segmented tabs', () => {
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
      summaryMetrics: [
        { id: 'm1', label: 'Active Today', value: 128, sublabel: 'sudah dijadwalkan', tone: 'violet' },
        { id: 'm2', label: 'Overdue WO', value: 9, sublabel: 'perlu tindakan', tone: 'danger' },
        { id: 'm3', label: 'Approved', value: 64, sublabel: 'selesai hari ini', tone: 'success' },
        { id: 'm4', label: 'Ignored Metric', value: 99 }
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

  // No decorative overlay background and no duplicate Hero sync button
  assert.equal(opsHtml.includes('data-testid="command-hub-background"'), false);
  assert.equal(opsHtml.includes('data-testid="command-hub-sync-button"'), false);
  assert.equal(opsHtml.includes('backdrop-blur-xl'), false);

  // Inline LIVE status dot + HH.mm inside metadata (no seconds, no standalone LIVE pill)
  assert.ok(opsHtml.includes('data-testid="kpi-freshness-badge-live"'));
  assert.ok(opsHtml.includes('14.05'));
  assert.equal(opsHtml.includes('14.05:'), false);
  assert.equal(opsHtml.includes('Extra Hidden Meta'), false);

  // Mobile metadata hides secondary items (index >= 1 when statusIndicator present)
  assert.ok(opsHtml.includes('hidden sm:inline-flex'));
  assert.ok(opsHtml.includes('flex-nowrap sm:flex-wrap'));

  // Max 4 quick actions: default icons neutral/purple; Sync Health follows explicit iconTone; Overdue WO red strictly on badge
  assert.equal(opsHtml.includes('data-testid="command-hub-action-extra_ignored"'), false);
  assert.match(opsHtml, /data-testid="command-hub-action-admin_maps"[^>]*data-icon-tone="default"/);
  assert.match(opsHtml, /data-testid="command-hub-action-admin_health"[^>]*data-icon-tone="success"/);
  assert.match(opsHtml, /data-testid="command-hub-action-admin_overdue"[^>]*data-icon-tone="default"[^>]*data-badge-tone="danger"/);
  assert.match(opsHtml, /data-testid="command-hub-action-badge-admin_overdue"[^>]*col-start-2 row-start-1 justify-self-end self-start/);

  // Max 3 summary metrics
  assert.equal(opsHtml.includes('data-testid="command-hub-metric-m4"'), false);

  // Tabs segmented control sits strictly OUTSIDE </section> of the Hero card
  const heroCloseIndex = opsHtml.indexOf('</section>');
  const tabListIndex = opsHtml.indexOf('data-testid="command-hub-tabs"');
  assert.ok(heroCloseIndex > 0 && tabListIndex > heroCloseIndex, 'Tabs must render outside Hero <section>');

  // Active verification tab is Purple (no amber tab border/background); only its small pending badge is amber
  assert.match(
    opsHtml,
    /role="tab"[^>]*aria-selected="true"[^>]*data-testid="command-hub-tab-verification"[^>]*bg-\[var\(--mj-brand-primary\)\] text-white/
  );
  assert.equal(opsHtml.includes('--mj-status-warning-border'), false);
  assert.match(opsHtml, /data-testid="command-hub-tab-badge-verification"[^>]*bg-\[#B45309\]/);
  assert.ok(opsHtml.includes('>Overview<'));
  assert.ok(opsHtml.includes('>Verifikasi<'));
  assert.ok(opsHtml.includes('>Queue<'));
});
