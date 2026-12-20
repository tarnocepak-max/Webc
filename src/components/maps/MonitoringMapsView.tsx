import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Camera,
  Crosshair,
  ExternalLink,
  FileText,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minus,
  Navigation,
  Phone,
  Plus,
  Radio,
  RefreshCw,
  Satellite,
  Search,
  Shield,
  UserCheck,
  Wifi,
  WifiOff,
  LocateFixed,
  X
} from 'lucide-react';
import {
  GpsTrackingConfig,
  InstallerLiveLocationView,
  InstallerLocationStatus,
  InstallerOnlineStatus,
  RealtimeConnectionState,
  Ticket
} from '../../types/index.ts';
import { useApp } from '../../context/AppContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { useToast } from '../../context/ToastContext';
import { getAuthHeaders } from '../../services/authService';
import { supabaseDb } from '../../services/supabaseDb';
import { subscribeToGlobalConfigUpdates } from '../../services/globalConfigService';
import { getTicketAppointmentDate, formatAppointmentDateDisplay } from '../../services/appointmentDateParser';
import {
  CheckCircle2,
  UserX
} from 'lucide-react';
import { KPI_DEFINITIONS } from '../../constants/kpiDefinitions';
import {
  classifyWoMapStatus,
  computeMapKpiStats,
  hasValidHousePhotoCheckIn,
  isScopeTextMatchCanonical,
  isTicketClosed,
  WoMapStatusBucket
} from '../../services/woLifecycleService';
import {
  calculateHaversineDistanceMeters,
  formatCoordinates,
  formatDistanceMetersLabel,
  getTicketRegisteredCoordinates,
  isValidCoordinatePair,
  openCoordinatesInGoogleMaps,
  openCustomerAddressInGoogleMaps
} from '../../services/mapsService.ts';
import { getSafePreviewUrl } from '../../services/storageCompatibility.ts';
import { formatJakartaTimeOnly } from '../../services/workSessionService.ts';
import { buildWhatsAppClickToChatUrl } from '../../services/whatsappService.ts';
import {
  EvaluatedInstallerLiveView,
  MonitoringMapsFilterValues,
  buildBoundingPolygon,
  createDefaultMonitoringFilters,
  escapeHtml,
  evaluateInstallerLiveView,
  getInstallerDisplayMeta,
  mergeInstallerRealtimeUpdate,
  reconcilePolledInstallers,
  shouldAcceptPollResponse
} from './monitoringMapsHelpers.ts';
import {
  MonitoringMapsActiveFilterBar,
  MonitoringMapsFilterMenu
} from './MonitoringMapsFilterMenu.tsx';

interface MonitoringMapsViewProps {
  onSelectTicket: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onNavigate?: (tab: string) => void;
}

type MapStatusBucket = WoMapStatusBucket;

const STATUS_META: Record<
  MapStatusBucket,
  { label: string; color: string; bgCls: string; textCls: string }
> = {
  unassigned: {
    label: KPI_DEFINITIONS.unassigned.label,
    color: '#64748B',
    bgCls: 'bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700',
    textCls: 'text-slate-700 dark:text-slate-200'
  },
  assigned: {
    label: KPI_DEFINITIONS.assigned.label,
    color: '#4F46E5',
    bgCls: 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800',
    textCls: 'text-indigo-700 dark:text-indigo-300'
  },
  checkin: {
    label: 'Check-in Foto',
    color: '#7C3AED',
    bgCls: 'bg-purple-50 dark:bg-purple-950/60 border-purple-200 dark:border-purple-800',
    textCls: 'text-purple-700 dark:text-purple-300'
  },
  in_progress: {
    label: KPI_DEFINITIONS.checked_in_progress.label,
    color: '#2563EB',
    bgCls: 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800',
    textCls: 'text-blue-700 dark:text-blue-300'
  },
  qc_pending: {
    label: KPI_DEFINITIONS.butuh_approval.label,
    color: '#D97706',
    bgCls: 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800',
    textCls: 'text-amber-700 dark:text-amber-300'
  },
  completed: {
    label: KPI_DEFINITIONS.report_complete.shortLabel,
    color: '#10B981',
    bgCls: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800',
    textCls: 'text-emerald-700 dark:text-emerald-300'
  },
  problem: {
    label: KPI_DEFINITIONS.kendala_revisi.label,
    color: '#DC2626',
    bgCls: 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800',
    textCls: 'text-rose-700 dark:text-rose-300'
  }
};

const isScopeTextMatch = isScopeTextMatchCanonical;

function getHousePhotoUrl(ticket: Ticket): string {
  if (ticket.houseLocation?.photoUrl) return ticket.houseLocation.photoUrl;
  const slot = ticket.technicalReport?.photoSlots?.find(s => s.slotKey === 'customer_house');
  return slot?.url || '';
}

// Map bucket classification and house photo check-in validation live in woLifecycleService.ts

function getTicketMapPosition(
  ticket: Ticket
): { latitude: number; longitude: number; source: 'house_checkin' | 'registered_order' | 'fat_fallback' } | null {
  if (
    ticket.houseLocation &&
    isValidCoordinatePair(ticket.houseLocation.latitude, ticket.houseLocation.longitude)
  ) {
    return {
      latitude: ticket.houseLocation.latitude,
      longitude: ticket.houseLocation.longitude,
      source: 'house_checkin'
    };
  }
  const reg = getTicketRegisteredCoordinates(ticket);
  if (reg) {
    return {
      latitude: reg.latitude,
      longitude: reg.longitude,
      source: 'registered_order'
    };
  }
  if (
    ticket.fatLocation &&
    isValidCoordinatePair(ticket.fatLocation.latitude, ticket.fatLocation.longitude)
  ) {
    return {
      latitude: ticket.fatLocation.latitude,
      longitude: ticket.fatLocation.longitude,
      source: 'fat_fallback'
    };
  }
  return null;
}

// Convex hull & HTML escaping helpers live in monitoringMapsHelpers.ts

