import React from 'react';
import { RefreshCw, ShieldCheck, Radio, Compass, Wrench, Command, Loader2 } from 'lucide-react';
import { UserRole } from '../../types/index.ts';
import {
  CommandHubFunctionKey,
  CommandHubTone,
  CommandHubToneInput,
  assignDistinctCommandHubTones,
  resolveCommandHubTheme,
  resolveCommandHubTone,
  resolveCommandHubToneStyle
} from '../../config/commandHubTheme';
import { GlobalSyncVisualStatus } from '../../services/globalRealtimeSyncService';
import { AnimatedCount } from '../common/AnimatedCount';

export interface CommandHubAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  tone?: CommandHubToneInput;
  functionKey?: CommandHubFunctionKey;
  badgeCount?: number;
  badgeSuffix?: string;
  disabled?: boolean;
  loading?: boolean;
  title?: string;
}

export interface CommandHubSummaryMetric {
  id: string;
  label: string;
  value: number | string;
  sublabel?: string;
  helperText?: string;
  suffix?: string;
  icon?: React.ReactNode;
  tone?: CommandHubToneInput;
  functionKey?: CommandHubFunctionKey;
  isLoading?: boolean;
  onClick?: () => void;
}

export interface CommandHubTabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  tone?: CommandHubToneInput;
  functionKey?: CommandHubFunctionKey;
  count?: number;
  showZeroCount?: boolean;
  countLoading?: boolean;
  disabled?: boolean;
  onClick?: () => void;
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
  summaryMetrics?: CommandHubSummaryMetric[];
  tabs?: CommandHubTabItem[];
  activeTabId?: string;
  onTabChange?: (tabId: string) => void;
  tabsAriaLabel?: string;
  utilitySlot?: React.ReactNode;
  className?: string;
}

export interface CommandHubBackgroundProps {
  a1: string;
  a2: string;
}

/**
 * Pure CSS/Tailwind layered background:
 * 1) Dual-color role gradient mesh (a1 & a2)
 * 2) Two slow-floating blur orbs (respects prefers-reduced-motion)
 * 3) Radial-masked dot grid (adaptive light & dark)
 */
export const CommandHubBackground: React.FC<CommandHubBackgroundProps> = ({ a1, a2 }) => {
  return (
    <div
      data-testid="command-hub-background"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <div
        className="absolute inset-0 opacity-95 dark:opacity-100"
        style={{
          backgroundImage: `radial-gradient(60% 70% at 100% 0%, rgb(${a1} / 0.28), transparent 70%), radial-gradient(55% 65% at 0% 100%, rgb(${a2} / 0.24), transparent 70%), linear-gradient(160deg, rgb(${a1} / 0.09), transparent 55%)`
        }}
      />
      <span
        className="mj-command-hub-orb motion-reduce:animate-none absolute -right-10 -top-12 w-[170px] h-[170px] rounded-full blur-3xl opacity-40 dark:opacity-55"
        style={{ backgroundColor: `rgb(${a1})` }}
      />
      <span
        className="mj-command-hub-orb mj-command-hub-orb-delay motion-reduce:animate-none absolute -left-10 bottom-7 w-[150px] h-[150px] rounded-full blur-3xl opacity-35 dark:opacity-50"
        style={{ backgroundColor: `rgb(${a2})` }}
      />
      <div className="mj-command-hub-dotgrid absolute inset-0" />
    </div>
  );
};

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

