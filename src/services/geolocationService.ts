import { GeotagStatus } from '../types/index.ts';
import { isValidCoordinatePair } from './mapsService.ts';

export type GpsSignalIndicator =
  | 'GPS_ACQUIRED'
  | 'WAITING_GPS'
  | 'GPS_WEAK_SIGNAL'
  | 'PERMISSION_DENIED'
  | 'GPS_UNAVAILABLE';

export interface GpsPositionSnapshot {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  altitudeMeters?: number;
  headingDeg?: number;
  speedMps?: number;
  capturedAtIso: string;
  locationSource: string;
  permissionStatus: string;
  geotagStatus: GeotagStatus;
  signalIndicator: GpsSignalIndicator;
}

export const RECOMMENDED_GPS_ACCURACY_METERS = 50;
export const ACCEPTABLE_GPS_ACCURACY_METERS = 150;

export function classifyGpsAccuracy(accuracyMeters?: number | null): {
  geotagStatus: GeotagStatus;
  signalIndicator: GpsSignalIndicator;
  label: string;
} {
  if (typeof accuracyMeters !== 'number' || !Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    return {
      geotagStatus: 'missing',
      signalIndicator: 'GPS_UNAVAILABLE',
      label: 'Akurasi GPS Tidak Diketahui'
    };
  }
  if (accuracyMeters <= RECOMMENDED_GPS_ACCURACY_METERS) {
    return {
      geotagStatus: 'valid',
      signalIndicator: 'GPS_ACQUIRED',
      label: `GPS Valid (±${Math.round(accuracyMeters)}m)`
    };
  }
  if (accuracyMeters <= ACCEPTABLE_GPS_ACCURACY_METERS) {
    return {
      geotagStatus: 'weak',
      signalIndicator: 'GPS_WEAK_SIGNAL',
      label: `GPS Weak Signal (±${Math.round(accuracyMeters)}m)`
    };
  }
  return {
    geotagStatus: 'weak',
    signalIndicator: 'GPS_WEAK_SIGNAL',
    label: `Sinyal GPS Lemah (±${Math.round(accuracyMeters)}m)`
  };
}

export async function queryLocationPermissionStatus(): Promise<'granted' | 'prompt' | 'denied' | 'unsupported'> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported';
    }
    const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    return status.state;
  } catch {
    return typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported';
  }
}

export function buildGpsSnapshotFromCoords(
  coords: GeolocationCoordinates,
  permissionStatus: string = 'granted'
): GpsPositionSnapshot | null {
  const lat = coords.latitude;
  const lng = coords.longitude;
  if (!isValidCoordinatePair(lat, lng)) {
    return null;
  }
  const acc = Number.isFinite(coords.accuracy) ? Math.max(0, Math.round(coords.accuracy)) : 999;
  const classified = classifyGpsAccuracy(acc);

  return {
    latitude: Number(lat.toFixed(7)),
    longitude: Number(lng.toFixed(7)),
    accuracyMeters: acc,
    altitudeMeters: typeof coords.altitude === 'number' && Number.isFinite(coords.altitude)
      ? Number(coords.altitude.toFixed(1))
      : undefined,
    headingDeg: typeof coords.heading === 'number' && Number.isFinite(coords.heading)
      ? Number(coords.heading.toFixed(1))
      : undefined,
    speedMps: typeof coords.speed === 'number' && Number.isFinite(coords.speed)
      ? Number(coords.speed.toFixed(2))
      : undefined,
    capturedAtIso: new Date().toISOString(),
    locationSource: 'device_gps_high_accuracy',
    permissionStatus,
    geotagStatus: classified.geotagStatus,
    signalIndicator: classified.signalIndicator
  };
}

export function acquireCurrentDeviceGps(options?: {
  timeoutMs?: number;
  maximumAgeMs?: number;
}): Promise<{ snapshot?: GpsPositionSnapshot; errorCode?: GpsSignalIndicator; errorMessage?: string }> {
  return new Promise(async resolve => {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      resolve({
        errorCode: 'GPS_UNAVAILABLE',
        errorMessage:
          'Akses lokasi GPS memerlukan koneksi aman (HTTPS). Buka aplikasi melalui URL HTTPS agar GPS dapat digunakan.'
      });
      return;
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      resolve({
        errorCode: 'GPS_UNAVAILABLE',
        errorMessage: 'Perangkat atau browser tidak mendukung layanan lokasi (Geolocation API).'
      });
      return;
    }

    const perm = await queryLocationPermissionStatus();

    navigator.geolocation.getCurrentPosition(
      position => {
        const snapshot = buildGpsSnapshotFromCoords(position.coords, perm === 'unsupported' ? 'granted' : perm);
        if (!snapshot) {
          resolve({
            errorCode: 'GPS_UNAVAILABLE',
            errorMessage: 'Koordinat GPS perangkat tidak valid (0,0 atau di luar rentang).'
          });
          return;
        }
        resolve({ snapshot });
      },
      err => {
        if (err.code === err.PERMISSION_DENIED) {
          resolve({
            errorCode: 'PERMISSION_DENIED',
            errorMessage:
              'Izin lokasi GPS ditolak oleh browser. Aktifkan izin Lokasi pada pengaturan situs (ikon gembok di bilah alamat), lalu tekan "Ulangi GPS".'
          });
        } else if (err.code === err.TIMEOUT) {
          resolve({
            errorCode: 'GPS_WEAK_SIGNAL',
            errorMessage: 'Waktu perolehan sinyal GPS habis (timeout). Pastikan GPS aktif & berada di area terbuka.'
          });
        } else {
          resolve({
            errorCode: 'GPS_UNAVAILABLE',
            errorMessage: 'Sinyal GPS tidak tersedia pada perangkat saat ini.'
          });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: options?.timeoutMs ?? 12000,
        maximumAge: options?.maximumAgeMs ?? 0
      }
    );
  });
}

