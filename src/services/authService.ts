import { User, UserRole } from '../types/index.ts';
import {
  createSingleFlightRefresher,
  executeWithAuthRefreshRetry,
  mergeRefreshedSessionStorage
} from '../utils/authSessionHelper.ts';
import {
  createCombinedSignal,
  createTimeoutError,
  DEFAULT_API_TIMEOUT_MS,
  parseSafeApiResponse
} from '../utils/apiClient.ts';
import { broadcastAuthTransition } from '../utils/sessionIsolation.ts';

export interface StoredAuthCredentials {
  token: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  sessionId: string | null;
  userId: string | null;
}

export function readStoredAuthCredentials(): StoredAuthCredentials {
  try {
    const sessionStr = localStorage.getItem('morajaws_auth_session');
    if (sessionStr) {
      const sess = JSON.parse(sessionStr);
      const token = sess?.accessToken || sess?.token || null;
      return {
        token: token ? String(token) : null,
        accessToken: token ? String(token) : null,
        refreshToken: sess?.refreshToken ? String(sess.refreshToken) : null,
        sessionId: sess?.sessionId ? String(sess.sessionId) : null,
        userId: sess?.userId ? String(sess.userId) : null
      };
    }
  } catch {}
  return {
    token: null,
    accessToken: null,
    refreshToken: null,
    sessionId: null,
    userId: null
  };
}

export function readCurrentAuthUserId(): string | null {
  try {
    if (localStorage.getItem('morajaws_logged_in') !== 'true') {
      return null;
    }
    const creds = readStoredAuthCredentials();
    return creds.userId;
  } catch {}
  return null;
}

export type Permission =
  | 'login'
  | 'manage_users'
  | 'create_user'
  | 'create_installer'
  | 'update_user'
  | 'toggle_user_status'
  | 'delete_user'
  | 'import_data'
  | 'manage_field_mapping'
  | 'view_all_wo'
  | 'view_contractor_wo'
  | 'view_assigned_wo'
  | 'distribute_wo'
  | 'assign_technician'
  | 'manage_leader_schedule'
  | 'edit_technical_report'
  | 'access_live_chat'
  | 'manage_contractors'
  | 'view_audit_logs'
  | 'edit_wo_data'
  | 'delete_wo_data'
  | 'delete_customer_data'
  | 'database_management'
  | 'permanent_delete'
  | 'system_health'
  | 'application_configuration'
  | 'ui_configuration'
  | 'setting_droplist'
  | 'manage_whatsapp_templates';

