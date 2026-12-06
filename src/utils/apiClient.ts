// ==============================================================================
// MORAJAWS CENTRALIZED API CLIENT & RESILIENCE LAYER
// Provides consistent request timeouts (aligned with Vercel Serverless 30s ceiling),
// combined caller+timeout AbortSignal handling, HTML/warmup proxy error detection,
// normalized Indonesian error messages, bounded concurrency, and safe read-only retries.
// ==============================================================================

export type ApiErrorCode =
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'NETWORK_ERROR'
  | 'HTML_WARMUP_ERROR'
  | 'HTML_PROXY_ERROR'
  | 'NON_JSON_RESPONSE'
  | 'INVALID_JSON'
  | 'EMPTY_RESPONSE'
  | 'HTTP_401'
  | 'HTTP_403'
  | 'HTTP_404'
  | 'HTTP_409'
  | 'HTTP_422'
  | 'HTTP_429'
  | 'HTTP_5XX'
  | 'SERVER_ERROR';

export interface ParsedSafeApiResponse<T = any> {
  ok: boolean;
  data: T | null;
  statusCode: number;
  contentType: string;
  requestId?: string;
  code?: string;
  error?: string;
  isHtml?: boolean;
  isWarmupHtml?: boolean;
  isTransient?: boolean;
}

export interface ApiFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  code?: ApiErrorCode | string;
  requestId?: string;
  timedOut?: boolean;
  cancelled?: boolean;
  isNetworkError?: boolean;
  isHtmlError?: boolean;
  isTransient?: boolean;
  rawText?: string;
}

export const DEFAULT_API_TIMEOUT_MS = 20_000;
export const HEAVY_API_TIMEOUT_MS = 26_000;
export const MAX_SERVERLESS_SAFE_TIMEOUT_MS = 28_000;

const HTML_WARMUP_MARKERS = [
  'starting server...',
  '<title>starting server',
  'please wait while your application starts',
  'application is starting'
];

export function detectHtmlResponse(text: string, contentType = ''): {
  isHtml: boolean;
  isWarmupHtml: boolean;
} {
  const ct = String(contentType || '').toLowerCase();
  const trimmed = String(text || '').trim().toLowerCase();
  const looksLikeHtmlBody =
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<!doctype') ||
    (trimmed.includes('<head>') && trimmed.includes('<body')) ||
    trimmed.includes('<title>');
  const isWarmupHtml = HTML_WARMUP_MARKERS.some(marker => trimmed.includes(marker));
  const isHtml = ct.includes('text/html') || looksLikeHtmlBody || isWarmupHtml;
  return { isHtml, isWarmupHtml };
}

export function createTimeoutError(timeoutMs: number, message?: string): Error & {
  isTimeout: boolean;
  code: string;
} {
  const err = new Error(
    message || `Koneksi ke server melebihi batas waktu (${Math.max(1, Math.round(timeoutMs / 1000))} detik).`
  ) as Error & { isTimeout: boolean; code: string };
  err.name = 'AbortError';
  err.isTimeout = true;
  err.code = 'REQUEST_TIMEOUT';
  return err;
}

export function isAbortOrTimeoutError(err: any): { isTimeout: boolean; isCancelled: boolean } {
  if (!err) return { isTimeout: false, isCancelled: false };
  if (err.isTimeout === true || err.code === 'REQUEST_TIMEOUT' || err.code === 'ETIMEDOUT') {
    return { isTimeout: true, isCancelled: false };
  }
  const name = String(err.name || '');
  const msg = String(err.message || '').toLowerCase();
  if (name === 'TimeoutError' || msg.includes('timeout') || msg.includes('melebihi batas waktu')) {
    return { isTimeout: true, isCancelled: false };
  }
  if (name === 'AbortError' || msg.includes('aborted') || msg.includes('dibatalkan')) {
    return { isTimeout: false, isCancelled: true };
  }
  return { isTimeout: false, isCancelled: false };
}

