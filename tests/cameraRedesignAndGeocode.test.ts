import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {
  buildReverseGeocodeAreaCacheKey,
  buildReverseGeocodeCacheKey,
  clearServerReverseGeocodeCache,
  formatNominatimAddress,
  mapNominatimAddressToArea,
  reverseGeocodeCoordinates,
  validateReverseGeocodeCoordinates
} from '../server/reverseGeocodeService.ts';
import {
  buildClientAddressCacheKey,
  clearClientReverseGeocodeCache,
  resolveAddressFromCoordinates,
  resolveAreaFromCoordinates
} from '../src/services/reverseGeocodeService.ts';
import { buildWatermarkLines } from '../src/services/geolocationService.ts';
import { computeObjectCoverCropRect } from '../src/utils/cameraCrop.ts';
import { createExpressApp, db, SERVER_SESSIONS, invalidateGlobalConfigCache } from '../server.ts';
import { hashPasswordWithBcrypt } from '../server/customAuthService.ts';
import { setupIsolatedLocalDb } from './helpers/isolatedLocalDb.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Reverse geocoder server helper validates bounds, formats Indonesian address without duplication, separates 5-decimal address cache from 3-decimal area cache, and degrades safely', async () => {
  clearServerReverseGeocodeCache();

  assert.equal(validateReverseGeocodeCoordinates('', '106.6').valid, false);
  assert.equal(validateReverseGeocodeCoordinates('91', '106.6').valid, false);
  assert.equal(validateReverseGeocodeCoordinates('-6.3', '181').valid, false);
  assert.equal(validateReverseGeocodeCoordinates('0', '0').valid, false);
  assert.deepEqual(validateReverseGeocodeCoordinates('-6.301245', '106.652310'), {
    valid: true,
    latitude: -6.301245,
    longitude: 106.65231
  });

  // Cache key precision checks
  assert.equal(buildReverseGeocodeCacheKey(-6.244104, 106.799104), '-6.24410,106.79910');
  assert.equal(buildReverseGeocodeAreaCacheKey(-6.244104, 106.799104), '-6.244,106.799');

  const mapped = mapNominatimAddressToArea({
    suburb: 'Serpong Utara',
    city: 'Kota Tangerang Selatan'
  });
  assert.equal(mapped.kecamatan, 'Kec. Serpong Utara');
  assert.equal(mapped.daerah, 'Kota Tangerang Selatan');

  // Full Indonesian address formatting with deduplication
  assert.equal(
    formatNominatimAddress({
      house_number: '12',
      road: 'Jl. Melati',
      residential: 'Cluster Melati',
      neighbourhood: 'RW 04',
      suburb: 'Serpong Utara',
      city_district: 'Kecamatan Serpong Utara',
      city: 'Kota Administrasi Tangerang Selatan',
      county: 'Tangerang Selatan',
      state: 'Banten',
      postcode: '15323',
      country: 'Indonesia'
    }),
    'Jl. Melati No. 12, Cluster Melati, RW 04, Serpong Utara, Kota Tangerang Selatan, Banten 15323, Indonesia'
  );

  // Partial address must NOT fabricate house numbers or missing parts
  assert.equal(
    formatNominatimAddress({
      road: 'Jl. Sudirman',
      city: 'Jakarta Selatan',
      state: 'DKI Jakarta'
    }),
    'Jl. Sudirman, Jakarta Selatan, DKI Jakarta'
  );

  // Road already containing house number does not duplicate number
  assert.equal(
    formatNominatimAddress({
      road: 'Jl. Sudirman 10',
      house_number: '10',
      city: 'Jakarta Selatan'
    }),
    'Jl. Sudirman 10, Jakarta Selatan'
  );

  // Empty / placeholder provider address returns null
  assert.equal(formatNominatimAddress(null), null);
  assert.equal(formatNominatimAddress({}), null);
  assert.equal(formatNominatimAddress({ road: '-', city: 'N/A' }), null);

  let fetchCalls = 0;
  const mockDynamicFetcher = async (url: string) => {
    fetchCalls += 1;
    assert.ok(url.includes('accept-language=id'));
    const isSecondSpot = url.includes('lat=-6.244400');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        address: isSecondSpot
          ? {
              road: 'Jl. Senopati',
              house_number: '8',
              city_district: 'Kecamatan Kebayoran Baru',
              city: 'Kota Administrasi Jakarta Selatan',
              state: 'DKI Jakarta'
            }
          : {
              road: 'Jl. Gunawarman',
              house_number: '15',
              city_district: 'Kecamatan Kebayoran Baru',
              city: 'Kota Administrasi Jakarta Selatan',
              state: 'DKI Jakarta'
            }
      })
    };
  };

  const first = await reverseGeocodeCoordinates(-6.244101, 106.799101, {
    fetcher: mockDynamicFetcher,
    bypassThrottle: true
  });
  assert.equal(first.kecamatan, 'Kec. Kebayoran Baru');
  assert.equal(first.daerah, 'Kota Jakarta Selatan');
  assert.equal(first.address, 'Jl. Gunawarman No. 15, Kecamatan Kebayoran Baru, Kota Jakarta Selatan, DKI Jakarta');
  assert.equal(first.cached, false);
  assert.equal(fetchCalls, 1);

  // Within same 5-decimal grid cell (~0.4m) -> address cache hit, 0 network requests
  const sameCell = await reverseGeocodeCoordinates(-6.244104, 106.799104, {
    fetcher: mockDynamicFetcher,
    bypassThrottle: true
  });
  assert.equal(sameCell.address, first.address);
  assert.equal(sameCell.cached, true);
  assert.equal(fetchCalls, 1);

  // Different street ~35m away (same 3-decimal cell!) MUST miss address cache and NOT return wrong address
  const nearbyDifferentLocation = await reverseGeocodeCoordinates(-6.2444, 106.7994, {
    fetcher: mockDynamicFetcher,
    bypassThrottle: true
  });
  assert.equal(nearbyDifferentLocation.cached, false);
  assert.equal(nearbyDifferentLocation.address, 'Jl. Senopati No. 8, Kecamatan Kebayoran Baru, Kota Jakarta Selatan, DKI Jakarta');
  assert.equal(fetchCalls, 2);

  // Area-only lookup (includeAddress: false) still reuses the 3-decimal area cache without returning street address
  const areaCached = await reverseGeocodeCoordinates(-6.2442, 106.7992, {
    fetcher: mockDynamicFetcher,
    bypassThrottle: true,
    includeAddress: false
  });
  assert.equal(areaCached.cached, true);
  assert.equal(areaCached.kecamatan, 'Kec. Kebayoran Baru');
  assert.equal(areaCached.daerah, 'Kota Jakarta Selatan');
  assert.equal(areaCached.address, null);
  assert.equal(fetchCalls, 2);

  // Timeout / network failure degrades gracefully without throwing
  clearServerReverseGeocodeCache();
  const degraded = await reverseGeocodeCoordinates(-6.2, 106.8, {
    bypassThrottle: true,
    fetcher: async () => {
      throw new Error('AbortError');
    }
  });
  assert.equal(degraded.kecamatan, null);
  assert.equal(degraded.daerah, null);
  assert.equal(degraded.address, null);
  assert.equal(degraded.degraded, true);
});

