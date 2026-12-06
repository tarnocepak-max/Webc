import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Ticket } from '../src/types';
import { classifyInstallerWoTab, type WoHeaderTab } from '../src/services/woLifecycleService';
import { WorkOrderHeader } from '../src/components/portals/WorkOrderHeader';
import { shouldShowSyncLoadingToast } from '../src/utils/syncToastPolicy';

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'wo_test_1',
    woNumber: 'WO-1001',
    customerId: 'CUST-1001',
    customerName: 'Budi Santoso',
    customerPhone: '08123456789',
    address: 'Jl. Merdeka No. 1',
    area: 'BANDUNG',
    contactorName: 'PT MORA',
    clusterName: 'CLUSTER A',
    fat: 'FAT-01',
    fdt: 'FDT-01',
    date: '2026-12-02',
    appointmentDate: '2026-12-02',
    slotTime: '09:00-11:00',
    ticketCategory: 'New Installation',
    statusWOAgent: 'Open',
    statusWOInstaller: 'Assigned',
    statusWhatsApp: 'confirmed',
    approvalStatus: 'NONE',
    isArchived: false,
    createdAt: '2026-12-02T01:00:00Z',
    updatedAt: '2026-12-02T01:00:00Z',
    ...overrides
  } as Ticket;
}

function collectElements(node: unknown, predicate: (el: React.ReactElement<any>) => boolean): React.ReactElement<any>[] {
  const results: React.ReactElement<any>[] = [];
  const visit = (n: unknown) => {
    if (!n) return;
    if (Array.isArray(n)) {
      n.forEach(visit);
      return;
    }
    if (React.isValidElement(n)) {
      const el = n as React.ReactElement<any>;
      if (predicate(el)) {
        results.push(el);
      }
      if (el.props && 'children' in el.props) {
        visit(el.props.children);
      }
    }
  };
  visit(node);
  return results;
}

test('classifyInstallerWoTab categorizes requested, progress, and approved tickets with all === sum of tabs', () => {
  const tickets: Ticket[] = [
    makeTicket({ id: 't_req', approvalStatus: 'NONE', statusWOInstaller: 'Assigned', statusWOAgent: 'Open' }),
    makeTicket({
      id: 't_checkin',
      approvalStatus: 'NONE',
      statusWOInstaller: 'On Site',
      checkInAt: '2026-12-02T08:00:00Z'
    }),
    makeTicket({
      id: 't_wait_approval',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      statusWOInstaller: 'Completed'
    }),
    makeTicket({
      id: 't_revision',
      approvalStatus: 'REVISI',
      reportStatusLabel: 'COMPLETE',
      statusWOInstaller: 'Pending Technical'
    }),
    makeTicket({
      id: 't_approved_done',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Done',
      statusWOAgent: 'Done',
      statusWOInstaller: 'Completed',
      ticketResult: 'Closed'
    }),
    makeTicket({
      id: 't_approved_pending',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Pending',
      statusWOAgent: 'Pending',
      statusWOInstaller: 'Pending Technical',
      ticketResult: 'Closed'
    }),
    makeTicket({
      id: 't_approved_reschedule',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Reschedule',
      statusWOAgent: 'Reschedule',
      statusWOInstaller: 'Pending Technical',
      ticketResult: 'Closed'
    }),
    makeTicket({
      id: 't_approved_cancel',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Cancel',
      statusWOAgent: 'Cancel',
      statusWOInstaller: 'Failed / Cancelled',
      ticketResult: 'Closed'
    })
  ];

  const classified = tickets.map(t => ({ id: t.id, tab: classifyInstallerWoTab(t) }));
  assert.deepEqual(classified, [
    { id: 't_req', tab: 'requested' },
    { id: 't_checkin', tab: 'progress' },
    { id: 't_wait_approval', tab: 'progress' },
    { id: 't_revision', tab: 'progress' },
    { id: 't_approved_done', tab: 'approved' },
    { id: 't_approved_pending', tab: 'approved' },
    { id: 't_approved_reschedule', tab: 'approved' },
    { id: 't_approved_cancel', tab: 'approved' }
  ]);

  const counts = {
    all: tickets.length,
    requested: classified.filter(c => c.tab === 'requested').length,
    progress: classified.filter(c => c.tab === 'progress').length,
    approved: classified.filter(c => c.tab === 'approved').length
  };
  assert.equal(counts.all, counts.requested + counts.progress + counts.approved);
});

