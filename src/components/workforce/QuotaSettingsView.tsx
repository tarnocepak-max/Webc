import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Gauge,
  Lock,
  MapPin,
  Sliders,
  Users2
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { Ticket } from '../../types/index.ts';
import {
  dedupeTicketsByCanonicalId,
  getCanonicalWoPrimaryStage,
  hasValidLeaderScope,
  isScopeTextMatchCanonical,
  isTicketInLeaderScopeCanonicalClient
} from '../../services/woLifecycleService';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import {
  isContractorScopeMatchClient,
  isTicketInLeaderScope
} from '../../services/assignmentClientHelpers';
import {
  buildTechnicianCapacitySummaries,
  DEFAULT_LEADER_QUOTA_CONFIG,
  fetchLeaderQuotaConfig,
  fetchLeaderTechnicianCapacity,
  LeaderQuotaConfig,
  normalizeQuotaKeySlug,
  resolveLeaderQuotaAccess,
  saveLeaderQuotaConfig
} from '../../services/leaderQuotaService';
import { supabaseDb } from '../../services/supabaseDb';
import { safeLocalStorageGet, safeLocalStorageSet } from '../../utils/safeStorage';
import { DailyLimitSettingsModal } from '../portals/LeaderQuotaModals';

type QuotaSettings = LeaderQuotaConfig;

const DEFAULT_QUOTA_SETTINGS: QuotaSettings = {
  ...DEFAULT_LEADER_QUOTA_CONFIG
};

