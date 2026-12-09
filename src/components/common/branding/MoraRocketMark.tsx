import React from 'react';

export type MoraRocketSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;
export type MoraRocketOrientation = 'upright' | 'angled';
export type MoraRocketEngineState = 'off' | 'descending' | 'landing' | 'idle';

export interface MoraRocketMarkProps {
  size?: MoraRocketSize;
  orientation?: MoraRocketOrientation;
  withTrail?: boolean;
  showEngineFlame?: boolean;
  engineState?: MoraRocketEngineState;
  monochrome?: boolean;
  monoColor?: string;
  className?: string;
  ariaLabel?: string;
}

const SIZE_MAP: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', number> = {
  xs: 20,
  sm: 28,
  md: 42,
  lg: 58,
  xl: 74
};

/**
 * Master MoraJaws 2.0 Rocket Mark SVG.
 * Single source of truth for the MoraJaws futuristic rocket & purple/lilac fiber optic identity
 * across Login, Account Initialization, Sidebar, Top Bar, and Loading Toasts.
 */
export const MoraRocketMark: React.FC<MoraRocketMarkProps> = ({
  size = 'md',
  orientation = 'upright',
  withTrail = true,
  showEngineFlame = true,
  engineState = 'idle',
  monochrome = false,
  monoColor = 'currentColor',
  className = '',
  ariaLabel = 'MoraJaws Rocket'
}) => {
  const uid = React.useId().replace(/:/g, '');
  const px = typeof size === 'number' ? size : SIZE_MAP[size] ?? 42;
  const isTiny = px <= 24;
  const rotateDeg = orientation === 'angled' ? 32 : 0;
  const flameVisible = showEngineFlame && engineState !== 'off' && !monochrome;
  const flameScaleY = engineState === 'descending' ? 1.18 : engineState === 'landing' ? 1.06 : 0.88;
  const flameClass =
    engineState === 'descending'
      ? 'mj-rocket-flame-active'
      : engineState === 'landing'
      ? 'mj-rocket-flame-landing'
      : 'mj-rocket-flame-idle';

  return (
    <svg
      viewBox="0 0 64 64"
      width={px}
      height={px}
      fill="none"
      className={`select-none overflow-visible shrink-0 ${className}`}
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        {/* Sleek Metallic White + Soft Lilac Hull */}
        <linearGradient id={`mrmHull-${uid}`} x1="20" y1="12" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#F5EEFF" />
          <stop offset="100%" stopColor="#DAB9FF" />
        </linearGradient>

        {/* Dark Purple -> Violet Nose & Fins */}
        <linearGradient id={`mrmViolet-${uid}`} x1="22" y1="6" x2="46" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A380FE" />
          <stop offset="48%" stopColor="#7135B5" />
          <stop offset="100%" stopColor="#261442" />
        </linearGradient>

        {/* Deep Purple Collar & Bezel */}
        <linearGradient id={`mrmDeep-${uid}`} x1="26" y1="20" x2="38" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#35105E" />
          <stop offset="100%" stopColor="#160D29" />
        </linearGradient>

        {/* Purple / Lilac Technological Accent Gradient */}
        <linearGradient id={`mrmLilacAccent-${uid}`} x1="16" y1="18" x2="48" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DAB9FF" />
          <stop offset="45%" stopColor="#A380FE" />
          <stop offset="75%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#7135B5" />
        </linearGradient>

        {/* Luminous White & Lilac Cockpit Lens */}
        <radialGradient id={`mrmWindow-${uid}`} cx="40%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="48%" stopColor="#DAB9FF" />
          <stop offset="82%" stopColor="#A380FE" />
          <stop offset="100%" stopColor="#7135B5" />
        </radialGradient>

        {/* Engine Flame: Orange & Warm Yellow */}
        <linearGradient id={`mrmFlameOuter-${uid}`} x1="32" y1="45" x2="32" y2="61" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FB923C" stopOpacity="0.96" />
          <stop offset="52%" stopColor="#F97316" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`mrmFlameCore-${uid}`} x1="32" y1="45" x2="32" y2="57" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="45%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#F97316" stopOpacity="0.1" />
        </linearGradient>

        {/* Fiber Optic Purple & Lilac Trails */}
        <linearGradient id={`mrmFiberA-${uid}`} x1="8" y1="54" x2="54" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7135B5" stopOpacity="0.28" />
          <stop offset="50%" stopColor="#A380FE" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#DAB9FF" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id={`mrmFiberB-${uid}`} x1="12" y1="58" x2="56" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7135B5" stopOpacity="0.24" />
          <stop offset="50%" stopColor="#8B5CF6" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#DAB9FF" stopOpacity="0.95" />
        </linearGradient>
      </defs>

      <g transform={rotateDeg !== 0 ? `rotate(${rotateDeg} 32 32)` : undefined}>
        {/* Minimalist Purple & Lilac Fiber Optic Trails */}
        {withTrail && (
          <g className={isTiny ? undefined : 'mj-fiber-pulse'}>
            <path
              d="M 27 47 C 21 52, 16 55, 11 58"
              stroke={monochrome ? monoColor : `url(#mrmFiberA-${uid})`}
              strokeOpacity={monochrome ? 0.65 : 1}
              strokeWidth={isTiny ? 2.1 : 1.7}
              strokeLinecap="round"
            />
            <path
              d="M 37 47 C 43 52, 48 55, 53 58"
              stroke={monochrome ? monoColor : `url(#mrmFiberB-${uid})`}
              strokeOpacity={monochrome ? 0.55 : 1}
              strokeWidth={isTiny ? 2.1 : 1.7}
              strokeLinecap="round"
            />
            {!isTiny && (
              <>
                <path
                  d="M 14 42 C 12 31, 16 21, 23 15"
                  stroke={monochrome ? monoColor : `url(#mrmFiberA-${uid})`}
                  strokeOpacity={monochrome ? 0.35 : 0.78}
                  strokeWidth="1.25"
                  strokeLinecap="round"
                  strokeDasharray="3 3"
                />
                <path
                  d="M 50 42 C 52 31, 48 21, 41 15"
                  stroke={monochrome ? monoColor : `url(#mrmFiberB-${uid})`}
                  strokeOpacity={monochrome ? 0.35 : 0.78}
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />
                <circle
                  cx="11"
                  cy="58"
                  r="1.6"
                  fill={monochrome ? monoColor : '#A380FE'}
                />
                <circle
                  cx="53"
                  cy="58"
                  r="1.6"
                  fill={monochrome ? monoColor : '#8B5CF6'}
                />
                <circle
                  cx="23"
                  cy="15"
                  r="1.4"
                  fill={monochrome ? monoColor : '#DAB9FF'}
                />
              </>
            )}
          </g>
        )}

        {/* Engine Exhaust Flame (Orange + Warm Yellow + Subtle Violet Aura) */}
        {flameVisible && (
          <g
            className={flameClass}
            style={{
              transformOrigin: '32px 46px',
              transform: `scaleY(${flameScaleY})`
            }}
          >
            {/* Outer Soft Violet-Orange Plume */}
            <path
              d="M 27.5 46 C 26.5 51.5, 29 56.5, 32 60 C 35 56.5, 37.5 51.5, 36.5 46 Z"
              fill={`url(#mrmFlameOuter-${uid})`}
            />
            {/* Inner Warm Yellow Core */}
            <path
              d="M 29.4 46 C 29 50, 30.3 53.5, 32 56 C 33.7 53.5, 35 50, 34.6 46 Z"
              fill={`url(#mrmFlameCore-${uid})`}
            />
          </g>
        )}

        {/* Left & Right Aerodynamic Stabilizer Fins with Light Lilac Leading Trim */}
        <path
          d="M 23 32 L 15 41.5 C 14.3 42.4, 15 43.8, 16.2 43.4 L 24 40.5 Z"
          fill={monochrome ? monoColor : `url(#mrmViolet-${uid})`}
          stroke={monochrome ? undefined : '#DAB9FF'}
          strokeOpacity={monochrome ? undefined : 0.78}
          strokeWidth={monochrome ? undefined : 0.85}
          strokeLinejoin="round"
        />
        <path
          d="M 41 32 L 49 41.5 C 49.7 42.4, 49 43.8, 47.8 43.4 L 40 40.5 Z"
          fill={monochrome ? monoColor : `url(#mrmViolet-${uid})`}
          stroke={monochrome ? undefined : '#DAB9FF'}
          strokeOpacity={monochrome ? undefined : 0.78}
          strokeWidth={monochrome ? undefined : 0.85}
          strokeLinejoin="round"
        />

        {/* Thruster Nozzle Collar */}
        <path
          d="M 27 42.5 L 25.8 46.5 L 38.2 46.5 L 37 42.5 Z"
          fill={monochrome ? monoColor : `url(#mrmDeep-${uid})`}
          stroke={monochrome ? undefined : '#A380FE'}
          strokeOpacity={monochrome ? undefined : 0.72}
          strokeWidth={monochrome ? undefined : 0.75}
          strokeLinejoin="round"
        />

        {/* Streamlined Main Rocket Fuselage */}
        <path
          d="M 32 7 C 39.2 14.5, 42.5 24.5, 40.5 38.5 L 38.2 43 L 25.8 43 L 23.5 38.5 C 21.5 24.5, 24.8 14.5, 32 7 Z"
          fill={monochrome ? monoColor : `url(#mrmHull-${uid})`}
          stroke={monochrome ? undefined : '#8B5CF6'}
          strokeOpacity={monochrome ? undefined : 0.78}
          strokeWidth={monochrome ? undefined : isTiny ? 1.25 : 0.95}
          strokeLinejoin="round"
        />

        {/* Violet Nose Cone Cap with Lilac Separator Ring */}
        <path
          d="M 32 7 C 36.2 11.4, 38.9 16.5, 40.1 21.5 C 35 20, 29 20, 23.9 21.5 C 25.1 16.5, 27.8 11.4, 32 7 Z"
          fill={monochrome ? monoColor : `url(#mrmViolet-${uid})`}
        />
        {!monochrome && (
          <path
            d="M 24.2 21.4 C 29.2 19.9, 34.8 19.9, 39.8 21.4"
            stroke={`url(#mrmLilacAccent-${uid})`}
            strokeWidth={isTiny ? 1.35 : 1.15}
            strokeLinecap="round"
          />
        )}

        {/* Specular White + Purple Telemetry Fuselage Rim Highlight */}
        {!monochrome && !isTiny && (
          <>
            <path
              d="M 27.2 23 C 26.2 28, 26.2 33.8, 27.4 39.5"
              stroke="#FFFFFF"
              strokeOpacity="0.82"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            <path
              d="M 36.8 23.5 C 37.8 28.5, 37.7 34, 36.5 39.5"
              stroke="#8B5CF6"
              strokeOpacity="0.65"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Futuristic Cockpit Porthole with Lilac Rim */}
        <circle
          cx="32"
          cy="28"
          r={isTiny ? 4.2 : 4.6}
          fill={monochrome ? '#FFFFFF' : `url(#mrmDeep-${uid})`}
          fillOpacity={monochrome ? 0.25 : 1}
          stroke={monochrome ? monoColor : '#A380FE'}
          strokeWidth={isTiny ? 1.2 : 1.3}
        />
        <circle
          cx="32"
          cy="28"
          r={isTiny ? 2.4 : 2.7}
          fill={monochrome ? monoColor : `url(#mrmWindow-${uid})`}
        />

        {/* Center Spine Stabilizer */}
        <path
          d="M 32 35.5 L 30.5 44.5 L 33.5 44.5 Z"
          fill={monochrome ? monoColor : `url(#mrmLilacAccent-${uid})`}
          fillOpacity={monochrome ? 0.75 : 0.92}
        />
      </g>
    </svg>
  );
};
