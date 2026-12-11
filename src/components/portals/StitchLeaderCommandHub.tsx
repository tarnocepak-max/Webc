import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  Bike,
  Bolt,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Compass,
  ExternalLink,
  Eye,
  Inbox,
  MapPin,
  Map as MapIcon,
  Navigation,
  Phone,
  PieChart,
  Plus,
  Scale,
  Send,
  Sliders,
  TrendingUp,
  UserCheck,
  Users2,
  Wrench
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { useAnimation } from '../../context/AnimationContext';
import { Ticket, User, WOKpiFilterKey } from '../../types/index.ts';
import { getTicketAppointmentDate, formatAppointmentDateDisplay } from '../../services/appointmentDateParser';
import { formatJakartaTimeOnly } from '../../services/workSessionService';
import {
  computeSharedOperationalMetrics,
  dedupeTicketsByCanonicalId,
  doesContractorScopeMatchCanonical,
  getCanonicalWoPrimaryStage,
  getTicketCanonicalApprovalStatus,
  getTicketCanonicalReportStatus,
  hasValidLeaderScope,
  isKpiSummaryMatchedCanonical,
  isScopeTextMatchCanonical,
  isTicketAssigned,
  isTicketCheckedIn,
  isTicketClosed,
  isTicketInLeaderScopeCanonicalClient,
  matchesKpiFilter,
  resolveKpiFreshnessStatus
} from '../../services/woLifecycleService';
import { KPI_DEFINITIONS } from '../../constants/kpiDefinitions';
import { getNeonBadgeToneClasses } from '../common/Badge';
import {
  buildTechnicianCapacitySummaries,
  DEFAULT_LEADER_QUOTA_CONFIG,
  fetchLeaderQuotaConfig,
  fetchLeaderTechnicianCapacity,
  LeaderQuotaConfig,
  normalizeSlotIndex,
  resolveLeaderQuotaAccess,
  TechnicianCapacitySummary
} from '../../services/leaderQuotaService';
import { buildWhatsAppClickToChatUrl, isValidPhoneNumber } from '../../services/whatsappService';
import { getTicketRegisteredCoordinates, isValidCoordinatePair } from '../../services/mapsService';
import { ResponsiveModal } from '../common/ResponsiveModal';
import {
  SearchableInstallerSelect,
  type SearchableInstallerOption
} from '../common/SearchableInstallerSelect';
import { AnimatedCount } from '../common/AnimatedCount';
import { KpiFreshnessBadge } from '../common/KpiFreshnessBadge';
import { DashboardCommandHub } from '../dashboard/DashboardCommandHub';
import { LeaveOverrideConfirmModal } from '../tickets/LeaveOverrideConfirmModal';
import type { InstallerLeaveConflictDetails } from '../../types/staffLeave';
import { extractInstallerLeaveConflict } from '../../utils/staffLeaveHelpers';

export interface StitchLeaderCommandHubProps {
  onNavigate: (tab: string) => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onDrillDown?: (filterKey: WOKpiFilterKey, filters?: { contractor?: string; area?: string }) => void;
  /** Optional overrides when rendered inside LeaderPortal */
  onSwitchLeaderTab?: (
    tab: 'dashboard' | 'wo_assignment' | 'reassign_wo' | 'progress_dashboard' | 'installer_mgmt' | 'quota_settings' | 'contractor_recap',
    statusFilterPreset?: 'all' | 'unassigned' | 'assigned' | 'waiting' | 'in_progress' | 'completed' | 'pending' | 'problem'
  ) => void;
}

const isScopeTextMatch = isScopeTextMatchCanonical;

