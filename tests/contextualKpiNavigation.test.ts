import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MENU_KPI_NAVIGATION_MODES,
  isTargetElementVisibleInViewport,
  mapKpiDrilldownToVerificationQueueFilter,
  resolveCrossMenuKpiTarget,
  shouldShowFloatingScrollToTable
} from '../src/utils/kpiNavigationHelpers.ts';
import {
  mapKpiDrilldownToLifecycleCategory,
  matchesKpiFilter
} from '../src/services/woLifecycleService.ts';
import { DEFAULT_ROLE_PERMISSIONS, type Permission } from '../src/services/authService.ts';
import { FloatingScrollToTableButton } from '../src/components/common/FloatingScrollToTableButton.tsx';
import type { Ticket } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('MODE B routing maps each role KPI to the exact relevant target menu without dead or unauthorized routes', () => {
  const dispatchHasPerm = (p: Permission) => DEFAULT_ROLE_PERMISSIONS.dispatch.includes(p);
  const superHasPerm = () => true;
  const denyAll = () => false;

  // Super Admin -> always TicketsTable
  assert.equal(resolveCrossMenuKpiTarget({ role: 'super_admin', filterKey: 'total_today', hasPermission: superHasPerm }), 'tickets');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'super_admin', filterKey: 'butuh_approval', hasPermission: superHasPerm }), 'tickets');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'super_admin', filterKey: 'revision_rejected', hasPermission: superHasPerm }), 'tickets');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'super_admin', filterKey: 'unassigned', hasPermission: superHasPerm }), 'tickets');

  // Dispatch -> approval/revision route to verification_desk when permitted; operational KPIs route to tickets
  assert.equal(resolveCrossMenuKpiTarget({ role: 'dispatch', filterKey: 'butuh_approval', hasPermission: dispatchHasPerm }), 'verification_desk');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'dispatch', filterKey: 'revision_rejected', hasPermission: dispatchHasPerm }), 'verification_desk');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'dispatch', filterKey: 'butuh_approval', hasPermission: denyAll }), 'tickets');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'dispatch', filterKey: 'checked_in_progress', hasPermission: dispatchHasPerm }), 'tickets');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'dispatch', filterKey: 'report_complete', hasPermission: dispatchHasPerm }), 'tickets');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'dispatch', filterKey: 'closed', hasPermission: dispatchHasPerm }), 'tickets');

  // Leader -> unassigned goes to wo_assignment; all others go to progress_dashboard
  assert.equal(resolveCrossMenuKpiTarget({ role: 'leader', filterKey: 'unassigned' }), 'wo_assignment');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'leader', filterKey: 'report_complete' }), 'progress_dashboard');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'leader', filterKey: 'butuh_approval' }), 'progress_dashboard');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'leader', filterKey: 'closed' }), 'progress_dashboard');

  // Installer -> always installer_tasks
  assert.equal(resolveCrossMenuKpiTarget({ role: 'installer', filterKey: 'field_requested' }), 'installer_tasks');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'installer', filterKey: 'field_checkin' }), 'installer_tasks');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'installer', filterKey: 'field_complete' }), 'installer_tasks');
  assert.equal(resolveCrossMenuKpiTarget({ role: 'installer', filterKey: 'kendala_revisi' }), 'installer_tasks');
});

test('MODE A floating button visibility strictly hides when disabled, loading, target visible, or overlay open', () => {
  assert.equal(
    shouldShowFloatingScrollToTable({ enabled: false, isTargetVisible: false, isLoading: false, isOverlayHidden: false }),
    false
  );
  assert.equal(
    shouldShowFloatingScrollToTable({ enabled: true, isTargetVisible: false, isLoading: false, isOverlayHidden: false }),
    true
  );
  assert.equal(
    shouldShowFloatingScrollToTable({ enabled: true, isTargetVisible: true, isLoading: false, isOverlayHidden: false }),
    false
  );
  assert.equal(
    shouldShowFloatingScrollToTable({ enabled: true, isTargetVisible: false, isLoading: true, isOverlayHidden: false }),
    false
  );
  assert.equal(
    shouldShowFloatingScrollToTable({ enabled: true, isTargetVisible: false, isLoading: false, isOverlayHidden: true }),
    false
  );

  // Viewport fallback visibility checks
  assert.equal(isTargetElementVisibleInViewport({ top: 900, bottom: 1400, height: 500 }, 800), false);
  assert.equal(isTargetElementVisibleInViewport({ top: 420, bottom: 920, height: 500 }, 800), true);
  assert.equal(isTargetElementVisibleInViewport({ top: -100, bottom: 300, height: 400 }, 800), true);
  assert.equal(isTargetElementVisibleInViewport({ top: -600, bottom: -100, height: 500 }, 800), false);

  // SSR render when disabled must return empty markup (not permanently mounted)
  const targetRef = { current: null };
  const disabledHtml = renderToStaticMarkup(
    React.createElement(FloatingScrollToTableButton, {
      enabled: false,
      targetRef,
      testId: 'test-float-btn'
    })
  );
  assert.equal(disabledHtml, '');

  // SSR render when enabled uses accessible circular button with reduced-motion and safe-area support
  const enabledHtml = renderToStaticMarkup(
    React.createElement(FloatingScrollToTableButton, {
      enabled: true,
      targetRef,
      ariaLabel: 'Scroll ke tabel',
      testId: 'test-float-btn'
    })
  );
  assert.ok(enabledHtml.includes('data-testid="test-float-btn"'));
  assert.ok(enabledHtml.includes('rounded-full'));
  assert.ok(enabledHtml.includes('env(safe-area-inset-bottom'));
  assert.ok(enabledHtml.includes('motion-reduce:transition-none'));
  assert.ok(enabledHtml.includes('aria-label="Scroll ke tabel"'));
});

