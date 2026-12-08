import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { getSupabaseBackendClient } from './supabaseClient.ts';
import { getUsersFromSupabase } from './supabaseAdapter.ts';
import {
  STORAGE_VALIDATION_RULES,
  uploadBufferToSupabaseStorage,
  validateFileConstraints
} from './supabaseStorage.ts';
import {
  doesContractorScopeMatch,
  isAreaMatch
} from './appFlowHelpers.ts';
import {
  getLeaveSchedulesMapForRange,
  type LeaveBackendContext,
  type LeaveType,
  type StaffNationalHoliday,
  type StaffWorkSchedule
} from './staffLeaveService.ts';

// ==============================================================================
// MORAJAWS STAFF ATTENDANCE & PRESENCE SERVICE
// - Daily mandatory check-in (Asia/Jakarta WIB date, idempotent 1x/day per user)
// - Selfie storage strictly in private bucket `staff-attendance-selfies`
// - GPS coordinate validation (never fabricates coordinates, rejects 0,0)
// - Lightweight presence heartbeat (`staff_presence`) independent of attendance
// - Strict RBAC: Superadmin sees monitoring & all selfies; Staff sees own only
// ==============================================================================

export const ATTENDANCE_STORAGE_BUCKET =
  (process.env.SUPABASE_ATTENDANCE_BUCKET || 'staff-attendance-selfies').trim() || 'staff-attendance-selfies';

export const STAFF_PRESENCE_TIMEOUT_SECONDS = 150;
export const STAFF_PRESENCE_WRITE_THROTTLE_MS = 45_000;

export const ATTENDANCE_ELIGIBLE_ROLES: ReadonlySet<string> = new Set([
  'super_admin',
  'dispatch',
  'leader',
  'installer'
]);

export interface StaffAttendanceRow {
  id: string;
  userId: string;
  attendanceDate: string; // YYYY-MM-DD (Asia/Jakarta)
  checkInAt: string; // ISO timestamp
  latitude: number;
  longitude: number;
  gpsAccuracy: number | null;
  selfiePath: string;
  selfieMimeType: string;
  selfieSizeBytes: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffPresenceRow {
  userId: string;
  lastActiveAt: string;
  isExplicitlyOffline: boolean;
  lastSource?: string;
  updatedAt?: string;
}

export interface StaffMonitoringItem {
  userId: string;
  name: string;
  username: string;
  role: string;
  contractor: string;
  area: string;
  phone: string;
  attendanceDate: string;
  hasCheckedIn: boolean;
  attendanceStatus: 'Checked In' | 'Not Checked In';
  checkInAt: string | null;
  latitude: number | null;
  longitude: number | null;
  gpsAccuracy: number | null;
  selfiePath: string | null;
  selfieViewUrl: string | null;
  isOnline: boolean;
  onlineStatus: 'Online' | 'Offline';
  lastActiveAt: string | null;
  isExplicitlyOffline: boolean;
  presenceSource: string | null;
  isOnLeave?: boolean;
  leaveType?: LeaveType | null;
  leaveScheduleId?: string | null;
  leaveNotes?: string | null;
  nationalHolidayName?: string | null;
  attendanceExempt?: boolean;
}

export interface StaffMonitoringSummary {
  totalStaff: number;
  checkedIn: number;
  notCheckedIn: number;
  online: number;
  offline: number;
  onLeave?: number;
}

export interface AttendanceBackendContext {
  isSupabaseMode: boolean;
  isLocalJsonModeAllowed: boolean;
  localAttendanceRows?: StaffAttendanceRow[];
  localPresenceRows?: StaffPresenceRow[];
  localUsers?: any[];
  saveLocalDb?: () => void;
  leaveCtx?: LeaveBackendContext;
}

interface PresenceThrottleEntry {
  lastDbWriteMs: number;
  lastActiveAt: string;
  isExplicitlyOffline: boolean;
}

const presenceWriteThrottleMap = new Map<string, PresenceThrottleEntry>();

export type SubmitStaffAttendanceCheckInResult = {
  success: boolean;
  alreadyCheckedIn?: boolean;
  attendance?: StaffAttendanceRow;
  statusCode?: number;
  code?: string;
  error?: string;
};

const inFlightCheckInByUserDate = new Map<string, Promise<SubmitStaffAttendanceCheckInResult>>();

export function clearPresenceThrottleCacheForTests(): void {
  presenceWriteThrottleMap.clear();
  inFlightCheckInByUserDate.clear();
}

export function isAttendanceEligibleRole(role?: string | null): boolean {
  const norm = String(role || '').trim().toLowerCase();
  return ATTENDANCE_ELIGIBLE_ROLES.has(norm);
}

/**
 * Authoritative calendar date (YYYY-MM-DD) in Asia/Jakarta (WIB) timezone.
 */
export function getJakartaDateWib(now: Date | number = new Date()): string {
  const d = typeof now === 'number' ? new Date(now) : now;
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(safeDate);
}

export function isValidAttendanceDateString(val?: string | null): boolean {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2020 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Strict GPS coordinate validation: rejects NaN, Infinity, out-of-range, and Null Island (0, 0).
 */
export function isValidAttendanceCoordinate(lat: unknown, lng: unknown): boolean {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (typeof lat === 'string' && lat.trim() === '') return false;
  if (typeof lng === 'string' && lng.trim() === '') return false;
  const latNum = typeof lat === 'number' ? lat : Number(lat);
  const lngNum = typeof lng === 'number' ? lng : Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return false;
  if (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) return false;
  if (Math.abs(latNum) < 0.000001 && Math.abs(lngNum) < 0.000001) return false;
  return true;
}

export function normalizeGpsAccuracy(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100_000) return null;
  return Math.round(num * 10) / 10;
}

export const PURE_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Strips any legacy `att_` prefix and validates pure PostgreSQL UUID syntax.
 * Returns lowercase UUID if valid, otherwise null.
 */
export function normalizeAttendanceUuid(rawId: unknown): string | null {
  if (typeof rawId !== 'string') return null;
  const stripped = rawId.trim().replace(/^att_/i, '').trim();
  if (!stripped || !PURE_UUID_REGEX.test(stripped)) {
    return null;
  }
  return stripped.toLowerCase();
}

export function generatePureAttendanceUuid(): string {
  return crypto.randomUUID().toLowerCase();
}

/**
 * Normalizes any legacy or client-supplied attendance ID while flagging `att_`-prefixed legacy values.
 */
export function sanitizeClientProvidedAttendanceId(rawId: unknown): {
  normalizedUuid: string | null;
  hadLegacyPrefix: boolean;
} {
  if (typeof rawId !== 'string') {
    return { normalizedUuid: null, hadLegacyPrefix: false };
  }
  const trimmed = rawId.trim();
  const hadLegacyPrefix = /^att_/i.test(trimmed);
  return {
    normalizedUuid: normalizeAttendanceUuid(trimmed),
    hadLegacyPrefix
  };
}

/**
 * Maps raw PostgreSQL/Supabase error messages to friendly Indonesian user feedback,
 * while ensuring technical details stay in server logs.
 */
export function sanitizeAttendanceDbErrorMessage(
  rawError: unknown,
  fallbackMessage: string
): string {
  const raw =
    typeof rawError === 'string'
      ? rawError
      : rawError && typeof rawError === 'object' && 'message' in rawError
      ? String((rawError as any).message || '')
      : '';
  const lower = raw.toLowerCase();

  if (lower.includes('invalid input syntax for type uuid') || lower.includes('22p02')) {
    return 'Terjadi ketidaksesuaian format ID absensi. Silakan tekan "Kirim Ulang" atau "Ambil Ulang Foto".';
  }
  if (lower.includes('relation') && lower.includes('does not exist')) {
    return 'Layanan penyimpanan absensi sedang disiapkan di server. Hubungi administrator.';
  }
  if (lower.includes('timeout') || lower.includes('network') || lower.includes('fetch failed')) {
    return 'Koneksi ke server database sedang melambat. Silakan tekan "Kirim Ulang".';
  }
  if (lower.includes('bucket') || lower.includes('storage')) {
    return 'Gagal mengunggah foto selfie absensi ke server. Silakan coba kirim ulang.';
  }
  return fallbackMessage;
}

/**
 * Parses and validates Base64 / Data URI selfie image buffer including magic bytes.
 */
export function parseAndValidateSelfiePayload(params: {
  fileData?: unknown;
  mimeType?: unknown;
  fileName?: unknown;
}):
  | { valid: true; buffer: Buffer; mimeType: string; extension: string; fileName: string }
  | { valid: false; error: string } {
  const raw = typeof params.fileData === 'string' ? params.fileData.trim() : '';
  if (!raw) {
    return { valid: false, error: 'Foto selfie absensi wajib disertakan.' };
  }

  let resolvedMime = typeof params.mimeType === 'string' ? params.mimeType.trim().toLowerCase() : '';
  let base64Body = raw;

  const dataUriMatch = raw.match(/^data:([a-zA-Z0-9.+/-]+);base64,(.+)$/s);
  if (dataUriMatch) {
    resolvedMime = dataUriMatch[1].toLowerCase().trim();
    base64Body = dataUriMatch[2].trim();
  }

  if (!resolvedMime) {
    resolvedMime = 'image/jpeg';
  }

  const extByMime: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp'
  };

