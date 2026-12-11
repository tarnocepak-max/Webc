import React, { useEffect, useState } from 'react';
import { Moon, Smartphone, Monitor, Sun } from 'lucide-react';
import type { Ticket, WOKpiFilterKey } from '../../types';
import {
  RoleBadge,
  StatusAgentBadge,
  StatusApprovalBadge,
  StatusBadge,
  StatusInstallerBadge,
  StatusReportTeknisiBadge,
  StatusWhatsAppBadge
} from '../common/Badge';
import { KPI_DEFINITIONS } from '../../constants/kpiDefinitions';
import { KPI_ICON_MAP, getKpiToneStyles } from '../common/kpiIconMap';

const MOCK_COMPLETE_REVISION_TICKET = {
  id: 'dev-wo-1',
  woNumber: 'WO-20261211-0042',
  customerName: 'Budi Santoso',
  statusWOInstaller: 'In Progress',
  statusWOAgent: 'Pending',
  reportStatusLabel: 'DONE',
  approvalStatus: 'REVISION / REJECTED',
  dispatchApprovalStatus: 'REVISION / REJECTED',
  progressReports: [
    {
      id: 'pr-1',
      reportStatus: 'DONE',
      reportStatusLabel: 'DONE',
      timestamp: '2026-12-11T10:15:00+07:00'
    }
  ]
} as unknown as Ticket;

const MOCK_PENDING_TICKET = {
  id: 'dev-wo-2',
  woNumber: 'WO-20261211-0043',
  customerName: 'Siti Rahmawati',
  statusWOInstaller: 'Pending Technical',
  statusWOAgent: 'Pending',
  reportStatusLabel: 'PENDING',
  approvalStatus: 'BUTUH APPROVAL',
  progressReports: [
    {
      id: 'pr-2',
      reportStatus: 'PENDING',
      reportStatusLabel: 'PENDING',
      timestamp: '2026-12-11T10:40:00+07:00'
    }
  ]
} as unknown as Ticket;

const MOCK_RESCH_APPROVED_TICKET = {
  id: 'dev-wo-3',
  woNumber: 'WO-20261211-0044',
  customerName: 'Agus Wijaya',
  statusWOInstaller: 'Reschedule',
  statusWOAgent: 'Reschedule',
  reportStatusLabel: 'RESCHEDULE',
  approvalStatus: 'APPROVED',
  dispatchApprovalStatus: 'Approved - Reschedule',
  progressReports: [
    {
      id: 'pr-3',
      reportStatus: 'RESCHEDULE',
      reportStatusLabel: 'RESCHEDULE',
      timestamp: '2026-12-11T11:05:00+07:00'
    }
  ]
} as unknown as Ticket;

const MOCK_CANCEL_APPROVED_TICKET = {
  id: 'dev-wo-4',
  woNumber: 'WO-20261211-0045',
  customerName: 'Dewi Lestari',
  statusWOInstaller: 'Failed / Cancelled',
  statusWOAgent: 'Cancel',
  reportStatusLabel: 'CANCEL',
  approvalStatus: 'APPROVED',
  dispatchApprovalStatus: 'Approved - Cancel',
  progressReports: [
    {
      id: 'pr-4',
      reportStatus: 'CANCEL',
      reportStatusLabel: 'CANCEL',
      timestamp: '2026-12-11T11:20:00+07:00'
    }
  ]
} as unknown as Ticket;

const MOCK_DONE_APPROVED_TICKET = {
  id: 'dev-wo-5',
  woNumber: 'WO-20261211-0046',
  customerName: 'Hendra Pratama',
  statusWOInstaller: 'Completed',
  statusWOAgent: 'Done',
  reportStatusLabel: 'COMPLETE',
  approvalStatus: 'APPROVED',
  dispatchApprovalStatus: 'Approved - Done',
  progressReports: [
    {
      id: 'pr-5',
      reportStatus: 'COMPLETE',
      reportStatusLabel: 'COMPLETE',
      timestamp: '2026-12-11T11:45:00+07:00'
    }
  ]
} as unknown as Ticket;

