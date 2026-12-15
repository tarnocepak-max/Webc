import React, { useEffect, useRef, useState } from 'react';
import { LucideIcon } from 'lucide-react';
import type { KpiTone, StatusFamily } from '../../constants/kpiDefinitions';

export type KpiCardTone =
  | 'brand'
  | 'assigned'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'closed'
  | 'neutral';

export function mapKpiToneToCardTone(tone: KpiTone, isActionable: boolean): KpiCardTone {
  switch (tone) {
    case 'success':
      return 'success';
    case 'warning':
      return 'warning';
    case 'danger':
      return 'danger';
    case 'info':
      return 'info';
    case 'neutral':
    default:
      return isActionable ? 'warning' : 'closed';
  }
}

export interface KpiCardProps {
  /** Card title (existing operational KPI label — never altered) */
  title: React.ReactNode;
  /** Main KPI number / display value (e.g. <AnimatedCount ... /> or string/number) */
  value: React.ReactNode;
  /** Single-line context / sublabel below the KPI number */
  context?: React.ReactNode;
  /** Lucide icon component or Material Symbol icon name */
  icon?: React.ComponentType<{ className?: string }> | LucideIcon | React.ReactNode;
  /** Material Symbol name fallback when icon node is not supplied */
  materialIcon?: string;
  /** Operational semantic tone for icon container & optional status context */
  tone?: KpiCardTone;
  /** Applies status color directly to the context line (e.g., Overdue SLA / Completion Rate) */
  contextTone?: 'secondary' | 'status';
  /** Applies status color to main value if desired for critical alerts */
  valueTone?: 'primary' | 'status';
  /** Optional unit or short badge aligned on the baseline of the KPI value (only when already present in app) */
  valueSuffix?: React.ReactNode;
  /** Preserves data-kpi-family attribute for tested KPI family styling contracts */
  kpiFamily?: StatusFamily;
  /** Preserves optional existing family corner tag (e.g. Report / Verified) */
  familyTag?: React.ReactNode;
  /** Optional existing slot below context (e.g. Leader progress bar or total_today inline buttons) */
  footerSlot?: React.ReactNode;
  /** Card size density: 'default' (20px pad, 36px KPI) or 'compact' (16px pad, 28px KPI for mobile/dense strips) */
  size?: 'default' | 'compact';
  /** Interactive behavior: enables Hover, Pressed, Focus states & arrow_outward */
  interactive?: boolean;
  /** Existing click handler (supports sync or async navigation/drilldown with safe error recovery) */
  onClick?: (e: React.MouseEvent<HTMLElement>) => void | Promise<void>;
  /** Selectable behavior (bound to actual active filter or activeKpiDrilldown state) */
  selectable?: boolean;
  /** Semantics for selected state: 'toggle' emits aria-pressed (in-place filter); 'navigation' emits aria-current (drilldown route) */
  selectionMode?: 'toggle' | 'navigation';
  /** Selected state (renders surface-selected, 2px #A380FE border, solid primary icon box, and "Dipilih" pill) */
  selected?: boolean;
  /** Loading state (preserves card dimensions, rotating progress_activity icon, and prevents accidental double clicks) */
  isLoading?: boolean;
  /** Render as <div role="button"> when existing card already contains nested interactive buttons */
  renderAs?: 'button' | 'div';
  /** Accessibility label */
  ariaLabel?: string;
  /** Optional test ID */
  testId?: string;
  /** Extra classes merged safely (for responsive col spans or test-contract border helpers) */
  className?: string;
  /** Disabled state for buttons */
  disabled?: boolean;
}

const TONE_STYLE_MAP: Record<
  KpiCardTone,
  { iconBox: string; statusText: string }
