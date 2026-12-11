import React from 'react';
import {
  formatSidebarBadgeText,
  resolveSidebarBadgeAriaLabel,
  SIDEBAR_FOCUS_RING_CLASS,
  SidebarBadgeInfo
} from './SidebarTypes';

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
  label,
  icon: SubIcon,
  isActive,
  isHighlighted,
  isDrawerMode,
  badgeInfo,
  onClick
}) => {
  const badgeDisplayText = badgeInfo ? formatSidebarBadgeText(badgeInfo) : '';
  const badgeAriaLabel = badgeInfo ? resolveSidebarBadgeAriaLabel(id, badgeInfo, label) : undefined;

  return (
    <button
      type="button"
      onClick={() => onClick(id)}
      aria-current={isActive ? 'page' : undefined}
      className={`group relative overflow-hidden w-full flex items-center gap-2.5 px-2.5 ${
        isDrawerMode ? 'min-h-[44px] h-[44px]' : 'min-h-[38px] h-[38px]'
      } rounded-[10px] text-[14px] cursor-pointer transition-colors duration-150 ${SIDEBAR_FOCUS_RING_CLASS} ${
        isActive
          ? 'bg-[var(--sb-soft)] text-[var(--sb-active-text)] font-semibold'
          : isHighlighted
          ? 'bg-[var(--sb-soft)]/50 text-[var(--sb-text-primary)] font-semibold hover:bg-[var(--sb-soft)]'
          : 'font-medium text-[var(--sb-text-primary)] hover:bg-[var(--sb-soft)]/70'
      }`}
    >
      {isActive && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--sb-primary)]"
        />
      )}
      <SubIcon
        aria-hidden="true"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`w-5 h-5 shrink-0 transition-colors duration-150 ${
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
