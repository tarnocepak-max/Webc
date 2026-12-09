import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X
} from 'lucide-react';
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
  getLeaveStatistics,
  getNationalHolidays,
  getScheduleRules,
  getWorkSchedules,
  rejectLeaveRequest,
  StaffLeaveApiError,
  updateLeavePolicy,
  updateLeaveQuota,
  updateNationalHoliday,
  updateScheduleRule
} from '../../services/staffLeaveClient';
import {
  buildMonthlyScheduleCalendarGrid,
  computeCoverageAlerts,
  formatIndonesianDateShort,
  getStaffRoleBadgeMeta,
  getTodayWibDateClient
} from '../../utils/staffLeaveHelpers';
import { isContractorScopeMatchClient, isScopeStringMatch } from '../../services/assignmentClientHelpers';
import type {
  AutoSchedulePreviewResponse,
  HolidayType,
  LeaveRequestStatus,
  LeaveType,
  RotationMode,
  ScheduleRuleScopeType,
  StaffLeaveQuotaRow,
  StaffLeaveRequest,
  StaffLeaveRolePolicy,
  StaffLeaveScheduleRule,
  StaffLeaveStatisticsResponse,
  StaffNationalHoliday,
  StaffWorkSchedule
} from '../../types/staffLeave';

import { LeaveRosterTab } from './LeaveRosterTab';

type WorkspaceTab = 'roster' | 'approvals' | 'calendar' | 'settings';
type SettingsSubTab = 'rules' | 'holidays' | 'quotas' | 'policies' | 'statistics';

interface StaffLeaveScheduleViewProps {
  onOpenMyProfileLeave?: () => void;
}

const WEEKDAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Min' },
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' }
];

const LEAVE_COLORS: Record<LeaveType, string> = {
  LIBUR: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
  IZIN: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
  CUTI: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
  SAKIT: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25'
};

