import React, { useCallback, useEffect, useState } from 'react';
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
  OFF: 'bg-sky-100 text-sky-900 dark:bg-sky-500/30 dark:text-sky-100 font-bold',
  CUTI: 'bg-violet-100 text-violet-900 dark:bg-violet-500/35 dark:text-violet-100 font-bold',
  IZIN: 'bg-amber-100 text-amber-900 dark:bg-amber-500/35 dark:text-amber-100 font-bold',
  SAKIT: 'bg-rose-100 text-rose-900 dark:bg-rose-500/35 dark:text-rose-100 font-bold',
  WORK: 'bg-white/90 text-slate-400 dark:bg-[#160D29]/80 dark:text-slate-500'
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

  const shiftMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const myRow = roster?.staffRows?.[0] || null;
  const activeHolidays = (roster?.holidays || []).filter(h => h.isActive);

  return (
    <div className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
            <span>Jadwal Kerja &amp; Libur Saya (Tabel Bulanan)</span>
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
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 p-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 min-h-[34px] min-w-[34px] rounded-lg hover:bg-white dark:hover:bg-[#2B194D] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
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
              className="p-1.5 min-h-[34px] min-w-[34px] rounded-lg hover:bg-white dark:hover:bg-[#2B194D] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
              aria-label="Bulan berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadPersonalRoster()}
            disabled={loading}
            className="p-2 min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
            aria-label="Segarkan jadwal pribadi"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {schemaMissing && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Tabel jadwal &amp; cuti (503) belum diinisialisasi di database Supabase.</span>
        </div>
      )}

      {errorMsg && !schemaMissing && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadPersonalRoster()}
            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
          >
            Ulangi
          </button>
        </div>
      )}

      {loading && !roster && !schemaMissing && !errorMsg && (
        <div className="h-24 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
      )}

      {!loading && roster && !myRow && (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-[#A78BFA]">
          Data jadwal pribadi Anda belum tersedia untuk bulan ini.
        </div>
      )}

      {roster && myRow && (
        <>
          <div className="rounded-xl border border-slate-200 dark:border-white/15 overflow-x-auto bg-white dark:bg-[#140B29]">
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
                          ? 'bg-rose-600 dark:bg-rose-800 text-white border-rose-500'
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
                          ? 'bg-rose-200 dark:bg-rose-900/80 text-rose-950 dark:text-rose-100 border-rose-300'
                          : col.dateStr === todayDate
                          ? 'bg-amber-400 dark:bg-amber-500 text-slate-950 border-amber-500 underline'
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
                      ? 'bg-sky-50/75 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200 font-semibold border border-dashed border-sky-500/80 dark:border-sky-400/70'
                      : CELL_STYLES[cell.code];
                    const manualCls = cell.isManualOverride
                      ? 'ring-2 ring-inset ring-emerald-500 border-b-[3px] border-b-emerald-500'
                      : '';
                    const holCls =
                      cell.isHoliday && cell.code === 'WORK' ? 'bg-rose-50/80 dark:bg-rose-950/30' : '';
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
                            className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500 ml-0.5 align-top"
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
              <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 dark:bg-sky-500/30 dark:text-sky-100 font-semibold">
                OFF · Dipublikasikan
              </span>
              <span className="px-2 py-0.5 rounded bg-sky-50/75 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200 border border-dashed border-sky-500 font-semibold">
                OFF · Draf
              </span>
              <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-900 dark:bg-violet-500/35 dark:text-violet-100 font-semibold">
                CUTI
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-500/35 dark:text-amber-100 font-semibold">
                IZIN
              </span>
              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 dark:bg-rose-500/35 dark:text-rose-100 font-semibold">
                SAKIT
              </span>
              <span className="px-2 py-0.5 rounded border-2 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold">
                Garis Hijau = Diubah Manual
              </span>
            </div>
            {activeHolidays.length > 0 && (
              <div className="text-rose-600 dark:text-rose-300">
                Libur Nasional: {activeHolidays.map(h => `${formatIndonesianDateShort(h.holidayDate)} (${h.name})`).join(', ')}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