export function createCombinedSignal(
  callerSignal?: AbortSignal | null,
  timeoutMs = 0
): {
  signal: AbortSignal | undefined;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  if (typeof AbortController === 'undefined') {
    return { signal: callerSignal ?? undefined, didTimeout: () => false, cleanup: () => {} };
  }

  if (!callerSignal && !(timeoutMs > 0)) {
    return { signal: undefined, didTimeout: () => false, cleanup: () => {} };
  }

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(createTimeoutError(timeoutMs));
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut && !callerSignal?.aborted,
    cleanup: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (callerSignal) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    }
  };
}

export async function parseSafeApiResponse<T = any>(
  res: Response,
  endpoint: string
): Promise<ParsedSafeApiResponse<T>> {
  const contentType = res.headers?.get?.('content-type') || '';
  const headerReqId = res.headers?.get?.('x-request-id') || undefined;
  let text = '';

  try {
    text = await res.text();
  } catch {
    return {
      ok: false,
      data: null,
      statusCode: res.status,
      contentType,
      requestId: headerReqId,
      code: 'NETWORK_ERROR',
      isTransient: true,
      error: `Gagal membaca respons server dari ${endpoint} (HTTP ${res.status}).`
    };
  }

  const { isHtml, isWarmupHtml } = detectHtmlResponse(text, contentType);
  if (isHtml) {
    const isGatewayTimeout = res.status === 502 || res.status === 503 || res.status === 504;
    return {
      ok: false,
      data: null,
      statusCode: res.status,
      contentType,
      requestId: headerReqId,
      isHtml: true,
      isWarmupHtml,
      isTransient: isWarmupHtml || isGatewayTimeout,
      code: isWarmupHtml ? 'HTML_WARMUP_ERROR' : 'HTML_PROXY_ERROR',
      error: isWarmupHtml
        ? 'Server backend sedang memulai ulang (warmup HTML). Silakan coba lagi dalam beberapa detik.'
        : isGatewayTimeout
        ? `Server gateway mengalami gangguan sementara (HTTP ${res.status} HTML). Silakan coba lagi.`
        : `Endpoint ${endpoint} mengembalikan halaman HTML (HTTP ${res.status}), bukan respons JSON API.`
    };
  }

  const trimmed = text.trim();
  if (!trimmed) {
    const isTransientStatus = res.status === 408 || res.status === 429 || res.status >= 500;
    return {
      ok: res.ok,
      data: res.ok ? ({} as T) : null,
      statusCode: res.status,
      contentType,
      requestId: headerReqId,
      isTransient: isTransientStatus,
      code: res.ok ? undefined : statusToApiErrorCode(res.status),
      error: res.ok
        ? undefined
        : `Server mengembalikan respons kosong dari ${endpoint} (HTTP ${res.status}).`
    };
  }

  if (
    contentType &&
    !contentType.toLowerCase().includes('json') &&
    !trimmed.startsWith('{') &&
    !trimmed.startsWith('[')
  ) {
    return {
      ok: false,
      data: null,
      statusCode: res.status,
      contentType,
      requestId: headerReqId,
      code: 'NON_JSON_RESPONSE',
      isTransient: res.status >= 500,
      error: `Respons dari ${endpoint} bukan format JSON (HTTP ${res.status}, tipe: ${contentType}).`
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      data: null,
      statusCode: res.status,
      contentType,
      requestId: headerReqId,
      code: 'INVALID_JSON',
      isTransient: res.status >= 500,
      error: `Respons dari ${endpoint} tidak dapat dibaca sebagai JSON valid (HTTP ${res.status}).`
    };
  }

  const requestId = parsed?.requestId || headerReqId;
  if (!res.ok) {
    const rawErr = parsed?.error;
    const errMessage =
      (typeof rawErr === 'string' && rawErr.trim()) ||
      (rawErr && typeof rawErr === 'object' && typeof rawErr.message === 'string' && rawErr.message.trim()) ||
      (typeof parsed?.message === 'string' && parsed.message.trim()) ||
      defaultHttpErrorMessage(res.status);
    const errCode = String(
      parsed?.code ||
        (rawErr && typeof rawErr === 'object' ? rawErr.code : undefined) ||
        statusToApiErrorCode(res.status)
    );
    const isTransient = res.status === 408 || res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
    return {
      ok: false,
      data: parsed as T,
      statusCode: res.status,
      contentType,
      requestId,
      code: errCode,
      isTransient,
      error: errMessage
    };
  }

  return {
    ok: true,
    data: parsed as T,
    statusCode: res.status,
    contentType,
    requestId
  };
}

