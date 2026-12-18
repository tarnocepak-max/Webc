import React from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CalendarOff,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  User as UserIcon
} from 'lucide-react';
import type {
  ActiveLeaveAccessInfo,
  MyProfileSubTab,
  StaffLeaveAccessVerificationError
} from '../../types/staffLeave';

const LEAVE_TYPE_DISPLAY: Record<string, { label: string; headline: string; badgeClass: string }> = {
  CUTI: {
    label: 'CUTI',
    headline: 'AKUN DALAM STATUS CUTI',
    badgeClass: 'bg-purple-500/20 text-purple-200 border-purple-400/40'
  },
  SAKIT: {
    label: 'SAKIT',
    headline: 'AKUN DALAM STATUS SAKIT',
    badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/40'
  },
  IZIN: {
    label: 'IZIN',
    headline: 'AKUN DALAM STATUS IZIN',
    badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40'
  },
  LIBUR: {
    label: 'LIBUR',
    headline: 'AKUN DALAM STATUS LIBUR',
    badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/40'
  }
};

function formatIndonesianDate(isoDate?: string | null): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '-';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return isoDate;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(dt);
}

export interface LeaveRestrictedBannerProps {
  activeLeave: ActiveLeaveAccessInfo | null;
  userRole: string;
  activeSubTab: MyProfileSubTab;
  onSelectSubTab: (subTab: MyProfileSubTab) => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  onRefreshStatus?: () => void;
  isRefreshing?: boolean;
}

