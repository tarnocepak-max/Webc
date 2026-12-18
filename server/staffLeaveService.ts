import crypto from 'crypto';
import { Pool } from 'pg';
import { getSupabaseBackendClient } from './supabaseClient.ts';
import {
  doesAreaScopeMatchCanonical,
  doesContractorScopeMatchCanonical,
  hasValidLeaderScopeCanonical
} from '../shared/woKpiEngine.ts';

// ==============================================================================
// MORAJAWS STAFF LEAVE, SCHEDULE, QUOTA & NOTIFICATION SERVICE (FASE 3)
// - Business Timezone: Asia/Jakarta (WIB)
// - Single Source of Truth: Supabase PostgreSQL (local/test store ONLY when allowed)
// - Strict Quota Rule: ONLY leave_type = 'CUTI' deducts staff_leave_quotas;
//   SAKIT / IZIN / LIBUR deduct 0; national holidays & weekly off-days excluded.
// - Pre-migration resilience: shared endpoints handle 42P01/PGRST205 safely.
// ==============================================================================

export type LeaveType = 'LIBUR' | 'IZIN' | 'CUTI' | 'SAKIT';
export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type LeaveEntrySource = 'self_request' | 'leader_schedule' | 'admin_schedule';
export type LeaveApproverScope = 'none' | 'contractor_area' | 'global';
export type ScheduleRuleScopeType = 'global' | 'role' | 'contractor' | 'contractor_area';
export type RotationMode = 'fixed' | 'rotating';
export type HolidayType = 'national_holiday' | 'joint_leave' | 'company_holiday';
export type NotificationSeverity = 'info' | 'success' | 'warning' | 'critical';

export const VALID_LEAVE_TYPES: ReadonlySet<LeaveType> = new Set(['LIBUR', 'IZIN', 'CUTI', 'SAKIT']);
export const VALID_LEAVE_STATUSES: ReadonlySet<LeaveRequestStatus> = new Set(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']);
export const VALID_HOLIDAY_TYPES: ReadonlySet<HolidayType> = new Set(['national_holiday', 'joint_leave', 'company_holiday']);
export const DEFAULT_ANNUAL_CUTI_QUOTA = 12;
export const MAX_LEAVE_SPAN_DAYS = 90;
const SUPABASE_IN_CHUNK_SIZE = 200;

export type StaffAccessMode = 'NORMAL' | 'LEAVE_RESTRICTED';
export const LEAVE_ACCESS_RESTRICTED_ROLES: ReadonlySet<string> = new Set(['dispatch', 'installer']);
export const LEAVE_ACCESS_RESTRICTED_TYPES: ReadonlySet<LeaveType> = new Set(['LIBUR', 'CUTI', 'SAKIT', 'IZIN']);
export const STAFF_LEAVE_ACCESS_RESTRICTED_CODE = 'STAFF_LEAVE_ACCESS_RESTRICTED';
export const STAFF_LEAVE_STATUS_UNAVAILABLE_CODE = 'STAFF_LEAVE_STATUS_UNAVAILABLE';

export interface ActiveLeaveAccessInfo {
  id: string;
  requestId: string | null;
  leaveType: LeaveType;
  status: 'APPROVED';
  scheduleDate: string;
  startDate: string;
  endDate: string;
  totalActiveDays: number;
  source: 'auto' | 'leave_request' | 'leader_schedule' | 'admin_schedule';
  notes: string | null;
  approvedAt: string | null;
  dateWIB: string;
}

export interface StaffLeaveAccessEvaluation {
  accessMode: StaffAccessMode;
  isRestricted: boolean;
  roleApplies: boolean;
  dateWIB: string;
  verificationFailed: boolean;
  schemaMissing?: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
  activeLeave: ActiveLeaveAccessInfo | null;
}

const asyncKeyLocks = new Map<string, Promise<void>>();

async function withAsyncLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = asyncKeyLocks.get(lockKey) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>(resolve => {
    release = resolve;
  });
  const queued = prev.then(() => next, () => next);
  asyncKeyLocks.set(lockKey, queued);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (asyncKeyLocks.get(lockKey) === queued) {
      asyncKeyLocks.delete(lockKey);
    }
  }
}

async function runChunkedSupabaseInQuery<T>(
  ids: string[],
  fetchChunk: (chunkIds: string[]) => Promise<{ data: T[] | null; error: any }>
): Promise<{ data: T[]; error: any }> {
  if (ids.length === 0) return { data: [], error: null };
  const combined: T[] = [];
  for (let i = 0; i < ids.length; i += SUPABASE_IN_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + SUPABASE_IN_CHUNK_SIZE);
    const res = await fetchChunk(chunk);
    if (res.error) return { data: combined, error: res.error };
    if (Array.isArray(res.data)) combined.push(...res.data);
  }
  return { data: combined, error: null };
}

export interface LeaveActor {
  id: string;
  role: string;
  name?: string;
  username?: string;
  contractorId?: string | null;
  contractor?: string | null;
  area?: string | null;
}

export interface StaffLeaveRolePolicy {
  roleCode: string;
  isLeaveEnabled: boolean;
  canRequestOwnLeave: boolean;
  canBeScheduled: boolean;
  canApproveSubordinates: boolean;
  approverScope: LeaveApproverScope;
  targetRoles: string[];
  autoApproveOwnRequest: boolean;
  autoApproveDirectSchedule: boolean;
  canOverrideWoLeaveBlock: boolean;
  exemptAttendanceWhenApproved: boolean;
  annualLeaveQuotaDays: number;
  notes?: string | null;
  updatedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffLeaveQuota {
  id: string;
  userId: string;
  quotaYear: number;
  annualQuotaDays: number;
  carryOverDays: number;
  adjustmentDays: number;
  usedDays: number;
  notes?: string | null;
  updatedById?: string | null;
  updatedByName?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffLeaveScheduleRule {
  id: string;
  ruleName: string;
  scopeType: ScheduleRuleScopeType;
  roleCode?: string | null;
  contractorId?: string | null;
  contractorName?: string | null;
  area?: string | null;
  weeklyOffDays: number;
  rotationMode: RotationMode;
  fixedWeekdays: number[];
  rotationCycleDays: number;
  minActiveStaff: number;
  maxConcurrentOff: number;
  respectNationalHolidays: boolean;
  isActive: boolean;
  priority: number;
  notes?: string | null;
  updatedById?: string | null;
  updatedByName?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffNationalHoliday {
  id: string;
  holidayDate: string;
  name: string;
  holidayType: HolidayType;
  isPaidLeave: boolean;
  deductAnnualQuota: boolean;
  isActive: boolean;
  applicableRoles: string[];
  notes?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  updatedById?: string | null;
  updatedByName?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffLeaveRequest {
  id: string;
  userId: string;
  userNameSnapshot: string;
  userRoleSnapshot: string;
  contractorIdSnapshot?: string | null;
  contractorSnapshot?: string | null;
  areaSnapshot?: string | null;
  entrySource: LeaveEntrySource;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays: number;
  quotaDeductedDays: number;
  reason: string;
  status: LeaveRequestStatus;
  submittedById: string;
  submittedByName: string;
  submittedByRole: string;
  approverId?: string | null;
  approverName?: string | null;
  approverRole?: string | null;
  approvedAt?: string | null;
  rejectedById?: string | null;
  rejectedByName?: string | null;
  rejectedByRole?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  cancelledById?: string | null;
  cancelledByName?: string | null;
  cancelledByRole?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  autoApproved: boolean;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface StaffWorkSchedule {
  id: string;
  requestId: string;
  userId: string;
  scheduleDate: string;
  leaveType: LeaveType;
  deductsQuota: boolean;
  status: 'APPROVED' | 'CANCELLED' | 'SUPERSEDED';
  source: 'auto' | 'leave_request' | 'leader_schedule' | 'admin_schedule';
  supersededByRequestId?: string | null;
  contractorIdSnapshot?: string | null;
  contractorSnapshot?: string | null;
  areaSnapshot?: string | null;
  notes?: string | null;
  approvedById?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffNotification {
  id: string;
  userId: string;
  notificationType: string;
  severity: NotificationSeverity;
  title: string;
  message: string;
  targetTab?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  isRead: boolean;
  readAt?: string | null;
  isDismissed: boolean;
  dismissedAt?: string | null;
  dedupeKey?: string | null;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface LeaveBackendContext {
  isSupabaseMode: boolean;
  isLocalJsonModeAllowed: boolean;
  localUsers?: any[];
  localPolicies?: StaffLeaveRolePolicy[];
  localQuotas?: StaffLeaveQuota[];
  localScheduleRules?: StaffLeaveScheduleRule[];
  localHolidays?: StaffNationalHoliday[];
  localLeaveRequests?: StaffLeaveRequest[];
  localWorkSchedules?: StaffWorkSchedule[];
  localNotifications?: StaffNotification[];
  saveLocalDb?: () => void;
}

export interface ServiceResult<T = any> {
  success: boolean;
  data?: T;
  statusCode?: number;
  code?: string;
  error?: string;
  details?: any;
}

// ------------------------------------------------------------------------------
// DEFAULT POLICIES & RULES (ALIGNED WITH MIGRATION 026 DRAFT)
// ------------------------------------------------------------------------------

export const DEFAULT_STAFF_LEAVE_ROLE_POLICIES: StaffLeaveRolePolicy[] = [
  {
    roleCode: 'super_admin',
    isLeaveEnabled: true,
    canRequestOwnLeave: true,
    canBeScheduled: true,
    canApproveSubordinates: true,
    approverScope: 'global',
    targetRoles: ['super_admin', 'dispatch', 'leader', 'installer'],
    autoApproveOwnRequest: true,
    autoApproveDirectSchedule: true,
    canOverrideWoLeaveBlock: true,
    exemptAttendanceWhenApproved: true,
    annualLeaveQuotaDays: 12,
    notes: 'Otoritas global: auto-approve pribadi (audit log), approve lintas role, dan override blokir WO dengan alasan wajib.',
    updatedBy: 'System Default'
  },
  {
    roleCode: 'leader',
    isLeaveEnabled: true,
    canRequestOwnLeave: true,
    canBeScheduled: true,
    canApproveSubordinates: true,
    approverScope: 'contractor_area',
    targetRoles: ['installer'],
    autoApproveOwnRequest: false,
    autoApproveDirectSchedule: true,
    canOverrideWoLeaveBlock: false,
    exemptAttendanceWhenApproved: true,
    annualLeaveQuotaDays: 12,
    notes: 'Mengatur/approve jadwal libur & izin installer dalam cakupan kontraktor + area terdaftar; pengajuan pribadi disetujui Superadmin.',
    updatedBy: 'System Default'
  },
  {
    roleCode: 'dispatch',
    isLeaveEnabled: true,
    canRequestOwnLeave: true,
    canBeScheduled: true,
    canApproveSubordinates: false,
    approverScope: 'none',
    targetRoles: [],
    autoApproveOwnRequest: false,
    autoApproveDirectSchedule: false,
    canOverrideWoLeaveBlock: false,
    exemptAttendanceWhenApproved: true,
    annualLeaveQuotaDays: 12,
    notes: 'Pengajuan libur/izin pribadi melalui persetujuan Superadmin.',
    updatedBy: 'System Default'
  },
  {
    roleCode: 'installer',
    isLeaveEnabled: true,
    canRequestOwnLeave: true,
    canBeScheduled: true,
    canApproveSubordinates: false,
    approverScope: 'none',
    targetRoles: [],
    autoApproveOwnRequest: false,
    autoApproveDirectSchedule: false,
    canOverrideWoLeaveBlock: false,
    exemptAttendanceWhenApproved: true,
    annualLeaveQuotaDays: 12,
    notes: 'Pengajuan libur/izin/cuti/sakit pribadi melalui persetujuan Leader (scope contractor+area) atau Superadmin.',
    updatedBy: 'System Default'
  }
];

export const DEFAULT_GLOBAL_SCHEDULE_RULE: StaffLeaveScheduleRule = {
  id: 'rule_global_default',
  ruleName: 'Aturan Default Penjadwalan Otomatis Global',
  scopeType: 'global',
  roleCode: null,
  contractorId: null,
  contractorName: null,
  area: null,
  weeklyOffDays: 1,
  rotationMode: 'fixed',
  fixedWeekdays: [0],
  rotationCycleDays: 7,
  minActiveStaff: 1,
  maxConcurrentOff: 1,
  respectNationalHolidays: true,
  isActive: true,
  priority: 1000,
  notes: 'Default: 1 hari libur/minggu, mode tetap (dapat diubah ke rotasi oleh Superadmin), minimal 1 staff aktif dan maksimal 1 libur bersamaan per contractor/area.',
  updatedByName: 'System Default'
};

// ------------------------------------------------------------------------------
// WIB DATE & ERROR HELPERS
// ------------------------------------------------------------------------------

export function getJakartaDateWib(now: Date | number = new Date()): string {
  const d = typeof now === 'number' ? new Date(now) : now;
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(safe);
}

export function getJakartaYearWib(now: Date | number = new Date()): number {
  return Number(getJakartaDateWib(now).slice(0, 4)) || new Date().getUTCFullYear();
}

export function isValidWibDate(raw?: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2020 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function enumerateWibDates(startDate: string, endDate: string): string[] {
  if (!isValidWibDate(startDate) || !isValidWibDate(endDate) || endDate < startDate) {
    return [];
  }
  const [fy, fm, fd] = startDate.split('-').map(Number);
  const [ty, tm, td] = endDate.split('-').map(Number);
  const startMs = Date.UTC(fy, fm - 1, fd);
  const endMs = Date.UTC(ty, tm - 1, td);
  const dates: string[] = [];
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    const dt = new Date(ms);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
  }
  return dates;
}

export function getWibWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

export function getWibIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getWibDayIndex(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function isLeaveSchemaMissingError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || err.details || err.hint || '').toLowerCase();
  if (code === '42P01' || code === '42703' || code === '42883' || code === 'PGRST205' || code === 'PGRST204' || code === 'PGRST202') {
    return true;
  }
  return (
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist') && (
      msg.includes('staff_leave_') ||
      msg.includes('staff_work_schedules') ||
      msg.includes('staff_national_holidays') ||
      msg.includes('staff_notifications') ||
      msg.includes('morajaws_')
    )
  );
}

function schemaNotInitializedResult<T = any>(): ServiceResult<T> {
  return {
    success: false,
    statusCode: 503,
    code: 'SCHEMA_NOT_INITIALIZED',
    error: 'Skema Cuti, Jadwal Staf & Notifikasi (Migration 026) belum diterapkan di database PostgreSQL.'
  };
}

function dbUnavailableResult<T = any>(msg = 'Database authoritative tidak tersedia.'): ServiceResult<T> {
  return {
    success: false,
    statusCode: 503,
    code: 'DATABASE_UNAVAILABLE',
    error: msg
  };
}

// ------------------------------------------------------------------------------
// SCOPE & USER HELPERS
// ------------------------------------------------------------------------------

function normStr(val?: unknown): string {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isLeaderScopeVerified(
  actor: Pick<LeaveActor, 'contractorId' | 'contractor' | 'area'>
): boolean {
  return hasValidLeaderScopeCanonical({
    role: 'leader',
    contractorId: actor.contractorId,
    contractor: actor.contractor,
    area: actor.area
  });
}

export function doesStaffScopeMatch(
  actor: Pick<LeaveActor, 'contractorId' | 'contractor' | 'area'>,
  target: {
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
  }
): boolean {
  const contrOk = doesContractorScopeMatchCanonical({
    userContractorId: actor.contractorId,
    userContractorName: actor.contractor,
    targetContractorId: target.contractorId,
    targetContractorName: target.contractor
  });
  if (!contrOk) return false;

  // Fail-closed: contractor_area scope requires non-empty, unambiguous exact area match.
  return doesAreaScopeMatchCanonical(actor.area, target.area);
}

export function isInstallerRole(role?: string | null): boolean {
  return normStr(role) === 'installer';
}

export function canActorViewStaffSchedule(
  actor: Pick<LeaveActor, 'id' | 'role' | 'contractorId' | 'contractor' | 'area'>,
  target: {
    id: string;
    role?: string | null;
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
  }
): { allowed: boolean; statusCode?: number; code?: string; error?: string } {
  const actorRole = normStr(actor.role);
  if (actorRole === 'super_admin') {
    return { allowed: true };
  }
  if (actorRole === 'leader') {
    if (!isLeaderScopeVerified(actor)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Contractor atau Area Leader tidak dapat diverifikasi.'
      };
    }
    if (!isInstallerRole(target.role)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'TARGET_ROLE_OUT_OF_POLICY',
        error: 'Leader hanya dapat melihat jadwal staf installer dalam cakupannya.'
      };
    }
    if (!doesStaffScopeMatch(actor, target)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Staff target berada di luar cakupan kontraktor/area Leader.'
      };
    }
    return { allowed: true };
  }
  if (actor.id === target.id) {
    return { allowed: true };
  }
  return {
    allowed: false,
    statusCode: 403,
    code: 'FORBIDDEN_ROLE',
    error: 'Anda hanya dapat melihat jadwal pribadi Anda.'
  };
}

export function canActorManageStaffSchedule(
  actor: Pick<LeaveActor, 'id' | 'role' | 'contractorId' | 'contractor' | 'area'>,
  target: {
    id: string;
    role?: string | null;
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
  }
): { allowed: boolean; statusCode?: number; code?: string; error?: string } {
  const actorRole = normStr(actor.role);
  if (actorRole === 'super_admin') {
    if (isInstallerRole(target.role)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'INSTALLER_MANAGED_BY_LEADER',
        error: 'Jadwal Installer dikelola oleh Leader. Superadmin hanya memiliki akses lihat (READ ONLY).'
      };
    }
    return { allowed: true };
  }
  if (actorRole === 'leader') {
    if (!isInstallerRole(target.role)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'TARGET_ROLE_OUT_OF_POLICY',
        error: 'Leader hanya dapat mengelola jadwal staf installer dalam cakupannya.'
      };
    }
    if (!isLeaderScopeVerified(actor) || !doesStaffScopeMatch(actor, target)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Target staff berada di luar cakupan kontraktor/area Anda atau cakupan Leader belum terverifikasi.'
      };
    }
    return { allowed: true };
  }
  return {
    allowed: false,
    statusCode: 403,
    code: 'FORBIDDEN_ROLE',
    error: 'Hanya Superadmin atau Leader yang berwenang mengelola jadwal staff.'
  };
}

let lastMonotonicTsMs = 0;
function nextMonotonicNowIso(minAfterIso?: string | null): string {
  const parsedMin = minAfterIso ? Date.parse(minAfterIso) : 0;
  const minMs = Number.isFinite(parsedMin) ? parsedMin + 1 : 0;
  const nowMs = Date.now();
  const nextMs = Math.max(nowMs, lastMonotonicTsMs + 1, minMs);
  lastMonotonicTsMs = nextMs;
  return new Date(nextMs).toISOString();
}

export function ensureLocalLeaveContainers(ctx: LeaveBackendContext): void {
  if (!Array.isArray(ctx.localPolicies) || ctx.localPolicies.length === 0) {
    ctx.localPolicies = DEFAULT_STAFF_LEAVE_ROLE_POLICIES.map(p => ({ ...p, targetRoles: [...p.targetRoles] }));
  }
  if (!Array.isArray(ctx.localQuotas)) {
    ctx.localQuotas = [];
  }
  if (!Array.isArray(ctx.localScheduleRules) || ctx.localScheduleRules.length === 0) {
    ctx.localScheduleRules = [{ ...DEFAULT_GLOBAL_SCHEDULE_RULE, fixedWeekdays: [...DEFAULT_GLOBAL_SCHEDULE_RULE.fixedWeekdays] }];
  }
  if (!Array.isArray(ctx.localHolidays)) {
    ctx.localHolidays = [];
  }
  if (!Array.isArray(ctx.localLeaveRequests)) {
    ctx.localLeaveRequests = [];
  }
  if (!Array.isArray(ctx.localWorkSchedules)) {
    ctx.localWorkSchedules = [];
  }
  if (!Array.isArray(ctx.localNotifications)) {
    ctx.localNotifications = [];
  }
}

export type LeaveGroup = 1 | 2 | 3 | 4;
export type RosterCellCode = 'WORK' | 'OFF' | 'CUTI' | 'IZIN' | 'SAKIT';

export function parseLeaveGroup(val: unknown): LeaveGroup | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (Number.isInteger(num) && num >= 1 && num <= 4) {
    return num as LeaveGroup;
  }
  return null;
}

async function fetchActiveUsers(ctx: LeaveBackendContext): Promise<ServiceResult<any[]>> {
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult('Supabase client belum aktif.');
    const { data, error } = await client
      .from('users')
      .select('id, name, username, email, phone, role, contractor_id, contractor, area, active, is_deleted, is_archived, account_status, payload')
      .eq('is_deleted', false);
    if (error) {
      return { success: false, statusCode: 503, code: 'USERS_QUERY_FAILED', error: error.message };
    }
    return {
      success: true,
      data: (data || []).map((r: any) => {
        const payloadObj = r.payload && typeof r.payload === 'object' ? r.payload : {};
        return {
          id: String(r.id),
          name: String(r.name || r.username || r.id),
          username: String(r.username || ''),
          email: r.email || '',
          phone: r.phone || '',
          role: String(r.role || '').trim(),
          contractorId: r.contractor_id || null,
          contractor: r.contractor || null,
          area: r.area || null,
          active: r.active !== false && (r.account_status || 'active') === 'active',
          isArchived: Boolean(r.is_archived),
          isDeleted: Boolean(r.is_deleted),
          leaveGroup: parseLeaveGroup(payloadObj.leaveGroup ?? r.leave_group)
        };
      })
    };
  }
  if (ctx.isLocalJsonModeAllowed) {
    return {
      success: true,
      data: (ctx.localUsers || [])
        .filter(u => u && !u.isDeleted)
        .map(u => ({
          ...u,
          isArchived: Boolean(u.isArchived),
          leaveGroup: parseLeaveGroup(u.leaveGroup ?? u.payload?.leaveGroup)
        }))
    };
  }
  return dbUnavailableResult();
}

// ------------------------------------------------------------------------------
// ROW MAPPERS
// ------------------------------------------------------------------------------

function mapPolicyRow(r: any): StaffLeaveRolePolicy {
  return {
    roleCode: String(r.role_code || r.roleCode),
    isLeaveEnabled: Boolean(r.is_leave_enabled ?? r.isLeaveEnabled ?? true),
    canRequestOwnLeave: Boolean(r.can_request_own_leave ?? r.canRequestOwnLeave ?? true),
    canBeScheduled: Boolean(r.can_be_scheduled ?? r.canBeScheduled ?? true),
    canApproveSubordinates: Boolean(r.can_approve_subordinates ?? r.canApproveSubordinates ?? false),
    approverScope: (r.approver_scope || r.approverScope || 'none') as LeaveApproverScope,
    targetRoles: Array.isArray(r.target_roles || r.targetRoles) ? (r.target_roles || r.targetRoles).map(String) : [],
    autoApproveOwnRequest: Boolean(r.auto_approve_own_request ?? r.autoApproveOwnRequest ?? false),
    autoApproveDirectSchedule: Boolean(r.auto_approve_direct_schedule ?? r.autoApproveDirectSchedule ?? false),
    canOverrideWoLeaveBlock: Boolean(r.can_override_wo_leave_block ?? r.canOverrideWoLeaveBlock ?? false),
    exemptAttendanceWhenApproved: Boolean(r.exempt_attendance_when_approved ?? r.exemptAttendanceWhenApproved ?? true),
    annualLeaveQuotaDays: Number(r.annual_leave_quota_days ?? r.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA),
    notes: r.notes ?? null,
    updatedBy: r.updated_by ?? r.updatedBy ?? null,
    createdAt: r.created_at ?? r.createdAt,
    updatedAt: r.updated_at ?? r.updatedAt
  };
}

function mapQuotaRow(r: any): StaffLeaveQuota {
  return {
    id: String(r.id),
    userId: String(r.user_id || r.userId),
    quotaYear: Number(r.quota_year ?? r.quotaYear),
    annualQuotaDays: Number(r.annual_quota_days ?? r.annualQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA),
    carryOverDays: Number(r.carry_over_days ?? r.carryOverDays ?? 0),
    adjustmentDays: Number(r.adjustment_days ?? r.adjustmentDays ?? 0),
    usedDays: Number(r.used_days ?? r.usedDays ?? 0),
    notes: r.notes ?? null,
    updatedById: r.updated_by_id ?? r.updatedById ?? null,
    updatedByName: r.updated_by_name ?? r.updatedByName ?? null,
    createdAt: r.created_at ?? r.createdAt,
    updatedAt: r.updated_at ?? r.updatedAt
  };
}

function mapScheduleRuleRow(r: any): StaffLeaveScheduleRule {
  const rawWeekdays = r.fixed_weekdays ?? r.fixedWeekdays;
  const fixedWeekdays = Array.isArray(rawWeekdays)
    ? rawWeekdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6)
    : [];
  return {
    id: String(r.id),
    ruleName: String(r.rule_name || r.ruleName || ''),
    scopeType: (r.scope_type || r.scopeType || 'global') as ScheduleRuleScopeType,
    roleCode: r.role_code ?? r.roleCode ?? null,
    contractorId: r.contractor_id ?? r.contractorId ?? null,
    contractorName: r.contractor_name ?? r.contractorName ?? null,
    area: r.area ?? null,
    weeklyOffDays: Number(r.weekly_off_days ?? r.weeklyOffDays ?? 1),
    rotationMode: (r.rotation_mode || r.rotationMode || 'fixed') as RotationMode,
    fixedWeekdays,
    rotationCycleDays: Number(r.rotation_cycle_days ?? r.rotationCycleDays ?? 7),
    minActiveStaff: Number(r.min_active_staff ?? r.minActiveStaff ?? 1),
    maxConcurrentOff: Number(r.max_concurrent_off ?? r.maxConcurrentOff ?? 1),
    respectNationalHolidays: Boolean(r.respect_national_holidays ?? r.respectNationalHolidays ?? true),
    isActive: Boolean(r.is_active ?? r.isActive ?? true),
    priority: Number(r.priority ?? 100),
    notes: r.notes ?? null,
    updatedById: r.updated_by_id ?? r.updatedById ?? null,
    updatedByName: r.updated_by_name ?? r.updatedByName ?? null,
    createdAt: r.created_at ?? r.createdAt,
    updatedAt: r.updated_at ?? r.updatedAt
  };
}

function mapHolidayRow(r: any): StaffNationalHoliday {
  return {
    id: String(r.id),
    holidayDate: String(r.holiday_date || r.holidayDate),
    name: String(r.name || ''),
    holidayType: (r.holiday_type || r.holidayType || 'national_holiday') as HolidayType,
    isPaidLeave: Boolean(r.is_paid_leave ?? r.isPaidLeave ?? true),
    deductAnnualQuota: Boolean(r.deduct_annual_quota ?? r.deductAnnualQuota ?? false),
    isActive: Boolean(r.is_active ?? r.isActive ?? true),
    applicableRoles: Array.isArray(r.applicable_roles || r.applicableRoles)
      ? (r.applicable_roles || r.applicableRoles).map(String)
      : [],
    notes: r.notes ?? null,
    createdById: r.created_by_id ?? r.createdById ?? null,
    createdByName: r.created_by_name ?? r.createdByName ?? null,
    updatedById: r.updated_by_id ?? r.updatedById ?? null,
    updatedByName: r.updated_by_name ?? r.updatedByName ?? null,
    createdAt: r.created_at ?? r.createdAt,
    updatedAt: r.updated_at ?? r.updatedAt
  };
}

function mapLeaveRequestRow(r: any): StaffLeaveRequest {
  const startDate = String(r.start_date || r.startDate);
  const endDate = String(r.end_date || r.endDate);
  const totalDays =
    typeof r.total_days === 'number'
      ? r.total_days
      : typeof r.totalDays === 'number'
      ? r.totalDays
      : enumerateWibDates(startDate, endDate).length;
  return {
    id: String(r.id),
    userId: String(r.user_id || r.userId),
    userNameSnapshot: String(r.user_name_snapshot || r.userNameSnapshot || ''),
    userRoleSnapshot: String(r.user_role_snapshot || r.userRoleSnapshot || ''),
    contractorIdSnapshot: r.contractor_id_snapshot ?? r.contractorIdSnapshot ?? null,
    contractorSnapshot: r.contractor_snapshot ?? r.contractorSnapshot ?? null,
    areaSnapshot: r.area_snapshot ?? r.areaSnapshot ?? null,
    entrySource: (r.entry_source || r.entrySource || 'self_request') as LeaveEntrySource,
    leaveType: (r.leave_type || r.leaveType) as LeaveType,
    startDate,
    endDate,
    totalDays,
    quotaDeductedDays: Number(r.quota_deducted_days ?? r.quotaDeductedDays ?? 0),
    reason: String(r.reason || ''),
    status: (r.status || 'PENDING') as LeaveRequestStatus,
    submittedById: String(r.submitted_by_id || r.submittedById || ''),
    submittedByName: String(r.submitted_by_name || r.submittedByName || ''),
    submittedByRole: String(r.submitted_by_role || r.submittedByRole || ''),
    approverId: r.approver_id ?? r.approverId ?? null,
    approverName: r.approver_name ?? r.approverName ?? null,
    approverRole: r.approver_role ?? r.approverRole ?? null,
    approvedAt: r.approved_at ?? r.approvedAt ?? null,
    rejectedById: r.rejected_by_id ?? r.rejectedById ?? null,
    rejectedByName: r.rejected_by_name ?? r.rejectedByName ?? null,
    rejectedByRole: r.rejected_by_role ?? r.rejectedByRole ?? null,
    rejectedAt: r.rejected_at ?? r.rejectedAt ?? null,
    rejectionReason: r.rejection_reason ?? r.rejectionReason ?? null,
    cancelledById: r.cancelled_by_id ?? r.cancelledById ?? null,
    cancelledByName: r.cancelled_by_name ?? r.cancelledByName ?? null,
    cancelledByRole: r.cancelled_by_role ?? r.cancelledByRole ?? null,
    cancelledAt: r.cancelled_at ?? r.cancelledAt ?? null,
    cancellationReason: r.cancellation_reason ?? r.cancellationReason ?? null,
    autoApproved: Boolean(r.auto_approved ?? r.autoApproved ?? false),
    metadata: r.metadata && typeof r.metadata === 'object' ? r.metadata : {},
    createdAt: String(r.created_at || r.createdAt || new Date().toISOString()),
    updatedAt: String(r.updated_at || r.updatedAt || new Date().toISOString())
  };
}

function mapWorkScheduleRow(r: any): StaffWorkSchedule {
  return {
    id: String(r.id),
    requestId: String(r.request_id || r.requestId),
    userId: String(r.user_id || r.userId),
    scheduleDate: String(r.schedule_date || r.scheduleDate),
    leaveType: (r.leave_type || r.leaveType) as LeaveType,
    deductsQuota: Boolean(r.deducts_quota ?? r.deductsQuota ?? false),
    status: (r.status || 'APPROVED') as 'APPROVED' | 'CANCELLED' | 'SUPERSEDED',
    source: (r.source || 'leave_request') as 'auto' | 'leave_request' | 'leader_schedule' | 'admin_schedule',
    supersededByRequestId: r.superseded_by_request_id ?? r.supersededByRequestId ?? null,
    contractorIdSnapshot: r.contractor_id_snapshot ?? r.contractorIdSnapshot ?? null,
    contractorSnapshot: r.contractor_snapshot ?? r.contractorSnapshot ?? null,
    areaSnapshot: r.area_snapshot ?? r.areaSnapshot ?? null,
    notes: r.notes ?? null,
    approvedById: r.approved_by_id ?? r.approvedById ?? null,
    approvedByName: r.approved_by_name ?? r.approvedByName ?? null,
    approvedAt: r.approved_at ?? r.approvedAt ?? null,
    createdAt: r.created_at ?? r.createdAt,
    updatedAt: r.updated_at ?? r.updatedAt
  };
}

function mapNotificationRow(r: any): StaffNotification {
  return {
    id: String(r.id),
    userId: String(r.user_id || r.userId),
    notificationType: String(r.notification_type || r.notificationType || ''),
    severity: (r.severity || 'info') as NotificationSeverity,
    title: String(r.title || ''),
    message: String(r.message || ''),
    targetTab: r.target_tab ?? r.targetTab ?? null,
    entityType: r.entity_type ?? r.entityType ?? null,
    entityId: r.entity_id ?? r.entityId ?? null,
    actorId: r.actor_id ?? r.actorId ?? null,
    actorName: r.actor_name ?? r.actorName ?? null,
    actorRole: r.actor_role ?? r.actorRole ?? null,
    isRead: Boolean(r.is_read ?? r.isRead ?? false),
    readAt: r.read_at ?? r.readAt ?? null,
    isDismissed: Boolean(r.is_dismissed ?? r.isDismissed ?? false),
    dismissedAt: r.dismissed_at ?? r.dismissedAt ?? null,
    dedupeKey: r.dedupe_key ?? r.dedupeKey ?? null,
    metadata: r.metadata && typeof r.metadata === 'object' ? r.metadata : {},
    createdAt: String(r.created_at || r.createdAt || new Date().toISOString()),
    updatedAt: String(r.updated_at || r.updatedAt || new Date().toISOString())
  };
}

// ------------------------------------------------------------------------------
// 1. ROLE POLICIES
// ------------------------------------------------------------------------------

export async function listLeaveRolePolicies(
  ctx: LeaveBackendContext
): Promise<ServiceResult<StaffLeaveRolePolicy[]>> {
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult('Supabase client belum aktif.');
    const { data, error } = await client
      .from('staff_leave_role_policies')
      .select('*')
      .order('role_code', { ascending: true });
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'POLICY_QUERY_FAILED', error: error.message };
    }
    return { success: true, data: (data || []).map(mapPolicyRow) };
  }
  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    return {
      success: true,
      data: [...ctx.localPolicies!].sort((a, b) => a.roleCode.localeCompare(b.roleCode))
    };
  }
  return dbUnavailableResult();
}

export async function getLeaveRolePolicyForRole(
  ctx: LeaveBackendContext,
  roleCode: string
): Promise<ServiceResult<StaffLeaveRolePolicy | null>> {
  const cleanRole = normStr(roleCode);
  if (!cleanRole) return { success: true, data: null };
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult('Supabase client belum aktif.');
    const { data, error } = await client
      .from('staff_leave_role_policies')
      .select('*')
      .eq('role_code', cleanRole)
      .maybeSingle();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'POLICY_QUERY_FAILED', error: error.message };
    }
    return { success: true, data: data ? mapPolicyRow(data) : null };
  }
  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const found = ctx.localPolicies!.find(p => normStr(p.roleCode) === cleanRole) || null;
    return { success: true, data: found ? { ...found, targetRoles: [...found.targetRoles] } : null };
  }
  return dbUnavailableResult();
}