  if (resolvedMime === 'image/jpg') {
    resolvedMime = 'image/jpeg';
  }

  const expectedExt = extByMime[resolvedMime] || '.jpg';
  const rawName = typeof params.fileName === 'string' && params.fileName.trim()
    ? params.fileName.trim()
    : `attendance_selfie${expectedExt}`;
  const providedExt = path.extname(rawName).toLowerCase();
  const safeExt = extByMime[resolvedMime] || (['.jpg', '.jpeg', '.png', '.webp'].includes(providedExt) ? providedExt : '.jpg');
  const safeFileName = `selfie${safeExt}`;

  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Body, 'base64');
  } catch {
    return { valid: false, error: 'Format payload gambar selfie tidak valid (bukan Base64).' };
  }

  if (!buffer || buffer.length < 32) {
    return { valid: false, error: 'Payload foto selfie kosong atau korup.' };
  }

  const check = validateFileConstraints(
    buffer,
    safeFileName,
    resolvedMime,
    STORAGE_VALIDATION_RULES.IMAGE_REPORT
  );

  if (!check.valid) {
    return { valid: false, error: check.error || 'Foto selfie tidak memenuhi syarat validasi keamanan.' };
  }

  return {
    valid: true,
    buffer,
    mimeType: resolvedMime,
    extension: check.extension || safeExt,
    fileName: safeFileName
  };
}

/**
 * Generates owner-scoped storage object path inside private `staff-attendance-selfies` bucket:
 * `{user_id}/{attendance_date}/selfie_{timestamp}_{rand}{ext}`
 */
export function buildAttendanceSelfieStoragePath(
  userId: string,
  attendanceDateWIB: string,
  extension = '.jpg'
): string {
  const safeUser = String(userId || 'unknown')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/\.\.+/g, '_')
    .slice(0, 64);
  const safeDate = isValidAttendanceDateString(attendanceDateWIB)
    ? attendanceDateWIB.trim()
    : getJakartaDateWib();
  const cleanExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(extension.toLowerCase())
    ? extension.toLowerCase()
    : '.jpg';
  const rand = crypto.randomBytes(6).toString('hex');
  return `${safeUser}/${safeDate}/selfie_${Date.now()}_${rand}${cleanExt}`;
}

/**
 * Anti-traversal parser for `{userId}/{YYYY-MM-DD}/selfie_...` storage paths.
 */
export function isSafeAttendanceSelfiePath(rawPath?: string | null):
  | { valid: true; normalizedPath: string; ownerUserId: string; attendanceDate: string }
  | { valid: false; error: string } {
  if (!rawPath || typeof rawPath !== 'string') {
    return { valid: false, error: 'Parameter path selfie wajib diisi.' };
  }
  const trimmed = rawPath.trim().replace(/^\/+/, '');
  if (
    !trimmed ||
    trimmed.includes('..') ||
    trimmed.toLowerCase().includes('%2e') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    trimmed.includes('?') ||
    trimmed.includes('#')
  ) {
    return { valid: false, error: 'Path selfie tidak valid atau mengandung karakter terlarang.' };
  }

  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length !== 3) {
    return { valid: false, error: 'Struktur path selfie tidak sesuai format absensi.' };
  }

  const [ownerUserId, attendanceDate, fileName] = parts;
  if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(ownerUserId)) {
    return { valid: false, error: 'Owner user ID pada path selfie tidak valid.' };
  }
  if (!isValidAttendanceDateString(attendanceDate)) {
    return { valid: false, error: 'Tanggal pada path selfie tidak valid.' };
  }
  if (!/^[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(fileName)) {
    return { valid: false, error: 'Nama file selfie tidak valid.' };
  }

  return {
    valid: true,
    normalizedPath: `${ownerUserId}/${attendanceDate}/${fileName}`,
    ownerUserId,
    attendanceDate
  };
}

/**
 * Computes independent staff Online/Offline presence status based strictly on heartbeat freshness.
 * Decoupled from daily attendance check-in.
 */
export function computeStaffOnlineStatus(
  presenceRow?: Pick<StaffPresenceRow, 'lastActiveAt' | 'isExplicitlyOffline'> | null,
  nowMs = Date.now(),
  timeoutSeconds = STAFF_PRESENCE_TIMEOUT_SECONDS
): { isOnline: boolean; onlineStatus: 'Online' | 'Offline'; lastActiveAt: string | null } {
  if (!presenceRow || !presenceRow.lastActiveAt) {
    return { isOnline: false, onlineStatus: 'Offline', lastActiveAt: null };
  }

  const parsedMs = Date.parse(presenceRow.lastActiveAt);
  if (!Number.isFinite(parsedMs)) {
    return { isOnline: false, onlineStatus: 'Offline', lastActiveAt: null };
  }

  if (presenceRow.isExplicitlyOffline) {
    return { isOnline: false, onlineStatus: 'Offline', lastActiveAt: presenceRow.lastActiveAt };
  }

  const ageMs = nowMs - parsedMs;
  const isOnline = ageMs <= timeoutSeconds * 1000 && ageMs >= -60_000;
  return {
    isOnline,
    onlineStatus: isOnline ? 'Online' : 'Offline',
    lastActiveAt: presenceRow.lastActiveAt
  };
}

function mapSupabaseAttendanceRow(row: any): StaffAttendanceRow {
  const normalizedId = normalizeAttendanceUuid(row?.id);
  return {
    id: normalizedId || String(row.id || ''),
    userId: String(row.user_id),
    attendanceDate: String(row.attendance_date),
    checkInAt: String(row.check_in_at),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    gpsAccuracy: row.gps_accuracy !== null && row.gps_accuracy !== undefined ? Number(row.gps_accuracy) : null,
    selfiePath: String(row.selfie_path),
    selfieMimeType: String(row.selfie_mime_type || 'image/jpeg'),
    selfieSizeBytes: Number(row.selfie_size_bytes || 0),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined
  };
}

function mapSupabasePresenceRow(row: any): StaffPresenceRow {
  return {
    userId: String(row.user_id),
    lastActiveAt: String(row.last_active_at),
    isExplicitlyOffline: Boolean(row.is_explicitly_offline),
    lastSource: row.last_source ? String(row.last_source) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined
  };
}

export function buildAttendanceSelfieViewUrl(selfiePath?: string | null): string | null {
  if (!selfiePath) return null;
  return `/api/attendance/selfie?path=${encodeURIComponent(selfiePath)}`;
}

/**
 * Pure snapshot aggregator for Superadmin Monitoring View.
 */
