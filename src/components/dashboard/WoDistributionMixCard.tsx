import React, { useMemo } from 'react';
import { KpiFreshnessStatus, WOKpiFilterKey, WOKpiSummary } from '../../types/index.ts';
import { AnimatedCount } from '../common/AnimatedCount';

export interface WoDistributionMixCardProps {
  counts: WOKpiSummary['counts'];
  freshnessStatus?: KpiFreshnessStatus;
  isLoading?: boolean;
  activeFilterKey?: WOKpiFilterKey | null;
  onDrillDown: (filterKey: WOKpiFilterKey, filters?: { contractor?: string; area?: string }) => void;
}

export const WoDistributionMixCard: React.FC<WoDistributionMixCardProps> = ({
  counts,
  freshnessStatus = 'LIVE',
  isLoading = false,
  activeFilterKey = null,
  onDrillDown
}) => {
  const isError = freshnessStatus === 'ERROR';
  const completedCount = counts.approvedDone ?? 0;
  const completionPct =
    counts.totalToday > 0 && !isError
      ? Math.round((completedCount / counts.totalToday) * 1000) / 10
      : null;

  // SVG Donut segments computed strictly from real counts (empty when ERROR)
  const donutSegments = useMemo(() => {
    if (isError) return [];
    const circumference = 2 * Math.PI * 46; // 289.026
    const total = counts.totalToday;
    const items = [
      { key: 'checkin', label: 'Check-In / Progress', count: counts.checkedInProgress, color: 'var(--mj-status-info)' },
      { key: 'complete', label: 'Approved - Done', count: counts.approvedDone, color: 'var(--mj-status-success)' },
      { key: 'approval', label: 'Butuh Approval', count: counts.butuhApproval, color: 'var(--mj-brand-primary)' },
      { key: 'revision', label: 'Revisi / Rejected', count: counts.revisionRejected, color: 'var(--mj-status-warning)' },
      {
        key: 'reschedule',
        label: 'Reschedule',
        count: counts.approvedReschedule || counts.reportReschedule,
        color: 'var(--mj-brand-accent)'
      },
      { key: 'pending', label: 'Pending', count: counts.approvedPending || counts.reportPending, color: '#E0A84B' },
      { key: 'cancel', label: 'Cancel', count: counts.approvedCancel || counts.reportCancel, color: 'var(--mj-status-danger)' }
    ];

    const sumBuckets = items.reduce((acc, i) => acc + i.count, 0);
    const remaining = Math.max(0, total - sumBuckets);
    if (remaining > 0) {
      items.push({ key: 'idle', label: 'Belum Check-in / Open', count: remaining, color: 'var(--mj-border-card)' });
    }

    const denominator = Math.max(total, sumBuckets, 1);
    let offset = 0;

    return items.map(item => {
      const pct = total > 0 ? Math.round((item.count / total) * 1000) / 10 : 0;
      const len = total > 0 ? (item.count / denominator) * circumference : 0;
      const seg = {
        ...item,
        pct,
        dashArray: `${len.toFixed(2)} ${circumference.toFixed(2)}`,
        dashOffset: -offset
      };
      offset += len;
      return seg;
    });
  }, [counts, isError]);

  return (
    <div
      data-testid="wo-distribution-mix"
      className="card-3d-lavender rounded-[14px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 flex flex-col justify-between min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-sm sm:text-[15px] font-extrabold text-[var(--mj-text-primary)] leading-snug">
            WO Distribution Mix
          </h2>
          <p className="text-[11px] text-[var(--mj-text-secondary)] tabular-nums leading-snug">
            {freshnessStatus === 'ERROR' ? (
              'Data proporsi KPI gagal dimuat (ERROR)'
            ) : freshnessStatus === 'STALE' ? (
              <>
                Proporsi snapshot (STALE — bukan live) dari{' '}
                <AnimatedCount value={counts.totalToday} isLoading={isLoading} /> Work Order
              </>
            ) : freshnessStatus === 'ESTIMASI' ? (
              <>
                Proporsi estimasi lokal (bukan live) dari{' '}
                <AnimatedCount value={counts.totalToday} isLoading={isLoading} /> Work Order
              </>
            ) : (
              <>
                Proporsi live dari <AnimatedCount value={counts.totalToday} isLoading={isLoading} /> Work Order
              </>
            )}
          </p>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)] text-[10px] font-bold shrink-0 whitespace-nowrap">
          Today
        </span>
      </div>

      <div className="flex flex-col items-center justify-center relative py-0.5">
        <svg className="w-32 h-32 sm:w-36 sm:h-36 transform -rotate-90" viewBox="0 0 120 120" aria-label="WO Distribution Donut Chart">
          <circle
            cx="60"
            cy="60"
            fill="transparent"
            r="46"
            className="stroke-[var(--mj-surface-soft)]"
            strokeWidth="14"
          />
          {!isError &&
            counts.totalToday > 0 &&
            donutSegments.map(seg =>
              seg.count > 0 ? (
                <circle
                  key={seg.key}
                  cx="60"
                  cy="60"
                  fill="transparent"
                  r="46"
                  stroke={seg.color}
                  strokeDasharray={seg.dashArray}
                  strokeDashoffset={seg.dashOffset}
                  strokeWidth="14"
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
                <AnimatedCount value={counts.totalToday} isLoading={isLoading} />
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

      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2 text-[11px] min-w-0">
        {[
          {
            label: 'Checked-In',
            count: counts.checkedInProgress,
            dot: 'bg-[var(--mj-status-info-dot)]',
            filter: 'checked_in_progress' as WOKpiFilterKey
          },
          {
            label: 'Approved Done',
            count: counts.approvedDone,
            dot: 'bg-[var(--mj-status-success-dot)]',
            filter: 'approved_done' as WOKpiFilterKey
          },
          {
            label: 'Butuh Approval',
            count: counts.butuhApproval,
            dot: 'bg-[var(--mj-brand-primary)]',
            filter: 'butuh_approval' as WOKpiFilterKey
          },
          {
            label: 'Revisi / Unassigned',
            count: counts.revisionRejected + counts.unassigned,
            dot: 'bg-[var(--mj-status-warning-dot)]',
            filter: 'revision_unassigned' as WOKpiFilterKey
          }
        ].map(item => {
          const isSelected = !isError && !isLoading && activeFilterKey === item.filter;
          return (
            <button
              key={item.label}
              type="button"
              disabled={isLoading}
              aria-current={isSelected ? 'location' : undefined}
              data-selected={isSelected ? 'true' : undefined}
              onClick={() => onDrillDown(item.filter)}
              className={`min-w-0 flex items-center justify-between gap-1.5 px-2.5 py-1.5 min-h-[40px] rounded-xl transition-all text-left cursor-pointer disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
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
    </div>
  );
};