test('Client resolveAreaFromCoordinates enforces 50m movement threshold and offline fallback', async () => {
  clearClientReverseGeocodeCache();

  const invalid = await resolveAreaFromCoordinates(0, 0);
  assert.deepEqual(invalid, { kecamatan: '-', daerah: '-', resolved: false });

  let calls = 0;
  const mockClientFetch = async (url: RequestInfo | URL) => {
    calls += 1;
    assert.ok(String(url).includes('scope=area'));
    return {
      ok: true,
      json: async () => ({
        kecamatan: 'Kec. Serpong Utara',
        daerah: 'Tangerang Selatan'
      })
    } as unknown as Response;
  };

  const r1 = await resolveAreaFromCoordinates(-6.2501, 106.6501, { fetcher: mockClientFetch });
  assert.equal(r1.kecamatan, 'Kec. Serpong Utara');
  assert.equal(r1.daerah, 'Tangerang Selatan');
  assert.equal(r1.resolved, true);
  assert.equal(calls, 1);

  // Move ~15 meters -> served from 50m anchor cache without API call
  const r2 = await resolveAreaFromCoordinates(-6.2502, 106.6501, { fetcher: mockClientFetch });
  assert.equal(r2.cached, true);
  assert.equal(calls, 1);

  // Simulate offline for uncached coordinate -> instant "-" fallback
  const prevNav = (globalThis as any).navigator;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false }
    });
    const offline = await resolveAreaFromCoordinates(-6.91, 107.61, { fetcher: mockClientFetch });
    assert.deepEqual(offline, {
      kecamatan: '-',
      daerah: '-',
      resolved: false,
      offline: true
    });
  } finally {
    if (prevNav === undefined) {
      delete (globalThis as any).navigator;
    } else {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: prevNav
      });
    }
  }
});

