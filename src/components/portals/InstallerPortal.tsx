import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import { supabaseDb } from '../../services/supabaseDb';
import { Ticket, WOKpiFilterKey } from '../../types/index.ts';
import { StatusInstallerBadge, StatusWhatsAppBadge, StatusApprovalBadge, StatusBadge } from '../common/Badge';
import { TicketLiveChat } from '../chat/TicketLiveChat';
import { InstallerTicketFullview, FullviewFocusSection } from './InstallerTicketFullview';
import { WorkOrderAddressBlock } from './WorkOrderAddressBlock';
import { buildTicketAddressSearchHaystack } from '../../utils/addressFormatter';
import { TactileAlertBanner } from '../common/TactileAlertBanner';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { GeoTagCameraCheckInModal } from '../camera/GeoTagCameraCheckInModal';
import { AnimatedCount } from '../common/AnimatedCount';
import {
  matchesKpiFilter,
  KPI_FILTER_LABELS,
  isTicketClosed,
  getTicketCanonicalApprovalStatus,
  getTicketCanonicalReportStatus,
  dedupeTicketsByCanonicalId,
  isTicketVisibleToInstallerToday,
  isTicketInInstallerScopeCanonicalClient,
  classifyInstallerStatus,
  classifyInstallerWoBucket,
  classifyInstallerWoTab,
  type WoHeaderTab,
  type InstallerWoBucket,
  type StatusFilterCategory
} from '../../services/woLifecycleService';
export { classifyInstallerStatus, classifyInstallerWoBucket, classifyInstallerWoTab };
export type { InstallerWoBucket, StatusFilterCategory, WoHeaderTab };
import { WorkOrderHeader } from './WorkOrderHeader';
import { WorkOrderToolbar, type WorkOrderSortBy } from './WorkOrderToolbar';
import { formatAppointmentDateDisplay } from '../../services/appointmentDateParser';
import { openCustomerAddressInGoogleMaps, openCoordinatesInGoogleMaps, isValidCoordinatePair } from '../../services/mapsService';
import { formatJakartaTimeOnly } from '../../services/workSessionService';
import { PHOTO_SLOT_DEFINITIONS } from './fullview/types';
import { evaluatePhotoEvidenceCompleteness } from '../../utils/photoEvidenceValidation';
import { InstallerSlotTimeBadge } from './InstallerSlotTimeBadge';
import { getVisibleInstallerCardWorkType } from '../../utils/installerTicketCardHelpers';
import {
  Wrench,
  Phone,
  MessageSquare,
  Navigation,
  FileText,
  Clock,
  Camera,
  RefreshCw,
  WifiOff,
  Eye,
  ArrowRight,
  ShieldCheck,
  Gauge
} from 'lucide-react';

interface InstallerPortalProps {
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp: (ticket: Ticket) => void;
  initialFilter?: StatusFilterCategory;
}

function parseNumericDbm(raw?: string | number | null): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/[^\d.-]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getTicketPhotoEvidenceCount(ticket: Ticket): number {
  if (Array.isArray(ticket.technicalReport?.photoSlots) && ticket.technicalReport!.photoSlots.length > 0) {
    return evaluatePhotoEvidenceCompleteness(ticket.technicalReport!.photoSlots).verifiedTotalCount;
  }
  if (typeof ticket.photoEvidenceCount === 'number' && ticket.photoEvidenceCount > 0) {
    return ticket.photoEvidenceCount;
  }
  if (Array.isArray(ticket.technicalReport?.photos)) {
    return ticket.technicalReport!.photos.length;
  }
  return 0;
}

export interface ContinueWorkGuidance {
  section: FullviewFocusSection;
  buttonLabel: string;
  stageLabel: string;
  installDone: boolean;
  photosDone: boolean;
  reportDone: boolean;
  photoCount: number;
}

export const getContinueWorkGuidance = (ticket: Ticket): ContinueWorkGuidance => {
  const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);
  const photoCount = getTicketPhotoEvidenceCount(ticket);
  const requiredPhotos = 3;

  const hasTechInputs = Boolean(
    (ticket.technicalReport?.opticalPowerDbm || ticket.rosetRedamanDbm) &&
      (ticket.technicalReport?.deviceSerialNumber || ticket.ontSerialNumber || ticket.technicalReport?.fatPort || ticket.fatPort)
  );
  const photosDone = photoCount >= requiredPhotos;
  const reportDone = Boolean(
    Array.isArray(ticket.progressReports) &&
      ticket.progressReports.length > 0 &&
      canonicalApproval !== 'REVISION'
  );

  if (canonicalApproval === 'REVISION') {
    return {
      section: 'report',
      buttonLabel: 'Perbaiki Report',
      stageLabel: 'Revisi Dispatch',
      installDone: hasTechInputs,
      photosDone,
      reportDone: false,
      photoCount
    };
  }

  if (!hasTechInputs) {
    return {
      section: 'installation',
      buttonLabel: 'Lanjut Instalasi',
      stageLabel: 'Instalasi & Teknis',
      installDone: false,
      photosDone,
      reportDone,
      photoCount
    };
  }

  if (!photosDone) {
    return {
      section: 'photos',
      buttonLabel: `Lengkapi Foto (${photoCount}/${requiredPhotos})`,
      stageLabel: `Bukti Foto (${photoCount}/${requiredPhotos})`,
      installDone: true,
      photosDone: false,
      reportDone,
      photoCount
    };
  }

  if (!reportDone) {
    return {
      section: 'report',
      buttonLabel: 'Buat Report',
      stageLabel: 'Siap Report',
      installDone: true,
      photosDone: true,
      reportDone: false,
      photoCount
    };
  }

  return {
    section: 'checkout',
    buttonLabel: 'Check-Out',
    stageLabel: 'Siap Check-Out',
    installDone: true,
    photosDone: true,
    reportDone: true,
    photoCount
  };
};

function formatCompletedDateLabel(raw?: string): string {
  if (!raw) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(new Date(raw));
  } catch {
    return raw.slice(0, 10);
  }
}

