import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  LocateFixed,
  LogOut,
  MapPinOff,
  Radio,
  RefreshCw,
  ShieldAlert,
  X
} from 'lucide-react';
import { useModalLayerInfo } from '../../hooks/useModalLayer';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import type { InstallerGpsFailureState } from '../../context/AppContext';

interface InstallerGpsFailureDialogProps {
  failure: InstallerGpsFailureState | null;
  isRetrying: boolean;
  onRetry: () => void;
  onLogout: () => void;
  onDismiss: () => void;
}

export const InstallerGpsFailureDialog: React.FC<InstallerGpsFailureDialogProps> = ({
  failure,
  isRetrying,
  onRetry,
  onLogout,
  onDismiss
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const isOpen = Boolean(failure?.isDialogOpen);
  const { zIndex, layerId } = useModalLayerInfo(isOpen, {
    tier: 'critical',
    lockScroll: true
  });

  useDialogA11y({
    isOpen,
    containerRef: dialogRef,
    onClose: onDismiss,
    canClose: !isRetrying,
    layerId,
    trapFocus: true,
    restoreFocus: true
  });

  if (!isOpen || !failure) return null;

  const isPermissionDenied =
    failure.locationStatus === 'Permission Denied' ||
    failure.reason === 'GPS_PERMISSION_DENIED' ||
    failure.reason === 'PERMISSION_DENIED';
  const isNoSignal = failure.locationStatus === 'No Signal' || failure.reason === 'GPS_TIMEOUT';

  const statusBadgeLabel =
    failure.locationStatus === 'Permission Denied'
      ? 'Permission Denied'
      : failure.locationStatus === 'No Signal'
      ? 'No Signal'
      : failure.locationStatus === 'GPS Disabled'
      ? 'GPS Disabled'
      : 'Waiting for GPS';

  const modalNode = (
    <div
      role="presentation"
      style={{ zIndex }}
      className="fixed inset-0 flex items-center justify-center bg-[#0B041B]/75 backdrop-blur-sm p-4 animate-in fade-in duration-150"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="installer-gps-failure-title"
        aria-describedby="installer-gps-failure-desc"
        data-testid="installer-gps-failure-dialog"
        onClick={e => e.stopPropagation()}
        className="relative w-full max-w-md rounded-2xl bg-white/95 dark:bg-[#160D29]/95 border border-amber-300/70 dark:border-amber-400/30 shadow-[0_24px_60px_-12px_rgba(113,53,181,0.3)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.65)] backdrop-blur-2xl overflow-hidden animate-in zoom-in-95 duration-150"
      >
        <div className="h-1 w-full bg-gradient-to-r from-amber-500 via-[#7135B5] to-rose-500" />

        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/35 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                {isPermissionDenied ? (
                  <ShieldAlert className="w-5 h-5" />
                ) : isNoSignal ? (
                  <Radio className="w-5 h-5" />
                ) : (
                  <MapPinOff className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[10px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span data-testid="installer-gps-failure-status">{statusBadgeLabel}</span>
                </div>
                <h2
                  id="installer-gps-failure-title"
                  className="mt-1.5 font-display font-bold text-base text-[#1E1B3A] dark:text-white leading-snug"
                >
                  Koneksi GPS Installer Diperlukan
                </h2>
              </div>
            </div>

            <button
              type="button"
              disabled={isRetrying}
              onClick={onDismiss}
              aria-label="Tutup dialog dan lanjut baca WO hari ini"
              className="min-w-[36px] min-h-[36px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.08] text-[var(--theme-text-secondary)] dark:text-white/60 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 mj-focus-ring"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            id="installer-gps-failure-desc"
            className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-500/30 p-3.5 space-y-1.5 text-xs text-amber-950 dark:text-amber-100"
          >
            <p className="font-semibold leading-relaxed">{failure.errorMessage}</p>
            {failure.actionHint && (
              <p className="text-[11px] text-amber-800/90 dark:text-amber-200/80 leading-relaxed">
                {failure.actionHint}
              </p>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--theme-text-secondary)] dark:text-[#CFC2E8]">
            Sesi login Anda tetap aktif dan aman. Anda tetap dapat membaca Work Order hari ini (WIB),
            namun aksi operasional lapangan (Check-In, Foto, Progress Report, Kendala, dan kirim LiveChat)
            memerlukan verifikasi GPS aktif.
          </p>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              data-testid="installer-gps-logout-btn"
              disabled={isRetrying}
              onClick={onLogout}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-xs font-bold text-rose-700 dark:text-rose-200 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors mj-focus-ring"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Logout</span>
            </button>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                data-testid="installer-gps-continue-readonly-btn"
                disabled={isRetrying}
                onClick={onDismiss}
                className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--theme-border-strong)] dark:border-white/[0.16] bg-[var(--theme-surface-soft)] dark:bg-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.12] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white/90 cursor-pointer disabled:opacity-50 transition-colors mj-focus-ring"
              >
                Lihat WO Hari Ini
              </button>

              <button
                type="button"
                data-testid="installer-gps-retry-btn"
                aria-busy={isRetrying}
                disabled={isRetrying}
                onClick={onRetry}
                className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[#7C3AED] via-[#6D28D9] to-[#4F46E5] hover:brightness-110 border border-purple-300/40 shadow-[0_3px_0_#4C1D95,0_8px_18px_-4px_rgba(109,40,217,0.45)] inline-flex items-center justify-center gap-2 cursor-pointer active:translate-y-0.5 transition-all disabled:opacity-65 disabled:cursor-wait mj-focus-ring"
              >
                {isRetrying ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    <span>Menghubungkan GPS...</span>
                  </>
                ) : (
                  <>
                    <LocateFixed className="w-4 h-4 shrink-0" />
                    <span>Retry GPS</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