export function buildStaffMonitoringSnapshot(params: {
  users: any[];
  attendanceRows: StaffAttendanceRow[];
  presenceRows: StaffPresenceRow[];
  dateWIB: string;
  nowMs?: number;
  timeoutSeconds?: number;
  leaveSchedules?: StaffWorkSchedule[];
  nationalHolidays?: StaffNationalHoliday[];
}): {
  summary: StaffMonitoringSummary;
  staff: StaffMonitoringItem[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const timeoutSeconds = params.timeoutSeconds ?? STAFF_PRESENCE_TIMEOUT_SECONDS;

  const attendanceByUser = new Map<string, StaffAttendanceRow>();
  for (const row of params.attendanceRows || []) {
    if (!row || !row.userId) continue;
    if (row.attendanceDate !== params.dateWIB) continue;
    attendanceByUser.set(String(row.userId), row);
  }

  const presenceByUser = new Map<string, StaffPresenceRow>();
  for (const row of params.presenceRows || []) {
    if (!row || !row.userId) continue;
    presenceByUser.set(String(row.userId), row);
  }

  const leaveByUser = new Map<string, StaffWorkSchedule>();
  for (const s of params.leaveSchedules || []) {
    if (!s || !s.userId || s.status !== 'APPROVED' || s.scheduleDate !== params.dateWIB) continue;
    leaveByUser.set(String(s.userId), s);
  }

  const holidayOnDate =
    (params.nationalHolidays || []).find(h => h && h.isActive && h.holidayDate === params.dateWIB) || null;

  const eligibleUsers = (params.users || []).filter(
    u => u && !u.isDeleted && u.active !== false && isAttendanceEligibleRole(u.role)
  );

  let checkedInCount = 0;
  let onlineCount = 0;
  let onLeaveCount = 0;

  const staff: StaffMonitoringItem[] = eligibleUsers.map(u => {
    const uid = String(u.id);
    const att = attendanceByUser.get(uid) || null;
    const pres = presenceByUser.get(uid) || null;
    const leaveSched = leaveByUser.get(uid) || null;
    const onlineEval = computeStaffOnlineStatus(pres, nowMs, timeoutSeconds);

    const hasCheckedIn = Boolean(att);
    if (hasCheckedIn) checkedInCount += 1;
    if (onlineEval.isOnline) onlineCount += 1;
    if (leaveSched) onLeaveCount += 1;

    return {
      userId: uid,
      name: String(u.name || u.username || uid),
      username: String(u.username || ''),
      role: String(u.role || 'installer'),
      contractor: String(u.contractor || ''),
      area: String(u.area || ''),
      phone: String(u.phone || ''),
      attendanceDate: params.dateWIB,
      hasCheckedIn,
      attendanceStatus: hasCheckedIn ? 'Checked In' : 'Not Checked In',
      checkInAt: att?.checkInAt || null,
      latitude: att ? att.latitude : null,
      longitude: att ? att.longitude : null,
      gpsAccuracy: att?.gpsAccuracy ?? null,
      selfiePath: att?.selfiePath || null,
      selfieViewUrl: buildAttendanceSelfieViewUrl(att?.selfiePath || null),
      isOnline: onlineEval.isOnline,
      onlineStatus: onlineEval.onlineStatus,
      lastActiveAt: onlineEval.lastActiveAt,
      isExplicitlyOffline: Boolean(pres?.isExplicitlyOffline),
      presenceSource: pres?.lastSource || null,
      isOnLeave: Boolean(leaveSched),
      leaveType: leaveSched?.leaveType || null,
      leaveScheduleId: leaveSched?.id || null,
      leaveNotes: leaveSched?.notes || null,
      nationalHolidayName: holidayOnDate ? holidayOnDate.name : null,
      attendanceExempt: Boolean(leaveSched || holidayOnDate)
    };
  });

  staff.sort((a, b) => {
    if (a.hasCheckedIn !== b.hasCheckedIn) return a.hasCheckedIn ? -1 : 1;
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return a.name.localeCompare(b.name, 'id-ID');
  });

  const totalStaff = staff.length;
  const includeLeaveSummary =
    params.leaveSchedules !== undefined || params.nationalHolidays !== undefined;
  return {
    summary: {
      totalStaff,
      checkedIn: checkedInCount,
      notCheckedIn: Math.max(0, totalStaff - checkedInCount),
      online: onlineCount,
      offline: Math.max(0, totalStaff - onlineCount),
      ...(includeLeaveSummary ? { onLeave: onLeaveCount } : {})
    },
    staff
  };
}

function getLocalUploadsAttendanceRoot(): string {
  return path.resolve(process.cwd(), 'data', 'uploads', ATTENDANCE_STORAGE_BUCKET);
}

async function removeOrphanSelfieFile(
  ctx: AttendanceBackendContext,
  storagePath: string
): Promise<void> {
  if (!storagePath) return;
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        await client.storage.from(ATTENDANCE_STORAGE_BUCKET).remove([storagePath]);
      } catch {}
    }
    return;
  }
  if (ctx.isLocalJsonModeAllowed) {
    try {
      const root = getLocalUploadsAttendanceRoot();
      const target = path.resolve(root, storagePath);
      if (target.startsWith(root + path.sep) && fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    } catch {}
  }
}

export async function getStaffAttendanceForDate(params: {
  ctx: AttendanceBackendContext;
  userId: string;
  dateWIB?: string;
}): Promise<{
  success: boolean;
  attendance: StaffAttendanceRow | null;
  statusCode?: number;
  code?: string;
  error?: string;
}> {
  const dateWIB = params.dateWIB && isValidAttendanceDateString(params.dateWIB)
    ? params.dateWIB
    : getJakartaDateWib();

  if (params.ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        success: false,
        attendance: null,
        statusCode: 503,
        code: 'SUPABASE_NOT_CONFIGURED',
        error: 'Layanan database absensi belum terhubung. Silakan coba beberapa saat lagi.'
      };
    }

    const ATTENDANCE_SELECT_COLS =
      'id,user_id,attendance_date,check_in_at,latitude,longitude,gps_accuracy,selfie_path,selfie_mime_type,selfie_size_bytes,created_at,updated_at';

    const { data, error } = await client
      .from('staff_attendance')
      .select(ATTENDANCE_SELECT_COLS)
      .eq('user_id', params.userId)
      .eq('attendance_date', dateWIB)
      .maybeSingle();

    if (error) {
      console.error('[StaffAttendance][getStaffAttendanceForDate] Supabase query error:', {
        userId: params.userId,
        dateWIB,
        code: error.code,
        message: error.message
      });
      const code = error.code === '42P01' ? 'SCHEMA_NOT_INITIALIZED' : 'ATTENDANCE_QUERY_FAILED';
      return {
        success: false,
        attendance: null,
        statusCode: 503,
        code,
        error: sanitizeAttendanceDbErrorMessage(
          error,
          'Gagal memeriksa status absensi harian dari server.'
        )
      };
    }

    return {
      success: true,
      attendance: data ? mapSupabaseAttendanceRow(data) : null
    };
  }

  if (!params.ctx.isLocalJsonModeAllowed) {
    return {
      success: false,
      attendance: null,
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      error: 'Database produksi tidak tersedia.'
    };
  }

  const rows = params.ctx.localAttendanceRows || [];
  const found = rows.find(r => r.userId === params.userId && r.attendanceDate === dateWIB) || null;
  return {
    success: true,
    attendance: found
      ? {
          ...found,
          id: normalizeAttendanceUuid(found.id) || found.id
        }
      : null
  };
}