export async function updateLeaveRolePolicy(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  roleCode: string,
  patch: Partial<Omit<StaffLeaveRolePolicy, 'roleCode' | 'createdAt' | 'updatedAt'>>
): Promise<ServiceResult<StaffLeaveRolePolicy>> {
  if (normStr(actor.role) !== 'super_admin') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin yang dapat mengubah kebijakan role cuti & jadwal.' };
  }
  const cleanRole = normStr(roleCode);
  if (!cleanRole) {
    return { success: false, statusCode: 400, code: 'INVALID_ROLE_CODE', error: 'Kode role wajib diisi.' };
  }

  const existingRes = await getLeaveRolePolicyForRole(ctx, cleanRole);
  if (!existingRes.success) return existingRes as ServiceResult<StaffLeaveRolePolicy>;
  if (!existingRes.data) {
    return { success: false, statusCode: 404, code: 'POLICY_NOT_FOUND', error: `Kebijakan untuk role "${cleanRole}" tidak ditemukan.` };
  }

  const prev = existingRes.data;
  const nextApproverScope = (patch.approverScope ?? prev.approverScope) as LeaveApproverScope;
  const nextCanApproveSubordinates = patch.canApproveSubordinates ?? prev.canApproveSubordinates;
  if (!['none', 'contractor_area', 'global'].includes(nextApproverScope)) {
    return { success: false, statusCode: 400, code: 'INVALID_APPROVER_SCOPE', error: 'approverScope harus none, contractor_area, atau global.' };
  }
  if ((nextCanApproveSubordinates && nextApproverScope === 'none') || (!nextCanApproveSubordinates && nextApproverScope !== 'none')) {
    return {
      success: false,
      statusCode: 400,
      code: 'INCONSISTENT_APPROVER_SCOPE',
      error: 'approverScope harus konsisten dengan canApproveSubordinates.'
    };
  }

  const nextQuota = patch.annualLeaveQuotaDays !== undefined
    ? Number(patch.annualLeaveQuotaDays)
    : prev.annualLeaveQuotaDays;
  if (!Number.isInteger(nextQuota) || nextQuota < 0 || nextQuota > 365) {
    return { success: false, statusCode: 400, code: 'INVALID_ANNUAL_QUOTA', error: 'annualLeaveQuotaDays harus bilangan bulat antara 0 dan 365.' };
  }

  const nextTargetRoles = Array.isArray(patch.targetRoles)
    ? Array.from(new Set(patch.targetRoles.map(r => normStr(r)).filter(Boolean)))
    : prev.targetRoles;

  const nextPolicy: StaffLeaveRolePolicy = {
    ...prev,
    isLeaveEnabled: patch.isLeaveEnabled !== undefined ? Boolean(patch.isLeaveEnabled) : prev.isLeaveEnabled,
    canRequestOwnLeave: patch.canRequestOwnLeave !== undefined ? Boolean(patch.canRequestOwnLeave) : prev.canRequestOwnLeave,
    canBeScheduled: patch.canBeScheduled !== undefined ? Boolean(patch.canBeScheduled) : prev.canBeScheduled,
    canApproveSubordinates: nextCanApproveSubordinates,
    approverScope: nextApproverScope,
    targetRoles: nextTargetRoles,
    autoApproveOwnRequest: patch.autoApproveOwnRequest !== undefined ? Boolean(patch.autoApproveOwnRequest) : prev.autoApproveOwnRequest,
    autoApproveDirectSchedule: patch.autoApproveDirectSchedule !== undefined ? Boolean(patch.autoApproveDirectSchedule) : prev.autoApproveDirectSchedule,
    canOverrideWoLeaveBlock: patch.canOverrideWoLeaveBlock !== undefined ? Boolean(patch.canOverrideWoLeaveBlock) : prev.canOverrideWoLeaveBlock,
    exemptAttendanceWhenApproved: patch.exemptAttendanceWhenApproved !== undefined ? Boolean(patch.exemptAttendanceWhenApproved) : prev.exemptAttendanceWhenApproved,
    annualLeaveQuotaDays: nextQuota,
    notes: patch.notes !== undefined ? (patch.notes ? String(patch.notes).trim() : null) : prev.notes,
    updatedBy: actor.name || actor.username || actor.id,
    updatedAt: new Date().toISOString()
  };

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client
      .from('staff_leave_role_policies')
      .update({
        is_leave_enabled: nextPolicy.isLeaveEnabled,
        can_request_own_leave: nextPolicy.canRequestOwnLeave,
        can_be_scheduled: nextPolicy.canBeScheduled,
        can_approve_subordinates: nextPolicy.canApproveSubordinates,
        approver_scope: nextPolicy.approverScope,
        target_roles: nextPolicy.targetRoles,
        auto_approve_own_request: nextPolicy.autoApproveOwnRequest,
        auto_approve_direct_schedule: nextPolicy.autoApproveDirectSchedule,
        can_override_wo_leave_block: nextPolicy.canOverrideWoLeaveBlock,
        exempt_attendance_when_approved: nextPolicy.exemptAttendanceWhenApproved,
        annual_leave_quota_days: nextPolicy.annualLeaveQuotaDays,
        notes: nextPolicy.notes,
        updated_by: nextPolicy.updatedBy,
        updated_at: nextPolicy.updatedAt
      })
      .eq('role_code', cleanRole)
      .select('*')
      .single();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'POLICY_UPDATE_FAILED', error: error.message };
    }
    return { success: true, data: mapPolicyRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const idx = ctx.localPolicies!.findIndex(p => normStr(p.roleCode) === cleanRole);
    if (idx >= 0) ctx.localPolicies![idx] = nextPolicy;
    else ctx.localPolicies!.push(nextPolicy);
    ctx.saveLocalDb?.();
    return { success: true, data: nextPolicy };
  }
  return dbUnavailableResult();
}

// ------------------------------------------------------------------------------
// 2. NATIONAL HOLIDAYS
// ------------------------------------------------------------------------------

export async function listNationalHolidays(
  ctx: LeaveBackendContext,
  filters?: { year?: number; dateFrom?: string; dateTo?: string; includeInactive?: boolean }
): Promise<ServiceResult<StaffNationalHoliday[]>> {
  const dateFrom = filters?.dateFrom && isValidWibDate(filters.dateFrom)
    ? filters.dateFrom
    : filters?.year
    ? `${filters.year}-01-01`
    : undefined;
  const dateTo = filters?.dateTo && isValidWibDate(filters.dateTo)
    ? filters.dateTo
    : filters?.year
    ? `${filters.year}-12-31`
    : undefined;

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    let q = client.from('staff_national_holidays').select('*');
    if (!filters?.includeInactive) {
      q = q.eq('is_active', true);
    }
    if (dateFrom) q = q.gte('holiday_date', dateFrom);
    if (dateTo) q = q.lte('holiday_date', dateTo);
    const { data, error } = await q.order('holiday_date', { ascending: true });
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'HOLIDAYS_QUERY_FAILED', error: error.message };
    }
    return { success: true, data: (data || []).map(mapHolidayRow) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const list = ctx.localHolidays!.filter(h => {
      if (!filters?.includeInactive && !h.isActive) return false;
      if (dateFrom && h.holidayDate < dateFrom) return false;
      if (dateTo && h.holidayDate > dateTo) return false;
      return true;
    });
    list.sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
    return { success: true, data: list };
  }
  return dbUnavailableResult();
}

export async function upsertNationalHoliday(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    id?: string;
    holidayDate: string;
    name: string;
    holidayType?: HolidayType;
    isPaidLeave?: boolean;
    deductAnnualQuota?: boolean;
    isActive?: boolean;
    applicableRoles?: string[];
    notes?: string | null;
  }
): Promise<ServiceResult<StaffNationalHoliday>> {
  if (normStr(actor.role) !== 'super_admin') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin yang dapat mengelola daftar hari libur nasional.' };
  }
  const holidayDate = String(input.holidayDate || '').trim();
  const name = String(input.name || '').trim();
  const holidayType = (input.holidayType || 'national_holiday') as HolidayType;
  if (!isValidWibDate(holidayDate)) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE', error: 'Tanggal libur nasional wajib format YYYY-MM-DD.' };
  }
  if (!name) {
    return { success: false, statusCode: 400, code: 'INVALID_NAME', error: 'Nama hari libur nasional wajib diisi.' };
  }
  if (!VALID_HOLIDAY_TYPES.has(holidayType)) {
    return { success: false, statusCode: 400, code: 'INVALID_HOLIDAY_TYPE', error: 'Tipe hari libur tidak valid.' };
  }

  const nowIso = new Date().toISOString();
  const actorName = actor.name || actor.username || actor.id;
  const applicableRoles = Array.isArray(input.applicableRoles)
    ? Array.from(new Set(input.applicableRoles.map(r => normStr(r)).filter(Boolean)))
    : [];
  const isActive = input.isActive !== undefined ? Boolean(input.isActive) : true;
  const deductAnnualQuota = Boolean(input.deductAnnualQuota ?? false);
  const isPaidLeave = input.isPaidLeave !== undefined ? Boolean(input.isPaidLeave) : true;
  const cleanId = input.id && String(input.id).trim()
    ? String(input.id).trim()
    : `snh_${holidayDate.replace(/-/g, '')}_${crypto.randomBytes(4).toString('hex')}`;

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    if (input.id) {
      const { data, error } = await client
        .from('staff_national_holidays')
        .update({
          holiday_date: holidayDate,
          name,
          holiday_type: holidayType,
          is_paid_leave: isPaidLeave,
          deduct_annual_quota: deductAnnualQuota,
          is_active: isActive,
          applicable_roles: applicableRoles,
          notes: input.notes ? String(input.notes).trim() : null,
          updated_by_id: actor.id,
          updated_by_name: actorName,
          updated_at: nowIso
        })
        .eq('id', String(input.id).trim())
        .select('*')
        .maybeSingle();
      if (error) {
        if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
        if (error.code === '23505') {
          return { success: false, statusCode: 409, code: 'DUPLICATE_HOLIDAY_DATE', error: `Tanggal libur nasional ${holidayDate} sudah terdaftar aktif.` };
        }
        return { success: false, statusCode: 500, code: 'HOLIDAY_UPDATE_FAILED', error: error.message };
      }
      if (!data) {
        return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Hari libur nasional tidak ditemukan.' };
      }
      return { success: true, data: mapHolidayRow(data) };
    }

    const { data, error } = await client
      .from('staff_national_holidays')
      .insert({
        id: cleanId,
        holiday_date: holidayDate,
        name,
        holiday_type: holidayType,
        is_paid_leave: isPaidLeave,
        deduct_annual_quota: deductAnnualQuota,
        is_active: isActive,
        applicable_roles: applicableRoles,
        notes: input.notes ? String(input.notes).trim() : null,
        created_by_id: actor.id,
        created_by_name: actorName,
        updated_by_id: actor.id,
        updated_by_name: actorName,
        created_at: nowIso,
        updated_at: nowIso
      })
      .select('*')
      .single();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      if (error.code === '23505') {
        return { success: false, statusCode: 409, code: 'DUPLICATE_HOLIDAY_DATE', error: `Tanggal libur nasional ${holidayDate} sudah terdaftar aktif.` };
      }
      return { success: false, statusCode: 500, code: 'HOLIDAY_CREATE_FAILED', error: error.message };
    }
    return { success: true, data: mapHolidayRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const conflict = ctx.localHolidays!.find(
      h => h.isActive && isActive && h.holidayDate === holidayDate && h.id !== cleanId
    );
    if (conflict) {
      return { success: false, statusCode: 409, code: 'DUPLICATE_HOLIDAY_DATE', error: `Tanggal libur nasional ${holidayDate} sudah terdaftar aktif.` };
    }
    const idx = ctx.localHolidays!.findIndex(h => h.id === cleanId);
    const prev = idx >= 0 ? ctx.localHolidays![idx] : null;
    if (input.id && !prev) {
      return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Hari libur nasional tidak ditemukan.' };
    }
    const row: StaffNationalHoliday = {
      id: cleanId,
      holidayDate,
      name,
      holidayType,
      isPaidLeave,
      deductAnnualQuota,
      isActive,
      applicableRoles,
      notes: input.notes ? String(input.notes).trim() : null,
      createdById: prev?.createdById ?? actor.id,
      createdByName: prev?.createdByName ?? actorName,
      updatedById: actor.id,
      updatedByName: actorName,
      createdAt: prev?.createdAt ?? nowIso,
      updatedAt: nowIso
    };
    if (idx >= 0) ctx.localHolidays![idx] = row;
    else ctx.localHolidays!.push(row);
    ctx.saveLocalDb?.();
    return { success: true, data: row };
  }
  return dbUnavailableResult();
}

export async function deleteNationalHoliday(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  id: string
): Promise<ServiceResult<StaffNationalHoliday>> {
  if (normStr(actor.role) !== 'super_admin') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin yang dapat menonaktifkan hari libur nasional.' };
  }
  const cleanId = String(id || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID hari libur wajib diisi.' };

  const nowIso = new Date().toISOString();
  const actorName = actor.name || actor.username || actor.id;

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client
      .from('staff_national_holidays')
      .update({
        is_active: false,
        updated_by_id: actor.id,
        updated_by_name: actorName,
        updated_at: nowIso
      })
      .eq('id', cleanId)
      .select('*')
      .maybeSingle();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'HOLIDAY_DELETE_FAILED', error: error.message };
    }
    if (!data) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Hari libur nasional tidak ditemukan.' };
    return { success: true, data: mapHolidayRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const found = ctx.localHolidays!.find(h => h.id === cleanId);
    if (!found) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Hari libur nasional tidak ditemukan.' };
    found.isActive = false;
    found.updatedById = actor.id;
    found.updatedByName = actorName;
    found.updatedAt = nowIso;
    ctx.saveLocalDb?.();
    return { success: true, data: found };
  }
  return dbUnavailableResult();
}

// ------------------------------------------------------------------------------
// 3. SCHEDULE RULES (AUTO-GENERATE CONFIG & WEEKLY OFF-DAYS)
// ------------------------------------------------------------------------------

export async function listScheduleRules(
  ctx: LeaveBackendContext,
  filters?: { includeInactive?: boolean }
): Promise<ServiceResult<StaffLeaveScheduleRule[]>> {
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    let q = client.from('staff_leave_schedule_rules').select('*');
    if (!filters?.includeInactive) {
      q = q.eq('is_active', true);
    }
    const { data, error } = await q.order('priority', { ascending: true }).order('created_at', { ascending: true });
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'RULES_QUERY_FAILED', error: error.message };
    }
    return { success: true, data: (data || []).map(mapScheduleRuleRow) };
  }
  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const list = ctx.localScheduleRules!.filter(r => filters?.includeInactive || r.isActive);
    list.sort((a, b) => a.priority - b.priority);
    return { success: true, data: list };
  }
  return dbUnavailableResult();
}

export async function upsertScheduleRule(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    id?: string;
    ruleName: string;
    scopeType?: ScheduleRuleScopeType;
    roleCode?: string | null;
    contractorId?: string | null;
    contractorName?: string | null;
    area?: string | null;
    weeklyOffDays?: number;
    rotationMode?: RotationMode;
    fixedWeekdays?: number[];
    rotationCycleDays?: number;
    minActiveStaff?: number;
    maxConcurrentOff?: number;
    respectNationalHolidays?: boolean;
    isActive?: boolean;
    priority?: number;
    notes?: string | null;
  }
): Promise<ServiceResult<StaffLeaveScheduleRule>> {
  if (normStr(actor.role) !== 'super_admin') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin yang dapat mengatur aturan jadwal otomatis.' };
  }
  const ruleName = String(input.ruleName || '').trim();
  if (!ruleName) {
    return { success: false, statusCode: 400, code: 'INVALID_RULE_NAME', error: 'Nama aturan wajib diisi.' };
  }
  const scopeType = (input.scopeType || 'global') as ScheduleRuleScopeType;
  if (!['global', 'role', 'contractor', 'contractor_area'].includes(scopeType)) {
    return { success: false, statusCode: 400, code: 'INVALID_SCOPE_TYPE', error: 'scopeType aturan tidak valid.' };
  }
  const roleCode = input.roleCode ? normStr(input.roleCode) : null;
  if (roleCode === 'installer') {
    return {
      success: false,
      statusCode: 403,
      code: 'INSTALLER_MANAGED_BY_LEADER',
      error: 'Konfigurasi rotasi OFF khusus Installer merupakan kewenangan Leader sesuai cakupan.'
    };
  }
  const contractorId = input.contractorId ? String(input.contractorId).trim() : null;
  const contractorName = input.contractorName ? String(input.contractorName).trim() : null;
  const area = input.area ? String(input.area).trim() : null;

  if (scopeType === 'role' && !roleCode) {
    return { success: false, statusCode: 400, code: 'INVALID_RULE_SCOPE', error: 'roleCode wajib diisi untuk scope role.' };
  }
  if (scopeType === 'contractor' && !contractorId && !contractorName) {
    return { success: false, statusCode: 400, code: 'INVALID_RULE_SCOPE', error: 'contractorId atau contractorName wajib diisi.' };
  }
  if (scopeType === 'contractor_area' && ((!contractorId && !contractorName) || !area)) {
    return { success: false, statusCode: 400, code: 'INVALID_RULE_SCOPE', error: 'contractor dan area wajib diisi untuk scope contractor_area.' };
  }

  const weeklyOffDays = Number(input.weeklyOffDays ?? 1);
  if (!Number.isInteger(weeklyOffDays) || weeklyOffDays < 0 || weeklyOffDays > 7) {
    return { success: false, statusCode: 400, code: 'INVALID_WEEKLY_OFF', error: 'weeklyOffDays harus bilangan bulat 0-7.' };
  }
  const rotationMode = (input.rotationMode || 'fixed') as RotationMode;
  if (rotationMode !== 'fixed' && rotationMode !== 'rotating') {
    return { success: false, statusCode: 400, code: 'INVALID_ROTATION_MODE', error: 'rotationMode harus fixed atau rotating.' };
  }
  const fixedWeekdays = Array.isArray(input.fixedWeekdays)
    ? Array.from(new Set(input.fixedWeekdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))).sort((a, b) => a - b)
    : (rotationMode === 'fixed' && weeklyOffDays > 0 ? [0] : []);
  const rotationCycleDays = Number(input.rotationCycleDays ?? 7);
  if (!Number.isInteger(rotationCycleDays) || rotationCycleDays < 1 || rotationCycleDays > 31) {
    return { success: false, statusCode: 400, code: 'INVALID_CYCLE_DAYS', error: 'rotationCycleDays harus 1-31.' };
  }
  const minActiveStaff = Number(input.minActiveStaff ?? 1);
  const maxConcurrentOff = Number(input.maxConcurrentOff ?? 1);
  if (!Number.isInteger(minActiveStaff) || minActiveStaff < 0 || minActiveStaff > 1000) {
    return { success: false, statusCode: 400, code: 'INVALID_MIN_ACTIVE', error: 'minActiveStaff tidak valid.' };
  }
  if (!Number.isInteger(maxConcurrentOff) || maxConcurrentOff < 0 || maxConcurrentOff > 1000) {
    return { success: false, statusCode: 400, code: 'INVALID_MAX_CONCURRENT', error: 'maxConcurrentOff tidak valid.' };
  }

  const priority = Number(input.priority ?? (scopeType === 'global' ? 1000 : 100));
  const respectNationalHolidays = input.respectNationalHolidays !== undefined ? Boolean(input.respectNationalHolidays) : true;
  const isActive = input.isActive !== undefined ? Boolean(input.isActive) : true;
  const nowIso = new Date().toISOString();
  const actorName = actor.name || actor.username || actor.id;
  const cleanId = input.id && String(input.id).trim()
    ? String(input.id).trim()
    : `rule_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    if (input.id && String(input.id).trim()) {
      const { data: existingRuleRow } = await client
        .from('staff_leave_schedule_rules')
        .select('id, role_code')
        .eq('id', cleanId)
        .maybeSingle();
      if (existingRuleRow && normStr(existingRuleRow.role_code) === 'installer') {
        return {
          success: false,
          statusCode: 403,
          code: 'INSTALLER_MANAGED_BY_LEADER',
          error: 'Aturan jadwal khusus Installer tidak dapat diubah oleh Superadmin.'
        };
      }
    }
    const payload = {
      id: cleanId,
      rule_name: ruleName,
      scope_type: scopeType,
      role_code: roleCode,
      contractor_id: contractorId,
      contractor_name: contractorName,
      area,
      weekly_off_days: weeklyOffDays,
      rotation_mode: rotationMode,
      fixed_weekdays: fixedWeekdays,
      rotation_cycle_days: rotationCycleDays,
      min_active_staff: minActiveStaff,
      max_concurrent_off: maxConcurrentOff,
      respect_national_holidays: respectNationalHolidays,
      is_active: isActive,
      priority: Number.isInteger(priority) && priority >= 0 ? priority : 100,
      notes: input.notes ? String(input.notes).trim() : null,
      updated_by_id: actor.id,
      updated_by_name: actorName,
      updated_at: nowIso
    };
    const { data, error } = await client
      .from('staff_leave_schedule_rules')
      .upsert(payload, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'RULE_SAVE_FAILED', error: error.message };
    }
    return { success: true, data: mapScheduleRuleRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const idx = ctx.localScheduleRules!.findIndex(r => r.id === cleanId);
    const prev = idx >= 0 ? ctx.localScheduleRules![idx] : null;
    if (prev && normStr(prev.roleCode) === 'installer') {
      return {
        success: false,
        statusCode: 403,
        code: 'INSTALLER_MANAGED_BY_LEADER',
        error: 'Aturan jadwal khusus Installer tidak dapat diubah oleh Superadmin.'
      };
    }
    const row: StaffLeaveScheduleRule = {
      id: cleanId,
      ruleName,
      scopeType,
      roleCode,
      contractorId,
      contractorName,
      area,
      weeklyOffDays,
      rotationMode,
      fixedWeekdays,
      rotationCycleDays,
      minActiveStaff,
      maxConcurrentOff,
      respectNationalHolidays,
      isActive,
      priority: Number.isInteger(priority) && priority >= 0 ? priority : 100,
      notes: input.notes ? String(input.notes).trim() : null,
      updatedById: actor.id,
      updatedByName: actorName,
      createdAt: prev?.createdAt ?? nowIso,
      updatedAt: nowIso
    };
    if (idx >= 0) ctx.localScheduleRules![idx] = row;
    else ctx.localScheduleRules!.push(row);
    ctx.saveLocalDb?.();
    return { success: true, data: row };
  }
  return dbUnavailableResult();
}

export async function deleteScheduleRule(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  id: string
): Promise<ServiceResult<StaffLeaveScheduleRule>> {
  if (normStr(actor.role) !== 'super_admin') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin yang dapat menonaktifkan aturan jadwal.' };
  }
  const cleanId = String(id || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID aturan wajib diisi.' };
  if (cleanId === 'rule_global_default') {
    return { success: false, statusCode: 400, code: 'CANNOT_DELETE_GLOBAL_DEFAULT', error: 'Aturan global default tidak dapat dihapus; silakan ubah parameternya.' };
  }
  const nowIso = new Date().toISOString();
  const actorName = actor.name || actor.username || actor.id;

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data: existingRule } = await client
      .from('staff_leave_schedule_rules')
      .select('id, role_code')
      .eq('id', cleanId)
      .maybeSingle();
    if (existingRule && normStr(existingRule.role_code) === 'installer') {
      return {
        success: false,
        statusCode: 403,
        code: 'INSTALLER_MANAGED_BY_LEADER',
        error: 'Aturan jadwal khusus Installer tidak dapat dinonaktifkan oleh Superadmin.'
      };
    }
    const { data, error } = await client
      .from('staff_leave_schedule_rules')
      .update({
        is_active: false,
        updated_by_id: actor.id,
        updated_by_name: actorName,
        updated_at: nowIso
      })
      .eq('id', cleanId)
      .select('*')
      .maybeSingle();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'RULE_DELETE_FAILED', error: error.message };
    }
    if (!data) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Aturan jadwal tidak ditemukan.' };
    return { success: true, data: mapScheduleRuleRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const found = ctx.localScheduleRules!.find(r => r.id === cleanId);
    if (!found) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Aturan jadwal tidak ditemukan.' };
    if (normStr(found.roleCode) === 'installer') {
      return {
        success: false,
        statusCode: 403,
        code: 'INSTALLER_MANAGED_BY_LEADER',
        error: 'Aturan jadwal khusus Installer tidak dapat dinonaktifkan oleh Superadmin.'
      };
    }
    found.isActive = false;
    found.updatedById = actor.id;
    found.updatedByName = actorName;
    found.updatedAt = nowIso;
    ctx.saveLocalDb?.();
    return { success: true, data: found };
  }
  return dbUnavailableResult();
}

export function resolveRuleForUser(
  rules: StaffLeaveScheduleRule[],
  user: { role?: string | null; contractorId?: string | null; contractor?: string | null; area?: string | null }
): StaffLeaveScheduleRule {
  const rank: Record<ScheduleRuleScopeType, number> = {
    contractor_area: 1,
    contractor: 2,
    role: 3,
    global: 4
  };
  const matching = (rules || [])
    .filter(r => {
      if (!r.isActive) return false;
      if (r.scopeType === 'contractor_area') {
        return doesContractorScopeMatchCanonical({
          userContractorId: r.contractorId,
          userContractorName: r.contractorName,
          targetContractorId: user.contractorId,
          targetContractorName: user.contractor
        }) && doesAreaScopeMatchCanonical(r.area, user.area);
      }
      if (r.scopeType === 'contractor') {
        return doesContractorScopeMatchCanonical({
          userContractorId: r.contractorId,
          userContractorName: r.contractorName,
          targetContractorId: user.contractorId,
          targetContractorName: user.contractor
        });
      }
      if (r.scopeType === 'role') {
        return normStr(r.roleCode) === normStr(user.role);
      }
      return true;
    })
    .sort((a, b) => {
      if (rank[a.scopeType] !== rank[b.scopeType]) return rank[a.scopeType] - rank[b.scopeType];
      return a.priority - b.priority;
    });

  return matching[0] || DEFAULT_GLOBAL_SCHEDULE_RULE;
}

// ------------------------------------------------------------------------------
// 4. CUTI-ONLY QUOTA CALCULATION & QUOTA LEDGER
// ------------------------------------------------------------------------------

export interface CutiDeductionBreakdown {
  totalCalendarDays: number;
  deductibleDays: number;
  excludedHolidayDates: string[];
  excludedAutoScheduleDates: string[];
  excludedWeeklyOffDates: string[];
  perYearCounts: Record<number, number>;
  deductibleDates: string[];
}

export function isNationalHolidayApplicableToRole(
  holiday: Pick<StaffNationalHoliday, 'isActive' | 'holidayDate' | 'deductAnnualQuota' | 'applicableRoles'>,
  roleCode?: string | null
): boolean {
  if (!holiday.isActive) return false;
  if (!Array.isArray(holiday.applicableRoles) || holiday.applicableRoles.length === 0) {
    return true;
  }
  const cleanRole = normStr(roleCode);
  return holiday.applicableRoles.some(r => normStr(r) === cleanRole);
}

export function isFixedWeeklyOffDay(rule: StaffLeaveScheduleRule, dateStr: string): boolean {
  if (!rule || rule.weeklyOffDays <= 0) return false;
  if (rule.rotationMode !== 'fixed') return false;
  if (!Array.isArray(rule.fixedWeekdays) || rule.fixedWeekdays.length === 0) return false;
  const dow = getWibWeekday(dateStr);
  return rule.fixedWeekdays.includes(dow);
}

/**
 * STRICT QUOTA RULE:
 * - ONLY `leaveType === 'CUTI'` deducts `staff_leave_quotas`.
 * - `SAKIT`, `IZIN`, `LIBUR` NEVER deduct quota (0 days).
 * - Days do NOT deduct quota when ANY holds:
 *   1) Active national holiday (`deductAnnualQuota === false`) applicable to user's role, OR
 *   2) Existing `APPROVED` `staff_work_schedules` row with `source === 'auto'` for that date, OR
 *   3) Fixed weekly off-day (`rotationMode === 'fixed'`, `weeklyOffDays > 0`, weekday in `fixedWeekdays`).
 */
export function calculateCutiDeductionBreakdown(params: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  user: { id: string; role?: string | null; contractorId?: string | null; contractor?: string | null; area?: string | null };
  rules: StaffLeaveScheduleRule[];
  holidays: StaffNationalHoliday[];
  existingSchedules?: Array<{ scheduleDate: string; status: string; source?: string | null }>;
}): CutiDeductionBreakdown {
  const allDates = enumerateWibDates(params.startDate, params.endDate);
  if (params.leaveType !== 'CUTI') {
    return {
      totalCalendarDays: allDates.length,
      deductibleDays: 0,
      excludedHolidayDates: [],
      excludedAutoScheduleDates: [],
      excludedWeeklyOffDates: [],
      perYearCounts: {},
      deductibleDates: []
    };
  }

  const rule = resolveRuleForUser(params.rules, params.user);
  const holidayByDate = new Map<string, StaffNationalHoliday>();
  for (const h of params.holidays || []) {
    if (isNationalHolidayApplicableToRole(h, params.user.role) && !h.deductAnnualQuota) {
      holidayByDate.set(h.holidayDate, h);
    }
  }

  const autoScheduleDateSet = new Set<string>();
  for (const s of params.existingSchedules || []) {
    if (s.status === 'APPROVED' && s.source === 'auto' && s.scheduleDate) {
      autoScheduleDateSet.add(s.scheduleDate);
    }
  }

  const excludedHolidayDates: string[] = [];
  const excludedAutoScheduleDates: string[] = [];
  const excludedWeeklyOffDates: string[] = [];
  const deductibleDates: string[] = [];
  const perYearCounts: Record<number, number> = {};

  for (const dateStr of allDates) {
    if (holidayByDate.has(dateStr)) {
      excludedHolidayDates.push(dateStr);
      continue;
    }
    if (autoScheduleDateSet.has(dateStr)) {
      excludedAutoScheduleDates.push(dateStr);
      continue;
    }
    if (isFixedWeeklyOffDay(rule, dateStr)) {
      excludedWeeklyOffDates.push(dateStr);
      continue;
    }
    deductibleDates.push(dateStr);
    const yr = Number(dateStr.slice(0, 4));
    perYearCounts[yr] = (perYearCounts[yr] || 0) + 1;
  }

  return {
    totalCalendarDays: allDates.length,
    deductibleDays: deductibleDates.length,
    excludedHolidayDates,
    excludedAutoScheduleDates,
    excludedWeeklyOffDates,
    perYearCounts,
    deductibleDates
  };
}

export async function previewCutiDeductionForUser(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    userId?: string;
    leaveType: LeaveType;
    startDate: string;
    endDate: string;
  }
): Promise<ServiceResult<CutiDeductionBreakdown>> {
  const actorId = String(actor?.id || '').trim();
  if (!actorId) {
    return { success: false, statusCode: 401, code: 'UNAUTHORIZED', error: 'Sesi operator tidak valid.' };
  }

  const leaveType = String(input.leaveType || '').trim().toUpperCase() as LeaveType;
  const startDate = String(input.startDate || '').trim();
  const endDate = String(input.endDate || startDate).trim();
  if (!VALID_LEAVE_TYPES.has(leaveType)) {
    return { success: false, statusCode: 400, code: 'INVALID_LEAVE_TYPE', error: 'Tipe pengajuan tidak valid.' };
  }
  if (!isValidWibDate(startDate) || !isValidWibDate(endDate) || endDate < startDate) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE_RANGE', error: 'Rentang tanggal tidak valid.' };
  }
  if (enumerateWibDates(startDate, endDate).length - 1 > MAX_LEAVE_SPAN_DAYS) {
    return { success: false, statusCode: 400, code: 'DATE_RANGE_TOO_LONG', error: `Rentang maksimal ${MAX_LEAVE_SPAN_DAYS + 1} hari.` };
  }

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const activeUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);

  // Authoritative actor lookup from server user records (never trust body role/scope)
  const actorUser = activeUsers.find(u => u.id === actorId);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }

  const requestedTargetId = String(input.userId || '').trim() || actorUser.id;
  const isSelfPreview = requestedTargetId === actorUser.id;
  let targetUser = actorUser;

  if (!isSelfPreview) {
    const actorPolRes = await getLeaveRolePolicyForRole(ctx, actorUser.role);
    if (!actorPolRes.success) return actorPolRes as any;
    const actorPolicy = actorPolRes.data;
    if (!actorPolicy || !actorPolicy.isLeaveEnabled) {
      return { success: false, statusCode: 403, code: 'ROLE_POLICY_DISABLED', error: 'Kebijakan cuti untuk role Anda tidak aktif.' };
    }
    if (!actorPolicy.canApproveSubordinates || actorPolicy.approverScope === 'none') {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Anda tidak memiliki izin melihat pratinjau cuti staf lain.' };
    }
    if (normStr(actorUser.role) === 'leader' && !isLeaderScopeVerified(actorUser)) {
      return {
        success: false,
        statusCode: 403,
        code: 'LEADER_SCOPE_INCOMPLETE',
        error: 'Cakupan kontraktor atau area Leader belum lengkap untuk melihat pratinjau cuti staf lain.'
      };
    }

    const foundTarget = activeUsers.find(u => u.id === requestedTargetId);
    if (!foundTarget) {
      return { success: false, statusCode: 404, code: 'USER_NOT_FOUND', error: 'User tidak ditemukan.' };
    }

    const targetRoleAllowed = (actorPolicy.targetRoles || []).some(r => normStr(r) === normStr(foundTarget.role));
    if (!targetRoleAllowed) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Role staf target di luar cakupan kebijakan approver Anda.' };
    }

    if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, foundTarget)) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Staf target berada di luar cakupan kontraktor/area Anda.' };
    }

    targetUser = foundTarget;
  }

  const [rulesRes, holRes, schedMapRes] = await Promise.all([
    listScheduleRules(ctx),
    listNationalHolidays(ctx, { dateFrom: startDate, dateTo: endDate }),
    getLeaveSchedulesMapForRange(ctx, [targetUser.id], startDate, endDate)
  ]);

  if (!rulesRes.success) return rulesRes as any;
  if (!holRes.success) return holRes as any;
  if (schedMapRes.schemaMissing) return schemaNotInitializedResult();

  const breakdown = calculateCutiDeductionBreakdown({
    leaveType,
    startDate,
    endDate,
    user: targetUser,
    rules: rulesRes.data || [],
    holidays: holRes.data || [],
    existingSchedules: schedMapRes.schedules || []
  });
  return { success: true, data: breakdown };
}

export async function listStaffQuotas(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  filters?: { year?: number; userId?: string; contractor?: string; area?: string }
): Promise<ServiceResult<Array<StaffLeaveQuota & {
  userName: string;
  userRole: string;
  contractor: string;
  area: string;
  totalAllowedDays: number;
  remainingDays: number;
  isDefaultRow: boolean;
}>>> {
  const year = filters?.year && Number.isInteger(filters.year) ? filters.year : getJakartaYearWib();
  const actorRole = normStr(actor.role);

  const [usersRes, policiesRes] = await Promise.all([
    fetchActiveUsers(ctx),
    listLeaveRolePolicies(ctx)
  ]);
  if (!usersRes.success) return usersRes as any;
  if (!policiesRes.success) return policiesRes as any;

  const policyMap = new Map<string, StaffLeaveRolePolicy>();
  for (const p of policiesRes.data || []) policyMap.set(normStr(p.roleCode), p);

  let quotasRaw: StaffLeaveQuota[] = [];
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client
      .from('staff_leave_quotas')
      .select('*')
      .eq('quota_year', year);
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'QUOTA_QUERY_FAILED', error: error.message };
    }
    quotasRaw = (data || []).map(mapQuotaRow);
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    quotasRaw = ctx.localQuotas!.filter(q => q.quotaYear === year);
  } else {
    return dbUnavailableResult();
  }

  const quotaByUser = new Map<string, StaffLeaveQuota>();
  for (const q of quotasRaw) quotaByUser.set(q.userId, q);

  const authoritativeActor = (usersRes.data || []).find(u => u.id === actor.id && u.active) || null;
  const leaderVerified =
    actorRole === 'leader' && authoritativeActor ? isLeaderScopeVerified(authoritativeActor) : false;

  const scopedUsers = (usersRes.data || []).filter(u => {
    if (!u || !u.active || u.isDeleted || u.isArchived) return false;
    if (filters?.userId && u.id !== filters.userId) return false;
    if (actorRole === 'super_admin') {
      if (filters?.contractor && !doesContractorScopeMatchCanonical({
        userContractorName: filters.contractor,
        targetContractorId: u.contractorId,
        targetContractorName: u.contractor
      })) return false;
      if (filters?.area && !doesAreaScopeMatchCanonical(filters.area, u.area)) return false;
      return true;
    }
    if (actorRole === 'leader') {
      if (u.id === actor.id) return true;
      if (!leaderVerified || !authoritativeActor) return false;
      return normStr(u.role) === 'installer' && doesStaffScopeMatch(authoritativeActor, u);
    }
    return u.id === actor.id;
  });

  const rows = scopedUsers.map(u => {
    const q = quotaByUser.get(u.id);
    const pol = policyMap.get(normStr(u.role));
    const defaultQuota = pol?.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA;
    const annualQuotaDays = q ? q.annualQuotaDays : defaultQuota;
    const carryOverDays = q ? q.carryOverDays : 0;
    const adjustmentDays = q ? q.adjustmentDays : 0;
    const usedDays = q ? q.usedDays : 0;
    const totalAllowedDays = annualQuotaDays + carryOverDays + adjustmentDays;
    const remainingDays = Math.max(0, totalAllowedDays - usedDays);

    return {
      id: q ? q.id : `default_${u.id}_${year}`,
      userId: u.id,
      quotaYear: year,
      annualQuotaDays,
      carryOverDays,
      adjustmentDays,
      usedDays,
      notes: q?.notes ?? null,
      updatedById: q?.updatedById ?? null,
      updatedByName: q?.updatedByName ?? null,
      createdAt: q?.createdAt,
      updatedAt: q?.updatedAt,
      userName: u.name,
      userRole: u.role,
      contractor: String(u.contractor || ''),
      area: String(u.area || ''),
      totalAllowedDays,
      remainingDays,
      isDefaultRow: !q
    };
  });

  rows.sort((a, b) => a.userName.localeCompare(b.userName, 'id-ID'));
  return { success: true, data: rows };
}

export async function upsertStaffQuota(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  targetUserId: string,
  input: {
    quotaYear?: number;
    annualQuotaDays?: number;
    carryOverDays?: number;
    adjustmentDays?: number;
    notes?: string | null;
  }
): Promise<ServiceResult<StaffLeaveQuota>> {
  if (normStr(actor.role) !== 'super_admin') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin yang dapat mengatur kuota cuti tahunan staff.' };
  }
  const cleanUserId = String(targetUserId || '').trim();
  if (!cleanUserId) return { success: false, statusCode: 400, code: 'INVALID_USER_ID', error: 'User ID staff wajib diisi.' };

  const quotaYear = Number(input.quotaYear ?? getJakartaYearWib());
  if (!Number.isInteger(quotaYear) || quotaYear < 2020 || quotaYear > 2100) {
    return { success: false, statusCode: 400, code: 'INVALID_QUOTA_YEAR', error: 'Tahun kuota tidak valid.' };
  }

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const targetUser = (usersRes.data || []).find(u => u.id === cleanUserId);
  if (!targetUser) {
    return { success: false, statusCode: 404, code: 'TARGET_USER_NOT_FOUND', error: 'Staff tidak ditemukan atau sudah dihapus.' };
  }

  const polRes = await getLeaveRolePolicyForRole(ctx, targetUser.role);
  const defaultQuota = polRes.data?.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA;

  const annualQuotaDays = Number(input.annualQuotaDays ?? defaultQuota);
  const carryOverDays = Number(input.carryOverDays ?? 0);
  const adjustmentDays = Number(input.adjustmentDays ?? 0);
  if (!Number.isInteger(annualQuotaDays) || annualQuotaDays < 0 || annualQuotaDays > 365) {
    return { success: false, statusCode: 400, code: 'INVALID_ANNUAL_QUOTA', error: 'annualQuotaDays harus 0-365.' };
  }
  if (!Number.isInteger(carryOverDays) || carryOverDays < 0 || carryOverDays > 365) {
    return { success: false, statusCode: 400, code: 'INVALID_CARRY_OVER', error: 'carryOverDays harus 0-365.' };
  }
  if (!Number.isInteger(adjustmentDays) || adjustmentDays < -365 || adjustmentDays > 365) {
    return { success: false, statusCode: 400, code: 'INVALID_ADJUSTMENT', error: 'adjustmentDays harus -365 sampai 365.' };
  }

  const nowIso = new Date().toISOString();
  const actorName = actor.name || actor.username || actor.id;
  const deterministicId = `slq_${crypto.createHash('md5').update(`${cleanUserId}:${quotaYear}`).digest('hex').slice(0, 18)}`;

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data: existing } = await client
      .from('staff_leave_quotas')
      .select('*')
      .eq('user_id', cleanUserId)
      .eq('quota_year', quotaYear)
      .maybeSingle();

    const currentUsed = existing ? Number(existing.used_days || 0) : 0;
    if (annualQuotaDays + carryOverDays + adjustmentDays < currentUsed) {
      return {
        success: false,
        statusCode: 409,
        code: 'QUOTA_BELOW_USED_DAYS',
        error: `Total kuota (${annualQuotaDays + carryOverDays + adjustmentDays} hari) tidak boleh lebih kecil dari CUTI yang sudah terpakai (${currentUsed} hari).`
      };
    }

    // NOTE: Read-then-write TOCTOU window remains here until atomic RPC
    // morajaws_upsert_staff_leave_quota_tx (drafts/029_p0_quota_rpc.DRAFT.sql) is approved and applied.
    // Never send used_days from the read result so concurrent leave approvals cannot be overwritten.
    const upsertPayload = {
      id: existing?.id || deterministicId,
      user_id: cleanUserId,
      quota_year: quotaYear,
      annual_quota_days: annualQuotaDays,
      carry_over_days: carryOverDays,
      adjustment_days: adjustmentDays,
      notes: input.notes !== undefined ? (input.notes ? String(input.notes).trim() : null) : existing?.notes ?? null,
      updated_by_id: actor.id,
      updated_by_name: actorName,
      updated_at: nowIso
    };
    const { data, error } = await client
      .from('staff_leave_quotas')
      .upsert(upsertPayload, { onConflict: 'user_id,quota_year' })
      .select('*')
      .single();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'QUOTA_SAVE_FAILED', error: error.message };
    }
    return { success: true, data: mapQuotaRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const idx = ctx.localQuotas!.findIndex(q => q.userId === cleanUserId && q.quotaYear === quotaYear);
    const existing = idx >= 0 ? ctx.localQuotas![idx] : null;
    const currentUsed = existing?.usedDays ?? 0;
    if (annualQuotaDays + carryOverDays + adjustmentDays < currentUsed) {
      return {
        success: false,
        statusCode: 409,
        code: 'QUOTA_BELOW_USED_DAYS',
        error: `Total kuota (${annualQuotaDays + carryOverDays + adjustmentDays} hari) tidak boleh lebih kecil dari CUTI yang sudah terpakai (${currentUsed} hari).`
      };
    }
    const row: StaffLeaveQuota = {
      id: existing?.id || deterministicId,
      userId: cleanUserId,
      quotaYear,
      annualQuotaDays,
      carryOverDays,
      adjustmentDays,
      usedDays: currentUsed,
      notes: input.notes !== undefined ? (input.notes ? String(input.notes).trim() : null) : existing?.notes ?? null,
      updatedById: actor.id,
      updatedByName: actorName,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    };
    if (idx >= 0) ctx.localQuotas![idx] = row;
    else ctx.localQuotas!.push(row);
    ctx.saveLocalDb?.();
    return { success: true, data: row };
  }
  return dbUnavailableResult();
}

// ------------------------------------------------------------------------------
// 5. PERSISTENT IN-APP NOTIFICATIONS (staff_notifications)
// ------------------------------------------------------------------------------

export async function createStaffNotification(
  ctx: LeaveBackendContext,
  input: {
    userId: string;
    notificationType: string;
    severity?: NotificationSeverity;
    title: string;
    message: string;
    targetTab?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    actor?: LeaveActor | null;
    dedupeKey?: string | null;
    metadata?: Record<string, any>;
  }
): Promise<ServiceResult<StaffNotification | null>> {
  const userId = String(input.userId || '').trim();
  const title = String(input.title || '').trim();
  const message = String(input.message || '').trim();
  const notificationType = String(input.notificationType || '').trim();
  if (!userId || !title || !message || !notificationType) {
    return { success: false, statusCode: 400, code: 'INVALID_NOTIFICATION', error: 'Field notifikasi tidak lengkap.' };
  }
  const nowIso = new Date().toISOString();
  const severity: NotificationSeverity = ['info', 'success', 'warning', 'critical'].includes(String(input.severity))
    ? (input.severity as NotificationSeverity)
    : 'info';
  const id = `sn_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
  const dedupeKey = input.dedupeKey ? String(input.dedupeKey).trim() : null;

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return { success: true, data: null };
    const row = {
      id,
      user_id: userId,
      notification_type: notificationType,
      severity,
      title,
      message,
      target_tab: input.targetTab ?? null,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
      actor_id: input.actor?.id ?? null,
      actor_name: input.actor?.name ?? input.actor?.username ?? null,
      actor_role: input.actor?.role ?? null,
      is_read: false,
      is_dismissed: false,
      dedupe_key: dedupeKey,
      metadata: input.metadata || {},
      created_at: nowIso,
      updated_at: nowIso
    };
    const { data, error } = await client
      .from('staff_notifications')
      .insert(row)
      .select('*')
      .maybeSingle();
    if (error) {
      if (isLeaveSchemaMissingError(error)) {
        return { success: true, data: null };
      }
      if (error.code === '23505' && dedupeKey) {
        return { success: true, data: null };
      }
      return { success: false, statusCode: 500, code: 'NOTIFICATION_INSERT_FAILED', error: error.message };
    }
    return { success: true, data: data ? mapNotificationRow(data) : null };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    if (dedupeKey && ctx.localNotifications!.some(n => n.userId === userId && n.dedupeKey === dedupeKey)) {
      return { success: true, data: null };
    }
    const item: StaffNotification = {
      id,
      userId,
      notificationType,
      severity,
      title,
      message,
      targetTab: input.targetTab ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      actorId: input.actor?.id ?? null,
      actorName: input.actor?.name ?? input.actor?.username ?? null,
      actorRole: input.actor?.role ?? null,
      isRead: false,
      readAt: null,
      isDismissed: false,
      dismissedAt: null,
      dedupeKey,
      metadata: input.metadata || {},
      createdAt: nowIso,
      updatedAt: nowIso
    };
    ctx.localNotifications!.unshift(item);
    ctx.saveLocalDb?.();
    return { success: true, data: item };
  }
  return { success: true, data: null };
}

