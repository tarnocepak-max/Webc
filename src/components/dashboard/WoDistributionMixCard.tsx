import React, { useMemo } from 'react';
import { KpiFreshnessStatus, WOKpiFilterKey, WOKpiSummary } from '../../types/index.ts';
import { AnimatedCount } from '../common/AnimatedCount';

export interface WoDistributionMixCardProps {
  counts: WOKpiSummary['counts'];
  freshnessStatus?: KpiFreshnessStatus;
  isLoading?: boolean;
  onDrillDown: (filterKey: WOKpiFilterKey, filters?: { contractor?: string; area?: string }) => void;
}

export const WoDistributionMixCard: React.FC<WoDistributionMixCardProps> = ({
  counts,
  freshnessStatus = 'LIVE',
  isLoading = false,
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
      { key: 'checkin', label: 'Check-In / Progress', count: counts.checkedInProgress, color: '#3E81C6' },
      { key: 'complete', label: 'Approved - Done', count: counts.approvedDone, color: '#218A63' },
      { key: 'approval', label: 'Butuh Approval', count: counts.butuhApproval, color: 'var(--theme-primary)' },
      { key: 'revision', label: 'Revisi / Rejected', count: counts.revisionRejected, color: '#C88735' },
      {
        key: 'reschedule',
        label: 'Reschedule',
        count: counts.approvedReschedule || counts.reportReschedule,
        color: 'var(--theme-secondary)'
      },
      { key: 'pending', label: 'Pending', count: counts.approvedPending || counts.reportPending, color: '#E0A84B' },
      { key: 'cancel', label: 'Cancel', count: counts.approvedCancel || counts.reportCancel, color: '#D45B66' }
    ];

    const sumBuckets = items.reduce((acc, i) => acc + i.count, 0);
    const remaining = Math.max(0, total - sumBuckets);
    if (remaining > 0) {
      items.push({ key: 'idle', label: 'Belum Check-in / Open', count: remaining, color: 'var(--theme-border)' });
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
      className="card-3d-lavender rounded-xl p-4 sm:p-5 space-y-4 flex flex-col justify-between min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-snug">
            WO Distribution Mix
          </h2>
          <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#cabde8] tabular-nums leading-snug">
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
        <span className="px-2.5 py-0.5 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-[#2e1459] text-[#2E7D8B] dark:text-[#dab9ff] text-[10px] font-bold border border-[var(--theme-primary-border)] dark:border-transparent shrink-0 whitespace-nowrap">
          Today
        </span>
      </div>

      <div className="flex flex-col items-center justify-center relative py-1">
        <svg className="w-40 h-40 transform -rotate-90" viewBox="0 0 120 120" aria-label="WO Distribution Donut Chart">
          <circle
            cx="60"
            cy="60"
            fill="transparent"
            r="46"
            className="stroke-[var(--theme-bg-secondary)] dark:stroke-[#2e1459]"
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
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
          {isError ? (
            <>
              <span className="font-display text-2xl font-extrabold text-[var(--theme-text-muted)] dark:text-[#cabde8] leading-none tabular-nums">
                —
              </span>
              <span className="text-[9.5px] font-bold text-[#9B2C37] dark:text-rose-300 uppercase tracking-wider mt-1">
                Tidak tersedia
              </span>
              <span className="text-[9.5px] font-semibold text-[var(--theme-text-muted)] dark:text-[#cabde8] mt-0.5">
                KPI Live Error
              </span>
            </>
          ) : (
            <>
              <span className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-none tabular-nums">
                <AnimatedCount value={counts.totalToday} isLoading={isLoading} />
              </span>
              <span className="text-[9.5px] font-bold text-[var(--theme-text-muted)] dark:text-[#cabde8] uppercase tracking-wider mt-1">
                TOTAL WO
              </span>
              <span className="text-[10px] font-bold text-[#218A63] dark:text-emerald-300 mt-0.5 tabular-nums">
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
            dot: 'bg-[var(--theme-secondary)] dark:bg-sky-500',
            filter: 'checked_in_progress' as WOKpiFilterKey
          },
          {
            label: 'Approved Done',
            count: counts.approvedDone,
            dot: 'bg-[#218A63] dark:bg-emerald-500',
            filter: 'approved_done' as WOKpiFilterKey
          },
          {
            label: 'Butuh Approval',
            count: counts.butuhApproval,
            dot: 'bg-[var(--theme-primary)] dark:bg-[#58149c]',
            filter: 'butuh_approval' as WOKpiFilterKey
          },
          {
            label: 'Revisi / Unassigned',
            count: counts.revisionRejected + counts.unassigned,
            dot: 'bg-[#C88735] dark:bg-amber-500',
            filter: 'revision_unassigned' as WOKpiFilterKey
          }
        ].map(item => (
          <button
            key={item.label}
            type="button"
            onClick={() => onDrillDown(item.filter)}
            className="min-w-0 flex items-center justify-between gap-2 px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)]/70 dark:border-transparent hover:bg-[var(--theme-primary-soft)] dark:hover:bg-[#2a194b] transition-colors text-left cursor-pointer"
          >
            <span className="flex items-center gap-1.5 min-w-0 flex-1 text-[var(--theme-text-secondary)] dark:text-[#cabde8] font-semibold">
              <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
              <span className="leading-tight break-normal">{item.label}</span>
            </span>
            <span className="font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums shrink-0 whitespace-nowrap">
              <AnimatedCount value={isError ? null : item.count} isLoading={isLoading} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
