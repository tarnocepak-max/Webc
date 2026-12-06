import { getAuthHeaders } from './authService.ts';
import { calculateHaversineDistanceMeters, isValidCoordinatePair } from './mapsService.ts';

export interface ClientReverseGeocodeResult {
  kecamatan: string;
  daerah: string;
  resolved: boolean;
  cached?: boolean;
  offline?: boolean;
}

const CLIENT_CACHE_TTL_MS = 15 * 60 * 1000;
const MIN_MOVE_THRESHOLD_METERS = 50;

interface ClientCacheEntry {
  kecamatan: string;
  daerah: string;
  resolved: boolean;
  expiresAt: number;
}

interface LastResolvedAnchor {
  latitude: number;
  longitude: number;
  kecamatan: string;
  daerah: string;
  resolved: boolean;
  updatedAt: number;
}

const clientGeoCache = new Map<string, ClientCacheEntry>();
const inFlightRequests = new Map<string, Promise<ClientReverseGeocodeResult>>();
let lastResolvedAnchor: LastResolvedAnchor | null = null;

export function clearClientReverseGeocodeCache(): void {
  clientGeoCache.clear();
  inFlightRequests.clear();
  lastResolvedAnchor = null;
}

function buildKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}

/**
 * Resolves kecamatan & daerah from live GPS coordinates via backend `/api/geo/reverse`.
 * Strictly non-blocking: falls back to `"-"` cleanly if offline, rate-limited, or failed.
 * Skips duplicate backend calls when device movement is under 50 meters from the last anchor.
 */
export async function resolveAreaFromCoordinates(
  latitude?: number | null,
  longitude?: number | null,
  options?: {
    fetcher?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    forceRefresh?: boolean;
  }
): Promise<ClientReverseGeocodeResult> {
  if (!isValidCoordinatePair(latitude, longitude)) {
    return { kecamatan: '-', daerah: '-', resolved: false };
  }

  const lat = Number(latitude);
  const lng = Number(longitude);
  const now = Date.now();
  const key = buildKey(lat, lng);

  if (!options?.forceRefresh) {
    if (lastResolvedAnchor && now - lastResolvedAnchor.updatedAt < CLIENT_CACHE_TTL_MS) {
      const movedMeters = calculateHaversineDistanceMeters(
        lastResolvedAnchor.latitude,
        lastResolvedAnchor.longitude,
        lat,
        lng
      );
      if (movedMeters < MIN_MOVE_THRESHOLD_METERS) {
        return {
          kecamatan: lastResolvedAnchor.kecamatan,
          daerah: lastResolvedAnchor.daerah,
          resolved: lastResolvedAnchor.resolved,
          cached: true
        };
      }
    }

    const cached = clientGeoCache.get(key);
    if (cached && cached.expiresAt > now) {
      return {
        kecamatan: cached.kecamatan,
        daerah: cached.daerah,
        resolved: cached.resolved,
        cached: true
      };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = clientGeoCache.get(key);
    if (cached) {
      return {
        kecamatan: cached.kecamatan,
        daerah: cached.daerah,
        resolved: cached.resolved,
        cached: true,
        offline: true
      };
    }
    return { kecamatan: '-', daerah: '-', resolved: false, offline: true };
  }

  const existingFlight = inFlightRequests.get(key);
  if (existingFlight && !options?.forceRefresh) {
    return existingFlight;
  }

  const fetcher = options?.fetcher || fetch;

  const task = (async (): Promise<ClientReverseGeocodeResult> => {
    try {
      const response = await fetcher(
        `/api/geo/reverse?lat=${encodeURIComponent(lat.toFixed(6))}&lng=${encodeURIComponent(
          lng.toFixed(6)
        )}`,
        {
          method: 'GET',
          credentials: 'include',
          headers: getAuthHeaders()
        }
      );

      if (!response.ok) {
        return { kecamatan: '-', daerah: '-', resolved: false };
      }

      const data = await response.json().catch(() => null);
      const kecamatan =
        typeof data?.kecamatan === 'string' && data.kecamatan.trim()
          ? data.kecamatan.trim()
          : '-';
      const daerah =
        typeof data?.daerah === 'string' && data.daerah.trim() ? data.daerah.trim() : '-';
      const resolved = kecamatan !== '-' || daerah !== '-';

      const entry: ClientCacheEntry = {
        kecamatan,
        daerah,
        resolved,
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS
      };

      if (resolved) {
        clientGeoCache.set(key, entry);
        lastResolvedAnchor = {
          latitude: lat,
          longitude: lng,
          kecamatan,
          daerah,
          resolved,
          updatedAt: Date.now()
        };
      }

      return { kecamatan, daerah, resolved };
    } catch {
      return { kecamatan: '-', daerah: '-', resolved: false };
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, task);
  return task;
}
