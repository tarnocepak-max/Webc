import React from 'react';
import { FloatingTooltipState, SIDEBAR_MINI_TOOLTIP_ID } from './SidebarTypes';

interface CollapsedFloatingTooltipProps {
  id?: string;
  tooltip: FloatingTooltipState | null;
}

export const CollapsedFloatingTooltip: React.FC<CollapsedFloatingTooltipProps> = ({
  id = SIDEBAR_MINI_TOOLTIP_ID,
  tooltip
}) => {
  if (!tooltip) return null;

  return (
    <div
      id={id}
      role="tooltip"
      style={{ top: tooltip.top, left: tooltip.left }}
      className="fixed -translate-y-1/2 z-[70] pointer-events-none px-3 py-1.5 rounded-xl mj-sb-tooltip flex items-center gap-2 whitespace-nowrap transition-opacity duration-150"
    >
      <span className="text-xs font-semibold tracking-tight">{tooltip.label}</span>
      {tooltip.badgeText !== undefined && (
        <span className="px-1.5 py-0.5 rounded-full text-xs leading-none font-mono font-bold tabular-nums bg-[var(--sb-tooltip-badge-bg)] text-[var(--sb-tooltip-badge-text)]">
          {tooltip.badgeText}
        </span>
      )}
    </div>
  );
};
