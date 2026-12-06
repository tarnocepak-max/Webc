import React from 'react';
import { MoraRocketMark } from './branding/MoraRocketMark';

export type MoraJawsLogoVariant = 'full' | 'symbol' | 'monochrome';
export type MoraJawsLogoTheme = 'auto' | 'light' | 'dark';
export type MoraJawsLogoTone = 'default' | 'light' | 'dark';

export interface MoraJawsLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;
  variant?: MoraJawsLogoVariant;
  theme?: MoraJawsLogoTheme;
  tone?: MoraJawsLogoTone;
  showText?: boolean;
  showSubtitle?: boolean;
  textSubtitle?: string;
  showPoweredBy?: boolean;
  isRotating?: boolean;
  animated?: boolean;
  withGlow?: boolean;
  layout?: 'horizontal' | 'stacked';
  className?: string;
}

const SIZE_MAP: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', number> = {
  xs: 22,
  sm: 30,
  md: 42,
  lg: 56,
  xl: 72
};

export const MoraJawsLogo: React.FC<MoraJawsLogoProps> = ({
  size = 'md',
  variant,
  theme = 'auto',
  tone = 'default',
  showText = false,
  showSubtitle = false,
  textSubtitle,
  showPoweredBy = false,
  isRotating = false,
  animated = false,
  withGlow = true,
  layout = 'horizontal',
  className = ''
}) => {
  const uid = React.useId().replace(/:/g, '');
  const resolvedVariant: MoraJawsLogoVariant = variant ?? (showText ? 'full' : 'symbol');
  const symbolSize = typeof size === 'number' ? size : SIZE_MAP[size] ?? 42;
  const shouldShowWordmark = resolvedVariant === 'full' || (resolvedVariant === 'monochrome' && showText);
  const isMono = resolvedVariant === 'monochrome';

  const monoColor =
    tone === 'light'
      ? '#FFFFFF'
      : tone === 'dark'
      ? '#261442'
      : theme === 'dark'
      ? '#FFFFFF'
      : theme === 'light'
      ? '#261442'
      : 'currentColor';

  const moraTextColorClass = isMono
    ? ''
    : theme === 'dark'
    ? 'text-white'
    : theme === 'light'
    ? 'text-[#261442]'
    : 'text-[#261442] dark:text-white';

  const subtitleTextColorClass = isMono
    ? 'opacity-80'
    : theme === 'dark'
    ? 'text-[#DAB9FF]'
    : theme === 'light'
    ? 'text-[#6B5B84]'
    : 'text-[#6B5B84] dark:text-[#DAB9FF]';

  const jawsGradientStyle: React.CSSProperties = isMono
    ? {}
    : theme === 'dark'
    ? {
        backgroundImage: 'linear-gradient(135deg, #C084FC 0%, #A380FE 52%, #E9D5FF 100%)'
      }
    : {
        backgroundImage: 'linear-gradient(135deg, #7135B5 0%, #8B5CF6 55%, #C084FC 100%)'
      };

  const wordmarkSizeClass =
    symbolSize >= 70
      ? 'text-3xl sm:text-[34px]'
      : symbolSize >= 52
      ? 'text-2xl sm:text-[28px]'
      : symbolSize >= 38
      ? 'text-lg sm:text-xl'
      : 'text-sm sm:text-base';

  const subtitleSizeClass =
    symbolSize >= 52 ? 'text-[10.5px] sm:text-[11px] tracking-[0.14em]' : 'text-[9.5px] tracking-[0.12em]';

  const renderSymbolMark = () => (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{
        width: symbolSize,
        height: symbolSize
      }}
    >
      {withGlow && !isMono && (
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full blur-lg opacity-75 pointer-events-none transition-opacity duration-300"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(139, 92, 246, 0.42) 0%, rgba(218, 185, 255, 0.28) 52%, transparent 78%)',
            transform: 'scale(1.24)'
          }}
        />
      )}

      {/* Subtle Orbital Fiber Optic Ring behind Rocket for Full/Animated Logos */}
      {!isMono && symbolSize >= 38 && (
        <svg
          aria-hidden="true"
          viewBox="0 0 64 64"
          className={`absolute inset-0 w-full h-full pointer-events-none overflow-visible ${
            isRotating ? 'mj-fiber-orbit-spin' : ''
          }`}
        >
          <defs>
            <linearGradient id={`mjLogoFiberArc-${uid}`} x1="6" y1="54" x2="58" y2="10" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#7135B5" stopOpacity="0.18" />
              <stop offset="50%" stopColor="#A380FE" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#E9D5FF" stopOpacity="0.95" />
            </linearGradient>
          </defs>
          <ellipse
            cx="32"
            cy="34"
            rx="27"
            ry="13"
            transform="rotate(-24 32 34)"
            fill="none"
            stroke={`url(#mjLogoFiberArc-${uid})`}
            strokeWidth="1.25"
            strokeDasharray="32 14"
            className={animated ? 'mj-fiber-pulse' : undefined}
          />
          <circle cx="9" cy="43" r="1.5" fill="#DAB9FF" />
          <circle cx="55" cy="24" r="1.4" fill="#A380FE" />
        </svg>
      )}

      <div className={animated ? 'mj-rocket-landed-idle relative z-10' : 'relative z-10'}>
        <MoraRocketMark
          size={symbolSize}
          orientation={layout === 'stacked' ? 'upright' : 'angled'}
          withTrail={true}
          showEngineFlame={!isMono}
          engineState={animated ? 'idle' : 'idle'}
          monochrome={isMono}
          monoColor={monoColor}
          ariaLabel="MoraJaws Rocket Logo"
        />
      </div>
    </div>
  );

  const resolvedSubtitle = textSubtitle || (showSubtitle ? 'Fiber Operations Platform' : '');

  return (
    <div
      className={`inline-flex ${
        layout === 'stacked' ? 'flex-col text-center' : 'flex-row items-center text-left'
      } items-center justify-center select-none ${
        layout === 'stacked' ? 'gap-1.5' : 'gap-2.5 sm:gap-3'
      } ${className}`}
    >
      {renderSymbolMark()}

      {shouldShowWordmark && (
        <div
          className={`flex flex-col ${
            layout === 'stacked' ? 'items-center' : 'items-start'
          } leading-none`}
        >
          <div className={`font-display font-extrabold tracking-tight flex items-baseline ${wordmarkSizeClass}`}>
            <span
              className={moraTextColorClass}
              style={isMono ? { color: monoColor } : undefined}
            >
              Mora
            </span>
            <span
              className={isMono ? '' : 'bg-clip-text text-transparent'}
              style={isMono ? { color: monoColor, opacity: 0.92 } : jawsGradientStyle}
            >
              Jaws
            </span>
          </div>

          {/* Fiber Optic Accent Trail Under Wordmark */}
          {!isMono && (
            <svg
              aria-hidden="true"
              viewBox="0 0 120 6"
              className={`h-1.5 mt-1 overflow-visible ${layout === 'stacked' ? 'w-28' : 'w-20'}`}
            >
              <defs>
                <linearGradient id={`mjWordmarkFiber-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#7135B5" stopOpacity="0.2" />
                  <stop offset="50%" stopColor="#A380FE" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#E9D5FF" stopOpacity="0.2" />
                </linearGradient>
              </defs>
              <path
                d="M 4 3 C 34 3, 52 1.6, 82 3 C 98 4, 108 3, 116 2.8"
                stroke={`url(#mjWordmarkFiber-${uid})`}
                strokeWidth="1.6"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="60" cy="2.6" r="1.4" fill="#DAB9FF" />
            </svg>
          )}

          {resolvedSubtitle && (
            <div
              className={`mt-1.5 flex items-center gap-2 font-semibold ${subtitleSizeClass} ${subtitleTextColorClass}`}
              style={isMono ? { color: monoColor } : undefined}
            >
              <span aria-hidden="true" className="w-3 sm:w-4 h-px bg-current opacity-35" />
              <span className="whitespace-nowrap">{resolvedSubtitle}</span>
              <span aria-hidden="true" className="w-3 sm:w-4 h-px bg-current opacity-35" />
            </div>
          )}

          {showPoweredBy && (
            <span
              className={`mt-1 text-[9.5px] font-semibold tracking-wider uppercase opacity-75 ${subtitleTextColorClass}`}
              style={isMono ? { color: monoColor } : undefined}
            >
              MoraJaws Unified Fiber Optic Identity
            </span>
          )}
        </div>
      )}
    </div>
  );
};
