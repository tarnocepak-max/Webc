import React from 'react';
import { Radio, Compass, Wrench, Command, Loader2 } from 'lucide-react';
import { UserRole } from '../../types/index.ts';
import {
  CommandHubFunctionKey,
  CommandHubToneInput,
  assignDistinctCommandHubTones,
  resolveCommandHubTheme,
  resolveCommandHubToneStyle
} from '../../config/commandHubTheme';
import { AnimatedCount } from '../common/AnimatedCount';

export type CommandHubSemanticTone = 'default' | 'success' | 'warning' | 'danger';

export interface CommandHubAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  /** @deprecated Kept for backward compatibility; icon color now follows explicit real status via iconTone. */
  tone?: CommandHubToneInput;
  /** @deprecated Kept for backward compatibility; icon color now defaults to neutral/purple. */
  functionKey?: CommandHubFunctionKey;
  /** Real runtime status tone applied to the quick-action icon box (default = neutral/purple). */
  iconTone?: CommandHubSemanticTone;
  /** Real status tone applied strictly to the numeric badge (default = brand purple). */
  badgeTone?: CommandHubSemanticTone;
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
  /** Concise label displayed on narrow mobile screens (< 640px) so all tabs stay readable at 360px. */
  shortLabel?: string;
  icon?: React.ReactNode;
  /** @deprecated Active tab is always brand Purple; inactive tabs are always neutral. */
  tone?: CommandHubToneInput;
  /** @deprecated Active tab is always brand Purple; inactive tabs are always neutral. */
  functionKey?: CommandHubFunctionKey;
  /** Use 'pending' solely for small amber pending-count badges. */
  badgeVariant?: 'neutral' | 'pending';
  count?: number;
  showZeroCount?: boolean;
  countLoading?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export interface CommandHubStatusIndicator {
  status: 'LIVE' | 'STALE' | 'ESTIMASI' | 'ERROR' | 'ONLINE' | 'OFFLINE';
  /** Short WIB time in HH.mm format (no seconds). */
  timeText?: string;
  /** Override label text shown beside the status dot. */
  label?: string;
  title?: string;
  testId?: string;
}

export type CommandHubMetadataItem =
  | string
  | {
      key?: string;
      text: string;
      title?: string;
      onClick?: () => void;
      ariaLabel?: string;
      testId?: string;
    };

export interface DashboardCommandHubProps {
  role: UserRole;
  title?: string;
  headline: string;
  metadataItems: Array<CommandHubMetadataItem | null | undefined | false>;
  /** Inline freshness/connectivity dot + HH.mm merged directly into the metadata row (no separate chip). */
  statusIndicator?: CommandHubStatusIndicator;
  primaryAction: CommandHubAction;
  quickActions?: CommandHubAction[];
  summaryMetrics?: CommandHubSummaryMetric[];
  /** Rendered outside and directly below the Hero card as a slim segmented control. */
  tabs?: CommandHubTabItem[];
  activeTabId?: string;
  onTabChange?: (tabId: string) => void;
  tabsAriaLabel?: string;
  utilitySlot?: React.ReactNode;
  className?: string;
}

/**
 * Formats an ISO timestamp into WIB HH.mm (strictly without seconds).
 */
export function formatWibHourMinute(isoInput?: string | null): string {
  if (!isoInput) return '';
  try {
    const dt = new Date(isoInput);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(dt);
  } catch {
    return '';
  }
}

const ACTION_ICON_TONE_CLASSES: Record<CommandHubSemanticTone, string> = {
  default: 'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)]',
  success: 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)]',
  warning: 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)]',
  danger: 'bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)]'
};

const ACTION_BADGE_TONE_CLASSES: Record<CommandHubSemanticTone, string> = {
  default: 'bg-[var(--mj-brand-primary)] text-white',
  success: 'bg-[#0F6B46] dark:bg-emerald-600 text-white',
  warning: 'bg-[#B45309] dark:bg-amber-500 text-white dark:text-[#1A102B]',
  danger: 'bg-[#B91C1C] dark:bg-rose-600 text-white'
};

const STATUS_DOT_CLASSES: Record<CommandHubStatusIndicator['status'], string> = {
  LIVE: 'bg-[var(--mj-status-success-dot)]',
  ONLINE: 'bg-[var(--mj-status-success-dot)]',
  STALE: 'bg-[var(--mj-status-warning-dot)]',
  OFFLINE: 'bg-[var(--mj-status-warning-dot)]',
  ESTIMASI: 'bg-[var(--mj-brand-primary)] dark:bg-[var(--mj-brand-accent)]',
  ERROR: 'bg-[var(--mj-status-danger-dot)]'
};

