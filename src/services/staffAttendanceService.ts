import { authenticatedFetch } from './authService.ts';
import {
  formatApiTransportError,
  isAbortOrTimeoutError,
  parseSafeApiResponse
} from '../utils/apiClient.ts';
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

// Aligned above backend SUPABASE_FETCH_TIMEOUT_MS (10s) and safely below Vercel 30s maxDuration.
export const ATTENDANCE_CHECK_TIMEOUT_MS = 12_000;
export const ATTENDANCE_CHECKIN_TIMEOUT_MS = 24_000;
export const ATTENDANCE_CHECK_MAX_RETRIES = 2;
export const ATTENDANCE_RETRY_BASE_DELAY_MS = 450;

export interface AttendanceServiceErrorMeta {
  code?: string;
  status?: number;
  isTimeout?: boolean;
  isTransient?: boolean;
  isAuthError?: boolean;
  isNetworkError?: boolean;
  cancelled?: boolean;
}

export type AttendanceServiceError = Error & AttendanceServiceErrorMeta;

const AUTH_FAILURE_CODES = new Set([
  'TOKEN_EXPIRED',
  'SESSION_REVOKED',
  'SESSION_NOT_FOUND',
  'UNAUTHENTICATED',
  'ACCOUNT_DISABLED',
  'ACCOUNT_DELETED',
  'HTTP_401'
]);

const NON_RETRYABLE_BUSINESS_CODES = new Set([
  'ATTENDANCE_ROLE_FORBIDDEN',
  'INVALID_GPS_COORDINATES',
  'INVALID_SELFIE_IMAGE',
  'INVALID_STORAGE_PATH',
  'HTTP_400',
  'HTTP_403',
  'HTTP_404',
  'HTTP_409',
  'HTTP_422'
]);

export function createAttendanceServiceError(
  message: string,
  meta: AttendanceServiceErrorMeta = {}
): AttendanceServiceError {
  const err = new Error(message) as AttendanceServiceError;
  if (meta.code) err.code = meta.code;
  if (typeof meta.status === 'number') err.status = meta.status;
  if (meta.isTimeout) err.isTimeout = true;
  if (meta.isTransient) err.isTransient = true;
  if (meta.isAuthError) err.isAuthError = true;
  if (meta.isNetworkError) err.isNetworkError = true;
  if (meta.cancelled) err.cancelled = true;
  return err;
}

export function isAuthFailureMeta(status?: number, code?: string): boolean {
  if (status === 401) return true;
  const norm = String(code || '').trim().toUpperCase();
  return AUTH_FAILURE_CODES.has(norm);
}

export function isTransientAttendanceStatus(status: number, code?: string, parsedTransient?: boolean): boolean {
  const norm = String(code || '').trim().toUpperCase();
  if (isAuthFailureMeta(status, norm) || NON_RETRYABLE_BUSINESS_CODES.has(norm)) {
    return false;
  }
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 409 || status === 422) {
    return false;
  }
  if (status === 408 || status === 429 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (norm === 'HTML_WARMUP_ERROR' || norm === 'HTML_PROXY_ERROR' || norm === 'TIMEOUT' || norm === 'REQUEST_TIMEOUT' || norm === 'NETWORK_ERROR') {
    return true;
  }
  return Boolean(parsedTransient);
}

