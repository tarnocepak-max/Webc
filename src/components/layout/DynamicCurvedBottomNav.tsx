import React, { useId } from 'react';

export interface DynamicCurvedNavItem {
  id: string;
  label: string;
  mobileLabel?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  onClick: () => void;
  badge?: number | string;
  exactBadge?: boolean;
  badgeToneClass?: string;
  badgeGlow?: boolean;
  showDot?: boolean;
  dotAriaLabel?: string;
  ariaCurrent?: 'page' | undefined;
  ariaExpanded?: boolean;
  testId?: string;
}

export interface DynamicCurvedBottomNavProps {
  items: DynamicCurvedNavItem[];
  activeId: string | null;
  isHidden: boolean;
  touchSize?: 'compact' | 'default' | 'large';
  maxWidthClass?: string;
}

export function resolveCurvedNavGeometry(
  items: ReadonlyArray<Pick<DynamicCurvedNavItem, 'id'>>,
  activeId: string | null
): {
  tabCount: number;
  activeIndex: number;
  hasActive: boolean;
} {
  const tabCount = Math.max(1, items.length);
  const activeIndex = activeId ? items.findIndex((item) => item.id === activeId) : -1;
  return {
    tabCount,
    activeIndex,
    hasActive: activeIndex >= 0
  };
}

