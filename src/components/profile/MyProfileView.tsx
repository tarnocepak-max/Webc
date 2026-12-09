import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarOff,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  AlertTriangle,
  BarChart3,
  Send,
  XCircle
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import { RoleBadge } from '../common/Badge';
import {
  cancelLeaveRequest,
  createLeaveRequest,
  getMyLeaveSummary,
  getStaffProfileSummary,
  previewCutiDeduction,
  StaffLeaveApiError,
  updateStaffProfile
} from '../../services/staffLeaveClient';
import {
  calculatePreviewCutiDays,
  formatIndonesianDateShort,
  getTodayWibDateClient,
  validateProfileAccountForm
} from '../../utils/staffLeaveHelpers';
import { PersonalRosterStrip } from '../leave/PersonalRosterStrip';
import type {
  CutiDeductionBreakdown,
  LeaveRequestStatus,
  LeaveType,
  MyProfileSubTab,
  StaffLeaveMySummaryResponse,
  StaffProfileSummaryResponse
} from '../../types/staffLeave';

interface MyProfileViewProps {
  initialSubTab?: MyProfileSubTab;
  onSubTabChange?: (tab: MyProfileSubTab) => void;
}

const LEAVE_TYPE_OPTIONS: Array<{ value: LeaveType; label: string; desc: string }> = [
  { value: 'LIBUR', label: 'Libur (Non-Kuota)', desc: 'Hari libur reguler, tidak memotong kuota cuti' },
  { value: 'IZIN', label: 'Izin (Non-Kuota)', desc: 'Keperluan pribadi mendesak, tidak memotong kuota' },
  { value: 'CUTI', label: 'Cuti Tahunan', desc: 'Memotong sisa jatah cuti tahunan aktif' },
  { value: 'SAKIT', label: 'Sakit (Non-Kuota)', desc: 'Berhalangan karena sakit, tidak memotong kuota' }
];

const STATUS_TEXT: Record<LeaveRequestStatus, { label: string; cls: string }> = {
  PENDING: { label: 'Menunggu Persetujuan', cls: 'text-amber-600 dark:text-amber-300' },
  APPROVED: { label: 'Disetujui', cls: 'text-emerald-600 dark:text-emerald-300' },
  REJECTED: { label: 'Ditolak', cls: 'text-rose-600 dark:text-rose-300' },
  CANCELLED: { label: 'Dibatalkan', cls: 'text-slate-500 dark:text-slate-400' }
};

