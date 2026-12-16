import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WoDistributionMixCard } from '../src/components/dashboard/WoDistributionMixCard';
import type { WOKpiSummary } from '../src/types/index.ts';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

const sampleCounts: WOKpiSummary['counts'] = {
  totalToday: 40,
  unassigned: 4,
  assigned: 36,
  notCheckedIn: 6,
  checkedInProgress: 10,
  reportPending: 2,
  reportComplete: 18,
  reportReschedule: 1,
  reportCancel: 1,
  butuhApproval: 7,
  approved: 15,
  approvedDone: 14,
  approvedPending: 1,
  approvedReschedule: 0,
  approvedCancel: 0,
  approvalRatePct: 37.5,
  completionRatePct: 35,
  revisionRejected: 2,
  revisionUnassigned: 6,
  kendalaRevisi: 4,
  closed: 15,
  unmappedDistribution: 1
};

test('WoDistributionMixCard renders donut chart, actual counts, completion pct, categories, and loading state', () => {
  const html = renderToStaticMarkup(
    React.createElement(WoDistributionMixCard, {
      counts: sampleCounts,
      isLoading: false,
      onDrillDown: () => {}
    })
  );

  assert.ok(html.includes('data-testid="wo-distribution-mix"'));
  assert.ok(html.includes('card-3d-lavender'));
  assert.ok(html.includes('WO Distribution Mix'));
  assert.ok(html.includes('aria-label="WO Distribution Donut Chart"'));
  assert.ok(html.includes('stroke-dasharray='));
  assert.ok(html.includes('data-target-value="40"'));
  assert.ok(html.includes('TOTAL WO'));
  assert.ok(html.includes('data-target-value="35"'));
  assert.ok(html.includes('% Done'));
  assert.ok(html.includes('Checked-In'));
  assert.ok(html.includes('data-target-value="10"'));
  assert.ok(html.includes('Approved Done'));
  assert.ok(html.includes('data-target-value="14"'));
  assert.ok(html.includes('Butuh Approval'));
  assert.ok(html.includes('data-target-value="7"'));
  assert.ok(html.includes('Revisi / Unassigned'));
  // Revisi (2) + Unassigned (4) = 6
  assert.ok(html.includes('data-target-value="6"'));

  // Loading state renders aria-busy="true" placeholder instead of target values
  const loadingHtml = renderToStaticMarkup(
    React.createElement(WoDistributionMixCard, {
      counts: sampleCounts,
      isLoading: true,
      onDrillDown: () => {}
    })
  );
  assert.ok(loadingHtml.includes('aria-busy="true"'));
  assert.equal(loadingHtml.includes('data-target-value="40"'), false);
});

test('Superadmin Dashboard order: DashboardCommandHub -> WoDistributionMixCard -> overviewTopSlot (KPI Cards) -> StitchOpsCommandCenter', () => {
  const heroSrc = readWorkspaceFile('src/components/dashboard/OpsCommandHero.tsx');
  const cmdSrc = readWorkspaceFile('src/components/dashboard/StitchOpsCommandCenter.tsx');
  const overviewSrc = readWorkspaceFile('src/components/dashboard/DashboardOverview.tsx');

  // OpsCommandHero renders Command Hub, then inside overview: super_admin WoDistributionMixCard -> overviewTopSlot -> StitchOpsCommandCenter
  const posHub = heroSrc.indexOf('<DashboardCommandHub');
  const posOverview = heroSrc.indexOf("activeView === 'overview'");
  const posMix = heroSrc.indexOf('<WoDistributionMixCard');
  const posTopSlot = heroSrc.indexOf('{overviewTopSlot}');
  const posDispatch = heroSrc.indexOf('<StitchDispatchWorkspace');
  const posCmdCenter = heroSrc.indexOf('<StitchOpsCommandCenter');

  assert.ok(posHub !== -1);
  assert.ok(posOverview !== -1);
  assert.ok(posMix !== -1);
  assert.ok(posTopSlot !== -1);
  assert.ok(posDispatch !== -1);
  assert.ok(posCmdCenter !== -1);

  assert.ok(posHub < posOverview, 'DashboardCommandHub must appear before overview tab content');
  assert.ok(posOverview < posMix, 'WoDistributionMixCard must render inside overview tab');
  assert.ok(posMix < posTopSlot, 'WoDistributionMixCard must appear before overviewTopSlot (KPI Summary Cards)');
  assert.ok(posTopSlot < posDispatch, 'overviewTopSlot must appear before StitchDispatchWorkspace');
  assert.ok(posTopSlot < posCmdCenter, 'overviewTopSlot must appear before StitchOpsCommandCenter');

  // Role scope: WoDistributionMixCard rendered for both super_admin and dispatch
  assert.match(
    heroSrc,
    /\(currentUser\.role === 'super_admin' \|\| currentUser\.role === 'dispatch'\) && \(\s*<WoDistributionMixCard/
  );

  // No duplicate WO Distribution Mix inside StitchOpsCommandCenter
  assert.equal(cmdSrc.includes('WO Distribution Mix'), false);
  assert.equal(cmdSrc.includes('WO Distribution Donut Chart'), false);

  // Leader early return preserved in DashboardOverview
  assert.match(overviewSrc, /if \(currentUser\?\.role === 'leader'\)/);
  assert.match(overviewSrc, /<StitchLeaderCommandHub/);
});
