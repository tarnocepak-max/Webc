import React from 'react';
import { Clock } from 'lucide-react';
import { formatInstallerSlotTimeBadge } from '../../utils/installerTicketCardHelpers';

export interface InstallerSlotTimeBadgeProps {
  slotTime?: string | null;
  className?: string;
}

export const InstallerSlotTimeBadge: React.FC<InstallerSlotTimeBadgeProps> = ({
  slotTime,
  className = ''
}) => {
  const { label, isEmpty } = formatInstallerSlotTimeBadge(slotTime);

  return (
    <span
      data-testid="installer-slot-time-badge"
      title={isEmpty ? 'Slot Time belum tersedia' : `Slot Time: ${label}`}
      className={`inline-flex items-center gap-1.5 max-w-full min-w-0 rounded-full pl-1 pr-2.5 py-[3px] border transition-colors ${
        isEmpty
          ? 'bg-gradient-to-b from-white via-[#F6F8FB] to-[#ECEFF5] text-[#64748B] border-[#D6E0EC] shadow-[inset_0_1px_0_rgba(255,255,255,0.96),0_2px_0_#D5DFE9,0_4px_10px_-3px_rgba(var(--theme-text-rgb),0.10)] dark:bg-gradient-to-b dark:from-[#261645] dark:to-[#1B0F33] dark:text-[#A79BC0] dark:border-[#4B386B] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_0_#110624]'
          : 'bg-gradient-to-b from-white via-[#F7F4FF] to-[#EAE4FF] text-[#45389B] border-[#D3C9F7] shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_2.5px_0_#C7BBEF,0_6px_14px_-4px_rgba(var(--theme-primary-deep-rgb),0.24)] dark:bg-gradient-to-b dark:from-[#361B66] dark:via-[#2A1352] dark:to-[#1F0D3E] dark:text-[#F3EBFF] dark:border-[#7B52D1]/75 dark:shadow-[inset_0_1px_0_rgba(232,216,255,0.34),0_2.5px_0_#110524,0_6px_14px_-4px_rgba(163,128,254,0.35)]'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0 ${
          isEmpty
            ? 'bg-[var(--theme-border)] text-[#64748B] dark:bg-[#332059] dark:text-[#A79BC0]'
            : 'bg-gradient-to-br from-[#6D5DD3] to-[#4F40A4] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_1.5px_3px_rgba(79,64,164,0.35)] dark:bg-gradient-to-br dark:from-[#936BFF] dark:to-[#632ED6] dark:text-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.38)]'
        }`}
      >
        <Clock className="w-2.5 h-2.5" strokeWidth={2.5} />
      </span>
      <span
        data-testid="installer-slot-time-text"
        className="font-mono text-[10.5px] sm:text-[11px] font-extrabold tracking-tight leading-tight tabular-nums whitespace-normal break-words min-w-0"
      >
        {label}
      </span>
    </span>
  );
};