export const InstallerPortal: React.FC<InstallerPortalProps> = ({
  onOpenWhatsApp,
  initialFilter = 'tugas_baru'
}) => {
  const {
    tickets,
    scopedTickets: roleScopedTickets,
    currentUser,
    users,
    todayWIB,
    activeKpiDrilldown,
    setActiveKpiDrilldown,
    refreshKpiSummary,
    getTicketUnreadCount,
    setTicketChatCategory,
    kpiSummary,
    isKpiLoading,
    isDataLoading,
    globalSyncStatus,
    reconnectRealtimeNow,
    refreshActiveTickets,
    woMutationVersion = 0
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && tickets.length === 0));
  const { toast } = useToast();
  const { isOnline, pendingCount, failedCount, syncNow, retryFailed, isSyncing } = useOfflineSync();

  const myInstallers = users.filter(u => u.role === 'installer');
  const [selectedInstallerName, setSelectedInstallerName] = useState<string>(
    currentUser.role === 'installer' ? currentUser.name : (myInstallers[0]?.name || '')
  );

  const effectiveInstallerName = currentUser.role === 'installer' ? currentUser.name : selectedInstallerName;

  const isInstallerMatch = (ticketInstaller: string | undefined, installerName: string) => {
    if (!ticketInstaller || !ticketInstaller.trim()) return false;
    const tInst = ticketInstaller.toLowerCase().trim();
    const effInst = installerName.toLowerCase().trim();
    if (tInst === effInst) return true;
    if (tInst.includes(effInst) || effInst.includes(tInst)) return true;
    const cleanEff = effInst.replace(/\(.*?\)/g, '').trim();
    if (cleanEff && (tInst.includes(cleanEff) || cleanEff.includes(tInst))) return true;
    return false;
  };

  // All today-visible (today WIB + active checked-in unfinished) tickets assigned to this Installer
  const myAssignedTickets = useMemo(() => {
    if (currentUser.role === 'installer') {
      return dedupeTicketsByCanonicalId(roleScopedTickets || []);
    }

    return dedupeTicketsByCanonicalId(
      (tickets || []).filter(
        t =>
          !t.isArchived &&
          !t.isDeleted &&
          isTicketVisibleToInstallerToday(t, todayWIB) &&
          Boolean(t.installerName) &&
          isInstallerMatch(t.installerName, effectiveInstallerName)
      )
    );
  }, [roleScopedTickets, tickets, currentUser.role, effectiveInstallerName, todayWIB]);

  const mapInitialToTab = (filter?: StatusFilterCategory): WoHeaderTab => {
    if (filter === 'selesai' || filter === 'done') return 'approved';
    if (filter === 'dalam_proses' || filter === 'revision' || filter === 'butuh_approval') return 'progress';
    if (filter === 'tugas_baru') return 'requested';
    if (filter === 'all' || filter === 'pending' || filter === 'reschedule' || filter === 'cancel') return 'all';
    return 'requested';
  };

  const [activeTab, setActiveTab] = useState<WoHeaderTab>(() => mapInitialToTab(initialFilter));
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<WorkOrderSortBy>('slot');
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Record<string, boolean>>({});

  // Live backend KPI drilldown state
  const [drilldownTickets, setDrilldownTickets] = useState<Ticket[]>([]);
  const [drilldownTotal, setDrilldownTotal] = useState(0);
  const [drilldownTotalUnfiltered, setDrilldownTotalUnfiltered] = useState(0);
  const [isDrilldownLoading, setIsDrilldownLoading] = useState(false);
  const [isDrilldownRefreshing, setIsDrilldownRefreshing] = useState(false);
  const [drilldownError, setDrilldownError] = useState<string | null>(null);
  const [drilldownReloadNonce, setDrilldownReloadNonce] = useState(0);
  const drilldownAbortRef = useRef<AbortController | null>(null);
  const drilldownSeqRef = useRef(0);
  const lastDrilldownSigRef = useRef<string | null>(null);
  const drilldownTicketsCountRef = useRef(0);
  drilldownTicketsCountRef.current = drilldownTickets.length;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter === 'done' || initialFilter === 'selesai') {
      setActiveTab('approved');
    } else if (
      initialFilter === 'dalam_proses' ||
      initialFilter === 'revision' ||
      initialFilter === 'butuh_approval'
    ) {
      setActiveTab('progress');
    } else if (initialFilter === 'tugas_baru') {
      setActiveTab('requested');
    } else if (
      initialFilter === 'pending' ||
      initialFilter === 'all' ||
      initialFilter === 'reschedule' ||
      initialFilter === 'cancel'
    ) {
      setActiveTab('all');
    }
  }, [initialFilter]);

  useEffect(() => {
    if (!activeKpiDrilldown) return;
    setSearchQuery('');
    const fk = activeKpiDrilldown.filterKey;
    if (fk === 'field_requested' || fk === 'not_checked_in') {
      setActiveTab('requested');
    } else if (
      fk === 'checked_in_progress' ||
      fk === 'butuh_approval' ||
      fk === 'revision_rejected' ||
      fk === 'kendala_revisi'
    ) {
      setActiveTab('progress');
    } else if (
      fk === 'approved' ||
      fk === 'approved_done' ||
      fk === 'approved_pending' ||
      fk === 'approved_reschedule' ||
      fk === 'approved_cancel' ||
      fk === 'closed'
    ) {
      setActiveTab('approved');
    } else if (
      fk === 'total_today' ||
      fk === 'field_checkin' ||
      fk === 'field_complete' ||
      fk === 'field_reschedule' ||
      fk === 'field_pending' ||
      fk === 'field_cancel' ||
      fk === 'report_complete' ||
      fk === 'report_reschedule' ||
      fk === 'report_pending' ||
      fk === 'report_cancel'
    ) {
      setActiveTab('all');
    }
  }, [activeKpiDrilldown]);

  // Live Supabase backend fetch when an active KPI drilldown filter is selected
  useEffect(() => {
    if (!activeKpiDrilldown) {
      drilldownAbortRef.current?.abort();
      lastDrilldownSigRef.current = null;
      setDrilldownError(null);
      setIsDrilldownLoading(false);
      setIsDrilldownRefreshing(false);
      return;
    }

    const filterSig = [
      activeKpiDrilldown.filterKey,
      todayWIB,
      currentUser.role === 'installer' ? currentUser.id : effectiveInstallerName
    ].join('|');

    const isFilterChanged = lastDrilldownSigRef.current !== filterSig;
    lastDrilldownSigRef.current = filterSig;

    drilldownAbortRef.current?.abort();
    const controller = new AbortController();
    drilldownAbortRef.current = controller;
    const seq = ++drilldownSeqRef.current;

    if (isFilterChanged) {
      setDrilldownTickets([]);
      setDrilldownTotal(0);
      setDrilldownTotalUnfiltered(0);
      setIsDrilldownLoading(true);
      setIsDrilldownRefreshing(false);
    } else if (drilldownTicketsCountRef.current === 0) {
      setIsDrilldownLoading(true);
      setIsDrilldownRefreshing(false);
    } else {
      setIsDrilldownRefreshing(true);
    }
    setDrilldownError(null);

    const mappedSort = sortBy === 'wo' ? 'woNumber' : 'updatedAt';
    supabaseDb
      .fetchDashboardKpiDrilldown(
        {
          filterKey: activeKpiDrilldown.filterKey,
          date: todayWIB,
          installerName: currentUser.role === 'installer' ? undefined : effectiveInstallerName,
          search: debouncedSearchQuery,
          sortBy: mappedSort,
          sortDir: 'asc',
          page: 1,
          limit: 'ALL'
        },
        { signal: controller.signal }
      )
      .then(res => {
        if (controller.signal.aborted || seq !== drilldownSeqRef.current) return;
        if (!res.success || !res.data) {
          if (res.aborted) return;
          setDrilldownError(
            res.error?.message || 'Gagal memuat daftar Work Order KPI dari Supabase.'
          );
          return;
        }
        setDrilldownError(null);
        setDrilldownTickets(res.data.tickets || []);
        setDrilldownTotal(Number(res.data.total || 0));
        setDrilldownTotalUnfiltered(
          Number(res.data.totalUnfiltered ?? res.data.total ?? 0)
        );
      })
      .catch((err: any) => {
        if (controller.signal.aborted || seq !== drilldownSeqRef.current) return;
        setDrilldownError(
          err?.message || 'Gagal memuat daftar Work Order KPI dari Supabase.'
        );
      })
      .finally(() => {
        if (seq === drilldownSeqRef.current && !controller.signal.aborted) {
          setIsDrilldownLoading(false);
          setIsDrilldownRefreshing(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    activeKpiDrilldown,
    todayWIB,
    currentUser.role,
    currentUser.id,
    effectiveInstallerName,
    debouncedSearchQuery,
    sortBy,
    woMutationVersion,
    drilldownReloadNonce
  ]);

  const [fullviewTicket, setFullviewTicket] = useState<Ticket | null>(null);
  const [fullviewFocusSection, setFullviewFocusSection] = useState<FullviewFocusSection | undefined>(undefined);
  const [chatInitialCategory, setChatInitialCategory] = useState<string | undefined>(undefined);
  const [chatModalTicket, setChatModalTicket] = useState<Ticket | null>(null);
  const [checkInCameraTicket, setCheckInCameraTicket] = useState<Ticket | null>(null);

  // Strictly today's appointments WIB + active checked-in unfinished WO past midnight
  const scopedTickets = useMemo(() => {
    return myAssignedTickets.filter(t => isTicketVisibleToInstallerToday(t, todayWIB));
  }, [myAssignedTickets, todayWIB]);

  const tabCounts = useMemo(() => {
    let requested = 0;
    let progress = 0;
    let approved = 0;

    scopedTickets.forEach(t => {
      const tab = classifyInstallerWoTab(t);
      if (tab === 'requested') requested++;
      else if (tab === 'progress') progress++;
      else approved++;
    });

    return {
      all: requested + progress + approved,
      requested,
      progress,
      approved
    };
  }, [scopedTickets]);

  const subFilterChips = useMemo(() => {
    if (activeTab === 'progress') {
      const progressPool = scopedTickets.filter(t => classifyInstallerWoTab(t) === 'progress');
      return [
        {
          key: 'checked_in_progress' as WOKpiFilterKey,
          label: 'Check-in',
          count: progressPool.filter(t => matchesKpiFilter(t, 'checked_in_progress')).length
        },
        {
          key: 'butuh_approval' as WOKpiFilterKey,
          label: 'Menunggu Approval',
          count: progressPool.filter(t => matchesKpiFilter(t, 'butuh_approval')).length
        },
        {
          key: 'revision_rejected' as WOKpiFilterKey,
          label: 'Revisi',
          count: progressPool.filter(t => matchesKpiFilter(t, 'revision_rejected')).length
        }
      ];
    }

    if (activeTab === 'approved') {
      const approvedPool = scopedTickets.filter(t => classifyInstallerWoTab(t) === 'approved');
      return [
        {
          key: 'approved_done' as WOKpiFilterKey,
          label: 'Done',
          count: approvedPool.filter(t => matchesKpiFilter(t, 'approved_done')).length
        },
        {
          key: 'approved_pending' as WOKpiFilterKey,
          label: 'Pending',
          count: approvedPool.filter(t => matchesKpiFilter(t, 'approved_pending')).length
        },
        {
          key: 'approved_reschedule' as WOKpiFilterKey,
          label: 'Reschedule',
          count: approvedPool.filter(t => matchesKpiFilter(t, 'approved_reschedule')).length
        },
        {
          key: 'approved_cancel' as WOKpiFilterKey,
          label: 'Cancel',
          count: approvedPool.filter(t => matchesKpiFilter(t, 'approved_cancel')).length
        }
      ];
    }

    return [];
  }, [activeTab, scopedTickets]);

  const displayedTickets = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const sourcePool = activeKpiDrilldown ? drilldownTickets : scopedTickets;

    const matched = sourcePool.filter(t => {
      if (!activeKpiDrilldown && activeTab !== 'all' && classifyInstallerWoTab(t) !== activeTab) {
        return false;
      }

      if (q) {
        const matchWO = String(t.woNumber ?? '').toLowerCase().includes(q);
        const matchCust = String(t.customerName ?? '').toLowerCase().includes(q);
        const matchCustId = String(t.idCustomer || t.customerId || '').toLowerCase().includes(q);
        const matchPhone = String(t.customerPhone ?? '').toLowerCase().includes(q);
        const matchAddr = buildTicketAddressSearchHaystack(t).includes(q);
        return matchWO || matchCust || matchCustId || matchPhone || matchAddr;
      }

      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'wo') {
        return String(a.woNumber || '').localeCompare(String(b.woNumber || ''));
      }
      if (sortBy === 'status') {
        return String(a.statusWOInstaller || '').localeCompare(String(b.statusWOInstaller || ''));
      }
      if (activeTab === 'approved' && !activeKpiDrilldown) {
        const da = new Date(a.checkOutAt || a.updatedAt || 0).getTime();
        const db = new Date(b.checkOutAt || b.updatedAt || 0).getTime();
        if (da !== db) return db - da;
      }
      return String(a.slotTime || '').localeCompare(String(b.slotTime || ''));
    });
  }, [scopedTickets, drilldownTickets, activeTab, searchQuery, sortBy, activeKpiDrilldown]);

  // Realtime synced ticket if fullview is open
  const activeFullviewTicket = useMemo(() => {
    if (!fullviewTicket) return null;
    return (tickets || []).find(t => t.id === fullviewTicket.id) || fullviewTicket;
  }, [tickets, fullviewTicket]);

  // Operational critical alerts
  const criticalRevisionTicket = useMemo(
    () => myAssignedTickets.find(t => !isTicketClosed(t) && getTicketCanonicalApprovalStatus(t) === 'REVISION'),
    [myAssignedTickets]
  );

  const highAttenuationTicket = useMemo(() => {
    return myAssignedTickets.find(t => {
      if (isTicketClosed(t)) return false;
      const val = parseNumericDbm(t.technicalReport?.opticalPowerDbm || t.rosetRedamanDbm);
      return val !== null && val < -24;
    });
  }, [myAssignedTickets]);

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

  const handleOpenChat = (ticket: Ticket, category?: string) => {
    setChatInitialCategory(category);
    if (category) {
      setTicketChatCategory(ticket.id, category);
    }
    setChatModalTicket(ticket);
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

  return (
    <div className="max-w-lg md:max-w-3xl lg:max-w-5xl mx-auto space-y-3.5 pb-20 sm:pb-8">
      {/* Operational Alerts */}
      {criticalRevisionTicket && !dismissedAlertIds[`rev_${criticalRevisionTicket.id}`] && (
        <TactileAlertBanner
          variant="critical"
          badge="REVISI DISPATCH"
          metricBadge={criticalRevisionTicket.woNumber}
          title={`Laporan ${criticalRevisionTicket.customerName} perlu revisi`}
          description={
            criticalRevisionTicket.rejectionReason ||
            criticalRevisionTicket.progressReports?.[0]?.revisionReason ||
            'Periksa catatan Dispatch dan kirim ulang revisi laporan.'
          }
          primaryAction={{
            label: 'Perbaiki Report',
            icon: <FileText className="w-3.5 h-3.5" />,
            onClick: () => handleOpenFullview(criticalRevisionTicket, 'report')
          }}
          onDismiss={() =>
            setDismissedAlertIds(prev => ({ ...prev, [`rev_${criticalRevisionTicket.id}`]: true }))
          }
        />
      )}

      {highAttenuationTicket && !dismissedAlertIds[`opm_${highAttenuationTicket.id}`] && (
        <TactileAlertBanner
          variant="critical"
          badge="PERINGATAN REDAMAN"
          metricBadge={`${highAttenuationTicket.technicalReport?.opticalPowerDbm || highAttenuationTicket.rosetRedamanDbm} (${highAttenuationTicket.woNumber})`}
          title={`Redaman > batas toleransi (-24 dBm) pada ${highAttenuationTicket.woNumber}`}
          description={`Pelanggan ${highAttenuationTicket.customerName}. Cek tekukan kabel dropcore dan kebersihan konektor sebelum Check-Out.`}
          primaryAction={{
            label: 'Periksa Teknis',
            icon: <Wrench className="w-3.5 h-3.5" />,
            onClick: () => handleOpenFullview(highAttenuationTicket, 'installation')
          }}
          onDismiss={() =>
            setDismissedAlertIds(prev => ({ ...prev, [`opm_${highAttenuationTicket.id}`]: true }))
          }
        />
      )}

      {/* Compact Offline / Sync Recovery Bar (No giant modal) */}
      {(!isOnline || pendingCount > 0) && (
        <div className="rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] border border-[var(--theme-border)] dark:border-[#4B386B] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-white dark:bg-[#160D29] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0 border border-[var(--theme-border)] dark:border-[#35105E]">
              {!isOnline ? (
                <WifiOff className="w-4 h-4 text-[#C88735] dark:text-amber-300" />
              ) : (
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              )}
            </div>
            <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff] truncate">
              {!isOnline
                ? `Mode Offline (${pendingCount} perubahan tersimpan lokal)`
                : failedCount > 0
                ? `${failedCount} perubahan gagal disinkronkan`
                : `${pendingCount} antrean siap disinkronkan`}
            </span>
          </div>
          {isOnline && (failedCount > 0 || pendingCount > 0) && (
            <button
              type="button"
              onClick={() => void (failedCount > 0 ? retryFailed() : syncNow('manual'))}
              disabled={isSyncing}
              className={`mj-btn-installer-secondary mj-btn-xs px-3 py-1 text-xs cursor-pointer shrink-0 ${
                isSyncing ? 'mj-btn-loading' : ''
              }`}
            >
              {isSyncing ? 'Sync...' : failedCount > 0 ? 'Retry' : 'Sync'}
            </button>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* COMPACT WORK ORDER HEADER + SUB-FILTERS + TOOLBAR            */}
      {/* ============================================================ */}
      <WorkOrderHeader
        title="Work Order Lapangan"
        areaLabel={currentUser.area || 'TIM LAPANGAN'}
        contractorLabel={currentUser.contractor || effectiveInstallerName}
        syncState={
          !isOnline
            ? 'offline'
            : globalSyncStatus.state === 'connected'
            ? 'connected'
            : globalSyncStatus.state === 'polling' ||
              globalSyncStatus.state === 'syncing' ||
              globalSyncStatus.state === 'reconnecting'
            ? 'syncing'
            : 'offline'
        }
        syncTitle={!isOnline ? 'Offline (Data Tersimpan)' : globalSyncStatus.detailLabel}
        onReconnect={
          isOnline && globalSyncStatus.state !== 'connected'
            ? () => {
                reconnectRealtimeNow();
                refreshActiveTickets({ userInitiated: true }).catch(() => {});
              }
            : undefined
        }
        installerName={effectiveInstallerName}
        installerPicker={
          currentUser.role !== 'installer' ? (
            <select
              aria-label="Pilih Teknisi"
              value={selectedInstallerName}
              onChange={e => setSelectedInstallerName(e.target.value)}
              className="w-full px-2 py-1 text-[11px] bg-[var(--theme-surface-soft)] dark:bg-[#160D29] rounded-lg font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff] border border-[var(--theme-border)] dark:border-[#35105E] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#7135b5]"
            >
              {myInstallers.map(inst => (
                <option key={inst.id} value={inst.name}>
                  {inst.name}
                </option>
              ))}
            </select>
          ) : undefined
        }
        activeTab={activeTab}
        onTabChange={tab => {
          setActiveKpiDrilldown(null);
          setActiveTab(tab);
        }}
        counts={tabCounts}
        isLoading={showLoadingPlaceholder}
      />

      {subFilterChips.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {subFilterChips.map(chip => {
            const isChipActive = activeKpiDrilldown?.filterKey === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                aria-pressed={isChipActive}
                onClick={() => {
                  if (isChipActive) {
                    setActiveKpiDrilldown(null);
                  } else {
                    setActiveKpiDrilldown({
                      filterKey: chip.key,
                      dateWIB: todayWIB
                    });
                  }
                }}
                className={`px-2.5 py-1 text-[11px] font-bold whitespace-nowrap gap-1 cursor-pointer shrink-0 ${
                  isChipActive
                    ? 'mj-btn-installer-primary mj-btn-xs'
                    : 'mj-btn-installer-neutral mj-btn-xs'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    isChipActive
                      ? 'text-[var(--theme-secondary-soft)] dark:text-[#DAB9FF]'
                      : 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
                  }`}
                >
                  <AnimatedCount value={chip.count} isLoading={showLoadingPlaceholder} />
                </span>
              </button>
            );
          })}
        </div>
      )}

      <WorkOrderToolbar
        dateLabel={formatAppointmentDateDisplay(todayWIB) || todayWIB}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        sortBy={sortBy}
        onSortChange={setSortBy}
      />

      {/* Active KPI Drilldown Notice */}
      {activeKpiDrilldown && (
        <div
          data-testid="installer-kpi-drilldown-banner"
          className="bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] border border-[var(--theme-border)] dark:border-[#4B386B] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff]">
              Filter KPI:{' '}
              <strong className="text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                {KPI_FILTER_LABELS[activeKpiDrilldown.filterKey] || activeKpiDrilldown.filterKey}
              </strong>{' '}
              (
              {drilldownError && drilldownTickets.length === 0
                ? '—'
                : isDrilldownLoading && drilldownTickets.length === 0
                ? 'Memuat…'
                : debouncedSearchQuery
                ? `${drilldownTotal} / ${drilldownTotalUnfiltered} WO`
                : `${drilldownTotalUnfiltered} WO`}
              )
            </span>
            {isDrilldownRefreshing && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                Memperbarui…
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setDrilldownReloadNonce(n => n + 1);
                void refreshKpiSummary({ force: true });
                void refreshActiveTickets({ userInitiated: true });
              }}
              disabled={isDrilldownLoading || isDrilldownRefreshing}
              className="mj-btn-installer-neutral mj-btn-xs px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${isDrilldownLoading || isDrilldownRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveKpiDrilldown(null);
                setSearchQuery('');
              }}
              className="mj-btn-installer-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold cursor-pointer"
            >
              Reset Filter KPI
            </button>
          </div>
        </div>
      )}

      {activeKpiDrilldown && drilldownError && (
        <div
          data-testid="installer-kpi-drilldown-error"
          className="rounded-xl bg-[#FCE9EB] dark:bg-rose-950/50 border border-[#F3C5CA] dark:border-rose-700/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B2C37] dark:text-rose-200"
        >
          <span className="font-semibold">
            {drilldownTickets.length > 0
              ? `Menampilkan snapshot sebelumnya — gagal sinkronisasi Supabase: ${drilldownError}`
              : `Gagal memuat daftar WO KPI dari Supabase: ${drilldownError}`}
          </span>
          <button
            type="button"
            onClick={() => setDrilldownReloadNonce(n => n + 1)}
            className="mj-btn-installer-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold cursor-pointer shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* ============================================================ */}
      {/* WORK ORDER LIST BY TAB                                       */}
      {/* ============================================================ */}
      {activeKpiDrilldown && isDrilldownLoading && drilldownTickets.length === 0 ? (
        <div className="card-3d-lavender rounded-xl px-4 py-4 flex items-center gap-2.5 text-xs font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
          <span>Mengambil Work Order KPI terbaru dari Supabase…</span>
        </div>
      ) : activeKpiDrilldown && drilldownError && drilldownTickets.length === 0 ? (
        <div className="card-3d-lavender rounded-xl px-4 py-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-[#9B2C37] dark:text-rose-200">
            Data WO KPI tidak dapat dimuat saat ini.
          </span>
          <button
            type="button"
            onClick={() => setDrilldownReloadNonce(n => n + 1)}
            className="mj-btn-installer-primary mj-btn-xs px-3 py-1.5 text-[11px] font-bold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      ) : displayedTickets.length === 0 ? (
        <div className="card-3d-lavender rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Wrench className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
            <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff] truncate">
              {activeKpiDrilldown
                ? `Tidak ada WO: ${KPI_FILTER_LABELS[activeKpiDrilldown.filterKey] || activeKpiDrilldown.filterKey}.`
                : searchQuery
                ? 'Tidak ada Work Order yang cocok dengan pencarian.'
                : activeTab === 'all'
                ? 'Tidak ada Work Order hari ini.'
                : activeTab === 'requested'
                ? 'Tidak ada WO Requested.'
                : activeTab === 'progress'
                ? 'Tidak ada WO Dalam Progress.'
                : 'Belum ada WO Approved.'}
            </span>
          </div>
          {(searchQuery || activeKpiDrilldown || activeTab !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setActiveKpiDrilldown(null);
                setSearchQuery('');
                setActiveTab('all');
              }}
              className="mj-btn-installer-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold shrink-0 cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
          {displayedTickets.map(ticket => {
            const unread = getTicketUnreadCount(ticket.id);
            const hasHouseGps = isValidCoordinatePair(
              ticket.houseLocation?.latitude,
              ticket.houseLocation?.longitude
            );
            const visibleWorkType = getVisibleInstallerCardWorkType(
              ticket.ticketCategory,
              ticket.appointmentType
            );
            const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);
            const canonicalReport = getTicketCanonicalReportStatus(ticket);
            const photoCount = getTicketPhotoEvidenceCount(ticket);
            const cardBucket = classifyInstallerWoBucket(ticket);

            const rawOpmStr =
              ticket.technicalReport?.opticalPowerDbm ||
              ticket.rosetRedamanDbm ||
              ticket.fatRedamanDbm ||
              '';
            const opmNum = rawOpmStr
              ? parseFloat(String(rawOpmStr).replace(',', '.').match(/-?\d+(\.\d+)?/)?.[0] || '')
              : NaN;
            const hasValidOpm = !Number.isNaN(opmNum);
            const isOpmPass = hasValidOpm && opmNum <= -15 && opmNum >= -24;

            /* -------------------------------------------------------- */
            /* CARD VARIANT C: SELESAI (COMPACT COMPLETED WO)           */
            /* -------------------------------------------------------- */
            if (cardBucket === 'selesai') {
              return (
                <article
                  key={ticket.id}
                  onClick={() => handleOpenFullview(ticket)}
                  className="card-3d-lavender rounded-2xl overflow-hidden hover:border-[var(--theme-secondary)] dark:hover:border-[#A380FE] transition-colors cursor-pointer"
                >
                  <div className="h-1.5 w-full bg-gradient-to-r from-[#218A63] via-[#3FB588] to-[#2E7D8B] dark:from-[#16A36A] dark:via-emerald-400 dark:to-[#059669]" />
                  <div className="@container p-4 space-y-3">
                    <div className="grid grid-cols-1 @[385px]:grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 pb-2 border-b border-[var(--theme-border)] dark:border-[#35105E]">
                      <div className="min-w-0 @[385px]:col-start-1 @[385px]:row-start-1">
                        <span className="font-mono text-xs font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tracking-tight block break-words">
                          {ticket.woNumber}
                        </span>
                      </div>
                      <h3 className="min-w-0 @[385px]:col-span-2 @[385px]:row-start-2 font-display text-[15px] font-bold text-[var(--theme-text-primary)] dark:text-[#f5eeff] leading-snug whitespace-normal break-words">
                        {ticket.customerName}
                      </h3>
                      <div className="min-w-0 flex flex-wrap items-center gap-1.5 @[385px]:col-start-2 @[385px]:row-start-1 @[385px]:justify-end">
                        {canonicalReport !== 'NONE' && (
                          <StatusBadge status={canonicalReport} variant="report" />
                        )}
                        {canonicalApproval !== 'NONE' && (
                          <StatusApprovalBadge
                            status={canonicalApproval}
                            dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                            woAgentStatus={ticket.statusWOAgent}
                            reportStatus={canonicalReport !== 'NONE' ? canonicalReport : ticket.reportStatusLabel}
                          />
                        )}
                        {canonicalReport === 'NONE' && canonicalApproval === 'NONE' && (
                          <StatusInstallerBadge status={ticket.statusWOInstaller} displayRole="installer" />
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] px-2.5 py-2">
                      <WorkOrderAddressBlock
                        ticket={ticket}
                        variant="card"
                        fallbackText="Alamat belum tersedia"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-xl p-2.5 text-[11px]">
                      <div
                        className={`min-w-0 flex items-center ${
                          !visibleWorkType && !hasValidOpm ? 'col-span-2' : ''
                        }`}
                      >
                        <InstallerSlotTimeBadge slotTime={ticket.slotTime} />
                      </div>
                      {(visibleWorkType || hasValidOpm) && (
                        <div className="min-w-0">
                          <span className="text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">
                            {visibleWorkType && hasValidOpm
                              ? 'Work Type & OPM'
                              : visibleWorkType
                              ? 'Work Type'
                              : 'OPM'}
                          </span>
                          <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff] block truncate">
                            {visibleWorkType
                              ? `${visibleWorkType}${hasValidOpm ? ` · ${opmNum} dBm` : ''}`
                              : `${opmNum} dBm`}
                          </span>
                        </div>
                      )}
                      <div className="min-w-0">
                        <span className="text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Selesai</span>
                        <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff] block truncate">
                          {formatCompletedDateLabel(ticket.checkOutAt || ticket.updatedAt)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Check-In / Check-Out</span>
                        <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-[#f5eeff] tabular-nums block truncate">
                          {ticket.checkInAt ? formatJakartaTimeOnly(ticket.checkInAt) : '-'} →{' '}
                          {ticket.checkOutAt ? formatJakartaTimeOnly(ticket.checkOutAt) : '-'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#C4B5D6] truncate font-mono">
                        {photoCount}/{PHOTO_SLOT_DEFINITIONS.length} Foto · {ticket.fatCode || 'FAT -'}
                      </span>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleOpenFullview(ticket);
                        }}
                        className="mj-btn-installer-neutral mj-btn-compact px-3.5 py-2 text-xs font-bold gap-1.5 cursor-pointer shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Ringkasan BAST</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            }

            /* -------------------------------------------------------- */
            /* CARD VARIANT B: DALAM PROSES (CONTINUE WORK + OPM LCD)   */
            /* -------------------------------------------------------- */
            if (cardBucket === 'dalam_proses') {
              const guidance = getContinueWorkGuidance(ticket);
              const checkInLabel = ticket.checkInAt
                ? `${formatJakartaTimeOnly(ticket.checkInAt)} WIB`
                : 'Belum Foto Check-In';
              const revisionNote =
                ticket.rejectionReason ||
                ticket.progressReports?.[0]?.revisionReason ||
                ticket.progressReports?.[0]?.rejectionReason;

              return (
                <article
                  key={ticket.id}
                  onClick={() => handleOpenFullview(ticket, guidance.section)}
                  className={`card-3d-lavender rounded-2xl overflow-hidden transition-colors cursor-pointer ${
                    canonicalApproval === 'REVISION' ? 'border-[#F3C5CA] dark:border-rose-700' : 'hover:border-[var(--theme-secondary)] dark:hover:border-[#A380FE]'
                  }`}
                >
                  {/* Top Status Accent Bar */}
                  <div
                    className={`h-1.5 w-full ${
                      canonicalApproval === 'REVISION'
                        ? 'bg-gradient-to-r from-[#D45B66] to-[#9B2C37] dark:from-[#BA1A1A] dark:to-[#480123]'
                        : 'bg-gradient-to-r from-[var(--theme-secondary)] via-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#58149C] dark:via-[#A380FE] dark:to-[#7135B5]'
                    }`}
                  />

                  <div className="@container p-4 space-y-3">
                    {/* 1-2: Responsive WO Number, Full-width Customer Name & Status Badges */}
                    <div className="grid grid-cols-1 @[385px]:grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 pb-2 border-b border-[var(--theme-border)] dark:border-[#35105E]">
                      <div className="min-w-0 flex items-center gap-2 flex-wrap @[385px]:col-start-1 @[385px]:row-start-1">
                        <span className="font-mono text-xs font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tracking-tight break-words">
                          {ticket.woNumber}
                        </span>
                        <InstallerSlotTimeBadge slotTime={ticket.slotTime} />
                      </div>
                      <h3 className="min-w-0 @[385px]:col-span-2 @[385px]:row-start-2 font-display text-[15px] font-extrabold text-[var(--theme-text-primary)] dark:text-[#f5eeff] leading-snug whitespace-normal break-words">
                        {ticket.customerName}
                      </h3>
                      <div className="min-w-0 flex flex-wrap items-center gap-1.5 @[385px]:col-start-2 @[385px]:row-start-1 @[385px]:justify-end">
                        <StatusInstallerBadge status={ticket.statusWOInstaller || 'In Progress'} displayRole="installer" />
                        {canonicalApproval === 'REVISION' && (
                          <StatusApprovalBadge status="REVISION" />
                        )}
                      </div>
                    </div>

                    {/* Revision banner if returned by Dispatch */}
                    {canonicalApproval === 'REVISION' && (
                      <div className="rounded-xl bg-[#FCE9EB] dark:bg-rose-950/50 border border-[#F3C5CA] dark:border-rose-800/60 px-3 py-2 text-[11px] text-[#9B2C37] dark:text-rose-200">
                        <span className="font-bold">Revisi Dispatch: </span>
                        <span>{revisionNote || 'Perbaiki data report dan kirim ulang.'}</span>
                      </div>
                    )}

                    {/* Customer Info Inset Well */}
                    <div className="rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] p-2.5 space-y-1.5 text-xs text-[var(--theme-text-secondary)] dark:text-[#C4B5D6]">
                      <WorkOrderAddressBlock
                        ticket={ticket}
                        variant="card"
                        fallbackText="Alamat belum tersedia"
                      />
                      <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff]">
                          <Clock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                          <span>Check-In: {checkInLabel}</span>
                        </span>
                        <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                          {guidance.stageLabel}
                        </span>
                      </div>
                    </div>

                    {/* 2-Col Telemetry Strip: ODP/FAT Distribution + Crystal Aqua-Violet / Dark Inset OPM LIVE LCD */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] p-2.5 flex flex-col justify-between">
                        <span className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                          ODP / FAT Distribution
                        </span>
                        <span className="font-mono font-extrabold text-xs text-[var(--theme-text-primary)] dark:text-[#f5eeff] truncate mt-1">
                          {ticket.fatCode || ticket.fdtCode || 'FAT -'}
                        </span>
                        {(ticket.fatPort || visibleWorkType) && (
                          <span className="font-mono text-[10.5px] font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] mt-0.5 truncate">
                            {ticket.fatPort ? `Port ${ticket.fatPort}` : visibleWorkType}
                          </span>
                        )}
                      </div>

                      <div className="rounded-xl bg-gradient-to-br from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:bg-none dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] p-2.5 text-[var(--theme-text-primary)] dark:text-white flex flex-col justify-between shadow-inner">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-[#2E7D8B] dark:text-[#DAB9FF] flex items-center gap-1">
                            <Gauge className="w-3 h-3" />
                            <span>OPM LIVE</span>
                          </span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-extrabold ${
                              !hasValidOpm
                                ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-white/15 dark:text-[#EEDBFF]'
                                : isOpmPass
                                ? 'bg-[#E4F5EC] text-[#218A63] dark:bg-emerald-500/25 dark:text-emerald-300'
                                : 'bg-[#FCE9EB] text-[#9B2C37] dark:bg-rose-500/30 dark:text-rose-200'
                            }`}
                          >
                            {!hasValidOpm ? 'WAIT' : isOpmPass ? 'PASS' : 'ALERT'}
                          </span>
                        </div>
                        <div className="font-mono font-extrabold text-base text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
                          {hasValidOpm ? `${opmNum.toFixed(1)} dBm` : '— dBm'}
                        </div>
                        <span className="font-mono text-[9.5px] text-[var(--theme-text-secondary)] dark:text-white/60">
                          SOP: -15 s/d -24 dBm
                        </span>
                      </div>
                    </div>

                    {/* Primary & Secondary 3D CTAs */}
                    <div className="space-y-2 pt-0.5">
                      {!ticket.checkInAt ? (
                        <button
                          type="button"
                          onClick={e => handleTriggerCheckIn(e, ticket)}
                          className="mj-btn-installer-primary w-full px-4 py-2 text-xs font-bold gap-1.5 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          <span>CHECK-IN LOKASI GPS</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleOpenFullview(ticket, guidance.section);
                          }}
                          className="mj-btn-installer-primary w-full px-4 py-2 text-xs font-bold gap-1.5 cursor-pointer"
                        >
                          <span>{guidance.buttonLabel}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleOpenFullview(ticket);
                        }}
                        className="mj-btn-installer-secondary w-full px-3.5 py-2 text-xs font-bold gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Buka Detail Tiket (Fullview)</span>
                      </button>

                      {/* 2-col Ergonomic Macro Row: Maps & LiveChat */}
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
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
                          className="mj-btn-installer-neutral mj-btn-compact w-full min-w-0 px-3 text-[11px] font-bold gap-1.5 cursor-pointer"
                        >
                          <Navigation className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Maps</span>
                        </button>

                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleOpenChat(ticket);
                          }}
                          className="relative mj-btn-installer-neutral mj-btn-compact w-full min-w-0 px-3 text-[11px] font-bold gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
                          <span className="truncate">LiveChat</span>
                          {unread > 0 && (
                            <span className="ml-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#D45B66] dark:bg-[#ba1a1a] text-white text-[9px] font-bold flex items-center justify-center shrink-0">
                              {unread > 99 ? '99+' : unread}
                            </span>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            }

            /* -------------------------------------------------------- */
            /* CARD VARIANT A: TUGAS BARU                               */
            /* -------------------------------------------------------- */
            return (
              <article
                key={ticket.id}
                onClick={() => handleOpenFullview(ticket)}
                className="card-3d-lavender rounded-2xl overflow-hidden hover:border-[var(--theme-secondary)] dark:hover:border-[#A380FE] transition-colors cursor-pointer"
              >
                <div className="h-1.5 w-full bg-gradient-to-r from-[#D4933E] to-[#E9B568] dark:from-[#D97706] dark:to-[#F59E0B]" />
                <div className="@container p-4 space-y-2.5">
                  {/* 1. Responsive WO Number + Status WO */}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pb-2 border-b border-[var(--theme-border)] dark:border-[#35105E]">
                    <span className="font-mono text-xs font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tracking-tight break-words min-w-0">
                      {ticket.woNumber}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <StatusInstallerBadge status={ticket.statusWOInstaller || 'Assigned'} displayRole="installer" />
                    </div>
                  </div>

                  {/* 3. Customer Info Inset Well */}
                  <div className="rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] p-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                      <h3 className="font-display text-[15px] font-extrabold text-[var(--theme-text-primary)] dark:text-[#f5eeff] leading-snug whitespace-normal break-words min-w-0">
                        {ticket.customerName}
                      </h3>
                      {ticket.customerPhone && (
                        <span className="font-mono text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0">
                          {ticket.customerPhone}
                        </span>
                      )}
                    </div>
                    <WorkOrderAddressBlock
                      ticket={ticket}
                      variant="card"
                      fallbackText="Alamat belum tersedia"
                    />
                  </div>

                  {/* 5. Compact 3D Slot Time Badge (replaces Appointment; Maintenance labels removed) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <InstallerSlotTimeBadge slotTime={ticket.slotTime} />
                    {visibleWorkType && (
                      <span className="inline-flex items-center gap-1 min-w-0 text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#C4B5D6] truncate">
                        <Wrench className="w-3 h-3 shrink-0 text-[var(--theme-primary-deep)] dark:text-[#A380FE]" />
                        <span className="truncate">{visibleWorkType}</span>
                      </span>
                    )}
                  </div>

                  {/* 7. Informasi Teknis Relevan */}
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#C4B5D6] flex-wrap">
                    <span>
                      {ticket.fdtCode || 'FDT -'} · FAT {ticket.fatCode || '-'}
                      {ticket.fatPort ? ` / P${ticket.fatPort}` : ''}
                    </span>
                    <StatusWhatsAppBadge status={ticket.statusWhatsApp} />
                  </div>

                  {/* 8. Action Footer: Quick Maps/WA/Detail + Primary CHECK-IN */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          openCustomerAddressInGoogleMaps(ticket, () => {
                            toast.warning('Alamat pelanggan belum tersedia untuk Google Maps.', 'Google Maps');
                          });
                        }}
                        aria-label="Buka Google Maps"
                        className="mj-btn-icon-3d-installer w-10 h-10 cursor-pointer"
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
                        aria-label="Hubungi Pelanggan via WhatsApp"
                        className="mj-btn-icon-3d-wa w-10 h-10 cursor-pointer"
                      >
                        <Phone className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleOpenFullview(ticket);
                        }}
                        className="mj-btn-installer-neutral mj-btn-compact px-2.5 text-[11px] font-bold cursor-pointer"
                      >
                        Detail WO
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={e => handleTriggerCheckIn(e, ticket)}
                      className="mj-btn-installer-primary mj-btn-compact px-3.5 py-2 text-xs font-bold gap-1.5 cursor-pointer shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Check-in &amp; Mulai</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ============================================================ */}
      {/* SOP KESELAMATAN KERJA (K3) REMINDER BANNER                   */}
      {/* ============================================================ */}
      <section className="rounded-2xl bg-[var(--theme-surface-soft)] dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] px-4 py-3 flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[var(--theme-secondary)] to-[var(--theme-primary)] dark:bg-none dark:bg-[#2D115B] text-white dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[var(--theme-text-primary)] dark:text-[#f5eeff]">
            SOP Keselamatan Kerja (K3)
          </h4>
          <p className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#C4B5D6] leading-snug mt-0.5">
            Gunakan helm pelindung, safety belt saat memanjat tiang, serta sarung tangan isolasi sebelum terminasi kabel optik FAT/ODP.
          </p>
        </div>
      </section>

      {/* Quick LiveChat Modal */}
      <ResponsiveModal
        isOpen={Boolean(chatModalTicket)}
        onClose={() => setChatModalTicket(null)}
        size="md"
        mobileVariant="sheet"
        zIndexClass="z-60"
        icon={<MessageSquare className="w-4 h-4" />}
        title={chatModalTicket ? `Live Chat: ${chatModalTicket.woNumber}` : 'Live Chat'}
        subtitle={
          chatModalTicket
            ? `Pelanggan: ${chatModalTicket.customerName} (${chatModalTicket.area || '-'})`
            : undefined
        }
        footer={
          <div className="w-full flex items-center justify-between gap-3 text-xs text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
            <span>Koordinasi cepat dengan Dispatch &amp; Leader</span>
            <button
              type="button"
              onClick={() => setChatModalTicket(null)}
              className="mj-btn-installer-neutral mj-btn-compact px-4 py-1.5 text-xs font-bold cursor-pointer"
            >
              Tutup Chat
            </button>
          </div>
        }
      >
        {chatModalTicket && (
          <TicketLiveChat ticket={chatModalTicket} initialCategory={chatInitialCategory} />
        )}
      </ResponsiveModal>

      {/* Camera GPS Check-In Modal */}
      {checkInCameraTicket && (
        <GeoTagCameraCheckInModal
          isOpen={Boolean(checkInCameraTicket)}
          onClose={() => setCheckInCameraTicket(null)}
          ticket={checkInCameraTicket}
          onCheckInSuccess={() => {
            setCheckInCameraTicket(null);
            setActiveKpiDrilldown(null);
            setActiveTab('progress');
            refreshKpiSummary();
          }}
        />
      )}
    </div>
  );
};
