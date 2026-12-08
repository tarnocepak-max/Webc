import crypto from 'crypto';
import { getSupabaseBackendClient } from './supabaseClient.ts';
import {
  doesAreaScopeMatch,
  doesContractorScopeMatch
} from './appFlowHelpers.ts';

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
export type LeaveEntrySource = 'self_request' | 'leader_schedule' | 'admin_schedule' | 'auto';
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
  source: 'leave_request' | 'leader_schedule' | 'admin_schedule' | 'auto';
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

export function doesStaffScopeMatch(
  actor: Pick<LeaveActor, 'contractorId' | 'contractor' | 'area'>,
  target: {
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
  }
): boolean {
  const contrOk = doesContractorScopeMatch({
    userContractorId: actor.contractorId,
    userContractorName: actor.contractor,
    targetContractorId: target.contractorId,
    targetContractorName: target.contractor
  });
  if (!contrOk) return false;

  const actorArea = String(actor.area || '').trim();
  if (actorArea) {
    return doesAreaScopeMatch(actorArea, target.area || '');
  }
  return true;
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

function isUserActiveAndUnlockedRaw(u: any, nowMs = Date.now()): boolean {
  if (!u) return false;
  if (Boolean(u.isDeleted ?? u.is_deleted)) return false;
  if (u.active === false) return false;
  const acctStatus = String(u.accountStatus ?? u.account_status ?? 'active').trim().toLowerCase() || 'active';
  if (acctStatus !== 'active') return false;
  const lockedUntil = u.lockedUntil ?? u.locked_until ?? null;
  if (lockedUntil) {
    const lockedMs = Date.parse(String(lockedUntil));
    if (!Number.isNaN(lockedMs) && lockedMs > nowMs) return false;
  }
  return true;
}

async function fetchActiveUsers(ctx: LeaveBackendContext): Promise<ServiceResult<any[]>> {
  const nowMs = Date.now();
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult('Supabase client belum aktif.');
    const { data, error } = await client
      .from('users')
      .select('id, name, username, email, phone, role, contractor_id, contractor, area, active, is_deleted, account_status, locked_until')
      .eq('is_deleted', false);
    if (error) {
      return { success: false, statusCode: 503, code: 'USERS_QUERY_FAILED', error: error.message };
    }
    return {
      success: true,
      data: (data || []).map((r: any) => ({
        id: String(r.id),
        name: String(r.name || r.username || r.id),
        username: String(r.username || ''),
        email: r.email || '',
        phone: r.phone || '',
        role: String(r.role || '').trim(),
        contractorId: r.contractor_id || null,
        contractor: r.contractor || null,
        area: r.area || null,
        accountStatus: String(r.account_status || 'active').trim().toLowerCase() || 'active',
        lockedUntil: r.locked_until || null,
        active: isUserActiveAndUnlockedRaw(r, nowMs),
        isDeleted: Boolean(r.is_deleted)
      }))
    };
  }
  if (ctx.isLocalJsonModeAllowed) {
    return {
      success: true,
      data: (ctx.localUsers || [])
        .filter(u => u && !Boolean(u.isDeleted ?? u.is_deleted))
        .map(u => ({
          ...u,
          name: String(u.name || u.username || u.id),
          username: String(u.username || ''),
          accountStatus: String(u.accountStatus ?? u.account_status ?? 'active').trim().toLowerCase() || 'active',
          lockedUntil: u.lockedUntil ?? u.locked_until ?? null,
          active: isUserActiveAndUnlockedRaw(u, nowMs),
          isDeleted: Boolean(u.isDeleted ?? u.is_deleted)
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
    source: (r.source || 'leave_request') as 'leave_request' | 'leader_schedule' | 'admin_schedule' | 'auto',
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
        return doesContractorScopeMatch({
          userContractorId: r.contractorId,
          userContractorName: r.contractorName,
          targetContractorId: user.contractorId,
          targetContractorName: user.contractor
        }) && doesAreaScopeMatch(r.area || '', user.area || '');
      }
      if (r.scopeType === 'contractor') {
        return doesContractorScopeMatch({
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

export function isRotatingWeeklyOffDay(
  rule: StaffLeaveScheduleRule,
  dateStr: string,
  rotatingPool?: { memberIndex: number; poolSize: number }
): boolean {
  if (!rule || rule.weeklyOffDays <= 0) return false;
  if (rule.rotationMode !== 'rotating') return false;
  const cycle = Math.max(1, Math.min(7, rule.rotationCycleDays || 7));
  const poolSize = Math.max(1, rotatingPool?.poolSize ?? 1);
  const memberIdx = Math.max(0, rotatingPool?.memberIndex ?? 0);
  const mod = Math.max(poolSize, cycle);
  const dayIdx = getWibDayIndex(dateStr);
  const slot = (memberIdx + dayIdx) % mod;
  return slot < rule.weeklyOffDays;
}

function getPoolKeyForStaff(u: { contractorId?: string | null; contractor?: string | null; area?: string | null }): string {
  return `${normStr(u.contractorId || u.contractor || 'no-contractor')}::${normStr(u.area || 'no-area')}`;
}

function buildRotatingPoolContextForUser(
  user: { id: string; contractorId?: string | null; contractor?: string | null; area?: string | null },
  allUsers?: any[],
  policies?: StaffLeaveRolePolicy[]
): { memberIndex: number; poolSize: number } {
  if (!Array.isArray(allUsers) || allUsers.length === 0) {
    return { memberIndex: 0, poolSize: 1 };
  }
  const schedulableRoles = new Set<string>(
    (policies && policies.length > 0 ? policies : DEFAULT_STAFF_LEAVE_ROLE_POLICIES)
      .filter(p => p.isLeaveEnabled && p.canBeScheduled)
      .map(p => normStr(p.roleCode))
  );
  const targetPoolKey = getPoolKeyForStaff(user);
  const poolMembers = allUsers
    .filter(
      u =>
        u &&
        u.active !== false &&
        !u.isDeleted &&
        schedulableRoles.has(normStr(u.role)) &&
        getPoolKeyForStaff(u) === targetPoolKey
    )
    .sort((a, b) => {
      const cmp = String(a.name || a.username || a.id).localeCompare(String(b.name || b.username || b.id), 'id-ID');
      return cmp !== 0 ? cmp : String(a.id).localeCompare(String(b.id));
    });
  if (poolMembers.length === 0) {
    return { memberIndex: 0, poolSize: 1 };
  }
  const idx = poolMembers.findIndex(m => m.id === user.id);
  return {
    memberIndex: idx >= 0 ? idx : 0,
    poolSize: poolMembers.length
  };
}

async function getAutoOffDatesForUserRange(
  ctx: LeaveBackendContext,
  userId: string,
  startDate: string,
  endDate: string
): Promise<Set<string>> {
  const result = new Set<string>();
  if (!userId || !isValidWibDate(startDate) || !isValidWibDate(endDate)) return result;
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return result;
    const { data, error } = await client
      .from('staff_work_schedules')
      .select('schedule_date')
      .eq('user_id', userId)
      .eq('status', 'APPROVED')
      .eq('source', 'auto')
      .eq('leave_type', 'LIBUR')
      .gte('schedule_date', startDate)
      .lte('schedule_date', endDate);
    if (!error && Array.isArray(data)) {
      for (const r of data) {
        if (r.schedule_date) result.add(String(r.schedule_date));
      }
    }
    return result;
  }
  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    for (const s of ctx.localWorkSchedules!) {
      if (
        s.userId === userId &&
        s.status === 'APPROVED' &&
        s.source === 'auto' &&
        s.leaveType === 'LIBUR' &&
        s.scheduleDate >= startDate &&
        s.scheduleDate <= endDate
      ) {
        result.add(s.scheduleDate);
      }
    }
  }
  return result;
}

/**
 * STRICT QUOTA RULE:
 * - ONLY `leaveType === 'CUTI'` deducts `staff_leave_quotas`.
 * - `SAKIT`, `IZIN`, `LIBUR` NEVER deduct quota (0 days).
 * - Active national holidays (`deductAnnualQuota === false`), published `'auto'` `'LIBUR'`
 *   weekly off-days, and rule-based weekly off-days (both `'fixed'` and `'rotating'`)
 *   are NOT counted as deductible CUTI days.
 */
export function calculateCutiDeductionBreakdown(params: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  user: { id: string; role?: string | null; contractorId?: string | null; contractor?: string | null; area?: string | null };
  rules: StaffLeaveScheduleRule[];
  holidays: StaffNationalHoliday[];
  poolUsers?: any[];
  policies?: StaffLeaveRolePolicy[];
  existingAutoOffDates?: Set<string> | string[];
}): CutiDeductionBreakdown {
  const allDates = enumerateWibDates(params.startDate, params.endDate);
  if (params.leaveType !== 'CUTI') {
    return {
      totalCalendarDays: allDates.length,
      deductibleDays: 0,
      excludedHolidayDates: [],
      excludedWeeklyOffDates: [],
      perYearCounts: {},
      deductibleDates: []
    };
  }

  const rule = resolveRuleForUser(params.rules, params.user);
  const rotatingPool =
    rule.rotationMode === 'rotating'
      ? buildRotatingPoolContextForUser(params.user, params.poolUsers, params.policies)
      : undefined;
  const autoOffSet =
    params.existingAutoOffDates instanceof Set
      ? params.existingAutoOffDates
      : new Set<string>(Array.isArray(params.existingAutoOffDates) ? params.existingAutoOffDates : []);

  const holidayByDate = new Map<string, StaffNationalHoliday>();
  for (const h of params.holidays || []) {
    if (isNationalHolidayApplicableToRole(h, params.user.role) && !h.deductAnnualQuota) {
      holidayByDate.set(h.holidayDate, h);
    }
  }

  const excludedHolidayDates: string[] = [];
  const excludedWeeklyOffDates: string[] = [];
  const deductibleDates: string[] = [];
  const perYearCounts: Record<number, number> = {};

  for (const dateStr of allDates) {
    if (holidayByDate.has(dateStr)) {
      excludedHolidayDates.push(dateStr);
      continue;
    }
    if (
      autoOffSet.has(dateStr) ||
      isFixedWeeklyOffDay(rule, dateStr) ||
      isRotatingWeeklyOffDay(rule, dateStr, rotatingPool)
    ) {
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
    excludedWeeklyOffDates,
    perYearCounts,
    deductibleDates
  };
}

export async function listStaffQuotas(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  filters?: { year?: number; userId?: string; role?: string; contractor?: string; area?: string }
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

  const scopedUsers = (usersRes.data || []).filter(u => {
    if (!u || !u.active) return false;
    if (filters?.userId && u.id !== filters.userId) return false;
    if (filters?.role && normStr(u.role) !== normStr(filters.role)) return false;
    if (actorRole === 'super_admin') {
      if (filters?.contractor && normStr(u.contractor) !== normStr(filters.contractor)) return false;
      if (filters?.area && normStr(u.area) !== normStr(filters.area)) return false;
      return true;
    }
    if (actorRole === 'leader') {
      if (u.id === actor.id) return true;
      return normStr(u.role) === 'installer' && doesStaffScopeMatch(actor, u);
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

    const { data, error } = await client
      .from('staff_leave_quotas')
      .upsert({
        id: existing?.id || deterministicId,
        user_id: cleanUserId,
        quota_year: quotaYear,
        annual_quota_days: annualQuotaDays,
        carry_over_days: carryOverDays,
        adjustment_days: adjustmentDays,
        used_days: currentUsed,
        notes: input.notes !== undefined ? (input.notes ? String(input.notes).trim() : null) : existing?.notes ?? null,
        updated_by_id: actor.id,
        updated_by_name: actorName,
        created_at: existing?.created_at || nowIso,
        updated_at: nowIso
      }, { onConflict: 'user_id,quota_year' })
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
  schedule: StaffWorkSchedule | null;
  nationalHoliday: StaffNationalHoliday | null;
}> {
  if (!userId || !isValidWibDate(dateWIB)) {
    return { schedule: null, nationalHoliday: null };
  }

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return { schedule: null, nationalHoliday: null };

    const [schedRes, holRes] = await Promise.all([
      client
        .from('staff_work_schedules')
        .select('*')
        .eq('user_id', userId)
        .eq('schedule_date', dateWIB)
        .eq('status', 'APPROVED')
        .maybeSingle(),
      client
        .from('staff_national_holidays')
        .select('*')
        .eq('holiday_date', dateWIB)
        .eq('is_active', true)
        .maybeSingle()
    ]);

    if (schedRes.error && isLeaveSchemaMissingError(schedRes.error)) {
      return { schemaMissing: true, schedule: null, nationalHoliday: null };
    }
    const schedule = !schedRes.error && schedRes.data ? mapWorkScheduleRow(schedRes.data) : null;
    let nationalHoliday: StaffNationalHoliday | null = null;
    if (!holRes.error && holRes.data) {
      const mapped = mapHolidayRow(holRes.data);
      if (!userRole || isNationalHolidayApplicableToRole(mapped, userRole)) {
        nationalHoliday = mapped;
      }
    }
    return { schedule, nationalHoliday };
  }

  if (ctx.isLocalJsonModeAllowed) {
    ensureLocalLeaveContainers(ctx);
    const schedule =
      ctx.localWorkSchedules!.find(
        s => s.userId === userId && s.scheduleDate === dateWIB && s.status === 'APPROVED'
      ) || null;
    const rawHoliday =
      ctx.localHolidays!.find(h => h.isActive && h.holidayDate === dateWIB) || null;
    const nationalHoliday =
      rawHoliday && (!userRole || isNationalHolidayApplicableToRole(rawHoliday, userRole))
        ? rawHoliday
        : null;
    return { schedule, nationalHoliday };
  }

  return { schedule: null, nationalHoliday: null };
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
      client
        .from('staff_work_schedules')
        .select('*')
        .in('user_id', userIds)
        .eq('status', 'APPROVED')
        .gte('schedule_date', dateFrom)
        .lte('schedule_date', dateTo),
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

export interface AttendanceLeaveExemptionResult {
  schemaMissing?: boolean;
  isExempt: boolean;
  reason: 'LEAVE_SCHEDULE' | 'NATIONAL_HOLIDAY' | null;
  leaveType: LeaveType | null;
  schedule: StaffWorkSchedule | null;
  nationalHoliday: StaffNationalHoliday | null;
}

export async function getAttendanceLeaveExemptionForDate(
  ctx: LeaveBackendContext,
  userId: string,
  dateWIB: string,
  userRole?: string | null
): Promise<AttendanceLeaveExemptionResult> {
  if (!userId || !isValidWibDate(dateWIB)) {
    return { isExempt: false, reason: null, leaveType: null, schedule: null, nationalHoliday: null };
  }

  const [activeRes, policyRes] = await Promise.all([
    getUserActiveLeaveForDate(ctx, userId, dateWIB, userRole),
    userRole ? getLeaveRolePolicyForRole(ctx, userRole) : Promise.resolve({ success: true, data: null } as ServiceResult<StaffLeaveRolePolicy | null>)
  ]);

  if (activeRes.schemaMissing) {
    return {
      schemaMissing: true,
      isExempt: false,
      reason: null,
      leaveType: null,
      schedule: null,
      nationalHoliday: null
    };
  }

  const exemptPolicyEnabled =
    policyRes.success && policyRes.data
      ? Boolean(policyRes.data.isLeaveEnabled && policyRes.data.exemptAttendanceWhenApproved)
      : true;

  if (activeRes.schedule && exemptPolicyEnabled) {
    return {
      isExempt: true,
      reason: 'LEAVE_SCHEDULE',
      leaveType: activeRes.schedule.leaveType,
      schedule: activeRes.schedule,
      nationalHoliday: activeRes.nationalHoliday
    };
  }

  if (activeRes.nationalHoliday) {
    return {
      isExempt: true,
      reason: 'NATIONAL_HOLIDAY',
      leaveType: null,
      schedule: null,
      nationalHoliday: activeRes.nationalHoliday
    };
  }

  return {
    isExempt: false,
    reason: null,
    leaveType: null,
    schedule: null,
    nationalHoliday: null
  };
}

export async function checkInstallerLeaveConflictForWo(
  ctx: LeaveBackendContext,
  installerId: string,
  targetDateWIB: string
): Promise<{
  hasConflict: boolean;
  schemaMissing?: boolean;
  schedule: StaffWorkSchedule | null;
}> {
  if (!installerId || !isValidWibDate(targetDateWIB)) {
    return { hasConflict: false, schedule: null };
  }
  const activeRes = await getUserActiveLeaveForDate(ctx, installerId, targetDateWIB, 'installer');
  if (activeRes.schemaMissing) {
    return { hasConflict: false, schemaMissing: true, schedule: null };
  }
  if (activeRes.schedule && activeRes.schedule.status === 'APPROVED') {
    return { hasConflict: true, schedule: activeRes.schedule };
  }
  return { hasConflict: false, schedule: null };
}

export async function canRoleOverrideWoLeaveBlock(
  ctx: LeaveBackendContext,
  roleCode?: string | null
): Promise<boolean> {
  const cleanRole = normStr(roleCode);
  if (cleanRole !== 'super_admin') {
    // Only super_admin is permitted to override WO leave block; additionally check dynamic policy if present
    return false;
  }
  const policyRes = await getLeaveRolePolicyForRole(ctx, cleanRole);
  if (!policyRes.success || !policyRes.data) {
    // Pre-migration fallback: super_admin default allows override
    return true;
  }
  return Boolean(policyRes.data.isLeaveEnabled && policyRes.data.canOverrideWoLeaveBlock);
}

export async function getStaffAvailabilityList(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  filters: {
    date?: string;
    role?: string;
    contractor?: string;
    area?: string;
  }
): Promise<ServiceResult<{
  dateWIB: string;
  nationalHoliday: StaffNationalHoliday | null;
  staff: Array<{
    userId: string;
    name: string;
    username: string;
    role: string;
    contractorId: string | null;
    contractor: string;
    area: string;
    isAvailable: boolean;
    leaveType: LeaveType | null;
    leaveScheduleId: string | null;
    leaveNotes: string | null;
  }>;
}>> {
  const dateWIB = filters.date && isValidWibDate(filters.date) ? filters.date : getJakartaDateWib();
  const actorRole = normStr(actor.role);
  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;

  const scopedUsers = (usersRes.data || []).filter(u => {
    if (!u.active) return false;
    if (filters.role && normStr(u.role) !== normStr(filters.role)) return false;
    if (actorRole === 'super_admin') {
      if (filters.contractor && normStr(u.contractor) !== normStr(filters.contractor)) return false;
      if (filters.area && normStr(u.area) !== normStr(filters.area)) return false;
      return true;
    }
    if (actorRole === 'leader') {
      if (u.id === actor.id) return true;
      return normStr(u.role) === 'installer' && doesStaffScopeMatch(actor, u);
    }
    if (actorRole === 'dispatch') {
      if (filters.contractor && normStr(u.contractor) !== normStr(filters.contractor)) return false;
      if (filters.area && normStr(u.area) !== normStr(filters.area)) return false;
      return true;
    }
    return u.id === actor.id;
  });

  const rangeData = await getLeaveSchedulesMapForRange(
    ctx,
    scopedUsers.map(u => u.id),
    dateWIB,
    dateWIB
  );
  const schedByUser = new Map<string, StaffWorkSchedule>();
  for (const s of rangeData.schedules) {
    schedByUser.set(s.userId, s);
  }

  const holiday = rangeData.holidays.find(h => h.isActive && h.holidayDate === dateWIB) || null;
  const staff = scopedUsers
    .map(u => {
      const sched = schedByUser.get(u.id) || null;
      return {
        userId: u.id,
        name: u.name,
        username: u.username,
        role: u.role,
        contractorId: u.contractorId || null,
        contractor: String(u.contractor || ''),
        area: String(u.area || ''),
        isAvailable: !sched,
        leaveType: sched ? sched.leaveType : null,
        leaveScheduleId: sched ? sched.id : null,
        leaveNotes: sched?.notes ?? null
      };
    })
    .sort((a, b) => {
      if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1;
      return a.name.localeCompare(b.name, 'id-ID');
    });

  return {
    success: true,
    data: {
      dateWIB,
      nationalHoliday: holiday,
      staff
    }
  };
}

// ------------------------------------------------------------------------------
// 7. LEAVE REQUESTS, APPROVALS, REJECTION, CANCELLATION & DIRECT SCHEDULES
// ------------------------------------------------------------------------------

function mapRpcErrorStatus(code?: string): number {
  switch (code) {
    case 'NOT_FOUND':
    case 'ACTOR_NOT_FOUND_OR_INACTIVE':
    case 'TARGET_USER_NOT_FOUND':
    case 'TARGET_USER_NOT_FOUND_OR_INACTIVE':
      return 404;
    case 'SELF_APPROVAL_FORBIDDEN':
    case 'SELF_CANCEL_APPROVED_FORBIDDEN':
    case 'APPROVER_NOT_AUTHORIZED':
    case 'TARGET_ROLE_OUT_OF_POLICY':
    case 'OUT_OF_APPROVER_SCOPE':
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
    case 'TARGET_USER_INACTIVE_OR_LOCKED':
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

  const scoped = rows.filter(r => {
    if (actorRole === 'super_admin') {
      if (filters?.contractor && normStr(r.contractorSnapshot) !== normStr(filters.contractor)) return false;
      if (filters?.area && normStr(r.areaSnapshot) !== normStr(filters.area)) return false;
      return true;
    }
    if (actorRole === 'leader') {
      if (r.userId === actor.id) return true;
      return normStr(r.userRoleSnapshot) === 'installer' && doesStaffScopeMatch(actor, {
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
    role?: string;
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
  const userRoleMap = new Map<string, string>();
  for (const u of usersRes.data || []) userRoleMap.set(u.id, normStr(u.role));

  const scopedSchedules = schedules.filter(s => {
    const targetRole = userRoleMap.get(s.userId) || 'installer';
    if (filters?.role && targetRole !== normStr(filters.role)) return false;
    if (actorRole === 'super_admin') {
      if (filters?.contractor && normStr(s.contractorSnapshot) !== normStr(filters.contractor)) return false;
      if (filters?.area && normStr(s.areaSnapshot) !== normStr(filters.area)) return false;
      return true;
    }
    if (actorRole === 'leader') {
      if (s.userId === actor.id) return true;
      return targetRole === 'installer' && doesStaffScopeMatch(actor, {
        contractorId: s.contractorIdSnapshot,
        contractor: s.contractorSnapshot,
        area: s.areaSnapshot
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
): Promise<ServiceResult<{
  request: StaffLeaveRequest;
  quotaBreakdown: CutiDeductionBreakdown;
  deductionBreakdown: CutiDeductionBreakdown;
  schedules: StaffWorkSchedule[];
  autoApproved: boolean;
}>> {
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

  // Check conflicts against existing APPROVED manual schedules (auto off-days will be superseded) or PENDING requests
  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
    const [schedConflictRes, pendingConflictRes] = await Promise.all([
      client
        .from('staff_work_schedules')
        .select('*')
        .eq('user_id', actorUser.id)
        .eq('status', 'APPROVED')
        .neq('source', 'auto')
        .gte('schedule_date', startDate)
        .lte('schedule_date', endDate)
        .limit(1),
      client
        .from('staff_leave_requests')
        .select('id, start_date, end_date, leave_type')
        .eq('user_id', actorUser.id)
        .eq('status', 'PENDING')
        .lte('start_date', endDate)
        .gte('end_date', startDate)
        .limit(1)
    ]);
    if (schedConflictRes.error && isLeaveSchemaMissingError(schedConflictRes.error)) return schemaNotInitializedResult();
    if (schedConflictRes.data && schedConflictRes.data.length > 0) {
      const c = schedConflictRes.data[0];
      return {
        success: false,
        statusCode: 409,
        code: 'SCHEDULE_DATE_CONFLICT',
        error: `Anda sudah memiliki jadwal ${c.leave_type} yang disetujui pada tanggal ${c.schedule_date}.`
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
    const schedConflict = ctx.localWorkSchedules!.find(
      s => s.userId === actorUser.id && s.status === 'APPROVED' && s.source !== 'auto' && s.scheduleDate >= startDate && s.scheduleDate <= endDate
    );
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

  // Compute CUTI-only quota breakdown (SAKIT/IZIN/LIBUR = 0; holidays, 'auto' off-days & fixed/rotating weekly off-days excluded)
  const [rulesRes, holRes, policiesRes, existingAutoOffDates] = await Promise.all([
    listScheduleRules(ctx),
    listNationalHolidays(ctx, { dateFrom: startDate, dateTo: endDate }),
    leaveType === 'CUTI' ? listLeaveRolePolicies(ctx) : Promise.resolve({ success: true, data: [] } as ServiceResult<StaffLeaveRolePolicy[]>),
    leaveType === 'CUTI' ? getAutoOffDatesForUserRange(ctx, actorUser.id, startDate, endDate) : Promise.resolve(new Set<string>())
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
    poolUsers: usersRes.data || [],
    policies: policiesRes.success ? (policiesRes.data || []) : [],
    existingAutoOffDates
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

    let finalRequest = mapLeaveRequestRow(data);
    let expandedSchedules: StaffWorkSchedule[] = [];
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
      expandedSchedules = approveRes.data.schedules || [];
    } else {
      await notifyScopedApproversOnPendingRequest(ctx, finalRequest, actor);
    }
    return {
      success: true,
      data: {
        request: finalRequest,
        quotaBreakdown: breakdown,
        deductionBreakdown: breakdown,
        schedules: expandedSchedules,
        autoApproved: Boolean(finalRequest.autoApproved)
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
        quotaBreakdown: breakdown,
        deductionBreakdown: breakdown,
        schedules: approveRes.data.schedules || [],
        autoApproved: Boolean(approveRes.data.request.autoApproved)
      }
    };
  }

  ctx.saveLocalDb?.();
  await notifyScopedApproversOnPendingRequest(ctx, newReq, actor);
  return {
    success: true,
    data: {
      request: newReq,
      quotaBreakdown: breakdown,
      deductionBreakdown: breakdown,
      schedules: [],
      autoApproved: false
    }
  };
}

export async function approveLeaveRequest(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  requestId: string
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaDeductedDays: number; schedules: StaffWorkSchedule[] }>> {
  const cleanId = String(requestId || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID pengajuan wajib diisi.' };

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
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
    const { data: schedRows } = await client
      .from('staff_work_schedules')
      .select('*')
      .eq('request_id', approvedReq.id)
      .order('schedule_date', { ascending: true });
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
        quotaDeductedDays: Number(payload.quotaDeductedDays ?? approvedReq.quotaDeductedDays ?? 0),
        schedules: (schedRows || []).map(mapWorkScheduleRow)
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

  const rawTarget = (ctx.localUsers || []).find(u => u && u.id === reqRow.userId);
  if (!rawTarget) {
    return { success: false, statusCode: 404, code: 'TARGET_USER_NOT_FOUND', error: 'Akun staff target tidak ditemukan.' };
  }
  if (Boolean(rawTarget.isDeleted ?? rawTarget.is_deleted)) {
    return { success: false, statusCode: 409, code: 'TARGET_USER_DELETED', error: 'Akun staff target sudah dihapus (soft-deleted).' };
  }
  if (!isUserActiveAndUnlockedRaw(rawTarget)) {
    return {
      success: false,
      statusCode: 409,
      code: 'TARGET_USER_INACTIVE_OR_LOCKED',
      error: 'Pengajuan tidak dapat disetujui karena akun staff target nonaktif atau sedang terkunci.'
    };
  }
  const targetUser = (usersRes.data || []).find(u => u.id === reqRow.userId) || rawTarget;

  const isSelf = reqRow.userId === actorUser.id;
  if (isSelf) {
    if (!actorPolicy.autoApproveOwnRequest) {
      return { success: false, statusCode: 403, code: 'SELF_APPROVAL_FORBIDDEN', error: 'Tidak diperbolehkan menyetujui pengajuan sendiri.' };
    }
  } else {
    if (!actorPolicy.canApproveSubordinates || actorPolicy.approverScope === 'none') {
      return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Role tidak berwenang menyetujui pengajuan staff lain.' };
    }
    if (!actorPolicy.targetRoles.some(r => normStr(r) === normStr(targetUser.role))) {
      return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Target role di luar kebijakan approver.' };
    }
    if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, targetUser)) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
    }
  }

  // Manual requests supersede 'auto' weekly off schedules; only manual APPROVED schedules reject 409.
  const conflict = ctx.localWorkSchedules!.find(
    s =>
      s.userId === reqRow.userId &&
      s.status === 'APPROVED' &&
      s.scheduleDate >= reqRow.startDate &&
      s.scheduleDate <= reqRow.endDate &&
      (reqRow.entrySource === 'auto' || s.source !== 'auto')
  );
  if (conflict) {
    return {
      success: false,
      statusCode: 409,
      code: 'SCHEDULE_DATE_CONFLICT',
      error: `Staff sudah memiliki jadwal ${conflict.leaveType} yang disetujui pada tanggal ${conflict.scheduleDate}.`
    };
  }

  const [rulesRes, holidaysRes, policiesRes, existingAutoOffDates] = await Promise.all([
    listScheduleRules(ctx),
    listNationalHolidays(ctx, { dateFrom: reqRow.startDate, dateTo: reqRow.endDate }),
    reqRow.leaveType === 'CUTI' ? listLeaveRolePolicies(ctx) : Promise.resolve({ success: true, data: [] } as ServiceResult<StaffLeaveRolePolicy[]>),
    reqRow.leaveType === 'CUTI' ? getAutoOffDatesForUserRange(ctx, reqRow.userId, reqRow.startDate, reqRow.endDate) : Promise.resolve(new Set<string>())
  ]);
  const rules = rulesRes.data || [];
  const holidays = holidaysRes.data || [];
  const breakdown = calculateCutiDeductionBreakdown({
    leaveType: reqRow.leaveType,
    startDate: reqRow.startDate,
    endDate: reqRow.endDate,
    user: targetUser,
    rules,
    holidays,
    poolUsers: usersRes.data || [],
    policies: policiesRes.success ? (policiesRes.data || []) : [],
    existingAutoOffDates
  });

  const nowIso = new Date().toISOString();
  const targetPol = (await getLeaveRolePolicyForRole(ctx, targetUser.role)).data;
  const targetDefaultQuota = targetPol?.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA;

  if (reqRow.leaveType === 'CUTI' && breakdown.deductibleDays > 0) {
    // PASS 1: Validate quota across ALL affected years before mutating anything (zero partial deduction).
    const yearEntries = Object.entries(breakdown.perYearCounts)
      .map(([yrStr, needed]) => [Number(yrStr), Number(needed)] as const)
      .filter(([, needed]) => needed > 0)
      .sort((a, b) => a[0] - b[0]);

    for (const [qYear, needed] of yearEntries) {
      const existingQ = ctx.localQuotas!.find(q => q.userId === reqRow.userId && q.quotaYear === qYear);
      const available = existingQ
        ? existingQ.annualQuotaDays + existingQ.carryOverDays + existingQ.adjustmentDays - existingQ.usedDays
        : targetDefaultQuota;
      if (available < needed) {
        return {
          success: false,
          statusCode: 409,
          code: 'INSUFFICIENT_LEAVE_QUOTA',
          error: `Sisa kuota CUTI tahun ${qYear} tidak mencukupi (tersisa ${Math.max(0, available)} hari, dibutuhkan ${needed} hari kerja).`,
          details: { quotaYear: qYear, remainingDays: Math.max(0, available), requiredDays: needed }
        };
      }
    }

    // PASS 2: All years validated; commit deductions across every affected year.
    for (const [qYear, needed] of yearEntries) {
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

  // Supersede overlapping auto-generated off-days after Pass 1 validation succeeds.
  if (reqRow.entrySource !== 'auto') {
    const supersededParentReqIds = new Set<string>();
    for (const s of ctx.localWorkSchedules!) {
      if (
        s.userId === reqRow.userId &&
        s.status === 'APPROVED' &&
        s.source === 'auto' &&
        s.scheduleDate >= reqRow.startDate &&
        s.scheduleDate <= reqRow.endDate
      ) {
        s.status = 'SUPERSEDED';
        s.deductsQuota = false;
        s.supersededByRequestId = reqRow.id;
        s.updatedAt = nowIso;
        supersededParentReqIds.add(s.requestId);
      }
    }
    for (const autoReqId of supersededParentReqIds) {
      const parentReq = ctx.localLeaveRequests!.find(r => r.id === autoReqId && r.entrySource === 'auto' && r.status === 'APPROVED');
      if (parentReq) {
        const hasRemainingApproved = ctx.localWorkSchedules!.some(s => s.requestId === autoReqId && s.status === 'APPROVED');
        if (!hasRemainingApproved) {
          parentReq.status = 'CANCELLED';
          parentReq.cancellationReason = `Digantikan oleh jadwal/pengajuan manual (${reqRow.id}).`;
          parentReq.cancelledById = actorUser.id;
          parentReq.cancelledByName = actorUser.name;
          parentReq.cancelledByRole = actorUser.role;
          parentReq.cancelledAt = nowIso;
          parentReq.updatedAt = nowIso;
        }
      }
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
  const src: 'leave_request' | 'leader_schedule' | 'admin_schedule' | 'auto' =
    reqRow.entrySource === 'leader_schedule' || reqRow.entrySource === 'admin_schedule' || reqRow.entrySource === 'auto'
      ? reqRow.entrySource
      : 'leave_request';

  const createdSchedules: StaffWorkSchedule[] = [];
  for (const day of enumerateWibDates(reqRow.startDate, reqRow.endDate)) {
    const schedId = `sws_${crypto.createHash('md5').update(`${reqRow.id}:${day}`).digest('hex').slice(0, 20)}`;
    const schedRow: StaffWorkSchedule = {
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
    };
    ctx.localWorkSchedules!.push(schedRow);
    createdSchedules.push(schedRow);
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

  return { success: true, data: { request: reqRow, quotaDeductedDays: breakdown.deductibleDays, schedules: createdSchedules } };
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
  },
  options?: { internalAutoSource?: boolean }
): Promise<ServiceResult<{
  request: StaffLeaveRequest;
  quotaDeductedDays: number;
  schedules: StaffWorkSchedule[];
  deductionBreakdown?: CutiDeductionBreakdown;
}>> {
  const targetUserId = String(input.targetUserId || '').trim();
  const leaveType = String(input.leaveType || '').trim().toUpperCase() as LeaveType;
  const startDate = String(input.startDate || '').trim();
  const endDate = String(input.endDate || startDate).trim();
  const reason = String(input.reason || '').trim();

  if (!targetUserId) return { success: false, statusCode: 400, code: 'INVALID_TARGET_USER', error: 'Target staff wajib dipilih.' };
  if (!VALID_LEAVE_TYPES.has(leaveType)) return { success: false, statusCode: 400, code: 'INVALID_LEAVE_TYPE', error: 'Tipe jadwal tidak valid.' };
  if (options?.internalAutoSource && leaveType !== 'LIBUR') {
    return { success: false, statusCode: 400, code: 'AUTO_GENERATE_LIBUR_ONLY', error: 'Penjadwalan otomatis hanya menerbitkan tipe LIBUR.' };
  }
  if (!isValidWibDate(startDate) || !isValidWibDate(endDate) || endDate < startDate) {
    return { success: false, statusCode: 400, code: 'INVALID_DATE_RANGE', error: 'Rentang tanggal tidak valid (YYYY-MM-DD).' };
  }
  const dates = enumerateWibDates(startDate, endDate);
  if (dates.length - 1 > MAX_LEAVE_SPAN_DAYS) {
    return { success: false, statusCode: 400, code: 'DATE_RANGE_TOO_LONG', error: `Rentang jadwal maksimal ${MAX_LEAVE_SPAN_DAYS + 1} hari.` };
  }
  if (!reason) return { success: false, statusCode: 400, code: 'INVALID_REASON', error: 'Alasan jadwal wajib diisi.' };

  const actorRole = normStr(actor.role);
  const entrySource: 'leader_schedule' | 'admin_schedule' | 'auto' = options?.internalAutoSource
    ? 'auto'
    : actorRole === 'super_admin'
    ? 'admin_schedule'
    : 'leader_schedule';
  const reqId = `slr_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;

  const usersRes = await fetchActiveUsers(ctx);
  if (!usersRes.success) return usersRes as any;
  const targetUser = (usersRes.data || []).find(u => u.id === targetUserId && u.active);
  if (!targetUser) {
    return { success: false, statusCode: 404, code: 'TARGET_USER_NOT_FOUND_OR_INACTIVE', error: 'Target staff tidak ditemukan, nonaktif, atau sedang terkunci.' };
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
      p_actor_id: actor.id,
      p_actor_name: actor.name || actor.username || null,
      p_actor_role: actor.role,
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
    const { data: schedRows } = await client
      .from('staff_work_schedules')
      .select('*')
      .eq('request_id', savedReq.id)
      .order('schedule_date', { ascending: true });
    if (savedReq.userId !== actor.id) {
      await createStaffNotification(ctx, {
        userId: savedReq.userId,
        notificationType: 'staff_schedule_assigned',
        severity: 'info',
        title: `Jadwal ${savedReq.leaveType} Ditetapkan`,
        message: `${actor.name || actor.role} menetapkan jadwal ${savedReq.leaveType} untuk Anda tanggal ${savedReq.startDate} s.d. ${savedReq.endDate}.`,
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
        quotaDeductedDays: Number(payload.quotaDeductedDays ?? savedReq.quotaDeductedDays ?? 0),
        schedules: (schedRows || []).map(mapWorkScheduleRow)
      }
    };
  }

  // Local / Test mode (mirrors morajaws_create_direct_staff_schedule_tx)
  if (!ctx.isLocalJsonModeAllowed) return dbUnavailableResult();
  ensureLocalLeaveContainers(ctx);

  const actorUser = (usersRes.data || []).find(u => u.id === actor.id && u.active);
  if (!actorUser) {
    return { success: false, statusCode: 404, code: 'ACTOR_NOT_FOUND_OR_INACTIVE', error: 'Akun operator tidak aktif atau sedang terkunci.' };
  }
  const actorPolicy = (await getLeaveRolePolicyForRole(ctx, actorUser.role)).data;
  const targetPolicy = (await getLeaveRolePolicyForRole(ctx, targetUser.role)).data;
  if (!actorPolicy || !actorPolicy.isLeaveEnabled) {
    return { success: false, statusCode: 403, code: 'ROLE_POLICY_DISABLED', error: 'Kebijakan role operator tidak aktif.' };
  }
  if (!targetPolicy || !targetPolicy.isLeaveEnabled || !targetPolicy.canBeScheduled) {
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
    if (!actorPolicy.targetRoles.some(r => normStr(r) === normStr(targetUser.role))) {
      return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role target di luar kebijakan.' };
    }
    if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, targetUser)) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff berada di luar cakupan kontraktor/area Anda.' };
    }
  }

  // 'auto' generator NEVER overwrites ANY existing APPROVED schedule (manual or auto).
  // Manual direct schedules supersede 'auto' rows, while manual APPROVED schedules reject 409.
  const conflict = ctx.localWorkSchedules!.find(
    s =>
      s.userId === targetUser.id &&
      s.status === 'APPROVED' &&
      s.scheduleDate >= startDate &&
      s.scheduleDate <= endDate &&
      (entrySource === 'auto' || s.source !== 'auto')
  );
  if (conflict) {
    return {
      success: false,
      statusCode: 409,
      code: 'SCHEDULE_DATE_CONFLICT',
      error: `Staff sudah memiliki jadwal ${conflict.leaveType} yang disetujui pada tanggal ${conflict.scheduleDate}.`
    };
  }

  const [rulesRes, holidaysRes, policiesRes, existingAutoOffDates] = await Promise.all([
    listScheduleRules(ctx),
    listNationalHolidays(ctx, { dateFrom: startDate, dateTo: endDate }),
    leaveType === 'CUTI' ? listLeaveRolePolicies(ctx) : Promise.resolve({ success: true, data: [] } as ServiceResult<StaffLeaveRolePolicy[]>),
    leaveType === 'CUTI' ? getAutoOffDatesForUserRange(ctx, targetUser.id, startDate, endDate) : Promise.resolve(new Set<string>())
  ]);
  const rules = rulesRes.data || [];
  const holidays = holidaysRes.data || [];
  const breakdown = calculateCutiDeductionBreakdown({
    leaveType,
    startDate,
    endDate,
    user: targetUser,
    rules,
    holidays,
    poolUsers: usersRes.data || [],
    policies: policiesRes.success ? (policiesRes.data || []) : [],
    existingAutoOffDates
  });

  const nowIso = new Date().toISOString();
  if (leaveType === 'CUTI' && breakdown.deductibleDays > 0) {
    const defaultQ = targetPolicy.annualLeaveQuotaDays ?? DEFAULT_ANNUAL_CUTI_QUOTA;
    const yearEntries = Object.entries(breakdown.perYearCounts)
      .map(([yrStr, needed]) => [Number(yrStr), Number(needed)] as const)
      .filter(([, needed]) => needed > 0)
      .sort((a, b) => a[0] - b[0]);

    // PASS 1: Validate ALL affected years before mutating any quota row.
    for (const [qYear, needed] of yearEntries) {
      const existingQ = ctx.localQuotas!.find(q => q.userId === targetUser.id && q.quotaYear === qYear);
      const available = existingQ
        ? existingQ.annualQuotaDays + existingQ.carryOverDays + existingQ.adjustmentDays - existingQ.usedDays
        : defaultQ;
      if (available < needed) {
        return {
          success: false,
          statusCode: 409,
          code: 'INSUFFICIENT_LEAVE_QUOTA',
          error: `Sisa kuota CUTI tahun ${qYear} tidak mencukupi (tersisa ${Math.max(0, available)} hari, dibutuhkan ${needed} hari kerja).`,
          details: { quotaYear: qYear, remainingDays: Math.max(0, available), requiredDays: needed }
        };
      }
    }

    // PASS 2: All years validated; commit deductions across every affected year.
    for (const [qYear, needed] of yearEntries) {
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

  // Manual direct schedules supersede overlapping auto-generated off-days after quota validation passes.
  if (entrySource !== 'auto') {
    const supersededParentReqIds = new Set<string>();
    for (const s of ctx.localWorkSchedules!) {
      if (
        s.userId === targetUser.id &&
        s.status === 'APPROVED' &&
        s.source === 'auto' &&
        s.scheduleDate >= startDate &&
        s.scheduleDate <= endDate
      ) {
        s.status = 'SUPERSEDED';
        s.deductsQuota = false;
        s.supersededByRequestId = reqId;
        s.updatedAt = nowIso;
        supersededParentReqIds.add(s.requestId);
      }
    }
    for (const autoReqId of supersededParentReqIds) {
      const parentReq = ctx.localLeaveRequests!.find(r => r.id === autoReqId && r.entrySource === 'auto' && r.status === 'APPROVED');
      if (parentReq) {
        const hasRemainingApproved = ctx.localWorkSchedules!.some(s => s.requestId === autoReqId && s.status === 'APPROVED');
        if (!hasRemainingApproved) {
          parentReq.status = 'CANCELLED';
          parentReq.cancellationReason = `Digantikan oleh jadwal langsung (${reqId}).`;
          parentReq.cancelledById = actorUser.id;
          parentReq.cancelledByName = actorUser.name;
          parentReq.cancelledByRole = actorUser.role;
          parentReq.cancelledAt = nowIso;
          parentReq.updatedAt = nowIso;
        }
      }
    }
  }

  const deductSet = new Set(breakdown.deductibleDates);
  const createdSchedules: StaffWorkSchedule[] = [];
  for (const day of dates) {
    const schedRow: StaffWorkSchedule = {
      id: `sws_${crypto.createHash('md5').update(`${reqId}:${day}`).digest('hex').slice(0, 20)}`,
      requestId: reqId,
      userId: targetUser.id,
      scheduleDate: day,
      leaveType,
      deductsQuota: leaveType === 'CUTI' && deductSet.has(day),
      status: 'APPROVED',
      source: entrySource,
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
    };
    ctx.localWorkSchedules!.push(schedRow);
    createdSchedules.push(schedRow);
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

  return {
    success: true,
    data: {
      request: newReq,
      quotaDeductedDays: breakdown.deductibleDays,
      schedules: createdSchedules,
      deductionBreakdown: breakdown
    }
  };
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
): Promise<ServiceResult<{ request: StaffLeaveRequest; quotaRefundedDays: number }>> {
  const cleanId = String(requestId || '').trim();
  if (!cleanId) return { success: false, statusCode: 400, code: 'INVALID_ID', error: 'ID pengajuan/jadwal wajib diisi.' };

  if (ctx.isSupabaseMode) {
    const client = getSupabaseBackendClient();
    if (!client) return dbUnavailableResult();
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
        quotaRefundedDays: Number(payload.quotaRefundedDays ?? 0)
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
    if (!actorPolicy.targetRoles.some(r => normStr(r) === normStr(targetUser.role))) {
      return { success: false, statusCode: 403, code: 'TARGET_ROLE_OUT_OF_POLICY', error: 'Role target di luar kebijakan.' };
    }
    if (actorPolicy.approverScope === 'contractor_area' && !doesStaffScopeMatch(actorUser, targetUser)) {
      return { success: false, statusCode: 403, code: 'OUT_OF_APPROVER_SCOPE', error: 'Target staff di luar cakupan kontraktor/area approver.' };
    }
  }

  const nowIso = new Date().toISOString();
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
      message: `Jadwal ${reqRow.leaveType} tanggal ${reqRow.startDate} s.d. ${reqRow.endDate} dibatalkan oleh ${actorUser.name}.${reason ? ` Alasan: ${reason}` : ''}`,
      targetTab: 'leave_management',
      entityType: 'staff_leave_request',
      entityId: reqRow.id,
      actor,
      dedupeKey: `leave_cancelled:${reqRow.id}:${reqRow.userId}`
    });
  }

  return { success: true, data: { request: reqRow, quotaRefundedDays: refunded } };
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
  activeAfterAssign: number;
  offOnDateAfterAssign: number;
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
}

export async function previewAutoGenerateSchedules(
  ctx: LeaveBackendContext,
  actor: LeaveActor,
  input: {
    startDate?: string;
    endDate?: string;
    dateFrom?: string;
    dateTo?: string;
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

  const startDate = String(input.startDate || input.dateFrom || '').trim();
  const endDate = String(input.endDate || input.dateTo || startDate).trim();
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

  const actorPolicy = (policiesRes.data || []).find(p => normStr(p.roleCode) === actorRole);
  if (!actorPolicy || !actorPolicy.isLeaveEnabled || !actorPolicy.canApproveSubordinates) {
    return { success: false, statusCode: 403, code: 'APPROVER_NOT_AUTHORIZED', error: 'Kebijakan role tidak mengizinkan penjadwalan otomatis.' };
  }

  const schedulableRoles = new Set(
    (policiesRes.data || [])
      .filter(p => p.isLeaveEnabled && p.canBeScheduled && actorPolicy.targetRoles.some(tr => normStr(tr) === normStr(p.roleCode)))
      .map(p => normStr(p.roleCode))
  );

  // Leader cannot target roles outside policy or outside contractor+area scope
  const requestedUserIdSet = Array.isArray(input.userIds) && input.userIds.length > 0 ? new Set(input.userIds.map(String)) : null;

  const candidateStaff = (usersRes.data || [])
    .filter(u => {
      if (!u.active) return false;
      if (!schedulableRoles.has(normStr(u.role))) return false;
      if (requestedUserIdSet && !requestedUserIdSet.has(u.id)) return false;
      if (input.roleFilter && normStr(u.role) !== normStr(input.roleFilter)) return false;
      if (actorRole === 'leader') {
        if (!doesStaffScopeMatch(actor, u)) return false;
      } else {
        if (input.contractorId || input.contractor) {
          if (!doesContractorScopeMatch({
            userContractorId: input.contractorId,
            userContractorName: input.contractor,
            targetContractorId: u.contractorId,
            targetContractorName: u.contractor
          })) return false;
        }
        if (input.area && !doesAreaScopeMatch(input.area, u.area || '')) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const cmp = a.name.localeCompare(b.name, 'id-ID');
      return cmp !== 0 ? cmp : String(a.id).localeCompare(String(b.id));
    });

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
        warnings: []
      }
    };
  }

  const rules = rulesRes.data || [];
  const explicitRule = input.ruleId ? rules.find(r => r.id === input.ruleId) : undefined;
  const holidays = holRes.success ? (holRes.data || []) : [];

  const existingRange = await getLeaveSchedulesMapForRange(
    ctx,
    candidateStaff.map(u => u.id),
    startDate,
    endDate
  );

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

  for (const dateStr of allDates) {
    const dow = getWibWeekday(dateStr);
    const dayIdx = getWibDayIndex(dateStr);
    const holidayOnDate = holidayByDate.get(dateStr);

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

      if (weeklyOffDays <= 0) continue;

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

        const currentOff = offCountByPoolDate.get(`${poolKey}::${dateStr}`) || 0;
        const nextOff = currentOff + 1;
        const remainingActive = members.length - nextOff;

        if (nextOff > maxConcurrentOff) {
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
          activeAfterAssign: remainingActive,
          offOnDateAfterAssign: nextOff
        });
      }
    }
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
      warnings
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
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { success: false, statusCode: 400, code: 'EMPTY_SCHEDULE_ITEMS', error: 'Daftar jadwal yang akan dipublikasikan kosong.' };
  }
  if (input.items.length > 500) {
    return { success: false, statusCode: 400, code: 'TOO_MANY_ITEMS', error: 'Maksimal 500 entri jadwal dalam satu publikasi.' };
  }

  const batchId = `autosh_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const published: StaffLeaveRequest[] = [];
  const skipped: Array<{ userId: string; scheduleDate: string; code?: string; error: string }> = [];

  for (const item of input.items) {
    const uid = String(item.userId || '').trim();
    const dt = String(item.scheduleDate || '').trim();
    const lType = String(item.leaveType || 'LIBUR').trim().toUpperCase();
    if (lType !== 'LIBUR') {
      skipped.push({ userId: uid, scheduleDate: dt, code: 'AUTO_GENERATE_LIBUR_ONLY', error: 'Auto-generate jadwal hanya menerbitkan tipe LIBUR.' });
      continue;
    }
    const reason = (item.notes && String(item.notes).trim()) || input.batchNote || `Jadwal libur otomatis (${batchId})`;
    const res = await createDirectStaffSchedule(
      ctx,
      actor,
      {
        targetUserId: uid,
        leaveType: 'LIBUR',
        startDate: dt,
        endDate: dt,
        reason,
        metadata: { autoGenerated: true, batchId }
      },
      { internalAutoSource: true }
    );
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
