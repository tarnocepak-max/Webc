import { authenticatedFetch } from './authService';
import { parseSafeApiResponse } from '../utils/apiClient';
import type { User } from '../types/index';
import type {
  AutoSchedulePreviewResponse,
  AutoSchedulePublishResponse,
  CutiDeductionBreakdown,
  LeaveRosterResponse,
  LeaveType,
  RotationMode,
  StaffLeaveMySummaryResponse,
  StaffLeaveQuota,
  StaffLeaveQuotaRow,
  StaffLeaveRequest,
  StaffLeaveRolePolicy,
  StaffLeaveScheduleRule,
  StaffLeaveStatisticsResponse,
  StaffNationalHoliday,
  StaffNotification,
  StaffProfileSummaryResponse,
  StaffProfileUpdateInput,
  StaffProfileUpdateResponse,
  PublishRosterMonthInput,
  PublishRosterMonthResponse,
  ResetRosterInput,
  ResetRosterResponse,
  StaffWorkSchedule,
  UpdateLeaveRosterInput,
  UpdateLeaveRosterResponse
} from '../types/staffLeave';

export class StaffLeaveApiError extends Error {
  status: number;
  code: string;
  details?: any;
  isSchemaMissing: boolean;

  constructor(message: string, opts: { status?: number; code?: string; details?: any } = {}) {
    super(message);
    this.name = 'StaffLeaveApiError';
    this.status = opts.status ?? 500;
    this.code = opts.code || 'STAFF_LEAVE_ERROR';
    this.details = opts.details;
    this.isSchemaMissing = this.code === 'SCHEMA_NOT_INITIALIZED';
  }
}

async function requestLeaveApi<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 20_000
): Promise<T> {
  const res = await authenticatedFetch(url, options, { timeoutMs });
  const parsed = await parseSafeApiResponse<any>(res, url);
  const json = parsed.data;

  if (!parsed.ok || !json || json.success === false) {
    const code = String(json?.code || parsed.code || `HTTP_${res.status || 500}`);
    const message =
      String(json?.error || parsed.error || '').trim() ||
      (code === 'SCHEMA_NOT_INITIALIZED'
        ? 'Skema tabel jadwal & cuti staf (Migrasi 026) belum diinisialisasi di database Supabase.'
        : `Permintaan gagal (HTTP ${res.status || 500}).`);
    throw new StaffLeaveApiError(message, {
      status: res.status || parsed.statusCode || 500,
      code,
      details: json?.details
    });
  }

  return (json.data !== undefined ? json.data : json) as T;
}

// -----------------------------------------------------------------------------
// STAFF PROFILE
// -----------------------------------------------------------------------------

export async function getStaffProfile(): Promise<{ success: boolean; user: User }> {
  return requestLeaveApi<{ success: boolean; user: User }>('/api/staff-profile', { method: 'GET' });
}

