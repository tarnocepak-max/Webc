import React, { useEffect, useState } from 'react';
import { MoraRocketMark } from '../branding/MoraRocketMark';

export type RocketLandingStage = 'descending' | 'landing' | 'idle';

export interface RocketLandingAnimationProps {
  isActive?: boolean;
  size?: 'sm' | 'md' | 'lg';
  onStageChange?: (stage: RocketLandingStage) => void;
  className?: string;
}

const STAGE_SIZE_MAP: Record<'sm' | 'md' | 'lg', { box: string; rocket: number }> = {
  sm: { box: 'w-20 h-20', rocket: 42 },
  md: { box: 'w-28 h-28', rocket: 56 },
  lg: { box: 'w-32 h-32', rocket: 66 }
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    setReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);

  return reduced;
}

/**
 * Reusable 3-Stage Rocket Landing Animation:
 * 1. Descending (~0–650ms): Rocket glides downward with orange + warm yellow + violet thruster light & flowing fiber optics.
 * 2. Landing (~650–1250ms): Smooth deceleration onto landing pad, pad light illuminates, gentle soft smoke/mist puffs.
 * 3. Idle (~1250ms+): Upright stationary rest with gentle breathing pad pulse & soft fiber optic shimmer until process ends.
 */
export const RocketLandingAnimation: React.FC<RocketLandingAnimationProps> = ({
  isActive = true,
  size = 'md',
  onStageChange,
  className = ''
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [stage, setStage] = useState<RocketLandingStage>(prefersReducedMotion ? 'idle' : 'descending');
  const dims = STAGE_SIZE_MAP[size];

  useEffect(() => {
    if (!isActive) {
      return;
    }

    if (prefersReducedMotion) {
      setStage('idle');
      onStageChange?.('idle');
      return;
    }

    setStage('descending');
    onStageChange?.('descending');

    const landingTimer = window.setTimeout(() => {
      setStage('landing');
      onStageChange?.('landing');
    }, 650);

    const idleTimer = window.setTimeout(() => {
      setStage('idle');
      onStageChange?.('idle');
    }, 1250);

    return () => {
      window.clearTimeout(landingTimer);
      window.clearTimeout(idleTimer);
    };
  }, [isActive, prefersReducedMotion, onStageChange]);

  const rocketWrapperClass = prefersReducedMotion
    ? ''
    : stage === 'idle'
    ? 'mj-rocket-landed-idle'
    : 'mj-rocket-landing-descent';

  return (
    <div
      className={`relative flex items-center justify-center select-none pointer-events-none ${dims.box} ${className}`}
      data-rocket-stage={stage}
      aria-hidden="true"
    >
      {/* Ambient Dark Purple / Violet / Lilac Aura */}
      <div
        className="absolute inset-2 rounded-full blur-xl opacity-75 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle, rgba(139, 92, 246, 0.38) 0%, rgba(218, 185, 255, 0.22) 55%, transparent 78%)'
        }}
      />

      {/* Orbital Fiber Optic Guide Arcs */}
      <svg
        viewBox="0 0 112 112"
        className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
      >
        <defs>
          <linearGradient id="mjLandingOrbitGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7135B5" stopOpacity="0.35" />
            <stop offset="50%" stopColor="#A380FE" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#E9D5FF" stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Subtle Static Guide Circle */}
        <circle
          cx="56"
          cy="56"
          r="48"
          fill="none"
          stroke="rgba(163, 128, 254, 0.22)"
          strokeWidth="1.5"
          strokeDasharray="4 6"
        />

        {/* Animated Fiber Optic Signal Ring */}
        <circle
          cx="56"
          cy="56"
          r="48"
          fill="none"
          stroke="url(#mjLandingOrbitGrad)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray="58 244"
          className={prefersReducedMotion ? undefined : 'mj-fiber-orbit-spin'}
        />

        {/* Left & Right Vertical Fiber Optic Signal Strands */}
        <path
          d="M 24 20 C 16 40, 16 68, 30 88"
          fill="none"
          stroke="url(#mjLandingOrbitGrad)"
          strokeWidth="1.4"
          strokeDasharray="6 8"
          className={prefersReducedMotion ? undefined : 'mj-fiber-flow'}
        />
        <path
          d="M 88 20 C 96 40, 96 68, 82 88"
          fill="none"
          stroke="url(#mjLandingOrbitGrad)"
          strokeWidth="1.4"
          strokeDasharray="6 8"
          className={prefersReducedMotion ? undefined : 'mj-fiber-flow'}
        />
      </svg>

      {/* Landing Pad Base Light (Illuminates & Pulses Gently on Touchdown/Idle) */}
      <div
        className={`absolute bottom-3 left-1/2 -translate-x-1/2 w-14 h-3 rounded-full pointer-events-none transition-opacity duration-300 ${
          stage === 'descending' ? 'opacity-35' : 'opacity-100'
        } ${!prefersReducedMotion && stage === 'idle' ? 'mj-rocket-pad-pulse' : ''}`}
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(233, 213, 255, 0.92) 0%, rgba(163, 128, 254, 0.65) 45%, rgba(113, 53, 181, 0.15) 75%, transparent 100%)',
          boxShadow: '0 0 14px rgba(163, 128, 254, 0.55)'
        }}
      />

      {/* Soft Touchdown Mist / Smoke Puffs (Stage 2 Landing only, subtle, never explosive) */}
      {!prefersReducedMotion && stage === 'landing' && (
        <>
          <span
            className="mj-rocket-mist-left absolute bottom-3.5 left-1/2 -translate-x-1/2 w-4 h-2.5 rounded-full bg-[#E9D5FF]/70 blur-[2px] pointer-events-none"
          />
          <span
            className="mj-rocket-mist-right absolute bottom-3.5 left-1/2 -translate-x-1/2 w-4 h-2.5 rounded-full bg-[#DAB9FF]/70 blur-[2px] pointer-events-none"
          />
        </>
      )}

      {/* Descending / Landed Rocket */}
      <div className={`relative z-10 flex items-center justify-center ${rocketWrapperClass}`}>
        <MoraRocketMark
          size={dims.rocket}
          orientation="upright"
          withTrail={true}
          showEngineFlame={true}
          engineState={stage}
          ariaLabel="MoraJaws Rocket Landing"
        />
      </div>
    </div>
  );
};
