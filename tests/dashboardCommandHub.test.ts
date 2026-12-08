import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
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

test('CommandHubTheme: role mesh channels a1/a2 match role palette specification', () => {
  const sa = resolveCommandHubTheme('super_admin');
  assert.equal(sa.a1, '139 92 246');
  assert.equal(sa.a2, '236 72 153');

  const dp = resolveCommandHubTheme('dispatch');
  assert.equal(dp.a1, '59 130 246');
  assert.equal(dp.a2, '139 92 246');

  const ld = resolveCommandHubTheme('leader');
  assert.equal(ld.a1, '16 185 129');
  assert.equal(ld.a2, '6 182 212');

  const ins = resolveCommandHubTheme('installer');
  assert.equal(ins.a1, '6 182 212');
  assert.equal(ins.a2, '99 102 241');
});

test('CommandHubTheme: explicit tone wins, legacy tones map deterministically, and function fallback works', () => {
  // 1. Explicit canonical tone always wins over functionKey / label
  assert.equal(
    resolveCommandHubTone({ tone: 'pink', functionKey: 'overdue', label: 'Overdue WO', role: 'dispatch' }),
    'pink'
  );
  assert.equal(
    resolveCommandHubTone({ tone: 'cyan', label: 'Import WO', role: 'super_admin' }),
    'cyan'
  );

  // 2. Legacy tone compatibility mapping
  assert.equal(resolveCommandHubTone({ tone: 'default', role: 'dispatch' }), 'indigo');
  assert.equal(resolveCommandHubTone({ tone: 'warning', role: 'leader' }), 'amber');
  assert.equal(resolveCommandHubTone({ tone: 'danger', role: 'leader' }), 'rose');
  assert.equal(resolveCommandHubTone({ tone: 'success', role: 'installer' }), 'emerald');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'super_admin' }), 'violet');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'dispatch' }), 'blue');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'leader' }), 'emerald');
  assert.equal(resolveCommandHubTone({ tone: 'accent', role: 'installer' }), 'cyan');

  // 3. Function fallback table (11 core functions)
  assert.equal(COMMAND_HUB_FUNCTION_TONES.overview, 'indigo');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.verification, 'amber');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.queue, 'sky');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.assign, 'teal');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.reassign, 'orange');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.overdue, 'rose');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.healthy, 'emerald');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.chat, 'pink');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.import, 'violet');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.maps, 'blue');
  assert.equal(COMMAND_HUB_FUNCTION_TONES.recap, 'cyan');

  assert.equal(resolveFunctionTone('Operations Overview'), 'indigo');
  assert.equal(resolveFunctionTone('Antrean Verifikasi QC'), 'amber');
  assert.equal(resolveFunctionTone('Live Queue & Dispatch'), 'sky');
  assert.equal(resolveFunctionTone('Assign WO'), 'teal');
  assert.equal(resolveFunctionTone('Reassign'), 'orange');
  assert.equal(resolveFunctionTone('Overdue WO'), 'rose');
  assert.equal(resolveFunctionTone('Sync Health'), 'emerald');
  assert.equal(resolveFunctionTone('LiveChat'), 'pink');
  assert.equal(resolveFunctionTone('Import WO'), 'violet');
  assert.equal(resolveFunctionTone('Monitoring Maps'), 'blue');
  assert.equal(resolveFunctionTone('Rekap Harian'), 'cyan');
});

test('CommandHubTheme: all 11 tones define complete light and dark classes', () => {
  assert.equal(COMMAND_HUB_TONES.length, 11);
  for (const tone of COMMAND_HUB_TONES) {
    const style = COMMAND_HUB_TONE_STYLES[tone];
    assert.ok(style, `Missing style definition for tone ${tone}`);
    assert.ok(style.actionCardClass.includes('dark:'), `${tone} actionCardClass must include dark: variant`);
    assert.ok(style.metricCardClass.includes('dark:'), `${tone} metricCardClass must include dark: variant`);
    assert.ok(style.metricTopBarClass.includes('dark:'), `${tone} metricTopBarClass must include dark: variant`);
    assert.ok(style.metricValueClass.includes('dark:'), `${tone} metricValueClass must include dark: variant`);
    assert.ok(style.tabActiveClass.includes('dark:'), `${tone} tabActiveClass must include dark: variant`);
    assert.ok(style.tabIdleIconClass.includes('dark:'), `${tone} tabIdleIconClass must include dark: variant`);
    assert.ok(style.syncChipClass.includes('dark:'), `${tone} syncChipClass must include dark: variant`);
    assert.ok(style.syncDotClass.includes('dark:'), `${tone} syncDotClass must include dark: variant`);
    assert.ok(style.actionIconBoxClass.includes('text-white'), `${tone} icon box must maintain crisp white icon contrast`);
    assert.ok(style.badgeSolidClass.includes('text-white'), `${tone} solid badge must maintain crisp white text contrast`);
  }
});

test('CommandHubTheme: assignDistinctCommandHubTones gives unique tones across actions and metrics', () => {
  const dispatchActions = [
    { id: 'dispatch_tickets', label: 'Ticket MyRepublic' },
    { id: 'dispatch_import', label: 'Import WO' },
    { id: 'dispatch_overdue', label: 'Overdue WO' },
    { id: 'dispatch_sameday', label: 'Sameday Input' }
  ];
  const resolvedDispatch = assignDistinctCommandHubTones(dispatchActions, 'dispatch');
  assert.equal(new Set(resolvedDispatch).size, 4);
  assert.deepEqual(resolvedDispatch, ['sky', 'violet', 'rose', 'orange']);

  const leaderActions = [
    { id: 'leader_maps', label: 'Monitoring Maps' },
    { id: 'leader_recap', label: 'Rekap Harian' },
    { id: 'leader_assign_page', label: 'Assign WO' },
    { id: 'leader_reassign_page', label: 'Reassign' }
  ];
  const resolvedLeader = assignDistinctCommandHubTones(leaderActions, 'leader');
  assert.equal(new Set(resolvedLeader).size, 4);
  assert.deepEqual(resolvedLeader, ['blue', 'cyan', 'teal', 'orange']);
});