function sleepAbortable(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    const err = new Error('Permintaan dibatalkan.') as AttendanceServiceError;
    err.name = 'AbortError';
    err.cancelled = true;
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Permintaan dibatalkan.') as AttendanceServiceError;
      err.name = 'AbortError';
      err.cancelled = true;
      reject(err);
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Converts technical backend/network/SQL errors into friendly Indonesian UI copy,
 * while logging the detailed error to the browser console for diagnostics.
 */
export function formatFriendlyAttendanceError(
  err: unknown,
  context = 'attendance'
): string {
  console.error(`[StaffAttendance][${context}]`, err);

  const errObj = err && typeof err === 'object' ? (err as any) : null;
  const rawMsg =
    typeof err === 'string'
      ? err
      : errObj && 'message' in errObj
      ? String(errObj.message || '')
      : '';
  const lower = rawMsg.toLowerCase();
  const isFetchContext = context === 'fetch-today';
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const code = String(errObj?.code || '').trim().toUpperCase();
  const { isTimeout } = isAbortOrTimeoutError(err);

  if (
    errObj?.isAuthError ||
    isAuthFailureMeta(status, code) ||
    lower.includes('http 401') ||
    lower.includes('unauthorized') ||
    lower.includes('kedaluwarsa') ||
    lower.includes('token otentikasi') ||
    lower.includes('sesi login')
  ) {
    return 'Sesi login Anda telah kedaluwarsa. Silakan keluar dan masuk kembali.';
  }
  if (
    lower.includes('invalid input syntax for type uuid') ||
    lower.includes('22p02') ||
    lower.includes('att_')
  ) {
    return 'Terjadi kesalahan format data absensi. Silakan tekan "Kirim Ulang" atau "Ambil Ulang Foto".';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return isFetchContext
      ? 'Perangkat sedang offline. Periksa koneksi internet Anda lalu tekan "Coba Lagi".'
      : 'Perangkat sedang offline. Periksa koneksi internet Anda lalu tekan "Kirim Ulang".';
  }
  if (
    errObj?.isNetworkError ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('network request failed') ||
    lower.includes('load failed')
  ) {
    return isFetchContext
      ? 'Koneksi internet ke server terganggu saat memeriksa status absensi harian. Silakan tekan "Coba Lagi".'
      : 'Koneksi internet ke server terganggu. Periksa jaringan Anda lalu tekan "Kirim Ulang".';
  }
  if (
    isTimeout ||
    errObj?.isTimeout ||
    code === 'REQUEST_TIMEOUT' ||
    code === 'TIMEOUT' ||
    lower.includes('melebihi batas waktu') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('abort')
  ) {
    return isFetchContext
      ? 'Koneksi ke server melebihi batas waktu saat memeriksa status absensi harian. Silakan tekan "Coba Lagi".'
      : 'Waktu pengiriman absensi ke server habis. Silakan tekan "Kirim Ulang".';
  }
  if (status === 503 || status === 502 || status === 504 || lower.includes('http 503') || lower.includes('database') || lower.includes('supabase')) {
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

export async function fetchTodayAttendance(options?: {
  signal?: AbortSignal;
  maxRetries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
}): Promise<StaffAttendanceTodayResponse> {
  sanitizeLegacyAttendanceLocalStorage();
  const callerSignal = options?.signal;
  const maxRetries = Math.max(0, options?.maxRetries ?? ATTENDANCE_CHECK_MAX_RETRIES);
  const timeoutMs = Math.max(1000, options?.timeoutMs ?? ATTENDANCE_CHECK_TIMEOUT_MS);
  const baseDelayMs = Math.max(50, options?.retryDelayMs ?? ATTENDANCE_RETRY_BASE_DELAY_MS);

  let usedFullTimeoutRetry = false;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (callerSignal?.aborted) {
      throw createAttendanceServiceError('Permintaan dibatalkan.', {
        code: 'CANCELLED',
        cancelled: true
      });
    }

    const attemptStartMs = Date.now();
    try {
      const res = await authenticatedFetch(
        '/api/attendance/today',
        {
          method: 'GET',
          signal: callerSignal
        },
        { timeoutMs }
      );
      const parsed = await parseSafeApiResponse<StaffAttendanceTodayResponse & { code?: string; error?: string }>(
        res,
        '/api/attendance/today'
      );

      if (parsed.ok && parsed.data?.success) {
        return {
          ...parsed.data,
          attendance: parsed.data.attendance ? sanitizeAttendanceRecord(parsed.data.attendance) : null
        };
      }

      const authFailure = isAuthFailureMeta(res.status, parsed.code);
      if (authFailure) {
        throw createAttendanceServiceError(
          formatFriendlyAttendanceError(
            {
              status: res.status,
              code: parsed.code,
              isAuthError: true,
              message: parsed.error
            },
            'fetch-today'
          ),
          {
            status: res.status,
            code: parsed.code || 'TOKEN_EXPIRED',
            isAuthError: true,
            isTransient: false
          }
        );
      }

      const canRetry =
        attempt < maxRetries &&
        isTransientAttendanceStatus(res.status, parsed.code, parsed.isTransient);

      if (canRetry) {
        const delayMs = baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 120);
        await sleepAbortable(delayMs, callerSignal);
        continue;
      }

      const friendly = formatFriendlyAttendanceError(
        {
          status: res.status,
          code: parsed.code,
          isTransient: parsed.isTransient,
          message: parsed.error || `Gagal memeriksa status absensi harian (HTTP ${res.status}).`
        },
        'fetch-today'
      );
      throw createAttendanceServiceError(friendly, {
        status: res.status,
        code: parsed.code,
        isTransient: parsed.isTransient
      });
    } catch (err: any) {
      if (err?.isAuthError) {
        throw err;
      }
      if (callerSignal?.aborted || err?.cancelled) {
        throw createAttendanceServiceError('Permintaan pemeriksaan absensi dibatalkan.', {
          code: 'CANCELLED',
          cancelled: true
        });
      }

      const abortInfo = isAbortOrTimeoutError(err);
      const transport = formatApiTransportError(err, 'Gagal memeriksa status absensi harian.', timeoutMs);
      const isTimeoutErr = Boolean(err?.isTimeout || abortInfo.isTimeout || transport.timedOut);
      const isNetErr = Boolean(err?.isNetworkError || (!isTimeoutErr && !err?.status && transport.isNetworkError));
      const elapsedMs = Date.now() - attemptStartMs;

      // Bound timeout retries so a hard-hung backend doesn't stall longer than ~25s;
      // fast transient errors (network blip / 502 / 503) can still use full retry budget.
      const allowRetry =
        attempt < maxRetries &&
        !err?.status &&
        (isTimeoutErr || isNetErr || Boolean(err?.isTransient)) &&
        (!isTimeoutErr || (!usedFullTimeoutRetry && elapsedMs < timeoutMs + 2_000));

      if (allowRetry) {
        if (isTimeoutErr) usedFullTimeoutRetry = true;
        const delayMs = baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 120);
        try {
          await sleepAbortable(delayMs, callerSignal);
          continue;
        } catch (abortErr: any) {
          throw createAttendanceServiceError('Permintaan pemeriksaan absensi dibatalkan.', {
            code: 'CANCELLED',
            cancelled: true
          });
        }
      }

      const friendly = formatFriendlyAttendanceError(
        {
          status: err?.status,
          code: err?.code || (isTimeoutErr ? 'REQUEST_TIMEOUT' : transport.code),
          isTimeout: isTimeoutErr,
          isNetworkError: isNetErr,
          isTransient: err?.isTransient ?? (isTimeoutErr || isNetErr),
          message: err?.message || transport.message
        },
        'fetch-today'
      );
      throw createAttendanceServiceError(friendly, {
        status: err?.status,
        code: err?.code || (isTimeoutErr ? 'REQUEST_TIMEOUT' : transport.code),
        isTimeout: isTimeoutErr,
        isNetworkError: isNetErr,
        isTransient: err?.isTransient ?? (isTimeoutErr || isNetErr)
      });
    }
  }

  throw createAttendanceServiceError(
    'Gagal memeriksa status absensi harian dari server. Silakan tekan "Coba Lagi".',
    { code: 'ATTENDANCE_CHECK_FAILED', isTransient: true }
  );
}

