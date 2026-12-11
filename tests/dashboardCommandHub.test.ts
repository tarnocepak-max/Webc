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
import { DashboardCommandHub } from '../src/components/dashboard/DashboardCommandHub';

const noop = () => {};

test('CommandHubTheme: all 4 roles share unified Purple + Lilac identity with subtle role emblem differentiation', () => {
  const roles = ['super_admin', 'dispatch', 'leader', 'installer'] as const;
  const themes = roles.map(role => resolveCommandHubTheme(role));

  for (const palette of themes) {
    assert.equal(palette.a1, COMMAND_HUB_BRAND_RGB.primary);
    assert.equal(palette.a2, COMMAND_HUB_BRAND_RGB.lilac);
    assert.equal(palette.accentTone, 'violet');
    assert.equal(palette.colors.primary, '#7135B5');
    assert.equal(palette.colors.accent, '#A380FE');
  }

  // Distinct role labels and icon emblems distinguish roles without breaking brand cohesion
  assert.equal(new Set(themes.map(t => t.roleBadgeLabel)).size, 4);
  assert.equal(new Set(themes.map(t => t.iconBoxClass)).size, 4);
});

test('CommandHubTheme: explicit tone stays backward compatible, legacy tones map deterministically, and semantic tones are reserved', () => {
  // 1. Explicit tone keys remain preserved
  assert.equal(
    resolveCommandHubTone({ tone: 'pink', functionKey: 'overdue', label: 'Overdue WO', role: 'dispatch' }),
    'pink'
  );
  assert.equal(
    resolveCommandHubTone({ tone: 'cyan', label: 'Import WO', role: 'super_admin' }),
    'cyan'
  );

  // 2. Legacy tone compatibility mapping
  assert.equal(resolveCommandHubTone({ tone: 'default', role: 'dispatch' }), 'violet');
  assert.equal(resolveCommandHubTone({ tone: 'warning', role: 'leader' }), 'amber');
  assert.equal(resolveCommandHubTone({ tone: 'danger', role: 'leader' }), 'rose');
  assert.equal(resolveCommandHubTone({ tone: 'success', role: 'installer' }), 'emerald');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'super_admin' }), 'violet');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'dispatch' }), 'violet');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'leader' }), 'violet');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'installer' }), 'violet');

  // 3. Function fallback table: neutral actions use violet, semantic colors strictly for status
  assert.equal(COMMAND_HUB_FUNCTION_TONES.overview, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.verification, 'amber');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.queue, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.assign, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.reassign, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.overdue, 'rose');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.healthy, 'emerald');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.chat, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.import, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.maps, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.recap, 'violet');

  assert.equal(resolveFunctionTone('Operations Overview'), 'violet');
  assert.equal(resolveFunctionTone('Antrean Verifikasi QC'), 'amber');
  assert.equal(resolveFunctionTone('Live Queue & Dispatch'), 'violet');
  assert.equal(resolveFunctionTone('Assign WO'), 'violet');
  assert.equal(resolveFunctionTone('Reassign'), 'violet');
  assert.equal(resolveFunctionTone('Overdue WO'), 'rose');
  assert.equal(resolveFunctionTone('Sync Health'), 'emerald');
  assert.equal(resolveFunctionTone('Refresh Data'), 'violet');
  assert.equal(resolveFunctionTone('LiveChat'), 'violet');
  assert.equal(resolveFunctionTone('Import WO'), 'violet');
  assert.equal(resolveFunctionTone('Monitoring Maps'), 'violet');
  assert.equal(resolveFunctionTone('Rekap Harian'), 'violet');
});

test('CommandHubTheme: all 11 backward-compatible tone styles use token-based adaptive surfaces and high-contrast solid badges', () => {
  assert.equal(COMMAND_HUB_TONES.length, 11);
  for (const tone of COMMAND_HUB_TONES) {
    const style = COMMAND_HUB_TONE_STYLES[tone];
    assert.ok(style, `Missing style definition for tone ${tone}`);
    assert.ok(style.actionCardClass.includes('--mj-'), `${tone} actionCardClass must reference canonical --mj-* tokens`);
    assert.ok(style.metricCardClass.includes('--mj-'), `${tone} metricCardClass must reference canonical --mj-* tokens`);
    assert.ok(style.tabActiveClass.includes('--mj-'), `${tone} tabActiveClass must reference canonical --mj-* tokens`);
    assert.ok(style.badgeSolidClass.includes('text-white'), `${tone} solid badge must maintain crisp white text contrast`);
  }

  // Non-semantic tones stay unified on Purple + Lilac RGB instead of green/blue/cyan dominance
  for (const brandTone of ['violet', 'indigo', 'pink', 'blue', 'sky', 'teal', 'cyan'] as const) {
    assert.equal(COMMAND_HUB_TONE_STYLES[brandTone].rgb, COMMAND_HUB_BRAND_RGB.primary);
  }
});

test('CommandHubTheme: assignDistinctCommandHubTones avoids rainbow rotation for neutral shortcuts', () => {
  const dispatchActions = [
    { id: 'dispatch_tickets', label: 'Ticket MyRepublic' },
    { id: 'dispatch_import', label: 'Import WO' },
    { id: 'dispatch_overdue', label: 'Overdue WO' },
    { id: 'dispatch_sameday', label: 'Sameday Input' }
  ];
  assert.deepEqual(assignDistinctCommandHubTones(dispatchActions, 'dispatch'), [
    'violet',
    'violet',
    'rose',
    'violet'
  ]);

  const leaderActions = [
    { id: 'leader_maps', label: 'Monitoring Maps' },
    { id: 'leader_recap', label: 'Rekap Harian' },
    { id: 'leader_assign_page', label: 'Assign WO' },
    { id: 'leader_reassign_page', label: 'Reassign' }
  ];
  assert.deepEqual(assignDistinctCommandHubTones(leaderActions, 'leader'), [
    'violet',
    'violet',
    'violet',
    'violet'
  ]);
});