export async function listStaffNotifications(
  ctx: LeaveBackendContext,
  userId: string,
  options?: { unreadOnly?: boolean; includeDismissed?: boolean; limit?: number }
): Promise<ServiceResult<{ notifications: StaffNotification[]; unreadCount: number }>> {
  const limit = Math.min(200, Math.max(1, Number(options?.limit || 50) || 50));
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    let q = client
      .from('staff_notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (!options?.includeDismissed) q = q.eq('is_dismissed', false);
    if (options?.unreadOnly) q = q.eq('is_read', false);

    const [listRes, countRes] = await Promise.all([
      q,
      client
        .from('staff_notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false)
        .eq('is_dismissed', false)
    ]);

    if (listRes.error) {
      if (isLeaveSchemaMissingError(listRes.error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'NOTIFICATIONS_QUERY_FAILED', error: listRes.error.message };
    }
    return {
      success: true,
      data: {
        notifications: (listRes.data || []).map(mapNotificationRow),
        unreadCount: countRes.error ? 0 : (countRes.count || 0)
      }
    };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const allForUser = ctx.localNotifications!.filter(n => n.userId === userId);
    const unreadCount = allForUser.filter(n => !n.isRead && !n.isDismissed).length;
    const filtered = allForUser
      .filter(n => (options?.includeDismissed || !n.isDismissed) && (!options?.unreadOnly || !n.isRead))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
    return { success: true, data: { notifications: filtered, unreadCount } };
  }
  return dbUnavailableResult();
}

export async function getStaffNotificationsDelta(
  ctx: LeaveBackendContext,
  userId: string,
  sinceIso: string
): Promise<{ notifications: StaffNotification[]; unreadCount: number; schemaMissing?: boolean }> {
  const sinceMs = Date.parse(sinceIso) || 0;
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return { notifications: [], unreadCount: 0 };
    const [deltaRes, countRes] = await Promise.all([
      client
        .from('staff_notifications')
        .select('*')
        .eq('user_id', userId)
        .gte('updated_at', sinceIso)
        .order('updated_at', { ascending: false })
        .limit(100),
      client
        .from('staff_notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false)
        .eq('is_dismissed', false)
    ]);

    if (deltaRes.error) {
      if (isLeaveSchemaMissingError(deltaRes.error)) {
        console.warn('[StaffNotifications][Fail-Open] Tabel staff_notifications (Migrasi 026) belum tersedia; delta notifikasi dilewati.', {
          userId,
          code: deltaRes.error.code,
          message: deltaRes.error.message
        });
        return { notifications: [], unreadCount: 0, schemaMissing: true };
      }
      return { notifications: [], unreadCount: 0 };
    }
    return {
      notifications: (deltaRes.data || []).map(mapNotificationRow),
      unreadCount: countRes.error ? 0 : (countRes.count || 0)
    };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const allForUser = ctx.localNotifications!.filter(n => n.userId === userId);
    const unreadCount = allForUser.filter(n => !n.isRead && !n.isDismissed).length;
    const delta = allForUser
      .filter(n => {
        const ts = Date.parse(n.updatedAt || n.createdAt);
        return !Number.isNaN(ts) && ts >= sinceMs;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 100);
    return { notifications: delta, unreadCount };
  }

  return { notifications: [], unreadCount: 0 };
}

export async function markStaffNotificationRead(
  ctx: LeaveBackendContext,
  userId: string,
  notificationId: string
): Promise<ServiceResult<StaffNotification>> {
  const cleanId = String(notificationId || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID notifikasi wajib diisi.' };
  const nowIso = new Date().toISOString();

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client
      .from('staff_notifications')
      .update({ is_read: true, read_at: nowIso, updated_at: nowIso })
      .eq('id', cleanId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'NOTIFICATION_UPDATE_FAILED', error: error.message };
    }
    if (!data) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Notifikasi tidak ditemukan.' };
    return { success: true, data: mapNotificationRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const found = ctx.localNotifications!.find(n => n.id === cleanId && n.userId === userId);
    if (!found) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Notifikasi tidak ditemukan.' };
    found.isRead = true;
    found.readAt = nowIso;
    found.updatedAt = nowIso;
    ctx.saveLocalDb?.();
    return { success: true, data: found };
  }
  return dbUnavailableResult();
}

export async function markAllStaffNotificationsRead(
  ctx: LeaveBackendContext,
  userId: string
): Promise<ServiceResult<{ updatedCount: number }>> {
  const nowIso = new Date().toISOString();
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client
      .from('staff_notifications')
      .update({ is_read: true, read_at: nowIso, updated_at: nowIso })
      .eq('user_id', userId)
      .eq('is_read', false)
      .select('id');
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'NOTIFICATION_UPDATE_FAILED', error: error.message };
    }
    return { success: true, data: { updatedCount: (data || []).length } };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    let count = 0;
    for (const n of ctx.localNotifications!) {
      if (n.userId === userId && !n.isRead) {
        n.isRead = true;
        n.readAt = nowIso;
        n.updatedAt = nowIso;
        count += 1;
      }
    }
    ctx.saveLocalDb?.();
    return { success: true, data: { updatedCount: count } };
  }
  return dbUnavailableResult();
}

export async function dismissStaffNotification(
  ctx: LeaveBackendContext,
  userId: string,
  notificationId: string
): Promise<ServiceResult<StaffNotification>> {
  const cleanId = String(notificationId || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID notifikasi wajib diisi.' };
  const nowIso = new Date().toISOString();

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client
      .from('staff_notifications')
      .update({
        is_dismissed: true,
        dismissed_at: nowIso,
        is_read: true,
        read_at: nowIso,
        updated_at: nowIso
      })
      .eq('id', cleanId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'NOTIFICATION_DISMISS_FAILED', error: error.message };
    }
    if (!data) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Notifikasi tidak ditemukan.' };
    return { success: true, data: mapNotificationRow(data) };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const found = ctx.localNotifications!.find(n => n.id === cleanId && n.userId === userId);
    if (!found) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Notifikasi tidak ditemukan.' };
    found.isDismissed = true;
    found.dismissedAt = nowIso;
    found.isRead = true;
    found.readAt = found.readAt || nowIso;
    found.updatedAt = nowIso;
    ctx.saveLocalDb?.();
    return { success: true, data: found };
  }
  return dbUnavailableResult();
}

async function notifyScopedApproversOnPendingRequest(
  ctx: LeaveBackendContext,
  req: StaffLeaveRequest,
  actor: LeaveActor
): Promise<void> {
  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success || !usersRes.data) return;
  const policiesRes = await listLeaveRolePolicies(ctx);
  if (!policiesRes.success || !policiesRes.data) return;
  const policyMap = new Map<string, StaffLeaveRolePolicy>();
  for (const p of policiesRes.data) policyMap.set(normStr(p.roleCode), p);

  const recipients = usersRes.data.filter(u => {
    if (!u.active || u.id === req.userId) return false;
    const pol = policyMap.get(normStr(u.role));
    if (!pol || !pol.isLeaveEnabled || !pol.canApproveSubordinates) return false;
    if (!pol.targetRoles.some(r => normStr(r) === normStr(req.userRoleSnapshot))) return false;
    if (pol.approverScope === 'global') return true;
    if (pol.approverScope === 'contractor_area') {
      return doesStaffScopeMatch(
        { contractorId: u.contractorId, contractor: u.contractor, area: u.area },
        { contractorId: req.contractorIdSnapshot, contractor: req.contractorSnapshot, area: req.areaSnapshot }
      );
    }
    return false;
  });

  await Promise.all(
    recipients.map(r =>
      createStaffNotification(ctx, {
        userId: r.id,
        notificationType: 'leave_request_submitted',
        severity: 'warning',
        title: `Pengajuan ${req.leaveType} Menunggu Persetujuan`,
        message: `${req.userNameSnapshot} (${req.userRoleSnapshot}) mengajukan ${req.leaveType} tanggal ${req.startDate} s.d. ${req.endDate} (${req.totalDays} hari).`,
        targetTab: 'leave_management',
        entityType: 'staff_leave_request',
        entityId: req.id,
        actor,
        dedupeKey: `leave_pending:${req.id}:${r.id}`,
        metadata: { leaveType: req.leaveType, startDate: req.startDate, endDate: req.endDate, requesterId: req.userId }
      })
    )
  );
}

// ------------------------------------------------------------------------------
// 6. SCHEDULE LOOKUP (FOR ATTENDANCE GATE & WO 409 CONFLICT GUARD)
// ------------------------------------------------------------------------------

export async function getUserActiveLeaveForDate(
  ctx: LeaveBackendContext,
  userId: string,
  dateWIB: string,
  userRole?: string | null
): Promise<{
  schemaMissing?: boolean;
  dbUnavailable?: boolean;
  queryError?: string;
  schedule: StaffWorkSchedule | null;
  nationalHoliday: StaffNationalHoliday | null;
}> {
  if (!userId || !isValidWibDate(dateWIB)) {
    return { schedule: null, nationalHoliday: null };
  }

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        dbUnavailable: true,
        queryError: 'Koneksi database Supabase tidak tersedia.',
        schedule: null,
        nationalHoliday: null
      };
    }

    const [schedRes, holRes] = await Promise.all([
      client
        .from('staff_work_schedules')
        .select('*')
        .eq('user_id', userId)
        .eq('schedule_date', dateWIB)
        .eq('status', 'APPROVED')
        .order('approved_at', { ascending: false })
        .limit(5),
      client
        .from('staff_national_holidays')
        .select('*')
        .eq('holiday_date', dateWIB)
        .eq('is_active', true)
        .limit(3)
    ]);

    if (schedRes.error) {
      if (isLeaveSchemaMissingError(schedRes.error)) {
        console.warn('[StaffLeave][Fail-Open] Tabel staff_work_schedules (Migrasi 026) belum tersedia; pengecekan libur/cuti dilewati.', {
          userId,
          dateWIB,
          code: schedRes.error.code,
          message: schedRes.error.message
        });
        return { schemaMissing: true, schedule: null, nationalHoliday: null };
      }
      console.error('[StaffLeave] Gagal memeriksa staff_work_schedules aktif:', {
        userId,
        dateWIB,
        code: schedRes.error.code,
        message: schedRes.error.message
      });
      return {
        dbUnavailable: true,
        queryError: schedRes.error.message || 'Gagal memeriksa jadwal cuti/libur staf.',
        schedule: null,
        nationalHoliday: null
      };
    }
    if (holRes.error && isLeaveSchemaMissingError(holRes.error)) {
      console.warn('[StaffLeave][Fail-Open] Tabel staff_national_holidays (Migrasi 026) belum tersedia; libur nasional dilewati.', {
        userId,
        dateWIB,
        code: holRes.error.code,
        message: holRes.error.message
      });
    }
    const schedRows = Array.isArray(schedRes.data) ? schedRes.data : [];
    const primarySchedRow = schedRows.find((r: any) => r && r.status === 'APPROVED') || null;
    const schedule = primarySchedRow ? mapWorkScheduleRow(primarySchedRow) : null;

    let nationalHoliday: StaffNationalHoliday | null = null;
    const holRows = !holRes.error && Array.isArray(holRes.data) ? holRes.data : [];
    for (const hr of holRows) {
      const mapped = mapHolidayRow(hr);
      if (!userRole || isNationalHolidayApplicableToRole(mapped, userRole)) {
        nationalHoliday = mapped;
        break;
      }
    }
    return { schedule, nationalHoliday };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const matching = ctx.localWorkSchedules!
      .filter(s => s.userId === userId && s.scheduleDate === dateWIB && s.status === 'APPROVED')
      .sort((a, b) => String(b.approvedAt || '').localeCompare(String(a.approvedAt || '')));
    const schedule = matching[0] || null;
    const rawHoliday =
      ctx.localHolidays!.find(h => h.isActive && h.holidayDate === dateWIB) || null;
    const nationalHoliday =
      rawHoliday && (!userRole || isNationalHolidayApplicableToRole(rawHoliday, userRole))
        ? rawHoliday
        : null;
    return { schedule, nationalHoliday };
  }

  return {
    dbUnavailable: true,
    queryError: 'Sumber data jadwal staf tidak dikonfigurasi.',
    schedule: null,
    nationalHoliday: null
  };
}

// ------------------------------------------------------------------------------
// 6B. ROLE-BASED LEAVE ACCESS RESTRICTION (DISPATCH & INSTALLER ONLY)
// ------------------------------------------------------------------------------

export function isRoleSubjectToLeaveAccessRestriction(role?: string | null): boolean {
  return LEAVE_ACCESS_RESTRICTED_ROLES.has(normStr(role));
}

function addDaysToWibDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function resolveContiguousLeaveSpan(params: {
  anchorDate: string;
  primarySchedule: StaffWorkSchedule;
  nearbySchedules: StaffWorkSchedule[];
  parentRequest?: { startDate: string; endDate: string; status?: string; leaveType?: string } | null;
}): ActiveLeaveAccessInfo {
  const { anchorDate, primarySchedule, nearbySchedules, parentRequest } = params;
  const activeDates = new Set<string>();
  activeDates.add(anchorDate);

  for (const s of nearbySchedules) {
    if (
      s &&
      s.status === 'APPROVED' &&
      LEAVE_ACCESS_RESTRICTED_TYPES.has(String(s.leaveType || '').toUpperCase() as LeaveType) &&
      isValidWibDate(s.scheduleDate)
    ) {
      activeDates.add(s.scheduleDate);
    }
  }

  let startDate = anchorDate;
  let endDate = anchorDate;

  // Walk contiguous approved leave days backward & forward (handles adjacent/overlapping schedules)
  while (activeDates.has(addDaysToWibDate(startDate, -1))) {
    startDate = addDaysToWibDate(startDate, -1);
  }
  while (activeDates.has(addDaysToWibDate(endDate, 1))) {
    endDate = addDaysToWibDate(endDate, 1);
  }

  // Merge authoritative parent request bounds if still APPROVED and covering anchorDate
  if (
    parentRequest &&
    String(parentRequest.status || '').toUpperCase() === 'APPROVED' &&
    isValidWibDate(parentRequest.startDate) &&
    isValidWibDate(parentRequest.endDate) &&
    parentRequest.startDate <= anchorDate &&
    parentRequest.endDate >= anchorDate
  ) {
    if (parentRequest.startDate < startDate) {
      startDate = parentRequest.startDate;
    }
    if (parentRequest.endDate > endDate) {
      endDate = parentRequest.endDate;
    }
  }

  // Re-check any additional contiguous schedule dates after merging parent request span
  while (activeDates.has(addDaysToWibDate(startDate, -1))) {
    startDate = addDaysToWibDate(startDate, -1);
  }
  while (activeDates.has(addDaysToWibDate(endDate, 1))) {
    endDate = addDaysToWibDate(endDate, 1);
  }

  const totalActiveDays = Math.max(1, enumerateWibDates(startDate, endDate).length);

  return {
    id: primarySchedule.id,
    requestId: primarySchedule.requestId || null,
    leaveType: String(primarySchedule.leaveType).toUpperCase() as LeaveType,
    status: 'APPROVED',
    scheduleDate: primarySchedule.scheduleDate,
    startDate,
    endDate,
    totalActiveDays,
    source: primarySchedule.source,
    notes: primarySchedule.notes || null,
    approvedAt: primarySchedule.approvedAt || null,
    dateWIB: anchorDate
  };
}

/**
 * Authoritative server-side evaluation of temporary LEAVE_RESTRICTED access mode.
 *
 * Rules:
 * - Applies EXCLUSIVELY to roles `dispatch` and `installer`.
 * - `super_admin`, `leader`, and all other roles ALWAYS return `NORMAL` without querying DB.
 * - Fails CLOSED (`verificationFailed: true`) on DB timeout, Supabase outage, or missing schema
 *   for `dispatch` / `installer` so operational access cannot be bypassed during outages.
 * - Never persists or mutates user accounts, roles, sessions, or attendance history.
 */
export async function evaluateStaffLeaveAccessMode(
  ctx: LeaveBackendContext,
  user: { id?: string | null; role?: string | null } | null | undefined,
  options?: { dateWIB?: string; now?: Date }
): Promise<StaffLeaveAccessEvaluation> {
  const dateWIB =
    options?.dateWIB && isValidWibDate(options.dateWIB)
      ? options.dateWIB
      : getJakartaDateWib(options?.now || new Date());

  const roleNorm = normStr(user?.role);
  if (!isRoleSubjectToLeaveAccessRestriction(roleNorm)) {
    return {
      accessMode: 'NORMAL',
      isRestricted: false,
      roleApplies: false,
      dateWIB,
      verificationFailed: false,
      activeLeave: null
    };
  }

  const userId = String(user?.id || '').trim();
  if (!userId) {
    return {
      accessMode: 'NORMAL',
      isRestricted: false,
      roleApplies: true,
      dateWIB,
      verificationFailed: true,
      errorCode: STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
      errorMessage: 'Identitas pengguna tidak valid saat memverifikasi status jadwal.',
      activeLeave: null
    };
  }

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) {
      return {
        accessMode: 'NORMAL',
        isRestricted: false,
        roleApplies: true,
        dateWIB,
        verificationFailed: true,
        errorCode: STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
        errorMessage: 'Layanan database tidak tersedia untuk memverifikasi status jadwal izin/libur. Akses operasional sementara ditangguhkan.',
        activeLeave: null
      };
    }

    let todayRes: { data: any[] | null; error: any };
    try {
      todayRes = await client
        .from('staff_work_schedules')
        .select('*')
        .eq('user_id', userId)
        .eq('schedule_date', dateWIB)
        .eq('status', 'APPROVED')
        .order('approved_at', { ascending: false })
        .limit(10);
    } catch (err: any) {
      console.error('[StaffLeaveAccess] Exception querying staff_work_schedules:', {
        userId,
        role: roleNorm,
        dateWIB,
        error: err?.message || String(err)
      });
      return {
        accessMode: 'NORMAL',
        isRestricted: false,
        roleApplies: true,
        dateWIB,
        verificationFailed: true,
        errorCode: STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
        errorMessage: 'Gangguan koneksi saat memverifikasi status jadwal izin/libur. Akses operasional sementara ditangguhkan sampai layanan pulih.',
        activeLeave: null
      };
    }

    if (todayRes.error) {
      const schemaMissing = isLeaveSchemaMissingError(todayRes.error);
      console.error('[StaffLeaveAccess] Failed verifying staff leave schedule (fail-closed):', {
        userId,
        role: roleNorm,
        dateWIB,
        schemaMissing,
        code: todayRes.error.code,
        message: todayRes.error.message
      });
      return {
        accessMode: 'NORMAL',
        isRestricted: false,
        roleApplies: true,
        dateWIB,
        verificationFailed: true,
        schemaMissing,
        errorCode: STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
        errorMessage: schemaMissing
          ? 'Skema jadwal izin/libur belum tersedia di database. Akses operasional sementara ditangguhkan sampai status dapat diverifikasi.'
          : 'Layanan verifikasi status jadwal izin/libur sedang mengalami gangguan. Akses operasional sementara ditangguhkan sampai status dapat dipastikan.',
        activeLeave: null
      };
    }

    const activeRows = (Array.isArray(todayRes.data) ? todayRes.data : [])
      .map(mapWorkScheduleRow)
      .filter(
        s =>
          s.status === 'APPROVED' &&
          s.scheduleDate === dateWIB &&
          LEAVE_ACCESS_RESTRICTED_TYPES.has(String(s.leaveType || '').toUpperCase() as LeaveType)
      );

    if (activeRows.length === 0) {
      return {
        accessMode: 'NORMAL',
        isRestricted: false,
        roleApplies: true,
        dateWIB,
        verificationFailed: false,
        activeLeave: null
      };
    }

    const primarySchedule = activeRows[0];
    const windowFrom = addDaysToWibDate(dateWIB, -MAX_LEAVE_SPAN_DAYS);
    const windowTo = addDaysToWibDate(dateWIB, MAX_LEAVE_SPAN_DAYS);
    let nearbySchedules: StaffWorkSchedule[] = activeRows;
    let parentRequest: { startDate: string; endDate: string; status?: string; leaveType?: string } | null = null;

    try {
      const [rangeRes, reqRes] = await Promise.all([
        client
          .from('staff_work_schedules')
          .select('*')
          .eq('user_id', userId)
          .eq('status', 'APPROVED')
          .gte('schedule_date', windowFrom)
          .lte('schedule_date', windowTo),
        primarySchedule.requestId
          ? client
              .from('staff_leave_requests')
              .select('id, start_date, end_date, status, leave_type')
              .eq('id', primarySchedule.requestId)
              .limit(1)
          : Promise.resolve({ data: null, error: null })
      ]);
      if (!rangeRes.error && Array.isArray(rangeRes.data) && rangeRes.data.length > 0) {
        nearbySchedules = rangeRes.data.map(mapWorkScheduleRow);
      }
      if (!reqRes.error && Array.isArray(reqRes.data) && reqRes.data[0]) {
        const rr: any = reqRes.data[0];
        parentRequest = {
          startDate: String(rr.start_date || ''),
          endDate: String(rr.end_date || ''),
          status: rr.status,
          leaveType: rr.leave_type
        };
      }
    } catch {
      // Safe fallback: active row for today is already confirmed APPROVED, keep LEAVE_RESTRICTED with anchorDate
    }

    const activeLeave = resolveContiguousLeaveSpan({
      anchorDate: dateWIB,
      primarySchedule,
      nearbySchedules,
      parentRequest
    });

    return {
      accessMode: 'LEAVE_RESTRICTED',
      isRestricted: true,
      roleApplies: true,
      dateWIB,
      verificationFailed: false,
      activeLeave
    };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const activeRows = ctx.localWorkSchedules!
      .filter(
        s =>
          s.userId === userId &&
          s.scheduleDate === dateWIB &&
          s.status === 'APPROVED' &&
          LEAVE_ACCESS_RESTRICTED_TYPES.has(String(s.leaveType || '').toUpperCase() as LeaveType)
      )
      .sort((a, b) => String(b.approvedAt || '').localeCompare(String(a.approvedAt || '')));

    if (activeRows.length === 0) {
      return {
        accessMode: 'NORMAL',
        isRestricted: false,
        roleApplies: true,
        dateWIB,
        verificationFailed: false,
        activeLeave: null
      };
    }

    const primarySchedule = activeRows[0];
    const windowFrom = addDaysToWibDate(dateWIB, -MAX_LEAVE_SPAN_DAYS);
    const windowTo = addDaysToWibDate(dateWIB, MAX_LEAVE_SPAN_DAYS);
    const nearbySchedules = ctx.localWorkSchedules!.filter(
      s =>
        s.userId === userId &&
        s.status === 'APPROVED' &&
        s.scheduleDate >= windowFrom &&
        s.scheduleDate <= windowTo
    );
    const foundParent = primarySchedule.requestId
      ? (ctx.localLeaveRequests || []).find(r => r.id === primarySchedule.requestId)
      : null;

    const activeLeave = resolveContiguousLeaveSpan({
      anchorDate: dateWIB,
      primarySchedule,
      nearbySchedules,
      parentRequest: foundParent
        ? {
            startDate: foundParent.startDate,
            endDate: foundParent.endDate,
            status: foundParent.status,
            leaveType: foundParent.leaveType
          }
        : null
    });

    return {
      accessMode: 'LEAVE_RESTRICTED',
      isRestricted: true,
      roleApplies: true,
      dateWIB,
      verificationFailed: false,
      activeLeave
    };
  }

  return {
    accessMode: 'NORMAL',
    isRestricted: false,
    roleApplies: true,
    dateWIB,
    verificationFailed: true,
    errorCode: STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
    errorMessage: 'Sumber data jadwal staf tidak tersedia. Akses operasional sementara ditangguhkan.',
    activeLeave: null
  };
}