export const DynamicCurvedBottomNav: React.FC<DynamicCurvedBottomNavProps> = ({
  items,
  activeId,
  isHidden,
  touchSize = 'default',
  maxWidthClass = 'max-w-lg'
}) => {
  const rawGradientId = useId();
  const notchGradientId = `mj-cnav-grad-${rawGradientId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const { tabCount, activeIndex, hasActive } = resolveCurvedNavGeometry(items, activeId);
  const safeIndex = hasActive ? activeIndex : 0;

  const barHeightClass =
    touchSize === 'large'
      ? 'h-[68px]'
      : touchSize === 'compact'
      ? 'h-[58px]'
      : 'h-[64px]';

  const carrierVars = {
    '--mj-nav-count': String(tabCount),
    '--mj-nav-idx': String(safeIndex)
  } as React.CSSProperties;

  return (
    <div
      style={carrierVars}
      className={`${maxWidthClass} mx-auto w-full relative overflow-visible ${barHeightClass} mj-curved-nav-shell ${
        isHidden
          ? 'translate-y-[calc(100%+3.25rem)] opacity-0 pointer-events-none'
          : 'translate-y-0 opacity-100 pointer-events-auto'
      }`}
    >
      {/* Background surface with true transparent concave notch (adapts seamlessly to Light & Dark page backgrounds) */}
      <div
        aria-hidden="true"
        className="mj-curved-nav-shadow absolute inset-0 pointer-events-none overflow-visible"
      >
        <div className="mj-curved-nav-track absolute inset-0 rounded-[26px] overflow-hidden">
          {hasActive ? (
            <div className="mj-curved-nav-carrier absolute inset-0 w-full h-full">
              {/* Left wing */}
              <div className="mj-curved-nav-wing absolute top-0 bottom-0 right-[calc(50%+42.5px)] w-[130%]" />

              {/* Center concave curved notch SVG cutout */}
              <svg
                viewBox="0 0 86 64"
                preserveAspectRatio="none"
                className="mj-curved-nav-notch-svg absolute left-1/2 top-0 -ml-[43px] w-[86px] h-full block"
              >
                <defs>
                  <linearGradient id={notchGradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" style={{ stopColor: 'var(--mj-cnav-bg-top)' }} />
                    <stop offset="100%" style={{ stopColor: 'var(--mj-cnav-bg-bottom)' }} />
                  </linearGradient>
                </defs>
                <path
                  d="M 0,0 C 15,0 17,31 43,31 C 69,31 71,0 86,0 L 86,64 L 0,64 Z"
                  fill={`url(#${notchGradientId})`}
                />
                <path
                  d="M 0,0.6 C 15,0.6 17,31 43,31 C 69,31 71,0.6 86,0.6"
                  fill="none"
                  stroke="var(--mj-cnav-border)"
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1="0"
                  y1="63.4"
                  x2="86"
                  y2="63.4"
                  stroke="var(--mj-cnav-border)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {/* Right wing */}
              <div className="mj-curved-nav-wing absolute top-0 bottom-0 left-[calc(50%+42.5px)] w-[130%]" />
            </div>
          ) : (
            <div className="mj-curved-nav-flat absolute inset-0 rounded-[26px]" />
          )}
          <div className="mj-curved-nav-cap-left absolute left-0 top-0 bottom-0 w-[26px] pointer-events-none" />
          <div className="mj-curved-nav-cap-right absolute right-0 top-0 bottom-0 w-[26px] pointer-events-none" />
        </div>
      </div>

      {/* Raised floating active circle sliding horizontally in phase with the concave notch */}
      <div
        aria-hidden="true"
        className={`mj-curved-nav-circle-layer absolute inset-0 pointer-events-none overflow-visible ${
          hasActive ? 'opacity-100 scale-100' : 'opacity-0 scale-75'
        }`}
      >
        <div className="mj-curved-nav-carrier absolute inset-0 w-full h-full">
          <div className="mj-curved-nav-circle absolute left-1/2 -top-[21px] -ml-[23px] w-[46px] h-[46px] rounded-full" />
        </div>
      </div>

      {/* Equal-width grid slots aligned 1:1 with the notch carrier math ((i + 0.5) / N) */}
      <div
        className="relative z-10 w-full h-full grid items-stretch"
        style={{ gridTemplateColumns: `repeat(${tabCount}, minmax(0, 1fr))` }}
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = hasActive && item.id === activeId;
          const isWideTextBadge =
            typeof item.badge === 'string' && item.badge.trim().length > 4;
          const renderedBadge =
            !item.exactBadge && typeof item.badge === 'number' && item.badge > 99
              ? '99+'
              : item.badge;
          const isMultiDigitExactBadge =
            Boolean(item.exactBadge) &&
            renderedBadge !== undefined &&
            String(renderedBadge).length >= 3;

          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={item.ariaCurrent ?? (isActive ? 'page' : undefined)}
              aria-expanded={item.ariaExpanded}
              data-testid={item.testId}
              data-active={isActive ? 'true' : 'false'}
              className={`mj-curved-nav-item relative w-full h-full flex flex-col items-center justify-end cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)] dark:focus-visible:ring-[#a380fe] rounded-[20px] group ${
                touchSize === 'compact' ? 'pb-[6px]' : 'pb-[8px]'
              }`}
            >
              {/* Icon anchor positioned so inactive rests in upper bar & active glides dead-center into the raised circle */}
              <span
                className={`mj-curved-nav-icon-wrap absolute top-[13px] left-1/2 flex items-center justify-center w-6 h-6 ${
                  isActive ? 'mj-curved-nav-icon-active text-white' : 'mj-curved-nav-icon-idle'
                }`}
              >
                <Icon
                  strokeWidth={isActive ? 2.3 : 1.9}
                  className="w-[19px] h-[19px] shrink-0 transition-transform duration-150 group-active:scale-90"
                />

                {renderedBadge !== undefined && (
                  <span
                    className={`absolute flex items-center justify-center rounded-full font-mono font-extrabold leading-none ring-2 tabular-nums whitespace-nowrap ${
                      isWideTextBadge
                        ? '-top-3.5 left-1/2 -translate-x-1/2 w-auto px-1.5 h-[15px] text-[7.5px] sm:text-[8.5px] tracking-tight shadow-xs'
                        : isMultiDigitExactBadge
                        ? '-top-2 -right-2 sm:-right-2.5 w-auto min-w-[18px] h-[15px] px-1 text-[8px] sm:text-[8.5px]'
                        : '-top-1.5 -right-2 min-w-[15px] h-[15px] px-1 text-[8px] sm:text-[8.5px]'
                    } ${
                      isActive
                        ? 'ring-[#7135B5] dark:ring-[#8B5CF6]'
                        : 'ring-[#F5EEFF] dark:ring-[#1E123B]'
                    } ${item.badgeGlow ? 'mj-glow-dot ' : ''}${
                      item.badgeToneClass || 'bg-[#D45B66] dark:bg-rose-500 text-white'
                    }`}
                  >
                    {renderedBadge}
                  </span>
                )}

                {item.showDot && (
                  <span
                    aria-label={item.dotAriaLabel || 'Status aktif'}
                    className={`absolute -top-0.5 -right-1.5 w-2.5 h-2.5 rounded-full bg-[#218A63] dark:bg-emerald-500 mj-glow-dot ring-2 ${
                      isActive
                        ? 'ring-[#7135B5] dark:ring-[#8B5CF6]'
                        : 'ring-[#F5EEFF] dark:ring-[#1E123B]'
                    }`}
                  />
                )}
              </span>

              <span
                className={`relative z-10 px-0.5 w-full truncate leading-tight tracking-tight text-center transition-colors duration-200 ${
                  touchSize === 'large'
                    ? 'text-[9.5px] min-[375px]:text-[10.5px]'
                    : tabCount >= 5
                    ? 'text-[8.5px] min-[375px]:text-[9.5px]'
                    : 'text-[9.5px]'
                } ${isActive ? 'mj-curved-nav-label-active' : 'mj-curved-nav-label-idle'}`}
              >
                {item.mobileLabel ? (
                  <>
                    <span className="hidden sm:inline">{item.label}</span>
                    <span className="sm:hidden">{item.mobileLabel}</span>
                  </>
                ) : (
                  item.label
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
