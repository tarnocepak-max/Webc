import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeKpiSummaryCanonical,
  isExcludedTicketCanonical,
  isTicketClosedCanonical,
  matchesKpiFilterCanonical
} from '../shared/woKpiEngine.ts';
import {
  ReportDataWOView,
  isReportDataWoCompletedTicket,
  isReportDataWoInstallerTicket
} from '../src/components/reports/ReportDataWOView.tsx';
import {
  ContractorAreaRecapView,
  classifyContractorRecapTicket
} from '../src/components/reports/ContractorAreaRecapView.tsx';
import { filterTicketsForTextToTableExport } from '../src/components/textToTable/TextToTableImporter.tsx';
import { DEFAULT_NAVIGATION_DOC, DEFAULT_UI_CONFIG } from '../src/constants/defaultConfig.ts';
import { DEFAULT_ROLE_PERMISSIONS, type Permission } from '../src/services/authService.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { AnimationProvider } from '../src/context/AnimationContext.tsx';
import { MoraJawsSoundProvider } from '../src/context/SoundContext.tsx';
import type { Ticket, User, UserRole } from '../src/types/index.ts';
import {
  CHAR_TODAY_WIB,
  WO_CHARACTERIZATION_TICKETS
} from './fixtures/woClassificationCharacterizationFixture.ts';

function buildMockProvidersAndRender(
  role: Extract<UserRole, 'super_admin' | 'dispatch'>,
  tickets: Ticket[],
  node: React.ReactElement
): string {
  const perms = DEFAULT_ROLE_PERMISSIONS[role] || [];
  const permSet = new Set<string>(perms);
  const user: User = {
    id: `usr_${role}_recon`,
    name: `Mock ${role}`,
    username: `mock_${role}`,
    role,
    active: true
  };
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [
      { id: 'ctr_fm', name: 'PT Fiberindo Mitra' },
      { id: 'ctr_nt', name: 'PT Nusa Telekom' }
    ],
    contractorsList: [
      { id: 'ctr_fm', name: 'PT Fiberindo Mitra' },
      { id: 'ctr_nt', name: 'PT Nusa Telekom' }
    ],
    coverageAreas: [
      { id: 'area_jaksel', name: 'Jakarta Selatan' },
      { id: 'area_bekasi', name: 'Bekasi Timur' }
    ],
    areasList: [
      { id: 'area_jaksel', name: 'Jakarta Selatan' },
      { id: 'area_bekasi', name: 'Bekasi Timur' }
    ],
    tickets,
    scopedTickets: tickets,
    todayWIB: CHAR_TODAY_WIB,
    hasPermission: (p: Permission) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, [role]: perms },
    notifications: [],
    unreadAlertsCount: 0
  };

  const mockUiConfigValue: any = {
    isMobileView: false,
    config: DEFAULT_UI_CONFIG,
    setSidebarState: () => {},
    displayMode: 'desktop',
    canSwitchDisplayMode: false,
    setDisplayMode: () => {},
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings,
    lastCloudSyncTime: '2026-12-14T01:00:00.000Z'
  };

  return renderToStaticMarkup(
    React.createElement(
      ToastProvider,
      null,
      React.createElement(
        AnimationProvider,
        null,
        React.createElement(
          MoraJawsSoundProvider,
          null,
          React.createElement(
            OfflineSyncProvider,
            null,
            React.createElement(
              UIConfigContext.Provider,
              { value: mockUiConfigValue },
              React.createElement(AppContext.Provider, { value: mockAppValue }, node)
            )
          )
        )
      )
    )
  );
}