test('Client resolveAddressFromCoordinates enforces 5-decimal cache, empty response, timeout, offline, and abort cancellation', async () => {
  clearClientReverseGeocodeCache();

  assert.equal(buildClientAddressCacheKey(-6.338901, 106.667728), '-6.33890,106.66773');

  // 1. Invalid coords fail cleanly
  const bad = await resolveAddressFromCoordinates(0, 0);
  assert.deepEqual(bad, { address: null, kecamatan: null, daerah: null, resolved: false });

  // 2. Success + 5-decimal cache hit + cache miss on nearby different location (~35m away)
  let calls = 0;
  const addrFetcher = async (url: RequestInfo | URL) => {
    calls += 1;
    const urlStr = String(url);
    assert.equal(urlStr.includes('scope=area'), false);
    const isB = urlStr.includes('lat=-6.339200');
    return {
      ok: true,
      json: async () => ({
        kecamatan: 'Kec. Setu',
        daerah: 'Kota Tangerang Selatan',
        address: isB
          ? 'Jl. Raya Puspiptek No. 20, Setu, Kota Tangerang Selatan'
          : 'Jl. Tekno Widya No. 5, Setu, Kota Tangerang Selatan'
      })
    } as unknown as Response;
  };

  const a1 = await resolveAddressFromCoordinates(-6.338901, 106.667728, { fetcher: addrFetcher });
  assert.equal(a1.resolved, true);
  assert.equal(a1.address, 'Jl. Tekno Widya No. 5, Setu, Kota Tangerang Selatan');
  assert.equal(calls, 1);

  // Same 5-decimal cell -> cached
  const aSame = await resolveAddressFromCoordinates(-6.338904, 106.667726, { fetcher: addrFetcher });
  assert.equal(aSame.cached, true);
  assert.equal(aSame.address, a1.address);
  assert.equal(calls, 1);

  // Nearby different location (~33m away) -> fresh fetch, never stale address
  const aDifferent = await resolveAddressFromCoordinates(-6.3392, 106.667728, { fetcher: addrFetcher });
  assert.equal(aDifferent.resolved, true);
  assert.equal(aDifferent.address, 'Jl. Raya Puspiptek No. 20, Setu, Kota Tangerang Selatan');
  assert.equal(calls, 2);

  // 3. Empty provider address returns resolved: false without caching empty text
  const emptyRes = await resolveAddressFromCoordinates(-6.5, 106.9, {
    fetcher: async () =>
      ({
        ok: true,
        json: async () => ({ kecamatan: null, daerah: null, address: '' })
      } as unknown as Response)
  });
  assert.deepEqual(emptyRes, { address: null, kecamatan: null, daerah: null, resolved: false });

  // 4. Timeout aborts and returns unavailable cleanly without throwing
  const timeoutRes = await resolveAddressFromCoordinates(-6.6, 106.9, {
    timeoutMs: 30,
    fetcher: (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('Timeout')));
      })
  });
  assert.deepEqual(timeoutRes, { address: null, kecamatan: null, daerah: null, resolved: false });

  // 5. Caller abort prevents stale request from resolving as valid address
  const controller = new AbortController();
  const pendingPromise = resolveAddressFromCoordinates(-6.7, 106.9, {
    signal: controller.signal,
    fetcher: () =>
      new Promise(resolve => {
        setTimeout(() => {
          resolve({
            ok: true,
            json: async () => ({ address: 'Jl. Lama Terlambat' })
          } as unknown as Response);
        }, 40);
      })
  });
  controller.abort();
  const abortedRes = await pendingPromise;
  assert.equal(abortedRes.aborted, true);
  assert.equal(abortedRes.resolved, false);
  assert.equal(abortedRes.address, null);

  // 6. Offline returns offline: true for uncached coords
  const prevNav = (globalThis as any).navigator;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false }
    });
    const offline = await resolveAddressFromCoordinates(-6.91, 107.61, { fetcher: addrFetcher });
    assert.deepEqual(offline, {
      address: null,
      kecamatan: null,
      daerah: null,
      resolved: false,
      offline: true
    });
  } finally {
    if (prevNav === undefined) {
      delete (globalThis as any).navigator;
    } else {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: prevNav
      });
    }
  }
});