test('DashboardCommandHub render: restrained background (no dot grid/orbs/blur-xl), manual sync rendering, metadata cap, and conditional tabs', () => {
  const iconNode = React.createElement('span', { 'aria-hidden': 'true' }, '*');

  // 1. Ops view with onSyncClick (without globalSyncStatus) renders clean manual Sync Data button
  const opsHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'super_admin',
      headline: 'Kendali Operasional · SuperAdmin',
      metadataItems: ['8 Des 2026', 'Semua Area', '5 Vendor', 'Shift Pagi', 'Extra Hidden Meta'],
      onSyncClick: noop,
      syncActionLabel: 'Sync Data',
      primaryAction: {
        id: 'admin_import',
        label: '+ Import Data WO',
        icon: iconNode,
        onClick: noop
      },
      quickActions: [
        { id: 'admin_maps', label: 'Monitoring Maps', icon: iconNode, onClick: noop },
        { id: 'admin_health', label: 'Sync Health', icon: iconNode, onClick: noop },
        { id: 'admin_overdue', label: 'Overdue WO', icon: iconNode, badgeCount: 9, onClick: noop },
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
        { id: 'overview', label: 'Operations Overview', icon: iconNode, tone: 'violet' },
        { id: 'verification', label: 'Antrean Verifikasi QC', icon: iconNode, tone: 'amber', count: 12 },
        { id: 'queue', label: 'Live Queue & Dispatch', icon: iconNode, tone: 'violet', count: 37, showZeroCount: true }
      ],
      activeTabId: 'verification',
      onTabChange: noop,
      tabsAriaLabel: 'Ops Command View Switcher'
    })
  );

  // Subtle background with brand channels and ZERO decorative dot grid / orbs / backdrop-blur-xl
  assert.ok(opsHtml.includes('data-testid="command-hub-background"'));
  assert.ok(opsHtml.includes(COMMAND_HUB_BRAND_RGB.primary));
  assert.ok(opsHtml.includes(COMMAND_HUB_BRAND_RGB.lilac));
  assert.equal(opsHtml.includes('mj-command-hub-orb'), false);
  assert.equal(opsHtml.includes('mj-command-hub-dotgrid'), false);
  assert.equal(opsHtml.includes('backdrop-blur-xl'), false);

  // Manual sync button rendered when onSyncClick is supplied without syncStatus
  assert.ok(opsHtml.includes('data-testid="command-hub-sync-button"'));
  assert.ok(opsHtml.includes('Sync Data'));

  // Loading sync state reflects aria-busy and disabled label
  const syncingHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'dispatch',
      headline: 'Operasional Dispatch',
      metadataItems: ['8 Des 2026'],
      isSyncing: true,
      onSyncClick: noop,
      syncActionLabel: 'Sync Data',
      primaryAction: { id: 'p', label: 'Antrean Verifikasi QC', icon: iconNode, onClick: noop }
    })
  );
  assert.ok(syncingHtml.includes('aria-busy="true"'));
  assert.ok(syncingHtml.includes('Menyinkronkan...'));

  // Metadata capped to 4 items and touch targets preserved
  assert.equal(opsHtml.includes('Extra Hidden Meta'), false);
  assert.ok(opsHtml.includes('min-h-[48px]'));
  assert.ok(opsHtml.includes('min-h-[52px]'));

  // Max 4 quick actions with restrained brand/semantic tones
  assert.equal(opsHtml.includes('data-testid="command-hub-action-extra_ignored"'), false);
  const actionTones = Array.from(
    opsHtml.matchAll(/data-testid="command-hub-action-[^"]+"[^>]*data-hub-tone="([^"]+)"/g),
    m => m[1]
  );
  assert.deepEqual(actionTones, ['violet', 'emerald', 'rose', 'violet']);

  // Max 3 summary metrics with legacy tone mapping
  assert.equal(opsHtml.includes('data-testid="command-hub-metric-m4"'), false);
  const metricTones = Array.from(
    opsHtml.matchAll(/data-testid="command-hub-metric-[^"]+"[^>]*data-hub-tone="([^"]+)"/g),
    m => m[1]
  );
  assert.deepEqual(metricTones, ['violet', 'rose', 'emerald']);
  assert.ok(opsHtml.includes('h-[3px]'));

  // Conditional tabs bar with aria-selected
  assert.ok(opsHtml.includes('role="tablist"'));
  assert.match(
    opsHtml,
    /role="tab"[^>]*aria-selected="true"[^>]*data-testid="command-hub-tab-verification"[^>]*data-hub-tone="amber"/
  );
  assert.match(
    opsHtml,
    /data-testid="command-hub-tab-verification"[^>]*--mj-status-warning-border/
  );

  // 2. Installer / headerless-sync render omits header sync button to prevent duplication
  const installerHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'installer',
      headline: 'Halo, Budi',
      metadataItems: ['8 Des 2026', '@budi'],
      primaryAction: { id: 'installer_tasks', label: 'Buka Tugas Saya', icon: iconNode, onClick: noop },
      quickActions: [
        { id: 'installer_sync', label: 'Refresh Data', icon: iconNode, onClick: noop }
      ]
    })
  );
  assert.equal(installerHtml.includes('data-testid="command-hub-sync-button"'), false);
  assert.equal(installerHtml.includes('role="tablist"'), false);
  assert.ok(installerHtml.includes('113 53 181'));
});