test('4B-2a fixture audit: ReportDataWOView preset completed uses closed, excludes unapproved Failed/Cancelled (WO-CHAR-18), and fixes Resolved mismatch', () => {
  const activePool = WO_CHARACTERIZATION_TICKETS.filter(t => !isExcludedTicketCanonical(t));

  // Old table filter had 4 (12, 14, 19, 21) including REJECTED WO-CHAR-19 and unapproved WO-CHAR-12/14/21
  // New canonical closed filter matches only officially closed tickets: WO-CHAR-15, WO-CHAR-16, WO-CHAR-17 (3)
  const completedWos = activePool.filter(isReportDataWoCompletedTicket).map(t => t.woNumber);
  assert.deepEqual(completedWos, ['WO-CHAR-15', 'WO-CHAR-16', 'WO-CHAR-17']);
  assert.equal(completedWos.length, 3);

  // Proof via fixture: unapproved Failed / Cancelled (WO-CHAR-18) is NOT counted in "WO Selesai (Closed)"
  const char18 = WO_CHARACTERIZATION_TICKETS.find(t => t.woNumber === 'WO-CHAR-18')!;
  assert.equal(char18.statusWOInstaller, 'Failed / Cancelled');
  assert.equal(char18.approvalStatus, 'BUTUH APPROVAL');
  assert.equal(isReportDataWoCompletedTicket(char18), false);

  // Proof: REJECTED WO-CHAR-19 and unapproved Completed/Installed/Resolved (12, 13, 14, 21) are NOT counted
  for (const woNum of ['WO-CHAR-12', 'WO-CHAR-13', 'WO-CHAR-14', 'WO-CHAR-19', 'WO-CHAR-21', 'WO-CHAR-22']) {
    const t = WO_CHARACTERIZATION_TICKETS.find(x => x.woNumber === woNum)!;
    assert.equal(isReportDataWoCompletedTicket(t), false, `${woNum} must NOT count in WO Selesai (Closed)`);
  }

  // Proof: internal Resolved inconsistency is fixed because both table & badge call isReportDataWoCompletedTicket
  const unapprovedResolved: Ticket = {
    ...WO_CHARACTERIZATION_TICKETS[0],
    id: 't_resolved_unapproved',
    woNumber: 'WO-RESOLVED-OPEN',
    statusWOAgent: 'Resolved',
    statusWOInstaller: 'Pending Technical',
    approvalStatus: 'BUTUH APPROVAL',
    ticketResult: 'Open'
  };
  const approvedResolved: Ticket = {
    ...unapprovedResolved,
    id: 't_resolved_approved',
    woNumber: 'WO-RESOLVED-APPROVED',
    approvalStatus: 'APPROVED'
  };
  assert.equal(isReportDataWoCompletedTicket(unapprovedResolved), false);
  assert.equal(isReportDataWoCompletedTicket(approvedResolved), true);

  // Preset wo_installer ('Kinerja Teknisi'): 16 -> 18 (+WO-CHAR-04, +WO-CHAR-05)
  const installerWos = activePool.filter(isReportDataWoInstallerTicket).map(t => t.woNumber);
  assert.equal(installerWos.length, 18);
  assert.ok(installerWos.includes('WO-CHAR-04'));
  assert.ok(installerWos.includes('WO-CHAR-05'));
  assert.equal(installerWos.includes('WO-CHAR-22'), false);
});

test('4B-2a fixture audit: ContractorAreaRecapView keeps Failed/Cancelled separated per Option B and excludes CHAR-19 from Complete', () => {
  const activePool = WO_CHARACTERIZATION_TICKETS.filter(t => !isExcludedTicketCanonical(t));
  assert.equal(activePool.length, 21);

  const classified = activePool.map(t => ({
    woNumber: t.woNumber,
    ...classifyContractorRecapTicket(t)
  }));

  const assignWos = classified.filter(x => x.isAssign).map(x => x.woNumber);
  const cancelWos = classified.filter(x => x.isCancel).map(x => x.woNumber);
  const completeWos = classified.filter(x => x.isComplete).map(x => x.woNumber);
  const uncompleteWos = classified.filter(x => x.isUncomplete).map(x => x.woNumber);

  // Assign: 16 -> 18 (+WO-CHAR-04, +WO-CHAR-05)
  assert.equal(assignWos.length, 18);

  // Option B: Cancel stays separated from Complete (WO-CHAR-17 & WO-CHAR-18 both stay in Cancel)
  assert.deepEqual(cancelWos, ['WO-CHAR-17', 'WO-CHAR-18']);
  assert.equal(cancelWos.length, 2);

  // Complete: 5 -> 6 (-WO-CHAR-19 REJECTED, +WO-CHAR-15 ticketResult=Closed, +WO-CHAR-16 closedAt/APPROVED)
  assert.deepEqual(completeWos, [
    'WO-CHAR-12',
    'WO-CHAR-13',
    'WO-CHAR-14',
    'WO-CHAR-15',
    'WO-CHAR-16',
    'WO-CHAR-21'
  ]);
  assert.equal(completeWos.length, 6);

  // Uncomplete: 14 -> 13; mutually exclusive & exhaustive partition (6 + 2 + 13 === 21)
  assert.equal(uncompleteWos.length, 13);
  assert.equal(completeWos.length + cancelWos.length + uncompleteWos.length, activePool.length);

  // Today active pool (20): Assign=17, Unassign=3, Complete=5, Cancel=2, Uncomplete=13
  const todayActive = activePool.filter(t => t.appointmentDate === CHAR_TODAY_WIB);
  assert.equal(todayActive.length, 20);
  assert.equal(todayActive.filter(t => classifyContractorRecapTicket(t).isComplete).length, 5);
  assert.equal(todayActive.filter(t => classifyContractorRecapTicket(t).isCancel).length, 2);
});

