import React from 'react';
import { Calendar, RefreshCw } from 'lucide-react';

export type WorkspaceTab = 'roster' | 'approvals' | 'calendar' | 'settings';

export interface ScheduleHeaderTabItem {
  id: WorkspaceTab;
  label: string;
  show: boolean;
  badgeCount?: number;
}

interface ScheduleHeaderProps {
  isSuperAdmin: boolean;
  isLeader: boolean;
  isDispatch: boolean;
  leaderContractor?: string | null;
  leaderArea?: string | null;
  filterContractor: string;
  filterArea: string;
  onChangeContractor: (val: string) => void;
  onChangeArea: (val: string) => void;
  contractorsList: string[];
  areasList: string[];
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  tabs: ScheduleHeaderTabItem[];
  loading: boolean;
  onRefresh: () => void;
  onOpenMyProfileLeave?: () => void;
}

export const ScheduleHeader: React.FC<ScheduleHeaderProps> = ({
  isSuperAdmin,
  isLeader,
  isDispatch,
  leaderContractor,
  leaderArea,
  filterContractor,
  filterArea,
  onChangeContractor,
  onChangeArea,
  contractorsList,
  areasList,
  activeTab,
  onChangeTab,
  tabs,
  loading,
  onRefresh,
  onOpenMyProfileLeave
}) => {
  return (
    <section
      aria-label="Header Modul Jadwal"
      className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 shadow-[0_10px_28px_-14px_rgba(22,13,41,0.35)] space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            aria-hidden="true"
            className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#7135B5] to-[#160D29] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(113,53,181,0.35)] border border-[#A380FE]/30"
          >
            <Calendar className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Jadwal
            </h1>
            <p className="text-xs text-slate-600 dark:text-[#DAB9FF]/85 mt-0.5 leading-relaxed">
              Pengelolaan jadwal kerja, cuti, izin, dan ketersediaan staf.
              {isLeader && (
                <span className="ml-1.5 font-semibold text-[#7135B5] dark:text-[#DAB9FF]">
                  · Cakupan: {leaderContractor || '-'}
                  {leaderArea ? ` · ${leaderArea}` : ''}
                </span>
              )}
              {isDispatch && (
                <span className="ml-1.5 font-semibold text-[#7135B5] dark:text-[#DAB9FF]">
                  · Mode Jadwal Pribadi
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <>
              <select
                value={filterContractor}
                onChange={e => onChangeContractor(e.target.value)}
                aria-label="Filter Kontraktor Jadwal"
                className="px-3 py-2 min-h-[40px] rounded-xl text-xs bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF] dark:border-white/15 text-slate-800 dark:text-white font-medium"
              >
                <option value="">Semua Kontraktor</option>
                {contractorsList.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={filterArea}
                onChange={e => onChangeArea(e.target.value)}
                aria-label="Filter Area Jadwal"
                className="px-3 py-2 min-h-[40px] rounded-xl text-xs bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF] dark:border-white/15 text-slate-800 dark:text-white font-medium"
              >
                <option value="">Semua Area</option>
                {areasList.map(a => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </>
          )}

          {onOpenMyProfileLeave && (
            <button
              type="button"
              onClick={onOpenMyProfileLeave}
              className="btn-3d-lilac px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Ajukan Cuti / Izin Saya
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Segarkan data Jadwal"
            className={`btn-3d-primary ${loading ? 'mj-btn-loading' : ''} flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap`}
          >
            <RefreshCw className={`w-3.5 h-3.5 text-white ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      <nav
        aria-label="Navigasi Tab Jadwal"
        className="flex items-center gap-1.5 p-1 rounded-xl bg-[#F5EEFF]/90 dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10 overflow-x-auto"
      >
        {tabs
          .filter(t => t.show)
          .map(t => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer flex items-center gap-2 ${
                  isActive
                    ? 'bg-gradient-to-b from-white to-[#FDF7FF] dark:from-[#7135B5]/45 dark:to-[#2B194D] text-[#7135B5] dark:text-white shadow-[0_2px_8px_rgba(113,53,181,0.18)] border border-[#DAB9FF] dark:border-[#A380FE]/40'
                    : 'text-slate-600 dark:text-[#DAB9FF]/80 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{t.label}</span>
                {typeof t.badgeCount === 'number' && t.badgeCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                      isActive
                        ? 'bg-[#BA1A1A] text-white'
                        : 'bg-[#7135B5] text-white dark:bg-[#A380FE] dark:text-[#160D29]'
                    }`}
                  >
                    {t.badgeCount}
                  </span>
                )}
              </button>
            );
          })}
      </nav>
    </section>
  );
};
