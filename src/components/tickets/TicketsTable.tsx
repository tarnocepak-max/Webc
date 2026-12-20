import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  Wrench,
  X
} from 'lucide-react';
import { Ticket } from '../../types/index.ts';
import { useApp } from '../../context/AppContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { supabaseDb } from '../../services/supabaseDb';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { formatIndonesianWODate } from '../../services/woDateFilterEngine';
import { formatJakartaTimestamp } from '../../services/workSessionService';
import {
  KPI_FILTER_LABELS,
  getTicketCanonicalApprovalStatus,
  getTicketCanonicalReportStatus,
  matchesKpiFilter
} from '../../services/woLifecycleService';
import {
  TicketMyRepublicEvaluation,
  TicketMyRepublicSortKey,
  TicketMyRepublicSummary,
  computeApprovalTodaySyncSignature,
  evaluateTicketMyRepublicStatus,
  getTicketCustomerAddressText,
  getTicketRemarksDispatchText,
  getTicketRemarksInstallerText,
  getTicketReportInstallerLabel,
  getWibDayBoundsIso
} from '../../services/ticketMyRepublicHelpers';
import {
  StatusAgentBadge,
  StatusApprovalBadge,
  StatusBadge,
  StatusInstallerBadge,
  getNeonBadgeToneClasses
} from '../common/Badge';
import { PaginationBar } from '../common/PaginationBar';
import { LoadingSkeleton } from '../common/LoadingSkeleton';
import { AnimatedCount } from '../common/AnimatedCount';
import { DispatchApprovalReviewModal } from './DispatchApprovalReviewModal';
import { ReopenTicketModal } from './ReopenTicketModal';
import { WoAssignedTabView } from './WoAssignedTabView';

interface TicketsTableProps {
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onNavigate?: (tab: string) => void;
}

type TicketMyRepublicSubTab = 'approval_today' | 'wo_assigned';

type SortKey = TicketMyRepublicSortKey;
type SortDirection = 'asc' | 'desc';

interface EvaluatedRow {
  ticket: Ticket;
  evalState: TicketMyRepublicEvaluation;
  appointmentDate: string;
  address: string;
  contractor: string;
  area: string;
  installer: string;
  reportInstaller: string;
  remarksInstaller: string;
  remarksDispatch: string;
  picDispatch: string;
  approvalTimestamp: string;
  approvalTimestampMs: number;
}

const EMPTY_SUMMARY: TicketMyRepublicSummary = {
  totalInCenter: 0,
  totalApproved: 0,
  totalEligibleForReopen: 0,
  totalAlreadyReopened: 0,
  approvedTodayWIB: 0,
  reopenedTodayWIB: 0,
  approvedDone: 0,
  approvedPending: 0,
  approvedReschedule: 0,
  approvedCancel: 0
};

function cleanText(value: unknown): string {
  if (value === undefined || value === null) return '';
  const str = String(value).trim();
  if (!str || str === '-' || str === 'null' || str === 'undefined') return '';
  return str;
}

function formatWibClockTime(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(date);
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }
}

