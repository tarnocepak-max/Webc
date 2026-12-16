import React, { useMemo } from 'react';
import {
  KpiFreshnessStatus,
  Ticket,
  WOKpiFilterKey,
  WOKpiSummary
} from '../../types/index.ts';
import {
  dedupeTicketsByCanonicalId,
  getTicketCanonicalApprovalStatus,
  getTicketCanonicalReportStatus,
  getTicketDispatchWoAgentOutcome,
  isTicketCheckedIn,
  isTicketClosed
} from '../../services/woLifecycleService.ts';
import { AnimatedCount } from '../common/AnimatedCount';

export interface TotalWoDonutSegmentInput {
  key: string;
  label: string;
  count: number;
  color: string;
  dotClass?: string;
  filterKey?: WOKpiFilterKey;
}

export interface ComputedDonutArc extends TotalWoDonutSegmentInput {
  pct: number;
  dashArray: string;
  dashOffset: number;
}

export interface TotalWoDonutActionItem {
  key?: string;
  label: string;
  count: number | null;
  dot: string;
  filter: WOKpiFilterKey;
}

export interface TotalWoDonutIndicatorProps {
  /** Total Work Order count strictly within the active role's scope */
  totalWo: number;
  /** Completed Work Order count following Superadmin definition (`approvedDone`) */
  completedCount: number;
  /** Optional pre-scoped today tickets for exact mutually-exclusive lifecycle segmentation */
  tickets?: Ticket[];
  /** Optional canonical KPI counts fallback when full ticket list is not local */
  counts?: WOKpiSummary['counts'];
  /** Optional prebuilt mutually-exclusive segments (overrides automatic derivation) */
  segments?: TotalWoDonutSegmentInput[];
  freshnessStatus?: KpiFreshnessStatus;
  isLoading?: boolean;
  /** Card header title (matches Superadmin "WO Distribution Mix" by default) */
  title?: string;
  /** Right pill badge label (matches Superadmin "Today" by default) */
  badgeLabel?: string;
  /** Scope hint text rendered in subtitle when LIVE/ESTIMASI/STALE */
  scopeLabel?: string;
  /** Optional click handler for drilling down into `total_today` */
  onTotalClick?: () => void;
  /** Whether `total_today` drilldown is currently selected */
  isTotalSelected?: boolean;
  /** Optional action buttons grid (used by WoDistributionMixCard for Superadmin & Dispatch) */
  actionItems?: TotalWoDonutActionItem[];
  activeFilterKey?: WOKpiFilterKey | null;
  onActionDrillDown?: (filterKey: WOKpiFilterKey) => void;
  actionButtonClassName?: string;
  /** Compact inline legend of non-zero / primary lifecycle segments when actionItems is omitted */
  showSegmentLegend?: boolean;
  testId?: string;
  className?: string;
}

const DONUT_RADIUS = 46;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS; // 289.0265...

const SEGMENT_META = {
  checkin: {
    key: 'checkin',
    label: 'Check-In / Progress',
    color: 'var(--mj-status-info)',
    dotClass: 'bg-[var(--mj-status-info-dot)]',
    filterKey: 'checked_in_progress' as WOKpiFilterKey
  },
  complete: {
    key: 'complete',
    label: 'Approved - Done',
    color: 'var(--mj-status-success)',
    dotClass: 'bg-[var(--mj-status-success-dot)]',
    filterKey: 'approved_done' as WOKpiFilterKey
  },
  approval: {
    key: 'approval',
    label: 'Butuh Approval',
    color: 'var(--mj-brand-primary)',
    dotClass: 'bg-[var(--mj-brand-primary)]',
    filterKey: 'butuh_approval' as WOKpiFilterKey
  },
  revision: {
    key: 'revision',
    label: 'Revisi / Rejected',
    color: 'var(--mj-status-warning)',
    dotClass: 'bg-[var(--mj-status-warning-dot)]',
    filterKey: 'revision_rejected' as WOKpiFilterKey
  },
  reschedule: {
    key: 'reschedule',
    label: 'Reschedule',
    color: 'var(--mj-brand-accent)',
    dotClass: 'bg-[var(--mj-brand-accent)]',
    filterKey: 'report_reschedule' as WOKpiFilterKey
  },
  pending: {
    key: 'pending',
    label: 'Pending',
    color: '#E0A84B',
    dotClass: 'bg-[#E0A84B]',
    filterKey: 'report_pending' as WOKpiFilterKey
  },
  cancel: {
    key: 'cancel',
    label: 'Cancel',
    color: 'var(--mj-status-danger)',
    dotClass: 'bg-[var(--mj-status-danger-dot)]',
    filterKey: 'report_cancel' as WOKpiFilterKey
  },
  idle: {
    key: 'idle',
    label: 'Belum Check-in / Open',
    color: 'var(--mj-border-card)',
    dotClass: 'bg-[var(--mj-border-default)]',
    filterKey: 'not_checked_in' as WOKpiFilterKey
  }
} as const;

