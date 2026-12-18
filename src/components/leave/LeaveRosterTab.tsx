import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { useModalLayerInfo } from '../../hooks/useModalLayer';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import {
  formatIndonesianDateShort,
  formatRosterTeamTitle,
  getLeaveRoster,
  getStaffRoleBadgeMeta,
  publishLeaveRosterMonth,
  resetLeaveRoster,
  StaffLeaveApiError,
  updateLeaveRoster
} from '../../services/staffLeaveClient';
import { downloadRosterExcelFile } from '../../utils/rosterExcelExport';
import type {
  LeaveGroup,
  LeaveRosterResponse,
  ResetRosterResponse,
  RosterCell,
  RosterStaffRow
} from '../../types/staffLeave';

interface LeaveRosterTabProps {
  yearMonth: string;
  onShiftMonth: (delta: number) => void;
  todayDate: string;
  isSuperAdmin: boolean;
  filterContractor: string;
  filterArea: string;
  onChangeTeam?: (contractor: string, area: string) => void;
  refreshSignal?: number;
  canManageSchedule?: boolean;
  onOpenLeaveSettings?: () => void;
  onTriggerGenerateSchedule?: () => void;
  generatingSchedule?: boolean;
  onRosterMutated?: () => void;
}

const CELL_STYLES: Record<RosterCell['code'], string> = {
  OFF: 'bg-[#F5EEFF] text-[#7135B5] dark:bg-[#7135B5]/35 dark:text-[#FDF7FF] font-bold',
  CUTI: 'bg-violet-200/90 text-violet-950 dark:bg-violet-500/45 dark:text-white font-bold',
  IZIN: 'bg-amber-100 text-amber-900 dark:bg-amber-500/35 dark:text-amber-100 font-bold',
  SAKIT: 'bg-rose-100 text-[#93000A] dark:bg-[#93000A]/45 dark:text-rose-100 font-bold',
  WORK: 'bg-white/95 text-slate-400 dark:bg-[#160D29]/85 dark:text-slate-500'
};