test('Shared buildWatermarkLines and computeObjectCoverCropRect produce consistent HUD/canvas lines and 1:1 WYSIWYG crop', () => {
  const lines = buildWatermarkLines({
    woNumber: 'WO-2026-0091',
    slotTitle: 'Foto Rumah Pelanggan',
    technicianName: 'Budi Santoso',
    customerId: 'CID-881234',
    kecamatan: 'Kec. Serpong Utara',
    daerah: 'Tangerang Selatan',
    capturedAtIso: '2026-12-03T07:32:08.000Z',
    latitude: -6.301245,
    longitude: 106.65231,
    accuracyMeters: 8
  });

  assert.equal(lines.length, 6);
  assert.equal(lines[0].text, 'MORAJAWS EVIDENCE • WO-2026-0091 • Budi Santoso');
  assert.equal(lines[0].color, '#93C5FD');
  assert.equal(lines[1].text, 'Koordinat: -6.301245, 106.652310 (±8m)');
  assert.equal(lines[1].color, '#6EE7B7');
  assert.equal(lines[2].text, 'Kecamatan: Kec. Serpong Utara');
  assert.equal(lines[3].text, 'Daerah: Tangerang Selatan');
  assert.equal(lines[4].text, 'Customer ID: CID-881234');
  assert.equal(lines[5].dividerBefore, true);
  assert.match(lines[5].text, /^Waktu: .*14:32:08 WIB$/);

  const fallbackLines = buildWatermarkLines({
    woNumber: '',
    slotTitle: 'Test',
    technicianName: '',
    capturedAtIso: '2026-12-03T07:32:08.000Z'
  });
  assert.equal(fallbackLines[1].text, 'Koordinat: -');
  assert.equal(fallbackLines[2].text, 'Kecamatan: -');
  assert.equal(fallbackLines[3].text, 'Daerah: -');
  assert.equal(fallbackLines[4].text, 'Customer ID: -');

  // 16:9 landscape camera inside 9:16 portrait screen crops sides equally and scales with digital zoom
  const crop1x = computeObjectCoverCropRect({
    videoWidth: 1920,
    videoHeight: 1080,
    viewportWidth: 360,
    viewportHeight: 640,
    digitalZoomScale: 1
  });
  assert.equal(crop1x.sh, 1080);
  assert.ok(Math.abs(crop1x.sw - 607.5) < 0.1);
  assert.ok(crop1x.sx > 600);

  const crop2x = computeObjectCoverCropRect({
    videoWidth: 1920,
    videoHeight: 1080,
    viewportWidth: 360,
    viewportHeight: 640,
    digitalZoomScale: 2
  });
  assert.ok(Math.abs(crop2x.sh - 540) < 0.1);
  assert.ok(Math.abs(crop2x.sw - crop1x.sw / 2) < 0.1);
});