export function computeDonutCompletionPct(
  totalWo: number,
  completedCount: number,
  isError: boolean = false
): number | null {
  if (isError || !Number.isFinite(totalWo) || totalWo <= 0) return null;
  const safeCompleted = Math.max(0, Number.isFinite(completedCount) ? completedCount : 0);
  return Math.min(100, Math.round((safeCompleted / totalWo) * 1000) / 10);
}

/**
 * Classifies each deduplicated ticket into AT MOST ONE exclusive lifecycle bucket
 * so the donut segments never double-count overlapping statuses (e.g., checked-in
 * tickets that already submitted a report awaiting approval, revision, or pending).
 * Sum of returned segments equals `deduped.length` 100% of the time.
 */
export function buildExclusiveDonutSegmentsFromTickets(tickets: Ticket[]): TotalWoDonutSegmentInput[] {
  const deduped = dedupeTicketsByCanonicalId(tickets || []);
  const bucketCounts = {
    checkin: 0,
    complete: 0,
    approval: 0,
    revision: 0,
    reschedule: 0,
    pending: 0,
    cancel: 0,
    idle: 0
  };

  for (const t of deduped) {
    const approval = getTicketCanonicalApprovalStatus(t);
    const report = getTicketCanonicalReportStatus(t);
    const approvedOutcome = getTicketDispatchWoAgentOutcome(t);
    const closed = isTicketClosed(t);
    const checkedIn = isTicketCheckedIn(t);

    if (approval === 'APPROVED' && approvedOutcome === 'Done') {
      bucketCounts.complete += 1;
    } else if (approval === 'APPROVED' && approvedOutcome === 'Reschedule') {
      bucketCounts.reschedule += 1;
    } else if (approval === 'APPROVED' && approvedOutcome === 'Pending') {
      bucketCounts.pending += 1;
    } else if (approval === 'APPROVED' && approvedOutcome === 'Cancel') {
      bucketCounts.cancel += 1;
    } else if (approval === 'BUTUH APPROVAL') {
      bucketCounts.approval += 1;
    } else if (approval === 'REVISION') {
      bucketCounts.revision += 1;
    } else if (report === 'RESCHEDULE') {
      bucketCounts.reschedule += 1;
    } else if (report === 'CANCEL' || t.statusWOInstaller === 'Failed / Cancelled') {
      bucketCounts.cancel += 1;
    } else if (report === 'PENDING' || t.statusWOInstaller === 'Pending Technical') {
      bucketCounts.pending += 1;
    } else if (checkedIn && !closed && approval !== 'APPROVED') {
      bucketCounts.checkin += 1;
    } else {
      bucketCounts.idle += 1;
    }
  }

  const ordered: TotalWoDonutSegmentInput[] = [
    { ...SEGMENT_META.checkin, count: bucketCounts.checkin },
    { ...SEGMENT_META.complete, count: bucketCounts.complete },
    { ...SEGMENT_META.approval, count: bucketCounts.approval },
    { ...SEGMENT_META.revision, count: bucketCounts.revision },
    { ...SEGMENT_META.reschedule, count: bucketCounts.reschedule },
    { ...SEGMENT_META.pending, count: bucketCounts.pending },
    { ...SEGMENT_META.cancel, count: bucketCounts.cancel }
  ];

  if (bucketCounts.idle > 0) {
    ordered.push({ ...SEGMENT_META.idle, count: bucketCounts.idle });
  }

  return ordered;
}

/**
 * Derives non-overlapping donut segments when only aggregate `WOKpiSummary['counts']`
 * is available (capped to remaining `totalToday` budget in strict lifecycle priority
 * so overlapping fields such as `checkedInProgress` + `butuhApproval` never exceed 100%).
 */
