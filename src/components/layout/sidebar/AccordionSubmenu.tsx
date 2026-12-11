import React from 'react';
import {
  formatSidebarBadgeText,
  resolveSidebarBadgeAriaLabel,
  SIDEBAR_FOCUS_RING_CLASS,
  SidebarBadgeInfo
} from './SidebarTypes';
import { ColoredNavIcon } from './ColoredNavIcon';
import { resolveNavCategoryPalette } from './navIconPalette';

interface AccordionSubmenuProps {
  id: string;
  categoryId?: string;
  label: string;
  icon: React.ElementType;
  isActive: boolean;
  isHighlighted?: boolean;
  isDrawerMode: boolean;
  badgeInfo: SidebarBadgeInfo | null;
  onClick: (id: string) => void;
}

export const AccordionSubmenu: React.FC<AccordionSubmenuProps> = ({
  id,
  categoryId,
  label,
  icon: SubIcon,
  isActive,
  isHighlighted,
  isDrawerMode,
  badgeInfo,
  onClick
}) => {
  const palette = resolveNavCategoryPalette(id, categoryId);
  const badgeDisplayText = badgeInfo ? formatSidebarBadgeText(badgeInfo) : '';
  const badgeAriaLabel = badgeInfo ? resolveSidebarBadgeAriaLabel(id, badgeInfo, label) : undefined;

  return (
    <button
      type="button"
      onClick={() => onClick(id)}
      aria-current={isActive ? 'page' : undefined}
      style={isActive ? { boxShadow: palette.activeGlowShadow } : undefined}
      className={`group w-full flex items-center gap-2 px-2.5 ${
        isDrawerMode ? 'min-h-[44px] py-2' : 'py-1.5'
      } rounded-[12px] text-[12.5px] cursor-pointer transition-all duration-200 ${SIDEBAR_FOCUS_RING_CLASS} ${
        isActive
          ? `backdrop-blur-md font-bold ${palette.activeRowClass}`
          : isHighlighted
          ? `border border-transparent bg-[var(--theme-sb-soft)]/70 text-[var(--sb-text-primary)] font-semibold dark:text-white dark:bg-[#35105E]/50 hover:-translate-y-[1px] active:translate-y-[1px] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_4px_10px_-4px_rgba(var(--theme-sb-deep-rgb),0.10)] dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_-4px_rgba(0,0,0,0.35)] ${palette.hoverRowClass}`
          : `border border-transparent font-medium text-[var(--sb-text-primary)] dark:text-[#CEC0E8] dark:hover:text-white hover:-translate-y-[1px] active:translate-y-[1px] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_4px_10px_-4px_rgba(var(--theme-sb-deep-rgb),0.10)] dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_-4px_rgba(0,0,0,0.35)] ${palette.hoverRowClass}`
      }`}
    >
      <ColoredNavIcon
        icon={SubIcon}
        itemId={id}
        categoryId={categoryId}
        isActive={isActive}
        isHighlighted={isHighlighted}
        variant="submenu"
      />
      <span className="flex-1 text-left truncate whitespace-nowrap" title={label}>
        {label}
      </span>
      {badgeInfo && (
        <span
          aria-label={badgeAriaLabel}
          className={`ml-1 px-1.5 py-0.5 text-xs leading-none font-mono font-bold rounded-full tabular-nums shrink-0 ${
            badgeInfo.color === 'rose'
              ? 'bg-[var(--sb-badge-danger-bg)] dark:bg-[#BD2B3D] text-white'
              : isActive
              ? 'bg-[var(--sb-badge-neutral-active-bg)] text-[var(--sb-badge-neutral-active-text)] dark:bg-[var(--sb-badge-neutral-active-bg)] dark:text-white'
              : badgeInfo.color === 'amber'
              ? 'bg-[var(--sb-badge-warning-bg)] text-[var(--sb-badge-warning-text)] dark:bg-[#E59A27]/25 dark:text-[#FBBF24]'
              : badgeInfo.color === 'emerald'
              ? 'bg-[var(--sb-badge-success-bg)] text-[var(--sb-badge-success-text)] dark:bg-[#16A36A]/25 dark:text-emerald-300'
              : 'bg-[var(--sb-badge-neutral-bg)] text-[var(--sb-badge-neutral-text)] dark:bg-[#35105E] dark:text-[#D8B4FE]'
          }`}
        >
          {badgeDisplayText}
        </span>
      )}
    </button>
  );
};