test('KPI filter accuracy preserves report_complete vs wo_selesai distinction and verification desk queue mapping', () => {
  assert.equal(mapKpiDrilldownToLifecycleCategory('report_complete'), 'report_complete');
  assert.notEqual(mapKpiDrilldownToLifecycleCategory('report_complete'), 'wo_selesai');
  assert.equal(mapKpiDrilldownToLifecycleCategory('approved_done'), 'wo_selesai');
  assert.equal(mapKpiDrilldownToLifecycleCategory('closed'), null);
  assert.equal(mapKpiDrilldownToLifecycleCategory('butuh_approval'), 'butuh_approval');

  assert.equal(mapKpiDrilldownToVerificationQueueFilter('butuh_approval'), 'all');
  assert.equal(mapKpiDrilldownToVerificationQueueFilter('revision_rejected'), 'revision');
  assert.equal(mapKpiDrilldownToVerificationQueueFilter('checked_in_progress'), null);
  assert.equal(mapKpiDrilldownToVerificationQueueFilter('report_complete'), null);

  const reportCompleteWaiting: Ticket = {
    id: 'rc-1',
    woNumber: 'WO-RC-1',
    idCustomer: '1234567',
    customerName: 'Test RC',
    appointmentDate: '2026-12-18',
    date: '2026-12-18',
    statusWOAgent: 'OPEN',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'COMPLETE',
    approvalStatus: 'BUTUH APPROVAL',
    dispatchApprovalStatus: 'NONE',
    createdAt: '2026-12-18T01:00:00Z',
    updatedAt: '2026-12-18T02:00:00Z'
  } as unknown as Ticket;

  assert.equal(matchesKpiFilter(reportCompleteWaiting, 'report_complete'), true);
  assert.equal(matchesKpiFilter(reportCompleteWaiting, 'closed'), false);
  assert.equal(matchesKpiFilter(reportCompleteWaiting, 'butuh_approval'), true);
});

test('Strict architectural boundary: FloatingScrollToTableButton only appears on MODE A views, never on MODE B dashboards or App shell', () => {
  assert.equal(MENU_KPI_NAVIGATION_MODES.dashboard, 'cross_menu');
  assert.equal(MENU_KPI_NAVIGATION_MODES.installer_dashboard, 'cross_menu');
  assert.equal(MENU_KPI_NAVIGATION_MODES.progress_dashboard, 'same_page');
  assert.equal(MENU_KPI_NAVIGATION_MODES.wo_assignment, 'same_page');
  assert.equal(MENU_KPI_NAVIGATION_MODES.overdue_wo, 'same_page');
  assert.equal(MENU_KPI_NAVIGATION_MODES.verification_desk, 'same_page');
  assert.equal(MENU_KPI_NAVIGATION_MODES.contractor_recap, 'aggregate_readonly');
  assert.equal(MENU_KPI_NAVIGATION_MODES.sla_monitoring, 'aggregate_readonly');

  // MODE A menus MUST mount FloatingScrollToTableButton
  for (const modeAFile of [
    'src/components/portals/LeaderProgressDashboardView.tsx',
    'src/components/portals/LeaderPortal.tsx',
    'src/components/tickets/OverdueWorkOrdersView.tsx',
    'src/components/dashboard/DispatchVerificationDesk.tsx'
  ]) {
    assert.ok(readSrc(modeAFile).includes('FloatingScrollToTableButton'), `${modeAFile} must use FloatingScrollToTableButton`);
  }

  // MODE B menus & global App shell MUST NEVER mount FloatingScrollToTableButton
  for (const modeBFile of [
    'src/App.tsx',
    'src/components/dashboard/DashboardOverview.tsx',
    'src/components/portals/StitchLeaderCommandHub.tsx',
    'src/components/portals/InstallerDashboardView.tsx',
    'src/components/dashboard/OpsCommandHero.tsx',
    'src/components/dashboard/StitchDispatchWorkspace.tsx',
    'src/components/dashboard/StitchOpsCommandCenter.tsx',
    'src/components/reports/ContractorAreaRecapView.tsx',
    'src/components/sla/SlaTelemetryDashboardView.tsx'
  ]) {
    assert.equal(
      readSrc(modeBFile).includes('FloatingScrollToTableButton'),
      false,
      `${modeBFile} must NOT mount FloatingScrollToTableButton`
    );
  }

  // Floating button must NOT persist transient state in localStorage
  const floatSrc = readSrc('src/components/common/FloatingScrollToTableButton.tsx');
  assert.equal(floatSrc.includes('localStorage'), false);
  assert.equal(floatSrc.includes('sessionStorage'), false);
});
