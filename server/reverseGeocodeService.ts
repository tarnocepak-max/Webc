import {
  isMeaningfulAddressValue,
  normalizeDaerahLabel,
  normalizeKecamatanLabel
} from '../src/utils/addressFormatter.ts';

export interface ReverseGeocodeResult {
  kecamatan: string | null;
  daerah: string | null;
  address: string | null;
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

export const REVERSE_GEOCODE_CACHE_TTL_MS = 15 * 60 * 1000;
export const REVERSE_GEOCODE_ADDRESS_PRECISION = 5;
export const REVERSE_GEOCODE_AREA_PRECISION = 3;

const CACHE_TTL_MS = REVERSE_GEOCODE_CACHE_TTL_MS;
const MAX_CACHE_ENTRIES = 1000;
const NOMINATIM_MIN_INTERVAL_MS = 1050;
const NOMINATIM_TIMEOUT_MS = 4000;

interface AreaCacheEntry {
  kecamatan: string | null;
  daerah: string | null;
  provider: string;
  expiresAt: number;
}

interface AddressCacheEntry extends AreaCacheEntry {
  address: string | null;
}

const reverseGeocodeAreaCache = new Map<string, AreaCacheEntry>();
const reverseGeocodeAddressCache = new Map<string, AddressCacheEntry>();
let nominatimThrottleTail: Promise<void> = Promise.resolve();
let lastNominatimRequestAtMs = 0;

export function clearServerReverseGeocodeCache(): void {
  reverseGeocodeAreaCache.clear();
  reverseGeocodeAddressCache.clear();
  lastNominatimRequestAtMs = 0;
}

/**
 * High-precision cache key (5 decimals, ~1.1m) safe for street/building reverse geocoding.
 */
export function buildReverseGeocodeCacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(REVERSE_GEOCODE_ADDRESS_PRECISION)},${lng.toFixed(REVERSE_GEOCODE_ADDRESS_PRECISION)}`;
}

/**
 * Coarse cache key (3 decimals, ~111m) reserved strictly for kecamatan/daerah area lookups.
 */
export function buildReverseGeocodeAreaCacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(REVERSE_GEOCODE_AREA_PRECISION)},${lng.toFixed(REVERSE_GEOCODE_AREA_PRECISION)}`;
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

function normalizeAdminComparisonKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(
      /^(?:kelurahan|kel|desa|ds|kecamatan|kec|kota administrasi|kota adm|kotamadya|kodya|kota|kabupaten|kab|provinsi|prov)\s+/i,
      ''
    )
    .trim();
}

function cleanAddressComponent(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/^[,;\s]+|[,;\s]+$/g, '')
    .trim();
  if (!cleaned || !isMeaningfulAddressValue(cleaned)) return '';
  return cleaned
    .replace(/^kota\s+administrasi\s+/i, 'Kota ')
    .replace(/^kota\s+adm\.?\s+/i, 'Kota ');
}

function pickAddressComponent(address: Record<string, unknown>, key: string): string {
  return cleanAddressComponent(address[key]);
}

/**
 * Formats Nominatim `address` details into a concise Indonesian address string without
 * fabricating missing components or repeating administrative names.
 */
