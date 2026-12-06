import React from 'react';
import { MoraRocketMark } from '../branding/MoraRocketMark';

export interface RocketLoadingToastProps {
  /**
   * 'toast' fits the 32x32px NotificationToast icon container.
   * 'pill' fits the 20x20px FloatingLoadingIndicator pill icon container.
   */
  size?: 'toast' | 'pill';
  className?: string;
}

/**
 * Compact Mini Rocket Landing indicator for existing MoraJaws Loading Toasts.
 * - Brief smooth landing on mount (~950ms)
 * - Calm idle glow with subtle purple/lilac fiber optic accent while active
 * - Respects prefers-reduced-motion
 */
export const RocketLoadingToast: React.FC<RocketLoadingToastProps> = ({
  size = 'toast',
  className = ''
}) => {
  const isPill = size === 'pill';
  const rocketSize = isPill ? 16 : 22;

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden select-none pointer-events-none ${
        isPill ? 'w-5 h-5' : 'w-7 h-7'
      } ${className}`}
      aria-hidden="true"
    >
      {/* Tiny Lilac Landing Pad Glow */}
      <span
        className="mj-mini-pad-glow absolute bottom-0.5 left-1/2 -translate-x-1/2 rounded-full pointer-events-none"
        style={{
          width: isPill ? 10 : 14,
          height: isPill ? 2.5 : 3,
          background:
            'radial-gradient(ellipse at center, rgba(218,185,255,0.95) 0%, rgba(139,92,246,0.45) 65%, transparent 100%)'
        }}
      />

      {/* Mini Descending -> Idle Rocket */}
      <div className="mj-mini-rocket-landing flex items-center justify-center">
        <MoraRocketMark
          size={rocketSize}
          orientation="upright"
          withTrail={true}
          showEngineFlame={true}
          engineState="idle"
          ariaLabel="Loading"
        />
      </div>
    </div>
  );
};
