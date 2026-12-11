import React from 'react';
import {
  formatSidebarBadgeText,
  resolveSidebarBadgeAriaLabel,
  SIDEBAR_FOCUS_RING_CLASS,
  SIDEBAR_MINI_TOOLTIP_ID,
  SidebarBadgeInfo,
  TooltipHoverHandler,
  TooltipLeaveHandler
} from './SidebarTypes';
import { ColoredNavIcon } from './ColoredNavIcon';
import {
  type NavColorCategoryKey,
  resolveNavCategoryPalette
} from './navIconPalette';

interface StandaloneMenuItemProps {
  id: string;
  categoryId?: string;
  colorKey?: NavColorCategoryKey;
  label: string;
  icon: React.ElementType;
  isActive: boolean;
  isMiniMode: boolean;
  isDrawerMode: boolean;
  badgeInfo: SidebarBadgeInfo | null;
  onClick: (id: string) => void;
  onTooltipShow?: TooltipHoverHandler;
  onTooltipHide?: TooltipLeaveHandler;
  activeTooltipTriggerId?: string | null;
  tooltipId?: string;
}

const BADGE_CLASSES = {
  rose: {
    active: 'bg-[var(--sb-badge-danger-bg)] text-[var(--sb-badge-danger-text)] dark:bg-[#BD2B3D] dark:text-white',
    idle: 'bg-[var(--sb-badge-danger-bg)] text-[var(--sb-badge-danger-text)] dark:bg-[#BD2B3D] dark:text-white'
  },
  amber: {
    active: 'bg-[var(--sb-badge-warning-bg)] text-[var(--sb-badge-warning-text)] dark:bg-[#E59A27]/30 dark:text-[#FDE68A]',
    idle: 'bg-[var(--sb-badge-warning-bg)] text-[var(--sb-badge-warning-text)] dark:bg-[#E59A27]/25 dark:text-[#FBBF24]'
  },
  emerald: {
    active: 'bg-[var(--sb-badge-success-bg)] text-[var(--sb-badge-success-text)] dark:bg-[#16A36A]/30 dark:text-emerald-200',
    idle: 'bg-[var(--sb-badge-success-bg)] text-[var(--sb-badge-success-text)] dark:bg-[#16A36A]/25 dark:text-emerald-300'
  },
  purple: {
    active: 'bg-[var(--sb-badge-neutral-active-bg)] text-[var(--sb-badge-neutral-active-text)] dark:bg-[var(--sb-badge-neutral-active-bg)] dark:text-white',
    idle: 'bg-[var(--sb-badge-neutral-bg)] text-[var(--sb-badge-neutral-text)] border border-[var(--theme-sb-border)] dark:border-transparent dark:bg-[#35105E] dark:text-[#D8B4FE]'
  }
} as const;