export function statusToApiErrorCode(status: number): ApiErrorCode {
  if (status === 401) return 'HTTP_401';
  if (status === 403) return 'HTTP_403';
  if (status === 404) return 'HTTP_404';
  if (status === 408) return 'TIMEOUT';
  if (status === 409) return 'HTTP_409';
  if (status === 422) return 'HTTP_422';
  if (status === 429) return 'HTTP_429';
  if (status >= 500) return 'HTTP_5XX';
  return 'SERVER_ERROR';
}

export function defaultHttpErrorMessage(status: number): string {
  if (status === 401) return 'Sesi login telah kedaluwarsa atau belum terautentikasi (HTTP 401).';
  if (status === 403) return 'Anda tidak memiliki hak akses untuk tindakan ini (HTTP 403).';
  if (status === 404) return 'Data atau endpoint yang diminta tidak ditemukan (HTTP 404).';
  if (status === 408) return 'Permintaan melebihi batas waktu server (HTTP 408 timeout).';
  if (status === 409) return 'Terjadi konflik status data di server (HTTP 409).';
  if (status === 429) return 'Terlalu banyak permintaan ke server (HTTP 429). Silakan tunggu sebentar.';
  if (status === 502 || status === 503 || status === 504) {
    return `Layanan server sedang sibuk atau melebihi batas waktu gateway (HTTP ${status}).`;
  }
  return `Permintaan server gagal (HTTP ${status}).`;
}

export function formatApiTransportError(
  err: any,
  fallbackMessage = 'Gagal menghubungi server.',
  timeoutMs?: number
): {
  code: ApiErrorCode;
  message: string;
  timedOut: boolean;
  cancelled: boolean;
  isNetworkError: boolean;
  isTransient: boolean;
} {
  const { isTimeout, isCancelled } = isAbortOrTimeoutError(err);
  if (isTimeout) {
    const secs = timeoutMs ? ` (${Math.max(1, Math.round(timeoutMs / 1000))} detik)` : '';
    return {
      code: 'TIMEOUT',
      message: `Koneksi ke server melebihi batas waktu (timeout)${secs}.`,
      timedOut: true,
      cancelled: false,
      isNetworkError: false,
      isTransient: true
    };
  }
  if (isCancelled) {
    return {
      code: 'CANCELLED',
      message: 'Permintaan ke server dibatalkan.',
      timedOut: false,
      cancelled: true,
      isNetworkError: false,
      isTransient: false
    };
  }
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const rawMsg = typeof err?.message === 'string' && err.message.trim() ? err.message.trim() : '';
  const isTypeError = err instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed/i.test(rawMsg);
  return {
    code: 'NETWORK_ERROR',
    message: offline
      ? 'Perangkat sedang offline. Periksa koneksi internet Anda lalu coba lagi.'
      : isTypeError
      ? 'Koneksi jaringan ke server terputus. Periksa internet Anda lalu coba lagi.'
      : rawMsg || fallbackMessage,
    timedOut: false,
    cancelled: false,
    isNetworkError: true,
    isTransient: true
  };
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
  /** Only retries transient network/5xx errors when method is GET/HEAD or idempotent=true */
  idempotent?: boolean;
  /** Number of extra retry attempts (default: 1 for GET/HEAD, 0 for unsafe mutations) */
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
}