export const MyProfileView: React.FC<MyProfileViewProps> = ({
  initialSubTab = 'akun',
  onSubTabChange
}) => {
  const {
    currentUser,
    todayWIB,
    setIsChangePasswordModalOpen,
    applyRotatedPasswordSession
  } = useApp();
  const { toast } = useToast();

  const [activeSubTab, setActiveSubTab] = useState<MyProfileSubTab>(initialSubTab);

  useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab]);

  const handleSelectSubTab = (tab: MyProfileSubTab) => {
    setActiveSubTab(tab);
    onSubTabChange?.(tab);
  };

  // ---------------------------------------------------------------------------
  // TAB 1: AKUN
  // ---------------------------------------------------------------------------
  const [name, setName] = useState(currentUser?.name || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [username, setUsername] = useState(currentUser?.username || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountSuccess, setAccountSuccess] = useState<string | null>(null);

  useEffect(() => {
    setName(currentUser?.name || '');
    setPhone(currentUser?.phone || '');
    setEmail(currentUser?.email || '');
    setUsername(currentUser?.username || '');
  }, [currentUser?.id, currentUser?.name, currentUser?.phone, currentUser?.email, currentUser?.username]);

  const hasAccountChanges = useMemo(() => {
    return (
      name.trim() !== String(currentUser?.name || '').trim() ||
      phone.trim() !== String(currentUser?.phone || '').trim() ||
      email.trim().toLowerCase() !== String(currentUser?.email || '').trim().toLowerCase() ||
      username.trim() !== String(currentUser?.username || '').trim()
    );
  }, [name, phone, email, username, currentUser]);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountError(null);
    setAccountSuccess(null);

    const validation = validateProfileAccountForm({
      name,
      phone,
      email,
      username,
      currentPassword
    });
    if (validation.valid === false) {
      setAccountError(validation.error);
      return;
    }

    setSavingAccount(true);
    try {
      const res = await updateStaffProfile({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim().toLowerCase(),
        username: username.trim(),
        currentPassword
      });

      await applyRotatedPasswordSession({
        user: res.user,
        token: res.token,
        accessToken: res.tokens?.accessToken,
        refreshToken: res.tokens?.refreshToken
      });

      setCurrentPassword('');
      const msg = res.identityChanged
        ? 'Profil akun & kredensial login berhasil diperbarui.'
        : 'Data profil akun berhasil diperbarui.';
      setAccountSuccess(msg);
      toast.success(msg, 'Profil Diperbarui');
    } catch (err: any) {
      const msg = err?.message || 'Gagal memperbarui profil akun.';
      setAccountError(msg);
      toast.error(msg, 'Gagal Menyimpan Profil');
    } finally {
      setSavingAccount(false);
    }
  };

  // ---------------------------------------------------------------------------
  // TAB 3: STATISTIK
  // ---------------------------------------------------------------------------
  const [summaryData, setSummaryData] = useState<StaffProfileSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const loadProfileSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const data = await getStaffProfileSummary();
      setSummaryData(data);
    } catch (err: any) {
      setSummaryError(err?.message || 'Gagal memuat statistik profil.');
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSubTab === 'statistik' && !summaryData && !summaryLoading) {
      void loadProfileSummary();
    }
  }, [activeSubTab, summaryData, summaryLoading, loadProfileSummary]);

  // ---------------------------------------------------------------------------
  // TAB 4: CUTI & IZIN SAYA
  // ---------------------------------------------------------------------------
  const defaultDate = useMemo(() => todayWIB || getTodayWibDateClient(), [todayWIB]);
  const [myLeaveData, setMyLeaveData] = useState<StaffLeaveMySummaryResponse | null>(null);
  const [leaveLoading, setLeaveLoading] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaveSchemaMissing, setLeaveSchemaMissing] = useState(false);

  const [leaveType, setLeaveType] = useState<LeaveType>('CUTI');
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [reason, setReason] = useState('');
  const [statusFilter, setStatusFilter] = useState<LeaveRequestStatus | 'ALL'>('ALL');
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [cutiPreview, setCutiPreview] = useState<CutiDeductionBreakdown | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const loadMyLeaveSummary = useCallback(async () => {
    setLeaveLoading(true);
    setLeaveError(null);
    setLeaveSchemaMissing(false);
    try {
      const data = await getMyLeaveSummary();
      setMyLeaveData(data);
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setLeaveSchemaMissing(true);
      }
      setLeaveError(err?.message || 'Gagal memuat data cuti & izin.');
    } finally {
      setLeaveLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSubTab === 'cuti_izin' && !myLeaveData && !leaveLoading && !leaveSchemaMissing) {
      void loadMyLeaveSummary();
    }
  }, [activeSubTab, myLeaveData, leaveLoading, leaveSchemaMissing, loadMyLeaveSummary]);

  // Live preview (server-backed when available, falls back to local helper preview)
  useEffect(() => {
    if (activeSubTab !== 'cuti_izin') return;
    if (!startDate || !endDate || endDate < startDate) {
      setCutiPreview(null);
      return;
    }

    let cancelled = false;
    const localFallback = calculatePreviewCutiDays({
      leaveType,
      startDate,
      endDate,
      user: {
        role: currentUser?.role,
        contractorId: currentUser?.contractorId,
        contractor: currentUser?.contractor,
        area: currentUser?.area
      },
      rules: [],
      holidays: myLeaveData?.holidays || [],
      existingSchedules: myLeaveData?.schedules || []
    });
    setCutiPreview(localFallback);

    const timer = setTimeout(async () => {
      if (leaveSchemaMissing) return;
      setPreviewLoading(true);
      try {
        const srv = await previewCutiDeduction({ leaveType, startDate, endDate });
        if (!cancelled) setCutiPreview(srv);
      } catch {
        // Keep optimistic local preview on transient error
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeSubTab,
    leaveType,
    startDate,
    endDate,
    currentUser?.role,
    currentUser?.contractorId,
    currentUser?.contractor,
    currentUser?.area,
    myLeaveData?.holidays,
    myLeaveData?.schedules,
    leaveSchemaMissing
  ]);

  const handleSubmitLeaveRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate || endDate < startDate) {
      toast.warning('Tanggal selesai harus sama dengan atau setelah tanggal mulai.', 'Rentang Tanggal');
      return;
    }
    if (reason.trim().length < 3) {
      toast.warning('Alasan pengajuan wajib diisi minimal 3 karakter.', 'Alasan Diperlukan');
      return;
    }

    setSubmittingLeave(true);
    try {
      const res = await createLeaveRequest({
        leaveType,
        startDate,
        endDate,
        reason: reason.trim()
      });
      toast.success(
        res.autoApproved
          ? `Pengajuan ${leaveType} (${startDate} - ${endDate}) langsung disetujui.`
          : `Pengajuan ${leaveType} (${startDate} - ${endDate}) berhasil dikirim dan menunggu persetujuan.`,
        'Pengajuan Terkirim'
      );
      setReason('');
      await Promise.all([loadMyLeaveSummary(), loadProfileSummary()]);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengirim pengajuan cuti/izin.', 'Gagal Mengajukan');
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleCancelPending = async (requestId: string) => {
    setCancellingId(requestId);
    try {
      await cancelLeaveRequest(requestId, 'Dibatalkan oleh pemohon melalui Profil Saya');
      toast.success('Pengajuan berhasil dibatalkan.', 'Dibatalkan');
      await Promise.all([loadMyLeaveSummary(), loadProfileSummary()]);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal membatalkan pengajuan.', 'Gagal Membatalkan');
    } finally {
      setCancellingId(null);
    }
  };

  const filteredRequests = useMemo(() => {
    const list = myLeaveData?.requests || [];
    if (statusFilter === 'ALL') return list;
    return list.filter(r => r.status === statusFilter);
  }, [myLeaveData?.requests, statusFilter]);

  const quotaInfo = myLeaveData?.quota || summaryData?.quota;
  const remainingCuti = quotaInfo?.remainingDays ?? 0;
  const usedCuti = quotaInfo?.usedDays ?? 0;
  const totalCuti = quotaInfo?.totalAllowedDays ?? 12;

  const canRequestOwnLeave = myLeaveData?.policy?.canRequestOwnLeave !== false && myLeaveData?.policy?.isLeaveEnabled !== false;

  const subTabs: Array<{ id: MyProfileSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'akun', label: 'Akun', icon: <UserIcon className="w-4 h-4 shrink-0" /> },
    { id: 'keamanan', label: 'Keamanan', icon: <ShieldCheck className="w-4 h-4 shrink-0" /> },
    { id: 'statistik', label: 'Statistik', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
    { id: 'cuti_izin', label: 'Cuti & Izin Saya', icon: <CalendarOff className="w-4 h-4 shrink-0" /> }
  ];

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Header Profil Ringkas */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-[#7342FF] to-[#B069FF] text-white font-display font-extrabold text-base sm:text-lg flex items-center justify-center shrink-0 shadow-md">
              {(currentUser?.name || currentUser?.username || 'MJ').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                  {currentUser?.name || 'Profil Pengguna'}
                </h1>
                <RoleBadge role={currentUser?.role} size="xs" />
              </div>
              <div className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-1 flex items-center gap-2 flex-wrap">
                <span className="font-mono">@{currentUser?.username || '-'}</span>
                {currentUser?.contractor && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{currentUser.contractor}</span>
                  </>
                )}
                {currentUser?.area && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{currentUser.area}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10 overflow-x-auto">
            {subTabs.map(tab => {
              const active = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectSubTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-[#C4B5FD] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* TAB 1: AKUN */}
      {activeSubTab === 'akun' && (
        <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-6 shadow-sm">
          <div className="mb-5">
            <h2 className="text-base font-bold text-[var(--theme-text-primary)] dark:text-white">
              Informasi Akun Mandiri
            </h2>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
              Perbarui data pribadi Anda. Role, vendor, dan wilayah tetap dikunci oleh administrator demi integritas akses.
            </p>
          </div>

          {accountError && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{accountError}</span>
            </div>
          )}

          {accountSuccess && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{accountSuccess}</span>
            </div>
          )}

          <form onSubmit={handleSaveAccount} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                  maxLength={100}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7342FF]/50"
                  placeholder="Nama lengkap staf"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] mb-1.5">
                  Nomor Telepon / WhatsApp
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  maxLength={20}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7342FF]/50"
                  placeholder="08xxxxxxxxxx"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] mb-1.5">
                  Alamat Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7342FF]/50"
                  placeholder="nama@domain.com"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] mb-1.5">
                  Username Login
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  required
                  maxLength={40}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm font-mono bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7342FF]/50"
                  placeholder="username"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-white/10">
              <label className="block text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] mb-1.5">
                Konfirmasi Kata Sandi Saat Ini
              </label>
              <div className="relative max-w-md">
                <input
                  type={showCurrentPassword ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={e => setCurrentPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full pl-3.5 pr-11 py-2.5 min-h-[44px] rounded-xl text-sm bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7342FF]/50"
                  placeholder="Masukkan kata sandi aktif Anda"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword(v => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  aria-label="Tampilkan atau sembunyikan kata sandi"
                >
                  {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#A78BFA] mt-1">
                Perubahan username atau email otomatis merotasi sesi token keamanan Anda.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                disabled={savingAccount || !hasAccountChanges}
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#7342FF] hover:bg-[#5E30E5] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                {savingAccount ? 'Menyimpan...' : 'Simpan Perubahan Akun'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 2: KEAMANAN */}
      {activeSubTab === 'keamanan' && (
        <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[var(--theme-text-primary)] dark:text-white">
                Keamanan & Kata Sandi Akun
              </h2>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-1">
                Penggantian kata sandi akan merotasi sesi autentikasi aktif dan menjaga keamanan akses akun operasional Anda.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsChangePasswordModalOpen(true)}
              className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#7342FF] hover:bg-[#5E30E5] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>Ubah Kata Sandi</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/80 dark:border-white/10 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
              <div className="text-slate-500 dark:text-[#A78BFA]">Status Autentikasi</div>
              <div className="mt-1 font-bold text-emerald-600 dark:text-emerald-300">Sesi Terproteksi</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
              <div className="text-slate-500 dark:text-[#A78BFA]">Perubahan Sandi Terakhir</div>
              <div className="mt-1 font-semibold text-slate-800 dark:text-white tabular-nums">
                {currentUser?.passwordChangedAt
                  ? new Date(currentUser.passwordChangedAt).toLocaleString('id-ID')
                  : 'Belum tercatat'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
              <div className="text-slate-500 dark:text-[#A78BFA]">Login Terakhir</div>
              <div className="mt-1 font-semibold text-slate-800 dark:text-white tabular-nums">
                {currentUser?.lastLoginAt
                  ? new Date(currentUser.lastLoginAt).toLocaleString('id-ID')
                  : 'Sesi Aktif Saat Ini'}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: STATISTIK */}
      {activeSubTab === 'statistik' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--theme-text-primary)] dark:text-white">
                Ringkasan Statistik Pribadi
              </h2>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Kuota cuti tahunan, riwayat pengajuan, absensi bulan berjalan, dan jadwal libur terdekat.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadProfileSummary()}
              disabled={summaryLoading}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] hover:bg-slate-50 dark:hover:bg-[#2B194D] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>

          {summaryLoading && !summaryData && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map(n => (
                <div key={n} className="h-24 rounded-2xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
              ))}
            </div>
          )}

          {summaryError && (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3">
              <span>{summaryError}</span>
              <button
                type="button"
                onClick={() => void loadProfileSummary()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer whitespace-nowrap"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {summaryData && (
            <>
              {!summaryData.schemaInitialized && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Tabel cuti & jadwal staf di database belum diinisialisasi. Data kehadiran tetap ditampilkan dari server, sementara kuota & jadwal menampilkan nilai bawaan.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10">
                  <div className="text-xs text-slate-500 dark:text-[#A78BFA]">Sisa Kuota Cuti ({summaryData.year})</div>
                  <div className="mt-1.5 text-2xl font-bold text-[#7342FF] dark:text-[#D8B4FE] tabular-nums">
                    {summaryData.quota?.remainingDays ?? 0} hari
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-[#CEC0E8] tabular-nums">
                    Terpakai {summaryData.quota?.usedDays ?? 0} / {summaryData.quota?.totalAllowedDays ?? 12} hari
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10">
                  <div className="text-xs text-slate-500 dark:text-[#A78BFA]">Kehadiran Bulan Ini</div>
                  <div className="mt-1.5 text-2xl font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">
                    {summaryData.attendanceThisMonth.presentDays} hari
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-[#CEC0E8]">
                    Hari ini: {summaryData.attendanceThisMonth.checkedInToday ? 'Sudah Check-In' : 'Belum Check-In'}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10">
                  <div className="text-xs text-slate-500 dark:text-[#A78BFA]">Pengajuan Menunggu</div>
                  <div className="mt-1.5 text-2xl font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                    {summaryData.requestsByStatus.PENDING}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-[#CEC0E8] tabular-nums">
                    Disetujui: {summaryData.requestsByStatus.APPROVED} · Ditolak: {summaryData.requestsByStatus.REJECTED}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10">
                  <div className="text-xs text-slate-500 dark:text-[#A78BFA]">Jadwal Libur Terdekat</div>
                  <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {summaryData.upcomingSchedules.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-[#CEC0E8]">
                    60 hari ke depan
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
                    <span>Jadwal Libur / Cuti Terdekat</span>
                  </h3>
                  {summaryData.upcomingSchedules.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#A78BFA] py-4">
                      Belum ada jadwal libur/cuti disetujui dalam 60 hari ke depan.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-white/10">
                      {summaryData.upcomingSchedules.map(sch => (
                        <div key={sch.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                              {formatIndonesianDateShort(sch.scheduleDate)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8] mt-0.5">
                              {sch.leaveType} · {sch.source === 'auto' ? 'Jadwal Otomatis' : sch.notes || 'Jadwal Disetujui'}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-300 tabular-nums shrink-0">
                            {sch.deductsQuota ? 'Potong Kuota' : 'Non-Kuota'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
                    <span>Hari Libur Nasional Mendatang</span>
                  </h3>
                  {summaryData.upcomingHolidays.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#A78BFA] py-4">
                      Tidak ada hari libur nasional aktif dalam 60 hari ke depan.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-white/10">
                      {summaryData.upcomingHolidays.map(hol => (
                        <div key={hol.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{hol.name}</div>
                            <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8] tabular-nums">
                              {formatIndonesianDateShort(hol.holidayDate)}
                            </div>
                          </div>
                          <span className="text-[11px] text-slate-600 dark:text-[#D8B4FE] shrink-0">
                            {hol.deductAnnualQuota ? 'Potong Cuti' : 'Tidak Potong Cuti'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 4: CUTI & IZIN SAYA */}
      {activeSubTab === 'cuti_izin' && (
        <section className="space-y-4">
          {leaveSchemaMissing && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Fitur Cuti & Jadwal Menunggu Inisialisasi Database</div>
                  <p className="mt-0.5">
                    Skema tabel cuti & jadwal kerja staf belum tersedia di Supabase. Hubungi Superadmin untuk menjalankan migrasi terkait.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadMyLeaveSummary()}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Periksa Lagi
              </button>
            </div>
          )}

          {/* Kuota Ringkas */}
          <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs">
              <div className="text-slate-500 dark:text-[#A78BFA]">Kuota Cuti Tahunan Anda</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                Sisa {remainingCuti} hari · Terpakai {usedCuti} hari · Total {totalCuti} hari
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadMyLeaveSummary()}
              disabled={leaveLoading}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-slate-100 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${leaveLoading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
          </div>

          <PersonalRosterStrip
            defaultMonth={defaultDate.slice(0, 7)}
            todayDate={defaultDate}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Form Pengajuan */}
            <form
              onSubmit={handleSubmitLeaveRequest}
              className="lg:col-span-5 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4"
            >
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Ajukan Libur / Izin / Cuti</h2>
                <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5">
                  Hanya pengajuan bertipe <strong>CUTI</strong> yang memotong jatah cuti tahunan.
                </p>
              </div>

              {!canRequestOwnLeave && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
                  Kebijakan role Anda saat ini membatasi pengajuan cuti/izin mandiri. Hubungi Leader atau Superadmin.
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1.5">
                  Jenis Pengajuan
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {LEAVE_TYPE_OPTIONS.map(opt => {
                    const selected = leaveType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setLeaveType(opt.value)}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#7342FF]/15 dark:bg-[#7342FF]/30 border-[#7342FF] text-[#4C1D95] dark:text-white'
                            : 'bg-slate-50 dark:bg-[#140B29] border-slate-200 dark:border-white/10 text-slate-700 dark:text-[#CEC0E8] hover:border-[#7342FF]/50'
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.value}</div>
                        <div className="text-[11px] opacity-80 leading-snug mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={e => {
                      const val = e.target.value;
                      setStartDate(val);
                      if (val > endDate) setEndDate(val);
                    }}
                    required
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                    Tanggal Selesai
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    min={startDate}
                    onChange={e => setEndDate(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Preview Potongan Kuota */}
              {cutiPreview && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10 text-xs space-y-1">
                  <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white tabular-nums">
                    <span>Estimasi Durasi Kalender: {cutiPreview.totalCalendarDays} hari</span>
                    <span>Potong Kuota: {cutiPreview.deductibleDays} hari</span>
                  </div>
                  {previewLoading && (
                    <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Memverifikasi perhitungan server...</div>
                  )}
                  {(cutiPreview.excludedHolidayDates.length > 0 ||
                    cutiPreview.excludedAutoScheduleDates.length > 0 ||
                    cutiPreview.excludedWeeklyOffDates.length > 0) && (
                    <div className="text-[11px] text-slate-600 dark:text-[#CEC0E8] space-y-0.5 pt-1">
                      {cutiPreview.excludedHolidayDates.length > 0 && (
                        <div>· {cutiPreview.excludedHolidayDates.length} hari tidak memotong kuota (Libur Nasional)</div>
                      )}
                      {cutiPreview.excludedAutoScheduleDates.length > 0 && (
                        <div>· {cutiPreview.excludedAutoScheduleDates.length} hari tidak memotong kuota (Jadwal Libur Otomatis)</div>
                      )}
                      {cutiPreview.excludedWeeklyOffDates.length > 0 && (
                        <div>· {cutiPreview.excludedWeeklyOffDates.length} hari tidak memotong kuota (Hari Libur Tetap)</div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                  Alasan Pengajuan
                </label>
                <textarea
                  rows={3}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  required
                  minLength={3}
                  placeholder="Jelaskan alasan pengajuan Anda..."
                  className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7342FF]/50"
                />
              </div>

              <button
                type="submit"
                disabled={submittingLeave || leaveSchemaMissing || !canRequestOwnLeave}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#7342FF] hover:bg-[#5E30E5] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submittingLeave ? 'Mengirim Pengajuan...' : 'Kirim Pengajuan'}</span>
              </button>
            </form>

            {/* Riwayat Pengajuan */}
            <div className="lg:col-span-7 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Riwayat Pengajuan Saya</h2>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#140B29] overflow-x-auto">
                  {(['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const).map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                        statusFilter === st
                          ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-[#CEC0E8]'
                      }`}
                    >
                      {st === 'ALL' ? 'Semua' : st}
                    </button>
                  ))}
                </div>
              </div>

              {leaveLoading && !myLeaveData && (
                <div className="space-y-2.5">
                  {[1, 2, 3].map(n => (
                    <div key={n} className="h-16 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
                  ))}
                </div>
              )}

              {leaveError && !leaveSchemaMissing && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200">
                  {leaveError}
                </div>
              )}

              {!leaveLoading && filteredRequests.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-[#A78BFA]">
                  Belum ada pengajuan pada filter status ini.
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-white/10">
                {filteredRequests.map(reqItem => {
                  const statusMeta = STATUS_TEXT[reqItem.status] || STATUS_TEXT.PENDING;
                  const canCancelPending = reqItem.status === 'PENDING';
                  return (
                    <div key={reqItem.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 text-xs flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-white">{reqItem.leaveType}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums text-slate-700 dark:text-[#E9D5FF]">
                            {formatIndonesianDateShort(reqItem.startDate)}
                            {reqItem.endDate !== reqItem.startDate
                              ? ` s.d. ${formatIndonesianDateShort(reqItem.endDate)}`
                              : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${statusMeta.cls}`}>{statusMeta.label}</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-[#CEC0E8] break-words">{reqItem.reason}</p>
                        <div className="text-[11px] text-slate-500 dark:text-[#A78BFA] tabular-nums">
                          {reqItem.totalDays} hari kalender · Potong kuota: {reqItem.quotaDeductedDays} hari
                          {reqItem.rejectionReason ? ` · Alasan tolak: ${reqItem.rejectionReason}` : ''}
                        </div>
                      </div>

                      {canCancelPending && (
                        <button
                          type="button"
                          disabled={cancellingId === reqItem.id}
                          onClick={() => void handleCancelPending(reqItem.id)}
                          className="flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-200 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{cancellingId === reqItem.id ? 'Membatalkan...' : 'Batalkan'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