function formatStatusIndicatorText(indicator: CommandHubStatusIndicator): string {
  const time = indicator.timeText?.trim();
  if (indicator.label) {
    return time ? `${indicator.label} ${time}` : indicator.label;
  }
  switch (indicator.status) {
    case 'LIVE':
      return time || 'Live';
    case 'ONLINE':
      return 'Siap kerja';
    case 'STALE':
      return time ? `Stale ${time}` : 'Stale';
    case 'OFFLINE':
      return 'Offline';
    case 'ESTIMASI':
      return time ? `Estimasi ${time}` : 'Estimasi';
    case 'ERROR':
      return 'Error';
  }
}

function getRoleDefaultIcon(role: UserRole) {
  switch (role) {
    case 'super_admin':
      return <Command className="w-[18px] h-[18px] sm:w-5 sm:h-5" />;
    case 'dispatch':
      return <Radio className="w-[18px] h-[18px] sm:w-5 sm:h-5" />;
    case 'leader':
      return <Compass className="w-[18px] h-[18px] sm:w-5 sm:h-5" />;
    case 'installer':
    default:
      return <Wrench className="w-[18px] h-[18px] sm:w-5 sm:h-5" />;
  }
}

const MAX_VISIBLE_META_ITEMS = 4;

interface NormalizedMetaItem {
  key: string;
  text: string;
  title?: string;
  onClick?: () => void;
  ariaLabel?: string;
  testId?: string;
}

