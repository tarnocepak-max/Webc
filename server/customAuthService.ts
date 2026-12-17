import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { getSupabaseBackendClient, getSupabaseClientConfigDiagnostic } from './supabaseClient.ts';
import {
  findUserInSupabaseDetailed,
  classifySupabaseError,
  type SupabaseOpError
} from './supabaseAdapter.ts';
import type { ServerUser, ServerSession } from '../server.ts';
import { db, saveDatabaseToDisk, isLocalJsonModeAllowed, logServerAuditAsync, hashPasswordLegacy } from '../server.ts';

function sanitizeAuthUserForClient(u: any): Omit<ServerUser, 'passwordHash'> {
  if (!u || typeof u !== 'object') return u;
  const {
    passwordHash: _ph,
    password_hash: _ph2,
    resetTokenHash: _rth,
    reset_token_hash: _rth2,
    resetTokenExpiresAt: _rte,
    reset_token_expires_at: _rte2,
    resetTokenIssuedAt: _rti,
    reset_token_issued_at: _rti2,
    resetTokenUsedAt: _rtu,
    reset_token_used_at: _rtu2,
    passwordHistoryHashes: _phh,
    password_history_hashes: _phh2,
    ...safe
  } = u;
  return safe;
}

// ==============================================================================
// MORAJAWS CUSTOM AUTHENTICATION SERVICE
// Internal authentication engine for MoraJaws using Supabase PostgreSQL as MAIN DB.
// - Password hashing: bcrypt (10 rounds) with automated legacy upgrade.
// - Cryptographically secure access tokens & refresh tokens with rotation.
// - Database-backed session management (auth_sessions, refresh_tokens, login_attempts).
// - Brute-force protection & temporary account lockout (5 attempts in 15 mins).
// - Strict RBAC: Superadmin-exclusive user management and password resets.
// - Zero dependency on Supabase Auth (auth.users) or Firebase Auth.
// ==============================================================================

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  expiresAt: string;
}

export interface CustomAuthResult<T = any> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: any;
    httpStatus?: number;
    diagnosticCode?: string;
    correlationId?: string;
  };
}

function mapSupabaseFailureToAuthError(
  errOrOp: SupabaseOpError | any,
  failedOperation: string,
  overrideDiagnosticCode?: string
): NonNullable<CustomAuthResult['error']> {
  const correlationId =
    (errOrOp && typeof errOrOp === 'object' && errOrOp.correlationId) ||
    `auth_db_${crypto.randomBytes(6).toString('hex')}`;
  const timestamp = new Date().toISOString();

  if (!errOrOp || errOrOp.code === 'NOT_CONFIGURED' || errOrOp.category === 'not_configured') {
    const diag = getSupabaseClientConfigDiagnostic();
    const diagnosticCode =
      overrideDiagnosticCode ||
      (diag.reasonCode === 'INVALID_URL' ||
      diag.reasonCode === 'INVALID_SERVICE_ROLE_KEY' ||
      diag.reasonCode === 'CROSS_ENV_VIOLATION'
        ? 'INVALID_SUPABASE_CONFIG'
        : 'SUPABASE_NOT_CONFIGURED');

    console.error('[CustomAuth][DB_UNAVAILABLE]', {
      correlationId,
      service: 'supabase_postgresql',
      failedOperation,
      diagnosticCode,
      reasonCode: diag.reasonCode,
      activeEnv: diag.activeEnv,
      httpStatus: 503,
      message: diag.message,
      timestamp
    });

    return {
      code: 'DATABASE_UNAVAILABLE',
      diagnosticCode,
      httpStatus: 503,
      correlationId,
      message: diag.message || 'Database authoritative Supabase tidak tersedia dan mode lokal JSON dinonaktifkan.',
      details: {
        correlationId,
        service: 'supabase_postgresql',
        failedOperation,
        reasonCode: diag.reasonCode,
        activeEnv: diag.activeEnv,
        timestamp
      }
    };
  }

  const classified: SupabaseOpError =
    errOrOp.category && errOrOp.correlationId
      ? errOrOp
      : classifySupabaseError(errOrOp, { operation: failedOperation, correlationId });

  let diagnosticCode = overrideDiagnosticCode || 'DATABASE_QUERY_ERROR';
  let userMessage = 'Database authoritative Supabase PostgreSQL tidak dapat diakses saat memproses autentikasi.';

  if (!overrideDiagnosticCode) {
    switch (classified.category) {
      case 'starting_up':
        diagnosticCode = 'DATABASE_STARTING_UP';
        userMessage =
          'Database authoritative Supabase PostgreSQL sedang dalam proses pemulihan atau startup (COMING_UP). Silakan tunggu beberapa saat lalu coba kembali.';
        break;
      case 'timeout':
        diagnosticCode = 'DATABASE_TIMEOUT';
        userMessage =
          'Koneksi ke database authoritative Supabase PostgreSQL melebihi batas waktu (timeout). Silakan coba kembali.';
        break;
      case 'network':
        diagnosticCode = 'DATABASE_UNREACHABLE';
        userMessage =
          'Jalur koneksi ke database authoritative Supabase PostgreSQL sedang tidak dapat dijangkau.';
        break;
      case 'schema':
        diagnosticCode = 'SCHEMA_NOT_INITIALIZED';
        userMessage =
          'Skema tabel autentikasi pada database Supabase PostgreSQL belum siap atau cache skema belum diperbarui.';
        break;
      case 'auth_key':
        diagnosticCode = 'DATABASE_AUTH_ERROR';
        userMessage =
          'Otentikasi layanan backend ke Supabase PostgreSQL ditolak. Periksa konfigurasi kredensial server.';
        break;
      case 'permission':
        diagnosticCode = 'DATABASE_PERMISSION_ERROR';
        userMessage =
          'Izin akses database (RLS/privilege) ditolak saat memverifikasi akun staf.';
        break;
      default:
        diagnosticCode = 'DATABASE_QUERY_ERROR';
        userMessage =
          'Database PostgreSQL mengalami kendala saat memproses permintaan autentikasi.';
        break;
    }
  } else if (overrideDiagnosticCode === 'SESSION_PERSIST_FAILED') {
    userMessage =
      classified.category === 'starting_up'
        ? 'Database PostgreSQL sedang dalam pemulihan sehingga sesi login belum dapat disimpan. Silakan coba lagi sebentar.'
        : 'Gagal menyimpan sesi login staf ke database authoritative PostgreSQL.';
  }

  console.error('[CustomAuth][DB_UNAVAILABLE]', {
    correlationId,
    service: 'supabase_postgresql',
    failedOperation,
    diagnosticCode,
    originalCode: classified.code,
    category: classified.category,
    table: classified.table,
    httpStatus: 503,
    upstreamHttpStatus: classified.httpStatus,
    message: classified.message,
    hint: classified.hint,
    timestamp
  });

  return {
    code: 'DATABASE_UNAVAILABLE',
    diagnosticCode,
    httpStatus: 503,
    correlationId,
    message: userMessage,
    details: {
      correlationId,
      service: 'supabase_postgresql',
      failedOperation,
      category: classified.category,
      originalCode: classified.code,
      table: classified.table,
      timestamp
    }
  };
}

export interface StoredAuthSession {
  id: string;
  userId: string;
  sessionIdHash: string;
  tokenHash: string;
  expiresAt: string;
  lastActivityAt: string;
  sessionVersion?: number;
  revokedAt?: string | null;
  ipAddress?: string;
  userAgent?: string;
  deviceType?: string;
  createdAt: string;
}

export interface StoredRefreshToken {
  id: string;
  userId: string;
  sessionId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt?: string | null;
  replacedByTokenHash?: string | null;
  createdAt: string;
}

export interface StoredLoginAttempt {
  id: string;
  identifier: string;
  ipAddress?: string;
  success: boolean;
  reason?: string;
  attemptedAt: string;
}

// In-memory fallback stores (used when local dev mode is permitted)
export const LOCAL_AUTH_SESSIONS: StoredAuthSession[] = [];
export const LOCAL_REFRESH_TOKENS: StoredRefreshToken[] = [];
export const LOCAL_LOGIN_ATTEMPTS: StoredLoginAttempt[] = [];