test('4B-2a fixture audit: TextToTableImporter export excludes CHAR-22 (isDeleted) while preserving KI-04 installerName filters', () => {
  // ALL: 22 -> 21 (WO-CHAR-22 excluded)
  const allExport = filterTicketsForTextToTableExport(WO_CHARACTERIZATION_TICKETS, {
    exportContractor: 'ALL',
    exportStatus: 'ALL'
  });
  assert.equal(allExport.length, 21);
  assert.equal(allExport.some(t => t.woNumber === 'WO-CHAR-22'), false);

  // ASSIGNED: 17 -> 16 (WO-CHAR-22 excluded; KI-04 keeps WO-CHAR-07 & leaves WO-CHAR-04/05 out)
  const assignedExport = filterTicketsForTextToTableExport(WO_CHARACTERIZATION_TICKETS, {
    exportContractor: 'ALL',
    exportStatus: 'ASSIGNED'
  });
  assert.equal(assignedExport.length, 16);
  assert.equal(assignedExport.some(t => t.woNumber === 'WO-CHAR-22'), false);
  assert.equal(assignedExport.some(t => t.woNumber === 'WO-CHAR-07'), true);
  assert.equal(assignedExport.some(t => t.woNumber === 'WO-CHAR-04'), false);
  assert.equal(assignedExport.some(t => t.woNumber === 'WO-CHAR-05'), false);

  // UNASSIGNED: 5 (WO-CHAR-01..05)
  const unassignedExport = filterTicketsForTextToTableExport(WO_CHARACTERIZATION_TICKETS, {
    exportContractor: 'ALL',
    exportStatus: 'UNASSIGNED'
  });
  assert.deepEqual(
    unassignedExport.map(t => t.woNumber),
    ['WO-CHAR-01', 'WO-CHAR-02', 'WO-CHAR-03', 'WO-CHAR-04', 'WO-CHAR-05']
  );
});

