import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudDownload,
  Copy,
  Download,
  Eye,
  FileCheck2,
  Filter,
  GitBranch,
  ListFilter,
  MapPin,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAnimation } from '../../context/AnimationContext';
import { Ticket, WOKpiFilterKey, WOKpiSummary } from '../../types/index.ts';
import {
  computeClientKpiSummary,
  getTicketCanonicalApprovalStatus,
  getTicketCanonicalReportStatus,
  isTicketAssigned,
  isTicketCheckedIn,
  isKpiSummaryMatchedCanonical,
  isTicketClosed,
  matchesContractorAndAreaFilterCanonical,
  resolveKpiFreshnessStatus
} from '../../services/woLifecycleService';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { buildGoogleMapsSearchUrl, isValidCoordinatePair } from '../../services/mapsService';
import { StatusAgentBadge, StatusApprovalBadge, StatusInstallerBadge } from '../common/Badge';
import {
  HeaderSearchPopover,
  HeaderCategoryDropdown,
  HeaderSortButton,
  TableResetFilterButton
} from '../common/InteractiveTableHeader';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';
import { ActionDropdownMenu, DropdownActionItem } from '../common/ActionDropdownMenu';
import { AnimatedCount } from '../common/AnimatedCount';

interface StitchOpsCommandCenterProps {
  onNavigate: (tab: string) => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onDrillDown: (filterKey: WOKpiFilterKey, filters?: { contractor?: string; area?: string }) => void;
}

const FEED_PAGE_SIZE = 6;