// Rate limiting & lockout tracker (in-memory fast cache, backed by login_attempts table)
interface LockoutTracker {
  attempts: number;
  lastAttemptAt: number;
  lockedUntil?: number;
}
const MEMORY_RATE_LIMITER = new Map<string, LockoutTracker>();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes window
const ACCESS_TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// ------------------------------------------------------------------------------
// PASSWORD HASHING & COMPLEXITY (ENTERPRISE POLICY)
// ------------------------------------------------------------------------------

const COMMON_WEAK_PASSWORDS = new Set([
  '1234',
  '12345',
  '123456',
  '1234567',
  '12345678',
  '87654321',
  '0000',
  '000000',
  '00000000',
  'password',
  'qwerty',
  'qwertyui',
  'admin123',
  'abcdef',
  'abcdefgh',
  'letmein',
  'welcome'
]);

const WEAK_SUBSTRINGS = ['123456', '654321', 'qwerty', 'password', 'asdfgh', 'zxcvbn'];

export interface PasswordStrengthContext {
  username?: string;
  email?: string;
  name?: string;
}

/**
 * Validates password policy:
 * - Minimum 4 characters, maximum 8 characters
 * - No spaces or trivial repeated characters
 * - Rejects common weak passwords
 * - Rejects exact match to username or email local-part
 */
export function validatePasswordStrength(
  password: string,
  context?: PasswordStrengthContext
): { valid: boolean; error?: string } {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: 'Kata sandi wajib diisi.' };
  }
  if (/\s/.test(password)) {
    return { valid: false, error: 'Kata sandi tidak boleh mengandung spasi.' };
  }
  if (password.length < 4) {
    return { valid: false, error: 'Kata sandi minimal 4 karakter.' };
  }
  if (password.length > 8) {
    return { valid: false, error: 'Kata sandi maksimal 8 karakter.' };
  }
  if (/(.)\1{3,}/.test(password)) {
    return { valid: false, error: 'Kata sandi tidak boleh menggunakan pengulangan karakter yang sama.' };
  }

  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return { valid: false, error: 'Kata sandi terlalu umum dan mudah ditebak. Gunakan kombinasi yang lebih unik.' };
  }
  for (const seq of WEAK_SUBSTRINGS) {
    if (lower.includes(seq)) {
      return { valid: false, error: 'Kata sandi tidak boleh mengandung pola umum atau urutan karakter sederhana.' };
    }
  }

  if (context) {
    const cleanUsername = String(context.username || '').trim().toLowerCase();
    if (cleanUsername.length >= 3 && lower === cleanUsername) {
      return { valid: false, error: 'Kata sandi tidak boleh sama dengan username Anda.' };
    }
    const emailLocal = String(context.email || '').trim().toLowerCase().split('@')[0];
    if (emailLocal && emailLocal.length >= 3 && lower === emailLocal) {
      return { valid: false, error: 'Kata sandi tidak boleh sama dengan nama akun email Anda.' };
    }
  }

  return { valid: true };
}

/**
 * Checks whether candidate password matches the current hash or any historical password hashes.
 */
export async function checkPasswordNotReused(
  candidatePassword: string,
  currentHash?: string,
  historyHashes?: string[]
): Promise<{ reused: boolean }> {
  const hashesToCheck: string[] = [];
  if (currentHash && typeof currentHash === 'string') {
    hashesToCheck.push(currentHash);
  }
  if (Array.isArray(historyHashes)) {
    for (const h of historyHashes) {
      if (typeof h === 'string' && h && !hashesToCheck.includes(h)) {
        hashesToCheck.push(h);
      }
    }
  }
  for (const h of hashesToCheck) {
    const res = await verifyUserPasswordEx(candidatePassword, h);
    if (res.valid) {
      return { reused: true };
    }
  }
  return { reused: false };
}

// Sliding-window rate limiter specifically for password reset & password change endpoints
const PASSWORD_ENDPOINT_LIMITER = new Map<string, number[]>();

export function checkPasswordEndpointRateLimit(
  key: string,
  maxRequests: number = 10,
  windowMs: number = 15 * 60 * 1000
): { allowed: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const cleanKey = String(key || 'unknown').trim().toLowerCase();
  const timestamps = (PASSWORD_ENDPOINT_LIMITER.get(cleanKey) || []).filter(ts => now - ts < windowMs);
  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    PASSWORD_ENDPOINT_LIMITER.set(cleanKey, timestamps);
    return { allowed: false, retryAfterSeconds };
  }
  timestamps.push(now);
  PASSWORD_ENDPOINT_LIMITER.set(cleanKey, timestamps);
  return { allowed: true };
}

/**
 * Generates a standard bcrypt hash (10 salt rounds).
 */
export async function hashPasswordWithBcrypt(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

/**
 * Verifies a candidate password against stored password hash.
 * Supports:
 * 1. Standard bcrypt hash ($2a$, $2b$, $2y$)
 * 2. Legacy PBKDF2 hash (pbkdf2:sha256:...)
 * 3. Legacy FNV-1a hash
 * If verified via a legacy algorithm, returns `needsRehash: true` so the caller
 * can automatically upgrade the stored hash to bcrypt.
 */
export async function verifyUserPasswordEx(
  password?: string,
  storedHash?: string
): Promise<{ valid: boolean; needsRehash?: boolean }> {
  if (!password || !storedHash || typeof password !== 'string' || typeof storedHash !== 'string') {
    return { valid: false };
  }

  // 1. Check bcrypt
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    try {
      const match = await bcrypt.compare(password, storedHash);
      return { valid: match, needsRehash: false };
    } catch {
      return { valid: false };
    }
  }

  // 2. Check PBKDF2 legacy format
  if (storedHash.startsWith('pbkdf2:sha256:')) {
    const parts = storedHash.split(':');
    if (parts.length === 5) {
      const iterations = parseInt(parts[2], 10);
      const salt = parts[3];
      const originalHash = parts[4];
      if (!isNaN(iterations) && salt && originalHash) {
        try {
          const derivedKey = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
          const isValid = crypto.timingSafeEqual(
            Buffer.from(derivedKey.toString('hex')),
            Buffer.from(originalHash)
          );
          return { valid: isValid, needsRehash: isValid };
        } catch {}
      }
    }
  }

  // 3. Check legacy FNV hash (e.g., initial seed hash '28232849' or salted)
  const legacyAttempt = hashPasswordLegacy(password);
  if (legacyAttempt.length === storedHash.length) {
    try {
      const match = crypto.timingSafeEqual(Buffer.from(legacyAttempt), Buffer.from(storedHash));
      if (match) return { valid: true, needsRehash: true };
    } catch {}
  }
  if (legacyAttempt === storedHash) {
    return { valid: true, needsRehash: true };
  }

  return { valid: false };
}

// ------------------------------------------------------------------------------
// TOKEN GENERATION & HASHING
// ------------------------------------------------------------------------------

/**
 * Generates cryptographically secure random access token tied to sessionVersion.
 */
export function generateSecureAccessToken(sessionVersion: number = 1): string {
  const v = Math.max(1, typeof sessionVersion === 'number' ? sessionVersion : 1);
  return `mora_at_v${v}_${crypto.randomBytes(32).toString('hex')}`;
}

/**
 * Generates cryptographically secure random refresh token tied to sessionVersion.
 */
export function generateSecureRefreshToken(sessionVersion: number = 1): string {
  const v = Math.max(1, typeof sessionVersion === 'number' ? sessionVersion : 1);
  return `mora_rt_v${v}_${crypto.randomBytes(48).toString('hex')}`;
}

/**
 * Computes SHA-256 hash of a token for secure database indexing and storage.
 * Raw tokens are never stored plaintext in the database.
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

// ------------------------------------------------------------------------------
// RATE LIMITING & LOCKOUT MANAGEMENT
// ------------------------------------------------------------------------------

/**
 * Evaluates whether an identifier or IP is currently locked out due to excessive failed attempts.
 */