test('WorkOrderHeader renders 4 tabs with accurate spelling, role slot, conditional reconnect, and invokes onTabChange on click', () => {
  const html = renderToStaticMarkup(
    React.createElement(WorkOrderHeader, {
      areaLabel: 'BANDUNG',
      contractorLabel: 'PT MORA JAWS',
      syncState: 'syncing',
      syncTitle: 'Sinkronisasi berjalan',
      onReconnect: () => {},
      installerName: 'Andi Saputra',
      activeTab: 'requested',
      onTabChange: () => {},
      counts: { all: 8, requested: 1, progress: 3, approved: 4 }
    })
  );

  assert.equal(html.includes('BANDUNG · PT MORA JAWS'), true);
  assert.equal(html.includes('Work Order Lapangan'), true);
  assert.equal(html.includes('Andi Saputra'), true);
  assert.equal(html.includes('Semua'), true);
  assert.equal(html.includes('Requested'), true);
  assert.equal(html.includes('Progress'), true);
  assert.equal(html.includes('Proggress'), false);
  assert.equal(html.includes('Approved'), true);
  assert.equal(html.includes('aria-label="Hubungkan ulang koneksi realtime"'), true);

  // Connected state hides Reconnect button; non-installer picker replaces chip
  const connectedWithPickerHtml = renderToStaticMarkup(
    React.createElement(WorkOrderHeader, {
      areaLabel: 'JAKARTA',
      contractorLabel: 'PT PARTNER',
      syncState: 'connected',
      onReconnect: () => {},
      installerName: 'Andi Saputra',
      installerPicker: React.createElement('select', { 'aria-label': 'Pilih Teknisi' }),
      activeTab: 'all',
      onTabChange: () => {},
      counts: { all: 2, requested: 1, progress: 1, approved: 0 }
    })
  );
  assert.equal(connectedWithPickerHtml.includes('Hubungkan ulang koneksi realtime'), false);
  assert.equal(connectedWithPickerHtml.includes('Pilih Teknisi'), true);
  assert.equal(connectedWithPickerHtml.includes('Andi Saputra'), false);

  // Real interaction check: trigger click handlers on rendered tab buttons
  const selectedTabs: WoHeaderTab[] = [];
  const tree = WorkOrderHeader({
    areaLabel: 'BANDUNG',
    contractorLabel: 'PT MORA',
    syncState: 'connected',
    installerName: 'Andi',
    activeTab: 'all',
    onTabChange: tab => selectedTabs.push(tab),
    counts: { all: 8, requested: 1, progress: 3, approved: 4 }
  });
  const tabButtons = collectElements(tree, el => el.type === 'button' && el.props?.role === 'tab');
  assert.equal(tabButtons.length, 4);
  tabButtons.forEach(btn => btn.props.onClick());
  assert.deepEqual(selectedTabs, ['all', 'requested', 'progress', 'approved']);
});

test('shouldShowSyncLoadingToast follows 4-case truth table and suppresses 10s background polling toasts', () => {
  // 4-case truth table + unauthenticated guard
  assert.equal(
    shouldShowSyncLoadingToast({ initialSyncDone: false, userInitiated: false, hasActiveSession: true }),
    true
  );
  assert.equal(
    shouldShowSyncLoadingToast({ initialSyncDone: false, userInitiated: true, hasActiveSession: true }),
    true
  );
  assert.equal(
    shouldShowSyncLoadingToast({ initialSyncDone: true, userInitiated: false, hasActiveSession: true }),
    false
  );
  assert.equal(
    shouldShowSyncLoadingToast({ initialSyncDone: true, userInitiated: true, hasActiveSession: true }),
    true
  );
  assert.equal(
    shouldShowSyncLoadingToast({ initialSyncDone: false, userInitiated: false, hasActiveSession: false }),
    false
  );

  // Lifecycle simulation matching AppContext.tsx:
  // 1) Initial boot sync with 0 tickets -> 1 loading toast operation started, then initialSyncDone=true
  // 2) 3 background 10s polling rounds (including tickets.length === 0 fallback) -> 0 new loading toast operations
  // 3) User triggers manual refresh -> 1 new loading toast operation started
  let initialSyncDone = false;
  let toastOpsStarted = 0;

  const simulateSyncRound = (opts: { userInitiated: boolean; ticketsCount: number }) => {
    if (shouldShowSyncLoadingToast({ initialSyncDone, userInitiated: opts.userInitiated, hasActiveSession: true })) {
      toastOpsStarted += 1;
    }
    initialSyncDone = true;
  };

  // Round 0: Initial sync right after login
  simulateSyncRound({ userInitiated: false, ticketsCount: 0 });
  assert.equal(toastOpsStarted, 1);

  // Rounds 1..3: Automated 10s background polling (even with 0 tickets)
  for (let i = 0; i < 3; i++) {
    simulateSyncRound({ userInitiated: false, ticketsCount: 0 });
  }
  assert.equal(toastOpsStarted, 1, 'Background polling rounds must never show sync loading toast');

  // Round 4: Explicit user refresh
  simulateSyncRound({ userInitiated: true, ticketsCount: 0 });
  assert.equal(toastOpsStarted, 2, 'Explicit user refresh must show sync loading toast');
});
