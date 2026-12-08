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
            className="relative w-11 h-11 rounded-[14px] bg-gradient-to-br from-[#230E3D] via-[#4C1D95] to-[#7C3AED] dark:from-[#1B0A33] dark:via-[#3E1673] dark:to-[#6D28D9] border border-[#A78BFA]/45 dark:border-[#22D3EE]/30 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_6px_16px_-4px_rgba(88,20,156,0.42),0_2px_8px_-2px_rgba(6,182,212,0.22)] dark:shadow-[0_6px_16px_rgba(10,4,24,0.68),0_0_14px_-4px_rgba(34,211,238,0.28),inset_0_1px_0_rgba(233,213,255,0.2)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 cursor-pointer overflow-hidden"
            title="Perluas Sidebar Mora"
            aria-label="Perluas Sidebar"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-1 top-[1.5px] h-[1.5px] rounded-full bg-gradient-to-r from-[#22D3EE]/60 via-white/70 to-[#C084FC]/60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-2 -right-2 w-6 h-6 rounded-full bg-[#22D3EE]/25 blur-[6px]"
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
