import React from 'react';
import type { CommandHubGraphicVariant } from '../../config/commandHubTheme';

export interface CommandHubGraphicProps {
  variant: CommandHubGraphicVariant;
}

/**
 * Static, decorative inline SVG line illustration rendered at the top-right
 * corner of the Hero Command Hub card. Masked to fade cleanly away from text.
 */
export const CommandHubGraphic: React.FC<CommandHubGraphicProps> = ({ variant }) => {
  return (
    <svg
      data-testid={`command-hub-graphic-${variant}`}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 200 140"
      fill="none"
      className="mj-hero-graphic"
    >
      {variant === 'network' && (
        <>
          <path
            d="M20 110 70 70 120 90 170 40M70 70 90 25 120 90M120 90 150 125"
            strokeWidth={1.2}
            opacity={0.5}
          />
          <circle cx={20} cy={110} r={3} fill="currentColor" stroke="none" opacity={0.55} />
          <circle cx={70} cy={70} r={4.5} fill="var(--mj-brand-accent)" stroke="none" opacity={0.85} />
          <circle cx={120} cy={90} r={3.5} fill="currentColor" stroke="none" opacity={0.65} />
          <circle cx={170} cy={40} r={5} fill="var(--mj-brand-primary)" stroke="none" opacity={0.9} />
          <circle cx={90} cy={25} r={3} fill="currentColor" stroke="none" opacity={0.55} />
          <circle cx={150} cy={125} r={3} fill="currentColor" stroke="none" opacity={0.55} />
          <circle cx={170} cy={40} r={13} strokeWidth={1} opacity={0.4} />
        </>
      )}

      {variant === 'route' && (
        <>
          <path
            d="M10 120C50 120 60 60 100 70S150 30 195 20"
            strokeDasharray="3 5"
            strokeWidth={1.6}
            opacity={0.6}
          />
          <circle cx={10} cy={120} r={3} fill="currentColor" stroke="none" opacity={0.55} />
          <circle cx={100} cy={70} r={4.5} fill="var(--mj-brand-accent)" stroke="none" opacity={0.85} />
          <circle cx={195} cy={20} r={5} fill="var(--mj-brand-primary)" stroke="none" opacity={0.9} />
          <circle cx={100} cy={70} r={11} strokeWidth={1} opacity={0.4} />
        </>
      )}

      {variant === 'radar' && (
        <>
          <circle cx={170} cy={50} r={22} strokeWidth={1} opacity={0.4} />
          <circle cx={170} cy={50} r={44} strokeWidth={1} opacity={0.3} />
          <circle cx={170} cy={50} r={66} strokeWidth={1} opacity={0.2} />
          <circle cx={170} cy={50} r={88} strokeWidth={1} opacity={0.13} />
          <path
            d="M170 50V-16A66 66 0 0 1 227 17Z"
            fill="currentColor"
            stroke="none"
            opacity={0.14}
          />
          <circle cx={170} cy={50} r={4} fill="var(--mj-brand-primary)" stroke="none" opacity={0.9} />
          <circle cx={140} cy={90} r={3} fill="currentColor" stroke="none" opacity={0.6} />
          <circle cx={190} cy={28} r={3} fill="var(--mj-brand-accent)" stroke="none" opacity={0.85} />
        </>
      )}

      {variant === 'signal' && (
        <>
          <path
            d="M0 122C60 122 90 100 130 72S170 44 200 48"
            strokeWidth={2}
            opacity={0.45}
          />
          <path
            d="M148 50a16 16 0 0 1 24 0M141 42a26 26 0 0 1 38 0M134 34a36 36 0 0 1 52 0"
            stroke="var(--mj-brand-accent)"
            strokeWidth={1.6}
            strokeLinecap="round"
            opacity={0.8}
          />
          <circle cx={160} cy={60} r={4.5} fill="var(--mj-brand-primary)" stroke="none" opacity={0.9} />
        </>
      )}
    </svg>
  );
};