function getInitials(name?: string): string {
  if (!name) return '--';
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '--';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getTicketHouseGeotagInfo(ticket: Ticket): {
  verified: boolean;
  label: string;
  sublabel: string;
  tone: 'emerald' | 'amber' | 'neutral';
} {
  const houseSlot = ticket.technicalReport?.photoSlots?.find(s => s.slotKey === 'customer_house');
  const hl = ticket.houseLocation;
  const rx = ticket.rosetRedamanDbm ?? ticket.technicalReport?.opticalPowerRx ?? ticket.technicalReport?.opticalPowerDbm;
  const rxLabel = rx !== undefined && rx !== null && String(rx).trim() !== '' ? `Rx: ${rx} dBm` : '';

  const hasValidGeo =
    hl?.geotagStatus === 'valid' ||
    houseSlot?.geotagStatus === 'valid' ||
    (isValidCoordinatePair(hl?.latitude, hl?.longitude)) ||
    (isValidCoordinatePair(houseSlot?.latitude, houseSlot?.longitude));

  const accuracy = hl?.accuracyMeters ?? houseSlot?.gpsAccuracyMeters;
  const accuracyLabel =
    typeof accuracy === 'number' && Number.isFinite(accuracy) ? `±${Math.round(accuracy)}m` : '';

  const photoCount = Array.isArray(ticket.technicalReport?.photoSlots)
    ? ticket.technicalReport!.photoSlots.length
    : Array.isArray(ticket.technicalReport?.photos)
    ? ticket.technicalReport!.photos.length
    : ticket.photoEvidenceCount || 0;

  if (hasValidGeo) {
    return {
      verified: true,
      label: photoCount > 0 ? `Geotag Valid (${photoCount} Foto)` : 'Geotag Valid',
      sublabel: [rxLabel, accuracyLabel].filter(Boolean).join(' · ') || 'Koordinat terverifikasi',
      tone: 'emerald'
    };
  }

  if (hl?.geotagStatus === 'weak' || hl?.geotagStatus === 'gallery_unverified' || houseSlot?.geotagStatus === 'weak') {
    return {
      verified: false,
      label: 'Geotag Perlu Cek',
      sublabel: [rxLabel, accuracyLabel || 'Akurasi GPS rendah'].filter(Boolean).join(' · '),
      tone: 'amber'
    };
  }

  if (rxLabel || photoCount > 0) {
    return {
      verified: false,
      label: photoCount > 0 ? `${photoCount} Foto Terlampir` : 'Optical Tercatat',
      sublabel: rxLabel || 'Menunggu validasi GPS rumah',
      tone: 'neutral'
    };
  }

  return {
    verified: false,
    label: 'Belum Geotag',
    sublabel: ticket.slotTime ? `Slot: ${ticket.slotTime}` : 'Menunggu Check-in lapangan',
    tone: 'neutral'
  };
}

export const StitchOpsCommandCenter: React.FC<StitchOpsCommandCenterProps> = ({
  onNavigate,
  onSelectTicket,
  onDrillDown
}) => {
  const {
    currentUser,
    users,
    scopedTickets,
    kpiSummary,
    kpiError,
    overdueSummary,
    isKpiLoading,
    isDataLoading,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    activeKpiDrilldown,
    setKpiContractorFilter,
    setKpiAreaFilter,
    refreshKpiSummary,
    refreshDatabaseData,
    toast
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const { triggerRefresh } = useAnimation();

  const [searchQuery, setSearchQuery] = useState('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [techFilter, setTechFilter] = useState('ALL');
  const [statusFeedFilter, setStatusFeedFilter] = useState('ALL');
  const [feedSort, setFeedSort] = useState<SortState>({ column: null, direction: null });
  const [leaderFilter, setLeaderFilter] = useState('ALL');
  const [priorityOnly, setPriorityOnly] = useState(false);
  const [showUnassignedOnly, setShowUnassignedOnly] = useState(false);
  const [feedPage, setFeedPage] = useState(1);
  const [isSyncing, setIsSyncing] = useState(false);

  const canVerifyReports = currentUser.role === 'super_admin' || currentUser.role === 'dispatch';
  const canAssignTech = currentUser.role === 'super_admin' || currentUser.role === 'leader';

  // All non-deleted, non-archived tickets for todayWIB within user's RBAC scope
  const baseTodayTickets = useMemo(() => {
    return (scopedTickets || []).filter(t => {
      if (!t || t.isDeleted || t.isArchived) return false;
      return getTicketAppointmentDate(t) === todayWIB;
    });
  }, [scopedTickets, todayWIB]);

  const leaderOptions = useMemo(() => {
    const set = new Set<string>();
    (users || []).forEach(u => {
      if (u.role === 'leader' && u.active !== false && u.name) {
        set.add(u.name.trim());
      }
    });
    baseTodayTickets.forEach(t => {
      const l = String(t.leaderName || '').trim();
      if (l) set.add(l);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [users, baseTodayTickets]);

  // Filtered today tickets (respects Vendor, Area, Leader, Search)
  const filteredTodayTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseTodayTickets.filter(t => {
      if (!matchesContractorAndAreaFilterCanonical(t, kpiContractorFilter, kpiAreaFilter)) {
        return false;
      }
      if (leaderFilter !== 'ALL') {
        const l = String(t.leaderName || '').trim().toLowerCase();
        if (l !== leaderFilter.trim().toLowerCase()) return false;
      }
      if (q) {
        const haystack = [
          t.woNumber,
          t.idCustomer,
          t.customerName,
          t.oltCode,
          t.fatCode,
          t.fdtCode,
          t.clusterName,
          t.area,
          t.installerName,
          t.streetName,
          t.address
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [baseTodayTickets, kpiContractorFilter, kpiAreaFilter, leaderFilter, searchQuery]);

  const isBackendSummaryMatched = useMemo(
    () =>
      Boolean(
        kpiSummary &&
          isKpiSummaryMatchedCanonical(kpiSummary, {
            dateWIB: todayWIB,
            scopeRole: currentUser.role,
            scopeUserId: currentUser.id,
            scopeContractorId: currentUser.contractorId,
            scopeContractor: currentUser.contractor,
            scopeArea: currentUser.area,
            contractorFilter: kpiContractorFilter,
            areaFilter: kpiAreaFilter
          })
      ),
    [kpiSummary, todayWIB, currentUser, kpiContractorFilter, kpiAreaFilter]
  );

  const freshnessStatus = useMemo(
    () =>
      resolveKpiFreshnessStatus({
        kpiSummary,
        kpiError,
        isMatchedFilter: isBackendSummaryMatched,
        hasLocalTickets: (scopedTickets || []).length > 0,
        isRefreshing: Boolean(isKpiLoading)
      }),
    [kpiSummary, kpiError, isBackendSummaryMatched, scopedTickets, isKpiLoading]
  );

  const isKpiHardError = freshnessStatus === 'ERROR';
  const activeFilterKey = !isKpiHardError ? activeKpiDrilldown?.filterKey : undefined;

  // Authoritative summary when no local-only filters (search/leaderFilter) override it; otherwise live filtered computation
  const effectiveSummary: WOKpiSummary = useMemo(() => {
    const hasLocalOnlyFilter = searchQuery.trim() !== '' || leaderFilter !== 'ALL';
    if (!hasLocalOnlyFilter) {
      if (isBackendSummaryMatched && kpiSummary) {
        return kpiSummary;
      }
      return computeClientKpiSummary(scopedTickets, currentUser, {
        dateWIB: todayWIB,
        contractorFilter: kpiContractorFilter,
        areaFilter: kpiAreaFilter
      });
    }
    return computeClientKpiSummary(filteredTodayTickets, currentUser, {
      dateWIB: todayWIB,
      contractorFilter: 'ALL',
      areaFilter: 'ALL'
    });
  }, [
    searchQuery,
    leaderFilter,
    isBackendSummaryMatched,
    kpiSummary,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    scopedTickets,
    currentUser,
    filteredTodayTickets
  ]);

  const c = effectiveSummary.counts;

  // Derived real metrics from filteredTodayTickets & users
  const telemetry = useMemo(() => {
    const total = c.totalToday;
    const assignedPct = !isKpiHardError && total > 0 ? Math.round((c.assigned / total) * 1000) / 10 : null;
    const completedCount = c.approvedDone ?? 0;
    const approvalPct = !isKpiHardError && total > 0 ? Math.round((c.approved / total) * 1000) / 10 : null;
    const completionPct = !isKpiHardError && total > 0 ? Math.round((completedCount / total) * 1000) / 10 : null;

    // Geotag verified count among checked-in or reported tickets
    const checkedInTickets = filteredTodayTickets.filter(t => isTicketCheckedIn(t));
    const geotagVerifiedCount = filteredTodayTickets.filter(t => getTicketHouseGeotagInfo(t).verified).length;
    const rawGeotagPct =
      checkedInTickets.length > 0
        ? Math.min(100, Math.round((geotagVerifiedCount / checkedInTickets.length) * 100))
        : total > 0 && geotagVerifiedCount > 0
        ? Math.min(100, Math.round((geotagVerifiedCount / total) * 100))
        : null;
    const geotagPct = isKpiHardError ? null : rawGeotagPct;

    // Top unassigned area/cluster
    const unassignedAreaCounts = new Map<string, number>();
    filteredTodayTickets.forEach(t => {
      if (!isTicketAssigned(t)) {
        const key = String(t.clusterName || t.area || 'Area Umum').trim();
        unassignedAreaCounts.set(key, (unassignedAreaCounts.get(key) || 0) + 1);
      }
    });
    const topUnassigned = Array.from(unassignedAreaCounts.entries()).sort((a, b) => b[1] - a[1])[0];

    // Average workDurationMinutes from tickets that actually have duration
    const durations = filteredTodayTickets
      .map(t => Number(t.workDurationMinutes))
      .filter(n => Number.isFinite(n) && n > 0);
    const avgDurationMinutes =
      durations.length > 0 ? durations.reduce((acc, v) => acc + v, 0) / durations.length : null;

    // Average waiting time (minutes) for BUTUH APPROVAL queue
    const nowMs = Date.now();
    const approvalWaits = filteredTodayTickets
      .filter(t => getTicketCanonicalApprovalStatus(t) === 'BUTUH APPROVAL')
      .map(t => {
        const ts = t.progressReports?.[0]?.timestamp || t.technicalReport?.submittedAt || t.updatedAt;
        const parsed = ts ? new Date(ts).getTime() : NaN;
        if (Number.isNaN(parsed)) return null;
        return Math.max(0, Math.round((nowMs - parsed) / 60000));
      })
      .filter((v): v is number => v !== null);
    const avgApprovalWaitMin =
      approvalWaits.length > 0
        ? Math.round(approvalWaits.reduce((acc, v) => acc + v, 0) / approvalWaits.length)
        : null;

    // Active technicians today vs total active installer accounts
    const totalInstallers = (users || []).filter(u => u.role === 'installer' && u.active !== false).length;
    const activeTechSet = new Set(
      filteredTodayTickets
        .map(t => String(t.installerName || t.installerId || '').trim().toLowerCase())
        .filter(Boolean)
    );

    // Distinct OLT & FAT infrastructure counts in today's filtered tickets
    const oltSet = new Set<string>();
    const fatSet = new Set<string>();
    filteredTodayTickets.forEach(t => {
      if (t.oltCode && String(t.oltCode).trim()) oltSet.add(String(t.oltCode).trim());
      const fat = t.fatCode || t.fat;
      if (fat && String(fat).trim()) fatSet.add(String(fat).trim());
    });

    const totalReported = c.reportComplete + c.reportPending + c.reportReschedule + c.reportCancel;
    const mappedCount = Math.max(0, c.totalToday - c.unmappedDistribution);

    // 7-bar sparkline relative heights
    const sparkStages = [
      c.totalToday,
      c.assigned,
      c.checkedInProgress,
      totalReported,
      c.butuhApproval,
      c.approved,
      c.closed
    ];
    const maxSpark = Math.max(1, ...sparkStages);
    const sparkHeights = sparkStages.map(v => Math.max(14, Math.round((v / maxSpark) * 100)));

    return {
      assignedPct,
      completedCount,
      approvalPct,
      completionPct,
      geotagVerifiedCount,
      geotagPct,
      topUnassigned,
      avgDurationMinutes,
      avgApprovalWaitMin,
      totalInstallers,
      activeInstallers: activeTechSet.size,
      oltCount: oltSet.size,
      fatCount: fatSet.size,
      totalReported,
      mappedCount,
      sparkHeights
    };
  }, [c, filteredTodayTickets, users, isKpiHardError]);

  const feedTechOptions = useMemo(() => {
    const set = new Set<string>();
    filteredTodayTickets.forEach(t => {
      if (t.installerName && String(t.installerName).trim()) {
        set.add(String(t.installerName).trim());
      }
    });
    return [
      { value: '__UNASSIGNED__', label: 'Belum Assign' },
      ...Array.from(set).sort().map(name => ({ value: name, label: name }))
    ];
  }, [filteredTodayTickets]);

  // Critical WO Feed sorting & priority filtering
  const feedTickets = useMemo(() => {
    const priorityRank = (t: Ticket): number => {
      const app = getTicketCanonicalApprovalStatus(t);
      if (app === 'BUTUH APPROVAL') return 0;
      if (app === 'REVISION') return 1;
      if (!isTicketAssigned(t)) return 2;
      if (isTicketCheckedIn(t) && !isTicketClosed(t)) return 3;
      const rep = getTicketCanonicalReportStatus(t);
      if (rep === 'PENDING' || rep === 'RESCHEDULE') return 4;
      return 5;
    };

    const qCust = customerSearchQuery.trim().toLowerCase();
    let list = filteredTodayTickets.filter(t => {
      if (showUnassignedOnly && isTicketAssigned(t)) return false;
      if (priorityOnly && priorityRank(t) > 3) return false;
      if (qCust) {
        const hay = [t.customerName, t.idCustomer, t.streetName, t.address, t.clusterName, t.area]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(qCust)) return false;
      }
      if (techFilter === '__UNASSIGNED__' && isTicketAssigned(t)) return false;
      if (techFilter !== 'ALL' && techFilter !== '__UNASSIGNED__') {
        if (String(t.installerName || '').trim() !== techFilter) return false;
      }
      if (statusFeedFilter !== 'ALL') {
        const app = getTicketCanonicalApprovalStatus(t);
        if (statusFeedFilter === 'BUTUH_APPROVAL' && app !== 'BUTUH APPROVAL') return false;
        if (statusFeedFilter === 'APPROVED' && app !== 'APPROVED') return false;
        if (statusFeedFilter === 'REVISION' && app !== 'REVISION') return false;
        if (statusFeedFilter === 'CHECKED_IN' && !isTicketCheckedIn(t)) return false;
        if (statusFeedFilter === 'CLOSED' && !isTicketClosed(t)) return false;
      }
      return true;
    });

    if (feedSort.column && feedSort.direction) {
      return sortDataArray(list, feedSort.column, feedSort.direction, (row, key) => {
        if (key === 'woNumber') return row.woNumber;
        if (key === 'customerName') return row.customerName;
        if (key === 'installerName') return row.installerName || null;
        if (key === 'status') return getTicketCanonicalApprovalStatus(row) || row.statusWOInstaller || null;
        if (key === 'geotag') return getTicketHouseGeotagInfo(row).label;
        return null;
      });
    }

    return list.slice().sort((a, b) => {
      const diff = priorityRank(a) - priorityRank(b);
      if (diff !== 0) return diff;
      return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
    });
  }, [filteredTodayTickets, priorityOnly, showUnassignedOnly, customerSearchQuery, techFilter, statusFeedFilter, feedSort]);

  const totalFeedPages = Math.max(1, Math.ceil(feedTickets.length / FEED_PAGE_SIZE));
  const safeFeedPage = Math.min(feedPage, totalFeedPages);
  const pagedFeedTickets = useMemo(() => {
    const start = (safeFeedPage - 1) * FEED_PAGE_SIZE;
    return feedTickets.slice(start, start + FEED_PAGE_SIZE);
  }, [feedTickets, safeFeedPage]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    customerSearchQuery.trim() !== '' ||
    techFilter !== 'ALL' ||
    statusFeedFilter !== 'ALL' ||
    Boolean(feedSort.direction) ||
    kpiContractorFilter !== 'ALL' ||
    kpiAreaFilter !== 'ALL' ||
    leaderFilter !== 'ALL' ||
    showUnassignedOnly ||
    priorityOnly;

  const activeFeedHeaderCount =
    (searchQuery.trim() ? 1 : 0) +
    (customerSearchQuery.trim() ? 1 : 0) +
    (techFilter !== 'ALL' ? 1 : 0) +
    (statusFeedFilter !== 'ALL' ? 1 : 0) +
    (feedSort.direction ? 1 : 0) +
    (kpiContractorFilter !== 'ALL' ? 1 : 0) +
    (kpiAreaFilter !== 'ALL' ? 1 : 0) +
    (leaderFilter !== 'ALL' ? 1 : 0) +
    (showUnassignedOnly ? 1 : 0) +
    (priorityOnly ? 1 : 0);

  const handleResetFilters = () => {
    setSearchQuery('');
    setCustomerSearchQuery('');
    setTechFilter('ALL');
    setStatusFeedFilter('ALL');
    setFeedSort({ column: null, direction: null });
    setKpiContractorFilter('ALL');
    setKpiAreaFilter('ALL');
    setLeaderFilter('ALL');
    setPriorityOnly(false);
    setShowUnassignedOnly(false);
    setFeedPage(1);
  };

  const handleForceResync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      await triggerRefresh(
        async () => {
          await Promise.all([refreshDatabaseData(), refreshKpiSummary()]);
        },
        'Refreshing Operations...',
        `Menyinkronkan data operasional ${todayWIB}`,
        { mode: 'banner' }
      );
      toast.success(`Data operasional ${todayWIB} berhasil disinkronkan.`);
    } catch {
      toast.error('Gagal menyinkronkan data operasional.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportMatrix = () => {
    try {
      const errKpi = 'Tidak tersedia (KPI ERROR)';
      const kpiRows = [
        { Metric: 'Operational Date (WIB)', Value: todayWIB },
        { Metric: 'KPI Freshness Status', Value: freshnessStatus },
        { Metric: 'Vendor Filter', Value: kpiContractorFilter },
        { Metric: 'Area Filter', Value: kpiAreaFilter },
        { Metric: 'Leader Filter', Value: leaderFilter },
        { Metric: 'Total WO Today', Value: isKpiHardError ? errKpi : c.totalToday },
        { Metric: 'Assigned to Tech', Value: isKpiHardError ? errKpi : c.assigned },
        { Metric: 'Unassigned Buffer', Value: isKpiHardError ? errKpi : c.unassigned },
        { Metric: 'Checked-In / Progress', Value: isKpiHardError ? errKpi : c.checkedInProgress },
        { Metric: 'Butuh Approval', Value: isKpiHardError ? errKpi : c.butuhApproval },
        { Metric: 'Approved (Total)', Value: isKpiHardError ? errKpi : c.approved },
        { Metric: 'Approved - Done', Value: isKpiHardError ? errKpi : c.approvedDone },
        { Metric: 'Approved - Pending', Value: isKpiHardError ? errKpi : c.approvedPending },
        { Metric: 'Approved - Reschedule', Value: isKpiHardError ? errKpi : c.approvedReschedule },
        { Metric: 'Approved - Cancel', Value: isKpiHardError ? errKpi : c.approvedCancel },
        { Metric: 'Approval Rate (%)', Value: isKpiHardError ? errKpi : telemetry.approvalPct ?? '—' },
        { Metric: 'Completion Rate (%)', Value: isKpiHardError ? errKpi : telemetry.completionPct ?? '—' },
        { Metric: 'Closed', Value: isKpiHardError ? errKpi : c.closed },
        { Metric: 'Perlu Revisi', Value: isKpiHardError ? errKpi : c.revisionRejected },
        { Metric: 'Report Pending', Value: isKpiHardError ? errKpi : c.reportPending },
        { Metric: 'Report Reschedule', Value: isKpiHardError ? errKpi : c.reportReschedule },
        { Metric: 'Report Cancel', Value: isKpiHardError ? errKpi : c.reportCancel }
      ];

      const woRows = filteredTodayTickets.map(t => ({
        WO_Number: t.woNumber,
        Customer_ID: t.idCustomer,
        Customer_Name: t.customerName,
        Vendor: t.contactorName || t.contractorName || '-',
        Area: t.area || '-',
        Cluster: t.clusterName || '-',
        Leader: t.leaderName || '-',
        Installer: t.installerName || 'Unassigned',
        OLT_Code: t.oltCode || '-',
        FAT_Code: t.fatCode || t.fat || '-',
        Status_Agent: t.statusWOAgent,
        Status_Installer: t.statusWOInstaller,
        Approval_Status: t.approvalStatus || 'NONE',
        Geotag_Status: getTicketHouseGeotagInfo(t).label,
        Roset_dBm: t.rosetRedamanDbm ?? '-',
        Appointment_Date: getTicketAppointmentDate(t) || todayWIB,
        Slot_Time: t.slotTime || '-'
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpiRows), 'KPI_Summary');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(woRows), 'Work_Orders');
      XLSX.writeFile(wb, `MoraJaws_Ops_Matrix_${todayWIB}.xlsx`);
      toast.success(`Export Matrix (${woRows.length} WO) berhasil diunduh.`);
    } catch (err) {
      console.error('Export error:', err);
      toast.error('Gagal mengekspor matriks WO.');
    }
  };

  // Lifecycle pipeline progression percentage (based on active downstream volume; 0 when ERROR)
  const pipelineFillPct = useMemo(() => {
    if (isKpiHardError || c.totalToday === 0) return 0;
    if (c.closed > 0 || c.approved > 0) return 100;
    if (c.butuhApproval > 0) return 83;
    if (telemetry.totalReported > 0) return 67;
    if (c.checkedInProgress > 0) return 52;
    if (c.assigned > 0) return 35;
    if (telemetry.mappedCount > 0) return 18;
    return 8;
  }, [c, telemetry, isKpiHardError]);

  const topVendorLoad = effectiveSummary.byVendor[0];
  const vendorLoadPct =
    !isKpiHardError && topVendorLoad && c.totalToday > 0
      ? Math.min(100, Math.round((topVendorLoad.total / c.totalToday) * 100))
      : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 1. Compact Leader Filter & Export Bar (Primary Import/Sync/Health controls live in DashboardCommandHub above) */}
      <div className="rounded-2xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)] px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-sm font-bold text-[var(--mj-text-primary)] tracking-tight">
            Filter Leader &amp; Export Matriks
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1 sm:flex-none">
            <select
              aria-label="Filter Leader"
              value={leaderFilter}
              onChange={e => {
                setLeaderFilter(e.target.value);
                setFeedPage(1);
              }}
              className="w-full pl-3 pr-8 py-2 min-h-[44px] sm:min-h-[36px] bg-[var(--mj-surface-subtle)] rounded-xl text-xs font-medium text-[var(--mj-text-primary)] border border-[var(--mj-border-default)] focus:outline-none focus:ring-2 focus:ring-[var(--mj-brand-primary)]/35 appearance-none cursor-pointer"
            >
              <option value="ALL">Semua Leader / Korlap</option>
              {leaderOptions.map(l => (
                <option key={l} value={l}>
                  Lead: {l}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-[var(--mj-text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <button
            type="button"
            onClick={handleExportMatrix}
            className="btn-3d-lilac px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Matrix</span>
          </button>

          <button
            type="button"
            onClick={handleForceResync}
            disabled={isSyncing || isKpiLoading}
            className="btn-3d-primary px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing || isKpiLoading ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Menyinkronkan...' : 'Force Resync'}</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              title="Reset semua filter"
              className="btn-3d-lilac px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold cursor-pointer shrink-0"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 2. Unique Operational Highlights (Geotag Node Telemetry & Overdue Alert — non-duplicate KPIs) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3 lg:gap-3.5">
        {(() => {
          const isGeoSelected = !showLoadingPlaceholder && activeFilterKey === 'checked_in_progress';
          return (
            <button
              type="button"
              disabled={showLoadingPlaceholder}
              aria-current={isGeoSelected ? 'location' : undefined}
              aria-busy={showLoadingPlaceholder || undefined}
              data-selected={isGeoSelected ? 'true' : undefined}
              onClick={() => onDrillDown('checked_in_progress')}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive text-left flex items-center justify-between gap-3 cursor-pointer ${
                isGeoSelected ? 'mj-stitch-kpi-card--selected' : ''
              } ${showLoadingPlaceholder ? 'mj-stitch-kpi-card--loading' : ''}`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`mj-title-sm leading-snug ${isGeoSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-secondary)]'}`}>
                    Geotag &amp; Optical Node Telemetry
                  </span>
                  {!isKpiHardError && (
                    <span
                      data-testid="ops-geotag-pct-badge"
                      className="px-1.5 py-0.5 rounded-md bg-[var(--mj-status-info-bg)] border border-[var(--mj-status-info-border)] text-[var(--mj-status-info-text)] text-[10.5px] font-semibold tabular-nums"
                    >
                      Geotag <AnimatedCount value={telemetry.geotagPct} suffix="%" isLoading={showLoadingPlaceholder} />
                    </span>
                  )}
                  {isGeoSelected && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold whitespace-nowrap">
                      <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[11px] sm:text-[12px]">check_circle</span>
                      <span>Dipilih</span>
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className={`font-display text-xl sm:text-[24px] leading-tight font-extrabold tabular-nums ${isGeoSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                    <AnimatedCount value={telemetry.geotagVerifiedCount} suffix=" Foto Rumah" isLoading={showLoadingPlaceholder} />
                  </span>
                  <span className="mj-body-sm font-medium text-[var(--mj-text-muted)]">
                    {isKpiHardError ? 'valid GPS (data lokal)' : 'valid GPS'}
                  </span>
                </div>
                <div className="mj-body-sm font-medium text-[var(--mj-text-secondary)] tabular-nums">
                  <AnimatedCount value={telemetry.oltCount} suffix=" OLT" isLoading={showLoadingPlaceholder} /> · <AnimatedCount value={telemetry.fatCount} suffix=" FAT" isLoading={showLoadingPlaceholder} />
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] border flex items-center justify-center transition-colors ${
                    isGeoSelected
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : 'bg-[var(--mj-status-info-bg)] border-[var(--mj-status-info-border)] text-[var(--mj-status-info-text)]'
                  }`}
                >
                  <Camera className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                </span>
                {!isGeoSelected && (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px]">
                    arrow_outward
                  </span>
                )}
              </div>
            </button>
          );
        })()}

        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('overdue_wo')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              if (e.target !== e.currentTarget) return;
              e.preventDefault();
              onNavigate('overdue_wo');
            }
          }}
          className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex items-center justify-between gap-3 cursor-pointer text-left ${
            overdueSummary.totalOverdue > 0
              ? 'bg-[var(--mj-status-danger-surface)] mj-stitch-kpi-card--action-danger'
              : ''
          }`}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 mj-title-sm text-[var(--mj-text-secondary)]">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  overdueSummary.totalOverdue > 0
                    ? 'bg-[var(--mj-status-danger-dot)]'
                    : 'bg-[var(--mj-status-success-dot)]'
                }`}
              />
              <span>Overdue WO Alert</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-xl sm:text-[24px] leading-tight font-extrabold text-[var(--mj-text-primary)] font-mono tabular-nums">
                <AnimatedCount value={overdueSummary.totalOverdue} isLoading={showLoadingPlaceholder} />
              </span>
              <span className="mj-body-sm font-medium text-[var(--mj-text-muted)]">WO Overdue</span>
            </div>
            <div
              className={`mj-body-sm font-medium tabular-nums ${
                overdueSummary.criticalOverdueGt7Days > 0
                  ? 'text-[var(--mj-status-danger-text)]'
                  : 'text-[var(--mj-text-muted)]'
              }`}
            >
              Critical &gt;7h: <AnimatedCount value={overdueSummary.criticalOverdueGt7Days} isLoading={showLoadingPlaceholder} />
            </div>
          </div>
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onNavigate('overdue_wo');
            }}
            className="btn-3d-crimson px-3 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            Filter Overdue
          </button>
        </div>
      </div>

      {/* 4. Standard WO Lifecycle Pipeline (7-Stage Interactive Stepper) */}
      <div className="relative rounded-2xl p-3.5 sm:p-4 overflow-hidden bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-3 gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm sm:text-[15px] font-extrabold text-[var(--mj-text-primary)]">
                Standard WO Lifecycle Pipeline
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-[var(--mj-text-muted)] shrink-0">
            <span
              className={`w-2 h-2 rounded-full ${
                isKpiHardError ? 'bg-[var(--mj-status-danger-dot)]' : 'bg-[var(--mj-status-success-dot)]'
              }`}
            />
            <span>{isKpiHardError ? 'KPI live tidak tersedia (ERROR)' : 'Auto-sync aktif'}</span>
          </div>
        </div>

        <div className="relative py-2 px-1 overflow-x-auto">
          <div className="min-w-[800px] relative">
            {/* Background Connecting Track */}
            <div className="absolute top-[22px] left-12 right-12 h-1 bg-[var(--mj-surface-hover)] rounded-full z-0" />
            {/* Active Progress Track */}
            {!isKpiHardError && pipelineFillPct > 0 && (
              <div
                data-testid="ops-pipeline-progress-track"
                className="absolute top-[22px] left-12 h-1 bg-[var(--mj-brand-primary)] rounded-full z-0 transition-all duration-300"
                style={{ width: `calc(${pipelineFillPct}% - 6rem)` }}
              />
            )}

            <div className="grid grid-cols-7 gap-2 relative z-10">
              {/* Stage 1: Import WO */}
              <button
                type="button"
                aria-current={activeFilterKey === 'total_today' ? 'location' : undefined}
                onClick={() => onDrillDown('total_today')}
                className={`flex flex-col items-center text-center group cursor-pointer rounded-xl p-1 transition-all focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'total_today' ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]' : ''
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center border transition-colors ${
                    activeFilterKey === 'total_today'
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : !isKpiHardError && c.totalToday > 0
                      ? 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border-[var(--mj-status-success-border)]'
                      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-muted)] border-[var(--mj-border-subtle)]'
                  } group-hover:border-[var(--mj-border-accent)]`}
                >
                  <CloudDownload className="w-5 h-5" />
                </div>
                <span className="mt-2 text-[10.5px] font-bold text-[var(--mj-text-primary)] uppercase tracking-wider">
                  1. Import WO
                </span>
                <span className="text-[11.5px] font-bold tabular-nums text-[var(--mj-text-primary)]">
                  <AnimatedCount value={isKpiHardError ? null : c.totalToday} suffix=" Ingested" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--mj-text-muted)] mt-0.5">{todayWIB}</span>
              </button>

              {/* Stage 2: Distribusi Leader */}
              <button
                type="button"
                aria-current={activeFilterKey === 'unmapped_distribution' ? 'location' : undefined}
                onClick={() => onDrillDown('unmapped_distribution')}
                className={`flex flex-col items-center text-center group cursor-pointer rounded-xl p-1 transition-all focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'unmapped_distribution' ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]' : ''
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center border transition-colors ${
                    activeFilterKey === 'unmapped_distribution'
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : !isKpiHardError && telemetry.mappedCount > 0
                      ? 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border-[var(--mj-status-success-border)]'
                      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-muted)] border-[var(--mj-border-subtle)]'
                  } group-hover:border-[var(--mj-border-accent)]`}
                >
                  <Users className="w-5 h-5" />
                </div>
                <span className="mt-2 text-[10.5px] font-bold text-[var(--mj-text-primary)] uppercase tracking-wider">
                  2. Auto Leader
                </span>
                <span className="text-[11.5px] font-bold tabular-nums text-[var(--mj-text-primary)]">
                  <AnimatedCount value={isKpiHardError ? null : telemetry.mappedCount} suffix=" Mapped" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--mj-text-muted)] mt-0.5">
                  {isKpiHardError ? 'KPI tidak tersedia' : c.unmappedDistribution > 0 ? <><AnimatedCount value={c.unmappedDistribution} isLoading={showLoadingPlaceholder} /> Unmapped</> : 'Vendor Routing'}
                </span>
              </button>

              {/* Stage 3: Tech Assignment */}
              <button
                type="button"
                aria-current={activeFilterKey === 'assigned' ? 'location' : undefined}
                onClick={() => onDrillDown('assigned')}
                className={`flex flex-col items-center text-center group cursor-pointer rounded-xl p-1 transition-all focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'assigned' ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]' : ''
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center border transition-colors ${
                    activeFilterKey === 'assigned'
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : !isKpiHardError && c.assigned > 0
                      ? 'bg-[var(--mj-status-assigned-bg)] text-[var(--mj-status-assigned-text)] border-[var(--mj-status-assigned-border)]'
                      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-muted)] border-[var(--mj-border-subtle)]'
                  } group-hover:border-[var(--mj-border-accent)]`}
                >
                  <UserCheck className="w-5 h-5" />
                </div>
                <span className="mt-2 text-[10.5px] font-bold text-[var(--mj-text-primary)] uppercase tracking-wider">
                  3. Assignment
                </span>
                <span className="text-[11.5px] font-bold tabular-nums text-[var(--mj-text-primary)]">
                  <AnimatedCount value={isKpiHardError ? null : c.assigned} suffix=" Assigned" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--mj-text-muted)] mt-0.5">
                  {isKpiHardError ? 'KPI tidak tersedia' : c.unassigned > 0 ? <><AnimatedCount value={c.unassigned} isLoading={showLoadingPlaceholder} /> Buffer</> : 'Penuh'}
                </span>
              </button>

              {/* Stage 4: Check-in & Foto Rumah */}
              <button
                type="button"
                aria-current={activeFilterKey === 'checked_in_progress' ? 'location' : undefined}
                onClick={() => onDrillDown('checked_in_progress')}
                className={`flex flex-col items-center text-center group cursor-pointer rounded-xl p-1 transition-all focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'checked_in_progress' ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]' : ''
                }`}
              >
                <div
                  className={`relative w-11 h-11 rounded-xl flex items-center justify-center border transition-colors ${
                    activeFilterKey === 'checked_in_progress'
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : !isKpiHardError && c.checkedInProgress > 0
                      ? 'bg-[var(--mj-status-info-bg)] text-[var(--mj-status-info-text)] border-[var(--mj-status-info-border)]'
                      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-muted)] border-[var(--mj-border-subtle)]'
                  } group-hover:border-[var(--mj-border-accent)]`}
                >
                  <Camera className="w-5 h-5" />
                  {!isKpiHardError && c.checkedInProgress > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.5 bg-[var(--mj-surface-elevated)] text-[var(--mj-status-info-text)] border border-[var(--mj-status-info-border)] text-[9.5px] leading-none font-bold rounded-full">
                      Aktif
                    </span>
                  )}
                </div>
                <span className="mt-2 text-[10.5px] font-bold text-[var(--mj-text-primary)] uppercase tracking-wider">
                  4. Check-in &amp; Geo
                </span>
                <span className="text-[11.5px] text-[var(--mj-text-primary)] font-bold tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : c.checkedInProgress} suffix=" On-Site" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--mj-text-muted)] mt-0.5">
                  <AnimatedCount value={telemetry.geotagVerifiedCount} suffix=" Foto Rumah" isLoading={showLoadingPlaceholder} />
                </span>
              </button>

              {/* Stage 5: Tech Report */}
              <button
                type="button"
                aria-current={activeFilterKey === 'report_complete' ? 'location' : undefined}
                onClick={() => onDrillDown('report_complete')}
                className={`flex flex-col items-center text-center group cursor-pointer rounded-xl p-1 transition-all focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'report_complete' ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]' : ''
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center border transition-colors ${
                    activeFilterKey === 'report_complete'
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : !isKpiHardError && telemetry.totalReported > 0
                      ? 'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border-[var(--mj-brand-tint-border)]'
                      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-muted)] border-[var(--mj-border-subtle)]'
                  } group-hover:border-[var(--mj-border-accent)]`}
                >
                  <FileCheck2 className="w-5 h-5" />
                </div>
                <span className="mt-2 text-[10.5px] font-bold text-[var(--mj-text-primary)] uppercase tracking-wider">
                  5. Tech Report
                </span>
                <span className="text-[11.5px] text-[var(--mj-text-primary)] font-bold tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : telemetry.totalReported} suffix=" Submitted" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--mj-text-muted)] mt-0.5">
                  Complete: <AnimatedCount value={isKpiHardError ? null : c.reportComplete} isLoading={showLoadingPlaceholder} />
                </span>
              </button>

              {/* Stage 6: Dispatch Verification */}
              <button
                type="button"
                aria-current={activeFilterKey === 'butuh_approval' ? 'location' : undefined}
                onClick={() => onDrillDown('butuh_approval')}
                className={`flex flex-col items-center text-center group cursor-pointer rounded-xl p-1 transition-all focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'butuh_approval' ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]' : ''
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center border transition-colors ${
                    activeFilterKey === 'butuh_approval'
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : !isKpiHardError && c.butuhApproval > 0
                      ? 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border-[var(--mj-status-warning-border)]'
                      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-muted)] border-[var(--mj-border-subtle)]'
                  } group-hover:border-[var(--mj-border-accent)]`}
                >
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <span className="mt-2 text-[10.5px] font-bold text-[var(--mj-text-primary)] uppercase tracking-wider">
                  6. Verification
                </span>
                <span className="text-[11.5px] text-[var(--mj-text-primary)] font-bold tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : c.butuhApproval} suffix=" Pending QA" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--mj-text-muted)] mt-0.5">Dispatch Review</span>
              </button>

              {/* Stage 7: Terminal State */}
              <button
                type="button"
                aria-current={activeFilterKey === 'closed' ? 'location' : undefined}
                onClick={() => onDrillDown('closed')}
                className={`flex flex-col items-center text-center group cursor-pointer rounded-xl p-1 transition-all focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'closed' ? 'bg-[var(--mj-surface-selected)] ring-2 ring-[var(--mj-border-hover)]' : ''
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors ${
                    activeFilterKey === 'closed'
                      ? 'bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] border-transparent'
                      : 'bg-[var(--mj-status-closed-bg)] text-[var(--mj-status-closed-text)] border-[var(--mj-status-closed-border)]'
                  } group-hover:border-[var(--mj-border-accent)]`}
                >
                  <GitBranch className="w-5 h-5" />
                </div>
                <span className="mt-2 text-[10.5px] font-bold text-[var(--mj-text-primary)] uppercase tracking-wider">
                  7. Terminal State
                </span>
                <span className="text-[11.5px] text-[var(--mj-text-primary)] font-bold tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : c.approvedDone} suffix=" Done" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--mj-text-muted)] mt-0.5">
                  Closed: <AnimatedCount value={isKpiHardError ? null : c.closed} isLoading={showLoadingPlaceholder} />
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 5. FTTH Node & Vendor Load */}
      <div className="space-y-3">
        <div className="rounded-2xl p-3.5 sm:p-4 bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)] flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm sm:text-[15px] font-extrabold text-[var(--mj-text-primary)]">
                FTTH Node &amp; Vendor Load
              </h2>
              <p className="text-[11px] text-[var(--mj-text-secondary)]">
                Kapasitas node FAT/OLT &amp; beban mitra
              </p>
            </div>
            <span className="px-2 py-0.5 rounded-lg bg-[var(--mj-brand-tint-bg)] border border-[var(--mj-brand-tint-border)] text-[var(--mj-brand-tint-text)] text-[10.5px] font-bold">
              {isKpiHardError ? 'Mitra: Tidak tersedia' : <AnimatedCount value={effectiveSummary.byVendor.length} suffix=" Mitra" isLoading={showLoadingPlaceholder} />}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs sm:text-sm font-extrabold text-[var(--mj-text-primary)] truncate">
                {isKpiHardError
                  ? 'Beban vendor live tidak tersedia (ERROR)'
                  : topVendorLoad
                  ? topVendorLoad.contractorName
                  : 'Belum ada beban vendor'}
              </span>
              {!isKpiHardError && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--mj-brand-tint-bg)] border border-[var(--mj-brand-tint-border)] text-[var(--mj-brand-tint-text)] text-[10.5px] font-bold shrink-0">
                  Primary Vendor
                </span>
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--mj-text-secondary)] tabular-nums">
              <span>
                Quota:{' '}
                {isKpiHardError ? (
                  'Tidak tersedia'
                ) : topVendorLoad && c.totalToday > 0 ? (
                  <>
                    <AnimatedCount value={topVendorLoad.total} isLoading={showLoadingPlaceholder} /> / <AnimatedCount value={c.totalToday} suffix=" WO" isLoading={showLoadingPlaceholder} />
                  </>
                ) : (
                  <AnimatedCount value={c.totalToday} suffix=" WO" isLoading={showLoadingPlaceholder} />
                )}
              </span>
              <span><AnimatedCount value={telemetry.fatCount} suffix=" FAT Mapped" isLoading={showLoadingPlaceholder} /></span>
            </div>
            <div className="w-full bg-[var(--mj-surface-hover)] h-1.5 rounded-full overflow-hidden">
              {!isKpiHardError && vendorLoadPct !== null && (
                <div
                  data-testid="ops-vendor-load-bar"
                  className="bg-[var(--mj-brand-primary)] h-full rounded-full transition-all duration-300"
                  style={{ width: `${vendorLoadPct}%` }}
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <button
              type="button"
              onClick={() => onDrillDown('total_today')}
              className="p-2.5 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] hover:border-[var(--mj-border-accent)] transition-colors cursor-pointer"
            >
              <div className="text-[10px] font-bold uppercase text-[var(--mj-text-muted)]">ACTIVE FATS</div>
              <div className="font-mono text-lg sm:text-xl font-extrabold text-[var(--mj-text-primary)] mt-0.5 tabular-nums">
                <AnimatedCount value={telemetry.fatCount} isLoading={showLoadingPlaceholder} />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onDrillDown('checked_in_progress')}
              className="p-2.5 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] hover:border-[var(--mj-border-accent)] transition-colors cursor-pointer"
            >
              <div className="text-[10px] font-bold uppercase text-[var(--mj-text-muted)]">OLT ACTIVE</div>
              <div className="font-mono text-lg sm:text-xl font-extrabold text-[var(--mj-text-primary)] mt-0.5 tabular-nums">
                <AnimatedCount value={telemetry.oltCount} isLoading={showLoadingPlaceholder} />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('overdue_wo')}
              className={`p-2.5 rounded-xl border transition-colors cursor-pointer ${
                overdueSummary.totalOverdue > 0
                  ? 'bg-[var(--mj-status-danger-surface)] border-[var(--mj-status-danger-border)] hover:border-[var(--mj-status-danger-text)]'
                  : 'bg-[var(--mj-surface-subtle)] border-[var(--mj-border-subtle)] hover:border-[var(--mj-border-accent)]'
              }`}
            >
              <div className="inline-flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase text-[var(--mj-text-muted)]">
                {overdueSummary.totalOverdue > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-danger-dot)]" />
                )}
                <span className={overdueSummary.totalOverdue > 0 ? 'text-[var(--mj-status-danger-text)]' : ''}>
                  OVERDUE SLA
                </span>
              </div>
              <div className="font-mono text-lg sm:text-xl font-extrabold text-[var(--mj-text-primary)] mt-0.5 tabular-nums">
                <AnimatedCount value={overdueSummary.totalOverdue} isLoading={showLoadingPlaceholder} />
              </div>
            </button>
          </div>

          <div className="pt-2 border-t border-[var(--mj-border-subtle)] flex items-center justify-between text-xs">
            <span className="text-[var(--mj-text-secondary)] truncate">
              Tech Aktif: <AnimatedCount value={telemetry.activeInstallers} isLoading={showLoadingPlaceholder} />/<AnimatedCount value={telemetry.totalInstallers || telemetry.activeInstallers} isLoading={showLoadingPlaceholder} />
            </span>
            <button
              type="button"
              onClick={() => onNavigate('sla_monitoring')}
              className="min-h-[40px] sm:min-h-[30px] px-2 font-bold text-[var(--mj-brand-text)] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>Rebalance Load</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 6. Full-Width Recent Critical WO Operational Feed */}
      <div className="rounded-2xl p-5 sm:p-6 bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] shadow-[var(--mj-shadow-card)] space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[var(--mj-text-primary)]">
              Recent Critical WO Operational Feed
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <TableResetFilterButton
              activeCount={activeFeedHeaderCount}
              onReset={handleResetFilters}
              label="Reset Search/Filter"
            />
            <button
              type="button"
              onClick={() => {
                setShowUnassignedOnly(prev => !prev);
                setFeedPage(1);
              }}
              className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer tabular-nums ${
                showUnassignedOnly ? 'btn-3d-amber' : 'btn-3d-lilac'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Unassigned (<AnimatedCount value={isKpiHardError ? null : c.unassigned} isLoading={showLoadingPlaceholder} />)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPriorityOnly(prev => !prev);
                setFeedPage(1);
              }}
              className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                priorityOnly ? 'btn-3d-primary' : 'btn-3d-lilac'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>Priority Queue</span>
            </button>
            <button
              type="button"
              onClick={handleForceResync}
              disabled={isSyncing}
              className="btn-3d-darkpurple min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Force Sync</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full text-left border-collapse mj-zebra-table">
            <thead>
              <tr className="bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] text-[11px] font-bold uppercase tracking-wider border-y border-[var(--mj-border-subtle)]">
                <th className="py-3 px-3 rounded-l-lg">
                  <HeaderSearchPopover
                    label="WO ID & Node"
                    value={searchQuery}
                    onChange={val => {
                      setSearchQuery(val);
                      setFeedPage(1);
                    }}
                    placeholder="Cari WO, OLT, FAT, Cluster..."
                    sortActive={feedSort.column === 'woNumber' && Boolean(feedSort.direction)}
                    sortDir={feedSort.column === 'woNumber' ? feedSort.direction : null}
                    onCycleSort={() =>
                      setFeedSort(prev => ({
                        column: 'woNumber',
                        direction: prev.column === 'woNumber' ? getNextSortDirection(prev.direction) : 'asc'
                      }))
                    }
                  />
                </th>
                <th className="py-3 px-3">
                  <HeaderSearchPopover
                    label="Pelanggan & Alamat"
                    value={customerSearchQuery}
                    onChange={val => {
                      setCustomerSearchQuery(val);
                      setFeedPage(1);
                    }}
                    placeholder="Cari nama, ID 7 digit, alamat..."
                    sortActive={feedSort.column === 'customerName' && Boolean(feedSort.direction)}
                    sortDir={feedSort.column === 'customerName' ? feedSort.direction : null}
                    onCycleSort={() =>
                      setFeedSort(prev => ({
                        column: 'customerName',
                        direction: prev.column === 'customerName' ? getNextSortDirection(prev.direction) : 'asc'
                      }))
                    }
                  />
                </th>
                <th className="py-3 px-3">
                  <HeaderCategoryDropdown
                    label="Teknisi / Leader"
                    value={techFilter}
                    defaultValue="ALL"
                    allLabel="Semua Teknisi"
                    options={feedTechOptions}
                    onChange={val => {
                      setTechFilter(val);
                      setFeedPage(1);
                    }}
                    sortActive={feedSort.column === 'installerName' && Boolean(feedSort.direction)}
                    sortDir={feedSort.column === 'installerName' ? feedSort.direction : null}
                    onCycleSort={() =>
                      setFeedSort(prev => ({
                        column: 'installerName',
                        direction: prev.column === 'installerName' ? getNextSortDirection(prev.direction) : 'asc'
                      }))
                    }
                  />
                </th>
                <th className="py-3 px-3">
                  <HeaderCategoryDropdown
                    label="Status WO"
                    value={statusFeedFilter}
                    defaultValue="ALL"
                    allLabel="Semua Status"
                    options={[
                      { value: 'BUTUH_APPROVAL', label: 'Butuh Approval' },
                      { value: 'CHECKED_IN', label: 'Checked-In / Progress' },
                      { value: 'REVISION', label: 'Revisi' },
                      { value: 'APPROVED', label: 'Approved' },
                      { value: 'CLOSED', label: 'Closed' }
                    ]}
                    onChange={val => {
                      setStatusFeedFilter(val);
                      setFeedPage(1);
                    }}
                    sortActive={feedSort.column === 'status' && Boolean(feedSort.direction)}
                    sortDir={feedSort.column === 'status' ? feedSort.direction : null}
                    onCycleSort={() =>
                      setFeedSort(prev => ({
                        column: 'status',
                        direction: prev.column === 'status' ? getNextSortDirection(prev.direction) : 'asc'
                      }))
                    }
                  />
                </th>
                <th className="py-3 px-3">
                  <HeaderSortButton
                    label="Foto Rumah & Optical"
                    sortActive={feedSort.column === 'geotag' && Boolean(feedSort.direction)}
                    sortDir={feedSort.column === 'geotag' ? feedSort.direction : null}
                    onCycleSort={() =>
                      setFeedSort(prev => ({
                        column: 'geotag',
                        direction: prev.column === 'geotag' ? getNextSortDirection(prev.direction) : 'asc'
                      }))
                    }
                  />
                </th>
                <th className="py-3 px-3 text-right rounded-r-lg">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--mj-border-subtle)] text-xs">
              {pagedFeedTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[var(--mj-text-muted)]">
                    <div className="font-semibold text-sm text-[var(--mj-text-primary)]">
                      Tidak ada Work Order yang cocok dengan filter aktif
                    </div>
                    <p className="text-xs mt-1">
                      Sesuaikan filter Vendor, Area, Leader, atau matikan filter Unassigned/Priority untuk melihat seluruh tiket.
                    </p>
                  </td>
                </tr>
              ) : (
                pagedFeedTickets.map(ticket => {
                  const approval = getTicketCanonicalApprovalStatus(ticket);
                  const geotag = getTicketHouseGeotagInfo(ticket);
                  const mapsInfo = buildGoogleMapsSearchUrl(ticket);
                  const nodeLabel = [ticket.oltCode, ticket.fatCode || ticket.fat, ticket.clusterName]
                    .filter(Boolean)
                    .slice(0, 2)
                    .join(' • ');
                  const fullAddress =
                    ticket.streetName || ticket.address || ticket.clusterName || ticket.area || '-';

                  const showVerifyAction = approval === 'BUTUH APPROVAL' && canVerifyReports;
                  const showAssignAction = !isTicketAssigned(ticket) && canAssignTech;

                  return (
                    <tr
                      key={ticket.id}
                      className="hover:bg-[var(--mj-surface-hover)]/65 transition-colors"
                    >
                      <td className="py-3.5 px-3 align-top">
                        <button
                          type="button"
                          onClick={() => (onSelectTicket ? onSelectTicket(ticket, 'overview') : onNavigate('tickets'))}
                          className="font-mono font-bold text-[var(--mj-brand-text)] hover:underline text-left cursor-pointer whitespace-nowrap"
                        >
                          {ticket.woNumber}
                        </button>
                        <div className="text-[11px] text-[var(--mj-text-muted)] mt-0.5 truncate max-w-[185px]">
                          {nodeLabel || ticket.area || '-'}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top min-w-[210px] max-w-[280px]">
                        <div className="font-bold text-[var(--mj-text-primary)] truncate">
                          {ticket.customerName}
                        </div>
                        <div className="text-[11px] text-[var(--mj-text-secondary)] leading-snug mt-0.5">
                          {fullAddress}
                        </div>
                        {mapsInfo.url && (
                          <a
                            href={mapsInfo.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--mj-brand-text)] hover:underline mt-0.5"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>View Google Maps Pin</span>
                          </a>
                        )}
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <div className="flex items-center gap-2">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[11px] shrink-0 ${
                              ticket.installerName
                                ? 'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)]'
                                : 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border border-[var(--mj-status-warning-border)]'
                            }`}
                          >
                            {getInitials(ticket.installerName || 'UA')}
                          </div>
                          <div className="min-w-0">
                            <div
                              className={`font-semibold truncate max-w-[140px] ${
                                ticket.installerName
                                  ? 'text-[var(--mj-text-primary)]'
                                  : 'italic text-[var(--mj-status-warning-text)]'
                              }`}
                            >
                              {ticket.installerName || 'BELUM ASSIGN'}
                            </div>
                            <div className="text-[11px] text-[var(--mj-text-muted)] truncate max-w-[140px]">
                              {ticket.leaderName ? `Lead: ${ticket.leaderName}` : ticket.contactorName || ticket.contractorName || '-'}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <div className="flex flex-col items-start gap-1">
                          {ticket.approvalStatus && ticket.approvalStatus !== 'NONE' ? (
                            <StatusApprovalBadge
                              status={ticket.approvalStatus}
                              dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                              woAgentStatus={ticket.statusWOAgent}
                              reportStatus={ticket.reportStatusLabel}
                            />
                          ) : (
                            <StatusInstallerBadge status={ticket.statusWOInstaller} />
                          )}
                          {isTicketClosed(ticket) && (
                            <div className="flex items-center gap-1 flex-wrap">
                              <StatusAgentBadge status={ticket.statusWOAgent} />
                              {ticket.statusWOAgent !== 'Closed' && String(ticket.ticketResult || '').trim().toLowerCase() === 'closed' && (
                                <span className="px-2 py-0.5 rounded bg-[var(--mj-status-closed-bg)] text-[var(--mj-status-closed-text)] border border-[var(--mj-status-closed-border)] text-[11px] font-bold uppercase">
                                  Closed
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <div
                          className={`flex items-center gap-1 text-[11px] font-bold ${
                            geotag.tone === 'emerald'
                              ? 'text-[var(--mj-status-success-text)]'
                              : geotag.tone === 'amber'
                              ? 'text-[var(--mj-status-warning-text)]'
                              : 'text-[var(--mj-text-secondary)]'
                          }`}
                        >
                          {geotag.tone === 'emerald' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : geotag.tone === 'amber' ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="whitespace-nowrap">{geotag.label}</span>
                        </div>
                        <div className="text-[11px] text-[var(--mj-text-muted)] mt-0.5 tabular-nums">
                          {geotag.sublabel}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top text-right">
                        {(() => {
                          const commandActions: DropdownActionItem[] = [];
                          if (showVerifyAction) {
                            commandActions.push({
                              id: 'verify_now',
                              label: 'Verify Now',
                              icon: <ShieldCheck className="w-3.5 h-3.5" />,
                              tone: 'primary',
                              onClick: () =>
                                onSelectTicket ? onSelectTicket(ticket, 'report') : onNavigate('tickets')
                            });
                          }
                          if (showAssignAction) {
                            commandActions.push({
                              id: 'assign_wo',
                              label: 'Assign Teknisi',
                              icon: <UserCheck className="w-3.5 h-3.5" />,
                              tone: 'warning',
                              onClick: () => onNavigate('wo_assignment')
                            });
                          }
                          commandActions.push({
                            id: 'detail_wo',
                            label: 'Buka Detail WO',
                            icon: <Eye className="w-3.5 h-3.5" />,
                            tone: 'primary',
                            onClick: () =>
                              onSelectTicket ? onSelectTicket(ticket, 'overview') : onNavigate('tickets')
                          });
                          if (mapsInfo.url) {
                            commandActions.push({
                              id: 'maps',
                              label: 'Buka Google Maps',
                              icon: <MapPin className="w-3.5 h-3.5" />,
                              onClick: () => window.location.assign(mapsInfo.url!)
                            });
                          }
                          commandActions.push({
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
                                actions={commandActions}
                                triggerLabel={`Aksi WO ${ticket.woNumber}`}
                                align="right"
                                size="sm"
                              />
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="pt-3 border-t border-[var(--mj-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--mj-text-secondary)] tabular-nums">
          <span>
            Menampilkan{' '}
            {feedTickets.length === 0
              ? '0'
              : `${(safeFeedPage - 1) * FEED_PAGE_SIZE + 1}–${Math.min(
                  safeFeedPage * FEED_PAGE_SIZE,
                  feedTickets.length
                )}`}{' '}
            dari {feedTickets.length} Work Orders
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeFeedPage <= 1}
              onClick={() => setFeedPage(p => Math.max(1, p - 1))}
              className="btn-3d-lilac min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl disabled:opacity-45 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Sebelumnya</span>
            </button>
            <span className="min-h-[44px] sm:min-h-[34px] px-3 inline-flex items-center bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)] rounded-xl font-bold">
              {safeFeedPage} / {totalFeedPages}
            </span>
            <button
              type="button"
              disabled={safeFeedPage >= totalFeedPages}
              onClick={() => setFeedPage(p => Math.min(totalFeedPages, p + 1))}
              className="btn-3d-lilac min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl disabled:opacity-45 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>Selanjutnya</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