export const StandaloneMenuItem: React.FC<StandaloneMenuItemProps> = ({
  id,
  categoryId,
  colorKey,
  label,
  icon: Icon,
  isActive,
  isMiniMode,
  isDrawerMode,
  badgeInfo,
  onClick,
  onTooltipShow,
  onTooltipHide,
  activeTooltipTriggerId,
  tooltipId = SIDEBAR_MINI_TOOLTIP_ID
}) => {
  const palette = resolveNavCategoryPalette(id, categoryId, colorKey);
  const badgeDisplayText = badgeInfo ? formatSidebarBadgeText(badgeInfo) : '';
  const badgeAriaLabel = badgeInfo ? resolveSidebarBadgeAriaLabel(id, badgeInfo, label) : undefined;
  const triggerId = `nav-${id}`;

  if (isMiniMode) {
    return (
      <button
        type="button"
        onClick={() => onClick(id)}
        onMouseEnter={e => onTooltipShow?.(e, label, badgeInfo ? badgeDisplayText : undefined, triggerId)}
        onFocus={e => onTooltipShow?.(e, label, badgeInfo ? badgeDisplayText : undefined, triggerId)}
        onMouseLeave={() => onTooltipHide?.()}
        onBlur={() => onTooltipHide?.()}
        aria-label={label}
        aria-describedby={activeTooltipTriggerId === triggerId ? tooltipId : undefined}
        aria-current={isActive ? 'page' : undefined}
        data-nav-mode="standalone"
        style={isActive ? { boxShadow: palette.activeGlowShadow } : undefined}
        className={`group relative w-11 h-11 rounded-[14px] flex items-center justify-center cursor-pointer transition-all duration-200 ${SIDEBAR_FOCUS_RING_CLASS} ${
          isActive
            ? `backdrop-blur-md ${palette.activeRowClass}`
            : `border border-transparent text-[var(--sb-text-primary)] dark:text-[#CEC0E8] dark:hover:text-white hover:-translate-y-[1px] active:translate-y-[1px] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_4px_10px_-4px_rgba(var(--theme-sb-deep-rgb),0.12)] dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_-4px_rgba(0,0,0,0.35)] ${palette.hoverRowClass}`
        }`}
      >
        <ColoredNavIcon
          icon={Icon}
          itemId={id}
          categoryId={categoryId}
          colorKey={colorKey}
          isActive={isActive}
          variant="mini"
        />
        {badgeInfo && (
          <span
            aria-label={badgeAriaLabel}
            className={`absolute -top-1 -right-1 min-w-[20px] w-auto h-[20px] px-1 rounded-full text-xs leading-none font-mono font-bold flex items-center justify-center tabular-nums whitespace-nowrap ring-2 ring-[var(--theme-sb-bg)] dark:ring-[#160D29] ${
              badgeInfo.color === 'rose'
                ? 'bg-[var(--sb-badge-danger-bg)] dark:bg-[#BD2B3D] text-white'
                : badgeInfo.color === 'amber'
                ? 'bg-[var(--sb-badge-warning-solid-bg)] dark:bg-[#B45309] text-white'
                : badgeInfo.color === 'emerald'
                ? 'bg-[var(--sb-badge-success-solid-bg)] dark:bg-[#15744F] text-white'
                : 'bg-[var(--sb-badge-neutral-active-bg)] dark:bg-[#7b1eca] text-white'
            }`}
          >
            {badgeDisplayText}
          </span>
        )}
      </button>
    );
  }

  const badgeTone = badgeInfo ? BADGE_CLASSES[badgeInfo.color][isActive ? 'active' : 'idle'] : '';

  return (
    <button
      type="button"
      onClick={() => onClick(id)}
      aria-current={isActive ? 'page' : undefined}
      data-nav-mode="standalone"
      style={isActive ? { boxShadow: palette.activeGlowShadow } : undefined}
      className={`group w-full flex items-center gap-2.5 px-3 ${
        isDrawerMode ? 'min-h-[44px] py-2.5' : 'py-2.5'
      } rounded-[14px] text-[13px] cursor-pointer transition-all duration-200 ${SIDEBAR_FOCUS_RING_CLASS} ${
        isActive
          ? `backdrop-blur-md font-bold ${palette.activeRowClass}`
          : `border border-transparent font-semibold text-[var(--sb-text-primary)] dark:text-[#CEC0E8] dark:hover:text-white hover:-translate-y-[1px] active:translate-y-[1px] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_4px_10px_-4px_rgba(var(--theme-sb-deep-rgb),0.12)] dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_-4px_rgba(0,0,0,0.35)] ${palette.hoverRowClass}`
      }`}
    >
      <ColoredNavIcon
        icon={Icon}
        itemId={id}
        categoryId={categoryId}
        colorKey={colorKey}
        isActive={isActive}
        variant="main"
      />
      <span className="flex-1 text-left truncate whitespace-nowrap" title={label}>
        {label}
      </span>
      {badgeInfo && (
        <span
          aria-label={badgeAriaLabel}
          className={`ml-1 px-1.5 py-0.5 text-xs leading-none font-mono font-bold rounded-full tabular-nums shrink-0 ${badgeTone}`}
        >
          {badgeDisplayText}
        </span>
      )}
    </button>
  );
};

