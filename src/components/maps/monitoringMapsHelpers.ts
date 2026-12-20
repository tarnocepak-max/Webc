import {
  GpsTrackingConfig,
  InstallerLiveLocationView,
  InstallerLocationStatus,
  InstallerOnlineStatus,
  InstallerSessionLifecycleStatus
} from '../../types/index.ts';
import { DEFAULT_FRONTEND_GPS_CONFIG } from '../../services/installerGpsTrackingService.ts';
import { isValidCoordinatePair } from '../../services/mapsService.ts';
import { WoMapStatusBucket } from '../../services/woLifecycleService.ts';

/**
 * Tolerates minor client/server clock drift without letting far-future timestamps
 * pin stale locations permanently as "Live / Fresh".
 */
export const MAX_FUTURE_CLOCK_SKEW_SECONDS = 60;

export type InstallerDisplayStateKey =
  | 'online_fresh'
  | 'online_stale'
  | 'offline'
  | 'gps_disabled'
  | 'permission_denied'
  | 'waiting_for_gps'
  | 'no_signal'
  | 'invalid_location';

export interface EvaluatedInstallerLiveView extends InstallerLiveLocationView {
  /** Decoupled session lifecycle axis */
  sessionState: InstallerSessionLifecycleStatus | 'unknown';
  /** Decoupled GPS permission axis */
  gpsPermissionState: 'granted' | 'denied' | 'disabled' | 'unknown';
  /** Decoupled location freshness axis */
  locationFreshness: 'fresh' | 'stale' | 'missing' | 'future_skew';
  /** Whether the timestamp was suspiciously ahead of local clock */
  hasFutureTimestampSkew: boolean;
  /** Whether coordinates passed strict numeric WGS84 validation */
  isLocationValid: boolean;
  /** Semantic display classification combining all axes */
  displayStateKey: InstallerDisplayStateKey;
}

export interface MonitoringMapsFilterValues {
  vendorFilter: string;
  areaFilter: string;
  leaderFilter: string;
  techFilter: string;
  techOnlineFilter: 'ALL' | InstallerOnlineStatus;
  gpsStatusFilter: 'ALL' | InstallerLocationStatus;
  statusFilter: 'ALL' | WoMapStatusBucket;
  checkInFilter: 'ALL' | 'VERIFIED' | 'MISSING';
  dateFilter: string;
  showAllDates: boolean;
  showTechniciansLayer: boolean;
  showWoLayer: boolean;
  showOpticalLayer: boolean;
  showGeofenceLayer: boolean;
  mapStyle: 'street' | 'satellite';
}

export interface ActiveFilterSummaryItem {
  id: string;
  label: string;
  value: string;
  group: 'organisasi' | 'operasional' | 'waktu' | 'peta';
}

/**
 * Parses an ISO/date timestamp string defensively. Returns NaN when empty or malformed.
 */
