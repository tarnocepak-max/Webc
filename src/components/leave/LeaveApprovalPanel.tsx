import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ClipboardCheck,
  Eye,
  ShieldCheck,
  X
} from 'lucide-react';
import type { User } from '../../types/index';
import type {
  LeaveRequestStatus,
  StaffLeaveQuotaRow,
  StaffLeaveRequest,
  StaffLeaveScheduleRule,
  StaffWorkSchedule
} from '../../types/staffLeave';
import {
  formatIndonesianDateShort,
  getStaffRoleBadgeMeta,
  resolveRuleForStaffClient
} from '../../utils/staffLeaveHelpers';
import { isContractorScopeMatchClient, isScopeStringMatch } from '../../services/assignmentClientHelpers';
import { useModalLayerInfo } from '../../hooks/useModalLayer';
import { useDialogA11y } from '../../hooks/useDialogA11y';

interface LeaveApprovalPanelProps {
  requests: StaffLeaveRequest[];
  loading: boolean;
  filterRequestStatus: LeaveRequestStatus | 'ALL';
  onChangeFilterStatus: (st: LeaveRequestStatus | 'ALL') => void;
  busyRequestId: string | null;
  onApprove: (reqItem: StaffLeaveRequest) => Promise<void>;
  onReject: (reqItem: StaffLeaveRequest, reason: string) => Promise<boolean>;
  onCancel: (reqItem: StaffLeaveRequest) => Promise<void>;
  schedules: StaffWorkSchedule[];
  quotas: StaffLeaveQuotaRow[];
  rules: StaffLeaveScheduleRule[];
  coverageStaff: User[];
}

const STATUS_BADGES: Record<LeaveRequestStatus, string> = {
  PENDING:
    'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/25 dark:text-amber-100 dark:border-amber-400/40',
  APPROVED:
    'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/25 dark:text-emerald-100 dark:border-emerald-400/40',
  REJECTED:
    'bg-rose-100 text-[#93000A] border-rose-300 dark:bg-[#93000A]/35 dark:text-rose-100 dark:border-[#BA1A1A]/50',
  CANCELLED:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-white/10 dark:text-slate-200 dark:border-white/15'
};

