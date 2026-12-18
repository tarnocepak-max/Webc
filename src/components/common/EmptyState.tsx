import React from 'react';
import { Inbox } from 'lucide-react';
import { MoraRocketMark } from './branding/MoraRocketMark';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  illustration?: 'inbox' | 'rocket';
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryAction?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  illustration = 'inbox',
  title,
  description,
  actionLabel,
  onAction,
  secondaryAction,
  compact = false,
  className = ''
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center bg-white/88 backdrop-blur-md dark:backdrop-blur-none dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl mj-expand-reveal ${
        compact ? 'px-3 py-4' : 'px-4 py-6'
      } ${className}`}
    >
      {illustration === 'rocket' && !icon ? (
        <div className="mb-2 flex items-center justify-center p-1.5 rounded-xl bg-gradient-to-br from-[#F8F1FF] via-[#F3EAFF] to-[#E8DDFF] dark:from-[#261442] dark:to-[#160D29] border border-[var(--theme-border-strong)] dark:border-[#A380FE]/25 shadow-xs">
          <MoraRocketMark size={28} orientation="angled" withTrail={true} showEngineFlame={true} engineState="idle" />
        </div>
      ) : (
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[var(--theme-secondary-soft)] to-[var(--theme-primary-soft)] dark:from-[#261942] dark:to-[#261942] border border-[var(--theme-border-strong)] dark:border-[#4B386B] text-[var(--theme-primary)] dark:text-[#DAB9FF] flex items-center justify-center mb-2 shadow-xs">
          {icon || <Inbox className="w-4.5 h-4.5" />}
        </div>
      )}
      <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">{title}</h3>
      {description && (
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] max-w-md mt-1 leading-relaxed">
          {description}
        </p>
      )}
      {(actionLabel || secondaryAction) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="btn-3d-primary px-3.5 py-1.5 min-h-[44px] min-w-[44px] md:min-h-[36px] rounded-xl text-xs cursor-pointer"
            >
              {actionLabel}
            </button>
          )}
          {secondaryAction}
        </div>
      )}
    </div>
  );
};