export async function checkRateLimitAndLockout(
  identifier: string,
  ipAddress?: string
): Promise<{ isLocked: boolean; remainingSeconds?: number; message?: string }> {
  const now = Date.now();
  const cleanId = (identifier || '').trim().toLowerCase();
  const key = `${cleanId}_${ipAddress || 'unknown'}`;

  // 1. Fast in-memory check
  const memTracker = MEMORY_RATE_LIMITER.get(key) || MEMORY_RATE_LIMITER.get(cleanId);
  if (memTracker && memTracker.lockedUntil && memTracker.lockedUntil > now) {
    const remainingSeconds = Math.ceil((memTracker.lockedUntil - now) / 1000);
    return {
      isLocked: true,
      remainingSeconds,
      message: `Terlalu banyak percobaan login gagal. Akun dikunci sementara. Silakan coba kembali dalam ${remainingSeconds} detik.`
    };
  }

  // 2. Authoritative check in Supabase PostgreSQL login_attempts
  const client = getSupabaseBackendClient();
  if (client) {
    try {
      const windowStart = new Date(now - ATTEMPT_WINDOW_MS).toISOString();
      const { data, error } = await client
        .from('login_attempts')
        .select('success, attempted_at')
        .eq('identifier', cleanId)
        .gte('attempted_at', windowStart)
        .order('attempted_at', { ascending: false })
        .limit(10);

      if (!error && Array.isArray(data)) {
        let consecutiveFailures = 0;
        let lastFailureTime = now;
        for (const row of data) {
          if (!row.success) {
            consecutiveFailures++;
            lastFailureTime = new Date(row.attempted_at).getTime();
          } else {
            break; // Stop at most recent success
          }
        }

        if (consecutiveFailures >= MAX_FAILED_ATTEMPTS) {
          const lockExpires = lastFailureTime + LOCKOUT_DURATION_MS;
          if (lockExpires > now) {
            const remainingSeconds = Math.ceil((lockExpires - now) / 1000);
            MEMORY_RATE_LIMITER.set(cleanId, {
              attempts: consecutiveFailures,
              lastAttemptAt: now,
              lockedUntil: lockExpires
            });
            return {
              isLocked: true,
              remainingSeconds,
              message: `Terlalu banyak percobaan login gagal. Akun dikunci sementara. Silakan coba kembali dalam ${remainingSeconds} detik.`
            };
          }
        }
      }
    } catch (err) {
      console.warn('[RateLimiter] Database query check warning:', err);
    }
  }

  return { isLocked: false };
}

/**
 * Records a login attempt into Supabase PostgreSQL login_attempts table and in-memory tracker.
 */
export async function recordLoginAttempt(params: {
  identifier: string;
  ipAddress?: string;
  success: boolean;
  reason?: string;
}): Promise<void> {
  const { identifier, ipAddress, success, reason } = params;
  const cleanId = (identifier || '').trim().toLowerCase();
  const now = Date.now();
  const attemptId = `att_${now}_${crypto.randomBytes(6).toString('hex')}`;
  const nowIso = new Date(now).toISOString();

  // Update in-memory tracker
  const key = `${cleanId}_${ipAddress || 'unknown'}`;
  const current = MEMORY_RATE_LIMITER.get(key) || { attempts: 0, lastAttemptAt: now };
  if (success) {
    MEMORY_RATE_LIMITER.delete(key);
    MEMORY_RATE_LIMITER.delete(cleanId);
  } else {
    current.attempts += 1;
    current.lastAttemptAt = now;
    if (current.attempts >= MAX_FAILED_ATTEMPTS) {
      current.lockedUntil = now + LOCKOUT_DURATION_MS;
    }
    MEMORY_RATE_LIMITER.set(key, current);
    MEMORY_RATE_LIMITER.set(cleanId, current);
  }

  // Persist to Supabase PostgreSQL login_attempts table
  const client = getSupabaseBackendClient();
  if (client) {
    try {
      await client.from('login_attempts').insert([
        {
          id: attemptId,
          identifier: cleanId,
          ip_address: ipAddress || null,
          success,
          reason: reason || null,
          attempted_at: nowIso
        }
      ]);
    } catch (err: any) {
      // Table might not be created yet, fallback gracefully
      console.warn('[CustomAuth] Record login attempt warning:', err?.message || err);
    }
  }

  if (isLocalJsonModeAllowed()) {
    LOCAL_LOGIN_ATTEMPTS.unshift({
      id: attemptId,
      identifier: cleanId,
      ipAddress,
      success,
      reason,
      attemptedAt: nowIso
    });
    if (LOCAL_LOGIN_ATTEMPTS.length > 500) LOCAL_LOGIN_ATTEMPTS.pop();
  }
}

// ------------------------------------------------------------------------------
// DATABASE SESSION & TOKEN OPERATIONS (SUPABASE POSTGRESQL AUTHORITATIVE)
// ------------------------------------------------------------------------------

/**
 * Creates an authoritative auth session and associated initial refresh token in Supabase PostgreSQL.
 */
export async function persistNewAuthSession(params: {
  userId: string;
  accessToken: string;
  refreshToken: string;
  ipAddress?: string;
  userAgent?: string;
  sessionVersion?: number;
  role?: ServerUser['role'];
  username?: string;
  name?: string;
}): Promise<{ sessionId: string; expiresAt: string }> {
  const { userId, accessToken, refreshToken, ipAddress, userAgent, sessionVersion = 1, role, username, name } = params;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + ACCESS_TOKEN_TTL_MS).toISOString();
  const refreshExpiresAt = new Date(now + REFRESH_TOKEN_TTL_MS).toISOString();

  const sessionId = `sess_${now}_${crypto.randomBytes(8).toString('hex')}`;
  const rtId = `rt_${now}_${crypto.randomBytes(8).toString('hex')}`;

  const sessionHash = hashToken(accessToken);
  const rtHash = hashToken(refreshToken);

  const sessionRecord: StoredAuthSession = {
    id: sessionId,
    userId,
    sessionIdHash: sessionHash,
    tokenHash: sessionHash,
    expiresAt,
    lastActivityAt: nowIso,
    sessionVersion,
    revokedAt: null,
    ipAddress,
    userAgent,
    deviceType: userAgent && /mobile|android|iphone/i.test(userAgent) ? 'mobile' : 'desktop',
    createdAt: nowIso
  };

  const rtRecord: StoredRefreshToken = {
    id: rtId,
    userId,
    sessionId,
    tokenHash: rtHash,
    expiresAt: refreshExpiresAt,
    revokedAt: null,
    replacedByTokenHash: null,
    createdAt: nowIso
  };

  const client = getSupabaseBackendClient();
  if (client) {
    const { error: sessErr } = await client.from('auth_sessions').insert([
      {
        id: sessionId,
        user_id: userId,
        session_id_hash: sessionHash,
        token_hash: sessionHash,
        expires_at: expiresAt,
        last_activity_at: nowIso,
        ip_address: ipAddress || null,
        user_agent: userAgent || null,
        device_type: sessionRecord.deviceType,
        created_at: nowIso
      }
    ]);
    if (sessErr) {
      const classified = classifySupabaseError(sessErr, {
        table: 'auth_sessions',
        operation: 'INSERT_AUTH_SESSION'
      });
      console.warn('[CustomAuth] Failed to insert into auth_sessions:', {
        correlationId: classified.correlationId,
        code: classified.code,
        category: classified.category,
        message: classified.message
      });
      if (!isLocalJsonModeAllowed()) {
        const err = new Error(`Gagal menyimpan sesi autentikasi ke database: ${sessErr.message}`) as Error & {
          classifiedError?: SupabaseOpError;
        };
        err.classifiedError = classified;
        throw err;
      }
    }

    const { error: rtErr } = await client.from('refresh_tokens').insert([
      {
        id: rtId,
        user_id: userId,
        session_id: sessionId,
        token_hash: rtHash,
        expires_at: refreshExpiresAt,
        created_at: nowIso
      }
    ]);
    if (rtErr) {
      const classified = classifySupabaseError(rtErr, {
        table: 'refresh_tokens',
        operation: 'INSERT_REFRESH_TOKEN'
      });
      console.warn('[CustomAuth] Failed to insert into refresh_tokens:', {
        correlationId: classified.correlationId,
        code: classified.code,
        category: classified.category,
        message: classified.message
      });
      if (!isLocalJsonModeAllowed()) {
        const err = new Error(`Gagal menyimpan refresh token ke database: ${rtErr.message}`) as Error & {
          classifiedError?: SupabaseOpError;
        };
        err.classifiedError = classified;
        throw err;
      }
    }
  }

  // Only populate in-memory fallback stores when local JSON mode is enabled or Supabase is unconfigured
  if (!client || isLocalJsonModeAllowed()) {
    LOCAL_AUTH_SESSIONS.push(sessionRecord);
    LOCAL_REFRESH_TOKENS.push(rtRecord);

    const existingSessIdx = db.sessions ? db.sessions.findIndex((s: any) => s.sessionId === sessionId) : -1;
    const serverSess: ServerSession = {
      sessionId,
      token: accessToken,
      userId,
      username: username || '',
      name: name || '',
      role: role || 'installer',
      sessionVersion,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt,
      status: 'active',
      ipAddress,
      userAgent
    };
    if (existingSessIdx >= 0 && db.sessions) {
      db.sessions[existingSessIdx] = serverSess;
    } else if (db.sessions) {
      db.sessions.push(serverSess);
    }
  }

  return { sessionId, expiresAt };
}