export function buildExclusiveDonutSegmentsFromCounts(
  counts: WOKpiSummary['counts']
): TotalWoDonutSegmentInput[] {
  const total = Math.max(0, Math.trunc(counts.totalToday || 0));
  if (total === 0) {
    return [
      { ...SEGMENT_META.checkin, count: 0 },
      { ...SEGMENT_META.complete, count: 0 },
      { ...SEGMENT_META.approval, count: 0 },
      { ...SEGMENT_META.revision, count: 0 },
      { ...SEGMENT_META.reschedule, count: 0 },
      { ...SEGMENT_META.pending, count: 0 },
      { ...SEGMENT_META.cancel, count: 0 }
    ];
  }

  let budget = total;
  const take = (raw: number): number => {
    const safe = Math.max(0, Math.trunc(raw || 0));
    const taken = Math.min(budget, safe);
    budget -= taken;
    return taken;
  };

  // Allocate finalized/review/exception buckets first so `checkedInProgress` never double-counts them
  const complete = take(counts.approvedDone);
  const approval = take(counts.butuhApproval);
  const revision = take(counts.revisionRejected);
  const reschedule = take(counts.approvedReschedule || counts.reportReschedule);
  const pending = take(counts.approvedPending || counts.reportPending);
  const cancel = take(counts.approvedCancel || counts.reportCancel);
  const checkin = take(counts.checkedInProgress);
  const idle = Math.max(0, budget);

  const items: TotalWoDonutSegmentInput[] = [
    { ...SEGMENT_META.checkin, count: checkin },
    { ...SEGMENT_META.complete, count: complete },
    { ...SEGMENT_META.approval, count: approval },
    { ...SEGMENT_META.revision, count: revision },
    { ...SEGMENT_META.reschedule, count: reschedule },
    { ...SEGMENT_META.pending, count: pending },
    { ...SEGMENT_META.cancel, count: cancel }
  ];

  if (idle > 0) {
    items.push({ ...SEGMENT_META.idle, count: idle });
  }

  return items;
}

export function computeSvgDonutArcs(
  segments: TotalWoDonutSegmentInput[],
  totalWo: number
): ComputedDonutArc[] {
  const safeTotal = Math.max(0, Math.trunc(totalWo || 0));
  const sumBuckets = segments.reduce((acc, s) => acc + Math.max(0, s.count || 0), 0);
  const denominator = Math.max(safeTotal, sumBuckets, 1);
  let offset = 0;

  return segments.map(item => {
    const count = Math.max(0, Math.trunc(item.count || 0));
    const pct = safeTotal > 0 ? Math.round((count / safeTotal) * 1000) / 10 : 0;
    const len = safeTotal > 0 ? (count / denominator) * DONUT_CIRCUMFERENCE : 0;
    const seg: ComputedDonutArc = {
      ...item,
      count,
      pct,
      dashArray: `${len.toFixed(2)} ${DONUT_CIRCUMFERENCE.toFixed(2)}`,
      dashOffset: -offset
    };
    offset += len;
    return seg;
  });
}

