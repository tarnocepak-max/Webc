import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import {
  approveLeaveRequest,
  autoPreviewSchedules,
  autoPublishSchedules,
  cancelLeaveRequest,
  createDirectSchedule,
  createNationalHoliday,
  createScheduleRule,
  deleteNationalHoliday,
  deleteScheduleRule,
  getLeavePolicies,
  getLeaveQuotas,
  getLeaveRequests,
  getLeaveRoster,
  getLeaveStatistics,
  getNationalHolidays,
  getScheduleRules,
  getWorkSchedules,
  rejectLeaveRequest,
  StaffLeaveApiError,
  updateLeavePolicy,
  updateLeaveQuota,
  updateLeaveRoster,
  updateNationalHoliday,
  updateScheduleRule
} from '../../services/staffLeaveClient';
import {
  buildMonthlyScheduleCalendarGrid,
  computeCoverageAlerts,
  getStaffRoleBadgeMeta,
  getTodayWibDateClient
} from '../../utils/staffLeaveHelpers';
import { isContractorScopeMatchClient, isScopeStringMatch } from '../../services/assignmentClientHelpers';
import type {
  AutoSchedulePreviewResponse,
  LeaveGroup,
  LeaveRequestStatus,
  LeaveRosterResponse,
  LeaveType,
  RotationMode,
  StaffLeaveQuotaRow,
  StaffLeaveRequest,
  StaffLeaveRolePolicy,
  StaffLeaveScheduleRule,
  StaffLeaveStatisticsResponse,
  StaffNationalHoliday,
  StaffWorkSchedule
} from '../../types/staffLeave';

import { LeaveRosterTab } from './LeaveRosterTab';
import { ScheduleHeader, type WorkspaceTab } from './ScheduleHeader';
import { ScheduleKpiSummary } from './ScheduleKpiSummary';
import { LeaveApprovalPanel } from './LeaveApprovalPanel';
import { ScheduleCalendarPanel } from './ScheduleCalendarPanel';
import {
  ScheduleSettingsPanel,
  type HolidayFormState,
  type RuleFormState,
  type SettingsSubTab
} from './ScheduleSettingsPanel';
import { StaffLeaveSettingsModal, type StaffLeaveSettingsSavePayload } from './StaffLeaveSettingsModal';
import { AutoSchedulePreviewModal } from './AutoSchedulePreviewModal';

interface StaffLeaveScheduleViewProps {
  onOpenMyProfileLeave?: () => void;
}

