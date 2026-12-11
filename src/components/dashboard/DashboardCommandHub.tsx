import React from 'react';
import { RefreshCw, Radio, Compass, Wrench, Command, Loader2 } from 'lucide-react';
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
 * Subtle surface wash with a restrained top lilac sheen (no dot grid or animated blur orbs).
 */
export const CommandHubBackground: React.FC<CommandHubBackgroundProps> = ({ a1, a2 }) => {
  return (
    <div
      data-testid="command-hub-background"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <div
        className="absolute inset-x-0 top-0 h-28"
        style={{
          backgroundImage: `linear-gradient(180deg, rgb(${a2} / 0.08) 0%, rgb(${a1} / 0.025) 55%, transparent 100%)`
        }}
      />
      <div
        className="absolute inset-x-6 top-0 h-px"
        style={{
          backgroundImage: `linear-gradient(90deg, transparent 0%, rgb(${a2} / 0.45) 50%, transparent 100%)`
        }}
      />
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
  if (!syncStatus) return 'violet';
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

const MAX_VISIBLE_META_ITEMS = 4;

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
    .filter(Boolean)
    .slice(0, MAX_VISIBLE_META_ITEMS);

  const visibleQuickActions = quickActions.slice(0, 4);
  const visibleSummaryMetrics = summaryMetrics.slice(0, 3);
  const visibleTabs = Array.isArray(tabs) ? tabs : [];

  const actionTones = assignDistinctCommandHubTones(visibleQuickActions, role);
  const metricTones = assignDistinctCommandHubTones(visibleSummaryMetrics, role);

  const syncToneStyle = resolveCommandHubToneStyle(getSyncTone(syncStatus));
  const showSyncButton = Boolean(syncStatus || onSyncClick);
  const syncLabel = isSyncing
    ? 'Menyinkronkan...'
    : syncActionLabel || syncStatus?.label || 'Refresh Data';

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
      className={`relative isolate overflow-hidden w-full max-w-full rounded-[22px] sm:rounded-[24px] transition-colors duration-200 ${theme.containerClass} ${className}`}
    >
      <CommandHubBackground a1={theme.a1} a2={theme.a2} />

      <div className="relative z-10 p-4 sm:p-5 space-y-4 min-w-0">
        {/* TOP HEADER ROW: Role Emblem + Role Label + Headline + Optional Sync Action */}
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 mt-0.5 ${theme.iconBoxClass}`}
            aria-hidden="true"
          >
            {getRoleDefaultIcon(role)}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.06em] whitespace-nowrap ${theme.roleTagTextClass}`}
              >
                <span>{title || theme.roleBadgeLabel}</span>
              </span>

              {showSyncButton && (
                <button
                  type="button"
                  data-testid="command-hub-sync-button"
                  onClick={onSyncClick}
                  disabled={!onSyncClick || isSyncing}
                  aria-busy={isSyncing}
                  title={syncStatus?.detailLabel || 'Muat ulang data dashboard'}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] disabled:opacity-65 ${
                    syncStatus
                      ? syncToneStyle.syncChipClass
                      : 'border-[var(--mj-border-default)] bg-[var(--mj-surface-subtle)] text-[var(--mj-text-primary)] hover:bg-[var(--mj-surface-hover)] hover:border-[var(--mj-border-accent)]'
                  } ${onSyncClick && !isSyncing ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {isSyncing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none shrink-0" />
                  ) : syncStatus ? (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncToneStyle.syncDotClass}`}
                    />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-[var(--mj-brand-tint-text)] shrink-0" />
                  )}
                  <span>{syncLabel}</span>
                </button>
              )}
            </div>

            <h1 className="font-display text-lg sm:text-[21px] font-extrabold text-[var(--mj-text-primary)] tracking-tight leading-snug mt-0.5 text-balance break-words">
              {headline}
            </h1>

            {/* CLEAN INLINE METADATA (unboxed typography with separators) */}
            {cleanMeta.length > 0 && (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-[13px] font-medium text-[var(--mj-text-secondary)] tabular-nums leading-relaxed min-w-0">
                {cleanMeta.map((item, index) => (
                  <React.Fragment key={`${item}-${index}`}>
                    {index > 0 && (
                      <span aria-hidden="true" className="text-[var(--mj-border-accent)] select-none">
                        ·
                      </span>
                    )}
                    <span className="max-w-full break-words">{item}</span>
                  </React.Fragment>
                ))}
              </p>
            )}
          </div>
        </div>

        {/* PRIMARY CTA + OPTIONAL UTILITY SLOT */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
          {utilitySlot && <div className="shrink-0 w-full sm:w-auto">{utilitySlot}</div>}

          <button
            type="button"
            onClick={primaryAction.onClick}
            disabled={primaryAction.disabled || primaryAction.loading}
            title={primaryAction.title}
            className={`w-full sm:flex-1 flex flex-wrap items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-[16px] text-sm font-bold transition-[transform,filter] duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${theme.primaryCtaClass}`}
          >
            {primaryAction.loading ? (
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none shrink-0" />
            ) : (
              <span className="shrink-0">{primaryAction.icon}</span>
            )}
            <span className="break-normal leading-snug text-center">{primaryAction.label}</span>
            {typeof primaryAction.badgeCount === 'number' && (
              <span className="px-2 py-0.5 rounded-full bg-white/20 text-white font-mono text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0">
                <AnimatedCount
                  value={primaryAction.badgeCount}
                  suffix={primaryAction.badgeSuffix}
                />
              </span>
            )}
          </button>
        </div>

        {/* QUICK ACTIONS: Mobile-First Responsive Grid, Min 52px Touch Target, Zero Mid-Word Breaks */}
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
                  className={`min-w-0 min-h-[52px] flex items-center justify-between gap-2.5 text-left px-3 py-2.5 rounded-[16px] border transition-[transform,background-color,border-color] duration-150 active:scale-[0.985] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${toneStyle.actionCardClass}`}
                >
                  <span
                    className={`w-8 h-8 rounded-[10px] grid place-items-center shrink-0 ${toneStyle.actionIconBoxClass}`}
                  >
                    {action.loading ? (
                      <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      action.icon
                    )}
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug break-normal [overflow-wrap:normal]">
                    {action.label}
                  </span>
                  {typeof action.badgeCount === 'number' && action.badgeCount > 0 && (
                    <span
                      className={`ml-auto px-2 py-0.5 rounded-full font-mono text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 ${toneStyle.badgeSolidClass}`}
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

        {/* SUMMARY METRICS: Responsive Grid, 3px Top Accent Bar */}
        {visibleSummaryMetrics.length > 0 && (
          <div
            data-testid="command-hub-summary-metrics"
            className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2.5 min-w-0"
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
                  <span className="flex items-start justify-between gap-1.5 min-h-[22px]">
                    <small className="block text-xs font-semibold leading-snug text-[var(--mj-text-secondary)] break-normal">
                      {metric.label}
                    </small>
                    {metric.icon && (
                      <span className={`shrink-0 ${toneStyle.tabIdleIconClass}`}>
                        {metric.icon}
                      </span>
                    )}
                  </span>
                  <strong
                    className={`block text-xl sm:text-2xl font-extrabold tracking-tight leading-tight mt-1 font-display tabular-nums ${toneStyle.metricValueClass}`}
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
                    <em className="block not-italic text-xs leading-snug text-[var(--mj-text-secondary)] mt-0.5">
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
                    className={`relative overflow-hidden min-w-0 pt-3.5 pb-3 px-3 rounded-[16px] border text-left transition-[transform,border-color] duration-150 active:scale-[0.985] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${toneStyle.metricCardClass}`}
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
                  className={`relative overflow-hidden min-w-0 pt-3.5 pb-3 px-3 rounded-[16px] border text-left ${toneStyle.metricCardClass}`}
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
            className="flex items-center gap-1 p-1 rounded-[16px] border border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] overflow-x-auto no-scrollbar max-w-full"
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
                  className={`flex-1 min-w-max min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[12px] border text-xs sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${
                    isActive
                      ? toneStyle.tabActiveClass
                      : 'border-transparent bg-transparent text-[var(--mj-text-secondary)] hover:bg-[var(--mj-surface-hover)] hover:text-[var(--mj-text-primary)]'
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
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 ${toneStyle.badgeSolidClass}`}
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