const MOCK_NO_REPORT_TICKET = {
  id: 'dev-wo-6',
  woNumber: 'WO-20261211-0047',
  customerName: 'Rina Kusuma',
  statusWOInstaller: 'Assigned',
  statusWOAgent: 'Pending',
  approvalStatus: 'NONE'
} as unknown as Ticket;

const REPORT_KEYS: Array<{ key: WOKpiFilterKey; value: number }> = [
  { key: 'report_complete', value: 48 },
  { key: 'report_pending', value: 12 },
  { key: 'report_reschedule', value: 7 },
  { key: 'report_cancel', value: 4 }
];

const VERIFY_KEYS: Array<{ key: WOKpiFilterKey; value: number }> = [
  { key: 'butuh_approval', value: 15 },
  { key: 'approved', value: 52 },
  { key: 'approved_done', value: 39 },
  { key: 'approved_pending', value: 6 },
  { key: 'approved_reschedule', value: 4 },
  { key: 'approved_cancel', value: 3 },
  { key: 'revision_rejected', value: 5 },
  { key: 'closed', value: 52 }
];

const WORK_KEYS: Array<{ key: WOKpiFilterKey; value: number }> = [
  { key: 'total_today', value: 96 },
  { key: 'unassigned', value: 8 },
  { key: 'checked_in_progress', value: 17 },
  { key: 'not_checked_in', value: 9 }
];

const MOCK_ROWS = [
  MOCK_COMPLETE_REVISION_TICKET,
  MOCK_DONE_APPROVED_TICKET,
  MOCK_PENDING_TICKET,
  MOCK_RESCH_APPROVED_TICKET,
  MOCK_CANCEL_APPROVED_TICKET,
  MOCK_NO_REPORT_TICKET
];