export function buildLeaveRestrictedErrorPayload(evaluation: StaffLeaveAccessEvaluation) {
  const leave = evaluation.activeLeave;
  const leaveLabel = leave?.leaveType || 'IZIN';
  const periodLabel =
    leave && leave.startDate !== leave.endDate
      ? `${leave.startDate} s.d. ${leave.endDate}`
      : leave?.scheduleDate || evaluation.dateWIB;
  return {
    success: false,
    code: STAFF_LEAVE_ACCESS_RESTRICTED_CODE,
    accessMode: 'LEAVE_RESTRICTED' as const,
    activeLeave: leave,
    error: `Akses operasional sementara dibatasi karena akun Anda sedang menjalani jadwal ${leaveLabel} yang telah disetujui (${periodLabel}).`
  };
}

export function buildLeaveStatusUnavailablePayload(evaluation: StaffLeaveAccessEvaluation) {
  return {
    success: false,
    code: STAFF_LEAVE_STATUS_UNAVAILABLE_CODE,
    accessMode: 'NORMAL' as const,
    verificationFailed: true,
    schemaMissing: Boolean(evaluation.schemaMissing),
    error:
      evaluation.errorMessage ||
      'Layanan verifikasi status jadwal izin/libur sedang mengalami gangguan. Akses operasional sementara ditangguhkan.'
  };
}

const LEAVE_RESTRICTED_ALWAYS_ALLOWED_PATHS = new Set<string>([
  '/api/health',
  '/api/supabase/status',
  '/api/bootstrap',
  '/api/auth/session',
  '/api/auth/me',
  '/api/auth/login',
  '/api/auth/supabase-login',
  '/api/auth/logout',
  '/api/auth/supabase-logout',
  '/api/auth/refresh',
  '/api/auth/supabase-refresh',
  '/api/auth/change-password',
  '/api/auth/reset-password-token',
  '/api/auth/resolve-identity',
  '/api/roles/permissions',
  '/api/config/global',
  '/api/global-config/bootstrap',
  '/api/supabase/preferences'
]);

const LEAVE_RESTRICTED_ALLOWED_GET_EXACT = new Set<string>([
  '/api/attendance/today',
  '/api/sync/delta',
  '/api/supabase/realtime/stream',
  '/api/staff-profile',
  '/api/profile',
  '/api/staff-profile/summary',
  '/api/staff-leave/my-summary',
  '/api/staff-leave/policies',
  '/api/staff-leave/holidays',
  '/api/staff-leave/rules',
  '/api/staff-leave/quotas',
  '/api/staff-leave/requests',
  '/api/staff-leave/schedules',
  '/api/leave/roster',
  '/api/staff-notifications',
  '/api/notifications'
]);

const LEAVE_RESTRICTED_ALLOWED_WRITE_EXACT = new Set<string>([
  '/api/staff-profile',
  '/api/profile',
  '/api/staff-leave/cuti-preview',
  '/api/staff-leave/requests',
  '/api/staff-notifications/read-all',
  '/api/notifications/read-all'
]);

const LEAVE_RESTRICTED_ALLOWED_POST_PATTERNS: ReadonlyArray<RegExp> = [
  /^\/api\/staff-leave\/requests\/[^/]+\/cancel$/,
  /^\/api\/staff-notifications\/[^/]+\/(read|dismiss)$/,
  /^\/api\/notifications\/[^/]+\/(read|dismiss)$/
];

const LEAVE_RESTRICTED_ALLOWED_GET_PATTERNS: ReadonlyArray<RegExp> = [
  /^\/api\/global-config\/[^/]+$/
];

/**
 * Authoritative allowlist of API routes permitted for `dispatch` / `installer`
 * while in `LEAVE_RESTRICTED` mode (or when leave status verification fails).
 * All operational routes (WO, dispatch, installer GPS, monitoring, live chat,
 * check-in, reports, bulk imports/exports, admin routes) are DENIED by default.
 */
export function isApiPathAllowedDuringLeaveRestriction(method: string, rawPath: string): boolean {
  const cleanMethod = String(method || 'GET').trim().toUpperCase();
  const cleanPath = String(rawPath || '').split('?')[0].replace(/\/+$/, '') || '/';

  if (LEAVE_RESTRICTED_ALWAYS_ALLOWED_PATHS.has(cleanPath)) {
    return true;
  }

  if (cleanMethod === 'GET' || cleanMethod === 'HEAD') {
    if (LEAVE_RESTRICTED_ALLOWED_GET_EXACT.has(cleanPath)) {
      return true;
    }
    return LEAVE_RESTRICTED_ALLOWED_GET_PATTERNS.some(re => re.test(cleanPath));
  }

  if (cleanMethod === 'PUT' || cleanMethod === 'PATCH') {
    return cleanPath === '/api/staff-profile' || cleanPath === '/api/profile';
  }

  if (cleanMethod === 'POST') {
    if (LEAVE_RESTRICTED_ALLOWED_WRITE_EXACT.has(cleanPath)) {
      return true;
    }
    return LEAVE_RESTRICTED_ALLOWED_POST_PATTERNS.some(re => re.test(cleanPath));
  }

  return false;
}

export async function getLeaveSchedulesMapForRange(
  ctx: LeaveBackendContext,
  userIds: string[],
  dateFrom: string,
  dateTo: string
): Promise<{
  schemaMissing?: boolean;
  schedules: StaffWorkSchedule[];
  holidays: StaffNationalHoliday[];
}> {
  if (!isValidWibDate(dateFrom) || !isValidWibDate(dateTo) || userIds.length === 0) {
    return { schedules: [], holidays: [] };
  }

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return { schedules: [], holidays: [] };
    const [schedRes, holRes] = await Promise.all([
      runChunkedSupabaseInQuery(userIds, async chunk =>
        await client
          .from('staff_work_schedules')
          .select('*')
          .in('user_id', chunk)
          .eq('status', 'APPROVED')
          .gte('schedule_date', dateFrom)
          .lte('schedule_date', dateTo)
      ),
      client
        .from('staff_national_holidays')
        .select('*')
        .eq('is_active', true)
        .gte('holiday_date', dateFrom)
        .lte('holiday_date', dateTo)
    ]);

    if (schedRes.error && isLeaveSchemaMissingError(schedRes.error)) {
      return { schemaMissing: true, schedules: [], holidays: [] };
    }
    return {
      schedules: !schedRes.error && Array.isArray(schedRes.data) ? schedRes.data.map(mapWorkScheduleRow) : [],
      holidays: !holRes.error && Array.isArray(holRes.data) ? holRes.data.map(mapHolidayRow) : []
    };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const idSet = new Set(userIds);
    return {
      schedules: ctx.localWorkSchedules!.filter(
        s =>
          idSet.has(s.userId) &&
          s.status === 'APPROVED' &&
          s.scheduleDate >= dateFrom &&
          s.scheduleDate <= dateTo
      ),
      holidays: ctx.localHolidays!.filter(
        h => h.isActive && h.holidayDate >= dateFrom && h.holidayDate <= dateTo
      )
    };
  }

  return { schedules: [], holidays: [] };
}

async function getManualWorkOverrideSetForRange(
  ctx: LeaveBackendContext,
  userIds: string[],
  dateFrom: string,
  dateTo: string
): Promise<Set<string>> {
  const result = new Set<string>();
  if (!isValidWibDate(dateFrom) || !isValidWibDate(dateTo) || userIds.length === 0) {
    return result;
  }

  let requestsInRange: StaffLeaveRequest[] = [];
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return result;
    const { data, error } = await runChunkedSupabaseInQuery(userIds, async chunk =>
      await client
        .from('staff_leave_requests')
        .select('*')
        .in('user_id', chunk)
        .lte('start_date', dateTo)
        .gte('end_date', dateFrom)
        .in('status', ['APPROVED', 'CANCELLED'])
        .order('updated_at', { ascending: false })
        .order('created_at', { ascending: false })
    );
    if (error || !Array.isArray(data)) return result;
    requestsInRange = data
      .map(mapLeaveRequestRow)
      .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const idSet = new Set(userIds);
    requestsInRange = ctx.localLeaveRequests!
      .filter(
        r =>
          idSet.has(r.userId) &&
          (r.status === 'APPROVED' || r.status === 'CANCELLED') &&
          r.startDate <= dateTo &&
          r.endDate >= dateFrom
      )
      .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
  } else {
    return result;
  }

  const latestMarkerByUserDate = new Map<string, StaffLeaveRequest>();
  for (const r of requestsInRange) {
    if (r.metadata?.rosterManualEdit !== true) continue;
    const coveredDates = enumerateWibDates(
      r.startDate < dateFrom ? dateFrom : r.startDate,
      r.endDate > dateTo ? dateTo : r.endDate
    );
    const targetDates = r.metadata.scheduleDate ? [String(r.metadata.scheduleDate)] : coveredDates;
    for (const d of targetDates) {
      if (d < dateFrom || d > dateTo) continue;
      const key = `${r.userId}::${d}`;
      if (!latestMarkerByUserDate.has(key)) {
        latestMarkerByUserDate.set(key, r);
      }
    }
  }

  for (const [key, marker] of latestMarkerByUserDate.entries()) {
    if (marker.metadata?.rosterAction === 'SET_WORK') {
      result.add(key);
    }
  }
  return result;
}

// ------------------------------------------------------------------------------
// 7. LEAVE REQUESTS, APPROVALS, REJECTION, CANCELLATION & DIRECT SCHEDULES
// ------------------------------------------------------------------------------

function mapRpcErrorStatus(code?: string): number {
  switch (code) {
    case 'NOT_FOUND':
    case 'ACTOR_NOT_FOUND_OR_INACTIVE':
    case 'TARGET_USER_NOT_FOUND_OR_INACTIVE':
      return 404;
    case 'SELF_APPROVAL_FORBIDDEN':
    case 'SELF_CANCEL_APPROVED_FORBIDDEN':
    case 'APPROVER_NOT_AUTHORIZED':
    case 'TARGET_ROLE_OUT_OF_POLICY':
    case 'OUT_OF_APPROVER_SCOPE':
    case 'LEADER_SCOPE_INCOMPLETE':
    case 'CANCEL_NOT_AUTHORIZED':
    case 'ROLE_POLICY_DISABLED':
    case 'TARGET_ROLE_NOT_SCHEDULABLE':
    case 'FORBIDDEN_ENTRY_SOURCE':
    case 'ACTOR_ROLE_MISMATCH':
      return 403;
    case 'SCHEDULE_DATE_CONFLICT':
    case 'INSUFFICIENT_LEAVE_QUOTA':
    case 'INVALID_STATUS_TRANSITION':
    case 'CONCURRENT_LEAVE_LOCKED':
    case 'DUPLICATE_RECORD':
    case 'TARGET_USER_DELETED':
      return 409;
    default:
      return 400;
  }
}

export async function listLeaveRequests(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  filters?: {
    userId?: string;
    status?: string;
    leaveType?: string;
    dateFrom?: string;
    dateTo?: string;
    contractor?: string;
    area?: string;
    limit?: number;
  }
): Promise<ServiceResult<StaffLeaveRequest[]>> {
  const actorRole = normStr(actor.role);
  let rows: StaffLeaveRequest[] = [];

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    let q = client.from('staff_leave_requests').select('*');
    if (filters?.userId) q = q.eq('user_id', filters.userId);
    if (filters?.status && VALID_LEAVE_STATUSES.has(filters.status.toUpperCase() as LeaveRequestStatus)) {
      q = q.eq('status', filters.status.toUpperCase());
    }
    if (filters?.leaveType && VALID_LEAVE_TYPES.has(filters.leaveType.toUpperCase() as LeaveType)) {
      q = q.eq('leave_type', filters.leaveType.toUpperCase());
    }
    if (filters?.dateFrom && isValidWibDate(filters.dateFrom)) q = q.gte('end_date', filters.dateFrom);
    if (filters?.dateTo && isValidWibDate(filters.dateTo)) q = q.lte('start_date', filters.dateTo);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(Math.min(500, Number(filters?.limit || 300) || 300));
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'LEAVE_REQUESTS_QUERY_FAILED', error: error.message };
    }
    rows = (data || []).map(mapLeaveRequestRow);
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    rows = [...ctx.localLeaveRequests!].filter(r => {
      if (filters?.userId && r.userId !== filters.userId) return false;
      if (filters?.status && r.status !== filters.status.toUpperCase()) return false;
      if (filters?.leaveType && r.leaveType !== filters.leaveType.toUpperCase()) return false;
      if (filters?.dateFrom && r.endDate < filters.dateFrom) return false;
      if (filters?.dateTo && r.startDate > filters.dateTo) return false;
      return true;
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } else {
    return dbUnavailableResult();
  }

  let authoritativeActor: any = null;
  if (actorRole === 'leader') {
    const usersRes = await fetchActiveUsers(ctx);
    if (!usersRes.success) return usersRes as any;
    authoritativeActor = (usersRes.data || []).find(u => u.id === actor.id && u.active && !u.isDeleted && !u.isArchived) || null;
  }
  const leaderVerified =
    actorRole === 'leader' && authoritativeActor ? isLeaderScopeVerified(authoritativeActor) : false;

  const scoped = rows.filter(r => {
    // Keep synthetic roster work/reset audit markers out of the approval requests tab
    if (
      r.status === 'CANCELLED' &&
      r.metadata?.rosterManualEdit === true &&
      (r.metadata?.rosterAction === 'SET_WORK' || r.metadata?.rosterAction === 'RESET')
    ) {
      return false;
    }
    if (actorRole === 'super_admin') {
      if (filters?.contractor && !doesContractorScopeMatchCanonical({
        userContractorName: filters.contractor,
        targetContractorId: r.contractorIdSnapshot,
        targetContractorName: r.contractorSnapshot
      })) return false;
      if (filters?.area && !doesAreaScopeMatchCanonical(filters.area, r.areaSnapshot)) return false;
      return true;
    }
    if (actorRole === 'leader') {
      if (r.userId === actor.id) return true;
      if (!leaderVerified || !authoritativeActor) return false;
      return normStr(r.userRoleSnapshot) === 'installer' && doesStaffScopeMatch(authoritativeActor, {
        contractorId: r.contractorIdSnapshot,
        contractor: r.contractorSnapshot,
        area: r.areaSnapshot
      });
    }
    return r.userId === actor.id;
  });

  return { success: true, data: scoped };
}

export async function listStaffSchedules(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  filters?: {
    userId?: string;
    dateFrom?: string;
    dateTo?: string;
    leaveType?: string;
    contractor?: string;
    area?: string;
    includeCancelled?: boolean;
  }
): Promise<ServiceResult<{ schedules: StaffWorkSchedule[]; holidays: StaffNationalHoliday[] }>> {
  const actorRole = normStr(actor.role);
  const dateFrom = filters?.dateFrom && isValidWibDate(filters.dateFrom) ? filters.dateFrom : undefined;
  const dateTo = filters?.dateTo && isValidWibDate(filters.dateTo) ? filters.dateTo : undefined;

  let schedules: StaffWorkSchedule[] = [];
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    let q = client.from('staff_work_schedules').select('*');
    if (!filters?.includeCancelled) q = q.eq('status', 'APPROVED');
    if (filters?.userId) q = q.eq('user_id', filters.userId);
    if (dateFrom) q = q.gte('schedule_date', dateFrom);
    if (dateTo) q = q.lte('schedule_date', dateTo);
    if (filters?.leaveType && VALID_LEAVE_TYPES.has(filters.leaveType.toUpperCase() as LeaveType)) {
      q = q.eq('leave_type', filters.leaveType.toUpperCase());
    }
    const { data, error } = await q.order('schedule_date', { ascending: true }).limit(2000);
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'SCHEDULES_QUERY_FAILED', error: error.message };
    }
    schedules = (data || []).map(mapWorkScheduleRow);
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    schedules = ctx.localWorkSchedules!.filter(s => {
      if (!filters?.includeCancelled && s.status !== 'APPROVED') return false;
      if (filters?.userId && s.userId !== filters.userId) return false;
      if (dateFrom && s.scheduleDate < dateFrom) return false;
      if (dateTo && s.scheduleDate > dateTo) return false;
      if (filters?.leaveType && s.leaveType !== filters.leaveType.toUpperCase()) return false;
      return true;
    }).sort((a, b) => a.scheduleDate.localeCompare(b.scheduleDate));
  } else {
    return dbUnavailableResult();
  }

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const activeUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const authoritativeActor = activeUsers.find(u => u.id === actor.id) || null;
  const leaderVerified =
    actorRole === 'leader' && authoritativeActor ? isLeaderScopeVerified(authoritativeActor) : false;

  const userByIdMap = new Map<string, any>();
  for (const u of usersRes.data || []) userByIdMap.set(u.id, u);

  const scopedSchedules = schedules.filter(s => {
    if (actorRole === 'super_admin') {
      if (filters?.contractor && !doesContractorScopeMatchCanonical({
        userContractorName: filters.contractor,
        targetContractorId: s.contractorIdSnapshot,
        targetContractorName: s.contractorSnapshot
      })) return false;
      if (filters?.area && !doesAreaScopeMatchCanonical(filters.area, s.areaSnapshot)) return false;
      return true;
    }
    if (actorRole === 'leader') {
      if (s.userId === actor.id) return true;
      if (!leaderVerified || !authoritativeActor) return false;
      const targetUser = userByIdMap.get(s.userId);
      const targetRole = normStr(targetUser?.role);
      if (targetRole !== 'installer') return false;
      return doesStaffScopeMatch(authoritativeActor, {
        contractorId: targetUser?.contractorId ?? s.contractorIdSnapshot,
        contractor: targetUser?.contractor ?? s.contractorSnapshot,
        area: targetUser?.area ?? s.areaSnapshot
      });
    }
    return s.userId === actor.id;
  });

  const holRes = await listNationalHolidays(ctx, { dateFrom, dateTo });
  return {
    success: true,
    data: {
      schedules: scopedSchedules,
      holidays: holRes.success ? (holRes.data || []) : []
    }
  };
}

export async function submitLeaveRequest(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    leaveType: string;
    startDate: string;
    endDate: string;
    reason: string;
    metadata?: Record<string, any>;
  }
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaBreakdown: CutiDeductionBreakdown }>> {
  const lockKey = `submit:${String(actor?.id || '').trim() || 'anon'}`;
  return withAsyncLock(lockKey, () => submitLeaveRequestUnlocked(ctx, actor, input));
}