export function parseValidTimestampMs(iso?: string | null): number {
  if (!iso || typeof iso !== 'string') return NaN;
  const trimmed = iso.trim();
  if (!trimmed) return NaN;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * Computes elapsed seconds from a timestamp relative to `nowMs`.
 * Returns `isFutureSkew: true` and `seconds: null` if the timestamp is unreasonably ahead
 * of `nowMs` (> MAX_FUTURE_CLOCK_SKEW_SECONDS), preventing spoofed/skewed clocks from
 * appearing permanently fresh.
 */
export function computeSafeAgeSeconds(
  iso: string | null | undefined,
  nowMs: number
): { seconds: number | null; isValid: boolean; isFutureSkew: boolean } {
  const ts = parseValidTimestampMs(iso);
  if (!Number.isFinite(ts) || !Number.isFinite(nowMs)) {
    return { seconds: null, isValid: false, isFutureSkew: false };
  }
  const deltaSeconds = Math.floor((nowMs - ts) / 1000);
  if (deltaSeconds < -MAX_FUTURE_CLOCK_SKEW_SECONDS) {
    return { seconds: null, isValid: true, isFutureSkew: true };
  }
  return { seconds: Math.max(0, deltaSeconds), isValid: true, isFutureSkew: false };
}

/**
 * Strict coordinate check matching backend `isValidLiveGpsCoordinate` rules:
 * finite numbers within [-90, 90] x [-180, 180], rejecting Null Island (0, 0).
 */
export function isStrictValidGpsCoordinate(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  return isValidCoordinatePair(lat, lng);
}

/**
 * Authoritative client-side evaluator for Installer Live Telemetry.
 * Uses the EXACT same defaults (`DEFAULT_FRONTEND_GPS_CONFIG`) as backend
 * `DEFAULT_GPS_TRACKING_CONFIG` (heartbeatTimeoutSeconds: 150, locationStaleThresholdSeconds: 180).
 * Strictly separates:
 *  - sessionStatus (active / ended / expired / superseded)
 *  - gpsPermissionState (granted / denied / disabled / unknown)
 *  - locationFreshness (fresh / stale / missing / future_skew)
 *  - isLocationValid (strict numeric WGS84 check)
 */
export function evaluateInstallerLiveView(
  item: InstallerLiveLocationView,
  cfg: GpsTrackingConfig | null,
  nowMs: number = Date.now()
): EvaluatedInstallerLiveView {
  const hbTimeout = cfg?.heartbeatTimeoutSeconds ?? DEFAULT_FRONTEND_GPS_CONFIG.heartbeatTimeoutSeconds;
  const staleThreshold =
    cfg?.locationStaleThresholdSeconds ?? DEFAULT_FRONTEND_GPS_CONFIG.locationStaleThresholdSeconds;

  // 1. Validate heartbeat timestamp (missing/empty/invalid/future heartbeat is NOT fresh/online)
  const hbAge = computeSafeAgeSeconds(item.lastHeartbeatAt, nowMs);
  const secondsSinceHeartbeat = hbAge.seconds;

  // 2. Validate location timestamp
  const locIso = item.lastLocationAt || item.recordedAt || null;
  const locAge = computeSafeAgeSeconds(locIso, nowMs);
  const secondsSinceLocation = locAge.seconds;

  const hasFutureTimestampSkew = hbAge.isFutureSkew || locAge.isFutureSkew;

  // 3. Validate coordinates strictly
  const isLocationValid = isStrictValidGpsCoordinate(item.latitude, item.longitude);

  // 4. Session lifecycle axis
  const validSessionStates = new Set<InstallerSessionLifecycleStatus>([
    'active',
    'ended',
    'expired',
    'superseded'
  ]);
  const sessionState: EvaluatedInstallerLiveView['sessionState'] = validSessionStates.has(
    item.sessionStatus
  )
    ? item.sessionStatus
    : 'unknown';

  const isSessionActive = sessionState === 'active' && !item.logoutAt;
  const hasFreshHeartbeat =
    hbAge.isValid &&
    !hbAge.isFutureSkew &&
    secondsSinceHeartbeat !== null &&
    secondsSinceHeartbeat <= hbTimeout;

  // Heartbeat missing, invalid, future-skewed, timed out, or session inactive => Offline
  const onlineStatus: InstallerOnlineStatus =
    isSessionActive && hasFreshHeartbeat ? 'Online' : 'Offline';

  // 5. GPS permission axis
  const gpsPermissionState: EvaluatedInstallerLiveView['gpsPermissionState'] =
    item.locationStatus === 'Permission Denied'
      ? 'denied'
      : item.locationStatus === 'GPS Disabled'
      ? 'disabled'
      : isLocationValid
      ? 'granted'
      : 'unknown';

  // 6. Location freshness axis
  let locationFreshness: EvaluatedInstallerLiveView['locationFreshness'];
  if (!locAge.isValid) {
    locationFreshness = 'missing';
  } else if (locAge.isFutureSkew) {
    locationFreshness = 'future_skew';
  } else if (secondsSinceLocation !== null && secondsSinceLocation <= staleThreshold) {
    locationFreshness = 'fresh';
  } else {
    locationFreshness = 'stale';
  }

  // 7. Reconcile locationStatus without ever marking invalid/old/future-skewed data as Fresh
  let locationStatus: InstallerLocationStatus = item.locationStatus || 'Waiting for GPS';

  if (item.locationStatus === 'Permission Denied') {
    locationStatus = 'Permission Denied';
  } else if (item.locationStatus === 'GPS Disabled') {
    locationStatus = 'GPS Disabled';
  } else if (!isLocationValid) {
    if (item.locationStatus === 'No Signal') {
      locationStatus = 'No Signal';
    } else if (item.locationStatus === 'Location Stale') {
      locationStatus = 'Location Stale';
    } else {
      locationStatus = 'Waiting for GPS';
    }
  } else if (locationFreshness === 'future_skew' || locationFreshness === 'missing') {
    locationStatus = 'Location Stale';
  } else if (locationFreshness === 'stale' || onlineStatus === 'Offline') {
    locationStatus = 'Location Stale';
  } else if (item.locationStatus === 'No Signal') {
    locationStatus = 'No Signal';
  } else {
    locationStatus = 'Location Fresh';
  }

  // 8. Combined semantic display key
  let displayStateKey: InstallerDisplayStateKey;
  if (locationStatus === 'Permission Denied') {
    displayStateKey = 'permission_denied';
  } else if (locationStatus === 'GPS Disabled') {
    displayStateKey = 'gps_disabled';
  } else if (locationStatus === 'No Signal') {
    displayStateKey = 'no_signal';
  } else if (locationStatus === 'Waiting for GPS' && !isLocationValid) {
    displayStateKey = 'waiting_for_gps';
  } else if (!isLocationValid) {
    displayStateKey = 'invalid_location';
  } else if (onlineStatus === 'Offline') {
    displayStateKey = 'offline';
  } else if (locationStatus === 'Location Fresh') {
    displayStateKey = 'online_fresh';
  } else {
    displayStateKey = 'online_stale';
  }

  return {
    ...item,
    onlineStatus,
    locationStatus,
    latitude: isLocationValid ? item.latitude : null,
    longitude: isLocationValid ? item.longitude : null,
    secondsSinceHeartbeat,
    secondsSinceLocation,
    hasValidCoordinates: isLocationValid,
    isActiveLocation:
      isLocationValid &&
      onlineStatus === 'Online' &&
      sessionState === 'active' &&
      locationStatus === 'Location Fresh',
    sessionState,
    gpsPermissionState,
    locationFreshness,
    hasFutureTimestampSkew,
    isLocationValid,
    displayStateKey
  };
}

/**
 * Semantic display descriptor for installer GPS state (always pairs color with label).
 */
export function getInstallerDisplayMeta(displayStateKey: InstallerDisplayStateKey): {
  label: string;
  shortLabel: string;
  color: string;
  bgCls: string;
  textCls: string;
  borderCls: string;
} {
  switch (displayStateKey) {
    case 'online_fresh':
      return {
        label: 'Online · Lokasi Live',
        shortLabel: 'Live',
        color: '#10B981',
        bgCls: 'bg-emerald-50 dark:bg-emerald-950/70',
        textCls: 'text-emerald-700 dark:text-emerald-300',
        borderCls: 'border-emerald-200 dark:border-emerald-800'
      };
    case 'online_stale':
      return {
        label: 'Online · Lokasi Lama',
        shortLabel: 'Lama',
        color: '#F59E0B',
        bgCls: 'bg-amber-50 dark:bg-amber-950/70',
        textCls: 'text-amber-700 dark:text-amber-300',
        borderCls: 'border-amber-200 dark:border-amber-800'
      };
    case 'permission_denied':
      return {
        label: 'Izin GPS Ditolak',
        shortLabel: 'Izin Ditolak',
        color: '#DC2626',
        bgCls: 'bg-rose-50 dark:bg-rose-950/70',
        textCls: 'text-rose-700 dark:text-rose-300',
        borderCls: 'border-rose-200 dark:border-rose-800'
      };
    case 'gps_disabled':
      return {
        label: 'GPS Nonaktif',
        shortLabel: 'GPS Mati',
        color: '#DC2626',
        bgCls: 'bg-rose-50 dark:bg-rose-950/70',
        textCls: 'text-rose-700 dark:text-rose-300',
        borderCls: 'border-rose-200 dark:border-rose-800'
      };
    case 'no_signal':
      return {
        label: 'Tidak Ada Sinyal GPS',
        shortLabel: 'No Signal',
        color: '#F59E0B',
        bgCls: 'bg-amber-50 dark:bg-amber-950/70',
        textCls: 'text-amber-700 dark:text-amber-300',
        borderCls: 'border-amber-200 dark:border-amber-800'
      };
    case 'waiting_for_gps':
      return {
        label: 'Menunggu Koordinat',
        shortLabel: 'Menunggu',
        color: '#A380FE',
        bgCls: 'bg-purple-50 dark:bg-[#261942]',
        textCls: 'text-[#7135B5] dark:text-[#DAB9FF]',
        borderCls: 'border-[#A380FE]/40 dark:border-[#7135B5]/50'
      };
    case 'invalid_location':
      return {
        label: 'Koordinat Tidak Valid',
        shortLabel: 'Invalid',
        color: '#DC2626',
        bgCls: 'bg-rose-50 dark:bg-rose-950/70',
        textCls: 'text-rose-700 dark:text-rose-300',
        borderCls: 'border-rose-200 dark:border-rose-800'
      };
    case 'offline':
    default:
      return {
        label: 'Offline · Posisi Terakhir',
        shortLabel: 'Offline',
        color: '#64748B',
        bgCls: 'bg-slate-100 dark:bg-slate-800/80',
        textCls: 'text-slate-700 dark:text-slate-300',
        borderCls: 'border-slate-300 dark:border-slate-700'
      };
  }
}

/**
 * Extracts a monotonic ordering timestamp from an installer telemetry record.
 * Prefers location timestamp, then heartbeat, then login.
 */
export function getInstallerEventTimestampMs(record: Partial<InstallerLiveLocationView>): number {
  const locMs = parseValidTimestampMs(record.lastLocationAt || record.recordedAt);
  const hbMs = parseValidTimestampMs(record.lastHeartbeatAt);
  const logoutMs = parseValidTimestampMs(record.logoutAt);
  const best = Math.max(
    Number.isFinite(locMs) ? locMs : 0,
    Number.isFinite(hbMs) ? hbMs : 0,
    Number.isFinite(logoutMs) ? logoutMs : 0
  );
  return best > 0 ? best : 0;
}

function isFutureSkewedTimestampMs(tsMs: number, nowMs: number): boolean {
  if (!Number.isFinite(tsMs) || tsMs <= 0 || !Number.isFinite(nowMs)) return false;
  return tsMs - nowMs > MAX_FUTURE_CLOCK_SKEW_SECONDS * 1000;
}

/**
 * Monotonically merges a realtime `installer_tracking` event into the existing list.
 * - Ignores malformed payloads missing `installerId`.
 * - Removes installer cleanly on `DELETE` events.
 * - Never lets an older delayed event overwrite a newer location/heartbeat state.
 * - Never lets a dateless/invalid-timestamp event overwrite valid timestamped telemetry.
 * - Allows a valid non-future record to replace a previously poisoned future-skewed record.
 * - Suppresses identical duplicate events to avoid unnecessary React rerenders / marker churn.
 * - Preserves valid coordinates if an online status/heartbeat update omits coords.
 */
export function mergeInstallerRealtimeUpdate(
  prev: InstallerLiveLocationView[],
  incoming: InstallerLiveLocationView | null | undefined,
  eventType?: string,
  nowMs: number = Date.now()
): InstallerLiveLocationView[] {
  if (!incoming || typeof incoming !== 'object' || !incoming.installerId) {
    return prev;
  }

  const normalizedType = String(eventType || 'UPSERT').toUpperCase();
  const idx = prev.findIndex(item => item.installerId === incoming.installerId);

  if (normalizedType === 'DELETE') {
    if (idx < 0) return prev;
    return prev.filter(item => item.installerId !== incoming.installerId);
  }

  if (idx < 0) {
    return [incoming, ...prev];
  }

  const existing = prev[idx];
  const existingLocMs = parseValidTimestampMs(existing.lastLocationAt || existing.recordedAt);
  const incomingLocMs = parseValidTimestampMs(incoming.lastLocationAt || incoming.recordedAt);
  const existingEventMs = getInstallerEventTimestampMs(existing);
  const incomingEventMs = getInstallerEventTimestampMs(incoming);
  const existingIsFuture = isFutureSkewedTimestampMs(existingEventMs, nowMs);
  const incomingIsFuture = isFutureSkewedTimestampMs(incomingEventMs, nowMs);

  // Reject events with no valid timestamps when existing record has valid timestamps
  if (existingEventMs > 0 && incomingEventMs === 0) {
    return prev;
  }

  // Reject future-skewed incoming event when existing record is valid and non-future
  if (existingEventMs > 0 && !existingIsFuture && incomingIsFuture) {
    return prev;
  }

  // Reject strictly older out-of-order events (unless replacing a poisoned future-skewed record)
  if (
    !existingIsFuture &&
    existingEventMs > 0 &&
    incomingEventMs > 0 &&
    incomingEventMs < existingEventMs
  ) {
    return prev;
  }

  // Suppress exact duplicate events when nothing material changed
  const sameCoords =
    existing.latitude === incoming.latitude && existing.longitude === incoming.longitude;
  const sameStatus =
    existing.onlineStatus === incoming.onlineStatus &&
    existing.locationStatus === incoming.locationStatus &&
    existing.sessionStatus === incoming.sessionStatus &&
    existing.logoutAt === incoming.logoutAt;
  const sameTimestamps =
    existing.lastLocationAt === incoming.lastLocationAt &&
    existing.recordedAt === incoming.recordedAt &&
    existing.lastHeartbeatAt === incoming.lastHeartbeatAt;
  if (sameCoords && sameStatus && sameTimestamps && existing.accuracy === incoming.accuracy) {
    return prev;
  }

  // Keep newer valid non-future coordinates if incoming is merely a newer heartbeat without newer coords
  let merged = incoming;
  const existingLocIsFuture = isFutureSkewedTimestampMs(existingLocMs, nowMs);
  if (
    !existingLocIsFuture &&
    Number.isFinite(existingLocMs) &&
    Number.isFinite(incomingLocMs) &&
    incomingLocMs < existingLocMs &&
    isStrictValidGpsCoordinate(existing.latitude, existing.longitude)
  ) {
    merged = {
      ...incoming,
      latitude: existing.latitude,
      longitude: existing.longitude,
      accuracy: existing.accuracy,
      speed: existing.speed,
      heading: existing.heading,
      lastLocationAt: existing.lastLocationAt,
      recordedAt: existing.recordedAt
    };
  }

  const next = [...prev];
  next[idx] = merged;
  return next;
}

/**
 * Merges a full polling snapshot cleanly with existing state so an older poll response
 * cannot roll back a newer realtime push event received while the poll was in flight.
 * Valid non-future polled records are allowed to replace poisoned future-skewed records.
 */
export function reconcilePolledInstallers(
  prev: InstallerLiveLocationView[],
  polled: InstallerLiveLocationView[],
  nowMs: number = Date.now()
): InstallerLiveLocationView[] {
  const prevById = new Map<string, InstallerLiveLocationView>();
  for (const item of prev) {
    if (item?.installerId) prevById.set(item.installerId, item);
  }

  const merged: InstallerLiveLocationView[] = [];
  for (const incoming of polled) {
    if (!incoming?.installerId) continue;
    const existing = prevById.get(incoming.installerId);
    if (!existing) {
      merged.push(incoming);
      continue;
    }
    const existingMs = getInstallerEventTimestampMs(existing);
    const incomingMs = getInstallerEventTimestampMs(incoming);
    const existingIsFuture = isFutureSkewedTimestampMs(existingMs, nowMs);
    const incomingIsFuture = isFutureSkewedTimestampMs(incomingMs, nowMs);
    if (existingMs > 0 && !existingIsFuture && (incomingMs === 0 || incomingIsFuture)) {
      merged.push(existing);
    } else if (!existingIsFuture && existingMs > 0 && incomingMs > 0 && incomingMs < existingMs) {
      merged.push(existing);
    } else {
      merged.push(incoming);
    }
  }
  return merged;
}

/**
 * Guards against out-of-order / stale async poll responses.
 */
export function shouldAcceptPollResponse(
  responseSeq: number,
  latestAppliedSeq: number,
  isMounted: boolean
): boolean {
  if (!isMounted) return false;
  return responseSeq >= latestAppliedSeq;
}

/**
 * Derives active filter count (excluding role-enforced RBAC scopes).
 */
export function countActiveMonitoringFilters(
  values: MonitoringMapsFilterValues,
  options: { isLeaderMode: boolean; todayWIB: string }
): number {
  let count = 0;
  if (!options.isLeaderMode) {
    if (values.vendorFilter !== 'ALL') count += 1;
    if (values.areaFilter !== 'ALL') count += 1;
    if (values.leaderFilter !== 'ALL') count += 1;
  }
  if (values.techFilter !== 'ALL') count += 1;
  if (values.techOnlineFilter !== 'ALL') count += 1;
  if (values.gpsStatusFilter !== 'ALL') count += 1;
  if (values.statusFilter !== 'ALL') count += 1;
  if (values.checkInFilter !== 'ALL') count += 1;
  if (values.showAllDates || (values.dateFilter && values.dateFilter !== options.todayWIB)) count += 1;
  if (!values.showTechniciansLayer) count += 1;
  if (!values.showWoLayer) count += 1;
  if (!values.showOpticalLayer) count += 1;
  if (!values.showGeofenceLayer) count += 1;
  return count;
}

export function buildActiveFilterSummary(
  values: MonitoringMapsFilterValues,
  options: {
    isLeaderMode: boolean;
    todayWIB: string;
    statusLabels: Record<WoMapStatusBucket, string>;
    formatDate: (iso: string) => string;
  }
): ActiveFilterSummaryItem[] {
  const items: ActiveFilterSummaryItem[] = [];
  if (!options.isLeaderMode) {
    if (values.vendorFilter !== 'ALL') {
      items.push({ id: 'vendorFilter', label: 'Vendor', value: values.vendorFilter, group: 'organisasi' });
    }
    if (values.areaFilter !== 'ALL') {
      items.push({ id: 'areaFilter', label: 'Area', value: values.areaFilter, group: 'organisasi' });
    }
    if (values.leaderFilter !== 'ALL') {
      items.push({ id: 'leaderFilter', label: 'Leader', value: values.leaderFilter, group: 'organisasi' });
    }
  }
  if (values.techFilter !== 'ALL') {
    items.push({ id: 'techFilter', label: 'Teknisi', value: values.techFilter, group: 'organisasi' });
  }
  if (values.techOnlineFilter !== 'ALL') {
    items.push({
      id: 'techOnlineFilter',
      label: 'Status Teknisi',
      value: values.techOnlineFilter,
      group: 'operasional'
    });
  }
  if (values.gpsStatusFilter !== 'ALL') {
    items.push({
      id: 'gpsStatusFilter',
      label: 'Status GPS',
      value: values.gpsStatusFilter,
      group: 'operasional'
    });
  }
  if (values.statusFilter !== 'ALL') {
    items.push({
      id: 'statusFilter',
      label: 'Status WO',
      value: options.statusLabels[values.statusFilter] || values.statusFilter,
      group: 'operasional'
    });
  }
  if (values.checkInFilter !== 'ALL') {
    items.push({
      id: 'checkInFilter',
      label: 'Aktivitas',
      value: values.checkInFilter === 'VERIFIED' ? 'Sudah Check-in' : 'Belum Check-in',
      group: 'operasional'
    });
  }
  if (values.showAllDates) {
    items.push({ id: 'dateRange', label: 'Waktu', value: 'Semua Tanggal', group: 'waktu' });
  } else if (values.dateFilter && values.dateFilter !== options.todayWIB) {
    items.push({
      id: 'dateRange',
      label: 'Tanggal',
      value: options.formatDate(values.dateFilter),
      group: 'waktu'
    });
  }
  if (!values.showTechniciansLayer) {
    items.push({ id: 'showTechniciansLayer', label: 'Layer', value: 'Teknisi Disembunyikan', group: 'peta' });
  }
  if (!values.showWoLayer) {
    items.push({ id: 'showWoLayer', label: 'Layer', value: 'WO Disembunyikan', group: 'peta' });
  }
  if (!values.showOpticalLayer) {
    items.push({ id: 'showOpticalLayer', label: 'Layer', value: 'FAT Disembunyikan', group: 'peta' });
  }
  if (!values.showGeofenceLayer) {
    items.push({ id: 'showGeofenceLayer', label: 'Layer', value: 'Geofence Off', group: 'peta' });
  }
  return items;
}

export function createDefaultMonitoringFilters(todayWIB: string): MonitoringMapsFilterValues {
  return {
    vendorFilter: 'ALL',
    areaFilter: 'ALL',
    leaderFilter: 'ALL',
    techFilter: 'ALL',
    techOnlineFilter: 'ALL',
    gpsStatusFilter: 'ALL',
    statusFilter: 'ALL',
    checkInFilter: 'ALL',
    dateFilter: todayWIB,
    showAllDates: false,
    showTechniciansLayer: true,
    showWoLayer: true,
    showOpticalLayer: true,
    showGeofenceLayer: true,
    mapStyle: 'street'
  };
}

/**
 * Computes Monotone Chain Convex Hull for clean operational area polygon visualization.
 */
export function buildBoundingPolygon(points: Array<[number, number]>): Array<[number, number]> {
  if (points.length < 3) return [];
  const sorted = [...points].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Array<[number, number]> = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