export async function submitStaffAttendanceCheckIn(params: {
  ctx: AttendanceBackendContext;
  user: { id: string; role: string; name?: string; username?: string };
  latitude: unknown;
  longitude: unknown;
  gpsAccuracy?: unknown;
  fileData: unknown;
  mimeType?: unknown;
  fileName?: unknown;
  clientAttemptId?: unknown;
  now?: Date;
}): Promise<SubmitStaffAttendanceCheckInResult> {
  if (!params.user?.id || !isAttendanceEligibleRole(params.user.role)) {
    return {
      success: false,
      statusCode: 403,
      code: 'ATTENDANCE_ROLE_FORBIDDEN',
      error: 'Role pengguna tidak termasuk dalam cakupan absensi staf.'
    };
  }

  if (params.clientAttemptId !== undefined && params.clientAttemptId !== null) {
    const attemptSanitized = sanitizeClientProvidedAttendanceId(params.clientAttemptId);
    if (attemptSanitized.hadLegacyPrefix) {
      console.warn('[StaffAttendance][check-in] Stripped legacy att_ prefix from clientAttemptId:', {
        userId: params.user.id,
        normalizedUuid: attemptSanitized.normalizedUuid
      });
    }
  }

  const now = params.now || new Date();
  const todayWIB = getJakartaDateWib(now);
  const checkInAtIso = now.toISOString();

  if (!isValidAttendanceCoordinate(params.latitude, params.longitude)) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_GPS_COORDINATES',
      error: 'Koordinat GPS valid (bukan 0,0) wajib terverifikasi sebelum absensi.'
    };
  }

  const latNum = Number(Number(params.latitude).toFixed(7));
  const lngNum = Number(Number(params.longitude).toFixed(7));
  const gpsAccuracy = normalizeGpsAccuracy(params.gpsAccuracy);

  // Coalesce concurrent rapid check-in requests for the same user + WIB day
  const flightKey = `${params.user.id}:${todayWIB}`;
  const existingFlight = inFlightCheckInByUserDate.get(flightKey);
  if (existingFlight) {
    const leaderResult = await existingFlight;
    if (leaderResult.success && leaderResult.attendance) {
      return {
        success: true,
        alreadyCheckedIn: true,
        attendance: leaderResult.attendance
      };
    }
    return leaderResult;
  }

  const executeCheckIn = async (): Promise<SubmitStaffAttendanceCheckInResult> => {
    // 1. Idempotency check BEFORE image upload (preserves original check_in_at & GPS)
    const existingCheck = await getStaffAttendanceForDate({
      ctx: params.ctx,
      userId: params.user.id,
      dateWIB: todayWIB
    });

    if (!existingCheck.success) {
      return {
        success: false,
        statusCode: existingCheck.statusCode || 503,
        code: existingCheck.code || 'ATTENDANCE_QUERY_FAILED',
        error: existingCheck.error
      };
    }

    if (existingCheck.attendance) {
      return {
        success: true,
        alreadyCheckedIn: true,
        attendance: existingCheck.attendance
      };
    }

    // 2. Validate selfie image payload
    const parsedSelfie = parseAndValidateSelfiePayload({
      fileData: params.fileData,
      mimeType: params.mimeType,
      fileName: params.fileName
    });

    if (!parsedSelfie.valid) {
      return {
        success: false,
        statusCode: 400,
        code: 'INVALID_SELFIE_IMAGE',
        error: 'error' in parsedSelfie ? parsedSelfie.error : 'Foto selfie tidak valid.'
      };
    }

    const storagePath = buildAttendanceSelfieStoragePath(
      params.user.id,
      todayWIB,
      parsedSelfie.extension
    );

    // 3. Upload selfie to private storage bucket
    if (params.ctx.isSupabaseMode) {
      const uploadRes = await uploadBufferToSupabaseStorage({
        bucket: ATTENDANCE_STORAGE_BUCKET,
        storagePath,
        fileBuffer: parsedSelfie.buffer,
        mimeType: parsedSelfie.mimeType,
        upsert: false
      });

      if (!uploadRes.success) {
        console.error('[StaffAttendance][check-in] Storage upload failed:', {
          userId: params.user.id,
          bucket: ATTENDANCE_STORAGE_BUCKET,
          storagePath,
          error: uploadRes.error
        });
        return {
          success: false,
          statusCode: 503,
          code: 'SELFIE_UPLOAD_FAILED',
          error: sanitizeAttendanceDbErrorMessage(
            uploadRes.error,
            'Gagal mengunggah foto selfie absensi ke server. Silakan coba kirim ulang.'
          )
        };
      }

      const client = getSupabaseBackendClient();
      if (!client) {
        await removeOrphanSelfieFile(params.ctx, storagePath);
        return {
          success: false,
          statusCode: 503,
          code: 'SUPABASE_NOT_CONFIGURED',
          error: 'Layanan database absensi belum terhubung. Silakan coba beberapa saat lagi.'
        };
      }

      // Never send client `id`; PostgreSQL generates pure UUID via DEFAULT gen_random_uuid()
      const insertRow = {
        user_id: params.user.id,
        attendance_date: todayWIB,
        check_in_at: checkInAtIso,
        latitude: latNum,
        longitude: lngNum,
        gps_accuracy: gpsAccuracy,
        selfie_path: storagePath,
        selfie_mime_type: parsedSelfie.mimeType,
        selfie_size_bytes: parsedSelfie.buffer.length
      };

      const { data, error } = await client
        .from('staff_attendance')
        .insert(insertRow)
        .select('*')
        .single();

      if (error) {
        await removeOrphanSelfieFile(params.ctx, storagePath);

        const isUniqueConflict =
          error.code === '23505' ||
          String(error.message || '').toLowerCase().includes('duplicate key');

        if (isUniqueConflict) {
          const refetched = await getStaffAttendanceForDate({
            ctx: params.ctx,
            userId: params.user.id,
            dateWIB: todayWIB
          });
          if (refetched.success && refetched.attendance) {
            return {
              success: true,
              alreadyCheckedIn: true,
              attendance: refetched.attendance
            };
          }
        }

        console.error('[StaffAttendance][check-in] Supabase insert error:', {
          userId: params.user.id,
          dateWIB: todayWIB,
          code: error.code,
          message: error.message,
          details: (error as any).details
        });

        return {
          success: false,
          statusCode: 503,
          code: 'ATTENDANCE_SAVE_FAILED',
          error: sanitizeAttendanceDbErrorMessage(
            error,
            'Gagal menyimpan data absensi harian ke server. Silakan tekan "Kirim Ulang".'
          )
        };
      }

      const saved = mapSupabaseAttendanceRow(data);
      // Update presence non-blockingly so extra Supabase upsert latency never delays check-in confirmation
      void recordStaffPresenceHeartbeat({
        ctx: params.ctx,
        userId: params.user.id,
        status: 'online',
        source: 'attendance',
        forceWrite: true,
        now
      }).catch(() => {});

      return {
        success: true,
        alreadyCheckedIn: false,
        attendance: saved
      };
    }

    // Local JSON test/dev mode ONLY
    if (!params.ctx.isLocalJsonModeAllowed) {
      return {
        success: false,
        statusCode: 503,
        code: 'DATABASE_UNAVAILABLE',
        error: 'Database produksi tidak tersedia.'
      };
    }

    const root = getLocalUploadsAttendanceRoot();
    const targetFile = path.resolve(root, storagePath);
    if (!targetFile.startsWith(root + path.sep)) {
      return {
        success: false,
        statusCode: 400,
        code: 'INVALID_STORAGE_PATH',
        error: 'Path penyimpanan selfie tidak valid.'
      };
    }
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    fs.writeFileSync(targetFile, parsedSelfie.buffer);

    const localRecord: StaffAttendanceRow = {
      id: crypto.randomUUID(),
      userId: params.user.id,
      attendanceDate: todayWIB,
      checkInAt: checkInAtIso,
      latitude: latNum,
      longitude: lngNum,
      gpsAccuracy,
      selfiePath: storagePath,
      selfieMimeType: parsedSelfie.mimeType,
      selfieSizeBytes: parsedSelfie.buffer.length,
      createdAt: checkInAtIso,
      updatedAt: checkInAtIso
    };

    if (!params.ctx.localAttendanceRows) {
      params.ctx.localAttendanceRows = [];
    }
    params.ctx.localAttendanceRows.push(localRecord);
    params.ctx.saveLocalDb?.();

    await recordStaffPresenceHeartbeat({
      ctx: params.ctx,
      userId: params.user.id,
      status: 'online',
      source: 'attendance',
      forceWrite: true,
      now
    }).catch(() => {});

    return {
      success: true,
      alreadyCheckedIn: false,
      attendance: localRecord
    };
  };

  const flightPromise = executeCheckIn();
  inFlightCheckInByUserDate.set(flightKey, flightPromise);
  try {
    return await flightPromise;
  } finally {
    if (inFlightCheckInByUserDate.get(flightKey) === flightPromise) {
      inFlightCheckInByUserDate.delete(flightKey);
    }
  }
}

export async function recordStaffPresenceHeartbeat(params: {
  ctx: AttendanceBackendContext;
  userId: string;
  status: 'online' | 'offline';
  source?: string;
  forceWrite?: boolean;
  now?: Date;
}): Promise<{
  success: boolean;
  throttled?: boolean;
  lastActiveAt: string;
  isExplicitlyOffline: boolean;
  statusCode?: number;
  error?: string;
}> {
  const now = params.now || new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const isExplicitlyOffline = params.status === 'offline';

  const cached = presenceWriteThrottleMap.get(params.userId);
  if (
    !params.forceWrite &&
    !isExplicitlyOffline &&
    cached &&
    !cached.isExplicitlyOffline &&
    nowMs - cached.lastDbWriteMs < STAFF_PRESENCE_WRITE_THROTTLE_MS
  ) {
    return {
      success: true,
      throttled: true,
      lastActiveAt: cached.lastActiveAt,
      isExplicitlyOffline: false
    };
  }

  const cleanSource = String(params.source || 'heartbeat').trim().slice(0, 32) || 'heartbeat';

  if (params.ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        success: false,
        lastActiveAt: nowIso,
        isExplicitlyOffline,
        statusCode: 503,
        error: 'Supabase client belum terkonfigurasi.'
      };
    }

    const { error } = await client
      .from('staff_presence')
      .upsert(
        {
          user_id: params.userId,
          last_active_at: nowIso,
          is_explicitly_offline: isExplicitlyOffline,
          last_source: cleanSource,
          updated_at: nowIso
        },
        { onConflict: 'user_id' }
      );

    if (error) {
      return {
        success: false,
        lastActiveAt: nowIso,
        isExplicitlyOffline,
        statusCode: 503,
        error: error.message
      };
    }

    presenceWriteThrottleMap.set(params.userId, {
      lastDbWriteMs: nowMs,
      lastActiveAt: nowIso,
      isExplicitlyOffline
    });

    return {
      success: true,
      throttled: false,
      lastActiveAt: nowIso,
      isExplicitlyOffline
    };
  }

  if (!params.ctx.isLocalJsonModeAllowed) {
    return {
      success: false,
      lastActiveAt: nowIso,
      isExplicitlyOffline,
      statusCode: 503,
      error: 'Database produksi tidak tersedia.'
    };
  }

  if (!params.ctx.localPresenceRows) {
    params.ctx.localPresenceRows = [];
  }
  const idx = params.ctx.localPresenceRows.findIndex(r => r.userId === params.userId);
  const nextRow: StaffPresenceRow = {
    userId: params.userId,
    lastActiveAt: nowIso,
    isExplicitlyOffline,
    lastSource: cleanSource,
    updatedAt: nowIso
  };
  if (idx >= 0) {
    params.ctx.localPresenceRows[idx] = nextRow;
  } else {
    params.ctx.localPresenceRows.push(nextRow);
  }
  params.ctx.saveLocalDb?.();

  presenceWriteThrottleMap.set(params.userId, {
    lastDbWriteMs: nowMs,
    lastActiveAt: nowIso,
    isExplicitlyOffline
  });

  return {
    success: true,
    throttled: false,
    lastActiveAt: nowIso,
    isExplicitlyOffline
  };
}

