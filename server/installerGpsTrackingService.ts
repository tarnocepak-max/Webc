import crypto from 'crypto';
import type {
  GpsTrackingConfig,
  InstallerCurrentLocationRecord,
  InstallerLiveLocationView,
  InstallerLocationHistoryEntry,
  InstallerLocationStatus,
  InstallerOnlineStatus,
  InstallerSessionLifecycleStatus,
  InstallerSessionRecord
} from '../src/types/index.ts';
import { getSupabaseBackendClient } from './supabaseClient.ts';
import { getUsersFromSupabase } from './supabaseAdapter.ts';
import { isAreaMatch, isContractorMatch } from './appFlowHelpers.ts';
import {
  db,
  saveDatabaseToDisk,
  isLocalJsonModeAllowed,
  isSupabaseMode,
  broadcastSupabaseChange
} from '../server.ts';

// ==============================================================================
// MORAJAWS INSTALLER LIVE GPS TRACKING SERVICE
// Authoritative backend engine for Installer login sessions, live GPS updates,
// decoupled online/location statuses, heartbeat staleness, offline batch resync,
// location history retention cleanup, and strict RBAC + multi-device protection.
// ==============================================================================

export const DEFAULT_GPS_TRACKING_CONFIG: GpsTrackingConfig = {
  enabled: true,
  autoStartOnLogin: true,
  syncIntervalSeconds: 60,
  minDistanceMeters: 15,
  heartbeatIntervalSeconds: 60,
  heartbeatTimeoutSeconds: 150,
  locationStaleThresholdSeconds: 180,
  historyRetentionDays: 30,
  offlineQueueMaxEntries: 100,
  maxAcceptableAccuracyMeters: 500
};

const VALID_LOCATION_STATUSES: ReadonlySet<InstallerLocationStatus> = new Set([
  'Location Fresh',
  'Location Stale',
  'GPS Disabled',
  'Permission Denied',
  'No Signal',
  'Waiting for GPS'
]);

const EXPLICIT_FAULT_LOCATION_STATUSES: ReadonlySet<InstallerLocationStatus> = new Set([
  'GPS Disabled',
  'Permission Denied',
  'No Signal',
  'Waiting for GPS'
]);

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeGpsTrackingConfig(raw?: Partial<GpsTrackingConfig> | null): GpsTrackingConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const heartbeatIntervalSeconds = clampInt(
    src.heartbeatIntervalSeconds,
    DEFAULT_GPS_TRACKING_CONFIG.heartbeatIntervalSeconds,
    5,
    120
  );
  const heartbeatTimeoutSeconds = Math.max(
    heartbeatIntervalSeconds + 5,
    clampInt(src.heartbeatTimeoutSeconds, DEFAULT_GPS_TRACKING_CONFIG.heartbeatTimeoutSeconds, 15, 600)
  );
  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : DEFAULT_GPS_TRACKING_CONFIG.enabled,
    autoStartOnLogin:
      src.autoStartOnLogin !== undefined
        ? Boolean(src.autoStartOnLogin)
        : DEFAULT_GPS_TRACKING_CONFIG.autoStartOnLogin,
    syncIntervalSeconds: clampInt(
      src.syncIntervalSeconds,
      DEFAULT_GPS_TRACKING_CONFIG.syncIntervalSeconds,
      5,
      300
    ),
    minDistanceMeters: clampInt(
      src.minDistanceMeters,
      DEFAULT_GPS_TRACKING_CONFIG.minDistanceMeters,
      0,
      500
    ),
    heartbeatIntervalSeconds,
    heartbeatTimeoutSeconds,
    locationStaleThresholdSeconds: clampInt(
      src.locationStaleThresholdSeconds,
      DEFAULT_GPS_TRACKING_CONFIG.locationStaleThresholdSeconds,
      15,
      900
    ),
    historyRetentionDays: clampInt(
      src.historyRetentionDays,
      DEFAULT_GPS_TRACKING_CONFIG.historyRetentionDays,
      1,
      365
    ),
    offlineQueueMaxEntries: clampInt(
      src.offlineQueueMaxEntries,
      DEFAULT_GPS_TRACKING_CONFIG.offlineQueueMaxEntries,
      10,
      500
    ),
    maxAcceptableAccuracyMeters: clampInt(
      src.maxAcceptableAccuracyMeters,
      DEFAULT_GPS_TRACKING_CONFIG.maxAcceptableAccuracyMeters,
      20,
      5000
    )
  };
}

export function isValidLiveGpsCoordinate(lat?: unknown, lng?: unknown): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  // Reject Null Island (0, 0) / spoofed placeholder coordinates
  if (Math.abs(lat) < 0.000001 && Math.abs(lng) < 0.000001) return false;
  return true;
}

export function calculateHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (!isValidLiveGpsCoordinate(lat1, lng1) || !isValidLiveGpsCoordinate(lat2, lng2)) {
    return 0;
  }
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function ensureLocalTrackingStores() {
  if (!Array.isArray((db as any).installerSessions)) {
    (db as any).installerSessions = [];
  }
  if (!Array.isArray((db as any).installerCurrentLocations)) {
    (db as any).installerCurrentLocations = [];
  }
  if (!Array.isArray((db as any).installerLocationHistory)) {
    (db as any).installerLocationHistory = [];
  }
  return {
    sessions: (db as any).installerSessions as InstallerSessionRecord[],
    currentLocations: (db as any).installerCurrentLocations as InstallerCurrentLocationRecord[],
    history: (db as any).installerLocationHistory as InstallerLocationHistoryEntry[]
  };
}

// Runtime mirror store used both in local JSON mode and as seamless fallback
// if Supabase tracking tables are temporarily unavailable or unmigrated.
function upsertRuntimeSessionCache(session: InstallerSessionRecord) {
  const stores = ensureLocalTrackingStores();
  const idx = stores.sessions.findIndex(s => s.sessionId === session.sessionId);
  if (idx >= 0) {
    stores.sessions[idx] = session;
  } else {
    stores.sessions.unshift(session);
    if (stores.sessions.length > 1000) {
      stores.sessions.length = 1000;
    }
  }
}

function upsertRuntimeCurrentLocationCache(loc: InstallerCurrentLocationRecord) {
  const stores = ensureLocalTrackingStores();
  const idx = stores.currentLocations.findIndex(c => c.installerId === loc.installerId);
  if (idx >= 0) {
    stores.currentLocations[idx] = loc;
  } else {
    stores.currentLocations.push(loc);
  }
}

export async function getEffectiveGpsTrackingConfig(): Promise<GpsTrackingConfig> {
  try {
    if (isSupabaseMode()) {
      const client = getSupabaseBackendClient();
      if (client) {
        const { data, error } = await client
          .from('app_settings')
          .select('setting_value')
          .eq('setting_key', 'gps_tracking_config')
          .maybeSingle();
        if (error) {
          console.warn('[InstallerGPS] Failed loading gps_tracking_config from app_settings:', error.message);
        } else if (data?.setting_value) {
          return normalizeGpsTrackingConfig(data.setting_value);
        }
      }
    }
    const localVal = db.appSettings?.gps_tracking_config;
    if (localVal) {
      return normalizeGpsTrackingConfig(localVal);
    }
  } catch {
    // Fallback to clean defaults
  }
  return { ...DEFAULT_GPS_TRACKING_CONFIG };
}

function mapRowToInstallerSession(row: any): InstallerSessionRecord {
  return {
    id: String(row.id),
    installerId: String(row.installer_id ?? row.installerId),
    sessionId: String(row.session_id ?? row.sessionId),
    deviceId: row.device_id ?? row.deviceId ?? undefined,
    userAgent: row.user_agent ?? row.userAgent ?? undefined,
    loginAt: String(row.login_at ?? row.loginAt),
    lastHeartbeatAt: String(row.last_heartbeat_at ?? row.lastHeartbeatAt),
    lastLocationAt: row.last_location_at ?? row.lastLocationAt ?? null,
    logoutAt: row.logout_at ?? row.logoutAt ?? null,
    onlineStatus: (row.online_status ?? row.onlineStatus ?? 'Offline') as InstallerOnlineStatus,
    locationStatus: (row.location_status ?? row.locationStatus ?? 'Waiting for GPS') as InstallerLocationStatus,
    sessionStatus: (row.session_status ?? row.sessionStatus ?? 'active') as InstallerSessionLifecycleStatus,
    createdAt: row.created_at ?? row.createdAt,
    updatedAt: row.updated_at ?? row.updatedAt
  };
}

function mapRowToCurrentLocation(row: any): InstallerCurrentLocationRecord {
  return {
    id: String(row.id),
    installerId: String(row.installer_id ?? row.installerId),
    sessionId: String(row.session_id ?? row.sessionId),
    latitude: typeof row.latitude === 'number' ? row.latitude : null,
    longitude: typeof row.longitude === 'number' ? row.longitude : null,
    accuracy: typeof row.accuracy === 'number' ? row.accuracy : null,
    speed: typeof row.speed === 'number' ? row.speed : null,
    heading: typeof row.heading === 'number' ? row.heading : null,
    recordedAt: String(row.recorded_at ?? row.recordedAt),
    locationStatus: (row.location_status ?? row.locationStatus ?? 'Location Fresh') as InstallerLocationStatus,
    isActive: row.is_active !== undefined ? Boolean(row.is_active) : Boolean(row.isActive),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? row.recorded_at ?? row.recordedAt)
  };
}

