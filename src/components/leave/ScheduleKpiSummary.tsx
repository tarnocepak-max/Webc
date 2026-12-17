import React, { useMemo } from 'react';
import { CalendarOff, Clock, ShieldCheck, Users } from 'lucide-react';
import type { LeaveRosterResponse, StaffLeaveRequest } from '../../types/staffLeave';
import { formatIndonesianDateShort } from '../../utils/staffLeaveHelpers';

interface ScheduleKpiSummaryProps {
  todayDate: string;
  todayRoster: LeaveRosterResponse | null;
  todayRosterLoading: boolean;
  requests: StaffLeaveRequest[];
  isSuperAdmin: boolean;
  isLeader: boolean;
  isDispatch: boolean;
  onOpenApprovalsTab?: () => void;
}

export const ScheduleKpiSummary: React.FC<ScheduleKpiSummaryProps> = ({
  todayDate,
  todayRoster,
  todayRosterLoading,
  requests,
  isSuperAdmin,
  isLeader,
  isDispatch,
  onOpenApprovalsTab
}) => {
  const kpi = useMemo(() => {
    const rows = todayRoster?.staffRows || [];
    const totalStaff = rows.length;
    const todayIndex = todayRoster?.dates.findIndex(d => d.dateStr === todayDate) ?? -1;

    let activeToday = 0;
    let offToday = 0;
    let offCountOnly = 0;
    let leaveCountOnly = 0;

    if (todayIndex >= 0) {
      for (const row of rows) {
        const cell = row.cells[todayIndex];
        if (!cell || cell.code === 'WORK') {
          activeToday += 1;
        } else {
          offToday += 1;
          if (cell.code === 'OFF') offCountOnly += 1;
          else leaveCountOnly += 1;
        }
      }
    } else if (todayRoster?.dailySummary) {
      const ds = todayRoster.dailySummary.find(d => d.date === todayDate);
      if (ds) {
        activeToday = ds.activeCount;
        offToday = ds.offCount;
        offCountOnly = ds.offCount;
      } else {
        activeToday = totalStaff;
      }
    }

    const pendingRequestsCount = (requests || []).filter(r => r.status === 'PENDING').length;
    const coveragePct = totalStaff > 0 ? Math.round((activeToday / totalStaff) * 100) : null;
    const minActive = todayRoster?.minActiveStaff ?? 1;
    const isBelowMin = totalStaff > 0 && activeToday < minActive;

    const myTodayCell = rows[0]?.cells?.[todayIndex];

    return {
      totalStaff,
      activeToday,
      offToday,
      offCountOnly,
      leaveCountOnly,
      pendingRequestsCount,
      coveragePct,
      minActive,
      isBelowMin,
      myTodayStatus: myTodayCell ? (myTodayCell.code === 'WORK' ? 'BERTUGAS' : myTodayCell.code) : null,
      myTodayIsDraft: Boolean(myTodayCell && myTodayCell.code === 'OFF' && myTodayCell.isPublished === false)
    };
  }, [todayRoster, todayDate, requests]);

  // Dispatch only views their own personal schedule metrics (never team/subordinate KPIs)
  if (isDispatch && !isSuperAdmin && !isLeader) {
    return (
      <section aria-label="Ringkasan Jadwal Pribadi" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 shadow-sm">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-[#DAB9FF]/80">
            Status Jadwal Anda ({formatIndonesianDateShort(todayDate)})
          </div>
          {todayRosterLoading && !todayRoster ? (
            <div className="h-7 w-28 mt-1.5 rounded-lg bg-slate-200/70 dark:bg-white/10 animate-pulse" />
          ) : (
            <div className="mt-1 flex items-center gap-2">
              <span className="text-lg font-extrabold text-slate-900 dark:text-white">
                {kpi.myTodayStatus || '-'}
              </span>
              {kpi.myTodayIsDraft && (
                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  (Draf Siklus)
                </span>
              )}
            </div>
          )}
        </div>
        <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 shadow-sm">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-[#DAB9FF]/80">
            Pengajuan Pribadi Menunggu
          </div>
          <div className="mt-1 text-lg font-extrabold tabular-nums text-[#7135B5] dark:text-[#DAB9FF]">
            {kpi.pendingRequestsCount} pengajuan
          </div>
        </div>
      </section>
    );
  }

  if (!isSuperAdmin && !isLeader) {
    return null;
  }

  const isLoading = todayRosterLoading && !todayRoster;

  return (
    <section aria-label="Ringkasan KPI Jadwal" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {/* 1. Staf Aktif */}
      <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 shadow-[0_6px_18px_-10px_rgba(22,13,41,0.3)] flex flex-col justify-between gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-[#DAB9FF]/85">
            Staf Aktif
          </span>
          <Users className="w-4 h-4 text-[#7135B5] dark:text-[#A380FE] shrink-0" />
        </div>
        {isLoading ? (
          <div className="h-7 w-24 rounded-lg bg-slate-200/70 dark:bg-white/10 animate-pulse" />
        ) : (
          <div>
            <div className="text-xl sm:text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {kpi.activeToday}
              <span className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-[#DAB9FF]/75 ml-1">
                /{kpi.totalStaff}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums">
              Hari ini · {formatIndonesianDateShort(todayDate)}
            </div>
          </div>
        )}
      </div>

      {/* 2. Staf Libur Hari Ini */}
      <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 shadow-[0_6px_18px_-10px_rgba(22,13,41,0.3)] flex flex-col justify-between gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-[#DAB9FF]/85">
            Staf Libur Hari Ini
          </span>
          <CalendarOff className="w-4 h-4 text-[#7135B5] dark:text-[#A380FE] shrink-0" />
        </div>
        {isLoading ? (
          <div className="h-7 w-24 rounded-lg bg-slate-200/70 dark:bg-white/10 animate-pulse" />
        ) : (
          <div>
            <div className="text-xl sm:text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {kpi.offToday}
              <span className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-[#DAB9FF]/75 ml-1">
                /{kpi.totalStaff}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums">
              {kpi.offCountOnly} OFF · {kpi.leaveCountOnly} Cuti/Izin/Sakit
            </div>
          </div>
        )}
      </div>

      {/* 3. Pengajuan Menunggu */}
      <button
        type="button"
        onClick={onOpenApprovalsTab}
        className="text-left rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 hover:border-[#7135B5] dark:hover:border-[#A380FE]/60 p-4 shadow-[0_6px_18px_-10px_rgba(22,13,41,0.3)] flex flex-col justify-between gap-2 transition-colors cursor-pointer"
      >
        <div className="flex items-center justify-between gap-2 w-full">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-[#DAB9FF]/85">
            Pengajuan Menunggu
          </span>
          <Clock className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
        </div>
        <div>
          <div
            className={`text-xl sm:text-2xl font-extrabold tabular-nums ${
              kpi.pendingRequestsCount > 0
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {kpi.pendingRequestsCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8] mt-0.5">
            {kpi.pendingRequestsCount > 0 ? 'Ketuk untuk memproses antrean' : 'Semua pengajuan selesai'}
          </div>
        </div>
      </button>

      {/* 4. Coverage Operasional */}
      <div
        className={`rounded-2xl border p-4 shadow-[0_6px_18px_-10px_rgba(22,13,41,0.3)] flex flex-col justify-between gap-2 ${
          kpi.isBelowMin
            ? 'bg-rose-50/95 dark:bg-[#93000A]/25 border-[#BA1A1A]/40'
            : 'bg-white/95 dark:bg-[#1E1238]/92 border-[var(--theme-border)] dark:border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-[#DAB9FF]/85">
            Coverage Operasional
          </span>
          <ShieldCheck
            className={`w-4 h-4 shrink-0 ${
              kpi.isBelowMin
                ? 'text-[#BA1A1A] dark:text-rose-300'
                : 'text-emerald-600 dark:text-emerald-300'
            }`}
          />
        </div>
        {isLoading ? (
          <div className="h-7 w-24 rounded-lg bg-slate-200/70 dark:bg-white/10 animate-pulse" />
        ) : (
          <div>
            <div
              className={`text-xl sm:text-2xl font-extrabold tabular-nums ${
                kpi.isBelowMin
                  ? 'text-[#BA1A1A] dark:text-rose-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {kpi.coveragePct !== null ? `${kpi.coveragePct}%` : '-'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums">
              {kpi.totalStaff > 0
                ? `${kpi.activeToday}/${kpi.totalStaff} aktif · Min aturan ${kpi.minActive}`
                : 'Belum ada staf pada cakupan'}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
