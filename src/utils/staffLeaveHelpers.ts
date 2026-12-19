import type {
  CalendarGridCell,
  CoverageAlertItem,
  CutiDeductionBreakdown,
  InstallerLeaveConflictDetails,
  LeaveType,
  StaffLeaveScheduleRule,
  StaffNationalHoliday,
  StaffNotification,
  StaffWorkSchedule
} from '../types/staffLeave';

const WIB_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function norm(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function getTodayWibDateClient(now: Date | number = new Date()): string {
  const ms = typeof now === 'number' ? now : now.getTime();
  const wib = new Date(ms + 7 * 3600_000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWibWeekdayClient(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function enumerateWibDatesClient(startDate: string, endDate: string): string[] {
  if (!WIB_DATE_RE.test(startDate) || !WIB_DATE_RE.test(endDate) || endDate < startDate) {
    return [];
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  let cur = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  const out: string[] = [];
  let guard = 0;
  while (cur <= end && guard < 120) {
    const dt = new Date(cur);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cur += 86_400_000;
    guard += 1;
  }
  return out;
}

const DEFAULT_CLIENT_RULE: StaffLeaveScheduleRule = {
  id: 'default-global',
  ruleName: 'Default Global',
  scopeType: 'global',
  weeklyOffDays: 1,
  rotationMode: 'rotating',
  fixedWeekdays: [0],
  rotationCycleDays: 7,
  minActiveStaff: 1,
  maxConcurrentOff: 2,
  respectNationalHolidays: true,
  isActive: true,
  priority: 100
};

export function resolveRuleForStaffClient(
  rules: StaffLeaveScheduleRule[],
  user: { role?: string | null; contractorId?: string | null; contractor?: string | null; area?: string | null }
): StaffLeaveScheduleRule {
  const active = (rules || [])
    .filter(r => r.isActive)
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
  const roleNorm = norm(user.role);
  const contrNorm = norm(user.contractor);
  const contrIdNorm = norm(user.contractorId);
  const areaNorm = norm(user.area);

  for (const r of active) {
    if (r.scopeType === 'contractor_area') {
      const matchContr =
        (contrIdNorm && norm(r.contractorId) === contrIdNorm) ||
        (contrNorm && norm(r.contractorName) === contrNorm);
      const matchArea = !r.area || norm(r.area) === areaNorm;
      const matchRole = !r.roleCode || norm(r.roleCode) === roleNorm;
      if (matchContr && matchArea && matchRole) return r;
    }
  }
  for (const r of active) {
    if (r.scopeType === 'contractor') {
      const matchContr =
        (contrIdNorm && norm(r.contractorId) === contrIdNorm) ||
        (contrNorm && norm(r.contractorName) === contrNorm);
      const matchRole = !r.roleCode || norm(r.roleCode) === roleNorm;
      if (matchContr && matchRole) return r;
    }
  }
  for (const r of active) {
    if (r.scopeType === 'role' && norm(r.roleCode) === roleNorm) return r;
  }
  for (const r of active) {
    if (r.scopeType === 'global') return r;
  }
  return DEFAULT_CLIENT_RULE;
}

/**
 * Pure client-side preview mirror of backend `calculateCutiDeductionBreakdown`.
 * - ONLY `CUTI` deducts quota (`LIBUR`/`IZIN`/`SAKIT` => 0).
 * - Excludes active national holidays (`deductAnnualQuota === false`),
 *   approved `source === 'auto'` schedules, and fixed weekly off-days (`rotationMode === 'fixed'`).
 * - Zero rotation pool-index formula; published schedule rows are single source of truth.
 */
export function calculatePreviewCutiDays(params: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  user: { role?: string | null; contractorId?: string | null; contractor?: string | null; area?: string | null };
  rules: StaffLeaveScheduleRule[];
  holidays: StaffNationalHoliday[];
  existingSchedules?: Array<Pick<StaffWorkSchedule, 'scheduleDate' | 'status' | 'source'>>;
}): CutiDeductionBreakdown {
  const allDates = enumerateWibDatesClient(params.startDate, params.endDate);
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

  const rule = resolveRuleForStaffClient(params.rules || [], params.user);
  const roleNorm = norm(params.user.role);
  const holidayMap = new Set<string>();
  for (const h of params.holidays || []) {
    if (!h.isActive || h.deductAnnualQuota) continue;
    const roleMatches =
      !Array.isArray(h.applicableRoles) ||
      h.applicableRoles.length === 0 ||
      h.applicableRoles.some(r => norm(r) === roleNorm);
    if (roleMatches) {
      holidayMap.add(h.holidayDate);
    }
  }

  const autoSet = new Set<string>();
  for (const s of params.existingSchedules || []) {
    if (s.status === 'APPROVED' && s.source === 'auto' && s.scheduleDate) {
      autoSet.add(s.scheduleDate);
    }
  }

  const excludedHolidayDates: string[] = [];
  const excludedAutoScheduleDates: string[] = [];
  const excludedWeeklyOffDates: string[] = [];
  const deductibleDates: string[] = [];
  const perYearCounts: Record<number, number> = {};

  for (const dateStr of allDates) {
    if (holidayMap.has(dateStr)) {
      excludedHolidayDates.push(dateStr);
      continue;
    }
    if (autoSet.has(dateStr)) {
      excludedAutoScheduleDates.push(dateStr);
      continue;
    }
    if (
      rule.weeklyOffDays > 0 &&
      rule.rotationMode === 'fixed' &&
      Array.isArray(rule.fixedWeekdays) &&
      rule.fixedWeekdays.includes(getWibWeekdayClient(dateStr))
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
    excludedAutoScheduleDates,
    excludedWeeklyOffDates,
    perYearCounts,
    deductibleDates
  };
}

export function validateProfileAccountForm(input: {
  name: string;
  phone: string;
  email: string;
  username: string;
  currentPassword: string;
}): { valid: true } | { valid: false; error: string; field?: string } {
  const cleanName = String(input.name || '').trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 100) {
    return { valid: false, error: 'Nama lengkap wajib diisi (2-100 karakter).', field: 'name' };
  }

  const cleanPhone = String(input.phone || '').trim();
  if (cleanPhone && !/^[0-9+\-\s()]{8,20}$/.test(cleanPhone)) {
    return { valid: false, error: 'Nomor telepon tidak valid (8-20 karakter angka).', field: 'phone' };
  }

  const cleanEmail = String(input.email || '').trim().toLowerCase();
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { valid: false, error: 'Format alamat email tidak valid.', field: 'email' };
  }

  const cleanUsername = String(input.username || '').trim();
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(cleanUsername)) {
    return {
      valid: false,
      error: 'Username hanya boleh berisi huruf, angka, titik, underscore, atau strip (3-40 karakter).',
      field: 'username'
    };
  }

  if (!String(input.currentPassword || '')) {
    return {
      valid: false,
      error: 'Masukkan kata sandi saat ini untuk mengonfirmasi perubahan profil akun.',
      field: 'currentPassword'
    };
  }

  return { valid: true };
}

export function validateOverrideReason(reason: string): { valid: true; cleanReason: string } | { valid: false; error: string } {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) {
    return {
      valid: false,
      error: 'Alasan override blokir cuti/libur teknisi wajib diisi minimal 5 karakter.'
    };
  }
  return { valid: true, cleanReason };
}

/**
 * Builds a Monday-first (Sen..Min) 7-column calendar grid for `YYYY-MM`.
 */
export function buildMonthlyScheduleCalendarGrid(yearMonth: string): CalendarGridCell[] {
  const match = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || '').trim());
  if (!match) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return [];

  const firstDayUtc = Date.UTC(year, month - 1, 1);
  const firstDow = new Date(firstDayUtc).getUTCDay(); // 0=Sun..6=Sat
  const mondayOffset = firstDow === 0 ? 6 : firstDow - 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = Math.ceil((mondayOffset + daysInMonth) / 7) * 7;

  const grid: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(firstDayUtc + (i - mondayOffset) * 86_400_000);
    const cy = dt.getUTCFullYear();
    const cm = dt.getUTCMonth() + 1;
    const cd = dt.getUTCDate();
    const dateStr = `${cy}-${String(cm).padStart(2, '0')}-${String(cd).padStart(2, '0')}`;
    grid.push({
      dateStr,
      dayOfMonth: cd,
      inCurrentMonth: cy === year && cm === month,
      weekday: dt.getUTCDay()
    });
  }
  return grid;
}

