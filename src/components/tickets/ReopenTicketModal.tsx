import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, RotateCcw, ShieldAlert, X } from 'lucide-react';
import { Ticket } from '../../types/index.ts';
import { useModalLayer } from '../../hooks/useModalLayer';
import { useVisualViewportModal } from '../../hooks/useVisualViewportModal';
import { computeHotdeskModalViewportStyle } from '../../utils/uiLayoutHelpers';
import { formatJakartaTimestamp } from '../../services/workSessionService';
import {
  MIN_REOPEN_REASON_LENGTH,
  getLatestDispatchApprovalRecord,
  validateReopenReason
} from '../../services/ticketMyRepublicHelpers';

interface ReopenTicketModalProps {
  ticket: Ticket | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<{ success: boolean; error?: string }>;
}

export const ReopenTicketModal: React.FC<ReopenTicketModalProps> = ({
  ticket,
  onClose,
  onConfirm
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isOpen = Boolean(ticket);
  const layerZ = useModalLayer(isOpen, { tier: 'modal' });
  const viewport = useVisualViewportModal(isOpen, dialogRef);
  const viewportStyle = computeHotdeskModalViewportStyle(viewport);

  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setReason('');
    setErrorMsg(null);
    setIsSubmitting(false);
    if (ticket) {
      const timer = window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [ticket?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const latestApproval = useMemo(
    () => (ticket ? getLatestDispatchApprovalRecord(ticket) : null),
    [ticket]
  );

  const validation = useMemo(() => validateReopenReason(reason), [reason]);

  if (!ticket) return null;

  const contractor = (ticket.contactorName || ticket.contractorName || '-').trim() || '-';
  const area = (ticket.area || ticket.city || ticket.clusterName || '-').trim() || '-';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const check = validateReopenReason(reason);
    if (!check.valid) {
      setErrorMsg(check.error || `Reason for Re-open minimal ${MIN_REOPEN_REASON_LENGTH} karakter.`);
      textareaRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const res = await onConfirm(check.trimmed);
      if (res.success) {
        onClose();
      } else {
        setErrorMsg(res.error || 'Gagal melakukan Re-open Ticket. Silakan coba lagi.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kesalahan saat mengirim permintaan Re-open Ticket.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center p-3 sm:p-5 bg-[#160D29]/60 dark:bg-black/80 backdrop-blur-md animate-fadeIn"
      style={{
        zIndex: layerZ,
        paddingTop: viewportStyle.backdropPaddingTop,
        paddingBottom: viewportStyle.backdropPaddingBottom
      }}
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reopen-ticket-modal-title"
    >
      <div
        ref={dialogRef}
        onClick={e => e.stopPropagation()}
        style={{
          height: viewportStyle.dialogHeight,
          maxHeight: viewportStyle.dialogMaxHeight || 'calc(100dvh - 2rem)'
        }}
        className="w-full max-w-xl rounded-[24px] overflow-hidden flex flex-col bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[#F2C97D] dark:border-amber-700/70 shadow-[0_24px_60px_-15px_rgba(var(--theme-text-rgb),0.34)] dark:shadow-2xl"
      >
        {/* 1. Header Warning */}
        <div className="shrink-0 px-5 sm:px-6 py-4 bg-gradient-to-r from-[#FFF7E6] via-[#FFFDF8] to-[#FCEEEB] dark:from-[#2C1810] dark:via-[#231438] dark:to-[#1E1238] border-b border-[#F5D69B] dark:border-amber-800/60 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#FEF0D1] dark:bg-amber-900/50 border border-[#F4CE85] dark:border-amber-700 flex items-center justify-center shrink-0 mt-0.5">
              <RotateCcw className="w-5 h-5 text-[#B45309] dark:text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-extrabold uppercase tracking-wider bg-[#FEF0D1] text-[#9D661F] border border-[#F2CF95] dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700">
                  Workflow Reversal Action
                </span>
              </div>
              <h2
                id="reopen-ticket-modal-title"
                className="font-display text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-1"
              >
                Re-open Ticket
              </h2>
              <p className="text-xs text-[#6B4E23] dark:text-amber-200/90 leading-relaxed mt-0.5">
                Membuka kembali ticket akan mengembalikan WO dari status Closed/Approved ke alur operasional aktif tanpa membuat duplikasi WO atau menghapus riwayat approval.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Tutup modal Re-open Ticket"
            className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center bg-white/80 hover:bg-[#FEF0D1] text-[var(--theme-text-secondary)] border border-[var(--theme-primary-border)] dark:bg-[#22123F] dark:hover:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#3B1D78] transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
            {/* 2. Ticket Summary */}
            <div className="rounded-2xl bg-white dark:bg-[#160D29]/90 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#F1E9FC] dark:border-[#2C1852]">
                <div>
                  <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">
                    WO Number
                  </span>
                  <span className="font-mono text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    {ticket.woNumber}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">
                    Status Approval Sebelumnya
                  </span>
                  <span className="font-bold text-[#16A36A] dark:text-emerald-300">
                    {latestApproval?.dispatchApprovalStatus || ticket.dispatchApprovalStatus || 'APPROVED'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Pelanggan:</span>{' '}
                  <strong className="text-[var(--theme-text-primary)] dark:text-white">{ticket.customerName}</strong>
                  <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] ml-1">
                    ({ticket.idCustomer || '-'})
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Contractor / Area:</span>{' '}
                  <strong className="text-[var(--theme-text-primary)] dark:text-white">
                    {contractor} • {area}
                  </strong>
                </div>
                {latestApproval && (
                  <div className="sm:col-span-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    Disetujui oleh <strong className="text-[var(--theme-text-primary)] dark:text-white">{latestApproval.approvedBy}</strong> pada{' '}
                    <span className="font-mono">{formatJakartaTimestamp(latestApproval.timestamp)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Mandatory Reason Form */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="reopen-reason-input"
                  className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white"
                >
                  Reason for Re-open <span className="text-[#BA1A1A] dark:text-rose-400">*</span>
                </label>
                <span
                  className={`text-[11px] font-mono font-semibold tabular-nums ${
                    validation.valid
                      ? 'text-[#16A36A] dark:text-emerald-400'
                      : 'text-[var(--theme-text-muted)] dark:text-[#A78BFA]'
                  }`}
                >
                  {validation.trimmed.length}/{MIN_REOPEN_REASON_LENGTH} min karakter
                </span>
              </div>
              <textarea
                ref={textareaRef}
                id="reopen-reason-input"
                rows={4}
                value={reason}
                disabled={isSubmitting}
                onChange={e => {
                  setReason(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Tuliskan alasan jelas mengapa ticket ini harus dibuka kembali (minimal 10 karakter), misalnya revisi redaman OPM, foto evidence kurang jelas, atau kendala pelanggan..."
                className="w-full rounded-xl px-3.5 py-2.5 text-xs bg-white dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white placeholder:text-[#9A8BB0] dark:placeholder:text-[#7E6B9D] border border-[#D8C7F3] dark:border-[#4B386B] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]/40 dark:focus:ring-[#A380FE]/50 disabled:opacity-60 resize-y"
              />
            </div>

            {/* 4. Explicit Confirmation Box */}
            <div className="rounded-xl bg-[#FFF6E5] dark:bg-amber-950/35 border border-[#F4CE85] dark:border-amber-700/70 px-3.5 py-3 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-amber-300 shrink-0 mt-0.5" />
              <div className="text-xs text-[#6B4E23] dark:text-amber-100 leading-relaxed">
                <strong className="block text-[#9D661F] dark:text-amber-200">
                  Apakah Anda yakin ingin membuka kembali ticket ini?
                </strong>
                <span>
                  Setelah dikonfirmasi, status aktif WO kembali menjadi Open/In Progress dan tercatat permanen dalam histori Re-open &amp; Audit Log.
                </span>
              </div>
            </div>

            {/* Error Banner */}
            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-[#FCE9EB] dark:bg-rose-950/60 border border-[#F2BCC2] dark:border-rose-700 px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#9B2C37] dark:text-rose-200"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* 5. Action Buttons */}
          <div className="shrink-0 px-5 sm:px-6 py-3.5 bg-[#F6F1FE] dark:bg-[#160D29] border-t border-[var(--theme-primary-border)] dark:border-[#35105E] flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !validation.valid}
              className="btn-3d-crimson px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Memproses Re-open...</span>
                </>
              ) : (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Konfirmasi Re-open</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
