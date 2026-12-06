import React from 'react';
import { MoraRocketMark } from './MoraRocketMark';

export interface MoraSidebarLogoProps {
  collapsed?: boolean;
  appName?: string;
  className?: string;
}

/**
 * Compact Sidebar brand mark ("Mora" + MoraRocketMark + minimalist fiber optic line).
 * Preserves existing SidebarBrand container geometry across expanded, collapsed, and mobile drawer modes.
 */
export const MoraSidebarLogo: React.FC<MoraSidebarLogoProps> = ({
  collapsed = false,
  appName,
  className = ''
}) => {
  // Compact identity strictly uses "Mora" unless an explicit non-default custom appName is set
  const brandLabel =
    appName && appName.trim() && appName.trim() !== 'MoraJaws' && appName.trim() !== 'MoraJaws 2.0'
      ? appName.trim()
      : 'Mora';

  if (collapsed) {
    return (
      <div className={`relative flex items-center justify-center ${className}`}>
        <MoraRocketMark
          size={24}
          orientation="upright"
          withTrail={true}
          showEngineFlame={true}
          engineState="idle"
          ariaLabel="Mora Sidebar Logo"
        />
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-3 min-w-0 select-none ${className}`}>
      <div className="relative w-10 h-10 rounded-[14px] bg-gradient-to-br from-[var(--theme-sb-bg)] via-[var(--theme-sb-soft)] to-[var(--theme-primary-soft)] dark:bg-none dark:bg-[#281744] border border-[var(--theme-sb-border)] dark:border-[rgba(185,154,255,0.20)] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.98),inset_0_-1px_0_rgba(var(--theme-sb-rgb),0.10),0_6px_16px_-4px_rgba(var(--theme-sb-rgb),0.26),0_2px_6px_-2px_rgba(var(--theme-primary-rgb),0.16)] dark:shadow-[0_4px_14px_rgba(12,6,26,0.48),inset_0_1px_0_rgba(185,154,255,0.08)] shrink-0 overflow-hidden">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1 top-0.5 h-[42%] rounded-t-[10px] bg-gradient-to-b from-white/75 to-transparent dark:from-transparent"
        />
        <MoraRocketMark
          size={26}
          orientation="upright"
          withTrail={true}
          showEngineFlame={true}
          engineState="idle"
          ariaLabel="Mora Rocket Emblem"
        />
      </div>

      <div className="flex flex-col min-w-0 justify-center">
        <span className="font-display font-extrabold text-[18px] leading-none tracking-tight text-[var(--theme-sb-text-primary)] dark:text-white truncate">
          {brandLabel === 'Mora' ? (
            <>
              <span>Mo</span>
              <span className="bg-gradient-to-r from-[#7135B5] via-[#8B5CF6] to-[#C084FC] dark:from-[#C084FC] dark:to-[#E9D5FF] bg-clip-text text-transparent">
                ra
              </span>
            </>
          ) : (
            brandLabel
          )}
        </span>

        {/* Minimalist purple & lilac fiber optic accent underline */}
        <svg
          aria-hidden="true"
          viewBox="0 0 64 6"
          className="w-12 h-1.5 mt-1 overflow-visible"
        >
          <defs>
            <linearGradient id="mjSidebarFiberGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#7135B5" />
              <stop offset="55%" stopColor="#A380FE" />
              <stop offset="100%" stopColor="#E9D5FF" stopOpacity="0.25" />
            </linearGradient>
          </defs>
          <path
            d="M 1 3 C 16 3, 28 1.5, 42 3 C 50 4, 57 3, 63 2.5"
            stroke="url(#mjSidebarFiberGrad)"
            strokeWidth="1.6"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="2" cy="3" r="1.4" fill="#8B5CF6" />
          <circle cx="42" cy="3" r="1.2" fill="#DAB9FF" />
        </svg>
      </div>
    </div>
  );
};