export const DashboardCommandHub: React.FC<DashboardCommandHubProps> = ({
  role,
  title,
  headline,
  metadataItems,
  statusIndicator,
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

  const cleanMeta: NormalizedMetaItem[] = metadataItems
    .reduce<NormalizedMetaItem[]>((acc, item, idx) => {
      if (!item) return acc;
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) {
          acc.push({ key: `${trimmed}-${idx}`, text: trimmed });
        }
        return acc;
      }
      const trimmed = item.text.trim();
      if (trimmed) {
        acc.push({
          key: item.key || `${trimmed}-${idx}`,
          text: trimmed,
          title: item.title,
          onClick: item.onClick,
          ariaLabel: item.ariaLabel,
          testId: item.testId
        });
      }
      return acc;
    }, [])
    .slice(0, statusIndicator ? MAX_VISIBLE_META_ITEMS - 1 : MAX_VISIBLE_META_ITEMS);

  // Mobile strictly caps the metadata line to max 2 items (1 text + status, or 2 text items).
  const mobileTextMetaCap = statusIndicator ? 1 : 2;
  const hasAnyMeta = cleanMeta.length > 0 || Boolean(statusIndicator);

  const visibleQuickActions = quickActions.slice(0, 4);
  const visibleSummaryMetrics = summaryMetrics.slice(0, 3);
  const visibleTabs = Array.isArray(tabs) ? tabs : [];
  const metricTones = assignDistinctCommandHubTones(visibleSummaryMetrics, role);

  const quickActionGridColsClass =
    visibleQuickActions.length === 1
      ? 'grid-cols-1'
      : visibleQuickActions.length === 2
      ? 'grid-cols-2'
      : visibleQuickActions.length === 3
      ? 'grid-cols-3'
      : 'grid-cols-2 xl:grid-cols-4';

  const statusText = statusIndicator ? formatStatusIndicatorText(statusIndicator) : '';

  return (
    <div className="w-full max-w-full space-y-2.5 min-w-0">
      <section
        data-testid="dashboard-command-hub"
        data-role-theme={theme.key}
        aria-label={title || theme.commandTitle}
        className={`w-full max-w-full rounded-[20px] sm:rounded-[22px] transition-colors duration-200 ${theme.containerClass} ${className}`}
      >
        <div className="p-3.5 sm:p-5 space-y-3 sm:space-y-3.5 min-w-0">
          {/* TOP HEADER ROW: Unified Purple Role Emblem + Role Label + Title + Single-Line Mobile Metadata */}
          <div className="flex items-start gap-3 min-w-0">
            <div
              data-testid="command-hub-role-emblem"
              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${theme.iconBoxClass}`}
              aria-hidden="true"
            >
              {getRoleDefaultIcon(role)}
            </div>

            <div className="min-w-0 flex-1">
              <span
                className={`block text-[11px] font-bold uppercase tracking-[0.06em] leading-none whitespace-nowrap ${theme.roleTagTextClass}`}
              >
                {title || theme.roleBadgeLabel}
              </span>

              <h1 className="font-display text-[17px] sm:text-[20px] font-extrabold text-[var(--mj-text-primary)] tracking-tight leading-snug mt-1 truncate sm:whitespace-normal sm:break-words">
                {headline}
              </h1>

              {/* INLINE METADATA: Max 1 line (2 items) on mobile; negative-margin dot clip guarantees "·" never strands at start of a wrapped line */}
              {hasAnyMeta && (
                <div
                  data-testid="command-hub-metadata"
                  className="mt-0.5 overflow-hidden py-0.5 -my-0.5 min-w-0"
                >
                  <div className="flex flex-nowrap sm:flex-wrap items-center gap-y-0.5 -ml-3.5 text-xs text-[var(--mj-text-secondary)] font-medium tabular-nums leading-snug min-w-0">
                    {cleanMeta.map((item, index) => {
                      const visibilityClass =
                        index >= mobileTextMetaCap ? 'hidden sm:inline-flex' : 'inline-flex';
                      const spacingClass = index === 0 ? 'pl-3.5' : '';
                      const content = item.onClick ? (
                        <button
                          type="button"
                          onClick={item.onClick}
                          title={item.title || item.text}
                          aria-label={item.ariaLabel || item.text}
                          data-testid={item.testId}
                          className="truncate text-left underline decoration-[var(--mj-border-default)] underline-offset-2 hover:text-[var(--mj-text-primary)] hover:decoration-[var(--mj-brand-primary)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-brand-primary)] rounded-sm"
                        >
                          {item.text}
                        </button>
                      ) : (
                        <span title={item.title || item.text} className="truncate">
                          {item.text}
                        </span>
                      );

                      return (
                        <span
                          key={item.key}
                          className={`${visibilityClass} ${spacingClass} items-center min-w-0`}
                        >
                          {index > 0 && (
                            <span
                              aria-hidden="true"
                              className="inline-block w-3.5 text-center text-[var(--mj-text-muted)] select-none shrink-0"
                            >
                              ·
                            </span>
                          )}
                          {content}
                        </span>
                      );
                    })}

                    {statusIndicator && (
                      <span
                        data-testid={
                          statusIndicator.testId ||
                          `command-hub-status-${statusIndicator.status.toLowerCase()}`
                        }
                        title={statusIndicator.title}
                        className={`inline-flex items-center shrink-0 whitespace-nowrap ${
                          cleanMeta.length === 0 ? 'pl-3.5' : ''
                        }`}
                      >
                        {cleanMeta.length > 0 && (
                          <span
                            aria-hidden="true"
                            className="inline-block w-3.5 text-center text-[var(--mj-text-muted)] select-none shrink-0"
                          >
                            ·
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT_CLASSES[statusIndicator.status]}`}
                          />
                          <span>{statusText}</span>
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* PRIMARY CTA (Solid Purple, single icon, flat surface with subtle shadow) */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            {utilitySlot && <div className="shrink-0 w-full sm:w-auto">{utilitySlot}</div>}

            <button
              type="button"
              data-testid="command-hub-primary-cta"
              onClick={primaryAction.onClick}
              disabled={primaryAction.disabled || primaryAction.loading}
              title={primaryAction.title}
              className={`w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-[13.5px] sm:text-sm font-bold transition-colors duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${theme.primaryCtaClass}`}
            >
              {primaryAction.loading ? (
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none shrink-0" />
              ) : (
                <span className="shrink-0">{primaryAction.icon}</span>
              )}
              <span className="truncate break-normal leading-snug">{primaryAction.label}</span>
              {typeof primaryAction.badgeCount === 'number' && (
                <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-white font-mono text-[11px] leading-none font-bold tabular-nums whitespace-nowrap shrink-0">
                  <AnimatedCount
                    value={primaryAction.badgeCount}
                    suffix={primaryAction.badgeSuffix}
                  />
                </span>
              )}
            </button>
          </div>

          {/* QUICK ACTIONS: Compact grid on mobile with badge pinned top-right (never overlaps label) */}
          {visibleQuickActions.length > 0 && (
            <div
              data-testid="command-hub-quick-actions"
              className={`grid ${quickActionGridColsClass} gap-2 min-w-0`}
            >
              {visibleQuickActions.map(action => {
                const iconTone: CommandHubSemanticTone = action.iconTone ?? 'default';
                const badgeTone: CommandHubSemanticTone = action.badgeTone ?? 'default';
                const hasBadge = typeof action.badgeCount === 'number' && action.badgeCount > 0;

                return (
                  <button
                    key={action.id}
                    type="button"
                    data-testid={`command-hub-action-${action.id}`}
                    data-icon-tone={iconTone}
                    data-badge-tone={hasBadge ? badgeTone : undefined}
                    onClick={action.onClick}
                    disabled={action.disabled || action.loading}
                    title={action.title || action.label}
                    className="grid grid-cols-[auto_1fr] grid-rows-[auto_auto] sm:flex sm:items-center gap-x-2 gap-y-1.5 sm:gap-2.5 text-left min-w-0 min-h-[58px] sm:min-h-[48px] px-2.5 py-2 sm:px-3 rounded-xl border border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] hover:bg-[var(--mj-surface-hover)] hover:border-[var(--mj-border-default)] text-[var(--mj-text-primary)] transition-colors duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)]"
                  >
                    <span
                      className={`col-start-1 row-start-1 w-7 h-7 sm:w-8 sm:h-8 rounded-lg grid place-items-center shrink-0 ${ACTION_ICON_TONE_CLASSES[iconTone]}`}
                    >
                      {action.loading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                      ) : (
                        action.icon
                      )}
                    </span>

                    <span className="col-span-2 row-start-2 sm:flex-1 min-w-0 text-[12px] sm:text-[13px] font-semibold leading-tight sm:leading-snug truncate break-normal [overflow-wrap:normal]">
                      {action.label}
                    </span>

                    {hasBadge && (
                      <span
                        data-testid={`command-hub-action-badge-${action.id}`}
                        className={`col-start-2 row-start-1 justify-self-end self-start sm:self-center sm:ml-auto px-1.5 py-0.5 rounded-full font-mono text-[10.5px] leading-none font-bold tabular-nums whitespace-nowrap shrink-0 ${ACTION_BADGE_TONE_CLASSES[badgeTone]}`}
                      >
                        <AnimatedCount
                          value={action.badgeCount!}
                          suffix={action.badgeSuffix}
                        />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* SUMMARY METRICS (optional slot) */}
          {visibleSummaryMetrics.length > 0 && (
            <div
              data-testid="command-hub-summary-metrics"
              className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2 min-w-0"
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
                    <span className="flex items-start justify-between gap-1.5 min-h-[20px]">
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
                      className={`relative overflow-hidden min-w-0 pt-3 pb-2.5 px-3 rounded-xl border text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${toneStyle.metricCardClass}`}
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
                    className={`relative overflow-hidden min-w-0 pt-3 pb-2.5 px-3 rounded-xl border text-left ${toneStyle.metricCardClass}`}
                  >
                    {innerContent}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* SEPARATED SEGMENTED CONTROL TABS: Outside Hero card, single container border, Purple active / neutral inactive, amber reserved solely for small pending badge */}
      {visibleTabs.length > 0 && (
        <div
          role="tablist"
          aria-label={tabsAriaLabel || 'Tampilan dashboard'}
          data-testid="command-hub-tabs"
          className="flex items-center gap-1 p-1 rounded-xl border border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] overflow-x-auto no-scrollbar snap-x snap-mandatory max-w-full"
        >
          {visibleTabs.map(tabItem => {
            const isActive = activeTabId ? activeTabId === tabItem.id : false;
            const shouldShowCount =
              typeof tabItem.count === 'number' && (tabItem.count > 0 || tabItem.showZeroCount);
            const isPendingBadge = tabItem.badgeVariant === 'pending';

            return (
              <button
                key={tabItem.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                disabled={tabItem.disabled}
                data-testid={`command-hub-tab-${tabItem.id}`}
                onClick={() => {
                  if (tabItem.onClick) {
                    tabItem.onClick();
                  }
                  if (onTabChange) {
                    onTabChange(tabItem.id);
                  }
                }}
                className={`flex-1 min-w-max min-h-[38px] sm:min-h-[40px] snap-start inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border-0 text-xs sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${
                  isActive
                    ? 'bg-[var(--mj-brand-primary)] text-white shadow-[0_1px_2px_rgba(22,13,41,0.12)]'
                    : 'bg-transparent text-[var(--mj-text-secondary)] hover:bg-[var(--mj-surface-hover)] hover:text-[var(--mj-text-primary)]'
                }`}
              >
                {tabItem.icon && (
                  <span className="hidden min-[440px]:inline-flex shrink-0 opacity-85">
                    {tabItem.icon}
                  </span>
                )}
                {tabItem.shortLabel ? (
                  <>
                    <span className="sm:hidden">{tabItem.shortLabel}</span>
                    <span className="hidden sm:inline">{tabItem.label}</span>
                  </>
                ) : (
                  <span>{tabItem.label}</span>
                )}
                {shouldShowCount && (
                  <span
                    data-testid={`command-hub-tab-badge-${tabItem.id}`}
                    className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] leading-none font-bold tabular-nums whitespace-nowrap shrink-0 ${
                      isPendingBadge
                        ? 'bg-[#B45309] dark:bg-amber-500 text-white dark:text-[#1A102B]'
                        : isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--mj-surface-card)] text-[var(--mj-text-secondary)]'
                    }`}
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
  );
};