async function submitLeaveRequestUnlocked(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    leaveType: string;
    startDate: string;
    endDate: string;
    reason: string;
    metadata?: Record<string, any>;
  }
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaBreakdown: CutiDeductionBreakdown }>> {
  const leaveType = String(input.leaveType || '').trim().toUpperCase() as LeaveType;
  const startDate = String(input.startDate || '').trim();
  const endDate = String(input.endDate || startDate).trim();
  const reason = String(input.reason || '').trim();

  if (!VALID_LEAVE_TYPES.has(leaveType)) {
    return { success: false, statusCode: 400, code: 'INVALID_LEAVE_TYPE', error: 'Tipe pengajuan harus LIBUR, IZIN, CUTI, atau SAKIT.' };
  }
  if (!isValidWibDate(startDate) || !isValidWibDate(endDate)) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE_FORMAT', error: 'Tanggal mulai dan selesai wajib format YYYY-MM-DD (WIB).' };
  }
  if (endDate < startDate) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE_RANGE', error: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' };
  }
  const allDates = enumerateWibDates(startDate, endDate);
  if (allDates.length === 0 || allDates.length - 1 > MAX_LEAVE_SPAN_DAYS) {
    return { success: false, statusCode: 400, code: 'DATE_RANGE_TOO_LONG', error: `Rentang pengajuan maksimal ${MAX_LEAVE_SPAN_DAYS + 1} hari.` };
  }
  if (!reason) {
    return { success: false, statusCode: 400, code: 'INVALID_REASON', error: 'Alasan pengajuan wajib diisi.' };
  }

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const actorUser = (usersRes.data || []).find(u => u.id === actor.id && u.active);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun pengaju tidak ditemukan atau tidak aktif.' };
  }

  const policyRes = await getLeaveRolePolicyForRole(ctx, actorUser.role);
  if (!policyRes.success) return policyRes as any;
  const policy = policyRes.data;
  if (!policy || !policy.isLeaveEnabled || !policy.canRequestOwnLeave) {
    return { success: false, statusCode: 403, code: 'LEAVE_REQUEST_FORBIDDEN', error: `Role ${actorUser.role} tidak diizinkan mengajukan cuti/izin.` };
  }

  // Check conflicts against existing non-'auto' APPROVED schedules or PENDING requests,
  // while collecting APPROVED 'auto' rows so CUTI deduction excludes published rotating off-days.
  let existingApprovedSchedulesInRange: Array<{ scheduleDate: string; status: string; source?: string | null }> = [];
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const [schedListRes, pendingConflictRes] = await Promise.all([
      client
        .from('staff_work_schedules')
        .select('*')
        .eq('user_id', actorUser.id)
        .eq('status', 'APPROVED')
        .gte('schedule_date', startDate)
        .lte('schedule_date', endDate),
      client
        .from('staff_leave_requests')
        .select('id, start_date, end_date, leave_type')
        .eq('user_id', actorUser.id)
        .eq('status', 'PENDING')
        .lte('start_date', endDate)
        .gte('end_date', startDate)
        .limit(1)
    ]);
    if (schedListRes.error && isLeaveSchemaMissingError(schedListRes.error)) return schemaNotInitializedResult();
    const existingRows = (schedListRes.data || []).map(mapWorkScheduleRow);
    existingApprovedSchedulesInRange = existingRows;
    const schedConflict = existingRows.find(s => s.source !== 'auto');
    if (schedConflict) {
      return {
        success: false,
        statusCode: 409,
        code: 'SCHEDULE_DATE_CONFLICT',
        error: `Anda sudah memiliki jadwal ${schedConflict.leaveType} yang disetujui pada tanggal ${schedConflict.scheduleDate}.`
      };
    }
    if (pendingConflictRes.data && pendingConflictRes.data.length > 0) {
      const p = pendingConflictRes.data[0];
      return {
        success: false,
        statusCode: 409,
        code: 'PENDING_REQUEST_OVERLAP',
        error: `Anda masih memiliki pengajuan PENDING (${p.leave_type} ${p.start_date} s.d. ${p.end_date}) yang tumpang tindih.`
      };
    }
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    existingApprovedSchedulesInRange = ctx.localWorkSchedules!.filter(
      s => s.userId === actorUser.id && s.status === 'APPROVED' && s.scheduleDate >= startDate && s.scheduleDate <= endDate
    );
    const schedConflict = existingApprovedSchedulesInRange.find(s => s.source !== 'auto') as StaffWorkSchedule | undefined;
    if (schedConflict) {
      return {
        success: false,
        statusCode: 409,
        code: 'SCHEDULE_DATE_CONFLICT',
        error: `Anda sudah memiliki jadwal ${schedConflict.leaveType} yang disetujui pada tanggal ${schedConflict.scheduleDate}.`
      };
    }
    const pendingConflict = ctx.localLeaveRequests!.find(
      r => r.userId === actorUser.id && r.status === 'PENDING' && r.startDate <= endDate && r.endDate >= startDate
    );
    if (pendingConflict) {
      return {
        success: false,
        statusCode: 409,
        code: 'PENDING_REQUEST_OVERLAP',
        error: `Anda masih memiliki pengajuan PENDING (${pendingConflict.leaveType} ${pendingConflict.startDate} s.d. ${pendingConflict.endDate}) yang tumpang tindih.`
      };
    }
  } else {
    return dbUnavailableResult();
  }

  // Compute CUTI-only quota breakdown (SAKIT/IZIN/LIBUR = 0; holidays, approved 'auto' schedules, & fixed off-days excluded)
  const [rulesRes, holRes] = await Promise.all([
    listScheduleRules(ctx),
    listNationalHolidays(ctx, { dateFrom: startDate, dateTo: endDate })
  ]);
  const rules = rulesRes.success ? (rulesRes.data || []) : [];
  const holidays = holRes.success ? (holRes.data || []) : [];
  const breakdown = calculateCutiDeductionBreakdown({
    leaveType,
    startDate,
    endDate,
    user: actorUser,
    rules,
    holidays,
    existingSchedules: existingApprovedSchedulesInRange
  });

  if (leaveType === 'CUTI') {
    for (const [yrStr, needed] of Object.entries(breakdown.perYearCounts)) {
      const qYear = Number(yrStr);
      if (needed <= 0) continue;
      const quotaRes = await listStaffQuotas(ctx, { id: 'system', role: 'super_admin' }, { year: qYear, userId: actorUser.id });
      if (!quotaRes.success) return quotaRes as any;
      const qRow = quotaRes.data?.[0];
      const remaining = qRow ? qRow.remainingDays : (policy.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA);
      if (remaining < needed) {
        return {
          success: false,
          statusCode: 409,
          code: 'INSUFFICIENT_LEAVE_QUOTA',
          error: `Sisa kuota CUTI tahun ${qYear} tidak mencukupi (tersisa ${remaining} hari, dibutuhkan ${needed} hari kerja).`,
          details: { quotaYear: qYear, remainingDays: remaining, requiredDays: needed }
        };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const reqId = `slr_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
  const shouldAutoApprove = Boolean(policy.autoApproveOwnRequest);

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient()!;
    const insertRow = {
      id: reqId,
      user_id: actorUser.id,
      user_name_snapshot: actorUser.name,
      user_role_snapshot: actorUser.role,
      contractor_id_snapshot: actorUser.contractorId || null,
      contractor_snapshot: actorUser.contractor || null,
      area_snapshot: actorUser.area || null,
      entry_source: 'self_request',
      leave_type: leaveType,
      start_date: startDate,
      end_date: endDate,
      quota_deducted_days: 0,
      reason,
      status: 'PENDING',
      submitted_by_id: actorUser.id,
      submitted_by_name: actorUser.name,
      submitted_by_role: actorUser.role,
      auto_approved: false,
      metadata: {
        ...(input.metadata || {}),
        estimatedCutiDeductDays: breakdown.deductibleDays,
        excludedHolidayDates: breakdown.excludedHolidayDates,
        excludedAutoScheduleDates: breakdown.excludedAutoScheduleDates,
        excludedWeeklyOffDates: breakdown.excludedWeeklyOffDates
      },
      created_at: nowIso,
      updated_at: nowIso
    };
    const { data, error } = await client
      .from('staff_leave_requests')
      .insert(insertRow)
      .select('*')
      .single();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'LEAVE_REQUEST_INSERT_FAILED', error: error.message };
    }

    // Multi-instance concurrency guard: ensure no concurrent overlapping PENDING request won earlier
    const overlapCheck = await client
      .from('staff_leave_requests')
      .select('id, start_date, end_date, leave_type, created_at')
      .eq('user_id', actorUser.id)
      .eq('status', 'PENDING')
      .lte('start_date', endDate)
      .gte('end_date', startDate)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (!overlapCheck.error && Array.isArray(overlapCheck.data) && overlapCheck.data.length > 1) {
      const winner = overlapCheck.data[0];
      if (winner && String(winner.id) !== reqId) {
        await client.from('staff_leave_requests').delete().eq('id', reqId);
        return {
          success: false,
          statusCode: 409,
          code: 'PENDING_REQUEST_OVERLAP',
          error: `Anda masih memiliki pengajuan PENDING (${winner.leave_type || leaveType} ${winner.start_date || startDate} s.d. ${winner.end_date || endDate}) yang tumpang tindih.`
        };
      }
    }

    let finalRequest = mapLeaveRequestRow(data);
    if (shouldAutoApprove) {
      const approveRes = await approveLeaveRequest(ctx, {
        id: actorUser.id,
        role: actorUser.role,
        name: actorUser.name,
        username: actorUser.username,
        contractorId: actorUser.contractorId,
        contractor: actorUser.contractor,
        area: actorUser.area
      }, reqId);
      if (!approveRes.success || !approveRes.data) {
        await client.from('staff_leave_requests').delete().eq('id', reqId);
        return approveRes as any;
      }
      finalRequest = approveRes.data.request;
    } else {
      await notifyScopedApproversOnPendingRequest(ctx, finalRequest, actor);
    }
    return {
      success: true,
      data: {
        request: finalRequest,
        quotaBreakdown: breakdown
      }
    };
  }

  // Local / Unit Test Mode
  ensureLocalLeaveContainers(ctx);
  const newReq: StaffLeaveRequest = {
    id: reqId,
    userId: actorUser.id,
    userNameSnapshot: actorUser.name,
    userRoleSnapshot: actorUser.role,
    contractorIdSnapshot: actorUser.contractorId || null,
    contractorSnapshot: actorUser.contractor || null,
    areaSnapshot: actorUser.area || null,
    entrySource: 'self_request',
    leaveType,
    startDate,
    endDate,
    totalDays: allDates.length,
    quotaDeductedDays: 0,
    reason,
    status: 'PENDING',
    submittedById: actorUser.id,
    submittedByName: actorUser.name,
    submittedByRole: actorUser.role,
    autoApproved: false,
    metadata: {
      ...(input.metadata || {}),
      estimatedCutiDeductDays: breakdown.deductibleDays,
      excludedHolidayDates: breakdown.excludedHolidayDates,
      excludedAutoScheduleDates: breakdown.excludedAutoScheduleDates,
      excludedWeeklyOffDates: breakdown.excludedWeeklyOffDates
    },
    createdAt: nowIso,
    updatedAt: nowIso
  };
  ctx.localLeaveRequests!.unshift(newReq);

  if (shouldAutoApprove) {
    const approveRes = await approveLeaveRequest(ctx, {
      id: actorUser.id,
      role: actorUser.role,
      name: actorUser.name,
      username: actorUser.username,
      contractorId: actorUser.contractorId,
      contractor: actorUser.contractor,
      area: actorUser.area
    }, reqId);
    if (!approveRes.success || !approveRes.data) {
      ctx.localLeaveRequests = ctx.localLeaveRequests!.filter(r => r.id !== reqId);
      return approveRes as any;
    }
    return {
      success: true,
      data: {
        request: approveRes.data.request,
        quotaBreakdown: breakdown
      }
    };
  }

  ctx.saveLocalDb?.();
  await notifyScopedApproversOnPendingRequest(ctx, newReq, actor);
  return {
    success: true,
    data: {
      request: newReq,
      quotaBreakdown: breakdown
    }
  };
}

export async function approveLeaveRequest(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  requestId: string
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaDeductedDays: number }>> {
  const cleanId = String(requestId || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID pengajuan wajib diisi.' };
  return withAsyncLock(`req_transition:${cleanId}`, () => approveLeaveRequestUnlocked(ctx, actor, cleanId));
}

async function approveLeaveRequestUnlocked(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  cleanId: string
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaDeductedDays: number }>> {

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    if (normStr(actor.role) === 'leader') {
      const [usersRes, reqCheck] = await Promise.all([
        fetchActiveUsers(ctx),
        client.from('staff_leave_requests').select('*').eq('id', cleanId).maybeSingle()
      ]);
      if (reqCheck.error && isLeaveSchemaMissingError(reqCheck.error)) return schemaNotInitializedResult();
      if (usersRes.success && reqCheck.data) {
        const actorUserDb = (usersRes.data || []).find(u => u.id === actor.id && u.active);
        const reqMapped = mapLeaveRequestRow(reqCheck.data);
        if (reqMapped.userId !== actor.id) {
          if (!actorUserDb || !isLeaderScopeVerified(actorUserDb)) {
            return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Contractor atau Area Leader tidak dapat diverifikasi.' };
          }
          const targetUserDb = (usersRes.data || []).find(u => u.id === reqMapped.userId);
          const targetRole = normStr(targetUserDb?.role ?? reqMapped.userRoleSnapshot);
          if (targetRole !== 'installer') {
            return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Target role di luar kebijakan approver.' };
          }
          if (!doesStaffScopeMatch(actorUserDb, {
            contractorId: targetUserDb?.contractorId ?? reqMapped.contractorIdSnapshot,
            contractor: targetUserDb?.contractor ?? reqMapped.contractorSnapshot,
            area: targetUserDb?.area ?? reqMapped.areaSnapshot
          })) {
            return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
          }
        }
      }
    }
    const { data, error } = await client.rpc('morajaws_approve_staff_leave_tx', {
      p_request_id: cleanId,
      p_actor_id: actor.id,
      p_actor_name: actor.name || actor.username || null,
      p_actor_role: actor.role
    });
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'APPROVE_RPC_FAILED', error: error.message };
    }
    const payload: any = data || {};
    if (!payload.success) {
      return {
        success: false,
        statusCode: mapRpcErrorStatus(payload.code),
        code: payload.code || 'APPROVE_FAILED',
        error: payload.message || 'Gagal menyetujui pengajuan.',
        details: payload
      };
    }
    const approvedReq = mapLeaveRequestRow(payload.request);
    if (!approvedReq.autoApproved && approvedReq.userId !== actor.id) {
      await createStaffNotification(ctx, {
        userId: approvedReq.userId,
        notificationType: 'leave_request_approved',
        severity: 'success',
        title: `Pengajuan ${approvedReq.leaveType} Disetujui`,
        message: `Pengajuan ${approvedReq.leaveType} Anda tanggal ${approvedReq.startDate} s.d. ${approvedReq.endDate} telah disetujui oleh ${actor.name || actor.id}.`,
        targetTab: 'leave_management',
        entityType: 'staff_leave_request',
        entityId: approvedReq.id,
        actor,
        dedupeKey: `leave_approved:${approvedReq.id}:${approvedReq.userId}`
      });
    }
    return {
      success: true,
      data: {
        request: approvedReq,
        quotaDeductedDays: Number(payload.quotaDeductedDays ?? approvedReq.quotaDeductedDays ?? 0)
      }
    };
  }

  // Local / Unit Test Mode (mirrors morajaws_approve_staff_leave_tx)
  if (!ctx.isLocalJsonModeAllowed) return dbUnavailableResult();
  ensureLocalLeaveContainers(ctx);

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const actorUser = (usersRes.data || []).find(u => u.id === actor.id && u.active);
  if (!actorUser) {
    return { success: false, statusCode: 404, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }
  if (normStr(actorUser.role) !== normStr(actor.role)) {
    return { success: false, statusCode: 403, code: 'ACTOR_ROLE_MISMATCH', error: 'Role operator tidak sesuai dengan data akun authoritative.' };
  }
  const actorPolRes = await getLeaveRolePolicyForRole(ctx, actorUser.role);
  const actorPolicy = actorPolRes.data;
  if (!actorPolicy || !actorPolicy.isLeaveEnabled) {
    return { success: false, statusCode: 403, code: 'ROLE_POLICY_DISABLED', error: 'Kebijakan jadwal/cuti untuk role tidak aktif.' };
  }

  const reqRow = ctx.localLeaveRequests!.find(r => r.id === cleanId);
  if (!reqRow) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Pengajuan tidak ditemukan.' };
  if (reqRow.status !== 'PENDING') {
    return { success: false, statusCode: 409, code: 'INVALID_STATUS_TRANSITION', error: `Pengajuan sudah berstatus ${reqRow.status}.` };
  }

  const targetUser = (usersRes.data || []).find(u => u.id === reqRow.userId) || {
    id: reqRow.userId,
    role: reqRow.userRoleSnapshot,
    contractorId: reqRow.contractorIdSnapshot,
    contractor: reqRow.contractorSnapshot,
    area: reqRow.areaSnapshot
  };

  const isSelf = reqRow.userId === actorUser.id;
  if (isSelf) {
    if (!actorPolicy.autoApproveOwnRequest) {
      return { success: false, statusCode: 403, code: 'SELF_APPROVAL_FORBIDDEN', error: 'Tidak diperbolehkan menyetujui pengajuan sendiri.' };
    }
  } else {
    if (!actorPolicy.canApproveSubordinates || actorPolicy.approverScope === 'none') {
      return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Role tidak berwenang menyetujui pengajuan staff lain.' };
    }
    if (normStr(actorUser.role) === 'leader') {
      if (!isLeaderScopeVerified(actorUser)) {
        return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Contractor atau Area Leader tidak dapat diverifikasi.' };
      }
      if (normStr(targetUser.role) !== 'installer') {
        return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Leader hanya dapat menyetujui pengajuan installer.' };
      }
      if (!doesStaffScopeMatch(actorUser, targetUser)) {
        return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
      }
    } else if (normStr(actorUser.role) !== 'super_admin') {
      if (!actorPolicy.targetRoles.some(r => normStr(r) === normStr(targetUser.role))) {
        return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Target role di luar kebijakan approver.' };
      }
      if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, targetUser)) {
        return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
      }
    }
  }

  const targetUserRecord = (usersRes.data || []).find(u => u.id === reqRow.userId);
  if (targetUserRecord) {
    const lockedUntilRaw = targetUserRecord.lockedUntil ?? targetUserRecord.payload?.lockedUntil;
    const lockedUntilMs = lockedUntilRaw ? Date.parse(String(lockedUntilRaw)) : NaN;
    const isLockedByTime = Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now();
    const acctStatus = normStr(targetUserRecord.accountStatus ?? targetUserRecord.account_status ?? targetUserRecord.payload?.accountStatus);
    const isInactive = targetUserRecord.active === false || targetUserRecord.isArchived === true;
    if (isInactive || isLockedByTime || acctStatus === 'locked') {
      return {
        success: false,
        statusCode: 409,
        code: 'TARGET_USER_INACTIVE_OR_LOCKED',
        error: 'Akun staff target tidak aktif atau sedang terkunci.'
      };
    }
  }

  const existingRangeSchedules = ctx.localWorkSchedules!.filter(
    s => s.userId === reqRow.userId && s.status === 'APPROVED' && s.scheduleDate >= reqRow.startDate && s.scheduleDate <= reqRow.endDate
  );
  const conflict = existingRangeSchedules.find(s => s.source !== 'auto');
  if (conflict) {
    return {
      success: false,
      statusCode: 409,
      code: 'SCHEDULE_DATE_CONFLICT',
      error: `Staff sudah memiliki jadwal ${conflict.leaveType} yang disetujui pada tanggal ${conflict.scheduleDate}.`
    };
  }

  const rules = (await listScheduleRules(ctx)).data || [];
  const holidays = (await listNationalHolidays(ctx, { dateFrom: reqRow.startDate, dateTo: reqRow.endDate })).data || [];
  // Evaluate CUTI deductibility BEFORE superseding overlapping 'auto' rows so published 'auto' days do not deduct quota.
  const breakdown = calculateCutiDeductionBreakdown({
    leaveType: reqRow.leaveType,
    startDate: reqRow.startDate,
    endDate: reqRow.endDate,
    user: targetUser,
    rules,
    holidays,
    existingSchedules: existingRangeSchedules
  });

  const nowIso = new Date().toISOString();
  const targetPol = (await getLeaveRolePolicyForRole(ctx, targetUser.role)).data;
  const targetDefaultQuota = targetPol?.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA;

  if (reqRow.leaveType === 'CUTI') {
    const neededYears = Object.entries(breakdown.perYearCounts)
      .map(([yrStr, needed]) => ({ qYear: Number(yrStr), needed }))
      .filter(e => e.needed > 0)
      .sort((a, b) => a.qYear - b.qYear);

    // Pass 1: validate sufficiency across ALL years before creating or mutating any quota row.
    for (const { qYear, needed } of neededYears) {
      const qRow = ctx.localQuotas!.find(q => q.userId === reqRow.userId && q.quotaYear === qYear);
      const available = qRow
        ? qRow.annualQuotaDays + qRow.carryOverDays + qRow.adjustmentDays - qRow.usedDays
        : targetDefaultQuota;
      if (available < needed) {
        return {
          success: false,
          statusCode: 409,
          code: 'INSUFFICIENT_LEAVE_QUOTA',
          error: `Sisa kuota CUTI tahun ${qYear} tidak mencukupi (tersisa ${Math.max(0, available)} hari, dibutuhkan ${needed} hari kerja).`
        };
      }
    }

    // Pass 2: all years passed validation -> insert missing rows and deduct usedDays.
    for (const { qYear, needed } of neededYears) {
      let qRow = ctx.localQuotas!.find(q => q.userId === reqRow.userId && q.quotaYear === qYear);
      if (!qRow) {
        qRow = {
          id: `slq_${crypto.createHash('md5').update(`${reqRow.userId}:${qYear}`).digest('hex').slice(0, 18)}`,
          userId: reqRow.userId,
          quotaYear: qYear,
          annualQuotaDays: targetDefaultQuota,
          carryOverDays: 0,
          adjustmentDays: 0,
          usedDays: 0,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        ctx.localQuotas!.push(qRow);
      }
      qRow.usedDays += needed;
      qRow.updatedAt = nowIso;
    }
  }

  // Supersede any overlapping APPROVED 'auto' schedule rows cleanly
  for (const s of ctx.localWorkSchedules!) {
    if (
      s.userId === reqRow.userId &&
      s.status === 'APPROVED' &&
      s.source === 'auto' &&
      s.scheduleDate >= reqRow.startDate &&
      s.scheduleDate <= reqRow.endDate
    ) {
      s.status = 'SUPERSEDED';
      s.supersededByRequestId = reqRow.id;
      s.deductsQuota = false;
      s.updatedAt = nowIso;
    }
  }

  reqRow.status = 'APPROVED';
  reqRow.quotaDeductedDays = breakdown.deductibleDays;
  reqRow.approverId = actorUser.id;
  reqRow.approverName = actorUser.name || actorUser.username || actorUser.id;
  reqRow.approverRole = actorUser.role;
  reqRow.approvedAt = nowIso;
  reqRow.autoApproved = isSelf && Boolean(actorPolicy.autoApproveOwnRequest);
  reqRow.updatedAt = nowIso;

  const deductibleSet = new Set(breakdown.deductibleDates);
  const src: 'leave_request' | 'leader_schedule' | 'admin_schedule' =
    reqRow.entrySource === 'leader_schedule' || reqRow.entrySource === 'admin_schedule'
      ? reqRow.entrySource
      : 'leave_request';

  for (const day of enumerateWibDates(reqRow.startDate, reqRow.endDate)) {
    const schedId = `sws_${crypto.createHash('md5').update(`${reqRow.id}:${day}`).digest('hex').slice(0, 20)}`;
    ctx.localWorkSchedules!.push({
      id: schedId,
      requestId: reqRow.id,
      userId: reqRow.userId,
      scheduleDate: day,
      leaveType: reqRow.leaveType,
      deductsQuota: reqRow.leaveType === 'CUTI' && deductibleSet.has(day),
      status: 'APPROVED',
      source: src,
      supersededByRequestId: null,
      contractorIdSnapshot: reqRow.contractorIdSnapshot,
      contractorSnapshot: reqRow.contractorSnapshot,
      areaSnapshot: reqRow.areaSnapshot,
      notes: reqRow.reason,
      approvedById: actorUser.id,
      approvedByName: actorUser.name,
      approvedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    });
  }
  ctx.saveLocalDb?.();

  if (!reqRow.autoApproved && reqRow.userId !== actorUser.id) {
    await createStaffNotification(ctx, {
      userId: reqRow.userId,
      notificationType: 'leave_request_approved',
      severity: 'success',
      title: `Pengajuan ${reqRow.leaveType} Disetujui`,
      message: `Pengajuan ${reqRow.leaveType} Anda tanggal ${reqRow.startDate} s.d. ${reqRow.endDate} telah disetujui oleh ${actorUser.name}.`,
      targetTab: 'leave_management',
      entityType: 'staff_leave_request',
      entityId: reqRow.id,
      actor,
      dedupeKey: `leave_approved:${reqRow.id}:${reqRow.userId}`
    });
  }

  return { success: true, data: { request: reqRow, quotaDeductedDays: breakdown.deductibleDays } };
}

export async function createDirectStaffSchedule(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    targetUserId: string;
    leaveType: string;
    startDate: string;
    endDate: string;
    reason: string;
    metadata?: Record<string, any>;
  }
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaDeductedDays: number }>> {
  const targetUserId = String(input.targetUserId || '').trim();
  const leaveType = String(input.leaveType || '').trim().toUpperCase() as LeaveType;
  const startDate = String(input.startDate || '').trim();
  const endDate = String(input.endDate || startDate).trim();
  const reason = String(input.reason || '').trim();

  if (!targetUserId) return { success: false, statusCode: 400, code: 'INVALID_TARGET_USER', error: 'Target staff wajib dipilih.' };
  if (!VALID_LEAVE_TYPES.has(leaveType)) return { success: false, statusCode: 400, code: 'INVALID_LEAVE_TYPE', error: 'Tipe jadwal tidak valid.' };
  if (!isValidWibDate(startDate) || !isValidWibDate(endDate) || endDate < startDate) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE_RANGE', error: 'Rentang tanggal tidak valid (YYYY-MM-DD).' };
  }
  const dates = enumerateWibDates(startDate, endDate);
  if (dates.length - 1 > MAX_LEAVE_SPAN_DAYS) {
    return { success: false, statusCode: 400, code: 'DATE_RANGE_TOO_LONG', error: `Rentang jadwal maksimal ${MAX_LEAVE_SPAN_DAYS + 1} hari.` };
  }
  if (!reason) return { success: false, statusCode: 400, code: 'INVALID_REASON', error: 'Alasan jadwal wajib diisi.' };

  const actorRole = normStr(actor.role);
  const entrySource: 'leader_schedule' | 'admin_schedule' =
    actorRole === 'super_admin' ? 'admin_schedule' : 'leader_schedule';
  const reqId = `slr_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const activeUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const actorUser = activeUsers.find(u => u.id === actor.id);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak aktif atau tidak ditemukan.' };
  }
  const authoritativeActorRole = normStr(actorUser.role);
  if (authoritativeActorRole !== 'super_admin' && authoritativeActorRole !== 'leader') {
    return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Hanya Superadmin atau Leader yang berwenang mengatur jadwal langsung.' };
  }

  const targetUser = activeUsers.find(u => u.id === targetUserId);
  if (!targetUser) {
    return { success: false, statusCode: 404, code: 'TARGET_USER_NOT_FOUND_OR_INACTIVE', error: 'Target staff tidak ditemukan atau tidak aktif.' };
  }

  // Enforce strict role separation BEFORE calling Supabase RPC or local store:
  // Superadmin manages non-Installer only (Installers are READ ONLY for Superadmin);
  // Leader manages Installer only within verified Contractor + Area.
  const manageCheck = canActorManageStaffSchedule(actorUser, targetUser);
  if (!manageCheck.allowed) {
    return {
      success: false,
      statusCode: manageCheck.statusCode || 403,
      code: manageCheck.code,
      error: manageCheck.error
    };
  }

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client.rpc('morajaws_create_direct_staff_schedule_tx', {
      p_request_id: reqId,
      p_target_user_id: targetUser.id,
      p_target_user_name: targetUser.name,
      p_target_user_role: targetUser.role,
      p_contractor_id: targetUser.contractorId || null,
      p_contractor: targetUser.contractor || null,
      p_area: targetUser.area || null,
      p_entry_source: entrySource,
      p_leave_type: leaveType,
      p_start_date: startDate,
      p_end_date: endDate,
      p_reason: reason,
      p_actor_id: actorUser.id,
      p_actor_name: actorUser.name || actorUser.username || null,
      p_actor_role: actorUser.role,
      p_metadata: input.metadata || {}
    });
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'DIRECT_SCHEDULE_RPC_FAILED', error: error.message };
    }
    const payload: any = data || {};
    if (!payload.success) {
      return {
        success: false,
        statusCode: mapRpcErrorStatus(payload.code),
        code: payload.code || 'DIRECT_SCHEDULE_FAILED',
        error: payload.message || 'Gagal membuat jadwal staff.',
        details: payload
      };
    }
    const savedReq = mapLeaveRequestRow(payload.request);
    if (savedReq.userId !== actorUser.id) {
      await createStaffNotification(ctx, {
        userId: savedReq.userId,
        notificationType: 'staff_schedule_assigned',
        severity: 'info',
        title: `Jadwal ${savedReq.leaveType} Ditetapkan`,
        message: `${actorUser.name || actorUser.role} menetapkan jadwal ${savedReq.leaveType} untuk Anda tanggal ${savedReq.startDate} s.d. ${savedReq.endDate}.`,
        targetTab: 'leave_management',
        entityType: 'staff_leave_request',
        entityId: savedReq.id,
        actor,
        dedupeKey: `direct_sched:${savedReq.id}:${savedReq.userId}`
      });
    }
    return {
      success: true,
      data: {
        request: savedReq,
        quotaDeductedDays: Number(payload.quotaDeductedDays ?? savedReq.quotaDeductedDays ?? 0)
      }
    };
  }

  // Local / Test mode (mirrors morajaws_create_direct_staff_schedule_tx)
  if (!ctx.isLocalJsonModeAllowed) return dbUnavailableResult();
  ensureLocalLeaveContainers(ctx);

  const actorPolicy = (await getLeaveRolePolicyForRole(ctx, actorUser.role)).data;
  const targetPolicy = (await getLeaveRolePolicyForRole(ctx, targetUser.role)).data;
  if (!actorPolicy || !actorPolicy.isLeaveEnabled) {
    return { success: false, statusCode: 403, code: 'ROLE_POLICY_DISABLED', error: 'Kebijakan role operator tidak aktif.' };
  }
  if (authoritativeActorRole !== 'super_admin') {
    if (!targetPolicy || !targetPolicy.isLeaveEnabled || !targetPolicy.canBeScheduled) {
      return { success: false, statusCode: 403, code: 'TARGET_ROLE_NOT_SCHEDULABLE', error: 'Role target tidak dapat dijadwalkan.' };
    }
  } else if (targetPolicy && (!targetPolicy.isLeaveEnabled || !targetPolicy.canBeScheduled)) {
    return { success: false, statusCode: 403, code: 'TARGET_ROLE_NOT_SCHEDULABLE', error: 'Role target tidak dapat dijadwalkan.' };
  }

  if (targetUser.id === actorUser.id) {
    if (!actorPolicy.autoApproveOwnRequest) {
      return { success: false, statusCode: 403, code: 'SELF_APPROVAL_FORBIDDEN', error: 'Tidak diperbolehkan menyetujui jadwal diri sendiri secara langsung.' };
    }
  } else {
    if (!actorPolicy.canApproveSubordinates || !actorPolicy.autoApproveDirectSchedule || actorPolicy.approverScope === 'none') {
      return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Role tidak berwenang membuat jadwal langsung untuk staff lain.' };
    }
    if (authoritativeActorRole !== 'super_admin') {
      if (!actorPolicy.targetRoles.some(r => normStr(r) === normStr(targetUser.role))) {
        return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role target di luar kebijakan.' };
      }
      if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, targetUser)) {
        return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff berada di luar cakupan kontraktor/area Anda.' };
      }
    }
  }

  const isAutoGenerated = Boolean(input.metadata?.autoGenerated === true || input.metadata?.scheduleSource === 'auto');
  const schedSource: 'auto' | 'leader_schedule' | 'admin_schedule' = isAutoGenerated ? 'auto' : entrySource;

  const existingRangeSchedules = ctx.localWorkSchedules!.filter(
    s => s.userId === targetUser.id && s.status === 'APPROVED' && s.scheduleDate >= startDate && s.scheduleDate <= endDate
  );
  const conflict = existingRangeSchedules.find(s => (schedSource === 'auto' ? true : s.source !== 'auto'));
  if (conflict) {
    return {
      success: false,
      statusCode: 409,
      code: 'SCHEDULE_DATE_CONFLICT',
      error: `Staff sudah memiliki jadwal ${conflict.leaveType} yang disetujui pada tanggal ${conflict.scheduleDate}.`
    };
  }

  const rules = (await listScheduleRules(ctx)).data || [];
  const holidays = (await listNationalHolidays(ctx, { dateFrom: startDate, dateTo: endDate })).data || [];
  // Evaluate CUTI deductibility BEFORE superseding overlapping 'auto' rows.
  const breakdown = calculateCutiDeductionBreakdown({
    leaveType,
    startDate,
    endDate,
    user: targetUser,
    rules,
    holidays,
    existingSchedules: existingRangeSchedules
  });

  const nowIso = new Date().toISOString();
  if (leaveType === 'CUTI') {
    const defaultQ = targetPolicy.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA;
    const neededYears = Object.entries(breakdown.perYearCounts)
      .map(([yrStr, needed]) => ({ qYear: Number(yrStr), needed }))
      .filter(e => e.needed > 0)
      .sort((a, b) => a.qYear - b.qYear);

    // Pass 1: validate sufficiency across ALL years before creating or mutating any quota row.
    for (const { qYear, needed } of neededYears) {
      const qRow = ctx.localQuotas!.find(q => q.userId === targetUser.id && q.quotaYear === qYear);
      const available = qRow
        ? qRow.annualQuotaDays + qRow.carryOverDays + qRow.adjustmentDays - qRow.usedDays
        : defaultQ;
      if (available < needed) {
        return {
          success: false,
          statusCode: 409,
          code: 'INSUFFICIENT_LEAVE_QUOTA',
          error: `Sisa kuota CUTI tahun ${qYear} tidak mencukupi (tersisa ${Math.max(0, available)} hari, dibutuhkan ${needed} hari kerja).`
        };
      }
    }

    // Pass 2: all years passed validation -> insert missing rows and deduct usedDays.
    for (const { qYear, needed } of neededYears) {
      let qRow = ctx.localQuotas!.find(q => q.userId === targetUser.id && q.quotaYear === qYear);
      if (!qRow) {
        qRow = {
          id: `slq_${crypto.createHash('md5').update(`${targetUser.id}:${qYear}`).digest('hex').slice(0, 18)}`,
          userId: targetUser.id,
          quotaYear: qYear,
          annualQuotaDays: defaultQ,
          carryOverDays: 0,
          adjustmentDays: 0,
          usedDays: 0,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        ctx.localQuotas!.push(qRow);
      }
      qRow.usedDays += needed;
      qRow.updatedAt = nowIso;
    }
  }

  if (schedSource !== 'auto') {
    for (const s of ctx.localWorkSchedules!) {
      if (
        s.userId === targetUser.id &&
        s.status === 'APPROVED' &&
        s.source === 'auto' &&
        s.scheduleDate >= startDate &&
        s.scheduleDate <= endDate
      ) {
        s.status = 'SUPERSEDED';
        s.supersededByRequestId = reqId;
        s.deductsQuota = false;
        s.updatedAt = nowIso;
      }
    }
  }

  const newReq: StaffLeaveRequest = {
    id: reqId,
    userId: targetUser.id,
    userNameSnapshot: targetUser.name,
    userRoleSnapshot: targetUser.role,
    contractorIdSnapshot: targetUser.contractorId || null,
    contractorSnapshot: targetUser.contractor || null,
    areaSnapshot: targetUser.area || null,
    entrySource,
    leaveType,
    startDate,
    endDate,
    totalDays: dates.length,
    quotaDeductedDays: breakdown.deductibleDays,
    reason,
    status: 'APPROVED',
    submittedById: actorUser.id,
    submittedByName: actorUser.name,
    submittedByRole: actorUser.role,
    approverId: actorUser.id,
    approverName: actorUser.name,
    approverRole: actorUser.role,
    approvedAt: nowIso,
    autoApproved: true,
    metadata: input.metadata || {},
    createdAt: nowIso,
    updatedAt: nowIso
  };
  ctx.localLeaveRequests!.unshift(newReq);

  const deductSet = new Set(breakdown.deductibleDates);
  for (const day of dates) {
    ctx.localWorkSchedules!.push({
      id: `sws_${crypto.createHash('md5').update(`${reqId}:${day}`).digest('hex').slice(0, 20)}`,
      requestId: reqId,
      userId: targetUser.id,
      scheduleDate: day,
      leaveType,
      deductsQuota: leaveType === 'CUTI' && deductSet.has(day),
      status: 'APPROVED',
      source: schedSource,
      supersededByRequestId: null,
      contractorIdSnapshot: targetUser.contractorId || null,
      contractorSnapshot: targetUser.contractor || null,
      areaSnapshot: targetUser.area || null,
      notes: reason,
      approvedById: actorUser.id,
      approvedByName: actorUser.name,
      approvedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    });
  }
  ctx.saveLocalDb?.();

  if (targetUser.id !== actorUser.id) {
    await createStaffNotification(ctx, {
      userId: targetUser.id,
      notificationType: 'staff_schedule_assigned',
      severity: 'info',
      title: `Jadwal ${leaveType} Ditetapkan`,
      message: `${actorUser.name} menetapkan jadwal ${leaveType} tanggal ${startDate} s.d. ${endDate}.`,
      targetTab: 'leave_management',
      entityType: 'staff_leave_request',
      entityId: reqId,
      actor,
      dedupeKey: `direct_sched:${reqId}:${targetUser.id}`
    });
  }

  return { success: true, data: { request: newReq, quotaDeductedDays: breakdown.deductibleDays } };
}

export async function rejectLeaveRequest(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  requestId: string,
  rejectionReason: string
): Promise<ServiceResult<StaffLeaveRequest>> {
  const cleanId = String(requestId || '').trim();
  const reason = String(rejectionReason || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID pengajuan wajib diisi.' };
  if (reason.length < 3) {
    return { success: false, statusCode: 400, code: 'INVALID_REJECTION_REASON', error: 'Alasan penolakan wajib diisi minimal 3 karakter.' };
  }
  return withAsyncLock(`req_transition:${cleanId}`, () => rejectLeaveRequestUnlocked(ctx, actor, cleanId, reason));
}

async function rejectLeaveRequestUnlocked(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  cleanId: string,
  reason: string
): Promise<ServiceResult<StaffLeaveRequest>> {

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const actorUser = (usersRes.data || []).find(u => u.id === actor.id && u.active);
  if (!actorUser) return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun approver tidak aktif.' };

  const actorPolicy = (await getLeaveRolePolicyForRole(ctx, actorUser.role)).data;
  if (!actorPolicy || !actorPolicy.isLeaveEnabled || !actorPolicy.canApproveSubordinates || actorPolicy.approverScope === 'none') {
    return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Anda tidak berwenang menolak pengajuan cuti/izin.' };
  }

  let reqRow: StaffLeaveRequest | null = null;
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { data, error } = await client
      .from('staff_leave_requests')
      .select('*')
      .eq('id', cleanId)
      .maybeSingle();
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'QUERY_FAILED', error: error.message };
    }
    reqRow = data ? mapLeaveRequestRow(data) : null;
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    reqRow = ctx.localLeaveRequests!.find(r => r.id === cleanId) || null;
  } else {
    return dbUnavailableResult();
  }

  if (!reqRow) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Pengajuan tidak ditemukan.' };
  if (reqRow.status !== 'PENDING') {
    return { success: false, statusCode: 409, code: 'INVALID_STATUS_TRANSITION', error: `Pengajuan berstatus ${reqRow.status} tidak dapat ditolak.` };
  }
  if (reqRow.userId === actorUser.id) {
    return { success: false, statusCode: 403, code: 'SELF_REJECTION_FORBIDDEN', error: 'Gunakan batalkan (cancel) untuk pengajuan Anda sendiri.' };
  }
  if (normStr(actorUser.role) === 'leader') {
    if (!isLeaderScopeVerified(actorUser)) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Contractor atau Area Leader tidak dapat diverifikasi.' };
    }
    if (normStr(reqRow.userRoleSnapshot) !== 'installer') {
      return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role pengaju di luar kebijakan Anda.' };
    }
    if (!doesStaffScopeMatch(actorUser, {
      contractorId: reqRow.contractorIdSnapshot,
      contractor: reqRow.contractorSnapshot,
      area: reqRow.areaSnapshot
    })) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Pengaju berada di luar cakupan kontraktor/area Anda.' };
    }
  } else if (normStr(actorUser.role) !== 'super_admin') {
    if (!actorPolicy.targetRoles.some(r => normStr(r) === normStr(reqRow!.userRoleSnapshot))) {
      return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role pengaju di luar kebijakan Anda.' };
    }
    if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, {
      contractorId: reqRow.contractorIdSnapshot,
      contractor: reqRow.contractorSnapshot,
      area: reqRow.areaSnapshot
    })) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Pengaju berada di luar cakupan kontraktor/area Anda.' };
    }
  }

  const nowIso = new Date().toISOString();
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient()!;
    const { data, error } = await client
      .from('staff_leave_requests')
      .update({
        status: 'REJECTED',
        rejected_by_id: actorUser.id,
        rejected_by_name: actorUser.name,
        rejected_by_role: actorUser.role,
        rejected_at: nowIso,
        rejection_reason: reason,
        updated_at: nowIso
      })
      .eq('id', cleanId)
      .eq('status', 'PENDING')
      .select('*')
      .maybeSingle();
    if (error) return { success: false, statusCode: 500, code: 'REJECT_FAILED', error: error.message };
    if (!data) return { success: false, statusCode: 409, code: 'INVALID_STATUS_TRANSITION', error: 'Status pengajuan berubah secara bersamaan.' };
    reqRow = mapLeaveRequestRow(data);
  } else {
    reqRow.status = 'REJECTED';
    reqRow.rejectedById = actorUser.id;
    reqRow.rejectedByName = actorUser.name;
    reqRow.rejectedByRole = actorUser.role;
    reqRow.rejectedAt = nowIso;
    reqRow.rejectionReason = reason;
    reqRow.updatedAt = nowIso;
    ctx.saveLocalDb?.();
  }

  await createStaffNotification(ctx, {
    userId: reqRow.userId,
    notificationType: 'leave_request_rejected',
    severity: 'warning',
    title: `Pengajuan ${reqRow.leaveType} Ditolak`,
    message: `Pengajuan ${reqRow.leaveType} tanggal ${reqRow.startDate} s.d. ${reqRow.endDate} ditolak oleh ${actorUser.name}. Alasan: ${reason}`,
    targetTab: 'leave_management',
    entityType: 'staff_leave_request',
    entityId: reqRow.id,
    actor,
    dedupeKey: `leave_rejected:${reqRow.id}:${reqRow.userId}`
  });

  return { success: true, data: reqRow };
}