const getInitials = (name?: string): string => {
  const parts = String(name || 'TK')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const formatWaitElapsed = (iso?: string): string => {
  if (!iso) return 'Menunggu';
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'Baru masuk';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return `${hrs}j ${remM}m`;
};

const formatDurationShort = (minutes: number): string => {
  if (!Number.isFinite(minutes) || minutes <= 0) return '-';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}j ${m}m` : `${h}j`;
};

interface MapRadarPin {
  ticket: Ticket;
  lat: number;
  lng: number;
  color: string;
  label: string;
}

const SectorGeofenceMiniRadar: React.FC<{
  pins: MapRadarPin[];
  sectorLabel: string;
  verifiedHouseCount: number;
  subAreaSummaryText: string;
  avgDbmLabel: string;
}> = ({ pins, sectorLabel, verifiedHouseCount, subAreaSummaryText, avgDbmLabel }) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [tileOffline, setTileOffline] = useState(false);

  const pinSignature = useMemo(
    () => pins.map(p => `${p.ticket.id}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}:${p.color}`).join('|'),
    [pins]
  );

  useEffect(() => {
    const el = mapElRef.current;
    if (!el || pins.length === 0) return;

    if (mapRef.current) {
      try {
        mapRef.current.remove();
      } catch {}
      mapRef.current = null;
    }

    const avgLat = pins.reduce((s, p) => s + p.lat, 0) / pins.length;
    const avgLng = pins.reduce((s, p) => s + p.lng, 0) / pins.length;

    const map = L.map(el, {
      center: [avgLat, avgLng],
      zoom: 13,
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false
    });

    const tile = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      crossOrigin: true
    });
    tile.on('tileerror', () => setTileOffline(true));
    tile.on('tileload', () => setTileOffline(false));
    tile.addTo(map);

    const bounds: L.LatLngExpression[] = [];
    pins.forEach(p => {
      bounds.push([p.lat, p.lng]);
      const icon = L.divIcon({
        className: 'mj-leader-radar-pin',
        html: `<div style="width:16px;height:16px;border-radius:9999px;background:${p.color};border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.5);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8]
      });
      const marker = L.marker([p.lat, p.lng], { icon }).addTo(map);
      marker.bindTooltip(`${p.ticket.woNumber} • ${p.label}`, { direction: 'top', offset: [0, -8] });
    });

    if (bounds.length > 1) {
      try {
        map.fitBounds(bounds as L.LatLngBoundsExpression, { padding: [28, 28], maxZoom: 15 });
      } catch {}
    }

    mapRef.current = map;
    const t = setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {}
    }, 150);

    return () => {
      clearTimeout(t);
      try {
        map.remove();
      } catch {}
      mapRef.current = null;
    };
  }, [pinSignature, pins]);

  return (
    <div className="relative w-full h-64 rounded-xl overflow-hidden shadow-inner bg-[var(--theme-bg-secondary)] dark:bg-[#120926] border border-[var(--theme-border)] dark:border-[#35105E]">
      {pins.length > 0 ? (
        <div ref={mapElRef} className="w-full h-full z-0" />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center text-center px-6 bg-gradient-to-br from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:from-[#1B1033] dark:to-[#120A22]">
          <Compass className="w-8 h-8 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] mb-2 opacity-80" />
          <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
            Menunggu Koordinat Geotag Lapangan
          </div>
          <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8] mt-1">
            Pin GIS akan muncul otomatis setelah teknisi mengirim Check-In Camera / GPS rumah pelanggan.
          </div>
        </div>
      )}

      {/* Tactical HUD Overlay */}
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[var(--theme-text-primary)]/85 via-[var(--theme-text-primary)]/15 dark:from-[#1f1638]/85 dark:via-[#1f1638]/15 to-transparent flex flex-col justify-between p-3 z-[400]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="px-2 py-1 rounded bg-black/65 backdrop-blur-sm text-white font-mono text-[10px] font-bold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            RADAR: {sectorLabel.toUpperCase()} ({pins.length > 0 ? 'ACTIVE' : 'STANDBY'})
          </span>
          <span className="px-2 py-0.5 rounded bg-[var(--theme-primary)]/90 dark:bg-[#58149c]/90 backdrop-blur-sm text-white font-mono text-[10px] font-bold">
            {avgDbmLabel !== '-' ? `AVG RX: ${avgDbmLabel}` : `${pins.length} PIN GIS`}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 bg-black/75 backdrop-blur-md p-2 rounded-lg border border-[var(--theme-border)]/45 dark:border-[#a380fe]/45 text-white">
            <Camera className="w-4 h-4 text-[var(--theme-secondary-soft)] dark:text-[#dab9ff] shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-bold leading-tight truncate">
                {verifiedHouseCount} Rumah Terverifikasi Foto Geotag
              </div>
              <div className="text-[10px] text-slate-200 truncate">
                {subAreaSummaryText || (tileOffline ? 'Mode koordinat aktif' : 'Monitoring sektor real-time')}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between text-[10.5px] text-slate-100 font-medium px-0.5">
            <span>{pins.length} Titik Koordinat Terpetakan</span>
            <span className={`font-mono font-bold ${pins.length > 0 && !tileOffline ? 'text-emerald-300' : 'text-amber-300'}`}>
              {pins.length > 0 && !tileOffline ? 'STATUS: LIVE' : pins.length > 0 ? 'MODE KOORDINAT' : 'STANDBY'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export const StitchLeaderCommandHub: React.FC<StitchLeaderCommandHubProps> = ({
  onNavigate,
  onSelectTicket,
  onOpenWhatsApp,
  onDrillDown,
  onSwitchLeaderTab
}) => {
  const {
    currentUser,
    scopedTickets,
    users,
    todayWIB,
    contractorsList,
    areasList,
    kpiSummary,
    lastKpiUpdatedAt,
    kpiError,
    isKpiLoading,
    isDataLoading,
    refreshDatabaseData,
    refreshKpiSummary,
    assignTicketPersonnel,
    bulkAssignPersonnel,
    setActiveKpiDrilldown,
    setKpiContractorFilter,
    setKpiAreaFilter
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const { toast } = useToast();
  const { isCompactUI } = useResponsiveViewport();
  const { triggerRefresh } = useAnimation();

  const isSuperAdminRole = currentUser?.role === 'super_admin';
  const isLeaderScopeMissing = currentUser?.role === 'leader' && !hasValidLeaderScope(currentUser);
  const leaderContractor = String(currentUser?.contractor || '').trim();
  const leaderArea = String(currentUser?.area || '').trim();
  const displayContractor = isSuperAdminRole
    ? leaderContractor || contractorsList?.[0] || 'Belum Terpetakan'
    : leaderContractor || 'Konfigurasi Kontraktor Belum Tersedia';
  const displayArea = isSuperAdminRole ? leaderArea || 'Semua Area' : leaderArea || 'Semua Area Sektor';

  const isBackendSummaryMatched = useMemo(() => {
    if (
      !isKpiSummaryMatchedCanonical(kpiSummary, {
        dateWIB: todayWIB,
        scopeRole: currentUser?.role,
        scopeUserId: currentUser?.id,
        scopeContractorId: currentUser?.contractorId,
        scopeContractor: leaderContractor,
        scopeArea: leaderArea
      })
    ) {
      return false;
    }
    if (
      !isSuperAdminRole &&
      leaderContractor &&
      kpiSummary?.contractorFilter &&
      kpiSummary.contractorFilter !== 'ALL' &&
      !doesContractorScopeMatchCanonical({
        userContractorId: currentUser?.contractorId,
        userContractorName: leaderContractor,
        targetContractorName: kpiSummary.contractorFilter
      })
    ) {
      return false;
    }
    if (
      !isSuperAdminRole &&
      leaderArea &&
      kpiSummary?.areaFilter &&
      kpiSummary.areaFilter !== 'ALL' &&
      !isScopeTextMatchCanonical(kpiSummary.areaFilter, leaderArea)
    ) {
      return false;
    }
    return true;
  }, [kpiSummary, todayWIB, isSuperAdminRole, currentUser?.role, currentUser?.id, currentUser?.contractorId, leaderContractor, leaderArea]);

  const freshnessStatus = useMemo(
    () =>
      resolveKpiFreshnessStatus({
        kpiSummary,
        kpiError,
        isMatchedFilter: isBackendSummaryMatched,
        hasLocalTickets: (scopedTickets || []).length > 0
      }),
    [kpiSummary, kpiError, isBackendSummaryMatched, scopedTickets]
  );

  const quotaAccess = useMemo(
    () => resolveLeaderQuotaAccess(currentUser),
    [currentUser?.role, currentUser?.contractor]
  );

  const [quotaConfig, setQuotaConfig] = useState<LeaderQuotaConfig>(() => ({
    ...DEFAULT_LEADER_QUOTA_CONFIG,
    contractorName: quotaAccess.contractorScope
  }));
  const [quotaUnavailableReason, setQuotaUnavailableReason] = useState<string | null>(
    () => quotaAccess.unavailableReason
  );
  const isLeaderQuotaUnavailable = !isSuperAdminRole && Boolean(quotaUnavailableReason);
  const [isRefreshingNow, setIsRefreshingNow] = useState(false);
  const [feedFilter, setFeedFilter] = useState<'all' | 'checkin' | 'issue' | 'complete'>('all');

  // Instant Disposition Modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [modalTicketId, setModalTicketId] = useState<string>('');
  const [modalInstallerName, setModalInstallerName] = useState<string>('');
  const [modalSlotTime, setModalSlotTime] = useState<string>('');
  const [isSubmittingAssign, setIsSubmittingAssign] = useState(false);
  const [leaveConflictModal, setLeaveConflictModal] = useState<{
    isOpen: boolean;
    conflict: InstallerLeaveConflictDetails | null;
    errorMessage: string;
    isSubmitting: boolean;
    retryAction: (overrideReason: string) => Promise<void>;
  } | null>(null);

  // Load technician capacity limits (Superadmin reads quota-config; Leader reads read-only technician-capacity)
  useEffect(() => {
    let active = true;
    if (!quotaAccess.canFetch) {
      setQuotaConfig({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
      setQuotaUnavailableReason(quotaAccess.unavailableReason);
      return;
    }
    setQuotaUnavailableReason(null);
    const fetcher = isSuperAdminRole
      ? fetchLeaderQuotaConfig(quotaAccess.contractorScope)
      : fetchLeaderTechnicianCapacity();
    fetcher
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
  }, [isSuperAdminRole, quotaAccess.canFetch, quotaAccess.contractorScope, quotaAccess.unavailableReason]);

  // Scoped active tickets (today WIB, deduplicated & strict canonical scope)
  const sectorTicketsAll = useMemo(() => {
    if (isLeaderScopeMissing) return [];
    const deduped = dedupeTicketsByCanonicalId(scopedTickets || []);
    if (currentUser.role === 'super_admin') return deduped;
    return deduped.filter(t => isTicketInLeaderScopeCanonicalClient(t, currentUser));
  }, [scopedTickets, currentUser, isLeaderScopeMissing]);

  const todayTickets = useMemo(() => {
    return sectorTicketsAll.filter(t => getTicketAppointmentDate(t) === todayWIB);
  }, [sectorTicketsAll, todayWIB]);

  // Scoped active installers
  const myInstallers = useMemo(() => {
    return (users || []).filter(u => {
      if (u.role !== 'installer' || u.active === false || u.isArchived || u.isDeleted) return false;
      if (currentUser.role === 'super_admin') return true;
      if (leaderContractor && !isScopeTextMatch(u.contractor, leaderContractor)) return false;
      if (leaderArea && u.area && !isScopeTextMatch(u.area, leaderArea)) return false;
      return true;
    });
  }, [users, currentUser.role, leaderContractor, leaderArea]);

  const allScopedInstallersIncludingInactive = useMemo(() => {
    return (users || []).filter(u => {
      if (u.role !== 'installer' || u.isArchived || u.isDeleted) return false;
      if (currentUser.role === 'super_admin') return true;
      if (leaderContractor && !isScopeTextMatch(u.contractor, leaderContractor)) return false;
      if (leaderArea && u.area && !isScopeTextMatch(u.area, leaderArea)) return false;
      return true;
    });
  }, [users, currentUser.role, leaderContractor, leaderArea]);

  // Technician capacity summaries from canonical service
  const technicianSummaries = useMemo(() => {
    return buildTechnicianCapacitySummaries({
      installers: myInstallers,
      todayTickets,
      quotaConfig,
      targetDate: todayWIB
    });
  }, [myInstallers, todayTickets, quotaConfig, todayWIB]);

  // Rich per-technician metrics (done, active/in-progress, revision/pending, geotag %, avg Rx)
  interface RichTechnicianRow {
    summary: TechnicianCapacitySummary;
    doneCount: number;
    checkedInCount: number;
    otwAssignedCount: number;
    approvalPendingCount: number;
    issueOrRevisionCount: number;
    issueNote: string;
    avgDbm: number | null;
    housePhotoPct: number | null;
    activeTickets: Ticket[];
  }

  const richTechRows: RichTechnicianRow[] = useMemo(() => {
    const norm = (v?: string | null) => String(v || '').trim().toLowerCase();
    return technicianSummaries
      .map(summary => {
        const instTickets = todayTickets.filter(
          t => norm(t.installerName) === norm(summary.installer.name)
        );
        let doneCount = 0;
        let checkedInCount = 0;
        let otwAssignedCount = 0;
        let approvalPendingCount = 0;
        let issueOrRevisionCount = 0;
        let issueNote = '';
        let houseValid = 0;
        let houseEligible = 0;
        const dbmVals: number[] = [];

        instTickets.forEach(t => {
          const approval = getTicketCanonicalApprovalStatus(t);
          const closed = isTicketClosed(t);
          const checkedIn = isTicketCheckedIn(t);
          const stage = getCanonicalWoPrimaryStage(t);

          if (stage === 'complete_done') {
            doneCount += 1;
          } else if (
            stage === 'revision' ||
            stage === 'pending_kendala' ||
            stage === 'cancel' ||
            stage === 'reschedule' ||
            matchesKpiFilter(t, 'kendala_revisi')
          ) {
            issueOrRevisionCount += 1;
            if (!issueNote) {
              issueNote = t.rejectionReason || t.remarksWOInstaller || t.remarksAgent || t.clusterName || t.area || '';
            }
          } else if (stage === 'butuh_approval') {
            approvalPendingCount += 1;
          } else if (stage === 'checked_in') {
            checkedInCount += 1;
          } else {
            otwAssignedCount += 1;
          }

          if (checkedIn || closed || approval !== 'NONE') {
            houseEligible += 1;
            const hasHouse =
              t.houseLocation?.geotagStatus === 'valid' ||
              t.technicalReport?.photoSlots?.some(s => s.slotKey === 'customer_house' && s.geotagStatus === 'valid') ||
              isValidCoordinatePair(t.houseLocation?.latitude, t.houseLocation?.longitude);
            if (hasHouse) houseValid += 1;
          }

          const rawDbm = t.rosetRedamanDbm ?? t.technicalReport?.opticalPowerDbm ?? t.technicalReport?.opticalPowerRx;
          const parsedDbm = rawDbm !== undefined && rawDbm !== null ? parseFloat(String(rawDbm)) : NaN;
          if (Number.isFinite(parsedDbm) && parsedDbm < 0 && parsedDbm > -50) {
            dbmVals.push(parsedDbm);
          }
        });

        const avgDbm = dbmVals.length > 0 ? dbmVals.reduce((a, b) => a + b, 0) / dbmVals.length : null;
        const housePhotoPct = houseEligible > 0 ? Math.round((houseValid / houseEligible) * 100) : null;

        return {
          summary,
          doneCount,
          checkedInCount,
          otwAssignedCount,
          approvalPendingCount,
          issueOrRevisionCount,
          issueNote,
          avgDbm,
          housePhotoPct,
          activeTickets: instTickets
        };
      })
      .sort((a, b) => {
        // Put issues first, then active/full, then available
        if (a.issueOrRevisionCount !== b.issueOrRevisionCount) {
          return b.issueOrRevisionCount - a.issueOrRevisionCount;
        }
        return b.summary.assignedCount - a.summary.assignedCount;
      });
  }, [technicianSummaries, todayTickets]);

  // Primary & Secondary KPI Metrics computed strictly from shared woLifecycleService metrics
  const metrics = useMemo(() => {
    const shared = computeSharedOperationalMetrics(todayTickets);
    const { counts } = shared;
    const total = counts.totalToday;
    const unassignedTickets = shared.unassignedTickets;

    const totalDailyCapacity = isLeaderQuotaUnavailable
      ? 0
      : technicianSummaries.reduce((acc, s) => acc + s.maxLimit, 0);
    const capacityFillPct =
      !isLeaderQuotaUnavailable && totalDailyCapacity > 0
        ? Math.min(100, Math.round((counts.assigned / totalDailyCapacity) * 1000) / 10)
        : null;

    const checkedInProgress = counts.checkedInProgress;
    const otwAssigned = shared.otwAssignedCount;
    const progressLapanganTotal = checkedInProgress;
    const butuhApproval = counts.butuhApproval;
    const complete = counts.approvedDone;
    const revisionCount = counts.revisionRejected;
    const pendingTechnicalCount = shared.pendingTechnicalCount;
    const kendalaRevisiTotal = shared.kendalaRevisiCount;
    const slaPct = shared.slaPct;
    const avgDurationMin = shared.completedAvgDurationMin;

    const houseValidCount = shared.houseValidCount;
    const houseEligibleCount = shared.houseEligibleCount;
    const houseGeotagPct = shared.houseGeotagPct;

    const ftrNumerator = shared.ftrNumerator;
    const ftrDenominator = shared.ftrDenominator;
    const ftrRatePct = shared.ftrRatePct;

    const avgRxDbm =
      shared.rxDbmValues.length > 0
        ? shared.rxDbmValues.reduce((a, b) => a + b, 0) / shared.rxDbmValues.length
        : null;

    const avgLoadPerTech =
      myInstallers.length > 0
        ? Number((counts.assigned / myInstallers.length).toFixed(1))
        : null;

    const oldestUnassigned = unassignedTickets
      .slice()
      .sort(
        (a, b) =>
          new Date(a.importedAt || a.createdAt || 0).getTime() -
          new Date(b.importedAt || b.createdAt || 0).getTime()
      )[0];

    const availableTechsCount = technicianSummaries.filter(s => !s.isFull).length;

    const clusterNames = Array.from(
      new Set(
        todayTickets
          .map(t => String(t.clusterName || t.area || '').trim())
          .filter(Boolean)
      )
    );

    return {
      total,
      unassignedTickets,
      assignedCount: counts.assigned,
      checkedInProgress,
      otwAssigned,
      progressLapanganTotal,
      butuhApproval,
      complete,
      revisionCount,
      pendingTechnicalCount,
      kendalaRevisiTotal,
      slaPct,
      avgDurationLabel: formatDurationShort(avgDurationMin),
      totalDailyCapacity,
      capacityFillPct,
      houseValidCount,
      houseEligibleCount,
      houseGeotagPct,
      ftrNumerator,
      ftrDenominator,
      ftrRatePct,
      avgRxLabel: avgRxDbm !== null ? `${avgRxDbm.toFixed(1)} dBm` : '-',
      avgLoadPerTech,
      oldestUnassignedWait: oldestUnassigned
        ? formatWaitElapsed(oldestUnassigned.importedAt || oldestUnassigned.createdAt)
        : '-',
      availableTechsCount,
      clusterNames
    };
  }, [todayTickets, technicianSummaries, myInstallers.length, isLeaderQuotaUnavailable]);

  // Radar GIS Pins derived from real todayTickets coordinates
  const radarPins: MapRadarPin[] = useMemo(() => {
    const list: MapRadarPin[] = [];
    todayTickets.forEach(t => {
      const coords = getTicketRegisteredCoordinates(t);
      if (!coords) return;
      const approval = getTicketCanonicalApprovalStatus(t);
      const closed = isTicketClosed(t);
      const checkedIn = isTicketCheckedIn(t);

      let color = '#64748B';
      let label = t.statusWOInstaller || 'OPEN';
      if (closed || approval === 'APPROVED' || t.statusWOInstaller === 'Completed') {
        color = '#10B981';
        label = 'Complete';
      } else if (approval === 'REVISION' || t.statusWOInstaller === 'Pending Technical') {
        color = '#DC2626';
        label = 'Kendala / Revisi';
      } else if (checkedIn) {
        color = '#A380FE';
        label = 'Check-In Valid';
      } else if (isTicketAssigned(t)) {
        color = '#6657C8';
        label = 'Assigned';
      } else {
        color = '#D97706';
        label = 'Unassigned';
      }

      list.push({
        ticket: t,
        lat: coords.latitude,
        lng: coords.longitude,
        color,
        label
      });
    });
    return list;
  }, [todayTickets]);

  // Sub-Area / Cluster Quota Breakdown derived from real todayTickets
  const subAreaBreakdown = useMemo(() => {
    const groups = new Map<
      string,
      {
        name: string;
        total: number;
        assigned: number;
        unassigned: number;
        complete: number;
        issues: number;
      }
    >();

    todayTickets.forEach(t => {
      const name = String(t.clusterName || t.area || displayArea || 'Umum').trim();
      const entry = groups.get(name) || {
        name,
        total: 0,
        assigned: 0,
        unassigned: 0,
        complete: 0,
        issues: 0
      };
      entry.total += 1;
      if (isTicketAssigned(t)) entry.assigned += 1;
      else entry.unassigned += 1;

      const approval = getTicketCanonicalApprovalStatus(t);
      if (isTicketClosed(t) || approval === 'APPROVED' || t.statusWOInstaller === 'Completed') {
        entry.complete += 1;
      } else if (
        approval === 'REVISION' ||
        t.statusWOInstaller === 'Pending Technical' ||
        t.statusWOInstaller === 'Failed / Cancelled'
      ) {
        entry.issues += 1;
      }
      groups.set(name, entry);
    });

    const rows = Array.from(groups.values()).sort((a, b) => b.total - a.total);
    if (isLeaderQuotaUnavailable || metrics.totalDailyCapacity <= 0) {
      return rows.slice(0, 4).map(r => ({
        ...r,
        capacity: null as number | null,
        pct: null as number | null,
        spare: null as number | null
      }));
    }

    const totalSectorCapacity = Math.max(metrics.totalDailyCapacity, metrics.total, 1);
    const totalAssignedWeight = Math.max(
      rows.reduce((sum, r) => sum + r.total, 0),
      1
    );

    return rows.slice(0, 4).map(r => {
      const proportionalCap = Math.max(
        r.total,
        Math.round((r.total / totalAssignedWeight) * totalSectorCapacity)
      );
      const pct = proportionalCap > 0 ? Math.min(100, Math.round((r.assigned / proportionalCap) * 1000) / 10) : null;
      const spare = Math.max(0, proportionalCap - r.assigned);
      return {
        ...r,
        capacity: proportionalCap as number | null,
        pct: pct as number | null,
        spare: spare as number | null
      };
    });
  }, [todayTickets, displayArea, isLeaderQuotaUnavailable, metrics.totalDailyCapacity, metrics.total]);

  // Live Feed Tickets sorted by recency & status filter
  const liveFeedTickets = useMemo(() => {
    const list = todayTickets.filter(t => {
      const approval = getTicketCanonicalApprovalStatus(t);
      const rep = getTicketCanonicalReportStatus(t);
      const closed = isTicketClosed(t);
      const checkedIn = isTicketCheckedIn(t);
      if (feedFilter === 'checkin') return checkedIn && !closed && approval !== 'APPROVED';
      if (feedFilter === 'complete') return closed || approval === 'APPROVED' || t.statusWOInstaller === 'Completed';
      if (feedFilter === 'issue') {
        return (
          approval === 'REVISION' ||
          t.statusWOInstaller === 'Pending Technical' ||
          t.statusWOInstaller === 'Failed / Cancelled' ||
          rep === 'PENDING' ||
          rep === 'RESCHEDULE'
        );
      }
      return true;
    });

    return list
      .slice()
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.checkInAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.checkInAt || a.createdAt || 0).getTime()
      )
      .slice(0, 8);
  }, [todayTickets, feedFilter]);

  // Slot Appointment & Distribusi Jadwal (Pagi / Siang / Sore) computed from live todayTickets
  const slotScheduleBreakdown = useMemo(() => {
    const createBucket = (key: 'pagi' | 'siang' | 'sore', title: string, windowLabel: string) => ({
      key,
      title,
      windowLabel,
      total: 0,
      done: 0,
      inProgress: 0,
      unassigned: 0
    });
    const pagi = createBucket('pagi', 'Slot Pagi', '09:00 - 11:00 WIB');
    const siang = createBucket('siang', 'Slot Siang', '11:00 - 15:00 WIB');
    const sore = createBucket('sore', 'Slot Sore', '15:00 - 17:00 WIB');

    todayTickets.forEach(t => {
      const idx = normalizeSlotIndex(t.slotTime);
      const bucket = idx === 1 ? pagi : idx === 2 || idx === 3 ? siang : sore;
      bucket.total += 1;
      const stage = getCanonicalWoPrimaryStage(t);
      if (stage === 'complete_done') {
        bucket.done += 1;
      } else if (stage === 'unassigned') {
        bucket.unassigned += 1;
      } else {
        bucket.inProgress += 1;
      }
    });

    return [pagi, siang, sore].map(b => {
      const activeOrDone = b.done + b.inProgress;
      const progressPct: number | null = b.total > 0 ? Math.round((activeOrDone / b.total) * 100) : null;
      const donePct: number | null = b.total > 0 ? Math.round((b.done / b.total) * 100) : null;
      const runPct: number | null = b.total > 0 ? Math.round((b.inProgress / b.total) * 100) : null;
      return { ...b, progressPct, donePct, runPct };
    });
  }, [todayTickets]);

  // Urgent tickets requiring Leader Reassignment attention (live from todayTickets)
  const urgentReassignInfo = useMemo(() => {
    const candidates = todayTickets
      .filter(t => {
        if (!isTicketAssigned(t)) return false;
        const closed = isTicketClosed(t);
        const approval = getTicketCanonicalApprovalStatus(t);
        if (closed || approval === 'APPROVED' || t.statusWOInstaller === 'Completed' || t.statusWOInstaller === 'Installed') {
          return false;
        }
        const rep = getTicketCanonicalReportStatus(t);
        return (
          approval === 'REVISION' ||
          t.statusWOInstaller === 'Pending Technical' ||
          t.statusWOInstaller === 'Failed / Cancelled' ||
          rep === 'PENDING' ||
          Boolean(t.rejectionReason?.trim())
        );
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );

    const topTicket = candidates[0] || null;
    const recommendedReplacement = topTicket
      ? technicianSummaries
          .filter(
            s =>
              !s.isFull &&
              s.installer.name.toLowerCase().trim() !== String(topTicket.installerName || '').toLowerCase().trim()
          )
          .sort((a, b) => a.assignedCount - b.assignedCount)[0] || null
      : null;

    return {
      count: candidates.length,
      topTicket,
      recommendedReplacement
    };
  }, [todayTickets, technicianSummaries]);

  // Navigation Helpers
  const navigateWithDrilldown = (
    filterKey: WOKpiFilterKey,
    leaderTabPreset?: 'all' | 'unassigned' | 'assigned' | 'waiting' | 'in_progress' | 'completed' | 'pending' | 'problem'
  ) => {
    if (leaderContractor) setKpiContractorFilter(leaderContractor);
    if (leaderArea) setKpiAreaFilter(leaderArea);
    setActiveKpiDrilldown({
      filterKey,
      dateWIB: todayWIB,
      contractor: leaderContractor || undefined,
      area: leaderArea || undefined
    });
    if (onDrillDown) {
      onDrillDown(filterKey, {
        contractor: leaderContractor || undefined,
        area: leaderArea || undefined
      });
      return;
    }
    if (onSwitchLeaderTab) {
      onSwitchLeaderTab('wo_assignment', leaderTabPreset);
      return;
    }
    onNavigate('wo_assignment');
  };

  const handleManualSync = async () => {
    if (isRefreshingNow) return;
    setIsRefreshingNow(true);
    try {
      await triggerRefresh(
        async () => {
          await Promise.all([refreshDatabaseData(), refreshKpiSummary()]);
        },
        'Refreshing Sector Telemetry...',
        'Menyinkronkan kapasitas teknisi dan antrean sektor',
        { mode: 'banner' }
      );
      toast.success('Telemetri sektor & data Work Order berhasil disinkronkan.', 'Sinkronisasi Sukses');
    } catch {
      toast.error('Gagal menyinkronkan data ke cloud.', 'Sync Error');
    } finally {
      setIsRefreshingNow(false);
    }
  };

  const handleExportDailyRecap = () => {
    if (todayTickets.length === 0) {
      toast.warning('Belum ada data Work Order hari ini untuk diekspor.', 'Data Kosong');
      return;
    }
    try {
      const woRows = todayTickets.map((t, idx) => ({
        No: idx + 1,
        'No. WO': t.woNumber,
        'ID Pelanggan': t.idCustomer || '-',
        'Nama Pelanggan': t.customerName || '-',
        Area: t.area || '-',
        Cluster: t.clusterName || '-',
        Alamat: t.streetName || t.address || '-',
        'FAT / ODP': [t.fatCode || t.fat, t.fatPort].filter(Boolean).join(' ') || '-',
        'Slot Jadwal': t.slotTime || '-',
        Teknisi: t.installerName || 'BELUM ASSIGN',
        'Status Teknisi': t.statusWOInstaller || 'Unassigned',
        'Status Approval': getTicketCanonicalApprovalStatus(t),
        'Redaman Roset (dBm)': t.rosetRedamanDbm ?? t.technicalReport?.opticalPowerDbm ?? '-',
        'Check-In': t.checkInAt ? formatJakartaTimeOnly(t.checkInAt) : '-',
        'Check-Out': t.checkOutAt ? formatJakartaTimeOnly(t.checkOutAt) : '-'
      }));

      const techRows = richTechRows.map((r, idx) => ({
        No: idx + 1,
        'Nama Teknisi': r.summary.installer.name,
        Username: r.summary.installer.username,
        Area: r.summary.installer.area || displayArea,
        'Beban Hari Ini': `${r.summary.assignedCount} / ${r.summary.maxLimit}`,
        Selesai: r.doneCount,
        'On Progress': r.checkedInCount + r.otwAssignedCount,
        'Menunggu QC': r.approvalPendingCount,
        'Revisi / Kendala': r.issueOrRevisionCount,
        'Avg Rx (dBm)': r.avgDbm !== null ? r.avgDbm.toFixed(1) : '-',
        'Foto Geotag Valid (%)': r.housePhotoPct !== null ? `${r.housePhotoPct}%` : '—'
      }));

      const wb = XLSX.utils.book_new();
      const wsWo = XLSX.utils.json_to_sheet(woRows);
      const wsTech = XLSX.utils.json_to_sheet(techRows);
      XLSX.utils.book_append_sheet(wb, wsWo, 'WO Hari Ini');
      XLSX.utils.book_append_sheet(wb, wsTech, 'Beban Teknisi');
      const safeSector = (displayArea || 'sektor').replace(/[^a-zA-Z0-9_-]+/g, '_');
      XLSX.writeFile(wb, `Rekap_Leader_${safeSector}_${todayWIB}.xlsx`);
      toast.success(`Rekap harian ${todayTickets.length} WO berhasil diekspor ke Excel.`, 'Ekspor Berhasil');
    } catch {
      toast.error('Gagal membuat file ekspor Excel.', 'Ekspor Gagal');
    }
  };

  const openQuickAssignModal = (opts?: { ticketId?: string; installerName?: string }) => {
    const defaultTicketId = opts?.ticketId || metrics.unassignedTickets[0]?.id || '';
    const firstAvailTech =
      technicianSummaries.find(s => !s.isFull)?.installer.name ||
      myInstallers[0]?.name ||
      '';
    setModalTicketId(defaultTicketId);
    setModalInstallerName(opts?.installerName || firstAvailTech);
    const chosenT = todayTickets.find(t => t.id === defaultTicketId);
    setModalSlotTime(chosenT?.slotTime || '');
    setAssignModalOpen(true);
  };

  const executeManualAssign = async (overrideOpts?: { leaveOverride?: boolean; leaveOverrideReason?: string }) => {
    if (isSubmittingAssign) return;
    if (currentUser.role !== 'leader' && currentUser.role !== 'super_admin') {
      toast.error('Hanya akun Leader atau Superadmin yang dapat melakukan disposisi penugasan teknisi.', 'Akses Ditolak');
      return;
    }
    if (!modalTicketId || !modalInstallerName) {
      toast.error('Pilih Work Order dan Teknisi tujuan terlebih dahulu.', 'Validasi Gagal');
      return;
    }
    const targetTicket = todayTickets.find(t => t.id === modalTicketId);
    if (!targetTicket) return;

    const techSummary = technicianSummaries.find(
      s =>
        s.installer.name.toLowerCase().trim() === modalInstallerName.toLowerCase().trim() ||
        s.installer.id === modalInstallerName
    );
    if (!techSummary || !techSummary.installer?.id) {
      toast.error(
        `Akun teknisi "${modalInstallerName}" tidak ditemukan atau tidak memiliki ID akun aktif.`,
        'Teknisi Tidak Valid'
      );
      return;
    }
    if (!isLeaderQuotaUnavailable && quotaConfig.enforceStrictLimit && techSummary.isFull && !overrideOpts?.leaveOverride) {
      toast.error(
        `Kuota harian ${techSummary.installer.name} penuh (${techSummary.assignedCount}/${techSummary.maxLimit} WO).`,
        'Batas Kuota Tercapai'
      );
      return;
    }

    setIsSubmittingAssign(true);
    try {
      const res =
        modalSlotTime && modalSlotTime !== targetTicket.slotTime
          ? await bulkAssignPersonnel(
              [targetTicket.id],
              currentUser.name,
              techSummary.installer.name,
              modalSlotTime,
              undefined,
              techSummary.installer.id,
              overrideOpts
            )
          : await assignTicketPersonnel(
              targetTicket.id,
              currentUser.name,
              techSummary.installer.name,
              techSummary.installer.id,
              undefined,
              overrideOpts
            );
      if (res.success) {
        setAssignModalOpen(false);
        return;
      }
      const leaveConflict = extractInstallerLeaveConflict(res, {
        installerId: techSummary.installer.id,
        installerName: techSummary.installer.name,
        scheduleDate: getTicketAppointmentDate(targetTicket) || targetTicket.appointmentDate || todayWIB,
        workOrderId: targetTicket.id,
        woNumber: targetTicket.woNumber
      });
      if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
        setLeaveConflictModal({
          isOpen: true,
          conflict: leaveConflict.conflict,
          errorMessage: leaveConflict.errorMessage,
          isSubmitting: false,
          retryAction: async overrideReason => {
            await executeManualAssign({
              leaveOverride: true,
              leaveOverrideReason: overrideReason
            });
          }
        });
      }
    } finally {
      setIsSubmittingAssign(false);
    }
  };

  const handleConfirmManualAssign = async () => {
    await executeManualAssign();
  };

  const handleContactInstaller = (installer: User, sampleTicket?: Ticket) => {
    if (sampleTicket && onOpenWhatsApp) {
      onOpenWhatsApp(sampleTicket);
      return;
    }
    if (installer.phone && isValidPhoneNumber(installer.phone)) {
      const msg = `Halo rekan ${installer.name}, mohon update kendala/progres Work Order di sektor ${displayArea}.`;
      const waRes = buildWhatsAppClickToChatUrl(installer.phone, msg);
      if (waRes.url) {
        const link = document.createElement('a');
        link.href = waRes.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.click();
        return;
      }
    }
    toast.info(`Nomor WhatsApp ${installer.name}: ${installer.phone || 'belum terdaftar'}`, 'Info Kontak');
  };

  const gradeInfo = useMemo(() => {
    const pct = metrics.slaPct;
    if (metrics.total === 0 || pct === null) {
      return { grade: 'STANDBY', cls: 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#35105E] dark:text-[#dab9ff]' };
    }
    if (pct >= 95) return { grade: 'GRADE A+', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' };
    if (pct >= 85) return { grade: 'GRADE A', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' };
    if (pct >= 70) return { grade: 'GRADE B', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300' };
    return { grade: 'GRADE C', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300' };
  }, [metrics.slaPct, metrics.total]);

  const topTechRows = richTechRows.slice(0, 5);
  const compactTechRows = richTechRows.slice(5);

  const sectorSubAreaSummaryText = useMemo(() => {
    if (subAreaBreakdown.length === 0) return `Sektor ${displayArea}`;
    return subAreaBreakdown
      .slice(0, 3)
      .map(s => `${s.name} (${s.total})`)
      .join(', ');
  }, [subAreaBreakdown, displayArea]);

  if (isLeaderScopeMissing) {
    return (
      <section
        data-testid="leader-scope-unavailable"
        className="rounded-2xl bg-[#FFF2D9] dark:bg-amber-950/40 border border-[#F2CF95] dark:border-amber-700/70 p-6 text-center space-y-3 my-2"
      >
        <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-[#9D661F] dark:text-amber-300 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h2 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
          Konfigurasi Scope Leader Belum Tersedia
        </h2>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-amber-100/90 max-w-lg mx-auto leading-relaxed">
          Akun Leader Anda belum terikat ke data Kontraktor yang sah. Sistem menonaktifkan ringkasan sektor sementara agar tidak menampilkan data dari kontraktor atau area yang keliru. Hubungi Super Admin untuk melengkapi profil Kontraktor dan Area Anda.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col w-full space-y-4 pb-6">
      {/* ==================================================================== */}
      {/* 1. UNIVERSAL LEADER COMMAND HUB (Emerald / Teal Field Command)       */}
      {/* ==================================================================== */}
      <DashboardCommandHub
        role="leader"
        headline={`Vendor ${displayContractor} · Sektor ${displayArea}`}
        metadataItems={[
          formatAppointmentDateDisplay(todayWIB),
          metrics.clusterNames.length > 0 ? metrics.clusterNames.slice(0, 3).join(', ') : null,
          `Leader ${displayArea}`
        ]}
        isSyncing={isRefreshingNow}
        onSyncClick={handleManualSync}
        utilitySlot={
          <KpiFreshnessBadge
            status={freshnessStatus}
            lastUpdatedAt={lastKpiUpdatedAt}
            errorMessage={kpiError}
            compact
          />
        }
        primaryAction={{
          id: 'leader_quick_assign',
          label: 'Disposisi Instan WO',
          icon: <Plus className="w-4 h-4" />,
          onClick: () => openQuickAssignModal()
        }}
        quickActions={[
          {
            id: 'leader_maps',
            label: 'Monitoring Maps',
            icon: <MapIcon className="w-3.5 h-3.5" />,
            onClick: () => onNavigate('monitoring_maps')
          },
          {
            id: 'leader_recap',
            label: 'Rekap Harian',
            icon: <ExternalLink className="w-3.5 h-3.5" />,
            onClick: handleExportDailyRecap
          },
          {
            id: 'leader_assign_page',
            label: 'Assign WO',
            icon: <UserCheck className="w-3.5 h-3.5" />,
            onClick: () =>
              onSwitchLeaderTab
                ? onSwitchLeaderTab('wo_assignment', 'unassigned')
                : onNavigate('wo_assignment')
          },
          {
            id: 'leader_reassign_page',
            label: 'Reassign',
            icon: <ArrowRightLeft className="w-3.5 h-3.5" />,
            onClick: () =>
              onSwitchLeaderTab ? onSwitchLeaderTab('reassign_wo') : onNavigate('reassign_wo')
          }
        ]}
      />

      {kpiError && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            freshnessStatus === 'STALE'
              ? 'bg-[#FFF2D9] dark:bg-amber-950/40 border-[#F2CF95] dark:border-amber-700/60 text-[#9D661F] dark:text-amber-200'
              : 'bg-[#FCE9EB] dark:bg-rose-950/40 border-[#F3C5CA] dark:border-rose-700/60 text-[#9B2C37] dark:text-rose-200'
          }`}
        >
          <span className="font-semibold">
            {freshnessStatus === 'STALE'
              ? `Menampilkan snapshot KPI terakhir (STALE) — pembaruan gagal: ${kpiError}`
              : `Data ringkasan KPI server gagal dimuat: ${kpiError}`}
          </span>
          <button
            type="button"
            onClick={handleManualSync}
            className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 text-[11px] font-bold cursor-pointer shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 2. PRIMARY 3D FLOATING KPI GRID (6 Tactile Cards)                    */}
      {/* ==================================================================== */}
      <section aria-label="Ringkasan KPI Utama Leader" className={`grid gap-3 ${isCompactUI ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3 xl:grid-cols-6'}`}>
        {/* Card 1: TOTAL WO HARI INI */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`${KPI_DEFINITIONS.total_today.label}: ${metrics.total} WO`}
          onClick={() => navigateWithDrilldown('total_today', 'all')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigateWithDrilldown('total_today', 'all');
            }
          }}
          className="bg-white dark:bg-[#1A0E2E] rounded-2xl p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.05),inset_0_1px_0_rgba(255,255,255,0.95)] hover:shadow-[0_6px_16px_rgba(var(--theme-primary-deep-rgb),0.12)] transition-all duration-200 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-snug">
              {KPI_DEFINITIONS.total_today.label}
            </span>
            <Inbox className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
          </div>
          <div className="my-2">
            <div
              className="text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-none tracking-tight tabular-nums"
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            >
              <AnimatedCount value={metrics.total} padStart={2} isLoading={showLoadingPlaceholder} />{' '}
              <span className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">WO</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1 mt-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />
              {isLeaderQuotaUnavailable ? (
                <span className="text-[#9B2C37] dark:text-rose-300 font-semibold">Kapasitas: Tidak tersedia</span>
              ) : (
                <span>Kapasitas Sektor: <AnimatedCount value={metrics.totalDailyCapacity} suffix=" WO" isLoading={showLoadingPlaceholder} /></span>
              )}
            </div>
          </div>
          <div className="w-full bg-[var(--theme-primary-soft)] dark:bg-[#2A1650] rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-[var(--theme-primary)] dark:bg-[#A78BFA] h-1.5 rounded-full transition-all"
              style={{
                width: `${
                  metrics.totalDailyCapacity > 0
                    ? Math.min(100, Math.round((metrics.total / metrics.totalDailyCapacity) * 100))
                    : 0
                }%`
              }}
            />
          </div>
        </div>

        {/* Card 2: BELUM ASSIGN (Actionable when > 0) */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`${KPI_DEFINITIONS.unassigned.label}: ${metrics.unassignedTickets.length} WO`}
          onClick={() => navigateWithDrilldown('unassigned', 'unassigned')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigateWithDrilldown('unassigned', 'unassigned');
            }
          }}
          className={`bg-white dark:bg-[#1A0E2E] rounded-2xl p-3.5 transition-all duration-200 flex flex-col justify-between border relative overflow-hidden cursor-pointer hover:-translate-y-0.5 ${
            metrics.unassignedTickets.length > 0
              ? 'border-amber-300 dark:border-amber-700/70 shadow-[0_2px_10px_rgba(245,158,11,0.12)]'
              : 'border-[var(--theme-border)] dark:border-[#35105E] shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.05)]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className={`text-xs font-bold leading-snug ${metrics.unassignedTickets.length > 0 ? 'text-amber-900 dark:text-amber-200' : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'}`}>
              {KPI_DEFINITIONS.unassigned.label}
            </span>
            {metrics.unassignedTickets.length > 0 ? (
              <span className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-amber-100 dark:bg-amber-950/75 text-amber-900 dark:text-amber-200 border border-amber-300/70 inline-flex items-center gap-1 shrink-0">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>Perlu Assign</span>
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 shrink-0">
                Terdisposisi
              </span>
            )}
          </div>
          <div className="my-2">
            <div
              className={`text-2xl font-extrabold leading-none tracking-tight tabular-nums ${
                metrics.unassignedTickets.length > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-[var(--theme-text-primary)] dark:text-white'
              }`}
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            >
              <AnimatedCount value={metrics.unassignedTickets.length} padStart={2} isLoading={showLoadingPlaceholder} />{' '}
              <span className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">WO</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-medium flex items-center gap-1 mt-1.5">
              <Clock className="w-3 h-3 text-amber-700 dark:text-amber-300 shrink-0" />
              <span>
                {metrics.unassignedTickets.length > 0
                  ? `Antre terlama: ${metrics.oldestUnassignedWait}`
                  : 'Semua WO telah ditugaskan'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              if (metrics.unassignedTickets.length > 0) {
                openQuickAssignModal();
              } else {
                navigateWithDrilldown('assigned', 'assigned');
              }
            }}
            className={`w-full py-1.5 text-[11px] text-center cursor-pointer ${
              metrics.unassignedTickets.length > 0
                ? 'mj-btn-leader-warning mj-btn-xs'
                : 'mj-btn-leader-neutral mj-btn-xs'
            }`}
          >
            {metrics.unassignedTickets.length > 0 ? 'Assign Sekarang' : 'Lihat Penugasan'}
          </button>
        </div>

        {/* Card 3: CHECK-IN / PROGRESS */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`${KPI_DEFINITIONS.checked_in_progress.label}: ${metrics.progressLapanganTotal} WO`}
          onClick={() => navigateWithDrilldown('checked_in_progress', 'in_progress')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigateWithDrilldown('checked_in_progress', 'in_progress');
            }
          }}
          className="bg-white dark:bg-[#1A0E2E] rounded-2xl p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.05)] hover:shadow-[0_6px_16px_rgba(46,125,139,0.12)] transition-all duration-200 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-snug">
              {KPI_DEFINITIONS.checked_in_progress.label}
            </span>
            <Compass className="w-4 h-4 text-[#2E7D8B] dark:text-[#DAB9FF] shrink-0" />
          </div>
          <div className="my-2">
            <div
              className="text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-none tracking-tight tabular-nums"
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            >
              <AnimatedCount value={metrics.progressLapanganTotal} padStart={2} isLoading={showLoadingPlaceholder} />{' '}
              <span className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">WO</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex flex-wrap items-center gap-x-1 gap-y-0.5 mt-1.5 leading-snug">
              <strong className="text-[#2E7D8B] dark:text-[#DAB9FF]">
                <AnimatedCount value={metrics.checkedInProgress} suffix=" Check-in" isLoading={showLoadingPlaceholder} />
              </strong>
              <span>
                • <AnimatedCount value={metrics.otwAssigned} suffix=" Menunggu Check-in" isLoading={showLoadingPlaceholder} />
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
            <span>Foto Rumah Valid: <AnimatedCount value={metrics.houseGeotagPct} suffix="%" isLoading={showLoadingPlaceholder} /></span>
            <Camera className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />
          </div>
        </div>

        {/* Card 4: BUTUH APPROVAL (Actionable when > 0) */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`${KPI_DEFINITIONS.butuh_approval.label}: ${metrics.butuhApproval} WO`}
          onClick={() => navigateWithDrilldown('butuh_approval', 'all')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigateWithDrilldown('butuh_approval', 'all');
            }
          }}
          className={`bg-white dark:bg-[#1A0E2E] rounded-2xl p-3.5 transition-all duration-200 flex flex-col justify-between border cursor-pointer ${
            metrics.butuhApproval > 0
              ? 'border-amber-300 dark:border-amber-700/70 shadow-[0_2px_10px_rgba(245,158,11,0.12)]'
              : 'border-[var(--theme-border)] dark:border-[#35105E] shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.05)]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className={`text-xs font-bold leading-snug ${metrics.butuhApproval > 0 ? 'text-amber-900 dark:text-amber-200' : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'}`}>
              {KPI_DEFINITIONS.butuh_approval.label}
            </span>
            <ClipboardCheck className={`w-4 h-4 shrink-0 ${metrics.butuhApproval > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'}`} />
          </div>
          <div className="my-2">
            <div
              className={`text-2xl font-extrabold leading-none tracking-tight tabular-nums ${
                metrics.butuhApproval > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-[var(--theme-text-primary)] dark:text-white'
              }`}
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            >
              <AnimatedCount value={metrics.butuhApproval} padStart={2} isLoading={showLoadingPlaceholder} />{' '}
              <span className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">WO</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-1.5">
              {metrics.butuhApproval > 0 ? 'Menunggu verifikasi Dispatch' : 'Antrean QC bersih'}
            </div>
          </div>
          <div className="w-full bg-[var(--theme-primary-soft)] dark:bg-[#2A1650] rounded-full h-1.5 overflow-hidden">
            <div
              className={`${metrics.butuhApproval > 0 ? 'bg-amber-500 dark:bg-amber-400' : 'bg-[var(--theme-primary)] dark:bg-[#A78BFA]'} h-1.5 rounded-full transition-all`}
              style={{
                width: `${metrics.total > 0 ? Math.min(100, Math.round((metrics.butuhApproval / metrics.total) * 100)) : 0}%`
              }}
            />
          </div>
        </div>

        {/* Card 5: COMPLETE */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`${KPI_DEFINITIONS.approved_done.shortLabel}: ${metrics.complete} WO`}
          onClick={() => navigateWithDrilldown('approved_done', 'completed')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigateWithDrilldown('approved_done', 'completed');
            }
          }}
          className="bg-white dark:bg-[#1A0E2E] rounded-2xl p-3.5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.05)] hover:shadow-[0_6px_14px_rgba(16,185,129,0.14)] transition-all duration-200 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-snug">
              {KPI_DEFINITIONS.approved_done.shortLabel}
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
          </div>
          <div className="my-2">
            <div
              className="text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-none tracking-tight tabular-nums"
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            >
              <AnimatedCount value={metrics.complete} padStart={2} isLoading={showLoadingPlaceholder} />{' '}
              <span className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">WO</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center justify-between mt-1.5 tabular-nums">
              <span>
                Completion: <strong><AnimatedCount value={metrics.slaPct} suffix="%" isLoading={showLoadingPlaceholder} /></strong>
              </span>
              <span>
                Avg: <strong>{metrics.avgDurationLabel}</strong>
              </span>
            </div>
          </div>
          <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Approved - Complete</span>
          </div>
        </div>

        {/* Card 6: KENDALA / REVISI (Actionable when > 0) */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`${KPI_DEFINITIONS.kendala_revisi.label}: ${metrics.kendalaRevisiTotal} WO`}
          onClick={() => navigateWithDrilldown('kendala_revisi', 'all')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigateWithDrilldown('kendala_revisi', 'all');
            }
          }}
          className={`bg-white dark:bg-[#1A0E2E] rounded-2xl p-3.5 transition-all duration-200 flex flex-col justify-between border cursor-pointer ${
            metrics.kendalaRevisiTotal > 0
              ? 'border-rose-300 dark:border-rose-700/70 shadow-[0_2px_10px_rgba(239,68,68,0.12)]'
              : 'border-[var(--theme-border)] dark:border-[#35105E] shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.05)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs font-bold leading-snug ${metrics.kendalaRevisiTotal > 0 ? 'text-rose-900 dark:text-rose-200' : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'}`}>
              {KPI_DEFINITIONS.kendala_revisi.label}
            </span>
            <AlertTriangle className={`w-4 h-4 shrink-0 ${metrics.kendalaRevisiTotal > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'}`} />
          </div>
          <div className="my-2">
            <div
              className={`text-2xl font-extrabold leading-none tracking-tight tabular-nums ${
                metrics.kendalaRevisiTotal > 0
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-[var(--theme-text-primary)] dark:text-white'
              }`}
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            >
              <AnimatedCount value={metrics.kendalaRevisiTotal} padStart={2} isLoading={showLoadingPlaceholder} />{' '}
              <span className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">WO</span>
            </div>
            <div className="text-[11px] flex flex-col gap-0.5 mt-1.5">
              <span className="text-amber-800 dark:text-amber-300 font-semibold">
                <AnimatedCount value={metrics.revisionCount} suffix=" Revisi QC" isLoading={showLoadingPlaceholder} />
              </span>
              <span className="text-rose-700 dark:text-rose-300 font-semibold">
                <AnimatedCount value={metrics.pendingTechnicalCount} suffix=" Pending / Cancel" isLoading={showLoadingPlaceholder} />
              </span>
            </div>
          </div>
          <div className="w-full bg-rose-100 dark:bg-rose-950/60 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-rose-600 h-1.5 rounded-full transition-all"
              style={{
                width: `${
                  metrics.total > 0 ? Math.min(100, Math.round((metrics.kendalaRevisiTotal / metrics.total) * 100)) : 0
                }%`
              }}
            />
          </div>
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 3. SECONDARY METRIC STRIP (Capacity, Balance, Geotag, Splicing FTR)  */}
      {/* ==================================================================== */}
      <section className="w-full bg-[var(--theme-bg-secondary)] dark:bg-[#22123F] rounded-2xl p-2.5 shadow-[inset_0_1px_2px_rgba(var(--theme-text-rgb),0.04)] border border-[var(--theme-border)] dark:border-[#35105E]">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (onSwitchLeaderTab) onSwitchLeaderTab('installer_mgmt');
              else onNavigate('installer_mgmt');
            }}
            className="min-w-0 flex items-center gap-3 px-3 py-2.5 bg-white dark:bg-[#1A0E2E] rounded-xl shadow-xs hover:ring-1 hover:ring-[var(--theme-primary)]/40 transition-all cursor-pointer text-left"
          >
            <div className="w-8 h-8 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#35105E] flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0">
              <Users2 className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-bold">
                Kapasitas Armada
              </div>
              <div className="text-xs sm:text-sm text-[var(--theme-text-primary)] dark:text-white font-bold tabular-nums leading-snug">
                <AnimatedCount value={myInstallers.length} isLoading={showLoadingPlaceholder} />/<AnimatedCount value={allScopedInstallersIncludingInactive.length || myInstallers.length} isLoading={showLoadingPlaceholder} /> Teknisi Aktif{' '}
                <span className="text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                  (<AnimatedCount value={metrics.availableTechsCount} suffix=" Siap Slot" isLoading={showLoadingPlaceholder} />)
                </span>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigateWithDrilldown('assigned', 'assigned')}
            className="min-w-0 flex items-center gap-3 px-3 py-2.5 bg-white dark:bg-[#1A0E2E] rounded-xl shadow-xs hover:ring-1 hover:ring-[#2E7D8B]/40 transition-all cursor-pointer text-left"
          >
            <div className="w-8 h-8 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-[#35105E] flex items-center justify-center text-[#2E7D8B] dark:text-[#dab9ff] shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-bold">
                Rata-rata Beban
              </div>
              <div className="text-xs sm:text-sm text-[var(--theme-text-primary)] dark:text-white font-bold tabular-nums leading-snug">
                <AnimatedCount value={metrics.avgLoadPerTech} decimals={1} suffix=" WO / Teknisi" isLoading={showLoadingPlaceholder} />{' '}
                <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] text-[11px] font-normal">
                  {isLeaderQuotaUnavailable ? '(Kuota tidak tersedia)' : `(Maks ${quotaConfig.defaultMaxDailyQuota}.0)`}
                </span>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigateWithDrilldown('checked_in_progress', 'in_progress')}
            className="min-w-0 flex items-center gap-3 px-3 py-2.5 bg-white dark:bg-[#1A0E2E] rounded-xl shadow-xs hover:ring-1 hover:ring-[var(--theme-primary)]/40 transition-all cursor-pointer text-left"
          >
            <div className="w-8 h-8 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#35105E] flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-bold">
                Geotag Photo Rate
              </div>
              <div className="text-xs sm:text-sm text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-bold tabular-nums leading-snug">
                <AnimatedCount value={metrics.houseGeotagPct} suffix="% Valid" isLoading={showLoadingPlaceholder} />{' '}
                <span className="text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
                  (<AnimatedCount value={metrics.houseValidCount} isLoading={showLoadingPlaceholder} />/<AnimatedCount value={metrics.houseEligibleCount} isLoading={showLoadingPlaceholder} /> Rumah)
                </span>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigateWithDrilldown('approved_done', 'completed')}
            className="min-w-0 flex items-center gap-3 px-3 py-2.5 bg-white dark:bg-[#1A0E2E] rounded-xl shadow-xs hover:ring-1 hover:ring-emerald-500/40 transition-all cursor-pointer text-left"
          >
            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-800 dark:text-emerald-300 shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-bold">
                Splicing 1st-Time Right
              </div>
              <div className="text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 font-bold tabular-nums leading-snug">
                <AnimatedCount value={metrics.ftrRatePct} suffix="%" isLoading={showLoadingPlaceholder} />{' '}
                <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] text-[11px] font-normal">
                  ({metrics.ftrDenominator > 0 ? `${metrics.ftrNumerator}/${metrics.ftrDenominator} lolos` : 'Belum ada laporan'}{metrics.avgRxLabel !== '-' ? ` · ${metrics.avgRxLabel} avg` : ''})
                </span>
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 3B. SLOT APPOINTMENT & DISTRIBUSI JADWAL (PAGI / SIANG / SORE)       */}
      {/* ==================================================================== */}
      <section className="w-full bg-white dark:bg-[#1A0E2E] rounded-2xl p-4 sm:p-5 shadow-[0_4px_20px_-4px_rgba(var(--theme-text-rgb),0.06)] dark:shadow-[0_1px_3px_rgba(33,24,58,0.04),0_8px_16px_-4px_rgba(53,16,94,0.06)] border border-[var(--theme-border)] dark:border-[#35105E]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div>
            <h2
              className="text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white font-extrabold tracking-tight"
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            >
              Slot Appointment &amp; Distribusi Jadwal
            </h2>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              Monitoring load slot pelanggan per shift lapangan hari ini ({todayTickets.length} WO terdaftar).
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-[#2B174D] border border-[var(--theme-primary-border)] dark:border-[#5B35B1] text-[10.5px] font-mono font-bold text-[#2E7D8B] dark:text-[#dab9ff]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2E7D8B] dark:bg-[#7135B5]" />
            TIMEZONE: WIB (GMT+7)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {slotScheduleBreakdown.map(slot => (
            <button
              key={slot.key}
              type="button"
              onClick={() => {
                if (slot.unassigned > 0) {
                  openQuickAssignModal();
                } else if (onSwitchLeaderTab) {
                  onSwitchLeaderTab('wo_assignment', 'all');
                } else {
                  onNavigate('wo_assignment');
                }
              }}
              className="text-left p-3.5 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3E246F] hover:border-[var(--theme-primary)] dark:hover:border-[#7135B5] transition-all cursor-pointer space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    <Clock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                    <span>{slot.title}</span>
                  </div>
                  <div className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-0.5">
                    {slot.windowLabel}
                  </div>
                </div>
                <span className="text-base font-extrabold font-mono text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                  <AnimatedCount value={slot.total} isLoading={showLoadingPlaceholder} /> <span className="text-[11px] font-semibold text-[var(--theme-text-muted)]">WO</span>
                </span>
              </div>

              <div className="flex items-center justify-between text-[11px] font-bold">
                {slot.unassigned > 0 ? (
                  <span className="text-[#BA1A1A] dark:text-rose-300">
                    • <AnimatedCount value={slot.unassigned} suffix=" Belum Assign" isLoading={showLoadingPlaceholder} />
                  </span>
                ) : (
                  <span className="text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                    Progress Eksekusi
                  </span>
                )}
                <span className="font-mono text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                  <AnimatedCount value={slot.progressPct} suffix="% Terjadwal" isLoading={showLoadingPlaceholder} />
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-[#E4ECF5] dark:bg-[#2A1650] overflow-hidden flex">
                {slot.donePct !== null && slot.donePct > 0 && (
                  <div className="bg-emerald-500 h-full transition-all" style={{ width: `${slot.donePct}%` }} />
                )}
                {slot.runPct !== null && slot.runPct > 0 && (
                  <div className="bg-[var(--theme-primary)] dark:bg-[#7135B5] h-full transition-all" style={{ width: `${slot.runPct}%` }} />
                )}
              </div>

              <div className="flex items-center justify-between text-[10.5px] font-semibold tabular-nums pt-0.5">
                <span className="text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">● <AnimatedCount value={slot.inProgress} suffix=" Berjalan" isLoading={showLoadingPlaceholder} /></span>
                <span className="text-emerald-700 dark:text-emerald-300">● <AnimatedCount value={slot.done} suffix=" Selesai" isLoading={showLoadingPlaceholder} /></span>
                <span className={slot.unassigned > 0 ? 'text-[#BA1A1A] dark:text-rose-300' : 'text-[var(--theme-text-muted)] dark:text-[#A78BFA]'}>
                  ● <AnimatedCount value={slot.unassigned} suffix=" Unassigned" isLoading={showLoadingPlaceholder} />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 4. TWO-COLUMN OPERATIONAL CORE WORKSPACE (7 Col Left / 5 Col Right)  */}
      {/* ==================================================================== */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (col-span-7) */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          {/* a. Workload & Assignment Distribution Matrix */}
          <div className="bg-white dark:bg-[#1A0E2E] rounded-2xl p-4 sm:p-5 shadow-[0_4px_20px_-4px_rgba(var(--theme-text-rgb),0.06)] dark:shadow-[0_1px_3px_rgba(33,24,58,0.04),0_8px_16px_-4px_rgba(53,16,94,0.06)] border border-[var(--theme-border)] dark:border-[#35105E]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E] mb-3.5">
              <div>
                <h2
                  className="text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white font-extrabold tracking-tight"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  Distribusi Beban Kerja Teknisi ({myInstallers.length} Personil)
                </h2>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Monitoring utilisasi kuota pengerjaan dan status live di Sektor {displayArea}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => (onSwitchLeaderTab ? onSwitchLeaderTab('installer_mgmt') : onNavigate('installer_mgmt'))}
                className="mj-btn-leader-neutral mj-btn-xs px-3 py-1 rounded-full text-[11px] cursor-pointer"
              >
                Kelola Tim ({myInstallers.length})
              </button>
            </div>

            {richTechRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] space-y-2">
                <Users2 className="w-8 h-8 mx-auto opacity-50 text-[var(--theme-primary)]" />
                <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white">
                  Belum ada teknisi aktif terdaftar untuk {displayContractor}
                </div>
                <button
                  type="button"
                  onClick={() => (onSwitchLeaderTab ? onSwitchLeaderTab('installer_mgmt') : onNavigate('installer_mgmt'))}
                  className="mj-btn-leader-primary mj-btn-compact px-3.5 py-1.5 text-xs cursor-pointer"
                >
                  + Tambah Akun Teknisi
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {topTechRows.map(row => {
                  const { summary, doneCount, checkedInCount, otwAssignedCount, issueOrRevisionCount, issueNote, avgDbm, housePhotoPct } = row;
                  const inst = summary.installer;
                  const hasIssue = issueOrRevisionCount > 0;
                  const isFull = summary.isFull;
                  const cardBorderCls = hasIssue
                    ? 'border border-amber-300 dark:border-amber-700/70'
                    : isFull
                    ? 'border border-[var(--theme-primary-border)] dark:border-[#5B35B1]'
                    : 'border border-[var(--theme-border)] dark:border-[#35105E]';

                  const barColor = hasIssue
                    ? 'bg-amber-500'
                    : isFull
                    ? 'bg-[var(--theme-primary-deep)]'
                    : summary.liveTone === 'onsite'
                    ? 'bg-emerald-500'
                    : summary.liveTone === 'enroute'
                    ? 'bg-[#2E7D8B]'
                    : 'bg-[var(--theme-primary)]';

                  const quotaSuffix = isLeaderQuotaUnavailable
                    ? `${summary.assignedCount} WO`
                    : `${summary.assignedCount}/${summary.maxLimit}`;
                  const statusPill = hasIssue
                    ? {
                        label: `Butuh Bantuan Leader (${quotaSuffix})`,
                        cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                      }
                    : !isLeaderQuotaUnavailable && isFull
                    ? {
                        label: `Kapasitas Penuh (${quotaSuffix})`,
                        cls: 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950/70 dark:text-purple-200'
                      }
                    : summary.liveTone === 'onsite'
                    ? {
                        label: `Lokasi Pelanggan (${quotaSuffix})`,
                        cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
                      }
                    : summary.liveTone === 'enroute'
                    ? {
                        label: `On Field (${quotaSuffix})`,
                        cls: 'bg-[var(--theme-secondary-soft)] text-[#2E7D8B] dark:bg-[#35105E] dark:text-[#dab9ff]'
                      }
                    : {
                        label: isLeaderQuotaUnavailable ? `Aktif (${quotaSuffix})` : `Tersedia (${quotaSuffix})`,
                        cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
                      };

                  return (
                    <div
                      key={inst.id}
                      className={`p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#2A1650] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardBorderCls}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#35105E] flex items-center justify-center font-extrabold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] text-xs shadow-inner shrink-0">
                          {getInitials(inst.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm text-[var(--theme-text-primary)] dark:text-white font-bold truncate">
                              {inst.name}
                            </span>
                            <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[#E4ECF5] dark:bg-[#35105E] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold">
                              @{inst.username}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${statusPill.cls}`}>
                              {statusPill.label}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                              {doneCount} Selesai
                            </span>
                            {checkedInCount + otwAssignedCount > 0 && (
                              <>
                                <span>•</span>
                                <span className="text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-medium">
                                  {checkedInCount > 0
                                    ? `${checkedInCount} On Progress (${summary.liveLocationLabel})`
                                    : `${otwAssignedCount} Terjadwal`}
                                </span>
                              </>
                            )}
                            {hasIssue && (
                              <>
                                <span>•</span>
                                <span className="text-amber-700 dark:text-amber-300 font-bold truncate max-w-[240px]">
                                  {issueOrRevisionCount} Kendala{issueNote ? ` (${issueNote})` : ''}
                                </span>
                              </>
                            )}
                            {!hasIssue && avgDbm !== null && (
                              <>
                                <span>•</span>
                                <span className="font-mono">Avg: {avgDbm.toFixed(1)} dBm</span>
                              </>
                            )}
                            {!hasIssue && avgDbm === null && (
                              <>
                                <span>•</span>
                                <span>Foto Rumah: {housePhotoPct !== null ? `${housePhotoPct}%` : '—'}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 sm:self-center shrink-0">
                        <div className="w-24 bg-[#E4ECF5] dark:bg-[#35105E] rounded-full h-2 overflow-hidden">
                          <div
                            className={`${barColor} h-2 rounded-full transition-all`}
                            style={{ width: `${summary.utilizationPct}%` }}
                          />
                        </div>

                        {hasIssue ? (
                          <button
                            type="button"
                            onClick={() => handleContactInstaller(inst, row.activeTickets[0])}
                            className="mj-btn-leader-warning mj-btn-xs px-3 py-1.5 text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Kontak</span>
                          </button>
                        ) : !isLeaderQuotaUnavailable && isFull && quotaConfig.enforceStrictLimit ? (
                          <button
                            type="button"
                            disabled
                            className="mj-btn-leader-neutral mj-btn-xs px-3 py-1.5 text-[11px]"
                          >
                            Maksimal
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openQuickAssignModal({
                                installerName: inst.name
                              })
                            }
                            className={`px-3 py-1.5 text-[11px] flex items-center gap-1 cursor-pointer ${
                              summary.assignedCount <= Math.floor(summary.maxLimit / 2)
                                ? 'mj-btn-leader-primary mj-btn-xs'
                                : 'mj-btn-leader-neutral mj-btn-xs text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
                            }`}
                          >
                            <Send className="w-3 h-3" />
                            <span>{summary.assignedCount <= Math.floor(summary.maxLimit / 2) ? 'Assign WO' : '+ 1 Assign'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Compact grid for remaining technicians (> 5) */}
                {compactTechRows.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1">
                    {compactTechRows.map(row => {
                      const s = row.summary;
                      return (
                        <div
                          key={s.installer.id}
                          className={`p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] border flex items-center justify-between gap-2 ${
                            s.isFull
                              ? 'border-emerald-300 dark:border-emerald-800'
                              : s.liveTone === 'enroute' || s.liveTone === 'onsite'
                              ? 'border-[var(--theme-primary-border)] dark:border-[#5B35B1]'
                              : 'border-[var(--theme-border)] dark:border-[#35105E]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                              {s.installer.name}
                            </div>
                            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate tabular-nums">
                              @{s.installer.username} • {s.assignedCount}/{s.maxLimit} WO ({s.liveStatusLabel})
                            </div>
                          </div>
                          {s.isFull ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : s.liveTone === 'enroute' ? (
                            <Bike className="w-4 h-4 text-[#2E7D8B] dark:text-[#dab9ff] shrink-0" />
                          ) : (
                            <button
                              type="button"
                              onClick={() => openQuickAssignModal({ installerName: s.installer.name })}
                              className="mj-btn-leader-primary mj-btn-xs px-2.5 py-0.5 text-[10px] shrink-0 cursor-pointer"
                            >
                              Assign
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* b. Live Feed Tiket & Progres Pelanggan */}
          <div className="bg-white dark:bg-[#1A0E2E] rounded-2xl p-4 sm:p-5 shadow-[0_4px_20px_-4px_rgba(var(--theme-text-rgb),0.06)] dark:shadow-[0_1px_3px_rgba(33,24,58,0.04),0_8px_16px_-4px_rgba(53,16,94,0.06)] border border-[var(--theme-border)] dark:border-[#35105E]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E] mb-3">
              <div>
                <h2
                  className="text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white font-extrabold tracking-tight"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  Live Feed Tiket &amp; Progres Pelanggan
                </h2>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Work order aktif sektor {displayArea} ({todayTickets.length} WO hari ini).
                </p>
              </div>
            </div>

            {/* Feed Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap mb-3">
              {(
                [
                  { id: 'all', label: 'Semua', count: todayTickets.length },
                  { id: 'checkin', label: 'Check-In', count: metrics.checkedInProgress },
                  { id: 'issue', label: 'Kendala/Revisi', count: metrics.kendalaRevisiTotal },
                  { id: 'complete', label: 'Selesai', count: metrics.complete }
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFeedFilter(tab.id)}
                  className={`px-3 py-1 rounded-full text-[11px] cursor-pointer ${
                    feedFilter === tab.id
                      ? 'mj-btn-leader-secondary mj-btn-xs'
                      : 'mj-btn-leader-neutral mj-btn-xs'
                  }`}
                >
                  {tab.label} (<AnimatedCount value={tab.count} isLoading={showLoadingPlaceholder} />)
                </button>
              ))}
            </div>

            {liveFeedTickets.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Tidak ada Work Order pada kategori filter ini.
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-[var(--theme-border)] dark:divide-[#35105E]/70">
                {liveFeedTickets.map(t => {
                  const approval = getTicketCanonicalApprovalStatus(t);
                  const rep = getTicketCanonicalReportStatus(t);
                  const closed = isTicketClosed(t);
                  const checkedIn = isTicketCheckedIn(t);
                  const assigned = isTicketAssigned(t);

                  const outcomeUpper = String(
                    t.dispatchApprovalStatus || t.statusWOAgent || ''
                  ).toUpperCase();

                  const assignedStyle = getNeonBadgeToneClasses('violet_glass');
                  let pill = {
                    label: 'ASSIGNED',
                    dot: assignedStyle.dot,
                    cls: assignedStyle.container
                  };

                  if (!assigned) {
                    const neutralStyle = getNeonBadgeToneClasses('slate_neutral');
                    pill = {
                      label: 'UNASSIGNED',
                      dot: neutralStyle.dot,
                      cls: neutralStyle.container
                    };
                  } else if (approval === 'REVISION') {
                    const pinkStyle = getNeonBadgeToneClasses('pink_neon');
                    pill = {
                      label: 'REQUESTED (REVISI)',
                      dot: pinkStyle.dot,
                      cls: pinkStyle.container
                    };
                  } else if (rep === 'RESCHEDULE' || outcomeUpper.includes('RESCHEDULE')) {
                    const blueStyle = getNeonBadgeToneClasses('blue_neon');
                    pill = {
                      label: 'RESCHEDULE',
                      dot: blueStyle.dot,
                      cls: blueStyle.container
                    };
                  } else if (rep === 'CANCEL' || outcomeUpper.includes('CANCEL')) {
                    const crimsonStyle = getNeonBadgeToneClasses('crimson_neon');
                    pill = {
                      label: 'CANCEL',
                      dot: crimsonStyle.dot,
                      cls: crimsonStyle.container
                    };
                  } else if (
                    t.statusWOInstaller === 'Pending Technical' ||
                    rep === 'PENDING' ||
                    (approval === 'APPROVED' && outcomeUpper.includes('PENDING'))
                  ) {
                    const amberStyle = getNeonBadgeToneClasses('amber_neon');
                    pill = {
                      label: 'PENDING LAPANGAN',
                      dot: amberStyle.dot,
                      cls: amberStyle.container
                    };
                  } else if (closed || approval === 'APPROVED' || t.statusWOInstaller === 'Completed') {
                    const emeraldStyle = getNeonBadgeToneClasses('emerald_neon');
                    pill = {
                      label: 'COMPLETE (SELESAI)',
                      dot: emeraldStyle.dot,
                      cls: emeraldStyle.container
                    };
                  } else if (approval === 'BUTUH APPROVAL') {
                    const orangeStyle = getNeonBadgeToneClasses('orange_neon');
                    pill = {
                      label: 'MENUNGGU QC DISPATCH',
                      dot: orangeStyle.dot,
                      cls: orangeStyle.container
                    };
                  } else if (checkedIn) {
                    const fuchsiaStyle = getNeonBadgeToneClasses('fuchsia_neon');
                    pill = {
                      label: 'CHECK-IN VALID',
                      dot: fuchsiaStyle.dot,
                      cls: fuchsiaStyle.container
                    };
                  }

                  const odpText = [t.fatCode || t.fat || t.fdtCode, t.fatPort ? `(Port ${t.fatPort})` : '']
                    .filter(Boolean)
                    .join(' ');
                  const addressText = [t.streetName || t.address, t.clusterName, t.area]
                    .filter(Boolean)
                    .join(', ');
                  const rxVal = t.rosetRedamanDbm ?? t.technicalReport?.opticalPowerDbm ?? t.technicalReport?.opticalPowerRx;
                  const accMeters = t.houseLocation?.accuracyMeters;
                  const timeWib = formatJakartaTimeOnly(t.checkInAt || t.updatedAt || t.createdAt);

                  return (
                    <div
                      key={t.id}
                      className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5 hover:bg-[var(--theme-bg)] dark:hover:bg-[#22123F]/60 px-2 rounded-xl transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-extrabold text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                            {t.woNumber}
                          </span>
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border transition-all duration-200 backdrop-blur-sm ${pill.cls}`}>
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${pill.dot}`} />
                            <span>{pill.label}</span>
                          </span>
                          {odpText && (
                            <span className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                              {odpText}
                            </span>
                          )}
                        </div>

                        <div className="text-xs sm:text-sm font-bold text-[var(--theme-text-primary)] dark:text-white mt-1 truncate">
                          {t.customerName}{' '}
                          <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-normal">
                            — {addressText || '-'}
                          </span>
                        </div>

                        <div className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-2.5 mt-0.5 flex-wrap">
                          <span className="flex items-center gap-1">
                            <UserCheck className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#A78BFA]" />
                            {t.installerName || 'Belum Ditugaskan'}
                          </span>
                          {typeof accMeters === 'number' && (
                            <>
                              <span>•</span>
                              <span className="flex items-center gap-1 text-[#2E7D8B] dark:text-[#dab9ff] font-medium">
                                <Navigation className="w-3 h-3" />
                                GPS Lock ±{Math.round(accMeters)}m
                              </span>
                            </>
                          )}
                          {rxVal !== undefined && rxVal !== null && String(rxVal).trim() !== '' && (
                            <>
                              <span>•</span>
                              <span className="text-emerald-700 dark:text-emerald-300 font-mono font-semibold">
                                Roset: {rxVal} dBm
                              </span>
                            </>
                          )}
                          {(t.rejectionReason || t.remarksWOInstaller) && (
                            <>
                              <span>•</span>
                              <span className="text-amber-800 dark:text-amber-300 truncate max-w-[300px]">
                                {t.rejectionReason || t.remarksWOInstaller}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex md:flex-col items-center md:items-end justify-between gap-1.5 shrink-0">
                        <span className="font-mono text-[11px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] tabular-nums">
                          {timeWib} WIB
                        </span>
                        <div className="flex items-center gap-1.5">
                          {!assigned && (
                            <button
                              type="button"
                              onClick={() => openQuickAssignModal({ ticketId: t.id })}
                              className="mj-btn-leader-primary mj-btn-xs px-2.5 py-1 text-[11px] cursor-pointer"
                            >
                              Assign
                            </button>
                          )}
                          {onSelectTicket && (
                            <button
                              type="button"
                              onClick={() => onSelectTicket(t, checkedIn || approval !== 'NONE' ? 'report' : 'overview')}
                              className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 text-[11px] flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>{checkedIn || approval !== 'NONE' ? 'Lihat Bukti / WO' : 'Detail WO'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (col-span-5) */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* 0. URGENT REASSIGNMENT ALERT CARD (Ref 1 Stitch Panel) */}
          {urgentReassignInfo.topTicket && (
            <div className="rounded-2xl p-4 sm:p-5 bg-[#FFF8F6] dark:bg-[#2A0E15] border border-[#FCA5A5] dark:border-[#93000A] shadow-[0_4px_14px_rgba(186,26,26,0.12)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFDAD6] dark:bg-[#93000A]/70 text-[#93000A] dark:text-rose-200 text-[10px] font-extrabold uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#BA1A1A] animate-pulse" />
                  REASSIGNMENT DIBUTUHKAN ({urgentReassignInfo.count})
                </span>
                <span className="text-[10.5px] font-extrabold font-mono text-[#BA1A1A] dark:text-rose-300">
                  SEGERA
                </span>
              </div>

              <div>
                <div
                  className="text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white leading-snug"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  {urgentReassignInfo.topTicket.woNumber} •{' '}
                  {urgentReassignInfo.topTicket.clusterName || urgentReassignInfo.topTicket.area}
                </div>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#F5D0D6] mt-1 line-clamp-2">
                  {urgentReassignInfo.topTicket.rejectionReason ||
                    urgentReassignInfo.topTicket.remarksWOInstaller ||
                    `Status ${urgentReassignInfo.topTicket.statusWOInstaller} pada teknisi ${urgentReassignInfo.topTicket.installerName}.`}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-white dark:bg-[#1A0E2E] border border-[#FCA5A5]/60 dark:border-[#93000A]/60 grid grid-cols-2 gap-2 text-[11px]">
                <div className="min-w-0">
                  <span className="text-[10px] uppercase font-bold text-[var(--theme-text-muted)] dark:text-[#CEC0E8] block">
                    Teknisi Saat Ini
                  </span>
                  <strong className="text-[#93000A] dark:text-rose-300 truncate block">
                    {urgentReassignInfo.topTicket.installerName || '-'}
                  </strong>
                </div>
                <div className="min-w-0 text-right">
                  <span className="text-[10px] uppercase font-bold text-[var(--theme-text-muted)] dark:text-[#CEC0E8] block">
                    Rekomendasi Teknisi
                  </span>
                  <strong className="text-[#15803D] dark:text-emerald-300 truncate block">
                    {urgentReassignInfo.recommendedReplacement
                      ? `${urgentReassignInfo.recommendedReplacement.installer.name} (${urgentReassignInfo.recommendedReplacement.assignedCount}/${urgentReassignInfo.recommendedReplacement.maxLimit})`
                      : 'Cek Daftar Teknisi'}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onSwitchLeaderTab ? onSwitchLeaderTab('reassign_wo') : onNavigate('reassign_wo')
                }
                className="mj-btn-leader-danger w-full py-2.5 px-4 text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRightLeft className="w-4 h-4" />
                <span>Buka Reassign WO Sekarang</span>
              </button>
            </div>
          )}

          {/* a. Radar Geofence Sektor */}
          <div className="bg-white dark:bg-[#1A0E2E] rounded-2xl p-4 sm:p-5 shadow-[0_4px_20px_-4px_rgba(var(--theme-text-rgb),0.06)] dark:shadow-[0_1px_3px_rgba(33,24,58,0.04),0_8px_16px_-4px_rgba(53,16,94,0.06)] border border-[var(--theme-border)] dark:border-[#35105E]">
            <div className="flex items-center justify-between pb-1.5 mb-1">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0" />
                <h3
                  className="text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white font-extrabold truncate"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  Radar Geofence {displayArea}
                </h3>
              </div>
              <span
                className={`text-[10.5px] px-2 py-0.5 rounded font-bold shrink-0 ${
                  radarPins.length > 0
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                }`}
              >
                {radarPins.length > 0 ? `${radarPins.length} Pin GIS Aktif` : 'Menunggu Pin GPS'}
              </span>
            </div>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mb-3">
              Distribusi real-time {myInstallers.length} armada teknisi dan pin rumah check-in valid kamera di GIS.
            </p>

            <SectorGeofenceMiniRadar
              pins={radarPins}
              sectorLabel={displayArea}
              verifiedHouseCount={metrics.houseValidCount}
              subAreaSummaryText={sectorSubAreaSummaryText}
              avgDbmLabel={metrics.avgRxLabel}
            />

            <div className="mt-3">
              <button
                type="button"
                onClick={() => onNavigate('monitoring_maps')}
                className="mj-btn-leader-neutral w-full py-2.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Perbesar ke Monitoring Maps &amp; Cluster ODP</span>
              </button>
            </div>
          </div>

          {/* b. Leader Attention: Unassigned Tickets Ready for Disposition */}
          <div className="bg-gradient-to-br from-white to-[var(--theme-bg)] dark:from-[#1A0E2E] dark:to-[#22123F] rounded-2xl p-4 sm:p-5 shadow-[0_4px_14px_rgba(245,158,11,0.12)] border border-amber-300/80 dark:border-amber-700/60">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm text-[var(--theme-text-primary)] dark:text-white font-extrabold leading-tight">
                    Leader Attention: {metrics.unassignedTickets.length} WO Siap Disposisi
                  </h3>
                  <p className="text-xs text-amber-900 dark:text-amber-200/90 mt-0.5">
                    {metrics.unassignedTickets.length > 0
                      ? `Tiket masuk di Sektor ${displayArea} menunggu penugasan teknisi.`
                      : `Seluruh Work Order hari ini di Sektor ${displayArea} telah terdisposisi.`}
                  </p>
                </div>
              </div>
            </div>

            {metrics.unassignedTickets.length > 0 && (
              <div className="mt-3 space-y-2">
                {metrics.unassignedTickets.slice(0, 3).map(t => (
                  <div
                    key={t.id}
                    className="p-2.5 rounded-xl bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                        {t.woNumber} • {t.clusterName || t.streetName || t.area}
                      </div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                        {[t.fatCode || t.fat || t.area, t.slotTime || 'Standar', `Antre ${formatWaitElapsed(t.importedAt || t.createdAt)}`].join(' • ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openQuickAssignModal({ ticketId: t.id })}
                      className="mj-btn-leader-primary mj-btn-xs px-2.5 py-1 text-[10.5px] shrink-0 cursor-pointer"
                    >
                      Disposisi
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                metrics.unassignedTickets.length > 0
                  ? openQuickAssignModal()
                  : onSwitchLeaderTab
                  ? onSwitchLeaderTab('wo_assignment', 'all')
                  : onNavigate('wo_assignment')
              }
              className="mj-btn-leader-primary mt-3 w-full py-2.5 text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <Bolt className="w-4 h-4" />
              <span>
                {metrics.unassignedTickets.length > 0
                  ? `Buka Modal Assign Manual (${metrics.unassignedTickets.length} Tiket)`
                  : 'Buka Matriks Penugasan Assign WO'}
              </span>
            </button>
          </div>

          {/* c. Kuota Sub-Area Sektor */}
          <div className="bg-white dark:bg-[#1A0E2E] rounded-2xl p-4 sm:p-5 shadow-[0_4px_20px_-4px_rgba(var(--theme-text-rgb),0.06)] dark:shadow-[0_1px_3px_rgba(33,24,58,0.04),0_8px_16px_-4px_rgba(53,16,94,0.06)] border border-[var(--theme-border)] dark:border-[#35105E]">
            <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div>
                <h3
                  className="text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white font-extrabold"
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  Kuota Sub-Area {displayArea}
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Distribusi kapasitas harian berdasarkan cluster / sub-area aktif.
                </p>
              </div>
              <button
                type="button"
                onClick={() => (onSwitchLeaderTab ? onSwitchLeaderTab('wo_assignment', 'all') : onNavigate('wo_assignment'))}
                className="mj-btn-icon-3d-leader w-8 h-8 cursor-pointer shrink-0"
                title="Buka Assign WO"
              >
                <PieChart className="w-4 h-4" />
              </button>
            </div>

            {subAreaBreakdown.length === 0 ? (
              <div className="py-5 text-center text-xs text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                Belum ada distribusi WO per cluster hari ini.
              </div>
            ) : (
              <div className="space-y-3.5">
                {subAreaBreakdown.map((area, idx) => {
                  const barCls =
                    idx === 0
                      ? 'from-[var(--theme-primary)] to-[var(--theme-primary-deep)]'
                      : idx === 1
                      ? 'from-[#2E7D8B] to-[#5BB5C5]'
                      : 'from-emerald-500 to-emerald-400';
                  const textCls =
                    idx === 0
                      ? 'text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
                      : idx === 1
                      ? 'text-[#2E7D8B] dark:text-[#A78BFA]'
                      : 'text-emerald-700 dark:text-emerald-300';

                  return (
                    <div key={area.name}>
                      <div className="flex justify-between items-baseline mb-1 gap-2">
                        <span className="text-xs sm:text-sm font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                          {area.name}
                        </span>
                        <span className={`font-mono text-[11px] font-bold shrink-0 tabular-nums ${textCls}`}>
                          {area.capacity !== null && area.pct !== null ? (
                            <>
                              {area.assigned} / {area.capacity} WO{' '}
                              <span className="text-[var(--theme-text-muted)] dark:text-[#CEC0E8] font-normal">({area.pct}%)</span>
                            </>
                          ) : (
                            <>
                              {area.assigned} WO{' '}
                              <span className="text-[var(--theme-text-muted)] dark:text-[#CEC0E8] font-normal">(Kuota belum tersedia)</span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="w-full bg-[#E4ECF5] dark:bg-[#2A1650] rounded-full h-2.5 overflow-hidden shadow-inner">
                        <div
                          className={`bg-gradient-to-r ${barCls} h-2.5 rounded-full transition-all duration-500`}
                          style={{ width: `${area.pct ?? 0}%` }}
                        />
                      </div>
                      <div className="flex justify-between items-center text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-1">
                        <span>
                          {area.spare !== null ? (
                            <>
                              Sisa Slot: <strong className="text-[var(--theme-text-primary)] dark:text-white">{area.spare} WO</strong>
                              {area.unassigned > 0 ? ` (${area.unassigned} Unassigned)` : ''}
                            </>
                          ) : (
                            <>
                              Kuota belum tersedia
                              {area.unassigned > 0 ? ` (${area.unassigned} Unassigned)` : ''}
                            </>
                          )}
                        </span>
                        {area.issues > 0 ? (
                          <span className="text-amber-700 dark:text-amber-300 font-semibold">
                            {area.issues} Kendala / Revisi
                          </span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                            {area.complete} Selesai
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Sector SLA Target Summary Box */}
            <div className="mt-4 p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] flex items-center justify-between gap-2 border border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-2.5 min-w-0">
                <Sliders className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0" />
                <div className="text-xs min-w-0">
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                    Target Harian {displayContractor}
                  </div>
                  <div className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] text-[11px] tabular-nums">
                    SLA Penyelesaian Saat Ini: {metrics.slaPct !== null ? `${metrics.slaPct}%` : '—'} (Target &ge;95%)
                  </div>
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded text-[11px] font-extrabold font-mono shrink-0 ${gradeInfo.cls}`}>
                {gradeInfo.grade}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 5. INSTANT DISPOSITION MODAL (MANUAL ASSIGNMENT)                     */}
      {/* ==================================================================== */}
      <ResponsiveModal
        isOpen={assignModalOpen}
        onClose={() => {
          if (!isSubmittingAssign) setAssignModalOpen(false);
        }}
        title="Disposisi Instan Work Order"
        subtitle={`Sektor ${displayArea} • ${metrics.unassignedTickets.length} WO menunggu penugasan`}
        size="lg"
      >
        <div className="space-y-4">
          {metrics.unassignedTickets.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                Semua Work Order Hari Ini Telah Di-assign
              </div>
              <p>Anda dapat mengelola Reassign atau melihat jadwal slot pada menu Assign WO.</p>
              <button
                type="button"
                onClick={() => {
                  setAssignModalOpen(false);
                  if (onSwitchLeaderTab) onSwitchLeaderTab('wo_assignment', 'all');
                  else onNavigate('wo_assignment');
                }}
                className="mj-btn-leader-primary mj-btn-compact px-4 py-2 text-xs cursor-pointer"
              >
                Buka Matriks Assign WO
              </button>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  1. Pilih Work Order Unassigned ({metrics.unassignedTickets.length})
                </label>
                <select
                  value={modalTicketId}
                  onChange={e => {
                    const id = e.target.value;
                    setModalTicketId(id);
                    const found = todayTickets.find(t => t.id === id);
                    if (found) setModalSlotTime(found.slotTime || '');
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-primary)] dark:text-white font-medium"
                >
                  {metrics.unassignedTickets.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.woNumber} — {t.customerName} ({t.clusterName || t.area} • {t.slotTime || 'Standar'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  2. Pilih Teknisi Pelaksana ({myInstallers.length} Aktif)
                </label>
                <SearchableInstallerSelect
                  value={modalInstallerName}
                  onChange={val => setModalInstallerName(val)}
                  options={technicianSummaries.map<SearchableInstallerOption>(s => ({
                    id: s.installer.id,
                    name: s.installer.name,
                    username: s.installer.username,
                    assignedCount: s.assignedCount,
                    maxLimit: s.maxLimit,
                    isFull: s.isFull,
                    statusLabel: s.liveStatusLabel,
                    area: s.installer.area
                  }))}
                  placeholder="Pilih Teknisi Pelaksana..."
                  searchPlaceholder="Cari nama atau username installer..."
                  isLoading={isDataLoading}
                  disableFullOptions={quotaConfig.enforceStrictLimit}
                  ariaLabel="Pilih teknisi pelaksana"
                  testId="hub-assign-modal-installer-select"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  3. Slot Jadwal Kunjungan
                </label>
                <select
                  value={modalSlotTime}
                  onChange={e => setModalSlotTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-primary)] dark:text-white font-medium"
                >
                  <option value="">Pertahankan Slot Bawaan WO</option>
                  <option value="09:00 - 11:00 WIB">Slot 1 (09:00 - 11:00 WIB)</option>
                  <option value="11:00 - 13:00 WIB">Slot 2 (11:00 - 13:00 WIB)</option>
                  <option value="13:00 - 15:00 WIB">Slot 3 (13:00 - 15:00 WIB)</option>
                  <option value="15:00 - 17:00 WIB">Slot 4 (15:00 - 17:00 WIB)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                <button
                  type="button"
                  disabled={isSubmittingAssign}
                  onClick={() => setAssignModalOpen(false)}
                  className="mj-btn-leader-neutral px-4 py-2 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isSubmittingAssign || !modalTicketId || !modalInstallerName}
                  onClick={handleConfirmManualAssign}
                  className={`mj-btn-leader-primary px-4 py-2 flex items-center gap-1.5 cursor-pointer ${
                    isSubmittingAssign ? 'mj-btn-loading' : ''
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Konfirmasi Disposisi</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </ResponsiveModal>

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
