import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { KpiCard } from '../src/components/common/KpiCard.tsx';

const ROOT = path.resolve(process.cwd());
const readText = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('KpiCard renders Default interactive state with arrow_outward and tactile classes without false selection', () => {
  const html = renderToStaticMarkup(
    React.createElement(KpiCard, {
      title: 'Total WO Hari Ini',
      value: 14,
      interactive: true,
      selectable: true,
      selectionMode: 'navigation',
      selected: false,
      onClick: () => {}
    })
  );

  assert.match(html, /mj-stitch-kpi-card--interactive/);
  assert.match(html, /arrow_outward/);
  assert.doesNotMatch(html, /mj-stitch-kpi-card--selected/);
  assert.doesNotMatch(html, /Dipilih/);
  assert.doesNotMatch(html, /aria-pressed/);
  assert.doesNotMatch(html, /aria-current/);
});

test('KpiCard selectionMode="navigation" emits aria-current="location" and NEVER aria-pressed', () => {
  const html = renderToStaticMarkup(
    React.createElement(KpiCard, {
      title: 'Butuh Approval',
      value: 5,
      interactive: true,
      selectable: true,
      selectionMode: 'navigation',
      selected: true,
      onClick: () => {}
    })
  );

  assert.match(html, /mj-stitch-kpi-card--selected/);
  assert.match(html, /data-selected="true"/);
  assert.match(html, /aria-current="location"/);
  assert.doesNotMatch(html, /aria-pressed/);
  assert.match(html, /check_circle/);
  assert.match(html, /Dipilih/);
});

test('KpiCard selectionMode="toggle" emits aria-pressed="true" when selected and "false" when unselected', () => {
  const selectedHtml = renderToStaticMarkup(
    React.createElement(KpiCard, {
      title: 'Perlu Revisi',
      value: 2,
      interactive: true,
      selectable: true,
      selectionMode: 'toggle',
      selected: true,
      onClick: () => {}
    })
  );
  const unselectedHtml = renderToStaticMarkup(
    React.createElement(KpiCard, {
      title: 'Perlu Revisi',
      value: 2,
      interactive: true,
      selectable: true,
      selectionMode: 'toggle',
      selected: false,
      onClick: () => {}
    })
  );

  assert.match(selectedHtml, /aria-pressed="true"/);
  assert.match(selectedHtml, /Dipilih/);
  assert.doesNotMatch(selectedHtml, /aria-current/);

  assert.match(unselectedHtml, /aria-pressed="false"/);
  assert.doesNotMatch(unselectedHtml, /Dipilih/);
});

test('KpiCard loading state preserves card dimensions/title, renders Memuat + progress_activity, and disables clicks cleanly', () => {
  const buttonHtml = renderToStaticMarkup(
    React.createElement(KpiCard, {
      title: 'Check-In Lapangan',
      value: 8,
      interactive: true,
      selectable: true,
      selectionMode: 'navigation',
      selected: true,
      isLoading: true,
      onClick: () => {}
    })
  );

  assert.match(buttonHtml, /Check-In Lapangan/);
  assert.match(buttonHtml, /mj-stitch-kpi-card--loading/);
  assert.match(buttonHtml, /aria-busy="true"/);
  assert.match(buttonHtml, /disabled=""/);
  assert.match(buttonHtml, /progress_activity/);
  assert.match(buttonHtml, /Memuat\.\.\./);
  assert.doesNotMatch(buttonHtml, /mj-stitch-kpi-card--selected/);

  const divHtml = renderToStaticMarkup(
    React.createElement(KpiCard, {
      title: 'Total WO',
      value: 10,
      renderAs: 'div',
      interactive: true,
      isLoading: true,
      onClick: () => {}
    })
  );

  assert.match(divHtml, /role="button"/);
  assert.match(divHtml, /aria-disabled="true"/);
  assert.match(divHtml, /aria-busy="true"/);
  assert.doesNotMatch(divHtml, /tabindex="0"/);
});

test('KpiCard nonzero value without selected flag is NEVER visually selected', () => {
  const html = renderToStaticMarkup(
    React.createElement(KpiCard, {
      title: 'Kendala / Revisi',
      value: 99,
      tone: 'danger',
      interactive: true,
      selectable: true,
      selected: false,
      onClick: () => {}
    })
  );

  assert.doesNotMatch(html, /mj-stitch-kpi-card--selected/);
  assert.doesNotMatch(html, /data-selected="true"/);
  assert.doesNotMatch(html, /Dipilih/);
});

