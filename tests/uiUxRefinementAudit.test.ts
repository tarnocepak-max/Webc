import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DashboardCommandHub } from '../src/components/dashboard/DashboardCommandHub';
import { WoDistributionMixCard } from '../src/components/dashboard/WoDistributionMixCard';
import { WorkOrderHeader } from '../src/components/portals/WorkOrderHeader';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('Superadmin DashboardCommandHub Overdue WO button prevents mid-word wrapping and protects badge 2.763', () => {
  const html = renderToStaticMarkup(
    React.createElement(DashboardCommandHub, {
      role: 'super_admin',
      headline: 'Center Command Hub',
      metadataItems: ['Selasa, 9 Des 2026', 'All Vendor • All Area'],
      primaryAction: {
        id: 'import-wo',
        label: 'Import Data WO Hari Ini',
        icon: React.createElement('span', null, '+'),
        onClick: () => {},
        badgeCount: 12
      },
      quickActions: [
        {
          id: 'maps',
          label: 'Monitoring Maps',
          icon: React.createElement('span', null, 'M'),
          onClick: () => {}
        },
        {
          id: 'sync',
          label: 'Sync Health',
          icon: React.createElement('span', null, 'S'),
          onClick: () => {}
        },
        {
          id: 'overdue',
          label: 'Overdue WO',
          icon: React.createElement('span', null, 'O'),
          onClick: () => {},
          badgeCount: 2763,
          badgeTone: 'danger'
        },
        {
          id: 'ticket-master',
          label: 'Ticket Master',
          icon: React.createElement('span', null, 'T'),
          onClick: () => {}
        }
      ],
      summaryMetrics: [
        { id: 'total', label: 'Total WO', value: 420, helperText: 'Semua area aktif' },
        { id: 'done', label: 'Approved Done', value: 210, helperText: '50% selesai' },
        { id: 'qc', label: 'Butuh Approval', value: 38, helperText: 'Antrean QC aktif' }
      ],
      tabs: [
        { id: 'overview', label: 'Operations Overview', count: 420 },
        { id: 'verification', label: 'Antrean Verifikasi QC', count: 38 }
      ],
      activeTabId: 'overview',
      onTabChange: () => {}
    })
  );

  // Overdue WO button & badge rendered cleanly without break-words splitting words
  assert.ok(html.includes('data-testid="command-hub-action-overdue"'));
  assert.ok(html.includes('Overdue WO'));
  assert.ok(html.includes('data-target-value="2763"'));
  assert.ok(html.includes('break-normal [overflow-wrap:normal]'));
  assert.ok(html.includes('whitespace-nowrap shrink-0'));
  assert.ok(html.includes('grid-cols-2 xl:grid-cols-4'));
  assert.ok(html.includes('bg-[#BA1A1A] text-white'));
  assert.ok(html.includes('truncate break-normal [overflow-wrap:normal]'));
  assert.ok(html.includes('grid-cols-1 min-[380px]:grid-cols-3'));
  assert.equal(html.includes('min-w-0 flex-1 text-[12px] sm:text-[12.5px] font-bold leading-snug break-words'), false);

  // Tabs & Superadmin title preserved
  assert.ok(html.includes('Operations Overview'));
  assert.ok(html.includes('Antrean Verifikasi QC'));
  assert.ok(html.includes('Super Admin'));
});

test('WoDistributionMixCard supports narrow 320px responsive layout without truncated category labels', () => {
  const html = renderToStaticMarkup(
    React.createElement(WoDistributionMixCard, {
      counts: {
        totalToday: 120,
        unassigned: 5,
        assigned: 115,
        notCheckedIn: 12,
        checkedInProgress: 24,
        reportPending: 4,
        reportComplete: 50,
        reportReschedule: 3,
        reportCancel: 2,
        butuhApproval: 19,
        approved: 60,
        approvedDone: 55,
        approvedPending: 3,
        approvedReschedule: 1,
        approvedCancel: 1,
        approvalRatePct: 50,
        completionRatePct: 45.8,
        revisionRejected: 4,
        revisionUnassigned: 9,
        kendalaRevisi: 8,
        closed: 60,
        unmappedDistribution: 0
      },
      isLoading: false,
      onDrillDown: () => {}
    })
  );

  assert.ok(html.includes('grid-cols-1 min-[380px]:grid-cols-2'));
  assert.ok(html.includes('min-h-[40px]'));
  assert.ok(html.includes('Revisi / Unassigned'));
  assert.ok(html.includes('Checked-In'));
  assert.ok(html.includes('Approved Done'));
  assert.ok(html.includes('Butuh Approval'));
});