export const LeaveRestrictedBanner: React.FC<LeaveRestrictedBannerProps> = ({
  activeLeave,
  userRole,
  activeSubTab,
  onSelectSubTab,
  onOpenChangePassword,
  onLogout,
  onRefreshStatus,
  isRefreshing = false
}) => {
  const leaveType = String(activeLeave?.leaveType || 'IZIN').toUpperCase();
  const meta = LEAVE_TYPE_DISPLAY[leaveType] || LEAVE_TYPE_DISPLAY.IZIN;
  const startLabel = formatIndonesianDate(activeLeave?.startDate || activeLeave?.scheduleDate);
  const endLabel = formatIndonesianDate(activeLeave?.endDate || activeLeave?.scheduleDate);
  const isSingleDay =
    (activeLeave?.startDate || activeLeave?.scheduleDate) ===
    (activeLeave?.endDate || activeLeave?.scheduleDate);
  const totalDays = Math.max(1, Number(activeLeave?.totalActiveDays || 1));
  const roleLabel = userRole === 'dispatch' ? 'Dispatch' : 'Installer';

  return (
    <section
      data-testid="leave-restricted-banner"
      data-leave-type={meta.label}
      className="mb-5 rounded-2xl border border-[#A380FE]/35 bg-[#1E1238]/92 dark:bg-[#1E1238]/92 text-white shadow-[0_14px_40px_rgba(14,7,30,0.45)] backdrop-blur-xl overflow-hidden"
    >
      <div className="px-4 py-4 sm:px-6 sm:py-5 bg-gradient-to-r from-[#2D1856]/95 via-[#1E1238]/95 to-[#251348]/95">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#3D216E] border border-[#A380FE]/40 flex items-center justify-center shrink-0 text-[#DAB9FF] shadow-inner">
              <CalendarOff className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white">
                  {meta.headline}
                </h2>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wider uppercase ${meta.badgeClass}`}
                >
                  {meta.label} · APPROVED
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-[#D7C8F5] leading-relaxed max-w-3xl">
                Anda sedang menjalani jadwal <span className="font-bold text-white">{meta.label}</span> yang telah
                disetujui. Akun {roleLabel} Anda tetap aktif, tetapi absensi/check-in, GPS operasional, Work Order,
                monitoring, dan akses operasional sementara dinonaktifkan sampai periode berakhir. Anda tetap dapat
                mengakses profil, jadwal pribadi, riwayat cuti/izin, notifikasi pribadi, dan pengaturan akun.
              </p>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1 text-[11px] sm:text-xs text-[#E9D5FF]">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-[#A380FE] shrink-0" />
                  <span className="text-[#BCA8E6]">Periode:</span>
                  <span className="font-bold text-white">
                    {isSingleDay ? startLabel : `${startLabel} – ${endLabel}`}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[#BCA8E6]">Durasi:</span>
                  <span className="font-bold text-white tabular-nums">{totalDays} hari</span>
                </span>
                {activeLeave?.notes && (
                  <span className="inline-flex items-center gap-1.5 truncate max-w-md">
                    <span className="text-[#BCA8E6]">Catatan:</span>
                    <span className="font-medium text-white truncate">{activeLeave.notes}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 lg:justify-end">
            <button
              type="button"
              onClick={() => onSelectSubTab('akun')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer border ${
                activeSubTab === 'akun'
                  ? 'bg-[#6F38C5] border-[#A380FE]/60 text-white'
                  : 'bg-white/[0.06] border-white/15 text-[#E9D5FF] hover:bg-white/[0.12]'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span>Profil &amp; Akun</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectSubTab('cuti_izin')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer border ${
                activeSubTab === 'cuti_izin'
                  ? 'bg-[#6F38C5] border-[#A380FE]/60 text-white'
                  : 'bg-white/[0.06] border-white/15 text-[#E9D5FF] hover:bg-white/[0.12]'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Jadwal &amp; Cuti Saya</span>
            </button>
            <button
              type="button"
              onClick={onOpenChangePassword}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white/[0.06] border border-white/15 text-[#E9D5FF] hover:bg-white/[0.12] transition-colors cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Ganti Password</span>
            </button>
            {onRefreshStatus && (
              <button
                type="button"
                onClick={onRefreshStatus}
                disabled={isRefreshing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white/[0.06] border border-white/15 text-[#E9D5FF] hover:bg-white/[0.12] transition-colors cursor-pointer disabled:opacity-50"
                title="Periksa kembali status jadwal izin/libur"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Cek Status</span>
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-500/15 border border-rose-400/35 text-rose-200 hover:bg-rose-500/25 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

export interface LeaveVerificationErrorViewProps {
  error: StaffLeaveAccessVerificationError;
  userName?: string;
  onRetry: () => void;
  onLogout: () => void;
  isRetrying?: boolean;
}

export const LeaveVerificationErrorView: React.FC<LeaveVerificationErrorViewProps> = ({
  error,
  userName,
  onRetry,
  onLogout,
  isRetrying = false
}) => {
  return (
    <div className="min-h-dvh bg-[#160D29] text-white flex items-center justify-center p-4 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top,_rgba(111,56,197,0.28),_transparent_55%)]"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="mj-leave-verification-error-title"
        data-testid="leave-verification-error-view"
        className="relative z-10 w-full max-w-md rounded-2xl bg-[#1E1238]/95 border border-amber-400/45 shadow-2xl backdrop-blur-xl p-6 space-y-4 text-center"
      >
        <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center mx-auto">
          {error.schemaMissing ? <AlertTriangle className="w-6 h-6" /> : <ShieldAlert className="w-6 h-6" />}
        </div>

        <div className="space-y-1.5">
          <h2 id="mj-leave-verification-error-title" className="text-base font-extrabold text-white">
            Verifikasi Status Jadwal Tidak Tersedia
          </h2>
          <p className="text-xs text-[#D7C8F5] leading-relaxed">
            {error.message ||
              'Sistem sementara tidak dapat memverifikasi status jadwal izin/libur Anda. Demi keamanan, akses operasional ditahan sampai koneksi pulih.'}
          </p>
          <p className="text-[11px] text-[#BCA8E6]">
            {userName ? `Akun ${userName} tetap aktif dan tidak terkunci. ` : 'Akun Anda tetap aktif dan tidak terkunci. '}
            Silakan coba beberapa saat lagi atau hubungi Super Admin jika gangguan berlanjut.
          </p>
        </div>

        <div className="rounded-xl bg-black/25 border border-white/10 px-3 py-2 text-[11px] font-mono text-amber-200/90">
          Kode: {error.code || 'STAFF_LEAVE_STATUS_UNAVAILABLE'}
        </div>

        <div className="flex items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-white/[0.08] border border-white/15 text-[#E9D5FF] hover:bg-white/[0.15] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
          <button
            type="button"
            disabled={isRetrying}
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#6F38C5] hover:bg-[#7E46D4] border border-[#A380FE]/50 text-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
            <span>{isRetrying ? 'Memeriksa...' : 'Coba Lagi'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