test('4B-2a reconciliation: WO Selesai (Closed) tab badge === table rows === Dashboard KPI counts.closed for super_admin & dispatch', () => {
  const roles: Array<Extract<UserRole, 'super_admin' | 'dispatch'>> = ['super_admin', 'dispatch'];

  for (const role of roles) {
    const kpiSummary = computeKpiSummaryCanonical(WO_CHARACTERIZATION_TICKETS, {
      dateWIB: CHAR_TODAY_WIB,
      scopeRole: role
    });
    const kpiClosedCount = kpiSummary.counts.closed;
    assert.equal(kpiClosedCount, 3, `${role}: Dashboard KPI counts.closed must equal 3`);

    // Pure selector verification matches matchesKpiFilterCanonical(..., 'closed') & isTicketClosedCanonical
    const todayClosedByReportSelector = WO_CHARACTERIZATION_TICKETS.filter(
      t => t.appointmentDate === CHAR_TODAY_WIB && isReportDataWoCompletedTicket(t)
    );
    const todayClosedByKpiFilter = WO_CHARACTERIZATION_TICKETS.filter(
      t =>
        !isExcludedTicketCanonical(t) &&
        t.appointmentDate === CHAR_TODAY_WIB &&
        matchesKpiFilterCanonical(t, 'closed')
    );
    assert.equal(todayClosedByReportSelector.length, kpiClosedCount);
    assert.deepEqual(
      todayClosedByReportSelector.map(t => t.woNumber),
      todayClosedByKpiFilter.map(t => t.woNumber)
    );
    assert.ok(todayClosedByReportSelector.every(isTicketClosedCanonical));

    // Full SSR render verification of ReportDataWOView under the role's AppContext
    const html = buildMockProvidersAndRender(
      role,
      WO_CHARACTERIZATION_TICKETS,
      React.createElement(ReportDataWOView, {
        initialReportType: 'completed',
        initialExactAppointmentDate: CHAR_TODAY_WIB
      })
    );

    // Tab label explicitly names Closed (Approved) with explanatory tooltip and shows badge = 3
    const tabMatch = html.match(/<span>Closed \(Approved\)<\/span><span[^>]*>(\d+)<\/span>/);
    assert.ok(tabMatch, `${role}: tab label "Closed (Approved)" with numeric badge must render`);
    assert.ok(
      html.includes('Closed (Approved) (isTicketClosedCanonical):'),
      `${role}: Closed (Approved) tab must expose metric explanation tooltip`
    );
    const tabBadgeCount = Number(tabMatch[1]);

    // Rendered list count banner ("Hasil Laporan: N Work Order")
    const listCountMatch = html.match(/Hasil Laporan:\s*<span[^>]*>(\d+)<\/span>\s*Work Order/);
    assert.ok(listCountMatch, `${role}: "Hasil Laporan: N Work Order" counter must render`);
    const listCount = Number(listCountMatch[1]);

    // Count actual rendered table rows inside <tbody>
    const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/);
    assert.ok(tbodyMatch, `${role}: report table <tbody> must render`);
    const renderedRowsCount = (tbodyMatch[1].match(/<tr\b/g) || []).length;

    assert.equal(tabBadgeCount, kpiClosedCount, `${role}: tab badge must equal KPI closed count`);
    assert.equal(listCount, kpiClosedCount, `${role}: list summary count must equal KPI closed count`);
    assert.equal(renderedRowsCount, kpiClosedCount, `${role}: rendered <tr> count must equal KPI closed count`);

    // Verify exact WO numbers inside <tbody> (15, 16, 17 present; 18, 12, 13, 14, 19, 21, 22 absent)
    for (const expectedWo of ['WO-CHAR-15', 'WO-CHAR-16', 'WO-CHAR-17']) {
      assert.ok(tbodyMatch[1].includes(expectedWo), `${role}: ${expectedWo} must render in Closed (Approved)`);
    }
    for (const excludedWo of [
      'WO-CHAR-12',
      'WO-CHAR-13',
      'WO-CHAR-14',
      'WO-CHAR-18',
      'WO-CHAR-19',
      'WO-CHAR-21',
      'WO-CHAR-22'
    ]) {
      assert.equal(
        tbodyMatch[1].includes(excludedWo),
        false,
        `${role}: ${excludedWo} must NOT render in Closed (Approved)`
      );
    }

    // Smoke-verify ContractorAreaRecapView SSR renders cleanly for both roles with Selesai Lapangan label + tooltip
    const recapHtml = buildMockProvidersAndRender(
      role,
      WO_CHARACTERIZATION_TICKETS,
      React.createElement(ContractorAreaRecapView)
    );
    assert.ok(recapHtml.includes('Rekapitulasi'), `${role}: ContractorAreaRecapView must render`);
    assert.ok(recapHtml.includes('Selesai Lapangan'), `${role}: ContractorAreaRecapView must label Selesai Lapangan`);
    assert.ok(
      recapHtml.includes('Selesai Lapangan (isWoCompletedOrClosedCanonical, di luar Cancel):'),
      `${role}: Selesai Lapangan KPI card must expose metric explanation tooltip`
    );
    assert.ok(recapHtml.includes('GRAND TOTAL'), `${role}: ContractorAreaRecapView GRAND TOTAL must render`);
  }
});