/**
 * Central Permission Matrix (4 Roles):
 * - Superadmin holds full system, data management, deletion, audit logs, and configuration authority.
 * - Dispatch, Leader, and Installer retain their operational permissions intact.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  super_admin: [
    'login',
    'manage_users',
    'create_user',
    'update_user',
    'toggle_user_status',
    'delete_user',
    'import_data',
    'manage_field_mapping',
    'view_all_wo',
    'view_contractor_wo',
    'view_assigned_wo',
    'distribute_wo',
    'manage_leader_schedule',
    'edit_technical_report',
    'access_live_chat',
    'manage_contractors',
    'view_audit_logs',
    'database_management',
    'delete_wo_data',
    'delete_customer_data',
    'permanent_delete',
    'edit_wo_data',
    'system_health',
    'application_configuration',
    'ui_configuration',
    'setting_droplist',
    'manage_whatsapp_templates'
  ],
  dispatch: [
    'login',
    'view_all_wo',
    'view_contractor_wo',
    'manage_leader_schedule',
    'edit_technical_report',
    'access_live_chat',
    'edit_wo_data',
    'application_configuration',
    'setting_droplist',
    'manage_whatsapp_templates'
  ],
  leader: [
    'login',
    'view_contractor_wo',
    'access_live_chat',
    'assign_technician',
    'create_installer'
  ],
  installer: [
    'login',
    'view_assigned_wo',
    'edit_technical_report',
    'access_live_chat'
  ]
};

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  super_admin: [...DEFAULT_ROLE_PERMISSIONS.super_admin],
  dispatch: [...DEFAULT_ROLE_PERMISSIONS.dispatch],
  leader: [...DEFAULT_ROLE_PERMISSIONS.leader],
  installer: [...DEFAULT_ROLE_PERMISSIONS.installer]
};

export function setDynamicRolePermissions(matrix: Record<string, string[]>) {
  if (!matrix || typeof matrix !== 'object') return;
  const roles: UserRole[] = ['super_admin', 'dispatch', 'leader', 'installer'];
  for (const r of roles) {
    if (Array.isArray(matrix[r])) {
      ROLE_PERMISSIONS[r] = Array.from(new Set(matrix[r])) as Permission[];
    }
  }
}

export function getRolePermissionsSnapshot(): Record<UserRole, Permission[]> {
  return {
    super_admin: [...ROLE_PERMISSIONS.super_admin],
    dispatch: [...ROLE_PERMISSIONS.dispatch],
    leader: [...ROLE_PERMISSIONS.leader],
    installer: [...ROLE_PERMISSIONS.installer]
  };
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  const permissions = ROLE_PERMISSIONS[role];
  return Array.isArray(permissions) ? permissions.includes(permission) : false;
}

export function canAccessVerificationDesk(
  role?: UserRole | string | null,
  permissionChecker?: (permission: Permission) => boolean,
  navMenuItem?: { visible?: boolean; roles?: string[] } | null
): boolean {
  const normRole = String(role || '').trim().toLowerCase() as UserRole;
  if (normRole !== 'super_admin' && normRole !== 'dispatch') {
    return false;
  }
  if (navMenuItem) {
    if (navMenuItem.visible === false) return false;
    if (Array.isArray(navMenuItem.roles) && navMenuItem.roles.length > 0 && !navMenuItem.roles.includes(normRole)) {
      return false;
    }
  }
  if (normRole === 'super_admin') {
    return true;
  }
  if (permissionChecker) {
    return permissionChecker('view_all_wo') && permissionChecker('edit_technical_report');
  }
  return hasPermission('dispatch', 'view_all_wo') && hasPermission('dispatch', 'edit_technical_report');
}

// SHA-256 password hash generator with salt
export async function hashPassword(password: string, salt: string = 'morajaws_secure_salt_2026'): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`${salt}:${password}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// Synchronous fallback hash for initial setup & fast verification
export function quickHash(password: string, salt: string = 'morajaws_secure_salt_2026'): string {
  let h = 0x811c9dc5;
  const str = `${salt}:${password}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ('00000000' + (h >>> 0).toString(16)).slice(-8);
}

// Default initial hashed passwords for default seed accounts
export const DEFAULT_PASSWORD_HASH = quickHash('12345678');

export interface AuthSession {
  token: string;
  user: User;
  issuedAt: string;
  expiresAt: string;
}

export function createSession(user: User): AuthSession {
  const now = new Date();
  const expires = new Date(now.getTime() + 8 * 60 * 60 * 1000); // 8 hours
  const token = `mora_${user.id}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  return {
    token,
    user,
    issuedAt: now.toISOString(),
    expiresAt: expires.toISOString()
  };
}

export function getRoleDisplayName(role: UserRole): string {
  switch (role) {
    case 'super_admin':
      return 'Superadmin';
    case 'dispatch':
      return 'Dispatch';
    case 'leader':
      return 'Leader';
    case 'installer':
      return 'Installer';
    default:
      return role;
  }
}

/**
 * Returns authenticated HTTP headers including Authorization: Bearer <sessionToken>
 * sourced from official stored session in localStorage.
 * Custom spoofable headers (x-user-id, x-user-role, x-username) are strictly omitted.
 */
export function hasActiveClientSession(): boolean {
  try {
    if (localStorage.getItem('morajaws_logged_in') === 'true') {
      return true;
    }
    const sessionStr = localStorage.getItem('morajaws_auth_session');
    if (sessionStr) {
      const sess = JSON.parse(sessionStr);
      if (sess?.token || sess?.userId) return true;
    }
  } catch {}
  return false;
}