/**
 * Verifies access token against Supabase PostgreSQL auth_sessions table and authoritative user status.
 */
export async function verifyAccessToken(
  token: string
): Promise<CustomAuthResult<{ user: ServerUser; session: StoredAuthSession }>> {
  if (!token || typeof token !== 'string' || !token.trim()) {
    return {
      success: false,
      error: { code: 'UNAUTHENTICATED', message: 'Token otentikasi tidak ditemukan.' }
    };
  }

  const cleanToken = token.trim();
  const tokenHash = hashToken(cleanToken);
  const now = Date.now();
  const client = getSupabaseBackendClient();

  let matchedSession: StoredAuthSession | null = null;
  let sessionLookupError: SupabaseOpError | null = null;

  // 1. Check Supabase PostgreSQL auth_sessions using indexed single-column lookup first
  if (client) {
    const AUTH_SESSION_COLS =
      'id,user_id,session_id_hash,token_hash,expires_at,last_activity_at,revoked_at,ip_address,user_agent,device_type,created_at';
    try {
      let { data, error } = await client
        .from('auth_sessions')
        .select(AUTH_SESSION_COLS)
        .eq('token_hash', tokenHash)
        .limit(1)
        .maybeSingle();

      if (!error && !data) {
        const fallback = await client
          .from('auth_sessions')
          .select(AUTH_SESSION_COLS)
          .eq('session_id_hash', tokenHash)
          .limit(1)
          .maybeSingle();
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        sessionLookupError = classifySupabaseError(error, {
          table: 'auth_sessions',
          operation: 'VERIFY_ACCESS_TOKEN'
        });
      } else if (data) {
        matchedSession = {
          id: data.id,
          userId: data.user_id,
          sessionIdHash: data.session_id_hash,
          tokenHash: data.token_hash || data.session_id_hash,
          expiresAt: data.expires_at,
          lastActivityAt: data.last_activity_at,
          revokedAt: data.revoked_at,
          ipAddress: data.ip_address,
          userAgent: data.user_agent,
          deviceType: data.device_type,
          createdAt: data.created_at
        };
      }
    } catch (err) {
      sessionLookupError = classifySupabaseError(err, {
        table: 'auth_sessions',
        operation: 'VERIFY_ACCESS_TOKEN'
      });
    }
  }

  if (!client && !isLocalJsonModeAllowed()) {
    return {
      success: false,
      error: mapSupabaseFailureToAuthError({ code: 'NOT_CONFIGURED' }, 'VERIFY_ACCESS_TOKEN')
    };
  }

  if (!matchedSession && sessionLookupError) {
    return {
      success: false,
      error: mapSupabaseFailureToAuthError(sessionLookupError, 'VERIFY_ACCESS_TOKEN')
    };
  }

  // Fallback to local session store
  if (!matchedSession && isLocalJsonModeAllowed()) {
    const found = LOCAL_AUTH_SESSIONS.find(
      s => (s.sessionIdHash === tokenHash || s.tokenHash === tokenHash || cleanToken.includes(s.id))
    );
    if (found) {
      matchedSession = found;
    }
  }

  // Also check SERVER_SESSIONS in server.ts if token matches
  if (!matchedSession && isLocalJsonModeAllowed()) {
    const sSess = db.sessions?.find((s: any) => s.token === cleanToken);
    if (sSess) {
      matchedSession = {
        id: sSess.sessionId,
        userId: sSess.userId,
        sessionIdHash: tokenHash,
        tokenHash,
        expiresAt: sSess.expiresAt,
        lastActivityAt: sSess.lastActivityAt,
        revokedAt: sSess.status === 'revoked' ? new Date().toISOString() : null,
        ipAddress: sSess.ipAddress,
        userAgent: sSess.userAgent,
        createdAt: sSess.loginAt
      };
    }
  }

  if (!matchedSession) {
    return {
      success: false,
      error: { code: 'SESSION_NOT_FOUND', message: 'Sesi login tidak valid atau tidak ditemukan.' }
    };
  }

  // Check revocation
  if (matchedSession.revokedAt) {
    return {
      success: false,
      error: { code: 'SESSION_REVOKED', message: 'Sesi login telah dicabut atau Anda telah logout.' }
    };
  }

  // Check expiration
  if (new Date(matchedSession.expiresAt).getTime() < now) {
    return {
      success: false,
      error: { code: 'TOKEN_EXPIRED', message: 'Sesi login telah kedaluwarsa. Silakan login kembali.' }
    };
  }

  // 2. Fetch authoritative user from Supabase PostgreSQL users table
  let authoritativeUser: ServerUser | null = null;
  let userLookupError: SupabaseOpError | null = null;
  if (client) {
    try {
      const userRes = await findUserInSupabaseDetailed(matchedSession.userId);
      if (userRes.success) {
        authoritativeUser = userRes.data || null;
      } else {
        userLookupError = userRes.error || classifySupabaseError({ message: 'User lookup failed' }, {
          table: 'users',
          operation: 'VERIFY_TOKEN_USER_LOOKUP'
        });
      }
    } catch (err) {
      userLookupError = classifySupabaseError(err, {
        table: 'users',
        operation: 'VERIFY_TOKEN_USER_LOOKUP'
      });
    }
  }

  if (!authoritativeUser && userLookupError) {
    return {
      success: false,
      error: mapSupabaseFailureToAuthError(userLookupError, 'VERIFY_TOKEN_USER_LOOKUP')
    };
  }

  if (!authoritativeUser && isLocalJsonModeAllowed()) {
    authoritativeUser = db.users.find((u: any) => u.id === matchedSession!.userId) || null;
  }

  if (!authoritativeUser) {
    return {
      success: false,
      error: { code: 'USER_NOT_FOUND', message: 'Akun staf terdaftar tidak ditemukan dalam sistem.' }
    };
  }

  // Check user active, archived, accountStatus, and soft-deleted status
  if (authoritativeUser.isDeleted) {
    matchedSession.revokedAt = new Date().toISOString();
    return {
      success: false,
      error: { code: 'ACCOUNT_DELETED', message: 'Akun staf telah dihapus dari sistem.' }
    };
  }

  const normalizedAccStatus = String((authoritativeUser as any).accountStatus || '').trim().toLowerCase();
  const isAccountActive =
    authoritativeUser.active !== false &&
    !(authoritativeUser as any).isArchived &&
    (!normalizedAccStatus || normalizedAccStatus === 'active');

  if (!isAccountActive) {
    matchedSession.revokedAt = new Date().toISOString();
    return {
      success: false,
      error: { code: 'ACCOUNT_DISABLED', message: 'Akun Anda sedang dinonaktifkan atau diarsipkan oleh Administrator.' }
    };
  }

  // Authoritative Session Version Check
  const authoritativeVersion = authoritativeUser.sessionVersion || 1;
  const tokenVersionMatch = cleanToken.match(/^mora_at_v(\d+)_/);
  const tokenSessionVersion = tokenVersionMatch ? parseInt(tokenVersionMatch[1], 10) : undefined;
  const sessionStoredVersion = matchedSession.sessionVersion;

  if (
    (tokenSessionVersion !== undefined && tokenSessionVersion !== authoritativeVersion) ||
    (sessionStoredVersion !== undefined && sessionStoredVersion !== authoritativeVersion)
  ) {
    matchedSession.revokedAt = new Date().toISOString();
    if (client) {
      try {
        await client
          .from('auth_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', matchedSession.id);
      } catch (err: any) {
        console.warn('[CustomAuth] Failed revoking stale session version:', err?.message || err);
      }
    }
    return {
      success: false,
      error: {
        code: 'SESSION_REVOKED',
        message: 'Sesi login telah dicabut karena perubahan kata sandi atau pembaruan akun. Silakan login kembali.'
      }
    };
  }

  // Extend last activity timestamp in database (throttled to >=60s to avoid blocking every serverless call)
  const LAST_ACTIVITY_SYNC_THROTTLE_MS = 60_000;
  const activityIso = new Date(now).toISOString();
  const prevActivityMs = matchedSession.lastActivityAt
    ? new Date(matchedSession.lastActivityAt).getTime()
    : 0;
  const shouldSyncActivity =
    !Number.isFinite(prevActivityMs) || prevActivityMs <= 0 || now - prevActivityMs >= LAST_ACTIVITY_SYNC_THROTTLE_MS;

  if (client && shouldSyncActivity) {
    const isServerless = Boolean(
      process.env.VERCEL === '1' || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME
    );
    const activityPromise = Promise.resolve(
      client
        .from('auth_sessions')
        .update({ last_activity_at: activityIso })
        .eq('id', matchedSession.id)
    ).catch((err: any) => {
      console.warn('[CustomAuth] Failed updating last_activity_at:', err?.message || err);
    });
    if (isServerless) {
      await activityPromise;
    }
  }
  matchedSession.lastActivityAt = activityIso;

  return {
    success: true,
    data: {
      user: authoritativeUser,
      session: matchedSession
    }
  };
}

