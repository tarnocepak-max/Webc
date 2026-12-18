import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CalendarPlus,
  Check,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import type { User } from '../../types/index';
import type {
  LeaveGroup,
  LeaveType,
  RotationMode,
  ScheduleRuleScopeType,
  StaffLeaveScheduleRule,
  StaffNationalHoliday
} from '../../types/staffLeave';
import { formatIndonesianDateShort, resolveRuleForStaffClient } from '../../utils/staffLeaveHelpers';
import { useModalLayerInfo } from '../../hooks/useModalLayer';
import { useDialogA11y } from '../../hooks/useDialogA11y';

const WEEKDAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Min' },
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' }
];

type SettingsModalTab = 'config' | 'groups' | 'direct';

export interface StaffLeaveSettingsSavePayload {
  persistRule: boolean;
  ruleId?: string;
  ruleName: string;
  scopeType: ScheduleRuleScopeType;
  roleCode: string;
  contractorName: string;
  area: string;
  priority: number;
}

interface StaffLeaveSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isSuperAdmin: boolean;
  isLeader: boolean;
  currentUser: User;
  contractorsList: string[];
  areasList: string[];
  filterContractor: string;
  filterArea: string;
  onChangeFilterContractor: (val: string) => void;
  onChangeFilterArea: (val: string) => void;

  // Auto-generate configuration state
  autoStartDate: string;
  setAutoStartDate: (val: string) => void;
  autoEndDate: string;
  setAutoEndDate: (val: string) => void;
  autoRoleFilter: string;
  setAutoRoleFilter: (val: string) => void;
  autoRotationMode: RotationMode;
  setAutoRotationMode: (val: RotationMode) => void;
  autoWeeklyOffDays: number;
  setAutoWeeklyOffDays: (val: number) => void;
  autoFixedWeekdays: number[];
  setAutoFixedWeekdays: React.Dispatch<React.SetStateAction<number[]>>;
  autoMinActive: number;
  setAutoMinActive: (val: number) => void;
  autoMaxOff: number;
  setAutoMaxOff: (val: number) => void;
  autoRespectHolidays: boolean;
  setAutoRespectHolidays: (val: boolean) => void;
  autoSelectedUserIds: string[];
  setAutoSelectedUserIds: React.Dispatch<React.SetStateAction<string[]>>;
  selectedRuleId: string;
  setSelectedRuleId: (val: string) => void;

  // Existing rules, holidays & staff
  rules: StaffLeaveScheduleRule[];
  holidays: StaffNationalHoliday[];
  manageableStaff: User[];
  availableAutoRoleOptions?: Array<{ code: string; label: string }>;

  // Save handler & optional immediate Preview trigger
  savingConfig: boolean;
  onSaveConfig: (meta: StaffLeaveSettingsSavePayload) => Promise<void>;
  onTriggerPreviewFromModal?: () => Promise<void>;
  previewing?: boolean;

  // G1-G4 group update (reuses updateLeaveRoster)
  updatingGroupUserId: string | null;
  onUpdateStaffGroup: (userId: string, group: LeaveGroup | null) => Promise<void>;

  // Direct schedule form (reuses createDirectSchedule)
  directUserId: string;
  setDirectUserId: (val: string) => void;
  directLeaveType: LeaveType;
  setDirectLeaveType: (val: LeaveType) => void;
  directStartDate: string;
  setDirectStartDate: (val: string) => void;
  directEndDate: string;
  setDirectEndDate: (val: string) => void;
  directReason: string;
  setDirectReason: (val: string) => void;
  directSubmitting: boolean;
  onSubmitDirectSchedule: (e: React.FormEvent) => Promise<void>;

  schemaMissing: boolean;
}