export function getClientSessionIdentityKey(): string {
  try {
    const sessionStr = localStorage.getItem('morajaws_auth_session');
    if (sessionStr) {
      const sess = JSON.parse(sessionStr);
      if (sess?.token) return `Bearer ${sess.token}`;
      if (sess?.sessionId) return `cookie:${sess.sessionId}`;
      if (sess?.userId) return `cookie_user:${sess.userId}`;
    }
    if (localStorage.getItem('morajaws_logged_in') === 'true') {
      return 'cookie:active';
    }
  } catch {}
  return '';
}

async function authFetch(url: string, init: RequestInit = {}, timeoutMs: number = DEFAULT_API_TIMEOUT_MS): Promise<Response> {
  const combined = createCombinedSignal(init.signal, timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      credentials: init.credentials || 'include',
      signal: combined.signal
    });
  } catch (err: any) {
    if (combined.didTimeout()) {
      throw createTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    combined.cleanup();
  }
}

async function readAuthJsonResponse(res: Response, endpoint: string): Promise<any> {
  const parsed = await parseSafeApiResponse<any>(res, endpoint);
  if (parsed.data && typeof parsed.data === 'object') {
    return parsed.data;
  }
  return parsed.ok
    ? {}
    : {
        success: false,
        code: parsed.code,
        error: parsed.error || `Permintaan gagal (HTTP ${res.status})`
      };
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  try {
    const sessionStr = localStorage.getItem('morajaws_auth_session');
    if (sessionStr) {
      const sess = JSON.parse(sessionStr);
      if (sess?.token) {
        headers['Authorization'] = `Bearer ${sess.token}`;
      }
    }
  } catch (err) {
    console.warn('[authService] Failed to read auth session headers:', err);
  }
  return headers;
}

/**
 * Official MoraJaws Custom Authentication client methods communicating through Express backend
 */
export async function loginWithMoraJaws(identifier: string, password: string) {
  const res = await authFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: identifier.trim(), password })
  });
  const data = await readAuthJsonResponse(res, '/api/auth/login');
  return { ok: res.ok, status: res.status, data };
}

// Backwards-compatible alias
export const loginWithSupabase = loginWithMoraJaws;

export function clearClientAuthSessionAndNotify(reason?: { code?: string; message?: string }) {
  let hadSession = false;
  try {
    hadSession =
      localStorage.getItem('morajaws_logged_in') === 'true' ||
      Boolean(localStorage.getItem('morajaws_auth_session'));
    localStorage.setItem('morajaws_logged_in', 'false');
    localStorage.removeItem('morajaws_auth_session');
  } catch {}
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('morajaws:auth-changed'));
      if (hadSession) {
        window.dispatchEvent(
          new CustomEvent('morajaws:session-expired', {
            detail: {
              code: reason?.code || 'TOKEN_EXPIRED',
              message: reason?.message || 'Sesi login telah kedaluwarsa. Silakan login kembali.'
            }
          })
        );
      }
    } catch {}
  }
}

export async function refreshMoraJawsSession(refreshToken?: string) {
  let effectiveRefreshToken = refreshToken;
  if (!effectiveRefreshToken) {
    try {
      const sessionStr = localStorage.getItem('morajaws_auth_session');
      if (sessionStr) {
        const sess = JSON.parse(sessionStr);
        effectiveRefreshToken = sess?.refreshToken || undefined;
      }
    } catch {}
  }
  const res = await authFetch('/api/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(effectiveRefreshToken ? { refreshToken: effectiveRefreshToken } : {})
  }, 15_000);
  const data = await readAuthJsonResponse(res, '/api/auth/refresh');
  return { ok: res.ok, status: res.status, data };
}

// Backwards-compatible alias
export const refreshSupabaseSession = refreshMoraJawsSession;

