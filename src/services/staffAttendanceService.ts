import { authenticatedFetch } from './authService.ts';
import type {
  StaffAttendanceAdminResponse,
  StaffAttendanceRecord,
  StaffAttendanceTodayResponse
} from '../types/attendance.ts';

export async function fetchTodayAttendance(): Promise<StaffAttendanceTodayResponse> {
  const res = await authenticatedFetch('/api/attendance/today', {
    method: 'GET'
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Gagal memeriksa status absensi harian (HTTP ${res.status}).`);
  }
  return json as StaffAttendanceTodayResponse;
}

export async function submitAttendanceCheckIn(params: {
  latitude: number;
  longitude: number;
  gpsAccuracy?: number | null;
  selfieDataUrl: string;
  mimeType?: string;
  fileName?: string;
}): Promise<{
  success: boolean;
  alreadyCheckedIn: boolean;
  attendanceDateWIB: string;
  attendance: StaffAttendanceRecord;
}> {
  const res = await authenticatedFetch('/api/attendance/check-in', {
    method: 'POST',
    body: JSON.stringify({
      latitude: params.latitude,
      longitude: params.longitude,
      gpsAccuracy: params.gpsAccuracy ?? null,
      fileData: params.selfieDataUrl,
      mimeType: params.mimeType || 'image/jpeg',
      fileName: params.fileName || 'attendance_selfie.jpg'
    })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success || !json?.attendance) {
    throw new Error(json?.error || `Gagal menyimpan absensi harian (HTTP ${res.status}).`);
  }
  return {
    success: true,
    alreadyCheckedIn: Boolean(json.alreadyCheckedIn),
    attendanceDateWIB: String(json.attendanceDateWIB || json.attendance.attendanceDate),
    attendance: json.attendance as StaffAttendanceRecord
  };
}

export async function sendPresenceHeartbeat(
  status: 'online' | 'offline' = 'online',
  source = 'heartbeat'
): Promise<void> {
  try {
    await authenticatedFetch('/api/presence/heartbeat', {
      method: 'POST',
      body: JSON.stringify({ status, source })
    });
  } catch {
    // Non-blocking lightweight heartbeat
  }
}

export async function fetchAdminStaffAttendance(
  dateWIB?: string
): Promise<StaffAttendanceAdminResponse> {
  const query = dateWIB ? `?date=${encodeURIComponent(dateWIB)}` : '';
  const res = await authenticatedFetch(`/api/admin/staff-attendance${query}`, {
    method: 'GET'
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Gagal memuat data monitoring staf (HTTP ${res.status}).`);
  }
  return json as StaffAttendanceAdminResponse;
}

/**
 * Fetches a private attendance selfie through the RBAC Express endpoint
 * with Bearer auth + HttpOnly cookies and returns a revocable Blob URL.
 */
export async function fetchAttendanceSelfieObjectUrl(
  selfiePathOrUrl: string,
  signal?: AbortSignal
): Promise<string> {
  const endpoint = selfiePathOrUrl.startsWith('/api/attendance/selfie')
    ? selfiePathOrUrl
    : `/api/attendance/selfie?path=${encodeURIComponent(selfiePathOrUrl)}`;

  const res = await authenticatedFetch(endpoint, {
    method: 'GET',
    signal
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    throw new Error(errJson?.error || `Gagal memuat bukti selfie (HTTP ${res.status}).`);
  }

  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
