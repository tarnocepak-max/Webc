import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Edit3, ShieldCheck, UserCheck, X, FileCheck2 } from 'lucide-react';
import { DispatchApprovalWoAgentStatus, UserRole } from '../../types';
import {
  MANDATORY_REMARKS_PLACEHOLDER,
  validateMandatoryRemarks,
  WoVerificationActionType
} from '../../utils/verificationRemarksHelpers';
import { NotificationInline } from '../notification/NotificationInline';
import { RoleBadge } from '../common/Badge';
import { useModalLayer } from '../../hooks/useModalLayer';
import { useVisualViewportModal } from '../../hooks/useVisualViewportModal';

export interface WoVerificationRemarksModalProps {
  isOpen: boolean;
  onClose: () => void;
  actionType: WoVerificationActionType;
  actionLabel: string;
  woNumbers: string[];
  actorName: string;
  actorUsername?: string;
  actorRole: UserRole | string;
  initialRemarks?: string;
  woAgentStatusOptions?: {
    selected: DispatchApprovalWoAgentStatus;
    options: Array<{ value: DispatchApprovalWoAgentStatus; label: string }>;
    onChange: (status: DispatchApprovalWoAgentStatus) => void;
  };
  isSubmitting?: boolean;
  serverError?: string | null;
  onConfirm: (remarks: string) => Promise<void> | void;
}

const MODAL_META_BY_ACTION: Record<
  WoVerificationActionType,
  {
    title: string;
    badge: string;
    confirmLabel: string;
    tone: 'primary' | 'emerald' | 'amber';
  }
> = {
  VERIFIED: {
    title: 'Konfirmasi Verifikasi WO',
    badge: 'MANDATORY VERIFICATION REMARKS',
    confirmLabel: 'Konfirmasi Verifikasi',
    tone: 'primary'
  },
  APPROVED: {
    title: 'Konfirmasi Approval WO',
    badge: 'MANDATORY APPROVAL REMARKS',
    confirmLabel: 'Konfirmasi Approval',
    tone: 'emerald'
  },
  REVISION_REQUESTED: {
    title: 'Konfirmasi Permintaan Revisi WO',
    badge: 'MANDATORY REVISION REMARKS',
    confirmLabel: 'Konfirmasi Revisi',
    tone: 'amber'
  }
};