export async function cancelLeaveRequest(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  requestId: string,
  reason?: string | null
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaRefundedDays: number; restoredAutoScheduleCount: number }>> {
  const cleanId = String(requestId || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID pengajuan/jadwal wajib diisi.' };
  return withAsyncLock(`req_transition:${cleanId}`, () => cancelLeaveRequestUnlocked(ctx, actor, cleanId, reason));
}

async function cancelLeaveRequestUnlocked(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  cleanId: string,
  reason?: string | null
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaRefundedDays: number; restoredAutoScheduleCount: number }>> {

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    if (normStr(actor.role) === 'leader') {
      const [usersRes, reqCheck] = await Promise.all([
        fetchActiveUsers(ctx),
        client.from('staff_leave_requests').select('*').eq('id', cleanId).maybeSingle()
      ]);
      if (reqCheck.error && isLeaveSchemaMissingError(reqCheck.error)) return schemaNotInitializedResult();
      if (usersRes.success && reqCheck.data) {
        const actorUserDb = (usersRes.data || []).find(u => u.id === actor.id && u.active);
        const reqMapped = mapLeaveRequestRow(reqCheck.data);
        if (reqMapped.userId !== actor.id) {
          if (!actorUserDb || !isLeaderScopeVerified(actorUserDb)) {
            return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Contractor atau Area Leader tidak dapat diverifikasi.' };
          }
          const targetUserDb = (usersRes.data || []).find(u => u.id === reqMapped.userId);
          const targetRole = normStr(targetUserDb?.role ?? reqMapped.userRoleSnapshot);
          if (targetRole !== 'installer') {
            return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role target di luar kebijakan.' };
          }
          if (!doesStaffScopeMatch(actorUserDb, {
            contractorId: targetUserDb?.contractorId ?? reqMapped.contractorIdSnapshot,
            contractor: targetUserDb?.contractor ?? reqMapped.contractorSnapshot,
            area: targetUserDb?.area ?? reqMapped.areaSnapshot
          })) {
            return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
          }
        }
      }
    }
    const { data, error } = await client.rpc('morajaws_cancel_staff_leave_tx', {
      p_request_id: cleanId,
      p_actor_id: actor.id,
      p_actor_name: actor.name || actor.username || null,
      p_actor_role: actor.role,
      p_reason: reason ? String(reason).trim() : null
    });
    if (error) {
      if (isLeaveSchemaMissingError(error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 500, code: 'CANCEL_RPC_FAILED', error: error.message };
    }
    const payload: any = data || {};
    if (!payload.success) {
      return {
        success: false,
        statusCode: mapRpcErrorStatus(payload.code),
        code: payload.code || 'CANCEL_FAILED',
        error: payload.message || 'Gagal membatalkan pengajuan/jadwal.',
        details: payload
      };
    }
    const cancelledReq = mapLeaveRequestRow(payload.request);
    if (cancelledReq.userId !== actor.id) {
      await createStaffNotification(ctx, {
        userId: cancelledReq.userId,
        notificationType: 'leave_request_cancelled',
        severity: 'warning',
        title: `Jadwal ${cancelledReq.leaveType} Dibatalkan`,
        message: `Jadwal ${cancelledReq.leaveType} tanggal ${cancelledReq.startDate} s.d. ${cancelledReq.endDate} dibatalkan oleh ${actor.name || actor.role}.${reason ? ` Alasan: ${reason}` : ''}`,
        targetTab: 'leave_management',
        entityType: 'staff_leave_request',
        entityId: cancelledReq.id,
        actor,
        dedupeKey: `leave_cancelled:${cancelledReq.id}:${cancelledReq.userId}`
      });
    }
    return {
      success: true,
      data: {
        request: cancelledReq,
        quotaRefundedDays: Number(payload.quotaRefundedDays ?? 0),
        restoredAutoScheduleCount: Number(payload.restoredAutoScheduleCount ?? 0)
      }
    };
  }

  // Local / Test mode (mirrors morajaws_cancel_staff_leave_tx)
  if (!ctx.isLocalJsonModeAllowed) return dbUnavailableResult();
  ensureLocalLeaveContainers(ctx);

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const actorUser = (usersRes.data || []).find(u => u.id === actor.id && u.active);
  if (!actorUser) return { success: false, statusCode: 404, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };

  const actorPolicy = (await getLeaveRolePolicyForRole(ctx, actorUser.role)).data;
  if (!actorPolicy || !actorPolicy.isLeaveEnabled) {
    return { success: false, statusCode: 403, code: 'ROLE_POLICY_DISABLED', error: 'Kebijakan jadwal/cuti tidak aktif.' };
  }

  const reqRow = ctx.localLeaveRequests!.find(r => r.id === cleanId);
  if (!reqRow) return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'Pengajuan/jadwal tidak ditemukan.' };
  if (reqRow.status !== 'PENDING' && reqRow.status !== 'APPROVED') {
    return { success: false, statusCode: 409, code: 'INVALID_STATUS_TRANSITION', error: `Status ${reqRow.status} tidak dapat dibatalkan.` };
  }

  const targetUser = (usersRes.data || []).find(u => u.id === reqRow.userId) || {
    id: reqRow.userId,
    role: reqRow.userRoleSnapshot,
    contractorId: reqRow.contractorIdSnapshot,
    contractor: reqRow.contractorSnapshot,
    area: reqRow.areaSnapshot
  };

  if (reqRow.userId === actorUser.id) {
    if (reqRow.status === 'PENDING') {
      if (!actorPolicy.canRequestOwnLeave && !actorPolicy.autoApproveOwnRequest) {
        return { success: false, statusCode: 403, code: 'CANCEL_NOT_AUTHORIZED', error: 'Role tidak diizinkan membatalkan pengajuan.' };
      }
    } else if (!actorPolicy.autoApproveOwnRequest) {
      return { success: false, statusCode: 403, code: 'SELF_CANCEL_APPROVED_FORBIDDEN', error: 'Jadwal yang sudah disetujui hanya dapat dibatalkan oleh approver berwenang.' };
    }
  } else {
    if (!actorPolicy.canApproveSubordinates || actorPolicy.approverScope === 'none') {
      return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Role tidak berwenang membatalkan jadwal staff lain.' };
    }
    if (normStr(actorUser.role) === 'leader') {
      if (!isLeaderScopeVerified(actorUser)) {
        return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Contractor atau Area Leader tidak dapat diverifikasi.' };
      }
      if (normStr(targetUser.role) !== 'installer') {
        return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role target di luar kebijakan.' };
      }
      if (!doesStaffScopeMatch(actorUser, targetUser)) {
        return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
      }
    } else if (normStr(actorUser.role) !== 'super_admin') {
      if (!actorPolicy.targetRoles.some(r => normStr(r) === normStr(targetUser.role))) {
        return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role target di luar kebijakan.' };
      }
      if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, targetUser)) {
        return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const todayWib = getJakartaDateWib();
  let refunded = 0;
  if (reqRow.status === 'APPROVED' && reqRow.leaveType === 'CUTI') {
    for (const s of ctx.localWorkSchedules!) {
      if (s.requestId === reqRow.id && s.status === 'APPROVED' && s.leaveType === 'CUTI' && s.deductsQuota) {
        const qYear = Number(s.scheduleDate.slice(0, 4));
        const qRow = ctx.localQuotas!.find(q => q.userId === reqRow.userId && q.quotaYear === qYear);
        if (qRow) {
          qRow.usedDays = Math.max(0, qRow.usedDays - 1);
          qRow.updatedAt = nowIso;
        }
        refunded += 1;
      }
    }
  }

  for (const s of ctx.localWorkSchedules!) {
    if (s.requestId === reqRow.id && s.status === 'APPROVED') {
      s.status = 'CANCELLED';
      s.deductsQuota = false;
      s.updatedAt = nowIso;
    }
  }

  // Restore any 'auto' schedules that had been SUPERSEDED by this request, if date >= today WIB
  // and no other APPROVED schedule exists on that (userId, scheduleDate).
  let restoredAutoScheduleCount = 0;
  for (const s of ctx.localWorkSchedules!) {
    if (
      s.supersededByRequestId === reqRow.id &&
      s.status === 'SUPERSEDED' &&
      s.source === 'auto' &&
      s.scheduleDate >= todayWib
    ) {
      const hasOtherApproved = ctx.localWorkSchedules!.some(
        other =>
          other.id !== s.id &&
          other.userId === s.userId &&
          other.scheduleDate === s.scheduleDate &&
          other.status === 'APPROVED'
      );
      if (!hasOtherApproved) {
        s.status = 'APPROVED';
        s.supersededByRequestId = null;
        s.updatedAt = nowIso;
        restoredAutoScheduleCount += 1;
      }
    }
  }

  reqRow.status = 'CANCELLED';
  reqRow.quotaDeductedDays = 0;
  reqRow.cancelledById = actorUser.id;
  reqRow.cancelledByName = actorUser.name;
  reqRow.cancelledByRole = actorUser.role;
  reqRow.cancelledAt = nowIso;
  reqRow.cancellationReason = reason ? String(reason).trim() : null;
  reqRow.updatedAt = nowIso;
  ctx.saveLocalDb?.();

  if (reqRow.userId !== actorUser.id) {
    await createStaffNotification(ctx, {
      userId: reqRow.userId,
      notificationType: 'leave_request_cancelled',
      severity: 'warning',
      title: `Jadwal ${reqRow.leaveType} Dibatalkan`,
      message: `Jadwal ${reqRow.leaveType} tanggal ${reqRow.startDate} s.d. ${reqRow.endDate} dibatalkan oleh ${actorUser.name || actorUser.role}.${reason ? ` Alasan: ${reason}` : ''}`,
      targetTab: 'leave_management',
      entityType: 'staff_leave_request',
      entityId: reqRow.id,
      actor,
      dedupeKey: `leave_cancelled:${reqRow.id}:${reqRow.userId}`
    });
  }

  return { success: true, data: { request: reqRow, quotaRefundedDays: refunded, restoredAutoScheduleCount } };
}

// ------------------------------------------------------------------------------
// 8. AUTO-GENERATE SCHEDULE PREVIEW & PUBLISH
// ------------------------------------------------------------------------------

export interface AutoSchedulePreviewItem {
  userId: string;
  userName: string;
  userRole: string;
  contractorId: string | null;
  contractor: string;
  area: string;
  scheduleDate: string;
  leaveType: 'LIBUR';
  rotationMode: RotationMode;
  ruleId: string;
  poolKey: string;
  poolSize: number;
  activeBeforeAssign?: number;
  offBeforeAssign?: number;
  activeAfterAssign: number;
  offOnDateAfterAssign: number;
}

export interface AutoScheduleDailyCoverageSummary {
  date: string;
  totalStaff: number;
  activeBefore: number;
  offBefore: number;
  activeAfter: number;
  offAfter: number;
  coverageBeforePct: number;
  coverageAfterPct: number;
  proposedOffCount: number;
  hasShortage: boolean;
}

export interface AutoSchedulePreviewWarning {
  date: string;
  poolKey: string;
  userId?: string;
  userName?: string;
  reasonCode: 'MIN_ACTIVE_STAFF_GUARD' | 'MAX_CONCURRENT_OFF_GUARD' | 'EXISTING_SCHEDULE_CONFLICT' | 'NATIONAL_HOLIDAY_SKIPPED';
  message: string;
}

export interface AutoSchedulePreviewResult {
  dateFrom: string;
  dateTo: string;
  totalStaffEvaluated: number;
  proposedCount: number;
  items: AutoSchedulePreviewItem[];
  nationalHolidaysInRange: StaffNationalHoliday[];
  warnings: AutoSchedulePreviewWarning[];
  dailyCoverageSummary?: AutoScheduleDailyCoverageSummary[];
}

export async function previewAutoGenerateSchedules(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    startDate: string;
    endDate: string;
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
    roleFilter?: string | null;
    userIds?: string[];
    ruleId?: string | null;
    overrideRotationMode?: RotationMode;
    overrideWeeklyOffDays?: number;
    overrideFixedWeekdays?: number[];
    overrideMinActiveStaff?: number;
    overrideMaxConcurrentOff?: number;
    respectNationalHolidays?: boolean;
  }
): Promise<ServiceResult<AutoSchedulePreviewResult>> {
  const actorRole = normStr(actor.role);
  if (actorRole !== 'super_admin' && actorRole !== 'leader') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin dan Leader yang dapat menjalankan penjadwalan otomatis.' };
  }

  const startDate = String(input.startDate || '').trim();
  const endDate = String(input.endDate || '').trim();
  if (!isValidWibDate(startDate) || !isValidWibDate(endDate) || endDate < startDate) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE_RANGE', error: 'Rentang tanggal tidak valid (YYYY-MM-DD).' };
  }
  const allDates = enumerateWibDates(startDate, endDate);
  if (allDates.length > 62) {
    return { success: false, statusCode: 400, code: 'DATE_RANGE_TOO_LONG', error: 'Preview penjadwalan otomatis maksimal 62 hari.' };
  }

  const [usersRes, policiesRes, rulesRes, holRes] = await Promise.all([
    fetchActiveUsers(ctx),
    listLeaveRolePolicies(ctx),
    listScheduleRules(ctx),
    listNationalHolidays(ctx, { dateFrom: startDate, dateTo: endDate })
  ]);
  if (!usersRes.success) return usersRes as any;
  if (!policiesRes.success) return policiesRes as any;
  if (!rulesRes.success) return rulesRes as any;

  const activeUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const actorUser = activeUsers.find(u => u.id === actor.id);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }
  const authoritativeActorRole = normStr(actorUser.role);
  if (authoritativeActorRole !== 'super_admin' && authoritativeActorRole !== 'leader') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin dan Leader yang dapat menjalankan penjadwalan otomatis.' };
  }

  const policyMap = new Map<string, StaffLeaveRolePolicy>();
  for (const p of policiesRes.data || []) policyMap.set(normStr(p.roleCode), p);

  const actorPolicy = policyMap.get(authoritativeActorRole);
  if (!actorPolicy || !actorPolicy.isLeaveEnabled || !actorPolicy.canApproveSubordinates) {
    return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Kebijakan role tidak mengizinkan penjadwalan otomatis.' };
  }

  // Role & scope validation:
  // - Leader: fail-closed on contractor/area + installer-only
  // - Superadmin: non-Installer only (Installer is READ ONLY — MANAGED BY LEADER)
  if (authoritativeActorRole === 'leader') {
    if (!isLeaderScopeVerified(actorUser)) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Contractor atau Area Leader tidak dapat diverifikasi.' };
    }
    if (input.roleFilter && normStr(input.roleFilter) !== 'installer') {
      return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Leader hanya dapat menjadwalkan role installer.' };
    }
    if (
      (input.contractorId || input.contractor) &&
      !doesContractorScopeMatchCanonical({
        userContractorId: actorUser.contractorId,
        userContractorName: actorUser.contractor,
        targetContractorId: input.contractorId,
        targetContractorName: input.contractor
      })
    ) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Filter kontraktor di luar cakupan Leader.' };
    }
    if (input.area && !doesAreaScopeMatchCanonical(actorUser.area, input.area)) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Filter area di luar cakupan Leader.' };
    }
  } else if (authoritativeActorRole === 'super_admin') {
    if (input.roleFilter && isInstallerRole(input.roleFilter)) {
      return {
        success: false,
        statusCode: 403,
        code: 'INSTALLER_MANAGED_BY_LEADER',
        error: 'Jadwal Installer dikelola oleh Leader. Superadmin hanya dapat menjalankan auto-generate untuk staf non-Installer.'
      };
    }
  }

  const rules = rulesRes.data || [];
  const explicitRule = input.ruleId ? rules.find(r => r.id === input.ruleId) : undefined;
  if (authoritativeActorRole === 'super_admin' && explicitRule && isInstallerRole(explicitRule.roleCode)) {
    return {
      success: false,
      statusCode: 403,
      code: 'INSTALLER_MANAGED_BY_LEADER',
      error: 'Aturan jadwal khusus Installer tidak dapat dijalankan oleh Superadmin.'
    };
  }

  const requestedUserIdSet = Array.isArray(input.userIds) && input.userIds.length > 0 ? new Set(input.userIds.map(String)) : null;
  if (requestedUserIdSet) {
    for (const reqUid of requestedUserIdSet) {
      const targetU = activeUsers.find(u => u.id === reqUid);
      if (!targetU) {
        return { success: false, statusCode: 404, code: 'TARGET_USER_NOT_FOUND_OR_INACTIVE', error: 'Salah satu userIds target tidak ditemukan atau tidak aktif.' };
      }
      const manageCheck = canActorManageStaffSchedule(actorUser, targetU);
      if (!manageCheck.allowed) {
        return {
          success: false,
          statusCode: manageCheck.statusCode || 403,
          code: manageCheck.code,
          error: manageCheck.error
        };
      }
    }
  }

  const isRoleEligible = (roleCode: string): boolean => {
    const r = normStr(roleCode);
    if (!r) return false;
    const pol = policyMap.get(r);
    if (authoritativeActorRole === 'super_admin') {
      // Superadmin manages non-Installer roles ONLY; Installer is managed by Leader
      if (isInstallerRole(r)) return false;
      return !pol || (pol.isLeaveEnabled && pol.canBeScheduled);
    }
    // Leader: installer only (and must satisfy role policy if configured)
    return r === 'installer' && (!pol || (pol.isLeaveEnabled && pol.canBeScheduled));
  };

  const candidateStaff = activeUsers
    .filter(u => {
      if (!isRoleEligible(u.role)) return false;
      if (!canActorManageStaffSchedule(actorUser, u).allowed) return false;
      if (requestedUserIdSet && !requestedUserIdSet.has(u.id)) return false;
      if (input.roleFilter && normStr(u.role) !== normStr(input.roleFilter)) return false;
      if (authoritativeActorRole === 'leader') {
        if (normStr(u.role) !== 'installer') return false;
        if (!doesStaffScopeMatch(actorUser, u)) return false;
      } else {
        if (input.contractorId || input.contractor) {
          if (!doesContractorScopeMatchCanonical({
            userContractorId: input.contractorId,
            userContractorName: input.contractor,
            targetContractorId: u.contractorId,
            targetContractorName: u.contractor
          })) return false;
        }
        if (input.area && !doesAreaScopeMatchCanonical(input.area, u.area)) return false;
      }
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'id-ID'));

  if (candidateStaff.length === 0) {
    return {
      success: true,
      data: {
        dateFrom: startDate,
        dateTo: endDate,
        totalStaffEvaluated: 0,
        proposedCount: 0,
        items: [],
        nationalHolidaysInRange: holRes.data || [],
        warnings: [],
        dailyCoverageSummary: []
      }
    };
  }

  const holidays = holRes.success ? (holRes.data || []) : [];

  const [existingRange, manualWorkOverrideSet] = await Promise.all([
    getLeaveSchedulesMapForRange(
      ctx,
      candidateStaff.map(u => u.id),
      startDate,
      endDate
    ),
    getManualWorkOverrideSetForRange(
      ctx,
      candidateStaff.map(u => u.id),
      startDate,
      endDate
    )
  ]);

  const existingByUserDate = new Set<string>();
  const offCountByPoolDate = new Map<string, number>();

  const poolKeyForUser = (u: any) =>
    `${normStr(u.contractorId || u.contractor || 'no-contractor')}::${normStr(u.area || 'no-area')}`;

  const userById = new Map<string, any>();
  const poolMembers = new Map<string, any[]>();
  for (const u of candidateStaff) {
    userById.set(u.id, u);
    const pk = poolKeyForUser(u);
    const arr = poolMembers.get(pk) || [];
    arr.push(u);
    poolMembers.set(pk, arr);
  }

  for (const s of existingRange.schedules) {
    existingByUserDate.add(`${s.userId}::${s.scheduleDate}`);
    const u = userById.get(s.userId);
    if (u) {
      const pk = poolKeyForUser(u);
      offCountByPoolDate.set(`${pk}::${s.scheduleDate}`, (offCountByPoolDate.get(`${pk}::${s.scheduleDate}`) || 0) + 1);
    }
  }

  const holidayByDate = new Map<string, StaffNationalHoliday>();
  for (const h of holidays) holidayByDate.set(h.holidayDate, h);

  const items: AutoSchedulePreviewItem[] = [];
  const warnings: AutoSchedulePreviewWarning[] = [];
  const assignedPerUserWeek = new Map<string, number>();

  // Count existing LIBUR/CUTI/etc. or only LIBUR? Count existing LIBUR toward weekly off target so we don't double-off someone in the same week
  for (const s of existingRange.schedules) {
    if (s.leaveType === 'LIBUR') {
      const wkKey = `${s.userId}::${getWibIsoWeekKey(s.scheduleDate)}`;
      assignedPerUserWeek.set(wkKey, (assignedPerUserWeek.get(wkKey) || 0) + 1);
    }
  }

  const initialOffByPoolDate = new Map(offCountByPoolDate);
  const dailyCoverageSummary: AutoScheduleDailyCoverageSummary[] = [];

  for (const dateStr of allDates) {
    const dow = getWibWeekday(dateStr);
    const dayIdx = getWibDayIndex(dateStr);
    const holidayOnDate = holidayByDate.get(dateStr);
    let dateHasShortage = false;
    let dateProposedOff = 0;

    for (const [poolKey, members] of poolMembers.entries()) {
      const sampleUser = members[0];
      const baseRule = explicitRule || resolveRuleForUser(rules, sampleUser);
      const rotationMode: RotationMode = input.overrideRotationMode || baseRule.rotationMode;
      const weeklyOffDays = input.overrideWeeklyOffDays !== undefined ? Number(input.overrideWeeklyOffDays) : baseRule.weeklyOffDays;
      const fixedWeekdays = Array.isArray(input.overrideFixedWeekdays) && input.overrideFixedWeekdays.length > 0
        ? input.overrideFixedWeekdays
        : baseRule.fixedWeekdays;
      const minActiveStaff = input.overrideMinActiveStaff !== undefined ? Number(input.overrideMinActiveStaff) : baseRule.minActiveStaff;
      const maxConcurrentOff = input.overrideMaxConcurrentOff !== undefined ? Number(input.overrideMaxConcurrentOff) : baseRule.maxConcurrentOff;
      const respectHolidays = input.respectNationalHolidays !== undefined ? Boolean(input.respectNationalHolidays) : baseRule.respectNationalHolidays;

      const initialOffOnPoolDate = initialOffByPoolDate.get(`${poolKey}::${dateStr}`) || 0;
      const activeBeforeOnPoolDate = Math.max(0, members.length - initialOffOnPoolDate);

      if (weeklyOffDays <= 0) {
        if (activeBeforeOnPoolDate < minActiveStaff) dateHasShortage = true;
        continue;
      }

      if (respectHolidays && holidayOnDate && isNationalHolidayApplicableToRole(holidayOnDate, sampleUser.role)) {
        warnings.push({
          date: dateStr,
          poolKey,
          reasonCode: 'NATIONAL_HOLIDAY_SKIPPED',
          message: `${dateStr} dilewati dari auto-generate karena Hari Libur Nasional: ${holidayOnDate.name}.`
        });
        continue;
      }

      // Order candidates in pool:
      // In 'fixed' mode -> members matching fixedWeekdays (or Sunday [0] default if empty)
      // In 'rotating' mode -> circular rotation across members based on dayIdx so load distributes evenly
      const effectiveFixed = fixedWeekdays.length > 0 ? fixedWeekdays : [0];
      const orderedMembers = rotationMode === 'rotating'
        ? members.map((_, idx) => members[(idx + (dayIdx % members.length)) % members.length])
        : members;

      for (let mIdx = 0; mIdx < orderedMembers.length; mIdx++) {
        const member = orderedMembers[mIdx];
        const wkKey = `${member.id}::${getWibIsoWeekKey(dateStr)}`;
        const alreadyWeekOff = assignedPerUserWeek.get(wkKey) || 0;
        if (alreadyWeekOff >= weeklyOffDays) continue;

        let wantsOff = false;
        if (rotationMode === 'fixed') {
          wantsOff = effectiveFixed.includes(dow);
        } else {
          // Rotating: pick members whose rotating turn lands on this day
          const memberOrigIdx = members.findIndex(m => m.id === member.id);
          const cycle = Math.max(1, Math.min(7, baseRule.rotationCycleDays || 7));
          const slot = (memberOrigIdx + dayIdx) % Math.max(members.length, cycle);
          wantsOff = slot < weeklyOffDays;
        }
        if (!wantsOff) continue;

        if (existingByUserDate.has(`${member.id}::${dateStr}`)) {
          warnings.push({
            date: dateStr,
            poolKey,
            userId: member.id,
            userName: member.name,
            reasonCode: 'EXISTING_SCHEDULE_CONFLICT',
            message: `${member.name} sudah memiliki jadwal disetujui pada ${dateStr}.`
          });
          continue;
        }
        if (manualWorkOverrideSet.has(`${member.id}::${dateStr}`)) {
          warnings.push({
            date: dateStr,
            poolKey,
            userId: member.id,
            userName: member.name,
            reasonCode: 'EXISTING_SCHEDULE_CONFLICT',
            message: `${member.name} memiliki manual override MASUK (WORK) pada ${dateStr} dan tidak ditimpa.`
          });
          continue;
        }

        const currentOff = offCountByPoolDate.get(`${poolKey}::${dateStr}`) || 0;
        const nextOff = currentOff + 1;
        const remainingActive = members.length - nextOff;

        if (nextOff > maxConcurrentOff) {
          dateHasShortage = true;
          warnings.push({
            date: dateStr,
            poolKey,
            userId: member.id,
            userName: member.name,
            reasonCode: 'MAX_CONCURRENT_OFF_GUARD',
            message: `Batas maksimal ${maxConcurrentOff} staff libur bersamaan tercapai pada ${dateStr} (${poolKey}).`
          });
          continue;
        }
        if (remainingActive < minActiveStaff) {
          dateHasShortage = true;
          warnings.push({
            date: dateStr,
            poolKey,
            userId: member.id,
            userName: member.name,
            reasonCode: 'MIN_ACTIVE_STAFF_GUARD',
            message: `Minimal ${minActiveStaff} staff aktif tidak terpenuhi pada ${dateStr} (${poolKey}) jika ${member.name} diliburkan.`
          });
          continue;
        }

        existingByUserDate.add(`${member.id}::${dateStr}`);
        offCountByPoolDate.set(`${poolKey}::${dateStr}`, nextOff);
        assignedPerUserWeek.set(wkKey, alreadyWeekOff + 1);
        dateProposedOff += 1;

        items.push({
          userId: member.id,
          userName: member.name,
          userRole: member.role,
          contractorId: member.contractorId || null,
          contractor: String(member.contractor || ''),
          area: String(member.area || ''),
          scheduleDate: dateStr,
          leaveType: 'LIBUR',
          rotationMode,
          ruleId: baseRule.id,
          poolKey,
          poolSize: members.length,
          activeBeforeAssign: activeBeforeOnPoolDate,
          offBeforeAssign: initialOffOnPoolDate,
          activeAfterAssign: remainingActive,
          offOnDateAfterAssign: nextOff
        });
      }

      const finalOffOnPool = offCountByPoolDate.get(`${poolKey}::${dateStr}`) || 0;
      const finalActiveOnPool = Math.max(0, members.length - finalOffOnPool);
      if (finalActiveOnPool < minActiveStaff) {
        dateHasShortage = true;
      }
    }

    let offBeforeTotal = 0;
    let offAfterTotal = 0;
    for (const [poolKey] of poolMembers.entries()) {
      offBeforeTotal += initialOffByPoolDate.get(`${poolKey}::${dateStr}`) || 0;
      offAfterTotal += offCountByPoolDate.get(`${poolKey}::${dateStr}`) || 0;
    }
    const totalStaff = candidateStaff.length;
    const activeBeforeTotal = Math.max(0, totalStaff - offBeforeTotal);
    const activeAfterTotal = Math.max(0, totalStaff - offAfterTotal);
    dailyCoverageSummary.push({
      date: dateStr,
      totalStaff,
      activeBefore: activeBeforeTotal,
      offBefore: offBeforeTotal,
      activeAfter: activeAfterTotal,
      offAfter: offAfterTotal,
      coverageBeforePct: totalStaff > 0 ? Math.round((activeBeforeTotal / totalStaff) * 100) : 0,
      coverageAfterPct: totalStaff > 0 ? Math.round((activeAfterTotal / totalStaff) * 100) : 0,
      proposedOffCount: dateProposedOff,
      hasShortage: dateHasShortage
    });
  }

  return {
    success: true,
    data: {
      dateFrom: startDate,
      dateTo: endDate,
      totalStaffEvaluated: candidateStaff.length,
      proposedCount: items.length,
      items,
      nationalHolidaysInRange: holidays,
      warnings,
      dailyCoverageSummary
    }
  };
}

