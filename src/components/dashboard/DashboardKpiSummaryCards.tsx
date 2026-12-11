import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Filter,
  History,
  Layers,
  MapPin,
  RefreshCw,
  UserCheck,
  Users
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Ticket, WOKpiFilterKey, WOKpiSummary } from '../../types';
import {
  DASHBOARD_TIER1_HEADLINE_KEYS,
  DASHBOARD_TIER2_LIFECYCLE_KEYS,
  DASHBOARD_TIER3_APPROVAL_KEYS,
  KPI_DEFINITIONS,
  KpiTone
} from '../../constants/kpiDefinitions';
import { KPI_ICON_MAP, getKpiToneStyles } from '../common/kpiIconMap';
import {
  computeClientKpiSummary,
  formatKpiMetricPct,
  formatWibTimestampShort,
  getTicketCanonicalApprovalStatus,
  isKpiSummaryMatchedCanonical,
  isTicketVisibleToInstallerToday,
  matchesContractorAndAreaFilterCanonical,
  resolveKpiFreshnessStatus
} from '../../services/woLifecycleService';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { StatusApprovalBadge, StatusBadge } from '../common/Badge';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';
import { AnimatedCount } from '../common/AnimatedCount';
import { KpiFreshnessBadge } from '../common/KpiFreshnessBadge';

interface DashboardKpiSummaryCardsProps {
  onDrillDown: (
    filterKey: WOKpiFilterKey,
    filters?: { contractor?: string; area?: string; installerName?: string }
  ) => void;
  onOpenHistoryReport?: () => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenVerificationDesk?: () => void;
  compact?: boolean;
  defaultPerspective?: 'overview' | 'vendor' | 'area' | 'leader' | 'installer' | 'approval_queue';
  sectionMode?: 'full' | 'operational_and_approval' | 'perspectives_only' | 'unified_compact';
}

interface KpiCardDef {
  key: WOKpiFilterKey;
  label: string;
  shortLabel: string;
  sublabel: string;
  value: number;
  tone: KpiTone;
  icon: React.ComponentType<{ className?: string }>;
  isActionable?: boolean;
}

