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
import { DashboardCommandHub, formatWibHourMinute } from '../dashboard/DashboardCommandHub';
import { TotalWoDonutIndicator } from '../dashboard/TotalWoDonutIndicator';
import { LeaveOverrideConfirmModal } from '../tickets/LeaveOverrideConfirmModal';
import {
  canCloseLeaveOverrideModal,
  executeLeaveOverrideSubmission,
  extractInstallerLeaveConflict,
  type LeaveOverrideModalState,
  type LeaveOverrideRetryResult
} from '../../utils/staffLeaveHelpers';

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

const UPPERCASE_ACRONYMS = new Set(['PT', 'CV', 'TBK', 'DKI', 'DIY', 'JKT', 'BSD', 'PIK', 'SCBD', 'WO']);

const formatNormalCaseLabel = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lettersOnly = trimmed.replace(/[^a-zA-Z]/g, '');
  if (!lettersOnly || lettersOnly !== lettersOnly.toUpperCase()) {
    return trimmed;
  }
  return trimmed
    .split(/(\s+|[-/])/)
    .map(token => {
      if (!/[A-Z]/.test(token)) return token;
      if (UPPERCASE_ACRONYMS.has(token)) return token;
      return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
    })
    .join('');
};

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
    <div className="relative w-full h-64 rounded-xl overflow-hidden bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)]">
      {pins.length > 0 ? (
        <div ref={mapElRef} className="w-full h-full z-0" />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center text-center px-6 bg-[var(--mj-surface-subtle)]">
          <Compass className="w-8 h-8 text-[var(--mj-brand-text)] mb-2 opacity-80" />
          <div className="text-xs font-bold text-[var(--mj-text-primary)]">
            Menunggu Koordinat Geotag Lapangan
          </div>
          <div className="text-[11px] text-[var(--mj-text-muted)] mt-1">
            Pin GIS akan muncul otomatis setelah teknisi mengirim Check-In Camera / GPS rumah pelanggan.
          </div>
        </div>
      )}

      {/* Tactical HUD Overlay */}
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#160D29]/85 via-[#160D29]/15 to-transparent flex flex-col justify-between p-3 z-[400]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="px-2 py-1 rounded bg-[#160D29]/80 text-white font-mono text-[11px] font-bold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--mj-status-success-dot)]" />
            RADAR: {sectorLabel.toUpperCase()} ({pins.length > 0 ? 'ACTIVE' : 'STANDBY'})
          </span>
          <span className="px-2 py-0.5 rounded bg-[var(--mj-brand-dark)]/90 text-white font-mono text-[11px] font-bold">
            {avgDbmLabel !== '-' ? `AVG RX: ${avgDbmLabel}` : `${pins.length} PIN GIS`}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 bg-[#160D29]/80 p-2 rounded-lg border border-white/15 text-white">
            <Camera className="w-4 h-4 text-[var(--mj-brand-lilac)] shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-bold leading-tight truncate">
                {verifiedHouseCount} Rumah Terverifikasi Foto Geotag
              </div>
              <div className="text-[11px] text-slate-200 truncate">
                {subAreaSummaryText || (tileOffline ? 'Mode koordinat aktif' : 'Monitoring sektor real-time')}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-100 font-medium px-0.5">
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
    activeKpiDrilldown,
    setActiveKpiDrilldown,
    setKpiContractorFilter,
    setKpiAreaFilter
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const [pendingCardKey, setPendingCardKey] = useState<string | null>(null);
  const pendingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pendingTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(pendingTimerRef.current);
      }
    };
  }, []);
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
        hasLocalTickets: (scopedTickets || []).length > 0,
        isRefreshing: Boolean(isKpiLoading)
      }),
    [kpiSummary, kpiError, isBackendSummaryMatched, scopedTickets, isKpiLoading]
  );

  const isKpiHardError = freshnessStatus === 'ERROR';
  const activeFilterKey = !isKpiHardError ? activeKpiDrilldown?.filterKey : undefined;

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

  // Instant Disposition Modal & Hero Area Detail Modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [areaSheetOpen, setAreaSheetOpen] = useState(false);
  const [modalTicketId, setModalTicketId] = useState<string>('');
  const [modalInstallerName, setModalInstallerName] = useState<string>('');
  const [modalSlotTime, setModalSlotTime] = useState<string>('');
  const [isSubmittingAssign, setIsSubmittingAssign] = useState(false);
  const leaveOverrideInFlightRef = useRef(false);
  const [leaveConflictModal, setLeaveConflictModal] = useState<LeaveOverrideModalState | null>(null);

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
    const counts = isBackendSummaryMatched && kpiSummary?.counts ? kpiSummary.counts : shared.counts;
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
    const otwAssigned = Math.max(0, counts.assigned - counts.checkedInProgress - counts.reportPending - counts.reportComplete - counts.reportReschedule - counts.reportCancel);
    const progressLapanganTotal = checkedInProgress;
    const butuhApproval = counts.butuhApproval;
    const complete = counts.approvedDone;
    const revisionCount = counts.revisionRejected;
    const pendingTechnicalCount = counts.reportPending + counts.reportCancel;
    const kendalaRevisiTotal = counts.kendalaRevisi;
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
      counts,
      total,
      unassignedCount: counts.unassigned,
      unassignedTickets,
      assignedCount: counts.assigned,
      checkedInProgress,
      otwAssigned: isBackendSummaryMatched ? Math.max(0, counts.notCheckedIn - counts.unassigned) : shared.otwAssignedCount,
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
  }, [todayTickets, technicianSummaries, myInstallers.length, isLeaderQuotaUnavailable, isBackendSummaryMatched, kpiSummary]);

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
        color = '#16A36A';
        label = 'Complete';
      } else if (approval === 'REVISION' || t.statusWOInstaller === 'Pending Technical') {
        color = '#BA1A1A';
        label = 'Kendala / Revisi';
      } else if (checkedIn) {
        color = '#A380FE';
        label = 'Check-In Valid';
      } else if (isTicketAssigned(t)) {
        color = '#7135B5';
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

    const totalSectorCapacity = Math.max(metrics.totalDailyCapacity, isKpiHardError ? todayTickets.length : metrics.total, 1);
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
  }, [todayTickets, displayArea, isLeaderQuotaUnavailable, metrics.totalDailyCapacity, metrics.total, isKpiHardError]);

  const matchesLiveFeedTab = (t: Ticket, tab: 'all' | 'checkin' | 'issue' | 'complete'): boolean => {
    if (tab === 'all') return true;
    if (tab === 'checkin') return matchesKpiFilter(t, 'checked_in_progress');
    if (tab === 'complete') return matchesKpiFilter(t, 'approved_done');
    return matchesKpiFilter(t, 'kendala_revisi');
  };

  const liveFeedCounts = useMemo(() => {
    let checkin = 0;
    let issue = 0;
    let complete = 0;
    todayTickets.forEach(t => {
      if (matchesKpiFilter(t, 'checked_in_progress')) checkin += 1;
      if (matchesKpiFilter(t, 'kendala_revisi')) issue += 1;
      if (matchesKpiFilter(t, 'approved_done')) complete += 1;
    });
    return {
      all: todayTickets.length,
      checkin,
      issue,
      complete
    };
  }, [todayTickets]);

  // Live Feed Tickets sorted by recency & status filter
  const liveFeedTickets = useMemo(() => {
    const list = todayTickets.filter(t => matchesLiveFeedTab(t, feedFilter));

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
    if (showLoadingPlaceholder || pendingCardKey === filterKey) return;
    setPendingCardKey(filterKey);
    if (typeof window !== 'undefined') {
      if (pendingTimerRef.current !== null) window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = window.setTimeout(() => {
        setPendingCardKey(null);
      }, 320);
    }
    try {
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
        onSwitchLeaderTab('progress_dashboard', leaderTabPreset);
        return;
      }
      onNavigate('progress_dashboard');
    } catch {
      if (pendingTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(pendingTimerRef.current);
      }
      setPendingCardKey(null);
    }
  };

  const navigateToAssignWoUnassigned = () => {
    if (showLoadingPlaceholder || pendingCardKey === 'unassigned') return;
    setPendingCardKey('unassigned');
    if (typeof window !== 'undefined') {
      if (pendingTimerRef.current !== null) window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = window.setTimeout(() => {
        setPendingCardKey(null);
      }, 320);
    }
    try {
      if (leaderContractor) setKpiContractorFilter(leaderContractor);
      if (leaderArea) setKpiAreaFilter(leaderArea);
      setActiveKpiDrilldown({
        filterKey: 'unassigned',
        dateWIB: todayWIB,
        contractor: leaderContractor || undefined,
        area: leaderArea || undefined
      });
      if (onSwitchLeaderTab) {
        onSwitchLeaderTab('wo_assignment', 'unassigned');
        return;
      }
      onNavigate('wo_assignment');
    } catch {
      if (pendingTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(pendingTimerRef.current);
      }
      setPendingCardKey(null);
    }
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

  const executeManualAssign = async (overrideOpts?: {
    leaveOverride?: boolean;
    leaveOverrideReason?: string;
  }): Promise<LeaveOverrideRetryResult> => {
    if (isSubmittingAssign) {
      return {
        success: false,
        error: 'Permintaan penugasan sedang diproses. Mohon tunggu sebentar.'
      };
    }
    if (currentUser.role !== 'leader' && currentUser.role !== 'super_admin') {
      const errMsg = 'Hanya akun Leader atau Superadmin yang dapat melakukan disposisi penugasan teknisi.';
      toast.error(errMsg, 'Akses Ditolak');
      return { success: false, error: errMsg };
    }
    if (!modalTicketId || !modalInstallerName) {
      const errMsg = 'Pilih Work Order dan Teknisi tujuan terlebih dahulu.';
      toast.error(errMsg, 'Validasi Gagal');
      return { success: false, error: errMsg };
    }
    const targetTicket = todayTickets.find(t => t.id === modalTicketId);
    if (!targetTicket) {
      return { success: false, error: 'Work Order tidak ditemukan atau sudah tidak tersedia.' };
    }

    const techSummary = technicianSummaries.find(
      s =>
        s.installer.name.toLowerCase().trim() === modalInstallerName.toLowerCase().trim() ||
        s.installer.id === modalInstallerName
    );
    if (!techSummary || !techSummary.installer?.id) {
      const errMsg = `Akun teknisi "${modalInstallerName}" tidak ditemukan atau tidak memiliki ID akun aktif.`;
      toast.error(errMsg, 'Teknisi Tidak Valid');
      return { success: false, error: errMsg };
    }
    if (!isLeaderQuotaUnavailable && quotaConfig.enforceStrictLimit && techSummary.isFull && !overrideOpts?.leaveOverride) {
      const errMsg = `Kuota harian ${techSummary.installer.name} penuh (${techSummary.assignedCount}/${techSummary.maxLimit} WO).`;
      toast.error(errMsg, 'Batas Kuota Tercapai');
      return { success: false, error: errMsg };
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
        return { success: true };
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
            return await executeManualAssign({
              leaveOverride: true,
              leaveOverrideReason: overrideReason
            });
          }
        });
      }
      return {
        success: false,
        error:
          res.error ||
          (leaveConflict.isConflict ? leaveConflict.errorMessage : undefined) ||
          'Gagal menyimpan disposisi penugasan teknisi.'
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Gagal menyimpan disposisi penugasan teknisi.'
      };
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
      return { grade: 'STANDBY', cls: 'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)]' };
    }
    if (pct >= 95) return { grade: 'GRADE A+', cls: 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border border-[var(--mj-status-success-border)]' };
    if (pct >= 85) return { grade: 'GRADE A', cls: 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border border-[var(--mj-status-success-border)]' };
    if (pct >= 70) return { grade: 'GRADE B', cls: 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border border-[var(--mj-status-warning-border)]' };
    return { grade: 'GRADE C', cls: 'bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)] border border-[var(--mj-status-danger-border)]' };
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
        className="rounded-2xl bg-[var(--mj-status-warning-surface)] border border-[var(--mj-status-warning-border)] p-6 text-center space-y-3 my-2"
      >
        <div className="w-11 h-11 rounded-xl bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h2 className="font-display text-base font-extrabold text-[var(--mj-text-primary)]">
          Konfigurasi Scope Leader Belum Tersedia
        </h2>
        <p className="text-xs text-[var(--mj-text-secondary)] max-w-lg mx-auto leading-relaxed">
          Akun Leader Anda belum terikat ke data Kontraktor yang sah. Sistem menonaktifkan ringkasan sektor sementara agar tidak menampilkan data dari kontraktor atau area yang keliru. Hubungi Super Admin untuk melengkapi profil Kontraktor dan Area Anda.
        </p>
      </section>
    );
  }

  const normalizedSectorLabel = formatNormalCaseLabel(displayArea);
  const leaderAreaCount = metrics.clusterNames.length;
  const leaderAreaSummaryText =
    leaderAreaCount > 0 ? `${leaderAreaCount} area, ${normalizedSectorLabel}` : normalizedSectorLabel;
  const leaderAreaTooltip =
    leaderAreaCount > 0
      ? metrics.clusterNames.map(formatNormalCaseLabel).join(', ')
      : normalizedSectorLabel;
  const leaderKpiHourMinute = formatWibHourMinute(lastKpiUpdatedAt);

  return (
    <div className="flex flex-col w-full space-y-4 sm:space-y-5 pb-6">
      {/* ==================================================================== */}
      {/* 1. UNIVERSAL LEADER COMMAND HUB (Purple + Lilac Field Command)       */}
      {/* ==================================================================== */}
      <DashboardCommandHub
        role="leader"
        headline={leaderContractor ? formatNormalCaseLabel(displayContractor) : 'Kendali Sektor'}
        metadataItems={[
          {
            key: 'leader-area-summary',
            text: leaderAreaSummaryText,
            title: leaderAreaTooltip,
            ariaLabel: `Lihat rincian ${leaderAreaSummaryText}`,
            testId: 'leader-hero-area-summary',
            onClick: subAreaBreakdown.length > 0 ? () => setAreaSheetOpen(true) : undefined
          },
          formatAppointmentDateDisplay(todayWIB)
        ]}
        statusIndicator={{
          status: freshnessStatus,
          isRefreshing: Boolean(isKpiLoading),
          timeText: leaderKpiHourMinute,
          title: kpiError
            ? `KPI ${freshnessStatus}: ${kpiError}`
            : leaderKpiHourMinute
            ? `Status KPI ${freshnessStatus} · ${leaderKpiHourMinute} WIB`
            : `Status KPI ${freshnessStatus}`,
          testId: `kpi-freshness-badge-${freshnessStatus.toLowerCase()}`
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
              ? 'bg-[var(--mj-status-warning-surface)] border-[var(--mj-status-warning-border)] text-[var(--mj-status-warning-text)]'
              : 'bg-[var(--mj-status-danger-surface)] border-[var(--mj-status-danger-border)] text-[var(--mj-status-danger-text)]'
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
            className="mj-btn-leader-neutral mj-btn-xs min-h-[44px] sm:min-h-[32px] px-3 py-1 text-[11px] font-bold cursor-pointer shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      <TotalWoDonutIndicator
        testId="leader-total-wo-donut"
        title="WO Distribution Mix"
        badgeLabel="Today"
        scopeLabel={displayArea}
        totalWo={metrics.total}
        completedCount={metrics.complete}
        counts={metrics.counts}
        tickets={!isBackendSummaryMatched || todayTickets.length === metrics.total ? todayTickets : undefined}
        freshnessStatus={freshnessStatus}
        isLoading={showLoadingPlaceholder}
        onTotalClick={() => navigateWithDrilldown('total_today', 'all')}
        isTotalSelected={activeFilterKey === 'total_today'}
        showSegmentLegend
      />

      {/* ==================================================================== */}
      {/* 2. PRIMARY KPI GRID (6 Operational Cards)                            */}
      {/* ==================================================================== */}
      <section aria-label="Ringkasan KPI Utama Leader" className={`grid gap-2.5 sm:gap-3 items-stretch ${isCompactUI ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3 min-[1440px]:grid-cols-6'}`}>
        {/* Card 1: TOTAL WO HARI INI */}
        {(() => {
          const isSelected = activeFilterKey === 'total_today';
          const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'total_today';
          return (
            <div
              role="button"
              tabIndex={isCardLoading ? -1 : 0}
              aria-current={isSelected ? 'location' : undefined}
              aria-disabled={isCardLoading || undefined}
              aria-busy={isCardLoading || undefined}
              data-selected={isSelected ? 'true' : undefined}
              aria-label={
                isKpiHardError
                  ? `${KPI_DEFINITIONS.total_today.label}: Data tidak tersedia (ERROR)`
                  : `${KPI_DEFINITIONS.total_today.label}: ${metrics.total} WO${isSelected ? ' (Dipilih)' : ''}`
              }
              onClick={() => navigateWithDrilldown('total_today', 'all')}
              onKeyDown={e => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigateWithDrilldown('total_today', 'all');
                }
              }}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 cursor-pointer text-left ${
                isSelected ? 'mj-stitch-kpi-card--selected' : ''
              } ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)] flex items-center justify-center shrink-0">
                    <Inbox className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </span>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.total_today.label}
                  </span>
                </div>
                {isCardLoading ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold text-[var(--mj-primary-interactive)] shrink-0 mt-0.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  </span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold tracking-wide shrink-0 shadow-2xs">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                    arrow_outward
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                <div className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : metrics.total} padStart={2} isLoading={isCardLoading} />{' '}
                  <span className="mj-body-sm font-semibold text-[var(--mj-text-secondary)]">
                    {isKpiHardError ? 'Tidak tersedia' : 'WO'}
                  </span>
                </div>
                <div className="mj-body-sm text-[var(--mj-text-secondary)] flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-[var(--mj-stitch-ok-fg)] shrink-0" />
                  {isKpiHardError ? (
                    <span className="text-[var(--mj-stitch-danger-fg)] font-semibold">Kapasitas: Tidak tersedia</span>
                  ) : isLeaderQuotaUnavailable ? (
                    <span className="text-[var(--mj-stitch-danger-fg)] font-semibold">Kapasitas: Tidak tersedia</span>
                  ) : (
                    <span>Kapasitas: <AnimatedCount value={metrics.totalDailyCapacity} suffix=" WO" isLoading={showLoadingPlaceholder} /></span>
                  )}
                </div>
              </div>
              <div className="w-full bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[var(--mj-primary-interactive)] h-1.5 rounded-full transition-all duration-300"
                  style={{
                    width: `${
                      !isKpiHardError && metrics.totalDailyCapacity > 0
                        ? Math.min(100, Math.round((metrics.total / metrics.totalDailyCapacity) * 100))
                        : 0
                    }%`
                  }}
                />
              </div>
            </div>
          );
        })()}

        {/* Card 2: BELUM ASSIGN (Actionable when > 0) */}
        {(() => {
          const isSelected = activeFilterKey === 'unassigned';
          const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'unassigned';
          const hasUnassignedAction = !isKpiHardError && metrics.unassignedCount > 0;
          return (
            <div
              role="button"
              tabIndex={isCardLoading ? -1 : 0}
              aria-current={isSelected ? 'location' : undefined}
              aria-disabled={isCardLoading || undefined}
              aria-busy={isCardLoading || undefined}
              data-selected={isSelected ? 'true' : undefined}
              aria-label={
                isKpiHardError
                  ? `${KPI_DEFINITIONS.unassigned.label}: Data tidak tersedia (ERROR)`
                  : `${KPI_DEFINITIONS.unassigned.label}: ${metrics.unassignedCount} WO${isSelected ? ' (Dipilih)' : ''}`
              }
              onClick={() => navigateToAssignWoUnassigned()}
              onKeyDown={e => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigateToAssignWoUnassigned();
                }
              }}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 relative overflow-hidden cursor-pointer text-left ${
                hasUnassignedAction ? 'mj-stitch-kpi-card--action-warn' : ''
              } ${isSelected ? 'mj-stitch-kpi-card--selected' : ''} ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                      hasUnassignedAction
                        ? 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)]'
                        : 'bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)]'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </span>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.unassigned.label}
                  </span>
                </div>
                {isCardLoading ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold text-[var(--mj-primary-interactive)] shrink-0 mt-0.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  </span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold tracking-wide shrink-0 shadow-2xs">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                    arrow_outward
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                    <AnimatedCount value={isKpiHardError ? null : metrics.unassignedCount} padStart={2} isLoading={isCardLoading} />{' '}
                    <span className="mj-body-sm font-semibold text-[var(--mj-text-secondary)]">
                      {isKpiHardError ? 'Tidak tersedia' : 'WO'}
                    </span>
                  </div>
                  {isKpiHardError ? null : hasUnassignedAction ? (
                    <span className="px-1.5 py-0.5 rounded-full mj-label-sm bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)] inline-flex items-center shrink-0">
                      Assign
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded-full mj-label-sm bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)] shrink-0">
                      Selesai
                    </span>
                  )}
                </div>
                <div className="mj-body-sm text-[var(--mj-text-secondary)] font-medium flex items-center gap-1">
                  <Clock className={`w-3.5 h-3.5 shrink-0 ${hasUnassignedAction ? 'text-[var(--mj-stitch-warn-fg)]' : 'text-[var(--mj-text-secondary)]'}`} />
                  <span>
                    {isKpiHardError
                      ? 'Data tidak tersedia'
                      : hasUnassignedAction
                      ? `Antre terlama: ${metrics.oldestUnassignedWait}`
                      : 'Semua WO telah ditugaskan'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={isCardLoading}
                onClick={e => {
                  e.stopPropagation();
                  navigateToAssignWoUnassigned();
                }}
                className={`w-full min-h-[34px] py-1 text-[11px] text-center cursor-pointer ${
                  hasUnassignedAction
                    ? 'mj-btn-leader-warning mj-btn-xs'
                    : 'mj-btn-leader-neutral mj-btn-xs'
                }`}
              >
                Lihat Penugasan
              </button>
            </div>
          );
        })()}

        {/* Card 3: CHECK-IN / PROGRESS */}
        {(() => {
          const isSelected = activeFilterKey === 'checked_in_progress';
          const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'checked_in_progress';
          return (
            <div
              role="button"
              tabIndex={isCardLoading ? -1 : 0}
              aria-current={isSelected ? 'location' : undefined}
              aria-disabled={isCardLoading || undefined}
              aria-busy={isCardLoading || undefined}
              data-selected={isSelected ? 'true' : undefined}
              aria-label={
                isKpiHardError
                  ? `${KPI_DEFINITIONS.checked_in_progress.label}: Data tidak tersedia (ERROR)`
                  : `${KPI_DEFINITIONS.checked_in_progress.label}: ${metrics.progressLapanganTotal} WO${isSelected ? ' (Dipilih)' : ''}`
              }
              onClick={() => navigateWithDrilldown('checked_in_progress', 'in_progress')}
              onKeyDown={e => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigateWithDrilldown('checked_in_progress', 'in_progress');
                }
              }}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 cursor-pointer text-left ${
                isSelected ? 'mj-stitch-kpi-card--selected' : ''
              } ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[var(--mj-stitch-info-bg)] text-[var(--mj-stitch-info-fg)] flex items-center justify-center shrink-0">
                    <Compass className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </span>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.checked_in_progress.label}
                  </span>
                </div>
                {isCardLoading ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold text-[var(--mj-primary-interactive)] shrink-0 mt-0.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  </span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold tracking-wide shrink-0 shadow-2xs">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                    arrow_outward
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                <div className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : metrics.progressLapanganTotal} padStart={2} isLoading={isCardLoading} />{' '}
                  <span className="mj-body-sm font-semibold text-[var(--mj-text-secondary)]">
                    {isKpiHardError ? 'Tidak tersedia' : 'WO'}
                  </span>
                </div>
                <div className="mj-body-sm text-[var(--mj-text-secondary)] flex flex-wrap items-center gap-x-1 gap-y-0.5 leading-snug">
                  <strong className="text-[var(--mj-text-primary)]">
                    <AnimatedCount value={isKpiHardError ? null : metrics.checkedInProgress} suffix=" Check-in" isLoading={showLoadingPlaceholder} />
                  </strong>
                  <span>
                    • <AnimatedCount value={isKpiHardError ? null : metrics.otwAssigned} suffix=" Menunggu Check-in" isLoading={showLoadingPlaceholder} />
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between mj-body-sm text-[var(--mj-text-secondary)]">
                <span>Foto Rumah Valid: <AnimatedCount value={isKpiHardError ? null : metrics.houseGeotagPct} suffix="%" isLoading={showLoadingPlaceholder} /></span>
                <Camera className="w-3.5 h-3.5 text-[var(--mj-stitch-ok-fg)] shrink-0" />
              </div>
            </div>
          );
        })()}

        {/* Card 4: BUTUH APPROVAL (Actionable when > 0) */}
        {(() => {
          const isSelected = activeFilterKey === 'butuh_approval';
          const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'butuh_approval';
          const hasApprovalAction = !isKpiHardError && metrics.butuhApproval > 0;
          return (
            <div
              role="button"
              tabIndex={isCardLoading ? -1 : 0}
              aria-current={isSelected ? 'location' : undefined}
              aria-disabled={isCardLoading || undefined}
              aria-busy={isCardLoading || undefined}
              data-selected={isSelected ? 'true' : undefined}
              aria-label={
                isKpiHardError
                  ? `${KPI_DEFINITIONS.butuh_approval.label}: Data tidak tersedia (ERROR)`
                  : `${KPI_DEFINITIONS.butuh_approval.label}: ${metrics.butuhApproval} WO${isSelected ? ' (Dipilih)' : ''}`
              }
              onClick={() => navigateWithDrilldown('butuh_approval', 'all')}
              onKeyDown={e => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigateWithDrilldown('butuh_approval', 'all');
                }
              }}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 cursor-pointer text-left ${
                hasApprovalAction ? 'mj-stitch-kpi-card--action-warn' : ''
              } ${isSelected ? 'mj-stitch-kpi-card--selected' : ''} ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                      hasApprovalAction
                        ? 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)]'
                        : 'bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)]'
                    }`}
                  >
                    <ClipboardCheck className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </span>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.butuh_approval.label}
                  </span>
                </div>
                {isCardLoading ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold text-[var(--mj-primary-interactive)] shrink-0 mt-0.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  </span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold tracking-wide shrink-0 shadow-2xs">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                    arrow_outward
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                <div className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : metrics.butuhApproval} padStart={2} isLoading={isCardLoading} />{' '}
                  <span className="mj-body-sm font-semibold text-[var(--mj-text-secondary)]">
                    {isKpiHardError ? 'Tidak tersedia' : 'WO'}
                  </span>
                </div>
                <div className="mj-body-sm text-[var(--mj-text-secondary)]">
                  {isKpiHardError
                    ? 'Data tidak tersedia'
                    : hasApprovalAction
                    ? 'Menunggu verifikasi Dispatch'
                    : 'Antrean QC bersih'}
                </div>
              </div>
              <div className="w-full bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] rounded-full h-1.5 overflow-hidden">
                <div
                  className={`${hasApprovalAction ? 'bg-[var(--mj-status-warning-dot)]' : 'bg-[var(--mj-primary-interactive)]'} h-1.5 rounded-full transition-all duration-300`}
                  style={{
                    width: `${!isKpiHardError && metrics.total > 0 ? Math.min(100, Math.round((metrics.butuhApproval / metrics.total) * 100)) : 0}%`
                  }}
                />
              </div>
            </div>
          );
        })()}

        {/* Card 5: COMPLETE */}
        {(() => {
          const isSelected = activeFilterKey === 'approved_done';
          const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'approved_done';
          return (
            <div
              role="button"
              tabIndex={isCardLoading ? -1 : 0}
              aria-current={isSelected ? 'location' : undefined}
              aria-disabled={isCardLoading || undefined}
              aria-busy={isCardLoading || undefined}
              data-selected={isSelected ? 'true' : undefined}
              aria-label={
                isKpiHardError
                  ? `${KPI_DEFINITIONS.approved_done.shortLabel}: Data tidak tersedia (ERROR)`
                  : `${KPI_DEFINITIONS.approved_done.shortLabel}: ${metrics.complete} WO${isSelected ? ' (Dipilih)' : ''}`
              }
              onClick={() => navigateWithDrilldown('approved_done', 'completed')}
              onKeyDown={e => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigateWithDrilldown('approved_done', 'completed');
                }
              }}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 cursor-pointer text-left ${
                isSelected ? 'mj-stitch-kpi-card--selected' : ''
              } ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </span>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.approved_done.shortLabel}
                  </span>
                </div>
                {isCardLoading ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold text-[var(--mj-primary-interactive)] shrink-0 mt-0.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  </span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold tracking-wide shrink-0 shadow-2xs">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                    arrow_outward
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                <div className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : metrics.complete} padStart={2} isLoading={isCardLoading} />{' '}
                  <span className="mj-body-sm font-semibold text-[var(--mj-text-secondary)]">
                    {isKpiHardError ? 'Tidak tersedia' : 'WO'}
                  </span>
                </div>
                <div className="mj-body-sm text-[var(--mj-text-secondary)] flex items-center justify-between tabular-nums">
                  <span>
                    SLA: <strong className="text-[var(--mj-text-primary)]"><AnimatedCount value={isKpiHardError ? null : metrics.slaPct} suffix="%" isLoading={showLoadingPlaceholder} /></strong>
                  </span>
                  <span>
                    Avg: <strong className="text-[var(--mj-text-primary)]">{isKpiHardError ? '—' : metrics.avgDurationLabel}</strong>
                  </span>
                </div>
              </div>
              <div className="mj-body-sm text-[var(--mj-stitch-ok-fg)] font-semibold flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-success-dot)] shrink-0" />
                <span>Approved - Complete</span>
              </div>
            </div>
          );
        })()}

        {/* Card 6: KENDALA / REVISI (Actionable when > 0) */}
        {(() => {
          const isSelected = activeFilterKey === 'kendala_revisi';
          const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'kendala_revisi';
          const hasKendalaAction = !isKpiHardError && metrics.kendalaRevisiTotal > 0;
          return (
            <div
              role="button"
              tabIndex={isCardLoading ? -1 : 0}
              aria-current={isSelected ? 'location' : undefined}
              aria-disabled={isCardLoading || undefined}
              aria-busy={isCardLoading || undefined}
              data-selected={isSelected ? 'true' : undefined}
              aria-label={
                isKpiHardError
                  ? `${KPI_DEFINITIONS.kendala_revisi.label}: Data tidak tersedia (ERROR)`
                  : `${KPI_DEFINITIONS.kendala_revisi.label}: ${metrics.kendalaRevisiTotal} WO${isSelected ? ' (Dipilih)' : ''}`
              }
              onClick={() => navigateWithDrilldown('kendala_revisi', 'all')}
              onKeyDown={e => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigateWithDrilldown('kendala_revisi', 'all');
                }
              }}
              className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive flex flex-col justify-between gap-2 cursor-pointer text-left ${
                hasKendalaAction ? 'mj-stitch-kpi-card--action-danger' : ''
              } ${isSelected ? 'mj-stitch-kpi-card--selected' : ''} ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                      hasKendalaAction
                        ? 'bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)]'
                        : 'bg-[var(--mj-stitch-closed-bg)] text-[var(--mj-stitch-closed-fg)]'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </span>
                  <span className="mj-title-sm text-[var(--mj-text-primary)] leading-snug break-words">
                    {KPI_DEFINITIONS.kendala_revisi.label}
                  </span>
                </div>
                {isCardLoading ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold text-[var(--mj-primary-interactive)] shrink-0 mt-0.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  </span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold tracking-wide shrink-0 shadow-2xs">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0 mt-0.5">
                    arrow_outward
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                <div className="mj-display-kpi-mobile text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : metrics.kendalaRevisiTotal} padStart={2} isLoading={isCardLoading} />{' '}
                  <span className="mj-body-sm font-semibold text-[var(--mj-text-secondary)]">
                    {isKpiHardError ? 'Tidak tersedia' : 'WO'}
                  </span>
                </div>
                <div className="mj-body-sm flex flex-col gap-0.5">
                  <span className="text-[var(--mj-stitch-warn-fg)] font-semibold">
                    <AnimatedCount value={isKpiHardError ? null : metrics.revisionCount} suffix=" Revisi QC" isLoading={showLoadingPlaceholder} />
                  </span>
                  <span className="text-[var(--mj-stitch-danger-fg)] font-semibold">
                    <AnimatedCount value={isKpiHardError ? null : metrics.pendingTechnicalCount} suffix=" Pending / Cancel" isLoading={showLoadingPlaceholder} />
                  </span>
                </div>
              </div>
              <div className="w-full bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[var(--mj-status-danger-dot)] h-1.5 rounded-full transition-all duration-300"
                  style={{
                    width: `${
                      !isKpiHardError && metrics.total > 0 ? Math.min(100, Math.round((metrics.kendalaRevisiTotal / metrics.total) * 100)) : 0
                    }%`
                  }}
                />
              </div>
            </div>
          );
        })()}
      </section>

      {/* ==================================================================== */}
      {/* 3. SECONDARY METRIC STRIP (Capacity, Balance, Geotag, Splicing FTR)  */}
      {/* ==================================================================== */}
      <section className="w-full">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3 items-stretch">
          <button
            type="button"
            disabled={showLoadingPlaceholder}
            onClick={() => {
              if (onSwitchLeaderTab) onSwitchLeaderTab('installer_mgmt');
              else onNavigate('installer_mgmt');
            }}
            className="mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive min-w-0 flex items-center justify-between gap-2.5 cursor-pointer text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-[10px] bg-[var(--mj-stitch-assigned-bg)] flex items-center justify-center text-[var(--mj-stitch-assigned-fg)] shrink-0">
                <Users2 className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="mj-body-sm text-[var(--mj-text-secondary)] font-bold">
                  Kapasitas Armada
                </div>
                <div className="mj-title-sm text-[var(--mj-text-primary)] tabular-nums leading-snug mt-0.5">
                  <AnimatedCount value={isKpiHardError ? null : myInstallers.length} isLoading={showLoadingPlaceholder} />/<AnimatedCount value={isKpiHardError ? null : (allScopedInstallersIncludingInactive.length || myInstallers.length)} isLoading={showLoadingPlaceholder} /> Teknisi Aktif{' '}
                  <span className="text-[var(--mj-stitch-ok-fg)] mj-body-sm font-semibold">
                    {isKpiHardError
                      ? '(Data tidak tersedia)'
                      : isLeaderQuotaUnavailable
                      ? '(Kuota belum tersedia)'
                      : <> (<AnimatedCount value={metrics.availableTechsCount} suffix=" Siap Slot" isLoading={showLoadingPlaceholder} />)</>}
                  </span>
                </div>
              </div>
            </div>
            <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0">
              arrow_outward
            </span>
          </button>

          {(() => {
            const isSelected = activeFilterKey === 'assigned';
            const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'assigned';
            return (
              <button
                type="button"
                disabled={isCardLoading}
                aria-current={isSelected ? 'location' : undefined}
                aria-busy={isCardLoading || undefined}
                data-selected={isSelected ? 'true' : undefined}
                onClick={() => navigateWithDrilldown('assigned', 'assigned')}
                className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive min-w-0 flex items-center justify-between gap-2.5 cursor-pointer text-left ${
                  isSelected ? 'mj-stitch-kpi-card--selected' : ''
                } ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-[10px] bg-[var(--mj-stitch-info-bg)] flex items-center justify-center text-[var(--mj-stitch-info-fg)] shrink-0">
                    <Scale className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mj-body-sm text-[var(--mj-text-secondary)] font-bold">
                      Rata-rata Beban
                    </div>
                    <div className="mj-title-sm text-[var(--mj-text-primary)] tabular-nums leading-snug mt-0.5">
                      <AnimatedCount value={isKpiHardError ? null : metrics.avgLoadPerTech} decimals={1} suffix=" WO / Teknisi" isLoading={isCardLoading} />{' '}
                      <span className="text-[var(--mj-text-secondary)] mj-body-sm font-normal">
                        {isKpiHardError
                          ? '(Data tidak tersedia)'
                          : isLeaderQuotaUnavailable
                          ? '(Kuota tidak tersedia)'
                          : `(Maks ${quotaConfig.defaultMaxDailyQuota}.0)`}
                      </span>
                    </div>
                  </div>
                </div>
                {isCardLoading ? (
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px] text-[var(--mj-primary-interactive)] animate-spin shrink-0">progress_activity</span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold shrink-0">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0">
                    arrow_outward
                  </span>
                )}
              </button>
            );
          })()}

          {(() => {
            const isSelected = activeFilterKey === 'checked_in_progress';
            const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'checked_in_progress';
            return (
              <button
                type="button"
                disabled={isCardLoading}
                aria-current={isSelected ? 'location' : undefined}
                aria-busy={isCardLoading || undefined}
                data-selected={isSelected ? 'true' : undefined}
                onClick={() => navigateWithDrilldown('checked_in_progress', 'in_progress')}
                className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive min-w-0 flex items-center justify-between gap-2.5 cursor-pointer text-left ${
                  isSelected ? 'mj-stitch-kpi-card--selected' : ''
                } ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-[10px] bg-[var(--mj-stitch-assigned-bg)] flex items-center justify-center text-[var(--mj-stitch-assigned-fg)] shrink-0">
                    <Camera className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mj-body-sm text-[var(--mj-text-secondary)] font-bold">
                      Geotag Photo Rate
                    </div>
                    <div className="mj-title-sm text-[var(--mj-text-primary)] tabular-nums leading-snug mt-0.5">
                      <AnimatedCount value={isKpiHardError ? null : metrics.houseGeotagPct} suffix="% Valid" isLoading={isCardLoading} />{' '}
                      <span className="text-[var(--mj-text-secondary)] mj-body-sm font-normal">
                        (<AnimatedCount value={isKpiHardError ? null : metrics.houseValidCount} isLoading={showLoadingPlaceholder} />/<AnimatedCount value={isKpiHardError ? null : metrics.houseEligibleCount} isLoading={showLoadingPlaceholder} /> Rumah)
                      </span>
                    </div>
                  </div>
                </div>
                {isCardLoading ? (
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px] text-[var(--mj-primary-interactive)] animate-spin shrink-0">progress_activity</span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold shrink-0">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0">
                    arrow_outward
                  </span>
                )}
              </button>
            );
          })()}

          {(() => {
            const isSelected = activeFilterKey === 'approved_done';
            const isCardLoading = showLoadingPlaceholder || pendingCardKey === 'approved_done';
            return (
              <button
                type="button"
                disabled={isCardLoading}
                aria-current={isSelected ? 'location' : undefined}
                aria-busy={isCardLoading || undefined}
                data-selected={isSelected ? 'true' : undefined}
                onClick={() => navigateWithDrilldown('approved_done', 'completed')}
                className={`mj-stitch-kpi-card mj-stitch-kpi-card--compact mj-stitch-kpi-card--interactive min-w-0 flex items-center justify-between gap-2.5 cursor-pointer text-left ${
                  isSelected ? 'mj-stitch-kpi-card--selected' : ''
                } ${isCardLoading ? 'mj-stitch-kpi-card--loading' : ''}`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-[10px] bg-[var(--mj-stitch-ok-bg)] flex items-center justify-center text-[var(--mj-stitch-ok-fg)] shrink-0">
                    <Wrench className="w-4 h-4 sm:w-[17px] sm:h-[17px]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mj-body-sm text-[var(--mj-text-secondary)] font-bold">
                      Splicing 1st-Time Right
                    </div>
                    <div className="mj-title-sm text-[var(--mj-text-primary)] tabular-nums leading-snug mt-0.5">
                      <AnimatedCount value={isKpiHardError ? null : metrics.ftrRatePct} suffix="%" isLoading={isCardLoading} />{' '}
                      <span className="text-[var(--mj-text-secondary)] mj-body-sm font-normal">
                        {isKpiHardError
                          ? '(Data tidak tersedia)'
                          : `(${metrics.ftrDenominator > 0 ? `${metrics.ftrNumerator}/${metrics.ftrDenominator} lolos` : 'Belum ada laporan'}${metrics.avgRxLabel !== '-' ? ` · ${metrics.avgRxLabel} avg` : ''})`}
                      </span>
                    </div>
                  </div>
                </div>
                {isCardLoading ? (
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px] text-[var(--mj-primary-interactive)] animate-spin shrink-0">progress_activity</span>
                ) : isSelected ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--mj-primary-interactive)] text-[var(--mj-on-primary-interactive)] text-[9.5px] sm:text-[10px] font-bold shrink-0">
                    <span aria-hidden="true" className="material-symbols-outlined text-[11px] sm:text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    <span>Dipilih</span>
                  </span>
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined mj-stitch-kpi-arrow text-[16px] shrink-0">
                    arrow_outward
                  </span>
                )}
              </button>
            );
          })()}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 3B. SLOT APPOINTMENT & DISTRIBUSI JADWAL (PAGI / SIANG / SORE)       */}
      {/* ==================================================================== */}
      <section className="w-full bg-[var(--mj-surface-card)] rounded-2xl p-4 sm:p-5 shadow-[var(--mj-shadow-card)] border border-[var(--mj-border-subtle)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div>
            <h2 className="font-display text-sm sm:text-base text-[var(--mj-text-primary)] font-extrabold tracking-tight">
              Slot Appointment &amp; Distribusi Jadwal
            </h2>
            <p className="text-xs text-[var(--mj-text-secondary)]">
              Monitoring load slot pelanggan per shift lapangan hari ini ({todayTickets.length} WO terdaftar).
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] text-[11px] font-mono font-semibold text-[var(--mj-text-secondary)]">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-brand-accent)]" />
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
              className="text-left p-3.5 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] hover:border-[var(--mj-border-accent)] transition-colors cursor-pointer space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--mj-text-primary)]">
                    <Clock className="w-3.5 h-3.5 text-[var(--mj-brand-text)]" />
                    <span>{slot.title}</span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--mj-text-muted)] mt-0.5">
                    {slot.windowLabel}
                  </div>
                </div>
                <span className="text-lg font-extrabold font-mono text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={slot.total} isLoading={showLoadingPlaceholder} /> <span className="text-[11px] font-semibold text-[var(--mj-text-muted)]">WO</span>
                </span>
              </div>

              <div className="flex items-center justify-between text-[11px] font-bold">
                {slot.unassigned > 0 ? (
                  <span className="text-[var(--mj-status-warning-text)]">
                    • <AnimatedCount value={slot.unassigned} suffix=" Belum Assign" isLoading={showLoadingPlaceholder} />
                  </span>
                ) : (
                  <span className="text-[var(--mj-text-secondary)]">
                    Progress Eksekusi
                  </span>
                )}
                <span className="font-mono text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={slot.progressPct} suffix="% Terjadwal" isLoading={showLoadingPlaceholder} />
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-[var(--mj-surface-hover)] overflow-hidden flex">
                {slot.donePct !== null && slot.donePct > 0 && (
                  <div className="bg-[var(--mj-status-success-dot)] h-full transition-all duration-300" style={{ width: `${slot.donePct}%` }} />
                )}
                {slot.runPct !== null && slot.runPct > 0 && (
                  <div className="bg-[var(--mj-brand-primary)] h-full transition-all duration-300" style={{ width: `${slot.runPct}%` }} />
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums pt-0.5 text-[var(--mj-text-secondary)]">
                <span className="text-[var(--mj-brand-text)]">● <AnimatedCount value={slot.inProgress} suffix=" Berjalan" isLoading={showLoadingPlaceholder} /></span>
                <span className="text-[var(--mj-status-success-text)]">● <AnimatedCount value={slot.done} suffix=" Selesai" isLoading={showLoadingPlaceholder} /></span>
                <span className={slot.unassigned > 0 ? 'text-[var(--mj-status-warning-text)]' : 'text-[var(--mj-text-muted)]'}>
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
          <div className="bg-[var(--mj-surface-card)] rounded-2xl p-4 sm:p-5 shadow-[var(--mj-shadow-card)] border border-[var(--mj-border-subtle)]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--mj-border-subtle)] mb-3.5">
              <div>
                <h2 className="font-display text-sm sm:text-base text-[var(--mj-text-primary)] font-extrabold tracking-tight">
                  Distribusi Beban Kerja Teknisi ({myInstallers.length} Personil)
                </h2>
                <p className="text-xs text-[var(--mj-text-secondary)]">
                  Monitoring utilisasi kuota pengerjaan dan status live di Sektor {displayArea}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => (onSwitchLeaderTab ? onSwitchLeaderTab('installer_mgmt') : onNavigate('installer_mgmt'))}
                className="mj-btn-leader-neutral mj-btn-xs min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-full text-[11px] cursor-pointer"
              >
                Kelola Tim ({myInstallers.length})
              </button>
            </div>

            {richTechRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--mj-text-secondary)] space-y-2">
                <Users2 className="w-8 h-8 mx-auto opacity-50 text-[var(--mj-brand-text)]" />
                <div className="font-semibold text-[var(--mj-text-primary)]">
                  Belum ada teknisi aktif terdaftar untuk {displayContractor}
                </div>
                <button
                  type="button"
                  onClick={() => (onSwitchLeaderTab ? onSwitchLeaderTab('installer_mgmt') : onNavigate('installer_mgmt'))}
                  className="mj-btn-leader-primary mj-btn-compact min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 text-xs cursor-pointer"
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
                    ? 'border border-[var(--mj-status-warning-border)] bg-[var(--mj-status-warning-surface)]'
                    : 'border border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] hover:bg-[var(--mj-surface-hover)]/70';

                  const barColor = hasIssue
                    ? 'bg-[var(--mj-status-warning-dot)]'
                    : isFull
                    ? 'bg-[var(--mj-brand-primary-strong)]'
                    : summary.liveTone === 'onsite'
                    ? 'bg-[var(--mj-status-success-dot)]'
                    : 'bg-[var(--mj-brand-primary)]';

                  const quotaSuffix = isLeaderQuotaUnavailable
                    ? `${summary.assignedCount} WO`
                    : `${summary.assignedCount}/${summary.maxLimit}`;
                  const statusPill = hasIssue
                    ? {
                        label: `Butuh Bantuan Leader (${quotaSuffix})`,
                        cls: 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border border-[var(--mj-status-warning-border)]'
                      }
                    : !isLeaderQuotaUnavailable && isFull
                    ? {
                        label: `Kapasitas Penuh (${quotaSuffix})`,
                        cls: 'bg-[var(--mj-status-assigned-bg)] text-[var(--mj-status-assigned-text)] border border-[var(--mj-status-assigned-border)]'
                      }
                    : summary.liveTone === 'onsite'
                    ? {
                        label: `Lokasi Pelanggan (${quotaSuffix})`,
                        cls: 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border border-[var(--mj-status-success-border)]'
                      }
                    : summary.liveTone === 'enroute'
                    ? {
                        label: `On Field (${quotaSuffix})`,
                        cls: 'bg-[var(--mj-status-info-bg)] text-[var(--mj-status-info-text)] border border-[var(--mj-status-info-border)]'
                      }
                    : {
                        label: isLeaderQuotaUnavailable ? `Aktif (${quotaSuffix})` : `Tersedia (${quotaSuffix})`,
                        cls: 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border border-[var(--mj-status-success-border)]'
                      };

                  return (
                    <div
                      key={inst.id}
                      className={`p-3 rounded-xl transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardBorderCls}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[var(--mj-brand-tint-bg)] border border-[var(--mj-brand-tint-border)] flex items-center justify-center font-extrabold text-[var(--mj-brand-tint-text)] text-xs shrink-0">
                          {getInitials(inst.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm text-[var(--mj-text-primary)] font-bold truncate">
                              {inst.name}
                            </span>
                            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--mj-surface-hover)] text-[var(--mj-text-secondary)] font-semibold">
                              @{inst.username}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${statusPill.cls}`}>
                              {statusPill.label}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--mj-text-secondary)] mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span className="text-[var(--mj-status-success-text)] font-semibold">
                              {doneCount} Selesai
                            </span>
                            {checkedInCount + otwAssignedCount > 0 && (
                              <>
                                <span>•</span>
                                <span className="text-[var(--mj-brand-text)] font-medium">
                                  {checkedInCount > 0
                                    ? `${checkedInCount} On Progress (${summary.liveLocationLabel})`
                                    : `${otwAssignedCount} Terjadwal`}
                                </span>
                              </>
                            )}
                            {hasIssue && (
                              <>
                                <span>•</span>
                                <span className="text-[var(--mj-status-warning-text)] font-bold truncate max-w-[240px]">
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
                        <div className="w-24 bg-[var(--mj-surface-hover)] rounded-full h-2 overflow-hidden">
                          <div
                            className={`${barColor} h-2 rounded-full transition-all duration-300`}
                            style={{ width: `${summary.utilizationPct}%` }}
                          />
                        </div>

                        {hasIssue ? (
                          <button
                            type="button"
                            onClick={() => handleContactInstaller(inst, row.activeTickets[0])}
                            className="mj-btn-leader-warning mj-btn-xs min-h-[44px] sm:min-h-[32px] px-3 py-1.5 text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Kontak</span>
                          </button>
                        ) : !isLeaderQuotaUnavailable && isFull && quotaConfig.enforceStrictLimit ? (
                          <button
                            type="button"
                            disabled
                            className="mj-btn-leader-neutral mj-btn-xs min-h-[44px] sm:min-h-[32px] px-3 py-1.5 text-[11px]"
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
                            className={`min-h-[44px] sm:min-h-[32px] px-3 py-1.5 text-[11px] flex items-center gap-1 cursor-pointer ${
                              summary.assignedCount <= Math.floor(summary.maxLimit / 2)
                                ? 'mj-btn-leader-primary mj-btn-xs'
                                : 'mj-btn-leader-neutral mj-btn-xs text-[var(--mj-brand-text)]'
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
                          className="p-2.5 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[var(--mj-text-primary)] truncate">
                              {s.installer.name}
                            </div>
                            <div className="text-[11px] text-[var(--mj-text-secondary)] truncate tabular-nums">
                              @{s.installer.username} • {s.assignedCount}/{s.maxLimit} WO ({s.liveStatusLabel})
                            </div>
                          </div>
                          {s.isFull ? (
                            <CheckCircle2 className="w-4 h-4 text-[var(--mj-status-success-text)] shrink-0" />
                          ) : s.liveTone === 'enroute' ? (
                            <Bike className="w-4 h-4 text-[var(--mj-status-info-text)] shrink-0" />
                          ) : (
                            <button
                              type="button"
                              onClick={() => openQuickAssignModal({ installerName: s.installer.name })}
                              className="mj-btn-leader-primary mj-btn-xs min-h-[36px] sm:min-h-[28px] px-2.5 py-1 text-[11px] shrink-0 cursor-pointer"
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
          <div className="bg-[var(--mj-surface-card)] rounded-2xl p-4 sm:p-5 shadow-[var(--mj-shadow-card)] border border-[var(--mj-border-subtle)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-[var(--mj-border-subtle)] mb-3">
              <div>
                <h2 className="font-display text-sm sm:text-base text-[var(--mj-text-primary)] font-extrabold tracking-tight">
                  Live Feed Tiket &amp; Progres Pelanggan
                </h2>
                <p className="text-xs text-[var(--mj-text-secondary)]">
                  Work order aktif sektor {displayArea} ({todayTickets.length} WO hari ini).
                </p>
              </div>
            </div>

            {/* Feed Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap mb-3">
              {(
                [
                  { id: 'all', label: 'Semua', count: liveFeedCounts.all },
                  { id: 'checkin', label: 'Check-In', count: liveFeedCounts.checkin },
                  { id: 'issue', label: 'Kendala/Revisi', count: liveFeedCounts.issue },
                  { id: 'complete', label: 'Selesai', count: liveFeedCounts.complete }
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFeedFilter(tab.id)}
                  className={`min-h-[44px] sm:min-h-[30px] px-3 py-1 rounded-full text-[11px] cursor-pointer ${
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
              <div className="py-8 text-center text-xs text-[var(--mj-text-secondary)]">
                Tidak ada Work Order pada kategori filter ini.
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-[var(--mj-border-subtle)]">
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
                      className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5 hover:bg-[var(--mj-surface-hover)]/55 px-2 rounded-xl transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-extrabold text-[var(--mj-brand-text)]">
                            {t.woNumber}
                          </span>
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide border transition-colors ${pill.cls}`}>
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${pill.dot}`} />
                            <span>{pill.label}</span>
                          </span>
                          {odpText && (
                            <span className="text-[11px] font-mono text-[var(--mj-text-muted)]">
                              {odpText}
                            </span>
                          )}
                        </div>

                        <div className="text-xs sm:text-sm font-bold text-[var(--mj-text-primary)] mt-1 truncate">
                          {t.customerName}{' '}
                          <span className="text-[var(--mj-text-secondary)] font-normal">
                            — {addressText || '-'}
                          </span>
                        </div>

                        <div className="text-xs text-[var(--mj-text-secondary)] flex items-center gap-2.5 mt-0.5 flex-wrap">
                          <span className="flex items-center gap-1">
                            <UserCheck className="w-3.5 h-3.5 text-[var(--mj-brand-text)]" />
                            {t.installerName || 'Belum Ditugaskan'}
                          </span>
                          {typeof accMeters === 'number' && (
                            <>
                              <span>•</span>
                              <span className="flex items-center gap-1 text-[var(--mj-status-info-text)] font-medium">
                                <Navigation className="w-3 h-3" />
                                GPS Lock ±{Math.round(accMeters)}m
                              </span>
                            </>
                          )}
                          {rxVal !== undefined && rxVal !== null && String(rxVal).trim() !== '' && (
                            <>
                              <span>•</span>
                              <span className="text-[var(--mj-status-success-text)] font-mono font-semibold">
                                Roset: {rxVal} dBm
                              </span>
                            </>
                          )}
                          {(t.rejectionReason || t.remarksWOInstaller) && (
                            <>
                              <span>•</span>
                              <span className="text-[var(--mj-status-warning-text)] truncate max-w-[300px]">
                                {t.rejectionReason || t.remarksWOInstaller}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex md:flex-col items-center md:items-end justify-between gap-1.5 shrink-0">
                        <span className="font-mono text-[11px] text-[var(--mj-text-muted)] tabular-nums">
                          {timeWib} WIB
                        </span>
                        <div className="flex items-center gap-1.5">
                          {!assigned && (
                            <button
                              type="button"
                              onClick={() => openQuickAssignModal({ ticketId: t.id })}
                              className="mj-btn-leader-primary mj-btn-xs min-h-[44px] sm:min-h-[30px] px-2.5 py-1 text-[11px] cursor-pointer"
                            >
                              Assign
                            </button>
                          )}
                          {onSelectTicket && (
                            <button
                              type="button"
                              onClick={() => onSelectTicket(t, checkedIn || approval !== 'NONE' ? 'report' : 'overview')}
                              className="mj-btn-leader-neutral mj-btn-xs min-h-[44px] sm:min-h-[30px] px-2.5 py-1 text-[11px] flex items-center gap-1 cursor-pointer"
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
          {/* 0. URGENT REASSIGNMENT ALERT CARD */}
          {urgentReassignInfo.topTicket && (
            <div className="rounded-2xl p-4 sm:p-5 bg-[var(--mj-status-danger-surface)] border border-[var(--mj-status-danger-border)] shadow-[var(--mj-shadow-card)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)] border border-[var(--mj-status-danger-border)] text-[11px] font-extrabold uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--mj-status-danger-dot)]" />
                  REASSIGNMENT DIBUTUHKAN ({urgentReassignInfo.count})
                </span>
                <span className="text-[11px] font-extrabold font-mono text-[var(--mj-status-danger-text)]">
                  SEGERA
                </span>
              </div>

              <div>
                <div className="font-display text-sm font-extrabold text-[var(--mj-text-primary)] leading-snug">
                  {urgentReassignInfo.topTicket.woNumber} •{' '}
                  {urgentReassignInfo.topTicket.clusterName || urgentReassignInfo.topTicket.area}
                </div>
                <p className="text-xs text-[var(--mj-text-secondary)] mt-1 line-clamp-2">
                  {urgentReassignInfo.topTicket.rejectionReason ||
                    urgentReassignInfo.topTicket.remarksWOInstaller ||
                    `Status ${urgentReassignInfo.topTicket.statusWOInstaller} pada teknisi ${urgentReassignInfo.topTicket.installerName}.`}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--mj-surface-card)] border border-[var(--mj-status-danger-border)] grid grid-cols-2 gap-2 text-[11px]">
                <div className="min-w-0">
                  <span className="text-[11px] uppercase font-bold text-[var(--mj-text-muted)] block">
                    Teknisi Saat Ini
                  </span>
                  <strong className="text-[var(--mj-status-danger-text)] truncate block">
                    {urgentReassignInfo.topTicket.installerName || '-'}
                  </strong>
                </div>
                <div className="min-w-0 text-right">
                  <span className="text-[11px] uppercase font-bold text-[var(--mj-text-muted)] block">
                    Rekomendasi Teknisi
                  </span>
                  <strong className="text-[var(--mj-status-success-text)] truncate block">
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
                className="mj-btn-leader-danger w-full min-h-[44px] sm:min-h-[38px] py-2.5 px-4 text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRightLeft className="w-4 h-4" />
                <span>Buka Reassign WO Sekarang</span>
              </button>
            </div>
          )}

          {/* a. Radar Geofence Sektor */}
          <div className="bg-[var(--mj-surface-card)] rounded-2xl p-4 sm:p-5 shadow-[var(--mj-shadow-card)] border border-[var(--mj-border-subtle)]">
            <div className="flex items-center justify-between gap-2 pb-1.5 mb-1">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-[var(--mj-brand-text)] shrink-0" />
                <h3 className="font-display text-sm sm:text-base text-[var(--mj-text-primary)] font-extrabold truncate">
                  Radar Geofence {displayArea}
                </h3>
              </div>
              <span
                className={`text-[11px] px-2 py-0.5 rounded font-bold shrink-0 border ${
                  radarPins.length > 0
                    ? 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border-[var(--mj-status-success-border)]'
                    : 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border-[var(--mj-status-warning-border)]'
                }`}
              >
                {radarPins.length > 0 ? `${radarPins.length} Pin GIS Aktif` : 'Menunggu Pin GPS'}
              </span>
            </div>
            <p className="text-xs text-[var(--mj-text-secondary)] mb-3">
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
                className="mj-btn-leader-neutral w-full min-h-[44px] sm:min-h-[38px] py-2.5 text-[var(--mj-brand-text)] text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Perbesar ke Monitoring Maps &amp; Cluster ODP</span>
              </button>
            </div>
          </div>

          {/* b. Leader Attention: Unassigned Tickets Ready for Disposition */}
          <div
            className={`rounded-2xl p-4 sm:p-5 shadow-[var(--mj-shadow-card)] border ${
              metrics.unassignedTickets.length > 0
                ? 'bg-[var(--mj-status-warning-surface)] border-[var(--mj-status-warning-border)]'
                : 'bg-[var(--mj-surface-card)] border-[var(--mj-border-subtle)]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    metrics.unassignedTickets.length > 0
                      ? 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)]'
                      : 'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)]'
                  }`}
                >
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-sm text-[var(--mj-text-primary)] font-extrabold leading-tight">
                    Leader Attention: {metrics.unassignedTickets.length} WO Siap Disposisi
                  </h3>
                  <p className="text-xs text-[var(--mj-text-secondary)] mt-0.5">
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
                    className="p-2.5 rounded-xl bg-[var(--mj-surface-card)] border border-[var(--mj-border-subtle)] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--mj-text-primary)] truncate">
                        {t.woNumber} • {t.clusterName || t.streetName || t.area}
                      </div>
                      <div className="text-[11px] text-[var(--mj-text-secondary)] truncate">
                        {[t.fatCode || t.fat || t.area, t.slotTime || 'Standar', `Antre ${formatWaitElapsed(t.importedAt || t.createdAt)}`].join(' • ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openQuickAssignModal({ ticketId: t.id })}
                      className="mj-btn-leader-primary mj-btn-xs min-h-[44px] sm:min-h-[30px] px-2.5 py-1 text-[11px] shrink-0 cursor-pointer"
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
              className="mj-btn-leader-primary mt-3 w-full min-h-[44px] sm:min-h-[38px] py-2.5 text-xs flex items-center justify-center gap-2 cursor-pointer"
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
          <div className="bg-[var(--mj-surface-card)] rounded-2xl p-4 sm:p-5 shadow-[var(--mj-shadow-card)] border border-[var(--mj-border-subtle)]">
            <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-[var(--mj-border-subtle)]">
              <div>
                <h3 className="font-display text-sm sm:text-base text-[var(--mj-text-primary)] font-extrabold">
                  Kuota Sub-Area {displayArea}
                </h3>
                <p className="text-xs text-[var(--mj-text-secondary)]">
                  Distribusi kapasitas harian berdasarkan cluster / sub-area aktif.
                </p>
              </div>
              <button
                type="button"
                onClick={() => (onSwitchLeaderTab ? onSwitchLeaderTab('wo_assignment', 'all') : onNavigate('wo_assignment'))}
                className="mj-btn-icon-3d-leader min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] w-8 h-8 cursor-pointer shrink-0"
                title="Buka Assign WO"
              >
                <PieChart className="w-4 h-4" />
              </button>
            </div>

            {subAreaBreakdown.length === 0 ? (
              <div className="py-5 text-center text-xs text-[var(--mj-text-muted)]">
                Belum ada distribusi WO per cluster hari ini.
              </div>
            ) : (
              <div className="space-y-3.5">
                {subAreaBreakdown.map(area => (
                  <div key={area.name}>
                    <div className="flex justify-between items-baseline mb-1 gap-2">
                      <span className="text-xs sm:text-sm font-bold text-[var(--mj-text-primary)] truncate">
                        {area.name}
                      </span>
                      <span className="font-mono text-[11px] font-bold shrink-0 tabular-nums text-[var(--mj-text-primary)]">
                        {area.capacity !== null && area.pct !== null ? (
                          <>
                            {area.assigned} / {area.capacity} WO{' '}
                            <span className="text-[var(--mj-text-muted)] font-normal">({area.pct}%)</span>
                          </>
                        ) : (
                          <>
                            {area.assigned} WO{' '}
                            <span className="text-[var(--mj-text-muted)] font-normal">(Kuota belum tersedia)</span>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="w-full bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] rounded-full h-2.5 overflow-hidden">
                      <div
                        className="bg-[var(--mj-brand-primary)] h-full rounded-full transition-all duration-300"
                        style={{ width: `${area.pct ?? 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between items-center text-[11px] text-[var(--mj-text-secondary)] mt-1">
                      <span>
                        {area.spare !== null ? (
                          <>
                            Sisa Slot: <strong className="text-[var(--mj-text-primary)]">{area.spare} WO</strong>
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
                        <span className="text-[var(--mj-status-warning-text)] font-semibold">
                          {area.issues} Kendala / Revisi
                        </span>
                      ) : (
                        <span className="text-[var(--mj-status-success-text)] font-semibold">
                          {area.complete} Selesai
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Sector SLA Target Summary Box */}
            <div className="mt-4 p-3 rounded-xl bg-[var(--mj-surface-subtle)] flex items-center justify-between gap-2 border border-[var(--mj-border-subtle)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <Sliders className="w-4 h-4 text-[var(--mj-brand-text)] shrink-0" />
                <div className="text-xs min-w-0">
                  <div className="font-bold text-[var(--mj-text-primary)] truncate">
                    Target Harian {displayContractor}
                  </div>
                  <div className="text-[var(--mj-text-secondary)] text-[11px] tabular-nums">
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
      {/* Hero Area Breakdown Modal (reuses ResponsiveModal pattern)           */}
      <ResponsiveModal
        isOpen={areaSheetOpen}
        onClose={() => setAreaSheetOpen(false)}
        title="Daftar Area Sektor"
        subtitle={`${leaderAreaCount} area · ${normalizedSectorLabel}`}
        size="md"
      >
        <ul className="divide-y divide-[var(--mj-border-subtle)] text-xs">
          {subAreaBreakdown.map(area => (
            <li
              key={area.name}
              className="py-2.5 flex items-center justify-between gap-3"
            >
              <span className="font-medium text-[var(--mj-text-primary)] truncate">
                {formatNormalCaseLabel(area.name)}
              </span>
              <span className="font-mono text-[11px] text-[var(--mj-text-secondary)] tabular-nums whitespace-nowrap shrink-0">
                {area.total} WO{area.unassigned > 0 ? ` · ${area.unassigned} belum assign` : ''}
              </span>
            </li>
          ))}
        </ul>
      </ResponsiveModal>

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
            <div className="p-6 text-center rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)] text-xs text-[var(--mj-text-secondary)] space-y-2">
              <CheckCircle2 className="w-8 h-8 text-[var(--mj-status-success-text)] mx-auto" />
              <div className="font-bold text-[var(--mj-text-primary)]">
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
                className="mj-btn-leader-primary mj-btn-compact min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs cursor-pointer"
              >
                Buka Matriks Assign WO
              </button>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[var(--mj-text-primary)] mb-1">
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
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-default)] text-[var(--mj-text-primary)] font-medium"
                >
                  {metrics.unassignedTickets.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.woNumber} — {t.customerName} ({t.clusterName || t.area} • {t.slotTime || 'Standar'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[var(--mj-text-primary)] mb-1">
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
                <label className="block font-bold text-[var(--mj-text-primary)] mb-1">
                  3. Slot Jadwal Kunjungan
                </label>
                <select
                  value={modalSlotTime}
                  onChange={e => setModalSlotTime(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-default)] text-[var(--mj-text-primary)] font-medium"
                >
                  <option value="">Pertahankan Slot Bawaan WO</option>
                  <option value="09:00 - 11:00 WIB">Slot 1 (09:00 - 11:00 WIB)</option>
                  <option value="11:00 - 13:00 WIB">Slot 2 (11:00 - 13:00 WIB)</option>
                  <option value="13:00 - 15:00 WIB">Slot 3 (13:00 - 15:00 WIB)</option>
                  <option value="15:00 - 17:00 WIB">Slot 4 (15:00 - 17:00 WIB)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--mj-border-subtle)]">
                <button
                  type="button"
                  disabled={isSubmittingAssign}
                  onClick={() => setAssignModalOpen(false)}
                  className="mj-btn-leader-neutral min-h-[44px] sm:min-h-[38px] px-4 py-2 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isSubmittingAssign || !modalTicketId || !modalInstallerName}
                  onClick={handleConfirmManualAssign}
                  className={`mj-btn-leader-primary min-h-[44px] sm:min-h-[38px] px-4 py-2 flex items-center gap-1.5 cursor-pointer ${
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
    </div>
  );
};
