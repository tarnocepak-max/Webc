import React from 'react';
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
  /** Existing click handler (untouched) */
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  /** Selectable behavior (ONLY where card selection already exists in MoraJaws) */
  selectable?: boolean;
  /** Selected state (renders surface-selected, 2px #A380FE border, solid primary icon box, and "Dipilih" pill) */
  selected?: boolean;
  /** Loading state (renders fixed card size, rotating progress_activity icon, "Memuat Data KPI...", pulse bars) */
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
  selected = false,
  isLoading = false,
  renderAs,
  ariaLabel,
  testId,
  className = '',
  disabled = false
}) => {
  const interactive = interactiveProp ?? Boolean(onClick);
  const palette = TONE_STYLE_MAP[tone] || TONE_STYLE_MAP.brand;
  const isCompact = size === 'compact';
  const showSelected = Boolean(selectable && selected && !isLoading);

  const rootClasses = [
    'mj-stitch-kpi-card text-left flex flex-col justify-between gap-4 w-full min-w-0 h-full',
    isCompact ? 'mj-stitch-kpi-card--compact gap-3' : '',
    interactive && !isLoading ? 'mj-stitch-kpi-card--interactive cursor-pointer' : '',
    showSelected ? 'mj-stitch-kpi-card--selected' : '',
    isLoading ? 'mj-stitch-kpi-card--loading' : '',
    className
  ]
    .filter(Boolean)
    .join(' ');

  const renderIconNode = () => {
    if (isLoading) {
      return (
        <span
          aria-hidden="true"
          className="material-symbols-outlined text-[20px] animate-spin"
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
        return <IconComp className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />;
      }
      return icon;
    }
    return (
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
        {materialIcon || 'monitoring'}
      </span>
    );
  };

  const iconContainerClass = isLoading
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
      {/* Top Row: [Icon 36x36 rounded-[12px] + Title] / [arrow_outward or Dipilih pill] */}
      <div className="flex items-start justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 transition-colors duration-150 ${iconContainerClass}`}
          >
            {renderIconNode()}
          </div>
          <div className="min-w-0">
            {familyTag && <div className="mb-0.5">{familyTag}</div>}
            <div
              className={`mj-title-sm leading-snug break-words ${
                showSelected
                  ? 'text-[var(--mj-on-surface-selected)]'
                  : 'text-[var(--mj-text-primary)]'
              }`}
            >
              {isLoading ? 'Memuat Data KPI...' : title}
            </div>
          </div>
        </div>

        {/* Top-right indicator: ONLY shown for interactive/selected cards */}
        {!isLoading && showSelected ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] mj-label-sm shrink-0">
            <span
              aria-hidden="true"
              className="material-symbols-outlined mj-ms-filled text-[14px]"
            >
              check_circle
            </span>
            <span>Dipilih</span>
          </span>
        ) : !isLoading && interactive ? (
          <span
            aria-hidden="true"
            className="material-symbols-outlined mj-stitch-kpi-arrow text-[18px] shrink-0 mt-0.5"
          >
            arrow_outward
          </span>
        ) : null}
      </div>

      {/* Bottom Row: [Display KPI number] + [1-line Context] (+ optional existing footer slot) */}
      <div className="min-w-0 space-y-1">
        {isLoading ? (
          <div className="space-y-2 py-0.5" aria-busy="true">
            <div className="h-9 w-24 rounded-lg bg-[var(--mj-surface-soft)] animate-pulse" />
            <div className="h-4 w-36 rounded bg-[var(--mj-surface-soft)] animate-pulse" />
          </div>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2 min-w-0">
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
        {!isLoading && footerSlot}
      </div>
    </>
  );

  const tagType = renderAs || (interactive ? 'button' : 'div');

  if (tagType === 'button') {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || isLoading}
        aria-pressed={selectable ? selected : undefined}
        aria-label={ariaLabel}
        data-testid={testId}
        data-kpi-family={kpiFamily}
        className={rootClasses}
      >
        {cardInner}
      </button>
    );
  }

  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive && !isLoading ? 0 : undefined}
      aria-pressed={interactive && selectable ? selected : undefined}
      aria-label={ariaLabel}
      data-testid={testId}
      data-kpi-family={kpiFamily}
      onClick={interactive && !isLoading ? onClick : undefined}
      onKeyDown={
        interactive && !isLoading && onClick
          ? e => {
              if (e.key === 'Enter' || e.key === ' ') {
                if (e.target !== e.currentTarget) return;
                e.preventDefault();
                onClick(e as unknown as React.MouseEvent<HTMLElement>);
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
