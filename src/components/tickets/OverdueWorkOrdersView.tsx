import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  CalendarClock,
  Clock,
  Copy,
  Download,
  Eye,
  Filter,
  History,
  MapPin,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Wrench,
  CheckCircle2,
  XCircle,
  Ban,
  Upload,
  FileSpreadsheet,
  Play,
  Loader2
} from 'lucide-react';
import {
  BulkRescheduleResponse,
  ImportValidationStatus,
  OverdueDurationBucket,
  RescheduleImportParsedRowInput,
  RescheduleImportPreviewResponse,
  RescheduleJobState,
  Ticket
} from '../../types/index.ts';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import { useAnimation } from '../../context/AnimationContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { supabaseDb } from '../../services/supabaseDb';
import {
  getOverdueBucketLabel,
  getOverdueDurationLabel
} from '../../services/woClassificationService';
import {
  formatAppointmentDateDisplay,
  getJakartaDateString,
  getTicketAppointmentDate,
  parseAppointmentDate
} from '../../services/appointmentDateParser';
import {
  isInstallerActiveCheckedInUnfinished,
  isTicketClosed
} from '../../services/woLifecycleService';
import { isTicketInLeaderScope } from '../../services/assignmentClientHelpers';
import {
  buildTechnicianCapacitySummaries,
  DEFAULT_LEADER_QUOTA_CONFIG,
  fetchLeaderTechnicianCapacity,
  LeaderQuotaConfig,
  resolveLeaderQuotaAccess
} from '../../services/leaderQuotaService';
import { StatusAgentBadge, StatusApprovalBadge, StatusInstallerBadge } from '../common/Badge';
import { PaginationBar } from '../common/PaginationBar';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { TableSelectionToolbar } from '../common/TableSelectionToolbar';
import { FloatingScrollToTableButton } from '../common/FloatingScrollToTableButton';
import { LeaderTwoStepReassignModal } from '../portals/LeaderTwoStepReassignModal';
import { openCustomerAddressInGoogleMaps } from '../../services/mapsService';
import {
  HeaderCategoryDropdown,
  HeaderDateSortFilterPopover,
  HeaderSearchPopover,
  HeaderSortButton,
  TableResetFilterButton
} from '../common/InteractiveTableHeader';
import { ActionDropdownMenu, DropdownActionItem } from '../common/ActionDropdownMenu';
import { getNextSortDirection, sortDataArray, SortDirection } from '../../utils/tableSorting';
import { LeaveOverrideConfirmModal } from './LeaveOverrideConfirmModal';
import {
  canCloseLeaveOverrideModal,
  executeLeaveOverrideSubmission,
  extractInstallerLeaveConflict,
  type LeaveOverrideModalState,
  type LeaveOverrideRetryResult
} from '../../utils/staffLeaveHelpers';
import {
  computePageSelectionState,
  evaluateOverdueRescheduleEligibility,
  OverdueEligibilityResult,
  reconcileSelectedIds,
  toggleSelectAllOnPage,
  toggleSingleSelectedId,
  validateBulkRescheduleInput
} from '../../utils/overdueBulkRescheduleHelpers';
import { parseOverdueExportWorksheetRows } from '../../utils/overdueImportHelpers';

const BULK_RESCHEDULE_SLOT_OPTIONS = [
  '09:00 - 11:00 WIB',
  '11:00 - 13:00 WIB',
  '13:00 - 15:00 WIB',
  '15:00 - 17:00 WIB'
];

interface OverdueWorkOrdersViewProps {
  onSelectTicket: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onNavigate?: (tab: string) => void;
}

const DURATION_BUCKET_CARDS: Array<{
  key: 'ALL' | OverdueDurationBucket;
  label: string;
  hint: string;
  countKey: 'totalOverdue' | 'overdue1Day' | 'overdue2To3Days' | 'overdue4To7Days' | 'criticalOverdueGt7Days';
  toneClass: string;
  activeRing: string;
}> = [
  {
    key: 'ALL',
    label: 'Total Overdue WO',
    hint: 'Semua WO melewati jadwal',
    countKey: 'totalOverdue',
    toneClass: 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]',
    activeRing: 'border-[var(--theme-primary)] ring-2 ring-[var(--theme-primary)]/20 bg-[var(--theme-primary-soft)] dark:border-[#58149C] dark:ring-[#58149C]/20 dark:bg-[#261942]'
  },
  {
    key: '1_day',
    label: 'Overdue 1 Day',
    hint: 'Terlambat 1 hari WIB',
    countKey: 'overdue1Day',
    toneClass: 'text-[#3E81C6] dark:text-sky-300',
    activeRing: 'border-[#3E81C6] ring-2 ring-[#3E81C6]/20 bg-[#E7F1FB] dark:border-[#1D4ED8] dark:ring-[#1D4ED8]/20 dark:bg-sky-950/30'
  },
  {
    key: '2_3_days',
    label: 'Overdue 2–3 Days',
    hint: 'Terlambat 2–3 hari WIB',
    countKey: 'overdue2To3Days',
    toneClass: 'text-[#9D661F] dark:text-amber-300',
    activeRing: 'border-[#C88735] ring-2 ring-[#C88735]/20 bg-[#FFF2D9] dark:border-[#D97706] dark:ring-[#D97706]/20 dark:bg-amber-950/30'
  },
  {
    key: '4_7_days',
    label: 'Overdue 4–7 Days',
    hint: 'Prioritas eskalasi 4–7 hari',
    countKey: 'overdue4To7Days',
    toneClass: 'text-[#C88735] dark:text-orange-300',
    activeRing: 'border-[#C88735] ring-2 ring-[#C88735]/20 bg-[#FFF2D9]/80 dark:border-[#EA580C] dark:ring-[#EA580C]/20 dark:bg-orange-950/30'
  },
  {
    key: 'gt_7_days',
    label: 'Critical Overdue (>7 Days)',
    hint: 'Kritis melebihi 7 hari',
    countKey: 'criticalOverdueGt7Days',
    toneClass: 'text-[#9B2C37] dark:text-rose-300',
    activeRing: 'border-[#D45B66] ring-2 ring-[#D45B66]/20 bg-[#FCE9EB] dark:border-[#DC2626] dark:ring-[#DC2626]/20 dark:bg-rose-950/30'
  }
];

function formatLastUpdatedJakarta(raw?: string): string {
  if (!raw) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(raw));
  } catch {
    return String(raw).slice(0, 16);
  }
}

function getDurationTextBadgeClass(bucket?: OverdueDurationBucket | null): string {
  if (bucket === 'gt_7_days') {
    return 'bg-[#FCE9EB] text-[#9B2C37] border-[#F3C5CA] dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800';
  }
  if (bucket === '4_7_days') {
    return 'bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-800';
  }
  if (bucket === '2_3_days') {
    return 'bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800';
  }
  return 'bg-[#E7F1FB] text-[#3E81C6] border-[#C6DDF6] dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800';
}