export const StaffLeaveScheduleView: React.FC<StaffLeaveScheduleViewProps> = ({
  onOpenMyProfileLeave
}) => {
  const { currentUser, users, contractorsList, areasList, todayWIB, refreshDatabaseData } = useApp();
  const { toast } = useToast();

  const role = String(currentUser?.role || '').toLowerCase();
  const isSuperAdmin = role === 'super_admin';
  const isLeader = role === 'leader';
  const isDispatch = role === 'dispatch';

  const todayDate = useMemo(() => todayWIB || getTodayWibDateClient(), [todayWIB]);
  const todayMonth = useMemo(() => todayDate.slice(0, 7), [todayDate]);
  const [yearMonth, setYearMonth] = useState(() => (todayWIB || getTodayWibDateClient()).slice(0, 7));

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('roster');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('rules');
  const [rosterRefreshSignal, setRosterRefreshSignal] = useState<number>(0);

  // Filters (Superadmin & Leader)
  const [filterContractor, setFilterContractor] = useState<string>('');
  const [filterArea, setFilterArea] = useState<string>('');
  const [filterRequestStatus, setFilterRequestStatus] = useState<LeaveRequestStatus | 'ALL'>('PENDING');

  // Shared core states
  const [loading, setLoading] = useState(false);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [requests, setRequests] = useState<StaffLeaveRequest[]>([]);
  const [schedules, setSchedules] = useState<StaffWorkSchedule[]>([]);
  const [holidays, setHolidays] = useState<StaffNationalHoliday[]>([]);
  const [rules, setRules] = useState<StaffLeaveScheduleRule[]>([]);
  const [policies, setPolicies] = useState<StaffLeaveRolePolicy[]>([]);
  const [quotas, setQuotas] = useState<StaffLeaveQuotaRow[]>([]);
  const [statistics, setStatistics] = useState<StaffLeaveStatisticsResponse | null>(null);

  // Authoritative today roster for real KPI figures (independent of viewed month)
  const [todayRoster, setTodayRoster] = useState<LeaveRosterResponse | null>(null);
  const [todayRosterLoading, setTodayRosterLoading] = useState<boolean>(false);

  // Monitoring staff list for Calendar & Coverage
  const coverageStaff = useMemo(() => {
    const activeUsers = (users || []).filter(u => u && u.active !== false && !u.isDeleted && !u.isArchived);
    if (isSuperAdmin) {
      return activeUsers
        .filter(u => {
          if (filterContractor && !isContractorScopeMatchClient(undefined, filterContractor, u.contractorId, u.contractor)) {
            return false;
          }
          if (filterArea && !isScopeStringMatch(filterArea, u.area)) return false;
          return true;
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'id-ID'));
    }
    if (isLeader) {
      const hasLeaderContractor = Boolean(String(currentUser?.contractorId || currentUser?.contractor || '').trim());
      const hasLeaderArea = Boolean(String(currentUser?.area || '').trim());
      if (!hasLeaderContractor || !hasLeaderArea) {
        return [];
      }
      return activeUsers
        .filter(u => {
          if (String(u.role || '').toLowerCase() !== 'installer') return false;
          if (!isContractorScopeMatchClient(currentUser.contractorId, currentUser.contractor, u.contractorId, u.contractor)) {
            return false;
          }
          if (!u.area || !isScopeStringMatch(currentUser.area, u.area)) {
            return false;
          }
          return true;
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'id-ID'));
    }
    return activeUsers.filter(u => u.id === currentUser?.id);
  }, [users, isSuperAdmin, isLeader, filterContractor, filterArea, currentUser]);

  // Scoped manageable staff list (Superadmin manages non-Installer ONLY; Leader manages scoped Installer ONLY)
  const manageableStaff = useMemo(() => {
    if (isSuperAdmin) {
      return coverageStaff.filter(u => String(u.role || '').toLowerCase() !== 'installer');
    }
    return coverageStaff;
  }, [coverageStaff, isSuperAdmin]);

  const availableAutoRoleOptions = useMemo(() => {
    const baseRoles = isSuperAdmin ? ['leader', 'dispatch', 'super_admin'] : ['installer'];
    const roleSet = new Set<string>(baseRoles);
    if (isSuperAdmin) {
      for (const u of users || []) {
        if (u && u.active !== false && !u.isDeleted && !u.isArchived && u.role) {
          const r = String(u.role).trim().toLowerCase();
          if (r && r !== 'installer') roleSet.add(r);
        }
      }
    }
    return Array.from(roleSet).map(code => getStaffRoleBadgeMeta(code));
  }, [users, isSuperAdmin]);

  const monthRange = useMemo(() => {
    const [y, m] = yearMonth.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      dateFrom: `${yearMonth}-01`,
      dateTo: `${yearMonth}-${String(lastDay).padStart(2, '0')}`,
      year: y
    };
  }, [yearMonth]);

  const loadTodayKpiRoster = useCallback(async () => {
    setTodayRosterLoading(true);
    try {
      const res = await getLeaveRoster({
        month: todayMonth,
        contractor: isSuperAdmin && filterContractor ? filterContractor : undefined,
        area: isSuperAdmin && filterArea ? filterArea : undefined,
        selfOnly: isDispatch && !isSuperAdmin && !isLeader
      });
      setTodayRoster(res);
    } catch {
      // Keep prior state or allow main workspace error banner to surface schema issues
    } finally {
      setTodayRosterLoading(false);
    }
  }, [todayMonth, isSuperAdmin, isLeader, isDispatch, filterContractor, filterArea]);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setSchemaMissing(false);
    try {
      const commonFilters = {
        contractor: isSuperAdmin && filterContractor ? filterContractor : undefined,
        area: isSuperAdmin && filterArea ? filterArea : undefined
      };
      const [reqsData, schedData, rulesData, holData] = await Promise.all([
        getLeaveRequests({
          ...commonFilters,
          userId: isDispatch ? currentUser.id : undefined,
          limit: 300
        }),
        getWorkSchedules({
          ...commonFilters,
          userId: isDispatch ? currentUser.id : undefined,
          dateFrom: monthRange.dateFrom,
          dateTo: monthRange.dateTo
        }),
        getScheduleRules(isSuperAdmin),
        getNationalHolidays({ includeInactive: isSuperAdmin })
      ]);

      setRequests(reqsData);
      setSchedules(schedData.schedules || []);
      setHolidays(holData || schedData.holidays || []);
      setRules(rulesData || []);

      if (isSuperAdmin) {
        const [polData, quotaData, statsData] = await Promise.all([
          getLeavePolicies(),
          getLeaveQuotas({
            year: monthRange.year,
            contractor: filterContractor || undefined,
            area: filterArea || undefined
          }),
          getLeaveStatistics({
            year: monthRange.year,
            contractor: filterContractor || undefined,
            area: filterArea || undefined
          })
        ]);
        setPolicies(polData);
        setQuotas(quotaData);
        setStatistics(statsData);
      } else if (isLeader) {
        try {
          const quotaData = await getLeaveQuotas({ year: monthRange.year });
          setQuotas(quotaData);
        } catch {
          // Non-blocking for leader quota lookup in approval drawer
        }
      }
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      setLoadError(err?.message || 'Gagal memuat data jadwal.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, isLeader, isDispatch, currentUser?.id, filterContractor, filterArea, monthRange]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    void loadTodayKpiRoster();
  }, [loadTodayKpiRoster, rosterRefreshSignal]);

  // ---------------------------------------------------------------------------
  // ACTIONS: APPROVE / REJECT / CANCEL REQUESTS
  // ---------------------------------------------------------------------------
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  const handleApprove = async (reqItem: StaffLeaveRequest) => {
    setBusyRequestId(reqItem.id);
    try {
      await approveLeaveRequest(reqItem.id);
      toast.success(`Pengajuan ${reqItem.leaveType} milik ${reqItem.userNameSnapshot} disetujui.`, 'Disetujui');
      setRosterRefreshSignal(s => s + 1);
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyetujui pengajuan.', 'Gagal');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleReject = async (reqItem: StaffLeaveRequest, reason: string): Promise<boolean> => {
    setBusyRequestId(reqItem.id);
    try {
      await rejectLeaveRequest(reqItem.id, reason);
      toast.success(`Pengajuan milik ${reqItem.userNameSnapshot} telah ditolak.`, 'Ditolak');
      await loadWorkspaceData();
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menolak pengajuan.', 'Gagal');
      return false;
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleCancelApprovedOrPending = async (reqItem: StaffLeaveRequest) => {
    setBusyRequestId(reqItem.id);
    try {
      const res = await cancelLeaveRequest(reqItem.id, `Dibatalkan oleh ${currentUser.name}`);
      const restored = res.restoredAutoScheduleCount || 0;
      toast.success(
        restored > 0
          ? `Jadwal dibatalkan dan ${restored} jadwal libur otomatis sebelumnya dipulihkan.`
          : 'Pengajuan/jadwal berhasil dibatalkan.',
        'Dibatalkan'
      );
      setRosterRefreshSignal(s => s + 1);
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal membatalkan jadwal.', 'Gagal');
    } finally {
      setBusyRequestId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // CALENDAR & COVERAGE
  // ---------------------------------------------------------------------------
  const calendarCells = useMemo(() => buildMonthlyScheduleCalendarGrid(yearMonth), [yearMonth]);
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(todayDate);

  const schedulesByDate = useMemo(() => {
    const map = new Map<string, StaffWorkSchedule[]>();
    for (const s of schedules || []) {
      if (s.status !== 'APPROVED') continue;
      const arr = map.get(s.scheduleDate) || [];
      arr.push(s);
      map.set(s.scheduleDate, arr);
    }
    return map;
  }, [schedules]);

  const holidaysByDate = useMemo(() => {
    const map = new Map<string, StaffNationalHoliday>();
    for (const h of holidays || []) {
      if (h.isActive) map.set(h.holidayDate, h);
    }
    return map;
  }, [holidays]);

  const userNameMap = useMemo(() => {
    const map = new Map<string, { name: string; role: string }>();
    for (const u of users || []) map.set(u.id, { name: u.name, role: u.role });
    return map;
  }, [users]);

  const coverageAlerts = useMemo(
    () =>
      computeCoverageAlerts({
        yearMonth,
        schedules,
        staffList: coverageStaff,
        rules,
        holidays
      }),
    [yearMonth, schedules, coverageStaff, rules, holidays]
  );

  const coverageWarningsByDate = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const c of coverageAlerts) {
      if (c.hasWarning) map.set(c.date, true);
    }
    return map;
  }, [coverageAlerts]);

  const shiftMonth = (delta: number) => {
    const [y, m] = yearMonth.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    setYearMonth(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  // ---------------------------------------------------------------------------
  // DIRECT SCHEDULE + AUTO-GENERATE CONFIGURATION, PREVIEW & PUBLISH
  // ---------------------------------------------------------------------------
  const [directUserId, setDirectUserId] = useState('');
  const [directLeaveType, setDirectLeaveType] = useState<LeaveType>('LIBUR');
  const [directStartDate, setDirectStartDate] = useState(todayDate);
  const [directEndDate, setDirectEndDate] = useState(todayDate);
  const [directReason, setDirectReason] = useState('');
  const [directSubmitting, setDirectSubmitting] = useState(false);

  useEffect(() => {
    if (manageableStaff.length === 0) {
      if (directUserId) setDirectUserId('');
      return;
    }
    if (!directUserId || !manageableStaff.some(u => u.id === directUserId)) {
      setDirectUserId(manageableStaff[0].id);
    }
  }, [manageableStaff, directUserId]);

  const handleDirectScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directUserId) {
      toast.warning('Pilih staf tujuan terlebih dahulu.', 'Pilih Staf');
      return;
    }
    if (directReason.trim().length < 3) {
      toast.warning('Alasan/catatan jadwal minimal 3 karakter.', 'Validasi');
      return;
    }
    setDirectSubmitting(true);
    try {
      await createDirectSchedule({
        targetUserId: directUserId,
        leaveType: directLeaveType,
        startDate: directStartDate,
        endDate: directEndDate,
        reason: directReason.trim()
      });
      toast.success('Jadwal langsung berhasil ditetapkan.', 'Jadwal Tersimpan');
      setDirectReason('');
      setRosterRefreshSignal(s => s + 1);
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menetapkan jadwal langsung.', 'Gagal');
    } finally {
      setDirectSubmitting(false);
    }
  };

  const [autoStartDate, setAutoStartDate] = useState(monthRange.dateFrom);
  const [autoEndDate, setAutoEndDate] = useState(monthRange.dateTo);
  const [autoRoleFilter, setAutoRoleFilter] = useState<string>(isLeader ? 'installer' : '');
  const [autoRotationMode, setAutoRotationMode] = useState<RotationMode>('rotating');
  const [autoWeeklyOffDays, setAutoWeeklyOffDays] = useState<number>(1);
  const [autoFixedWeekdays, setAutoFixedWeekdays] = useState<number[]>([0]);
  const [autoMinActive, setAutoMinActive] = useState<number>(1);
  const [autoMaxOff, setAutoMaxOff] = useState<number>(2);
  const [autoRespectHolidays, setAutoRespectHolidays] = useState<boolean>(true);
  const [autoSelectedUserIds, setAutoSelectedUserIds] = useState<string[]>([]);
  const [selectedRuleId, setSelectedRuleId] = useState<string>('');
  const [autoPreviewResult, setAutoPreviewResult] = useState<AutoSchedulePreviewResponse | null>(null);
  const [autoPreviewing, setAutoPreviewing] = useState(false);
  const [autoPublishing, setAutoPublishing] = useState(false);

  const [showLeaveSettingsModal, setShowLeaveSettingsModal] = useState(false);
  const [savingLeaveSettings, setSavingLeaveSettings] = useState<boolean>(false);
  const [updatingGroupUserId, setUpdatingGroupUserId] = useState<string | null>(null);
  const [showAutoPreviewModal, setShowAutoPreviewModal] = useState<boolean>(false);

  useEffect(() => {
    setAutoStartDate(monthRange.dateFrom);
    setAutoEndDate(monthRange.dateTo);
  }, [monthRange.dateFrom, monthRange.dateTo]);

  const activeRules = useMemo(
    () =>
      (rules || []).filter(r => {
        if (!r.isActive) return false;
        if (isSuperAdmin && String(r.roleCode || '').toLowerCase() === 'installer') return false;
        return true;
      }),
    [rules, isSuperAdmin]
  );

  const handleOpenLeaveSettings = () => {
    if (!selectedRuleId && activeRules.length > 0) {
      const matching =
        activeRules.find(
          r =>
            (!filterContractor || isScopeStringMatch(filterContractor, r.contractorName)) &&
            (!filterArea || isScopeStringMatch(filterArea, r.area))
        ) || activeRules[0];
      if (matching) {
        setSelectedRuleId(matching.id);
      }
    }
    setShowLeaveSettingsModal(true);
  };

  const handleUpdateStaffGroupInModal = async (userId: string, group: LeaveGroup | null) => {
    setUpdatingGroupUserId(userId);
    try {
      await updateLeaveRoster({ targetUserId: userId, leaveGroup: group });
      toast.success(group ? `Grup staf diubah menjadi G${group}.` : 'Grup staf dikosongkan.', 'Grup Diperbarui');
      setRosterRefreshSignal(s => s + 1);
      await Promise.all([
        loadWorkspaceData(),
        refreshDatabaseData({ userInitiated: false, silent: true }).catch(() => {})
      ]);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal memperbarui grup staf.', 'Gagal');
    } finally {
      setUpdatingGroupUserId(null);
    }
  };

  const handleSaveLeaveSettings = async (meta: StaffLeaveSettingsSavePayload) => {
    if (!autoStartDate || !autoEndDate || autoStartDate > autoEndDate) {
      toast.warning('Tanggal mulai harus lebih kecil atau sama dengan tanggal selesai.', 'Validasi Periode');
      return;
    }
    if (autoRotationMode === 'fixed' && autoFixedWeekdays.length === 0) {
      toast.warning('Pilih minimal satu hari libur tetap saat mode Fixed aktif.', 'Validasi Hari OFF');
      return;
    }
    if (isSuperAdmin && autoRoleFilter.trim().toLowerCase() === 'installer') {
      toast.warning('Jadwal Installer dikelola oleh Leader. Superadmin hanya mengatur staf non-Installer.', 'Akses Dibatasi');
      return;
    }

    setSavingLeaveSettings(true);
    try {
      if (isSuperAdmin && meta.persistRule) {
        const safeRoleCode =
          meta.roleCode && meta.roleCode.trim().toLowerCase() !== 'installer' ? meta.roleCode.trim() : '';
        const payload = {
          ruleName: meta.ruleName,
          scopeType: meta.scopeType,
          roleCode: safeRoleCode || null,
          contractorName: meta.contractorName || null,
          area: meta.area || null,
          weeklyOffDays: Number(autoWeeklyOffDays),
          rotationMode: autoRotationMode,
          fixedWeekdays: autoFixedWeekdays,
          minActiveStaff: Number(autoMinActive),
          maxConcurrentOff: Number(autoMaxOff),
          respectNationalHolidays: autoRespectHolidays,
          priority: meta.priority
        };
        if (meta.ruleId) {
          await updateScheduleRule(meta.ruleId, payload);
        } else {
          await createScheduleRule(payload);
        }
        await loadWorkspaceData();
        setRosterRefreshSignal(s => s + 1);
      }

      toast.success(
        isSuperAdmin && meta.persistRule
          ? 'Pengaturan libur staff & aturan jadwal berhasil disimpan ke database.'
          : 'Pengaturan libur staff diterapkan untuk periode dan preview jadwal.',
        'Pengaturan Tersimpan'
      );
      setShowLeaveSettingsModal(false);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan pengaturan libur staff.', 'Gagal Simpan');
    } finally {
      setSavingLeaveSettings(false);
    }
  };

  const handleAutoPreview = async () => {
    if (!autoStartDate || !autoEndDate || autoStartDate > autoEndDate) {
      toast.warning('Tanggal mulai harus lebih kecil atau sama dengan tanggal selesai.', 'Validasi Periode');
      return;
    }
    if (isSuperAdmin && autoRoleFilter.trim().toLowerCase() === 'installer') {
      toast.warning('Jadwal Installer dikelola oleh Leader. Silakan pilih role non-Installer.', 'Akses Dibatasi');
      return;
    }
    setAutoPreviewing(true);
    try {
      const effectiveRoleFilter = isLeader
        ? 'installer'
        : isSuperAdmin && autoRoleFilter && autoRoleFilter.trim().toLowerCase() !== 'installer'
        ? autoRoleFilter
        : undefined;
      const res = await autoPreviewSchedules({
        startDate: autoStartDate,
        endDate: autoEndDate,
        contractor: isSuperAdmin && filterContractor ? filterContractor : undefined,
        area: isSuperAdmin && filterArea ? filterArea : undefined,
        roleFilter: effectiveRoleFilter,
        userIds: autoSelectedUserIds.length > 0 ? autoSelectedUserIds : undefined,
        ruleId: selectedRuleId || undefined,
        overrideRotationMode: autoRotationMode,
        overrideWeeklyOffDays: autoWeeklyOffDays,
        overrideFixedWeekdays: autoRotationMode === 'fixed' ? autoFixedWeekdays : undefined,
        overrideMinActiveStaff: autoMinActive,
        overrideMaxConcurrentOff: autoMaxOff,
        respectNationalHolidays: autoRespectHolidays
      });
      setAutoPreviewResult(res);
      setShowLeaveSettingsModal(false);
      setShowAutoPreviewModal(true);
      if (res.proposedCount === 0) {
        toast.info('Tidak ada slot jadwal baru yang diusulkan pada rentang & aturan tersebut.', 'Preview Selesai');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menjalankan preview jadwal otomatis.', 'Gagal Preview');
    } finally {
      setAutoPreviewing(false);
    }
  };

  const handleAutoPublish = async () => {
    if (!autoPreviewResult || autoPreviewResult.items.length === 0) return;
    setAutoPublishing(true);
    try {
      const res = await autoPublishSchedules({
        items: autoPreviewResult.items.map(it => ({
          userId: it.userId,
          scheduleDate: it.scheduleDate,
          leaveType: 'LIBUR'
        })),
        batchNote: `Jadwal libur otomatis (${autoPreviewResult.dateFrom} s.d. ${autoPreviewResult.dateTo})`
      });
      toast.success(
        `${res.publishedCount} jadwal libur berhasil diterbitkan${
          res.skippedCount > 0 ? ` (${res.skippedCount} jadwal terlindungi dilewati)` : ''
        }.`,
        'Jadwal Diterbitkan'
      );
      setAutoPreviewResult(null);
      setShowAutoPreviewModal(false);
      setRosterRefreshSignal(s => s + 1);
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menerbitkan jadwal otomatis.', 'Gagal Publish');
    } finally {
      setAutoPublishing(false);
    }
  };

  // ---------------------------------------------------------------------------
  // SUPERADMIN SETTINGS ACTIONS
  // ---------------------------------------------------------------------------
  const [savingPolicyRole, setSavingPolicyRole] = useState<string | null>(null);
  const handleTogglePolicyField = async (pol: StaffLeaveRolePolicy, patch: Partial<StaffLeaveRolePolicy>) => {
    setSavingPolicyRole(pol.roleCode);
    try {
      const updated = await updateLeavePolicy(pol.roleCode, patch);
      setPolicies(prev => prev.map(p => (p.roleCode === pol.roleCode ? updated : p)));
      toast.success(`Kebijakan role ${pol.roleCode} disimpan.`, 'Tersimpan');
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan kebijakan role.', 'Gagal');
    } finally {
      setSavingPolicyRole(null);
    }
  };

  const [editingQuotaUserId, setEditingQuotaUserId] = useState<string | null>(null);
  const [quotaForm, setQuotaForm] = useState({ annualQuotaDays: 12, carryOverDays: 0, adjustmentDays: 0, notes: '' });
  const [savingQuota, setSavingQuota] = useState(false);

  const handleSaveQuota = async (userId: string) => {
    setSavingQuota(true);
    try {
      await updateLeaveQuota(userId, {
        quotaYear: monthRange.year,
        annualQuotaDays: Number(quotaForm.annualQuotaDays),
        carryOverDays: Number(quotaForm.carryOverDays),
        adjustmentDays: Number(quotaForm.adjustmentDays),
        notes: quotaForm.notes.trim() || null
      });
      toast.success('Jatah cuti tahunan staf berhasil diperbarui.', 'Kuota Disimpan');
      setEditingQuotaUserId(null);
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan jatah cuti.', 'Gagal');
    } finally {
      setSavingQuota(false);
    }
  };

  const [ruleForm, setRuleForm] = useState<RuleFormState>({
    ruleName: '',
    scopeType: 'global',
    roleCode: '',
    contractorName: '',
    area: '',
    weeklyOffDays: 1,
    rotationMode: 'rotating',
    fixedWeekdays: [0],
    minActiveStaff: 1,
    maxConcurrentOff: 2,
    respectNationalHolidays: true,
    priority: 100
  });
  const [savingRule, setSavingRule] = useState(false);

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ruleForm.ruleName.trim().length < 2) {
      toast.warning('Nama aturan wajib diisi minimal 2 karakter.', 'Validasi');
      return;
    }
    if (ruleForm.roleCode.trim().toLowerCase() === 'installer') {
      toast.warning('Aturan rotasi OFF khusus Installer dikelola oleh Leader sesuai cakupannya.', 'Akses Dibatasi');
      return;
    }
    setSavingRule(true);
    try {
      const payload = {
        ruleName: ruleForm.ruleName.trim(),
        scopeType: ruleForm.scopeType,
        roleCode: ruleForm.roleCode.trim() || null,
        contractorName: ruleForm.contractorName.trim() || null,
        area: ruleForm.area.trim() || null,
        weeklyOffDays: Number(ruleForm.weeklyOffDays),
        rotationMode: ruleForm.rotationMode,
        fixedWeekdays: ruleForm.fixedWeekdays,
        minActiveStaff: Number(ruleForm.minActiveStaff),
        maxConcurrentOff: Number(ruleForm.maxConcurrentOff),
        respectNationalHolidays: ruleForm.respectNationalHolidays,
        priority: Number(ruleForm.priority)
      };
      if (ruleForm.id) {
        await updateScheduleRule(ruleForm.id, payload);
      } else {
        await createScheduleRule(payload);
      }
      toast.success('Aturan jadwal otomatis berhasil disimpan.', 'Tersimpan');
      setRuleForm({
        ruleName: '',
        scopeType: 'global',
        roleCode: '',
        contractorName: '',
        area: '',
        weeklyOffDays: 1,
        rotationMode: 'rotating',
        fixedWeekdays: [0],
        minActiveStaff: 1,
        maxConcurrentOff: 2,
        respectNationalHolidays: true,
        priority: 100
      });
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan aturan jadwal.', 'Gagal');
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await deleteScheduleRule(id);
      toast.success('Aturan jadwal dinonaktifkan.', 'Dinonaktifkan');
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menonaktifkan aturan jadwal.', 'Gagal');
    }
  };

  const [holidayForm, setHolidayForm] = useState<HolidayFormState>({
    holidayDate: todayDate,
    name: '',
    holidayType: 'national_holiday',
    deductAnnualQuota: false,
    notes: ''
  });
  const [savingHoliday, setSavingHoliday] = useState(false);

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holidayForm.holidayDate || holidayForm.name.trim().length < 2) {
      toast.warning('Tanggal dan nama hari libur wajib diisi.', 'Validasi');
      return;
    }
    setSavingHoliday(true);
    try {
      const payload = {
        holidayDate: holidayForm.holidayDate,
        name: holidayForm.name.trim(),
        holidayType: holidayForm.holidayType,
        isPaidLeave: true,
        deductAnnualQuota: holidayForm.deductAnnualQuota,
        notes: holidayForm.notes.trim() || null
      };
      if (holidayForm.id) {
        await updateNationalHoliday(holidayForm.id, payload);
      } else {
        await createNationalHoliday(payload);
      }
      toast.success('Hari libur nasional berhasil disimpan.', 'Tersimpan');
      setHolidayForm({
        holidayDate: todayDate,
        name: '',
        holidayType: 'national_holiday',
        deductAnnualQuota: false,
        notes: ''
      });
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan hari libur nasional.', 'Gagal');
    } finally {
      setSavingHoliday(false);
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      await deleteNationalHoliday(id);
      toast.success('Hari libur dinonaktifkan.', 'Dinonaktifkan');
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menonaktifkan hari libur nasional.', 'Gagal');
    }
  };

  const pendingCount = useMemo(
    () => (requests || []).filter(r => r.status === 'PENDING').length,
    [requests]
  );

  const tabs: Array<{ id: WorkspaceTab; label: string; badgeCount?: number; show: boolean }> = [
    { id: 'roster', label: 'Roster', show: true },
    { id: 'approvals', label: 'Persetujuan', badgeCount: pendingCount, show: isLeader || isSuperAdmin },
    { id: 'calendar', label: 'Kalender', show: true },
    { id: 'settings', label: 'Pengaturan', show: isSuperAdmin }
  ];

  const selectedDaySchedules = schedulesByDate.get(selectedCalendarDate) || [];
  const selectedDayHoliday = holidaysByDate.get(selectedCalendarDate);
  const selectedDayAlerts = coverageAlerts.filter(c => c.date === selectedCalendarDate);

  return (
    <div className="space-y-4 sm:space-y-5 max-w-7xl mx-auto">
      <ScheduleHeader
        isSuperAdmin={isSuperAdmin}
        isLeader={isLeader}
        isDispatch={isDispatch}
        leaderContractor={currentUser?.contractor}
        leaderArea={currentUser?.area}
        filterContractor={filterContractor}
        filterArea={filterArea}
        onChangeContractor={setFilterContractor}
        onChangeArea={setFilterArea}
        contractorsList={contractorsList}
        areasList={areasList}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        tabs={tabs}
        loading={loading}
        onRefresh={() => {
          setRosterRefreshSignal(s => s + 1);
          void loadWorkspaceData();
        }}
        onOpenMyProfileLeave={onOpenMyProfileLeave}
      />

      <ScheduleKpiSummary
        todayDate={todayDate}
        todayRoster={todayRoster}
        todayRosterLoading={todayRosterLoading}
        requests={requests}
        isSuperAdmin={isSuperAdmin}
        isLeader={isLeader}
        isDispatch={isDispatch}
        onOpenApprovalsTab={() => {
          setFilterRequestStatus('PENDING');
          setActiveTab('approvals');
        }}
      />

      {schemaMissing && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Database Jadwal Belum Diinisialisasi (503)</div>
              <p className="mt-0.5">
                Tabel cuti &amp; jadwal kerja staf belum tersedia di database Supabase. Operasi penulisan dinonaktifkan sampai skema tersedia.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadWorkspaceData()}
            className="btn-3d-primary px-3.5 py-2 min-h-[36px] rounded-xl font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {loadError && !schemaMissing && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-[#93000A] dark:text-rose-200 flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadWorkspaceData()}
            className="btn-3d-danger px-3.5 py-2 min-h-[36px] rounded-xl font-bold cursor-pointer whitespace-nowrap"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {activeTab === 'approvals' && (isLeader || isSuperAdmin) && (
        <LeaveApprovalPanel
          requests={requests}
          loading={loading}
          filterRequestStatus={filterRequestStatus}
          onChangeFilterStatus={setFilterRequestStatus}
          busyRequestId={busyRequestId}
          onApprove={handleApprove}
          onReject={handleReject}
          onCancel={handleCancelApprovedOrPending}
          schedules={schedules}
          quotas={quotas}
          rules={rules}
          coverageStaff={coverageStaff}
        />
      )}

      {activeTab === 'roster' && (
        <LeaveRosterTab
          yearMonth={yearMonth}
          onShiftMonth={shiftMonth}
          todayDate={todayDate}
          isSuperAdmin={isSuperAdmin}
          filterContractor={filterContractor}
          filterArea={filterArea}
          onChangeTeam={(contractor, area) => {
            setFilterContractor(contractor);
            setFilterArea(area);
          }}
          refreshSignal={rosterRefreshSignal}
          canManageSchedule={isLeader || isSuperAdmin}
          onOpenLeaveSettings={handleOpenLeaveSettings}
          onTriggerGenerateSchedule={() => void handleAutoPreview()}
          generatingSchedule={autoPreviewing}
          onRosterMutated={() => void loadWorkspaceData()}
        />
      )}

      {activeTab === 'calendar' && (
        <ScheduleCalendarPanel
          yearMonth={yearMonth}
          todayDate={todayDate}
          selectedCalendarDate={selectedCalendarDate}
          onSelectDate={setSelectedCalendarDate}
          onShiftMonth={shiftMonth}
          calendarCells={calendarCells}
          schedulesByDate={schedulesByDate}
          holidaysByDate={holidaysByDate}
          coverageWarningsByDate={coverageWarningsByDate}
          userNameMap={userNameMap}
          selectedDaySchedules={selectedDaySchedules}
          selectedDayHoliday={selectedDayHoliday}
          selectedDayAlerts={selectedDayAlerts}
          isDispatch={isDispatch && !isSuperAdmin && !isLeader}
        />
      )}

      {activeTab === 'settings' && isSuperAdmin && (
        <ScheduleSettingsPanel
          year={monthRange.year}
          settingsSubTab={settingsSubTab}
          onChangeSubTab={setSettingsSubTab}
          schemaMissing={schemaMissing}
          policies={policies}
          savingPolicyRole={savingPolicyRole}
          onTogglePolicyField={handleTogglePolicyField}
          quotas={quotas}
          editingQuotaUserId={editingQuotaUserId}
          setEditingQuotaUserId={setEditingQuotaUserId}
          quotaForm={quotaForm}
          setQuotaForm={setQuotaForm}
          savingQuota={savingQuota}
          onSaveQuota={handleSaveQuota}
          rules={rules}
          ruleForm={ruleForm}
          setRuleForm={setRuleForm}
          savingRule={savingRule}
          onSaveRule={handleSaveRule}
          onDeleteRule={handleDeleteRule}
          holidays={holidays}
          holidayForm={holidayForm}
          setHolidayForm={setHolidayForm}
          savingHoliday={savingHoliday}
          onSaveHoliday={handleSaveHoliday}
          onDeleteHoliday={handleDeleteHoliday}
          statistics={statistics}
        />
      )}

      {(isLeader || isSuperAdmin) && (
        <StaffLeaveSettingsModal
          isOpen={showLeaveSettingsModal}
          onClose={() => setShowLeaveSettingsModal(false)}
          isSuperAdmin={isSuperAdmin}
          isLeader={isLeader}
          currentUser={currentUser}
          contractorsList={contractorsList}
          areasList={areasList}
          filterContractor={filterContractor}
          filterArea={filterArea}
          onChangeFilterContractor={setFilterContractor}
          onChangeFilterArea={setFilterArea}
          autoStartDate={autoStartDate}
          setAutoStartDate={setAutoStartDate}
          autoEndDate={autoEndDate}
          setAutoEndDate={setAutoEndDate}
          autoRoleFilter={autoRoleFilter}
          setAutoRoleFilter={setAutoRoleFilter}
          autoRotationMode={autoRotationMode}
          setAutoRotationMode={setAutoRotationMode}
          autoWeeklyOffDays={autoWeeklyOffDays}
          setAutoWeeklyOffDays={setAutoWeeklyOffDays}
          autoFixedWeekdays={autoFixedWeekdays}
          setAutoFixedWeekdays={setAutoFixedWeekdays}
          autoMinActive={autoMinActive}
          setAutoMinActive={setAutoMinActive}
          autoMaxOff={autoMaxOff}
          setAutoMaxOff={setAutoMaxOff}
          autoRespectHolidays={autoRespectHolidays}
          setAutoRespectHolidays={setAutoRespectHolidays}
          autoSelectedUserIds={autoSelectedUserIds}
          setAutoSelectedUserIds={setAutoSelectedUserIds}
          selectedRuleId={selectedRuleId}
          setSelectedRuleId={setSelectedRuleId}
          rules={rules}
          holidays={holidays}
          manageableStaff={manageableStaff}
          availableAutoRoleOptions={availableAutoRoleOptions}
          savingConfig={savingLeaveSettings}
          onSaveConfig={handleSaveLeaveSettings}
          onTriggerPreviewFromModal={handleAutoPreview}
          previewing={autoPreviewing}
          updatingGroupUserId={updatingGroupUserId}
          onUpdateStaffGroup={handleUpdateStaffGroupInModal}
          directUserId={directUserId}
          setDirectUserId={setDirectUserId}
          directLeaveType={directLeaveType}
          setDirectLeaveType={setDirectLeaveType}
          directStartDate={directStartDate}
          setDirectStartDate={setDirectStartDate}
          directEndDate={directEndDate}
          setDirectEndDate={setDirectEndDate}
          directReason={directReason}
          setDirectReason={setDirectReason}
          directSubmitting={directSubmitting}
          onSubmitDirectSchedule={handleDirectScheduleSubmit}
          schemaMissing={schemaMissing}
        />
      )}

      {(isLeader || isSuperAdmin) && (
        <AutoSchedulePreviewModal
          isOpen={showAutoPreviewModal}
          onClose={() => setShowAutoPreviewModal(false)}
          onOpenSettings={() => {
            setShowAutoPreviewModal(false);
            setShowLeaveSettingsModal(true);
          }}
          onRegeneratePreview={handleAutoPreview}
          onPublish={handleAutoPublish}
          previewResult={autoPreviewResult}
          previewing={autoPreviewing}
          publishing={autoPublishing}
          minActiveConfigured={autoMinActive}
        />
      )}
    </div>
  );
};
