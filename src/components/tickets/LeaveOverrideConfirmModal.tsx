import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CalendarOff, ShieldAlert, X } from 'lucide-react';
import type { UserRole } from '../../types/index';
import type { InstallerLeaveConflictDetails } from '../../types/staffLeave';
import { useModalLayer } from '../../hooks/useModalLayer';
import { formatIndonesianDateShort, validateOverrideReason } from '../../utils/staffLeaveHelpers';

export interface LeaveOverrideConfirmModalProps {
  isOpen: boolean;
  conflict: InstallerLeaveConflictDetails | null;
  errorMessage: string;
  userRole: UserRole;
  submitting?: boolean;
  onConfirmOverride: (overrideReason: string) => Promise<void> | void;
  onClose: () => void;
}

export const LeaveOverrideConfirmModal: React.FC<LeaveOverrideConfirmModalProps> = ({
  isOpen,
  conflict,
  errorMessage,
  userRole,
  submitting = false,
  onConfirmOverride,
  onClose
}) => {
  const modalZ = useModalLayer(isOpen, { tier: 'modal', lockScroll: true });
  const [overrideReason, setOverrideReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const isSuperAdmin = userRole === 'super_admin';

  useEffect(() => {
    if (isOpen) {
      setOverrideReason('');
      setValidationError(null);
    }
  }, [isOpen, conflict?.installerId, conflict?.scheduleDate]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || submitting) return;
    const check = validateOverrideReason(overrideReason);
    if (check.valid === false) {
      setValidationError(check.error);
      return;
    }
    setValidationError(null);
    await onConfirmOverride(check.cleanReason);
  };

  return createPortal(
    <div
      style={{ zIndex: modalZ }}
      className="fixed inset-0 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mj-leave-override-title"
      data-testid="leave-override-confirm-modal"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#190C30] border border-amber-300 dark:border-amber-500/40 shadow-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--theme-border)] dark:border-[#3D1D72] bg-amber-50/90 dark:bg-amber-950/35 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0">
              <CalendarOff className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3
                id="mj-leave-override-title"
                className="text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white truncate"
              >
                Teknisi Sedang Libur / Cuti / Izin
              </h3>
              <p className="text-[11px] text-amber-700 dark:text-amber-300 truncate">
                Konflik Penjadwalan Work Order (409)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup dialog konflik libur teknisi"
            className="p-1.5 rounded-lg text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:text-[#BFB2DC] dark:hover:text-white cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-4 space-y-3.5">
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/35 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500 dark:text-rose-300" />
            <span className="leading-relaxed">
              {errorMessage ||
                'Teknisi terpilih terdaftar libur, izin, cuti, atau sakit pada tanggal jadwal Work Order ini.'}
            </span>
          </div>

          {conflict && (
            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#120826] border border-[var(--theme-border)] dark:border-[#3D1D72] text-xs">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-[var(--theme-text-muted)] dark:text-[#A99BC8]">
                  Teknisi
                </p>
                <p className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                  {conflict.installerName || conflict.installerId || '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide text-[var(--theme-text-muted)] dark:text-[#A99BC8]">
                  Status Jadwal
                </p>
                <p className="font-extrabold text-amber-600 dark:text-amber-300">
                  {conflict.leaveType || 'LIBUR'}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide text-[var(--theme-text-muted)] dark:text-[#A99BC8]">
                  Tanggal Jadwal
                </p>
                <p className="font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                  {formatIndonesianDateShort(conflict.scheduleDate)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide text-[var(--theme-text-muted)] dark:text-[#A99BC8]">
                  Work Order
                </p>
                <p className="font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">
                  {conflict.woNumber || conflict.workOrderId || '-'}
                </p>
              </div>
            </div>
          )}

          {isSuperAdmin ? (
            <div className="space-y-2 pt-1">
              <div className="px-3 py-2 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-600/40 flex items-start gap-2 text-[11px] text-violet-800 dark:text-violet-200">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-violet-600 dark:text-violet-300" />
                <span>
                  Sebagai <strong>Superadmin</strong>, Anda dapat melakukan override untuk tetap menugaskan teknisi ini. Alasan wajib diisi dan dicatat dalam audit log.
                </span>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-[#EEE5FF]">
                  Alasan Override Superadmin (min. 5 karakter)
                </span>
                <textarea
                  value={overrideReason}
                  onChange={e => {
                    setOverrideReason(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  rows={3}
                  disabled={submitting}
                  placeholder="Contoh: Kondisi darurat area, teknisi bersedia lembur / piket pengganti..."
                  className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#120826] border border-[var(--theme-border)] dark:border-[#4B2985] text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]"
                />
              </label>

              {validationError && (
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                  {validationError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="btn-3d-lilac px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || overrideReason.trim().length < 5}
                  className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Memproses Override...' : 'Override & Tetap Tugaskan'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-relaxed">
                Penugasan diblokir karena teknisi sedang tidak bertugas pada tanggal tersebut. Pilih teknisi lain yang aktif, atau hubungi <strong>Superadmin</strong> apabila dibutuhkan override darurat.
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Pilih Teknisi Lain
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>,
    document.body
  );
};
