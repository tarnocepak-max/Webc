import { authenticatedFetch } from './authService.ts';
import type {
  InstallerAttendanceHistoryResponse,
  InstallerAttendanceMonitoringResponse,
  StaffAttendanceAdminResponse,
  StaffAttendanceRecord,
  StaffAttendanceTodayResponse
} from '../types/attendance.ts';

export const PURE_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generates a pure RFC 4122 v4 UUID without any prefix (never uses `att_`).
 */
export function generatePureUuid(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID().toLowerCase();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Normalizes any legacy `att_`-prefixed UUID into a clean lowercase PostgreSQL UUID.
 * Returns null if the stripped value is not a valid UUID.
 */
export function normalizeAttendanceUuid(rawId: unknown): string | null {
  if (typeof rawId !== 'string') return null;
  const cleaned = rawId.trim().replace(/^att_/i, '').trim();
  if (!cleaned || !PURE_UUID_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned.toLowerCase();
}

/**
 * Normalizes any `id` on an attendance record object so UI/state never carries `att_` prefixes.
 */
export function sanitizeAttendanceRecord<T extends Partial<StaffAttendanceRecord> | null | undefined>(
  record: T
): T {
  if (!record || typeof record !== 'object') return record;
  if (typeof record.id === 'string') {
    const normalized = normalizeAttendanceUuid(record.id);
    if (normalized && normalized !== record.id) {
      return {
        ...record,
        id: normalized
      };
    }
  }
  return record;
}

/**
 * Scans browser localStorage for any legacy cached attendance entries containing `att_`-prefixed IDs
 * and normalizes or cleans them so stale local state cannot poison retries.
 */
export function sanitizeLegacyAttendanceLocalStorage(): number {
  let cleanedCount = 0;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && /(attendance|absensi)/i.test(k)) {
        keys.push(k);
      }
    }

    for (const key of keys) {
      const raw = storage.getItem(key);
      if (!raw || !/att_/i.test(raw)) continue;

      if (/^att_/i.test(raw.trim())) {
        const normalized = normalizeAttendanceUuid(raw);
        if (normalized) {
          storage.setItem(key, normalized);
        } else {
          storage.removeItem(key);
        }
        cleanedCount += 1;
        continue;
      }

      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          let mutated = false;
          for (const field of ['id', 'attendanceId', 'attemptId', 'clientAttemptId']) {
            if (typeof parsed[field] === 'string' && /^att_/i.test(parsed[field])) {
              const norm = normalizeAttendanceUuid(parsed[field]);
              if (norm) {
                parsed[field] = norm;
              } else {
                delete parsed[field];
              }
              mutated = true;
            }
          }
          if (mutated) {
            storage.setItem(key, JSON.stringify(parsed));
            cleanedCount += 1;
          }
        }
      } catch {
        storage.removeItem(key);
        cleanedCount += 1;
      }
    }
  } catch {
    // Non-fatal storage cleanup
  }
  return cleanedCount;
}

/**
 * Converts technical backend/network/SQL errors into friendly Indonesian UI copy,
 * while logging the detailed error to the browser console for diagnostics.
 */
export const ATTENDANCE_CHECK_TIMEOUT_MS = 9_000;

export function formatFriendlyAttendanceError(
  err: unknown,
  context = 'attendance'
): string {
  console.error(`[StaffAttendance][${context}]`, err);

  const rawMsg =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err
      ? String((err as any).message || '')
      : '';
  const lower = rawMsg.toLowerCase();
  const isFetchContext = context === 'fetch-today';

  if (
    lower.includes('invalid input syntax for type uuid') ||
    lower.includes('22p02') ||
    lower.includes('att_')
  ) {
    return 'Terjadi kesalahan format data absensi. Silakan tekan "Kirim Ulang" atau "Ambil Ulang Foto".';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network error')) {
    return isFetchContext
      ? 'Koneksi internet ke server terganggu saat memeriksa status absensi harian. Silakan tekan "Coba Lagi".'
      : 'Koneksi internet ke server terganggu. Periksa jaringan Anda lalu tekan "Kirim Ulang".';
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
    return isFetchContext
      ? 'Waktu pemeriksaan status absensi harian habis. Silakan tekan "Coba Lagi".'
      : 'Waktu pengiriman absensi ke server habis. Silakan tekan "Kirim Ulang".';
  }
  if (lower.includes('http 401') || lower.includes('unauthorized') || lower.includes('sesi')) {
    return 'Sesi login Anda perlu diperbarui. Silakan keluar dan masuk kembali.';
  }
  if (lower.includes('http 503') || lower.includes('database') || lower.includes('supabase')) {
    return isFetchContext
      ? 'Server absensi sedang sibuk atau belum terhubung. Silakan tekan "Coba Lagi" beberapa saat lagi.'
      : 'Server absensi sedang sibuk atau belum terhubung. Silakan tekan "Kirim Ulang" beberapa saat lagi.';
  }
  if (rawMsg && !/(sql|postgres|pgrst|syntax|exception|stack|supabase)/i.test(rawMsg)) {
    return rawMsg;
  }
  return isFetchContext
    ? 'Gagal memeriksa status absensi harian dari server. Silakan tekan "Coba Lagi".'
    : 'Gagal mengirim data absensi ke server. Silakan tekan "Kirim Ulang" atau "Ambil Ulang Foto".';
}

