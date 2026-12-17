import React from 'react';
import { KpiFreshnessStatus } from '../../types';
import { formatWibTimestampShort } from '../../services/woLifecycleService';

interface KpiFreshnessBadgeProps {
  status: KpiFreshnessStatus;
  lastUpdatedAt?: string | null;
  errorMessage?: string | null;
  isRefreshing?: boolean;
  compact?: boolean;
  className?: string;
}

const BADGE_STYLES: Record<
  KpiFreshnessStatus,
  {
    label: string;
    wrapper: string;
    dot: string;
    description: string;
  }
> = {
  LIVE: {
    label: 'LIVE',
    wrapper:
      'bg-[#E4F5EC] text-[#1E7A57] border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700/70',
    dot: 'bg-emerald-500 dark:bg-emerald-400',
    description: 'Ringkasan KPI tersinkron langsung dari backend'
  },
  STALE: {
    label: 'STALE',
    wrapper:
      'bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700/70',
    dot: 'bg-amber-500 dark:bg-amber-400',
    description: 'Menampilkan snapshot KPI terakhir karena pembaruan terbaru gagal'
  },
  ESTIMASI: {
    label: 'ESTIMASI',
    wrapper:
      'bg-[#EFE8FF] text-[#4C1D95] border-[#D8C5FA] dark:bg-[#2E1459] dark:text-[#E9D5FF] dark:border-[#6D3CC7]/70',
    dot: 'bg-[#7C3AED] dark:bg-[#C4B5FD]',
    description: 'Angka sementara dihitung dari data lokal sinkron sebelum ringkasan backend tersedia'
  },
  ERROR: {
    label: 'ERROR',
    wrapper:
      'bg-[#FCE9EB] text-[#9B2C37] border-[#F3C5CA] dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700/70',
    dot: 'bg-rose-500 dark:bg-rose-400',
    description: 'Data KPI belum tersedia atau gagal dimuat dari server'
  }
};

export const KpiFreshnessBadge: React.FC<KpiFreshnessBadgeProps> = ({
  status,
  lastUpdatedAt,
  errorMessage,
  isRefreshing = false,
  compact = false,
  className = ''
}) => {
  const cfg = BADGE_STYLES[status];
  const timeText = formatWibTimestampShort(lastUpdatedAt);
  const isUpdatingStale = status === 'STALE' && isRefreshing;
  const labelText = isUpdatingStale ? (compact ? 'STALE · SYNC' : 'STALE · MEMPERBARUI') : cfg.label;
  const effectiveDescription = isUpdatingStale
    ? 'Sedang mengambil data KPI terbaru dari Supabase (menampilkan snapshot sebelumnya)'
    : cfg.description;
  const titleText = errorMessage ? `${effectiveDescription} (${errorMessage})` : effectiveDescription;

  return (
    <span
      data-testid={`kpi-freshness-badge-${status.toLowerCase()}`}
      title={titleText}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10.5px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0 max-w-full ${cfg.wrapper} ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot} ${status === 'LIVE' || isUpdatingStale ? 'animate-pulse' : ''}`}
      />
      <span>{labelText}</span>
      {Boolean(timeText) && timeText !== '—' && (
        <span className="opacity-85 font-semibold">· {timeText} WIB</span>
      )}
    </span>
  );
};
