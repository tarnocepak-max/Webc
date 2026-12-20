import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Calendar,
  Filter,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  UserCheck,
  Wrench,
  X
} from 'lucide-react';
import { Ticket } from '../../types/index.ts';
import { useApp } from '../../context/AppContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { supabaseDb } from '../../services/supabaseDb';
import { formatIndonesianWODate } from '../../services/woDateFilterEngine';
import {
  WoAssignedFilterState,
  WoAssignedRowItem,
  WoAssignedSortDirection,
  WoAssignedSortKey,
  computeWoAssignedSyncSignature,
  isTanggalWoTodayWIB,
  toWoAssignedRow,
  validateWoAssignedDateRange
} from '../../services/ticketMyRepublicHelpers';
import {
  StatusAgentBadge,
  StatusApprovalBadge,
  getNeonBadgeToneClasses
} from '../common/Badge';
import { PaginationBar } from '../common/PaginationBar';
import { LoadingSkeleton } from '../common/LoadingSkeleton';
import { AnimatedCount } from '../common/AnimatedCount';

export interface WoAssignedTabViewProps {
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onTotalAssignedChange?: (totalAssigned: number) => void;
  onTotalAssignedTodayChange?: (totalAssignedToday: number, operationalDateWIB?: string) => void;
  externalReloadNonce?: number;
}

const DEFAULT_FILTERS: WoAssignedFilterState = {
  searchQuery: '',
  area: 'ALL',
  contractor: 'ALL',
  cluster: 'ALL',
  installer: 'ALL',
  tanggalWoFrom: '',
  tanggalWoTo: ''
};

const COLUMNS: { key: WoAssignedSortKey; label: string }[] = [
  { key: 'woNumber', label: 'WO Number' },
  { key: 'tanggalWo', label: 'Tanggal WO' },
  { key: 'idCustomer', label: 'ID Customer' },
  { key: 'customerName', label: 'Customer Name' },
  { key: 'contractorName', label: 'Contractor Name' },
  { key: 'area', label: 'Area' },
  { key: 'cluster', label: 'Cluster' },
  { key: 'installer', label: 'Installer / Technician' },
  { key: 'appointmentDate', label: 'Appointment Date' },
  { key: 'slotTime', label: 'Slot Time' },
  { key: 'statusWo', label: 'Status WO' },
  { key: 'statusApproval', label: 'Status Approval / Verification' }
];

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

