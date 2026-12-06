import React from 'react';
import { ArrowUpDown, Calendar, Search, X } from 'lucide-react';

export type WorkOrderSortBy = 'slot' | 'status' | 'wo';

export interface WorkOrderToolbarProps {
  dateLabel: string;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  sortBy: WorkOrderSortBy;
  onSortChange: (value: WorkOrderSortBy) => void;
  className?: string;
}

export const WorkOrderToolbar: React.FC<WorkOrderToolbarProps> = ({
  dateLabel,
  searchQuery,
  onSearchChange,
  sortBy,
  onSortChange,
  className = ''
}) => {
  return (
    <div
      className={`flex flex-wrap sm:flex-nowrap items-center gap-2 ${className}`.trim()}
    >
      <div className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] px-2.5 min-h-[38px] border border-[var(--theme-border)] dark:border-[#35105E] text-[11px] font-bold shrink-0">
        <Calendar className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
        <span className="text-[var(--theme-primary-deep)] dark:text-[#f5eeff] whitespace-nowrap">
          Hari Ini · {dateLabel}
        </span>
      </div>

      <div className="relative flex-1 min-w-[170px]">
        <Search className="w-3.5 h-3.5 text-[var(--theme-text-muted)] dark:text-[#A79BC0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={e => onSearchChange(e.target.value)}
          placeholder="Cari No. WO, Pelanggan, FAT/ODP, Alamat..."
          className="tactile-debossed-input w-full min-h-[38px] pl-8 pr-8 py-1 bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-xl text-xs text-[var(--theme-text-primary)] dark:text-[#f5eeff] placeholder:text-[var(--theme-text-muted)] dark:placeholder:text-[#A79BC0] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#7135b5]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label="Hapus pencarian"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--theme-text-muted)] dark:text-[#7d7484] hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1 bg-[var(--theme-surface-soft)] dark:bg-[#160D29] px-2.5 min-h-[38px] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] shrink-0">
        <ArrowUpDown className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
        <select
          aria-label="Urutkan Work Order"
          value={sortBy}
          onChange={e => onSortChange(e.target.value as WorkOrderSortBy)}
          className="bg-transparent text-xs font-bold text-[var(--theme-text-primary)] dark:text-[#f5eeff] focus:outline-none cursor-pointer"
        >
          <option value="slot">Slot</option>
          <option value="status">Status</option>
          <option value="wo">No. WO</option>
        </select>
      </div>
    </div>
  );
};
