import React from 'react';
import { RefreshCw } from 'lucide-react';
import { AnimatedCount } from '../common/AnimatedCount';
import type { WoHeaderTab } from '../../services/woLifecycleService';

export type { WoHeaderTab };

export interface WorkOrderHeaderProps {
  areaLabel: string;
  contractorLabel: string;
  syncState: 'connected' | 'syncing' | 'offline';
  syncTitle?: string;
  onReconnect?: () => void;
  title?: string;
  installerName: string;
  installerPicker?: React.ReactNode;
  activeTab: WoHeaderTab;
  onTabChange: (tab: WoHeaderTab) => void;
  counts: {
    all: number;
    requested: number;
    progress: number;
    approved: number;
  };
  isLoading?: boolean;
  className?: string;
}

export const WorkOrderHeader: React.FC<WorkOrderHeaderProps> = ({
  areaLabel,
  contractorLabel,
  syncState,
  syncTitle,
  onReconnect,
  title = 'Work Order Lapangan',
  installerName,
  installerPicker,
  activeTab,
  onTabChange,
  counts,
  isLoading = false,
  className = ''
}) => {
  const dotCls =
    syncState === 'connected'
      ? 'bg-[#218A63] dark:bg-emerald-400 animate-pulse'
      : syncState === 'syncing'
      ? 'bg-amber-500 animate-pulse'
      : 'bg-rose-500';

  const tabs: ReadonlyArray<{
    key: WoHeaderTab;
    label: string;
    count: number;
    badgeCls: string;
  }> = [
    {
      key: 'all',
      label: 'Semua',
      count: counts.all,
      badgeCls:
        'bg-[var(--theme-bg-secondary)] dark:bg-white/10 text-[var(--theme-text-primary)] dark:text-[#EEDBFF] border-[var(--theme-border)] dark:border-white/15'
    },
    {
      key: 'requested',
      label: 'Requested',
      count: counts.requested,
      badgeCls:
        'bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-border)] dark:border-[#5B35B1]'
    },
    {
      key: 'progress',
      label: 'Progress',
      count: counts.progress,
      badgeCls:
        'bg-[#FFF2D9] dark:bg-amber-950/50 text-[#9D661F] dark:text-amber-300 border-[#F2CF95] dark:border-amber-700/60'
    },
    {
      key: 'approved',
      label: 'Approved',
      count: counts.approved,
      badgeCls:
        'bg-[#E4F5EC] dark:bg-emerald-950/50 text-[#218A63] dark:text-emerald-300 border-[#B7E4CC] dark:border-emerald-700/60'
    }
  ];

  return (
    <section
      className={`card-3d-lavender mj-banner-glossy-3d rounded-2xl p-2.5 sm:p-3 space-y-1.5 relative overflow-hidden ${className}`.trim()}
    >
      {/* 1. Compact Page Identity Chip + Optional Icon-only Reconnect */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div
          data-testid="installer-realtime-status"
          title={syncTitle}
          className="inline-flex items-center gap-1.5 min-w-0 max-w-full px-2 py-0.5 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-gradient-to-r dark:from-[#160D29] dark:to-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#EEDBFF] font-mono text-[10px] font-bold border border-[var(--theme-primary-border)] dark:border-[#58149C]/40"
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls}`} />
          <span className="truncate">
            {areaLabel} · {contractorLabel}
          </span>
        </div>

        {syncState !== 'connected' && onReconnect && (
          <button
            type="button"
            onClick={onReconnect}
            aria-label="Hubungkan ulang koneksi realtime"
            title={syncTitle || 'Hubungkan ulang koneksi realtime'}
            className="mj-btn-installer-neutral w-6 h-6 p-0 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* 2. Title + Installer Name Chip (or Role-based Installer Picker slot) */}
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <h2 className="font-display text-sm sm:text-base font-extrabold text-[var(--theme-text-primary)] dark:text-[#f5eeff] leading-snug break-normal min-w-0">
          {title}
        </h2>

        {installerPicker ? (
          <div className="shrink-0 max-w-full sm:max-w-[52%]">{installerPicker}</div>
        ) : (
          <span className="px-2 py-0.5 rounded-md bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-border)] dark:border-[#4B386B] font-mono text-[10px] font-bold truncate max-w-full sm:max-w-[55%] shrink-0">
            {installerName}
          </span>
        )}
      </div>

      {/* 3. 4 Segmented Filter Tabs */}
      <div
        role="tablist"
        aria-label="Kategori Status Work Order"
        className="mj-tactile-tab-bar grid grid-cols-2 min-[380px]:grid-cols-4 gap-1 p-1 border border-[var(--theme-border)] dark:border-[#35105E]"
      >
        {tabs.map(tab => {
          const isSelected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              role="tab"
              type="button"
              aria-selected={isSelected}
              onClick={() => onTabChange(tab.key)}
              className={`min-h-[40px] px-1.5 sm:px-2 py-1 rounded-lg text-[10.5px] sm:text-xs font-bold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 transition-all cursor-pointer min-w-0 ${
                isSelected
                  ? 'mj-tactile-tab-active text-[var(--theme-primary-deep)] dark:text-[#f5eeff]'
                  : 'text-[var(--theme-text-secondary)] dark:text-[#A79BC0] hover:text-[var(--theme-text-primary)] dark:hover:text-white'
              }`}
            >
              <span className="leading-tight break-normal text-center">{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[9.5px] sm:text-[10px] font-mono font-bold tabular-nums border leading-tight shrink-0 ${tab.badgeCls}`}
              >
                <AnimatedCount value={tab.count} isLoading={isLoading} />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
