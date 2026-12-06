import React from 'react';
import { MoraSidebarLogo } from '../../common/branding/MoraSidebarLogo';
import { SidebarCollapseButton } from './SidebarCollapseButton';

interface SidebarBrandProps {
  appName?: string;
  isDrawerMode: boolean;
  isMiniMode: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onCloseDrawer: () => void;
}

export const SidebarBrand: React.FC<SidebarBrandProps> = ({
  appName,
  isDrawerMode,
  isMiniMode,
  onExpand,
  onCollapse,
  onCloseDrawer
}) => {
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
            className="relative w-11 h-11 rounded-[14px] bg-gradient-to-br from-[var(--theme-sb-bg)] via-[var(--theme-sb-soft)] to-[var(--theme-primary-soft)] dark:bg-none dark:bg-[#281744] border border-[var(--theme-sb-border)] dark:border-[rgba(185,154,255,0.20)] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.98),inset_0_-1px_0_rgba(var(--theme-sb-rgb),0.10),0_6px_16px_-4px_rgba(var(--theme-sb-rgb),0.28),0_2px_6px_-2px_rgba(var(--theme-primary-rgb),0.18)] dark:shadow-[0_4px_14px_rgba(12,6,26,0.48),inset_0_1px_0_rgba(185,154,255,0.08)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 cursor-pointer overflow-hidden"
            title="Perluas Sidebar Mora"
            aria-label="Perluas Sidebar"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-1 top-0.5 h-[42%] rounded-t-[10px] bg-gradient-to-b from-white/75 to-transparent dark:from-transparent"
            />
            <MoraSidebarLogo collapsed={true} appName={appName} />
          </button>
          <SidebarCollapseButton
            isDrawerMode={isDrawerMode}
            isMiniMode={isMiniMode}
            onCollapse={onCollapse}
            onExpand={onExpand}
            onCloseDrawer={onCloseDrawer}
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
          />
        </>
      )}
    </div>
  );
};
