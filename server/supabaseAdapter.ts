import crypto from 'crypto';
import { getSupabaseBackendClient, getSupabaseClientConfigDiagnostic } from './supabaseClient.ts';
import type { ServerUser } from '../server.ts';
import {
  doesAreaScopeMatch,
  doesContractorScopeMatch,
  formatScopeLabel,
  isAreaMatch,
  mapSupabaseMessageToModel
} from './appFlowHelpers.ts';
import {
  dedupeTicketsByCanonicalIdCanonical,
  dedupeTicketsWithDiagnosticsCanonical
} from '../shared/woKpiEngine.ts';
import {
  attachClassificationMetadata,
  classifyWorkOrderServer,
  getJakartaDateStringServer,
  type WoClassification
} from './woClassificationService.ts';
import {
  canonicalCustomerKey,
  computeNonDestructiveCustomerMerge,
  extractWhitelistPayloadFromObject
} from '../src/services/importWhitelistCore.ts';
import {
  getJakartaDateWib,
  getLeaveRolePolicyForRole,
  getUserActiveLeaveForDate
} from './staffLeaveService.ts';

// ==============================================================================
// MORAJAWS SUPABASE DATA ACCESS LAYER & HARDENED ADAPTER
// Bridges camelCase client/in-memory records to snake_case PostgreSQL tables.
// Strictly adheres to migrations/001_core_morajaws_schema.sql.
// ==============================================================================

export const PROTECTED_PRODUCTION_WO_IDS = new Set<string>([
  'wo_1793825457141_u4bnht',
  'wo_imp_1793825458959_4i4f1h',
  'wo_imp_1793825458959_262dei'
]);

export type SupabaseErrorCategory =
  | 'not_configured'
  | 'starting_up'
  | 'timeout'
  | 'network'
  | 'schema'
  | 'auth_key'
  | 'permission'
  | 'validation'
  | 'duplicate'
  | 'not_found'
  | 'internal';

export interface SupabaseOpError {
  code: string;
  message: string;
  details?: any;
  hint?: string;
  httpStatus?: number;
  table?: string;
  operation?: string;
  category?: SupabaseErrorCategory;
  correlationId?: string;
  timestamp?: string;
  isConnectionError?: boolean;
  isStartingUp?: boolean;
  isTimeout?: boolean;
  isSchemaError?: boolean;
  isDuplicate?: boolean;
  isNotFound?: boolean;
  isUnavailable?: boolean;
  isPermissionError?: boolean;
  isValidationError?: boolean;
}

export interface SupabaseOpResult<T = any> {
  success: boolean;
  data?: T;
  record?: any;
  updatedAt?: string;
  error?: SupabaseOpError;
}

export interface BulkImportResult {
  totalSubmitted: number;
  imported: number;
  skippedDuplicates: number;
  invalidCount: number;
  failedCount: number;
  partialSuccess?: boolean;
  importedWoNumbers: string[];
  failedWoNumbers: string[];
  duplicateInFileWoNumbers: string[];
  duplicateExistingWoNumbers: string[];
  invalidRows: Array<{ index: number; reason: string; rawWo?: string }>;
  failedErrors: string[];
}

export interface DateValidationResult {
  valid: boolean;
  dateStr: string | null;
  isExplicitClear: boolean;
  error?: string;
}

/**
 * Classifies Supabase / PostgREST errors into structured, distinguishable categories.
 * Differentiates startup/recovery (57P03 / COMING_UP), timeouts, network failures,
 * missing schema, auth key / permission / RLS, validation, duplicate conflicts, and not found.
 */
export function classifySupabaseError(
  error: any,
  context?: { table?: string; operation?: string; correlationId?: string }
): SupabaseOpError {
  const rawCode = String(error?.code || error?.cause?.code || '').trim();
  const code = rawCode.toUpperCase();
  const rawMsg = String(error?.message || error?.cause?.message || '').trim();
  const msg = rawMsg.toLowerCase();
  const rawName = String(error?.name || '').toLowerCase();
  const upstreamStatus = Number(error?.status || error?.statusCode || 0);
  const correlationId = context?.correlationId || `sb_${crypto.randomBytes(6).toString('hex')}`;
  const timestamp = new Date().toISOString();

  const isStartingUp =
    code === '57P03' ||
    code === '57P01' ||
    code === '53300' ||
    code === 'PGRST000' ||
    code === 'PGRST001' ||
    code === 'PGRST002' ||
    code === 'PGRST003' ||
    upstreamStatus === 502 ||
    upstreamStatus === 503 ||
    upstreamStatus === 504 ||
    msg.includes('starting up') ||
    msg.includes('shutting down') ||
    msg.includes('coming_up') ||
    msg.includes('service unavailable') ||
    msg.includes('bad gateway') ||
    msg.includes('gateway timeout') ||
    msg.includes('project is paused') ||
    msg.includes('could not connect') ||
    msg.includes('connection terminated');

  const isTimeout =
    rawName === 'timeouterror' ||
    rawName === 'aborterror' ||
    code === 'ETIMEDOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    code === 'REQUEST_TIMEOUT' ||
    msg.includes('etimedout') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('melebihi batas waktu');

  const isSchemaError =
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist') ||
    msg.includes('relation');

  const isAuthKeyError =
    code === 'PGRST301' ||
    code === '28P01' ||
    code === '28000' ||
    msg.includes('invalid api key') ||
    msg.includes('apikey') ||
    (msg.includes('jwt') && (msg.includes('expired') || msg.includes('invalid') || msg.includes('malformed')));

  const isPermissionError =
    isAuthKeyError ||
    code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security') ||
    msg.includes('insufficient privilege');

  const isValidationError =
    code === '22P02' ||
    code === '23502' ||
    code === '23514' ||
    code === '22001' ||
    code === 'PGRST102' ||
    msg.includes('invalid input syntax') ||
    msg.includes('violates not-null constraint') ||
    msg.includes('violates check constraint');

  const isDuplicate =
    code === '23505' ||
    msg.includes('duplicate key') ||
    msg.includes('unique constraint') ||
    msg.includes('already exists');

  const isNotFound =
    code === 'PGRST116' ||
    msg.includes('no rows') ||
    msg.includes('not found');

  const isNetworkTransport =
    isStartingUp ||
    isTimeout ||
    code.startsWith('08') ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    msg.includes('fetch failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('enotfound') ||
    msg.includes('eai_again') ||
    msg.includes('econnrefused') ||
    msg.includes('econnreset') ||
    msg.includes('network');

  const isConnectionError = isNetworkTransport;
  const isNotConfigured = code === 'NOT_CONFIGURED';
  const isUnavailable = isConnectionError || isSchemaError || isNotConfigured || isAuthKeyError;

  let category: SupabaseErrorCategory = 'internal';
  if (isNotConfigured) category = 'not_configured';
  else if (isStartingUp) category = 'starting_up';
  else if (isTimeout) category = 'timeout';
  else if (isNetworkTransport) category = 'network';
  else if (isSchemaError) category = 'schema';
  else if (isAuthKeyError) category = 'auth_key';
  else if (isPermissionError) category = 'permission';
  else if (isDuplicate) category = 'duplicate';
  else if (isValidationError) category = 'validation';
  else if (isNotFound) category = 'not_found';

  let httpStatus = 500;
  if (isUnavailable) {
    httpStatus = 503;
  } else if (isPermissionError) {
    httpStatus = 403;
  } else if (isDuplicate) {
    httpStatus = 409;
  } else if (isValidationError) {
    httpStatus = 400;
  } else if (isNotFound) {
    httpStatus = 404;
  } else if (upstreamStatus >= 400 && upstreamStatus < 600) {
    httpStatus = upstreamStatus;
  }

  return {
    code: rawCode || (upstreamStatus ? `HTTP_${upstreamStatus}` : isTimeout ? 'ETIMEDOUT' : 'DB_ERROR'),
    message: rawMsg || (upstreamStatus ? `Database gateway error (HTTP ${upstreamStatus})` : 'Database operation failed'),
    details: error?.details || undefined,
    hint: error?.hint || undefined,
    httpStatus,
    table: context?.table,
    operation: context?.operation,
    category,
    correlationId,
    timestamp,
    isConnectionError,
    isStartingUp,
    isTimeout,
    isSchemaError,
    isDuplicate,
    isNotFound,
    isUnavailable,
    isPermissionError,
    isValidationError
  };
}

/**
 * Real calendar date validator.
 * Validates days per month, leap years, and rejects invalid dates like February 30 or 31.
 */
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1970 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  const daysInMonth = [0, 31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  return day <= daysInMonth[month];
}

/**
 * Formats a valid date-only string (YYYY-MM-DD) or returns null.
 * Strictly:
 * - Validates against the real calendar (rejects February 31, April 31, etc.)
 * - Retains ISO YYYY-MM-DD
 * - Supports Indonesian format DD/MM/YYYY and DD-MM-YYYY
 * - Supports Excel serial dates without UTC/Asia-Jakarta day-shifting
 * - Never returns today's date if input is empty or invalid
 */
export function toDateOnlyString(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    const dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return dtf.format(val);
  }
  const str = String(val).trim();
  if (!str || str === '-' || str === 'null' || str === 'undefined') return null;

  // 1. ISO format (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss)
  const isoMatch = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null; // Reject impossible calendar dates like 2026-02-31
  }

  // 2. Delimited format (DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY)
  const delMatch = str.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (delMatch) {
    const first = parseInt(delMatch[1], 10);
    const second = parseInt(delMatch[2], 10);
    const y = parseInt(delMatch[3], 10);
    let d = first;
    let m = second;
    if (second > 12 && first <= 12) {
      m = first;
      d = second;
    }
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  // 3. Excel serial date (e.g. 46325)
  const num = Number(str);
  if (!isNaN(num) && num >= 30000 && num <= 75000) {
    try {
      const serialInt = Math.floor(num);
      // Epoch conversion: 25569 = days between 1899-12-30 and 1970-01-01
      const utcMs = (serialInt - 25569) * 86400000;
      const dt = new Date(utcMs);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      if (isValidCalendarDate(y, m, d)) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    } catch {}
  }

  return null;
}

/**
 * Validates date input specifically for update operations.
 * - If date is explicitly null or empty string, recognizes intent to clear.
 * - If date is provided but format/calendar is invalid, flags as validation error.
 * - Does NOT silently convert invalid input to null or wipe out existing date.
 */
export function parseAndValidateDateForUpdate(val: unknown, fieldName: string): DateValidationResult {
  if (val === null || val === '') {
    return { valid: true, dateStr: null, isExplicitClear: true };
  }
  if (val === undefined) {
    return { valid: true, dateStr: null, isExplicitClear: false };
  }

  const str = String(val).trim();
  if (str === '-' || str === 'null' || str === 'undefined') {
    return { valid: true, dateStr: null, isExplicitClear: true };
  }

  const parsed = toDateOnlyString(str);
  if (!parsed) {
    return {
      valid: false,
      dateStr: null,
      isExplicitClear: false,
      error: `Format tanggal "${str}" pada field "${fieldName}" tidak valid atau tidak sesuai kalender sebenarnya (contoh valid: YYYY-MM-DD atau DD/MM/YYYY).`
    };
  }

  return { valid: true, dateStr: parsed, isExplicitClear: false };
}

/**
 * Normalizes WO Number for canonical deduplication.
 * Strips outer whitespace, converts to uppercase, removes internal spaces.
 */
export function normalizeWoNumber(rawWo?: unknown): string {
  if (rawWo === null || rawWo === undefined) return '';
  if (typeof rawWo !== 'string' && typeof rawWo !== 'number') return '';
  return String(rawWo).trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Lowercased canonical WO key for case-insensitive and space-free deduplication.
 */
export function canonicalWoKey(rawWo?: unknown): string {
  if (rawWo === null || rawWo === undefined) return '';
  if (typeof rawWo !== 'string' && typeof rawWo !== 'number') return '';
  return String(rawWo).trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeString(value: unknown, fieldName = 'input'): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid string input for ${fieldName}`);
  }
  return value.replace(/\s+/g, ' ').trim();
}

function optionalNormalizedString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed || undefined;
}

/**
 * Escapes PostgREST ILIKE pattern metacharacters so identifiers are matched
 * exactly rather than treating user-supplied '%' or '_' as wildcards.
 */
function escapePostgrestLikeValue(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Invalid string input for escapePostgrestLikeValue');
  }
  return value.replace(/[\\%_]/g, '\\$&');
}

// ------------------------------------------------------------------------------
// USER OBJECT MAPPINGS
// ------------------------------------------------------------------------------

/**
 * Converts camelCase User object to snake_case PostgreSQL row for public.users table.
 * SECURITY:
 * - Never uses fixed default password '28232849'.
 * - Never auto-generates passwords when passwordHash is empty.
 * - Stores staff password hash securely inside password_hash / payload.passwordHash.
 * - MoraJaws Custom Authentication (verified via Supabase PostgreSQL + bcrypt) is the sole authority.
 */
export function userToPostgresRow(user: ServerUser): Record<string, any> {
  const existingPayload = (user as any).payload && typeof (user as any).payload === 'object'
    ? (user as any).payload
    : {};

  const sessionVer = typeof user.sessionVersion === 'number' ? user.sessionVersion : 1;
  const passwordHash = user.passwordHash || existingPayload.passwordHash || null;
  const accountStatus = (user as any).accountStatus || (user as any).account_status || (user.active !== false ? 'active' : 'inactive');
  const failedLoginCount = typeof (user as any).failedLoginCount === 'number'
    ? (user as any).failedLoginCount
    : (typeof (user as any).failed_login_count === 'number' ? (user as any).failed_login_count : 0);
  const lockedUntil = (user as any).lockedUntil || (user as any).locked_until || null;
  const passwordChangedAt = (user as any).passwordChangedAt || (user as any).password_changed_at || null;

  const resetTokenHash = (user as any).resetTokenHash ?? existingPayload.resetTokenHash ?? null;
  const resetTokenExpiresAt = (user as any).resetTokenExpiresAt ?? existingPayload.resetTokenExpiresAt ?? null;
  const resetTokenIssuedAt = (user as any).resetTokenIssuedAt ?? existingPayload.resetTokenIssuedAt ?? null;
  const resetTokenUsedAt = (user as any).resetTokenUsedAt ?? existingPayload.resetTokenUsedAt ?? null;
  const passwordHistoryHashes = Array.isArray((user as any).passwordHistoryHashes)
    ? (user as any).passwordHistoryHashes
    : (Array.isArray(existingPayload.passwordHistoryHashes) ? existingPayload.passwordHistoryHashes : []);

  const rawLeaveGroup = (user as any).leaveGroup ?? existingPayload.leaveGroup;
  const parsedLeaveGroup = [1, 2, 3, 4].includes(Number(rawLeaveGroup)) && Number(rawLeaveGroup) >= 1 && Number(rawLeaveGroup) <= 4
    ? (Number(rawLeaveGroup) as 1 | 2 | 3 | 4)
    : null;

  const payload = {
    ...existingPayload,
    passwordHash,
    sessionVersion: sessionVer,
    authUserId: user.authUserId || existingPayload.authUserId || null,
    accountStatus,
    resetTokenHash,
    resetTokenExpiresAt,
    resetTokenIssuedAt,
    resetTokenUsedAt,
    passwordHistoryHashes,
    leaveGroup: parsedLeaveGroup
  };

  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email || null,
    alt_email: user.altEmail || null,
    phone: user.phone || null,
    role: user.role,
    role_id: (user as any).roleId || null,
    contractor_id: user.contractorId || null,
    contractor: user.contractor || null,
    area: user.area || null,
    cluster_name: (user as any).clusterName || null,
    active: user.active !== false && accountStatus !== 'inactive' && accountStatus !== 'locked',
    must_change_password: Boolean(user.mustChangePassword),
    permissions: Array.isArray(user.permissions) ? user.permissions : [],
    last_login_at: user.lastLoginAt || null,
    login_count: typeof user.loginCount === 'number' ? user.loginCount : 0,
    is_archived: Boolean((user as any).isArchived),
    archived_at: (user as any).archivedAt || null,
    archived_by: (user as any).archivedBy || null,
    is_deleted: Boolean(user.isDeleted),
    deleted_at: user.deletedAt || null,
    deleted_by: user.deletedBy || null,
    deletion_reason: user.deletionReason || null,
    password_hash: passwordHash,
    session_version: sessionVer,
    account_status: accountStatus,
    failed_login_count: failedLoginCount,
    locked_until: lockedUntil,
    password_changed_at: passwordChangedAt,
    payload,
    created_at: user.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

/**
 * Converts snake_case PostgreSQL user row from public.users to application ServerUser object.
 * SECURITY: Prioritizes authoritative session_version and custom auth status from PostgreSQL columns.
 */
export function postgresRowToUser(row: any): ServerUser {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const passwordHash = row.password_hash || payload.passwordHash || '';
  const sessionVersion = typeof row.session_version === 'number'
    ? row.session_version
    : (typeof payload.sessionVersion === 'number' ? payload.sessionVersion : 1);
  const authUserId = row.auth_user_id || payload.authUserId || payload.auth_user_id || undefined;
  const accountStatus = row.account_status || payload.accountStatus || 'active';
  const failedLoginCount = typeof row.failed_login_count === 'number' ? row.failed_login_count : 0;
  const lockedUntil = row.locked_until || payload.lockedUntil || undefined;
  const passwordChangedAt = row.password_changed_at || payload.passwordChangedAt || undefined;

  return {
    id: row.id,
    authUserId,
    name: row.name,
    username: row.username,
    email: row.email || '',
    altEmail: row.alt_email || payload.altEmail || payload.alt_email || undefined,
    phone: row.phone || undefined,
    role: row.role,
    contractor: row.contractor || undefined,
    contractorId: row.contractor_id || undefined,
    area: row.area || undefined,
    active: row.active !== false && accountStatus !== 'inactive' && accountStatus !== 'locked',
    passwordHash,
    permissions: Array.isArray(row.permissions) ? row.permissions : [],
    lastLoginAt: row.last_login_at || undefined,
    loginCount: typeof row.login_count === 'number' ? row.login_count : 0,
    mustChangePassword: Boolean(row.must_change_password),
    sessionVersion,
    isDeleted: Boolean(row.is_deleted),
    isArchived: Boolean(row.is_archived),
    deletedAt: row.deleted_at || undefined,
    deletedBy: row.deleted_by || undefined,
    deletionReason: row.deletion_reason || undefined,
    createdAt: row.created_at || new Date().toISOString(),
    accountStatus,
    failedLoginCount,
    lockedUntil,
    passwordChangedAt,
    resetTokenHash: row.reset_token_hash ?? payload.resetTokenHash ?? undefined,
    resetTokenExpiresAt: row.reset_token_expires_at ?? payload.resetTokenExpiresAt ?? undefined,
    resetTokenIssuedAt: row.reset_token_issued_at ?? payload.resetTokenIssuedAt ?? undefined,
    resetTokenUsedAt: row.reset_token_used_at ?? payload.resetTokenUsedAt ?? undefined,
    passwordHistoryHashes: Array.isArray(row.password_history_hashes)
      ? row.password_history_hashes
      : (Array.isArray(payload.passwordHistoryHashes) ? payload.passwordHistoryHashes : []),
    leaveGroup: [1, 2, 3, 4].includes(Number(payload.leaveGroup ?? row.leave_group))
      ? (Number(payload.leaveGroup ?? row.leave_group) as 1 | 2 | 3 | 4)
      : null
  } as ServerUser;
}

// ------------------------------------------------------------------------------
// WORK ORDER MAPPINGS
// ------------------------------------------------------------------------------

/**
 * Converts application Ticket / Work Order object to snake_case PostgreSQL row for public.work_orders table.
 * ACCURACY & INTEGRITY:
 * - Never auto-fills today's date if date is empty.
 * - Preserves appointmentDate as appointment schedule date distinct from importDate.
 * - Never fabricates dummy values for customer ID, area, slot time, or ticket category.
 * - Preserves both contactor_name and contractor_name without data loss.
 * - Preserves unmappedHeaders and additionalFields.
 * - Encapsulates all non-column custom fields into JSONB payload column.
 */
export function ticketToPostgresRow(ticket: any): Record<string, any> {
  const extraPayload = {
    leaderId: ticket.leaderId || null,
    leaderContact: ticket.leaderContact || null,
    installerId: ticket.installerId || null,
    installerUid: ticket.installerUid || ticket.installerId || null,
    assignedTo: ticket.assignedTo || ticket.installerName || null,
    assignedToUid: ticket.assignedToUid || ticket.installerId || null,
    progressReports: Array.isArray(ticket.progressReports) ? ticket.progressReports : [],
    kendalaReports: Array.isArray(ticket.kendalaReports) ? ticket.kendalaReports : [],
    reportStatusId: ticket.reportStatusId || null,
    reportStatusLabel: ticket.reportStatusLabel || null,
    reasonReportId: ticket.reasonReportId || null,
    reasonReportLabel: ticket.reasonReportLabel || null,
    rootcauseId: ticket.rootcauseId || null,
    rootcauseLabel: ticket.rootcauseLabel || null,
    workStartedAt: ticket.workStartedAt || null,
    workStartedBy: ticket.workStartedBy || null,
    workStartedById: ticket.workStartedById || null,
    approvalStatus: ticket.approvalStatus || 'NONE',
    dispatchApprovalStatus: ticket.dispatchApprovalStatus || null,
    ticketResult: ticket.ticketResult || null,
    approvalNotes: ticket.approvalNotes || null,
    approvedAt: ticket.approvedAt || null,
    approvedBy: ticket.approvedBy || null,
    approvedById: ticket.approvedById || null,
    rejectedAt: ticket.rejectedAt || null,
    rejectedBy: ticket.rejectedBy || null,
    rejectedById: ticket.rejectedById || null,
    rejectionReason: ticket.rejectionReason || null,
    checkOutAt: ticket.checkOutAt || null,
    workDurationMinutes: ticket.workDurationMinutes ?? null,
    workDurationFormatted: ticket.workDurationFormatted || null,
    chatCategory: ticket.chatCategory || null,
    distributedAt: ticket.distributedAt || null,
    distributedBy: ticket.distributedBy || null,
    closedById: ticket.closedById || null,
    approvalHistory: Array.isArray(ticket.approvalHistory) ? ticket.approvalHistory : [],
    reopenedAt: ticket.reopenedAt || null,
    reopenedBy: ticket.reopenedBy || null,
    reopenedById: ticket.reopenedById || null,
    reopenCount: typeof ticket.reopenCount === 'number' ? ticket.reopenCount : 0,
    reopenHistory: Array.isArray(ticket.reopenHistory) ? ticket.reopenHistory : [],
    houseLocation: ticket.houseLocation || null,
    fatLocation: ticket.fatLocation || null,
    rescheduledFromWoId: ticket.rescheduledFromWoId || null,
    rescheduledFromWoNumber: ticket.rescheduledFromWoNumber || null,
    originalWoId: ticket.originalWoId || null,
    originalWoNumber: ticket.originalWoNumber || null,
    rescheduledToWoId: ticket.rescheduledToWoId || null,
    rescheduledToWoNumber: ticket.rescheduledToWoNumber || null,
    rescheduledAt: ticket.rescheduledAt || null,
    rescheduledBy: ticket.rescheduledBy || null,
    rescheduledById: ticket.rescheduledById || null,
    rescheduleReason: ticket.rescheduleReason || null,
    rescheduleJobId: ticket.rescheduleJobId || null,
    rescheduleIdempotencyKey: ticket.rescheduleIdempotencyKey || null,
    isRescheduledReplacement: typeof ticket.isRescheduledReplacement === 'boolean'
      ? ticket.isRescheduledReplacement
      : Boolean(ticket.rescheduledFromWoId),
    isRescheduledSuperseded: typeof ticket.isRescheduledSuperseded === 'boolean'
      ? ticket.isRescheduledSuperseded
      : Boolean(ticket.rescheduledToWoId),
    ...(ticket.payload && typeof ticket.payload === 'object' ? ticket.payload : {})
  };

  const safeText = (v: unknown): string | null => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s.length > 0 ? s : null;
  };
  const contractorVal = safeText(ticket.contractorName ?? ticket.contactorName);
  const woNumStr = safeText(ticket.woNumber) || safeText(ticket.workOrderNumber) || '';
  const workOrderNumStr = safeText(ticket.workOrderNumber) || woNumStr || null;
  const custIdStr = safeText(ticket.idCustomer) || safeText(ticket.customerId);
  const chatMsgCount = typeof ticket.chatMessagesCount === 'number' && Number.isFinite(ticket.chatMessagesCount)
    ? Math.max(0, Math.floor(ticket.chatMessagesCount))
    : 0;

  return {
    id: safeText(ticket.id) || ('wo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8)),
    wo_number: woNumStr,
    work_order_number: workOrderNumStr,
    id_customer: custIdStr,
    customer_id: safeText(ticket.customerId) || custIdStr,
    ticket_number: safeText(ticket.ticketNumber),
    ticket_date: toDateOnlyString(ticket.ticketDate),
    date: toDateOnlyString(ticket.date),
    appointment_date: toDateOnlyString(ticket.appointmentDate),
    date_upload: safeText(ticket.dateUpload),
    file_name: safeText(ticket.fileName),
    agent_id: safeText(ticket.agentId),

    // Customer
    customer_name: safeText(ticket.customerName) || safeText(ticket.endUserName),
    end_user_name: safeText(ticket.endUserName) || safeText(ticket.customerName),
    customer_phone: safeText(ticket.customerPhone),
    customer_contact1: safeText(ticket.customerContact1) || safeText(ticket.customerPhone),
    customer_contact2: safeText(ticket.customerContact2),
    customer_contact3: safeText(ticket.customerContact3),
    customer_phone_normalized: safeText(ticket.customerPhoneNormalized),
    street_name: safeText(ticket.streetName),
    street_alternatif: safeText(ticket.streetAlternatif),
    address: safeText(ticket.address),
    city: safeText(ticket.city),
    postal_code: safeText(ticket.postalCode),
    cluster_name: safeText(ticket.clusterName),
    area: safeText(ticket.area),

    // Schedule & Category
    appointment_type: safeText(ticket.appointmentType),
    slot_time: safeText(ticket.slotTime),
    ticket_category: safeText(ticket.ticketCategory),
    initial_ticket_category: safeText(ticket.initialTicketCategory),

    // Telecom FTTH
    installation_type: safeText(ticket.installationType),
    service_type: safeText(ticket.serviceType),
    homepass_type: safeText(ticket.homepassType),
    homepass_detail_id: safeText(ticket.homepassDetailId),
    olt_code: safeText(ticket.oltCode),
    fdt_code: safeText(ticket.fdtCode),
    fat_code: safeText(ticket.fatCode),
    fat_port: safeText(ticket.fatPort),
    dropcore_length: safeText(ticket.dropcoreLength),
    plan: safeText(ticket.plan),
    service_aging_maintenance: safeText(ticket.serviceAgingMaintenance),
    vendor_name: safeText(ticket.vendorName),
    router: safeText(ticket.router),
    ont_brand: safeText(ticket.ontBrand),
    ont_model: safeText(ticket.ontModel),
    router_brand: safeText(ticket.routerBrand),
    router_model: safeText(ticket.routerModel),
    router_serial_number: safeText(ticket.routerSerialNumber),
    stb1_sn: safeText(ticket.stb1Sn),
    stb1_mac: safeText(ticket.stb1Mac),
    stb2_sn: safeText(ticket.stb2Sn),
    stb2_mac: safeText(ticket.stb2Mac),
    stb3_sn: safeText(ticket.stb3Sn),
    stb3_mac: safeText(ticket.stb3Mac),
    ont_serial_number: safeText(ticket.ontSerialNumber),
    ont_mac_address: safeText(ticket.ontMacAddress),
    rg_serial_number: safeText(ticket.rgSerialNumber),
    rg_mac_address: safeText(ticket.rgMacAddress),

    // Contractors & Technicians
    contractor_id: safeText(ticket.contractorId),
    contractor_name: contractorVal,
    contactor_name: contractorVal,
    leader_name: safeText(ticket.leaderName),
    corlap_name: safeText(ticket.corlapName),
    corlap_contact: safeText(ticket.corlapContact),
    installer_id: safeText(ticket.installerId),
    installer_uid: safeText(ticket.installerUid) || safeText(ticket.installerId),
    assigned_to: safeText(ticket.assignedTo) || safeText(ticket.installerName),
    assigned_to_uid: safeText(ticket.assignedToUid) || safeText(ticket.installerId),
    installer_name: safeText(ticket.installerName),
    installer_contact: safeText(ticket.installerContact),
    installer_contact2: safeText(ticket.installerContact2),
    installer_email: safeText(ticket.installerEmail),
    date_assign_agent: safeText(ticket.dateAssignAgent),
    date_assign_technician: safeText(ticket.dateAssignTechnician),
    assigned_at: safeText(ticket.assignedAt),
    assigned_by: safeText(ticket.assignedBy),
    reassigned_at: safeText(ticket.reassignedAt),
    reassigned_by: safeText(ticket.reassignedBy),
    reassignment_reason: safeText(ticket.reassignmentReason),

    // Operational Statuses
    distribution_status: safeText(ticket.distributionStatus) || 'pending',
    distribution_notes: safeText(ticket.distributionNotes),
    status_wo_agent: safeText(ticket.statusWOAgent) || 'Pending',
    status_wo_installer: safeText(ticket.statusWOInstaller) || 'Unassigned',
    status_whatsapp: safeText(ticket.statusWhatsApp) || 'not_prepared',
    remarks_wo_installer: safeText(ticket.remarksWOInstaller),
    remarks_agent: safeText(ticket.remarksAgent),
    remarks: safeText(ticket.remarks),

    // WhatsApp Tracking
    wa_message_preview: safeText(ticket.waMessagePreview),
    wa_generated_url: safeText(ticket.waGeneratedUrl),
    wa_last_opened_at: safeText(ticket.waLastOpenedAt),
    wa_confirmed_at: safeText(ticket.waConfirmedAt),
    wa_confirmed_by: safeText(ticket.waConfirmedBy),
    wa_confirmation_notes: safeText(ticket.waConfirmationNotes),

    // Chat stats & Sessions
    chat_messages_count: chatMsgCount,
    last_message_at: safeText(ticket.lastMessageAt),
    last_message_snippet: safeText(ticket.lastMessageSnippet),
    check_in_at: ticket.checkInAt || null,
    work_session_status: ticket.workSessionStatus || null,
    work_sessions: Array.isArray(ticket.workSessions) ? ticket.workSessions : [],

    // Closure & Technical Report
    closed_at: ticket.closedAt || null,
    closed_by: ticket.closedBy || null,
    close_notes: ticket.closeNotes || null,
    reopen_reason: ticket.reopenReason || null,
    technical_report: ticket.technicalReport || null,

    // Soft delete & Archival
    is_archived: Boolean(ticket.isArchived),
    archived_at: ticket.archivedAt || null,
    archived_by: ticket.archivedBy || null,
    is_deleted: Boolean(ticket.isDeleted),
    deleted_at: ticket.deletedAt || null,
    deleted_by: ticket.deletedBy || null,
    deletion_reason: ticket.deletionReason || null,

    // Dynamic unmapped headers & batch (strict whitelist mode ignores extra columns)
    unmapped_headers: [],
    additional_fields: {},
    imported_at: ticket.importedAt || null,
    import_date: toDateOnlyString(ticket.importDate),
    import_batch_id: ticket.importBatchId || null,

    payload: extraPayload,
    created_at: ticket.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
    updated_by: ticket.updatedBy || null
  };
}

/**
 * Converts PostgreSQL work_orders row to application Ticket object.
 * Restores all standard columns and all custom fields from JSONB payload.
 */
export function postgresRowToTicket(row: any): any {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};

  return {
    id: row.id,
    woNumber: row.wo_number,
    workOrderNumber: row.work_order_number || row.wo_number,
    idCustomer: row.id_customer || row.customer_id || '',
    customerId: row.customer_id || row.id_customer || '',
    ticketNumber: row.ticket_number || undefined,
    ticketDate: row.ticket_date || undefined,
    date: row.date || undefined,
    dateUpload: row.date_upload || undefined,
    fileName: row.file_name || undefined,
    agentId: row.agent_id || undefined,

    customerName: row.customer_name || '',
    endUserName: row.end_user_name || row.customer_name || '',
    customerPhone: row.customer_phone || '',
    customerContact1: row.customer_contact1 || row.customer_phone || undefined,
    customerContact2: row.customer_contact2 || undefined,
    customerContact3: row.customer_contact3 || undefined,
    customerPhoneNormalized: row.customer_phone_normalized || undefined,
    streetName: row.street_name || undefined,
    streetAlternatif: row.street_alternatif || undefined,
    address: row.address || undefined,
    city: row.city || undefined,
    postalCode: row.postal_code || undefined,
    clusterName: row.cluster_name || undefined,
    area: row.area || '',
    houseLocation: row.house_location || payload.houseLocation || undefined,
    fatLocation: row.fat_location || payload.fatLocation || undefined,

    appointmentDate: row.appointment_date || undefined,
    appointmentType: row.appointment_type || undefined,
    slotTime: row.slot_time || '',
    ticketCategory: row.ticket_category || '',
    initialTicketCategory: row.initial_ticket_category || undefined,

    installationType: row.installation_type || undefined,
    serviceType: row.service_type || undefined,
    homepassType: row.homepass_type || undefined,
    homepassDetailId: row.homepass_detail_id || undefined,
    oltCode: row.olt_code || undefined,
    fdtCode: row.fdt_code || undefined,
    fatCode: row.fat_code || undefined,
    fatPort: row.fat_port || undefined,
    dropcoreLength: row.dropcore_length || undefined,
    plan: row.plan || undefined,
    serviceAgingMaintenance: row.service_aging_maintenance || undefined,
    vendorName: row.vendor_name || undefined,
    router: row.router || undefined,
    ontBrand: row.ont_brand || undefined,
    ontModel: row.ont_model || undefined,
    routerBrand: row.router_brand || undefined,
    routerModel: row.router_model || undefined,
    routerSerialNumber: row.router_serial_number || undefined,
    stb1Sn: row.stb1_sn || undefined,
    stb1Mac: row.stb1_mac || undefined,
    stb2Sn: row.stb2_sn || undefined,
    stb2Mac: row.stb2_mac || undefined,
    stb3Sn: row.stb3_sn || undefined,
    stb3Mac: row.stb3_mac || undefined,
    ontSerialNumber: row.ont_serial_number || undefined,
    ontMacAddress: row.ont_mac_address || undefined,
    rgSerialNumber: row.rg_serial_number || undefined,
    rgMacAddress: row.rg_mac_address || undefined,

    contactorName: row.contactor_name || row.contractor_name || '',
    contractorName: row.contractor_name || row.contactor_name || '',
    contractorId: row.contractor_id || undefined,
    leaderName: row.leader_name || undefined,
    leaderId: payload.leaderId || row.leader_id || undefined,
    leaderContact: payload.leaderContact || row.leader_contact || undefined,
    corlapName: row.corlap_name || undefined,
    corlapContact: row.corlap_contact || undefined,
    installerName: row.installer_name || undefined,
    installerContact: row.installer_contact || undefined,
    installerContact2: row.installer_contact2 || undefined,
    installerEmail: row.installer_email || undefined,
    dateAssignAgent: row.date_assign_agent || undefined,
    dateAssignTechnician: row.date_assign_technician || undefined,
    assignedAt: row.assigned_at || undefined,
    assignedBy: row.assigned_by || undefined,
    reassignedAt: row.reassigned_at || undefined,
    reassignedBy: row.reassigned_by || undefined,
    reassignmentReason: row.reassignment_reason || undefined,

    distributionStatus: row.distribution_status || 'pending',
    distributionNotes: row.distribution_notes || undefined,
    distributedAt: payload.distributedAt || row.distributed_at || undefined,
    distributedBy: payload.distributedBy || row.distributed_by || undefined,
    statusWOAgent: row.status_wo_agent || 'Pending',
    statusWOInstaller: row.status_wo_installer || 'Unassigned',
    statusWhatsApp: row.status_whatsapp || 'not_prepared',
    remarksWOInstaller: row.remarks_wo_installer || undefined,
    remarksAgent:
      row.remarks_agent !== undefined && row.remarks_agent !== null
        ? row.remarks_agent || undefined
        : payload.remarksAgent || undefined,
    remarks: row.remarks || undefined,

    // Payload restored fields
    installerId: payload.installerId || row.installer_id || undefined,
    installerUid: payload.installerUid || row.installer_uid || undefined,
    assignedTo: payload.assignedTo || row.assigned_to || row.installer_name || undefined,
    assignedToUid: payload.assignedToUid || row.assigned_to_uid || undefined,
    progressReports: Array.isArray(payload.progressReports) ? payload.progressReports : [],
    kendalaReports: Array.isArray(payload.kendalaReports)
      ? payload.kendalaReports
      : Array.isArray(row.kendala_reports)
      ? row.kendala_reports
      : [],
    reportStatusId: payload.reportStatusId || undefined,
    reportStatusLabel: payload.reportStatusLabel || undefined,
    reasonReportId: payload.reasonReportId || undefined,
    reasonReportLabel: payload.reasonReportLabel || undefined,
    rootcauseId: payload.rootcauseId || undefined,
    rootcauseLabel: payload.rootcauseLabel || undefined,
    workStartedAt: payload.workStartedAt || undefined,
    workStartedBy: payload.workStartedBy || undefined,
    workStartedById: payload.workStartedById || undefined,
    approvalStatus: payload.approvalStatus || 'NONE',
    dispatchApprovalStatus: payload.dispatchApprovalStatus || undefined,
    ticketResult: payload.ticketResult || (payload.approvalStatus === 'APPROVED' ? 'Closed' : undefined),
    approvalNotes: payload.approvalNotes || undefined,
    verificationNotes: payload.verificationNotes || undefined,
    approvedAt: payload.approvedAt || undefined,
    approvedBy: payload.approvedBy || undefined,
    approvedById: payload.approvedById || undefined,
    rejectedAt: payload.rejectedAt || undefined,
    rejectedBy: payload.rejectedBy || undefined,
    rejectedById: payload.rejectedById || undefined,
    rejectionReason: payload.rejectionReason || undefined,

    checkInAt: row.check_in_at || undefined,
    checkOutAt: payload.checkOutAt || undefined,
    workDurationMinutes: payload.workDurationMinutes ?? undefined,
    workDurationFormatted: payload.workDurationFormatted || undefined,
    workSessionStatus: row.work_session_status || 'Belum Check-in',
    workSessions: Array.isArray(row.work_sessions) ? row.work_sessions : [],
    chatCategory: payload.chatCategory || undefined,

    waMessagePreview: row.wa_message_preview || undefined,
    waGeneratedUrl: row.wa_generated_url || undefined,
    waLastOpenedAt: row.wa_last_opened_at || undefined,
    waConfirmedAt: row.wa_confirmed_at || undefined,
    waConfirmedBy: row.wa_confirmed_by || undefined,
    waConfirmationNotes: row.wa_confirmation_notes || undefined,

    chatMessagesCount: row.chat_messages_count || 0,
    lastMessageAt: row.last_message_at || undefined,
    lastMessageSnippet: row.last_message_snippet || undefined,
    closedAt: row.closed_at || undefined,
    closedBy: row.closed_by || undefined,
    closedById: payload.closedById || row.closed_by_id || undefined,
    closeNotes: row.close_notes || undefined,
    reopenReason: row.reopen_reason || payload.reopenReason || undefined,
    reopenedAt: payload.reopenedAt || undefined,
    reopenedBy: payload.reopenedBy || undefined,
    reopenedById: payload.reopenedById || undefined,
    reopenCount: typeof payload.reopenCount === 'number' ? payload.reopenCount : undefined,
    reopenHistory: Array.isArray(payload.reopenHistory) ? payload.reopenHistory : [],
    approvalHistory: Array.isArray(payload.approvalHistory) ? payload.approvalHistory : [],
    verificationHistory: Array.isArray(payload.verificationHistory) ? payload.verificationHistory : [],

    technicalReport: row.technical_report || payload.technicalReport || undefined,
    rosetRedamanDbm: payload.rosetRedamanDbm ?? undefined,
    fatRedamanDbm: payload.fatRedamanDbm ?? undefined,
    dropcoreLengthMeter: payload.dropcoreLengthMeter ?? undefined,
    photoEvidenceCount: payload.photoEvidenceCount ?? undefined,
    customerSignatureUrl: payload.customerSignatureUrl || undefined,

    isArchived: Boolean(row.is_archived),
    archivedAt: row.archived_at || undefined,
    archivedBy: row.archived_by || undefined,
    isDeleted: Boolean(row.is_deleted),
    deletedAt: row.deleted_at || undefined,
    deletedBy: row.deleted_by || undefined,
    deletionReason: row.deletion_reason || undefined,

    rescheduledFromWoId: payload.rescheduledFromWoId || row.rescheduled_from_wo_id || undefined,
    rescheduledFromWoNumber: payload.rescheduledFromWoNumber || row.rescheduled_from_wo_number || undefined,
    originalWoId: payload.originalWoId || row.original_wo_id || undefined,
    originalWoNumber: payload.originalWoNumber || row.original_wo_number || undefined,
    rescheduledToWoId: payload.rescheduledToWoId || row.rescheduled_to_wo_id || undefined,
    rescheduledToWoNumber: payload.rescheduledToWoNumber || row.rescheduled_to_wo_number || undefined,
    rescheduledAt: payload.rescheduledAt || row.rescheduled_at || undefined,
    rescheduledBy: payload.rescheduledBy || row.rescheduled_by || undefined,
    rescheduledById: payload.rescheduledById || row.rescheduled_by_id || undefined,
    rescheduleReason: payload.rescheduleReason || row.reschedule_reason || undefined,
    rescheduleJobId: payload.rescheduleJobId || undefined,
    rescheduleIdempotencyKey: payload.rescheduleIdempotencyKey || undefined,
    isRescheduledReplacement: typeof payload.isRescheduledReplacement === 'boolean'
      ? payload.isRescheduledReplacement
      : typeof row.is_rescheduled_replacement === 'boolean'
      ? row.is_rescheduled_replacement
      : Boolean(payload.rescheduledFromWoId || row.rescheduled_from_wo_id),
    isRescheduledSuperseded: typeof payload.isRescheduledSuperseded === 'boolean'
      ? payload.isRescheduledSuperseded
      : typeof row.is_rescheduled_superseded === 'boolean'
      ? row.is_rescheduled_superseded
      : Boolean(payload.rescheduledToWoId || row.rescheduled_to_wo_id),

    unmappedHeaders: Array.isArray(row.unmapped_headers) ? row.unmapped_headers : [],
    additionalFields: row.additional_fields && typeof row.additional_fields === 'object' ? row.additional_fields : {},
    importedAt: row.imported_at || undefined,
    importDate: row.import_date || undefined,
    importBatchId: row.import_batch_id || undefined,

    payload,
    woClassification: row.wo_classification || undefined,
    overdueDays: typeof row.overdue_days === 'number' ? row.overdue_days : undefined,
    overdueDurationBucket: row.overdue_duration_bucket || undefined,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
    updatedBy: row.updated_by || undefined
  };
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: USERS
// ------------------------------------------------------------------------------

/**
 * Searches for user in Supabase by ID, Username, or Email.
 * - Distinguishes between "user not found" (returns null) and database failure (throws).
 * - Never converts database/network errors into a silent null.
 * - Protects callers from misinterpreting a database outage as non-existent user.
 */
export async function findUserInSupabase(identifier: string): Promise<ServerUser | null> {
  const result = await findUserInSupabaseDetailed(identifier);
  if (!result.success) {
    if (result.error?.code === 'NOT_CONFIGURED') {
      return null;
    }
    throw new Error(
      `[Supabase Database Error: ${result.error?.code || 'UNKNOWN'}] ${result.error?.message || 'Database query failed'}`
    );
  }
  return result.data || null;
}

/**
 * Hardened user search returning explicit success status, user data, and classified error.
 * - Retains all special characters in usernames and emails (no aggressive character stripping).
 * - Avoids fragile .or(...) string concatenation.
 * - Executes targeted, prioritized parameter-bound queries:
 *   1. id (exact primary key)
 *   2. email and alt_email (case-insensitive exact)
 *   3. username (case-insensitive exact)
 * - Returns immediately if database error occurs at any step.
 */
export async function findUserInSupabaseDetailed(identifier: string): Promise<SupabaseOpResult<ServerUser | null>> {
  const correlationId = `auth_lookup_${crypto.randomBytes(6).toString('hex')}`;
  const client = getSupabaseBackendClient();
  if (!client) {
    const diag = getSupabaseClientConfigDiagnostic();
    return {
      success: false,
      data: null,
      error: {
        code: 'NOT_CONFIGURED',
        category: 'not_configured',
        httpStatus: 503,
        table: 'users',
        operation: 'FIND_USER_INIT',
        correlationId,
        timestamp: new Date().toISOString(),
        isUnavailable: true,
        details: { reasonCode: diag.reasonCode, activeEnv: diag.activeEnv },
        message: diag.message || 'Supabase client belum dikonfigurasi.'
      }
    };
  }

  if (!identifier || typeof identifier !== 'string') {
    return {
      success: false,
      data: null,
      error: { code: 'INVALID_IDENTIFIER', message: 'Identifier wajib berupa string non-kosong.', correlationId }
    };
  }

  const raw = identifier.trim();
  if (!raw) {
    return {
      success: false,
      data: null,
      error: { code: 'INVALID_IDENTIFIER', message: 'Identifier tidak memuat nilai yang valid.', correlationId }
    };
  }

  const logAndFail = (errObj: any, operation: string): SupabaseOpResult<ServerUser | null> => {
    const classified = classifySupabaseError(errObj, {
      table: 'users',
      operation,
      correlationId
    });
    console.error('[Supabase DAL] User lookup failed:', {
      correlationId: classified.correlationId,
      table: classified.table,
      operation: classified.operation,
      category: classified.category,
      code: classified.code,
      httpStatus: classified.httpStatus,
      message: classified.message,
      hint: classified.hint,
      timestamp: classified.timestamp
    });
    return { success: false, data: null, error: classified };
  };

  try {
    // 1. Check exact match on primary key id
    const { data: byId, error: errId } = await client
      .from('users')
      .select('*')
      .eq('id', raw)
      .limit(1)
      .maybeSingle();

    if (errId) {
      return logAndFail(errId, 'SELECT_USER_BY_ID');
    }
    if (byId) {
      return { success: true, data: postgresRowToUser(byId) };
    }

    // 2.B. Check exact match on auth_user_id (Supabase Auth UID) if format is UUID
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (uuidRegex.test(raw)) {
      try {
        const { data: byAuthUid, error: errAuthUid } = await client
          .from('users')
          .select('*')
          .eq('auth_user_id', raw)
          .limit(1)
          .maybeSingle();

        if (errAuthUid) {
          const errCode = String(errAuthUid.code || '');
          if (!errCode.includes('42703') && !errAuthUid.message?.includes('column')) {
            return logAndFail(errAuthUid, 'SELECT_USER_BY_AUTH_UID');
          }
        }
        if (byAuthUid) {
          return { success: true, data: postgresRowToUser(byAuthUid) };
        }
      } catch {}
    }

    // 3. If identifier has '@', search by email and alt_email
    if (raw.includes('@')) {
      const { data: byEmail, error: errEmail } = await client
        .from('users')
        .select('*')
        .ilike('email', escapePostgrestLikeValue(raw))
        .limit(1)
        .maybeSingle();

      if (errEmail) {
        return logAndFail(errEmail, 'SELECT_USER_BY_EMAIL');
      }
      if (byEmail) {
        return { success: true, data: postgresRowToUser(byEmail) };
      }

      // Check alt_email with exact case-insensitive membership validation (never fall back to substring match)
      const { data: byAltList, error: errAlt } = await client
        .from('users')
        .select('*')
        .ilike('alt_email', `%${escapePostgrestLikeValue(raw)}%`)
        .limit(20);

      if (errAlt) {
        return logAndFail(errAlt, 'SELECT_USER_BY_ALT_EMAIL');
      }
      if (Array.isArray(byAltList) && byAltList.length > 0) {
        const cleanTarget = raw.toLowerCase().trim();
        const matchedRow = byAltList.find(r => {
          const alts = String(r.alt_email || '')
            .split(/[,;\s]+/)
            .map(s => s.toLowerCase().trim())
            .filter(Boolean);
          return alts.includes(cleanTarget);
        });
        if (matchedRow) {
          return { success: true, data: postgresRowToUser(matchedRow) };
        }
      }
    }

    // 4. Check case-insensitive exact match on username
    const { data: byUsername, error: errUser } = await client
      .from('users')
      .select('*')
      .ilike('username', escapePostgrestLikeValue(raw))
      .limit(1)
      .maybeSingle();

    if (errUser) {
      return logAndFail(errUser, 'SELECT_USER_BY_USERNAME');
    }
    if (byUsername) {
      return { success: true, data: postgresRowToUser(byUsername) };
    }

    // User legitimately not found across all search criteria
    return { success: true, data: null };
  } catch (err: any) {
    return logAndFail(err, 'FIND_USER_EXCEPTION');
  }
}

/**
 * Fetches all users from Supabase.
 */
export async function getUsersFromSupabase(includeDeleted = false): Promise<SupabaseOpResult<ServerUser[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  try {
    let query = client.from('users').select('*').order('name', { ascending: true });
    if (!includeDeleted) {
      query = query.eq('is_deleted', false);
    }

    const { data, error } = await query;
    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] getUsers error:', classified.message);
      return { success: false, error: classified };
    }

    const users = (data || []).map(postgresRowToUser);
    return { success: true, data: users };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Fetches a single user by ID from Supabase.
 */
export async function getUserByIdFromSupabase(id: string): Promise<SupabaseOpResult<ServerUser | null>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'User ID wajib diisi.' } };
  }

  try {
    const { data, error } = await client
      .from('users')
      .select('*')
      .eq('id', id.trim())
      .maybeSingle();

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    return { success: true, data: data ? postgresRowToUser(data) : null };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Inserts a new user into Supabase.
 */
export async function insertUserToSupabase(user: ServerUser): Promise<SupabaseOpResult<ServerUser>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!user || !user.id || !user.username) {
    return { success: false, error: { code: 'INVALID_DATA', message: 'Data user tidak lengkap (id dan username wajib).' } };
  }

  try {
    const row = userToPostgresRow(user);
    const { data, error } = await client.from('users').insert([row]).select('*').single();

    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] insertUser error:', classified.message);
      return { success: false, error: classified };
    }

    return { success: true, data: postgresRowToUser(data) };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Updates an existing user in Supabase. Never deletes old data if update fails.
 */
export async function updateUserInSupabase(id: string, updates: Partial<ServerUser>): Promise<SupabaseOpResult<ServerUser>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'User ID wajib diisi.' } };
  }

  try {
    // 1. Check existing record
    const { data: existing, error: checkError } = await client
      .from('users')
      .select('*')
      .eq('id', id.trim())
      .maybeSingle();

    if (checkError) {
      return { success: false, error: classifySupabaseError(checkError) };
    }
    if (!existing) {
      return { success: false, error: { code: 'NOT_FOUND', isNotFound: true, message: `User dengan ID "${id}" tidak ditemukan.` } };
    }

    const updateRow: Record<string, any> = {
      updated_at: new Date().toISOString()
    };

    if (updates.name !== undefined) updateRow.name = updates.name;
    if (updates.username !== undefined) updateRow.username = updates.username;
    if (updates.email !== undefined) updateRow.email = updates.email || null;
    if (updates.altEmail !== undefined) updateRow.alt_email = updates.altEmail || null;
    if (updates.phone !== undefined) updateRow.phone = updates.phone || null;
    if (updates.role !== undefined) updateRow.role = updates.role;
    if (updates.contractor !== undefined) updateRow.contractor = updates.contractor || null;
    if (updates.contractorId !== undefined) updateRow.contractor_id = updates.contractorId || null;
    if (updates.area !== undefined) updateRow.area = updates.area || null;
    if (updates.active !== undefined) updateRow.active = updates.active;
    if (updates.mustChangePassword !== undefined) updateRow.must_change_password = Boolean(updates.mustChangePassword);
    if (updates.permissions !== undefined) updateRow.permissions = updates.permissions;
    if (updates.lastLoginAt !== undefined) updateRow.last_login_at = updates.lastLoginAt;
    if (updates.loginCount !== undefined) updateRow.login_count = updates.loginCount;

    const prevPayload = existing.payload && typeof existing.payload === 'object' ? existing.payload : {};
    const currentSessionVersion = typeof existing.session_version === 'number'
      ? existing.session_version
      : (typeof prevPayload.sessionVersion === 'number' ? prevPayload.sessionVersion : 1);

    const isSecuritySensitiveChange =
      (updates.active !== undefined && updates.active !== existing.active) ||
      (updates.role !== undefined && updates.role !== existing.role) ||
      (updates.contractor !== undefined && updates.contractor !== existing.contractor) ||
      (updates.contractorId !== undefined && updates.contractorId !== existing.contractor_id) ||
      (updates.area !== undefined && updates.area !== existing.area) ||
      updates.passwordHash !== undefined;

    const nextSessionVersion = updates.sessionVersion !== undefined
      ? updates.sessionVersion
      : (isSecuritySensitiveChange ? currentSessionVersion + 1 : currentSessionVersion);

    updateRow.session_version = nextSessionVersion;
    if (updates.passwordHash !== undefined) updateRow.password_hash = updates.passwordHash || null;
    if ((updates as any).accountStatus !== undefined) updateRow.account_status = (updates as any).accountStatus;
    if ((updates as any).failedLoginCount !== undefined) updateRow.failed_login_count = (updates as any).failedLoginCount;
    if ((updates as any).lockedUntil !== undefined) updateRow.locked_until = (updates as any).lockedUntil;
    if ((updates as any).passwordChangedAt !== undefined) updateRow.password_changed_at = (updates as any).passwordChangedAt;

    updateRow.payload = {
      ...prevPayload,
      ...(updates.passwordHash !== undefined ? { passwordHash: updates.passwordHash || null } : {}),
      ...(updates.authUserId !== undefined ? { authUserId: updates.authUserId || null } : {}),
      ...((updates as any).accountStatus !== undefined ? { accountStatus: (updates as any).accountStatus } : {}),
      ...((updates as any).passwordChangedAt !== undefined ? { passwordChangedAt: (updates as any).passwordChangedAt } : {}),
      ...((updates as any).resetTokenHash !== undefined ? { resetTokenHash: (updates as any).resetTokenHash } : {}),
      ...((updates as any).resetTokenExpiresAt !== undefined ? { resetTokenExpiresAt: (updates as any).resetTokenExpiresAt } : {}),
      ...((updates as any).resetTokenIssuedAt !== undefined ? { resetTokenIssuedAt: (updates as any).resetTokenIssuedAt } : {}),
      ...((updates as any).resetTokenUsedAt !== undefined ? { resetTokenUsedAt: (updates as any).resetTokenUsedAt } : {}),
      ...((updates as any).passwordHistoryHashes !== undefined ? { passwordHistoryHashes: (updates as any).passwordHistoryHashes } : {}),
      ...((updates as any).leaveGroup !== undefined
        ? {
            leaveGroup: [1, 2, 3, 4].includes(Number((updates as any).leaveGroup))
              ? (Number((updates as any).leaveGroup) as 1 | 2 | 3 | 4)
              : null
          }
        : {}),
      sessionVersion: nextSessionVersion
    };

    const { data, error } = await client
      .from('users')
      .update(updateRow)
      .eq('id', id.trim())
      .select('*')
      .single();

    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] updateUser error:', classified.message);
      return { success: false, error: classified };
    }

    return { success: true, data: postgresRowToUser(data) };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Soft deletes a user in Supabase.
 * Checks ID availability, verifies record existence, returns updated user, retains audit trail.
 */
export async function deleteUserInSupabase(
  id: string,
  deletedBy?: string,
  reason?: string
): Promise<SupabaseOpResult<ServerUser>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID User wajib diisi.' } };
  }

  const cleanId = id.trim();

  try {
    const { data: existingUser } = await client
      .from('users')
      .select('payload')
      .eq('id', cleanId)
      .maybeSingle();

    const existingPayload = existingUser?.payload && typeof existingUser.payload === 'object' ? existingUser.payload : {};
    const curVersion = typeof existingPayload.sessionVersion === 'number' ? existingPayload.sessionVersion : 1;

    const { data, error } = await client
      .from('users')
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString(),
        deleted_by: deletedBy || 'Admin',
        deletion_reason: reason || 'Soft delete via user management',
        payload: {
          ...existingPayload,
          sessionVersion: curVersion + 1
        },
        updated_at: new Date().toISOString()
      })
      .eq('id', cleanId)
      .select('*');

    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] deleteUser error:', classified.message);
      return { success: false, error: classified };
    }

    if (!data || data.length === 0) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', isNotFound: true, message: `User dengan ID "${cleanId}" tidak ditemukan.` }
      };
    }

    return { success: true, data: postgresRowToUser(data[0]) };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: WORK ORDERS / TICKETS
// ------------------------------------------------------------------------------

export const WORK_ORDER_OPTIONAL_COMPAT_COLS = [
  'installer_id',
  'installer_uid',
  'assigned_to',
  'assigned_to_uid',
  'leader_id',
  'leader_contact',
  'distributed_at',
  'distributed_by',
  'chat_category',
  'house_location',
  'fat_location'
] as const;

const WORK_ORDER_OPTIONAL_COMPAT_SET = new Set<string>(WORK_ORDER_OPTIONAL_COMPAT_COLS);
const missingWorkOrderColumnsCache = new Set<string>();

export function resetWorkOrderSchemaCompatCacheForTests(): void {
  missingWorkOrderColumnsCache.clear();
}

export function extractMissingWorkOrderColumnFromError(err: any): string | null {
  const msg = String(err?.message || '');
  const pgrstMatch = msg.match(/could not find the ['"]([a-z0-9_]+)['"] column/i);
  if (pgrstMatch?.[1]) {
    return pgrstMatch[1].toLowerCase();
  }
  const pgMatch = msg.match(/column\s+(?:[a-z0-9_]+\.)?["']?([a-z0-9_]+)["']?\s+does not exist/i);
  if (pgMatch?.[1]) {
    return pgMatch[1].toLowerCase();
  }
  return null;
}

function recordMissingWorkOrderColumn(err: any): string | null {
  const col = extractMissingWorkOrderColumnFromError(err);
  if (col && col !== 'payload') {
    missingWorkOrderColumnsCache.add(col);
    return col;
  }
  const msgLower = String(err?.message || '').toLowerCase();
  for (const optCol of WORK_ORDER_OPTIONAL_COMPAT_COLS) {
    if (msgLower.includes(optCol)) {
      missingWorkOrderColumnsCache.add(optCol);
      return optCol;
    }
  }
  return null;
}

function stripMissingWorkOrderOptionalColumns(
  row: Record<string, any>,
  extraColsToStrip: Iterable<string> = []
): Record<string, any> {
  const next: Record<string, any> = { ...row };
  for (const col of missingWorkOrderColumnsCache) {
    if (col !== 'payload' && col in next) {
      delete next[col];
    }
  }
  for (const col of extraColsToStrip) {
    if (col !== 'payload' && col in next) {
      delete next[col];
    }
  }
  return next;
}

export const WORK_ORDER_LIST_COLUMNS_ARRAY = [
  'id',
  'wo_number',
  'work_order_number',
  'id_customer',
  'customer_id',
  'ticket_number',
  'ticket_date',
  'date',
  'appointment_date',
  'date_upload',
  'file_name',
  'agent_id',
  'customer_name',
  'end_user_name',
  'customer_phone',
  'customer_contact1',
  'customer_contact2',
  'customer_contact3',
  'customer_phone_normalized',
  'street_name',
  'street_alternatif',
  'address',
  'city',
  'postal_code',
  'cluster_name',
  'area',
  'appointment_type',
  'slot_time',
  'ticket_category',
  'initial_ticket_category',
  'installation_type',
  'service_type',
  'homepass_type',
  'homepass_detail_id',
  'olt_code',
  'fdt_code',
  'fat_code',
  'fat_port',
  'dropcore_length',
  'plan',
  'service_aging_maintenance',
  'vendor_name',
  'router',
  'ont_brand',
  'ont_model',
  'router_brand',
  'router_model',
  'router_serial_number',
  'ont_serial_number',
  'ont_mac_address',
  'rg_serial_number',
  'rg_mac_address',
  'contractor_id',
  'contractor_name',
  'contactor_name',
  'leader_name',
  'corlap_name',
  'corlap_contact',
  'installer_id',
  'installer_uid',
  'assigned_to',
  'assigned_to_uid',
  'installer_name',
  'installer_contact',
  'installer_contact2',
  'installer_email',
  'date_assign_agent',
  'date_assign_technician',
  'assigned_at',
  'assigned_by',
  'reassigned_at',
  'reassigned_by',
  'reassignment_reason',
  'distribution_status',
  'distribution_notes',
  'status_wo_agent',
  'status_wo_installer',
  'status_whatsapp',
  'remarks_wo_installer',
  'remarks_agent',
  'remarks',
  'chat_messages_count',
  'last_message_at',
  'last_message_snippet',
  'check_in_at',
  'work_session_status',
  'closed_at',
  'closed_by',
  'close_notes',
  'reopen_reason',
  'is_archived',
  'archived_at',
  'archived_by',
  'is_deleted',
  'deleted_at',
  'deleted_by',
  'deletion_reason',
  'imported_at',
  'import_date',
  'import_batch_id',
  'house_location',
  'fat_location',
  'payload',
  'created_at',
  'updated_at',
  'updated_by'
];

export const WORK_ORDER_LIST_COLUMNS = WORK_ORDER_LIST_COLUMNS_ARRAY.join(', ');

export function getCompatWorkOrderListColumns(): string {
  if (missingWorkOrderColumnsCache.size === 0) return WORK_ORDER_LIST_COLUMNS;
  return WORK_ORDER_LIST_COLUMNS_ARRAY.filter(col => !missingWorkOrderColumnsCache.has(col)).join(', ');
}

export interface GetWorkOrdersOptions {
  limit?: number;
  offset?: number;
  includeDeleted?: boolean;
  includeArchived?: boolean;
  area?: string;
  contractorId?: string;
  installerName?: string;
  appointmentDate?: string;
  appointmentDateFrom?: string;
  appointmentDateTo?: string;
  lightweight?: boolean;
}

/**
 * Sanitizes free-text input used inside PostgREST `.or(...ilike...)` filters
 * to prevent filter-syntax injection via delimiters, wildcards, or quotes.
 */
function sanitizePostgrestIlikeTerm(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[,%()*\\"'`]/g, '');
}

/**
 * Sanitizes and safely quotes an exact-match value inside PostgREST `.or(...eq...)`.
 */
function sanitizePostgrestQuotedValue(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\r\n\0"\\]/g, '');
  if (!cleaned) return '""';
  if (/^[a-zA-Z0-9_.-]+$/.test(cleaned)) {
    return cleaned;
  }
  return `"${cleaned}"`;
}

/**
 * Fetches Work Orders from Supabase with flexible filtering.
 * When `lightweight: true`, avoids downloading heavy JSONB columns (`technical_report`, `work_sessions`, `kendala_reports`, etc.).
 * Automatically paginates in 1,000-row chunks when no explicit limit/offset is provided so older WOs beyond 1,000 rows are never silently truncated.
 */
export async function getWorkOrdersFromSupabase(options: GetWorkOrdersOptions = {}): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const buildBaseQuery = (selectCols: string) => {
    let query = client.from('work_orders').select(selectCols);
    if (!options.includeDeleted) {
      query = query.eq('is_deleted', false);
    }
    if (!options.includeArchived) {
      query = query.eq('is_archived', false);
    }
    if (options.area) {
      query = query.eq('area', options.area);
    }
    if (options.contractorId) {
      query = query.eq('contractor_id', options.contractorId);
    }
    if (options.installerName) {
      query = query.eq('installer_name', options.installerName);
    }
    if (options.appointmentDate) {
      query = query.eq('appointment_date', options.appointmentDate);
    }
    if (options.appointmentDateFrom) {
      query = query.gte('appointment_date', options.appointmentDateFrom);
    }
    if (options.appointmentDateTo) {
      query = query.lte('appointment_date', options.appointmentDateTo);
    }
    return query.order('created_at', { ascending: false }).order('id', { ascending: true });
  };

  try {
    const getActiveSelect = (forceWildcard = false) =>
      forceWildcard ? '*' : (options.lightweight ? getCompatWorkOrderListColumns() : '*');
    const hasExplicitLimit = typeof options.limit === 'number' && options.limit > 0;
    const hasExplicitOffset = typeof options.offset === 'number' && options.offset >= 0;

    if (hasExplicitLimit || hasExplicitOffset) {
      let forceWildcard = false;
      let data: any[] | null = null;
      let error: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        let query = buildBaseQuery(getActiveSelect(forceWildcard));
        if (hasExplicitOffset && hasExplicitLimit) {
          query = query.range(options.offset!, options.offset! + options.limit! - 1);
        } else if (hasExplicitLimit) {
          query = query.limit(options.limit!);
        }
        const res = await query;
        data = res.data as any;
        error = res.error;
        if (!error || !options.lightweight || !isMissingSchemaObjectError(error) || forceWildcard) {
          break;
        }
        const recorded = recordMissingWorkOrderColumn(error);
        if (!recorded) forceWildcard = true;
      }

      if (error) {
        const classified = classifySupabaseError(error);
        console.error('[Supabase DAL] getWorkOrders error:', classified.message);
        return { success: false, error: classified };
      }

      return { success: true, data: (data || []).map(postgresRowToTicket) };
    }

    // Unbounded read: paginate deterministically in 1,000-row chunks with exact count completeness guard
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 25;
    const allRows: any[] = [];
    let useFallbackColumns = false;
    let reachedCapWithFullChunk = false;

    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;

      let data: any[] | null = null;
      let error: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const res = await buildBaseQuery(getActiveSelect(useFallbackColumns)).range(start, end);
        data = res.data as any;
        error = res.error;
        if (!error || !options.lightweight || !isMissingSchemaObjectError(error) || useFallbackColumns) {
          break;
        }
        const recorded = recordMissingWorkOrderColumn(error);
        if (!recorded) useFallbackColumns = true;
      }

      if (error) {
        const classified = classifySupabaseError(error);
        console.error('[Supabase DAL] getWorkOrders chunk error:', classified.message);
        return { success: false, error: classified };
      }

      const rows = Array.isArray(data) ? data : [];
      allRows.push(...rows);
      if (rows.length < CHUNK_SIZE) {
        break;
      }
      if (chunkIdx === MAX_CHUNKS - 1) {
        reachedCapWithFullChunk = true;
      }
    }

    if (reachedCapWithFullChunk) {
      const probeIndex = MAX_CHUNKS * CHUNK_SIZE;
      const probeRes = await buildBaseQuery('id').range(probeIndex, probeIndex);
      if (probeRes.error) {
        const classified = classifySupabaseError(probeRes.error);
        return { success: false, error: classified };
      }
      if (Array.isArray(probeRes.data) && probeRes.data.length > 0) {
        return {
          success: false,
          error: {
            code: 'PAGINATION_LIMIT_EXCEEDED',
            message: `Pengambilan data Work Order melebihi batas pengaman ${probeIndex} record. Data tidak lengkap sehingga ringkasan KPI ditahan.`
          }
        };
      }
    }

    const mappedTickets = allRows.map(postgresRowToTicket);
    if (!options.includeDeleted && !options.includeArchived) {
      return { success: true, data: dedupeTicketsByCanonicalIdCanonical(mappedTickets) };
    }
    return { success: true, data: mappedTickets };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

export interface DbPaginatedWorkOrdersOptions extends GetWorkOrdersOptions {
  page?: number;
  limit?: number;
  contractor?: string;
  statusWOAgent?: string;
  statusWOInstaller?: string;
  search?: string;
  updatedSince?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  userRole?: string;
  userId?: string;
  userFirebaseUid?: string;
  userContractor?: string;
}

export interface DbPaginatedWorkOrdersResult {
  tickets: any[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  reportedTotal?: number;
  pagesFetched?: number;
  isComplete?: boolean;
  totalChangedDuringPagination?: boolean;
  completenessStatus?: 'COMPLETE' | 'INCOMPLETE';
  completenessWarning?: string;
  dedupeStats?: {
    rawRowsFetched: number;
    uniqueActiveCount: number;
    duplicatesRemoved: number;
    excludedOrInvalidCount: number;
  };
}

/**
 * True database-level paginated & filtered query against Supabase `work_orders` using `.range()` + `{ count: 'exact' }`.
 * Selects lightweight columns by default to prevent downloading heavy photo/JSON payloads during table browsing.
 */
export async function getWorkOrdersFromSupabasePaginated(
  options: DbPaginatedWorkOrdersOptions = {}
): Promise<SupabaseOpResult<DbPaginatedWorkOrdersResult>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const page = Math.max(1, Number(options.page || 1) || 1);
  const limit = Math.min(500, Math.max(1, Number(options.limit || 50) || 50));
  const offset = typeof options.offset === 'number' && options.offset >= 0
    ? options.offset
    : (page - 1) * limit;

  const sortColMap: Record<string, string> = {
    updatedAt: 'updated_at',
    createdAt: 'created_at',
    appointmentDate: 'appointment_date',
    woNumber: 'wo_number',
    customerName: 'customer_name',
    area: 'area',
    statusWOAgent: 'status_wo_agent',
    statusWOInstaller: 'status_wo_installer'
  };
  const orderCol = sortColMap[String(options.sortBy || 'updatedAt')] || 'updated_at';
  const ascending = options.sortDir === 'asc';

  const applyFilters = (baseQuery: any, useExtendedInstallerCols = true) => {
    let q = baseQuery;
    if (!options.includeDeleted) {
      q = q.eq('is_deleted', false);
    }
    if (!options.includeArchived) {
      q = q.eq('is_archived', false);
    }
    if (options.area && options.area.toLowerCase() !== 'all') {
      q = q.ilike('area', options.area.trim());
    }
    if (options.contractorId) {
      q = q.eq('contractor_id', options.contractorId.trim());
    }
    if (options.contractor && options.contractor.toLowerCase() !== 'all') {
      const cVal = sanitizePostgrestIlikeTerm(options.contractor);
      if (cVal) {
        q = q.or(`contractor_name.ilike.%${cVal}%,contactor_name.ilike.%${cVal}%`);
      }
    }
    if (options.installerName) {
      q = q.ilike('installer_name', options.installerName.trim());
    }
    if (options.appointmentDate) {
      q = q.eq('appointment_date', options.appointmentDate.trim());
    }
    if (options.appointmentDateFrom) {
      q = q.gte('appointment_date', options.appointmentDateFrom.trim());
    }
    if (options.appointmentDateTo) {
      q = q.lte('appointment_date', options.appointmentDateTo.trim());
    }
    if (options.statusWOAgent && options.statusWOAgent.toLowerCase() !== 'all') {
      q = q.ilike('status_wo_agent', options.statusWOAgent.trim());
    }
    if (options.statusWOInstaller && options.statusWOInstaller.toLowerCase() !== 'all') {
      q = q.ilike('status_wo_installer', options.statusWOInstaller.trim());
    }
    if (options.updatedSince) {
      q = q.gte('updated_at', options.updatedSince);
    }
    if (options.search && options.search.trim()) {
      const s = sanitizePostgrestIlikeTerm(options.search);
      if (s) {
        q = q.or(
          `wo_number.ilike.%${s}%,id_customer.ilike.%${s}%,customer_name.ilike.%${s}%,area.ilike.%${s}%,contractor_name.ilike.%${s}%,installer_name.ilike.%${s}%`
        );
      }
    }
    // DB-level role scoping pushdown (defense-in-depth alongside scopeTicketsForUser)
    if (options.userRole === 'installer' && options.userId) {
      const candidateUids = Array.from(
        new Set(
          [options.userId, options.userFirebaseUid]
            .map(v => String(v || '').trim())
            .filter(Boolean)
        )
      );
      const installerOrParts: string[] = [];
      for (const uid of candidateUids) {
        const safeUid = sanitizePostgrestQuotedValue(uid);
        if (useExtendedInstallerCols) {
          if (!missingWorkOrderColumnsCache.has('installer_id')) {
            installerOrParts.push(`installer_id.eq.${safeUid}`);
          }
          if (!missingWorkOrderColumnsCache.has('installer_user_id')) {
            installerOrParts.push(`installer_user_id.eq.${safeUid}`);
          }
          if (!missingWorkOrderColumnsCache.has('installer_uid')) {
            installerOrParts.push(`installer_uid.eq.${safeUid}`);
          }
          if (!missingWorkOrderColumnsCache.has('assigned_to_uid')) {
            installerOrParts.push(`assigned_to_uid.eq.${safeUid}`);
          }
          if (!missingWorkOrderColumnsCache.has('assigned_to_id')) {
            installerOrParts.push(`assigned_to_id.eq.${safeUid}`);
          }
        }
        installerOrParts.push(
          `payload->>installerId.eq.${safeUid}`,
          `payload->>installerUserId.eq.${safeUid}`,
          `payload->>installerUid.eq.${safeUid}`,
          `payload->>assignedToUid.eq.${safeUid}`,
          `payload->>assignedToId.eq.${safeUid}`
        );
      }
      if (installerOrParts.length > 0) {
        q = q.or(installerOrParts.join(','));
      }
    } else if (options.userRole === 'leader' && options.userContractor) {
      const lc = sanitizePostgrestIlikeTerm(options.userContractor);
      if (lc) {
        q = q.or(`contractor_name.ilike.%${lc}%,contactor_name.ilike.%${lc}%`);
      }
    }
    return q;
  };

  try {
    let useExtendedCols = !(
      missingWorkOrderColumnsCache.has('installer_id') &&
      missingWorkOrderColumnsCache.has('installer_uid') &&
      missingWorkOrderColumnsCache.has('assigned_to_uid')
    );
    let forceWildcardSelect = false;
    let data: any[] | null = null;
    let count: number | null = null;
    let error: any = null;

    for (let attempt = 0; attempt < 12; attempt++) {
      const selectCols =
        options.lightweight !== false
          ? forceWildcardSelect
            ? '*'
            : getCompatWorkOrderListColumns()
          : '*';
      let query = applyFilters(
        client.from('work_orders').select(selectCols, { count: 'exact' }),
        useExtendedCols
      );
      query = query.order(orderCol, { ascending }).order('id', { ascending: true }).range(offset, offset + limit - 1);

      const res = await query;
      data = res.data as any;
      count = res.count;
      error = res.error;
      if (!error || !isMissingSchemaObjectError(error)) {
        break;
      }
      const recorded = recordMissingWorkOrderColumn(error);
      if (
        recorded === 'installer_id' &&
        missingWorkOrderColumnsCache.has('installer_uid') &&
        missingWorkOrderColumnsCache.has('assigned_to_uid')
      ) {
        useExtendedCols = false;
      }
      if (!recorded) {
        if (forceWildcardSelect) break;
        forceWildcardSelect = true;
      }
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }

    const total = typeof count === 'number' ? count : (data || []).length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const tickets = (data || []).map(postgresRowToTicket);

    return {
      success: true,
      data: {
        tickets,
        total,
        page,
        limit,
        totalPages
      }
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Fetches ALL matching paginated installer work orders across pages (500 rows/page)
 * with strict completeness validation:
 * - Reads every declared page up to the safety guard (`MAX_PAGES = 50`, i.e. 25,000 rows by default).
 * - Tracks server `total` / `totalPages` drift dynamically across pages.
 * - Fails closed (`success: false`, `PAGINATION_LIMIT_EXCEEDED`) when `totalPages` exceeds `MAX_PAGES`
 *   so truncated snapshots are never treated as complete KPIs.
 * - Fails closed (`success: false`, `PAGINATION_INCOMPLETE`) on premature empty pages or when
 *   deduplicated accounted records are fewer than the latest server-reported total.
 * - Deduplicates records deterministically across pages via `dedupeTicketsWithDiagnosticsCanonical`.
 * - Propagates mid-pagination request errors without replacing them with 0.
 */
export async function getAllInstallerWorkOrdersFromSupabasePaginated(
  options: Omit<DbPaginatedWorkOrdersOptions, 'page' | 'limit' | 'offset'> = {},
  fetchPageFn: (opts: DbPaginatedWorkOrdersOptions) => Promise<SupabaseOpResult<DbPaginatedWorkOrdersResult>> = getWorkOrdersFromSupabasePaginated,
  config: { pageLimit?: number; maxPages?: number } = {}
): Promise<SupabaseOpResult<DbPaginatedWorkOrdersResult>> {
  const PAGE_LIMIT = Math.max(1, Number(config.pageLimit || 500) || 500);
  const MAX_PAGES = Math.max(1, Number(config.maxPages || 50) || 50);

  let firstRes: SupabaseOpResult<DbPaginatedWorkOrdersResult>;
  try {
    firstRes = await fetchPageFn({
      ...options,
      page: 1,
      limit: PAGE_LIMIT,
      offset: 0
    });
  } catch (err: any) {
    return {
      success: false,
      error: {
        code: 'PAGINATION_FETCH_ERROR',
        message: err?.message || 'Gagal memuat halaman pertama data Work Order Installer.'
      }
    };
  }
  if (!firstRes.success || !firstRes.data) {
    return firstRes;
  }

  const firstRows = Array.isArray(firstRes.data.tickets) ? firstRes.data.tickets : [];
  const rawRows: any[] = [...firstRows];
  let pagesFetched = 1;

  let latestReportedTotal =
    typeof firstRes.data.total === 'number' && Number.isFinite(firstRes.data.total)
      ? Math.max(0, firstRes.data.total)
      : firstRows.length;

  let declaredTotalPages = Math.max(
    1,
    Number(firstRes.data.totalPages || 0) || Math.ceil(latestReportedTotal / PAGE_LIMIT),
    Math.ceil(latestReportedTotal / PAGE_LIMIT)
  );
  let totalChangedDuringPagination = false;

  const buildPayload = (
    isComplete: boolean,
    completenessWarning?: string
  ): DbPaginatedWorkOrdersResult => {
    const deduped = dedupeTicketsWithDiagnosticsCanonical(rawRows);
    const duplicatesRemoved = deduped.stats.duplicateIdCount + deduped.stats.duplicateWoNumberCount;
    const excludedOrInvalidCount = deduped.stats.excludedCount + deduped.stats.invalidKeyCount;
    return {
      tickets: deduped.tickets,
      total: Math.max(latestReportedTotal, deduped.tickets.length),
      reportedTotal: latestReportedTotal,
      page: 1,
      limit: Math.max(PAGE_LIMIT, deduped.tickets.length),
      totalPages: isComplete ? 1 : declaredTotalPages,
      pagesFetched,
      isComplete,
      totalChangedDuringPagination,
      completenessStatus: isComplete ? 'COMPLETE' : 'INCOMPLETE',
      ...(completenessWarning ? { completenessWarning } : {}),
      dedupeStats: {
        rawRowsFetched: deduped.stats.inputCount,
        uniqueActiveCount: deduped.tickets.length,
        duplicatesRemoved,
        excludedOrInvalidCount
      }
    };
  };

  if (declaredTotalPages > MAX_PAGES) {
    const msg = `Data Work Order Installer melebihi batas pengaman pagination (${declaredTotalPages} halaman / ${latestReportedTotal} record, batas ${MAX_PAGES} halaman / ${MAX_PAGES * PAGE_LIMIT} record).`;
    return {
      success: false,
      error: {
        code: 'PAGINATION_LIMIT_EXCEEDED',
        message: msg
      },
      data: buildPayload(false, msg)
    };
  }

  let prematureEmptyPage: number | null = null;

  for (let currentPage = 2; currentPage <= declaredTotalPages; currentPage++) {
    if (currentPage > MAX_PAGES) {
      const msg = `Data Work Order Installer melebihi batas pengaman pagination saat berjalan (${declaredTotalPages} halaman / ${latestReportedTotal} record, batas ${MAX_PAGES} halaman).`;
      return {
        success: false,
        error: {
          code: 'PAGINATION_LIMIT_EXCEEDED',
          message: msg
        },
        data: buildPayload(false, msg)
      };
    }

    let nextRes: SupabaseOpResult<DbPaginatedWorkOrdersResult>;
    try {
      nextRes = await fetchPageFn({
        ...options,
        page: currentPage,
        limit: PAGE_LIMIT,
        offset: (currentPage - 1) * PAGE_LIMIT
      });
    } catch (err: any) {
      return {
        success: false,
        error: {
          code: 'PAGINATION_FETCH_ERROR',
          message: err?.message || `Gagal memuat halaman ${currentPage} data Work Order Installer.`
        }
      };
    }

    if (!nextRes.success || !nextRes.data) {
      return nextRes;
    }

    pagesFetched++;

    if (typeof nextRes.data.total === 'number' && Number.isFinite(nextRes.data.total)) {
      const pageTotal = Math.max(0, nextRes.data.total);
      if (pageTotal !== latestReportedTotal) {
        totalChangedDuringPagination = true;
        latestReportedTotal = pageTotal;
      }
    }

    const nextDeclaredTotalPages = Math.max(
      1,
      Number(nextRes.data.totalPages || 0) || Math.ceil(latestReportedTotal / PAGE_LIMIT),
      Math.ceil(latestReportedTotal / PAGE_LIMIT)
    );
    if (nextDeclaredTotalPages > declaredTotalPages) {
      declaredTotalPages = nextDeclaredTotalPages;
      if (declaredTotalPages > MAX_PAGES) {
        const msg = `Total data Work Order Installer bertambah melampaui batas pengaman pagination (${declaredTotalPages} halaman / ${latestReportedTotal} record, batas ${MAX_PAGES} halaman).`;
        return {
          success: false,
          error: {
            code: 'PAGINATION_LIMIT_EXCEEDED',
            message: msg
          },
          data: buildPayload(false, msg)
        };
      }
    }

    const rows = Array.isArray(nextRes.data.tickets) ? nextRes.data.tickets : [];
    if (rows.length === 0) {
      if (currentPage < declaredTotalPages) {
        prematureEmptyPage = currentPage;
        break;
      }
      // Empty final page is acceptable only if collected records satisfy latestReportedTotal (validated below)
      break;
    }

    rawRows.push(...rows);
  }

  const deduped = dedupeTicketsWithDiagnosticsCanonical(rawRows);
  const accountedCount = deduped.tickets.length + deduped.stats.excludedCount;

  if (prematureEmptyPage !== null && accountedCount < latestReportedTotal) {
    const msg = `Halaman kosong tak terduga pada halaman ${prematureEmptyPage} dari ${declaredTotalPages} (diterima ${accountedCount} dari ${latestReportedTotal} record).`;
    return {
      success: false,
      error: {
        code: 'PAGINATION_INCOMPLETE',
        message: msg
      },
      data: buildPayload(false, msg)
    };
  }

  if (latestReportedTotal > 0 && accountedCount < latestReportedTotal) {
    const msg = `Data Work Order Installer tidak lengkap: diterima ${accountedCount} record unik/terklasifikasi dari total ${latestReportedTotal} record yang dilaporkan server${totalChangedDuringPagination ? ' (total berubah selama pagination)' : ''}.`;
    return {
      success: false,
      error: {
        code: 'PAGINATION_INCOMPLETE',
        message: msg
      },
      data: buildPayload(false, msg)
    };
  }

  const warning = totalChangedDuringPagination
    ? `Total record server berubah selama pagination; seluruh ${latestReportedTotal} record terbaru telah terverifikasi.`
    : undefined;

  return {
    success: true,
    data: buildPayload(true, warning)
  };
}

export async function getWorkOrdersByImportJobFromSupabase(
  jobId: string,
  options: { limit?: number; offset?: number } = {}
): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanJobId = String(jobId || '').trim();
  if (!cleanJobId) {
    return { success: false, error: { code: 'INVALID_JOB_ID', message: 'Job ID import tidak valid.' } };
  }

  const maxRows = Math.min(5000, Math.max(1, Number(options.limit || 3000) || 3000));
  const startOffset = Math.max(0, Number(options.offset || 0) || 0);
  const rangeStartPrefix = `${cleanJobId}_b`;
  const rangeEndPrefix = `${cleanJobId}_c`;
  const safePrefix = sanitizePostgrestIlikeTerm(rangeStartPrefix);
  const chunkSize = 1000;
  const collected: any[] = [];
  let forceWildcardSelect = false;

  try {
    let offset = startOffset;
    while (collected.length < maxRows) {
      const fetchSize = Math.min(chunkSize, maxRows - collected.length);
      let pageData: any[] | null = null;
      let pageError: any = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        const selectCols = forceWildcardSelect ? '*' : getCompatWorkOrderListColumns();
        let query = client
          .from('work_orders')
          .select(selectCols)
          .eq('is_deleted', false)
          .eq('is_archived', false);

        if (!missingWorkOrderColumnsCache.has('import_batch_id')) {
          query = query.gte('import_batch_id', rangeStartPrefix).lt('import_batch_id', rangeEndPrefix);
        } else {
          query = query.ilike('payload->>importBatchId', `${safePrefix}%`);
        }

        const res = await query
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true })
          .range(offset, offset + fetchSize - 1);

        pageData = res.data as any;
        pageError = res.error;
        if (!pageError || !isMissingSchemaObjectError(pageError)) {
          break;
        }
        const recorded = recordMissingWorkOrderColumn(pageError);
        if (!recorded) {
          if (forceWildcardSelect) break;
          forceWildcardSelect = true;
        }
      }

      if (pageError) {
        return { success: false, error: classifySupabaseError(pageError) };
      }

      const rows = Array.isArray(pageData) ? pageData : [];
      collected.push(...rows.map(postgresRowToTicket));
      if (rows.length < fetchSize) {
        break;
      }
      offset += rows.length;
    }

    return { success: true, data: collected };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Phase 1 Critical Serializer: strips heavy photo/history/nested JSON blobs
 * while keeping all Priority 1 identity, schedule, contractor, status, and filter fields intact.
 */
export function stripHeavyFieldsForCriticalPhase(ticket: any): any {
  if (!ticket || typeof ticket !== 'object') return ticket;
  const lightTechReport = ticket.technicalReport
    ? {
        id: ticket.technicalReport.id,
        ticketId: ticket.technicalReport.ticketId,
        mainCategory: ticket.technicalReport.mainCategory,
        rootCause: ticket.technicalReport.rootCause,
        workResult: ticket.technicalReport.workResult,
        opticalPowerDbm: ticket.technicalReport.opticalPowerDbm,
        submittedBy: ticket.technicalReport.submittedBy,
        submittedAt: ticket.technicalReport.submittedAt,
        verifiedByDispatch: ticket.technicalReport.verifiedByDispatch,
        verifiedAt: ticket.technicalReport.verifiedAt,
        verifiedBy: ticket.technicalReport.verifiedBy,
        verifiedById: ticket.technicalReport.verifiedById,
        verificationNotes: ticket.technicalReport.verificationNotes
      }
    : undefined;

  return {
    ...ticket,
    technicalReport: lightTechReport,
    customerSignatureUrl: undefined,
    assignmentHistory: undefined,
    locationHistory: undefined,
    workSessions: undefined,
    progressReports: Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0
      ? [ticket.progressReports[0]]
      : [],
    payload: undefined,
    _isCriticalPartial: true
  };
}

export interface PaginatedWorkOrdersOptions extends GetWorkOrdersOptions {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  search?: string;
  contractor?: string;
  statusWOAgent?: string;
  statusWOInstaller?: string;
  statusWhatsApp?: string;
  approvalStatus?: string;
  category?: string;
  updatedSince?: string;
}

/**
 * Fetches Work Orders updated since an ISO timestamp for efficient delta sync.
 * Paginates cleanly in 1,000-row chunks so bulk imports (>500 WOs) are never truncated on delta sync.
 */
export async function getWorkOrdersUpdatedSinceFromSupabase(
  sinceIso: string
): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 10;
    const allRows: any[] = [];
    let useFallbackColumns = false;

    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;

      let data: any[] | null = null;
      let error: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const cols = useFallbackColumns ? '*' : getCompatWorkOrderListColumns();
        const res = await client
          .from('work_orders')
          .select(cols)
          .gte('updated_at', sinceIso)
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true })
          .range(start, end);
        data = res.data as any;
        error = res.error;
        if (!error || !isMissingSchemaObjectError(error) || useFallbackColumns) {
          break;
        }
        const recorded = recordMissingWorkOrderColumn(error);
        if (!recorded) useFallbackColumns = true;
      }

      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }

      const rows = Array.isArray(data) ? data : [];
      allRows.push(...rows);
      if (rows.length < CHUNK_SIZE) {
        break;
      }
    }

    return { success: true, data: allRows.map(postgresRowToTicket) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Lightweight query for Work Order IDs soft-deleted since a delta timestamp.
 * Avoids downloading all active/archived rows with SELECT * on every polling tick.
 */
export async function getDeletedWorkOrderIdsSinceFromSupabase(
  sinceIso: string
): Promise<SupabaseOpResult<string[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 10;
    const allIds: string[] = [];

    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;
      const { data, error } = await client
        .from('work_orders')
        .select('id')
        .eq('is_deleted', true)
        .gte('updated_at', sinceIso)
        .order('id', { ascending: true })
        .range(start, end);

      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }
      const rows = Array.isArray(data) ? data : [];
      rows.forEach((r: any) => {
        if (r?.id) allIds.push(String(r.id));
      });
      if (rows.length < CHUNK_SIZE) {
        break;
      }
    }
    return {
      success: true,
      data: allIds
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Lightweight query for active work order scope metadata used in delta message sync.
 */
export async function getScopedActiveWorkOrderHeadsFromSupabase(): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 25;
    const allRows: any[] = [];

    const HEAD_COLUMNS = [
      'id',
      'wo_number',
      'contractor_id',
      'contractor_name',
      'contactor_name',
      'area',
      'appointment_date',
      'check_in_at',
      'check_out_at',
      'work_session_status',
      'status_wo_agent',
      'status_wo_installer',
      'approval_status',
      'ticket_result',
      'closed_at',
      'installer_id',
      'installer_uid',
      'assigned_to_uid',
      'installer_name',
      'leader_name',
      'corlap_name',
      'is_deleted',
      'is_archived',
      'payload'
    ];

    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;
      let data: any[] | null = null;
      let error: any = null;
      let forceWildcard = false;

      for (let attempt = 0; attempt < 6; attempt++) {
        const activeCols = forceWildcard
          ? '*'
          : HEAD_COLUMNS.filter(c => !missingWorkOrderColumnsCache.has(c)).join(', ');
        const res = await client
          .from('work_orders')
          .select(activeCols)
          .eq('is_deleted', false)
          .eq('is_archived', false)
          .order('id', { ascending: true })
          .range(start, end);
        data = res.data as any;
        error = res.error;
        if (!error || !isMissingSchemaObjectError(error) || forceWildcard) {
          break;
        }
        const recorded = recordMissingWorkOrderColumn(error);
        if (!recorded) forceWildcard = true;
      }

      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }
      const rows = Array.isArray(data) ? data : [];
      allRows.push(...rows);
      if (rows.length < CHUNK_SIZE) {
        break;
      }
    }

    return {
      success: true,
      data: allRows.map((row: any) => {
        const p = row?.payload && typeof row.payload === 'object' ? row.payload : {};
        return {
          id: String(row.id),
          woNumber: row.wo_number,
          contractorId: row.contractor_id || undefined,
          contractorName: row.contractor_name || row.contactor_name || '',
          contactorName: row.contactor_name || row.contractor_name || '',
          area: row.area || '',
          appointmentDate: row.appointment_date || p.appointmentDate || p.appointment_date || undefined,
          checkInAt: row.check_in_at || p.checkInAt || undefined,
          checkOutAt: row.check_out_at || p.checkOutAt || undefined,
          workSessionStatus: row.work_session_status || p.workSessionStatus || undefined,
          workSessions: Array.isArray(p.workSessions) ? p.workSessions : undefined,
          statusWOAgent: row.status_wo_agent || p.statusWOAgent || undefined,
          statusWOInstaller: row.status_wo_installer || p.statusWOInstaller || undefined,
          approvalStatus: row.approval_status || p.approvalStatus || undefined,
          ticketResult: row.ticket_result || p.ticketResult || undefined,
          closedAt: row.closed_at || p.closedAt || undefined,
          installerId: p.installerId || row.installer_id || undefined,
          installerUid: p.installerUid || row.installer_uid || undefined,
          assignedToUid: p.assignedToUid || row.assigned_to_uid || undefined,
          installerName: row.installer_name || undefined,
          leaderName: row.leader_name || undefined,
          corlapName: row.corlap_name || undefined,
          isDeleted: Boolean(row.is_deleted),
          isArchived: Boolean(row.is_archived)
        };
      })
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export interface GetClassifiedWorkOrdersOptions extends GetWorkOrdersOptions {
  classification?: WoClassification;
  referenceDateWIB?: string;
}

/**
 * Fetches classified Work Orders from the database-side Asia/Jakarta view
 * (`v_work_orders_classified`) when available and matching live WIB date,
 * gracefully falling back to `work_orders` + `woClassificationService` if the
 * migration view has not been applied yet or an overridden WIB reference date is requested.
 */
export async function getClassifiedWorkOrdersFromSupabase(
  options: GetClassifiedWorkOrdersOptions = {}
): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const liveJakartaToday = getJakartaDateStringServer();
  const refDate = options.referenceDateWIB || liveJakartaToday;
  const canUseLiveView = refDate === liveJakartaToday && !options.includeDeleted && !options.includeArchived;

  if (canUseLiveView) {
    try {
      const buildViewQuery = () => {
        let q = client.from('v_work_orders_classified').select('*');
        if (options.classification) {
          q = q.eq('wo_classification', options.classification);
        }
        if (options.area) {
          q = q.eq('area', options.area);
        }
        if (options.contractorId) {
          q = q.eq('contractor_id', options.contractorId);
        }
        if (options.installerName) {
          q = q.eq('installer_name', options.installerName);
        }
        if (options.appointmentDate) {
          q = q.eq('appointment_date', options.appointmentDate);
        }
        if (options.classification === 'OVERDUE') {
          q = q.order('appointment_date', { ascending: true }).order('id', { ascending: true });
        } else {
          q = q.order('created_at', { ascending: false }).order('id', { ascending: true });
        }
        return q;
      };

      if (typeof options.limit === 'number' && options.limit > 0) {
        const start = typeof options.offset === 'number' && options.offset >= 0 ? options.offset : 0;
        const { data, error } = await buildViewQuery().range(start, start + options.limit - 1);
        if (!error) {
          const tickets = (data || []).map((row: any) => attachClassificationMetadata(postgresRowToTicket(row), refDate));
          return { success: true, data: tickets };
        }
        const code = String((error as any)?.code || '');
        const msg = String((error as any)?.message || '');
        const viewMissing =
          code === '42P01' || code === 'PGRST205' || msg.toLowerCase().includes('v_work_orders_classified');
        if (!viewMissing) {
          const classified = classifySupabaseError(error);
          console.error('[Supabase DAL] v_work_orders_classified query failed:', classified.message);
        }
      } else {
        // Unbounded read: paginate in 1,000-row chunks so >1,000 overdue WOs are never silently truncated
        const CHUNK_SIZE = 1000;
        const MAX_CHUNKS = 25;
        const allViewRows: any[] = [];
        let viewError: any = null;
        for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
          const start = chunkIdx * CHUNK_SIZE;
          const end = start + CHUNK_SIZE - 1;
          const { data, error } = await buildViewQuery().range(start, end);
          if (error) {
            viewError = error;
            break;
          }
          const rows = Array.isArray(data) ? data : [];
          allViewRows.push(...rows);
          if (rows.length < CHUNK_SIZE) break;
        }
        if (!viewError) {
          const tickets = allViewRows.map((row: any) => attachClassificationMetadata(postgresRowToTicket(row), refDate));
          return { success: true, data: tickets };
        }
        const code = String((viewError as any)?.code || '');
        const msg = String((viewError as any)?.message || '');
        const viewMissing =
          code === '42P01' || code === 'PGRST205' || msg.toLowerCase().includes('v_work_orders_classified');
        if (!viewMissing) {
          const classified = classifySupabaseError(viewError);
          console.error('[Supabase DAL] v_work_orders_classified paginated query failed:', classified.message);
        }
      }
    } catch {
      // Fallback transparently to base table below
    }
  }

  const baseRes = await getWorkOrdersFromSupabase(options);
  if (!baseRes.success) return baseRes;

  const enriched = (baseRes.data || [])
    .map(t => attachClassificationMetadata(t, refDate))
    .filter(t => (!options.classification ? true : classifyWorkOrderServer(t, refDate).classification === options.classification));

  return { success: true, data: enriched };
}

export interface DbCursorWorkOrdersOptions extends DbPaginatedWorkOrdersOptions {
  cursorCreatedAt?: string;
  cursorId?: string;
}

export interface DbCursorWorkOrdersResult {
  tickets: any[];
  limit: number;
  hasMore: boolean;
  nextCursor: { createdAt: string; id: string } | null;
}

/**
 * Deterministic keyset/cursor pagination ordered by `(created_at DESC, id ASC)` backed by
 * `idx_work_orders_active_keyset` so exports scale to 10,000+ Work Orders with O(1) seek cost
 * and zero duplicates or missed rows across concurrent mutations.
 */
export async function getWorkOrdersCursorPageFromSupabase(
  options: DbCursorWorkOrdersOptions = {}
): Promise<SupabaseOpResult<DbCursorWorkOrdersResult>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const limit = Math.min(1000, Math.max(1, Number(options.limit || 500) || 500));
  const fetchLimit = limit + 1;

  const applyFilters = (baseQuery: any, useExtendedInstallerCols = true) => {
    let q = baseQuery;
    if (!options.includeDeleted) {
      q = q.eq('is_deleted', false);
    }
    if (!options.includeArchived) {
      q = q.eq('is_archived', false);
    }
    if (options.area && options.area.toLowerCase() !== 'all') {
      q = q.ilike('area', options.area.trim());
    }
    if (options.contractorId) {
      q = q.eq('contractor_id', options.contractorId.trim());
    }
    if (options.contractor && options.contractor.toLowerCase() !== 'all') {
      const cVal = sanitizePostgrestIlikeTerm(options.contractor);
      if (cVal) {
        q = q.or(`contractor_name.ilike.%${cVal}%,contactor_name.ilike.%${cVal}%`);
      }
    }
    if (options.installerName) {
      q = q.ilike('installer_name', options.installerName.trim());
    }
    if (options.appointmentDate) {
      q = q.eq('appointment_date', options.appointmentDate.trim());
    }
    if (options.appointmentDateFrom) {
      q = q.gte('appointment_date', options.appointmentDateFrom.trim());
    }
    if (options.appointmentDateTo) {
      q = q.lte('appointment_date', options.appointmentDateTo.trim());
    }
    if (options.statusWOAgent && options.statusWOAgent.toLowerCase() !== 'all') {
      q = q.ilike('status_wo_agent', options.statusWOAgent.trim());
    }
    if (options.statusWOInstaller && options.statusWOInstaller.toLowerCase() !== 'all') {
      q = q.ilike('status_wo_installer', options.statusWOInstaller.trim());
    }
    if (options.search && options.search.trim()) {
      const s = sanitizePostgrestIlikeTerm(options.search);
      if (s) {
        q = q.or(
          `wo_number.ilike.%${s}%,id_customer.ilike.%${s}%,customer_name.ilike.%${s}%,area.ilike.%${s}%,contractor_name.ilike.%${s}%,installer_name.ilike.%${s}%`
        );
      }
    }
    if (options.userRole === 'installer' && options.userId) {
      const candidateUids = Array.from(
        new Set([options.userId, options.userFirebaseUid].map(v => String(v || '').trim()).filter(Boolean))
      );
      const installerOrParts: string[] = [];
      for (const uid of candidateUids) {
        const safeUid = sanitizePostgrestQuotedValue(uid);
        if (useExtendedInstallerCols) {
          if (!missingWorkOrderColumnsCache.has('installer_id')) installerOrParts.push(`installer_id.eq.${safeUid}`);
          if (!missingWorkOrderColumnsCache.has('installer_uid')) installerOrParts.push(`installer_uid.eq.${safeUid}`);
          if (!missingWorkOrderColumnsCache.has('assigned_to_uid')) installerOrParts.push(`assigned_to_uid.eq.${safeUid}`);
        }
        installerOrParts.push(`payload->>installerId.eq.${safeUid}`, `payload->>installerUid.eq.${safeUid}`);
      }
      if (installerOrParts.length > 0) q = q.or(installerOrParts.join(','));
    } else if (options.userRole === 'leader' && options.userContractor) {
      const lc = sanitizePostgrestIlikeTerm(options.userContractor);
      if (lc) q = q.or(`contractor_name.ilike.%${lc}%,contactor_name.ilike.%${lc}%`);
    }

    if (options.cursorCreatedAt && options.cursorId) {
      const safeTs = sanitizePostgrestQuotedValue(options.cursorCreatedAt);
      const safeId = sanitizePostgrestQuotedValue(options.cursorId);
      q = q.or(`created_at.lt.${safeTs},and(created_at.eq.${safeTs},id.gt.${safeId})`);
    } else if (options.cursorId) {
      q = q.gt('id', options.cursorId);
    }

    return q;
  };

  try {
    let useExtendedCols = !(
      missingWorkOrderColumnsCache.has('installer_id') &&
      missingWorkOrderColumnsCache.has('installer_uid') &&
      missingWorkOrderColumnsCache.has('assigned_to_uid')
    );
    let forceWildcardSelect = false;
    let data: any[] | null = null;
    let error: any = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const selectCols = forceWildcardSelect ? '*' : getCompatWorkOrderListColumns();
      const query = applyFilters(client.from('work_orders').select(selectCols), useExtendedCols)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .limit(fetchLimit);

      const res = await query;
      data = res.data as any;
      error = res.error;
      if (!error || !isMissingSchemaObjectError(error)) break;
      const recorded = recordMissingWorkOrderColumn(error);
      if (
        recorded === 'installer_id' &&
        missingWorkOrderColumnsCache.has('installer_uid') &&
        missingWorkOrderColumnsCache.has('assigned_to_uid')
      ) {
        useExtendedCols = false;
      }
      if (!recorded) {
        if (forceWildcardSelect) break;
        forceWildcardSelect = true;
      }
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }

    const rows = Array.isArray(data) ? data : [];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
    const tickets = pageRows.map(postgresRowToTicket);

    return {
      success: true,
      data: {
        tickets,
        limit,
        hasMore,
        nextCursor:
          hasMore && lastRow?.id && lastRow?.created_at
            ? { createdAt: String(lastRow.created_at), id: String(lastRow.id) }
            : null
      }
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function searchWorkOrdersInSupabase(options: {
  query: string;
  includeDeleted?: boolean;
  limit?: number;
}): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const safeTerm = sanitizePostgrestIlikeTerm(options.query || '');
  if (!safeTerm) {
    return { success: true, data: [] };
  }
  const limit = Math.min(200, Math.max(1, Number(options.limit || 100) || 100));

  try {
    let forceWildcardSelect = false;
    let data: any[] | null = null;
    let error: any = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const selectCols = forceWildcardSelect ? '*' : getCompatWorkOrderListColumns();
      let q = client
        .from('work_orders')
        .select(selectCols)
        .or(`wo_number.ilike.%${safeTerm}%,work_order_number.ilike.%${safeTerm}%,id_customer.ilike.%${safeTerm}%,customer_id.ilike.%${safeTerm}%`)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .limit(limit);
      if (!options.includeDeleted) {
        q = q.eq('is_deleted', false);
      }
      const res = await q;
      data = res.data as any;
      error = res.error;
      if (!error || !isMissingSchemaObjectError(error)) break;
      const recorded = recordMissingWorkOrderColumn(error);
      if (!recorded) {
        if (forceWildcardSelect) break;
        forceWildcardSelect = true;
      }
    }
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: (data || []).map(postgresRowToTicket) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function selectActiveWorkOrdersByInFilterCompat(
  client: any,
  column: 'wo_number' | 'id_customer' | 'customer_id',
  values: string[]
): Promise<{ data: Record<string, any>[]; error: any }> {
  if (!values || values.length === 0) return { data: [], error: null };
  let forceWildcard = false;
  let lastError: any = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const selectCols = forceWildcard ? '*' : getCompatWorkOrderListColumns();
    const res = await client
      .from('work_orders')
      .select(selectCols)
      .eq('is_deleted', false)
      .eq('is_archived', false)
      .in(column, values);
    if (!res.error) {
      return { data: Array.isArray(res.data) ? res.data : [], error: null };
    }
    lastError = res.error;
    if (!isMissingSchemaObjectError(res.error)) break;
    const recorded = recordMissingWorkOrderColumn(res.error);
    if (!recorded) {
      if (forceWildcard) break;
      forceWildcard = true;
    }
  }
  return { data: [], error: lastError };
}

/**
 * Fetches Work Orders updated since the start of the operational WIB day (`00:00:00+07:00`)
 * for Ticket MyRepublic Daily Approval Monitoring.
 * Uses DB-level `is_deleted = false`, `is_archived = false`, and `updated_at >= startUtcIso`
 * pushdown + deterministic 1,000-row chunked pagination so large historical tables are never scanned.
 */
export async function getTicketMyRepublicDailyCandidatesFromSupabase(options: {
  startUtcIso: string;
  includeDeleted?: boolean;
  includeArchived?: boolean;
}): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  try {
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 20;
    const allRows: any[] = [];

    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;

      let query = client.from('work_orders').select('*');
      if (!options.includeDeleted) {
        query = query.eq('is_deleted', false);
      }
      if (!options.includeArchived) {
        query = query.eq('is_archived', false);
      }
      if (options.startUtcIso) {
        query = query.gte('updated_at', options.startUtcIso);
      }

      const { data, error } = await query
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true })
        .range(start, end);

      if (error) {
        const classified = classifySupabaseError(error);
        console.error('[Supabase DAL] getTicketMyRepublicDailyCandidates error:', classified.message);
        return { success: false, error: classified };
      }

      const rows = Array.isArray(data) ? data : [];
      allRows.push(...rows);
      if (rows.length < CHUNK_SIZE) {
        break;
      }
    }

    return { success: true, data: allRows.map(postgresRowToTicket) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Fetches active non-deleted, non-archived Work Orders excluding explicit 'Unassigned'
 * rows for Ticket MyRepublic -> WO Assigned tab using lightweight list columns
 * and deterministic 1,000-row chunked pagination.
 */
export async function getTicketMyRepublicAssignedCandidatesFromSupabase(options: {
  includeDeleted?: boolean;
  includeArchived?: boolean;
} = {}): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  try {
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 50;
    const allRows: any[] = [];
    let forceWildcardSelect = false;

    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;

      let data: any[] | null = null;
      let error: any = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        const selectCols = forceWildcardSelect ? '*' : getCompatWorkOrderListColumns();
        let query = client.from('work_orders').select(selectCols);
        if (!options.includeDeleted) {
          query = query.eq('is_deleted', false);
        }
        if (!options.includeArchived) {
          query = query.eq('is_archived', false);
        }
        query = query.or('status_wo_installer.is.null,status_wo_installer.neq.Unassigned');

        const res = await query
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true })
          .range(start, end);

        data = res.data as any;
        error = res.error;
        if (!error || !isMissingSchemaObjectError(error) || forceWildcardSelect) {
          break;
        }
        const recorded = recordMissingWorkOrderColumn(error);
        if (!recorded) {
          forceWildcardSelect = true;
        }
      }

      if (error) {
        const classified = classifySupabaseError(error);
        console.error('[Supabase DAL] getTicketMyRepublicAssignedCandidates error:', classified.message);
        return { success: false, error: classified };
      }

      const rows = Array.isArray(data) ? data : [];
      allRows.push(...rows);
      if (rows.length < CHUNK_SIZE) {
        break;
      }
    }

    return { success: true, data: allRows.map(postgresRowToTicket) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Fetches a single Work Order by ID.
 */
export async function getWorkOrderByIdFromSupabase(id: string): Promise<SupabaseOpResult<any | null>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID Work Order wajib diisi.' } };
  }

  try {
    const { data, error } = await client
      .from('work_orders')
      .select('*')
      .eq('id', id.trim())
      .maybeSingle();

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    return { success: true, data: data ? postgresRowToTicket(data) : null };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Fetches a single Work Order by WO Number.
 * Searches with case-insensitive whitespace-trimmed query.
 */
export async function getWorkOrderByWoNumberFromSupabase(
  woNumber: string,
  options: { includeDeleted?: boolean } = {}
): Promise<SupabaseOpResult<any | null>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const cleanWo = normalizeWoNumber(woNumber);
  if (!cleanWo) {
    return { success: false, error: { code: 'INVALID_WO', message: 'Nomor WO kosong atau tidak valid.' } };
  }

  try {
    let query = client
      .from('work_orders')
      .select('*')
      .ilike('wo_number', cleanWo);

    if (!options.includeDeleted) {
      query = query.eq('is_deleted', false);
    }

    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    return { success: true, data: data ? postgresRowToTicket(data) : null };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Fetches a single Work Order by ID or WO Number from Supabase.
 */
export async function getWorkOrderByIdOrWoNumberFromSupabase(
  identifier: string,
  options: { includeDeleted?: boolean } = {}
): Promise<SupabaseOpResult<any | null>> {
  if (!identifier || typeof identifier !== 'string' || !identifier.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID atau Nomor WO wajib diisi.' } };
  }
  const clean = identifier.trim();
  const byId = await getWorkOrderByIdFromSupabase(clean);
  if (byId.success && byId.data) {
    if (!options.includeDeleted && byId.data.isDeleted) {
      // Check if an active re-imported WO exists with the same WO number; otherwise treat as deleted (not found)
      const woCandidate = byId.data.woNumber ? String(byId.data.woNumber).trim() : '';
      if (woCandidate) {
        const byActiveWo = await getWorkOrderByWoNumberFromSupabase(woCandidate, { includeDeleted: false });
        if (byActiveWo.success && byActiveWo.data) {
          return byActiveWo;
        }
      }
      return { success: true, data: null };
    }
    return byId;
  }
  return await getWorkOrderByWoNumberFromSupabase(clean, options);
}

/**
 * Batch fetches Work Orders by WO Numbers (and optional internal IDs) in chunked `.in(...)` queries
 * to avoid N+1 Supabase roundtrips during Overdue Import validation and batch operations.
 */
export async function getWorkOrdersByWoNumbersInSupabase(
  woNumbers: string[],
  options: { includeDeleted?: boolean; woIds?: string[] } = {}
): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const variantSet = new Set<string>();
  for (const raw of woNumbers || []) {
    const clean = normalizeWoNumber(raw);
    if (!clean) continue;
    variantSet.add(clean);
    variantSet.add(clean.toUpperCase());
    variantSet.add(clean.toLowerCase());
  }

  const idSet = new Set<string>();
  for (const rawId of options.woIds || []) {
    const cleanId = String(rawId || '').trim();
    if (cleanId) idSet.add(cleanId);
  }

  if (variantSet.size === 0 && idSet.size === 0) {
    return { success: true, data: [] };
  }

  try {
    const byId = new Map<string, any>();
    const variants = Array.from(variantSet);
    const BATCH = 120;

    for (let i = 0; i < variants.length; i += BATCH) {
      const slice = variants.slice(i, i + BATCH);
      let query = client.from('work_orders').select('*').in('wo_number', slice);
      if (!options.includeDeleted) {
        query = query.eq('is_deleted', false);
      }
      const { data, error } = await query;
      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }
      for (const row of data || []) {
        const ticket = postgresRowToTicket(row);
        if (ticket?.id) byId.set(String(ticket.id), ticket);
      }
    }

    const ids = Array.from(idSet);
    for (let i = 0; i < ids.length; i += BATCH) {
      const slice = ids.slice(i, i + BATCH);
      let query = client.from('work_orders').select('*').in('id', slice);
      if (!options.includeDeleted) {
        query = query.eq('is_deleted', false);
      }
      const { data, error } = await query;
      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }
      for (const row of data || []) {
        const ticket = postgresRowToTicket(row);
        if (ticket?.id) byId.set(String(ticket.id), ticket);
      }
    }

    return { success: true, data: Array.from(byId.values()) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Inserts a single Work Order into Supabase.
 */
export async function insertWorkOrderToSupabase(ticket: any): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!ticket) {
    return { success: false, error: { code: 'INVALID_DATA', message: 'Data tiket Work Order kosong.' } };
  }

  const rawWo = ticket.woNumber || ticket.workOrderNumber;
  const normWo = normalizeWoNumber(rawWo);
  if (!normWo) {
    return { success: false, error: { code: 'INVALID_WO', message: 'Nomor WO wajib disertakan.' } };
  }

  try {
    let compatRow = stripMissingWorkOrderOptionalColumns(ticketToPostgresRow(ticket));
    let data: any = null;
    let error: any = null;

    for (let attempt = 0; attempt <= WORK_ORDER_OPTIONAL_COMPAT_COLS.length; attempt++) {
      const res = await client
        .from('work_orders')
        .insert([compatRow])
        .select('*')
        .single();
      data = res.data;
      error = res.error;
      if (!error || !isMissingSchemaObjectError(error)) {
        break;
      }
      const missingCol = recordMissingWorkOrderColumn(error);
      if (!missingCol || !(missingCol in compatRow) || (!WORK_ORDER_OPTIONAL_COMPAT_SET.has(missingCol) && missingCol !== 'payload')) {
        if (!missingCol || !(missingCol in compatRow)) break;
      }
      if (missingCol === 'payload') break;
      compatRow = stripMissingWorkOrderOptionalColumns(compatRow, [missingCol]);
    }

    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] insertWorkOrder error:', classified.message);
      return { success: false, error: classified };
    }

    return { success: true, data: postgresRowToTicket(data) };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Hardened Partial Update of a Work Order in Supabase.
 * - Validates date format when date is sent; returns validation error on invalid date instead of converting to null.
 * - Does not wipe out existing dates when input is invalid.
 * - Allows explicit date clearing only if caller explicitly passes null or empty string.
 * - Updates ONLY columns that are explicitly provided in `updates`.
 * - Never turns unprovided columns into null.
 * - Never modifies appointment_date if not explicitly changed.
 * - Never modifies statuses automatically.
 * - Safely merges payload and additional_fields without overwriting untouched data.
 */
export async function updateWorkOrderInSupabase(
  id: string,
  updates: Record<string, any>,
  options: { existingRow?: any; preloadedExistingTicket?: any } = {}
): Promise<SupabaseOpResult<any>> {
  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID Work Order wajib diisi.' } };
  }

  if (!updates || typeof updates !== 'object') {
    return { success: false, error: { code: 'INVALID_UPDATES', message: 'Objek update tidak valid.' } };
  }

  const cleanId = id.trim();

  if (PROTECTED_PRODUCTION_WO_IDS.has(cleanId)) {
    return {
      success: false,
      error: {
        code: 'PROTECTED_RECORD',
        message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
      }
    };
  }

  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  try {
    // 1. Use preloaded authoritative snapshot if supplied by batch executor, otherwise fetch existing row
    let existingRow: any = options.existingRow || null;
    if (!existingRow && options.preloadedExistingTicket && String(options.preloadedExistingTicket.id || '') === cleanId) {
      existingRow = ticketToPostgresRow(options.preloadedExistingTicket);
    }
    if (!existingRow) {
      const { data: fetchedRow, error: fetchError } = await client
        .from('work_orders')
        .select('*')
        .eq('id', cleanId)
        .maybeSingle();

      if (fetchError) {
        return { success: false, error: classifySupabaseError(fetchError) };
      }
      if (!fetchedRow) {
        return {
          success: false,
          error: { code: 'NOT_FOUND', isNotFound: true, message: `Work Order dengan ID "${cleanId}" tidak ditemukan.` }
        };
      }
      existingRow = fetchedRow;
    }

    // 2. Validate date fields: if provided and invalid, reject immediately without mutating data
    const updateRow: Record<string, any> = {
      updated_at: new Date().toISOString()
    };
    let pendingMonotonicChatCount: number | null = null;

    if (updates.appointmentDate !== undefined || updates.appointment_date !== undefined) {
      const rawVal = updates.appointmentDate !== undefined ? updates.appointmentDate : updates.appointment_date;
      const valRes = parseAndValidateDateForUpdate(rawVal, 'appointmentDate');
      if (!valRes.valid) {
        return {
          success: false,
          error: { code: 'INVALID_DATE_FORMAT', message: valRes.error! }
        };
      }
      if (valRes.isExplicitClear) {
        updateRow.appointment_date = null;
      } else if (valRes.dateStr) {
        updateRow.appointment_date = valRes.dateStr;
      }
    }

    if (updates.date !== undefined) {
      const valRes = parseAndValidateDateForUpdate(updates.date, 'date');
      if (!valRes.valid) {
        return {
          success: false,
          error: { code: 'INVALID_DATE_FORMAT', message: valRes.error! }
        };
      }
      if (valRes.isExplicitClear) {
        updateRow.date = null;
      } else if (valRes.dateStr) {
        updateRow.date = valRes.dateStr;
      }
    }

    if (updates.ticketDate !== undefined || updates.ticket_date !== undefined) {
      const rawVal = updates.ticketDate !== undefined ? updates.ticketDate : updates.ticket_date;
      const valRes = parseAndValidateDateForUpdate(rawVal, 'ticketDate');
      if (!valRes.valid) {
        return {
          success: false,
          error: { code: 'INVALID_DATE_FORMAT', message: valRes.error! }
        };
      }
      if (valRes.isExplicitClear) {
        updateRow.ticket_date = null;
      } else if (valRes.dateStr) {
        updateRow.ticket_date = valRes.dateStr;
      }
    }

    if (updates.importDate !== undefined || updates.import_date !== undefined) {
      const rawVal = updates.importDate !== undefined ? updates.importDate : updates.import_date;
      const valRes = parseAndValidateDateForUpdate(rawVal, 'importDate');
      if (!valRes.valid) {
        return {
          success: false,
          error: { code: 'INVALID_DATE_FORMAT', message: valRes.error! }
        };
      }
      if (valRes.isExplicitClear) {
        updateRow.import_date = null;
      } else if (valRes.dateStr) {
        updateRow.import_date = valRes.dateStr;
      }
    }

    // Identifiers
    if (updates.woNumber !== undefined || updates.wo_number !== undefined) {
      const rawWo = updates.woNumber !== undefined ? updates.woNumber : updates.wo_number;
      const normalizedWo = normalizeWoNumber(rawWo);
      if (!normalizedWo || normalizedWo.length < 3) {
        return {
          success: false,
          error: { code: 'INVALID_WO_NUMBER', message: 'Nomor WO tidak valid. Nomor WO wajib berisi minimal 3 karakter.' }
        };
      }
      updateRow.wo_number = normalizedWo;
    }
    if (updates.workOrderNumber !== undefined || updates.work_order_number !== undefined) {
      updateRow.work_order_number = updates.workOrderNumber || updates.work_order_number;
    }
    if (updates.idCustomer !== undefined || updates.id_customer !== undefined) {
      updateRow.id_customer = updates.idCustomer ?? updates.id_customer;
    }
    if (updates.customerId !== undefined || updates.customer_id !== undefined) {
      updateRow.customer_id = updates.customerId ?? updates.customer_id;
    }
    if (updates.ticketNumber !== undefined || updates.ticket_number !== undefined) {
      updateRow.ticket_number = updates.ticketNumber ?? updates.ticket_number;
    }

    if (updates.dateUpload !== undefined || updates.date_upload !== undefined) {
      updateRow.date_upload = updates.dateUpload ?? updates.date_upload;
    }
    if (updates.fileName !== undefined || updates.file_name !== undefined) {
      updateRow.file_name = updates.fileName ?? updates.file_name;
    }
    if (updates.agentId !== undefined || updates.agent_id !== undefined) {
      updateRow.agent_id = updates.agentId ?? updates.agent_id;
    }

    // Customer info
    if (updates.customerName !== undefined || updates.customer_name !== undefined) {
      updateRow.customer_name = updates.customerName ?? updates.customer_name;
    }
    if (updates.endUserName !== undefined || updates.end_user_name !== undefined) {
      updateRow.end_user_name = updates.endUserName ?? updates.end_user_name;
    }
    if (updates.customerPhone !== undefined || updates.customer_phone !== undefined) {
      updateRow.customer_phone = updates.customerPhone ?? updates.customer_phone;
    }
    if (updates.customerContact1 !== undefined || updates.customer_contact1 !== undefined) {
      updateRow.customer_contact1 = updates.customerContact1 ?? updates.customer_contact1;
    }
    if (updates.customerContact2 !== undefined || updates.customer_contact2 !== undefined) {
      updateRow.customer_contact2 = updates.customerContact2 ?? updates.customer_contact2;
    }
    if (updates.customerContact3 !== undefined || updates.customer_contact3 !== undefined) {
      updateRow.customer_contact3 = updates.customerContact3 ?? updates.customer_contact3;
    }
    if (updates.customerPhoneNormalized !== undefined || updates.customer_phone_normalized !== undefined) {
      updateRow.customer_phone_normalized = updates.customerPhoneNormalized ?? updates.customer_phone_normalized;
    }
    if (updates.streetName !== undefined || updates.street_name !== undefined) {
      updateRow.street_name = updates.streetName ?? updates.street_name;
    }
    if (updates.streetAlternatif !== undefined || updates.street_alternatif !== undefined) {
      updateRow.street_alternatif = updates.streetAlternatif ?? updates.street_alternatif;
    }
    if (updates.address !== undefined) updateRow.address = updates.address;
    if (updates.city !== undefined) updateRow.city = updates.city;
    if (updates.postalCode !== undefined || updates.postal_code !== undefined) {
      updateRow.postal_code = updates.postalCode ?? updates.postal_code;
    }
    if (updates.clusterName !== undefined || updates.cluster_name !== undefined) {
      updateRow.cluster_name = updates.clusterName ?? updates.cluster_name;
    }
    if (updates.area !== undefined) updateRow.area = updates.area;

    // Schedule & Category
    if (updates.appointmentType !== undefined || updates.appointment_type !== undefined) {
      updateRow.appointment_type = updates.appointmentType ?? updates.appointment_type;
    }
    if (updates.slotTime !== undefined || updates.slot_time !== undefined) {
      updateRow.slot_time = updates.slotTime !== undefined ? updates.slotTime : updates.slot_time;
    }
    if (updates.ticketCategory !== undefined || updates.ticket_category !== undefined) {
      updateRow.ticket_category = updates.ticketCategory ?? updates.ticket_category;
    }
    if (updates.initialTicketCategory !== undefined || updates.initial_ticket_category !== undefined) {
      updateRow.initial_ticket_category = updates.initialTicketCategory ?? updates.initial_ticket_category;
    }

    // Telecom FTTH fields
    if (updates.installationType !== undefined || updates.installation_type !== undefined) {
      updateRow.installation_type = updates.installationType ?? updates.installation_type;
    }
    if (updates.serviceType !== undefined || updates.service_type !== undefined) {
      updateRow.service_type = updates.serviceType ?? updates.service_type;
    }
    if (updates.homepassType !== undefined || updates.homepass_type !== undefined) {
      updateRow.homepass_type = updates.homepassType ?? updates.homepass_type;
    }
    if (updates.homepassDetailId !== undefined || updates.homepass_detail_id !== undefined) {
      updateRow.homepass_detail_id = updates.homepassDetailId ?? updates.homepass_detail_id;
    }
    if (updates.oltCode !== undefined || updates.olt_code !== undefined) updateRow.olt_code = updates.oltCode ?? updates.olt_code;
    if (updates.fdtCode !== undefined || updates.fdt_code !== undefined) updateRow.fdt_code = updates.fdtCode ?? updates.fdt_code;
    if (updates.fatCode !== undefined || updates.fat_code !== undefined) updateRow.fat_code = updates.fatCode ?? updates.fat_code;
    if (updates.fatPort !== undefined || updates.fat_port !== undefined) updateRow.fat_port = updates.fatPort ?? updates.fat_port;
    if (updates.dropcoreLength !== undefined || updates.dropcore_length !== undefined) {
      updateRow.dropcore_length = updates.dropcoreLength ?? updates.dropcore_length;
    }
    if (updates.plan !== undefined) updateRow.plan = updates.plan;
    if (updates.serviceAgingMaintenance !== undefined || updates.service_aging_maintenance !== undefined) {
      updateRow.service_aging_maintenance = updates.serviceAgingMaintenance ?? updates.service_aging_maintenance;
    }
    if (updates.vendorName !== undefined || updates.vendor_name !== undefined) {
      updateRow.vendor_name = updates.vendorName ?? updates.vendor_name;
    }
    if (updates.router !== undefined) updateRow.router = updates.router;
    if (updates.ontBrand !== undefined || updates.ont_brand !== undefined) updateRow.ont_brand = updates.ontBrand ?? updates.ont_brand;
    if (updates.ontModel !== undefined || updates.ont_model !== undefined) updateRow.ont_model = updates.ontModel ?? updates.ont_model;
    if (updates.routerBrand !== undefined || updates.router_brand !== undefined) updateRow.router_brand = updates.routerBrand ?? updates.router_brand;
    if (updates.routerModel !== undefined || updates.router_model !== undefined) updateRow.router_model = updates.routerModel ?? updates.router_model;
    if (updates.routerSerialNumber !== undefined || updates.router_serial_number !== undefined) {
      updateRow.router_serial_number = updates.routerSerialNumber ?? updates.router_serial_number;
    }
    if (updates.stb1Sn !== undefined || updates.stb1_sn !== undefined) updateRow.stb1_sn = updates.stb1Sn ?? updates.stb1_sn;
    if (updates.stb1Mac !== undefined || updates.stb1_mac !== undefined) updateRow.stb1_mac = updates.stb1Mac ?? updates.stb1_mac;
    if (updates.stb2Sn !== undefined || updates.stb2_sn !== undefined) updateRow.stb2_sn = updates.stb2Sn ?? updates.stb2_sn;
    if (updates.stb2Mac !== undefined || updates.stb2_mac !== undefined) updateRow.stb2_mac = updates.stb2Mac ?? updates.stb2_mac;
    if (updates.stb3Sn !== undefined || updates.stb3_sn !== undefined) updateRow.stb3_sn = updates.stb3Sn ?? updates.stb3_sn;
    if (updates.stb3Mac !== undefined || updates.stb3_mac !== undefined) updateRow.stb3_mac = updates.stb3Mac ?? updates.stb3_mac;
    if (updates.ontSerialNumber !== undefined || updates.ont_serial_number !== undefined) {
      updateRow.ont_serial_number = updates.ontSerialNumber ?? updates.ont_serial_number;
    }
    if (updates.ontMacAddress !== undefined || updates.ont_mac_address !== undefined) {
      updateRow.ont_mac_address = updates.ontMacAddress ?? updates.ont_mac_address;
    }
    if (updates.rgSerialNumber !== undefined || updates.rg_serial_number !== undefined) {
      updateRow.rg_serial_number = updates.rgSerialNumber ?? updates.rg_serial_number;
    }
    if (updates.rgMacAddress !== undefined || updates.rg_mac_address !== undefined) {
      updateRow.rg_mac_address = updates.rgMacAddress ?? updates.rg_mac_address;
    }

    // Contractors & Technicians
    if (updates.contractorId !== undefined || updates.contractor_id !== undefined) {
      updateRow.contractor_id = updates.contractorId ?? updates.contractor_id;
    }
    if (updates.contractorName !== undefined || updates.contractor_name !== undefined) {
      updateRow.contractor_name = updates.contractorName ?? updates.contractor_name;
    }
    if (updates.contactorName !== undefined || updates.contactor_name !== undefined) {
      updateRow.contactor_name = updates.contactorName ?? updates.contactor_name;
    }
    if (updates.leaderName !== undefined || updates.leader_name !== undefined) {
      updateRow.leader_name = updates.leaderName ?? updates.leader_name;
    }
    if (updates.corlapName !== undefined || updates.corlap_name !== undefined) {
      updateRow.corlap_name = updates.corlapName ?? updates.corlap_name;
    }
    if (updates.corlapContact !== undefined || updates.corlap_contact !== undefined) {
      updateRow.corlap_contact = updates.corlapContact ?? updates.corlap_contact;
    }
    if (updates.installerId !== undefined || updates.installer_id !== undefined) {
      updateRow.installer_id = updates.installerId !== undefined ? updates.installerId : updates.installer_id;
    }
    if (updates.installerUid !== undefined || updates.installer_uid !== undefined) {
      updateRow.installer_uid = updates.installerUid !== undefined ? updates.installerUid : updates.installer_uid;
    }
    if (updates.assignedTo !== undefined || updates.assigned_to !== undefined) {
      updateRow.assigned_to = updates.assignedTo !== undefined ? updates.assignedTo : updates.assigned_to;
    }
    if (updates.assignedToUid !== undefined || updates.assigned_to_uid !== undefined) {
      updateRow.assigned_to_uid = updates.assignedToUid !== undefined ? updates.assignedToUid : updates.assigned_to_uid;
    }
    if (updates.installerName !== undefined || updates.installer_name !== undefined) {
      updateRow.installer_name = updates.installerName !== undefined ? updates.installerName : updates.installer_name;
    }
    if (updates.installerContact !== undefined || updates.installer_contact !== undefined) {
      updateRow.installer_contact = updates.installerContact !== undefined ? updates.installerContact : updates.installer_contact;
    }
    if (updates.installerContact2 !== undefined || updates.installer_contact2 !== undefined) {
      updateRow.installer_contact2 = updates.installerContact2 !== undefined ? updates.installerContact2 : updates.installer_contact2;
    }
    if (updates.installerEmail !== undefined || updates.installer_email !== undefined) {
      updateRow.installer_email = updates.installerEmail !== undefined ? updates.installerEmail : updates.installer_email;
    }
    if (updates.dateAssignAgent !== undefined || updates.date_assign_agent !== undefined) {
      updateRow.date_assign_agent = updates.dateAssignAgent !== undefined ? updates.dateAssignAgent : updates.date_assign_agent;
    }
    if (updates.dateAssignTechnician !== undefined || updates.date_assign_technician !== undefined) {
      updateRow.date_assign_technician = updates.dateAssignTechnician !== undefined ? updates.dateAssignTechnician : updates.date_assign_technician;
    }
    if (updates.assignedAt !== undefined || updates.assigned_at !== undefined) {
      updateRow.assigned_at = updates.assignedAt !== undefined ? updates.assignedAt : updates.assigned_at;
    }
    if (updates.assignedBy !== undefined || updates.assigned_by !== undefined) {
      updateRow.assigned_by = updates.assignedBy !== undefined ? updates.assignedBy : updates.assigned_by;
    }
    if (updates.reassignedAt !== undefined || updates.reassigned_at !== undefined) {
      updateRow.reassigned_at = updates.reassignedAt !== undefined ? updates.reassignedAt : updates.reassigned_at;
    }
    if (updates.reassignedBy !== undefined || updates.reassigned_by !== undefined) {
      updateRow.reassigned_by = updates.reassignedBy !== undefined ? updates.reassignedBy : updates.reassigned_by;
    }
    if (updates.reassignmentReason !== undefined || updates.reassignment_reason !== undefined) {
      updateRow.reassignment_reason = updates.reassignmentReason !== undefined ? updates.reassignmentReason : updates.reassignment_reason;
    }

    // Operational statuses (never altered automatically)
    if (updates.distributionStatus !== undefined || updates.distribution_status !== undefined) {
      updateRow.distribution_status = updates.distributionStatus !== undefined ? updates.distributionStatus : updates.distribution_status;
    }
    if (updates.distributionNotes !== undefined || updates.distribution_notes !== undefined) {
      updateRow.distribution_notes = updates.distributionNotes !== undefined ? updates.distributionNotes : updates.distribution_notes;
    }
    if (updates.statusWOAgent !== undefined || updates.statusWoAgent !== undefined || updates.status_wo_agent !== undefined) {
      updateRow.status_wo_agent =
        updates.statusWOAgent !== undefined
          ? updates.statusWOAgent
          : updates.statusWoAgent !== undefined
          ? updates.statusWoAgent
          : updates.status_wo_agent;
    }
    if (updates.statusWOInstaller !== undefined || updates.statusWoInstaller !== undefined || updates.status_wo_installer !== undefined) {
      updateRow.status_wo_installer =
        updates.statusWOInstaller !== undefined
          ? updates.statusWOInstaller
          : updates.statusWoInstaller !== undefined
          ? updates.statusWoInstaller
          : updates.status_wo_installer;
    }
    if (updates.statusWhatsApp !== undefined || updates.status_whatsapp !== undefined) {
      updateRow.status_whatsapp = updates.statusWhatsApp !== undefined ? updates.statusWhatsApp : updates.status_whatsapp;
    }
    if (updates.remarksWOInstaller !== undefined || updates.remarksWoInstaller !== undefined || updates.remarks_wo_installer !== undefined) {
      updateRow.remarks_wo_installer =
        updates.remarksWOInstaller !== undefined
          ? updates.remarksWOInstaller
          : updates.remarksWoInstaller !== undefined
          ? updates.remarksWoInstaller
          : updates.remarks_wo_installer;
    }
    if (updates.remarksAgent !== undefined || updates.remarks_agent !== undefined) {
      updateRow.remarks_agent = updates.remarksAgent !== undefined ? updates.remarksAgent : updates.remarks_agent;
    }
    if (updates.remarks !== undefined) updateRow.remarks = updates.remarks;

    // WhatsApp Tracking
    if (updates.waMessagePreview !== undefined || updates.wa_message_preview !== undefined) {
      updateRow.wa_message_preview = updates.waMessagePreview ?? updates.wa_message_preview;
    }
    if (updates.waGeneratedUrl !== undefined || updates.wa_generated_url !== undefined) {
      updateRow.wa_generated_url = updates.waGeneratedUrl ?? updates.wa_generated_url;
    }
    if (updates.waLastOpenedAt !== undefined || updates.wa_last_opened_at !== undefined) {
      updateRow.wa_last_opened_at = updates.waLastOpenedAt ?? updates.wa_last_opened_at;
    }
    if (updates.waConfirmedAt !== undefined || updates.wa_confirmed_at !== undefined) {
      updateRow.wa_confirmed_at = updates.waConfirmedAt ?? updates.wa_confirmed_at;
    }
    if (updates.waConfirmedBy !== undefined || updates.wa_confirmed_by !== undefined) {
      updateRow.wa_confirmed_by = updates.waConfirmedBy ?? updates.wa_confirmed_by;
    }
    if (updates.waConfirmationNotes !== undefined || updates.wa_confirmation_notes !== undefined) {
      updateRow.wa_confirmation_notes = updates.waConfirmationNotes ?? updates.wa_confirmation_notes;
    }

    // Chat stats, sessions, technical report
    // Never write chat_messages_count unconditionally inside updateRow; route through conditional monotonic guard below.
    if (updates.chatMessagesCount !== undefined || updates.chat_messages_count !== undefined) {
      const rawCount =
        updates.chatMessagesCount !== undefined ? updates.chatMessagesCount : updates.chat_messages_count;
      const parsedCount = Number(rawCount);
      if (rawCount !== null && rawCount !== '' && Number.isFinite(parsedCount) && parsedCount >= 0) {
        pendingMonotonicChatCount = Math.floor(parsedCount);
      }
    }
    if (updates.lastMessageAt !== undefined || updates.last_message_at !== undefined) {
      updateRow.last_message_at = updates.lastMessageAt ?? updates.last_message_at;
    }
    if (updates.lastMessageSnippet !== undefined || updates.last_message_snippet !== undefined) {
      updateRow.last_message_snippet = updates.lastMessageSnippet ?? updates.last_message_snippet;
    }
    if (updates.checkInAt !== undefined || updates.check_in_at !== undefined) {
      updateRow.check_in_at = updates.checkInAt ?? updates.check_in_at;
    }
    if (updates.workSessionStatus !== undefined || updates.work_session_status !== undefined) {
      updateRow.work_session_status = updates.workSessionStatus ?? updates.work_session_status;
    }
    if (updates.workSessions !== undefined || updates.work_sessions !== undefined) {
      const ws = updates.workSessions ?? updates.work_sessions;
      updateRow.work_sessions = Array.isArray(ws) ? ws : existingRow.work_sessions;
    }
    if (updates.closedAt !== undefined || updates.closed_at !== undefined) {
      updateRow.closed_at = updates.closedAt ?? updates.closed_at;
    }
    if (updates.closedBy !== undefined || updates.closed_by !== undefined) {
      updateRow.closed_by = updates.closedBy ?? updates.closed_by;
    }
    if (updates.closeNotes !== undefined || updates.close_notes !== undefined) {
      updateRow.close_notes = updates.closeNotes ?? updates.close_notes;
    }
    if (updates.reopenReason !== undefined || updates.reopen_reason !== undefined) {
      updateRow.reopen_reason = updates.reopenReason ?? updates.reopen_reason;
    }
    if (updates.technicalReport !== undefined || updates.technical_report !== undefined) {
      updateRow.technical_report = updates.technicalReport ?? updates.technical_report;
    }

    // Soft delete & Archival
    if (updates.isArchived !== undefined || updates.is_archived !== undefined) {
      updateRow.is_archived = Boolean(updates.isArchived ?? updates.is_archived);
    }
    if (updates.archivedAt !== undefined || updates.archived_at !== undefined) {
      updateRow.archived_at = updates.archivedAt ?? updates.archived_at;
    }
    if (updates.archivedBy !== undefined || updates.archived_by !== undefined) {
      updateRow.archived_by = updates.archivedBy ?? updates.archived_by;
    }
    if (updates.isDeleted !== undefined || updates.is_deleted !== undefined) {
      updateRow.is_deleted = Boolean(updates.isDeleted ?? updates.is_deleted);
    }
    if (updates.deletedAt !== undefined || updates.deleted_at !== undefined) {
      updateRow.deleted_at = updates.deletedAt ?? updates.deleted_at;
    }
    if (updates.deletedBy !== undefined || updates.deleted_by !== undefined) {
      updateRow.deleted_by = updates.deletedBy ?? updates.deleted_by;
    }
    if (updates.deletionReason !== undefined || updates.deletion_reason !== undefined) {
      updateRow.deletion_reason = updates.deletionReason ?? updates.deletion_reason;
    }

    // Dynamic unmapped headers & additional fields (merged safely)
    if (updates.unmappedHeaders !== undefined || updates.unmapped_headers !== undefined) {
      const uh = updates.unmappedHeaders ?? updates.unmapped_headers;
      updateRow.unmapped_headers = Array.isArray(uh) ? uh : existingRow.unmapped_headers;
    }
    if (updates.additionalFields !== undefined || updates.additional_fields !== undefined) {
      const prevAf = existingRow.additional_fields && typeof existingRow.additional_fields === 'object'
        ? existingRow.additional_fields
        : {};
      const newAf = updates.additionalFields ?? updates.additional_fields;
      updateRow.additional_fields = {
        ...prevAf,
        ...(newAf && typeof newAf === 'object' ? newAf : {})
      };
    }
    if (updates.updatedBy !== undefined || updates.updated_by !== undefined) {
      updateRow.updated_by = updates.updatedBy !== undefined ? updates.updatedBy : updates.updated_by;
    }

    // JSONB payload merging (safely retains untouched custom data)
    const prevPayload = existingRow.payload && typeof existingRow.payload === 'object'
      ? existingRow.payload
      : {};
    const mergedPayload = { ...prevPayload };

    if (updates.progressReports !== undefined) mergedPayload.progressReports = updates.progressReports;
    if (updates.kendalaReports !== undefined) mergedPayload.kendalaReports = updates.kendalaReports;
    if (updates.reportStatusId !== undefined) mergedPayload.reportStatusId = updates.reportStatusId;
    if (updates.reportStatusLabel !== undefined) mergedPayload.reportStatusLabel = updates.reportStatusLabel;
    if (updates.reasonReportId !== undefined) mergedPayload.reasonReportId = updates.reasonReportId;
    if (updates.reasonReportLabel !== undefined) mergedPayload.reasonReportLabel = updates.reasonReportLabel;
    if (updates.rootcauseId !== undefined) mergedPayload.rootcauseId = updates.rootcauseId;
    if (updates.rootcauseLabel !== undefined) mergedPayload.rootcauseLabel = updates.rootcauseLabel;
    if (updates.workStartedAt !== undefined) mergedPayload.workStartedAt = updates.workStartedAt;
    if (updates.workStartedBy !== undefined) mergedPayload.workStartedBy = updates.workStartedBy;
    if (updates.workStartedById !== undefined) mergedPayload.workStartedById = updates.workStartedById;
    if (updates.approvalStatus !== undefined) mergedPayload.approvalStatus = updates.approvalStatus;
    if (updates.dispatchApprovalStatus !== undefined) mergedPayload.dispatchApprovalStatus = updates.dispatchApprovalStatus;
    if (updates.ticketResult !== undefined) mergedPayload.ticketResult = updates.ticketResult;
    if (updates.approvalNotes !== undefined) mergedPayload.approvalNotes = updates.approvalNotes;
    if (updates.verificationNotes !== undefined) mergedPayload.verificationNotes = updates.verificationNotes;
    if (updates.approvedAt !== undefined) mergedPayload.approvedAt = updates.approvedAt;
    if (updates.approvedBy !== undefined) mergedPayload.approvedBy = updates.approvedBy;
    if (updates.approvedById !== undefined) mergedPayload.approvedById = updates.approvedById;
    if (updates.rejectedAt !== undefined) mergedPayload.rejectedAt = updates.rejectedAt;
    if (updates.rejectedBy !== undefined) mergedPayload.rejectedBy = updates.rejectedBy;
    if (updates.rejectedById !== undefined) mergedPayload.rejectedById = updates.rejectedById;
    if (updates.rejectionReason !== undefined) mergedPayload.rejectionReason = updates.rejectionReason;
    if (updates.checkOutAt !== undefined) mergedPayload.checkOutAt = updates.checkOutAt;
    if (updates.workDurationMinutes !== undefined) mergedPayload.workDurationMinutes = updates.workDurationMinutes;
    if (updates.workDurationFormatted !== undefined) mergedPayload.workDurationFormatted = updates.workDurationFormatted;
    if (updates.chatCategory !== undefined) mergedPayload.chatCategory = updates.chatCategory;
    if (updates.leaderId !== undefined) mergedPayload.leaderId = updates.leaderId;
    if (updates.leaderContact !== undefined) mergedPayload.leaderContact = updates.leaderContact;
    if (updates.installerId !== undefined) mergedPayload.installerId = updates.installerId;
    if (updates.installerUid !== undefined) mergedPayload.installerUid = updates.installerUid;
    if (updates.assignedTo !== undefined) mergedPayload.assignedTo = updates.assignedTo;
    if (updates.assignedToUid !== undefined) mergedPayload.assignedToUid = updates.assignedToUid;
    if (updates.distributedAt !== undefined) mergedPayload.distributedAt = updates.distributedAt;
    if (updates.distributedBy !== undefined) mergedPayload.distributedBy = updates.distributedBy;
    if (updates.closedById !== undefined) mergedPayload.closedById = updates.closedById;
    if (updates.remarksAgent !== undefined || updates.remarks_agent !== undefined) {
      mergedPayload.remarksAgent = updates.remarksAgent !== undefined ? updates.remarksAgent : updates.remarks_agent;
    }
    if (updates.approvalHistory !== undefined) mergedPayload.approvalHistory = updates.approvalHistory;
    if (updates.verificationHistory !== undefined) mergedPayload.verificationHistory = updates.verificationHistory;
    if (updates.reopenReason !== undefined) mergedPayload.reopenReason = updates.reopenReason;
    if (updates.reopenedAt !== undefined) mergedPayload.reopenedAt = updates.reopenedAt;
    if (updates.reopenedBy !== undefined) mergedPayload.reopenedBy = updates.reopenedBy;
    if (updates.reopenedById !== undefined) mergedPayload.reopenedById = updates.reopenedById;
    if (updates.reopenCount !== undefined) mergedPayload.reopenCount = updates.reopenCount;
    if (updates.reopenHistory !== undefined) mergedPayload.reopenHistory = updates.reopenHistory;
    if (updates.rosetRedamanDbm !== undefined) mergedPayload.rosetRedamanDbm = updates.rosetRedamanDbm;
    if (updates.fatRedamanDbm !== undefined) mergedPayload.fatRedamanDbm = updates.fatRedamanDbm;
    if (updates.dropcoreLengthMeter !== undefined) mergedPayload.dropcoreLengthMeter = updates.dropcoreLengthMeter;
    if (updates.photoEvidenceCount !== undefined) mergedPayload.photoEvidenceCount = updates.photoEvidenceCount;
    if (updates.customerSignatureUrl !== undefined) mergedPayload.customerSignatureUrl = updates.customerSignatureUrl;
    if (updates.houseLocation !== undefined) mergedPayload.houseLocation = updates.houseLocation;
    if (updates.fatLocation !== undefined) mergedPayload.fatLocation = updates.fatLocation;
    if (updates.rescheduledFromWoId !== undefined) mergedPayload.rescheduledFromWoId = updates.rescheduledFromWoId;
    if (updates.rescheduledFromWoNumber !== undefined) mergedPayload.rescheduledFromWoNumber = updates.rescheduledFromWoNumber;
    if (updates.originalWoId !== undefined) mergedPayload.originalWoId = updates.originalWoId;
    if (updates.originalWoNumber !== undefined) mergedPayload.originalWoNumber = updates.originalWoNumber;
    if (updates.rescheduledToWoId !== undefined) mergedPayload.rescheduledToWoId = updates.rescheduledToWoId;
    if (updates.rescheduledToWoNumber !== undefined) mergedPayload.rescheduledToWoNumber = updates.rescheduledToWoNumber;
    if (updates.rescheduledAt !== undefined) mergedPayload.rescheduledAt = updates.rescheduledAt;
    if (updates.rescheduledBy !== undefined) mergedPayload.rescheduledBy = updates.rescheduledBy;
    if (updates.rescheduledById !== undefined) mergedPayload.rescheduledById = updates.rescheduledById;
    if (updates.rescheduleReason !== undefined) mergedPayload.rescheduleReason = updates.rescheduleReason;
    if (updates.isRescheduledReplacement !== undefined) mergedPayload.isRescheduledReplacement = updates.isRescheduledReplacement;
    if (updates.isRescheduledSuperseded !== undefined) mergedPayload.isRescheduledSuperseded = updates.isRescheduledSuperseded;
    if (updates.payload && typeof updates.payload === 'object') {
      Object.assign(mergedPayload, updates.payload);
    }

    updateRow.payload = mergedPayload;

    // 3. Execute partial update (pre-strip cached missing optional columns + iterative schema-compat retry;
    // canonical values such as installerId/installerUid/assignedTo/assignedToUid remain preserved in JSONB payload)
    let compatUpdateRow = stripMissingWorkOrderOptionalColumns(updateRow);
    let data: any = null;
    let error: any = null;
    const maxCompatRetries = WORK_ORDER_OPTIONAL_COMPAT_COLS.length + 1;

    for (let attempt = 0; attempt <= maxCompatRetries; attempt++) {
      const res = await client
        .from('work_orders')
        .update(compatUpdateRow)
        .eq('id', cleanId)
        .select('*')
        .single();
      data = res.data;
      error = res.error;

      if (!error || !isMissingSchemaObjectError(error)) {
        break;
      }

      const missingCol = recordMissingWorkOrderColumn(error);
      const colsToStrip: string[] = [];
      if (missingCol && missingCol !== 'payload' && missingCol in compatUpdateRow) {
        colsToStrip.push(missingCol);
      } else {
        const msgLower = String(error?.message || '').toLowerCase();
        for (const col of WORK_ORDER_OPTIONAL_COMPAT_COLS) {
          if (col in compatUpdateRow && msgLower.includes(col)) {
            colsToStrip.push(col);
          }
        }
      }

      if (colsToStrip.length === 0) {
        break;
      }

      console.warn(
        `[Supabase DAL] updateWorkOrder(${cleanId}) schema mismatch (${error?.code || 'ERR'}): retrying without unmigrated optional column(s) [${colsToStrip.join(', ')}] (canonical values preserved in payload)`
      );
      compatUpdateRow = stripMissingWorkOrderOptionalColumns(compatUpdateRow, colsToStrip);
    }

    if (error) {
      const classified = classifySupabaseError(error, { table: 'work_orders', operation: 'UPDATE' });
      console.error('[Supabase DAL] updateWorkOrder error:', classified.code, classified.message);
      return { success: false, error: classified };
    }

    if (pendingMonotonicChatCount !== null) {
      const monoRes = await updateWorkOrderChatCountMonotonicInSupabase(cleanId, pendingMonotonicChatCount);
      if (monoRes.success && monoRes.data && typeof monoRes.data.currentCount === 'number') {
        data = { ...data, chat_messages_count: monoRes.data.currentCount };
      } else if (!monoRes.success) {
        console.warn(
          `[Supabase DAL] updateWorkOrder(${cleanId}) monotonic chat_messages_count update skipped:`,
          monoRes.error?.code || 'ERR',
          monoRes.error?.message || ''
        );
      }
    }

    return { success: true, data: postgresRowToTicket(data) };
  } catch (err: any) {
    const classified = classifySupabaseError(err, { table: 'work_orders', operation: 'UPDATE' });
    return { success: false, error: classified };
  }
}

export async function appendProgressReportHistoryToSupabase(entry: {
  id: string;
  ticketId: string;
  woNumber: string;
  eventType: 'REPORT_SUBMITTED' | 'DISPATCH_APPROVED' | 'DISPATCH_REVISION_REQUESTED';
  versionNumber: number;
  contractorId?: string;
  contractorName?: string;
  area?: string;
  leaderName?: string;
  installerId?: string;
  installerName?: string;
  reportStatus: string;
  reasonReport?: string;
  rootcause?: string;
  remarks?: string;
  reportSubmittedAt: string;
  reportSubmittedBy: string;
  reportSubmittedById?: string;
  approvalStatus: string;
  approvalDecisionAt?: string;
  dispatchApproverId?: string;
  dispatchApproverName?: string;
  approvalNotes?: string;
  revisionReason?: string;
  finalWoStatus: string;
  isCheckOutTriggered?: boolean;
  payload?: Record<string, any>;
}): Promise<{ persisted: boolean; skippedSchemaPending?: boolean; error?: SupabaseOpError }> {
  const client = getSupabaseBackendClient();
  if (!client) return { persisted: false, error: classifySupabaseError({ message: 'Supabase client unavailable' }, { table: 'wo_progress_report_history', operation: 'INSERT' }) };
  try {
    const { error } = await client.from('wo_progress_report_history').insert([
      {
        id: entry.id,
        ticket_id: entry.ticketId,
        wo_number: entry.woNumber,
        event_type: entry.eventType,
        version_number: entry.versionNumber || 1,
        contractor_id: entry.contractorId || null,
        contractor_name: entry.contractorName || null,
        area: entry.area || null,
        leader_name: entry.leaderName || null,
        installer_id: entry.installerId || null,
        installer_name: entry.installerName || null,
        report_status: entry.reportStatus,
        reason_report: entry.reasonReport || null,
        rootcause: entry.rootcause || null,
        remarks: entry.remarks || null,
        report_submitted_at: entry.reportSubmittedAt,
        report_submitted_by: entry.reportSubmittedBy,
        report_submitted_by_id: entry.reportSubmittedById || null,
        approval_status: entry.approvalStatus,
        approval_decision_at: entry.approvalDecisionAt || null,
        dispatch_approver_id: entry.dispatchApproverId || null,
        dispatch_approver_name: entry.dispatchApproverName || null,
        approval_notes: entry.approvalNotes || null,
        revision_reason: entry.revisionReason || null,
        final_wo_status: entry.finalWoStatus,
        is_check_out_triggered: Boolean(entry.isCheckOutTriggered),
        payload: entry.payload || {}
      }
    ]);
    if (error) {
      const code = String(error.code || '');
      if (code === '42P01' || code === 'PGRST205' || String(error.message || '').includes('does not exist')) {
        return { persisted: false, skippedSchemaPending: true };
      }
      const classified = classifySupabaseError(error, { table: 'wo_progress_report_history', operation: 'INSERT' });
      console.warn('[Supabase DAL] appendProgressReportHistory error:', classified.code, classified.message);
      return { persisted: false, error: classified };
    }
    return { persisted: true };
  } catch (err: any) {
    const classified = classifySupabaseError(err, { table: 'wo_progress_report_history', operation: 'INSERT' });
    return { persisted: false, error: classified };
  }
}

const WO_PROGRESS_HISTORY_COLUMNS = [
  'id',
  'ticket_id',
  'wo_number',
  'event_type',
  'version_number',
  'contractor_id',
  'contractor_name',
  'area',
  'leader_name',
  'installer_id',
  'installer_name',
  'report_status',
  'reason_report',
  'rootcause',
  'remarks',
  'report_submitted_at',
  'report_submitted_by',
  'report_submitted_by_id',
  'approval_status',
  'approval_decision_at',
  'dispatch_approver_id',
  'dispatch_approver_name',
  'approval_notes',
  'revision_reason',
  'final_wo_status',
  'is_check_out_triggered',
  'payload',
  'created_at'
].join(', ');

export async function getProgressReportHistoryFromSupabase(options?: {
  ticketId?: string;
  limit?: number;
  offset?: number;
}): Promise<{ success: boolean; data: any[]; skippedSchemaPending?: boolean; error?: SupabaseOpError }> {
  const client = getSupabaseBackendClient();
  if (!client) return { success: false, data: [] };
  try {
    const safeLimit = Math.min(2000, Math.max(1, Number(options?.limit || 1000) || 1000));
    const safeOffset = Math.max(0, Number(options?.offset || 0) || 0);
    let query = client
      .from('wo_progress_report_history')
      .select(WO_PROGRESS_HISTORY_COLUMNS)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(safeOffset, safeOffset + safeLimit - 1);
    if (options?.ticketId) {
      query = query.eq('ticket_id', options.ticketId);
    }
    const { data, error } = await query;
    if (error) {
      const code = String(error.code || '');
      if (code === '42P01' || code === 'PGRST205' || String(error.message || '').includes('does not exist')) {
        return { success: true, data: [], skippedSchemaPending: true };
      }
      const classified = classifySupabaseError(error, { table: 'wo_progress_report_history', operation: 'SELECT' });
      return { success: false, data: [], error: classified };
    }
    return { success: true, data: Array.isArray(data) ? data : [] };
  } catch (err: any) {
    const classified = classifySupabaseError(err, { table: 'wo_progress_report_history', operation: 'SELECT' });
    return { success: false, data: [], error: classified };
  }
}

export async function insertKendalaReportToSupabase(entry: {
  id: string;
  ticketId: string;
  woNumber: string;
  installerId: string;
  installerName: string;
  reasonId?: string;
  reasonLabel?: string;
  description: string;
  photoUrl: string;
  storagePath?: string;
  fileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  status?: string;
  createdAt: string;
  payload?: Record<string, any>;
}): Promise<{ persisted: boolean; skippedSchemaPending?: boolean }> {
  const client = getSupabaseBackendClient();
  if (!client) return { persisted: false };
  try {
    const { error } = await client.from('wo_kendala_reports').insert([
      {
        id: entry.id,
        ticket_id: entry.ticketId,
        wo_number: entry.woNumber,
        installer_id: entry.installerId,
        installer_name: entry.installerName,
        reason_id: entry.reasonId || null,
        reason_label: entry.reasonLabel || null,
        description: entry.description,
        photo_url: entry.photoUrl,
        storage_path: entry.storagePath || null,
        file_name: entry.fileName || null,
        mime_type: entry.mimeType || null,
        file_size_bytes: typeof entry.fileSizeBytes === 'number' ? entry.fileSizeBytes : null,
        status: entry.status || 'Pending Technical',
        payload: entry.payload || {},
        created_at: entry.createdAt
      }
    ]);
    if (error) {
      const code = String(error.code || '');
      if (code === '42P01' || code === 'PGRST205' || String(error.message || '').includes('does not exist')) {
        return { persisted: false, skippedSchemaPending: true };
      }
      console.warn('[Supabase DAL] insertKendalaReport warning:', error.message);
      return { persisted: false };
    }
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export async function getKendalaReportsByTicketFromSupabase(ticketId: string): Promise<{
  success: boolean;
  data: any[];
  skippedSchemaPending?: boolean;
}> {
  const client = getSupabaseBackendClient();
  if (!client) return { success: false, data: [] };
  try {
    const { data, error } = await client
      .from('wo_kendala_reports')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: false });
    if (error) {
      const code = String(error.code || '');
      if (code === '42P01' || code === 'PGRST205' || String(error.message || '').includes('does not exist')) {
        return { success: false, data: [], skippedSchemaPending: true };
      }
      return { success: false, data: [] };
    }
    const mapped = (data || []).map((row: any) => ({
      id: row.id,
      ticketId: row.ticket_id,
      woNumber: row.wo_number,
      installerId: row.installer_id,
      installerName: row.installer_name,
      reasonId: row.reason_id || undefined,
      reasonLabel: row.reason_label || undefined,
      description: row.description,
      photoUrl: row.photo_url,
      storagePath: row.storage_path || undefined,
      fileName: row.file_name || undefined,
      mimeType: row.mime_type || undefined,
      fileSizeBytes: row.file_size_bytes ?? undefined,
      status: row.status || 'Pending Technical',
      createdAt: row.created_at
    }));
    return { success: true, data: mapped };
  } catch {
    return { success: false, data: [] };
  }
}

/**
 * Persists attachment metadata in existing `public.attachments` table.
 */
export async function insertAttachmentToSupabase(entry: {
  id: string;
  fileId?: string;
  workOrderId?: string | null;
  ticketId?: string | null;
  woNumber?: string | null;
  fileName: string;
  fileType?: string | null;
  fileSize?: number | null;
  storageProvider: string;
  storagePath?: string | null;
  downloadUrl?: string | null;
  senderId?: string | null;
  senderName?: string | null;
  senderRole?: string | null;
  validationStatus?: string | null;
  payload?: Record<string, any>;
  uploadedAt?: string;
}): Promise<{ persisted: boolean; skippedSchemaPending?: boolean; error?: string }> {
  const client = getSupabaseBackendClient();
  if (!client) return { persisted: false, error: 'Supabase client belum dikonfigurasi.' };
  try {
    const row = {
      id: entry.id,
      file_id: entry.fileId || entry.id,
      work_order_id: entry.workOrderId || null,
      ticket_id: entry.ticketId || entry.workOrderId || null,
      wo_number: entry.woNumber || null,
      file_name: entry.fileName,
      file_type: entry.fileType || null,
      file_size: typeof entry.fileSize === 'number' && entry.fileSize >= 0 ? entry.fileSize : null,
      storage_provider: entry.storageProvider || 'supabase',
      storage_path: entry.storagePath || null,
      download_url: entry.downloadUrl || null,
      sender_id: entry.senderId || null,
      sender_name: entry.senderName || null,
      sender_role: entry.senderRole || null,
      validation_status: entry.validationStatus || 'verified',
      payload: entry.payload || {},
      uploaded_at: entry.uploadedAt || new Date().toISOString()
    };

    const { error } = await client.from('attachments').upsert([row], { onConflict: 'id' });
    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return { persisted: false, skippedSchemaPending: true };
      }
      // Retry with work_order_id=null if FK fails due to non-persisted WO reference
      if (String(error.code || '') === '23503' && row.work_order_id) {
        const retry = await client
          .from('attachments')
          .upsert([{ ...row, work_order_id: null }], { onConflict: 'id' });
        if (!retry.error) return { persisted: true };
      }
      console.warn('[Supabase DAL] insertAttachment warning:', error.message);
      return { persisted: false, error: error.message };
    }
    return { persisted: true };
  } catch (err: any) {
    return { persisted: false, error: err?.message };
  }
}

/**
 * Upserts geo-tagged photo evidence metadata into `public.wo_photo_evidence`.
 */
export async function upsertWoPhotoEvidenceToSupabase(entry: {
  id: string;
  ticketId: string;
  woNumber: string;
  slotKey: string;
  slotTitle: string;
  storagePath?: string;
  photoUrl: string;
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  latitude?: number;
  longitude?: number;
  gpsAccuracyMeters?: number;
  altitudeMeters?: number;
  headingDeg?: number;
  speedMps?: number;
  capturedAt: string;
  uploadedAt?: string;
  technicianId: string;
  technicianName?: string;
  locationSource?: string;
  permissionStatus?: string;
  geotagStatus?: string;
  captureMethod?: string;
  sha256?: string;
  clientCaptureId?: string;
  metadata?: Record<string, any>;
}): Promise<{ persisted: boolean; skippedSchemaPending?: boolean; error?: string }> {
  const client = getSupabaseBackendClient();
  if (!client) return { persisted: false, error: 'Supabase client belum dikonfigurasi.' };
  try {
    if (entry.slotKey === 'fat_port') {
      return { persisted: false, skippedSchemaPending: true };
    }
    const allowedSlots = new Set([
      'opm',
      'barcode_sn',
      'fat_pole',
      'customer_install',
      'customer_house',
      'fat_attenuation',
      'speedtest'
    ]);
    if (!allowedSlots.has(entry.slotKey)) {
      return { persisted: false, error: `Slot key "${entry.slotKey}" tidak termasuk skema wo_photo_evidence.` };
    }

    const row = {
      id: entry.id,
      ticket_id: entry.ticketId,
      wo_number: entry.woNumber,
      slot_key: entry.slotKey,
      slot_title: entry.slotTitle || entry.slotKey,
      storage_path: entry.storagePath || null,
      photo_url: entry.photoUrl,
      file_name: entry.fileName || null,
      file_size_bytes: typeof entry.fileSizeBytes === 'number' ? entry.fileSizeBytes : null,
      mime_type: entry.mimeType || null,
      latitude: typeof entry.latitude === 'number' ? entry.latitude : null,
      longitude: typeof entry.longitude === 'number' ? entry.longitude : null,
      gps_accuracy_meters: typeof entry.gpsAccuracyMeters === 'number' ? entry.gpsAccuracyMeters : null,
      altitude_meters: typeof entry.altitudeMeters === 'number' ? entry.altitudeMeters : null,
      heading_deg: typeof entry.headingDeg === 'number' ? entry.headingDeg : null,
      speed_mps: typeof entry.speedMps === 'number' ? entry.speedMps : null,
      captured_at: entry.capturedAt || new Date().toISOString(),
      uploaded_at: entry.uploadedAt || new Date().toISOString(),
      technician_id: entry.technicianId,
      technician_name: entry.technicianName || null,
      location_source: entry.locationSource || null,
      permission_status: entry.permissionStatus || null,
      geotag_status: entry.geotagStatus || 'missing',
      capture_method: entry.captureMethod === 'gallery' ? 'gallery' : 'camera',
      sha256: entry.sha256 || null,
      client_capture_id: entry.clientCaptureId || null,
      metadata: entry.metadata || {},
      updated_at: new Date().toISOString()
    };

    const { error } = await client.from('wo_photo_evidence').upsert([row], { onConflict: 'id' });
    if (error) {
      const errCode = String((error as any).code || '');
      const errMsg = String(error.message || '');
      if (
        isMissingSchemaObjectError(error) ||
        errCode === '23514' ||
        errMsg.includes('wo_photo_evidence_slot_key_check')
      ) {
        return { persisted: false, skippedSchemaPending: true };
      }
      console.warn('[Supabase DAL] upsertWoPhotoEvidence warning:', error.message);
      return { persisted: false, error: error.message };
    }
    return { persisted: true };
  } catch (err: any) {
    return { persisted: false, error: err?.message };
  }
}

export async function updateWoPhotoEvidenceMetadataInSupabase(
  ticketId: string,
  slotKey: string,
  metadataPatch: Record<string, any>
): Promise<{ updated: boolean; skippedSchemaPending?: boolean; error?: string }> {
  const client = getSupabaseBackendClient();
  if (!client) return { updated: false, error: 'Supabase client belum dikonfigurasi.' };
  try {
    const { data, error: fetchErr } = await client
      .from('wo_photo_evidence')
      .select('id, metadata')
      .eq('ticket_id', ticketId)
      .eq('slot_key', slotKey)
      .order('uploaded_at', { ascending: false })
      .limit(1);

    if (fetchErr) {
      if (isMissingSchemaObjectError(fetchErr)) {
        return { updated: false, skippedSchemaPending: true };
      }
      return { updated: false, error: fetchErr.message };
    }
    const existingRow = Array.isArray(data) && data.length > 0 ? data[0] : null;
    if (!existingRow) {
      return { updated: false, skippedSchemaPending: true };
    }

    const prevMeta =
      existingRow.metadata && typeof existingRow.metadata === 'object' ? existingRow.metadata : {};
    const nextMeta = { ...prevMeta, ...metadataPatch };

    const { error: updErr } = await client
      .from('wo_photo_evidence')
      .update({ metadata: nextMeta, updated_at: new Date().toISOString() })
      .eq('id', existingRow.id);

    if (updErr) {
      return { updated: false, error: updErr.message };
    }
    return { updated: true };
  } catch (err: any) {
    return { updated: false, error: err?.message };
  }
}

export async function deleteWoPhotoEvidenceRowFromSupabase(
  ticketId: string,
  slotKey: string
): Promise<{ deleted: boolean }> {
  const client = getSupabaseBackendClient();
  if (!client) return { deleted: false };
  try {
    const { error } = await client
      .from('wo_photo_evidence')
      .delete()
      .eq('ticket_id', ticketId)
      .eq('slot_key', slotKey);
    if (error) return { deleted: false };
    return { deleted: true };
  } catch {
    return { deleted: false };
  }
}

export async function getWoPhotoEvidenceByTicketFromSupabase(
  ticketId: string
): Promise<{ success: boolean; data: any[]; skippedSchemaPending?: boolean; error?: string }> {
  const client = getSupabaseBackendClient();
  if (!client) return { success: false, data: [], error: 'Supabase client belum dikonfigurasi.' };
  const cleanTicketId = String(ticketId || '').trim();
  if (!cleanTicketId) return { success: true, data: [] };

  try {
    const { data, error } = await client
      .from('wo_photo_evidence')
      .select('*')
      .eq('ticket_id', cleanTicketId)
      .order('uploaded_at', { ascending: false });

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return { success: true, data: [], skippedSchemaPending: true };
      }
      return { success: false, data: [], error: error.message };
    }

    const mapped = (data || []).map((row: any) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      const capturedAtIso = row.captured_at ? new Date(row.captured_at).toISOString() : undefined;
      const uploadedAtIso = row.uploaded_at ? new Date(row.uploaded_at).toISOString() : undefined;
      return {
        id: row.id,
        slotKey: row.slot_key,
        title: row.slot_title || row.slot_key,
        url: row.photo_url,
        storagePath: row.storage_path || undefined,
        fileName: row.file_name || undefined,
        fileSizeBytes: typeof row.file_size_bytes === 'number' ? row.file_size_bytes : undefined,
        mimeType: row.mime_type || undefined,
        capturedAt: capturedAtIso
          ? new Intl.DateTimeFormat('id-ID', {
              timeZone: 'Asia/Jakarta',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false
            }).format(new Date(capturedAtIso))
          : undefined,
        capturedAtIso,
        uploadedAt: uploadedAtIso,
        latitude: typeof row.latitude === 'number' ? row.latitude : undefined,
        longitude: typeof row.longitude === 'number' ? row.longitude : undefined,
        gpsAccuracyMeters: typeof row.gps_accuracy_meters === 'number' ? row.gps_accuracy_meters : undefined,
        altitudeMeters: typeof row.altitude_meters === 'number' ? row.altitude_meters : undefined,
        headingDeg: typeof row.heading_deg === 'number' ? row.heading_deg : undefined,
        speedMps: typeof row.speed_mps === 'number' ? row.speed_mps : undefined,
        locationSource: row.location_source || undefined,
        permissionStatus: row.permission_status || undefined,
        geotagStatus: row.geotag_status || 'missing',
        captureMethod: row.capture_method === 'gallery' ? 'gallery' : 'camera',
        technicianId: row.technician_id || undefined,
        technicianName: row.technician_name || undefined,
        woNumber: row.wo_number || undefined,
        clientCaptureId: row.client_capture_id || undefined,
        sha256: row.sha256 || undefined,
        badgeText: typeof meta.badgeText === 'string' ? meta.badgeText : undefined,
        statusTag: typeof meta.statusTag === 'string' ? meta.statusTag : undefined,
        fieldNotes: typeof meta.fieldNotes === 'string' ? meta.fieldNotes : undefined,
        ...(meta.speedtest && typeof meta.speedtest === 'object' ? { speedtest: meta.speedtest } : {}),
        uploadStatus: 'uploaded'
      };
    });

    return { success: true, data: mapped };
  } catch (err: any) {
    return { success: false, data: [], error: err?.message || 'Gagal mengambil wo_photo_evidence.' };
  }
}

export async function hydrateTicketPhotoEvidenceFromSupabase<T extends Record<string, any>>(ticket: T): Promise<T> {
  if (!ticket || !ticket.id) return ticket;
  const evRes = await getWoPhotoEvidenceByTicketFromSupabase(String(ticket.id));
  if (!evRes.success || !Array.isArray(evRes.data) || evRes.data.length === 0) {
    return ticket;
  }

  const prevTr = ticket.technicalReport && typeof ticket.technicalReport === 'object'
    ? ticket.technicalReport
    : {};
  const existingSlots: any[] = Array.isArray(prevTr.photoSlots) ? prevTr.photoSlots : [];
  const mergedByKey = new Map<string, any>();

  // Start with wo_photo_evidence rows (ordered newest first -> keep first per slotKey)
  for (const dbSlot of evRes.data) {
    if (dbSlot?.slotKey && !mergedByKey.has(dbSlot.slotKey)) {
      mergedByKey.set(dbSlot.slotKey, dbSlot);
    }
  }
  // Overlay any slots already recorded in work_orders.technical_report.photoSlots if newer or missing from table (e.g. fat_port)
  for (const s of existingSlots) {
    if (!s || !s.slotKey) continue;
    const prev = mergedByKey.get(s.slotKey);
    if (!prev) {
      mergedByKey.set(s.slotKey, s);
      continue;
    }
    const prevTs = prev.uploadedAt ? Date.parse(prev.uploadedAt) : 0;
    const nextTs = s.uploadedAt ? Date.parse(s.uploadedAt) : 0;
    if (Number.isFinite(nextTs) && (!Number.isFinite(prevTs) || nextTs >= prevTs)) {
      mergedByKey.set(s.slotKey, {
        ...prev,
        ...s,
        ...(s.speedtest !== undefined ? { speedtest: s.speedtest } : prev.speedtest ? { speedtest: prev.speedtest } : {})
      });
    } else if (s.speedtest && !prev.speedtest) {
      mergedByKey.set(s.slotKey, { ...prev, speedtest: s.speedtest });
    }
  }

  const mergedSlots = Array.from(mergedByKey.values());
  const mergedPhotos = mergedSlots.map(s => s?.url).filter(Boolean);

  return {
    ...ticket,
    technicalReport: {
      ...prevTr,
      ticketId: prevTr.ticketId || ticket.id,
      photoSlots: mergedSlots,
      photos: mergedPhotos.length > 0 ? mergedPhotos : prevTr.photos
    },
    photoEvidenceCount: mergedSlots.length
  };
}

export async function appendDistributionLogToSupabase(entry: {
  id: string;
  ticketId?: string;
  woNumber: string;
  importBatchId?: string;
  contractorId?: string;
  contractorName?: string;
  area?: string;
  leaderId?: string;
  leaderName?: string;
  distributionStatus: string;
  distributionNotes?: string;
  distributedAt: string;
  distributedBy?: string;
  payload?: Record<string, any>;
}): Promise<{ persisted: boolean; skippedSchemaPending?: boolean }> {
  const client = getSupabaseBackendClient();
  if (!client) return { persisted: false };
  try {
    const { error } = await client.from('wo_distribution_logs').insert([
      {
        id: entry.id,
        ticket_id: entry.ticketId || null,
        wo_number: entry.woNumber,
        import_batch_id: entry.importBatchId || null,
        contractor_id: entry.contractorId || null,
        contractor_name: entry.contractorName || null,
        area: entry.area || null,
        leader_id: entry.leaderId || null,
        leader_name: entry.leaderName || null,
        distribution_status: entry.distributionStatus,
        distribution_notes: entry.distributionNotes || null,
        distributed_at: entry.distributedAt,
        distributed_by: entry.distributedBy || null,
        payload: entry.payload || {}
      }
    ]);
    if (error) {
      const code = String(error.code || '');
      if (code === '42P01' || code === 'PGRST205' || String(error.message || '').includes('does not exist')) {
        return { persisted: false, skippedSchemaPending: true };
      }
      console.warn('[Supabase DAL] appendDistributionLog warning:', error.message);
      return { persisted: false };
    }
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

/**
 * Soft deletes a Work Order in Supabase.
 * Checks ID availability, verifies record existence, returns updated ticket, retains audit trail.
 */
export async function deleteWorkOrderFromSupabase(
  id: string,
  reason?: string,
  deletedBy?: string
): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID Work Order wajib diisi.' } };
  }

  const cleanId = id.trim();
  const actor = String(deletedBy || '').trim() || 'Superadmin';
  const cleanReason = String(reason || '').trim() || 'Soft deleted via Superadmin';

  if (PROTECTED_PRODUCTION_WO_IDS.has(cleanId)) {
    return {
      success: false,
      error: {
        code: 'PROTECTED_RECORD',
        message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
      }
    };
  }

  try {
    let { data: existingCheck, error: lookupError } = await client
      .from('work_orders')
      .select('id, wo_number, is_deleted')
      .eq('id', cleanId)
      .maybeSingle();

    if (!lookupError && !existingCheck) {
      const normWo = normalizeWoNumber(cleanId);
      if (normWo) {
        const byWo = await client
          .from('work_orders')
          .select('id, wo_number, is_deleted')
          .ilike('wo_number', normWo)
          .eq('is_deleted', false)
          .limit(1)
          .maybeSingle();
        if (!byWo.error && byWo.data) {
          existingCheck = byWo.data;
        }
      }
    }

    if (lookupError) {
      return { success: false, error: classifySupabaseError(lookupError) };
    }

    if (!existingCheck) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', isNotFound: true, message: `Work Order dengan ID "${cleanId}" tidak ditemukan.` }
      };
    }

    if (PROTECTED_PRODUCTION_WO_IDS.has(existingCheck.id) || PROTECTED_PRODUCTION_WO_IDS.has(existingCheck.wo_number)) {
      return {
        success: false,
        error: {
          code: 'PROTECTED_RECORD',
          message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
        }
      };
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('work_orders')
      .update({
        is_deleted: true,
        deleted_at: nowIso,
        deleted_by: actor,
        deletion_reason: cleanReason,
        updated_at: nowIso,
        updated_by: actor
      })
      .eq('id', existingCheck.id)
      .select('*');

    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] deleteWorkOrder error:', classified.message);
      return { success: false, error: classified };
    }

    if (!data || data.length === 0) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', isNotFound: true, message: `Work Order dengan ID "${cleanId}" tidak ditemukan.` }
      };
    }

    return { success: true, data: postgresRowToTicket(data[0]) };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Archives a Work Order in Supabase.
 * Checks ID availability, verifies record existence, returns updated ticket.
 */
export async function archiveWorkOrderInSupabase(id: string, archivedBy?: string): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID Work Order wajib diisi.' } };
  }

  const cleanId = id.trim();

  if (PROTECTED_PRODUCTION_WO_IDS.has(cleanId)) {
    return {
      success: false,
      error: {
        code: 'PROTECTED_RECORD',
        message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
      }
    };
  }

  try {
    const { data: existingCheck } = await client
      .from('work_orders')
      .select('id, wo_number')
      .eq('id', cleanId)
      .maybeSingle();

    if (existingCheck && (PROTECTED_PRODUCTION_WO_IDS.has(existingCheck.id) || PROTECTED_PRODUCTION_WO_IDS.has(existingCheck.wo_number))) {
      return {
        success: false,
        error: {
          code: 'PROTECTED_RECORD',
          message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
        }
      };
    }

    const { data, error } = await client
      .from('work_orders')
      .update({
        is_archived: true,
        archived_at: new Date().toISOString(),
        archived_by: archivedBy || 'System',
        updated_at: new Date().toISOString()
      })
      .eq('id', cleanId)
      .select('*');

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    if (!data || data.length === 0) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', isNotFound: true, message: `Work Order dengan ID "${cleanId}" tidak ditemukan.` }
      };
    }

    return { success: true, data: postgresRowToTicket(data[0]) };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Restores an archived or soft-deleted Work Order in Supabase.
 * Checks ID availability, verifies record existence, returns restored ticket.
 */
export async function restoreWorkOrderInSupabase(id: string, restoredBy?: string): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!id || typeof id !== 'string' || !id.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID Work Order wajib diisi.' } };
  }

  const cleanId = id.trim();
  const actor = String(restoredBy || '').trim() || 'Superadmin';

  if (PROTECTED_PRODUCTION_WO_IDS.has(cleanId)) {
    return {
      success: false,
      error: {
        code: 'PROTECTED_RECORD',
        message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
      }
    };
  }

  try {
    let { data: existingCheck, error: lookupError } = await client
      .from('work_orders')
      .select('id, wo_number, is_deleted, is_archived')
      .eq('id', cleanId)
      .maybeSingle();

    if (!lookupError && !existingCheck) {
      const normWo = normalizeWoNumber(cleanId);
      if (normWo) {
        const byWo = await client
          .from('work_orders')
          .select('id, wo_number, is_deleted, is_archived')
          .ilike('wo_number', normWo)
          .order('deleted_at', { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();
        if (!byWo.error && byWo.data) {
          existingCheck = byWo.data;
        }
      }
    }

    if (lookupError) {
      return { success: false, error: classifySupabaseError(lookupError) };
    }

    if (!existingCheck) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', isNotFound: true, message: `Work Order dengan ID "${cleanId}" tidak ditemukan.` }
      };
    }

    if (PROTECTED_PRODUCTION_WO_IDS.has(existingCheck.id) || PROTECTED_PRODUCTION_WO_IDS.has(existingCheck.wo_number)) {
      return {
        success: false,
        error: {
          code: 'PROTECTED_RECORD',
          message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
        }
      };
    }

    // Check if restoring a soft-deleted WO would collide with an already re-imported active WO
    const normExistingWo = normalizeWoNumber(existingCheck.wo_number || '');
    if (existingCheck.is_deleted && normExistingWo) {
      const { data: activeConflict } = await client
        .from('work_orders')
        .select('id, wo_number')
        .eq('is_deleted', false)
        .ilike('wo_number', normExistingWo)
        .neq('id', existingCheck.id)
        .limit(1)
        .maybeSingle();

      if (activeConflict) {
        return {
          success: false,
          error: {
            code: 'DUPLICATE_ACTIVE_WO',
            isDuplicate: true,
            message: `Tidak dapat memulihkan WO ${existingCheck.wo_number} karena sudah terdapat WO aktif dengan nomor yang sama (${activeConflict.id}).`
          }
        };
      }
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('work_orders')
      .update({
        is_deleted: false,
        deleted_at: null,
        deleted_by: null,
        deletion_reason: null,
        is_archived: false,
        archived_at: null,
        archived_by: null,
        updated_at: nowIso,
        updated_by: actor
      })
      .eq('id', existingCheck.id)
      .select('*');

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    if (!data || data.length === 0) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', isNotFound: true, message: `Work Order dengan ID "${cleanId}" tidak ditemukan.` }
      };
    }

    return { success: true, data: postgresRowToTicket(data[0]) };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Fetches soft-deleted Work Orders for Superadmin Recovery / Restore Console.
 */
export async function getDeletedWorkOrdersFromSupabase(
  options: { limit?: number; search?: string } = {}
): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const limit = Math.min(1000, Math.max(1, Number(options.limit || 200) || 200));
  const cleanSearch = sanitizePostgrestIlikeTerm(options.search || '');

  const buildQuery = (cols: string) => {
    let q = client
      .from('work_orders')
      .select(cols)
      .eq('is_deleted', true);

    if (cleanSearch) {
      q = q.or(
        `wo_number.ilike.%${cleanSearch}%,id_customer.ilike.%${cleanSearch}%,customer_name.ilike.%${cleanSearch}%,area.ilike.%${cleanSearch}%,contractor_name.ilike.%${cleanSearch}%`
      );
    }

    return q
      .order('deleted_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true })
      .limit(limit);
  };

  try {
    let data: any[] | null = null;
    let error: any = null;
    let forceWildcard = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const res = await buildQuery(forceWildcard ? '*' : getCompatWorkOrderListColumns());
      data = res.data as any;
      error = res.error;
      if (!error || !isMissingSchemaObjectError(error) || forceWildcard) {
        break;
      }
      const recorded = recordMissingWorkOrderColumn(error);
      if (!recorded) forceWildcard = true;
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }

    return { success: true, data: (data || []).map(postgresRowToTicket) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Hard-deletes a sandbox Work Order strictly from public.work_orders table.
 * SAFETY RULE: Only records with wo_number starting with 'WO-SANDBOX-' can be deleted.
 * All production WO numbers are strictly rejected.
 */
export async function deleteSandboxWorkOrderHardFromSupabase(woNumber: string): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const cleanWo = normalizeWoNumber(woNumber);
  if (!cleanWo || !cleanWo.toUpperCase().startsWith('WO-SANDBOX-')) {
    return {
      success: false,
      error: {
        code: 'SECURITY_VIOLATION',
        message: `Operasi hard-delete dilarang untuk nomor WO selain prefix sandbox (WO-SANDBOX-). Target: "${woNumber}"`
      }
    };
  }

  try {
    const { error } = await client
      .from('work_orders')
      .delete()
      .ilike('wo_number', cleanWo);

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    return { success: true, data: true };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Checks whether an active (non-deleted) replacement Work Order already exists
 * for the given original WO ID via JSONB payload->>rescheduledFromWoId.
 */
export async function findReplacementWorkOrderByOriginalIdInSupabase(
  originalWoId: string
): Promise<SupabaseOpResult<any | null>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanOrigId = String(originalWoId || '').trim();
  if (!cleanOrigId) {
    return { success: true, data: null };
  }

  try {
    const { data, error } = await client
      .from('work_orders')
      .select('*')
      .eq('is_deleted', false)
      .filter('payload->>rescheduledFromWoId', 'eq', cleanOrigId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      return { success: false, error: classifySupabaseError(error, { table: 'work_orders', operation: 'SELECT' }) };
    }
    return { success: true, data: data ? postgresRowToTicket(data) : null };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'work_orders', operation: 'SELECT' }) };
  }
}

/**
 * Lists existing active WO numbers matching a given prefix to compute collision-free
 * reschedule WO numbers (e.g. WO-123-RS1, WO-123-RS2).
 */
export async function listWoNumbersByPrefixFromSupabase(
  prefix: string
): Promise<SupabaseOpResult<string[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanPrefix = normalizeWoNumber(prefix);
  if (!cleanPrefix) {
    return { success: true, data: [] };
  }

  try {
    const { data, error } = await client
      .from('work_orders')
      .select('wo_number')
      .eq('is_deleted', false)
      .ilike('wo_number', `${escapePostgrestLikeValue(cleanPrefix)}%`)
      .limit(500);

    if (error) {
      return { success: false, error: classifySupabaseError(error, { table: 'work_orders', operation: 'SELECT' }) };
    }
    const woList = (data || [])
      .map((r: any) => String(r?.wo_number || '').trim())
      .filter(Boolean);
    return { success: true, data: woList };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'work_orders', operation: 'SELECT' }) };
  }
}

/**
 * Batch lookup of existing active replacement Work Orders for a slice of original WO IDs
 * using the idx_work_orders_rescheduled_from expression index.
 */
export async function findReplacementWorkOrdersByOriginalIdsInSupabase(
  originalWoIds: string[]
): Promise<SupabaseOpResult<Map<string, any>>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanIds = Array.from(new Set((originalWoIds || []).map(id => String(id || '').trim()).filter(Boolean)));
  const out = new Map<string, any>();
  if (cleanIds.length === 0) return { success: true, data: out };

  try {
    for (let i = 0; i < cleanIds.length; i += 80) {
      const slice = cleanIds.slice(i, i + 80);
      let forceWildcard = false;
      let data: any[] | null = null;
      let error: any = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        const selectCols = forceWildcard ? '*' : getCompatWorkOrderListColumns();
        const res = await client
          .from('work_orders')
          .select(selectCols)
          .eq('is_deleted', false)
          .in('payload->>rescheduledFromWoId', slice)
          .order('created_at', { ascending: false });
        data = res.data as any;
        error = res.error;
        if (!error || !isMissingSchemaObjectError(error)) break;
        const recorded = recordMissingWorkOrderColumn(error);
        if (!recorded) {
          if (forceWildcard) break;
          forceWildcard = true;
        }
      }

      if (error) {
        return { success: false, error: classifySupabaseError(error, { table: 'work_orders', operation: 'SELECT' }) };
      }
      for (const row of data || []) {
        const ticket = postgresRowToTicket(row);
        const origId = String(ticket?.rescheduledFromWoId || row?.payload?.rescheduledFromWoId || '').trim();
        if (origId && !out.has(origId)) {
          out.set(origId, ticket);
        }
      }
    }
    return { success: true, data: out };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'work_orders', operation: 'SELECT' }) };
  }
}

/**
 * Batch lookup of active WO numbers matching multiple `-RS` prefixes in minimal roundtrips.
 */
export async function listWoNumbersByPrefixesFromSupabaseBatch(
  prefixes: string[]
): Promise<SupabaseOpResult<Set<string>>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanPrefixes = Array.from(new Set((prefixes || []).map(p => normalizeWoNumber(p)).filter(Boolean)));
  const resultSet = new Set<string>();
  if (cleanPrefixes.length === 0) return { success: true, data: resultSet };

  try {
    for (let i = 0; i < cleanPrefixes.length; i += 25) {
      const slice = cleanPrefixes.slice(i, i + 25);
      const orClause = slice
        .map(p => `wo_number.ilike.${sanitizePostgrestQuotedValue(`${escapePostgrestLikeValue(p)}%`)}`)
        .join(',');
      const { data, error } = await client
        .from('work_orders')
        .select('wo_number')
        .eq('is_deleted', false)
        .or(orClause)
        .limit(1000);
      if (error) {
        return { success: false, error: classifySupabaseError(error, { table: 'work_orders', operation: 'SELECT' }) };
      }
      for (const row of data || []) {
        const w = String(row?.wo_number || '').trim();
        if (w) resultSet.add(w.toUpperCase().replace(/\s+/g, ''));
      }
    }
    return { success: true, data: resultSet };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'work_orders', operation: 'SELECT' }) };
  }
}

/**
 * Compensating rollback helper strictly for newly inserted replacement Work Orders
 * when the subsequent old-WO update fails during Reschedule Overdue WO.
 */
export async function rollbackRescheduleCreatedWorkOrderInSupabase(
  newWoId: string,
  expectedOriginalWoId: string
): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanNewId = String(newWoId || '').trim();
  const cleanOrigId = String(expectedOriginalWoId || '').trim();
  if (!cleanNewId || !cleanOrigId || PROTECTED_PRODUCTION_WO_IDS.has(cleanNewId)) {
    return {
      success: false,
      error: { code: 'INVALID_ROLLBACK_TARGET', message: 'Target rollback WO reschedule tidak valid.' }
    };
  }

  try {
    const { data: row, error: fetchErr } = await client
      .from('work_orders')
      .select('id, payload')
      .eq('id', cleanNewId)
      .maybeSingle();

    if (fetchErr) {
      return { success: false, error: classifySupabaseError(fetchErr, { table: 'work_orders', operation: 'SELECT' }) };
    }
    if (!row) {
      return { success: true, data: true };
    }
    const rowFromId = String(row?.payload?.rescheduledFromWoId || '').trim();
    if (rowFromId !== cleanOrigId) {
      return {
        success: false,
        error: { code: 'ROLLBACK_MISMATCH', message: 'WO target bukan hasil reschedule dari WO asal yang diharapkan.' }
      };
    }

    const { error: delErr } = await client
      .from('work_orders')
      .delete()
      .eq('id', cleanNewId);

    if (!delErr) {
      return { success: true, data: true };
    }

    // Fallback to soft-delete if RLS/FK prevents hard delete
    const nowIso = new Date().toISOString();
    const { error: softErr } = await client
      .from('work_orders')
      .update({
        is_deleted: true,
        deleted_at: nowIso,
        deleted_by: 'SYSTEM_RESCHEDULE_ROLLBACK',
        deletion_reason: `Compensating rollback for failed reschedule of ${cleanOrigId}`,
        updated_at: nowIso
      })
      .eq('id', cleanNewId);

    if (softErr) {
      return { success: false, error: classifySupabaseError(softErr, { table: 'work_orders', operation: 'DELETE' }) };
    }
    return { success: true, data: true };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'work_orders', operation: 'DELETE' }) };
  }
}

/**
 * Hardened Bulk Import of Work Orders to Supabase.
 * - WO Number is strictly mandatory; empty numbers are rejected and logged.
 * - Consistently normalizes WO numbers across all channels.
 * - Reports in-file duplicates and existing Supabase duplicates separately.
 * - Relies on the database unique constraint as the primary protection against duplicates.
 * - Handles PostgreSQL error 23505 as duplicate conflict.
 * - Never overwrites or mutates existing Work Orders.
 * - Returns accurate breakdown: totalSubmitted, imported, skippedDuplicates, invalidCount, failedCount.
 * - Ensures failed batches are never reported as successful.
 */
export async function bulkImportWorkOrdersToSupabase(
  tickets: any[],
  batchId?: string,
  importedBy?: string
): Promise<SupabaseOpResult<BulkImportResult>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const result: BulkImportResult = {
    totalSubmitted: Array.isArray(tickets) ? tickets.length : 0,
    imported: 0,
    skippedDuplicates: 0,
    invalidCount: 0,
    failedCount: 0,
    partialSuccess: false,
    importedWoNumbers: [],
    failedWoNumbers: [],
    duplicateInFileWoNumbers: [],
    duplicateExistingWoNumbers: [],
    invalidRows: [],
    failedErrors: []
  };

  if (!Array.isArray(tickets) || tickets.length === 0) {
    return { success: true, data: result };
  }

  try {
    // 1. Validate each ticket (non-empty WO, valid types, valid date if provided) & detect intra-file duplicates
    const validBatchMap = new Map<string, any>();

    tickets.forEach((t, index) => {
      if (!t || typeof t !== 'object') {
        result.invalidCount++;
        result.invalidRows.push({ index: index + 1, reason: 'Baris data kosong atau bukan objek.' });
        return;
      }

      const rawWoVal = t.woNumber ?? t.workOrderNumber ?? t.wo_number ?? '';
      const rawTrimmed = (typeof rawWoVal === 'string' || typeof rawWoVal === 'number')
        ? String(rawWoVal).trim()
        : '';
      const normWo = normalizeWoNumber(rawWoVal);
      const canonicalKey = canonicalWoKey(rawWoVal);

      if (!normWo || normWo.length < 3) {
        result.invalidCount++;
        result.invalidRows.push({
          index: index + 1,
          reason: 'Nomor WO kosong atau tidak memenuhi panjang minimum 3 karakter.',
          rawWo: String(rawWoVal)
        });
        return;
      }

      // Validate primitive types on customer identity & name fields
      const rawCustVal = t.idCustomer ?? t.customerId;
      if (rawCustVal !== undefined && rawCustVal !== null && typeof rawCustVal !== 'string' && typeof rawCustVal !== 'number') {
        result.invalidCount++;
        result.invalidRows.push({
          index: index + 1,
          reason: 'Tipe data Customer ID harus berupa string atau angka.',
          rawWo: normWo
        });
        return;
      }
      const rawCustNameVal = t.customerName ?? t.endUserName;
      if (rawCustNameVal !== undefined && rawCustNameVal !== null && typeof rawCustNameVal !== 'string' && typeof rawCustNameVal !== 'number') {
        result.invalidCount++;
        result.invalidRows.push({
          index: index + 1,
          reason: 'Tipe data Customer Name harus berupa teks.',
          rawWo: normWo
        });
        return;
      }

      // Reject explicitly malformed appointmentDate rather than silently erasing it
      const rawAppDate = t.appointmentDate;
      let normalizedAppDate: string | null = null;
      if (rawAppDate !== undefined && rawAppDate !== null && String(rawAppDate).trim() !== '' && String(rawAppDate).trim() !== '-' && String(rawAppDate).trim().toLowerCase() !== 'null') {
        normalizedAppDate = toDateOnlyString(rawAppDate);
        if (!normalizedAppDate) {
          result.invalidCount++;
          result.invalidRows.push({
            index: index + 1,
            reason: `Format Appointment Date "${String(rawAppDate)}" tidak valid atau bukan tanggal kalender sah.`,
            rawWo: normWo
          });
          return;
        }
      }

      const sanitizedTicket = extractWhitelistPayloadFromObject(t, {
        preserveInternalDistributionFields: true,
        preserveExplicitTestOperationalFields: true
      });
      if (t.createdAt && typeof t.createdAt === 'string') sanitizedTicket.createdAt = t.createdAt;

      if (validBatchMap.has(canonicalKey)) {
        result.skippedDuplicates++;
        result.duplicateInFileWoNumbers.push(normWo);
        return;
      }

      validBatchMap.set(canonicalKey, {
        ...sanitizedTicket,
        appointmentDate: normalizedAppDate ?? (sanitizedTicket.appointmentDate || undefined),
        canonicalKey,
        normWo,
        rawTrimmed
      });
    });

    const uniqueCandidates = Array.from(validBatchMap.values());
    if (uniqueCandidates.length === 0) {
      const onlyInvalid = result.invalidCount > 0 && result.skippedDuplicates === 0;
      return {
        success: !onlyInvalid && result.failedCount === 0,
        data: result,
        ...(onlyInvalid
          ? {
              error: {
                code: 'VALIDATION_ERROR',
                httpStatus: 400,
                isValidationError: true,
                message: result.invalidRows[0]?.reason || 'Semua baris import tidak valid.'
              }
            }
          : {})
      };
    }

    // 2. Non-destructive ID Customer merge for active existing WOs (Existing Non-Empty > Incoming)
    const incomingCustomerIds = Array.from(
      new Set(
        uniqueCandidates
          .map(c => canonicalCustomerKey(c.idCustomer ?? c.customerId))
          .filter(Boolean)
      )
    );
    if (incomingCustomerIds.length > 0) {
      const activeByCustomer = new Map<string, Record<string, any>[]>();
      for (let i = 0; i < incomingCustomerIds.length; i += 100) {
        const cidSlice = incomingCustomerIds.slice(i, i + 100);
        const [byIdCustRes, byCustIdRes] = await Promise.all([
          selectActiveWorkOrdersByInFilterCompat(client, 'id_customer', cidSlice),
          selectActiveWorkOrdersByInFilterCompat(client, 'customer_id', cidSlice)
        ]);
        const seenRowIds = new Set<string>();
        const combinedRows = [...(byIdCustRes.data || []), ...(byCustIdRes.data || [])];
        for (const row of combinedRows) {
          if (!row?.id || seenRowIds.has(row.id)) continue;
          seenRowIds.add(row.id);
          const cid = canonicalCustomerKey(row.id_customer ?? row.customer_id);
          if (!cid) continue;
          if (!activeByCustomer.has(cid)) activeByCustomer.set(cid, []);
          activeByCustomer.get(cid)!.push(row);
        }
      }

      for (const candidate of uniqueCandidates) {
        const cid = canonicalCustomerKey(candidate.idCustomer ?? candidate.customerId);
        if (!cid) continue;
        const matchedExistingRows = activeByCustomer.get(cid) || [];
        for (const existingRow of matchedExistingRows) {
          const mergeRes = computeNonDestructiveCustomerMerge(existingRow, candidate);
          const patchKeys = Object.keys(mergeRes.postgresPatch);
          if (patchKeys.length === 0) continue;

          let safePatch = stripMissingWorkOrderOptionalColumns({
            ...mergeRes.postgresPatch,
            updated_at: new Date().toISOString(),
            updated_by: importedBy || 'ImportMerge'
          });
          for (let attempt = 0; attempt <= WORK_ORDER_OPTIONAL_COMPAT_COLS.length; attempt++) {
            const { error: patchErr } = await client
              .from('work_orders')
              .update(safePatch)
              .eq('id', existingRow.id)
              .eq('is_deleted', false)
              .eq('is_archived', false);
            if (!patchErr || !isMissingSchemaObjectError(patchErr)) {
              if (!patchErr) {
                Object.assign(existingRow, mergeRes.postgresPatch);
              }
              break;
            }
            const missingCol = recordMissingWorkOrderColumn(patchErr);
            if (!missingCol || missingCol === 'payload') break;
            safePatch = stripMissingWorkOrderOptionalColumns(safePatch, [missingCol]);
          }
        }
      }
    }

    // 3. Query Supabase for existing WO numbers in chunks of 150
    const existingInDbCanonicalSet = new Set<string>();
    const checkChunkSize = 150;

    for (let i = 0; i < uniqueCandidates.length; i += checkChunkSize) {
      const slice = uniqueCandidates.slice(i, i + checkChunkSize);
      const sliceWoList = Array.from(
        new Set(
          slice.flatMap(c => [c.normWo, c.rawTrimmed, c.rawTrimmed.toUpperCase()]).filter(Boolean)
        )
      );

      const { data: existingRows, error: searchError } = await client
        .from('work_orders')
        .select('wo_number')
        .eq('is_deleted', false)
        .in('wo_number', sliceWoList);

      if (searchError) {
        const classified = classifySupabaseError(searchError, { table: 'work_orders', operation: 'duplicate_check' });
        console.error('[Supabase DAL] bulkImport duplicate check query failed:', classified.message);
        return { success: false, error: classified };
      }

      (existingRows || []).forEach(r => {
        const key = canonicalWoKey(r.wo_number);
        if (key) existingInDbCanonicalSet.add(key);
      });
    }

    // 4. Separate candidate rows: skip those already in DB, prepare fresh rows
    const rowsToInsert: Record<string, any>[] = [];

    for (const candidate of uniqueCandidates) {
      if (existingInDbCanonicalSet.has(candidate.canonicalKey)) {
        result.skippedDuplicates++;
        result.duplicateExistingWoNumbers.push(candidate.normWo);
      } else {
        const row = stripMissingWorkOrderOptionalColumns(
          ticketToPostgresRow({
            ...candidate,
            woNumber: candidate.normWo,
            workOrderNumber: candidate.normWo,
            additionalFields: {},
            unmappedHeaders: [],
            importBatchId: batchId || `batch_${Date.now()}`,
            importedAt: new Date().toISOString(),
            updatedBy: importedBy || 'Import'
          })
        );
        rowsToInsert.push(row);
      }
    }

    // 4. Primary Defense: Insert fresh rows in chunks of 50 with schema-compat retry & row-level isolation on failure
    const insertChunkSize = 50;

    for (let i = 0; i < rowsToInsert.length; i += insertChunkSize) {
      let chunk = rowsToInsert.slice(i, i + insertChunkSize).map(r => stripMissingWorkOrderOptionalColumns(r));
      let insertError: any = null;
      for (let attempt = 0; attempt <= WORK_ORDER_OPTIONAL_COMPAT_COLS.length; attempt++) {
        const res = await client.from('work_orders').insert(chunk);
        insertError = res.error;
        if (!insertError || !isMissingSchemaObjectError(insertError)) {
          break;
        }
        const missingCol = recordMissingWorkOrderColumn(insertError);
        if (!missingCol || missingCol === 'payload') break;
        chunk = chunk.map(r => stripMissingWorkOrderOptionalColumns(r, [missingCol]));
      }

      if (insertError) {
        const classified = classifySupabaseError(insertError, { table: 'work_orders', operation: 'bulk_insert' });

        if (!classified.isUnavailable) {
          // Isolate duplicate (23505) or single-row validation failures without losing valid rows in this chunk
          for (const rawSingleRow of chunk) {
            let singleRow = stripMissingWorkOrderOptionalColumns(rawSingleRow);
            let singleErr: any = null;
            for (let attempt = 0; attempt <= WORK_ORDER_OPTIONAL_COMPAT_COLS.length; attempt++) {
              const sRes = await client.from('work_orders').insert([singleRow]);
              singleErr = sRes.error;
              if (!singleErr || !isMissingSchemaObjectError(singleErr)) {
                break;
              }
              const missingCol = recordMissingWorkOrderColumn(singleErr);
              if (!missingCol || missingCol === 'payload') break;
              singleRow = stripMissingWorkOrderOptionalColumns(singleRow, [missingCol]);
            }
            if (singleErr) {
              const singleClassified = classifySupabaseError(singleErr, { table: 'work_orders', operation: 'single_insert_fallback' });
              if (singleClassified.isDuplicate || singleClassified.code === '23505') {
                result.skippedDuplicates++;
                result.duplicateExistingWoNumbers.push(singleRow.wo_number);
              } else {
                result.failedCount++;
                result.failedWoNumbers.push(singleRow.wo_number);
                result.failedErrors.push(`Gagal mengimpor WO ${singleRow.wo_number}: ${singleClassified.message}`);
              }
            } else {
              result.imported++;
              result.importedWoNumbers.push(singleRow.wo_number);
            }
          }
        } else {
          result.failedCount += chunk.length;
          chunk.forEach(r => result.failedWoNumbers.push(r.wo_number));
          result.failedErrors.push(`Gagal mengimpor chunk ${i + 1}-${i + chunk.length}: ${classified.message}`);
        }
      } else {
        result.imported += chunk.length;
        chunk.forEach(r => result.importedWoNumbers.push(r.wo_number));
      }
    }

    const hasFailed = result.failedCount > 0 || result.failedErrors.length > 0;
    result.partialSuccess = result.imported > 0 && hasFailed;
    return {
      success: !hasFailed,
      data: result,
      ...(hasFailed
        ? {
            error: {
              code: result.partialSuccess ? 'PARTIAL_IMPORT_FAILURE' : 'BULK_IMPORT_FAILED',
              httpStatus: result.partialSuccess ? 207 : 500,
              message: result.failedErrors[0] || `${result.failedCount} Work Order gagal disimpan ke database.`
            }
          }
        : {})
    };
  } catch (err: any) {
    const classified = classifySupabaseError(err, { table: 'work_orders', operation: 'bulk_import' });
    return { success: false, data: result, error: classified };
  }
}


// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: CONTRACTORS
// ------------------------------------------------------------------------------

export function mapSupabaseContractorToModel(row: any): any {
  if (!row) return null;
  const rawAreas = row.coverageAreas ?? row.coverage_areas ?? [];
  const coverageAreas = Array.isArray(rawAreas) ? rawAreas : [];
  return {
    ...row,
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    code: String(row.code ?? ''),
    coverageAreas,
    coverage_areas: coverageAreas,
    leaderId: row.leaderId ?? row.leader_id ?? null,
    leaderName: row.leaderName ?? row.leader_name ?? '',
    leaderPhone: row.leaderPhone ?? row.leader_phone ?? '',
    leaderEmail: row.leaderEmail ?? row.leader_email ?? '',
    active: row.active !== false,
    isArchived: Boolean(row.isArchived ?? row.is_archived),
    archivedAt: row.archivedAt ?? row.archived_at ?? null,
    createdAt: row.createdAt ?? row.created_at ?? new Date().toISOString(),
    updatedAt: row.updatedAt ?? row.updated_at ?? new Date().toISOString()
  };
}

export async function getContractorsFromSupabase(includeArchived = false): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    let q = client.from('contractors').select('*');
    if (!includeArchived) {
      q = q.eq('is_archived', false).eq('active', true);
    }
    const { data, error } = await q.order('name', { ascending: true });
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: (data || []).map(mapSupabaseContractorToModel) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function getContractorByIdFromSupabase(id: string): Promise<SupabaseOpResult<any | null>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const { data, error } = await client.from('contractors').select('*').eq('id', id).maybeSingle();
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: data ? mapSupabaseContractorToModel(data) : null };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function insertContractorToSupabase(contractor: any): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const row = {
      id: contractor.id || `contractor_${Date.now()}`,
      name: contractor.name,
      code: contractor.code || null,
      coverage_areas: Array.isArray(contractor.coverageAreas) ? contractor.coverageAreas : [],
      leader_id: contractor.leaderId || null,
      leader_name: contractor.leaderName || null,
      phone: contractor.phone || null,
      email: contractor.email || null,
      active: contractor.active !== false,
      is_archived: Boolean(contractor.isArchived),
      archived_at: contractor.archivedAt || null,
      payload: contractor.payload && typeof contractor.payload === 'object' ? contractor.payload : {},
      created_at: contractor.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    const { data, error } = await client.from('contractors').insert([row]).select().maybeSingle();
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: data ? mapSupabaseContractorToModel(data) : null };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function updateContractorInSupabase(id: string, updates: any): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const updateRow: Record<string, any> = { updated_at: new Date().toISOString() };
    if (updates.name !== undefined) updateRow.name = updates.name;
    if (updates.code !== undefined) updateRow.code = updates.code;
    if (updates.coverageAreas !== undefined) updateRow.coverage_areas = updates.coverageAreas;
    if (updates.leaderId !== undefined) updateRow.leader_id = updates.leaderId;
    if (updates.leaderName !== undefined) updateRow.leader_name = updates.leaderName;
    if (updates.phone !== undefined) updateRow.phone = updates.phone;
    if (updates.email !== undefined) updateRow.email = updates.email;
    if (updates.active !== undefined) updateRow.active = updates.active;
    if (updates.isArchived !== undefined) updateRow.is_archived = updates.isArchived;
    if (updates.archivedAt !== undefined) updateRow.archived_at = updates.archivedAt;

    const { data, error } = await client.from('contractors').update(updateRow).eq('id', id).select().maybeSingle();
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: data ? mapSupabaseContractorToModel(data) : null };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: COVERAGE AREAS
// ------------------------------------------------------------------------------

export async function getCoverageAreasFromSupabase(onlyActive = true): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    let q = client.from('coverage_areas').select('*');
    if (onlyActive) q = q.eq('active', true);
    const { data, error } = await q.order('name', { ascending: true });
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: data || [] };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function insertCoverageAreaToSupabase(area: any): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const row = {
      id: area.id || `area_${Date.now()}`,
      name: area.name,
      clusters: Array.isArray(area.clusters) ? area.clusters : [],
      active: area.active !== false,
      payload: area.payload && typeof area.payload === 'object' ? area.payload : {},
      created_at: area.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    const { data, error } = await client.from('coverage_areas').insert([row]).select().maybeSingle();
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: TICKET LIVE-CHAT MESSAGES
// ------------------------------------------------------------------------------

const TICKET_MESSAGE_COLUMNS = [
  'id',
  'ticket_id',
  'wo_number',
  'sender_id',
  'sender_name',
  'sender_role',
  'message_text',
  'attachments',
  'payload',
  'created_at'
].join(', ');

export const TICKET_MESSAGES_NON_PAGINATED_CHUNK_SIZE = 500;
export const TICKET_MESSAGES_NON_PAGINATED_MAX_CHUNKS = 40;
export const TICKET_MESSAGES_NON_PAGINATED_LIMIT =
  TICKET_MESSAGES_NON_PAGINATED_CHUNK_SIZE * TICKET_MESSAGES_NON_PAGINATED_MAX_CHUNKS;

const TICKET_MESSAGE_CURSOR_PREFIX = 'c1.';
const TICKET_MESSAGE_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;
const FORBIDDEN_CURSOR_CHARS_RE = /[\r\n\0"\\]/;
const MAX_CURSOR_ID_LENGTH = 200;

export interface TicketMessageCursor {
  createdAt: string;
  id: string;
}

export interface ParsedTicketMessageCursorResult {
  valid: boolean;
  mode?: 'none' | 'composite' | 'timestamp_only';
  createdAt?: string;
  id?: string;
  code?: 'INVALID_CURSOR';
  message?: string;
}

export interface TicketMessagesReadResult extends SupabaseOpResult<any[]> {
  hasMore?: boolean;
  nextCursor?: string | null;
  nextCursorCreatedAt?: string | null;
  nextCursorId?: string | null;
  isComplete?: boolean;
  truncated?: boolean;
  readLimit?: number;
  totalMessagesCount?: number | null;
  countSource?: 'server_exact' | 'unknown';
  countIsExact?: boolean;
}

export interface TicketMessagesPaginatedData {
  messages: any[];
  hasMore: boolean;
  nextCursor: string | null;
  nextCursorCreatedAt: string | null;
  nextCursorId: string | null;
  isComplete: boolean;
  truncated: boolean;
  cursorMode: 'none' | 'composite' | 'timestamp_only';
  totalMessagesCount?: number | null;
  countSource?: 'server_exact' | 'unknown';
  countIsExact?: boolean;
}

function parseTimestampEpochWithSubMs(raw?: string | null): { ms: number; subMs: number; valid: boolean } {
  const s = String(raw ?? '').trim();
  if (!s) return { ms: 0, subMs: 0, valid: false };
  const parsed = Date.parse(s);
  if (!Number.isFinite(parsed)) return { ms: 0, subMs: 0, valid: false };
  const fracMatch = s.match(/\.(\d+)/);
  const subMs = fracMatch ? Number((fracMatch[1] + '000000000').slice(3, 9)) : 0;
  return { ms: parsed, subMs: Number.isFinite(subMs) ? subMs : 0, valid: true };
}

export function compareTicketMessagesChronological(a: any, b: any): number {
  const ta = parseTimestampEpochWithSubMs(a?.timestamp ?? a?.created_at);
  const tb = parseTimestampEpochWithSubMs(b?.timestamp ?? b?.created_at);
  if (ta.ms !== tb.ms) return ta.ms - tb.ms;
  if (ta.subMs !== tb.subMs) return ta.subMs - tb.subMs;
  const ia = String(a?.id ?? '');
  const ib = String(b?.id ?? '');
  if (ia < ib) return -1;
  if (ia > ib) return 1;
  return 0;
}

export function isValidTicketMessageCursorTimestamp(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed !== raw || FORBIDDEN_CURSOR_CHARS_RE.test(trimmed)) return false;
  if (!TICKET_MESSAGE_TIMESTAMP_RE.test(trimmed)) return false;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed);
}

export function isValidTicketMessageCursorId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed !== raw) return false;
  if (trimmed.length > MAX_CURSOR_ID_LENGTH) return false;
  if (FORBIDDEN_CURSOR_CHARS_RE.test(trimmed)) return false;
  return true;
}

export function encodeTicketMessageCursor(createdAt: string, id: string): string | null {
  if (!isValidTicketMessageCursorTimestamp(createdAt) || !isValidTicketMessageCursorId(id)) {
    return null;
  }
  const payload = JSON.stringify({ t: createdAt, id });
  return `${TICKET_MESSAGE_CURSOR_PREFIX}${Buffer.from(payload, 'utf8').toString('base64url')}`;
}

export function parseTicketMessageCursor(
  rawBefore?: string | null,
  rawBeforeId?: string | null
): ParsedTicketMessageCursorResult {
  const beforeStr = rawBefore === undefined || rawBefore === null ? '' : String(rawBefore);
  const beforeIdStr = rawBeforeId === undefined || rawBeforeId === null ? '' : String(rawBeforeId);

  if (!beforeStr.trim() && !beforeIdStr.trim()) {
    return { valid: true, mode: 'none' };
  }

  if (!beforeStr.trim() && beforeIdStr.trim()) {
    return {
      valid: false,
      code: 'INVALID_CURSOR',
      message: 'Cursor pagination tidak valid: beforeId memerlukan timestamp before.'
    };
  }

  const trimmedBefore = beforeStr.trim();
  const trimmedBeforeId = beforeIdStr.trim();

  if (trimmedBefore.startsWith(TICKET_MESSAGE_CURSOR_PREFIX)) {
    const encoded = trimmedBefore.slice(TICKET_MESSAGE_CURSOR_PREFIX.length);
    if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
      return {
        valid: false,
        code: 'INVALID_CURSOR',
        message: 'Format cursor pagination tidak valid.'
      };
    }
    try {
      const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (
        !decoded ||
        typeof decoded !== 'object' ||
        Array.isArray(decoded) ||
        !isValidTicketMessageCursorTimestamp(decoded.t) ||
        !isValidTicketMessageCursorId(decoded.id)
      ) {
        return {
          valid: false,
          code: 'INVALID_CURSOR',
          message: 'Isi cursor pagination tidak valid.'
        };
      }
      if (trimmedBeforeId && !isValidTicketMessageCursorId(trimmedBeforeId)) {
        return {
          valid: false,
          code: 'INVALID_CURSOR',
          message: 'ID cursor pagination tidak valid.'
        };
      }
      return {
        valid: true,
        mode: 'composite',
        createdAt: decoded.t,
        id: trimmedBeforeId || decoded.id
      };
    } catch {
      return {
        valid: false,
        code: 'INVALID_CURSOR',
        message: 'Cursor pagination tidak dapat didekode.'
      };
    }
  }

  if (!isValidTicketMessageCursorTimestamp(trimmedBefore)) {
    return {
      valid: false,
      code: 'INVALID_CURSOR',
      message: 'Timestamp cursor pagination tidak valid.'
    };
  }

  if (trimmedBeforeId) {
    if (!isValidTicketMessageCursorId(trimmedBeforeId)) {
      return {
        valid: false,
        code: 'INVALID_CURSOR',
        message: 'ID cursor pagination tidak valid.'
      };
    }
    return {
      valid: true,
      mode: 'composite',
      createdAt: trimmedBefore,
      id: trimmedBeforeId
    };
  }

  return {
    valid: true,
    mode: 'timestamp_only',
    createdAt: trimmedBefore
  };
}

export function buildTicketMessageBeforeFilter(
  cursor: { mode?: 'composite' | 'timestamp_only'; createdAt?: string; id?: string }
): string {
  const safeTs = sanitizePostgrestQuotedValue(cursor.createdAt || '');
  if (cursor.mode === 'composite') {
    const safeId = sanitizePostgrestQuotedValue(cursor.id || '');
    return `created_at.lt.${safeTs},and(created_at.eq.${safeTs},id.lt.${safeId})`;
  }
  return `created_at.lt.${safeTs}`;
}

export function buildTicketMessageNextCursor(oldestRow: any): {
  nextCursor: string | null;
  nextCursorCreatedAt: string | null;
  nextCursorId: string | null;
} {
  const createdAt = oldestRow?.timestamp ?? oldestRow?.created_at;
  const id = oldestRow?.id;
  if (!isValidTicketMessageCursorTimestamp(createdAt) || !isValidTicketMessageCursorId(id)) {
    return {
      nextCursor: null,
      nextCursorCreatedAt: null,
      nextCursorId: null
    };
  }
  const encoded = encodeTicketMessageCursor(createdAt, id);
  return {
    nextCursor: encoded,
    nextCursorCreatedAt: createdAt,
    nextCursorId: id
  };
}

export async function countTicketMessagesInSupabase(
  ticketIdOrWo: string
): Promise<SupabaseOpResult<{ count: number; source: 'server_exact'; isExact: true }>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanTarget = String(ticketIdOrWo || '').trim();
  if (!cleanTarget) {
    return { success: false, error: { code: 'INVALID_INPUT', message: 'Target tiket tidak valid.' } };
  }
  const safeTarget = sanitizePostgrestQuotedValue(cleanTarget);
  try {
    const { count, error } = await client
      .from('ticket_messages')
      .select('id', { count: 'exact', head: true })
      .or(`ticket_id.eq.${safeTarget},wo_number.eq.${safeTarget}`);
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
      return {
        success: false,
        error: { code: 'COUNT_UNAVAILABLE', message: 'Hasil count authoritative dari Supabase tidak tersedia.' }
      };
    }
    return {
      success: true,
      data: {
        count: Math.floor(count),
        source: 'server_exact',
        isExact: true
      }
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Conditional monotonic write for `work_orders.chat_messages_count` without schema migration or SQL RPC.
 * Issues a single-statement conditional update:
 *   UPDATE public.work_orders SET chat_messages_count = $next
 *   WHERE id = $id AND chat_messages_count < $next
 *   RETURNING id, chat_messages_count
 * Under PostgreSQL READ COMMITTED, a slower concurrent request carrying a lower stale count updates 0 rows
 * and cannot regress a higher count committed by a faster request.
 * Note: This guarantees row-level monotonic non-regression per UPDATE statement, NOT multi-statement
 * INSERT+COUNT+UPDATE transaction atomicity (which would require a SQL RPC/trigger migration).
 */
export async function updateWorkOrderChatCountMonotonicInSupabase(
  id: string,
  candidateCount: number
): Promise<SupabaseOpResult<{ updated: boolean; count: number; currentCount: number | null }>> {
  const cleanId = String(id || '').trim();
  if (!cleanId) {
    return { success: false, error: { code: 'INVALID_ID', message: 'ID Work Order wajib diisi.' } };
  }
  if (PROTECTED_PRODUCTION_WO_IDS.has(cleanId)) {
    return {
      success: false,
      error: {
        code: 'PROTECTED_RECORD',
        message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang diubah atau dihapus.'
      }
    };
  }
  if (typeof candidateCount !== 'number' || !Number.isFinite(candidateCount) || candidateCount < 0) {
    return {
      success: false,
      error: { code: 'INVALID_COUNT', message: 'Nilai chat_messages_count harus berupa angka >= 0.' }
    };
  }

  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  const normalizedCount = Math.floor(candidateCount);
  try {
    const { data: updatedRows, error: updateError } = await client
      .from('work_orders')
      .update({ chat_messages_count: normalizedCount })
      .eq('id', cleanId)
      .lt('chat_messages_count', normalizedCount)
      .select('id, chat_messages_count');

    if (updateError) {
      return { success: false, error: classifySupabaseError(updateError, { table: 'work_orders', operation: 'UPDATE' }) };
    }

    if (Array.isArray(updatedRows) && updatedRows.length > 0) {
      const persisted = Number((updatedRows[0] as any)?.chat_messages_count);
      const effective = Number.isFinite(persisted) && persisted >= 0 ? Math.floor(persisted) : normalizedCount;
      return {
        success: true,
        data: { updated: true, count: effective, currentCount: effective }
      };
    }

    // 0 rows updated: either DB already holds >= normalizedCount (newer write won) or row does not exist.
    const { data: currentRow, error: readError } = await client
      .from('work_orders')
      .select('id, chat_messages_count')
      .eq('id', cleanId)
      .maybeSingle();

    if (readError) {
      return { success: false, error: classifySupabaseError(readError, { table: 'work_orders', operation: 'SELECT' }) };
    }
    if (!currentRow) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', isNotFound: true, message: `Work Order dengan ID "${cleanId}" tidak ditemukan.` }
      };
    }

    const rawCurrent = (currentRow as any).chat_messages_count;
    const currentCount =
      typeof rawCurrent === 'number' && Number.isFinite(rawCurrent) && rawCurrent >= 0
        ? Math.floor(rawCurrent)
        : null;

    return {
      success: true,
      data: {
        updated: false,
        count: currentCount !== null ? currentCount : normalizedCount,
        currentCount
      }
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'work_orders', operation: 'UPDATE' }) };
  }
}

export async function getTicketMessagesFromSupabase(
  ticketIdOrWo: string,
  options?: { chunkSize?: number; maxChunks?: number }
): Promise<TicketMessagesReadResult> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const safeTarget = sanitizePostgrestQuotedValue(ticketIdOrWo);
  try {
    // Use chunkSize <= 500 so lookahead (+1) stays strictly below PostgREST's default 1,000-row cap.
    const chunkSize = Math.min(
      Math.max(Math.floor(Number(options?.chunkSize) || TICKET_MESSAGES_NON_PAGINATED_CHUNK_SIZE), 1),
      500
    );
    const maxChunks = Math.min(
      Math.max(Math.floor(Number(options?.maxChunks) || TICKET_MESSAGES_NON_PAGINATED_MAX_CHUNKS), 1),
      TICKET_MESSAGES_NON_PAGINATED_MAX_CHUNKS
    );
    const readLimit = chunkSize * maxChunks;

    const allRows: any[] = [];
    let hasMore = false;
    let truncated = false;
    let isComplete = false;
    let cursor: { createdAt: string; id: string } | null = null;
    let chunksUsed = 0;

    for (let chunkIdx = 0; chunkIdx < maxChunks; chunkIdx++) {
      chunksUsed += 1;
      let query = client
        .from('ticket_messages')
        .select(TICKET_MESSAGE_COLUMNS)
        .or(`ticket_id.eq.${safeTarget},wo_number.eq.${safeTarget}`)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(chunkSize + 1);
      if (cursor) {
        query = query.or(
          buildTicketMessageBeforeFilter({
            mode: 'composite',
            createdAt: cursor.createdAt,
            id: cursor.id
          })
        );
      }
      const { data, error } = await query;
      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }
      const rows = Array.isArray(data) ? data : [];
      if (rows.length <= chunkSize) {
        allRows.push(...rows);
        hasMore = false;
        truncated = false;
        isComplete = true;
        break;
      }

      const pageRows = rows.slice(0, chunkSize);
      allRows.push(...pageRows);

      if (chunkIdx === maxChunks - 1) {
        hasMore = true;
        truncated = true;
        isComplete = false;
        break;
      }

      const boundary: any = pageRows[pageRows.length - 1];
      const nextTs = boundary?.created_at;
      const nextId = boundary?.id;
      if (
        !isValidTicketMessageCursorTimestamp(nextTs) ||
        !isValidTicketMessageCursorId(nextId) ||
        (cursor && cursor.createdAt === nextTs && cursor.id === nextId)
      ) {
        return {
          success: false,
          error: {
            code: 'INVALID_CURSOR_BOUNDARY',
            message: 'Batas cursor pesan tidak valid saat membaca riwayat penuh.'
          }
        };
      }
      cursor = { createdAt: nextTs, id: nextId };
    }

    const deduped = new Map<string, any>();
    for (const row of allRows) {
      const mapped = mapSupabaseMessageToModel(row);
      if (mapped?.id) deduped.set(mapped.id, mapped);
    }
    const messages = Array.from(deduped.values()).sort(compareTicketMessagesChronological);
    const cursorMeta =
      hasMore && messages.length > 0
        ? buildTicketMessageNextCursor(messages[0])
        : { nextCursor: null, nextCursorCreatedAt: null, nextCursorId: null };

    // A single non-truncated query is atomic, so deduped.size is exact without an extra HEAD query.
    // For multi-chunk or truncated reads, fetch an authoritative HEAD exact count.
    let totalMessagesCount: number | null = null;
    let countSource: 'server_exact' | 'unknown' = 'unknown';
    let countIsExact = false;

    if (!truncated && isComplete && chunksUsed === 1) {
      totalMessagesCount = messages.length;
      countSource = 'server_exact';
      countIsExact = true;
    } else {
      const countRes = await countTicketMessagesInSupabase(ticketIdOrWo);
      if (countRes.success && countRes.data) {
        totalMessagesCount = countRes.data.count;
        countSource = 'server_exact';
        countIsExact = true;
      }
    }

    return {
      success: true,
      data: messages,
      hasMore,
      nextCursor: cursorMeta.nextCursor,
      nextCursorCreatedAt: cursorMeta.nextCursorCreatedAt,
      nextCursorId: cursorMeta.nextCursorId,
      isComplete,
      truncated,
      readLimit,
      totalMessagesCount,
      countSource,
      countIsExact
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function getTicketMessagesPaginatedFromSupabase(
  ticketIdOrWo: string,
  options?: { limit?: number; before?: string; beforeId?: string; includeCount?: boolean }
): Promise<SupabaseOpResult<TicketMessagesPaginatedData>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const parsedCursor = parseTicketMessageCursor(options?.before, options?.beforeId);
  if (!parsedCursor.valid) {
    return {
      success: false,
      error: { code: parsedCursor.code, message: parsedCursor.message }
    };
  }
  const safeTarget = sanitizePostgrestQuotedValue(ticketIdOrWo);
  try {
    const limit = Math.min(Math.max(Math.floor(Number(options?.limit) || 50), 1), 200);
    const shouldFetchCount =
      options?.includeCount === true || (options?.includeCount !== false && parsedCursor.mode === 'none');

    let query = client
      .from('ticket_messages')
      .select(TICKET_MESSAGE_COLUMNS)
      .or(`ticket_id.eq.${safeTarget},wo_number.eq.${safeTarget}`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit + 1);

    if (parsedCursor.mode === 'composite') {
      query = query.or(buildTicketMessageBeforeFilter({
        mode: 'composite',
        createdAt: parsedCursor.createdAt,
        id: parsedCursor.id
      }));
    } else if (parsedCursor.mode === 'timestamp_only') {
      query = query.lt('created_at', parsedCursor.createdAt || '');
    }

    const [pageRes, countRes] = await Promise.all([
      query,
      shouldFetchCount ? countTicketMessagesInSupabase(ticketIdOrWo) : Promise.resolve(null)
    ]);

    if (pageRes.error) {
      return { success: false, error: classifySupabaseError(pageRes.error) };
    }
    const rows = Array.isArray(pageRes.data) ? pageRes.data : [];
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const chronological = sliced.reverse().map(mapSupabaseMessageToModel);

    if (hasMore && chronological.length > 0) {
      const oldest = chronological[0];
      const cursorMeta = buildTicketMessageNextCursor(oldest);
      if (!cursorMeta.nextCursor) {
        return {
          success: false,
          error: {
            code: 'INVALID_CURSOR_BOUNDARY',
            message: 'Tidak dapat membentuk cursor lanjutan yang deterministik.'
          }
        };
      }
      if (
        parsedCursor.mode === 'composite' &&
        cursorMeta.nextCursorCreatedAt === parsedCursor.createdAt &&
        cursorMeta.nextCursorId === parsedCursor.id
      ) {
        return {
          success: false,
          error: {
            code: 'CURSOR_STALLED',
            message: 'Pagination dihentikan karena cursor tidak bergerak maju.'
          }
        };
      }
      return {
        success: true,
        data: {
          messages: chronological,
          hasMore: true,
          nextCursor: cursorMeta.nextCursor,
          nextCursorCreatedAt: cursorMeta.nextCursorCreatedAt,
          nextCursorId: cursorMeta.nextCursorId,
          isComplete: false,
          truncated: false,
          cursorMode: parsedCursor.mode,
          ...(countRes && countRes.success && countRes.data
            ? {
                totalMessagesCount: countRes.data.count,
                countSource: 'server_exact' as const,
                countIsExact: true
              }
            : shouldFetchCount
            ? {
                totalMessagesCount: null,
                countSource: 'unknown' as const,
                countIsExact: false
              }
            : {})
        }
      };
    }

    const isComplete = !hasMore && parsedCursor.mode === 'none';
    return {
      success: true,
      data: {
        messages: chronological,
        hasMore: false,
        nextCursor: null,
        nextCursorCreatedAt: null,
        nextCursorId: null,
        isComplete,
        truncated: false,
        cursorMode: parsedCursor.mode,
        ...(countRes && countRes.success && countRes.data
          ? {
              totalMessagesCount: countRes.data.count,
              countSource: 'server_exact' as const,
              countIsExact: true
            }
          : isComplete
          ? {
              totalMessagesCount: chronological.length,
              countSource: 'server_exact' as const,
              countIsExact: true
            }
          : shouldFetchCount
          ? {
              totalMessagesCount: null,
              countSource: 'unknown' as const,
              countIsExact: false
            }
          : {})
      }
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function getTicketMessagesForTicketsFromSupabase(ticketIds: string[]): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanIds = Array.from(new Set((ticketIds || []).map(x => String(x || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) {
    return { success: true, data: [] };
  }
  try {
    const deduped = new Map<string, any>();
    const sliceSize = 150;
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 20;
    for (let i = 0; i < cleanIds.length; i += sliceSize) {
      const slice = cleanIds.slice(i, i + sliceSize);
      for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
        const start = chunkIdx * CHUNK_SIZE;
        const end = start + CHUNK_SIZE - 1;
        const { data, error } = await client
          .from('ticket_messages')
          .select(TICKET_MESSAGE_COLUMNS)
          .in('ticket_id', slice)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(start, end);
        if (error) {
          return { success: false, error: classifySupabaseError(error) };
        }
        const rows = Array.isArray(data) ? data : [];
        for (const row of rows) {
          const mapped = mapSupabaseMessageToModel(row);
          if (mapped?.id) deduped.set(mapped.id, mapped);
        }
        if (rows.length < CHUNK_SIZE) {
          break;
        }
      }
    }
    return {
      success: true,
      data: Array.from(deduped.values()).sort(compareTicketMessagesChronological)
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export const DELTA_MESSAGES_CURSOR_PREFIX = 'd1.';
export const DELTA_MESSAGES_DEFAULT_CHUNK_SIZE = 1000;
export const DELTA_MESSAGES_DEFAULT_SLICE_SIZE = 150;
export const DELTA_MESSAGES_DEFAULT_MAX_CHUNKS_PER_REQUEST = 10;
export const DELTA_MESSAGES_DEFAULT_MAX_EXECUTION_MS = 12_000;
export const DELTA_MESSAGES_LOOKBACK_HOURS = 24;
const MAX_DELTA_CURSOR_LENGTH = 2048;

export type DeltaTruncationReason = 'chunk_limit' | 'time_budget' | null;

export interface TicketMessagesDeltaCursorState {
  v: 1;
  mode: 'row' | 'next_slice';
  sl?: string;
  su: string;
  t?: string;
  id?: string;
  es: string;
  si: string;
  wt?: string;
}

export interface ParsedTicketMessagesDeltaCursorResult {
  valid: boolean;
  cursor?: TicketMessagesDeltaCursorState;
  code?: 'INVALID_DELTA_CURSOR';
  message?: string;
}

function compareLex(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function encodeTicketMessagesDeltaCursor(
  state: TicketMessagesDeltaCursorState
): string | null {
  if (!state || state.v !== 1) return null;
  if (state.mode !== 'row' && state.mode !== 'next_slice') return null;
  if (!isValidTicketMessageCursorId(state.su)) return null;
  if (!isValidTicketMessageCursorTimestamp(state.es)) return null;
  if (!isValidTicketMessageCursorTimestamp(state.si)) return null;
  if (state.wt !== undefined && !isValidTicketMessageCursorTimestamp(state.wt)) return null;

  const cleanPayload: TicketMessagesDeltaCursorState = {
    v: 1,
    mode: state.mode,
    su: state.su,
    es: state.es,
    si: state.si,
    ...(state.wt ? { wt: state.wt } : {})
  };

  if (state.mode === 'row') {
    if (
      !isValidTicketMessageCursorId(state.sl) ||
      !isValidTicketMessageCursorTimestamp(state.t) ||
      !isValidTicketMessageCursorId(state.id)
    ) {
      return null;
    }
    if (compareLex(state.sl, state.su) > 0) return null;
    cleanPayload.sl = state.sl;
    cleanPayload.t = state.t;
    cleanPayload.id = state.id;
  }

  const encoded = `${DELTA_MESSAGES_CURSOR_PREFIX}${Buffer.from(JSON.stringify(cleanPayload), 'utf8').toString('base64url')}`;
  if (encoded.length > MAX_DELTA_CURSOR_LENGTH) return null;
  return encoded;
}

export function parseTicketMessagesDeltaCursor(
  rawCursor?: string | null
): ParsedTicketMessagesDeltaCursorResult {
  if (rawCursor === undefined || rawCursor === null) {
    return { valid: true };
  }
  const str = String(rawCursor);
  if (!str.trim()) {
    return { valid: true };
  }
  const trimmed = str.trim();
  if (
    trimmed !== str ||
    trimmed.length > MAX_DELTA_CURSOR_LENGTH ||
    !trimmed.startsWith(DELTA_MESSAGES_CURSOR_PREFIX)
  ) {
    return {
      valid: false,
      code: 'INVALID_DELTA_CURSOR',
      message: 'Format cursor delta pesan tidak valid.'
    };
  }
  const encoded = trimmed.slice(DELTA_MESSAGES_CURSOR_PREFIX.length);
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    return {
      valid: false,
      code: 'INVALID_DELTA_CURSOR',
      message: 'Encoding cursor delta pesan tidak valid.'
    };
  }
  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded) || decoded.v !== 1) {
      return {
        valid: false,
        code: 'INVALID_DELTA_CURSOR',
        message: 'Versi cursor delta pesan tidak didukung.'
      };
    }
    if (decoded.mode !== 'row' && decoded.mode !== 'next_slice') {
      return {
        valid: false,
        code: 'INVALID_DELTA_CURSOR',
        message: 'Mode cursor delta pesan tidak valid.'
      };
    }
    if (
      !isValidTicketMessageCursorId(decoded.su) ||
      !isValidTicketMessageCursorTimestamp(decoded.es) ||
      !isValidTicketMessageCursorTimestamp(decoded.si)
    ) {
      return {
        valid: false,
        code: 'INVALID_DELTA_CURSOR',
        message: 'Batas cursor delta pesan tidak valid.'
      };
    }
    if (decoded.wt !== undefined && !isValidTicketMessageCursorTimestamp(decoded.wt)) {
      return {
        valid: false,
        code: 'INVALID_DELTA_CURSOR',
        message: 'Watermark cursor delta pesan tidak valid.'
      };
    }
    if (decoded.mode === 'row') {
      if (
        !isValidTicketMessageCursorId(decoded.sl) ||
        !isValidTicketMessageCursorTimestamp(decoded.t) ||
        !isValidTicketMessageCursorId(decoded.id) ||
        compareLex(decoded.sl, decoded.su) > 0
      ) {
        return {
          valid: false,
          code: 'INVALID_DELTA_CURSOR',
          message: 'Koordinat cursor delta pesan tidak valid.'
        };
      }
      return {
        valid: true,
        cursor: {
          v: 1,
          mode: 'row',
          sl: decoded.sl,
          su: decoded.su,
          t: decoded.t,
          id: decoded.id,
          es: decoded.es,
          si: decoded.si,
          ...(decoded.wt ? { wt: decoded.wt } : {})
        }
      };
    }
    return {
      valid: true,
      cursor: {
        v: 1,
        mode: 'next_slice',
        su: decoded.su,
        es: decoded.es,
        si: decoded.si,
        ...(decoded.wt ? { wt: decoded.wt } : {})
      }
    };
  } catch {
    return {
      valid: false,
      code: 'INVALID_DELTA_CURSOR',
      message: 'Cursor delta pesan tidak dapat didekode.'
    };
  }
}

export interface SyncDeltaMessagesMeta {
  durationMs: number;
  rawCount: number;
  returnedCount: number;
  filteredOutCount: number;
  slicesCount: number;
  chunksCount: number;
  probeCount: number;
  lookbackHours: number;
  filterApplied: boolean;
  isComplete: boolean;
  truncated: boolean;
  hasMore: boolean;
  nextCursor: string | null;
  effectiveSince: string;
  targetSince: string;
  watermarkCeiling: string | null;
  resumedFromCursor: boolean;
  truncationReason: DeltaTruncationReason;
  memoryRssDeltaBytes: number | null;
}

export interface TicketMessagesDeltaResult extends SupabaseOpResult<any[]> {
  isComplete?: boolean;
  truncated?: boolean;
  hasMore?: boolean;
  nextCursor?: string | null;
  rawCount?: number;
  returnedCount?: number;
  meta?: SyncDeltaMessagesMeta;
}

export interface GetTicketMessagesDeltaOptions {
  filterChangedSince?: boolean;
  cursor?: string | null;
  watermarkCeiling?: string | null;
  chunkSize?: number;
  sliceSize?: number;
  maxChunksPerRequest?: number;
  maxExecutionMs?: number;
}

/**
 * Filters a mapped list of ticket_messages rows down to entries created OR updated
 * (e.g. receipt updates setting payload.updatedAt) at or after `sinceIso`.
 * Fails open (returns all rows) if `sinceIso` is missing or unparseable, or if a
 * specific row has no parseable timestamps, so zero messages/receipts are dropped.
 */
export function filterTicketMessagesDeltaSince(
  messages: any[],
  sinceIso?: string | null
): any[] {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  const sinceMs = sinceIso ? Date.parse(String(sinceIso)) : NaN;
  if (!Number.isFinite(sinceMs)) return messages;

  return messages.filter((msg) => {
    if (!msg) return false;
    const createdRaw = msg.timestamp ?? msg.created_at;
    const updatedRaw = msg.updatedAt ?? msg.updated_at ?? msg.payload?.updatedAt;
    const createdMs = createdRaw ? Date.parse(String(createdRaw)) : NaN;
    const updatedMs = updatedRaw ? Date.parse(String(updatedRaw)) : NaN;
    if (!Number.isFinite(createdMs) && !Number.isFinite(updatedMs)) {
      return true;
    }
    return (
      (Number.isFinite(createdMs) && createdMs >= sinceMs) ||
      (Number.isFinite(updatedMs) && updatedMs >= sinceMs)
    );
  });
}

function getCurrentRssBytes(): number | null {
  try {
    if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
      const rss = process.memoryUsage().rss;
      return Number.isFinite(rss) ? rss : null;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function getTicketMessagesDeltaForTicketsFromSupabase(
  ticketIds: string[],
  sinceIso: string,
  options?: GetTicketMessagesDeltaOptions
): Promise<TicketMessagesDeltaResult> {
  const startedAt = Date.now();
  const rssBefore = getCurrentRssBytes();
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      isComplete: false,
      truncated: false,
      hasMore: false,
      nextCursor: null,
      error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' }
    };
  }

  const parsedCursor = parseTicketMessagesDeltaCursor(options?.cursor);
  if (!parsedCursor.valid) {
    return {
      success: false,
      isComplete: false,
      truncated: false,
      hasMore: false,
      nextCursor: null,
      error: {
        code: parsedCursor.code || 'INVALID_DELTA_CURSOR',
        message: parsedCursor.message || 'Cursor delta pesan tidak valid.'
      }
    };
  }
  const resumeCursor = parsedCursor.cursor || null;

  const receiptLookbackMs = startedAt - DELTA_MESSAGES_LOOKBACK_HOURS * 60 * 60 * 1000;
  const parsedSinceMs = Date.parse(String(sinceIso || ''));
  const targetSinceIso = resumeCursor
    ? resumeCursor.si
    : Number.isFinite(parsedSinceMs)
    ? new Date(parsedSinceMs).toISOString()
    : new Date(receiptLookbackMs).toISOString();
  const effectiveSince = resumeCursor
    ? resumeCursor.es
    : Number.isFinite(parsedSinceMs)
    ? new Date(Math.min(parsedSinceMs, receiptLookbackMs)).toISOString()
    : new Date(receiptLookbackMs).toISOString();
  const watermarkCeiling = resumeCursor
    ? resumeCursor.wt || null
    : options?.watermarkCeiling && Number.isFinite(Date.parse(String(options.watermarkCeiling)))
    ? new Date(String(options.watermarkCeiling)).toISOString()
    : new Date(startedAt).toISOString();

  const shouldFilter = options?.filterChangedSince !== false && Number.isFinite(Date.parse(targetSinceIso));

  const cleanIds = Array.from(
    new Set((ticketIds || []).map(x => String(x || '').trim()).filter(Boolean))
  ).sort(compareLex);

  if (cleanIds.length === 0) {
    const rssAfter = getCurrentRssBytes();
    const meta: SyncDeltaMessagesMeta = {
      durationMs: Date.now() - startedAt,
      rawCount: 0,
      returnedCount: 0,
      filteredOutCount: 0,
      slicesCount: 0,
      chunksCount: 0,
      probeCount: 0,
      lookbackHours: DELTA_MESSAGES_LOOKBACK_HOURS,
      filterApplied: shouldFilter,
      isComplete: true,
      truncated: false,
      hasMore: false,
      nextCursor: null,
      effectiveSince,
      targetSince: targetSinceIso,
      watermarkCeiling,
      resumedFromCursor: Boolean(resumeCursor),
      truncationReason: null,
      memoryRssDeltaBytes: rssBefore !== null && rssAfter !== null ? rssAfter - rssBefore : null
    };
    return {
      success: true,
      data: [],
      isComplete: true,
      truncated: false,
      hasMore: false,
      nextCursor: null,
      rawCount: 0,
      returnedCount: 0,
      meta
    };
  }

  try {
    // Preserve full 24h DB lookback on `created_at` so receipt updates stored inside JSONB `payload.updatedAt`
    // (without changing top-level `created_at`) are never missed prior to post-map delta filtering.
    // Use deterministic composite keyset pagination (created_at DESC, id DESC) with bounded per-request chunk
    // and execution time budgets plus a 1-row lookahead probe at budget boundaries so exact 10,000-row reads
    // report isComplete=true while 10,001+ rows emit a strict continuation cursor without silent loss.
    const chunkSize = Math.max(1, Math.min(DELTA_MESSAGES_DEFAULT_CHUNK_SIZE, Math.floor(Number(options?.chunkSize) || DELTA_MESSAGES_DEFAULT_CHUNK_SIZE)));
    const sliceSize = Math.max(1, Math.min(DELTA_MESSAGES_DEFAULT_SLICE_SIZE, Math.floor(Number(options?.sliceSize) || DELTA_MESSAGES_DEFAULT_SLICE_SIZE)));
    const maxChunksPerRequest = Math.max(1, Math.floor(Number(options?.maxChunksPerRequest) || DELTA_MESSAGES_DEFAULT_MAX_CHUNKS_PER_REQUEST));
    const maxExecutionMs = Math.max(1, Math.floor(Number(options?.maxExecutionMs) || DELTA_MESSAGES_DEFAULT_MAX_EXECUTION_MS));

    interface WorkSlice {
      ticketIds: string[];
      sliceLow: string;
      sliceHigh: string;
      initialCursor: { createdAt: string; id: string } | null;
    }

    const workSlices: WorkSlice[] = [];
    if (resumeCursor) {
      if (resumeCursor.mode === 'row' && resumeCursor.sl && resumeCursor.t && resumeCursor.id) {
        const resumedIds = cleanIds.filter(
          id => compareLex(id, resumeCursor.sl!) >= 0 && compareLex(id, resumeCursor.su) <= 0
        );
        if (resumedIds.length > 0) {
          workSlices.push({
            ticketIds: resumedIds,
            sliceLow: resumeCursor.sl,
            sliceHigh: resumeCursor.su,
            initialCursor: { createdAt: resumeCursor.t, id: resumeCursor.id }
          });
        }
      }
      const remainingIds = cleanIds.filter(id => compareLex(id, resumeCursor.su) > 0);
      for (let i = 0; i < remainingIds.length; i += sliceSize) {
        const slice = remainingIds.slice(i, i + sliceSize);
        workSlices.push({
          ticketIds: slice,
          sliceLow: slice[0],
          sliceHigh: slice[slice.length - 1],
          initialCursor: null
        });
      }
    } else {
      for (let i = 0; i < cleanIds.length; i += sliceSize) {
        const slice = cleanIds.slice(i, i + sliceSize);
        workSlices.push({
          ticketIds: slice,
          sliceLow: slice[0],
          sliceHigh: slice[slice.length - 1],
          initialCursor: null
        });
      }
    }

    const deduped = new Map<string, any>();
    let slicesCount = 0;
    let chunksCount = 0;
    let probeCount = 0;
    let rawRowsRead = 0;
    let isComplete = true;
    let truncated = false;
    let hasMore = false;
    let nextCursor: string | null = null;
    let truncationReason: DeltaTruncationReason = null;

    for (let sIdx = 0; sIdx < workSlices.length; sIdx++) {
      const plan = workSlices[sIdx];
      const elapsedBeforeSlice = Date.now() - startedAt;
      if (chunksCount >= maxChunksPerRequest || (sIdx > 0 && elapsedBeforeSlice >= maxExecutionMs)) {
        const prevSliceHigh = sIdx > 0 ? workSlices[sIdx - 1].sliceHigh : '';
        if (prevSliceHigh) {
          nextCursor = encodeTicketMessagesDeltaCursor({
            v: 1,
            mode: 'next_slice',
            su: prevSliceHigh,
            es: effectiveSince,
            si: targetSinceIso,
            ...(watermarkCeiling ? { wt: watermarkCeiling } : {})
          });
          if (!nextCursor) {
            return {
              success: false,
              isComplete: false,
              truncated: false,
              hasMore: false,
              nextCursor: null,
              error: {
                code: 'INVALID_CURSOR_BOUNDARY',
                message: 'Gagal membentuk cursor kelanjutan slice delta pesan.'
              }
            };
          }
          isComplete = false;
          truncated = true;
          hasMore = true;
          truncationReason = chunksCount >= maxChunksPerRequest ? 'chunk_limit' : 'time_budget';
          break;
        }
      }

      slicesCount += 1;
      let sliceCursor: { createdAt: string; id: string } | null = plan.initialCursor;
      let sliceExhausted = false;

      while (true) {
        chunksCount += 1;
        let query = client
          .from('ticket_messages')
          .select(TICKET_MESSAGE_COLUMNS)
          .in('ticket_id', plan.ticketIds)
          .gte('created_at', effectiveSince)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(chunkSize);

        if (sliceCursor) {
          query = query.or(
            buildTicketMessageBeforeFilter({
              mode: 'composite',
              createdAt: sliceCursor.createdAt,
              id: sliceCursor.id
            })
          );
        }

        const { data, error } = await query;
        if (error) {
          return {
            success: false,
            isComplete: false,
            truncated: false,
            hasMore: false,
            nextCursor: null,
            error: classifySupabaseError(error)
          };
        }

        const rows = Array.isArray(data) ? data : [];
        rawRowsRead += rows.length;
        for (const row of rows) {
          const mapped = mapSupabaseMessageToModel(row);
          if (mapped?.id) deduped.set(mapped.id, mapped);
        }

        if (rows.length < chunkSize) {
          sliceExhausted = true;
          break;
        }

        const boundary: any = rows[rows.length - 1];
        const nextTs = boundary?.created_at;
        const nextId = boundary?.id;
        if (
          !isValidTicketMessageCursorTimestamp(nextTs) ||
          !isValidTicketMessageCursorId(nextId) ||
          (sliceCursor && sliceCursor.createdAt === nextTs && sliceCursor.id === nextId)
        ) {
          return {
            success: false,
            isComplete: false,
            truncated: false,
            hasMore: false,
            nextCursor: null,
            error: {
              code: 'INVALID_CURSOR_BOUNDARY',
              message: 'Batas cursor delta pesan tidak valid atau macet.'
            }
          };
        }
        sliceCursor = { createdAt: nextTs, id: nextId };

        const hitChunkBudget = chunksCount >= maxChunksPerRequest;
        const hitTimeBudget = Date.now() - startedAt >= maxExecutionMs;
        if (hitChunkBudget || hitTimeBudget) {
          // 1-row lightweight probe distinguishes exact cap boundary (e.g. 10,000) from 10,001+ rows
          // without requesting limit(1001), staying safe under PostgREST db-max-rows=1000.
          probeCount += 1;
          const probeRes = await client
            .from('ticket_messages')
            .select('id')
            .in('ticket_id', plan.ticketIds)
            .gte('created_at', effectiveSince)
            .or(
              buildTicketMessageBeforeFilter({
                mode: 'composite',
                createdAt: sliceCursor.createdAt,
                id: sliceCursor.id
              })
            )
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(1);

          if (probeRes.error) {
            return {
              success: false,
              isComplete: false,
              truncated: false,
              hasMore: false,
              nextCursor: null,
              error: classifySupabaseError(probeRes.error)
            };
          }

          const hasMoreInSlice = Array.isArray(probeRes.data) && probeRes.data.length > 0;
          if (hasMoreInSlice) {
            nextCursor = encodeTicketMessagesDeltaCursor({
              v: 1,
              mode: 'row',
              sl: plan.sliceLow,
              su: plan.sliceHigh,
              t: sliceCursor.createdAt,
              id: sliceCursor.id,
              es: effectiveSince,
              si: targetSinceIso,
              ...(watermarkCeiling ? { wt: watermarkCeiling } : {})
            });
            if (!nextCursor) {
              return {
                success: false,
                isComplete: false,
                truncated: false,
                hasMore: false,
                nextCursor: null,
                error: {
                  code: 'INVALID_CURSOR_BOUNDARY',
                  message: 'Gagal membentuk cursor kelanjutan delta pesan.'
                }
              };
            }
            isComplete = false;
            truncated = true;
            hasMore = true;
            truncationReason = hitChunkBudget ? 'chunk_limit' : 'time_budget';
            sliceExhausted = false;
          } else {
            sliceExhausted = true;
          }
          break;
        }
      }

      if (!sliceExhausted) {
        break;
      }
    }

    const rawSorted = Array.from(deduped.values()).sort(compareTicketMessagesChronological);
    const finalMessages = shouldFilter
      ? filterTicketMessagesDeltaSince(rawSorted, targetSinceIso)
      : rawSorted;
    const rssAfter = getCurrentRssBytes();
    const meta: SyncDeltaMessagesMeta = {
      durationMs: Date.now() - startedAt,
      rawCount: rawRowsRead,
      returnedCount: finalMessages.length,
      filteredOutCount: Math.max(0, rawSorted.length - finalMessages.length),
      slicesCount,
      chunksCount,
      probeCount,
      lookbackHours: DELTA_MESSAGES_LOOKBACK_HOURS,
      filterApplied: shouldFilter,
      isComplete,
      truncated,
      hasMore,
      nextCursor,
      effectiveSince,
      targetSince: targetSinceIso,
      watermarkCeiling,
      resumedFromCursor: Boolean(resumeCursor),
      truncationReason,
      memoryRssDeltaBytes: rssBefore !== null && rssAfter !== null ? rssAfter - rssBefore : null
    };
    return {
      success: true,
      data: finalMessages,
      isComplete,
      truncated,
      hasMore,
      nextCursor,
      rawCount: rawRowsRead,
      returnedCount: finalMessages.length,
      meta
    };
  } catch (err: any) {
    return {
      success: false,
      isComplete: false,
      truncated: false,
      hasMore: false,
      nextCursor: null,
      error: classifySupabaseError(err)
    };
  }
}

export async function insertTicketMessageToSupabase(message: {
  id?: string;
  clientMessageId?: string;
  ticketId?: string;
  woNumber?: string;
  senderId?: string;
  senderName: string;
  senderRole: string;
  messageText: string;
  category?: string;
  isCheckIn?: boolean;
  attachments?: any[];
  payload?: any;
}): Promise<SupabaseOpResult<any> & { deduplicated?: boolean }> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const cleanClientMsgId = String(message.clientMessageId || message.payload?.clientMessageId || '').trim();
    if (cleanClientMsgId && message.ticketId) {
      const { data: existingRows, error: dupErr } = await client
        .from('ticket_messages')
        .select('*')
        .eq('ticket_id', message.ticketId)
        .contains('payload', { clientMessageId: cleanClientMsgId })
        .limit(1);
      if (!dupErr && Array.isArray(existingRows) && existingRows.length > 0) {
        const matched = existingRows.find((r: any) => !message.senderId || String(r.sender_id || '') === String(message.senderId || ''));
        if (matched) {
          return {
            success: true,
            deduplicated: true,
            data: mapSupabaseMessageToModel(matched)
          };
        }
      }
    }

    const nowIso = new Date().toISOString();
    const senderRead = message.senderId ? [String(message.senderId).trim()] : [];
    const basePayload = message.payload && typeof message.payload === 'object' ? message.payload : {};
    const rawCat = String(message.category || basePayload.category || '').trim();
    const existingReadBy = Array.isArray(basePayload.readBy) ? basePayload.readBy.map((x: any) => String(x || '').trim()).filter(Boolean) : [];
    const existingDeliveredTo = Array.isArray(basePayload.deliveredTo) ? basePayload.deliveredTo.map((x: any) => String(x || '').trim()).filter(Boolean) : [];
    const mergedReadBy = Array.from(new Set([...existingReadBy, ...senderRead]));
    const mergedDeliveredTo = Array.from(new Set([...existingDeliveredTo, ...mergedReadBy]));
    const existingDeliveredAt = basePayload.deliveredAt && typeof basePayload.deliveredAt === 'object' ? { ...basePayload.deliveredAt } : {};
    const existingReadAt = basePayload.readAt && typeof basePayload.readAt === 'object' ? { ...basePayload.readAt } : {};
    if (message.senderId) {
      const sId = String(message.senderId).trim();
      if (!existingDeliveredAt[sId]) existingDeliveredAt[sId] = nowIso;
      if (!existingReadAt[sId]) existingReadAt[sId] = nowIso;
    }

    const mergedPayload: Record<string, any> = {
      ...basePayload,
      ...(cleanClientMsgId ? { clientMessageId: cleanClientMsgId } : {}),
      readBy: mergedReadBy,
      deliveredTo: mergedDeliveredTo,
      deliveredAt: existingDeliveredAt,
      readAt: existingReadAt,
      updatedAt: nowIso,
      ...(message.isCheckIn ? { isCheckIn: true } : {})
    };
    if (rawCat) {
      mergedPayload.category = rawCat.toUpperCase();
    } else {
      delete mergedPayload.category;
    }

    const row = {
      id: message.id || `msg_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      ticket_id: message.ticketId || null,
      wo_number: message.woNumber || null,
      sender_id: message.senderId || null,
      sender_name: message.senderName,
      sender_role: message.senderRole,
      message_text: message.messageText || '',
      attachments: Array.isArray(message.attachments) ? message.attachments : [],
      payload: mergedPayload,
      created_at: nowIso
    };
    const { data, error } = await client.from('ticket_messages').insert([row]).select().maybeSingle();
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: mapSupabaseMessageToModel(data || row) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function markTicketMessagesDeliveredInSupabase(
  ticketIdOrWo: string,
  userId: string
): Promise<SupabaseOpResult<{ updatedIds: string[]; deliveredAt: string }>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanKey = String(ticketIdOrWo || '').trim();
  const cleanUser = String(userId || '').trim();
  const nowIso = new Date().toISOString();
  if (!cleanKey || !cleanUser) {
    return { success: true, data: { updatedIds: [], deliveredAt: nowIso } };
  }
  const safeKey = sanitizePostgrestQuotedValue(cleanKey);
  try {
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 20;
    const rows: any[] = [];
    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;
      const { data, error } = await client
        .from('ticket_messages')
        .select('id, sender_id, payload')
        .or(`ticket_id.eq.${safeKey},wo_number.eq.${safeKey}`)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(start, end);
      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }
      const chunkRows = Array.isArray(data) ? data : [];
      rows.push(...chunkRows);
      if (chunkRows.length < CHUNK_SIZE) {
        break;
      }
    }
    const updatedIds: string[] = [];
    let firstUpdateError: any = null;
    for (const row of rows) {
      const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
      const deliveredTo: string[] = Array.isArray(payload.deliveredTo)
        ? payload.deliveredTo.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      const senderId = String(row.sender_id || '').trim();
      if (senderId !== cleanUser && !deliveredTo.includes(cleanUser)) {
        const nextDeliveredAt = {
          ...(payload.deliveredAt && typeof payload.deliveredAt === 'object' ? payload.deliveredAt : {}),
          [cleanUser]: nowIso
        };
        const nextPayload = {
          ...payload,
          deliveredTo: [...deliveredTo, cleanUser],
          deliveredAt: nextDeliveredAt,
          updatedAt: nowIso
        };
        const { error: updErr } = await client
          .from('ticket_messages')
          .update({ payload: nextPayload })
          .eq('id', row.id);
        if (updErr) {
          if (!firstUpdateError) firstUpdateError = updErr;
        } else {
          updatedIds.push(row.id);
        }
      }
    }
    if (firstUpdateError && updatedIds.length === 0) {
      return { success: false, error: classifySupabaseError(firstUpdateError) };
    }
    return { success: true, data: { updatedIds, deliveredAt: nowIso } };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function markTicketMessagesReadInSupabase(
  ticketIdOrWo: string,
  userId: string
): Promise<SupabaseOpResult<{ updatedIds: string[]; readAt: string }>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  const cleanKey = String(ticketIdOrWo || '').trim();
  const cleanUser = String(userId || '').trim();
  const nowIso = new Date().toISOString();
  if (!cleanKey || !cleanUser) {
    return { success: true, data: { updatedIds: [], readAt: nowIso } };
  }
  const safeKey = sanitizePostgrestQuotedValue(cleanKey);
  try {
    const CHUNK_SIZE = 1000;
    const MAX_CHUNKS = 20;
    const rows: any[] = [];
    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK_SIZE;
      const end = start + CHUNK_SIZE - 1;
      const { data, error } = await client
        .from('ticket_messages')
        .select('id, sender_id, payload')
        .or(`ticket_id.eq.${safeKey},wo_number.eq.${safeKey}`)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(start, end);
      if (error) {
        return { success: false, error: classifySupabaseError(error) };
      }
      const chunkRows = Array.isArray(data) ? data : [];
      rows.push(...chunkRows);
      if (chunkRows.length < CHUNK_SIZE) {
        break;
      }
    }
    const updatedIds: string[] = [];
    let firstUpdateError: any = null;
    for (const row of rows) {
      const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
      const readBy: string[] = Array.isArray(payload.readBy)
        ? payload.readBy.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      const deliveredTo: string[] = Array.isArray(payload.deliveredTo)
        ? payload.deliveredTo.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      const senderId = String(row.sender_id || '').trim();
      if (senderId !== cleanUser && !readBy.includes(cleanUser)) {
        const nextDeliveredTo = deliveredTo.includes(cleanUser) ? deliveredTo : [...deliveredTo, cleanUser];
        const nextDeliveredAt = {
          ...(payload.deliveredAt && typeof payload.deliveredAt === 'object' ? payload.deliveredAt : {})
        };
        if (!nextDeliveredAt[cleanUser]) nextDeliveredAt[cleanUser] = nowIso;
        const nextReadAt = {
          ...(payload.readAt && typeof payload.readAt === 'object' ? payload.readAt : {}),
          [cleanUser]: nowIso
        };
        const nextPayload = {
          ...payload,
          readBy: [...readBy, cleanUser],
          deliveredTo: nextDeliveredTo,
          deliveredAt: nextDeliveredAt,
          readAt: nextReadAt,
          updatedAt: nowIso
        };
        const { error: updErr } = await client
          .from('ticket_messages')
          .update({ payload: nextPayload })
          .eq('id', row.id);
        if (updErr) {
          if (!firstUpdateError) firstUpdateError = updErr;
        } else {
          updatedIds.push(row.id);
        }
      }
    }
    if (firstUpdateError && updatedIds.length === 0) {
      return { success: false, error: classifySupabaseError(firstUpdateError) };
    }
    return { success: true, data: { updatedIds, readAt: nowIso } };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: WHATSAPP TEMPLATES
// ------------------------------------------------------------------------------

export function postgresRowToWaTemplate(row: any): any {
  if (!row || typeof row !== 'object') return row;
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const resolvedBody =
    typeof payload.messageBody === 'string'
      ? payload.messageBody
      : typeof row.body === 'string'
      ? row.body
      : typeof row.messageBody === 'string'
      ? row.messageBody
      : '';
  return {
    id: String(row.id || payload.id || ''),
    name: typeof row.name === 'string' ? row.name : String(payload.name || ''),
    description: typeof payload.description === 'string' ? payload.description : (typeof row.description === 'string' ? row.description : ''),
    category: typeof row.category === 'string' ? row.category : (typeof payload.category === 'string' ? payload.category : ''),
    messageBody: resolvedBody,
    body: typeof row.body === 'string' ? row.body : resolvedBody,
    availableVariables: Array.isArray(payload.availableVariables) ? payload.availableVariables : [],
    isDefault: typeof payload.isDefault === 'boolean' ? payload.isDefault : Boolean(row.is_default),
    active: row.active !== false,
    editableByRole: Array.isArray(payload.editableByRole) ? payload.editableByRole : ['super_admin', 'dispatch', 'leader'],
    createdBy: row.created_by || payload.createdBy || 'System',
    updatedBy: row.updated_by || payload.updatedBy || 'System',
    version: typeof payload.version === 'number' ? payload.version : 1,
    lastUpdated: row.updated_at || payload.lastUpdated || row.created_at || new Date().toISOString()
  };
}

export async function getWaTemplatesFromSupabase(): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const { data, error } = await client.from('wa_templates').select('*').order('name', { ascending: true });
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: (data || []).map(postgresRowToWaTemplate) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function insertWaTemplateToSupabase(template: any): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const resolvedBody =
      typeof template?.messageBody === 'string'
        ? template.messageBody
        : typeof template?.body === 'string'
        ? template.body
        : '';
    const existingPayload = template?.payload && typeof template.payload === 'object' ? template.payload : {};
    const nowIso = new Date().toISOString();
    const mergedPayload = {
      ...existingPayload,
      description: typeof template?.description === 'string' ? template.description : existingPayload.description || '',
      messageBody: resolvedBody,
      availableVariables: Array.isArray(template?.availableVariables)
        ? template.availableVariables
        : (Array.isArray(existingPayload.availableVariables) ? existingPayload.availableVariables : []),
      isDefault: typeof template?.isDefault === 'boolean' ? template.isDefault : Boolean(existingPayload.isDefault),
      editableByRole: Array.isArray(template?.editableByRole)
        ? template.editableByRole
        : (Array.isArray(existingPayload.editableByRole) ? existingPayload.editableByRole : ['super_admin', 'dispatch', 'leader']),
      version: typeof template?.version === 'number' ? template.version : (typeof existingPayload.version === 'number' ? existingPayload.version : 1),
      lastUpdated: typeof template?.lastUpdated === 'string' ? template.lastUpdated : nowIso
    };
    const row = {
      id: template?.id || `template_${Date.now()}`,
      name: typeof template?.name === 'string' ? template.name : '',
      category: typeof template?.category === 'string' ? template.category : null,
      body: resolvedBody,
      active: template?.active !== false,
      created_by: template?.createdBy || null,
      updated_by: template?.updatedBy || null,
      payload: mergedPayload,
      created_at: template?.createdAt || nowIso,
      updated_at: nowIso
    };
    const { data, error } = await client.from('wa_templates').upsert([row], { onConflict: 'id' }).select().maybeSingle();
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: data ? postgresRowToWaTemplate(data) : postgresRowToWaTemplate(row) };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export async function deleteWaTemplateInSupabase(id: string): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const { error } = await client.from('wa_templates').delete().eq('id', id);
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: true };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: APPLICATION SETTINGS
// ------------------------------------------------------------------------------


/**
 * Gets application setting from public.app_settings.
 */
export async function getAppSettingFromSupabase(key: string): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Supabase client belum dikonfigurasi pada server.',
        httpStatus: 503,
        table: 'app_settings',
        operation: 'SELECT',
        isUnavailable: true
      }
    };
  }

  if (!key || typeof key !== 'string' || !key.trim()) {
    return {
      success: false,
      error: {
        code: 'INVALID_KEY',
        message: 'Kunci setting wajib diisi.',
        httpStatus: 400,
        table: 'app_settings',
        operation: 'SELECT',
        isValidationError: true
      }
    };
  }

  const cleanKey = key.trim();
  try {
    const { data, error } = await client
      .from('app_settings')
      .select('setting_key, setting_value, description, updated_by, created_at, updated_at')
      .eq('setting_key', cleanKey)
      .maybeSingle();

    if (error) {
      const classified = classifySupabaseError(error, { table: 'app_settings', operation: 'SELECT' });
      console.error('[Supabase DAL] getAppSetting error:', {
        table: 'app_settings',
        operation: 'SELECT',
        key: cleanKey,
        code: classified.code,
        httpStatus: classified.httpStatus,
        message: classified.message
      });
      return { success: false, error: classified };
    }

    let val = data ? data.setting_value : null;
    if (val && typeof val === 'object' && 'value' in val && Object.keys(val).length === 1) {
      val = val.value;
    }
    return {
      success: true,
      data: val,
      record: data || null,
      updatedAt: data?.updated_at
    };
  } catch (err: any) {
    const classified = classifySupabaseError(err, { table: 'app_settings', operation: 'SELECT' });
    return { success: false, error: classified };
  }
}

/**
 * Upserts application setting in public.app_settings with explicit PostgreSQL confirmation.
 */
export async function saveAppSettingToSupabase(
  key: string,
  value: any,
  description?: string,
  updatedBy?: string
): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Supabase client belum dikonfigurasi pada server.',
        httpStatus: 503,
        table: 'app_settings',
        operation: 'UPSERT',
        isUnavailable: true
      }
    };
  }

  if (!key || typeof key !== 'string' || !key.trim()) {
    return {
      success: false,
      error: {
        code: 'INVALID_KEY',
        message: 'Kunci setting wajib diisi.',
        httpStatus: 400,
        table: 'app_settings',
        operation: 'UPSERT',
        isValidationError: true
      }
    };
  }

  if (value === undefined) {
    return {
      success: false,
      error: {
        code: 'INVALID_PAYLOAD',
        message: 'Nilai konfigurasi (value) tidak boleh kosong / undefined.',
        httpStatus: 400,
        table: 'app_settings',
        operation: 'UPSERT',
        isValidationError: true
      }
    };
  }

  let normalizedJsonValue: any;
  try {
    const wrapped = value !== null && typeof value === 'object' ? value : { value };
    normalizedJsonValue = JSON.parse(JSON.stringify(wrapped));
  } catch (serializeErr: any) {
    return {
      success: false,
      error: {
        code: 'INVALID_JSON_PAYLOAD',
        message: `Payload setting tidak valid untuk serialisasi JSONB: ${serializeErr?.message || 'Circular/invalid JSON'}`,
        httpStatus: 400,
        table: 'app_settings',
        operation: 'UPSERT',
        isValidationError: true
      }
    };
  }

  const cleanKey = key.trim();
  const nowIso = new Date().toISOString();

  try {
    const payload = {
      setting_key: cleanKey,
      setting_value: normalizedJsonValue,
      description: description || null,
      updated_by: updatedBy || 'System',
      updated_at: nowIso
    };

    const { data, error } = await client
      .from('app_settings')
      .upsert([payload], { onConflict: 'setting_key' })
      .select('setting_key, setting_value, description, updated_by, created_at, updated_at')
      .maybeSingle();

    if (error) {
      const classified = classifySupabaseError(error, { table: 'app_settings', operation: 'UPSERT' });
      console.error('[Supabase DAL] saveAppSetting error:', {
        table: 'app_settings',
        operation: 'UPSERT',
        key: cleanKey,
        code: classified.code,
        httpStatus: classified.httpStatus,
        message: classified.message,
        details: classified.details,
        hint: classified.hint
      });
      return { success: false, error: classified };
    }

    let confirmedRow = data;
    if (!confirmedRow) {
      // Fallback confirmation read if PostgREST returned empty representation
      const { data: verifyRow, error: verifyErr } = await client
        .from('app_settings')
        .select('setting_key, setting_value, description, updated_by, created_at, updated_at')
        .eq('setting_key', cleanKey)
        .maybeSingle();

      if (verifyErr) {
        const classified = classifySupabaseError(verifyErr, { table: 'app_settings', operation: 'UPSERT_VERIFY' });
        return { success: false, error: classified };
      }

      if (!verifyRow) {
        return {
          success: false,
          error: {
            code: 'UPSERT_NO_CONFIRMATION',
            message: `Supabase tidak mengonfirmasi penyimpanan record "${cleanKey}" pada tabel app_settings (kemungkinan terblokir RLS atau constraint).`,
            httpStatus: 500,
            table: 'app_settings',
            operation: 'UPSERT'
          }
        };
      }
      confirmedRow = verifyRow;
    }

    return {
      success: true,
      data: true,
      record: confirmedRow,
      updatedAt: confirmedRow?.updated_at || nowIso
    };
  } catch (err: any) {
    const classified = classifySupabaseError(err, { table: 'app_settings', operation: 'UPSERT' });
    return { success: false, error: classified };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: USER PREFERENCES
// ------------------------------------------------------------------------------

/**
 * Gets user preferences from public.user_preferences.
 */
export async function getUserPreferencesFromSupabase(userId: string): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'User ID wajib diisi.' } };
  }

  try {
    const { data, error } = await client
      .from('user_preferences')
      .select('preferences')
      .eq('user_id', userId.trim())
      .maybeSingle();

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    return { success: true, data: data ? data.preferences : null };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Upserts user preferences in public.user_preferences.
 */
export async function saveUserPreferencesToSupabase(
  userId: string,
  preferences: any
): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return { success: false, error: { code: 'INVALID_ID', message: 'User ID wajib diisi.' } };
  }

  try {
    const payload = {
      user_id: userId.trim(),
      preferences: preferences && typeof preferences === 'object' ? preferences : {},
      updated_at: new Date().toISOString()
    };

    const { error } = await client
      .from('user_preferences')
      .upsert(payload, { onConflict: 'user_id' });

    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] saveUserPreferences error:', classified.message);
      return { success: false, error: classified };
    }

    return { success: true, data: true };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: AUDIT LOGS
// ------------------------------------------------------------------------------

/**
 * Fetches audit logs from public.audit_logs (append-only table).
 */
export async function getAuditLogsFromSupabase(limit = 100): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  try {
    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('event_at', { ascending: false })
      .limit(limit);

    if (error) {
      const classified = classifySupabaseError(error);
      return { success: false, error: classified };
    }

    return { success: true, data: data || [] };
  } catch (err: any) {
    const classified = classifySupabaseError(err);
    return { success: false, error: classified };
  }
}

/**
 * Inserts an append-only audit log entry in Supabase.
 * Respects PostgreSQL trigger trg_audit_logs_immutable (only INSERT allowed).
 */
function sanitizeAuditPayload(data: any): any {
  if (!data || typeof data !== 'object') return data;
  if (Array.isArray(data)) return data.map(sanitizeAuditPayload);
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(data)) {
    const lk = k.toLowerCase();
    if (
      lk.includes('password') ||
      lk.includes('secret') ||
      lk.includes('token') ||
      lk.includes('apikey') ||
      lk.includes('servicerole') ||
      lk.includes('authorization') ||
      lk.includes('credential')
    ) {
      clean[k] = '[REDACTED_SENSITIVE_DATA]';
    } else if (v && typeof v === 'object') {
      clean[k] = sanitizeAuditPayload(v);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export async function insertAuditLogToSupabase(log: {
  id?: string;
  action: string;
  entity: string;
  entity_id: string;
  details: string;
  performed_by: string;
  user_role: string;
  performed_by_id?: string;
  previous_state?: any;
  new_state?: any;
  ip_address?: string;
  user_agent?: string;
  metadata?: any;
}): Promise<boolean> {
  const client = getSupabaseBackendClient();
  if (!client) return false;

  try {
    const sanitizedDetails = typeof log.details === 'string'
      ? log.details.replace(/password[:=]\s*\S+/gi, 'password:[REDACTED]')
      : String(log.details || '');

    const entry = {
      id: log.id || `log_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      action: log.action,
      entity: log.entity,
      entity_id: log.entity_id,
      details: sanitizedDetails,
      performed_by: log.performed_by || 'System',
      user_role: log.user_role || 'system',
      performed_by_id: log.performed_by_id || null,
      previous_state: sanitizeAuditPayload(log.previous_state) || null,
      new_state: sanitizeAuditPayload(log.new_state) || null,
      ip_address: log.ip_address || null,
      user_agent: log.user_agent || null,
      metadata: sanitizeAuditPayload(log.metadata) || {},
      event_at: new Date().toISOString()
    };

    const { error } = await client.from('audit_logs').insert([entry]);
    if (error) {
      console.error('[Supabase DAL] insertAuditLog error:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('[Supabase DAL] insertAuditLog exception:', err?.message || err);
    return false;
  }
}

/**
 * Recursively sanitizes metadata or payload objects to scrub sensitive keys
 * such as passwords, tokens, API keys, secrets, or authorization headers.
 */
export function sanitizeSensitiveData(data: any, depth = 0): any {
  if (data === null || data === undefined) return data;
  if (depth > 6) return '[Max Depth Reached]';

  if (typeof data === 'string') {
    if (/^bearer\s+[A-Za-z0-9\-._~+/]+=*/i.test(data)) {
      return 'Bearer [REDACTED]';
    }
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(item => sanitizeSensitiveData(item, depth + 1));
  }

  if (typeof data === 'object') {
    const sensitivePattern = /password|secret|token|auth|bearer|cookie|private_?key|service_?role|anon_?key|api_?key/i;
    const sanitized: Record<string, any> = {};

    for (const [key, value] of Object.entries(data)) {
      if (sensitivePattern.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = sanitizeSensitiveData(value, depth + 1);
      }
    }
    return sanitized;
  }

  return data;
}

/**
 * Input interface for system error logs.
 * Supports physical schema columns (source, endpoint, metadata, is_resolved)
 * while maintaining 100% backward compatibility with legacy fields (module, operation, payload, status).
 */
export interface SystemErrorLogInput {
  id?: string;
  error_code: string;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
  message: string;
  stack_trace?: string | null;
  // Module & Source mapping
  source?: string;
  module?: string;
  // Endpoint & Operation mapping
  endpoint?: string | null;
  operation?: string | null;
  http_method?: string | null;
  // User identity
  user_id?: string | null;
  username?: string | null;
  user_role?: string | null;
  // Request context
  request_id?: string | null;
  ip_address?: string | null;
  user_agent?: string | null;
  // Resolution status
  is_resolved?: boolean;
  status?: 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | string;
  resolved_at?: string | null;
  resolved_by?: string | null;
  // Metadata & payload
  metadata?: Record<string, any>;
  payload?: Record<string, any>;
  technical_details?: string | null;
  backend_error_code?: string | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * System error log handler aligned with public.system_error_logs table.
 * - Maps module -> source
 * - Maps operation -> endpoint (if operation is an endpoint/URL) or preserves in metadata
 * - Maps payload + technical_details -> metadata
 * - Maps status -> is_resolved (boolean)
 * - Sanitizes sensitive credentials
 * - Never throws unhandled exceptions to disrupt main application flow
 */
export async function insertSystemErrorLogToSupabase(errorLog: SystemErrorLogInput): Promise<boolean> {
  const client = getSupabaseBackendClient();
  if (!client) {
    console.warn('[Supabase DAL] insertSystemErrorLog skipped: Supabase backend client is unavailable.');
    return false;
  }

  try {
    // 1. Determine endpoint, http_method, and operation
    let determinedEndpoint: string | null = null;
    let determinedHttpMethod: string | null = errorLog.http_method ? errorLog.http_method.toUpperCase() : null;
    let operationPreservedInMetadata: string | null = null;

    if (errorLog.endpoint) {
      determinedEndpoint = errorLog.endpoint;
    } else if (errorLog.operation) {
      const op = errorLog.operation.trim();
      const methodMatch = op.match(/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+(\S+)/i);
      if (methodMatch) {
        if (!determinedHttpMethod) {
          determinedHttpMethod = methodMatch[1].toUpperCase();
        }
        determinedEndpoint = methodMatch[2];
      } else if (op.startsWith('/') || op.startsWith('http://') || op.startsWith('https://')) {
        determinedEndpoint = op;
      } else {
        // Operation is a function or workflow name (e.g. "SYNC_BATCH", "fetchWorkOrders")
        operationPreservedInMetadata = op;
      }
    }

    // 2. Determine resolution status (boolean)
    let resolved = false;
    if (typeof errorLog.is_resolved === 'boolean') {
      resolved = errorLog.is_resolved;
    } else if (errorLog.status) {
      resolved = String(errorLog.status).trim().toUpperCase() === 'RESOLVED';
    }

    // 3. Assemble and sanitize metadata
    const combinedMetadata: Record<string, any> = {
      ...(errorLog.metadata || {}),
      ...(errorLog.payload || {})
    };

    if (errorLog.technical_details && !combinedMetadata.technical_details) {
      combinedMetadata.technical_details = errorLog.technical_details;
    }
    if (errorLog.backend_error_code && !combinedMetadata.backend_error_code) {
      combinedMetadata.backend_error_code = errorLog.backend_error_code;
    }
    if (operationPreservedInMetadata && !combinedMetadata.operation) {
      combinedMetadata.operation = operationPreservedInMetadata;
    }
    if (errorLog.status && combinedMetadata.legacy_status === undefined) {
      combinedMetadata.legacy_status = errorLog.status;
    }

    const sanitizedMetadata = sanitizeSensitiveData(combinedMetadata);

    // 4. Assemble physical row matching public.system_error_logs schema
    const row = {
      id: errorLog.id || `err_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      error_code: errorLog.error_code || 'UNKNOWN_ERROR',
      severity: (errorLog.severity || 'HIGH').toUpperCase(),
      message: errorLog.message || 'No error message provided',
      stack_trace: errorLog.stack_trace || null,
      source: errorLog.source || errorLog.module || 'system',
      endpoint: determinedEndpoint,
      http_method: determinedHttpMethod,
      user_id: errorLog.user_id || null,
      username: errorLog.username || null,
      user_role: errorLog.user_role || null,
      request_id: errorLog.request_id || null,
      ip_address: errorLog.ip_address || null,
      user_agent: errorLog.user_agent || null,
      metadata: sanitizedMetadata,
      is_resolved: resolved,
      resolved_at: errorLog.resolved_at || (resolved ? new Date().toISOString() : null),
      resolved_by: errorLog.resolved_by || null,
      created_at: errorLog.created_at || new Date().toISOString(),
      updated_at: errorLog.updated_at || new Date().toISOString()
    };

    // 5. Execute direct insert into system_error_logs
    const { error } = await client.from('system_error_logs').insert([row]);
    if (error) {
      console.error('[Supabase DAL] insertSystemErrorLog error:', error.message, error.details || '');
      return false;
    }

    return true;
  } catch (err: any) {
    console.error('[Supabase DAL] insertSystemErrorLog exception caught safely:', err?.message || err);
    return false;
  }
}

/**
 * Retrieves a system error log by ID from Supabase.
 * Useful for verification, testing, and error inspection.
 */
export async function getSystemErrorLogByIdFromSupabase(id: string): Promise<any | null> {
  const client = getSupabaseBackendClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('system_error_logs')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error('[Supabase DAL] getSystemErrorLogById error:', error.message);
      return null;
    }
    return data;
  } catch (err: any) {
    console.error('[Supabase DAL] getSystemErrorLogById exception:', err?.message || err);
    return null;
  }
}

/**
 * Deletes a system error log by ID from Supabase.
 * Useful for automated cleanup of test/sandbox error records.
 */
export async function deleteSystemErrorLogFromSupabase(id: string): Promise<boolean> {
  const client = getSupabaseBackendClient();
  if (!client) return false;

  try {
    const { error } = await client
      .from('system_error_logs')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[Supabase DAL] deleteSystemErrorLog error:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('[Supabase DAL] deleteSystemErrorLog exception:', err?.message || err);
    return false;
  }
}

/**
 * Inserts user session metadata into public.user_sessions in Supabase.
 * Strictly persists token_fingerprint (SHA-256 hash), never the raw plaintext bearer token.
 */
export async function insertUserSessionToSupabase(session: {
  sessionId: string;
  userId: string;
  username: string;
  name: string;
  role: string;
  contractor?: string;
  loginAt: string;
  lastActivityAt: string;
  expiresAt: string;
  status: 'active' | 'expired' | 'revoked';
  ipAddress?: string;
  userAgent?: string;
  deviceType?: string;
  tokenFingerprint?: string;
}): Promise<boolean> {
  const client = getSupabaseBackendClient();
  if (!client) return false;

  try {
    const row = {
      id: `us_${session.sessionId}`,
      session_id: session.sessionId,
      user_id: session.userId,
      username: session.username,
      name: session.name,
      role: session.role,
      contractor: session.contractor || null,
      login_at: session.loginAt,
      last_activity_at: session.lastActivityAt,
      expires_at: session.expiresAt,
      status: session.status || 'active',
      ip_address: session.ipAddress && session.ipAddress !== '127.0.0.1' && !session.ipAddress.includes(':') ? session.ipAddress : null,
      user_agent: session.userAgent || null,
      device_type: session.deviceType || 'unknown',
      token_fingerprint: session.tokenFingerprint || null,
      payload: {
        raw_ip: session.ipAddress || null,
        created_via: 'express_backend_session_dual_standby'
      }
    };

    const { error } = await client.from('user_sessions').upsert([row], { onConflict: 'session_id' });
    if (error) {
      // Foreign key or table warning logged without breaking session creation
      console.warn('[Supabase DAL] insertUserSession warning:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase DAL] insertUserSession exception:', err?.message || err);
    return false;
  }
}

/**
 * Revokes a user session in public.user_sessions table.
 */
export async function revokeUserSessionInSupabase(sessionId: string): Promise<boolean> {
  const client = getSupabaseBackendClient();
  if (!client) return false;

  try {
    const { error } = await client
      .from('user_sessions')
      .update({ status: 'revoked', last_activity_at: new Date().toISOString() })
      .eq('session_id', sessionId);

    if (error) {
      console.warn('[Supabase DAL] revokeUserSession warning:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase DAL] revokeUserSession exception:', err?.message || err);
    return false;
  }
}

/**
 * Retrieves user sessions from public.user_sessions table.
 */
export async function getUserSessionsFromSupabase(userId?: string): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }

  try {
    let query = client.from('user_sessions').select('*').order('login_at', { ascending: false }).limit(50);
    if (userId) {
      query = query.eq('user_id', userId);
    }

    const { data, error } = await query;
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: data || [] };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: ASSIGNMENT HISTORY
// ------------------------------------------------------------------------------

/**
 * Inserts an assignment history record into PostgreSQL assignment_history table.
 */
export async function insertAssignmentHistoryToSupabase(entry: any): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  if (!entry) {
    return { success: false, error: { code: 'INVALID_DATA', message: 'Data history assignment kosong.' } };
  }

  try {
    const rawWo = entry.woNumber ?? entry.wo_number;
    const normWo = normalizeWoNumber(rawWo);
    const cleanWo = normWo || optionalNormalizedString(rawWo);
    if (!cleanWo) {
      return {
        success: false,
        error: { code: 'INVALID_WO_NUMBER', message: 'Nomor WO pada riwayat penugasan wajib diisi.' }
      };
    }
    const performedBy = optionalNormalizedString(entry.performedBy || entry.performed_by || entry.leaderName) || 'System';
    const performedByRole = optionalNormalizedString(entry.performedByRole || entry.performed_by_role) || 'leader';

    const row: Record<string, any> = {
      id: entry.id || `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      work_order_id: entry.workOrderId || entry.work_order_id || entry.ticketId || null,
      wo_number: cleanWo,
      contractor_id: entry.contractorId || entry.contractor_id || null,
      contractor_name: entry.contractorName || entry.contractor_name || null,
      leader_id: entry.leaderId || entry.leader_id || null,
      leader_name: entry.leaderName || entry.leader_name || null,
      previous_installer_name: entry.previousInstallerName || entry.previous_installer_name || null,
      previous_installer: entry.previousInstaller || entry.previous_installer || entry.previousInstallerName || null,
      installer_name: entry.installerName || entry.installer_name || entry.newInstallerName || null,
      assigned_installer: entry.assignedInstaller || entry.assigned_installer || entry.installerName || entry.newInstallerName || null,
      installer_contact: entry.installerContact || entry.installer_contact || null,
      slot_time: entry.slotTime || entry.slot_time || null,
      appointment_date: toDateOnlyString(entry.appointmentDate || entry.appointment_date) || null,
      source_action: entry.sourceAction || entry.source_action || 'initial_assignment',
      previous_status: entry.previousStatus || entry.previous_status || null,
      new_status: entry.newStatus || entry.new_status || null,
      reason: entry.reason || null,
      notes: entry.notes || null,
      performed_by_id: entry.performedById || entry.performed_by_id || null,
      performed_by: performedBy,
      performed_by_role: performedByRole,
      ...(entry.leaveOverride
        ? {
            leave_override: true,
            leave_override_reason: entry.leaveOverrideReason || entry.leave_override_reason || null,
            leave_schedule_id: entry.leaveScheduleId || entry.leave_schedule_id || null
          }
        : {}),
      payload: entry.payload && typeof entry.payload === 'object' ? entry.payload : {},
      created_at: entry.createdAt || entry.created_at || entry.timestamp || new Date().toISOString()
    };

    let { data, error } = await client.from('assignment_history').insert([row]).select('*').maybeSingle();
    if (error && entry.leaveOverride) {
      const errCode = String((error as any).code || '');
      const errMsg = String((error as any).message || '').toLowerCase();
      if (errCode === '42703' || errCode === 'PGRST204' || errMsg.includes('leave_override') || errMsg.includes('leave_schedule_id')) {
        const fallbackRow = { ...row };
        delete fallbackRow.leave_override;
        delete fallbackRow.leave_override_reason;
        delete fallbackRow.leave_schedule_id;
        ({ data, error } = await client.from('assignment_history').insert([fallbackRow]).select('*').maybeSingle());
      }
    }
    if (error) {
      const classified = classifySupabaseError(error);
      console.error('[Supabase DAL] insertAssignmentHistoryToSupabase error:', classified.message);
      return { success: false, error: classified };
    }
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Retrieves assignment history by WO number or Work Order ID from PostgreSQL.
 */
export async function getAssignmentHistoryFromSupabase(woNumberOrId: string): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  if (!woNumberOrId || !woNumberOrId.trim()) {
    return { success: true, data: [] };
  }

  try {
    const rawClean = woNumberOrId.trim();
    const normClean = normalizeWoNumber(rawClean);

    let query = client.from('assignment_history').select('*');
    if (normClean && normClean !== rawClean) {
      query = query.or(`wo_number.ilike.${escapePostgrestLikeValue(normClean)},wo_number.ilike.${escapePostgrestLikeValue(rawClean)},work_order_id.eq.${escapePostgrestLikeValue(rawClean)}`);
    } else {
      query = query.or(`wo_number.ilike.${escapePostgrestLikeValue(rawClean)},work_order_id.eq.${escapePostgrestLikeValue(rawClean)}`);
    }

    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }

    const list = (data || []).map(row => ({
      id: row.id,
      ticketId: row.work_order_id,
      workOrderId: row.work_order_id,
      woNumber: row.wo_number,
      contractorId: row.contractor_id,
      contractorName: row.contractor_name,
      leaderId: row.leader_id,
      leaderName: row.leader_name,
      previousInstallerName: row.previous_installer_name || row.previous_installer,
      newInstallerName: row.installer_name || row.assigned_installer,
      installerName: row.installer_name || row.assigned_installer,
      installerContact: row.installer_contact,
      slotTime: row.slot_time,
      appointmentDate: row.appointment_date,
      sourceAction: row.source_action,
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      reason: row.reason,
      notes: row.notes,
      performedById: row.performed_by_id,
      performedBy: row.performed_by,
      performedByRole: row.performed_by_role,
      timestamp: row.created_at,
      createdAt: row.created_at,
      payload: row.payload
    }));

    return { success: true, data: list };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Retrieves recent assignment / reassignment history records across work orders for a contractor feed.
 */
export async function getRecentAssignmentFeedFromSupabase(options?: {
  contractorName?: string;
  actionFilter?: string;
  limit?: number;
}): Promise<SupabaseOpResult<any[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.', isUnavailable: true } };
  }

  try {
    const maxLimit = Math.min(Math.max(Number(options?.limit) || 40, 1), 200);
    let query = client.from('assignment_history').select('*');
    if (options?.actionFilter && options.actionFilter.trim()) {
      query = query.ilike('source_action', `%${escapePostgrestLikeValue(options.actionFilter.trim())}%`);
    }
    if (options?.contractorName && options.contractorName.trim()) {
      query = query.ilike('contractor_name', `%${escapePostgrestLikeValue(options.contractorName.trim())}%`);
    }
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(maxLimit);

    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }

    const list = (data || []).map(row => ({
      id: row.id,
      ticketId: row.work_order_id,
      workOrderId: row.work_order_id,
      woNumber: row.wo_number,
      contractorId: row.contractor_id,
      contractorName: row.contractor_name,
      leaderId: row.leader_id,
      leaderName: row.leader_name,
      previousInstallerName: row.previous_installer_name || row.previous_installer,
      newInstallerName: row.installer_name || row.assigned_installer,
      installerName: row.installer_name || row.assigned_installer,
      installerContact: row.installer_contact,
      slotTime: row.slot_time,
      appointmentDate: row.appointment_date,
      sourceAction: row.source_action,
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      reason: row.reason,
      notes: row.notes,
      performedById: row.performed_by_id,
      performedBy: row.performed_by,
      performedByRole: row.performed_by_role,
      timestamp: row.created_at,
      createdAt: row.created_at
    }));

    return { success: true, data: list };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Updates an existing coverage area in Supabase.
 */
export async function updateCoverageAreaInSupabase(id: string, updates: any): Promise<SupabaseOpResult<any>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const updateRow: Record<string, any> = { updated_at: new Date().toISOString() };
    if (updates.name !== undefined) updateRow.name = String(updates.name).trim();
    if (updates.clusters !== undefined && Array.isArray(updates.clusters)) updateRow.clusters = updates.clusters;
    if (updates.active !== undefined) updateRow.active = Boolean(updates.active);

    const { data, error } = await client.from('coverage_areas').update(updateRow).eq('id', id).select().maybeSingle();
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Deletes / archives a coverage area in Supabase.
 */
export async function deleteCoverageAreaInSupabase(id: string): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const { error } = await client.from('coverage_areas').delete().eq('id', id);
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: true };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

/**
 * Deletes / archives a contractor in Supabase.
 */
export async function deleteContractorInSupabase(id: string): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.' } };
  }
  try {
    const { error } = await client.from('contractors').update({
      active: false,
      is_archived: true,
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }).eq('id', id);
    if (error) {
      return { success: false, error: classifySupabaseError(error) };
    }
    return { success: true, data: true };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err) };
  }
}

export interface AssignTicketOptions {
  workOrderIdOrWoNumber?: string;
  ticketIdOrWoNumber?: string;
  installerName?: string;
  installerId?: string;
  slotTime?: string | null;
  remarks?: string | null;
  reason?: string | null;
  performedBy: string;
  performedByRole?: string;
  performedById?: string;
  userContractor?: string | null;
  userContractorId?: string | null;
  userArea?: string | null;
  userRole?: string;
  requestId?: string;
  requireUnassigned?: boolean;
  idempotencyKey?: string;
  leaveOverride?: boolean;
  leaveOverrideReason?: string | null;
}

export interface ReassignTicketOptions {
  workOrderIdOrWoNumber?: string;
  ticketIdOrWoNumber?: string;
  previousInstallerName?: string | null;
  newInstallerName?: string;
  installerName?: string;
  installerId?: string;
  newInstallerId?: string;
  reason: string;
  contractorName?: string | null;
  performedBy: string;
  performedByRole?: string;
  performedById?: string;
  userContractor?: string | null;
  userContractorId?: string | null;
  userArea?: string | null;
  userRole?: string;
  requestId?: string;
  leaveOverride?: boolean;
  leaveOverrideReason?: string | null;
  preloadedTicket?: any;
  preloadedUsers?: any[];
}

export interface ConsistentAssignmentResult {
  workOrder: any;
  history: any;
  idempotent?: boolean;
}

const inFlightAssignLocks = new Map<string, Promise<SupabaseOpResult<ConsistentAssignmentResult>>>();
const recentAssignIdempotencyCache = new Map<
  string,
  { expiresAt: number; result: SupabaseOpResult<ConsistentAssignmentResult> }
>();

function readAssignIdempotencyCache(
  idempotencyKey?: string,
  targetKey?: string
): SupabaseOpResult<ConsistentAssignmentResult> | null {
  const idem = String(idempotencyKey || '').trim();
  const key = String(targetKey || '').trim().toLowerCase();
  if (!idem || !key) return null;
  const cacheKey = `${idem}::${key}`;
  const hit = recentAssignIdempotencyCache.get(cacheKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    recentAssignIdempotencyCache.delete(cacheKey);
    return null;
  }
  return {
    success: true,
    data: {
      ...(hit.result.data as ConsistentAssignmentResult),
      idempotent: true
    }
  };
}

function writeAssignIdempotencyCache(
  idempotencyKey: string | undefined,
  keys: string[],
  result: SupabaseOpResult<ConsistentAssignmentResult>
) {
  const idem = String(idempotencyKey || '').trim();
  if (!idem || !result.success || !result.data) return;
  const nowMs = Date.now();
  if (recentAssignIdempotencyCache.size > 500) {
    for (const [k, v] of recentAssignIdempotencyCache.entries()) {
      if (v.expiresAt <= nowMs) recentAssignIdempotencyCache.delete(k);
    }
  }
  const expiresAt = nowMs + 60_000;
  for (const rawKey of keys) {
    const clean = String(rawKey || '').trim().toLowerCase();
    if (!clean) continue;
    recentAssignIdempotencyCache.set(`${idem}::${clean}`, { expiresAt, result });
  }
}

/**
 * Hardened atomic-like assignment with compensating rollback.
 * Strictly enforces Leader-only assignment, Contractor + Area scope, active Installer check,
 * per-WO serialization lock against double-click races, and optional strict Unassigned-only guard.
 */
export async function assignTicketInSupabase(
  options: AssignTicketOptions
): Promise<SupabaseOpResult<ConsistentAssignmentResult>> {
  const rawLockKey = options.workOrderIdOrWoNumber ?? options.ticketIdOrWoNumber;
  const cleanLockKey = typeof rawLockKey === 'string' ? rawLockKey.trim().toLowerCase() : '';
  if (!cleanLockKey) {
    return assignTicketInSupabaseCore(options);
  }

  const cachedHit = readAssignIdempotencyCache(options.idempotencyKey, cleanLockKey);
  if (cachedHit) {
    return cachedHit;
  }

  const previousLock = inFlightAssignLocks.get(cleanLockKey);
  const currentRun = (async (): Promise<SupabaseOpResult<ConsistentAssignmentResult>> => {
    if (previousLock) {
      await previousLock.catch(() => null);
    }
    const postWaitHit = readAssignIdempotencyCache(options.idempotencyKey, cleanLockKey);
    if (postWaitHit) {
      return postWaitHit;
    }
    return assignTicketInSupabaseCore(options);
  })();

  inFlightAssignLocks.set(cleanLockKey, currentRun);
  try {
    return await currentRun;
  } finally {
    if (inFlightAssignLocks.get(cleanLockKey) === currentRun) {
      inFlightAssignLocks.delete(cleanLockKey);
    }
  }
}

async function assignTicketInSupabaseCore(
  options: AssignTicketOptions
): Promise<SupabaseOpResult<ConsistentAssignmentResult>> {
  const {
    workOrderIdOrWoNumber,
    ticketIdOrWoNumber,
    installerName,
    installerId,
    slotTime,
    remarks,
    reason,
    performedBy,
    performedByRole,
    performedById,
    userContractor,
    userContractorId,
    userArea,
    userRole,
    requestId,
    requireUnassigned = false,
    idempotencyKey
  } = options;

  const logFail = (stage: string, code: string, message: string, extra?: Record<string, any>) => {
    console.warn(
      `[WO_ASSIGN] req=${requestId || '-'} stage=${stage} code=${code} leader=${performedById || performedBy} wo=${String(workOrderIdOrWoNumber || ticketIdOrWoNumber || '-')} inst=${String(installerId || installerName || '-')} msg=${message}`,
      extra ? JSON.stringify(extra) : ''
    );
  };

  const normUserRole = String(userRole || '').trim().toLowerCase();
  try {
    if (normUserRole && normUserRole !== 'leader' && normUserRole !== 'super_admin') {
      const msg = 'Akses Ditolak: Hanya role Leader atau Superadmin yang berwenang melakukan assignment WO ke teknisi.';
      logFail('ROLE_CHECK', 'REQUIRE_LEADER_ROLE', msg);
      return {
        success: false,
        error: {
          code: 'REQUIRE_LEADER_ROLE',
          httpStatus: 403,
          message: msg,
          details: { stage: 'ROLE_CHECK', requestId }
        }
      };
    }

    if (
      (installerId !== undefined && installerId !== null && typeof installerId !== 'string') ||
      (installerName !== undefined && installerName !== null && typeof installerName !== 'string')
    ) {
      const msg = 'Format ID atau nama teknisi tujuan tidak valid.';
      logFail('VALIDATION', 'INVALID_INPUT', msg);
      return {
        success: false,
        error: { code: 'INVALID_INPUT', httpStatus: 400, message: msg, details: { stage: 'VALIDATION', requestId } }
      };
    }

    const cleanInstallerIdInput = optionalNormalizedString(installerId);
    const cleanInstallerNameInput = optionalNormalizedString(installerName);
    const effInstallerName = cleanInstallerNameInput || cleanInstallerIdInput || '';
    if (!effInstallerName) {
      const msg = 'Nama atau ID teknisi tujuan wajib diisi.';
      logFail('VALIDATION', 'INVALID_INPUT', msg);
      return {
        success: false,
        error: { code: 'INVALID_INPUT', httpStatus: 400, message: msg, details: { stage: 'VALIDATION', requestId } }
      };
    }

    const rawWoKey = workOrderIdOrWoNumber ?? ticketIdOrWoNumber;
    let cleanKey = '';
    try {
      cleanKey = normalizeString(rawWoKey, 'workOrderIdOrWoNumber');
    } catch {
      cleanKey = '';
    }
    if (!cleanKey) {
      const msg = 'ID atau nomor WO wajib diisi.';
      logFail('VALIDATION', 'INVALID_ID', msg);
      return {
        success: false,
        error: { code: 'INVALID_ID', httpStatus: 400, message: msg, details: { stage: 'VALIDATION', requestId } }
      };
    }

  if (PROTECTED_PRODUCTION_WO_IDS.has(cleanKey)) {
    const msg = 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang dimutasi.';
    logFail('PROTECTED_CHECK', 'PROTECTED_PRODUCTION_RECORD', msg);
    return {
      success: false,
      error: {
        code: 'PROTECTED_PRODUCTION_RECORD',
        httpStatus: 403,
        message: msg,
        details: { stage: 'PROTECTED_CHECK', requestId }
      }
    };
  }

  const client = getSupabaseBackendClient();
  if (!client) {
    const msg = 'Supabase client belum dikonfigurasi.';
    logFail('DB_CLIENT', 'NOT_CONFIGURED', msg);
    return {
      success: false,
      error: { code: 'NOT_CONFIGURED', httpStatus: 503, message: msg, isUnavailable: true, details: { stage: 'DB_CLIENT', requestId } }
    };
  }

  // 1. Fetch current WO from Supabase
  let targetWO: any = null;
  const supaRes = await getWorkOrderByIdFromSupabase(cleanKey);
  if (supaRes.success && supaRes.data) {
    targetWO = supaRes.data;
  } else {
    const supaByWo = await getWorkOrderByWoNumberFromSupabase(cleanKey);
    if (supaByWo.success && supaByWo.data) {
      targetWO = supaByWo.data;
    } else {
      if (supaRes.error?.isUnavailable || supaByWo.error?.isUnavailable) {
        const msg = 'Database authoritative Supabase tidak tersedia.';
        logFail('WO_LOOKUP', 'DATABASE_UNAVAILABLE', msg);
        return {
          success: false,
          error: { code: 'DATABASE_UNAVAILABLE', httpStatus: 503, message: msg, isUnavailable: true, details: { stage: 'WO_LOOKUP', requestId } }
        };
      }
      const msg = `Work Order "${cleanKey}" tidak ditemukan di database Supabase.`;
      logFail('WO_LOOKUP', 'NOT_FOUND', msg);
      return {
        success: false,
        error: { code: 'NOT_FOUND', httpStatus: 404, isNotFound: true, message: msg, details: { stage: 'WO_LOOKUP', requestId } }
      };
    }
  }

  if (PROTECTED_PRODUCTION_WO_IDS.has(targetWO.id) || PROTECTED_PRODUCTION_WO_IDS.has(targetWO.woNumber)) {
    const msg = 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang dimutasi.';
    logFail('PROTECTED_CHECK', 'PROTECTED_RECORD', msg);
    return {
      success: false,
      error: {
        code: 'PROTECTED_RECORD',
        httpStatus: 403,
        message: msg,
        details: { stage: 'PROTECTED_CHECK', workOrderId: targetWO.id, woNumber: targetWO.woNumber, requestId }
      }
    };
  }

  if (targetWO.isDeleted || targetWO.isArchived) {
    const msg = `Work Order ${targetWO.woNumber || targetWO.id} sudah dihapus atau diarsipkan sehingga tidak dapat ditugaskan.`;
    logFail('WO_STATE_CHECK', 'WO_DELETED_OR_ARCHIVED', msg);
    return {
      success: false,
      error: {
        code: 'WO_DELETED_OR_ARCHIVED',
        httpStatus: 409,
        message: msg,
        details: { stage: 'WO_STATE_CHECK', workOrderId: targetWO.id, woNumber: targetWO.woNumber, requestId }
      }
    };
  }

  if (
    targetWO.statusWOInstaller === 'Completed' ||
    targetWO.statusWOInstaller === 'Installed' ||
    targetWO.statusWOAgent === 'Done' ||
    targetWO.statusWOAgent === 'Closed' ||
    targetWO.ticketResult === 'Closed'
  ) {
    const msg = `Work Order ${targetWO.woNumber || targetWO.id} telah selesai atau ditutup sehingga tidak dapat ditugaskan.`;
    logFail('WO_STATE_CHECK', 'WO_COMPLETED_OR_CLOSED', msg);
    return {
      success: false,
      error: {
        code: 'WO_COMPLETED_OR_CLOSED',
        httpStatus: 409,
        message: msg,
        details: { stage: 'WO_STATE_CHECK', workOrderId: targetWO.id, woNumber: targetWO.woNumber, requestId }
      }
    };
  }

    const targetWoNumber = optionalNormalizedString(targetWO.woNumber);
    if (!targetWoNumber) {
      const msg = `Work Order (${targetWO.id || cleanKey}) tidak memiliki Nomor WO yang valid untuk penugasan.`;
      logFail('WO_STATE_CHECK', 'INVALID_WO_NUMBER', msg);
      return {
        success: false,
        error: {
          code: 'INVALID_WO_NUMBER',
          httpStatus: 400,
          message: msg,
          details: { stage: 'WO_STATE_CHECK', workOrderId: targetWO.id, requestId }
        }
      };
    }

    // 2. Validate Leader contractor & area scope (supports both contractorId & free-text contractor name; fails closed when empty)
    const woContrName = String(targetWO.contactorName || targetWO.contractorName || '').trim();
    const woContrId = String(targetWO.contractorId || '').trim();
    const leaderScopeLabel = formatScopeLabel(userContractor, userContractorId);
    if (userRole === 'leader') {
      const contractorOk = doesContractorScopeMatch({
        userContractorId,
        userContractorName: userContractor,
        targetContractorId: woContrId,
        targetContractorName: woContrName
      });
      if (!contractorOk) {
        const msg = `Akses Ditolak: WO ${targetWoNumber} (Mitra: ${formatScopeLabel(woContrName, woContrId)}) berada di luar cakupan mitra kontraktor Anda (${leaderScopeLabel}).`;
        logFail('WO_SCOPE_CHECK', 'SCOPE_MISMATCH', msg, { woContrId, woContrName, userContractorId, userContractor });
        return {
          success: false,
          error: {
            code: 'SCOPE_MISMATCH',
            httpStatus: 403,
            message: msg,
            details: { stage: 'WO_SCOPE_CHECK', workOrderId: targetWO.id, woNumber: targetWoNumber, requestId }
          }
        };
      }
      if (!doesAreaScopeMatch(userArea, targetWO.area)) {
        const msg = `Akses Ditolak: Work Order ${targetWoNumber} berada di area "${targetWO.area || 'Kosong'}", di luar cakupan wilayah Anda (${userArea}).`;
        logFail('WO_AREA_CHECK', 'SCOPE_MISMATCH', msg);
        return {
          success: false,
          error: {
            code: 'SCOPE_MISMATCH',
            httpStatus: 403,
            message: msg,
            details: { stage: 'WO_AREA_CHECK', workOrderId: targetWO.id, woNumber: targetWoNumber, requestId }
          }
        };
      }
    }

    // 2b. Resolve and strictly validate target Installer account from Supabase users
    let resolvedInstallerId = cleanInstallerIdInput;
    let resolvedInstallerName = effInstallerName;
  const usersRes = await getUsersFromSupabase(false);
  if (!usersRes.success || !Array.isArray(usersRes.data)) {
    const msg = 'Gagal memverifikasi akun Installer dari database Supabase.';
    logFail('INSTALLER_LOOKUP', 'DATABASE_UNAVAILABLE', msg);
    return {
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        httpStatus: 503,
        message: msg,
        isUnavailable: true,
        details: { stage: 'INSTALLER_LOOKUP', requestId }
      }
    };
  }

  const allInstallers = usersRes.data.filter(u => String(u.role || '').trim().toLowerCase() === 'installer');
  let matchedInstaller: any = null;
  if (resolvedInstallerId) {
    matchedInstaller = allInstallers.find(u => u.id === resolvedInstallerId) || null;
  } else {
    const cleanNeedle = effInstallerName.toLowerCase().replace(/\s+/g, ' ');
    const normStr = (v: unknown) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const byUsername = allInstallers.filter(u => !u.isDeleted && normStr(u.username) === cleanNeedle);
    if (byUsername.length === 1) {
      matchedInstaller = byUsername[0];
    } else {
      const activeByName = allInstallers.filter(
        u => !u.isDeleted && u.active !== false && normStr(u.name) === cleanNeedle
      );
      const scopedActiveByName = (userContractor || userContractorId)
        ? activeByName.filter(u =>
            doesContractorScopeMatch({
              userContractorId,
              userContractorName: userContractor,
              targetContractorId: u.contractorId,
              targetContractorName: u.contractor
            })
          )
        : activeByName;

      const candidateList = scopedActiveByName.length > 0 ? scopedActiveByName : activeByName;
      if (candidateList.length > 1) {
        const msg = `Nama teknisi "${effInstallerName}" ambigu (${candidateList.length} akun ditemukan). Pilih teknisi menggunakan ID akun yang spesifik.`;
        logFail('INSTALLER_LOOKUP', 'INVALID_INPUT', msg);
        return {
          success: false,
          error: {
            code: 'INVALID_INPUT',
            httpStatus: 400,
            message: msg,
            details: { stage: 'INSTALLER_LOOKUP', requestId }
          }
        };
      }
      matchedInstaller =
        candidateList[0] ||
        allInstallers.find(
          u => normStr(u.name) === cleanNeedle || normStr(u.username) === cleanNeedle
        ) ||
        null;
    }
  }

  if (!matchedInstaller) {
    const msg = `Akun teknisi "${effInstallerName}" tidak ditemukan di direktori Installer.`;
    logFail('INSTALLER_LOOKUP', 'INVALID_INPUT', msg);
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        httpStatus: 400,
        message: msg,
        details: { stage: 'INSTALLER_LOOKUP', requestId }
      }
    };
  }
  if (!matchedInstaller.active || matchedInstaller.isDeleted) {
    const msg = `Teknisi "${matchedInstaller.name}" sedang tidak aktif atau telah dihapus dari sistem.`;
    logFail('INSTALLER_STATUS_CHECK', 'INVALID_INPUT', msg);
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        httpStatus: 400,
        message: msg,
        details: { stage: 'INSTALLER_STATUS_CHECK', installerId: matchedInstaller.id, requestId }
      }
    };
  }

  if (normUserRole === 'leader' && (userContractor || userContractorId)) {
    const instContrOk = doesContractorScopeMatch({
      userContractorId,
      userContractorName: userContractor,
      targetContractorId: matchedInstaller.contractorId,
      targetContractorName: matchedInstaller.contractor
    });
    if (!instContrOk) {
      const msg = `Teknisi "${matchedInstaller.name}" (${formatScopeLabel(matchedInstaller.contractor, matchedInstaller.contractorId)}) berada di luar cakupan Contractor Anda (${leaderScopeLabel}).`;
      logFail('INSTALLER_SCOPE_CHECK', 'SCOPE_MISMATCH', msg);
      return {
        success: false,
        error: {
          code: 'SCOPE_MISMATCH',
          httpStatus: 403,
          message: msg,
          details: { stage: 'INSTALLER_SCOPE_CHECK', installerId: matchedInstaller.id, requestId }
        }
      };
    }
  }
  if (normUserRole === 'leader' && userArea && matchedInstaller.area && !isAreaMatch(matchedInstaller.area, userArea)) {
    const msg = `Teknisi "${matchedInstaller.name}" (${matchedInstaller.area}) berada di luar cakupan Area Anda (${userArea}).`;
    logFail('INSTALLER_AREA_CHECK', 'SCOPE_MISMATCH', msg);
    return {
      success: false,
      error: {
        code: 'SCOPE_MISMATCH',
        httpStatus: 403,
        message: msg,
        details: { stage: 'INSTALLER_AREA_CHECK', installerId: matchedInstaller.id, requestId }
      }
    };
  }

  const validatedInstId = optionalNormalizedString(matchedInstaller.id);
  const validatedInstName = optionalNormalizedString(matchedInstaller.name) || optionalNormalizedString(matchedInstaller.username);
  if (!validatedInstId || !validatedInstName) {
    const msg = 'Data akun teknisi di database tidak lengkap (ID atau nama teknisi kosong).';
    logFail('INSTALLER_VALIDATION', 'INVALID_INPUT', msg);
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        httpStatus: 400,
        message: msg,
        details: { stage: 'INSTALLER_VALIDATION', requestId }
      }
    };
  }
  resolvedInstallerId = validatedInstId;
  resolvedInstallerName = validatedInstName;

  // 2c. Re-check per-request idempotency cache (including by resolved WO id) and strict Unassigned-only guard
  const resolvedIdemHit = readAssignIdempotencyCache(idempotencyKey, targetWO.id);
  if (resolvedIdemHit) {
    return resolvedIdemHit;
  }

  const existingInstNameRaw = String(targetWO.installerName || '').trim();
  const hasExistingInstName = Boolean(
    existingInstNameRaw &&
    existingInstNameRaw.toLowerCase() !== 'unassigned' &&
    existingInstNameRaw !== '-'
  );
  const existingInstallerId = String(targetWO.installerId || targetWO.installerUid || targetWO.assignedToUid || '').trim();
  const existingInstallerName = existingInstNameRaw.toLowerCase();
  const existingStatusNorm = String(targetWO.statusWOInstaller || '').trim().toLowerCase();
  const isAlreadyAssigned =
    hasExistingInstName ||
    Boolean(existingInstallerId) ||
    (Boolean(existingStatusNorm) && existingStatusNorm !== 'unassigned');

  if (requireUnassigned && isAlreadyAssigned) {
    const currentOwner = hasExistingInstName
      ? existingInstNameRaw
      : existingInstallerId || targetWO.statusWOInstaller || 'teknisi lain';
    const msg = `Work Order ${targetWO.woNumber || targetWO.id} sudah ditugaskan kepada ${currentOwner}. Gunakan fitur Reassign WO untuk mengalihkan teknisi.`;
    logFail('WO_ASSIGNED_GUARD', 'WO_ALREADY_ASSIGNED', msg, {
      workOrderId: targetWO.id,
      woNumber: targetWO.woNumber,
      existingInstallerId,
      existingInstallerName: existingInstNameRaw,
      statusWOInstaller: targetWO.statusWOInstaller
    });
    return {
      success: false,
      error: {
        code: 'WO_ALREADY_ASSIGNED',
        httpStatus: 409,
        message: msg,
        details: {
          stage: 'WO_ASSIGNED_GUARD',
          workOrderId: targetWO.id,
          woNumber: targetWO.woNumber,
          currentInstallerName: existingInstNameRaw || null,
          currentInstallerId: existingInstallerId || null,
          requestId
        }
      }
    };
  }

  const requestedSlot = String(slotTime || '').trim();
  const existingSlot = String(targetWO.slotTime || '').trim();
  const hasNewRemarks = Boolean(remarks && String(remarks).trim());
  if (
    resolvedInstallerId &&
    existingInstallerId === resolvedInstallerId &&
    existingInstallerName === resolvedInstallerName.trim().toLowerCase() &&
    (!requestedSlot || requestedSlot === existingSlot) &&
    !hasNewRemarks &&
    existingStatusNorm !== 'unassigned'
  ) {
    return {
      success: true,
      data: {
        workOrder: targetWO,
        history: null,
        idempotent: true
      }
    };
  }

  // 2d. Check Installer APPROVED Leave / Off-Day Schedule Conflict on target WO date (Asia/Jakarta WIB)
  const targetDateWIB = toDateOnlyString(targetWO.appointmentDate) || getJakartaDateWib();
  let leaveOverrideApplied: { leaveScheduleId: string; leaveOverrideReason: string; leaveType: string; scheduleDate: string } | null = null;
  const leaveCheck = await getUserActiveLeaveForDate(
    { isSupabaseMode: true, isLocalJsonModeAllowed: false },
    resolvedInstallerId,
    targetDateWIB,
    'installer'
  );
  if (leaveCheck.schemaMissing) {
    console.warn('[WO_ASSIGN][Fail-Open] Tabel Migrasi 026 (staff_work_schedules) belum tersedia; pengecekan blokir cuti/libur dilewati dan assign WO tetap diproses.', {
      requestId,
      installerId: resolvedInstallerId,
      targetDateWIB
    });
  }
  if (!leaveCheck.schemaMissing && leaveCheck.schedule) {
    const activeSched = leaveCheck.schedule;
    if (options.leaveOverride) {
      if (normUserRole !== 'super_admin') {
        const msg = 'Hanya Superadmin yang berwenang melakukan override terhadap jadwal libur/cuti/izin teknisi.';
        logFail('LEAVE_OVERRIDE_AUTH', 'FORBIDDEN_LEAVE_OVERRIDE', msg);
        return {
          success: false,
          error: {
            code: 'FORBIDDEN_LEAVE_OVERRIDE',
            httpStatus: 403,
            message: msg,
            details: { stage: 'LEAVE_CONFLICT_CHECK', installerId: resolvedInstallerId, scheduleId: activeSched.id, requestId }
          }
        };
      }
      const adminPol = await getLeaveRolePolicyForRole({ isSupabaseMode: true, isLocalJsonModeAllowed: false }, 'super_admin');
      if (!adminPol.success && adminPol.code === 'SCHEMA_NOT_INITIALIZED') {
        // policy check falls back to default super_admin permission
      } else if (adminPol.data && !adminPol.data.canOverrideWoLeaveBlock) {
        return {
          success: false,
          error: {
            code: 'FORBIDDEN_LEAVE_OVERRIDE',
            httpStatus: 403,
            message: 'Kebijakan role Superadmin untuk override blokir WO saat ini dinonaktifkan.',
            details: { stage: 'LEAVE_CONFLICT_CHECK', requestId }
          }
        };
      }
      const cleanOverrideReason = String(options.leaveOverrideReason || '').trim();
      if (cleanOverrideReason.length < 5) {
        return {
          success: false,
          error: {
            code: 'INVALID_OVERRIDE_REASON',
            httpStatus: 400,
            message: 'Alasan override blokir libur/cuti teknisi wajib diisi minimal 5 karakter.',
            details: { stage: 'LEAVE_CONFLICT_CHECK', requestId }
          }
        };
      }
      leaveOverrideApplied = {
        leaveScheduleId: activeSched.id,
        leaveOverrideReason: cleanOverrideReason,
        leaveType: activeSched.leaveType,
        scheduleDate: targetDateWIB
      };
    } else {
      const msg = `Teknisi ${resolvedInstallerName} sedang ${activeSched.leaveType} pada tanggal ${targetDateWIB} dan tidak dapat ditugaskan.`;
      logFail('LEAVE_CONFLICT_CHECK', 'INSTALLER_ON_LEAVE', msg, { leaveType: activeSched.leaveType, scheduleDate: targetDateWIB });
      return {
        success: false,
        error: {
          code: 'INSTALLER_ON_LEAVE',
          httpStatus: 409,
          message: msg,
          details: {
            code: 'INSTALLER_ON_LEAVE',
            stage: 'LEAVE_CONFLICT_CHECK',
            installerId: resolvedInstallerId,
            installerName: resolvedInstallerName,
            leaveType: activeSched.leaveType,
            scheduleDate: targetDateWIB,
            scheduleId: activeSched.id,
            workOrderId: targetWO.id,
            woNumber: targetWO.woNumber,
            canOverride: normUserRole === 'super_admin',
            requestId
          }
        }
      };
    }
  }

  // 3. Snapshot original state for rollback compensation
  const originalState: Record<string, any> = {
    installerName: targetWO.installerName || null,
    installerId: targetWO.installerId || null,
    installerUid: targetWO.installerUid || null,
    assignedTo: targetWO.assignedTo || null,
    assignedToUid: targetWO.assignedToUid || null,
    slotTime: targetWO.slotTime || null,
    statusWOInstaller: targetWO.statusWOInstaller || 'Unassigned',
    remarksWOInstaller: targetWO.remarksWOInstaller || null,
    updatedAt: targetWO.updatedAt || null,
    updatedBy: targetWO.updatedBy || null,
    assignedAt: targetWO.assignedAt || null,
    assignedBy: targetWO.assignedBy || null
  };

  const now = new Date().toISOString();
  const nextStatus =
    targetWO.statusWOInstaller &&
    targetWO.statusWOInstaller !== 'Unassigned' &&
    targetWO.checkInAt
      ? targetWO.statusWOInstaller
      : 'Assigned';

  const woUpdates: Record<string, any> = {
    installerName: resolvedInstallerName,
    installerEmail: matchedInstaller.email || matchedInstaller.altEmail || null,
    installerContact: matchedInstaller.phone || targetWO.installerContact || null,
    ...(resolvedInstallerId ? {
      installerId: resolvedInstallerId,
      installerUid: resolvedInstallerId,
      assignedTo: resolvedInstallerName,
      assignedToUid: resolvedInstallerId
    } : {}),
    slotTime: slotTime || targetWO.slotTime,
    statusWOInstaller: nextStatus,
    remarksWOInstaller: remarks ? (targetWO.remarksWOInstaller ? `${targetWO.remarksWOInstaller}; ${remarks}` : remarks) : targetWO.remarksWOInstaller,
    assignedAt: now,
    assignedBy: performedBy,
    updatedAt: now,
    updatedBy: performedBy
  };

  // 4. Update Work Order in Supabase
  const updateRes = await updateWorkOrderInSupabase(targetWO.id, woUpdates);
  if (!updateRes.success) {
    const errObj = updateRes.error || { code: 'WO_UPDATE_FAILED', message: 'Gagal memperbarui data penugasan Work Order di Supabase.' };
    logFail('WO_UPDATE', errObj.code, errObj.message, { workOrderId: targetWO.id, woNumber: targetWO.woNumber });
    return {
      success: false,
      error: {
        ...errObj,
        details: {
          ...(typeof errObj.details === 'object' && errObj.details ? errObj.details : { rawDetails: errObj.details }),
          stage: 'WO_UPDATE',
          workOrderId: targetWO.id,
          woNumber: targetWO.woNumber,
          requestId
        }
      }
    };
  }

  // 5. Insert Assignment History
  const historyEntry = {
    workOrderId: targetWO.id,
    woNumber: targetWO.woNumber,
    contractorId: woContrId || matchedInstaller.contractorId || userContractorId || null,
    contractorName: woContrName || userContractor || matchedInstaller.contractor || 'MoraJaws Partner',
    leaderName: performedBy,
    leaderId: performedById || null,
    previousInstallerName: targetWO.installerName || null,
    installerName: resolvedInstallerName,
    installerContact: matchedInstaller.phone || null,
    slotTime: slotTime || targetWO.slotTime,
    appointmentDate: targetWO.appointmentDate,
    sourceAction: 'initial_assignment',
    previousStatus: targetWO.statusWOInstaller || 'Unassigned',
    newStatus: nextStatus,
    reason: reason || (leaveOverrideApplied ? `Override (${leaveOverrideApplied.leaveType}): ${leaveOverrideApplied.leaveOverrideReason}` : 'Penugasan awal oleh Leader'),
    notes: remarks || null,
    performedById: performedById || null,
    performedBy,
    performedByRole,
    leaveOverride: Boolean(leaveOverrideApplied),
    leaveOverrideReason: leaveOverrideApplied?.leaveOverrideReason || null,
    leaveScheduleId: leaveOverrideApplied?.leaveScheduleId || null,
    payload: {
      installerId: resolvedInstallerId || null,
      installerUsername: matchedInstaller.username || null,
      previousInstallerId: targetWO.installerId || targetWO.installerUid || null,
      ...(leaveOverrideApplied ? { leaveOverride: leaveOverrideApplied } : {})
    }
  };

  const histRes = await insertAssignmentHistoryToSupabase(historyEntry);
  if (!histRes.success) {
    const rollbackRes = await updateWorkOrderInSupabase(targetWO.id, originalState);
    if (!rollbackRes.success) {
      console.error(`[CRITICAL PARTIAL FAILURE] req=${requestId || '-'} WO ${targetWO.id} (${targetWO.woNumber}) assignment update succeeded, but assignment history failed AND compensating rollback failed! Rollback error: ${rollbackRes.error?.message}`);
      return {
        success: false,
        error: {
          code: 'ASSIGNMENT_PARTIAL_FAILURE_INCONSISTENT',
          httpStatus: 500,
          message: `Gagal menyimpan riwayat penugasan ke database Supabase dan pembatalan (rollback) juga gagal. Work Order ${targetWO.woNumber} berada dalam status inkonsisten (partial failure) dan memerlukan investigasi administrator.`,
          details: {
            stage: 'ROLLBACK',
            requestId,
            historyError: histRes.error,
            rollbackSucceeded: false,
            rollbackError: rollbackRes.error,
            partialFailure: true,
            workOrderId: targetWO.id,
            woNumber: targetWO.woNumber
          },
          isUnavailable: histRes.error?.isUnavailable || rollbackRes.error?.isUnavailable
        }
      };
    }

    console.warn(`[Compensating Rollback] req=${requestId || '-'} WO update reverted for ${targetWO.id} due to history insert failure: ${histRes.error?.message}. Rollback succeeded.`);
    return {
      success: false,
      error: {
        code: 'ASSIGNMENT_HISTORY_FAILED',
        httpStatus: histRes.error?.isUnavailable ? 503 : 500,
        message: `Gagal menyimpan riwayat penugasan (${histRes.error?.message || 'error database'}). Perubahan Work Order telah dibatalkan secara kompensatoris.`,
        details: {
          stage: 'HISTORY_INSERT',
          requestId,
          historyError: histRes.error,
          rollbackSucceeded: true,
          partialFailure: false,
          workOrderId: targetWO.id,
          woNumber: targetWO.woNumber
        },
        isUnavailable: histRes.error?.isUnavailable
      }
    };
  }

  const successResult: SupabaseOpResult<ConsistentAssignmentResult> = {
    success: true,
    data: {
      workOrder: updateRes.data,
      history: histRes.data
    }
  };
  writeAssignIdempotencyCache(
    idempotencyKey,
    [cleanKey, String(targetWO.id || ''), String(targetWO.woNumber || '')],
    successResult
  );
  return successResult;
  } catch (err: any) {
    console.error(`[WO_ASSIGN_FATAL] req=${requestId || '-'} unexpected error:`, err?.stack || err);
    return {
      success: false,
      error: {
        code: 'INTERNAL_ASSIGN_ERROR',
        httpStatus: 500,
        message: 'Terjadi kesalahan internal saat memproses penugasan Work Order.',
        details: { stage: 'UNEXPECTED_ERROR', requestId }
      }
    };
  }
}

/**
 * Hardened atomic-like reassignment with compensating rollback.
 * Strictly enforces Leader-only reassignment, Contractor + Area scope, minimum reason length,
 * active target installer, and preserves all progress/chat/report/session history.
 */
export async function reassignTicketInSupabase(
  options: ReassignTicketOptions
): Promise<SupabaseOpResult<ConsistentAssignmentResult>> {
  const {
    workOrderIdOrWoNumber,
    previousInstallerName,
    newInstallerName,
    newInstallerId,
    installerId,
    reason,
    contractorName,
    performedBy,
    performedByRole,
    performedById,
    userContractor,
    userContractorId,
    userArea,
    userRole,
    requestId
  } = options;

  const normUserRole = String(userRole || '').trim().toLowerCase();
  try {
  if (normUserRole && normUserRole !== 'leader' && normUserRole !== 'super_admin') {
    return {
      success: false,
      error: {
        code: 'REQUIRE_LEADER_ROLE',
        httpStatus: 403,
        message: 'Akses Ditolak: Hanya role Leader atau Superadmin yang berwenang melakukan reassign teknisi.',
        details: { stage: 'ROLE_CHECK', requestId }
      }
    };
  }

  if (
    (newInstallerId !== undefined && newInstallerId !== null && typeof newInstallerId !== 'string') ||
    (installerId !== undefined && installerId !== null && typeof installerId !== 'string') ||
    (newInstallerName !== undefined && newInstallerName !== null && typeof newInstallerName !== 'string') ||
    (options.installerName !== undefined && options.installerName !== null && typeof options.installerName !== 'string')
  ) {
    return { success: false, error: { code: 'INVALID_INPUT', httpStatus: 400, message: 'Format ID atau nama teknisi tujuan tidak valid.', details: { stage: 'VALIDATION', requestId } } };
  }

  const effNewInstaller =
    optionalNormalizedString(newInstallerName) ||
    optionalNormalizedString(options.installerName) ||
    optionalNormalizedString(newInstallerId) ||
    optionalNormalizedString(installerId) ||
    '';
  if (!effNewInstaller) {
    return { success: false, error: { code: 'INVALID_INPUT', httpStatus: 400, message: 'Teknisi baru tujuan wajib dipilih.', details: { stage: 'VALIDATION', requestId } } };
  }

  if (!reason || typeof reason !== 'string' || reason.trim().length < 5) {
    return { success: false, error: { code: 'INVALID_REASON', httpStatus: 400, message: 'Alasan reassign wajib diisi minimal 5 karakter untuk keperluan audit.', details: { stage: 'VALIDATION', requestId } } };
  }

  const cleanKey = optionalNormalizedString(workOrderIdOrWoNumber ?? options.ticketIdOrWoNumber) || '';
  if (!cleanKey) {
    return { success: false, error: { code: 'INVALID_ID', httpStatus: 400, message: 'WO Number atau ID Tiket wajib disertakan.', details: { stage: 'VALIDATION', requestId } } };
  }

  if (PROTECTED_PRODUCTION_WO_IDS.has(cleanKey)) {
    return {
      success: false,
      error: {
        code: 'PROTECTED_PRODUCTION_RECORD',
        httpStatus: 403,
        message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang dimutasi.',
        details: { stage: 'PROTECTED_CHECK', requestId }
      }
    };
  }

  const client = getSupabaseBackendClient();
  if (!client) {
    return { success: false, error: { code: 'NOT_CONFIGURED', httpStatus: 503, message: 'Supabase client belum dikonfigurasi.', isUnavailable: true, details: { stage: 'DB_CLIENT', requestId } } };
  }

  // 1. Fetch current WO from Supabase (or use preloaded authoritative ticket in bulk mode)
  let targetTicket: any = options.preloadedTicket || null;
  if (!targetTicket) {
    const supaGet = await getWorkOrderByIdFromSupabase(cleanKey);
    if (supaGet.success && supaGet.data) {
      targetTicket = supaGet.data;
    } else {
      const supaByWo = await getWorkOrderByWoNumberFromSupabase(cleanKey);
      if (supaByWo.success && supaByWo.data) {
        targetTicket = supaByWo.data;
      } else {
        if (supaGet.error?.isUnavailable || supaByWo.error?.isUnavailable) {
          return { success: false, error: { code: 'DATABASE_UNAVAILABLE', httpStatus: 503, message: 'Database authoritative Supabase tidak tersedia.', isUnavailable: true, details: { stage: 'WO_LOOKUP', requestId } } };
        }
        return { success: false, error: { code: 'NOT_FOUND', httpStatus: 404, isNotFound: true, message: `Work Order "${cleanKey}" tidak ditemukan di database Supabase.`, details: { stage: 'WO_LOOKUP', requestId } } };
      }
    }
  }

  if (PROTECTED_PRODUCTION_WO_IDS.has(targetTicket.id) || PROTECTED_PRODUCTION_WO_IDS.has(targetTicket.woNumber)) {
    return {
      success: false,
      error: {
        code: 'PROTECTED_RECORD',
        httpStatus: 403,
        message: 'Tiga WO produksi yang telah di-soft-delete dilindungi secara mutlak dan dilarang dimutasi.',
        details: { stage: 'PROTECTED_CHECK', requestId }
      }
    };
  }

  if (targetTicket.isDeleted || targetTicket.isArchived) {
    return {
      success: false,
      error: {
        code: 'WO_DELETED_OR_ARCHIVED',
        httpStatus: 409,
        message: `Work Order ${targetTicket.woNumber || targetTicket.id} sudah dihapus atau diarsipkan sehingga tidak dapat direassign.`,
        details: { stage: 'WO_STATE_CHECK', requestId }
      }
    };
  }

  if (
    targetTicket.statusWOInstaller === 'Completed' ||
    targetTicket.statusWOInstaller === 'Installed' ||
    targetTicket.statusWOAgent === 'Done' ||
    targetTicket.statusWOAgent === 'Closed' ||
    targetTicket.ticketResult === 'Closed'
  ) {
    return {
      success: false,
      error: {
        code: 'WO_COMPLETED_OR_CLOSED',
        httpStatus: 409,
        message: `Work Order ${targetTicket.woNumber || targetTicket.id} sudah selesai atau ditutup sehingga tidak dapat direassign.`,
        details: { stage: 'WO_STATE_CHECK', requestId }
      }
    };
  }

  // 2. Validate contractor & area scope for Leader (supports both contractorId & free-text contractor name; fails closed when empty)
  const woContrName = String(targetTicket.contactorName || targetTicket.contractorName || contractorName || '').trim();
  const woContrId = String(targetTicket.contractorId || '').trim();
  const leaderScopeLabel = formatScopeLabel(userContractor, userContractorId);
  if (userRole === 'leader') {
    const contractorOk = doesContractorScopeMatch({
      userContractorId,
      userContractorName: userContractor,
      targetContractorId: woContrId,
      targetContractorName: woContrName
    });
    if (!contractorOk) {
      return {
        success: false,
        error: {
          code: 'SCOPE_MISMATCH',
          httpStatus: 403,
          message: `Akses Ditolak: Anda hanya dapat mereassign Work Order dalam cakupan mitra kontraktor Anda (${leaderScopeLabel}).`,
          details: { stage: 'WO_SCOPE_CHECK', requestId }
        }
      };
    }
    if (!doesAreaScopeMatch(userArea, targetTicket.area)) {
      return {
        success: false,
        error: {
          code: 'SCOPE_MISMATCH',
          httpStatus: 403,
          message: `Akses Ditolak: Work Order ${targetTicket.woNumber} berada di area "${targetTicket.area || 'Kosong'}", di luar cakupan wilayah Anda (${userArea}).`,
          details: { stage: 'WO_AREA_CHECK', requestId }
        }
      };
    }
  }

  // 2b. Strictly validate target Installer account (active, non-deleted, unambiguous, within scope)
  let resolvedNewInstallerId = (newInstallerId || installerId || '').trim() || undefined;
  let resolvedNewInstallerName = effNewInstaller;
  const usersRes = Array.isArray(options.preloadedUsers)
    ? { success: true, data: options.preloadedUsers }
    : await getUsersFromSupabase(false);
  if (!usersRes.success || !Array.isArray(usersRes.data)) {
    return {
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        httpStatus: 503,
        message: 'Gagal memverifikasi akun Installer tujuan dari database Supabase.',
        isUnavailable: true,
        details: { stage: 'INSTALLER_LOOKUP', requestId }
      }
    };
  }

  const allInstallers = usersRes.data.filter(u => String(u.role || '').trim().toLowerCase() === 'installer');
  let matchedInstaller: any = null;
  if (resolvedNewInstallerId) {
    matchedInstaller = allInstallers.find(u => u.id === resolvedNewInstallerId) || null;
  } else {
    const cleanNeedle = effNewInstaller.toLowerCase().replace(/\s+/g, ' ');
    const normStr = (v: unknown) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const byUsername = allInstallers.filter(u => !u.isDeleted && normStr(u.username) === cleanNeedle);
    if (byUsername.length === 1) {
      matchedInstaller = byUsername[0];
    } else {
      const activeByName = allInstallers.filter(
        u => !u.isDeleted && u.active !== false && normStr(u.name) === cleanNeedle
      );
      const scopedActiveByName = (userContractor || userContractorId)
        ? activeByName.filter(u =>
            doesContractorScopeMatch({
              userContractorId,
              userContractorName: userContractor,
              targetContractorId: u.contractorId,
              targetContractorName: u.contractor
            })
          )
        : activeByName;
      const candidateList = scopedActiveByName.length > 0 ? scopedActiveByName : activeByName;
      if (candidateList.length > 1) {
        return {
          success: false,
          error: {
            code: 'INVALID_INPUT',
            httpStatus: 400,
            message: `Nama teknisi "${effNewInstaller}" ambigu (${candidateList.length} akun ditemukan). Pilih teknisi menggunakan ID akun yang spesifik.`,
            details: { stage: 'INSTALLER_LOOKUP', requestId }
          }
        };
      }
      matchedInstaller =
        candidateList[0] ||
        allInstallers.find(
          u => normStr(u.name) === cleanNeedle || normStr(u.username) === cleanNeedle
        ) ||
        null;
    }
  }

  if (!matchedInstaller) {
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        httpStatus: 400,
        message: `Akun teknisi "${effNewInstaller}" tidak ditemukan di direktori Installer.`,
        details: { stage: 'INSTALLER_LOOKUP', requestId }
      }
    };
  }
  if (!matchedInstaller.active || matchedInstaller.isDeleted || matchedInstaller.isArchived) {
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        httpStatus: 400,
        message: `Teknisi "${matchedInstaller.name}" sedang tidak aktif atau telah dihapus dari sistem.`,
        details: { stage: 'INSTALLER_STATUS_CHECK', requestId }
      }
    };
  }
  if (normUserRole === 'leader' && (userContractor || userContractorId)) {
    const instContrOk = doesContractorScopeMatch({
      userContractorId,
      userContractorName: userContractor,
      targetContractorId: matchedInstaller.contractorId,
      targetContractorName: matchedInstaller.contractor
    });
    if (!instContrOk) {
      return {
        success: false,
        error: {
          code: 'SCOPE_MISMATCH',
          httpStatus: 403,
          message: `Teknisi "${matchedInstaller.name}" berada di luar cakupan Contractor Anda (${leaderScopeLabel}).`,
          details: { stage: 'INSTALLER_SCOPE_CHECK', requestId }
        }
      };
    }
  }
  if (normUserRole === 'leader' && userArea && matchedInstaller.area && !isAreaMatch(matchedInstaller.area, userArea)) {
    return {
      success: false,
      error: {
        code: 'SCOPE_MISMATCH',
        httpStatus: 403,
        message: `Teknisi "${matchedInstaller.name}" (${matchedInstaller.area}) berada di luar cakupan Area Anda (${userArea}).`,
        details: { stage: 'INSTALLER_AREA_CHECK', requestId }
      }
    };
  }
  resolvedNewInstallerId = matchedInstaller.id;
  resolvedNewInstallerName = matchedInstaller.name;

  // 2c. Check Installer APPROVED Leave / Off-Day Schedule Conflict on target WO date (Asia/Jakarta WIB)
  const targetDateWIB = toDateOnlyString(targetTicket.appointmentDate) || getJakartaDateWib();
  let leaveOverrideApplied: { leaveScheduleId: string; leaveOverrideReason: string; leaveType: string; scheduleDate: string } | null = null;
  const leaveCheck = await getUserActiveLeaveForDate(
    { isSupabaseMode: true, isLocalJsonModeAllowed: false },
    resolvedNewInstallerId,
    targetDateWIB,
    'installer'
  );
  if (leaveCheck.schemaMissing) {
    console.warn('[WO_REASSIGN][Fail-Open] Tabel Migrasi 026 (staff_work_schedules) belum tersedia; pengecekan blokir cuti/libur dilewati dan reassign WO tetap diproses.', {
      requestId,
      installerId: resolvedNewInstallerId,
      targetDateWIB
    });
  }
  if (!leaveCheck.schemaMissing && leaveCheck.schedule) {
    const activeSched = leaveCheck.schedule;
    if (options.leaveOverride) {
      if (normUserRole !== 'super_admin') {
        return {
          success: false,
          error: {
            code: 'FORBIDDEN_LEAVE_OVERRIDE',
            httpStatus: 403,
            message: 'Hanya Superadmin yang berwenang melakukan override terhadap jadwal libur/cuti/izin teknisi.',
            details: { stage: 'LEAVE_CONFLICT_CHECK', installerId: resolvedNewInstallerId, scheduleId: activeSched.id, requestId }
          }
        };
      }
      const adminPol = await getLeaveRolePolicyForRole({ isSupabaseMode: true, isLocalJsonModeAllowed: false }, 'super_admin');
      if (adminPol.success && adminPol.data && !adminPol.data.canOverrideWoLeaveBlock) {
        return {
          success: false,
          error: {
            code: 'FORBIDDEN_LEAVE_OVERRIDE',
            httpStatus: 403,
            message: 'Kebijakan role Superadmin untuk override blokir WO saat ini dinonaktifkan.',
            details: { stage: 'LEAVE_CONFLICT_CHECK', requestId }
          }
        };
      }
      const cleanOverrideReason = String(options.leaveOverrideReason || '').trim();
      if (cleanOverrideReason.length < 5) {
        return {
          success: false,
          error: {
            code: 'INVALID_OVERRIDE_REASON',
            httpStatus: 400,
            message: 'Alasan override blokir libur/cuti teknisi wajib diisi minimal 5 karakter.',
            details: { stage: 'LEAVE_CONFLICT_CHECK', requestId }
          }
        };
      }
      leaveOverrideApplied = {
        leaveScheduleId: activeSched.id,
        leaveOverrideReason: cleanOverrideReason,
        leaveType: activeSched.leaveType,
        scheduleDate: targetDateWIB
      };
    } else {
      return {
        success: false,
        error: {
          code: 'INSTALLER_ON_LEAVE',
          httpStatus: 409,
          message: `Teknisi ${resolvedNewInstallerName} sedang ${activeSched.leaveType} pada tanggal ${targetDateWIB} dan tidak dapat ditugaskan.`,
          details: {
            code: 'INSTALLER_ON_LEAVE',
            stage: 'LEAVE_CONFLICT_CHECK',
            installerId: resolvedNewInstallerId,
            installerName: resolvedNewInstallerName,
            leaveType: activeSched.leaveType,
            scheduleDate: targetDateWIB,
            scheduleId: activeSched.id,
            workOrderId: targetTicket.id,
            woNumber: targetTicket.woNumber,
            canOverride: normUserRole === 'super_admin',
            requestId
          }
        }
      };
    }
  }

  // 3. Snapshot original state for rollback compensation
  const originalState: Record<string, any> = {
    installerName: targetTicket.installerName || null,
    installerId: targetTicket.installerId || null,
    installerUid: targetTicket.installerUid || null,
    assignedTo: targetTicket.assignedTo || null,
    assignedToUid: targetTicket.assignedToUid || null,
    statusWOInstaller: targetTicket.statusWOInstaller || 'Unassigned',
    slotTime: targetTicket.slotTime || null,
    remarksWOInstaller: targetTicket.remarksWOInstaller || null,
    reassignedAt: targetTicket.reassignedAt || null,
    reassignedBy: targetTicket.reassignedBy || null,
    reassignmentReason: targetTicket.reassignmentReason || null,
    updatedAt: targetTicket.updatedAt || null,
    updatedBy: targetTicket.updatedBy || null
  };

  const now = new Date().toISOString();
  const preservedStatus =
    targetTicket.checkInAt && targetTicket.statusWOInstaller && targetTicket.statusWOInstaller !== 'Unassigned'
      ? targetTicket.statusWOInstaller
      : 'Assigned';

  const woUpdates: Record<string, any> = {
    installerName: resolvedNewInstallerName,
    installerEmail: matchedInstaller.email || matchedInstaller.altEmail || null,
    installerContact: matchedInstaller.phone || targetTicket.installerContact || null,
    ...(resolvedNewInstallerId ? {
      installerId: resolvedNewInstallerId,
      installerUid: resolvedNewInstallerId,
      assignedTo: resolvedNewInstallerName,
      assignedToUid: resolvedNewInstallerId
    } : {}),
    statusWOInstaller: preservedStatus,
    reassignedAt: now,
    reassignedBy: performedBy,
    reassignmentReason: reason.trim(),
    updatedAt: now,
    updatedBy: performedBy
  };

  // 4. Update Work Order in Supabase (reusing preloadedTicket when supplied)
  const updateRes = await updateWorkOrderInSupabase(targetTicket.id, woUpdates, {
    preloadedExistingTicket: options.preloadedTicket ? targetTicket : undefined
  });
  if (!updateRes.success) {
    return {
      success: false,
      error: updateRes.error || { code: 'WO_UPDATE_FAILED', message: 'Gagal memperbarui Work Order di Supabase saat reassign.' }
    };
  }

  // 5. Insert Assignment History
  const historyEntry = {
    workOrderId: targetTicket.id,
    woNumber: targetTicket.woNumber,
    contractorId: woContrId || matchedInstaller.contractorId || userContractorId || null,
    contractorName: woContrName || userContractor || contractorName || 'Mitra Lapangan',
    leaderName: performedBy,
    leaderId: performedById || null,
    previousInstallerName: previousInstallerName?.trim() || targetTicket.installerName || 'Teknisi Sebelumnya',
    installerName: resolvedNewInstallerName,
    installerContact: matchedInstaller.phone || null,
    slotTime: targetTicket.slotTime,
    appointmentDate: targetTicket.appointmentDate,
    sourceAction: 'reassign',
    previousStatus: targetTicket.statusWOInstaller || 'Assigned',
    newStatus: preservedStatus,
    reason: reason.trim(),
    notes: reason.trim(),
    performedById: performedById || null,
    performedBy,
    performedByRole,
    leaveOverride: Boolean(leaveOverrideApplied),
    leaveOverrideReason: leaveOverrideApplied?.leaveOverrideReason || null,
    leaveScheduleId: leaveOverrideApplied?.leaveScheduleId || null,
    payload: {
      newInstallerId: resolvedNewInstallerId || null,
      newInstallerUsername: matchedInstaller.username || null,
      previousInstallerId: targetTicket.installerId || targetTicket.installerUid || null,
      ...(leaveOverrideApplied ? { leaveOverride: leaveOverrideApplied } : {})
    }
  };

  const histRes = await insertAssignmentHistoryToSupabase(historyEntry);
  if (!histRes.success) {
    const rollbackRes = await updateWorkOrderInSupabase(targetTicket.id, originalState);
    if (!rollbackRes.success) {
      console.error(`[CRITICAL PARTIAL FAILURE] req=${requestId || '-'} WO ${targetTicket.id} (${targetTicket.woNumber}) reassign update succeeded, but assignment history failed AND compensating rollback failed! Rollback error: ${rollbackRes.error?.message}`);
      return {
        success: false,
        error: {
          code: 'REASSIGN_PARTIAL_FAILURE_INCONSISTENT',
          httpStatus: 500,
          message: `Gagal menyimpan riwayat penugasan ke database Supabase dan pembatalan (rollback) juga gagal. Work Order ${targetTicket.woNumber} berada dalam status inkonsisten (partial failure) dan memerlukan rekonsiliasi manual.`,
          details: {
            stage: 'ROLLBACK',
            requestId,
            historyError: histRes.error,
            rollbackSucceeded: false,
            rollbackError: rollbackRes.error,
            partialFailure: true,
            workOrderId: targetTicket.id,
            woNumber: targetTicket.woNumber
          },
          isUnavailable: histRes.error?.isUnavailable || rollbackRes.error?.isUnavailable
        }
      };
    }

    console.warn(`[Compensating Rollback] req=${requestId || '-'} Reassign update reverted for ${targetTicket.id} due to history failure: ${histRes.error?.message}. Rollback succeeded.`);
    return {
      success: false,
      error: {
        code: 'REASSIGN_HISTORY_FAILED',
        httpStatus: histRes.error?.isUnavailable ? 503 : 500,
        message: 'Gagal menyimpan riwayat penugasan ke database authoritative Supabase. Perubahan Work Order telah berhasil dibatalkan secara kompensatoris.',
        details: {
          stage: 'HISTORY_INSERT',
          requestId,
          historyError: histRes.error,
          rollbackSucceeded: true,
          partialFailure: false,
          workOrderId: targetTicket.id,
          woNumber: targetTicket.woNumber
        },
        isUnavailable: histRes.error?.isUnavailable
      }
    };
  }

  return {
    success: true,
    data: {
      workOrder: updateRes.data,
      history: histRes.data
    }
  };
  } catch (err: any) {
    console.error(`[WO_REASSIGN_FATAL] req=${requestId || '-'} unexpected error:`, err?.stack || err);
    return {
      success: false,
      error: {
        code: 'INTERNAL_REASSIGN_ERROR',
        httpStatus: 500,
        message: 'Terjadi kesalahan internal saat memproses reassign Work Order.',
        details: { stage: 'UNEXPECTED_ERROR', requestId }
      }
    };
  }
}

// ------------------------------------------------------------------------------
// DATA ACCESS LAYER: VERSIONED GLOBAL CONFIG, VERSION HISTORY & DYNAMIC RBAC
// ------------------------------------------------------------------------------

export interface VersionedSaveOptions {
  expectedVersion?: number | null;
  forceOverwrite?: boolean;
  description?: string;
  actorId?: string;
  actorName?: string;
  actorRole?: string;
  action?: 'CREATE' | 'UPDATE' | 'ROLLBACK' | 'RESET';
  module?: string;
  notes?: string;
}

export interface GlobalConfigVersionRecord {
  id: string;
  config_key: string;
  version: number;
  previous_value: any;
  new_value: any;
  changed_by_id?: string | null;
  changed_by_name?: string | null;
  changed_by_role?: string | null;
  action: string;
  module: string;
  tx_status: string;
  notes?: string | null;
  created_at: string;
}

function unwrapSettingJsonValue(raw: any): any {
  if (raw && typeof raw === 'object' && 'value' in raw && Object.keys(raw).length === 1) {
    return raw.value;
  }
  return raw;
}

function isMissingSchemaObjectError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('could not find the') ||
    msg.includes('does not exist')
  );
}

export async function getAllAppSettingsFromSupabase(): Promise<
  SupabaseOpResult<Array<{ key: string; value: any; version: number; updatedBy?: string | null; updatedAt?: string | null }>>
> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Supabase client belum dikonfigurasi pada server.',
        httpStatus: 503,
        table: 'app_settings',
        operation: 'SELECT',
        isUnavailable: true
      }
    };
  }

  try {
    let { data, error } = await client
      .from('app_settings')
      .select('setting_key, setting_value, version, description, updated_by, updated_by_id, created_at, updated_at')
      .order('updated_at', { ascending: false });

    if (error && isMissingSchemaObjectError(error)) {
      const fallback = await client
        .from('app_settings')
        .select('setting_key, setting_value, description, updated_by, created_at, updated_at')
        .order('updated_at', { ascending: false });
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error, { table: 'app_settings', operation: 'SELECT' }) };
    }

    const mapped = (data || []).map((row: any) => ({
      key: row.setting_key,
      value: unwrapSettingJsonValue(row.setting_value),
      version: typeof row.version === 'number' && Number.isFinite(row.version) ? Number(row.version) : 1,
      updatedBy: row.updated_by || null,
      updatedAt: row.updated_at || null
    }));

    return { success: true, data: mapped };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'app_settings', operation: 'SELECT' }) };
  }
}

export async function getVersionedAppSettingFromSupabase(
  key: string
): Promise<SupabaseOpResult<{ value: any; version: number; updatedBy?: string | null; updatedAt?: string | null }>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Supabase client belum dikonfigurasi pada server.',
        httpStatus: 503,
        table: 'app_settings',
        operation: 'SELECT',
        isUnavailable: true
      }
    };
  }

  const cleanKey = String(key || '').trim();
  if (!cleanKey) {
    return {
      success: false,
      error: { code: 'INVALID_KEY', message: 'Kunci setting wajib diisi.', httpStatus: 400, isValidationError: true }
    };
  }

  try {
    let { data, error } = await client
      .from('app_settings')
      .select('setting_key, setting_value, version, description, updated_by, updated_by_id, created_at, updated_at')
      .eq('setting_key', cleanKey)
      .maybeSingle();

    if (error && isMissingSchemaObjectError(error)) {
      const fallback = await client
        .from('app_settings')
        .select('setting_key, setting_value, description, updated_by, created_at, updated_at')
        .eq('setting_key', cleanKey)
        .maybeSingle();
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error, { table: 'app_settings', operation: 'SELECT' }) };
    }

    if (!data) {
      return { success: true, data: { value: null, version: 0, updatedBy: null, updatedAt: null }, record: null };
    }

    const val = unwrapSettingJsonValue(data.setting_value);
    const ver =
      typeof (data as any).version === 'number' && Number.isFinite((data as any).version)
        ? Number((data as any).version)
        : typeof val?._configVersion === 'number'
        ? Number(val._configVersion)
        : 1;

    return {
      success: true,
      data: {
        value: val,
        version: ver,
        updatedBy: data.updated_by || null,
        updatedAt: data.updated_at || null
      },
      record: data,
      updatedAt: data.updated_at
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'app_settings', operation: 'SELECT' }) };
  }
}

export async function saveVersionedAppSettingToSupabase(
  key: string,
  value: any,
  options: VersionedSaveOptions = {}
): Promise<SupabaseOpResult<{ value: any; version: number; previousValue: any; updatedAt: string; updatedBy: string; versionRecordId?: string }>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Supabase client belum dikonfigurasi pada server.',
        httpStatus: 503,
        table: 'app_settings',
        operation: 'UPSERT',
        isUnavailable: true
      }
    };
  }

  const cleanKey = String(key || '').trim();
  if (!cleanKey) {
    return {
      success: false,
      error: { code: 'INVALID_KEY', message: 'Kunci setting wajib diisi.', httpStatus: 400, isValidationError: true }
    };
  }
  if (value === undefined) {
    return {
      success: false,
      error: { code: 'INVALID_PAYLOAD', message: 'Nilai konfigurasi (value) wajib disertakan.', httpStatus: 400, isValidationError: true }
    };
  }

  let normalizedJsonValue: any;
  let cleanComparableValue: any;
  try {
    cleanComparableValue = JSON.parse(JSON.stringify(value));
    const wrapped = value !== null && typeof value === 'object' ? value : { value };
    normalizedJsonValue = JSON.parse(JSON.stringify(wrapped));
  } catch (err: any) {
    return {
      success: false,
      error: {
        code: 'INVALID_JSON_PAYLOAD',
        message: `Payload konfigurasi tidak valid untuk serialisasi JSONB: ${err?.message || 'Invalid JSON'}`,
        httpStatus: 400,
        isValidationError: true
      }
    };
  }

  // 1. Read existing row to inspect version & previous value
  const existingRes = await getVersionedAppSettingFromSupabase(cleanKey);
  if (!existingRes.success) {
    return { success: false, error: existingRes.error };
  }

  const existingRecord = existingRes.record;
  const previousValue = existingRes.data?.value ?? null;
  const currentVersion = existingRecord ? existingRes.data?.version || 1 : 0;

  // 2. Optimistic Concurrency Control check
  if (
    !options.forceOverwrite &&
    options.expectedVersion !== undefined &&
    options.expectedVersion !== null &&
    existingRecord !== null &&
    Number(options.expectedVersion) !== currentVersion
  ) {
    return {
      success: false,
      error: {
        code: 'VERSION_CONFLICT',
        message: `Konflik perubahan terdeteksi: konfigurasi "${cleanKey}" telah diperbarui ke versi v${currentVersion} oleh ${existingRes.data?.updatedBy || 'Super Admin lain'}.`,
        httpStatus: 409,
        table: 'app_settings',
        operation: 'OCC_CHECK',
        details: {
          key: cleanKey,
          expectedVersion: Number(options.expectedVersion),
          currentVersion,
          currentValue: previousValue,
          updatedBy: existingRes.data?.updatedBy || null,
          updatedAt: existingRes.data?.updatedAt || null
        }
      }
    };
  }

  const nextVersion = existingRecord ? currentVersion + 1 : 1;
  const nowIso = new Date().toISOString();
  const actorName = options.actorName || 'Super Admin';
  const actorId = options.actorId || null;
  const actorRole = options.actorRole || 'super_admin';
  const action = options.action || (existingRecord ? 'UPDATE' : 'CREATE');
  const moduleName = options.module || cleanKey;

  try {
    const fullPayload: any = {
      setting_key: cleanKey,
      setting_value: normalizedJsonValue,
      description: options.description || `Global config "${cleanKey}" v${nextVersion} by ${actorName}`,
      updated_by: actorName,
      updated_by_id: actorId,
      version: nextVersion,
      updated_at: nowIso
    };

    let { data, error } = await client
      .from('app_settings')
      .upsert([fullPayload], { onConflict: 'setting_key' })
      .select('setting_key, setting_value, version, description, updated_by, updated_by_id, created_at, updated_at')
      .maybeSingle();

    if (error && isMissingSchemaObjectError(error)) {
      const legacyPayload = {
        setting_key: cleanKey,
        setting_value: normalizedJsonValue,
        description: options.description || `Global config "${cleanKey}" v${nextVersion} by ${actorName}`,
        updated_by: actorName,
        updated_at: nowIso
      };
      const retry = await client
        .from('app_settings')
        .upsert([legacyPayload], { onConflict: 'setting_key' })
        .select('setting_key, setting_value, description, updated_by, created_at, updated_at')
        .maybeSingle();
      data = retry.data as any;
      error = retry.error;
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error, { table: 'app_settings', operation: 'UPSERT' }) };
    }

    if (!data) {
      return {
        success: false,
        error: {
          code: 'UPSERT_NO_CONFIRMATION',
          message: `Database tidak mengonfirmasi penyimpanan "${cleanKey}" ke app_settings.`,
          httpStatus: 500,
          table: 'app_settings',
          operation: 'UPSERT'
        }
      };
    }

    // 3. Record immutable snapshot in global_config_versions
    const versionRecordId = `gcv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const versionRow: GlobalConfigVersionRecord = {
        id: versionRecordId,
        config_key: cleanKey,
        version: nextVersion,
        previous_value: previousValue,
        new_value: cleanComparableValue,
        changed_by_id: actorId,
        changed_by_name: actorName,
        changed_by_role: actorRole,
        action,
        module: moduleName,
        tx_status: 'COMMITTED',
        notes: options.notes || null,
        created_at: nowIso
      };

      const { error: verErr } = await client.from('global_config_versions').insert([versionRow]);
      if (verErr && !isMissingSchemaObjectError(verErr)) {
        console.warn('[Supabase DAL] Warning recording global_config_versions:', verErr.message || verErr);
      }
    } catch (verCatchErr: any) {
      console.warn('[Supabase DAL] Notice global_config_versions insert:', verCatchErr?.message || verCatchErr);
    }

    return {
      success: true,
      data: {
        value: cleanComparableValue,
        version: nextVersion,
        previousValue,
        updatedAt: data.updated_at || nowIso,
        updatedBy: actorName,
        versionRecordId
      },
      record: data,
      updatedAt: data.updated_at || nowIso
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'app_settings', operation: 'UPSERT' }) };
  }
}

export async function getConfigVersionsFromSupabase(
  configKey?: string,
  limit: number = 100
): Promise<SupabaseOpResult<GlobalConfigVersionRecord[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.', httpStatus: 503, isUnavailable: true }
    };
  }

  try {
    let query = client
      .from('global_config_versions')
      .select('id, config_key, version, previous_value, new_value, changed_by_id, changed_by_name, changed_by_role, action, module, tx_status, notes, created_at')
      .order('created_at', { ascending: false })
      .limit(Math.max(1, Math.min(500, limit)));

    if (configKey && configKey.trim() && configKey !== 'ALL') {
      query = query.eq('config_key', configKey.trim());
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return { success: true, data: [] };
      }
      return { success: false, error: classifySupabaseError(error, { table: 'global_config_versions', operation: 'SELECT' }) };
    }
    return { success: true, data: (data || []) as GlobalConfigVersionRecord[] };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'global_config_versions', operation: 'SELECT' }) };
  }
}

export async function getConfigVersionByIdFromSupabase(
  versionId: string
): Promise<SupabaseOpResult<GlobalConfigVersionRecord | null>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.', httpStatus: 503, isUnavailable: true }
    };
  }

  try {
    const { data, error } = await client
      .from('global_config_versions')
      .select('id, config_key, version, previous_value, new_value, changed_by_id, changed_by_name, changed_by_role, action, module, tx_status, notes, created_at')
      .eq('id', versionId.trim())
      .maybeSingle();

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return { success: true, data: null };
      }
      return { success: false, error: classifySupabaseError(error, { table: 'global_config_versions', operation: 'SELECT' }) };
    }
    return { success: true, data: (data as GlobalConfigVersionRecord) || null };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'global_config_versions', operation: 'SELECT' }) };
  }
}

export async function getRolesFromSupabase(): Promise<
  SupabaseOpResult<Array<{ id: string; code: string; name: string; permissions: string[]; version?: number; updatedAt?: string }>>
> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.', httpStatus: 503, isUnavailable: true }
    };
  }

  try {
    let { data, error } = await client
      .from('roles')
      .select('id, code, name, permissions, version, updated_at');

    if (error && isMissingSchemaObjectError(error)) {
      const fallback = await client.from('roles').select('id, code, name, permissions, updated_at');
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error, { table: 'roles', operation: 'SELECT' }) };
    }
    return {
      success: true,
      data: (data || []).map((r: any) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        permissions: Array.isArray(r.permissions) ? r.permissions : [],
        version: typeof r.version === 'number' ? r.version : 1,
        updatedAt: r.updated_at
      }))
    };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'roles', operation: 'SELECT' }) };
  }
}

export async function updateRolePermissionsInSupabase(
  roleCode: string,
  permissions: string[],
  updatedBy?: string
): Promise<SupabaseOpResult<boolean>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: { code: 'NOT_CONFIGURED', message: 'Supabase client belum dikonfigurasi.', httpStatus: 503, isUnavailable: true }
    };
  }

  try {
    const cleanPerms = Array.from(new Set(permissions.map(String)));
    const nowIso = new Date().toISOString();
    let { error } = await client
      .from('roles')
      .update({ permissions: cleanPerms, updated_by: updatedBy || 'Super Admin', updated_at: nowIso })
      .eq('code', roleCode);

    if (error && isMissingSchemaObjectError(error)) {
      const retry = await client
        .from('roles')
        .update({ permissions: cleanPerms, updated_at: nowIso })
        .eq('code', roleCode);
      error = retry.error;
    }

    if (error) {
      return { success: false, error: classifySupabaseError(error, { table: 'roles', operation: 'UPDATE' }) };
    }
    return { success: true, data: true };
  } catch (err: any) {
    return { success: false, error: classifySupabaseError(err, { table: 'roles', operation: 'UPDATE' }) };
  }
}

export interface SoftDeleteBatchItemOutcome {
  key: string;
  id?: string;
  woNumber?: string;
  status: 'deleted' | 'already_deleted' | 'protected' | 'locked' | 'not_found' | 'failed';
  code?: string;
  message?: string;
}

export interface SoftDeleteBatchResult {
  success: boolean;
  updatedTickets: any[];
  outcomes: SoftDeleteBatchItemOutcome[];
  succeededIds: string[];
  alreadyDeletedIds: string[];
  protectedIds: string[];
  lockedIds: string[];
  notFoundIds: string[];
  failed: Array<{ id: string; code: string; message: string; isUnavailable?: boolean }>;
  error?: SupabaseOpError;
}

const ACTIVE_IMPORT_JOB_STATUSES = new Set(['staging', 'queued', 'processing', 'pending', 'staged']);
const PROTECTED_WO_NUMBERS_UPPER = new Set<string>([
  'WO-EXPRESS-TEST-1793825456810',
  'WO-DUP-TEST-1793825458804',
  'WO-DUP-TEST-1793825458804-UNIQUE'
]);

/**
 * Performs a single-roundtrip batch soft-delete update on `work_orders` in Supabase.
 * Eliminates N+1 HTTP/SQL calls (e.g. 430 WOs in chunks of 80-100 = ~5-6 queries total instead of 860+).
 * Respects PROTECTED_PRODUCTION_WO_IDS, active import job locks, idempotent already-deleted rows,
 * and schema differences across staging/production columns.
 */
export async function softDeleteWorkOrdersBatchInSupabase(
  keys: string[],
  reason: string,
  deletedBy: string
): Promise<SoftDeleteBatchResult> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      updatedTickets: [],
      outcomes: [],
      succeededIds: [],
      alreadyDeletedIds: [],
      protectedIds: [],
      lockedIds: [],
      notFoundIds: [],
      failed: [],
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Supabase client belum dikonfigurasi.',
        httpStatus: 503,
        isUnavailable: true
      }
    };
  }

  const cleanKeys = Array.from(new Set((keys || []).map(k => String(k || '').trim()).filter(Boolean)));
  const actor = String(deletedBy || '').trim() || 'Superadmin';
  const cleanReason = String(reason || '').trim() || 'Soft deleted via Superadmin';

  const outcomes: SoftDeleteBatchItemOutcome[] = [];
  const protectedIds: string[] = [];
  const alreadyDeletedIds: string[] = [];
  const lockedIds: string[] = [];
  const notFoundIds: string[] = [];
  const failed: Array<{ id: string; code: string; message: string; isUnavailable?: boolean }> = [];
  const succeededIds: string[] = [];
  const updatedTickets: any[] = [];

  if (cleanKeys.length === 0) {
    return {
      success: true,
      updatedTickets,
      outcomes,
      succeededIds,
      alreadyDeletedIds,
      protectedIds,
      lockedIds,
      notFoundIds,
      failed
    };
  }

  const lookupKeys: string[] = [];
  for (const k of cleanKeys) {
    if (PROTECTED_PRODUCTION_WO_IDS.has(k) || PROTECTED_WO_NUMBERS_UPPER.has(k.toUpperCase())) {
      protectedIds.push(k);
      outcomes.push({
        key: k,
        id: k,
        status: 'protected',
        code: 'PROTECTED_RECORD',
        message: 'WO produksi historis dilindungi secara mutlak dan tidak boleh dihapus.'
      });
    } else {
      lookupKeys.push(k);
    }
  }

  if (lookupKeys.length === 0) {
    return {
      success: false,
      updatedTickets,
      outcomes,
      succeededIds,
      alreadyDeletedIds,
      protectedIds,
      lockedIds,
      notFoundIds,
      failed
    };
  }

  try {
    const matchedRowsByKey = new Map<string, any>();
    const LOOKUP_CHUNK = 120;
    let includeImportBatchCol = !missingWorkOrderColumnsCache.has('import_batch_id');

    const runSelectIn = async (column: 'id' | 'wo_number', values: string[]) => {
      let res: { data: any[] | null; error: any } = includeImportBatchCol
        ? await client.from('work_orders').select('id, wo_number, is_deleted, import_batch_id').in(column, values)
        : await client.from('work_orders').select('id, wo_number, is_deleted').in(column, values);
      if (res.error && includeImportBatchCol && isMissingSchemaObjectError(res.error)) {
        missingWorkOrderColumnsCache.add('import_batch_id');
        includeImportBatchCol = false;
        res = await client.from('work_orders').select('id, wo_number, is_deleted').in(column, values);
      }
      return res;
    };

    for (let i = 0; i < lookupKeys.length; i += LOOKUP_CHUNK) {
      const slice = lookupKeys.slice(i, i + LOOKUP_CHUNK);
      const idRes = await runSelectIn('id', slice);
      if (idRes.error) {
        const classified = classifySupabaseError(idRes.error, { table: 'work_orders', operation: 'SELECT' });
        return {
          success: false,
          updatedTickets: [],
          outcomes,
          succeededIds,
          alreadyDeletedIds,
          protectedIds,
          lockedIds,
          notFoundIds,
          failed: slice.map(id => ({ id, code: classified.code, message: classified.message, isUnavailable: classified.isUnavailable })),
          error: classified
        };
      }

      const foundIdsSet = new Set<string>();
      for (const row of idRes.data || []) {
        if (row?.id) {
          foundIdsSet.add(String(row.id));
          matchedRowsByKey.set(String(row.id), row);
        }
      }

      const unresolved = slice.filter(k => !foundIdsSet.has(k));
      if (unresolved.length > 0) {
        const normalizedLookup = unresolved.map(u => normalizeWoNumber(u) || u).filter(Boolean);
        const woRes = await runSelectIn('wo_number', Array.from(new Set([...unresolved, ...normalizedLookup])));
        if (!woRes.error && Array.isArray(woRes.data)) {
          for (const row of woRes.data) {
            if (!row?.id) continue;
            const rowWoUpper = String(row.wo_number || '').trim().toUpperCase();
            for (const u of unresolved) {
              if (matchedRowsByKey.has(u)) continue;
              const uNorm = (normalizeWoNumber(u) || u).toUpperCase();
              if (rowWoUpper === uNorm || rowWoUpper === u.toUpperCase()) {
                matchedRowsByKey.set(u, row);
              }
            }
          }
        }
      }
    }

    // Check active import locks in 1 query for all unique import_batch_id values
    const batchIdsToCheck = Array.from(
      new Set(
        Array.from(matchedRowsByKey.values())
          .map(r => String(r?.import_batch_id || '').trim())
          .filter(Boolean)
      )
    );
    const activeImportBatchIds = new Set<string>();
    if (batchIdsToCheck.length > 0) {
      for (let i = 0; i < batchIdsToCheck.length; i += 120) {
        const { data: jobRows, error: jobErr } = await client
          .from('import_jobs')
          .select('id, status')
          .in('id', batchIdsToCheck.slice(i, i + 120));
        if (!jobErr && Array.isArray(jobRows)) {
          for (const jr of jobRows) {
            if (ACTIVE_IMPORT_JOB_STATUSES.has(String(jr?.status || '').toLowerCase())) {
              activeImportBatchIds.add(String(jr.id));
            }
          }
        }
      }
    }

    const toUpdateRows: Array<{ key: string; row: any }> = [];
    const seenRowIds = new Set<string>();

    for (const key of lookupKeys) {
      const row = matchedRowsByKey.get(key);
      if (!row) {
        notFoundIds.push(key);
        outcomes.push({
          key,
          id: key,
          status: 'not_found',
          code: 'NOT_FOUND',
          message: `Work Order "${key}" tidak ditemukan.`
        });
        continue;
      }

      const rowId = String(row.id);
      const rowWo = String(row.wo_number || '');
      if (
        PROTECTED_PRODUCTION_WO_IDS.has(rowId) ||
        PROTECTED_PRODUCTION_WO_IDS.has(rowWo) ||
        PROTECTED_WO_NUMBERS_UPPER.has(rowWo.toUpperCase())
      ) {
        protectedIds.push(key);
        outcomes.push({
          key,
          id: rowId,
          woNumber: rowWo,
          status: 'protected',
          code: 'PROTECTED_RECORD',
          message: 'WO produksi historis dilindungi secara mutlak dan tidak boleh dihapus.'
        });
        continue;
      }

      if (row.is_deleted) {
        alreadyDeletedIds.push(rowId);
        outcomes.push({
          key,
          id: rowId,
          woNumber: rowWo,
          status: 'already_deleted',
          code: 'ALREADY_SOFT_DELETED',
          message: 'Work Order sudah ditandai terhapus sebelumnya.'
        });
        continue;
      }

      const batchId = String(row.import_batch_id || '').trim();
      if (batchId && activeImportBatchIds.has(batchId)) {
        lockedIds.push(rowId);
        outcomes.push({
          key,
          id: rowId,
          woNumber: rowWo,
          status: 'locked',
          code: 'ACTIVE_IMPORT_IN_PROGRESS',
          message: 'Work Order terkait job import yang masih aktif.'
        });
        continue;
      }

      if (!seenRowIds.has(rowId)) {
        seenRowIds.add(rowId);
        toUpdateRows.push({ key, row });
      }
    }

    if (toUpdateRows.length > 0) {
      const nowIso = new Date().toISOString();
      const targetIds = toUpdateRows.map(x => String(x.row.id));
      const basePatch: Record<string, any> = {
        is_deleted: true,
        deleted_at: nowIso,
        deleted_by: actor,
        deletion_reason: cleanReason,
        updated_at: nowIso,
        updated_by: actor
      };

      const UPDATE_CHUNK = 100;
      for (let i = 0; i < targetIds.length; i += UPDATE_CHUNK) {
        const chunkIds = targetIds.slice(i, i + UPDATE_CHUNK);
        let patch = { ...basePatch };
        let upData: any[] | null = null;
        let upErr: any = null;

        for (let attempt = 0; attempt < 5; attempt++) {
          const res = await client
            .from('work_orders')
            .update(patch)
            .in('id', chunkIds)
            .eq('is_deleted', false)
            .select('*');
          upData = res.data as any;
          upErr = res.error;
          if (!upErr || !isMissingSchemaObjectError(upErr)) {
            break;
          }
          const missingCol = extractMissingWorkOrderColumnFromError(upErr);
          if (missingCol && missingCol in patch && !['is_deleted', 'deleted_at'].includes(missingCol)) {
            delete patch[missingCol];
          } else {
            break;
          }
        }

        if (upErr) {
          const classified = classifySupabaseError(upErr, { table: 'work_orders', operation: 'UPDATE' });
          for (const chunkId of chunkIds) {
            failed.push({
              id: chunkId,
              code: classified.code,
              message: classified.message,
              isUnavailable: classified.isUnavailable
            });
            outcomes.push({
              key: chunkId,
              id: chunkId,
              status: 'failed',
              code: classified.code,
              message: classified.message
            });
          }
          return {
            success: false,
            updatedTickets,
            outcomes,
            succeededIds,
            alreadyDeletedIds,
            protectedIds,
            lockedIds,
            notFoundIds,
            failed,
            error: classified
          };
        }

        const updatedById = new Map<string, any>();
        for (const r of upData || []) {
          if (r?.id) {
            const ticket = postgresRowToTicket(r);
            updatedTickets.push(ticket);
            updatedById.set(String(r.id), ticket);
          }
        }

        for (const chunkId of chunkIds) {
          const ticket = updatedById.get(chunkId);
          if (ticket) {
            succeededIds.push(chunkId);
            outcomes.push({
              key: chunkId,
              id: chunkId,
              woNumber: ticket.woNumber,
              status: 'deleted'
            });
          } else {
            // Concurrent transaction already marked this row deleted -> idempotent
            alreadyDeletedIds.push(chunkId);
            outcomes.push({
              key: chunkId,
              id: chunkId,
              status: 'already_deleted',
              code: 'ALREADY_SOFT_DELETED',
              message: 'Work Order sudah ditandai terhapus oleh transaksi lain.'
            });
          }
        }
      }
    }

    return {
      success: failed.length === 0,
      updatedTickets,
      outcomes,
      succeededIds,
      alreadyDeletedIds,
      protectedIds,
      lockedIds,
      notFoundIds,
      failed
    };
  } catch (err: any) {
    const classified = classifySupabaseError(err, { table: 'work_orders', operation: 'UPDATE' });
    return {
      success: false,
      updatedTickets,
      outcomes,
      succeededIds,
      alreadyDeletedIds,
      protectedIds,
      lockedIds,
      notFoundIds,
      failed: [{ id: cleanKeys[0] || '', code: classified.code, message: classified.message, isUnavailable: classified.isUnavailable }],
      error: classified
    };
  }
}

export interface ImportDateWorkOrderSummary {
  id: string;
  woNumber: string;
  importDate?: string | null;
  date?: string | null;
  importedAt?: string | null;
  createdAt?: string | null;
  importBatchId?: string | null;
}

/**
 * Queries lightweight active Work Order records matching a given `importDate` (`YYYY-MM-DD`)
 * directly in Supabase without downloading heavy JSONB columns across the entire table.
 */
export async function findImportWorkOrdersByDateInSupabase(
  importDate: string
): Promise<SupabaseOpResult<ImportDateWorkOrderSummary[]>> {
  const client = getSupabaseBackendClient();
  if (!client) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Supabase client belum dikonfigurasi.',
        httpStatus: 503,
        isUnavailable: true
      }
    };
  }

  const cleanDate = String(importDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return {
      success: false,
      error: {
        code: 'INVALID_IMPORT_DATE',
        message: 'Format tanggal import wajib YYYY-MM-DD.',
        httpStatus: 400,
        isValidationError: true
      }
    };
  }

  // Compute day bounds [-1d, +2d] to safely cover UTC vs Asia/Jakarta timestamps on imported_at / created_at
  const baseMs = Date.parse(`${cleanDate}T00:00:00.000Z`);
  const windowStartIso = new Date(baseMs - 24 * 60 * 60 * 1000).toISOString();
  const windowEndIso = new Date(baseMs + 48 * 60 * 60 * 1000).toISOString();

  const matchesImportDate = (row: any): boolean => {
    if (!row || row.is_deleted || row.is_archived) return false;
    const id = String(row.id || '');
    const wo = String(row.wo_number || '');
    if (
      PROTECTED_PRODUCTION_WO_IDS.has(id) ||
      PROTECTED_PRODUCTION_WO_IDS.has(wo) ||
      PROTECTED_WO_NUMBERS_UPPER.has(wo.toUpperCase())
    ) {
      return false;
    }
    const impDate = row.import_date ? String(row.import_date).slice(0, 10) : '';
    const impAt = row.imported_at
      ? (String(row.imported_at).includes('T') ? String(row.imported_at).split('T')[0] : String(row.imported_at).slice(0, 10))
      : '';
    const crtAt = row.created_at
      ? (String(row.created_at).includes('T') ? String(row.created_at).split('T')[0] : String(row.created_at).slice(0, 10))
      : '';
    const dt = row.date
      ? (String(row.date).includes('T') ? String(row.date).split('T')[0] : String(row.date).slice(0, 10))
      : '';
    const resolved = impDate || impAt || crtAt || dt;
    return resolved === cleanDate || dt === cleanDate;
  };

  try {
    const CHUNK = 1000;
    const MAX_CHUNKS = 20;
    const matched: ImportDateWorkOrderSummary[] = [];
    const seenIds = new Set<string>();
    let includeImportDateCol = !missingWorkOrderColumnsCache.has('import_date');
    let includeImportBatchCol = !missingWorkOrderColumnsCache.has('import_batch_id');

    for (let chunkIdx = 0; chunkIdx < MAX_CHUNKS; chunkIdx++) {
      const start = chunkIdx * CHUNK;
      const end = start + CHUNK - 1;

      let data: any[] | null = null;
      let error: any = null;

      for (let attempt = 0; attempt < 4; attempt++) {
        const cols = [
          'id',
          'wo_number',
          ...(includeImportDateCol ? ['import_date'] : []),
          'date',
          'imported_at',
          'created_at',
          ...(includeImportBatchCol ? ['import_batch_id'] : []),
          'is_deleted',
          'is_archived'
        ].join(', ');

        const orClauses = [
          ...(includeImportDateCol ? [`import_date.eq.${cleanDate}`] : []),
          `date.eq.${cleanDate}`,
          `and(imported_at.gte.${windowStartIso},imported_at.lte.${windowEndIso})`,
          `and(created_at.gte.${windowStartIso},created_at.lte.${windowEndIso})`
        ];

        const res = await client
          .from('work_orders')
          .select(cols)
          .eq('is_deleted', false)
          .eq('is_archived', false)
          .or(orClauses.join(','))
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(start, end);

        data = res.data as any;
        error = res.error;
        if (!error || !isMissingSchemaObjectError(error)) {
          break;
        }
        const missingCol = extractMissingWorkOrderColumnFromError(error);
        if (missingCol === 'import_date') {
          missingWorkOrderColumnsCache.add('import_date');
          includeImportDateCol = false;
        } else if (missingCol === 'import_batch_id') {
          missingWorkOrderColumnsCache.add('import_batch_id');
          includeImportBatchCol = false;
        } else {
          break;
        }
      }

      if (error) {
        const classified = classifySupabaseError(error, { table: 'work_orders', operation: 'SELECT' });
        return { success: false, error: classified };
      }

      const rows = Array.isArray(data) ? data : [];
      for (const row of rows) {
        if (!matchesImportDate(row)) continue;
        const rowId = String(row.id || '');
        if (!rowId || seenIds.has(rowId)) continue;
        seenIds.add(rowId);
        matched.push({
          id: rowId,
          woNumber: String(row.wo_number || ''),
          importDate: row.import_date || null,
          date: row.date || null,
          importedAt: row.imported_at || null,
          createdAt: row.created_at || null,
          importBatchId: row.import_batch_id || null
        });
      }

      if (rows.length < CHUNK) break;
    }

    return { success: true, data: matched };
  } catch (err: any) {
    return {
      success: false,
      error: classifySupabaseError(err, { table: 'work_orders', operation: 'SELECT' })
    };
  }
}


