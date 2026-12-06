import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import type { Ticket } from '../src/types/index.ts';
import {
  buildTimelineEntriesFromTicket,
  createInitialTimelineExpansionState,
  formatHistoryTimestampShortWib,
  reconcileTimelineExpandedState,
  toggleTimelineCardState
} from '../src/utils/historyReportTimelineHelpers.ts';

function makeBaseTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'wo-100',
    woNumber: 'WO-2026-0100',
    idCustomer: '1234567',
    date: '2026-11-29',
    customerName: 'Siti Rahma',
    customerPhone: '08123456789',
    area: 'Jakarta Selatan',
    slotTime: '13:00 - 16:00',
    ticketCategory: 'PSB',
    contactorName: 'PT Mora Mitra',
    installerName: 'Rayshansyah',
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'Pending Technical',
    statusWhatsApp: 'confirmed',
    approvalStatus: 'BUTUH APPROVAL',
    isArchived: false,
    createdAt: '2026-11-29T06:00:00.000Z',
    updatedAt: '2026-11-29T08:20:00.000Z',
    progressReports: [
      {
        id: 'rep-v2',
        ticketId: 'wo-100',
        timestamp: '2026-11-29T08:20:00.000Z', // 15:20 WIB
        submittedBy: 'Rayshansyah',
        installerName: 'Rayshansyah',
        reportStatus: 'PENDING',
        reasonReport: 'Pelanggan Tidak di Lokasi',
        remarksReport: 'Sudah ditelepon 3x belum diangkat, menunggu konfirmasi ulang.',
        approvalStatus: 'BUTUH APPROVAL',
        versionNumber: 2
      },
      {
        id: 'rep-v1',
        ticketId: 'wo-100',
        timestamp: '2026-11-29T04:10:00.000Z', // 11:10 WIB
        submittedBy: 'Rayshansyah',
        installerName: 'Rayshansyah',
        reportStatus: 'RESCHEDULE',
        reasonReport: 'Akses Gedung Tutup',
        remarksReport: 'Satpam minta datang sore hari.',
        approvalStatus: 'REVISI',
        rejectedBy: 'Dina Dispatch',
        rejectedAt: '2026-11-29T05:00:00.000Z',
        rejectionReason: 'Mohon lampirkan foto gerbang terkunci.',
        versionNumber: 1
      }
    ],
    ...overrides
  };
}

test('formatHistoryTimestampShortWib formats UTC timestamps into Asia/Jakarta WIB compact labels', () => {
  assert.equal(formatHistoryTimestampShortWib('2026-11-29T08:20:00.000Z'), '29 Nov, 15.20 WIB');
  assert.equal(formatHistoryTimestampShortWib(''), '-');
  assert.equal(formatHistoryTimestampShortWib('invalid-date'), '-');
});

test('buildTimelineEntriesFromTicket maps versions newest-first with full operational fields and isolated Remarks Dispatch', () => {
  const ticket = makeBaseTicket({
    // Stale parent ticket rejectionReason must NOT leak into v2 (WAITING APPROVAL)
    rejectionReason: 'Mohon lampirkan foto gerbang terkunci.'
  });
  const entries = buildTimelineEntriesFromTicket(ticket);

  assert.equal(entries.length, 2);
  assert.equal(entries[0].versionNumber, 2);
  assert.equal(entries[0].isLatest, true);
  assert.equal(entries[0].stableKey, 'rep-v2');
  assert.equal(entries[0].timestampShortWib, '29 Nov, 15.20 WIB');
  assert.equal(entries[0].installerDisplay, 'Rayshansyah (Installer)');
  assert.equal(entries[0].reportStatus, 'PENDING');
  assert.equal(entries[0].reasonReport, 'Pelanggan Tidak di Lokasi');
  assert.equal(entries[0].hasRemarks, true);
  assert.equal(entries[0].hasPicDispatch, false);
  assert.equal(entries[0].approvalStatus, 'WAITING APPROVAL');
  assert.equal(entries[0].hasRemarksDispatch, false);
  assert.equal(entries[0].remarksDispatch, '-');
  assert.equal(entries[0].remarksDispatchType, 'none');

  assert.equal(entries[1].versionNumber, 1);
  assert.equal(entries[1].isLatest, false);
  assert.equal(entries[1].stableKey, 'rep-v1');
  assert.equal(entries[1].picDispatch, 'Dina Dispatch');
  assert.equal(entries[1].hasPicDispatch, true);
  assert.equal(entries[1].approvalStatus, 'REVISION / REJECTED');
  assert.equal(entries[1].revisionReason, 'Mohon lampirkan foto gerbang terkunci.');
  assert.equal(entries[1].hasRemarksDispatch, true);
  assert.equal(entries[1].remarksDispatch, 'Mohon lampirkan foto gerbang terkunci.');
  assert.equal(entries[1].remarksDispatchType, 'revision');
});