export const LeaveRosterTab: React.FC<LeaveRosterTabProps> = ({
  yearMonth,
  onShiftMonth,
  todayDate,
  isSuperAdmin,
  filterContractor,
  filterArea,
  onChangeTeam,
  refreshSignal,
  canManageSchedule = false,
  onOpenLeaveSettings,
  onTriggerGenerateSchedule,
  generatingSchedule = false,
  onRosterMutated
}) => {
  const { toast } = useToast();

  const [roster, setRoster] = useState<LeaveRosterResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [publishingMonth, setPublishingMonth] = useState<boolean>(false);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [staffSearch, setStaffSearch] = useState<string>('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | '1' | '2' | '3' | '4' | 'NONE'>('ALL');

  const [editingCell, setEditingCell] = useState<{
    staff: RosterStaffRow;
    cell: RosterCell;
  } | null>(null);
  const [cellReason, setCellReason] = useState<string>('');
  const [savingCell, setSavingCell] = useState<boolean>(false);

  const [editingGroupStaff, setEditingGroupStaff] = useState<RosterStaffRow | null>(null);
  const [savingGroup, setSavingGroup] = useState<boolean>(false);

  const [showResetModal, setShowResetModal] = useState<boolean>(false);
  const [resetTargetUserId, setResetTargetUserId] = useState<string>('');
  const [resetReason, setResetReason] = useState<string>('');
  const [resetPreview, setResetPreview] = useState<ResetRosterResponse | null>(null);
  const [loadingResetPreview, setLoadingResetPreview] = useState<boolean>(false);
  const [resettingRoster, setResettingRoster] = useState<boolean>(false);

  // Mobile per-staff calendar drawer & Contextual bulk selection
  const [mobileDetailStaff, setMobileDetailStaff] = useState<RosterStaffRow | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkDate, setBulkDate] = useState<string>(todayDate);
  const [bulkSaving, setBulkSaving] = useState<boolean>(false);

  const editCellDialogRef = useRef<HTMLDivElement | null>(null);
  const editGroupDialogRef = useRef<HTMLDivElement | null>(null);
  const resetDialogRef = useRef<HTMLDivElement | null>(null);
  const mobileStaffDialogRef = useRef<HTMLDivElement | null>(null);

  const isMobileStaffOpen = Boolean(mobileDetailStaff && roster);
  const isEditCellOpen = Boolean(editingCell);
  const isEditGroupOpen = Boolean(editingGroupStaff);
  const isResetModalOpen = Boolean(showResetModal && roster);

  const mobileStaffLayer = useModalLayerInfo(isMobileStaffOpen, { tier: 'modal', lockScroll: true });
  const editCellLayer = useModalLayerInfo(isEditCellOpen, { tier: 'nested', lockScroll: true });
  const editGroupLayer = useModalLayerInfo(isEditGroupOpen, { tier: 'nested', lockScroll: true });
  const resetModalLayer = useModalLayerInfo(isResetModalOpen, { tier: 'nested', lockScroll: true });

  useDialogA11y({
    isOpen: isMobileStaffOpen,
    containerRef: mobileStaffDialogRef,
    onClose: () => setMobileDetailStaff(null),
    canClose: true,
    layerId: mobileStaffLayer.layerId,
    trapFocus: true,
    restoreFocus: true
  });
  useDialogA11y({
    isOpen: isEditCellOpen,
    containerRef: editCellDialogRef,
    onClose: () => setEditingCell(null),
    canClose: !savingCell,
    layerId: editCellLayer.layerId,
    trapFocus: true,
    restoreFocus: true
  });
  useDialogA11y({
    isOpen: isEditGroupOpen,
    containerRef: editGroupDialogRef,
    onClose: () => setEditingGroupStaff(null),
    canClose: !savingGroup,
    layerId: editGroupLayer.layerId,
    trapFocus: true,
    restoreFocus: true
  });
  useDialogA11y({
    isOpen: isResetModalOpen,
    containerRef: resetDialogRef,
    onClose: () => setShowResetModal(false),
    canClose: !resettingRoster,
    layerId: resetModalLayer.layerId,
    trapFocus: true,
    restoreFocus: true
  });

  const loadRoster = useCallback(async () => {
    setLoading(true);
    setSchemaMissing(false);
    setErrorMsg(null);
    try {
      const data = await getLeaveRoster({
        month: yearMonth,
        contractor: isSuperAdmin && filterContractor ? filterContractor : undefined,
        area: isSuperAdmin && filterArea ? filterArea : undefined
      });
      setRoster(data);
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      setErrorMsg(err?.message || 'Gagal memuat Tabel Jadwal staf.');
    } finally {
      setLoading(false);
    }
  }, [yearMonth, isSuperAdmin, filterContractor, filterArea]);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster, refreshSignal]);

  const filteredStaffRows = useMemo(() => {
    const rows = roster?.staffRows || [];
    const q = staffSearch.trim().toLowerCase();
    return rows.filter(staff => {
      if (groupFilter === 'NONE' && staff.leaveGroup !== null) return false;
      if (groupFilter !== 'ALL' && groupFilter !== 'NONE' && String(staff.leaveGroup || '') !== groupFilter) {
        return false;
      }
      if (!q) return true;
      return (
        staff.name.toLowerCase().includes(q) ||
        staff.username.toLowerCase().includes(q) ||
        (staff.contractor || '').toLowerCase().includes(q) ||
        (staff.area || '').toLowerCase().includes(q) ||
        (staff.role || '').toLowerCase().includes(q)
      );
    });
  }, [roster?.staffRows, staffSearch, groupFilter]);

  const titleText = useMemo(() => {
    if (roster) return formatRosterTeamTitle(roster.teamLabel, roster.month);
    const fallbackTeam = [filterContractor, filterArea].filter(Boolean).join(' - ') || 'SEMUA TIM';
    return formatRosterTeamTitle(fallbackTeam, yearMonth);
  }, [roster, filterContractor, filterArea, yearMonth]);

  const selectedTeamKey = useMemo(() => {
    if (!filterContractor && !filterArea) return '';
    return `${filterContractor.trim().toLowerCase().replace(/\s+/g, ' ')}::${filterArea.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  }, [filterContractor, filterArea]);

  const handleTeamSelect = (key: string) => {
    if (!onChangeTeam) return;
    if (!key) {
      onChangeTeam('', '');
      return;
    }
    const found = roster?.availableTeams.find(t => t.key === key);
    if (found) {
      onChangeTeam(found.contractor, found.area);
    }
  };

  const handleExportExcel = () => {
    if (!roster) return;
    try {
      const fname = downloadRosterExcelFile(roster);
      toast.success(`File ${fname} berhasil diunduh.`, 'Ekspor Excel');
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengekspor file Excel.', 'Gagal Ekspor');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const manageableRosterRows = useMemo(() => {
    const rows = roster?.staffRows || [];
    return rows.filter(staff => {
      if (!roster?.canEdit || roster.isSelfOnly) return false;
      if (typeof staff.canManage === 'boolean') return staff.canManage;
      return isSuperAdmin
        ? String(staff.role || '').toLowerCase() !== 'installer'
        : String(staff.role || '').toLowerCase() === 'installer';
    });
  }, [roster?.staffRows, roster?.canEdit, roster?.isSelfOnly, isSuperAdmin]);

  const hasManageableRows = manageableRosterRows.length > 0;
  const manageableIdSet = useMemo(
    () => new Set(manageableRosterRows.map(r => r.userId)),
    [manageableRosterRows]
  );

  // Keep selected IDs strictly valid against current manageable rows
  const validSelectedIds = useMemo(
    () => selectedUserIds.filter(id => manageableIdSet.has(id)),
    [selectedUserIds, manageableIdSet]
  );

  useEffect(() => {
    if (roster?.dates && roster.dates.length > 0) {
      const hasTodayInMonth = roster.dates.some(d => d.dateStr === todayDate);
      setBulkDate(hasTodayInMonth ? todayDate : roster.dates[0].dateStr);
    }
  }, [roster?.month, roster?.dates, todayDate]);

  useEffect(() => {
    if (mobileDetailStaff && roster?.staffRows) {
      const fresh = roster.staffRows.find(r => r.userId === mobileDetailStaff.userId) || null;
      setMobileDetailStaff(fresh);
    }
  }, [roster?.staffRows, mobileDetailStaff]);

  const monthCoverageOverview = useMemo(() => {
    const list = roster?.dailySummary || [];
    if (list.length === 0) return null;
    const todayEntry = list.find(d => d.date === todayDate);
    const minEntry = list.reduce((min, d) => (d.activeCount < min.activeCount ? d : min), list[0]);
    const shortageDays = list.filter(d => d.isBelowMinActive).length;
    const avgPct = Math.round(list.reduce((s, d) => s + d.activePercentage, 0) / list.length);
    return { todayEntry, minEntry, shortageDays, avgPct };
  }, [roster?.dailySummary, todayDate]);

  const toggleSelectRow = (userId: string) => {
    if (!manageableIdSet.has(userId)) return;
    setSelectedUserIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const toggleSelectAllManageable = () => {
    const visibleManageable = filteredStaffRows
      .filter(r => manageableIdSet.has(r.userId))
      .map(r => r.userId);
    if (visibleManageable.length === 0) return;
    const allSelected = visibleManageable.every(id => validSelectedIds.includes(id));
    if (allSelected) {
      setSelectedUserIds(prev => prev.filter(id => !visibleManageable.includes(id)));
    } else {
      setSelectedUserIds(prev => Array.from(new Set([...prev, ...visibleManageable])));
    }
  };

  const handleBulkGroupAssign = async (groupVal: LeaveGroup) => {
    if (validSelectedIds.length === 0 || bulkSaving) return;
    setBulkSaving(true);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const uid of validSelectedIds) {
        try {
          await updateLeaveRoster({ targetUserId: uid, leaveGroup: groupVal });
          okCount += 1;
        } catch {
          failCount += 1;
        }
      }
      if (okCount > 0) {
        toast.success(
          `${okCount} staf berhasil dipindahkan ke Grup G${groupVal}${failCount > 0 ? ` (${failCount} gagal)` : ''}.`,
          'Bulk Grup Diperbarui'
        );
      } else {
        toast.error('Gagal memperbarui grup untuk staf terpilih.', 'Gagal');
      }
      setSelectedUserIds([]);
      await loadRoster();
      onRosterMutated?.();
    } finally {
      setBulkSaving(false);
    }
  };

  const handleBulkDateStatus = async (status: 'OFF' | 'WORK' | 'RESET') => {
    if (validSelectedIds.length === 0 || !bulkDate || bulkSaving) return;
    setBulkSaving(true);
    let okCount = 0;
    let skipCount = 0;
    try {
      for (const uid of validSelectedIds) {
        try {
          await updateLeaveRoster({
            targetUserId: uid,
            date: bulkDate,
            status,
            reason: `Bulk ${status} (${formatIndonesianDateShort(bulkDate)})`
          });
          okCount += 1;
        } catch {
          skipCount += 1;
        }
      }
      if (okCount > 0) {
        toast.success(
          `${okCount} staf diperbarui menjadi ${status} pada ${formatIndonesianDateShort(bulkDate)}${
            skipCount > 0 ? ` (${skipCount} dilewati karena terproteksi)` : ''
          }.`,
          'Bulk Jadwal Diperbarui'
        );
      } else {
        toast.warning('Tidak ada perubahan yang dapat diterapkan (sel mungkin terproteksi).', 'Bulk Jadwal');
      }
      await loadRoster();
      onRosterMutated?.();
    } finally {
      setBulkSaving(false);
    }
  };

  const loadResetPreview = useCallback(
    async (targetUid: string) => {
      if (!roster) return;
      setLoadingResetPreview(true);
      try {
        const preview = await resetLeaveRoster({
          month: roster.month,
          targetUserId: targetUid || undefined,
          contractor: isSuperAdmin && filterContractor ? filterContractor : undefined,
          area: isSuperAdmin && filterArea ? filterArea : undefined,
          dryRun: true
        });
        setResetPreview(preview);
      } catch (err: any) {
        if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
          setSchemaMissing(true);
        }
        setResetPreview(null);
        toast.error(err?.message || 'Gagal menghitung pratinjau reset jadwal.', 'Gagal Pratinjau');
      } finally {
        setLoadingResetPreview(false);
      }
    },
    [roster, isSuperAdmin, filterContractor, filterArea, toast]
  );

  const handleOpenResetModal = (targetUid = '') => {
    if (!roster || !roster.canEdit || roster.isSelfOnly || !hasManageableRows) return;
    if (targetUid && !manageableRosterRows.some(r => r.userId === targetUid)) {
      toast.warning('Jadwal Installer dikelola oleh Leader (READ ONLY).', 'Akses Dibatasi');
      return;
    }
    setResetTargetUserId(targetUid);
    setResetReason('');
    setResetPreview(null);
    setShowResetModal(true);
    void loadResetPreview(targetUid);
  };

  const handleConfirmReset = async () => {
    if (!roster || resettingRoster) return;
    setResettingRoster(true);
    try {
      const res = await resetLeaveRoster({
        month: roster.month,
        targetUserId: resetTargetUserId || undefined,
        contractor: isSuperAdmin && filterContractor ? filterContractor : undefined,
        area: isSuperAdmin && filterArea ? filterArea : undefined,
        dryRun: false,
        reason: resetReason.trim() || undefined
      });
      toast.success(
        `Reset ${res.monthLabel} ${res.year}: ${res.resetCount} jadwal direset (manual=${res.resetManualCount}, otomatis=${res.resetAutoCount}, terlindungi aman=${res.skippedProtectedCount}, gagal=${res.failedCount}).`,
        'Reset Jadwal Berhasil'
      );
      setShowResetModal(false);
      setResetPreview(null);
      setResetReason('');
      await loadRoster();
      onRosterMutated?.();
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      toast.error(err?.message || 'Gagal mereset jadwal staf.', 'Gagal Reset');
    } finally {
      setResettingRoster(false);
    }
  };

  const handlePublishMonth = async () => {
    if (!roster || publishingMonth) return;
    setPublishingMonth(true);
    try {
      const res = await publishLeaveRosterMonth({
        month: roster.month,
        contractor: isSuperAdmin && filterContractor ? filterContractor : undefined,
        area: isSuperAdmin && filterArea ? filterArea : undefined
      });
      toast.success(
        `Jadwal ${roster.monthLabel} ${roster.year}: ${res.publishedCount} slot OFF baru dipublikasikan (${res.alreadyPublishedCount} sudah aktif, ${res.skippedProtectedCount} CUTI/IZIN/SAKIT aman).`,
        'Jadwal Bulan Dipublikasikan'
      );
      await loadRoster();
      onRosterMutated?.();
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      toast.error(err?.message || 'Gagal mempublikasikan jadwal bulan ini.', 'Gagal Publikasi');
    } finally {
      setPublishingMonth(false);
    }
  };

  const handleSaveGroup = async (groupVal: LeaveGroup | null) => {
    if (!editingGroupStaff) return;
    setSavingGroup(true);
    try {
      await updateLeaveRoster({
        targetUserId: editingGroupStaff.userId,
        leaveGroup: groupVal
      });
      toast.success(
        groupVal
          ? `${editingGroupStaff.name} ditetapkan ke Grup G${groupVal}.`
          : `Grup ${editingGroupStaff.name} dikosongkan (tanpa grup).`,
        'Grup Diperbarui'
      );
      setEditingGroupStaff(null);
      await loadRoster();
      onRosterMutated?.();
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      toast.error(err?.message || 'Gagal memperbarui grup staf.', 'Gagal');
    } finally {
      setSavingGroup(false);
    }
  };

  const handleSaveCell = async (status: 'OFF' | 'WORK' | 'RESET') => {
    if (!editingCell) return;
    setSavingCell(true);
    try {
      await updateLeaveRoster({
        targetUserId: editingCell.staff.userId,
        date: editingCell.cell.date,
        status,
        reason: cellReason.trim() || undefined
      });
      toast.success(
        status === 'OFF'
          ? `${editingCell.staff.name} (${editingCell.cell.date}) diubah menjadi OFF.`
          : status === 'WORK'
          ? `${editingCell.staff.name} (${editingCell.cell.date}) diubah menjadi MASUK.`
          : `${editingCell.staff.name} (${editingCell.cell.date}) dikembalikan ke pola 8 hari.`,
        'Jadwal Diperbarui'
      );
      setEditingCell(null);
      setCellReason('');
      await loadRoster();
      onRosterMutated?.();
    } catch (err: any) {
      if (err instanceof StaffLeaveApiError && err.isSchemaMissing) {
        setSchemaMissing(true);
      }
      toast.error(err?.message || 'Gagal mengubah sel jadwal.', 'Gagal');
    } finally {
      setSavingCell(false);
    }
  };

  const activeHolidays = useMemo(
    () => (roster?.holidays || []).filter(h => h.isActive),
    [roster?.holidays]
  );

  return (
    <section className="mj-roster-print-area rounded-2xl bg-white/95 dark:bg-[#1E1238]/90 border border-[var(--theme-border)] dark:border-white/10 p-4 sm:p-5 shadow-sm space-y-4">
      {/* Header Judul + Kontrol Bulan, Tim, Pengaturan Libur, Generate & Ekspor */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              {titleText}
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5">
              Pola siklus 8 hari (2 hari libur berurutan per grup G1–G4, acuan 1 Des 2026 = G3).{' '}
              {roster?.canEdit
                ? isSuperAdmin
                  ? 'Ketuk sel staf non-Installer untuk mengubah status OFF/MASUK (baris Installer READ ONLY — dikelola Leader; CUTI/IZIN/SAKIT tidak dapat ditimpa).'
                  : 'Ketuk sel untuk mengubah status OFF/MASUK (CUTI/IZIN/SAKIT disetujui tidak dapat ditimpa).'
                : 'Mode baca saja.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {canManageSchedule && onOpenLeaveSettings && (
              <button
                type="button"
                onClick={onOpenLeaveSettings}
                disabled={schemaMissing}
                className="btn-3d-lilac flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#D8B4FE]" />
                <span>Pengaturan Libur Staff</span>
              </button>
            )}

            {canManageSchedule && onTriggerGenerateSchedule && (
              <button
                type="button"
                onClick={onTriggerGenerateSchedule}
                disabled={generatingSchedule || schemaMissing}
                className={`btn-3d-primary ${generatingSchedule ? 'mj-btn-loading' : ''} flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap`}
              >
                <Sparkles className={`w-3.5 h-3.5 text-white ${generatingSchedule ? 'animate-spin' : ''}`} />
                <span>{generatingSchedule ? 'Menyiapkan Preview...' : 'Generate Jadwal'}</span>
              </button>
            )}

            {canManageSchedule && roster?.canEdit && !roster.isSelfOnly && (
              <button
                type="button"
                onClick={() => handleOpenResetModal('')}
                disabled={loading || resettingRoster || schemaMissing || !hasManageableRows}
                className="btn-3d-danger flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-white" />
                <span>Reset Jadwal</span>
              </button>
            )}

            {/* Pemilih Bulan */}
            <div className="flex items-center gap-1 rounded-xl bg-slate-100/90 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 p-1">
              <button
                type="button"
                onClick={() => onShiftMonth(-1)}
                className="btn-3d-icon min-h-[36px] min-w-[36px] p-1.5 cursor-pointer"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 text-xs font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                {roster ? `${roster.monthLabel} ${roster.year}` : yearMonth}
              </span>
              <button
                type="button"
                onClick={() => onShiftMonth(1)}
                className="btn-3d-icon min-h-[36px] min-w-[36px] p-1.5 cursor-pointer"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!roster || loading}
              className="btn-3d-lilac flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#D8B4FE]" />
              <span>Ekspor Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={!roster || loading}
              className="btn-3d-secondary flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#D8B4FE]" />
              <span>Cetak / PDF</span>
            </button>

            <button
              type="button"
              onClick={() => void loadRoster()}
              disabled={loading}
              className={`btn-3d-icon p-2 min-h-[40px] min-w-[40px] rounded-xl cursor-pointer ${loading ? 'mj-btn-loading' : ''}`}
              aria-label="Muat ulang Tabel Jadwal"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Bar Pencarian, Filter Tim, Filter Grup & Publikasi Siklus Bulan */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 print:hidden">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[190px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#A78BFA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={staffSearch}
                onChange={e => setStaffSearch(e.target.value)}
                placeholder="Cari nama staf, area, atau vendor..."
                aria-label="Cari staf di Tabel Jadwal"
                className="w-full pl-8 pr-3 py-2 min-h-[40px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#A78BFA]/70"
              />
            </div>

            <select
              value={groupFilter}
              onChange={e => setGroupFilter(e.target.value as typeof groupFilter)}
              aria-label="Filter Grup Jadwal"
              className="px-3 py-2 min-h-[40px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-800 dark:text-white"
            >
              <option value="ALL">Semua Grup ({roster?.staffRows.length ?? 0})</option>
              <option value="1">Grup G1</option>
              <option value="2">Grup G2</option>
              <option value="3">Grup G3</option>
              <option value="4">Grup G4</option>
              <option value="NONE">Tanpa Grup</option>
            </select>

            {isSuperAdmin && roster && roster.availableTeams.length > 0 && onChangeTeam && (
              <select
                value={selectedTeamKey}
                onChange={e => handleTeamSelect(e.target.value)}
                aria-label="Pilih Tim Kontraktor dan Area"
                className="px-3 py-2 min-h-[40px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-800 dark:text-white max-w-[240px]"
              >
                <option value="">Semua Tim ({roster.availableTeams.reduce((s, t) => s + t.staffCount, 0)} staf)</option>
                {roster.availableTeams.map(team => (
                  <option key={team.key} value={team.key}>
                    {team.label} ({team.staffCount})
                  </option>
                ))}
              </select>
            )}
          </div>

          {roster?.canEdit && !roster.isSelfOnly && roster.expectedCycleOffCount > 0 && hasManageableRows && (
            <button
              type="button"
              onClick={() => void handlePublishMonth()}
              disabled={publishingMonth || loading || roster.publicationStatus === 'PUBLISHED'}
              className={`flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold whitespace-nowrap ${
                roster.publicationStatus === 'PUBLISHED'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-500/40 cursor-default'
                  : `btn-3d-primary ${publishingMonth ? 'mj-btn-loading' : ''} cursor-pointer`
              }`}
            >
              {roster.publicationStatus === 'PUBLISHED' ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Sudah Dipublikasikan</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5 text-white" />
                  <span>{publishingMonth ? 'Mempublikasikan...' : 'Publikasikan Jadwal Bulan Ini'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Ringkasan Coverage Langsung + Status Publikasi */}
      {roster && (
        <div className="space-y-2.5">
          {monthCoverageOverview && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Rata-rata Coverage Bulan</div>
                <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {monthCoverageOverview.avgPct}% aktif
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Coverage Terendah</div>
                <div
                  className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                    monthCoverageOverview.minEntry.isBelowMinActive
                      ? 'text-[#BA1A1A] dark:text-rose-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {monthCoverageOverview.minEntry.activeCount}/{monthCoverageOverview.minEntry.totalStaff} ({formatIndonesianDateShort(monthCoverageOverview.minEntry.date)})
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Hari Di Bawah Min ({roster.minActiveStaff})</div>
                <div
                  className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                    monthCoverageOverview.shortageDays > 0
                      ? 'text-[#BA1A1A] dark:text-rose-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {monthCoverageOverview.shortageDays} hari
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10">
                <div className="text-[11px] text-slate-500 dark:text-[#A380FE]">Status Publikasi</div>
                <div className="text-sm font-extrabold tabular-nums text-[#7135B5] dark:text-[#DAB9FF] mt-0.5">
                  {roster.publishedAutoOffCount}/{roster.expectedCycleOffCount} slot OFF
                </div>
              </div>
            </div>
          )}

          <div
            className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
              roster.publicationStatus === 'PUBLISHED'
                ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-100'
                : roster.publicationStatus === 'PARTIAL' || roster.publicationStatus === 'NOT_PUBLISHED'
                ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-100'
                : 'bg-slate-50 dark:bg-[#160D29] border-slate-200 dark:border-white/10 text-slate-700 dark:text-[#CEC0E8]'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2">
              {roster.publicationStatus === 'PUBLISHED' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-300 mt-0.5 sm:mt-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-300 mt-0.5 sm:mt-0" />
              )}
              <div>
                <span className="font-bold">
                  {roster.publicationStatus === 'PUBLISHED'
                    ? 'Status Bulan: Sudah Dipublikasikan'
                    : roster.publicationStatus === 'PARTIAL'
                    ? 'Status Bulan: Sebagian Dipublikasikan'
                    : roster.publicationStatus === 'NOT_PUBLISHED'
                    ? 'Status Bulan: Belum Dipublikasikan (Draf Siklus)'
                    : 'Status Bulan: Belum Ada Staf Bergrup (G1–G4)'}
                </span>
                <span className="ml-1.5 opacity-90">
                  {roster.publicationStatus === 'PUBLISHED'
                    ? `Semua ${roster.publishedAutoOffCount} slot OFF sudah aktif pada jadwal kerja resmi.`
                    : roster.publicationStatus === 'NO_GROUPED_CYCLE'
                    ? 'Tetapkan grup G1–G4 pada staf untuk mengaktifkan rotasi siklus.'
                    : `${roster.unpublishedCycleOffCount} slot OFF masih draf dan belum dipublikasikan.`}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Contextual Bulk Action Bar (hanya tampil ketika >= 1 baris valid dipilih) */}
      {validSelectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Aksi Massal Roster Terpilih"
          className="p-3 rounded-2xl bg-[#F5EEFF] dark:bg-[#2B194D] border border-[#7135B5]/40 dark:border-[#A380FE]/40 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs shadow-sm print:hidden"
        >
          <div className="flex items-center gap-2">
            <span className="px-2 py-1 rounded-lg bg-[#7135B5] text-white font-extrabold tabular-nums">
              {validSelectedIds.length} staf dipilih
            </span>
            <button
              type="button"
              onClick={() => setSelectedUserIds([])}
              className="text-xs font-bold text-[#7135B5] dark:text-[#DAB9FF] hover:underline cursor-pointer"
            >
              Batal Pilihan
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-[#CEC0E8] mr-1">Pindah Grup:</span>
            {([1, 2, 3, 4] as const).map(g => (
              <button
                key={g}
                type="button"
                disabled={bulkSaving}
                onClick={() => void handleBulkGroupAssign(g)}
                className="btn-3d-lilac px-2.5 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold cursor-pointer"
              >
                G{g}
              </button>
            ))}

            <span className="mx-1 text-slate-300 dark:text-white/20">|</span>

            <input
              type="date"
              value={bulkDate}
              min={roster?.dates?.[0]?.dateStr}
              max={roster?.dates?.[roster.dates.length - 1]?.dateStr}
              onChange={e => setBulkDate(e.target.value)}
              aria-label="Tanggal Aksi Massal"
              className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white dark:bg-[#160D29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white tabular-nums"
            />
            <button
              type="button"
              disabled={bulkSaving}
              onClick={() => void handleBulkDateStatus('OFF')}
              className="btn-3d-primary px-3 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold cursor-pointer"
            >
              Set OFF
            </button>
            <button
              type="button"
              disabled={bulkSaving}
              onClick={() => void handleBulkDateStatus('WORK')}
              className="btn-3d-success px-3 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold cursor-pointer"
            >
              Set MASUK
            </button>
          </div>
        </div>
      )}

      {/* Legenda Status Sel */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#F5EEFF] text-[#7135B5] dark:bg-[#7135B5]/35 dark:text-[#FDF7FF] font-semibold border border-[#DAB9FF]/60 dark:border-[#A380FE]/40">
          OFF · Dipublikasikan
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#FDF7FF] text-[#7135B5] dark:bg-[#7135B5]/15 dark:text-[#DAB9FF] border border-dashed border-[#A380FE] font-semibold">
          OFF · Draf (Belum Dipublikasikan)
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-violet-200/90 text-violet-950 dark:bg-violet-500/45 dark:text-white font-semibold">
          CUTI · Disetujui
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-amber-100 text-amber-900 dark:bg-amber-500/35 dark:text-amber-100 font-semibold">
          IZIN · Disetujui
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-rose-100 text-[#93000A] dark:bg-[#93000A]/45 dark:text-rose-100 font-semibold">
          SAKIT · Disetujui
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white dark:bg-[#160D29] border-2 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold">
          Garis Hijau · Edit Manual
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#FCE7EF] text-[#DC2626] dark:bg-[#3B1228] dark:text-[#FCA5A5] border border-[#F9A8D4] font-semibold">
          Libur Nasional
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-200 font-semibold">
          Merah · Aktif &lt; Min ({roster?.minActiveStaff ?? 1})
        </span>
      </div>

      {/* 503 Schema Not Initialized State */}
      {schemaMissing && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Tabel Jadwal &amp; Cuti Belum Diinisialisasi (503)</div>
              <p className="mt-0.5">
                Tabel cuti &amp; jadwal kerja staf (Migrasi 026) belum tersedia di database. Tabel Jadwal belum dapat dimuat atau diubah sampai tabel dibuat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadRoster()}
            className="btn-3d-primary px-3.5 py-2 min-h-[36px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Generic Error State */}
      {errorMsg && !schemaMissing && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadRoster()}
            className="btn-3d-danger px-3.5 py-2 min-h-[36px] rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !roster && !schemaMissing && !errorMsg && (
        <div className="space-y-2">
          <div className="h-10 rounded-xl bg-slate-200/70 dark:bg-white/5 animate-pulse" />
          {[1, 2, 3, 4, 5].map(n => (
            <div key={n} className="h-11 rounded-xl bg-slate-200/50 dark:bg-white/5 animate-pulse" />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && roster && roster.staffRows.length === 0 && (
        <div className="py-12 px-4 text-center rounded-2xl bg-slate-50 dark:bg-[#140B29]/70 border border-dashed border-slate-200 dark:border-white/15">
          <Users className="w-8 h-8 mx-auto text-slate-400 dark:text-[#A78BFA] mb-2" />
          <div className="text-sm font-bold text-slate-800 dark:text-white">
            Belum Ada Staf pada Tim Ini
          </div>
          <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-1">
            Pilih tim kontraktor/area lain atau pastikan staf aktif terdaftar pada cakupan Anda.
          </p>
        </div>
      )}

      {/* Filtered Empty State */}
      {!loading && roster && roster.staffRows.length > 0 && filteredStaffRows.length === 0 && (
        <div className="py-10 px-4 text-center rounded-2xl bg-slate-50 dark:bg-[#140B29]/70 border border-dashed border-slate-200 dark:border-white/15 space-y-2">
          <div className="text-sm font-bold text-slate-800 dark:text-white">
            Tidak Ada Staf yang Cocok dengan Filter
          </div>
          <p className="text-xs text-slate-500 dark:text-[#CEC0E8]">
            Ubah kata kunci pencarian atau pilih "Semua Grup" untuk melihat seluruh staf.
          </p>
          <button
            type="button"
            onClick={() => {
              setStaffSearch('');
              setGroupFilter('ALL');
            }}
            className="btn-3d-primary px-4 py-2 min-h-[38px] rounded-xl text-xs font-bold cursor-pointer"
          >
            Reset Filter Pencarian
          </button>
        </div>
      )}

      {/* MOBILE ROSTER CARDS (< md): Hindari tabel 31 hari sempit di mobile */}
      {roster && filteredStaffRows.length > 0 && (
        <div className="md:hidden space-y-2.5 print:hidden">
          {filteredStaffRows.map(staff => {
            const roleMeta = getStaffRoleBadgeMeta(staff.role);
            const subLocation = [staff.contractor, staff.area].filter(Boolean).join(' · ') || '-';
            const rowCanManage = Boolean(
              roster.canEdit &&
                !roster.isSelfOnly &&
                (typeof staff.canManage === 'boolean'
                  ? staff.canManage
                  : isSuperAdmin
                  ? String(staff.role || '').toLowerCase() !== 'installer'
                  : String(staff.role || '').toLowerCase() === 'installer')
            );
            const isSuperAdminReadOnlyInstaller = Boolean(
              !rowCanManage && isSuperAdmin && String(staff.role || '').toLowerCase() === 'installer'
            );
            const todayCell = staff.cells.find(c => c.date === todayDate);
            const offCount = staff.cells.filter(c => c.code === 'OFF').length;
            const leaveCount = staff.cells.filter(
              c => c.code === 'CUTI' || c.code === 'IZIN' || c.code === 'SAKIT'
            ).length;
            const isSelected = validSelectedIds.includes(staff.userId);

            return (
              <div
                key={`mob-${staff.userId}`}
                className="p-3.5 rounded-2xl bg-[#FDF7FF] dark:bg-[#160D29] border border-[#DAB9FF]/70 dark:border-white/10 space-y-2.5 text-xs shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {rowCanManage && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(staff.userId)}
                        aria-label={`Pilih ${staff.name}`}
                        className="w-5 h-5 mt-0.5 accent-[#7135B5] shrink-0 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold text-slate-900 dark:text-white">{staff.name}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold uppercase ${roleMeta.className}`}
                        >
                          {roleMeta.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#A380FE] mt-0.5">{subLocation}</div>
                      {isSuperAdminReadOnlyInstaller && (
                        <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-[9px] font-extrabold uppercase text-amber-800 dark:text-amber-200">
                          <Lock className="w-2.5 h-2.5" />
                          <span>READ ONLY — MANAGED BY LEADER</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-lg bg-indigo-100 text-indigo-800 dark:bg-indigo-500/30 dark:text-indigo-100 font-extrabold text-[11px] shrink-0">
                    {staff.leaveGroup ? `G${staff.leaveGroup}` : 'Tanpa Grup'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 p-2 rounded-xl bg-white dark:bg-[#1E1238] border border-slate-200/70 dark:border-white/10 text-[11px] tabular-nums">
                  <div>
                    <div className="text-slate-500 dark:text-[#A380FE]">Hari Ini</div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {todayCell ? (todayCell.code === 'WORK' ? 'MASUK' : todayCell.code) : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-[#A380FE]">Jadwal OFF</div>
                    <div className="font-bold text-[#7135B5] dark:text-[#DAB9FF]">{offCount} hari</div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-[#A380FE]">Cuti/Izin/Sakit</div>
                    <div className="font-bold text-slate-900 dark:text-white">{leaveCount} hari</div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileDetailStaff(staff)}
                    className="btn-3d-primary flex-1 px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Detail Kalender ({roster.dates.length} hr)
                  </button>
                  {rowCanManage && (
                    <button
                      type="button"
                      onClick={() => setEditingGroupStaff(staff)}
                      className="btn-3d-lilac px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Grup
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* DESKTOP MATRIKS TABEL JADWAL (>= md, tetap tampil saat print) */}
      {roster && filteredStaffRows.length > 0 && (
        <div className="hidden md:block print:block rounded-xl border border-slate-200 dark:border-white/15 overflow-x-auto max-h-[68vh] print:max-h-none print:overflow-visible bg-white dark:bg-[#140B29]">
          <table className="w-max min-w-full border-collapse text-xs">
            <thead>
              {/* Baris 1: Nama Hari Indonesia */}
              <tr className="h-8">
                <th
                  scope="col"
                  className="sticky top-0 left-0 z-30 w-11 min-w-[44px] bg-emerald-700 dark:bg-emerald-900 text-white font-bold px-1.5 border-b border-r border-emerald-600 dark:border-emerald-700 text-center"
                >
                  {hasManageableRows ? (
                    <div className="flex items-center justify-center gap-1">
                      <input
                        type="checkbox"
                        checked={
                          filteredStaffRows.some(r => manageableIdSet.has(r.userId)) &&
                          filteredStaffRows
                            .filter(r => manageableIdSet.has(r.userId))
                            .every(r => validSelectedIds.includes(r.userId))
                        }
                        onChange={toggleSelectAllManageable}
                        aria-label="Pilih semua staf yang dapat dikelola"
                        className="w-3.5 h-3.5 accent-[#7135B5] cursor-pointer"
                      />
                    </div>
                  ) : (
                    'NO'
                  )}
                </th>
                <th
                  scope="col"
                  className="sticky top-0 left-[44px] z-30 min-w-[215px] sm:min-w-[260px] max-w-[285px] bg-emerald-700 dark:bg-emerald-900 text-white font-bold px-3 border-b border-r border-emerald-600 dark:border-emerald-700 text-left"
                >
                  NAMA / GRUP
                </th>
                {roster.dates.map(col => (
                  <th
                    key={col.dateStr}
                    scope="col"
                    title={
                      col.isHoliday
                        ? `LIBUR NASIONAL: ${col.holidayName || col.dateStr}`
                        : `${col.dayNameShort}, ${col.dateStr} (Jadwal Siklus: G${col.offGroup})`
                    }
                    className={`sticky top-0 z-20 px-1 border-b border-r text-center whitespace-nowrap ${
                      col.isHoliday
                        ? 'min-w-[58px] bg-[#FCE7EF] text-[#DC2626] border-[#F9A8D4] dark:bg-[#3B1228] dark:text-[#FCA5A5] dark:border-[#9D174D]/70 font-extrabold'
                        : 'min-w-[42px] bg-emerald-700 dark:bg-emerald-900 text-white border-emerald-600 dark:border-emerald-700 font-bold'
                    }`}
                  >
                    {col.dayNameShort}
                  </th>
                ))}
              </tr>

              {/* Baris 2: Tanggal + Label Libur Nasional */}
              <tr className="min-h-[34px]">
                <th
                  scope="col"
                  className="sticky top-8 left-0 z-30 w-11 min-w-[44px] bg-amber-300 dark:bg-amber-400 text-slate-900 font-bold px-1.5 py-1 border-b border-r border-amber-400 text-center text-[11px]"
                >
                  #
                </th>
                <th
                  scope="col"
                  className="sticky top-8 left-[44px] z-30 min-w-[215px] sm:min-w-[260px] max-w-[285px] bg-amber-300 dark:bg-amber-400 text-slate-900 font-bold px-3 py-1 border-b border-r border-amber-400 text-left text-[11px]"
                >
                  Tanggal ({roster.month})
                </th>
                {roster.dates.map(col => {
                  const isToday = col.dateStr === todayDate;
                  return (
                    <th
                      key={col.dateStr}
                      scope="col"
                      title={col.isHoliday ? `LIBUR NASIONAL: ${col.holidayName || col.dateStr}` : col.dateStr}
                      className={`sticky top-8 z-20 px-1 py-0.5 border-b border-r text-center font-extrabold tabular-nums align-middle ${
                        col.isHoliday
                          ? `min-w-[58px] bg-[#FCE7EF] text-[#DB2777] border-[#F9A8D4] dark:bg-[#3B1228] dark:text-[#F472B6] dark:border-[#9D174D]/70 ${
                              isToday ? 'ring-2 ring-inset ring-[#7135B5] underline decoration-2' : ''
                            }`
                          : isToday
                          ? 'min-w-[42px] bg-[#7135B5] text-white border-[#7135B5] underline decoration-2'
                          : 'min-w-[42px] bg-amber-300 dark:bg-amber-400 text-slate-900 border-amber-400'
                      }`}
                    >
                      <span className="block leading-tight">{col.dayOfMonth}</span>
                      {col.isHoliday && (
                        <span className="block text-[7px] leading-[1.05] tracking-tight font-extrabold uppercase text-[#DB2777] dark:text-[#F472B6] whitespace-nowrap">
                          LIBUR NASIONAL
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {filteredStaffRows.map((staff, idx) => {
                const roleMeta = getStaffRoleBadgeMeta(staff.role);
                const subLocation = [staff.contractor, staff.area].filter(Boolean).join(' · ') || '-';
                const rowCanManage = Boolean(
                  roster.canEdit &&
                    !roster.isSelfOnly &&
                    (typeof staff.canManage === 'boolean'
                      ? staff.canManage
                      : isSuperAdmin
                      ? String(staff.role || '').toLowerCase() !== 'installer'
                      : String(staff.role || '').toLowerCase() === 'installer')
                );
                const isSuperAdminReadOnlyInstaller = Boolean(
                  !rowCanManage && isSuperAdmin && String(staff.role || '').toLowerCase() === 'installer'
                );
                const readOnlyText = staff.readOnlyReason || 'READ ONLY — MANAGED BY LEADER';
                const isRowSelected = validSelectedIds.includes(staff.userId);

                return (
                <tr
                  key={staff.userId}
                  className="border-b border-slate-200/80 dark:border-white/10 hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
                >
                  <td className="sticky left-0 z-10 w-11 min-w-[44px] bg-white dark:bg-[#191030] border-r border-slate-200 dark:border-white/10 text-center font-semibold text-slate-600 dark:text-[#CEC0E8] tabular-nums py-2">
                    <div className="flex items-center justify-center gap-1">
                      {rowCanManage && (
                        <input
                          type="checkbox"
                          checked={isRowSelected}
                          onChange={() => toggleSelectRow(staff.userId)}
                          aria-label={`Pilih ${staff.name}`}
                          className="w-3.5 h-3.5 accent-[#7135B5] cursor-pointer print:hidden"
                        />
                      )}
                      <span>{idx + 1}</span>
                    </div>
                  </td>
                  <td className="sticky left-[44px] z-10 min-w-[215px] sm:min-w-[260px] max-w-[285px] bg-white dark:bg-[#191030] border-r border-slate-200 dark:border-white/10 px-2.5 py-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-slate-900 dark:text-white truncate" title={staff.name}>
                            {staff.name}
                          </span>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded border text-[9px] font-extrabold tracking-wide uppercase leading-none ${roleMeta.className}`}
                            title={`Role: ${roleMeta.label}`}
                          >
                            {roleMeta.label}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-[#A78BFA] truncate" title={subLocation}>
                          {subLocation}
                        </div>
                        {isSuperAdminReadOnlyInstaller && (
                          <div
                            className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-[9px] font-extrabold tracking-wide uppercase text-amber-800 dark:text-amber-200"
                            title={readOnlyText}
                          >
                            <Lock className="w-2.5 h-2.5 shrink-0" />
                            <span>{readOnlyText}</span>
                          </div>
                        )}
                      </div>
                      <div className="shrink-0 flex items-center gap-1">
                        {staff.leaveGroup ? (
                          rowCanManage ? (
                            <button
                              type="button"
                              onClick={() => setEditingGroupStaff(staff)}
                              title="Ubah grup jadwal (G1–G4)"
                              className="px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums bg-indigo-100 hover:bg-indigo-200 text-indigo-800 dark:bg-indigo-500/30 dark:hover:bg-indigo-500/45 dark:text-indigo-100 cursor-pointer"
                            >
                              G{staff.leaveGroup}
                            </button>
                          ) : (
                            <span
                              title={isSuperAdminReadOnlyInstaller ? `${readOnlyText} · Grup G${staff.leaveGroup}` : `Grup G${staff.leaveGroup}`}
                              className="px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums bg-indigo-100 text-indigo-800 dark:bg-indigo-500/30 dark:text-indigo-100"
                            >
                              G{staff.leaveGroup}
                            </span>
                          )
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200 text-[10px] font-semibold whitespace-nowrap">
                              tanpa grup
                            </span>
                            {rowCanManage && (
                              <button
                                type="button"
                                onClick={() => setEditingGroupStaff(staff)}
                                className="btn-3d-primary px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer whitespace-nowrap print:hidden"
                              >
                                Atur
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  {staff.cells.map(cell => {
                    const isDraftOff = cell.code === 'OFF' && cell.isPublished === false;
                    const baseStyle = isDraftOff
                      ? 'bg-[#FDF7FF] text-[#7135B5] dark:bg-[#7135B5]/15 dark:text-[#DAB9FF] font-semibold border border-dashed border-[#A380FE]/80'
                      : CELL_STYLES[cell.code];
                    const holidayTint =
                      cell.isHoliday && cell.code === 'WORK'
                        ? 'bg-[#FCE7EF]/85 dark:bg-[#3B1228]/45 border-[#F9A8D4]/70'
                        : '';
                    const manualRing = cell.isManualOverride
                      ? 'ring-2 ring-inset ring-emerald-500 border-b-[3px] border-b-emerald-500'
                      : '';
                    const cellLabel =
                      cell.code === 'WORK'
                        ? cell.isManualOverride
                          ? 'MASUK'
                          : '·'
                        : cell.code;

                    return (
                      <td
                        key={cell.date}
                        className={`p-0 border-r text-center align-middle ${
                          cell.isHoliday
                            ? 'border-[#F9A8D4]/70 dark:border-[#9D174D]/50'
                            : 'border-slate-200/80 dark:border-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={!rowCanManage}
                          onClick={() => {
                            if (!rowCanManage) return;
                            setEditingCell({ staff, cell });
                            setCellReason('');
                          }}
                          title={[
                            `${staff.name} (${cell.date})`,
                            `Status: ${cell.code === 'WORK' ? 'MASUK' : cell.code}`,
                            isDraftOff
                              ? 'Draf Siklus (belum dipublikasikan ke jadwal kerja)'
                              : cell.code === 'OFF'
                              ? 'Dipublikasikan (mengunci Absensi & Assign WO)'
                              : '',
                            cell.isManualOverride ? 'Edit Manual' : '',
                            cell.isProtected ? 'Pengajuan Disetujui (Terkunci)' : '',
                            cell.holidayName ? `Libur Nasional: ${cell.holidayName}` : '',
                            isSuperAdminReadOnlyInstaller ? readOnlyText : ''
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          className={`relative w-full ${
                            cell.isHoliday ? 'min-w-[58px]' : 'min-w-[42px]'
                          } h-10 px-1 flex items-center justify-center text-[10px] tracking-tight transition-opacity ${baseStyle} ${holidayTint} ${manualRing} ${
                            rowCanManage ? 'hover:opacity-85 cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          <span
                            className={
                              cell.code === 'WORK' && cell.isManualOverride
                                ? 'text-emerald-700 dark:text-emerald-300 font-extrabold text-[9px]'
                                : ''
                            }
                          >
                            {cellLabel}
                          </span>
                          {cell.isHoliday && (
                            <span
                              className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#DB2777]"
                              aria-hidden="true"
                            />
                          )}
                          {cell.isProtected && (
                            <span
                              className="sr-only"
                            >
                              Terkunci
                            </span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
              })}
            </tbody>

            {/* Baris Ringkasan Harian */}
            <tfoot>
              <tr className="border-t-2 border-slate-300 dark:border-white/20">
                <td className="sticky left-0 z-10 w-10 min-w-[40px] bg-slate-100 dark:bg-[#241645] border-r border-slate-200 dark:border-white/10 py-2 text-center font-bold text-slate-600 dark:text-[#CEC0E8]">
                  Σ
                </td>
                <td className="sticky left-[40px] z-10 min-w-[215px] sm:min-w-[260px] max-w-[285px] bg-slate-100 dark:bg-[#241645] border-r border-slate-200 dark:border-white/10 px-2.5 py-2 text-left">
                  <div className="font-bold text-slate-900 dark:text-white">Jumlah Staff Libur</div>
                  <div className="text-[10px] text-slate-500 dark:text-[#CEC0E8] tabular-nums">
                    Min aktif aturan tim: {roster.minActiveStaff}
                  </div>
                </td>
                {roster.dailySummary.map(sum => (
                  <td
                    key={`off-${sum.date}`}
                    title={`Aktif ${sum.activeCount}/${sum.totalStaff} (min ${sum.minActiveStaff}) · Libur ${sum.offCount}`}
                    className={`border-r border-slate-200 dark:border-white/10 py-2 px-1 text-center font-extrabold tabular-nums ${
                      sum.isBelowMinActive
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-100'
                        : 'bg-slate-100 text-slate-800 dark:bg-[#241645] dark:text-white'
                    }`}
                  >
                    {sum.offCount}
                  </td>
                ))}
              </tr>

              <tr className="border-t border-slate-200 dark:border-white/10">
                <td className="sticky left-0 z-10 w-10 min-w-[40px] bg-slate-100 dark:bg-[#241645] border-r border-slate-200 dark:border-white/10 py-2 text-center font-bold text-slate-600 dark:text-[#CEC0E8]">
                  %
                </td>
                <td className="sticky left-[40px] z-10 min-w-[215px] sm:min-w-[260px] max-w-[285px] bg-slate-100 dark:bg-[#241645] border-r border-slate-200 dark:border-white/10 px-2.5 py-2 text-left font-bold text-slate-900 dark:text-white">
                  Persentase Masuk
                </td>
                {roster.dailySummary.map(sum => (
                  <td
                    key={`pct-${sum.date}`}
                    title={`Masuk ${sum.activeCount} dari ${sum.totalStaff} (${sum.activePercentage}%)`}
                    className={`border-r border-slate-200 dark:border-white/10 py-2 px-1 text-center font-extrabold tabular-nums text-[11px] ${
                      sum.isBelowMinActive
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-100'
                        : 'bg-slate-100 text-emerald-700 dark:bg-[#241645] dark:text-emerald-300'
                    }`}
                  >
                    {sum.activePercentage}%
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Daftar Libur Nasional pada Bulan Ini */}
      {activeHolidays.length > 0 && (
        <div className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-xs space-y-1">
          <div className="font-bold text-rose-800 dark:text-rose-200">
            Hari Libur Nasional Bulan Ini ({activeHolidays.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {activeHolidays.map(h => (
              <span
                key={h.id}
                className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-rose-900/40 text-rose-800 dark:text-rose-100 border border-rose-200 dark:border-rose-500/30 text-[11px]"
              >
                <strong className="tabular-nums">{formatIndonesianDateShort(h.holidayDate)}</strong>: {h.name}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* MODAL: UBAH SEL TABEL JADWAL */}
      {editingCell && typeof document !== 'undefined' && createPortal(
        <div
          style={{ zIndex: editCellLayer.zIndex }}
          onClick={() => {
            if (!savingCell) setEditingCell(null);
          }}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="roster-edit-cell-title"
        >
          <div
            ref={editCellDialogRef}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md max-h-[92dvh] mj-dialog-max-92 overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="roster-edit-cell-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Ubah Jadwal Sel — {editingCell.staff.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums">
                  {formatIndonesianDateShort(editingCell.cell.date)} · Grup:{' '}
                  {editingCell.staff.leaveGroup ? `G${editingCell.staff.leaveGroup}` : 'tanpa grup'}
                </p>
              </div>
              <button
                type="button"
                disabled={savingCell}
                onClick={() => setEditingCell(null)}
                className="btn-3d-icon min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center disabled:opacity-50"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingCell.cell.holidayName && (
              <div className="p-2.5 rounded-xl bg-[#FCE7EF] dark:bg-[#3B1228] border border-[#F9A8D4] dark:border-[#9D174D]/70 text-xs text-[#DC2626] dark:text-[#FCA5A5]">
                Tanggal ini bertepatan dengan Libur Nasional: <strong>{editingCell.cell.holidayName}</strong>
              </div>
            )}

            {editingCell.cell.isProtected ? (
              <div className="p-3.5 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-500/30 text-xs text-violet-900 dark:text-violet-100 space-y-1.5">
                <div className="font-bold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Sel Terproteksi ({editingCell.cell.code} APPROVED)</span>
                </div>
                <p>
                  Pengajuan <strong>{editingCell.cell.code}</strong> yang sudah disetujui tidak dapat ditimpa dari Tabel Jadwal. Gunakan tab Persetujuan jika ingin membatalkan pengajuan terkait.
                </p>
                {editingCell.cell.notes && (
                  <p className="text-[11px] opacity-85">Catatan: {editingCell.cell.notes}</p>
                )}
              </div>
            ) : (
              <>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-[#A78BFA]">Status Saat Ini</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {editingCell.cell.code === 'WORK' ? 'MASUK KERJA' : editingCell.cell.code}
                      {editingCell.cell.isManualOverride ? ' (Edit Manual)' : ' (Pola Otomatis)'}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                    Catatan Perubahan (Opsional, masuk Audit Log)
                  </label>
                  <input
                    type="text"
                    value={cellReason}
                    onChange={e => setCellReason(e.target.value)}
                    placeholder="Contoh: Tukar shift dengan teknisi area lain"
                    className="w-full px-3 py-2.5 min-h-[40px] rounded-xl text-xs bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={savingCell}
                    onClick={() => void handleSaveCell('OFF')}
                    className="btn-3d-primary px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {savingCell ? 'Menyimpan...' : 'Set OFF (Libur)'}
                  </button>
                  <button
                    type="button"
                    disabled={savingCell}
                    onClick={() => void handleSaveCell('WORK')}
                    className="btn-3d-success px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {savingCell ? 'Menyimpan...' : 'Set MASUK (Kerja)'}
                  </button>
                </div>

                {editingCell.cell.isManualOverride && (
                  <button
                    type="button"
                    disabled={savingCell}
                    onClick={() => void handleSaveCell('RESET')}
                    className="btn-3d-lilac w-full flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#D8B4FE]" />
                    <span>Kembalikan ke Pola Otomatis 8 Hari</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* MODAL: TETAPKAN GRUP JADWAL (G1-G4) */}
      {editingGroupStaff && typeof document !== 'undefined' && createPortal(
        <div
          style={{ zIndex: editGroupLayer.zIndex }}
          onClick={() => {
            if (!savingGroup) setEditingGroupStaff(null);
          }}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="roster-group-modal-title"
        >
          <div
            ref={editGroupDialogRef}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm max-h-[92dvh] mj-dialog-max-92 overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="roster-group-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Tetapkan Grup Libur
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#CEC0E8] mt-0.5">
                  {editingGroupStaff.name} · Saat ini:{' '}
                  <strong>{editingGroupStaff.leaveGroup ? `G${editingGroupStaff.leaveGroup}` : 'tanpa grup'}</strong>
                </p>
              </div>
              <button
                type="button"
                disabled={savingGroup}
                onClick={() => setEditingGroupStaff(null)}
                className="btn-3d-icon min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center disabled:opacity-50"
                aria-label="Tutup modal grup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {([1, 2, 3, 4] as const).map(g => {
                const active = editingGroupStaff.leaveGroup === g;
                const sampleDays =
                  g === 3 ? '1-2 Des' : g === 4 ? '3-4 Des' : g === 1 ? '5-6 Des' : '7-8 Des';
                return (
                  <button
                    key={g}
                    type="button"
                    disabled={savingGroup}
                    onClick={() => void handleSaveGroup(g)}
                    className={`p-3 rounded-xl text-left cursor-pointer ${
                      active ? 'btn-3d-primary' : 'btn-3d-lilac'
                    }`}
                  >
                    <div className="font-extrabold">Grup G{g}</div>
                    <div className={`text-[11px] mt-0.5 ${active ? 'text-white/90' : 'text-slate-600 dark:text-[#C4B5FD]'}`}>
                      Acuan libur: {sampleDays}
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={savingGroup}
              onClick={() => void handleSaveGroup(null)}
              className="btn-3d-secondary w-full px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
            >
              Kosongkan Grup (tanpa grup)
            </button>

            {roster?.canEdit && !roster.isSelfOnly && (
              <button
                type="button"
                disabled={savingGroup}
                onClick={() => {
                  const targetUid = editingGroupStaff.userId;
                  setEditingGroupStaff(null);
                  handleOpenResetModal(targetUid);
                }}
                className="btn-3d-danger w-full flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-white" />
                <span>Reset Jadwal Bulan Ini (1 Staf)</span>
              </button>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* MODAL KONFIRMASI: RESET JADWAL STAFF */}
      {showResetModal && roster && typeof document !== 'undefined' && createPortal(
        <div
          style={{ zIndex: resetModalLayer.zIndex }}
          onClick={() => {
            if (!resettingRoster) setShowResetModal(false);
          }}
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="roster-reset-modal-title"
        >
          <div
            ref={resetDialogRef}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92dvh] mj-dialog-max-92 overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="roster-reset-modal-title" className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-rose-600 dark:text-rose-300" />
                  <span>Reset Jadwal Staff?</span>
                </h3>
                <p className="text-slate-500 dark:text-[#CEC0E8] mt-0.5 tabular-nums">
                  Periode: <strong>{roster.monthLabel} {roster.year}</strong> ({roster.month})
                </p>
              </div>
              <button
                type="button"
                disabled={resettingRoster}
                onClick={() => setShowResetModal(false)}
                className="btn-3d-icon min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center disabled:opacity-50"
                aria-label="Tutup modal reset jadwal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                Cakupan Reset
              </label>
              <select
                value={resetTargetUserId}
                onChange={e => {
                  const uid = e.target.value;
                  setResetTargetUserId(uid);
                  void loadResetPreview(uid);
                }}
                disabled={resettingRoster}
                className="w-full px-3 py-2.5 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
              >
                <option value="">
                  {isSuperAdmin
                    ? `Seluruh Staf Non-Installer dalam Cakupan (${manageableRosterRows.length} staf)`
                    : `Seluruh Installer dalam Cakupan (${manageableRosterRows.length} staf)`}
                </option>
                {manageableRosterRows.map(s => (
                  <option key={s.userId} value={s.userId}>
                    {s.name} ({getStaffRoleBadgeMeta(s.role).label}{s.contractor ? ` · ${s.contractor}` : ''}{s.area ? ` / ${s.area}` : ''})
                  </option>
                ))}
              </select>
            </div>

            {loadingResetPreview ? (
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map(n => (
                  <div key={n} className="h-16 rounded-xl bg-slate-200/70 dark:bg-white/5 animate-pulse" />
                ))}
              </div>
            ) : resetPreview ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200/80 dark:border-white/10">
                    <div className="text-[11px] text-slate-500 dark:text-[#A78BFA]">Staf Cakupan</div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {resetPreview.scopeStaffCount}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-500/30">
                    <div className="text-[11px] text-rose-700 dark:text-rose-200">Akan Direset</div>
                    <div className="text-lg font-bold text-rose-700 dark:text-rose-200 tabular-nums mt-0.5">
                      {resetPreview.resettableCount}
                    </div>
                    <div className="text-[10px] text-rose-600/90 dark:text-rose-300/90 tabular-nums">
                      {resetPreview.resetManualCount} manual · {resetPreview.resetAutoCount} auto
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-500/30">
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-200">Terlindungi</div>
                    <div className="text-lg font-bold text-emerald-700 dark:text-emerald-200 tabular-nums mt-0.5">
                      {resetPreview.skippedProtectedCount}
                    </div>
                    <div className="text-[10px] text-emerald-600/90 dark:text-emerald-300/90">
                      Tetap aman
                    </div>
                  </div>
                </div>

                {resetPreview.resettableCount === 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-[#CEC0E8]">
                    Tidak ada edit manual atau jadwal OFF otomatis yang perlu di-reset pada periode dan cakupan ini.
                  </div>
                )}
              </div>
            ) : null}

            <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-100 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Jadwal Dilindungi Tidak Akan Diubah</span>
              </div>
              <p className="text-[11px] opacity-95">
                Pengajuan <strong>CUTI</strong>, <strong>IZIN</strong>, <strong>SAKIT</strong>, serta jadwal approved non-otomatis tetap aman, riwayat tidak dihapus (non-destructive), dan tindakan ini dicatat ke Audit Log. Jadwal yang di-reset kembali ke pola rotasi 8 hari.
              </p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-[#E9D5FF] mb-1">
                Alasan Reset (Opsional, masuk Audit Log)
              </label>
              <input
                type="text"
                value={resetReason}
                onChange={e => setResetReason(e.target.value)}
                disabled={resettingRoster}
                placeholder="Contoh: Kembalikan roster ke pola rotasi awal bulan"
                className="w-full px-3 py-2.5 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#140B29] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                disabled={resettingRoster}
                onClick={() => setShowResetModal(false)}
                className="btn-3d-secondary px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  resettingRoster ||
                  loadingResetPreview ||
                  !resetPreview ||
                  resetPreview.resettableCount === 0
                }
                onClick={() => void handleConfirmReset()}
                className={`btn-3d-danger ${resettingRoster ? 'mj-btn-loading' : ''} px-4 py-2 min-h-[40px] rounded-xl font-bold cursor-pointer`}
              >
                {resettingRoster ? 'Mereset...' : 'Konfirmasi Reset'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* MODAL: DETAIL KALENDER BULANAN PER STAF (MOBILE) */}
      {mobileDetailStaff && roster && typeof document !== 'undefined' && createPortal(
        <div
          style={{ zIndex: mobileStaffLayer.zIndex }}
          onClick={() => setMobileDetailStaff(null)}
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-staff-cal-title"
        >
          <div
            ref={mobileStaffDialogRef}
            onClick={e => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92dvh] mj-dialog-max-92 overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#1E1238] border border-slate-200 dark:border-white/15 p-4 sm:p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="mobile-staff-cal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  {mobileDetailStaff.name}
                </h3>
                <p className="text-slate-500 dark:text-[#CEC0E8] mt-0.5">
                  {roster.monthLabel} {roster.year} · Grup:{' '}
                  <strong>{mobileDetailStaff.leaveGroup ? `G${mobileDetailStaff.leaveGroup}` : 'tanpa grup'}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDetailStaff(null)}
                className="btn-3d-icon min-h-[40px] min-w-[40px] rounded-xl cursor-pointer flex items-center justify-center"
                aria-label="Tutup kalender staf"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const rowManageable = Boolean(
                roster.canEdit &&
                  !roster.isSelfOnly &&
                  (typeof mobileDetailStaff.canManage === 'boolean'
                    ? mobileDetailStaff.canManage
                    : isSuperAdmin
                    ? String(mobileDetailStaff.role || '').toLowerCase() !== 'installer'
                    : String(mobileDetailStaff.role || '').toLowerCase() === 'installer')
              );
              return (
                <div className="grid grid-cols-7 gap-1.5">
                  {mobileDetailStaff.cells.map(cell => {
                    const dayCol = roster.dates.find(d => d.dateStr === cell.date);
                    const isDraftOff = cell.code === 'OFF' && cell.isPublished === false;
                    const isToday = cell.date === todayDate;
                    const styleCls = isDraftOff
                      ? 'bg-[#FDF7FF] text-[#7135B5] dark:bg-[#7135B5]/15 dark:text-[#DAB9FF] border-dashed border-[#A380FE]'
                      : CELL_STYLES[cell.code];
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        disabled={!rowManageable}
                        onClick={() => {
                          if (!rowManageable) return;
                          setEditingCell({ staff: mobileDetailStaff, cell });
                          setCellReason('');
                        }}
                        className={`min-h-[52px] p-1 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 ${styleCls} ${
                          cell.isHoliday ? 'border-[#F9A8D4] bg-[#FCE7EF]/60 dark:bg-[#3B1228]/50' : 'border-slate-200/80 dark:border-white/10'
                        } ${isToday ? 'ring-2 ring-[#7135B5]' : ''} ${rowManageable ? 'cursor-pointer' : 'cursor-default'}`}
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
              );
            })()}
          </div>
        </div>,
        document.body
      )}
    </section>
  );
};