export function computeCoverageAlerts(params: {
  yearMonth: string;
  schedules: StaffWorkSchedule[];
  staffList: Array<{
    id: string;
    role: string;
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
    active?: boolean;
  }>;
  rules: StaffLeaveScheduleRule[];
  holidays?: StaffNationalHoliday[];
}): CoverageAlertItem[] {
  const match = /^(\d{4})-(\d{2})$/.exec(String(params.yearMonth || '').trim());
  if (!match) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDate = `${params.yearMonth}-01`;
  const endDate = `${params.yearMonth}-${String(daysInMonth).padStart(2, '0')}`;
  const dates = enumerateWibDatesClient(startDate, endDate);

  const activeStaff = (params.staffList || []).filter(s => s.active !== false);
  if (activeStaff.length === 0) return [];

  const poolStaff = new Map<string, typeof activeStaff>();
  const staffPoolKey = new Map<string, string>();
  const poolMeta = new Map<string, { contractor: string; area: string; rule: StaffLeaveScheduleRule }>();

  for (const st of activeStaff) {
    const contr = String(st.contractor || st.contractorId || 'Umum').trim();
    const area = String(st.area || 'Semua Area').trim();
    const pk = `${norm(contr)}::${norm(area)}`;
    staffPoolKey.set(st.id, pk);
    const list = poolStaff.get(pk) || [];
    list.push(st);
    poolStaff.set(pk, list);
    if (!poolMeta.has(pk)) {
      poolMeta.set(pk, {
        contractor: contr,
        area,
        rule: resolveRuleForStaffClient(params.rules || [], st)
      });
    }
  }

  const holidayDateSet = new Set(
    (params.holidays || []).filter(h => h.isActive).map(h => h.holidayDate)
  );

  const offUsersByPoolDate = new Map<string, Set<string>>();
  for (const s of params.schedules || []) {
    if (s.status !== 'APPROVED') continue;
    const pk = staffPoolKey.get(s.userId);
    if (!pk) continue;
    const key = `${pk}::${s.scheduleDate}`;
    const set = offUsersByPoolDate.get(key) || new Set<string>();
    set.add(s.userId);
    offUsersByPoolDate.set(key, set);
  }

  const alerts: CoverageAlertItem[] = [];
  for (const dateStr of dates) {
    if (holidayDateSet.has(dateStr)) continue;
    for (const [pk, members] of poolStaff.entries()) {
      const meta = poolMeta.get(pk)!;
      const offCount = offUsersByPoolDate.get(`${pk}::${dateStr}`)?.size || 0;
      if (offCount === 0) continue;
      const activeCount = Math.max(0, members.length - offCount);
      const warningReasons: string[] = [];
      if (activeCount < meta.rule.minActiveStaff) {
        warningReasons.push(`Aktif ${activeCount} < min ${meta.rule.minActiveStaff}`);
      }
      if (offCount > meta.rule.maxConcurrentOff) {
        warningReasons.push(`Libur ${offCount} > maks ${meta.rule.maxConcurrentOff}`);
      }
      alerts.push({
        date: dateStr,
        poolKey: pk,
        contractor: meta.contractor,
        area: meta.area,
        totalStaff: members.length,
        offCount,
        activeCount,
        minActiveStaff: meta.rule.minActiveStaff,
        maxConcurrentOff: meta.rule.maxConcurrentOff,
        hasWarning: warningReasons.length > 0,
        warningReasons
      });
    }
  }
  return alerts;
}