test('buildTimelineEntriesFromTicket isolates Remarks Dispatch per version when v2 is approved with new remark', () => {
  const ticket = makeBaseTicket({
    approvalStatus: 'APPROVED',
    approvedBy: 'Rani Dispatch',
    approvalNotes: 'Report telah diverifikasi, pekerjaan sesuai laporan teknisi.',
    statusWOAgent: 'Done',
    progressReports: [
      {
        id: 'rep-v2',
        ticketId: 'wo-100',
        timestamp: '2026-11-29T08:20:00.000Z',
        submittedBy: 'Rayshansyah',
        installerName: 'Rayshansyah',
        reportStatus: 'COMPLETE',
        reasonReport: 'Instalasi Sukses',
        remarksReport: 'ONT aktif dan redaman -18 dBm.',
        approvalStatus: 'APPROVED',
        approvedBy: 'Rani Dispatch',
        approvedAt: '2026-11-29T08:40:00.000Z',
        approvalNotes: 'Report telah diverifikasi, pekerjaan sesuai laporan teknisi.',
        versionNumber: 2
      },
      {
        id: 'rep-v1',
        ticketId: 'wo-100',
        timestamp: '2026-11-29T04:10:00.000Z',
        submittedBy: 'Rayshansyah',
        installerName: 'Rayshansyah',
        reportStatus: 'RESCHEDULE',
        reasonReport: 'Akses Gedung Tutup',
        remarksReport: 'Satpam minta datang sore hari.',
        approvalStatus: 'REVISI',
        rejectedBy: 'Dina Dispatch',
        rejectedAt: '2026-11-29T05:00:00.000Z',
        rejectionReason: 'Mohon lampirkan foto gerbang terkunci.',
        versionNumber: 1
      }
    ]
  });

  const entries = buildTimelineEntriesFromTicket(ticket);
  assert.equal(entries[0].remarksDispatch, 'Report telah diverifikasi, pekerjaan sesuai laporan teknisi.');
  assert.equal(entries[0].remarksDispatchType, 'approval');
  assert.equal(entries[0].remarksInstaller, 'ONT aktif dan redaman -18 dBm.');

  // Older v1 remarksDispatch MUST remain intact and unchanged
  assert.equal(entries[1].remarksDispatch, 'Mohon lampirkan foto gerbang terkunci.');
  assert.equal(entries[1].remarksDispatchType, 'revision');
  assert.equal(entries[1].remarksInstaller, 'Satpam minta datang sore hari.');
});

test('buildTimelineEntriesFromTicket falls back to legacy technicalReport when progressReports is empty', () => {
  const legacyTicket = makeBaseTicket({
    progressReports: [],
    statusWOInstaller: 'Completed',
    statusWOAgent: 'Done',
    approvalStatus: 'APPROVED',
    approvedBy: 'Rani Dispatch',
    approvalNotes: 'Terverifikasi sesuai foto OPM.',
    technicalReport: {
      id: 'tr-legacy-1',
      ticketId: 'wo-100',
      workResult: 'COMPLETE',
      technicalDescription: 'Instalasi ONT selesai dengan redaman -18 dBm.',
      correctiveAction: 'Aktivasi sukses',
      submittedBy: 'Budi Teknisi',
      submittedAt: '2026-11-29T07:05:00.000Z'
    }
  });

  const entries = buildTimelineEntriesFromTicket(legacyTicket);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].stableKey, 'tr-legacy-1');
  assert.equal(entries[0].versionNumber, 1);
  assert.equal(entries[0].picDispatch, 'Rani Dispatch');
  assert.equal(entries[0].approvalStatus, 'APPROVED');
  assert.equal(entries[0].remarksDispatch, 'Terverifikasi sesuai foto OPM.');
  assert.equal(entries[0].remarksDispatchType, 'approval');
});