export interface PhotoWatermarkMetadata {
  woNumber: string;
  slotTitle: string;
  technicianName: string;
  customerName?: string;
  customerId?: string | null;
  kecamatan?: string | null;
  daerah?: string | null;
  capturedAtIso: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  geotagStatus?: GeotagStatus;
}

export interface WatermarkDisplayLine {
  text: string;
  color: string;
  dividerBefore?: boolean;
}

export function formatWatermarkJakartaTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso || '-';
  }
  const datePart = d
    .toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
    .replace(/\./g, '');
  const timePart = d
    .toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    .replace(/\./g, ':');
  return `${datePart} ${timePart} WIB`;
}

/**
 * Shared watermark lines builder consumed by BOTH the live camera viewfinder HUD
 * and the final burned-in JPEG canvas renderer.
 */
export function buildWatermarkLines(meta: PhotoWatermarkMetadata): WatermarkDisplayLine[] {
  const woLabel = (meta.woNumber || '').trim() || '-';
  const techLabel = (meta.technicianName || '').trim() || 'Teknisi';
  const validCoords = isValidCoordinatePair(meta.latitude, meta.longitude);

  const coordText = validCoords
    ? `Koordinat: ${Number(meta.latitude).toFixed(6)}, ${Number(meta.longitude).toFixed(6)}${
        typeof meta.accuracyMeters === 'number' ? ` (±${Math.round(meta.accuracyMeters)}m)` : ''
      }`
    : 'Koordinat: -';

  const kecLabel = (meta.kecamatan || '').trim() || '-';
  const daerahLabel = (meta.daerah || '').trim() || '-';
  const customerIdLabel = (meta.customerId || '').trim() || '-';
  const timeLabel = formatWatermarkJakartaTimestamp(meta.capturedAtIso);

  return [
    {
      text: `MORAJAWS EVIDENCE • ${woLabel} • ${techLabel}`,
      color: '#93C5FD'
    },
    {
      text: coordText,
      color: validCoords ? '#6EE7B7' : '#F8FAFC'
    },
    {
      text: `Kecamatan: ${kecLabel}`,
      color: '#F8FAFC'
    },
    {
      text: `Daerah: ${daerahLabel}`,
      color: '#F8FAFC'
    },
    {
      text: `Customer ID: ${customerIdLabel}`,
      color: '#F8FAFC'
    },
    {
      text: `Waktu: ${timeLabel}`,
      color: '#F8FAFC',
      dividerBefore: true
    }
  ];
}

/**
 * Draws the standardized MoraJaws dark-translucent field evidence badge onto the bottom edge
 * of a captured image canvas using buildWatermarkLines for 1:1 viewfinder parity.
 */
export function applyGeoTagWatermarkToCanvas(
  canvas: HTMLCanvasElement,
  meta: PhotoWatermarkMetadata
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  if (w < 160 || h < 160) return;

  const lines = buildWatermarkLines(meta);
  const pad = Math.max(12, Math.round(w * 0.018));
  const fontSize = Math.max(10, Math.min(18, Math.round(w * 0.0155)));
  const lineH = Math.round(fontSize * 1.38);
  const dividerGap = Math.max(5, Math.round(fontSize * 0.45));
  const hasDivider = lines.some(l => l.dividerBefore);

  const boxHeight = lines.length * lineH + pad * 1.25 + (hasDivider ? dividerGap : 0);
  const boxY = h - boxHeight;

  ctx.save();
  const grad = ctx.createLinearGradient(0, boxY - 16, 0, h);
  grad.addColorStop(0, 'rgba(11, 18, 34, 0)');
  grad.addColorStop(0.18, 'rgba(11, 18, 34, 0.80)');
  grad.addColorStop(1, 'rgba(11, 18, 34, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, boxY - 16, w, boxHeight + 16);

  ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'top';

  let cursorY = boxY + pad * 0.55;
  for (const line of lines) {
    if (line.dividerBefore) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
      ctx.lineWidth = Math.max(1, Math.round(fontSize * 0.08));
      ctx.beginPath();
      ctx.moveTo(pad, cursorY + Math.round(dividerGap * 0.35));
      ctx.lineTo(w - pad, cursorY + Math.round(dividerGap * 0.35));
      ctx.stroke();
      cursorY += dividerGap;
    }
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, pad, cursorY, w - pad * 2);
    cursorY += lineH;
  }
  ctx.restore();
}