export interface MappedStaffNotification {
  id: string;
  category: 'leave_schedule';
  severity: 'info' | 'warning' | 'critical' | 'success';
  title: string;
  description: string;
  timestamp: string;
  isRead: boolean;
  isServerBacked: true;
  navigationTarget: {
    tab: 'my_profile' | 'staff_leave_schedule';
    profileSubTab?: 'cuti_izin';
    entityId?: string;
  };
  notificationType: string;
}

export function resolveStaffNotificationTargetTab(
  notif: Pick<StaffNotification, 'targetTab' | 'notificationType' | 'entityId'>,
  userRole?: string | null
): { tab: 'my_profile' | 'staff_leave_schedule'; profileSubTab?: 'cuti_izin' } {
  const roleNorm = norm(userRole);
  const typeNorm = norm(notif.notificationType);

  if (roleNorm === 'installer') {
    return { tab: 'my_profile', profileSubTab: 'cuti_izin' };
  }

  const isPersonalUpdate =
    typeNorm.includes('approved') ||
    typeNorm.includes('rejected') ||
    typeNorm.includes('cancelled') ||
    typeNorm.includes('direct_schedule') ||
    typeNorm.includes('personal') ||
    norm(notif.targetTab) === 'my_profile';

  if (isPersonalUpdate) {
    return { tab: 'my_profile', profileSubTab: 'cuti_izin' };
  }

  if (
    typeNorm.includes('pending') ||
    typeNorm.includes('leave_request_submitted') ||
    typeNorm.includes('submitted') ||
    norm(notif.targetTab) === 'leave_management' ||
    norm(notif.targetTab) === 'staff_leave_schedule'
  ) {
    return { tab: 'staff_leave_schedule' };
  }

  return roleNorm === 'leader' || roleNorm === 'super_admin'
    ? { tab: 'staff_leave_schedule' }
    : { tab: 'my_profile', profileSubTab: 'cuti_izin' };
}

