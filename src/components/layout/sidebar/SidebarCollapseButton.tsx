import React from 'react';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';

interface SidebarCollapseButtonProps {
  isDrawerMode: boolean;
  isMiniMode: boolean;
  onCollapse: () => void;
  onExpand: () => void;
  onCloseDrawer: () => void;
}

export const SidebarCollapseButton: React.FC<SidebarCollapseButtonProps> = ({
  isDrawerMode,
  isMiniMode,
  onCollapse,
  onExpand,
  onCloseDrawer
}) => {
  if (isDrawerMode) {
    return (
      <button
        type="button"
        onClick={onCloseDrawer}
        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl mj-sb-collapse-btn dark:bg-[#281744] dark:border dark:border-[rgba(185,154,255,0.18)] dark:text-[#B9A5D8] dark:hover:text-[#DCC5FF] dark:hover:bg-[#35105E] transition-all duration-200 cursor-pointer shrink-0"
        title="Tutup Menu"
        aria-label="Tutup Menu"
      >
        <X className="w-4 h-4" />
      </button>
    );
  }

  if (isMiniMode) {
    return (
      <button
        type="button"
        onClick={onExpand}
        className="w-9 h-8 flex items-center justify-center rounded-xl mj-sb-collapse-btn dark:bg-[#281744] dark:border dark:border-[rgba(185,154,255,0.18)] dark:text-[#B99AFF] dark:hover:text-[#DCC5FF] dark:hover:bg-[#35105E] transition-all duration-200 cursor-pointer shrink-0"
        title="Perluas Sidebar"
        aria-label="Perluas Sidebar"
      >
        <PanelLeftOpen className="w-4 h-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onCollapse}
      className="w-8 h-8 flex items-center justify-center rounded-xl mj-sb-collapse-btn dark:bg-[#281744] dark:border dark:border-[rgba(185,154,255,0.18)] dark:text-[#B99AFF] dark:hover:text-[#DCC5FF] dark:hover:bg-[#35105E] transition-all duration-200 cursor-pointer shrink-0"
      title="Mode Ikon Ringkas (76px)"
      aria-label="Mode Ikon Ringkas"
    >
      <PanelLeftClose className="w-4 h-4" />
    </button>
  );
};