> = {
  brand: {
    iconBox:
      'bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)]',
    statusText: 'text-[var(--mj-stitch-assigned-fg)]'
  },
  assigned: {
    iconBox:
      'bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)]',
    statusText: 'text-[var(--mj-stitch-assigned-fg)]'
  },
  success: {
    iconBox: 'bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)]',
    statusText: 'text-[var(--mj-stitch-ok-fg)]'
  },
  warning: {
    iconBox: 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)]',
    statusText: 'text-[var(--mj-stitch-warn-fg)]'
  },
  danger: {
    iconBox:
      'bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)]',
    statusText: 'text-[var(--mj-stitch-danger-fg)]'
  },
  info: {
    iconBox: 'bg-[var(--mj-stitch-info-bg)] text-[var(--mj-stitch-info-fg)]',
    statusText: 'text-[var(--mj-stitch-info-fg)]'
  },
  closed: {
    iconBox:
      'bg-[var(--mj-stitch-closed-bg)] text-[var(--mj-stitch-closed-fg)]',
    statusText: 'text-[var(--mj-stitch-closed-fg)]'
  },
  neutral: {
    iconBox:
      'bg-[var(--mj-stitch-closed-bg)] text-[var(--mj-stitch-closed-fg)]',
    statusText: 'text-[var(--mj-text-secondary)]'
  }
};

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  value,
  context,
  icon,
  materialIcon,
  tone = 'brand',
  contextTone = 'secondary',
  valueTone = 'primary',
  valueSuffix,
  kpiFamily,
  familyTag,
  footerSlot,
  size = 'default',
  interactive: interactiveProp,
  onClick,
  selectable = false,
  selectionMode = 'toggle',
  selected = false,
  isLoading = false,
  renderAs,
  ariaLabel,
  testId,
  className = '',
  disabled = false
}) => {
  const [isPendingAction, setIsPendingAction] = useState(false);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
      }
    };
  }, []);

  const interactive = interactiveProp ?? Boolean(onClick);
  const effectiveLoading = Boolean(isLoading || isPendingAction);
  const palette = TONE_STYLE_MAP[tone] || TONE_STYLE_MAP.brand;
  const isCompact = size === 'compact';
  const showSelected = Boolean(selectable && selected && !effectiveLoading);

  const handleSafeClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!onClick || disabled || effectiveLoading) return;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }

    setIsPendingAction(true);
    let result: unknown;
    try {
      result = onClick(e);
    } catch (err) {
      if (mountedRef.current) {
        setIsPendingAction(false);
      }
      throw err;
    }

    if (result && typeof (result as Promise<unknown>).then === 'function') {
      (result as Promise<unknown>)
        .catch(() => {})
        .finally(() => {
          if (mountedRef.current) {
            setIsPendingAction(false);
          }
        });
    } else {
      pendingTimerRef.current = setTimeout(() => {
        pendingTimerRef.current = null;
        if (mountedRef.current) {
          setIsPendingAction(false);
        }
      }, 320);
    }
  };

  const rootClasses = [
    'mj-stitch-kpi-card text-left flex flex-col justify-between gap-2 sm:gap-2.5 w-full min-w-0 h-full',
    isCompact ? 'mj-stitch-kpi-card--compact gap-1.5 sm:gap-2' : '',
    interactive ? 'mj-stitch-kpi-card--interactive' : '',
    interactive && !effectiveLoading && !disabled ? 'cursor-pointer' : '',
    showSelected ? 'mj-stitch-kpi-card--selected' : '',
    effectiveLoading ? 'mj-stitch-kpi-card--loading' : '',
    className
  ]
    .filter(Boolean)
    .join(' ');

  const renderIconNode = () => {
    if (effectiveLoading) {
      return (
        <span
          aria-hidden="true"
          className="material-symbols-outlined text-[17px] sm:text-[18px] animate-spin"
        >
          progress_activity
        </span>
      );
    }
    if (icon) {
      if (React.isValidElement(icon)) {
        return icon;
      }
      if (typeof icon === 'function' || (typeof icon === 'object' && icon !== null && '$$typeof' in icon)) {
        const IconComp = icon as LucideIcon;
        return <IconComp className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" aria-hidden="true" />;
      }
      return icon;
    }
    return (
      <span aria-hidden="true" className="material-symbols-outlined text-[17px] sm:text-[19px]">
        {materialIcon || 'monitoring'}
      </span>
    );
  };

  const iconContainerClass = effectiveLoading
    ? 'bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)]'
    : showSelected
    ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)]'
    : palette.iconBox;

  const valueColorClass =
    valueTone === 'status'
      ? palette.statusText
      : showSelected
      ? 'text-[var(--mj-on-surface-selected)]'
      : 'text-[var(--mj-text-primary)]';

  const contextColorClass =
    contextTone === 'status' ? palette.statusText : 'text-[var(--mj-text-secondary)]';

  const cardInner = (
    <>
      {/* Top Row: [Icon 28/32px rounded-[10px] + Title] / [arrow_outward, Dipilih pill, or Memuat badge] */}
      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] flex items-center justify-center shrink-0 transition-colors duration-150 ${iconContainerClass}`}
          >
            {renderIconNode()}
          </div>
          <div className="min-w-0 flex-1">
            {familyTag && <div className="mb-0.5">{familyTag}</div>}
            <div
              className={`mj-title-sm leading-snug break-words ${
                showSelected
                  ? 'text-[var(--mj-on-surface-selected)]'
                  : 'text-[var(--mj-text-primary)]'
              }`}
            >
              {title}
            </div>
          </div>
        </div>

        {/* Top-right indicator: Loading pill, Dipilih pill, or arrow_outward affordance */}
        {effectiveLoading ? (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-surface-soft)] text-[var(--mj-primary-interactive)] border border-[var(--mj-border-card)] text-[9.5px] sm:text-[10px] leading-tight font-bold whitespace-nowrap shrink-0">
            <span>Memuat...</span>
          </span>
        ) : showSelected ? (
          <span
            data-testid={testId ? `${testId}-selected-badge` : undefined}
            className="inline-flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] leading-tight font-bold whitespace-nowrap shrink-0"
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined mj-ms-filled text-[11px] sm:text-[12px]"
            >
              check_circle
            </span>
            <span>Dipilih</span>
          </span>
        ) : interactive ? (
          <span
            aria-hidden="true"
            className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] sm:text-[17px] shrink-0 mt-0.5"
          >
            arrow_outward
          </span>
        ) : null}
      </div>

      {/* Bottom Row: [Display KPI number] + [1-line Context] (+ optional existing footer slot) */}
      <div className="min-w-0 space-y-0.5">
        {effectiveLoading ? (
          <div className="space-y-1 py-0.5" aria-busy="true">
            <div className={`${isCompact ? 'h-5 sm:h-6' : 'h-6 sm:h-7'} w-16 rounded-md bg-[var(--mj-surface-soft)] animate-pulse`} />
            {context !== undefined && (
              <div className="h-3.5 w-24 max-w-full rounded bg-[var(--mj-surface-soft)] animate-pulse" />
            )}
          </div>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-1.5 min-w-0">
              <div
                className={`${
                  isCompact ? 'mj-display-kpi-mobile' : 'mj-display-kpi'
                } tabular-nums leading-none ${valueColorClass}`}
              >
                {value}
              </div>
              {valueSuffix && (
                <div className="shrink-0">{valueSuffix}</div>
              )}
            </div>
            {context && (
              <div
                className={`mj-body-sm truncate ${contextColorClass}`}
                title={typeof context === 'string' ? context : undefined}
              >
                {context}
              </div>
            )}
          </>
        )}
        {effectiveLoading && footerSlot ? (
          <div className="pt-1.5 mt-0.5 opacity-40 pointer-events-none select-none" aria-hidden="true">
            <div className="h-4 w-full rounded-md bg-[var(--mj-surface-soft)] animate-pulse" />
          </div>
        ) : !effectiveLoading ? (
          footerSlot
        ) : null}
      </div>
    </>
  );

  const resolvedAriaPressed =
    selectable && selectionMode === 'toggle' ? selected : undefined;
  const resolvedAriaCurrent =
    selectable && selectionMode === 'navigation' && showSelected ? 'location' : undefined;
  const resolvedAriaLabel =
    ariaLabel && showSelected && !ariaLabel.toLowerCase().includes('dipilih')
      ? `${ariaLabel} (Dipilih)`
      : ariaLabel;

  const tagType = renderAs || (interactive ? 'button' : 'div');

  if (tagType === 'button') {
    return (
      <button
        type="button"
        onClick={handleSafeClick}
        disabled={disabled || effectiveLoading}
        aria-pressed={resolvedAriaPressed}
        aria-current={resolvedAriaCurrent}
        aria-busy={effectiveLoading || undefined}
        aria-label={resolvedAriaLabel}
        data-testid={testId}
        data-kpi-family={kpiFamily}
        data-selected={showSelected ? 'true' : undefined}
        className={rootClasses}
      >
        {cardInner}
      </button>
    );
  }

  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive && !effectiveLoading && !disabled ? 0 : undefined}
      aria-disabled={interactive && (effectiveLoading || disabled) ? true : undefined}
      aria-pressed={interactive ? resolvedAriaPressed : undefined}
      aria-current={interactive ? resolvedAriaCurrent : undefined}
      aria-busy={effectiveLoading || undefined}
      aria-label={resolvedAriaLabel}
      data-testid={testId}
      data-kpi-family={kpiFamily}
      data-selected={showSelected ? 'true' : undefined}
      onClick={interactive && !effectiveLoading && !disabled ? handleSafeClick : undefined}
      onKeyDown={
        interactive && !effectiveLoading && !disabled && onClick
          ? e => {
              if (e.key === 'Enter' || e.key === ' ') {
                if (e.target !== e.currentTarget) return;
                e.preventDefault();
                handleSafeClick(e as unknown as React.MouseEvent<HTMLElement>);
              }
            }
          : undefined
      }
      className={rootClasses}
    >
      {cardInner}
    </div>
  );
};