export function mapStaffNotificationToNotificationItem(
  notif: StaffNotification,
  userRole?: string | null
): MappedStaffNotification {
  const target = resolveStaffNotificationTargetTab(notif, userRole);
  return {
    id: `staff_notif:${notif.id}`,
    category: 'leave_schedule',
    severity: notif.severity || 'info',
    title: notif.title,
    description: notif.message,
    timestamp: notif.createdAt,
    isRead: Boolean(notif.isRead),
    isServerBacked: true,
    navigationTarget: {
      ...target,
      entityId: notif.entityId || undefined
    },
    notificationType: notif.notificationType
  };
}

export function formatIndonesianDateShort(dateStr?: string | null): string {
  if (!dateStr || !WIB_DATE_RE.test(dateStr)) return dateStr || '-';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  return `${days[dt.getUTCDay()]}, ${d} ${months[m - 1]} ${y}`;
}

export interface LeaveConflictExtractionInput {
  success?: boolean;
  code?: string;
  httpStatus?: number;
  error?: string;
  details?: InstallerLeaveConflictDetails;
  failed?: Array<{
    id?: string;
    woNumber?: string;
    error?: string;
    code?: string;
    details?: InstallerLeaveConflictDetails;
  }>;
}

export function extractInstallerLeaveConflict(
  result: LeaveConflictExtractionInput | null | undefined,
  fallback?: {
    installerId?: string;
    installerName?: string;
    scheduleDate?: string;
    workOrderId?: string;
    woNumber?: string;
  }
): {
  isConflict: boolean;
  conflict: InstallerLeaveConflictDetails | null;
  errorMessage: string;
} {
  if (!result || result.success) {
    return { isConflict: false, conflict: null, errorMessage: '' };
  }

  const failedLeaveItem = (result.failed || []).find(f => f.code === 'INSTALLER_ON_LEAVE');
  const isConflict =
    result.code === 'INSTALLER_ON_LEAVE' ||
    result.httpStatus === 409 ||
    Boolean(failedLeaveItem);

  if (!isConflict) {
    return { isConflict: false, conflict: null, errorMessage: '' };
  }

  const rawDetails = result.details || failedLeaveItem?.details;
  const conflict: InstallerLeaveConflictDetails = {
    code: 'INSTALLER_ON_LEAVE',
    installerId: rawDetails?.installerId || fallback?.installerId,
    installerName: rawDetails?.installerName || fallback?.installerName,
    leaveType: rawDetails?.leaveType || 'LIBUR',
    scheduleDate: rawDetails?.scheduleDate || fallback?.scheduleDate || '',
    workOrderId: rawDetails?.workOrderId || failedLeaveItem?.id || fallback?.workOrderId,
    woNumber: rawDetails?.woNumber || failedLeaveItem?.woNumber || fallback?.woNumber
  };

  const errorMessage =
    result.error ||
    failedLeaveItem?.error ||
    `Teknisi ${conflict.installerName || conflict.installerId || 'terpilih'} sedang berstatus ${conflict.leaveType} pada tanggal ${conflict.scheduleDate || 'jadwal WO'}.`;

  return {
    isConflict: true,
    conflict,
    errorMessage
  };
}

