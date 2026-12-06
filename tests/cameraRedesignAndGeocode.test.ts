import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {
  clearServerReverseGeocodeCache,
  mapNominatimAddressToArea,
  reverseGeocodeCoordinates,
  validateReverseGeocodeCoordinates
} from '../server/reverseGeocodeService.ts';
import {
  clearClientReverseGeocodeCache,
  resolveAreaFromCoordinates
} from '../src/services/reverseGeocodeService.ts';
import { buildWatermarkLines } from '../src/services/geolocationService.ts';
import { computeObjectCoverCropRect } from '../src/utils/cameraCrop.ts';
import { createExpressApp, db } from '../server.ts';
import { hashPasswordWithBcrypt } from '../server/customAuthService.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Reverse geocoder server helper validates bounds, maps Nominatim address, caches 3 decimals, and degrades safely', async () => {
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

  const mapped = mapNominatimAddressToArea({
    suburb: 'Serpong Utara',
    city: 'Kota Tangerang Selatan'
  });
  assert.equal(mapped.kecamatan, 'Kec. Serpong Utara');
  assert.equal(mapped.daerah, 'Kota Tangerang Selatan');

  let fetchCalls = 0;
  const mockOkFetcher = async (url: string) => {
    fetchCalls += 1;
    assert.ok(url.includes('accept-language=id'));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        address: {
          city_district: 'Kecamatan Kebayoran Baru',
          city: 'Kota Administrasi Jakarta Selatan'
        }
      })
    };
  };

  const first = await reverseGeocodeCoordinates(-6.2441, 106.7991, {
    fetcher: mockOkFetcher,
    bypassThrottle: true
  });
  assert.equal(first.kecamatan, 'Kec. Kebayoran Baru');
  assert.equal(first.daerah, 'Kota Jakarta Selatan');
  assert.equal(first.cached, false);
  assert.equal(fetchCalls, 1);

  // Within same 3-decimal grid cell -> cache hit, 0 network requests
  const second = await reverseGeocodeCoordinates(-6.2444, 106.7994, {
    fetcher: mockOkFetcher,
    bypassThrottle: true
  });
  assert.equal(second.kecamatan, 'Kec. Kebayoran Baru');
  assert.equal(second.cached, true);
  assert.equal(fetchCalls, 1);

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
  assert.equal(degraded.degraded, true);
});

test('Client resolveAreaFromCoordinates enforces 50m movement threshold and offline fallback', async () => {
  clearClientReverseGeocodeCache();

  const invalid = await resolveAreaFromCoordinates(0, 0);
  assert.deepEqual(invalid, { kecamatan: '-', daerah: '-', resolved: false });

  let calls = 0;
  const mockClientFetch = async () => {
    calls += 1;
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
  const dataFile = path.resolve('data/morajaws_database.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDataBytes = hadDataFile ? fs.readFileSync(dataFile) : null;
  const prevSupabaseUrl = process.env.SUPABASE_URL;
  const prevSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.ALLOW_LOCAL_JSON_MODE = 'true';

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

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

  let createdSessionId = '';

  try {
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
  } finally {
    if (createdSessionId) {
      await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Id': createdSessionId },
        body: JSON.stringify({ sessionId: createdSessionId })
      }).catch(() => {});
    }
    const idx = db.users.findIndex((u: any) => u.id === instId);
    if (idx !== -1) db.users.splice(idx, 1);
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (prevSupabaseUrl !== undefined) process.env.SUPABASE_URL = prevSupabaseUrl;
    if (prevSupabaseKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupabaseKey;
    delete process.env.ALLOW_LOCAL_JSON_MODE;
    if (hadDataFile && originalDataBytes) {
      fs.writeFileSync(dataFile, originalDataBytes);
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
});
