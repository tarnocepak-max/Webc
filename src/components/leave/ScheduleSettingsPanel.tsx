import React from 'react';
import { Settings2, Trash2, Users } from 'lucide-react';
import type {
  HolidayType,
  RotationMode,
  ScheduleRuleScopeType,
  StaffLeaveQuotaRow,
  StaffLeaveRolePolicy,
  StaffLeaveScheduleRule,
  StaffLeaveStatisticsResponse,
  StaffNationalHoliday
} from '../../types/staffLeave';
import { formatIndonesianDateShort } from '../../utils/staffLeaveHelpers';

export type SettingsSubTab = 'rules' | 'holidays' | 'quotas' | 'policies' | 'statistics';

const WEEKDAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Min' },
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' }
];

export interface RuleFormState {
  id?: string;
  ruleName: string;
  scopeType: ScheduleRuleScopeType;
  roleCode: string;
  contractorName: string;
  area: string;
  weeklyOffDays: number;
  rotationMode: RotationMode;
  fixedWeekdays: number[];
  minActiveStaff: number;
  maxConcurrentOff: number;
  respectNationalHolidays: boolean;
  priority: number;
}

export interface HolidayFormState {
  id?: string;
  holidayDate: string;
  name: string;
  holidayType: HolidayType;
  deductAnnualQuota: boolean;
  notes: string;
}

interface ScheduleSettingsPanelProps {
  year: number;
  settingsSubTab: SettingsSubTab;
  onChangeSubTab: (sub: SettingsSubTab) => void;
  schemaMissing: boolean;
  policies: StaffLeaveRolePolicy[];
  savingPolicyRole: string | null;
  onTogglePolicyField: (pol: StaffLeaveRolePolicy, patch: Partial<StaffLeaveRolePolicy>) => Promise<void>;
  quotas: StaffLeaveQuotaRow[];
  editingQuotaUserId: string | null;
  setEditingQuotaUserId: (id: string | null) => void;
  quotaForm: { annualQuotaDays: number; carryOverDays: number; adjustmentDays: number; notes: string };
  setQuotaForm: React.Dispatch<
    React.SetStateAction<{ annualQuotaDays: number; carryOverDays: number; adjustmentDays: number; notes: string }>
  >;
  savingQuota: boolean;
  onSaveQuota: (userId: string) => Promise<void>;
  rules: StaffLeaveScheduleRule[];
  ruleForm: RuleFormState;
  setRuleForm: React.Dispatch<React.SetStateAction<RuleFormState>>;
  savingRule: boolean;
  onSaveRule: (e: React.FormEvent) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  holidays: StaffNationalHoliday[];
  holidayForm: HolidayFormState;
  setHolidayForm: React.Dispatch<React.SetStateAction<HolidayFormState>>;
  savingHoliday: boolean;
  onSaveHoliday: (e: React.FormEvent) => Promise<void>;
  onDeleteHoliday: (id: string) => Promise<void>;
  statistics: StaffLeaveStatisticsResponse | null;
}