export const ROSTER_CYCLE_ANCHOR_DATE = '2026-12-01';
export const ROSTER_OFF_GROUP_ORDER = [3, 4, 1, 2] as const;

export const INDONESIAN_MONTHS = [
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
] as const;

export const INDONESIAN_DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

export function getRosterOffGroupForDateClient(dateStr: string): 1 | 2 | 3 | 4 {
  const [ay, am, ad] = ROSTER_CYCLE_ANCHOR_DATE.split('-').map(Number);
  const [y, m, d] = dateStr.split('-').map(Number);
  const anchorIdx = Math.floor(Date.UTC(ay, am - 1, ad) / 86_400_000);
  const targetIdx = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  const delta = targetIdx - anchorIdx;
  const cyclePos = ((delta % 8) + 8) % 8;
  return ROSTER_OFF_GROUP_ORDER[Math.floor(cyclePos / 2)];
}

export function formatRosterTeamTitle(teamLabel: string, yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || '').trim());
  const teamClean = String(teamLabel || 'SEMUA TIM').trim().toUpperCase();
  if (!match) return `TEAM DEDICATED ${teamClean}`;
  const y = match[1];
  const mIdx = Number(match[2]) - 1;
  const mName = INDONESIAN_MONTHS[mIdx] || match[2];
  return `TEAM DEDICATED ${teamClean} ${mName} ${y}`;
}

export interface StaffRoleBadgeMeta {
  code: string;
  label: string;
  className: string;
}