function mapRowToHistoryEntry(row: any): InstallerLocationHistoryEntry {
  return {
    id: String(row.id),
    installerId: String(row.installer_id ?? row.installerId),
    sessionId: String(row.session_id ?? row.sessionId),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    accuracy: typeof row.accuracy === 'number' ? row.accuracy : null,
    speed: typeof row.speed === 'number' ? row.speed : null,
    heading: typeof row.heading === 'number' ? row.heading : null,
    recordedAt: String(row.recorded_at ?? row.recordedAt),
    createdAt: row.created_at ?? row.createdAt
  };
}

/**
 * Strictly decouples Online/Offline (session + heartbeat) from GPS Location Status
 * (Location Fresh / Location Stale / GPS Disabled / Permission Denied / No Signal / Waiting for GPS).
 */
export function computeEffectiveTrackingStatuses(
  session: InstallerSessionRecord | null | undefined,
  currentLoc: InstallerCurrentLocationRecord | null | undefined,
  config: GpsTrackingConfig,
  nowMs: number = Date.now()
): {
  onlineStatus: InstallerOnlineStatus;
  locationStatus: InstallerLocationStatus;
  secondsSinceHeartbeat: number | null;
  secondsSinceLocation: number | null;
} {
  const MAX_FUTURE_SKEW_SECONDS = 60;
  const heartbeatMs = session?.lastHeartbeatAt ? new Date(session.lastHeartbeatAt).getTime() : NaN;
  const rawHbDeltaSeconds = Number.isFinite(heartbeatMs) ? Math.round((nowMs - heartbeatMs) / 1000) : null;
  const isHbFutureSkew = rawHbDeltaSeconds !== null && rawHbDeltaSeconds < -MAX_FUTURE_SKEW_SECONDS;
  const secondsSinceHeartbeat =
    rawHbDeltaSeconds !== null && !isHbFutureSkew ? Math.max(0, rawHbDeltaSeconds) : null;

  const isSessionActive = Boolean(session && session.sessionStatus === 'active' && !session.logoutAt);
  const onlineStatus: InstallerOnlineStatus =
    isSessionActive &&
    secondsSinceHeartbeat !== null &&
    secondsSinceHeartbeat <= config.heartbeatTimeoutSeconds
      ? 'Online'
      : 'Offline';

  const locTimeIso = currentLoc?.recordedAt || session?.lastLocationAt || null;
  const locTimeMs = locTimeIso ? new Date(locTimeMsSafe(locTimeIso)).getTime() : NaN;
  const rawLocDeltaSeconds = Number.isFinite(locTimeMs) ? Math.round((nowMs - locTimeMs) / 1000) : null;
  const isLocFutureSkew = rawLocDeltaSeconds !== null && rawLocDeltaSeconds < -MAX_FUTURE_SKEW_SECONDS;
  const secondsSinceLocation =
    rawLocDeltaSeconds !== null && !isLocFutureSkew ? Math.max(0, rawLocDeltaSeconds) : null;

  const hasValidCoords = Boolean(
    currentLoc && isValidLiveGpsCoordinate(currentLoc.latitude, currentLoc.longitude)
  );
  const rawLocStatus = session?.locationStatus || currentLoc?.locationStatus || 'Waiting for GPS';

  let locationStatus: InstallerLocationStatus;

  if (rawLocStatus === 'Permission Denied' || rawLocStatus === 'GPS Disabled') {
    // Explicit device state takes precedence even when user is Online
    locationStatus = rawLocStatus;
  } else if (!hasValidCoords) {
    if (
      rawLocStatus === 'Location Fresh' &&
      (onlineStatus === 'Offline' ||
        isLocFutureSkew ||
        (secondsSinceLocation !== null && secondsSinceLocation > config.locationStaleThresholdSeconds))
    ) {
      locationStatus = 'Location Stale';
    } else if (rawLocStatus === 'Location Fresh') {
      locationStatus = 'Waiting for GPS';
    } else {
      locationStatus = VALID_LOCATION_STATUSES.has(rawLocStatus) ? rawLocStatus : 'Waiting for GPS';
    }
  } else if (
    isLocFutureSkew ||
    secondsSinceLocation === null ||
    secondsSinceLocation > config.locationStaleThresholdSeconds
  ) {
    locationStatus = 'Location Stale';
  } else if (onlineStatus === 'Offline' || session?.sessionStatus !== 'active') {
    // Historical last coordinates must never masquerade as live fresh tracking after logout/offline
    locationStatus = 'Location Stale';
  } else if (rawLocStatus === 'No Signal') {
    locationStatus = 'No Signal';
  } else {
    locationStatus = 'Location Fresh';
  }

  return {
    onlineStatus,
    locationStatus,
    secondsSinceHeartbeat,
    secondsSinceLocation
  };
}

function locTimeMsSafe(iso: string): string {
  return iso;
}

/**
 * Parses ISO 8601 strings or Unix epoch timestamps (auto-normalizing seconds to ms).
 * Returns null if missing, empty, or malformed.
 */
export function parseGpsPointTimestamp(raw?: string | number | null): Date | null {
  if (raw === undefined || raw === null) return null;
  let date: Date;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const ms = raw < 1e11 ? raw * 1000 : raw;
    date = new Date(ms);
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d{9,13}(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num <= 0) return null;
      const ms = num < 1e11 ? num * 1000 : num;
      date = new Date(ms);
    } else {
      date = new Date(trimmed);
    }
  } else {
    return null;
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

export function buildInstallerLiveLocationView(
  installer: any,
  session: InstallerSessionRecord | null | undefined,
  currentLoc: InstallerCurrentLocationRecord | null | undefined,
  config: GpsTrackingConfig,
  nowMs: number = Date.now()
): InstallerLiveLocationView | null {
  if (!installer || !session) return null;

  const statusInfo = computeEffectiveTrackingStatuses(session, currentLoc, config, nowMs);
  const hasValidCoords = Boolean(
    currentLoc && isValidLiveGpsCoordinate(currentLoc.latitude, currentLoc.longitude)
  );

  return {
    installerId: String(installer.id),
    installerName: String(installer.name || installer.username || 'Installer'),
    username: String(installer.username || ''),
    phone: installer.phone || undefined,
    contractor: installer.contractor || undefined,
    contractorId: installer.contractorId || installer.contractor_id || undefined,
    area: installer.area || undefined,
    sessionId: session.sessionId,
    sessionStatus: session.sessionStatus,
    loginAt: session.loginAt,
    lastHeartbeatAt: session.lastHeartbeatAt,
    lastLocationAt: currentLoc?.recordedAt || session.lastLocationAt || null,
    logoutAt: session.logoutAt || null,
    onlineStatus: statusInfo.onlineStatus,
    locationStatus: statusInfo.locationStatus,
    latitude: hasValidCoords ? currentLoc!.latitude : null,
    longitude: hasValidCoords ? currentLoc!.longitude : null,
    accuracy: hasValidCoords ? (currentLoc!.accuracy ?? null) : null,
    speed: hasValidCoords ? (currentLoc!.speed ?? null) : null,
    heading: hasValidCoords ? (currentLoc!.heading ?? null) : null,
    recordedAt: currentLoc?.recordedAt || null,
    hasValidCoordinates: hasValidCoords,
    isActiveLocation: Boolean(
      hasValidCoords &&
      session.sessionStatus === 'active' &&
      statusInfo.onlineStatus === 'Online' &&
      statusInfo.locationStatus === 'Location Fresh' &&
      currentLoc?.isActive !== false
    ),
    secondsSinceHeartbeat: statusInfo.secondsSinceHeartbeat,
    secondsSinceLocation: statusInfo.secondsSinceLocation
  };
}

export function checkInstallerTrackingReadAccess(
  record: { installerId?: string; contractor?: string; contractorId?: string; area?: string },
  viewer: { id: string; role: string; contractor?: string; contractorId?: string; area?: string }
): boolean {
  if (!viewer || !record) return false;
  if (viewer.role === 'super_admin' || viewer.role === 'dispatch') {
    return true;
  }
  if (viewer.role === 'installer') {
    return Boolean(record.installerId && record.installerId === viewer.id);
  }
  if (viewer.role === 'leader') {
    const contrMatch =
      (viewer.contractorId && record.contractorId && viewer.contractorId === record.contractorId) ||
      (viewer.contractor && record.contractor && isContractorMatch(viewer.contractor, record.contractor));
    if (!contrMatch) return false;
    if (viewer.area && viewer.area.trim() !== '') {
      if (!record.area || record.area.trim() === '') return false;
      return isAreaMatch(record.area, viewer.area);
    }
    return true;
  }
  return false;
}

async function resolveTrackingViewForInstaller(
  installerId: string,
  preferredSessionId?: string,
  fallbackInstaller?: {
    id: string;
    name?: string;
    username?: string;
    phone?: string;
    contractor?: string;
    contractorId?: string;
    area?: string;
  }
): Promise<InstallerLiveLocationView | null> {
  const config = await getEffectiveGpsTrackingConfig();
  let installerUser: any = null;
  let session: InstallerSessionRecord | null = null;
  let currentLoc: InstallerCurrentLocationRecord | null = null;

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const [{ data: uRow }, { data: sRows, error: sErr }, { data: cRow, error: cErr }] = await Promise.all([
          client.from('users').select('*').eq('id', installerId).maybeSingle(),
          client
            .from('installer_sessions')
            .select('*')
            .eq('installer_id', installerId)
            .order('login_at', { ascending: false })
            .limit(5),
          client
            .from('installer_current_locations')
            .select('*')
            .eq('installer_id', installerId)
            .maybeSingle()
        ]);
        if (uRow) {
          const p = uRow.payload && typeof uRow.payload === 'object' ? uRow.payload : {};
          installerUser = {
            id: uRow.id,
            name: uRow.name || p.name,
            username: uRow.username || p.username,
            phone: uRow.phone || p.phone,
            contractor: uRow.contractor || p.contractor,
            contractorId: uRow.contractor_id || p.contractorId,
            area: uRow.area || p.area
          };
        }
        if (!sErr && Array.isArray(sRows) && sRows.length > 0) {
          const picked =
            (preferredSessionId ? sRows.find(r => r.session_id === preferredSessionId) : null) ||
            sRows.find(r => r.session_status === 'active') ||
            sRows[0];
          if (picked) session = mapRowToInstallerSession(picked);
        }
        if (!cErr && cRow) {
          currentLoc = mapRowToCurrentLocation(cRow);
        }
      } catch (err: any) {
        console.warn('[InstallerGPS] resolveTrackingViewForInstaller Supabase fallback:', err?.message || err);
      }
    }
  }

  if (!installerUser) {
    installerUser = db.users.find(u => u.id === installerId) || fallbackInstaller || null;
  }

  const stores = ensureLocalTrackingStores();
  if (!session) {
    const candidates = stores.sessions
      .filter(s => s.installerId === installerId)
      .sort((a, b) => new Date(b.loginAt).getTime() - new Date(a.loginAt).getTime());
    session =
      (preferredSessionId ? candidates.find(s => s.sessionId === preferredSessionId) : null) ||
      candidates.find(s => s.sessionStatus === 'active') ||
      candidates[0] ||
      null;
  }
  if (!currentLoc) {
    currentLoc = stores.currentLocations.find(c => c.installerId === installerId) || null;
  }

  if (!installerUser || !session) return null;
  return buildInstallerLiveLocationView(installerUser, session, currentLoc, config);
}

