import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../context/AppContext';
import {
  ShieldAlert,
  AlertTriangle,
  Trash2,
  Archive,
  X,
  Lock,
  Loader2
} from 'lucide-react';
import { useVisualViewportModal } from '../../hooks/useVisualViewportModal';
import { useModalLayerInfo } from '../../hooks/useModalLayer';
import { useDialogA11y } from '../../hooks/useDialogA11y';

export type DeleteTargetType = 'customer' | 'user';

interface SuperAdminDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetType: DeleteTargetType;
  targetId: string;
  targetLabel: string;
  targetDetails?: { label: string; value: string }[];
  onSuccess?: () => void;
}

export const SuperAdminDeleteModal: React.FC<SuperAdminDeleteModalProps> = ({
  isOpen,
  onClose,
  targetType,
  targetId,
  targetLabel,
  targetDetails = [],
  onSuccess
}) => {
  const { currentUser, deleteCustomerData, deleteUser } = useApp();

  const titleId = useId();
  const [deleteMode, setDeleteMode] = useState<'soft' | 'permanent'>('soft');
  const [reason, setReason] = useState('');
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const vv = useVisualViewportModal(isOpen, dialogRef);
  const { zIndex: layerZ, layerId } = useModalLayerInfo(isOpen, { tier: 'confirm' });

  useDialogA11y({
    isOpen,
    containerRef: dialogRef,
    onClose,
    canClose: !isSubmitting,
    layerId,
    trapFocus: true,
    restoreFocus: true
  });

  useEffect(() => {
    if (!isOpen) {
      setDeleteMode('soft');
      setReason('');
      setConfirmPhrase('');
      setError(null);
      return;
    }
    setError(null);
    setConfirmPhrase('');
  }, [isOpen, targetId, targetType]);

  if (!isOpen) return null;

  const isSuperAdmin = currentUser.role === 'super_admin';
  const REQUIRED_PHRASE = deleteMode === 'permanent' ? 'HAPUS PERMANEN' : 'HAPUS';

  const handleExecuteDelete = async () => {
    if (isSubmitting) return;
    setError(null);

    if (!isSuperAdmin) {
      setError('Akses ditolak: Hanya peran Super Admin yang memiliki wewenang mengelola data akun.');
      return;
    }

    if (!reason.trim() || reason.trim().length < 5) {
      setError('Alasan penghapusan wajib diisi minimal 5 karakter.');
      return;
    }

    if (confirmPhrase.trim().toUpperCase() !== REQUIRED_PHRASE) {
      setError(`Ketik frase konfirmasi "${REQUIRED_PHRASE}" dengan benar untuk melanjutkan.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const permanent = deleteMode === 'permanent';
      let res: { success: boolean; error?: string } = { success: false };

      if (targetType === 'customer') {
        res = await deleteCustomerData(targetId, reason.trim());
      } else if (targetType === 'user') {
        res = await deleteUser(targetId, reason.trim(), permanent);
      }

      if (res.success) {
        onSuccess?.();
        onClose();
      } else {
        setError(res.error || 'Gagal menghapus data.');
      }
    } catch (err: any) {
      setError(err?.message || 'Gagal menghapus data.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getTargetTitle = () => {
    switch (targetType) {
      case 'customer':
        return 'Data Pelanggan';
      case 'user':
        return 'Akun Pengguna';
    }
  };

  const modalContent = (
    <div
      style={{
        zIndex: layerZ,
        ...(vv.keyboardInset > 0 ? { paddingBottom: `${vv.keyboardInset}px` } : {})
      }}
      className="fixed inset-0 flex items-end sm:items-center justify-center bg-[var(--theme-text-primary)]/40 dark:bg-slate-950/70 p-0 sm:p-4 backdrop-blur-sm mj-modal-backdrop-enter"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={e => e.stopPropagation()}
        style={vv.isKeyboardOpen ? { maxHeight: `${Math.max(280, vv.viewportHeight - 16)}px` } : undefined}
        className="bg-white/95 backdrop-blur-xl dark:backdrop-blur-none dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl shadow-2xl border border-[#F3C5CA] dark:border-rose-900/80 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden mj-sheet-enter sm:mj-modal-enter"
      >
        {/* Header with Security Badge */}
        <div className="px-4 sm:px-5 py-4 bg-[#FCE9EB]/85 dark:bg-rose-950/60 border-b border-[#F3C5CA] dark:border-rose-900/60 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#D45B66] dark:bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#F9D9DD] dark:bg-rose-900 text-[#9B2C37] dark:text-rose-200">
                  Super Admin Guard
                </span>
                <span className="text-xs text-[#D45B66] dark:text-rose-400 font-medium">
                  Protokol Keamanan Ketat
                </span>
              </div>
              <h3 id={titleId} className="font-bold text-[var(--theme-text-primary)] dark:text-white text-sm sm:text-base mt-0.5 leading-snug break-normal [overflow-wrap:anywhere]">
                Konfirmasi Penghapusan {getTargetTitle()}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup"
            className="w-11 h-11 min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 sm:min-w-0 sm:min-h-0 flex items-center justify-center text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:text-slate-400 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed mj-focus-ring"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-4 sm:p-5 space-y-4 text-xs flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {!isSuperAdmin ? (
            <div className="p-4 rounded-xl bg-[#FCE9EB] dark:bg-rose-950/80 border border-[#F3C5CA] dark:border-rose-800 text-[#9B2C37] dark:text-rose-200 space-y-2">
              <div className="font-bold flex items-center gap-1.5">
                <Lock className="w-4 h-4" />
                <span>Akses Penghapusan Ditolak</span>
              </div>
              <p className="text-[11.5px] leading-relaxed">
                Akun Anda ({currentUser.name} — role <span className="capitalize font-semibold">{currentUser.role}</span>) tidak memiliki wewenang untuk menghapus data atau akun. Berdasarkan Konstitusi Keamanan MoraJaws, hak hapus data dibatasi secara mutlak hanya untuk <strong>Super Admin</strong>.
              </p>
            </div>
          ) : (
            <>
              {/* Target Details Card */}
              <div className="p-3 bg-[var(--theme-surface-soft)] dark:bg-slate-800/80 rounded-xl border border-[var(--theme-border)] dark:border-slate-700 space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-slate-500 uppercase tracking-wider">
                  Target yang akan dihapus:
                </div>
                <div className="font-bold font-mono text-sm text-[var(--theme-text-primary)] dark:text-white">
                  {targetLabel}
                </div>
                {targetDetails.length > 0 && (
                  <div className="pt-2 border-t border-[var(--theme-border)] dark:border-slate-700/80 grid grid-cols-2 gap-2 text-[11px]">
                    {targetDetails.map((d, i) => (
                      <div key={i}>
                        <span className="text-[var(--theme-text-muted)] dark:text-slate-400">{d.label}:</span>{' '}
                        <span className="font-semibold text-[var(--theme-text-primary)] dark:text-slate-300">{d.value}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Mode Selection: Soft Delete vs Permanent */}
              <div>
                <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-slate-200 mb-1.5">
                  Metode Penghapusan:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    aria-pressed={deleteMode === 'soft'}
                    onClick={() => setDeleteMode('soft')}
                    className={`p-2.5 rounded-xl border text-left flex items-start gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mj-focus-ring ${
                      deleteMode === 'soft'
                        ? 'border-[var(--theme-primary)] dark:border-indigo-600 bg-[var(--theme-primary-softer)] dark:bg-indigo-950/50 text-[var(--theme-primary-deep)] dark:text-indigo-200 ring-2 ring-[var(--theme-primary)]/25 dark:ring-indigo-500/30'
                        : 'border-[var(--theme-border)] dark:border-slate-700 hover:bg-[var(--theme-surface-soft)] dark:hover:bg-slate-800 text-[var(--theme-text-secondary)] dark:text-slate-300'
                    }`}
                  >
                    <Archive className="w-4 h-4 text-[var(--theme-primary)] dark:text-indigo-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-bold">Soft Delete (Direkomendasikan)</div>
                      <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-slate-400">
                        Data diarsipkan & disembunyikan. Riwayat dan jejak audit tetap utuh untuk audit berkala.
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    aria-pressed={deleteMode === 'permanent'}
                    onClick={() => setDeleteMode('permanent')}
                    className={`p-2.5 rounded-xl border text-left flex items-start gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mj-focus-ring ${
                      deleteMode === 'permanent'
                        ? 'border-[#D45B66] dark:border-rose-600 bg-[#FCE9EB] dark:bg-rose-950/50 text-[#9B2C37] dark:text-rose-200 ring-2 ring-[#D45B66]/25 dark:ring-rose-500/30'
                        : 'border-[var(--theme-border)] dark:border-slate-700 hover:bg-[var(--theme-surface-soft)] dark:hover:bg-slate-800 text-[var(--theme-text-secondary)] dark:text-slate-300'
                    }`}
                  >
                    <Trash2 className="w-4 h-4 text-[#D45B66] dark:text-rose-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-bold">Permanent Delete</div>
                      <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-slate-400">
                        Data dihapus dari database. Wajib menyertakan alasan formal & jejak audit tetap dicatat.
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Mandatory Reason */}
              <div>
                <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-slate-200 mb-1">
                  Alasan Penghapusan (Wajib diisi untuk Audit Log) <span className="text-[#D45B66] dark:text-rose-500">*</span>:
                </label>
                <textarea
                  rows={2}
                  required
                  placeholder="Jelaskan alasan penghapusan (misal: Duplikasi WO terkonfirmasi saat import, pembatalan pelanggan resmi)..."
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--theme-border)] dark:border-slate-700 bg-[var(--theme-surface-soft)] dark:bg-slate-800 text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D45B66]/35 dark:focus:ring-rose-500 text-xs"
                />
              </div>

              {/* Explicit Confirmation Input */}
              <div>
                <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-slate-200 mb-1">
                  Ketik <strong className="font-mono text-[#D45B66] dark:text-rose-400">{REQUIRED_PHRASE}</strong> untuk konfirmasi:
                </label>
                <input
                  type="text"
                  placeholder={`Ketik "${REQUIRED_PHRASE}" di sini...`}
                  value={confirmPhrase}
                  onChange={e => setConfirmPhrase(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--theme-border)] dark:border-slate-700 bg-[var(--theme-surface-soft)] dark:bg-slate-800 text-[var(--theme-text-primary)] dark:text-white font-mono uppercase text-xs focus:outline-none focus:ring-2 focus:ring-[#D45B66]/35 dark:focus:ring-rose-500"
                />
              </div>

              {error && (
                <div role="alert" className="p-2.5 rounded-xl bg-[#FCE9EB] dark:bg-rose-950/60 border border-[#F3C5CA] dark:border-rose-900 text-[#9B2C37] dark:text-rose-300 font-medium text-xs flex items-center gap-2 mj-expand-reveal">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] bg-[var(--theme-bg-secondary)]/85 dark:bg-slate-800/60 border-t border-[var(--theme-border)] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-slate-400 font-medium">
            Operator: <span className="font-semibold text-[var(--theme-text-primary)] dark:text-slate-300">{currentUser.name}</span>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:ml-auto w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="btn-3d-secondary px-3.5 py-2 min-h-[44px] sm:min-h-0 rounded-xl text-xs font-semibold cursor-pointer justify-center"
            >
              Batal
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={handleExecuteDelete}
                aria-busy={isSubmitting}
                disabled={isSubmitting || confirmPhrase.trim().toUpperCase() !== REQUIRED_PHRASE || !reason.trim()}
                className="btn-3d-danger px-4 py-2 min-h-[44px] sm:min-h-0 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed mj-focus-ring"
              >
                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>{isSubmitting ? 'Memproses...' : deleteMode === 'permanent' ? 'Hapus Permanen' : 'Eksekusi Soft Delete'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
