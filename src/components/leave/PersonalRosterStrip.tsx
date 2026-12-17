import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  RefreshCw
} from 'lucide-react';
import {
  formatIndonesianDateShort,
  formatRosterTeamTitle,
  getLeaveRoster,
  StaffLeaveApiError
} from '../../services/staffLeaveClient';
import type { LeaveRosterResponse, RosterCell } from '../../types/staffLeave';

interface PersonalRosterStripProps {
  defaultMonth: string;
  todayDate: string;
}

const CELL_STYLES: Record<RosterCell['code'], string> = {
  OFF: 'bg-[#F5EEFF] text-[#7135B5] dark:bg-[#7135B5]/35 dark:text-[#FDF7FF] font-bold',
  CUTI: 'bg-violet-200/90 text-violet-950 dark:bg-violet-500/45 dark:text-white font-bold',
  IZIN: 'bg-amber-100 text-amber-900 dark:bg-amber-500/35 dark:text-amber-100 font-bold',
  SAKIT: 'bg-rose-100 text-[#93000A] dark:bg-[#93000A]/45 dark:text-rose-100 font-bold',
  WORK: 'bg-white/95 text-slate-400 dark:bg-[#160D29]/85 dark:text-slate-500'
};

export const PersonalRosterStrip: React.FC<PersonalRosterStripProps> = ({
  defaultMonth,
  todayDate
}) => {
  const [month, setMonth] = useState<string>(defaultMonth);
  const [roster, setRoster] = useState<LeaveRosterResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedMobileDate, setSelectedMobileDate] = useState<string>(todayDate);

  const loadPersonalRoster = useCallback(async () => {
    setLoading(true);
    setSchemaMissing(false);
    setErrorMsg(null);
    try {
      const data = await getLeaveRoster({ month, selfOnly: true });
      setRoster(data);
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      setErrorMsg(err?.message || 'Gagal memuat jadwal bulanan pribadi.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void loadPersonalRoster();
  }, [loadPersonalRoster]);

  useEffect(() => {
    if (roster?.dates && roster.dates.length > 0) {
      if (roster.dates.some(d => d.dateStr === todayDate)) {
        setSelectedMobileDate(todayDate);
      } else {
        setSelectedMobileDate(roster.dates[0].dateStr);
      }
    }
  }, [roster?.month, roster?.dates, todayDate]);

  const shiftMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const myRow = roster?.staffRows?.[0] || null;
  const activeHolidays = (roster?.holidays || []).filter(h => h.isActive);

  // Build aligned Mon..Sun leading placeholders for mobile calendar grid
  const mobileLeadingEmpty = useMemo(() => {
    if (!roster?.dates || roster.dates.length === 0) return 0;
    const firstWeekday = roster.dates[0].weekday; // 0=Sun..6=Sat
    return (firstWeekday + 6) % 7; // Mon=0..Sun=6
  }, [roster?.dates]);

  const selectedMobileCell = useMemo(
    () => myRow?.cells.find(c => c.date === selectedMobileDate) || null,
    [myRow, selectedMobileDate]
  );

  const personalTotals = useMemo(() => {
    if (!myRow) return { work: 0, off: 0, leave: 0 };
    return {
      work: myRow.cells.filter(c => c.code === 'WORK').length,
      off: myRow.cells.filter(c => c.code === 'OFF').length,
      leave: myRow.cells.filter(c => c.code === 'CUTI' || c.code === 'IZIN' || c.code === 'SAKIT').length
    };
  }, [myRow]);

  return (
    <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3.5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF]" />
            <span>Jadwal Kerja &amp; Libur Saya</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5 flex flex-wrap items-center gap-2">
            <span>
              {roster ? formatRosterTeamTitle(roster.teamLabel, roster.month) : `Bulan ${month}`} · Grup:{' '}
              <strong>{myRow?.leaveGroup ? `G${myRow.leaveGroup}` : 'tanpa grup'}</strong>
            </span>
            {roster && (
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                  roster.publicationStatus === 'PUBLISHED'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200'
                    : roster.publicationStatus === 'PARTIAL' || roster.publicationStatus === 'NOT_PUBLISHED'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200'
                    : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200'
                }`}
              >
                {roster.publicationStatus === 'PUBLISHED'
                  ? 'Jadwal Sudah Dipublikasikan'
                  : roster.publicationStatus === 'PARTIAL'
                  ? 'Sebagian Dipublikasikan'
                  : roster.publicationStatus === 'NOT_PUBLISHED'
                  ? 'Draf Belum Dipublikasikan'
                  : 'Tanpa Grup Siklus'}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/15 p-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="btn-3d-icon min-h-[38px] min-w-[38px] p-1.5 rounded-lg flex items-center justify-center cursor-pointer"
              aria-label="Bulan sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
              {roster ? `${roster.monthLabel} ${roster.year}` : month}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="btn-3d-icon min-h-[38px] min-w-[38px] p-1.5 rounded-lg flex items-center justify-center cursor-pointer"
              aria-label="Bulan berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadPersonalRoster()}
            disabled={loading}
            className={`btn-3d-icon min-h-[40px] min-w-[40px] p-2 rounded-xl flex items-center justify-center cursor-pointer ${
              loading ? 'mj-btn-loading' : ''
            }`}
            aria-label="Segarkan jadwal pribadi"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {schemaMissing && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Tabel jadwal (503) belum diinisialisasi di database Supabase.</span>
        </div>
      )}

      {errorMsg && !schemaMissing && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-[#93000A] dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadPersonalRoster()}
            className="btn-3d-danger px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold cursor-pointer"
          >
            Ulangi
          </button>
        </div>
      )}

      {loading && !roster && !schemaMissing && !errorMsg && (
        <div className="h-24 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
      )}

      {!loading && roster && !myRow && (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-[#A380FE]">
          Data jadwal pribadi Anda belum tersedia untuk bulan ini.
        </div>
      )}

      {roster && myRow && (
        <>
          {/* Ringkasan Personal Singkat */}
          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="p-2.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
              <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Hari Masuk</div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">{personalTotals.work} hr</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
              <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Jadwal OFF</div>
              <div className="text-sm font-extrabold text-[#7135B5] dark:text-[#DAB9FF]">{personalTotals.off} hr</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
              <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Cuti/Izin/Sakit</div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">{personalTotals.leave} hr</div>
            </div>
          </div>

          {/* MOBILE CALENDAR CARD VIEW (< md) */}
          <div className="md:hidden space-y-3">
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 dark:text-[#A380FE]">
              {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(d => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: mobileLeadingEmpty }).map((_, idx) => (
                <div key={`empty-${idx}`} aria-hidden="true" />
              ))}
              {myRow.cells.map(cell => {
                const dayCol = roster.dates.find(d => d.dateStr === cell.date);
                const isDraftOff = cell.code === 'OFF' && cell.isPublished === false;
                const isToday = cell.date === todayDate;
                const isSelected = cell.date === selectedMobileDate;
                const styleCls = isDraftOff
                  ? 'bg-[#FDF7FF] text-[#7135B5] dark:bg-[#7135B5]/15 dark:text-[#DAB9FF] border-dashed border-[#A380FE]'
                  : CELL_STYLES[cell.code];
                return (
                  <button
                    key={cell.date}
                    type="button"
                    onClick={() => setSelectedMobileDate(cell.date)}
                    className={`min-h-[48px] p-1 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 cursor-pointer ${styleCls} ${
                      cell.isHoliday
                        ? 'border-[#F9A8D4] bg-[#FCE7EF]/60 dark:bg-[#3B1228]/50'
                        : isSelected
                        ? 'border-[#7135B5] dark:border-[#A380FE]'
                        : 'border-slate-200/80 dark:border-white/10'
                    } ${isToday ? 'ring-2 ring-[#7135B5]' : ''}`}
                  >
                    <span className="text-[11px] font-extrabold tabular-nums">
                      {dayCol?.dayOfMonth || cell.date.slice(8)}
                    </span>
                    <span className="text-[9px] font-bold">
                      {cell.code === 'WORK' ? (cell.isManualOverride ? 'MSK' : '·') : cell.code}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedMobileCell && (
              <div className="p-3 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/80 dark:border-white/10 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatIndonesianDateShort(selectedMobileCell.date)}
                  </span>
                  <span className="font-extrabold text-[#7135B5] dark:text-[#DAB9FF]">
                    {selectedMobileCell.code === 'WORK' ? 'MASUK KERJA' : selectedMobileCell.code}
                    {selectedMobileCell.code === 'OFF' && selectedMobileCell.isPublished === false ? ' (Draf)' : ''}
                  </span>
                </div>
                {selectedMobileCell.holidayName && (
                  <div className="text-[11px] font-semibold text-[#BA1A1A] dark:text-rose-300">
                    Libur Nasional: {selectedMobileCell.holidayName}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* DESKTOP HORIZONTAL STRIP (>= md) */}
          <div className="hidden md:block rounded-xl border border-slate-200 dark:border-white/15 overflow-x-auto bg-white dark:bg-[#140B29]">
            <table className="w-max min-w-full border-collapse text-xs">
              <thead>
                <tr className="h-7">
                  <th
                    scope="col"
                    className="sticky left-0 z-20 min-w-[155px] bg-emerald-700 dark:bg-emerald-900 text-white font-bold px-3 border-b border-r border-emerald-600 text-left"
                  >
                    NAMA / GRUP
                  </th>
                  {roster.dates.map(col => (
                    <th
                      key={col.dateStr}
                      scope="col"
                      title={col.holidayName ? `Libur Nasional: ${col.holidayName}` : col.dateStr}
                      className={`min-w-[38px] px-1 border-b border-r text-center font-bold whitespace-nowrap ${
                        col.isHoliday
                          ? 'bg-[#FCE7EF] text-[#DC2626] border-[#F9A8D4] dark:bg-[#3B1228] dark:text-[#FCA5A5] dark:border-[#9D174D]/70'
                          : 'bg-emerald-700 dark:bg-emerald-900 text-white border-emerald-600'
                      }`}
                    >
                      {col.dayNameShort}
                      {col.isHoliday ? '*' : ''}
                    </th>
                  ))}
                </tr>
                <tr className="h-7">
                  <th
                    scope="col"
                    className="sticky left-0 z-20 min-w-[155px] bg-amber-300 dark:bg-amber-400 text-slate-900 font-bold px-3 border-b border-r border-amber-400 text-left text-[11px]"
                  >
                    Tanggal
                  </th>
                  {roster.dates.map(col => (
                    <th
                      key={col.dateStr}
                      scope="col"
                      className={`min-w-[38px] px-1 border-b border-r text-center font-extrabold tabular-nums ${
                        col.isHoliday
                          ? 'bg-[#FCE7EF] text-[#DB2777] border-[#F9A8D4] dark:bg-[#3B1228] dark:text-[#F472B6] dark:border-[#9D174D]/70'
                          : col.dateStr === todayDate
                          ? 'bg-[#7135B5] text-white border-[#7135B5] underline'
                          : 'bg-amber-300 dark:bg-amber-400 text-slate-900 border-amber-400'
                      }`}
                    >
                      {col.dayOfMonth}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="sticky left-0 z-10 min-w-[155px] bg-white dark:bg-[#191030] border-r border-slate-200 dark:border-white/10 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white truncate">{myRow.name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                          myRow.leaveGroup
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/30 dark:text-indigo-100'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200'
                        }`}
                      >
                        {myRow.leaveGroup ? `G${myRow.leaveGroup}` : 'tanpa grup'}
                      </span>
                    </div>
                  </td>
                  {myRow.cells.map(cell => {
                    const isDraftOff = cell.code === 'OFF' && cell.isPublished === false;
                    const baseCls = isDraftOff
                      ? 'bg-[#FDF7FF] text-[#7135B5] dark:bg-[#7135B5]/15 dark:text-[#DAB9FF] font-semibold border border-dashed border-[#A380FE]/80'
                      : CELL_STYLES[cell.code];
                    const manualCls = cell.isManualOverride
                      ? 'ring-2 ring-inset ring-emerald-500 border-b-[3px] border-b-emerald-500'
                      : '';
                    const holCls =
                      cell.isHoliday && cell.code === 'WORK' ? 'bg-[#FCE7EF]/70 dark:bg-[#3B1228]/45' : '';
                    const txt =
                      cell.code === 'WORK' ? (cell.isManualOverride ? 'MASUK' : '·') : cell.code;
                    return (
                      <td
                        key={cell.date}
                        title={[
                          cell.date,
                          isDraftOff
                            ? 'Draf siklus (belum dipublikasikan ke jadwal kerja)'
                            : cell.code === 'OFF'
                            ? 'OFF Dipublikasikan'
                            : '',
                          cell.holidayName ? `Libur Nasional: ${cell.holidayName}` : ''
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        className={`relative min-w-[38px] h-10 px-1 border-r border-slate-200/80 dark:border-white/10 text-center text-[10px] ${baseCls} ${holCls} ${manualCls}`}
                      >
                        <span
                          className={
                            cell.code === 'WORK' && cell.isManualOverride
                              ? 'text-emerald-700 dark:text-emerald-300 font-extrabold text-[9px]'
                              : ''
                          }
                        >
                          {txt}
                        </span>
                        {cell.isHoliday && (
                          <span
                            className="inline-block w-1.5 h-1.5 rounded-full bg-[#DB2777] ml-0.5 align-top"
                            aria-hidden="true"
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#CEC0E8]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#F5EEFF] text-[#7135B5] dark:bg-[#7135B5]/35 dark:text-[#FDF7FF] font-semibold">
                OFF · Dipublikasikan
              </span>
              <span className="px-2 py-0.5 rounded bg-[#FDF7FF] text-[#7135B5] dark:bg-[#7135B5]/15 dark:text-[#DAB9FF] border border-dashed border-[#A380FE] font-semibold">
                OFF · Draf
              </span>
              <span className="px-2 py-0.5 rounded bg-violet-200/90 text-violet-950 dark:bg-violet-500/45 dark:text-white font-semibold">
                CUTI
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-500/35 dark:text-amber-100 font-semibold">
                IZIN
              </span>
              <span className="px-2 py-0.5 rounded bg-rose-100 text-[#93000A] dark:bg-[#93000A]/45 dark:text-rose-100 font-semibold">
                SAKIT
              </span>
              <span className="px-2 py-0.5 rounded border-2 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold">
                Garis Hijau = Diubah Manual
              </span>
            </div>
            {activeHolidays.length > 0 && (
              <div className="text-[#BA1A1A] dark:text-rose-300">
                Libur Nasional: {activeHolidays.map(h => `${formatIndonesianDateShort(h.holidayDate)} (${h.name})`).join(', ')}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