export const ScheduleSettingsPanel: React.FC<ScheduleSettingsPanelProps> = ({
  year,
  settingsSubTab,
  onChangeSubTab,
  schemaMissing,
  policies,
  savingPolicyRole,
  onTogglePolicyField,
  quotas,
  editingQuotaUserId,
  setEditingQuotaUserId,
  quotaForm,
  setQuotaForm,
  savingQuota,
  onSaveQuota,
  rules,
  ruleForm,
  setRuleForm,
  savingRule,
  onSaveRule,
  onDeleteRule,
  holidays,
  holidayForm,
  setHolidayForm,
  savingHoliday,
  onSaveHoliday,
  onDeleteHoliday,
  statistics
}) => {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 overflow-x-auto">
        {(
          [
            { id: 'rules', label: 'Aturan Otomatis' },
            { id: 'holidays', label: 'Libur Nasional' },
            { id: 'quotas', label: 'Jatah Cuti' },
            { id: 'policies', label: 'Kebijakan Role' },
            { id: 'statistics', label: 'Statistik' }
          ] as const
        ).map(sub => (
          <button
            key={sub.id}
            type="button"
            onClick={() => onChangeSubTab(sub.id)}
            className={`px-3 py-2 min-h-[38px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              settingsSubTab === sub.id
                ? 'bg-[#7135B5] text-white shadow-sm'
                : 'text-slate-600 dark:text-[#DAB9FF] hover:bg-[#F5EEFF] dark:hover:bg-[#2B194D]'
            }`}
          >
            {sub.label}
          </button>
        ))}
      </div>

      {/* POLICIES */}
      {settingsSubTab === 'policies' && (
        <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF]" />
            <span>Kebijakan Cuti &amp; Absensi per Role</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {policies.map(pol => (
              <div
                key={pol.roleCode}
                className="p-4 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-slate-200/80 dark:border-white/10 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold uppercase text-slate-900 dark:text-white">
                    {pol.roleCode}
                  </span>
                  <span className="tabular-nums text-slate-600 dark:text-[#CEC0E8]">
                    Default Kuota: {pol.annualLeaveQuotaDays} hari/thn
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['isLeaveEnabled', 'Fitur Cuti Aktif'],
                      ['canRequestOwnLeave', 'Ajukan Sendiri'],
                      ['canBeScheduled', 'Bisa Dijadwalkan'],
                      ['canApproveSubordinates', 'Approve Bawahan'],
                      ['autoApproveOwnRequest', 'Auto-Approve Pribadi'],
                      ['exemptAttendanceWhenApproved', 'Bebas Check-In Saat Libur']
                    ] as const
                  ).map(([field, label]) => (
                    <label
                      key={field}
                      className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#E9D5FF]"
                    >
                      <input
                        type="checkbox"
                        disabled={savingPolicyRole === pol.roleCode}
                        checked={Boolean(pol[field])}
                        onChange={e => void onTogglePolicyField(pol, { [field]: e.target.checked })}
                        className="w-4 h-4 accent-[#7135B5]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* QUOTAS */}
      {settingsSubTab === 'quotas' && (
        <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF]" />
            <span>Jatah Cuti Tahunan Staf ({year})</span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-[#A380FE]">
                <tr>
                  <th className="py-2.5 pr-3">Nama Staf</th>
                  <th className="py-2.5 px-2">Role</th>
                  <th className="py-2.5 px-2">Vendor / Area</th>
                  <th className="py-2.5 px-2 text-right">Tahunan</th>
                  <th className="py-2.5 px-2 text-right">Carry</th>
                  <th className="py-2.5 px-2 text-right">Penyesuaian</th>
                  <th className="py-2.5 px-2 text-right">Terpakai</th>
                  <th className="py-2.5 px-2 text-right">Sisa</th>
                  <th className="py-2.5 pl-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {quotas.map(q => {
                  const isEditing = editingQuotaUserId === q.userId;
                  return (
                    <tr key={q.userId}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{q.userName}</td>
                      <td className="py-2.5 px-2 uppercase text-slate-600 dark:text-[#CEC0E8]">{q.userRole}</td>
                      <td className="py-2.5 px-2 text-slate-600 dark:text-[#CEC0E8]">
                        {q.contractor || '-'} {q.area ? `· ${q.area}` : ''}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            value={quotaForm.annualQuotaDays}
                            onChange={e => setQuotaForm(f => ({ ...f, annualQuotaDays: Number(e.target.value) }))}
                            className="w-16 px-2 py-1 rounded bg-slate-100 dark:bg-[#160D29] text-right"
                          />
                        ) : (
                          q.annualQuotaDays
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            value={quotaForm.carryOverDays}
                            onChange={e => setQuotaForm(f => ({ ...f, carryOverDays: Number(e.target.value) }))}
                            className="w-16 px-2 py-1 rounded bg-slate-100 dark:bg-[#160D29] text-right"
                          />
                        ) : (
                          q.carryOverDays
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            value={quotaForm.adjustmentDays}
                            onChange={e => setQuotaForm(f => ({ ...f, adjustmentDays: Number(e.target.value) }))}
                            className="w-16 px-2 py-1 rounded bg-slate-100 dark:bg-[#160D29] text-right"
                          />
                        ) : (
                          q.adjustmentDays
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{q.usedDays}</td>
                      <td className="py-2.5 px-2 text-right font-bold tabular-nums text-[#7135B5] dark:text-[#DAB9FF]">
                        {q.remainingDays}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        {isEditing ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={savingQuota}
                              onClick={() => void onSaveQuota(q.userId)}
                              className="btn-3d-success px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingQuotaUserId(null)}
                              className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingQuotaUserId(q.userId);
                              setQuotaForm({
                                annualQuotaDays: q.annualQuotaDays,
                                carryOverDays: q.carryOverDays,
                                adjustmentDays: q.adjustmentDays,
                                notes: q.notes || ''
                              });
                            }}
                            className="btn-3d-lilac px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            Ubah
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* RULES */}
      {settingsSubTab === 'rules' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={onSaveRule}
            className="lg:col-span-5 rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3 text-xs"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {ruleForm.id ? 'Ubah Aturan Jadwal' : 'Tambah Aturan Jadwal Otomatis'}
            </h2>
            <input
              type="text"
              placeholder="Nama Aturan (mis. Rotasi Dispatch Jabodetabek)"
              value={ruleForm.ruleName}
              onChange={e => setRuleForm(f => ({ ...f, ruleName: e.target.value }))}
              required
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={ruleForm.scopeType}
                onChange={e => setRuleForm(f => ({ ...f, scopeType: e.target.value as ScheduleRuleScopeType }))}
                className="px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
              >
                <option value="global">Global</option>
                <option value="role">Per Role</option>
                <option value="contractor">Per Kontraktor</option>
                <option value="contractor_area">Kontraktor + Area</option>
              </select>
              <select
                value={ruleForm.rotationMode}
                onChange={e => setRuleForm(f => ({ ...f, rotationMode: e.target.value as RotationMode }))}
                className="px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
              >
                <option value="rotating">Rotating</option>
                <option value="fixed">Fixed</option>
              </select>
            </div>

            {ruleForm.rotationMode === 'fixed' && (
              <div className="space-y-1.5 pt-0.5">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-[#DAB9FF]">
                  Pilih Hari OFF Tetap (Mode Fixed)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAY_OPTIONS.map(wd => {
                    const active = ruleForm.fixedWeekdays.includes(wd.value);
                    return (
                      <button
                        key={wd.value}
                        type="button"
                        onClick={() =>
                          setRuleForm(f => ({
                            ...f,
                            fixedWeekdays: active
                              ? f.fixedWeekdays.filter(d => d !== wd.value)
                              : [...f.fixedWeekdays, wd.value]
                          }))
                        }
                        className={`px-2.5 py-1.5 rounded-lg border font-bold cursor-pointer ${
                          active
                            ? 'bg-[#7135B5] text-white border-[#7135B5]'
                            : 'bg-slate-50 dark:bg-[#160D29] border-slate-200 dark:border-white/15 text-slate-700 dark:text-[#CEC0E8]'
                        }`}
                      >
                        {wd.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(ruleForm.scopeType === 'role' || ruleForm.scopeType === 'contractor_area') && (
              <input
                type="text"
                placeholder="Role Code non-Installer (mis. dispatch, leader)"
                value={ruleForm.roleCode}
                onChange={e => setRuleForm(f => ({ ...f, roleCode: e.target.value }))}
                className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
              />
            )}
            {(ruleForm.scopeType === 'contractor' || ruleForm.scopeType === 'contractor_area') && (
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Nama Kontraktor"
                  value={ruleForm.contractorName}
                  onChange={e => setRuleForm(f => ({ ...f, contractorName: e.target.value }))}
                  className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  placeholder="Area"
                  value={ruleForm.area}
                  onChange={e => setRuleForm(f => ({ ...f, area: e.target.value }))}
                  className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                />
              </div>
            )}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block mb-1 text-[11px] text-slate-500 dark:text-[#CEC0E8]">Libur/Mgg</label>
                <input
                  type="number"
                  min={0}
                  max={4}
                  value={ruleForm.weeklyOffDays}
                  onChange={e => setRuleForm(f => ({ ...f, weeklyOffDays: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block mb-1 text-[11px] text-slate-500 dark:text-[#CEC0E8]">Min Aktif</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={ruleForm.minActiveStaff}
                  onChange={e => setRuleForm(f => ({ ...f, minActiveStaff: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block mb-1 text-[11px] text-slate-500 dark:text-[#CEC0E8]">Maks Off</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={ruleForm.maxConcurrentOff}
                  onChange={e => setRuleForm(f => ({ ...f, maxConcurrentOff: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#E9D5FF]">
              <input
                type="checkbox"
                checked={ruleForm.respectNationalHolidays}
                onChange={e => setRuleForm(f => ({ ...f, respectNationalHolidays: e.target.checked }))}
                className="w-4 h-4 accent-[#7135B5]"
              />
              <span>Lewati Hari Libur Nasional</span>
            </label>

            <button
              type="submit"
              disabled={savingRule || schemaMissing}
              className={`btn-3d-primary ${savingRule ? 'mj-btn-loading' : ''} w-full px-4 py-2.5 min-h-[42px] rounded-xl font-bold cursor-pointer`}
            >
              {savingRule ? 'Menyimpan...' : 'Simpan Aturan'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Daftar Aturan Terdaftar</h2>
            <div className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
              {rules.map(r => {
                const isInstallerRule = String(r.roleCode || '').toLowerCase() === 'installer';
                return (
                  <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                        <span>{r.ruleName}</span>
                        {!r.isActive && <span className="text-rose-500">(Nonaktif)</span>}
                        {isInstallerRule && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-[9px] font-extrabold uppercase text-amber-800 dark:text-amber-200">
                            READ ONLY — MANAGED BY LEADER
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums">
                        Scope: {r.scopeType}
                        {r.roleCode ? ` (${r.roleCode})` : ''} · Mode: {r.rotationMode} · {r.weeklyOffDays} hr/mgg · Min aktif {r.minActiveStaff} · Maks off {r.maxConcurrentOff}
                      </div>
                    </div>
                    {!isInstallerRule && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setRuleForm({
                              id: r.id,
                              ruleName: r.ruleName,
                              scopeType: r.scopeType,
                              roleCode: r.roleCode || '',
                              contractorName: r.contractorName || '',
                              area: r.area || '',
                              weeklyOffDays: r.weeklyOffDays,
                              rotationMode: r.rotationMode,
                              fixedWeekdays: r.fixedWeekdays || [0],
                              minActiveStaff: r.minActiveStaff,
                              maxConcurrentOff: r.maxConcurrentOff,
                              respectNationalHolidays: r.respectNationalHolidays,
                              priority: r.priority
                            })
                          }
                          className="btn-3d-lilac px-3 py-1.5 rounded-lg font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                        {r.isActive && (
                          <button
                            type="button"
                            onClick={() => void onDeleteRule(r.id)}
                            className="btn-3d-danger p-1.5 rounded-lg cursor-pointer"
                            aria-label="Nonaktifkan aturan"
                          >
                            <Trash2 className="w-4 h-4 text-white" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* HOLIDAYS */}
      {settingsSubTab === 'holidays' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={onSaveHoliday}
            className="lg:col-span-5 rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3 text-xs"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {holidayForm.id ? 'Ubah Hari Libur' : 'Tambah Hari Libur Nasional / Cuti Bersama'}
            </h2>
            <input
              type="date"
              value={holidayForm.holidayDate}
              onChange={e => setHolidayForm(f => ({ ...f, holidayDate: e.target.value }))}
              required
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
            />
            <input
              type="text"
              placeholder="Nama Hari Libur (mis. Hari Kemerdekaan RI)"
              value={holidayForm.name}
              onChange={e => setHolidayForm(f => ({ ...f, name: e.target.value }))}
              required
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
            />
            <select
              value={holidayForm.holidayType}
              onChange={e => setHolidayForm(f => ({ ...f, holidayType: e.target.value as HolidayType }))}
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
            >
              <option value="national_holiday">Libur Nasional</option>
              <option value="joint_leave">Cuti Bersama</option>
              <option value="company_holiday">Libur Perusahaan</option>
            </select>
            <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#E9D5FF]">
              <input
                type="checkbox"
                checked={holidayForm.deductAnnualQuota}
                onChange={e => setHolidayForm(f => ({ ...f, deductAnnualQuota: e.target.checked }))}
                className="w-4 h-4 accent-[#7135B5]"
              />
              <span>Memotong kuota cuti tahunan (Cuti Bersama)</span>
            </label>
            <button
              type="submit"
              disabled={savingHoliday || schemaMissing}
              className={`btn-3d-primary ${savingHoliday ? 'mj-btn-loading' : ''} w-full px-4 py-2.5 min-h-[42px] rounded-xl font-bold cursor-pointer`}
            >
              {savingHoliday ? 'Menyimpan...' : 'Simpan Hari Libur'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Daftar Hari Libur Nasional</h2>
            <div className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
              {holidays.map(h => (
                <div key={h.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {h.name} {!h.isActive && <span className="text-rose-500">(Nonaktif)</span>}
                    </div>
                    <div className="text-slate-500 dark:text-[#CEC0E8] tabular-nums">
                      {formatIndonesianDateShort(h.holidayDate)} · {h.holidayType} ·{' '}
                      {h.deductAnnualQuota ? 'Potong Cuti' : 'Tidak Potong Cuti'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setHolidayForm({
                          id: h.id,
                          holidayDate: h.holidayDate,
                          name: h.name,
                          holidayType: h.holidayType,
                          deductAnnualQuota: h.deductAnnualQuota,
                          notes: h.notes || ''
                        })
                      }
                      className="btn-3d-lilac px-3 py-1.5 rounded-lg font-bold cursor-pointer"
                    >
                      Edit
                    </button>
                    {h.isActive && (
                      <button
                        type="button"
                        onClick={() => void onDeleteHoliday(h.id)}
                        className="btn-3d-danger p-1.5 rounded-lg cursor-pointer"
                        aria-label="Nonaktifkan libur nasional"
                      >
                        <Trash2 className="w-4 h-4 text-white" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* STATISTICS */}
      {settingsSubTab === 'statistics' && statistics && (
        <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/92 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29]">
              <div className="text-slate-500 dark:text-[#A380FE]">Total Staf</div>
              <div className="text-xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">
                {statistics.quotaSummary.staffCount}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29]">
              <div className="text-slate-500 dark:text-[#A380FE]">Cuti Terpakai</div>
              <div className="text-xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">
                {statistics.quotaSummary.totalUsedCutiDays} hari
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29]">
              <div className="text-slate-500 dark:text-[#A380FE]">Sisa Cuti Global</div>
              <div className="text-xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">
                {statistics.quotaSummary.totalRemainingCutiDays} hari
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29]">
              <div className="text-slate-500 dark:text-[#A380FE]">Pending Approval</div>
              <div className="text-xl font-bold tabular-nums mt-1 text-amber-600 dark:text-amber-300">
                {statistics.requestsByStatus.PENDING}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-[#A380FE]">
                <tr>
                  <th className="py-2 pr-3">Nama</th>
                  <th className="py-2 px-2">Role</th>
                  <th className="py-2 px-2 text-right">Libur</th>
                  <th className="py-2 px-2 text-right">Izin</th>
                  <th className="py-2 px-2 text-right">Sakit</th>
                  <th className="py-2 px-2 text-right">Cuti (Potong)</th>
                  <th className="py-2 pl-2 text-right">Sisa Cuti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {statistics.staffBreakdown.map(row => (
                  <tr key={row.userId}>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">{row.name}</td>
                    <td className="py-2 px-2 uppercase text-slate-600 dark:text-[#CEC0E8]">{row.role}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.liburDays}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.izinDays}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.sakitDays}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.cutiUsedDays}</td>
                    <td className="py-2 pl-2 text-right font-bold tabular-nums text-[#7135B5] dark:text-[#DAB9FF]">
                      {row.cutiRemainingDays}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
