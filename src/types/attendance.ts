export interface StaffAttendanceRecord {
  id: string;
  userId: string;
  attendanceDate: string; // YYYY-MM-DD (Asia/Jakarta WIB)
  checkInAt: string; // ISO timestamp
  latitude: number;
  longitude: number;
  gpsAccuracy: number | null;
  selfiePath: string;
  selfieMimeType: string;
  selfieSizeBytes: number;
  selfieViewUrl?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffAttendanceTodayResponse {
  success: boolean;
  attendanceDateWIB: string;
  requireAttendance: boolean;
  hasCheckedInToday: boolean;
  exemptFromCheckIn?: boolean;
  exemptionReason?: string | null;
  leaveStatus?: {
    id: string;
    leaveType: string;
    scheduleDate: string;
    notes?: string | null;
  } | null;
  nationalHoliday?: {
    id: string;
    holidayDate: string;
    name: string;
    holidayType: string;
  } | null;
  attendance: StaffAttendanceRecord | null;
  accessMode?: 'NORMAL' | 'LEAVE_RESTRICTED';
  activeLeave?: {
    id: string;
    requestId: string | null;
    leaveType: string;
    status: 'APPROVED';
    scheduleDate: string;
    startDate: string;
    endDate: string;
    totalActiveDays: number;
    source: string;
    notes: string | null;
    approvedAt: string | null;
    dateWIB: string;
  } | null;
  code?: string;
  error?: string;
}

export interface StaffMonitoringSummary {
  totalStaff: number;
  checkedIn: number;
  notCheckedIn: number;
  online: number;
  offline: number;
}

export interface StaffMonitoringEntry {
  userId: string;
  name: string;
  username: string;
  role: string;
  contractor: string;
  area: string;
  phone: string;
  attendanceDate: string;
  hasCheckedIn: boolean;
  attendanceStatus: 'Checked In' | 'Not Checked In';
  checkInAt: string | null;
  latitude: number | null;
  longitude: number | null;
  gpsAccuracy: number | null;
  selfiePath: string | null;
  selfieViewUrl: string | null;
  isOnline: boolean;
  onlineStatus: 'Online' | 'Offline';
  lastActiveAt: string | null;
  isExplicitlyOffline: boolean;
  presenceSource: string | null;
}

export interface StaffAttendanceAdminResponse {
  success: boolean;
  dateWIB: string;
  todayWIB: string;
  heartbeatTimeoutSeconds: number;
  summary: StaffMonitoringSummary;
  staff: StaffMonitoringEntry[];
  code?: string;
  error?: string;
}

export type InstallerAttendanceStatus = 'HADIR' | 'BELUM CHECK-IN';

export interface InstallerAttendanceRecordItem {
  id: string;
  userId: string;
  userCode: string;
  name: string;
  username: string;
  contractor: string;
  contractorId: string | null;
  area: string;
  phone: string;
  accountActive: boolean;
  attendanceDate: string;
  hasCheckedIn: boolean;
  attendanceStatus: InstallerAttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  workDurationMinutes: number | null;
  latitude: number | null;
  longitude: number | null;
  gpsAccuracy: number | null;
  selfiePath: string | null;
  selfieViewUrl: string | null;
  isOnline: boolean;
  onlineStatus: 'Online' | 'Offline';
  lastActiveAt: string | null;
  notes: string;
}

export interface InstallerAttendanceSummary {
  totalInstaller: number;
  totalRecords: number;
  hadir: number;
  belumCheckIn: number;
  selesai: number;
  izinSakit: number | null;
  checkInRatePercent: number;
}

export interface InstallerAttendanceCapabilities {
  checkInSupported: boolean;
  checkOutSupported: boolean;
  workDurationSupported: boolean;
  scheduleLateRuleSupported: boolean;
  leaveStatusSupported: boolean;
  selfieViewSupported: boolean;
  unsupportedStatuses: string[];
  integrationNote: string;
}

export interface InstallerRosterOption {
  userId: string;
  userCode: string;
  name: string;
  username: string;
  contractor: string;
  area: string;
  accountActive: boolean;
}

export interface InstallerAttendanceMonitoringResponse {
  success: boolean;
  dateFrom: string;
  dateTo: string;
  todayWIB: string;
  summary: InstallerAttendanceSummary;
  records: InstallerAttendanceRecordItem[];
  scopedRoster: InstallerRosterOption[];
  filterOptions: {
    contractors: string[];
    areas: string[];
  };
  capabilities: InstallerAttendanceCapabilities;
  code?: string;
  error?: string;
}

export interface InstallerAttendanceHistoryResponse {
  success: boolean;
  dateFrom: string;
  dateTo: string;
  todayWIB: string;
  installer: InstallerRosterOption;
  summary: {
    totalDays: number;
    hadirDays: number;
    belumCheckInDays: number;
    selesaiDays: number;
  };
  records: InstallerAttendanceRecordItem[];
  capabilities: InstallerAttendanceCapabilities;
  code?: string;
  error?: string;
}
