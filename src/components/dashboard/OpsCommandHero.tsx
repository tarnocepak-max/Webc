import React, { useMemo, useState } from 'react';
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
    setActiveKpiDrilldown,
    setKpiContractorFilter,
    setKpiAreaFilter,
    toast
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const { triggerRefresh } = useAnimation();

  const [isSyncingNow, setIsSyncingNow] = useState(false);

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
  const priorityQueueTickets = useMemo(() => {
    return scopedTickets
      .filter(
        t =>
          !t.isArchived &&
          !t.isDeleted &&
          getTicketAppointmentDate(t) === todayWIB &&
          matchesContractorAndAreaFilterCanonical(t, kpiContractorFilter, kpiAreaFilter)
      )
      .slice()
      .sort((a, b) => {
        const aNeed = a.approvalStatus === 'BUTUH APPROVAL' ? 0 : 1;
        const bNeed = b.approvalStatus === 'BUTUH APPROVAL' ? 0 : 1;
        if (aNeed !== bNeed) return aNeed - bNeed;
        return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
      })
      .slice(0, 6);
  }, [scopedTickets, todayWIB, kpiContractorFilter, kpiAreaFilter]);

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

      {/* TAB 1: WO DISTRIBUTION MIX (SUPERADMIN), KPI CARDS, THEN ROLE-ADAPTIVE WORKSPACE */}
      {activeView === 'overview' && (
        <>
          {currentUser.role === 'super_admin' && (
            <WoDistributionMixCard
              counts={counts}
              freshnessStatus={freshnessStatus}
              isLoading={showLoadingPlaceholder}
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
        <div className="space-y-8 animate-in fade-in duration-200">
          {/* 3-Card Telemetry Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
            {/* Telemetry Card 1: Total Operational Today + SVG Sparkline */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => onDrillDown?.('total_today')}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onDrillDown?.('total_today');
                }
              }}
              className="mj-stitch-kpi-card mj-stitch-kpi-card--interactive flex flex-col justify-between gap-3 cursor-pointer text-left"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-[12px] bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)] flex items-center justify-center shrink-0">
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">assignment</span>
                  </div>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.total_today.label}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full mj-label-sm tabular-nums ${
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
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[18px]">
                    arrow_outward
                  </span>
                </div>
              </div>

              <h2 className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                <AnimatedCount value={isKpiHardError ? null : counts.totalToday} suffix=" WO" isLoading={showLoadingPlaceholder} />
              </h2>

              {sparklineData ? (
                <svg viewBox="0 0 200 42" className="w-full h-11 overflow-visible" aria-label="Pipeline WO Sparkline">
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
                <div className="h-11 rounded-lg bg-[var(--mj-surface-soft)] border border-dashed border-[var(--mj-border-card)] flex items-center justify-center px-2 mj-body-sm text-[var(--mj-text-secondary)]">
                  Grafik KPI live tidak tersedia (ERROR)
                </div>
              )}

              <div className="flex items-center justify-between mj-mono-sm text-[var(--mj-text-secondary)] tabular-nums pt-2.5 border-t border-[var(--mj-border-card)]">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('assigned');
                  }}
                  className="hover:underline hover:text-[var(--mj-primary-interactive)] cursor-pointer"
                >
                  {KPI_DEFINITIONS.assigned.label}: <AnimatedCount value={isKpiHardError ? null : counts.assigned} isLoading={showLoadingPlaceholder} />
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('unassigned');
                  }}
                  className="hover:underline hover:text-[var(--mj-primary-interactive)] cursor-pointer"
                >
                  {KPI_DEFINITIONS.unassigned.label}: <AnimatedCount value={isKpiHardError ? null : counts.unassigned} isLoading={showLoadingPlaceholder} />
                </button>
              </div>
            </div>

            {/* Telemetry Card 2: Dispatch Review & Approval Funnel */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => onDrillDown?.('butuh_approval')}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onDrillDown?.('butuh_approval');
                }
              }}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--interactive flex flex-col justify-between gap-3 cursor-pointer text-left ${
                !isKpiHardError && counts.butuhApproval > 0
                  ? 'border-[var(--mj-status-warning-border)]'
                  : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
                      !isKpiHardError && counts.butuhApproval > 0
                        ? 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)]'
                        : 'bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)]'
                    }`}
                  >
                    <ClipboardCheck className="w-[18px] h-[18px]" />
                  </span>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.butuh_approval.label}
                  </span>
                </div>
                <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[18px] shrink-0 mt-0.5">
                  arrow_outward
                </span>
              </div>

              <h2 className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                <AnimatedCount value={isKpiHardError ? null : counts.butuhApproval} suffix=" Antrean" isLoading={showLoadingPlaceholder} />
              </h2>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between mj-body-sm">
                  <span className="text-[var(--mj-text-secondary)]">
                    {KPI_DEFINITIONS.approved_done.shortLabel} / {KPI_DEFINITIONS.closed.shortLabel} Dispatch
                  </span>
                  <span className="mj-mono-sm font-semibold text-[var(--mj-text-primary)] tabular-nums">
                    <AnimatedCount value={isKpiHardError ? null : completedCount} suffix={` ${KPI_DEFINITIONS.approved_done.shortLabel}`} isLoading={showLoadingPlaceholder} /> · <AnimatedCount value={isKpiHardError ? null : counts.closed} suffix={` ${KPI_DEFINITIONS.closed.shortLabel}`} isLoading={showLoadingPlaceholder} /> / <AnimatedCount value={isKpiHardError ? null : counts.totalToday} isLoading={showLoadingPlaceholder} />
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--mj-primary-interactive)] transition-all duration-300"
                    style={{ width: `${completionPct ?? 0}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between mj-mono-sm tabular-nums pt-2.5 border-t border-[var(--mj-border-card)]">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('approved');
                  }}
                  className="inline-flex items-center gap-1.5 text-[var(--mj-stitch-ok-fg)] hover:underline cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-success-dot)] shrink-0" />
                  <span>
                    {KPI_DEFINITIONS.approved.label}: <AnimatedCount value={isKpiHardError ? null : counts.approved} isLoading={showLoadingPlaceholder} /> (<AnimatedCount value={approvalPct} suffix="%" isLoading={showLoadingPlaceholder} />)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('revision_rejected');
                  }}
                  className="inline-flex items-center gap-1.5 text-[var(--mj-stitch-danger-fg)] hover:underline cursor-pointer"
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
              tabIndex={0}
              onClick={() => onDrillDown?.('checked_in_progress')}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onDrillDown?.('checked_in_progress');
                }
              }}
              className="mj-stitch-kpi-card mj-stitch-kpi-card--interactive mj-field-execution-card flex flex-col justify-between gap-3 cursor-pointer text-left"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-[12px] bg-[var(--mj-stitch-info-bg)] text-[var(--mj-stitch-info-fg)] flex items-center justify-center shrink-0">
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">engineering</span>
                  </div>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.checked_in_progress.label}
                  </span>
                </div>
                <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[18px] shrink-0 mt-0.5">
                  arrow_outward
                </span>
              </div>

              <h2 className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                <AnimatedCount value={isKpiHardError ? null : counts.checkedInProgress} suffix=" On-Site" isLoading={showLoadingPlaceholder} />
              </h2>

              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onDrillDown?.('not_checked_in');
                }}
                className="w-full px-3 py-2 rounded-xl bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] flex items-center justify-between mj-mono-sm tabular-nums hover:border-[var(--mj-border-hover)] transition-colors cursor-pointer text-left"
              >
                <span className="text-[var(--mj-text-secondary)]">{KPI_DEFINITIONS.not_checked_in.label}:</span>
                <span className="inline-flex items-center gap-1.5 font-bold text-[var(--mj-text-primary)]">
                  {!isKpiHardError && counts.notCheckedIn > 0 && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-warning-dot)] shrink-0" />
                  )}
                  <AnimatedCount value={isKpiHardError ? null : counts.notCheckedIn} suffix=" WO" isLoading={showLoadingPlaceholder} />
                </span>
              </button>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onNavigate(roleActionTarget);
                  }}
                  className="mj-tactile-btn-primary flex-1 px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl mj-label-lg inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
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
                  className="mj-tactile-btn-secondary px-3 py-2 min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl text-xs inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>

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