test('DashboardCommandHub render: background, distinct action & metric tones, and conditional role=tablist tabs', () => {
  const iconNode = React.createElement('span', { 'aria-hidden': 'true' }, '*');

  // 1. Render with tabs (OpsCommandHero / Super Admin behavior)
  const opsHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'super_admin',
      headline: 'Kendali Operasional · SuperAdmin',
      metadataItems: ['8 Des 2026', 'Semua Area'],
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
        { id: 'm1', label: 'Active Today', value: 128, sublabel: 'sudah dijadwalkan', tone: 'blue' },
        { id: 'm2', label: 'Overdue WO', value: 9, sublabel: 'perlu tindakan', tone: 'danger' },
        { id: 'm3', label: 'Sameday Input', value: 14, sublabel: 'masuk hari ini', tone: 'violet' },
        { id: 'm4', label: 'Ignored Metric', value: 99 }
      ],
      tabs: [
        { id: 'overview', label: 'Operations Overview', icon: iconNode, tone: 'indigo' },
        { id: 'verification', label: 'Antrean Verifikasi QC', icon: iconNode, tone: 'amber', count: 12 },
        { id: 'queue', label: 'Live Queue & Dispatch', icon: iconNode, tone: 'sky', count: 37, showZeroCount: true }
      ],
      activeTabId: 'verification',
      onTabChange: noop,
      tabsAriaLabel: 'Ops Command View Switcher'
    })
  );

  // Background rendered inside isolated container with role mesh colors and reduced-motion safe orbs
  assert.ok(opsHtml.includes('data-testid="command-hub-background"'));
  assert.ok(opsHtml.includes('isolate'));
  assert.ok(opsHtml.includes('pointer-events-none'));
  assert.ok(opsHtml.includes('139 92 246'));
  assert.ok(opsHtml.includes('236 72 153'));
  assert.ok(opsHtml.includes('mj-command-hub-orb'));
  assert.ok(opsHtml.includes('motion-reduce:animate-none'));
  assert.ok(opsHtml.includes('mj-command-hub-dotgrid'));

  // Max 4 quick actions & each has distinct tone
  assert.equal(opsHtml.includes('data-testid="command-hub-action-extra_ignored"'), false);
  const actionTones = Array.from(
    opsHtml.matchAll(/data-testid="command-hub-action-[^"]+"[^>]*data-hub-tone="([^"]+)"/g),
    m => m[1]
  );
  assert.equal(actionTones.length, 4);
  assert.equal(new Set(actionTones).size, 4);

  // Max 3 summary metrics, legacy 'danger' -> 'rose', each has distinct tone & 3px top bar
  assert.equal(opsHtml.includes('data-testid="command-hub-metric-m4"'), false);
  const metricTones = Array.from(
    opsHtml.matchAll(/data-testid="command-hub-metric-[^"]+"[^>]*data-hub-tone="([^"]+)"/g),
    m => m[1]
  );
  assert.deepEqual(metricTones, ['blue', 'rose', 'violet']);
  assert.equal(new Set(metricTones).size, 3);
  assert.ok(opsHtml.includes('h-[3px]'));

  // Active tab has aria-selected="true" and amber function styling; inactive tabs have aria-selected="false"
  assert.ok(opsHtml.includes('role="tablist"'));
  assert.match(
    opsHtml,
    /role="tab"[^>]*aria-selected="true"[^>]*data-testid="command-hub-tab-verification"[^>]*data-hub-tone="amber"/
  );
  assert.match(
    opsHtml,
    /data-testid="command-hub-tab-verification"[^>]*bg-amber-500/
  );
  assert.match(
    opsHtml,
    /role="tab"[^>]*aria-selected="false"[^>]*data-testid="command-hub-tab-overview"[^>]*data-hub-tone="indigo"/
  );
  assert.match(
    opsHtml,
    /role="tab"[^>]*aria-selected="false"[^>]*data-testid="command-hub-tab-queue"[^>]*data-hub-tone="sky"/
  );

  // 2. Render without tabs (Leader / Installer behavior -> no tablist rendered)
  const leaderHtml = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'leader',
      headline: 'Vendor PT Alpha · Sektor Tangerang',
      metadataItems: ['8 Des 2026', 'Leader Tangerang'],
      primaryAction: {
        id: 'leader_quick_assign',
        label: 'Disposisi Instan WO',
        icon: iconNode,
        onClick: noop
      },
      quickActions: [
        { id: 'leader_maps', label: 'Monitoring Maps', icon: iconNode, onClick: noop },
        { id: 'leader_recap', label: 'Rekap Harian', icon: iconNode, onClick: noop },
        { id: 'leader_assign_page', label: 'Assign WO', icon: iconNode, onClick: noop },
        { id: 'leader_reassign_page', label: 'Reassign', icon: iconNode, onClick: noop }
      ]
    })
  );

  assert.ok(leaderHtml.includes('data-testid="command-hub-background"'));
  assert.ok(leaderHtml.includes('16 185 129'));
  assert.ok(leaderHtml.includes('6 182 212'));
  assert.equal(leaderHtml.includes('role="tablist"'), false);
  assert.equal(leaderHtml.includes('role="tab"'), false);
});