export const WoAssignedTabView: React.FC<WoAssignedTabViewProps> = ({
  onSelectTicket,
  onTotalAssignedChange,
  onTotalAssignedTodayChange,
  externalReloadNonce = 0
}) => {
  const {
    tickets: contextTickets,
    todayWIB,
    isProgressiveHydrating,
    ticketMyRepublicCount,
    isDataLoading,
    revalidateWoView,
    toast
  } = useApp();
  const { isCompactUI } = useResponsiveViewport();
  const ticketMyRepublicCountRef = useRef(ticketMyRepublicCount);
  ticketMyRepublicCountRef.current = ticketMyRepublicCount;

  const [filters, setFilters] = useState<WoAssignedFilterState>(DEFAULT_FILTERS);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortKey, setSortKey] = useState<WoAssignedSortKey>('appointmentDate');
  const [sortDir, setSortDir] = useState<WoAssignedSortDirection>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(25);

  const [serverTickets, setServerTickets] = useState<Ticket[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverTotalAssigned, setServerTotalAssigned] = useState<number | null>(null);
  const [serverOperationalDateWIB, setServerOperationalDateWIB] = useState<string>('');
  const [totalPages, setTotalPages] = useState(1);
  const [serverFacets, setServerFacets] = useState<{
    areas: string[];
    contractors: string[];
    clusters: string[];
    installers: string[];
  }>({
    areas: [],
    contractors: [],
    clusters: [],
    installers: []
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRequestRef = useRef<{
    key: string;
    promise: Promise<void>;
    controller: AbortController;
  } | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const consecutiveFailureCountRef = useRef(0);
  const tableContainerRef = useRef<HTMLDivElement | null>(null);
  const lastCommittedFilterKeyRef = useRef<string | null>(null);
  const pendingScrollFilterKeyRef = useRef<string | null>(null);
  const [completedFilterKey, setCompletedFilterKey] = useState<string | null>(null);

  const woDateValidation = useMemo(
    () => validateWoAssignedDateRange(filters.tanggalWoFrom, filters.tanggalWoTo, 'Tanggal WO'),
    [filters.tanggalWoFrom, filters.tanggalWoTo]
  );

  const hasInvalidDateRange = !woDateValidation.valid;

  const appliedFilterKey = useMemo(
    () =>
      JSON.stringify({
        search: debouncedSearch,
        area: filters.area,
        contractor: filters.contractor,
        cluster: filters.cluster,
        installer: filters.installer,
        tanggalWoFrom: woDateValidation.from,
        tanggalWoTo: woDateValidation.to
      }),
    [
      debouncedSearch,
      filters.area,
      filters.contractor,
      filters.cluster,
      filters.installer,
      woDateValidation.from,
      woDateValidation.to
    ]
  );

  // Arm auto-scroll strictly when an effective filter value changes (never on mount, dropdown open, or invalid range)
  useEffect(() => {
    if (lastCommittedFilterKeyRef.current === null) {
      lastCommittedFilterKeyRef.current = appliedFilterKey;
      return;
    }
    if (hasInvalidDateRange) {
      return;
    }
    if (lastCommittedFilterKeyRef.current !== appliedFilterKey) {
      lastCommittedFilterKeyRef.current = appliedFilterKey;
      pendingScrollFilterKeyRef.current = appliedFilterKey;
    }
  }, [appliedFilterKey, hasInvalidDateRange]);

  // Smooth-scroll to the existing WO table only after the matching filter response has committed to the DOM
  useEffect(() => {
    if (!completedFilterKey || pendingScrollFilterKeyRef.current !== completedFilterKey) {
      return;
    }
    const target = tableContainerRef.current;
    if (!target) return;
    pendingScrollFilterKeyRef.current = null;

    const rafId = window.requestAnimationFrame(() => {
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start'
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [completedFilterKey]);

  // Debounce search input cleanly to avoid redundant server requests while typing
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(filters.searchQuery.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [filters.searchQuery]);

  // Reset pagination whenever filters, sort, or page size change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedSearch,
    filters.area,
    filters.contractor,
    filters.cluster,
    filters.installer,
    filters.tanggalWoFrom,
    filters.tanggalWoTo,
    sortKey,
    sortDir,
    pageSize
  ]);

  // Auto-revalidate debounced when realtime assignment/progress updates arrive in AppContext
  const assignmentFingerprint = useMemo(
    () => computeWoAssignedSyncSignature(contextTickets),
    [contextTickets]
  );

  const firstFingerprintRef = useRef<string | null>(null);
  useEffect(() => {
    if (firstFingerprintRef.current === null) {
      firstFingerprintRef.current = assignmentFingerprint;
      return;
    }
    if (firstFingerprintRef.current === assignmentFingerprint) return;
    firstFingerprintRef.current = assignmentFingerprint;

    const timer = window.setTimeout(() => {
      setReloadNonce(n => n + 1);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [assignmentFingerprint]);

  // Auto-revalidate when Jakarta (WIB) operational date rolls over at midnight
  const prevTodayWibRef = useRef(todayWIB);
  useEffect(() => {
    if (prevTodayWibRef.current === todayWIB) return;
    prevTodayWibRef.current = todayWIB;
    if (hasLoadedOnceRef.current) {
      setReloadNonce(n => n + 1);
    }
  }, [todayWIB]);

  const fetchAssignedWorkOrders = useCallback(
    async (mode: 'initial' | 'manual' | 'sync' = 'sync') => {
      if (hasInvalidDateRange) {
        return;
      }

      const requestFilterKey = appliedFilterKey;
      const requestKey = JSON.stringify({
        search: debouncedSearch,
        area: filters.area,
        contractor: filters.contractor,
        cluster: filters.cluster,
        installer: filters.installer,
        tanggalWoFrom: woDateValidation.from,
        tanggalWoTo: woDateValidation.to,
        sortKey,
        sortDir,
        currentPage,
        pageSize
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

      if (!hasLoadedOnceRef.current) {
        setIsLoading(true);
        setLoadError(null);
      } else if (mode === 'manual') {
        setIsRefreshing(true);
      } else {
        setIsBackgroundSyncing(true);
      }

      const runPromise = (async () => {
        try {
          const res = await supabaseDb.fetchTicketMyRepublicAssigned(
            {
              search: debouncedSearch,
              area: filters.area,
              contractor: filters.contractor,
              cluster: filters.cluster,
              installer: filters.installer,
              tanggalWoFrom: woDateValidation.from,
              tanggalWoTo: woDateValidation.to,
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
            const errMessage = res.error?.message || 'Gagal memuat data WO Assigned Ticket MyRepublic.';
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
          setServerTotal(Number(res.data.total || 0));
          const nextTotalAssigned = Number(res.data.totalAssigned || 0);
          setServerTotalAssigned(nextTotalAssigned);
          if (
            typeof res.data.totalAssignedToday === 'number' &&
            Number.isFinite(res.data.totalAssignedToday) &&
            res.data.totalAssignedToday >= 0
          ) {
            onTotalAssignedTodayChange?.(
              Math.trunc(res.data.totalAssignedToday),
              res.data.operationalDateWIB
            );
          }
          if (res.data.operationalDateWIB) {
            setServerOperationalDateWIB(res.data.operationalDateWIB);
          }
          onTotalAssignedChange?.(nextTotalAssigned);
          if (nextTotalAssigned !== ticketMyRepublicCountRef.current) {
            void revalidateWoView('ticket_myrepublic_assigned', { silent: true });
          }
          setTotalPages(Math.max(1, Number(res.data.totalPages || 1)));
          setServerFacets(
            res.data.facets || {
              areas: [],
              contractors: [],
              clusters: [],
              installers: []
            }
          );
          setLastUpdatedLabel(formatWibClockTime(new Date()));
          setCompletedFilterKey(requestFilterKey);
        } catch {
          if (controller.signal.aborted) return;
          consecutiveFailureCountRef.current += 1;
          if (!hasLoadedOnceRef.current) {
            setLoadError('Gagal memuat data WO Assigned Ticket MyRepublic.');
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
    [
      appliedFilterKey,
      hasInvalidDateRange,
      debouncedSearch,
      filters.area,
      filters.contractor,
      filters.cluster,
      filters.installer,
      woDateValidation.from,
      woDateValidation.to,
      sortKey,
      sortDir,
      currentPage,
      pageSize,
      onTotalAssignedChange,
      onTotalAssignedTodayChange,
      revalidateWoView,
      toast
    ]
  );

  useEffect(() => {
    void fetchAssignedWorkOrders(hasLoadedOnceRef.current ? 'sync' : 'initial');
  }, [fetchAssignedWorkOrders, reloadNonce, externalReloadNonce]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      inFlightRequestRef.current?.controller.abort();
      inFlightRequestRef.current = null;
    };
  }, []);

  const rows = useMemo<WoAssignedRowItem[]>(
    () => (serverTickets || []).map(toWoAssignedRow),
    [serverTickets]
  );

  // Strictly real data-driven options (Area -> Contractor -> Cluster -> Installer), zero dummy values.
  // Preserves active selection if user narrows another filter so changing 1 filter never wipes others.
  const filterOptions = useMemo(() => {
    const mergeActive = (list: string[], activeValue: string) => {
      const set = new Set<string>(list || []);
      const cleanActive = String(activeValue || '').trim();
      if (cleanActive && cleanActive !== 'ALL' && cleanActive !== '-') {
        set.add(cleanActive);
      }
      return Array.from(set).sort((a, b) => a.localeCompare(b));
    };

    return {
      areas: mergeActive(serverFacets.areas, filters.area),
      contractors: mergeActive(serverFacets.contractors, filters.contractor),
      clusters: mergeActive(serverFacets.clusters, filters.cluster),
      installers: mergeActive(serverFacets.installers, filters.installer)
    };
  }, [serverFacets, filters.area, filters.contractor, filters.cluster, filters.installer]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.searchQuery.trim()) count++;
    if (filters.area !== 'ALL') count++;
    if (filters.contractor !== 'ALL') count++;
    if (filters.cluster !== 'ALL') count++;
    if (filters.installer !== 'ALL') count++;
    if (filters.tanggalWoFrom || filters.tanggalWoTo) count++;
    return count;
  }, [filters]);

  const effectiveTodayWIB = todayWIB || serverOperationalDateWIB;
  const totalAccessibleCount = serverTotalAssigned !== null ? serverTotalAssigned : ticketMyRepublicCount;
  const safePage = Math.min(currentPage, totalPages);

  const handleSortToggle = (key: WoAssignedSortKey) => {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'appointmentDate' || key === 'tanggalWo' ? 'desc' : 'asc');
    }
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setDebouncedSearch('');
    setCurrentPage(1);
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    await fetchAssignedWorkOrders('manual');
  };

  const renderSortIcon = (key: WoAssignedSortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-55 shrink-0" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
    );
  };

  const renderApprovalCell = (row: WoAssignedRowItem) => {
    const t = row.ticket;
    const hasApproval =
      (t.dispatchApprovalStatus && String(t.dispatchApprovalStatus).trim().toUpperCase() !== 'NONE') ||
      (t.approvalStatus && String(t.approvalStatus).trim().toUpperCase() !== 'NONE');

    if (hasApproval) {
      return (
        <StatusApprovalBadge
          status={t.approvalStatus || t.dispatchApprovalStatus}
          dispatchApprovalStatus={t.dispatchApprovalStatus}
          woAgentStatus={t.statusWOAgent}
          reportStatus={t.reportStatusLabel}
        />
      );
    }

    const neutralStyle = getNeonBadgeToneClasses('slate_neutral');
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-full text-[9.5px] sm:text-[10px] leading-[13px] sm:leading-[14px] font-bold uppercase tracking-wide border whitespace-nowrap transition-all duration-200 backdrop-blur-sm ${neutralStyle.container}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${neutralStyle.dot}`} />
        <span className="truncate">{row.statusApproval}</span>
      </span>
    );
  };

  return (
    <div className="space-y-3">
      {/* Compact Search & Multi-Filter Control Card */}
      <div className="rounded-[20px] bg-white/85 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] shadow-[0_12px_30px_-12px_rgba(53,16,94,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-lg backdrop-blur-xl p-3 sm:p-3.5 space-y-2.5">
        {/* Compact Header Bar: Label + Count + Search + Last Updated + Refresh */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-x-2 gap-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary)] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#7135B5]/50 shrink-0">
                <Wrench className="w-3 h-3" />
                <span>WO Assigned</span>
              </span>
              <span
                data-testid="wo-assigned-count-summary"
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-[#EEDBFF] border border-[var(--theme-primary-border)] dark:border-[#35105E] tabular-nums whitespace-nowrap"
              >
                <span>Menampilkan:</span>
                <AnimatedCount value={serverTotal} formatter={v => String(Math.round(v))} isLoading={isLoading} />
                <span className="text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                  / <AnimatedCount value={totalAccessibleCount} formatter={v => String(Math.round(v))} isLoading={isDataLoading && totalAccessibleCount === 0} /> WO
                </span>
              </span>
            </div>
            {lastUpdatedLabel && (
              <span
                data-testid="wo-assigned-last-updated"
                className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-[#CEC0E8] tabular-nums whitespace-nowrap"
              >
                Terakhir diperbarui: {lastUpdatedLabel}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
            <div className="relative flex items-center flex-1 sm:flex-initial min-w-0 sm:w-72 lg:w-80">
              <Search className="w-4 h-4 text-[var(--theme-text-muted)] dark:text-[#A78BFA] absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={filters.searchQuery}
                onChange={e => setFilters(prev => ({ ...prev, searchQuery: e.target.value }))}
                placeholder="Cari WO, Customer Name, ID..."
                aria-label="Cari WO Assigned berdasarkan WO Number, Customer Name, atau ID Customer"
                className="w-full pl-9 pr-11 py-1.5 min-h-[44px] rounded-xl text-xs bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white placeholder:text-[#8A7BA0] dark:placeholder:text-[#8E7AB8] border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60"
              />
              {filters.searchQuery && (
                <button
                  type="button"
                  onClick={() => setFilters(prev => ({ ...prev, searchQuery: '' }))}
                  aria-label="Hapus pencarian WO Assigned"
                  className="absolute right-0.5 w-10 h-10 inline-flex items-center justify-center rounded-lg text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:text-[#A78BFA] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-stretch gap-2 min-w-0">
              {isCompactUI && (
                <select
                  value={`${sortKey}:${sortDir}`}
                  onChange={e => {
                    const [k, d] = e.target.value.split(':') as [WoAssignedSortKey, WoAssignedSortDirection];
                    setSortKey(k);
                    setSortDir(d);
                  }}
                  aria-label="Urutkan WO Assigned"
                  className="flex-1 min-w-0 max-w-full px-2.5 py-1.5 min-h-[44px] rounded-xl text-xs font-semibold bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 cursor-pointer"
                >
                  <option value="appointmentDate:desc">Appointment Terbaru</option>
                  <option value="appointmentDate:asc">Appointment Terlama</option>
                  <option value="tanggalWo:desc">Tanggal WO Terbaru</option>
                  <option value="woNumber:asc">WO Number (A–Z)</option>
                  <option value="customerName:asc">Customer Name (A–Z)</option>
                  <option value="installer:asc">Installer (A–Z)</option>
                </select>
              )}

              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing || isLoading}
                className="btn-3d-lilac px-3.5 py-1.5 min-h-[44px] shrink-0 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 dark:bg-[#2A164E] dark:text-white dark:border-[#4B2C8A]"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] ${
                    isRefreshing || isBackgroundSyncing || isLoading || isProgressiveHydrating ? 'animate-spin' : ''
                  }`}
                />
                <span>{isRefreshing ? 'Memuat…' : 'Refresh'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Compact Combined Filter Grid (Area, Contractor, Cluster, Installer, Tanggal WO Range, Reset) */}
        <div className="pt-2.5 border-t border-[var(--theme-primary-softer)] dark:border-[#35105E] space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <label className="block space-y-0.5 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1 leading-tight">
                <MapPin className="w-3 h-3 shrink-0 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                <span className="truncate">Area</span>
              </span>
              <select
                value={filters.area}
                onChange={e => setFilters(prev => ({ ...prev, area: e.target.value }))}
                aria-label="Filter Area"
                className="w-full min-w-0 max-w-full px-2.5 py-1.5 min-h-[44px] rounded-xl text-xs font-semibold bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 cursor-pointer"
              >
                <option value="ALL">Semua Area</option>
                {filterOptions.areas.map(area => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-0.5 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1 leading-tight">
                <Building2 className="w-3 h-3 shrink-0 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                <span className="truncate">Contractor</span>
              </span>
              <select
                value={filters.contractor}
                onChange={e => setFilters(prev => ({ ...prev, contractor: e.target.value }))}
                aria-label="Filter Contractor"
                className="w-full min-w-0 max-w-full px-2.5 py-1.5 min-h-[44px] rounded-xl text-xs font-semibold bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 cursor-pointer"
              >
                <option value="ALL">Semua Contractor</option>
                {filterOptions.contractors.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-0.5 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1 leading-tight">
                <Filter className="w-3 h-3 shrink-0 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                <span className="truncate">Cluster</span>
              </span>
              <select
                value={filters.cluster}
                onChange={e => setFilters(prev => ({ ...prev, cluster: e.target.value }))}
                aria-label="Filter Cluster"
                className="w-full min-w-0 max-w-full px-2.5 py-1.5 min-h-[44px] rounded-xl text-xs font-semibold bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 cursor-pointer"
              >
                <option value="ALL">Semua Cluster</option>
                {filterOptions.clusters.map(cl => (
                  <option key={cl} value={cl}>
                    {cl}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-0.5 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1 leading-tight">
                <UserCheck className="w-3 h-3 shrink-0 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                <span className="truncate">Installer</span>
              </span>
              <select
                value={filters.installer}
                onChange={e => setFilters(prev => ({ ...prev, installer: e.target.value }))}
                aria-label="Filter Installer"
                className="w-full min-w-0 max-w-full px-2.5 py-1.5 min-h-[44px] rounded-xl text-xs font-semibold bg-[var(--theme-surface)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 cursor-pointer"
              >
                <option value="ALL">Semua Installer</option>
                {filterOptions.installers.map(inst => (
                  <option key={inst} value={inst}>
                    {inst}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
            {/* Compact Tanggal WO — Date Range */}
            <div className="lg:col-span-9 min-w-0 rounded-xl bg-[var(--theme-surface)]/75 dark:bg-[#160D29]/85 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-1.5 sm:px-2 sm:py-1.5">
              <div className="flex flex-col lg:flex-row lg:items-center gap-2 min-w-0">
                <div className="flex items-center justify-between gap-2 lg:shrink-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1 leading-tight whitespace-nowrap pl-0.5">
                    <Calendar className="w-3 h-3 shrink-0 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                    Tanggal WO
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFilters(prev => ({ ...prev, tanggalWoFrom: '', tanggalWoTo: '' }))
                    }
                    className={`lg:hidden px-2.5 min-h-[44px] rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer border inline-flex items-center justify-center whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 ${
                      !filters.tanggalWoFrom && !filters.tanggalWoTo
                        ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary)] border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#7135B5]/60'
                        : 'bg-white text-[var(--theme-text-secondary)] border-[var(--theme-primary-border)] hover:bg-[var(--theme-primary-softer)] dark:bg-[#1E1238] dark:text-[#CEC0E8] dark:border-[#4B2C8A]'
                    }`}
                  >
                    Semua Tanggal
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 min-w-0">
                  <label className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[10.5px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] w-8 shrink-0">
                      From
                    </span>
                    <input
                      type="date"
                      value={filters.tanggalWoFrom}
                      max={filters.tanggalWoTo || undefined}
                      onChange={e =>
                        setFilters(prev => ({ ...prev, tanggalWoFrom: e.target.value }))
                      }
                      aria-label="Filter Tanggal WO Mulai"
                      className="w-full min-w-0 px-2.5 py-1.5 min-h-[44px] rounded-lg text-xs font-semibold bg-white dark:bg-[#1E1238] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 dark:[color-scheme:dark]"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[10.5px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] w-8 sm:w-6 lg:w-5 shrink-0">
                      To
                    </span>
                    <input
                      type="date"
                      value={filters.tanggalWoTo}
                      min={filters.tanggalWoFrom || undefined}
                      onChange={e =>
                        setFilters(prev => ({ ...prev, tanggalWoTo: e.target.value }))
                      }
                      aria-label="Filter Tanggal WO Akhir"
                      className="w-full min-w-0 px-2.5 py-1.5 min-h-[44px] rounded-lg text-xs font-semibold bg-white dark:bg-[#1E1238] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 dark:[color-scheme:dark]"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setFilters(prev => ({ ...prev, tanggalWoFrom: '', tanggalWoTo: '' }))
                  }
                  className={`hidden lg:inline-flex shrink-0 px-2.5 min-h-[44px] rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer border items-center justify-center whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 ${
                    !filters.tanggalWoFrom && !filters.tanggalWoTo
                      ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary)] border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#7135B5]/60'
                      : 'bg-white text-[var(--theme-text-secondary)] border-[var(--theme-primary-border)] hover:bg-[var(--theme-primary-softer)] dark:bg-[#1E1238] dark:text-[#CEC0E8] dark:border-[#4B2C8A]'
                  }`}
                >
                  Semua Tanggal
                </button>
              </div>
              {!woDateValidation.valid && woDateValidation.error && (
                <p className="mt-1 px-0.5 text-[10.5px] font-semibold text-rose-600 dark:text-rose-300">
                  {woDateValidation.error}
                </p>
              )}
            </div>

            <div className="lg:col-span-3 flex items-center">
              <button
                type="button"
                onClick={handleResetFilters}
                disabled={activeFilterCount === 0}
                className="w-full btn-3d-secondary px-3 py-1.5 min-h-[44px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)]/45 dark:focus-visible:ring-[#A380FE]/60 dark:bg-[#2A164E] dark:text-[#EEDBFF] dark:border-[#4B2C8A]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Data Container (auto-scroll target with sticky topbar clearance) */}
      <div
        ref={tableContainerRef}
        data-testid="wo-assigned-table-container"
        className="scroll-mt-20 sm:scroll-mt-24 rounded-[22px] overflow-hidden bg-white/90 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] shadow-[0_14px_36px_-12px_rgba(53,16,94,0.10)] dark:shadow-lg"
      >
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
              Gagal Memuat Data WO Assigned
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
        ) : rows.length === 0 ? (
          <div className="px-4 py-6 text-center space-y-2.5">
            <p className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              {activeFilterCount > 0
                ? 'Tidak ada WO Assigned yang cocok dengan filter.'
                : 'Belum ada Work Order berstatus Assigned.'}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="btn-3d-lilac px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filter</span>
              </button>
            )}
          </div>
        ) : isCompactUI ? (
          /* Mobile Responsive Card View */
          <div className="p-3.5 space-y-3 bg-[var(--theme-surface)]/70 dark:bg-[#160D29]/50">
            {rows.map(row => (
              <article
                key={row.ticket.id}
                onClick={() => onSelectTicket?.(row.ticket)}
                className={`rounded-2xl bg-white dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] p-4 space-y-3 shadow-sm ${
                  onSelectTicket
                    ? 'cursor-pointer hover:border-[var(--theme-primary)]/50 dark:hover:border-[#A380FE]/50 transition-colors'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-[var(--theme-text-primary)] text-white dark:bg-[#35105E] dark:text-[#EEDBFF] inline-block max-w-full truncate">
                      {row.woNumber}
                    </span>
                    <h3 className="font-display text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-1.5 truncate">
                      {row.customerName}
                    </h3>
                    <div className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span>ID Customer: {row.idCustomer}</span>
                      <span>·</span>
                      <span>Tanggal WO: {row.tanggalWo ? formatIndonesianWODate(row.tanggalWo) : '-'}</span>
                      {isTanggalWoTodayWIB(row.tanggalWo, effectiveTodayWIB) && (
                        <span
                          data-testid="wo-tanggal-today-badge"
                          className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-emerald-700/70 leading-none"
                        >
                          TODAY
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0">{renderApprovalCell(row)}</div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11.5px] bg-[#F8F4FE] dark:bg-[#160D29] rounded-xl p-3 border border-[var(--theme-primary-softer)] dark:border-[#35105E]">
                  <div>
                    <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">
                      Contractor
                    </span>
                    <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate block">
                      {row.contractorName}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">
                      Area / Cluster
                    </span>
                    <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate block">
                      {row.area} · {row.cluster}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">
                      Installer / Technician
                    </span>
                    <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate block">
                      {row.installer}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] block">
                      Appointment &amp; Slot
                    </span>
                    <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate block">
                      {row.appointmentDate ? formatIndonesianWODate(row.appointmentDate) : '-'} (
                      {row.slotTime})
                    </span>
                  </div>
                  <div className="col-span-2 pt-1 border-t border-[var(--theme-primary-border)]/70 dark:border-[#35105E] flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                      Status WO
                    </span>
                    <StatusAgentBadge status={row.statusWo} />
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          /* Desktop Table — Strictly 12 Required Columns in Exact Order */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1340px]">
              <thead>
                <tr className="bg-[#F6F1FE] dark:bg-[#160D29] border-b border-[var(--theme-primary-border)] dark:border-[#35105E] text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#DAB9FF]">
                  {COLUMNS.map(col => (
                    <th key={col.key} className="py-3.5 px-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSortToggle(col.key)}
                        className="inline-flex items-center gap-1 hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                      >
                        <span>{col.label}</span>
                        {renderSortIcon(col.key)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-primary-softer)] dark:divide-[#2F1859] text-xs">
                {rows.map(row => (
                  <tr
                    key={row.ticket.id}
                    onClick={() => onSelectTicket?.(row.ticket)}
                    className={`hover:bg-[#F9F5FF] dark:hover:bg-[#241547]/70 transition-colors align-middle ${
                      onSelectTicket ? 'cursor-pointer' : ''
                    }`}
                  >
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <span className="font-mono text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                        {row.woNumber}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                      <div className="inline-flex items-center gap-1.5">
                        <span>{row.tanggalWo ? formatIndonesianWODate(row.tanggalWo) : '-'}</span>
                        {isTanggalWoTodayWIB(row.tanggalWo, effectiveTodayWIB) && (
                          <span
                            data-testid="wo-tanggal-today-badge"
                            className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-emerald-700/70 leading-none"
                          >
                            TODAY
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap font-mono text-[11px] font-semibold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      {row.idCustomer}
                    </td>
                    <td className="py-3 px-3.5 max-w-[190px]">
                      <span
                        className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate block"
                        title={row.customerName}
                      >
                        {row.customerName}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 max-w-[165px]">
                      <span
                        className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate block"
                        title={row.contractorName}
                      >
                        {row.contractorName}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 max-w-[140px]">
                      <span className="text-[var(--theme-text-primary)] dark:text-white truncate block" title={row.area}>
                        {row.area}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 max-w-[140px]">
                      <span
                        className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate block"
                        title={row.cluster}
                      >
                        {row.cluster}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 max-w-[170px]">
                      <span
                        className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate block"
                        title={row.installer}
                      >
                        {row.installer}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap font-semibold text-[var(--theme-text-primary)] dark:text-white">
                      {row.appointmentDate ? formatIndonesianWODate(row.appointmentDate) : '-'}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                      {row.slotTime}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <StatusAgentBadge status={row.statusWo} />
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">{renderApprovalCell(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {serverTotal > 0 && !loadError && (
          <PaginationBar
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={serverTotal}
            pageSize={pageSize}
            pageSizeOptions={[10, 25, 50]}
            onPageChange={setCurrentPage}
            onPageSizeChange={size => {
              setPageSize(size);
              setCurrentPage(1);
            }}
            itemLabel="WO Assigned"
          />
        )}
      </div>
    </div>
  );
};
