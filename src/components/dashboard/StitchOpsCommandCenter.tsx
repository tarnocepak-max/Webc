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
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  UserCheck,
  Users
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import { useAnimation } from '../../context/AnimationContext';
import { Ticket, WOKpiFilterKey, WOKpiSummary } from '../../types/index.ts';
import {
  computeClientKpiSummary,
  getTicketCanonicalApprovalStatus,
  getTicketCanonicalReportStatus,
  isTicketAssigned,
  isTicketCheckedIn,
  isTicketClosed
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
    overdueSummary,
    auditLogs,
    isKpiLoading,
    isDataLoading,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    setKpiContractorFilter,
    setKpiAreaFilter,
    refreshKpiSummary,
    refreshDatabaseData,
    databaseStatus,
    toast
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const { pendingCount } = useOfflineSync();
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

  const roleActionTarget = useMemo(() => {
    if (currentUser.role === 'leader') return 'wo_assignment';
    if (currentUser.role === 'installer') return 'installer_tasks';
    return 'tickets';
  }, [currentUser.role]);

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
      if (kpiContractorFilter !== 'ALL') {
        const v = String(t.contactorName || t.contractorName || '').trim().toLowerCase();
        if (v !== kpiContractorFilter.trim().toLowerCase()) return false;
      }
      if (kpiAreaFilter !== 'ALL') {
        const a = String(t.area || '').trim().toLowerCase();
        if (a !== kpiAreaFilter.trim().toLowerCase()) return false;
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

  // Authoritative summary when no local-only filters (search/leaderFilter) override it; otherwise live filtered computation
  const effectiveSummary: WOKpiSummary = useMemo(() => {
    const hasLocalOnlyFilter = searchQuery.trim() !== '' || leaderFilter !== 'ALL';
    if (!hasLocalOnlyFilter) {
      if (
        kpiSummary &&
        kpiSummary.dateWIB === todayWIB &&
        kpiSummary.contractorFilter === kpiContractorFilter &&
        kpiSummary.areaFilter === kpiAreaFilter
      ) {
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
    const assignedPct = total > 0 ? Math.round((c.assigned / total) * 1000) / 10 : 0;
    const completedCount = c.approvedDone ?? 0;
    const approvalPct = total > 0 ? Math.round((c.approved / total) * 1000) / 10 : c.approvalRatePct || 0;
    const completionPct = total > 0 ? Math.round((completedCount / total) * 1000) / 10 : c.completionRatePct || 0;

    // Geotag verified count among checked-in or reported tickets
    const checkedInTickets = filteredTodayTickets.filter(t => isTicketCheckedIn(t));
    const geotagVerifiedCount = filteredTodayTickets.filter(t => getTicketHouseGeotagInfo(t).verified).length;
    const geotagPct =
      checkedInTickets.length > 0
        ? Math.min(100, Math.round((geotagVerifiedCount / checkedInTickets.length) * 100))
        : total > 0 && geotagVerifiedCount > 0
        ? Math.min(100, Math.round((geotagVerifiedCount / total) * 100))
        : 0;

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
  }, [c, filteredTodayTickets, users]);

  // SVG Donut segments computed strictly from real counts
  const donutSegments = useMemo(() => {
    const circumference = 2 * Math.PI * 46; // 289.026
    const total = c.totalToday;
    const items = [
      { key: 'checkin', label: 'Check-In / Progress', count: c.checkedInProgress, color: '#3E81C6' },
      { key: 'complete', label: 'Approved - Done', count: c.approvedDone, color: '#218A63' },
      { key: 'approval', label: 'Butuh Approval', count: c.butuhApproval, color: 'var(--theme-primary)' },
      { key: 'revision', label: 'Revisi / Rejected', count: c.revisionRejected, color: '#C88735' },
      { key: 'reschedule', label: 'Reschedule', count: c.approvedReschedule || c.reportReschedule, color: 'var(--theme-secondary)' },
      { key: 'pending', label: 'Pending', count: c.approvedPending || c.reportPending, color: '#E0A84B' },
      { key: 'cancel', label: 'Cancel', count: c.approvedCancel || c.reportCancel, color: '#D45B66' }
    ];

    const sumBuckets = items.reduce((acc, i) => acc + i.count, 0);
    const remaining = Math.max(0, total - sumBuckets);
    if (remaining > 0) {
      items.push({ key: 'idle', label: 'Belum Check-in / Open', count: remaining, color: 'var(--theme-border)' });
    }

    const denominator = Math.max(total, sumBuckets, 1);
    let offset = 0;

    return items.map(item => {
      const pct = total > 0 ? Math.round((item.count / total) * 1000) / 10 : 0;
      const len = total > 0 ? (item.count / denominator) * circumference : 0;
      const seg = {
        ...item,
        pct,
        dashArray: `${len.toFixed(2)} ${circumference.toFixed(2)}`,
        dashOffset: -offset
      };
      offset += len;
      return seg;
    });
  }, [c, telemetry.completedCount]);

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

  const todayAuditCount = useMemo(() => {
    if (!Array.isArray(auditLogs)) return 0;
    const todayMatches = auditLogs.filter(log => String(log.timestamp || '').startsWith(todayWIB)).length;
    return todayMatches > 0 ? todayMatches : auditLogs.length;
  }, [auditLogs, todayWIB]);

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
      const kpiRows = [
        { Metric: 'Operational Date (WIB)', Value: todayWIB },
        { Metric: 'Vendor Filter', Value: kpiContractorFilter },
        { Metric: 'Area Filter', Value: kpiAreaFilter },
        { Metric: 'Leader Filter', Value: leaderFilter },
        { Metric: 'Total WO Today', Value: c.totalToday },
        { Metric: 'Assigned to Tech', Value: c.assigned },
        { Metric: 'Unassigned Buffer', Value: c.unassigned },
        { Metric: 'Checked-In / Progress', Value: c.checkedInProgress },
        { Metric: 'Butuh Approval', Value: c.butuhApproval },
        { Metric: 'Approved (Total)', Value: c.approved },
        { Metric: 'Approved - Done', Value: c.approvedDone },
        { Metric: 'Approved - Pending', Value: c.approvedPending },
        { Metric: 'Approved - Reschedule', Value: c.approvedReschedule },
        { Metric: 'Approved - Cancel', Value: c.approvedCancel },
        { Metric: 'Approval Rate (%)', Value: telemetry.approvalPct },
        { Metric: 'Completion Rate (%)', Value: telemetry.completionPct },
        { Metric: 'Closed', Value: c.closed },
        { Metric: 'Perlu Revisi', Value: c.revisionRejected },
        { Metric: 'Report Pending', Value: c.reportPending },
        { Metric: 'Report Reschedule', Value: c.reportReschedule },
        { Metric: 'Report Cancel', Value: c.reportCancel }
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

  // Lifecycle pipeline progression percentage (based on active downstream volume)
  const pipelineFillPct = useMemo(() => {
    if (c.totalToday === 0) return 0;
    if (c.closed > 0 || c.approved > 0) return 100;
    if (c.butuhApproval > 0) return 83;
    if (telemetry.totalReported > 0) return 67;
    if (c.checkedInProgress > 0) return 52;
    if (c.assigned > 0) return 35;
    if (telemetry.mappedCount > 0) return 18;
    return 8;
  }, [c, telemetry]);

  const topVendorLoad = effectiveSummary.byVendor[0];

  return (
    <div className="space-y-6">
      {/* WO Distribution Mix (Moved to Top Order) */}
      <div className="card-3d-lavender rounded-xl p-5 space-y-4 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
              WO Distribution Mix
            </h2>
            <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#cabde8] tabular-nums">
              Proporsi live dari <AnimatedCount value={c.totalToday} isLoading={showLoadingPlaceholder} /> Work Order
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-[#2e1459] text-[#2E7D8B] dark:text-[#dab9ff] text-[10px] font-bold border border-[var(--theme-primary-border)] dark:border-transparent">
            Today
          </span>
        </div>

        <div className="flex flex-col items-center justify-center relative py-1">
          <svg className="w-40 h-40 transform -rotate-90" viewBox="0 0 120 120" aria-label="WO Distribution Donut Chart">
            <circle cx="60" cy="60" fill="transparent" r="46" className="stroke-[var(--theme-bg-secondary)] dark:stroke-[#2e1459]" strokeWidth="14" />
            {c.totalToday > 0 &&
              donutSegments.map(seg =>
                seg.count > 0 ? (
                  <circle
                    key={seg.key}
                    cx="60"
                    cy="60"
                    fill="transparent"
                    r="46"
                    stroke={seg.color}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    strokeWidth="14"
                  />
                ) : null
              )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
            <span className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-none tabular-nums">
              <AnimatedCount value={c.totalToday} isLoading={showLoadingPlaceholder} />
            </span>
            <span className="text-[9.5px] font-bold text-[var(--theme-text-muted)] dark:text-[#cabde8] uppercase tracking-wider mt-1">
              TOTAL WO
            </span>
            <span className="text-[10px] font-bold text-[#218A63] dark:text-emerald-300 mt-0.5 tabular-nums">
              <AnimatedCount value={telemetry.completionPct} suffix="% Done" isLoading={showLoadingPlaceholder} />
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          {[
            {
              label: 'Checked-In',
              count: c.checkedInProgress,
              dot: 'bg-[var(--theme-secondary)] dark:bg-sky-500',
              filter: 'checked_in_progress' as WOKpiFilterKey
            },
            {
              label: 'Approved Done',
              count: c.approvedDone,
              dot: 'bg-[#218A63] dark:bg-emerald-500',
              filter: 'approved_done' as WOKpiFilterKey
            },
            {
              label: 'Butuh Approval',
              count: c.butuhApproval,
              dot: 'bg-[var(--theme-primary)] dark:bg-[#58149c]',
              filter: 'butuh_approval' as WOKpiFilterKey
            },
            {
              label: 'Revisi / Unassigned',
              count: c.revisionRejected + c.unassigned,
              dot: 'bg-[#C88735] dark:bg-amber-500',
              filter: 'revision_unassigned' as WOKpiFilterKey
            }
          ].map(item => (
            <button
              key={item.label}
              type="button"
              onClick={() => onDrillDown(item.filter)}
              className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)]/70 dark:border-transparent hover:bg-[var(--theme-primary-soft)] dark:hover:bg-[#2a194b] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-1.5 truncate text-[var(--theme-text-secondary)] dark:text-[#cabde8] font-semibold">
                <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
                <span className="truncate">{item.label}</span>
              </span>
              <span className="font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                <AnimatedCount value={item.count} isLoading={showLoadingPlaceholder} />
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 1. Compact Leader Filter & Export Bar (Primary Import/Sync/Health controls live in DashboardCommandHub above) */}
      <div className="card-3d-lavender rounded-xl px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight">
            Filter Leader &amp; Export Matriks
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px]">
            <select
              aria-label="Filter Leader"
              value={leaderFilter}
              onChange={e => {
                setLeaderFilter(e.target.value);
                setFeedPage(1);
              }}
              className="w-full pl-3 pr-8 py-1.5 bg-[var(--theme-surface-soft)] dark:bg-[#160d29] rounded-lg text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-border)] dark:border-[#3b1d78] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]/25 appearance-none cursor-pointer"
            >
              <option value="ALL">Semua Leader / Korlap</option>
              {leaderOptions.map(l => (
                <option key={l} value={l}>
                  Lead: {l}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-[var(--theme-text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <button
            type="button"
            onClick={handleExportMatrix}
            className="btn-3d-lilac px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Matrix</span>
          </button>

          <button
            type="button"
            onClick={handleForceResync}
            disabled={isSyncing || isKpiLoading}
            className="btn-3d-primary px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing || isKpiLoading ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Menyinkronkan...' : 'Force Resync'}</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              title="Reset semua filter"
              className="btn-3d-lilac px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer shrink-0"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 2. Unique Operational Highlights (Geotag Node Telemetry & Overdue Alert — non-duplicate KPIs) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onDrillDown('checked_in_progress')}
          className="card-3d-lavender relative group text-left rounded-xl p-4 hover:-translate-y-0.5 transition-all cursor-pointer flex items-center justify-between gap-4"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                Geotag &amp; Optical Node Telemetry
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#E7F1FB] dark:bg-sky-950/70 text-[#3E81C6] dark:text-sky-300 text-[10px] font-bold tabular-nums">
                Geotag <AnimatedCount value={telemetry.geotagPct} suffix="%" isLoading={showLoadingPlaceholder} />
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                <AnimatedCount value={telemetry.geotagVerifiedCount} suffix=" Foto Rumah" isLoading={showLoadingPlaceholder} />
              </span>
              <span className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#cabde8]">valid GPS</span>
            </div>
            <div className="text-[11px] font-semibold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] tabular-nums">
              <AnimatedCount value={telemetry.oltCount} suffix=" OLT" isLoading={showLoadingPlaceholder} /> · <AnimatedCount value={telemetry.fatCount} suffix=" FAT" isLoading={showLoadingPlaceholder} />
            </div>
          </div>
          <span className="w-10 h-10 rounded-xl bg-[#E7F1FB] dark:bg-sky-950/60 flex items-center justify-center text-[#3E81C6] dark:text-sky-400 shrink-0">
            <Camera className="w-5 h-5" />
          </span>
        </button>

        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('overdue_wo')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate('overdue_wo');
            }
          }}
          className="rounded-xl p-4 bg-[#FCE9EB] dark:bg-rose-950/35 border border-[#F3C5CA] dark:border-rose-900/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_3px_0_#F3C5CA] dark:shadow-[0_3px_0_#4c0519] flex items-center justify-between gap-4 hover:-translate-y-0.5 transition-all cursor-pointer text-left"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#9B2C37] dark:text-rose-300">
              {overdueSummary.totalOverdue > 0 && (
                <span className="w-2 h-2 rounded-full bg-[#D45B66] animate-ping shrink-0" />
              )}
              <span>OVERDUE WO ALERT</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-2xl font-extrabold text-[#9B2C37] dark:text-rose-300 tabular-nums">
                <AnimatedCount value={overdueSummary.totalOverdue} isLoading={showLoadingPlaceholder} />
              </span>
              <span className="text-xs font-bold text-[#9B2C37] dark:text-rose-200">WO Overdue</span>
            </div>
            <div className="text-[11px] font-bold text-[#9B2C37] dark:text-rose-300 tabular-nums">
              Critical &gt;7h: <AnimatedCount value={overdueSummary.criticalOverdueGt7Days} isLoading={showLoadingPlaceholder} />
            </div>
          </div>
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onNavigate('overdue_wo');
            }}
            className="btn-3d-crimson px-3 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            Filter Overdue
          </button>
        </div>
      </div>

      {/* 4. Standard WO Lifecycle Pipeline (7-Stage Interactive Stepper) */}
      <div className="card-3d-lavender relative rounded-xl p-5 sm:p-6 overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-5 gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                Standard WO Lifecycle Pipeline
              </span>
              <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-[var(--theme-primary-soft)] dark:bg-[#58149c] text-[var(--theme-primary-deep)] dark:text-white uppercase tracking-wider">
                AppFlow Live
              </span>
            </div>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#cabde8] mt-0.5">
              Alur operasional terintegrasi: Import WO → Distribusi Leader → Assign Teknisi → Check-in PROGRESS &amp;
              Foto Rumah Geotag → Report → Approval → Closed.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#cabde8] shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#218A63] dark:bg-emerald-500" />
            <span>Auto-sync Supabase aktif</span>
          </div>
        </div>

        <div className="relative py-3 px-2 overflow-x-auto">
          <div className="min-w-[840px] relative">
            {/* Background Connecting Track */}
            <div className="absolute top-7 left-12 right-12 h-1 bg-[var(--theme-border)] dark:bg-[#35105e] rounded-full z-0" />
            {/* Active Progress Track */}
            <div
              className="absolute top-7 left-12 h-1 bg-gradient-to-r from-[#218A63] via-[var(--theme-secondary)] to-[var(--theme-primary)] dark:from-emerald-500 dark:via-sky-500 dark:to-[#7135b5] rounded-full z-0 transition-all duration-500"
              style={{ width: `calc(${pipelineFillPct}% - 6rem)` }}
            />

            <div className="grid grid-cols-7 gap-2 relative z-10">
              {/* Stage 1: Import WO */}
              <button
                type="button"
                onClick={() => onDrillDown('total_today')}
                className="flex flex-col items-center text-center group cursor-pointer"
              >
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                    c.totalToday > 0
                      ? 'bg-[#218A63] dark:bg-emerald-500 text-white shadow-[0_4px_12px_rgba(33,138,99,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[0_4px_12px_rgba(16,185,129,0.35),inset_0_1px_0_rgba(255,255,255,0.4)]'
                      : 'bg-[var(--theme-bg-secondary)] dark:bg-[#2a174a] text-[var(--theme-text-secondary)] dark:text-[#cabde8] border border-[var(--theme-border)] dark:border-[#3b1d78]'
                  }`}
                >
                  <CloudDownload className="w-6 h-6" />
                </div>
                <span className="mt-3 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider">
                  1. Import WO
                </span>
                <span
                  className={`text-xs font-bold tabular-nums ${
                    c.totalToday > 0 ? 'text-[#218A63] dark:text-emerald-300' : 'text-[var(--theme-text-muted)] dark:text-[#cabde8]'
                  }`}
                >
                  <AnimatedCount value={c.totalToday} suffix=" Ingested" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80 mt-0.5">{todayWIB}</span>
              </button>

              {/* Stage 2: Distribusi Leader */}
              <button
                type="button"
                onClick={() => onDrillDown('unmapped_distribution')}
                className="flex flex-col items-center text-center group cursor-pointer"
              >
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                    telemetry.mappedCount > 0
                      ? 'bg-[#218A63] dark:bg-emerald-500 text-white shadow-[0_4px_12px_rgba(33,138,99,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[0_4px_12px_rgba(16,185,129,0.35),inset_0_1px_0_rgba(255,255,255,0.4)]'
                      : 'bg-[var(--theme-bg-secondary)] dark:bg-[#2a174a] text-[var(--theme-text-secondary)] dark:text-[#cabde8] border border-[var(--theme-border)] dark:border-[#3b1d78]'
                  }`}
                >
                  <Users className="w-6 h-6" />
                </div>
                <span className="mt-3 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider">
                  2. Auto Leader
                </span>
                <span
                  className={`text-xs font-bold tabular-nums ${
                    telemetry.mappedCount > 0 ? 'text-[#218A63] dark:text-emerald-300' : 'text-[var(--theme-text-muted)] dark:text-[#cabde8]'
                  }`}
                >
                  <AnimatedCount value={telemetry.mappedCount} suffix=" Mapped" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80 mt-0.5">
                  {c.unmappedDistribution > 0 ? <><AnimatedCount value={c.unmappedDistribution} isLoading={showLoadingPlaceholder} /> Unmapped</> : 'Vendor Routing'}
                </span>
              </button>

              {/* Stage 3: Tech Assignment */}
              <button
                type="button"
                onClick={() => onDrillDown('assigned')}
                className="flex flex-col items-center text-center group cursor-pointer"
              >
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                    c.assigned > 0
                      ? 'bg-[#218A63] dark:bg-emerald-500 text-white shadow-[0_4px_12px_rgba(33,138,99,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[0_4px_12px_rgba(16,185,129,0.35),inset_0_1px_0_rgba(255,255,255,0.4)]'
                      : 'bg-[var(--theme-bg-secondary)] dark:bg-[#2a174a] text-[var(--theme-text-secondary)] dark:text-[#cabde8] border border-[var(--theme-border)] dark:border-[#3b1d78]'
                  }`}
                >
                  <UserCheck className="w-6 h-6" />
                </div>
                <span className="mt-3 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider">
                  3. Assignment
                </span>
                <span
                  className={`text-xs font-bold tabular-nums ${
                    c.assigned > 0 ? 'text-[#218A63] dark:text-emerald-300' : 'text-[var(--theme-text-muted)] dark:text-[#cabde8]'
                  }`}
                >
                  <AnimatedCount value={c.assigned} suffix=" Assigned" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80 mt-0.5">
                  {c.unassigned > 0 ? <><AnimatedCount value={c.unassigned} isLoading={showLoadingPlaceholder} /> Buffer</> : 'Penuh'}
                </span>
              </button>

              {/* Stage 4: Check-in & Foto Rumah */}
              <button
                type="button"
                onClick={() => onDrillDown('checked_in_progress')}
                className="flex flex-col items-center text-center group cursor-pointer"
              >
                <div
                  className={`relative w-14 h-14 rounded-xl bg-gradient-to-tr from-[#3E81C6] to-[var(--theme-secondary)] dark:from-sky-600 dark:to-sky-400 text-white flex items-center justify-center shadow-[0_6px_18px_rgba(62,129,198,0.32),inset_0_1px_0_rgba(255,255,255,0.6)] dark:shadow-[0_0_20px_rgba(2,132,199,0.5),inset_0_1px_0_rgba(255,255,255,0.6)] transition-transform group-hover:scale-105 ${
                    c.checkedInProgress > 0 ? 'animate-pulse' : ''
                  }`}
                >
                  <Camera className="w-6 h-6" />
                  {c.checkedInProgress > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.5 bg-[var(--theme-text-primary)] dark:bg-[#1f1638] text-white text-[9px] font-bold rounded-full">
                      LIVE
                    </span>
                  )}
                </div>
                <span className="mt-3 text-[11px] font-bold text-[#2E7D8B] dark:text-sky-300 uppercase tracking-wider">
                  4. Check-in &amp; Geo
                </span>
                <span className="text-xs text-[var(--theme-text-primary)] dark:text-sky-200 font-bold tabular-nums">
                  <AnimatedCount value={c.checkedInProgress} suffix=" On-Site" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[#3E81C6] dark:text-sky-400 font-semibold mt-0.5">
                  <AnimatedCount value={telemetry.geotagVerifiedCount} suffix=" Foto Rumah" isLoading={showLoadingPlaceholder} />
                </span>
              </button>

              {/* Stage 5: Tech Report */}
              <button
                type="button"
                onClick={() => onDrillDown('report_complete')}
                className="flex flex-col items-center text-center group cursor-pointer"
              >
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                    telemetry.totalReported > 0
                      ? 'bg-[var(--theme-primary)] dark:bg-[#6a46c1] text-white shadow-[0_4px_12px_rgba(var(--theme-primary-rgb),0.3)] dark:shadow-[0_4px_12px_rgba(106,70,193,0.35)]'
                      : 'bg-[var(--theme-bg-secondary)] dark:bg-[#2a194b] text-[var(--theme-text-secondary)] dark:text-[#cabde8] border border-[var(--theme-border)] dark:border-transparent'
                  }`}
                >
                  <FileCheck2 className="w-6 h-6" />
                </div>
                <span className="mt-3 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider">
                  5. Tech Report
                </span>
                <span className="text-xs text-[var(--theme-primary)] dark:text-[#dab9ff] font-bold tabular-nums">
                  <AnimatedCount value={telemetry.totalReported} suffix=" Submitted" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80 mt-0.5">
                  Complete: <AnimatedCount value={c.reportComplete} isLoading={showLoadingPlaceholder} />
                </span>
              </button>

              {/* Stage 6: Dispatch Verification */}
              <button
                type="button"
                onClick={() => onDrillDown('butuh_approval')}
                className="flex flex-col items-center text-center group cursor-pointer"
              >
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                    c.butuhApproval > 0
                      ? 'bg-[var(--theme-primary-deep)] dark:bg-[#7135b5] text-white shadow-[0_4px_12px_rgba(var(--theme-primary-deep-rgb),0.3)] dark:shadow-[0_4px_12px_rgba(113,53,181,0.35)]'
                      : 'bg-[var(--theme-bg-secondary)] dark:bg-[#2a194b] text-[var(--theme-text-secondary)] dark:text-[#cabde8] border border-[var(--theme-border)] dark:border-transparent'
                  }`}
                >
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <span className="mt-3 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider">
                  6. Verification
                </span>
                <span className="text-xs text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-bold tabular-nums">
                  <AnimatedCount value={c.butuhApproval} suffix=" Pending QA" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80 mt-0.5">Dispatch Review</span>
              </button>

              {/* Stage 7: Terminal State */}
              <button
                type="button"
                onClick={() => onDrillDown('closed')}
                className="flex flex-col items-center text-center group cursor-pointer"
              >
                <div className="w-14 h-14 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] border border-[var(--theme-border)] dark:border-transparent flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] transition-transform group-hover:scale-105">
                  <GitBranch className="w-6 h-6" />
                </div>
                <span className="mt-3 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider">
                  7. Terminal State
                </span>
                <span className="text-xs text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-bold tabular-nums">
                  <AnimatedCount value={c.approvedDone} suffix=" Done" isLoading={showLoadingPlaceholder} />
                </span>
                <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80 mt-0.5">
                  Closed: <AnimatedCount value={c.closed} isLoading={showLoadingPlaceholder} />
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 5. 2-Column Bento Analytics Row (FTTH Node & Vendor Load + Telemetry Engine) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Col 1: FTTH Node & Vendor Load */}
        <div className="card-3d-lavender rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                FTTH Node &amp; Vendor Load
              </h2>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                Kapasitas node FAT/OLT &amp; beban mitra
              </p>
            </div>
            <span className="px-2 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] text-[10px] font-bold">
              <AnimatedCount value={effectiveSummary.byVendor.length} suffix=" Mitra" isLoading={showLoadingPlaceholder} />
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105e] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white truncate">
                {topVendorLoad ? topVendorLoad.contractorName : 'Belum ada beban vendor'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--theme-primary)] dark:bg-[#58149c] text-white text-[10px] font-bold shrink-0">
                Primary Vendor
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] dark:text-[#cabde8] tabular-nums">
              <span>
                Quota: {topVendorLoad && c.totalToday > 0 ? <><AnimatedCount value={topVendorLoad.total} isLoading={showLoadingPlaceholder} /> / <AnimatedCount value={c.totalToday} suffix=" WO" isLoading={showLoadingPlaceholder} /></> : <AnimatedCount value={c.totalToday} suffix=" WO" isLoading={showLoadingPlaceholder} />}
              </span>
              <span><AnimatedCount value={telemetry.fatCount} suffix=" FAT Mapped" isLoading={showLoadingPlaceholder} /></span>
            </div>
            <div className="w-full bg-[var(--theme-bg-secondary)] dark:bg-[#2a194b] h-2 rounded-full overflow-hidden">
              <div
                className="bg-gradient-to-r from-[var(--theme-primary)] to-[var(--theme-secondary)] dark:from-[#58149c] dark:to-[#7135b5] h-full rounded-full transition-all duration-500"
                style={{
                  width: `${
                    topVendorLoad && c.totalToday > 0
                      ? Math.min(100, Math.round((topVendorLoad.total / c.totalToday) * 100))
                      : 0
                  }%`
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <button
              type="button"
              onClick={() => onDrillDown('total_today')}
              className="p-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105e] hover:border-[var(--theme-primary)]/60 transition-colors cursor-pointer"
            >
              <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)] dark:text-[#cabde8]">ACTIVE FATS</div>
              <div className="font-display text-xl font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-0.5 tabular-nums">
                <AnimatedCount value={telemetry.fatCount} isLoading={showLoadingPlaceholder} />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onDrillDown('checked_in_progress')}
              className="p-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105e] hover:border-[var(--theme-primary)]/60 transition-colors cursor-pointer"
            >
              <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)] dark:text-[#cabde8]">OLT ACTIVE</div>
              <div className="font-display text-xl font-extrabold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] mt-0.5 tabular-nums">
                <AnimatedCount value={telemetry.oltCount} isLoading={showLoadingPlaceholder} />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('overdue_wo')}
              className="p-2.5 rounded-xl bg-[#FCE9EB] dark:bg-rose-950/35 border border-[#F3C5CA] dark:border-rose-900/50 hover:border-rose-400 transition-colors cursor-pointer"
            >
              <div className="text-[10px] font-bold uppercase text-[#9B2C37] dark:text-rose-300">OVERDUE SLA</div>
              <div className="font-display text-xl font-extrabold text-[#9B2C37] dark:text-rose-300 mt-0.5 tabular-nums">
                <AnimatedCount value={overdueSummary.totalOverdue} isLoading={showLoadingPlaceholder} />
              </div>
            </button>
          </div>

          <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#35105e] flex items-center justify-between text-[11px]">
            <span className="text-[var(--theme-text-secondary)] dark:text-[#cabde8] truncate">
              Tech Aktif: <AnimatedCount value={telemetry.activeInstallers} isLoading={showLoadingPlaceholder} />/<AnimatedCount value={telemetry.totalInstallers || telemetry.activeInstallers} isLoading={showLoadingPlaceholder} />
            </span>
            <button
              type="button"
              onClick={() => onNavigate('sla_monitoring')}
              className="font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>Rebalance Load</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Col 3: Telemetry Engine */}
        <div className="card-3d-lavender rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[var(--theme-secondary-soft)] dark:bg-[#2e1459] text-[#2E7D8B] dark:text-[#dab9ff] flex items-center justify-center border border-[var(--theme-primary-border)] dark:border-transparent">
                <Server className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                  Telemetry Engine
                </h2>
                <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                  Live sync, IndexedDB &amp; audit trail
                </p>
              </div>
            </div>
            <Radio className={`w-4 h-4 ${databaseStatus === 'connected' ? 'text-[#218A63] dark:text-emerald-500 animate-pulse' : 'text-[#C88735] dark:text-amber-500'}`} />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105e] text-xs">
              <span className="font-semibold text-[var(--theme-text-secondary)] dark:text-[#cabde8]">Offline Sync</span>
              <span className="font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                {pendingCount === 0 ? 'Ready (IndexedDB)' : <><AnimatedCount value={pendingCount} /> Pending</>}
              </span>
            </div>

            <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105e] text-xs">
              <span className="font-semibold text-[var(--theme-text-secondary)] dark:text-[#cabde8]">Audit Trail</span>
              <span className="px-2 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#160D29] text-[var(--theme-primary-deep)] dark:text-white border border-[var(--theme-border)] dark:border-transparent font-mono text-[11px] font-bold tabular-nums">
                <AnimatedCount value={todayAuditCount} suffix=" events today" isLoading={showLoadingPlaceholder} />
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#35105e] flex items-center justify-end text-[11px]">
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  currentUser.role === 'super_admin'
                    ? 'audit_logs'
                    : 'history_progress'
                )
              }
              className="font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Full Log</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 6. Full-Width Recent Critical WO Operational Feed */}
      <div className="card-3d-lavender rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                Recent Critical WO Operational Feed
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-[#E4F5EC] dark:bg-emerald-950/60 text-[#218A63] dark:text-emerald-300 border border-[#B7E4CC] dark:border-transparent text-[10.5px] font-bold">
                Live Ticker
              </span>
            </div>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
              Stream Work Order aktif hari ini ({todayWIB}) dengan alamat pelanggan, status approval, dan validasi Foto Rumah geotag.
            </p>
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
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer tabular-nums ${
                showUnassignedOnly ? 'btn-3d-amber' : 'btn-3d-lilac'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Unassigned (<AnimatedCount value={c.unassigned} isLoading={showLoadingPlaceholder} />)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPriorityOnly(prev => !prev);
                setFeedPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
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
              className="btn-3d-darkpurple px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Force Sync</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full text-left border-collapse mj-zebra-table">
            <thead>
              <tr className="bg-[var(--theme-bg-secondary)] dark:bg-[#160d29] text-[var(--theme-text-secondary)] dark:text-[#cabde8] text-[10.5px] font-bold uppercase tracking-wider border-y border-[var(--theme-border)] dark:border-transparent">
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
            <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#35105e] text-xs">
              {pagedFeedTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[var(--theme-text-muted)] dark:text-[#cabde8]">
                    <div className="font-semibold text-sm text-[var(--theme-text-primary)] dark:text-white">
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
                      className="hover:bg-[var(--theme-primary-softer)]/65 dark:hover:bg-[#2a194b]/50 transition-colors"
                    >
                      <td className="py-3.5 px-3 align-top">
                        <button
                          type="button"
                          onClick={() => (onSelectTicket ? onSelectTicket(ticket, 'overview') : onNavigate('tickets'))}
                          className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] hover:underline text-left cursor-pointer whitespace-nowrap"
                        >
                          {ticket.woNumber}
                        </button>
                        <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#cabde8] mt-0.5 truncate max-w-[185px]">
                          {nodeLabel || ticket.area || '-'}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top min-w-[210px] max-w-[280px]">
                        <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                          {ticket.customerName}
                        </div>
                        <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#cabde8] leading-snug mt-0.5">
                          {fullAddress}
                        </div>
                        {mapsInfo.url && (
                          <a
                            href={mapsInfo.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--theme-primary)] dark:text-[#a380fe] hover:underline mt-0.5"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>View Google Maps Pin</span>
                          </a>
                        )}
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <div className="flex items-center gap-2">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                              ticket.installerName
                                ? 'bg-[var(--theme-primary)] dark:bg-[#7135b5] text-white'
                                : 'bg-[#FFF2D9] text-[#9D661F] dark:bg-amber-950/70 dark:text-amber-200'
                            }`}
                          >
                            {getInitials(ticket.installerName || 'UA')}
                          </div>
                          <div className="min-w-0">
                            <div
                              className={`font-semibold truncate max-w-[140px] ${
                                ticket.installerName
                                  ? 'text-[var(--theme-text-primary)] dark:text-white'
                                  : 'italic text-[#9D661F] dark:text-amber-300'
                              }`}
                            >
                              {ticket.installerName || 'BELUM ASSIGN'}
                            </div>
                            <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8] truncate max-w-[140px]">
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
                                <span className="px-1.5 py-0.5 rounded bg-[var(--theme-text-primary)] dark:bg-slate-800 text-white text-[9.5px] font-bold uppercase">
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
                              ? 'text-[#218A63] dark:text-emerald-300'
                              : geotag.tone === 'amber'
                              ? 'text-[#9D661F] dark:text-amber-300'
                              : 'text-[var(--theme-text-secondary)] dark:text-[#cabde8]'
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
                        <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8] mt-0.5 tabular-nums">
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
        <div className="pt-3 border-t border-[var(--theme-border)] dark:border-[#35105e] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--theme-text-secondary)] dark:text-[#cabde8] tabular-nums">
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
              className="btn-3d-lilac px-2.5 py-1.5 rounded-lg disabled:opacity-45 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Sebelumnya</span>
            </button>
            <span className="px-3 py-1 bg-[var(--theme-primary)] dark:bg-[#58149c] text-white rounded-md font-bold">
              {safeFeedPage} / {totalFeedPages}
            </span>
            <button
              type="button"
              disabled={safeFeedPage >= totalFeedPages}
              onClick={() => setFeedPage(p => Math.min(totalFeedPages, p + 1))}
              className="btn-3d-lilac px-2.5 py-1.5 rounded-lg disabled:opacity-45 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>Selanjutnya</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 7. Operational Guardrails & Policy Banner */}
      <div className="p-4 sm:p-5 rounded-xl bg-gradient-to-r from-[var(--theme-surface-soft)] via-white to-[var(--theme-primary-soft)]/70 dark:bg-none dark:bg-[#1a0f30] border border-[var(--theme-border)] dark:border-[#3b1d78] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[inset_0_1px_2px_rgba(33,24,58,0.04)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#7135b5] dark:to-[#7135b5] text-white flex items-center justify-center shadow-xs shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
              FTTH Protocol &amp; RBAC Governance Active
            </h3>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
              Laporan teknis 3-tingkat &amp; bukti foto geotag diverifikasi sebelum penutupan WO untuk tanggal{' '}
              <span className="font-mono font-semibold">{todayWIB}</span>.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 self-stretch sm:self-auto justify-end shrink-0">
          <span className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#cabde8]">
            DB: {databaseStatus.toUpperCase()}
          </span>
          <button
            type="button"
            onClick={() =>
              onNavigate(
                currentUser.role === 'super_admin'
                  ? 'audit_logs'
                  : roleActionTarget
              )
            }
            className="btn-3d-lilac px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
          >
            {currentUser.role === 'super_admin'
              ? 'Buka Audit Trail'
              : 'Buka Daftar WO'}
          </button>
        </div>
      </div>
    </div>
  );
};
