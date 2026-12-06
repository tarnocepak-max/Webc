import React from 'react';
import { RefreshCw, ShieldCheck, Radio, Compass, Wrench, Command, Loader2 } from 'lucide-react';
import { UserRole } from '../../types/index.ts';
import { resolveCommandHubTheme } from '../../config/commandHubTheme';
import { GlobalSyncVisualStatus } from '../../services/globalRealtimeSyncService';
import { AnimatedCount } from '../common/AnimatedCount';

export interface CommandHubAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  badgeCount?: number;
  badgeSuffix?: string;
  disabled?: boolean;
  loading?: boolean;
  title?: string;
}

export interface DashboardCommandHubProps {
  role: UserRole;
  title?: string;
  headline: string;
  metadataItems: Array<string | null | undefined | false>;
  syncStatus?: GlobalSyncVisualStatus;
  isSyncing?: boolean;
  onSyncClick?: () => void;
  syncActionLabel?: string;
  primaryAction: CommandHubAction;
  quickActions?: CommandHubAction[];
  utilitySlot?: React.ReactNode;
  className?: string;
}

function getRoleDefaultIcon(role: UserRole) {
  switch (role) {
    case 'super_admin':
      return <Command className="w-5 h-5" />;
    case 'dispatch':
      return <Radio className="w-5 h-5" />;
    case 'leader':
      return <Compass className="w-5 h-5" />;
    case 'installer':
    default:
      return <Wrench className="w-5 h-5" />;
  }
}

export const DashboardCommandHub: React.FC<DashboardCommandHubProps> = ({
  role,
  title,
  headline,
  metadataItems,
  syncStatus,
  isSyncing = false,
  onSyncClick,
  syncActionLabel,
  primaryAction,
  quickActions = [],
  utilitySlot,
  className = ''
}) => {
  const theme = resolveCommandHubTheme(role);
  const cleanMeta = metadataItems
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  const visibleQuickActions = quickActions.slice(0, 4);

  const syncBadgeTone = !syncStatus
    ? 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-white/15 bg-white/80 dark:bg-white/5'
    : syncStatus.state === 'connected'
    ? 'text-[#166534] dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/35 bg-emerald-50/90 dark:bg-emerald-950/45'
    : syncStatus.state === 'polling' || syncStatus.state === 'syncing' || syncStatus.state === 'reconnecting'
    ? 'text-[#92400E] dark:text-amber-300 border-amber-200 dark:border-amber-500/35 bg-amber-50/90 dark:bg-amber-950/45'
    : 'text-[#991B1B] dark:text-rose-300 border-rose-200 dark:border-rose-500/35 bg-rose-50/90 dark:bg-rose-950/45';

  const syncDotClass = !syncStatus
    ? 'bg-slate-400'
    : syncStatus.state === 'connected'
    ? 'bg-emerald-500 dark:bg-emerald-400'
    : syncStatus.state === 'polling' || syncStatus.state === 'syncing' || syncStatus.state === 'reconnecting'
    ? 'bg-amber-500 dark:bg-amber-400'
    : 'bg-rose-500 dark:bg-rose-400';

  return (
    <section
      data-testid="dashboard-command-hub"
      data-role-theme={theme.key}
      aria-label={title || theme.commandTitle}
      className={`relative w-full rounded-2xl backdrop-blur-xl transition-all duration-200 overflow-hidden ${theme.containerClass} ${className}`}
    >
      {/* Subtle Adaptive Neon Top Wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-90 dark:opacity-100"
        style={{ backgroundImage: theme.topAccentGradientStyle }}
      />

      <div className="relative z-10 p-4 sm:p-5 space-y-3.5">
        {/* TOP HEADER ROW: Identity + Scope Metadata + Sync & Primary Action */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${theme.iconBoxClass}`}
            >
              {getRoleDefaultIcon(role)}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10.5px] font-extrabold uppercase tracking-wider whitespace-nowrap ${theme.roleTagClass}`}
                >
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span>{title || theme.commandTitle}</span>
                </span>

                {syncStatus && (
                  <button
                    type="button"
                    onClick={onSyncClick}
                    disabled={!onSyncClick || isSyncing}
                    title={syncStatus.detailLabel || 'Status sinkronisasi real-time'}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[10.5px] font-bold tracking-tight whitespace-nowrap transition-opacity ${syncBadgeTone} ${
                      onSyncClick ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
                    }`}
                  >
                    {isSyncing ? (
                      <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                    ) : (
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncDotClass}`} />
                    )}
                    <span>{isSyncing ? 'Syncing...' : syncActionLabel || syncStatus.label}</span>
                  </button>
                )}
              </div>

              <h1 className="font-display text-base sm:text-xl font-extrabold text-[#1E293B] dark:text-white tracking-tight leading-snug mt-1 break-words">
                {headline}
              </h1>

              {cleanMeta.length > 0 && (
                <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5 font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                  {cleanMeta.map((item, index) => (
                    <React.Fragment key={`${item}-${index}`}>
                      {index > 0 && (
                        <span aria-hidden="true" className="text-[#94A3B8] dark:text-white/30">
                          ·
                        </span>
                      )}
                      <span className="break-words">{item}</span>
                    </React.Fragment>
                  ))}
                </p>
              )}
            </div>
          </div>

          {/* RIGHT CONTROL CLUSTER: Optional Utility Slot + Primary Tactile CTA */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            {utilitySlot}

            <button
              type="button"
              onClick={primaryAction.onClick}
              disabled={primaryAction.disabled || primaryAction.loading}
              title={primaryAction.title}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] sm:min-h-[40px] rounded-xl text-xs font-extrabold whitespace-nowrap transition-all duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed w-full sm:w-auto ${theme.primaryCtaClass}`}
            >
              {primaryAction.loading ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <span className="shrink-0">{primaryAction.icon}</span>
              )}
              <span>{primaryAction.label}</span>
              {typeof primaryAction.badgeCount === 'number' && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-md bg-white/20 text-white font-mono text-[10.5px] font-bold tabular-nums">
                  <AnimatedCount value={primaryAction.badgeCount} suffix={primaryAction.badgeSuffix} />
                </span>
              )}
            </button>
          </div>
        </div>

        {/* BOTTOM BAR: Quick Actions */}
        {visibleQuickActions.length > 0 && (
          <div className="pt-3 border-t border-slate-200/80 dark:border-white/10 flex flex-wrap items-center gap-2">
            {visibleQuickActions.map(action => (
              <button
                key={action.id}
                type="button"
                onClick={action.onClick}
                disabled={action.disabled || action.loading}
                title={action.title}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-[36px] rounded-xl text-xs font-bold whitespace-nowrap transition-all duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${theme.quickActionClass}`}
              >
                {action.loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <span className="shrink-0 opacity-90">{action.icon}</span>
                )}
                <span>{action.label}</span>
                {typeof action.badgeCount === 'number' && action.badgeCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-black/8 dark:bg-white/15 font-mono text-[10px] font-extrabold tabular-nums">
                    <AnimatedCount value={action.badgeCount} suffix={action.badgeSuffix} />
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
