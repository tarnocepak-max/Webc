import type { User } from './index';

export type LeaveType = 'LIBUR' | 'IZIN' | 'CUTI' | 'SAKIT';
export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type LeaveEntrySource = 'self_request' | 'leader_schedule' | 'admin_schedule';
export type LeaveApproverScope = 'none' | 'contractor_area' | 'global';
export type ScheduleRuleScopeType = 'global' | 'role' | 'contractor' | 'contractor_area';
export type RotationMode = 'fixed' | 'rotating';
export type HolidayType = 'national_holiday' | 'joint_leave' | 'company_holiday';
export type NotificationSeverity = 'info' | 'success' | 'warning' | 'critical';
export type StaffAccessMode = 'NORMAL' | 'LEAVE_RESTRICTED';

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

export interface StaffLeaveAccessVerificationError {
  code: string;
  message: string;
  schemaMissing?: boolean;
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

export interface StaffLeaveQuotaRow extends StaffLeaveQuota {
  userName: string;
  userRole: string;
  contractor: string;
  area: string;
  totalAllowedDays: number;
  remainingDays: number;
  isDefaultRow: boolean;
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

export interface CutiDeductionBreakdown {
  totalCalendarDays: number;
  deductibleDays: number;
  excludedHolidayDates: string[];
  excludedAutoScheduleDates: string[];
  excludedWeeklyOffDates: string[];
  perYearCounts: Record<number, number>;
  deductibleDates: string[];
}

export interface StaffProfileSummaryResponse {
  schemaInitialized: boolean;
  year: number;
  todayWIB: string;
  rolePolicy: StaffLeaveRolePolicy | null;
  quota: StaffLeaveQuotaRow | null;
  requestsByStatus: Record<LeaveRequestStatus, number>;
  attendanceThisMonth: {
    month: string;
    presentDays: number;
    checkedInToday: boolean;
    recentDates: string[];
  };
  upcomingSchedules: StaffWorkSchedule[];
  upcomingHolidays: StaffNationalHoliday[];
}

export interface StaffLeaveMySummaryResponse {
  year: number;
  policy: StaffLeaveRolePolicy | null;
  quota: StaffLeaveQuotaRow | null;
  requests: StaffLeaveRequest[];
  schedules: StaffWorkSchedule[];
  holidays: StaffNationalHoliday[];
}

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
  reasonCode:
    | 'MIN_ACTIVE_STAFF_GUARD'
    | 'MAX_CONCURRENT_OFF_GUARD'
    | 'EXISTING_SCHEDULE_CONFLICT'
    | 'NATIONAL_HOLIDAY_SKIPPED';
  message: string;
}

export interface AutoSchedulePreviewResponse {
  dateFrom: string;
  dateTo: string;
  totalStaffEvaluated: number;
  proposedCount: number;
  items: AutoSchedulePreviewItem[];
  nationalHolidaysInRange: StaffNationalHoliday[];
  warnings: AutoSchedulePreviewWarning[];
  dailyCoverageSummary?: AutoScheduleDailyCoverageSummary[];
}

export interface AutoSchedulePublishResponse {
  batchId: string;
  publishedCount: number;
  skippedCount: number;
  published: StaffLeaveRequest[];
  skipped: Array<{ userId: string; scheduleDate: string; code?: string; error: string }>;
}

export interface StaffLeaveStatisticsResponse {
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
}

export interface StaffProfileUpdateInput {
  name?: string;
  phone?: string;
  email?: string;
  username?: string;
  currentPassword: string;
}

export interface StaffProfileUpdateResponse {
  success: boolean;
  user: User;
  identityChanged: boolean;
  tokens?: {
    accessToken: string;
    refreshToken: string;
    expiresIn?: number;
  };
  token?: string;
}

export interface InstallerLeaveConflictDetails {
  code: 'INSTALLER_ON_LEAVE';
  installerId?: string;
  installerName?: string;
  leaveType?: LeaveType | string;
  scheduleDate?: string;
  scheduleId?: string;
  workOrderId?: string;
  woNumber?: string;
  canOverride?: boolean;
}

export interface CoverageAlertItem {
  date: string;
  poolKey: string;
  contractor: string;
  area: string;
  totalStaff: number;
  offCount: number;
  activeCount: number;
  minActiveStaff: number;
  maxConcurrentOff: number;
  hasWarning: boolean;
  warningReasons: string[];
}

export interface CalendarGridCell {
  dateStr: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  weekday: number; // 0 = Sun .. 6 = Sat
}

export type MyProfileSubTab = 'akun' | 'keamanan' | 'statistik' | 'cuti_izin';

export type LeaveGroup = 1 | 2 | 3 | 4;
export type RosterCellCode = 'WORK' | 'OFF' | 'CUTI' | 'IZIN' | 'SAKIT';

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

export interface PublishRosterMonthInput {
  month: string;
  contractor?: string;
  area?: string;
  reason?: string;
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

export interface UpdateLeaveRosterInput {
  targetUserId: string;
  leaveGroup?: LeaveGroup | null;
  date?: string;
  status?: 'OFF' | 'WORK' | 'RESET';
  reason?: string;
}

export interface UpdateLeaveRosterResponse {
  targetUserId?: string;
  leaveGroup?: LeaveGroup | null;
  date?: string;
  cell?: RosterCell;
  action: 'SET_GROUP' | 'SET_OFF' | 'SET_WORK' | 'RESET' | 'RESET_ROSTER';
}

export interface ResetRosterInput {
  month: string;
  targetUserId?: string;
  contractor?: string;
  area?: string;
  dryRun?: boolean;
  reason?: string;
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