function sleepAbortable(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    const err = new Error('Permintaan dibatalkan.');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Permintaan dibatalkan.');
      err.name = 'AbortError';
      reject(err);
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Unified, fail-safe JSON API caller:
 * - Enforces explicit timeoutMs even when caller passes an AbortSignal
 * - Detects HTML warmup / gateway proxy pages cleanly
 * - Never auto-retries unsafe POST/PUT/PATCH/DELETE unless `idempotent: true`
 */
export async function apiFetchJson<T = any>(
  url: string,
  options: ApiFetchOptions = {}
): Promise<ApiFetchResult<T>> {
  const {
    timeoutMs = DEFAULT_API_TIMEOUT_MS,
    idempotent,
    maxRetries,
    retryDelayMs = 600,
    fetchImpl = fetch,
    signal: callerSignal,
    ...fetchInit
  } = options;

  const method = String(fetchInit.method || 'GET').toUpperCase();
  const isSafeMethod = method === 'GET' || method === 'HEAD';
  const canRetry = isSafeMethod || idempotent === true;
  const effectiveMaxRetries = canRetry ? Math.max(0, maxRetries ?? (isSafeMethod ? 1 : 0)) : 0;

  for (let attempt = 0; attempt <= effectiveMaxRetries; attempt++) {
    if (callerSignal?.aborted) {
      return {
        ok: false,
        status: 0,
        data: null,
        code: 'CANCELLED',
        cancelled: true,
        error: 'Permintaan ke server dibatalkan.'
      };
    }

    const combined = createCombinedSignal(callerSignal, timeoutMs);
    try {
      const res = await fetchImpl(url, {
        ...fetchInit,
        credentials: fetchInit.credentials || 'include',
        signal: combined.signal
      });
      const parsed = await parseSafeApiResponse<T>(res, url);

      if (parsed.ok) {
        return {
          ok: true,
          status: parsed.statusCode,
          data: parsed.data,
          requestId: parsed.requestId
        };
      }

      if (attempt < effectiveMaxRetries && parsed.isTransient) {
        const delay = retryDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
        await sleepAbortable(delay, callerSignal);
        continue;
      }

      return {
        ok: false,
        status: parsed.statusCode,
        data: parsed.data,
        code: parsed.code,
        requestId: parsed.requestId,
        isHtmlError: Boolean(parsed.isHtml),
        isTransient: Boolean(parsed.isTransient),
        error: parsed.error
      };
    } catch (err: any) {
      const actualTimeoutErr = combined.didTimeout() ? createTimeoutError(timeoutMs) : err;
      const info = formatApiTransportError(actualTimeoutErr, `Gagal menghubungi ${url}`, timeoutMs);

      if (attempt < effectiveMaxRetries && info.isTransient && !info.cancelled) {
        const delay = retryDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
        try {
          await sleepAbortable(delay, callerSignal);
          continue;
        } catch (abortErr: any) {
          const cancelInfo = formatApiTransportError(abortErr, `Permintaan ${url} dibatalkan.`);
          return {
            ok: false,
            status: 0,
            data: null,
            code: cancelInfo.code,
            cancelled: cancelInfo.cancelled,
            error: cancelInfo.message
          };
        }
      }

      return {
        ok: false,
        status: info.timedOut ? 408 : 0,
        data: null,
        code: info.code,
        timedOut: info.timedOut,
        cancelled: info.cancelled,
        isNetworkError: info.isNetworkError,
        isTransient: info.isTransient,
        error: info.message
      };
    } finally {
      combined.cleanup();
    }
  }

  return {
    ok: false,
    status: 0,
    data: null,
    code: 'NETWORK_ERROR',
    error: `Gagal menghubungi ${url}.`
  };
}

/**
 * Executes async work over items with a strict concurrency cap to prevent
 * browser connection-pool exhaustion and Supabase saturation storms.
 */
export async function runBoundedConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (!Array.isArray(items) || items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runNext = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runNext()));
  return results;
}