export const QuotaSettingsView: React.FC = () => {
  const {
    tickets,
    currentUser,
    users,
    todayWIB,
    toast,
    contractorsList,
    areasList
  } = useApp();
  const { isCompactUI } = useResponsiveViewport();

  const isLeaderRole = currentUser.role === 'leader';
  const isSuperAdminRole = currentUser.role === 'super_admin';
  const isLeaderScopeMissing = isLeaderRole && !hasValidLeaderScope(currentUser);
  const leaderContractor = String(currentUser.contractor || '').trim();
  const leaderArea = currentUser.area || '';

  const allQuotaContractors = useMemo(() => {
    const set = new Set<string>();
    (contractorsList || []).forEach(c => {
      const clean = String(c || '').trim();
      if (clean) set.add(clean);
    });
    (users || []).forEach(u => {
      const clean = String(u.contractor || '').trim();
      if (clean) set.add(clean);
    });
    if (leaderContractor) set.add(leaderContractor);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [contractorsList, users, leaderContractor]);

  const [selectedQuotaContractor, setSelectedQuotaContractor] = useState<string>(
    () => (isSuperAdminRole ? leaderContractor || contractorsList?.[0] || '' : leaderContractor)
  );

  const displayContractor =
    (isSuperAdminRole && selectedQuotaContractor) ||
    leaderContractor ||
    (isLeaderRole ? 'Kontraktor Belum Terikat' : contractorsList?.[0] || 'Belum Terpetakan');
  const displayArea = leaderArea || (isLeaderRole ? 'Area Belum Terikat' : areasList?.[0] || 'Belum Terpetakan');

  const leaderQuotaAccess = useMemo(
    () => resolveLeaderQuotaAccess(currentUser, selectedQuotaContractor),
    [currentUser.role, currentUser.contractor, selectedQuotaContractor]
  );

  const effectiveQuotaContractor =
    isSuperAdminRole && selectedQuotaContractor
      ? selectedQuotaContractor
      : leaderQuotaAccess.contractorScope;

  const QUOTA_STORAGE_KEY = effectiveQuotaContractor
    ? `morajaws_leader_quota_${effectiveQuotaContractor.replace(/\s+/g, '_').toLowerCase()}`
    : '';

  const [quotaSettings, setQuotaSettings] = useState<QuotaSettings>(() => {
    if (QUOTA_STORAGE_KEY && !leaderQuotaAccess.unavailableReason) {
      try {
        const saved = safeLocalStorageGet(QUOTA_STORAGE_KEY);
        if (saved) return { ...DEFAULT_QUOTA_SETTINGS, ...JSON.parse(saved), contractorName: effectiveQuotaContractor };
      } catch {}
    }
    return { ...DEFAULT_QUOTA_SETTINGS, contractorName: effectiveQuotaContractor };
  });

  const [quotaUnavailableReason, setQuotaUnavailableReason] = useState<string | null>(
    () => leaderQuotaAccess.unavailableReason
  );
  const isLeaderQuotaUnavailable = isLeaderRole && Boolean(quotaUnavailableReason);
  const [isSavingQuota, setIsSavingQuota] = useState(false);
  const [isDailyLimitModalOpen, setIsDailyLimitModalOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const triggerNotice = (type: 'success' | 'error' | 'warning', text: string) => {
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice({ type, text });
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 4500);
  };

  // Load persisted quota configuration (Superadmin: /api/leader/quota-config, Leader: read-only /api/leader/technician-capacity)
  useEffect(() => {
    let active = true;
    const contractorScope = effectiveQuotaContractor;

    if (!leaderQuotaAccess.canFetch) {
      setQuotaSettings({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
      setQuotaUnavailableReason(leaderQuotaAccess.unavailableReason);
    } else {
      setQuotaUnavailableReason(null);
      const quotaPromise = isSuperAdminRole
        ? fetchLeaderQuotaConfig(contractorScope)
        : fetchLeaderTechnicianCapacity();

      quotaPromise
        .then(res => {
          if (!active) return;
          if (res.success && res.config) {
            setQuotaSettings(res.config);
            setQuotaUnavailableReason(null);
            if (QUOTA_STORAGE_KEY) {
              safeLocalStorageSet(QUOTA_STORAGE_KEY, JSON.stringify(res.config));
            }
          } else {
            setQuotaSettings({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
            setQuotaUnavailableReason(res.error || 'Kapasitas kuota teknisi tidak tersedia.');
          }
        })
        .catch((err: any) => {
          if (!active) return;
          setQuotaSettings({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
          setQuotaUnavailableReason(err?.message || 'Kapasitas kuota teknisi tidak tersedia.');
        });
    }

    if (!contractorScope) {
      return () => {
        active = false;
      };
    }

    const targetKey = normalizeQuotaKeySlug(contractorScope);
    const unsubQuota = supabaseDb.subscribeToChanges({
      table: 'app_settings',
      onPayload: (payload: any) => {
        if (!active || !payload) return;
        const evtKey = payload?.record?.key ?? payload?.key;
        const evtVal = payload?.record?.value ?? payload?.value;
        if (evtKey === targetKey && evtVal && typeof evtVal === 'object') {
          setQuotaSettings(prev => ({
            ...prev,
            ...evtVal,
            customInstallerLimits: { ...(evtVal.customInstallerLimits || {}) }
          }));
          setQuotaUnavailableReason(null);
        }
      }
    });

    return () => {
      active = false;
      unsubQuota();
    };
  }, [
    isSuperAdminRole,
    isLeaderRole,
    effectiveQuotaContractor,
    QUOTA_STORAGE_KEY,
    leaderQuotaAccess.canFetch,
    leaderQuotaAccess.unavailableReason
  ]);

  const saveQuotaSettings = async (updates: Partial<QuotaSettings>) => {
    if (!isSuperAdminRole) {
      toast.error('Akses Ditolak: Hanya Superadmin yang berwenang mengubah batas kuota teknisi.', 'Otoritas Dibatasi');
      return;
    }
    const next: QuotaSettings = {
      ...quotaSettings,
      ...updates,
      contractorName: effectiveQuotaContractor
    };
    const prevSnapshot = quotaSettings;
    setQuotaSettings(next);
    setIsSavingQuota(true);
    if (QUOTA_STORAGE_KEY) {
      safeLocalStorageSet(QUOTA_STORAGE_KEY, JSON.stringify(next));
    }

    const saveRes = await saveLeaderQuotaConfig(next);
    setIsSavingQuota(false);
    if (!saveRes.success) {
      setQuotaSettings(prevSnapshot);
      triggerNotice('error', saveRes.error || 'Gagal menyimpan pengaturan kuota ke database.');
      toast.error(saveRes.error || 'Gagal menyimpan pengaturan kuota ke database.', 'Gagal Menyimpan');
      return;
    }
    if (saveRes.config) {
      setQuotaSettings(saveRes.config);
    }
    triggerNotice('success', 'Pengaturan batas kuota teknisi berhasil disimpan ke database!');
    toast.success('Pengaturan batas kuota penugasan teknisi berhasil disimpan.', 'Kuota Diperbarui');
  };

  const matchesQuotaScope = React.useCallback(
    (t: Ticket): boolean => {
      if (!t || t.isArchived || t.isDeleted) return false;
      if (isLeaderScopeMissing) return false;
      if (currentUser.role === 'super_admin') return true;
      return isTicketInLeaderScopeCanonicalClient(t, currentUser) || isTicketInLeaderScope(t, currentUser);
    },
    [currentUser, isLeaderScopeMissing]
  );

  const todayContractorTickets = useMemo(() => {
    const scoped = dedupeTicketsByCanonicalId((tickets || []).filter(matchesQuotaScope));
    return scoped.filter(t => getTicketAppointmentDate(t) === todayWIB);
  }, [tickets, matchesQuotaScope, todayWIB]);

  const myInstallers = useMemo(() => {
    return (users || []).filter(u => {
      if (String(u.role || '').trim().toLowerCase() !== 'installer' || u.active === false || u.isArchived || u.isDeleted) {
        return false;
      }
      if (currentUser.role === 'super_admin') return true;
      if (
        (currentUser.contractorId || leaderContractor) &&
        !isContractorScopeMatchClient(currentUser.contractorId, leaderContractor, u.contractorId, u.contractor)
      ) {
        return false;
      }
      if (leaderArea && u.area && !isScopeTextMatchCanonical(u.area, leaderArea)) return false;
      return true;
    });
  }, [users, currentUser.role, currentUser.contractorId, leaderContractor, leaderArea]);

  const assignedTodayCount = useMemo(() => {
    let assigned = 0;
    todayContractorTickets.forEach(t => {
      if (getCanonicalWoPrimaryStage(t) !== 'unassigned') {
        assigned++;
      }
    });
    return assigned;
  }, [todayContractorTickets]);

  const technicianSummaries = useMemo(() => {
    return buildTechnicianCapacitySummaries({
      installers: myInstallers,
      todayTickets: todayContractorTickets,
      quotaConfig: quotaSettings,
      targetDate: todayWIB
    });
  }, [myInstallers, todayContractorTickets, quotaSettings, todayWIB]);

  const totalMaxSlots = useMemo(() => {
    if (isLeaderQuotaUnavailable || technicianSummaries.length === 0) return 0;
    return technicianSummaries.reduce((acc, item) => acc + item.maxLimit, 0);
  }, [isLeaderQuotaUnavailable, technicianSummaries]);

  const quotaUtilizationPct = useMemo<number | null>(() => {
    if (isLeaderQuotaUnavailable || totalMaxSlots <= 0) return null;
    return Math.min(100, Math.round((assignedTodayCount / totalMaxSlots) * 1000) / 10);
  }, [isLeaderQuotaUnavailable, assignedTodayCount, totalMaxSlots]);

  const todayAppointmentDisplay = useMemo(() => {
    try {
      const parsed = new Date(`${todayWIB}T00:00:00Z`);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'short',
          timeZone: 'UTC'
        });
      }
    } catch {}
    return todayWIB;
  }, [todayWIB]);

  if (isLeaderScopeMissing) {
    return (
      <section
        data-testid="leader-portal-scope-unavailable"
        className="rounded-2xl bg-[#FFF2D9] dark:bg-amber-950/40 border border-[#F2CF95] dark:border-amber-700/70 p-6 text-center space-y-3 my-2"
      >
        <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-[#9D661F] dark:text-amber-300 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
          Konfigurasi Scope Leader Belum Tersedia
        </h2>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-amber-100/90 max-w-lg mx-auto leading-relaxed">
          Akun Leader Anda belum memiliki data Kontraktor yang sah. Sistem menahan tampilan operasional agar tidak mengambil data dari kontraktor yang keliru. Hubungi Super Admin untuk melengkapi profil Kontraktor dan Area Anda.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5 min-w-0">
        <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
          KAPASITAS TEKNISI
        </div>
        <h1
          className="text-xl sm:text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight leading-tight"
          style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
        >
          {isSuperAdminRole ? 'Manajemen Kuota Harian' : 'Kapasitas Kuota Teknisi'}
        </h1>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
          <span className="inline-flex items-center gap-1 font-semibold text-[var(--theme-text-primary)] dark:text-white">
            <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
            {displayContractor}
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
            {displayArea}
          </span>
          <span>·</span>
          <span className="font-mono tabular-nums">WIB {todayAppointmentDisplay}</span>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs shadow-xs transition-all ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : notice.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {notice.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          {notice.type === 'warning' && <AlertTriangle className="w-4 h-4 shrink-0" />}
          {notice.type === 'error' && <AlertCircle className="w-4 h-4 shrink-0" />}
          <span className="font-medium">{notice.text}</span>
        </div>
      )}

      {!isSuperAdminRole && !isLeaderRole && (
        <div className="bg-white dark:bg-[#1E1238] rounded-2xl border border-rose-200 dark:border-rose-800 p-6 text-center space-y-2 text-xs">
          <Lock className="w-7 h-7 text-rose-600 mx-auto" />
          <div className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white">
            Akses Ditolak: Pengaturan Kuota WO Teknisi
          </div>
          <p className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
            Hanya Superadmin yang berwenang mengubah konfigurasi kuota harian teknisi, dan Leader hanya dapat memantau kapasitas kontraktornya.
          </p>
        </div>
      )}

      {!isSuperAdminRole && isLeaderRole && (
        <div
          data-testid="leader-quota-readonly-view"
          className="grid gap-4 text-xs grid-cols-1 lg:grid-cols-12 items-start"
        >
          <div className="lg:col-span-12 bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-5 sm:p-6 shadow-[0_3px_0_var(--theme-border),0_6px_16px_rgba(var(--theme-text-rgb),0.05)] dark:shadow-[0_3px_0_#120826] space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 bg-[var(--theme-secondary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] rounded-xl flex items-center justify-center shrink-0">
                  <Gauge className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    className="font-bold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white truncate"
                    style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  >
                    Kapasitas &amp; Kuota Harian Teknisi
                  </h3>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                    {isLeaderQuotaUnavailable
                      ? `Status kapasitas mitra tidak tersedia · ${displayArea}`
                      : `Pemantauan read-only kapasitas mitra ${effectiveQuotaContractor} · ${displayArea}`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Mode Read-Only
                </span>
                {isLeaderQuotaUnavailable ? (
                  <span
                    data-testid="leader-quota-unavailable-pill"
                    className="px-2.5 py-1 rounded-full bg-[#FCE9EB] dark:bg-rose-950/60 border border-[#F3C5CA] dark:border-rose-800 font-mono text-[10.5px] font-bold text-[#9B2C37] dark:text-rose-300 shrink-0"
                  >
                    UNAVAILABLE
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] border border-[var(--theme-primary-border)] dark:border-[#58149C]/50 font-mono text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 tabular-nums">
                    AKTIF: {assignedTodayCount}/{totalMaxSlots} WO
                  </span>
                )}
              </div>
            </div>

            {isLeaderQuotaUnavailable ? (
              <div
                data-testid="leader-quota-unavailable"
                className="rounded-xl bg-[#FCE9EB]/70 dark:bg-rose-950/35 border border-[#F3C5CA] dark:border-rose-800/80 p-5 text-center space-y-2"
              >
                <Lock className="w-7 h-7 text-[#9B2C37] dark:text-rose-300 mx-auto" />
                <div className="font-bold text-sm text-[#9B2C37] dark:text-rose-200">
                  Data Kapasitas &amp; Kuota Teknisi Tidak Tersedia
                </div>
                <p className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] max-w-xl mx-auto">
                  {quotaUnavailableReason ||
                    'Identitas kontraktor akun Leader belum terikat atau backend menolak akses kapasitas. Hubungi Superadmin untuk memetakan kontraktor akun Anda.'}
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  <Lock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 mt-0.5" />
                  <span>
                    Data kapasitas ditampilkan sesuai kontraktor akun Anda (<strong>{effectiveQuotaContractor}</strong>) dari endpoint kapasitas teknisi. Perubahan batas kuota harian &amp; pengecualian tetap dikelola oleh Superadmin.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      <span>Limit Maksimal per Teknisi</span>
                      <Users2 className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono font-extrabold text-xl text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                        {quotaSettings.defaultMaxDailyQuota}
                      </span>
                      <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        WO / TEKNISI
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      <span>Kapasitas Sektor Hari Ini</span>
                      <Gauge className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono font-extrabold text-xl text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                        {totalMaxSlots}
                      </span>
                      <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        SLOT ({technicianSummaries.length} TEKNISI)
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      <span>Kebijakan Penugasan</span>
                      <Lock className="w-3.5 h-3.5" />
                    </div>
                    <div className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white">
                      {quotaSettings.enforceStrictLimit ? 'Strict Limit Aktif' : 'Soft Warning'}
                    </div>
                    <p className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                      Dikelola oleh Superadmin
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                      Utilisasi Kapasitas Tim ({technicianSummaries.length} Teknisi)
                    </span>
                    <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                      {assignedTodayCount} WO / {totalMaxSlots} Slot Terpakai ({quotaUtilizationPct ?? 0}%)
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#E4ECF5] dark:bg-[#2E1B59] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        (quotaUtilizationPct ?? 0) >= 90
                          ? 'bg-[#BA1A1A]'
                          : 'bg-gradient-to-r from-[var(--theme-primary-deep)] to-[var(--theme-secondary)] dark:from-[#58149C] dark:to-[#A380FE]'
                      }`}
                      style={{ width: `${Math.min(100, quotaUtilizationPct ?? 0)}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white">
                      Rincian Kapasitas Teknisi ({effectiveQuotaContractor})
                    </h4>
                    <span className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                      {technicianSummaries.length} teknisi aktif
                    </span>
                  </div>

                  {technicianSummaries.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-[var(--theme-border)] dark:border-[#4B386B] text-center text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                      Belum ada teknisi aktif pada kontraktor {effectiveQuotaContractor}.
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] divide-y divide-[var(--theme-border)] dark:divide-[#35105E] overflow-hidden">
                      {technicianSummaries.map(tech => (
                        <div
                          key={tech.installer.id}
                          className="px-3.5 py-2.5 bg-[var(--theme-bg)] dark:bg-[#160D29] flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">
                              {tech.installer.name}
                            </div>
                            <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                              {tech.liveStatusLabel} · {tech.liveLocationLabel}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {tech.hasCustomLimit && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] text-[10px] font-bold">
                                Custom Limit
                              </span>
                            )}
                            <span className="font-mono font-bold text-xs text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                              {tech.assignedCount} / {tech.maxLimit} WO
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                tech.isFull
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              }`}
                            >
                              {tech.isFull ? 'PENUH' : `${tech.remainingSlots} Sisa`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {isSuperAdminRole && (
        <div className={`grid gap-4 text-xs ${isCompactUI ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12 items-start'}`}>
          <div className="lg:col-span-12 bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-5 sm:p-6 shadow-[0_3px_0_var(--theme-border),0_6px_16px_rgba(var(--theme-text-rgb),0.05)] dark:shadow-[0_3px_0_#120826] space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 bg-[var(--theme-secondary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] rounded-xl flex items-center justify-center shrink-0">
                  <Sliders className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    className="font-bold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white truncate"
                    style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  >
                    Pengaturan Kuota Harian &amp; Limit Teknisi
                  </h3>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                    Kontrol distribusi beban kerja harian {effectiveQuotaContractor} · {displayArea}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {allQuotaContractors.length > 0 && (
                  <select
                    aria-label="Pilih Kontraktor untuk Pengaturan Kuota"
                    value={effectiveQuotaContractor}
                    onChange={e => setSelectedQuotaContractor(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white"
                  >
                    {allQuotaContractors.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}
                <span className="px-2.5 py-1 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] border border-[var(--theme-primary-border)] dark:border-[#58149C]/50 font-mono text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 tabular-nums">
                  AKTIF: {assignedTodayCount}/{totalMaxSlots} WO
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  <span>Limit Maksimal per Teknisi</span>
                  <Users2 className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-center gap-2.5">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    disabled={!isSuperAdminRole || isSavingQuota}
                    value={quotaSettings.defaultMaxDailyQuota}
                    onChange={e => saveQuotaSettings({ defaultMaxDailyQuota: Number(e.target.value) })}
                    className="tactile-debossed-input w-20 px-3 py-2 bg-white dark:bg-[#1E1238] border border-[#CBD5E1] dark:border-[#4b386b] rounded-xl font-mono font-extrabold text-base text-[var(--theme-text-primary)] dark:text-white focus:outline-hidden focus:border-[var(--theme-primary)] tabular-nums"
                  />
                  <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    WO / TEKNISI
                  </span>
                </div>
                <p className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                  Kapasitas standar per teknisi sebelum status menjadi penuh.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  <span>Kapasitas Sektor Hari Ini</span>
                  <Gauge className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono font-extrabold text-xl text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                    {totalMaxSlots}
                  </span>
                  <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    SLOT ({technicianSummaries.length} TEKNISI)
                  </span>
                </div>
                <p className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                  Total kapasitas aktif seluruh installer terdaftar hari ini.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Utilisasi Kapasitas Tim ({technicianSummaries.length} Teknisi)
                </span>
                <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                  {assignedTodayCount} WO / {totalMaxSlots} Slot Terpakai ({quotaUtilizationPct ?? 0}%)
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#E4ECF5] dark:bg-[#2E1B59] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    (quotaUtilizationPct ?? 0) >= 90
                      ? 'bg-[#BA1A1A]'
                      : 'bg-gradient-to-r from-[var(--theme-primary-deep)] to-[var(--theme-secondary)] dark:from-[#58149C] dark:to-[#A380FE]'
                  }`}
                  style={{ width: `${Math.min(100, quotaUtilizationPct ?? 0)}%` }}
                />
              </div>
            </div>

            <div className="rounded-2xl bg-gradient-to-br from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:from-[#160D29] dark:via-[#2D115B] dark:to-[#480123] border border-[var(--theme-primary-border)] dark:border-[#58149C]/60 text-[var(--theme-text-primary)] dark:text-white p-4 space-y-3 shadow-md">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-white/10 border border-[var(--theme-primary-border)] dark:border-white/15 flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-[13px] text-[var(--theme-text-primary)] dark:text-white block truncate">
                      Strict Limit Enforcement
                    </span>
                    <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#E8DDFF]/80 block truncate">
                      Kunci penugasan otomatis jika teknisi mencapai kuota ({quotaSettings.defaultMaxDailyQuota}/{quotaSettings.defaultMaxDailyQuota})
                    </span>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdminRole || isSavingQuota}
                    checked={quotaSettings.enforceStrictLimit}
                    onChange={e => saveQuotaSettings({ enforceStrictLimit: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-[#CBD5E1] dark:bg-white/20 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#16A36A]" />
                </label>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/8 border border-[var(--theme-border)] dark:border-white/12 px-3 py-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#E8DDFF] flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 mt-0.5" />
                <span>
                  {quotaSettings.enforceStrictLimit
                    ? 'Aktif: Sistem memblokir Assign/Reassign ke teknisi berkuota penuh kecuali diberi pengecualian manual di bawah ini.'
                    : 'Nonaktif: Leader masih dapat menugaskan WO melebihi kuota dengan peringatan konfirmasi.'}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white">
                    Pengecualian &amp; Penyesuaian Kapasitas Teknisi
                  </h4>
                  <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    {Object.keys(quotaSettings.customInstallerLimits || {}).length} override kuota khusus tersimpan
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDailyLimitModalOpen(true)}
                  className="mj-btn-leader-neutral mj-btn-compact px-3.5 py-2 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] text-xs cursor-pointer shrink-0"
                >
                  Kelola Custom Limit
                </button>
              </div>

              {Object.keys(quotaSettings.customInstallerLimits || {}).length > 0 && (
                <div className="rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] divide-y divide-[var(--theme-border)] dark:divide-[#35105E] overflow-hidden">
                  {Object.entries(quotaSettings.customInstallerLimits || {})
                    .slice(0, 4)
                    .map(([instName, limitVal]) => (
                      <div
                        key={instName}
                        className="px-3 py-2 bg-[var(--theme-bg)] dark:bg-[#160D29] flex items-center justify-between gap-2"
                      >
                        <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">
                          {instName}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-mono font-bold text-[10.5px] shrink-0">
                          {limitVal} WO / Hari
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <DailyLimitSettingsModal
        isOpen={isSuperAdminRole && isDailyLimitModalOpen}
        onClose={() => setIsDailyLimitModalOpen(false)}
        quotaConfig={quotaSettings}
        technicians={technicianSummaries}
        contractorName={effectiveQuotaContractor}
        canManageQuota={isSuperAdminRole}
        isSaving={isSavingQuota}
        onSave={async nextConfig => {
          await saveQuotaSettings(nextConfig);
          setIsDailyLimitModalOpen(false);
        }}
      />
    </div>
  );
};