test('WorkOrderHeader prevents 320px tab squeezing and uses min-h-[40px] touch targets', () => {
  const html = renderToStaticMarkup(
    React.createElement(WorkOrderHeader, {
      areaLabel: 'Jakarta Selatan',
      contractorLabel: 'PT Mora Telematika',
      syncState: 'connected',
      installerName: 'Ahmad Hidayatulloh Lapangan',
      activeTab: 'requested',
      onTabChange: () => {},
      counts: { all: 24, requested: 6, progress: 8, approved: 10 }
    })
  );

  assert.ok(html.includes('grid-cols-2 min-[380px]:grid-cols-4'));
  assert.ok(html.includes('min-h-[40px]'));
  assert.ok(html.includes('Requested'));
  assert.ok(html.includes('Approved'));
  assert.ok(html.includes('max-w-full sm:max-w-[55%]'));
});

test('Global layout, modal, nav, and role UI components enforce responsive/anti-clipping contracts', () => {
  const indexCss = readWorkspaceFile('src/index.css');
  assert.match(indexCss, /overflow-x:\s*clip/);

  const modalSrc = readWorkspaceFile('src/components/common/ResponsiveModal.tsx');
  assert.equal(/<h2[^>]*\btruncate\b/.test(modalSrc), false, 'ResponsiveModal h2 title must not use truncate');
  assert.ok(modalSrc.includes('leading-snug break-normal [overflow-wrap:anywhere]'));

  const bottomNavSrc = readWorkspaceFile('src/components/layout/DynamicCurvedBottomNav.tsx');
  assert.ok(bottomNavSrc.includes('min-[375px]:text-[9.5px]'));
  assert.ok(bottomNavSrc.includes('h-[15px] px-1'));

  const drawerSrc = readWorkspaceFile('src/components/layout/sidebar/MobileNavigationDrawer.tsx');
  assert.ok(drawerSrc.includes('w-[86vw] max-w-[320px]'));

  const headerSrc = readWorkspaceFile('src/components/layout/Header.tsx');
  assert.ok(headerSrc.includes('hidden min-[380px]:flex'));
  assert.ok(headerSrc.includes('hidden min-[360px]:inline-flex'));

  const kpiSrc = readWorkspaceFile('src/components/dashboard/DashboardKpiSummaryCards.tsx');
  assert.ok(kpiSrc.includes('max-w-full min-w-0'));

  const dispatchSrc = readWorkspaceFile('src/components/dashboard/StitchDispatchWorkspace.tsx');
  assert.ok(dispatchSrc.includes('xl:grid-cols-7'));
  assert.ok(dispatchSrc.includes('shrink-0 whitespace-nowrap'));
  assert.equal(dispatchSrc.includes('max-w-[190px] truncate'), false);

  const verifySrc = readWorkspaceFile('src/components/dashboard/DispatchVerificationDesk.tsx');
  assert.ok(verifySrc.includes('grid-cols-1 min-[380px]:grid-cols-3'));

  const overdueSrc = readWorkspaceFile('src/components/tickets/OverdueWorkOrdersView.tsx');
  assert.ok(overdueSrc.includes('xl:grid-cols-5'));
  assert.ok(overdueSrc.includes('Critical Overdue (>7 Days)'));
  assert.equal(/card\.label[\s\S]{0,80}truncate/.test(overdueSrc), false);

  const detailModalSrc = readWorkspaceFile('src/components/tickets/TicketDetailModal.tsx');
  assert.equal(/label\}.*truncate/.test(detailModalSrc), false);

  const reviewModalSrc = readWorkspaceFile('src/components/tickets/DispatchApprovalReviewModal.tsx');
  assert.ok(reviewModalSrc.includes('leading-snug break-normal [overflow-wrap:anywhere]'));

  const leaderAssignSrc = readWorkspaceFile('src/components/portals/LeaderAssignMatrixPanel.tsx');
  assert.ok(leaderAssignSrc.includes('grid-cols-1 min-[420px]:grid-cols-[1fr_auto_1fr]'));

  const leaderHubSrc = readWorkspaceFile('src/components/portals/StitchLeaderCommandHub.tsx');
  assert.ok(leaderHubSrc.includes('xl:grid-cols-4'));

  const leaderTechSrc = readWorkspaceFile('src/components/portals/LeaderTechnicianManagementView.tsx');
  assert.ok(leaderTechSrc.includes('min-[360px]:grid-cols-3'));
  assert.ok(leaderTechSrc.includes('min-[380px]:grid-cols-4'));

  const leaderProgSrc = readWorkspaceFile('src/components/portals/LeaderProgressDashboardView.tsx');
  assert.ok(leaderProgSrc.includes('Broadcast Panduan Lapangan'));

  const installerDashSrc = readWorkspaceFile('src/components/portals/InstallerDashboardView.tsx');
  assert.ok(installerDashSrc.includes('min-[400px]:grid-cols-4'));
  assert.ok(installerDashSrc.includes('min-[360px]:grid-cols-2'));

  const installerFullSrc = readWorkspaceFile('src/components/portals/InstallerTicketFullview.tsx');
  assert.equal(/COMPLETED \(REVISI\)/.test(installerFullSrc) && installerFullSrc.includes('<span className="truncate">\n                      {canonicalApproval'), false);
  assert.ok(installerFullSrc.includes('text-[11px] min-[380px]:text-xs sm:text-sm'));

  const mapsSrc = readWorkspaceFile('src/components/maps/MonitoringMapsView.tsx');
  assert.ok(mapsSrc.includes('w-full sm:w-auto max-w-full min-w-0'));

  const leaveRosterSrc = readWorkspaceFile('src/components/leave/LeaveRosterTab.tsx');
  const leaveApprovalSrc = readWorkspaceFile('src/components/leave/LeaveApprovalPanel.tsx');
  const leaveCalendarSrc = readWorkspaceFile('src/components/leave/ScheduleCalendarPanel.tsx');
  const leaveSettingsModalSrc = readWorkspaceFile('src/components/leave/StaffLeaveSettingsModal.tsx');
  const leaveAutoPreviewSrc = readWorkspaceFile('src/components/leave/AutoSchedulePreviewModal.tsx');
  assert.ok(leaveRosterSrc.includes('max-h-[92dvh]'), 'LeaveRosterTab modal must cap height to 92dvh');
  assert.ok(leaveApprovalSrc.includes('max-h-[92dvh]'), 'LeaveApprovalPanel modal must cap height to 92dvh');
  assert.ok(
    leaveSettingsModalSrc.includes('max-h-[92dvh]') || leaveSettingsModalSrc.includes('max-h-[92vh]'),
    'StaffLeaveSettingsModal must cap viewport height'
  );
  assert.ok(
    leaveAutoPreviewSrc.includes('max-h-[92dvh]') || leaveAutoPreviewSrc.includes('max-h-[92vh]'),
    'AutoSchedulePreviewModal must cap viewport height'
  );
  assert.ok(
    leaveRosterSrc.includes('min-h-[40px] min-w-[40px]') || leaveRosterSrc.includes('min-w-[40px] min-h-[40px]'),
    'LeaveRosterTab icon buttons must preserve 40px touch targets'
  );
  assert.ok(
    leaveCalendarSrc.includes('min-h-[40px] min-w-[40px]') || leaveCalendarSrc.includes('min-w-[40px] min-h-[40px]'),
    'ScheduleCalendarPanel nav buttons must preserve 40px touch targets'
  );

  const dbSrc = readWorkspaceFile('src/components/database/DatabaseManagementView.tsx');
  assert.ok(dbSrc.includes('xl:grid-cols-7'));

  const roleSrc = readWorkspaceFile('src/components/users/ManagementRoleView.tsx');
  assert.ok(roleSrc.includes('grid-cols-1 min-[380px]:grid-cols-3'));

  const ticketsTableSrc = readWorkspaceFile('src/components/tickets/TicketsTable.tsx');
  assert.ok(ticketsTableSrc.includes('overflow-x-clip'));
  assert.ok(ticketsTableSrc.includes('w-full sm:w-auto max-w-full min-w-0'));
});