test('HistoryReportTimeline replaces Status WO with Remarks Dispatch in exact card order', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/reports/HistoryReportTimeline.tsx'),
    'utf8'
  );

  // Status WO must not be rendered anywhere in History Report WO card
  assert.doesNotMatch(src, /<span>Status WO<\/span>/);
  assert.doesNotMatch(src, /variant="wo_agent"/);

  // Exact 5-field order in expanded History card
  const idxReport = src.indexOf('<span>Report Installer</span>');
  const idxPic = src.indexOf('<span>PIC Dispatch</span>');
  const idxApproval = src.indexOf('<span>Approval Dispatch</span>');
  const idxRemarksDispatch = src.indexOf('<span>Remarks Dispatch</span>');
  const idxRemarksInstaller = src.indexOf('<span>Remarks Installer</span>');

  assert.ok(idxReport !== -1 && idxPic !== -1 && idxApproval !== -1 && idxRemarksDispatch !== -1 && idxRemarksInstaller !== -1);
  assert.ok(idxReport < idxPic);
  assert.ok(idxPic < idxApproval);
  assert.ok(idxApproval < idxRemarksDispatch);
  assert.ok(idxRemarksDispatch < idxRemarksInstaller);
  assert.match(src, /Tidak ada remarks Dispatch/);
});

test('initial state expands only latest version and allows independent multi-card toggling', () => {
  const entries = buildTimelineEntriesFromTicket(makeBaseTicket());
  let state = createInitialTimelineExpansionState(entries, 'wo-100');

  assert.equal(state.expandedByKey['rep-v2'], true);
  assert.equal(state.expandedByKey['rep-v1'], false);

  // Expanding v1 leaves v2 expanded
  state = toggleTimelineCardState(state, 'rep-v1');
  assert.equal(state.expandedByKey['rep-v2'], true);
  assert.equal(state.expandedByKey['rep-v1'], true);

  // Collapsing v2 leaves v1 expanded
  state = toggleTimelineCardState(state, 'rep-v2');
  assert.equal(state.expandedByKey['rep-v2'], false);
  assert.equal(state.expandedByKey['rep-v1'], true);
});

test('realtime updates preserve user-toggled states via stableKey and auto-expand brand-new latest version', () => {
  const initialTicket = makeBaseTicket();
  const initialEntries = buildTimelineEntriesFromTicket(initialTicket);
  let state = createInitialTimelineExpansionState(initialEntries, 'wo-100');

  // User flips both: collapses v2, expands v1
  state = toggleTimelineCardState(state, 'rep-v2');
  state = toggleTimelineCardState(state, 'rep-v1');
  assert.equal(state.expandedByKey['rep-v2'], false);
  assert.equal(state.expandedByKey['rep-v1'], true);

  // Realtime update: Dispatch approves v2 (same stableKey rep-v2)
  const updatedTicket = makeBaseTicket({
    approvalStatus: 'APPROVED',
    approvedBy: 'Dina Dispatch',
    statusWOAgent: 'Done',
    progressReports: initialTicket.progressReports?.map((rep, idx) =>
      idx === 0 ? { ...rep, approvalStatus: 'APPROVED', approvedBy: 'Dina Dispatch' } : { ...rep }
    )
  });
  const updatedEntries = buildTimelineEntriesFromTicket(updatedTicket);
  state = reconcileTimelineExpandedState(state, updatedEntries, 'wo-100');

  // User-toggled states remain untouched!
  assert.equal(state.expandedByKey['rep-v2'], false);
  assert.equal(state.expandedByKey['rep-v1'], true);

  // New version v3 arrives via realtime
  const v3Ticket = makeBaseTicket({
    progressReports: [
      {
        id: 'rep-v3',
        ticketId: 'wo-100',
        timestamp: '2026-11-29T09:45:00.000Z',
        submittedBy: 'Rayshansyah',
        reportStatus: 'COMPLETE',
        reasonReport: 'Instalasi Selesai',
        remarksReport: 'Sudah terpasang & test speed OK.',
        versionNumber: 3
      },
      ...(updatedTicket.progressReports || [])
    ]
  });
  const v3Entries = buildTimelineEntriesFromTicket(v3Ticket);
  state = reconcileTimelineExpandedState(state, v3Entries, 'wo-100');

  assert.equal(state.expandedByKey['rep-v3'], true);
  assert.equal(state.expandedByKey['rep-v2'], false);
  assert.equal(state.expandedByKey['rep-v1'], true);

  // Switching to a different WO resets cleanly
  const otherTicket = makeBaseTicket({ id: 'wo-200', woNumber: 'WO-2026-0200' });
  const otherEntries = buildTimelineEntriesFromTicket(otherTicket);
  state = reconcileTimelineExpandedState(state, otherEntries, 'wo-200');
  assert.equal(state.contextKey, 'wo-200');
  assert.equal(state.expandedByKey['rep-v2'], true);
  assert.equal(state.expandedByKey['rep-v1'], false);
});