export const OverdueWorkOrdersView: React.FC<OverdueWorkOrdersViewProps> = ({
  onSelectTicket,
  onOpenWhatsApp
}) => {
  const {
    currentUser,
    tickets,
    users,
    todayWIB,
    overdueTickets,
    exceptionTickets,
    overdueSummary,
    refreshOverdueTickets,
    reassignTicketPersonnel,
    rescheduleOverdueAppointment,
    bulkRescheduleOverdueAppointments,
    previewOverdueImportReschedule,
    startOverdueImportReschedule,
    resumeRescheduleJob,
    retryFailedRescheduleJob,
    fetchActiveRescheduleJobs,
    hasPermission,
    contractorsList,
    areasList
  } = useApp();
  const { toast } = useToast();
  const { isCompactUI } = useResponsiveViewport();

  const canViewExceptions = currentUser.role === 'super_admin';
  const isLeaderRole = currentUser.role === 'leader';
  const canReassignRole = currentUser.role === 'leader' || currentUser.role === 'super_admin';

  const canRoleRescheduleOverdue = useMemo(() => {
    if (currentUser.role === 'installer') return false;
    if (currentUser.role === 'super_admin') return true;
    if (currentUser.role === 'dispatch') {
      return hasPermission('edit_wo_data') || hasPermission('manage_leader_schedule');
    }
    if (currentUser.role === 'leader') {
      return hasPermission('edit_wo_data') || hasPermission('manage_leader_schedule');
    }
    return false;
  }, [currentUser.role, hasPermission]);

  const canRescheduleTicket = (ticket: Ticket): boolean => {
    if (!canRoleRescheduleOverdue) return false;
    if (!ticket || ticket.isDeleted || ticket.isArchived) return false;
    if (isTicketClosed(ticket)) return false;
    if (ticket.rescheduledToWoId || ticket.rescheduledToWoNumber || ticket.isRescheduledSuperseded) return false;
    if (currentUser.role === 'leader' && !isTicketInLeaderScope(ticket, currentUser)) {
      return false;
    }
    return true;
  };

  const [viewMode, setViewMode] = useState<'overdue' | 'exception'>('overdue');
  const [woSearch, setWoSearch] = useState('');
  const [customerIdSearch, setCustomerIdSearch] = useState('');
  const [customerNameSearch, setCustomerNameSearch] = useState('');
  const [contractorFilter, setContractorFilter] = useState('ALL');
  const [areaFilter, setAreaFilter] = useState('ALL');
  const [installerFilter, setInstallerFilter] = useState('ALL');
  const [durationFilter, setDurationFilter] = useState<'ALL' | OverdueDurationBucket>('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [exactAppointmentDate, setExactAppointmentDate] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortColumn, setSortColumn] = useState<string>('appointmentDate');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(25);

  const { withFloatingLoading } = useAnimation();
  const refreshInFlightRef = useRef(false);
  const reassignInFlightRef = useRef(false);
  const leaveOverrideInFlightRef = useRef(false);
  const rescheduleInFlightRef = useRef(false);
  const bulkInFlightRef = useRef(false);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const overdueTableSectionRef = useRef<HTMLDivElement | null>(null);
  const [hasSamePageKpiSelection, setHasSamePageKpiSelection] = useState(false);
  const [leaveConflictModal, setLeaveConflictModal] = useState<LeaveOverrideModalState | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Leader two-step reassign modal state
  const [reassignTicket, setReassignTicket] = useState<Ticket | null>(null);
  const [isReassignSubmitting, setIsReassignSubmitting] = useState(false);

  // Overdue Reschedule Appointment Date modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<Ticket | null>(null);
  const [rescheduleNewDate, setRescheduleNewDate] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [rescheduleIdempotencyKey, setRescheduleIdempotencyKey] = useState('');
  const [isRescheduleSubmitting, setIsRescheduleSubmitting] = useState(false);

  // Bulk Selection & Bulk Reschedule modal state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkNewDate, setBulkNewDate] = useState('');
  const [bulkSlotTime, setBulkSlotTime] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkIdempotencyKey, setBulkIdempotencyKey] = useState('');
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkRescheduleResponse | null>(null);
  const [bulkResultJob, setBulkResultJob] = useState<RescheduleJobState | null>(null);
  const [bulkResultFilter, setBulkResultFilter] = useState<'all' | 'issues' | 'succeeded'>('all');
  const [bulkJobProgress, setBulkJobProgress] = useState<RescheduleJobState | null>(null);
  const [resumableJobs, setResumableJobs] = useState<RescheduleJobState[]>([]);
  const [isResumingJobId, setIsResumingJobId] = useState<string | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  // Superadmin Overdue Import Reschedule modal state
  const isSuperAdmin = currentUser.role === 'super_admin';
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importStep, setImportStep] = useState<'upload' | 'preview' | 'executing' | 'result'>('upload');
  const [importFileName, setImportFileName] = useState('');
  const [importParsedRows, setImportParsedRows] = useState<RescheduleImportParsedRowInput[]>([]);
  const [importPreview, setImportPreview] = useState<RescheduleImportPreviewResponse | null>(null);
  const [importPreviewFilter, setImportPreviewFilter] = useState<'all' | 'ready' | 'issues'>('all');
  const [importReason, setImportReason] = useState('');
  const [importIdempotencyKey, setImportIdempotencyKey] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importIsParsing, setImportIsParsing] = useState(false);
  const [importIsExecuting, setImportIsExecuting] = useState(false);
  const [isExportingImportResult, setIsExportingImportResult] = useState(false);
  const [importJobState, setImportJobState] = useState<RescheduleJobState | null>(null);
  const [importNeedsResume, setImportNeedsResume] = useState(false);
  const [importResultFilter, setImportResultFilter] = useState<'all' | 'succeeded' | 'failed' | 'skipped'>('all');
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const importInFlightRef = useRef(false);

  const boundLeaderContractor = String(currentUser.contractor || '').trim();
  const initialQuotaAccess = resolveLeaderQuotaAccess(currentUser);

  const [quotaConfig, setQuotaConfig] = useState<LeaderQuotaConfig>(() => ({
    ...DEFAULT_LEADER_QUOTA_CONFIG,
    contractorName: isLeaderRole ? boundLeaderContractor : (currentUser.contractor || contractorsList?.[0] || '')
  }));
  const [quotaUnavailableReason, setQuotaUnavailableReason] = useState<string | null>(() =>
    isLeaderRole ? initialQuotaAccess.unavailableReason : null
  );

  useEffect(() => {
    let active = true;
    const verifyServerOverdue = async () => {
      setServerError(null);
      try {
        const res = await supabaseDb.fetchOverdueWorkOrders();
        if (!active) return;
        if (!res.success && res.error) {
          setServerError(res.error.message);
        }
      } catch (err: any) {
        if (active) setServerError(err?.message || 'Gagal sinkronisasi daftar Overdue WO');
      }
    };
    void verifyServerOverdue();
    if (canRoleRescheduleOverdue) {
      fetchActiveRescheduleJobs(true)
        .then(async jobs => {
          if (!active) return;
          const list = Array.isArray(jobs) ? [...jobs] : [];
          // Fallback check for active job persisted in localStorage/sessionStorage if list missed it
          try {
            const rawSaved =
              (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('mj_active_reschedule_job_v1')) ||
              (typeof localStorage !== 'undefined' && localStorage.getItem('mj_active_reschedule_job_v1'));
            if (rawSaved) {
              const parsed = JSON.parse(rawSaved);
              const savedId = String(parsed?.jobId || '').trim();
              if (savedId && !list.some(j => j.jobId === savedId)) {
                const st = await supabaseDb.getRescheduleJobStatus(savedId);
                if (active && st.success && st.data && (st.data.status === 'QUEUED' || st.data.status === 'PROCESSING')) {
                  list.unshift(st.data);
                }
              }
            }
          } catch {}
          if (active) setResumableJobs(list);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [todayWIB, canRoleRescheduleOverdue]);

  useEffect(() => {
    if (!isLeaderRole) return;
    let active = true;
    const access = resolveLeaderQuotaAccess(currentUser);
    if (!access.canFetch) {
      setQuotaConfig({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
      setQuotaUnavailableReason(access.unavailableReason);
      return;
    }
    setQuotaUnavailableReason(null);
    fetchLeaderTechnicianCapacity()
      .then(res => {
        if (!active) return;
        if (res.success && res.config) {
          setQuotaConfig(res.config);
          setQuotaUnavailableReason(null);
        } else {
          setQuotaConfig({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
          setQuotaUnavailableReason(res.error || 'Kapasitas kuota teknisi tidak tersedia.');
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setQuotaConfig({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
        setQuotaUnavailableReason(err?.message || 'Kapasitas kuota teknisi tidak tersedia.');
      });
    return () => {
      active = false;
    };
  }, [isLeaderRole, currentUser.role, currentUser.contractor]);

  const activePool = useMemo(() => {
    if (viewMode === 'exception' && canViewExceptions) {
      return exceptionTickets;
    }
    return overdueTickets;
  }, [viewMode, canViewExceptions, exceptionTickets, overdueTickets]);

  const filterOptions = useMemo(() => {
    const contractors = new Set<string>();
    const areas = new Set<string>();
    const leaders = new Set<string>();
    const installers = new Set<string>();
    const statuses = new Set<string>();

    activePool.forEach(t => {
      const c = String(t.contactorName || t.contractorName || '').trim();
      if (c) contractors.add(c);
      const a = String(t.area || '').trim();
      if (a) areas.add(a);
      const l = String(t.leaderName || t.corlapName || '').trim();
      if (l) leaders.add(l);
      const i = String(t.installerName || '').trim();
      if (i) installers.add(i);
      const sa = String(t.statusWOAgent || '').trim();
      if (sa) statuses.add(sa);
      const si = String(t.statusWOInstaller || '').trim();
      if (si) statuses.add(si);
    });

    if (contractors.size === 0 && !isLeaderRole) {
      (contractorsList || []).forEach(c => c && contractors.add(c));
    }
    if (areas.size === 0 && !isLeaderRole) {
      (areasList || []).forEach(a => a && areas.add(a));
    }

    return {
      contractors: Array.from(contractors).sort((a, b) => a.localeCompare(b)),
      areas: Array.from(areas).sort((a, b) => a.localeCompare(b)),
      leaders: Array.from(leaders).sort((a, b) => a.localeCompare(b)),
      installers: Array.from(installers).sort((a, b) => a.localeCompare(b)),
      statuses: Array.from(statuses).sort((a, b) => a.localeCompare(b))
    };
  }, [activePool, contractorsList, areasList, isLeaderRole]);

  const handleCycleSort = (colKey: string) => {
    const nextDir = getNextSortDirection(sortColumn, sortDirection, colKey);
    setSortColumn(nextDir ? colKey : 'appointmentDate');
    setSortDirection(nextDir);
  };

  const filteredTickets = useMemo(() => {
    const qWo = woSearch.trim().toLowerCase();
    const qCid = customerIdSearch.trim().toLowerCase();
    const qCname = customerNameSearch.trim().toLowerCase();

    const list = activePool.filter(t => {
      if (qWo && !String(t.woNumber || '').toLowerCase().includes(qWo)) return false;
      if (qCid && !String(t.idCustomer || t.customerId || '').toLowerCase().includes(qCid)) return false;
      if (qCname && !String(t.customerName || '').toLowerCase().includes(qCname)) return false;

      if (contractorFilter !== 'ALL') {
        const c = String(t.contactorName || t.contractorName || '').trim().toLowerCase();
        if (c !== contractorFilter.trim().toLowerCase()) return false;
      }

      if (areaFilter !== 'ALL') {
        const a = String(t.area || '').trim().toLowerCase();
        if (a !== areaFilter.trim().toLowerCase()) return false;
      }

      if (installerFilter !== 'ALL') {
        const i = String(t.installerName || '').trim().toLowerCase();
        if (i !== installerFilter.trim().toLowerCase()) return false;
      }

      if (viewMode === 'overdue' && durationFilter !== 'ALL') {
        if (t.overdueDurationBucket !== durationFilter) return false;
      }

      if (statusFilter !== 'ALL') {
        const sa = String(t.statusWOAgent || '').trim().toLowerCase();
        const si = String(t.statusWOInstaller || '').trim().toLowerCase();
        const target = statusFilter.trim().toLowerCase();
        if (sa !== target && si !== target) return false;
      }

      if (exactAppointmentDate || dateFrom || dateTo) {
        const normalizedDate = getTicketAppointmentDate(t) || '';
        if (!normalizedDate) return false;
        if (exactAppointmentDate && normalizedDate !== exactAppointmentDate) return false;
        if (dateFrom && normalizedDate < dateFrom) return false;
        if (dateTo && normalizedDate > dateTo) return false;
      }

      return true;
    });

    if (!sortDirection) return list;

    return sortDataArray(
      list,
      sortColumn,
      sortDirection,
      (item, col) => {
        if (col === 'woNumber') return item.woNumber || '';
        if (col === 'idCustomer') return item.idCustomer || item.customerId || '';
        if (col === 'customerName') return item.customerName || '';
        if (col === 'contractor') return item.contactorName || item.contractorName || '';
        if (col === 'area') return item.area || '';
        if (col === 'appointmentDate') return getTicketAppointmentDate(item) || item.appointmentDate || '';
        if (col === 'installerName') return item.installerName || '';
        if (col === 'status') return item.statusWOInstaller || item.statusWOAgent || '';
        if (col === 'overdueDays') return item.overdueDays ?? null;
        if (col === 'updatedAt') return item.updatedAt || item.createdAt || '';
        return (item as any)[col];
      }
    ).sort((a, b) => {
      if (sortColumn !== 'appointmentDate') return 0;
      const da = getTicketAppointmentDate(a) || a.appointmentDate || '';
      const db = getTicketAppointmentDate(b) || b.appointmentDate || '';
      if (da !== db) return 0;
      return String(a.woNumber || '').localeCompare(String(b.woNumber || ''));
    });
  }, [
    activePool,
    woSearch,
    customerIdSearch,
    customerNameSearch,
    contractorFilter,
    areaFilter,
    installerFilter,
    viewMode,
    durationFilter,
    statusFilter,
    exactAppointmentDate,
    dateFrom,
    dateTo,
    sortColumn,
    sortDirection
  ]);

  // Reset pagination whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    viewMode,
    woSearch,
    customerIdSearch,
    customerNameSearch,
    contractorFilter,
    areaFilter,
    installerFilter,
    durationFilter,
    statusFilter,
    exactAppointmentDate,
    dateFrom,
    dateTo,
    sortColumn,
    sortDirection
  ]);

  const totalPages = useMemo(() => {
    if (pageSize === 'ALL') return 1;
    return Math.max(1, Math.ceil(filteredTickets.length / pageSize));
  }, [filteredTickets.length, pageSize]);

  const paginatedTickets = useMemo(() => {
    if (pageSize === 'ALL') return filteredTickets;
    const start = (currentPage - 1) * pageSize;
    return filteredTickets.slice(start, start + pageSize);
  }, [filteredTickets, currentPage, pageSize]);

  const showSelectionControls = canRoleRescheduleOverdue && viewMode === 'overdue';

  const eligibilityById = useMemo(() => {
    const map = new Map<string, OverdueEligibilityResult>();
    const ctx = {
      canRoleReschedule: canRoleRescheduleOverdue,
      role: currentUser.role,
      user: currentUser,
      viewMode
    };
    for (const t of filteredTickets) {
      map.set(t.id, evaluateOverdueRescheduleEligibility(t, ctx));
    }
    return map;
  }, [filteredTickets, canRoleRescheduleOverdue, currentUser, viewMode]);

  const eligibleVisibleIdSet = useMemo(() => {
    const set = new Set<string>();
    eligibilityById.forEach((res, id) => {
      if (res.eligible) set.add(id);
    });
    return set;
  }, [eligibilityById]);

  useEffect(() => {
    setSelectedIds(prev => {
      const next = reconcileSelectedIds(prev, eligibleVisibleIdSet);
      if (next.length === prev.length && next.every((id, i) => id === prev[i])) {
        return prev;
      }
      return next;
    });
  }, [eligibleVisibleIdSet]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const eligiblePageIds = useMemo(
    () => paginatedTickets.filter(t => eligibilityById.get(t.id)?.eligible).map(t => t.id),
    [paginatedTickets, eligibilityById]
  );

  const pageSelectionState = useMemo(
    () => computePageSelectionState(eligiblePageIds, selectedIdSet),
    [eligiblePageIds, selectedIdSet]
  );

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = pageSelectionState.indeterminate;
    }
  }, [pageSelectionState.indeterminate, isCompactUI, showSelectionControls, filteredTickets.length]);

  const selectedTickets = useMemo(
    () => filteredTickets.filter(t => selectedIdSet.has(t.id)),
    [filteredTickets, selectedIdSet]
  );

  const bulkValidation = useMemo(
    () => validateBulkRescheduleInput(selectedTickets, bulkNewDate),
    [selectedTickets, bulkNewDate]
  );

  const leaderInstallers = useMemo(() => {
    if (!canReassignRole) return [];
    const leaderContractor = isLeaderRole ? String(currentUser.contractor || '').trim().toLowerCase() : '';
    const leaderArea = isLeaderRole ? String(currentUser.area || '').trim().toLowerCase() : '';
    return (users || []).filter(u => {
      if (u.role !== 'installer' || u.active === false || u.isDeleted || u.isArchived) return false;
      if (leaderContractor) {
        const uc = String(u.contractor || '').trim().toLowerCase();
        if (!uc || (!uc.includes(leaderContractor) && !leaderContractor.includes(uc))) return false;
      }
      if (leaderArea && u.area) {
        const ua = String(u.area || '').trim().toLowerCase();
        if (!ua.includes(leaderArea) && !leaderArea.includes(ua)) return false;
      }
      return true;
    });
  }, [canReassignRole, isLeaderRole, users, currentUser.contractor, currentUser.area]);

  const technicianCapacitySummaries = useMemo(() => {
    if (!canReassignRole) return [];
    const todayContractorTickets = (tickets || []).filter(t => {
      if (t.isArchived || t.isDeleted) return false;
      const leaderContractor = isLeaderRole ? String(currentUser.contractor || '').trim().toLowerCase() : '';
      if (!leaderContractor) return true;
      const tc = String(t.contactorName || t.contractorName || '').trim().toLowerCase();
      return Boolean(tc && (tc.includes(leaderContractor) || leaderContractor.includes(tc)));
    });
    return buildTechnicianCapacitySummaries({
      installers: leaderInstallers,
      todayTickets: todayContractorTickets,
      quotaConfig,
      targetDate: todayWIB
    });
  }, [canReassignRole, isLeaderRole, leaderInstallers, tickets, currentUser.contractor, quotaConfig, todayWIB]);

  const activeFilterCount = useMemo(() => {
    let c = 0;
    if (woSearch.trim()) c++;
    if (customerIdSearch.trim()) c++;
    if (customerNameSearch.trim()) c++;
    if (contractorFilter !== 'ALL') c++;
    if (areaFilter !== 'ALL') c++;
    if (installerFilter !== 'ALL') c++;
    if (durationFilter !== 'ALL') c++;
    if (statusFilter !== 'ALL') c++;
    if (exactAppointmentDate || dateFrom || dateTo) c++;
    return c;
  }, [
    woSearch,
    customerIdSearch,
    customerNameSearch,
    contractorFilter,
    areaFilter,
    installerFilter,
    durationFilter,
    statusFilter,
    exactAppointmentDate,
    dateFrom,
    dateTo
  ]);

  const hasActiveFilters = activeFilterCount > 0;

  const resetFilters = () => {
    setWoSearch('');
    setCustomerIdSearch('');
    setCustomerNameSearch('');
    setContractorFilter('ALL');
    setAreaFilter('ALL');
    setInstallerFilter('ALL');
    setDurationFilter('ALL');
    setStatusFilter('ALL');
    setExactAppointmentDate('');
    setDateFrom('');
    setDateTo('');
    setSortColumn('appointmentDate');
    setSortDirection('asc');
    setHasSamePageKpiSelection(false);
    setCurrentPage(1);
  };

  const handleManualRefresh = async () => {
    if (refreshInFlightRef.current || isSyncing) return;
    refreshInFlightRef.current = true;
    setIsSyncing(true);
    setServerError(null);
    try {
      await withFloatingLoading('overdue_refresh', 'Menyegarkan data Overdue WO...', async () => {
        await refreshOverdueTickets();
        const res = await supabaseDb.fetchOverdueWorkOrders();
        if (!res.success && res.error) {
          setServerError(res.error.message);
        } else {
          toast.success('Daftar Overdue WO diperbarui dari server.', 'Sinkronisasi Selesai');
        }
      });
    } catch (err: any) {
      setServerError(err?.message || 'Gagal memperbarui Overdue WO');
    } finally {
      refreshInFlightRef.current = false;
      setIsSyncing(false);
    }
  };

  const handleExportExcel = async () => {
    if (filteredTickets.length === 0 || isExportingExcel) {
      if (filteredTickets.length === 0) {
        toast.warning('Tidak ada data untuk diekspor.', 'Export Kosong');
      }
      return;
    }

    setIsExportingExcel(true);
    try {
      let sourcePool: Ticket[] = filteredTickets;
      const exportRes = await supabaseDb.exportAllWorkOrdersCursor({
        mode: viewMode === 'exception' ? 'exception' : 'overdue',
        contractor: contractorFilter !== 'ALL' ? contractorFilter : undefined,
        area: areaFilter !== 'ALL' ? areaFilter : undefined,
        appointmentDate: exactAppointmentDate || undefined,
        appointmentDateFrom: dateFrom || undefined,
        appointmentDateTo: dateTo || undefined,
        pageSize: 500
      });

      if (exportRes.success && exportRes.data && exportRes.data.tickets.length >= filteredTickets.length) {
        const qWo = woSearch.trim().toLowerCase();
        const qCid = customerIdSearch.trim().toLowerCase();
        const qCname = customerNameSearch.trim().toLowerCase();
        sourcePool = exportRes.data.tickets.filter(t => {
          if (qWo && !String(t.woNumber || '').toLowerCase().includes(qWo)) return false;
          if (qCid && !String(t.idCustomer || t.customerId || '').toLowerCase().includes(qCid)) return false;
          if (qCname && !String(t.customerName || '').toLowerCase().includes(qCname)) return false;
          if (installerFilter !== 'ALL') {
            const inst = String(t.installerName || '').trim().toLowerCase();
            if (inst !== installerFilter.trim().toLowerCase()) return false;
          }
          if (viewMode === 'overdue' && durationFilter !== 'ALL') {
            if (t.overdueDurationBucket !== durationFilter) return false;
          }
          if (statusFilter !== 'ALL') {
            const sa = String(t.statusWOAgent || '').trim().toLowerCase();
            const si = String(t.statusWOInstaller || '').trim().toLowerCase();
            const target = statusFilter.trim().toLowerCase();
            if (sa !== target && si !== target) return false;
          }
          return true;
        });
      }

      if (sourcePool.length === 0) {
        toast.warning('Tidak ada data untuk diekspor.', 'Export Kosong');
        return;
      }

      const rows = sourcePool.map(t => ({
        'WO Number': t.woNumber,
        'Customer ID': t.idCustomer || t.customerId || '-',
        'Customer Name': t.customerName,
        'Contractor/Vendor': t.contactorName || t.contractorName || '-',
        Area: t.area || '-',
        'Appointment Date': t.appointmentDate || '-',
        Leader: t.leaderName || t.corlapName || '-',
        'Installer/Technician': t.installerName || 'Unassigned',
        'Status WO Agent': t.statusWOAgent || '-',
        'Status WO Installer': t.statusWOInstaller || '-',
        'Approval Status': t.approvalStatus || 'NONE',
        'Overdue Duration':
          viewMode === 'exception' ? 'Exception (Tanggal Invalid)' : getOverdueDurationLabel(t.overdueDays || 0),
        'Last Updated': formatLastUpdatedJakarta(t.updatedAt || t.createdAt)
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, viewMode === 'exception' ? 'Exception WO' : 'Overdue WO');
      XLSX.writeFile(wb, `MoraJaws_${viewMode === 'exception' ? 'Exception' : 'Overdue'}_WO_${todayWIB}.xlsx`);
      toast.success(`${rows.length} baris berhasil diekspor ke Excel.`, 'Export Berhasil');
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengekspor data Overdue WO.', 'Export Gagal');
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleOpenReassign = (ticket: Ticket) => {
    if (!canReassignRole) return;
    if (!ticket.installerName) {
      toast.warning('Tiket ini belum memiliki teknisi awal.', 'Belum Di-assign');
      return;
    }
    if (isTicketClosed(ticket)) {
      toast.error('WO yang sudah selesai atau ditutup tidak dapat di-reassign.', 'Reassign Ditolak');
      return;
    }
    setReassignTicket(ticket);
  };

  const executeConfirmReassign = async (
    payload: {
      ticket: Ticket;
      targetInstallerId: string;
      targetInstallerName: string;
      reason: string;
      prepareWhatsAppNotice: boolean;
    },
    overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ): Promise<LeaveOverrideRetryResult> => {
    if (reassignInFlightRef.current || isReassignSubmitting) {
      return {
        success: false,
        error: 'Permintaan pengalihan teknisi sedang diproses. Mohon tunggu sebentar.'
      };
    }
    reassignInFlightRef.current = true;
    setIsReassignSubmitting(true);
    try {
      return await withFloatingLoading(`overdue_reassign_${payload.ticket.id}`, 'Menyimpan pengalihan teknisi...', async () => {
        const result = await reassignTicketPersonnel(
          payload.ticket.id,
          payload.targetInstallerName,
          payload.reason,
          payload.targetInstallerId,
          overrideOpts
        );
        if (result.success) {
          setReassignTicket(null);
          await refreshOverdueTickets().catch(() => {});
          return { success: true };
        }
        const leaveConflict = extractInstallerLeaveConflict(result, {
          installerId: payload.targetInstallerId,
          installerName: payload.targetInstallerName,
          scheduleDate: getTicketAppointmentDate(payload.ticket) || payload.ticket.appointmentDate || todayWIB,
          workOrderId: payload.ticket.id,
          woNumber: payload.ticket.woNumber
        });
        if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
          setLeaveConflictModal({
            isOpen: true,
            conflict: leaveConflict.conflict,
            errorMessage: leaveConflict.errorMessage,
            isSubmitting: false,
            retryAction: async overrideReason => {
              return await executeConfirmReassign(payload, {
                leaveOverride: true,
                leaveOverrideReason: overrideReason
              });
            }
          });
        }
        return {
          success: false,
          error:
            result.error ||
            (leaveConflict.isConflict ? leaveConflict.errorMessage : undefined) ||
            'Gagal menyimpan pengalihan teknisi.'
        };
      });
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Gagal menyimpan pengalihan teknisi.'
      };
    } finally {
      reassignInFlightRef.current = false;
      setIsReassignSubmitting(false);
    }
  };

  const handleConfirmReassign = async (payload: {
    ticket: Ticket;
    targetInstallerId: string;
    targetInstallerName: string;
    reason: string;
    prepareWhatsAppNotice: boolean;
  }) => {
    await executeConfirmReassign(payload);
  };

  const tomorrowWIB = useMemo(() => getJakartaDateString(1), [todayWIB]);

  const handleOpenReschedule = (ticket: Ticket) => {
    if (ticket.rescheduledToWoId || ticket.rescheduledToWoNumber || ticket.isRescheduledSuperseded) {
      toast.warning(
        `WO ${ticket.woNumber} sudah di-reschedule menjadi ${ticket.rescheduledToWoNumber || ticket.rescheduledToWoId}.`,
        'Sudah Di-Reschedule'
      );
      return;
    }
    if (!canRescheduleTicket(ticket)) {
      toast.error('Anda tidak memiliki izin memproses reschedule pada Work Order ini.', 'Akses Ditolak');
      return;
    }
    if (isInstallerActiveCheckedInUnfinished(ticket)) {
      toast.warning(
        `WO ${ticket.woNumber} sedang aktif dikerjakan (Check-In belum Check-Out) dan tidak dapat dijadwalkan ulang sebelum proses pekerjaan selesai.`,
        'WO Sedang Check-In'
      );
      return;
    }
    setRescheduleTarget(ticket);
    setRescheduleNewDate(todayWIB);
    setRescheduleReason('');
    setRescheduleError(null);
    setRescheduleIdempotencyKey(`rs_${ticket.id}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
  };

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || rescheduleInFlightRef.current || isRescheduleSubmitting) return;
    setRescheduleError(null);

    const parsed = parseAppointmentDate(rescheduleNewDate);
    const normalized = parsed.isValid && !parsed.isEmpty ? parsed.date : null;
    if (!normalized) {
      setRescheduleError('Pilih tanggal Schedule Appointment yang valid (YYYY-MM-DD).');
      return;
    }
    const currentAppt = getTicketAppointmentDate(rescheduleTarget);
    if (currentAppt && normalized === currentAppt) {
      setRescheduleError('Tanggal baru sama dengan Appointment Date WO lama.');
      return;
    }
    if (isInstallerActiveCheckedInUnfinished(rescheduleTarget)) {
      setRescheduleError(
        'Work Order sedang aktif Check-In di lapangan dan tidak dapat dijadwalkan ulang sebelum Check-Out selesai.'
      );
      return;
    }

    rescheduleInFlightRef.current = true;
    setIsRescheduleSubmitting(true);
    try {
      await withFloatingLoading(`overdue_reschedule_${rescheduleTarget.id}`, 'Membuat WO baru hasil reschedule...', async () => {
        const res = await rescheduleOverdueAppointment(
          rescheduleTarget.id,
          normalized,
          rescheduleReason,
          rescheduleIdempotencyKey
        );
        if (res.success) {
          setRescheduleTarget(null);
          setRescheduleNewDate('');
          setRescheduleReason('');
          setRescheduleError(null);
          setRescheduleIdempotencyKey('');
          await refreshOverdueTickets().catch(() => {});
        } else {
          setRescheduleError(res.error || 'Gagal memproses reschedule Overdue Work Order.');
        }
      });
    } finally {
      rescheduleInFlightRef.current = false;
      setIsRescheduleSubmitting(false);
    }
  };

  const handleOpenBulkReschedule = () => {
    if (!showSelectionControls || selectedTickets.length === 0) return;
    setBulkNewDate(todayWIB);
    setBulkSlotTime('');
    setBulkReason('');
    setBulkError(null);
    setBulkIdempotencyKey(
      `bulk_rs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    );
    setBulkModalOpen(true);
  };

  const handleSubmitBulkReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkInFlightRef.current || isBulkSubmitting) return;
    setBulkError(null);

    const validation = validateBulkRescheduleInput(selectedTickets, bulkNewDate);
    if (!validation.valid || !validation.normalizedDate) {
      setBulkError(validation.error || 'Periksa kembali tanggal Appointment Date baru.');
      return;
    }

    const targetIds = selectedTickets.map(t => t.id);
    const effectiveIdemKey =
      bulkIdempotencyKey ||
      `bulk_rs_${validation.normalizedDate}_${targetIds.length}_${Date.now().toString(36)}`;

    bulkInFlightRef.current = true;
    setIsBulkSubmitting(true);
    setBulkJobProgress(null);
    try {
      const res = await bulkRescheduleOverdueAppointments(targetIds, validation.normalizedDate!, {
        reason: bulkReason,
        slotTime: bulkSlotTime || undefined,
        idempotencyKey: effectiveIdemKey,
        onProgress: job => {
          setBulkJobProgress(job);
        }
      });
      if (!res.success || !res.result) {
        if (res.job) {
          setBulkJobProgress(res.job);
          if (res.needsResume) {
            setResumableJobs(prev => [res.job!, ...prev.filter(j => j.jobId !== res.job!.jobId)]);
          }
        }
        setBulkError(res.error || 'Gagal memproses Bulk Reschedule Overdue Work Order.');
        return;
      }
      const resultData = res.result;
      setBulkModalOpen(false);
      setBulkError(null);
      setBulkIdempotencyKey('');
      setSelectedIds([]);
      setBulkJobProgress(null);
      setBulkResultJob(res.job || null);
      if (res.job) {
        setResumableJobs(prev => prev.filter(j => j.jobId !== res.job!.jobId));
      }
      const hasIssues = resultData.failedCount > 0 || resultData.ineligibleCount > 0;
      setBulkResultFilter(hasIssues ? 'issues' : 'all');
      setBulkResult(resultData);
      await refreshOverdueTickets().catch(() => {});
    } finally {
      bulkInFlightRef.current = false;
      setIsBulkSubmitting(false);
    }
  };

  const handleResumeJobFromBanner = async (job: RescheduleJobState) => {
    if (isResumingJobId || bulkInFlightRef.current) return;
    setIsResumingJobId(job.jobId);
    try {
      if (job.source === 'superadmin_import' && isSuperAdmin) {
        setImportModalOpen(true);
        setImportStep('executing');
        setImportJobState(job);
        setImportNeedsResume(false);
        setImportError(null);
      }
      const res = await resumeRescheduleJob(job.jobId, {
        onProgress: updated => {
          if (job.source === 'superadmin_import') {
            setImportJobState(updated);
          } else {
            setBulkJobProgress(updated);
          }
        }
      });
      if (res.success && res.result) {
        setResumableJobs(prev => prev.filter(j => j.jobId !== job.jobId));
        if (job.source === 'superadmin_import' && isSuperAdmin) {
          setImportJobState(res.job || null);
          setImportStep('result');
        } else {
          setBulkJobProgress(null);
          setBulkModalOpen(false);
          setBulkResultJob(res.job || null);
          setBulkResultFilter(
            res.result.failedCount > 0 || res.result.ineligibleCount > 0 ? 'issues' : 'all'
          );
          setBulkResult(res.result);
        }
        await refreshOverdueTickets().catch(() => {});
      } else if (res.job) {
        if (job.source === 'superadmin_import') {
          setImportJobState(res.job);
          setImportNeedsResume(Boolean(res.needsResume));
          setImportError(res.error || null);
        } else {
          setBulkJobProgress(res.job);
        }
      }
    } finally {
      setIsResumingJobId(null);
    }
  };

  const handleRetryFailedBulkJob = async (jobId: string) => {
    if (bulkInFlightRef.current || isBulkSubmitting) return;
    bulkInFlightRef.current = true;
    setIsBulkSubmitting(true);
    try {
      const res = await retryFailedRescheduleJob(jobId, {
        onProgress: updated => setBulkJobProgress(updated)
      });
      if (res.success && res.result) {
        setBulkResultJob(res.job || null);
        setBulkResultFilter(
          res.result.failedCount > 0 || res.result.ineligibleCount > 0 ? 'issues' : 'all'
        );
        setBulkResult(res.result);
        await refreshOverdueTickets().catch(() => {});
      }
    } finally {
      bulkInFlightRef.current = false;
      setIsBulkSubmitting(false);
    }
  };

  const handleOpenImportModal = () => {
    if (!isSuperAdmin) return;
    setImportModalOpen(true);
    setImportStep('upload');
    setImportFileName('');
    setImportParsedRows([]);
    setImportPreview(null);
    setImportPreviewFilter('all');
    setImportReason('');
    setImportError(null);
    setImportJobState(null);
    setImportNeedsResume(false);
    setImportResultFilter('all');
    setImportIdempotencyKey(`imp_rs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`);
  };

  const handleImportFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isSuperAdmin) return;
    setImportError(null);
    setImportIsParsing(true);
    setImportFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
      const firstSheetName = workbook.SheetNames?.[0];
      if (!firstSheetName) {
        setImportError('File Excel tidak memiliki worksheet.');
        return;
      }
      const sheet = workbook.Sheets[firstSheetName];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
      if (!rawJson || rawJson.length === 0) {
        setImportError('File Excel kosong — tidak ditemukan baris data.');
        return;
      }
      const parsed = parseOverdueExportWorksheetRows(rawJson);
      if (!parsed.detectedColumns.hasWoNumber) {
        setImportError('Kolom "WO Number" tidak ditemukan. Gunakan file hasil Export Excel dari menu Overdue WO.');
        return;
      }
      if (!parsed.detectedColumns.hasAppointmentDate && !parsed.detectedColumns.hasExplicitNewDate) {
        setImportError('Kolom "Appointment Date" (atau "New Appointment Date") tidak ditemukan pada file.');
        return;
      }
      if (parsed.rows.length === 0) {
        setImportError('Tidak ada baris data aktif yang dapat divalidasi pada worksheet.');
        return;
      }

      setImportParsedRows(parsed.rows);
      const previewRes = await previewOverdueImportReschedule({
        fileName: file.name,
        rows: parsed.rows
      });
      if (!previewRes.success || !previewRes.preview) {
        setImportError(previewRes.error || 'Gagal memvalidasi isi file terhadap database.');
        return;
      }
      setImportPreview(previewRes.preview);
      setImportPreviewFilter(previewRes.preview.summary.skippedOrErrorCount > 0 ? 'all' : 'ready');
      setImportStep('preview');
    } catch (err: any) {
      setImportError(err?.message || 'Gagal membaca file Excel. Pastikan format .xlsx, .xls, atau .csv valid.');
    } finally {
      setImportIsParsing(false);
      if (importFileInputRef.current) {
        importFileInputRef.current.value = '';
      }
    }
  };

  const handleExecuteImportReschedule = async () => {
    if (!isSuperAdmin || importInFlightRef.current || importIsExecuting || !importPreview) return;
    if (importPreview.summary.readyCount === 0 || importParsedRows.length === 0) {
      setImportError('Tidak ada baris valid (READY) yang siap diproses.');
      return;
    }

    importInFlightRef.current = true;
    setImportIsExecuting(true);
    setImportError(null);
    setImportNeedsResume(false);
    setImportStep('executing');

    try {
      const res = await startOverdueImportReschedule({
        fileName: importFileName,
        rows: importParsedRows,
        reason: importReason.trim() || undefined,
        idempotencyKey: importIdempotencyKey,
        onProgress: job => {
          setImportJobState(job);
        }
      });

      if (!res.success) {
        if (res.job) {
          setImportJobState(res.job);
          setImportNeedsResume(Boolean(res.needsResume));
          if (res.needsResume) {
            setResumableJobs(prev => [res.job!, ...prev.filter(j => j.jobId !== res.job!.jobId)]);
          }
        }
        setImportError(res.error || 'Gagal menjalankan Import Reschedule Massal.');
        return;
      }

      if (res.job) {
        setImportJobState(res.job);
        setResumableJobs(prev => prev.filter(j => j.jobId !== res.job!.jobId));
      }
      setImportStep('result');
      setImportResultFilter(
        (res.job?.failedCount || 0) > 0 ? 'failed' : 'all'
      );
      await refreshOverdueTickets().catch(() => {});
    } finally {
      importInFlightRef.current = false;
      setImportIsExecuting(false);
    }
  };

  const handleRetryFailedImportJob = async () => {
    if (!importJobState || importInFlightRef.current || importIsExecuting) return;
    importInFlightRef.current = true;
    setImportIsExecuting(true);
    setImportError(null);
    setImportNeedsResume(false);
    setImportStep('executing');
    try {
      const res = await retryFailedRescheduleJob(importJobState.jobId, {
        onProgress: updated => setImportJobState(updated)
      });
      if (!res.success) {
        if (res.job) {
          setImportJobState(res.job);
          setImportNeedsResume(Boolean(res.needsResume));
        }
        setImportError(res.error || 'Gagal mengulang baris yang gagal.');
        return;
      }
      if (res.job) {
        setImportJobState(res.job);
      }
      setImportStep('result');
      await refreshOverdueTickets().catch(() => {});
    } finally {
      importInFlightRef.current = false;
      setImportIsExecuting(false);
    }
  };

  const handleExportImportResultExcel = async () => {
    if (!importJobState || isExportingImportResult) return;
    setIsExportingImportResult(true);
    try {
      let exportItems = importJobState.results;
      if (importJobState.itemsTruncated || exportItems.length < importJobState.totalItems) {
        const collected: RescheduleJobState['results'] = [];
        let offset = 0;
        const limit = 500;
        for (let page = 0; page < 40; page++) {
          const pageRes = await supabaseDb.fetchRescheduleJobItems(importJobState.jobId, {
            filter: 'all',
            limit,
            offset
          });
          if (!pageRes.success || !pageRes.data) break;
          collected.push(...pageRes.data.items);
          if (!pageRes.data.hasMore || pageRes.data.items.length === 0) break;
          offset += pageRes.data.items.length;
        }
        if (collected.length > 0) {
          exportItems = collected;
        }
      }
      const executedRows = exportItems.map(r => ({
        'Baris File': r.rowNumber ?? '-',
        'WO Number': r.woNumber || r.ticketId,
        Pelanggan: r.customerName || '-',
        'Appointment Date Lama': r.oldAppointmentDate || '-',
        'Appointment Date Baru': r.newAppointmentDate || '-',
        'Status Pemrosesan':
          r.status === 'succeeded'
            ? 'Berhasil'
            : r.status === 'ineligible'
            ? 'Dilewati (Tidak Memenuhi Syarat)'
            : 'Gagal',
        'WO Baru (-RS)': r.newWoNumber || '-',
        Keterangan: r.error || (r.status === 'succeeded' ? 'Berhasil membuat WO baru hasil reschedule' : '-')
      }));
      const skippedRows = (importJobState.importMeta?.skippedRows || []).map(sr => ({
        'Baris File': sr.rowNumber,
        'WO Number': sr.woNumber,
        Pelanggan: sr.customerName || '-',
        'Appointment Date Lama': sr.oldAppointmentDate || '-',
        'Appointment Date Baru': sr.newAppointmentDate || sr.rawNewAppointmentDate || '-',
        'Status Pemrosesan': `Dilewati (${sr.validationStatus})`,
        'WO Baru (-RS)': '-',
        Keterangan: sr.reason
      }));
      const combined = [...executedRows, ...skippedRows];
      if (combined.length === 0) {
        toast.warning('Tidak ada data laporan hasil import untuk diekspor.', 'Export Kosong');
        return;
      }
      const ws = XLSX.utils.json_to_sheet(combined);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Hasil Import Reschedule');
      XLSX.writeFile(wb, `MoraJaws_Hasil_Import_Reschedule_${todayWIB}.xlsx`);
      toast.success(`${combined.length} baris laporan hasil import diekspor ke Excel.`, 'Export Berhasil');
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengekspor laporan hasil import.', 'Export Gagal');
    } finally {
      setIsExportingImportResult(false);
    }
  };

  const renderRowActionMenu = (ticket: Ticket, canReassign: boolean) => {
    const overdueActions: DropdownActionItem[] = [
      {
        id: 'detail_wo',
        label: 'Buka Detail & Laporan',
        icon: <Eye className="w-3.5 h-3.5" />,
        tone: 'primary',
        onClick: () => onSelectTicket(ticket, 'overview')
      },
      {
        id: 'history_wo',
        label: 'Activity History',
        icon: <History className="w-3.5 h-3.5" />,
        onClick: () => onSelectTicket(ticket, 'history')
      },
      {
        id: 'livechat_wo',
        label: 'Buka LiveChat WO',
        icon: <MessageSquare className="w-3.5 h-3.5" />,
        onClick: () => onSelectTicket(ticket, 'chat')
      }
    ];
    if (canRescheduleTicket(ticket)) {
      overdueActions.push({
        id: 'reschedule_appointment',
        label: 'Reschedule (Buat WO Baru)',
        icon: <CalendarClock className="w-3.5 h-3.5" />,
        tone: 'primary',
        dividerBefore: true,
        onClick: () => handleOpenReschedule(ticket)
      });
    }
    if (canReassign) {
      overdueActions.push({
        id: 'reassign_wo',
        label: 'Reassign Teknisi',
        icon: <ArrowRightLeft className="w-3.5 h-3.5" />,
        tone: 'warning',
        onClick: () => handleOpenReassign(ticket)
      });
    }
    if (onOpenWhatsApp && ticket.customerPhone) {
      overdueActions.push({
        id: 'whatsapp',
        label: 'WhatsApp Pelanggan',
        icon: <MessageCircle className="w-3.5 h-3.5" />,
        tone: 'success',
        onClick: () => onOpenWhatsApp(ticket)
      });
    }
    overdueActions.push({
      id: 'maps',
      label: 'Buka Google Maps',
      icon: <MapPin className="w-3.5 h-3.5" />,
      onClick: () => openCustomerAddressInGoogleMaps(ticket)
    });
    overdueActions.push({
      id: 'copy_wo',
      label: 'Salin No. WO',
      icon: <Copy className="w-3.5 h-3.5" />,
      dividerBefore: true,
      onClick: () => {
        navigator.clipboard?.writeText(ticket.woNumber);
        toast.info(`Nomor WO ${ticket.woNumber} disalin.`);
      }
    });
    return (
      <div className="inline-flex items-center justify-end">
        <ActionDropdownMenu
          actions={overdueActions}
          triggerLabel={`Aksi WO ${ticket.woNumber}`}
          align="right"
          size="sm"
        />
      </div>
    );
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-4 sm:p-5 shadow-xs dark:shadow-none">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-[#FCE9EB] dark:bg-rose-950/60 border border-[#F3C5CA] dark:border-rose-800 text-[#9B2C37] dark:text-rose-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-tight">
                OVERDUE WO
              </h1>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Work Order belum selesai yang melewati Appointment Date · Acuan tanggal{' '}
                <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                  {formatAppointmentDateDisplay(todayWIB) || todayWIB} (WIB)
                </span>
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          {canViewExceptions && (
            <div
              role="tablist"
              aria-label="Mode Klasifikasi WO"
              className="inline-flex flex-wrap items-center p-1 rounded-xl bg-[var(--theme-bg-secondary)] dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] max-w-full"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'overdue'}
                onClick={() => setViewMode('overdue')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'overdue'
                    ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white'
                    : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--theme-text-primary)] dark:hover:text-white'
                }`}
              >
                Overdue WO ({overdueSummary.totalOverdue})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'exception'}
                onClick={() => {
                  setViewMode('exception');
                  setHasSamePageKpiSelection(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'exception'
                    ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white'
                    : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--theme-text-primary)] dark:hover:text-white'
                }`}
              >
                Exception Tanggal ({exceptionTickets.length})
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isSyncing}
            className={`btn-3d-secondary px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              isSyncing ? 'mj-btn-loading' : ''
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Menyinkronkan...' : 'Refresh'}</span>
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={handleOpenImportModal}
              data-testid="overdue-import-reschedule-open"
              className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border-[#8648F5]/40 dark:border-[#8648F5]/60 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Reschedule</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredTickets.length === 0 || isExportingExcel}
            className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExportingExcel ? 'Mengekspor...' : 'Export Excel'}</span>
          </button>
        </div>
      </div>

      {canRoleRescheduleOverdue && resumableJobs.length > 0 && (
        <div
          data-testid="overdue-resumable-job-banner"
          className="rounded-xl bg-[#F3EAFF] dark:bg-[#241345] border border-[var(--theme-primary-border)] dark:border-[#58149C] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <CalendarClock className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <div className="font-bold text-[var(--theme-primary-deep)] dark:text-white">
                Job {resumableJobs[0].source === 'superadmin_import' ? 'Import Reschedule' : 'Bulk Reschedule'} Tertunda ({resumableJobs[0].processedCount}/{resumableJobs[0].totalItems} WO diproses)
              </div>
              <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                {resumableJobs[0].succeededCount} berhasil · {resumableJobs[0].remainingCount} belum diproses · Status:{' '}
                {resumableJobs[0].status === 'QUEUED'
                  ? 'Queued'
                  : resumableJobs[0].status === 'PROCESSING'
                  ? 'Processing'
                  : resumableJobs[0].status === 'COMPLETED'
                  ? 'Completed'
                  : resumableJobs[0].status === 'PARTIAL_FAILED'
                  ? 'Completed with errors'
                  : 'Failed'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isResumingJobId === resumableJobs[0].jobId}
              onClick={() => handleResumeJobFromBanner(resumableJobs[0])}
              data-testid="overdue-resume-job-btn"
              className="btn-3d-primary px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3 h-3" />
              <span>{isResumingJobId === resumableJobs[0].jobId ? 'Melanjutkan...' : 'Lanjutkan Job'}</span>
            </button>
          </div>
        </div>
      )}

      {serverError && (
        <div className="rounded-xl bg-[#FFF2D9] dark:bg-amber-950/50 border border-[#F2CF95] dark:border-amber-800 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#9D661F] dark:text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span className="truncate font-semibold">Sinkronisasi server tertunda: {serverError}</span>
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleManualRefresh}
            className={`px-2.5 py-1 rounded-lg bg-white dark:bg-[#261942] border border-[#F2CF95] dark:border-[#FCD34D] text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-50 ${
              isSyncing ? 'mj-btn-loading' : ''
            }`}
          >
            {isSyncing ? 'Memuat...' : 'Coba Lagi'}
          </button>
        </div>
      )}

      {/* 5 Overdue Summary Metrics */}
      {viewMode === 'overdue' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {DURATION_BUCKET_CARDS.map(card => {
            const count = overdueSummary[card.countKey];
            const isSelected =
              card.key === 'ALL'
                ? durationFilter === 'ALL' && hasSamePageKpiSelection
                : durationFilter === card.key;
            const isVisuallyActive = durationFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={isSelected}
                data-selected={isSelected ? 'true' : undefined}
                onClick={() => {
                  if (card.key === 'ALL') {
                    if (durationFilter === 'ALL' && hasSamePageKpiSelection) {
                      setHasSamePageKpiSelection(false);
                    } else {
                      setDurationFilter('ALL');
                      setHasSamePageKpiSelection(true);
                      setCurrentPage(1);
                    }
                  } else if (durationFilter === card.key) {
                    setDurationFilter('ALL');
                    setHasSamePageKpiSelection(false);
                    setCurrentPage(1);
                  } else {
                    setDurationFilter(card.key);
                    setHasSamePageKpiSelection(true);
                    setCurrentPage(1);
                  }
                }}
                className={`min-w-0 text-left rounded-2xl p-3.5 border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  isVisuallyActive
                    ? card.activeRing
                    : 'bg-white/95 dark:bg-[#160D29] border-[var(--theme-border)] dark:border-[#35105E] hover:border-[var(--theme-primary)]/50 dark:hover:border-[#A78BFA]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-snug break-normal">
                    {card.label}
                  </span>
                  <Clock className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${card.toneClass}`} />
                </div>
                <div className={`font-display text-2xl font-extrabold tabular-nums leading-none ${card.toneClass}`}>
                  {count}
                </div>
                <span className="text-[10.5px] leading-snug text-[var(--theme-text-muted)] dark:text-[#A79BC0] break-normal">
                  {card.hint}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#FFF2D9] dark:bg-orange-950/30 border border-[#F2CF95] dark:border-orange-800 p-4 flex items-start gap-3 text-xs">
          <ShieldAlert className="w-5 h-5 text-[#C88735] dark:text-orange-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold text-[#9D661F] dark:text-orange-200">
              Exception WO — Appointment Date Kosong atau Tidak Valid ({exceptionTickets.length} WO)
            </div>
            <p className="text-[#9D661F]/90 dark:text-orange-200/80">
              WO pada tab ini tidak memiliki tanggal appointment yang valid dan tidak dihitung sebagai Overdue ataupun Hari Ini sampai tanggal diperbaiki pada detail WO.
            </p>
          </div>
        </div>
      )}

      {/* Compact Reset Filter Strip (no separate filter bar above table) */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TableResetFilterButton
            activeCount={activeFilterCount}
            onReset={resetFilters}
            label="Reset Search/Filter"
            testId="overdue-reset-filters"
          />
        </div>
      )}

      {/* Contextual Bulk Selection Toolbar */}
      {showSelectionControls && selectedIds.length > 0 && (
        <TableSelectionToolbar
          selectedCount={selectedIds.length}
          onClearSelection={() => setSelectedIds([])}
          label={`WO Overdue terpilih dari filter aktif (${filteredTickets.length} tampil)`}
          testId="overdue-bulk-selection-toolbar"
        >
          <button
            type="button"
            onClick={handleOpenBulkReschedule}
            data-testid="overdue-bulk-reschedule-open"
            className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>Bulk Reschedule ({selectedIds.length})</span>
          </button>
        </TableSelectionToolbar>
      )}

      {/* Results Area */}
      <div
        ref={overdueTableSectionRef}
        data-testid="overdue-wo-table-section"
        className="scroll-mt-4"
      >
      {filteredTickets.length === 0 ? (
        <div className="bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#E4F5EC] dark:bg-emerald-950/60 border border-[#B7E4CC] dark:border-emerald-800 text-[#218A63] dark:text-emerald-300 flex items-center justify-center mx-auto">
            {hasActiveFilters ? <Filter className="w-5 h-5" /> : <CheckCircle2 className="w-6 h-6" />}
          </div>
          <h3 className="font-display text-base font-bold text-[var(--theme-text-primary)] dark:text-white">
            {hasActiveFilters
              ? 'Tidak Ada Work Order Sesuai Filter'
              : viewMode === 'exception'
              ? 'Tidak Ada Exception Tanggal Appointment'
              : 'Tidak Ada Work Order Overdue'}
          </h3>
          <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] max-w-md mx-auto">
            {hasActiveFilters
              ? 'Coba ubah kata kunci atau reset filter untuk melihat seluruh Work Order dalam cakupan Anda.'
              : viewMode === 'exception'
              ? 'Seluruh Work Order aktif memiliki format Appointment Date yang valid.'
              : 'Seluruh Work Order dengan jadwal sebelum hari ini telah diselesaikan atau ditutup.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Semua Filter</span>
            </button>
          )}
        </div>
      ) : isCompactUI ? (
        <div className="space-y-3">
          {/* Compact Mobile Header Filter & Sort Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            <div className="shrink-0 inline-flex items-center px-2 py-1 rounded-xl bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              <HeaderSearchPopover
                label="WO"
                value={woSearch}
                onChange={setWoSearch}
                placeholder="Cari WO Number..."
                sortActive={sortColumn === 'woNumber'}
                sortDir={sortColumn === 'woNumber' ? sortDirection : null}
                onCycleSort={() => handleCycleSort('woNumber')}
              />
            </div>
            <div className="shrink-0 inline-flex items-center px-2 py-1 rounded-xl bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              <HeaderDateSortFilterPopover
                label="Appointment"
                sortActive={sortColumn === 'appointmentDate'}
                sortDir={sortColumn === 'appointmentDate' ? sortDirection : null}
                onCycleSort={() => handleCycleSort('appointmentDate')}
                exactDate={exactAppointmentDate}
                dateFrom={dateFrom}
                dateTo={dateTo}
                onChangeDates={({ exactDate, dateFrom: df, dateTo: dt }) => {
                  setExactAppointmentDate(exactDate);
                  setDateFrom(df);
                  setDateTo(dt);
                }}
              />
            </div>
            <div className="shrink-0 inline-flex items-center px-2 py-1 rounded-xl bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              <HeaderCategoryDropdown
                label="Contractor"
                value={contractorFilter}
                defaultValue="ALL"
                allLabel="Semua Contractor"
                options={[
                  { value: 'ALL', label: 'Semua Contractor' },
                  ...filterOptions.contractors.map(c => ({ value: c, label: c }))
                ]}
                onChange={setContractorFilter}
              />
            </div>
            <div className="shrink-0 inline-flex items-center px-2 py-1 rounded-xl bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              <HeaderCategoryDropdown
                label="Area"
                value={areaFilter}
                defaultValue="ALL"
                allLabel="Semua Area"
                options={[
                  { value: 'ALL', label: 'Semua Area' },
                  ...filterOptions.areas.map(a => ({ value: a, label: a }))
                ]}
                onChange={setAreaFilter}
              />
            </div>
            <div className="shrink-0 inline-flex items-center px-2 py-1 rounded-xl bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              <HeaderCategoryDropdown
                label="Status"
                value={statusFilter}
                defaultValue="ALL"
                allLabel="Semua Status"
                options={[
                  { value: 'ALL', label: 'Semua Status' },
                  ...filterOptions.statuses.map(st => ({ value: st, label: st }))
                ]}
                onChange={setStatusFilter}
              />
            </div>
          </div>

          {/* Compact Mobile Select All Bar */}
          {showSelectionControls && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-xs">
              <label className="inline-flex items-center gap-2.5 min-h-[36px] cursor-pointer select-none">
                <input
                  ref={selectAllCheckboxRef}
                  type="checkbox"
                  data-testid="overdue-select-all-mobile"
                  checked={pageSelectionState.allSelected}
                  disabled={eligiblePageIds.length === 0}
                  onChange={() => setSelectedIds(prev => toggleSelectAllOnPage(prev, eligiblePageIds))}
                  aria-label="Pilih semua WO yang memenuhi syarat pada halaman aktif"
                  className="w-4 h-4 rounded border-[var(--theme-border-strong)] accent-[#58149C] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                />
                <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Pilih Semua Halaman Ini
                </span>
              </label>
              <span className="text-[11px] font-mono font-semibold text-[var(--theme-text-muted)] dark:text-[#A79BC0] tabular-nums">
                {pageSelectionState.eligibleCount} eligible
              </span>
            </div>
          )}

          {paginatedTickets.map(ticket => {
            const canReassign =
              canReassignRole &&
              viewMode === 'overdue' &&
              Boolean(ticket.installerName) &&
              !isTicketClosed(ticket);
            const contractor = ticket.contactorName || ticket.contractorName || '-';
            const elig = eligibilityById.get(ticket.id) || { eligible: false };
            const isSelected = selectedIdSet.has(ticket.id);
            return (
              <article
                key={ticket.id}
                className={`@container rounded-2xl p-4 space-y-3 border transition-colors ${
                  isSelected
                    ? 'bg-[var(--theme-primary-soft)]/55 dark:bg-[#231144] border-[var(--theme-primary)] dark:border-[#8648F5]'
                    : 'bg-white/95 dark:bg-[#160D29] border-[var(--theme-border)] dark:border-[#35105E]'
                }`}
              >
                <div className="grid grid-cols-1 @[420px]:grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 pb-2 border-b border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="min-w-0 flex items-center gap-2 flex-wrap @[420px]:col-start-1 @[420px]:row-start-1">
                    {showSelectionControls && (
                      <label
                        title={elig.eligible ? `Pilih ${ticket.woNumber}` : elig.reason}
                        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -ml-2 -my-2 rounded-xl hover:bg-[var(--theme-primary-soft)]/70 dark:hover:bg-white/10 cursor-pointer shrink-0"
                      >
                        <input
                          type="checkbox"
                          data-testid={`overdue-checkbox-mobile-${ticket.id}`}
                          checked={isSelected}
                          disabled={!elig.eligible}
                          onChange={() =>
                            setSelectedIds(prev => toggleSingleSelectedId(prev, ticket.id, elig.eligible))
                          }
                          aria-label={
                            elig.eligible
                              ? `Pilih WO ${ticket.woNumber}`
                              : `WO ${ticket.woNumber} tidak dapat dipilih: ${elig.reason || ''}`
                          }
                          className="w-4 h-4 rounded border-[var(--theme-border-strong)] accent-[#58149C] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectTicket(ticket, 'overview')}
                      className="font-mono text-xs font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] hover:underline cursor-pointer break-words"
                    >
                      {ticket.woNumber}
                    </button>
                    <span className="font-mono text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                      ID: {ticket.idCustomer || ticket.customerId || '-'}
                    </span>
                  </div>

                  <h3 className="min-w-0 @[420px]:col-span-2 @[420px]:row-start-2 font-bold text-sm text-[var(--theme-text-primary)] dark:text-white leading-snug whitespace-normal break-words">
                    {ticket.customerName}
                  </h3>

                  <div className="min-w-0 flex flex-wrap items-center gap-1.5 @[420px]:col-start-2 @[420px]:row-start-1 @[420px]:justify-end">
                    {viewMode === 'overdue' ? (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border whitespace-nowrap shrink-0 tabular-nums ${getDurationTextBadgeClass(
                          ticket.overdueDurationBucket
                        )}`}
                      >
                        {getOverdueDurationLabel(ticket.overdueDays || 0)}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap shrink-0 bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-800">
                        EXCEPTION
                      </span>
                    )}
                  </div>
                </div>
                {showSelectionControls && !elig.eligible && elig.reason && (
                  <p className="text-[10.5px] text-[#9D661F] dark:text-amber-300 font-medium">
                    Tidak dapat di-bulk reschedule: {elig.reason}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Contractor &amp; Area</span>
                    <strong className="text-[var(--theme-text-primary)] dark:text-white block truncate">{contractor}</strong>
                    <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate block">{ticket.area || '-'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Appointment &amp; Teknisi</span>
                    <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white block tabular-nums">
                      {ticket.appointmentDate || 'Tidak Valid'}
                    </strong>
                    <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate block">
                      {ticket.installerName || 'Unassigned'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusAgentBadge status={ticket.statusWOAgent || 'Pending'} />
                  <StatusInstallerBadge status={ticket.statusWOInstaller || 'Assigned'} />
                  {ticket.approvalStatus && ticket.approvalStatus !== 'NONE' && (
                    <StatusApprovalBadge
                      status={ticket.approvalStatus}
                      dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                      woAgentStatus={ticket.statusWOAgent}
                      reportStatus={ticket.reportStatusLabel}
                    />
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                  <span className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-[#A79BC0] tabular-nums">
                    Update: {formatLastUpdatedJakarta(ticket.updatedAt || ticket.createdAt)}
                  </span>
                  {renderRowActionMenu(ticket, canReassign)}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl overflow-hidden shadow-xs dark:shadow-none">
          <div className="overflow-x-auto">
            <table className="mj-zebra-table w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[var(--theme-bg-secondary)] dark:bg-[#22123F] border-b border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  {showSelectionControls && (
                    <th className="px-3 py-3 w-11 text-center whitespace-nowrap">
                      <input
                        ref={selectAllCheckboxRef}
                        type="checkbox"
                        data-testid="overdue-select-all-checkbox"
                        checked={pageSelectionState.allSelected}
                        disabled={eligiblePageIds.length === 0}
                        onChange={() => setSelectedIds(prev => toggleSelectAllOnPage(prev, eligiblePageIds))}
                        aria-label="Pilih semua WO yang memenuhi syarat pada halaman aktif"
                        title={
                          eligiblePageIds.length > 0
                            ? `Pilih semua ${eligiblePageIds.length} WO eligible di halaman aktif`
                            : 'Tidak ada WO yang memenuhi syarat di halaman ini'
                        }
                        className="w-4 h-4 rounded border-[var(--theme-border-strong)] accent-[#58149C] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed align-middle"
                      />
                    </th>
                  )}
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderSearchPopover
                      label="WO Number"
                      value={woSearch}
                      onChange={setWoSearch}
                      placeholder="Cari WO Number..."
                      sortActive={sortColumn === 'woNumber'}
                      sortDir={sortColumn === 'woNumber' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('woNumber')}
                      testId="overdue-hdr-wo"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderSearchPopover
                      label="Customer ID"
                      value={customerIdSearch}
                      onChange={setCustomerIdSearch}
                      placeholder="Cari ID Customer..."
                      sortActive={sortColumn === 'idCustomer'}
                      sortDir={sortColumn === 'idCustomer' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('idCustomer')}
                      testId="overdue-hdr-cid"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderSearchPopover
                      label="Customer Name"
                      value={customerNameSearch}
                      onChange={setCustomerNameSearch}
                      placeholder="Cari Nama Pelanggan..."
                      sortActive={sortColumn === 'customerName'}
                      sortDir={sortColumn === 'customerName' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('customerName')}
                      testId="overdue-hdr-cname"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderCategoryDropdown
                      label="Contractor"
                      value={contractorFilter}
                      defaultValue="ALL"
                      allLabel="Semua Contractor"
                      options={[
                        { value: 'ALL', label: 'Semua Contractor' },
                        ...filterOptions.contractors.map(c => ({ value: c, label: c }))
                      ]}
                      onChange={setContractorFilter}
                      sortActive={sortColumn === 'contractor'}
                      sortDir={sortColumn === 'contractor' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('contractor')}
                      testId="overdue-hdr-contractor"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderCategoryDropdown
                      label="Area"
                      value={areaFilter}
                      defaultValue="ALL"
                      allLabel="Semua Area"
                      options={[
                        { value: 'ALL', label: 'Semua Area' },
                        ...filterOptions.areas.map(a => ({ value: a, label: a }))
                      ]}
                      onChange={setAreaFilter}
                      sortActive={sortColumn === 'area'}
                      sortDir={sortColumn === 'area' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('area')}
                      testId="overdue-hdr-area"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderDateSortFilterPopover
                      label="Appointment Date"
                      sortActive={sortColumn === 'appointmentDate'}
                      sortDir={sortColumn === 'appointmentDate' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('appointmentDate')}
                      exactDate={exactAppointmentDate}
                      dateFrom={dateFrom}
                      dateTo={dateTo}
                      onChangeDates={({ exactDate, dateFrom: df, dateTo: dt }) => {
                        setExactAppointmentDate(exactDate);
                        setDateFrom(df);
                        setDateTo(dt);
                      }}
                      testId="overdue-hdr-date"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderCategoryDropdown
                      label="Installer"
                      value={installerFilter}
                      defaultValue="ALL"
                      allLabel="Semua Installer"
                      options={[
                        { value: 'ALL', label: 'Semua Installer' },
                        ...filterOptions.installers.map(inst => ({ value: inst, label: inst }))
                      ]}
                      onChange={setInstallerFilter}
                      sortActive={sortColumn === 'installerName'}
                      sortDir={sortColumn === 'installerName' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('installerName')}
                      testId="overdue-hdr-installer"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderCategoryDropdown
                      label="Current Progress"
                      value={statusFilter}
                      defaultValue="ALL"
                      allLabel="Semua Status"
                      options={[
                        { value: 'ALL', label: 'Semua Status' },
                        ...filterOptions.statuses.map(st => ({ value: st, label: st }))
                      ]}
                      onChange={setStatusFilter}
                      sortActive={sortColumn === 'status'}
                      sortDir={sortColumn === 'status' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('status')}
                      testId="overdue-hdr-status"
                    />
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    {viewMode === 'exception' ? (
                      'Exception Reason'
                    ) : (
                      <HeaderCategoryDropdown
                        label="Overdue Duration"
                        value={durationFilter}
                        defaultValue="ALL"
                        allLabel="Semua Durasi"
                        options={[
                          { value: 'ALL', label: 'Semua Durasi' },
                          { value: '1_day', label: '1 Hari' },
                          { value: '2_3_days', label: '2–3 Hari' },
                          { value: '4_7_days', label: '4–7 Hari' },
                          { value: 'gt_7_days', label: 'Critical (>7 Hari)' }
                        ]}
                        onChange={v => setDurationFilter(v as 'ALL' | OverdueDurationBucket)}
                        sortActive={sortColumn === 'overdueDays'}
                        sortDir={sortColumn === 'overdueDays' ? sortDirection : null}
                        onCycleSort={() => handleCycleSort('overdueDays')}
                        testId="overdue-hdr-duration"
                      />
                    )}
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    <HeaderSortButton
                      label="Last Updated"
                      sortActive={sortColumn === 'updatedAt'}
                      sortDir={sortColumn === 'updatedAt' ? sortDirection : null}
                      onCycleSort={() => handleCycleSort('updatedAt')}
                      testId="overdue-hdr-updated"
                    />
                  </th>
                  <th className="px-3.5 py-3 text-right whitespace-nowrap">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E]">
                {paginatedTickets.map(ticket => {
                  const contractor = ticket.contactorName || ticket.contractorName || '-';
                  const leaderLabel = ticket.leaderName || ticket.corlapName;
                  const canReassign =
                    canReassignRole &&
                    viewMode === 'overdue' &&
                    Boolean(ticket.installerName) &&
                    !isTicketClosed(ticket);
                  const elig = eligibilityById.get(ticket.id) || { eligible: false };
                  const isSelected = selectedIdSet.has(ticket.id);

                  return (
                    <tr
                      key={ticket.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-[var(--theme-primary-soft)]/55 dark:bg-[#231144]/85'
                          : 'hover:bg-[var(--theme-primary-softer)]/65 dark:hover:bg-[#1E1238]/70'
                      }`}
                    >
                      {showSelectionControls && (
                        <td className="px-3 py-3 w-11 text-center align-middle">
                          <input
                            type="checkbox"
                            data-testid={`overdue-checkbox-${ticket.id}`}
                            checked={isSelected}
                            disabled={!elig.eligible}
                            onChange={() =>
                              setSelectedIds(prev => toggleSingleSelectedId(prev, ticket.id, elig.eligible))
                            }
                            aria-label={
                              elig.eligible
                                ? `Pilih WO ${ticket.woNumber}`
                                : `WO ${ticket.woNumber} tidak dapat dipilih: ${elig.reason || ''}`
                            }
                            title={elig.eligible ? `Pilih ${ticket.woNumber}` : elig.reason}
                            className="w-4 h-4 rounded border-[var(--theme-border-strong)] accent-[#58149C] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed align-middle"
                          />
                        </td>
                      )}
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectTicket(ticket, 'overview')}
                          className="font-mono font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] hover:underline cursor-pointer"
                        >
                          {ticket.woNumber}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 font-mono text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] whitespace-nowrap tabular-nums">
                        {ticket.idCustomer || ticket.customerId || '-'}
                      </td>
                      <td className="px-3.5 py-3 max-w-[200px]">
                        <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                          {ticket.customerName}
                        </div>
                        {ticket.clusterName && (
                          <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] truncate">
                            {ticket.clusterName}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 max-w-[170px] truncate font-medium text-[var(--theme-text-primary)] dark:text-slate-200">
                        {contractor}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        {ticket.area || '-'}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                          <Calendar className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                          <span>{ticket.appointmentDate || 'Kosong / Invalid'}</span>
                        </div>
                        {ticket.slotTime && (
                          <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] font-mono">
                            {ticket.slotTime}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 max-w-[180px]">
                        <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate flex items-center gap-1">
                          <Wrench className="w-3 h-3 text-[#2E7D8B] dark:text-[#DAB9FF] shrink-0" />
                          <span className="truncate">{ticket.installerName || 'Unassigned'}</span>
                        </div>
                        {leaderLabel && (
                          <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] truncate">
                            Leader: {leaderLabel}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusAgentBadge status={ticket.statusWOAgent || 'Pending'} />
                          <StatusInstallerBadge status={ticket.statusWOInstaller || 'Assigned'} />
                          {ticket.approvalStatus && ticket.approvalStatus !== 'NONE' && (
                            <StatusApprovalBadge
                              status={ticket.approvalStatus}
                              dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                              woAgentStatus={ticket.statusWOAgent}
                              reportStatus={ticket.reportStatusLabel}
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        {viewMode === 'exception' ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-800">
                            Tanggal Invalid / Kosong
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-mono font-bold border tabular-nums ${getDurationTextBadgeClass(
                                ticket.overdueDurationBucket
                              )}`}
                            >
                              {getOverdueDurationLabel(ticket.overdueDays || 0)}
                            </span>
                            <div className="text-[10px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                              {getOverdueBucketLabel(ticket.overdueDurationBucket)}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                        {formatLastUpdatedJakarta(ticket.updatedAt || ticket.createdAt)}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap text-right">
                        {renderRowActionMenu(ticket, canReassign)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </div>

      {filteredTickets.length > 0 && (
        <PaginationBar
          totalItems={filteredTickets.length}
          totalPages={totalPages}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={size => {
            setPageSize(size);
            setCurrentPage(1);
          }}
          itemLabel={viewMode === 'exception' ? 'Exception WO' : 'Overdue WO'}
        />
      )}

      {/* Reuse Existing Leader Two-Step Reassign Modal */}
      {canReassignRole && (
        <LeaderTwoStepReassignModal
          isOpen={Boolean(reassignTicket)}
          onClose={() => {
            if (!isReassignSubmitting) setReassignTicket(null);
          }}
          ticket={reassignTicket}
          technicians={technicianCapacitySummaries}
          quotaConfig={quotaConfig}
          currentUser={currentUser}
          displayContractor={
            isLeaderRole
              ? (boundLeaderContractor || 'Kontraktor Belum Terikat')
              : (currentUser.contractor || contractorsList?.[0] || 'Mitra Kontraktor')
          }
          displayArea={currentUser.area || areasList?.[0] || 'Area Operasional'}
          isLeaderRole={canReassignRole}
          isSubmitting={isReassignSubmitting}
          quotaUnavailableReason={isLeaderRole ? quotaUnavailableReason : null}
          onConfirmReassign={handleConfirmReassign}
        />
      )}

      {/* Overdue WO Reschedule -> Create New Unassigned WO Modal */}
      <ResponsiveModal
        isOpen={Boolean(rescheduleTarget)}
        onClose={() => {
          if (!isRescheduleSubmitting) {
            setRescheduleTarget(null);
            setRescheduleError(null);
            setRescheduleIdempotencyKey('');
          }
        }}
        title="Reschedule Overdue WO (Buat WO Baru)"
        subtitle={rescheduleTarget ? `${rescheduleTarget.woNumber} · ${rescheduleTarget.customerName}` : undefined}
        icon={<CalendarClock className="w-4 h-4" />}
        size="md"
        mobileVariant="sheet"
        zIndexClass="z-70"
        closeOnBackdropClick={!isRescheduleSubmitting}
        footer={
          <>
            <button
              type="button"
              disabled={isRescheduleSubmitting}
              onClick={() => {
                setRescheduleTarget(null);
                setRescheduleError(null);
                setRescheduleIdempotencyKey('');
              }}
              className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              form="overdue-reschedule-form"
              disabled={isRescheduleSubmitting || !rescheduleNewDate}
              data-testid="overdue-reschedule-submit"
              className={`btn-3d-primary px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                isRescheduleSubmitting ? 'mj-btn-loading' : ''
              }`}
            >
              {isRescheduleSubmitting ? 'Membuat WO Baru...' : 'Konfirmasi Reschedule'}
            </button>
          </>
        }
      >
        {rescheduleTarget && (
          <form id="overdue-reschedule-form" onSubmit={handleSubmitReschedule} className="space-y-4">
            {/* Section 1: Old WO Historical Summary */}
            <div className="rounded-xl p-3.5 border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#22123F]/75 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-[#FCE9EB] dark:bg-rose-950/60 border border-[#F3C5CA] dark:border-rose-800 text-[10px] font-bold uppercase tracking-wider text-[#9B2C37] dark:text-rose-200">
                    WO Lama (Histori)
                  </span>
                  <span className="font-mono font-extrabold text-sm text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                    {rescheduleTarget.woNumber}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Customer ID: {rescheduleTarget.idCustomer || rescheduleTarget.customerId || '-'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                <div>
                  <span className="block text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Pelanggan · Contractor · Area</span>
                  <strong className="text-[var(--theme-text-primary)] dark:text-white block truncate">
                    {rescheduleTarget.customerName}
                  </strong>
                  <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate block">
                    {rescheduleTarget.contactorName || rescheduleTarget.contractorName || '-'} · {rescheduleTarget.area || '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Installer Lama</span>
                  <strong className="text-[var(--theme-text-primary)] dark:text-white block truncate">
                    {rescheduleTarget.installerName || 'Unassigned'}
                  </strong>
                  <span className="inline-block mt-0.5 text-[10.5px] font-semibold text-[#9B2C37] dark:text-rose-300">
                    Tidak disalin ke WO baru
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                <div>
                  <span className="block text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Appointment Date Lama</span>
                  <span className="font-mono font-bold text-[#9B2C37] dark:text-rose-300 tabular-nums">
                    {rescheduleTarget.appointmentDate || 'Kosong / Invalid'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Durasi Overdue</span>
                  <span className="font-mono font-bold text-[#9D661F] dark:text-amber-300 tabular-nums">
                    {getOverdueDurationLabel(rescheduleTarget.overdueDays || 0)}
                  </span>
                </div>
              </div>
            </div>

            {/* Section 2: New WO Preview & Target Appointment Date */}
            <div className="rounded-xl p-3.5 border border-[var(--theme-primary-border)] dark:border-[#8648F5]/45 bg-[var(--theme-primary-soft)]/55 dark:bg-[#2C1A4E]/75 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  WO Baru Hasil Reschedule
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/90 dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#5424A8] text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  Tanpa Installer (Unassigned)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg p-2.5 bg-white/85 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <span className="block text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">WO Number Baru</span>
                  <strong className="font-mono text-xs text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] block mt-0.5">
                    Otomatis ({String(rescheduleTarget.woNumber || '').replace(/-RS\d+$/i, '')}-RS...)
                  </strong>
                  <span className="block text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                    Masuk antrean Unassigned Leader sesuai Contractor &amp; Area
                  </span>
                </div>

                <div className="rounded-lg p-2.5 bg-white/85 dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#5424A8]">
                  <label
                    htmlFor="overdue-reschedule-date-input"
                    className="block text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]"
                  >
                    Appointment Date Baru (WIB)
                  </label>
                  <input
                    id="overdue-reschedule-date-input"
                    data-testid="overdue-reschedule-date-input"
                    type="date"
                    required
                    value={rescheduleNewDate}
                    onChange={e => {
                      setRescheduleNewDate(e.target.value);
                      if (rescheduleError) setRescheduleError(null);
                    }}
                    disabled={isRescheduleSubmitting}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--theme-border-strong)] dark:border-[#5424A8] bg-white dark:bg-[#160D29] text-xs font-mono font-bold text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A78BFA]"
                  />
                </div>
              </div>

              {/* Quick Date Shortcuts */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Pilih cepat:</span>
                <button
                  type="button"
                  disabled={isRescheduleSubmitting}
                  onClick={() => {
                    setRescheduleNewDate(todayWIB);
                    setRescheduleError(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg border font-mono font-bold cursor-pointer transition-colors ${
                    rescheduleNewDate === todayWIB
                      ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white border-[var(--theme-primary)] dark:border-[#8648F5]'
                      : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-primary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                  }`}
                >
                  Hari Ini ({todayWIB})
                </button>
                <button
                  type="button"
                  disabled={isRescheduleSubmitting}
                  onClick={() => {
                    setRescheduleNewDate(tomorrowWIB);
                    setRescheduleError(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg border font-mono font-bold cursor-pointer transition-colors ${
                    rescheduleNewDate === tomorrowWIB
                      ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white border-[var(--theme-primary)] dark:border-[#8648F5]'
                      : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-primary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                  }`}
                >
                  Besok ({tomorrowWIB})
                </button>
              </div>
            </div>

            {/* Confirmation Notice */}
            <div className="rounded-xl px-3.5 py-2.5 border border-[var(--theme-primary-border)] dark:border-[#4B386B] bg-[var(--theme-bg-secondary)]/80 dark:bg-[#261942] text-xs text-[var(--theme-text-primary)] dark:text-[#E9D5FF] font-semibold">
              Reschedule akan membuat Work Order baru tanpa assignment Installer. WO lama tetap disimpan sebagai histori dan tidak dihapus.
            </div>

            {/* Alasan Reschedule */}
            <div>
              <label
                htmlFor="overdue-reschedule-reason"
                className="block text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mb-1"
              >
                Alasan Reschedule (Opsional)
              </label>
              <textarea
                id="overdue-reschedule-reason"
                rows={2}
                maxLength={400}
                value={rescheduleReason}
                onChange={e => setRescheduleReason(e.target.value)}
                disabled={isRescheduleSubmitting}
                placeholder="Contoh: Pelanggan minta kunjungan ulang pada tanggal baru"
                className="w-full px-3 py-2 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-white dark:bg-[#160D29] text-xs text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A78BFA]"
              />
            </div>

            {rescheduleError && (
              <div
                role="alert"
                data-testid="overdue-reschedule-error"
                className="rounded-xl px-3.5 py-2.5 bg-[#FCE9EB] dark:bg-rose-950/50 border border-[#F3C5CA] dark:border-rose-800 text-xs font-semibold text-[#9B2C37] dark:text-rose-200"
              >
                {rescheduleError}
              </div>
            )}
          </form>
        )}
      </ResponsiveModal>

      {/* Bulk Overdue Reschedule Modal */}
      <ResponsiveModal
        isOpen={bulkModalOpen}
        onClose={() => {
          if (!isBulkSubmitting) {
            setBulkModalOpen(false);
            setBulkError(null);
            setBulkIdempotencyKey('');
          }
        }}
        title="Bulk Reschedule Overdue WO (Buat WO Baru)"
        subtitle={`${selectedTickets.length} Work Order dipilih untuk dijadwalkan ulang`}
        icon={<CalendarClock className="w-4 h-4" />}
        size="lg"
        mobileVariant="sheet"
        zIndexClass="z-70"
        closeOnBackdropClick={!isBulkSubmitting}
        footer={
          <>
            <button
              type="button"
              disabled={isBulkSubmitting}
              onClick={() => {
                setBulkModalOpen(false);
                setBulkError(null);
                setBulkIdempotencyKey('');
              }}
              className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              form="overdue-bulk-reschedule-form"
              disabled={isBulkSubmitting || !bulkValidation.valid}
              data-testid="overdue-bulk-reschedule-submit"
              className={`btn-3d-primary px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                isBulkSubmitting ? 'mj-btn-loading' : ''
              }`}
            >
              {isBulkSubmitting
                ? `Memproses ${selectedTickets.length} WO...`
                : `Konfirmasi Bulk Reschedule (${selectedTickets.length})`}
            </button>
          </>
        }
      >
        <form id="overdue-bulk-reschedule-form" onSubmit={handleSubmitBulkReschedule} className="space-y-4">
          {/* Selected Work Orders Summary List */}
          <div className="rounded-xl p-3.5 border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#22123F]/75 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                Daftar Work Order Terpilih ({selectedTickets.length} WO)
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/90 dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#5424A8] text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                Tanpa Installer (Unassigned)
              </span>
            </div>

            <div className="max-h-48 overflow-y-auto divide-y divide-[var(--theme-border)] dark:divide-[#35105E] rounded-lg border border-[var(--theme-border)] dark:border-[#35105E] bg-white/90 dark:bg-[#160D29]">
              {selectedTickets.map(item => (
                <div
                  key={item.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                        {item.woNumber}
                      </span>
                      <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">
                        {item.customerName}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] truncate">
                      {(item.contactorName || item.contractorName || '-')} · {(item.area || '-')}
                      {item.slotTime ? ` · Slot: ${item.slotTime}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                      Jadwal Lama
                    </span>
                    <span className="font-mono font-bold text-[#9B2C37] dark:text-rose-300 tabular-nums">
                      {item.appointmentDate || '-'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Target Date & Optional Slot */}
          <div className="rounded-xl p-3.5 border border-[var(--theme-primary-border)] dark:border-[#8648F5]/45 bg-[var(--theme-primary-soft)]/55 dark:bg-[#2C1A4E]/75 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg p-2.5 bg-white/85 dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#5424A8]">
                <label
                  htmlFor="overdue-bulk-date-input"
                  className="block text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]"
                >
                  Appointment Date Baru (WIB)
                </label>
                <input
                  id="overdue-bulk-date-input"
                  data-testid="overdue-bulk-date-input"
                  type="date"
                  required
                  value={bulkNewDate}
                  onChange={e => {
                    setBulkNewDate(e.target.value);
                    if (bulkError) setBulkError(null);
                  }}
                  disabled={isBulkSubmitting}
                  className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--theme-border-strong)] dark:border-[#5424A8] bg-white dark:bg-[#160D29] text-xs font-mono font-bold text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A78BFA]"
                />
              </div>

              <div className="rounded-lg p-2.5 bg-white/85 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                <label
                  htmlFor="overdue-bulk-slot-select"
                  className="block text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]"
                >
                  Slot Waktu (Opsional)
                </label>
                <select
                  id="overdue-bulk-slot-select"
                  data-testid="overdue-bulk-slot-select"
                  value={bulkSlotTime}
                  onChange={e => setBulkSlotTime(e.target.value)}
                  disabled={isBulkSubmitting}
                  className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--theme-border-strong)] dark:border-[#5424A8] bg-white dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A78BFA]"
                >
                  <option value="">Pertahankan Slot Masing-Masing WO (Default)</option>
                  {BULK_RESCHEDULE_SLOT_OPTIONS.map(slot => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Pilih cepat:</span>
              <button
                type="button"
                disabled={isBulkSubmitting}
                onClick={() => {
                  setBulkNewDate(todayWIB);
                  setBulkError(null);
                }}
                className={`px-2.5 py-1 rounded-lg border font-mono font-bold cursor-pointer transition-colors ${
                  bulkNewDate === todayWIB
                    ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white border-[var(--theme-primary)] dark:border-[#8648F5]'
                    : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-primary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                }`}
              >
                Hari Ini ({todayWIB})
              </button>
              <button
                type="button"
                disabled={isBulkSubmitting}
                onClick={() => {
                  setBulkNewDate(tomorrowWIB);
                  setBulkError(null);
                }}
                className={`px-2.5 py-1 rounded-lg border font-mono font-bold cursor-pointer transition-colors ${
                  bulkNewDate === tomorrowWIB
                    ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white border-[var(--theme-primary)] dark:border-[#8648F5]'
                    : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-primary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                }`}
              >
                Besok ({tomorrowWIB})
              </button>
            </div>
          </div>

          <div className="rounded-xl px-3.5 py-2.5 border border-[var(--theme-primary-border)] dark:border-[#4B386B] bg-[var(--theme-bg-secondary)]/80 dark:bg-[#261942] text-xs text-[var(--theme-text-primary)] dark:text-[#E9D5FF] font-semibold">
            Setiap WO yang memenuhi syarat akan dibuatkan Work Order baru (-RS) tanpa assignment Installer dan masuk antrean Unassigned Leader. WO lama tetap tersimpan sebagai histori dan tidak dihapus.
          </div>

          {bulkValidation.sameDateCount > 0 && bulkValidation.sameDateCount < selectedTickets.length && (
            <div className="rounded-xl px-3.5 py-2.5 bg-[#FFF2D9] dark:bg-amber-950/40 border border-[#F2CF95] dark:border-amber-800 text-xs text-[#9D661F] dark:text-amber-200 font-semibold">
              {bulkValidation.sameDateCount} WO ({bulkValidation.sameDateWoNumbers.slice(0, 3).join(', ')}
              {bulkValidation.sameDateWoNumbers.length > 3 ? '...' : ''}) sudah memiliki Appointment Date {bulkValidation.normalizedDate} dan akan dilewati sebagai tidak memenuhi syarat.
            </div>
          )}

          <div>
            <label
              htmlFor="overdue-bulk-reschedule-reason"
              className="block text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mb-1"
            >
              Alasan Reschedule (Opsional)
            </label>
            <textarea
              id="overdue-bulk-reschedule-reason"
              rows={2}
              maxLength={400}
              value={bulkReason}
              onChange={e => setBulkReason(e.target.value)}
              disabled={isBulkSubmitting}
              placeholder="Contoh: Penjadwalan ulang antrean Overdue oleh Dispatch"
              className="w-full px-3 py-2 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-white dark:bg-[#160D29] text-xs text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A78BFA]"
            />
          </div>

          {isBulkSubmitting && bulkJobProgress && (
            <div
              data-testid="overdue-bulk-job-progress"
              className="rounded-xl p-3.5 border border-[var(--theme-primary-border)] dark:border-[#8648F5]/50 bg-[#F5EEFF] dark:bg-[#231244] space-y-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{bulkJobProgress.stageLabel || 'Memproses batch...'}</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#5424A8] font-mono text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  {bulkJobProgress.status === 'QUEUED'
                    ? 'Queued'
                    : bulkJobProgress.status === 'PROCESSING'
                    ? 'Processing'
                    : bulkJobProgress.status === 'COMPLETED'
                    ? 'Completed'
                    : bulkJobProgress.status === 'PARTIAL_FAILED'
                    ? 'Completed with errors'
                    : 'Failed'}{' '}
                  · {bulkJobProgress.progressPercent}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/80 dark:bg-[#160D29] overflow-hidden border border-[var(--theme-border)] dark:border-[#35105E]">
                <div
                  className="h-full bg-gradient-to-r from-[#58149C] to-[#9333EA] transition-all duration-300"
                  style={{ width: `${bulkJobProgress.progressPercent}%` }}
                />
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-lg p-1.5 bg-white/80 dark:bg-[#160D29]">
                  <span className="block text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Total</span>
                  <strong className="font-mono text-xs text-[var(--theme-text-primary)] dark:text-white tabular-nums">{bulkJobProgress.totalItems}</strong>
                </div>
                <div className="rounded-lg p-1.5 bg-white/80 dark:bg-[#160D29]">
                  <span className="block text-[10px] text-[#218A63] dark:text-emerald-300">Berhasil</span>
                  <strong className="font-mono text-xs text-[#218A63] dark:text-emerald-200 tabular-nums">{bulkJobProgress.succeededCount}</strong>
                </div>
                <div className="rounded-lg p-1.5 bg-white/80 dark:bg-[#160D29]">
                  <span className="block text-[10px] text-[#9B2C37] dark:text-rose-300">Gagal</span>
                  <strong className="font-mono text-xs text-[#9B2C37] dark:text-rose-200 tabular-nums">{bulkJobProgress.failedCount + bulkJobProgress.ineligibleCount}</strong>
                </div>
                <div className="rounded-lg p-1.5 bg-white/80 dark:bg-[#160D29]">
                  <span className="block text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Sisa</span>
                  <strong className="font-mono text-xs text-[var(--theme-text-primary)] dark:text-white tabular-nums">{bulkJobProgress.remainingCount}</strong>
                </div>
              </div>
            </div>
          )}

          {(bulkError || (!bulkValidation.valid && bulkValidation.error)) && (
            <div
              role="alert"
              data-testid="overdue-bulk-reschedule-error"
              className="rounded-xl px-3.5 py-2.5 bg-[#FCE9EB] dark:bg-rose-950/50 border border-[#F3C5CA] dark:border-rose-800 text-xs font-semibold text-[#9B2C37] dark:text-rose-200"
            >
              {bulkError || bulkValidation.error}
            </div>
          )}
        </form>
      </ResponsiveModal>

      {/* Bulk Overdue Reschedule Result Modal */}
      <ResponsiveModal
        isOpen={Boolean(bulkResult)}
        onClose={() => {
          setBulkResult(null);
          setBulkResultJob(null);
        }}
        title="Hasil Bulk Reschedule Overdue WO"
        subtitle={
          bulkResult
            ? `Target Jadwal: ${bulkResult.newAppointmentDate}${bulkResult.slotTime ? ` · ${bulkResult.slotTime}` : ''}`
            : undefined
        }
        icon={<CalendarClock className="w-4 h-4" />}
        size="lg"
        mobileVariant="sheet"
        zIndexClass="z-70"
        footer={
          bulkResult && (() => {
            const retryableFailedIds = bulkResult.results
              .filter(r => r.status === 'failed' && eligibleVisibleIdSet.has(r.ticketId))
              .map(r => r.ticketId);
            return (
              <>
                {bulkResultJob && bulkResultJob.failedCount > 0 && (
                  <button
                    type="button"
                    disabled={isBulkSubmitting}
                    onClick={() => handleRetryFailedBulkJob(bulkResultJob.jobId)}
                    data-testid="overdue-bulk-retry-failed-job"
                    className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry WO Gagal ({bulkResultJob.failedCount})</span>
                  </button>
                )}
                {(!bulkResultJob || bulkResultJob.failedCount === 0) && retryableFailedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds(retryableFailedIds);
                      setBulkResult(null);
                      setBulkResultJob(null);
                    }}
                    className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Pilih Ulang WO Gagal ({retryableFailedIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setBulkResult(null);
                    setBulkResultJob(null);
                  }}
                  data-testid="overdue-bulk-result-close"
                  className="btn-3d-primary px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </>
            );
          })()
        }
      >
        {bulkResult && (() => {
          const issuesCount = bulkResult.failedCount + bulkResult.ineligibleCount;
          const visibleResults = bulkResult.results.filter(item => {
            if (bulkResultFilter === 'issues') return item.status !== 'succeeded';
            if (bulkResultFilter === 'succeeded') return item.status === 'succeeded';
            return true;
          });
          return (
            <div className="space-y-4" data-testid="overdue-bulk-result-body">
              <div
                className={`rounded-xl px-3.5 py-2.5 border text-xs font-semibold flex items-start gap-2.5 ${
                  bulkResult.allSucceeded
                    ? 'bg-[#E4F5EC] dark:bg-emerald-950/50 border-[#B7E4CC] dark:border-emerald-800 text-[#218A63] dark:text-emerald-200'
                    : bulkResult.succeededCount > 0
                    ? 'bg-[#FFF2D9] dark:bg-amber-950/50 border-[#F2CF95] dark:border-amber-800 text-[#9D661F] dark:text-amber-200'
                    : 'bg-[#FCE9EB] dark:bg-rose-950/50 border-[#F3C5CA] dark:border-rose-800 text-[#9B2C37] dark:text-rose-200'
                }`}
              >
                {bulkResult.allSucceeded ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : bulkResult.succeededCount > 0 ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div>
                  {bulkResult.allSucceeded
                    ? `Seluruh ${bulkResult.succeededCount} Work Order berhasil di-reschedule menjadi WO baru untuk ${bulkResult.newAppointmentDate}.`
                    : bulkResult.succeededCount > 0
                    ? `${bulkResult.succeededCount} WO berhasil di-reschedule, namun ${issuesCount} WO gagal atau tidak memenuhi syarat. Periksa detail per WO di bawah.`
                    : `Bulk Reschedule gagal: 0 dari ${bulkResult.totalSelected} WO berhasil diproses.`}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl p-3 border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#22123F]/75">
                  <span className="block text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Total Dipilih</span>
                  <strong className="font-display text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                    {bulkResult.totalSelected}
                  </strong>
                </div>
                <div className="rounded-xl p-3 border border-[#B7E4CC] dark:border-emerald-800 bg-[#E4F5EC]/70 dark:bg-emerald-950/40">
                  <span className="block text-[10.5px] text-[#218A63] dark:text-emerald-300">Berhasil</span>
                  <strong className="font-display text-lg font-extrabold text-[#218A63] dark:text-emerald-200 tabular-nums">
                    {bulkResult.succeededCount}
                  </strong>
                </div>
                <div className="rounded-xl p-3 border border-[#F2CF95] dark:border-amber-800 bg-[#FFF2D9]/70 dark:bg-amber-950/40">
                  <span className="block text-[10.5px] text-[#9D661F] dark:text-amber-300">Tidak Memenuhi Syarat</span>
                  <strong className="font-display text-lg font-extrabold text-[#9D661F] dark:text-amber-200 tabular-nums">
                    {bulkResult.ineligibleCount}
                  </strong>
                </div>
                <div className="rounded-xl p-3 border border-[#F3C5CA] dark:border-rose-800 bg-[#FCE9EB]/70 dark:bg-rose-950/40">
                  <span className="block text-[10.5px] text-[#9B2C37] dark:text-rose-300">Gagal</span>
                  <strong className="font-display text-lg font-extrabold text-[#9B2C37] dark:text-rose-200 tabular-nums">
                    {bulkResult.failedCount}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setBulkResultFilter('all')}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border transition-colors ${
                    bulkResultFilter === 'all'
                      ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white border-[var(--theme-primary)]'
                      : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                  }`}
                >
                  Semua ({bulkResult.results.length})
                </button>
                {issuesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setBulkResultFilter('issues')}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border transition-colors ${
                      bulkResultFilter === 'issues'
                        ? 'bg-[#9B2C37] text-white border-[#9B2C37]'
                        : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                    }`}
                  >
                    Gagal / Dilewati ({issuesCount})
                  </button>
                )}
                {bulkResult.succeededCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setBulkResultFilter('succeeded')}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border transition-colors ${
                      bulkResultFilter === 'succeeded'
                        ? 'bg-[#218A63] text-white border-[#218A63]'
                        : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                    }`}
                  >
                    Berhasil ({bulkResult.succeededCount})
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-[var(--theme-border)] dark:divide-[#35105E] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-white/95 dark:bg-[#160D29]">
                {visibleResults.map((item, idx) => (
                  <div key={`${item.ticketId}-${idx}`} className="p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="font-mono font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                          {item.woNumber || item.ticketId}
                        </span>
                        {item.customerName && (
                          <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">
                            {item.customerName}
                          </span>
                        )}
                      </div>
                      {item.status === 'succeeded' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E4F5EC] text-[#218A63] border border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Berhasil</span>
                        </span>
                      ) : item.status === 'ineligible' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF2D9] text-[#9D661F] border border-[#F2CF95] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800">
                          <Ban className="w-3 h-3" />
                          <span>Tidak Memenuhi Syarat</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FCE9EB] text-[#9B2C37] border border-[#F3C5CA] dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800">
                          <XCircle className="w-3 h-3" />
                          <span>Gagal</span>
                        </span>
                      )}
                    </div>

                    {item.status === 'succeeded' ? (
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono">
                          {item.oldAppointmentDate || '-'} → {item.newAppointmentDate || bulkResult.newAppointmentDate}
                        </span>
                        {item.newTicket?.woNumber && (
                          <span className="font-mono font-bold text-[#218A63] dark:text-emerald-300">
                            WO Baru: {item.newTicket.woNumber}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] font-medium text-[#9B2C37] dark:text-rose-200">
                        {item.error || 'Gagal memproses reschedule.'}
                        {item.code ? ` (${item.code})` : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {bulkResultJob?.itemsTruncated && (
                <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                  Menampilkan {bulkResult.results.length} item ringkasan dari total {bulkResult.totalSelected} WO untuk menjaga kecepatan UI.
                </div>
              )}
            </div>
          );
        })()}
      </ResponsiveModal>

      <LeaveOverrideConfirmModal
        isOpen={Boolean(leaveConflictModal?.isOpen)}
        conflict={leaveConflictModal?.conflict || null}
        errorMessage={leaveConflictModal?.errorMessage || ''}
        userRole={currentUser.role}
        submitting={Boolean(leaveConflictModal?.isSubmitting)}
        onClose={() => {
          if (canCloseLeaveOverrideModal(leaveConflictModal, leaveOverrideInFlightRef.current)) {
            setLeaveConflictModal(null);
          }
        }}
        onConfirmOverride={async overrideReason => {
          await executeLeaveOverrideSubmission({
            getState: () => leaveConflictModal,
            setState: setLeaveConflictModal,
            inFlightRef: leaveOverrideInFlightRef,
            overrideReason
          });
        }}
      />

      {/* Superadmin Overdue Import Reschedule Modal */}
      {isSuperAdmin && (
        <ResponsiveModal
          isOpen={importModalOpen}
          onClose={() => {
            if (!importIsExecuting && !importIsParsing) {
              setImportModalOpen(false);
            }
          }}
          title="Import Reschedule Massal (Superadmin)"
          subtitle={
            importStep === 'upload'
              ? 'Upload file Excel hasil Export Overdue WO dengan Appointment Date baru'
              : importStep === 'preview' && importPreview
              ? `${importFileName} · ${importPreview.summary.readyCount} siap diproses dari ${importPreview.summary.totalRows} baris`
              : importStep === 'executing'
              ? `Memproses Import Reschedule · ${importFileName}`
              : `Laporan Hasil Import Reschedule · ${importFileName}`
          }
          icon={<FileSpreadsheet className="w-4 h-4" />}
          size="xl"
          mobileVariant="sheet"
          zIndexClass="z-70"
          closeOnBackdropClick={!importIsExecuting && !importIsParsing}
          footer={
            <>
              {importStep === 'upload' && (
                <button
                  type="button"
                  disabled={importIsParsing}
                  onClick={() => setImportModalOpen(false)}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
              )}

              {importStep === 'preview' && importPreview && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setImportStep('upload');
                      setImportPreview(null);
                      setImportError(null);
                    }}
                    className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Pilih File Lain
                  </button>
                  <button
                    type="button"
                    disabled={importPreview.summary.readyCount === 0 || importIsExecuting}
                    onClick={handleExecuteImportReschedule}
                    data-testid="overdue-import-execute-btn"
                    className="btn-3d-primary px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Jalankan Reschedule Massal ({importPreview.summary.readyCount} WO)</span>
                  </button>
                </>
              )}

              {importStep === 'executing' && importJobState && importNeedsResume && (
                <button
                  type="button"
                  onClick={() => handleResumeJobFromBanner(importJobState)}
                  data-testid="overdue-import-resume-btn"
                  className="btn-3d-primary px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Lanjutkan Sisa WO ({importJobState.remainingCount})</span>
                </button>
              )}

              {importStep === 'result' && importJobState && (
                <>
                  {importJobState.failedCount > 0 && (
                    <button
                      type="button"
                      disabled={importIsExecuting}
                      onClick={handleRetryFailedImportJob}
                      data-testid="overdue-import-retry-failed-btn"
                      className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Baris Gagal ({importJobState.failedCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isExportingImportResult}
                    onClick={handleExportImportResultExcel}
                    data-testid="overdue-import-export-result-btn"
                    className={`btn-3d-secondary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      isExportingImportResult ? 'mj-btn-loading' : ''
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isExportingImportResult ? 'Mengekspor...' : 'Export Laporan Hasil (.xlsx)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(false)}
                    className="btn-3d-primary px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Selesai
                  </button>
                </>
              )}
            </>
          }
        >
          <div className="space-y-4" data-testid="overdue-import-modal-body">
            {importStep === 'upload' && (
              <div className="space-y-4">
                <div className="rounded-xl p-3.5 border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#22123F]/75 text-xs space-y-2">
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Alur Import Reschedule Overdue WO:
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    <li>Klik <strong>Export Excel</strong> pada menu Overdue WO untuk mengunduh daftar WO overdue.</li>
                    <li>Ubah kolom <strong>Appointment Date</strong> pada baris WO yang akan dijadwalkan ulang (format <code>YYYY-MM-DD</code> atau tanggal Excel).</li>
                    <li>Upload kembali file tersebut untuk preview validasi, konfirmasi, dan eksekusi massal bertahap.</li>
                  </ol>
                </div>

                <label
                  htmlFor="overdue-import-file-input"
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--theme-primary-border)] dark:border-[#58149C] bg-[var(--theme-primary-soft)]/40 dark:bg-[#1E1238] p-8 text-center cursor-pointer hover:border-[var(--theme-primary)] dark:hover:border-[#A78BFA] transition-colors"
                >
                  <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#2C1A4E] border border-[var(--theme-border)] dark:border-[#5424A8] flex items-center justify-center text-[var(--theme-primary)] dark:text-[#DAB9FF]">
                    {importIsParsing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
                  </div>
                  <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    {importIsParsing ? 'Membaca & memvalidasi file Excel...' : 'Pilih File Excel Overdue WO (.xlsx / .xls / .csv)'}
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                    Identitas WO dicocokkan berdasarkan WO Number (bukan urutan baris)
                  </div>
                  <input
                    ref={importFileInputRef}
                    id="overdue-import-file-input"
                    data-testid="overdue-import-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    disabled={importIsParsing}
                    onChange={handleImportFileSelected}
                    className="sr-only"
                  />
                </label>
              </div>
            )}

            {importStep === 'preview' && importPreview && (() => {
              const s = importPreview.summary;
              const filteredPreviewRows = importPreview.rows.filter(r => {
                if (importPreviewFilter === 'ready') return r.validationStatus === 'READY';
                if (importPreviewFilter === 'issues') return r.validationStatus !== 'READY';
                return true;
              });
              const badgeForStatus = (status: ImportValidationStatus) => {
                if (status === 'READY') {
                  return 'bg-[#E4F5EC] text-[#218A63] border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800';
                }
                if (status === 'NO_CHANGE' || status === 'NOT_OVERDUE') {
                  return 'bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800';
                }
                return 'bg-[#FCE9EB] text-[#9B2C37] border-[#F3C5CA] dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800';
              };

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="rounded-xl p-3 border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#22123F]/75">
                      <span className="block text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Total Baris</span>
                      <strong className="font-display text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">{s.totalRows}</strong>
                    </div>
                    <div className="rounded-xl p-3 border border-[#B7E4CC] dark:border-emerald-800 bg-[#E4F5EC]/70 dark:bg-emerald-950/40">
                      <span className="block text-[10.5px] text-[#218A63] dark:text-emerald-300">Siap Diproses (READY)</span>
                      <strong className="font-display text-lg font-extrabold text-[#218A63] dark:text-emerald-200 tabular-nums">{s.readyCount}</strong>
                    </div>
                    <div className="rounded-xl p-3 border border-[#F2CF95] dark:border-amber-800 bg-[#FFF2D9]/70 dark:bg-amber-950/40">
                      <span className="block text-[10.5px] text-[#9D661F] dark:text-amber-300">Tidak Berubah</span>
                      <strong className="font-display text-lg font-extrabold text-[#9D661F] dark:text-amber-200 tabular-nums">{s.noChangeCount}</strong>
                    </div>
                    <div className="rounded-xl p-3 border border-[#F3C5CA] dark:border-rose-800 bg-[#FCE9EB]/70 dark:bg-rose-950/40">
                      <span className="block text-[10.5px] text-[#9B2C37] dark:text-rose-300">Error / Dilewati</span>
                      <strong className="font-display text-lg font-extrabold text-[#9B2C37] dark:text-rose-200 tabular-nums">{s.skippedOrErrorCount - s.noChangeCount}</strong>
                    </div>
                  </div>

                  <div className="rounded-xl px-3.5 py-2.5 border border-[var(--theme-primary-border)] dark:border-[#4B386B] bg-[var(--theme-primary-soft)]/50 dark:bg-[#261942] text-xs text-[var(--theme-text-primary)] dark:text-[#E9D5FF] font-semibold">
                    Konfirmasi Eksekusi: <strong>{s.readyCount} WO valid</strong> akan dibuatkan WO baru (<code>-RS</code>) tanpa Installer untuk masing-masing tanggal baru; <strong>{s.skippedOrErrorCount} baris</strong> lainnya akan dilewati otomatis.
                  </div>

                  <div>
                    <label
                      htmlFor="overdue-import-reason"
                      className="block text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mb-1"
                    >
                      Catatan / Alasan Import Reschedule (Opsional)
                    </label>
                    <input
                      id="overdue-import-reason"
                      type="text"
                      maxLength={300}
                      value={importReason}
                      onChange={e => setImportReason(e.target.value)}
                      placeholder="Contoh: Penjadwalan ulang mingguan Overdue oleh Superadmin"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-white dark:bg-[#160D29] text-xs text-[var(--theme-text-primary)] dark:text-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setImportPreviewFilter('all')}
                      className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border ${
                        importPreviewFilter === 'all'
                          ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white border-[var(--theme-primary)]'
                          : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                      }`}
                    >
                      Semua ({importPreview.rows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportPreviewFilter('ready')}
                      className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border ${
                        importPreviewFilter === 'ready'
                          ? 'bg-[#218A63] text-white border-[#218A63]'
                          : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                      }`}
                    >
                      Siap Diproses ({s.readyCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportPreviewFilter('issues')}
                      className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border ${
                        importPreviewFilter === 'issues'
                          ? 'bg-[#9B2C37] text-white border-[#9B2C37]'
                          : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                      }`}
                    >
                      Dilewati / Error ({s.skippedOrErrorCount})
                    </button>
                  </div>

                  <div className="max-h-72 overflow-auto rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-white/95 dark:bg-[#160D29]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 bg-[var(--theme-bg-secondary)] dark:bg-[#22123F] text-[10.5px] uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        <tr>
                          <th className="px-3 py-2">Baris</th>
                          <th className="px-3 py-2">WO Number</th>
                          <th className="px-3 py-2">Jadwal Lama</th>
                          <th className="px-3 py-2">Jadwal Baru</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E]">
                        {filteredPreviewRows.map((row, idx) => (
                          <tr key={`${row.rowNumber}-${row.woNumber}-${idx}`} className="hover:bg-[var(--theme-primary-softer)]/40 dark:hover:bg-[#1E1238]/60">
                            <td className="px-3 py-2 font-mono tabular-nums text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                              {row.rowNumber}
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] whitespace-nowrap">
                              {row.woNumber}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                              {row.oldAppointmentDate || '-'}
                            </td>
                            <td className="px-3 py-2 font-mono font-bold tabular-nums whitespace-nowrap text-[var(--theme-text-primary)] dark:text-white">
                              {row.newAppointmentDate || row.rawNewAppointmentDate || '-'}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeForStatus(row.validationStatus)}`}>
                                {row.validationStatus}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] min-w-[200px]">
                              {row.reason}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {importStep === 'executing' && importJobState && (
              <div className="space-y-4">
                <div className="rounded-xl p-4 border border-[var(--theme-primary-border)] dark:border-[#8648F5]/50 bg-[#F5EEFF] dark:bg-[#231244] space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      <Loader2 className={`w-4 h-4 ${importIsExecuting ? 'animate-spin' : ''}`} />
                      <span>{importJobState.stageLabel}</span>
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#5424A8] font-mono text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      {importJobState.status === 'QUEUED'
                        ? 'Queued'
                        : importJobState.status === 'PROCESSING'
                        ? 'Processing'
                        : importJobState.status === 'COMPLETED'
                        ? 'Completed'
                        : importJobState.status === 'PARTIAL_FAILED'
                        ? 'Completed with errors'
                        : 'Failed'}{' '}
                      · {importJobState.progressPercent}%
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-white/80 dark:bg-[#160D29] overflow-hidden border border-[var(--theme-border)] dark:border-[#35105E]">
                    <div
                      className="h-full bg-gradient-to-r from-[#58149C] to-[#9333EA] transition-all duration-300"
                      style={{ width: `${importJobState.progressPercent}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg p-2 bg-white/85 dark:bg-[#160D29]">
                      <span className="block text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Total WO Valid</span>
                      <strong className="font-mono text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">{importJobState.totalItems}</strong>
                    </div>
                    <div className="rounded-lg p-2 bg-white/85 dark:bg-[#160D29]">
                      <span className="block text-[10px] text-[#218A63] dark:text-emerald-300">Berhasil</span>
                      <strong className="font-mono text-sm text-[#218A63] dark:text-emerald-200 tabular-nums">{importJobState.succeededCount}</strong>
                    </div>
                    <div className="rounded-lg p-2 bg-white/85 dark:bg-[#160D29]">
                      <span className="block text-[10px] text-[#9B2C37] dark:text-rose-300">Gagal</span>
                      <strong className="font-mono text-sm text-[#9B2C37] dark:text-rose-200 tabular-nums">{importJobState.failedCount + importJobState.ineligibleCount}</strong>
                    </div>
                    <div className="rounded-lg p-2 bg-white/85 dark:bg-[#160D29]">
                      <span className="block text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Belum Diproses</span>
                      <strong className="font-mono text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">{importJobState.remainingCount}</strong>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {importStep === 'result' && importJobState && (() => {
              const skippedRows = importJobState.importMeta?.skippedRows || [];
              const combinedItems = [
                ...importJobState.results.map(r => ({
                  key: `exec_${r.ticketId}_${r.rowNumber || ''}`,
                  rowNumber: r.rowNumber,
                  woNumber: r.woNumber || r.ticketId,
                  oldAppointmentDate: r.oldAppointmentDate || '-',
                  newAppointmentDate: r.newAppointmentDate || '-',
                  newWoNumber: r.newWoNumber || '-',
                  kind: r.status === 'succeeded' ? ('succeeded' as const) : ('failed' as const),
                  label:
                    r.status === 'succeeded'
                      ? 'Berhasil'
                      : r.status === 'ineligible'
                      ? 'Tidak Memenuhi Syarat'
                      : 'Gagal',
                  detail:
                    r.error ||
                    (r.status === 'succeeded'
                      ? `WO baru ${r.newWoNumber || ''} dibuat (Unassigned)`
                      : '-')
                })),
                ...skippedRows.map((sr, i) => ({
                  key: `skip_${sr.rowNumber}_${i}`,
                  rowNumber: sr.rowNumber,
                  woNumber: sr.woNumber,
                  oldAppointmentDate: sr.oldAppointmentDate || '-',
                  newAppointmentDate: sr.newAppointmentDate || sr.rawNewAppointmentDate || '-',
                  newWoNumber: '-',
                  kind: 'skipped' as const,
                  label: sr.validationStatus,
                  detail: sr.reason
                }))
              ].filter(item => {
                if (importResultFilter === 'succeeded') return item.kind === 'succeeded';
                if (importResultFilter === 'failed') return item.kind === 'failed';
                if (importResultFilter === 'skipped') return item.kind === 'skipped';
                return true;
              });

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <div className="rounded-xl p-2.5 border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#22123F]/75">
                      <span className="block text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Total Baris</span>
                      <strong className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                        {importJobState.importMeta?.totalFileRows ?? importJobState.totalItems}
                      </strong>
                    </div>
                    <div className="rounded-xl p-2.5 border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#22123F]/75">
                      <span className="block text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">Valid Dieksekusi</span>
                      <strong className="font-display text-base font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                        {importJobState.totalItems}
                      </strong>
                    </div>
                    <div className="rounded-xl p-2.5 border border-[#B7E4CC] dark:border-emerald-800 bg-[#E4F5EC]/70 dark:bg-emerald-950/40">
                      <span className="block text-[10px] text-[#218A63] dark:text-emerald-300">Berhasil</span>
                      <strong className="font-display text-base font-extrabold text-[#218A63] dark:text-emerald-200 tabular-nums">
                        {importJobState.succeededCount}
                      </strong>
                    </div>
                    <div className="rounded-xl p-2.5 border border-[#F3C5CA] dark:border-rose-800 bg-[#FCE9EB]/70 dark:bg-rose-950/40">
                      <span className="block text-[10px] text-[#9B2C37] dark:text-rose-300">Gagal</span>
                      <strong className="font-display text-base font-extrabold text-[#9B2C37] dark:text-rose-200 tabular-nums">
                        {importJobState.failedCount + importJobState.ineligibleCount}
                      </strong>
                    </div>
                    <div className="rounded-xl p-2.5 border border-[#F2CF95] dark:border-amber-800 bg-[#FFF2D9]/70 dark:bg-amber-950/40">
                      <span className="block text-[10px] text-[#9D661F] dark:text-amber-300">Dilewati / Tetap</span>
                      <strong className="font-display text-base font-extrabold text-[#9D661F] dark:text-amber-200 tabular-nums">
                        {importJobState.importMeta?.skippedOrErrorCount ?? 0}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setImportResultFilter('all')}
                      className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border ${
                        importResultFilter === 'all'
                          ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white border-[var(--theme-primary)]'
                          : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                      }`}
                    >
                      Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportResultFilter('succeeded')}
                      className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border ${
                        importResultFilter === 'succeeded'
                          ? 'bg-[#218A63] text-white border-[#218A63]'
                          : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                      }`}
                    >
                      Berhasil ({importJobState.succeededCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportResultFilter('failed')}
                      className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border ${
                        importResultFilter === 'failed'
                          ? 'bg-[#9B2C37] text-white border-[#9B2C37]'
                          : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                      }`}
                    >
                      Gagal ({importJobState.failedCount + importJobState.ineligibleCount})
                    </button>
                    {skippedRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setImportResultFilter('skipped')}
                        className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer border ${
                          importResultFilter === 'skipped'
                            ? 'bg-[#9D661F] text-white border-[#9D661F]'
                            : 'bg-white dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E]'
                        }`}
                      >
                        Dilewati ({skippedRows.length})
                      </button>
                    )}
                  </div>

                  <div className="max-h-72 overflow-auto rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-white/95 dark:bg-[#160D29]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 bg-[var(--theme-bg-secondary)] dark:bg-[#22123F] text-[10.5px] uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        <tr>
                          <th className="px-3 py-2">WO Number</th>
                          <th className="px-3 py-2">Jadwal Lama → Baru</th>
                          <th className="px-3 py-2">WO Baru</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E]">
                        {combinedItems.map(item => (
                          <tr key={item.key}>
                            <td className="px-3 py-2 font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] whitespace-nowrap">
                              {item.woNumber}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                              {item.oldAppointmentDate} → {item.newAppointmentDate}
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-[#218A63] dark:text-emerald-300 whitespace-nowrap">
                              {item.newWoNumber}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  item.kind === 'succeeded'
                                    ? 'bg-[#E4F5EC] text-[#218A63] border-[#B7E4CC] dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                                    : item.kind === 'skipped'
                                    ? 'bg-[#FFF2D9] text-[#9D661F] border-[#F2CF95] dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
                                    : 'bg-[#FCE9EB] text-[#9B2C37] border-[#F3C5CA] dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800'
                                }`}
                              >
                                {item.label}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] min-w-[200px]">
                              {item.detail}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {importError && (
              <div
                role="alert"
                data-testid="overdue-import-error"
                className="rounded-xl px-3.5 py-2.5 bg-[#FCE9EB] dark:bg-rose-950/50 border border-[#F3C5CA] dark:border-rose-800 text-xs font-semibold text-[#9B2C37] dark:text-rose-200"
              >
                {importError}
              </div>
            )}
          </div>
        </ResponsiveModal>
      )}

      <FloatingScrollToTableButton
        enabled={viewMode === 'overdue' && hasSamePageKpiSelection}
        targetRef={overdueTableSectionRef}
        isLoading={isSyncing}
        ariaLabel="Scroll ke tabel Overdue Work Order"
        title="Lihat tabel Overdue WO"
        testId="overdue-scroll-to-table-btn"
      />
    </div>
  );
};