export async function getSuperadminStaffMonitoringData(params: {
  ctx: AttendanceBackendContext;
  dateWIB?: string | null;
  now?: Date;
}): Promise<{
  success: boolean;
  dateWIB: string;
  todayWIB: string;
  heartbeatTimeoutSeconds: number;
  summary?: StaffMonitoringSummary;
  staff?: StaffMonitoringItem[];
  statusCode?: number;
  code?: string;
  error?: string;
}> {
  const now = params.now || new Date();
  const todayWIB = getJakartaDateWib(now);
  const requestedDate = params.dateWIB ? String(params.dateWIB).trim() : todayWIB;
  if (!isValidAttendanceDateString(requestedDate)) {
    return {
      success: false,
      dateWIB: todayWIB,
      todayWIB,
      heartbeatTimeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
      statusCode: 400,
      code: 'INVALID_DATE_FORMAT',
      error: 'Format tanggal wajib YYYY-MM-DD (zona Asia/Jakarta).'
    };
  }

  let usersList: any[] = [];
  let attendanceRows: StaffAttendanceRow[] = [];
  let presenceRows: StaffPresenceRow[] = [];

  if (params.ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        success: false,
        dateWIB: requestedDate,
        todayWIB,
        heartbeatTimeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
        statusCode: 503,
        code: 'SUPABASE_NOT_CONFIGURED',
        error: 'Database Supabase belum terkonfigurasi.'
      };
    }

    const [usersRes, attRes, presRes] = await Promise.all([
      getUsersFromSupabase(false),
      client
        .from('staff_attendance')
        .select('*')
        .eq('attendance_date', requestedDate)
        .order('check_in_at', { ascending: false }),
      client.from('staff_presence').select('*')
    ]);

    if (!usersRes.success) {
      const usersErrMsg =
        typeof usersRes.error === 'string'
          ? usersRes.error
          : (usersRes.error as any)?.message || 'Gagal memuat daftar staf dari Supabase.';
      return {
        success: false,
        dateWIB: requestedDate,
        todayWIB,
        heartbeatTimeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
        statusCode: 503,
        code: 'USERS_QUERY_FAILED',
        error: usersErrMsg
      };
    }

    if (attRes.error) {
      return {
        success: false,
        dateWIB: requestedDate,
        todayWIB,
        heartbeatTimeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
        statusCode: 503,
        code: attRes.error.code === '42P01' ? 'SCHEMA_NOT_INITIALIZED' : 'ATTENDANCE_QUERY_FAILED',
        error: attRes.error.message || 'Gagal memuat data absensi staf.'
      };
    }

    if (presRes.error) {
      return {
        success: false,
        dateWIB: requestedDate,
        todayWIB,
        heartbeatTimeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
        statusCode: 503,
        code: presRes.error.code === '42P01' ? 'SCHEMA_NOT_INITIALIZED' : 'PRESENCE_QUERY_FAILED',
        error: presRes.error.message || 'Gagal memuat status kehadiran online staf.'
      };
    }

    usersList = usersRes.data || [];
    attendanceRows = (attRes.data || []).map(mapSupabaseAttendanceRow);
    presenceRows = (presRes.data || []).map(mapSupabasePresenceRow);
  } else if (params.ctx.isLocalJsonModeAllowed) {
    usersList = params.ctx.localUsers || [];
    attendanceRows = (params.ctx.localAttendanceRows || []).filter(
      r => r.attendanceDate === requestedDate
    );
    presenceRows = params.ctx.localPresenceRows || [];
  } else {
    return {
      success: false,
      dateWIB: requestedDate,
      todayWIB,
      heartbeatTimeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      error: 'Database produksi tidak tersedia.'
    };
  }

  let leaveSchedules: StaffWorkSchedule[] = [];
  let nationalHolidays: StaffNationalHoliday[] = [];
  if (params.ctx.leaveCtx) {
    const eligibleIds = usersList
      .filter(u => u && !u.isDeleted && u.active !== false && isAttendanceEligibleRole(u.role))
      .map(u => String(u.id));
    if (eligibleIds.length > 0) {
      try {
        const leaveRange = await getLeaveSchedulesMapForRange(
          params.ctx.leaveCtx,
          eligibleIds,
          requestedDate,
          requestedDate
        );
        if (!leaveRange.schemaMissing) {
          leaveSchedules = leaveRange.schedules;
          nationalHolidays = leaveRange.holidays;
        }
      } catch {
        // Leave tables remain optional until migration 026 is deployed
      }
    }
  }

  const snapshot = buildStaffMonitoringSnapshot({
    users: usersList,
    attendanceRows,
    presenceRows,
    dateWIB: requestedDate,
    nowMs: now.getTime(),
    timeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
    leaveSchedules: params.ctx.leaveCtx ? leaveSchedules : undefined,
    nationalHolidays: params.ctx.leaveCtx ? nationalHolidays : undefined
  });

  return {
    success: true,
    dateWIB: requestedDate,
    todayWIB,
    heartbeatTimeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
    summary: snapshot.summary,
    staff: snapshot.staff
  };
}

export async function authorizeAndFetchAttendanceSelfie(params: {
  ctx: AttendanceBackendContext;
  requesterUser: { id: string; role: string };
  storagePath?: string | null;
}): Promise<{
  success: boolean;
  statusCode: number;
  data?: Buffer;
  mimeType?: string;
  error?: string;
}> {
  const parsed = isSafeAttendanceSelfiePath(params.storagePath);
  if (!parsed.valid) {
    return {
      success: false,
      statusCode: 400,
      error: 'error' in parsed ? parsed.error : 'Path selfie tidak valid.'
    };
  }

  const isSuperAdmin = params.requesterUser.role === 'super_admin';
  const isOwner = params.requesterUser.id === parsed.ownerUserId;
  if (!isSuperAdmin && !isOwner) {
    return {
      success: false,
      statusCode: 403,
      error: 'Akses Ditolak: Anda tidak memiliki izin melihat bukti selfie absensi staf lain.'
    };
  }

  const ext = path.extname(parsed.normalizedPath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp'
  };
  const inferredMime = mimeMap[ext] || 'image/jpeg';

  if (params.ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        success: false,
        statusCode: 503,
        error: 'Supabase client belum aktif.'
      };
    }

    const { data, error } = await client.storage
      .from(ATTENDANCE_STORAGE_BUCKET)
      .download(parsed.normalizedPath);

    if (error || !data) {
      return {
        success: false,
        statusCode: 404,
        error: error?.message || 'File foto selfie absensi tidak ditemukan di storage privat.'
      };
    }

    const arrayBuffer = await data.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return {
      success: true,
      statusCode: 200,
      data: buffer,
      mimeType: (data as any).type || inferredMime
    };
  }

  if (!params.ctx.isLocalJsonModeAllowed) {
    return {
      success: false,
      statusCode: 503,
      error: 'Storage produksi tidak tersedia.'
    };
  }

  const root = getLocalUploadsAttendanceRoot();
  const targetFile = path.resolve(root, parsed.normalizedPath);
  if (!targetFile.startsWith(root + path.sep) || !fs.existsSync(targetFile)) {
    return {
      success: false,
      statusCode: 404,
      error: 'File foto selfie absensi tidak ditemukan.'
    };
  }

  return {
    success: true,
    statusCode: 200,
    data: fs.readFileSync(targetFile),
    mimeType: inferredMime
  };
}

// ==============================================================================
// MANAGEMENT INSTALLER — ATTENDANCE MONITORING (READ-ONLY, ROLE-SCOPED)
// ==============================================================================

export const MAX_INSTALLER_ATTENDANCE_RANGE_DAYS = 31;

export type InstallerAttendanceStatus = 'HADIR' | 'BELUM CHECK-IN';

export interface InstallerAttendanceActor {
  id: string;
  role: string;
  name?: string;
  username?: string;
  contractorId?: string | null;
  contractor?: string | null;
  area?: string | null;
}

export interface InstallerAttendanceFilters {
  dateFrom?: string | null;
  dateTo?: string | null;
  installerId?: string | null;
  contractor?: string | null;
  area?: string | null;
  status?: string | null;
  search?: string | null;
}

export interface InstallerAttendanceRecordItem {
  id: string;
  userId: string;
  userCode: string;
  name: string;
  username: string;
  contractor: string;
  contractorId: string | null;
  area: string;
  phone: string;
  accountActive: boolean;
  attendanceDate: string;
  hasCheckedIn: boolean;
  attendanceStatus: InstallerAttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  workDurationMinutes: number | null;
  latitude: number | null;
  longitude: number | null;
  gpsAccuracy: number | null;
  selfiePath: string | null;
  selfieViewUrl: string | null;
  isOnline: boolean;
  onlineStatus: 'Online' | 'Offline';
  lastActiveAt: string | null;
  notes: string;
  isOnLeave?: boolean;
  leaveType?: LeaveType | null;
  leaveScheduleId?: string | null;
  leaveNotes?: string | null;
  nationalHolidayName?: string | null;
  attendanceExempt?: boolean;
}

export interface InstallerAttendanceSummary {
  totalInstaller: number;
  totalRecords: number;
  hadir: number;
  belumCheckIn: number;
  selesai: number;
  izinSakit: number | null;
  onLeave?: number;
  checkInRatePercent: number;
}

export interface InstallerAttendanceCapabilities {
  checkInSupported: boolean;
  checkOutSupported: boolean;
  workDurationSupported: boolean;
  scheduleLateRuleSupported: boolean;
  leaveStatusSupported: boolean;
  selfieViewSupported: boolean;
  unsupportedStatuses: string[];
  integrationNote: string;
}

export interface InstallerRosterOption {
  userId: string;
  userCode: string;
  name: string;
  username: string;
  contractor: string;
  area: string;
  accountActive: boolean;
}

export function enumerateWibDates(dateFrom: string, dateTo: string): string[] {
  const [fy, fm, fd] = dateFrom.split('-').map(Number);
  const [ty, tm, td] = dateTo.split('-').map(Number);
  const startUtc = Date.UTC(fy, fm - 1, fd);
  const endUtc = Date.UTC(ty, tm - 1, td);
  const dates: string[] = [];
  for (let ms = startUtc; ms <= endUtc; ms += 86_400_000) {
    const dt = new Date(ms);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
  }
  return dates;
}