export const TotalWoDonutIndicator: React.FC<TotalWoDonutIndicatorProps> = ({
  totalWo,
  completedCount,
  tickets,
  counts,
  segments: explicitSegments,
  freshnessStatus = 'LIVE',
  isLoading = false,
  title = 'WO Distribution Mix',
  badgeLabel = 'Today',
  scopeLabel,
  onTotalClick,
  isTotalSelected = false,
  actionItems,
  activeFilterKey = null,
  onActionDrillDown,
  actionButtonClassName = 'min-h-[40px]',
  showSegmentLegend = false,
  testId = 'total-wo-donut-indicator',
  className = ''
}) => {
  const isError = freshnessStatus === 'ERROR';
  const safeTotalWo = isError ? 0 : Math.max(0, Math.trunc(totalWo || 0));
  const completionPct = computeDonutCompletionPct(safeTotalWo, completedCount, isError);

  const donutSegments = useMemo(() => {
    if (isError) return [];
    let rawSegments: TotalWoDonutSegmentInput[] = [];
    if (explicitSegments && explicitSegments.length > 0) {
      rawSegments = explicitSegments;
    } else if (tickets && (tickets.length === safeTotalWo || !counts)) {
      rawSegments = buildExclusiveDonutSegmentsFromTickets(tickets);
    } else if (counts) {
      rawSegments = buildExclusiveDonutSegmentsFromCounts(counts);
    }
    return computeSvgDonutArcs(rawSegments, safeTotalWo);
  }, [isError, explicitSegments, tickets, counts, safeTotalWo]);

  const activeLegendSegments = useMemo(() => {
    if (isError) return [];
    const nonZero = donutSegments.filter(s => s.count > 0);
    if (nonZero.length > 0) return nonZero;
    return donutSegments.filter(s =>
      ['checkin', 'complete', 'approval', 'revision'].includes(s.key)
    );
  }, [donutSegments, isError]);

  const chartAriaLabel = isError
    ? 'WO Distribution Donut Chart — Data tidak tersedia'
    : `WO Distribution Donut Chart: ${safeTotalWo} Total WO${
        completionPct !== null ? `, ${completionPct}% Done` : ''
      }`;

  const donutSvgAndCenter = (
    <div className="flex flex-col items-center justify-center relative py-0.5 shrink-0">
      <svg
        className="w-28 h-28 min-[360px]:w-32 min-[360px]:h-32 sm:w-36 sm:h-36 transform -rotate-90"
        viewBox="0 0 120 120"
        role="img"
        aria-label="WO Distribution Donut Chart"
      >
        <title>{chartAriaLabel}</title>
        <circle
          cx="60"
          cy="60"
          fill="transparent"
          r={DONUT_RADIUS}
          className="stroke-[var(--mj-surface-soft)]"
          strokeWidth="14"
        />
        {!isError &&
          !isLoading &&
          safeTotalWo > 0 &&
          donutSegments.map(seg =>
            seg.count > 0 ? (
              <circle
                key={seg.key}
                cx="60"
                cy="60"
                fill="transparent"
                r={DONUT_RADIUS}
                stroke={seg.color}
                strokeDasharray={seg.dashArray}
                strokeDashoffset={seg.dashOffset}
                strokeWidth="14"
                className="transition-[stroke-dasharray,stroke-dashoffset] duration-300 motion-reduce:transition-none"
              />
            ) : null
          )}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-3">
        {isError ? (
          <>
            <span className="font-display text-xl sm:text-2xl font-extrabold text-[var(--mj-text-secondary)] leading-none tabular-nums">
              —
            </span>
            <span className="text-[9.5px] font-bold text-[var(--mj-stitch-danger-fg)] uppercase tracking-wider mt-1">
              Tidak tersedia
            </span>
            <span className="text-[9.5px] font-semibold text-[var(--mj-text-secondary)] mt-0.5">
              KPI Live Error
            </span>
          </>
        ) : (
          <>
            <span className="font-display text-xl sm:text-2xl font-extrabold text-[var(--mj-text-primary)] leading-none tabular-nums">
              <AnimatedCount value={safeTotalWo} isLoading={isLoading} />
            </span>
            <span className="text-[9px] font-bold text-[var(--mj-text-secondary)] uppercase tracking-wider mt-1">
              TOTAL WO
            </span>
            <span className="text-[10px] font-bold text-[var(--mj-stitch-ok-fg)] mt-0.5 tabular-nums">
              <AnimatedCount value={completionPct} suffix="% Done" isLoading={isLoading} />
            </span>
          </>
        )}
      </div>
    </div>
  );

  const selectedDonutButton = Boolean(onTotalClick && !isError && !isLoading && isTotalSelected);

  return (
    <div
      data-testid={testId}
      data-selected={selectedDonutButton ? 'true' : undefined}
      className={`card-3d-lavender rounded-[14px] bg-[var(--mj-surface-card)] border border-b-2 p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 flex flex-col justify-between min-w-0 ${
        selectedDonutButton
          ? 'border-[var(--mj-border-hover)] shadow-[var(--mj-kpi-shadow-selected)]'
          : 'border-[var(--mj-border-card)] shadow-[var(--mj-kpi-shadow-default)]'
      } ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-sm sm:text-[15px] font-extrabold text-[var(--mj-text-primary)] leading-snug">
            {title}
          </h2>
          <p className="text-[11px] text-[var(--mj-text-secondary)] tabular-nums leading-snug">
            {freshnessStatus === 'ERROR' ? (
              'Data proporsi KPI gagal dimuat (ERROR)'
            ) : freshnessStatus === 'STALE' ? (
              <>
                Proporsi snapshot (STALE — bukan live) dari{' '}
                <AnimatedCount value={safeTotalWo} isLoading={isLoading} /> Work Order
                {scopeLabel ? ` · ${scopeLabel}` : ''}
              </>
            ) : freshnessStatus === 'ESTIMASI' ? (
              <>
                Proporsi estimasi lokal (bukan live) dari{' '}
                <AnimatedCount value={safeTotalWo} isLoading={isLoading} /> Work Order
                {scopeLabel ? ` · ${scopeLabel}` : ''}
              </>
            ) : (
              <>
                Proporsi live dari <AnimatedCount value={safeTotalWo} isLoading={isLoading} /> Work Order
                {scopeLabel ? ` · ${scopeLabel}` : ''}
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedDonutButton && (
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[10px] font-bold whitespace-nowrap">
              <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[11px]">
                check_circle
              </span>
              <span>Dipilih</span>
            </span>
          )}
          <span className="px-2 py-0.5 rounded-full bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)] text-[10px] font-bold shrink-0 whitespace-nowrap">
            {badgeLabel}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center">
        {onTotalClick ? (
          <button
            type="button"
            disabled={isLoading}
            aria-busy={isLoading || undefined}
            aria-current={selectedDonutButton ? 'location' : undefined}
            data-selected={selectedDonutButton ? 'true' : undefined}
            aria-label={
              isError
                ? `Total WO: Tidak tersedia${selectedDonutButton ? ' (Dipilih)' : ''}`
                : `Total WO: ${safeTotalWo} Work Order${
                    completionPct !== null ? `, ${completionPct}% Done` : ''
                  }${selectedDonutButton ? ' (Dipilih)' : ''}`
            }
            onClick={onTotalClick}
            className={`group relative rounded-2xl p-1.5 min-h-[44px] transition-all cursor-pointer disabled:opacity-75 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 motion-reduce:transition-none ${
              selectedDonutButton
                ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]'
                : 'hover:bg-[var(--mj-surface-soft)]/70 active:translate-y-px'
            }`}
          >
            {donutSvgAndCenter}
          </button>
        ) : (
          donutSvgAndCenter
        )}
      </div>

      {actionItems && actionItems.length > 0 ? (
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2 text-[11px] min-w-0">
          {actionItems.map(item => {
            const isSelected = !isError && !isLoading && activeFilterKey === item.filter;
            return (
              <button
                key={item.key || item.label}
                type="button"
                disabled={isLoading || !onActionDrillDown}
                aria-current={isSelected ? 'location' : undefined}
                data-selected={isSelected ? 'true' : undefined}
                onClick={() => onActionDrillDown?.(item.filter)}
                className={`min-w-0 flex items-center justify-between gap-1.5 px-2.5 py-1.5 ${actionButtonClassName} rounded-xl transition-all text-left cursor-pointer disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 motion-reduce:transition-none ${
                  isSelected
                    ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] shadow-[var(--mj-kpi-shadow-selected)]'
                    : 'bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] hover:border-[var(--mj-border-hover)] active:translate-y-px'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0 flex-1 text-[var(--mj-text-secondary)] font-semibold">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
                  <span className={`leading-tight break-normal ${isSelected ? 'text-[var(--mj-on-surface-selected)]' : ''}`}>
                    {item.label}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                  <span className="font-bold text-[var(--mj-text-primary)] tabular-nums">
                    <AnimatedCount value={isError ? null : item.count} isLoading={isLoading} />
                  </span>
                  {isSelected ? (
                    <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[14px] text-[var(--mj-primary-interactive)]">
                      check_circle
                    </span>
                  ) : (
                    <span aria-hidden="true" className="material-symbols-outlined text-[13px] text-[var(--mj-text-secondary)]">
                      arrow_outward
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ) : showSegmentLegend && !isError && activeLegendSegments.length > 0 ? (
        <div
          aria-label="Distribusi status lifecycle Total WO"
          className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] min-w-0 pt-0.5"
        >
          {activeLegendSegments.map(seg => (
            <div
              key={seg.key}
              className="min-w-0 flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)]"
            >
              <span className="flex items-center gap-1.5 min-w-0 flex-1 text-[var(--mj-text-secondary)] font-semibold">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="leading-tight break-normal truncate">{seg.label}</span>
              </span>
              <span className="font-bold text-[var(--mj-text-primary)] tabular-nums shrink-0 whitespace-nowrap">
                <AnimatedCount value={seg.count} isLoading={isLoading} />
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};
