import 'dotenv/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  getAppEnvironment,
  getEnvironmentConfig,
  validateEnvironmentStartup,
  STAGING_SUPABASE_PROJECT_ID,
  extractSupabaseProjectId
} from './environmentConfig.ts';

// ==============================================================================
// MORAJAWS SUPABASE BACKEND CLIENT MODULE
// Provides a singleton client for trusted server-side execution.
// Strictly requires SUPABASE_SERVICE_ROLE_KEY for administrative backend access.
// Service Role Key is NEVER exposed to the frontend browser or API responses.
// Credentials are exclusively loaded from server process.env (no /proc scanning).
// ==============================================================================

/**
 * Resolves Supabase credentials strictly from server environment variables.
 * Disallows /proc filesystem reading.
 */
function resolveRuntimeSupabaseEnv(): void {
  // 1. Handle standard server-side aliases without exposing secrets
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_SECRET_KEY) {
    process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SECRET_KEY;
  }

  // 2. Normalize SUPABASE_URL to origin (strip trailing /rest/v1 or subpaths)
  if (process.env.SUPABASE_URL) {
    try {
      const parsed = new URL(process.env.SUPABASE_URL.trim());
      if (parsed.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:')) {
        process.env.SUPABASE_URL = parsed.origin;
      }
    } catch {}
  }

  // 3. Validate cross-environment isolation on startup
  const envValidation = validateEnvironmentStartup();
  const activeEnv = getAppEnvironment();
  const crossEnvErrors = envValidation.errors.filter(err =>
    err.toLowerCase().includes('cross-environment') || err.toLowerCase().includes('staging')
  );
  if (crossEnvErrors.length > 0 && activeEnv !== 'development') {
    console.error(`[Supabase Backend][${activeEnv}] Pelanggaran isolasi environment terdeteksi:`, crossEnvErrors.join(' | '));
  }
}

// Execute environment resolution immediately on module load
resolveRuntimeSupabaseEnv();

export const SUPABASE_FETCH_TIMEOUT_MS = 10_000;

export type SupabaseConnectionStatus =
  | 'connected'
  | 'disconnected'
  | 'not_configured'
  | 'error'
  | 'schema_not_initialized';

export type SupabaseConfigReasonCode =
  | 'OK'
  | 'MISSING_CREDENTIALS'
  | 'MISSING_URL'
  | 'MISSING_SERVICE_ROLE_KEY'
  | 'INVALID_URL'
  | 'INVALID_SERVICE_ROLE_KEY'
  | 'CROSS_ENV_VIOLATION';

export interface SupabaseClientConfigDiagnostic {
  configured: boolean;
  reasonCode: SupabaseConfigReasonCode;
  activeEnv: string;
  urlConfigured: boolean;
  serviceRoleConfigured: boolean;
  anonKeyConfigured: boolean;
  message: string;
}

export interface SupabaseHealthResult {
  status: SupabaseConnectionStatus;
  diagnosticCode?: string;
  urlConfigured: boolean;
  serviceRoleConfigured: boolean;
  anonKeyConfigured: boolean;
  latencyMs?: number;
  message: string;
}

// Singleton backend client instance
let supabaseInstance: SupabaseClient | null = null;

let lastCheckStatus: SupabaseHealthResult = {
  status: 'not_configured',
  diagnosticCode: 'SUPABASE_NOT_CONFIGURED',
  urlConfigured: false,
  serviceRoleConfigured: false,
  anonKeyConfigured: false,
  message: 'Kredensial Supabase belum dikonfigurasi pada environment variables.'
};

/**
 * Safely decodes a JWT payload without external libraries.
 * Does not expose or leak token contents.
 */
function decodeJwtPayload(token: string): Record<string, any> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Validates Supabase Secret Key (Service Role Key).
 * Supports:
 * 1. Modern Secret Key format: starts with 'sb_secret_'
 * 2. Legacy JWT format: valid 3-part JWT specifically with role: 'service_role'
 * Rejects arbitrary strings, short strings, and publishable/anon keys.
 */
export function isValidSupabaseSecretKey(key?: string): boolean {
  if (!key) return false;
  const trimmed = key.trim();

  // 1. Modern Supabase Secret Key (sb_secret_...)
  if (trimmed.startsWith('sb_secret_')) {
    return trimmed.length >= 20 && /^sb_secret_[A-Za-z0-9_\-\.]+$/.test(trimmed);
  }

  // 2. Legacy JWT format (eyJ...) with service_role payload
  if (trimmed.startsWith('eyJ')) {
    const payload = decodeJwtPayload(trimmed);
    if (!payload) return false;
    return payload.role === 'service_role';
  }

  return false;
}

