import React, { useState } from 'react';
import { MoraRocketMark } from './branding/MoraRocketMark';

export interface MoraRepublicRocketProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  orientation?: 'diagonal' | 'upright';
  withTrail?: boolean;
  className?: string;
}

const ROCKET_PIXEL_SIZES: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 24,
  sm: 36,
  md: 56,
  lg: 76
};

export const MoraRepublicRocket: React.FC<MoraRepublicRocketProps> = ({
  size = 'md',
  orientation = 'diagonal',
  withTrail = true,
  className = ''
}) => {
  return (
    <MoraRocketMark
      size={ROCKET_PIXEL_SIZES[size]}
      orientation={orientation === 'upright' ? 'upright' : 'angled'}
      withTrail={withTrail}
      showEngineFlame={true}
      engineState="idle"
      className={className}
      ariaLabel="MoraJaws Rocket Emblem"
    />
  );
};

export interface NeonFiberOpticTrailsProps {
  variant?: 'subtle' | 'hero';
  className?: string;
}

export const NeonFiberOpticTrails: React.FC<NeonFiberOpticTrailsProps> = ({
  variant = 'subtle',
  className = ''
}) => {
  const uid = React.useId().replace(/:/g, '');
  const opacityClass = variant === 'hero' ? 'opacity-80 dark:opacity-90' : 'opacity-35 dark:opacity-55';

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 320"
      preserveAspectRatio="none"
      className={`pointer-events-none select-none ${opacityClass} ${className}`}
    >
      <defs>
        <linearGradient id={`fiberCyan-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#7135B5" stopOpacity="0.12" />
          <stop offset="40%" stopColor="#A380FE" stopOpacity="0.88" />
          <stop offset="75%" stopColor="#DAB9FF" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={`fiberPurple-${uid}`} x1="0%" y1="80%" x2="100%" y2="10%">
          <stop offset="0%" stopColor="#58149C" stopOpacity="0.08" />
          <stop offset="45%" stopColor="#8B5CF6" stopOpacity="0.76" />
          <stop offset="85%" stopColor="#E9D5FF" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.14" />
        </linearGradient>
      </defs>

      {/* Primary Optical Fiber Stream */}
      <path
        d="M -40 295 C 210 285, 360 190, 590 195 C 805 200, 960 120, 1220 35"
        fill="none"
        stroke={`url(#fiberCyan-${uid})`}
        strokeWidth="2.4"
        className="mj-fiber-stream"
      />
      {/* Secondary Violet-Lilac Optical Strand */}
      <path
        d="M -30 312 C 240 260, 410 220, 640 205 C 860 190, 995 138, 1230 58"
        fill="none"
        stroke={`url(#fiberPurple-${uid})`}
        strokeWidth="1.8"
        className="mj-fiber-stream-slow"
      />
      {/* Delicate Upper Signal Arc */}
      <path
        d="M 80 280 C 310 240, 470 165, 710 175 C 905 182, 1040 105, 1220 22"
        fill="none"
        stroke={`url(#fiberCyan-${uid})`}
        strokeWidth="1.15"
        strokeDasharray="8 12"
        className="mj-fiber-flow"
      />

      {/* Luminous Optical Nodes */}
      <circle cx="315" cy="238" r="3" fill="#DAB9FF" className="mj-fiber-node" />
      <circle cx="590" cy="195" r="3.4" fill="#A380FE" className="mj-fiber-node" />
      <circle cx="842" cy="168" r="2.8" fill="#E9D5FF" className="mj-fiber-node" />
      <circle cx="1048" cy="102" r="3.2" fill="#8B5CF6" className="mj-fiber-node" />
    </svg>
  );
};

export interface ThemeBrandBackgroundProps {
  variant?: 'workspace' | 'login' | 'loading';
  className?: string;
}

export const ThemeBrandBackground: React.FC<ThemeBrandBackgroundProps> = ({
  variant = 'workspace',
  className = ''
}) => {
  const [lightImgError, setLightImgError] = useState(false);
  const [darkImgError, setDarkImgError] = useState(false);

  const isLogin = variant === 'login';
  const isLoading = variant === 'loading';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none fixed inset-0 z-0 overflow-hidden ${className}`}
    >
      {/* 1. Always-ready Atmospheric Fallback Gradient (Light + Dark) */}
      <div
        className="absolute inset-0 block dark:hidden"
        style={{
          background:
            'var(--theme-bg-fallback-gradient, radial-gradient(circle at 82% 18%, rgba(163,128,254,0.20) 0%, transparent 46%), radial-gradient(circle at 18% 85%, rgba(113,53,181,0.16) 0%, transparent 50%), linear-gradient(145deg, #FDF7FF 0%, #F3EAFF 52%, #EDE3FE 100%))'
        }}
      />
      <div
        className="absolute inset-0 hidden dark:block"
        style={{
          background:
            'radial-gradient(circle at 82% 20%, rgba(163,128,254,0.28) 0%, transparent 48%), radial-gradient(circle at 16% 88%, rgba(113,53,181,0.24) 0%, transparent 50%), linear-gradient(145deg, #160D29 0%, #261442 52%, #110824 100%)'
        }}
      />

      {/* 2. Light Mode Official Visual Reference Wallpaper (Desktop + Mobile responsive art direction) */}
      {!lightImgError && (
        <picture className="block dark:hidden w-full h-full">
          <source media="(max-width: 767px)" srcSet="/assets/brand/bg-light-mobile.webp" />
          <img
            src="/assets/brand/bg-light-desktop.webp"
            alt=""
            decoding="async"
            loading={isLogin ? 'eager' : 'lazy'}
            onError={() => setLightImgError(true)}
            className={`w-full h-full object-cover object-right-bottom transition-opacity duration-500 ${
              isLogin ? 'opacity-95' : isLoading ? 'opacity-85' : 'opacity-50'
            }`}
          />
        </picture>
      )}

      {/* 3. Dark Mode Official Visual Reference Wallpaper (Desktop + Mobile responsive art direction) */}
      {!darkImgError && (
        <picture className="hidden dark:block w-full h-full">
          <source media="(max-width: 767px)" srcSet="/assets/brand/bg-dark-mobile.webp" />
          <img
            src="/assets/brand/bg-dark-desktop.webp"
            alt=""
            decoding="async"
            loading={isLogin ? 'eager' : 'lazy'}
            onError={() => setDarkImgError(true)}
            className={`w-full h-full object-cover object-right-bottom transition-opacity duration-500 ${
              isLogin ? 'opacity-90' : isLoading ? 'opacity-80' : 'opacity-48'
            }`}
          />
        </picture>
      )}

      {/* 4. Calibrated Contrast-Safe Scrims (Light Mode Theme-Aware | Dark Mode Midnight Space) */}
      {isLogin ? (
        <>
          <div
            className="block dark:hidden absolute inset-0"
            style={{
              background:
                'var(--theme-scrim-login, linear-gradient(135deg, rgba(253,247,255,0.68) 0%, rgba(243,234,255,0.44) 52%, transparent 100%))'
            }}
          />
          <div className="hidden dark:block absolute inset-0 bg-gradient-to-br from-[#160D29]/68 via-[#261442]/48 to-[#110824]/36" />
        </>
      ) : (
        <>
          <div
            className="block dark:hidden absolute inset-0"
            style={{
              background:
                'var(--theme-scrim-app, linear-gradient(135deg, rgba(253,247,255,0.90) 0%, rgba(246,238,255,0.78) 52%, rgba(236,225,254,0.52) 100%))'
            }}
          />
          <div className="hidden dark:block absolute inset-0 bg-gradient-to-br from-[#160D29]/90 via-[#1E1238]/84 to-[#261442]/72" />
        </>
      )}

      {/* 5. Subtle Animated Neon Fiber Optic Vector Accent (Login & Loading only for maximum workspace FPS) */}
      {(isLogin || isLoading) && (
        <NeonFiberOpticTrails
          variant={isLogin ? 'hero' : 'subtle'}
          className="absolute inset-x-0 bottom-0 w-full h-44 sm:h-64"
        />
      )}
    </div>
  );
};
