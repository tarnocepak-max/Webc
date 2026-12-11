import React from 'react';
import { MoraSidebarLogo } from '../../common/branding/MoraSidebarLogo';
import { SidebarCollapseButton } from './SidebarCollapseButton';
import {
  SIDEBAR_FOCUS_RING_CLASS,
  SIDEBAR_MINI_TOOLTIP_ID,
  TooltipHoverHandler,
  TooltipLeaveHandler
} from './SidebarTypes';

interface SidebarBrandProps {
  appName?: string;
  isDrawerMode: boolean;
  isMiniMode: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onCloseDrawer: () => void;
  onTooltipShow?: TooltipHoverHandler;
  onTooltipHide?: TooltipLeaveHandler;
  activeTooltipTriggerId?: string | null;
  tooltipId?: string;
}

export const SidebarBrand: React.FC<SidebarBrandProps> = ({
  appName,
  isDrawerMode,
  isMiniMode,
  onExpand,
  onCollapse,
  onCloseDrawer,
  onTooltipShow,
  onTooltipHide,
  activeTooltipTriggerId,
  tooltipId = SIDEBAR_MINI_TOOLTIP_ID
}) => {
  const brandTriggerId = 'brand-expand';

  return (
    <div
      className={`${
        isMiniMode
          ? 'px-2 py-3 flex-col gap-2 items-center'
          : 'px-4 py-3.5 justify-between items-center'
      } flex border-b border-[var(--theme-sb-border)]/90 dark:border-white/[0.12] shrink-0`}
    >
      {isMiniMode ? (
        <>
          <button
            type="button"
            onClick={onExpand}
            onMouseEnter={e => onTooltipShow?.(e, 'Perluas Sidebar Mora', undefined, brandTriggerId)}
            onFocus={e => onTooltipShow?.(e, 'Perluas Sidebar Mora', undefined, brandTriggerId)}
            onMouseLeave={() => onTooltipHide?.()}
            onBlur={() => onTooltipHide?.()}
            aria-describedby={activeTooltipTriggerId === brandTriggerId ? tooltipId : undefined}
            className={`relative w-11 h-11 rounded-[14px] bg-gradient-to-br from-[#230E3D] via-[#4C1D95] to-[#7135B5] dark:from-[#160D29] dark:via-[#35105E] dark:to-[#7135B5] border border-[#A380FE]/50 dark:border-[#A380FE]/45 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_6px_16px_-4px_rgba(88,20,156,0.45),0_2px_8px_-2px_rgba(163,128,254,0.24)] dark:shadow-[0_6px_16px_rgba(10,4,24,0.68),0_0_14px_-4px_rgba(163,128,254,0.34),inset_0_1px_0_rgba(233,213,255,0.24)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 cursor-pointer overflow-hidden ${SIDEBAR_FOCUS_RING_CLASS}`}
            title="Perluas Sidebar Mora"
            aria-label="Perluas Sidebar"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-1 top-[1.5px] h-[1.5px] rounded-full bg-gradient-to-r from-[#DAB9FF]/75 via-white/75 to-[#A380FE]/70"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-2 -right-2 w-6 h-6 rounded-full bg-[#A380FE]/28 blur-[6px]"
            />
            <MoraSidebarLogo collapsed={true} appName={appName} />
          </button>
          <SidebarCollapseButton
            isDrawerMode={isDrawerMode}
            isMiniMode={isMiniMode}
            onCollapse={onCollapse}
            onExpand={onExpand}
            onCloseDrawer={onCloseDrawer}
            onTooltipShow={onTooltipShow}
            onTooltipHide={onTooltipHide}
            activeTooltipTriggerId={activeTooltipTriggerId}
            tooltipId={tooltipId}
          />
        </>
      ) : (
        <>
          <MoraSidebarLogo collapsed={false} appName={appName} />

          <SidebarCollapseButton
            isDrawerMode={isDrawerMode}
            isMiniMode={isMiniMode}
            onCollapse={onCollapse}
            onExpand={onExpand}
            onCloseDrawer={onCloseDrawer}
            onTooltipShow={onTooltipShow}
            onTooltipHide={onTooltipHide}
            activeTooltipTriggerId={activeTooltipTriggerId}
            tooltipId={tooltipId}
          />
        </>
      )}
    </div>
  );
};