export const WoVerificationRemarksModal: React.FC<WoVerificationRemarksModalProps> = ({
  isOpen,
  onClose,
  actionType,
  actionLabel,
  woNumbers,
  actorName,
  actorUsername,
  actorRole,
  initialRemarks = '',
  woAgentStatusOptions,
  isSubmitting = false,
  serverError = null,
  onConfirm
}) => {
  const [remarks, setRemarks] = useState('');
  const [touched, setTouched] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const vvMetrics = useVisualViewportModal(isOpen, formRef);
  const layerZ = useModalLayer(isOpen, { tier: 'confirm' });

  useEffect(() => {
    if (isOpen) {
      setRemarks(initialRemarks || '');
      setTouched(false);
      setLocalError(null);
      const t = setTimeout(() => {
        textareaRef.current?.focus();
      }, 40);
      return () => clearTimeout(t);
    }
  }, [isOpen, initialRemarks, actionType]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const meta = MODAL_META_BY_ACTION[actionType] || MODAL_META_BY_ACTION.APPROVED;
  const validation = validateMandatoryRemarks(remarks);
  const cleanWoNumbers = (woNumbers || []).map(w => String(w || '').trim()).filter(Boolean);
  const isBulk = cleanWoNumbers.length > 1;
  const displayError = serverError || localError || (touched && !validation.valid ? validation.error || null : null);

  const IconComp =
    actionType === 'VERIFIED' ? ShieldCheck : actionType === 'APPROVED' ? FileCheck2 : Edit3;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setTouched(true);
    const checked = validateMandatoryRemarks(remarks);
    if (!checked.valid) {
      setLocalError(checked.error || 'Remarks wajib diisi.');
      textareaRef.current?.focus();
      return;
    }
    setLocalError(null);
    await onConfirm(checked.trimmed);
  };

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wo-verification-remarks-title"
      data-testid="wo-verification-remarks-modal"
      style={{
        zIndex: layerZ,
        ...(vvMetrics.keyboardInset > 0 ? { paddingBottom: `${vvMetrics.keyboardInset}px` } : {})
      }}
      className="fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[var(--theme-text-primary)]/40 dark:bg-black/75 backdrop-blur-[4px] animate-in fade-in duration-150"
    >
      <div className="absolute inset-0" onClick={() => !isSubmitting && onClose()} />

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        style={vvMetrics.isKeyboardOpen ? { maxHeight: `${Math.max(280, vvMetrics.viewportHeight - 12)}px` } : undefined}
        className="mj-sheet-enter mj-notif-glass-panel relative z-10 w-full sm:max-w-lg max-h-[92dvh] rounded-t-[22px] sm:rounded-[22px] flex flex-col overflow-hidden"
      >
        {/* Mobile Handle */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-[var(--theme-border-strong)] dark:bg-[#5424A8]" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 bg-white/85 dark:bg-[#190C30]/85 border-b border-[var(--theme-border)] dark:border-[#3D1D72] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0 border ${
                meta.tone === 'emerald'
                  ? 'bg-[#E4F5EC] dark:bg-emerald-950/75 border-[#B7E4CC] dark:border-emerald-500/40 text-[#218A63] dark:text-emerald-300'
                  : meta.tone === 'amber'
                  ? 'bg-[#FFF2D9] dark:bg-amber-950/75 border-[#F4D392] dark:border-amber-500/40 text-[#C88735] dark:text-amber-300'
                  : 'bg-[var(--theme-secondary-soft)] dark:bg-[#341668] border-[var(--theme-border)] dark:border-[#8648F5]/55 text-[var(--theme-primary-deep)] dark:text-[#DEC8FF]'
              }`}
            >
              <IconComp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider block ${
                  meta.tone === 'emerald'
                    ? 'text-[#218A63] dark:text-emerald-300'
                    : meta.tone === 'amber'
                    ? 'text-[#C88735] dark:text-amber-300'
                    : 'text-[var(--theme-primary)] dark:text-[#C9A8FF]'
                }`}
              >
                {meta.badge}
              </span>
              <h3
                id="wo-verification-remarks-title"
                className="font-display font-extrabold text-[17px] text-[var(--theme-text-primary)] dark:text-white leading-snug mt-0.5"
              >
                {meta.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="mj-notif-btn-3d-soft min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 sm:min-w-[36px] sm:min-h-[36px] rounded-[11px] flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Tutup dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* Operational Metadata Summary */}
          <div className="rounded-2xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3D1D72] p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                  WO Number {isBulk ? `(${cleanWoNumbers.length} Tiket)` : ''}
                </div>
                {cleanWoNumbers.length <= 1 ? (
                  <div className="font-mono font-extrabold text-sm text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] mt-0.5 tabular-nums">
                    {cleanWoNumbers[0] || '-'}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 mt-1 max-h-20 overflow-y-auto">
                    {cleanWoNumbers.map((wo, idx) => (
                      <span
                        key={`${wo}_${idx}`}
                        className="px-2 py-0.5 rounded-md font-mono text-[11px] font-bold bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] text-[var(--theme-primary-deep)] dark:text-[#E9D5FF] border border-[var(--theme-primary-border)] dark:border-[#5B289B]/50"
                      >
                        {wo}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="text-left sm:text-right">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                  Tindakan
                </div>
                <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                  {actionLabel}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <UserCheck className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                <span>Pelaksana:</span>
                <strong className="text-[var(--theme-text-primary)] dark:text-white">{actorName || '-'}</strong>
                {actorUsername && (
                  <span className="font-mono text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                    @{actorUsername}
                  </span>
                )}
              </div>
              <RoleBadge role={actorRole} size="xs" />
            </div>
          </div>

          {/* Optional WO Agent Outcome Selector for Approval */}
          {woAgentStatusOptions && (
            <div>
              <label
                htmlFor="remarks-modal-wo-agent-status"
                className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mb-1.5"
              >
                Final Status WO Agent (Ticket → Closed)
              </label>
              <select
                id="remarks-modal-wo-agent-status"
                value={woAgentStatusOptions.selected}
                disabled={isSubmitting}
                onChange={e =>
                  woAgentStatusOptions.onChange(e.target.value as DispatchApprovalWoAgentStatus)
                }
                className="tactile-debossed-input w-full min-h-[42px] px-3 py-2 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#58149C]"
              >
                {woAgentStatusOptions.options.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Mandatory Remarks Input */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="wo-verification-remarks-textarea"
                className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]"
              >
                Remarks <span className="text-[#D45B66] dark:text-[#FB7185]">*</span>
              </label>
              <span className="text-[10.5px] font-mono tabular-nums text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                {validation.trimmed.length} karakter
              </span>
            </div>
            <textarea
              id="wo-verification-remarks-textarea"
              ref={textareaRef}
              rows={3}
              required
              disabled={isSubmitting}
              value={remarks}
              onChange={e => {
                setRemarks(e.target.value);
                if (!touched) setTouched(true);
                if (localError) setLocalError(null);
              }}
              onBlur={() => setTouched(true)}
              placeholder={MANDATORY_REMARKS_PLACEHOLDER}
              className="tactile-debossed-input w-full rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] p-3 text-[12.5px] text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#58149C]"
            />
            <p className="mt-1.5 text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
              Keterangan ini wajib diisi dan akan dicatat permanen pada History Report &amp; Audit Trail.
            </p>
          </div>

          {displayError && <NotificationInline variant="error" message={displayError} />}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] bg-[var(--theme-surface-soft)] dark:bg-[#140929] border-t border-[var(--theme-border)] dark:border-[#3D1D72] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="mj-notif-btn-3d-soft px-4 py-2.5 min-h-[44px] rounded-[14px] font-bold text-[13px] cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>

          <button
            type="submit"
            disabled={isSubmitting || !validation.valid}
            data-testid="wo-verification-remarks-submit"
            className={`px-5 py-2.5 min-h-[44px] rounded-[14px] font-extrabold text-[13px] text-white flex items-center justify-center gap-2 cursor-pointer transition-all active:translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed ${
              meta.tone === 'emerald'
                ? 'bg-gradient-to-b from-[#2CA878] to-[#218A63] dark:from-emerald-500 dark:to-emerald-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#176447] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_4px_0_#065F46]'
                : meta.tone === 'amber'
                ? 'bg-gradient-to-b from-[#DA9A46] to-[#C88735] dark:from-amber-500 dark:to-amber-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#9D661F] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_4px_0_#92400E]'
                : 'mj-notif-btn-3d'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isSubmitting ? 'Memproses...' : meta.confirmLabel}</span>
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