export async function publishAutoGenerateSchedules(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    items: Array<{ userId: string; scheduleDate: string; leaveType?: string; notes?: string }>;
    batchNote?: string;
  }
): Promise<ServiceResult<{
  batchId: string;
  publishedCount: number;
  skippedCount: number;
  published: StaffLeaveRequest[];
  skipped: Array<{ userId: string; scheduleDate: string; code?: string; error: string }>;
}>> {
  const actorRole = normStr(actor.role);
  if (actorRole !== 'super_admin' && actorRole !== 'leader') {
    return { success: false, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Hanya Superadmin dan Leader yang dapat mempublikasikan jadwal otomatis.' };
  }
  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const activeUsersList = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const actorUser = activeUsersList.find(u => u.id === actor.id);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }
  if (normStr(actorUser.role) === 'leader' && !isLeaderScopeVerified(actorUser)) {
    return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Contractor atau Area Leader tidak dapat diverifikasi.' };
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { success: false, statusCode: 400, code: 'EMPTY_SCHEDULE_ITEMS', error: 'Daftar jadwal yang akan dipublikasikan kosong.' };
  }
  if (input.items.length > 500) {
    return { success: false, statusCode: 400, code: 'TOO_MANY_ITEMS', error: 'Maksimal 500 entri jadwal dalam satu publikasi.' };
  }

  // Reject upfront if batch attempts to publish schedules for disallowed roles or out-of-scope targets
  for (const item of input.items) {
    const uid = String(item?.userId || '').trim();
    if (!uid) continue;
    const targetU = activeUsersList.find(u => u.id === uid);
    if (targetU) {
      const manageCheck = canActorManageStaffSchedule(actorUser, targetU);
      if (!manageCheck.allowed) {
        return {
          success: false,
          statusCode: manageCheck.statusCode || 403,
          code: manageCheck.code,
          error: manageCheck.error
        };
      }
    }
  }

  const batchId = `autosh_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const published: StaffLeaveRequest[] = [];
  const skipped: Array<{ userId: string; scheduleDate: string; code?: string; error: string }> = [];

  const itemUserIds = Array.from(new Set(input.items.map(it => String(it.userId || '').trim()).filter(Boolean)));
  const itemDates = input.items.map(it => String(it.scheduleDate || '').trim()).filter(isValidWibDate).sort();
  const manualWorkOverrideSet =
    itemUserIds.length > 0 && itemDates.length > 0
      ? await getManualWorkOverrideSetForRange(ctx, itemUserIds, itemDates[0], itemDates[itemDates.length - 1])
      : new Set<string>();

  for (const item of input.items) {
    const uid = String(item.userId || '').trim();
    const dt = String(item.scheduleDate || '').trim();
    const lType = String(item.leaveType || 'LIBUR').trim().toUpperCase();
    if (lType !== 'LIBUR') {
      skipped.push({ userId: uid, scheduleDate: dt, code: 'AUTO_GENERATE_LIBUR_ONLY', error: 'Auto-generate jadwal hanya menerbitkan tipe LIBUR.' });
      continue;
    }
    if (manualWorkOverrideSet.has(`${uid}::${dt}`)) {
      skipped.push({
        userId: uid,
        scheduleDate: dt,
        code: 'MANUAL_WORK_OVERRIDE_PROTECTED',
        error: `Tanggal ${dt} memiliki manual override MASUK (WORK) dan tidak dapat ditimpa.`
      });
      continue;
    }
    const reason = (item.notes && String(item.notes).trim()) || input.batchNote || `Jadwal libur otomatis (${batchId})`;
    const res = await createDirectStaffSchedule(ctx, actor, {
      targetUserId: uid,
      leaveType: 'LIBUR',
      startDate: dt,
      endDate: dt,
      reason,
      metadata: { autoGenerated: true, batchId, scheduleSource: 'auto' }
    });
    if (res.success && res.data) {
      published.push(res.data.request);
    } else {
      skipped.push({
        userId: uid,
        scheduleDate: dt,
        code: res.code,
        error: res.error || 'Gagal menerbitkan jadwal.'
      });
    }
  }

  return {
    success: true,
    data: {
      batchId,
      publishedCount: published.length,
      skippedCount: skipped.length,
      published,
      skipped
    }
  };
}

// ------------------------------------------------------------------------------
// 9. STATISTICS
// ------------------------------------------------------------------------------

export async function getLeaveStatistics(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  filters?: { year?: number; dateFrom?: string; dateTo?: string; contractor?: string; area?: string }
): Promise<ServiceResult<{
  year: number;
  dateFrom: string;
  dateTo: string;
  requestsByStatus: Record<LeaveRequestStatus, number>;
  daysByType: Record<LeaveType, number>;
  totalCutiQuotaDeductedDays: number;
  quotaSummary: {
    staffCount: number;
    totalAllocatedDays: number;
    totalUsedCutiDays: number;
    totalRemainingCutiDays: number;
  };
  staffBreakdown: Array<{
    userId: string;
    name: string;
    role: string;
    contractor: string;
    area: string;
    quotaAllocated: number;
    cutiUsedDays: number;
    cutiRemainingDays: number;
    liburDays: number;
    izinDays: number;
    sakitDays: number;
    cutiCalendarDays: number;
    pendingRequests: number;
  }>;
}>> {
  const year = filters?.year && Number.isInteger(filters.year) ? filters.year : getJakartaYearWib();
  const dateFrom = filters?.dateFrom && isValidWibDate(filters.dateFrom) ? filters.dateFrom : `${year}-01-01`;
  const dateTo = filters?.dateTo && isValidWibDate(filters.dateTo) ? filters.dateTo : `${year}-12-31`;

  const [quotasRes, reqsRes, schedRes] = await Promise.all([
    listStaffQuotas(ctx, actor, { year, contractor: filters?.contractor, area: filters?.area }),
    listLeaveRequests(ctx, actor, { dateFrom, dateTo, contractor: filters?.contractor, area: filters?.area }),
    listStaffSchedules(ctx, actor, { dateFrom, dateTo, contractor: filters?.contractor, area: filters?.area })
  ]);

  if (!quotasRes.success) return quotasRes as any;
  if (!reqsRes.success) return reqsRes as any;
  if (!schedRes.success) return schedRes as any;

  const requestsByStatus: Record<LeaveRequestStatus, number> = {
    PENDING: 0,
    APPROVED: 0,
    REJECTED: 0,
    CANCELLED: 0
  };
  const pendingByUser = new Map<string, number>();
  for (const r of reqsRes.data || []) {
    requestsByStatus[r.status] = (requestsByStatus[r.status] || 0) + 1;
    if (r.status === 'PENDING') {
      pendingByUser.set(r.userId, (pendingByUser.get(r.userId) || 0) + 1);
    }
  }

  const daysByType: Record<LeaveType, number> = {
    LIBUR: 0,
    IZIN: 0,
    CUTI: 0,
    SAKIT: 0
  };
  let totalCutiQuotaDeductedDays = 0;
  const perUserTypeDays = new Map<string, Record<LeaveType, number>>();

  for (const s of schedRes.data?.schedules || []) {
    daysByType[s.leaveType] = (daysByType[s.leaveType] || 0) + 1;
    if (s.leaveType === 'CUTI' && s.deductsQuota) {
      totalCutiQuotaDeductedDays += 1;
    }
    const bucket = perUserTypeDays.get(s.userId) || { LIBUR: 0, IZIN: 0, CUTI: 0, SAKIT: 0 };
    bucket[s.leaveType] = (bucket[s.leaveType] || 0) + 1;
    perUserTypeDays.set(s.userId, bucket);
  }

  const quotaRows = quotasRes.data || [];
  let totalAllocatedDays = 0;
  let totalUsedCutiDays = 0;
  let totalRemainingCutiDays = 0;

  const staffBreakdown = quotaRows.map(q => {
    totalAllocatedDays += q.totalAllowedDays;
    totalUsedCutiDays += q.usedDays;
    totalRemainingCutiDays += q.remainingDays;
    const typeCounts = perUserTypeDays.get(q.userId) || { LIBUR: 0, IZIN: 0, CUTI: 0, SAKIT: 0 };
    return {
      userId: q.userId,
      name: q.userName,
      role: q.userRole,
      contractor: q.contractor,
      area: q.area,
      quotaAllocated: q.totalAllowedDays,
      cutiUsedDays: q.usedDays,
      cutiRemainingDays: q.remainingDays,
      liburDays: typeCounts.LIBUR,
      izinDays: typeCounts.IZIN,
      sakitDays: typeCounts.SAKIT,
      cutiCalendarDays: typeCounts.CUTI,
      pendingRequests: pendingByUser.get(q.userId) || 0
    };
  });

  return {
    success: true,
    data: {
      year,
      dateFrom,
      dateTo,
      requestsByStatus,
      daysByType,
      totalCutiQuotaDeductedDays,
      quotaSummary: {
        staffCount: quotaRows.length,
        totalAllocatedDays,
        totalUsedCutiDays,
        totalRemainingCutiDays
      },
      staffBreakdown
    }
  };
}

// ------------------------------------------------------------------------------
// 10. SELF-SERVICE PROFILE VALIDATION HELPERS
// ------------------------------------------------------------------------------

export const PROFILE_FORBIDDEN_FIELDS = new Set<string>([
  'role',
  'contractor',
  'contractorId',
  'contractor_id',
  'area',
  'active',
  'isDeleted',
  'is_deleted',
  'permissions',
  'mustChangePassword',
  'sessionVersion',
  'session_version',
  'accountStatus',
  'account_status',
  'id'
]);

export function validateSelfProfileUpdatePayload(body: any):
  | {
      valid: true;
      name?: string;
      phone?: string;
      email?: string;
      username?: string;
      currentPassword?: string;
    }
  | { valid: false; code: string; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, code: 'INVALID_PAYLOAD', error: 'Payload profil tidak valid.' };
  }

  const forbiddenAttempt = Object.keys(body).filter(k => PROFILE_FORBIDDEN_FIELDS.has(k));
  if (forbiddenAttempt.length > 0) {
    return {
      valid: false,
      code: 'FORBIDDEN_PROFILE_FIELDS',
      error: `Field (${forbiddenAttempt.join(', ')}) tidak dapat diubah melalui profil mandiri.`
    };
  }

  const result: {
    valid: true;
    name?: string;
    phone?: string;
    email?: string;
    username?: string;
    currentPassword?: string;
  } = { valid: true };

  if (body.name !== undefined) {
    if (typeof body.name !== 'string') return { valid: false, code: 'INVALID_NAME', error: 'Nama harus berupa teks.' };
    const clean = body.name.trim().replace(/\s+/g, ' ');
    if (clean.length < 2 || clean.length > 100) {
      return { valid: false, code: 'INVALID_NAME', error: 'Nama lengkap wajib diisi (2-100 karakter).' };
    }
    result.name = clean;
  }

  if (body.phone !== undefined) {
    if (typeof body.phone !== 'string') return { valid: false, code: 'INVALID_PHONE', error: 'Nomor telepon harus berupa teks.' };
    const cleanPhone = body.phone.trim();
    if (cleanPhone && !/^[0-9+\-\s()]{8,20}$/.test(cleanPhone)) {
      return { valid: false, code: 'INVALID_PHONE', error: 'Format nomor telepon tidak valid (8-20 karakter angka).' };
    }
    result.phone = cleanPhone;
  }

  if (body.email !== undefined) {
    if (typeof body.email !== 'string') return { valid: false, code: 'INVALID_EMAIL', error: 'Email harus berupa teks.' };
    const cleanEmail = body.email.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { valid: false, code: 'INVALID_EMAIL', error: 'Format alamat email tidak valid.' };
    }
    result.email = cleanEmail;
  }

  if (body.username !== undefined) {
    if (typeof body.username !== 'string') return { valid: false, code: 'INVALID_USERNAME', error: 'Username harus berupa teks.' };
    const cleanUsername = body.username.trim();
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(cleanUsername)) {
      return {
        valid: false,
        code: 'INVALID_USERNAME',
        error: 'Username hanya boleh berisi huruf, angka, titik, underscore, atau strip (3-40 karakter).'
      };
    }
    result.username = cleanUsername;
  }

  if (typeof body.currentPassword === 'string') {
    result.currentPassword = body.currentPassword;
  }

  if (
    result.name === undefined &&
    result.phone === undefined &&
    result.email === undefined &&
    result.username === undefined
  ) {
    return { valid: false, code: 'NO_CHANGES', error: 'Minimal satu field profil (name, phone, email, username) wajib disertakan.' };
  }

  return result;
}

// ------------------------------------------------------------------------------
// 11. TABEL LIBUR ROSTER MATRIX & MANUAL EDIT (FASE 5)
//     - 8-day cycle: 2 consecutive off-days across 4 persistent per-staff groups
//     - Anchor 2026-12-01: Dec 1-2 = G3, Dec 3-4 = G4, Dec 5-6 = G1, Dec 7-8 = G2
// ------------------------------------------------------------------------------

export const ROSTER_ANCHOR_DATE = '2026-12-01';
export const ROSTER_OFF_GROUP_ORDER: readonly [LeaveGroup, LeaveGroup, LeaveGroup, LeaveGroup] = [3, 4, 1, 2];

const ROSTER_MONTH_NAMES_ID = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER'
];

const ROSTER_DAY_NAMES_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export function getRosterOffGroupForDate(dateStr: string): LeaveGroup {
  const delta = getWibDayIndex(dateStr) - getWibDayIndex(ROSTER_ANCHOR_DATE);
  const cyclePos = ((delta % 8) + 8) % 8;
  return ROSTER_OFF_GROUP_ORDER[Math.floor(cyclePos / 2)];
}

export interface RosterDateColumn {
  dateStr: string;
  dayOfMonth: number;
  weekday: number;
  dayNameShort: string;
  offGroup: LeaveGroup;
  isHoliday: boolean;
  holidayName: string | null;
  holidayType: HolidayType | null;
}

export interface RosterCell {
  date: string;
  code: RosterCellCode;
  isManualOverride: boolean;
  isProtected: boolean;
  isPublished?: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  source: 'cycle' | 'auto' | 'leave_request' | 'leader_schedule' | 'admin_schedule' | 'manual_work';
  requestId?: string | null;
  notes?: string | null;
}

export interface RosterStaffRow {
  userId: string;
  name: string;
  username: string;
  role: string;
  contractorId: string | null;
  contractor: string;
  area: string;
  leaveGroup: LeaveGroup | null;
  canManage?: boolean;
  readOnlyReason?: string | null;
  cells: RosterCell[];
}

export interface RosterDailySummary {
  date: string;
  totalStaff: number;
  offCount: number;
  activeCount: number;
  activePercentage: number;
  minActiveStaff: number;
  isBelowMinActive: boolean;
}

export interface RosterTeamOption {
  key: string;
  contractor: string;
  area: string;
  label: string;
  staffCount: number;
}

export type RosterPublicationStatus =
  | 'NOT_PUBLISHED'
  | 'PARTIAL'
  | 'PUBLISHED'
  | 'NO_GROUPED_CYCLE';

export interface LeaveRosterResponse {
  month: string;
  year: number;
  monthNumber: number;
  monthLabel: string;
  teamLabel: string;
  selectedContractor: string;
  selectedArea: string;
  minActiveStaff: number;
  canEdit: boolean;
  canManageInstallers?: boolean;
  canManageNonInstallers?: boolean;
  isSelfOnly: boolean;
  publicationStatus: RosterPublicationStatus;
  expectedCycleOffCount: number;
  publishedAutoOffCount: number;
  unpublishedCycleOffCount: number;
  isMonthPublished: boolean;
  dates: RosterDateColumn[];
  holidays: StaffNationalHoliday[];
  staffRows: RosterStaffRow[];
  dailySummary: RosterDailySummary[];
  availableTeams: RosterTeamOption[];
}

export interface PublishRosterMonthResponse {
  month: string;
  batchId: string;
  publishedCount: number;
  alreadyPublishedCount: number;
  skippedProtectedCount: number;
  skippedManualWorkCount: number;
  skippedUngroupedCount: number;
  publicationStatus: RosterPublicationStatus;
  skipped: Array<{ userId: string; scheduleDate: string; code?: string; error: string }>;
}

let rosterPgPool: Pool | null = null;
function getRosterPgPoolIfConfigured(): Pool | null {
  const dbUrl = (process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL || '').trim();
  if (!dbUrl) return null;
  if (!rosterPgPool) {
    try {
      rosterPgPool = new Pool({
        connectionString: dbUrl,
        max: 2,
        idleTimeoutMillis: 15_000,
        ssl: /localhost|127\.0\.0\.1/i.test(dbUrl) ? false : { rejectUnauthorized: false }
      });
    } catch (err) {
      console.warn('[StaffLeave] PG Pool not connected — falling back to Supabase PostgREST/mock:', (err as any)?.message || err);
      return null;
    }
  }
  return rosterPgPool;
}

/**
 * Menulis hanya kunci `leaveGroup` ke `users.payload` tanpa menimpa kunci lain.
 * - Jika pool PostgreSQL langsung tersedia dan bukan client test mock, memakai SQL atomik `jsonb_set`.
 * - Jika melalui Supabase PostgREST client, membaca `payload` saat ini dan menggabungkan objek (`{ ...prevPayload, leaveGroup }`).
 */
export async function mergeUserLeaveGroupInSupabase(
  client: any,
  userId: string,
  parsedGroup: LeaveGroup | null
): Promise<ServiceResult<{ leaveGroup: LeaveGroup | null }>> {
  const nowIso = new Date().toISOString();
  const isDefaultSupabaseClient = Boolean(client?.rest || client?.supabaseUrl);
  const pool = isDefaultSupabaseClient ? getRosterPgPoolIfConfigured() : null;

  if (pool) {
    try {
      const res = await pool.query(
        `UPDATE public.users
            SET payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{leaveGroup}', $1::jsonb, true),
                updated_at = $2
          WHERE id = $3
          RETURNING id`,
        [JSON.stringify(parsedGroup), nowIso, userId]
      );
      if (res.rowCount === 0) {
        return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'User tidak ditemukan.' };
      }
      return { success: true, data: { leaveGroup: parsedGroup } };
    } catch (err) {
      console.warn('[StaffLeave] PG Pool query failed — falling back to Supabase client:', (err as any)?.message || err);
    }
  }

  const { data: existingRow, error: fetchErr } = await client
    .from('users')
    .select('id, payload')
    .eq('id', userId)
    .maybeSingle();
  if (fetchErr) {
    return { success: false, statusCode: 503, code: 'USER_FETCH_FAILED', error: fetchErr.message };
  }
  if (!existingRow) {
    return { success: false, statusCode: 404, code: 'NOT_FOUND', error: 'User tidak ditemukan.' };
  }
  const prevPayload =
    existingRow.payload && typeof existingRow.payload === 'object' && !Array.isArray(existingRow.payload)
      ? existingRow.payload
      : {};
  const mergedPayload = {
    ...prevPayload,
    leaveGroup: parsedGroup
  };
  const { error: updErr } = await client
    .from('users')
    .update({
      payload: mergedPayload,
      updated_at: nowIso
    })
    .eq('id', userId);
  if (updErr) {
    return { success: false, statusCode: 503, code: 'USER_GROUP_UPDATE_FAILED', error: updErr.message };
  }
  return { success: true, data: { leaveGroup: parsedGroup } };
}

function buildRosterCellForStaffDate(params: {
  user: { id: string; role: string; leaveGroup: LeaveGroup | null };
  dateStr: string;
  holiday: StaffNationalHoliday | null;
  approvedSchedule: StaffWorkSchedule | null;
  approvedProtectedRequest: StaffLeaveRequest | null;
  approvedManualLiburRequest: StaffLeaveRequest | null;
  latestManualMarker: StaffLeaveRequest | null;
}): RosterCell {
  const {
    user,
    dateStr,
    holiday,
    approvedSchedule,
    approvedProtectedRequest,
    approvedManualLiburRequest,
    latestManualMarker
  } = params;
  const isHolidayForRole = Boolean(holiday && isNationalHolidayApplicableToRole(holiday, user.role));
  const holidayName = isHolidayForRole && holiday ? holiday.name : null;

  // Priority 1: APPROVED CUTI / IZIN / SAKIT (protected; cannot be overwritten from Tabel Libur)
  if (
    approvedSchedule &&
    approvedSchedule.status === 'APPROVED' &&
    (approvedSchedule.leaveType === 'CUTI' || approvedSchedule.leaveType === 'IZIN' || approvedSchedule.leaveType === 'SAKIT')
  ) {
    return {
      date: dateStr,
      code: approvedSchedule.leaveType,
      isManualOverride: false,
      isProtected: true,
      isPublished: true,
      isHoliday: isHolidayForRole,
      holidayName,
      source: approvedSchedule.source,
      requestId: approvedSchedule.requestId,
      notes: approvedSchedule.notes ?? null
    };
  }
  if (
    approvedProtectedRequest &&
    (approvedProtectedRequest.leaveType === 'CUTI' ||
      approvedProtectedRequest.leaveType === 'IZIN' ||
      approvedProtectedRequest.leaveType === 'SAKIT')
  ) {
    return {
      date: dateStr,
      code: approvedProtectedRequest.leaveType,
      isManualOverride: false,
      isProtected: true,
      isPublished: true,
      isHoliday: isHolidayForRole,
      holidayName,
      source: approvedProtectedRequest.entrySource === 'self_request' ? 'leave_request' : approvedProtectedRequest.entrySource,
      requestId: approvedProtectedRequest.id,
      notes: approvedProtectedRequest.reason || null
    };
  }

  // Priority 2: APPROVED LIBUR from staff_work_schedules (published 'auto' or manual edit)
  if (approvedSchedule && approvedSchedule.status === 'APPROVED' && approvedSchedule.leaveType === 'LIBUR') {
    const isManual =
      approvedSchedule.source === 'leader_schedule' ||
      approvedSchedule.source === 'admin_schedule' ||
      approvedManualLiburRequest?.metadata?.rosterManualEdit === true;
    return {
      date: dateStr,
      code: 'OFF',
      isManualOverride: isManual,
      isProtected: false,
      isPublished: true,
      isHoliday: isHolidayForRole,
      holidayName,
      source: approvedSchedule.source,
      requestId: approvedSchedule.requestId,
      notes: approvedSchedule.notes ?? null
    };
  }

  // Priority 3: Latest manual roster WORK override marker
  if (latestManualMarker && latestManualMarker.metadata?.rosterAction === 'SET_WORK') {
    return {
      date: dateStr,
      code: 'WORK',
      isManualOverride: true,
      isProtected: false,
      isPublished: true,
      isHoliday: isHolidayForRole,
      holidayName,
      source: 'manual_work',
      requestId: latestManualMarker.id,
      notes: latestManualMarker.reason || null
    };
  }

  // Priority 4: 8-day automatic cycle draft using persistent per-staff leaveGroup (not yet published to staff_work_schedules)
  const cycleOffGroup = getRosterOffGroupForDate(dateStr);
  const isCycleOff = user.leaveGroup !== null && user.leaveGroup === cycleOffGroup;

  return {
    date: dateStr,
    code: isCycleOff ? 'OFF' : 'WORK',
    isManualOverride: false,
    isProtected: false,
    isPublished: !isCycleOff,
    isHoliday: isHolidayForRole,
    holidayName,
    source: 'cycle',
    requestId: null,
    notes: null
  };
}

export async function getLeaveRosterMatrix(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  options?: {
    month?: string;
    contractor?: string;
    area?: string;
    selfOnly?: boolean;
  }
): Promise<ServiceResult<LeaveRosterResponse>> {
  const monthRaw = String(options?.month || getJakartaDateWib().slice(0, 7)).trim();
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(monthRaw);
  if (!monthMatch) {
    return { success: false, statusCode: 400, code: 'INVALID_MONTH', error: 'Parameter month wajib berformat YYYY-MM.' };
  }
  const year = Number(monthMatch[1]);
  const monthNumber = Number(monthMatch[2]);
  if (year < 2020 || year > 2099 || monthNumber < 1 || monthNumber > 12) {
    return { success: false, statusCode: 400, code: 'INVALID_MONTH', error: 'Bulan atau tahun di luar rentang valid (2020-2099).' };
  }

  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dateFrom = `${monthRaw}-01`;
  const dateTo = `${monthRaw}-${String(daysInMonth).padStart(2, '0')}`;
  const allDates = enumerateWibDates(dateFrom, dateTo);

  const [usersRes, rulesRes, holRes] = await Promise.all([
    fetchActiveUsers(ctx),
    listScheduleRules(ctx),
    listNationalHolidays(ctx, { dateFrom, dateTo })
  ]);
  if (!usersRes.success) return usersRes as any;
  if (!rulesRes.success) return rulesRes as any;
  if (!holRes.success && holRes.code === 'SCHEMA_NOT_INITIALIZED') return holRes as any;

  const allActiveUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const actorUser = allActiveUsers.find(u => u.id === actor.id);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }

  const actorRole = normStr(actorUser.role);
  const forceSelfOnly = Boolean(options?.selfOnly) || (actorRole !== 'super_admin' && actorRole !== 'leader');
  const isSuperAdmin = actorRole === 'super_admin';
  const isLeader = actorRole === 'leader';
  const leaderVerified = isLeader ? isLeaderScopeVerified(actorUser) : false;

  // Build availableTeams for super_admin / verified leader team switcher
  const teamBuckets = new Map<string, RosterTeamOption>();
  for (const u of allActiveUsers) {
    if (isLeader) {
      if (!leaderVerified || normStr(u.role) !== 'installer' || !doesStaffScopeMatch(actorUser, u)) continue;
    } else if (!isSuperAdmin) {
      continue;
    }
    const contractor = String(u.contractor || '').trim();
    const area = String(u.area || '').trim();
    const key = `${normStr(contractor)}::${normStr(area)}`;
    const existing = teamBuckets.get(key);
    const label = [contractor || 'Umum', area || 'Semua Area'].filter(Boolean).join(' · ');
    if (existing) {
      existing.staffCount += 1;
    } else {
      teamBuckets.set(key, { key, contractor, area, label, staffCount: 1 });
    }
  }
  const availableTeams = Array.from(teamBuckets.values()).sort((a, b) => a.label.localeCompare(b.label, 'id-ID'));

  const requestedContractor = isSuperAdmin ? String(options?.contractor || '').trim() : String(actorUser.contractor || '').trim();
  const requestedArea = isSuperAdmin ? String(options?.area || '').trim() : String(actorUser.area || '').trim();

  let targetStaff: any[] = [];
  if (forceSelfOnly) {
    targetStaff = [actorUser];
  } else if (isLeader) {
    targetStaff = !leaderVerified
      ? [actorUser]
      : allActiveUsers
          .filter(u => {
            if (normStr(u.role) !== 'installer') return false;
            if (!doesStaffScopeMatch(actorUser, u)) return false;
            if (
              options?.contractor &&
              !doesContractorScopeMatchCanonical({
                userContractorName: options.contractor,
                targetContractorId: u.contractorId,
                targetContractorName: u.contractor
              })
            ) {
              return false;
            }
            if (options?.area && !doesAreaScopeMatchCanonical(options.area, u.area)) return false;
            return true;
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'id-ID') || a.id.localeCompare(b.id));
  } else {
    // Superadmin global scope: ALL active users across ALL roles; contractor/area are purely display filters
    targetStaff = allActiveUsers
      .filter(u => {
        if (requestedContractor) {
          if (!doesContractorScopeMatchCanonical({
            userContractorName: requestedContractor,
            targetContractorId: u.contractorId,
            targetContractorName: u.contractor
          })) {
            return false;
          }
        }
        if (requestedArea && !doesAreaScopeMatchCanonical(requestedArea, u.area)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'id-ID') || a.id.localeCompare(b.id));
  }

  const targetUserIds = targetStaff.map(u => u.id);
  let schedules: StaffWorkSchedule[] = [];
  let requestsInRange: StaffLeaveRequest[] = [];

  if (targetUserIds.length > 0) {
    if (ctx.isSupabaseMode) {
      const client = getSupabaseBackendClient();
      if (!client) return dbUnavailableResult();
      const [schedRes, reqRes] = await Promise.all([
        runChunkedSupabaseInQuery(targetUserIds, async chunk =>
          await client
            .from('staff_work_schedules')
            .select('*')
            .in('user_id', chunk)
            .eq('status', 'APPROVED')
            .gte('schedule_date', dateFrom)
            .lte('schedule_date', dateTo)
        ),
        runChunkedSupabaseInQuery(targetUserIds, async chunk =>
          await client
            .from('staff_leave_requests')
            .select('*')
            .in('user_id', chunk)
            .lte('start_date', dateTo)
            .gte('end_date', dateFrom)
            .in('status', ['APPROVED', 'CANCELLED'])
            .order('updated_at', { ascending: false })
            .order('created_at', { ascending: false })
        )
      ]);
      if (schedRes.error) {
        if (isLeaveSchemaMissingError(schedRes.error)) return schemaNotInitializedResult();
        return { success: false, statusCode: 503, code: 'ROSTER_SCHEDULES_QUERY_FAILED', error: schedRes.error.message };
      }
      if (reqRes.error) {
        if (isLeaveSchemaMissingError(reqRes.error)) return schemaNotInitializedResult();
        return { success: false, statusCode: 503, code: 'ROSTER_REQUESTS_QUERY_FAILED', error: reqRes.error.message };
      }
      schedules = (schedRes.data || []).map(mapWorkScheduleRow);
      requestsInRange = (reqRes.data || [])
        .map(mapLeaveRequestRow)
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
    } else if (ctx.isLocalJsonModeAllowed) {
      ensureLocalLeaveContainers(ctx);
      const idSet = new Set(targetUserIds);
      schedules = ctx.localWorkSchedules!.filter(
        s =>
          idSet.has(s.userId) &&
          s.status === 'APPROVED' &&
          s.scheduleDate >= dateFrom &&
          s.scheduleDate <= dateTo
      );
      requestsInRange = ctx.localLeaveRequests!.filter(
        r =>
          idSet.has(r.userId) &&
          (r.status === 'APPROVED' || r.status === 'CANCELLED') &&
          r.startDate <= dateTo &&
          r.endDate >= dateFrom
      );
    } else {
      return dbUnavailableResult();
    }
  }

  const holidays = holRes.success ? (holRes.data || []) : [];
  const holidayByDate = new Map<string, StaffNationalHoliday>();
  for (const h of holidays) {
    if (h.isActive) holidayByDate.set(h.holidayDate, h);
  }

  const schedByUserDate = new Map<string, StaffWorkSchedule>();
  for (const s of schedules) {
    schedByUserDate.set(`${s.userId}::${s.scheduleDate}`, s);
  }

  const reqById = new Map<string, StaffLeaveRequest>();
  const approvedProtectedByUserDate = new Map<string, StaffLeaveRequest>();
  const latestMarkerByUserDate = new Map<string, StaffLeaveRequest>();

  for (const r of requestsInRange) {
    reqById.set(r.id, r);
    const coveredDates = enumerateWibDates(
      r.startDate < dateFrom ? dateFrom : r.startDate,
      r.endDate > dateTo ? dateTo : r.endDate
    );
    if (r.status === 'APPROVED' && (r.leaveType === 'CUTI' || r.leaveType === 'IZIN' || r.leaveType === 'SAKIT')) {
      for (const d of coveredDates) {
        approvedProtectedByUserDate.set(`${r.userId}::${d}`, r);
      }
    }
    if (r.metadata?.rosterManualEdit === true) {
      const targetDates = r.metadata.scheduleDate ? [String(r.metadata.scheduleDate)] : coveredDates;
      for (const d of targetDates) {
        const key = `${r.userId}::${d}`;
        if (!latestMarkerByUserDate.has(key)) {
          latestMarkerByUserDate.set(key, r);
        }
      }
    }
  }

  const dates: RosterDateColumn[] = allDates.map(dateStr => {
    const weekday = getWibWeekday(dateStr);
    const hol = holidayByDate.get(dateStr) || null;
    return {
      dateStr,
      dayOfMonth: Number(dateStr.slice(8, 10)),
      weekday,
      dayNameShort: ROSTER_DAY_NAMES_SHORT_ID[weekday] || '',
      offGroup: getRosterOffGroupForDate(dateStr),
      isHoliday: Boolean(hol),
      holidayName: hol ? hol.name : null,
      holidayType: hol ? hol.holidayType : null
    };
  });

  const rules = rulesRes.data || [];
  const sampleForRule = targetStaff[0] || {
    role: 'installer',
    contractor: requestedContractor || null,
    area: requestedArea || null
  };
  const teamRule = resolveRuleForUser(rules, {
    role: sampleForRule.role || 'installer',
    contractorId: sampleForRule.contractorId || null,
    contractor: requestedContractor || sampleForRule.contractor || null,
    area: requestedArea || sampleForRule.area || null
  });
  const minActiveStaff = Math.max(0, Number(teamRule.minActiveStaff ?? 1));

  const staffRows: RosterStaffRow[] = targetStaff.map(u => {
    const leaveGroup = parseLeaveGroup(u.leaveGroup);
    const cells: RosterCell[] = dates.map(col => {
      const key = `${u.id}::${col.dateStr}`;
      const sched = schedByUserDate.get(key) || null;
      const parentReq = sched ? (reqById.get(sched.requestId) || null) : null;
      return buildRosterCellForStaffDate({
        user: { id: u.id, role: u.role, leaveGroup },
        dateStr: col.dateStr,
        holiday: holidayByDate.get(col.dateStr) || null,
        approvedSchedule: sched,
        approvedProtectedRequest: approvedProtectedByUserDate.get(key) || null,
        approvedManualLiburRequest: parentReq,
        latestManualMarker: latestMarkerByUserDate.get(key) || null
      });
    });

    const isUnverifiedLeaderSelf = isLeader && !leaderVerified && u.id === actorUser.id;
    const manageCheck = forceSelfOnly || isUnverifiedLeaderSelf
      ? { allowed: false }
      : canActorManageStaffSchedule(actorUser, u);
    const canManage = Boolean(manageCheck.allowed);
    const readOnlyReason =
      isUnverifiedLeaderSelf
        ? 'READ ONLY — SCOPE LEADER BELUM LENGKAP'
        : !forceSelfOnly && isSuperAdmin && isInstallerRole(u.role)
        ? 'READ ONLY — MANAGED BY LEADER'
        : null;

    return {
      userId: u.id,
      name: u.name,
      username: u.username || '',
      role: u.role,
      contractorId: u.contractorId || null,
      contractor: String(u.contractor || ''),
      area: String(u.area || ''),
      leaveGroup,
      canManage,
      readOnlyReason,
      cells
    };
  });

  const dailySummary: RosterDailySummary[] = dates.map((col, idx) => {
    const totalStaff = staffRows.length;
    let offCount = 0;
    for (const row of staffRows) {
      if (row.cells[idx]?.code !== 'WORK') {
        offCount += 1;
      }
    }
    const activeCount = Math.max(0, totalStaff - offCount);
    const activePercentage = totalStaff > 0 ? Math.round((activeCount / totalStaff) * 100) : 0;
    const isBelowMinActive = totalStaff > 0 && activeCount < minActiveStaff;
    return {
      date: col.dateStr,
      totalStaff,
      offCount,
      activeCount,
      activePercentage,
      minActiveStaff,
      isBelowMinActive
    };
  });

  let expectedCycleOffCount = 0;
  let publishedAutoOffCount = 0;
  let unpublishedCycleOffCount = 0;
  for (let rIdx = 0; rIdx < staffRows.length; rIdx++) {
    const row = staffRows[rIdx];
    if (row.canManage === false) continue;
    if (row.leaveGroup === null) continue;
    for (let cIdx = 0; cIdx < dates.length; cIdx++) {
      const col = dates[cIdx];
      if (col.offGroup !== row.leaveGroup) continue;
      const cell = row.cells[cIdx];
      if (!cell || cell.isProtected || (cell.code === 'WORK' && cell.isManualOverride)) {
        continue;
      }
      if (cell.code === 'OFF') {
        expectedCycleOffCount += 1;
        if (cell.isPublished) {
          publishedAutoOffCount += 1;
        } else {
          unpublishedCycleOffCount += 1;
        }
      }
    }
  }
  const publicationStatus: RosterPublicationStatus =
    expectedCycleOffCount === 0
      ? 'NO_GROUPED_CYCLE'
      : unpublishedCycleOffCount === 0
      ? 'PUBLISHED'
      : publishedAutoOffCount === 0
      ? 'NOT_PUBLISHED'
      : 'PARTIAL';
  const isMonthPublished = expectedCycleOffCount > 0 && unpublishedCycleOffCount === 0;

  const isUnverifiedLeaderSelfOnly = isLeader && !leaderVerified;
  const effectiveSelfOnly = forceSelfOnly || isUnverifiedLeaderSelfOnly;
  const monthLabel = ROSTER_MONTH_NAMES_ID[monthNumber - 1] || monthRaw;
  const teamParts = [requestedContractor, requestedArea].filter(Boolean);
  const teamLabel = effectiveSelfOnly
    ? String(actorUser.name || 'PRIBADI').toUpperCase()
    : (teamParts.length > 0 ? teamParts.join(' - ').toUpperCase() : 'SEMUA TIM');

  return {
    success: true,
    data: {
      month: monthRaw,
      year,
      monthNumber,
      monthLabel,
      teamLabel,
      selectedContractor: requestedContractor,
      selectedArea: requestedArea,
      minActiveStaff,
      canEdit: !effectiveSelfOnly && (isSuperAdmin || (isLeader && leaderVerified)),
      canManageInstallers: !effectiveSelfOnly && isLeader && leaderVerified,
      canManageNonInstallers: !effectiveSelfOnly && isSuperAdmin,
      isSelfOnly: effectiveSelfOnly,
      publicationStatus,
      expectedCycleOffCount,
      publishedAutoOffCount,
      unpublishedCycleOffCount,
      isMonthPublished,
      dates,
      holidays,
      staffRows,
      dailySummary,
      availableTeams
    }
  };
}

export async function publishMonthlyRosterSchedules(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    month?: string;
    contractor?: string;
    area?: string;
    reason?: string;
  }
): Promise<ServiceResult<PublishRosterMonthResponse>> {
  const actorRole = normStr(actor.role);
  if (actorRole !== 'super_admin' && actorRole !== 'leader') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Hanya Leader atau Superadmin yang berwenang mempublikasikan jadwal Tabel Libur.'
    };
  }

  const monthRaw = String(input?.month || getJakartaDateWib().slice(0, 7)).trim();
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(monthRaw);
  if (!monthMatch) {
    return { success: false, statusCode: 400, code: 'INVALID_MONTH', error: 'Parameter month wajib berformat YYYY-MM.' };
  }

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const allActiveUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const actorUser = allActiveUsers.find(u => u.id === actor.id);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }

  if (normStr(actorUser.role) === 'leader') {
    if (!isLeaderScopeVerified(actorUser)) {
      return {
        success: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Contractor atau Area Leader tidak dapat diverifikasi.'
      };
    }
    if (
      input?.contractor &&
      !doesContractorScopeMatchCanonical({
        userContractorId: actorUser.contractorId,
        userContractorName: actorUser.contractor,
        targetContractorName: input.contractor
      })
    ) {
      return {
        success: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Anda tidak berwenang mempublikasikan jadwal untuk kontraktor di luar cakupan Anda.'
      };
    }
    if (input?.area && !doesAreaScopeMatchCanonical(actorUser.area, input.area)) {
      return {
        success: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Anda tidak berwenang mempublikasikan jadwal untuk area di luar cakupan Anda.'
      };
    }
  }

  const matrixRes = await getLeaveRosterMatrix(ctx, actor, {
    month: monthRaw,
    contractor: input?.contractor,
    area: input?.area
  });
  if (!matrixRes.success || !matrixRes.data) {
    return matrixRes as any;
  }

  const manageableRows = matrixRes.data.staffRows.filter(r => r.canManage !== false);
  if (matrixRes.data.staffRows.length > 0 && manageableRows.length === 0) {
    if (normStr(actorUser.role) === 'super_admin') {
      return {
        success: false,
        statusCode: 403,
        code: 'INSTALLER_MANAGED_BY_LEADER',
        error: 'Jadwal Installer dikelola oleh Leader. Tidak ada staf non-Installer dalam cakupan filter ini.'
      };
    }
    return {
      success: false,
      statusCode: 403,
      code: 'OUT_OF_APPROVER_SCOPE',
      error: 'Tidak ada staf dalam cakupan kewenangan Anda yang dapat dipublikasikan.'
    };
  }

  const batchId = `autosh_${monthRaw.replace('-', '')}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const cleanReason =
    String(input?.reason || '').trim() ||
    `Publikasi jadwal libur otomatis Tabel Libur bulan ${matrixRes.data.monthLabel} ${matrixRes.data.year}`;

  let publishedCount = 0;
  let alreadyPublishedCount = 0;
  let skippedProtectedCount = 0;
  let skippedManualWorkCount = 0;
  let skippedUngroupedCount = 0;
  const skipped: Array<{ userId: string; scheduleDate: string; code?: string; error: string }> = [];

  for (const row of manageableRows) {
    if (row.leaveGroup === null) {
      skippedUngroupedCount += 1;
      continue;
    }
    for (const cell of row.cells) {
      const col = matrixRes.data.dates.find(d => d.dateStr === cell.date);
      if (!col || col.offGroup !== row.leaveGroup) {
        continue;
      }
      if (cell.isProtected) {
        skippedProtectedCount += 1;
        continue;
      }
      if (cell.code === 'WORK' && cell.isManualOverride) {
        skippedManualWorkCount += 1;
        continue;
      }
      if (cell.code === 'OFF' && cell.isPublished) {
        alreadyPublishedCount += 1;
        continue;
      }

      const createRes = await createDirectStaffSchedule(ctx, actor, {
        targetUserId: row.userId,
        leaveType: 'LIBUR',
        startDate: cell.date,
        endDate: cell.date,
        reason: cleanReason,
        metadata: {
          autoGenerated: true,
          scheduleSource: 'auto',
          batchId,
          rosterMonth: monthRaw,
          leaveGroup: row.leaveGroup
        }
      });
      if (createRes.success) {
        publishedCount += 1;
      } else {
        if (createRes.code === 'SCHEMA_NOT_INITIALIZED') {
          return schemaNotInitializedResult();
        }
        skipped.push({
          userId: row.userId,
          scheduleDate: cell.date,
          code: createRes.code,
          error: createRes.error || 'Gagal mempublikasikan slot libur.'
        });
      }
    }
  }

  const afterRes = await getLeaveRosterMatrix(ctx, actor, {
    month: monthRaw,
    contractor: input?.contractor,
    area: input?.area
  });
  const finalStatus: RosterPublicationStatus =
    afterRes.success && afterRes.data
      ? afterRes.data.publicationStatus
      : publishedCount > 0 || alreadyPublishedCount > 0
      ? 'PUBLISHED'
      : 'NO_GROUPED_CYCLE';

  return {
    success: true,
    data: {
      month: monthRaw,
      batchId,
      publishedCount,
      alreadyPublishedCount,
      skippedProtectedCount,
      skippedManualWorkCount,
      skippedUngroupedCount,
      publicationStatus: finalStatus,
      skipped
    }
  };
}

export interface ResetRosterItemSummary {
  userId: string;
  userName: string;
  scheduleDate: string;
  sourceKind: 'manual_off' | 'manual_work' | 'auto_off';
}

export interface ResetRosterResponse {
  action: 'RESET_ROSTER';
  month: string;
  monthLabel: string;
  year: number;
  dateFrom: string;
  dateTo: string;
  dryRun: boolean;
  batchId: string | null;
  targetUserId: string | null;
  scopeStaffCount: number;
  resettableCount: number;
  resetCount: number;
  resetManualCount: number;
  resetAutoCount: number;
  skippedProtectedCount: number;
  failedCount: number;
  items: ResetRosterItemSummary[];
}

function classifyApprovedLiburForReset(
  sched: StaffWorkSchedule,
  parentReq: StaffLeaveRequest | null
): 'auto_off' | 'manual_off' | 'protected' {
  if (sched.leaveType !== 'LIBUR' || sched.status !== 'APPROVED') {
    return 'protected';
  }
  const isSingleDay = !parentReq || (parentReq.leaveType === 'LIBUR' && parentReq.startDate === parentReq.endDate);
  if (!isSingleDay) {
    return 'protected';
  }
  if (sched.source === 'auto') {
    return 'auto_off';
  }
  if (parentReq?.metadata?.autoGenerated === true || parentReq?.metadata?.scheduleSource === 'auto') {
    return 'auto_off';
  }
  if (
    (sched.source === 'leader_schedule' || sched.source === 'admin_schedule') &&
    parentReq?.metadata?.rosterManualEdit === true &&
    (!parentReq?.metadata?.rosterAction || parentReq.metadata.rosterAction === 'SET_OFF')
  ) {
    return 'manual_off';
  }
  return 'protected';
}