export const tryRefreshMoraJawsSession = createSingleFlightRefresher(async (): Promise<boolean> => {
  if (!hasActiveClientSession()) {
    return false;
  }
  const capturedCreds = readStoredAuthCredentials();
  try {
    const { ok, status, data } = await refreshMoraJawsSession(capturedCreds.refreshToken || undefined);
    // Abort persisting refreshed token if session logged out or switched user while refresh was in-flight
    if (!hasActiveClientSession()) {
      return false;
    }
    const currentUid = readCurrentAuthUserId();
    if (capturedCreds.userId && currentUid && currentUid !== capturedCreds.userId) {
      return false;
    }
    if (ok && data?.success) {
      try {
        const existingRaw = localStorage.getItem('morajaws_auth_session');
        const nextRaw = mergeRefreshedSessionStorage(existingRaw, data);
        if (nextRaw) {
          localStorage.setItem('morajaws_auth_session', nextRaw);
        }
        localStorage.setItem('morajaws_logged_in', 'true');
      } catch {}
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new CustomEvent('morajaws:token-refreshed'));
        } catch {}
      }
      return true;
    }

    // Clear stale client session when server explicitly rejects refresh (400/401/403)
    if (status === 400 || status === 401 || status === 403) {
      clearClientAuthSessionAndNotify({
        code: data?.code || 'TOKEN_EXPIRED',
        message: data?.error || 'Sesi login telah kedaluwarsa. Silakan login kembali.'
      });
    }
    return false;
  } catch {
    return false;
  }
});

/**
 * Wrapper around fetch that attaches credentials + fresh Authorization headers,
 * enforces timeout even when caller supplies AbortSignal,
 * automatically refreshes an expired access token once (single-flight across parallel requests),
 * and clears stale client session state cleanly if refresh fails.
 */
export async function authenticatedFetch(
  url: string,
  init: RequestInit = {},
  options?: { timeoutMs?: number }
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? 0;

  const performSingleAttempt = async (): Promise<Response> => {
    const baseHeaders = getAuthHeaders();
    const extraHeaders = (init.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers))
      ? (init.headers as Record<string, string>)
      : {};
    const mergedHeaders: Record<string, string> = {
      ...baseHeaders,
      ...extraHeaders
    };
    // Ensure fresh Authorization Bearer token overrides any stale caller-captured Authorization header
    if (baseHeaders['Authorization']) {
      mergedHeaders['Authorization'] = baseHeaders['Authorization'];
    }

    return await authFetch(
      url,
      {
        ...init,
        headers: mergedHeaders
      },
      timeoutMs > 0 ? timeoutMs : 0
    );
  };

  const { response } = await executeWithAuthRefreshRetry({
    performRequest: performSingleAttempt,
    hasActiveSession: hasActiveClientSession,
    refreshSessionOnce: tryRefreshMoraJawsSession,
    readResponsePayload: async (res) => res.clone().json().catch(() => null),
    onSessionExpired: (status, payload) => {
      if (status === 401) {
        clearClientAuthSessionAndNotify({
          code: payload?.code || 'TOKEN_EXPIRED',
          message: payload?.error || 'Sesi login telah kedaluwarsa. Silakan login kembali.'
        });
      }
    }
  });

  return response;
}

export async function logoutMoraJaws(capturedCredentials?: Partial<StoredAuthCredentials> | null) {
  const creds = capturedCredentials || readStoredAuthCredentials();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  const explicitToken = creds?.accessToken || creds?.token;
  if (explicitToken) {
    headers['Authorization'] = `Bearer ${explicitToken}`;
  }
  const bodyPayload: Record<string, string> = {};
  if (creds?.refreshToken) bodyPayload.refreshToken = creds.refreshToken;
  if (creds?.sessionId) bodyPayload.sessionId = creds.sessionId;

  const res = await authFetch(
    '/api/auth/logout',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload)
    },
    10_000
  );
  const data = await readAuthJsonResponse(res, '/api/auth/logout');
  broadcastAuthTransition({
    type: 'logout',
    userId: creds?.userId || null,
    sessionId: creds?.sessionId || null
  });
  return { ok: res.ok, status: res.status, data };
}

// Backwards-compatible alias
export const logoutSupabase = logoutMoraJaws;

/**
 * Superadmin-exclusive User Management API calls
 */
