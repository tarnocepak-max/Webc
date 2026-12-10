import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react';
import type { AutoSchedulePreviewItem, AutoSchedulePreviewResponse } from '../../types/staffLeave';
import { formatIndonesianDateShort } from '../../utils/staffLeaveHelpers';

type PreviewTab = 'coverage' | 'staff' | 'slots' | 'warnings';

interface AutoSchedulePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onRegeneratePreview: () => Promise<void>;
  onPublish: () => Promise<void>;
  previewResult: AutoSchedulePreviewResponse | null;
  previewing: boolean;
  publishing: boolean;
  minActiveConfigured: number;
}

export const AutoSchedulePreviewModal: React.FC<AutoSchedulePreviewModalProps> = ({
  isOpen,
  onClose,
  onOpenSettings,
  onRegeneratePreview,
  onPublish,
  previewResult,
  previewing,
  publishing,
  minActiveConfigured
}) => {
  const [activeSubTab, setActiveSubTab] = useState<PreviewTab>('coverage');

  const dateCoverageRows = useMemo(() => {
    if (!previewResult) return [];
    const byDate = new Map<
      string,
      {
        date: string;
        proposedOffCount: number;
        staffNames: string[];
        minActiveAfter: number | null;
        poolSizeMax: number;
        warningMessages: string[];
        hasShortage: boolean;
        hasConflict: boolean;
      }
    >();

    for (const it of previewResult.items) {
      const cur = byDate.get(it.scheduleDate) || {
        date: it.scheduleDate,
        proposedOffCount: 0,
        staffNames: [],
        minActiveAfter: null,
        poolSizeMax: 0,
        warningMessages: [],
        hasShortage: false,
        hasConflict: false
      };
      cur.proposedOffCount += 1;
      cur.staffNames.push(it.userName);
      cur.minActiveAfter =
        cur.minActiveAfter === null ? it.activeAfterAssign : Math.min(cur.minActiveAfter, it.activeAfterAssign);
      cur.poolSizeMax = Math.max(cur.poolSizeMax, it.poolSize);
      byDate.set(it.scheduleDate, cur);
    }

    for (const w of previewResult.warnings) {
      const cur = byDate.get(w.date) || {
        date: w.date,
        proposedOffCount: 0,
        staffNames: [],
        minActiveAfter: null,
        poolSizeMax: 0,
        warningMessages: [],
        hasShortage: false,
        hasConflict: false
      };
      cur.warningMessages.push(w.message);
      if (w.reasonCode === 'MIN_ACTIVE_STAFF_GUARD' || w.reasonCode === 'MAX_CONCURRENT_OFF_GUARD') {
        cur.hasShortage = true;
      }
      if (w.reasonCode === 'EXISTING_SCHEDULE_CONFLICT') {
        cur.hasConflict = true;
      }
      byDate.set(w.date, cur);
    }

    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [previewResult]);

  const staffDistributionRows = useMemo(() => {
    if (!previewResult) return [];
    const byUser = new Map<
      string,
      {
        userId: string;
        userName: string;
        contractor: string;
        area: string;
        userRole: string;
        items: AutoSchedulePreviewItem[];
      }
    >();
    for (const it of previewResult.items) {
      const cur = byUser.get(it.userId) || {
        userId: it.userId,
        userName: it.userName,
        contractor: it.contractor,
        area: it.area,
        userRole: it.userRole,
        items: []
      };
      cur.items.push(it);
      byUser.set(it.userId, cur);
    }
    return Array.from(byUser.values()).sort((a, b) => a.userName.localeCompare(b.userName, 'id-ID'));
  }, [previewResult]);

  const warningStats = useMemo(() => {
    const warnings = previewResult?.warnings || [];
    return {
      shortage: warnings.filter(
        w => w.reasonCode === 'MIN_ACTIVE_STAFF_GUARD' || w.reasonCode === 'MAX_CONCURRENT_OFF_GUARD'
      ).length,
      conflicts: warnings.filter(w => w.reasonCode === 'EXISTING_SCHEDULE_CONFLICT').length,
      holidays: warnings.filter(w => w.reasonCode === 'NATIONAL_HOLIDAY_SKIPPED').length
    };
  }, [previewResult]);

  if (!isOpen) return null;

  const isValidReady = Boolean(previewResult && previewResult.proposedCount > 0 && warningStats.shortage === 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auto-schedule-preview-title"
    >
      <div className="w-full sm:max-w-4xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2
              id="auto-schedule-preview-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
              <span>Preview &amp; Validasi Generate Jadwal</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums">
              {previewResult
                ? `Periode ${formatIndonesianDateShort(previewResult.dateFrom)} s.d. ${formatIndonesianDateShort(previewResult.dateTo)}`
                : 'Menghitung simulasi jadwal libur staff...'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 min-h-[38px] min-w-[38px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 dark:text-white cursor-pointer flex items-center justify-center"
            aria-label="Tutup Preview Jadwal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 text-xs">
          {previewing && !previewResult ? (
            <div className="space-y-3 py-8">
              <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#7342FF] dark:text-[#D8B4FE]">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Menjalankan simulasi jadwal otomatis...</span>
              </div>
              <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-white/5 animate-pulse" />
              <div className="h-32 rounded-xl bg-slate-200/50 dark:bg-white/5 animate-pulse" />
            </div>
          ) : !previewResult ? (
            <div className="py-10 text-center text-slate-500 dark:text-[#A78BFA]">
              Belum ada hasil preview. Tekan Preview Ulang untuk menjalankan simulasi.
            </div>
          ) : (
            <>
              {/* Validation Status & Protected Notice */}
              <div
                className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  previewResult.proposedCount === 0
                    ? 'bg-slate-50 dark:bg-[#140B29] border-slate-200 dark:border-white/15 text-slate-800 dark:text-white'
                    : isValidReady
                    ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-100'
                    : 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-100'
                }`}
              >
                <div className="flex items-start gap-2">
                  {previewResult.proposedCount > 0 && isValidReady ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-300 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-300 mt-0.5" />
                  )}
                  <div>
                    <div className="font-bold">
                      Status Validasi:{' '}
                      {previewResult.proposedCount === 0
                        ? 'Tidak Ada Slot Baru Diusulkan'
                        : isValidReady
                        ? 'Siap Dipublikasikan'
                        : 'Siap dengan Catatan Coverage / Konflik'}
                    </div>
                    <div className="opacity-90 mt-0.5">
                      CUTI, IZIN, SAKIT, manual override, dan jadwal disetujui existing dilindungi &amp; tidak akan ditimpa saat Publish.
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Proteksi Aktif</span>
                </span>
              </div>

              {/* KPI Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                  <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Staff Dievaluasi</div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {previewResult.totalStaffEvaluated}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                  <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Jadwal OFF Diusulkan</div>
                  <div className="text-lg font-bold text-sky-700 dark:text-sky-300 tabular-nums mt-0.5">
                    {previewResult.proposedCount} slot
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                  <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Konflik / Kekurangan Staff</div>
                  <div className="text-lg font-bold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
                    {warningStats.shortage + warningStats.conflicts}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                  <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Libur Nasional</div>
                  <div className="text-lg font-bold text-rose-700 dark:text-rose-300 tabular-nums mt-0.5">
                    {previewResult.nationalHolidaysInRange.length}
                  </div>
                </div>
              </div>

              {/* Sub-Tabs */}
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#140B29] overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('coverage')}
                  className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSubTab === 'coverage'
                      ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-[#CEC0E8]'
                  }`}
                >
                  Coverage per Tanggal ({dateCoverageRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('staff')}
                  className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSubTab === 'staff'
                      ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-[#CEC0E8]'
                  }`}
                >
                  Distribusi Staff ({staffDistributionRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('slots')}
                  className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSubTab === 'slots'
                      ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-[#CEC0E8]'
                  }`}
                >
                  Detail Slot OFF ({previewResult.items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('warnings')}
                  className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSubTab === 'warnings'
                      ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-[#CEC0E8]'
                  }`}
                >
                  Konflik &amp; Peringatan ({previewResult.warnings.length})
                </button>
              </div>

              {/* Coverage per Tanggal */}
              {activeSubTab === 'coverage' && (
                <div className="rounded-xl border border-slate-200 dark:border-white/15 overflow-x-auto">
                  {dateCoverageRows.length === 0 ? (
                    <div className="p-6 text-center text-slate-500 dark:text-[#A78BFA]">
                      Tidak ada data coverage untuk periode ini.
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-[#140B29] border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-[#A78BFA]">
                        <tr>
                          <th className="py-2.5 px-3">Tanggal</th>
                          <th className="py-2.5 px-3 text-right">Usulan OFF</th>
                          <th className="py-2.5 px-3 text-right">Staff Aktif</th>
                          <th className="py-2.5 px-3">Staff Diliburkan &amp; Catatan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                        {dateCoverageRows.map(row => (
                          <tr key={row.date} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.03]">
                            <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                              {formatIndonesianDateShort(row.date)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-sky-700 dark:text-sky-300 tabular-nums whitespace-nowrap">
                              {row.proposedOffCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                              {row.minActiveAfter !== null ? (
                                <span
                                  className={
                                    row.minActiveAfter < minActiveConfigured
                                      ? 'text-amber-600 dark:text-amber-300'
                                      : 'text-emerald-700 dark:text-emerald-300'
                                  }
                                >
                                  {row.minActiveAfter}/{row.poolSizeMax}
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 space-y-1">
                              {row.staffNames.length > 0 && (
                                <div className="text-slate-800 dark:text-white">
                                  {row.staffNames.join(', ')}
                                </div>
                              )}
                              {row.warningMessages.length > 0 && (
                                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                                  {row.warningMessages.slice(0, 3).join(' · ')}
                                  {row.warningMessages.length > 3 ? ` (+${row.warningMessages.length - 3} lainnya)` : ''}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* Distribusi Jadwal Staff */}
              {activeSubTab === 'staff' && (
                <div className="rounded-xl border border-slate-200 dark:border-white/15 divide-y divide-slate-100 dark:divide-white/10">
                  {staffDistributionRows.length === 0 ? (
                    <div className="p-6 text-center text-slate-500 dark:text-[#A78BFA]">
                      Tidak ada usulan jadwal OFF per staff.
                    </div>
                  ) : (
                    staffDistributionRows.map(st => (
                      <div key={st.userId} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white">{st.userName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-[#CEC0E8]">
                            {[st.contractor, st.area, st.userRole].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-sky-700 dark:text-sky-300 tabular-nums mr-1">
                            {st.items.length} hari OFF:
                          </span>
                          {st.items.map(it => (
                            <span
                              key={it.scheduleDate}
                              className="px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-500/25 text-sky-900 dark:text-sky-100 font-semibold tabular-nums text-[11px]"
                            >
                              {it.scheduleDate}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Detail Slot OFF */}
              {activeSubTab === 'slots' && (
                <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/15 divide-y divide-slate-100 dark:divide-white/10">
                  {previewResult.items.length === 0 ? (
                    <div className="p-6 text-center text-slate-500 dark:text-[#A78BFA]">
                      Tidak ada slot jadwal OFF yang diusulkan.
                    </div>
                  ) : (
                    previewResult.items.map((it, idx) => (
                      <div key={`${it.userId}-${it.scheduleDate}-${idx}`} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900 dark:text-white">{it.userName}</span>
                          <span className="text-slate-500 dark:text-[#CEC0E8] ml-2">
                            {it.contractor || '-'} / {it.area || '-'}
                          </span>
                        </div>
                        <div className="tabular-nums text-slate-700 dark:text-[#E9D5FF] shrink-0">
                          {formatIndonesianDateShort(it.scheduleDate)} · Aktif: {it.activeAfterAssign}/{it.poolSize}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Konflik & Peringatan */}
              {activeSubTab === 'warnings' && (
                <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/15 divide-y divide-slate-100 dark:divide-white/10">
                  {previewResult.warnings.length === 0 ? (
                    <div className="p-6 text-center text-emerald-700 dark:text-emerald-300 font-semibold">
                      Tidak ada konflik atau peringatan kekurangan staff.
                    </div>
                  ) : (
                    previewResult.warnings.map((w, idx) => (
                      <div key={`${w.date}-${w.poolKey}-${idx}`} className="px-3 py-2.5 flex items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="font-semibold text-slate-900 dark:text-white">{w.message}</div>
                          <div className="text-[11px] text-slate-500 dark:text-[#A78BFA] tabular-nums">
                            {formatIndonesianDateShort(w.date)} · {w.poolKey}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                            w.reasonCode === 'MIN_ACTIVE_STAFF_GUARD'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/25 dark:text-rose-200'
                              : w.reasonCode === 'EXISTING_SCHEDULE_CONFLICT'
                              ? 'bg-violet-100 text-violet-800 dark:bg-violet-500/25 dark:text-violet-200'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200'
                          }`}
                        >
                          {w.reasonCode === 'MIN_ACTIVE_STAFF_GUARD'
                            ? 'Min Staff Aktif'
                            : w.reasonCode === 'MAX_CONCURRENT_OFF_GUARD'
                            ? 'Maks Libur'
                            : w.reasonCode === 'EXISTING_SCHEDULE_CONFLICT'
                            ? 'Konflik / Terlindungi'
                            : 'Libur Nasional'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-[#140B29]/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#2B194D] border border-slate-200 dark:border-white/15 text-slate-700 dark:text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Pengaturan Libur Staff</span>
            </button>
            <button
              type="button"
              disabled={previewing}
              onClick={() => void onRegeneratePreview()}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#2B194D] border border-slate-200 dark:border-white/15 text-slate-700 dark:text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${previewing ? 'animate-spin' : ''}`} />
              <span>Preview Ulang</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 min-h-[40px] rounded-xl bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-white text-xs font-semibold cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={publishing || previewing || !previewResult || previewResult.items.length === 0}
              onClick={() => void onPublish()}
              className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {publishing
                  ? 'Menerbitkan...'
                  : `Publish Jadwal (${previewResult?.proposedCount ?? 0})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