/**
 * Rotates a refresh token:
 * 1. Validates refresh token in Supabase PostgreSQL refresh_tokens table.
 * 2. Revokes the old refresh token (prevents replay attacks).
 * 3. Issues a new cryptographically secure access token and refresh token.
 * 4. Extends the parent session.
 */
export async function rotateRefreshToken(
  rawRefreshToken: string,
  _ipAddress?: string,
  _userAgent?: string
): Promise<CustomAuthResult<{ tokens: AuthTokens; user: Omit<ServerUser, 'passwordHash'> }>> {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string' || !rawRefreshToken.trim()) {
    return {
      success: false,
      error: { code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token wajib disertakan.' }
    };
  }

  const cleanRt = rawRefreshToken.trim();
  const rtHash = hashToken(cleanRt);
  const now = Date.now();
  const client = getSupabaseBackendClient();

  let matchedRt: StoredRefreshToken | null = null;
  let rtLookupError: SupabaseOpError | null = null;

  // 1. Look up in Supabase PostgreSQL refresh_tokens table
  if (client) {
    try {
      const { data, error } = await client
        .from('refresh_tokens')
        .select('*')
        .eq('token_hash', rtHash)
        .limit(1)
        .maybeSingle();

      if (error) {
        rtLookupError = classifySupabaseError(error, {
          table: 'refresh_tokens',
          operation: 'ROTATE_REFRESH_TOKEN_LOOKUP'
        });
      } else if (data) {
        matchedRt = {
          id: data.id,
          userId: data.user_id,
          sessionId: data.session_id,
          tokenHash: data.token_hash,
          expiresAt: data.expires_at,
          revokedAt: data.revoked_at,
          replacedByTokenHash: data.replaced_by_token_hash,
          createdAt: data.created_at
        };
      }
    } catch (err) {
      rtLookupError = classifySupabaseError(err, {
        table: 'refresh_tokens',
        operation: 'ROTATE_REFRESH_TOKEN_LOOKUP'
      });
    }
  }

  if (!client && !isLocalJsonModeAllowed()) {
    return {
      success: false,
      error: mapSupabaseFailureToAuthError({ code: 'NOT_CONFIGURED' }, 'ROTATE_REFRESH_TOKEN_LOOKUP')
    };
  }

  if (!matchedRt && rtLookupError) {
    return {
      success: false,
      error: mapSupabaseFailureToAuthError(rtLookupError, 'ROTATE_REFRESH_TOKEN_LOOKUP')
    };
  }

  // Fallback to local store
  if (!matchedRt && isLocalJsonModeAllowed()) {
    matchedRt = LOCAL_REFRESH_TOKENS.find(r => r.tokenHash === rtHash) || null;
  }

  if (!matchedRt) {
    return {
      success: false,
      error: { code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token tidak valid atau tidak ditemukan.' }
    };
  }

  // Check revocation — replay of a revoked refresh token revokes the entire session token family
  if (matchedRt.revokedAt) {
    const revokeTs = new Date(now).toISOString();
    console.warn(`[CustomAuth][Security] Refresh token replay detected for session ${matchedRt.sessionId}. Revoking entire session family.`);
    if (client && matchedRt.sessionId) {
      try {
        await client
          .from('refresh_tokens')
          .update({ revoked_at: revokeTs })
          .eq('session_id', matchedRt.sessionId)
          .is('revoked_at', null);
        await client
          .from('auth_sessions')
          .update({ revoked_at: revokeTs })
          .eq('id', matchedRt.sessionId)
          .is('revoked_at', null);
      } catch {}
    }
    LOCAL_REFRESH_TOKENS.forEach(r => {
      if (r.sessionId === matchedRt!.sessionId && !r.revokedAt) {
        r.revokedAt = revokeTs;
      }
    });
    LOCAL_AUTH_SESSIONS.forEach(s => {
      if (s.id === matchedRt!.sessionId && !s.revokedAt) {
        s.revokedAt = revokeTs;
      }
    });
    return {
      success: false,
      error: {
        code: 'REFRESH_TOKEN_REVOKED',
        message: 'Refresh token telah dicabut (reuse terdeteksi, seluruh sesi dihentikan). Silakan login kembali.'
      }
    };
  }

  // Check expiration
  if (new Date(matchedRt.expiresAt).getTime() < now) {
    return {
      success: false,
      error: { code: 'REFRESH_TOKEN_EXPIRED', message: 'Refresh token telah kedaluwarsa. Silakan login kembali.' }
    };
  }

  // 1.B Verify parent auth_sessions record is active and not revoked/expired
  if (matchedRt.sessionId) {
    let parentSessRevoked = false;
    let parentSessMissing = false;
    let parentSessLookupErr: SupabaseOpError | null = null;

    if (client) {
      try {
        const { data: parentSess, error: parentErr } = await client
          .from('auth_sessions')
          .select('id,revoked_at,expires_at')
          .eq('id', matchedRt.sessionId)
          .limit(1)
          .maybeSingle();

        if (parentErr) {
          parentSessLookupErr = classifySupabaseError(parentErr, {
            table: 'auth_sessions',
            operation: 'ROTATE_REFRESH_TOKEN_PARENT_SESSION'
          });
        } else if (!parentSess) {
          parentSessMissing = true;
        } else if (
          parentSess.revoked_at ||
          (parentSess.expires_at && new Date(parentSess.expires_at).getTime() < now)
        ) {
          parentSessRevoked = true;
        }
      } catch (err) {
        parentSessLookupErr = classifySupabaseError(err, {
          table: 'auth_sessions',
          operation: 'ROTATE_REFRESH_TOKEN_PARENT_SESSION'
        });
      }
    }

    if (parentSessLookupErr && !isLocalJsonModeAllowed()) {
      return {
        success: false,
        error: mapSupabaseFailureToAuthError(parentSessLookupErr, 'ROTATE_REFRESH_TOKEN_PARENT_SESSION')
      };
    }

    const localParent = LOCAL_AUTH_SESSIONS.find(s => s.id === matchedRt!.sessionId);
    const localDbParent = db.sessions?.find((s: any) => s.sessionId === matchedRt!.sessionId);
    if (
      parentSessRevoked ||
      parentSessMissing ||
      localParent?.revokedAt ||
      (localParent?.expiresAt && new Date(localParent.expiresAt).getTime() < now) ||
      localDbParent?.status === 'revoked'
    ) {
      const revokeTs = new Date(now).toISOString();
      matchedRt.revokedAt = revokeTs;
      LOCAL_REFRESH_TOKENS.forEach(r => {
        if (r.sessionId === matchedRt!.sessionId && !r.revokedAt) {
          r.revokedAt = revokeTs;
        }
      });
      if (client) {
        try {
          await client
            .from('refresh_tokens')
            .update({ revoked_at: revokeTs })
            .eq('session_id', matchedRt.sessionId)
            .is('revoked_at', null);
        } catch {}
      }
      return {
        success: false,
        error: {
          code: 'REFRESH_TOKEN_REVOKED',
          message: 'Sesi autentikasi telah berakhir atau dicabut. Silakan login kembali.'
        }
      };
    }
  }

  // 2. Fetch authoritative user
  let user: ServerUser | null = null;
  let rtUserLookupError: SupabaseOpError | null = null;
  if (client) {
    try {
      const userRes = await findUserInSupabaseDetailed(matchedRt.userId);
      if (userRes.success) {
        user = userRes.data || null;
      } else {
        rtUserLookupError = userRes.error || classifySupabaseError({ message: 'User lookup failed' }, {
          table: 'users',
          operation: 'ROTATE_REFRESH_TOKEN_USER_LOOKUP'
        });
      }
    } catch (err) {
      rtUserLookupError = classifySupabaseError(err, {
        table: 'users',
        operation: 'ROTATE_REFRESH_TOKEN_USER_LOOKUP'
      });
    }
  }
  if (!user && rtUserLookupError) {
    return {
      success: false,
      error: mapSupabaseFailureToAuthError(rtUserLookupError, 'ROTATE_REFRESH_TOKEN_USER_LOOKUP')
    };
  }
  if (!user && isLocalJsonModeAllowed()) {
    user = db.users.find((u: any) => u.id === matchedRt!.userId) || null;
  }

  const rtAccStatus = String((user as any)?.accountStatus || '').trim().toLowerCase();
  if (!user || user.isDeleted || !user.active || (user as any).isArchived || (rtAccStatus && rtAccStatus !== 'active')) {
    return {
      success: false,
      error: { code: 'ACCOUNT_DISABLED', message: 'Akun Anda telah dinonaktifkan, diarsipkan, atau dihapus.' }
    };
  }

  // Authoritative Session Version Check on Refresh Token
  const authoritativeVersion = user.sessionVersion || 1;
  const rtVersionMatch = cleanRt.match(/^mora_rt_v(\d+)_/);
  const rtTokenVersion = rtVersionMatch ? parseInt(rtVersionMatch[1], 10) : undefined;

  if (rtTokenVersion !== undefined && rtTokenVersion !== authoritativeVersion) {
    matchedRt.revokedAt = new Date().toISOString();
    if (client) {
      await client.from('refresh_tokens').update({ revoked_at: matchedRt.revokedAt }).eq('id', matchedRt.id);
    }
    return {
      success: false,
      error: { code: 'REFRESH_TOKEN_REVOKED', message: 'Refresh token tidak valid karena perubahan kredensial akun.' }
    };
  }

  // 3. Issue new tokens with rotation tied to current sessionVersion
  const newAccessToken = generateSecureAccessToken(authoritativeVersion);
  const newRefreshToken = generateSecureRefreshToken(authoritativeVersion);
  const newSessionHash = hashToken(newAccessToken);
  const newRtHash = hashToken(newRefreshToken);

  const newExpiresAt = new Date(now + ACCESS_TOKEN_TTL_MS).toISOString();
  const newRtExpiresAt = new Date(now + REFRESH_TOKEN_TTL_MS).toISOString();
  const nowIso = new Date(now).toISOString();

  // Revoke old refresh token & mark replaced
  matchedRt.revokedAt = nowIso;
  matchedRt.replacedByTokenHash = newRtHash;

  const newRtRecord: StoredRefreshToken = {
    id: `rt_${now}_${crypto.randomBytes(8).toString('hex')}`,
    userId: user.id,
    sessionId: matchedRt.sessionId,
    tokenHash: newRtHash,
    expiresAt: newRtExpiresAt,
    revokedAt: null,
    replacedByTokenHash: null,
    createdAt: nowIso
  };
  LOCAL_REFRESH_TOKENS.push(newRtRecord);

  // Update Supabase PostgreSQL
  if (client) {
    try {
      const { error: revOldErr } = await client
        .from('refresh_tokens')
        .update({ revoked_at: nowIso, replaced_by_token_hash: newRtHash })
        .eq('id', matchedRt.id);
      if (revOldErr && !isLocalJsonModeAllowed()) {
        return {
          success: false,
          error: mapSupabaseFailureToAuthError(
            classifySupabaseError(revOldErr, { table: 'refresh_tokens', operation: 'ROTATE_REVOKE_OLD_TOKEN' }),
            'ROTATE_REVOKE_OLD_TOKEN',
            'SESSION_PERSIST_FAILED'
          )
        };
      }

      const { error: insNewErr } = await client.from('refresh_tokens').insert([
        {
          id: newRtRecord.id,
          user_id: user.id,
          session_id: matchedRt.sessionId,
          token_hash: newRtHash,
          expires_at: newRtExpiresAt,
          created_at: nowIso
        }
      ]);
      if (insNewErr && !isLocalJsonModeAllowed()) {
        return {
          success: false,
          error: mapSupabaseFailureToAuthError(
            classifySupabaseError(insNewErr, { table: 'refresh_tokens', operation: 'ROTATE_INSERT_NEW_TOKEN' }),
            'ROTATE_INSERT_NEW_TOKEN',
            'SESSION_PERSIST_FAILED'
          )
        };
      }

      const { error: updSessErr } = await client
        .from('auth_sessions')
        .update({
          session_id_hash: newSessionHash,
          token_hash: newSessionHash,
          expires_at: newExpiresAt,
          last_activity_at: nowIso
        })
        .eq('id', matchedRt.sessionId);
      if (updSessErr && !isLocalJsonModeAllowed()) {
        return {
          success: false,
          error: mapSupabaseFailureToAuthError(
            classifySupabaseError(updSessErr, { table: 'auth_sessions', operation: 'ROTATE_UPDATE_SESSION' }),
            'ROTATE_UPDATE_SESSION',
            'SESSION_PERSIST_FAILED'
          )
        };
      }
    } catch (err: any) {
      if (!isLocalJsonModeAllowed()) {
        return {
          success: false,
          error: mapSupabaseFailureToAuthError(err, 'ROTATE_REFRESH_TOKEN_PERSIST', 'SESSION_PERSIST_FAILED')
        };
      }
      console.warn('[CustomAuth] DB token rotation warning:', err?.message || err);
    }
  }

  // Update local session
  const localSess = LOCAL_AUTH_SESSIONS.find(s => s.id === matchedRt!.sessionId);
  if (localSess) {
    localSess.sessionIdHash = newSessionHash;
    localSess.tokenHash = newSessionHash;
    localSess.expiresAt = newExpiresAt;
    localSess.lastActivityAt = nowIso;
  }

  const safeUser = sanitizeAuthUserForClient(user);

  return {
    success: true,
    data: {
      tokens: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        tokenType: 'bearer',
        expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        expiresAt: newExpiresAt
      },
      user: safeUser
    }
  };
}

