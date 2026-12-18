import React from 'react';
import { RefreshCw } from 'lucide-react';
import { GlobalSyncStateKey } from '../../services/globalRealtimeSyncService';

export type RealtimeSyncIndicatorState = GlobalSyncStateKey | 'live';

export interface RealtimeSyncIndicatorProps {
  state: RealtimeSyncIndicatorState;
  lastUpdatedAt?: string | null;
  variant?: 'pill' | 'compact' | 'inline';
  showTime?: boolean;
  onClick?: () => void;
  title?: string;
  className?: string;
  labels?: Partial<Record<RealtimeSyncIndicatorState, string>>;
}

const DEFAULT_LABELS: Record<RealtimeSyncIndicatorState, string> = {
  connected: 'Live SSE',
  live: 'Live',
  syncing: 'Syncing',
  polling: 'Polling',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  error: 'Sync Error'
};

const LIVE_STYLE = {
  pill: 'bg-[#E4F5EC] text-[#218A63] border-[#B7E4CC] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  dot: 'bg-[#218A63] dark:bg-emerald-400 animate-pulse',
  text: 'text-[#218A63] dark:text-emerald-300'
};

const STATE_STYLES: Record<
  RealtimeSyncIndicatorState,
  { pill: string; dot: string; text: string }
> = {
  connected: LIVE_STYLE,
  live: LIVE_STYLE,
  syncing: {
    pill: 'bg-[var(--theme-primary-softer)] text-[var(--theme-primary-deep)] border-[var(--theme-border)] dark:bg-[#35105E]/70 dark:text-[#DAB9FF] dark:border-[#7135B5]/50',
    dot: 'bg-[var(--theme-primary)] dark:bg-[#DAB9FF] animate-pulse',
    text: 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
  },
  polling: {
    pill: 'bg-[#E7F1FB] text-[#2E7D8B] border-[var(--theme-primary-border)] dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
    dot: 'bg-[#2E7D8B] dark:bg-sky-400',
    text: 'text-[#2E7D8B] dark:text-sky-300'
  },
  reconnecting: {
    pill: 'bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    dot: 'bg-[#C88735] dark:bg-amber-400 animate-pulse',
    text: 'text-[#9D661F] dark:text-amber-300'
  },
  offline: {
    pill: 'bg-[var(--theme-bg-secondary)] text-[var(--theme-text-secondary)] border-[var(--theme-border-strong)] dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700',
    dot: 'bg-[var(--theme-text-muted)] dark:bg-slate-400',
    text: 'text-[var(--theme-text-secondary)] dark:text-slate-300'
  },
  error: {
    pill: 'bg-[#FCE9EB] text-[#9B2C37] border-[#F3C5CA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    dot: 'bg-[#D45B66] dark:bg-rose-400',
    text: 'text-[#9B2C37] dark:text-rose-300'
  }
};

function formatWibClock(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta'
    });
  } catch {
    return '';
  }
}

export const RealtimeSyncIndicator: React.FC<RealtimeSyncIndicatorProps> = ({
  state,
  lastUpdatedAt,
  variant = 'pill',
  showTime = false,
  onClick,
  title,
  className = '',
  labels
}) => {
  const style = STATE_STYLES[state];
  const label = labels?.[state] ?? DEFAULT_LABELS[state];
  const wibTime = showTime ? formatWibClock(lastUpdatedAt) : '';

  const content = (
    <>
      {state === 'syncing' ? (
        <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
      ) : (
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
      )}
      <span className="whitespace-nowrap">
        {label}
        {wibTime ? ` · ${wibTime} WIB` : ''}
      </span>
    </>
  );

  const baseClasses =
    variant === 'inline'
      ? `inline-flex items-center gap-1.5 text-[11px] font-bold ${style.text} ${className}`
      : variant === 'compact'
      ? `inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold tracking-wide uppercase tabular-nums ${style.pill} ${className}`
      : `inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10.5px] font-mono font-bold tabular-nums ${style.pill} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title || `Status sinkronisasi: ${label}`}
        className={`${baseClasses} cursor-pointer hover:brightness-95 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A380FE] transition-[background-color,border-color,color,filter,transform] duration-150`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      title={title || `Status sinkronisasi: ${label}`}
      className={`${baseClasses} transition-[background-color,border-color,color] duration-200`}
    >
      {content}
    </span>
  );
};
