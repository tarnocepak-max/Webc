import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, RefreshCw, UploadCloud, X } from 'lucide-react';
import { GlobalConfigConflictDetails } from '../../services/globalConfigService';
import { useModalLayerInfo } from '../../hooks/useModalLayer';
import { useDialogA11y } from '../../hooks/useDialogA11y';

interface ConfigConflictModalProps {
  conflict: GlobalConfigConflictDetails | null;
  pendingLabel?: string;
  isResolving?: boolean;
  onReloadLatest: () => Promise<void> | void;
  onForceOverwrite: () => Promise<void> | void;
  onClose: () => void;
}

export const ConfigConflictModal: React.FC<ConfigConflictModalProps> = ({
  conflict,
  pendingLabel,
  isResolving = false,
  onReloadLatest,
  onForceOverwrite,
  onClose
}) => {
  const isOpen = Boolean(conflict);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [pendingAction, setPendingAction] = useState<'reload' | 'overwrite' | null>(null);
  const busy = isResolving || pendingAction !== null;
  const { zIndex: layerZ, layerId } = useModalLayerInfo(isOpen, { tier: 'confirm' });

  useDialogA11y({
    isOpen,
    containerRef: dialogRef,
    onClose,
    canClose: !busy,
    layerId,
    trapFocus: true,
    restoreFocus: true
  });

  const handleAction = async (type: 'reload' | 'overwrite', fn: () => Promise<void> | void) => {
    if (busy) return;
    setPendingAction(type);
    try {
      await Promise.resolve(fn());
    } finally {
      setPendingAction(null);
    }
  };

  if (!conflict) return null;

  const formattedTime = conflict.updatedAt
    ? new Date(conflict.updatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Baru saja';

  const content = (
    <div
      style={{ zIndex: layerZ }}
      onClick={() => {
        if (!busy) onClose();
      }}
      className="fixed inset-0 flex items-end sm:items-center justify-center bg-[var(--theme-text-primary)]/35 dark:bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm mj-modal-backdrop-enter"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-modal-title"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden rounded-t-[24px] sm:rounded-2xl border border-[#F2CF95] bg-white/95 backdrop-blur-xl dark:backdrop-blur-none shadow-xl dark:border-amber-900/60 dark:bg-slate-900 mj-sheet-enter sm:mj-modal-enter"
      >
        <div className="px-4 pt-4 pb-3 sm:px-6 sm:pt-6 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF2D9] text-[#C88735] border border-[#F2CF95] dark:border-transparent dark:bg-amber-950/60 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 id="conflict-modal-title" className="text-base font-bold text-[var(--theme-text-primary)] dark:text-white">
                Konflik Perubahan Konfigurasi Terdeteksi
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--theme-text-secondary)] dark:text-slate-300">
                Konfigurasi <span className="font-mono font-semibold text-[var(--theme-text-primary)] dark:text-slate-100">{pendingLabel || conflict.key}</span> telah
                diperbarui oleh Super Admin lain saat Anda mengedit. Penyimpanan dibatalkan demi mencegah kehilangan data.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg w-11 h-11 min-w-[44px] min-h-[44px] sm:w-8 sm:h-8 sm:min-w-0 sm:min-h-0 flex items-center justify-center text-[var(--theme-text-muted)] hover:bg-[var(--theme-bg-secondary)] hover:text-[var(--theme-text-primary)] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed mj-focus-ring"
            aria-label="Tutup dialog konflik"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-2">
          <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface-soft)] p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-[11px] text-[var(--theme-text-muted)] dark:text-slate-400">Versi Draft Anda</span>
                <span className="font-mono font-bold tabular-nums text-[var(--theme-text-primary)] dark:text-slate-200">
                  v{conflict.expectedVersion}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[var(--theme-text-muted)] dark:text-slate-400">Versi Aktif di Database</span>
                <span className="font-mono font-bold tabular-nums text-[#C88735] dark:text-amber-400">
                  v{conflict.currentVersion}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[var(--theme-text-muted)] dark:text-slate-400">Diubah Oleh</span>
                <span className="font-medium text-[var(--theme-text-primary)] dark:text-slate-200">
                  {conflict.updatedBy || 'Super Admin lain'}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[var(--theme-text-muted)] dark:text-slate-400">Waktu Perubahan</span>
                <span className="font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-slate-200">
                  {formattedTime}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end shrink-0">
          <button
            type="button"
            disabled={busy}
            aria-busy={pendingAction === 'reload' || (isResolving && !pendingAction)}
            onClick={() => void handleAction('reload', onReloadLatest)}
            className="btn-3d-secondary min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed mj-focus-ring"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${pendingAction === 'reload' || (isResolving && !pendingAction) ? 'animate-spin' : ''}`} />
            <span>{pendingAction === 'reload' ? 'Memuat...' : `Muat Versi Terbaru (v${conflict.currentVersion})`}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            aria-busy={pendingAction === 'overwrite'}
            onClick={() => void handleAction('overwrite', onForceOverwrite)}
            className="btn-3d-primary min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed mj-focus-ring"
          >
            {pendingAction === 'overwrite' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <UploadCloud className="h-3.5 w-3.5" />
            )}
            <span>{pendingAction === 'overwrite' ? 'Menyimpan...' : 'Timpa dengan Perubahan Saya'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