/**
 * Validates Supabase Publishable Key (Anon Key).
 * Supports:
 * 1. Modern Publishable Key format: starts with 'sb_publishable_'
 * 2. Legacy JWT format: valid 3-part JWT specifically with role: 'anon'
 */
export function isValidSupabasePublishableKey(key?: string): boolean {
  if (!key) return false;
  const trimmed = key.trim();

  // 1. Modern Supabase Publishable Key (sb_publishable_...)
  if (trimmed.startsWith('sb_publishable_')) {
    return trimmed.length >= 20 && /^sb_publishable_[A-Za-z0-9_\-\.]+$/.test(trimmed);
  }

  // 2. Legacy JWT format (eyJ...) with anon payload
  if (trimmed.startsWith('eyJ')) {
    const payload = decodeJwtPayload(trimmed);
    if (!payload) return false;
    return payload.role === 'anon';
  }

  return false;
}

/**
 * Validates Supabase API key format (distinguishing secret vs publishable).
 * Preserved for backwards compatibility.
 */
export function isValidSupabaseKey(key?: string): boolean {
  return isValidSupabaseSecretKey(key) || isValidSupabasePublishableKey(key);
}

/**
 * Validates Supabase URL.
 * - Mandatory HTTPS in production environment.
 * - In non-production, supports HTTP for local testing (localhost / 127.0.0.1).
 * - Validates standard URL structure.
 */
