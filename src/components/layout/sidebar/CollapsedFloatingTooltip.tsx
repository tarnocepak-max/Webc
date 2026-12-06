import React from 'react';
import { FloatingTooltipState } from './SidebarTypes';

interface CollapsedFloatingTooltipProps {
  tooltip: FloatingTooltipState | null;
}

export const CollapsedFloatingTooltip: React.FC<CollapsedFloatingTooltipProps> = ({ tooltip }) => {
  if (!tooltip) return null;

  return (
    <div
      role="tooltip"
      style={{ top: tooltip.top, left: tooltip.left }}
      className="fixed -translate-y-1/2 z-[70] pointer-events-none px-3 py-1.5 rounded-xl mj-sb-tooltip dark:bg-[#1A1034]/95 dark:backdrop-blur-xl dark:border dark:border-white/[0.16] dark:text-white dark:shadow-[0_14px_32px_rgba(0,0,0,0.45)] flex items-center gap-2 whitespace-nowrap transition-opacity duration-150"
    >
      <span className="text-[12px] font-semibold tracking-tight">{tooltip.label}</span>
      {tooltip.badgeText !== undefined && (
        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums bg-[var(--theme-sb-soft)] text-[var(--theme-sb-primary)] dark:bg-[#7135b5] dark:text-white">
          {tooltip.badgeText}
        </span>
      )}
    </div>
  );
};
