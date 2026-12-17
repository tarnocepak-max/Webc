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
import { CommandHubGraphic } from './CommandHubGraphic';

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
  /** True while a fresh backend KPI request is actively running. */
  isRefreshing?: boolean;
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
  primaryAction?: CommandHubAction;
  quickActions?: CommandHubAction[];
  summaryMetrics?: CommandHubSummaryMetric[];
  /** Rendered outside and directly below the Hero card as a slim segmented control. */
  tabs?: CommandHubTabItem[];
  activeTabId?: string;
  onTabChange?: (tabId: string) => void;
  tabsAriaLabel?: string;
  /** Optional compact slot in the Hero header top-right (e.g., manual sync action when no global top bar refresh exists). */
  headerActionSlot?: React.ReactNode;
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
  default: 'mj-hero-tile-icon',
  success:
    'w-8 h-8 rounded-[10px] border border-[var(--mj-status-success-border)] bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)]',
  warning:
    'w-8 h-8 rounded-[10px] border border-[var(--mj-status-warning-border)] bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)]',
  danger:
    'w-8 h-8 rounded-[10px] border border-[var(--mj-status-danger-border)] bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)]'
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
      if (indicator.isRefreshing) {
        return time ? `Stale · Memperbarui (${time})` : 'Stale · Memperbarui';
      }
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
      return <Command className="w-[22px] h-[22px]" />;
    case 'dispatch':
      return <Radio className="w-[22px] h-[22px]" />;
    case 'leader':
      return <Compass className="w-[22px] h-[22px]" />;
    case 'installer':
    default:
      return <Wrench className="w-[22px] h-[22px]" />;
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
  headerActionSlot,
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
      ? 'grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-2 xl:grid-cols-4';

  const isOddQuickActionCount = visibleQuickActions.length > 1 && visibleQuickActions.length % 2 === 1;
  const statusText = statusIndicator ? formatStatusIndicatorText(statusIndicator) : '';
  const isLivePulsing = statusIndicator?.status === 'LIVE' || statusIndicator?.status === 'ONLINE';

  return (
    <div className="w-full max-w-full space-y-2.5 min-w-0">
      {/* HeroSurface + Stitch Command Header (90% surface, blur, 16/18px radius, border-b-2) */}
      <section
        data-testid="dashboard-command-hub"
        data-role-theme={theme.key}
        data-hero-graphic={theme.graphic}
        aria-label={title || theme.commandTitle}
        className={`w-full max-w-full transition-colors duration-200 ${theme.containerClass} mj-command-header ${className}`}
      >
        {/* HeroGraphic: static masked SVG line motif anchored top-right */}
        <CommandHubGraphic variant={theme.graphic} />

        <div className="relative z-10 p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 min-w-0">
          {/* HeroHeader: uniform Purple emblem + accent-container role pill + headline-lg + optional headerActionSlot */}
          <div className="flex items-start gap-3 min-w-0">
            <div
              data-testid="command-hub-role-emblem"
              className={`flex items-center justify-center shrink-0 mt-0.5 ${theme.iconBoxClass}`}
              aria-hidden="true"
            >
              {getRoleDefaultIcon(role)}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--mj-accent-container)] text-[var(--mj-on-accent)] mj-label-sm whitespace-nowrap"
                >
                  {title || theme.roleBadgeLabel}
                </span>
                {headerActionSlot && <div className="shrink-0">{headerActionSlot}</div>}
              </div>

              <h1 className="mj-headline-lg text-[var(--mj-text-primary)] mt-1 break-words">
                {headline}
              </h1>

              {/* HeroMeta: single-line metadata on mobile (max 2 items) + 8px gently pulsing live status dot */}
              {hasAnyMeta && (
                <div
                  data-testid="command-hub-metadata"
                  className="mt-1 overflow-hidden py-0.5 -my-0.5 min-w-0"
                >
                  <div className="flex flex-nowrap sm:flex-wrap items-center gap-y-0.5 -ml-3.5 mj-body-md text-[var(--mj-text-secondary)] font-medium tabular-nums min-w-0">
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
                            className={`w-2 h-2 rounded-full shrink-0 ${STATUS_DOT_CLASSES[statusIndicator.status]} ${
                              isLivePulsing ? 'mj-hero-live-dot' : ''
                            }`}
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

          {/* PrimaryCTA: subtle vertical Purple gradient, inset white highlight, single icon, active scale 0.985 */}
          {(utilitySlot || primaryAction) && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
              {utilitySlot && <div className="shrink-0 w-full sm:w-auto">{utilitySlot}</div>}

              {primaryAction && (
                <button
                  type="button"
                  data-testid="command-hub-primary-cta"
                  onClick={primaryAction.onClick}
                  disabled={primaryAction.disabled || primaryAction.loading}
                  title={primaryAction.title}
                  className={`w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-bold cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${theme.primaryCtaClass}`}
                >
                  {primaryAction.loading ? (
                    <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none shrink-0" />
                  ) : (
                    <span className="shrink-0">{primaryAction.icon}</span>
                  )}
                  <span className="truncate break-normal leading-snug">{primaryAction.label}</span>
                  {typeof primaryAction.badgeCount === 'number' && (
                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-white font-mono text-[12px] leading-none font-bold tabular-nums whitespace-nowrap shrink-0">
                      <AnimatedCount
                        value={primaryAction.badgeCount}
                        suffix={primaryAction.badgeSuffix}
                      />
                    </span>
                  )}
                </button>
              )}
            </div>
          )}

          {/* QuickActions: 2-column grid (last odd tile spans 2 columns), purple 32px icon chips, inline solid red numeric badge */}
          {visibleQuickActions.length > 0 && (
            <div
              data-testid="command-hub-quick-actions"
              className={`grid ${quickActionGridColsClass} gap-2 min-w-0`}
            >
              {visibleQuickActions.map((action, idx) => {
                const iconTone: CommandHubSemanticTone = action.iconTone ?? 'default';
                const hasBadge = typeof action.badgeCount === 'number' && action.badgeCount > 0;
                const isOddLastTile = isOddQuickActionCount && idx === visibleQuickActions.length - 1;

                return (
                  <button
                    key={action.id}
                    type="button"
                    data-testid={`command-hub-action-${action.id}`}
                    data-icon-tone={iconTone}
                    data-badge-tone={hasBadge ? 'danger' : undefined}
                    onClick={action.onClick}
                    disabled={action.disabled || action.loading}
                    title={action.title || action.label}
                    className={`mj-hero-tile flex items-center gap-2 min-w-0 px-2.5 sm:px-3 py-2 text-left cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${
                      isOddLastTile ? 'col-span-2 lg:col-span-1' : ''
                    }`}
                  >
                    <span className={`grid place-items-center shrink-0 ${ACTION_ICON_TONE_CLASSES[iconTone]}`}>
                      {action.loading ? (
                        <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                      ) : (
                        action.icon
                      )}
                    </span>

                    <span className="min-w-0 flex-1 text-[13.5px] font-semibold leading-tight truncate break-normal [overflow-wrap:normal]">
                      {action.label}
                    </span>

                    {hasBadge && (
                      <span
                        data-testid={`command-hub-action-badge-${action.id}`}
                        className="ml-auto px-2 py-0.5 rounded-full bg-[#BA1A1A] text-white font-mono text-[12px] leading-none font-bold tabular-nums whitespace-nowrap shrink-0"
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
                      className={`block text-lg sm:text-xl font-extrabold tracking-tight leading-tight mt-0.5 font-display tabular-nums ${toneStyle.metricValueClass}`}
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
                      <em className="block not-italic text-[11px] leading-snug text-[var(--mj-text-secondary)] mt-0.5">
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
                      className={`relative overflow-hidden min-w-0 pt-2.5 pb-2 px-2.5 rounded-xl border text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${toneStyle.metricCardClass}`}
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
                    className={`relative overflow-hidden min-w-0 pt-2.5 pb-2 px-2.5 rounded-xl border text-left ${toneStyle.metricCardClass}`}
                  >
                    {innerContent}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* HeroTabs: segmented control outside the Hero card (surface-2, radius 12, padding 3; active = surface + purple text + accent 45% outline) */}
      {visibleTabs.length > 0 && (
        <div
          role="tablist"
          aria-label={tabsAriaLabel || 'Tampilan dashboard'}
          data-testid="command-hub-tabs"
          className="flex items-center gap-1 p-[3px] rounded-[12px] bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] overflow-x-auto no-scrollbar snap-x snap-mandatory max-w-full"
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
                className={`flex-1 min-w-max min-h-[40px] snap-start inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-[9px] border-0 text-[12.5px] sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mj-brand-primary)] ${
                  isActive
                    ? 'mj-hero-tab-active'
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
                    className={`px-1.5 py-0.5 rounded-full font-mono text-[10.5px] leading-none font-bold tabular-nums whitespace-nowrap shrink-0 ${
                      isPendingBadge
                        ? 'bg-[#B45309] dark:bg-amber-500 text-white dark:text-[#1A102B]'
                        : isActive
                        ? 'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)]'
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