export const DashboardKpiSummaryCards: React.FC<DashboardKpiSummaryCardsProps> = ({
  onDrillDown,
  onOpenHistoryReport,
  onSelectTicket,
  onOpenVerificationDesk,
  compact = false,
  defaultPerspective = 'overview',
  sectionMode = 'full'
}) => {
  const {
    currentUser,
    tickets,
    scopedTickets,
    todayWIB,
    kpiSummary,
    lastKpiUpdatedAt,
    isKpiLoading,
    isDataLoading,
    kpiError,
    kpiContractorFilter,
    kpiAreaFilter,
    setKpiContractorFilter,
    setKpiAreaFilter,
    refreshKpiSummary,
    contractorsList,
    areasList
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && tickets.length === 0));

  const initialPerspective =
    (sectionMode === 'perspectives_only' || sectionMode === 'unified_compact') && defaultPerspective === 'overview'
      ? 'vendor'
      : defaultPerspective;

  const [perspective, setPerspective] = useState<'overview' | 'vendor' | 'area' | 'leader' | 'installer' | 'approval_queue'>(
    initialPerspective
  );
  const [isApprovalSectionOpen, setIsApprovalSectionOpen] = useState<boolean>(false);
  const [unifiedDetailExpanded, setUnifiedDetailExpanded] = useState<boolean>(true);

  // Interactive table header search/filter/sort state for breakdown tables
  const [vendorSearch, setVendorSearch] = useState('');
  const [vendorSort, setVendorSort] = useState<SortState>({ column: null, direction: null });
  const [areaSearch, setAreaSearch] = useState('');
  const [areaSort, setAreaSort] = useState<SortState>({ column: null, direction: null });
  const [leaderSearch, setLeaderSearch] = useState('');
  const [leaderVendorFilter, setLeaderVendorFilter] = useState('ALL');
  const [leaderSort, setLeaderSort] = useState<SortState>({ column: null, direction: null });
  const [installerSearch, setInstallerSearch] = useState('');
  const [installerVendorFilter, setInstallerVendorFilter] = useState('ALL');
  const [installerAreaFilter, setInstallerAreaFilter] = useState('ALL');
  const [installerSort, setInstallerSort] = useState<SortState>({ column: null, direction: null });

  const isGlobalRole =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'dispatch';

  const isInstaller = currentUser.role === 'installer';

  const isBackendSummaryMatched = isKpiSummaryMatchedCanonical(kpiSummary, {
    dateWIB: todayWIB,
    scopeRole: currentUser.role,
    scopeUserId: currentUser.id,
    scopeContractorId: currentUser.contractorId,
    scopeContractor: currentUser.contractor,
    scopeArea: currentUser.area,
    contractorFilter: kpiContractorFilter,
    areaFilter: kpiAreaFilter
  });

  const freshnessStatus = useMemo(
    () =>
      resolveKpiFreshnessStatus({
        kpiSummary,
        kpiError,
        isMatchedFilter: isBackendSummaryMatched,
        hasLocalTickets: (scopedTickets || []).length > 0
      }),
    [kpiSummary, kpiError, isBackendSummaryMatched, scopedTickets]
  );

  const isKpiHardError = freshnessStatus === 'ERROR';

  // Authoritative backend KPI summary when filters match; instant client mirror otherwise
  const clientFallbackSummary: WOKpiSummary = useMemo(
    () =>
      computeClientKpiSummary(scopedTickets, currentUser, {
        dateWIB: todayWIB,
        contractorFilter: kpiContractorFilter,
        areaFilter: kpiAreaFilter
      }),
    [scopedTickets, currentUser, todayWIB, kpiContractorFilter, kpiAreaFilter]
  );

  const effectiveSummary: WOKpiSummary = useMemo(() => {
    if (isBackendSummaryMatched && kpiSummary) {
      return kpiSummary;
    }

    return clientFallbackSummary;
  }, [isBackendSummaryMatched, kpiSummary, clientFallbackSummary]);

  const c = effectiveSummary.counts;
  const fdc = effectiveSummary.fieldDispatchCounts ?? clientFallbackSummary.fieldDispatchCounts;
  const approvalRateDisplay = c.totalToday > 0 && !isKpiHardError ? c.approvalRatePct : null;
  const completionRateDisplay = c.totalToday > 0 && !isKpiHardError ? c.completionRatePct : null;

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    const list = (effectiveSummary.byVendor || []).filter(v =>
      !q || v.contractorName.toLowerCase().includes(q)
    );
    return sortDataArray(list, vendorSort.column, vendorSort.direction, (row, key) => (row as any)[key]);
  }, [effectiveSummary.byVendor, vendorSearch, vendorSort]);

  const filteredAreas = useMemo(() => {
    const q = areaSearch.trim().toLowerCase();
    const list = (effectiveSummary.byArea || []).filter(a =>
      !q || a.area.toLowerCase().includes(q)
    );
    return sortDataArray(list, areaSort.column, areaSort.direction, (row, key) => {
      if (key === 'progress') return row.checkedInProgress;
      return (row as any)[key];
    });
  }, [effectiveSummary.byArea, areaSearch, areaSort]);

  const leaderVendorOptions = useMemo(
    () =>
      Array.from(new Set((effectiveSummary.byLeader || []).map(l => l.contractorName).filter(Boolean)))
        .sort()
        .map(v => ({ value: v, label: v })),
    [effectiveSummary.byLeader]
  );

  const filteredLeaders = useMemo(() => {
    const q = leaderSearch.trim().toLowerCase();
    const list = (effectiveSummary.byLeader || []).filter(l => {
      if (q && !l.leaderName.toLowerCase().includes(q)) return false;
      if (leaderVendorFilter !== 'ALL' && l.contractorName !== leaderVendorFilter) return false;
      return true;
    });
    return sortDataArray(list, leaderSort.column, leaderSort.direction, (row, key) => (row as any)[key]);
  }, [effectiveSummary.byLeader, leaderSearch, leaderVendorFilter, leaderSort]);

  const installerVendorOptions = useMemo(
    () =>
      Array.from(new Set((effectiveSummary.byInstaller || []).map(i => i.contractorName).filter(Boolean)))
        .sort()
        .map(v => ({ value: v, label: v })),
    [effectiveSummary.byInstaller]
  );

  const installerAreaOptions = useMemo(
    () =>
      Array.from(new Set((effectiveSummary.byInstaller || []).map(i => i.area).filter(Boolean)))
        .sort()
        .map(a => ({ value: a, label: a })),
    [effectiveSummary.byInstaller]
  );

  const filteredInstallers = useMemo(() => {
    const q = installerSearch.trim().toLowerCase();
    const list = (effectiveSummary.byInstaller || []).filter(i => {
      if (q && !i.installerName.toLowerCase().includes(q)) return false;
      if (installerVendorFilter !== 'ALL' && i.contractorName !== installerVendorFilter) return false;
      if (installerAreaFilter !== 'ALL' && i.area !== installerAreaFilter) return false;
      return true;
    });
    return sortDataArray(list, installerSort.column, installerSort.direction, (row, key) => {
      if (key === 'progress') return row.checkedInProgress;
      return (row as any)[key];
    });
  }, [effectiveSummary.byInstaller, installerSearch, installerVendorFilter, installerAreaFilter, installerSort]);

  const valueMap: Record<WOKpiFilterKey, number> = useMemo(
    () => ({
      total_today: c.totalToday,
      unassigned: c.unassigned,
      assigned: c.assigned,
      not_checked_in: c.notCheckedIn,
      checked_in_progress: c.checkedInProgress,
      report_pending: c.reportPending,
      report_complete: c.reportComplete,
      report_reschedule: c.reportReschedule,
      report_cancel: c.reportCancel,
      butuh_approval: c.butuhApproval,
      approved: c.approved,
      approved_done: c.approvedDone,
      approved_pending: c.approvedPending,
      approved_reschedule: c.approvedReschedule,
      approved_cancel: c.approvedCancel,
      revision_rejected: c.revisionRejected,
      revision_unassigned: c.revisionUnassigned ?? (c.revisionRejected + c.unassigned),
      kendala_revisi: c.kendalaRevisi ?? (c.revisionRejected + c.reportPending + c.reportCancel),
      closed: c.closed,
      unmapped_distribution: c.unmappedDistribution,
      field_checkin: fdc.checkIn,
      field_complete: fdc.complete,
      field_requested: fdc.requested,
      field_reschedule: fdc.reschedule,
      field_pending: fdc.pending,
      field_cancel: fdc.cancel
    }),
    [c, fdc]
  );

  const buildCardFromDef = useMemo(() => {
    return (key: WOKpiFilterKey): KpiCardDef => {
      const def = KPI_DEFINITIONS[key];
      const value = valueMap[key] ?? 0;
      let label = def.label;
      let sublabel = def.sublabel;

      if (key === 'total_today') {
        if (isInstaller) label = 'Total WO Saya Hari Ini';
        sublabel = `Appointment ${todayWIB} (WIB)`;
      } else if (key === 'approved') {
        sublabel = `Approval Rate: ${formatKpiMetricPct(approvalRateDisplay, { isError: isKpiHardError })}`;
      } else if (key === 'approved_done') {
        sublabel = `Completion Rate: ${formatKpiMetricPct(completionRateDisplay, { isError: isKpiHardError })} · Closed`;
      }

      const isActionable =
        (key === 'butuh_approval' ||
          key === 'unassigned' ||
          key === 'revision_rejected' ||
          key === 'kendala_revisi') &&
        value > 0;

      return {
        key,
        label,
        shortLabel: def.shortLabel,
        sublabel,
        value,
        tone: def.tone,
        icon: KPI_ICON_MAP[def.icon],
        isActionable
      };
    };
  }, [approvalRateDisplay, completionRateDisplay, isInstaller, todayWIB, valueMap]);

  const tier2LifecycleCards = useMemo(
    () => DASHBOARD_TIER2_LIFECYCLE_KEYS.map(buildCardFromDef),
    [buildCardFromDef]
  );

  const approvalCards = useMemo(
    () => DASHBOARD_TIER3_APPROVAL_KEYS.map(buildCardFromDef),
    [buildCardFromDef]
  );

  const fullModeCards = useMemo(() => {
    const keys: WOKpiFilterKey[] = [
      'total_today',
      ...(isInstaller ? ([] as WOKpiFilterKey[]) : (['unassigned', 'assigned'] as WOKpiFilterKey[])),
      'not_checked_in',
      ...DASHBOARD_TIER2_LIFECYCLE_KEYS,
      ...DASHBOARD_TIER3_APPROVAL_KEYS
    ];
    return keys.map(buildCardFromDef);
  }, [buildCardFromDef, isInstaller]);

  const approvalPreviewQueue = useMemo(() => {
    const source = scopedTickets || tickets || [];
    const seenIds = new Set<string>();
    return source
      .filter(t => {
        if (!t || t.isArchived || t.isDeleted) return false;
        const uniq = String(t.id || t.woNumber || '').trim();
        if (!uniq || seenIds.has(uniq)) return false;
        const matchesDate = isInstaller
          ? isTicketVisibleToInstallerToday(t, todayWIB)
          : getTicketAppointmentDate(t) === todayWIB;
        if (!matchesDate) return false;
        if (!matchesContractorAndAreaFilterCanonical(t, kpiContractorFilter, kpiAreaFilter)) {
          return false;
        }
        if (getTicketCanonicalApprovalStatus(t) !== 'BUTUH APPROVAL') return false;
        seenIds.add(uniq);
        return true;
      })
      .slice()
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      )
      .slice(0, 5);
  }, [scopedTickets, tickets, todayWIB, kpiContractorFilter, kpiAreaFilter, isInstaller]);

  const handleCardClick = (filterKey: WOKpiFilterKey) => {
    onDrillDown(filterKey, {
      contractor: kpiContractorFilter !== 'ALL' ? kpiContractorFilter : undefined,
      area: kpiAreaFilter !== 'ALL' ? kpiAreaFilter : undefined
    });
  };

  const renderKpiCardButton = (card: KpiCardDef) => {
    const Icon = card.icon;
    const toneStyles = getKpiToneStyles(card.tone, Boolean(card.isActionable));
    return (
      <button
        key={card.key}
        type="button"
        aria-label={`${card.label}: ${isKpiHardError ? '—' : card.value} Work Order`}
        onClick={() => handleCardClick(card.key)}
        className={`group min-w-0 text-left rounded-xl p-3.5 transition-all hover:-translate-y-0.5 active:translate-y-0 cursor-pointer border ${toneStyles.cardBorder} ${toneStyles.borderHover} focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] min-h-[104px] flex flex-col justify-between shadow-[0_2px_8px_-3px_rgba(var(--theme-text-rgb),0.06)] dark:shadow-[0_4px_12px_-4px_rgba(0,0,0,0.35)]`}
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white leading-snug">
            {card.label}
          </span>
          <span
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
              card.isActionable
                ? `${toneStyles.iconBg} ${toneStyles.iconText}`
                : 'bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className={`text-2xl font-extrabold tracking-tight font-mono tabular-nums ${toneStyles.valueText}`}>
            <AnimatedCount value={isKpiHardError ? null : card.value} isLoading={showLoadingPlaceholder} />
          </span>
          <span className="text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center">
            Detail <ChevronRight className="w-3 h-3" />
          </span>
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] break-normal">
          {card.sublabel}
        </p>
      </button>
    );
  };

  const renderCompactKpiTile = (card: KpiCardDef) => {
    const Icon = card.icon;
    const toneStyles = getKpiToneStyles(card.tone, Boolean(card.isActionable));
    return (
      <button
        key={card.key}
        type="button"
        title={`${card.label} — ${card.sublabel}`}
        aria-label={`${card.label}: ${isKpiHardError ? '—' : card.value} Work Order`}
        onClick={() => handleCardClick(card.key)}
        className={`group min-w-0 text-left rounded-xl p-3 transition-all hover:-translate-y-0.5 active:translate-y-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] min-h-[88px] flex flex-col justify-between border ${toneStyles.cardBorder} ${toneStyles.borderHover} shadow-[0_2px_8px_-3px_rgba(var(--theme-text-rgb),0.06)] dark:shadow-[0_4px_12px_-4px_rgba(0,0,0,0.35)]`}
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white leading-snug break-normal">
            {card.label}
          </span>
          <span
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
              card.isActionable
                ? `${toneStyles.iconBg} ${toneStyles.iconText}`
                : 'bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
          </span>
        </div>
        <div className="mt-1.5 flex items-baseline justify-between gap-1.5">
          <span className={`text-xl font-extrabold tracking-tight font-mono tabular-nums leading-none ${toneStyles.valueText}`}>
            <AnimatedCount value={isKpiHardError ? null : card.value} isLoading={showLoadingPlaceholder} />
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
        </div>
        <p className="mt-1 text-[11px] leading-snug text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
          {card.sublabel}
        </p>
      </button>
    );
  };

  const renderTier1HeadlineGrid = () => {
    const [totalKey, approvalKey, unassignedKey] = DASHBOARD_TIER1_HEADLINE_KEYS;
    const totalDef = KPI_DEFINITIONS[totalKey];
    const approvalDef = KPI_DEFINITIONS[approvalKey];
    const unassignedDef = KPI_DEFINITIONS[unassignedKey];

    const TotalIcon = KPI_ICON_MAP[totalDef.icon];
    const ApprovalIcon = KPI_ICON_MAP[approvalDef.icon];
    const UnassignedIcon = KPI_ICON_MAP[unassignedDef.icon];

    const assignedPct = c.totalToday > 0 && !isKpiHardError ? Math.round((c.assigned / c.totalToday) * 100) : null;
    const approvalTone = getKpiToneStyles(approvalDef.tone, c.butuhApproval > 0);
    const unassignedTone = getKpiToneStyles(unassignedDef.tone, c.unassigned > 0);

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-4 rounded-full bg-[var(--theme-primary)] dark:bg-[#A380FE]" />
            <h3 className="font-display text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
              Ringkasan Utama Operasional
            </h3>
          </div>
          <span className="text-[11px] font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
            Fokus antrean dan volume harian (WIB {todayWIB})
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Card 1: Total WO Hari Ini */}
          <div className="rounded-2xl p-4 border border-[var(--theme-primary-border)] dark:border-[#5B35B1] bg-white/95 dark:bg-[#241145]/90 shadow-[0_3px_12px_-4px_rgba(var(--theme-text-rgb),0.08)] dark:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.4)] flex flex-col justify-between gap-3">
            <button
              type="button"
              aria-label={`${isInstaller ? 'Total WO Saya Hari Ini' : totalDef.label}: ${isKpiHardError ? '—' : c.totalToday} Work Order`}
              onClick={() => handleCardClick('total_today')}
              className="group text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] rounded-lg"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    {isInstaller ? 'Total WO Saya Hari Ini' : totalDef.label}
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                    Appointment {todayWIB} (WIB)
                  </div>
                </div>
                <span className="w-8 h-8 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                  <TotalIcon className="w-4 h-4" />
                </span>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-3xl font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white font-mono tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : c.totalToday} isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] inline-flex items-center gap-0.5 tabular-nums">
                  Completion {formatKpiMetricPct(completionRateDisplay, { isError: isKpiHardError })} <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>

            <div className="pt-2 border-t border-[var(--theme-border)]/70 dark:border-[#3B1E6D] flex flex-wrap items-center gap-2 text-[11px]">
              {!isInstaller && (
                <button
                  type="button"
                  onClick={() => handleCardClick('assigned')}
                  className="px-2 py-0.5 rounded-md bg-[var(--theme-bg-secondary)] dark:bg-[#190B2E] border border-[var(--theme-border)] dark:border-[#4A258D] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--theme-primary-deep)] dark:hover:text-white font-semibold cursor-pointer tabular-nums"
                >
                  {KPI_DEFINITIONS.assigned.label}: <strong className="font-mono"><AnimatedCount value={isKpiHardError ? null : c.assigned} isLoading={showLoadingPlaceholder} /></strong>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleCardClick('not_checked_in')}
                className="px-2 py-0.5 rounded-md bg-[var(--theme-bg-secondary)] dark:bg-[#190B2E] border border-[var(--theme-border)] dark:border-[#4A258D] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--theme-primary-deep)] dark:hover:text-white font-semibold cursor-pointer tabular-nums"
              >
                {KPI_DEFINITIONS.not_checked_in.label}: <strong className="font-mono"><AnimatedCount value={isKpiHardError ? null : c.notCheckedIn} isLoading={showLoadingPlaceholder} /></strong>
              </button>
            </div>
          </div>

          {/* Card 2: Butuh Approval */}
          <button
            type="button"
            aria-label={`${approvalDef.label}: ${isKpiHardError ? '—' : c.butuhApproval} Work Order`}
            onClick={() => handleCardClick('butuh_approval')}
            className={`group text-left rounded-2xl p-4 border transition-all hover:-translate-y-0.5 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] flex flex-col justify-between gap-3 shadow-[0_3px_12px_-4px_rgba(var(--theme-text-rgb),0.08)] dark:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.4)] ${approvalTone.cardBorder} ${approvalTone.borderHover}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                  {approvalDef.label}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                  {approvalDef.sublabel}
                </div>
              </div>
              <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${approvalTone.iconBg} ${approvalTone.iconText}`}>
                <ApprovalIcon className="w-4 h-4" />
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-3xl font-extrabold tracking-tight font-mono tabular-nums ${approvalTone.valueText}`}>
                <AnimatedCount value={isKpiHardError ? null : c.butuhApproval} isLoading={showLoadingPlaceholder} />
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 ${
                  c.butuhApproval > 0
                    ? approvalTone.badgeCls
                    : 'bg-[#E4F5EC] text-[#1E7A57] border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/60'
                }`}
              >
                {c.butuhApproval > 0 ? 'Perlu Review' : 'Antrean Bersih'}
              </span>
            </div>

            <div className="pt-2 border-t border-[var(--theme-border)]/70 dark:border-[#3B1E6D] flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              <span>Approval Rate: <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white">{formatKpiMetricPct(approvalRateDisplay, { isError: isKpiHardError })}</strong></span>
              <span className="font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] inline-flex items-center">
                Buka <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>

          {/* Card 3: Belum Assign (atau Belum Check-in untuk Installer) */}
          {!isInstaller ? (
            <button
              type="button"
              aria-label={`${unassignedDef.label}: ${isKpiHardError ? '—' : c.unassigned} Work Order`}
              onClick={() => handleCardClick('unassigned')}
              className={`group text-left rounded-2xl p-4 border transition-all hover:-translate-y-0.5 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] flex flex-col justify-between gap-3 shadow-[0_3px_12px_-4px_rgba(var(--theme-text-rgb),0.08)] dark:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.4)] ${unassignedTone.cardBorder} ${unassignedTone.borderHover}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    {unassignedDef.label}
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                    {unassignedDef.sublabel}
                  </div>
                </div>
                <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${unassignedTone.iconBg} ${unassignedTone.iconText}`}>
                  <UnassignedIcon className="w-4 h-4" />
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-3xl font-extrabold tracking-tight font-mono tabular-nums ${unassignedTone.valueText}`}>
                  <AnimatedCount value={isKpiHardError ? null : c.unassigned} isLoading={showLoadingPlaceholder} />
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 ${
                    c.unassigned > 0
                      ? unassignedTone.badgeCls
                      : 'bg-[#E4F5EC] text-[#1E7A57] border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/60'
                  }`}
                >
                  {c.unassigned > 0 ? 'Perlu Assign' : 'Terdisposisi'}
                </span>
              </div>

              <div className="pt-2 border-t border-[var(--theme-border)]/70 dark:border-[#3B1E6D] flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <span>Sudah Assign: <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white">{assignedPct !== null ? `${assignedPct}%` : '—'}</strong></span>
                <span className="font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] inline-flex items-center">
                  Disposisi <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ) : (
            <button
              type="button"
              aria-label={`${KPI_DEFINITIONS.checked_in_progress.label}: ${isKpiHardError ? '—' : c.checkedInProgress} Work Order`}
              onClick={() => handleCardClick('checked_in_progress')}
              className="group text-left rounded-2xl p-4 border border-[var(--theme-primary-border)] dark:border-[#4A258D]/70 bg-white/95 dark:bg-[#241145]/85 transition-all hover:-translate-y-0.5 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    {KPI_DEFINITIONS.checked_in_progress.label}
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                    {KPI_DEFINITIONS.checked_in_progress.sublabel}
                  </div>
                </div>
                <span className="w-8 h-8 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4" />
                </span>
              </div>
              <div className="text-3xl font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white font-mono tabular-nums">
                <AnimatedCount value={isKpiHardError ? null : c.checkedInProgress} isLoading={showLoadingPlaceholder} />
              </div>
              <div className="pt-2 border-t border-[var(--theme-border)]/70 dark:border-[#3B1E6D] flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <span>Selesai Closed: <strong className="font-mono"><AnimatedCount value={isKpiHardError ? null : c.closed} isLoading={showLoadingPlaceholder} /></strong></span>
                <span className="font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] inline-flex items-center">
                  Detail <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderApprovalPreviewPanel = () => (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
        <span>
          Antrean Terbaru {KPI_DEFINITIONS.butuh_approval.label} (<AnimatedCount value={approvalPreviewQueue.length} isLoading={showLoadingPlaceholder} /> dari <AnimatedCount value={c.butuhApproval} isLoading={showLoadingPlaceholder} />)
        </span>
        <span className="font-mono text-[var(--theme-primary)] dark:text-[#D8B4FE]">WIB {todayWIB}</span>
      </div>
      {approvalPreviewQueue.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {approvalPreviewQueue.map(ticket => (
            <div
              key={ticket.id}
              className="p-3 rounded-xl bg-white dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] flex items-center justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-xs font-bold text-[var(--theme-primary)] dark:text-[#D8B4FE]">
                    {ticket.woNumber}
                  </span>
                  <StatusApprovalBadge
                    status={ticket.approvalStatus}
                    dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                    woAgentStatus={ticket.statusWOAgent}
                    reportStatus={ticket.reportStatusLabel}
                  />
                </div>
                <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                  {ticket.customerName}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                  {ticket.installerName || '-'} · {ticket.contactorName || ticket.contractorName || '-'}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onSelectTicket
                    ? onSelectTicket(ticket, 'report')
                    : handleCardClick('butuh_approval')
                }
                className="btn-3d-success px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer whitespace-nowrap"
              >
                Review
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--theme-primary-border)] dark:border-[#4A258D] px-4 py-5 text-center text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
          Tidak ada WO dengan status Butuh Approval pada tanggal operasional {todayWIB}.
        </div>
      )}
    </div>
  );

  const perspectiveTabs = [
    ...(sectionMode === 'full'
      ? [{ id: 'overview', label: `Ringkasan KPI (${fullModeCards.length})`, icon: Layers }]
      : []),
    { id: 'vendor', label: `Perspektif Vendor / Kontraktor (${effectiveSummary.byVendor.length})`, icon: Building2 },
    { id: 'area', label: `Per Area (${effectiveSummary.byArea.length})`, icon: MapPin },
    { id: 'leader', label: `Per Leader (${effectiveSummary.byLeader.length})`, icon: Users },
    { id: 'installer', label: `Per Teknisi (${effectiveSummary.byInstaller.length})`, icon: UserCheck }
  ] as const;

  const unifiedSegmentedTabs = [
    { id: 'vendor', label: `Vendor (${effectiveSummary.byVendor.length})`, icon: Building2 },
    { id: 'area', label: `Area (${effectiveSummary.byArea.length})`, icon: MapPin },
    { id: 'leader', label: `Leader (${effectiveSummary.byLeader.length})`, icon: Users },
    { id: 'installer', label: `Teknisi (${effectiveSummary.byInstaller.length})`, icon: UserCheck },
    { id: 'approval_queue', label: `Antrean Approval (${c.butuhApproval})`, icon: ClipboardCheck }
  ] as const;

  const perspectiveTablesNode = (
    <>
      {/* Perspective: Vendor / Kontraktor Breakdown */}
      {perspective === 'vendor' && (
        <div className="space-y-2.5">
          {sectionMode === 'unified_compact' ? (
            <div className="px-0.5 flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display text-xs sm:text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Ringkasan Operasional Per Vendor / Kontraktor
              </h4>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Klik nama Vendor atau angka untuk drill-down daftar WO.
              </p>
            </div>
          ) : (
            <div className="card-3d-lavender rounded-xl px-4 py-3 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Ringkasan Operasional Per Vendor / Kontraktor
                </h3>
                <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Klik nama Vendor atau angka untuk filter &amp; drill-down daftar WO Vendor tersebut.
                </p>
              </div>
            </div>
          )}

          <ResponsiveDataTable
            data={filteredVendors}
            getRowKey={row => row.contractorName}
            sortKey={vendorSort.column}
            sortDirection={vendorSort.direction}
            onSort={key =>
              setVendorSort(prev => ({
                column: key,
                direction: prev.column === key ? getNextSortDirection(prev.direction) : 'asc'
              }))
            }
            activeFilterCount={(vendorSearch.trim() ? 1 : 0) + (vendorSort.direction ? 1 : 0)}
            onResetFilters={() => {
              setVendorSearch('');
              setVendorSort({ column: null, direction: null });
            }}
            mobileTitle={row => row.contractorName}
            mobileSubtitle={row => `${row.total} Total WO • ${row.closed} Closed`}
            mobileStatus={row =>
              row.unmapped > 0 ? (
                <span className="px-2 py-0.5 rounded bg-[#FFF2D9] dark:bg-orange-950/60 text-[#9D661F] dark:text-orange-300 text-[10px] font-bold">
                  {row.unmapped} Unmapped
                </span>
              ) : null
            }
            getRowActions={row => [
              {
                id: 'all',
                label: `Lihat Semua (${row.total} WO)`,
                tone: 'primary',
                onClick: () => onDrillDown('total_today', { contractor: row.contractorName })
              },
              {
                id: 'unassigned',
                label: `Belum Assign (${row.unassigned})`,
                onClick: () => onDrillDown('unassigned', { contractor: row.contractorName })
              },
              {
                id: 'approval',
                label: `Butuh Approval (${row.butuhApproval})`,
                tone: 'warning',
                onClick: () => onDrillDown('butuh_approval', { contractor: row.contractorName })
              },
              {
                id: 'closed',
                label: `Sudah Closed (${row.closed})`,
                tone: 'success',
                onClick: () => onDrillDown('closed', { contractor: row.contractorName })
              }
            ]}
            emptyState={{
              title: 'Belum ada data Work Order',
              description: `Belum ada data Work Order yang cocok untuk tanggal operasional ${todayWIB}.`
            }}
            columns={
              [
                {
                  key: 'contractorName',
                  label: 'Vendor / Kontraktor',
                  priority: 'hidden_mobile',
                  sortable: true,
                  headerControl: {
                    kind: 'search',
                    value: vendorSearch,
                    onChange: setVendorSearch,
                    placeholder: 'Cari nama vendor...'
                  },
                  tdClassName: 'font-semibold text-[var(--theme-text-primary)] dark:text-white',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('total_today', { contractor: row.contractorName })}
                      className="text-left hover:text-[var(--theme-primary-deep)] dark:hover:text-[#D8B4FE] hover:underline flex items-center gap-2 cursor-pointer"
                    >
                      <span>{row.contractorName}</span>
                      {row.unmapped > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#FFF2D9] dark:bg-orange-950/60 text-[#9D661F] dark:text-orange-300 text-[10px] font-bold">
                          {row.unmapped} Unmapped
                        </span>
                      )}
                    </button>
                  )
                },
                {
                  key: 'total',
                  label: 'Total',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('total_today', { contractor: row.contractorName })}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.total} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'unassigned',
                  label: 'Belum Assign',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('unassigned', { contractor: row.contractorName })}
                      className="hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.unassigned} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'checkedInProgress',
                  label: 'Progress',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('checked_in_progress', { contractor: row.contractorName })}
                      className="text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.checkedInProgress} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'reportPending',
                  label: 'Pending',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('report_pending', { contractor: row.contractorName })}
                      className="text-[#9D661F] dark:text-amber-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.reportPending} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'reportComplete',
                  label: 'Complete',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('report_complete', { contractor: row.contractorName })}
                      className="text-[#218A63] dark:text-emerald-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.reportComplete} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'reportReschedule',
                  label: 'Reschedule',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('report_reschedule', { contractor: row.contractorName })}
                      className="text-[#3E81C6] dark:text-[#38BDF8] font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.reportReschedule} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'reportCancel',
                  label: 'Cancel',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('report_cancel', { contractor: row.contractorName })}
                      className="text-[#9B2C37] dark:text-rose-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.reportCancel} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'butuhApproval',
                  label: 'Butuh Approval',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('butuh_approval', { contractor: row.contractorName })}
                      className="text-[#C88735] dark:text-orange-300 font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.butuhApproval} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'approved',
                  label: 'Approved',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('approved', { contractor: row.contractorName })}
                      className="text-[#218A63] dark:text-emerald-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.approved} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'revisionRejected',
                  label: 'Revisi',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('revision_rejected', { contractor: row.contractorName })}
                      className="text-[#9B2C37] dark:text-rose-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.revisionRejected} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'closed',
                  label: 'Closed',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: row => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('closed', { contractor: row.contractorName })}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={row.closed} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                }
              ] as ResponsiveColumn<(typeof effectiveSummary.byVendor)[number]>[]
            }
          />
        </div>
      )}

      {/* Perspective: Area Breakdown */}
      {perspective === 'area' && (
        <div className="space-y-2.5">
          {sectionMode === 'unified_compact' ? (
            <div className="px-0.5">
              <h4 className="font-display text-xs sm:text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Ringkasan Per Area / Wilayah
              </h4>
            </div>
          ) : (
            <div className="card-3d-lavender rounded-xl px-4 py-3">
              <h3 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Ringkasan Per Area / Wilayah
              </h3>
            </div>
          )}
          <ResponsiveDataTable
            data={filteredAreas}
            getRowKey={a => a.area}
            sortKey={areaSort.column}
            sortDirection={areaSort.direction}
            onSort={key =>
              setAreaSort(prev => ({
                column: key,
                direction: prev.column === key ? getNextSortDirection(prev.direction) : 'asc'
              }))
            }
            activeFilterCount={(areaSearch.trim() ? 1 : 0) + (areaSort.direction ? 1 : 0)}
            onResetFilters={() => {
              setAreaSearch('');
              setAreaSort({ column: null, direction: null });
            }}
            mobileTitle={a => a.area}
            mobileSubtitle={a => `${a.total} Total WO • ${a.closed} Closed`}
            onRowClick={a => onDrillDown('total_today', { area: a.area })}
            emptyState={{
              title: 'Belum ada data area',
              description: `Belum ada data area untuk ${todayWIB}.`
            }}
            columns={
              [
                {
                  key: 'area',
                  label: 'Area',
                  priority: 'hidden_mobile',
                  sortable: true,
                  headerControl: {
                    kind: 'search',
                    value: areaSearch,
                    onChange: setAreaSearch,
                    placeholder: 'Cari nama area...'
                  },
                  render: a => (
                    <button
                      type="button"
                      onClick={() => onDrillDown('total_today', { area: a.area })}
                      className="font-semibold text-[var(--theme-text-primary)] dark:text-white hover:text-[var(--theme-primary-deep)] dark:hover:text-[#D8B4FE] hover:underline cursor-pointer"
                    >
                      {a.area}
                    </button>
                  )
                },
                {
                  key: 'total',
                  label: 'Total',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: a => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('total_today', { area: a.area });
                      }}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={a.total} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'unassigned',
                  label: 'Belum Assign',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: a => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('unassigned', { area: a.area });
                      }}
                      className="hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={a.unassigned} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'progress',
                  label: 'Progress',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: a => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('checked_in_progress', { area: a.area });
                      }}
                      className="text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={a.checkedInProgress} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'butuhApproval',
                  label: 'Butuh Approval',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: a => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('butuh_approval', { area: a.area });
                      }}
                      className="text-[#C88735] dark:text-orange-300 font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={a.butuhApproval} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'approved',
                  label: 'Approved',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: a => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('approved', { area: a.area });
                      }}
                      className="text-[#218A63] dark:text-emerald-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={a.approved} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'closed',
                  label: 'Closed',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: a => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('closed', { area: a.area });
                      }}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={a.closed} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                }
              ] as ResponsiveColumn<(typeof effectiveSummary.byArea)[number]>[]
            }
          />
        </div>
      )}

      {/* Perspective: Leader Breakdown */}
      {perspective === 'leader' && (
        <div className="space-y-2.5">
          {sectionMode === 'unified_compact' ? (
            <div className="px-0.5">
              <h4 className="font-display text-xs sm:text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Distribusi &amp; Beban Kerja Leader
              </h4>
            </div>
          ) : (
            <div className="card-3d-lavender rounded-xl px-4 py-3">
              <h3 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Distribusi &amp; Beban Kerja Leader
              </h3>
            </div>
          )}
          <ResponsiveDataTable
            data={filteredLeaders}
            getRowKey={(l, idx) => `${l.leaderName}_${idx}`}
            sortKey={leaderSort.column}
            sortDirection={leaderSort.direction}
            onSort={key =>
              setLeaderSort(prev => ({
                column: key,
                direction: prev.column === key ? getNextSortDirection(prev.direction) : 'asc'
              }))
            }
            activeFilterCount={(leaderSearch.trim() ? 1 : 0) + (leaderVendorFilter !== 'ALL' ? 1 : 0) + (leaderSort.direction ? 1 : 0)}
            onResetFilters={() => {
              setLeaderSearch('');
              setLeaderVendorFilter('ALL');
              setLeaderSort({ column: null, direction: null });
            }}
            mobileTitle={l => l.leaderName}
            mobileSubtitle={l => l.contractorName}
            onRowClick={l =>
              onDrillDown(
                'total_today',
                l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
              )
            }
            emptyState={{
              title: 'Belum ada data Leader',
              description: `Belum ada data Leader untuk ${todayWIB}.`
            }}
            columns={
              [
                {
                  key: 'leaderName',
                  label: 'Leader',
                  priority: 'hidden_mobile',
                  sortable: true,
                  headerControl: {
                    kind: 'search',
                    value: leaderSearch,
                    onChange: setLeaderSearch,
                    placeholder: 'Cari nama leader...'
                  },
                  tdClassName: 'font-semibold text-[var(--theme-text-primary)] dark:text-white',
                  render: l => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown(
                          'total_today',
                          l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
                        );
                      }}
                      className="font-semibold text-[var(--theme-text-primary)] dark:text-white hover:text-[var(--theme-primary-deep)] dark:hover:text-[#D8B4FE] hover:underline cursor-pointer"
                    >
                      {l.leaderName}
                    </button>
                  )
                },
                {
                  key: 'contractorName',
                  label: 'Vendor',
                  priority: 'hidden_mobile',
                  sortable: true,
                  headerControl: {
                    kind: 'select',
                    value: leaderVendorFilter,
                    defaultValue: 'ALL',
                    allLabel: 'Semua Vendor',
                    options: leaderVendorOptions,
                    onChange: setLeaderVendorFilter
                  },
                  tdClassName: 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]',
                  render: l => l.contractorName
                },
                {
                  key: 'total',
                  label: 'Total',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: l => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown(
                          'total_today',
                          l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
                        );
                      }}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={l.total} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'unassigned',
                  label: 'Belum Assign',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: l => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown(
                          'unassigned',
                          l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
                        );
                      }}
                      className="hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={l.unassigned} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'assigned',
                  label: 'Assigned',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: l => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown(
                          'assigned',
                          l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
                        );
                      }}
                      className="text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={l.assigned} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'checkedInProgress',
                  label: 'Progress',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: l => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown(
                          'checked_in_progress',
                          l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
                        );
                      }}
                      className="text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={l.checkedInProgress} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'butuhApproval',
                  label: 'Butuh Approval',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: l => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown(
                          'butuh_approval',
                          l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
                        );
                      }}
                      className="text-[#C88735] dark:text-orange-300 font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={l.butuhApproval} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'closed',
                  label: 'Closed',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: l => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown(
                          'closed',
                          l.contractorName && l.contractorName !== 'Tanpa Vendor' ? { contractor: l.contractorName } : undefined
                        );
                      }}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={l.closed} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                }
              ] as ResponsiveColumn<(typeof effectiveSummary.byLeader)[number]>[]
            }
          />
        </div>
      )}

      {/* Perspective: Installer Breakdown */}
      {perspective === 'installer' && (
        <div className="space-y-2.5">
          {sectionMode === 'unified_compact' ? (
            <div className="px-0.5">
              <h4 className="font-display text-xs sm:text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Produktivitas &amp; Status Pekerjaan Teknisi
              </h4>
            </div>
          ) : (
            <div className="card-3d-lavender rounded-xl px-4 py-3">
              <h3 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Produktivitas &amp; Status Pekerjaan Teknisi
              </h3>
            </div>
          )}
          <ResponsiveDataTable
            data={filteredInstallers}
            getRowKey={(inst, idx) => `${inst.installerName}_${idx}`}
            sortKey={installerSort.column}
            sortDirection={installerSort.direction}
            onSort={key =>
              setInstallerSort(prev => ({
                column: key,
                direction: prev.column === key ? getNextSortDirection(prev.direction) : 'asc'
              }))
            }
            activeFilterCount={
              (installerSearch.trim() ? 1 : 0) +
              (installerVendorFilter !== 'ALL' ? 1 : 0) +
              (installerAreaFilter !== 'ALL' ? 1 : 0) +
              (installerSort.direction ? 1 : 0)
            }
            onResetFilters={() => {
              setInstallerSearch('');
              setInstallerVendorFilter('ALL');
              setInstallerAreaFilter('ALL');
              setInstallerSort({ column: null, direction: null });
            }}
            mobileTitle={inst => inst.installerName}
            mobileSubtitle={inst => `${inst.contractorName} • ${inst.area}`}
            mobileStatus={inst => <StatusBadge status={inst.closed > 0 ? 'CLOSED' : 'PROGRESS'} size="xs" />}
            onRowClick={inst =>
              onDrillDown('assigned', {
                contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                installerName: inst.installerName
              })
            }
            emptyState={{
              title: 'Belum ada teknisi yang di-assign',
              description: `Belum ada teknisi yang di-assign untuk ${todayWIB}.`
            }}
            columns={
              [
                {
                  key: 'installerName',
                  label: 'Teknisi / Installer',
                  priority: 'hidden_mobile',
                  sortable: true,
                  headerControl: {
                    kind: 'search',
                    value: installerSearch,
                    onChange: setInstallerSearch,
                    placeholder: 'Cari nama teknisi...'
                  },
                  tdClassName: 'font-semibold text-[var(--theme-text-primary)] dark:text-white',
                  render: inst => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('assigned', {
                          contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                          area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                          installerName: inst.installerName
                        });
                      }}
                      className="font-semibold text-[var(--theme-text-primary)] dark:text-white hover:text-[var(--theme-primary-deep)] dark:hover:text-[#D8B4FE] hover:underline cursor-pointer"
                    >
                      {inst.installerName}
                    </button>
                  )
                },
                {
                  key: 'contractorName',
                  label: 'Vendor',
                  priority: 'secondary',
                  sortable: true,
                  headerControl: {
                    kind: 'select',
                    value: installerVendorFilter,
                    defaultValue: 'ALL',
                    allLabel: 'Semua Vendor',
                    options: installerVendorOptions,
                    onChange: setInstallerVendorFilter
                  },
                  tdClassName: 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]',
                  render: inst => inst.contractorName
                },
                {
                  key: 'area',
                  label: 'Area',
                  priority: 'secondary',
                  sortable: true,
                  headerControl: {
                    kind: 'select',
                    value: installerAreaFilter,
                    defaultValue: 'ALL',
                    allLabel: 'Semua Area',
                    options: installerAreaOptions,
                    onChange: setInstallerAreaFilter
                  },
                  tdClassName: 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]',
                  render: inst => inst.area
                },
                {
                  key: 'total',
                  label: 'Total WO',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: inst => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('assigned', {
                          contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                          area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                          installerName: inst.installerName
                        });
                      }}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={inst.total} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'progress',
                  label: 'Progress',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: inst => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('checked_in_progress', {
                          contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                          area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                          installerName: inst.installerName
                        });
                      }}
                      className="text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={inst.checkedInProgress} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'butuhApproval',
                  label: 'Butuh Approval',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: inst => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('butuh_approval', {
                          contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                          area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                          installerName: inst.installerName
                        });
                      }}
                      className="text-[#C88735] dark:text-orange-300 font-bold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={inst.butuhApproval} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'approved',
                  label: 'Approved',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: inst => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('approved', {
                          contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                          area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                          installerName: inst.installerName
                        });
                      }}
                      className="text-[#218A63] dark:text-emerald-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={inst.approved} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'revisionRejected',
                  label: 'Revisi',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'secondary',
                  render: inst => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('revision_rejected', {
                          contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                          area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                          installerName: inst.installerName
                        });
                      }}
                      className="text-[#9B2C37] dark:text-rose-300 font-semibold hover:underline cursor-pointer"
                    >
                      <AnimatedCount value={inst.revisionRejected} isLoading={showLoadingPlaceholder} />
                    </button>
                  )
                },
                {
                  key: 'closed',
                  label: 'Closed',
                  align: 'right',
                  numeric: true,
                  sortable: true,
                  priority: 'primary',
                  render: inst => (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDrillDown('closed', {
                          contractor: inst.contractorName && inst.contractorName !== 'Tanpa Vendor' ? inst.contractorName : undefined,
                          area: inst.area && inst.area !== 'Tanpa Area' ? inst.area : undefined,
                          installerName: inst.installerName
                        });
                      }}
                      className="inline-flex items-center gap-1.5 hover:underline cursor-pointer"
                    >
                      <StatusBadge status={inst.closed > 0 ? 'CLOSED' : 'PROGRESS'} size="xs" />
                      <strong><AnimatedCount value={inst.closed} isLoading={showLoadingPlaceholder} /></strong>
                    </button>
                  )
                }
              ] as ResponsiveColumn<(typeof effectiveSummary.byInstaller)[number]>[]
            }
          />
        </div>
      )}
    </>
  );

  return (
    <section aria-label="WO Lifecycle KPI Summary" className="space-y-4">
      {sectionMode !== 'perspectives_only' && (
        <>
          {/* Position 1: KPI Monitoring Section Header & Filters */}
          <div data-testid="dashboard-monitoring-operational" className="space-y-3.5">
            {sectionMode === 'unified_compact' ? (
              <div className="card-3d-lavender rounded-2xl px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-sm sm:text-base font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
                        Monitoring Status Operasional
                      </h2>
                      <KpiFreshnessBadge
                        status={freshnessStatus}
                        lastUpdatedAt={lastKpiUpdatedAt}
                        errorMessage={kpiError}
                      />
                      <span className="px-2 py-0.5 rounded bg-[#E4F5EC] dark:bg-emerald-500/20 text-[#1E7A57] dark:text-emerald-200 border border-[#B7E4CC] dark:border-transparent font-mono text-[11px] font-bold tabular-nums">
                        Approval: <AnimatedCount value={approvalRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} /> · {KPI_DEFINITIONS.report_complete.shortLabel}: <AnimatedCount value={completionRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} />
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isGlobalRole ? (
                    <>
                      <div className="relative w-full sm:w-auto max-w-full min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Vendor Kontraktor"
                          value={kpiContractorFilter}
                          onChange={(e) => setKpiContractorFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[40px] sm:min-h-[36px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29]/90 border border-[var(--theme-border)] dark:border-[#5B35B1] text-xs font-medium text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-secondary)]/40 dark:focus:ring-[#D8B4FE]/50"
                        >
                          <option value="ALL">Semua Vendor / Kontraktor</option>
                          {contractorsList.map(vendor => (
                            <option key={vendor} value={vendor}>
                              {vendor}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="relative w-full sm:w-auto max-w-full min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-[#2E7D8B] dark:text-[#D8B4FE] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Area"
                          value={kpiAreaFilter}
                          onChange={(e) => setKpiAreaFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[40px] sm:min-h-[36px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29]/90 border border-[var(--theme-border)] dark:border-[#5B35B1] text-xs font-medium text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-secondary)]/40 dark:focus:ring-[#D8B4FE]/50"
                        >
                          <option value="ALL">Semua Area</option>
                          {areasList.map(area => (
                            <option key={area} value={area}>
                              {area}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  ) : (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[36px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29]/90 border border-[var(--theme-border)] dark:border-[#5B35B1] text-xs text-[var(--theme-text-secondary)] dark:text-[#E9D5FF]">
                      <Filter className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                      <span>
                        Scope:{' '}
                        <strong className="text-[var(--theme-text-primary)] dark:text-white">
                          {currentUser.contractor || 'Semua Vendor'} {currentUser.area ? `· ${currentUser.area}` : ''}
                        </strong>
                      </span>
                    </div>
                  )}

                  {onOpenHistoryReport && (
                    <button
                      type="button"
                      onClick={onOpenHistoryReport}
                      className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-[36px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History Progress</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => refreshKpiSummary()}
                    disabled={isKpiLoading}
                    aria-label="Muat ulang KPI"
                    className="btn-3d-lilac inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-[36px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isKpiLoading && !kpiSummary ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
            ) : (
            <div
              className="rounded-2xl bg-gradient-to-br from-white/95 via-[var(--theme-bg)]/92 to-[var(--theme-primary-soft)]/88 text-[var(--theme-text-primary)] p-4 sm:p-5 border-[var(--theme-border-strong)] dark:from-[#240C45] dark:via-[#35105E] dark:to-[#1A0933] dark:text-white border dark:border-[#7135B5]/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.96),0_4px_0_var(--theme-border),0_14px_28px_-10px_rgba(var(--theme-text-rgb),0.10)] dark:shadow-[0_6px_0_#130626,0_14px_28px_-8px_rgba(36,12,69,0.45)]"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10.5px] font-bold bg-[var(--theme-primary-soft)] dark:bg-[#7135B5] text-[var(--theme-primary-deep)] dark:text-white border border-[var(--theme-border)] dark:border-white/15">
                      <Activity className="w-3.5 h-3.5" />
                      <span>WO Lifecycle KPI</span>
                    </span>
                    <KpiFreshnessBadge
                      status={freshnessStatus}
                      lastUpdatedAt={lastKpiUpdatedAt}
                      errorMessage={kpiError}
                    />
                    <span className="text-xs font-mono font-semibold tabular-nums text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                      WIB: {todayWIB}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#E4F5EC] dark:bg-emerald-500/20 text-[#218A63] dark:text-emerald-300 border border-[#B7E4CC] dark:border-transparent font-mono text-[10.5px] font-bold tabular-nums">
                      Approval: <AnimatedCount value={approvalRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} /> · Done: <AnimatedCount value={completionRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} />
                    </span>
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
                    Monitoring Status Operasional
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Vendor & Area Filters */}
                  {isGlobalRole ? (
                    <>
                      <div className="relative w-full sm:w-auto max-w-full min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Vendor Kontraktor"
                          value={kpiContractorFilter}
                          onChange={(e) => setKpiContractorFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[42px] sm:min-h-[38px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29]/90 border border-[var(--theme-border)] dark:border-[#5B35B1] text-xs font-medium text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-secondary)]/40 dark:focus:ring-[#D8B4FE]/50"
                        >
                          <option value="ALL">Semua Vendor / Kontraktor</option>
                          {contractorsList.map(vendor => (
                            <option key={vendor} value={vendor}>
                              {vendor}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="relative w-full sm:w-auto max-w-full min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-[#2E7D8B] dark:text-[#D8B4FE] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Area"
                          value={kpiAreaFilter}
                          onChange={(e) => setKpiAreaFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[42px] sm:min-h-[38px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29]/90 border border-[var(--theme-border)] dark:border-[#5B35B1] text-xs font-medium text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-secondary)]/40 dark:focus:ring-[#D8B4FE]/50"
                        >
                          <option value="ALL">Semua Area</option>
                          {areasList.map(area => (
                            <option key={area} value={area}>
                              {area}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  ) : (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[38px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29]/90 border border-[var(--theme-border)] dark:border-[#5B35B1] text-xs text-[var(--theme-text-secondary)] dark:text-[#E9D5FF]">
                      <Filter className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                      <span>
                        Scope:{' '}
                        <strong className="text-[var(--theme-text-primary)] dark:text-white">
                          {currentUser.contractor || 'Semua Vendor'} {currentUser.area ? `· ${currentUser.area}` : ''}
                        </strong>
                      </span>
                    </div>
                  )}

                  {onOpenHistoryReport && (
                    <button
                      type="button"
                      onClick={onOpenHistoryReport}
                      className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] sm:min-h-[38px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History Progress</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => refreshKpiSummary()}
                    disabled={isKpiLoading}
                    className="btn-3d-lilac inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] sm:min-h-[38px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isKpiLoading && !kpiSummary ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Perspective Tabs (only shown inline in full mode) */}
              {sectionMode === 'full' && !isInstaller && !compact && (
                <div className="mt-4 pt-3 border-t border-[var(--theme-border)] dark:border-white/10 flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {perspectiveTabs.map(tab => {
                    const Icon = tab.icon;
                    const active = perspective === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPerspective(tab.id as any)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'btn-3d-primary text-white'
                            : 'bg-white/85 dark:bg-white/10 text-[var(--theme-text-secondary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-white/18 hover:text-[var(--theme-primary-deep)] dark:hover:text-white border border-[var(--theme-border)] dark:border-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* Error / Stale KPI State Banner */}
            {kpiError && (
              <div className="rounded-xl bg-[#FCE9EB] dark:bg-rose-950/40 border border-[#F3C5CA] dark:border-rose-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9B2C37] dark:text-rose-200">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="break-words">
                    {freshnessStatus === 'STALE'
                      ? `Pembaruan KPI terbaru gagal (${kpiError}). Menampilkan snapshot terakhir pukul ${formatWibTimestampShort(lastKpiUpdatedAt)} (STALE).`
                      : freshnessStatus === 'ESTIMASI'
                      ? `Sinkronisasi KPI backend tertunda (${kpiError}). Menampilkan angka estimasi dari data lokal sinkron.`
                      : `Data KPI gagal dimuat (${kpiError}). Silakan coba lagi.`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => refreshKpiSummary()}
                  className="btn-3d-secondary px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                >
                  Coba Lagi
                </button>
              </div>
            )}

            {/* Unmapped Distribution Alert Banner (Dispatch & Super Admin) */}
            {isGlobalRole && c.unmappedDistribution > 0 && (
              <button
                type="button"
                onClick={() => handleCardClick('unmapped_distribution')}
                className="w-full text-left rounded-xl bg-[#FFF2D9] dark:bg-orange-950/40 border border-[#F2CF95] dark:border-orange-800 px-4 py-3 flex items-center justify-between gap-3 hover:brightness-[0.98] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#C88735]/15 text-[#9D661F] dark:text-orange-300 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#9D661F] dark:text-orange-200">
                      <AnimatedCount value={c.unmappedDistribution} isLoading={showLoadingPlaceholder} /> Work Order Belum Terdistribusi ke Leader
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#9D661F] dark:text-orange-300 shrink-0">
                  Lihat Antrean <ChevronRight className="w-4 h-4" />
                </span>
              </button>
            )}

            {/* Operational Status KPI Cards Grid (when operational_and_approval mode) */}
            {sectionMode === 'operational_and_approval' && (
              <div className="space-y-4">
                {renderTier1HeadlineGrid()}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-1.5 h-4 rounded-full bg-[#2E7D8B] dark:bg-[#DAB9FF]" />
                    <h3 className="font-display text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                      Alur Eksekusi &amp; Laporan Teknisi
                    </h3>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {tier2LifecycleCards.map(renderKpiCardButton)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Unified Compact KPI Group + Segmented Perspectives (super_admin & dispatch) */}
          {sectionMode === 'unified_compact' && (
            <div
              data-testid="dashboard-unified-kpi-group"
              className="rounded-2xl border border-[var(--theme-primary-border)] dark:border-[#5B35B1] bg-[var(--theme-surface)] dark:bg-[#190B2E]/95 shadow-[0_4px_18px_-6px_rgba(var(--theme-text-rgb),0.08)] dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.45)] p-3.5 sm:p-4 space-y-4"
            >
              {/* Tier 1: Headline (3 Large Cards) */}
              {renderTier1HeadlineGrid()}

              {/* Tier 2: Operational Lifecycle (Medium, max 5 cols) */}
              <div className="pt-3 border-t border-[var(--theme-primary-border)] dark:border-[#35105E] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-1.5 h-4 rounded-full bg-[#2E7D8B] dark:bg-[#DAB9FF]" />
                    <h3 className="font-display text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                      Alur Eksekusi &amp; Laporan Teknisi
                    </h3>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    Status lapangan aktif sebelum finalisasi Dispatch
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  {tier2LifecycleCards.map(renderCompactKpiTile)}
                </div>
              </div>

              {/* Tier 3: Approval & Verification QC (8 Cards, Collapsible & Closed by Default) */}
              <div
                data-testid="dashboard-approval-work-order"
                className="pt-3 border-t border-[var(--theme-primary-border)] dark:border-[#35105E] space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-1.5 h-4 rounded-full bg-[#A380FE] dark:bg-[#D8B4FE]" />
                    <h3 className="font-display text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                      Approval Work Order
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border ${
                        c.butuhApproval > 0
                          ? 'bg-[#FFF2D9] text-[#8A5616] border-[#F2CF95] dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700/70'
                          : 'bg-[#E4F5EC] text-[#1E7A57] border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/60'
                      }`}
                    >
                      <AnimatedCount value={c.butuhApproval} isLoading={showLoadingPlaceholder} /> {KPI_DEFINITIONS.butuh_approval.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCardClick('butuh_approval')}
                      className="btn-3d-lilac px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>Lihat Semua Antrean</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                    {onOpenVerificationDesk && (
                      <button
                        type="button"
                        onClick={onOpenVerificationDesk}
                        className="btn-3d-primary px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>Buka Antrean Verifikasi QC</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-expanded={isApprovalSectionOpen}
                      onClick={() => setIsApprovalSectionOpen(prev => !prev)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--theme-primary-border)] dark:border-[#5B35B1] bg-white dark:bg-[#241145] text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap hover:bg-[var(--theme-primary-soft)] dark:hover:bg-[#2E1459]"
                    >
                      <span>{isApprovalSectionOpen ? 'Tutup Rincian' : `Tampilkan Rincian (${approvalCards.length})`}</span>
                      {isApprovalSectionOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {isApprovalSectionOpen && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    {approvalCards.map(renderCompactKpiTile)}
                  </div>
                )}
              </div>

              {/* Integrated Segmented Control for Vendor / Area / Leader / Teknisi / Antrean Approval */}
              <div className="pt-3 border-t border-[var(--theme-primary-border)] dark:border-[#35105E] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {unifiedSegmentedTabs.map(tab => {
                      const Icon = tab.icon;
                      const active = perspective === tab.id && unifiedDetailExpanded;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            if (perspective === tab.id && unifiedDetailExpanded) {
                              setUnifiedDetailExpanded(false);
                            } else {
                              setPerspective(tab.id as any);
                              setUnifiedDetailExpanded(true);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[var(--theme-primary)] text-white shadow-[0_2px_0_#4c1d95] dark:bg-[#7135B5] dark:text-white'
                              : 'bg-[var(--theme-primary-soft)]/80 dark:bg-white/10 text-[var(--theme-text-primary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-soft)] dark:hover:bg-white/18 border border-[var(--theme-primary-border)] dark:border-white/10'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setUnifiedDetailExpanded(prev => !prev)}
                    className="self-start sm:self-auto text-[11px] font-bold text-[var(--theme-primary)] dark:text-[#D8B4FE] hover:underline cursor-pointer whitespace-nowrap px-1"
                  >
                    {unifiedDetailExpanded ? 'Ringkas Tabel' : 'Tampilkan Detail'}
                  </button>
                </div>

                {unifiedDetailExpanded && (
                  perspective === 'approval_queue'
                    ? renderApprovalPreviewPanel()
                    : perspectiveTablesNode
                )}
              </div>
            </div>
          )}

          {/* Position 2: Approval Work Order (operational_and_approval mode, Collapsible Closed by Default) */}
          {sectionMode === 'operational_and_approval' && (
            <div
              data-testid="dashboard-approval-work-order"
              className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-4 border border-[var(--theme-border)] dark:border-[#5B35B1]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#FFF2D9] dark:bg-amber-950/60 border border-[#F2CF95] dark:border-amber-800 text-[#9D661F] dark:text-amber-300 flex items-center justify-center shrink-0">
                    <ClipboardCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
                        Approval Work Order
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border ${
                          c.butuhApproval > 0
                            ? 'bg-[#FFF2D9] text-[#8A5616] border-[#F2CF95] dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800'
                            : 'bg-[#E4F5EC] text-[#1E7A57] border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                        }`}
                      >
                        <AnimatedCount value={c.butuhApproval} isLoading={showLoadingPlaceholder} /> {KPI_DEFINITIONS.butuh_approval.label}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCardClick('butuh_approval')}
                    className="btn-3d-lilac px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>Lihat Semua Antrean</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  {onOpenVerificationDesk && (
                    <button
                      type="button"
                      onClick={onOpenVerificationDesk}
                      className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>Buka Antrean Verifikasi QC</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-expanded={isApprovalSectionOpen}
                    onClick={() => setIsApprovalSectionOpen(prev => !prev)}
                    className="px-3 py-2 rounded-xl border border-[var(--theme-primary-border)] dark:border-[#5B35B1] bg-white dark:bg-[#241145] text-xs font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isApprovalSectionOpen ? 'Tutup Rincian' : `Tampilkan Rincian (${approvalCards.length})`}</span>
                    {isApprovalSectionOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {isApprovalSectionOpen && (
                <div className="pt-3 border-t border-[var(--theme-border)] dark:border-[#35105E] grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {approvalCards.map(renderKpiCardButton)}
                </div>
              )}

              {approvalPreviewQueue.length > 0 && (
                <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                  {renderApprovalPreviewPanel()}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Perspective Switcher Bar (perspectives_only mode) */}
      {sectionMode === 'perspectives_only' && !isInstaller && !compact && (
        <div className="card-3d-lavender rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
            Breakdown Operasional Berdasarkan Dimensi
          </div>
          <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {perspectiveTabs.map(tab => {
              const Icon = tab.icon;
              const active = perspective === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPerspective(tab.id as any)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'btn-3d-primary text-white'
                      : 'bg-white/85 dark:bg-white/10 text-[var(--theme-text-secondary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-white/18 hover:text-[var(--theme-primary-deep)] dark:hover:text-white border border-[var(--theme-border)] dark:border-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Perspective: 3-Tier KPI Summary Cards (full mode) */}
      {sectionMode === 'full' && perspective === 'overview' && (
        <div className="space-y-4">
          {renderTier1HeadlineGrid()}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-4 rounded-full bg-[#2E7D8B] dark:bg-[#DAB9FF]" />
              <h3 className="font-display text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                Alur Eksekusi &amp; Laporan Teknisi
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {tier2LifecycleCards.map(renderKpiCardButton)}
            </div>
          </div>
          <div
            data-testid="dashboard-approval-work-order"
            className="card-3d-lavender rounded-2xl p-4 space-y-3 border border-[var(--theme-border)] dark:border-[#5B35B1]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-4 rounded-full bg-[#A380FE] dark:bg-[#D8B4FE]" />
                <h3 className="font-display text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                  Approval Work Order
                </h3>
              </div>
              <button
                type="button"
                aria-expanded={isApprovalSectionOpen}
                onClick={() => setIsApprovalSectionOpen(prev => !prev)}
                className="px-3 py-1.5 rounded-xl border border-[var(--theme-primary-border)] dark:border-[#5B35B1] bg-white dark:bg-[#241145] text-xs font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>{isApprovalSectionOpen ? 'Tutup Rincian' : `Tampilkan Rincian (${approvalCards.length})`}</span>
                {isApprovalSectionOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
            {isApprovalSectionOpen && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {approvalCards.map(renderKpiCardButton)}
              </div>
            )}
          </div>
        </div>
      )}

      {sectionMode !== 'unified_compact' && perspectiveTablesNode}
    </section>
  );
};
