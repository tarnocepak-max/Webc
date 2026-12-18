import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import { useToast } from '../../context/ToastContext';
import { useAnimation } from '../../context/AnimationContext';
import { Ticket, WOKpiFilterKey } from '../../types/index.ts';
import {
  classifyInstallerWoBucket,
  getContinueWorkGuidance,
  getTicketPhotoEvidenceCount,
  InstallerWoBucket
} from './InstallerPortal';
import { InstallerTicketFullview, FullviewFocusSection } from './InstallerTicketFullview';
import { WorkOrderAddressBlock } from './WorkOrderAddressBlock';
import { buildTicketAddressSearchHaystack } from '../../utils/addressFormatter';
import { StatusApprovalBadge, StatusBadge } from '../common/Badge';
import { resolveWorkOrderHeaderStatusBadges } from '../../utils/fullviewWorkflow';
import { GeoTagCameraCheckInModal } from '../camera/GeoTagCameraCheckInModal';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { AnimatedCount } from '../common/AnimatedCount';
import { KpiFreshnessBadge } from '../common/KpiFreshnessBadge';
import { DashboardCommandHub } from '../dashboard/DashboardCommandHub';
import { TotalWoDonutIndicator } from '../dashboard/TotalWoDonutIndicator';
import {
  getTicketCanonicalApprovalStatus,
  getTicketCanonicalReportStatus,
  isTicketCheckedIn,
  computeFieldDispatchCounts,
  computeInstallerPrimaryKpiCounts,
  computeKpiCountsFromScopedTickets,
  isTicketVisibleToInstallerToday,
  isTicketInInstallerScopeCanonicalClient,
  dedupeTicketsByCanonicalId,
  isKpiSummaryMatchedCanonical,
  resolveKpiFreshnessStatus
} from '../../services/woLifecycleService';
import {
  INSTALLER_PRIMARY_KPI_KEYS,
  INSTALLER_FIELD_MATRIX_KEYS,
  KPI_DEFINITIONS
} from '../../constants/kpiDefinitions';
import { KPI_ICON_MAP, getKpiToneStyles } from '../common/kpiIconMap';
import { KpiCard, mapKpiToneToCardTone } from '../common/KpiCard';
import { formatAppointmentDateDisplay } from '../../services/appointmentDateParser';
import { openCustomerAddressInGoogleMaps, openCoordinatesInGoogleMaps, isValidCoordinatePair } from '../../services/mapsService';
import {
  formatJakartaTimeOnly
} from '../../services/workSessionService';
import { PHOTO_SLOT_DEFINITIONS } from './fullview/types';
import {
  CheckCircle2,
  Phone,
  MessageSquare,
  ArrowRight,
  Navigation,
  Camera,
  Send,
  HelpCircle,
  ShieldAlert,
  X,
  CalendarClock,
  Wrench,
  Search,
  Eye,
  Bell,
  Calendar,
  RefreshCw,
  ClipboardList,
  QrCode,
  Gauge,
  ChevronRight,
  ChevronDown,
  Clock,
  Sparkles
} from 'lucide-react';

interface InstallerDashboardViewProps {
  onNavigateTab: (tab: string, filter?: string) => void;
  onSelectTicket: (ticket: Ticket) => void;
  onOpenWhatsApp: (ticket: Ticket) => void;
  defaultShowAdvancedFieldMatrix?: boolean;
}

const getWibGreeting = (): string => {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      hour12: false
    }).format(new Date());
    const hour = parseInt(hourStr, 10);
    if (hour >= 4 && hour < 11) return 'Selamat Pagi';
    if (hour >= 11 && hour < 15) return 'Selamat Siang';
    if (hour >= 15 && hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  } catch {
    return 'Selamat Bertugas';
  }
};

const parseNumericDbm = (raw: unknown): number | null => {
  if (raw === null || raw === undefined) return null;
  const normalized = String(raw).replace(',', '.').trim();
  const match = normalized.match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const val = parseFloat(match[0]);
  return Number.isNaN(val) ? null : val;
};