import { PHOTO_SLOT_CONFIG } from '../src/constants/photoEvidenceConfig.ts';

test('Installer camera UI & LiveChat enforce live camera only without affecting Dispatch/Leader/SuperAdmin', () => {
  const strictLiveCameraFiles = [
    'src/components/camera/GeoTagCameraCheckInModal.tsx',
    'src/components/camera/BarcodeScannerModal.tsx'
  ];

  for (const rel of strictLiveCameraFiles) {
    const src = read(rel);
    assert.equal(src.includes('type="file"'), false, `${rel} must not contain <input type="file">`);
    assert.equal(src.includes('capture="environment"'), false, `${rel} must not use capture="environment"`);
    assert.equal(src.includes('Foto / Galeri'), false, `${rel} must not contain gallery upload wording`);
    assert.equal(src.includes("captureMethod: 'gallery'"), false, `${rel} must not emit gallery captureMethod`);
    assert.ok(src.includes('h-[100dvh]'), `${rel} must use fullscreen 100dvh viewport`);
    assert.ok(src.includes('--theme-'), `${rel} must use theme CSS variables`);
    assert.ok(src.includes('drawVideoWysiwygFrame'), `${rel} must capture using WYSIWYG crop helper`);
    assert.ok(src.includes('buildWatermarkLines'), `${rel} must render shared watermark HUD`);
  }

  // GeoTagCameraModal preserves live camera enforcement by default (allowGallery = false)
  // and only renders <input type="file"> strictly inside an {allowGallery && (...)} block.
  const geoModalSrc = read('src/components/camera/GeoTagCameraModal.tsx');
  assert.equal(geoModalSrc.includes('capture="environment"'), false, 'GeoTagCameraModal must not use capture="environment"');
  assert.equal(geoModalSrc.includes('Foto / Galeri'), false, 'GeoTagCameraModal must not contain gallery upload wording');
  assert.ok(geoModalSrc.includes('h-[100dvh]'), 'GeoTagCameraModal must use fullscreen 100dvh viewport');
  assert.ok(geoModalSrc.includes('--theme-'), 'GeoTagCameraModal must use theme CSS variables');
  assert.ok(geoModalSrc.includes('drawVideoWysiwygFrame'), 'GeoTagCameraModal must capture using WYSIWYG crop helper');
  assert.ok(geoModalSrc.includes('buildWatermarkLines'), 'GeoTagCameraModal must render shared watermark HUD');
  assert.match(geoModalSrc, /allowGallery\s*=\s*false/, 'GeoTagCameraModal must default allowGallery to false');

  const fileInputMatches = geoModalSrc.match(/type="file"/g) || [];
  assert.equal(fileInputMatches.length, 1, 'GeoTagCameraModal must have exactly one type="file" input');
  const guardedFileInputs =
    geoModalSrc.match(/\{allowGallery\s*&&\s*\(\s*<input[\s\S]*?type="file"[\s\S]*?\/>\s*\)\}/g) || [];
  assert.equal(
    guardedFileInputs.length,
    fileInputMatches.length,
    'Every type="file" input in GeoTagCameraModal must be enclosed inside {allowGallery && (...)}'
  );

  const galleryMethodMatches = geoModalSrc.match(/captureMethod:\s*'gallery'/g) || [];
  assert.equal(galleryMethodMatches.length, 1);
  assert.match(
    geoModalSrc,
    /const handleGalleryFileChange = async [\s\S]*?if \(!file \|\| !allowGallery\) return;[\s\S]*?captureMethod:\s*'gallery'/,
    'captureMethod: gallery must be strictly guarded by allowGallery'
  );

  // Photo evidence slots 01-07 strictly enforce allowGallery = false
  for (const slotNo of ['01', '02', '03', '04', '05', '06', '07']) {
    const slot = PHOTO_SLOT_CONFIG.find(s => s.slotNumber === slotNo);
    assert.ok(slot, `Slot ${slotNo} must exist in PHOTO_SLOT_CONFIG`);
    assert.equal(slot.allowGallery, false, `Slot ${slotNo} (${slot.key}) must enforce allowGallery = false`);
  }

  const fullviewSrc = read('src/components/portals/InstallerTicketFullview.tsx');
  assert.match(
    fullviewSrc,
    /<GeoTagCameraModal[\s\S]*?allowGallery=\{Boolean\(cameraModalSlot\.allowGallery\)\}/,
    'InstallerTicketFullview must pass allowGallery strictly from cameraModalSlot.allowGallery'
  );

  // LiveChatComposer defaults cameraOnly = false for Dispatch/SuperAdmin/ContactCentreView
  const composerSrc = read('src/components/chat/LiveChatComposer.tsx');
  assert.match(composerSrc, /cameraOnly = false/);
  assert.match(composerSrc, /\{!cameraOnly && \(/);

  const fullviewChatSrc = read('src/components/portals/fullview/FullviewLiveChatSection.tsx');
  assert.match(fullviewChatSrc, /cameraOnly=\{isInstaller\}/);
  assert.ok(fullviewChatSrc.includes('<GeoTagCameraModal'));
  const fullviewGeoModalCall = fullviewChatSrc.match(/<GeoTagCameraModal[\s\S]*?\/>/);
  assert.ok(fullviewGeoModalCall, 'FullviewLiveChatSection must render <GeoTagCameraModal ... />');
  assert.ok(
    !/\ballowGallery\b/.test(fullviewGeoModalCall[0]) || /\ballowGallery=\{false\}/.test(fullviewGeoModalCall[0]),
    'FullviewLiveChatSection Installer LiveChat must enforce allowGallery=false'
  );

  const ticketChatSrc = read('src/components/chat/TicketLiveChat.tsx');
  assert.match(ticketChatSrc, /cameraOnly=\{isInstaller\}/);
  assert.ok(ticketChatSrc.includes('<GeoTagCameraModal'));
  const ticketGeoModalCall = ticketChatSrc.match(/<GeoTagCameraModal[\s\S]*?\/>/);
  assert.ok(ticketGeoModalCall, 'TicketLiveChat must render <GeoTagCameraModal ... />');
  assert.ok(
    !/\ballowGallery\b/.test(ticketGeoModalCall[0]) || /\ballowGallery=\{false\}/.test(ticketGeoModalCall[0]),
    'TicketLiveChat Installer LiveChat must enforce allowGallery=false'
  );

  // ContactCentreView (Dispatch / SuperAdmin) remains completely untouched without cameraOnly override
  const contactCentreSrc = read('src/components/contact/ContactCentreView.tsx');
  assert.equal(contactCentreSrc.includes('cameraOnly'), false);
});

test('Express GET /api/geo/reverse enforces authentication, validates coordinates, and handles unauthenticated/bad inputs', async () => {
  const iso = setupIsolatedLocalDb({ prefix: 'morajaws-camera-geo-' });
  iso.captureDb(db, SERVER_SESSIONS);
  let server: http.Server | null = null;
  let baseUrl = '';
  let createdSessionId = '';

  try {
    const app = await createExpressApp({ skipVite: true, apiOnly: true });
    server = http.createServer(app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const pwPlain = 'MoraGeo!88';
    const pwHash = await hashPasswordWithBcrypt(pwPlain);
    const instId = `inst-geo-${crypto.randomBytes(4).toString('hex')}`;
    const instUsername = `inst_geo_${crypto.randomBytes(3).toString('hex')}`;

    db.users.push({
      id: instId,
      name: 'Installer Geo',
      username: instUsername,
      email: `${instUsername}@morajaws.test`,
      role: 'installer',
      contractor: 'Mitra Test-01',
      area: 'Jakarta',
      active: true,
      sessionVersion: 1,
      passwordHash: pwHash,
      createdAt: new Date().toISOString()
    });

    // 1. Unauthenticated request blocked with 401
    const unauthRes = await fetch(`${baseUrl}/api/geo/reverse?lat=-6.301245&lng=106.652310`);
    assert.equal(unauthRes.status, 401);

    // 2. Authenticate staff user
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: instUsername, password: pwPlain })
    });
    const loginJson = await loginRes.json();
    assert.equal(loginRes.status, 200);
    createdSessionId = loginJson.sessionId || '';
    const token = loginJson.tokens?.accessToken;
    assert.ok(token);

    // 3. Invalid Null Island rejected with 400
    const badRes = await fetch(`${baseUrl}/api/geo/reverse?lat=0&lng=0`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(badRes.status, 400);

    // 4. Out of bounds rejected with 400
    const oobRes = await fetch(`${baseUrl}/api/geo/reverse?lat=99&lng=106.6`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(oobRes.status, 400);

    // 5. Authenticated valid request returns formatted Indonesian address (mocking Nominatim)
    clearServerReverseGeocodeCache();
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);
      if (urlStr.includes('nominatim.openstreetmap.org/reverse')) {
        return new Response(
          JSON.stringify({
            address: {
              house_number: '12',
              road: 'Jl. Tekno Widya',
              suburb: 'Setu',
              city: 'Kota Tangerang Selatan',
              state: 'Banten',
              postcode: '15314',
              country: 'Indonesia'
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const okRes = await fetch(`${baseUrl}/api/geo/reverse?lat=-6.338900&lng=106.667728`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(okRes.status, 200);
      const okJson = (await okRes.json()) as any;
      assert.equal(okJson.success, true);
      assert.equal(
        okJson.address,
        'Jl. Tekno Widya No. 12, Setu, Kota Tangerang Selatan, Banten 15314, Indonesia'
      );
      assert.equal(okJson.kecamatan, 'Kec. Setu');
      assert.equal(okJson.daerah, 'Kota Tangerang Selatan');

      // Area-only scope returns null address from 3-decimal cache
      const areaRes = await fetch(`${baseUrl}/api/geo/reverse?lat=-6.338950&lng=106.667790&scope=area`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(areaRes.status, 200);
      const areaJson = (await areaRes.json()) as any;
      assert.equal(areaJson.success, true);
      assert.equal(areaJson.address, null);
      assert.equal(areaJson.cached, true);
    } finally {
      globalThis.fetch = realFetch;
    }

    // 6. Rate limit (30 requests/minute per user) remains enforced
    // Already sent 4 authenticated requests (badRes, oobRes, okRes, areaRes)
    let sawRateLimit = false;
    for (let i = 0; i < 30; i++) {
      const r = await fetch(`${baseUrl}/api/geo/reverse?lat=0&lng=0`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (r.status === 429) {
        const body = (await r.json()) as any;
        assert.equal(body.code, 'RATE_LIMITED');
        sawRateLimit = true;
        break;
      }
      assert.equal(r.status, 400);
    }
    assert.equal(sawRateLimit, true, 'GET /api/geo/reverse must enforce 30/min rate limit');
  } finally {
    await iso.cleanup({
      server,
      db,
      serverSessions: SERVER_SESSIONS,
      invalidateGlobalConfigCache,
      beforeRestore: async () => {
        if (createdSessionId && baseUrl) {
          await fetch(`${baseUrl}/api/auth/logout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Session-Id': createdSessionId },
            body: JSON.stringify({ sessionId: createdSessionId })
          }).catch(() => {});
        }
      },
      label: 'cameraRedesignAndGeocode'
    });
  }
});