test('src/index.css defines MoraJaws Stitch palette variables, 6 KPI tactile states, focus-visible, and reduced-motion rules', () => {
  const css = readText('src/index.css');

  for (const hex of ['#160D29', '#7135B5', '#A380FE', '#FDF7FF', '#1E1335']) {
    assert.ok(css.toUpperCase().includes(hex), `Missing MoraJaws Stitch color ${hex} in src/index.css`);
  }

  for (const selector of [
    '.mj-stitch-kpi-card',
    '.mj-stitch-kpi-card--compact',
    '.mj-stitch-kpi-card--action-warn',
    '.mj-stitch-kpi-card--action-danger',
    '.mj-stitch-kpi-card--interactive:focus-visible',
    '.mj-stitch-kpi-card--selected',
    '.mj-stitch-kpi-card--loading',
    '.mj-stitch-kpi-arrow',
    '@media (prefers-reduced-motion: reduce)'
  ]) {
    assert.ok(css.includes(selector), `Missing KPI state selector/rule: ${selector}`);
  }
  assert.match(css, /\.mj-stitch-kpi-card--interactive[^\{]*:hover/);
  assert.match(css, /\.mj-stitch-kpi-card--interactive[^\{]*:active/);
});

test('Role-specific KPI dashboards wire activeKpiDrilldown and keyboard/cyan-free guardrails cleanly', () => {
  const roleFiles = [
    'src/components/dashboard/DashboardKpiSummaryCards.tsx',
    'src/components/dashboard/OpsCommandHero.tsx',
    'src/components/dashboard/WoDistributionMixCard.tsx',
    'src/components/dashboard/StitchDispatchWorkspace.tsx',
    'src/components/dashboard/StitchOpsCommandCenter.tsx',
    'src/components/portals/StitchLeaderCommandHub.tsx',
    'src/components/portals/InstallerDashboardView.tsx'
  ];

  for (const rel of roleFiles) {
    const src = readText(rel);
    assert.ok(
      src.includes('activeKpiDrilldown') || src.includes('activeFilterKey'),
      `${rel} must wire KPI selected visual state to activeKpiDrilldown`
    );
    assert.doesNotMatch(src, /#2E7D8B|sky-500|cyan-|teal-/, `${rel} must not contain decorative cyan/teal`);
  }

  const dispatchDesk = readText('src/components/dashboard/DispatchVerificationDesk.tsx');
  assert.match(dispatchDesk, /aria-pressed=/);
  assert.match(dispatchDesk, /Dipilih/);

  const leaderProgress = readText('src/components/portals/LeaderProgressDashboardView.tsx');
  assert.match(leaderProgress, /selectionMode="toggle"/);
  assert.match(leaderProgress, /setActiveKpiDrilldown\(null\)/);
  assert.doesNotMatch(leaderProgress, /#2E7D8B/);

  const appTsx = readText('src/App.tsx');
  assert.match(
    appTsx,
    /targetTab === 'dashboard' \|\| targetTab === 'installer_dashboard'[\s\S]*?setActiveKpiDrilldown\(null\)/
  );
});

test('Compact responsive KPI refinement enforces proportional typography, zero-shift selected padding, and role grid breakpoints', () => {
  const css = readText('src/index.css');
  assert.match(css, /\.mj-display-kpi\s*\{[\s\S]*?font-size:\s*22px;/);
  assert.match(css, /@media \(min-width:\s*768px\)[\s\S]*?\.mj-display-kpi\s*\{[\s\S]*?font-size:\s*24px;/);
  assert.match(css, /@media \(min-width:\s*1280px\)[\s\S]*?\.mj-display-kpi\s*\{[\s\S]*?font-size:\s*27px;/);

  assert.match(css, /\.mj-stitch-kpi-card\s*\{[\s\S]*?padding:\s*10px 12px;/);
  assert.match(css, /\.mj-stitch-kpi-card--selected\s*\{[\s\S]*?padding:\s*9px 11px 10px;/);
  assert.match(css, /@media \(min-width:\s*768px\)[\s\S]*?\.mj-stitch-kpi-card\s*\{[\s\S]*?padding:\s*12px 14px;/);
  assert.match(css, /@media \(min-width:\s*768px\)[\s\S]*?\.mj-stitch-kpi-card--selected\s*\{[\s\S]*?padding:\s*11px 13px 12px;/);
  assert.match(css, /@media \(min-width:\s*1280px\)[\s\S]*?\.mj-stitch-kpi-card\s*\{[\s\S]*?padding:\s*14px 16px;/);
  assert.match(css, /@media \(min-width:\s*1280px\)[\s\S]*?\.mj-stitch-kpi-card--selected\s*\{[\s\S]*?padding:\s*13px 15px 14px;/);

  const kpiCardSrc = readText('src/components/common/KpiCard.tsx');
  assert.match(kpiCardSrc, /w-7 h-7 sm:w-8 sm:h-8 rounded-\[10px\]/);
  assert.match(kpiCardSrc, /gap-2 sm:gap-2\.5/);
  assert.match(kpiCardSrc, /gap-1\.5 sm:gap-2/);
  assert.match(kpiCardSrc, /px-1\.5 py-0\.5 rounded-full[\s\S]*?text-\[9\.5px\] sm:text-\[10px\][\s\S]*?Dipilih/);

  const leaderHub = readText('src/components/portals/StitchLeaderCommandHub.tsx');
  assert.match(leaderHub, /grid-cols-2 md:grid-cols-3 min-\[1440px\]:grid-cols-6/);
  assert.match(leaderHub, /grid-cols-1 sm:grid-cols-2 xl:grid-cols-4/);

  const leaderProgress = readText('src/components/portals/LeaderProgressDashboardView.tsx');
  assert.match(leaderProgress, /grid-cols-2 md:grid-cols-3 min-\[1440px\]:grid-cols-5/);

  const installerView = readText('src/components/portals/InstallerDashboardView.tsx');
  assert.match(installerView, /pb-24 sm:pb-8/);
  assert.match(installerView, /grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3/);

  const woMix = readText('src/components/dashboard/WoDistributionMixCard.tsx');
  assert.match(woMix, /card-3d-lavender/);
  assert.match(woMix, /min-h-\[40px\]/);
});