export async function adminCreateUser(userData: {
  name: string;
  username: string;
  email: string;
  altEmail?: string;
  phone?: string;
  role: UserRole;
  contractor?: string;
  contractorId?: string;
  area?: string;
  password: string;
}) {
  const res = await authenticatedFetch('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(userData)
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, '/api/admin/users');
  return { ok: res.ok, status: res.status, data };
}

export async function adminResetPassword(targetUserId: string, newPassword: string, confirmPassword: string) {
  const res = await authenticatedFetch('/api/auth/admin/reset-password', {
    method: 'POST',
    body: JSON.stringify({ targetUserId, newPassword, confirmPassword })
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, '/api/auth/admin/reset-password');
  return { ok: res.ok, status: res.status, data };
}

export async function adminUpdateUserStatus(targetUserId: string, status: 'active' | 'inactive' | 'locked' | 'unlocked', reason?: string) {
  const res = await authenticatedFetch(`/api/admin/users/${encodeURIComponent(targetUserId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, reason })
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, `/api/admin/users/${targetUserId}/status`);
  return { ok: res.ok, status: res.status, data };
}

export async function adminRevokeSessions(targetUserId: string) {
  const res = await authenticatedFetch(`/api/admin/users/${encodeURIComponent(targetUserId)}/revoke-sessions`, {
    method: 'POST'
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, `/api/admin/users/${targetUserId}/revoke-sessions`);
  return { ok: res.ok, status: res.status, data };
}

export async function adminUpdateUser(targetUserId: string, userData: Partial<User>) {
  const res = await authenticatedFetch(`/api/admin/users/${encodeURIComponent(targetUserId)}`, {
    method: 'PUT',
    body: JSON.stringify(userData)
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, `/api/admin/users/${targetUserId}`);
  return { ok: res.ok, status: res.status, data };
}

export async function changePasswordWithRotation(payload: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}) {
  const res = await authenticatedFetch('/api/auth/change-password', {
    method: 'POST',
    credentials: 'include',
    body: JSON.stringify(payload)
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, '/api/auth/change-password');
  return { ok: res.ok, status: res.status, data };
}

export async function resetPasswordWithToken(payload: {
  identifier: string;
  token: string;
  newPassword: string;
  confirmPassword: string;
}) {
  const res = await authFetch('/api/auth/reset-password-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await readAuthJsonResponse(res, '/api/auth/reset-password-token');
  return { ok: res.ok, status: res.status, data };
}

export async function adminIssueSingleUseResetToken(targetUserId: string, ttlHours: number = 24) {
  const res = await authenticatedFetch(`/api/admin/users/${encodeURIComponent(targetUserId)}/issue-reset-token`, {
    method: 'POST',
    body: JSON.stringify({ ttlHours })
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, `/api/admin/users/${targetUserId}/issue-reset-token`);
  return { ok: res.ok, status: res.status, data };
}

/**
 * Management Installer API calls (Leader registers within contractor/area scope; Superadmin & scoped Leader update)
 */
export async function getInstallersList() {
  const res = await authenticatedFetch('/api/installers', {
    method: 'GET'
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, '/api/installers');
  return { ok: res.ok, status: res.status, data };
}

export async function leaderCreateInstaller(installerData: {
  name: string;
  username: string;
  phone: string;
  email?: string;
  area?: string;
  contractor?: string;
  contractorId?: string;
  active?: boolean;
  password?: string;
}) {
  const res = await authenticatedFetch('/api/installers', {
    method: 'POST',
    body: JSON.stringify(installerData)
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, '/api/installers');
  return { ok: res.ok, status: res.status, data };
}

export async function updateInstallerAccount(installerId: string, installerData: Partial<User>) {
  const res = await authenticatedFetch(`/api/installers/${encodeURIComponent(installerId)}`, {
    method: 'PATCH',
    body: JSON.stringify(installerData)
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, `/api/installers/${installerId}`);
  return { ok: res.ok, status: res.status, data };
}

export type MassResetMode = 'force_change_with_token' | 'rotate_credential_and_force';
export type MassResetJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'completed_with_errors'
  | 'cancelled'
  | 'rolled_back';
export type MassResetItemStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'rolled_back';

export interface MassResetJobItem {
  id: string;
  jobId: string;
  userId: string;
  username: string;
  userName: string;
  userRole: string;
  status: MassResetItemStatus;
  mustChangePassword: boolean;
  sessionsRevoked: boolean;
  resetTokenExpiresAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  processedAt: string | null;
}

export interface MassResetJob {
  id: string;
  idempotencyKey: string | null;
  createdById: string;
  createdByName: string;
  createdByRole: string;
  resetMode: MassResetMode;
  targetScope: 'all_active' | 'by_role' | 'selected_users';
  roleFilter: string | null;
  excludeSelf: boolean;
  invalidateSessions: boolean;
  tokenTtlHours: number;
  batchSize: number;
  reason: string | null;
  status: MassResetJobStatus;
  cancelRequested: boolean;
  totalTargets: number;
  pendingCount: number;
  processingCount: number;
  completedCount: number;
  failedCount: number;
  mustChangePasswordCount: number;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  rolledBackAt: string | null;
  createdAt: string;
  updatedAt: string;
  items?: MassResetJobItem[];
}

export async function adminCreateMassResetJob(payload: {
  resetMode: MassResetMode;
  targetScope: 'all_active' | 'by_role' | 'selected_users';
  roleFilter?: string;
  userIds?: string[];
  excludeSelf?: boolean;
  invalidateSessions?: boolean;
  tokenTtlHours?: number;
  batchSize?: number;
  idempotencyKey?: string;
  reason?: string;
}) {
  const res = await authenticatedFetch('/api/admin/password-reset/jobs', {
    method: 'POST',
    body: JSON.stringify(payload)
  }, { timeoutMs: 25_000 });
  const data = await readAuthJsonResponse(res, '/api/admin/password-reset/jobs');
  return { ok: res.ok, status: res.status, data };
}

export async function adminListMassResetJobs() {
  const res = await authenticatedFetch('/api/admin/password-reset/jobs', {}, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, '/api/admin/password-reset/jobs');
  return { ok: res.ok, status: res.status, data };
}

export async function adminGetMassResetJob(jobId: string) {
  const res = await authenticatedFetch(`/api/admin/password-reset/jobs/${encodeURIComponent(jobId)}`, {}, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, `/api/admin/password-reset/jobs/${jobId}`);
  return { ok: res.ok, status: res.status, data };
}

export async function adminRetryMassResetJob(jobId: string) {
  const res = await authenticatedFetch(`/api/admin/password-reset/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST'
  }, { timeoutMs: 25_000 });
  const data = await readAuthJsonResponse(res, `/api/admin/password-reset/jobs/${jobId}/retry`);
  return { ok: res.ok, status: res.status, data };
}

