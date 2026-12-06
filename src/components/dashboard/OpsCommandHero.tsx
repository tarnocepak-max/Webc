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
import { computeClientKpiSummary } from '../../services/woLifecycleService';
import { formatAppointmentDateDisplay, getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { StatusApprovalBadge, StatusInstallerBadge } from '../common/Badge';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { DropdownActionItem } from '../common/ActionDropdownMenu';
import { StitchOpsCommandCenter } from './StitchOpsCommandCenter';
import { StitchDispatchWorkspace } from './StitchDispatchWorkspace';
import { DispatchVerificationDesk } from './DispatchVerificationDesk';
import { DashboardCommandHub, CommandHubAction, CommandHubSummaryMetric } from './DashboardCommandHub';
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
    isKpiLoading,
    isDataLoading,
    overdueSummary,
    todayWIB,
    refreshDatabaseData,
    refreshKpiSummary,
    hasPermission,
    kpiContractorFilter,
    kpiAreaFilter,
    setActiveKpiDrilldown,
    setKpiContractorFilter,
    setKpiAreaFilter
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const { triggerRefresh } = useAnimation();

  const [isSyncingNow, setIsSyncingNow] = useState(false);

  const effectiveSummary: WOKpiSummary = useMemo(() => {
    const fallback = computeClientKpiSummary(scopedTickets, currentUser, {
      dateWIB: todayWIB,
      contractorFilter: kpiContractorFilter,
      areaFilter: kpiAreaFilter
    });

    if (
      kpiSummary &&
      kpiSummary.dateWIB === todayWIB &&
      kpiSummary.contractorFilter === kpiContractorFilter &&
      kpiSummary.areaFilter === kpiAreaFilter
    ) {
      return kpiSummary;
    }

    return fallback;
  }, [kpiSummary, scopedTickets, currentUser, todayWIB, kpiContractorFilter, kpiAreaFilter]);

  const counts = effectiveSummary.counts;
  const completedCount = counts.approvedDone ?? 0;
  const approvalPct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approved / counts.totalToday) * 100)) : counts.approvalRatePct || 0;
  const completionPct =
    counts.totalToday > 0 ? Math.min(100, Math.round((completedCount / counts.totalToday) * 100)) : counts.completionRatePct || 0;

  // Build real 7-point hourly/status distribution curve from scopedTickets (zero fabricated metrics)
  const sparklineData = useMemo(() => {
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
  }, [counts]);

  // Active priority Work Orders from scopedTickets (strictly Today WIB — overdue WOs live in OVERDUE WO menu)
  const priorityQueueTickets = useMemo(() => {
    return scopedTickets
      .filter(t => !t.isArchived && !t.isDeleted && getTicketAppointmentDate(t) === todayWIB)
      .slice()
      .sort((a, b) => {
        const aNeed = a.approvalStatus === 'BUTUH APPROVAL' ? 0 : 1;
        const bNeed = b.approvalStatus === 'BUTUH APPROVAL' ? 0 : 1;
        if (aNeed !== bNeed) return aNeed - bNeed;
        return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
      })
      .slice(0, 6);
  }, [scopedTickets, todayWIB]);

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
    if (onDrillDown) {
      onDrillDown(filterKey, filters);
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
      contractor: filters?.contractor,
      area: filters?.area
    });
    onNavigate(roleActionTarget);
  };

  const commandHubConfig = useMemo(() => {
    const formattedDate = formatAppointmentDateDisplay(todayWIB) || todayWIB;
    const isDispatch = currentUser.role === 'dispatch';
    const canImport = currentUser.role === 'super_admin' || hasPermission('import_data');
    const canSystemHealth = currentUser.role === 'super_admin' || hasPermission('system_health');

    if (isDispatch) {
      const primaryAction: CommandHubAction = {
        id: 'dispatch_verification',
        label: 'Antrean Verifikasi QC',
        icon: <ClipboardCheck className="w-4 h-4" />,
        badgeCount: counts.butuhApproval,
        onClick: () => onChangeView('verification')
      };

      const quickActions: CommandHubAction[] = [
        {
          id: 'dispatch_tickets',
          label: 'Ticket MyRepublic',
          icon: <TicketIcon className="w-3.5 h-3.5" />,
          onClick: () => onNavigate('tickets')
        },
        ...(canImport
          ? [
              {
                id: 'dispatch_import',
                label: 'Import WO',
                icon: <CloudDownload className="w-3.5 h-3.5" />,
                onClick: () => onNavigate('import')
              }
            ]
          : []),
        {
          id: 'dispatch_overdue',
          label: 'Overdue WO',
          icon: <AlertTriangle className="w-3.5 h-3.5" />,
          badgeCount: overdueSummary.totalOverdue,
          onClick: () => onNavigate('overdue_wo')
        },
        {
          id: 'dispatch_sameday',
          label: 'Sameday Input',
          icon: <Zap className="w-3.5 h-3.5" />,
          onClick: () => onNavigate('form_sameday')
        }
      ];

      const summaryMetrics: CommandHubSummaryMetric[] = [
        {
          id: 'dispatch_today',
          label: 'Active Today',
          value: counts.totalToday,
          valueSuffix: ' WO',
          hint: `${counts.assigned} Assigned`,
          isLoading: showLoadingPlaceholder,
          onClick: () => resolvedDrillDown('total_today')
        },
        {
          id: 'dispatch_checkin',
          label: 'On-Site',
          value: counts.checkedInProgress,
          hint: `${completionPct}% Done`,
          tone: 'accent',
          isLoading: showLoadingPlaceholder,
          onClick: () => resolvedDrillDown('checked_in_progress')
        },
        {
          id: 'dispatch_overdue',
          label: 'Overdue',
          value: overdueSummary.totalOverdue,
          hint: overdueSummary.totalOverdue > 0 ? 'Perlu Triage' : 'Aman',
          tone: overdueSummary.totalOverdue > 0 ? 'danger' : 'success',
          isLoading: showLoadingPlaceholder,
          onClick: () => onNavigate('overdue_wo')
        }
      ];

      return {
        headline: currentUser.name ? `Operasional Dispatch · ${currentUser.name}` : 'Pusat Kendali Dispatch',
        metadataItems: [
          formattedDate,
          kpiAreaFilter !== 'ALL' ? `Area: ${kpiAreaFilter}` : currentUser.area ? `Area: ${currentUser.area}` : null,
          kpiContractorFilter !== 'ALL' ? `Vendor: ${kpiContractorFilter}` : null
        ],
        primaryAction,
        quickActions,
        summaryMetrics
      };
    }

    // Superadmin (and central fallback)
    const primaryAction: CommandHubAction = canImport
      ? {
          id: 'admin_import',
          label: '+ Import Data WO',
          icon: <CloudDownload className="w-4 h-4" />,
          onClick: () => onNavigate('import')
        }
      : {
          id: 'admin_tickets',
          label: 'Buka Master WO',
          icon: <Layers className="w-4 h-4" />,
          onClick: () => onNavigate('tickets')
        };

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
              onClick: () => onNavigate('system_health')
            }
          ]
        : []),
      {
        id: 'admin_overdue',
        label: 'Overdue WO',
        icon: <AlertTriangle className="w-3.5 h-3.5" />,
        badgeCount: overdueSummary.totalOverdue,
        onClick: () => onNavigate('overdue_wo')
      },
      {
        id: 'admin_tickets_nav',
        label: 'Ticket Master',
        icon: <TicketIcon className="w-3.5 h-3.5" />,
        onClick: () => onNavigate('tickets')
      }
    ];

    const summaryMetrics: CommandHubSummaryMetric[] = [
      {
        id: 'admin_today',
        label: 'WO Hari Ini',
        value: counts.totalToday,
        hint: `${effectiveSummary.byVendor.length} Mitra`,
        isLoading: showLoadingPlaceholder,
        onClick: () => resolvedDrillDown('total_today')
      },
      {
        id: 'admin_done',
        label: 'Approved Done',
        value: completedCount,
        hint: `${completionPct}% Selesai`,
        tone: 'success',
        isLoading: showLoadingPlaceholder,
        onClick: () => resolvedDrillDown('approved_done')
      },
      {
        id: 'admin_qa',
        label: 'Antrean QA',
        value: counts.butuhApproval,
        hint: counts.butuhApproval > 0 ? 'Menunggu Review' : 'Clear',
        tone: counts.butuhApproval > 0 ? 'warning' : 'default',
        isLoading: showLoadingPlaceholder,
        onClick: () => onChangeView('verification')
      }
    ];

    return {
      headline: currentUser.name ? `Kendali Operasional · ${currentUser.name}` : 'Kendali Operasional MoraJaws',
      metadataItems: [
        formattedDate,
        kpiContractorFilter !== 'ALL' ? `Vendor: ${kpiContractorFilter}` : null,
        kpiAreaFilter !== 'ALL' ? `Area: ${kpiAreaFilter}` : null,
        `${effectiveSummary.byVendor.length} Vendor Terpantau`
      ],
      primaryAction,
      quickActions,
      summaryMetrics
    };
  }, [
    currentUser,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    hasPermission,
    counts,
    completedCount,
    completionPct,
    overdueSummary.totalOverdue,
    effectiveSummary.byVendor.length,
    showLoadingPlaceholder
  ]);

  return (
    <section aria-label="MoraJaws Ops Command Center" className="space-y-4">
      {/* Position #1: Universal Dashboard Command Hub (Strictly before all KPI cards & analytics) */}
      <DashboardCommandHub
        role={currentUser.role}
        headline={commandHubConfig.headline}
        metadataItems={commandHubConfig.metadataItems}
        isSyncing={isSyncingNow}
        onSyncClick={handleCloudSyncClick}
        primaryAction={commandHubConfig.primaryAction}
        quickActions={commandHubConfig.quickActions}
        summaryMetrics={commandHubConfig.summaryMetrics}
      />

      {/* Compact Workspace View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Ops Command View Switcher"
          className="mj-tactile-tab-bar p-1 flex flex-wrap sm:flex-nowrap items-center gap-1 max-w-full overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'overview'}
            onClick={() => onChangeView('overview')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              activeView === 'overview'
                ? 'mj-tactile-tab-active'
                : 'text-[var(--theme-text-secondary)] dark:text-[#cabde8] hover:text-[var(--theme-text-primary)] dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/5'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#dab9ff]" />
            <span>Operations Overview</span>
          </button>

          {(currentUser.role === 'super_admin' || currentUser.role === 'dispatch') && (
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'verification'}
              onClick={() => onChangeView('verification')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                activeView === 'verification'
                  ? 'mj-tactile-tab-active'
                  : 'text-[var(--theme-text-secondary)] dark:text-[#cabde8] hover:text-[var(--theme-text-primary)] dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/5'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#dab9ff]" />
              <span>Antrean Verifikasi QC</span>
              {counts.butuhApproval > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#D45B66] dark:bg-[#DC4C5A] text-white font-mono text-[10px] tabular-nums">
                  <AnimatedCount value={counts.butuhApproval} isLoading={showLoadingPlaceholder} />
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'queue'}
            onClick={() => onChangeView('queue')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              activeView === 'queue'
                ? 'mj-tactile-tab-active'
                : 'text-[var(--theme-text-secondary)] dark:text-[#cabde8] hover:text-[var(--theme-text-primary)] dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/5'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#dab9ff]" />
            <span>Live Queue &amp; Dispatch</span>
            <span className="px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#35105e] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-mono text-[10px] tabular-nums">
              <AnimatedCount value={counts.totalToday} isLoading={showLoadingPlaceholder} />
            </span>
          </button>
        </div>
      </div>

      {/* TAB 1: KPI CARDS FIRST BELOW COMMAND HUB, THEN ROLE-ADAPTIVE WORKSPACE */}
      {activeView === 'overview' && (
        <>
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
          onNavigate={onNavigate}
          onSelectTicket={onSelectTicket}
          onOpenWhatsApp={onOpenWhatsApp}
        />
      )}

      {/* TAB 2: LIVE QUEUE & DISPATCH TELEMETRY */}
      {activeView === 'queue' && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* 3-Card Telemetry Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
              className="mj-tactile-card p-5 border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-3 hover:border-[var(--theme-primary)]/60 dark:hover:border-[#A78BFA]/60 hover:-translate-y-0.5 transition-all cursor-pointer text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                    TODAY OPERATIONAL VOLUME
                  </span>
                  <h2 className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white font-mono tabular-nums mt-0.5">
                    <AnimatedCount value={counts.totalToday} suffix=" WO" isLoading={showLoadingPlaceholder} />
                  </h2>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-[#E4F5EC] dark:bg-emerald-950/60 text-[#218A63] dark:text-emerald-300 font-mono text-[10px] font-bold tabular-nums">
                  <AnimatedCount value={completionPct} suffix="% Done" isLoading={showLoadingPlaceholder} />
                </span>
              </div>

              <svg viewBox="0 0 200 42" className="w-full h-11 overflow-visible" aria-label="Pipeline WO Sparkline">
                <defs>
                  <linearGradient id="mj-ops-spark" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="var(--theme-primary)" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="var(--theme-secondary)" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path d={sparklineData.areaPath} fill="url(#mj-ops-spark)" />
                <path d={sparklineData.linePath} fill="none" stroke="var(--theme-primary)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                {sparklineData.pts.map((pt, idx) => (
                  <circle key={idx} cx={pt.x} cy={pt.y} r="2.5" className="fill-[var(--theme-primary-deep)] dark:fill-[#dab9ff]" />
                ))}
              </svg>

              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#cabde8] tabular-nums pt-1 border-t border-[var(--theme-border)] dark:border-[#35105e]">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('assigned');
                  }}
                  className="hover:underline hover:text-[var(--theme-primary-deep)] dark:hover:text-[#DAB9FF] cursor-pointer"
                >
                  Assigned: <AnimatedCount value={counts.assigned} isLoading={showLoadingPlaceholder} />
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('unassigned');
                  }}
                  className="hover:underline hover:text-[var(--theme-primary-deep)] dark:hover:text-[#DAB9FF] cursor-pointer"
                >
                  Belum Assign: <AnimatedCount value={counts.unassigned} isLoading={showLoadingPlaceholder} />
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
              className="mj-tactile-card p-5 border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-3 hover:border-[var(--theme-primary)]/60 dark:hover:border-[#A78BFA]/60 hover:-translate-y-0.5 transition-all cursor-pointer text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--theme-primary)] dark:text-[#dab9ff]">
                    DISPATCH APPROVAL FUNNEL
                  </span>
                  <h2 className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white font-mono tabular-nums mt-0.5">
                    <AnimatedCount value={counts.butuhApproval} suffix=" Antrean" isLoading={showLoadingPlaceholder} />
                  </h2>
                </div>
                <span className="p-2 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                  <ClipboardCheck className="w-4 h-4" />
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-[var(--theme-text-secondary)] dark:text-[#cabde8]">Done / Closed Dispatch</span>
                  <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] tabular-nums">
                    <AnimatedCount value={completedCount} suffix=" Done" isLoading={showLoadingPlaceholder} /> · <AnimatedCount value={counts.closed} suffix=" Closed" isLoading={showLoadingPlaceholder} /> / <AnimatedCount value={counts.totalToday} isLoading={showLoadingPlaceholder} />
                  </span>
                </div>
                <div className="mj-tactile-well h-2.5 w-full overflow-hidden p-0.5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[var(--theme-primary)] to-[#218A63] dark:from-[#7135b5] dark:to-[#16a36a] transition-all duration-500"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#cabde8] tabular-nums pt-1 border-t border-[var(--theme-border)] dark:border-[#35105e]">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('approved');
                  }}
                  className="text-[#218A63] dark:text-emerald-300 hover:underline cursor-pointer"
                >
                  Approved: <AnimatedCount value={counts.approved} isLoading={showLoadingPlaceholder} /> (<AnimatedCount value={approvalPct} suffix="%" isLoading={showLoadingPlaceholder} />)
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDrillDown?.('revision_rejected');
                  }}
                  className="text-[#9B2C37] dark:text-rose-300 hover:underline cursor-pointer"
                >
                  Revisi: <AnimatedCount value={counts.revisionRejected} isLoading={showLoadingPlaceholder} />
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
              className="mj-tactile-card p-5 border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-3 flex flex-col justify-between hover:border-[#2E7D8B]/60 dark:hover:border-[#A78BFA]/60 hover:-translate-y-0.5 transition-all cursor-pointer text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#2E7D8B] dark:text-teal-300">
                    FIELD EXECUTION
                  </span>
                  <h2 className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white font-mono tabular-nums mt-0.5">
                    <AnimatedCount value={counts.checkedInProgress} suffix=" On-Site" isLoading={showLoadingPlaceholder} />
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onDrillDown?.('not_checked_in');
                }}
                className="mj-tactile-well w-full p-2.5 flex items-center justify-between text-[11px] font-mono tabular-nums hover:ring-1 hover:ring-[#C88735]/40 cursor-pointer text-left"
              >
                <span className="text-[var(--theme-text-secondary)] dark:text-[#cabde8]">Belum Check-in:</span>
                <span className="font-bold text-[#9D661F] dark:text-amber-300">
                  <AnimatedCount value={counts.notCheckedIn} suffix=" WO" isLoading={showLoadingPlaceholder} />
                </span>
              </button>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate(roleActionTarget)}
                  className="mj-tactile-btn-primary flex-1 px-3 py-2 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Buka Workspace WO</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCloudSyncClick}
                  disabled={isSyncingNow}
                  aria-label="Sinkronisasi data"
                  className="mj-tactile-btn-secondary px-3 py-2 rounded-lg text-xs inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          {/* Live Work Order Queue Table / Mobile Priority Cards */}
          <div className="space-y-3">
            <div className="mj-tactile-card border border-[var(--theme-border)] dark:border-[#3b1d78] px-4 sm:px-5 py-3.5 bg-[var(--theme-surface-soft)] dark:bg-[#1a0f30] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Antrean Prioritas Work Order Aktif ({priorityQueueTickets.length} Teratas)
                </h3>
                <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                  Menampilkan tiket aktif sesuai scope peran {currentUser.role.replace('_', ' ')}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(roleActionTarget)}
                className="mj-tactile-btn-secondary px-3.5 py-2 min-h-[38px] rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Lihat Semua WO</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <ResponsiveDataTable<Ticket>
              data={priorityQueueTickets}
              getRowKey={t => t.id}
              stickyHeader={false}
              mobileTitle={t => <span className="font-mono text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{t.woNumber}</span>}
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
                    tdClassName: 'font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] whitespace-nowrap',
                    render: t => t.woNumber
                  },
                  {
                    key: 'customerName',
                    label: 'Pelanggan',
                    priority: 'hidden_mobile',
                    render: t => (
                      <div>
                        <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate max-w-[180px]">
                          {t.customerName}
                        </div>
                        <div className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-[#cabde8]">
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
                      <div className="text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                        <div className="font-medium truncate max-w-[170px]">{t.contactorName || '-'}</div>
                        <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80">{t.area || '-'}</div>
                      </div>
                    )
                  },
                  {
                    key: 'installerName',
                    label: 'Teknisi',
                    priority: 'primary',
                    render: t =>
                      t.installerName ? (
                        <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">{t.installerName}</span>
                      ) : (
                        <span className="italic text-[#C88735] dark:text-amber-300 font-semibold">Belum Assign</span>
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
