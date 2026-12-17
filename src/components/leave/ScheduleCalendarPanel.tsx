import React from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import type {
  CalendarGridCell,
  CoverageAlertItem,
  LeaveType,
  StaffNationalHoliday,
  StaffWorkSchedule
} from '../../types/staffLeave';
import { formatIndonesianDateShort } from '../../utils/staffLeaveHelpers';

const LEAVE_COLORS: Record<LeaveType, string> = {
  LIBUR: 'bg-[#F5EEFF] text-[#7135B5] border-[#DAB9FF] dark:bg-[#7135B5]/25 dark:text-[#DAB9FF] dark:border-[#A380FE]/40',
  IZIN: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
  CUTI: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
  SAKIT: 'bg-rose-500/15 text-[#93000A] dark:text-rose-300 border-rose-500/25'
};

interface ScheduleCalendarPanelProps {
  yearMonth: string;
  todayDate: string;
  selectedCalendarDate: string;
  onSelectDate: (date: string) => void;
  onShiftMonth: (delta: number) => void;
  calendarCells: CalendarGridCell[];
  schedulesByDate: Map<string, StaffWorkSchedule[]>;
  holidaysByDate: Map<string, StaffNationalHoliday>;
  coverageWarningsByDate: Map<string, boolean>;
  userNameMap: Map<string, { name: string; role: string }>;
  selectedDaySchedules: StaffWorkSchedule[];
  selectedDayHoliday?: StaffNationalHoliday;
  selectedDayAlerts: CoverageAlertItem[];
  isDispatch: boolean;
}

export const ScheduleCalendarPanel: React.FC<ScheduleCalendarPanelProps> = ({
  yearMonth,
  todayDate,
  selectedCalendarDate,
  onSelectDate,
  onShiftMonth,
  calendarCells,
  schedulesByDate,
  holidaysByDate,
  coverageWarningsByDate,
  userNameMap,
  selectedDaySchedules,
  selectedDayHoliday,
  selectedDayAlerts,
  isDispatch
}) => {
  return (
    <section
      aria-label="Kalender & Coverage Staf"
      className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
    >
      <div className="lg:col-span-8 rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF]" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
              Kalender Bulan {yearMonth}
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onShiftMonth(-1)}
              className="btn-3d-icon p-2 min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center"
              aria-label="Bulan sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onShiftMonth(1)}
              className="btn-3d-icon p-2 min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center"
              aria-label="Bulan berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500 dark:text-[#A380FE]">
          {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(day => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {calendarCells.map(cell => {
            const dayScheds = schedulesByDate.get(cell.dateStr) || [];
            const dayHol = holidaysByDate.get(cell.dateStr);
            const hasCovWarn = coverageWarningsByDate.get(cell.dateStr);
            const isSelected = selectedCalendarDate === cell.dateStr;
            const isToday = cell.dateStr === todayDate;
            return (
              <button
                key={cell.dateStr}
                type="button"
                onClick={() => onSelectDate(cell.dateStr)}
                className={`min-h-[68px] p-1.5 rounded-xl border text-left transition-colors flex flex-col justify-between cursor-pointer ${
                  !cell.inCurrentMonth
                    ? 'opacity-40 bg-slate-50/50 dark:bg-white/[0.02] border-transparent'
                    : isSelected
                    ? 'bg-[#7135B5]/15 dark:bg-[#7135B5]/30 border-[#7135B5] dark:border-[#A380FE]'
                    : 'bg-[#FDF7FF]/70 dark:bg-[#160D29] border-slate-200/80 dark:border-white/10 hover:border-[#7135B5]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      isToday ? 'text-[#7135B5] dark:text-[#DAB9FF] underline' : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {cell.dayOfMonth}
                  </span>
                  {hasCovWarn && (
                    <span
                      className="text-[10px] font-bold text-[#BA1A1A] dark:text-rose-300"
                      title="Peringatan Coverage"
                    >
                      !
                    </span>
                  )}
                </div>
                <div className="space-y-0.5 overflow-hidden">
                  {dayHol && (
                    <div className="text-[10px] font-semibold text-[#BA1A1A] dark:text-rose-300 truncate">
                      Libur: {dayHol.name}
                    </div>
                  )}
                  {dayScheds.length > 0 && (
                    <div className="text-[10px] font-semibold text-[#7135B5] dark:text-[#DAB9FF] tabular-nums truncate">
                      {dayScheds.length} staf off
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="lg:col-span-4 rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4 shadow-sm">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
            Detail Tanggal {formatIndonesianDateShort(selectedCalendarDate)}
          </h3>
          {selectedDayHoliday && (
            <div className="mt-2 p-2.5 rounded-xl bg-rose-50 dark:bg-[#93000A]/30 border border-rose-200 dark:border-[#BA1A1A]/40 text-xs text-[#93000A] dark:text-rose-200">
              Hari Libur Nasional: <strong>{selectedDayHoliday.name}</strong>
            </div>
          )}
        </div>

        {!isDispatch && selectedDayAlerts.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-[#DAB9FF]">
              Indikator Coverage Pool
            </div>
            {selectedDayAlerts.map(al => (
              <div
                key={al.poolKey}
                className={`p-2.5 rounded-xl border text-xs ${
                  al.hasWarning
                    ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                <div className="font-semibold">
                  {al.contractor} · {al.area}
                </div>
                <div className="tabular-nums mt-0.5">
                  Aktif: {al.activeCount}/{al.totalStaff} · Libur: {al.offCount} (min aktif {al.minActiveStaff})
                </div>
                {al.warningReasons.length > 0 && (
                  <div className="mt-0.5 font-semibold">{al.warningReasons.join(' · ')}</div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700 dark:text-[#DAB9FF]">
            Daftar Staf Tidak Bertugas ({selectedDaySchedules.length})
          </div>
          {selectedDaySchedules.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-[#A380FE]">
              Tidak ada jadwal libur/cuti pada tanggal ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/10">
              {selectedDaySchedules.map(s => {
                const meta = userNameMap.get(s.userId);
                return (
                  <div key={s.id} className="py-2 text-xs flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {meta?.name || s.userId}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8]">
                        {s.source === 'auto' ? 'Auto-Schedule' : s.notes || s.source}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${LEAVE_COLORS[s.leaveType]}`}
                    >
                      {s.leaveType}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