export function formatNominatimAddress(address?: Record<string, unknown> | null): string | null {
  if (!address || typeof address !== 'object') {
    return null;
  }

  const houseNumber = pickAddressComponent(address, 'house_number');
  const road = pickAddressComponent(address, 'road');
  const residential = pickAddressComponent(address, 'residential');
  const neighbourhood = pickAddressComponent(address, 'neighbourhood');
  const suburb = pickAddressComponent(address, 'suburb');
  const cityDistrict = pickAddressComponent(address, 'city_district');
  const city = pickAddressComponent(address, 'city');
  const county = pickAddressComponent(address, 'county');
  const state = pickAddressComponent(address, 'state');
  const postcode = pickAddressComponent(address, 'postcode');
  const country = pickAddressComponent(address, 'country');

  let streetLine = '';
  if (road && houseNumber) {
    const roadNorm = road.toLowerCase();
    const numNorm = houseNumber.toLowerCase().replace(/^no\.?\s*/i, '').trim();
    const roadHasHouseNo =
      numNorm.length > 0 && new RegExp(`(?:^|\\b)${numNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\b|$)`).test(roadNorm);
    if (roadHasHouseNo) {
      streetLine = road;
    } else if (/^no\.?\s/i.test(houseNumber)) {
      streetLine = `${road} ${houseNumber}`;
    } else {
      streetLine = `${road} No. ${houseNumber}`;
    }
  } else if (road) {
    streetLine = road;
  } else if (houseNumber) {
    streetLine = /^no\.?\s/i.test(houseNumber) ? houseNumber : `No. ${houseNumber}`;
  }

  const parts: string[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (rawValue: string) => {
    const val = rawValue.trim();
    if (!val) return;
    const key = normalizeAdminComparisonKey(val);
    if (!key || seenKeys.has(key)) return;
    seenKeys.add(key);
    parts.push(val);
  };

  pushUnique(streetLine);
  pushUnique(residential);
  pushUnique(neighbourhood);
  pushUnique(suburb);
  pushUnique(cityDistrict);
  pushUnique(city);
  pushUnique(county);

  if (state) {
    const stateKey = normalizeAdminComparisonKey(state);
    if (stateKey && !seenKeys.has(stateKey)) {
      seenKeys.add(stateKey);
      if (postcode && !seenKeys.has(normalizeAdminComparisonKey(postcode))) {
        seenKeys.add(normalizeAdminComparisonKey(postcode));
        parts.push(`${state} ${postcode}`);
      } else {
        parts.push(state);
      }
    } else if (postcode) {
      pushUnique(postcode);
    }
  } else if (postcode) {
    pushUnique(postcode);
  }

  pushUnique(country);

  if (parts.length === 0) {
    return null;
  }

  return parts.join(', ');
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

function setBoundedCacheEntry<T>(cache: Map<string, T>, key: string, entry: T): void {
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, entry);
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
    includeAddress?: boolean;
  }
): Promise<ReverseGeocodeResult> {
  const provider = String(options?.provider || process.env.GEOCODER_PROVIDER || 'nominatim')
    .trim()
    .toLowerCase();
  const includeAddress = options?.includeAddress !== false;

  const addressCacheKey = buildReverseGeocodeCacheKey(latitude, longitude);
  const areaCacheKey = buildReverseGeocodeAreaCacheKey(latitude, longitude);
  const now = Date.now();

  if (includeAddress) {
    const cachedAddress = reverseGeocodeAddressCache.get(addressCacheKey);
    if (cachedAddress && cachedAddress.expiresAt > now && cachedAddress.provider === provider) {
      return {
        kecamatan: cachedAddress.kecamatan,
        daerah: cachedAddress.daerah,
        address: cachedAddress.address,
        cached: true,
        provider
      };
    }
  } else {
    const cachedArea = reverseGeocodeAreaCache.get(areaCacheKey);
    if (cachedArea && cachedArea.expiresAt > now && cachedArea.provider === provider) {
      return {
        kecamatan: cachedArea.kecamatan,
        daerah: cachedArea.daerah,
        address: null,
        cached: true,
        provider
      };
    }
  }

  if (provider !== 'nominatim') {
    return {
      kecamatan: null,
      daerah: null,
      address: null,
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
        address: null,
        cached: false,
        provider,
        degraded: true
      };
    }

    const payload = await response.json().catch(() => null);
    const mapped = mapNominatimAddressToArea(payload?.address);
    const formattedAddress = formatNominatimAddress(payload?.address);
    const expiresAt = Date.now() + CACHE_TTL_MS;

    setBoundedCacheEntry(reverseGeocodeAreaCache, areaCacheKey, {
      kecamatan: mapped.kecamatan,
      daerah: mapped.daerah,
      provider,
      expiresAt
    });
    setBoundedCacheEntry(reverseGeocodeAddressCache, addressCacheKey, {
      kecamatan: mapped.kecamatan,
      daerah: mapped.daerah,
      address: formattedAddress,
      provider,
      expiresAt
    });

    return {
      kecamatan: mapped.kecamatan,
      daerah: mapped.daerah,
      address: includeAddress ? formattedAddress : null,
      cached: false,
      provider
    };
  } catch {
    return {
      kecamatan: null,
      daerah: null,
      address: null,
      cached: false,
      provider,
      degraded: true
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}