/**
 * Revokes all sessions and refresh tokens for a specified user in Supabase PostgreSQL.
 * Increments user.session_version to instantly invalidate any cached tokens.
 */
export async function revokeAllUserSessions(
  userId: string,
  _revokedByUserId?: string,
  options?: { skipVersionIncrement?: boolean }
): Promise<CustomAuthResult<boolean>> {
  if (!userId) {
    return { success: false, error: { code: 'INVALID_ID', message: 'User ID wajib diisi.' } };
  }

  const nowIso = new Date().toISOString();
  const client = getSupabaseBackendClient();

  // 1. Revoke in Supabase PostgreSQL
  if (client) {
    try {
      await client
        .from('auth_sessions')
        .update({ revoked_at: nowIso })
        .eq('user_id', userId)
        .is('revoked_at', null);

      await client
        .from('refresh_tokens')
        .update({ revoked_at: nowIso })
        .eq('user_id', userId)
        .is('revoked_at', null);

      if (!options?.skipVersionIncrement) {
        const { data: userData } = await client.from('users').select('session_version').eq('id', userId).single();
        const currentVer = typeof userData?.session_version === 'number' ? userData.session_version : 1;
        await client
          .from('users')
          .update({ session_version: currentVer + 1, updated_at: nowIso })
          .eq('id', userId);
      }
    } catch (err: any) {
      console.warn('[CustomAuth] DB revoke sessions warning:', err?.message || err);
    }
  }

  // 2. Revoke in local memory stores
  LOCAL_AUTH_SESSIONS.forEach(s => {
    if (s.userId === userId) s.revokedAt = nowIso;
  });
  LOCAL_REFRESH_TOKENS.forEach(r => {
    if (r.userId === userId) r.revokedAt = nowIso;
  });

  if (db.sessions) {
    db.sessions.forEach((s: any) => {
      if (s.userId === userId) s.status = 'revoked';
    });
  }

  if (!options?.skipVersionIncrement) {
    const localUser = db.users.find((u: any) => u.id === userId);
    if (localUser) {
      localUser.sessionVersion = (localUser.sessionVersion || 1) + 1;
      saveDatabaseToDisk();
    }
  }

  return { success: true, data: true };
}

