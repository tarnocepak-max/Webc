import React from 'react';
import { NAV_CATEGORY_PALETTES, resolveNavCategoryPalette } from './navIconPalette';

/**
 * Shared SVG gradient definitions for all category-colored navigation icons.
 * Uses userSpaceOnUse (2..22 across Lucide's 24x24 viewBox) so horizontal and
 * vertical <line>/<path> primitives never collapse to zero bounding-box height/width.
 */
export const SidebarIconGradientDefs: React.FC = () => (
  <svg
    width="0"
    height="0"
    aria-hidden="true"
    focusable="false"
    className="absolute w-0 h-0 overflow-hidden pointer-events-none"
  >
    <defs>
      {Object.values(NAV_CATEGORY_PALETTES).map(palette => (
        <React.Fragment key={palette.key}>
          <linearGradient
            id={palette.gradId}
            gradientUnits="userSpaceOnUse"
            x1="2"
            y1="2"
            x2="22"
            y2="22"
          >
            <stop offset="0%" stopColor={palette.strokeFrom} />
            <stop offset="100%" stopColor={palette.strokeTo} />
          </linearGradient>
          <linearGradient
            id={palette.activeGradId}
            gradientUnits="userSpaceOnUse"
            x1="2"
            y1="2"
            x2="22"
            y2="22"
          >
            <stop offset="0%" stopColor={palette.activeStrokeFrom} />
            <stop offset="100%" stopColor={palette.activeStrokeTo} />
          </linearGradient>
        </React.Fragment>
      ))}
    </defs>
  </svg>
);

export type ColoredNavIconVariant = 'main' | 'mini' | 'submenu' | 'accordion' | 'search';

interface ColoredNavIconProps {
  icon: React.ElementType;
  itemId: string;
  categoryId?: string;
  isActive?: boolean;
  isHighlighted?: boolean;
  variant?: ColoredNavIconVariant;
}

const VARIANT_DIMENSIONS: Record<
  ColoredNavIconVariant,
  { chip: string; icon: string; strokeWidth: number; activeStrokeWidth: number }
> = {
  main: {
    chip: 'w-7 h-7 rounded-[10px]',
    icon: 'w-[15.5px] h-[15.5px]',
    strokeWidth: 2.05,
    activeStrokeWidth: 2.25
  },
  mini: {
    chip: 'w-7 h-7 rounded-[10px]',
    icon: 'w-[16px] h-[16px]',
    strokeWidth: 2.05,
    activeStrokeWidth: 2.25
  },
  submenu: {
    chip: 'w-6 h-6 rounded-[8px]',
    icon: 'w-[13.5px] h-[13.5px]',
    strokeWidth: 2,
    activeStrokeWidth: 2.2
  },
  search: {
    chip: 'w-6 h-6 rounded-[8px]',
    icon: 'w-[13.5px] h-[13.5px]',
    strokeWidth: 2,
    activeStrokeWidth: 2.2
  },
  accordion: {
    chip: 'w-5 h-5 rounded-[6.5px]',
    icon: 'w-[12.5px] h-[12.5px]',
    strokeWidth: 2.1,
    activeStrokeWidth: 2.25
  }
};

export const ColoredNavIcon: React.FC<ColoredNavIconProps> = ({
  icon: Icon,
  itemId,
  categoryId,
  isActive = false,
  isHighlighted = false,
  variant = 'main'
}) => {
  const palette = resolveNavCategoryPalette(itemId, categoryId);
  const dims = VARIANT_DIMENSIONS[variant];

  const isLuminous = isActive || isHighlighted;
  const isCleanSolidAdmin = palette.key === 'admin';
  const isSubordinateVariant = variant === 'submenu' || variant === 'search';
  const darkIdleStrokeClass = isHighlighted
    ? 'text-[#DCC5FF]'
    : isSubordinateVariant
    ? 'text-[#B9A5D8] group-hover:text-[#DCC5FF]'
    : 'text-[#B99AFF] group-hover:text-[#DCC5FF]';

  if (isCleanSolidAdmin) {
    return (
      <span
        className={`relative ${dims.chip} flex items-center justify-center shrink-0 transition-colors duration-150 ${
          isActive
            ? palette.activeChipClass
            : `${palette.chipClass} dark:shadow-[0_2px_6px_-2px_rgba(12,6,26,0.55),inset_0_1px_0_rgba(185,154,255,0.06)]`
        }`}
      >
        <Icon
          aria-hidden="true"
          stroke="var(--theme-sb-primary)"
          strokeWidth={isActive ? dims.activeStrokeWidth : dims.strokeWidth}
          className={`${dims.icon} relative z-10 dark:hidden`}
        />
        <Icon
          aria-hidden="true"
          stroke={isActive ? '#FFFFFF' : 'currentColor'}
          strokeWidth={isActive ? dims.activeStrokeWidth : dims.strokeWidth}
          className={`${dims.icon} relative z-10 hidden dark:block transition-colors duration-150 ${
            isActive ? 'text-white' : darkIdleStrokeClass
          }`}
        />
      </span>
    );
  }

  return (
    <span
      className={`relative ${dims.chip} flex items-center justify-center shrink-0 transition-all duration-200 ${
        isActive
          ? `${palette.activeChipClass} scale-[1.03]`
          : isHighlighted
          ? `${palette.chipClass} ring-1 ring-current/15 dark:ring-[rgba(185,154,255,0.28)] dark:shadow-[0_2px_8px_-2px_rgba(12,6,26,0.55)]`
          : `${palette.chipClass} group-hover:scale-[1.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.78)] dark:shadow-[0_2px_6px_-2px_rgba(12,6,26,0.55),inset_0_1px_0_rgba(185,154,255,0.06)]`
      }`}
      style={isActive ? { boxShadow: palette.activeChipShadow } : undefined}
    >
      {/* Subtle glossy top specular sheen on active gradient chip */}
      {isActive && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-[2px] top-[1.5px] h-[42%] rounded-t-[7px] bg-gradient-to-b from-white/40 to-transparent"
        />
      )}

      {isActive ? (
        <Icon
          aria-hidden="true"
          stroke="#FFFFFF"
          strokeWidth={dims.activeStrokeWidth}
          className={`${dims.icon} relative z-10 text-white drop-shadow-[0_1px_2px_rgba(16,8,36,0.32)]`}
        />
      ) : (
        <>
          <Icon
            aria-hidden="true"
            stroke={`url(#${palette.gradId})`}
            strokeWidth={isLuminous ? dims.activeStrokeWidth : dims.strokeWidth}
            className={`${dims.icon} relative z-10 dark:hidden`}
          />
          <Icon
            aria-hidden="true"
            stroke="currentColor"
            strokeWidth={isLuminous ? dims.activeStrokeWidth : dims.strokeWidth}
            className={`${dims.icon} relative z-10 hidden dark:block transition-colors duration-200 ${darkIdleStrokeClass}`}
          />
        </>
      )}
    </span>
  );
};