export type TrackingSessionErrorCode =
  | 'TRACKING_SESSION_INSERT_FAILED'
  | 'TRACKING_SESSION_INIT_FAILED'
  | 'RLS_PERMISSION_DENIED'
  | 'SCHEMA_NOT_INITIALIZED'
  | 'MONITORING_SYNC_FAILED'
  | 'GPS_COORDINATE_INVALID'
  | 'DATABASE_UNAVAILABLE';

export interface TrackingPgDiagnostic {
  code: string | null;
  message: string;
  details: string | null;
  hint: string | null;
}

export interface CreateInstallerTrackingSessionResult {
  success: boolean;
  session: InstallerSessionRecord | null;
  code?: TrackingSessionErrorCode;
  message?: string;
  failedOperation?: string;
  pgError?: TrackingPgDiagnostic;
}

function extractPgDiagnostic(err: any): TrackingPgDiagnostic {
  return {
    code: err?.code !== undefined && err?.code !== null ? String(err.code) : null,
    message: err?.message ? String(err.message) : String(err || 'Database error'),
    details: err?.details ? String(err.details) : null,
    hint: err?.hint ? String(err.hint) : null
  };
}

function classifyTrackingDbFailure(
  err: any,
  defaultCode: TrackingSessionErrorCode,
  failedOperation: string
): {
  code: TrackingSessionErrorCode;
  message: string;
  failedOperation: string;
  pgError: TrackingPgDiagnostic;
} {
  const pgError = extractPgDiagnostic(err);
  const pgCode = (pgError.code || '').toUpperCase();
  const msgLower = pgError.message.toLowerCase();

  let code: TrackingSessionErrorCode = defaultCode;
  if (
    pgCode === '42501' ||
    msgLower.includes('row-level security') ||
    msgLower.includes('permission denied')
  ) {
    code = 'RLS_PERMISSION_DENIED';
  } else if (
    pgCode === '42P01' ||
    pgCode === '42703' ||
    pgCode === 'PGRST205' ||
    pgCode === 'PGRST202' ||
    msgLower.includes('does not exist') ||
    msgLower.includes('schema cache')
  ) {
    code = 'SCHEMA_NOT_INITIALIZED';
  }

  let message: string;
  if (code === 'RLS_PERMISSION_DENIED') {
    message = `Akses database PostgreSQL ditolak oleh kebijakan RLS/privileges (${pgError.code || '42501'}): ${pgError.message}`;
  } else if (code === 'SCHEMA_NOT_INITIALIZED') {
    message = `Skema tabel/RPC Live GPS Installer belum tersedia pada Supabase PostgreSQL (${pgError.code || 'SCHEMA_MISSING'}): ${pgError.message}`;
  } else if (code === 'MONITORING_SYNC_FAILED') {
    message = `Gagal menyinkronkan koordinat GPS ke Monitoring Maps pada database PostgreSQL${pgError.code ? ` (${pgError.code})` : ''}: ${pgError.message}`;
  } else if (code === 'TRACKING_SESSION_INSERT_FAILED') {
    message = `Gagal menyimpan sesi GPS Installer ke tabel installer_sessions${pgError.code ? ` (${pgError.code})` : ''}: ${pgError.message}`;
  } else {
    message = `Gagal menginisialisasi sesi GPS Installer pada database authoritative PostgreSQL${pgError.code ? ` (${pgError.code})` : ''}: ${pgError.message}`;
  }

  return {
    code,
    message,
    failedOperation,
    pgError
  };
}

/**
 * Called automatically when an Installer logs in successfully.
 * Supersedes previous active sessions for this Installer (multi-device isolation)
 * so only the active login session's coordinates are tracked without device mixing.
 */
