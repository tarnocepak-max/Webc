import React from 'react';
import {
  CheckCircle2,
  RefreshCw,
  Clock,
  AlertTriangle,
  WifiOff
} from 'lucide-react';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import type { UnifiedSyncStatusKey } from '../../services/offlineSyncEngineHelpers';

interface CompactSyncIndicatorProps {
  onClick?: () => void;
  compact?: boolean;
  hideOnSyncedMobile?: boolean;
  className?: string;
  testId?: string;
}

const STATE_STYLES: Record<
  UnifiedSyncStatusKey,
  {
    pill: string;
    dot: string;
    shortText: string;
  }
> = {
  SYNCED: {
    pill: 'bg-[#E4F5EC] hover:bg-[#D5EFE1] border-[#218A63]/25 text-[#218A63] dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:border-emerald-400/30 dark:text-emerald-300',
    dot: 'bg-[#218A63] dark:bg-emerald-400',
    shortText: 'Synced'
  },
  SYNCING: {
    pill: 'bg-[#E7F1FB] border-[#3E81C6]/30 text-[#2E5E99] dark:bg-sky-500/20 dark:border-sky-400/35 dark:text-sky-200',
    dot: 'bg-[#3E81C6] dark:bg-sky-400 animate-pulse',
    shortText: 'Syncing'
  },
  QUEUED: {
    pill: 'bg-[#FFF2D9] hover:bg-[#FCE6BA] border-[#C88735]/35 text-[#9D661F] dark:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-200',
    dot: 'bg-[#C88735] dark:bg-amber-400',
    shortText: 'Queued'
  },
  SYNC_ERROR: {
    pill: 'bg-[#FCE9EB] hover:bg-[#F9D7DB] border-[#D45B66]/40 text-[#9B2C37] dark:bg-rose-500/20 dark:border-rose-400/40 dark:text-rose-200',
    dot: 'bg-[#D45B66] dark:bg-rose-400',
    shortText: 'Sync Error'
  },
  OFFLINE: {
    pill: 'bg-[#EEF2F6] border-[#94A3B8]/40 text-[#475569] dark:bg-slate-800/80 dark:border-slate-600/50 dark:text-slate-300',
    dot: 'bg-[#64748B] dark:bg-slate-400',
    shortText: 'Offline'
  }
};

export const CompactSyncIndicator: React.FC<CompactSyncIndicatorProps> = ({
  onClick,
  compact = false,
  hideOnSyncedMobile = false,
  className = '',
  testId = 'compact-sync-indicator'
}) => {
  const { syncVisualState, isSyncing } = useOfflineSync();
  const style = STATE_STYLES[syncVisualState.status];

  const renderIcon = () => {
    switch (syncVisualState.status) {
      case 'SYNCING':
        return <RefreshCw className="w-3 h-3 animate-spin shrink-0" />;
      case 'QUEUED':
        return <Clock className="w-3 h-3 shrink-0" />;
      case 'SYNC_ERROR':
        return <AlertTriangle className="w-3 h-3 shrink-0" />;
      case 'OFFLINE':
        return <WifiOff className="w-3 h-3 shrink-0" />;
      case 'SYNCED':
      default:
        return <CheckCircle2 className="w-3 h-3 shrink-0" />;
    }
  };

  const countSuffix =
    syncVisualState.status === 'QUEUED' && syncVisualState.pendingCount > 0
      ? ` (${syncVisualState.pendingCount})`
      : syncVisualState.status === 'SYNC_ERROR' && syncVisualState.failedCount > 0
      ? ` (${syncVisualState.failedCount})`
      : syncVisualState.status === 'OFFLINE' && syncVisualState.totalQueuedCount > 0
      ? ` (${syncVisualState.totalQueuedCount})`
      : '';

  const labelText = `${style.shortText}${countSuffix}`;
  const visibilityClass =
    hideOnSyncedMobile && syncVisualState.status === 'SYNCED' ? 'hidden sm:inline-flex' : 'inline-flex';

  const content = (
    <>
      {renderIcon()}
      <span className={compact ? 'hidden sm:inline' : ''}>{labelText}</span>
      {compact && syncVisualState.totalQueuedCount > 0 && (
        <span className="sm:hidden font-mono text-[10px] tabular-nums">
          {syncVisualState.totalQueuedCount > 99 ? '99+' : syncVisualState.totalQueuedCount}
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={isSyncing && syncVisualState.status === 'SYNCING'}
        data-testid={testId}
        data-sync-state={syncVisualState.status}
        title={syncVisualState.detail}
        aria-label={`Status Sinkronisasi: ${syncVisualState.label}`}
        className={`${visibilityClass} items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-70 ${style.pill} ${className}`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      data-testid={testId}
      data-sync-state={syncVisualState.status}
      title={syncVisualState.detail}
      className={`${visibilityClass} items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap shrink-0 ${style.pill} ${className}`}
    >
      {content}
    </span>
  );
};
