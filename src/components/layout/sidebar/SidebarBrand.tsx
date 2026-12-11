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
      } flex border-b border-[var(--sb-divider)] shrink-0`}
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
            className={`relative w-11 h-11 rounded-[14px] mj-sb-brand-mini-btn flex items-center justify-center transition-colors duration-150 cursor-pointer overflow-hidden ${SIDEBAR_FOCUS_RING_CLASS}`}
            title="Perluas Sidebar Mora"
            aria-label="Perluas Sidebar"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-1 top-[1.5px] h-[1.5px] rounded-full mj-sb-brand-mini-sheen"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-2 -right-2 w-6 h-6 rounded-full mj-sb-brand-mini-glow blur-[6px]"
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