export const LeaveApprovalPanel: React.FC<LeaveApprovalPanelProps> = ({
  requests,
  loading,
  filterRequestStatus,
  onChangeFilterStatus,
  busyRequestId,
  onApprove,
  onReject,
  onCancel,
  schedules,
  quotas,
  rules,
  coverageStaff
}) => {
  const [detailTarget, setDetailTarget] = useState<StaffLeaveRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StaffLeaveRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectValidationErr, setRejectValidationErr] = useState<string | null>(null);
  const [cancelConfirmTarget, setCancelConfirmTarget] = useState<StaffLeaveRequest | null>(null);

  const detailDialogRef = useRef<HTMLDivElement | null>(null);
  const rejectDialogRef = useRef<HTMLFormElement | null>(null);
  const cancelDialogRef = useRef<HTMLDivElement | null>(null);

  const isDetailOpen = Boolean(detailTarget);
  const isRejectOpen = Boolean(rejectTarget);
  const isCancelOpen = Boolean(cancelConfirmTarget);

  const isDetailBusy = Boolean(detailTarget && busyRequestId === detailTarget.id);
  const isRejectBusy = Boolean(rejectTarget && busyRequestId === rejectTarget.id);
  const isCancelBusy = Boolean(cancelConfirmTarget && busyRequestId === cancelConfirmTarget.id);

  const detailLayer = useModalLayerInfo(isDetailOpen, { tier: 'modal', lockScroll: true });
  const rejectLayer = useModalLayerInfo(isRejectOpen, { tier: 'nested', lockScroll: true });
  const cancelLayer = useModalLayerInfo(isCancelOpen, { tier: 'nested', lockScroll: true });

  useDialogA11y({
    isOpen: isDetailOpen,
    containerRef: detailDialogRef,
    onClose: () => setDetailTarget(null),
    canClose: !isDetailBusy,
    layerId: detailLayer.layerId,
    trapFocus: true,
    restoreFocus: true
  });
  useDialogA11y({
    isOpen: isRejectOpen,
    containerRef: rejectDialogRef,
    onClose: () => setRejectTarget(null),
    canClose: !isRejectBusy,
    layerId: rejectLayer.layerId,
    trapFocus: true,
    restoreFocus: true
  });
  useDialogA11y({
    isOpen: isCancelOpen,
    containerRef: cancelDialogRef,
    onClose: () => setCancelConfirmTarget(null),
    canClose: !isCancelBusy,
    layerId: cancelLayer.layerId,
    trapFocus: true,
    restoreFocus: true
  });

  const countsByStatus = useMemo(() => {
    const counts: Record<LeaveRequestStatus | 'ALL', number> = {
      PENDING: 0,
      APPROVED: 0,
      REJECTED: 0,
      CANCELLED: 0,
      ALL: (requests || []).length
    };
    for (const r of requests || []) {
      if (counts[r.status] !== undefined) counts[r.status] += 1;
    }
    return counts;
  }, [requests]);

  const filteredRequests = useMemo(() => {
    return (requests || []).filter(r => {
      if (filterRequestStatus !== 'ALL' && r.status !== filterRequestStatus) return false;
      return true;
    });
  }, [requests, filterRequestStatus]);

  // Compute conflict & coverage context for selected detail request using live DB rows
  const detailConflictSummary = useMemo(() => {
    if (!detailTarget) return null;
    const poolStaff = (coverageStaff || []).filter(u => {
      if (
        detailTarget.contractorSnapshot &&
        !isContractorScopeMatchClient(
          detailTarget.contractorIdSnapshot,
          detailTarget.contractorSnapshot,
          u.contractorId,
          u.contractor
        )
      ) {
        return false;
      }
      if (detailTarget.areaSnapshot && !isScopeStringMatch(detailTarget.areaSnapshot, u.area)) {
        return false;
      }
      return true;
    });
    const poolTotal = poolStaff.length || 0;
    const poolIds = new Set(poolStaff.map(u => u.id));
    const resolvedRule = resolveRuleForStaffClient(rules || [], {
      role: detailTarget.userRoleSnapshot,
      contractor: detailTarget.contractorSnapshot || null,
      area: detailTarget.areaSnapshot || null
    });

    const overlappingApproved = (schedules || []).filter(
      s =>
        s.status === 'APPROVED' &&
        s.userId !== detailTarget.userId &&
        (poolIds.size === 0 || poolIds.has(s.userId)) &&
        s.scheduleDate >= detailTarget.startDate &&
        s.scheduleDate <= detailTarget.endDate
    );

    const selfOverlaps = (schedules || []).filter(
      s =>
        s.status === 'APPROVED' &&
        s.userId === detailTarget.userId &&
        s.scheduleDate >= detailTarget.startDate &&
        s.scheduleDate <= detailTarget.endDate
    );

    const offPerDate = new Map<string, number>();
    for (const s of overlappingApproved) {
      offPerDate.set(s.scheduleDate, (offPerDate.get(s.scheduleDate) || 0) + 1);
    }
    const maxPeerOffOnSingleDay = Math.max(0, ...Array.from(offPerDate.values()));
    const projectedOffIfApproved = maxPeerOffOnSingleDay + 1;
    const projectedActiveIfApproved = Math.max(0, poolTotal - projectedOffIfApproved);
    const hasCoverageWarning =
      poolTotal > 0 &&
      (projectedActiveIfApproved < resolvedRule.minActiveStaff ||
        projectedOffIfApproved > resolvedRule.maxConcurrentOff);

    const staffQuota = (quotas || []).find(q => q.userId === detailTarget.userId) || null;

    return {
      poolTotal,
      minActiveStaff: resolvedRule.minActiveStaff,
      maxConcurrentOff: resolvedRule.maxConcurrentOff,
      maxPeerOffOnSingleDay,
      projectedActiveIfApproved,
      hasCoverageWarning,
      selfOverlapCount: selfOverlaps.length,
      staffQuota
    };
  }, [detailTarget, coverageStaff, schedules, rules, quotas]);

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (rejectReason.trim().length < 3) {
      setRejectValidationErr('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }
    setRejectValidationErr(null);
    const ok = await onReject(rejectTarget, rejectReason.trim());
    if (ok) {
      if (detailTarget?.id === rejectTarget.id) setDetailTarget(null);
      setRejectTarget(null);
      setRejectReason('');
    }
  };

  return (
    <section
      aria-label="Antrean Persetujuan Cuti & Izin"
      className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4 shadow-sm"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF]" />
            <span>Antrean Persetujuan</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5">
            Prioritaskan pengajuan pending. Periksa detail kuota &amp; dampak coverage sebelum menyetujui.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5EEFF]/90 dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10 overflow-x-auto">
          {(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'] as const).map(st => (
            <button
              key={st}
              type="button"
              onClick={() => onChangeFilterStatus(st)}
              className={`px-2.5 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                filterRequestStatus === st
                  ? 'bg-white dark:bg-[#2B194D] text-[#7135B5] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#CEC0E8] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {st === 'ALL' ? 'Semua' : st} ({countsByStatus[st]})
            </button>
          ))}
        </div>
      </div>

      {loading && requests.length === 0 ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map(n => (
            <div key={n} className="h-16 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
          ))}
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="py-10 text-center rounded-xl bg-slate-50/70 dark:bg-[#160D29]/60 border border-dashed border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-[#DAB9FF]/80">
          Tidak ada pengajuan dengan status {filterRequestStatus === 'ALL' ? 'apa pun' : filterRequestStatus} saat ini.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-white/10">
          {filteredRequests.map(reqItem => {
            const isBusy = busyRequestId === reqItem.id;
            const roleMeta = getStaffRoleBadgeMeta(reqItem.userRoleSnapshot);
            return (
              <div
                key={reqItem.id}
                className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 text-xs flex-wrap">
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {reqItem.userNameSnapshot}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold uppercase ${roleMeta.className}`}
                    >
                      {roleMeta.label}
                    </span>
                    {reqItem.contractorSnapshot && (
                      <span className="text-slate-600 dark:text-[#CEC0E8]">
                        {reqItem.contractorSnapshot}
                        {reqItem.areaSnapshot ? ` · ${reqItem.areaSnapshot}` : ''}
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${STATUS_BADGES[reqItem.status]}`}
                    >
                      {reqItem.status}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs flex-wrap">
                    <span className="font-bold text-[#7135B5] dark:text-[#DAB9FF]">
                      {reqItem.leaveType}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums font-medium text-slate-800 dark:text-white">
                      {formatIndonesianDateShort(reqItem.startDate)}
                      {reqItem.endDate !== reqItem.startDate
                        ? ` s.d. ${formatIndonesianDateShort(reqItem.endDate)}`
                        : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-slate-600 dark:text-[#CEC0E8]">
                      {reqItem.totalDays} hari
                      {reqItem.leaveType === 'CUTI' ? ` (potong kuota: ${reqItem.quotaDeductedDays})` : ''}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-[#CEC0E8] line-clamp-2">
                    {reqItem.reason}
                  </p>
                  {reqItem.status === 'REJECTED' && reqItem.rejectionReason && (
                    <p className="text-[11px] font-medium text-[#BA1A1A] dark:text-rose-300">
                      Alasan ditolak: {reqItem.rejectionReason}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setDetailTarget(reqItem)}
                    className="btn-3d-lilac flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Detail</span>
                  </button>

                  {reqItem.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onApprove(reqItem)}
                        className={`btn-3d-success ${isBusy ? 'mj-btn-loading' : ''} flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap`}
                      >
                        <Check className="w-3.5 h-3.5 text-white" />
                        <span>{isBusy ? 'Memproses...' : 'Setujui'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectTarget(reqItem);
                          setRejectReason('');
                          setRejectValidationErr(null);
                        }}
                        className="btn-3d-danger flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5 text-white" />
                        <span>Tolak</span>
                      </button>
                    </>
                  )}

                  {(reqItem.status === 'PENDING' || reqItem.status === 'APPROVED') && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setCancelConfirmTarget(reqItem)}
                      className="btn-3d-secondary px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      Batalkan
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* DETAIL MODAL / DRAWER */}
      {detailTarget && typeof document !== 'undefined' && createPortal(
        <div
          style={{ zIndex: detailLayer.zIndex }}
          onClick={() => {
            if (!isDetailBusy) setDetailTarget(null);
          }}
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="approval-detail-modal-title"
        >
          <div
            ref={detailDialogRef}
            onClick={e => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92dvh] mj-dialog-max-92 overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="approval-detail-modal-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  Detail Pengajuan {detailTarget.leaveType}
                </h3>
                <p className="text-slate-500 dark:text-[#CEC0E8] mt-0.5">
                  {detailTarget.userNameSnapshot} · {detailTarget.contractorSnapshot || '-'}
                  {detailTarget.areaSnapshot ? ` / ${detailTarget.areaSnapshot}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={busyRequestId === detailTarget.id}
                onClick={() => setDetailTarget(null)}
                className="btn-3d-icon min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center disabled:opacity-50"
                aria-label="Tutup detail pengajuan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Periode &amp; Durasi</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {formatIndonesianDateShort(detailTarget.startDate)}
                  {detailTarget.endDate !== detailTarget.startDate
                    ? ` – ${formatIndonesianDateShort(detailTarget.endDate)}`
                    : ''}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-[#CEC0E8] tabular-nums">
                  {detailTarget.totalDays} hari kalender · Potong kuota {detailTarget.quotaDeductedDays} hari
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Status Saat Ini</div>
                <div className="mt-1">
                  <span
                    className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-extrabold ${STATUS_BADGES[detailTarget.status]}`}
                  >
                    {detailTarget.status}
                  </span>
                </div>
                {detailConflictSummary?.staffQuota && (
                  <div className="text-[11px] text-slate-600 dark:text-[#CEC0E8] mt-1 tabular-nums">
                    Sisa cuti: {detailConflictSummary.staffQuota.remainingDays}/
                    {detailConflictSummary.staffQuota.totalAllowedDays} hr
                  </div>
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200/80 dark:border-white/10 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-[#A380FE]">Alasan Staf</div>
              <p className="text-slate-800 dark:text-white leading-relaxed">{detailTarget.reason}</p>
            </div>

            {/* Live Conflict & Team Coverage Validation */}
            {detailConflictSummary && (
              <div
                className={`p-3 rounded-xl border space-y-1.5 ${
                  detailConflictSummary.hasCoverageWarning || detailConflictSummary.selfOverlapCount > 0
                    ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-100'
                    : 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-900 dark:text-emerald-100'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {detailConflictSummary.hasCoverageWarning || detailConflictSummary.selfOverlapCount > 0 ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                  )}
                  <span>Validasi Konflik &amp; Dampak Coverage</span>
                </div>
                <div className="text-[11px] space-y-0.5 tabular-nums">
                  {detailConflictSummary.poolTotal > 0 ? (
                    <div>
                      Jika disetujui: minimal <strong>{detailConflictSummary.projectedActiveIfApproved}</strong>/{detailConflictSummary.poolTotal} staf aktif (batas min aturan: {detailConflictSummary.minActiveStaff}, maks off bersamaan: {detailConflictSummary.maxConcurrentOff}).
                    </div>
                  ) : (
                    <div>Pengajuan dalam cakupan tim staf ini tidak melanggar batas jadwal terdaftar.</div>
                  )}
                  {detailConflictSummary.selfOverlapCount > 0 && (
                    <div className="font-semibold">
                      Catatan: Staf sudah memiliki {detailConflictSummary.selfOverlapCount} jadwal aktif/otomatis di rentang tanggal ini (akan digantikan jika disetujui).
                    </div>
                  )}
                </div>
              </div>
            )}

            {detailTarget.status !== 'PENDING' && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200/80 dark:border-white/10 text-[11px] text-slate-600 dark:text-[#CEC0E8] space-y-0.5">
                {detailTarget.approverName && (
                  <div>Disetujui oleh: <strong>{detailTarget.approverName}</strong></div>
                )}
                {detailTarget.rejectedByName && (
                  <div>Ditolak oleh: <strong>{detailTarget.rejectedByName}</strong> — {detailTarget.rejectionReason}</div>
                )}
                {detailTarget.cancelledByName && (
                  <div>Dibatalkan oleh: <strong>{detailTarget.cancelledByName}</strong></div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                disabled={isDetailBusy}
                onClick={() => {
                  if (!isDetailBusy) setDetailTarget(null);
                }}
                className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Tutup
              </button>
              {detailTarget.status === 'PENDING' && (
                <>
                  <button
                    type="button"
                    disabled={busyRequestId === detailTarget.id}
                    onClick={() => {
                      setRejectTarget(detailTarget);
                      setRejectReason('');
                      setRejectValidationErr(null);
                    }}
                    className="btn-3d-danger px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    disabled={busyRequestId === detailTarget.id}
                    onClick={async () => {
                      await onApprove(detailTarget);
                      setDetailTarget(null);
                    }}
                    className="btn-3d-success px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer"
                  >
                    {busyRequestId === detailTarget.id ? 'Menyetujui...' : 'Setujui Pengajuan'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* REJECT REASON MODAL */}
      {rejectTarget && typeof document !== 'undefined' && createPortal(
        <div
          style={{ zIndex: rejectLayer.zIndex }}
          onClick={() => {
            if (!isRejectBusy) setRejectTarget(null);
          }}
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
        >
          <form
            ref={rejectDialogRef}
            onClick={e => e.stopPropagation()}
            onSubmit={handleRejectSubmit}
            className="w-full max-w-md max-h-[92dvh] mj-dialog-max-92 overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 id="reject-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Tolak Pengajuan {rejectTarget.leaveType}
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5">
                  Pemohon: <strong>{rejectTarget.userNameSnapshot}</strong> ({rejectTarget.startDate} s.d. {rejectTarget.endDate})
                </p>
              </div>
              <button
                type="button"
                disabled={busyRequestId === rejectTarget.id}
                onClick={() => setRejectTarget(null)}
                className="btn-3d-icon min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center disabled:opacity-50"
                aria-label="Tutup dialog penolakan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                Alasan Penolakan (Wajib)
              </label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={e => {
                  setRejectReason(e.target.value);
                  if (rejectValidationErr) setRejectValidationErr(null);
                }}
                placeholder="Minimal 3 karakter, misalnya kuota tim aktif di area belum memenuhi..."
                required
                minLength={3}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white"
              />
              {rejectValidationErr && (
                <p className="text-[11px] font-semibold text-[#BA1A1A] dark:text-rose-300 mt-1">
                  {rejectValidationErr}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isRejectBusy}
                onClick={() => {
                  if (!isRejectBusy) setRejectTarget(null);
                }}
                className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyRequestId === rejectTarget.id}
                className={`btn-3d-danger ${busyRequestId === rejectTarget.id ? 'mj-btn-loading' : ''} px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer`}
              >
                {busyRequestId === rejectTarget.id ? 'Menolak...' : 'Konfirmasi Penolakan'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* CANCEL CONFIRMATION MODAL */}
      {cancelConfirmTarget && typeof document !== 'undefined' && createPortal(
        <div
          style={{ zIndex: cancelLayer.zIndex }}
          onClick={() => {
            if (!isCancelBusy) setCancelConfirmTarget(null);
          }}
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-confirm-title"
        >
          <div
            ref={cancelDialogRef}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md max-h-[92dvh] mj-dialog-max-92 overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-5 space-y-4 shadow-2xl text-xs"
          >
            <h3 id="cancel-confirm-title" className="text-base font-bold text-slate-900 dark:text-white">
              Batalkan {cancelConfirmTarget.status === 'APPROVED' ? 'Jadwal Disetujui' : 'Pengajuan'}?
            </h3>
            <p className="text-slate-600 dark:text-[#CEC0E8] leading-relaxed">
              Pengajuan <strong>{cancelConfirmTarget.leaveType}</strong> milik{' '}
              <strong>{cancelConfirmTarget.userNameSnapshot}</strong> ({formatIndonesianDateShort(cancelConfirmTarget.startDate)}
              {cancelConfirmTarget.endDate !== cancelConfirmTarget.startDate
                ? ` – ${formatIndonesianDateShort(cancelConfirmTarget.endDate)}`
                : ''}
              ) akan dibatalkan.
              {cancelConfirmTarget.status === 'APPROVED'
                ? ' Kuota cuti terkait & jadwal libur otomatis yang sebelumnya tertimpa akan dipulihkan.'
                : ''}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isCancelBusy}
                onClick={() => {
                  if (!isCancelBusy) setCancelConfirmTarget(null);
                }}
                className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={busyRequestId === cancelConfirmTarget.id}
                onClick={async () => {
                  const target = cancelConfirmTarget;
                  await onCancel(target);
                  setCancelConfirmTarget(null);
                  if (detailTarget?.id === target.id) setDetailTarget(null);
                }}
                className="btn-3d-danger px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer"
              >
                {busyRequestId === cancelConfirmTarget.id ? 'Membatalkan...' : 'Ya, Batalkan'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
};
