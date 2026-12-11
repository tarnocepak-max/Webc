import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { useAnimation } from '../../context/AnimationContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { Ticket, User } from '../../types/index.ts';
import { StatusInstallerBadge, StatusBadge } from '../common/Badge';
import { ActionDropdownMenu, DropdownActionItem } from '../common/ActionDropdownMenu';
import { ResponsiveModal } from '../common/ResponsiveModal';
import {
  SearchableInstallerSelect,
  type SearchableInstallerOption
} from '../common/SearchableInstallerSelect';
import {
  matchesKpiFilter,
  KPI_FILTER_LABELS,
  hasValidLeaderScope,
  dedupeTicketsByCanonicalId,
  getCanonicalWoPrimaryStage,
  isKpiSummaryMatchedCanonical,
  isScopeTextMatchCanonical,
  isTicketAssigned as isTicketAssignedCanonical,
  isTicketInLeaderScopeCanonicalClient,
  matchesContractorAndAreaFilterCanonical,
  resolveKpiFreshnessStatus
} from '../../services/woLifecycleService';
import { AnimatedCount } from '../common/AnimatedCount';
import { KpiFreshnessBadge } from '../common/KpiFreshnessBadge';
import { renderWhatsAppMessage, buildWhatsAppClickToChatUrl } from '../../services/whatsappService';
import {
  parseAppointmentDate,
  getJakartaDateString,
  getTicketAppointmentDate,
  formatAppointmentDateShortDisplay,
  isTodayInJakarta,
  matchesWODateRange,
  validateWODateRange
} from '../../services/appointmentDateParser';
import {
  getTicketWorkStatus,
  formatJakartaTimeOnly
} from '../../services/workSessionService';
import {
  Users2,
  CheckCircle2,
  UserCheck,
  MessageSquare,
  Clock,
  UserPlus,
  Building2,
  Phone,
  AlertCircle,
  Check,
  Lock,
  Calendar,
  Sliders,
  Gauge,
  Send,
  Layers,
  X,
  AlertTriangle,
  Copy,
  Download,
  ChevronDown,
  ChevronRight,
  Eye,
  FileText,
  Activity,
  FileUp,
  MapPin,
  ArrowRightLeft
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { openCustomerAddressInGoogleMaps } from '../../services/mapsService';
import {
  HeaderCategoryDropdown,
  HeaderDateSortFilterPopover,
  HeaderSearchPopover,
  HeaderSortButton
} from '../common/InteractiveTableHeader';
import {
  SortState,
  getNextSortDirection,
  sortDataArray
} from '../../utils/tableSorting';
import {
  DEFAULT_LEADER_COLUMNS,
  ColumnConfig
} from './LeaderColumnSettingsModal';
import { mergeLeaderColumnsConfig } from '../../utils/uiLayoutHelpers';
import { InstallerDetailModal } from './InstallerDetailModal';
import { UploadAssignModal } from './UploadAssignModal';
import { LeaderProgressDashboardView } from './LeaderProgressDashboardView';
import { safeLocalStorageGet, safeLocalStorageSet } from '../../utils/safeStorage';
import { ContractorAreaRecapView } from '../reports/ContractorAreaRecapView';
import {
  DailyLimitSettingsModal,
  BulkReassignModal,
  AssignmentAuditTrailModal
} from './LeaderQuotaModals';
import { LeaderQuotaSidebar } from './LeaderQuotaSidebar';
import { LeaderAssignMatrixPanel } from './LeaderAssignMatrixPanel';
import { LeaderTechnicianManagementView } from './LeaderTechnicianManagementView';
import { LeaderReassignView } from './LeaderReassignView';
import { LeaderTwoStepReassignModal } from './LeaderTwoStepReassignModal';
import { StitchLeaderCommandHub } from './StitchLeaderCommandHub';
import {
  countLeaderUnsignWorkOrders,
  filterLeaderUnsignWorkOrders,
  isContractorScopeMatchClient,
  isTicketAssignedName,
  isTicketCancelledOrExcludedForAssign,
  isTicketInLeaderScope,
  isTicketUnassignedForInitialAssign,
  validateBulkAssignSelection
} from '../../services/assignmentClientHelpers';
import {
  fetchLeaderQuotaConfig,
  fetchLeaderTechnicianCapacity,
  saveLeaderQuotaConfig,
  fetchLeaderAssignmentFeed,
  executeBulkReassignApi,
  buildTechnicianCapacitySummaries,
  normalizeSlotIndex,
  normalizeQuotaKeySlug,
  fetchLeaderWorkOrdersByDateRange,
  reconcileDateRangeTickets,
  resolveLeaderQuotaAccess,
  DEFAULT_LEADER_QUOTA_CONFIG,
  LeaderQuotaConfig,
  AssignmentFeedEntry
} from '../../services/leaderQuotaService';
import { supabaseDb } from '../../services/supabaseDb';
import { LeaveOverrideConfirmModal } from '../tickets/LeaveOverrideConfirmModal';
import type { InstallerLeaveConflictDetails } from '../../types/staffLeave';
import { extractInstallerLeaveConflict } from '../../utils/staffLeaveHelpers';

export type LeaderPortalTab =
  | 'dashboard'
  | 'wo_assignment'
  | 'reassign_wo'
  | 'progress_dashboard'
  | 'installer_mgmt'
  | 'quota_settings'
  | 'contractor_recap';

interface LeaderPortalProps {
  onSelectTicket: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onNavigate?: (tab: string) => void;
  activeLeaderTab?: LeaderPortalTab;
  onLeaderTabChange?: (tab: LeaderPortalTab) => void;
}

type QuotaSettings = LeaderQuotaConfig;

const DEFAULT_QUOTA_SETTINGS: QuotaSettings = {
  ...DEFAULT_LEADER_QUOTA_CONFIG
};

export type LeaderStatusFilter =
  | 'all'
  | 'unassigned'
  | 'assigned'
  | 'waiting'
  | 'in_progress'
  | 'completed'
  | 'pending'
  | 'problem'
  | 'idle_installers';

export const LeaderPortal: React.FC<LeaderPortalProps> = ({
  onSelectTicket,
  onOpenWhatsApp,
  onNavigate,
  activeLeaderTab,
  onLeaderTabChange
}) => {
  const {
    tickets,
    assignTicketPersonnel,
    reassignTicketPersonnel,
    bulkAssignPersonnel,
    currentUser,
    users,
    todayWIB,
    registerInstallerAccount,
    templates,
    toast,
    contractorsList,
    areasList,
    kpiSummary,
    lastKpiUpdatedAt,
    kpiError,
    isKpiLoading,
    databaseStatus,
    syncStatus,
    isDataLoading,
    refreshActiveTickets,
    refreshKpiSummary,
    activeKpiDrilldown,
    setActiveKpiDrilldown,
    markTicketEditing
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && tickets.length === 0));
  const { isCompactUI } = useResponsiveViewport();
  const { withFloatingLoading } = useAnimation();
  const assignInFlightRef = useRef(false);
  const bulkReassignInFlightRef = useRef(false);

  // Navigation tab in portal: Dedicated tabs for Dashboard Leader, Assign WO, Reassign WO, Pendaftaran Akun Teknisi, Dashboard Progress WO, Quota, and Rekap Area
  const [internalTab, setInternalTab] = useState<LeaderPortalTab>(
    activeLeaderTab || 'wo_assignment'
  );
  const activeTab = activeLeaderTab || internalTab;

  useEffect(() => {
    if (activeLeaderTab) {
      setInternalTab(activeLeaderTab);
    }
  }, [activeLeaderTab]);

  const setActiveTab = (tab: LeaderPortalTab) => {
    setInternalTab(tab);
    if (onLeaderTabChange) onLeaderTabChange(tab);
  };

  // Date schedule for timetable matrix (reactively tracks todayWIB Asia/Jakarta)
  const [scheduleDate, setScheduleDate] = useState(() => todayWIB || getJakartaDateString(0));
  useEffect(() => {
    if (todayWIB) {
      setScheduleDate(todayWIB);
    }
  }, [todayWIB]);

  const STANDARD_SLOTS = [
    '09:00 - 11:00 WIB',
    '11:00 - 13:00 WIB',
    '13:00 - 15:00 WIB',
    '15:00 - 17:00 WIB'
  ];

  // Leader contractor & area + strict role authorization (App Flow 2 & 3)
  const isLeaderRole = currentUser.role === 'leader';
  const isSuperAdminRole = currentUser.role === 'super_admin';
  const canAssignOrReassign = isLeaderRole || isSuperAdminRole;
  const isLeaderScopeMissing = isLeaderRole && !hasValidLeaderScope(currentUser);
  const leaderContractor = String(currentUser.contractor || '').trim();
  const leaderArea = currentUser.area || '';
  const allQuotaContractors = useMemo(() => {
    const set = new Set<string>();
    (contractorsList || []).forEach(c => {
      const clean = String(c || '').trim();
      if (clean) set.add(clean);
    });
    (users || []).forEach(u => {
      const clean = String(u.contractor || '').trim();
      if (clean) set.add(clean);
    });
    if (leaderContractor) set.add(leaderContractor);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [contractorsList, users, leaderContractor]);
  const [selectedQuotaContractor, setSelectedQuotaContractor] = useState<string>(
    () => (isSuperAdminRole ? leaderContractor || contractorsList?.[0] || '' : leaderContractor)
  );
  const displayContractor =
    (isSuperAdminRole && activeTab === 'quota_settings' && selectedQuotaContractor) ||
    leaderContractor ||
    (isLeaderRole ? 'Kontraktor Belum Terikat' : contractorsList?.[0] || 'Belum Terpetakan');
  const displayArea = leaderArea || (isLeaderRole ? 'Area Belum Terikat' : areasList?.[0] || 'Belum Terpetakan');

  const isScopeTextMatch = isScopeTextMatchCanonical;

  // Persistent Quota Settings (Backend Express + Supabase PostgreSQL `app_settings`)
  const leaderQuotaAccess = useMemo(
    () => resolveLeaderQuotaAccess(currentUser, selectedQuotaContractor),
    [currentUser.role, currentUser.contractor, selectedQuotaContractor]
  );
  const effectiveQuotaContractor =
    isSuperAdminRole && selectedQuotaContractor
      ? selectedQuotaContractor
      : leaderQuotaAccess.contractorScope;
  const QUOTA_STORAGE_KEY = effectiveQuotaContractor
    ? `morajaws_leader_quota_${effectiveQuotaContractor.replace(/\s+/g, '_').toLowerCase()}`
    : '';
  const [quotaSettings, setQuotaSettings] = useState<QuotaSettings>(() => {
    if (QUOTA_STORAGE_KEY && !leaderQuotaAccess.unavailableReason) {
      try {
        const saved = safeLocalStorageGet(QUOTA_STORAGE_KEY);
        if (saved) return { ...DEFAULT_QUOTA_SETTINGS, ...JSON.parse(saved), contractorName: effectiveQuotaContractor };
      } catch {}
    }
    return { ...DEFAULT_QUOTA_SETTINGS, contractorName: effectiveQuotaContractor };
  });
  const [quotaUnavailableReason, setQuotaUnavailableReason] = useState<string | null>(
    () => leaderQuotaAccess.unavailableReason
  );
  const isLeaderQuotaUnavailable = isLeaderRole && Boolean(quotaUnavailableReason);
  const [isSavingQuota, setIsSavingQuota] = useState(false);
  const [assignmentFeed, setAssignmentFeed] = useState<AssignmentFeedEntry[]>([]);

  // Load persisted quota configuration (Superadmin: /api/leader/quota-config, Leader: read-only /api/leader/technician-capacity)
  useEffect(() => {
    let active = true;
    const contractorScope = effectiveQuotaContractor;

    if (!leaderQuotaAccess.canFetch) {
      setQuotaSettings({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
      setQuotaUnavailableReason(leaderQuotaAccess.unavailableReason);
    } else {
      setQuotaUnavailableReason(null);
      const quotaPromise = isSuperAdminRole
        ? fetchLeaderQuotaConfig(contractorScope)
        : fetchLeaderTechnicianCapacity();

      quotaPromise
        .then(res => {
          if (!active) return;
          if (res.success && res.config) {
            setQuotaSettings(res.config);
            setQuotaUnavailableReason(null);
            if (QUOTA_STORAGE_KEY) {
              safeLocalStorageSet(QUOTA_STORAGE_KEY, JSON.stringify(res.config));
            }
          } else {
            setQuotaSettings({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
            setQuotaUnavailableReason(res.error || 'Kapasitas kuota teknisi tidak tersedia.');
          }
        })
        .catch((err: any) => {
          if (!active) return;
          setQuotaSettings({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
          setQuotaUnavailableReason(err?.message || 'Kapasitas kuota teknisi tidak tersedia.');
        });
    }

    if (contractorScope || isSuperAdminRole) {
      fetchLeaderAssignmentFeed({ contractor: contractorScope || undefined, action: 'reassign', limit: 35 })
        .then(res => {
          if (!active) return;
          if (res.success) {
            setAssignmentFeed(res.feed);
          }
        })
        .catch(() => {});
    }

    if (!contractorScope) {
      return () => {
        active = false;
      };
    }

    // Subscribe to realtime app_settings updates for this contractor's quota key
    const targetKey = normalizeQuotaKeySlug(contractorScope);
    const unsubQuota = supabaseDb.subscribeToChanges({
      table: 'app_settings',
      onPayload: (payload: any) => {
        if (!active || !payload) return;
        const evtKey = payload?.record?.key ?? payload?.key;
        const evtVal = payload?.record?.value ?? payload?.value;
        if (evtKey === targetKey && evtVal && typeof evtVal === 'object') {
          setQuotaSettings(prev => ({
            ...prev,
            ...evtVal,
            customInstallerLimits: { ...(evtVal.customInstallerLimits || {}) }
          }));
          setQuotaUnavailableReason(null);
        }
      }
    });

    return () => {
      active = false;
      unsubQuota();
    };
  }, [
    isSuperAdminRole,
    isLeaderRole,
    effectiveQuotaContractor,
    QUOTA_STORAGE_KEY,
    leaderQuotaAccess.canFetch,
    leaderQuotaAccess.unavailableReason
  ]);

  const reloadAssignmentFeed = async () => {
    const contractorScope = effectiveQuotaContractor;
    const res = await fetchLeaderAssignmentFeed({ contractor: contractorScope, action: 'reassign', limit: 35 }).catch(() => ({
      success: false,
      feed: []
    }));
    if (res.success) {
      setAssignmentFeed(res.feed);
    }
  };

  const saveQuotaSettings = async (updates: Partial<QuotaSettings>) => {
    if (!isSuperAdminRole) {
      toast.error('Akses Ditolak: Hanya Superadmin yang berwenang mengubah batas kuota teknisi.', 'Otoritas Dibatasi');
      return;
    }
    const next: QuotaSettings = {
      ...quotaSettings,
      ...updates,
      contractorName: effectiveQuotaContractor
    };
    const prevSnapshot = quotaSettings;
    setQuotaSettings(next);
    setIsSavingQuota(true);
    safeLocalStorageSet(QUOTA_STORAGE_KEY, JSON.stringify(next));

    const saveRes = await saveLeaderQuotaConfig(next);
    setIsSavingQuota(false);
    if (!saveRes.success) {
      setQuotaSettings(prevSnapshot);
      triggerNotice('error', saveRes.error || 'Gagal menyimpan pengaturan kuota ke database.');
      toast.error(saveRes.error || 'Gagal menyimpan pengaturan kuota ke database.', 'Gagal Menyimpan');
      return;
    }
    if (saveRes.config) {
      setQuotaSettings(saveRes.config);
    }
    triggerNotice('success', 'Pengaturan batas kuota teknisi berhasil disimpan ke database!');
    toast.success('Pengaturan batas kuota penugasan teknisi berhasil disimpan.', 'Kuota Diperbarui');
  };

  // Persistent Column Settings (managed centrally in App Setting -> Appearance & UI)
  const COLUMN_STORAGE_KEY = `morajaws_leader_columns_v2_${currentUser.id || 'default'}`;
  const readSyncedLeaderColumns = React.useCallback((): ColumnConfig[] => {
    try {
      const saved = safeLocalStorageGet(COLUMN_STORAGE_KEY) || safeLocalStorageGet('morajaws_leader_columns_v2_global');
      if (saved) {
        return mergeLeaderColumnsConfig(JSON.parse(saved), DEFAULT_LEADER_COLUMNS);
      }
    } catch {}
    return DEFAULT_LEADER_COLUMNS;
  }, [COLUMN_STORAGE_KEY]);

  const [tableColumns, setTableColumns] = useState<ColumnConfig[]>(() => readSyncedLeaderColumns());

  useEffect(() => {
    setTableColumns(readSyncedLeaderColumns());
    const syncCols = () => setTableColumns(readSyncedLeaderColumns());
    window.addEventListener('morajaws:leader-columns-updated', syncCols);
    window.addEventListener('storage', syncCols);
    return () => {
      window.removeEventListener('morajaws:leader-columns-updated', syncCols);
      window.removeEventListener('storage', syncCols);
    };
  }, [readSyncedLeaderColumns]);

  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);

  // Table Filters & Search (embedded inside table headers)
  const [statusFilter, setStatusFilter] = useState<LeaderStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [colFilters, setColFilters] = useState({
    woNumber: '',
    idCustomer: '',
    customerName: '',
    customerPhone: '',
    streetName: ''
  });
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [contractorFilter, setContractorFilter] = useState<string>('ALL');
  const [workStatusFilter, setWorkStatusFilter] = useState<string>('ALL');
  const [exactAppointmentDate, setExactAppointmentDate] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedInstallerFilter, setSelectedInstallerFilter] = useState<string>('ALL');
  const [slotFilter, setSlotFilter] = useState<string>('ALL');
  const [clusterFilter, setClusterFilter] = useState<string>('ALL');
  const [bulkQuickInstaller, setBulkQuickInstaller] = useState<string>('');
  const [bulkQuickInstallerId, setBulkQuickInstallerId] = useState<string>('');

  // Date Range Search state for Assign WO ("FILTER TANGGAL WO")
  const [draftDateFrom, setDraftDateFrom] = useState<string>('');
  const [draftDateTo, setDraftDateTo] = useState<string>('');
  const [appliedDateFrom, setAppliedDateFrom] = useState<string>('');
  const [appliedDateTo, setAppliedDateTo] = useState<string>('');
  const [isDateRangeSearching, setIsDateRangeSearching] = useState<boolean>(false);
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);
  const [searchedRangeTickets, setSearchedRangeTickets] = useState<Ticket[] | null>(null);
  const rangeSearchAbortRef = useRef<AbortController | null>(null);
  const rangeSearchInFlightKeyRef = useRef<string | null>(null);
  const seenRangeLiveIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      rangeSearchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    rangeSearchAbortRef.current?.abort();
    rangeSearchInFlightKeyRef.current = null;
    setIsDateRangeSearching(false);
    setDraftDateFrom('');
    setDraftDateTo('');
    setAppliedDateFrom('');
    setAppliedDateTo('');
    setDateRangeError(null);
    setSearchedRangeTickets(null);
    seenRangeLiveIdsRef.current = new Set();
  }, [currentUser.id, leaderContractor, leaderArea]);

  useEffect(() => {
    if (!activeKpiDrilldown) return;
    setSearchQuery('');
    setColFilters({
      woNumber: '',
      idCustomer: '',
      customerName: '',
      customerPhone: '',
      streetName: ''
    });
    setStatusFilter(activeKpiDrilldown.filterKey === 'unassigned' ? 'unassigned' : 'all');
    setCategoryFilter('ALL');
    setAreaFilter('ALL');
    setContractorFilter('ALL');
    setWorkStatusFilter('ALL');
    setExactAppointmentDate('');
    setDateFrom('');
    setDateTo('');
    setDraftDateFrom('');
    setDraftDateTo('');
    setAppliedDateFrom('');
    setAppliedDateTo('');
    setDateRangeError(null);
    setSearchedRangeTickets(null);
    seenRangeLiveIdsRef.current = new Set();
    setSelectedInstallerFilter(activeKpiDrilldown.installerName || 'ALL');
    setSlotFilter('ALL');
    setClusterFilter('ALL');
    setCurrentPage(1);
  }, [activeKpiDrilldown]);

  useEffect(() => {
    if (todayWIB) {
      setCurrentPage(1);
    }
  }, [todayWIB]);

  // Pagination & Rows per page (6 for mobile cards, 25 for desktop table)
  const [rowsPerPage, setRowsPerPage] = useState<number>(() => (isCompactUI ? 6 : 25));
  const [currentPage, setCurrentPage] = useState<number>(1);

  useEffect(() => {
    if (isCompactUI && rowsPerPage === 25) {
      setRowsPerPage(6);
      setCurrentPage(1);
    } else if (!isCompactUI && rowsPerPage === 6) {
      setRowsPerPage(25);
      setCurrentPage(1);
    }
  }, [isCompactUI]);

  // Selected WOs for bulk operations
  const [selectedTicketIds, setSelectedTicketIds] = useState<string[]>([]);

  // Expanded rows map
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});

  // Modals state
  const [selectedInstallerForDetail, setSelectedInstallerForDetail] = useState<User | null>(null);
  const [isUploadAssignModalOpen, setIsUploadAssignModalOpen] = useState(false);
  const [isBulkAssignModalOpen, setIsBulkAssignModalOpen] = useState(false);
  const [isDailyLimitModalOpen, setIsDailyLimitModalOpen] = useState(false);
  const [isBulkReassignModalOpen, setIsBulkReassignModalOpen] = useState(false);
  const [isSubmittingBulkReassign, setIsSubmittingBulkReassign] = useState(false);
  const [isSubmittingAssign, setIsSubmittingAssign] = useState(false);
  const [isAuditTrailModalOpen, setIsAuditTrailModalOpen] = useState(false);
  const [bulkTargetInstaller, setBulkTargetInstaller] = useState<string>('');
  const [bulkTargetInstallerId, setBulkTargetInstallerId] = useState<string>('');
  const [bulkSlotTime, setBulkSlotTime] = useState<string>('');

  // Post-Assignment WhatsApp Notification Modal State
  const [assignmentNoticeModal, setAssignmentNoticeModal] = useState<{
    ticket: Ticket;
    installer: User;
    renderedMessage: string;
    targetPhone: string;
  } | null>(null);

  // Quota Warning Confirmation Modal State
  const [quotaWarningModal, setQuotaWarningModal] = useState<{
    ticket: Ticket;
    installerName: string;
    installerId?: string;
    currentCount: number;
    maxLimit: number;
    slotTime?: string;
  } | null>(null);

  // Reassign WO Modal State (Full 2-Step Audit & Transactional Handoff)
  const [reassignModalState, setReassignModalState] = useState<{
    isOpen: boolean;
    ticket: Ticket | null;
    isSubmitting: boolean;
  }>({
    isOpen: false,
    ticket: null,
    isSubmitting: false
  });

  // Konflik Cuti / Libur Teknisi (HTTP 409 INSTALLER_ON_LEAVE) + Override Superadmin
  const [leaveConflictModal, setLeaveConflictModal] = useState<{
    isOpen: boolean;
    conflict: InstallerLeaveConflictDetails | null;
    errorMessage: string;
    isSubmitting: boolean;
    retryAction: (overrideReason: string) => Promise<void>;
  } | null>(null);

  useEffect(() => {
    const protectedId =
      (reassignModalState.isOpen && reassignModalState.ticket?.id) ||
      (quotaWarningModal?.ticket?.id) ||
      null;
    if (!protectedId) return;
    markTicketEditing(protectedId, true);
    return () => {
      markTicketEditing(protectedId, false);
    };
  }, [reassignModalState.isOpen, reassignModalState.ticket?.id, quotaWarningModal?.ticket?.id]);

  const handleOpenReassignModal = (ticket: Ticket) => {
    if (!canAssignOrReassign) {
      toast.error('Hanya akun dengan peran Leader atau Superadmin yang berwenang melakukan reassign teknisi.', 'Akses Ditolak');
      return;
    }
    if (!ticket.installerName) {
      toast.warning('Tiket ini belum memiliki teknisi. Silakan gunakan menu Assign WO untuk penugasan awal.', 'Belum Di-assign');
      return;
    }
    if (ticket.statusWOInstaller === 'Completed' || ticket.statusWOInstaller === 'Installed' || ticket.statusWOAgent === 'Closed') {
      toast.error('Tiket yang sudah berstatus Selesai (Completed) atau Ditutup (Closed) tidak dapat dialihkan / reassign.', 'Reassign Ditolak');
      return;
    }
    setReassignModalState({
      isOpen: true,
      ticket,
      isSubmitting: false
    });
  };

  const executeTwoStepReassign = async (
    payload: {
      ticket: Ticket;
      targetInstallerId: string;
      targetInstallerName: string;
      reason: string;
      prepareWhatsAppNotice: boolean;
    },
    overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ) => {
    if (!canAssignOrReassign) {
      toast.error('Hanya akun dengan peran Leader atau Superadmin yang berwenang melakukan reassign teknisi.', 'Akses Ditolak');
      return;
    }
    if (assignInFlightRef.current || reassignModalState.isSubmitting) return;

    assignInFlightRef.current = true;
    setReassignModalState(prev => ({ ...prev, isSubmitting: true }));
    try {
      const result = await withFloatingLoading(`leader_reassign_${payload.ticket.id}`, 'Menyimpan pengalihan teknisi...', () =>
        reassignTicketPersonnel(
          payload.ticket.id,
          payload.targetInstallerName,
          payload.reason.trim(),
          payload.targetInstallerId,
          overrideOpts
        )
      );

      if (!result.success) {
        const leaveConflict = extractInstallerLeaveConflict(result, {
          installerId: payload.targetInstallerId,
          installerName: payload.targetInstallerName,
          scheduleDate: getTicketAppointmentDate(payload.ticket) || payload.ticket.appointmentDate || scheduleDate,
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
              await executeTwoStepReassign(payload, {
                leaveOverride: true,
                leaveOverrideReason: overrideReason
              });
            }
          });
          return;
        }
        triggerNotice(
          'error',
          result.error || `Gagal mengalihkan WO ${payload.ticket.woNumber} ke teknisi ${payload.targetInstallerName}.`
        );
        return;
      }

      const persistedTicket: Ticket = result.workOrder || {
        ...payload.ticket,
        installerId: payload.targetInstallerId,
        installerName: payload.targetInstallerName
      };

      setReassignModalState({
        isOpen: false,
        ticket: null,
        isSubmitting: false
      });
      triggerNotice(
        'success',
        `WO ${persistedTicket.woNumber || payload.ticket.woNumber} berhasil dialihkan ke teknisi ${persistedTicket.installerName || payload.targetInstallerName}.`
      );
      if (payload.prepareWhatsAppNotice) {
        const targetInst = myInstallers.find(
          u =>
            u.id === payload.targetInstallerId ||
            u.name.toLowerCase().trim() === payload.targetInstallerName.toLowerCase().trim()
        );
        if (targetInst) {
          setAssignmentNoticeModal({
            ticket: persistedTicket,
            installer: targetInst,
            renderedMessage: buildInstallerAssignmentMessage(persistedTicket, targetInst),
            targetPhone: targetInst.phone || ''
          });
        }
      }
      await Promise.all([refreshActiveTickets(), reloadAssignmentFeed()]).catch(() => {});
    } finally {
      assignInFlightRef.current = false;
      setReassignModalState(prev => ({ ...prev, isSubmitting: false }));
    }
  };

  const handleConfirmTwoStepReassign = async (payload: {
    ticket: Ticket;
    targetInstallerId: string;
    targetInstallerName: string;
    reason: string;
    prepareWhatsAppNotice: boolean;
  }) => {
    await executeTwoStepReassign(payload);
  };

  const matchesLeaderScope = React.useCallback((t: Ticket): boolean => {
    if (!t || t.isArchived || t.isDeleted) return false;
    if (isLeaderScopeMissing) return false;
    if (currentUser.role === 'super_admin') return true;
    return isTicketInLeaderScopeCanonicalClient(t, currentUser) || isTicketInLeaderScope(t, currentUser);
  }, [currentUser, isLeaderScopeMissing]);

  // Scoped tickets for this Leader's contractor (ID or name) & area
  const contractorTickets = useMemo(() => {
    return dedupeTicketsByCanonicalId((tickets || []).filter(matchesLeaderScope));
  }, [tickets, matchesLeaderScope]);

  const hasActiveAssignDateRange = Boolean(appliedDateFrom || appliedDateTo);

  const assignDateScopedTickets = useMemo(() => {
    if (!hasActiveAssignDateRange) {
      return contractorTickets.filter(t => getTicketAppointmentDate(t) === todayWIB);
    }
    return reconcileDateRangeTickets({
      searchedTickets: searchedRangeTickets,
      liveTickets: contractorTickets,
      startDate: appliedDateFrom,
      endDate: appliedDateTo,
      seenInLiveIds: seenRangeLiveIdsRef.current
    }).filter(matchesLeaderScope);
  }, [
    hasActiveAssignDateRange,
    contractorTickets,
    todayWIB,
    searchedRangeTickets,
    appliedDateFrom,
    appliedDateTo,
    matchesLeaderScope
  ]);

  const allAvailableScopedTickets = useMemo(() => {
    if (!hasActiveAssignDateRange || assignDateScopedTickets.length === 0) {
      return contractorTickets;
    }
    const map = new Map<string, Ticket>();
    assignDateScopedTickets.forEach(t => map.set(t.id, t));
    contractorTickets.forEach(t => map.set(t.id, t));
    return Array.from(map.values());
  }, [hasActiveAssignDateRange, assignDateScopedTickets, contractorTickets]);

  const handleSearchByDateRange = async () => {
    const validation = validateWODateRange(draftDateFrom, draftDateTo);
    if (!validation.valid) {
      const msg = validation.error || 'Rentang tanggal tidak valid.';
      setDateRangeError(msg);
      toast.warning(msg, 'Validasi Tanggal WO');
      return;
    }

    const requestKey = `${validation.startDate}|${validation.endDate}|${currentUser.id}|${leaderContractor}|${leaderArea}`;
    if (isDateRangeSearching && rangeSearchInFlightKeyRef.current === requestKey) {
      return;
    }

    rangeSearchAbortRef.current?.abort();
    const controller = new AbortController();
    rangeSearchAbortRef.current = controller;
    rangeSearchInFlightKeyRef.current = requestKey;
    setDateRangeError(null);
    setIsDateRangeSearching(true);

    try {
      const res = await fetchLeaderWorkOrdersByDateRange({
        startDate: validation.startDate,
        endDate: validation.endDate,
        signal: controller.signal
      });
      if (res.cancelled) return;
      if (!res.success) {
        const errMsg = res.error || 'Gagal mencari Work Order berdasarkan rentang tanggal.';
        setDateRangeError(errMsg);
        toast.error(errMsg, 'Pencarian Tanggal Gagal');
        return;
      }

      const nextSeen = new Set<string>();
      contractorTickets.forEach(t => {
        if (t?.id) nextSeen.add(t.id);
      });
      seenRangeLiveIdsRef.current = nextSeen;

      const scopedResults = (res.tickets || []).filter(matchesLeaderScope);
      setSearchedRangeTickets(scopedResults);
      setAppliedDateFrom(res.startDate);
      setAppliedDateTo(res.endDate);
      setExactAppointmentDate('');
      setDateFrom('');
      setDateTo('');
      setCurrentPage(1);
    } finally {
      if (rangeSearchAbortRef.current === controller) {
        rangeSearchInFlightKeyRef.current = null;
        setIsDateRangeSearching(false);
      }
    }
  };

  const handleResetDateRange = () => {
    rangeSearchAbortRef.current?.abort();
    rangeSearchInFlightKeyRef.current = null;
    setIsDateRangeSearching(false);
    setDraftDateFrom('');
    setDraftDateTo('');
    setAppliedDateFrom('');
    setAppliedDateTo('');
    setDateRangeError(null);
    setSearchedRangeTickets(null);
    seenRangeLiveIdsRef.current = new Set();
    setExactAppointmentDate('');
    setDateFrom('');
    setDateTo('');
    setCurrentPage(1);
  };

  // Active installers belonging to this contractor (ID or name) & area scope
  const myInstallers = useMemo(() => {
    return users.filter(u => {
      if (String(u.role || '').trim().toLowerCase() !== 'installer' || u.active === false || u.isArchived || u.isDeleted) return false;
      if (currentUser.role === 'super_admin') return true;
      if (
        (currentUser.contractorId || leaderContractor) &&
        !isContractorScopeMatchClient(currentUser.contractorId, leaderContractor, u.contractorId, u.contractor)
      ) {
        return false;
      }
      if (leaderArea && u.area && !isScopeTextMatch(u.area, leaderArea)) return false;
      return true;
    });
  }, [users, currentUser.role, currentUser.contractorId, leaderContractor, leaderArea]);

  const triggerNotice = (type: 'success' | 'error' | 'warning', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4500);
  };

  // Refresh handler
  const handleRefresh = () => {
    toast.success('Data Portal Leader berhasil diperbarui dari database.', 'Data Diperbarui');
  };

  const isTicketAssigned = (t: Ticket): boolean => {
    return isTicketAssignedCanonical(t);
  };

  // Canonical Operational Status Classification Helper
  const classifyTicketOperational = (t: Ticket): {
    category: 'unassigned' | 'waiting' | 'in_progress' | 'completed' | 'pending' | 'problem';
    label: string;
    progressPercent: number;
    color: string;
  } => {
    const stage = getCanonicalWoPrimaryStage(t);
    if (stage === 'cancel' || stage === 'revision') {
      return {
        category: 'problem',
        label: stage === 'revision' ? 'Perlu Revisi' : 'Bermasalah / Batal',
        progressPercent: 10,
        color: 'text-rose-600'
      };
    }
    if (stage === 'unassigned') {
      return { category: 'unassigned', label: 'Belum Di-assign', progressPercent: 0, color: 'text-slate-500' };
    }
    if (stage === 'complete_done') {
      return { category: 'completed', label: 'Selesai', progressPercent: 100, color: 'text-emerald-600' };
    }
    if (stage === 'pending_kendala' || stage === 'reschedule') {
      return {
        category: 'pending',
        label: stage === 'reschedule' ? 'Reschedule' : 'Tertunda / Pending',
        progressPercent: 40,
        color: 'text-amber-600'
      };
    }
    if (stage === 'checked_in' || stage === 'butuh_approval') {
      return {
        category: 'in_progress',
        label: stage === 'butuh_approval' ? 'Menunggu Approval' : 'Sedang Dikerjakan',
        progressPercent: stage === 'butuh_approval' ? 85 : 65,
        color: 'text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
      };
    }
    return { category: 'waiting', label: 'Menunggu Pengerjaan', progressPercent: 20, color: 'text-slate-600' };
  };

  // Get Installer Work Order Count for a specific target date
  const getInstallerWOCountForDate = (installerName: string, targetDate?: string): number => {
    return allAvailableScopedTickets.filter(t => {
      if (t.installerName?.toLowerCase().trim() !== installerName.toLowerCase().trim()) return false;
      if (targetDate) {
        const tDate = getTicketAppointmentDate(t);
        return tDate === targetDate;
      }
      return t.statusWOInstaller !== 'Completed' && t.statusWOInstaller !== 'Failed / Cancelled';
    }).length;
  };

  // Maximum quota limit for technician
  const getMaxQuotaForInstaller = (installerName: string): number => {
    return quotaSettings.customInstallerLimits[installerName] || quotaSettings.defaultMaxDailyQuota;
  };

  // 10 ACCURATE SUMMARY METRICS (Requirement 1: Strictly counts WO with appointment date = today in Asia/Jakarta WIB)
  const summaryMetrics = useMemo(() => {
    let unassigned = 0;
    let assigned = 0;
    let waiting = 0;
    let inProgress = 0;
    let completed = 0;
    let pending = 0;
    let problem = 0;

    const todayContractorTickets = contractorTickets.filter(t => getTicketAppointmentDate(t) === todayWIB);

    todayContractorTickets.forEach(t => {
      const { category } = classifyTicketOperational(t);
      if (category === 'unassigned') {
        unassigned++;
      } else {
        assigned++;
        if (category === 'waiting') waiting++;
        else if (category === 'in_progress') inProgress++;
        else if (category === 'completed') completed++;
        else if (category === 'pending') pending++;
        else if (category === 'problem') problem++;
      }
    });

    const activeInstallers = myInstallers.filter(u => u.active).length;

    // Installers with 0 active tickets assigned for today
    const installerActiveTicketsMap = new Map<string, number>();
    todayContractorTickets.forEach(t => {
      if (t.installerName && t.statusWOInstaller !== 'Completed' && t.statusWOInstaller !== 'Failed / Cancelled') {
        const key = t.installerName.toLowerCase().trim();
        installerActiveTicketsMap.set(key, (installerActiveTicketsMap.get(key) || 0) + 1);
      }
    });

    const idleInstallers = myInstallers.filter(u => {
      const count = installerActiveTicketsMap.get(u.name.toLowerCase().trim()) || 0;
      return count === 0;
    }).length;

    return {
      total: todayContractorTickets.length,
      unassigned,
      assigned,
      waiting,
      inProgress,
      completed,
      pending,
      problem,
      activeInstallers,
      idleInstallers
    };
  }, [contractorTickets, currentUser, myInstallers, todayWIB]);

  const todayContractorTickets = useMemo(() => {
    return contractorTickets.filter(t => getTicketAppointmentDate(t) === todayWIB);
  }, [contractorTickets, todayWIB]);

  const assignUnassignedTickets = useMemo(() => {
    const dateFilter = hasActiveAssignDateRange
      ? { startDate: appliedDateFrom, endDate: appliedDateTo }
      : todayWIB;
    return filterLeaderUnsignWorkOrders(assignDateScopedTickets, currentUser, dateFilter);
  }, [assignDateScopedTickets, currentUser, hasActiveAssignDateRange, appliedDateFrom, appliedDateTo, todayWIB]);

  const activeAssignUnassignedCount = hasActiveAssignDateRange
    ? assignUnassignedTickets.length
    : summaryMetrics.unassigned;

  const activeAssignDataset = activeTab === 'wo_assignment' && hasActiveAssignDateRange
    ? assignDateScopedTickets
    : todayContractorTickets;

  const clusterOptions = useMemo(() => {
    const set = new Set<string>();
    activeAssignDataset.forEach(t => {
      const c = String(t.clusterName || t.area || '').trim();
      if (c) set.add(c);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeAssignDataset]);

  const scopedAreaOptions = useMemo(() => {
    const set = new Set<string>();
    activeAssignDataset.forEach(t => {
      const a = String(t.area || '').trim();
      if (a) set.add(a);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeAssignDataset]);

  const scopedContractorOptions = useMemo(() => {
    const set = new Set<string>();
    activeAssignDataset.forEach(t => {
      const c = String(t.contactorName || t.contractorName || '').trim();
      if (c) set.add(c);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeAssignDataset]);

  const workStatusOptions = useMemo(() => {
    const set = new Set<string>();
    activeAssignDataset.forEach(t => {
      const ws = getTicketWorkStatus(t).status;
      if (ws) set.add(ws);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeAssignDataset]);

  const assignCategoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    assignUnassignedTickets.forEach(t => {
      const cat = String(t.ticketCategory || '').trim();
      if (cat) counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [assignUnassignedTickets]);

  const reassignCategoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    todayContractorTickets
      .filter(t => isTicketAssigned(t))
      .forEach(t => {
        const cat = String(t.ticketCategory || '').trim();
        if (cat) counts.set(cat, (counts.get(cat) || 0) + 1);
      });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [todayContractorTickets]);

  const technicianSummaries = useMemo(() => {
    return buildTechnicianCapacitySummaries({
      installers: myInstallers,
      todayTickets: todayContractorTickets,
      quotaConfig: quotaSettings,
      targetDate: todayWIB
    });
  }, [myInstallers, todayContractorTickets, quotaSettings, todayWIB]);

  const totalMaxSlots = useMemo(() => {
    if (isLeaderQuotaUnavailable || technicianSummaries.length === 0) return 0;
    return technicianSummaries.reduce((acc, item) => acc + item.maxLimit, 0);
  }, [isLeaderQuotaUnavailable, technicianSummaries]);

  const quotaUtilizationPct = useMemo<number | null>(() => {
    if (isLeaderQuotaUnavailable || totalMaxSlots <= 0) return null;
    return Math.min(100, Math.round((summaryMetrics.assigned / totalMaxSlots) * 1000) / 10);
  }, [isLeaderQuotaUnavailable, summaryMetrics.assigned, totalMaxSlots]);

  const assignedTechnicianCount = useMemo(() => {
    return technicianSummaries.filter(item => item.assignedCount > 0).length;
  }, [technicianSummaries]);

  const avgAssignSlaMinutes = useMemo<number | null>(() => {
    const diffs: number[] = [];
    todayContractorTickets.forEach(t => {
      if (!isTicketAssigned(t)) return;
      const startIso = t.importedAt || t.createdAt;
      const endIso = t.reassignedAt || t.updatedAt;
      if (!startIso || !endIso) return;
      const startMs = new Date(startIso).getTime();
      const endMs = new Date(endIso).getTime();
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return;
      const mins = Math.round((endMs - startMs) / 60000);
      if (mins >= 0 && mins <= 720) {
        diffs.push(mins);
      }
    });
    if (diffs.length === 0) return null;
    return Math.max(1, Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length));
  }, [todayContractorTickets]);

  const mergedAuditFeed = useMemo(() => {
    const seen = new Set<string>();
    const list: AssignmentFeedEntry[] = [];
    const pushItem = (item: AssignmentFeedEntry) => {
      const key = `${item.woNumber}|${item.newInstallerName || item.installerName}|${item.timestamp || item.createdAt}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push(item);
    };
    assignmentFeed.forEach(pushItem);
    contractorTickets.forEach(t => {
      (t.assignmentHistory || []).forEach(h => {
        if (h.sourceAction === 'reassign' || h.previousInstaller || h.previousInstallerName) {
          const targetInstaller = h.newInstallerName || h.assignedInstaller || '-';
          pushItem({
            id: h.id || `${t.id}_${h.timestamp}`,
            ticketId: t.id,
            woNumber: t.woNumber,
            previousInstallerName: h.previousInstallerName || h.previousInstaller || 'Teknisi Sebelumnya',
            newInstallerName: targetInstaller,
            installerName: targetInstaller,
            reason: h.reason,
            performedBy: h.performedBy || h.leaderName,
            performedByRole: h.performedByRole,
            timestamp: h.timestamp,
            sourceAction: 'reassign'
          });
        }
      });
    });
    return list.sort((a, b) => new Date(b.timestamp || b.createdAt || 0).getTime() - new Date(a.timestamp || a.createdAt || 0).getTime());
  }, [assignmentFeed, contractorTickets]);

  const matchesNonSlotAssignFilters = React.useCallback((t: Ticket): boolean => {
    const { category } = classifyTicketOperational(t);

    if (activeKpiDrilldown) {
      if (
        !matchesContractorAndAreaFilterCanonical(
          t,
          activeKpiDrilldown.contractor || 'ALL',
          activeKpiDrilldown.area || 'ALL'
        )
      ) {
        return false;
      }
      if (activeKpiDrilldown.installerName) {
        const tInst = String(t.installerName || '').trim().toLowerCase();
        if (tInst !== activeKpiDrilldown.installerName.trim().toLowerCase()) return false;
      }
      if (!matchesKpiFilter(t, activeKpiDrilldown.filterKey)) return false;
    } else if (activeTab === 'wo_assignment') {
      // Default Assign WO view strictly displays eligible unassigned WOs
      if (isTicketCancelledOrExcludedForAssign(t) || !isTicketUnassignedForInitialAssign(t).unassigned) {
        return false;
      }
    } else {
      if (statusFilter === 'unassigned' && (isTicketCancelledOrExcludedForAssign(t) || !isTicketUnassignedForInitialAssign(t).unassigned)) return false;
      if (statusFilter === 'assigned' && !isTicketAssigned(t)) return false;
      if (statusFilter === 'waiting' && category !== 'waiting') return false;
      if (statusFilter === 'in_progress' && category !== 'in_progress') return false;
      if (statusFilter === 'completed' && category !== 'completed') return false;
      if (statusFilter === 'pending' && category !== 'pending') return false;
      if (statusFilter === 'problem' && category !== 'problem') return false;
    }

    if (selectedInstallerFilter !== 'ALL') {
      if ((t.installerName || '').toLowerCase().trim() !== selectedInstallerFilter.toLowerCase().trim()) {
        return false;
      }
    }

    if (clusterFilter !== 'ALL') {
      const cName = String(t.clusterName || t.area || '').trim();
      if (cName.toLowerCase() !== clusterFilter.toLowerCase()) return false;
    }

    if (categoryFilter !== 'ALL') {
      const tCat = String(t.ticketCategory || '').trim();
      if (tCat.toLowerCase() !== categoryFilter.toLowerCase()) return false;
    }

    const ticketDate = getTicketAppointmentDate(t);
    if (activeTab === 'wo_assignment' && hasActiveAssignDateRange) {
      if (!ticketDate || !matchesWODateRange(ticketDate, appliedDateFrom, appliedDateTo)) return false;
    } else if (exactAppointmentDate || dateFrom || dateTo) {
      if (!ticketDate) return false;
    } else {
      if (!ticketDate || ticketDate !== todayWIB) return false;
    }

    if (exactAppointmentDate && ticketDate !== exactAppointmentDate) return false;
    if (dateFrom && (!ticketDate || ticketDate < dateFrom)) return false;
    if (dateTo && (!ticketDate || ticketDate > dateTo)) return false;

    if (colFilters.woNumber.trim()) {
      if (!String(t.woNumber ?? '').toLowerCase().includes(colFilters.woNumber.trim().toLowerCase())) {
        return false;
      }
    }
    if (colFilters.idCustomer.trim()) {
      if (!String(t.idCustomer || t.customerId || '').toLowerCase().includes(colFilters.idCustomer.trim().toLowerCase())) {
        return false;
      }
    }
    if (colFilters.customerName.trim()) {
      if (!String(t.customerName || '').toLowerCase().includes(colFilters.customerName.trim().toLowerCase())) {
        return false;
      }
    }
    if (colFilters.customerPhone.trim()) {
      if (!String(t.customerPhone || '').toLowerCase().includes(colFilters.customerPhone.trim().toLowerCase())) {
        return false;
      }
    }
    if (colFilters.streetName.trim()) {
      const addr = `${t.streetName || ''} ${t.streetAlternatif || ''} ${t.clusterName || ''}`.toLowerCase();
      if (!addr.includes(colFilters.streetName.trim().toLowerCase())) {
        return false;
      }
    }
    if (areaFilter !== 'ALL') {
      if (String(t.area || '').trim().toLowerCase() !== areaFilter.trim().toLowerCase()) return false;
    }
    if (contractorFilter !== 'ALL') {
      const cont = String(t.contactorName || t.contractorName || '').trim().toLowerCase();
      if (cont !== contractorFilter.trim().toLowerCase()) return false;
    }
    if (workStatusFilter !== 'ALL') {
      if (getTicketWorkStatus(t).status !== workStatusFilter) return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchWo = String(t.woNumber ?? '').toLowerCase().includes(q);
      const matchCustId = String(t.idCustomer || '').toLowerCase().includes(q);
      const matchCustName = String(t.customerName || '').toLowerCase().includes(q);
      const matchPhone = String(t.customerPhone || '').toLowerCase().includes(q);
      const matchInst = String(t.installerName || '').toLowerCase().includes(q);
      const matchCluster = String(t.clusterName || '').toLowerCase().includes(q);
      const matchStreet = String(t.streetName || '').toLowerCase().includes(q);
      const matchArea = String(t.area || '').toLowerCase().includes(q);

      if (!matchWo && !matchCustId && !matchCustName && !matchPhone && !matchInst && !matchCluster && !matchStreet && !matchArea) {
        return false;
      }
    }

    return true;
  }, [
    activeKpiDrilldown,
    activeTab,
    statusFilter,
    selectedInstallerFilter,
    clusterFilter,
    categoryFilter,
    hasActiveAssignDateRange,
    appliedDateFrom,
    appliedDateTo,
    exactAppointmentDate,
    dateFrom,
    dateTo,
    todayWIB,
    colFilters,
    areaFilter,
    contractorFilter,
    workStatusFilter,
    searchQuery
  ]);

  const slotUnassignedTicketsSource = useMemo(() => {
    const base = hasActiveAssignDateRange ? assignDateScopedTickets : contractorTickets;
    return base.filter(t => {
      if (isTicketCancelledOrExcludedForAssign(t) || !isTicketUnassignedForInitialAssign(t).unassigned) {
        return false;
      }
      return matchesNonSlotAssignFilters(t);
    });
  }, [hasActiveAssignDateRange, assignDateScopedTickets, contractorTickets, matchesNonSlotAssignFilters]);

  // FILTERED WORK ORDERS FOR ASSIGN WO TABLE (STRICTLY UNASSIGNED IN wo_assignment)
  const filteredTickets = useMemo(() => {
    const source = activeTab === 'wo_assignment' && hasActiveAssignDateRange
      ? assignDateScopedTickets
      : contractorTickets;
    return source.filter(t => {
      if (slotFilter !== 'ALL') {
        const idx = normalizeSlotIndex(t.slotTime);
        if (String(idx || '') !== slotFilter) return false;
      }
      return matchesNonSlotAssignFilters(t);
    });
  }, [
    activeTab,
    hasActiveAssignDateRange,
    assignDateScopedTickets,
    contractorTickets,
    slotFilter,
    matchesNonSlotAssignFilters
  ]);

  // Sorting State for Leader Assign WO Table
  const [sortState, setSortState] = useState<SortState>({
    column: null,
    direction: null
  });

  const handleSort = (columnKey: string) => {
    setSortState(prev => {
      const nextDir = getNextSortDirection(prev.column, prev.direction, columnKey);
      return {
        column: nextDir ? columnKey : null,
        direction: nextDir
      };
    });
    setCurrentPage(1);
  };

  // Sorted Work Orders
  const sortedTickets = useMemo(() => {
    if (!sortState.column || !sortState.direction) {
      return filteredTickets;
    }

    return sortDataArray(filteredTickets, sortState, (t: Ticket, col: string) => {
      switch (col) {
        case 'woNumber':
          return t.woNumber || '';
        case 'date':
          return getTicketAppointmentDate(t) || parseAppointmentDate(t.date).date || t.date || '';
        case 'idCustomer':
          return t.idCustomer || t.customerId || '';
        case 'customerName':
          return t.customerName || '';
        case 'customerPhone':
          return t.customerPhone || '';
        case 'area':
          return t.area || '';
        case 'clusterName':
          return t.clusterName || '';
        case 'streetName':
          return t.streetName || t.clusterName || '';
        case 'appointmentDate':
          return getTicketAppointmentDate(t) || t.appointmentDate || '';
        case 'slotTime':
          return t.slotTime || '';
        case 'contractor':
          return t.contactorName || t.contractorName || '';
        case 'installer':
          return t.installerName || '';
        case 'status': {
          const { label } = classifyTicketOperational(t);
          return label || t.statusWOInstaller || '';
        }
        case 'workStatus': {
          const ws = getTicketWorkStatus(t);
          return ws.status;
        }
        case 'checkInAt':
          return t.checkInAt || '';
        case 'checkOutAt':
          return t.checkOutAt || '';
        case 'workDuration':
          return t.workDurationMinutes || 0;
        case 'progress': {
          const { progressPercent } = classifyTicketOperational(t);
          return progressPercent;
        }
        case 'lastUpdate':
          return t.updatedAt || t.dateUpload || t.createdAt || '';
        default:
          return (t as any)[col] || '';
      }
    });
  }, [filteredTickets, sortState]);

  // Paginated Rows
  const totalPages = rowsPerPage === -1 ? 1 : Math.max(1, Math.ceil(sortedTickets.length / rowsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedTickets = useMemo(() => {
    if (rowsPerPage === -1) return sortedTickets;
    const start = (safeCurrentPage - 1) * rowsPerPage;
    return sortedTickets.slice(start, start + rowsPerPage);
  }, [sortedTickets, safeCurrentPage, rowsPerPage]);

  // Prune stale IDs (deleted or already assigned while in default Assign WO view) from selection
  useEffect(() => {
    if (isSubmittingAssign) return;
    setSelectedTicketIds(prev => {
      if (prev.length === 0) return prev;
      const byId = new Map(allAvailableScopedTickets.map(t => [t.id, t]));
      const next = prev.filter(id => {
        const t = byId.get(id);
        if (!t) return false;
        if (activeTab === 'wo_assignment' && !activeKpiDrilldown && isTicketAssigned(t)) {
          return false;
        }
        return true;
      });
      return next.length === prev.length ? prev : next;
    });
  }, [allAvailableScopedTickets, activeTab, activeKpiDrilldown, isSubmittingAssign]);

  // Checkbox selection helpers (Realtime "Selected Data: N")
  const isAllPageSelected =
    paginatedTickets.length > 0 &&
    paginatedTickets.every(t => selectedTicketIds.includes(t.id));

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const selectable =
        activeTab === 'wo_assignment' && !activeKpiDrilldown
          ? paginatedTickets.filter(t => !isTicketAssigned(t))
          : paginatedTickets;
      const pageIds = selectable.map(t => t.id);
      setSelectedTicketIds(prev => Array.from(new Set([...prev, ...pageIds])));
    } else {
      const pageIdSet = new Set(paginatedTickets.map(t => t.id));
      setSelectedTicketIds(prev => prev.filter(id => !pageIdSet.has(id)));
    }
  };

  const handleToggleSelectTicket = (id: string) => {
    setSelectedTicketIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleRowExpansion = (id: string) => {
    setExpandedRowIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Build WhatsApp Message for Installer
  const buildInstallerAssignmentMessage = (ticket: Ticket, installer: User): string => {
    const template = templates.find(
      t => t.id === 'tpl_installer_assignment' || t.category === 'Penugasan Teknisi Lapangan'
    );

    const ticketDataWithExtras: any = {
      ...ticket,
      installerName: installer.name,
      installerContact: installer.phone || '',
      installerPhone: installer.phone || '',
      leaderName: currentUser.name,
      contractorName: leaderContractor,
      contactorName: leaderContractor,
      appointmentDate: ticket.appointmentDate || '',
      appointment_date: ticket.appointmentDate || '',
      street_alternatif: ticket.streetAlternatif || 'Tidak ada patokan khusus'
    };

    if (template) {
      const res = renderWhatsAppMessage(template.messageBody, ticketDataWithExtras);
      return res.renderedText;
    }

    return `Halo Rekan Teknisi ${installer.name},\n\nAda penugasan Work Order baru untuk Anda dari Korlap (${currentUser.name} - ${leaderContractor}):\n\n📌 Detail Work Order:\n- No. WO: ${ticket.woNumber}\n- Kategori: ${ticket.ticketCategory}\n- Tanggal Kunjungan: ${ticket.appointmentDate || 'Belum Ditentukan'}\n- Slot Waktu: ${ticket.slotTime}\n\n📍 Lokasi Pelanggan:\n- Nama: ${ticket.customerName}\n- No. Kontak: ${ticket.customerPhone}\n- Alamat: ${ticket.streetName || '-'}\n- Patokan: ${ticket.streetAlternatif || '-'}\n- Cluster: ${ticket.clusterName || '-'}\n- Area: ${ticket.area}\n\n🔧 Data Jaringan:\n- OLT/FDT: ${ticket.fdtCode || '-'}\n- FAT Code: ${ticket.fatCode || '-'}\n\nHarap segera konfirmasi penerimaan tugas melalui Portal Teknisi Lapangan.\nTerima kasih, selamat bertugas!`;
  };

  // Single Ticket Assignment (Leader / Superadmin)
  const handleAssignTicket = async (
    ticket: Ticket,
    installerName: string,
    slotTime?: string,
    bypassWarning = false,
    installerId?: string,
    overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ) => {
    if (!canAssignOrReassign) {
      toast.error('Hanya akun dengan peran Leader atau Superadmin yang berwenang melakukan assign teknisi.', 'Akses Ditolak');
      return;
    }
    if ((!installerName && !installerId) || assignInFlightRef.current || isSubmittingAssign) return;

    const normStr = (v?: string | null) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const installerUser =
      (installerId ? myInstallers.find(u => u.id === installerId) : undefined) ||
      myInstallers.find(
        u => normStr(u.name) === normStr(installerName) || normStr(u.username) === normStr(installerName)
      );
    if (!installerUser || !installerUser.id) {
      const errMsg = `Akun teknisi "${installerName || installerId}" tidak ditemukan atau tidak aktif di cakupan Anda.`;
      triggerNotice('error', errMsg);
      toast.error(errMsg, 'Teknisi Tidak Valid');
      return;
    }

    const targetDate = ticket.appointmentDate || scheduleDate;
    const currentCount = getInstallerWOCountForDate(installerUser.name, targetDate);
    const maxLimit = getMaxQuotaForInstaller(installerUser.name);

    if (!isLeaderQuotaUnavailable && currentCount >= maxLimit && !bypassWarning) {
      if (quotaSettings.enforceStrictLimit) {
        const quotaErrMsg = `Batas Kuota Tercapai: Teknisi ${installerUser.name} sudah memiliki ${currentCount} WO pada tanggal ${targetDate} (Batas Kuota: ${maxLimit} WO).`;
        triggerNotice('error', quotaErrMsg);
        toast.error(quotaErrMsg, 'Batas Kuota Tercapai');
        return;
      } else {
        toast.warning(`Teknisi ${installerUser.name} melampaui kuota harian (${currentCount}/${maxLimit} WO).`, 'Peringatan Kuota');
        setQuotaWarningModal({
          ticket,
          installerName: installerUser.name,
          installerId: installerUser.id,
          currentCount,
          maxLimit,
          slotTime
        });
        return;
      }
    }

    assignInFlightRef.current = true;
    setIsSubmittingAssign(true);
    try {
      const res = await withFloatingLoading(`leader_assign_${ticket.id}`, 'Menugaskan teknisi...', () =>
        assignTicketPersonnel(ticket.id, currentUser.name, installerUser.name, installerUser.id, slotTime, overrideOpts)
      );
      if (!res.success) {
        const leaveConflict = extractInstallerLeaveConflict(res, {
          installerId: installerUser.id,
          installerName: installerUser.name,
          scheduleDate: getTicketAppointmentDate(ticket) || ticket.appointmentDate || scheduleDate,
          workOrderId: ticket.id,
          woNumber: ticket.woNumber
        });
        if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
          setLeaveConflictModal({
            isOpen: true,
            conflict: leaveConflict.conflict,
            errorMessage: leaveConflict.errorMessage,
            isSubmitting: false,
            retryAction: async overrideReason => {
              await handleAssignTicket(ticket, installerName, slotTime, true, installerId, {
                leaveOverride: true,
                leaveOverrideReason: overrideReason
              });
            }
          });
          return;
        }
        triggerNotice('error', res.error || `Gagal menugaskan WO ${ticket.woNumber} ke ${installerUser.name}.`);
        return;
      }

      const persistedTicket = res.workOrders?.[0] || ticket;
      setSearchedRangeTickets(prev =>
        prev ? prev.map(item => (item.id === persistedTicket.id ? { ...item, ...persistedTicket } : item)) : prev
      );
      void reloadAssignmentFeed();
      triggerNotice(
        'success',
        `WO ${persistedTicket.woNumber} berhasil ditugaskan ke teknisi ${persistedTicket.installerName || installerUser.name}!`
      );

      if (installerUser) {
        const msg = buildInstallerAssignmentMessage(persistedTicket, installerUser);
        setAssignmentNoticeModal({
          ticket: persistedTicket,
          installer: installerUser,
          renderedMessage: msg,
          targetPhone: installerUser.phone || ''
        });
      }
    } finally {
      assignInFlightRef.current = false;
      setIsSubmittingAssign(false);
    }
  };

  // Bulk Assign Confirmation Execution (Leader / Superadmin)
  const executeBulkAssignModal = async (
    overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string },
    overrideTicketIds?: string[]
  ) => {
    if (!canAssignOrReassign) {
      toast.error('Hanya akun dengan peran Leader atau Superadmin yang berwenang melakukan bulk assign teknisi.', 'Akses Ditolak');
      return;
    }
    if (assignInFlightRef.current || isSubmittingAssign) return;

    const normStr = (v?: string | null) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const summaryForModal = technicianSummaries.find(
      s =>
        (bulkTargetInstallerId ? s.installer.id === bulkTargetInstallerId : false) ||
        normStr(s.installer.name) === normStr(bulkTargetInstaller) ||
        normStr(s.installer.username) === normStr(bulkTargetInstaller)
    );

    const validation = validateBulkAssignSelection({
      selectedIds: overrideTicketIds || selectedTicketIds,
      allTickets: allAvailableScopedTickets,
      users,
      leader: currentUser,
      installerName: bulkTargetInstaller,
      installerId: bulkTargetInstallerId || summaryForModal?.installer.id,
      quotaInfo:
        !isLeaderQuotaUnavailable && summaryForModal
          ? {
              enforceStrictLimit: quotaSettings.enforceStrictLimit,
              assignedCount: summaryForModal.assignedCount,
              maxLimit: summaryForModal.maxLimit
            }
          : undefined
    });

    if (!validation.valid || !validation.installer) {
      const errMsg = validation.error || 'Validasi bulk assign gagal.';
      if (validation.code === 'NO_WO_SELECTED' || validation.code === 'NO_INSTALLER_SELECTED') {
        toast.warning(errMsg, 'Validasi Gagal');
        triggerNotice('warning', errMsg);
      } else {
        toast.error(errMsg, 'Validasi Gagal');
        triggerNotice('error', errMsg);
      }
      return;
    }

    const targetInst = validation.installer;
    const targetIdsSnapshot = validation.eligibleTickets.map(t => t.id);

    assignInFlightRef.current = true;
    setIsSubmittingAssign(true);
    try {
      const res = await withFloatingLoading('leader_bulk_assign', `Menugaskan ${targetIdsSnapshot.length} WO...`, () =>
        bulkAssignPersonnel(
          targetIdsSnapshot,
          currentUser.name,
          targetInst.name,
          bulkSlotTime || undefined,
          undefined,
          targetInst.id,
          overrideOpts
        )
      );
      if (!res.success) {
        if ((res.count || 0) > 0) {
          const failedIdSet = new Set((res.failed || []).map(f => String(f.id || '')));
          const succeededIdSet = new Set((res.workOrders || []).map(w => String(w.id || '')));
          setSelectedTicketIds(prev =>
            prev.filter(id => failedIdSet.has(id) || (failedIdSet.size === 0 && !succeededIdSet.has(id)))
          );
          void reloadAssignmentFeed();
        }
        const leaveConflict = extractInstallerLeaveConflict(res, {
          installerId: targetInst.id,
          installerName: targetInst.name,
          scheduleDate: scheduleDate,
          workOrderId: targetIdsSnapshot[0],
          woNumber: validation.eligibleTickets[0]?.woNumber
        });
        if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
          const leaveFailedIds = (res.failed || [])
            .filter(f => f.code === 'INSTALLER_ON_LEAVE' && f.id)
            .map(f => String(f.id));
          const retryIds = (res.count || 0) > 0 && leaveFailedIds.length > 0 ? leaveFailedIds : targetIdsSnapshot;
          setLeaveConflictModal({
            isOpen: true,
            conflict: leaveConflict.conflict,
            errorMessage: leaveConflict.errorMessage,
            isSubmitting: false,
            retryAction: async overrideReason => {
              await executeBulkAssignModal(
                { leaveOverride: true, leaveOverrideReason: overrideReason },
                retryIds
              );
            }
          });
          return;
        }
        if ((res.count || 0) > 0) {
          triggerNotice(
            'warning',
            `Penugasan sebagian selesai: ${res.count} WO berhasil, ${res.failedCount || res.failed?.length || 0} gagal. ${res.error || ''}`.trim()
          );
        } else {
          triggerNotice('error', res.error || 'Penugasan massal gagal disimpan ke server.');
        }
        return;
      }

      if (res.workOrders && res.workOrders.length > 0) {
        const updatedMap = new Map(res.workOrders.map(w => [w.id, w]));
        setSearchedRangeTickets(prev =>
          prev ? prev.map(item => (updatedMap.has(item.id) ? { ...item, ...updatedMap.get(item.id)! } : item)) : prev
        );
      }
      triggerNotice('success', `Berhasil menugaskan ${res.count} Work Order ke teknisi ${targetInst.name}.`);
      setSelectedTicketIds([]);
      setBulkTargetInstaller('');
      setBulkTargetInstallerId('');
      setIsBulkAssignModalOpen(false);
      void reloadAssignmentFeed();

      if (targetIdsSnapshot.length === 1) {
        const t = res.workOrders?.[0] || allAvailableScopedTickets.find(item => item.id === targetIdsSnapshot[0]);
        if (t) {
          const msg = buildInstallerAssignmentMessage(t, targetInst);
          setAssignmentNoticeModal({
            ticket: t,
            installer: targetInst,
            renderedMessage: msg,
            targetPhone: targetInst.phone || ''
          });
        }
      }
    } finally {
      assignInFlightRef.current = false;
      setIsSubmittingAssign(false);
    }
  };

  const handleExecuteBulkAssignModal = async () => {
    await executeBulkAssignModal();
  };

  // Inline Matrix Bulk Quick Assign ("Tugaskan" button in TableSelectionToolbar)
  const executeBulkQuickAssign = async (
    overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string },
    overrideTicketIds?: string[]
  ) => {
    if (!canAssignOrReassign) {
      const errMsg = 'Akses Ditolak: Hanya Leader atau Superadmin yang berwenang menugaskan WO.';
      toast.error(errMsg, 'Akses Ditolak');
      triggerNotice('error', errMsg);
      return;
    }
    if (assignInFlightRef.current || isSubmittingAssign) return;

    const normStr = (v?: string | null) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const tech = technicianSummaries.find(
      s =>
        (bulkQuickInstallerId ? s.installer.id === bulkQuickInstallerId : false) ||
        normStr(s.installer.name) === normStr(bulkQuickInstaller) ||
        normStr(s.installer.username) === normStr(bulkQuickInstaller) ||
        s.installer.id === bulkQuickInstaller
    );

    const validation = validateBulkAssignSelection({
      selectedIds: overrideTicketIds || selectedTicketIds,
      allTickets: allAvailableScopedTickets,
      users,
      leader: currentUser,
      installerName: bulkQuickInstaller,
      installerId: bulkQuickInstallerId || tech?.installer.id,
      quotaInfo:
        !isLeaderQuotaUnavailable && tech
          ? {
              enforceStrictLimit: quotaSettings.enforceStrictLimit,
              assignedCount: tech.assignedCount,
              maxLimit: tech.maxLimit
            }
          : undefined
    });

    if (!validation.valid || !validation.installer) {
      const errMsg = validation.error || 'Validasi penugasan gagal.';
      if (validation.code === 'NO_WO_SELECTED' || validation.code === 'NO_INSTALLER_SELECTED') {
        toast.warning(errMsg, validation.code === 'NO_WO_SELECTED' ? 'Pilih Work Order' : 'Pilih Teknisi');
        triggerNotice('warning', errMsg);
      } else {
        toast.error(errMsg, 'Penugasan Ditolak');
        triggerNotice('error', errMsg);
      }
      return;
    }

    const targetInst = validation.installer;
    const targetIdsSnapshot = validation.eligibleTickets.map(t => t.id);

    assignInFlightRef.current = true;
    setIsSubmittingAssign(true);
    try {
      const res = await withFloatingLoading(
        'leader_quick_assign',
        `Menugaskan ${targetIdsSnapshot.length} WO ke ${targetInst.name}...`,
        () =>
          bulkAssignPersonnel(
            targetIdsSnapshot,
            currentUser.name,
            targetInst.name,
            undefined,
            undefined,
            targetInst.id,
            overrideOpts
          )
      );
      if (!res.success) {
        if ((res.count || 0) > 0) {
          const failedIdSet = new Set((res.failed || []).map(f => String(f.id || '')));
          const succeededIdSet = new Set((res.workOrders || []).map(w => String(w.id || '')));
          setSelectedTicketIds(prev =>
            prev.filter(id => failedIdSet.has(id) || (failedIdSet.size === 0 && !succeededIdSet.has(id)))
          );
          void reloadAssignmentFeed();
        }
        const leaveConflict = extractInstallerLeaveConflict(res, {
          installerId: targetInst.id,
          installerName: targetInst.name,
          scheduleDate: scheduleDate,
          workOrderId: targetIdsSnapshot[0],
          woNumber: validation.eligibleTickets[0]?.woNumber
        });
        if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
          const leaveFailedIds = (res.failed || [])
            .filter(f => f.code === 'INSTALLER_ON_LEAVE' && f.id)
            .map(f => String(f.id));
          const retryIds = (res.count || 0) > 0 && leaveFailedIds.length > 0 ? leaveFailedIds : targetIdsSnapshot;
          setLeaveConflictModal({
            isOpen: true,
            conflict: leaveConflict.conflict,
            errorMessage: leaveConflict.errorMessage,
            isSubmitting: false,
            retryAction: async overrideReason => {
              await executeBulkQuickAssign(
                { leaveOverride: true, leaveOverrideReason: overrideReason },
                retryIds
              );
            }
          });
          return;
        }
        if ((res.count || 0) > 0) {
          triggerNotice(
            'warning',
            `Penugasan sebagian selesai: ${res.count} WO berhasil, ${res.failedCount || res.failed?.length || 0} gagal. ${res.error || ''}`.trim()
          );
        } else {
          triggerNotice('error', res.error || 'Penugasan massal gagal disimpan ke server.');
        }
        return;
      }
      if (res.workOrders && res.workOrders.length > 0) {
        const updatedMap = new Map(res.workOrders.map(w => [w.id, w]));
        setSearchedRangeTickets(prev =>
          prev ? prev.map(item => (updatedMap.has(item.id) ? { ...item, ...updatedMap.get(item.id)! } : item)) : prev
        );
      }
      setSelectedTicketIds([]);
      setBulkQuickInstaller('');
      setBulkQuickInstallerId('');
      void reloadAssignmentFeed();
      triggerNotice('success', `Berhasil menugaskan ${res.count} Work Order ke ${targetInst.name}.`);
    } finally {
      assignInFlightRef.current = false;
      setIsSubmittingAssign(false);
    }
  };

  const handleExecuteBulkQuickAssign = async () => {
    await executeBulkQuickAssign();
  };

  // Direct Assign from Right Sidebar Technician Card
  const executeDirectBulkAssign = async (
    installer: User,
    ticketIds: string[],
    overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ) => {
    if (!canAssignOrReassign || assignInFlightRef.current || isSubmittingAssign) return;
    assignInFlightRef.current = true;
    setIsSubmittingAssign(true);
    try {
      const res = await withFloatingLoading(`leader_direct_assign_${installer.id}`, `Menugaskan WO ke ${installer.name}...`, () =>
        bulkAssignPersonnel(
          ticketIds,
          currentUser.name,
          installer.name,
          undefined,
          undefined,
          installer.id,
          overrideOpts
        )
      );
      if (!res.success) {
        const leaveConflict = extractInstallerLeaveConflict(res, {
          installerId: installer.id,
          installerName: installer.name,
          scheduleDate: scheduleDate,
          workOrderId: ticketIds[0]
        });
        if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
          const leaveFailedIds = (res.failed || [])
            .filter(f => f.code === 'INSTALLER_ON_LEAVE' && f.id)
            .map(f => String(f.id));
          const retryIds = (res.count || 0) > 0 && leaveFailedIds.length > 0 ? leaveFailedIds : ticketIds;
          setLeaveConflictModal({
            isOpen: true,
            conflict: leaveConflict.conflict,
            errorMessage: leaveConflict.errorMessage,
            isSubmitting: false,
            retryAction: async overrideReason => {
              await executeDirectBulkAssign(installer, retryIds, {
                leaveOverride: true,
                leaveOverrideReason: overrideReason
              });
            }
          });
          return;
        }
        triggerNotice('error', res.error || `Gagal menugaskan WO ke ${installer.name}.`);
        return;
      }
      if (res.workOrders && res.workOrders.length > 0) {
        const updatedMap = new Map(res.workOrders.map(w => [w.id, w]));
        setSearchedRangeTickets(prev =>
          prev ? prev.map(item => (updatedMap.has(item.id) ? { ...item, ...updatedMap.get(item.id)! } : item)) : prev
        );
      }
      setSelectedTicketIds([]);
      triggerNotice('success', `${res.count} WO terpilih berhasil ditugaskan langsung ke ${installer.name}.`);
    } finally {
      assignInFlightRef.current = false;
      setIsSubmittingAssign(false);
    }
  };

  const handleDirectAssignToTechnician = async (installer: User) => {
    if (!canAssignOrReassign || assignInFlightRef.current || isSubmittingAssign) return;
    if (selectedTicketIds.length > 0) {
      await executeDirectBulkAssign(installer, selectedTicketIds);
      return;
    }
    const firstUnassigned =
      filteredTickets.find(t => !isTicketAssigned(t)) ||
      assignDateScopedTickets.find(t => !isTicketAssigned(t));
    if (!firstUnassigned) {
      toast.info('Tidak ada WO Unassigned yang tersedia untuk ditugaskan saat ini.', 'Semua Terjadwal');
      return;
    }
    await handleAssignTicket(firstUnassigned, installer.name, firstUnassigned.slotTime, false, installer.id);
  };

  // Bulk Reassign Execution via POST /api/tickets/bulk-reassign
  const executeBulkReassign = async (
    payload: {
      ticketIds: string[];
      targetInstaller: User;
      reason: string;
    },
    overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ) => {
    if (!canAssignOrReassign || bulkReassignInFlightRef.current || isSubmittingBulkReassign) return;
    bulkReassignInFlightRef.current = true;
    setIsSubmittingBulkReassign(true);
    try {
      const res = await withFloatingLoading('leader_bulk_reassign', `Mengalihkan ${payload.ticketIds.length} WO...`, () =>
        executeBulkReassignApi({
          ticketIds: payload.ticketIds,
          newInstallerName: payload.targetInstaller.name,
          newInstallerId: payload.targetInstaller.id,
          reason: payload.reason,
          leaveOverride: overrideOpts?.leaveOverride,
          leaveOverrideReason: overrideOpts?.leaveOverrideReason
        })
      );

      if (!res.success) {
        if (res.partialSuccess || ((res.count || 0) > 0 && (res.failed?.length || 0) > 0)) {
          await Promise.all([refreshActiveTickets(), reloadAssignmentFeed()]);
        }
        const leaveConflict = extractInstallerLeaveConflict(res, {
          installerId: payload.targetInstaller.id,
          installerName: payload.targetInstaller.name,
          scheduleDate: scheduleDate,
          workOrderId: payload.ticketIds[0]
        });
        if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
          const leaveFailedIds = (res.failed || [])
            .filter(f => f.code === 'INSTALLER_ON_LEAVE' && f.id)
            .map(f => String(f.id));
          const retryIds = (res.count || 0) > 0 && leaveFailedIds.length > 0 ? leaveFailedIds : payload.ticketIds;
          setLeaveConflictModal({
            isOpen: true,
            conflict: leaveConflict.conflict,
            errorMessage: leaveConflict.errorMessage,
            isSubmitting: false,
            retryAction: async overrideReason => {
              await executeBulkReassign(
                { ...payload, ticketIds: retryIds },
                { leaveOverride: true, leaveOverrideReason: overrideReason }
              );
            }
          });
          return;
        }
        if (res.partialSuccess || ((res.count || 0) > 0 && (res.failed?.length || 0) > 0)) {
          const failedSummary = (res.failed || [])
            .slice(0, 3)
            .map(f => `${f.id}: ${f.error}`)
            .join('; ');
          const partialMsg =
            res.message ||
            `Sebagian Bulk Reassign selesai: ${res.count || 0} berhasil, ${res.failedCount || res.failed?.length || 0} gagal.${failedSummary ? ` (${failedSummary})` : ''}`;
          triggerNotice('warning', partialMsg);
          toast.warning(partialMsg, 'Bulk Reassign Selesai Sebagian');
          return;
        }
        toast.error(res.error || 'Gagal menjalankan Bulk Reassign.', 'Bulk Reassign Gagal');
        return;
      }

      setIsBulkReassignModalOpen(false);
      setSelectedTicketIds([]);
      await Promise.all([refreshActiveTickets(), reloadAssignmentFeed()]);
      triggerNotice('success', res.message || `Berhasil mereassign ${res.count} WO ke ${payload.targetInstaller.name}.`);
      toast.success(res.message || `Berhasil mereassign ${res.count} WO ke ${payload.targetInstaller.name}.`, 'Bulk Reassign Sukses');
    } finally {
      bulkReassignInFlightRef.current = false;
      setIsSubmittingBulkReassign(false);
    }
  };

  const handleExecuteBulkReassignModal = async (payload: {
    ticketIds: string[];
    targetInstaller: User;
    reason: string;
  }) => {
    await executeBulkReassign(payload);
  };

  // Export handlers (Copy, CSV, Excel, Print)
  const handleExportCopy = () => {
    if (sortedTickets.length === 0) return;
    const headers = ['WO Number', 'Tanggal', 'Customer ID', 'Customer Name', 'Phone', 'Slot', 'Cluster', 'Street', 'Teknisi', 'Status'];
    const rows = sortedTickets.map(t => [
      t.woNumber,
      getTicketAppointmentDate(t) || t.appointmentDate || t.date || '-',
      t.idCustomer,
      t.customerName,
      t.customerPhone,
      t.slotTime,
      t.clusterName || '-',
      t.streetName || '-',
      t.installerName || 'Unassigned',
      t.statusWOInstaller
    ]);
    const tsv = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
    navigator.clipboard.writeText(tsv);
    toast.success(`${sortedTickets.length} baris data berhasil disalin ke clipboard (TSV format).`, 'Data Disalin');
  };

  const handleExportCSV = () => {
    if (sortedTickets.length === 0) return;
    const worksheet = XLSX.utils.json_to_sheet(
      sortedTickets.map(t => {
        const woDate = getTicketAppointmentDate(t) || t.appointmentDate || t.date || '';
        return {
          'WO Number': t.woNumber,
          'Tanggal WO': woDate,
          'Appointment Date': woDate,
          'Customer ID': t.idCustomer,
          'Customer Name': t.customerName,
          'Customer Phone': t.customerPhone,
          'Area': t.area,
          'Cluster Name': t.clusterName || '',
          'Street Name': t.streetName || '',
          'Slot Time': t.slotTime,
          'Ticket Category': t.ticketCategory,
          'Teknisi': t.installerName || 'Unassigned',
          'Status Installer': t.statusWOInstaller,
          'Status Agent': t.statusWOAgent
        };
      })
    );
    const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `assign_data_wo_${leaderContractor.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Berkas CSV berhasil diunduh.', 'Ekspor CSV');
  };

  const handleExportExcel = () => {
    if (sortedTickets.length === 0) return;
    const worksheet = XLSX.utils.json_to_sheet(
      sortedTickets.map(t => {
        const woDate = getTicketAppointmentDate(t) || t.appointmentDate || t.date || '';
        return {
          'WO Number': t.woNumber,
          'Tanggal WO': woDate,
          'Appointment Date': woDate,
          'Customer ID': t.idCustomer,
          'Customer Name': t.customerName,
          'Customer Phone': t.customerPhone,
          'Area': t.area,
          'Cluster Name': t.clusterName || '',
          'Street Name': t.streetName || '',
          'Slot Time': t.slotTime,
          'Ticket Category': t.ticketCategory,
          'Teknisi': t.installerName || 'Unassigned',
          'Status Installer': t.statusWOInstaller,
          'Status Agent': t.statusWOAgent,
          'Remarks': t.remarksWOInstaller || ''
        };
      })
    );
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Assign WO Data');
    XLSX.writeFile(
      workbook,
      `Assign_Data_WO_${leaderContractor.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
    toast.success('Berkas Excel (.xlsx) berhasil diunduh.', 'Ekspor Excel');
  };

  const handlePrint = () => {
    window.print();
  };

  const visibleColumns = useMemo(() => tableColumns.filter(c => c.visible), [tableColumns]);

  const renderHeaderCell = (col: ColumnConfig) => {
    const sortDirFor = (key: string) => (sortState.column === key ? sortState.direction : null);
    switch (col.id) {
      case 'checkbox':
        return (
          <th key={col.id} className="py-2.5 px-3 text-center w-8">
            <input
              type="checkbox"
              aria-label="Pilih semua WO di halaman ini"
              checked={isAllPageSelected}
              onChange={handleSelectAll}
              className="w-4 h-4 accent-[var(--theme-primary-deep)] rounded border-[#CBD5E1] dark:border-[#4b386b] cursor-pointer"
            />
          </th>
        );
      case 'woNumber':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[135px]">
            <HeaderSearchPopover
              label="WO Number"
              value={colFilters.woNumber}
              onChange={val => {
                setColFilters(prev => ({ ...prev, woNumber: val }));
                setCurrentPage(1);
              }}
              placeholder="Cari WO Number..."
              sortActive={sortState.column === 'woNumber'}
              sortDir={sortDirFor('woNumber')}
              onCycleSort={() => handleSort('woNumber')}
            />
          </th>
        );
      case 'date':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[125px]">
            <HeaderDateSortFilterPopover
              label="Tanggal WO"
              sortActive={sortState.column === 'date'}
              sortDir={sortDirFor('date')}
              onCycleSort={() => handleSort('date')}
              exactDate={exactAppointmentDate}
              dateFrom={dateFrom}
              dateTo={dateTo}
              onChangeDates={({ exactDate, dateFrom: df, dateTo: dt }) => {
                setExactAppointmentDate(exactDate);
                setDateFrom(df);
                setDateTo(dt);
                setCurrentPage(1);
              }}
            />
          </th>
        );
      case 'idCustomer':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[115px]">
            <HeaderSearchPopover
              label="Customer ID"
              value={colFilters.idCustomer}
              onChange={val => {
                setColFilters(prev => ({ ...prev, idCustomer: val }));
                setCurrentPage(1);
              }}
              placeholder="Cari ID Pelanggan..."
              sortActive={sortState.column === 'idCustomer'}
              sortDir={sortDirFor('idCustomer')}
              onCycleSort={() => handleSort('idCustomer')}
            />
          </th>
        );
      case 'customerName':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[155px]">
            <HeaderSearchPopover
              label="Nama Pelanggan"
              value={colFilters.customerName}
              onChange={val => {
                setColFilters(prev => ({ ...prev, customerName: val }));
                setCurrentPage(1);
              }}
              placeholder="Cari Nama Pelanggan..."
              sortActive={sortState.column === 'customerName'}
              sortDir={sortDirFor('customerName')}
              onCycleSort={() => handleSort('customerName')}
            />
          </th>
        );
      case 'customerPhone':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[125px]">
            <HeaderSearchPopover
              label="Kontak"
              value={colFilters.customerPhone}
              onChange={val => {
                setColFilters(prev => ({ ...prev, customerPhone: val }));
                setCurrentPage(1);
              }}
              placeholder="Cari No HP..."
              sortActive={sortState.column === 'customerPhone'}
              sortDir={sortDirFor('customerPhone')}
              onCycleSort={() => handleSort('customerPhone')}
            />
          </th>
        );
      case 'area':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[115px]">
            <HeaderCategoryDropdown
              label="Area"
              value={areaFilter}
              defaultValue="ALL"
              allLabel="Semua Area"
              options={[
                { value: 'ALL', label: 'Semua Area' },
                ...scopedAreaOptions.map(a => ({ value: a, label: a }))
              ]}
              onChange={val => {
                setAreaFilter(val);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'area'}
              sortDir={sortDirFor('area')}
              onCycleSort={() => handleSort('area')}
            />
          </th>
        );
      case 'clusterName':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[155px]">
            <HeaderCategoryDropdown
              label="Cluster"
              value={clusterFilter}
              defaultValue="ALL"
              allLabel="Semua Cluster"
              options={[
                { value: 'ALL', label: 'Semua Cluster' },
                ...clusterOptions.map(c => ({ value: c, label: c }))
              ]}
              onChange={val => {
                setClusterFilter(val);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'clusterName'}
              sortDir={sortDirFor('clusterName')}
              onCycleSort={() => handleSort('clusterName')}
            />
          </th>
        );
      case 'streetName':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[180px]">
            <HeaderSearchPopover
              label="Alamat / Street Name"
              value={colFilters.streetName}
              onChange={val => {
                setColFilters(prev => ({ ...prev, streetName: val }));
                setCurrentPage(1);
              }}
              placeholder="Cari Alamat / Jalan..."
              sortActive={sortState.column === 'streetName'}
              sortDir={sortDirFor('streetName')}
              onCycleSort={() => handleSort('streetName')}
            />
          </th>
        );
      case 'appointmentDate':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[135px]">
            <HeaderDateSortFilterPopover
              label="Appointment"
              sortActive={sortState.column === 'appointmentDate'}
              sortDir={sortDirFor('appointmentDate')}
              onCycleSort={() => handleSort('appointmentDate')}
              exactDate={exactAppointmentDate}
              dateFrom={dateFrom}
              dateTo={dateTo}
              onChangeDates={({ exactDate, dateFrom: df, dateTo: dt }) => {
                setExactAppointmentDate(exactDate);
                setDateFrom(df);
                setDateTo(dt);
                setCurrentPage(1);
              }}
            />
          </th>
        );
      case 'slotTime':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[125px] whitespace-nowrap">
            <HeaderCategoryDropdown
              label="Slot Time"
              value={slotFilter}
              defaultValue="ALL"
              allLabel="Semua Slot"
              options={[
                { value: 'ALL', label: 'Semua Slot' },
                { value: '1', label: 'Slot 1 (09:00 - 11:00)' },
                { value: '2', label: 'Slot 2 (11:00 - 13:00)' },
                { value: '3', label: 'Slot 3 (13:00 - 15:00)' },
                { value: '4', label: 'Slot 4 (15:00 - 17:00)' }
              ]}
              onChange={val => {
                setSlotFilter(val);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'slotTime'}
              sortDir={sortDirFor('slotTime')}
              onCycleSort={() => handleSort('slotTime')}
            />
          </th>
        );
      case 'contractor':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[135px]">
            <HeaderCategoryDropdown
              label="Kontraktor"
              value={contractorFilter}
              defaultValue="ALL"
              allLabel="Semua Kontraktor"
              options={[
                { value: 'ALL', label: 'Semua Kontraktor' },
                ...scopedContractorOptions.map(c => ({ value: c, label: c }))
              ]}
              onChange={val => {
                setContractorFilter(val);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'contractor'}
              sortDir={sortDirFor('contractor')}
              onCycleSort={() => handleSort('contractor')}
            />
          </th>
        );
      case 'installer':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[170px]">
            <HeaderCategoryDropdown
              label="Teknisi / Installer"
              value={selectedInstallerFilter}
              defaultValue="ALL"
              allLabel="Semua Teknisi"
              options={[
                { value: 'ALL', label: 'Semua Teknisi' },
                ...myInstallers.map(u => ({ value: u.name, label: u.name }))
              ]}
              onChange={val => {
                setSelectedInstallerFilter(val);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'installer'}
              sortDir={sortDirFor('installer')}
              onCycleSort={() => handleSort('installer')}
            />
          </th>
        );
      case 'status':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[135px]">
            <HeaderCategoryDropdown
              label="Status WO"
              value={statusFilter}
              defaultValue="all"
              allLabel="Semua Status"
              options={[
                { value: 'all', label: 'Semua Status' },
                { value: 'unassigned', label: 'Unassigned' },
                { value: 'assigned', label: 'Assigned' },
                { value: 'waiting', label: 'Menunggu' },
                { value: 'in_progress', label: 'In Progress' },
                { value: 'completed', label: 'Selesai' },
                { value: 'pending', label: 'Pending' },
                { value: 'problem', label: 'Kendala' }
              ]}
              onChange={val => {
                setStatusFilter(val as LeaderStatusFilter);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'status'}
              sortDir={sortDirFor('status')}
              onCycleSort={() => handleSort('status')}
            />
          </th>
        );
      case 'workStatus':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[125px] text-center">
            <HeaderCategoryDropdown
              label="Status Kerja"
              value={workStatusFilter}
              defaultValue="ALL"
              allLabel="Semua Status Kerja"
              options={[
                { value: 'ALL', label: 'Semua Status Kerja' },
                ...workStatusOptions.map(ws => ({ value: ws, label: ws }))
              ]}
              onChange={val => {
                setWorkStatusFilter(val);
                setCurrentPage(1);
              }}
              sortActive={sortState.column === 'workStatus'}
              sortDir={sortDirFor('workStatus')}
              onCycleSort={() => handleSort('workStatus')}
            />
          </th>
        );
      case 'checkInAt':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[120px]">
            <HeaderSortButton
              label="Check-in"
              sortActive={sortState.column === 'checkInAt'}
              sortDir={sortDirFor('checkInAt')}
              onCycleSort={() => handleSort('checkInAt')}
            />
          </th>
        );
      case 'checkOutAt':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[120px]">
            <HeaderSortButton
              label="Check-out"
              sortActive={sortState.column === 'checkOutAt'}
              sortDir={sortDirFor('checkOutAt')}
              onCycleSort={() => handleSort('checkOutAt')}
            />
          </th>
        );
      case 'workDuration':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[110px]">
            <HeaderSortButton
              label="Durasi Kerja"
              sortActive={sortState.column === 'workDuration'}
              sortDir={sortDirFor('workDuration')}
              onCycleSort={() => handleSort('workDuration')}
            />
          </th>
        );
      case 'progress':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[130px]">
            <HeaderSortButton
              label="Progress"
              sortActive={sortState.column === 'progress'}
              sortDir={sortDirFor('progress')}
              onCycleSort={() => handleSort('progress')}
            />
          </th>
        );
      case 'lastUpdate':
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[120px]">
            <HeaderSortButton
              label="Update"
              sortActive={sortState.column === 'lastUpdate'}
              sortDir={sortDirFor('lastUpdate')}
              onCycleSort={() => handleSort('lastUpdate')}
            />
          </th>
        );
      case 'action':
        return (
          <th key={col.id} className="py-2.5 px-3 text-center min-w-[84px]">
            ACTION
          </th>
        );
      default:
        return (
          <th key={col.id} className="py-2.5 px-3 min-w-[100px]">
            {col.label}
          </th>
        );
    }
  };

  const renderBodyCell = (
    col: ColumnConfig,
    t: Ticket,
    isSelected: boolean,
    isExpanded: boolean,
    label: string,
    progressPercent: number
  ) => {
    switch (col.id) {
      case 'checkbox':
        return (
          <td key={col.id} className="py-2.5 px-3 text-center">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => handleToggleSelectTicket(t.id)}
              className="w-4 h-4 accent-[var(--theme-primary-deep)] rounded border-[#CBD5E1] dark:border-[#4b386b] cursor-pointer"
            />
          </td>
        );
      case 'woNumber':
        return (
          <td key={col.id} className="py-2.5 px-3 font-mono font-semibold">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => toggleRowExpansion(t.id)}
                className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                title="Buka / Tutup Rincian Alamat & Teknis"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
              <span
                onClick={() => onSelectTicket(t)}
                className="text-[var(--theme-primary-deep)] dark:text-[#dab9ff] hover:underline cursor-pointer"
              >
                {t.woNumber}
              </span>
            </div>
          </td>
        );
      case 'date': {
        const woDate = getTicketAppointmentDate(t) || parseAppointmentDate(t.date).date;
        const isToday = Boolean(woDate && isTodayInJakarta(woDate, todayWIB));
        const displayDate = woDate ? formatAppointmentDateShortDisplay(woDate) : (t.date || '-');
        return (
          <td key={col.id} className="py-2.5 px-3 whitespace-nowrap">
            <div className="inline-flex items-center gap-1.5">
              <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                {displayDate}
              </span>
              {isToday && (
                <span
                  data-testid="assign-wo-today-badge"
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-emerald-700/70 leading-none shrink-0"
                >
                  HARI INI
                </span>
              )}
            </div>
          </td>
        );
      }
      case 'idCustomer':
        return (
          <td key={col.id} className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
            {t.idCustomer}
          </td>
        );
      case 'customerName':
        return (
          <td key={col.id} className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">
            {t.customerName}
          </td>
        );
      case 'customerPhone':
        return (
          <td key={col.id} className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
            {t.customerPhone}
          </td>
        );
      case 'area':
        return (
          <td key={col.id} className="py-2.5 px-3">
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10.5px] font-semibold bg-[var(--theme-secondary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-purple-300 border border-[var(--theme-primary-border)] dark:border-purple-800">
              {t.area || '-'}
            </span>
          </td>
        );
      case 'clusterName':
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[155px]">
            {t.clusterName ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold leading-snug bg-[var(--theme-primary-soft)]/85 text-[var(--theme-primary-deep)] dark:bg-[#2E1B59] dark:text-[#E9D5FF] border border-[var(--theme-primary-border)]/80 dark:border-[#5B35B1]/60">
                {t.clusterName}
              </span>
            ) : (
              <span className="text-slate-400 dark:text-slate-500">-</span>
            )}
          </td>
        );
      case 'streetName':
        return (
          <td key={col.id} className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-xs">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openCustomerAddressInGoogleMaps(t);
              }}
              className="flex items-center gap-1.5 text-left text-slate-700 dark:text-slate-200 hover:text-[var(--theme-primary-deep)] dark:hover:text-purple-300 transition-colors group cursor-pointer max-w-full"
              title="Klik untuk membuka lokasi di Google Maps"
            >
              <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-purple-400 shrink-0 group-hover:scale-110 transition-transform" />
              <span className="truncate group-hover:underline">{t.streetName || t.clusterName || '-'}</span>
            </button>
          </td>
        );
      case 'appointmentDate': {
        const woDate = getTicketAppointmentDate(t) || parseAppointmentDate(t.appointmentDate).date;
        const isToday = Boolean(woDate && isTodayInJakarta(woDate, todayWIB));
        const hasDateColVisible = visibleColumns.some(c => c.id === 'date');
        return (
          <td key={col.id} className="py-2.5 px-3 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
            <div className="inline-flex items-center gap-1.5">
              <span>{woDate ? formatAppointmentDateShortDisplay(woDate) : (t.appointmentDate || '-')}</span>
              {!hasDateColVisible && isToday && (
                <span
                  data-testid="assign-wo-today-badge"
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-emerald-700/70 leading-none shrink-0"
                >
                  HARI INI
                </span>
              )}
            </div>
          </td>
        );
      }
      case 'slotTime':
        return (
          <td key={col.id} className="py-2.5 px-3 font-medium whitespace-nowrap text-slate-800 dark:text-slate-200">
            {t.slotTime}
          </td>
        );
      case 'contractor':
        return (
          <td key={col.id} className="py-2.5 px-3 text-slate-500">
            {t.contactorName || t.contractorName || '-'}
          </td>
        );
      case 'installer': {
        const alreadyAssigned = isTicketAssigned(t);
        const isFinalized =
          Boolean(t.isDeleted || t.isArchived) ||
          t.statusWOInstaller === 'Completed' ||
          t.statusWOInstaller === 'Installed' ||
          t.statusWOAgent === 'Closed';
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[205px]">
            <SearchableInstallerSelect
              value={alreadyAssigned ? t.installerName || '' : ''}
              disabled={!canAssignOrReassign || isSubmittingAssign || isFinalized}
              isLoading={isDataLoading}
              compact
              allowEmptyOption
              emptyOptionLabel={alreadyAssigned ? 'Ganti Teknisi...' : 'Pilih Teknisi...'}
              placeholder={alreadyAssigned ? 'Ganti Teknisi...' : 'Pilih Teknisi...'}
              searchPlaceholder="Cari nama / username..."
              ariaLabel={`Pilih teknisi untuk ${t.woNumber}`}
              title={
                !canAssignOrReassign
                  ? 'Hanya Leader atau Superadmin yang berwenang melakukan assign teknisi'
                  : isFinalized
                  ? 'WO yang sudah selesai/ditutup tidak dapat diubah penugasannya'
                  : alreadyAssigned
                  ? 'Ganti teknisi melalui alur Reassign ber-audit'
                  : 'Pilih teknisi pelaksana'
              }
              options={myInstallers.map<SearchableInstallerOption>(inst => {
                const targetDate = t.appointmentDate || scheduleDate;
                const currentCount = getInstallerWOCountForDate(inst.name, targetDate);
                const maxLimit = getMaxQuotaForInstaller(inst.name);
                return {
                  id: inst.id,
                  name: inst.name,
                  username: inst.username,
                  assignedCount: currentCount,
                  maxLimit,
                  isFull: currentCount >= maxLimit,
                  area: inst.area
                };
              })}
              onChange={(val, opt) => {
                if (!canAssignOrReassign || isFinalized || !val || val === t.installerName) return;
                if (alreadyAssigned) {
                  handleOpenReassignModal(t);
                  return;
                }
                void handleAssignTicket(t, val, t.slotTime, false, opt?.id);
              }}
              triggerClassName={`w-full px-2 py-1 min-h-[32px] text-xs rounded-lg border font-medium ${
                !canAssignOrReassign || isFinalized ? 'opacity-70 cursor-not-allowed ' : ''
              }${
                alreadyAssigned
                  ? 'bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white border-[var(--theme-border)] dark:border-[#4b386b]'
                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800 font-bold'
              }`}
              testId={`table-assign-select-${t.woNumber || t.id}`}
            />
          </td>
        );
      }
      case 'status':
        return (
          <td key={col.id} className="py-2.5 px-3 whitespace-nowrap">
            <StatusInstallerBadge status={t.statusWOInstaller} />
          </td>
        );
      case 'workStatus': {
        const ws = getTicketWorkStatus(t);
        return (
          <td key={col.id} className="py-2.5 px-3 text-center whitespace-nowrap">
            <StatusBadge
              status={
                ws.status === 'Selesai'
                  ? 'CHECK-OUT'
                  : ws.status === 'Sedang Dikerjakan'
                  ? 'PROGRESS'
                  : 'BELUM CHECK-IN'
              }
              variant="checkin"
            />
          </td>
        );
      }
      case 'checkInAt':
        return (
          <td key={col.id} className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
            {t.checkInAt ? formatJakartaTimeOnly(t.checkInAt) : '-'}
          </td>
        );
      case 'checkOutAt':
        return (
          <td key={col.id} className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
            {t.checkOutAt ? formatJakartaTimeOnly(t.checkOutAt) : '-'}
          </td>
        );
      case 'workDuration':
        return (
          <td key={col.id} className="py-2.5 px-3 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
            {getTicketWorkStatus(t).durationFormatted}
          </td>
        );
      case 'progress':
        return (
          <td key={col.id} className="py-2.5 px-3 align-middle">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-600 dark:text-slate-400">{label}</span>
                <span className="font-mono font-bold">{progressPercent}%</span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-1.5 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    progressPercent === 100
                      ? 'bg-emerald-500'
                      : progressPercent > 50
                      ? 'bg-[var(--theme-primary)]'
                      : progressPercent > 0
                      ? 'bg-amber-500'
                      : 'bg-[#E4ECF5] dark:bg-[#35105E]'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </td>
        );
      case 'lastUpdate':
        return (
          <td key={col.id} className="py-2.5 px-3 font-mono text-[10.5px] text-slate-400 whitespace-nowrap">
            {t.updatedAt?.slice(5, 16).replace('T', ' ') || '-'}
          </td>
        );
      case 'action': {
        const items: DropdownActionItem[] = [
          {
            id: 'detail_wo',
            label: 'Buka Detail WO',
            icon: <Eye className="w-3.5 h-3.5" />,
            tone: 'primary',
            onClick: () => onSelectTicket(t)
          },
          {
            id: 'toggle_expand',
            label: isExpanded ? 'Tutup Rincian Baris' : 'Lihat Rincian Teknis & Alamat',
            icon: isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />,
            onClick: () => toggleRowExpansion(t.id)
          },
          {
            id: 'livechat',
            label: 'Buka LiveChat WO',
            icon: <MessageSquare className="w-3.5 h-3.5" />,
            onClick: () => onSelectTicket(t, 'chat')
          }
        ];

        if (canAssignOrReassign && t.installerName && t.statusWOInstaller !== 'Completed' && t.statusWOInstaller !== 'Installed' && t.statusWOAgent !== 'Closed') {
          items.push({
            id: 'reassign_wo',
            label: 'Reassign Teknisi',
            icon: <ArrowRightLeft className="w-3.5 h-3.5" />,
            tone: 'warning',
            onClick: () => handleOpenReassignModal(t)
          });
        }

        if (onOpenWhatsApp) {
          items.push({
            id: 'whatsapp',
            label: 'WhatsApp Pelanggan',
            icon: <Phone className="w-3.5 h-3.5" />,
            tone: 'success',
            onClick: () => onOpenWhatsApp(t)
          });
        }

        items.push({
          id: 'maps',
          label: 'Buka Google Maps',
          icon: <MapPin className="w-3.5 h-3.5" />,
          onClick: () => openCustomerAddressInGoogleMaps(t)
        });

        items.push({
          id: 'copy_wo',
          label: 'Salin No. WO',
          icon: <Copy className="w-3.5 h-3.5" />,
          dividerBefore: true,
          onClick: () => {
            navigator.clipboard?.writeText(t.woNumber);
            toast.info(`Nomor WO ${t.woNumber} disalin.`);
          }
        });

        return (
          <td key={col.id} className="py-2.5 px-3 text-center whitespace-nowrap">
            <ActionDropdownMenu
              actions={items}
              triggerLabel={`Aksi WO ${t.woNumber}`}
              align="right"
              size="sm"
            />
          </td>
        );
      }
      default:
        return (
          <td key={col.id} className="py-2.5 px-3">
            {String((t as any)[col.id] || '-')}
          </td>
        );
    }
  };

  const todayAppointmentDisplay = useMemo(() => {
    try {
      const [y, m, d] = String(todayWIB || '').split('-').map(Number);
      if (y && m && d) {
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'short',
          timeZone: 'UTC'
        });
      }
    } catch {}
    return todayWIB;
  }, [todayWIB]);

  const activeAssignedEligibleForReassign = useMemo(() => {
    return todayContractorTickets.filter(
      t =>
        Boolean(t.installerName) &&
        t.statusWOInstaller !== 'Completed' &&
        t.statusWOInstaller !== 'Installed' &&
        t.statusWOAgent !== 'Closed'
    );
  }, [todayContractorTickets]);

  const isStandaloneFocusedTab =
    activeTab === 'dashboard' ||
    activeTab === 'installer_mgmt' ||
    activeTab === 'progress_dashboard' ||
    activeTab === 'contractor_recap' ||
    activeTab === 'reassign_wo';

  const leaderFreshnessStatus = useMemo(
    () =>
      resolveKpiFreshnessStatus({
        kpiSummary,
        kpiError,
        isMatchedFilter: isKpiSummaryMatchedCanonical(kpiSummary, {
          dateWIB: todayWIB,
          scopeRole: currentUser.role,
          scopeUserId: currentUser.id,
          scopeContractorId: currentUser.contractorId,
          scopeContractor: leaderContractor,
          scopeArea: leaderArea
        }),
        hasLocalTickets: todayContractorTickets.length > 0
      }),
    [kpiSummary, kpiError, todayWIB, currentUser.role, currentUser.id, currentUser.contractorId, leaderContractor, leaderArea, todayContractorTickets.length]
  );

  if (isLeaderScopeMissing && activeTab !== 'dashboard') {
    return (
      <section
        data-testid="leader-portal-scope-unavailable"
        className="rounded-2xl bg-[#FFF2D9] dark:bg-amber-950/40 border border-[#F2CF95] dark:border-amber-700/70 p-6 text-center space-y-3 my-2"
      >
        <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-[#9D661F] dark:text-amber-300 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
          Konfigurasi Scope Leader Belum Tersedia
        </h2>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-amber-100/90 max-w-lg mx-auto leading-relaxed">
          Akun Leader Anda belum memiliki data Kontraktor yang sah. Sistem menahan tampilan operasional agar tidak mengambil data dari kontraktor yang keliru. Hubungi Super Admin untuk melengkapi profil Kontraktor dan Area Anda.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* ============================================================ */}
      {/* 1. LEADER CONTEXT & OPERATIONAL HEADER (STITCH DESIGN)       */}
      {/* ============================================================ */}
      {!isStandaloneFocusedTab && (
        <>
          <div className={`flex flex-col justify-between gap-3.5 ${isCompactUI ? '' : 'lg:flex-row lg:items-end'}`}>
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                  ANTREAN LAPANGAN
                </span>
                <KpiFreshnessBadge
                  status={leaderFreshnessStatus}
                  lastUpdatedAt={lastKpiUpdatedAt}
                  errorMessage={kpiError}
                  compact
                />
              </div>

              <h1
                className="text-xl sm:text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight leading-tight"
                style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
              >
                {activeTab === 'quota_settings'
                  ? isSuperAdminRole
                    ? 'Manajemen Kuota Harian'
                    : 'Kapasitas Kuota Teknisi'
                  : 'Penugasan Perintah Kerja'}
              </h1>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--theme-text-primary)] dark:text-white">
                  <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                  {displayContractor}
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                  {displayArea} ({clusterOptions.length || 1} Cluster)
                </span>
                <span>·</span>
                <span className="font-mono tabular-nums">WIB {todayAppointmentDisplay}</span>
              </div>
            </div>

            {/* Right Action Cluster: Manual Operational Tools */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!canAssignOrReassign}
                onClick={() => setIsUploadAssignModalOpen(true)}
                className="mj-btn-leader-neutral px-3 py-2 text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                <span className="hidden sm:inline">Upload Assign</span>
                <span className="sm:hidden">Upload</span>
              </button>

              {activeTab !== 'wo_assignment' && (
                <button
                  type="button"
                  disabled={!canAssignOrReassign}
                  onClick={() => setIsBulkReassignModalOpen(true)}
                  className="mj-btn-leader-neutral px-3 py-2 text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                  <span className="hidden sm:inline">Bulk Reassign</span>
                  <span className="sm:hidden">Reassign</span>
                </button>
              )}

              {isSuperAdminRole && (
                <button
                  type="button"
                  onClick={() => setIsDailyLimitModalOpen(true)}
                  className="mj-btn-leader-neutral px-3 py-2 text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Sliders className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                  <span className="hidden sm:inline">Limit Harian</span>
                  <span className="sm:hidden">Limit</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleExportExcel}
                className="mj-btn-leader-neutral px-3 py-2 text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                <span>Export</span>
              </button>
            </div>
          </div>

          {/* ============================================================ */}
          {/* 2. RESPONSIVE KPI STRIP (3 Compact Mobile / 6 Desktop)       */}
          {/* ============================================================ */}
          <div className={`grid gap-2.5 sm:gap-3 ${isCompactUI ? 'grid-cols-3' : 'grid-cols-3 lg:grid-cols-6'}`}>
            {/* Mobile Compact 1 / Desktop 2: Unassigned */}
            <div
              onClick={() => {
                setStatusFilter('unassigned');
                setActiveTab('wo_assignment');
                setCurrentPage(1);
              }}
              className="bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.04)] flex flex-col justify-between cursor-pointer hover:border-[var(--theme-primary)] transition-all"
            >
              <div className="flex items-center justify-between gap-1 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <span className="text-[10.5px] font-bold truncate">Unassigned</span>
                <AlertCircle className="w-3.5 h-3.5 text-[#d97706] shrink-0" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-1">
                <span
                  className="text-xl sm:text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  <AnimatedCount value={activeAssignUnassignedCount} isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] font-bold text-[#ba1a1a] dark:text-rose-400">WO</span>
              </div>
              <div className="mt-2 w-full h-1.5 bg-[var(--theme-primary-soft)] dark:bg-[#2C1A4E] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[var(--theme-primary)] rounded-full"
                  style={{ width: `${summaryMetrics.total > 0 ? Math.min(100, Math.round((activeAssignUnassignedCount / summaryMetrics.total) * 100)) : 0}%` }}
                />
              </div>
            </div>

            {/* Mobile Compact 2 / Desktop 4: Teknisi Ready */}
            <div
              onClick={() => setActiveTab('installer_mgmt')}
              className="bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.04)] flex flex-col justify-between cursor-pointer hover:border-[#16A36A] transition-all"
            >
              <div className="flex items-center justify-between gap-1 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <span className="text-[10.5px] font-bold truncate">Teknisi Ready</span>
                <Users2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-1">
                <span
                  className="text-xl sm:text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  <AnimatedCount value={summaryMetrics.activeInstallers} isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A79BC0] tabular-nums">
                  / <AnimatedCount value={myInstallers.length} isLoading={showLoadingPlaceholder} />
                </span>
              </div>
              <div className="mt-2 w-full h-1.5 bg-[#E4ECF5] dark:bg-[#2C1A4E] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#16A36A] rounded-full"
                  style={{ width: `${myInstallers.length > 0 ? Math.min(100, Math.round((summaryMetrics.activeInstallers / myInstallers.length) * 100)) : 0}%` }}
                />
              </div>
            </div>

            {/* Mobile Compact 3 / Desktop 6: Avg SLA */}
            <div className="bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.04)] flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <span className="text-[10.5px] font-bold truncate">Avg SLA</span>
                <Clock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-1">
                <span
                  className="text-xl sm:text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  <AnimatedCount value={avgAssignSlaMinutes} isLoading={showLoadingPlaceholder} />
                </span>
                {avgAssignSlaMinutes !== null && (
                  <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A79BC0]">mnt</span>
                )}
              </div>
              <div className="mt-2 w-full h-1.5 bg-[var(--theme-secondary-soft)] dark:bg-[#2C1A4E] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${avgAssignSlaMinutes === null || avgAssignSlaMinutes <= 30 ? 'bg-[#16A36A] dark:bg-emerald-400' : 'bg-[#d97706] dark:bg-amber-400'}`}
                  style={{ width: `${avgAssignSlaMinutes !== null && avgAssignSlaMinutes > 0 ? Math.min(100, Math.round((avgAssignSlaMinutes / 60) * 100)) : 0}%` }}
                />
              </div>
            </div>

            {/* Desktop Extra KPIs (hidden in Mobile Mode for clean 3-card density) */}
            {!isCompactUI && (
              <>
                <div
                  onClick={() => {
                    setStatusFilter('all');
                    setActiveTab('wo_assignment');
                  }}
                  className="hidden lg:flex bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.04)] flex-col justify-between cursor-pointer hover:border-[var(--theme-primary)] transition-all"
                >
                  <div className="flex items-center justify-between gap-1 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    <span className="text-[10.5px] font-bold truncate">Total WO</span>
                    <Calendar className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0" />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      <AnimatedCount value={summaryMetrics.total} isLoading={showLoadingPlaceholder} />
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--theme-text-muted)]">Hari Ini</span>
                  </div>
                  <div className="text-[10.5px] text-[var(--theme-text-muted)] mt-1 tabular-nums">{todayAppointmentDisplay}</div>
                </div>

                <div
                  onClick={() => {
                    setStatusFilter('all');
                    setActiveTab('reassign_wo');
                    setCurrentPage(1);
                  }}
                  className="hidden lg:flex bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.04)] flex-col justify-between cursor-pointer hover:border-[var(--theme-primary)] transition-all"
                >
                  <div className="flex items-center justify-between gap-1 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    <span className="text-[10.5px] font-bold truncate">Assigned</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0" />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="text-2xl font-extrabold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] tabular-nums">
                      <AnimatedCount value={summaryMetrics.assigned} isLoading={showLoadingPlaceholder} />
                    </span>
                    <span className="text-[11px] font-bold text-[#16A36A] tabular-nums">
                      <AnimatedCount value={summaryMetrics.total > 0 ? Math.round((summaryMetrics.assigned / summaryMetrics.total) * 100) : null} suffix="%" isLoading={showLoadingPlaceholder} />
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[var(--theme-text-muted)] mt-1 truncate">
                    Ke <AnimatedCount value={assignedTechnicianCount} isLoading={showLoadingPlaceholder} /> Teknisi
                  </div>
                </div>

                <div
                  onClick={isSuperAdminRole ? () => setIsDailyLimitModalOpen(true) : undefined}
                  className={`hidden lg:flex bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.04)] flex-col justify-between transition-all ${
                    isSuperAdminRole ? 'cursor-pointer hover:border-[var(--theme-primary)]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    <span className="text-[10.5px] font-bold truncate">Utilisasi Kuota</span>
                    <Gauge className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0" />
                  </div>
                  <div className="mt-1.5">
                    <span className="text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      <AnimatedCount value={quotaUtilizationPct} suffix="%" isLoading={showLoadingPlaceholder} />
                    </span>
                    {isLeaderQuotaUnavailable && (
                      <div className="text-[10px] font-semibold text-[#9D661F] dark:text-amber-300 mt-0.5 truncate">
                        Kuota belum tersedia
                      </div>
                    )}
                  </div>
                  <div className="mt-2 w-full h-1.5 bg-[var(--theme-primary-soft)] dark:bg-[#2C1A4E] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        quotaUtilizationPct === null
                          ? 'bg-slate-400'
                          : quotaUtilizationPct >= 95
                          ? 'bg-[#ba1a1a]'
                          : quotaUtilizationPct >= 80
                          ? 'bg-[var(--theme-primary)]'
                          : 'bg-[#16A36A]'
                      }`}
                      style={{ width: `${Math.min(100, quotaUtilizationPct ?? 0)}%` }}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 3. NAVIGATION SWITCHER (DESKTOP SEGMENTED + MOBILE SUB-TABS) */}
      {/* ============================================================ */}
      {!isCompactUI ? (
        <div className="hidden md:flex items-center gap-1.5 p-1 rounded-2xl bg-[var(--theme-bg-secondary)] dark:bg-[#1A0E2E] border border-[var(--theme-border)] dark:border-[#35105E] overflow-x-auto scrollbar-none">
          {[
            { id: 'wo_assignment' as const, label: 'Assign WO', badge: activeAssignUnassignedCount, icon: Layers },
            { id: 'reassign_wo' as const, label: 'Reassign WO', badge: activeAssignedEligibleForReassign.length, icon: ArrowRightLeft },
            { id: 'progress_dashboard' as const, label: 'Progress Live', icon: Activity },
            { id: 'installer_mgmt' as const, label: 'Tim Teknisi', badge: myInstallers.length, icon: UserPlus },
            { id: 'contractor_recap' as const, label: 'Rekap Mitra', icon: FileText }
          ].map(item => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 cursor-pointer transition-all ${
                  isActive
                    ? 'bg-white dark:bg-[#342b4e] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shadow-[0_2px_6px_rgba(var(--theme-text-rgb),0.08)]'
                    : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--theme-text-primary)] dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-extrabold tabular-nums ${
                      item.id === 'wo_assignment' && item.badge > 0
                        ? 'bg-[#d97706] text-white'
                        : 'bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
                    }`}
                  >
                    <AnimatedCount value={item.badge} isLoading={showLoadingPlaceholder} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (activeTab === 'wo_assignment' || activeTab === 'reassign_wo') ? (
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--theme-bg-secondary)] dark:bg-[#1A0E2E] border border-[var(--theme-border)] dark:border-[#35105E]">
          <button
            type="button"
            onClick={() => setActiveTab('wo_assignment')}
            className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              activeTab === 'wo_assignment'
                ? 'bg-white dark:bg-[#342b4e] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shadow-xs'
                : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Assign WO</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-extrabold bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] tabular-nums">
              <AnimatedCount value={activeAssignUnassignedCount} isLoading={showLoadingPlaceholder} />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reassign_wo')}
            className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              activeTab === 'reassign_wo'
                ? 'bg-white dark:bg-[#342b4e] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shadow-xs'
                : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Reassign WO</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-extrabold bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] tabular-nums">
              <AnimatedCount value={activeAssignedEligibleForReassign.length} isLoading={showLoadingPlaceholder} />
            </span>
          </button>
        </div>
      ) : null}

      {/* Notice Banner */}
      {notice && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs shadow-xs transition-all ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : notice.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {notice.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          {notice.type === 'warning' && <AlertTriangle className="w-4 h-4 shrink-0" />}
          {notice.type === 'error' && <AlertCircle className="w-4 h-4 shrink-0" />}
          <span className="font-medium">{notice.text}</span>
        </div>
      )}

      {/* ============================================================ */}
      {/* DASHBOARD LEADER VIEW (STITCH LEADER COMMAND HUB)            */}
      {/* ============================================================ */}
      {activeTab === 'dashboard' && (
        <StitchLeaderCommandHub
          onNavigate={tab => (onNavigate ? onNavigate(tab) : setActiveTab(tab as LeaderPortalTab))}
          onSelectTicket={onSelectTicket}
          onOpenWhatsApp={onOpenWhatsApp}
          onSwitchLeaderTab={(tab, preset) => {
            if (preset) setStatusFilter(preset);
            setActiveTab(tab);
            setCurrentPage(1);
          }}
        />
      )}

      {/* ============================================================ */}
      {/* TAB 1: ASSIGN WO & SLOT MATRIX (STITCH 2-PANEL WORKSPACE)    */}
      {/* ============================================================ */}
      {activeTab === 'wo_assignment' && (
        <div className="space-y-4">
          {activeKpiDrilldown && (
            <div className="rounded-xl bg-gradient-to-r from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:bg-[#160D29] dark:from-[#160D29] dark:via-[#160D29] dark:to-[#160D29] text-[var(--theme-text-primary)] dark:text-white px-4 py-3 border border-[var(--theme-primary-border)] dark:border-[#3E246F] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary)] dark:bg-[#7135B5] text-white font-bold text-[10.5px]">
                  Filter KPI Dashboard
                </span>
                <span className="font-bold">
                  {KPI_FILTER_LABELS[activeKpiDrilldown.filterKey] || activeKpiDrilldown.filterKey}
                </span>
                {activeKpiDrilldown.contractor && activeKpiDrilldown.contractor !== 'ALL' && (
                  <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-white/10 text-[var(--theme-primary-deep)] dark:text-purple-200 border border-[var(--theme-border)] dark:border-transparent font-medium">
                    Vendor: {activeKpiDrilldown.contractor}
                  </span>
                )}
                {activeKpiDrilldown.area && activeKpiDrilldown.area !== 'ALL' && (
                  <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-white/10 text-[var(--theme-primary-deep)] dark:text-purple-200 border border-[var(--theme-border)] dark:border-transparent font-medium">
                    Area: {activeKpiDrilldown.area}
                  </span>
                )}
                {activeKpiDrilldown.installerName && (
                  <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-white/10 text-[var(--theme-primary-deep)] dark:text-purple-200 border border-[var(--theme-border)] dark:border-transparent font-medium">
                    Teknisi: {activeKpiDrilldown.installerName}
                  </span>
                )}
                <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#E9D5FF] tabular-nums">
                  ({filteredTickets.length} WO ditemukan)
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveKpiDrilldown(null);
                  setStatusFilter('all');
                  setSelectedInstallerFilter('ALL');
                  setCurrentPage(1);
                }}
                className="mj-btn-leader-neutral mj-btn-xs inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset Filter KPI</span>
              </button>
            </div>
          )}

          <div className={`grid gap-5 items-start ${isCompactUI ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-12'}`}>
            {/* LEFT 8 COLUMNS: FILTER, BULK ACTIONS, CARD MATRIX / TABLE */}
            <div className={isCompactUI ? 'min-w-0' : 'xl:col-span-8 min-w-0'}>
              <LeaderAssignMatrixPanel
                totalScopedCount={activeAssignUnassignedCount}
                slotTicketsSource={slotUnassignedTicketsSource}
                filteredTickets={filteredTickets}
                paginatedTickets={paginatedTickets}
                unassignedCount={activeAssignUnassignedCount}
                assignedCount={summaryMetrics.assigned}
                inProgressCount={summaryMetrics.inProgress}
                completedCount={summaryMetrics.completed}
                pendingCount={summaryMetrics.pending}
                problemCount={summaryMetrics.problem}
                clusterOptions={clusterOptions}
                categoryOptions={assignCategoryOptions}
                technicians={technicianSummaries}
                searchQuery={searchQuery}
                onSearchChange={q => {
                  setSearchQuery(q);
                  setCurrentPage(1);
                }}
                slotFilter={slotFilter}
                onSlotFilterChange={s => {
                  setSlotFilter(s);
                  setCurrentPage(1);
                }}
                statusFilter={statusFilter}
                onStatusFilterChange={s => {
                  setStatusFilter(s as LeaderStatusFilter);
                  setCurrentPage(1);
                }}
                categoryFilter={categoryFilter}
                onCategoryFilterChange={cat => {
                  setCategoryFilter(cat);
                  setCurrentPage(1);
                }}
                clusterFilter={clusterFilter}
                onClusterFilterChange={c => {
                  setClusterFilter(c);
                  setCurrentPage(1);
                }}
                installerFilter={selectedInstallerFilter}
                onInstallerFilterChange={inst => {
                  setSelectedInstallerFilter(inst);
                  setCurrentPage(1);
                }}
                extraFilterCount={
                  (colFilters.woNumber.trim() ? 1 : 0) +
                  (colFilters.idCustomer.trim() ? 1 : 0) +
                  (colFilters.customerName.trim() ? 1 : 0) +
                  (colFilters.customerPhone.trim() ? 1 : 0) +
                  (colFilters.streetName.trim() ? 1 : 0) +
                  (areaFilter !== 'ALL' ? 1 : 0) +
                  (contractorFilter !== 'ALL' ? 1 : 0) +
                  (workStatusFilter !== 'ALL' ? 1 : 0) +
                  (exactAppointmentDate ? 1 : 0) +
                  (dateFrom || dateTo ? 1 : 0) +
                  (hasActiveAssignDateRange ? 1 : 0)
                }
                onResetFilters={() => {
                  setSearchQuery('');
                  setColFilters({
                    woNumber: '',
                    idCustomer: '',
                    customerName: '',
                    customerPhone: '',
                    streetName: ''
                  });
                  setAreaFilter('ALL');
                  setContractorFilter('ALL');
                  setWorkStatusFilter('ALL');
                  setSlotFilter('ALL');
                  setStatusFilter('all');
                  setCategoryFilter('ALL');
                  setClusterFilter('ALL');
                  setSelectedInstallerFilter('ALL');
                  setActiveKpiDrilldown(null);
                  setSortState({ column: null, direction: null });
                  handleResetDateRange();
                }}
                todayWIB={todayWIB}
                draftDateFrom={draftDateFrom}
                draftDateTo={draftDateTo}
                onDraftDateFromChange={val => {
                  setDraftDateFrom(val);
                  if (dateRangeError) setDateRangeError(null);
                }}
                onDraftDateToChange={val => {
                  setDraftDateTo(val);
                  if (dateRangeError) setDateRangeError(null);
                }}
                appliedDateFrom={appliedDateFrom}
                appliedDateTo={appliedDateTo}
                isDateRangeSearching={isDateRangeSearching}
                dateRangeError={dateRangeError}
                onSearchByDateRange={() => {
                  void handleSearchByDateRange();
                }}
                onResetDateRange={handleResetDateRange}
                selectedTicketIds={selectedTicketIds}
                onToggleSelectTicket={handleToggleSelectTicket}
                onSelectAllUnassigned={checked => {
                  const unassignedPageIds = paginatedTickets.filter(t => !isTicketAssigned(t)).map(t => t.id);
                  if (checked) {
                    setSelectedTicketIds(prev => Array.from(new Set([...prev, ...unassignedPageIds])));
                  } else {
                    const idSet = new Set(unassignedPageIds);
                    setSelectedTicketIds(prev => prev.filter(id => !idSet.has(id)));
                  }
                }}
                onClearSelection={() => setSelectedTicketIds([])}
                bulkQuickInstaller={bulkQuickInstaller}
                onBulkQuickInstallerChange={(name, instId) => {
                  setBulkQuickInstaller(name);
                  setBulkQuickInstallerId(instId || '');
                }}
                onExecuteBulkQuickAssign={handleExecuteBulkQuickAssign}
              isLeaderRole={canAssignOrReassign}
              isSubmittingAssign={isSubmittingAssign}
              isLoadingInstallers={isDataLoading}
              enforceStrictQuotaLimit={!isLeaderQuotaUnavailable && quotaSettings.enforceStrictLimit}
              onInlineAssign={(ticket, installerName, installerId) => {
                void handleAssignTicket(ticket, installerName, ticket.slotTime, false, installerId);
              }}
              onOpenReassignModal={handleOpenReassignModal}
              onOpenWhatsAppModal={ticket => {
                const instUser = myInstallers.find(u => u.name === ticket.installerName);
                if (instUser) {
                  const msg = buildInstallerAssignmentMessage(ticket, instUser);
                  setAssignmentNoticeModal({
                    ticket,
                    installer: instUser,
                    renderedMessage: msg,
                    targetPhone: instUser.phone || ''
                  });
                } else if (onOpenWhatsApp) {
                  onOpenWhatsApp(ticket);
                } else {
                  onSelectTicket(ticket);
                }
              }}
              onSelectTicket={onSelectTicket}
              visibleColumns={visibleColumns}
              renderHeaderCell={renderHeaderCell}
              renderBodyCell={renderBodyCell}
              expandedRowIds={expandedRowIds}
              classifyTicketOperational={classifyTicketOperational}
              onExportCopy={handleExportCopy}
              onExportCSV={handleExportCSV}
              onExportExcel={handleExportExcel}
              onPrint={handlePrint}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={r => {
                setRowsPerPage(r);
                setCurrentPage(1);
              }}
              currentPage={safeCurrentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          </div>

          {/* RIGHT 4 COLUMNS: TECHNICIAN CAPACITY, 4-SLOT MATRIX & AUDIT TRAIL */}
          <div className={isCompactUI ? 'min-w-0' : 'xl:col-span-4 min-w-0'}>
            <LeaderQuotaSidebar
              quotaConfig={quotaSettings}
              technicians={technicianSummaries}
              auditFeed={mergedAuditFeed}
              isLeaderRole={canAssignOrReassign}
              canManageQuota={isSuperAdminRole}
              isSavingQuota={isSavingQuota}
              isQuotaUnavailable={isLeaderQuotaUnavailable}
              quotaUnavailableReason={quotaUnavailableReason}
              selectedCount={selectedTicketIds.length}
              hasUnassignedTickets={activeAssignUnassignedCount > 0}
              onToggleStrictEnforcement={nextStrict => {
                saveQuotaSettings({ enforceStrictLimit: nextStrict });
              }}
              onDirectAssignToTechnician={handleDirectAssignToTechnician}
              onSelectTicket={onSelectTicket}
              onOpenAllAuditTrail={() => setIsAuditTrailModalOpen(true)}
              onSelectTechnicianFilter={instName => {
                setSelectedInstallerFilter(prev => (prev === instName ? 'ALL' : instName));
                setCurrentPage(1);
              }}
            />
          </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 1B: REASSIGN WO WORKSPACE (STITCH DESKTOP/MOBILE/EMPTY)  */}
      {/* ============================================================ */}
      {activeTab === 'reassign_wo' && (
        <LeaderReassignView
          todayTickets={todayContractorTickets.filter(t => isTicketAssigned(t))}
          todayWIB={todayWIB}
          todayAppointmentDisplay={todayAppointmentDisplay}
          displayContractor={displayContractor}
          displayArea={displayArea}
          clusterOptions={clusterOptions}
          categoryOptions={reassignCategoryOptions}
          technicians={technicianSummaries}
          installers={myInstallers}
          auditFeed={mergedAuditFeed}
          isLeaderRole={canAssignOrReassign}
          databaseStatus={databaseStatus}
          syncStatus={syncStatus}
          quotaUtilizationPct={quotaUtilizationPct}
          totalMaxSlots={totalMaxSlots}
          summaryMetrics={summaryMetrics}
          onOpenReassignModal={handleOpenReassignModal}
          onOpenBulkReassign={() => setIsBulkReassignModalOpen(true)}
          onExportExcel={handleExportExcel}
          onOpenAuditTrail={() => setIsAuditTrailModalOpen(true)}
          onSelectTicket={onSelectTicket}
          onRefreshData={async () => {
            await Promise.all([refreshActiveTickets(), reloadAssignmentFeed()]);
            handleRefresh();
          }}
          onJumpToAssignTab={() => setActiveTab('wo_assignment')}
          onJumpToProgressTab={() => setActiveTab('progress_dashboard')}
        />
      )}

      {/* ============================================================ */}
      {/* TAB 2: DASHBOARD PROGRESS WO                                 */}
      {/* ============================================================ */}
      {activeTab === 'progress_dashboard' && (
        <LeaderProgressDashboardView
          onSelectTicket={onSelectTicket}
          onOpenWhatsApp={onOpenWhatsApp}
        />
      )}

      {/* ============================================================ */}
      {/* TAB 3: MANAJEMEN TEKNISI & PENDAFTARAN AKUN (STITCH)         */}
      {/* ============================================================ */}
      {activeTab === 'installer_mgmt' && (
        <LeaderTechnicianManagementView
          displayContractor={displayContractor}
          displayArea={displayArea}
          clusterOptions={clusterOptions}
          technicians={technicianSummaries}
          todayTickets={todayContractorTickets}
          allContractorTickets={contractorTickets}
          isLeaderRole={canAssignOrReassign}
          onRefresh={() => {
            refreshActiveTickets();
            handleRefresh();
          }}
          onSelectTechnicianDetail={inst => setSelectedInstallerForDetail(inst)}
          onAssignWorkOrderToTechnician={inst => {
            setBulkQuickInstaller(inst.name);
            setBulkQuickInstallerId(inst.id);
            setStatusFilter('all');
            setActiveTab('wo_assignment');
            setCurrentPage(1);
            toast.info(
              `Pilih WO pada antrean untuk langsung ditugaskan ke ${inst.name}.`,
              'Siap Tugaskan WO'
            );
          }}
          onSelectTicket={onSelectTicket}
          onRegisterInstaller={async payload => {
            const res = await registerInstallerAccount(payload);
            return { success: res.success, error: res.error };
          }}
        />
      )}

      {/* ============================================================ */}
      {/* TAB: REKAPITULASI AREA & KONTRAKTOR                          */}
      {/* ============================================================ */}
      {activeTab === 'contractor_recap' && (
        <ContractorAreaRecapView />
      )}

      {/* ============================================================ */}
      {/* TAB 4: KUOTA & KAPASITAS TEKNISI (READ-ONLY LEADER / ADMIN)  */}
      {/* ============================================================ */}
      {activeTab === 'quota_settings' && !isSuperAdminRole && !isLeaderRole && (
        <div className="bg-white dark:bg-[#1E1238] rounded-2xl border border-rose-200 dark:border-rose-800 p-6 text-center space-y-2 text-xs">
          <Lock className="w-7 h-7 text-rose-600 mx-auto" />
          <div className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white">
            Akses Ditolak: Pengaturan Kuota WO Teknisi
          </div>
          <p className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
            Hanya Superadmin yang berwenang mengubah konfigurasi kuota harian teknisi, dan Leader hanya dapat memantau kapasitas kontraktornya.
          </p>
        </div>
      )}
      {activeTab === 'quota_settings' && !isSuperAdminRole && isLeaderRole && (
        <div
          data-testid="leader-quota-readonly-view"
          className="grid gap-4 text-xs grid-cols-1 lg:grid-cols-12 items-start"
        >
          <div className="lg:col-span-12 bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-5 sm:p-6 shadow-[0_3px_0_var(--theme-border),0_6px_16px_rgba(var(--theme-text-rgb),0.05)] dark:shadow-[0_3px_0_#120826] space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 bg-[var(--theme-secondary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] rounded-xl flex items-center justify-center shrink-0">
                  <Gauge className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    className="font-bold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white truncate"
                    style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  >
                    Kapasitas &amp; Kuota Harian Teknisi
                  </h3>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                    {isLeaderQuotaUnavailable
                      ? `Status kapasitas mitra tidak tersedia · ${displayArea}`
                      : `Pemantauan read-only kapasitas mitra ${effectiveQuotaContractor} · ${displayArea}`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Mode Read-Only
                </span>
                {isLeaderQuotaUnavailable ? (
                  <span
                    data-testid="leader-quota-unavailable-pill"
                    className="px-2.5 py-1 rounded-full bg-[#FCE9EB] dark:bg-rose-950/60 border border-[#F3C5CA] dark:border-rose-800 font-mono text-[10.5px] font-bold text-[#9B2C37] dark:text-rose-300 shrink-0"
                  >
                    UNAVAILABLE
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] border border-[var(--theme-primary-border)] dark:border-[#58149C]/50 font-mono text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 tabular-nums">
                    AKTIF: {summaryMetrics.assigned}/{totalMaxSlots} WO
                  </span>
                )}
              </div>
            </div>

            {isLeaderQuotaUnavailable ? (
              <div
                data-testid="leader-quota-unavailable"
                className="rounded-xl bg-[#FCE9EB]/70 dark:bg-rose-950/35 border border-[#F3C5CA] dark:border-rose-800/80 p-5 text-center space-y-2"
              >
                <Lock className="w-7 h-7 text-[#9B2C37] dark:text-rose-300 mx-auto" />
                <div className="font-bold text-sm text-[#9B2C37] dark:text-rose-200">
                  Data Kapasitas &amp; Kuota Teknisi Tidak Tersedia
                </div>
                <p className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] max-w-xl mx-auto">
                  {quotaUnavailableReason ||
                    'Identitas kontraktor akun Leader belum terikat atau backend menolak akses kapasitas. Hubungi Superadmin untuk memetakan kontraktor akun Anda.'}
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  <Lock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 mt-0.5" />
                  <span>
                    Data kapasitas ditampilkan sesuai kontraktor akun Anda (<strong>{effectiveQuotaContractor}</strong>) dari endpoint kapasitas teknisi. Perubahan batas kuota harian &amp; pengecualian tetap dikelola oleh Superadmin.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      <span>Limit Maksimal per Teknisi</span>
                      <Users2 className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono font-extrabold text-xl text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                        {quotaSettings.defaultMaxDailyQuota}
                      </span>
                      <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        WO / TEKNISI
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      <span>Kapasitas Sektor Hari Ini</span>
                      <Gauge className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono font-extrabold text-xl text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                        {totalMaxSlots}
                      </span>
                      <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        SLOT ({technicianSummaries.length} TEKNISI)
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      <span>Kebijakan Penugasan</span>
                      <Lock className="w-3.5 h-3.5" />
                    </div>
                    <div className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white">
                      {quotaSettings.enforceStrictLimit ? 'Strict Limit Aktif' : 'Soft Warning'}
                    </div>
                    <p className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                      Dikelola oleh Superadmin
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                      Utilisasi Kapasitas Tim ({technicianSummaries.length} Teknisi)
                    </span>
                    <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                      {summaryMetrics.assigned} WO / {totalMaxSlots} Slot Terpakai ({quotaUtilizationPct}%)
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#E4ECF5] dark:bg-[#2E1B59] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        quotaUtilizationPct >= 90
                          ? 'bg-[#BA1A1A]'
                          : 'bg-gradient-to-r from-[var(--theme-primary-deep)] to-[var(--theme-secondary)] dark:from-[#58149C] dark:to-[#A380FE]'
                      }`}
                      style={{ width: `${Math.min(100, quotaUtilizationPct)}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white">
                      Rincian Kapasitas Teknisi ({effectiveQuotaContractor})
                    </h4>
                    <span className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                      {technicianSummaries.length} teknisi aktif
                    </span>
                  </div>

                  {technicianSummaries.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-[var(--theme-border)] dark:border-[#4B386B] text-center text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                      Belum ada teknisi aktif pada kontraktor {effectiveQuotaContractor}.
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] divide-y divide-[var(--theme-border)] dark:divide-[#35105E] overflow-hidden">
                      {technicianSummaries.map(tech => (
                        <div
                          key={tech.installer.id}
                          className="px-3.5 py-2.5 bg-[var(--theme-bg)] dark:bg-[#160D29] flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">
                              {tech.installer.name}
                            </div>
                            <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                              {tech.liveStatusLabel} · {tech.liveLocationLabel}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {tech.hasCustomLimit && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] text-[10px] font-bold">
                                Custom Limit
                              </span>
                            )}
                            <span className="font-mono font-bold text-xs text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                              {tech.assignedCount} / {tech.maxLimit} WO
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                tech.isFull
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              }`}
                            >
                              {tech.isFull ? 'PENUH' : `${tech.remainingSlots} Sisa`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {activeTab === 'quota_settings' && isSuperAdminRole && (
        <div className={`grid gap-4 text-xs ${isCompactUI ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12 items-start'}`}>
          {/* Card 1: Pengaturan Kuota Harian & Limit Teknisi */}
          <div className="lg:col-span-12 bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] p-5 sm:p-6 shadow-[0_3px_0_var(--theme-border),0_6px_16px_rgba(var(--theme-text-rgb),0.05)] dark:shadow-[0_3px_0_#120826] space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 bg-[var(--theme-secondary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] rounded-xl flex items-center justify-center shrink-0">
                  <Sliders className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    className="font-bold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white truncate"
                    style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  >
                    Pengaturan Kuota Harian &amp; Limit Teknisi
                  </h3>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                    Kontrol distribusi beban kerja harian {effectiveQuotaContractor} · {displayArea}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {allQuotaContractors.length > 0 && (
                  <select
                    aria-label="Pilih Kontraktor untuk Pengaturan Kuota"
                    value={effectiveQuotaContractor}
                    onChange={e => setSelectedQuotaContractor(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white"
                  >
                    {allQuotaContractors.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}
                <span className="px-2.5 py-1 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] border border-[var(--theme-primary-border)] dark:border-[#58149C]/50 font-mono text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 tabular-nums">
                  AKTIF: {summaryMetrics.assigned}/{totalMaxSlots} WO
                </span>
              </div>
            </div>

            {/* 2-Column Numeric Limit & Capacity Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  <span>Limit Maksimal per Teknisi</span>
                  <Users2 className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-center gap-2.5">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    disabled={!isSuperAdminRole || isSavingQuota}
                    value={quotaSettings.defaultMaxDailyQuota}
                    onChange={e => saveQuotaSettings({ defaultMaxDailyQuota: Number(e.target.value) })}
                    className="tactile-debossed-input w-20 px-3 py-2 bg-white dark:bg-[#1E1238] border border-[#CBD5E1] dark:border-[#4b386b] rounded-xl font-mono font-extrabold text-base text-[var(--theme-text-primary)] dark:text-white focus:outline-hidden focus:border-[var(--theme-primary)] tabular-nums"
                  />
                  <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    WO / TEKNISI
                  </span>
                </div>
                <p className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                  Kapasitas standar per teknisi sebelum status menjadi penuh.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  <span>Kapasitas Sektor Hari Ini</span>
                  <Gauge className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono font-extrabold text-xl text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                    {totalMaxSlots}
                  </span>
                  <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    SLOT ({technicianSummaries.length} TEKNISI)
                  </span>
                </div>
                <p className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                  Total kapasitas aktif seluruh installer terdaftar hari ini.
                </p>
              </div>
            </div>

            {/* Utilisasi Kapasitas Tim Gauge */}
            <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Utilisasi Kapasitas Tim ({technicianSummaries.length} Teknisi)
                </span>
                <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                  {summaryMetrics.assigned} WO / {totalMaxSlots} Slot Terpakai ({quotaUtilizationPct}%)
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#E4ECF5] dark:bg-[#2E1B59] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    quotaUtilizationPct >= 90 ? 'bg-[#BA1A1A]' : 'bg-gradient-to-r from-[var(--theme-primary-deep)] to-[var(--theme-secondary)] dark:from-[#58149C] dark:to-[#A380FE]'
                  }`}
                  style={{ width: `${Math.min(100, quotaUtilizationPct)}%` }}
                />
              </div>
            </div>

            {/* Strict Limit Enforcement Card (Crystal Mist Light Mode / Preserved Dark Purple-Maroon Night Mode) */}
            <div className="rounded-2xl bg-gradient-to-br from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:from-[#160D29] dark:via-[#2D115B] dark:to-[#480123] border border-[var(--theme-primary-border)] dark:border-[#58149C]/60 text-[var(--theme-text-primary)] dark:text-white p-4 space-y-3 shadow-md">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-white/10 border border-[var(--theme-primary-border)] dark:border-white/15 flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-[13px] text-[var(--theme-text-primary)] dark:text-white block truncate">
                      Strict Limit Enforcement
                    </span>
                    <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#E8DDFF]/80 block truncate">
                      Kunci penugasan otomatis jika teknisi mencapai kuota ({quotaSettings.defaultMaxDailyQuota}/{quotaSettings.defaultMaxDailyQuota})
                    </span>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdminRole || isSavingQuota}
                    checked={quotaSettings.enforceStrictLimit}
                    onChange={e => saveQuotaSettings({ enforceStrictLimit: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-[#CBD5E1] dark:bg-white/20 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#16A36A]" />
                </label>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/8 border border-[var(--theme-border)] dark:border-white/12 px-3 py-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#E8DDFF] flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 mt-0.5" />
                <span>
                  {quotaSettings.enforceStrictLimit
                    ? 'Aktif: Sistem memblokir Assign/Reassign ke teknisi berkuota penuh kecuali diberi pengecualian manual di bawah ini.'
                    : 'Nonaktif: Leader masih dapat menugaskan WO melebihi kuota dengan peringatan konfirmasi.'}
                </span>
              </div>
            </div>

            {/* Pengecualian & Custom Limit Per Teknisi */}
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white">
                    Pengecualian &amp; Penyesuaian Kapasitas Teknisi
                  </h4>
                  <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    {Object.keys(quotaSettings.customInstallerLimits || {}).length} override kuota khusus tersimpan
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDailyLimitModalOpen(true)}
                  className="mj-btn-leader-neutral mj-btn-compact px-3.5 py-2 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] text-xs cursor-pointer shrink-0"
                >
                  Kelola Custom Limit
                </button>
              </div>

              {Object.keys(quotaSettings.customInstallerLimits || {}).length > 0 && (
                <div className="rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] divide-y divide-[var(--theme-border)] dark:divide-[#35105E] overflow-hidden">
                  {Object.entries(quotaSettings.customInstallerLimits || {}).slice(0, 4).map(([instName, limitVal]) => (
                    <div
                      key={instName}
                      className="px-3 py-2 bg-[var(--theme-bg)] dark:bg-[#160D29] flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">{instName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-mono font-bold text-[10.5px] shrink-0">
                        {limitVal} WO / Hari
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 1: BULK / MANUAL ASSIGN WO MODAL                      */}
      {/* ============================================================ */}
      {(() => {
        const modalTargetTickets = allAvailableScopedTickets.filter(t => selectedTicketIds.includes(t.id));
        const firstTicket = modalTargetTickets[0];
        const isSingle = modalTargetTickets.length === 1;

        return (
          <ResponsiveModal
            isOpen={isBulkAssignModalOpen}
            onClose={() => setIsBulkAssignModalOpen(false)}
            size="md"
            mobileVariant="sheet"
            zIndexClass="z-60"
            icon={<UserCheck className="w-5 h-5" />}
            title="Penugasan Work Order ke Teknisi"
            subtitle={`Otorisasi Khusus Leader / Korlap (${selectedTicketIds.length} WO Dipilih)`}
            footer={
              <div className="w-full flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsBulkAssignModalOpen(false)}
                  className="mj-btn-leader-neutral px-4 py-2 text-xs flex items-center justify-center cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!bulkTargetInstaller || isSubmittingAssign}
                  onClick={() => void handleExecuteBulkAssignModal()}
                  className={`mj-btn-leader-primary px-5 py-2 text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    isSubmittingAssign ? 'mj-btn-loading' : ''
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>{isSubmittingAssign ? 'Menyimpan...' : 'Konfirmasi Penugasan'}</span>
                </button>
              </div>
            }
          >
            <div className="space-y-4 text-xs">
              <div className="p-3.5 bg-[var(--theme-bg)] dark:bg-[#21113B] rounded-xl border border-[var(--theme-border)] dark:border-purple-800 space-y-2 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-purple-300 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Rincian Tiket Work Order</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-slate-700 dark:text-slate-300">
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">1. Nomor WO:</span>
                    <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-purple-300 break-all">
                      {isSingle ? firstTicket?.woNumber : `${modalTargetTickets.length} Tiket (${modalTargetTickets.slice(0, 3).map(t => t.woNumber).join(', ')}${modalTargetTickets.length > 3 ? '...' : ''})`}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">2. Nama Pelanggan:</span>
                    <span className="font-semibold text-slate-900 dark:text-white leading-snug break-normal block">
                      {isSingle ? firstTicket?.customerName || '-' : `${modalTargetTickets.length} Pelanggan`}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">3. Appointment Date:</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {firstTicket?.appointmentDate || scheduleDate}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">4. Slot Time:</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {bulkSlotTime || firstTicket?.slotTime || 'Standar Operasional'}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">5. Kontraktor:</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {firstTicket?.contactorName || firstTicket?.contractorName || leaderContractor}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">6. Area / Coverage:</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {firstTicket?.area || leaderArea}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                  7. Pilih Teknisi Tujuan Penugasan <span className="text-rose-500">*</span>:
                </label>
                <SearchableInstallerSelect
                  value={bulkTargetInstaller}
                  onChange={(val, opt) => {
                    setBulkTargetInstaller(val);
                    setBulkTargetInstallerId(opt?.id || '');
                  }}
                  options={myInstallers.map<SearchableInstallerOption>(inst => {
                    const currentCount = getInstallerWOCountForDate(inst.name, scheduleDate);
                    const maxLimit = getMaxQuotaForInstaller(inst.name);
                    return {
                      id: inst.id,
                      name: inst.name,
                      username: inst.username,
                      assignedCount: currentCount,
                      maxLimit,
                      isFull: currentCount >= maxLimit,
                      area: inst.area
                    };
                  })}
                  placeholder="Pilih teknisi aktif..."
                  searchPlaceholder="Cari nama atau username installer..."
                  isLoading={isDataLoading}
                  disableFullOptions={!isLeaderQuotaUnavailable && quotaSettings.enforceStrictLimit}
                  allowEmptyOption
                  emptyOptionLabel="Pilih teknisi aktif..."
                  ariaLabel="Pilih teknisi tujuan bulk assign"
                  testId="bulk-assign-modal-installer-select"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ubah Slot Waktu Penugasan (Opsional):
                </label>
                <select
                  value={bulkSlotTime}
                  onChange={e => setBulkSlotTime(e.target.value)}
                  className="tactile-debossed-input w-full px-3 py-2 bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4b386b] rounded-xl text-xs text-[var(--theme-text-primary)] dark:text-white min-h-[40px]"
                >
                  <option value="">Pertahankan slot waktu asli masing-masing tiket</option>
                  {STANDARD_SLOTS.map(slot => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </div>

              <div className="p-3 bg-[var(--theme-primary-soft)]/70 dark:bg-purple-950/40 rounded-xl border border-[var(--theme-primary-border)] dark:border-purple-900 text-[11px] text-[var(--theme-primary-deep)] dark:text-purple-200">
                {isLeaderQuotaUnavailable
                  ? 'Kapasitas kuota teknisi tidak tersedia. Penugasan tetap divalidasi di server sesuai cakupan akun Anda.'
                  : `Sistem MoraJaws memvalidasi batas beban kerja teknisi (${quotaSettings.defaultMaxDailyQuota} WO/hari). Penugasan hanya dapat dilakukan oleh Leader/Korlap terdaftar.`}
              </div>
            </div>
          </ResponsiveModal>
        );
      })()}

      {/* ============================================================ */}
      {/* MODAL 2: WHATSAPP ASSIGNMENT CONFIRMATION MODAL             */}
      {/* ============================================================ */}
      <ResponsiveModal
        isOpen={Boolean(assignmentNoticeModal)}
        onClose={() => setAssignmentNoticeModal(null)}
        size="md"
        mobileVariant="sheet"
        zIndexClass="z-60"
        icon={<Phone className="w-4 h-4 text-emerald-600" />}
        title="Konfirmasi WhatsApp Penugasan Teknisi"
        footer={
          assignmentNoticeModal ? (
            <div className="w-full flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setAssignmentNoticeModal(null)}
                className="mj-btn-leader-neutral px-4 py-2 text-xs cursor-pointer"
              >
                Lewati / Selesai
              </button>
              <a
                href={buildWhatsAppClickToChatUrl(
                  assignmentNoticeModal.targetPhone,
                  assignmentNoticeModal.renderedMessage
                ).url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setAssignmentNoticeModal(null);
                }}
                className="mj-btn-leader-success px-5 py-2 text-xs flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim via WhatsApp</span>
              </a>
            </div>
          ) : undefined
        }
      >
        {assignmentNoticeModal && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600 dark:text-slate-300 text-[11px]">
              Penugasan WO <strong className="font-mono text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">{assignmentNoticeModal.ticket.woNumber}</strong> berhasil disimpan di sistem. Kirimkan pesan rincian tugas langsung ke WhatsApp teknisi <strong>{assignmentNoticeModal.installer.name}</strong>:
            </p>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nomor Telepon Teknisi:
              </label>
              <input
                type="text"
                value={assignmentNoticeModal.targetPhone}
                onChange={e => setAssignmentNoticeModal({ ...assignmentNoticeModal, targetPhone: e.target.value })}
                className="tactile-debossed-input w-full px-3 py-2 bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3E246F] rounded-lg font-mono text-xs text-[var(--theme-text-primary)] dark:text-white"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Pratinjau Pesan Penugasan:
              </label>
              <textarea
                rows={6}
                value={assignmentNoticeModal.renderedMessage}
                onChange={e => setAssignmentNoticeModal({ ...assignmentNoticeModal, renderedMessage: e.target.value })}
                className="tactile-debossed-input w-full p-2.5 bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3E246F] rounded-xl font-mono text-[11px] text-[var(--theme-text-primary)] dark:text-white"
              />
            </div>
          </div>
        )}
      </ResponsiveModal>

      {/* ============================================================ */}
      {/* MODAL 3: QUOTA WARNING MODAL                                */}
      {/* ============================================================ */}
      <ResponsiveModal
        isOpen={Boolean(quotaWarningModal)}
        onClose={() => setQuotaWarningModal(null)}
        size="sm"
        mobileVariant="sheet"
        zIndexClass="z-60"
        icon={<AlertTriangle className="w-5 h-5 text-amber-600" />}
        title="Peringatan Batas Kuota Harian"
        subtitle={
          quotaWarningModal
            ? `Teknisi ${quotaWarningModal.installerName} telah mencapai batas beban kerja`
            : undefined
        }
        footer={
          quotaWarningModal ? (
            <div className="w-full flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuotaWarningModal(null)}
                className="mj-btn-leader-neutral px-4 py-2 text-xs cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSubmittingAssign}
                onClick={() => {
                  const { ticket, installerName, slotTime, installerId } = quotaWarningModal;
                  setQuotaWarningModal(null);
                  void handleAssignTicket(ticket, installerName, slotTime, true, installerId);
                }}
                className={`mj-btn-leader-warning px-4 py-2 text-xs cursor-pointer disabled:opacity-50 ${
                  isSubmittingAssign ? 'mj-btn-loading' : ''
                }`}
              >
                {isSubmittingAssign ? 'Menyimpan...' : 'Tetap Tugaskan'}
              </button>
            </div>
          ) : undefined
        }
      >
        {quotaWarningModal && (
          <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
            <div>Jumlah WO saat ini: <strong>{quotaWarningModal.currentCount} WO</strong></div>
            <div>Batas Kuota: <strong>{quotaWarningModal.maxLimit} WO / hari</strong></div>
            <div>Apakah Anda yakin ingin tetap menugaskan WO {quotaWarningModal.ticket.woNumber} kepada teknisi ini?</div>
          </div>
        )}
      </ResponsiveModal>

      {/* ============================================================ */}
      {/* MODAL 4: INSTALLER DETAIL 7 TAB MODAL                        */}
      {/* ============================================================ */}
      <InstallerDetailModal
        installer={selectedInstallerForDetail}
        isOpen={Boolean(selectedInstallerForDetail)}
        onClose={() => setSelectedInstallerForDetail(null)}
        contractorTickets={contractorTickets}
        onSelectTicket={onSelectTicket}
        maxDailyQuota={selectedInstallerForDetail ? getMaxQuotaForInstaller(selectedInstallerForDetail.name) : quotaSettings.defaultMaxDailyQuota}
        onQuickAssign={installerName => {
          setBulkTargetInstaller(installerName);
          setIsBulkAssignModalOpen(true);
        }}
      />

      {/* ============================================================ */}
      {/* MODAL 6: UPLOAD ASSIGN WO MODAL                             */}
      {/* ============================================================ */}
      <UploadAssignModal
        isOpen={isUploadAssignModalOpen}
        onClose={() => setIsUploadAssignModalOpen(false)}
        contractorTickets={contractorTickets}
        myInstallers={myInstallers}
        onExecuteBulkAssign={async assignments => {
          if (!canAssignOrReassign) {
            toast.error('Hanya akun dengan peran Leader atau Superadmin yang berwenang melakukan assign teknisi.', 'Akses Ditolak');
            return;
          }
          const runUploadAssign = async (
            items: typeof assignments,
            overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string }
          ) => {
            if (assignInFlightRef.current || isSubmittingAssign) return;
            assignInFlightRef.current = true;
            setIsSubmittingAssign(true);
            try {
              await withFloatingLoading('leader_upload_assign', 'Menyimpan penugasan dari unggahan...', async () => {
                let okCount = 0;
                let failCount = 0;
                const conflictedItems: typeof assignments = [];
                let firstConflict: { conflict: InstallerLeaveConflictDetails | null; errorMessage: string } | null = null;
                const normStr = (v?: string | null) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
                for (const a of items) {
                  const inst =
                    (a.installerId ? myInstallers.find(u => u.id === a.installerId) : undefined) ||
                    myInstallers.find(
                      u => normStr(u.name) === normStr(a.installerName) || normStr(u.username) === normStr(a.installerName)
                    );
                  const r = await assignTicketPersonnel(
                    a.ticketId,
                    currentUser.name,
                    inst?.name || a.installerName,
                    a.installerId || inst?.id,
                    a.slotTime,
                    overrideOpts
                  );
                  if (r.success) {
                    okCount += r.count || 1;
                  } else {
                    const lc = extractInstallerLeaveConflict(r, {
                      installerId: a.installerId || inst?.id,
                      installerName: inst?.name || a.installerName,
                      scheduleDate,
                      workOrderId: a.ticketId
                    });
                    if (lc.isConflict && !overrideOpts?.leaveOverride) {
                      conflictedItems.push(a);
                      if (!firstConflict) firstConflict = { conflict: lc.conflict, errorMessage: lc.errorMessage };
                    } else {
                      failCount += 1;
                    }
                  }
                }
                if (conflictedItems.length > 0 && firstConflict) {
                  setLeaveConflictModal({
                    isOpen: true,
                    conflict: firstConflict.conflict,
                    errorMessage: firstConflict.errorMessage,
                    isSubmitting: false,
                    retryAction: async overrideReason => {
                      await runUploadAssign(conflictedItems, {
                        leaveOverride: true,
                        leaveOverrideReason: overrideReason
                      });
                    }
                  });
                  if (okCount > 0) {
                    triggerNotice('warning', `${okCount} WO berhasil disimpan; ${conflictedItems.length} WO tertahan karena teknisi libur/cuti.`);
                  }
                  return;
                }
                if (failCount === 0 && okCount > 0) {
                  triggerNotice('success', `Berhasil menyimpan penugasan untuk ${okCount} Work Order.`);
                } else if (failCount > 0) {
                  triggerNotice('error', `${okCount} WO berhasil disimpan, ${failCount} gagal disimpan ke server.`);
                }
              });
            } finally {
              assignInFlightRef.current = false;
              setIsSubmittingAssign(false);
            }
          };
          await runUploadAssign(assignments);
        }}
      />

      {/* ============================================================ */}
      {/* MODAL 7: 2-STEP REASSIGN WO MODAL (LEADER / SUPERADMIN)      */}
      {/* ============================================================ */}
      <LeaderTwoStepReassignModal
        isOpen={Boolean(reassignModalState.isOpen && reassignModalState.ticket)}
        onClose={() =>
          setReassignModalState(prev => (prev.isSubmitting ? prev : { ...prev, isOpen: false }))
        }
        ticket={reassignModalState.ticket}
        technicians={technicianSummaries}
        quotaConfig={quotaSettings}
        currentUser={currentUser}
        displayContractor={displayContractor}
        displayArea={displayArea}
        isLeaderRole={canAssignOrReassign}
        isSubmitting={reassignModalState.isSubmitting}
        isLoadingInstallers={isDataLoading}
        quotaUnavailableReason={isLeaderQuotaUnavailable ? quotaUnavailableReason : null}
        onConfirmReassign={handleConfirmTwoStepReassign}
      />

      {/* ============================================================ */}
      {/* MODAL 8: DAILY LIMIT SETTINGS MODAL (SUPERADMIN ONLY)        */}
      {/* ============================================================ */}
      <DailyLimitSettingsModal
        isOpen={isSuperAdminRole && isDailyLimitModalOpen}
        onClose={() => setIsDailyLimitModalOpen(false)}
        quotaConfig={quotaSettings}
        technicians={technicianSummaries}
        contractorName={effectiveQuotaContractor}
        canManageQuota={isSuperAdminRole}
        isSaving={isSavingQuota}
        onSave={async nextConfig => {
          await saveQuotaSettings(nextConfig);
          setIsDailyLimitModalOpen(false);
        }}
      />

      {/* ============================================================ */}
      {/* MODAL 9: BULK REASSIGN MODAL                                 */}
      {/* ============================================================ */}
      <BulkReassignModal
        isOpen={isBulkReassignModalOpen}
        onClose={() => setIsBulkReassignModalOpen(false)}
        eligibleTickets={activeAssignedEligibleForReassign}
        initialSelectedIds={selectedTicketIds}
        technicians={technicianSummaries}
        isLeaderRole={canAssignOrReassign}
        isSubmitting={isSubmittingBulkReassign}
        isLoadingInstallers={isDataLoading}
        enforceStrictLimit={!isLeaderQuotaUnavailable && quotaSettings.enforceStrictLimit}
        onExecute={handleExecuteBulkReassignModal}
      />

      {/* ============================================================ */}
      {/* MODAL 10: AUDIT TRAIL REASSIGN LENGKAP                       */}
      {/* ============================================================ */}
      <AssignmentAuditTrailModal
        isOpen={isAuditTrailModalOpen}
        onClose={() => setIsAuditTrailModalOpen(false)}
        entries={mergedAuditFeed}
        contractorName={displayContractor}
      />

      {/* ============================================================ */}
      {/* MODAL 11: KONFLIK CUTI/LIBUR TEKNISI (409 INSTALLER_ON_LEAVE)*/}
      {/* ============================================================ */}
      <LeaveOverrideConfirmModal
        isOpen={Boolean(leaveConflictModal?.isOpen)}
        conflict={leaveConflictModal?.conflict || null}
        errorMessage={leaveConflictModal?.errorMessage || ''}
        userRole={currentUser.role}
        submitting={Boolean(leaveConflictModal?.isSubmitting)}
        onClose={() => {
          if (!leaveConflictModal?.isSubmitting) setLeaveConflictModal(null);
        }}
        onConfirmOverride={async overrideReason => {
          if (!leaveConflictModal) return;
          const retry = leaveConflictModal.retryAction;
          setLeaveConflictModal(prev => (prev ? { ...prev, isSubmitting: true } : prev));
          try {
            setLeaveConflictModal(null);
            await retry(overrideReason);
          } catch {
            setLeaveConflictModal(prev => (prev ? { ...prev, isSubmitting: false } : prev));
          }
        }}
      />
    </div>
  );
};