export function isValidAttendanceDateRange(
  rawFrom?: string | null,
  rawTo?: string | null,
  fallbackDateWib = getJakartaDateWib()
):
  | { valid: true; dateFrom: string; dateTo: string; dates: string[] }
  | { valid: false; code: string; error: string } {
  const fromStr = (rawFrom && rawFrom.trim()) || (rawTo && rawTo.trim()) || fallbackDateWib;
  const toStr = (rawTo && rawTo.trim()) || fromStr;

  if (!isValidAttendanceDateString(fromStr) || !isValidAttendanceDateString(toStr)) {
    return {
      valid: false,
      code: 'INVALID_DATE_FORMAT',
      error: 'Format tanggal wajib YYYY-MM-DD (zona Asia/Jakarta).'
    };
  }
  if (fromStr > toStr) {
    return {
      valid: false,
      code: 'INVALID_DATE_RANGE',
      error: 'Tanggal awal tidak boleh lebih besar daripada tanggal akhir.'
    };
  }
  const dates = enumerateWibDates(fromStr, toStr);
  if (dates.length > MAX_INSTALLER_ATTENDANCE_RANGE_DAYS) {
    return {
      valid: false,
      code: 'DATE_RANGE_TOO_LARGE',
      error: `Rentang tanggal maksimal adalah ${MAX_INSTALLER_ATTENDANCE_RANGE_DAYS} hari.`
    };
  }
  return { valid: true, dateFrom: fromStr, dateTo: toStr, dates };
}

export function isInstallerWithinActorScope(
  actor: InstallerAttendanceActor,
  installer: any
): boolean {
  if (!actor || !installer || installer.isDeleted) return false;
  if (String(installer.role || '').trim().toLowerCase() !== 'installer') return false;

  const actorRole = String(actor.role || '').trim().toLowerCase();
  if (actorRole === 'super_admin') return true;
  if (actorRole !== 'leader') return false;

  const contrOk = doesContractorScopeMatch({
    userContractorId: actor.contractorId,
    userContractorName: actor.contractor,
    targetContractorId: installer.contractorId ?? installer.contractor_id,
    targetContractorName: installer.contractor
  });
  if (!contrOk) return false;

  const lArea = String(actor.area || '').trim();
  const iArea = String(installer.area || '').trim();
  if (lArea && iArea && !isAreaMatch(iArea, lArea)) {
    return false;
  }
  return true;
}

function normalizeInstallerStatusFilter(raw?: string | null): 'ALL' | 'HADIR' | 'BELUM CHECK-IN' {
  const norm = String(raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!norm || norm === 'ALL' || norm === 'SEMUA') return 'ALL';
  if (norm === 'HADIR' || norm === 'CHECK-IN' || norm === 'CHECKED_IN' || norm === 'CHECKED IN') {
    return 'HADIR';
  }
  if (norm === 'BELUM CHECK-IN' || norm === 'BELUM_CHECK_IN' || norm === 'NOT CHECKED IN' || norm === 'NOT_CHECKED_IN') {
    return 'BELUM CHECK-IN';
  }
  return 'ALL';
}

export function buildInstallerAttendanceCapabilities(
  actorRole: string,
  leaveStatusSupported = false
): InstallerAttendanceCapabilities {
  return {
    checkInSupported: true,
    checkOutSupported: false,
    workDurationSupported: false,
    scheduleLateRuleSupported: false,
    leaveStatusSupported,
    selfieViewSupported: String(actorRole || '').trim().toLowerCase() === 'super_admin',
    unsupportedStatuses: leaveStatusSupported
      ? ['SELESAI', 'TERLAMBAT', 'ALPHA']
      : ['SELESAI', 'TERLAMBAT', 'IZIN', 'SAKIT', 'ALPHA'],
    integrationNote: leaveStatusSupported
      ? 'Data check-in harian dan lokasi GPS bersumber dari tabel staff_attendance (Asia/Jakarta WIB) serta terintegrasi dengan jadwal Libur/Izin/Cuti/Sakit dan hari libur nasional.'
      : 'Data check-in harian dan lokasi GPS bersumber langsung dari tabel staff_attendance (Asia/Jakarta WIB). Pencatatan check-out, durasi shift kerja, aturan jam masuk (Terlambat), dan pengajuan Izin/Sakit/Alpha belum tersedia pada skema database saat ini.'
  };
}