export const TicketsTable: React.FC<TicketsTableProps> = ({ onSelectTicket }) => {
  const {
    tickets: contextTickets,
    currentUser,
    todayWIB,
    reopenTicket,
    activeKpiDrilldown,
    setActiveKpiDrilldown,
    isProgressiveHydrating,
    ticketMyRepublicCount,
    revalidateWoView,
    refreshKpiSummary,
    woMutationVersion = 0,
    toast
  } = useApp();
  const { isCompactUI } = useResponsiveViewport();

  const [activeSubTab, setActiveSubTab] = useState<TicketMyRepublicSubTab>('approval_today');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('approvalDate');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(25);

  const [serverTickets, setServerTickets] = useState<Ticket[]>([]);
  const [serverSummary, setServerSummary] = useState<TicketMyRepublicSummary>(EMPTY_SUMMARY);
  const [serverTotal, setServerTotal] = useState(0);
  const [totalAuthorizedToday, setTotalAuthorizedToday] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [operationalDateWIB, setOperationalDateWIB] = useState(todayWIB);
  const [wibLabel, setWibLabel] = useState(() => getWibDayBoundsIso(todayWIB).label);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [woAssignedTodayCount, setWoAssignedTodayCount] = useState<number | null>(null);
  const [isWoAssignedTodayLoading, setIsWoAssignedTodayLoading] = useState(true);

  // Live backend KPI drilldown state (bypasses client-cached scopedTickets filtering)
  const [drilldownTickets, setDrilldownTickets] = useState<Ticket[]>([]);
  const [drilldownTotal, setDrilldownTotal] = useState(0);
  const [drilldownTotalUnfiltered, setDrilldownTotalUnfiltered] = useState(0);
  const [drilldownTotalPages, setDrilldownTotalPages] = useState(1);
  const [isDrilldownLoading, setIsDrilldownLoading] = useState(false);
  const [isDrilldownRefreshing, setIsDrilldownRefreshing] = useState(false);
  const [drilldownError, setDrilldownError] = useState<string | null>(null);
  const [drilldownReloadNonce, setDrilldownReloadNonce] = useState(0);

  const [reviewTicketId, setReviewTicketId] = useState<string | null>(null);
  const [reopenTargetTicketId, setReopenTargetTicketId] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRequestRef = useRef<{
    key: string;
    promise: Promise<void>;
    controller: AbortController;
  } | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const consecutiveFailureCountRef = useRef(0);
  const drilldownAbortRef = useRef<AbortController | null>(null);
  const drilldownSeqRef = useRef(0);
  const lastDrilldownFilterSigRef = useRef<string | null>(null);
  const drilldownTicketsCountRef = useRef(0);
  drilldownTicketsCountRef.current = drilldownTickets.length;

  // Debounce search query smoothly without firing excessive API calls
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Reset to page 1 and focus approval_today container when search, sort, pageSize, or drilldown changes
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, sortKey, sortDir, pageSize, activeKpiDrilldown]);

  useEffect(() => {
    if (activeKpiDrilldown) {
      setActiveSubTab('approval_today');
    }
  }, [activeKpiDrilldown]);

  // Revalidate debounced when realtime context tickets update (approval/reopen/SSE)
  const approvalFingerprint = useMemo(
    () => computeApprovalTodaySyncSignature(contextTickets),
    [contextTickets]
  );

  const firstFingerprintRef = useRef<string | null>(null);
  useEffect(() => {
    if (firstFingerprintRef.current === null) {
      firstFingerprintRef.current = approvalFingerprint;
      return;
    }
    if (firstFingerprintRef.current === approvalFingerprint) return;
    firstFingerprintRef.current = approvalFingerprint;

    const timer = window.setTimeout(() => {
      setReloadNonce(n => n + 1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [approvalFingerprint]);

  const fetchDailyMonitoring = useCallback(
    async (mode: 'initial' | 'manual' | 'sync' = 'sync') => {
      const requestKey = JSON.stringify({
        search: debouncedSearch,
        sortKey,
        sortDir,
        currentPage,
        pageSize,
        todayWIB
      });

      const activeInFlight = inFlightRequestRef.current;
      if (activeInFlight) {
        if (activeInFlight.key === requestKey) {
          if (mode === 'manual') {
            setIsRefreshing(true);
            try {
              await activeInFlight.promise;
            } finally {
              setIsRefreshing(false);
            }
          }
          return activeInFlight.promise;
        }
        activeInFlight.controller.abort();
        inFlightRequestRef.current = null;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (!hasLoadedOnceRef.current || mode === 'initial') {
        if (!hasLoadedOnceRef.current) {
          setIsLoading(true);
          setLoadError(null);
        } else if (mode === 'manual') {
          setIsRefreshing(true);
        } else {
          setIsBackgroundSyncing(true);
        }
      } else if (mode === 'manual') {
        setIsRefreshing(true);
      } else {
        setIsBackgroundSyncing(true);
      }

      const runPromise = (async () => {
        try {
          const res = await supabaseDb.fetchTicketMyRepublicDaily(
            {
              search: debouncedSearch,
              sortBy: sortKey,
              sortDir,
              page: currentPage,
              limit: pageSize
            },
            controller.signal
          );

          if (controller.signal.aborted) return;

          if (!res.success || !res.data) {
            if (res.error?.code === 'ABORTED') return;
            consecutiveFailureCountRef.current += 1;
            const errMessage = res.error?.message || 'Gagal memuat data Ticket MyRepublic.';
            if (!hasLoadedOnceRef.current) {
              setLoadError(errMessage);
            } else if (consecutiveFailureCountRef.current >= 2) {
              toast.error('Gagal sinkronisasi, coba lagi');
            }
            return;
          }

          hasLoadedOnceRef.current = true;
          consecutiveFailureCountRef.current = 0;
          setLoadError(null);
          setServerTickets(res.data.tickets || []);
          setServerSummary(res.data.summary || EMPTY_SUMMARY);
          setServerTotal(Number(res.data.total || 0));
          setTotalAuthorizedToday(Number(res.data.totalAuthorizedToday || 0));
          setTotalPages(Math.max(1, Number(res.data.totalPages || 1)));
          if (res.data.operationalDateWIB) {
            setOperationalDateWIB(res.data.operationalDateWIB);
          }
          if (res.data.wibRange?.label) {
            setWibLabel(res.data.wibRange.label);
          }
          setLastUpdatedLabel(formatWibClockTime(new Date()));
        } catch {
          if (controller.signal.aborted) return;
          consecutiveFailureCountRef.current += 1;
          if (!hasLoadedOnceRef.current) {
            setLoadError('Gagal memuat data Ticket MyRepublic.');
          } else if (consecutiveFailureCountRef.current >= 2) {
            toast.error('Gagal sinkronisasi, coba lagi');
          }
        } finally {
          if (inFlightRequestRef.current?.controller === controller) {
            inFlightRequestRef.current = null;
          }
          if (!controller.signal.aborted) {
            setIsLoading(false);
            setIsRefreshing(false);
            setIsBackgroundSyncing(false);
          }
        }
      })();

      inFlightRequestRef.current = {
        key: requestKey,
        promise: runPromise,
        controller
      };

      return runPromise;
    },
    [debouncedSearch, sortKey, sortDir, currentPage, pageSize, todayWIB, toast]
  );

  useEffect(() => {
    void fetchDailyMonitoring(hasLoadedOnceRef.current ? 'sync' : 'initial');
  }, [fetchDailyMonitoring, todayWIB, reloadNonce]);

  const handleTotalAssignedTodayChange = useCallback((count: number) => {
    setWoAssignedTodayCount(count);
    setIsWoAssignedTodayLoading(false);
  }, []);

  // Keep WO Assigned daily WIB badge authoritative even before switching away from WO Today tab
  useEffect(() => {
    if (activeSubTab === 'wo_assigned') return;
    const controller = new AbortController();
    let cancelled = false;
    void (async () => {
      try {
        const res = await supabaseDb.fetchTicketMyRepublicAssigned(
          { page: 1, limit: 1 },
          controller.signal
        );
        if (cancelled || controller.signal.aborted) return;
        if (res.success && res.data && typeof res.data.totalAssignedToday === 'number') {
          setWoAssignedTodayCount(res.data.totalAssignedToday);
        }
      } catch {
        // Silent background badge sync; keep last known value on transient failures
      } finally {
        if (!cancelled && !controller.signal.aborted) {
          setIsWoAssignedTodayLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeSubTab, reloadNonce, todayWIB, ticketMyRepublicCount]);

  const mapSortKeyToDrilldown = useCallback((key: SortKey): import('../../types/index.ts').WOKpiDrilldownSortBy => {
    switch (key) {
      case 'woNumber':
      case 'customerName':
      case 'contractor':
      case 'area':
      case 'picDispatch':
      case 'appointmentDate':
        return key;
      case 'approvalDate':
      default:
        return 'updatedAt';
    }
  }, []);

  const fetchLiveKpiDrilldown = useCallback(
    async (mode: 'initial' | 'manual' | 'sync' = 'sync') => {
      if (!activeKpiDrilldown || activeSubTab !== 'approval_today') return;

      const filterSig = [
        activeKpiDrilldown.filterKey,
        activeKpiDrilldown.dateWIB || todayWIB,
        activeKpiDrilldown.contractor || 'ALL',
        activeKpiDrilldown.area || 'ALL',
        activeKpiDrilldown.installerName || ''
      ].join('|');

      const isFilterChanged = lastDrilldownFilterSigRef.current !== filterSig;
      lastDrilldownFilterSigRef.current = filterSig;

      drilldownAbortRef.current?.abort();
      const controller = new AbortController();
      drilldownAbortRef.current = controller;
      const seq = ++drilldownSeqRef.current;

      if (isFilterChanged) {
        setDrilldownTickets([]);
        setDrilldownTotal(0);
        setDrilldownTotalUnfiltered(0);
        setDrilldownTotalPages(1);
        setDrilldownError(null);
        setIsDrilldownLoading(true);
        setIsDrilldownRefreshing(false);
      } else if (drilldownTicketsCountRef.current === 0 || mode === 'initial') {
        setIsDrilldownLoading(drilldownTicketsCountRef.current === 0);
        setIsDrilldownRefreshing(drilldownTicketsCountRef.current > 0);
        setDrilldownError(null);
      } else {
        setIsDrilldownRefreshing(true);
        setDrilldownError(null);
      }

      if (mode === 'manual') {
        setIsRefreshing(true);
      }

      try {
        const res = await supabaseDb.fetchDashboardKpiDrilldown(
          {
            filterKey: activeKpiDrilldown.filterKey,
            date: activeKpiDrilldown.dateWIB || todayWIB,
            contractor: activeKpiDrilldown.contractor || 'ALL',
            area: activeKpiDrilldown.area || 'ALL',
            installerName: activeKpiDrilldown.installerName,
            search: debouncedSearch,
            sortBy: mapSortKeyToDrilldown(sortKey),
            sortDir,
            page: currentPage,
            limit: pageSize
          },
          { signal: controller.signal }
        );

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
        setDrilldownTotalUnfiltered(Number(res.data.totalUnfiltered ?? res.data.total ?? 0));
        setDrilldownTotalPages(Math.max(1, Number(res.data.totalPages || 1)));
        setLastUpdatedLabel(formatWibClockTime(new Date()));
      } catch (err: any) {
        if (controller.signal.aborted || seq !== drilldownSeqRef.current) return;
        setDrilldownError(
          err?.message || 'Terjadi kesalahan saat memuat daftar Work Order KPI dari Supabase.'
        );
      } finally {
        if (seq === drilldownSeqRef.current && !controller.signal.aborted) {
          setIsDrilldownLoading(false);
          setIsDrilldownRefreshing(false);
          if (mode === 'manual') {
            setIsRefreshing(false);
          }
        }
      }
    },
    [
      activeKpiDrilldown,
      activeSubTab,
      todayWIB,
      debouncedSearch,
      sortKey,
      sortDir,
      currentPage,
      pageSize,
      mapSortKeyToDrilldown
    ]
  );

  useEffect(() => {
    if (!activeKpiDrilldown || activeSubTab !== 'approval_today') {
      drilldownAbortRef.current?.abort();
      lastDrilldownFilterSigRef.current = null;
      return;
    }
    void fetchLiveKpiDrilldown('sync');
  }, [activeKpiDrilldown, activeSubTab, fetchLiveKpiDrilldown, woMutationVersion, drilldownReloadNonce]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      inFlightRequestRef.current?.controller.abort();
      inFlightRequestRef.current = null;
      drilldownAbortRef.current?.abort();
    };
  }, []);

  const evaluatedRows = useMemo<EvaluatedRow[]>(() => {
    const seenIds = new Set<string>();
    const rows: EvaluatedRow[] = [];
    const evalOpts = {
      todayWIB: operationalDateWIB || todayWIB,
      enforceTodayWIB: true,
      actorUserId: currentUser.id,
      actorAuthUserId: currentUser.authUserId,
      actorUserIds: [currentUser.userId],
      enforceActorScope: currentUser.role === 'dispatch'
    };

    for (const ticket of serverTickets) {
      if (!ticket || !ticket.id || seenIds.has(ticket.id)) continue;
      const evalState = evaluateTicketMyRepublicStatus(ticket, currentUser.role, evalOpts);
      if (!evalState.includeInTicketMyRepublic) continue;

      if (activeKpiDrilldown && !matchesKpiFilter(ticket, activeKpiDrilldown.filterKey)) {
        continue;
      }

      seenIds.add(ticket.id);
      const approvalTs = evalState.latestApproval?.timestamp || ticket.approvedAt || ticket.updatedAt || '';
      const approvalMs = approvalTs ? new Date(approvalTs).getTime() : 0;

      rows.push({
        ticket,
        evalState,
        appointmentDate: getTicketAppointmentDate(ticket) || '',
        address: getTicketCustomerAddressText(ticket),
        contractor: cleanText(ticket.contactorName || ticket.contractorName) || '-',
        area: cleanText(ticket.area || ticket.city || ticket.clusterName) || '-',
        installer: cleanText(ticket.installerName) || '-',
        reportInstaller: getTicketReportInstallerLabel(ticket),
        remarksInstaller: getTicketRemarksInstallerText(ticket),
        remarksDispatch: getTicketRemarksDispatchText(ticket, evalState.latestApproval),
        picDispatch: cleanText(evalState.latestApproval?.approvedBy || ticket.approvedBy) || '-',
        approvalTimestamp: approvalTs,
        approvalTimestampMs: Number.isFinite(approvalMs) ? approvalMs : 0
      });
    }

    return rows;
  }, [
    serverTickets,
    operationalDateWIB,
    todayWIB,
    currentUser.role,
    currentUser.id,
    currentUser.authUserId,
    currentUser.userId,
    activeKpiDrilldown
  ]);

  const reviewTicket = useMemo(
    () =>
      reviewTicketId
        ? serverTickets.find(t => t.id === reviewTicketId) ||
          drilldownTickets.find(t => t.id === reviewTicketId) ||
          null
        : null,
    [reviewTicketId, serverTickets, drilldownTickets]
  );

  const reopenTargetTicket = useMemo(
    () =>
      reopenTargetTicketId
        ? serverTickets.find(t => t.id === reopenTargetTicketId) ||
          drilldownTickets.find(t => t.id === reopenTargetTicketId) ||
          null
        : null,
    [reopenTargetTicketId, serverTickets, drilldownTickets]
  );

  const handleSortToggle = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'approvalDate' || key === 'appointmentDate' ? 'desc' : 'asc');
    }
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    if (activeSubTab === 'approval_today' && activeKpiDrilldown) {
      await Promise.all([
        fetchLiveKpiDrilldown('manual'),
        revalidateWoView('ticket_myrepublic', { force: true, silent: true }),
        refreshKpiSummary({ force: true })
      ]);
      return;
    }
    await Promise.all([
      fetchDailyMonitoring('manual'),
      revalidateWoView('ticket_myrepublic', { force: true, silent: true })
    ]);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-55" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
    );
  };

  const renderActualStatusBlock = (row: EvaluatedRow) => {
    const { ticket, evalState } = row;
    if (evalState.isCurrentlyReopened) {
      return (
        <div className="space-y-1">
          <StatusApprovalBadge status="RE-OPENED (ACTIVE)" size="xs" />
          <div className="flex flex-wrap items-center gap-1">
            <StatusAgentBadge status={ticket.statusWOAgent || 'In Progress'} />
          </div>
          {evalState.latestReopen && (
            <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8] leading-snug tabular-nums">
              {formatJakartaTimestamp(evalState.latestReopen.timestamp)}
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-1">
        <StatusApprovalBadge
          status={ticket.dispatchApprovalStatus || ticket.approvalStatus || 'CLOSED'}
          dispatchApprovalStatus={ticket.dispatchApprovalStatus}
          woAgentStatus={ticket.statusWOAgent}
          reportStatus={ticket.reportStatusLabel}
          size="xs"
        />
        <div className="flex flex-wrap items-center gap-1">
          <StatusAgentBadge status={ticket.statusWOAgent || 'Done'} />
        </div>
        {evalState.reopenCount > 0 && (
          <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
            Pernah di-reopen {evalState.reopenCount}x
          </div>
        )}
      </div>
    );
  };

  const renderRowActions = (row: EvaluatedRow, layout: 'table' | 'card') => {
    const { ticket, evalState } = row;
    const containerClass =
      layout === 'card'
        ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-[var(--theme-primary-border)] dark:border-[#35105E]'
        : 'flex flex-col items-start gap-1.5';

    return (
      <div className={containerClass}>
        <div className="flex flex-wrap items-center gap-1.5">
          {evalState.hasDispatchApprovalData && (
            <button
              type="button"
              onClick={() => setReviewTicketId(ticket.id)}
              className="btn-3d-lilac px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap dark:bg-[#2A164E] dark:text-[#EEDBFF] dark:border-[#4B2C8A]"
            >
              <Eye className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
              <span>Review</span>
            </button>
          )}

          {evalState.canActorReopen && (
            <button
              type="button"
              onClick={() => setReopenTargetTicketId(ticket.id)}
              className="btn-3d-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap text-[#9D661F] border-[#F2CF95] bg-[#FFF8EB] hover:bg-[#FEF0D1] dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Re-open</span>
            </button>
          )}
        </div>

        {evalState.isCurrentlyReopened && evalState.latestReopen && (
          <div
            className="text-[10.5px] text-[#8B5A19] dark:text-amber-200/90 leading-snug max-w-[210px]"
            title={evalState.latestReopen.reason}
          >
            <span className="font-semibold">
              Re-opened • {evalState.latestReopen.performedBy}
            </span>
            <p className="truncate opacity-85">{evalState.latestReopen.reason}</p>
          </div>
        )}
      </div>
    );
  };

  const isSuperAdmin = currentUser.role === 'super_admin';
  const scopeBadgeLabel =
    activeSubTab === 'wo_assigned'
      ? isSuperAdmin
        ? 'Scope: Semua WO Assigned (All Area & Contractor)'
        : 'Scope: Monitoring WO Assigned Operasional'
      : isSuperAdmin
      ? 'Scope: Semua Dispatch (All Area & Vendor)'
      : `Scope: Verifikasi Pribadi (${currentUser.name})`;

  const displayedTotalItems = activeKpiDrilldown ? drilldownTotal : serverTotal;
  const effectiveTotalPages = activeKpiDrilldown ? drilldownTotalPages : totalPages;
  const safePage = Math.min(currentPage, effectiveTotalPages);

  return (
    <section
      aria-label="Ticket MyRepublic — Monitoring Approval Harian & WO Assigned"
      className="space-y-5 overflow-x-clip pb-6"
    >
      {/* 1. Header & Integrated Tab Switcher */}
      <div className="rounded-[22px] bg-white/85 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] shadow-[0_14px_36px_-12px_rgba(53,16,94,0.10),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-lg backdrop-blur-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[var(--theme-primary-soft)] text-[var(--theme-primary)] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#7135B5]/50">
                <ShieldCheck className="w-3.5 h-3.5" />
                {activeKpiDrilldown
                  ? 'Drilldown KPI Operasional'
                  : activeSubTab === 'approval_today'
                  ? 'Daily Approval Monitoring'
                  : 'Assigned Work Orders'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border border-[var(--theme-primary-border)] dark:border-[#35105E] font-mono text-[10.5px] font-bold tabular-nums">
                WIB: {activeKpiDrilldown ? activeKpiDrilldown.dateWIB || todayWIB : `${operationalDateWIB} (${wibLabel})`}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight">
                Ticket MyRepublic
              </h1>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-[var(--theme-primary-softer)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:bg-[#2A164E] dark:text-[#EEDBFF] dark:border-[#4B2C8A]">
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{scopeBadgeLabel}</span>
              </span>
            </div>
          </div>

          {/* Search & Refresh Controls for Approval Today */}
          {activeSubTab === 'approval_today' && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
              <div className="relative flex items-center min-w-0 sm:w-72">
                <Search className="w-4 h-4 text-[var(--theme-text-muted)] dark:text-[#A78BFA] absolute left-3 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Cari WO, Customer, Area, PIC..."
                  aria-label="Cari Ticket MyRepublic berdasarkan WO Number, Customer ID, Nama, Area, atau PIC Dispatch"
                  className="w-full pl-9 pr-8 py-2 min-h-[40px] rounded-xl text-xs bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white placeholder:text-[#8A7BA0] dark:placeholder:text-[#8E7AB8] border border-[var(--theme-primary-border)] dark:border-[#35105E] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]/35 dark:focus:ring-[#A380FE]/45"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 p-1 rounded-md text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:text-[#A78BFA] dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {isCompactUI && (
                <select
                  value={`${sortKey}:${sortDir}`}
                  onChange={e => {
                    const [k, d] = e.target.value.split(':') as [SortKey, SortDirection];
                    setSortKey(k);
                    setSortDir(d);
                  }}
                  aria-label="Urutkan Ticket MyRepublic"
                  className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 min-h-[40px] rounded-xl text-xs font-semibold bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] cursor-pointer"
                >
                  <option value="approvalDate:desc">Terbaru</option>
                  <option value="approvalDate:asc">Terlama</option>
                  <option value="woNumber:asc">WO Number (A–Z)</option>
                  <option value="customerName:asc">Customer (A–Z)</option>
                  <option value="area:asc">Area (A–Z)</option>
                  <option value="picDispatch:asc">PIC Dispatch (A–Z)</option>
                </select>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5">
                {lastUpdatedLabel && (
                  <span
                    data-testid="daily-monitoring-last-updated"
                    className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#CEC0E8] tabular-nums whitespace-nowrap"
                  >
                    Terakhir diperbarui: {lastUpdatedLabel}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={isRefreshing || (activeKpiDrilldown ? isDrilldownLoading : isLoading)}
                  className="btn-3d-lilac px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 dark:bg-[#2A164E] dark:text-white dark:border-[#4B2C8A]"
                >
                  <RefreshCw
                    className={`w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF] ${
                      isRefreshing || isBackgroundSyncing || isLoading || isDrilldownLoading || isDrilldownRefreshing || isProgressiveHydrating ? 'animate-spin' : ''
                    }`}
                  />
                  <span>{isRefreshing ? 'Memuat…' : 'Refresh'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Integrated Sub-Tab Switcher: WO Today & WO Assigned */}
        <div
          role="tablist"
          aria-label="Kategori Ticket MyRepublic"
          className="pt-3 border-t border-[var(--theme-primary-softer)] dark:border-[#35105E] flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'approval_today'}
            onClick={() => setActiveSubTab('approval_today')}
            className={`inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              activeSubTab === 'approval_today'
                ? 'bg-[var(--theme-primary)] text-white border-[var(--theme-primary)] shadow-[0_6px_18px_-6px_rgba(var(--theme-primary-rgb),0.55)] dark:bg-[#7135B5] dark:text-white dark:border-[#A380FE]'
                : 'bg-[#F8F4FE] text-[var(--theme-text-secondary)] border-[var(--theme-primary-border)] hover:bg-[var(--theme-primary-soft)] dark:bg-[#160D29] dark:text-[#CEC0E8] dark:border-[#35105E] dark:hover:bg-[#2A164E]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>WO Today</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono font-extrabold tabular-nums whitespace-nowrap shrink-0 ${
                activeSubTab === 'approval_today'
                  ? 'bg-white/20 text-white'
                  : 'bg-white text-[var(--theme-primary)] border border-[var(--theme-primary-border)] dark:bg-[#2A164E] dark:text-[#DAB9FF] dark:border-[#4B2C8A]'
              }`}
            >
              <AnimatedCount value={serverSummary.totalInCenter} isLoading={isLoading} />
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'wo_assigned'}
            onClick={() => setActiveSubTab('wo_assigned')}
            className={`inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              activeSubTab === 'wo_assigned'
                ? 'bg-[var(--theme-primary)] text-white border-[var(--theme-primary)] shadow-[0_6px_18px_-6px_rgba(var(--theme-primary-rgb),0.55)] dark:bg-[#7135B5] dark:text-white dark:border-[#A380FE]'
                : 'bg-[#F8F4FE] text-[var(--theme-text-secondary)] border-[var(--theme-primary-border)] hover:bg-[var(--theme-primary-soft)] dark:bg-[#160D29] dark:text-[#CEC0E8] dark:border-[#35105E] dark:hover:bg-[#2A164E]'
            }`}
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span>WO Assigned</span>
            <span
              data-testid="ticket-myrepublic-wo-assigned-badge"
              title="Jumlah WO yang di-assign hari ini (Asia/Jakarta / WIB)"
              aria-label={`${woAssignedTodayCount ?? 0} WO di-assign hari ini (WIB)`}
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono font-extrabold tabular-nums whitespace-nowrap shrink-0 ${
                activeSubTab === 'wo_assigned'
                  ? 'bg-white/20 text-white'
                  : 'bg-white text-[var(--theme-primary)] border border-[var(--theme-primary-border)] dark:bg-[#2A164E] dark:text-[#DAB9FF] dark:border-[#4B2C8A]'
              }`}
            >
              <AnimatedCount
                value={woAssignedTodayCount ?? 0}
                formatter={v => String(Math.round(v))}
                isLoading={isWoAssignedTodayLoading && woAssignedTodayCount === null}
              />
            </span>
          </button>
        </div>

        {activeSubTab === 'approval_today' && activeKpiDrilldown && (
          <div
            data-testid="tickets-kpi-drilldown-banner"
            className="pt-3 border-t border-[var(--theme-primary-border)] dark:border-[#35105E] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2A164E] text-[var(--theme-primary-deep)] dark:text-[#EEDBFF] font-semibold">
                Filter Dashboard Aktif:{' '}
                {KPI_FILTER_LABELS[activeKpiDrilldown.filterKey] || activeKpiDrilldown.filterKey}
                {' · '}
                <strong className="font-mono tabular-nums">
                  {drilldownError && drilldownTickets.length === 0
                    ? '—'
                    : isDrilldownLoading && drilldownTickets.length === 0
                    ? 'Memuat…'
                    : debouncedSearch
                    ? `${drilldownTotal} / ${drilldownTotalUnfiltered} WO`
                    : `${drilldownTotalUnfiltered} WO`}
                </strong>
              </span>
              {isDrilldownRefreshing && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10.5px] font-bold">
                  Sinkronisasi Supabase…
                </span>
              )}
              {activeKpiDrilldown.contractor && activeKpiDrilldown.contractor !== 'ALL' && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--theme-surface)] dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Vendor: {activeKpiDrilldown.contractor}
                </span>
              )}
              {activeKpiDrilldown.area && activeKpiDrilldown.area !== 'ALL' && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--theme-surface)] dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Area: {activeKpiDrilldown.area}
                </span>
              )}
              {activeKpiDrilldown.installerName && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--theme-surface)] dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Teknisi: {activeKpiDrilldown.installerName}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveKpiDrilldown(null)}
              className="text-xs font-bold text-[var(--theme-primary)] dark:text-[#DAB9FF] hover:underline cursor-pointer shrink-0"
            >
              Reset Filter Dashboard
            </button>
          </div>
        )}
      </div>

      {activeSubTab === 'wo_assigned' ? (
        <WoAssignedTabView
          onSelectTicket={onSelectTicket}
          onTotalAssignedTodayChange={handleTotalAssignedTodayChange}
          externalReloadNonce={reloadNonce}
        />
      ) : activeKpiDrilldown ? (
        <div className="rounded-[22px] overflow-hidden bg-white/90 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] shadow-[0_14px_36px_-12px_rgba(53,16,94,0.10)] dark:shadow-lg">
          {drilldownError && drilldownTickets.length > 0 && (
            <div className="px-4 py-2.5 bg-[#FFF2D9] dark:bg-amber-950/50 border-b border-[#F2CF95] dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9D661F] dark:text-amber-200">
              <span className="font-semibold">
                Menampilkan snapshot sebelumnya — gagal mengambil pembaruan Supabase: {drilldownError}
              </span>
              <button
                type="button"
                onClick={() => setDrilldownReloadNonce(n => n + 1)}
                className="btn-3d-lilac px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {isDrilldownLoading && drilldownTickets.length === 0 ? (
            <div className="p-6">
              <LoadingSkeleton rows={6} />
            </div>
          ) : drilldownError && drilldownTickets.length === 0 ? (
            <div className="p-8 text-center space-y-3" data-testid="tickets-kpi-drilldown-error">
              <div className="w-12 h-12 rounded-2xl mx-auto bg-[#FFF1F2] dark:bg-rose-950/60 border border-[#FECDD3] dark:border-rose-800 flex items-center justify-center">
                <AlertCircle className="w-6 h-6 text-[#BE123C] dark:text-rose-300" />
              </div>
              <h2 className="font-display text-base font-bold text-[var(--theme-text-primary)] dark:text-white">
                Gagal Memuat Data Drilldown KPI dari Supabase
              </h2>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] max-w-md mx-auto">
                {drilldownError}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrilldownReloadNonce(n => n + 1)}
                  className="btn-3d-lilac px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveKpiDrilldown(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:underline cursor-pointer"
                >
                  Tutup Filter KPI
                </button>
              </div>
            </div>
          ) : drilldownTickets.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] space-y-2">
              <p>
                {debouncedSearch
                  ? `Tidak ada Work Order pada filter "${KPI_FILTER_LABELS[activeKpiDrilldown.filterKey] || activeKpiDrilldown.filterKey}" yang cocok dengan pencarian "${debouncedSearch}".`
                  : `Tidak ada Work Order untuk filter "${KPI_FILTER_LABELS[activeKpiDrilldown.filterKey] || activeKpiDrilldown.filterKey}" pada ${activeKpiDrilldown.dateWIB || todayWIB} (WIB).`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveKpiDrilldown(null);
                }}
                className="btn-3d-lilac px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                Reset Filter Dashboard
              </button>
            </div>
          ) : isCompactUI ? (
            <div className="p-3.5 space-y-3 bg-[var(--theme-surface)]/70 dark:bg-[#160D29]/50">
              {drilldownTickets.map(ticket => {
                const apptDate = getTicketAppointmentDate(ticket) || activeKpiDrilldown.dateWIB || todayWIB;
                const contractor = cleanText(ticket.contactorName || ticket.contractorName) || '-';
                const area = cleanText(ticket.area || ticket.city || ticket.clusterName) || '-';
                const installer = cleanText(ticket.installerName) || 'Belum Assign';
                const reportLabel = getTicketReportInstallerLabel(ticket);
                const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);

                return (
                  <article
                    key={ticket.id}
                    className="rounded-2xl bg-white dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] p-4 space-y-2.5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-[var(--theme-text-primary)] text-white dark:bg-[#35105E] dark:text-[#EEDBFF] inline-block max-w-full truncate">
                          {ticket.woNumber}
                        </span>
                        <h3 className="font-display text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-1.5 leading-snug break-words">
                          {ticket.customerName}
                        </h3>
                        <div className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                          ID: {ticket.idCustomer || ticket.customerId || '-'}
                        </div>
                      </div>
                      <div className="shrink-0 flex flex-col items-end gap-1">
                        <StatusInstallerBadge status={ticket.statusWOInstaller} />
                        {canonicalApproval !== 'NONE' && (
                          <StatusApprovalBadge
                            status={ticket.approvalStatus}
                            dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                            woAgentStatus={ticket.statusWOAgent}
                            reportStatus={ticket.reportStatusLabel}
                          />
                        )}
                      </div>
                    </div>

                    <div className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] bg-[#FAF7FF] dark:bg-[#160D29]/70 rounded-xl px-3 py-2 border border-[var(--theme-primary-softer)] dark:border-[#35105E] space-y-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                        <span>Vendor: <strong className="text-[var(--theme-text-primary)] dark:text-white">{contractor}</strong></span>
                        <span>Area: <strong className="text-[var(--theme-text-primary)] dark:text-white">{area}</strong></span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                        <span>Teknisi: <strong className="text-[var(--theme-text-primary)] dark:text-white">{installer}</strong></span>
                        <span>WIB: <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white">{apptDate}</strong></span>
                      </div>
                      {reportLabel !== '-' && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <span className="text-[10.5px]">Report:</span>
                          <StatusBadge status={reportLabel} variant="report" />
                        </div>
                      )}
                    </div>

                    {onSelectTicket && (
                      <div className="pt-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => onSelectTicket(ticket, 'overview')}
                          className="btn-3d-lilac px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                          <span>Buka Detail WO</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto px-1 py-1">
              <table className="w-full text-left border-collapse min-w-[960px]">
                <thead>
                  <tr className="bg-[#F6F1FE] dark:bg-[#160D29] border-b border-[var(--theme-primary-border)] dark:border-[#35105E] text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#DAB9FF]">
                    <th className="py-3.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSortToggle('woNumber')}
                        className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                      >
                        <span>WO &amp; Jadwal</span>
                        {renderSortIcon('woNumber')}
                      </button>
                    </th>
                    <th className="py-3.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSortToggle('customerName')}
                        className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                      >
                        <span>Pelanggan &amp; Alamat</span>
                        {renderSortIcon('customerName')}
                      </button>
                    </th>
                    <th className="py-3.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSortToggle('contractor')}
                        className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                      >
                        <span>Vendor, Area &amp; Teknisi</span>
                        {renderSortIcon('contractor')}
                      </button>
                    </th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Status kerja</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Report teknisi</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Verifikasi Dispatch</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--theme-primary-softer)] dark:divide-[#2F1859] text-xs">
                  {drilldownTickets.map(ticket => {
                    const apptDate = getTicketAppointmentDate(ticket) || '';
                    const address = getTicketCustomerAddressText(ticket);
                    const contractor = cleanText(ticket.contactorName || ticket.contractorName) || '-';
                    const area = cleanText(ticket.area || ticket.city || ticket.clusterName) || '-';
                    const installer = cleanText(ticket.installerName) || 'Belum Assign';
                    const reportInstaller = getTicketReportInstallerLabel(ticket);
                    const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);
                    const canonicalReport = getTicketCanonicalReportStatus(ticket);

                    return (
                      <tr
                        key={ticket.id}
                        className="hover:bg-[#F9F5FF] dark:hover:bg-[#241547]/70 transition-colors align-top"
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap space-y-1">
                          <div className="font-mono text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                            {ticket.woNumber}
                          </div>
                          <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                            <Calendar className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                            <span>{apptDate ? formatIndonesianWODate(apptDate) : '-'}</span>
                          </div>
                          {cleanText(ticket.slotTime) && (
                            <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                              {ticket.slotTime}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 max-w-[260px] space-y-1">
                          <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate" title={ticket.customerName}>
                            {ticket.customerName}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                            ID: {ticket.idCustomer || ticket.customerId || '-'}
                          </div>
                          <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] line-clamp-2 leading-snug" title={address}>
                            {address}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 max-w-[220px] space-y-1">
                          <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--theme-text-primary)] dark:text-white truncate max-w-full" title={contractor}>
                            <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                            <span className="truncate">{contractor}</span>
                          </div>
                          <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate max-w-full" title={area}>
                            <MapPin className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                            <span className="truncate">{area}</span>
                          </div>
                          <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] truncate" title={installer}>
                            Teknisi: <strong className="text-[var(--theme-text-primary)] dark:text-white">{installer}</strong>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <StatusInstallerBadge status={ticket.statusWOInstaller} />
                          </div>
                          {ticket.statusWOAgent && (
                            <div className="flex flex-wrap items-center gap-1">
                              <StatusAgentBadge status={ticket.statusWOAgent} />
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 max-w-[200px] space-y-1">
                          {reportInstaller !== '-' || canonicalReport !== 'NONE' ? (
                            <StatusBadge status={reportInstaller !== '-' ? reportInstaller : canonicalReport} variant="report" />
                          ) : (
                            <span className="text-[11px] text-[var(--mj-text-muted)]">Belum ada laporan</span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap space-y-1">
                          {canonicalApproval !== 'NONE' ? (
                            <StatusApprovalBadge
                              status={ticket.approvalStatus}
                              dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                              woAgentStatus={ticket.statusWOAgent}
                              reportStatus={ticket.reportStatusLabel}
                            />
                          ) : (
                            <span className="text-[11px] text-[var(--mj-text-muted)]">—</span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {onSelectTicket && (
                            <button
                              type="button"
                              onClick={() => onSelectTicket(ticket, 'overview')}
                              className="btn-3d-lilac px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap dark:bg-[#2A164E] dark:text-[#EEDBFF] dark:border-[#4B2C8A]"
                            >
                              <Eye className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                              <span>Detail WO</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {displayedTotalItems > 0 && !(drilldownError && drilldownTickets.length === 0) && (
            <PaginationBar
              currentPage={safePage}
              totalPages={effectiveTotalPages}
              totalItems={displayedTotalItems}
              pageSize={pageSize}
              pageSizeOptions={[10, 25, 50]}
              onPageChange={setCurrentPage}
              onPageSizeChange={size => {
                setPageSize(size);
                setCurrentPage(1);
              }}
              itemLabel="ticket"
            />
          )}
        </div>
      ) : (
        <>
          {/* 2. Compact KPI Cards (Strictly Derived From Same Scoped Daily Dataset) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-[20px] bg-white/85 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] p-4 sm:p-5 shadow-[0_12px_30px_-10px_rgba(53,16,94,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-md flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Total Verified Hari Ini
                </span>
                <div className="w-8 h-8 rounded-xl bg-[#E4F5EC] dark:bg-emerald-950/60 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4 text-[#16A36A] dark:text-emerald-400" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <AnimatedCount
                  value={serverSummary.totalInCenter}
                  isLoading={isLoading}
                  className="font-display text-3xl sm:text-4xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums"
                />
                <span className="text-xs font-bold text-[var(--theme-primary)] dark:text-[#DAB9FF]">Ticket</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                <span>Done: <strong><AnimatedCount value={serverSummary.approvedDone} isLoading={isLoading} /></strong></span>
                <span>Pending: <strong><AnimatedCount value={serverSummary.approvedPending} isLoading={isLoading} /></strong></span>
                <span>Resch: <strong><AnimatedCount value={serverSummary.approvedReschedule} isLoading={isLoading} /></strong></span>
                <span>Cancel: <strong><AnimatedCount value={serverSummary.approvedCancel} isLoading={isLoading} /></strong></span>
              </div>
            </div>

            <div className="rounded-[20px] bg-gradient-to-br from-[#F4EEFE] via-white/95 to-[var(--theme-primary-soft)] dark:from-[#261447] dark:via-[#1E1238] dark:to-[#180E30] border border-[#DFD0FA] dark:border-[#4B2C8A] p-4 sm:p-5 shadow-[0_12px_30px_-10px_rgba(var(--theme-primary-rgb),0.14),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-md flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  Approved &amp; Siap Re-open
                </span>
                <div className="w-8 h-8 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#35105E] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <AnimatedCount
                  value={serverSummary.totalEligibleForReopen}
                  isLoading={isLoading}
                  className="font-display text-3xl sm:text-4xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums"
                />
                <span className="text-xs font-bold text-[var(--theme-primary)] dark:text-[#DAB9FF]">Closed</span>
              </div>
              <div className="mt-2 text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                {isSuperAdmin
                  ? 'Approval aktif hari ini dari seluruh Dispatch'
                  : 'Approval aktif Anda hari ini yang dapat di-reopen'}
              </div>
            </div>

            <div className="rounded-[20px] bg-white/85 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] p-4 sm:p-5 shadow-[0_12px_30px_-10px_rgba(53,16,94,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-md flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Re-opened Hari Ini
                </span>
                <div className="w-8 h-8 rounded-xl bg-[#FFF2D9] dark:bg-amber-950/60 flex items-center justify-center">
                  <RotateCcw className="w-4 h-4 text-[#B45309] dark:text-amber-400" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <AnimatedCount
                  value={serverSummary.totalAlreadyReopened}
                  isLoading={isLoading}
                  className="font-display text-3xl sm:text-4xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums"
                />
                <span className="text-xs font-bold text-[#9D661F] dark:text-amber-300">Re-opened</span>
              </div>
              <div className="mt-2 text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                <AnimatedCount value={serverSummary.reopenedTodayWIB} isLoading={isLoading} /> dibuka kembali hari ini ({operationalDateWIB})
              </div>
            </div>
          </div>

          {/* 3. Main Data Container */}
          <div className="rounded-[22px] overflow-hidden bg-white/90 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] shadow-[0_14px_36px_-12px_rgba(53,16,94,0.10)] dark:shadow-lg">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={6} />
          </div>
        ) : loadError ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl mx-auto bg-[#FFF1F2] dark:bg-rose-950/60 border border-[#FECDD3] dark:border-rose-800 flex items-center justify-center">
              <AlertCircle className="w-6 h-6 text-[#BE123C] dark:text-rose-300" />
            </div>
            <h2 className="font-display text-base font-bold text-[var(--theme-text-primary)] dark:text-white">
              Gagal Memuat Monitoring Ticket MyRepublic
            </h2>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] max-w-md mx-auto">
              {loadError}
            </p>
            <button
              type="button"
              onClick={handleRefresh}
              className="btn-3d-lilac px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
          </div>
        ) : evaluatedRows.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
            {debouncedSearch
              ? `Tidak ada ticket hari ini (${operationalDateWIB} WIB) yang cocok dengan pencarian "${debouncedSearch}".`
              : isSuperAdmin
              ? `Belum ada Ticket di-Approve pada ${operationalDateWIB} (WIB).`
              : `Belum ada Ticket yang Anda Approve pada ${operationalDateWIB} (WIB).`}
          </div>
        ) : isCompactUI ? (
          /* Mobile Responsive Card View — Compact, Zero Horizontal Overflow */
          <div className="p-3.5 space-y-3 bg-[var(--theme-surface)]/70 dark:bg-[#160D29]/50">
            {evaluatedRows.map(row => {
              const {
                ticket,
                evalState,
                appointmentDate,
                address,
                contractor,
                area,
                installer,
                reportInstaller,
                remarksInstaller,
                remarksDispatch,
                picDispatch,
                approvalTimestamp
              } = row;
              const approvalDateStr = approvalTimestamp
                ? formatJakartaTimestamp(approvalTimestamp)
                : '-';

              return (
                <article
                  key={ticket.id}
                  className="rounded-2xl bg-white dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] p-4 space-y-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-[var(--theme-text-primary)] text-white dark:bg-[#35105E] dark:text-[#EEDBFF] inline-block max-w-full truncate">
                        {ticket.woNumber}
                      </span>
                      <h3 className="font-display text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-1.5 leading-snug break-words">
                        {ticket.customerName}
                      </h3>
                      <div className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        ID: {ticket.idCustomer || ticket.customerId || '-'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">{renderActualStatusBlock(row)}</div>
                  </div>

                  <div className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] bg-[#FAF7FF] dark:bg-[#160D29]/70 rounded-xl px-3 py-2 border border-[var(--theme-primary-softer)] dark:border-[#35105E] space-y-1">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0 mt-0.5" />
                      <span className="break-words leading-snug">{address}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span>Area: <strong className="text-[var(--theme-text-primary)] dark:text-white">{area}</strong></span>
                      <span>Vendor: <strong className="text-[var(--theme-text-primary)] dark:text-white">{contractor}</strong></span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11.5px] bg-[#F8F4FE] dark:bg-[#160D29] rounded-xl p-3 border border-[var(--theme-primary-softer)] dark:border-[#35105E]">
                    <div>
                      <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">Appointment</span>
                      <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">
                        {appointmentDate ? formatIndonesianWODate(appointmentDate) : '-'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">Installer</span>
                      <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white leading-snug break-words block">{installer}</span>
                    </div>

                    <div className="col-span-2 pt-1.5 border-t border-[var(--theme-primary-border)]/70 dark:border-[#35105E] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Report Installer</span>
                        <StatusBadge status={reportInstaller} variant="report" />
                      </div>
                      <p className="text-[11px] text-[var(--theme-text-primary)] dark:text-[#E9DDFC] line-clamp-2 break-words">
                        <span className="text-[var(--theme-text-muted)] dark:text-[#A78BFA] font-semibold">Remarks Installer: </span>
                        {remarksInstaller}
                      </p>
                    </div>

                    <div className="col-span-2 pt-1.5 border-t border-[var(--theme-primary-border)]/70 dark:border-[#35105E] space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <StatusApprovalBadge
                          status={ticket.approvalStatus || 'APPROVED'}
                          dispatchApprovalStatus={
                            evalState.latestApproval?.dispatchApprovalStatus || ticket.dispatchApprovalStatus
                          }
                          woAgentStatus={evalState.latestApproval?.woAgentStatus || ticket.statusWOAgent}
                          reportStatus={ticket.reportStatusLabel}
                        />
                        <span className="font-mono text-[10.5px] font-semibold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                          {approvalDateStr}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        PIC Dispatch: <strong className="text-[var(--theme-text-primary)] dark:text-white">{picDispatch}</strong>
                      </div>
                      <p className="text-[11px] text-[var(--theme-text-primary)] dark:text-[#E9DDFC] line-clamp-2 break-words">
                        <span className="text-[var(--theme-text-muted)] dark:text-[#A78BFA] font-semibold">Remarks Dispatch: </span>
                        {remarksDispatch}
                      </p>
                    </div>
                  </div>

                  {renderRowActions(row, 'card')}
                </article>
              );
            })}
          </div>
        ) : (
          /* Desktop Table — Clean 7-Column Layout Covering All Required Fields */
          <div className="overflow-x-auto px-1 py-1">
            <table className="w-full text-left border-collapse min-w-[1100px]">
              <thead>
                <tr className="bg-[#F6F1FE] dark:bg-[#160D29] border-b border-[var(--theme-primary-border)] dark:border-[#35105E] text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#DAB9FF]">
                  <th className="py-3.5 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('woNumber')}
                      className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                    >
                      <span>WO &amp; Jadwal</span>
                      {renderSortIcon('woNumber')}
                    </button>
                  </th>
                  <th className="py-3.5 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('customerName')}
                      className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                    >
                      <span>Pelanggan &amp; Alamat</span>
                      {renderSortIcon('customerName')}
                    </button>
                  </th>
                  <th className="py-3.5 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('contractor')}
                      className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                    >
                      <span>Vendor &amp; Area</span>
                      {renderSortIcon('contractor')}
                    </button>
                  </th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Report &amp; Remarks Installer</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('approvalDate')}
                      className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                    >
                      <span>Verifikasi &amp; Remarks Dispatch</span>
                      {renderSortIcon('approvalDate')}
                    </button>
                  </th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Status WO Aktual</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-primary-softer)] dark:divide-[#2F1859] text-xs">
                {evaluatedRows.map(row => {
                  const {
                    ticket,
                    evalState,
                    appointmentDate,
                    address,
                    contractor,
                    area,
                    installer,
                    reportInstaller,
                    remarksInstaller,
                    remarksDispatch,
                    picDispatch,
                    approvalTimestamp
                  } = row;
                  return (
                    <tr
                      key={ticket.id}
                      className="hover:bg-[#F9F5FF] dark:hover:bg-[#241547]/70 transition-colors align-top"
                    >
                      {/* 1. WO & Jadwal */}
                      <td className="py-3.5 px-4 whitespace-nowrap space-y-1">
                        <div className="font-mono text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                          {ticket.woNumber}
                        </div>
                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                          <Calendar className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                          <span>{appointmentDate ? formatIndonesianWODate(appointmentDate) : '-'}</span>
                        </div>
                        {cleanText(ticket.slotTime) && (
                          <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                            {ticket.slotTime}
                          </div>
                        )}
                      </td>

                      {/* 2. Pelanggan, ID & Alamat */}
                      <td className="py-3.5 px-4 max-w-[240px] space-y-1">
                        <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate" title={ticket.customerName}>
                          {ticket.customerName}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                          ID: {ticket.idCustomer || ticket.customerId || '-'}
                        </div>
                        <div
                          className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] line-clamp-2 leading-snug"
                          title={address}
                        >
                          {address}
                        </div>
                      </td>

                      {/* 3. Contractor/Vendor, Area & Installer */}
                      <td className="py-3.5 px-4 max-w-[200px] space-y-1">
                        <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--theme-text-primary)] dark:text-white truncate max-w-full" title={contractor}>
                          <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                          <span className="truncate">{contractor}</span>
                        </div>
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate max-w-full" title={area}>
                          <MapPin className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                          <span className="truncate">{area}</span>
                        </div>
                        <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] truncate" title={installer}>
                          Teknisi: <strong className="text-[var(--theme-text-primary)] dark:text-white">{installer}</strong>
                        </div>
                      </td>

                      {/* 4. Report Installer & Remarks Installer */}
                      <td className="py-3.5 px-4 max-w-[220px] space-y-1.5">
                        <div>
                          <StatusBadge status={reportInstaller} variant="report" />
                        </div>
                        <p
                          className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] line-clamp-2 leading-snug"
                          title={remarksInstaller}
                        >
                          {remarksInstaller}
                        </p>
                      </td>

                      {/* 5. Approval Status, PIC Dispatch, Timestamp WIB & Remarks Dispatch */}
                      <td className="py-3.5 px-4 max-w-[250px] space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusApprovalBadge
                            status={ticket.approvalStatus || 'APPROVED'}
                            dispatchApprovalStatus={
                              evalState.latestApproval?.dispatchApprovalStatus || ticket.dispatchApprovalStatus
                            }
                            woAgentStatus={evalState.latestApproval?.woAgentStatus || ticket.statusWOAgent}
                            reportStatus={ticket.reportStatusLabel}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--theme-text-primary)] dark:text-white">
                            <UserCheck className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                            <span>{picDispatch}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{approvalTimestamp ? formatJakartaTimestamp(approvalTimestamp) : '-'}</span>
                          </span>
                        </div>
                        <p
                          className="text-[11px] text-[var(--theme-text-primary)] dark:text-[#E9DDFC] bg-[#F8F4FE]/85 dark:bg-[#160D29]/75 border border-[var(--theme-primary-softer)] dark:border-[#35105E] rounded-lg px-2 py-1 line-clamp-2 leading-snug"
                          title={remarksDispatch}
                        >
                          {remarksDispatch}
                        </p>
                      </td>

                      {/* 6. Status WO Aktual */}
                      <td className="py-3.5 px-4 whitespace-nowrap">{renderActualStatusBlock(row)}</td>

                      {/* 7. Actions */}
                      <td className="py-3.5 px-4">{renderRowActions(row, 'table')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {displayedTotalItems > 0 && !loadError && (
          <PaginationBar
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={displayedTotalItems}
            pageSize={pageSize}
            pageSizeOptions={[10, 25, 50]}
            onPageChange={setCurrentPage}
            onPageSizeChange={size => {
              setPageSize(size);
              setCurrentPage(1);
            }}
            itemLabel="ticket"
          />
        )}
      </div>

      {/* Read-only Dispatch Approval Review Modal */}
      <DispatchApprovalReviewModal
        ticket={reviewTicket}
        onClose={() => setReviewTicketId(null)}
      />

      {/* Re-open Ticket Confirmation Modal */}
      <ReopenTicketModal
        ticket={reopenTargetTicket}
        onClose={() => setReopenTargetTicketId(null)}
        onConfirm={async reason => {
          if (!reopenTargetTicket) {
            return { success: false, error: 'Ticket tidak ditemukan.' };
          }
          const res = await reopenTicket(reopenTargetTicket.id, reason);
          if (res.success) {
            setReloadNonce(n => n + 1);
          }
          return { success: res.success, error: res.error };
        }}
      />
        </>
      )}
    </section>
  );
};
