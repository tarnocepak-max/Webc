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
      <div className="relative w-10 h-10 rounded-[14px] bg-gradient-to-br from-[#230E3D] via-[#4C1D95] to-[#7135B5] dark:from-[#160D29] dark:via-[#35105E] dark:to-[#7135B5] border border-[#A380FE]/50 dark:border-[#A380FE]/45 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_6px_16px_-4px_rgba(88,20,156,0.45),0_2px_8px_-2px_rgba(163,128,254,0.24)] dark:shadow-[0_6px_16px_rgba(10,4,24,0.68),0_0_14px_-4px_rgba(163,128,254,0.34),inset_0_1px_0_rgba(233,213,255,0.24)] shrink-0 overflow-hidden">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1 top-[1.5px] h-[1.5px] rounded-full bg-gradient-to-r from-[#DAB9FF]/75 via-white/75 to-[#A380FE]/70"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-2 -right-2 w-6 h-6 rounded-full bg-[#A380FE]/28 blur-[6px]"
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
              <span className="bg-gradient-to-r from-[#7135B5] via-[#8B5CF6] to-[#A380FE] dark:from-[#E9D5FF] dark:via-[#C084FC] dark:to-[#A380FE] bg-clip-text text-transparent">
                ra
              </span>
            </>
          ) : (
            brandLabel
          )}
        </span>

        {/* Minimalist purple, lavender & cyan/teal fiber optic accent underline */}
        <svg
          aria-hidden="true"
          viewBox="0 0 64 6"
          className="w-12 h-1.5 mt-1 overflow-visible"
        >
          <defs>
            <linearGradient id="mjSidebarFiberGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#7135B5" />
              <stop offset="52%" stopColor="#A380FE" />
              <stop offset="85%" stopColor="#22D3EE" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#14B8A6" stopOpacity="0.3" />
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
          <circle cx="32" cy="2.2" r="1.1" fill="#DAB9FF" />
          <circle cx="52" cy="3.3" r="1.2" fill="#22D3EE" />
        </svg>
      </div>
    </div>
  );
};