/**
 * Issues a clean new authenticated session after the user finishes changing their password,
 * revoking all prior sessions without double-incrementing session_version.
 */
export async function createSessionForUserAfterPasswordChange(params: {
  user: ServerUser;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ tokens: AuthTokens; sessionId: string }> {
  const { user, ipAddress, userAgent } = params;
  await revokeAllUserSessions(user.id, user.id, { skipVersionIncrement: true });

  const sessionVersion = Math.max(1, user.sessionVersion || 1);
  const accessToken = generateSecureAccessToken(sessionVersion);
  const refreshToken = generateSecureRefreshToken(sessionVersion);

  const { sessionId, expiresAt } = await persistNewAuthSession({
    userId: user.id,
    accessToken,
    refreshToken,
    ipAddress,
    userAgent,
    sessionVersion
  });

  if (db.sessions) {
    const sess = db.sessions.find((s: any) => s.sessionId === sessionId);
    if (sess) {
      sess.username = user.username;
      sess.name = user.name;
      sess.role = user.role;
      sess.contractor = user.contractor;
    }
  }

  return {
    sessionId,
    tokens: {
      accessToken,
      refreshToken,
      tokenType: 'bearer',
      expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      expiresAt
    }
  };
}

/**
 * Revokes a single session by access token, refresh token, or session ID,
 * revoking both the parent auth_sessions row(s) and all child refresh_tokens rows.
 */
export async function revokeSingleSession(tokenOrSessionId: string): Promise<boolean> {
  if (!tokenOrSessionId || typeof tokenOrSessionId !== 'string') return false;
  const cleanInput = tokenOrSessionId.trim();
  if (!cleanInput) return false;

  const tokenHash = hashToken(cleanInput);
  const nowIso = new Date().toISOString();
  const client = getSupabaseBackendClient();
  const isSafeSessionId = /^[a-zA-Z0-9_-]{4,128}$/.test(cleanInput);
  const resolvedSessionIds = new Set<string>();
  if (isSafeSessionId) {
    resolvedSessionIds.add(cleanInput);
  }

  if (client) {
    try {
      // Collect correlated session IDs whether caller passed accessToken, refreshToken, or sessionId
      const [{ data: byTokenHash }, { data: bySessHash }, { data: byRtHash }] = await Promise.all([
        client.from('auth_sessions').select('id').eq('token_hash', tokenHash).limit(10),
        client.from('auth_sessions').select('id').eq('session_id_hash', tokenHash).limit(10),
        client.from('refresh_tokens').select('session_id').eq('token_hash', tokenHash).limit(10)
      ]);
      for (const row of [...(byTokenHash || []), ...(bySessHash || [])]) {
        if (row?.id) resolvedSessionIds.add(String(row.id));
      }
      for (const row of byRtHash || []) {
        if (row?.session_id) resolvedSessionIds.add(String(row.session_id));
      }

      const { error: errSessHash } = await client
        .from('auth_sessions')
        .update({ revoked_at: nowIso })
        .eq('session_id_hash', tokenHash)
        .is('revoked_at', null);

      const { error: errTokHash } = await client
        .from('auth_sessions')
        .update({ revoked_at: nowIso })
        .eq('token_hash', tokenHash)
        .is('revoked_at', null);

      const { error: errRtHash } = await client
        .from('refresh_tokens')
        .update({ revoked_at: nowIso })
        .eq('token_hash', tokenHash)
        .is('revoked_at', null);

      const sessionIdList = Array.from(resolvedSessionIds);
      let errById: any = null;
      let errRtBySess: any = null;
      if (sessionIdList.length > 0) {
        const resById = await client
          .from('auth_sessions')
          .update({ revoked_at: nowIso })
          .in('id', sessionIdList)
          .is('revoked_at', null);
        errById = resById.error;

        const resRtBySess = await client
          .from('refresh_tokens')
          .update({ revoked_at: nowIso })
          .in('session_id', sessionIdList)
          .is('revoked_at', null);
        errRtBySess = resRtBySess.error;
      }

      const anyDbErr = errSessHash || errTokHash || errRtHash || errById || errRtBySess;
      if (anyDbErr && !isLocalJsonModeAllowed()) {
        return false;
      }
    } catch {
      if (!isLocalJsonModeAllowed()) {
        return false;
      }
    }
  }

  for (const s of LOCAL_AUTH_SESSIONS) {
    if (
      s.id === cleanInput ||
      s.sessionIdHash === tokenHash ||
      s.tokenHash === tokenHash ||
      resolvedSessionIds.has(s.id)
    ) {
      resolvedSessionIds.add(s.id);
      s.revokedAt = nowIso;
    }
  }
  for (const r of LOCAL_REFRESH_TOKENS) {
    if (r.tokenHash === tokenHash || resolvedSessionIds.has(r.sessionId)) {
      if (r.sessionId) resolvedSessionIds.add(r.sessionId);
      r.revokedAt = nowIso;
    }
  }
  if (Array.isArray(db.sessions)) {
    for (const s of db.sessions as any[]) {
      if (s && (s.sessionId === cleanInput || s.token === cleanInput || resolvedSessionIds.has(s.sessionId))) {
        if (s.sessionId) resolvedSessionIds.add(s.sessionId);
        s.status = 'revoked';
        s.refreshToken = undefined;
      }
    }
  }
  // Second pass to guarantee any newly discovered sessionId revokes sibling local records
  for (const s of LOCAL_AUTH_SESSIONS) {
    if (resolvedSessionIds.has(s.id) && !s.revokedAt) s.revokedAt = nowIso;
  }
  for (const r of LOCAL_REFRESH_TOKENS) {
    if (resolvedSessionIds.has(r.sessionId) && !r.revokedAt) r.revokedAt = nowIso;
  }

  return true;
}

// ------------------------------------------------------------------------------
// CORE LOGIN ENGINE (USERNAME OR EMAIL + PASSWORD)
// ------------------------------------------------------------------------------

export async function loginWithCustomAuth(params: {
  identifier: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<CustomAuthResult<{ user: Omit<ServerUser, 'passwordHash'>; tokens: AuthTokens; sessionId: string }>> {
  const { identifier, password, ipAddress, userAgent } = params;

  const cleanIdent = (identifier || '').trim().toLowerCase();
  if (!cleanIdent || !password) {
    return {
      success: false,
      error: { code: 'INVALID_INPUT', message: 'Nama pengguna atau email dan kata sandi wajib diisi.' }
    };
  }

  // 1. Rate limiting & Temporary account lockout check
  const rateLimitCheck = await checkRateLimitAndLockout(cleanIdent, ipAddress);
  if (rateLimitCheck.isLocked) {
    await recordLoginAttempt({
      identifier: cleanIdent,
      ipAddress,
      success: false,
      reason: 'ACCOUNT_TEMPORARILY_LOCKED'
    });
    return {
      success: false,
      error: {
        code: 'ACCOUNT_LOCKED',
        message: rateLimitCheck.message || 'Terlalu banyak percobaan login gagal. Akun dikunci sementara.'
      }
    };
  }

  // 2. Authoritative User Lookup in Supabase PostgreSQL
  let user: ServerUser | null = null;
  const client = getSupabaseBackendClient();

  if (client) {
    const userRes = await findUserInSupabaseDetailed(cleanIdent);
    if (!userRes.success) {
      return {
        success: false,
        error: mapSupabaseFailureToAuthError(userRes.error, 'LOGIN_USER_LOOKUP')
      };
    }
    user = userRes.data;
  }

  if (!client && !isLocalJsonModeAllowed()) {
    return {
      success: false,
      error: mapSupabaseFailureToAuthError({ code: 'NOT_CONFIGURED' }, 'LOGIN_DB_INIT')
    };
  }

  // Fallback to local store if Supabase not configured in local development
  if (!user && isLocalJsonModeAllowed()) {
    user = db.users.find(
      (u: any) =>
        !u.isDeleted &&
        (u.username.toLowerCase() === cleanIdent ||
          u.email.toLowerCase() === cleanIdent ||
          (u.altEmail &&
            String(u.altEmail)
              .split(',')
              .map((e: string) => e.trim().toLowerCase())
              .filter(Boolean)
              .includes(cleanIdent)))
    ) || null;
  }

  // User not found in directory
  if (!user) {
    await recordLoginAttempt({
      identifier: cleanIdent,
      ipAddress,
      success: false,
      reason: 'USER_NOT_FOUND'
    });
    return {
      success: false,
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Nama pengguna atau kata sandi tidak cocok. Hubungi Superadmin untuk mendapatkan akses MoraJaws.'
      }
    };
  }

  // Check account deleted
  if (user.isDeleted) {
    await recordLoginAttempt({
      identifier: cleanIdent,
      ipAddress,
      success: false,
      reason: 'ACCOUNT_DELETED'
    });
    return {
      success: false,
      error: {
        code: 'ACCOUNT_DELETED',
        message: 'Akun Anda telah dihapus dari sistem MoraJaws. Hubungi Superadmin.'
      }
    };
  }

  // Check account active status (supports both camelCase from mapper and snake_case fallback)
  const effectiveStatus = (user as any).accountStatus || (user as any).account_status || 'active';
  if (!user.active || effectiveStatus === 'inactive' || effectiveStatus === 'locked') {
    await recordLoginAttempt({
      identifier: cleanIdent,
      ipAddress,
      success: false,
      reason: 'ACCOUNT_DISABLED'
    });
    return {
      success: false,
      error: {
        code: 'ACCOUNT_DISABLED',
        message: 'Akun Anda sedang dinonaktifkan oleh Administrator. Hubungi Superadmin untuk mendapatkan akses MoraJaws.'
      }
    };
  }

  // Check locked until timestamp
  const lockedUntilRaw = (user as any).lockedUntil || (user as any).locked_until;
  if (lockedUntilRaw && new Date(lockedUntilRaw).getTime() > Date.now()) {
    const rem = Math.ceil((new Date(lockedUntilRaw).getTime() - Date.now()) / 1000);
    return {
      success: false,
      error: {
        code: 'ACCOUNT_LOCKED',
        message: `Akun Anda sedang dikunci sementara. Silakan coba kembali dalam ${rem} detik atau hubungi Superadmin.`
      }
    };
  }

  // 3. Verify Password (bcrypt + legacy upgrade fallback)
  const passwordCheck = await verifyUserPasswordEx(password, user.passwordHash);
  if (!passwordCheck.valid) {
    await recordLoginAttempt({
      identifier: cleanIdent,
      ipAddress,
      success: false,
      reason: 'WRONG_PASSWORD'
    });

    // Increment failed login count on user record
    if (client) {
      const prevFailures = typeof (user as any).failedLoginCount === 'number'
        ? (user as any).failedLoginCount
        : ((user as any).failed_login_count || 0);
      const currentFailures = prevFailures + 1;
      const updates: any = { failed_login_count: currentFailures, updated_at: new Date().toISOString() };
      if (currentFailures >= MAX_FAILED_ATTEMPTS) {
        updates.locked_until = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
        updates.account_status = 'locked';
      }
      try {
        await client.from('users').update(updates).eq('id', user.id);
      } catch (err: any) {
        console.warn('[CustomAuth] Failed updating failed_login_count:', err?.message || err);
      }
    }

    return {
      success: false,
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Nama pengguna atau kata sandi tidak cocok. Pastikan kredensial yang Anda masukkan benar.'
      }
    };
  }

  // 4. Password valid -> Rehash if needed
  if (passwordCheck.needsRehash) {
    try {
      const newBcryptHash = await hashPasswordWithBcrypt(password);
      user.passwordHash = newBcryptHash;
      if (client) {
        await client
          .from('users')
          .update({
            password_hash: newBcryptHash,
            payload: { ...(user as any).payload, passwordHash: newBcryptHash },
            updated_at: new Date().toISOString()
          })
          .eq('id', user.id);
      }
      if (isLocalJsonModeAllowed()) {
        const lu = db.users.find((u: any) => u.id === user!.id);
        if (lu) {
          lu.passwordHash = newBcryptHash;
          saveDatabaseToDisk();
        }
      }
    } catch (rehashErr) {
      console.warn('[CustomAuth] Automatic rehash warning:', rehashErr);
    }
  }

  // 5. Generate Access Token & Refresh Token tied to current sessionVersion
  const currentVersion = user.sessionVersion || 1;
  const accessToken = generateSecureAccessToken(currentVersion);
  const refreshToken = generateSecureRefreshToken(currentVersion);

  // 6. Persist Session into Supabase PostgreSQL
  let sessionId = '';
  let expiresAt = '';
  try {
    const persisted = await persistNewAuthSession({
      userId: user.id,
      accessToken,
      refreshToken,
      ipAddress,
      userAgent,
      sessionVersion: currentVersion,
      role: user.role,
      username: user.username,
      name: user.name
    });
    sessionId = persisted.sessionId;
    expiresAt = persisted.expiresAt;
  } catch (sessErr: any) {
    const classified = (sessErr as any)?.classifiedError || classifySupabaseError(sessErr, {
      table: 'auth_sessions',
      operation: 'LOGIN_SESSION_PERSIST'
    });
    return {
      success: false,
      error: mapSupabaseFailureToAuthError(classified, 'LOGIN_SESSION_PERSIST', 'SESSION_PERSIST_FAILED')
    };
  }

  // 7. Update User login stats & reset failed login count in Supabase PostgreSQL
  const nowIso = new Date().toISOString();
  if (client) {
    try {
      await client
        .from('users')
        .update({
          last_login_at: nowIso,
          login_count: (user.loginCount || 0) + 1,
          failed_login_count: 0,
          locked_until: null,
          account_status: 'active',
          updated_at: nowIso
        })
        .eq('id', user.id);
    } catch (statErr: any) {
      console.warn('[CustomAuth] Failed updating last_login_at stats:', statErr?.message || statErr);
    }
  }

  if (isLocalJsonModeAllowed()) {
    const lu = db.users.find((u: any) => u.id === user!.id);
    if (lu) {
      lu.lastLoginAt = nowIso;
      lu.loginCount = (lu.loginCount || 0) + 1;
      saveDatabaseToDisk();
    }
  }

  // 8. Record successful login attempt
  await recordLoginAttempt({
    identifier: cleanIdent,
    ipAddress,
    success: true
  });

  // 9. Record Audit Log
  await logServerAuditAsync(
    'USER_LOGIN_SUCCESS',
    'auth',
    user.id,
    `Pengguna ${user.name} (${user.role}) berhasil login via Custom Authentication MoraJaws.`,
    user,
    { ipAddress, userAgent, level: 'informational' }
  );

  const safeUser = sanitizeAuthUserForClient(user);

  return {
    success: true,
    data: {
      user: safeUser,
      tokens: {
        accessToken,
        refreshToken,
        tokenType: 'bearer',
        expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        expiresAt
      },
      sessionId
    }
  };
}
