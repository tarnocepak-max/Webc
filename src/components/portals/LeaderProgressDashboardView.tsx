import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { useAnimation } from '../../context/AnimationContext';
import { supabaseDb } from '../../services/supabaseDb';
import { Ticket, User, WOKpiDrilldownSortBy } from '../../types';
import {
  formatAppointmentDateDisplay,
  getJakartaDateString
} from '../../services/appointmentDateParser';
import {
  formatJakartaTimeOnly,
  getTicketWorkStatus
} from '../../services/workSessionService';
import {
  fetchLeaderWorkOrdersByDateRange,
  reconcileDateRangeTickets
} from '../../services/leaderQuotaService';
import { buildWhatsAppClickToChatUrl, isValidPhoneNumber } from '../../services/whatsappService';
import {
  Inbox,
  UserCheck,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Eye,
  MessageSquare,
  FileSpreadsheet,
  Printer,
  Copy,
  Download,
  Calendar,
  ExternalLink,
  MapPin,
  Timer,
  X,
  RefreshCw,
  Radio,
  Image as ImageIcon,
  ZoomIn,
  Navigation,
  Phone,
  Send,
  SlidersHorizontal,
  ShieldCheck,
  ShieldAlert
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { openCustomerAddressInGoogleMaps } from '../../services/mapsService';
import { DashboardKpiSummaryCards } from '../dashboard/DashboardKpiSummaryCards';
import { StatusBadge } from '../common/Badge';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { PaginationBar } from '../common/PaginationBar';
import {
  KPI_FILTER_LABELS,
  hasValidLeaderScope,
  isKpiSummaryMatchedCanonical,
  doesContractorScopeMatchCanonical,
  doesAreaScopeMatchCanonical,
  resolveKpiFreshnessStatus,
  resolveLeaderProgressDisplayState,
  classifyLeaderProgressLifecycle,
  computeLeaderProgressDistribution,
  filterLeaderProgressDistributionTickets,
  mapKpiDrilldownToLifecycleCategory,
  type LeaderProgressLifecycleCategoryKey,
  type LeaderProgressDistributionFilterKey
} from '../../services/woLifecycleService';
import { LEADER_PROGRESS_LIFECYCLE_ITEMS } from '../../constants/kpiDefinitions';
import { KPI_ICON_MAP, getKpiToneStyles } from '../common/kpiIconMap';
import { AnimatedCount } from '../common/AnimatedCount';
import { KpiFreshnessBadge } from '../common/KpiFreshnessBadge';
import { KpiCard, mapKpiToneToCardTone } from '../common/KpiCard';
import { FloatingScrollToTableButton } from '../common/FloatingScrollToTableButton';
import {
  HeaderCategoryDropdown,
  HeaderSearchPopover,
  HeaderSortButton,
  TableResetFilterButton
} from '../common/InteractiveTableHeader';
import {
  SortState,
  getNextSortDirection,
  sortDataArray
} from '../../utils/tableSorting';
import { ActionDropdownMenu, DropdownActionItem } from '../common/ActionDropdownMenu';

interface LeaderProgressDashboardViewProps {
  onSelectTicket: (ticket: Ticket) => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
}

interface EvidencePhotoItem {
  url: string;
  label: string;
}

const LIFECYCLE_BADGE_CLASS_MAP: Record<LeaderProgressLifecycleCategoryKey, string> = {
  belum_assign:
    'bg-[var(--theme-bg-secondary)] dark:bg-[#261942] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#3E246F]',
  tugas_baru:
    'bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-border)] dark:border-[#5B35B1]',
  checkin_progress:
    'bg-[var(--mj-brand-tint-bg)] dark:bg-[#2E1B59] text-[var(--mj-brand-tint-text)] dark:text-[#DAB9FF] border-[var(--mj-brand-tint-border)] dark:border-[#5B35B1]',
  report_complete:
    'bg-[#EBF3FF] dark:bg-indigo-950/60 text-[#1D4ED8] dark:text-indigo-200 border-[#BFDBFE] dark:border-indigo-700/70',
  wo_selesai:
    'bg-[#E4F5EC] dark:bg-emerald-950/60 text-[#218A63] dark:text-emerald-300 border-[#B7E4CC] dark:border-emerald-800',
  pending:
    'bg-[#FFF2D9] dark:bg-amber-950/60 text-[#9D661F] dark:text-amber-300 border-[#F2CF95] dark:border-amber-800',
  reschedule:
    'bg-[var(--mj-brand-tint-bg)] dark:bg-[#2E1B59] text-[var(--mj-brand-tint-text)] dark:text-[#DAB9FF] border-[var(--mj-brand-tint-border)] dark:border-[#5B35B1]',
  cancel:
    'bg-[#FCE9EB] dark:bg-rose-950/60 text-[#9B2C37] dark:text-rose-300 border-[#F3C5CA] dark:border-rose-800',
  perlu_revisi:
    'bg-[#FCE9EB] dark:bg-rose-950/60 text-[#9B2C37] dark:text-rose-300 border-[#F3C5CA] dark:border-rose-800',
  status_tidak_terpetakan:
    'bg-[#FCE9EB] dark:bg-rose-950/80 text-[#9B2C37] dark:text-rose-200 border-[#F3C5CA] dark:border-rose-700'
};

export const LeaderProgressDashboardView: React.FC<LeaderProgressDashboardViewProps> = ({
  onSelectTicket,
  onOpenWhatsApp
}) => {
  const {
    tickets,
    scopedTickets,
    users,
    currentUser,
    todayWIB,
    kpiSummary,
    lastKpiUpdatedAt,
    kpiError,
    isKpiLoading,
    isDataLoading,
    activeKpiDrilldown,
    setActiveKpiDrilldown,
    refreshDatabaseData,
    refreshKpiSummary,
    woMutationVersion = 0
  } = useApp();
  const { isCompactUI } = useResponsiveViewport();
  const { triggerRefresh } = useAnimation();

  const todayJakarta = todayWIB || getJakartaDateString(0);

  // Appointment Date (WIB) Cohort Controls
  const [periodMode, setPeriodMode] = useState<'single' | 'range'>('single');
  const [startDateInput, setStartDateInput] = useState<string>(todayJakarta);
  const [endDateInput, setEndDateInput] = useState<string>(todayJakarta);
  const [hasCustomPeriodSelection, setHasCustomPeriodSelection] = useState<boolean>(false);

  // Date-range server fetch & reconciliation state (preserves last valid snapshot on error)
  const [customRangeTickets, setCustomRangeTickets] = useState<Ticket[] | null>(null);
  const [isRangeLoading, setIsRangeLoading] = useState<boolean>(false);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [rangeRefreshTick, setRangeRefreshTick] = useState<number>(0);
  const seenInLiveIdsRef = useRef<Set<string>>(new Set());
  const lastValidRangeSnapshotRef = useRef<{ key: string; tickets: Ticket[] } | null>(null);
  const woListSectionRef = useRef<HTMLElement | null>(null);
  const lastScrolledDrilldownKeyRef = useRef<string | null>(null);
  const samePageDrilldownSignatureRef = useRef<string | null>(null);
  const [hasSamePageKpiSelection, setHasSamePageKpiSelection] = useState(false);

  // Filter, UI, and pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [woSearch, setWoSearch] = useState('');
  const [installerFilter, setInstallerFilter] = useState<string>('ALL');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [workStatusFilter, setWorkStatusFilter] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<LeaderProgressDistributionFilterKey>(() =>
    mapKpiDrilldownToLifecycleCategory(activeKpiDrilldown?.filterKey) ?? 'all'
  );
  const effectiveViewMode: 'cards' | 'table' = isCompactUI ? 'cards' : 'table';
  const [showLifecycleKpi, setShowLifecycleKpi] = useState(false);
  const [showMissingDateList, setShowMissingDateList] = useState(false);
  const [showIntegrityDetails, setShowIntegrityDetails] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [sortState, setSortState] = useState<SortState>({ column: 'woNumber', direction: 'asc' });
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [rowsPerPage, setRowsPerPage] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [copySuccess, setCopySuccess] = useState(false);

  // Live backend KPI drilldown state for single-day KPI card clicks
  const [debouncedLeaderSearch, setDebouncedLeaderSearch] = useState('');
  const [serverDrilldownTickets, setServerDrilldownTickets] = useState<Ticket[]>([]);
  const [serverDrilldownTotal, setServerDrilldownTotal] = useState<number>(0);
  const [serverDrilldownTotalUnfiltered, setServerDrilldownTotalUnfiltered] = useState<number>(0);
  const [serverDrilldownTotalPages, setServerDrilldownTotalPages] = useState<number>(1);
  const [isServerDrilldownLoading, setIsServerDrilldownLoading] = useState<boolean>(false);
  const [isServerDrilldownRefreshing, setIsServerDrilldownRefreshing] = useState<boolean>(false);
  const [serverDrilldownError, setServerDrilldownError] = useState<string | null>(null);
  const [serverDrilldownNonce, setServerDrilldownNonce] = useState<number>(0);
  const serverDrilldownAbortRef = useRef<AbortController | null>(null);
  const serverDrilldownSeqRef = useRef<number>(0);
  const lastServerDrilldownSigRef = useRef<string | null>(null);
  const serverDrilldownCountRef = useRef<number>(0);
  serverDrilldownCountRef.current = serverDrilldownTickets.length;

  // Lightbox modal state for real field evidence photos
  const [lightboxData, setLightboxData] = useState<{
    woNumber: string;
    installerName: string;
    photos: EvidencePhotoItem[];
    activeIndex: number;
  } | null>(null);

  // Broadcast guidance modal state
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState(
    'Halo Tim Lapangan, mohon pastikan cek redaman OPM sebelum & sesudah aktivasi ODP/FAT serta unggah bukti foto sesuai SOP MoraJaws. Terima kasih.'
  );
  const [broadcastCopied, setBroadcastCopied] = useState(false);

  const isLeaderScopeMissing = currentUser?.role === 'leader' && !hasValidLeaderScope(currentUser);
  const leaderContractor = String(currentUser?.contractor || '').trim();
  const leaderArea = String(currentUser?.area || '').trim();

  const mappedDrilldownCategory = useMemo(
    () => mapKpiDrilldownToLifecycleCategory(activeKpiDrilldown?.filterKey),
    [activeKpiDrilldown?.filterKey]
  );

  const activeDrilldownLabel = useMemo(() => {
    if (!activeKpiDrilldown) return '';
    if (mappedDrilldownCategory && mappedDrilldownCategory !== 'all') {
      if (mappedDrilldownCategory === 'butuh_approval') {
        return KPI_FILTER_LABELS.butuh_approval;
      }
      const lifecycleItem = LEADER_PROGRESS_LIFECYCLE_ITEMS.find(
        item => item.category === mappedDrilldownCategory
      );
      if (lifecycleItem) return lifecycleItem.label;
    }
    return KPI_FILTER_LABELS[activeKpiDrilldown.filterKey] || activeKpiDrilldown.filterKey;
  }, [activeKpiDrilldown, mappedDrilldownCategory]);

  const drilldownSignature = useMemo(() => {
    if (!activeKpiDrilldown) return null;
    return [
      activeKpiDrilldown.filterKey,
      activeKpiDrilldown.dateWIB || '',
      activeKpiDrilldown.contractor || '',
      activeKpiDrilldown.area || '',
      activeKpiDrilldown.installerName || ''
    ].join('|');
  }, [
    activeKpiDrilldown?.filterKey,
    activeKpiDrilldown?.dateWIB,
    activeKpiDrilldown?.contractor,
    activeKpiDrilldown?.area,
    activeKpiDrilldown?.installerName
  ]);

  // Keep default single-day selection aligned with todayJakarta if user has not picked a custom period
  useEffect(() => {
    if (!hasCustomPeriodSelection) {
      setStartDateInput(todayJakarta);
      setEndDateInput(todayJakarta);
    }
  }, [todayJakarta, hasCustomPeriodSelection]);

  // Sync activeKpiDrilldown into lifecycle filter & reset pagination to page 1
  useEffect(() => {
    if (!activeKpiDrilldown) return;
    if (samePageDrilldownSignatureRef.current !== drilldownSignature) {
      setHasSamePageKpiSelection(false);
    }
    setSelectedCategory(mappedDrilldownCategory ?? 'all');
    setCurrentPage(1);
    const drillDate = String(activeKpiDrilldown.dateWIB || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(drillDate) && drillDate !== todayJakarta) {
      setPeriodMode('single');
      setStartDateInput(drillDate);
      setEndDateInput(drillDate);
      setHasCustomPeriodSelection(true);
    }
  }, [drilldownSignature, mappedDrilldownCategory, todayJakarta]);

  const effectiveStartDate = startDateInput || todayJakarta;
  const effectiveEndDate =
    periodMode === 'single'
      ? effectiveStartDate
      : endDateInput && endDateInput >= effectiveStartDate
      ? endDateInput
      : effectiveStartDate;
  const isCustomPeriod =
    effectiveStartDate !== todayJakarta || effectiveEndDate !== todayJakarta;
  const activePeriodKey = `${effectiveStartDate}..${effectiveEndDate}`;

  const isServerDrilldownActive = Boolean(activeKpiDrilldown && !isCustomPeriod && !isLeaderScopeMissing);

  const handleResetToToday = useCallback(() => {
    setPeriodMode('single');
    setStartDateInput(todayJakarta);
    setEndDateInput(todayJakarta);
    setHasCustomPeriodSelection(false);
    setRangeError(null);
    setCurrentPage(1);
  }, [todayJakarta]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await triggerRefresh(
        async () => {
          await Promise.all([
            refreshDatabaseData({ userInitiated: true }),
            refreshKpiSummary({ force: true })
          ]);
          if (isCustomPeriod) {
            setRangeRefreshTick(t => t + 1);
          }
          if (isServerDrilldownActive) {
            setServerDrilldownNonce(n => n + 1);
          }
        },
        'Refreshing Leader Progress...',
        'Menyelaraskan progres tim lapangan dan status Work Order',
        { mode: 'banner' }
      );
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    const combined = [woSearch.trim(), searchQuery.trim()].filter(Boolean).join(' ').trim();
    const timer = window.setTimeout(() => {
      setDebouncedLeaderSearch(combined);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [woSearch, searchQuery]);

  const backendDrilldownSort = useMemo((): { sortBy: WOKpiDrilldownSortBy; clientSortOnly: boolean } => {
    switch (sortState.column) {
      case 'installerName':
        return { sortBy: 'installerName', clientSortOnly: false };
      case 'area':
        return { sortBy: 'area', clientSortOnly: false };
      case 'contractor':
        return { sortBy: 'contractor', clientSortOnly: false };
      case 'idCustomer':
        return { sortBy: 'customerName', clientSortOnly: false };
      case 'woNumber':
        return { sortBy: 'woNumber', clientSortOnly: false };
      case 'checkInAt':
      case 'checkOutAt':
      case 'workDuration':
      case 'workStatus':
        return { sortBy: 'updatedAt', clientSortOnly: true };
      default:
        return { sortBy: 'woNumber', clientSortOnly: false };
    }
  }, [sortState.column]);

  const needsClientDrilldownPostProcess =
    workStatusFilter !== 'ALL' || backendDrilldownSort.clientSortOnly;

  useEffect(() => {
    if (!isServerDrilldownActive || !activeKpiDrilldown) {
      serverDrilldownAbortRef.current?.abort();
      lastServerDrilldownSigRef.current = null;
      setServerDrilldownError(null);
      setIsServerDrilldownLoading(false);
      setIsServerDrilldownRefreshing(false);
      return;
    }

    const filterSig = [
      activeKpiDrilldown.filterKey,
      effectiveStartDate,
      activeKpiDrilldown.contractor || '',
      activeKpiDrilldown.area || '',
      activeKpiDrilldown.installerName || ''
    ].join('|');

    const isFilterChanged = lastServerDrilldownSigRef.current !== filterSig;
    lastServerDrilldownSigRef.current = filterSig;

    serverDrilldownAbortRef.current?.abort();
    const controller = new AbortController();
    serverDrilldownAbortRef.current = controller;
    const seq = ++serverDrilldownSeqRef.current;

    if (isFilterChanged) {
      setServerDrilldownTickets([]);
      setServerDrilldownTotal(0);
      setServerDrilldownTotalUnfiltered(0);
      setServerDrilldownTotalPages(1);
      setIsServerDrilldownLoading(true);
      setIsServerDrilldownRefreshing(false);
    } else if (serverDrilldownCountRef.current === 0) {
      setIsServerDrilldownLoading(true);
      setIsServerDrilldownRefreshing(false);
    } else {
      setIsServerDrilldownRefreshing(true);
    }
    setServerDrilldownError(null);

    const requestedInstaller =
      installerFilter !== 'ALL' ? installerFilter : activeKpiDrilldown.installerName;
    const requestedArea =
      currentUser?.role === 'leader'
        ? undefined
        : areaFilter !== 'ALL'
        ? areaFilter
        : activeKpiDrilldown.area;
    const requestedContractor =
      currentUser?.role === 'leader' ? undefined : activeKpiDrilldown.contractor;

    supabaseDb
      .fetchDashboardKpiDrilldown(
        {
          filterKey: activeKpiDrilldown.filterKey,
          date: effectiveStartDate,
          contractor: requestedContractor,
          area: requestedArea,
          installerName: requestedInstaller,
          search: debouncedLeaderSearch,
          sortBy: backendDrilldownSort.sortBy,
          sortDir: sortState.direction === 'desc' ? 'desc' : 'asc',
          page: needsClientDrilldownPostProcess ? 1 : currentPage,
          limit: needsClientDrilldownPostProcess || rowsPerPage === -1 ? 'ALL' : rowsPerPage
        },
        { signal: controller.signal }
      )
      .then(res => {
        if (controller.signal.aborted || seq !== serverDrilldownSeqRef.current) return;
        if (!res.success || !res.data) {
          if (res.aborted) return;
          setServerDrilldownError(
            res.error?.message || 'Gagal memuat daftar Work Order KPI dari Supabase.'
          );
          return;
        }
        setServerDrilldownError(null);
        setServerDrilldownTickets(res.data.tickets || []);
        setServerDrilldownTotal(Number(res.data.total || 0));
        setServerDrilldownTotalUnfiltered(
          Number(res.data.totalUnfiltered ?? res.data.total ?? 0)
        );
        setServerDrilldownTotalPages(Math.max(1, Number(res.data.totalPages || 1)));
      })
      .catch((err: any) => {
        if (controller.signal.aborted || seq !== serverDrilldownSeqRef.current) return;
        setServerDrilldownError(
          err?.message || 'Gagal memuat daftar Work Order KPI dari Supabase.'
        );
      })
      .finally(() => {
        if (seq === serverDrilldownSeqRef.current && !controller.signal.aborted) {
          setIsServerDrilldownLoading(false);
          setIsServerDrilldownRefreshing(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    isServerDrilldownActive,
    activeKpiDrilldown,
    effectiveStartDate,
    installerFilter,
    areaFilter,
    currentUser?.role,
    debouncedLeaderSearch,
    backendDrilldownSort.sortBy,
    sortState.direction,
    needsClientDrilldownPostProcess,
    currentPage,
    rowsPerPage,
    woMutationVersion,
    serverDrilldownNonce
  ]);

  // Scope active installers for WhatsApp fallback & Broadcast modal
  const scopedInstallers = useMemo(() => {
    if (isLeaderScopeMissing) return [];
    return users.filter(u => {
      if (u.role !== 'installer' || u.active === false || u.isArchived) return false;
      if (currentUser?.role === 'leader') {
        if (
          !doesContractorScopeMatchCanonical({
            userContractorId: currentUser.contractorId,
            userContractorName: leaderContractor,
            targetContractorId: u.contractorId,
            targetContractorName: u.contractor
          })
        ) {
          return false;
        }
        if (leaderArea && u.area && !doesAreaScopeMatchCanonical(leaderArea, u.area)) return false;
      }
      return true;
    });
  }, [users, currentUser?.role, currentUser?.contractorId, isLeaderScopeMissing, leaderContractor, leaderArea]);

  const findInstallerUser = (t: Ticket): User | undefined => {
    if (t.installerId) {
      const byId = users.find(u => u.id === t.installerId);
      if (byId) return byId;
    }
    if (t.installerName) {
      const nameNorm = t.installerName.trim().toLowerCase();
      return users.find(u => u.name.trim().toLowerCase() === nameNorm);
    }
    return undefined;
  };

  const rawLivePool = useMemo(
    () => (currentUser?.role === 'leader' ? (scopedTickets ?? tickets ?? []) : (tickets ?? [])),
    [currentUser?.role, scopedTickets, tickets]
  );

  // Fetch Appointment Date (WIB) period from Supabase-backed API when user selects non-today date or range
  useEffect(() => {
    if (!isCustomPeriod || isLeaderScopeMissing || !currentUser) {
      setCustomRangeTickets(null);
      setRangeError(null);
      setIsRangeLoading(false);
      return;
    }

    const controller = new AbortController();
    setIsRangeLoading(true);
    setRangeError(null);

    fetchLeaderWorkOrdersByDateRange({
      startDate: effectiveStartDate,
      endDate: effectiveEndDate,
      signal: controller.signal
    }).then(res => {
      if (res.cancelled || controller.signal.aborted) return;
      if (res.success) {
        setCustomRangeTickets(res.tickets);
        lastValidRangeSnapshotRef.current = { key: activePeriodKey, tickets: res.tickets };
        setRangeError(null);
      } else {
        setRangeError(res.error || 'Gagal memuat data WO untuk periode tanggal yang dipilih.');
        if (lastValidRangeSnapshotRef.current?.key === activePeriodKey) {
          setCustomRangeTickets(lastValidRangeSnapshotRef.current.tickets);
        }
      }
      setIsRangeLoading(false);
    });

    return () => {
      controller.abort();
    };
  }, [
    isCustomPeriod,
    isLeaderScopeMissing,
    currentUser,
    effectiveStartDate,
    effectiveEndDate,
    activePeriodKey,
    rangeRefreshTick
  ]);

  // Reconcile server-fetched range snapshot with live Global System Sync / SSE updates
  const activePoolForPeriod = useMemo(() => {
    if (!isCustomPeriod) {
      return rawLivePool;
    }
    const baseSnapshot =
      customRangeTickets ??
      (lastValidRangeSnapshotRef.current?.key === activePeriodKey
        ? lastValidRangeSnapshotRef.current.tickets
        : null);
    if (baseSnapshot === null) {
      return rawLivePool;
    }
    return reconcileDateRangeTickets({
      searchedTickets: baseSnapshot,
      liveTickets: rawLivePool,
      startDate: effectiveStartDate,
      endDate: effectiveEndDate,
      seenInLiveIds: seenInLiveIdsRef.current
    });
  }, [
    isCustomPeriod,
    rawLivePool,
    customRangeTickets,
    activePeriodKey,
    effectiveStartDate,
    effectiveEndDate
  ]);

  // Single authoritative Exclusive Lifecycle Distribution (100.0% across 10 categories)
  const distribution = useMemo(
    () =>
      computeLeaderProgressDistribution({
        tickets: activePoolForPeriod,
        scopedTickets: activePoolForPeriod,
        currentUser,
        startDateWIB: effectiveStartDate,
        endDateWIB: effectiveEndDate,
        fallbackDateWIB: todayJakarta,
        allScopedForMissingDate: rawLivePool
      }),
    [
      activePoolForPeriod,
      currentUser,
      effectiveStartDate,
      effectiveEndDate,
      todayJakarta,
      rawLivePool
    ]
  );

  const baseLeaderTickets = distribution.baseTickets;

  const freshnessStatus = useMemo(
    () =>
      resolveKpiFreshnessStatus({
        kpiSummary,
        kpiError: isCustomPeriod ? rangeError : kpiError,
        isMatchedFilter: isCustomPeriod
          ? Boolean(customRangeTickets !== null && !rangeError)
          : isKpiSummaryMatchedCanonical(kpiSummary, {
              dateWIB: todayJakarta,
              scopeRole: currentUser?.role,
              scopeUserId: currentUser?.id,
              scopeContractorId: currentUser?.contractorId,
              scopeContractor: currentUser?.contractor,
              scopeArea: currentUser?.area
            }),
        hasLocalTickets: baseLeaderTickets.length > 0 || (isCustomPeriod && customRangeTickets !== null),
        isRefreshing: isCustomPeriod ? isRangeLoading : Boolean(isKpiLoading)
      }),
    [
      kpiSummary,
      kpiError,
      rangeError,
      isCustomPeriod,
      customRangeTickets,
      isRangeLoading,
      isKpiLoading,
      todayJakarta,
      currentUser?.role,
      currentUser?.id,
      currentUser?.contractorId,
      currentUser?.contractor,
      currentUser?.area,
      baseLeaderTickets.length
    ]
  );

  const activePoolLength = activePoolForPeriod.length;
  const displayState = useMemo(
    () =>
      resolveLeaderProgressDisplayState({
        isDataLoading: isDataLoading || (isCustomPeriod && isRangeLoading && customRangeTickets === null),
        isKpiLoading: isCustomPeriod ? isRangeLoading : isKpiLoading,
        hasKpiSummary: isCustomPeriod ? customRangeTickets !== null : Boolean(kpiSummary),
        kpiError: isCustomPeriod ? rangeError : kpiError,
        activePoolLength,
        baseLeaderTicketCount: distribution.totalDistinctWo,
        freshnessStatus
      }),
    [
      isDataLoading,
      isRangeLoading,
      isCustomPeriod,
      customRangeTickets,
      isKpiLoading,
      kpiSummary,
      rangeError,
      kpiError,
      activePoolLength,
      distribution.totalDistinctWo,
      freshnessStatus
    ]
  );
  const showLoadingPlaceholder = displayState.showLoadingPlaceholder;

  const scopedInstallerOptions = useMemo(() => {
    const set = new Set<string>();
    baseLeaderTickets.forEach(t => {
      const name = String(t.installerName || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [baseLeaderTickets]);

  const scopedAreaOptions = useMemo(() => {
    const set = new Set<string>();
    baseLeaderTickets.forEach(t => {
      const a = String(t.area || '').trim();
      if (a) set.add(a);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [baseLeaderTickets]);

  const workStatusOptions = useMemo(() => {
    const set = new Set<string>();
    baseLeaderTickets.forEach(t => {
      const ws = getTicketWorkStatus(t).status;
      if (ws) set.add(ws);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [baseLeaderTickets]);

  // Filtered Tickets using identical canonical predicate (`classifyLeaderProgressLifecycle`)
  const filteredTickets = useMemo(
    () =>
      filterLeaderProgressDistributionTickets(baseLeaderTickets, {
        selectedCategory,
        activeKpiDrilldown,
        installerFilter,
        areaFilter,
        workStatusFilter,
        woSearch,
        searchQuery,
        getWorkStatus: t => getTicketWorkStatus(t).status
      }),
    [
      baseLeaderTickets,
      activeKpiDrilldown,
      selectedCategory,
      installerFilter,
      areaFilter,
      workStatusFilter,
      woSearch,
      searchQuery
    ]
  );

  const handleSort = (field: string) => {
    setSortState(prev => {
      const nextDir = getNextSortDirection(prev.column, prev.direction, field);
      return {
        column: nextDir ? field : null,
        direction: nextDir
      };
    });
    setCurrentPage(1);
  };

  const displayTickets = useMemo(() => {
    if (isServerDrilldownActive) {
      let base = serverDrilldownTickets;
      if (workStatusFilter !== 'ALL') {
        base = base.filter(t => getTicketWorkStatus(t).status === workStatusFilter);
      }
      if (!backendDrilldownSort.clientSortOnly || !sortState.column || !sortState.direction) {
        return base;
      }
      return sortDataArray(base, sortState, (t: Ticket, col: string) => {
        switch (col) {
          case 'checkInAt':
            return t.checkInAt || '';
          case 'checkOutAt':
            return t.checkOutAt || '';
          case 'workDuration':
            return t.workDurationMinutes ?? null;
          case 'workStatus':
            return getTicketWorkStatus(t).status;
          default:
            return (t as any)[col] ?? '';
        }
      });
    }

    if (!sortState.column || !sortState.direction) return filteredTickets;
    return sortDataArray(filteredTickets, sortState, (t: Ticket, col: string) => {
      switch (col) {
        case 'installerName':
          return t.installerName || '';
        case 'idCustomer':
          return t.idCustomer || '';
        case 'woNumber':
          return t.woNumber || '';
        case 'area':
          return t.area || '';
        case 'contractor':
          return t.contactorName || t.contractorName || '';
        case 'checkInAt':
          return t.checkInAt || '';
        case 'checkOutAt':
          return t.checkOutAt || '';
        case 'workDuration':
          return t.workDurationMinutes ?? null;
        case 'workStatus':
          return getTicketWorkStatus(t).status;
        default:
          return (t as any)[col] ?? '';
      }
    });
  }, [
    isServerDrilldownActive,
    serverDrilldownTickets,
    workStatusFilter,
    backendDrilldownSort.clientSortOnly,
    filteredTickets,
    sortState
  ]);

  const activeFilterCount =
    (searchQuery.trim() ? 1 : 0) +
    (woSearch.trim() ? 1 : 0) +
    (installerFilter !== 'ALL' ? 1 : 0) +
    (areaFilter !== 'ALL' ? 1 : 0) +
    (workStatusFilter !== 'ALL' ? 1 : 0) +
    (selectedCategory !== 'all' ? 1 : 0) +
    (activeKpiDrilldown ? 1 : 0);

  const handleResetFilters = () => {
    setSearchQuery('');
    setWoSearch('');
    setInstallerFilter('ALL');
    setAreaFilter('ALL');
    setWorkStatusFilter('ALL');
    setSelectedCategory('all');
    if (activeKpiDrilldown) setActiveKpiDrilldown(null);
    setHasSamePageKpiSelection(false);
    samePageDrilldownSignatureRef.current = null;
    setSortState({ column: 'woNumber', direction: 'asc' });
    setCurrentPage(1);
  };

  // Pagination (backend-paginated for live KPI drilldown unless local status/duration post-filter applies)
  const useBackendPaginationSlice = isServerDrilldownActive && !needsClientDrilldownPostProcess;
  const effectiveTotalItems = useBackendPaginationSlice
    ? serverDrilldownTotal
    : displayTickets.length;
  const totalPages = useBackendPaginationSlice
    ? serverDrilldownTotalPages
    : rowsPerPage === -1
    ? 1
    : Math.max(1, Math.ceil(displayTickets.length / rowsPerPage));
  const paginatedTickets = useMemo(() => {
    if (useBackendPaginationSlice) return displayTickets;
    if (rowsPerPage === -1) return displayTickets;
    const start = (currentPage - 1) * rowsPerPage;
    return displayTickets.slice(start, start + rowsPerPage);
  }, [useBackendPaginationSlice, displayTickets, currentPage, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  // Auto-scroll viewport directly to the filtered WO list section once data is ready
  useEffect(() => {
    if (!drilldownSignature) {
      lastScrolledDrilldownKeyRef.current = null;
      return;
    }
    if (showLoadingPlaceholder || (isCustomPeriod && isRangeLoading)) {
      return;
    }
    if (lastScrolledDrilldownKeyRef.current === drilldownSignature) {
      return;
    }
    if (samePageDrilldownSignatureRef.current === drilldownSignature) {
      // Same-page KPI click uses the floating down-arrow button instead of jumping immediately
      lastScrolledDrilldownKeyRef.current = drilldownSignature;
      return;
    }
    const targetEl = woListSectionRef.current;
    if (!targetEl || typeof targetEl.scrollIntoView !== 'function') {
      return;
    }
    lastScrolledDrilldownKeyRef.current = drilldownSignature;

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      const rafId = window.requestAnimationFrame(() => {
        woListSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [drilldownSignature, showLoadingPlaceholder, isCustomPeriod, isRangeLoading]);

  const toggleRowExpand = (id: string) => {
    setExpandedRowIds(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const exportFilePeriodTag =
    effectiveStartDate === effectiveEndDate
      ? effectiveStartDate
      : `${effectiveStartDate}_sd_${effectiveEndDate}`;

  // Export functions
  const handleCopy = () => {
    const textRows = displayTickets.map(t => {
      const cls = classifyLeaderProgressLifecycle(t);
      return `${t.idCustomer || '-'}\t${t.woNumber}\t${t.appointmentDate || '-'}\t${t.installerName || '-'}\t${cls.label}\t${cls.isButuhApproval ? 'Butuh Approval' : '-'}`;
    });
    const header = 'ID Customer\tWO Number\tDate WO\tInstaller\tKategori Lifecycle\tButuh Approval';
    navigator.clipboard.writeText([header, ...textRows].join('\n')).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    });
  };

  const handleExportCSV = () => {
    const csvRows = [
      ['ID Customer', 'WO Number', 'Date WO', 'Installer', 'Slot Time', 'Kategori Lifecycle', 'Butuh Approval', 'WO Agent', 'WO Reason Agent', 'WO Installer', 'WO Reason Installer', 'WO Remarks Installer']
    ];
    displayTickets.forEach(t => {
      const cls = classifyLeaderProgressLifecycle(t);
      csvRows.push([
        t.idCustomer || '',
        t.woNumber || '',
        t.appointmentDate || '',
        t.installerName || '',
        t.slotTime || '',
        cls.label,
        cls.isButuhApproval ? 'Ya' : 'Tidak',
        t.statusWOAgent || '',
        (t as any).reasonWOAgent || '',
        t.statusWOInstaller || '',
        (t as any).reasonWOInstaller || '',
        t.remarksWOInstaller || ''
      ]);
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + csvRows.map(e => e.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Leader_Progress_WO_${exportFilePeriodTag}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportExcel = () => {
    const data = displayTickets.map(t => {
      const cls = classifyLeaderProgressLifecycle(t);
      return {
        'ID Customer': t.idCustomer || '-',
        'WO Number': t.woNumber,
        'Date WO': t.appointmentDate || '-',
        'Installer': t.installerName || 'Unassigned',
        'Slot Time': t.slotTime || '-',
        'Kategori Lifecycle': cls.label,
        'Butuh Approval': cls.isButuhApproval ? 'Ya' : 'Tidak',
        'WO Agent': t.statusWOAgent || '-',
        'WO Reason Agent': (t as any).reasonWOAgent || '-',
        'WO Installer': t.statusWOInstaller || '-',
        'WO Reason Installer': (t as any).reasonWOInstaller || '-',
        'WO Remarks Installer': t.remarksWOInstaller || '-'
      };
    });
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Progress WO');
    XLSX.writeFile(workbook, `Leader_Progress_WO_${exportFilePeriodTag}.xlsx`);
  };

  const handlePrint = () => {
    window.print();
  };

  const collectEvidencePhotos = (t: Ticket): EvidencePhotoItem[] => {
    const items: EvidencePhotoItem[] = [];
    const seen = new Set<string>();
    (t.technicalReport?.photoSlots || []).forEach(slot => {
      if (slot.url && !seen.has(slot.url)) {
        seen.add(slot.url);
        items.push({
          url: slot.url,
          label: slot.fileName || slot.title || slot.slotKey
        });
      }
    });
    (t.technicalReport?.photos || []).forEach((url, idx) => {
      if (url && !seen.has(url)) {
        seen.add(url);
        items.push({
          url,
          label: `Foto Lapangan ${idx + 1}`
        });
      }
    });
    return items;
  };

  const getCardProgressMeta = (t: Ticket) => {
    const cls = classifyLeaderProgressLifecycle(t);
    const badgeCls = LIFECYCLE_BADGE_CLASS_MAP[cls.category];
    switch (cls.category) {
      case 'wo_selesai':
        return { percent: 100, barColor: 'bg-[#218A63] dark:bg-emerald-500', label: 'WO Selesai — Approved - Done oleh Dispatch', badgeCls, badgeText: cls.label, cls };
      case 'report_complete':
        return { percent: 90, barColor: 'bg-indigo-500', label: 'Laporan COMPLETE dikirim — menunggu persetujuan akhir', badgeCls, badgeText: cls.label, cls };
      case 'perlu_revisi':
        return { percent: 55, barColor: 'bg-[#D45B66] dark:bg-rose-500', label: 'Perlu Revisi — dikembalikan oleh Dispatch', badgeCls, badgeText: cls.label, cls };
      case 'pending':
        return { percent: 45, barColor: 'bg-amber-500', label: t.statusWOInstaller || 'WO berstatus Pending', badgeCls, badgeText: cls.label, cls };
      case 'reschedule':
        return { percent: 40, barColor: 'bg-[var(--mj-primary-interactive)] dark:bg-[#7C3AED]', label: 'Jadwal Ulang / Reschedule', badgeCls, badgeText: cls.label, cls };
      case 'cancel':
        return { percent: 15, barColor: 'bg-[#D45B66] dark:bg-rose-500', label: 'Dibatalkan / Cancel', badgeCls, badgeText: cls.label, cls };
      case 'checkin_progress': {
        const ws = getTicketWorkStatus(t);
        return {
          percent: 70,
          barColor: 'bg-[var(--mj-primary-interactive)] dark:bg-[#7C3AED]',
          label: ws.status === 'Sedang Dikerjakan' ? 'Check-in / Sedang Dikerjakan' : t.statusWOInstaller || 'Check-in / Progress',
          badgeCls,
          badgeText: cls.label,
          cls
        };
      }
      case 'tugas_baru':
        return { percent: 25, barColor: 'bg-[var(--theme-primary)] dark:bg-[#7135B5]', label: 'Tugas Baru — Sudah di-assign, belum check-in', badgeCls, badgeText: cls.label, cls };
      case 'belum_assign':
        return { percent: 0, barColor: 'bg-slate-300 dark:bg-slate-600', label: 'Belum memiliki assignment installer yang valid', badgeCls, badgeText: cls.label, cls };
      case 'status_tidak_terpetakan':
      default:
        return {
          percent: 0,
          barColor: 'bg-[#D45B66] dark:bg-rose-500',
          label: cls.unmappedReasons[0] || 'Status database belum memiliki pemetaan lifecycle tervalidasi',
          badgeCls,
          badgeText: cls.label,
          cls
        };
    }
  };

  const handleCopyBroadcast = () => {
    if (!broadcastMessage.trim()) return;
    navigator.clipboard.writeText(broadcastMessage.trim()).then(() => {
      setBroadcastCopied(true);
      setTimeout(() => setBroadcastCopied(false), 2000);
    });
  };

  if (isLeaderScopeMissing) {
    return (
      <section
        data-testid="leader-progress-scope-unavailable"
        className="rounded-2xl bg-[#FFF2D9] dark:bg-amber-950/40 border border-[#F2CF95] dark:border-amber-700/70 p-6 text-center space-y-3 my-2"
      >
        <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-[#9D661F] dark:text-amber-300 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
          Konfigurasi Scope Leader Belum Tersedia
        </h2>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-amber-100/90 max-w-lg mx-auto leading-relaxed">
          Akun Leader Anda belum terikat ke data Kontraktor yang sah. Sistem tidak menampilkan ringkasan progres sebelum scope kontraktor dan area dikonfigurasi oleh Super Admin.
        </p>
      </section>
    );
  }

  const periodDisplayLabel =
    distribution.period.startDateWIB === distribution.period.endDateWIB
      ? `${formatAppointmentDateDisplay(distribution.period.startDateWIB)} (${distribution.period.startDateWIB})`
      : `${formatAppointmentDateDisplay(distribution.period.startDateWIB)} – ${formatAppointmentDateDisplay(distribution.period.endDateWIB)}`;
  const activeErrorMessage = isCustomPeriod ? rangeError : kpiError;
  const isDistributionValid = distribution.validation.isValid;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Stitch Operational Command Header */}
      <div className="mj-command-header p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--mj-accent-container)] text-[var(--mj-on-accent)] mj-label-sm uppercase tracking-[0.06em]">
              PEMANTAUAN LAPANGAN • DISTRIBUSI LIFECYCLE 100.0%
            </span>
            <h1 className="mj-headline-lg text-[var(--mj-text-primary)] mt-1">
              Status Pengerjaan WO
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 mj-body-md text-[var(--mj-text-secondary)]">
              <span className="font-semibold text-[var(--mj-on-surface-selected)] dark:text-[var(--mj-brand-lilac)]">
                {leaderContractor || (currentUser?.role === 'leader' ? 'Kontraktor Belum Tersedia' : 'Semua Mitra')}
              </span>
              {leaderArea && <span>• {leaderArea}</span>}
              <span className="inline-flex items-center gap-1 mj-mono-sm">
                <Calendar className="w-3.5 h-3.5 text-[var(--mj-primary-interactive)]" />
                {periodDisplayLabel} (WIB)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <KpiFreshnessBadge
              status={freshnessStatus}
              lastUpdatedAt={lastKpiUpdatedAt}
              errorMessage={activeErrorMessage}
              isRefreshing={isCustomPeriod ? isRangeLoading : Boolean(isKpiLoading)}
              compact
            />
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing}
              className={`mj-btn-leader-neutral inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[var(--theme-text-primary)] dark:text-purple-100 cursor-pointer ${
                isSyncing ? 'mj-btn-loading' : ''
              }`}
              title="Muat ulang progres lapangan terbaru dari server"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#d0bcff] ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Memuat...' : 'Refresh Data'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLifecycleKpi(prev => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs cursor-pointer ${
                showLifecycleKpi
                  ? 'mj-btn-leader-primary'
                  : 'mj-btn-leader-neutral text-[var(--theme-text-secondary)] dark:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">KPI Lifecycle</span>
            </button>
          </div>
        </div>

        {/* Appointment Date (WIB) Period Selector Bar */}
        <div className="pt-2.5 border-t border-[var(--theme-border)] dark:border-purple-900/40 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl p-0.5 bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-purple-900/60">
              <button
                type="button"
                onClick={() => {
                  setPeriodMode('single');
                  setEndDateInput(startDateInput || todayJakarta);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  periodMode === 'single'
                    ? 'bg-[var(--theme-primary)] text-white dark:bg-[#6D28D9]'
                    : 'text-[var(--theme-text-secondary)] dark:text-slate-300'
                }`}
              >
                Satu Hari
              </button>
              <button
                type="button"
                onClick={() => {
                  setPeriodMode('range');
                  setHasCustomPeriodSelection(true);
                  if (!endDateInput || endDateInput < (startDateInput || todayJakarta)) {
                    setEndDateInput(startDateInput || todayJakarta);
                  }
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  periodMode === 'range'
                    ? 'bg-[var(--theme-primary)] text-white dark:bg-[#6D28D9]'
                    : 'text-[var(--theme-text-secondary)] dark:text-slate-300'
                }`}
              >
                Rentang Tanggal
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <label className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-slate-300">
                {periodMode === 'single' ? 'Appointment Date (WIB):' : 'Dari (WIB):'}
              </label>
              <input
                type="date"
                value={effectiveStartDate}
                onChange={e => {
                  const val = e.target.value || todayJakarta;
                  setHasCustomPeriodSelection(true);
                  setStartDateInput(val);
                  if (periodMode === 'single' || !endDateInput || endDateInput < val) {
                    setEndDateInput(val);
                  }
                  setCurrentPage(1);
                }}
                aria-label="Appointment Date mulai WIB"
                className="px-2.5 py-1 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-purple-800/70 text-[11px] font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]"
              />

              {periodMode === 'range' && (
                <>
                  <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-slate-400">s.d.</span>
                  <input
                    type="date"
                    value={effectiveEndDate}
                    min={effectiveStartDate}
                    onChange={e => {
                      const val = e.target.value || effectiveStartDate;
                      setHasCustomPeriodSelection(true);
                      setEndDateInput(val < effectiveStartDate ? effectiveStartDate : val);
                      setCurrentPage(1);
                    }}
                    aria-label="Appointment Date akhir WIB"
                    className="px-2.5 py-1 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-purple-800/70 text-[11px] font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]"
                  />
                </>
              )}

              {isCustomPeriod && (
                <button
                  type="button"
                  onClick={handleResetToToday}
                  className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  Hari Ini (WIB)
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-slate-400">
            Rentang WIB: [{distribution.period.startDateWIB} 00:00:00 – &lt; {distribution.period.endExclusiveDateWIB} 00:00:00]
            {isRangeLoading && <span className="ml-2 font-sans font-semibold text-[var(--mj-primary-interactive)]">Memuat periode...</span>}
          </div>
        </div>
      </div>

      {activeErrorMessage && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
            freshnessStatus === 'STALE'
              ? 'bg-[#FFF2D9] dark:bg-amber-950/40 border-[#F2CF95] dark:border-amber-700/60 text-[#9D661F] dark:text-amber-200'
              : 'bg-[#FCE9EB] dark:bg-rose-950/40 border-[#F3C5CA] dark:border-rose-700/60 text-[#9B2C37] dark:text-rose-200'
          }`}
        >
          <span className="font-semibold">
            {freshnessStatus === 'STALE'
              ? `Menampilkan snapshot terakhir (STALE) — gagal sinkronisasi: ${activeErrorMessage}`
              : `Data server gagal dimuat: ${activeErrorMessage}`}
          </span>
          <button
            type="button"
            onClick={handleManualSync}
            className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold cursor-pointer shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Collapsible Live WO Lifecycle KPI Summary Cards */}
      {showLifecycleKpi && (
        <DashboardKpiSummaryCards
          compact={true}
          onDrillDown={(filterKey, filters) => {
            const nextContractor = filters?.contractor;
            const nextArea = filters?.area;
            samePageDrilldownSignatureRef.current = [
              filterKey,
              effectiveStartDate || '',
              nextContractor || '',
              nextArea || '',
              ''
            ].join('|');
            setActiveKpiDrilldown({
              filterKey,
              dateWIB: effectiveStartDate,
              contractor: nextContractor,
              area: nextArea
            });
            setHasSamePageKpiSelection(true);
            setCurrentPage(1);
          }}
        />
      )}

      {/* Primary Distribution Summary Bar + Secondary Butuh Approval Indicator */}
      <section
        data-testid="leader-distribution-summary"
        className="rounded-2xl bg-white dark:bg-[#1A0E2E] border border-[var(--theme-border)] dark:border-purple-900/60 p-3.5 sm:p-4 shadow-xs"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
          <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#231440] border border-[var(--theme-border)] dark:border-purple-900/50 p-3">
            <div className="text-[10.5px] uppercase tracking-wider font-bold text-[var(--theme-text-muted)] dark:text-purple-200/80">
              Total WO Denominator
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                <AnimatedCount value={displayState.isHardErrorNoData ? null : distribution.totalDistinctWo} isLoading={showLoadingPlaceholder} />
              </span>
              <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-slate-300">
                WO unik
              </span>
            </div>
            <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-slate-400 mt-0.5 truncate">
              COUNT(DISTINCT canonical WO)
            </div>
          </div>

          <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#231440] border border-[var(--theme-border)] dark:border-purple-900/50 p-3">
            <div className="text-[10.5px] uppercase tracking-wider font-bold text-[var(--theme-text-muted)] dark:text-purple-200/80">
              Periode Appointment (WIB)
            </div>
            <div className="mt-1 text-sm font-bold text-[var(--theme-text-primary)] dark:text-white leading-snug">
              {periodDisplayLabel}
            </div>
            <div className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-slate-400 mt-0.5">
              Basis cohort tanggal terkini
            </div>
          </div>

          <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#231440] border border-[var(--theme-border)] dark:border-purple-900/50 p-3">
            <div className="text-[10.5px] uppercase tracking-wider font-bold text-[var(--theme-text-muted)] dark:text-purple-200/80">
              Distribusi Keseluruhan
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`font-display text-2xl font-extrabold font-mono tabular-nums ${
                  !isDistributionValid
                    ? 'text-[#9B2C37] dark:text-rose-300'
                    : distribution.totalDistinctWo > 0
                    ? 'text-[#218A63] dark:text-emerald-300'
                    : 'text-[var(--theme-text-secondary)] dark:text-slate-300'
                }`}
              >
                {displayState.isHardErrorNoData || !isDistributionValid
                  ? '—'
                  : distribution.validation.percentageSumDisplay}
              </span>
              {isDistributionValid && distribution.totalDistinctWo > 0 && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#218A63] dark:text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Tepat 100.0%
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-slate-400 mt-0.5">
              10 kategori saling eksklusif
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (activeKpiDrilldown) setActiveKpiDrilldown(null);
              samePageDrilldownSignatureRef.current = null;
              const nextCat = selectedCategory === 'butuh_approval' ? 'all' : 'butuh_approval';
              setSelectedCategory(nextCat);
              setHasSamePageKpiSelection(nextCat !== 'all');
              setCurrentPage(1);
            }}
            aria-pressed={selectedCategory === 'butuh_approval'}
            className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
              selectedCategory === 'butuh_approval'
                ? 'bg-[#FFF2D9] dark:bg-amber-950/60 border-[#D97706] ring-2 ring-amber-400/40'
                : 'bg-[var(--theme-bg)] dark:bg-[#231440] border-[var(--theme-border)] dark:border-purple-900/50 hover:border-amber-400/70'
            }`}
            title="Atribut verifikasi sekunder — sudah termasuk di kategori utama dan tidak dijumlahkan ke 100.0%"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10.5px] uppercase tracking-wider font-bold text-[#9D661F] dark:text-amber-300">
                Butuh Approval (Sekunder)
              </span>
              <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-[#9D661F] dark:text-amber-300">
                Non-Aditif
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                <AnimatedCount value={displayState.isHardErrorNoData ? null : distribution.butuhApprovalCount} isLoading={showLoadingPlaceholder} />
              </span>
              <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-slate-300">
                menunggu Dispatch
              </span>
            </div>
            <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-slate-400 mt-0.5 truncate">
              Klik untuk lihat WO butuh approval
            </div>
          </button>
        </div>
      </section>

      {/* Distribution Consistency Error Banner (Blocks displaying invalid numbers as valid) */}
      {!isDistributionValid && (
        <div
          role="alert"
          data-testid="leader-distribution-error"
          className="rounded-xl bg-[#FCE9EB] dark:bg-rose-950/60 border border-[#F3C5CA] dark:border-rose-700 px-4 py-3 text-xs text-[#9B2C37] dark:text-rose-200 space-y-1"
        >
          <div className="flex items-center gap-2 font-extrabold">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Kegagalan Validasi Distribusi Eksklusif</span>
          </div>
          <p className="leading-relaxed">
            {distribution.validation.errors.join(' ')}
          </p>
        </div>
      )}

      {/* Data Quality Indicators (Unmapped Status, Missing Appointment Date, Conflicting Duplicates) */}
      {(distribution.unmappedCount > 0 ||
        distribution.missingAppointmentDateCount > 0 ||
        distribution.integrityAnomalies.length > 0 ||
        distribution.invalidIdentityCount > 0) && (
        <section
          data-testid="leader-data-quality-warnings"
          className="rounded-xl bg-[#FFF2D9] dark:bg-amber-950/35 border border-[#F2CF95] dark:border-amber-800/70 px-3.5 py-3 text-xs text-[#7C4D12] dark:text-amber-200 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-amber-400 shrink-0" />
              <span>Indikator Kualitas Data</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {distribution.unmappedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (activeKpiDrilldown) setActiveKpiDrilldown(null);
                    samePageDrilldownSignatureRef.current = null;
                    const nextCat =
                      selectedCategory === 'status_tidak_terpetakan'
                        ? 'all'
                        : 'status_tidak_terpetakan';
                    setSelectedCategory(nextCat);
                    setHasSamePageKpiSelection(nextCat !== 'all');
                    setCurrentPage(1);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#FCE9EB] dark:bg-rose-950/70 border border-[#F3C5CA] dark:border-rose-700 text-[#9B2C37] dark:text-rose-200 font-bold text-[11px] cursor-pointer"
                >
                  {distribution.unmappedCount} Status Tidak Terpetakan
                </button>
              )}
              {distribution.missingAppointmentDateCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMissingDateList(prev => !prev)}
                  className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-[#231440] border border-[#F2CF95] dark:border-amber-700/70 font-bold text-[11px] cursor-pointer"
                >
                  {distribution.missingAppointmentDateCount} WO Tanpa Appointment Date {showMissingDateList ? '▲' : '▼'}
                </button>
              )}
              {distribution.integrityAnomalies.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowIntegrityDetails(prev => !prev)}
                  className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-[#231440] border border-[#F2CF95] dark:border-amber-700/70 font-bold text-[11px] cursor-pointer"
                >
                  {distribution.integrityAnomalies.length} Duplikat/Konflik WO {showIntegrityDetails ? '▲' : '▼'}
                </button>
              )}
            </div>
          </div>

          <ul className="list-disc list-inside space-y-0.5 text-[11px] leading-relaxed">
            {distribution.unmappedCount > 0 && (
              <li>
                <strong>{distribution.unmappedCount} WO</strong> memiliki status belum terpetakan atau konflik field dan diklasifikasikan ke <strong>Status Tidak Terpetakan</strong> (tidak dimasukkan ke Pending).
              </li>
            )}
            {distribution.missingAppointmentDateCount > 0 && (
              <li>
                <strong>{distribution.missingAppointmentDateCount} WO</strong> dalam scope Anda tidak memiliki Appointment Date valid sehingga tidak dimasukkan ke denominator periode.
              </li>
            )}
            {distribution.invalidIdentityCount > 0 && (
              <li>
                <strong>{distribution.invalidIdentityCount} record</strong> tidak memiliki canonical WO ID yang valid sehingga dikecualikan dari denominator.
              </li>
            )}
            {distribution.integrityAnomalies.length > 0 && (
              <li>
                Terdeteksi <strong>{distribution.integrityAnomalies.length} WO</strong> dengan record ganda ({distribution.duplicateResolvedCount} baris duplikat disatukan ke 1 canonical WO ID).
              </li>
            )}
          </ul>

          {showMissingDateList && distribution.missingAppointmentDateTickets.length > 0 && (
            <div className="pt-2 border-t border-[#F2CF95]/70 dark:border-amber-800/60 flex flex-wrap gap-1.5">
              {distribution.missingAppointmentDateTickets.slice(0, 20).map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTicket(t)}
                  className="px-2 py-0.5 rounded bg-white dark:bg-[#1A0E2E] border border-[#F2CF95] dark:border-amber-800 font-mono text-[10.5px] font-bold hover:underline cursor-pointer"
                >
                  #{t.woNumber || t.id} ({t.customerName || 'Pelanggan'})
                </button>
              ))}
              {distribution.missingAppointmentDateTickets.length > 20 && (
                <span className="text-[10.5px] font-semibold px-2 py-0.5">
                  +{distribution.missingAppointmentDateTickets.length - 20} lainnya
                </span>
              )}
            </div>
          )}

          {showIntegrityDetails && distribution.integrityAnomalies.length > 0 && (
            <div className="pt-2 border-t border-[#F2CF95]/70 dark:border-amber-800/60 space-y-1 text-[11px]">
              {distribution.integrityAnomalies.slice(0, 10).map(anom => (
                <div key={anom.key} className="font-mono text-[10.5px]">
                  • {anom.detail}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 10 Exclusive Lifecycle Category Cards Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 min-[1440px]:grid-cols-5 gap-2.5 sm:gap-3 items-stretch">
        {LEADER_PROGRESS_LIFECYCLE_ITEMS.map(item => {
          const IconComp = KPI_ICON_MAP[item.icon];
          const count = distribution.categoryCounts[item.category];
          const pct = distribution.categoryPercentages[item.category];
          const displayCount = displayState.isHardErrorNoData || !isDistributionValid ? null : count;
          const pctDisplay =
            displayState.isHardErrorNoData || !isDistributionValid || pct === null
              ? '—'
              : `${pct.toFixed(1)}%`;
          const barWidth =
            displayState.isHardErrorNoData || !isDistributionValid || pct === null ? 0 : pct;
          const isActive = selectedCategory === item.category;
          const isActionAttention =
            !displayState.isHardErrorNoData &&
            (item.category === 'belum_assign' ||
              item.category === 'pending' ||
              item.category === 'cancel' ||
              item.category === 'perlu_revisi' ||
              item.category === 'status_tidak_terpetakan') &&
            count > 0;
          const toneStyle = getKpiToneStyles(item.tone, isActionAttention, item.family);
          const cardTone = mapKpiToneToCardTone(item.tone, isActionAttention);
          const actionBorderClass = isActionAttention
            ? cardTone === 'danger'
              ? 'mj-stitch-kpi-card--action-danger'
              : 'mj-stitch-kpi-card--action-warn'
            : undefined;

          return (
            <KpiCard
              key={item.category}
              testId={`leader-lifecycle-card-${item.category}`}
              size="compact"
              interactive
              selectable
              selectionMode="toggle"
              selected={isActive}
              isLoading={showLoadingPlaceholder}
              kpiFamily={item.family}
              tone={cardTone}
              className={actionBorderClass}
              icon={IconComp}
              title={item.label}
              familyTag={
                item.isException ? (
                  <span className="inline-block px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider leading-none rounded bg-[#FCE9EB] dark:bg-rose-950/70 text-[#9B2C37] dark:text-rose-200 border border-[#F3C5CA] dark:border-rose-700">
                    Kualitas Data
                  </span>
                ) : toneStyle.cornerTag ? (
                  <span className={`inline-block px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider leading-none ${toneStyle.cornerTagCls}`}>
                    {toneStyle.cornerTag}
                  </span>
                ) : undefined
              }
              value={<AnimatedCount value={displayCount} isLoading={showLoadingPlaceholder} />}
              valueSuffix={
                <span className={`mj-mono-sm font-bold tabular-nums ${toneStyle.sublabelText}`}>
                  {showLoadingPlaceholder ? '—' : pctDisplay}
                </span>
              }
              footerSlot={
                <div className="mt-1.5 h-1.5 w-full rounded-full overflow-hidden bg-[var(--mj-surface-soft)]">
                  <div
                    className={`h-full rounded-full transition-all ${toneStyle.barColor}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
              }
              ariaLabel={`${item.label}: ${displayCount !== null ? `${displayCount} WO` : '—'} (${pctDisplay})`}
              onClick={() => {
                if (activeKpiDrilldown) setActiveKpiDrilldown(null);
                samePageDrilldownSignatureRef.current = null;
                const nextCat = isActive ? 'all' : item.category;
                setSelectedCategory(nextCat);
                setHasSamePageKpiSelection(nextCat !== 'all');
                setCurrentPage(1);
              }}
            />
          );
        })}
      </div>

      {/* Distribution Validation Summary */}
      <section
        data-testid="leader-distribution-validation"
        className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#170C2B] border border-[var(--theme-border)] dark:border-purple-900/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px]"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span>
            <span className="text-[var(--theme-text-muted)] dark:text-slate-400">Total Distinct WO: </span>
            <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white tabular-nums">
              {distribution.totalDistinctWo}
            </strong>
          </span>
          <span>
            <span className="text-[var(--theme-text-muted)] dark:text-slate-400">Terklasifikasi Normal: </span>
            <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white tabular-nums">
              {distribution.normalClassifiedCount}
            </strong>
          </span>
          <span>
            <span className="text-[var(--theme-text-muted)] dark:text-slate-400">Status Tidak Terpetakan: </span>
            <strong
              className={`font-mono tabular-nums ${
                distribution.unmappedCount > 0
                  ? 'text-[#9B2C37] dark:text-rose-300'
                  : 'text-[var(--theme-text-primary)] dark:text-white'
              }`}
            >
              {distribution.unmappedCount}
            </strong>
          </span>
          <span>
            <span className="text-[var(--theme-text-muted)] dark:text-slate-400">Total Persentase: </span>
            <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white tabular-nums">
              {isDistributionValid ? distribution.validation.percentageSumDisplay : '—'}
            </strong>
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold border ${
            !isDistributionValid
              ? 'bg-[#FCE9EB] dark:bg-rose-950/70 text-[#9B2C37] dark:text-rose-200 border-[#F3C5CA] dark:border-rose-700'
              : distribution.totalDistinctWo === 0
              ? 'bg-[var(--theme-bg-secondary)] dark:bg-[#251545] text-[var(--theme-text-secondary)] dark:text-slate-300 border-[var(--theme-border)] dark:border-purple-800'
              : 'bg-[#E4F5EC] dark:bg-emerald-950/60 text-[#218A63] dark:text-emerald-300 border-[#B7E4CC] dark:border-emerald-800'
          }`}
        >
          {!isDistributionValid ? (
            <>
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Validasi Gagal</span>
            </>
          ) : distribution.totalDistinctWo === 0 ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Denominator Kosong</span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Konsisten (100.0%)</span>
            </>
          )}
        </span>
      </section>

      {/* Filtered WO List / Table Section (Scroll Target & Active KPI Banner) */}
      <section
        ref={woListSectionRef}
        data-testid="leader-wo-list-section"
        className="scroll-mt-4 space-y-3"
      >
        {/* Active KPI Filter Banner (Always visible directly at the WO List) */}
        {activeKpiDrilldown && (
          <div
            data-testid="leader-active-kpi-banner"
            className="rounded-xl bg-gradient-to-r from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] dark:bg-none dark:bg-[#1f1638] text-[var(--theme-text-primary)] dark:text-white px-4 py-3 border border-[var(--theme-primary-border)] dark:border-[#3E246F] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary)] dark:bg-[#7135B5] text-white font-bold text-[10.5px]">
                Filter KPI Dashboard
              </span>
              <span className="font-bold">
                {activeDrilldownLabel}
              </span>
              <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#E9D5FF] tabular-nums">
                {isServerDrilldownActive && serverDrilldownError && serverDrilldownTickets.length === 0 ? (
                  '(—)'
                ) : (
                  <>
                    (<AnimatedCount
                      value={isServerDrilldownActive ? (debouncedLeaderSearch ? effectiveTotalItems : serverDrilldownTotalUnfiltered) : displayTickets.length}
                      suffix=" WO ditemukan"
                      isLoading={showLoadingPlaceholder || (isServerDrilldownActive && isServerDrilldownLoading && serverDrilldownTickets.length === 0)}
                    />)
                  </>
                )}
              </span>
              {isServerDrilldownActive && isServerDrilldownRefreshing && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                  Memperbarui Supabase…
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isServerDrilldownActive && (
                <button
                  type="button"
                  onClick={() => setServerDrilldownNonce(n => n + 1)}
                  disabled={isServerDrilldownLoading || isServerDrilldownRefreshing}
                  className="mj-btn-leader-neutral mj-btn-xs inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${isServerDrilldownLoading || isServerDrilldownRefreshing ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveKpiDrilldown(null);
                  setSelectedCategory('all');
                  setHasSamePageKpiSelection(false);
                  samePageDrilldownSignatureRef.current = null;
                  setCurrentPage(1);
                }}
                className="mj-btn-leader-neutral mj-btn-xs inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[var(--theme-text-primary)] dark:text-white text-xs cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset Filter KPI</span>
              </button>
            </div>
          </div>
        )}

        {isServerDrilldownActive && serverDrilldownError && (
          <div
            data-testid="leader-kpi-drilldown-error"
            className="rounded-xl bg-[#FCE9EB] dark:bg-rose-950/50 border border-[#F3C5CA] dark:border-rose-700/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B2C37] dark:text-rose-200"
          >
            <span className="font-semibold">
              {serverDrilldownTickets.length > 0
                ? `Menampilkan snapshot sebelumnya — gagal sinkronisasi drilldown KPI: ${serverDrilldownError}`
                : `Gagal memuat daftar Work Order KPI dari Supabase: ${serverDrilldownError}`}
            </span>
            <button
              type="button"
              onClick={() => setServerDrilldownNonce(n => n + 1)}
              className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold cursor-pointer shrink-0"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {isServerDrilldownActive && isServerDrilldownLoading && serverDrilldownTickets.length === 0 && (
          <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#1A0E2E] border border-[var(--theme-border)] dark:border-purple-900/60 px-4 py-3 flex items-center gap-2 text-xs font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>Mengambil daftar Work Order terbaru dari Supabase…</span>
          </div>
        )}

      {/* Compact All-Status Toggle + Secondary Filter Chip + Reset / Mobile Header Popovers */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar flex-1 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (activeKpiDrilldown) setActiveKpiDrilldown(null);
                setSelectedCategory('all');
                setCurrentPage(1);
              }}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs cursor-pointer ${
                selectedCategory === 'all' && !activeKpiDrilldown
                  ? 'mj-btn-leader-secondary mj-btn-xs'
                  : 'mj-btn-leader-neutral mj-btn-xs'
              }`}
            >
              Semua Status (<AnimatedCount value={distribution.totalDistinctWo} isLoading={showLoadingPlaceholder} />)
            </button>

            {selectedCategory !== 'all' && (
              <span className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-border)] dark:border-[#5B35B1] text-xs font-bold">
                <span>
                  {selectedCategory === 'butuh_approval'
                    ? `Butuh Approval Sekunder (${distribution.butuhApprovalCount} WO)`
                    : `${LEADER_PROGRESS_LIFECYCLE_ITEMS.find(i => i.category === selectedCategory)?.label || selectedCategory} (${distribution.categoryCounts[selectedCategory]} WO)`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (activeKpiDrilldown) setActiveKpiDrilldown(null);
                    setSelectedCategory('all');
                    setCurrentPage(1);
                  }}
                  aria-label="Hapus filter kategori"
                  className="hover:opacity-75 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
          </div>

          <TableResetFilterButton
            activeCount={activeFilterCount}
            onReset={handleResetFilters}
            label="Reset Search/Filter"
            testId="leader-progress-reset-filters"
          />
        </div>

        {isCompactUI && (
          <div className="flex flex-wrap items-center gap-1.5">
            <HeaderSearchPopover
              label="WO / Pelanggan"
              value={woSearch}
              onChange={val => {
                setWoSearch(val);
                setCurrentPage(1);
              }}
              placeholder="Cari WO, ID, atau cluster..."
              sortActive={sortState.column === 'woNumber'}
              sortDir={sortState.column === 'woNumber' ? sortState.direction : null}
              onCycleSort={() => handleSort('woNumber')}
            />
            <HeaderCategoryDropdown
              label="Teknisi"
              value={installerFilter}
              defaultValue="ALL"
              allLabel="Semua Teknisi"
              options={[
                { value: 'ALL', label: 'Semua Teknisi' },
                ...scopedInstallerOptions.map(name => ({ value: name, label: name }))
              ]}
              onChange={val => {
                setInstallerFilter(val);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'installerName'}
              sortDir={sortState.column === 'installerName' ? sortState.direction : null}
              onCycleSort={() => handleSort('installerName')}
            />
            <HeaderCategoryDropdown
              label="Status"
              value={workStatusFilter}
              defaultValue="ALL"
              allLabel="Semua Status"
              options={[
                { value: 'ALL', label: 'Semua Status' },
                ...workStatusOptions.map(s => ({ value: s, label: s }))
              ]}
              onChange={val => {
                setWorkStatusFilter(val);
                setCurrentPage(1);
              }}
            />
          </div>
        )}
      </div>

      {/* VIEW MODE 1: STITCH LIVE PROGRESS CARDS */}
      {effectiveViewMode === 'cards' ? (
        <div className="space-y-4">
          {paginatedTickets.length === 0 ? (
            <div className="bg-white dark:bg-[#1A0E2E] rounded-2xl border border-[var(--theme-border)] dark:border-purple-900/60 p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[var(--theme-primary-soft)] dark:bg-purple-950/60 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] flex items-center justify-center mx-auto">
                <Inbox className="w-6 h-6" />
              </div>
              <div className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Tidak Ada WO Pada Filter Ini
              </div>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-slate-400 max-w-md mx-auto">
                Tidak ditemukan Work Order pada periode {periodDisplayLabel} WIB yang cocok dengan filter kategori atau kata kunci pencarian Anda.
              </p>
              {(selectedCategory !== 'all' || searchQuery || woSearch) && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="mj-btn-leader-primary px-4 py-2 text-xs cursor-pointer"
                >
                  Tampilkan Semua WO ({distribution.totalDistinctWo})
                </button>
              )}
            </div>
          ) : (
            <div className={isCompactUI ? 'grid grid-cols-1 gap-3.5' : 'grid grid-cols-1 lg:grid-cols-2 gap-4'}>
              {paginatedTickets.map(t => {
                const meta = getCardProgressMeta(t);
                const cls = meta.cls;
                const workStatus = getTicketWorkStatus(t);
                const installerUser = findInstallerUser(t);
                const installerInitials = (t.installerName || 'UA')
                  .split(' ')
                  .filter(Boolean)
                  .slice(0, 2)
                  .map(s => s[0]?.toUpperCase() || '')
                  .join('');

                const realOpm =
                  t.technicalReport?.opticalPowerDbm ||
                  t.technicalReport?.opticalPowerRx ||
                  (t.fatRedamanDbm !== undefined && t.fatRedamanDbm !== null && String(t.fatRedamanDbm).trim() !== ''
                    ? String(t.fatRedamanDbm)
                    : '');
                const parsedOpm = realOpm ? parseFloat(String(realOpm).replace(/[^0-9.-]/g, '')) : NaN;
                const opmStatus = Number.isFinite(parsedOpm)
                  ? parsedOpm < -25
                    ? { text: 'Redaman Tinggi', cls: 'bg-[#FCE9EB] dark:bg-rose-500/20 text-[#9B2C37] dark:text-rose-300 border-[#F3C5CA] dark:border-rose-500/30' }
                    : { text: 'Rx Optimal', cls: 'bg-[#E4F5EC] dark:bg-emerald-500/20 text-[#218A63] dark:text-emerald-300 border-[#B7E4CC] dark:border-emerald-500/30' }
                  : { text: 'Terukur', cls: 'bg-[var(--theme-primary-soft)] dark:bg-purple-500/20 text-[var(--theme-primary-deep)] dark:text-purple-200 border-[var(--theme-border)] dark:border-purple-400/30' };

                const hasObstacleCallout =
                  cls.category === 'pending' ||
                  cls.category === 'cancel' ||
                  cls.category === 'perlu_revisi' ||
                  cls.category === 'status_tidak_terpetakan';
                const issueReason = hasObstacleCallout
                  ? (cls.category === 'status_tidak_terpetakan'
                      ? cls.unmappedReasons.join('; ') || `Status tidak terpetakan: ${t.statusWOInstaller || t.statusWOAgent || '-'}`
                      : (cls.category === 'perlu_revisi' ? t.rejectionReason : '') ||
                        t.remarksWOInstaller ||
                        (t as any).reasonWOInstaller ||
                        t.technicalReport?.technicalDescription ||
                        t.remarks ||
                        `Status laporan: ${t.statusWOInstaller || cls.label}`)
                  : '';

                const photos = collectEvidencePhotos(t);
                const targetPhone = t.installerContact || installerUser?.phone || '';
                const canDirectWa = Boolean(onOpenWhatsApp || (targetPhone && isValidPhoneNumber(targetPhone)));

                return (
                  <div
                    key={t.id}
                    className="bg-white dark:bg-[#1A0E2E] rounded-2xl border border-[var(--theme-border)] dark:border-purple-900/60 p-4 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3.5"
                  >
                    <div className="space-y-3">
                      {/* Card Header: Technician, Category & WO Status */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs border ${
                                hasObstacleCallout
                                  ? 'bg-[#FFF2D9] dark:bg-amber-950/50 text-[#9D661F] dark:text-amber-300 border-[#F2CF95] dark:border-amber-800'
                                  : 'bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-border)] dark:border-[#4B386B]'
                              }`}
                            >
                              {cls.category === 'pending' || cls.category === 'perlu_revisi' || cls.category === 'status_tidak_terpetakan' ? (
                                <AlertTriangle className="w-5 h-5" />
                              ) : (
                                installerInitials
                              )}
                            </div>
                            {t.installerName && (
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-[#1A0E2E] ${
                                  cls.category === 'wo_selesai'
                                    ? 'bg-emerald-500'
                                    : hasObstacleCallout
                                    ? 'bg-amber-500'
                                    : 'bg-[var(--theme-primary)] dark:bg-[#7C3AED]'
                                }`}
                              />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                                {t.installerName || 'Belum Di-assign'}
                              </span>
                              {installerUser?.username && (
                                <span className="px-1.5 py-0.5 rounded bg-[var(--theme-bg-secondary)] dark:bg-purple-950 border border-[var(--theme-border)] dark:border-purple-800 text-[10px] font-mono font-bold text-[var(--theme-primary-deep)] dark:text-purple-200 uppercase">
                                  @{installerUser.username}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-300 truncate mt-0.5">
                              {t.ticketCategory || 'Work Order'} • {t.customerName}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 space-y-1">
                          <div className="font-mono font-bold text-xs text-[var(--theme-text-primary)] dark:text-purple-200">
                            #{t.woNumber}
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeCls}`}>
                              {meta.badgeText}
                            </span>
                            {cls.isButuhApproval && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-[#FFF2D9] dark:bg-amber-950/60 text-[#9D661F] dark:text-amber-300 border border-[#F2CF95] dark:border-amber-800">
                                Butuh Approval
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Address & ODP/FAT Strip */}
                      <button
                        type="button"
                        onClick={() => openCustomerAddressInGoogleMaps(t)}
                        className="w-full text-left p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#251545]/80 border border-[var(--theme-border)] dark:border-purple-900/50 hover:border-[var(--theme-primary)]/50 dark:hover:border-[#7C3AED]/50 transition-colors flex items-start justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <MapPin className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#d0bcff] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white line-clamp-1">
                              {t.streetName || t.address || t.clusterName || 'Alamat pelanggan'}
                            </div>
                            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-300 truncate mt-0.5">
                              {[t.fdtCode || t.fatCode, t.fatPort ? `Port ${t.fatPort}` : '', t.clusterName]
                                .filter(Boolean)
                                .join(' • ') || `Area: ${t.area || '-'}`}
                            </div>
                          </div>
                        </div>
                        {t.slotTime && (
                          <span className="shrink-0 px-2 py-0.5 rounded-lg bg-white dark:bg-[#1A0E2E] border border-[var(--theme-border)] dark:border-purple-800 text-[10px] font-mono font-semibold text-[var(--theme-text-secondary)] dark:text-purple-200">
                            {t.slotTime}
                          </span>
                        )}
                      </button>

                      {/* Work Progress Bar & Check-in/out Timestamps */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--theme-text-primary)] dark:text-slate-200 min-w-0">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${meta.barColor}`} />
                            <span className="truncate">{meta.label}</span>
                          </div>
                          <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#d0bcff] shrink-0">
                            {meta.percent}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--theme-bg-secondary)] dark:bg-purple-950 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${meta.barColor}`}
                            style={{ width: `${meta.percent}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[var(--theme-text-secondary)] dark:text-slate-400 pt-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-emerald-600" />
                            Check-in: <strong className="font-mono text-[var(--theme-text-primary)] dark:text-slate-200">{t.checkInAt ? formatJakartaTimeOnly(t.checkInAt) : '-'}</strong>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                            Check-out: <strong className="font-mono text-[var(--theme-text-primary)] dark:text-slate-200">{t.checkOutAt ? formatJakartaTimeOnly(t.checkOutAt) : '-'}</strong>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Timer className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#7C3AED]" />
                            Durasi: <strong className="font-mono text-[var(--theme-text-primary)] dark:text-slate-200">{workStatus.durationFormatted}</strong>
                          </span>
                        </div>
                      </div>

                      {/* Real OPM Telemetry Box (Shown ONLY if real DB reading exists) */}
                      {realOpm && (
                        <div className="rounded-xl bg-gradient-to-br from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:bg-none dark:bg-[#1f1638] text-[var(--theme-text-primary)] dark:text-white p-3 flex items-center justify-between gap-3 border border-[var(--theme-primary-border)] dark:border-[#342b4e]">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-white/80 dark:bg-[#342b4e] border border-[var(--theme-border)] dark:border-transparent flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#d0bcff] shrink-0">
                              <Radio className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[10px] text-[var(--mj-brand-tint-text)] dark:text-[#d0bcff] uppercase tracking-wider font-semibold">
                                Optical Power (OPM)
                              </div>
                              <div className="text-base font-bold font-mono leading-tight">
                                {String(realOpm).toLowerCase().includes('dbm') ? realOpm : `${realOpm} dBm`}
                              </div>
                            </div>
                          </div>
                          <span className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border shrink-0 ${opmStatus.cls}`}>
                            • {opmStatus.text}
                          </span>
                        </div>
                      )}

                      {/* Real Field Obstacle / Unmapped Data Callout */}
                      {issueReason && (
                        <div
                          className={`rounded-xl border p-3 space-y-1 ${
                            cls.category === 'status_tidak_terpetakan'
                              ? 'bg-[#FCE9EB] dark:bg-rose-950/40 border-[#F3C5CA] dark:border-rose-800/70'
                              : 'bg-[#FFF2D9] dark:bg-amber-950/30 border-[#F2CF95] dark:border-amber-800/60'
                          }`}
                        >
                          <div
                            className={`flex items-center justify-between text-[10px] font-bold uppercase tracking-wider ${
                              cls.category === 'status_tidak_terpetakan'
                                ? 'text-[#9B2C37] dark:text-rose-300'
                                : 'text-[#9D661F] dark:text-amber-300'
                            }`}
                          >
                            <span>
                              {cls.category === 'status_tidak_terpetakan'
                                ? 'PERINGATAN KUALITAS DATA'
                                : cls.category === 'perlu_revisi'
                                ? 'PERLU REVISI DISPATCH'
                                : cls.category === 'cancel'
                                ? 'PEMBATALAN WO'
                                : 'HAMBATAN LAPANGAN'}
                            </span>
                            <span>{t.statusWOInstaller || cls.label}</span>
                          </div>
                          <p className="text-xs text-[var(--theme-text-primary)] dark:text-amber-100 leading-relaxed line-clamp-3">
                            {issueReason}
                          </p>
                        </div>
                      )}

                      {/* Real Field Photo Evidence Strip */}
                      {photos.length > 0 && (
                        <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#251545]/70 border border-[var(--theme-border)] dark:border-purple-900/50 p-2.5 flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxData({
                                  woNumber: t.woNumber,
                                  installerName: t.installerName || 'Teknisi',
                                  photos,
                                  activeIndex: 0
                                })
                              }
                              className="w-11 h-11 rounded-lg overflow-hidden border border-[var(--theme-border)] dark:border-[#5B35B1] bg-white shrink-0 relative group cursor-pointer"
                            >
                              <img
                                src={photos[0].url}
                                alt={photos[0].label}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <ZoomIn className="w-4 h-4 text-white" />
                              </div>
                            </button>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-1">
                                <ImageIcon className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                                <span>Bukti Lapangan ({photos.length} Foto)</span>
                              </div>
                              <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-300 truncate">
                                {photos[0].label}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxData({
                                woNumber: t.woNumber,
                                installerName: t.installerName || 'Teknisi',
                                photos,
                                activeIndex: 0
                              })
                            }
                            className="mj-btn-leader-neutral mj-btn-xs shrink-0 px-2.5 py-1 rounded-lg text-[11px] text-[var(--theme-primary-deep)] dark:text-[#d0bcff] cursor-pointer"
                          >
                            Lihat Foto
                          </button>
                        </div>
                      )}
                    </div>

                    {/* RBAC-Safe Action Row (NO Dispatch Approval or Closing Buttons for Leader!) */}
                    <div className="pt-2 border-t border-[var(--theme-border)] dark:border-purple-900/40 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openCustomerAddressInGoogleMaps(t)}
                        className="mj-btn-leader-neutral mj-btn-compact flex-1 min-w-[110px] py-2 px-3 text-xs text-[var(--theme-text-primary)] dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Navigation className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#d0bcff]" />
                        <span>Cek Lokasi</span>
                      </button>

                      {canDirectWa && (
                        targetPhone && isValidPhoneNumber(targetPhone) ? (
                          <a
                            href={
                              buildWhatsAppClickToChatUrl(
                                targetPhone,
                                `Halo ${t.installerName || 'Teknisi'}, mohon update progres lapangan untuk WO #${t.woNumber} (${t.customerName}).`
                              ).url
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mj-btn-leader-neutral mj-btn-compact flex-1 min-w-[120px] py-2 px-3 text-xs text-[var(--theme-primary-deep)] dark:text-[#d0bcff] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Hubungi Teknisi</span>
                          </a>
                        ) : onOpenWhatsApp ? (
                          <button
                            type="button"
                            onClick={() => onOpenWhatsApp(t)}
                            className="mj-btn-leader-neutral mj-btn-compact flex-1 min-w-[120px] py-2 px-3 text-xs text-[var(--theme-primary-deep)] dark:text-[#d0bcff] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Hubungi WA</span>
                          </button>
                        ) : null
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectTicket(t)}
                        className="mj-btn-leader-primary mj-btn-compact flex-1 min-w-[120px] py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Detail WO</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Cards Pagination */}
          {effectiveTotalItems > 0 && (
            <div className="bg-white dark:bg-[#1A0E2E] rounded-2xl border border-[var(--theme-border)] dark:border-purple-900/60 overflow-hidden">
              <PaginationBar
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={effectiveTotalItems}
                pageSize={rowsPerPage === -1 ? 'ALL' : rowsPerPage}
                pageSizeOptions={[10, 25, 50, 100, 'ALL']}
                onPageChange={setCurrentPage}
                onPageSizeChange={size => {
                  setRowsPerPage(size === 'ALL' ? -1 : size);
                  setCurrentPage(1);
                }}
                itemLabel="Work Order"
                className="border-t-0"
              />
            </div>
          )}
        </div>
      ) : (
        /* VIEW MODE 2: PRESERVED 11-COLUMN FULL TABLE WITH EXPORT & EXPAND */
        <div className="bg-white dark:bg-[#1A0E2E] rounded-2xl border border-[var(--theme-border)] dark:border-purple-900/60 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[var(--theme-border)] dark:border-purple-900/40 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
              Tabel Monitoring Lengkap ({effectiveTotalItems} WO)
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5 bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] px-2.5 py-1.5 rounded-xl border border-[var(--theme-border)] dark:border-purple-900/60">
                <span className="text-[var(--theme-text-secondary)] dark:text-slate-400">Tampil:</span>
                <select
                  value={rowsPerPage}
                  onChange={e => {
                    setRowsPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="bg-transparent font-bold text-[var(--theme-text-primary)] dark:text-slate-200 focus:outline-none"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={-1}>Semua ({displayTickets.length})</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                  title="Salin Data ke Clipboard"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                  <span>{copySuccess ? 'Disalin!' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                  title="Export CSV"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--mj-primary-interactive)] dark:text-[#A380FE]" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="mj-btn-leader-success mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                  title="Export Excel (.xlsx)"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                  title="Cetak Tabel"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </div>
            </div>
          </div>

          <div className="px-4 py-2.5 bg-[var(--theme-bg)] dark:bg-[#160D29] border-b border-[var(--theme-border)] dark:border-purple-900/40 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 font-bold text-[var(--theme-text-primary)] dark:text-white">
              <Radio className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]" />
              <span>Monitoring Progress Live Installer</span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#2E1459] dark:text-[#DAB9FF] font-mono text-[10px]">
                {distribution.categoryCounts.checkin_progress} Aktif
              </span>
            </div>
            <div className="flex items-center gap-3 text-[10.5px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                <span className="w-2 h-2 rounded-full bg-[var(--theme-primary)] dark:bg-[#D8B4FE]" />
                SLA Target &le; 90 mnt
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#9B2C37] dark:text-rose-400">
                <span className="w-2 h-2 rounded-full bg-[#D45B66] dark:bg-rose-400" />
                Overdue &gt; 90 mnt
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse mj-zebra-table">
              <thead className="bg-[var(--theme-bg-secondary)] dark:bg-[#251545] text-[var(--theme-text-secondary)] dark:text-purple-200 uppercase font-bold text-[10.5px] tracking-wider border-b border-[var(--theme-border)] dark:border-purple-900/60">
                <tr>
                  <th className="py-3 px-2 w-8 text-center">#</th>
                  <th className="py-3 px-3 min-w-[165px]">
                    <HeaderCategoryDropdown
                      label="Teknisi & ID"
                      value={installerFilter}
                      defaultValue="ALL"
                      allLabel="Semua Teknisi"
                      options={[
                        { value: 'ALL', label: 'Semua Teknisi' },
                        ...scopedInstallerOptions.map(name => ({ value: name, label: name }))
                      ]}
                      onChange={val => {
                        setInstallerFilter(val);
                        setCurrentPage(1);
                      }}
                      sortActive={sortState.column === 'installerName'}
                      sortDir={sortState.column === 'installerName' ? sortState.direction : null}
                      onCycleSort={() => handleSort('installerName')}
                    />
                  </th>
                  <th className="py-3 px-3 min-w-[180px]">
                    <HeaderSearchPopover
                      label="No. WO & Pelanggan"
                      value={woSearch}
                      onChange={val => {
                        setWoSearch(val);
                        setCurrentPage(1);
                      }}
                      placeholder="Cari WO / ID / Pelanggan..."
                      sortActive={sortState.column === 'woNumber'}
                      sortDir={sortState.column === 'woNumber' ? sortState.direction : null}
                      onCycleSort={() => handleSort('woNumber')}
                    />
                  </th>
                  <th className="py-3 px-3 min-w-[130px]">
                    <HeaderCategoryDropdown
                      label="Area & Mitra"
                      value={areaFilter}
                      defaultValue="ALL"
                      allLabel="Semua Area"
                      options={[
                        { value: 'ALL', label: 'Semua Area' },
                        ...scopedAreaOptions.map(a => ({ value: a, label: a }))
                      ]}
                      onChange={val => {
                        setAreaFilter(val);
                        setCurrentPage(1);
                      }}
                      sortActive={sortState.column === 'area'}
                      sortDir={sortState.column === 'area' ? sortState.direction : null}
                      onCycleSort={() => handleSort('area')}
                    />
                  </th>
                  <th className="py-3 px-3 text-center min-w-[130px]">
                    <HeaderCategoryDropdown
                      label="Status Saat Ini"
                      value={workStatusFilter}
                      defaultValue="ALL"
                      allLabel="Semua Status"
                      options={[
                        { value: 'ALL', label: 'Semua Status' },
                        ...workStatusOptions.map(s => ({ value: s, label: s }))
                      ]}
                      onChange={val => {
                        setWorkStatusFilter(val);
                        setCurrentPage(1);
                      }}
                      sortActive={sortState.column === 'workStatus'}
                      sortDir={sortState.column === 'workStatus' ? sortState.direction : null}
                      onCycleSort={() => handleSort('workStatus')}
                    />
                  </th>
                  <th className="py-3 px-3 min-w-[125px]">
                    <HeaderSortButton
                      label="Check-in & Out"
                      sortActive={sortState.column === 'checkInAt'}
                      sortDir={sortState.column === 'checkInAt' ? sortState.direction : null}
                      onCycleSort={() => handleSort('checkInAt')}
                    />
                  </th>
                  <th className="py-3 px-3 min-w-[105px]">
                    <HeaderSortButton
                      label="Durasi Kerja"
                      sortActive={sortState.column === 'workDuration'}
                      sortDir={sortState.column === 'workDuration' ? sortState.direction : null}
                      onCycleSort={() => handleSort('workDuration')}
                    />
                  </th>
                  <th className="py-3 px-3 text-center font-bold min-w-[85px]">Bukti Foto</th>
                  <th className="py-3 px-3 text-right font-bold min-w-[85px]">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-border)] dark:divide-purple-900/30">
                {paginatedTickets.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-[var(--theme-text-muted)] dark:text-slate-400 text-xs">
                      Tidak ada Work Order yang sesuai dengan filter atau pencarian aktif.
                    </td>
                  </tr>
                ) : (
                  paginatedTickets.map(t => {
                    const isExpanded = !!expandedRowIds[t.id];
                    const cls = classifyLeaderProgressLifecycle(t);
                    const workStatus = getTicketWorkStatus(t);
                    const contractorName = t.contractorName || t.contactorName || leaderContractor || '-';
                    const installerInitials = (t.installerName || 'UA')
                      .split(' ')
                      .filter(Boolean)
                      .slice(0, 2)
                      .map(s => s[0]?.toUpperCase() || '')
                      .join('');
                    const photos = collectEvidencePhotos(t);
                    const isSlaOverdue =
                      typeof workStatus.durationMinutes === 'number' &&
                      workStatus.durationMinutes > 90 &&
                      workStatus.status !== 'Selesai';

                    return (
                      <React.Fragment key={t.id}>
                        <tr
                          className={`hover:bg-[var(--theme-bg-secondary)]/70 dark:hover:bg-purple-950/30 transition-colors ${
                            isExpanded ? 'bg-[var(--theme-primary-soft)]/60 dark:bg-[#251545]/50 font-medium' : ''
                          }`}
                        >
                          <td className="py-3 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => toggleRowExpand(t.id)}
                              className="p-1 rounded-lg text-[var(--theme-text-muted)] hover:text-[var(--theme-primary-deep)] hover:bg-[var(--theme-primary-soft)] dark:text-slate-400 dark:hover:text-[#DAB9FF] dark:hover:bg-purple-900/50 transition-colors cursor-pointer"
                              title={isExpanded ? 'Tutup Rincian' : 'Buka Rincian'}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-[var(--theme-text-muted)] dark:text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0 ${
                                  t.installerName
                                    ? 'bg-[var(--theme-primary)] text-white dark:bg-[#58149C]'
                                    : 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#35105E] dark:text-[#DAB9FF]'
                                }`}
                              >
                                {installerInitials}
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-[var(--theme-text-primary)] dark:text-slate-100 truncate max-w-[130px]">
                                  {t.installerName || 'Belum Di-assign'}
                                </div>
                                <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] font-mono truncate">
                                  {t.installerContact || t.installerId || '-'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-purple-300">
                                {t.woNumber}
                              </span>
                              {t.idCustomer && (
                                <span className="font-mono text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                                  · {t.idCustomer}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-medium text-[var(--theme-text-primary)] dark:text-slate-200 truncate max-w-[190px]">
                              {t.customerName}
                            </div>
                            {(t.streetName || t.clusterName) && (
                              <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] truncate max-w-[190px]">
                                {t.streetName || t.clusterName}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] dark:bg-purple-950 dark:text-purple-300 border border-[var(--mj-brand-tint-border)] dark:border-purple-800">
                              {t.area || '-'}
                            </span>
                            <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-slate-300 truncate max-w-[135px] mt-0.5" title={contractorName}>
                              {contractorName}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex flex-col items-center gap-1">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${LIFECYCLE_BADGE_CLASS_MAP[cls.category]}`}
                                title={cls.unmappedReasons.length > 0 ? cls.unmappedReasons.join('; ') : undefined}
                              >
                                {cls.label}
                              </span>
                              {cls.isButuhApproval && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-[#FFF2D9] dark:bg-amber-950/60 text-[#9D661F] dark:text-amber-300 border border-[#F2CF95] dark:border-amber-800">
                                  Butuh Approval
                                </span>
                              )}
                              <StatusBadge
                                status={
                                  workStatus.status === 'Selesai'
                                    ? 'CHECK-OUT'
                                    : workStatus.status === 'Sedang Dikerjakan'
                                    ? 'PROGRESS'
                                    : 'BELUM CHECK-IN'
                                }
                                variant="checkin"
                              />
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono text-[10.5px] space-y-0.5">
                            <div className="text-[var(--theme-text-primary)] dark:text-slate-200 font-semibold">
                              <span className="text-[var(--theme-text-muted)] dark:text-[#A79BC0]">IN: </span>
                              {t.checkInAt ? formatJakartaTimeOnly(t.checkInAt) : '--:--'}
                            </div>
                            <div className="text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                              <span className="text-[var(--theme-text-muted)] dark:text-[#A79BC0]">OUT: </span>
                              {t.checkOutAt ? formatJakartaTimeOnly(t.checkOutAt) : '--:--'}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-mono text-[11px] font-bold border ${
                                isSlaOverdue
                                  ? 'bg-[#FCE9EB] text-[#9B2C37] border-[#F3C5CA] dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                                  : workStatus.status === 'Belum Check-in'
                                  ? 'bg-[var(--theme-bg-secondary)] text-[var(--theme-text-muted)] border-[var(--theme-border)] dark:bg-[#160D29] dark:text-[#A79BC0] dark:border-[#3B1D78]'
                                  : 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border-[var(--theme-border)] dark:bg-[#2E1459] dark:text-[#DAB9FF] dark:border-[#5B35B1]'
                              }`}
                            >
                              {isSlaOverdue ? (
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                              ) : (
                                <Timer className="w-3 h-3 shrink-0" />
                              )}
                              <span>{workStatus.status === 'Belum Check-in' ? 'Menunggu' : workStatus.durationFormatted}</span>
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center">
                            {photos.length > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxData({
                                    woNumber: t.woNumber,
                                    installerName: t.installerName || 'Teknisi',
                                    photos,
                                    activeIndex: 0
                                  })
                                }
                                className="relative inline-flex w-11 h-8 rounded-lg overflow-hidden border border-[var(--theme-border)] dark:border-[#5B35B1] shadow-2xs hover:scale-105 transition-transform cursor-pointer group"
                                title={`Lihat ${photos.length} Bukti Foto`}
                              >
                                <img src={photos[0].url} alt={photos[0].label} className="w-full h-full object-cover" />
                                <span className="absolute bottom-0 right-0 px-1 bg-[var(--theme-text-primary)]/85 dark:bg-[#160D29]/80 text-white text-[9px] font-mono font-bold">
                                  {photos.length}
                                </span>
                              </button>
                            ) : (
                              <span
                                className="inline-flex w-11 h-8 rounded-lg border border-dashed border-[var(--theme-border)] dark:border-[#3B1D78] bg-[var(--theme-bg)] dark:bg-[#160D29] items-center justify-center text-[var(--theme-text-muted)] dark:text-[#A493C2]"
                                title="Belum ada bukti foto"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            {(() => {
                              const progressActions: DropdownActionItem[] = [
                                {
                                  id: 'detail_wo',
                                  label: 'Detail Pekerjaan',
                                  icon: <Eye className="w-3.5 h-3.5" />,
                                  tone: 'primary',
                                  onClick: () => onSelectTicket(t)
                                },
                                {
                                  id: 'toggle_expand',
                                  label: isExpanded ? 'Tutup Rincian' : 'Buka Rincian',
                                  icon: isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />,
                                  onClick: () => toggleRowExpand(t.id)
                                }
                              ];
                              if (onOpenWhatsApp) {
                                progressActions.push({
                                  id: 'whatsapp',
                                  label: 'WhatsApp Pelanggan',
                                  icon: <MessageSquare className="w-3.5 h-3.5" />,
                                  tone: 'success',
                                  onClick: () => onOpenWhatsApp(t)
                                });
                              }
                              progressActions.push({
                                id: 'maps',
                                label: 'Buka Google Maps',
                                icon: <MapPin className="w-3.5 h-3.5" />,
                                onClick: () => openCustomerAddressInGoogleMaps(t)
                              });
                              progressActions.push({
                                id: 'copy_wo',
                                label: 'Salin No. WO',
                                icon: <Copy className="w-3.5 h-3.5" />,
                                dividerBefore: true,
                                onClick: () => navigator.clipboard?.writeText(t.woNumber)
                              });
                              return (
                                <div className="inline-flex items-center justify-end">
                                  <ActionDropdownMenu
                                    actions={progressActions}
                                    triggerLabel={`Aksi WO ${t.woNumber}`}
                                    align="right"
                                    size="sm"
                                  />
                                </div>
                              );
                            })()}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-[var(--theme-bg)] dark:bg-[#1E1238] border-b border-[var(--theme-border)] dark:border-purple-900/60">
                            <td colSpan={9} className="p-4 sm:p-5">
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                                <div className="p-3 bg-white dark:bg-[#150A26] rounded-xl border border-[var(--theme-border)] dark:border-purple-900/50 space-y-1">
                                  <div className="text-[10px] uppercase font-bold text-[var(--theme-text-muted)] dark:text-slate-400">Installer</div>
                                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-slate-100 flex items-center gap-1.5">
                                    <UserCheck className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                                    <span>{t.installerName || 'Belum Di-assign'}</span>
                                  </div>
                                  {t.installerContact && (
                                    <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-400 font-mono">
                                      Telp: {t.installerContact}
                                    </div>
                                  )}
                                </div>

                                <div className="p-3 bg-white dark:bg-[#150A26] rounded-xl border border-[var(--theme-border)] dark:border-purple-900/50 space-y-1">
                                  <div className="text-[10px] uppercase font-bold text-[var(--theme-text-muted)] dark:text-slate-400">Slot Time</div>
                                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-slate-100 flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                                    <span>{t.slotTime || (t as any).timeSlot || '-'}</span>
                                  </div>
                                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-400">Area: {t.area || '-'}</div>
                                </div>

                                <div className="p-3 bg-white dark:bg-[#150A26] rounded-xl border border-[var(--theme-border)] dark:border-purple-900/50 space-y-1">
                                  <div className="text-[10px] uppercase font-bold text-[var(--theme-text-muted)] dark:text-slate-400">WO Agent & Reason</div>
                                  <div className="font-semibold text-[var(--theme-text-primary)] dark:text-slate-200">
                                    Status: <strong className="text-[var(--theme-primary-deep)] dark:text-purple-300">{t.statusWOAgent || '-'}</strong>
                                  </div>
                                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-400 truncate">
                                    Reason: {(t as any).reasonWOAgent || '-'}
                                  </div>
                                </div>

                                <div className="p-3 bg-white dark:bg-[#150A26] rounded-xl border border-[var(--theme-border)] dark:border-purple-900/50 space-y-1">
                                  <div className="text-[10px] uppercase font-bold text-[var(--theme-text-muted)] dark:text-slate-400">WO Installer & Remarks</div>
                                  <div className="font-semibold text-[var(--theme-text-primary)] dark:text-slate-200">
                                    Status: <strong className="text-[#218A63] dark:text-emerald-400">{t.statusWOInstaller || '-'}</strong>
                                  </div>
                                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-400">
                                    Reason: {(t as any).reasonWOInstaller || '-'}
                                  </div>
                                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-400 italic">
                                    Remarks: {t.remarksWOInstaller || '-'}
                                  </div>
                                </div>
                              </div>

                              <div className="mt-3 pt-3 border-t border-[var(--theme-border)] dark:border-purple-900/40 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-slate-300 flex items-start gap-1.5 flex-1">
                                  <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                                  <span className="line-clamp-2">{t.address || 'Alamat tidak tersedia'}</span>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openCustomerAddressInGoogleMaps(t)}
                                    className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                                  >
                                    <ExternalLink className="w-3 h-3 text-rose-500" />
                                    <span>Google Maps</span>
                                  </button>

                                  {onOpenWhatsApp && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenWhatsApp(t)}
                                      className="mj-btn-leader-success mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                                    >
                                      <MessageSquare className="w-3 h-3" />
                                      <span>Kirim WA</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => onSelectTicket(t)}
                                    className="mj-btn-leader-primary mj-btn-xs px-3 py-1 rounded-lg cursor-pointer"
                                  >
                                    Detail Lengkap
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={effectiveTotalItems}
            pageSize={rowsPerPage === -1 ? 'ALL' : rowsPerPage}
            pageSizeOptions={[10, 25, 50, 100, 'ALL']}
            onPageChange={setCurrentPage}
            onPageSizeChange={size => {
              setRowsPerPage(size === 'ALL' ? -1 : size);
              setCurrentPage(1);
            }}
            itemLabel="Work Order"
          />
        </div>
      )}
      </section>

      {/* Stitch Bottom Coordination Strip: Broadcast Panduan Lapangan */}
      <div className="bg-[var(--theme-primary-soft)] dark:bg-[#251545] rounded-2xl border border-[var(--theme-border)] dark:border-purple-800/60 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary)] dark:bg-[#58149c] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Send className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-sm font-bold text-[var(--theme-text-primary)] dark:text-white leading-snug break-normal">
              Broadcast Panduan Lapangan
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-purple-200/80 leading-snug break-normal mt-0.5">
              Kirim instruksi SOP / peringatan cuaca ke {scopedInstallers.length} teknisi aktif
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsBroadcastModalOpen(true)}
          className="mj-btn-leader-neutral mj-btn-compact shrink-0 px-4 py-2 min-h-[38px] text-[var(--theme-primary-deep)] dark:text-[#d0bcff] text-xs cursor-pointer"
        >
          Kirim
        </button>
      </div>

      {/* Evidence Lightbox Modal */}
      <ResponsiveModal
        isOpen={Boolean(lightboxData)}
        onClose={() => setLightboxData(null)}
        size="lg"
        mobileVariant="sheet"
        zIndexClass="z-60"
        icon={<ImageIcon className="w-4 h-4" />}
        title={lightboxData ? `Bukti Lapangan • #${lightboxData.woNumber}` : 'Bukti Lapangan'}
        subtitle={
          lightboxData
            ? `${lightboxData.installerName} — ${lightboxData.photos[lightboxData.activeIndex]?.label || ''}`
            : undefined
        }
      >
        {lightboxData && (
          <div className="space-y-3">
            <div className="bg-[var(--theme-bg)] dark:bg-[#1f1638] border border-[var(--theme-border)] dark:border-transparent rounded-xl flex items-center justify-center max-h-[60vh] overflow-hidden p-2">
              <img
                src={lightboxData.photos[lightboxData.activeIndex]?.url}
                alt={lightboxData.photos[lightboxData.activeIndex]?.label}
                className="max-h-[55vh] w-auto object-contain rounded-lg"
              />
            </div>
            {lightboxData.photos.length > 1 && (
              <div className="p-2.5 rounded-xl flex items-center gap-2 overflow-x-auto bg-[var(--theme-bg-secondary)] dark:bg-[#251545]">
                {lightboxData.photos.map((photo, idx) => (
                  <button
                    key={photo.url}
                    type="button"
                    onClick={() =>
                      setLightboxData(prev => (prev ? { ...prev, activeIndex: idx } : null))
                    }
                    className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer ${
                      idx === lightboxData.activeIndex ? 'border-[var(--theme-primary)] dark:border-[#58149c]' : 'border-transparent opacity-65'
                    }`}
                  >
                    <img src={photo.url} alt={photo.label} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </ResponsiveModal>

      {/* Broadcast Panduan Lapangan Modal */}
      <ResponsiveModal
        isOpen={isBroadcastModalOpen}
        onClose={() => setIsBroadcastModalOpen(false)}
        size="md"
        mobileVariant="sheet"
        zIndexClass="z-60"
        icon={<Send className="w-4 h-4" />}
        title="Broadcast Panduan Lapangan"
        subtitle={`Koordinasi cepat untuk teknisi ${leaderContractor}`}
        footer={
          <button
            type="button"
            onClick={() => setIsBroadcastModalOpen(false)}
            className="mj-btn-leader-neutral px-4 py-2 text-xs cursor-pointer"
          >
            Tutup
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[var(--theme-text-primary)] dark:text-slate-200 mb-1.5">
              Pesan Instruksi Lapangan
            </label>
            <textarea
              rows={3}
              value={broadcastMessage}
              onChange={e => setBroadcastMessage(e.target.value)}
              className="tactile-debossed-input w-full rounded-xl border border-[var(--theme-border)] dark:border-purple-800 bg-[var(--theme-bg)] dark:bg-[#251545] p-3 text-xs text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#7C3AED]"
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-slate-200">
              Kirim ke Teknisi ({scopedInstallers.length})
            </span>
            <button
              type="button"
              onClick={handleCopyBroadcast}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--theme-primary-soft)] hover:bg-[var(--theme-border)] dark:bg-[#251545] dark:hover:bg-[#35105E] text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>{broadcastCopied ? 'Tersalin!' : 'Salin Teks'}</span>
            </button>
          </div>

          <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
            {scopedInstallers.length === 0 ? (
              <div className="text-xs text-[var(--theme-text-muted)] dark:text-slate-500 py-4 text-center">
                Belum ada teknisi aktif terdaftar pada scope mitra ini.
              </div>
            ) : (
              scopedInstallers.map(inst => {
                const validPhone = inst.phone && isValidPhoneNumber(inst.phone);
                return (
                  <div
                    key={inst.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#251545] border border-[var(--theme-border)] dark:border-purple-900/50"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                        {inst.name}
                      </div>
                      <div className="text-[10.5px] font-mono text-[var(--theme-text-secondary)] dark:text-slate-300">
                        {inst.phone || 'Nomor WA belum diisi'}
                      </div>
                    </div>
                    {validPhone ? (
                      <a
                        href={buildWhatsAppClickToChatUrl(inst.phone!, broadcastMessage).url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mj-btn-leader-success mj-btn-compact shrink-0 px-3 py-1.5 rounded-lg text-[11px] inline-flex items-center gap-1"
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>Kirim WA</span>
                      </a>
                    ) : (
                      <span className="text-[10px] text-[var(--theme-text-muted)] dark:text-slate-400">No WA N/A</span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </ResponsiveModal>

      <FloatingScrollToTableButton
        enabled={hasSamePageKpiSelection && !showLoadingPlaceholder && !(isCustomPeriod && isRangeLoading)}
        targetRef={woListSectionRef}
        isLoading={showLoadingPlaceholder || (isCustomPeriod && isRangeLoading)}
        ariaLabel="Scroll ke daftar Work Order sesuai filter KPI"
        title="Lihat daftar Work Order"
        testId="leader-progress-scroll-to-table-btn"
      />
    </div>
  );
};