export function getStaffRoleBadgeMeta(role?: string | null): StaffRoleBadgeMeta {
  const code = String(role || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');

  switch (code) {
    case 'super_admin':
      return {
        code: 'super_admin',
        label: 'SUPER ADMIN',
        className:
          'bg-purple-100 text-purple-900 border-purple-200 dark:bg-purple-500/25 dark:text-purple-100 dark:border-purple-400/35'
      };
    case 'leader':
      return {
        code: 'leader',
        label: 'LEADER',
        className:
          'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-500/25 dark:text-amber-100 dark:border-amber-400/35'
      };
    case 'dispatch':
      return {
        code: 'dispatch',
        label: 'DISPATCH',
        className:
          'bg-[#F5EEFF] text-[#7135B5] border-[#DAB9FF] dark:bg-[#7135B5]/25 dark:text-[#DAB9FF] dark:border-[#A380FE]/40'
      };
    case 'installer':
      return {
        code: 'installer',
        label: 'INSTALLER',
        className:
          'bg-emerald-100 text-emerald-900 border-emerald-200 dark:bg-emerald-500/25 dark:text-emerald-100 dark:border-emerald-400/35'
      };
    case 'management_data':
      return {
        code: 'management_data',
        label: 'MANAGEMENT DATA',
        className:
          'bg-indigo-100 text-indigo-900 border-indigo-200 dark:bg-indigo-500/25 dark:text-indigo-100 dark:border-indigo-400/35'
      };
    case 'it_support':
      return {
        code: 'it_support',
        label: 'IT SUPPORT',
        className:
          'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-500/25 dark:text-slate-100 dark:border-slate-400/35'
      };
    default: {
      const fallbackLabel = code ? code.replace(/_/g, ' ').toUpperCase() : 'STAFF';
      return {
        code: code || 'staff',
        label: fallbackLabel,
        className:
          'bg-slate-100 text-slate-700 border-slate-200 dark:bg-white/10 dark:text-slate-200 dark:border-white/20'
      };
    }
  }
}

export type LeaveOverrideRetryResult =
  | { success: true }
  | { success: false; error: string };

export interface LeaveOverrideModalState {
  isOpen: boolean;
  conflict: InstallerLeaveConflictDetails | null;
  errorMessage: string;
  isSubmitting: boolean;
  retryAction: (overrideReason: string) => Promise<LeaveOverrideRetryResult>;
}

export function canCloseLeaveOverrideModal(
  state: LeaveOverrideModalState | null,
  inFlight: boolean
): boolean {
  if (inFlight) return false;
  if (state?.isSubmitting) return false;
  return true;
}

/**
 * Executes a LeaveOverrideConfirmModal retry safely without prematurely closing the modal:
 * 1. Guards against concurrent/double submissions via both ref flag and modal submitting state.
 * 2. Keeps the modal open with `isSubmitting: true` until the retry finishes.
 * 3. Closes the modal (`null`) ONLY when retry explicitly resolves `{ success: true }`.
 * 4. Keeps the modal open and displays the actual error when retry returns `{ success: false }`,
 *    resolves an invalid/void value, or throws/rejects.
 */
export async function executeLeaveOverrideSubmission(params: {
  getState: () => LeaveOverrideModalState | null;
  setState: (
    updater:
      | LeaveOverrideModalState
      | null
      | ((prev: LeaveOverrideModalState | null) => LeaveOverrideModalState | null)
  ) => void;
  inFlightRef: { current: boolean };
  overrideReason: string;
}): Promise<{ closed: boolean; skipped?: boolean; error?: string }> {
  const { getState, setState, inFlightRef, overrideReason } = params;
  const current = getState();
  if (!current || inFlightRef.current || current.isSubmitting) {
    return { closed: false, skipped: true };
  }

  const retry = current.retryAction;
  inFlightRef.current = true;
  setState(prev => (prev ? { ...prev, isSubmitting: true } : prev));

  try {
    const result = await retry(overrideReason);
    if (result?.success === true) {
      setState(null);
      return { closed: true };
    }
    const explicitError =
      result && result.success === false && typeof result.error === 'string' && result.error.trim()
        ? result.error.trim()
        : '';
    const nextError =
      explicitError ||
      (result == null
        ? 'Respons override tidak valid (hasil kosong). Modal tetap terbuka untuk mencegah penutupan keliru.'
        : current.errorMessage ||
          'Gagal memproses override penugasan teknisi. Silakan periksa alasan atau coba lagi.');
    setState(prev => (prev ? { ...prev, isSubmitting: false, errorMessage: nextError } : prev));
    return { closed: false, error: nextError };
  } catch (err: any) {
    const nextError =
      (typeof err?.message === 'string' && err.message.trim()) ||
      (typeof err === 'string' && err.trim()) ||
      current.errorMessage ||
      'Gagal memproses override penugasan teknisi. Silakan periksa alasan atau coba lagi.';
    setState(prev => (prev ? { ...prev, isSubmitting: false, errorMessage: nextError } : prev));
    return { closed: false, error: nextError };
  } finally {
    inFlightRef.current = false;
  }
}