export async function fetchTodayAttendance(): Promise<StaffAttendanceTodayResponse> {
  sanitizeLegacyAttendanceLocalStorage();
  let res: Response;
  try {
    res = await authenticatedFetch(
      '/api/attendance/today',
      {
        method: 'GET'
      },
      { timeoutMs: ATTENDANCE_CHECK_TIMEOUT_MS }
    );
  } catch (err) {
    throw new Error(formatFriendlyAttendanceError(err, 'fetch-today'));
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(
      formatFriendlyAttendanceError(
        json?.error || `Gagal memeriksa status absensi harian (HTTP ${res.status}).`,
        'fetch-today'
      )
    );
  }
  return {
    ...(json as StaffAttendanceTodayResponse),
    attendance: json.attendance ? sanitizeAttendanceRecord(json.attendance) : null
  };
}

export async function submitAttendanceCheckIn(params: {
  latitude: number;
  longitude: number;
  gpsAccuracy?: number | null;
  selfieDataUrl: string;
  mimeType?: string;
  fileName?: string;
  attemptId?: string | null;
}): Promise<{
  success: boolean;
  alreadyCheckedIn: boolean;
  attendanceDateWIB: string;
  attendance: StaffAttendanceRecord;
}> {
  sanitizeLegacyAttendanceLocalStorage();
  const cleanAttemptId = normalizeAttendanceUuid(params.attemptId) || generatePureUuid();

  // Never send a database `id` field from client; PostgreSQL generates pure UUID via DEFAULT gen_random_uuid()
  const res = await authenticatedFetch('/api/attendance/check-in', {
    method: 'POST',
    body: JSON.stringify({
      clientAttemptId: cleanAttemptId,
      latitude: params.latitude,
      longitude: params.longitude,
      gpsAccuracy: params.gpsAccuracy ?? null,
      fileData: params.selfieDataUrl,
      mimeType: params.mimeType || 'image/jpeg',
      fileName: params.fileName || 'attendance_selfie.jpg'
    })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success || !json?.attendance) {
    throw new Error(
      formatFriendlyAttendanceError(
        json?.error || `Gagal menyimpan absensi harian (HTTP ${res.status}).`,
        'check-in'
      )
    );
  }
  return {
    success: true,
    alreadyCheckedIn: Boolean(json.alreadyCheckedIn),
    attendanceDateWIB: String(json.attendanceDateWIB || json.attendance.attendanceDate),
    attendance: sanitizeAttendanceRecord(json.attendance as StaffAttendanceRecord)
  };
}

export async function sendPresenceHeartbeat(
  status: 'online' | 'offline' = 'online',
  source = 'heartbeat'
): Promise<void> {
  try {
    await authenticatedFetch('/api/presence/heartbeat', {
      method: 'POST',
      body: JSON.stringify({ status, source })
    });
  } catch {
    // Non-blocking lightweight heartbeat
  }
}

export async function fetchAdminStaffAttendance(
  dateWIB?: string
): Promise<StaffAttendanceAdminResponse> {
  const query = dateWIB ? `?date=${encodeURIComponent(dateWIB)}` : '';
  const res = await authenticatedFetch(`/api/admin/staff-attendance${query}`, {
    method: 'GET'
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Gagal memuat data monitoring staf (HTTP ${res.status}).`);
  }
  return json as StaffAttendanceAdminResponse;
}

/**
 * Fetches a private attendance selfie through the RBAC Express endpoint
 * with Bearer auth + HttpOnly cookies and returns a revocable Blob URL.
 */
export async function fetchAttendanceSelfieObjectUrl(
  selfiePathOrUrl: string,
  signal?: AbortSignal
): Promise<string> {
  const endpoint = selfiePathOrUrl.startsWith('/api/attendance/selfie')
    ? selfiePathOrUrl
    : `/api/attendance/selfie?path=${encodeURIComponent(selfiePathOrUrl)}`;

  const res = await authenticatedFetch(endpoint, {
    method: 'GET',
    signal
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    throw new Error(errJson?.error || `Gagal memuat bukti selfie (HTTP ${res.status}).`);
  }

  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchInstallerAttendanceMonitoring(params: {
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  installerId?: string;
  contractor?: string;
  area?: string;
  status?: string;
  search?: string;
}): Promise<InstallerAttendanceMonitoringResponse> {
  const qs = new URLSearchParams();
  if (params.date) qs.set('date', params.date);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.installerId && params.installerId !== 'ALL') qs.set('installerId', params.installerId);
  if (params.contractor && params.contractor !== 'ALL') qs.set('contractor', params.contractor);
  if (params.area && params.area !== 'ALL') qs.set('area', params.area);
  if (params.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params.search && params.search.trim()) qs.set('search', params.search.trim());

  const query = qs.toString();
  const res = await authenticatedFetch(
    `/api/installers/attendance${query ? `?${query}` : ''}`,
    { method: 'GET' }
  );
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Gagal memuat absensi Installer (HTTP ${res.status}).`);
  }
  return json as InstallerAttendanceMonitoringResponse;
}

export async function fetchInstallerAttendanceHistory(
  installerId: string,
  params?: {
    dateFrom?: string;
    dateTo?: string;
  }
): Promise<InstallerAttendanceHistoryResponse> {
  const qs = new URLSearchParams();
  if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params?.dateTo) qs.set('dateTo', params.dateTo);
  const query = qs.toString();
  const res = await authenticatedFetch(
    `/api/installers/${encodeURIComponent(installerId)}/attendance-history${query ? `?${query}` : ''}`,
    { method: 'GET' }
  );
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Gagal memuat riwayat absensi Installer (HTTP ${res.status}).`);
  }
  return json as InstallerAttendanceHistoryResponse;
}
