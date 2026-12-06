import React from 'react';
import { SidebarBadgeInfo, TooltipHoverHandler, TooltipLeaveHandler } from './SidebarTypes';
import { ColoredNavIcon } from './ColoredNavIcon';
import { resolveNavCategoryPalette } from './navIconPalette';

interface StandaloneMenuItemProps {
  id: string;
  categoryId?: string;
  label: string;
  icon: React.ElementType;
  isActive: boolean;
  isMiniMode: boolean;
  isDrawerMode: boolean;
  badgeInfo: SidebarBadgeInfo | null;
  onClick: (id: string) => void;
  onTooltipShow?: TooltipHoverHandler;
  onTooltipHide?: TooltipLeaveHandler;
}

const BADGE_CLASSES = {
  rose: {
    active: 'bg-[#D45B66] text-white dark:bg-[#DC4C5A] dark:text-white',
    idle: 'bg-[#D45B66] text-white dark:bg-[#DC4C5A] dark:text-white'
  },
  amber: {
    active: 'bg-[#FFF2D9] text-[#B45309] dark:bg-[#E59A27]/30 dark:text-[#FDE68A]',
    idle: 'bg-[#FFF2D9] text-[#B45309] dark:bg-[#E59A27]/25 dark:text-[#FBBF24]'
  },
  emerald: {
    active: 'bg-[#E4F5EC] text-[#15803D] dark:bg-[#16A36A]/30 dark:text-emerald-200',
    idle: 'bg-[#E4F5EC] text-[#15803D] dark:bg-[#16A36A]/25 dark:text-emerald-300'
  },
  purple: {
    active: 'bg-[var(--theme-sb-primary)] text-white dark:bg-white/20 dark:text-white',
    idle: 'bg-[var(--theme-sb-soft)] text-[var(--theme-sb-primary)] border border-[var(--theme-sb-border)] dark:border-transparent dark:bg-[#35105E] dark:text-[#D8B4FE]'
  }
} as const;

export const StandaloneMenuItem: React.FC<StandaloneMenuItemProps> = ({
  id,
  categoryId,
  label,
  icon: Icon,
  isActive,
  isMiniMode,
  isDrawerMode,
  badgeInfo,
  onClick,
  onTooltipShow,
  onTooltipHide
}) => {
  const palette = resolveNavCategoryPalette(id, categoryId);
  const isCleanSolidAdmin = palette.key === 'admin';

  if (isMiniMode) {
    return (
      <button
        type="button"
        onClick={() => onClick(id)}
        onMouseEnter={e => onTooltipShow?.(e, label, badgeInfo?.text)}
        onFocus={e => onTooltipShow?.(e, label, badgeInfo?.text)}
        onMouseLeave={() => onTooltipHide?.()}
        onBlur={() => onTooltipHide?.()}
        aria-label={label}
        aria-current={isActive ? 'page' : undefined}
        style={isActive ? { boxShadow: palette.activeGlowShadow } : undefined}
        className={`group relative w-11 h-11 rounded-[14px] flex items-center justify-center cursor-pointer ${
          isCleanSolidAdmin
            ? `transition-colors duration-150 ${
                isActive
                  ? palette.activeRowClass
                  : `border border-transparent text-[var(--theme-sb-text-primary)] dark:text-[#CEC0E8] dark:hover:text-white ${palette.hoverRowClass}`
              }`
            : `transition-all duration-200 ${
                isActive
                  ? `backdrop-blur-md ${palette.activeRowClass}`
                  : `border border-transparent text-[var(--theme-sb-text-primary)] dark:text-[#CEC0E8] dark:hover:text-white hover:-translate-y-[1px] active:translate-y-[1px] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_4px_10px_-4px_rgba(var(--theme-sb-deep-rgb),0.12)] dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_-4px_rgba(0,0,0,0.35)] ${palette.hoverRowClass}`
              }`
        }`}
      >
        <ColoredNavIcon
          icon={Icon}
          itemId={id}
          categoryId={categoryId}
          isActive={isActive}
          variant="mini"
        />
        {badgeInfo && (
          <span
            className={`absolute -top-1 -right-1 min-w-[17px] w-auto h-[17px] px-1 rounded-full text-[9px] font-mono font-bold flex items-center justify-center tabular-nums whitespace-nowrap ring-2 ring-[var(--theme-sb-bg)] dark:ring-[#160D29] ${
              badgeInfo.color === 'rose'
                ? 'bg-[#D45B66] dark:bg-[#DC4C5A] text-white'
                : badgeInfo.color === 'amber'
                ? 'bg-[#C88735] dark:bg-[#D97706] text-white'
                : badgeInfo.color === 'emerald'
                ? 'bg-[#218A63] dark:bg-[#16A36A] text-white'
                : 'bg-[var(--theme-sb-primary)] dark:bg-[#7b1eca] text-white'
            }`}
          >
            {!badgeInfo.exact && typeof badgeInfo.text === 'number' && badgeInfo.text > 99
              ? '99+'
              : badgeInfo.text}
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
      style={isActive ? { boxShadow: palette.activeGlowShadow } : undefined}
      className={`group w-full flex items-center gap-2.5 px-3 ${
        isDrawerMode ? 'min-h-[44px] py-2.5' : 'py-2.5'
      } rounded-[14px] text-[13px] cursor-pointer transition-all duration-200 ${
        isActive
          ? `backdrop-blur-md font-bold ${palette.activeRowClass}`
          : `border border-transparent font-semibold text-[var(--theme-sb-text-primary)] dark:text-[#CEC0E8] dark:hover:text-white hover:-translate-y-[1px] active:translate-y-[1px] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_4px_10px_-4px_rgba(var(--theme-sb-deep-rgb),0.12)] dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_-4px_rgba(0,0,0,0.35)] ${palette.hoverRowClass}`
      }`}
    >
      <ColoredNavIcon
        icon={Icon}
        itemId={id}
        categoryId={categoryId}
        isActive={isActive}
        variant="main"
      />
      <span className="flex-1 text-left truncate whitespace-nowrap">{label}</span>
      {badgeInfo && (
        <span
          className={`ml-1 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-full tabular-nums shrink-0 ${badgeTone}`}
        >
          {badgeInfo.text}
        </span>
      )}
    </button>
  );
};