export async function submitAttendanceCheckIn(params: {
  latitude: number;
  longitude: number;
  gpsAccuracy?: number | null;
  selfieDataUrl: string;
  mimeType?: string;
  fileName?: string;
  attemptId?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
  onPhaseChange?: (phase: 'submitting' | 'reconciling') => void;
}): Promise<{
  success: boolean;
  alreadyCheckedIn: boolean;
  attendanceDateWIB: string;
  attendance: StaffAttendanceRecord;
}> {
  sanitizeLegacyAttendanceLocalStorage();
  const cleanAttemptId = normalizeAttendanceUuid(params.attemptId) || generatePureUuid();
  const timeoutMs = Math.max(5_000, params.timeoutMs ?? ATTENDANCE_CHECKIN_TIMEOUT_MS);

  const reconcileAfterAmbiguousFailure = async (): Promise<StaffAttendanceRecord | null> => {
    try {
      params.onPhaseChange?.('reconciling');
      const statusRes = await fetchTodayAttendance({
        signal: params.signal,
        maxRetries: 0,
        timeoutMs: 8_000
      });
      if (statusRes.hasCheckedInToday && statusRes.attendance) {
        return sanitizeAttendanceRecord(statusRes.attendance);
      }
      return null;
    } catch (reconcileErr: any) {
      if (reconcileErr?.isAuthError) {
        throw reconcileErr;
      }
      return null;
    }
  };

  let res: Response;
  try {
    params.onPhaseChange?.('submitting');
    // Never send a database `id` field from client; PostgreSQL generates pure UUID via DEFAULT gen_random_uuid()
    res = await authenticatedFetch(
      '/api/attendance/check-in',
      {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Idempotency-Key': cleanAttemptId
        },
        body: JSON.stringify({
          clientAttemptId: cleanAttemptId,
          latitude: params.latitude,
          longitude: params.longitude,
          gpsAccuracy: params.gpsAccuracy ?? null,
          fileData: params.selfieDataUrl,
          mimeType: params.mimeType || 'image/jpeg',
          fileName: params.fileName || 'attendance_selfie.jpg'
        })
      },
      { timeoutMs }
    );
  } catch (err: any) {
    if (params.signal?.aborted) {
      throw createAttendanceServiceError('Pengiriman absensi dibatalkan.', {
        code: 'CANCELLED',
        cancelled: true
      });
    }
    const abortInfo = isAbortOrTimeoutError(err);
    const isTimeoutErr = Boolean(err?.isTimeout || abortInfo.isTimeout);
    const isNetErr = !isTimeoutErr;

    // Crucial idempotency safeguard: server may have saved check-in before response dropped/timed out
    const reconciled = await reconcileAfterAmbiguousFailure();
    if (reconciled) {
      return {
        success: true,
        alreadyCheckedIn: true,
        attendanceDateWIB: reconciled.attendanceDate,
        attendance: reconciled
      };
    }

    throw createAttendanceServiceError(
      formatFriendlyAttendanceError(
        {
          code: isTimeoutErr ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
          isTimeout: isTimeoutErr,
          isNetworkError: isNetErr,
          isTransient: true,
          message: err?.message
        },
        'check-in'
      ),
      {
        code: isTimeoutErr ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        isTimeout: isTimeoutErr,
        isNetworkError: isNetErr,
        isTransient: true
      }
    );
  }

  const parsed = await parseSafeApiResponse<any>(res, '/api/attendance/check-in');
  if (parsed.ok && parsed.data?.success && parsed.data?.attendance) {
    return {
      success: true,
      alreadyCheckedIn: Boolean(parsed.data.alreadyCheckedIn),
      attendanceDateWIB: String(parsed.data.attendanceDateWIB || parsed.data.attendance.attendanceDate),
      attendance: sanitizeAttendanceRecord(parsed.data.attendance as StaffAttendanceRecord)
    };
  }

  const authFailure = isAuthFailureMeta(res.status, parsed.code);
  if (authFailure) {
    throw createAttendanceServiceError(
      formatFriendlyAttendanceError(
        {
          status: res.status,
          code: parsed.code,
          isAuthError: true,
          message: parsed.error
        },
        'check-in'
      ),
      {
        status: res.status,
        code: parsed.code || 'TOKEN_EXPIRED',
        isAuthError: true,
        isTransient: false
      }
    );
  }

  // If gateway/proxy timed out or returned transient 5xx after forwarding POST, verify before reporting failure
  if (isTransientAttendanceStatus(res.status, parsed.code, parsed.isTransient)) {
    const reconciled = await reconcileAfterAmbiguousFailure();
    if (reconciled) {
      return {
        success: true,
        alreadyCheckedIn: true,
        attendanceDateWIB: reconciled.attendanceDate,
        attendance: reconciled
      };
    }
  }

  throw createAttendanceServiceError(
    formatFriendlyAttendanceError(
      {
        status: res.status,
        code: parsed.code,
        isTransient: parsed.isTransient,
        message: parsed.error || `Gagal menyimpan absensi harian (HTTP ${res.status}).`
      },
      'check-in'
    ),
    {
      status: res.status,
      code: parsed.code,
      isTransient: parsed.isTransient
    }
  );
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