export async function createInstallerTrackingSessionDetailed(params: {
  installer: {
    id: string;
    name: string;
    username: string;
    phone?: string;
    contractor?: string;
    contractorId?: string;
    area?: string;
  };
  sessionId: string;
  deviceId?: string;
  userAgent?: string;
}): Promise<CreateInstallerTrackingSessionResult> {
  if (!isSupabaseMode() && !isLocalJsonModeAllowed()) {
    return {
      success: false,
      session: null,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database authoritative Supabase tidak tersedia.',
      failedOperation: 'CREATE_INSTALLER_TRACKING_SESSION'
    };
  }

  const cleanInstallerId = String(params.installer?.id || '').trim();
  const cleanSessionId = String(params.sessionId || '').trim();
  if (!cleanInstallerId || !cleanSessionId) {
    return {
      success: false,
      session: null,
      code: 'TRACKING_SESSION_INIT_FAILED',
      message: 'Identitas Installer atau sessionId tidak valid untuk inisialisasi sesi tracking GPS.',
      failedOperation: 'VALIDATE_TRACKING_SESSION_INPUT'
    };
  }

  const nowIso = new Date().toISOString();

  // Idempotency guard: if this exact sessionId is already active for this Installer, reuse it without creating duplicates.
  const existingLoad = await loadAuthoritativeInstallerSessionDetailed(cleanSessionId);
  if (
    existingLoad.error &&
    !isLocalJsonModeAllowed()
  ) {
    const failure = classifyTrackingDbFailure(
      existingLoad.error,
      'TRACKING_SESSION_INIT_FAILED',
      'LOOKUP_INSTALLER_SESSION'
    );
    console.error('[InstallerGPS] Failed querying installer_sessions:', {
      installerId: cleanInstallerId,
      sessionId: cleanSessionId,
      ...failure
    });
    return { success: false, session: null, ...failure };
  }

  const existingSameSession = existingLoad.session;
  if (
    existingSameSession &&
    existingSameSession.installerId === cleanInstallerId &&
    existingSameSession.sessionStatus === 'active'
  ) {
    existingSameSession.lastHeartbeatAt = nowIso;
    existingSameSession.onlineStatus = 'Online';
    existingSameSession.updatedAt = nowIso;
    upsertRuntimeSessionCache(existingSameSession);
    if (isSupabaseMode()) {
      const client = getSupabaseBackendClient();
      if (client) {
        try {
          await client
            .from('installer_sessions')
            .update({
              last_heartbeat_at: nowIso,
              online_status: 'Online',
              updated_at: nowIso
            })
            .eq('session_id', cleanSessionId)
            .eq('installer_id', cleanInstallerId);
        } catch {}
      }
    }
    return { success: true, session: existingSameSession };
  }

  const recordId = `inst_sess_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const newSession: InstallerSessionRecord = {
    id: recordId,
    installerId: cleanInstallerId,
    sessionId: cleanSessionId,
    deviceId: params.deviceId,
    userAgent: params.userAgent,
    loginAt: nowIso,
    lastHeartbeatAt: nowIso,
    lastLocationAt: null,
    logoutAt: null,
    onlineStatus: 'Online',
    locationStatus: 'Waiting for GPS',
    sessionStatus: 'active',
    createdAt: nowIso,
    updatedAt: nowIso
  };

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      if (!isLocalJsonModeAllowed()) {
        return {
          success: false,
          session: null,
          code: 'DATABASE_UNAVAILABLE',
          message: 'Koneksi Supabase client backend tidak tersedia.',
          failedOperation: 'INIT_SUPABASE_CLIENT'
        };
      }
    } else {
      try {
        // Supersede older active sessions for same installer so multi-device never mixes coords
        const { error: supersedeErr } = await client
          .from('installer_sessions')
          .update({
            session_status: 'superseded',
            online_status: 'Offline',
            logout_at: nowIso,
            updated_at: nowIso
          })
          .eq('installer_id', cleanInstallerId)
          .eq('session_status', 'active');
        if (supersedeErr) {
          console.warn('[InstallerGPS] Failed superseding prior installer sessions:', supersedeErr.message);
          if (!isLocalJsonModeAllowed()) {
            const supFail = classifyTrackingDbFailure(
              supersedeErr,
              'TRACKING_SESSION_INIT_FAILED',
              'SUPERSEDE_PRIOR_INSTALLER_SESSIONS'
            );
            if (supFail.code === 'RLS_PERMISSION_DENIED' || supFail.code === 'SCHEMA_NOT_INITIALIZED') {
              return { success: false, session: null, ...supFail };
            }
          }
        }

        const { error: insErr } = await client.from('installer_sessions').insert([
          {
            id: newSession.id,
            installer_id: newSession.installerId,
            session_id: newSession.sessionId,
            device_id: newSession.deviceId || null,
            user_agent: newSession.userAgent || null,
            login_at: newSession.loginAt,
            last_heartbeat_at: newSession.lastHeartbeatAt,
            last_location_at: null,
            logout_at: null,
            online_status: 'Online',
            location_status: 'Waiting for GPS',
            session_status: 'active',
            created_at: nowIso,
            updated_at: nowIso
          }
        ]);

        if (insErr) {
          // Concurrency / retry idempotency: if session_id already exists for this installer, reuse cleanly
          if (String(insErr.code || '') === '23505') {
            const retryLoad = await loadAuthoritativeInstallerSessionDetailed(cleanSessionId);
            if (
              retryLoad.session &&
              retryLoad.session.installerId === cleanInstallerId &&
              retryLoad.session.sessionStatus === 'active'
            ) {
              upsertRuntimeSessionCache(retryLoad.session);
              return { success: true, session: retryLoad.session };
            }
          }

          const failure = classifyTrackingDbFailure(
            insErr,
            'TRACKING_SESSION_INSERT_FAILED',
            'INSERT_INSTALLER_SESSION'
          );
          console.error('[InstallerGPS] Failed inserting installer_sessions row:', {
            installerId: cleanInstallerId,
            sessionId: cleanSessionId,
            pgCode: failure.pgError.code,
            pgMessage: failure.pgError.message,
            pgDetails: failure.pgError.details,
            pgHint: failure.pgError.hint
          });
          if (!isLocalJsonModeAllowed()) {
            return { success: false, session: null, ...failure };
          }
        }

        // Keep historical last coordinates inactive until fresh GPS coordinates from this session arrive
        const { error: deactivateLocErr } = await client
          .from('installer_current_locations')
          .update({
            is_active: false,
            location_status: 'Location Stale',
            updated_at: nowIso
          })
          .eq('installer_id', cleanInstallerId);
        if (deactivateLocErr) {
          console.warn('[InstallerGPS] Failed marking prior current location inactive:', deactivateLocErr.message);
        }
      } catch (err: any) {
        const failure = classifyTrackingDbFailure(
          err,
          'TRACKING_SESSION_INIT_FAILED',
          'CREATE_INSTALLER_TRACKING_SESSION'
        );
        console.error('[InstallerGPS] Supabase createInstallerTrackingSession exception:', {
          installerId: cleanInstallerId,
          sessionId: cleanSessionId,
          ...failure
        });
        if (!isLocalJsonModeAllowed()) {
          return { success: false, session: null, ...failure };
        }
      }
    }
  }

  // Mirror in runtime cache so SSE / MonitoringMaps stay in sync with persisted Supabase state
  const stores = ensureLocalTrackingStores();
  stores.sessions.forEach(s => {
    if (s.installerId === cleanInstallerId && s.sessionStatus === 'active') {
      s.sessionStatus = 'superseded';
      s.onlineStatus = 'Offline';
      s.logoutAt = nowIso;
      s.updatedAt = nowIso;
    }
  });
  upsertRuntimeSessionCache(newSession);
  const existingLoc = stores.currentLocations.find(c => c.installerId === cleanInstallerId);
  if (existingLoc) {
    existingLoc.isActive = false;
    existingLoc.locationStatus = 'Location Stale';
    existingLoc.updatedAt = nowIso;
  }

  if (isLocalJsonModeAllowed()) {
    saveDatabaseToDisk();
  }

  const view = await resolveTrackingViewForInstaller(cleanInstallerId, cleanSessionId, params.installer);
  if (view) {
    broadcastSupabaseChange('installer_tracking', 'UPSERT', view);
  }

  return { success: true, session: newSession };
}

export async function createInstallerTrackingSession(params: {
  installer: {
    id: string;
    name: string;
    username: string;
    phone?: string;
    contractor?: string;
    contractorId?: string;
    area?: string;
  };
  sessionId: string;
  deviceId?: string;
  userAgent?: string;
}): Promise<InstallerSessionRecord | null> {
  const res = await createInstallerTrackingSessionDetailed(params);
  return res.session;
}

export async function ensureInstallerTrackingSession(params: {
  installer: {
    id: string;
    name: string;
    username: string;
    phone?: string;
    contractor?: string;
    contractorId?: string;
    area?: string;
  };
  sessionId: string;
  deviceId?: string;
  userAgent?: string;
}): Promise<{
  success: boolean;
  session: InstallerSessionRecord | null;
  view: InstallerLiveLocationView | null;
  code?: TrackingSessionErrorCode;
  message?: string;
  failedOperation?: string;
  pgError?: TrackingPgDiagnostic;
}> {
  const loaded = await loadAuthoritativeInstallerSessionDetailed(params.sessionId);
  if (loaded.error && !isLocalJsonModeAllowed()) {
    const failure = classifyTrackingDbFailure(
      loaded.error,
      'TRACKING_SESSION_INIT_FAILED',
      'LOOKUP_INSTALLER_SESSION'
    );
    return {
      success: false,
      session: null,
      view: null,
      ...failure
    };
  }
  const existing = loaded.session;
  if (existing && existing.installerId === params.installer.id && existing.sessionStatus === 'active') {
    const view = await resolveTrackingViewForInstaller(params.installer.id, params.sessionId, params.installer);
    return { success: true, session: existing, view };
  }
  const created = await createInstallerTrackingSessionDetailed(params);
  if (!created.success || !created.session) {
    return {
      success: false,
      session: null,
      view: null,
      code: created.code || 'TRACKING_SESSION_INIT_FAILED',
      message: created.message || 'Gagal menginisialisasi sesi Live GPS Installer.',
      failedOperation: created.failedOperation || 'CREATE_INSTALLER_TRACKING_SESSION',
      pgError: created.pgError
    };
  }
  const view = await resolveTrackingViewForInstaller(params.installer.id, params.sessionId, params.installer);
  return { success: true, session: created.session, view };
}

/**
 * Rebinds an already GPS-verified active Installer tracking session to a rotated auth session ID
 * (e.g., when completing login after pre-login GPS verification or page refresh) without inserting
 * a duplicate row in installer_sessions.
 */
export async function rebindVerifiedTrackingSessionId(params: {
  installerId: string;
  previousSessionId: string;
  newSessionId: string;
}): Promise<InstallerSessionRecord | null> {
  const prevId = String(params.previousSessionId || '').trim();
  const nextId = String(params.newSessionId || '').trim();
  if (!prevId || !nextId) return null;

  const existing = await loadAuthoritativeInstallerSession(prevId);
  if (!existing || existing.installerId !== params.installerId || existing.sessionStatus !== 'active') {
    return null;
  }
  const hasLocationTimestamp = Boolean(
    existing.lastLocationAt && !Number.isNaN(new Date(existing.lastLocationAt).getTime())
  );
  if (!hasLocationTimestamp || existing.locationStatus !== 'Location Fresh') {
    return null;
  }

  if (prevId === nextId) {
    return existing;
  }

  const nowIso = new Date().toISOString();

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { error: sessErr } = await client
          .from('installer_sessions')
          .update({
            session_id: nextId,
            last_heartbeat_at: nowIso,
            online_status: 'Online',
            updated_at: nowIso
          })
          .eq('session_id', prevId)
          .eq('installer_id', params.installerId)
          .eq('session_status', 'active');
        if (sessErr) {
          console.warn('[InstallerGPS] Failed rebinding installer_sessions session_id:', sessErr.message);
          if (!isLocalJsonModeAllowed()) return null;
        }
        await client
          .from('installer_current_locations')
          .update({
            session_id: nextId,
            updated_at: nowIso
          })
          .eq('installer_id', params.installerId)
          .eq('session_id', prevId);
      } catch (err: any) {
        console.warn('[InstallerGPS] rebindVerifiedTrackingSessionId warning:', err?.message || err);
        if (!isLocalJsonModeAllowed()) return null;
      }
    }
  }

  const stores = ensureLocalTrackingStores();
  const s = stores.sessions.find(
    row => row.sessionId === prevId && row.installerId === params.installerId && row.sessionStatus === 'active'
  );
  if (s) {
    s.sessionId = nextId;
    s.lastHeartbeatAt = nowIso;
    s.onlineStatus = 'Online';
    s.updatedAt = nowIso;
  } else {
    upsertRuntimeSessionCache({
      ...existing,
      sessionId: nextId,
      lastHeartbeatAt: nowIso,
      onlineStatus: 'Online',
      updatedAt: nowIso
    });
  }
  const curLoc = stores.currentLocations.find(
    row => row.installerId === params.installerId && row.sessionId === prevId
  );
  if (curLoc) {
    curLoc.sessionId = nextId;
    curLoc.updatedAt = nowIso;
  }

  if (isLocalJsonModeAllowed()) {
    saveDatabaseToDisk();
  }

  const updated = (await loadAuthoritativeInstallerSession(nextId)) || {
    ...existing,
    sessionId: nextId,
    lastHeartbeatAt: nowIso,
    onlineStatus: 'Online',
    updatedAt: nowIso
  };
  const view = await resolveTrackingViewForInstaller(params.installerId, nextId);
  if (view) {
    broadcastSupabaseChange('installer_tracking', 'UPSERT', view);
  }
  return updated;
}

/**
 * Ends Installer GPS tracking session upon logout or session revocation.
 * Historical last coordinates are preserved with is_active = false and never served as live.
 */
export async function endInstallerTrackingSession(params: {
  installerId?: string;
  sessionId?: string;
  reason?: 'ended' | 'expired' | 'superseded';
}): Promise<boolean> {
  const { installerId, sessionId, reason = 'ended' } = params;
  if (!installerId && !sessionId) return false;
  if (!isSupabaseMode() && !isLocalJsonModeAllowed()) return false;

  const nowIso = new Date().toISOString();
  let resolvedInstallerId = installerId;

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        let query = client
          .from('installer_sessions')
          .update({
            session_status: reason,
            online_status: 'Offline',
            logout_at: nowIso,
            updated_at: nowIso
          })
          .eq('session_status', 'active');

        if (sessionId) {
          query = query.eq('session_id', sessionId);
        } else if (installerId) {
          query = query.eq('installer_id', installerId);
        }

        const { data } = await query.select('installer_id');
        if (!resolvedInstallerId && Array.isArray(data) && data[0]?.installer_id) {
          resolvedInstallerId = data[0].installer_id;
        }

        if (resolvedInstallerId) {
          await client
            .from('installer_current_locations')
            .update({
              is_active: false,
              location_status: 'Location Stale',
              updated_at: nowIso
            })
            .eq('installer_id', resolvedInstallerId);
        }
      } catch (err: any) {
        console.warn('[InstallerGPS] Supabase endInstallerTrackingSession warning:', err?.message || err);
      }
    }
  }

  // Update runtime mirror cache cleanly
  const stores = ensureLocalTrackingStores();
  stores.sessions.forEach(s => {
    const matchSession = sessionId ? s.sessionId === sessionId : false;
    const matchInstaller = installerId ? s.installerId === installerId : false;
    if ((matchSession || (!sessionId && matchInstaller)) && s.sessionStatus === 'active') {
      s.sessionStatus = reason;
      s.onlineStatus = 'Offline';
      s.logoutAt = nowIso;
      s.updatedAt = nowIso;
      if (!resolvedInstallerId) resolvedInstallerId = s.installerId;
    }
  });
  if (resolvedInstallerId) {
    const existingLoc = stores.currentLocations.find(c => c.installerId === resolvedInstallerId);
    if (existingLoc) {
      existingLoc.isActive = false;
      existingLoc.locationStatus = 'Location Stale';
      existingLoc.updatedAt = nowIso;
    }
  }

  if (isLocalJsonModeAllowed()) {
    saveDatabaseToDisk();
  }

  if (resolvedInstallerId) {
    const view = await resolveTrackingViewForInstaller(resolvedInstallerId, sessionId);
    if (view) {
      broadcastSupabaseChange('installer_tracking', 'UPSERT', view);
    }
  }

  return true;
}

async function loadAuthoritativeInstallerSessionDetailed(
  sessionId: string
): Promise<{ session: InstallerSessionRecord | null; error?: any }> {
  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data, error } = await client
          .from('installer_sessions')
          .select('*')
          .eq('session_id', sessionId)
          .maybeSingle();
        if (error) {
          return { session: null, error };
        }
        if (data) {
          const mapped = mapRowToInstallerSession(data);
          upsertRuntimeSessionCache(mapped);
          return { session: mapped };
        }
        return { session: null };
      } catch (err: any) {
        return { session: null, error: err };
      }
    }
  }
  const stores = ensureLocalTrackingStores();
  return { session: stores.sessions.find(s => s.sessionId === sessionId) || null };
}

async function loadAuthoritativeInstallerSession(
  sessionId: string
): Promise<InstallerSessionRecord | null> {
  const res = await loadAuthoritativeInstallerSessionDetailed(sessionId);
  return res.session;
}

function validateSessionOwnershipAndActive(
  session: InstallerSessionRecord | null,
  installerId: string
): { valid: true; session: InstallerSessionRecord } | { valid: false; status: number; code: string; message: string } {
  if (!session) {
    return {
      valid: false,
      status: 404,
      code: 'TRACKING_SESSION_NOT_FOUND',
      message: 'Sesi tracking Installer tidak ditemukan atau telah berakhir.'
    };
  }
  if (session.installerId !== installerId) {
    return {
      valid: false,
      status: 403,
      code: 'SESSION_OWNER_MISMATCH',
      message: 'Akses Ditolak: Session ID bukan milik akun Installer yang sedang terautentikasi.'
    };
  }
  if (session.sessionStatus !== 'active') {
    return {
      valid: false,
      status: 409,
      code: `SESSION_${session.sessionStatus.toUpperCase()}`,
      message: `Sesi tracking sudah tidak aktif (${session.sessionStatus}). Pembaruan lokasi ditolak.`
    };
  }
  return { valid: true, session };
}

export async function checkInstallerSessionGpsAccess(
  user?: { id: string; role: string } | null,
  session?: { sessionId?: string } | null
): Promise<{
  allowed: boolean;
  hasTrackingSession: boolean;
  gpsVerified: boolean;
  locationStatus?: InstallerLocationStatus;
  lastLocationAt?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
}> {
  if (!user || user.role !== 'installer') {
    return { allowed: true, hasTrackingSession: false, gpsVerified: true };
  }
  const sessionId = String(session?.sessionId || '').trim();
  if (!sessionId) {
    return {
      allowed: false,
      hasTrackingSession: false,
      gpsVerified: false,
      locationStatus: 'Waiting for GPS'
    };
  }

  const existing = await loadAuthoritativeInstallerSession(sessionId);
  if (!existing) {
    return {
      allowed: false,
      hasTrackingSession: false,
      gpsVerified: false,
      locationStatus: 'Waiting for GPS'
    };
  }

  if (existing.installerId !== user.id || existing.sessionStatus !== 'active') {
    return {
      allowed: false,
      hasTrackingSession: true,
      gpsVerified: false,
      locationStatus: existing.locationStatus
    };
  }

  const blockedStatuses: ReadonlySet<InstallerLocationStatus> = new Set([
    'Permission Denied',
    'GPS Disabled',
    'Waiting for GPS',
    'No Signal'
  ]);
  const hasLocationTimestamp = Boolean(
    existing.lastLocationAt && !Number.isNaN(new Date(existing.lastLocationAt).getTime())
  );
  const gpsVerified = Boolean(hasLocationTimestamp && !blockedStatuses.has(existing.locationStatus));

  let latitude: number | null = null;
  let longitude: number | null = null;
  let accuracy: number | null = null;

  if (gpsVerified) {
    let currentLoc: InstallerCurrentLocationRecord | null = null;
    if (isSupabaseMode()) {
      const client = getSupabaseBackendClient();
      if (client) {
        try {
          const { data, error } = await client
            .from('installer_current_locations')
            .select('*')
            .eq('installer_id', user.id)
            .maybeSingle();
          if (!error && data) {
            currentLoc = mapRowToCurrentLocation(data);
          }
        } catch {}
      }
    }
    if (!currentLoc) {
      const stores = ensureLocalTrackingStores();
      currentLoc = stores.currentLocations.find(c => c.installerId === user.id) || null;
    }
    if (currentLoc && isValidLiveGpsCoordinate(currentLoc.latitude, currentLoc.longitude)) {
      latitude = currentLoc.latitude;
      longitude = currentLoc.longitude;
      accuracy = currentLoc.accuracy ?? null;
    }
  }

  return {
    allowed: gpsVerified,
    hasTrackingSession: true,
    gpsVerified,
    locationStatus: existing.locationStatus,
    lastLocationAt: existing.lastLocationAt || null,
    latitude,
    longitude,
    accuracy
  };
}

export async function recordInstallerLocationStatusUpdate(params: {
  installer: {
    id: string;
    role: string;
    name?: string;
    username?: string;
    phone?: string;
    contractor?: string;
    contractorId?: string;
    area?: string;
  };
  sessionId: string;
  locationStatus: InstallerLocationStatus;
  allowSessionAutoCreate?: boolean;
}): Promise<{
  success: boolean;
  status?: number;
  code?: string;
  message?: string;
  view?: InstallerLiveLocationView | null;
}> {
  if (!VALID_LOCATION_STATUSES.has(params.locationStatus)) {
    return {
      success: false,
      status: 400,
      code: 'INVALID_LOCATION_STATUS',
      message: 'Status lokasi GPS tidak valid.'
    };
  }

  let existing = await loadAuthoritativeInstallerSession(params.sessionId);
  if (!existing && params.allowSessionAutoCreate) {
    existing = await createInstallerTrackingSession({
      installer: {
        id: params.installer.id,
        name: params.installer.name || params.installer.username || 'Installer',
        username: params.installer.username || params.installer.id,
        phone: params.installer.phone,
        contractor: params.installer.contractor,
        contractorId: params.installer.contractorId,
        area: params.installer.area
      },
      sessionId: params.sessionId
    });
  }
  const check = validateSessionOwnershipAndActive(existing, params.installer.id);
  if (check.valid === false) {
    return { success: false, status: check.status, code: check.code, message: check.message };
  }

  const nowIso = new Date().toISOString();

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { error: sessErr } = await client
          .from('installer_sessions')
          .update({
            last_heartbeat_at: nowIso,
            online_status: 'Online',
            location_status: params.locationStatus,
            updated_at: nowIso
          })
          .eq('session_id', params.sessionId)
          .eq('installer_id', params.installer.id);
        if (sessErr) {
          console.warn('[InstallerGPS] Failed updating installer_sessions fault status:', sessErr.message);
        }

        if (EXPLICIT_FAULT_LOCATION_STATUSES.has(params.locationStatus)) {
          const { error: locErr } = await client
            .from('installer_current_locations')
            .update({
              location_status: params.locationStatus,
              is_active: false,
              updated_at: nowIso
            })
            .eq('installer_id', params.installer.id);
          if (locErr) {
            console.warn('[InstallerGPS] Failed updating installer_current_locations fault status:', locErr.message);
          }
        }
      } catch (err: any) {
        console.warn('[InstallerGPS] recordLocationStatusFault Supabase error:', err?.message || err);
      }
    }
  }

  const stores = ensureLocalTrackingStores();
  const s = stores.sessions.find(
    row => row.sessionId === params.sessionId && row.installerId === params.installer.id
  );
  if (s) {
    s.lastHeartbeatAt = nowIso;
    s.onlineStatus = 'Online';
    s.locationStatus = params.locationStatus;
    s.updatedAt = nowIso;
  }
  if (EXPLICIT_FAULT_LOCATION_STATUSES.has(params.locationStatus)) {
    const c = stores.currentLocations.find(row => row.installerId === params.installer.id);
    if (c) {
      c.locationStatus = params.locationStatus;
      c.isActive = false;
      c.updatedAt = nowIso;
    }
  }
  if (isLocalJsonModeAllowed()) {
    saveDatabaseToDisk();
  }

  const view = await resolveTrackingViewForInstaller(params.installer.id, params.sessionId, params.installer);
  if (view) {
    broadcastSupabaseChange('installer_tracking', 'UPSERT', view);
  }
  return { success: true, view };
}

export async function recordInstallerHeartbeat(params: {
  installer: {
    id: string;
    role: string;
    name?: string;
    username?: string;
    phone?: string;
    contractor?: string;
    contractorId?: string;
    area?: string;
  };
  sessionId: string;
  locationStatusHint?: InstallerLocationStatus;
  allowSessionAutoCreate?: boolean;
}): Promise<{
  success: boolean;
  status?: number;
  code?: string;
  message?: string;
  view?: InstallerLiveLocationView | null;
}> {
  let existing = await loadAuthoritativeInstallerSession(params.sessionId);
  if (!existing && params.allowSessionAutoCreate) {
    existing = await createInstallerTrackingSession({
      installer: {
        id: params.installer.id,
        name: params.installer.name || params.installer.username || 'Installer',
        username: params.installer.username || params.installer.id,
        phone: params.installer.phone,
        contractor: params.installer.contractor,
        contractorId: params.installer.contractorId,
        area: params.installer.area
      },
      sessionId: params.sessionId
    });
  }
  const check = validateSessionOwnershipAndActive(existing, params.installer.id);
  if (check.valid === false) {
    return { success: false, status: check.status, code: check.code, message: check.message };
  }

  const config = await getEffectiveGpsTrackingConfig();
  const nowIso = new Date().toISOString();
  let currentLoc: InstallerCurrentLocationRecord | null = null;

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data, error } = await client
          .from('installer_current_locations')
          .select('*')
          .eq('installer_id', params.installer.id)
          .maybeSingle();
        if (!error && data) currentLoc = mapRowToCurrentLocation(data);
      } catch {}
    }
  }
  if (!currentLoc) {
    const stores = ensureLocalTrackingStores();
    currentLoc = stores.currentLocations.find(c => c.installerId === params.installer.id) || null;
  }

  const nextSession: InstallerSessionRecord = {
    ...check.session,
    lastHeartbeatAt: nowIso,
    onlineStatus: 'Online',
    locationStatus:
      params.locationStatusHint && VALID_LOCATION_STATUSES.has(params.locationStatusHint)
        ? params.locationStatusHint
        : check.session.locationStatus
  };

  const evaluated = computeEffectiveTrackingStatuses(nextSession, currentLoc, config, Date.now());

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { error: hbErr } = await client
          .from('installer_sessions')
          .update({
            last_heartbeat_at: nowIso,
            online_status: 'Online',
            location_status: evaluated.locationStatus,
            updated_at: nowIso
          })
          .eq('session_id', params.sessionId)
          .eq('installer_id', params.installer.id);
        if (hbErr) {
          console.warn('[InstallerGPS] Failed updating heartbeat in installer_sessions:', hbErr.message);
        }
      } catch (err: any) {
        console.warn('[InstallerGPS] recordInstallerHeartbeat Supabase error:', err?.message || err);
      }
    }
  }

  const stores = ensureLocalTrackingStores();
  const s = stores.sessions.find(
    row => row.sessionId === params.sessionId && row.installerId === params.installer.id
  );
  if (s) {
    s.lastHeartbeatAt = nowIso;
    s.onlineStatus = 'Online';
    s.locationStatus = evaluated.locationStatus;
    s.updatedAt = nowIso;
  }
  if (isLocalJsonModeAllowed()) {
    saveDatabaseToDisk();
  }

  const view = await resolveTrackingViewForInstaller(params.installer.id, params.sessionId, params.installer);
  if (view) {
    broadcastSupabaseChange('installer_tracking', 'UPSERT', view);
  }
  return { success: true, view };
}

export interface LiveLocationPointInput {
  sessionId: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  timestamp?: string | number;
}

export async function recordInstallerLocationUpdate(params: {
  installer: {
    id: string;
    role: string;
    name?: string;
    username?: string;
    phone?: string;
    contractor?: string;
    contractorId?: string;
    area?: string;
  };
  point: LiveLocationPointInput;
  suppressBroadcast?: boolean;
  allowSessionAutoCreate?: boolean;
  requireFreshVerification?: boolean;
}): Promise<{
  success: boolean;
  deduplicated?: boolean;
  status?: number;
  code?: string;
  message?: string;
  failedOperation?: string;
  pgError?: TrackingPgDiagnostic;
  view?: InstallerLiveLocationView | null;
}> {
  const { installer, point, suppressBroadcast, requireFreshVerification } = params;

  if (!isValidLiveGpsCoordinate(point.latitude, point.longitude)) {
    return {
      success: false,
      status: 400,
      code: 'GPS_COORDINATE_INVALID',
      message: 'Koordinat GPS tidak valid (di luar rentang atau Null Island 0,0 ditolak).',
      failedOperation: 'VALIDATE_GPS_COORDINATES'
    };
  }

  const config = await getEffectiveGpsTrackingConfig();
  if (!config.enabled) {
    return {
      success: false,
      status: 403,
      code: 'GPS_TRACKING_DISABLED',
      message: 'Fitur Live GPS Tracking sedang dinonaktifkan oleh Superadmin.'
    };
  }

  const sessionLoad = await loadAuthoritativeInstallerSessionDetailed(point.sessionId);
  if (sessionLoad.error && !isLocalJsonModeAllowed()) {
    const failure = classifyTrackingDbFailure(
      sessionLoad.error,
      'MONITORING_SYNC_FAILED',
      'LOOKUP_INSTALLER_SESSION'
    );
    return {
      success: false,
      status: failure.code === 'RLS_PERMISSION_DENIED' ? 403 : 503,
      ...failure
    };
  }

  let existingSession = sessionLoad.session;
  if (!existingSession && params.allowSessionAutoCreate) {
    const createdRes = await createInstallerTrackingSessionDetailed({
      installer: {
        id: installer.id,
        name: installer.name || installer.username || 'Installer',
        username: installer.username || installer.id,
        phone: installer.phone,
        contractor: installer.contractor,
        contractorId: installer.contractorId,
        area: installer.area
      },
      sessionId: point.sessionId
    });
    if (!createdRes.success && !isLocalJsonModeAllowed()) {
      return {
        success: false,
        status: createdRes.code === 'RLS_PERMISSION_DENIED' ? 403 : 503,
        code: createdRes.code || 'TRACKING_SESSION_INIT_FAILED',
        message: createdRes.message || 'Gagal menginisialisasi sesi tracking Installer.',
        failedOperation: createdRes.failedOperation,
        pgError: createdRes.pgError
      };
    }
    existingSession = createdRes.session;
  }
  const check = validateSessionOwnershipAndActive(existingSession, installer.id);
  if (check.valid === false) {
    return { success: false, status: check.status, code: check.code, message: check.message };
  }

  const lat = Number(point.latitude.toFixed(7));
  const lng = Number(point.longitude.toFixed(7));
  const acc =
    typeof point.accuracy === 'number' && Number.isFinite(point.accuracy) && point.accuracy >= 0
      ? Math.round(point.accuracy)
      : null;
  const speed =
    typeof point.speed === 'number' && Number.isFinite(point.speed) && point.speed >= 0
      ? Number(point.speed.toFixed(2))
      : null;
  const heading =
    typeof point.heading === 'number' && Number.isFinite(point.heading) && point.heading >= 0
      ? Number(point.heading.toFixed(1))
      : null;

  const hasProvidedTimestamp =
    point.timestamp !== undefined &&
    point.timestamp !== null &&
    String(point.timestamp).trim() !== '';
  const parsedTimestampDate = hasProvidedTimestamp ? parseGpsPointTimestamp(point.timestamp) : null;
  if (requireFreshVerification && hasProvidedTimestamp) {
    if (!parsedTimestampDate) {
      return {
        success: false,
        status: 400,
        code: 'INVALID_GPS_TIMESTAMP',
        message: 'Timestamp koordinat GPS tidak valid.'
      };
    }
    const ageMs = Date.now() - parsedTimestampDate.getTime();
    if (ageMs < -60_000) {
      return {
        success: false,
        status: 400,
        code: 'INVALID_GPS_TIMESTAMP',
        message: 'Timestamp koordinat GPS mendahului waktu server secara tidak wajar.'
      };
    }
    if (ageMs > 120_000) {
      return {
        success: false,
        status: 400,
        code: 'STALE_GPS_COORDINATES',
        message: 'Koordinat GPS sudah usang. Ambil ulang koordinat perangkat yang baru.'
      };
    }
  }
  const recordedIso = parsedTimestampDate
    ? parsedTimestampDate.toISOString()
    : new Date().toISOString();
  const nowIso = new Date().toISOString();

  // Check current location for deduplication & distance delta for history insertion
  let prevCurrent: InstallerCurrentLocationRecord | null = null;
  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data, error } = await client
          .from('installer_current_locations')
          .select('*')
          .eq('installer_id', installer.id)
          .maybeSingle();
        if (!error && data) prevCurrent = mapRowToCurrentLocation(data);
      } catch {}
    }
  }
  if (!prevCurrent) {
    const stores = ensureLocalTrackingStores();
    prevCurrent = stores.currentLocations.find(c => c.installerId === installer.id) || null;
  }

  // Exact replay deduplication check (same coords + same timestamp + active)
  if (
    prevCurrent &&
    prevCurrent.isActive &&
    prevCurrent.sessionId === point.sessionId &&
    prevCurrent.latitude !== null &&
    prevCurrent.longitude !== null &&
    Math.abs(prevCurrent.latitude - lat) < 0.000001 &&
    Math.abs(prevCurrent.longitude - lng) < 0.000001 &&
    prevCurrent.recordedAt === recordedIso
  ) {
    const view = await resolveTrackingViewForInstaller(installer.id, point.sessionId, installer);
    return { success: true, deduplicated: true, view };
  }

  const movedMeters =
    prevCurrent && prevCurrent.latitude !== null && prevCurrent.longitude !== null
      ? calculateHaversineMeters(prevCurrent.latitude, prevCurrent.longitude, lat, lng)
      : Infinity;
  const shouldInsertHistory =
    !prevCurrent ||
    !prevCurrent.isActive ||
    prevCurrent.sessionId !== point.sessionId ||
    movedMeters >= Math.max(1, config.minDistanceMeters);

  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      const { error: rpcErr } = await client.rpc('upsert_installer_live_location', {
        p_installer_id: installer.id,
        p_session_id: point.sessionId,
        p_latitude: lat,
        p_longitude: lng,
        p_accuracy: acc,
        p_speed: speed,
        p_heading: heading,
        p_recorded_at: recordedIso,
        p_record_history: shouldInsertHistory
      });

      if (rpcErr) {
        const rpcMsg = String(rpcErr.message || '');
        if (rpcMsg.includes('INVALID_GPS_COORDINATES') && !isLocalJsonModeAllowed()) {
          return {
            success: false,
            status: 400,
            code: 'GPS_COORDINATE_INVALID',
            message: 'Koordinat GPS ditolak oleh validasi database PostgreSQL.',
            failedOperation: 'RPC_UPSERT_INSTALLER_LIVE_LOCATION',
            pgError: extractPgDiagnostic(rpcErr)
          };
        }
        if (rpcMsg.includes('SESSION_OWNER_MISMATCH') && !isLocalJsonModeAllowed()) {
          return {
            success: false,
            status: 403,
            code: 'SESSION_OWNER_MISMATCH',
            message: 'Sesi GPS bukan milik akun Installer yang sedang login.',
            failedOperation: 'RPC_UPSERT_INSTALLER_LIVE_LOCATION',
            pgError: extractPgDiagnostic(rpcErr)
          };
        }
        if (rpcMsg.includes('SESSION_INACTIVE_') && !isLocalJsonModeAllowed()) {
          return {
            success: false,
            status: 409,
            code: 'SESSION_ENDED',
            message: 'Sesi GPS sudah tidak aktif di database PostgreSQL.',
            failedOperation: 'RPC_UPSERT_INSTALLER_LIVE_LOCATION',
            pgError: extractPgDiagnostic(rpcErr)
          };
        }

        // Fallback explicit atomic sequence if RPC isn't migrated yet
        const { error: sessFallbackErr } = await client
          .from('installer_sessions')
          .update({
            last_heartbeat_at: nowIso,
            last_location_at: recordedIso,
            online_status: 'Online',
            location_status: 'Location Fresh',
            updated_at: nowIso
          })
          .eq('session_id', point.sessionId)
          .eq('installer_id', installer.id);

        const { error: locFallbackErr } = await client.from('installer_current_locations').upsert(
          [
            {
              id: `icl_${installer.id}`,
              installer_id: installer.id,
              session_id: point.sessionId,
              latitude: lat,
              longitude: lng,
              accuracy: acc,
              speed,
              heading,
              recorded_at: recordedIso,
              location_status: 'Location Fresh',
              is_active: true,
              updated_at: nowIso
            }
          ],
          { onConflict: 'installer_id' }
        );

        if ((sessFallbackErr || locFallbackErr) && !isLocalJsonModeAllowed()) {
          const primaryDbErr = locFallbackErr || sessFallbackErr || rpcErr;
          const failure = classifyTrackingDbFailure(
            primaryDbErr,
            'MONITORING_SYNC_FAILED',
            'UPSERT_INSTALLER_LIVE_LOCATION'
          );
          console.error('[InstallerGPS] Fallback DB persistence failed:', {
            rpcError: rpcErr?.message,
            sessionError: sessFallbackErr?.message,
            locationError: locFallbackErr?.message,
            pgCode: failure.pgError.code
          });
          return {
            success: false,
            status: failure.code === 'RLS_PERMISSION_DENIED' ? 403 : 503,
            ...failure
          };
        }

        if (shouldInsertHistory) {
          const { error: histErr } = await client.from('installer_location_history').insert([
            {
              id: `ilh_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
              installer_id: installer.id,
              session_id: point.sessionId,
              latitude: lat,
              longitude: lng,
              accuracy: acc,
              speed,
              heading,
              recorded_at: recordedIso,
              created_at: nowIso
            }
          ]);
          if (histErr) {
            console.warn('[InstallerGPS] Failed inserting location history:', histErr.message);
          }
        }
      }

      // Opportunistic retention cleanup (await in serverless so invocation never freezes mid-RPC)
      const isServerless = Boolean(
        process.env.VERCEL === '1' || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME
      );
      const cleanupPromise = Promise.resolve(
        client.rpc('cleanup_expired_installer_location_history', {
          p_retention_days: config.historyRetentionDays
        })
      ).then(({ error: cleanupErr }) => {
        if (cleanupErr) {
          console.warn('[InstallerGPS] Location history retention cleanup warning:', cleanupErr.message);
        }
      }).catch((err: any) => {
        console.warn('[InstallerGPS] Location history retention cleanup exception:', err?.message || err);
      });
      if (isServerless) {
        await cleanupPromise;
      }
    }
  }

  // Always update runtime cache mirror so MonitoringMaps + SSE work seamlessly
  const stores = ensureLocalTrackingStores();
  const s = stores.sessions.find(
    row => row.sessionId === point.sessionId && row.installerId === installer.id
  );
  if (s) {
    s.lastHeartbeatAt = nowIso;
    if (!s.lastLocationAt || new Date(recordedIso).getTime() >= new Date(s.lastLocationAt).getTime()) {
      s.lastLocationAt = recordedIso;
    }
    s.onlineStatus = 'Online';
    s.locationStatus = 'Location Fresh';
    s.updatedAt = nowIso;
  }

  const existingCurrentIdx = stores.currentLocations.findIndex(
    c => c.installerId === installer.id
  );
  const shouldReplaceCurrent =
    existingCurrentIdx < 0 ||
    !stores.currentLocations[existingCurrentIdx].isActive ||
    new Date(recordedIso).getTime() >=
      new Date(stores.currentLocations[existingCurrentIdx].recordedAt).getTime();

  if (shouldReplaceCurrent) {
    const nextCurrent: InstallerCurrentLocationRecord = {
      id: `icl_${installer.id}`,
      installerId: installer.id,
      sessionId: point.sessionId,
      latitude: lat,
      longitude: lng,
      accuracy: acc,
      speed,
      heading,
      recordedAt: recordedIso,
      locationStatus: 'Location Fresh',
      isActive: true,
      updatedAt: nowIso
    };
    upsertRuntimeCurrentLocationCache(nextCurrent);
  }

  if (shouldInsertHistory) {
    stores.history.unshift({
      id: `ilh_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      installerId: installer.id,
      sessionId: point.sessionId,
      latitude: lat,
      longitude: lng,
      accuracy: acc,
      speed,
      heading,
      recordedAt: recordedIso,
      createdAt: nowIso
    });
    const cutoffMs = Date.now() - config.historyRetentionDays * 24 * 60 * 60 * 1000;
    (db as any).installerLocationHistory = stores.history
      .filter(h => new Date(h.recordedAt).getTime() >= cutoffMs)
      .slice(0, 5000);
  }

  if (isLocalJsonModeAllowed()) {
    saveDatabaseToDisk();
  }

  const view = await resolveTrackingViewForInstaller(installer.id, point.sessionId, installer);
  if (
    !view ||
    !view.hasValidCoordinates ||
    !isValidLiveGpsCoordinate(view.latitude, view.longitude) ||
    (requireFreshVerification && view.locationStatus !== 'Location Fresh')
  ) {
    return {
      success: false,
      status: 500,
      code: 'MONITORING_SYNC_FAILED',
      message: 'Sinkronisasi lokasi ke Monitoring Maps gagal diverifikasi.',
      failedOperation: 'VERIFY_MONITORING_MAPS_VIEW'
    };
  }
  if (!suppressBroadcast) {
    broadcastSupabaseChange('installer_tracking', 'UPSERT', view);
  }

  return { success: true, deduplicated: false, view };
}

export async function recordInstallerLocationBatch(params: {
  installer: { id: string; role: string };
  sessionId: string;
  points: Array<Omit<LiveLocationPointInput, 'sessionId'> & { sessionId?: string }>;
}): Promise<{
  success: boolean;
  status?: number;
  code?: string;
  message?: string;
  syncedCount: number;
  skippedCount: number;
  view?: InstallerLiveLocationView | null;
}> {
  const sortedPoints = [...(params.points || [])].sort((a, b) => {
    const ta = parseGpsPointTimestamp(a.timestamp)?.getTime() ?? 0;
    const tb = parseGpsPointTimestamp(b.timestamp)?.getTime() ?? 0;
    return ta - tb;
  });

  if (sortedPoints.length === 0) {
    return { success: true, syncedCount: 0, skippedCount: 0, view: null };
  }

  // Validate active session ownership before processing batch
  const existingSession = await loadAuthoritativeInstallerSession(params.sessionId);
  const check = validateSessionOwnershipAndActive(existingSession, params.installer.id);
  if (check.valid === false) {
    return {
      success: false,
      status: check.status,
      code: check.code,
      message: check.message,
      syncedCount: 0,
      skippedCount: sortedPoints.length
    };
  }

  let syncedCount = 0;
  let skippedCount = 0;
  let lastView: InstallerLiveLocationView | null = null;

  for (let i = 0; i < sortedPoints.length; i++) {
    const pt = sortedPoints[i];
    const isLast = i === sortedPoints.length - 1;
    const res = await recordInstallerLocationUpdate({
      installer: params.installer,
      point: {
        sessionId: params.sessionId,
        latitude: pt.latitude,
        longitude: pt.longitude,
        accuracy: pt.accuracy,
        speed: pt.speed,
        heading: pt.heading,
        timestamp: pt.timestamp
      },
      suppressBroadcast: !isLast
    });
    if (res.success) {
      syncedCount++;
      if (res.view) lastView = res.view;
    } else {
      skippedCount++;
    }
  }

  return {
    success: true,
    syncedCount,
    skippedCount,
    view: lastView || (await resolveTrackingViewForInstaller(params.installer.id, params.sessionId))
  };
}

export async function getScopedInstallerLiveLocations(
  viewer: { id: string; role: string; contractor?: string; contractorId?: string; area?: string },
  nowMs: number = Date.now()
): Promise<{
  success: boolean;
  status?: number;
  code?: string;
  message?: string;
  config: GpsTrackingConfig;
  installers: InstallerLiveLocationView[];
}> {
  const config = await getEffectiveGpsTrackingConfig();

  if (!isSupabaseMode() && !isLocalJsonModeAllowed()) {
    return {
      success: false,
      status: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database authoritative Supabase tidak tersedia.',
      config,
      installers: []
    };
  }

  let allUsers: any[] = [];
  let sessions: InstallerSessionRecord[] = [];
  let currentLocations: InstallerCurrentLocationRecord[] = [];

  const stores = ensureLocalTrackingStores();
  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      if (!isLocalJsonModeAllowed()) {
        return {
          success: false,
          status: 503,
          code: 'DATABASE_UNAVAILABLE',
          message: 'Koneksi Supabase tidak tersedia untuk pemantauan lokasi installer.',
          config,
          installers: []
        };
      }
    } else {
      try {
        const [usersRes, sessRes, locRes] = await Promise.all([
          getUsersFromSupabase(),
          client
            .from('installer_sessions')
            .select('*')
            .order('login_at', { ascending: false })
            .limit(500),
          client.from('installer_current_locations').select('*').limit(500)
        ]);
        if (!usersRes.success || sessRes.error || locRes.error) {
          if (!isLocalJsonModeAllowed()) {
            return {
              success: false,
              status: 503,
              code: 'DATABASE_UNAVAILABLE',
              message:
                usersRes.error?.message ||
                sessRes.error?.message ||
                locRes.error?.message ||
                'Gagal membaca data lokasi installer dari Supabase.',
              config,
              installers: []
            };
          }
        }
        if (usersRes.success && Array.isArray(usersRes.data)) {
          allUsers = usersRes.data;
        }
        if (!sessRes.error && Array.isArray(sessRes.data)) {
          sessions = sessRes.data.map(mapRowToInstallerSession);
        } else if (isLocalJsonModeAllowed()) {
          sessions = stores.sessions;
        }
        if (!locRes.error && Array.isArray(locRes.data)) {
          currentLocations = locRes.data.map(mapRowToCurrentLocation);
        } else if (isLocalJsonModeAllowed()) {
          currentLocations = stores.currentLocations;
        }
      } catch (err: any) {
        if (!isLocalJsonModeAllowed()) {
          return {
            success: false,
            status: 503,
            code: 'DATABASE_UNAVAILABLE',
            message: err?.message || 'Gagal membaca data lokasi installer dari Supabase.',
            config,
            installers: []
          };
        }
        allUsers = db.users || [];
        sessions = stores.sessions;
        currentLocations = stores.currentLocations;
      }
    }
  } else if (isLocalJsonModeAllowed()) {
    allUsers = db.users || [];
    sessions = stores.sessions;
    currentLocations = stores.currentLocations;
  }

  if (allUsers.length === 0 && isLocalJsonModeAllowed() && Array.isArray(db.users)) {
    allUsers = db.users;
  }

  const installersById = new Map<string, any>();
  for (const u of allUsers) {
    if (u && u.role === 'installer' && !u.isDeleted && u.active !== false) {
      installersById.set(String(u.id), u);
    }
  }

  // Pick most relevant session per installer (active preferred, otherwise most recent)
  const sessionByInstaller = new Map<string, InstallerSessionRecord>();
  for (const s of sessions) {
    const prev = sessionByInstaller.get(s.installerId);
    if (!prev) {
      sessionByInstaller.set(s.installerId, s);
    } else if (prev.sessionStatus !== 'active' && s.sessionStatus === 'active') {
      sessionByInstaller.set(s.installerId, s);
    } else if (
      prev.sessionStatus === s.sessionStatus &&
      new Date(s.loginAt).getTime() > new Date(prev.loginAt).getTime()
    ) {
      sessionByInstaller.set(s.installerId, s);
    }
  }

  const locByInstaller = new Map<string, InstallerCurrentLocationRecord>();
  for (const c of currentLocations) {
    locByInstaller.set(c.installerId, c);
  }

  const result: InstallerLiveLocationView[] = [];
  for (const [installerId, installerUser] of installersById.entries()) {
    const session = sessionByInstaller.get(installerId);
    if (!session) continue; // Only include installers who have an active/recorded tracking session

    const currentLoc = locByInstaller.get(installerId) || null;
    const view = buildInstallerLiveLocationView(installerUser, session, currentLoc, config, nowMs);
    if (!view) continue;

    if (!checkInstallerTrackingReadAccess(view, viewer)) {
      continue;
    }
    result.push(view);
  }

  result.sort((a, b) => {
    if (a.onlineStatus !== b.onlineStatus) {
      return a.onlineStatus === 'Online' ? -1 : 1;
    }
    return new Date(b.lastHeartbeatAt).getTime() - new Date(a.lastHeartbeatAt).getTime();
  });

  return { success: true, config, installers: result };
}

export async function getScopedInstallerLocationHistory(
  viewer: { id: string; role: string; contractor?: string; contractorId?: string; area?: string },
  targetInstallerId: string,
  limit: number = 100
): Promise<{
  success: boolean;
  status?: number;
  code?: string;
  message?: string;
  history: InstallerLocationHistoryEntry[];
}> {
  if (!isSupabaseMode() && !isLocalJsonModeAllowed()) {
    return {
      success: false,
      status: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database authoritative Supabase tidak tersedia.',
      history: []
    };
  }

  let targetInstaller: any = null;
  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      const { data } = await client.from('users').select('*').eq('id', targetInstallerId).maybeSingle();
      if (data) {
        const p = data.payload && typeof data.payload === 'object' ? data.payload : {};
        targetInstaller = {
          id: data.id,
          role: data.role || p.role,
          contractor: data.contractor || p.contractor,
          contractorId: data.contractor_id || p.contractorId,
          area: data.area || p.area
        };
      }
    }
  } else if (isLocalJsonModeAllowed()) {
    targetInstaller = db.users.find(u => u.id === targetInstallerId) || null;
  }

  if (!targetInstaller || targetInstaller.role !== 'installer') {
    return {
      success: false,
      status: 404,
      code: 'INSTALLER_NOT_FOUND',
      message: 'Akun Installer tidak ditemukan.',
      history: []
    };
  }

  if (
    !checkInstallerTrackingReadAccess(
      {
        installerId: targetInstaller.id,
        contractor: targetInstaller.contractor,
        contractorId: targetInstaller.contractorId,
        area: targetInstaller.area
      },
      viewer
    )
  ) {
    return {
      success: false,
      status: 403,
      code: 'RBAC_FORBIDDEN',
      message: 'Akses Ditolak: Anda tidak memiliki izin melihat riwayat lokasi Installer ini.',
      history: []
    };
  }

  const config = await getEffectiveGpsTrackingConfig();
  const safeLimit = Math.max(1, Math.min(500, limit));
  const cutoffMs = Date.now() - config.historyRetentionDays * 24 * 60 * 60 * 1000;

  let history: InstallerLocationHistoryEntry[] = [];
  if (isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      const { data } = await client
        .from('installer_location_history')
        .select('*')
        .eq('installer_id', targetInstallerId)
        .gte('recorded_at', new Date(cutoffMs).toISOString())
        .order('recorded_at', { ascending: false })
        .limit(safeLimit);
      if (Array.isArray(data)) {
        history = data.map(mapRowToHistoryEntry);
      }
    }
  } else if (isLocalJsonModeAllowed()) {
    const stores = ensureLocalTrackingStores();
    history = stores.history
      .filter(h => h.installerId === targetInstallerId && new Date(h.recordedAt).getTime() >= cutoffMs)
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())
      .slice(0, safeLimit);
  }

  return { success: true, history };
}
