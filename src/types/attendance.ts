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
  attendance: StaffAttendanceRecord | null;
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
