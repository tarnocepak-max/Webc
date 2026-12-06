import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { useAnimation } from '../../context/AnimationContext';
import { Ticket, ImportHistoryRecord } from '../../types/index.ts';
import { parseAppointmentDate } from '../../services/appointmentDateParser';
import { DuplicateAuditReport } from '../../services/woDeduplicationService';
import { listImportHistory, downloadImportErrorsCsv } from '../../services/enterpriseImportService';
import {
  Database,
  Server,
  Layers,
  AlertTriangle,
  CheckCircle2,
  History,
  Archive,
  Copy,
  Trash2,
  RefreshCw,
  FileSpreadsheet,
  ShieldCheck,
  ArrowRight,
  Edit,
  Building2,
  UserCheck,
  Wrench,
  Sparkles,
  AlertCircle,
  Download
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { StatusInstallerBadge } from '../common/Badge';
import { downloadProductionBackup } from '../../services/backupDownloadService';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { DataDeletionManagementView } from './DataDeletionManagementView';
import { DeletionNavContext } from '../../services/deletionManagementService';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';
import { RealtimeSyncIndicator } from '../common/RealtimeSyncIndicator';

export type DatabaseSubmenu =
  | 'overview'
  | 'wo_database'
  | 'import_history'
  | 'duplicate_checker'
  | 'data_validation'
  | 'data_archive'
  | 'data_deletion'
  | 'deleted_wos'
  | 'audit_log';

interface DatabaseManagementViewProps {
  initialSubmenu?: DatabaseSubmenu;
  initialDeletionContext?: DeletionNavContext | null;
}

export const DatabaseManagementView: React.FC<DatabaseManagementViewProps> = ({
  initialSubmenu,
  initialDeletionContext
}) => {
  const {
    tickets,
    users,
    contractors,
    auditLogs,
    currentUser,
    hasPermission,
    archiveTicket,
    restoreTicket,
    updateTicket,
    globalSyncStatus,
    lastSyncTime
  } = useApp();
  const { toast } = useToast();
  const { withFloatingLoading } = useAnimation();

  const isSuperAdmin = currentUser.role === 'super_admin';
  const canAccessDataDeletion =
    isSuperAdmin || (currentUser.role === 'dispatch' && hasPermission('delete_wo_data'));

  const [activeSubmenu, setActiveSubmenu] = useState<DatabaseSubmenu>(() => {
    if (initialSubmenu === 'deleted_wos') return 'data_deletion';
    if (initialSubmenu) return initialSubmenu;
    return isSuperAdmin ? 'overview' : 'data_deletion';
  });
  const [deletionContext, setDeletionContext] = useState<DeletionNavContext | null>(
    initialDeletionContext || null
  );
  const [searchWo, setSearchWo] = useState('');
  const [searchCustomer, setSearchCustomer] = useState('');
  const [selectedContractor, setSelectedContractor] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedAppointmentDate, setSelectedAppointmentDate] = useState('');
  const [appointmentDateFrom, setAppointmentDateFrom] = useState('');
  const [appointmentDateTo, setAppointmentDateTo] = useState('');
  const [sortState, setSortState] = useState<SortState>({ column: null, direction: null });
  const [editingTicket, setEditingTicket] = useState<Ticket | null>(null);
  const [editForm, setEditForm] = useState<Partial<Ticket>>({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [archivingIds, setArchivingIds] = useState<Set<string>>(() => new Set());
  const [auditReport, setAuditReport] = useState<DuplicateAuditReport | null>(null);
  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);
  const [woPage, setWoPage] = useState(1);
  const [woPageSize, setWoPageSize] = useState<number | 'ALL'>(25);
  const [dbImportHistory, setDbImportHistory] = useState<ImportHistoryRecord[]>([]);
  const saveEditInFlightRef = useRef(false);
  const archiveInFlightRef = useRef<Set<string>>(new Set());
  const downloadInFlightRef = useRef(false);

  useEffect(() => {
    if (initialSubmenu) {
      setActiveSubmenu(initialSubmenu === 'deleted_wos' ? 'data_deletion' : initialSubmenu);
    }
  }, [initialSubmenu]);

  useEffect(() => {
    if (initialDeletionContext) {
      setDeletionContext(initialDeletionContext);
      setActiveSubmenu('data_deletion');
    }
  }, [initialDeletionContext]);

  useEffect(() => {
    if (!isSuperAdmin && activeSubmenu !== 'data_deletion') {
      setActiveSubmenu('data_deletion');
    }
  }, [isSuperAdmin, activeSubmenu]);

  useEffect(() => {
    if (activeSubmenu !== 'import_history') return;
    if (currentUser.role !== 'super_admin' && currentUser.role !== 'dispatch') return;
    listImportHistory(50)
      .then(records => setDbImportHistory(records))
      .catch(() => {});
  }, [activeSubmenu, currentUser.role]);

  const handleDownloadBackup = async () => {
    if (downloadInFlightRef.current || isDownloadingBackup) return;
    downloadInFlightRef.current = true;
    setIsDownloadingBackup(true);
    try {
      await withFloatingLoading('db_backup_download', 'Menyiapkan unduhan backup database...', async () => {
        const res = await downloadProductionBackup();
        if (res.success) {
          toast.success(`Backup database (${res.size?.toLocaleString()} bytes) berhasil diverifikasi dan diunduh.`);
        } else {
          toast.error(res.error || 'Gagal mengunduh file backup database');
        }
      });
    } catch (err: any) {
      toast.error(err?.message || 'Terjadi kesalahan saat mengunduh backup');
    } finally {
      downloadInFlightRef.current = false;
      setIsDownloadingBackup(false);
    }
  };

  // Master active records MUST always exclude soft-deleted WOs
  const nonDeletedTickets = useMemo(() => tickets.filter(t => !t.isDeleted), [tickets]);

  // 1. Overview Calculations
  const totalWOs = nonDeletedTickets.length;
  const activeWOs = nonDeletedTickets.filter(t => !t.isArchived && t.statusWOAgent !== 'Closed' && t.statusWOInstaller !== 'Completed').length;
  const completedWOs = nonDeletedTickets.filter(t => t.statusWOInstaller === 'Completed' || t.statusWOAgent === 'Resolved' || t.statusWOAgent === 'Closed').length;
  const archivedWOs = nonDeletedTickets.filter(t => t.isArchived).length;
  const totalStaff = users.filter(u => !u.isArchived).length;
  const totalInstallers = users.filter(u => u.role === 'installer' && u.active && !u.isArchived).length;
  const totalLeaders = users.filter(u => u.role === 'leader' && u.active && !u.isArchived).length;
  const totalContractors = contractors.length;

  // Duplicate WO Detection (active non-deleted records only)
  const duplicatesMap = useMemo(() => {
    const map = new Map<string, Ticket[]>();
    nonDeletedTickets.forEach(t => {
      const key = (t.woNumber || '').trim().toUpperCase();
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    });
    return map;
  }, [nonDeletedTickets]);

  const duplicateGroups = useMemo(() => {
    return Array.from(duplicatesMap.entries()).filter(([_, list]) => list.length > 1);
  }, [duplicatesMap]);

  // Data Validation issues
  const validationIssues = useMemo(() => {
    const issues: {
      id: string;
      ticket: Ticket;
      type: 'missing_wo' | 'invalid_date' | 'missing_date' | 'missing_customer_id' | 'broken_installer' | 'broken_contractor' | 'inconsistent_status';
      message: string;
      field: string;
      recommendation: string;
    }[] = [];

    nonDeletedTickets.forEach(t => {
      if (!t.woNumber || !t.woNumber.trim()) {
        issues.push({
          id: `iss-wo-${t.id}`,
          ticket: t,
          type: 'missing_wo',
          message: 'Nomor Work Order kosong',
          field: 'woNumber',
          recommendation: 'Lengkapi nomor WO unik resmi'
        });
      }
      if (!t.appointmentDate || !t.appointmentDate.trim()) {
        issues.push({
          id: `iss-app-${t.id}`,
          ticket: t,
          type: 'missing_date',
          message: 'Jadwal Appointment Date belum terisi',
          field: 'appointmentDate',
          recommendation: 'Tetapkan tanggal jadwal kunjungan appointment'
        });
      } else if (isNaN(new Date(t.appointmentDate).getTime())) {
        issues.push({
          id: `iss-invdate-${t.id}`,
          ticket: t,
          type: 'invalid_date',
          message: `Format Appointment Date tidak valid: "${t.appointmentDate}"`,
          field: 'appointmentDate',
          recommendation: 'Format tanggal sesuai standar YYYY-MM-DD'
        });
      }
      if (!t.idCustomer && !t.customerId) {
        issues.push({
          id: `iss-cid-${t.id}`,
          ticket: t,
          type: 'missing_customer_id',
          message: 'Customer ID belum terisi',
          field: 'idCustomer',
          recommendation: 'Isi 7-digit ID Customer resmi pelanggan'
        });
      }
      if (t.installerName) {
        const instTarget = String(t.installerName).toLowerCase().trim();
        const found = users.some(u => u.role === 'installer' && String(u.name || '').toLowerCase().includes(instTarget));
        if (!found) {
          issues.push({
            id: `iss-inst-${t.id}`,
            ticket: t,
            type: 'broken_installer',
            message: `Teknisi "${t.installerName}" tidak terdaftar di database staff aktif`,
            field: 'installerName',
            recommendation: 'Pilih teknisi yang terdaftar dalam kontraktor'
          });
        }
      }
    });

    return issues;
  }, [nonDeletedTickets, users]);

  // Filtered Master WO Database (never includes soft-deleted WOs)
  const filteredWODatabase = useMemo(() => {
    return nonDeletedTickets.filter(t => {
      if (searchWo.trim()) {
        const query = searchWo.toLowerCase().trim();
        if (!String(t.woNumber || '').toLowerCase().includes(query)) return false;
      }
      if (searchCustomer.trim()) {
        const query = searchCustomer.toLowerCase().trim();
        const matchCust = String(t.customerName || '').toLowerCase().includes(query);
        const matchCid = String(t.idCustomer || t.customerId || '').toLowerCase().includes(query);
        if (!matchCust && !matchCid) return false;
      }
      if (selectedContractor !== 'all') {
        const cName = String(t.contactorName || t.contractorName || '').trim().toLowerCase();
        if (cName !== selectedContractor.toLowerCase()) return false;
      }
      if (selectedStatus !== 'all') {
        if (t.statusWOInstaller !== selectedStatus && t.statusWOAgent !== selectedStatus) return false;
      }
      if (selectedAppointmentDate || appointmentDateFrom || appointmentDateTo) {
        const raw = t.appointmentDate || '';
        const parsed = parseAppointmentDate(raw);
        const ticketDate = parsed.date || (raw.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : '');
        if (!ticketDate) return false;
        if (selectedAppointmentDate && ticketDate !== selectedAppointmentDate) return false;
        if (appointmentDateFrom && ticketDate < appointmentDateFrom) return false;
        if (appointmentDateTo && ticketDate > appointmentDateTo) return false;
      }
      return true;
    });
  }, [nonDeletedTickets, searchWo, searchCustomer, selectedContractor, selectedStatus, selectedAppointmentDate, appointmentDateFrom, appointmentDateTo]);

  const sortedWODatabase = useMemo(() => {
    return sortDataArray(filteredWODatabase, sortState, (t: Ticket, col: string) => {
      if (col === 'woNumber') return t.woNumber;
      if (col === 'appointmentDate') {
        const parsed = parseAppointmentDate(t.appointmentDate || '');
        return parsed.date || t.appointmentDate || null;
      }
      if (col === 'customer') return t.customerName || t.idCustomer || t.customerId || null;
      if (col === 'areaContractor') return `${t.area || ''} ${t.contactorName || t.contractorName || ''}`.trim() || null;
      if (col === 'installer') return t.installerName || null;
      if (col === 'status') return t.statusWOInstaller || null;
      return (t as any)[col];
    });
  }, [filteredWODatabase, sortState]);

  const handleSortWo = (colKey: string) => {
    setSortState(prev => {
      const nextDir = getNextSortDirection(prev.column, prev.direction, colKey);
      return { column: nextDir ? colKey : null, direction: nextDir };
    });
    setWoPage(1);
  };

  const woActiveFilterCount =
    (searchWo.trim() ? 1 : 0) +
    (searchCustomer.trim() ? 1 : 0) +
    (selectedContractor !== 'all' ? 1 : 0) +
    (selectedStatus !== 'all' ? 1 : 0) +
    (selectedAppointmentDate || appointmentDateFrom || appointmentDateTo ? 1 : 0);

  const resetWoFilters = () => {
    setSearchWo('');
    setSearchCustomer('');
    setSelectedContractor('all');
    setSelectedStatus('all');
    setSelectedAppointmentDate('');
    setAppointmentDateFrom('');
    setAppointmentDateTo('');
    setWoPage(1);
  };

  // Import history from auditLogs
  const importHistoryLogs = useMemo(() => {
    return auditLogs.filter(l => l.entity === 'import_batch' || String(l.action || '').toLowerCase().includes('import'));
  }, [auditLogs]);

  // Handlers for Data Edit
  const handleOpenEdit = (ticket: Ticket) => {
    setEditingTicket(ticket);
    setEditForm({
      customerName: ticket.customerName,
      customerPhone: ticket.customerPhone,
      appointmentDate: ticket.appointmentDate || '',
      slotTime: ticket.slotTime,
      contactorName: ticket.contactorName || ticket.contractorName,
      area: ticket.area,
      clusterName: ticket.clusterName,
      installerName: ticket.installerName
    });
  };

  const handleSaveEdit = async () => {
    if (!editingTicket || saveEditInFlightRef.current || isSavingEdit) return;
    saveEditInFlightRef.current = true;
    setIsSavingEdit(true);
    try {
      const res = updateTicket(editingTicket.id, editForm, 'Pembaruan data via Database Management');
      if (!res.success) {
        toast.error(res.error || 'Gagal memperbarui tiket.', 'Kesalahan');
        return;
      }
      const persisted = await withFloatingLoading(`db_edit_${editingTicket.id}`, 'Menyimpan koreksi data WO...', async () => {
        return res.promise ? await res.promise : { success: true };
      });
      if (persisted.success) {
        toast.success(`Tiket ${editingTicket.woNumber} berhasil diperbarui di database.`, 'Perubahan Tersimpan');
        setEditingTicket(null);
      }
    } finally {
      saveEditInFlightRef.current = false;
      setIsSavingEdit(false);
    }
  };

  const handleArchiveTicket = async (ticketId: string) => {
    if (archiveInFlightRef.current.has(ticketId)) return;
    archiveInFlightRef.current.add(ticketId);
    setArchivingIds(prev => new Set(prev).add(ticketId));
    try {
      await withFloatingLoading(`db_archive_${ticketId}`, 'Mengarsipkan Work Order...', async () => {
        await archiveTicket(ticketId);
      });
    } finally {
      archiveInFlightRef.current.delete(ticketId);
      setArchivingIds(prev => {
        const next = new Set(prev);
        next.delete(ticketId);
        return next;
      });
    }
  };

  const handleRestoreTicket = async (ticketId: string) => {
    if (archiveInFlightRef.current.has(ticketId)) return;
    archiveInFlightRef.current.add(ticketId);
    setArchivingIds(prev => new Set(prev).add(ticketId));
    try {
      await withFloatingLoading(`db_restore_${ticketId}`, 'Memulihkan Work Order dari arsip...', async () => {
        await restoreTicket(ticketId);
      });
    } finally {
      archiveInFlightRef.current.delete(ticketId);
      setArchivingIds(prev => {
        const next = new Set(prev);
        next.delete(ticketId);
        return next;
      });
    }
  };

  // Audit Duplicate WOs (read-only audit; deletion routed to Centralized Data Deletion)
  const openInDataDeletion = (searchQuery?: string) => {
    setDeletionContext({
      category: 'work_orders',
      mode: 'soft_delete',
      search: searchQuery || ''
    });
    setActiveSubmenu('data_deletion');
  };

  const handleAuditDuplicatesReadOnly = () => {
    setAuditReport({
      totalInspected: nonDeletedTickets.length,
      totalValid: Math.max(0, nonDeletedTickets.length - duplicateGroups.reduce((acc, [, list]) => acc + Math.max(0, list.length - 1), 0)),
      totalDuplicatesDetected: duplicateGroups.reduce((acc, [, list]) => acc + Math.max(0, list.length - 1), 0),
      totalDuplicatesCleaned: 0,
      totalConflicts: duplicateGroups.length,
      totalManualReviewNeeded: duplicateGroups.length,
      totalFailed: 0,
      conflictItems: duplicateGroups.map(([woNumber, list]) => ({
        woNumber,
        reasons: [`${list.length} record aktif terdeteksi; tinjau & kelola penghapusan melalui tab Data Deletion`]
      }))
    } as DuplicateAuditReport);
    if (duplicateGroups.length === 0) {
      toast.info(`Audit selesai: Seluruh ${nonDeletedTickets.length} dokumen WO unik dan bersih.`, 'Database Bersih');
    } else {
      toast.warning(`Ditemukan ${duplicateGroups.length} grup duplikasi WO. Silakan proses penghapusan terpusat melalui tab Data Deletion.`, 'Duplikasi Terdeteksi');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner Header */}
      <div className="p-6 rounded-2xl bg-gradient-to-br from-[var(--theme-primary-soft)] via-[var(--theme-bg)] to-[var(--theme-secondary-soft)] border border-[var(--theme-primary-border)] text-[var(--theme-text-primary)] shadow-lg dark:from-[#160D29] dark:via-[#27104A] dark:to-[#1A0D36] dark:border-[#4A2580] dark:text-white dark:shadow-[0_14px_32px_-8px_rgba(22,13,41,0.55)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--theme-secondary-soft)] border border-[var(--theme-primary-border)] text-[#2E7D8B] dark:bg-gradient-to-b dark:from-[#6b103b] dark:to-[#480123] dark:border-[#FBCFE8]/25 dark:text-white text-[10.5px] font-extrabold uppercase tracking-wider shadow-xs">
              <Server className="w-3.5 h-3.5 text-[#2E7D8B] dark:text-[#FBCFE8]" />
              <span>Pusat Kontrol Database &amp; Data Integrity</span>
            </div>
            <RealtimeSyncIndicator
              state={globalSyncStatus.state}
              lastUpdatedAt={lastSyncTime}
              showTime
              variant="pill"
              title={globalSyncStatus.detailLabel}
              labels={{
                polling: globalSyncStatus.label,
                reconnecting: globalSyncStatus.label
              }}
            />
          </div>
          <h1 className="text-2xl font-display font-black tracking-tight text-[var(--theme-text-primary)] dark:text-white">Database Management</h1>
          <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D9CCF2] mt-1 max-w-xl leading-relaxed">
            Pengelolaan terpusat seluruh master data Work Order, pemeriksaan integritas data, anti-duplikasi, riwayat impor, dan arsip data aplikasi MoraJaws.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {currentUser.role === 'super_admin' && (
            <button
              type="button"
              onClick={handleDownloadBackup}
              disabled={isDownloadingBackup}
              className={`btn-3d-emerald px-4 py-2 text-white font-bold text-xs rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                isDownloadingBackup ? 'mj-btn-loading' : ''
              }`}
              title="Unduh arsip cadangan produksi historis (JSON)"
            >
              {isDownloadingBackup ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Mengunduh Backup...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 text-white" />
                  <span>Download Backup Database</span>
                </>
              )}
            </button>
          )}

          <span className="px-3 py-1.5 rounded-xl bg-white/90 border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:bg-[#35105E] dark:border-[#7135B5]/60 dark:text-[#E8DDFF] text-xs font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]" />
            <span className="capitalize">Role: {currentUser.role.replace('_', ' ')}</span>
          </span>
        </div>
      </div>

      {/* Submenu Navigation Tabs */}
      <div className="mj-tactile-tab-bar p-1.5 rounded-2xl flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {[
          ...(isSuperAdmin
            ? [
                { id: 'overview', label: 'Database Overview', icon: Database, badge: undefined },
                { id: 'wo_database', label: 'WO Master Database', icon: Layers, badge: totalWOs },
                { id: 'import_history', label: 'Import History', icon: History, badge: importHistoryLogs.length },
                { id: 'duplicate_checker', label: 'Duplicate Checker', icon: Copy, badge: duplicateGroups.length, badgeColor: 'rose' },
                { id: 'data_validation', label: 'Data Validation', icon: AlertTriangle, badge: validationIssues.length, badgeColor: 'amber' },
                { id: 'data_archive', label: 'Data Archive', icon: Archive, badge: archivedWOs }
              ]
            : []),
          ...(canAccessDataDeletion
            ? [{ id: 'data_deletion', label: 'Data Deletion', icon: Trash2, badge: undefined, badgeColor: 'rose' }]
            : []),
          ...(isSuperAdmin ? [{ id: 'audit_log', label: 'Database Audit Log', icon: ShieldCheck, badge: undefined }] : [])
        ].map(tab => {
          const Icon = tab.icon;
          const isActive = activeSubmenu === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSubmenu(tab.id as DatabaseSubmenu)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 transition-all cursor-pointer ${
                isActive
                  ? 'btn-3d-primary text-white'
                  : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--theme-text-primary)] dark:hover:text-white hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#2A174B]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums font-extrabold ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : tab.badgeColor === 'rose'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                    : tab.badgeColor === 'amber'
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                    : 'bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#E8DDFF]'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* SUBMENU 1: OVERVIEW */}
      {activeSubmenu === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3.5">
            <div className="card-3d-lavender p-4 rounded-2xl">
              <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-bold uppercase">Total Record WO</div>
              <div className="text-2xl font-black font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-white mt-1">{totalWOs}</div>
              <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-0.5">Master record di database</div>
            </div>

            <div className="card-3d-lavender p-4 rounded-2xl">
              <div className="text-[11px] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-bold uppercase">WO Aktif</div>
              <div className="text-2xl font-black font-mono tabular-nums text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] mt-1">{activeWOs}</div>
              <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-0.5">Dalam proses / antrean</div>
            </div>

            <div className="card-3d-lavender p-4 rounded-2xl">
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold uppercase">WO Selesai</div>
              <div className="text-2xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">{completedWOs}</div>
              <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-0.5">Installed &amp; Resolved</div>
            </div>

            <div className="card-3d-lavender p-4 rounded-2xl">
              <div className="text-[11px] text-amber-600 dark:text-amber-400 font-bold uppercase">Perlu Pemeriksaan</div>
              <div className="text-2xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">{validationIssues.length}</div>
              <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-0.5">Jadwal/Field tidak lengkap</div>
            </div>

            <div className="card-3d-lavender p-4 rounded-2xl">
              <div className="text-[11px] text-rose-600 dark:text-rose-400 font-bold uppercase">Duplikasi Terdeteksi</div>
              <div className="text-2xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">{duplicateGroups.length}</div>
              <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-0.5">Grup nomor WO ganda</div>
            </div>
          </div>

          {/* Quick Staff & Infrastructure Distribution */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="card-3d-lavender p-5 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Akun Staff Terdaftar</span>
                <span className="text-xs font-bold font-mono tabular-nums text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">{totalStaff} Akun</span>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <span className="flex items-center gap-1.5 text-[var(--theme-text-primary)] dark:text-[#E8DDFF]"><Wrench className="w-3.5 h-3.5 text-emerald-500" /> Teknisi Aktif</span>
                  <span className="font-bold font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-white">{totalInstallers}</span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <span className="flex items-center gap-1.5 text-[var(--theme-text-primary)] dark:text-[#E8DDFF]"><Building2 className="w-3.5 h-3.5 text-amber-500" /> Leader Mitra</span>
                  <span className="font-bold font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-white">{totalLeaders}</span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <span className="flex items-center gap-1.5 text-[var(--theme-text-primary)] dark:text-[#E8DDFF]"><ShieldCheck className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#7135B5]" /> Super Admin &amp; Dispatch</span>
                  <span className="font-bold font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-white">{totalStaff - totalInstallers - totalLeaders}</span>
                </div>
              </div>
            </div>

            <div className="card-3d-lavender p-5 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Kontraktor &amp; Wilayah</span>
                <span className="text-xs font-bold font-mono tabular-nums text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">{totalContractors} Mitra</span>
              </div>
              <div className="space-y-2 text-xs">
                {contractors.slice(0, 3).map(c => (
                  <div key={c.id} className="p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between">
                    <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate max-w-[180px]">{c.name}</span>
                    <span className="font-mono text-[10px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">{c.code}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card-3d-lavender p-5 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Status Integritas Data</span>
                <span className={`text-xs font-bold ${duplicateGroups.length === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {duplicateGroups.length === 0 ? 'Optimal' : 'Perlu Tindakan'}
                </span>
              </div>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-relaxed">
                {duplicateGroups.length === 0
                  ? 'Tidak ada duplikasi nomor WO terdeteksi dalam database. Sistem anti-duplikasi aktif menjaga 1 record per WO Number.'
                  : `Ditemukan ${duplicateGroups.length} grup nomor WO yang terduplikasi. Buka tab "Duplicate Checker" untuk rekonsiliasi.`}
              </p>
              <button
                onClick={() => setActiveSubmenu('duplicate_checker')}
                className="btn-3d-lilac w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Periksa Duplikasi Sekarang</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUBMENU 2: WO MASTER DATABASE */}
      {activeSubmenu === 'wo_database' && (
        <div className="space-y-4">
          {/* Table with Embedded Interactive Column Headers */}
          {(() => {
            const effectivePageSize = woPageSize === 'ALL' ? Math.max(1, sortedWODatabase.length) : woPageSize;
            const totalWoPages = Math.max(1, Math.ceil(sortedWODatabase.length / effectivePageSize));
            const safeWoPage = Math.min(woPage, totalWoPages);
            const pagedWOs =
              woPageSize === 'ALL'
                ? sortedWODatabase
                : sortedWODatabase.slice((safeWoPage - 1) * effectivePageSize, safeWoPage * effectivePageSize);

            const contractorFilterOptions = Array.from(
              new Set([
                ...contractors.map(c => c.name?.trim()).filter(Boolean) as string[],
                ...nonDeletedTickets.map(t => (t.contactorName || t.contractorName || '').trim()).filter(Boolean)
              ])
            )
              .sort((a, b) => a.localeCompare(b))
              .map(name => ({ value: name, label: name }));

            const woColumns: ResponsiveColumn<Ticket>[] = [
              {
                key: 'woNumber',
                label: 'WO Number',
                priority: 'hidden_mobile',
                sortable: true,
                headerControl: {
                  kind: 'search',
                  value: searchWo,
                  onChange: val => {
                    setSearchWo(val);
                    setWoPage(1);
                  },
                  placeholder: 'Cari WO Number...'
                },
                render: ticket => (
                  <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                    {ticket.woNumber}
                  </span>
                )
              },
              {
                key: 'appointmentDate',
                label: 'Appointment Date',
                priority: 'primary',
                sortable: true,
                headerControl: {
                  kind: 'date',
                  exactDate: selectedAppointmentDate,
                  dateFrom: appointmentDateFrom,
                  dateTo: appointmentDateTo,
                  supportsExactDate: true,
                  onChangeDates: next => {
                    setSelectedAppointmentDate(next.exactDate);
                    setAppointmentDateFrom(next.dateFrom);
                    setAppointmentDateTo(next.dateTo);
                    setWoPage(1);
                  }
                },
                render: ticket => (
                  <div>
                    <span className="font-semibold font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-white">
                      {ticket.appointmentDate || <span className="text-rose-500 italic">Belum diset</span>}
                    </span>
                    <span className="block text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">{ticket.slotTime || '-'}</span>
                  </div>
                )
              },
              {
                key: 'customer',
                label: 'Customer ID & Nama',
                priority: 'hidden_mobile',
                sortable: true,
                headerControl: {
                  kind: 'search',
                  value: searchCustomer,
                  onChange: val => {
                    setSearchCustomer(val);
                    setWoPage(1);
                  },
                  placeholder: 'Cari Nama / Customer ID...'
                },
                render: ticket => (
                  <div>
                    <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">{ticket.customerName}</div>
                    <div className="font-mono text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                      ID: {ticket.idCustomer || ticket.customerId || '-'}
                    </div>
                  </div>
                )
              },
              {
                key: 'areaContractor',
                label: 'Area & Kontraktor',
                priority: 'secondary',
                sortable: true,
                headerControl: {
                  kind: 'select',
                  value: selectedContractor,
                  defaultValue: 'all',
                  allLabel: 'Semua Kontraktor',
                  options: contractorFilterOptions,
                  onChange: val => {
                    setSelectedContractor(val);
                    setWoPage(1);
                  }
                },
                render: ticket => (
                  <div>
                    <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white">{ticket.area || '-'}</div>
                    <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] truncate max-w-[160px]">
                      {ticket.contactorName || ticket.contractorName || '-'}
                    </div>
                  </div>
                )
              },
              {
                key: 'installer',
                label: 'Teknisi (Installer)',
                priority: 'primary',
                sortable: true,
                render: ticket =>
                  ticket.installerName ? (
                    <span className="font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{ticket.installerName}</span>
                    </span>
                  ) : (
                    <span className="text-[var(--theme-text-muted)] dark:text-[#766B83] italic">Belum di-assign</span>
                  )
              },
              {
                key: 'status',
                label: 'Status',
                priority: 'hidden_mobile',
                sortable: true,
                headerControl: {
                  kind: 'select',
                  value: selectedStatus,
                  defaultValue: 'all',
                  allLabel: 'Semua Status',
                  options: [
                    { value: 'Unassigned', label: 'Unassigned' },
                    { value: 'Assigned', label: 'Assigned' },
                    { value: 'En Route', label: 'En Route' },
                    { value: 'On Site', label: 'On Site' },
                    { value: 'In Progress', label: 'In Progress' },
                    { value: 'Completed', label: 'Completed' },
                    { value: 'Pending Technical', label: 'Pending Technical' },
                    { value: 'Failed / Cancelled', label: 'Failed / Cancelled' }
                  ],
                  onChange: val => {
                    setSelectedStatus(val);
                    setWoPage(1);
                  }
                },
                render: ticket => <StatusInstallerBadge status={ticket.statusWOInstaller} />
              }
            ];

            return (
              <ResponsiveDataTable<Ticket>
                data={pagedWOs}
                columns={woColumns}
                getRowKey={t => t.id}
                sortKey={sortState.column}
                sortDirection={sortState.direction}
                onSort={handleSortWo}
                activeFilterCount={woActiveFilterCount}
                onResetFilters={resetWoFilters}
                emptyState={{
                  title: 'Tidak ada record WO ditemukan',
                  description: 'Tidak ada record WO yang sesuai dengan filter pencarian.'
                }}
                mobileTitle={t => (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">{t.woNumber}</span>
                    <span className="text-[var(--theme-text-primary)] dark:text-white font-bold">· {t.customerName}</span>
                  </div>
                )}
                mobileSubtitle={t => `Customer ID: ${t.idCustomer || t.customerId || '-'}`}
                mobileStatus={t => <StatusInstallerBadge status={t.statusWOInstaller} />}
                desktopActionHeader="Aksi Database"
                getRowActions={t => [
                  {
                    id: 'edit',
                    label: 'Koreksi Data Record',
                    icon: <Edit className="w-3.5 h-3.5" />,
                    onClick: () => handleOpenEdit(t)
                  },
                  t.isArchived
                    ? {
                        id: 'restore',
                        label: archivingIds.has(t.id) ? 'Memulihkan...' : 'Pulihkan dari Arsip',
                        icon: <RefreshCw className={`w-3.5 h-3.5 ${archivingIds.has(t.id) ? 'animate-spin' : ''}`} />,
                        disabled: archivingIds.has(t.id),
                        onClick: () => void handleRestoreTicket(t.id)
                      }
                    : {
                        id: 'archive',
                        label: archivingIds.has(t.id) ? 'Mengarsipkan...' : 'Arsipkan Record WO',
                        icon: <Archive className="w-3.5 h-3.5" />,
                        disabled: archivingIds.has(t.id),
                        onClick: () => void handleArchiveTicket(t.id),
                        variant: 'danger' as const
                      }
                ]}
                renderDesktopActions={ticket => {
                  const isRowPending = archivingIds.has(ticket.id);
                  return (
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(ticket)}
                        className="btn-3d-lilac p-1.5 rounded-lg cursor-pointer"
                        title="Koreksi Data Record"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      {ticket.isArchived ? (
                        <button
                          type="button"
                          disabled={isRowPending}
                          onClick={() => void handleRestoreTicket(ticket.id)}
                          className={`btn-3d-emerald px-2.5 py-1 rounded-lg text-white font-bold text-[10px] cursor-pointer disabled:opacity-50 ${
                            isRowPending ? 'mj-btn-loading' : ''
                          }`}
                          title="Pulihkan dari Arsip"
                        >
                          {isRowPending ? 'Memulihkan...' : 'Pulihkan'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isRowPending}
                          onClick={() => void handleArchiveTicket(ticket.id)}
                          className={`btn-3d-amber p-1.5 rounded-lg text-white cursor-pointer disabled:opacity-50 ${
                            isRowPending ? 'mj-btn-loading' : ''
                          }`}
                          title="Arsipkan Record WO"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                }}
                pagination={
                  filteredWODatabase.length > 0
                    ? {
                        currentPage: safeWoPage,
                        totalPages: totalWoPages,
                        totalItems: filteredWODatabase.length,
                        pageSize: woPageSize,
                        onPageChange: setWoPage,
                        onPageSizeChange: size => {
                          setWoPageSize(size);
                          setWoPage(1);
                        },
                        itemLabel: 'WO'
                      }
                    : undefined
                }
              />
            );
          })()}
        </div>
      )}

      {/* SUBMENU 3: IMPORT HISTORY */}
      {activeSubmenu === 'import_history' && (
        <div className="space-y-4">
          <div className="card-3d-lavender p-5 rounded-2xl space-y-4">
            <div>
              <h3 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white mb-1">
                Riwayat Impor &amp; Batch Audit
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Daftar seluruh proses impor berkas WO (Asynchronous Batch Jobs &amp; Audit Log) yang dieksekusi oleh Super Admin dan Dispatch.
              </p>
            </div>

            {dbImportHistory.length > 0 && (
              <div className="space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  Riwayat Job Import Database ({dbImportHistory.length})
                </div>
                {dbImportHistory.map(hist => (
                  <div
                    key={hist.id}
                    className="p-3.5 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#160D29] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2 flex-wrap">
                        <FileSpreadsheet className="w-4 h-4 text-[#2E7D8B] dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{hist.sourceFile || hist.importName || hist.jobId}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                          {hist.status.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--theme-text-secondary)] dark:text-[#D9CCF2] mt-1">
                        Total: {hist.totalRows} • Sukses: <strong className="text-[#2E7D8B] dark:text-emerald-300">{hist.successCount}</strong> • Duplikat: {hist.duplicateCount} • Gagal: <strong className="text-[#BA1A1A] dark:text-rose-300">{hist.failedCount}</strong>
                        {hist.durationMs ? ` • ${(hist.durationMs / 1000).toFixed(1)}s` : ''}
                      </div>
                      <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-1">
                        Oleh: <strong>{hist.importedBy}</strong> • {new Date(hist.createdAt).toLocaleString('id-ID')}
                      </div>
                    </div>

                    {(hist.failedCount > 0 || hist.duplicateCount > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          void downloadImportErrorsCsv(hist.jobId).catch(err => {
                            toast.error(err?.message || 'Gagal mengunduh error CSV.');
                          });
                        }}
                        className="btn-3d-lilac px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Error CSV</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3">
              {importHistoryLogs.length === 0 && dbImportHistory.length === 0 ? (
                <div className="p-8 text-center text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] text-xs">
                  Belum ada log histori impor WO yang tercatat di sistem.
                </div>
              ) : (
                importHistoryLogs.map(log => (
                  <div key={log.id} className="p-3.5 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#160D29] flex items-start justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        <span>{log.action}</span>
                      </div>
                      <p className="text-[var(--theme-text-secondary)] dark:text-[#D9CCF2] mt-1">{log.details}</p>
                      <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-1.5 flex items-center gap-2">
                        <span>Oleh: <strong>{log.performedBy}</strong> ({log.userRole})</span>
                        <span>·</span>
                        <span>{new Date(log.timestamp).toLocaleString('id-ID')}</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBMENU 4: DUPLICATE CHECKER & AUTOMATED CLEANUP */}
      {activeSubmenu === 'duplicate_checker' && (
        <div className="space-y-5">
          {/* Action Banner: Automated Initialization & Deduplication */}
          <div className="card-3d-lavender p-5 sm:p-6 rounded-2xl space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="p-3 bg-gradient-to-br from-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#5B289B] dark:to-[#35105E] text-white rounded-2xl shadow-md dark:shadow-[0_6px_14px_rgba(53,16,94,0.28)] shrink-0">
                  <Sparkles className="w-5 h-5 text-white dark:text-[#E8DDFF]" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white">
                    Initialisasi &amp; Pembersihan Otomatis Data Ganda (Duplicate Cleanup)
                  </h3>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D9CCF2] mt-1 max-w-2xl leading-relaxed">
                    Sistem otomatis mengaudit seluruh dokumen WO di Supabase PostgreSQL, mendeteksi duplikasi berdasarkan nomor WO dan kombinasi pelanggan, lalu memilih <strong>1 Master Record</strong> terbaik (status paling maju, teknisi terisi, laporan terisi, pembaruan terbaru), menggabungkan data pelengkap, dan menghapus dokumen ganda yang berlebih.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleAuditDuplicatesReadOnly}
                className="btn-3d-primary px-5 py-3 text-white font-bold text-xs rounded-xl cursor-pointer flex items-center justify-center gap-2 shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Audit Duplikasi (Read-Only)</span>
              </button>
            </div>

            {/* Audit & Cleanup Report Summary (7 Metrics) */}
            {auditReport && (
              <div className="pt-4 border-t border-[var(--theme-border)] dark:border-[#35105E] space-y-3 animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <span>Ringkasan Hasil Audit &amp; Pembersihan Database</span>
                  </h4>
                  <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] font-mono">
                    Audit terakhir: baru saja
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                  <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E]">
                    <span className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] block truncate">1. Dokumen Diperiksa</span>
                    <span className="text-lg font-black font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-white mt-1 block">
                      {auditReport.totalInspected}
                    </span>
                  </div>

                  <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl border border-emerald-200 dark:border-emerald-800">
                    <span className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-medium block truncate">2. Data Valid</span>
                    <span className="text-lg font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-1 block">
                      {auditReport.totalValid}
                    </span>
                  </div>

                  <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl border border-amber-200 dark:border-amber-800">
                    <span className="text-[10.5px] text-amber-600 dark:text-amber-400 font-medium block truncate">3. Duplikasi Ditemukan</span>
                    <span className="text-lg font-black font-mono tabular-nums text-amber-700 dark:text-amber-300 mt-1 block">
                      {auditReport.totalDuplicatesDetected}
                    </span>
                  </div>

                  <div className="p-3 bg-[var(--theme-primary-soft)] dark:bg-[#160D29] rounded-xl border border-[var(--theme-primary-border)] dark:border-[#5B289B]">
                    <span className="text-[10.5px] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-medium block truncate">4. Berhasil Dibersihkan</span>
                    <span className="text-lg font-black font-mono tabular-nums text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] mt-1 block">
                      {auditReport.totalDuplicatesCleaned}
                    </span>
                  </div>

                  <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl border border-rose-200 dark:border-rose-800">
                    <span className="text-[10.5px] text-rose-600 dark:text-rose-400 font-medium block truncate">5. Data Konflik</span>
                    <span className="text-lg font-black font-mono tabular-nums text-rose-700 dark:text-rose-300 mt-1 block">
                      {auditReport.totalConflicts}
                    </span>
                  </div>

                  <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl border border-amber-200 dark:border-amber-800">
                    <span className="text-[10.5px] text-amber-700 dark:text-amber-300 font-medium block truncate">6. Perlu Cek Manual</span>
                    <span className="text-lg font-black font-mono tabular-nums text-amber-800 dark:text-amber-200 mt-1 block">
                      {auditReport.totalManualReviewNeeded}
                    </span>
                  </div>

                  <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E]">
                    <span className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] block truncate">7. Proses Gagal</span>
                    <span className="text-lg font-black font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-[#D9CCF2] mt-1 block">
                      {auditReport.totalFailed}
                    </span>
                  </div>
                </div>

                {auditReport.conflictItems.length > 0 && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 rounded-xl border border-rose-200 dark:border-rose-900 text-xs space-y-1.5">
                    <span className="font-bold text-rose-800 dark:text-rose-200">
                      Perhatian: Ditemukan {auditReport.conflictItems.length} record yang memerlukan tinjauan manual:
                    </span>
                    <ul className="list-disc list-inside space-y-0.5 text-rose-700 dark:text-rose-300">
                      {auditReport.conflictItems.map((c, i) => (
                        <li key={i}>
                          <span className="font-mono font-bold">{c.woNumber}</span>: {c.reasons.join(', ')}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* List of Detected Duplicate Groups in Active View */}
          <div className="card-3d-lavender p-5 rounded-2xl">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                  <Copy className="w-4 h-4 text-rose-600" />
                  <span>Daftar Duplikasi WO Aktif ({duplicateGroups.length} grup)</span>
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                  Menampilkan grup record Work Order dengan nomor WO yang sama.
                </p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-bold font-mono tabular-nums ${
                duplicateGroups.length === 0
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
              }`}>
                {duplicateGroups.length} Grup Duplikat
              </span>
            </div>

            {duplicateGroups.length === 0 ? (
              <div className="p-8 text-center rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                <h4 className="font-bold text-sm text-emerald-900 dark:text-emerald-200">Database Bersih dari Duplikasi</h4>
                <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                  Seluruh record Work Order dalam database aktif adalah unik dan memenuhi aturan integritas data.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {duplicateGroups.map(([woKey, dupList]) => (
                  <div key={woKey} className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600" />
                        <span className="font-mono font-black text-sm text-rose-900 dark:text-rose-200">
                          {woKey}
                        </span>
                        <span className="text-xs text-rose-600 font-semibold">
                          ({dupList.length} duplikasi ditemukan)
                        </span>
                      </div>
                      {canAccessDataDeletion && (
                        <button
                          type="button"
                          onClick={() => openInDataDeletion(woKey)}
                          className="btn-3d-crimson px-3 py-1.5 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Kelola di Data Deletion</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {dupList.map((t, idx) => (
                        <div key={t.id} className="p-3 rounded-xl bg-white dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E]">
                          <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] mb-1">
                            <span>Record #{idx + 1} (ID: {t.id})</span>
                            <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#E8DDFF]">{t.dateUpload || t.date}</span>
                          </div>
                          <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">{t.customerName}</div>
                          <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Teknisi: {t.installerName || 'Unassigned'} · Vendor: {t.contactorName} · Status: {t.statusWOInstaller}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBMENU 5: DATA VALIDATION */}
      {activeSubmenu === 'data_validation' && (
        <div className="space-y-4">
          <div className="card-3d-lavender p-5 rounded-2xl">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Audit Kualitas Data (Data Validation)</span>
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                  Mendeteksi field kosong, format Appointment Date tidak valid, atau relasi teknisi tidak sinkron.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200 text-xs font-bold font-mono tabular-nums">
                {validationIssues.length} Isu Terdeteksi
              </span>
            </div>

            {validationIssues.length === 0 ? (
              <div className="p-8 text-center text-emerald-600 font-bold text-xs">
                Seluruh data Work Order memenuhi standar validasi aplikasi.
              </div>
            ) : (
              <div className="divide-y divide-[var(--theme-border)] dark:divide-[#2D1852] text-xs">
                {validationIssues.map(issue => (
                  <div key={issue.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                          {issue.ticket.woNumber || 'NO_WO_EMPTY'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 text-[10px] font-semibold">
                          {issue.field}
                        </span>
                      </div>
                      <p className="text-[var(--theme-text-primary)] dark:text-white font-medium mt-1">{issue.message}</p>
                      <p className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] text-[11px]">Rekomendasi: {issue.recommendation}</p>
                    </div>
                    <button
                      onClick={() => handleOpenEdit(issue.ticket)}
                      className="btn-3d-lilac px-3 py-1.5 font-bold text-[11px] rounded-lg shrink-0 cursor-pointer"
                    >
                      Koreksi
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBMENU 6: DATA ARCHIVE */}
      {activeSubmenu === 'data_archive' && (
        <div className="space-y-4">
          <div className="card-3d-lavender p-5 rounded-2xl">
            <h3 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2 mb-1">
              <Archive className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]" />
              <span>Arsip Data Work Order (Data Archive)</span>
            </h3>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mb-4">
              Menyimpan tiket lama yang sudah selesai atau dibatalkan tanpa menghapus data secara permanen.
            </p>

            {nonDeletedTickets.filter(t => t.isArchived).length === 0 ? (
              <div className="p-8 text-center text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] text-xs">
                Belum ada tiket WO yang diarsipkan di database.
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {nonDeletedTickets.filter(t => t.isArchived).map(t => (
                  <div key={t.id} className="p-3 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#160D29] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white">{t.woNumber}</span>
                      <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] ml-2">· {t.customerName} ({t.appointmentDate || '-'})</span>
                    </div>
                    <button
                      type="button"
                      disabled={archivingIds.has(t.id)}
                      onClick={() => void handleRestoreTicket(t.id)}
                      className={`btn-3d-emerald px-3 py-1.5 min-h-[36px] text-white font-bold rounded-lg text-xs self-start sm:self-auto shrink-0 cursor-pointer disabled:opacity-50 ${
                        archivingIds.has(t.id) ? 'mj-btn-loading' : ''
                      }`}
                    >
                      {archivingIds.has(t.id) ? 'Memulihkan...' : 'Pulihkan dari Arsip'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBMENU 6B: CENTRALIZED DATA DELETION MANAGEMENT */}
      {(activeSubmenu === 'data_deletion' || activeSubmenu === 'deleted_wos') && canAccessDataDeletion && (
        <DataDeletionManagementView initialContext={deletionContext} />
      )}

      {/* SUBMENU 7: DATABASE AUDIT LOG */}
      {activeSubmenu === 'audit_log' && (
        <div className="space-y-4">
          <div className="card-3d-lavender p-5 rounded-2xl">
            <h3 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2 mb-1">
              <ShieldCheck className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]" />
              <span>Audit Trail Mutasi Database</span>
            </h3>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mb-4">
              Pencatatan real-time terhadap perubahan appointment date, impor WO, penugasan teknisi, dan aktivitas staf.
            </p>

            <div className="space-y-2 max-h-[500px] overflow-y-auto text-xs">
              {auditLogs.map(log => (
                <div key={log.id} className="p-3 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#160D29] flex items-start justify-between gap-3">
                  <div>
                    <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">{log.action}</div>
                    <div className="text-[var(--theme-text-secondary)] dark:text-[#D9CCF2] mt-0.5">{log.details}</div>
                    <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-1">
                      Oleh: <strong>{log.performedBy}</strong> ({log.userRole}) · {new Date(log.timestamp).toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Edit Record WO */}
      <ResponsiveModal
        isOpen={Boolean(editingTicket)}
        onClose={() => {
          if (!isSavingEdit) setEditingTicket(null);
        }}
        closeOnBackdropClick={!isSavingEdit}
        title={
          editingTicket ? (
            <span>
              Koreksi Data WO: <span className="font-mono text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">{editingTicket.woNumber}</span>
            </span>
          ) : undefined
        }
        subtitle={editingTicket?.customerName}
        icon={<Edit className="w-4 h-4" />}
        size="md"
        mobileVariant="sheet"
        footer={
          <>
            <button
              type="button"
              disabled={isSavingEdit}
              onClick={() => setEditingTicket(null)}
              className="btn-3d-lilac px-4 py-2 min-h-[40px] rounded-xl font-bold text-xs cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isSavingEdit}
              onClick={() => void handleSaveEdit()}
              className={`btn-3d-primary px-4 py-2 min-h-[40px] rounded-xl text-white font-bold text-xs cursor-pointer disabled:opacity-50 ${
                isSavingEdit ? 'mj-btn-loading' : ''
              }`}
            >
              {isSavingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </>
        }
      >
        {editingTicket && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-[#E8DDFF] mb-1">Nama Pelanggan</label>
              <input
                type="text"
                value={editForm.customerName || ''}
                onChange={e => setEditForm({ ...editForm, customerName: e.target.value })}
                className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl text-[var(--theme-text-primary)] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-[#E8DDFF] mb-1">Appointment Date</label>
                <input
                  type="date"
                  value={editForm.appointmentDate || ''}
                  onChange={e => setEditForm({ ...editForm, appointmentDate: e.target.value })}
                  className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl text-[var(--theme-text-primary)] dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-[#E8DDFF] mb-1">Slot Waktu</label>
                <input
                  type="text"
                  value={editForm.slotTime || ''}
                  onChange={e => setEditForm({ ...editForm, slotTime: e.target.value })}
                  className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl text-[var(--theme-text-primary)] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-[#E8DDFF] mb-1">Kontraktor</label>
              <select
                value={editForm.contactorName || ''}
                onChange={e => setEditForm({ ...editForm, contactorName: e.target.value })}
                className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl text-[var(--theme-text-primary)] dark:text-white"
              >
                {contractors.map((c, cIdx) => (
                  <option key={`edit-contractor-${c.id || c.name}-${cIdx}`} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[var(--theme-text-primary)] dark:text-[#E8DDFF] mb-1">Teknisi (Installer)</label>
              <input
                type="text"
                value={editForm.installerName || ''}
                onChange={e => setEditForm({ ...editForm, installerName: e.target.value })}
                placeholder="Nama teknisi penugasan"
                className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl text-[var(--theme-text-primary)] dark:text-white"
              />
            </div>
          </div>
        )}
      </ResponsiveModal>
    </div>
  );
};
