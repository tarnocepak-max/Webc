import { normalizeDaerahLabel, normalizeKecamatanLabel } from '../src/utils/addressFormatter.ts';

export interface ReverseGeocodeResult {
  kecamatan: string | null;
  daerah: string | null;
  cached: boolean;
  provider: string;
  degraded?: boolean;
}

export interface ReverseGeocodeFetcherResponse {
  ok: boolean;
  status: number;
  json: () => Promise<any>;
}

export type ReverseGeocodeFetcher = (
  url: string,
  init: {
    headers: Record<string, string>;
    signal: AbortSignal;
  }
) => Promise<ReverseGeocodeFetcherResponse>;

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;
const NOMINATIM_MIN_INTERVAL_MS = 1050;
const NOMINATIM_TIMEOUT_MS = 4000;

interface CacheEntry {
  kecamatan: string | null;
  daerah: string | null;
  provider: string;
  expiresAt: number;
}

const reverseGeocodeCache = new Map<string, CacheEntry>();
let nominatimThrottleTail: Promise<void> = Promise.resolve();
let lastNominatimRequestAtMs = 0;

export function clearServerReverseGeocodeCache(): void {
  reverseGeocodeCache.clear();
  lastNominatimRequestAtMs = 0;
}

export function buildReverseGeocodeCacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(3)},${lng.toFixed(3)}`;
}

export function validateReverseGeocodeCoordinates(
  rawLat: unknown,
  rawLng: unknown
): { valid: true; latitude: number; longitude: number } | { valid: false; error: string } {
  if (
    rawLat === undefined ||
    rawLat === null ||
    rawLat === '' ||
    rawLng === undefined ||
    rawLng === null ||
    rawLng === ''
  ) {
    return { valid: false, error: 'Parameter koordinat lat dan lng wajib diisi.' };
  }

  const latitude = typeof rawLat === 'number' ? rawLat : Number(String(rawLat).trim());
  const longitude = typeof rawLng === 'number' ? rawLng : Number(String(rawLng).trim());

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { valid: false, error: 'Koordinat lat dan lng harus berupa angka valid.' };
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { valid: false, error: 'Koordinat lat/lng berada di luar batas geografis valid.' };
  }
  if (Math.abs(latitude) < 0.000001 && Math.abs(longitude) < 0.000001) {
    return { valid: false, error: 'Koordinat (0, 0) tidak valid untuk reverse geocoding.' };
  }
  return { valid: true, latitude, longitude };
}

export function mapNominatimAddressToArea(address?: Record<string, unknown> | null): {
  kecamatan: string | null;
  daerah: string | null;
} {
  if (!address || typeof address !== 'object') {
    return { kecamatan: null, daerah: null };
  }

  const pickString = (...keys: string[]): string => {
    for (const k of keys) {
      const val = address[k];
      if (typeof val === 'string' && val.trim()) {
        return val.trim();
      }
    }
    return '';
  };

  const rawKecamatan = pickString('city_district', 'suburb', 'subdistrict', 'district');
  const rawDaerah = pickString('city', 'county', 'municipality', 'regency', 'town', 'state_district');

  const kecamatan = normalizeKecamatanLabel(rawKecamatan) || null;
  const daerah = normalizeDaerahLabel(rawDaerah) || null;

  return { kecamatan, daerah };
}

async function waitForNominatimSlot(minIntervalMs: number = NOMINATIM_MIN_INTERVAL_MS): Promise<void> {
  const prev = nominatimThrottleTail;
  let release!: () => void;
  nominatimThrottleTail = new Promise<void>(resolve => {
    release = resolve;
  });

  await prev;
  try {
    const now = Date.now();
    const elapsed = now - lastNominatimRequestAtMs;
    if (elapsed < minIntervalMs) {
      await new Promise(resolve => setTimeout(resolve, minIntervalMs - elapsed));
    }
    lastNominatimRequestAtMs = Date.now();
  } finally {
    release();
  }
}

function setCacheEntry(key: string, entry: CacheEntry): void {
  if (reverseGeocodeCache.size >= MAX_CACHE_ENTRIES && !reverseGeocodeCache.has(key)) {
    const oldestKey = reverseGeocodeCache.keys().next().value;
    if (oldestKey !== undefined) {
      reverseGeocodeCache.delete(oldestKey);
    }
  }
  reverseGeocodeCache.set(key, entry);
}

export async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number,
  options?: {
    fetcher?: ReverseGeocodeFetcher;
    provider?: string;
    timeoutMs?: number;
    minIntervalMs?: number;
    bypassThrottle?: boolean;
  }
): Promise<ReverseGeocodeResult> {
  const provider = String(options?.provider || process.env.GEOCODER_PROVIDER || 'nominatim')
    .trim()
    .toLowerCase();

  const cacheKey = buildReverseGeocodeCacheKey(latitude, longitude);
  const cachedEntry = reverseGeocodeCache.get(cacheKey);
  if (cachedEntry && cachedEntry.expiresAt > Date.now() && cachedEntry.provider === provider) {
    return {
      kecamatan: cachedEntry.kecamatan,
      daerah: cachedEntry.daerah,
      cached: true,
      provider
    };
  }

  if (provider !== 'nominatim') {
    return {
      kecamatan: null,
      daerah: null,
      cached: false,
      provider,
      degraded: true
    };
  }

  const userAgent =
    String(process.env.GEOCODER_USER_AGENT || '').trim() ||
    'MoraJaws-FieldOps/1.0 (ops@morajaws.local)';
  const timeoutMs = options?.timeoutMs ?? NOMINATIM_TIMEOUT_MS;
  const fetcher: ReverseGeocodeFetcher =
    options?.fetcher || ((url, init) => fetch(url, init as RequestInit));

  if (!options?.bypassThrottle) {
    await waitForNominatimSlot(options?.minIntervalMs ?? NOMINATIM_MIN_INTERVAL_MS);
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      latitude.toFixed(6)
    )}&lon=${encodeURIComponent(longitude.toFixed(6))}&accept-language=id&addressdetails=1`;

    const response = await fetcher(url, {
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'id',
        'User-Agent': userAgent
      },
      signal: controller.signal
    });

    if (!response.ok) {
      return {
        kecamatan: null,
        daerah: null,
        cached: false,
        provider,
        degraded: true
      };
    }

    const payload = await response.json().catch(() => null);
    const mapped = mapNominatimAddressToArea(payload?.address);

    setCacheEntry(cacheKey, {
      kecamatan: mapped.kecamatan,
      daerah: mapped.daerah,
      provider,
      expiresAt: Date.now() + CACHE_TTL_MS
    });

    return {
      kecamatan: mapped.kecamatan,
      daerah: mapped.daerah,
      cached: false,
      provider
    };
  } catch {
    return {
      kecamatan: null,
      daerah: null,
      cached: false,
      provider,
      degraded: true
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}