export const StaffLeaveScheduleView: React.FC<StaffLeaveScheduleViewProps> = ({
  onOpenMyProfileLeave
}) => {
  const { currentUser, users, contractorsList, areasList, todayWIB } = useApp();
  const { toast } = useToast();

  const role = String(currentUser?.role || '').toLowerCase();
  const isSuperAdmin = role === 'super_admin';
  const isLeader = role === 'leader';
  const isDispatch = role === 'dispatch';

  const todayDate = useMemo(() => todayWIB || getTodayWibDateClient(), [todayWIB]);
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

  // Monitoring staff list for Calendar & Coverage (Superadmin views all active staff in filter)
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
    const baseRoles = isSuperAdmin
      ? ['leader', 'dispatch', 'super_admin']
      : ['installer'];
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
      }
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      setLoadError(err?.message || 'Gagal memuat data jadwal & cuti staf.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, isDispatch, currentUser?.id, filterContractor, filterArea, monthRange]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  // ---------------------------------------------------------------------------
  // ACTIONS: APPROVE / REJECT / CANCEL REQUESTS
  // ---------------------------------------------------------------------------
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StaffLeaveRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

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

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (rejectReason.trim().length < 3) {
      toast.warning('Alasan penolakan wajib diisi minimal 3 karakter.', 'Validasi');
      return;
    }
    setBusyRequestId(rejectTarget.id);
    try {
      await rejectLeaveRequest(rejectTarget.id, rejectReason.trim());
      toast.success(`Pengajuan milik ${rejectTarget.userNameSnapshot} telah ditolak.`, 'Ditolak');
      setRejectTarget(null);
      setRejectReason('');
      await loadWorkspaceData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menolak pengajuan.', 'Gagal');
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

  const filteredRequests = useMemo(() => {
    return (requests || []).filter(r => {
      if (filterRequestStatus !== 'ALL' && r.status !== filterRequestStatus) return false;
      return true;
    });
  }, [requests, filterRequestStatus]);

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
  // DIRECT SCHEDULE + AUTO-GENERATE PREVIEW & PUBLISH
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
  const [autoPreviewResult, setAutoPreviewResult] = useState<AutoSchedulePreviewResponse | null>(null);
  const [autoPreviewing, setAutoPreviewing] = useState(false);
  const [autoPublishing, setAutoPublishing] = useState(false);

  // Modal Pengaturan Libur Staff & Preview Generate Jadwal (terpusat di Tabel Jadwal)
  const [showLeaveSettingsModal, setShowLeaveSettingsModal] = useState(false);
  const [leaveSettingsSection, setLeaveSettingsSection] = useState<'auto_config' | 'direct_schedule'>('auto_config');
  const [selectedConfigRuleId, setSelectedConfigRuleId] = useState<string>('');
  const [persistConfigAsRule, setPersistConfigAsRule] = useState<boolean>(false);
  const [savingLeaveSettings, setSavingLeaveSettings] = useState<boolean>(false);
  const [showAutoPreviewModal, setShowAutoPreviewModal] = useState<boolean>(false);

  // Sinkronkan periode default auto-generate saat user mengganti bulan di Tabel Jadwal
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

  const handleApplyRulePreset = (ruleId: string) => {
    setSelectedConfigRuleId(ruleId);
    const chosen = activeRules.find(r => r.id === ruleId);
    if (!chosen) return;
    setAutoRotationMode(chosen.rotationMode);
    setAutoWeeklyOffDays(chosen.weeklyOffDays || 1);
    setAutoFixedWeekdays(chosen.fixedWeekdays && chosen.fixedWeekdays.length > 0 ? chosen.fixedWeekdays : [0]);
    setAutoMinActive(chosen.minActiveStaff ?? 1);
    setAutoMaxOff(chosen.maxConcurrentOff ?? 2);
    setAutoRespectHolidays(Boolean(chosen.respectNationalHolidays));
    if (isSuperAdmin && chosen.roleCode && chosen.roleCode.toLowerCase() !== 'installer') {
      setAutoRoleFilter(chosen.roleCode);
    }
  };

  const handleOpenLeaveSettings = () => {
    if (!selectedConfigRuleId && activeRules.length > 0) {
      const matching = activeRules.find(
        r =>
          (!filterContractor || isScopeStringMatch(filterContractor, r.contractorName)) &&
          (!filterArea || isScopeStringMatch(filterArea, r.area))
      ) || activeRules[0];
      if (matching) {
        setSelectedConfigRuleId(matching.id);
      }
    }
    setLeaveSettingsSection('auto_config');
    setShowLeaveSettingsModal(true);
  };

  const handleSaveLeaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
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
      if (isSuperAdmin && persistConfigAsRule) {
        const targetRule = activeRules.find(r => r.id === selectedConfigRuleId);
        const safeRoleCode =
          autoRoleFilter && autoRoleFilter.trim().toLowerCase() !== 'installer' ? autoRoleFilter : '';
        const scopeType: ScheduleRuleScopeType =
          filterContractor && filterArea
            ? 'contractor_area'
            : filterContractor
            ? 'contractor'
            : safeRoleCode
            ? 'role'
            : 'global';
        const payload = {
          ruleName:
            targetRule?.ruleName ||
            `Aturan ${[filterContractor, filterArea, safeRoleCode].filter(Boolean).join(' - ') || 'Standar Tim'}`,
          scopeType,
          roleCode: (isSuperAdmin ? safeRoleCode : 'installer') || null,
          contractorName: filterContractor || null,
          area: filterArea || null,
          weeklyOffDays: Number(autoWeeklyOffDays),
          rotationMode: autoRotationMode,
          fixedWeekdays: autoFixedWeekdays,
          minActiveStaff: Number(autoMinActive),
          maxConcurrentOff: Number(autoMaxOff),
          respectNationalHolidays: autoRespectHolidays,
          priority: targetRule?.priority ?? 100
        };
        if (targetRule) {
          await updateScheduleRule(targetRule.id, payload);
        } else {
          await createScheduleRule(payload);
        }
        await loadWorkspaceData();
        setRosterRefreshSignal(s => s + 1);
      }

      toast.success(
        isSuperAdmin && persistConfigAsRule
          ? 'Pengaturan libur staff dan aturan jadwal berhasil disimpan ke database.'
          : 'Pengaturan libur staff diterapkan untuk periode dan generate jadwal.',
        'Pengaturan Tersimpan'
      );
      setPersistConfigAsRule(false);
      setShowLeaveSettingsModal(false);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan pengaturan libur staff.', 'Gagal Simpan');
    } finally {
      setSavingLeaveSettings(false);
    }
  };

  const autoPreviewDailyCoverage = useMemo(() => {
    if (!autoPreviewResult) return [];
    const byDate = new Map<
      string,
      { date: string; offProposed: number; minActiveRemaining: number; maxPoolSize: number; hasWarning: boolean }
    >();
    const warningDates = new Set(autoPreviewResult.warnings.map(w => w.date));
    for (const item of autoPreviewResult.items) {
      const existing = byDate.get(item.scheduleDate);
      if (!existing) {
        byDate.set(item.scheduleDate, {
          date: item.scheduleDate,
          offProposed: 1,
          minActiveRemaining: item.activeAfterAssign,
          maxPoolSize: item.poolSize,
          hasWarning: warningDates.has(item.scheduleDate) || item.activeAfterAssign < autoMinActive
        });
      } else {
        existing.offProposed += 1;
        existing.minActiveRemaining = Math.min(existing.minActiveRemaining, item.activeAfterAssign);
        existing.maxPoolSize = Math.max(existing.maxPoolSize, item.poolSize);
        if (item.activeAfterAssign < autoMinActive) {
          existing.hasWarning = true;
        }
      }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [autoPreviewResult, autoMinActive]);

  const handleAutoPreview = async () => {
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
        overrideRotationMode: autoRotationMode,
        overrideWeeklyOffDays: autoWeeklyOffDays,
        overrideFixedWeekdays: autoRotationMode === 'fixed' ? autoFixedWeekdays : undefined,
        overrideMinActiveStaff: autoMinActive,
        overrideMaxConcurrentOff: autoMaxOff,
        respectNationalHolidays: autoRespectHolidays
      });
      setAutoPreviewResult(res);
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
        `${res.publishedCount} jadwal libur berhasil diterbitkan${res.skippedCount > 0 ? ` (${res.skippedCount} jadwal terlindungi dilewati)` : ''}.`,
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
  // SUPERADMIN: POLICIES, QUOTAS, RULES, HOLIDAYS
  // ---------------------------------------------------------------------------
  const [savingPolicyRole, setSavingPolicyRole] = useState<string | null>(null);
  const handleTogglePolicyField = async (
    pol: StaffLeaveRolePolicy,
    patch: Partial<StaffLeaveRolePolicy>
  ) => {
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

  const [ruleForm, setRuleForm] = useState<{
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
  }>({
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

  const [holidayForm, setHolidayForm] = useState<{
    id?: string;
    holidayDate: string;
    name: string;
    holidayType: HolidayType;
    deductAnnualQuota: boolean;
    notes: string;
  }>({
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

  const tabs: Array<{ id: WorkspaceTab; label: string; show: boolean }> = [
    { id: 'roster', label: 'Tabel Jadwal', show: true },
    { id: 'approvals', label: 'Persetujuan', show: isLeader || isSuperAdmin },
    { id: 'calendar', label: 'Kalender & Coverage', show: true },
    { id: 'settings', label: 'Pengaturan', show: isSuperAdmin }
  ];

  const selectedDaySchedules = schedulesByDate.get(selectedCalendarDate) || [];
  const selectedDayHoliday = holidaysByDate.get(selectedCalendarDate);
  const selectedDayAlerts = coverageAlerts.filter(c => c.date === selectedCalendarDate);

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header Toolbar */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              Cuti & Jadwal Kerja Staf
            </h1>
            <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5">
              {isLeader
                ? `Cakupan Leader: ${currentUser.contractor || '-'}${currentUser.area ? ` · ${currentUser.area}` : ''}`
                : isDispatch
                ? 'Pantau jadwal pribadi, hari libur nasional, dan ajukan cuti/izin melalui Profil Saya.'
                : 'Kontrol terpusat persetujuan cuti, penjadwalan otomatis, kebijakan role, jatah cuti, dan hari libur nasional.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && (
              <>
                <select
                  value={filterContractor}
                  onChange={e => setFilterContractor(e.target.value)}
                  className="px-3 py-2 min-h-[40px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-800 dark:text-white"
                >
                  <option value="">Semua Kontraktor</option>
                  {contractorsList.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={filterArea}
                  onChange={e => setFilterArea(e.target.value)}
                  className="px-3 py-2 min-h-[40px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-800 dark:text-white"
                >
                  <option value="">Semua Area</option>
                  {areasList.map(a => (
                    <option key={a} value={a}>{a}</option>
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
              onClick={() => {
                setRosterRefreshSignal(s => s + 1);
                void loadWorkspaceData();
              }}
              disabled={loading}
              className={`btn-3d-primary ${loading ? 'mj-btn-loading' : ''} flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap`}
            >
              <RefreshCw className={`w-3.5 h-3.5 text-white ${loading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10 overflow-x-auto">
          {tabs
            .filter(t => t.show)
            .map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-2 min-h-[38px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-[#C4B5FD] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>
      </section>

      {schemaMissing && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Database Jadwal & Cuti Belum Diinisialisasi (503)</div>
              <p className="mt-0.5">
                Tabel cuti & jadwal kerja staf belum dibuat di database Supabase. Operasi penulisan dinonaktifkan sampai skema tersedia.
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
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3">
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

      {/* TAB: ANTREAN APPROVAL */}
      {activeTab === 'approvals' && (isLeader || isSuperAdmin) && (
        <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
              <span>Antrean Persetujuan Cuti & Izin</span>
            </h2>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#140B29] overflow-x-auto">
              {(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterRequestStatus(st)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                    filterRequestStatus === st
                      ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-[#CEC0E8]'
                  }`}
                >
                  {st === 'ALL' ? 'Semua' : st}
                </button>
              ))}
            </div>
          </div>

          {loading && requests.length === 0 ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map(n => (
                <div key={n} className="h-16 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
              ))}
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-[#A78BFA]">
              Tidak ada pengajuan dengan status {filterRequestStatus === 'ALL' ? 'apa pun' : filterRequestStatus} saat ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/10">
              {filteredRequests.map(reqItem => (
                <div key={reqItem.id} className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-white">{reqItem.userNameSnapshot}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-[#A78BFA] uppercase">{reqItem.userRoleSnapshot}</span>
                      {reqItem.contractorSnapshot && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600 dark:text-[#CEC0E8]">{reqItem.contractorSnapshot}</span>
                        </>
                      )}
                      {reqItem.areaSnapshot && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600 dark:text-[#CEC0E8]">{reqItem.areaSnapshot}</span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs flex-wrap">
                      <span className="font-semibold text-[#7342FF] dark:text-[#D8B4FE]">{reqItem.leaveType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums text-slate-800 dark:text-white">
                        {formatIndonesianDateShort(reqItem.startDate)}
                        {reqItem.endDate !== reqItem.startDate ? ` s.d. ${formatIndonesianDateShort(reqItem.endDate)}` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums text-slate-500 dark:text-[#CEC0E8]">
                        {reqItem.totalDays} hari (potong kuota: {reqItem.quotaDeductedDays})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-700 dark:text-[#E9D5FF]">{reqItem.status}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-[#CEC0E8]">{reqItem.reason}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {reqItem.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          disabled={busyRequestId === reqItem.id}
                          onClick={() => void handleApprove(reqItem)}
                          className="btn-3d-success flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5 text-white" />
                          <span>Setujui</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyRequestId === reqItem.id}
                          onClick={() => {
                            setRejectTarget(reqItem);
                            setRejectReason('');
                          }}
                          className="btn-3d-danger flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5 text-white" />
                          <span>Tolak</span>
                        </button>
                      </>
                    )}
                    {(reqItem.status === 'PENDING' || reqItem.status === 'APPROVED') && (
                      <button
                        type="button"
                        disabled={busyRequestId === reqItem.id}
                        onClick={() => void handleCancelApprovedOrPending(reqItem)}
                        className="btn-3d-secondary px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        Batalkan
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB: TABEL JADWAL */}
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

      {/* TAB: KALENDER & COVERAGE */}
      {activeTab === 'calendar' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  Kalender Bulan {yearMonth}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="btn-3d-icon p-2 min-h-[40px] min-w-[40px] rounded-xl cursor-pointer"
                  aria-label="Bulan sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="btn-3d-icon p-2 min-h-[40px] min-w-[40px] rounded-xl cursor-pointer"
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500 dark:text-[#A78BFA]">
              {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(day => (
                <div key={day} className="py-1">{day}</div>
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
                    onClick={() => setSelectedCalendarDate(cell.dateStr)}
                    className={`min-h-[68px] p-1.5 rounded-xl border text-left transition-colors flex flex-col justify-between cursor-pointer ${
                      !cell.inCurrentMonth
                        ? 'opacity-40 bg-slate-50/50 dark:bg-white/[0.02] border-transparent'
                        : isSelected
                        ? 'bg-[#7342FF]/15 dark:bg-[#7342FF]/25 border-[#7342FF]'
                        : 'bg-slate-50 dark:bg-[#140B29] border-slate-200/80 dark:border-white/10 hover:border-[#7342FF]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          isToday ? 'text-[#7342FF] dark:text-[#D8B4FE]' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {cell.dayOfMonth}
                      </span>
                      {hasCovWarn && (
                        <span className="text-[10px] font-bold text-amber-600 dark:text-amber-300" title="Peringatan Coverage">
                          !
                        </span>
                      )}
                    </div>
                    <div className="space-y-0.5 overflow-hidden">
                      {dayHol && (
                        <div className="text-[10px] font-semibold text-rose-600 dark:text-rose-300 truncate">
                          Libur: {dayHol.name}
                        </div>
                      )}
                      {dayScheds.length > 0 && (
                        <div className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 tabular-nums truncate">
                          {dayScheds.length} staf off
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                Detail Tanggal {formatIndonesianDateShort(selectedCalendarDate)}
              </h3>
              {selectedDayHoliday && (
                <div className="mt-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200">
                  Hari Libur Nasional: <strong>{selectedDayHoliday.name}</strong>
                </div>
              )}
            </div>

            {!isDispatch && selectedDayAlerts.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-[#E9D5FF]">Indikator Coverage Pool</div>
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
              <div className="text-xs font-semibold text-slate-700 dark:text-[#E9D5FF]">
                Daftar Staf Tidak Bertugas ({selectedDaySchedules.length})
              </div>
              {selectedDaySchedules.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-[#A78BFA]">Tidak ada jadwal libur/cuti pada tanggal ini.</p>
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
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${LEAVE_COLORS[s.leaveType]}`}>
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
      )}

      {/* TAB: PENGATURAN (SUPERADMIN) */}
      {activeTab === 'settings' && isSuperAdmin && (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 overflow-x-auto">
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
                onClick={() => setSettingsSubTab(sub.id)}
                className={`px-3 py-2 min-h-[38px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  settingsSubTab === sub.id
                    ? 'bg-[#7342FF] text-white shadow-sm'
                    : 'text-slate-600 dark:text-[#C4B5FD] hover:bg-slate-100 dark:hover:bg-[#2B194D]'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {/* SUBTAB: KEBIJAKAN ROLE (SUPERADMIN) */}
          {settingsSubTab === 'policies' && (
            <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
            <span>Kebijakan Cuti & Absensi per Role</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {policies.map(pol => (
              <div key={pol.roleCode} className="p-4 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold uppercase text-slate-900 dark:text-white">{pol.roleCode}</span>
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
                    <label key={field} className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#E9D5FF]">
                      <input
                        type="checkbox"
                        disabled={savingPolicyRole === pol.roleCode}
                        checked={Boolean(pol[field])}
                        onChange={e => void handleTogglePolicyField(pol, { [field]: e.target.checked })}
                        className="w-4 h-4 accent-[#7342FF]"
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

          {/* SUBTAB: JATAH CUTI (SUPERADMIN) */}
          {settingsSubTab === 'quotas' && (
            <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-[#7342FF] dark:text-[#D8B4FE]" />
            <span>Jatah Cuti Tahunan Staf ({monthRange.year})</span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-[#A78BFA]">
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
                            className="w-16 px-2 py-1 rounded bg-slate-100 dark:bg-[#140B29] text-right"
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
                            className="w-16 px-2 py-1 rounded bg-slate-100 dark:bg-[#140B29] text-right"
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
                            className="w-16 px-2 py-1 rounded bg-slate-100 dark:bg-[#140B29] text-right"
                          />
                        ) : (
                          q.adjustmentDays
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{q.usedDays}</td>
                      <td className="py-2.5 px-2 text-right font-bold tabular-nums text-[#7342FF] dark:text-[#D8B4FE]">
                        {q.remainingDays}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        {isEditing ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={savingQuota}
                              onClick={() => void handleSaveQuota(q.userId)}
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

          {/* SUBTAB: ATURAN OTOMATIS (SUPERADMIN) */}
          {settingsSubTab === 'rules' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSaveRule}
            className="lg:col-span-5 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3 text-xs"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {ruleForm.id ? 'Ubah Aturan Jadwal' : 'Tambah Aturan Jadwal Otomatis'}
            </h2>
            <input
              type="text"
              placeholder="Nama Aturan (mis. Rotasi Installer Bekasi)"
              value={ruleForm.ruleName}
              onChange={e => setRuleForm(f => ({ ...f, ruleName: e.target.value }))}
              required
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={ruleForm.scopeType}
                onChange={e => setRuleForm(f => ({ ...f, scopeType: e.target.value as ScheduleRuleScopeType }))}
                className="px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
              >
                <option value="global">Global</option>
                <option value="role">Per Role</option>
                <option value="contractor">Per Kontraktor</option>
                <option value="contractor_area">Kontraktor + Area</option>
              </select>
              <select
                value={ruleForm.rotationMode}
                onChange={e => setRuleForm(f => ({ ...f, rotationMode: e.target.value as RotationMode }))}
                className="px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
              >
                <option value="rotating">Rotating</option>
                <option value="fixed">Fixed</option>
              </select>
            </div>
            {(ruleForm.scopeType === 'role' || ruleForm.scopeType === 'contractor_area') && (
              <input
                type="text"
                placeholder="Role Code non-Installer (mis. dispatch, leader)"
                value={ruleForm.roleCode}
                onChange={e => setRuleForm(f => ({ ...f, roleCode: e.target.value }))}
                className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
              />
            )}
            {(ruleForm.scopeType === 'contractor' || ruleForm.scopeType === 'contractor_area') && (
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Nama Kontraktor"
                  value={ruleForm.contractorName}
                  onChange={e => setRuleForm(f => ({ ...f, contractorName: e.target.value }))}
                  className="px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
                />
                <input
                  type="text"
                  placeholder="Area"
                  value={ruleForm.area}
                  onChange={e => setRuleForm(f => ({ ...f, area: e.target.value }))}
                  className="px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
                />
              </div>
            )}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block mb-1 text-[11px] text-slate-500">Libur/Mgg</label>
                <input
                  type="number"
                  min={0}
                  max={4}
                  value={ruleForm.weeklyOffDays}
                  onChange={e => setRuleForm(f => ({ ...f, weeklyOffDays: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 tabular-nums"
                />
              </div>
              <div>
                <label className="block mb-1 text-[11px] text-slate-500">Min Aktif</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={ruleForm.minActiveStaff}
                  onChange={e => setRuleForm(f => ({ ...f, minActiveStaff: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 tabular-nums"
                />
              </div>
              <div>
                <label className="block mb-1 text-[11px] text-slate-500">Maks Off</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={ruleForm.maxConcurrentOff}
                  onChange={e => setRuleForm(f => ({ ...f, maxConcurrentOff: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 tabular-nums"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingRule || schemaMissing}
              className={`btn-3d-primary ${savingRule ? 'mj-btn-loading' : ''} w-full px-4 py-2.5 min-h-[42px] rounded-xl font-bold cursor-pointer`}
            >
              {savingRule ? 'Menyimpan...' : 'Simpan Aturan'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3">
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
                      Scope: {r.scopeType}{r.roleCode ? ` (${r.roleCode})` : ''} · Mode: {r.rotationMode} · {r.weeklyOffDays} hr/mgg · Min aktif {r.minActiveStaff} · Maks off {r.maxConcurrentOff}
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
                          onClick={async () => {
                            await deleteScheduleRule(r.id);
                            toast.success('Aturan jadwal dinonaktifkan.', 'Dinonaktifkan');
                            await loadWorkspaceData();
                          }}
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

          {/* SUBTAB: HARI LIBUR NASIONAL (SUPERADMIN) */}
          {settingsSubTab === 'holidays' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSaveHoliday}
            className="lg:col-span-5 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3 text-xs"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {holidayForm.id ? 'Ubah Hari Libur' : 'Tambah Hari Libur Nasional / Cuti Bersama'}
            </h2>
            <input
              type="date"
              value={holidayForm.holidayDate}
              onChange={e => setHolidayForm(f => ({ ...f, holidayDate: e.target.value }))}
              required
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
            />
            <input
              type="text"
              placeholder="Nama Hari Libur (mis. Hari Kemerdekaan RI)"
              value={holidayForm.name}
              onChange={e => setHolidayForm(f => ({ ...f, name: e.target.value }))}
              required
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
            />
            <select
              value={holidayForm.holidayType}
              onChange={e => setHolidayForm(f => ({ ...f, holidayType: e.target.value as HolidayType }))}
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15"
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
                className="w-4 h-4 accent-[#7342FF]"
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

          <div className="lg:col-span-7 rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-3">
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
                        onClick={async () => {
                          await deleteNationalHoliday(h.id);
                          toast.success('Hari libur dinonaktifkan.', 'Dinonaktifkan');
                          await loadWorkspaceData();
                        }}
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

          {/* SUBTAB: STATISTIK (SUPERADMIN) */}
          {settingsSubTab === 'statistics' && statistics && (
            <section className="rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#140B29]">
              <div className="text-slate-500 dark:text-[#A78BFA]">Total Staf</div>
              <div className="text-xl font-bold tabular-nums mt-1">{statistics.quotaSummary.staffCount}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#140B29]">
              <div className="text-slate-500 dark:text-[#A78BFA]">Cuti Terpakai</div>
              <div className="text-xl font-bold tabular-nums mt-1">{statistics.quotaSummary.totalUsedCutiDays} hari</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#140B29]">
              <div className="text-slate-500 dark:text-[#A78BFA]">Sisa Cuti Global</div>
              <div className="text-xl font-bold tabular-nums mt-1">{statistics.quotaSummary.totalRemainingCutiDays} hari</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#140B29]">
              <div className="text-slate-500 dark:text-[#A78BFA]">Pending Approval</div>
              <div className="text-xl font-bold tabular-nums mt-1 text-amber-600 dark:text-amber-300">
                {statistics.requestsByStatus.PENDING}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-[#A78BFA]">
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
                    <td className="py-2 pr-3 font-semibold">{row.name}</td>
                    <td className="py-2 px-2 uppercase">{row.role}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.liburDays}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.izinDays}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.sakitDays}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.cutiUsedDays}</td>
                    <td className="py-2 pl-2 text-right font-bold tabular-nums">{row.cutiRemainingDays}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            </section>
          )}
        </div>
      )}

      {/* MODAL PENGATURAN LIBUR STAFF (DIBUKA DARI TOOLBAR TABEL JADWAL) */}
      {showLeaveSettingsModal && (isLeader || isSuperAdmin) && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-4 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-start gap-2 leading-snug break-normal">
                  <SlidersHorizontal className="w-4 h-4 mt-1 shrink-0 text-[#7342FF] dark:text-[#D8B4FE]" />
                  <span>Pengaturan Libur Staff</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5 leading-relaxed">
                  Atur periode, cakupan tim, rotasi G1–G4, aturan hari OFF, kuota aktif minimum, dan ketentuan libur nasional.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLeaveSettingsModal(false)}
                className="btn-3d-icon min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup Pengaturan Libur Staff"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Pemilih Bagian Modal */}
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
              <button
                type="button"
                onClick={() => setLeaveSettingsSection('auto_config')}
                className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  leaveSettingsSection === 'auto_config'
                    ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-[#C4B5FD]'
                }`}
              >
                Aturan Jadwal &amp; Rotasi
              </button>
              <button
                type="button"
                onClick={() => setLeaveSettingsSection('direct_schedule')}
                className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  leaveSettingsSection === 'direct_schedule'
                    ? 'bg-white dark:bg-[#2B194D] text-[#5B21B6] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-[#C4B5FD]'
                }`}
              >
                Atur Jadwal Langsung (1 Staf)
              </button>
            </div>

            {leaveSettingsSection === 'auto_config' ? (
              <form onSubmit={handleSaveLeaveSettings} className="space-y-4 text-xs">
                {/* Preset Aturan Tersedia */}
                {activeRules.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/10 space-y-1.5">
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF]">
                      Aturan Jadwal Terdaftar
                    </label>
                    <select
                      value={selectedConfigRuleId}
                      onChange={e => handleApplyRulePreset(e.target.value)}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                    >
                      <option value="">-- Gunakan Konfigurasi Aktif Saat Ini --</option>
                      {activeRules.map(r => (
                        <option key={r.id} value={r.id}>
                          {r.ruleName} ({r.rotationMode} · min aktif {r.minActiveStaff} · maks off {r.maxConcurrentOff})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Periode Jadwal */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Periode Mulai
                    </label>
                    <input
                      type="date"
                      value={autoStartDate}
                      onChange={e => {
                        setAutoStartDate(e.target.value);
                        if (e.target.value > autoEndDate) setAutoEndDate(e.target.value);
                      }}
                      required
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Periode Selesai
                    </label>
                    <input
                      type="date"
                      value={autoEndDate}
                      min={autoStartDate}
                      onChange={e => setAutoEndDate(e.target.value)}
                      required
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {/* Contractor, Area & Pemilihan Staff/Role */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Contractor
                    </label>
                    {isSuperAdmin ? (
                      <select
                        value={filterContractor}
                        onChange={e => setFilterContractor(e.target.value)}
                        className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                      >
                        <option value="">Semua Kontraktor</option>
                        {contractorsList.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    ) : (
                      <div className="px-3 py-2 min-h-[40px] rounded-xl bg-slate-100 dark:bg-[#140B29] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-[#CEC0E8] flex items-center">
                        {currentUser.contractor || '-'}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Area
                    </label>
                    {isSuperAdmin ? (
                      <select
                        value={filterArea}
                        onChange={e => setFilterArea(e.target.value)}
                        className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                      >
                        <option value="">Semua Area</option>
                        {areasList.map(a => (
                          <option key={a} value={a}>{a}</option>
                        ))}
                      </select>
                    ) : (
                      <div className="px-3 py-2 min-h-[40px] rounded-xl bg-slate-100 dark:bg-[#140B29] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-[#CEC0E8] flex items-center">
                        {currentUser.area || 'Semua Area Cakupan'}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Target Staf ({manageableStaff.length} staf)
                    </label>
                    {isSuperAdmin ? (
                      <select
                        value={autoRoleFilter}
                        onChange={e => setAutoRoleFilter(e.target.value)}
                        className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                      >
                        <option value="">Semua Role Non-Installer</option>
                        {availableAutoRoleOptions.map(opt => (
                          <option key={opt.code} value={opt.code}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="px-3 py-2 min-h-[40px] rounded-xl bg-slate-100 dark:bg-[#140B29] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-[#CEC0E8] flex items-center">
                        Installer Cakupan ({manageableStaff.length})
                      </div>
                    )}
                  </div>
                </div>

                {isSuperAdmin && (
                  <div className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-100">
                    Superadmin berwenang mengatur jadwal <strong>non-Installer</strong>. Jadwal &amp; rotasi OFF Installer dikelola oleh masing-masing Leader (<strong>READ ONLY — MANAGED BY LEADER</strong>).
                  </div>
                )}

                {/* Info Siklus Rotasi G1–G4 */}
                <div className="p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-500/30 text-indigo-900 dark:text-indigo-100 space-y-1">
                  <div className="font-bold">Rotasi Grup G1–G4 (Siklus 8 Hari)</div>
                  <p className="text-[11px] opacity-90">
                    Acuan 1 Des 2026: G3 (1–2), G4 (3–4), G1 (5–6), G2 (7–8). Penetapan grup per staf dilakukan langsung dari kolom{' '}
                    <strong>NAMA / GRUP</strong> di Tabel Jadwal (klik badge G1–G4 atau tombol <strong>Atur</strong>).
                  </p>
                </div>

                {/* Aturan Rotasi, Libur/Minggu, Min Aktif, Maks Off */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Mode Rotasi
                    </label>
                    <select
                      value={autoRotationMode}
                      onChange={e => setAutoRotationMode(e.target.value as RotationMode)}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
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
                      min={1}
                      max={3}
                      value={autoWeeklyOffDays}
                      onChange={e => setAutoWeeklyOffDays(Number(e.target.value))}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Min Staf Aktif
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={autoMinActive}
                      onChange={e => setAutoMinActive(Number(e.target.value))}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                      Maks Libur Bersamaan
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={autoMaxOff}
                      onChange={e => setAutoMaxOff(Number(e.target.value))}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                </div>

                {autoRotationMode === 'fixed' && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-slate-700 dark:text-[#E9D5FF] mr-1">Hari OFF Tetap:</span>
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
                          className={`px-2.5 py-1.5 rounded-lg font-bold cursor-pointer ${
                            checked ? 'btn-3d-primary' : 'btn-3d-secondary'
                          }`}
                        >
                          {wd.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#E9D5FF]">
                    <input
                      type="checkbox"
                      checked={autoRespectHolidays}
                      onChange={e => setAutoRespectHolidays(e.target.checked)}
                      className="w-4 h-4 accent-[#7342FF]"
                    />
                    <span>Lewati Hari Libur Nasional saat Generate Jadwal</span>
                  </label>

                  {isSuperAdmin && (
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#E9D5FF]">
                      <input
                        type="checkbox"
                        checked={persistConfigAsRule}
                        onChange={e => setPersistConfigAsRule(e.target.checked)}
                        className="w-4 h-4 accent-[#7342FF]"
                      />
                      <span>
                        Simpan juga perubahan aturan non-Installer ini ke database ({selectedConfigRuleId ? 'Perbarui aturan terpilih' : 'Buat aturan baru'})
                      </span>
                    </label>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowLeaveSettingsModal(false)}
                    className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={savingLeaveSettings || schemaMissing}
                    className={`btn-3d-primary ${savingLeaveSettings ? 'mj-btn-loading' : ''} px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer`}
                  >
                    {savingLeaveSettings ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleDirectScheduleSubmit} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                    Pilih Staf ({manageableStaff.length} tersedia)
                  </label>
                  <select
                    value={directUserId}
                    onChange={e => setDirectUserId(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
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
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                  >
                    <option value="LIBUR">LIBUR (Non-Kuota)</option>
                    <option value="IZIN">IZIN (Non-Kuota)</option>
                    <option value="CUTI">CUTI (Potong Kuota)</option>
                    <option value="SAKIT">SAKIT (Non-Kuota)</option>
                  </select>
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
                      className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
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
                      className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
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
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowLeaveSettingsModal(false)}
                    className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={directSubmitting || schemaMissing || manageableStaff.length === 0}
                    className={`btn-3d-primary ${directSubmitting ? 'mj-btn-loading' : ''} flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer`}
                  >
                    <CalendarPlus className="w-3.5 h-3.5 text-white" />
                    <span>{directSubmitting ? 'Menyimpan...' : 'Tetapkan Jadwal Langsung'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL PREVIEW & PUBLISH GENERATE JADWAL */}
      {showAutoPreviewModal && autoPreviewResult && (isLeader || isSuperAdmin) && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-4 sm:p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-start gap-2 leading-snug break-normal">
                  <Sparkles className="w-4 h-4 mt-1 shrink-0 text-[#7342FF] dark:text-[#D8B4FE]" />
                  <span>Preview Generate Jadwal</span>
                </h3>
                <p className="text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums leading-relaxed">
                  Periode {formatIndonesianDateShort(autoPreviewResult.dateFrom)} s.d.{' '}
                  {formatIndonesianDateShort(autoPreviewResult.dateTo)} · Mode: {autoRotationMode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAutoPreviewModal(false)}
                className="btn-3d-icon min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup Preview Jadwal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Status Validasi & Ringkasan */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Staf Dievaluasi</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {autoPreviewResult.totalStaffEvaluated}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Jadwal OFF Usulan</div>
                <div className="text-lg font-bold text-sky-600 dark:text-sky-300 tabular-nums mt-0.5">
                  {autoPreviewResult.proposedCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Konflik / Peringatan</div>
                <div
                  className={`text-lg font-bold tabular-nums mt-0.5 ${
                    autoPreviewResult.warnings.length > 0
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-emerald-600 dark:text-emerald-300'
                  }`}
                >
                  {autoPreviewResult.warnings.length}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Status Validasi</div>
                <div className="mt-1 flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {autoPreviewResult.proposedCount === 0
                      ? 'Kosong'
                      : autoPreviewResult.warnings.length > 0
                      ? 'Ada Catatan'
                      : 'Siap Publish'}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-100">
              Publikasi menggunakan jalur resmi sistem dan <strong>tidak akan menimpa</strong> CUTI, IZIN, SAKIT, atau edit manual terlindungi yang sudah tersimpan.
            </div>

            {/* Konflik & Peringatan Kekurangan Staff */}
            {autoPreviewResult.warnings.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-bold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Konflik &amp; Peringatan Coverage ({autoPreviewResult.warnings.length})</span>
                </div>
                <div className="max-h-36 overflow-y-auto p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 space-y-1 text-amber-900 dark:text-amber-100">
                  {autoPreviewResult.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-amber-200/70 dark:bg-amber-500/30 text-[10px] font-bold shrink-0">
                        {w.reasonCode === 'EXISTING_SCHEDULE_CONFLICT'
                          ? 'TERLINDUNGI'
                          : w.reasonCode === 'MIN_ACTIVE_STAFF_GUARD'
                          ? 'MIN AKTIF'
                          : w.reasonCode === 'MAX_CONCURRENT_OFF_GUARD'
                          ? 'MAKS OFF'
                          : 'LIBUR NASIONAL'}
                      </span>
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Coverage per Tanggal */}
            {autoPreviewDailyCoverage.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-bold text-slate-900 dark:text-white">
                  Coverage per Tanggal ({autoPreviewDailyCoverage.length} hari)
                </div>
                <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/10">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 dark:bg-[#140B29] text-slate-500 dark:text-[#A78BFA]">
                      <tr>
                        <th className="py-2 px-3">Tanggal</th>
                        <th className="py-2 px-3 text-right">Slot OFF</th>
                        <th className="py-2 px-3 text-right">Min Staf Aktif</th>
                        <th className="py-2 px-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                      {autoPreviewDailyCoverage.map(cov => (
                        <tr key={cov.date}>
                          <td className="py-1.5 px-3 font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatIndonesianDateShort(cov.date)}
                          </td>
                          <td className="py-1.5 px-3 text-right tabular-nums">{cov.offProposed} staf</td>
                          <td className="py-1.5 px-3 text-right tabular-nums">
                            {cov.minActiveRemaining}/{cov.maxPoolSize} aktif
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                cov.hasWarning
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200'
                              }`}
                            >
                              {cov.hasWarning ? 'Perlu Cek' : 'Aman'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Distribusi Jadwal Staff */}
            {autoPreviewResult.items.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-bold text-slate-900 dark:text-white">
                  Distribusi Jadwal OFF Staff ({autoPreviewResult.items.length} slot)
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-white/10 rounded-xl border border-slate-200 dark:border-white/10 px-3">
                  {autoPreviewResult.items.map((it, idx) => (
                    <div key={`${it.userId}-${it.scheduleDate}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900 dark:text-white">{it.userName}</span>
                        <span className="text-slate-500 dark:text-[#CEC0E8] ml-1.5">
                          ({it.contractor || '-'} / {it.area || '-'})
                        </span>
                      </div>
                      <div className="tabular-nums text-slate-700 dark:text-[#E9D5FF] shrink-0">
                        {formatIndonesianDateShort(it.scheduleDate)} · Aktif: {it.activeAfterAssign}/{it.poolSize}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => {
                  setShowAutoPreviewModal(false);
                  handleOpenLeaveSettings();
                }}
                className="btn-3d-lilac px-3.5 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer"
              >
                Ubah Pengaturan Libur
              </button>
              <button
                type="button"
                onClick={() => setShowAutoPreviewModal(false)}
                className="btn-3d-secondary px-3.5 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer"
              >
                Tutup
              </button>
              {autoPreviewResult.items.length > 0 && (
                <button
                  type="button"
                  disabled={autoPublishing}
                  onClick={() => void handleAutoPublish()}
                  className={`btn-3d-primary ${autoPublishing ? 'mj-btn-loading' : ''} px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer`}
                >
                  {autoPublishing
                    ? 'Mempublikasikan...'
                    : `Publish ${autoPreviewResult.proposedCount} Jadwal Libur`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL TOLAK PENGAJUAN */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Tolak Pengajuan {rejectTarget.userNameSnapshot}
            </h3>
            <p className="text-xs text-slate-600 dark:text-[#CEC0E8]">
              {rejectTarget.leaveType} ({rejectTarget.startDate} s.d. {rejectTarget.endDate})
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Alasan Penolakan (Min. 3 Karakter)</label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                required
                minLength={3}
                placeholder="Jelaskan alasan penolakan..."
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyRequestId === rejectTarget.id}
                className="btn-3d-danger px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
              >
                Konfirmasi Tolak
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