export async function resetLeaveRoster(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    month?: string;
    targetUserId?: string;
    userId?: string;
    contractor?: string;
    area?: string;
    dryRun?: boolean;
    reason?: string;
  }
): Promise<ServiceResult<ResetRosterResponse>> {
  const monthRaw = String(input?.month || getJakartaDateWib().slice(0, 7)).trim();
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(monthRaw);
  if (!monthMatch) {
    return { success: false, statusCode: 400, code: 'INVALID_MONTH', error: 'Parameter month wajib berformat YYYY-MM.' };
  }
  const year = Number(monthMatch[1]);
  const monthNumber = Number(monthMatch[2]);
  if (year < 2020 || year > 2099 || monthNumber < 1 || monthNumber > 12) {
    return { success: false, statusCode: 400, code: 'INVALID_MONTH', error: 'Bulan atau tahun di luar rentang valid (2020-2099).' };
  }
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dateFrom = `${monthRaw}-01`;
  const dateTo = `${monthRaw}-${String(daysInMonth).padStart(2, '0')}`;
  const monthLabel = ROSTER_MONTH_NAMES_ID[monthNumber - 1] || monthRaw;
  const dryRun = Boolean(input?.dryRun);
  const requestedUserId = String(input?.targetUserId || input?.userId || '').trim() || null;

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const allActiveUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const actorUser = allActiveUsers.find(u => u.id === actor.id);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }
  const authoritativeActorRole = normStr(actorUser.role);
  if (authoritativeActorRole !== 'super_admin' && authoritativeActorRole !== 'leader') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Hanya Leader atau Superadmin yang berwenang mereset Tabel Jadwal.'
    };
  }

  const isLeader = authoritativeActorRole === 'leader';
  if (isLeader) {
    if (!isLeaderScopeVerified(actorUser)) {
      return {
        success: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Contractor atau Area Leader tidak dapat diverifikasi sehingga reset jadwal ditolak.'
      };
    }
    if (
      input?.contractor &&
      !doesContractorScopeMatchCanonical({
        userContractorId: actorUser.contractorId,
        userContractorName: actorUser.contractor,
        targetContractorName: input.contractor
      })
    ) {
      return {
        success: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Filter kontraktor di luar cakupan Leader.'
      };
    }
    if (input?.area && !doesAreaScopeMatchCanonical(actorUser.area, input.area)) {
      return {
        success: false,
        statusCode: 403,
        code: 'OUT_OF_APPROVER_SCOPE',
        error: 'Filter area di luar cakupan Leader.'
      };
    }
  }

  let scopedStaff: any[] = [];
  if (requestedUserId) {
    const targetUser = allActiveUsers.find(u => u.id === requestedUserId);
    if (!targetUser) {
      return { success: false, statusCode: 404, code: 'TARGET_USER_NOT_FOUND_OR_INACTIVE', error: 'Staf target tidak ditemukan atau tidak aktif.' };
    }
    const manageCheck = canActorManageStaffSchedule(actorUser, targetUser);
    if (!manageCheck.allowed) {
      return {
        success: false,
        statusCode: manageCheck.statusCode || 403,
        code: manageCheck.code,
        error: manageCheck.error
      };
    }
    scopedStaff = [targetUser];
  } else if (isLeader) {
    scopedStaff = allActiveUsers
      .filter(u => normStr(u.role) === 'installer' && doesStaffScopeMatch(actorUser, u))
      .sort((a, b) => a.name.localeCompare(b.name, 'id-ID') || a.id.localeCompare(b.id));
  } else {
    // Superadmin bulk reset applies strictly to non-Installer staff; Installer schedules are managed by Leader
    scopedStaff = allActiveUsers
      .filter(u => {
        if (isInstallerRole(u.role)) return false;
        if (input?.contractor) {
          if (!doesContractorScopeMatchCanonical({
            userContractorName: input.contractor,
            targetContractorId: u.contractorId,
            targetContractorName: u.contractor
          })) {
            return false;
          }
        }
        if (input?.area && !doesAreaScopeMatchCanonical(input.area, u.area)) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'id-ID') || a.id.localeCompare(b.id));
  }

  const targetUserIds = scopedStaff.map(u => u.id);
  if (targetUserIds.length === 0) {
    return {
      success: true,
      data: {
        action: 'RESET_ROSTER',
        month: monthRaw,
        monthLabel,
        year,
        dateFrom,
        dateTo,
        dryRun,
        batchId: null,
        targetUserId: requestedUserId,
        scopeStaffCount: 0,
        resettableCount: 0,
        resetCount: 0,
        resetManualCount: 0,
        resetAutoCount: 0,
        skippedProtectedCount: 0,
        failedCount: 0,
        items: []
      }
    };
  }

  let schedules: StaffWorkSchedule[] = [];
  let requestsInRange: StaffLeaveRequest[] = [];

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const [schedRes, reqRes] = await Promise.all([
      runChunkedSupabaseInQuery(targetUserIds, async chunk =>
        await client
          .from('staff_work_schedules')
          .select('*')
          .in('user_id', chunk)
          .eq('status', 'APPROVED')
          .gte('schedule_date', dateFrom)
          .lte('schedule_date', dateTo)
      ),
      runChunkedSupabaseInQuery(targetUserIds, async chunk =>
        await client
          .from('staff_leave_requests')
          .select('*')
          .in('user_id', chunk)
          .lte('start_date', dateTo)
          .gte('end_date', dateFrom)
          .in('status', ['APPROVED', 'CANCELLED'])
          .order('updated_at', { ascending: false })
          .order('created_at', { ascending: false })
      )
    ]);
    if (schedRes.error) {
      if (isLeaveSchemaMissingError(schedRes.error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'ROSTER_RESET_QUERY_FAILED', error: schedRes.error.message };
    }
    if (reqRes.error) {
      if (isLeaveSchemaMissingError(reqRes.error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'ROSTER_RESET_QUERY_FAILED', error: reqRes.error.message };
    }
    schedules = (schedRes.data || []).map(mapWorkScheduleRow);
    requestsInRange = (reqRes.data || [])
      .map(mapLeaveRequestRow)
      .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const idSet = new Set(targetUserIds);
    schedules = ctx.localWorkSchedules!.filter(
      s =>
        idSet.has(s.userId) &&
        s.status === 'APPROVED' &&
        s.scheduleDate >= dateFrom &&
        s.scheduleDate <= dateTo
    );
    requestsInRange = ctx.localLeaveRequests!.filter(
      r =>
        idSet.has(r.userId) &&
        (r.status === 'APPROVED' || r.status === 'CANCELLED') &&
        r.startDate <= dateTo &&
        r.endDate >= dateFrom
    );
  } else {
    return dbUnavailableResult();
  }

  const userById = new Map<string, any>();
  for (const u of scopedStaff) userById.set(u.id, u);

  const reqById = new Map<string, StaffLeaveRequest>();
  const protectedDateKeys = new Set<string>();
  const latestMarkerByUserDate = new Map<string, StaffLeaveRequest>();

  for (const r of requestsInRange) {
    reqById.set(r.id, r);
    const covered = enumerateWibDates(
      r.startDate < dateFrom ? dateFrom : r.startDate,
      r.endDate > dateTo ? dateTo : r.endDate
    );
    if (r.status === 'APPROVED' && (r.leaveType === 'CUTI' || r.leaveType === 'IZIN' || r.leaveType === 'SAKIT')) {
      for (const d of covered) {
        protectedDateKeys.add(`${r.userId}::${d}`);
      }
    }
    if (r.metadata?.rosterManualEdit === true) {
      const targetDates = r.metadata.scheduleDate ? [String(r.metadata.scheduleDate)] : covered;
      for (const d of targetDates) {
        if (d < dateFrom || d > dateTo) continue;
        const key = `${r.userId}::${d}`;
        if (!latestMarkerByUserDate.has(key)) {
          latestMarkerByUserDate.set(key, r);
        }
      }
    }
  }

  const schedsByUserDate = new Map<string, StaffWorkSchedule[]>();
  for (const s of schedules) {
    const key = `${s.userId}::${s.scheduleDate}`;
    const arr = schedsByUserDate.get(key) || [];
    arr.push(s);
    schedsByUserDate.set(key, arr);
    if (s.leaveType === 'CUTI' || s.leaveType === 'IZIN' || s.leaveType === 'SAKIT') {
      protectedDateKeys.add(key);
    }
  }

  const allDatesInMonth = enumerateWibDates(dateFrom, dateTo);
  const schedIdsToCancel: string[] = [];
  const reqIdsToCancel: string[] = [];
  const workMarkersToReset: Array<{ user: any; scheduleDate: string; latestMarker: StaffLeaveRequest; sourceKind: 'manual_work' | 'manual_off' }> = [];
  const items: ResetRosterItemSummary[] = [];

  let skippedProtectedCount = 0;
  let resetManualCount = 0;
  let resetAutoCount = 0;

  for (const u of scopedStaff) {
    for (const dateStr of allDatesInMonth) {
      const key = `${u.id}::${dateStr}`;
      const dayScheds = schedsByUserDate.get(key) || [];
      const latestMarker = latestMarkerByUserDate.get(key) || null;
      const isSetWork = Boolean(latestMarker && latestMarker.metadata?.rosterAction === 'SET_WORK');

      if (protectedDateKeys.has(key)) {
        skippedProtectedCount += 1;
        continue;
      }

      if (dayScheds.length > 0) {
        const classifications = dayScheds.map(s => ({
          sched: s,
          parentReq: reqById.get(s.requestId) || null,
          kind: classifyApprovedLiburForReset(s, reqById.get(s.requestId) || null)
        }));
        if (classifications.some(c => c.kind === 'protected')) {
          skippedProtectedCount += 1;
          continue;
        }
        const hasManualOff = classifications.some(c => c.kind === 'manual_off');
        const hasAutoOff = classifications.some(c => c.kind === 'auto_off');
        for (const c of classifications) {
          schedIdsToCancel.push(c.sched.id);
          if (
            c.parentReq &&
            c.parentReq.leaveType === 'LIBUR' &&
            c.parentReq.startDate === dateStr &&
            c.parentReq.endDate === dateStr
          ) {
            reqIdsToCancel.push(c.parentReq.id);
          }
        }
        if (hasManualOff && latestMarker) {
          workMarkersToReset.push({ user: u, scheduleDate: dateStr, latestMarker, sourceKind: 'manual_off' });
        }
        if (hasManualOff) resetManualCount += 1;
        if (hasAutoOff) resetAutoCount += 1;
        items.push({
          userId: u.id,
          userName: u.name,
          scheduleDate: dateStr,
          sourceKind: hasManualOff ? 'manual_off' : 'auto_off'
        });
      } else if (isSetWork && latestMarker) {
        workMarkersToReset.push({ user: u, scheduleDate: dateStr, latestMarker, sourceKind: 'manual_work' });
        resetManualCount += 1;
        items.push({
          userId: u.id,
          userName: u.name,
          scheduleDate: dateStr,
          sourceKind: 'manual_work'
        });
      }
    }
  }

  const resettableCount = items.length;
  if (dryRun || resettableCount === 0) {
    return {
      success: true,
      data: {
        action: 'RESET_ROSTER',
        month: monthRaw,
        monthLabel,
        year,
        dateFrom,
        dateTo,
        dryRun,
        batchId: null,
        targetUserId: requestedUserId,
        scopeStaffCount: scopedStaff.length,
        resettableCount,
        resetCount: 0,
        resetManualCount,
        resetAutoCount,
        skippedProtectedCount,
        failedCount: 0,
        items
      }
    };
  }

  const batchId = `reset_${monthRaw.replace('-', '')}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const cleanReason =
    String(input?.reason || '').trim() ||
    `Reset Tabel Jadwal ${monthLabel} ${year} ke pola rotasi 8 hari`;
  const entrySource: 'leader_schedule' | 'admin_schedule' =
    authoritativeActorRole === 'super_admin' ? 'admin_schedule' : 'leader_schedule';

  let maxPrevUpdatedIso: string | null = null;
  for (const r of requestsInRange) {
    if (!maxPrevUpdatedIso || r.updatedAt > maxPrevUpdatedIso) maxPrevUpdatedIso = r.updatedAt;
  }
  const nowIso = nextMonotonicNowIso(maxPrevUpdatedIso);
  let failedCount = 0;

  const uniqueSchedIds = Array.from(new Set(schedIdsToCancel));
  const uniqueReqIds = Array.from(new Set(reqIdsToCancel));

  const markerRowsToInsert = workMarkersToReset.map((entry, idx) => {
    const markerId = `slr_${Date.now().toString(36)}_${idx}_${crypto.randomBytes(4).toString('hex')}`;
    const u = entry.user;
    return {
      id: markerId,
      userId: u.id,
      userNameSnapshot: u.name,
      userRoleSnapshot: u.role,
      contractorIdSnapshot: u.contractorId || null,
      contractorSnapshot: u.contractor || null,
      areaSnapshot: u.area || null,
      entrySource,
      leaveType: 'LIBUR' as const,
      startDate: entry.scheduleDate,
      endDate: entry.scheduleDate,
      quotaDeductedDays: 0,
      reason: cleanReason,
      status: 'CANCELLED' as const,
      submittedById: actorUser.id,
      submittedByName: actorUser.name,
      submittedByRole: actorUser.role,
      cancelledById: actorUser.id,
      cancelledByName: actorUser.name,
      cancelledByRole: actorUser.role,
      cancelledAt: nowIso,
      cancellationReason: cleanReason,
      autoApproved: true,
      metadata: {
        rosterManualEdit: true,
        rosterAction: 'RESET',
        resetFromSource: entry.sourceKind,
        resetBatchId: batchId,
        scheduleDate: entry.scheduleDate
      },
      createdAt: nowIso,
      updatedAt: nowIso
    };
  });

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const isDefaultSupabaseClient = Boolean((client as any)?.rest || (client as any)?.supabaseUrl);
    const pool = isDefaultSupabaseClient ? getRosterPgPoolIfConfigured() : null;

    if (pool) {
      const pgClient = await pool.connect();
      try {
        await pgClient.query('BEGIN');
        if (uniqueSchedIds.length > 0) {
          await pgClient.query(
            `UPDATE public.staff_work_schedules
                SET status = 'CANCELLED',
                    deducts_quota = FALSE,
                    notes = $1,
                    updated_at = $2
              WHERE id = ANY($3::text[]) AND status = 'APPROVED'`,
            [cleanReason, nowIso, uniqueSchedIds]
          );
        }
        if (uniqueReqIds.length > 0) {
          await pgClient.query(
            `UPDATE public.staff_leave_requests
                SET status = 'CANCELLED',
                    cancelled_by_id = $1,
                    cancelled_by_name = $2,
                    cancelled_by_role = $3,
                    cancelled_at = $4,
                    cancellation_reason = $5,
                    updated_at = $4
              WHERE id = ANY($6::text[]) AND status = 'APPROVED'`,
            [actorUser.id, actorUser.name, actorUser.role, nowIso, cleanReason, uniqueReqIds]
          );
        }
        for (const m of markerRowsToInsert) {
          await pgClient.query(
            `INSERT INTO public.staff_leave_requests (
               id, user_id, user_name_snapshot, user_role_snapshot,
               contractor_id_snapshot, contractor_snapshot, area_snapshot,
               entry_source, leave_type, start_date, end_date, quota_deducted_days,
               reason, status, submitted_by_id, submitted_by_name, submitted_by_role,
               cancelled_by_id, cancelled_by_name, cancelled_by_role, cancelled_at,
               cancellation_reason, auto_approved, metadata, created_at, updated_at
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25,$26
             )`,
            [
              m.id, m.userId, m.userNameSnapshot, m.userRoleSnapshot,
              m.contractorIdSnapshot, m.contractorSnapshot, m.areaSnapshot,
              m.entrySource, m.leaveType, m.startDate, m.endDate, 0,
              m.reason, 'CANCELLED', m.submittedById, m.submittedByName, m.submittedByRole,
              m.cancelledById, m.cancelledByName, m.cancelledByRole, m.cancelledAt,
              m.cancellationReason, true, JSON.stringify(m.metadata), m.createdAt, m.updatedAt
            ]
          );
        }
        await pgClient.query('COMMIT');
      } catch (pgErr: any) {
        try {
          await pgClient.query('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        return {
          success: false,
          statusCode: 500,
          code: 'ROSTER_RESET_TX_FAILED',
          error: pgErr?.message || 'Gagal menjalankan transaksi reset jadwal.'
        };
      } finally {
        pgClient.release();
      }
    } else {
      for (let i = 0; i < uniqueSchedIds.length; i += SUPABASE_IN_CHUNK_SIZE) {
        const chunk = uniqueSchedIds.slice(i, i + SUPABASE_IN_CHUNK_SIZE);
        const { error: updSchedErr } = await client
          .from('staff_work_schedules')
          .update({
            status: 'CANCELLED',
            deducts_quota: false,
            notes: cleanReason,
            updated_at: nowIso
          })
          .in('id', chunk)
          .eq('status', 'APPROVED');
        if (updSchedErr) {
          if (isLeaveSchemaMissingError(updSchedErr)) return schemaNotInitializedResult();
          return { success: false, statusCode: 503, code: 'ROSTER_RESET_FAILED', error: updSchedErr.message };
        }
      }
      for (let i = 0; i < uniqueReqIds.length; i += SUPABASE_IN_CHUNK_SIZE) {
        const chunk = uniqueReqIds.slice(i, i + SUPABASE_IN_CHUNK_SIZE);
        const { error: updReqErr } = await client
          .from('staff_leave_requests')
          .update({
            status: 'CANCELLED',
            cancelled_by_id: actorUser.id,
            cancelled_by_name: actorUser.name,
            cancelled_by_role: actorUser.role,
            cancelled_at: nowIso,
            cancellation_reason: cleanReason,
            updated_at: nowIso
          })
          .in('id', chunk)
          .eq('status', 'APPROVED');
        if (updReqErr) {
          failedCount += chunk.length;
        }
      }
      for (let i = 0; i < markerRowsToInsert.length; i += SUPABASE_IN_CHUNK_SIZE) {
        const chunk = markerRowsToInsert.slice(i, i + SUPABASE_IN_CHUNK_SIZE);
        const { error: insErr } = await client.from('staff_leave_requests').insert(
          chunk.map(m => ({
            id: m.id,
            user_id: m.userId,
            user_name_snapshot: m.userNameSnapshot,
            user_role_snapshot: m.userRoleSnapshot,
            contractor_id_snapshot: m.contractorIdSnapshot,
            contractor_snapshot: m.contractorSnapshot,
            area_snapshot: m.areaSnapshot,
            entry_source: m.entrySource,
            leave_type: m.leaveType,
            start_date: m.startDate,
            end_date: m.endDate,
            quota_deducted_days: 0,
            reason: m.reason,
            status: 'CANCELLED',
            submitted_by_id: m.submittedById,
            submitted_by_name: m.submittedByName,
            submitted_by_role: m.submittedByRole,
            cancelled_by_id: m.cancelledById,
            cancelled_by_name: m.cancelledByName,
            cancelled_by_role: m.cancelledByRole,
            cancelled_at: m.cancelledAt,
            cancellation_reason: m.cancellationReason,
            auto_approved: true,
            metadata: m.metadata,
            created_at: m.createdAt,
            updated_at: m.updatedAt
          }))
        );
        if (insErr) {
          if (isLeaveSchemaMissingError(insErr)) return schemaNotInitializedResult();
          failedCount += chunk.length;
        }
      }
    }
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const schedSet = new Set(uniqueSchedIds);
    const reqSet = new Set(uniqueReqIds);
    for (const s of ctx.localWorkSchedules!) {
      if (schedSet.has(s.id) && s.status === 'APPROVED') {
        s.status = 'CANCELLED';
        s.deductsQuota = false;
        s.notes = cleanReason;
        s.updatedAt = nowIso;
      }
    }
    for (const r of ctx.localLeaveRequests!) {
      if (reqSet.has(r.id) && r.status === 'APPROVED') {
        r.status = 'CANCELLED';
        r.cancelledById = actorUser.id;
        r.cancelledByName = actorUser.name;
        r.cancelledByRole = actorUser.role;
        r.cancelledAt = nowIso;
        r.cancellationReason = cleanReason;
        r.updatedAt = nowIso;
      }
    }
    for (const m of markerRowsToInsert) {
      ctx.localLeaveRequests!.unshift({
        id: m.id,
        userId: m.userId,
        userNameSnapshot: m.userNameSnapshot,
        userRoleSnapshot: m.userRoleSnapshot,
        contractorIdSnapshot: m.contractorIdSnapshot,
        contractorSnapshot: m.contractorSnapshot,
        areaSnapshot: m.areaSnapshot,
        entrySource: m.entrySource,
        leaveType: m.leaveType,
        startDate: m.startDate,
        endDate: m.endDate,
        totalDays: 1,
        quotaDeductedDays: 0,
        reason: m.reason,
        status: 'CANCELLED',
        submittedById: m.submittedById,
        submittedByName: m.submittedByName,
        submittedByRole: m.submittedByRole,
        cancelledById: m.cancelledById,
        cancelledByName: m.cancelledByName,
        cancelledByRole: m.cancelledByRole,
        cancelledAt: m.cancelledAt,
        cancellationReason: m.cancellationReason,
        autoApproved: true,
        metadata: m.metadata,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt
      });
    }
    ctx.saveLocalDb?.();
  }

  return {
    success: true,
    data: {
      action: 'RESET_ROSTER',
      month: monthRaw,
      monthLabel,
      year,
      dateFrom,
      dateTo,
      dryRun: false,
      batchId,
      targetUserId: requestedUserId,
      scopeStaffCount: scopedStaff.length,
      resettableCount,
      resetCount: Math.max(0, resettableCount - (failedCount > 0 ? Math.min(resettableCount, failedCount) : 0)),
      resetManualCount,
      resetAutoCount,
      skippedProtectedCount,
      failedCount,
      items
    }
  };
}

export async function updateLeaveRoster(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    action?: string;
    month?: string;
    contractor?: string;
    area?: string;
    dryRun?: boolean;
    targetUserId?: string;
    userId?: string;
    leaveGroup?: unknown;
    date?: string;
    scheduleDate?: string;
    status?: string;
    reason?: string;
  }
): Promise<ServiceResult<{
  targetUserId?: string;
  leaveGroup?: LeaveGroup | null;
  date?: string;
  cell?: RosterCell;
  action: 'SET_GROUP' | 'SET_OFF' | 'SET_WORK' | 'RESET' | 'RESET_ROSTER';
} & Partial<Omit<ResetRosterResponse, 'action'>>>> {
  if (String(input?.action || '').trim().toUpperCase() === 'RESET_ROSTER') {
    return resetLeaveRoster(ctx, actor, {
      month: input.month,
      targetUserId: input.targetUserId || input.userId,
      contractor: input.contractor,
      area: input.area,
      dryRun: input.dryRun,
      reason: input.reason
    }) as any;
  }

  const actorRole = normStr(actor.role);
  if (actorRole !== 'super_admin' && actorRole !== 'leader') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Hanya Leader atau Superadmin yang berwenang mengubah Tabel Libur.'
    };
  }

  const targetUserId = String(input?.targetUserId || input?.userId || '').trim();
  if (!targetUserId) {
    return { success: false, statusCode: 400, code: 'INVALID_TARGET_USER', error: 'Target staff wajib dipilih.' };
  }

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const allActiveUsers = (usersRes.data || []).filter(u => u && u.active && !u.isDeleted && !u.isArchived);
  const actorUser = allActiveUsers.find(u => u.id === actor.id);
  if (!actorUser) {
    return { success: false, statusCode: 403, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak ditemukan atau tidak aktif.' };
  }

  const targetUser = allActiveUsers.find(u => u.id === targetUserId);
  if (!targetUser) {
    return { success: false, statusCode: 404, code: 'TARGET_USER_NOT_FOUND_OR_INACTIVE', error: 'Staff target tidak ditemukan atau tidak aktif.' };
  }

  const manageCheck = canActorManageStaffSchedule(actorUser, targetUser);
  if (!manageCheck.allowed) {
    return {
      success: false,
      statusCode: manageCheck.statusCode || 403,
      code: manageCheck.code,
      error: manageCheck.error
    };
  }

  // Case 1: Assign or clear per-staff leaveGroup (1-4 or null)
  const hasGroupUpdate = input && Object.prototype.hasOwnProperty.call(input, 'leaveGroup');
  const rawDate = String(input?.date || input?.scheduleDate || '').trim();
  const rawStatus = String(input?.status || '').trim().toUpperCase();

  if (hasGroupUpdate && !rawDate && !rawStatus) {
    const rawVal = input.leaveGroup;
    const isClear = rawVal === null || rawVal === '' || rawVal === undefined;
    const parsedGroup = parseLeaveGroup(rawVal);
    if (!isClear && parsedGroup === null) {
      return {
        success: false,
        statusCode: 400,
        code: 'INVALID_LEAVE_GROUP',
        error: 'Grup jadwal harus bernilai G1 (1), G2 (2), G3 (3), G4 (4), atau kosong (tanpa grup).'
      };
    }

    if (ctx.isSupabaseMode) {
      const client = getSupabaseBackendClient();
      if (!client) return dbUnavailableResult();
      const mergeRes = await mergeUserLeaveGroupInSupabase(client, targetUser.id, parsedGroup);
      if (!mergeRes.success) return mergeRes as any;
    } else if (ctx.isLocalJsonModeAllowed) {
      const rawUser = (ctx.localUsers || []).find(u => u && u.id === targetUser.id);
      if (rawUser) {
        const prevPayload =
          rawUser.payload && typeof rawUser.payload === 'object' && !Array.isArray(rawUser.payload)
            ? rawUser.payload
            : {};
        rawUser.leaveGroup = parsedGroup;
        rawUser.payload = { ...prevPayload, leaveGroup: parsedGroup };
      }
      ctx.saveLocalDb?.();
    } else {
      return dbUnavailableResult();
    }

    return {
      success: true,
      data: {
        targetUserId: targetUser.id,
        leaveGroup: parsedGroup,
        action: 'SET_GROUP'
      }
    };
  }

  // Case 2: Cell override (OFF / WORK / RESET)
  if (!isValidWibDate(rawDate)) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE_FORMAT', error: 'Tanggal sel wajib berformat YYYY-MM-DD.' };
  }
  const normalizedStatus = rawStatus === 'MASUK' ? 'WORK' : rawStatus;
  if (normalizedStatus !== 'OFF' && normalizedStatus !== 'WORK' && normalizedStatus !== 'RESET') {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_ROSTER_STATUS',
      error: 'Status sel Tabel Libur harus OFF, WORK, atau RESET.'
    };
  }

  const cleanReason = String(input?.reason || '').trim();
  const entrySource: 'leader_schedule' | 'admin_schedule' =
    normStr(actorUser.role) === 'super_admin' ? 'admin_schedule' : 'leader_schedule';

  // Guard 1: NEVER overwrite APPROVED CUTI / IZIN / SAKIT
  let existingSchedulesOnDate: StaffWorkSchedule[] = [];
  let existingRequestsOnDate: StaffLeaveRequest[] = [];

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const [schedRes, reqRes] = await Promise.all([
      client
        .from('staff_work_schedules')
        .select('*')
        .eq('user_id', targetUser.id)
        .eq('schedule_date', rawDate)
        .eq('status', 'APPROVED'),
      client
        .from('staff_leave_requests')
        .select('*')
        .eq('user_id', targetUser.id)
        .eq('status', 'APPROVED')
        .lte('start_date', rawDate)
        .gte('end_date', rawDate)
    ]);
    if (schedRes.error) {
      if (isLeaveSchemaMissingError(schedRes.error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'ROSTER_CHECK_FAILED', error: schedRes.error.message };
    }
    if (reqRes.error) {
      if (isLeaveSchemaMissingError(reqRes.error)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'ROSTER_CHECK_FAILED', error: reqRes.error.message };
    }
    existingSchedulesOnDate = (schedRes.data || []).map(mapWorkScheduleRow);
    existingRequestsOnDate = (reqRes.data || []).map(mapLeaveRequestRow);
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    existingSchedulesOnDate = ctx.localWorkSchedules!.filter(
      s => s.userId === targetUser.id && s.scheduleDate === rawDate && s.status === 'APPROVED'
    );
    existingRequestsOnDate = ctx.localLeaveRequests!.filter(
      r => r.userId === targetUser.id && r.status === 'APPROVED' && r.startDate <= rawDate && r.endDate >= rawDate
    );
  } else {
    return dbUnavailableResult();
  }

  const protectedSchedule = existingSchedulesOnDate.find(
    s => s.leaveType === 'CUTI' || s.leaveType === 'IZIN' || s.leaveType === 'SAKIT'
  );
  const protectedRequest = existingRequestsOnDate.find(
    r => r.leaveType === 'CUTI' || r.leaveType === 'IZIN' || r.leaveType === 'SAKIT'
  );
  if (protectedSchedule || protectedRequest) {
    const pType = protectedSchedule?.leaveType || protectedRequest?.leaveType || 'CUTI';
    return {
      success: false,
      statusCode: 409,
      code: 'PROTECTED_LEAVE_CELL',
      error: `Sel tanggal ${rawDate} memiliki pengajuan ${pType} APPROVED dan tidak dapat ditimpa dari Tabel Libur.`
    };
  }

  // Guard 2 (especially for RESET): protect approved non-auto, non-manual-roster LIBUR schedules
  if (normalizedStatus === 'RESET') {
    const protectedNonAutoLibur = existingSchedulesOnDate.find(s => {
      const parentReq = existingRequestsOnDate.find(r => r.id === s.requestId) || null;
      return classifyApprovedLiburForReset(s, parentReq) === 'protected';
    });
    if (protectedNonAutoLibur) {
      return {
        success: false,
        statusCode: 409,
        code: 'PROTECTED_LEAVE_CELL',
        error: `Sel tanggal ${rawDate} memiliki jadwal LIBUR disetujui non-otomatis dan tidak dapat di-reset dari Tabel Jadwal.`
      };
    }
  }

  const holRes = await listNationalHolidays(ctx, { dateFrom: rawDate, dateTo: rawDate });
  const holiday = holRes.success ? (holRes.data?.[0] || null) : null;
  const isHolidayForRole = Boolean(holiday && isNationalHolidayApplicableToRole(holiday, targetUser.role));
  const holidayName = isHolidayForRole && holiday ? holiday.name : null;

  const cancelSingleDateApprovedLibur = async (): Promise<ServiceResult<void>> => {
    const approvedLiburs = existingSchedulesOnDate.filter(s => s.leaveType === 'LIBUR');
    const nowIso = nextMonotonicNowIso();
    if (ctx.isSupabaseMode) {
      const client = getSupabaseBackendClient();
      if (!client) return dbUnavailableResult();
      for (const s of approvedLiburs) {
        const { error: updSchedErr } = await client
          .from('staff_work_schedules')
          .update({
            status: 'CANCELLED',
            deducts_quota: false,
            notes: cleanReason || 'Diubah dari Tabel Libur',
            updated_at: nowIso
          })
          .eq('id', s.id);
        if (updSchedErr) {
          if (isLeaveSchemaMissingError(updSchedErr)) return schemaNotInitializedResult();
          return { success: false, statusCode: 503, code: 'ROSTER_UPDATE_FAILED', error: updSchedErr.message };
        }
        const parentReq = existingRequestsOnDate.find(r => r.id === s.requestId);
        if (parentReq && parentReq.startDate === rawDate && parentReq.endDate === rawDate && parentReq.leaveType === 'LIBUR') {
          await client
            .from('staff_leave_requests')
            .update({
              status: 'CANCELLED',
              cancelled_by_id: actorUser.id,
              cancelled_by_name: actorUser.name,
              cancelled_by_role: actorUser.role,
              cancelled_at: nowIso,
              cancellation_reason: cleanReason || 'Diubah melalui Tabel Libur',
              updated_at: nowIso
            })
            .eq('id', parentReq.id);
        }
      }
      return { success: true };
    }

    for (const s of approvedLiburs) {
      s.status = 'CANCELLED';
      s.deductsQuota = false;
      s.updatedAt = nowIso;
      const parentReq = ctx.localLeaveRequests!.find(r => r.id === s.requestId);
      if (parentReq && parentReq.startDate === rawDate && parentReq.endDate === rawDate && parentReq.leaveType === 'LIBUR') {
        parentReq.status = 'CANCELLED';
        parentReq.cancelledById = actorUser.id;
        parentReq.cancelledByName = actorUser.name;
        parentReq.cancelledByRole = actorUser.role;
        parentReq.cancelledAt = nowIso;
        parentReq.cancellationReason = cleanReason || 'Diubah melalui Tabel Libur';
        parentReq.updatedAt = nowIso;
      }
    }
    return { success: true };
  };

  if (normalizedStatus === 'OFF') {
    const existingNonAutoLibur = existingSchedulesOnDate.find(
      s => s.leaveType === 'LIBUR' && s.source !== 'auto'
    );
    if (existingNonAutoLibur) {
      const parentReq = existingRequestsOnDate.find(r => r.id === existingNonAutoLibur.requestId);
      const nextMeta = {
        ...(parentReq?.metadata || {}),
        rosterManualEdit: true,
        rosterAction: 'SET_OFF',
        scheduleDate: rawDate
      };
      if (ctx.isSupabaseMode && parentReq) {
        const client = getSupabaseBackendClient();
        if (client) {
          await client
            .from('staff_leave_requests')
            .update({ metadata: nextMeta, updated_at: nextMonotonicNowIso() })
            .eq('id', parentReq.id);
        }
      } else if (parentReq) {
        parentReq.metadata = nextMeta;
        parentReq.updatedAt = nextMonotonicNowIso();
        ctx.saveLocalDb?.();
      }
      return {
        success: true,
        data: {
          targetUserId: targetUser.id,
          date: rawDate,
          action: 'SET_OFF',
          cell: {
            date: rawDate,
            code: 'OFF',
            isManualOverride: true,
            isProtected: false,
            isHoliday: isHolidayForRole,
            holidayName,
            source: existingNonAutoLibur.source,
            requestId: existingNonAutoLibur.requestId,
            notes: existingNonAutoLibur.notes ?? null
          }
        }
      };
    }

    const directRes = await createDirectStaffSchedule(ctx, actor, {
      targetUserId: targetUser.id,
      leaveType: 'LIBUR',
      startDate: rawDate,
      endDate: rawDate,
      reason: cleanReason || 'Penyesuaian libur manual via Tabel Libur',
      metadata: {
        rosterManualEdit: true,
        rosterAction: 'SET_OFF',
        scheduleDate: rawDate
      }
    });
    if (!directRes.success) return directRes as any;

    return {
      success: true,
      data: {
        targetUserId: targetUser.id,
        date: rawDate,
        action: 'SET_OFF',
        cell: {
          date: rawDate,
          code: 'OFF',
          isManualOverride: true,
          isProtected: false,
          isHoliday: isHolidayForRole,
          holidayName,
          source: entrySource,
          requestId: directRes.data?.request.id || null,
          notes: directRes.data?.request.reason || null
        }
      }
    };
  }

  // Status is WORK or RESET
  const cancelRes = await cancelSingleDateApprovedLibur();
  if (!cancelRes.success) return cancelRes as any;

  const markerId = `slr_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
  const nowIso = nextMonotonicNowIso();
  const rosterAction = normalizedStatus === 'WORK' ? 'SET_WORK' : 'RESET';
  const markerReason =
    cleanReason ||
    (rosterAction === 'SET_WORK'
      ? 'Override masuk kerja manual via Tabel Libur'
      : 'Reset sel ke pola otomatis 8 hari');

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const { error: insErr } = await client.from('staff_leave_requests').insert({
      id: markerId,
      user_id: targetUser.id,
      user_name_snapshot: targetUser.name,
      user_role_snapshot: targetUser.role,
      contractor_id_snapshot: targetUser.contractorId || null,
      contractor_snapshot: targetUser.contractor || null,
      area_snapshot: targetUser.area || null,
      entry_source: entrySource,
      leave_type: 'LIBUR',
      start_date: rawDate,
      end_date: rawDate,
      quota_deducted_days: 0,
      reason: markerReason,
      status: 'CANCELLED',
      submitted_by_id: actorUser.id,
      submitted_by_name: actorUser.name,
      submitted_by_role: actorUser.role,
      cancelled_by_id: actorUser.id,
      cancelled_by_name: actorUser.name,
      cancelled_by_role: actorUser.role,
      cancelled_at: nowIso,
      cancellation_reason: markerReason,
      auto_approved: true,
      metadata: {
        rosterManualEdit: true,
        rosterAction,
        scheduleDate: rawDate
      },
      created_at: nowIso,
      updated_at: nowIso
    });
    if (insErr) {
      if (isLeaveSchemaMissingError(insErr)) return schemaNotInitializedResult();
      return { success: false, statusCode: 503, code: 'ROSTER_MARKER_INSERT_FAILED', error: insErr.message };
    }
  } else if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    ctx.localLeaveRequests!.unshift({
      id: markerId,
      userId: targetUser.id,
      userNameSnapshot: targetUser.name,
      userRoleSnapshot: targetUser.role,
      contractorIdSnapshot: targetUser.contractorId || null,
      contractorSnapshot: targetUser.contractor || null,
      areaSnapshot: targetUser.area || null,
      entrySource,
      leaveType: 'LIBUR',
      startDate: rawDate,
      endDate: rawDate,
      totalDays: 1,
      quotaDeductedDays: 0,
      reason: markerReason,
      status: 'CANCELLED',
      submittedById: actorUser.id,
      submittedByName: actorUser.name,
      submittedByRole: actorUser.role,
      cancelledById: actorUser.id,
      cancelledByName: actorUser.name,
      cancelledByRole: actorUser.role,
      cancelledAt: nowIso,
      cancellationReason: markerReason,
      autoApproved: true,
      metadata: {
        rosterManualEdit: true,
        rosterAction,
        scheduleDate: rawDate
      },
      createdAt: nowIso,
      updatedAt: nowIso
    });
    ctx.saveLocalDb?.();
  }

  const staffGroup = parseLeaveGroup(targetUser.leaveGroup);
  const resultingCell: RosterCell =
    rosterAction === 'SET_WORK'
      ? {
          date: rawDate,
          code: 'WORK',
          isManualOverride: true,
          isProtected: false,
          isHoliday: isHolidayForRole,
          holidayName,
          source: 'manual_work',
          requestId: markerId,
          notes: markerReason
        }
      : {
          date: rawDate,
          code: staffGroup !== null && staffGroup === getRosterOffGroupForDate(rawDate) ? 'OFF' : 'WORK',
          isManualOverride: false,
          isProtected: false,
          isHoliday: isHolidayForRole,
          holidayName,
          source: 'cycle',
          requestId: null,
          notes: null
        };

  return {
    success: true,
    data: {
      targetUserId: targetUser.id,
      date: rawDate,
      action: rosterAction,
      cell: resultingCell
    }
  };
}