export const StatusFamilyPreviewPage: React.FC = () => {
  const [dark, setDark] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('theme') === 'dark';
  });
  const [mobileFrame, setMobileFrame] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('view') === 'mobile';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [dark]);

  const renderCard = (key: WOKpiFilterKey, value: number) => {
    const def = KPI_DEFINITIONS[key];
    const Icon = KPI_ICON_MAP[def.icon];
    const family = def.family || 'work';
    const isAction = (key === 'butuh_approval' || key === 'unassigned' || key === 'revision_rejected') && value > 0;
    const toneStyles = getKpiToneStyles(def.tone, isAction, family);

    return (
      <div
        key={key}
        data-kpi-family={family}
        className={`rounded-2xl p-4 border min-h-[112px] flex flex-col justify-between ${toneStyles.cardBorder}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            {toneStyles.cornerTag && (
              <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider leading-none ${toneStyles.cornerTagCls}`}>
                {toneStyles.cornerTag}
              </span>
            )}
            <div className={`text-sm font-semibold leading-snug ${toneStyles.labelText}`}>
              {def.label}
            </div>
          </div>
          <span className={`w-8 h-8 ${toneStyles.iconShape} ${toneStyles.iconBg} ${toneStyles.iconText} flex items-center justify-center shrink-0`}>
            <Icon className="w-4 h-4" />
          </span>
        </div>
        <div className={`mt-2.5 text-2xl font-extrabold font-mono tabular-nums leading-tight ${toneStyles.valueText}`}>
          {value}
        </div>
        <p className={`mt-1.5 text-xs leading-snug ${toneStyles.sublabelText}`}>
          {def.sublabel}
        </p>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[var(--mj-surface-canvas)] text-[var(--mj-text-primary)] p-4 sm:p-6">
      <div className={`mx-auto space-y-6 ${mobileFrame ? 'max-w-[390px]' : 'max-w-6xl'}`}>
        <header className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--mj-text-muted)]">
              Dev-Only Visual Verification
            </p>
            <h1 className="text-lg font-extrabold text-[var(--mj-text-primary)]">
              Status Family — Badge Neon &amp; KPI Soft Glossy
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileFrame(v => !v)}
              className="px-3 py-1.5 rounded-lg border border-[var(--mj-border-default)] bg-[var(--mj-surface-subtle)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {mobileFrame ? <Monitor className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
              <span>{mobileFrame ? 'Desktop' : 'Mobile 390px'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDark(v => !v)}
              className="px-3 py-1.5 rounded-lg border border-[var(--mj-border-default)] bg-[var(--mj-surface-subtle)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{dark ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>
        </header>

        {/* Critical Side-by-Side Case: Complete + Revision on One WO */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--mj-text-muted)]">
              Dispatch Verification Desk — Complete + Revision
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <StatusApprovalBadge
                status={MOCK_COMPLETE_REVISION_TICKET.approvalStatus}
                dispatchApprovalStatus={MOCK_COMPLETE_REVISION_TICKET.dispatchApprovalStatus}
                woAgentStatus={MOCK_COMPLETE_REVISION_TICKET.statusWOAgent}
                reportStatus={MOCK_COMPLETE_REVISION_TICKET.reportStatusLabel}
              />
              <StatusReportTeknisiBadge ticket={MOCK_COMPLETE_REVISION_TICKET} size="sm" />
              <StatusInstallerBadge status={MOCK_COMPLETE_REVISION_TICKET.statusWOInstaller} />
              <StatusAgentBadge status={MOCK_COMPLETE_REVISION_TICKET.statusWOAgent} />
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] p-4 space-y-2 max-w-[390px]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-extrabold text-[var(--mj-brand-text)]">
                  {MOCK_COMPLETE_REVISION_TICKET.woNumber}
                </p>
                <p className="text-sm font-bold">{MOCK_COMPLETE_REVISION_TICKET.customerName}</p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <StatusBadge status="COMPLETE" variant="report" />
                <StatusApprovalBadge status="REVISION / REJECTED" />
              </div>
            </div>
            <p className="text-xs text-[var(--mj-text-muted)]">
              Installer Portal card (390px): pil neon 3D hijau penuh vs kotak neon tipis merah kalem.
            </p>
          </div>
        </section>

        {/* Badge Matrix */}
        <section className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] p-4 space-y-4">
          <h2 className="text-sm font-bold">Matriks Badge per Status Family</h2>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--mj-text-muted)]">Report (neon 3D penuh, pil, gradien 22%→12%, edge 2px, ikon glow + teks neon — sm 10px &amp; xs 6px glow)</p>
            <div className="flex flex-wrap items-center gap-2.5 py-1">
              <StatusBadge status="COMPLETE" variant="report" size="sm" />
              <StatusBadge status="PENDING" variant="report" size="sm" />
              <StatusBadge status="RESCHEDULE" variant="report" size="sm" />
              <StatusBadge status="CANCEL" variant="report" size="sm" />
              <StatusReportTeknisiBadge ticket={MOCK_NO_REPORT_TICKET} showPrefixLabel={false} size="sm" />
            </div>
            <div className="flex flex-wrap items-center gap-2 py-0.5">
              <StatusBadge status="COMPLETE" variant="report" size="xs" />
              <StatusBadge status="PENDING" variant="report" size="xs" />
              <StatusBadge status="RESCHEDULE" variant="report" size="xs" />
              <StatusBadge status="CANCEL" variant="report" size="xs" />
              <StatusReportTeknisiBadge ticket={MOCK_NO_REPORT_TICKET} showPrefixLabel={false} size="xs" />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--mj-text-muted)]">Verification (neon tipis, rounded-md, tint 12%, border 55%, edge 1px, titik 6px glow)</p>
            <div className="flex flex-wrap items-center gap-2 py-0.5">
              <StatusApprovalBadge status="Approved - Done" size="sm" />
              <StatusApprovalBadge status="Approved - Pending" size="sm" />
              <StatusApprovalBadge status="Approved - Reschedule" size="sm" />
              <StatusApprovalBadge status="Approved - Cancel" size="sm" />
              <StatusApprovalBadge status="BUTUH APPROVAL" size="sm" />
              <StatusApprovalBadge status="REVISION / REJECTED" size="sm" />
              <StatusApprovalBadge status="RE-OPENED (ACTIVE)" size="sm" />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--mj-text-muted)]">Work (datar, outline netral 1px, tanpa glow, tanpa bayangan &amp; tanpa ikon)</p>
            <div className="flex flex-wrap items-center gap-2">
              <StatusInstallerBadge status="Unassigned" size="sm" />
              <StatusInstallerBadge status="Assigned" size="sm" />
              <StatusInstallerBadge status="In Progress" size="sm" />
              <StatusAgentBadge status="Pending" size="sm" />
              <StatusAgentBadge status="Done" size="sm" />
              <StatusWhatsAppBadge status="confirmed" size="sm" />
              <StatusWhatsAppBadge status="awaiting_confirmation" size="sm" />
            </div>
          </div>
          <div className="space-y-2 pt-2 border-t border-[var(--mj-border-subtle)]">
            <p className="text-xs font-semibold text-[var(--mj-text-muted)]">RoleBadge (tidak diubah)</p>
            <div className="flex flex-wrap items-center gap-2">
              <RoleBadge role="super_admin" />
              <RoleBadge role="dispatch" />
              <RoleBadge role="leader" />
              <RoleBadge role="installer" />
            </div>
          </div>
        </section>

        {/* KPI Cards Grouped by Family */}
        <section className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] p-4 sm:p-5 space-y-5">
          <div className="space-y-2.5">
            <h2 className="text-sm sm:text-base font-bold">Report Teknisi</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {REPORT_KEYS.map(item => renderCard(item.key, item.value))}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--mj-border-subtle)] space-y-2.5">
            <h2 className="text-sm sm:text-base font-bold">Verifikasi Dispatch</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {VERIFY_KEYS.map(item => renderCard(item.key, item.value))}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--mj-border-subtle)] space-y-2.5">
            <h2 className="text-sm sm:text-base font-bold">Lapangan</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {WORK_KEYS.map(item => renderCard(item.key, item.value))}
            </div>
          </div>
        </section>

        {/* Monitoring Table (3 Columns) */}
        <section className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] overflow-hidden">
          <div className="overflow-x-auto px-1 py-1">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--mj-surface-subtle)] border-b border-[var(--mj-border-subtle)] text-[var(--mj-text-secondary)]">
                <tr>
                  <th className="py-3 px-4 whitespace-nowrap">WO &amp; Pelanggan</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status kerja</th>
                  <th className="py-3 px-4 whitespace-nowrap">Report teknisi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Verifikasi Dispatch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mj-border-subtle)]">
                {MOCK_ROWS.map(row => (
                  <tr key={row.id}>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold">{row.woNumber}</div>
                      <div className="text-[11px] text-[var(--mj-text-muted)]">{row.customerName}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusInstallerBadge status={row.statusWOInstaller} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {row.reportStatusLabel ? (
                        <StatusBadge status={row.reportStatusLabel} variant="report" />
                      ) : (
                        <span className="text-[11px] text-[var(--mj-text-muted)]">Belum ada laporan</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {row.approvalStatus && row.approvalStatus !== 'NONE' ? (
                        <StatusApprovalBadge
                          status={row.approvalStatus}
                          dispatchApprovalStatus={row.dispatchApprovalStatus}
                          woAgentStatus={row.statusWOAgent}
                          reportStatus={row.reportStatusLabel}
                        />
                      ) : (
                        <span className="text-[11px] text-[var(--mj-text-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