export async function adminCancelMassResetJob(jobId: string) {
  const res = await authenticatedFetch(`/api/admin/password-reset/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST'
  }, { timeoutMs: DEFAULT_API_TIMEOUT_MS });
  const data = await readAuthJsonResponse(res, `/api/admin/password-reset/jobs/${jobId}/cancel`);
  return { ok: res.ok, status: res.status, data };
}

export async function adminRollbackMassResetJob(jobId: string) {
  const res = await authenticatedFetch(`/api/admin/password-reset/jobs/${encodeURIComponent(jobId)}/rollback`, {
    method: 'POST'
  }, { timeoutMs: 25_000 });
  const data = await readAuthJsonResponse(res, `/api/admin/password-reset/jobs/${jobId}/rollback`);
  return { ok: res.ok, status: res.status, data };
}

export async function adminDownloadMassResetReport(jobId: string, format: 'json' | 'csv' = 'csv') {
  const res = await authenticatedFetch(`/api/admin/password-reset/jobs/${encodeURIComponent(jobId)}/report?format=${format}`, {}, { timeoutMs: 25_000 });
  if (!res.ok) {
    const err = await readAuthJsonResponse(res, `/api/admin/password-reset/jobs/${jobId}/report`);
    throw new Error(err?.error || 'Gagal mengunduh laporan reset sandi.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `morajaws-password-reset-${jobId}.${format}`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}