export const InstallerDashboardView: React.FC<InstallerDashboardViewProps> = ({
  onNavigateTab,
  onSelectTicket: _onSelectTicket,
  onOpenWhatsApp,
  defaultShowAdvancedFieldMatrix = false
}) => {
  const {
    currentUser,
    users,
    tickets,
    scopedTickets,
    todayWIB,
    kpiSummary,
    lastKpiUpdatedAt,
    isKpiLoading,
    isDataLoading,
    kpiError,
    refreshDatabaseData,
    refreshKpiSummary,
    activeKpiDrilldown,
    setActiveKpiDrilldown,
    sendTicketMessage,
    updateTicketStatus
  } = useApp();
  const { isOnline, pendingCount, failedCount, retryFailed, syncNow, isSyncing } = useOfflineSync();
  const { toast } = useToast();
  const { triggerRefresh } = useAnimation();

  const [fullviewTicket, setFullviewTicket] = useState<Ticket | null>(null);
  const [fullviewFocusSection, setFullviewFocusSection] = useState<FullviewFocusSection | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState('');
  const [checkInCameraTicket, setCheckInCameraTicket] = useState<Ticket | null>(null);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [showAdvancedFieldMatrix, setShowAdvancedFieldMatrix] = useState(defaultShowAdvancedFieldMatrix);

  // Help / Emergency Modal
  const [modalTargetTicketId, setModalTargetTicketId] = useState<string | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [helpMode, setHelpMode] = useState<'korlap' | 'reschedule' | 'darurat'>('korlap');
  const [helpNote, setHelpNote] = useState('');
  const [isSubmittingHelp, setIsSubmittingHelp] = useState(false);

  // Today-only tickets assigned to logged-in Installer (strict backend RBAC + Asia/Jakarta WIB + active unfinished Check-In exception)
  const myAllAssignedTickets = useMemo(() => {
    if (currentUser.role === 'installer') {
      return dedupeTicketsByCanonicalId(scopedTickets || []);
    }
    return dedupeTicketsByCanonicalId(
      (tickets || []).filter(t => !t.isArchived && !t.isDeleted && isTicketVisibleToInstallerToday(t, todayWIB))
    );
  }, [scopedTickets, tickets, currentUser.role, todayWIB]);

  // Today's appointments + active checked-in unfinished WO past midnight
  const todayTickets = myAllAssignedTickets;

  // Realtime synced ticket for FullView (strictly scoped to todayTickets)
  const activeFullviewTicket = useMemo(() => {
    if (!fullviewTicket) return null;
    return todayTickets.find(t => t.id === fullviewTicket.id) || (isTicketVisibleToInstallerToday(fullviewTicket, todayWIB) ? fullviewTicket : null);
  }, [todayTickets, fullviewTicket, todayWIB]);

  const isBackendSummaryMatched = isKpiSummaryMatchedCanonical(kpiSummary, {
    dateWIB: todayWIB,
    scopeRole: currentUser.role,
    scopeUserId: currentUser.id
  });

  const freshnessStatus = useMemo(
    () =>
      resolveKpiFreshnessStatus({
        kpiSummary,
        kpiError,
        isMatchedFilter: isBackendSummaryMatched,
        hasLocalTickets: todayTickets.length > 0,
        isRefreshing: Boolean(isKpiLoading)
      }),
    [kpiSummary, kpiError, isBackendSummaryMatched, todayTickets.length, isKpiLoading]
  );

  const isKpiHardError = freshnessStatus === 'ERROR';
  const activeFilterKey = !isKpiHardError ? activeKpiDrilldown?.filterKey : undefined;

  const fieldDispatchCounts = useMemo(() => {
    if (isBackendSummaryMatched && kpiSummary?.fieldDispatchCounts) {
      return kpiSummary.fieldDispatchCounts;
    }
    return computeFieldDispatchCounts(todayTickets);
  }, [isBackendSummaryMatched, kpiSummary, todayTickets]);

  const installerKpiCounts = useMemo(() => {
    if (isBackendSummaryMatched && kpiSummary?.counts) {
      return kpiSummary.counts;
    }
    return computeKpiCountsFromScopedTickets(todayTickets);
  }, [isBackendSummaryMatched, kpiSummary, todayTickets]);

  const primaryKpiCounts = useMemo(
    () => computeInstallerPrimaryKpiCounts(todayTickets, fieldDispatchCounts, installerKpiCounts),
    [todayTickets, fieldDispatchCounts, installerKpiCounts]
  );

  const handleFieldKpiDrillDown = (filterKey: WOKpiFilterKey) => {
    setActiveKpiDrilldown({
      filterKey,
      dateWIB: todayWIB
    });
    onNavigateTab('installer_tasks', filterKey);
  };

  const handleNavigateBucket = (bucketFilter: string) => {
    setActiveKpiDrilldown(null);
    onNavigateTab('installer_tasks', bucketFilter);
  };

  const summary = useMemo(() => {
    let tugasBaru = 0;
    const revisionList: Ticket[] = [];
    const highAttenuationList: Ticket[] = [];

    todayTickets.forEach(t => {
      const bucket = classifyInstallerWoBucket(t);
      if (bucket === 'tugas_baru') tugasBaru++;

      const approval = getTicketCanonicalApprovalStatus(t);
      if (approval === 'REVISION') revisionList.push(t);

      const opmVal = parseNumericDbm(t.technicalReport?.opticalPowerDbm || t.rosetRedamanDbm);
      if (bucket !== 'selesai' && opmVal !== null && opmVal < -24) {
        highAttenuationList.push(t);
      }
    });

    return {
      tugasBaru,
      totalToday: todayTickets.length,
      revisionList,
      highAttenuationList
    };
  }, [todayTickets]);

  const prioritizedTodayTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = todayTickets.filter(t => {
      if (!q) return true;
      const addr = buildTicketAddressSearchHaystack(t);
      return (
        String(t.woNumber || '').toLowerCase().includes(q) ||
        String(t.customerName || '').toLowerCase().includes(q) ||
        String(t.idCustomer || t.customerId || '').toLowerCase().includes(q) ||
        addr.includes(q)
      );
    });

    const bucketOrder: Record<InstallerWoBucket, number> = {
      dalam_proses: 0,
      tugas_baru: 1,
      selesai: 2
    };

    return [...filtered].sort((a, b) => {
      const revA = getTicketCanonicalApprovalStatus(a) === 'REVISION' ? 0 : 1;
      const revB = getTicketCanonicalApprovalStatus(b) === 'REVISION' ? 0 : 1;
      if (revA !== revB) return revA - revB;

      const ba = bucketOrder[classifyInstallerWoBucket(a)];
      const bb = bucketOrder[classifyInstallerWoBucket(b)];
      if (ba !== bb) return ba - bb;

      return String(a.slotTime || '').localeCompare(String(b.slotTime || ''));
    });
  }, [todayTickets, searchQuery]);

  const primaryActionableTicket = useMemo(() => {
    return (
      prioritizedTodayTickets.find(t => classifyInstallerWoBucket(t) !== 'selesai') ||
      prioritizedTodayTickets[0] ||
      null
    );
  }, [prioritizedTodayTickets]);

  const newestAssignedTicket = useMemo(() => {
    return (
      prioritizedTodayTickets.find(
        t =>
          classifyInstallerWoBucket(t) === 'tugas_baru' &&
          (!primaryActionableTicket || t.id !== primaryActionableTicket.id || !primaryActionableTicket.checkInAt)
      ) || null
    );
  }, [prioritizedTodayTickets, primaryActionableTicket]);

  const derivedArea = useMemo(() => {
    if (currentUser.area) return currentUser.area;
    const areas = Array.from(new Set(todayTickets.map(t => t.clusterName || t.area).filter(Boolean)));
    return areas.slice(0, 2).join(' · ') || 'Area Penugasan';
  }, [currentUser.area, todayTickets]);

  const derivedLeader = useMemo(() => {
    const leaderName =
      primaryActionableTicket?.leaderName ||
      primaryActionableTicket?.corlapName ||
      todayTickets.find(t => t.leaderName || t.corlapName)?.leaderName ||
      '';
    const leaderObj = users.find(
      u =>
        u.role === 'leader' &&
        ((leaderName && u.name.toLowerCase() === leaderName.toLowerCase()) ||
          (currentUser.contractor && u.contractor?.toLowerCase() === currentUser.contractor.toLowerCase()))
    );
    return {
      name: leaderName || leaderObj?.name || 'Koordinator Lapangan',
      phone: leaderObj?.phone || ''
    };
  }, [primaryActionableTicket, todayTickets, users, currentUser.contractor]);

  const shortTodayLabel = useMemo(() => {
    return formatAppointmentDateDisplay(todayWIB) || todayWIB;
  }, [todayWIB]);

  const modalTargetTicket = useMemo(() => {
    if (modalTargetTicketId) {
      const found = todayTickets.find(t => t.id === modalTargetTicketId);
      if (found) return found;
    }
    return primaryActionableTicket;
  }, [modalTargetTicketId, todayTickets, primaryActionableTicket]);

  const handleOpenFullview = (ticket: Ticket, focus?: FullviewFocusSection) => {
    setFullviewFocusSection(focus);
    setFullviewTicket(ticket);
  };

  // Validate assignment & installer login before triggering existing Camera+GPS Check-In flow
  const handleTriggerCheckIn = (e: React.MouseEvent, ticket: Ticket) => {
    e.stopPropagation();
    if (!currentUser || !currentUser.id) {
      toast.error('Sesi login teknisi tidak valid. Silakan login ulang.', 'Validasi Login');
      return;
    }

    if (currentUser.role === 'installer') {
      if (!isTicketInInstallerScopeCanonicalClient(ticket, currentUser)) {
        toast.error('WO ini tidak ditugaskan ke akun Anda.', 'Validasi Assignment');
        return;
      }
    }

    setCheckInCameraTicket(ticket);
  };

  const handleSubmitHelp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalTargetTicket || isSubmittingHelp) return;
    const cleanNote = helpNote.trim();
    if (cleanNote.length < 5) {
      toast.warning('Tuliskan keterangan minimal 5 karakter.', 'Keterangan Wajib');
      return;
    }

    setIsSubmittingHelp(true);
    try {
      if (helpMode === 'reschedule') {
        const statusRes = await updateTicketStatus(
          modalTargetTicket.id,
          undefined,
          'Pending Technical',
          `Reschedule: ${cleanNote}`
        );
        if (!statusRes.success) {
          return;
        }
        const chatRes = await sendTicketMessage(
          modalTargetTicket.id,
          `[PERMINTAAN RESCHEDULE] ${cleanNote}`,
          [],
          'REQUEST'
        );
        if (!chatRes.success && chatRes.error) {
          toast.warning(chatRes.error, 'Status Disimpan (Pesan Tertunda)');
        } else {
          toast.success(`Permintaan reschedule WO ${modalTargetTicket.woNumber} dikirim ke Dispatch.`, 'Terkirim');
        }
      } else {
        const tag = helpMode === 'darurat' ? '[DARURAT LAPANGAN]' : '[BANTUAN KORLAP]';
        await sendTicketMessage(modalTargetTicket.id, `${tag} ${cleanNote}`, [], 'ISSUE');
        toast.success(`Pesan eskalasi WO ${modalTargetTicket.woNumber} terkirim via LiveChat.`, 'Terkirim');
      }
      setHelpNote('');
      setShowHelpModal(false);
    } finally {
      setIsSubmittingHelp(false);
    }
  };

  if (activeFullviewTicket) {
    return (
      <InstallerTicketFullview
        ticket={activeFullviewTicket}
        onBack={() => {
          setFullviewTicket(null);
          setFullviewFocusSection(undefined);
        }}
        onOpenWhatsApp={onOpenWhatsApp}
        initialFocusSection={fullviewFocusSection}
      />
    );
  }

  const hasImportantNotifications =
    summary.revisionList.length > 0 ||
    summary.highAttenuationList.length > 0 ||
    !isOnline ||
    pendingCount > 0;

  // Derived data for highlighted Pekerjaan Aktif card
  const activeHeroTicket =
    primaryActionableTicket && classifyInstallerWoBucket(primaryActionableTicket) !== 'selesai'
      ? primaryActionableTicket
      : null;

  const heroGuidance = activeHeroTicket ? getContinueWorkGuidance(activeHeroTicket) : null;
  const heroPhotosCount = activeHeroTicket ? getTicketPhotoEvidenceCount(activeHeroTicket) : 0;
  const heroOpmVal = activeHeroTicket
    ? parseNumericDbm(activeHeroTicket.technicalReport?.opticalPowerDbm || activeHeroTicket.rosetRedamanDbm)
    : null;
  const heroStepChecks = activeHeroTicket
    ? [
        { label: '1. Check-In', done: isTicketCheckedIn(activeHeroTicket) || Boolean(activeHeroTicket.checkInAt) },
        { label: '2. Foto', done: heroPhotosCount >= 3 },
        { label: '3. OPM & ONT', done: Boolean(heroOpmVal !== null && activeHeroTicket.ontSerialNumber) },
        { label: '4. BAST', done: Boolean(activeHeroTicket.checkOutAt || activeHeroTicket.customerSignatureUrl) }
      ]
    : [];

  const handleInstallerSync = async () => {
    if (isSyncingNow) return;
    setIsSyncingNow(true);
    try {
      await triggerRefresh(
        async () => {
          await Promise.all([refreshDatabaseData(), refreshKpiSummary()]);
        },
        'Refreshing Field Tasks...',
        'Menyinkronkan tugas lapangan dan KPI hari ini',
        { mode: 'banner' }
      );
      toast.success('Tugas hari ini dan KPI lapangan telah disinkronkan.');
    } catch {
      toast.error('Gagal menyinkronkan data tugas.');
    } finally {
      setIsSyncingNow(false);
    }
  };

  return (
    <div className="max-w-lg md:max-w-3xl lg:max-w-5xl mx-auto space-y-4 sm:space-y-5 pb-24 sm:pb-8 mj-page-enter">
      {/* =============================================================== */}
      {/* 1. UNIVERSAL FIELD OPERATIONS COMMAND HUB (Purple + Lilac)      */}
      {/* =============================================================== */}
      <DashboardCommandHub
        role="installer"
        headline="Tugas Lapangan"
        metadataItems={[
          shortTodayLabel,
          derivedArea,
          currentUser.contractor || null
        ]}
        statusIndicator={{
          status: isOnline ? 'ONLINE' : 'OFFLINE',
          title: 'Status Jaringan Lapangan'
        }}
        primaryAction={
          activeHeroTicket && !activeHeroTicket.checkInAt
            ? {
                id: 'installer_checkin',
                label: `Check-In ${activeHeroTicket.woNumber}`,
                icon: <Camera className="w-4 h-4" />,
                onClick: () => setCheckInCameraTicket(activeHeroTicket)
              }
            : activeHeroTicket && heroGuidance
            ? {
                id: 'installer_continue',
                label: heroGuidance.buttonLabel,
                icon: <ArrowRight className="w-4 h-4" />,
                onClick: () => handleOpenFullview(activeHeroTicket, heroGuidance.section)
              }
            : {
                id: 'installer_tasks',
                label: 'Buka Tugas Saya',
                icon: <Wrench className="w-4 h-4" />,
                badgeCount: summary.tugasBaru,
                onClick: () => handleNavigateBucket('tugas_baru')
              }
        }
        quickActions={[
          {
            id: 'installer_all_tasks',
            label: 'Tugas Saya',
            icon: <ClipboardList className="w-3.5 h-3.5" />,
            badgeCount: summary.totalToday,
            onClick: () => handleNavigateBucket('tugas_baru')
          },
          {
            id: 'installer_livechat',
            label: 'LiveChat',
            icon: <MessageSquare className="w-3.5 h-3.5" />,
            onClick: () => onNavigateTab('installer_chat', 'all')
          },
          {
            id: 'installer_sync',
            label: 'Refresh Data',
            icon: <RefreshCw className="w-3.5 h-3.5" />,
            loading: isSyncingNow,
            onClick: handleInstallerSync
          }
        ]}
      />

      {/* =============================================================== */}
      {/* 2. HIGHLIGHTED PEKERJAAN AKTIF HERO CARD                        */}
      {/* =============================================================== */}
      {activeHeroTicket && heroGuidance && (
        <section
          aria-label="Pekerjaan Aktif"
          className="rounded-[16px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] overflow-hidden"
        >
          {/* Crystal Violet / Dark Purple Header Strip */}
          <div className="bg-gradient-to-r from-[var(--theme-primary-deep)] via-[var(--theme-primary)] to-[var(--theme-secondary)] dark:from-[#160D29] dark:via-[#2D115B] dark:to-[#35105E] text-white px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-[#DAB9FF] animate-pulse shrink-0" />
              <span className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-secondary-soft)] dark:text-[#EEDBFF]">
                PEKERJAAN AKTIF
              </span>
              <span className="text-white/40">·</span>
              <span className="font-mono text-xs font-extrabold text-white truncate">
                {activeHeroTicket.woNumber}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/20 font-mono text-[10px] font-bold text-[var(--theme-secondary-soft)] dark:text-[#EEDBFF] shrink-0">
              {activeHeroTicket.slotTime || 'Hari Ini'}
            </span>
          </div>

          <div className="p-4 space-y-3.5">
            {/* Customer & Category Row + Full-width Formatted Address */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="font-display font-extrabold text-base sm:text-lg text-[var(--theme-text-primary)] dark:text-[#f5eeff] leading-snug whitespace-normal break-words min-w-0 flex-1">
                  {activeHeroTicket.customerName}
                </h2>
                <span className="px-2.5 py-1 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] border border-[var(--theme-border)] dark:border-[#4B386B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-mono text-[10px] font-bold shrink-0">
                  {activeHeroTicket.ticketCategory || activeHeroTicket.appointmentType || 'PSB'}
                </span>
              </div>
              <div className="rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] p-2.5">
                <WorkOrderAddressBlock
                  ticket={activeHeroTicket}
                  variant="card"
                  fallbackText="Alamat belum tersedia"
                />
              </div>
            </div>

            {/* 4-Step Progres Lapangan Tracker */}
            <div className="rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] p-3 space-y-2">
              <div className="flex items-center justify-between text-[10.5px] font-bold">
                <span className="uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  Progres Lapangan
                </span>
                <span className="font-mono text-[var(--theme-text-secondary)] dark:text-[#C4B5D6]">
                  {heroGuidance.stageLabel}
                </span>
              </div>
              <div className="grid grid-cols-2 min-[400px]:grid-cols-4 gap-1.5">
                {heroStepChecks.map(step => (
                  <div
                    key={step.label}
                    className={`px-2 py-1.5 rounded-lg border text-center text-[10px] font-bold leading-tight break-normal ${
                      step.done
                        ? 'bg-[#E4F5EC] dark:bg-emerald-950/50 text-[#218A63] dark:text-emerald-300 border-[#B7E4CC] dark:border-emerald-700/60'
                        : 'bg-white dark:bg-[#1E1238] text-[var(--theme-text-secondary)] dark:text-[#A79BC0] border-[var(--theme-border)] dark:border-[#35105E]'
                    }`}
                  >
                    {step.label}
                  </div>
                ))}
              </div>
            </div>

            {/* Distribution Point + DW Strip */}
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 text-xs">
              <div className="min-w-0 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] px-3 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">
                  Titik Distribusi (ODP/FAT)
                </span>
                <span className="font-mono font-extrabold text-xs text-[var(--theme-text-primary)] dark:text-[#f5eeff] break-words block mt-0.5">
                  {activeHeroTicket.fatCode || activeHeroTicket.fdtCode || 'Belum Diset'}
                  {activeHeroTicket.fatPort ? ` · P${activeHeroTicket.fatPort}` : ''}
                </span>
              </div>
              <div className="min-w-0 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] px-3 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">
                  Est. DW / Redaman
                </span>
                <span className="font-mono font-extrabold text-xs text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] break-words block mt-0.5">
                  {activeHeroTicket.dropcoreLength ? `${activeHeroTicket.dropcoreLength}m DW` : 'DW -'}
                  {heroOpmVal !== null ? ` · ${heroOpmVal} dBm` : ''}
                </span>
              </div>
            </div>

            {/* Primary & Secondary 3D Actions */}
            <div className="space-y-2 pt-0.5">
              {!isTicketCheckedIn(activeHeroTicket) && !activeHeroTicket.checkInAt ? (
                <button
                  type="button"
                  onClick={e => handleTriggerCheckIn(e, activeHeroTicket)}
                  className="mj-btn-installer-primary w-full min-h-12 px-4 py-3 text-xs sm:text-sm font-extrabold gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>Check-In Lokasi GPS Sekarang</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenFullview(activeHeroTicket, heroGuidance.section)}
                  className="mj-btn-installer-primary w-full min-h-12 px-4 py-3 text-xs sm:text-sm font-extrabold gap-2 cursor-pointer"
                >
                  <span>Lanjutkan Pekerjaan ({heroGuidance.buttonLabel})</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (
                      isValidCoordinatePair(
                        activeHeroTicket.houseLocation?.latitude,
                        activeHeroTicket.houseLocation?.longitude
                      )
                    ) {
                      openCoordinatesInGoogleMaps(
                        activeHeroTicket.houseLocation!.latitude,
                        activeHeroTicket.houseLocation!.longitude
                      );
                    } else {
                      openCustomerAddressInGoogleMaps(activeHeroTicket, () => {
                        toast.warning('Alamat pelanggan belum tersedia untuk Google Maps.', 'Google Maps');
                      });
                    }
                  }}
                  className="mj-btn-installer-neutral w-full px-3 py-2 text-xs font-bold gap-1.5 cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span>Maps Rute</span>
                </button>

                <button
                  type="button"
                  disabled={!activeHeroTicket.customerPhone}
                  onClick={() => onOpenWhatsApp(activeHeroTicket)}
                  className="mj-btn-installer-success w-full px-3 py-2 text-xs font-bold gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                  <span>WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =============================================================== */}
      {/* 3. ALERT PENUGASAN BARU MASUK (IF UNSTARTED TASK EXISTS)        */}
      {/* =============================================================== */}
      {newestAssignedTicket && (
        <section className="rounded-2xl bg-gradient-to-r from-[var(--theme-primary-deep)] via-[var(--theme-primary)] to-[#58149C] dark:from-[#2D115B] dark:via-[#35105E] dark:to-[#480123] text-white p-4 shadow-md border border-[var(--theme-primary-border)]/40 dark:border-[#A380FE]/30 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px] font-mono font-extrabold uppercase tracking-wider text-[var(--theme-secondary-soft)] dark:text-[#EEDBFF]">
              <Sparkles className="w-3 h-3" />
              <span>Penugasan Baru Masuk ({summary.tugasBaru} WO)</span>
            </div>
            <span className="font-mono text-[11px] font-bold text-[var(--theme-secondary-soft)] dark:text-[#DAB9FF]">
              {newestAssignedTicket.slotTime || 'Hari Ini'}
            </span>
          </div>

          <div className="min-w-0">
            <div className="font-mono text-xs font-bold text-[var(--theme-secondary-soft)] dark:text-[#DAB9FF]">
              {newestAssignedTicket.woNumber}
            </div>
            <h3 className="font-display font-extrabold text-sm sm:text-base text-white leading-snug whitespace-normal break-words">
              {newestAssignedTicket.customerName}
            </h3>
            <div className="mt-1">
              <WorkOrderAddressBlock
                ticket={newestAssignedTicket}
                variant="banner"
                showIcon={false}
                fallbackText="Alamat siap dicek di detail WO"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={e => handleTriggerCheckIn(e, newestAssignedTicket)}
              className="mj-btn-installer-primary mj-btn-compact flex-1 px-3 py-2 text-xs font-extrabold gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>Terima &amp; Mulai Kerjakan</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenFullview(newestAssignedTicket)}
              className="mj-btn-installer-neutral mj-btn-compact px-3.5 py-2 text-xs font-bold gap-1.5 cursor-pointer shrink-0"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>Detail</span>
            </button>
          </div>
        </section>
      )}

      {/* =============================================================== */}
      {/* 4. RINGKASAN 4 KPI UTAMA + TAMPILAN LANJUTAN MATRIKS 6 STATUS   */}
      {/* =============================================================== */}
      <section aria-label="Ringkasan KPI Teknisi dan Matriks 6 Status" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="min-w-0">
            <h2 className="mj-headline-md text-[var(--mj-text-primary)] leading-tight">
              Ringkasan KPI Tugas
            </h2>
            <p className="mj-body-sm text-[var(--mj-text-secondary)] mt-0.5">
              4 Status Utama Teknisi · {shortTodayLabel}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <KpiFreshnessBadge
              status={freshnessStatus}
              lastUpdatedAt={lastKpiUpdatedAt}
              errorMessage={kpiError}
              isRefreshing={Boolean(isKpiLoading)}
              compact
            />
            <button
              type="button"
              onClick={() => refreshKpiSummary().catch(() => {})}
              disabled={isKpiLoading}
              aria-label="Muat Ulang KPI Tugas Teknisi"
              className={`mj-btn-installer-neutral mj-btn-xs px-2.5 py-1.5 text-[11px] font-bold gap-1.5 shrink-0 cursor-pointer ${
                isKpiLoading ? 'mj-btn-loading' : ''
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[var(--mj-primary-interactive)] ${isKpiLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {kpiError && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
              freshnessStatus === 'STALE'
                ? 'bg-[var(--mj-stitch-warn-bg)] border-[var(--mj-status-warning-border)] text-[var(--mj-stitch-warn-fg)]'
                : 'bg-[var(--mj-stitch-danger-bg)] border-[var(--mj-status-danger-border)] text-[var(--mj-stitch-danger-fg)]'
            }`}
          >
            <span className="truncate font-semibold">
              {freshnessStatus === 'STALE'
                ? `Data KPI STALE (snapshot terakhir) — pembaruan gagal: ${kpiError}`
                : `Data KPI server gagal dimuat: ${kpiError}`}
            </span>
            <button
              type="button"
              onClick={() => refreshKpiSummary().catch(() => {})}
              className="mj-btn-installer-warning mj-btn-xs px-2.5 py-1 text-[11px] font-bold shrink-0 cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        )}

        <TotalWoDonutIndicator
          testId="installer-total-wo-donut"
          title="WO Distribution Mix"
          badgeLabel="Today"
          scopeLabel={derivedArea}
          totalWo={installerKpiCounts.totalToday}
          completedCount={installerKpiCounts.approvedDone}
          counts={installerKpiCounts}
          tickets={
            !isBackendSummaryMatched || todayTickets.length === installerKpiCounts.totalToday
              ? todayTickets
              : undefined
          }
          freshnessStatus={freshnessStatus}
          isLoading={!kpiSummary && (isKpiLoading || (isDataLoading && myAllAssignedTickets.length === 0))}
          onTotalClick={() => handleFieldKpiDrillDown('total_today')}
          isTotalSelected={activeFilterKey === 'total_today'}
          showSegmentLegend
        />

        {/* 4 Primary KPIs (2 cols mobile, 4 cols desktop) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 items-stretch">
          {INSTALLER_PRIMARY_KPI_KEYS.map(item => {
            const IconComp = KPI_ICON_MAP[item.icon];
            const valueMap: Record<typeof item.id, number> = {
              tugas_baru: primaryKpiCounts.tugasBaru,
              checkin: primaryKpiCounts.checkIn,
              selesai: primaryKpiCounts.selesai,
              kendala: primaryKpiCounts.kendala
            };
            const val = valueMap[item.id];
            const isActionAttention = !isKpiHardError && item.id === 'kendala' && val > 0;
            const itemFamily = KPI_DEFINITIONS[item.filterKey]?.family || 'work';
            const toneStyle = getKpiToneStyles(item.tone, isActionAttention, itemFamily);
            const showSkeleton = !kpiSummary && (isKpiLoading || (isDataLoading && myAllAssignedTickets.length === 0));
            const cardTone = mapKpiToneToCardTone(item.tone, isActionAttention);
            const isSelected = activeFilterKey === item.filterKey;
            const actionBorderClass = isActionAttention
              ? cardTone === 'danger'
                ? 'mj-stitch-kpi-card--action-danger'
                : 'mj-stitch-kpi-card--action-warn'
              : undefined;

            return (
              <KpiCard
                key={item.id}
                size="compact"
                interactive
                selectable
                selectionMode="navigation"
                selected={isSelected}
                isLoading={showSkeleton}
                kpiFamily={itemFamily}
                tone={cardTone}
                className={actionBorderClass}
                icon={IconComp}
                title={item.label}
                context={item.sublabel}
                contextTone={isActionAttention ? 'status' : 'secondary'}
                familyTag={
                  toneStyle.cornerTag ? (
                    <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider leading-none ${toneStyle.cornerTagCls}`}>
                      {toneStyle.cornerTag}
                    </span>
                  ) : undefined
                }
                value={
                  <AnimatedCount
                    value={isKpiHardError ? null : val}
                    isLoading={showSkeleton}
                    loadingPlaceholder={
                      <span className="inline-block h-5 sm:h-6 w-10 rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
                    }
                  />
                }
                valueSuffix={
                  isKpiHardError ? (
                    <span className="mj-label-sm text-[var(--mj-stitch-danger-fg)]">Tidak tersedia</span>
                  ) : isActionAttention ? (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)] mj-label-sm">
                      Perlu Aksi
                    </span>
                  ) : (
                    <span className="mj-label-sm text-[var(--mj-text-secondary)]">WO</span>
                  )
                }
                ariaLabel={
                  isKpiHardError
                    ? `${item.label}: Data tidak tersedia (ERROR)`
                    : `${item.label}: ${val} WO — ${item.sublabel}`
                }
                onClick={() => handleFieldKpiDrillDown(item.filterKey)}
              />
            );
          })}
        </div>

        {/* Collapsible Advanced Matrix: Field Dispatch 6-Status Matrix (Collapsed by default) */}
        <div className="rounded-[14px] border border-[var(--mj-border-card)] border-b-2 bg-[var(--mj-surface-card)] shadow-[var(--mj-kpi-shadow-default)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvancedFieldMatrix(prev => !prev)}
            aria-expanded={showAdvancedFieldMatrix}
            className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--mj-surface-soft)] transition-colors"
          >
            <div className="min-w-0">
              <span className="mj-title-sm text-[var(--mj-text-primary)] block">
                Tampilan Lanjutan: Field Dispatch Matriks 6 Status
              </span>
              <span className="mj-body-sm text-[var(--mj-text-secondary)] block">
                Rincian Check-in, Complete, Tugas Baru, Reschedule, Pending, dan Cancel
              </span>
            </div>
            <ChevronDown
              className={`w-4 h-4 shrink-0 text-[var(--mj-primary-interactive)] transition-transform duration-200 ${
                showAdvancedFieldMatrix ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showAdvancedFieldMatrix && (
            <div className="p-3 pt-2.5 border-t border-[var(--mj-border-card)] bg-[var(--mj-surface-soft)]/50 grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3 items-stretch">
              {INSTALLER_FIELD_MATRIX_KEYS.map(key => {
                const def = KPI_DEFINITIONS[key];
                const IconComp = KPI_ICON_MAP[def.icon];
                const matrixValueMap: Record<string, number> = {
                  field_checkin: fieldDispatchCounts.checkIn,
                  field_complete: fieldDispatchCounts.complete,
                  field_requested: fieldDispatchCounts.requested,
                  field_reschedule: fieldDispatchCounts.reschedule,
                  field_pending: fieldDispatchCounts.pending,
                  field_cancel: fieldDispatchCounts.cancel
                };
                const value = matrixValueMap[key] ?? 0;
                const isActionAttention =
                  !isKpiHardError && (key === 'field_pending' || key === 'field_cancel') && value > 0;
                const defFamily = def.family || 'work';
                const toneStyle = getKpiToneStyles(def.tone, isActionAttention, defFamily);
                const showSkeleton = !kpiSummary && (isKpiLoading || (isDataLoading && myAllAssignedTickets.length === 0));
                const cardTone = mapKpiToneToCardTone(def.tone, isActionAttention);
                const isSelected = activeFilterKey === key;
                const actionBorderClass = isActionAttention
                  ? cardTone === 'danger'
                    ? 'mj-stitch-kpi-card--action-danger'
                    : 'mj-stitch-kpi-card--action-warn'
                  : undefined;

                return (
                  <KpiCard
                    key={key}
                    size="compact"
                    interactive
                    selectable
                    selectionMode="navigation"
                    selected={isSelected}
                    isLoading={showSkeleton}
                    kpiFamily={defFamily}
                    tone={cardTone}
                    className={actionBorderClass}
                    icon={IconComp}
                    title={def.label}
                    context={def.sublabel}
                    contextTone={isActionAttention ? 'status' : 'secondary'}
                    familyTag={
                      toneStyle.cornerTag ? (
                        <span className={`inline-block px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider leading-none ${toneStyle.cornerTagCls}`}>
                          {toneStyle.cornerTag}
                        </span>
                      ) : undefined
                    }
                    value={
                      <AnimatedCount
                        value={isKpiHardError ? null : value}
                        isLoading={showSkeleton}
                        loadingPlaceholder={
                          <span className="inline-block h-5 sm:h-6 w-8 rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
                        }
                      />
                    }
                    valueSuffix={
                      isKpiHardError ? (
                        <span className="mj-label-sm text-[var(--mj-stitch-danger-fg)]">Tidak tersedia</span>
                      ) : (
                        <span className="mj-label-sm text-[var(--mj-text-secondary)]">WO</span>
                      )
                    }
                    ariaLabel={
                      isKpiHardError
                        ? `${def.label}: Data tidak tersedia (ERROR)`
                        : `${def.label}: ${value} WO — ${def.sublabel}`
                    }
                    onClick={() => handleFieldKpiDrillDown(key)}
                  />
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* =============================================================== */}
      {/* 6. NOTIFIKASI PENTING (ONLY SHOWN WHEN RELEVANT)                */}
      {/* =============================================================== */}
      {hasImportantNotifications && (
        <section className="card-3d-lavender rounded-2xl p-3.5 space-y-2 border-[#F2CF95] dark:border-amber-700/60">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--theme-text-primary)] dark:text-[#f5eeff]">
            <Bell className="w-4 h-4 text-[#9D661F] dark:text-amber-300" />
            <span>Notifikasi Penting</span>
          </div>

          <div className="space-y-2">
            {summary.revisionList.map(t => (
              <div
                key={`rev_${t.id}`}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#FCE9EB] dark:bg-rose-950/40 border border-[#F3C5CA] dark:border-rose-800/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#9B2C37] dark:text-rose-300 block truncate">
                    Revisi Report: {t.woNumber} · {t.customerName}
                  </span>
                  <span className="text-[11px] text-[#9B2C37]/90 dark:text-rose-200 block truncate">
                    {t.rejectionReason || t.progressReports?.[0]?.revisionReason || 'Perlu perbaikan laporan oleh teknisi'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenFullview(t, 'report')}
                  className="mj-btn-installer-danger mj-btn-xs px-2.5 py-1.5 text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Perbaiki
                </button>
              </div>
            ))}

            {summary.highAttenuationList.map(t => (
              <div
                key={`opm_${t.id}`}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#FFF2D9] dark:bg-amber-950/40 border border-[#F2CF95] dark:border-amber-700/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#9D661F] dark:text-amber-300 block truncate">
                    Redaman OPM Tinggi ({t.technicalReport?.opticalPowerDbm || t.rosetRedamanDbm} dBm)
                  </span>
                  <span className="text-[11px] text-[#9D661F] dark:text-amber-200 block truncate">
                    {t.woNumber} · {t.customerName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenFullview(t, 'installation')}
                  className="mj-btn-installer-warning mj-btn-xs px-2.5 py-1.5 text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Cek Teknis
                </button>
              </div>
            ))}

            {(!isOnline || pendingCount > 0) && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] px-3 py-2 text-xs">
                <span className="text-[var(--theme-text-primary)] dark:text-[#f5eeff] font-medium truncate">
                  {!isOnline
                    ? `Offline (${pendingCount} perubahan tersimpan lokal)`
                    : failedCount > 0
                    ? `${failedCount} data gagal dikirim ke server`
                    : `${pendingCount} antrean menunggu sinkronisasi`}
                </span>
                {isOnline && (failedCount > 0 || pendingCount > 0) && (
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => void (failedCount > 0 ? retryFailed() : syncNow('manual'))}
                    className="mj-btn-installer-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {isSyncing ? 'Sync...' : 'Retry'}
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* =============================================================== */}
      {/* 7. JADWAL TUGAS HARI INI (COMPACT SLOT LIST + QUICK TOOLS)      */}
      {/* =============================================================== */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--mj-primary-interactive)]" />
            <h2 className="mj-headline-md text-[var(--mj-text-primary)]">
              Jadwal Tugas Hari Ini ({prioritizedTodayTickets.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => handleNavigateBucket('tugas_baru')}
            className="mj-label-lg text-[var(--mj-primary-interactive)] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Daftar Tugas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Debossed Search */}
        {todayTickets.length > 0 && (
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--mj-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Cari No. WO, Customer, Alamat, ID Pelanggan..."
              className="tactile-debossed-input w-full min-h-[44px] pl-9 pr-8 py-2 bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] rounded-[12px] mj-body-md text-[var(--mj-text-primary)] placeholder:text-[var(--mj-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--mj-primary-interactive)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--mj-text-secondary)] hover:text-[var(--mj-text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {prioritizedTodayTickets.length === 0 ? (
          <div className="rounded-[16px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] px-4 py-3 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Wrench className="w-4 h-4 text-[var(--mj-primary-interactive)] shrink-0" />
              <span className="mj-body-md font-semibold text-[var(--mj-text-primary)] truncate">
                {todayTickets.length === 0 ? 'Belum ada appointment hari ini.' : 'Tidak ada WO yang cocok dengan pencarian.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => (searchQuery ? setSearchQuery('') : handleNavigateBucket('tugas_baru'))}
              className="mj-btn-installer-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold shrink-0 cursor-pointer"
            >
              {searchQuery ? 'Reset' : 'Daftar Tugas'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            {prioritizedTodayTickets.map(ticket => {
              const bucket = classifyInstallerWoBucket(ticket);
              const guidance = getContinueWorkGuidance(ticket);
              const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);
              const canonicalReport = getTicketCanonicalReportStatus(ticket);
              const photoCount = getTicketPhotoEvidenceCount(ticket);
              const opmMeasured = parseNumericDbm(ticket.technicalReport?.opticalPowerDbm || ticket.rosetRedamanDbm);
              const workTypeLabel = ticket.ticketCategory || ticket.appointmentType || 'New Installation';
              const hasHouseGps = isValidCoordinatePair(
                ticket.houseLocation?.latitude,
                ticket.houseLocation?.longitude
              );

              return (
                <article
                  key={ticket.id}
                  onClick={() =>
                    handleOpenFullview(ticket, bucket === 'dalam_proses' ? guidance.section : undefined)
                  }
                  className="rounded-[16px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] hover:border-[var(--mj-border-hover)] hover:shadow-[var(--mj-kpi-shadow-hover)] p-4 space-y-3 transition-all cursor-pointer flex flex-col justify-between"
                >
                  {/* Top Row: Left Slot Time / Checkmark Block + Main WO Meta + Right Chevron */}
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-14 shrink-0 rounded-[12px] px-1.5 py-2 text-center border ${
                        bucket === 'selesai'
                          ? 'bg-[var(--mj-stitch-ok-bg)] border-[var(--mj-status-success-border)] text-[var(--mj-stitch-ok-fg)]'
                          : bucket === 'dalam_proses'
                          ? 'bg-[var(--mj-primary-interactive)] border-[var(--mj-primary-strong-interactive)] text-[var(--mj-on-primary-interactive)]'
                          : 'bg-[var(--mj-surface-soft)] border-[var(--mj-border-card)] text-[var(--mj-primary-interactive)]'
                      }`}
                    >
                      {bucket === 'selesai' ? (
                        <CheckCircle2 className="w-4 h-4 mx-auto" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 mx-auto opacity-80" />
                      )}
                      <span className="mj-mono-sm text-[10px] font-bold block mt-0.5 truncate tabular-nums">
                        {ticket.slotTime ? ticket.slotTime.split('-')[0].trim() : 'HARI INI'}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="mj-mono-sm font-bold text-[var(--mj-primary-interactive)] break-words min-w-0">
                          {ticket.woNumber}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {opmMeasured !== null && (
                            <span
                              className={`px-1.5 py-0.5 rounded-full mj-mono-sm text-[10px] font-bold ${
                                opmMeasured < -24 || opmMeasured > -15
                                  ? 'bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)]'
                                  : 'bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)]'
                              }`}
                            >
                              {opmMeasured} dBm
                            </span>
                          )}
                          <ChevronRight className="w-4 h-4 text-[var(--mj-text-secondary)]" />
                        </div>
                      </div>

                      <h3 className="mj-title-sm text-[var(--mj-text-primary)] leading-snug whitespace-normal break-words">
                        {ticket.customerName}
                      </h3>
                    </div>
                  </div>

                  {/* Full-width Structured Address Well */}
                  <div className="rounded-[12px] bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] px-3 py-2">
                    <WorkOrderAddressBlock
                      ticket={ticket}
                      variant="card"
                      fallbackText="Alamat belum tersedia"
                    />
                  </div>

                  {/* Status Badges + Tech Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] rounded-[12px] px-3 py-2 mj-body-sm text-[var(--mj-text-secondary)]">
                    {(() => {
                      const cardBadges = resolveWorkOrderHeaderStatusBadges({
                        statusWOInstaller: ticket.statusWOInstaller || 'Assigned',
                        canonicalReport: bucket === 'selesai' ? canonicalReport : 'NONE',
                        displayRole: 'installer'
                      });
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <StatusBadge
                            status={cardBadges.primaryWorkStatus.status}
                            variant={cardBadges.primaryWorkStatus.variant}
                            displayRole={cardBadges.primaryWorkStatus.displayRole}
                          />
                          {canonicalApproval === 'REVISION' && <StatusApprovalBadge status="REVISION" />}
                          {cardBadges.secondaryReportStatus && (
                            <StatusBadge status={cardBadges.secondaryReportStatus} variant="report" />
                          )}
                          <span className="truncate font-medium hidden sm:inline">· {workTypeLabel}</span>
                        </div>
                      );
                    })()}
                    <span className="mj-mono-sm shrink-0 text-[var(--mj-primary-interactive)] font-bold">
                      {bucket === 'dalam_proses'
                        ? `Foto ${photoCount}/${PHOTO_SLOT_DEFINITIONS.length}`
                        : bucket === 'selesai' && ticket.checkOutAt
                        ? `Selesai ${formatJakartaTimeOnly(ticket.checkOutAt)}`
                        : ticket.fatCode || 'FAT -'}
                    </span>
                  </div>

                  {/* Action Footer */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          if (hasHouseGps) {
                            openCoordinatesInGoogleMaps(
                              ticket.houseLocation!.latitude,
                              ticket.houseLocation!.longitude
                            );
                          } else {
                            openCustomerAddressInGoogleMaps(ticket, () => {
                              toast.warning('Alamat pelanggan belum tersedia untuk Google Maps.', 'Google Maps');
                            });
                          }
                        }}
                        aria-label="Google Maps"
                        className="mj-btn-icon-3d-installer w-11 h-11 cursor-pointer"
                      >
                        <Navigation className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={!ticket.customerPhone}
                        onClick={e => {
                          e.stopPropagation();
                          onOpenWhatsApp(ticket);
                        }}
                        aria-label="WhatsApp Pelanggan"
                        className="mj-btn-icon-3d-wa w-11 h-11 cursor-pointer"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </button>
                    </div>

                    {bucket === 'selesai' ? (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleOpenFullview(ticket);
                        }}
                        className="mj-btn-installer-neutral min-h-[44px] px-4 py-2 text-xs font-bold gap-1.5 cursor-pointer shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>LIHAT DETAIL</span>
                      </button>
                    ) : bucket === 'tugas_baru' || !ticket.checkInAt ? (
                      <button
                        type="button"
                        onClick={e => handleTriggerCheckIn(e, ticket)}
                        className="mj-btn-installer-primary min-h-[44px] px-4 py-2 text-xs font-bold gap-1.5 cursor-pointer shrink-0"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>CHECK-IN</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleOpenFullview(ticket, guidance.section);
                        }}
                        className="mj-btn-installer-primary min-h-[44px] px-4 py-2 text-xs font-bold gap-1.5 cursor-pointer shrink-0"
                      >
                        <span>{guidance.buttonLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* =============================================================== */}
      {/* 8. QUICK FIELD TOOLS + BANTUAN KORLAP                           */}
      {/* =============================================================== */}
      <section className="space-y-2.5 pt-1">
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (primaryActionableTicket) {
                handleOpenFullview(primaryActionableTicket, 'installation');
              } else {
                handleNavigateBucket('dalam_proses');
              }
            }}
            className="mj-btn-installer-neutral min-h-[44px] px-3.5 py-2.5 text-xs font-bold gap-2 cursor-pointer"
          >
            <QrCode className="w-4 h-4 shrink-0 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
            <span className="leading-tight break-normal text-center">Scan Serial ONT</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (primaryActionableTicket) {
                handleOpenFullview(primaryActionableTicket, 'installation');
              } else {
                handleNavigateBucket('dalam_proses');
              }
            }}
            className="mj-btn-installer-neutral min-h-[44px] px-3.5 py-2.5 text-xs font-bold gap-2 cursor-pointer"
          >
            <Gauge className="w-4 h-4 shrink-0 text-[var(--mj-primary-interactive)] dark:text-[#DAB9FF]" />
            <span className="leading-tight break-normal text-center">Kalibrasi OPM</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleNavigateBucket('tugas_baru')}
            className="mj-btn-installer-primary w-full px-4 py-2.5 text-xs font-bold gap-2 cursor-pointer"
          >
            <Wrench className="w-4 h-4 shrink-0" />
            <span>Buka Daftar Tugas Saya</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (primaryActionableTicket) {
                setModalTargetTicketId(primaryActionableTicket.id);
                setHelpMode('korlap');
                setShowHelpModal(true);
              } else {
                onNavigateTab('installer_chat', 'all');
              }
            }}
            className="mj-btn-installer-secondary w-full px-4 py-2.5 text-xs font-bold gap-2 cursor-pointer"
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            <span>Bantuan Korlap / Kendala</span>
          </button>
        </div>
      </section>

      {/* ================================================================= */}
      {/* MODAL: BANTUAN KORLAP / RESCHEDULE / DARURAT                      */}
      {/* ================================================================= */}
      <ResponsiveModal
        isOpen={Boolean(showHelpModal && modalTargetTicket)}
        onClose={() => setShowHelpModal(false)}
        size="sm"
        mobileVariant="sheet"
        zIndexClass="z-60"
        icon={<HelpCircle className="w-5 h-5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />}
        title="Bantuan Korlap & Kendala"
        subtitle={
          modalTargetTicket
            ? `${modalTargetTicket.woNumber} · ${modalTargetTicket.customerName}`
            : undefined
        }
      >
        {modalTargetTicket && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
              <button
                type="button"
                onClick={() => setHelpMode('korlap')}
                className={`min-h-[38px] py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                  helpMode === 'korlap'
                    ? 'bg-white dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shadow-2xs'
                    : 'text-[var(--theme-text-secondary)] dark:text-[#A79BC0]'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Korlap</span>
              </button>
              <button
                type="button"
                onClick={() => setHelpMode('reschedule')}
                className={`min-h-[38px] py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                  helpMode === 'reschedule'
                    ? 'bg-white dark:bg-[#2A194B] text-[#9D661F] dark:text-amber-300 shadow-2xs'
                    : 'text-[var(--theme-text-secondary)] dark:text-[#A79BC0]'
                }`}
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Reschedule</span>
              </button>
              <button
                type="button"
                onClick={() => setHelpMode('darurat')}
                className={`min-h-[38px] py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                  helpMode === 'darurat'
                    ? 'bg-white dark:bg-[#2A194B] text-[#9B2C37] dark:text-rose-300 shadow-2xs'
                    : 'text-[var(--theme-text-secondary)] dark:text-[#A79BC0]'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Darurat</span>
              </button>
            </div>

            {derivedLeader.phone && (
              <a
                href={`tel:${derivedLeader.phone}`}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-xs font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Phone className="w-4 h-4 shrink-0" />
                  <span>Telepon Korlap ({derivedLeader.name})</span>
                </span>
                <span className="font-mono text-[11px] shrink-0">{derivedLeader.phone}</span>
              </a>
            )}

            <form onSubmit={handleSubmitHelp} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text-primary)] dark:text-[#f5eeff] mb-1">
                  {helpMode === 'darurat'
                    ? 'Laporan Darurat (Kirim ke Dispatch & Korlap)'
                    : helpMode === 'reschedule'
                    ? 'Alasan Reschedule Pelanggan'
                    : 'Pesan Kendala / Bantuan Korlap'}
                </label>
                <textarea
                  rows={3}
                  required
                  value={helpNote}
                  onChange={e => setHelpNote(e.target.value)}
                  placeholder="Tuliskan detail kondisi lapangan secara jelas..."
                  className="w-full p-3 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] text-xs text-[var(--theme-text-primary)] dark:text-[#f5eeff] placeholder:text-[var(--theme-text-muted)] dark:placeholder:text-[#A79BC0] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#58149c]"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHelpModal(false)}
                  className="mj-btn-installer-neutral flex-1 text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingHelp || helpNote.trim().length < 5}
                  className={`flex-1 text-xs font-bold gap-1.5 cursor-pointer ${
                    helpMode === 'darurat'
                      ? 'mj-btn-installer-danger'
                      : 'mj-btn-installer-primary'
                  } ${isSubmittingHelp ? 'mj-btn-loading' : ''}`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSubmittingHelp ? 'Mengirim...' : 'Kirim Laporan'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </ResponsiveModal>

      {checkInCameraTicket && (
        <GeoTagCameraCheckInModal
          isOpen={Boolean(checkInCameraTicket)}
          onClose={() => setCheckInCameraTicket(null)}
          ticket={checkInCameraTicket}
          onCheckInSuccess={() => {
            setCheckInCameraTicket(null);
            refreshKpiSummary();
          }}
        />
      )}
    </div>
  );
};
