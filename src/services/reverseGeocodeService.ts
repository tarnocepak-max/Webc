import { getAuthHeaders } from './authService.ts';
import { calculateHaversineDistanceMeters, isValidCoordinatePair } from './mapsService.ts';
import { createCombinedSignal } from '../utils/apiClient.ts';

export interface ClientReverseGeocodeResult {
  kecamatan: string;
  daerah: string;
  resolved: boolean;
  cached?: boolean;
  offline?: boolean;
}

export interface ClientReverseGeocodeAddressResult {
  address: string | null;
  kecamatan: string | null;
  daerah: string | null;
  resolved: boolean;
  cached?: boolean;
  offline?: boolean;
  aborted?: boolean;
}

export const CLIENT_REVERSE_GEOCODE_CACHE_TTL_MS = 15 * 60 * 1000;
export const CLIENT_ADDRESS_CACHE_PRECISION = 5;
const CLIENT_CACHE_TTL_MS = CLIENT_REVERSE_GEOCODE_CACHE_TTL_MS;
const MIN_MOVE_THRESHOLD_METERS = 50;
const CLIENT_ADDRESS_TIMEOUT_MS = 6000;
const MAX_CLIENT_CACHE_ENTRIES = 200;

interface ClientCacheEntry {
  kecamatan: string;
  daerah: string;
  resolved: boolean;
  expiresAt: number;
}

interface ClientAddressCacheEntry {
  address: string | null;
  kecamatan: string | null;
  daerah: string | null;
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
const clientAddressCache = new Map<string, ClientAddressCacheEntry>();
const inFlightRequests = new Map<string, Promise<ClientReverseGeocodeResult>>();
let lastResolvedAnchor: LastResolvedAnchor | null = null;

export function clearClientReverseGeocodeCache(): void {
  clientGeoCache.clear();
  clientAddressCache.clear();
  inFlightRequests.clear();
  lastResolvedAnchor = null;
}

function buildAreaKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}

export function buildClientAddressCacheKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(CLIENT_ADDRESS_CACHE_PRECISION)},${longitude.toFixed(CLIENT_ADDRESS_CACHE_PRECISION)}`;
}

function setBoundedMapEntry<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.size >= MAX_CLIENT_CACHE_ENTRIES && !map.has(key)) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

/**
 * Resolves kecamatan & daerah from live GPS coordinates via backend `/api/geo/reverse?scope=area`.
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
  const key = buildAreaKey(lat, lng);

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
        )}&scope=area`,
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
        setBoundedMapEntry(clientGeoCache, key, entry);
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

/**
 * Resolves a human-readable Indonesian address from GPS coordinates via backend `/api/geo/reverse`.
 * Uses a strict 5-decimal cache key (~1.1m) so adjacent locations never reuse the wrong street address.
 * Never throws or blocks check-in; respects caller AbortSignal and bounded timeout.
 */
export async function resolveAddressFromCoordinates(
  latitude?: number | null,
  longitude?: number | null,
  options?: {
    fetcher?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    signal?: AbortSignal;
    timeoutMs?: number;
    forceRefresh?: boolean;
  }
): Promise<ClientReverseGeocodeAddressResult> {
  if (options?.signal?.aborted) {
    return { address: null, kecamatan: null, daerah: null, resolved: false, aborted: true };
  }

  if (!isValidCoordinatePair(latitude, longitude)) {
    return { address: null, kecamatan: null, daerah: null, resolved: false };
  }

  const lat = Number(latitude);
  const lng = Number(longitude);
  const now = Date.now();
  const key = buildClientAddressCacheKey(lat, lng);

  if (!options?.forceRefresh) {
    const cached = clientAddressCache.get(key);
    if (cached && cached.expiresAt > now) {
      return {
        address: cached.address,
        kecamatan: cached.kecamatan,
        daerah: cached.daerah,
        resolved: cached.resolved,
        cached: true
      };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = clientAddressCache.get(key);
    if (cached && cached.resolved && cached.address) {
      return {
        address: cached.address,
        kecamatan: cached.kecamatan,
        daerah: cached.daerah,
        resolved: true,
        cached: true,
        offline: true
      };
    }
    return { address: null, kecamatan: null, daerah: null, resolved: false, offline: true };
  }

  const fetcher = options?.fetcher || fetch;
  const timeoutMs = options?.timeoutMs ?? CLIENT_ADDRESS_TIMEOUT_MS;
  const { signal, cleanup } = createCombinedSignal(options?.signal, timeoutMs);

  try {
    const response = await fetcher(
      `/api/geo/reverse?lat=${encodeURIComponent(lat.toFixed(6))}&lng=${encodeURIComponent(
        lng.toFixed(6)
      )}`,
      {
        method: 'GET',
        credentials: 'include',
        headers: getAuthHeaders(),
        signal
      }
    );

    if (options?.signal?.aborted) {
      return { address: null, kecamatan: null, daerah: null, resolved: false, aborted: true };
    }

    if (!response.ok) {
      return { address: null, kecamatan: null, daerah: null, resolved: false };
    }

    const data = await response.json().catch(() => null);
    if (options?.signal?.aborted) {
      return { address: null, kecamatan: null, daerah: null, resolved: false, aborted: true };
    }

    const rawAddress = typeof data?.address === 'string' ? data.address.trim() : '';
    const address = rawAddress || null;
    const kecamatan =
      typeof data?.kecamatan === 'string' && data.kecamatan.trim()
        ? data.kecamatan.trim()
        : null;
    const daerah =
      typeof data?.daerah === 'string' && data.daerah.trim() ? data.daerah.trim() : null;
    const resolved = Boolean(address);

    if (resolved) {
      setBoundedMapEntry(clientAddressCache, key, {
        address,
        kecamatan,
        daerah,
        resolved: true,
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS
      });
    }

    return { address, kecamatan, daerah, resolved };
  } catch {
    if (options?.signal?.aborted) {
      return { address: null, kecamatan: null, daerah: null, resolved: false, aborted: true };
    }
    return { address: null, kecamatan: null, daerah: null, resolved: false };
  } finally {
    cleanup();
  }
}