export function buildInstallerAttendanceMonitoringSnapshot(params: {
  actor: InstallerAttendanceActor;
  users: any[];
  attendanceRows: StaffAttendanceRow[];
  presenceRows: StaffPresenceRow[];
  dates: string[];
  filters?: InstallerAttendanceFilters;
  nowMs?: number;
  timeoutSeconds?: number;
  leaveSchedules?: StaffWorkSchedule[];
  nationalHolidays?: StaffNationalHoliday[];
  leaveStatusSupported?: boolean;
}): {
  summary: InstallerAttendanceSummary;
  records: InstallerAttendanceRecordItem[];
  scopedRoster: InstallerRosterOption[];
  filterOptions: {
    contractors: string[];
    areas: string[];
  };
  capabilities: InstallerAttendanceCapabilities;
} {
  const nowMs = params.nowMs ?? Date.now();
  const timeoutSeconds = params.timeoutSeconds ?? STAFF_PRESENCE_TIMEOUT_SECONDS;
  const actorRole = String(params.actor.role || '').trim().toLowerCase();
  const canViewSelfie = actorRole === 'super_admin';
  const filters = params.filters || {};

  // 1. Scope installers strictly on server before applying any query filters
  const scopedUsers = (params.users || [])
    .filter(u => isInstallerWithinActorScope(params.actor, u))
    .sort((a, b) => String(a.name || a.username || '').localeCompare(String(b.name || b.username || ''), 'id-ID'));

  const scopedRoster: InstallerRosterOption[] = scopedUsers.map(u => ({
    userId: String(u.id),
    userCode: String(u.userId || u.id),
    name: String(u.name || u.username || u.id),
    username: String(u.username || ''),
    contractor: String(u.contractor || ''),
    area: String(u.area || ''),
    accountActive: u.active !== false
  }));

  const contractorSet = new Set<string>();
  const areaSet = new Set<string>();
  for (const r of scopedRoster) {
    if (r.contractor.trim()) contractorSet.add(r.contractor.trim());
    if (r.area.trim()) areaSet.add(r.area.trim());
  }

  // 2. Index attendance by `${userId}::${attendanceDate}` and presence by userId
  const attendanceMap = new Map<string, StaffAttendanceRow>();
  for (const row of params.attendanceRows || []) {
    if (!row || !row.userId || !row.attendanceDate) continue;
    attendanceMap.set(`${String(row.userId)}::${String(row.attendanceDate)}`, row);
  }

  const presenceMap = new Map<string, StaffPresenceRow>();
  for (const row of params.presenceRows || []) {
    if (!row || !row.userId) continue;
    presenceMap.set(String(row.userId), row);
  }

  // 3. Parse concurrent filters
  const installerIdFilter = String(filters.installerId || '').trim();
  const contractorFilter = String(filters.contractor || '').trim();
  const areaFilter = String(filters.area || '').trim();
  const statusFilter = normalizeInstallerStatusFilter(filters.status);
  const searchQuery = String(filters.search || '').trim().toLowerCase();

  const candidateUsers = scopedUsers.filter(u => {
    const uid = String(u.id);
    if (installerIdFilter && installerIdFilter !== 'ALL' && uid !== installerIdFilter) {
      return false;
    }
    if (
      contractorFilter &&
      contractorFilter !== 'ALL' &&
      String(u.contractor || '').trim().toLowerCase() !== contractorFilter.toLowerCase()
    ) {
      return false;
    }
    if (
      areaFilter &&
      areaFilter !== 'ALL' &&
      String(u.area || '').trim().toLowerCase() !== areaFilter.toLowerCase()
    ) {
      return false;
    }
    if (searchQuery) {
      const hay = [u.name, u.username, u.userId, u.contractor, u.area]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  });

  const leaveMap = new Map<string, StaffWorkSchedule>();
  for (const s of params.leaveSchedules || []) {
    if (!s || !s.userId || !s.scheduleDate || s.status !== 'APPROVED') continue;
    leaveMap.set(`${String(s.userId)}::${String(s.scheduleDate)}`, s);
  }
  const holidayMap = new Map<string, StaffNationalHoliday>();
  for (const h of params.nationalHolidays || []) {
    if (!h || !h.isActive || !h.holidayDate) continue;
    holidayMap.set(String(h.holidayDate), h);
  }
  const leaveSupported = Boolean(params.leaveStatusSupported);

  // 4. Build date-expanded actual rows
  const records: InstallerAttendanceRecordItem[] = [];
  for (const dateStr of params.dates) {
    const hol = holidayMap.get(dateStr) || null;
    for (const u of candidateUsers) {
      const uid = String(u.id);
      const att = attendanceMap.get(`${uid}::${dateStr}`) || null;
      const pres = presenceMap.get(uid) || null;
      const leaveSched = leaveMap.get(`${uid}::${dateStr}`) || null;
      const onlineEval = computeStaffOnlineStatus(pres, nowMs, timeoutSeconds);
      const hasCheckedIn = Boolean(att);
      const attendanceStatus: InstallerAttendanceStatus = hasCheckedIn ? 'HADIR' : 'BELUM CHECK-IN';

      if (statusFilter !== 'ALL' && attendanceStatus !== statusFilter) {
        continue;
      }

      const accountActive = u.active !== false;
      let notes = '';
      if (!accountActive) {
        notes = 'Akun Installer nonaktif';
      } else if (leaveSched) {
        notes = hasCheckedIn
          ? `Check-in tercatat • Jadwal ${leaveSched.leaveType}`
          : `Jadwal ${leaveSched.leaveType}${leaveSched.notes ? ` (${leaveSched.notes})` : ''}`;
      } else if (hol) {
        notes = hasCheckedIn
          ? `Check-in tercatat • Hari Libur: ${hol.name}`
          : `Hari Libur Nasional: ${hol.name}`;
      } else if (hasCheckedIn) {
        notes = onlineEval.isOnline ? 'Check-in tercatat • Sesi online aktif' : 'Check-in harian tercatat';
      } else {
        notes = onlineEval.isOnline ? 'Belum check-in harian • Sesi online terdeteksi' : 'Belum ada catatan check-in harian';
      }

      records.push({
        id: `${uid}_${dateStr}`,
        userId: uid,
        userCode: String(u.userId || uid),
        name: String(u.name || u.username || uid),
        username: String(u.username || ''),
        contractor: String(u.contractor || ''),
        contractorId: u.contractorId ? String(u.contractorId) : null,
        area: String(u.area || ''),
        phone: String(u.phone || ''),
        accountActive,
        attendanceDate: dateStr,
        hasCheckedIn,
        attendanceStatus,
        checkInAt: att?.checkInAt || null,
        checkOutAt: null,
        workDurationMinutes: null,
        latitude: att && isValidAttendanceCoordinate(att.latitude, att.longitude) ? att.latitude : null,
        longitude: att && isValidAttendanceCoordinate(att.latitude, att.longitude) ? att.longitude : null,
        gpsAccuracy: att?.gpsAccuracy ?? null,
        selfiePath: canViewSelfie ? att?.selfiePath || null : null,
        selfieViewUrl: canViewSelfie ? buildAttendanceSelfieViewUrl(att?.selfiePath || null) : null,
        isOnline: onlineEval.isOnline,
        onlineStatus: onlineEval.onlineStatus,
        lastActiveAt: onlineEval.lastActiveAt,
        notes,
        isOnLeave: Boolean(leaveSched),
        leaveType: leaveSched?.leaveType || null,
        leaveScheduleId: leaveSched?.id || null,
        leaveNotes: leaveSched?.notes || null,
        nationalHolidayName: hol ? hol.name : null,
        attendanceExempt: Boolean(leaveSched || hol)
      });
    }
  }

  records.sort((a, b) => {
    if (a.attendanceDate !== b.attendanceDate) {
      return a.attendanceDate > b.attendanceDate ? -1 : 1;
    }
    if (a.hasCheckedIn !== b.hasCheckedIn) return a.hasCheckedIn ? -1 : 1;
    if (a.checkInAt && b.checkInAt && a.checkInAt !== b.checkInAt) {
      return a.checkInAt > b.checkInAt ? -1 : 1;
    }
    return a.name.localeCompare(b.name, 'id-ID');
  });

  const distinctInstallerIds = new Set(records.map(r => r.userId));
  const hadir = records.filter(r => r.hasCheckedIn).length;
  const totalRecords = records.length;
  const belumCheckIn = Math.max(0, totalRecords - hadir);
  const onLeaveCount = records.filter(r => r.isOnLeave).length;
  const izinSakitCount = leaveSupported
    ? records.filter(r => r.leaveType === 'IZIN' || r.leaveType === 'SAKIT').length
    : null;

  return {
    summary: {
      totalInstaller: distinctInstallerIds.size,
      totalRecords,
      hadir,
      belumCheckIn,
      selesai: 0,
      izinSakit: izinSakitCount,
      onLeave: leaveSupported ? onLeaveCount : undefined,
      checkInRatePercent: totalRecords > 0 ? Math.round((hadir / totalRecords) * 100) : 0
    },
    records,
    scopedRoster,
    filterOptions: {
      contractors: Array.from(contractorSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
      areas: Array.from(areaSet).sort((a, b) => a.localeCompare(b, 'id-ID'))
    },
    capabilities: buildInstallerAttendanceCapabilities(actorRole, leaveSupported)
  };
}

export async function getInstallerAttendanceMonitoringData(params: {
  ctx: AttendanceBackendContext;
  actor: InstallerAttendanceActor;
  filters?: InstallerAttendanceFilters;
  now?: Date;
}): Promise<{
  success: boolean;
  dateFrom: string;
  dateTo: string;
  todayWIB: string;
  summary?: InstallerAttendanceSummary;
  records?: InstallerAttendanceRecordItem[];
  scopedRoster?: InstallerRosterOption[];
  filterOptions?: { contractors: string[]; areas: string[] };
  capabilities?: InstallerAttendanceCapabilities;
  statusCode?: number;
  code?: string;
  error?: string;
}> {
  const actorRole = String(params.actor?.role || '').trim().toLowerCase();
  if (actorRole !== 'super_admin' && actorRole !== 'leader') {
    return {
      success: false,
      dateFrom: getJakartaDateWib(params.now),
      dateTo: getJakartaDateWib(params.now),
      todayWIB: getJakartaDateWib(params.now),
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Akses Ditolak: Hanya Leader Area dan Super Admin yang berwenang memantau absensi Installer.'
    };
  }

  const now = params.now || new Date();
  const todayWIB = getJakartaDateWib(now);
  const rangeCheck = isValidAttendanceDateRange(
    params.filters?.dateFrom,
    params.filters?.dateTo,
    todayWIB
  );
  if (!rangeCheck.valid) {
    const errMsg = 'error' in rangeCheck ? rangeCheck.error : 'Rentang tanggal tidak valid.';
    const errCode = 'code' in rangeCheck ? rangeCheck.code : 'INVALID_DATE_RANGE';
    return {
      success: false,
      dateFrom: todayWIB,
      dateTo: todayWIB,
      todayWIB,
      statusCode: 400,
      code: errCode,
      error: errMsg
    };
  }

  let usersList: any[] = [];
  let attendanceRows: StaffAttendanceRow[] = [];
  let presenceRows: StaffPresenceRow[] = [];

  if (params.ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        success: false,
        dateFrom: rangeCheck.dateFrom,
        dateTo: rangeCheck.dateTo,
        todayWIB,
        statusCode: 503,
        code: 'SUPABASE_NOT_CONFIGURED',
        error: 'Database Supabase belum terkonfigurasi.'
      };
    }

    const usersRes = await getUsersFromSupabase(false);
    if (!usersRes.success) {
      const msg =
        typeof usersRes.error === 'string'
          ? usersRes.error
          : (usersRes.error as any)?.message || 'Gagal memuat daftar Installer dari Supabase.';
      return {
        success: false,
        dateFrom: rangeCheck.dateFrom,
        dateTo: rangeCheck.dateTo,
        todayWIB,
        statusCode: 503,
        code: 'USERS_QUERY_FAILED',
        error: msg
      };
    }

    usersList = usersRes.data || [];
    const scopedIds = usersList
      .filter(u => isInstallerWithinActorScope(params.actor, u))
      .map(u => String(u.id));

    if (scopedIds.length > 0) {
      const [attRes, presRes] = await Promise.all([
        client
          .from('staff_attendance')
          .select('*')
          .in('user_id', scopedIds)
          .gte('attendance_date', rangeCheck.dateFrom)
          .lte('attendance_date', rangeCheck.dateTo)
          .order('attendance_date', { ascending: false }),
        client.from('staff_presence').select('*').in('user_id', scopedIds)
      ]);

      if (attRes.error) {
        return {
          success: false,
          dateFrom: rangeCheck.dateFrom,
          dateTo: rangeCheck.dateTo,
          todayWIB,
          statusCode: 503,
          code: attRes.error.code === '42P01' ? 'SCHEMA_NOT_INITIALIZED' : 'ATTENDANCE_QUERY_FAILED',
          error: sanitizeAttendanceDbErrorMessage(attRes.error, 'Gagal memuat data absensi Installer.')
        };
      }

      if (presRes.error) {
        return {
          success: false,
          dateFrom: rangeCheck.dateFrom,
          dateTo: rangeCheck.dateTo,
          todayWIB,
          statusCode: 503,
          code: presRes.error.code === '42P01' ? 'SCHEMA_NOT_INITIALIZED' : 'PRESENCE_QUERY_FAILED',
          error: presRes.error.message || 'Gagal memuat status online Installer.'
        };
      }

      attendanceRows = (attRes.data || []).map(mapSupabaseAttendanceRow);
      presenceRows = (presRes.data || []).map(mapSupabasePresenceRow);
    }
  } else if (params.ctx.isLocalJsonModeAllowed) {
    usersList = params.ctx.localUsers || [];
    attendanceRows = (params.ctx.localAttendanceRows || []).filter(
      r => r.attendanceDate >= rangeCheck.dateFrom && r.attendanceDate <= rangeCheck.dateTo
    );
    presenceRows = params.ctx.localPresenceRows || [];
  } else {
    return {
      success: false,
      dateFrom: rangeCheck.dateFrom,
      dateTo: rangeCheck.dateTo,
      todayWIB,
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      error: 'Database produksi tidak tersedia.'
    };
  }

  let leaveSchedules: StaffWorkSchedule[] = [];
  let nationalHolidays: StaffNationalHoliday[] = [];
  let leaveStatusSupported = false;

  if (params.ctx.leaveCtx) {
    const scopedInstallerIds = usersList
      .filter(u => isInstallerWithinActorScope(params.actor, u))
      .map(u => String(u.id));
    if (scopedInstallerIds.length > 0) {
      try {
        const leaveRange = await getLeaveSchedulesMapForRange(
          params.ctx.leaveCtx,
          scopedInstallerIds,
          rangeCheck.dateFrom,
          rangeCheck.dateTo
        );
        if (!leaveRange.schemaMissing) {
          leaveSchedules = leaveRange.schedules;
          nationalHolidays = leaveRange.holidays;
          leaveStatusSupported = true;
        }
      } catch {
        leaveStatusSupported = false;
      }
    }
  }

  const snapshot = buildInstallerAttendanceMonitoringSnapshot({
    actor: params.actor,
    users: usersList,
    attendanceRows,
    presenceRows,
    dates: rangeCheck.dates,
    filters: params.filters,
    nowMs: now.getTime(),
    timeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
    leaveSchedules,
    nationalHolidays,
    leaveStatusSupported
  });

  return {
    success: true,
    dateFrom: rangeCheck.dateFrom,
    dateTo: rangeCheck.dateTo,
    todayWIB,
    summary: snapshot.summary,
    records: snapshot.records,
    scopedRoster: snapshot.scopedRoster,
    filterOptions: snapshot.filterOptions,
    capabilities: snapshot.capabilities
  };
}