function formatRelativeSecondsId(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '-';
  if (seconds < 5) return 'Baru saja';
  if (seconds < 60) return `${seconds} dtk lalu`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} mnt lalu`;
  const hrs = Math.floor(mins / 60);
  return `${hrs} jam ${mins % 60} mnt lalu`;
}

// Status badge & evaluator helpers live in monitoringMapsHelpers.ts

function getRealtimeConnectionBadgeMeta(
  state: RealtimeConnectionState,
  transport?: string
): {
  label: string;
  icon: 'wifi' | 'polling' | 'reconnecting' | 'offline';
  cls: string;
} {
  switch (state) {
    case 'connected':
      if (transport === 'delta_polling') {
        return {
          label: 'Polling Adaptif',
          icon: 'polling',
          cls: 'bg-[#F5EEFF] dark:bg-[#24163D] border-[#A380FE]/45 dark:border-[#7135B5]/65 text-[#58149C] dark:text-[#DAB9FF]'
        };
      }
      return {
        label: 'Realtime Aktif',
        icon: 'wifi',
        cls: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-300'
      };
    case 'reconnecting':
    case 'connecting':
      return {
        label: state === 'connecting' ? 'Menyambungkan...' : 'Reconnect...',
        icon: 'reconnecting',
        cls: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-300'
      };
    case 'disconnected':
    default:
      return {
        label: 'Mode Recovery',
        icon: 'offline',
        cls: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-300'
      };
  }
}

export const MonitoringMapsView: React.FC<MonitoringMapsViewProps> = ({
  onSelectTicket,
  onNavigate
}) => {
  const {
    currentUser,
    tickets,
    scopedTickets,
    users,
    todayWIB,
    ticketActivities,
    refreshActiveTickets
  } = useApp();
  const { isCompactUI } = useResponsiveViewport();
  const { toast } = useToast();

  const isLeaderMode = currentUser.role === 'leader';
  const leaderContractor = currentUser.contractor || '';
  const leaderArea = currentUser.area || '';

  // Filters State
  const [dateFilter, setDateFilter] = useState<string>(() => todayWIB);
  const [showAllDates, setShowAllDates] = useState<boolean>(false);
  const [vendorFilter, setVendorFilter] = useState<string>('ALL');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [leaderFilter, setLeaderFilter] = useState<string>('ALL');
  const [techFilter, setTechFilter] = useState<string>('ALL');
  const [techOnlineFilter, setTechOnlineFilter] = useState<'ALL' | InstallerOnlineStatus>('ALL');
  const [gpsStatusFilter, setGpsStatusFilter] = useState<'ALL' | InstallerLocationStatus>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MapStatusBucket>('ALL');
  const [checkInFilter, setCheckInFilter] = useState<'ALL' | 'VERIFIED' | 'MISSING'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Map Layer & UI State
  const [mapStyle, setMapStyle] = useState<'street' | 'satellite'>('street');
  const [showTechniciansLayer, setShowTechniciansLayer] = useState<boolean>(true);
  const [showWoLayer, setShowWoLayer] = useState<boolean>(true);
  const [showOpticalLayer, setShowOpticalLayer] = useState<boolean>(true);
  const [showGeofenceLayer, setShowGeofenceLayer] = useState<boolean>(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedInstallerId, setSelectedInstallerId] = useState<string | null>(null);
  const [showNoGpsDrawer, setShowNoGpsDrawer] = useState<boolean>(false);
  const [showLegend, setShowLegend] = useState<boolean>(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [isSyncingMap, setIsSyncingMap] = useState<boolean>(false);
  const [tileOfflineWarning, setTileOfflineWarning] = useState<boolean>(false);

  const lightboxRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    isOpen: Boolean(lightboxImage),
    containerRef: lightboxRef,
    onClose: () => setLightboxImage(null),
    trapFocus: true,
    restoreFocus: true
  });

  // Close transient overlays on Escape key
  useEffect(() => {
    if (!showNoGpsDrawer && !showLegend) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || lightboxImage) return;
      if (showLegend) {
        setShowLegend(false);
      } else if (showNoGpsDrawer) {
        setShowNoGpsDrawer(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage, showNoGpsDrawer, showLegend]);

  // Derived compatibility layerMode
  const layerMode: 'ALL' | 'TECHNICIANS' | 'WO' | 'NONE' =
    showTechniciansLayer && showWoLayer
      ? 'ALL'
      : showTechniciansLayer
      ? 'TECHNICIANS'
      : showWoLayer
      ? 'WO'
      : 'NONE';

  // Live Installer GPS Tracking & Realtime Connection State
  const [liveInstallers, setLiveInstallers] = useState<InstallerLiveLocationView[]>([]);
  const [trackingConfig, setTrackingConfig] = useState<GpsTrackingConfig | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [realtimeState, setRealtimeState] = useState<RealtimeConnectionState>(() =>
    supabaseDb.getRealtimeStatus().state
  );
  const [realtimeTransport, setRealtimeTransport] = useState<string>(() =>
    supabaseDb.getRealtimeStatus().transport || 'sse'
  );

  // Map & Separated Layer Refs (persistent map instance; zero global clearLayers on single updates)
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const perimeterLayerRef = useRef<L.LayerGroup | null>(null);
  const fatLayerRef = useRef<L.LayerGroup | null>(null);
  const geofenceLayerRef = useRef<L.LayerGroup | null>(null);
  const woLayerRef = useRef<L.LayerGroup | null>(null);
  const installerLayerRef = useRef<L.LayerGroup | null>(null);
  const woMarkersRef = useRef<Map<string, { marker: L.Marker; sig: string }>>(new Map());
  const installerMarkersRef = useRef<Map<string, { marker: L.Marker; sig: string }>>(new Map());
  const fatMarkersRef = useRef<
    Map<string, { marker: L.Marker; line: L.Polyline; sig: string }>
  >(new Map());
  const hasAutoFittedRef = useRef<boolean>(false);

  // Single-flight polling & unmount safety refs
  const isMountedRef = useRef<boolean>(true);
  const pollInFlightRef = useRef<boolean>(false);
  const pollAbortRef = useRef<AbortController | null>(null);
  const pollSeqRef = useRef<number>(0);
  const latestAppliedSeqRef = useRef<number>(0);
  const realtimeStateRef = useRef<RealtimeConnectionState>(realtimeState);

  useEffect(() => {
    realtimeStateRef.current = realtimeState;
  }, [realtimeState]);

  const fetchLiveInstallers = useCallback(async (opts?: { force?: boolean }) => {
    if (!isMountedRef.current) return;
    if (pollInFlightRef.current && !opts?.force) {
      return;
    }
    if (opts?.force && pollAbortRef.current) {
      pollAbortRef.current.abort();
      pollAbortRef.current = null;
      pollInFlightRef.current = false;
    }

    const controller = new AbortController();
    const requestSeq = ++pollSeqRef.current;
    pollAbortRef.current = controller;
    pollInFlightRef.current = true;
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, 15000);

    try {
      const res = await fetch('/api/installer-tracking/live', {
        credentials: 'include',
        headers: getAuthHeaders(),
        signal: controller.signal
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (!shouldAcceptPollResponse(requestSeq, latestAppliedSeqRef.current, isMountedRef.current)) {
        return;
      }
      if (json && json.success === true) {
        latestAppliedSeqRef.current = requestSeq;
        const parsedServerMs = json.serverTime ? Date.parse(String(json.serverTime)) : NaN;
        const refNowMs = Number.isFinite(parsedServerMs) ? parsedServerMs : Date.now();
        if (Array.isArray(json.installers)) {
          setLiveInstallers(prev => reconcilePolledInstallers(prev, json.installers, refNowMs));
        }
        if (json.config) {
          setTrackingConfig(json.config);
        }
        setNowTickMs(Date.now());
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    } finally {
      window.clearTimeout(timeoutId);
      if (pollAbortRef.current === controller) {
        pollAbortRef.current = null;
        pollInFlightRef.current = false;
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void fetchLiveInstallers();

    // Adaptive recovery polling: realtime SSE is primary; poll reconciles slowly when connected
    // and faster when recovering from disconnection/polling fallback.
    let recoveryTimeoutId: number | null = null;
    const scheduleNextPoll = () => {
      if (!isMountedRef.current) return;
      if (recoveryTimeoutId !== null) {
        window.clearTimeout(recoveryTimeoutId);
        recoveryTimeoutId = null;
      }
      const status = realtimeStateRef.current;
      const intervalMs = status === 'connected' ? 60000 : 20000;
      recoveryTimeoutId = window.setTimeout(async () => {
        if (!isMountedRef.current) return;
        if (typeof document === 'undefined' || !document.hidden) {
          await fetchLiveInstallers();
        }
        scheduleNextPoll();
      }, intervalMs);
    };
    scheduleNextPoll();

    const unsubTracking = supabaseDb.subscribeToChanges({
      table: 'installer_tracking',
      onPayload: payload => {
        if (!isMountedRef.current) return;
        const record = payload?.record as InstallerLiveLocationView | undefined;
        if (!record || !record.installerId) return;
        const now = Date.now();
        setLiveInstallers(prev => mergeInstallerRealtimeUpdate(prev, record, payload?.eventType, now));
        setNowTickMs(now);
      }
    });

    const unsubStatus = supabaseDb.subscribeRealtimeStatus(status => {
      if (!isMountedRef.current) return;
      const prevState = realtimeStateRef.current;
      realtimeStateRef.current = status.state;
      setRealtimeState(status.state);
      setRealtimeTransport(status.transport || 'sse');
      if (prevState === 'connected' && status.state !== 'connected') {
        scheduleNextPoll();
      }
    });

    // Reconcile full snapshot immediately after realtime reconnection
    const unsubReconnect = supabaseDb.subscribeReconnect(() => {
      if (!isMountedRef.current) return;
      void fetchLiveInstallers({ force: true });
      scheduleNextPoll();
    });

    const unsubConfig = subscribeToGlobalConfigUpdates(evt => {
      if (!isMountedRef.current) return;
      if (evt.key === 'gps_tracking_config' && evt.value) {
        setTrackingConfig(evt.value as GpsTrackingConfig);
      }
    });

    // Local freshness aging tick (no extra API call)
    const freshnessTickTimer = window.setInterval(() => {
      if (!isMountedRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      setNowTickMs(Date.now());
    }, 15000);

    const handleVisibilityRecovery = () => {
      if (typeof document !== 'undefined' && !document.hidden && isMountedRef.current) {
        setNowTickMs(Date.now());
        void fetchLiveInstallers();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityRecovery);
    }

    return () => {
      isMountedRef.current = false;
      unsubTracking();
      unsubStatus();
      unsubReconnect();
      unsubConfig();
      window.clearInterval(freshnessTickTimer);
      if (recoveryTimeoutId !== null) window.clearTimeout(recoveryTimeoutId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityRecovery);
      }
      if (pollAbortRef.current) {
        pollAbortRef.current.abort();
        pollAbortRef.current = null;
      }
      pollInFlightRef.current = false;
    };
  }, [fetchLiveInstallers]);

  // Authoritative Base Tickets Pool (Enforcing strict Leader Scope Isolation)
  const roleBaseTickets = useMemo(() => {
    const source = isLeaderMode ? scopedTickets : tickets;
    return (source || []).filter(t => {
      if (t.isArchived || t.isDeleted) return false;
      if (!isLeaderMode) return true;
      const tContractor = t.contactorName || t.contractorName || '';
      if (leaderContractor && !isScopeTextMatch(tContractor, leaderContractor)) return false;
      if (leaderArea && t.area) {
        const directLeaderMatch =
          (t.leaderId && t.leaderId === currentUser.id) ||
          (t.leaderName && isScopeTextMatch(t.leaderName, currentUser.name));
        if (!isScopeTextMatch(t.area, leaderArea) && !directLeaderMatch) return false;
      }
      return true;
    });
  }, [isLeaderMode, scopedTickets, tickets, leaderContractor, leaderArea, currentUser.id, currentUser.name]);

  // Scoped Installers Pool
  const scopedInstallers = useMemo(() => {
    return (users || []).filter(u => {
      if (u.isDeleted || u.isArchived || u.role !== 'installer' || u.active === false) return false;
      if (!isLeaderMode) return true;
      if (leaderContractor && !isScopeTextMatch(u.contractor, leaderContractor)) return false;
      if (leaderArea && (!u.area || !isScopeTextMatch(u.area, leaderArea))) return false;
      return true;
    });
  }, [users, isLeaderMode, leaderContractor, leaderArea]);

  // Date-scoped tickets for filter options & KPIs
  const dateScopedTickets = useMemo(() => {
    if (showAllDates || !dateFilter) return roleBaseTickets;
    return roleBaseTickets.filter(t => getTicketAppointmentDate(t) === dateFilter);
  }, [roleBaseTickets, showAllDates, dateFilter]);

  // Dynamic Filter Options derived strictly from real records
  const filterOptions = useMemo(() => {
    const vendors = new Set<string>();
    const areas = new Set<string>();
    const leaders = new Set<string>();
    const techs = new Set<string>();

    dateScopedTickets.forEach(t => {
      const v = (t.contactorName || t.contractorName || '').trim();
      if (v) vendors.add(v);
      if (t.area?.trim()) areas.add(t.area.trim());
      const l = (t.leaderName || t.corlapName || '').trim();
      if (l) leaders.add(l);
      if (t.installerName?.trim()) techs.add(t.installerName.trim());
    });
    scopedInstallers.forEach(u => {
      if (u.name?.trim()) techs.add(u.name.trim());
    });

    return {
      vendors: Array.from(vendors).sort(),
      areas: Array.from(areas).sort(),
      leaders: Array.from(leaders).sort(),
      techs: Array.from(techs).sort()
    };
  }, [dateScopedTickets, scopedInstallers]);

  // Pre-status filtered list for accurate KPI summary bar
  const preStatusTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateScopedTickets.filter(t => {
      if (!isLeaderMode) {
        if (vendorFilter !== 'ALL' && !isScopeTextMatch(t.contactorName || t.contractorName, vendorFilter)) {
          return false;
        }
        if (areaFilter !== 'ALL' && !isScopeTextMatch(t.area, areaFilter)) {
          return false;
        }
        if (leaderFilter !== 'ALL' && !isScopeTextMatch(t.leaderName || t.corlapName, leaderFilter)) {
          return false;
        }
      }
      if (techFilter !== 'ALL' && !isScopeTextMatch(t.installerName, techFilter)) {
        return false;
      }
      if (checkInFilter === 'VERIFIED' && !hasValidHousePhotoCheckIn(t)) return false;
      if (checkInFilter === 'MISSING' && hasValidHousePhotoCheckIn(t)) return false;

      if (q) {
        const hay = [
          t.woNumber,
          t.idCustomer,
          t.customerName,
          t.installerName,
          t.fatCode,
          t.fdtCode,
          t.clusterName,
          t.area,
          t.streetName
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    dateScopedTickets,
    isLeaderMode,
    vendorFilter,
    areaFilter,
    leaderFilter,
    techFilter,
    checkInFilter,
    searchQuery
  ]);

  // KPI Metrics (100% computed via shared woLifecycleService rules)
  const kpiStats = useMemo(() => {
    return computeMapKpiStats(preStatusTickets, {
      totalTechCount: scopedInstallers.length
    });
  }, [preStatusTickets, scopedInstallers.length]);

  // Final filtered list after Status Pill filter
  const visibleTickets = useMemo(() => {
    if (statusFilter === 'ALL') return preStatusTickets;
    return preStatusTickets.filter(t => classifyWoMapStatus(t) === statusFilter);
  }, [preStatusTickets, statusFilter]);

  // Partition into Geotagged (Plottable on Map) vs Without GPS
  const { mappedEntries, unmappedTickets, clusterSummaries } = useMemo(() => {
    const mapped: Array<{
      ticket: Ticket;
      pos: { latitude: number; longitude: number; source: 'house_checkin' | 'registered_order' | 'fat_fallback' };
      bucket: MapStatusBucket;
    }> = [];
    const unmapped: Ticket[] = [];
    const clusterMap = new Map<
      string,
      { name: string; count: number; latSum: number; lngSum: number; coordCount: number }
    >();

    visibleTickets.forEach(t => {
      const bucket = classifyWoMapStatus(t);
      const pos = getTicketMapPosition(t);
      const clusterKey = (t.clusterName || t.area || 'Area Umum').trim();
      const prevCluster = clusterMap.get(clusterKey) || {
        name: clusterKey,
        count: 0,
        latSum: 0,
        lngSum: 0,
        coordCount: 0
      };
      prevCluster.count += 1;

      if (pos) {
        mapped.push({ ticket: t, pos, bucket });
        prevCluster.latSum += pos.latitude;
        prevCluster.lngSum += pos.longitude;
        prevCluster.coordCount += 1;
      } else {
        unmapped.push(t);
      }
      clusterMap.set(clusterKey, prevCluster);
    });

    const clusters = Array.from(clusterMap.values())
      .filter(c => c.coordCount > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return {
      mappedEntries: mapped,
      unmappedTickets: unmapped,
      clusterSummaries: clusters
    };
  }, [visibleTickets]);

  // Active Selected Ticket (kept live from tickets state)
  const selectedTicket = useMemo(() => {
    if (selectedTicketId) {
      const found = visibleTickets.find(t => t.id === selectedTicketId) || roleBaseTickets.find(t => t.id === selectedTicketId);
      if (found) return found;
    }
    return mappedEntries[0]?.ticket || visibleTickets[0] || null;
  }, [selectedTicketId, visibleTickets, roleBaseTickets, mappedEntries]);

  // Scoped & Filtered Live Installer Telemetry
  const evaluatedInstallers: EvaluatedInstallerLiveView[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveInstallers
      .map(item => evaluateInstallerLiveView(item, trackingConfig, nowTickMs))
      .filter(item => {
        if (isLeaderMode) {
          if (leaderContractor && !isScopeTextMatch(item.contractor, leaderContractor)) return false;
          if (leaderArea && (!item.area || !isScopeTextMatch(item.area, leaderArea))) return false;
        } else {
          if (vendorFilter !== 'ALL' && !isScopeTextMatch(item.contractor, vendorFilter)) return false;
          if (areaFilter !== 'ALL' && !isScopeTextMatch(item.area, areaFilter)) return false;
        }
        if (techFilter !== 'ALL' && !isScopeTextMatch(item.installerName, techFilter)) return false;
        if (techOnlineFilter !== 'ALL' && item.onlineStatus !== techOnlineFilter) return false;
        if (gpsStatusFilter !== 'ALL' && item.locationStatus !== gpsStatusFilter) return false;
        if (q) {
          const hay = [
            item.installerName,
            item.username,
            item.contractor,
            item.area,
            item.onlineStatus,
            item.locationStatus
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.onlineStatus !== b.onlineStatus) return a.onlineStatus === 'Online' ? -1 : 1;
        if (a.locationStatus !== b.locationStatus) return a.locationStatus === 'Location Fresh' ? -1 : 1;
        return a.installerName.localeCompare(b.installerName);
      });
  }, [
    liveInstallers,
    trackingConfig,
    nowTickMs,
    isLeaderMode,
    leaderContractor,
    leaderArea,
    vendorFilter,
    areaFilter,
    techFilter,
    techOnlineFilter,
    gpsStatusFilter,
    searchQuery
  ]);

  const plottableInstallers = useMemo(
    () =>
      evaluatedInstallers.filter(
        item =>
          item.hasValidCoordinates &&
          item.isLocationValid &&
          isValidCoordinatePair(item.latitude, item.longitude)
      ),
    [evaluatedInstallers]
  );

  const liveTechStats = useMemo(() => {
    const online = evaluatedInstallers.filter(i => i.onlineStatus === 'Online').length;
    const fresh = evaluatedInstallers.filter(
      i => i.onlineStatus === 'Online' && i.locationStatus === 'Location Fresh' && i.isLocationValid
    ).length;
    const offline = evaluatedInstallers.filter(i => i.onlineStatus === 'Offline').length;
    return {
      total: evaluatedInstallers.length,
      online,
      fresh,
      offline,
      plotted: plottableInstallers.length
    };
  }, [evaluatedInstallers, plottableInstallers.length]);

  const selectedInstaller = useMemo(() => {
    if (!selectedInstallerId) return null;
    return evaluatedInstallers.find(i => i.installerId === selectedInstallerId) || null;
  }, [selectedInstallerId, evaluatedInstallers]);

  // Scoped Activity Feed (Leader mode & quick monitor)
  const scopedRecentActivities = useMemo(() => {
    const visibleIds = new Set(roleBaseTickets.map(t => t.id));
    const visibleWo = new Set(roleBaseTickets.map(t => String(t.woNumber || '').toUpperCase()));
    return (ticketActivities || [])
      .filter(
        act =>
          visibleIds.has(act.ticketId) ||
          (act.woNumber && visibleWo.has(String(act.woNumber).toUpperCase()))
      )
      .slice(0, 8);
  }, [ticketActivities, roleBaseTickets]);

  // Initialize Leaflet Map ONCE with separated LayerGroups + ResizeObserver (never recreated on filter/viewport switch)
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [-6.9175, 107.6191],
      zoom: 12,
      zoomControl: false,
      attributionControl: false
    });

    const perimeterGroup = L.layerGroup().addTo(map);
    const fatGroup = L.layerGroup().addTo(map);
    const geofenceGroup = L.layerGroup().addTo(map);
    const woGroup = L.layerGroup().addTo(map);
    const installerGroup = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    perimeterLayerRef.current = perimeterGroup;
    fatLayerRef.current = fatGroup;
    geofenceLayerRef.current = geofenceGroup;
    woLayerRef.current = woGroup;
    installerLayerRef.current = installerGroup;
    hasAutoFittedRef.current = false;

    let rafId: number | null = null;
    const scheduleInvalidate = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        try {
          map.invalidateSize({ animate: false });
        } catch {}
      });
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleInvalidate) : null;
    resizeObserver?.observe(container);
    window.addEventListener('orientationchange', scheduleInvalidate);
    window.addEventListener('resize', scheduleInvalidate);
    scheduleInvalidate();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('orientationchange', scheduleInvalidate);
      window.removeEventListener('resize', scheduleInvalidate);
      woMarkersRef.current.clear();
      installerMarkersRef.current.clear();
      fatMarkersRef.current.clear();
      try {
        map.remove();
      } catch {}
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      perimeterLayerRef.current = null;
      fatLayerRef.current = null;
      geofenceLayerRef.current = null;
      woLayerRef.current = null;
      installerLayerRef.current = null;
    };
  }, []);

  // Re-measure cleanly when layout mode switches without recreating the map instance
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const raf = window.requestAnimationFrame(() => {
      try {
        map.invalidateSize({ animate: false });
      } catch {}
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isCompactUI]);

  // Swap Street vs Satellite Tile Layer cleanly
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    const url =
      mapStyle === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    const layer = L.tileLayer(url, {
      maxZoom: 19,
      crossOrigin: true
    });
    const onTileErr = () => setTileOfflineWarning(true);
    const onTileLoad = () => setTileOfflineWarning(false);
    layer.on('tileerror', onTileErr);
    layer.on('tileload', onTileLoad);
    layer.addTo(map);
    tileLayerRef.current = layer;

    return () => {
      layer.off('tileerror', onTileErr);
      layer.off('tileload', onTileLoad);
    };
  }, [mapStyle]);

  // 1. Incremental Leader Perimeter Layer
  useEffect(() => {
    const perimeterLayer = perimeterLayerRef.current;
    if (!perimeterLayer) return;
    perimeterLayer.clearLayers();
    if (!showWoLayer || !isLeaderMode || mappedEntries.length < 3) return;
    const hull = buildBoundingPolygon(mappedEntries.map(e => [e.pos.latitude, e.pos.longitude]));
    if (hull.length >= 3) {
      L.polygon(hull, {
        color: '#7135B5',
        weight: 2,
        dashArray: '8 6',
        fillColor: '#A380FE',
        fillOpacity: 0.08
      }).addTo(perimeterLayer);
    }
  }, [showWoLayer, isLeaderMode, mappedEntries]);

  // 2. Incremental FAT Nodes & Optical Polylines Layer (keyed by ticket.id)
  useEffect(() => {
    const fatLayer = fatLayerRef.current;
    if (!fatLayer) return;
    const activeIds = new Set<string>();

    if (showWoLayer && showOpticalLayer) {
      mappedEntries.forEach(({ ticket, pos }) => {
        if (
          !ticket.fatLocation ||
          !isValidCoordinatePair(ticket.fatLocation.latitude, ticket.fatLocation.longitude)
        ) {
          return;
        }
        const fatLat = ticket.fatLocation.latitude;
        const fatLng = ticket.fatLocation.longitude;
        const isSelected = !selectedInstallerId && selectedTicket?.id === ticket.id;
        const sig = `${fatLat}|${fatLng}|${pos.latitude}|${pos.longitude}|${ticket.fatCode || ''}|${isSelected ? 1 : 0}`;
        activeIds.add(ticket.id);

        const existing = fatMarkersRef.current.get(ticket.id);
        if (existing && existing.sig === sig) {
          return;
        }

        const lineStyle: L.PolylineOptions = {
          color: isSelected ? '#F59E0B' : '#A380FE',
          weight: isSelected ? 3 : 1.75,
          dashArray: '5 5',
          opacity: isSelected ? 0.95 : 0.65
        };

        const fatIcon = L.divIcon({
          className: 'mj-fat-pin',
          html: `<div style="padding:2px 6px;border-radius:6px;background:#160D29;color:#DAB9FF;border:1.5px solid ${
            isSelected ? '#F59E0B' : '#A380FE'
          };font-family:monospace;font-size:9.5px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">FAT ${escapeHtml(
            ticket.fatCode || '-'
          )}</div>`,
          iconSize: [74, 22],
          iconAnchor: [37, 11]
        });

        if (existing) {
          existing.line.setLatLngs([
            [fatLat, fatLng],
            [pos.latitude, pos.longitude]
          ]);
          existing.line.setStyle(lineStyle);
          existing.marker.setLatLng([fatLat, fatLng]);
          existing.marker.setIcon(fatIcon);
          existing.sig = sig;
        } else {
          const line = L.polyline(
            [
              [fatLat, fatLng],
              [pos.latitude, pos.longitude]
            ],
            lineStyle
          ).addTo(fatLayer);
          const marker = L.marker([fatLat, fatLng], { icon: fatIcon })
            .on('click', () => {
              setSelectedInstallerId(null);
              setSelectedTicketId(ticket.id);
            })
            .addTo(fatLayer);
          fatMarkersRef.current.set(ticket.id, { marker, line, sig });
        }
      });
    }

    for (const [id, entry] of fatMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        entry.marker.off('click');
        fatLayer.removeLayer(entry.marker);
        fatLayer.removeLayer(entry.line);
        fatMarkersRef.current.delete(id);
      }
    }
  }, [showWoLayer, showOpticalLayer, mappedEntries, selectedTicket?.id, selectedInstallerId]);

  // 3. Incremental WO Markers Layer (never clears unaffected markers)
  useEffect(() => {
    const woLayer = woLayerRef.current;
    if (!woLayer) return;
    const activeIds = new Set<string>();

    if (showWoLayer) {
      mappedEntries.forEach(({ ticket, pos, bucket }) => {
        const meta = STATUS_META[bucket];
        const isSelected = !selectedInstallerId && selectedTicket?.id === ticket.id;
        const sig = `${pos.latitude}|${pos.longitude}|${bucket}|${isSelected ? 1 : 0}|${ticket.woNumber}|${ticket.customerName || ''}|${ticket.installerName || ''}`;
        activeIds.add(ticket.id);

        const existing = woMarkersRef.current.get(ticket.id);
        if (existing && existing.sig === sig) {
          return;
        }

        const pinSize = isSelected ? 36 : 28;
        const ringShadow = isSelected
          ? 'box-shadow:0 0 0 4px rgba(163,128,254,0.45),0 6px 14px rgba(22,13,41,0.5);transform:scale(1.06);'
          : 'box-shadow:0 3px 10px rgba(0,0,0,0.38);';
        const labelHtml = isSelected
          ? `<div style="position:absolute;left:50%;bottom:calc(100% + 6px);transform:translateX(-50%);background:#160D29;color:#F5EEFF;padding:3px 8px;border-radius:8px;font-size:10px;font-weight:800;white-space:nowrap;border:1px solid #A380FE;box-shadow:0 4px 12px rgba(0,0,0,0.4);">#${escapeHtml(
              ticket.woNumber
            )} · ${escapeHtml((ticket.customerName || '').slice(0, 18))}</div>`
          : '';

        const icon = L.divIcon({
          className: 'mj-wo-pin',
          html: `<div style="position:relative;width:${pinSize}px;height:${pinSize}px;border-radius:9999px;background:${meta.color};border:3px solid #F5EEFF;${ringShadow}display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:800;font-size:11px;cursor:pointer;">${labelHtml}${
            bucket === 'completed'
              ? '✓'
              : bucket === 'problem'
              ? '!'
              : bucket === 'checkin'
              ? '★'
              : '•'
          }</div>`,
          iconSize: [pinSize, pinSize],
          iconAnchor: [pinSize / 2, pinSize / 2]
        });

        const tooltipHtml = `<div style="font-family:sans-serif;font-size:11px;"><strong>${escapeHtml(
          ticket.woNumber
        )}</strong><br/>${escapeHtml(ticket.customerName || '-')}<br/><span>${escapeHtml(
          ticket.installerName || 'Belum Di-Assign'
        )} · ${escapeHtml(meta.label)}</span></div>`;

        if (existing) {
          existing.marker.setLatLng([pos.latitude, pos.longitude]);
          existing.marker.setIcon(icon);
          existing.marker.setZIndexOffset(isSelected ? 1000 : 0);
          existing.marker.setTooltipContent(tooltipHtml);
          existing.sig = sig;
        } else {
          const marker = L.marker([pos.latitude, pos.longitude], {
            icon,
            zIndexOffset: isSelected ? 1000 : 0
          });
          marker.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -14] });
          marker.on('click', () => {
            setSelectedInstallerId(null);
            setSelectedTicketId(ticket.id);
          });
          marker.addTo(woLayer);
          woMarkersRef.current.set(ticket.id, { marker, sig });
        }
      });
    }

    for (const [id, entry] of woMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        entry.marker.off('click');
        woLayer.removeLayer(entry.marker);
        woMarkersRef.current.delete(id);
      }
    }
  }, [showWoLayer, mappedEntries, selectedTicket?.id, selectedInstallerId]);

  // 4. Incremental Live Installer GPS Markers Layer (keyed by installerId)
  useEffect(() => {
    const installerLayer = installerLayerRef.current;
    if (!installerLayer) return;
    const activeIds = new Set<string>();

    if (showTechniciansLayer) {
      plottableInstallers.forEach(tech => {
        if (
          !tech.isLocationValid ||
          typeof tech.latitude !== 'number' ||
          typeof tech.longitude !== 'number'
        ) {
          return;
        }
        const isSelected = selectedInstallerId === tech.installerId;
        const displayMeta = getInstallerDisplayMeta(tech.displayStateKey);
        const relText = formatRelativeSecondsId(tech.secondsSinceLocation);
        const accText = typeof tech.accuracy === 'number' ? Math.round(tech.accuracy) : '';
        const sig = `${tech.latitude}|${tech.longitude}|${tech.displayStateKey}|${isSelected ? 1 : 0}|${relText}|${accText}|${tech.installerName}`;
        activeIds.add(tech.installerId);

        const existing = installerMarkersRef.current.get(tech.installerId);
        if (existing && existing.sig === sig) {
          return;
        }

        const isOnline = tech.onlineStatus === 'Online';
        const isFresh = tech.displayStateKey === 'online_fresh';
        const badgeColor = displayMeta.color;
        const initials = (tech.installerName || 'TK')
          .split(/\s+/)
          .slice(0, 2)
          .map(w => w[0] || '')
          .join('')
          .toUpperCase();
        const pinSize = isSelected ? 40 : 34;

        const floatingLabel = isSelected
          ? `<div style="position:absolute;left:50%;bottom:calc(100% + 7px);transform:translateX(-50%);background:#160D29;color:#F5EEFF;padding:3px 9px;border-radius:8px;font-size:10px;font-weight:800;white-space:nowrap;border:1.5px solid ${badgeColor};box-shadow:0 4px 12px rgba(0,0,0,0.45);">${escapeHtml(
              tech.installerName
            )} · ${escapeHtml(displayMeta.shortLabel)}</div>`
          : '';

        const statusDot = `<span style="position:absolute;top:-2px;right:-2px;width:11px;height:11px;border-radius:9999px;background:${badgeColor};border:2px solid #F5EEFF;box-shadow:0 1px 4px rgba(0,0,0,0.4);"></span>`;

        const freshRing = isFresh
          ? `<span style="position:absolute;inset:-5px;border-radius:14px;border:2px solid rgba(16,185,129,0.55);pointer-events:none;"></span>`
          : '';

        const icon = L.divIcon({
          className: 'mj-tech-live-pin',
          html: `<div style="position:relative;width:${pinSize}px;height:${pinSize}px;border-radius:11px;background:${
            isOnline ? '#7135B5' : '#334155'
          };border:2.5px solid ${isSelected ? '#DAB9FF' : '#F5EEFF'};box-shadow:${
            isSelected
              ? '0 0 0 4px rgba(163,128,254,0.42),0 6px 14px rgba(22,13,41,0.5)'
              : '0 4px 12px rgba(22,13,41,0.45)'
          };display:flex;align-items:center;justify-content:center;color:#F5EEFF;font-family:sans-serif;font-weight:800;font-size:11px;cursor:pointer;">${freshRing}${floatingLabel}${statusDot}${escapeHtml(
            initials || 'TK'
          )}</div>`,
          iconSize: [pinSize, pinSize],
          iconAnchor: [pinSize / 2, pinSize / 2]
        });

        const tooltipHtml = `<div style="font-family:sans-serif;font-size:11px;line-height:1.35;"><strong>${escapeHtml(
          tech.installerName
        )}</strong> (${escapeHtml(tech.contractor || '-')})<br/><span style="color:${badgeColor};font-weight:700;">${escapeHtml(
          displayMeta.label
        )}</span><br/><span>Update: ${escapeHtml(relText)}${
          accText ? ` · ±${accText}m` : ''
        }</span></div>`;

        if (existing) {
          existing.marker.setLatLng([tech.latitude, tech.longitude]);
          existing.marker.setIcon(icon);
          existing.marker.setZIndexOffset(isSelected ? 1200 : 800);
          existing.marker.setTooltipContent(tooltipHtml);
          existing.sig = sig;
        } else {
          const marker = L.marker([tech.latitude, tech.longitude], {
            icon,
            zIndexOffset: isSelected ? 1200 : 800
          });
          marker.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -16] });
          marker.on('click', () => {
            setSelectedInstallerId(tech.installerId);
          });
          marker.addTo(installerLayer);
          installerMarkersRef.current.set(tech.installerId, { marker, sig });
        }
      });
    }

    for (const [id, entry] of installerMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        entry.marker.off('click');
        installerLayer.removeLayer(entry.marker);
        installerMarkersRef.current.delete(id);
      }
    }
  }, [showTechniciansLayer, plottableInstallers, selectedInstallerId]);

  // 5. Dedicated Geofence & Verification Delta Layer (selected WO 50m SOP + selected Installer accuracy)
  useEffect(() => {
    const geofenceLayer = geofenceLayerRef.current;
    if (!geofenceLayer) return;
    geofenceLayer.clearLayers();
    if (!showGeofenceLayer) return;

    if (selectedInstallerId && selectedInstaller && showTechniciansLayer) {
      if (
        selectedInstaller.isLocationValid &&
        typeof selectedInstaller.latitude === 'number' &&
        typeof selectedInstaller.longitude === 'number' &&
        typeof selectedInstaller.accuracy === 'number' &&
        selectedInstaller.accuracy > 0 &&
        selectedInstaller.accuracy <= 1000
      ) {
        const displayMeta = getInstallerDisplayMeta(selectedInstaller.displayStateKey);
        L.circle([selectedInstaller.latitude, selectedInstaller.longitude], {
          radius: Math.max(15, selectedInstaller.accuracy),
          color: displayMeta.color,
          fillColor: displayMeta.color,
          fillOpacity: 0.12,
          weight: 1.5,
          dashArray: '4 4'
        }).addTo(geofenceLayer);
      }
      return;
    }

    if (!selectedInstallerId && selectedTicket && showWoLayer) {
      const entry = mappedEntries.find(e => e.ticket.id === selectedTicket.id);
      if (!entry) return;
      const { ticket, pos } = entry;
      const reg = getTicketRegisteredCoordinates(ticket);
      if (
        reg &&
        ticket.houseLocation &&
        isValidCoordinatePair(ticket.houseLocation.latitude, ticket.houseLocation.longitude)
      ) {
        L.polyline(
          [
            [reg.latitude, reg.longitude],
            [ticket.houseLocation.latitude, ticket.houseLocation.longitude]
          ],
          {
            color: '#10B981',
            weight: 2.5,
            dashArray: '4 4'
          }
        ).addTo(geofenceLayer);

        const regIcon = L.divIcon({
          className: 'mj-reg-pin',
          html: `<div style="width:14px;height:14px;border-radius:9999px;background:#7135B5;border:2.5px solid #F5EEFF;box-shadow:0 2px 6px rgba(22,13,41,0.45);"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7]
        });
        L.marker([reg.latitude, reg.longitude], { icon: regIcon })
          .bindTooltip('Titik Order Terdaftar', { direction: 'top', offset: [0, -8] })
          .addTo(geofenceLayer);
      }

      // 50m SOP Geofence Circle
      L.circle([pos.latitude, pos.longitude], {
        radius: 50,
        color: '#A380FE',
        fillColor: '#7135B5',
        fillOpacity: 0.14,
        weight: 1.5,
        dashArray: '4 4'
      }).addTo(geofenceLayer);
    }
  }, [
    showGeofenceLayer,
    showWoLayer,
    showTechniciansLayer,
    selectedInstallerId,
    selectedInstaller,
    selectedTicket,
    mappedEntries
  ]);

  // 6. Auto-fit bounds ONCE when initial coordinates load or after explicit filter reset
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || hasAutoFittedRef.current) return;
    const allPoints: Array<[number, number]> = [];
    if (showWoLayer) {
      mappedEntries.forEach(e => allPoints.push([e.pos.latitude, e.pos.longitude]));
    }
    if (showTechniciansLayer) {
      plottableInstallers.forEach(t => {
        if (typeof t.latitude === 'number' && typeof t.longitude === 'number') {
          allPoints.push([t.latitude, t.longitude]);
        }
      });
    }
    if (allPoints.length > 0) {
      const bounds = L.latLngBounds(allPoints);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
        hasAutoFittedRef.current = true;
      }
    }
  }, [showWoLayer, showTechniciansLayer, mappedEntries, plottableInstallers]);

  const handleRecenterBounds = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const allPoints: Array<[number, number]> = [];
    if (showWoLayer) {
      mappedEntries.forEach(e => allPoints.push([e.pos.latitude, e.pos.longitude]));
    }
    if (showTechniciansLayer) {
      plottableInstallers.forEach(t => {
        if (typeof t.latitude === 'number' && typeof t.longitude === 'number') {
          allPoints.push([t.latitude, t.longitude]);
        }
      });
    }
    if (allPoints.length === 0) {
      toast.info('Belum ada pin WO maupun posisi GPS Teknisi pada filter saat ini.', 'Monitoring Maps');
      return;
    }
    const bounds = L.latLngBounds(allPoints);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: true });
    }
  }, [mappedEntries, plottableInstallers, showWoLayer, showTechniciansLayer, toast]);

  const handlePanToCluster = (lat: number, lng: number) => {
    mapInstanceRef.current?.setView([lat, lng], 15, { animate: true });
  };

  const handlePanToTicket = (t: Ticket) => {
    setSelectedInstallerId(null);
    setSelectedTicketId(t.id);
    const pos = getTicketMapPosition(t);
    if (pos) {
      mapInstanceRef.current?.setView([pos.latitude, pos.longitude], 16, { animate: true });
    }
  };

  const handlePanToInstaller = (tech: InstallerLiveLocationView) => {
    setSelectedInstallerId(tech.installerId);
    if (typeof tech.latitude === 'number' && typeof tech.longitude === 'number' && tech.hasValidCoordinates) {
      mapInstanceRef.current?.setView([tech.latitude, tech.longitude], 16, { animate: true });
    } else {
      toast.info(
        `${tech.installerName} belum memiliki koordinat GPS valid (${tech.locationStatus}).`,
        'Live Technician Tracking'
      );
    }
  };

  const handleSyncLive = async () => {
    setIsSyncingMap(true);
    try {
      await Promise.all([
        refreshActiveTickets({ userInitiated: true }),
        fetchLiveInstallers({ force: true })
      ]);
      toast.success('Data peta, Live GPS Teknisi & Work Order diperbarui dari server.', 'Sinkronisasi Peta');
    } catch {
      toast.error('Gagal memuat data terbaru dari server.', 'Sinkronisasi Gagal');
    } finally {
      setIsSyncingMap(false);
    }
  };

  const appliedFilters: MonitoringMapsFilterValues = useMemo(
    () => ({
      vendorFilter,
      areaFilter,
      leaderFilter,
      techFilter,
      techOnlineFilter,
      gpsStatusFilter,
      statusFilter,
      checkInFilter,
      dateFilter,
      showAllDates,
      showTechniciansLayer,
      showWoLayer,
      showOpticalLayer,
      showGeofenceLayer,
      mapStyle
    }),
    [
      vendorFilter,
      areaFilter,
      leaderFilter,
      techFilter,
      techOnlineFilter,
      gpsStatusFilter,
      statusFilter,
      checkInFilter,
      dateFilter,
      showAllDates,
      showTechniciansLayer,
      showWoLayer,
      showOpticalLayer,
      showGeofenceLayer,
      mapStyle
    ]
  );

  const handleApplyFilters = useCallback(
    (next: MonitoringMapsFilterValues) => {
      // RBAC lock: Leader scope fields can never be broadened from UI
      if (!isLeaderMode) {
        setVendorFilter(next.vendorFilter);
        setAreaFilter(next.areaFilter);
        setLeaderFilter(next.leaderFilter);
      }
      setTechFilter(next.techFilter);
      setTechOnlineFilter(next.techOnlineFilter);
      setGpsStatusFilter(next.gpsStatusFilter);
      setStatusFilter(next.statusFilter);
      setCheckInFilter(next.checkInFilter);
      setDateFilter(next.dateFilter);
      setShowAllDates(next.showAllDates);
      setShowTechniciansLayer(next.showTechniciansLayer);
      setShowWoLayer(next.showWoLayer);
      setShowOpticalLayer(next.showOpticalLayer);
      setShowGeofenceLayer(next.showGeofenceLayer);
      setMapStyle(next.mapStyle);
      hasAutoFittedRef.current = false;
    },
    [isLeaderMode]
  );

  const handleRemoveSummaryFilter = useCallback(
    (id: string) => {
      switch (id) {
        case 'vendorFilter':
          if (!isLeaderMode) setVendorFilter('ALL');
          break;
        case 'areaFilter':
          if (!isLeaderMode) setAreaFilter('ALL');
          break;
        case 'leaderFilter':
          if (!isLeaderMode) setLeaderFilter('ALL');
          break;
        case 'techFilter':
          setTechFilter('ALL');
          break;
        case 'techOnlineFilter':
          setTechOnlineFilter('ALL');
          break;
        case 'gpsStatusFilter':
          setGpsStatusFilter('ALL');
          break;
        case 'statusFilter':
          setStatusFilter('ALL');
          break;
        case 'checkInFilter':
          setCheckInFilter('ALL');
          break;
        case 'dateRange':
          setDateFilter(todayWIB);
          setShowAllDates(false);
          break;
        case 'showTechniciansLayer':
          setShowTechniciansLayer(true);
          break;
        case 'showWoLayer':
          setShowWoLayer(true);
          break;
        case 'showOpticalLayer':
          setShowOpticalLayer(true);
          break;
        case 'showGeofenceLayer':
          setShowGeofenceLayer(true);
          break;
        default:
          break;
      }
      hasAutoFittedRef.current = false;
    },
    [isLeaderMode, todayWIB]
  );

  const handleResetFilters = useCallback(() => {
    const defaults = createDefaultMonitoringFilters(todayWIB);
    handleApplyFilters(defaults);
    setSearchQuery('');
  }, [todayWIB, handleApplyFilters]);

  // Lookup Leader / Installer user objects for WhatsApp contact action
  const findContactPhone = (ticket: Ticket | null, kind: 'leader' | 'installer'): string => {
    if (!ticket) return '';
    if (kind === 'leader') {
      if (ticket.leaderContact) return ticket.leaderContact;
      if (ticket.corlapContact) return ticket.corlapContact;
      const leaderObj = users.find(
        u =>
          u.role === 'leader' &&
          ((ticket.leaderId && u.id === ticket.leaderId) ||
            (ticket.leaderName && isScopeTextMatch(u.name, ticket.leaderName)) ||
            (ticket.contactorName && isScopeTextMatch(u.contractor, ticket.contactorName)))
      );
      return leaderObj?.phone || '';
    }
    if (ticket.installerContact) return ticket.installerContact;
    const instObj = users.find(
      u =>
        u.role === 'installer' &&
        ((ticket.installerId && u.id === ticket.installerId) ||
          (ticket.installerName && isScopeTextMatch(u.name, ticket.installerName)))
    );
    return instObj?.phone || '';
  };

  const handleOpenWhatsAppContact = (ticket: Ticket, kind: 'leader' | 'installer') => {
    const phone = findContactPhone(ticket, kind);
    const label = kind === 'leader' ? 'Team Leader / Korlap' : 'Teknisi';
    if (!phone) {
      toast.warning(`Nomor WhatsApp ${label} untuk WO ${ticket.woNumber} belum tercatat.`, 'Kontak Tidak Tersedia');
      return;
    }
    const greeting =
      kind === 'leader'
        ? `Halo Korlap, mohon koordinasi tindak lanjut untuk WO ${ticket.woNumber} (${ticket.customerName}).`
        : `Halo ${ticket.installerName || 'Teknisi'}, mohon update progres lapangan untuk WO ${ticket.woNumber} (${ticket.customerName}).`;
    const waRes = buildWhatsAppClickToChatUrl(phone, greeting);
    if (waRes.url) {
      const link = document.createElement('a');
      link.href = waRes.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else {
      toast.warning(waRes.error || `Format nomor telepon ${label} tidak valid (${phone}).`, 'Kontak');
    }
  };

  const handleNavigateRoute = (ticket: Ticket) => {
    const pos = getTicketMapPosition(ticket);
    if (pos) {
      openCoordinatesInGoogleMaps(pos.latitude, pos.longitude);
      return;
    }
    openCustomerAddressInGoogleMaps(ticket, () => {
      toast.warning('Alamat & koordinat GPS pelanggan belum tersedia.', 'Google Maps');
    });
  };

  // Dual GPS Verification Metrics for Selected Ticket
  const selectedVerification = useMemo(() => {
    if (!selectedTicket) return null;
    const regCoords = getTicketRegisteredCoordinates(selectedTicket);
    const houseLoc = selectedTicket.houseLocation;
    const hasHouseCoords = Boolean(
      houseLoc && isValidCoordinatePair(houseLoc.latitude, houseLoc.longitude)
    );
    const housePhotoUrl = getHousePhotoUrl(selectedTicket);
    const deltaMeters =
      regCoords && hasHouseCoords && houseLoc
        ? calculateHaversineDistanceMeters(
            regCoords.latitude,
            regCoords.longitude,
            houseLoc.latitude,
            houseLoc.longitude
          )
        : null;
    const isSopMatch = deltaMeters !== null ? deltaMeters <= 50 : null;
    const bucket = classifyWoMapStatus(selectedTicket);
    return {
      regCoords,
      houseLoc,
      hasHouseCoords,
      housePhotoUrl,
      deltaMeters,
      isSopMatch,
      bucket,
      meta: STATUS_META[bucket]
    };
  }, [selectedTicket]);

  // Helper Card Renderer for Selected Technician Live Telemetry
  const renderSelectedInstallerCard = () => {
    if (!selectedInstaller) return null;
    const displayMeta = getInstallerDisplayMeta(selectedInstaller.displayStateKey);
    const isOnline = selectedInstaller.onlineStatus === 'Online';
    const assignedToday = roleBaseTickets.filter(
      t =>
        (selectedInstaller.installerId && t.installerId === selectedInstaller.installerId) ||
        isScopeTextMatch(t.installerName, selectedInstaller.installerName)
    );
    const activeWo =
      assignedToday.find(t => !isTicketClosed(t)) || assignedToday[0] || null;
    const phone =
      selectedInstaller.phone ||
      users.find(u => u.id === selectedInstaller.installerId)?.phone ||
      '';

    return (
      <div className="mj-tactile-card border border-[#A380FE]/30 dark:border-[#7135B5]/55 p-4 space-y-4">
        {/* Header: clearly separate Session status vs GPS status */}
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span
                className={`px-2.5 py-1 rounded-lg border font-bold inline-flex items-center gap-1.5 ${
                  isOnline
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {isOnline ? (
                  <Wifi className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>Sesi: {selectedInstaller.onlineStatus}</span>
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1.5 ${displayMeta.bgCls} ${displayMeta.textCls} ${displayMeta.borderCls}`}
              >
                <span
                  className="w-2 h-2 rounded-[2px] shrink-0"
                  style={{ backgroundColor: displayMeta.color }}
                  aria-hidden="true"
                />
                <span>GPS: {displayMeta.shortLabel}</span>
              </span>
            </div>
            <p className="text-xs text-[var(--theme-text-muted)] dark:text-[#CABDE8]">
              {displayMeta.label}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedInstallerId(null)}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#F5EEFF] dark:bg-[#261942] border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-xs font-bold text-[#3D2464] dark:text-[#DAB9FF] hover:border-[#58149C] dark:hover:border-[#DAB9FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            Lihat WO
          </button>
        </div>

        {selectedInstaller.hasFutureTimestampSkew && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300/70 dark:border-amber-700/70 text-xs font-semibold text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>Jam perangkat terdeteksi mendahului waktu server — ditandai sebagai posisi lama.</span>
          </div>
        )}

        <div className="flex items-center gap-3">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center font-display font-extrabold text-sm text-[#F5EEFF] shrink-0 ${
              isOnline ? 'bg-gradient-to-br from-[#7135B5] to-[#511E8A] border border-[#DAB9FF]/35' : 'bg-slate-600'
            }`}
            aria-hidden="true"
          >
            {(selectedInstaller.installerName || 'TK').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-[15px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] truncate">
              {selectedInstaller.installerName}
            </h3>
            <div className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] truncate mt-0.5">
              @{selectedInstaller.username} · {selectedInstaller.contractor || 'Mitra'}
              {selectedInstaller.area ? ` (${selectedInstaller.area})` : ''}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[#A380FE]/25 dark:border-[#35105E] text-xs">
          <div>
            <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#CABDE8]/80">
              Update GPS Terakhir
            </div>
            <div className="font-mono font-bold text-[13px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] mt-1 tabular-nums">
              {selectedInstaller.lastLocationAt || selectedInstaller.recordedAt
                ? `${formatJakartaTimeOnly(
                    selectedInstaller.lastLocationAt || selectedInstaller.recordedAt || ''
                  )} WIB`
                : 'Belum Ada Sinyal'}
            </div>
            <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CABDE8] mt-0.5">
              {formatRelativeSecondsId(selectedInstaller.secondsSinceLocation)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#CABDE8]/80">
              Heartbeat Sesi
            </div>
            <div className="font-mono font-bold text-[13px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] mt-1 tabular-nums">
              {selectedInstaller.lastHeartbeatAt
                ? `${formatJakartaTimeOnly(selectedInstaller.lastHeartbeatAt)} WIB`
                : '-'}
            </div>
            <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CABDE8] mt-0.5">
              {formatRelativeSecondsId(selectedInstaller.secondsSinceHeartbeat)}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#A380FE]/25 dark:border-[#35105E] bg-white dark:bg-[#1E1135] p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-xs text-[var(--theme-text-muted)] dark:text-[#CABDE8]">
              Koordinat Perangkat Aktual
            </span>
            {typeof selectedInstaller.accuracy === 'number' && (
              <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                ±{Math.round(selectedInstaller.accuracy)}m
              </span>
            )}
          </div>
          <div className="font-mono font-bold text-[13px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] tabular-nums">
            {selectedInstaller.hasValidCoordinates &&
            typeof selectedInstaller.latitude === 'number' &&
            typeof selectedInstaller.longitude === 'number'
              ? formatCoordinates(selectedInstaller.latitude, selectedInstaller.longitude)
              : selectedInstaller.locationStatus === 'Permission Denied'
              ? 'Izin GPS ditolak oleh perangkat'
              : 'Menunggu koordinat GPS aktual dari perangkat teknisi'}
          </div>
          {typeof selectedInstaller.speed === 'number' && selectedInstaller.speed > 0 && (
            <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#CABDE8] tabular-nums">
              Kecepatan: {Math.round(selectedInstaller.speed * 3.6)} km/jam
            </div>
          )}
        </div>

        {activeWo && (
          <div className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[#A380FE]/25 dark:border-[#35105E] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#CABDE8]">
                WO Ditangani ({assignedToday.length} total)
              </div>
              <div className="font-mono text-xs font-bold text-[#58149C] dark:text-[#DAB9FF] truncate mt-0.5">
                #{activeWo.woNumber} · {activeWo.customerName}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectTicket(activeWo, 'overview')}
              className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#7135B5] border border-[#A380FE]/50 text-[#F5EEFF] text-[13px] font-bold shrink-0 cursor-pointer hover:bg-[#582294] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] transition-colors whitespace-nowrap"
            >
              Buka WO
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            disabled={!selectedInstaller.hasValidCoordinates}
            onClick={() => {
              if (
                typeof selectedInstaller.latitude === 'number' &&
                typeof selectedInstaller.longitude === 'number'
              ) {
                openCoordinatesInGoogleMaps(selectedInstaller.latitude, selectedInstaller.longitude);
              }
            }}
            className="mj-tactile-btn-secondary min-h-[44px] px-3 rounded-xl border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
          >
            <Navigation className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
            <span className="truncate">Google Maps</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!phone) {
                toast.warning(
                  `Nomor WhatsApp untuk ${selectedInstaller.installerName} belum tercatat.`,
                  'Kontak Tidak Tersedia'
                );
                return;
              }
              const waRes = buildWhatsAppClickToChatUrl(
                phone,
                `Halo ${selectedInstaller.installerName}, mohon konfirmasi posisi & progres pemasangan hari ini.`
              );
              if (waRes.url) {
                const link = document.createElement('a');
                link.href = waRes.url;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                document.body.appendChild(link);
                link.click();
                link.remove();
              } else {
                toast.warning(waRes.error || `Nomor telepon tidak valid (${phone}).`, 'Kontak');
              }
            }}
            className="mj-tactile-btn-secondary min-h-[44px] px-3 rounded-xl border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
          >
            <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="truncate">Hubungi</span>
          </button>
        </div>
      </div>
    );
  };

  // Helper Card Renderer for Selected WO Side Panel (reused in both Global & Leader modes)
  const renderSelectedDetailCard = () => {
    if (selectedInstaller) {
      return renderSelectedInstallerCard();
    }
    if (!selectedTicket || !selectedVerification) {
      return (
        <div className="mj-tactile-card p-6 text-center space-y-2.5 border border-[var(--theme-border)] dark:border-[#3b1d78]">
          <MapPin className="w-8 h-8 text-[var(--theme-primary)] dark:text-[#DAB9FF] mx-auto opacity-85" aria-hidden="true" />
          <div className="font-display font-bold text-sm text-[var(--theme-text-primary)] dark:text-white">
            Pilih Pin WO atau Teknisi di Peta
          </div>
          <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
            Klik salah satu pin pelanggan/FAT atau pin Teknisi Live pada peta untuk melihat telemetri lokasi & verifikasi Dual GPS.
          </p>
        </div>
      );
    }

    const { regCoords, houseLoc, hasHouseCoords, housePhotoUrl, deltaMeters, isSopMatch, meta } =
      selectedVerification;
    const houseSlotMeta = selectedTicket.technicalReport?.photoSlots?.find(
      s => s.slotKey === 'customer_house'
    );

    return (
      <div className="mj-tactile-card border border-[var(--theme-border)] dark:border-[#3b1d78] p-4 space-y-3.5">
        {/* Header Badges & WO Title */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-md bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-transparent text-[var(--theme-primary-deep)] dark:text-white font-mono text-[10px] font-extrabold uppercase tracking-wider">
                {selectedTicket.ticketCategory || 'FTTH SERVICE'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.bgCls} ${meta.textCls}`}
              >
                {meta.label}
              </span>
            </div>
            {selectedTicket.slotTime && (
              <span className="font-mono text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                {selectedTicket.slotTime}
              </span>
            )}
          </div>

          <h3 className="font-display font-extrabold text-base text-[var(--theme-text-primary)] dark:text-white leading-snug">
            #{selectedTicket.woNumber} — {selectedTicket.customerName || 'Pelanggan'}
          </h3>

          <div className="flex items-start gap-1.5 text-xs text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
            <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0 mt-0.5" aria-hidden="true" />
            <span className="leading-snug">
              {[
                selectedTicket.streetName || selectedTicket.address,
                selectedTicket.clusterName,
                selectedTicket.area
              ]
                .filter(Boolean)
                .join(', ') || 'Alamat belum tersedia'}
            </span>
          </div>
        </div>

        {/* Vendor, Area & Assigned Technician */}
        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105E] text-xs">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#cabde8]/70">
              Vendor Mitra
            </div>
            <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
              {selectedTicket.contactorName || selectedTicket.contractorName || '-'}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#cabde8]/70">
              Area / Leader
            </div>
            <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
              {selectedTicket.area || '-'}
              {selectedTicket.leaderName ? ` · ${selectedTicket.leaderName}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-[#1e1135] border border-[var(--theme-border)] dark:border-[#35105E]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-display font-extrabold text-xs flex items-center justify-center shrink-0">
              {(selectedTicket.installerName || 'NA').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white truncate">
                {selectedTicket.installerName || 'Belum Di-Assign Teknisi'}
              </div>
              <div className="font-mono text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8] truncate">
                Status: {selectedTicket.statusWOInstaller || 'Unassigned'}
                {selectedTicket.checkInAt
                  ? ` · Check-In ${formatJakartaTimeOnly(selectedTicket.checkInAt)} WIB`
                  : ''}
              </div>
            </div>
          </div>
          {selectedTicket.fatCode && (
            <span className="px-2 py-1 rounded-md bg-[var(--theme-secondary-soft)] dark:bg-[#261942] border border-[var(--theme-primary-border)] dark:border-transparent font-mono text-[10px] font-bold text-[#7135B5] dark:text-[#dab9ff] shrink-0">
              FAT {selectedTicket.fatCode}
            </span>
          )}
        </div>

        {/* DUAL GPS VERIFICATION */}
        <div className="rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#160d29] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-text-primary)] dark:text-white">
              <Satellite className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" aria-hidden="true" />
              <span>Dual GPS Verification</span>
            </div>
            {deltaMeters !== null ? (
              <span
                className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-extrabold ${
                  isSopMatch
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                }`}
              >
                {isSopMatch ? `MATCH (${formatDistanceMetersLabel(deltaMeters)})` : `DEVIASI (${formatDistanceMetersLabel(deltaMeters)})`}
              </span>
            ) : hasHouseCoords ? (
              <span className="px-2 py-0.5 rounded-md font-mono text-[10px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950/70 dark:text-purple-300">
                CHECK-IN LOCKED
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md font-mono text-[10px] font-bold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                MENUNGGU CHECK-IN
              </span>
            )}
          </div>

          <div className="space-y-1.5 text-[11px]">
            <div className="p-2 rounded-lg bg-white dark:bg-[#1e1135] border border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80">
                Titik Rumah Terdaftar (Order)
              </div>
              <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
                {regCoords
                  ? formatCoordinates(regCoords.latitude, regCoords.longitude)
                  : 'Koordinat order belum terdata'}
              </div>
            </div>

            <div className="p-2 rounded-lg bg-white dark:bg-[#1e1135] border border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#cabde8]/80">
                  Lokasi Check-In Geotag (Teknisi)
                </span>
                {typeof houseLoc?.accuracyMeters === 'number' && (
                  <span className="font-mono text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
                    ±{Math.round(houseLoc.accuracyMeters)}m Acc
                  </span>
                )}
              </div>
              <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
                {hasHouseCoords && houseLoc
                  ? formatCoordinates(houseLoc.latitude, houseLoc.longitude)
                  : 'Belum ada check-in foto rumah GPS'}
              </div>
            </div>
          </div>

          {deltaMeters !== null && (
            <div className="space-y-1 pt-0.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                  Delta Deviasi: <strong>{formatDistanceMetersLabel(deltaMeters)}</strong>
                </span>
                <span
                  className={`font-bold ${
                    isSopMatch ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {isSopMatch ? 'Dalam Toleransi SOP (< 50m)' : 'Di Luar Radius 50m'}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${isSopMatch ? 'bg-emerald-500' : 'bg-amber-500'}`}
                  style={{ width: `${Math.min(100, Math.max(12, isSopMatch ? 100 - deltaMeters : 100))}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* HOUSE CHECK-IN PHOTO PREVIEW */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="font-extrabold uppercase tracking-wider text-[var(--theme-text-primary)] dark:text-white flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" aria-hidden="true" />
              <span>Foto Bukti Check-In Lapangan</span>
            </span>
            {housePhotoUrl && (
              <button
                type="button"
                onClick={() =>
                  setLightboxImage({
                    url: getSafePreviewUrl(housePhotoUrl),
                    title: `Foto Rumah Check-In • #${selectedTicket.woNumber}`
                  })
                }
                aria-label={`Lihat resolusi penuh foto rumah WO ${selectedTicket.woNumber}`}
                className="min-h-[44px] min-w-[44px] px-3 rounded-lg text-xs text-[#58149C] dark:text-[#DAB9FF] font-bold inline-flex items-center justify-center gap-1.5 hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
              >
                <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Full Res</span>
              </button>
            )}
          </div>

          {housePhotoUrl ? (
            <button
              type="button"
              onClick={() =>
                setLightboxImage({
                  url: getSafePreviewUrl(housePhotoUrl),
                  title: `Foto Rumah Check-In • #${selectedTicket.woNumber}`
                })
              }
              aria-label={`Perbesar pratinjau foto rumah check-in WO ${selectedTicket.woNumber}`}
              className="relative block w-full text-left h-36 rounded-xl overflow-hidden border border-[#7135B5]/70 dark:border-[#A380FE]/70 bg-slate-900 cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <img
                src={getSafePreviewUrl(housePhotoUrl)}
                alt={`Foto Rumah ${selectedTicket.woNumber}`}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-2.5 text-white flex items-end justify-between gap-2 text-[10px]">
                <div className="font-mono">
                  <div className="font-bold text-emerald-300">
                    {houseLoc?.capturedAt
                      ? `${formatJakartaTimeOnly(houseLoc.capturedAt)} WIB`
                      : houseSlotMeta?.capturedAt || 'Terunggah'}
                  </div>
                  {(houseLoc?.fieldNotes || houseSlotMeta?.fieldNotes) && (
                    <div className="text-white/90 truncate max-w-[200px]">
                      {houseLoc?.fieldNotes || houseSlotMeta?.fieldNotes}
                    </div>
                  )}
                </div>
                <span className="px-1.5 py-0.5 rounded bg-black/70 border border-white/20 font-mono text-[9px] font-bold shrink-0">
                  {houseSlotMeta?.captureMethod === 'gallery' ? 'GALERI' : 'LIVE GEOTAG'}
                </span>
              </div>
            </button>
          ) : (
            <div className="h-24 rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#4b386b] bg-[var(--theme-bg)] dark:bg-[#160d29] flex flex-col items-center justify-center p-3 text-center gap-1 text-[11px] text-[var(--theme-text-muted)] dark:text-[#cabde8]">
              <Camera className="w-4 h-4 opacity-70" />
              <span>Teknisi belum mengambil foto rumah check-in GPS</span>
            </div>
          )}
        </div>

        {/* WIRED ACTION BUTTONS */}
        <div className="space-y-3 pt-1">
          {isLeaderMode ? (
            <button
              type="button"
              onClick={() => {
                if (onNavigate) {
                  onNavigate(selectedTicket.installerName ? 'reassign_wo' : 'wo_assignment');
                } else {
                  onSelectTicket(selectedTicket, 'overview');
                }
              }}
              className="mj-tactile-btn-primary w-full min-h-[44px] px-4 rounded-xl text-[13px] sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <ArrowRightLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {selectedTicket.installerName ? 'Reassign / Kelola Penugasan' : 'Assign Teknisi Sekarang'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSelectTicket(selectedTicket, 'overview')}
              className="mj-tactile-btn-primary w-full min-h-[44px] px-4 rounded-xl text-[13px] sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Buka Detail WO Lengkap</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleNavigateRoute(selectedTicket)}
              className="mj-tactile-btn-secondary min-h-[44px] px-3 rounded-xl border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <Navigation className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
              <span className="truncate">{isLeaderMode ? 'Pandu Rute' : 'Lacak Rute'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isLeaderMode) {
                  handleOpenWhatsAppContact(selectedTicket, 'installer');
                } else {
                  handleOpenWhatsAppContact(selectedTicket, 'leader');
                }
              }}
              className="mj-tactile-btn-secondary min-h-[44px] px-3 rounded-xl border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{isLeaderMode ? 'Hubungi Teknisi' : 'Hubungi TL'}</span>
            </button>
          </div>

          {isLeaderMode && (
            <button
              type="button"
              onClick={() => onSelectTicket(selectedTicket, 'overview')}
              className="w-full min-h-[44px] text-xs font-bold text-[#58149C] dark:text-[#DAB9FF] hover:underline flex items-center justify-center gap-1.5 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <span>Buka Detail 17-Section WO</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-8">
      {/* ================================================================= */}
      {/* PRIMARY TOP CONTROLS: SEARCH BAR -> CATEGORY TABS                 */}
      {/* ================================================================= */}
      <section
        aria-label="Pencarian dan kategori tampilan peta"
        className="mj-tactile-card backdrop-blur-xl bg-[#F5EEFF]/90 dark:bg-[#160D29]/90 border border-[#A380FE]/35 dark:border-[#7135B5]/60 p-3 sm:p-4 space-y-2.5 shadow-[0_10px_28px_rgba(22,13,41,0.14)] dark:shadow-[0_12px_32px_rgba(11,5,24,0.45)]"
      >
        {/* 1. Search Bar (topmost component) */}
        <div className="relative w-full">
          <Search
            className="w-[18px] h-[18px] text-[var(--theme-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="mj-maps-search" className="sr-only">
            Cari Work Order, pelanggan, teknisi, atau FAT
          </label>
          <input
            id="mj-maps-search"
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Cari WO#, Pelanggan, Teknisi, FAT..."
            className="w-full min-h-[44px] pl-10 pr-12 py-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] sm:text-sm text-[var(--theme-text-primary)] dark:text-[#F5EEFF] placeholder:text-[var(--theme-text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#58149C] dark:focus-visible:ring-[#DAB9FF] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus kata kunci pencarian"
              className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[var(--theme-text-muted)] hover:text-[#7135B5] dark:hover:text-[#DAB9FF] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* 2. Category Tabs: Semua / Teknisi / WO (single non-duplicated instance) */}
        <div
          role="group"
          aria-label="Filter tampilan pin pada peta"
          className="w-full sm:w-auto max-w-full min-w-0 inline-flex items-center gap-1 bg-white/90 dark:bg-[#22123F] p-1 rounded-xl border border-[#A380FE]/30 dark:border-[#7135B5]/50 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            aria-pressed={showTechniciansLayer && showWoLayer}
            onClick={() => {
              setShowTechniciansLayer(true);
              setShowWoLayer(true);
            }}
            className={`flex-1 sm:flex-none min-h-[44px] min-w-[44px] px-3.5 rounded-lg text-[13px] font-bold cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
              showTechniciansLayer && showWoLayer
                ? 'bg-[#7135B5] text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                : 'text-[var(--theme-text-secondary)] dark:text-[#DAB9FF]/85 hover:bg-[#A380FE]/15'
            }`}
          >
            Semua
          </button>
          <button
            type="button"
            aria-pressed={showTechniciansLayer && !showWoLayer}
            onClick={() => {
              setShowTechniciansLayer(true);
              setShowWoLayer(false);
            }}
            className={`flex-1 sm:flex-none min-h-[44px] min-w-[44px] px-3.5 rounded-lg text-[13px] font-bold cursor-pointer transition-colors whitespace-nowrap tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
              showTechniciansLayer && !showWoLayer
                ? 'bg-[#7135B5] text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                : 'text-[var(--theme-text-secondary)] dark:text-[#DAB9FF]/85 hover:bg-[#A380FE]/15'
            }`}
          >
            Teknisi ({plottableInstallers.length})
          </button>
          <button
            type="button"
            aria-pressed={!showTechniciansLayer && showWoLayer}
            onClick={() => {
              setShowTechniciansLayer(false);
              setShowWoLayer(true);
            }}
            className={`flex-1 sm:flex-none min-h-[44px] min-w-[44px] px-3.5 rounded-lg text-[13px] font-bold cursor-pointer transition-colors whitespace-nowrap tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
              !showTechniciansLayer && showWoLayer
                ? 'bg-[#7135B5] text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                : 'text-[var(--theme-text-secondary)] dark:text-[#DAB9FF]/85 hover:bg-[#A380FE]/15'
            }`}
          >
            WO ({mappedEntries.length})
          </button>
        </div>

        {/* Active Filter Summary Chips (renders null when no extra filters are active) */}
        <MonitoringMapsActiveFilterBar
          appliedFilters={appliedFilters}
          onRemoveSummaryItem={handleRemoveSummaryFilter}
          onResetAll={handleResetFilters}
          statusMeta={STATUS_META}
          isLeaderMode={isLeaderMode}
          todayWIB={todayWIB}
          formatDateDisplay={formatAppointmentDateDisplay}
        />
      </section>

      {/* ================================================================= */}
      {/* 3. MAIN GIS VIEWPORT + DETAIL DRAWER                              */}
      {/* ================================================================= */}
      <div className={`grid grid-cols-1 ${isCompactUI ? '' : 'lg:grid-cols-12'} gap-4 items-start`}>
        {/* LEFT: INTERACTIVE LEAFLET MAP */}
        <div className={`${isCompactUI ? '' : 'lg:col-span-8'} space-y-3 min-w-0`}>
          <div className="rounded-2xl overflow-hidden border border-[#A380FE]/40 dark:border-[#7135B5]/65 bg-[var(--theme-bg-secondary)] dark:bg-[#0B1222] shadow-[0_14px_34px_rgba(22,13,41,0.34)]">
            {/* Interactive Leaflet Canvas */}
            <div className="relative isolate z-0">
              <div
                ref={mapContainerRef}
                className={`w-full ${isCompactUI ? 'h-[420px] sm:h-[460px]' : 'h-[520px] lg:h-[640px]'} z-0`}
              />

              {/* Top-Right Floating Glass Icon-Only Controls: Peta Jalan · FAT Layer · Filter */}
              <div
                role="toolbar"
                aria-label="Kontrol tampilan dan filter peta"
                className="absolute top-3 right-3 z-[450] flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#F5EEFF]/82 dark:bg-[#160D29]/82 backdrop-blur-xl border border-[#A380FE]/45 dark:border-[#7135B5]/65 shadow-[0_10px_28px_rgba(22,13,41,0.3),inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[0_12px_30px_rgba(11,5,24,0.58),inset_0_1px_0_rgba(218,185,255,0.22)]"
              >
                <button
                  type="button"
                  aria-pressed={mapStyle === 'satellite'}
                  aria-label={
                    mapStyle === 'satellite'
                      ? 'Mode Satelit aktif. Ganti ke Peta Jalan'
                      : 'Mode Peta Jalan aktif. Ganti ke Citra Satelit'
                  }
                  onClick={() => setMapStyle(prev => (prev === 'street' ? 'satellite' : 'street'))}
                  title={
                    mapStyle === 'satellite'
                      ? 'Peta Satelit (klik untuk Peta Jalan)'
                      : 'Peta Jalan (klik untuk Satelit)'
                  }
                  className={`w-11 h-11 min-w-[44px] min-h-[44px] p-0 rounded-xl border inline-flex items-center justify-center shrink-0 cursor-pointer transition-[background,border-color,color,transform,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
                    mapStyle === 'satellite'
                      ? 'bg-gradient-to-b from-[#884BD0]/95 via-[#7135B5]/95 to-[#511E8A]/95 backdrop-blur-md border-[#DAB9FF]/70 text-[#F5EEFF] shadow-[inset_0_1px_0_rgba(218,185,255,0.52),0_3px_0_#2D1052,0_6px_16px_rgba(22,13,41,0.38)] hover:from-[#9559DC] hover:to-[#5C249C] active:translate-y-[2px]'
                      : 'bg-white/90 dark:bg-[#22123F]/90 backdrop-blur-md border-[#7135B5]/55 dark:border-[#A380FE]/60 text-[#3D2464] dark:text-[#DAB9FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2.5px_0_rgba(113,53,181,0.28),0_4px_12px_rgba(22,13,41,0.18)] dark:shadow-[inset_0_1px_0_rgba(218,185,255,0.14),0_2.5px_0_#160D29,0_6px_14px_rgba(11,5,24,0.38)] hover:border-[#7135B5] dark:hover:border-[#DAB9FF] hover:text-[#58149C] dark:hover:text-white active:translate-y-[2px]'
                  }`}
                >
                  {mapStyle === 'satellite' ? (
                    <Satellite className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                  ) : (
                    <MapIcon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  aria-pressed={showOpticalLayer}
                  aria-label={showOpticalLayer ? 'Sembunyikan layer FAT' : 'Tampilkan layer FAT'}
                  onClick={() => setShowOpticalLayer(v => !v)}
                  title="Tampilkan / Sembunyikan Garis & Node FAT"
                  className={`w-11 h-11 min-w-[44px] min-h-[44px] p-0 rounded-xl border inline-flex items-center justify-center shrink-0 cursor-pointer transition-[background,border-color,color,transform,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
                    showOpticalLayer
                      ? 'bg-gradient-to-b from-[#884BD0]/95 via-[#7135B5]/95 to-[#511E8A]/95 backdrop-blur-md border-[#DAB9FF]/70 text-[#F5EEFF] shadow-[inset_0_1px_0_rgba(218,185,255,0.52),0_3px_0_#2D1052,0_6px_16px_rgba(22,13,41,0.38)] hover:from-[#9559DC] hover:to-[#5C249C] active:translate-y-[2px]'
                      : 'bg-white/90 dark:bg-[#22123F]/90 backdrop-blur-md border-[#7135B5]/55 dark:border-[#A380FE]/60 text-[#3D2464] dark:text-[#DAB9FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2.5px_0_rgba(113,53,181,0.28),0_4px_12px_rgba(22,13,41,0.18)] dark:shadow-[inset_0_1px_0_rgba(218,185,255,0.14),0_2.5px_0_#160D29,0_6px_14px_rgba(11,5,24,0.38)] hover:border-[#7135B5] dark:hover:border-[#DAB9FF] hover:text-[#58149C] dark:hover:text-white active:translate-y-[2px]'
                  }`}
                >
                  <Radio className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                </button>

                <MonitoringMapsFilterMenu
                  appliedFilters={appliedFilters}
                  onApply={handleApplyFilters}
                  onReset={handleResetFilters}
                  onRemoveSummaryItem={handleRemoveSummaryFilter}
                  filterOptions={filterOptions}
                  statusMeta={STATUS_META}
                  isLeaderMode={isLeaderMode}
                  isCompactUI={isCompactUI}
                  todayWIB={todayWIB}
                  formatDateDisplay={formatAppointmentDateDisplay}
                  hideInlineSummary
                  iconOnly
                />
              </div>

              {/* Stacked Empty / Offline Map Notices (never collide with top-right floating controls) */}
              {(((layerMode === 'ALL' && mappedEntries.length === 0 && plottableInstallers.length === 0) ||
                (layerMode === 'WO' && mappedEntries.length === 0) ||
                (layerMode === 'TECHNICIANS' && plottableInstallers.length === 0) ||
                layerMode === 'NONE') ||
                tileOfflineWarning) && (
                <div className="absolute top-[76px] inset-x-3 sm:top-3 sm:left-3 sm:right-[192px] z-[450] pointer-events-none flex flex-col items-center sm:items-start gap-2">
                  {((layerMode === 'ALL' && mappedEntries.length === 0 && plottableInstallers.length === 0) ||
                    (layerMode === 'WO' && mappedEntries.length === 0) ||
                    (layerMode === 'TECHNICIANS' && plottableInstallers.length === 0) ||
                    layerMode === 'NONE') && (
                    <div className="px-3.5 py-2 rounded-xl bg-white/95 dark:bg-[#160D29]/95 backdrop-blur-md text-[var(--theme-text-primary)] dark:text-[#F5EEFF] text-xs font-semibold shadow-lg border border-[#A380FE]/35 flex items-center gap-2 max-w-full">
                      <MapPin className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" aria-hidden="true" />
                      <span className="leading-snug">
                        {layerMode === 'NONE'
                          ? 'Semua layer pin disembunyikan. Aktifkan melalui menu Filter.'
                          : layerMode === 'TECHNICIANS'
                          ? 'Belum ada teknisi dengan koordinat GPS perangkat aktif pada filter ini.'
                          : visibleTickets.length === 0
                          ? 'Tidak ada Work Order yang cocok dengan filter aktif.'
                          : `${visibleTickets.length} Work Order aktif belum memiliki koordinat GPS (menunggu Check-In Foto Rumah teknisi).`}
                      </span>
                    </div>
                  )}

                  {tileOfflineWarning && (
                    <div className="px-3 py-1.5 rounded-lg bg-white/95 dark:bg-[#160D29]/92 backdrop-blur-md text-amber-800 dark:text-amber-300 font-mono text-[11px] font-semibold border border-amber-300/60 dark:border-amber-700/60 shadow-md">
                      Layer tile sedang memuat / offline — pin GPS tetap aktif
                    </div>
                  )}
                </div>
              )}

              {/* Bottom-Right Floating Map Zoom & Recenter (44x44px touch targets) */}
              <div className="absolute bottom-3 right-3 z-[450] flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => mapInstanceRef.current?.zoomIn()}
                  aria-label="Zoom In"
                  className="btn-3d-icon w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl backdrop-blur-md border-[#7135B5]/70 dark:border-[#A380FE]/70 shadow-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
                >
                  <Plus className="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => mapInstanceRef.current?.zoomOut()}
                  aria-label="Zoom Out"
                  className="btn-3d-icon w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl backdrop-blur-md border-[#7135B5]/70 dark:border-[#A380FE]/70 shadow-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
                >
                  <Minus className="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleRecenterBounds}
                  aria-label="Pusatkan Semua Pin WO & Teknisi"
                  title="Pusatkan Semua Pin WO & Teknisi"
                  className="btn-3d-icon w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl backdrop-blur-md border-[#7135B5]/70 dark:border-[#A380FE]/70 !text-[var(--theme-primary-deep)] dark:!text-[#DAB9FF] shadow-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
                >
                  <Crosshair className="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
              </div>

              {/* Bottom-Left Collapsible Status Legend (accessible on desktop & mobile without obstructing map) */}
              <div className="absolute bottom-3 left-3 z-[450] flex flex-col items-start gap-2 max-w-[calc(100%-5.25rem)]">
                {showLegend && (
                  <div
                    id="mj-maps-legend"
                    role="region"
                    aria-label="Legenda status pin peta"
                    className="rounded-xl bg-white/96 dark:bg-[#160D29]/96 backdrop-blur-md border border-[#A380FE]/45 dark:border-[#7135B5]/70 p-3 shadow-xl w-[280px] sm:w-[320px] max-w-full"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">
                        Legenda Peta
                      </span>
                      <span className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#CABDE8]">
                        Lingkaran = WO · Kotak = GPS
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                      {Object.entries(STATUS_META).map(([key, item]) => (
                        <div key={key} className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.label}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 pt-2 border-t border-[#A380FE]/20 dark:border-[#35105E] grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-[3px] bg-emerald-500 ring-1 ring-emerald-300/60 shrink-0" aria-hidden="true" />
                        <span className="truncate">Online · Live</span>
                      </div>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-[3px] bg-amber-500 ring-1 ring-amber-300/60 shrink-0" aria-hidden="true" />
                        <span className="truncate">Online · Lama</span>
                      </div>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-[3px] bg-slate-500 ring-1 ring-slate-300/50 shrink-0" aria-hidden="true" />
                        <span className="truncate">Offline (Hist.)</span>
                      </div>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-[3px] bg-rose-600 ring-1 ring-rose-300/60 shrink-0" aria-hidden="true" />
                        <span className="truncate">GPS Mati/Ditolak</span>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  aria-expanded={showLegend}
                  aria-controls="mj-maps-legend"
                  onClick={() => setShowLegend(v => !v)}
                  className="btn-3d-lilac min-h-[44px] min-w-[44px] px-3.5 rounded-xl backdrop-blur-md border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
                >
                  <MapPin className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
                  <span>{showLegend ? 'Tutup Legenda' : 'Legenda'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Horizontal Live Technician Quick-Pick Strip (clean unboxed GPS telemetry summary) */}
          {evaluatedInstallers.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                <span className="font-bold flex items-center gap-1.5 text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">
                  <LocateFixed className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Live GPS Teknisi</span>
                  <span aria-hidden="true" className="opacity-45">·</span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {liveTechStats.online} Online
                  </span>
                  <span aria-hidden="true" className="opacity-45">·</span>
                  <span className="font-mono font-semibold text-[var(--theme-text-secondary)] dark:text-[#DAB9FF] tabular-nums">
                    {liveTechStats.fresh} Fresh
                  </span>
                </span>
                <span className="font-mono text-[11px] text-[var(--theme-text-muted)] dark:text-[#CABDE8]/85 tabular-nums">
                  {plottableInstallers.length}/{evaluatedInstallers.length} koordinat valid · Check-In Foto {kpiStats.withHouseCheckIn}/{kpiStats.total}
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {evaluatedInstallers.slice(0, 16).map(tech => {
                  const isActive = selectedInstaller?.installerId === tech.installerId;
                  const displayMeta = getInstallerDisplayMeta(tech.displayStateKey);
                  return (
                    <button
                      key={tech.installerId}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handlePanToInstaller(tech)}
                      className={`shrink-0 min-h-[48px] px-3.5 py-2 rounded-xl border text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
                        isActive
                          ? 'bg-[#7135B5] border-[#DAB9FF]/70 text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                          : 'bg-white dark:bg-[#1E1135] border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] hover:border-[#58149C] dark:hover:border-[#A380FE]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                          style={{ backgroundColor: displayMeta.color }}
                          aria-hidden="true"
                        />
                        <span className="text-[13px] font-bold truncate max-w-[140px]">
                          {tech.installerName}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] font-mono truncate max-w-[180px] mt-0.5 ${
                          isActive ? 'text-[#F5EEFF]/90' : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                        }`}
                      >
                        {displayMeta.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Horizontal Plotted WO Quick-Pick Strip */}
          {mappedEntries.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                Work Order Terpetakan ({mappedEntries.length})
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {mappedEntries.slice(0, 14).map(({ ticket, bucket }) => {
                  const isActive = !selectedInstallerId && selectedTicket?.id === ticket.id;
                  const meta = STATUS_META[bucket];
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handlePanToTicket(ticket)}
                      className={`shrink-0 min-h-[48px] px-3.5 py-2 rounded-xl border text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
                        isActive
                          ? 'bg-[#7135B5] border-[#DAB9FF]/70 text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                          : 'bg-white dark:bg-[#1E1135] border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] hover:border-[#58149C] dark:hover:border-[#A380FE]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: isActive ? '#F5EEFF' : meta.color }}
                          aria-hidden="true"
                        />
                        <span className="font-mono text-xs font-bold tabular-nums">{ticket.woNumber}</span>
                      </div>
                      <div
                        className={`text-[11px] truncate max-w-[150px] mt-0.5 ${
                          isActive ? 'text-[#F5EEFF]/90' : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                        }`}
                      >
                        {ticket.customerName}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: TACTICAL DETAIL DRAWER & TEAM ACTIVITY LOG */}
        <div className={`${isCompactUI ? '' : 'lg:col-span-4'} space-y-4 min-w-0`}>
          {renderSelectedDetailCard()}

          {/* Real Activity Timeline for Scoped Team / Selected Filter */}
          <div className="mj-tactile-card border border-[#A380FE]/30 dark:border-[#7135B5]/55 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] min-w-0">
                <Activity className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {isLeaderMode ? `Log Aktivitas ${leaderContractor || 'Tim'}` : 'Log Aktivitas Lapangan'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold shrink-0">
                Tersinkron
              </span>
            </div>

            {scopedRecentActivities.length === 0 ? (
              <p className="text-xs text-[var(--theme-text-muted)] dark:text-[#CABDE8] py-2">
                Belum ada log aktivitas lapangan terbaru pada scope ini.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {scopedRecentActivities.map(act => (
                  <div
                    key={act.id}
                    className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[#A380FE]/20 dark:border-[#35105E] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] truncate">
                        {act.performedBy || 'Sistem'} · {act.woNumber || ''}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--theme-text-muted)] shrink-0 tabular-nums">
                        {formatJakartaTimeOnly(act.timestamp)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-snug line-clamp-2">
                      {act.description}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SECONDARY CONTEXT, SYNC, CLUSTER & UNMAPPED WO CONTROLS           */}
      {/* ================================================================= */}
      {(() => {
        const rtMeta = getRealtimeConnectionBadgeMeta(realtimeState, realtimeTransport);
        const renderStatusIcon = () => {
          if (rtMeta.icon === 'wifi') return <Wifi className="w-4 h-4 shrink-0" aria-hidden="true" />;
          if (rtMeta.icon === 'reconnecting') {
            return <RefreshCw className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />;
          }
          if (rtMeta.icon === 'offline') {
            return <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />;
          }
          return <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />;
        };

        return (
          <header className="mj-tactile-card backdrop-blur-xl bg-[#F5EEFF]/90 dark:bg-[#160D29]/90 border border-[#A380FE]/30 dark:border-[#7135B5]/55 p-4 space-y-3">
            {/* Title / Operational Context + Sync & Leader Action */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h1 className="font-display font-extrabold text-[18px] sm:text-[20px] lg:text-[22px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] leading-tight tracking-tight">
                  Monitoring Maps
                </h1>
                {isLeaderMode ? (
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] flex items-start sm:items-center gap-1.5 leading-snug">
                    <Shield className="w-3.5 h-3.5 text-[#7135B5] dark:text-[#DAB9FF] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                    <span className="min-w-0">
                      Scope: <strong className="text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">{leaderContractor || 'Penugasan'}</strong>
                      {' · '}
                      <strong className="text-[#7135B5] dark:text-[#DAB9FF]">{leaderArea || 'Multi-Cluster'}</strong>
                      {' · '}
                      <span>Leader {currentUser.name}</span>
                    </span>
                  </p>
                ) : (
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-snug">
                    Pemantauan lokasi teknisi lapangan dan titik Work Order.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
                {/* Non-interactive Connection Status Indicator */}
                <span
                  role="status"
                  aria-live="polite"
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 select-none ${rtMeta.cls}`}
                >
                  {renderStatusIcon()}
                  <span>{rtMeta.label}</span>
                </span>

                {/* Single Sync Action */}
                <button
                  type="button"
                  onClick={handleSyncLive}
                  disabled={isSyncingMap}
                  aria-label="Sinkronkan ulang peta dan lokasi teknisi"
                  className="mj-tactile-btn-secondary min-h-[44px] min-w-[44px] px-3.5 rounded-xl border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[#3D2464] dark:text-[#DAB9FF] text-[13px] sm:text-sm font-bold inline-flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <RefreshCw className={`w-[18px] h-[18px] shrink-0 ${isSyncingMap ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span className="hidden sm:inline">Sync Live</span>
                </button>

                {isLeaderMode && (
                  <button
                    type="button"
                    onClick={() => onNavigate?.('wo_assignment')}
                    className="mj-tactile-btn-primary min-h-[44px] px-4 rounded-xl text-[13px] sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
                  >
                    <UserCheck className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                    <span>Disposisi</span>
                  </button>
                )}
              </div>
            </div>

            {/* Cluster Quick-Jump & Unmapped GPS Drawer Toggle */}
            {(clusterSummaries.length > 0 || unmappedTickets.length > 0) && (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-[#A380FE]/20 dark:border-[#7135B5]/35 text-xs">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full min-w-0 pb-0.5">
                  <span className="font-semibold text-[var(--theme-text-muted)] dark:text-[#CABDE8] shrink-0">
                    Cluster:
                  </span>
                  {clusterSummaries.map(c => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => handlePanToCluster(c.latSum / c.coordCount, c.lngSum / c.coordCount)}
                      className="shrink-0 min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#1E1135] border border-[#7135B5]/70 dark:border-[#A380FE]/70 hover:border-[#58149C] dark:hover:border-[#DAB9FF] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] transition-colors"
                    >
                      <span className="truncate max-w-[140px]">{c.name}</span>
                      <span className="font-mono text-[11px] font-bold text-[#7135B5] dark:text-[#DAB9FF] tabular-nums">
                        {c.count}
                      </span>
                    </button>
                  ))}
                </div>

                {unmappedTickets.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={showNoGpsDrawer}
                    aria-controls="mj-no-gps-drawer"
                    onClick={() => setShowNoGpsDrawer(v => !v)}
                    className="min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-700/70 dark:border-amber-500/70 text-amber-800 dark:text-amber-200 text-xs font-bold inline-flex items-center justify-center sm:justify-start gap-2 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] transition-colors"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">{unmappedTickets.length} WO tanpa GPS</span>
                  </button>
                )}
              </div>
            )}
          </header>
        );
      })()}

      {/* Collapsible List of WOs Without GPS Coordinates */}
      {showNoGpsDrawer && unmappedTickets.length > 0 && (
        <section
          id="mj-no-gps-drawer"
          aria-label="Daftar WO belum memiliki titik GPS"
          className="mj-tactile-card border border-amber-300 dark:border-amber-800 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="text-[14px] font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span className="truncate">Daftar WO Belum Memiliki Titik GPS ({unmappedTickets.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setShowNoGpsDrawer(false)}
              aria-label="Tutup daftar WO tanpa GPS"
              className="min-w-[44px] min-h-[44px] rounded-xl border border-amber-700/60 dark:border-amber-500/60 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 inline-flex items-center justify-center cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-snug">
            Pin akan otomatis muncul di peta setelah teknisi melakukan Check-In Foto Rumah GPS atau jika koordinat pelanggan tersedia.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
            {unmappedTickets.slice(0, 18).map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedInstallerId(null);
                  setSelectedTicketId(t.id);
                  setShowNoGpsDrawer(false);
                }}
                className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[#7135B5]/70 dark:border-[#A380FE]/70 hover:border-[#58149C] dark:hover:border-[#DAB9FF] text-left space-y-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#58149C] dark:text-[#DAB9FF] tabular-nums">
                    {t.woNumber}
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] truncate">
                    {t.statusWOInstaller}
                  </span>
                </div>
                <div className="text-[13px] font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] truncate">
                  {t.customerName}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] truncate">
                  {t.installerName || 'Belum Assigned'} · {t.clusterName || t.area || '-'}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* KPI SUMMARY SECTION (SEPARATED FROM TOOLBAR & GPS STATUS)         */}
      {/* ================================================================= */}
      {isLeaderMode ? (
        <section aria-label="Ringkasan KPI Area Leader" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            aria-pressed={statusFilter === 'ALL'}
            onClick={() => setStatusFilter('ALL')}
            aria-label={`${KPI_DEFINITIONS.total_today.shortLabel} Area: ${kpiStats.total} tiket`}
            className={`mj-tactile-card p-3.5 sm:p-4 text-left border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
              statusFilter === 'ALL'
                ? 'border-[#7135B5] dark:border-[#A380FE] ring-2 ring-[#7135B5]/20 dark:ring-[#A380FE]/25'
                : 'border-[#A380FE]/25 dark:border-[#7135B5]/45 hover:border-[#A380FE]/60'
            }`}
          >
            <div className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center justify-between gap-2">
              <span className="truncate">{KPI_DEFINITIONS.total_today.shortLabel} Area</span>
              <Layers className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
            </div>
            <div className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] mt-1.5 tabular-nums leading-none">
              {kpiStats.total} <span className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Tiket</span>
            </div>
            <div className="text-[11px] text-[#7135B5] dark:text-[#DAB9FF] font-semibold mt-2 truncate">
              {mappedEntries.length} terpetakan di GIS
            </div>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === 'assigned'}
            onClick={() => setStatusFilter(statusFilter === 'assigned' ? 'ALL' : 'assigned')}
            aria-label={`${KPI_DEFINITIONS.assigned.label}: ${kpiStats.assigned} tiket`}
            className={`mj-tactile-card p-3.5 sm:p-4 text-left border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
              statusFilter === 'assigned'
                ? 'border-[#7135B5] dark:border-[#A380FE] ring-2 ring-[#7135B5]/20 dark:ring-[#A380FE]/25'
                : 'border-[#A380FE]/25 dark:border-[#7135B5]/45 hover:border-[#A380FE]/60'
            }`}
          >
            <div className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center justify-between gap-2">
              <span className="truncate">{KPI_DEFINITIONS.assigned.label}</span>
              <UserCheck className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
            </div>
            <div className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] mt-1.5 tabular-nums leading-none">
              {kpiStats.assigned} <span className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Tiket</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mt-2 truncate">
              {kpiStats.total > 0 ? `${Math.round((kpiStats.assigned / kpiStats.total) * 100)}% terdistribusi` : '—'}
            </div>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === 'unassigned'}
            onClick={() => setStatusFilter(statusFilter === 'unassigned' ? 'ALL' : 'unassigned')}
            aria-label={`${KPI_DEFINITIONS.unassigned.label}: ${kpiStats.unassigned} tiket`}
            className={`mj-tactile-card p-3.5 sm:p-4 text-left border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
              statusFilter === 'unassigned'
                ? 'border-amber-500 ring-2 ring-amber-500/25'
                : kpiStats.unassigned > 0
                ? 'border-amber-300 dark:border-amber-700/75 bg-[#FFFDF7] dark:bg-amber-950/20'
                : 'border-[#A380FE]/25 dark:border-[#7135B5]/45 hover:border-[#A380FE]/60'
            }`}
          >
            <div className={`text-xs font-semibold flex items-center justify-between gap-2 ${kpiStats.unassigned > 0 ? 'text-amber-800 dark:text-amber-300' : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'}`}>
              <span className="truncate">{KPI_DEFINITIONS.unassigned.label}</span>
              {kpiStats.unassigned > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" aria-hidden="true" />
              ) : (
                <UserX className="w-4 h-4 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] shrink-0" aria-hidden="true" />
              )}
            </div>
            <div className={`font-display text-2xl font-extrabold mt-1.5 tabular-nums leading-none ${kpiStats.unassigned > 0 ? 'text-amber-800 dark:text-amber-300' : 'text-[var(--theme-text-primary)] dark:text-[#F5EEFF]'}`}>
              {kpiStats.unassigned} <span className="text-xs font-semibold">Tiket</span>
            </div>
            <div className={`text-[11px] font-semibold mt-2 truncate ${kpiStats.unassigned > 0 ? 'text-amber-800 dark:text-amber-200' : 'text-emerald-700 dark:text-emerald-300'}`}>
              {kpiStats.unassigned > 0 ? 'Perlu tindakan Leader' : 'Semua ter-assign'}
            </div>
          </button>

          <div className="mj-tactile-card p-3.5 sm:p-4 border border-[#A380FE]/25 dark:border-[#7135B5]/45">
            <div className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center justify-between gap-2">
              <span className="truncate">Teknisi Bertugas</span>
              <Activity className="w-4 h-4 text-[#7135B5] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
            </div>
            <div className="font-display text-2xl font-extrabold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] mt-1.5 tabular-nums leading-none">
              {kpiStats.activeTechCount}
              <span className="text-sm font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">/{kpiStats.totalTechCount}</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mt-2 truncate">
              {kpiStats.withHouseCheckIn} check-in foto rumah
            </div>
          </div>

          <button
            type="button"
            aria-pressed={statusFilter === 'completed'}
            onClick={() => setStatusFilter(statusFilter === 'completed' ? 'ALL' : 'completed')}
            aria-label={`${KPI_DEFINITIONS.report_complete.shortLabel} vs ${KPI_DEFINITIONS.kendala_revisi.shortLabel}: ${kpiStats.completed} complete, ${kpiStats.problem} kendala`}
            className={`mj-tactile-card p-3.5 sm:p-4 text-left border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] col-span-2 md:col-span-2 lg:col-span-1 ${
              statusFilter === 'completed'
                ? 'border-emerald-500 ring-2 ring-emerald-500/25'
                : kpiStats.problem > 0
                ? 'border-rose-300 dark:border-rose-700/75'
                : 'border-[#A380FE]/25 dark:border-[#7135B5]/45 hover:border-[#A380FE]/60'
            }`}
          >
            <div className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center justify-between gap-2">
              <span className="truncate">{KPI_DEFINITIONS.report_complete.shortLabel} vs {KPI_DEFINITIONS.kendala_revisi.shortLabel}</span>
              {kpiStats.problem > 0 ? (
                <AlertTriangle className="w-4 h-4 text-rose-700 dark:text-rose-300 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0" aria-hidden="true" />
              )}
            </div>
            <div className="flex items-baseline flex-wrap gap-x-2.5 gap-y-0.5 mt-1.5 tabular-nums leading-none">
              <span className="inline-flex items-baseline gap-1">
                <span className="font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
                  {kpiStats.completed}
                </span>
                <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  {KPI_DEFINITIONS.report_complete.shortLabel}
                </span>
              </span>
              <span className="inline-flex items-baseline gap-1">
                <span className={`font-display text-xl font-extrabold ${kpiStats.problem > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-[var(--theme-text-primary)] dark:text-[#F5EEFF]'}`}>
                  {kpiStats.problem}
                </span>
                <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  {KPI_DEFINITIONS.kendala_revisi.shortLabel}
                </span>
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mt-2.5 flex">
              <div
                className="h-full bg-emerald-500"
                style={{
                  width: `${
                    kpiStats.completed + kpiStats.problem > 0
                      ? Math.round((kpiStats.completed / (kpiStats.completed + kpiStats.problem)) * 100)
                      : 0
                  }%`
                }}
              />
              <div
                className="h-full bg-rose-500"
                style={{
                  width: `${
                    kpiStats.completed + kpiStats.problem > 0
                      ? Math.round((kpiStats.problem / (kpiStats.completed + kpiStats.problem)) * 100)
                      : 0
                  }%`
                }}
              />
            </div>
          </button>
        </section>
      ) : (
        <section
          aria-label="Filter cepat status Work Order"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3"
        >
          {(
            [
              {
                key: 'ALL' as const,
                label: KPI_DEFINITIONS.total_today.shortLabel,
                value: kpiStats.total,
                activeCls: 'bg-[#7135B5] border-[#DAB9FF]/60 text-[#F5EEFF] shadow-[0_3px_0_#2D1052]',
                idleCls: 'bg-[var(--mj-surface-card)] border-[#A380FE]/30 dark:border-[#7135B5]/50 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] hover:border-[#A380FE]',
                showAlert: false
              },
              {
                key: 'assigned' as const,
                label: KPI_DEFINITIONS.assigned.label,
                value: kpiStats.assigned,
                activeCls: 'bg-[#7135B5] border-[#DAB9FF]/60 text-[#F5EEFF] shadow-[0_3px_0_#2D1052]',
                idleCls: 'bg-[var(--mj-surface-card)] border-[#A380FE]/30 dark:border-[#7135B5]/50 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] hover:border-[#A380FE]',
                showAlert: false
              },
              {
                key: 'unassigned' as const,
                label: KPI_DEFINITIONS.unassigned.label,
                value: kpiStats.unassigned,
                activeCls: 'bg-amber-700 border-amber-300 text-white shadow-[0_3px_0_#78350F]',
                idleCls:
                  kpiStats.unassigned > 0
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:border-amber-400'
                    : 'bg-[var(--mj-surface-card)] border-[#A380FE]/30 dark:border-[#7135B5]/50 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:border-[#A380FE]',
                showAlert: kpiStats.unassigned > 0
              },
              {
                key: 'in_progress' as const,
                label: KPI_DEFINITIONS.checked_in_progress.label,
                value: kpiStats.inProgress + kpiStats.checkin,
                activeCls: 'bg-[#7135B5] border-[#DAB9FF]/60 text-[#F5EEFF] shadow-[0_3px_0_#2D1052]',
                idleCls: 'bg-[var(--mj-surface-card)] border-[#A380FE]/30 dark:border-[#7135B5]/50 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] hover:border-[#A380FE]',
                showAlert: false
              },
              {
                key: 'completed' as const,
                label: KPI_DEFINITIONS.report_complete.shortLabel,
                value: kpiStats.completed,
                activeCls: 'bg-emerald-700 border-emerald-300 text-white shadow-[0_3px_0_#064E3B]',
                idleCls: 'bg-[var(--mj-surface-card)] border-[#A380FE]/30 dark:border-[#7135B5]/50 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] hover:border-emerald-400/70',
                showAlert: false
              },
              {
                key: 'problem' as const,
                label: KPI_DEFINITIONS.kendala_revisi.shortLabel,
                value: kpiStats.problem,
                activeCls: 'bg-rose-700 border-rose-300 text-white shadow-[0_3px_0_#881337]',
                idleCls:
                  kpiStats.problem > 0
                    ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 hover:border-rose-400'
                    : 'bg-[var(--mj-surface-card)] border-[#A380FE]/30 dark:border-[#7135B5]/50 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:border-[#A380FE]',
                showAlert: kpiStats.problem > 0
              }
            ]
          ).map(card => {
            const isActive = statusFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={isActive}
                aria-label={`${card.label}: ${card.value}`}
                onClick={() =>
                  setStatusFilter(card.key === 'ALL' ? 'ALL' : isActive ? 'ALL' : card.key)
                }
                className={`min-h-[76px] p-3 rounded-2xl border text-left transition-[background-color,border-color,transform,box-shadow] duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] flex flex-col justify-between gap-1.5 shadow-sm ${
                  isActive ? card.activeCls : card.idleCls
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 text-xs font-semibold leading-tight">
                  <span className="truncate">{card.label}</span>
                  {card.showAlert && (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                </div>
                <div className="font-display text-xl sm:text-2xl font-extrabold tabular-nums leading-none">
                  {card.value}
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* FULLSCREEN PHOTO LIGHTBOX */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.title}
          className="fixed inset-0 z-[130] bg-slate-950/75 dark:bg-[#160D29]/90 flex items-center justify-center p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setLightboxImage(null)}
        >
          <div
            ref={lightboxRef}
            className="relative max-w-3xl max-h-[92dvh] flex flex-col items-center"
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute top-2 right-2 z-10 w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white text-[var(--theme-text-primary)] border border-[#7135B5]/70 dark:bg-[#27104A] dark:text-white dark:border-[#DAB9FF]/60 hover:bg-rose-600 hover:text-white shadow-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
              aria-label="Tutup Lightbox"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.title}
              className="max-w-full max-h-[75dvh] object-contain rounded-xl border border-[var(--theme-border)] dark:border-[#D8B4FE]/25 shadow-2xl"
            />
            <div className="mt-2 text-center text-xs font-bold text-white px-2">{lightboxImage.title}</div>
          </div>
        </div>
      )}
    </div>
  );
};
