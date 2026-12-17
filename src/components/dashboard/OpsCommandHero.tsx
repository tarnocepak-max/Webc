import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  CloudDownload,
  Database,
  Eye,
  Layers,
  LayoutGrid,
  MapPin,
  MessageSquare,
  RefreshCw,
  Ticket as TicketIcon,
  Zap
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAnimation } from '../../context/AnimationContext';
import { Ticket, WOKpiFilterKey, WOKpiSummary } from '../../types/index.ts';
import { KPI_DEFINITIONS } from '../../constants/kpiDefinitions';
import { computeClientKpiSummary, formatWibTimestampShort, isKpiSummaryMatchedCanonical, matchesContractorAndAreaFilterCanonical, resolveKpiFreshnessStatus } from '../../services/woLifecycleService';
import { formatAppointmentDateDisplay, getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { StatusApprovalBadge, StatusInstallerBadge } from '../common/Badge';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { DropdownActionItem } from '../common/ActionDropdownMenu';
import { StitchOpsCommandCenter } from './StitchOpsCommandCenter';
import { StitchDispatchWorkspace } from './StitchDispatchWorkspace';
import { DispatchVerificationDesk } from './DispatchVerificationDesk';
import { DashboardCommandHub, CommandHubAction, CommandHubTabItem, formatWibHourMinute } from './DashboardCommandHub';
import { WoDistributionMixCard } from './WoDistributionMixCard';
import { AnimatedCount } from '../common/AnimatedCount';

export type OpsCommandViewTab = 'overview' | 'verification' | 'queue';

interface OpsCommandHeroProps {
  activeView: OpsCommandViewTab;
  onChangeView: (view: OpsCommandViewTab) => void;
  onNavigate: (tab: string) => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onDrillDown?: (filterKey: WOKpiFilterKey, filters?: { contractor?: string; area?: string }) => void;
  overviewTopSlot?: React.ReactNode;
}

export const OpsCommandHero: React.FC<OpsCommandHeroProps> = ({
  activeView,
  onChangeView,
  onNavigate,
  onSelectTicket,
  onOpenWhatsApp,
  onDrillDown,
  overviewTopSlot
}) => {
  const {
    currentUser,
    scopedTickets,
    kpiSummary,
    lastKpiUpdatedAt,
    kpiError,
    isKpiLoading,
    isDataLoading,
    databaseStatus,
    overdueSummary,
    todayWIB,
    refreshDatabaseData,
    refreshKpiSummary,
    hasPermission,
    kpiContractorFilter,
    kpiAreaFilter,
    activeKpiDrilldown,
    setActiveKpiDrilldown,
    setKpiContractorFilter,
    setKpiAreaFilter,
    toast
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const { triggerRefresh } = useAnimation();

  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [pendingCardKey, setPendingCardKey] = useState<WOKpiFilterKey | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
      }
    };
  }, []);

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

  const effectiveSummary: WOKpiSummary = useMemo(() => {
    const fallback = computeClientKpiSummary(scopedTickets, currentUser, {
      dateWIB: todayWIB,
      contractorFilter: kpiContractorFilter,
      areaFilter: kpiAreaFilter
    });

    if (isBackendSummaryMatched && kpiSummary) {
      return kpiSummary;
    }

    return fallback;
  }, [isBackendSummaryMatched, kpiSummary, scopedTickets, currentUser, todayWIB, kpiContractorFilter, kpiAreaFilter]);

  const counts = effectiveSummary.counts;
  const completedCount = counts.approvedDone ?? 0;
  const approvalPct =
    counts.totalToday > 0 && !isKpiHardError ? Math.min(100, Math.round((counts.approved / counts.totalToday) * 100)) : null;
  const completionPct =
    counts.totalToday > 0 && !isKpiHardError ? Math.min(100, Math.round((completedCount / counts.totalToday) * 100)) : null;

  // Build real 7-point hourly/status distribution curve from scopedTickets (suppressed when KPI ERROR)
  const sparklineData = useMemo(() => {
    if (isKpiHardError) return null;
    const stages = [
      counts.totalToday,
      counts.assigned,
      counts.checkedInProgress,
      counts.butuhApproval,
      counts.approved,
      counts.closed,
      counts.revisionRejected
    ];
    const maxVal = Math.max(1, ...stages);
    const width = 200;
    const height = 42;
    const stepX = width / (stages.length - 1);

    const pts = stages.map((val, idx) => {
      const x = Math.round(idx * stepX);
      const y = Math.round(height - 6 - ((val / maxVal) * (height - 12)));
      return { x, y, val };
    });

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
    const areaPath = `${linePath} L${width},${height} L0,${height} Z`;
    return { pts, linePath, areaPath };
  }, [counts, isKpiHardError]);

  // Active priority Work Orders from scopedTickets (strictly Today WIB + active filters)
  const todayFilteredTickets = useMemo(() => {
    return (scopedTickets || []).filter(
      t =>
        t &&
        !t.isArchived &&
        !t.isDeleted &&
        getTicketAppointmentDate(t) === todayWIB &&
        matchesContractorAndAreaFilterCanonical(t, kpiContractorFilter, kpiAreaFilter)
    );
  }, [scopedTickets, todayWIB, kpiContractorFilter, kpiAreaFilter]);

  const priorityQueueTickets = useMemo(() => {
    return todayFilteredTickets
      .slice()
      .sort((a, b) => {
        const aNeed = a.approvalStatus === 'BUTUH APPROVAL' ? 0 : 1;
        const bNeed = b.approvalStatus === 'BUTUH APPROVAL' ? 0 : 1;
        if (aNeed !== bNeed) return aNeed - bNeed;
        return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
      })
      .slice(0, 6);
  }, [todayFilteredTickets]);

  const handleCloudSyncClick = async () => {
    if (isSyncingNow) return;
    setIsSyncingNow(true);
    try {
      await triggerRefresh(
        async () => {
          await Promise.all([refreshDatabaseData(), refreshKpiSummary()]);
        },
        'Refreshing Command Hub...',
        'Menyelaraskan metrik KPI dan antrean operasional',
        { mode: 'banner' }
      );
      toast.success('Data operasional dan metrik KPI berhasil disinkronkan.');
    } catch {
      toast.error('Gagal menyinkronkan data operasional.');
    } finally {
      setIsSyncingNow(false);
    }
  };

  const roleActionTarget = useMemo(() => {
    if (currentUser.role === 'leader') return 'wo_assignment';
    if (currentUser.role === 'installer') return 'installer_tasks';
    return 'tickets';
  }, [currentUser.role]);

  const resolvedDrillDown = (
    filterKey: WOKpiFilterKey,
    filters?: { contractor?: string; area?: string }
  ) => {
    const resolvedContractor =
      filters?.contractor ?? (kpiContractorFilter !== 'ALL' ? kpiContractorFilter : undefined);
    const resolvedArea =
      filters?.area ?? (kpiAreaFilter !== 'ALL' ? kpiAreaFilter : undefined);

    if (onDrillDown) {
      onDrillDown(filterKey, { contractor: resolvedContractor, area: resolvedArea });
      return;
    }
    if (filters?.contractor) {
      setKpiContractorFilter(filters.contractor);
    }
    if (filters?.area) {
      setKpiAreaFilter(filters.area);
    }
    setActiveKpiDrilldown({
      filterKey,
      dateWIB: todayWIB,
      contractor: resolvedContractor,
      area: resolvedArea
    });
    onNavigate(roleActionTarget);
  };

  const triggerTelemetryDrillDown = (filterKey: WOKpiFilterKey) => {
    if (showLoadingPlaceholder || pendingCardKey !== null) return;
    setPendingCardKey(filterKey);
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
    }
    pendingTimerRef.current = setTimeout(() => {
      pendingTimerRef.current = null;
      setPendingCardKey(null);
    }, 320);
    resolvedDrillDown(filterKey);
  };

  const commandHubConfig = useMemo(() => {
    const formattedDate = formatAppointmentDateDisplay(todayWIB) || todayWIB;
    const isDispatch = currentUser.role === 'dispatch';
    const canImport = currentUser.role === 'super_admin';
    const canSystemHealth = currentUser.role === 'super_admin' || hasPermission('system_health');

    if (isDispatch) {
      const primaryAction: CommandHubAction = {
        id: 'dispatch_verification',
        label: 'Antrean Verifikasi QC',
        icon: <ClipboardCheck className="w-4 h-4" />,
        badgeCount: isKpiHardError ? undefined : counts.butuhApproval,
        onClick: () => onChangeView('verification')
      };

      const quickActions: CommandHubAction[] = [
        {
          id: 'dispatch_tickets',
          label: 'Ticket MyRepublic',
          icon: <TicketIcon className="w-3.5 h-3.5" />,
          onClick: () => onNavigate('tickets')
        },
        {
          id: 'dispatch_overdue',
          label: 'Overdue WO',
          icon: <AlertTriangle className="w-3.5 h-3.5" />,
          badgeCount: overdueSummary.totalOverdue,
          badgeTone: 'danger',
          onClick: () => onNavigate('overdue_wo')
        },
        {
          id: 'dispatch_sameday',
          label: 'Sameday Input',
          icon: <Zap className="w-3.5 h-3.5" />,
          onClick: () => onNavigate('form_sameday')
        }
      ];

      return {
        headline: 'Operasional Dispatch',
        metadataItems: [
          formattedDate,
          kpiAreaFilter !== 'ALL' ? `Area: ${kpiAreaFilter}` : currentUser.area ? `Area: ${currentUser.area}` : null,
          kpiContractorFilter !== 'ALL' ? `Vendor: ${kpiContractorFilter}` : null
        ],
        primaryAction,
        quickActions
      };
    }

    // Superadmin (and central fallback)
    const primaryAction: CommandHubAction = canImport
      ? {
          id: 'admin_import',
          label: 'Import Data WO',
          icon: <CloudDownload className="w-4 h-4" />,
          onClick: () => onNavigate('import')
        }
      : {
          id: 'admin_tickets',
          label: 'Buka Master WO',
          icon: <Layers className="w-4 h-4" />,
          onClick: () => onNavigate('tickets')
        };

    const syncHealthIconTone =
      databaseStatus === 'connected'
        ? 'success'
        : databaseStatus === 'error'
        ? 'danger'
        : databaseStatus === 'offline'
        ? 'warning'
        : 'default';

    const quickActions: CommandHubAction[] = [
      {
        id: 'admin_maps',
        label: 'Monitoring Maps',
        icon: <MapPin className="w-3.5 h-3.5" />,
        onClick: () => onNavigate('monitoring_maps')
      },
      ...(canSystemHealth
        ? [
            {
              id: 'admin_health',
              label: 'Sync Health',
              icon: <Database className="w-3.5 h-3.5" />,
              iconTone: syncHealthIconTone as CommandHubAction['iconTone'],
              onClick: () => onNavigate('system_health')
            }
          ]
        : []),
      {
        id: 'admin_overdue',
        label: 'Overdue WO',
        icon: <AlertTriangle className="w-3.5 h-3.5" />,
        badgeCount: overdueSummary.totalOverdue,
        badgeTone: 'danger',
        onClick: () => onNavigate('overdue_wo')
      },
      {
        id: 'admin_tickets_nav',
        label: 'Ticket Master',
        icon: <TicketIcon className="w-3.5 h-3.5" />,
        onClick: () => onNavigate('tickets')
      }
    ];

    return {
      headline: 'Kendali Operasional',
      metadataItems: [
        formattedDate,
        isKpiHardError ? 'KPI vendor tidak tersedia' : `${effectiveSummary.byVendor.length} vendor`,
        kpiContractorFilter !== 'ALL' ? `Vendor: ${kpiContractorFilter}` : null,
        kpiAreaFilter !== 'ALL' ? `Area: ${kpiAreaFilter}` : null
      ],
      primaryAction,
      quickActions
    };
  }, [
    currentUser,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    hasPermission,
    counts,
    isKpiHardError,
    databaseStatus,
    overdueSummary.totalOverdue,
    effectiveSummary.byVendor.length
  ]);

  const commandHubTabs: CommandHubTabItem[] = useMemo(() => {
    const items: CommandHubTabItem[] = [
      {
        id: 'overview',
        label: 'Operations Overview',
        shortLabel: 'Overview',
        icon: <LayoutGrid className="w-3.5 h-3.5" />
      }
    ];

    if (currentUser.role === 'super_admin' || currentUser.role === 'dispatch') {
      items.push({
        id: 'verification',
        label: 'Antrean Verifikasi QC',
        shortLabel: 'Verifikasi',
        icon: <ClipboardCheck className="w-3.5 h-3.5" />,
        badgeVariant: 'pending',
        count: !isKpiHardError && counts.butuhApproval > 0 ? counts.butuhApproval : undefined,
        countLoading: showLoadingPlaceholder
      });
    }

    items.push({
      id: 'queue',
      label: 'Live Queue & Dispatch',
      shortLabel: 'Queue',
      icon: <Layers className="w-3.5 h-3.5" />,
      badgeVariant: 'neutral',
      count: isKpiHardError ? undefined : counts.totalToday,
      showZeroCount: !isKpiHardError,
      countLoading: showLoadingPlaceholder
    });

    return items;
  }, [currentUser.role, counts.butuhApproval, counts.totalToday, isKpiHardError, showLoadingPlaceholder]);

  const kpiUpdatedHourMinute = formatWibHourMinute(lastKpiUpdatedAt);
  const showKpiReliabilityBanner =
    Boolean(kpiError) ||
    freshnessStatus === 'STALE' ||
    freshnessStatus === 'ERROR' ||
    (freshnessStatus === 'ESTIMASI' && !isKpiLoading);

  const kpiBannerConfig =
    freshnessStatus === 'STALE'
      ? {
          statusLabel: 'STALE',
          wrapperClass:
            'bg-[var(--mj-status-warning-surface)] border-[var(--mj-status-warning-border)] text-[var(--mj-status-warning-text)]',
          badgeClass:
            'bg-[var(--mj-status-warning-bg)] border-[var(--mj-status-warning-border)] text-[var(--mj-status-warning-text)]',
          message: `Pembaruan KPI terbaru gagal (${kpiError || 'koneksi server terputus'}). Menampilkan snapshot terakhir pukul ${formatWibTimestampShort(lastKpiUpdatedAt)} WIB — data belum terkonfirmasi live.`
        }
      : freshnessStatus === 'ESTIMASI'
      ? {
          statusLabel: 'ESTIMASI',
          wrapperClass:
            'bg-[var(--mj-brand-tint-bg)] border-[var(--mj-brand-tint-border)] text-[var(--mj-brand-tint-text)]',
          badgeClass:
            'bg-[var(--mj-surface-card)] border-[var(--mj-brand-tint-border)] text-[var(--mj-brand-tint-text)]',
          message: `Menampilkan angka estimasi lokal (bukan data live server)${kpiError ? ` — sinkronisasi server gagal (${kpiError})` : ''}.`
        }
      : {
          statusLabel: 'ERROR',
          wrapperClass:
            'bg-[var(--mj-status-danger-bg)] border-[var(--mj-status-danger-border)] text-[var(--mj-status-danger-text)]',
          badgeClass:
            'bg-[var(--mj-surface-card)] border-[var(--mj-status-danger-border)] text-[var(--mj-status-danger-text)]',
          message: `Data KPI server gagal dimuat atau tidak lengkap${kpiError ? ` (${kpiError})` : ''}. Data live belum tersedia.`
        };

  return (
    <section aria-label="MoraJaws Ops Command Center" className="space-y-3 sm:space-y-4">
      {/* Position #1: Universal Dashboard Command Hub (Strictly before all KPI cards & analytics) */}
      <DashboardCommandHub
        role={currentUser.role}
        headline={commandHubConfig.headline}
        metadataItems={commandHubConfig.metadataItems}
        statusIndicator={{
          status: freshnessStatus,
          isRefreshing: Boolean(isKpiLoading),
          timeText:
            freshnessStatus === 'ERROR' || freshnessStatus === 'ESTIMASI'
              ? undefined
              : kpiUpdatedHourMinute,
          title: kpiError
            ? `KPI ${freshnessStatus}: ${kpiError}`
            : kpiUpdatedHourMinute && freshnessStatus !== 'ERROR' && freshnessStatus !== 'ESTIMASI'
            ? `Status KPI ${freshnessStatus} · ${kpiUpdatedHourMinute} WIB`
            : `Status KPI ${freshnessStatus}`,
          testId: `kpi-freshness-badge-${freshnessStatus.toLowerCase()}`
        }}
        primaryAction={commandHubConfig.primaryAction}
        quickActions={commandHubConfig.quickActions}
        tabs={commandHubTabs}
        activeTabId={activeView}
        onTabChange={tabId => onChangeView(tabId as OpsCommandViewTab)}
        tabsAriaLabel="Ops Command View Switcher"
      />

      {showKpiReliabilityBanner && (
        <div
          role="status"
          data-testid={`kpi-reliability-banner-${freshnessStatus.toLowerCase()}`}
          className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${kpiBannerConfig.wrapperClass}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span
              className={`px-2 py-0.5 rounded-md border font-mono text-[10.5px] font-bold shrink-0 ${kpiBannerConfig.badgeClass}`}
            >
              {kpiBannerConfig.statusLabel}
            </span>
            <span className="break-words font-medium">{kpiBannerConfig.message}</span>
          </div>
          <button
            type="button"
            onClick={() => refreshKpiSummary()}
            disabled={isKpiLoading}
            className="btn-3d-secondary px-3 py-1.5 min-h-[44px] sm:min-h-[32px] rounded-lg text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isKpiLoading ? 'animate-spin' : ''}`} />
            <span>{isKpiLoading ? 'Memuat...' : 'Muat Ulang'}</span>
          </button>
        </div>
      )}

      {/* TAB 1: WO DISTRIBUTION MIX (SUPERADMIN & DISPATCH), KPI CARDS, THEN ROLE-ADAPTIVE WORKSPACE */}
      {activeView === 'overview' && (
        <>
          {(currentUser.role === 'super_admin' || currentUser.role === 'dispatch') && (
            <WoDistributionMixCard
              counts={counts}
              tickets={todayFilteredTickets}
              freshnessStatus={freshnessStatus}
              isLoading={showLoadingPlaceholder}
              activeFilterKey={activeFilterKey ?? null}
              onDrillDown={resolvedDrillDown}
            />
          )}
          {overviewTopSlot}
          {currentUser.role === 'dispatch' ? (
            <StitchDispatchWorkspace
              onNavigate={onNavigate}
              onSelectTicket={onSelectTicket}
              onOpenWhatsApp={onOpenWhatsApp}
              onDrillDown={resolvedDrillDown}
            />
          ) : (
            <StitchOpsCommandCenter
              onNavigate={onNavigate}
              onSelectTicket={onSelectTicket}
              onDrillDown={resolvedDrillDown}
            />
          )}
        </>
      )}

      {/* TAB 1B: STITCH AI DISPATCH VERIFICATION & QC DESK */}
      {activeView === 'verification' && (
        <DispatchVerificationDesk
          hideErrorBanner
          onNavigate={onNavigate}
          onSelectTicket={onSelectTicket}
          onOpenWhatsApp={onOpenWhatsApp}
        />
      )}

      {/* TAB 2: LIVE QUEUE & DISPATCH TELEMETRY */}
      {activeView === 'queue' && (
        <div className="space-y-4 sm:space-y-5 animate-in fade-in duration-200">
          {/* 3-Card Telemetry Row */}
          {(() => {
            const isTotalLoading = showLoadingPlaceholder || pendingCardKey === 'total_today';
            const isTotalSelected = !isTotalLoading && activeFilterKey === 'total_today';
            const isApprovalLoading = showLoadingPlaceholder || pendingCardKey === 'butuh_approval';
            const isApprovalSelected = !isApprovalLoading && activeFilterKey === 'butuh_approval';
            const isCheckInLoading = showLoadingPlaceholder || pendingCardKey === 'checked_in_progress';
            const isCheckInSelected = !isCheckInLoading && activeFilterKey === 'checked_in_progress';

            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
                {/* Telemetry Card 1: Total Operational Today + SVG Sparkline */}
                <div
                  role="button"
                  tabIndex={isTotalLoading ? -1 : 0}
                  aria-disabled={isTotalLoading || undefined}
                  aria-busy={isTotalLoading || undefined}
                  aria-current={isTotalSelected ? 'location' : undefined}
                  data-selected={isTotalSelected ? 'true' : undefined}
                  onClick={() => triggerTelemetryDrillDown('total_today')}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      if (e.target !== e.currentTarget) return;
                      e.preventDefault();
                      triggerTelemetryDrillDown('total_today');
                    }
                  }}
                  className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 sm:gap-2.5 cursor-pointer text-left ${
                    isTotalSelected ? 'mj-stitch-kpi-card--selected' : ''
                  } ${isTotalLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] flex items-center justify-center shrink-0 transition-colors ${
                          isTotalLoading
                            ? 'bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)]'
                            : isTotalSelected
                            ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)]'
                            : 'bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)]'
                        }`}
                      >
                        {isTotalLoading ? (
                          <span aria-hidden="true" className="material-symbols-outlined text-[17px] sm:text-[18px] animate-spin">progress_activity</span>
                        ) : (
                          <span aria-hidden="true" className="material-symbols-outlined text-[17px] sm:text-[18px]">assignment</span>
                        )}
                      </div>
                      <span className={`mj-title-sm leading-snug break-words ${isTotalSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                        {KPI_DEFINITIONS.total_today.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded-full mj-label-sm tabular-nums ${
                          isKpiHardError
                            ? 'bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)]'
                            : 'bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)]'
                        }`}
                      >
                        {isKpiHardError ? (
                          'Tidak tersedia'
                        ) : (
                          <AnimatedCount value={completionPct} suffix={`% ${KPI_DEFINITIONS.report_complete.shortLabel}`} isLoading={showLoadingPlaceholder} />
                        )}
                      </span>
                      {isTotalLoading ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)] border border-[var(--mj-border-card)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap">
                          Memuat...
                        </span>
                      ) : isTotalSelected ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap">
                          <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[11px] sm:text-[12px]">check_circle</span>
                          <span>Dipilih</span>
                        </span>
                      ) : (
                        <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px]">
                          arrow_outward
                        </span>
                      )}
                    </div>
                  </div>

                  {isTotalLoading ? (
                    <div className="space-y-1.5 py-0.5" aria-busy="true">
                      <div className="h-6 sm:h-7 w-24 rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
                      <div className="h-9 w-full rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
                    </div>
                  ) : (
                    <>
                      <h2 className={`mj-display-kpi-mobile tabular-nums ${isTotalSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                        <AnimatedCount value={isKpiHardError ? null : counts.totalToday} suffix=" WO" isLoading={showLoadingPlaceholder} />
                      </h2>

                      {sparklineData ? (
                        <svg viewBox="0 0 200 42" className="w-full h-9 overflow-visible" aria-label="Pipeline WO Sparkline">
                          <defs>
                            <linearGradient id="mj-ops-spark" x1="0" x2="0" y1="0" y2="1">
                              <stop offset="0%" stopColor="var(--mj-brand-primary)" stopOpacity="0.18" />
                              <stop offset="100%" stopColor="var(--mj-brand-accent)" stopOpacity="0.01" />
                            </linearGradient>
                          </defs>
                          <path d={sparklineData.areaPath} fill="url(#mj-ops-spark)" />
                          <path d={sparklineData.linePath} fill="none" stroke="var(--mj-brand-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          {sparklineData.pts.map((pt, idx) => (
                            <circle key={idx} cx={pt.x} cy={pt.y} r="2.25" className="fill-[var(--mj-brand-text)]" />
                          ))}
                        </svg>
                      ) : (
                        <div className="h-9 rounded-lg bg-[var(--mj-surface-soft)] border border-dashed border-[var(--mj-border-card)] flex items-center justify-center px-2 mj-body-sm text-[var(--mj-text-secondary)]">
                          Grafik KPI live tidak tersedia (ERROR)
                        </div>
                      )}
                    </>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5 mj-mono-sm text-[var(--mj-text-secondary)] tabular-nums pt-2 border-t border-[var(--mj-border-card)]">
                    <button
                      type="button"
                      aria-current={activeFilterKey === 'assigned' ? 'location' : undefined}
                      onClick={e => {
                        e.stopPropagation();
                        resolvedDrillDown('assigned');
                      }}
                      className={`px-1.5 py-0.5 rounded-md transition-colors cursor-pointer inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                        activeFilterKey === 'assigned'
                          ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] text-[var(--mj-on-surface-selected)] font-bold'
                          : 'hover:underline hover:text-[var(--mj-primary-interactive)]'
                      }`}
                    >
                      {activeFilterKey === 'assigned' && (
                        <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[12px] text-[var(--mj-primary-interactive)]">check_circle</span>
                      )}
                      <span>{KPI_DEFINITIONS.assigned.label}: <AnimatedCount value={isKpiHardError ? null : counts.assigned} isLoading={showLoadingPlaceholder} /></span>
                    </button>
                    <button
                      type="button"
                      aria-current={activeFilterKey === 'unassigned' ? 'location' : undefined}
                      onClick={e => {
                        e.stopPropagation();
                        resolvedDrillDown('unassigned');
                      }}
                      className={`px-1.5 py-0.5 rounded-md transition-colors cursor-pointer inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                        activeFilterKey === 'unassigned'
                          ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] text-[var(--mj-on-surface-selected)] font-bold'
                          : 'hover:underline hover:text-[var(--mj-primary-interactive)]'
                      }`}
                    >
                      {activeFilterKey === 'unassigned' && (
                        <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[12px] text-[var(--mj-primary-interactive)]">check_circle</span>
                      )}
                      <span>{KPI_DEFINITIONS.unassigned.label}: <AnimatedCount value={isKpiHardError ? null : counts.unassigned} isLoading={showLoadingPlaceholder} /></span>
                    </button>
                  </div>
                </div>

                {/* Telemetry Card 2: Dispatch Review & Approval Funnel */}
                <div
                  role="button"
                  tabIndex={isApprovalLoading ? -1 : 0}
                  aria-disabled={isApprovalLoading || undefined}
                  aria-busy={isApprovalLoading || undefined}
                  aria-current={isApprovalSelected ? 'location' : undefined}
                  data-selected={isApprovalSelected ? 'true' : undefined}
                  onClick={() => triggerTelemetryDrillDown('butuh_approval')}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      if (e.target !== e.currentTarget) return;
                      e.preventDefault();
                      triggerTelemetryDrillDown('butuh_approval');
                    }
                  }}
                  className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 sm:gap-2.5 cursor-pointer text-left ${
                    !isKpiHardError && counts.butuhApproval > 0 ? 'mj-stitch-kpi-card--action-warn' : ''
                  } ${isApprovalSelected ? 'mj-stitch-kpi-card--selected' : ''} ${
                    isApprovalLoading ? 'mj-stitch-kpi-card--loading' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] flex items-center justify-center shrink-0 transition-colors ${
                          isApprovalLoading
                            ? 'bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)]'
                            : isApprovalSelected
                            ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)]'
                            : !isKpiHardError && counts.butuhApproval > 0
                            ? 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)]'
                            : 'bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)]'
                        }`}
                      >
                        {isApprovalLoading ? (
                          <span aria-hidden="true" className="material-symbols-outlined text-[17px] sm:text-[18px] animate-spin">progress_activity</span>
                        ) : (
                          <ClipboardCheck className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                        )}
                      </span>
                      <span className={`mj-title-sm leading-snug break-words ${isApprovalSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                        {KPI_DEFINITIONS.butuh_approval.label}
                      </span>
                    </div>
                    {isApprovalLoading ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)] border border-[var(--mj-border-card)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap shrink-0">
                        Memuat...
                      </span>
                    ) : isApprovalSelected ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap shrink-0">
                        <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[11px] sm:text-[12px]">check_circle</span>
                        <span>Dipilih</span>
                      </span>
                    ) : (
                      <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                        arrow_outward
                      </span>
                    )}
                  </div>

                  {isApprovalLoading ? (
                    <div className="space-y-1.5 py-0.5" aria-busy="true">
                      <div className="h-6 sm:h-7 w-24 rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
                      <div className="h-5 w-full rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
                    </div>
                  ) : (
                    <>
                      <h2 className={`mj-display-kpi-mobile tabular-nums ${isApprovalSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                        <AnimatedCount value={isKpiHardError ? null : counts.butuhApproval} suffix=" Antrean" isLoading={showLoadingPlaceholder} />
                      </h2>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between mj-body-sm">
                          <span className="text-[var(--mj-text-secondary)]">
                            {KPI_DEFINITIONS.approved_done.shortLabel} / {KPI_DEFINITIONS.closed.shortLabel} Dispatch
                          </span>
                          <span className="mj-mono-sm font-semibold text-[var(--mj-text-primary)] tabular-nums">
                            <AnimatedCount value={isKpiHardError ? null : completedCount} suffix={` ${KPI_DEFINITIONS.approved_done.shortLabel}`} isLoading={showLoadingPlaceholder} /> · <AnimatedCount value={isKpiHardError ? null : counts.closed} suffix={` ${KPI_DEFINITIONS.closed.shortLabel}`} isLoading={showLoadingPlaceholder} /> / <AnimatedCount value={isKpiHardError ? null : counts.totalToday} isLoading={showLoadingPlaceholder} />
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--mj-primary-interactive)] transition-all duration-300"
                            style={{ width: `${completionPct ?? 0}%` }}
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5 mj-mono-sm tabular-nums pt-2 border-t border-[var(--mj-border-card)]">
                    <button
                      type="button"
                      aria-current={activeFilterKey === 'approved' ? 'location' : undefined}
                      onClick={e => {
                        e.stopPropagation();
                        resolvedDrillDown('approved');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[var(--mj-stitch-ok-fg)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                        activeFilterKey === 'approved'
                          ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] font-bold'
                          : 'hover:underline'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-success-dot)] shrink-0" />
                      <span>
                        {KPI_DEFINITIONS.approved.label}: <AnimatedCount value={isKpiHardError ? null : counts.approved} isLoading={showLoadingPlaceholder} /> (<AnimatedCount value={approvalPct} suffix="%" isLoading={showLoadingPlaceholder} />)
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-current={activeFilterKey === 'revision_rejected' ? 'location' : undefined}
                      onClick={e => {
                        e.stopPropagation();
                        resolvedDrillDown('revision_rejected');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[var(--mj-stitch-danger-fg)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                        activeFilterKey === 'revision_rejected'
                          ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] font-bold'
                          : 'hover:underline'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-danger-dot)] shrink-0" />
                      <span>
                        {KPI_DEFINITIONS.revision_rejected.label}: <AnimatedCount value={isKpiHardError ? null : counts.revisionRejected} isLoading={showLoadingPlaceholder} />
                      </span>
                    </button>
                  </div>
                </div>

                {/* Telemetry Card 3: Field Check-in & Sync Status */}
                <div
                  role="button"
                  tabIndex={isCheckInLoading ? -1 : 0}
                  aria-disabled={isCheckInLoading || undefined}
                  aria-busy={isCheckInLoading || undefined}
                  aria-current={isCheckInSelected ? 'location' : undefined}
                  data-selected={isCheckInSelected ? 'true' : undefined}
                  onClick={() => triggerTelemetryDrillDown('checked_in_progress')}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      if (e.target !== e.currentTarget) return;
                      e.preventDefault();
                      triggerTelemetryDrillDown('checked_in_progress');
                    }
                  }}
                  className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive mj-field-execution-card flex flex-col justify-between gap-2 sm:gap-2.5 cursor-pointer text-left ${
                    isCheckInSelected ? 'mj-stitch-kpi-card--selected' : ''
                  } ${isCheckInLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] flex items-center justify-center shrink-0 transition-colors ${
                          isCheckInLoading
                            ? 'bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)]'
                            : isCheckInSelected
                            ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)]'
                            : 'bg-[var(--mj-stitch-info-bg)] text-[var(--mj-stitch-info-fg)]'
                        }`}
                      >
                        {isCheckInLoading ? (
                          <span aria-hidden="true" className="material-symbols-outlined text-[17px] sm:text-[18px] animate-spin">progress_activity</span>
                        ) : (
                          <span aria-hidden="true" className="material-symbols-outlined text-[17px] sm:text-[18px]">engineering</span>
                        )}
                      </div>
                      <span className={`mj-title-sm leading-snug break-words ${isCheckInSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                        {KPI_DEFINITIONS.checked_in_progress.label}
                      </span>
                    </div>
                    {isCheckInLoading ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)] border border-[var(--mj-border-card)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap shrink-0">
                        Memuat...
                      </span>
                    ) : isCheckInSelected ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap shrink-0">
                        <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[11px] sm:text-[12px]">check_circle</span>
                        <span>Dipilih</span>
                      </span>
                    ) : (
                      <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                        arrow_outward
                      </span>
                    )}
                  </div>

                  {isCheckInLoading ? (
                    <div className="space-y-1.5 py-0.5" aria-busy="true">
                      <div className="h-6 sm:h-7 w-24 rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
                      <div className="h-8 w-full rounded-xl bg-[var(--mj-surface-soft)] animate-pulse" />
                    </div>
                  ) : (
                    <>
                      <h2 className={`mj-display-kpi-mobile tabular-nums ${isCheckInSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                        <AnimatedCount value={isKpiHardError ? null : counts.checkedInProgress} suffix=" On-Site" isLoading={showLoadingPlaceholder} />
                      </h2>

                      <button
                        type="button"
                        aria-current={activeFilterKey === 'not_checked_in' ? 'location' : undefined}
                        onClick={e => {
                          e.stopPropagation();
                          resolvedDrillDown('not_checked_in');
                        }}
                        className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between mj-mono-sm tabular-nums transition-all cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                          activeFilterKey === 'not_checked_in'
                            ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] text-[var(--mj-on-surface-selected)]'
                            : 'bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] hover:border-[var(--mj-border-hover)]'
                        }`}
                      >
                        <span className={activeFilterKey === 'not_checked_in' ? 'text-[var(--mj-on-surface-selected)] font-semibold' : 'text-[var(--mj-text-secondary)]'}>
                          {KPI_DEFINITIONS.not_checked_in.label}:
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-bold text-[var(--mj-text-primary)]">
                          {activeFilterKey === 'not_checked_in' ? (
                            <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[12px] text-[var(--mj-primary-interactive)]">check_circle</span>
                          ) : !isKpiHardError && counts.notCheckedIn > 0 ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-warning-dot)] shrink-0" />
                          ) : null}
                          <AnimatedCount value={isKpiHardError ? null : counts.notCheckedIn} suffix=" WO" isLoading={showLoadingPlaceholder} />
                        </span>
                      </button>
                    </>
                  )}

                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onNavigate(roleActionTarget);
                      }}
                      className="mj-tactile-btn-primary flex-1 px-2.5 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-xl mj-label-lg inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>Buka Workspace WO</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        handleCloudSyncClick();
                      }}
                      disabled={isSyncingNow}
                      aria-label="Sinkronisasi data"
                      className="mj-tactile-btn-secondary px-2.5 py-1.5 min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] rounded-xl text-xs inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Live Work Order Queue Table / Mobile Priority Cards */}
          <div className="space-y-3">
            <div className="rounded-2xl border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)] px-4 sm:px-5 py-3.5 bg-[var(--mj-surface-card)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-sm sm:text-base font-bold text-[var(--mj-text-primary)]">
                  Antrean Prioritas Work Order Aktif ({priorityQueueTickets.length} Teratas)
                </h3>
                <p className="text-xs text-[var(--mj-text-secondary)]">
                  Menampilkan tiket aktif sesuai scope peran {currentUser.role.replace('_', ' ')}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(roleActionTarget)}
                className="mj-tactile-btn-secondary px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Lihat Semua WO</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <ResponsiveDataTable<Ticket>
              data={priorityQueueTickets}
              getRowKey={t => t.id}
              stickyHeader={false}
              mobileTitle={t => <span className="font-mono text-[var(--mj-brand-text)]">{t.woNumber}</span>}
              mobileSubtitle={t => `${t.customerName} • ${t.slotTime || t.appointmentDate || todayWIB}`}
              mobileStatus={t => (
                <>
                  <StatusApprovalBadge
                    status={t.approvalStatus}
                    dispatchApprovalStatus={t.dispatchApprovalStatus}
                    woAgentStatus={t.statusWOAgent}
                    reportStatus={t.reportStatusLabel}
                  />
                  <StatusInstallerBadge status={t.statusWOInstaller} />
                </>
              )}
              onRowClick={onSelectTicket ? t => onSelectTicket(t, 'overview') : undefined}
              getRowActions={t => {
                if (!onSelectTicket) return [];
                const items: DropdownActionItem[] = [
                  {
                    id: 'detail',
                    label: 'Buka Detail WO (17 Section)',
                    icon: <Eye className="w-3.5 h-3.5" />,
                    tone: 'primary',
                    onClick: () => onSelectTicket(t, 'overview')
                  },
                  {
                    id: 'chat',
                    label: 'Buka LiveChat WO',
                    icon: <MessageSquare className="w-3.5 h-3.5" />,
                    onClick: () => onSelectTicket(t, 'chat')
                  }
                ];
                return items;
              }}
              desktopActionHeader="ACTION"
              emptyState={{
                title: 'Belum ada Work Order aktif',
                description: 'Belum ada Work Order aktif dalam scope Anda saat ini.'
              }}
              columns={
                [
                  {
                    key: 'woNumber',
                    label: 'WO Number',
                    priority: 'hidden_mobile',
                    tdClassName: 'font-mono font-bold text-[var(--mj-brand-text)] whitespace-nowrap',
                    render: t => t.woNumber
                  },
                  {
                    key: 'customerName',
                    label: 'Pelanggan',
                    priority: 'hidden_mobile',
                    render: t => (
                      <div>
                        <div className="font-semibold text-[var(--mj-text-primary)] truncate max-w-[180px]">
                          {t.customerName}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--mj-text-muted)]">
                          {t.slotTime || t.appointmentDate || todayWIB}
                        </div>
                      </div>
                    )
                  },
                  {
                    key: 'vendorArea',
                    label: 'Vendor & Area',
                    priority: 'primary',
                    render: t => (
                      <div className="text-[var(--mj-text-secondary)]">
                        <div className="font-medium truncate max-w-[170px]">{t.contactorName || '-'}</div>
                        <div className="text-[11px] text-[var(--mj-text-muted)]">{t.area || '-'}</div>
                      </div>
                    )
                  },
                  {
                    key: 'installerName',
                    label: 'Teknisi',
                    priority: 'primary',
                    render: t =>
                      t.installerName ? (
                        <span className="font-semibold text-[var(--mj-text-primary)]">{t.installerName}</span>
                      ) : (
                        <span className="italic text-[var(--mj-status-warning-text)] font-semibold">Belum Assign</span>
                      )
                  },
                  {
                    key: 'status',
                    label: 'Status',
                    priority: 'hidden_mobile',
                    render: t => (
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusApprovalBadge
                          status={t.approvalStatus}
                          dispatchApprovalStatus={t.dispatchApprovalStatus}
                          woAgentStatus={t.statusWOAgent}
                          reportStatus={t.reportStatusLabel}
                        />
                        <StatusInstallerBadge status={t.statusWOInstaller} />
                      </div>
                    )
                  },
                  {
                    key: 'address',
                    label: 'Alamat',
                    priority: 'secondary',
                    tdClassName: 'hidden',
                    thClassName: 'hidden',
                    render: t => t.address || '-'
                  }
                ] as ResponsiveColumn<Ticket>[]
              }
            />
          </div>
        </div>
      )}
    </section>
  );
};