function getSyncTone(syncStatus?: GlobalSyncVisualStatus): CommandHubTone {
  if (!syncStatus) return 'indigo';
  if (syncStatus.state === 'connected') return 'emerald';
  if (
    syncStatus.state === 'polling' ||
    syncStatus.state === 'syncing' ||
    syncStatus.state === 'reconnecting'
  ) {
    return 'amber';
  }
  return 'rose';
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
  summaryMetrics = [],
  tabs,
  activeTabId,
  onTabChange,
  tabsAriaLabel,
  utilitySlot,
  className = ''
}) => {
  const theme = resolveCommandHubTheme(role);
  const cleanMeta = metadataItems
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  const visibleQuickActions = quickActions.slice(0, 4);
  const visibleSummaryMetrics = summaryMetrics.slice(0, 3);
  const visibleTabs = Array.isArray(tabs) ? tabs : [];

  const actionTones = assignDistinctCommandHubTones(visibleQuickActions, role);
  const metricTones = assignDistinctCommandHubTones(visibleSummaryMetrics, role);

  const syncToneStyle = resolveCommandHubToneStyle(getSyncTone(syncStatus));
  const quickActionDesktopColsClass =
    visibleQuickActions.length === 1
      ? 'grid-cols-1'
      : visibleQuickActions.length === 2
      ? 'grid-cols-1 min-[360px]:grid-cols-2'
      : visibleQuickActions.length === 3
      ? 'grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-1 min-[380px]:grid-cols-2 xl:grid-cols-4';

  return (
    <section
      data-testid="dashboard-command-hub"
      data-role-theme={theme.key}
      aria-label={title || theme.commandTitle}
      className={`relative isolate overflow-hidden w-full max-w-full rounded-[24px] sm:rounded-[28px] backdrop-blur-xl transition-colors duration-200 ${theme.containerClass} ${className}`}
    >
      <CommandHubBackground a1={theme.a1} a2={theme.a2} />

      <div className="relative z-10 p-4 sm:p-5 space-y-3.5 min-w-0">
        {/* TOP HEADER ROW: Role Emblem + Role Tag + Headline + Sync Status */}
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-[46px] h-[46px] rounded-[15px] flex items-center justify-center shrink-0 ${theme.iconBoxClass}`}
          >
            {getRoleDefaultIcon(role)}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.12em] whitespace-nowrap ${theme.roleTagTextClass}`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{title || theme.roleBadgeLabel}</span>
              </span>

              {syncStatus && (
                <button
                  type="button"
                  onClick={onSyncClick}
                  disabled={!onSyncClick || isSyncing}
                  title={syncStatus.detailLabel || 'Status sinkronisasi real-time'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-full border text-[10.5px] font-bold tracking-tight whitespace-nowrap transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-primary)] ${syncToneStyle.syncChipClass} ${
                    onSyncClick ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
                  }`}
                >
                  {isSyncing ? (
                    <RefreshCw className="w-3 h-3 animate-spin motion-reduce:animate-none shrink-0" />
                  ) : (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncToneStyle.syncDotClass}`}
                    />
                  )}
                  <span>{isSyncing ? 'Syncing...' : syncActionLabel || syncStatus.label}</span>
                </button>
              )}
            </div>

            <h1 className="font-display text-[17px] sm:text-[19px] font-extrabold text-[var(--theme-text-primary)] dark:text-[#F5F3FF] tracking-tight leading-snug mt-0.5 break-words">
              {headline}
            </h1>
          </div>
        </div>

        {/* METADATA SCOPE CHIPS */}
        {cleanMeta.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {cleanMeta.map((item, index) => (
              <span
                key={`${item}-${index}`}
                className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CABDE8] px-2.5 py-1 rounded-full border border-[var(--theme-border)] dark:border-[#4B386B]/70 bg-white/75 dark:bg-[#1E1238]/75 tabular-nums max-w-full break-words"
              >
                {item}
              </span>
            ))}
          </div>
        )}

        {/* PRIMARY CTA + OPTIONAL UTILITY SLOT */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
          {utilitySlot && <div className="shrink-0 w-full sm:w-auto">{utilitySlot}</div>}

          <button
            type="button"
            onClick={primaryAction.onClick}
            disabled={primaryAction.disabled || primaryAction.loading}
            title={primaryAction.title}
            className={`w-full sm:flex-1 flex flex-wrap items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-[18px] text-[13.5px] sm:text-sm font-extrabold transition-transform duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-primary)] ${theme.primaryCtaClass}`}
          >
            {primaryAction.loading ? (
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none shrink-0" />
            ) : (
              <span className="shrink-0">{primaryAction.icon}</span>
            )}
            <span className="break-normal leading-snug text-center">{primaryAction.label}</span>
            {typeof primaryAction.badgeCount === 'number' && (
              <span className="px-2 py-0.5 rounded-full bg-white/20 text-white font-mono text-[10.5px] font-extrabold tabular-nums shrink-0">
                <AnimatedCount
                  value={primaryAction.badgeCount}
                  suffix={primaryAction.badgeSuffix}
                />
              </span>
            )}
          </button>
        </div>

        {/* QUICK ACTIONS: Mobile-First Responsive Grid, Zero Mid-Word Breaks */}
        {visibleQuickActions.length > 0 && (
          <div
            data-testid="command-hub-quick-actions"
            className={`grid ${quickActionDesktopColsClass} gap-2.5 min-w-0`}
          >
            {visibleQuickActions.map((action, idx) => {
              const tone = actionTones[idx];
              const toneStyle = resolveCommandHubToneStyle(tone);

              return (
                <button
                  key={action.id}
                  type="button"
                  data-testid={`command-hub-action-${action.id}`}
                  data-hub-tone={tone}
                  onClick={action.onClick}
                  disabled={action.disabled || action.loading}
                  title={action.title}
                  className={`min-w-0 min-h-[52px] flex items-center justify-between gap-2 sm:gap-2.5 text-left px-3 py-2.5 rounded-[18px] border backdrop-blur-md transition-transform duration-150 active:scale-[0.98] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-primary)] ${toneStyle.actionCardClass}`}
                >
                  <span
                    className={`w-8 h-8 sm:w-[34px] sm:h-[34px] rounded-[10px] sm:rounded-[11px] grid place-items-center shrink-0 ${toneStyle.actionIconBoxClass}`}
                  >
                    {action.loading ? (
                      <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      action.icon
                    )}
                  </span>
                  <span className="min-w-0 flex-1 text-[12px] sm:text-[12.5px] font-bold leading-snug break-normal [overflow-wrap:normal]">
                    {action.label}
                  </span>
                  {typeof action.badgeCount === 'number' && action.badgeCount > 0 && (
                    <span
                      className={`ml-auto px-2 py-0.5 rounded-full font-mono text-[10.5px] font-extrabold tabular-nums whitespace-nowrap shrink-0 ${toneStyle.badgeSolidClass}`}
                    >
                      <AnimatedCount
                        value={action.badgeCount}
                        suffix={action.badgeSuffix}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* SUMMARY METRICS: Responsive Grid, 3px Top Accent Bar, Colored Numbers */}
        {visibleSummaryMetrics.length > 0 && (
          <div
            data-testid="command-hub-summary-metrics"
            className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2 sm:gap-2.5 min-w-0"
          >
            {visibleSummaryMetrics.map((metric, idx) => {
              const tone = metricTones[idx];
              const toneStyle = resolveCommandHubToneStyle(tone);
              const helper = metric.sublabel ?? metric.helperText;
              const isInteractive = typeof metric.onClick === 'function';

              const innerContent = (
                <>
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 h-[3px] ${toneStyle.metricTopBarClass}`}
                  />
                  <span className="flex items-start justify-between gap-1 min-h-[24px]">
                    <small className="block text-[10px] sm:text-[10.5px] font-bold leading-snug text-[var(--theme-text-secondary)] dark:text-[#B3A8D6] break-normal">
                      {metric.label}
                    </small>
                    {metric.icon && (
                      <span className={`shrink-0 ${toneStyle.tabIdleIconClass}`}>
                        {metric.icon}
                      </span>
                    )}
                  </span>
                  <strong
                    className={`block text-[20px] sm:text-[26px] font-extrabold tracking-tight leading-tight mt-0.5 font-display tabular-nums ${toneStyle.metricValueClass}`}
                  >
                    {typeof metric.value === 'number' ? (
                      <AnimatedCount
                        value={metric.value}
                        suffix={metric.suffix}
                        isLoading={metric.isLoading}
                      />
                    ) : (
                      <span>
                        {metric.isLoading ? '—' : metric.value}
                        {!metric.isLoading && metric.suffix ? metric.suffix : ''}
                      </span>
                    )}
                  </strong>
                  {helper && (
                    <em className="block not-italic text-[10px] leading-snug text-[var(--theme-text-muted)] dark:text-[#B3A8D6]/85 mt-0.5">
                      {helper}
                    </em>
                  )}
                </>
              );

              if (isInteractive) {
                return (
                  <button
                    key={metric.id}
                    type="button"
                    data-testid={`command-hub-metric-${metric.id}`}
                    data-hub-tone={tone}
                    onClick={metric.onClick}
                    className={`relative overflow-hidden min-w-0 pt-3 pb-2.5 px-2.5 sm:px-3 rounded-[18px] border text-left transition-transform duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-primary)] ${toneStyle.metricCardClass}`}
                  >
                    {innerContent}
                  </button>
                );
              }

              return (
                <div
                  key={metric.id}
                  data-testid={`command-hub-metric-${metric.id}`}
                  data-hub-tone={tone}
                  className={`relative overflow-hidden min-w-0 pt-3 pb-2.5 px-2.5 sm:px-3 rounded-[18px] border text-left ${toneStyle.metricCardClass}`}
                >
                  {innerContent}
                </div>
              );
            })}
          </div>
        )}

        {/* OPTIONAL TABS BAR: Rendered ONLY when tabs prop is provided */}
        {visibleTabs.length > 0 && (
          <div
            role="tablist"
            aria-label={tabsAriaLabel || 'Tampilan dashboard'}
            className="flex items-center gap-1.5 p-1.5 rounded-[20px] border border-[var(--theme-border)] dark:border-[#4B386B]/70 bg-white/75 dark:bg-[#1E1238]/75 backdrop-blur-md overflow-x-auto no-scrollbar max-w-full"
          >
            {visibleTabs.map(tabItem => {
              const tabTone = resolveCommandHubTone({
                tone: tabItem.tone,
                functionKey: tabItem.functionKey,
                label: tabItem.label,
                id: tabItem.id,
                role
              });
              const toneStyle = resolveCommandHubToneStyle(tabTone);
              const isActive = activeTabId ? activeTabId === tabItem.id : false;
              const shouldShowCount =
                typeof tabItem.count === 'number' && (tabItem.count > 0 || tabItem.showZeroCount);

              return (
                <button
                  key={tabItem.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  disabled={tabItem.disabled}
                  data-testid={`command-hub-tab-${tabItem.id}`}
                  data-hub-tone={tabTone}
                  onClick={() => {
                    if (tabItem.onClick) {
                      tabItem.onClick();
                    }
                    if (onTabChange) {
                      onTabChange(tabItem.id);
                    }
                  }}
                  className={`flex-1 min-w-max min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[15px] border text-xs font-bold whitespace-nowrap transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-primary)] ${
                    isActive
                      ? toneStyle.tabActiveClass
                      : 'border-transparent bg-transparent text-[var(--theme-text-secondary)] dark:text-[#B3A8D6] hover:bg-white/70 dark:hover:bg-white/5 hover:text-[var(--theme-text-primary)] dark:hover:text-white'
                  }`}
                >
                  {tabItem.icon && (
                    <span className={`shrink-0 ${isActive ? '' : toneStyle.tabIdleIconClass}`}>
                      {tabItem.icon}
                    </span>
                  )}
                  <span>{tabItem.label}</span>
                  {shouldShowCount && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] font-extrabold tabular-nums whitespace-nowrap shrink-0 ${toneStyle.badgeSolidClass}`}
                    >
                      <AnimatedCount
                        value={tabItem.count!}
                        isLoading={tabItem.countLoading}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