export async function getInstallerAttendanceHistoryData(params: {
  ctx: AttendanceBackendContext;
  actor: InstallerAttendanceActor;
  installerId: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  now?: Date;
}): Promise<{
  success: boolean;
  dateFrom: string;
  dateTo: string;
  todayWIB: string;
  installer?: InstallerRosterOption;
  summary?: {
    totalDays: number;
    hadirDays: number;
    belumCheckInDays: number;
    selesaiDays: number;
  };
  records?: InstallerAttendanceRecordItem[];
  capabilities?: InstallerAttendanceCapabilities;
  statusCode?: number;
  code?: string;
  error?: string;
}> {
  const actorRole = String(params.actor?.role || '').trim().toLowerCase();
  if (actorRole !== 'super_admin' && actorRole !== 'leader') {
    return {
      success: false,
      dateFrom: getJakartaDateWib(params.now),
      dateTo: getJakartaDateWib(params.now),
      todayWIB: getJakartaDateWib(params.now),
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Akses Ditolak: Hanya Leader Area dan Super Admin yang dapat melihat riwayat absensi Installer.'
    };
  }

  const now = params.now || new Date();
  const todayWIB = getJakartaDateWib(now);
  const rangeCheck = isValidAttendanceDateRange(params.dateFrom, params.dateTo, todayWIB);
  if (!rangeCheck.valid) {
    const errMsg = 'error' in rangeCheck ? rangeCheck.error : 'Rentang tanggal tidak valid.';
    const errCode = 'code' in rangeCheck ? rangeCheck.code : 'INVALID_DATE_RANGE';
    return {
      success: false,
      dateFrom: todayWIB,
      dateTo: todayWIB,
      todayWIB,
      statusCode: 400,
      code: errCode,
      error: errMsg
    };
  }

  let usersList: any[] = [];
  let attendanceRows: StaffAttendanceRow[] = [];
  let presenceRows: StaffPresenceRow[] = [];

  if (params.ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        success: false,
        dateFrom: rangeCheck.dateFrom,
        dateTo: rangeCheck.dateTo,
        todayWIB,
        statusCode: 503,
        code: 'SUPABASE_NOT_CONFIGURED',
        error: 'Database Supabase belum terkonfigurasi.'
      };
    }

    const usersRes = await getUsersFromSupabase(false);
    if (!usersRes.success) {
      return {
        success: false,
        dateFrom: rangeCheck.dateFrom,
        dateTo: rangeCheck.dateTo,
        todayWIB,
        statusCode: 503,
        code: 'USERS_QUERY_FAILED',
        error: 'Gagal memuat data Installer dari Supabase.'
      };
    }
    usersList = usersRes.data || [];
  } else if (params.ctx.isLocalJsonModeAllowed) {
    usersList = params.ctx.localUsers || [];
  } else {
    return {
      success: false,
      dateFrom: rangeCheck.dateFrom,
      dateTo: rangeCheck.dateTo,
      todayWIB,
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      error: 'Database produksi tidak tersedia.'
    };
  }

  const targetUser = usersList.find(
    u =>
      u &&
      !u.isDeleted &&
      String(u.role || '').trim().toLowerCase() === 'installer' &&
      (String(u.id) === params.installerId || String(u.userId || '') === params.installerId)
  );

  if (!targetUser) {
    return {
      success: false,
      dateFrom: rangeCheck.dateFrom,
      dateTo: rangeCheck.dateTo,
      todayWIB,
      statusCode: 404,
      code: 'INSTALLER_NOT_FOUND',
      error: 'Data Installer tidak ditemukan.'
    };
  }

  if (!isInstallerWithinActorScope(params.actor, targetUser)) {
    return {
      success: false,
      dateFrom: rangeCheck.dateFrom,
      dateTo: rangeCheck.dateTo,
      todayWIB,
      statusCode: 403,
      code: 'FORBIDDEN_SCOPE',
      error: 'Akses Ditolak: Anda hanya dapat melihat riwayat absensi Installer pada vendor dan area Anda.'
    };
  }

  if (params.ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient()!;
    const [attRes, presRes] = await Promise.all([
      client
        .from('staff_attendance')
        .select('*')
        .eq('user_id', targetUser.id)
        .gte('attendance_date', rangeCheck.dateFrom)
        .lte('attendance_date', rangeCheck.dateTo)
        .order('attendance_date', { ascending: false }),
      client.from('staff_presence').select('*').eq('user_id', targetUser.id)
    ]);

    if (attRes.error) {
      return {
        success: false,
        dateFrom: rangeCheck.dateFrom,
        dateTo: rangeCheck.dateTo,
        todayWIB,
        statusCode: 503,
        code: 'ATTENDANCE_QUERY_FAILED',
        error: sanitizeAttendanceDbErrorMessage(attRes.error, 'Gagal memuat riwayat absensi Installer.')
      };
    }

    attendanceRows = (attRes.data || []).map(mapSupabaseAttendanceRow);
    presenceRows = presRes.data ? presRes.data.map(mapSupabasePresenceRow) : [];
  } else {
    attendanceRows = (params.ctx.localAttendanceRows || []).filter(
      r =>
        r.userId === String(targetUser.id) &&
        r.attendanceDate >= rangeCheck.dateFrom &&
        r.attendanceDate <= rangeCheck.dateTo
    );
    presenceRows = (params.ctx.localPresenceRows || []).filter(
      r => r.userId === String(targetUser.id)
    );
  }

  let leaveSchedules: StaffWorkSchedule[] = [];
  let nationalHolidays: StaffNationalHoliday[] = [];
  let leaveStatusSupported = false;
  if (params.ctx.leaveCtx) {
    try {
      const leaveRange = await getLeaveSchedulesMapForRange(
        params.ctx.leaveCtx,
        [String(targetUser.id)],
        rangeCheck.dateFrom,
        rangeCheck.dateTo
      );
      if (!leaveRange.schemaMissing) {
        leaveSchedules = leaveRange.schedules;
        nationalHolidays = leaveRange.holidays;
        leaveStatusSupported = true;
      }
    } catch {
      leaveStatusSupported = false;
    }
  }

  const snapshot = buildInstallerAttendanceMonitoringSnapshot({
    actor: params.actor,
    users: [targetUser],
    attendanceRows,
    presenceRows,
    dates: rangeCheck.dates,
    nowMs: now.getTime(),
    timeoutSeconds: STAFF_PRESENCE_TIMEOUT_SECONDS,
    leaveSchedules,
    nationalHolidays,
    leaveStatusSupported
  });

  return {
    success: true,
    dateFrom: rangeCheck.dateFrom,
    dateTo: rangeCheck.dateTo,
    todayWIB,
    installer: snapshot.scopedRoster[0],
    summary: {
      totalDays: snapshot.records.length,
      hadirDays: snapshot.summary.hadir,
      belumCheckInDays: snapshot.summary.belumCheckIn,
      selesaiDays: 0
    },
    records: snapshot.records,
    capabilities: snapshot.capabilities
  };
}
