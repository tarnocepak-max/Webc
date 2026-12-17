import React, { useMemo, useRef, useState } from 'react';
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
  KpiTone,
  StatusFamily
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
import { KpiCard, mapKpiToneToCardTone } from '../common/KpiCard';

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
  hideErrorBanner?: boolean;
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
  family: StatusFamily;
}

export const DashboardKpiSummaryCards: React.FC<DashboardKpiSummaryCardsProps> = ({
  onDrillDown,
  onOpenHistoryReport,
  onSelectTicket,
  onOpenVerificationDesk,
  compact = false,
  defaultPerspective = 'overview',
  sectionMode = 'full',
  hideErrorBanner = false
}) => {
  const {
    currentUser,
    scopedTickets,
    todayWIB,
    kpiSummary,
    lastKpiUpdatedAt,
    isKpiLoading,
    isDataLoading,
    kpiError,
    kpiContractorFilter,
    kpiAreaFilter,
    activeKpiDrilldown,
    setKpiContractorFilter,
    setKpiAreaFilter,
    refreshKpiSummary,
    contractorsList,
    areasList
  } = useApp();

  const lastDrillRef = useRef<{ key: WOKpiFilterKey; ts: number } | null>(null);

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));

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
        hasLocalTickets: (scopedTickets || []).length > 0,
        isRefreshing: Boolean(isKpiLoading)
      }),
    [kpiSummary, kpiError, isBackendSummaryMatched, scopedTickets, isKpiLoading]
  );

  const isKpiHardError = freshnessStatus === 'ERROR';
  const activeFilterKey = !isKpiHardError ? activeKpiDrilldown?.filterKey : undefined;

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
        !isKpiHardError &&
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
        isActionable,
        family: def.family || 'work'
      };
    };
  }, [approvalRateDisplay, completionRateDisplay, isInstaller, isKpiHardError, todayWIB, valueMap]);

  const tier2LifecycleCards = useMemo(
    () => DASHBOARD_TIER2_LIFECYCLE_KEYS.map(buildCardFromDef),
    [buildCardFromDef]
  );

  const tier2WorkCards = useMemo(
    () => tier2LifecycleCards.filter(card => card.family === 'work'),
    [tier2LifecycleCards]
  );

  const tier2ReportCards = useMemo(
    () => tier2LifecycleCards.filter(card => card.family === 'report'),
    [tier2LifecycleCards]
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
    const source = scopedTickets || [];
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
  }, [scopedTickets, todayWIB, kpiContractorFilter, kpiAreaFilter, isInstaller]);

  const handleCardClick = (filterKey: WOKpiFilterKey) => {
    const now = Date.now();
    if (
      lastDrillRef.current &&
      lastDrillRef.current.key === filterKey &&
      now - lastDrillRef.current.ts < 300
    ) {
      return;
    }
    lastDrillRef.current = { key: filterKey, ts: now };
    onDrillDown(filterKey, {
      contractor: kpiContractorFilter !== 'ALL' ? kpiContractorFilter : undefined,
      area: kpiAreaFilter !== 'ALL' ? kpiAreaFilter : undefined
    });
  };

  const renderKpiCardButton = (card: KpiCardDef) => {
    const Icon = card.icon;
    const toneStyles = getKpiToneStyles(card.tone, Boolean(card.isActionable), card.family);
    const cardTone = mapKpiToneToCardTone(card.tone, Boolean(card.isActionable));
    const useStatusContext =
      cardTone === 'danger' ||
      cardTone === 'success' ||
      Boolean(card.isActionable);
    const actionableClass = card.isActionable
      ? cardTone === 'danger'
        ? 'mj-stitch-kpi-card--action-danger'
        : 'mj-stitch-kpi-card--action-warn'
      : undefined;

    return (
      <KpiCard
        key={card.key}
        title={card.label}
        value={<AnimatedCount value={isKpiHardError ? null : card.value} isLoading={showLoadingPlaceholder} />}
        context={card.sublabel}
        icon={Icon}
        tone={cardTone}
        contextTone={useStatusContext ? 'status' : 'secondary'}
        valueTone={cardTone === 'danger' && card.value > 0 && !isKpiHardError ? 'status' : 'primary'}
        kpiFamily={card.family}
        familyTag={
          toneStyles.cornerTag ? (
            <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider leading-none ${toneStyles.cornerTagCls}`}>
              {toneStyles.cornerTag}
            </span>
          ) : undefined
        }
        size="default"
        interactive
        selectable
        selectionMode="navigation"
        selected={activeFilterKey === card.key}
        isLoading={showLoadingPlaceholder}
        className={actionableClass}
        ariaLabel={`${card.label}: ${isKpiHardError ? '—' : card.value} Work Order`}
        onClick={() => handleCardClick(card.key)}
      />
    );
  };

  const renderCompactKpiTile = (card: KpiCardDef) => {
    const Icon = card.icon;
    const toneStyles = getKpiToneStyles(card.tone, Boolean(card.isActionable), card.family);
    const cardTone = mapKpiToneToCardTone(card.tone, Boolean(card.isActionable));
    const useStatusContext =
      cardTone === 'danger' ||
      cardTone === 'success' ||
      Boolean(card.isActionable);
    const actionableClass = card.isActionable
      ? cardTone === 'danger'
        ? 'mj-stitch-kpi-card--action-danger'
        : 'mj-stitch-kpi-card--action-warn'
      : undefined;

    return (
      <KpiCard
        key={card.key}
        title={card.label}
        value={<AnimatedCount value={isKpiHardError ? null : card.value} isLoading={showLoadingPlaceholder} />}
        context={card.sublabel}
        icon={Icon}
        tone={cardTone}
        contextTone={useStatusContext ? 'status' : 'secondary'}
        valueTone={cardTone === 'danger' && card.value > 0 && !isKpiHardError ? 'status' : 'primary'}
        kpiFamily={card.family}
        familyTag={
          toneStyles.cornerTag ? (
            <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider leading-none ${toneStyles.cornerTagCls}`}>
              {toneStyles.cornerTag}
            </span>
          ) : undefined
        }
        size="compact"
        interactive
        selectable
        selectionMode="navigation"
        selected={activeFilterKey === card.key}
        isLoading={showLoadingPlaceholder}
        className={actionableClass}
        ariaLabel={`${card.label}: ${isKpiHardError ? '—' : card.value} Work Order`}
        onClick={() => handleCardClick(card.key)}
      />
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
    const approvalTone = getKpiToneStyles(approvalDef.tone, !isKpiHardError && c.butuhApproval > 0, approvalDef.family || 'verification');
    const unassignedTone = getKpiToneStyles(unassignedDef.tone, !isKpiHardError && c.unassigned > 0, unassignedDef.family || 'work');

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-1 h-3.5 rounded-full bg-[var(--mj-primary-interactive)]" />
            <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
              Ringkasan Utama Operasional
            </h3>
          </div>
          <span className="mj-body-sm text-[var(--mj-text-secondary)]">
            Fokus antrean dan volume harian (WIB {todayWIB})
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
          {/* Card 1: Total WO Hari Ini */}
          <KpiCard
            renderAs="div"
            title={isInstaller ? 'Total WO Saya Hari Ini' : totalDef.label}
            value={<AnimatedCount value={isKpiHardError ? null : c.totalToday} isLoading={showLoadingPlaceholder} />}
            valueSuffix={
              <span className="mj-label-sm text-[var(--mj-stitch-ok-fg)] tabular-nums">
                Completion {formatKpiMetricPct(completionRateDisplay, { isError: isKpiHardError })}
              </span>
            }
            context={`Appointment ${todayWIB} (WIB)`}
            icon={TotalIcon}
            tone="brand"
            kpiFamily="work"
            interactive
            selectable
            selectionMode="navigation"
            selected={activeFilterKey === 'total_today'}
            isLoading={showLoadingPlaceholder}
            ariaLabel={`${isInstaller ? 'Total WO Saya Hari Ini' : totalDef.label}: ${isKpiHardError ? '—' : c.totalToday} Work Order`}
            onClick={() => handleCardClick('total_today')}
            footerSlot={
              <div className="pt-2 mt-0.5 border-t border-[var(--mj-border-card)] flex flex-wrap items-center gap-1.5 text-[11px]">
                {!isInstaller && (
                  <button
                    type="button"
                    aria-current={activeFilterKey === 'assigned' ? 'location' : undefined}
                    onClick={e => {
                      e.stopPropagation();
                      handleCardClick('assigned');
                    }}
                    className={`px-2 py-0.5 min-h-[28px] rounded-lg font-medium transition-all cursor-pointer tabular-nums inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                      activeFilterKey === 'assigned'
                        ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] text-[var(--mj-on-surface-selected)] font-semibold'
                        : 'bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] text-[var(--mj-text-secondary)] hover:border-[var(--mj-border-hover)] hover:text-[var(--mj-text-primary)]'
                    }`}
                  >
                    {activeFilterKey === 'assigned' && (
                      <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[12px] text-[var(--mj-primary-interactive)]">
                        check_circle
                      </span>
                    )}
                    <span>
                      {KPI_DEFINITIONS.assigned.label}: <strong className="mj-mono-sm text-[var(--mj-text-primary)]"><AnimatedCount value={isKpiHardError ? null : c.assigned} isLoading={showLoadingPlaceholder} /></strong>
                    </span>
                    {activeFilterKey === 'assigned' && (
                      <span className="text-[9.5px] font-bold text-[var(--mj-primary-interactive)]">Dipilih</span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  aria-current={activeFilterKey === 'not_checked_in' ? 'location' : undefined}
                  onClick={e => {
                    e.stopPropagation();
                    handleCardClick('not_checked_in');
                  }}
                  className={`px-2 py-0.5 min-h-[28px] rounded-lg font-medium transition-all cursor-pointer tabular-nums inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                    activeFilterKey === 'not_checked_in'
                      ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] text-[var(--mj-on-surface-selected)] font-semibold'
                      : 'bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] text-[var(--mj-text-secondary)] hover:border-[var(--mj-border-hover)] hover:text-[var(--mj-text-primary)]'
                  }`}
                >
                  {activeFilterKey === 'not_checked_in' && (
                    <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[12px] text-[var(--mj-primary-interactive)]">
                      check_circle
                    </span>
                  )}
                  <span>
                    {KPI_DEFINITIONS.not_checked_in.label}: <strong className="mj-mono-sm text-[var(--mj-text-primary)]"><AnimatedCount value={isKpiHardError ? null : c.notCheckedIn} isLoading={showLoadingPlaceholder} /></strong>
                  </span>
                  {activeFilterKey === 'not_checked_in' && (
                    <span className="text-[9.5px] font-bold text-[var(--mj-primary-interactive)]">Dipilih</span>
                  )}
                </button>
              </div>
            }
          />

          {/* Card 2: Butuh Approval */}
          <KpiCard
            title={approvalDef.label}
            value={<AnimatedCount value={isKpiHardError ? null : c.butuhApproval} isLoading={showLoadingPlaceholder} />}
            valueSuffix={
              <span
                className={`px-2 py-0.5 rounded-full border mj-label-sm inline-flex items-center gap-1 ${
                  isKpiHardError
                    ? 'bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)] border-transparent'
                    : c.butuhApproval > 0
                    ? 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)] border-transparent'
                    : 'bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)] border-transparent'
                }`}
              >
                {isKpiHardError ? 'Tidak tersedia' : c.butuhApproval > 0 ? 'Perlu Review' : 'Antrean Bersih'}
              </span>
            }
            context={approvalDef.sublabel}
            icon={ApprovalIcon}
            tone={!isKpiHardError && c.butuhApproval > 0 ? 'warning' : 'brand'}
            contextTone={!isKpiHardError && c.butuhApproval > 0 ? 'status' : 'secondary'}
            kpiFamily="verification"
            familyTag={
              approvalTone.cornerTag ? (
                <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider leading-none ${approvalTone.cornerTagCls}`}>
                  {approvalTone.cornerTag}
                </span>
              ) : undefined
            }
            interactive
            selectable
            selectionMode="navigation"
            selected={activeFilterKey === 'butuh_approval'}
            isLoading={showLoadingPlaceholder}
            className={!isKpiHardError && c.butuhApproval > 0 ? 'mj-stitch-kpi-card--action-warn' : undefined}
            ariaLabel={`${approvalDef.label}: ${isKpiHardError ? '—' : c.butuhApproval} Work Order`}
            onClick={() => handleCardClick('butuh_approval')}
            footerSlot={
              <div className="pt-2 mt-0.5 border-t border-[var(--mj-border-card)] flex items-center justify-between mj-body-sm text-[var(--mj-text-secondary)]">
                <span>Approval Rate: <strong className="mj-mono-sm text-[var(--mj-text-primary)]">{formatKpiMetricPct(approvalRateDisplay, { isError: isKpiHardError })}</strong></span>
                <span className="font-semibold text-[var(--mj-primary-interactive)]">Buka</span>
              </div>
            }
          />

          {/* Card 3: Belum Assign (atau Check-in / Progress untuk Installer) */}
          {!isInstaller ? (
            <KpiCard
              title={unassignedDef.label}
              value={<AnimatedCount value={isKpiHardError ? null : c.unassigned} isLoading={showLoadingPlaceholder} />}
              valueSuffix={
                <span
                  className={`px-2 py-0.5 rounded-full border mj-label-sm inline-flex items-center gap-1 ${
                    isKpiHardError
                      ? 'bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)] border-transparent'
                      : c.unassigned > 0
                      ? 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)] border-transparent'
                      : 'bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)] border-transparent'
                  }`}
                >
                  {isKpiHardError ? 'Tidak tersedia' : c.unassigned > 0 ? 'Perlu Assign' : 'Terdisposisi'}
                </span>
              }
              context={unassignedDef.sublabel}
              icon={UnassignedIcon}
              tone={!isKpiHardError && c.unassigned > 0 ? 'warning' : 'closed'}
              contextTone={!isKpiHardError && c.unassigned > 0 ? 'status' : 'secondary'}
              kpiFamily={unassignedDef.family || 'work'}
              familyTag={
                unassignedTone.cornerTag ? (
                  <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider leading-none ${unassignedTone.cornerTagCls}`}>
                    {unassignedTone.cornerTag}
                  </span>
                ) : undefined
              }
              interactive
              selectable
              selectionMode="navigation"
              selected={activeFilterKey === 'unassigned'}
              isLoading={showLoadingPlaceholder}
              className={!isKpiHardError && c.unassigned > 0 ? 'mj-stitch-kpi-card--action-warn' : undefined}
              ariaLabel={`${unassignedDef.label}: ${isKpiHardError ? '—' : c.unassigned} Work Order`}
              onClick={() => handleCardClick('unassigned')}
              footerSlot={
                <div className="pt-2 mt-0.5 border-t border-[var(--mj-border-card)] flex items-center justify-between mj-body-sm text-[var(--mj-text-secondary)]">
                  <span>Sudah Assign: <strong className="mj-mono-sm text-[var(--mj-text-primary)]">{formatKpiMetricPct(assignedPct, { isError: isKpiHardError })}</strong></span>
                  <span className="font-semibold text-[var(--mj-primary-interactive)]">Disposisi</span>
                </div>
              }
            />
          ) : (
            <KpiCard
              title={KPI_DEFINITIONS.checked_in_progress.label}
              value={<AnimatedCount value={isKpiHardError ? null : c.checkedInProgress} isLoading={showLoadingPlaceholder} />}
              context={KPI_DEFINITIONS.checked_in_progress.sublabel}
              icon={Activity}
              tone="info"
              kpiFamily="work"
              interactive
              selectable
              selectionMode="navigation"
              selected={activeFilterKey === 'checked_in_progress'}
              isLoading={showLoadingPlaceholder}
              ariaLabel={`${KPI_DEFINITIONS.checked_in_progress.label}: ${isKpiHardError ? '—' : c.checkedInProgress} Work Order`}
              onClick={() => handleCardClick('checked_in_progress')}
              footerSlot={
                <div className="pt-2 mt-0.5 border-t border-[var(--mj-border-card)] flex items-center justify-between mj-body-sm text-[var(--mj-text-secondary)]">
                  <span>Selesai Closed: <strong className="mj-mono-sm text-[var(--mj-text-primary)]"><AnimatedCount value={isKpiHardError ? null : c.closed} isLoading={showLoadingPlaceholder} /></strong></span>
                  <span className="font-semibold text-[var(--mj-primary-interactive)]">Detail</span>
                </div>
              }
            />
          )}
        </div>
      </div>
    );
  };

  const renderApprovalPreviewPanel = () => (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--mj-text-secondary)]">
        <span>
          Antrean Terbaru {KPI_DEFINITIONS.butuh_approval.label} (
          <AnimatedCount value={approvalPreviewQueue.length} isLoading={showLoadingPlaceholder} />
          {isKpiHardError ? (
            ' tiket tersedia · Total KPI tidak tersedia'
          ) : (
            <> dari <AnimatedCount value={c.butuhApproval} isLoading={showLoadingPlaceholder} /></>
          )}
          )
        </span>
        <span className="font-mono text-[var(--mj-brand-text)]">WIB {todayWIB}</span>
      </div>
      {approvalPreviewQueue.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {approvalPreviewQueue.map(ticket => (
            <div
              key={ticket.id}
              className="p-3 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] flex items-center justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-xs font-bold text-[var(--mj-brand-text)]">
                    {ticket.woNumber}
                  </span>
                  <StatusApprovalBadge
                    status={ticket.approvalStatus}
                    dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                    woAgentStatus={ticket.statusWOAgent}
                    reportStatus={ticket.reportStatusLabel}
                  />
                </div>
                <div className="text-xs font-semibold text-[var(--mj-text-primary)] truncate">
                  {ticket.customerName}
                </div>
                <div className="text-[11px] text-[var(--mj-text-muted)] truncate">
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
                className="btn-3d-success px-3 py-1.5 min-h-[44px] sm:min-h-[32px] rounded-lg text-[11px] font-bold shrink-0 cursor-pointer whitespace-nowrap"
              >
                Review
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--mj-border-default)] px-4 py-5 text-center text-xs text-[var(--mj-text-muted)]">
          Tidak ada WO dengan status Butuh Approval pada tanggal operasional {todayWIB}.
        </div>
      )}
    </div>
  );

  const perspectiveTabs = [
    ...(sectionMode === 'full'
      ? [{ id: 'overview', label: `Ringkasan KPI (${fullModeCards.length})`, icon: Layers }]
      : []),
    { id: 'vendor', label: `Perspektif Vendor / Kontraktor (${isKpiHardError ? '—' : effectiveSummary.byVendor.length})`, icon: Building2 },
    { id: 'area', label: `Per Area (${isKpiHardError ? '—' : effectiveSummary.byArea.length})`, icon: MapPin },
    { id: 'leader', label: `Per Leader (${isKpiHardError ? '—' : effectiveSummary.byLeader.length})`, icon: Users },
    { id: 'installer', label: `Per Teknisi (${isKpiHardError ? '—' : effectiveSummary.byInstaller.length})`, icon: UserCheck }
  ] as const;

  const unifiedSegmentedTabs = [
    { id: 'vendor', label: `Vendor (${isKpiHardError ? '—' : effectiveSummary.byVendor.length})`, icon: Building2 },
    { id: 'area', label: `Area (${isKpiHardError ? '—' : effectiveSummary.byArea.length})`, icon: MapPin },
    { id: 'leader', label: `Leader (${isKpiHardError ? '—' : effectiveSummary.byLeader.length})`, icon: Users },
    { id: 'installer', label: `Teknisi (${isKpiHardError ? '—' : effectiveSummary.byInstaller.length})`, icon: UserCheck },
    { id: 'approval_queue', label: `Antrean Approval (${isKpiHardError ? '—' : c.butuhApproval})`, icon: ClipboardCheck }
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
            data={isKpiHardError ? [] : filteredVendors}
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
                <span className="px-2 py-0.5 rounded bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border border-[var(--mj-status-warning-border)] text-[11px] font-semibold">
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
            emptyState={
              isKpiHardError
                ? {
                    title: 'Data KPI live tidak tersedia',
                    description: 'Ringkasan agregat per vendor tidak ditampilkan saat status KPI ERROR. Gunakan tombol Refresh untuk memuat ulang.'
                  }
                : {
                    title: 'Belum ada data Work Order',
                    description: `Belum ada data Work Order yang cocok untuk tanggal operasional ${todayWIB}.`
                  }
            }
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
                      className="text-left hover:text-[var(--mj-brand-text)] hover:underline flex items-center gap-2 cursor-pointer"
                    >
                      <span>{row.contractorName}</span>
                      {row.unmapped > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border border-[var(--mj-status-warning-border)] text-[11px] font-semibold">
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
                      className="text-[var(--mj-brand-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-warning-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-success-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-info-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-danger-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-warning-text)] font-bold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-success-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-danger-text)] font-semibold hover:underline cursor-pointer"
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
            data={isKpiHardError ? [] : filteredAreas}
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
            emptyState={
              isKpiHardError
                ? {
                    title: 'Data KPI live tidak tersedia',
                    description: 'Ringkasan agregat per area tidak ditampilkan saat status KPI ERROR. Gunakan tombol Refresh untuk memuat ulang.'
                  }
                : {
                    title: 'Belum ada data area',
                    description: `Belum ada data area untuk ${todayWIB}.`
                  }
            }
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
                      className="font-semibold text-[var(--mj-text-primary)] hover:text-[var(--mj-brand-text)] hover:underline cursor-pointer"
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
                      className="text-[var(--mj-brand-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-warning-text)] font-bold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-success-text)] font-semibold hover:underline cursor-pointer"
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
            data={isKpiHardError ? [] : filteredLeaders}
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
            emptyState={
              isKpiHardError
                ? {
                    title: 'Data KPI live tidak tersedia',
                    description: 'Ringkasan agregat per leader tidak ditampilkan saat status KPI ERROR. Gunakan tombol Refresh untuk memuat ulang.'
                  }
                : {
                    title: 'Belum ada data Leader',
                    description: `Belum ada data Leader untuk ${todayWIB}.`
                  }
            }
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
                      className="font-semibold text-[var(--mj-text-primary)] hover:text-[var(--mj-brand-text)] hover:underline cursor-pointer"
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
                  tdClassName: 'text-[var(--mj-text-secondary)]',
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
                      className="text-[var(--mj-brand-text)] hover:underline cursor-pointer"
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
                      className="text-[var(--mj-brand-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-warning-text)] font-bold hover:underline cursor-pointer"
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
            data={isKpiHardError ? [] : filteredInstallers}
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
            emptyState={
              isKpiHardError
                ? {
                    title: 'Data KPI live tidak tersedia',
                    description: 'Ringkasan agregat per teknisi tidak ditampilkan saat status KPI ERROR. Gunakan tombol Refresh untuk memuat ulang.'
                  }
                : {
                    title: 'Belum ada teknisi yang di-assign',
                    description: `Belum ada teknisi yang di-assign untuk ${todayWIB}.`
                  }
            }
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
                      className="font-semibold text-[var(--mj-text-primary)] hover:text-[var(--mj-brand-text)] hover:underline cursor-pointer"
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
                  tdClassName: 'text-[var(--mj-text-secondary)]',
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
                  tdClassName: 'text-[var(--mj-text-secondary)]',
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
                      className="text-[var(--mj-brand-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-warning-text)] font-bold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-success-text)] font-semibold hover:underline cursor-pointer"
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
                      className="text-[var(--mj-status-danger-text)] font-semibold hover:underline cursor-pointer"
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
    <section aria-label="WO Lifecycle KPI Summary" className="space-y-3 sm:space-y-3.5">
      {sectionMode !== 'perspectives_only' && (
        <>
          {/* Position 1: KPI Monitoring Section Header & Filters */}
          <div data-testid="dashboard-monitoring-operational" className="space-y-2.5 sm:space-y-3">
            {sectionMode === 'unified_compact' ? (
              <div className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)] px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] flex items-center justify-center shrink-0">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-sm sm:text-base font-bold tracking-tight text-[var(--mj-text-primary)]">
                        Monitoring Status Operasional
                      </h2>
                      <div className="opacity-90">
                        <KpiFreshnessBadge
                          status={freshnessStatus}
                          lastUpdatedAt={lastKpiUpdatedAt}
                          errorMessage={kpiError}
                          isRefreshing={Boolean(isKpiLoading)}
                          compact
                        />
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] border border-[var(--mj-border-subtle)] font-mono text-[11px] font-semibold tabular-nums">
                        {isKpiHardError ? (
                          `Approval: Tidak tersedia · ${KPI_DEFINITIONS.report_complete.shortLabel}: Tidak tersedia`
                        ) : (
                          <>
                            Approval: <AnimatedCount value={approvalRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} /> · {KPI_DEFINITIONS.report_complete.shortLabel}: <AnimatedCount value={completionRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} />
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isGlobalRole ? (
                    <>
                      <div className="relative w-full sm:w-auto max-w-full min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-[var(--mj-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Vendor Kontraktor"
                          value={kpiContractorFilter}
                          onChange={(e) => setKpiContractorFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-default)] text-xs font-medium text-[var(--mj-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--mj-brand-primary)]/35"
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
                        <MapPin className="w-3.5 h-3.5 text-[var(--mj-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Area"
                          value={kpiAreaFilter}
                          onChange={(e) => setKpiAreaFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-default)] text-xs font-medium text-[var(--mj-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--mj-brand-primary)]/35"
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
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[36px] rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] text-xs text-[var(--mj-text-secondary)]">
                      <Filter className="w-3.5 h-3.5 text-[var(--mj-text-muted)]" />
                      <span>
                        Scope:{' '}
                        <strong className="text-[var(--mj-text-primary)]">
                          {currentUser.contractor || 'Semua Vendor'} {currentUser.area ? `· ${currentUser.area}` : ''}
                        </strong>
                      </span>
                    </div>
                  )}

                  {onOpenHistoryReport && (
                    <button
                      type="button"
                      onClick={onOpenHistoryReport}
                      className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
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
                    className="btn-3d-lilac inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isKpiLoading && !kpiSummary ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
            ) : (
            <div
              className="rounded-2xl bg-[var(--mj-surface-card)] text-[var(--mj-text-primary)] p-4 sm:p-5 border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)]"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)]">
                      <Activity className="w-3.5 h-3.5" />
                      <span>WO Lifecycle KPI</span>
                    </span>
                    <div className="opacity-90">
                      <KpiFreshnessBadge
                        status={freshnessStatus}
                        lastUpdatedAt={lastKpiUpdatedAt}
                        errorMessage={kpiError}
                        isRefreshing={Boolean(isKpiLoading)}
                        compact
                      />
                    </div>
                    <span className="text-xs font-mono font-medium tabular-nums text-[var(--mj-text-muted)]">
                      WIB: {todayWIB}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] border border-[var(--mj-border-subtle)] font-mono text-[11px] font-semibold tabular-nums">
                      {isKpiHardError ? (
                        'Approval: Tidak tersedia · Done: Tidak tersedia'
                      ) : (
                        <>
                          Approval: <AnimatedCount value={approvalRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} /> · Done: <AnimatedCount value={completionRateDisplay} suffix="%" isLoading={showLoadingPlaceholder} />
                        </>
                      )}
                    </span>
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-[var(--mj-text-primary)]">
                    Monitoring Status Operasional
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Vendor & Area Filters */}
                  {isGlobalRole ? (
                    <>
                      <div className="relative w-full sm:w-auto max-w-full min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-[var(--mj-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Vendor Kontraktor"
                          value={kpiContractorFilter}
                          onChange={(e) => setKpiContractorFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-default)] text-xs font-medium text-[var(--mj-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--mj-brand-primary)]/35"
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
                        <MapPin className="w-3.5 h-3.5 text-[var(--mj-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          aria-label="Filter Area"
                          value={kpiAreaFilter}
                          onChange={(e) => setKpiAreaFilter(e.target.value)}
                          className="w-full sm:w-auto max-w-full min-w-0 pl-8 pr-7 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-default)] text-xs font-medium text-[var(--mj-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--mj-brand-primary)]/35"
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
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[38px] rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] text-xs text-[var(--mj-text-secondary)]">
                      <Filter className="w-3.5 h-3.5 text-[var(--mj-text-muted)]" />
                      <span>
                        Scope:{' '}
                        <strong className="text-[var(--mj-text-primary)]">
                          {currentUser.contractor || 'Semua Vendor'} {currentUser.area ? `· ${currentUser.area}` : ''}
                        </strong>
                      </span>
                    </div>
                  )}

                  {onOpenHistoryReport && (
                    <button
                      type="button"
                      onClick={onOpenHistoryReport}
                      className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History Progress</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => refreshKpiSummary()}
                    disabled={isKpiLoading}
                    className="btn-3d-lilac inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isKpiLoading && !kpiSummary ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Perspective Tabs (only shown inline in full mode) */}
              {sectionMode === 'full' && !isInstaller && !compact && (
                <div className="mt-4 pt-3 border-t border-[var(--mj-border-subtle)] flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {perspectiveTabs.map(tab => {
                    const Icon = tab.icon;
                    const active = perspective === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPerspective(tab.id as any)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[var(--mj-brand-primary)] text-white border border-transparent'
                            : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] hover:bg-[var(--mj-surface-hover)] hover:text-[var(--mj-text-primary)] border border-[var(--mj-border-subtle)]'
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

            {/* Error / Stale / Estimasi KPI State Banner (suppressed on Overview where OpsCommandHero shows the authoritative banner) */}
            {!hideErrorBanner &&
              (Boolean(kpiError) ||
                freshnessStatus === 'STALE' ||
                freshnessStatus === 'ERROR' ||
                (freshnessStatus === 'ESTIMASI' && !isKpiLoading)) && (
              <div
                className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  freshnessStatus === 'STALE'
                    ? 'bg-[var(--mj-status-warning-surface)] border-[var(--mj-status-warning-border)] text-[var(--mj-status-warning-text)]'
                    : freshnessStatus === 'ESTIMASI'
                    ? 'bg-[var(--mj-brand-tint-bg)] border-[var(--mj-brand-tint-border)] text-[var(--mj-brand-tint-text)]'
                    : 'bg-[var(--mj-status-danger-bg)] border-[var(--mj-status-danger-border)] text-[var(--mj-status-danger-text)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="break-words">
                    {freshnessStatus === 'STALE'
                      ? `Pembaruan KPI terbaru gagal (${kpiError || 'koneksi server terputus'}). Menampilkan snapshot terakhir pukul ${formatWibTimestampShort(lastKpiUpdatedAt)} WIB (STALE).`
                      : freshnessStatus === 'ESTIMASI'
                      ? `Menampilkan angka estimasi lokal (bukan data live server)${kpiError ? ` — sinkronisasi server gagal (${kpiError})` : ''}.`
                      : `Data KPI server gagal dimuat atau tidak lengkap${kpiError ? ` (${kpiError})` : ''}. Silakan coba lagi.`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => refreshKpiSummary()}
                  disabled={isKpiLoading}
                  className="btn-3d-secondary px-3 py-1.5 min-h-[44px] sm:min-h-[32px] rounded-lg text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60"
                >
                  Coba Lagi
                </button>
              </div>
            )}

            {/* Unmapped Distribution Alert Banner (Dispatch & Super Admin) */}
            {!isKpiHardError && isGlobalRole && c.unmappedDistribution > 0 && (
              <button
                type="button"
                aria-current={activeFilterKey === 'unmapped_distribution' ? 'location' : undefined}
                data-selected={activeFilterKey === 'unmapped_distribution' ? 'true' : undefined}
                onClick={() => handleCardClick('unmapped_distribution')}
                className={`w-full text-left rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'unmapped_distribution'
                    ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] shadow-[var(--mj-kpi-shadow-selected)]'
                    : 'bg-[var(--mj-status-warning-surface)] border border-[var(--mj-status-warning-border)] hover:border-[var(--mj-border-hover)]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-[10px] bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[var(--mj-status-warning-text)]">
                      <AnimatedCount value={c.unmappedDistribution} isLoading={showLoadingPlaceholder} /> Work Order Belum Terdistribusi ke Leader
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {activeFilterKey === 'unmapped_distribution' && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap">
                      <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[11px] sm:text-[12px]">check_circle</span>
                      <span>Dipilih</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mj-status-warning-text)]">
                    Lihat Antrean <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            )}

            {/* Operational Status KPI Cards Grid (when operational_and_approval mode) */}
            {sectionMode === 'operational_and_approval' && (
              <div className="space-y-4 sm:space-y-5">
                {renderTier1HeadlineGrid()}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-1 h-3.5 rounded-full bg-[var(--mj-report-ok)]" />
                    <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                      Report Teknisi
                    </h3>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
                    {tier2ReportCards.map(renderKpiCardButton)}
                  </div>
                </div>
                {tier2WorkCards.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <span className="w-1 h-3.5 rounded-full bg-[var(--mj-border-hover)]" />
                      <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                        Lapangan
                      </h3>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
                      {tier2WorkCards.map(renderKpiCardButton)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Unified Compact KPI Group + Segmented Perspectives (super_admin & dispatch) */}
          {sectionMode === 'unified_compact' && (
            <div
              data-testid="dashboard-unified-kpi-group"
              className="rounded-[16px] border border-[var(--mj-border-card)] border-b-2 bg-[var(--mj-surface-card)] shadow-[var(--mj-kpi-shadow-default)] p-3.5 sm:p-4 space-y-4 sm:space-y-5"
            >
              {/* Tier 1: Headline (3 Large Cards) */}
              {renderTier1HeadlineGrid()}

              {/* Tier 2a: Report Teknisi */}
              <div className="pt-3.5 sm:pt-4 border-t border-[var(--mj-border-card)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-1 h-3.5 rounded-full bg-[var(--mj-report-ok)]" />
                    <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                      Report Teknisi
                    </h3>
                  </div>
                  <span className="mj-body-sm text-[var(--mj-text-secondary)]">
                    Output laporan lapangan sebelum/terlepas dari keputusan Dispatch
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
                  {tier2ReportCards.map(renderCompactKpiTile)}
                </div>
              </div>

              {/* Tier 2b: Lapangan */}
              {tier2WorkCards.length > 0 && (
                <div className="pt-3.5 sm:pt-4 border-t border-[var(--mj-border-card)] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-1 h-3.5 rounded-full bg-[var(--mj-border-hover)]" />
                      <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                        Lapangan
                      </h3>
                    </div>
                    <span className="mj-body-sm text-[var(--mj-text-secondary)]">
                      Status kerja aktif (bukan hasil laporan)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
                    {tier2WorkCards.map(renderCompactKpiTile)}
                  </div>
                </div>
              )}

              {/* Tier 3: Verifikasi Dispatch (8 Cards, Collapsible & Closed by Default) */}
              <div
                data-testid="dashboard-approval-work-order"
                className="pt-3.5 sm:pt-4 border-t border-[var(--mj-border-card)] space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-1 h-3.5 rounded-full bg-[var(--mj-verify-ok)]" />
                    <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                      Verifikasi Dispatch
                    </h3>
                    <span className="mj-body-sm text-[var(--mj-text-secondary)]">
                      · Approval Work Order
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full mj-label-sm tabular-nums border ${
                        isKpiHardError
                          ? 'bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)] border-transparent'
                          : c.butuhApproval > 0
                          ? 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)] border-transparent'
                          : 'bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)] border-transparent'
                      }`}
                    >
                      {isKpiHardError ? (
                        '— · Tidak tersedia'
                      ) : (
                        <><AnimatedCount value={c.butuhApproval} isLoading={showLoadingPlaceholder} /> {KPI_DEFINITIONS.butuh_approval.label}</>
                      )}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCardClick('butuh_approval')}
                      className="btn-3d-lilac px-2.5 py-1.5 min-h-[40px] sm:min-h-[32px] rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>Lihat Semua Antrean</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    {onOpenVerificationDesk && (
                      <button
                        type="button"
                        onClick={onOpenVerificationDesk}
                        className="btn-3d-primary px-2.5 py-1.5 min-h-[40px] sm:min-h-[32px] rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>Buka Antrean Verifikasi QC</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-expanded={isApprovalSectionOpen}
                      onClick={() => setIsApprovalSectionOpen(prev => !prev)}
                      className="px-2.5 py-1.5 min-h-[40px] sm:min-h-[32px] rounded-xl border border-[var(--mj-border-card)] bg-[var(--mj-surface-soft)] text-xs font-semibold text-[var(--mj-text-primary)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap hover:border-[var(--mj-border-hover)] transition-colors"
                    >
                      <span>{isApprovalSectionOpen ? 'Tutup Rincian' : `Tampilkan Rincian (${approvalCards.length})`}</span>
                      {isApprovalSectionOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {isApprovalSectionOpen && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch pt-1">
                    {approvalCards.map(renderCompactKpiTile)}
                  </div>
                )}
              </div>

              {/* Integrated Segmented Control for Vendor / Area / Leader / Teknisi / Antrean Approval */}
              <div className="pt-4 border-t border-[var(--mj-border-subtle)] space-y-3">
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
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                            active
                              ? 'bg-[var(--mj-brand-primary)] text-white border-transparent'
                              : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] hover:bg-[var(--mj-surface-hover)] hover:text-[var(--mj-text-primary)] border-[var(--mj-border-subtle)]'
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
                    className="self-start sm:self-auto text-xs font-semibold text-[var(--mj-brand-text)] hover:underline cursor-pointer whitespace-nowrap px-1"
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
              className="rounded-[16px] p-3.5 sm:p-4 space-y-3 bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-[10px] border flex items-center justify-center shrink-0 ${
                      !isKpiHardError && c.butuhApproval > 0
                        ? 'bg-[var(--mj-status-warning-bg)] border-[var(--mj-status-warning-border)] text-[var(--mj-status-warning-text)]'
                        : 'bg-[var(--mj-brand-tint-bg)] border-[var(--mj-brand-tint-border)] text-[var(--mj-brand-tint-text)]'
                    }`}
                  >
                    <ClipboardCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-sm sm:text-base font-bold tracking-tight text-[var(--mj-text-primary)]">
                        Approval Work Order
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold tabular-nums border ${
                          isKpiHardError
                            ? 'bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)] border-[var(--mj-status-danger-border)]'
                            : c.butuhApproval > 0
                            ? 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border-[var(--mj-status-warning-border)]'
                            : 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border-[var(--mj-status-success-border)]'
                        }`}
                      >
                        {isKpiHardError ? (
                          '— · Tidak tersedia'
                        ) : (
                          <><AnimatedCount value={c.butuhApproval} isLoading={showLoadingPlaceholder} /> {KPI_DEFINITIONS.butuh_approval.label}</>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCardClick('butuh_approval')}
                    className="btn-3d-lilac px-2.5 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>Lihat Semua Antrean</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  {onOpenVerificationDesk && (
                    <button
                      type="button"
                      onClick={onOpenVerificationDesk}
                      className="btn-3d-primary px-3 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>Buka Antrean Verifikasi QC</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-expanded={isApprovalSectionOpen}
                    onClick={() => setIsApprovalSectionOpen(prev => !prev)}
                    className="px-2.5 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-xl border border-[var(--mj-border-default)] bg-[var(--mj-surface-subtle)] hover:border-[var(--mj-border-accent)] text-xs font-semibold text-[var(--mj-text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <span>{isApprovalSectionOpen ? 'Tutup Rincian' : `Tampilkan Rincian (${approvalCards.length})`}</span>
                    {isApprovalSectionOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {isApprovalSectionOpen && (
                <div className="pt-3 border-t border-[var(--mj-border-card)] grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
                  {approvalCards.map(renderKpiCardButton)}
                </div>
              )}

              {approvalPreviewQueue.length > 0 && (
                <div className="pt-2 border-t border-[var(--mj-border-subtle)] space-y-2">
                  {renderApprovalPreviewPanel()}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Perspective Switcher Bar (perspectives_only mode) */}
      {sectionMode === 'perspectives_only' && !isInstaller && !compact && (
        <div className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)] p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-sm font-semibold text-[var(--mj-text-primary)]">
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
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    active
                      ? 'bg-[var(--mj-brand-primary)] text-white border-transparent'
                      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] hover:bg-[var(--mj-surface-hover)] hover:text-[var(--mj-text-primary)] border-[var(--mj-border-subtle)]'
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
        <div className="space-y-4 sm:space-y-5">
          {renderTier1HeadlineGrid()}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-1 h-3.5 rounded-full bg-[var(--mj-report-ok)]" />
              <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                Report Teknisi
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
              {tier2ReportCards.map(renderKpiCardButton)}
            </div>
          </div>
          {tier2WorkCards.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="w-1 h-3.5 rounded-full bg-[var(--mj-border-hover)]" />
                <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                  Lapangan
                </h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
                {tier2WorkCards.map(renderKpiCardButton)}
              </div>
            </div>
          )}
          <div
            data-testid="dashboard-approval-work-order"
            className="rounded-[14px] p-3.5 sm:p-4 space-y-3 bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-1 h-3.5 rounded-full bg-[var(--mj-verify-ok)]" />
                <h3 className="mj-headline-md text-[var(--mj-text-primary)]">
                  Verifikasi Dispatch
                </h3>
                <span className="mj-body-sm text-[var(--mj-text-secondary)]">
                  · Approval Work Order
                </span>
              </div>
              <button
                type="button"
                aria-expanded={isApprovalSectionOpen}
                onClick={() => setIsApprovalSectionOpen(prev => !prev)}
                className="px-2.5 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-xl border border-[var(--mj-border-card)] bg-[var(--mj-surface-soft)] hover:border-[var(--mj-border-hover)] text-xs font-semibold text-[var(--mj-text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <span>{isApprovalSectionOpen ? 'Tutup Rincian' : `Tampilkan Rincian (${approvalCards.length})`}</span>
                {isApprovalSectionOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
            {isApprovalSectionOpen && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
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