export function isValidSupabaseUrl(urlString?: string): boolean {
  if (!urlString) return false;
  const trimmed = urlString.trim();

  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isHttp = parsed.protocol === 'http:';

    if (!isHttps && !isHttp) {
      return false;
    }

    const isProduction = process.env.NODE_ENV === 'production';
    if (isProduction && !isHttps) {
      return false;
    }

    if (!parsed.hostname || parsed.hostname.length < 3) {
      return false;
    }

    // Require hostname with dot, or localhost in non-production
    if (!parsed.hostname.includes('.')) {
      if (!isProduction && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
        return true;
      }
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function getSupabaseClientConfigDiagnostic(): SupabaseClientConfigDiagnostic {
  const activeEnv = getAppEnvironment();
  const envCfg = getEnvironmentConfig(activeEnv);
  const supabaseUrl = (envCfg.supabaseUrl || process.env.SUPABASE_URL || '').trim();
  const serviceRoleKey = (
    envCfg.supabaseServiceRoleKey ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  const anonKey = (envCfg.supabaseAnonKey || process.env.SUPABASE_ANON_KEY || '').trim();

  const urlConfigured = isValidSupabaseUrl(supabaseUrl);
  const serviceRoleConfigured = isValidSupabaseSecretKey(serviceRoleKey);
  const anonKeyConfigured = isValidSupabasePublishableKey(anonKey);

  if (!supabaseUrl && !serviceRoleKey) {
    return {
      configured: false,
      reasonCode: 'MISSING_CREDENTIALS',
      activeEnv,
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: `SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi untuk environment "${activeEnv}".`
    };
  }
  if (!supabaseUrl) {
    return {
      configured: false,
      reasonCode: 'MISSING_URL',
      activeEnv,
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: `SUPABASE_URL belum dikonfigurasi untuk environment "${activeEnv}".`
    };
  }
  if (!serviceRoleKey) {
    return {
      configured: false,
      reasonCode: 'MISSING_SERVICE_ROLE_KEY',
      activeEnv,
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: `SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi untuk environment "${activeEnv}".`
    };
  }

  const extractedProjectId = extractSupabaseProjectId(supabaseUrl);
  const envValidation = validateEnvironmentStartup(activeEnv);
  const crossErrors = envValidation.errors.filter(e => e.toLowerCase().includes('cross-environment'));
  if ((activeEnv === 'production' && extractedProjectId === STAGING_SUPABASE_PROJECT_ID) || crossErrors.length > 0) {
    return {
      configured: false,
      reasonCode: 'CROSS_ENV_VIOLATION',
      activeEnv,
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: crossErrors[0] || `Pelanggaran isolasi environment Supabase pada "${activeEnv}".`
    };
  }

  if (!urlConfigured) {
    return {
      configured: false,
      reasonCode: 'INVALID_URL',
      activeEnv,
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: 'Format SUPABASE_URL tidak valid (wajib URL HTTPS valid pada produksi).'
    };
  }

  if (!serviceRoleConfigured) {
    return {
      configured: false,
      reasonCode: 'INVALID_SERVICE_ROLE_KEY',
      activeEnv,
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: 'Format SUPABASE_SERVICE_ROLE_KEY tidak valid (wajib sb_secret_ atau JWT role service_role).'
    };
  }

  return {
    configured: true,
    reasonCode: 'OK',
    activeEnv,
    urlConfigured,
    serviceRoleConfigured,
    anonKeyConfigured,
    message: 'Konfigurasi Supabase backend valid.'
  };
}

function createBoundedSupabaseFetch(timeoutMs = SUPABASE_FETCH_TIMEOUT_MS): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const callerSignal = init?.signal;
    let didTimeout = false;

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

    const timer = setTimeout(() => {
      didTimeout = true;
      const timeoutErr = new Error(
        `Koneksi ke Supabase melebihi batas waktu (${Math.max(1, Math.round(timeoutMs / 1000))} detik).`
      ) as Error & { code?: string };
      timeoutErr.name = 'TimeoutError';
      timeoutErr.code = 'ETIMEDOUT';
      controller.abort(timeoutErr);
    }, timeoutMs);

    try {
      return await fetch(input, {
        ...init,
        signal: controller.signal
      });
    } catch (err: any) {
      if (didTimeout && !callerSignal?.aborted) {
        const timeoutErr = new Error(
          `Koneksi ke Supabase melebihi batas waktu (${Math.max(1, Math.round(timeoutMs / 1000))} detik).`
        ) as Error & { code?: string };
        timeoutErr.name = 'TimeoutError';
        timeoutErr.code = 'ETIMEDOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (callerSignal) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    }
  };
}

/**
 * Validates and initializes the backend Supabase client.
 * STRICT: Administrative backend client MUST use SUPABASE_SERVICE_ROLE_KEY.
 * Fallback to SUPABASE_ANON_KEY is permanently removed.
 * Returns null if SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing or invalid.
 */
export function getSupabaseBackendClient(): SupabaseClient | null {
  // Singleton pattern: return existing instance without recreating on each request
  if (supabaseInstance) {
    return supabaseInstance;
  }

  const diag = getSupabaseClientConfigDiagnostic();
  if (!diag.configured) {
    if (diag.reasonCode === 'CROSS_ENV_VIOLATION') {
      console.error(`[Supabase Backend] ${diag.message}`);
    } else if (diag.reasonCode === 'INVALID_URL' || diag.reasonCode === 'INVALID_SERVICE_ROLE_KEY') {
      console.warn(`[Supabase Backend] ${diag.message}`);
    }
    return null;
  }

  const activeEnv = getAppEnvironment();
  const envCfg = getEnvironmentConfig(activeEnv);
  const supabaseUrl = (envCfg.supabaseUrl || process.env.SUPABASE_URL || '').trim();
  const serviceRoleKey = (
    envCfg.supabaseServiceRoleKey ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();

  try {
    const cleanUrl = new URL(supabaseUrl).origin;
    supabaseInstance = createClient(cleanUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      },
      global: {
        fetch: createBoundedSupabaseFetch(SUPABASE_FETCH_TIMEOUT_MS)
      }
    });

    return supabaseInstance;
  } catch (err: any) {
    // Sanitized log without printing credentials
    console.error('[Supabase Backend] Inisialisasi client gagal:', err?.message || 'Kesalahan inisialisasi');
    return null;
  }
}

/**
 * Test helper: Sets mock or stub client for deterministic testing.
 */
export function setSupabaseBackendClientForTesting(client: any): void {
  supabaseInstance = client;
}

/**
 * Test helper: Resets backend client instance.
 */
export function resetSupabaseBackendClientForTesting(): void {
  supabaseInstance = null;
}

/**
 * Actively checks Supabase connection using the backend administrative client (Secret Key).
 * Differentiates states accurately:
 * - 'connected': connection and query succeeded.
 * - 'not_configured': environment variables missing or incomplete.
 * - 'schema_not_initialized': connection succeeded, but required tables are missing (PGRST205 / 42P01).
 * - 'error': credentials or authorization rejected by PostgREST / Supabase.
 * - 'disconnected': network unreachable / failure to fetch.
 */
export async function checkSupabaseConnection(): Promise<SupabaseHealthResult> {
  const activeEnv = getAppEnvironment();
  const envCfg = getEnvironmentConfig(activeEnv);
  const supabaseUrl = (envCfg.supabaseUrl || process.env.SUPABASE_URL || '').trim();
  const serviceRoleKey = (
    envCfg.supabaseServiceRoleKey ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  const anonKey = (envCfg.supabaseAnonKey || process.env.SUPABASE_ANON_KEY || '').trim();

  const urlConfigured = isValidSupabaseUrl(supabaseUrl);
  const serviceRoleConfigured = isValidSupabaseSecretKey(serviceRoleKey);
  const anonKeyConfigured = isValidSupabasePublishableKey(anonKey);

  // Check if mandatory backend credentials are fully configured
  if (!supabaseUrl || !serviceRoleKey) {
    lastCheckStatus = {
      status: 'not_configured',
      diagnosticCode: 'SUPABASE_NOT_CONFIGURED',
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: 'SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi pada environment variables.'
    };
    return lastCheckStatus;
  }

  if (!urlConfigured || !serviceRoleConfigured) {
    lastCheckStatus = {
      status: 'not_configured',
      diagnosticCode: !urlConfigured ? 'INVALID_SUPABASE_URL' : 'INVALID_SERVICE_ROLE_KEY',
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: !urlConfigured
        ? 'Format SUPABASE_URL tidak valid (wajib format URL valid dan HTTPS pada produksi).'
        : 'Format SUPABASE_SERVICE_ROLE_KEY tidak valid (wajib sb_secret_ atau legacy service_role JWT).'
    };
    return lastCheckStatus;
  }

  const client = getSupabaseBackendClient();
  if (!client) {
    const diag = getSupabaseClientConfigDiagnostic();
    lastCheckStatus = {
      status: 'error',
      diagnosticCode: diag.reasonCode,
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      message: diag.message || 'Gagal membuat Supabase client backend administratif.'
    };
    return lastCheckStatus;
  }

  const startTime = Date.now();
  try {
    // Perform a lightweight probe query on the 'roles' table using the administrative client
    const { error } = await client.from('roles').select('code').limit(1);
    const latencyMs = Date.now() - startTime;

    if (error) {
      const errorCode = String(error.code || '').toUpperCase();
      const errorMsg = String(error.message || '').toLowerCase();
      const errStatus = Number((error as any).status || (error as any).statusCode || 0);

      // PostgreSQL startup/recovery/connection-pool errors (e.g., Supabase COMING_UP / 57P03 / gateway 502/503/504)
      if (
        errorCode === '57P03' ||
        errorCode === '57P01' ||
        errorCode === '53300' ||
        errorCode.startsWith('08') ||
        errorCode === 'PGRST000' ||
        errorCode === 'PGRST001' ||
        errorCode === 'PGRST002' ||
        errorCode === 'PGRST003' ||
        errStatus === 502 ||
        errStatus === 503 ||
        errStatus === 504 ||
        errorMsg.includes('starting up') ||
        errorMsg.includes('coming_up') ||
        errorMsg.includes('service unavailable') ||
        errorMsg.includes('bad gateway') ||
        errorMsg.includes('gateway timeout') ||
        errorMsg.includes('could not connect') ||
        errorMsg.includes('project is paused') ||
        errorMsg.includes('fetch failed') ||
        errorMsg.includes('etimedout') ||
        errorMsg.includes('melebihi batas waktu')
      ) {
        lastCheckStatus = {
          status: 'disconnected',
          diagnosticCode: errorCode === '57P03' || errorMsg.includes('starting up') ? 'DATABASE_STARTING_UP' : 'DATABASE_UNAVAILABLE',
          urlConfigured,
          serviceRoleConfigured,
          anonKeyConfigured,
          latencyMs,
          message: `Supabase PostgreSQL sedang dalam proses pemulihan atau tidak dapat dihubungi sementara (${error.code || errStatus || 'UNAVAILABLE'}).`
        };
        return lastCheckStatus;
      }

      // Check if table is not yet created in the database schema:
      // - PGRST205: PostgREST table not found in schema cache
      // - 42P01: PostgreSQL undefined_table (relation does not exist)
      if (
        errorCode === 'PGRST205' ||
        errorCode === '42P01' ||
        errorMsg.includes('schema cache') ||
        errorMsg.includes('does not exist') ||
        errorMsg.includes('relation')
      ) {
        lastCheckStatus = {
          status: 'schema_not_initialized',
          diagnosticCode: 'SCHEMA_NOT_INITIALIZED',
          urlConfigured,
          serviceRoleConfigured,
          anonKeyConfigured,
          latencyMs,
          message: `Koneksi ke Supabase berhasil (${latencyMs}ms), namun skema tabel MoraJaws belum diinisialisasi (Kode: ${error.code || 'PGRST205'}).`
        };
        return lastCheckStatus;
      }

      // Check for authentication / authorization / invalid key errors:
      // - PGRST301: JWT expired or invalid
      // - 42501: PostgreSQL insufficient privilege
      // - 28P01 / 28000: Invalid authorization specification
      if (
        errorCode === 'PGRST301' ||
        errorCode === '42501' ||
        errorCode === '28P01' ||
        errorCode === '28000' ||
        errorMsg.includes('jwt') ||
        errorMsg.includes('apikey') ||
        errorMsg.includes('invalid api key') ||
        errorMsg.includes('unauthorized') ||
        errorMsg.includes('forbidden') ||
        errorMsg.includes('permission denied')
      ) {
        lastCheckStatus = {
          status: 'error',
          diagnosticCode: errorCode === '42501' ? 'DATABASE_PERMISSION_ERROR' : 'DATABASE_AUTH_ERROR',
          urlConfigured,
          serviceRoleConfigured,
          anonKeyConfigured,
          latencyMs,
          message: `Kredensial atau otorisasi Supabase ditolak: ${error.message} (Kode: ${error.code || 'AUTH_ERROR'})`
        };
        return lastCheckStatus;
      }

      // Other PostgREST / database error
      lastCheckStatus = {
        status: 'error',
        diagnosticCode: errorCode || 'DATABASE_QUERY_ERROR',
        urlConfigured,
        serviceRoleConfigured,
        anonKeyConfigured,
        latencyMs,
        message: `Kueri Supabase ditolak: ${error.message} (Kode: ${error.code || 'UNKNOWN'})`
      };
      return lastCheckStatus;
    }

    // Connection and query successful
    lastCheckStatus = {
      status: 'connected',
      diagnosticCode: 'OK',
      urlConfigured,
      serviceRoleConfigured,
      anonKeyConfigured,
      latencyMs,
      message: `Koneksi Supabase aktif dan terverifikasi (${latencyMs}ms).`
    };
    return lastCheckStatus;
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    const errMsg = String(err?.message || '').toLowerCase();
    const errCode = String(err?.code || '').toUpperCase();
    const errName = String(err?.name || '').toLowerCase();

    // Accurately distinguish network/timeout failures from client/configuration errors
    const isTimeoutError =
      errName === 'timeouterror' ||
      errName === 'aborterror' ||
      errCode === 'ETIMEDOUT' ||
      errCode === 'UND_ERR_CONNECT_TIMEOUT' ||
      errMsg.includes('etimedout') ||
      errMsg.includes('timeout') ||
      errMsg.includes('melebihi batas waktu');

    const isNetworkError =
      isTimeoutError ||
      errMsg.includes('fetch failed') ||
      errMsg.includes('failed to fetch') ||
      errMsg.includes('enotfound') ||
      errMsg.includes('econnrefused') ||
      errMsg.includes('eai_again') ||
      errMsg.includes('econnreset') ||
      errMsg.includes('network') ||
      errCode === 'ENOTFOUND' ||
      errCode === 'ECONNREFUSED' ||
      errCode === 'EAI_AGAIN' ||
      errCode === 'ECONNRESET';

    if (isNetworkError) {
      lastCheckStatus = {
        status: 'disconnected',
        diagnosticCode: isTimeoutError ? 'DATABASE_TIMEOUT' : 'DATABASE_UNREACHABLE',
        urlConfigured,
        serviceRoleConfigured,
        anonKeyConfigured,
        latencyMs,
        message: `Koneksi jaringan ke Supabase gagal: ${err?.message || 'Network unreachable'}`
      };
    } else {
      lastCheckStatus = {
        status: 'error',
        diagnosticCode: errCode || 'DATABASE_CLIENT_ERROR',
        urlConfigured,
        serviceRoleConfigured,
        anonKeyConfigured,
        latencyMs,
        message: `Terjadi kesalahan saat memeriksa koneksi Supabase: ${err?.message || 'Unknown error'}`
      };
    }

    return lastCheckStatus;
  }
}

/**
 * Returns the cached health status from the latest check.
 */
export function getLastSupabaseHealthStatus(): SupabaseHealthResult {
  return lastCheckStatus;
}

/**
 * Returns true if both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are configured with valid formats.
 */
export function isSupabaseConfigured(): boolean {
  const envCfg = getEnvironmentConfig(getAppEnvironment());
  const supabaseUrl = (envCfg.supabaseUrl || process.env.SUPABASE_URL || '').trim();
  const serviceRoleKey = (
    envCfg.supabaseServiceRoleKey ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  return Boolean(supabaseUrl && serviceRoleKey && isValidSupabaseUrl(supabaseUrl) && isValidSupabaseSecretKey(serviceRoleKey));
}