export async function updateStaffProfile(
  payload: StaffProfileUpdateInput
): Promise<StaffProfileUpdateResponse> {
  return requestLeaveApi<StaffProfileUpdateResponse>('/api/staff-profile', {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
}

export async function getStaffProfileSummary(year?: number): Promise<StaffProfileSummaryResponse> {
  const qs = year ? `?year=${encodeURIComponent(String(year))}` : '';
  return requestLeaveApi<StaffProfileSummaryResponse>(`/api/staff-profile/summary${qs}`, {
    method: 'GET'
  });
}

// -----------------------------------------------------------------------------
// SELF LEAVE SUMMARY & PREVIEW
// -----------------------------------------------------------------------------

export async function getMyLeaveSummary(year?: number): Promise<StaffLeaveMySummaryResponse> {
  const qs = year ? `?year=${encodeURIComponent(String(year))}` : '';
  return requestLeaveApi<StaffLeaveMySummaryResponse>(`/api/staff-leave/my-summary${qs}`, {
    method: 'GET'
  });
}

export async function previewCutiDeduction(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  targetUserId?: string;
}): Promise<CutiDeductionBreakdown> {
  return requestLeaveApi<CutiDeductionBreakdown>('/api/staff-leave/cuti-preview', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

// -----------------------------------------------------------------------------
// POLICIES, QUOTAS, RULES, HOLIDAYS
// -----------------------------------------------------------------------------

export async function getLeavePolicies(): Promise<StaffLeaveRolePolicy[]> {
  return requestLeaveApi<StaffLeaveRolePolicy[]>('/api/staff-leave/policies', { method: 'GET' });
}

export async function updateLeavePolicy(
  roleCode: string,
  payload: Partial<StaffLeaveRolePolicy>
): Promise<StaffLeaveRolePolicy> {
  return requestLeaveApi<StaffLeaveRolePolicy>(
    `/api/staff-leave/policies/${encodeURIComponent(roleCode)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload)
    }
  );
}

export async function getLeaveQuotas(filters?: {
  year?: number;
  userId?: string;
  contractor?: string;
  area?: string;
}): Promise<StaffLeaveQuotaRow[]> {
  const qs = new URLSearchParams();
  if (filters?.year) qs.set('year', String(filters.year));
  if (filters?.userId) qs.set('userId', filters.userId);
  if (filters?.contractor) qs.set('contractor', filters.contractor);
  if (filters?.area) qs.set('area', filters.area);
  const q = qs.toString();
  return requestLeaveApi<StaffLeaveQuotaRow[]>(`/api/staff-leave/quotas${q ? `?${q}` : ''}`, {
    method: 'GET'
  });
}

export async function updateLeaveQuota(
  userId: string,
  payload: {
    quotaYear?: number;
    annualQuotaDays?: number;
    carryOverDays?: number;
    adjustmentDays?: number;
    notes?: string | null;
  }
): Promise<StaffLeaveQuota> {
  return requestLeaveApi<StaffLeaveQuota>(
    `/api/staff-leave/quotas/${encodeURIComponent(userId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload)
    }
  );
}

export async function getScheduleRules(includeInactive = false): Promise<StaffLeaveScheduleRule[]> {
  const qs = includeInactive ? '?includeInactive=true' : '';
  return requestLeaveApi<StaffLeaveScheduleRule[]>(`/api/staff-leave/rules${qs}`, {
    method: 'GET'
  });
}

export async function createScheduleRule(
  payload: Partial<StaffLeaveScheduleRule>
): Promise<StaffLeaveScheduleRule> {
  return requestLeaveApi<StaffLeaveScheduleRule>('/api/staff-leave/rules', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function updateScheduleRule(
  id: string,
  payload: Partial<StaffLeaveScheduleRule>
): Promise<StaffLeaveScheduleRule> {
  return requestLeaveApi<StaffLeaveScheduleRule>(
    `/api/staff-leave/rules/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload)
    }
  );
}

export async function deleteScheduleRule(id: string): Promise<{ id: string }> {
  return requestLeaveApi<{ id: string }>(`/api/staff-leave/rules/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}

export async function getNationalHolidays(filters?: {
  dateFrom?: string;
  dateTo?: string;
  includeInactive?: boolean;
}): Promise<StaffNationalHoliday[]> {
  const qs = new URLSearchParams();
  if (filters?.dateFrom) qs.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) qs.set('dateTo', filters.dateTo);
  if (filters?.includeInactive) qs.set('includeInactive', 'true');
  const q = qs.toString();
  return requestLeaveApi<StaffNationalHoliday[]>(
    `/api/staff-leave/holidays${q ? `?${q}` : ''}`,
    { method: 'GET' }
  );
}

export async function createNationalHoliday(
  payload: Partial<StaffNationalHoliday>
): Promise<StaffNationalHoliday> {
  return requestLeaveApi<StaffNationalHoliday>('/api/staff-leave/holidays', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function updateNationalHoliday(
  id: string,
  payload: Partial<StaffNationalHoliday>
): Promise<StaffNationalHoliday> {
  return requestLeaveApi<StaffNationalHoliday>(
    `/api/staff-leave/holidays/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload)
    }
  );
}

export async function deleteNationalHoliday(id: string): Promise<{ id: string }> {
  return requestLeaveApi<{ id: string }>(`/api/staff-leave/holidays/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}

// -----------------------------------------------------------------------------
// LEAVE REQUESTS & APPROVALS
// -----------------------------------------------------------------------------

export async function getLeaveRequests(filters?: {
  userId?: string;
  status?: string;
  leaveType?: string;
  dateFrom?: string;
  dateTo?: string;
  contractor?: string;
  area?: string;
  limit?: number;
}): Promise<StaffLeaveRequest[]> {
  const qs = new URLSearchParams();
  if (filters?.userId) qs.set('userId', filters.userId);
  if (filters?.status) qs.set('status', filters.status);
  if (filters?.leaveType) qs.set('leaveType', filters.leaveType);
  if (filters?.dateFrom) qs.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) qs.set('dateTo', filters.dateTo);
  if (filters?.contractor) qs.set('contractor', filters.contractor);
  if (filters?.area) qs.set('area', filters.area);
  if (filters?.limit) qs.set('limit', String(filters.limit));
  const q = qs.toString();
  return requestLeaveApi<StaffLeaveRequest[]>(`/api/staff-leave/requests${q ? `?${q}` : ''}`, {
    method: 'GET'
  });
}

export async function createLeaveRequest(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<{ request: StaffLeaveRequest; autoApproved: boolean; deductionBreakdown: CutiDeductionBreakdown }> {
  return requestLeaveApi('/api/staff-leave/requests', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function approveLeaveRequest(
  id: string
): Promise<{ request: StaffLeaveRequest; schedules: StaffWorkSchedule[] }> {
  return requestLeaveApi(`/api/staff-leave/requests/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export async function rejectLeaveRequest(
  id: string,
  reason: string
): Promise<StaffLeaveRequest> {
  return requestLeaveApi(`/api/staff-leave/requests/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason })
  });
}

export async function cancelLeaveRequest(
  id: string,
  reason?: string | null
): Promise<{ request: StaffLeaveRequest; restoredAutoScheduleCount?: number }> {
  return requestLeaveApi(`/api/staff-leave/requests/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason || undefined })
  });
}

// -----------------------------------------------------------------------------
// SCHEDULES, DIRECT SCHEDULE, AUTO-GENERATE & STATISTICS
// -----------------------------------------------------------------------------

export async function createDirectSchedule(input: {
  targetUserId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<{ request: StaffLeaveRequest; schedules: StaffWorkSchedule[] }> {
  return requestLeaveApi('/api/staff-leave/direct-schedule', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function getWorkSchedules(filters?: {
  userId?: string;
  dateFrom?: string;
  dateTo?: string;
  leaveType?: string;
  contractor?: string;
  area?: string;
  includeCancelled?: boolean;
}): Promise<{ schedules: StaffWorkSchedule[]; holidays: StaffNationalHoliday[] }> {
  const qs = new URLSearchParams();
  if (filters?.userId) qs.set('userId', filters.userId);
  if (filters?.dateFrom) qs.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) qs.set('dateTo', filters.dateTo);
  if (filters?.leaveType) qs.set('leaveType', filters.leaveType);
  if (filters?.contractor) qs.set('contractor', filters.contractor);
  if (filters?.area) qs.set('area', filters.area);
  if (filters?.includeCancelled) qs.set('includeCancelled', 'true');
  const q = qs.toString();
  return requestLeaveApi(`/api/staff-leave/schedules${q ? `?${q}` : ''}`, {
    method: 'GET'
  });
}

export async function autoPreviewSchedules(input: {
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
}): Promise<AutoSchedulePreviewResponse> {
  return requestLeaveApi<AutoSchedulePreviewResponse>('/api/staff-leave/schedules/auto-preview', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function autoPublishSchedules(input: {
  items: Array<{ userId: string; scheduleDate: string; leaveType?: 'LIBUR'; notes?: string }>;
  batchNote?: string;
}): Promise<AutoSchedulePublishResponse> {
  return requestLeaveApi<AutoSchedulePublishResponse>(
    '/api/staff-leave/schedules/auto-publish',
    {
      method: 'POST',
      body: JSON.stringify(input)
    },
    26_000
  );
}

export async function getLeaveStatistics(filters?: {
  year?: number;
  dateFrom?: string;
  dateTo?: string;
  contractor?: string;
  area?: string;
}): Promise<StaffLeaveStatisticsResponse> {
  const qs = new URLSearchParams();
  if (filters?.year) qs.set('year', String(filters.year));
  if (filters?.dateFrom) qs.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) qs.set('dateTo', filters.dateTo);
  if (filters?.contractor) qs.set('contractor', filters.contractor);
  if (filters?.area) qs.set('area', filters.area);
  const q = qs.toString();
  return requestLeaveApi<StaffLeaveStatisticsResponse>(
    `/api/staff-leave/statistics${q ? `?${q}` : ''}`,
    { method: 'GET' }
  );
}

// -----------------------------------------------------------------------------
// STAFF NOTIFICATIONS
// -----------------------------------------------------------------------------

export async function getStaffNotifications(options?: {
  unreadOnly?: boolean;
  includeDismissed?: boolean;
  limit?: number;
}): Promise<{ notifications: StaffNotification[]; unreadCount: number }> {
  const qs = new URLSearchParams();
  if (options?.unreadOnly) qs.set('unreadOnly', 'true');
  if (options?.includeDismissed) qs.set('includeDismissed', 'true');
  if (options?.limit) qs.set('limit', String(options.limit));
  const q = qs.toString();
  return requestLeaveApi(`/api/staff-notifications${q ? `?${q}` : ''}`, {
    method: 'GET'
  });
}

export async function markStaffNotificationRead(id: string): Promise<{ id: string }> {
  return requestLeaveApi(`/api/staff-notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export async function markAllStaffNotificationsRead(): Promise<{ updatedCount: number }> {
  return requestLeaveApi('/api/staff-notifications/read-all', {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export async function dismissStaffNotification(id: string): Promise<{ id: string }> {
  return requestLeaveApi(`/api/staff-notifications/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
    body: JSON.stringify({})
  });
}

// -----------------------------------------------------------------------------
// TABEL LIBUR ROSTER MATRIX
// -----------------------------------------------------------------------------

export async function getLeaveRoster(filters?: {
  month?: string;
  contractor?: string;
  area?: string;
  selfOnly?: boolean;
}): Promise<LeaveRosterResponse> {
  const qs = new URLSearchParams();
  if (filters?.month) qs.set('month', filters.month);
  if (filters?.contractor) qs.set('contractor', filters.contractor);
  if (filters?.area) qs.set('area', filters.area);
  if (filters?.selfOnly) qs.set('selfOnly', 'true');
  const q = qs.toString();
  return requestLeaveApi<LeaveRosterResponse>(`/api/leave/roster${q ? `?${q}` : ''}`, {
    method: 'GET'
  });
}

export async function updateLeaveRoster(
  input: UpdateLeaveRosterInput
): Promise<UpdateLeaveRosterResponse> {
  return requestLeaveApi<UpdateLeaveRosterResponse>('/api/leave/roster', {
    method: 'PUT',
    body: JSON.stringify(input)
  });
}

export async function publishLeaveRosterMonth(
  input: PublishRosterMonthInput
): Promise<PublishRosterMonthResponse> {
  return requestLeaveApi<PublishRosterMonthResponse>(
    '/api/leave/roster/publish',
    {
      method: 'POST',
      body: JSON.stringify(input)
    },
    30_000
  );
}

export async function resetLeaveRoster(
  input: ResetRosterInput
): Promise<ResetRosterResponse> {
  return requestLeaveApi<ResetRosterResponse>(
    '/api/leave/roster',
    {
      method: 'PUT',
      body: JSON.stringify({
        action: 'RESET_ROSTER',
        month: input.month,
        targetUserId: input.targetUserId || undefined,
        contractor: input.contractor || undefined,
        area: input.area || undefined,
        dryRun: Boolean(input.dryRun),
        reason: input.reason || undefined
      })
    },
    30_000
  );
}

export * from '../utils/staffLeaveHelpers';

