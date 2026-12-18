import React from 'react';
import {
  formatSidebarBadgeText,
  normalizeSidebarBadgeColor,
  resolveSidebarBadgeAriaLabel,
  SIDEBAR_FOCUS_RING_CLASS,
  SIDEBAR_MINI_TOOLTIP_ID,
  SidebarBadgeInfo,
  TooltipHoverHandler,
  TooltipLeaveHandler
} from './SidebarTypes';

interface StandaloneMenuItemProps {
  id: string;
  categoryId?: string;
  colorKey?: string;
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
    active: 'bg-[var(--sb-badge-danger-bg)] text-[var(--sb-badge-danger-text)]',
    idle: 'bg-[var(--sb-badge-danger-bg)] text-[var(--sb-badge-danger-text)]'
  },
  amber: {
    active: 'bg-[var(--sb-badge-warning-bg)] text-[var(--sb-badge-warning-text)]',
    idle: 'bg-[var(--sb-badge-warning-bg)] text-[var(--sb-badge-warning-text)]'
  },
  purple: {
    active: 'bg-[var(--sb-badge-neutral-active-bg)] text-[var(--sb-badge-neutral-active-text)]',
    idle: 'bg-[var(--sb-badge-neutral-bg)] text-[var(--sb-badge-neutral-text)] border border-[var(--sb-badge-neutral-border)]'
  }
} as const;

export const StandaloneMenuItem: React.FC<StandaloneMenuItemProps> = ({
  id,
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
  const badgeDisplayText = badgeInfo ? formatSidebarBadgeText(badgeInfo) : '';
  const badgeAriaLabel = badgeInfo ? resolveSidebarBadgeAriaLabel(id, badgeInfo, label) : undefined;
  const resolvedBadgeColor = badgeInfo ? normalizeSidebarBadgeColor(badgeInfo.color) : 'purple';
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
        className={`group relative w-11 h-[38px] rounded-[10px] flex items-center justify-center cursor-pointer transition-[background-color,color,transform] duration-150 active:scale-[0.94] ${SIDEBAR_FOCUS_RING_CLASS} ${
          isActive
            ? 'bg-[var(--sb-soft)] text-[var(--sb-active-text)]'
            : 'text-[var(--sb-text-primary)] hover:bg-[var(--sb-soft)]/70'
        }`}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--sb-primary)] mj-expand-reveal"
          />
        )}
        <Icon
          aria-hidden="true"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`w-5 h-5 shrink-0 transition-[color,transform] duration-150 group-hover:scale-105 ${
            isActive
              ? 'text-[var(--sb-primary)]'
              : 'text-[var(--sb-text-secondary)] group-hover:text-[var(--sb-text-primary)]'
          }`}
        />
        {badgeInfo && (
          <span
            aria-label={badgeAriaLabel}
            className={`absolute -top-1 -right-1 min-w-[20px] w-auto h-[20px] px-1 rounded-full text-xs leading-none font-mono font-bold flex items-center justify-center tabular-nums whitespace-nowrap ring-2 ring-[var(--sb-badge-mini-ring)] ${
              resolvedBadgeColor === 'rose'
                ? 'bg-[var(--sb-badge-danger-bg)] text-[var(--sb-badge-danger-text)]'
                : resolvedBadgeColor === 'amber'
                ? 'bg-[var(--sb-badge-warning-solid-bg)] text-[var(--sb-badge-warning-solid-text)]'
                : 'bg-[var(--sb-badge-neutral-solid-bg)] text-[var(--sb-badge-neutral-solid-text)]'
            }`}
          >
            {badgeDisplayText}
          </span>
        )}
      </button>
    );
  }

  const badgeTone = badgeInfo ? BADGE_CLASSES[resolvedBadgeColor][isActive ? 'active' : 'idle'] : '';

  return (
    <button
      type="button"
      onClick={() => onClick(id)}
      aria-current={isActive ? 'page' : undefined}
      data-nav-mode="standalone"
      className={`group relative overflow-hidden w-full flex items-center gap-2.5 px-3 ${
        isDrawerMode ? 'min-h-[44px] h-[44px]' : 'min-h-[38px] h-[38px]'
      } rounded-[10px] text-[14px] cursor-pointer transition-[background-color,color,transform] duration-150 active:scale-[0.985] ${SIDEBAR_FOCUS_RING_CLASS} ${
        isActive
          ? 'bg-[var(--sb-soft)] text-[var(--sb-active-text)] font-semibold'
          : 'font-medium text-[var(--sb-text-primary)] hover:bg-[var(--sb-soft)]/70'
      }`}
    >
      {isActive && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--sb-primary)] mj-expand-reveal"
        />
      )}
      <Icon
        aria-hidden="true"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`w-5 h-5 shrink-0 transition-[color,transform] duration-150 group-hover:scale-105 ${
          isActive
            ? 'text-[var(--sb-primary)]'
            : 'text-[var(--sb-text-secondary)] group-hover:text-[var(--sb-text-primary)]'
        }`}
      />
      <span className="flex-1 min-w-0 text-left truncate whitespace-nowrap" title={label}>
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