export const StaffLeaveSettingsModal: React.FC<StaffLeaveSettingsModalProps> = ({
  isOpen,
  onClose,
  isSuperAdmin,
  isLeader,
  currentUser,
  contractorsList,
  areasList,
  filterContractor,
  filterArea,
  onChangeFilterContractor,
  onChangeFilterArea,
  autoStartDate,
  setAutoStartDate,
  autoEndDate,
  setAutoEndDate,
  autoRoleFilter,
  setAutoRoleFilter,
  autoRotationMode,
  setAutoRotationMode,
  autoWeeklyOffDays,
  setAutoWeeklyOffDays,
  autoFixedWeekdays,
  setAutoFixedWeekdays,
  autoMinActive,
  setAutoMinActive,
  autoMaxOff,
  setAutoMaxOff,
  autoRespectHolidays,
  setAutoRespectHolidays,
  autoSelectedUserIds,
  setAutoSelectedUserIds,
  selectedRuleId,
  setSelectedRuleId,
  rules,
  holidays,
  manageableStaff,
  availableAutoRoleOptions,
  savingConfig,
  onSaveConfig,
  onTriggerPreviewFromModal,
  previewing = false,
  updatingGroupUserId,
  onUpdateStaffGroup,
  directUserId,
  setDirectUserId,
  directLeaveType,
  setDirectLeaveType,
  directStartDate,
  setDirectStartDate,
  directEndDate,
  setDirectEndDate,
  directReason,
  setDirectReason,
  directSubmitting,
  onSubmitDirectSchedule,
  schemaMissing
}) => {
  const [modalTab, setModalTab] = useState<SettingsModalTab>('config');
  const [staffSearch, setStaffSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | 'UNGROUPED' | '1' | '2' | '3' | '4'>('ALL');
  const [persistRule, setPersistRule] = useState<boolean>(isSuperAdmin);
  const [ruleName, setRuleName] = useState<string>('');
  const [ruleScopeType, setRuleScopeType] = useState<ScheduleRuleScopeType>('global');
  const [rulePriority, setRulePriority] = useState<number>(100);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const isBusy = savingConfig || previewing || directSubmitting || Boolean(updatingGroupUserId);
  const { zIndex: modalZ, layerId } = useModalLayerInfo(isOpen, { tier: 'modal', lockScroll: true });

  useDialogA11y({
    isOpen,
    containerRef: dialogRef,
    onClose,
    canClose: !isBusy,
    layerId,
    trapFocus: true,
    restoreFocus: true
  });

  const activeRules = useMemo(
    () =>
      (rules || []).filter(r => {
        if (!r.isActive) return false;
        if (isSuperAdmin && String(r.roleCode || '').toLowerCase() === 'installer') return false;
        return true;
      }),
    [rules, isSuperAdmin]
  );

  const resolvedActiveRule = useMemo(() => {
    if (selectedRuleId) {
      const found = activeRules.find(r => r.id === selectedRuleId);
      if (found) return found;
    }
    return resolveRuleForStaffClient(activeRules, {
      role: autoRoleFilter || (isLeader ? 'installer' : 'dispatch'),
      contractor: (isSuperAdmin ? filterContractor : currentUser.contractor) || null,
      area: (isSuperAdmin ? filterArea : currentUser.area) || null
    });
  }, [selectedRuleId, activeRules, autoRoleFilter, isSuperAdmin, isLeader, filterContractor, filterArea, currentUser]);

  useEffect(() => {
    if (!isOpen) return;
    if (resolvedActiveRule && resolvedActiveRule.id !== 'default-global') {
      setRuleName(resolvedActiveRule.ruleName);
      setRuleScopeType(resolvedActiveRule.scopeType);
      setRulePriority(resolvedActiveRule.priority ?? 100);
    } else {
      const scopeLabel = [filterContractor, filterArea].filter(Boolean).join(' · ') || 'Global';
      setRuleName(`Aturan Jadwal ${scopeLabel}`);
      setRuleScopeType(
        filterContractor && filterArea
          ? 'contractor_area'
          : filterContractor
          ? 'contractor'
          : 'global'
      );
      setRulePriority(100);
    }
  }, [isOpen, resolvedActiveRule, filterContractor, filterArea]);

  const handlePickRule = (ruleId: string) => {
    setSelectedRuleId(ruleId);
    if (!ruleId) return;
    const found = activeRules.find(r => r.id === ruleId);
    if (!found) return;
    setAutoRotationMode(found.rotationMode);
    setAutoWeeklyOffDays(found.weeklyOffDays);
    setAutoFixedWeekdays(
      Array.isArray(found.fixedWeekdays) && found.fixedWeekdays.length > 0 ? found.fixedWeekdays : [0]
    );
    setAutoMinActive(found.minActiveStaff);
    setAutoMaxOff(found.maxConcurrentOff);
    setAutoRespectHolidays(found.respectNationalHolidays);
    setRuleName(found.ruleName);
    setRuleScopeType(found.scopeType);
    setRulePriority(found.priority ?? 100);
  };

  const filteredStaffForPicker = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    return manageableStaff.filter(u => {
      const grp = u.leaveGroup ? String(u.leaveGroup) : 'UNGROUPED';
      if (groupFilter !== 'ALL' && grp !== groupFilter) return false;
      if (q) {
        const hay = `${u.name} ${u.username || ''} ${u.contractor || ''} ${u.area || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [manageableStaff, groupFilter, staffSearch]);

  const holidaysInPeriod = useMemo(() => {
    return (holidays || []).filter(
      h => h.isActive && (!autoStartDate || h.holidayDate >= autoStartDate) && (!autoEndDate || h.holidayDate <= autoEndDate)
    );
  }, [holidays, autoStartDate, autoEndDate]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isAllMode = autoSelectedUserIds.length === 0;
  const effectiveSelectedCount = isAllMode ? manageableStaff.length : autoSelectedUserIds.length;

  const toggleUserSelection = (userId: string) => {
    if (isAllMode) {
      // Unchecking a single staff from "Semua Staff" selects everyone else explicitly
      setAutoSelectedUserIds(manageableStaff.map(u => u.id).filter(id => id !== userId));
      return;
    }
    setAutoSelectedUserIds(prev => {
      const next = prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId];
      return next.length === manageableStaff.length ? [] : next;
    });
  };

  const selectGroupStaffForAuto = (grp: 'ALL' | 'UNGROUPED' | '1' | '2' | '3' | '4') => {
    setGroupFilter(grp);
    if (grp === 'ALL') {
      setAutoSelectedUserIds([]);
      return;
    }
    const matchingIds = manageableStaff
      .filter(u => (grp === 'UNGROUPED' ? !u.leaveGroup : String(u.leaveGroup) === grp))
      .map(u => u.id);
    setAutoSelectedUserIds(matchingIds);
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveConfig({
      persistRule: isSuperAdmin && persistRule,
      ruleId: selectedRuleId || (resolvedActiveRule.id !== 'default-global' ? resolvedActiveRule.id : undefined),
      ruleName: ruleName.trim() || 'Aturan Jadwal Staff',
      scopeType: ruleScopeType,
      roleCode: autoRoleFilter || '',
      contractorName: filterContractor || '',
      area: filterArea || '',
      priority: Number(rulePriority) || 100
    });
  };

  const roleSelectOptions = availableAutoRoleOptions && availableAutoRoleOptions.length > 0
    ? availableAutoRoleOptions
    : isSuperAdmin
    ? [
        { code: 'leader', label: 'LEADER' },
        { code: 'dispatch', label: 'DISPATCH' },
        { code: 'super_admin', label: 'SUPER ADMIN' }
      ]
    : [{ code: 'installer', label: 'INSTALLER' }];

  return createPortal(
    <div
      style={{ zIndex: modalZ }}
      onClick={() => {
        if (!isBusy) onClose();
      }}
      className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-leave-settings-title"
    >
      <div
        ref={dialogRef}
        onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-3xl max-h-[92dvh] mj-dialog-max-92 flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2
              id="staff-leave-settings-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <Settings2 className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF]" />
              <span>Pengaturan Libur Staff</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5">
              Kelola aturan jadwal, pembagian tim &amp; grup G1–G4, serta periode penerapan sebelum Preview &amp; Publish.
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              if (!isBusy) onClose();
            }}
            className="btn-3d-icon min-h-[38px] min-w-[38px] rounded-xl cursor-pointer flex items-center justify-center shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label="Tutup Pengaturan Libur Staff"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-Navigation inside Modal */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-slate-100 dark:border-white/10 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5EEFF]/90 dark:bg-[#160D29] overflow-x-auto">
            <button
              type="button"
              onClick={() => setModalTab('config')}
              className={`px-3 py-2 min-h-[36px] rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                modalTab === 'config'
                  ? 'bg-white dark:bg-[#2B194D] text-[#7135B5] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#DAB9FF] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Jadwal Otomatis (3 Langkah)
            </button>
            <button
              type="button"
              onClick={() => setModalTab('groups')}
              className={`px-3 py-2 min-h-[36px] rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                modalTab === 'groups'
                  ? 'bg-white dark:bg-[#2B194D] text-[#7135B5] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#DAB9FF] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Rotasi Grup G1–G4 ({manageableStaff.length})
            </button>
            <button
              type="button"
              onClick={() => setModalTab('direct')}
              className={`px-3 py-2 min-h-[36px] rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                modalTab === 'direct'
                  ? 'bg-white dark:bg-[#2B194D] text-[#7135B5] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#DAB9FF] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Atur Jadwal Langsung
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5 text-xs">
          {modalTab === 'config' && (
            <form id="staff-leave-config-form" onSubmit={handleSaveSubmit} className="space-y-5">
              {/* KELOMPOK 1: ATURAN JADWAL */}
              <div className="p-4 rounded-2xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/80 dark:border-white/10 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="font-extrabold text-slate-900 dark:text-white">
                    1. Aturan Jadwal
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-[#A380FE]">
                    Preset aktif: {resolvedActiveRule.ruleName}
                  </span>
                </div>

                {activeRules.length > 0 && (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Template Aturan Terdaftar
                    </label>
                    <select
                      value={selectedRuleId}
                      onChange={e => handlePickRule(e.target.value)}
                      className="w-full px-3 py-2.5 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                    >
                      <option value="">Otomatis Sesuai Scope ({resolvedActiveRule.ruleName})</option>
                      {activeRules.map(r => (
                        <option key={r.id} value={r.id}>
                          {r.ruleName} ({r.scopeType} · {r.rotationMode} · Min aktif {r.minActiveStaff} · Maks off {r.maxConcurrentOff})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Mode (Fixed / Rotating)
                    </label>
                    <select
                      value={autoRotationMode}
                      onChange={e => setAutoRotationMode(e.target.value as RotationMode)}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                    >
                      <option value="rotating">Rotating (Giliran)</option>
                      <option value="fixed">Fixed (Hari Tetap)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Hari OFF / Minggu
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      value={autoWeeklyOffDays}
                      onChange={e => setAutoWeeklyOffDays(Number(e.target.value))}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Minimum Staf Aktif
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={autoMinActive}
                      onChange={e => setAutoMinActive(Number(e.target.value))}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Maks Libur Bersamaan
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={autoMaxOff}
                      onChange={e => setAutoMaxOff(Number(e.target.value))}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                </div>

                {autoRotationMode === 'fixed' && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <span className="font-semibold text-slate-700 dark:text-[#E9D5FF] mr-1">
                      Hari OFF Tetap:
                    </span>
                    {WEEKDAY_OPTIONS.map(wd => {
                      const checked = autoFixedWeekdays.includes(wd.value);
                      return (
                        <button
                          key={wd.value}
                          type="button"
                          onClick={() =>
                            setAutoFixedWeekdays(prev =>
                              checked ? prev.filter(x => x !== wd.value) : [...prev, wd.value]
                            )
                          }
                          className={`px-2.5 py-1.5 min-h-[34px] rounded-lg border cursor-pointer font-semibold ${
                            checked
                              ? 'bg-[#7135B5] text-white border-[#7135B5]'
                              : 'bg-white dark:bg-[#1E1238] border-slate-200 dark:border-white/15 text-slate-700 dark:text-[#CEC0E8]'
                          }`}
                        >
                          {wd.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-800 dark:text-white pt-1">
                  <input
                    type="checkbox"
                    checked={autoRespectHolidays}
                    onChange={e => setAutoRespectHolidays(e.target.checked)}
                    className="w-4 h-4 accent-[#7135B5]"
                  />
                  <span>Lewati Hari Libur Nasional saat simulasi &amp; pembuatan jadwal</span>
                </label>
                {holidaysInPeriod.length > 0 && (
                  <div className="text-[11px] text-[#BA1A1A] dark:text-rose-200 pl-6">
                    Libur nasional dalam periode ({holidaysInPeriod.length}):{' '}
                    {holidaysInPeriod.map(h => `${formatIndonesianDateShort(h.holidayDate)} (${h.name})`).join(', ')}
                  </div>
                )}

                {isSuperAdmin && (
                  <div className="pt-2 border-t border-[#DAB9FF]/50 dark:border-white/10 space-y-2.5">
                    <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-900 dark:text-white">
                      <input
                        type="checkbox"
                        checked={persistRule}
                        onChange={e => setPersistRule(e.target.checked)}
                        className="w-4 h-4 accent-[#7135B5]"
                      />
                      <span>Simpan perubahan aturan ke Database Aturan Jadwal (staff_leave_schedule_rules)</span>
                    </label>
                    {persistRule && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-slate-500 dark:text-[#A380FE] mb-1">
                            Nama Aturan
                          </label>
                          <input
                            type="text"
                            value={ruleName}
                            onChange={e => setRuleName(e.target.value)}
                            placeholder="Nama Aturan Jadwal"
                            className="w-full px-3 py-2 min-h-[38px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 dark:text-[#A380FE] mb-1">
                            Scope Aturan
                          </label>
                          <select
                            value={ruleScopeType}
                            onChange={e => setRuleScopeType(e.target.value as ScheduleRuleScopeType)}
                            className="w-full px-3 py-2 min-h-[38px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                          >
                            <option value="global">Global</option>
                            <option value="role">Per Role</option>
                            <option value="contractor">Per Contractor</option>
                            <option value="contractor_area">Contractor + Area</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* KELOMPOK 2: PEMBAGIAN TIM */}
              <div className="p-4 rounded-2xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/80 dark:border-white/10 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#7135B5] dark:text-[#DAB9FF]" />
                    <span>2. Pembagian Tim ({effectiveSelectedCount}/{manageableStaff.length} teknisi/staf dipilih)</span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {(['ALL', '1', '2', '3', '4', 'UNGROUPED'] as const).map(g => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => selectGroupStaffForAuto(g)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                          groupFilter === g
                            ? 'bg-[#7135B5] text-white border-[#7135B5]'
                            : 'bg-white dark:bg-[#1E1238] border-slate-200 dark:border-white/15 text-slate-700 dark:text-[#CEC0E8]'
                        }`}
                      >
                        {g === 'ALL' ? 'Semua' : g === 'UNGROUPED' ? 'Tanpa Grup' : `G${g}`}
                      </button>
                    ))}
                  </div>
                </div>

                {isSuperAdmin ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                        Kontraktor
                      </label>
                      <select
                        value={filterContractor}
                        onChange={e => onChangeFilterContractor(e.target.value)}
                        className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                      >
                        <option value="">Semua Kontraktor</option>
                        {contractorsList.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                        Area
                      </label>
                      <select
                        value={filterArea}
                        onChange={e => onChangeFilterArea(e.target.value)}
                        className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                      >
                        <option value="">Semua Area</option>
                        {areasList.map(a => (
                          <option key={a} value={a}>{a}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                        Role Non-Installer
                      </label>
                      <select
                        value={autoRoleFilter}
                        onChange={e => setAutoRoleFilter(e.target.value)}
                        className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                      >
                        <option value="">Semua Role Non-Installer</option>
                        {roleSelectOptions.map(opt => (
                          <option key={opt.code} value={opt.code}>{opt.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-[#CEC0E8]">
                    Cakupan Leader: <strong>{currentUser.contractor || '-'}</strong>
                    {currentUser.area ? ` · Area ${currentUser.area}` : ''} · Role Target: <strong>Installer</strong>
                  </div>
                )}

                <input
                  type="text"
                  value={staffSearch}
                  onChange={e => setStaffSearch(e.target.value)}
                  placeholder="Cari nama, area, atau grup teknisi/staf..."
                  className="w-full px-3 py-2 min-h-[38px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                />

                <div className="max-h-40 overflow-y-auto rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 divide-y divide-slate-100 dark:divide-white/10">
                  {filteredStaffForPicker.length === 0 ? (
                    <div className="p-3 text-center text-slate-500 dark:text-[#A380FE]">
                      Tidak ada staf/teknisi yang sesuai filter.
                    </div>
                  ) : (
                    filteredStaffForPicker.map(u => {
                      const isChecked = isAllMode || autoSelectedUserIds.includes(u.id);
                      return (
                        <label
                          key={u.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/[0.03] cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleUserSelection(u.id)}
                              className="w-4 h-4 accent-[#7135B5] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white truncate">{u.name}</div>
                              <div className="text-[11px] text-slate-500 dark:text-[#A380FE] truncate">
                                {[u.contractor, u.area, u.role].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                          </div>
                          <span className="text-[11px] font-bold text-[#7135B5] dark:text-[#DAB9FF] shrink-0">
                            {u.leaveGroup ? `G${u.leaveGroup}` : 'Tanpa Grup'}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                {!isAllMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoSelectedUserIds([]);
                      setGroupFilter('ALL');
                    }}
                    className="text-[11px] font-semibold text-[#7135B5] dark:text-[#DAB9FF] hover:underline cursor-pointer"
                  >
                    Reset ke Semua Staff ({manageableStaff.length})
                  </button>
                )}
              </div>

              {/* KELOMPOK 3: PENERAPAN JADWAL */}
              <div className="p-4 rounded-2xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/80 dark:border-white/10 space-y-3">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#7135B5] dark:text-[#DAB9FF]" />
                  <span>3. Penerapan Jadwal (Periode, Preview &amp; Validasi Konflik)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Periode Dari Tanggal
                    </label>
                    <input
                      type="date"
                      value={autoStartDate}
                      onChange={e => {
                        setAutoStartDate(e.target.value);
                        if (e.target.value > autoEndDate) setAutoEndDate(e.target.value);
                      }}
                      required
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Periode Sampai Tanggal
                    </label>
                    <input
                      type="date"
                      value={autoEndDate}
                      min={autoStartDate}
                      onChange={e => setAutoEndDate(e.target.value)}
                      required
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#CEC0E8] leading-relaxed">
                  Jadwal tidak dipublikasikan otomatis. Klik <strong>Preview &amp; Validasi Konflik</strong> untuk memeriksa dampak coverage sebelum publish.
                </p>
              </div>

              {isLeader && (
                <div className="p-3 rounded-xl bg-[#F5EEFF] dark:bg-[#7135B5]/20 border border-[#DAB9FF] dark:border-[#A380FE]/30 text-[11px] text-[#7135B5] dark:text-[#DAB9FF] flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Konfigurasi berlaku untuk simulasi jadwal tim Installer pada cakupan Anda. Aturan global role lain tetap dikelola oleh Superadmin.
                  </span>
                </div>
              )}
            </form>
          )}

          {modalTab === 'groups' && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10 text-slate-600 dark:text-[#CEC0E8]">
                Atur penempatan rotasi siklus 8 hari (<strong>G1–G4</strong>, 2 hari libur berurutan per grup, acuan 1 Des 2026 = G3). Perubahan grup langsung tersimpan ke profil staff.
              </div>

              <div className="divide-y divide-slate-100 dark:divide-white/10 rounded-xl border border-slate-200 dark:border-white/15">
                {manageableStaff.map(u => {
                  const currentGrp = (u.leaveGroup as LeaveGroup | null | undefined) ?? null;
                  const isBusy = updatingGroupUserId === u.id;
                  return (
                    <div key={u.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">{u.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#A380FE] truncate">
                          {[u.contractor, u.area, u.role].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {([1, 2, 3, 4] as const).map(g => {
                          const active = currentGrp === g;
                          return (
                            <button
                              key={g}
                              type="button"
                              disabled={isBusy || schemaMissing}
                              onClick={() => void onUpdateStaffGroup(u.id, g)}
                              className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                                active
                                  ? 'btn-3d-primary'
                                  : 'btn-3d-lilac'
                              }`}
                            >
                              G{g}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          disabled={isBusy || schemaMissing || currentGrp === null}
                          onClick={() => void onUpdateStaffGroup(u.id, null)}
                          className="btn-3d-secondary px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                        >
                          Kosongkan
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {modalTab === 'direct' && (
            <form onSubmit={onSubmitDirectSchedule} className="space-y-3.5">
              <div className="p-3 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10 text-slate-600 dark:text-[#CEC0E8] flex items-center gap-2">
                <CalendarPlus className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" />
                <span>Tetapkan jadwal LIBUR, IZIN, CUTI, atau SAKIT secara langsung untuk satu staf pada rentang tanggal tertentu.</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                    Pilih Staf ({manageableStaff.length} tersedia)
                  </label>
                  <select
                    value={directUserId}
                    onChange={e => setDirectUserId(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                  >
                    <option value="">-- Pilih Staf --</option>
                    {manageableStaff.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.role}) {u.contractor ? `- ${u.contractor}` : ''} {u.area ? `/ ${u.area}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                    Jenis Jadwal
                  </label>
                  <select
                    value={directLeaveType}
                    onChange={e => setDirectLeaveType(e.target.value as LeaveType)}
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                  >
                    <option value="LIBUR">LIBUR (Non-Kuota)</option>
                    <option value="IZIN">IZIN (Non-Kuota)</option>
                    <option value="CUTI">CUTI (Potong Kuota)</option>
                    <option value="SAKIT">SAKIT (Non-Kuota)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">Mulai</label>
                  <input
                    type="date"
                    value={directStartDate}
                    onChange={e => {
                      setDirectStartDate(e.target.value);
                      if (e.target.value > directEndDate) setDirectEndDate(e.target.value);
                    }}
                    required
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">Selesai</label>
                  <input
                    type="date"
                    value={directEndDate}
                    min={directStartDate}
                    onChange={e => setDirectEndDate(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">Catatan / Alasan</label>
                <textarea
                  rows={2}
                  value={directReason}
                  onChange={e => setDirectReason(e.target.value)}
                  required
                  minLength={3}
                  placeholder="Alasan penjadwalan langsung..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={directSubmitting || schemaMissing}
                className={`btn-3d-primary ${directSubmitting ? 'mj-btn-loading' : ''} w-full flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl font-bold cursor-pointer`}
              >
                <Check className="w-4 h-4 text-white" />
                <span>{directSubmitting ? 'Menyimpan...' : 'Tetapkan Jadwal Langsung'}</span>
              </button>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-white/10 bg-[#FDF7FF]/80 dark:bg-[#160D29]/80 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              if (!isBusy) onClose();
            }}
            className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Tutup
          </button>
          {modalTab === 'config' && (
            <>
              {onTriggerPreviewFromModal && (
                <button
                  type="button"
                  disabled={previewing || savingConfig || schemaMissing}
                  onClick={() => void onTriggerPreviewFromModal()}
                  className={`btn-3d-lilac ${previewing ? 'mj-btn-loading' : ''} flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap`}
                >
                  <Sparkles className={`w-3.5 h-3.5 ${previewing ? 'animate-spin' : ''}`} />
                  <span>{previewing ? 'Mensimulasikan...' : 'Preview & Validasi Konflik'}</span>
                </button>
              )}
              <button
                type="submit"
                form="staff-leave-config-form"
                disabled={savingConfig || schemaMissing}
                className={`btn-3d-primary ${savingConfig ? 'mj-btn-loading' : ''} flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap`}
              >
                <Save className="w-3.5 h-3.5 text-white" />
                <span>{savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
