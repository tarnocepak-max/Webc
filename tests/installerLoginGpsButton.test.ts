import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createExpressApp, SERVER_SESSIONS, db } from '../server.ts';
import { hashPasswordWithBcrypt } from '../server/customAuthService.ts';
import {
  createInstallerTrackingSession,
  endInstallerTrackingSession,
  rebindVerifiedTrackingSessionId
} from '../server/installerGpsTrackingService.ts';
import { installerGpsTracker } from '../src/services/installerGpsTrackingService.ts';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('Step A & B: Pre-login GPS button/detection completely removed; Installer confirmation dialog configured cleanly', () => {
  const loginSrc = read('src/components/auth/StaffLoginPortal.tsx');
  const appCtxSrc = read('src/context/AppContext.tsx');
  const cssSrc = read('src/index.css');

  // Pre-login GPS button component is deleted and never referenced
  assert.equal(
    fs.existsSync(path.join(root, 'src/components/auth/InstallerGpsActivationButton.tsx')),
    false
  );
  assert.equal(loginSrc.includes('InstallerGpsActivationButton'), false);
  assert.equal(loginSrc.includes('/api/auth/resolve-identity'), false);
  assert.equal(loginSrc.includes('Konfirmasi Lokasi GPS'), false);
  assert.equal(cssSrc.includes('.mj-gps-3d-btn'), false);

  // Step A login submit does NOT trigger captureDeviceGpsPosition or GPS blocking pre-login
  const handleSubmitSlice = loginSrc.slice(
    loginSrc.indexOf('const handleSubmit'),
    loginSrc.indexOf('const confirmationDialogNode')
  );
  assert.equal(handleSubmitSlice.includes('captureDeviceGpsPosition'), false);
  assert.equal(handleSubmitSlice.includes('GPS FAILED'), false);
  assert.match(handleSubmitSlice, /deferInstallerPortalEntry:\s*true/);
  assert.match(handleSubmitSlice, /res\.pendingInstallerConfirmation && res\.pendingInstallerPayload/);

  // Non-installer roles still open workspace directly without confirmation dialog,
  // and installers under LEAVE_RESTRICTED or failed leave verification bypass the GPS confirmation step (fail-closed).
  assert.match(appCtxSrc, /deferInstallerPortalEntry\?: boolean/);
  assert.match(
    appCtxSrc,
    /const bypassInstallerGpsStep =\s*loginAccessMode === 'LEAVE_RESTRICTED' \|\| loginLeaveVerificationFailed;/
  );
  assert.match(
    appCtxSrc,
    /authedUser\.role === 'installer' &&\s*!authedUser\.mustChangePassword &&\s*!bypassInstallerGpsStep &&\s*options\?\.deferInstallerPortalEntry/
  );
  assert.match(
    appCtxSrc,
    /if \(authedUser\.role === 'installer' && !authedUser\.mustChangePassword && !bypassInstallerGpsStep\)\s*\{\s*options\?\.onStageChange\?\.\(INSTALLER_AUTO_GPS_STAGE_LABELS\.opening_portal\);/
  );
  assert.match(
    appCtxSrc,
    /if \(payload\.verificationFailed\)\s*\{[\s\S]*?setLeaveAccessVerificationError\(errObj\);[\s\S]*?setTickets\(\[\]\);[\s\S]*?installerGpsTracker\.stopTracking\(\);/
  );
  assert.match(handleSubmitSlice, /res\.user\.role !== 'installer'/);

  // Step B Confirmation Dialog copy, buttons, role="dialog", and Batal -> logout cleanup
  assert.match(loginSrc, /role="dialog"/);
  assert.match(loginSrc, /Login Berhasil/);
  assert.match(loginSrc, /Selamat Bekerja Team\. Lanjutkan untuk membuka Portal Installer\./);
  assert.match(loginSrc, /Batal/);
  assert.match(loginSrc, /Konfirmasi &amp; Lanjutkan/);
  assert.match(loginSrc, /Coba Lagi/);
  assert.match(loginSrc, /handleCancelInstallerConfirmation[\s\S]*\/api\/auth\/logout/);
});

test('Step C: Non-blocking confirmation pipeline enforces double-click guard, inline compact loading ONLY, and skips blocking GPS', () => {
  const loginSrc = read('src/components/auth/StaffLoginPortal.tsx');
  const confirmSlice = loginSrc.slice(
    loginSrc.indexOf('const handleConfirmAndContinueInstaller'),
    loginSrc.indexOf('const handleSubmit')
  );

  // Double-click guard
  assert.match(confirmSlice, /if \(confirmInFlightRef\.current \|\| isConfirmingPortal \|\| !pendingInstallerAuth\) return;/);
  assert.match(confirmSlice, /confirmInFlightRef\.current = true;/);

  // Inline compact loading ONLY — never fullscreen loader inside Step C
  assert.match(confirmSlice, /startFloatingLoading/);
  assert.equal(confirmSlice.includes('startLoading('), false);

  // Must NOT wait for GPS capture or performAutomaticInitialGpsSync during login confirmation
  assert.equal(confirmSlice.includes('captureDeviceGpsPosition'), false);
  assert.equal(confirmSlice.includes('performAutomaticInitialGpsSync'), false);

  // Exact 2 sequential non-blocking confirmation stages in order
  const stageOrder = [
    'Menginisialisasi sesi Installer...',
    'Membuka Portal Installer...'
  ];
  for (const label of stageOrder) {
    assert.ok(loginSrc.includes(label), `Missing stage label: ${label}`);
  }
  const calls = [
    'INSTALLER_CONFIRMATION_STAGE_LABELS.initializingSession',
    'INSTALLER_CONFIRMATION_STAGE_LABELS.openingPortal'
  ];
  let lastIdx = -1;
  for (const call of calls) {
    const idx = confirmSlice.indexOf(`setCompactStage(${call})`);
    assert.ok(idx > lastIdx, `Stage ${call} executed out of order`);
    lastIdx = idx;
  }

  // On failure keeps dialog open (unless requireRelogin) + shows toast error
  assert.match(confirmSlice, /toast\.error\(errMsg, 'Konfirmasi Sesi Gagal'\)/);
  assert.match(confirmSlice, /setConfirmError\(errMsg\)/);
});

test('captureDeviceGpsPosition validates permission denial, Null Island, and live coords', async () => {
  const prevNav = (globalThis as any).navigator;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        geolocation: {
          getCurrentPosition: (_ok: any, err: any) => err({ code: 1, message: 'User denied Geolocation' })
        }
      }
    });
    const denied = await installerGpsTracker.captureDeviceGpsPosition();
    assert.equal(denied.ok, false);
    assert.equal(denied.reason, 'GPS_PERMISSION_DENIED');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        geolocation: {
          getCurrentPosition: (ok: any) =>
            ok({
              coords: { latitude: 0, longitude: 0, accuracy: 5, speed: null, heading: null },
              timestamp: Date.now()
            })
        }
      }
    });
    const nullIsland = await installerGpsTracker.captureDeviceGpsPosition();
    assert.equal(nullIsland.ok, false);
    assert.equal(nullIsland.reason, 'GPS_COORDINATE_INVALID');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        geolocation: {
          getCurrentPosition: (ok: any) =>
            ok({
              coords: { latitude: -6.2087634, longitude: 106.845599, accuracy: 14.4, speed: 0, heading: 90 },
              timestamp: Date.now()
            })
        }
      }
    });
    const okRes = await installerGpsTracker.captureDeviceGpsPosition();
    assert.equal(okRes.ok, true);
    assert.equal(okRes.latitude, -6.2087634);
    assert.equal(okRes.longitude, 106.845599);
    assert.equal(okRes.accuracyMeters, 14);
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: prevNav
    });
  }
});

test('End-to-end two-step Installer flow: Step A auth without GPS, Step C GPS pairing + Monitoring Maps sync, zero duplicate sessions', async () => {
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
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const pwPlain = 'MoraTest!99';
  const pwHash = await hashPasswordWithBcrypt(pwPlain);
  const instId = `inst-2step-${crypto.randomBytes(4).toString('hex')}`;
  const dispId = `disp-2step-${crypto.randomBytes(4).toString('hex')}`;
  const instUsername = `inst_2step_${crypto.randomBytes(3).toString('hex')}`;
  const dispUsername = `disp_2step_${crypto.randomBytes(3).toString('hex')}`;

  db.users.push(
    {
      id: instId,
      name: 'Installer Two Step',
      username: instUsername,
      email: `${instUsername}@morajaws.test`,
      role: 'installer',
      contractor: 'Mitra Test-01',
      area: 'Jakarta',
      active: true,
      sessionVersion: 1,
      passwordHash: pwHash,
      createdAt: new Date().toISOString()
    },
    {
      id: dispId,
      name: 'Dispatch Monitor',
      username: dispUsername,
      email: `${dispUsername}@morajaws.test`,
      role: 'dispatch',
      contractor: 'Moratelindo',
      area: 'Jakarta',
      active: true,
      sessionVersion: 1,
      passwordHash: pwHash,
      createdAt: new Date().toISOString()
    }
  );

  const createdSessionIds: string[] = [];

  try {
    // Step A: Installer logs in with username + password only (NO pre-login GPS coords)
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: instUsername,
        password: pwPlain
      })
    });
    const loginJson = await loginRes.json();
    assert.equal(loginRes.status, 200);
    assert.equal(loginJson.success, true);
    assert.equal(loginJson.user?.role, 'installer');
    assert.ok(loginJson.sessionId);
    assert.ok(loginJson.tokens?.accessToken);
    createdSessionIds.push(loginJson.sessionId);

    const authHeaders = {
      Authorization: `Bearer ${loginJson.tokens.accessToken}`,
      'Content-Type': 'application/json'
    };

    // Stage 3 shell sync (/api/bootstrap?mode=critical) succeeds BEFORE GPS pairing
    const bootstrapRes = await fetch(`${baseUrl}/api/bootstrap?mode=critical`, {
      headers: authHeaders
    });
    assert.equal(bootstrapRes.status, 200);

    // Read-only Work Order feed succeeds BEFORE GPS pairing so Portal opens non-blocking
    const readOnlyWoRes = await fetch(`${baseUrl}/api/work-orders/progressive?phase=full&page=1&limit=50`, {
      headers: authHeaders
    });
    assert.equal(readOnlyWoRes.status, 200);

    // Operational mutations remain strictly gated (403) BEFORE GPS pairing
    const gatedCheckInRes = await fetch(`${baseUrl}/api/tickets/wo-test-2step/check-in`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ latitude: -6.21462, longitude: 106.84513 })
    });
    assert.equal(gatedCheckInRes.status, 403);
    const gatedCheckInJson = await gatedCheckInRes.json();
    assert.equal(gatedCheckInJson.code, 'INSTALLER_GPS_VERIFICATION_REQUIRED');

    // Background GPS pairing via /api/installer-tracking/location
    const pairRes = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId: loginJson.sessionId,
        latitude: -6.21462,
        longitude: 106.84513,
        accuracy: 11,
        timestamp: new Date().toISOString()
      })
    });
    const pairJson = await pairRes.json();
    assert.equal(pairRes.status, 200);
    assert.equal(pairJson.success, true);
    assert.equal(pairJson.location?.locationStatus, 'Location Fresh');
    assert.equal(pairJson.location?.latitude, -6.21462);
    assert.equal(pairJson.location?.longitude, 106.84513);

    // Operational endpoints pass the GPS gate after background GPS pairing
    const unlockedCheckInRes = await fetch(`${baseUrl}/api/tickets/wo-test-2step/check-in`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ latitude: -6.21462, longitude: 106.84513 })
    });
    assert.notEqual(unlockedCheckInRes.status, 403, 'Check-in must pass GPS gate once Location Fresh');
    const unlockedWoRes = await fetch(`${baseUrl}/api/work-orders/progressive?phase=full&page=1&limit=50`, {
      headers: authHeaders
    });
    assert.equal(unlockedWoRes.status, 200);

    const setCookieHeader = loginRes.headers.get('set-cookie') || '';
    const tokenCookie = setCookieHeader
      .split(',')
      .map(s => s.trim())
      .find(s => s.startsWith('mora_access_token='))
      ?.split(';')[0];
    assert.ok(tokenCookie, 'Login should issue mora_access_token cookie');

    // Verify /api/installer-tracking/session/status returns verified coordinates
    const statusRes = await fetch(`${baseUrl}/api/installer-tracking/session/status`, {
      headers: { Cookie: tokenCookie! }
    }).then(r => r.json());
    assert.equal(statusRes.gpsVerified, true);
    assert.equal(statusRes.locationStatus, 'Location Fresh');
    assert.equal(statusRes.latitude, -6.21462);
    assert.equal(statusRes.longitude, 106.84513);

    // Idempotency & refresh rebind: zero duplicate active tracking sessions
    await createInstallerTrackingSession({
      installer: { id: instId, name: 'Installer Two Step', username: instUsername },
      sessionId: loginJson.sessionId
    });
    const reloginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: tokenCookie!
      },
      body: JSON.stringify({
        identifier: instUsername,
        password: pwPlain
      })
    });
    const reloginJson = await reloginRes.json();
    assert.equal(reloginRes.status, 200);
    createdSessionIds.push(reloginJson.sessionId);
    assert.equal(reloginJson.trackingLocation?.locationStatus, 'Location Fresh');

    const sessionsAfterRelogin = ((db as any).installerSessions as any[]).filter(
      s => s.installerId === instId && s.sessionStatus === 'active'
    );
    assert.equal(sessionsAfterRelogin.length, 1);

    const rotatedId = `sess_rebound_${crypto.randomBytes(4).toString('hex')}`;
    const rebound = await rebindVerifiedTrackingSessionId({
      installerId: instId,
      previousSessionId: reloginJson.sessionId,
      newSessionId: rotatedId
    });
    assert.ok(rebound);
    assert.equal(rebound!.locationStatus, 'Location Fresh');
    createdSessionIds.push(rotatedId);

    // Monitoring Maps live endpoint sees the synchronized Installer coordinates
    const dispLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: dispUsername, password: pwPlain })
    }).then(r => r.json());
    assert.equal(dispLoginRes.success, true);

    const liveMapRes = await fetch(`${baseUrl}/api/installer-tracking/live`, {
      headers: { Authorization: `Bearer ${dispLoginRes.tokens.accessToken}` }
    }).then(r => r.json());
    const liveEntry = (liveMapRes.installers || []).find((row: any) => row.installerId === instId);
    assert.ok(liveEntry, 'Installer should appear on Monitoring Maps live feed');
    assert.equal(liveEntry.locationStatus, 'Location Fresh');
    assert.equal(liveEntry.latitude, -6.21462);
    assert.equal(liveEntry.longitude, 106.84513);
  } finally {
    for (const sid of createdSessionIds) {
      await endInstallerTrackingSession({ installerId: instId, sessionId: sid });
    }
    for (let i = SERVER_SESSIONS.length - 1; i >= 0; i--) {
      if (SERVER_SESSIONS[i].userId === instId || SERVER_SESSIONS[i].userId === dispId) {
        SERVER_SESSIONS.splice(i, 1);
      }
    }
    for (let i = db.users.length - 1; i >= 0; i--) {
      if (db.users[i].id === instId || db.users[i].id === dispId) {
        db.users.splice(i, 1);
      }
    }
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (prevSupabaseUrl !== undefined) process.env.SUPABASE_URL = prevSupabaseUrl;
    if (prevSupabaseKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupabaseKey;
    if (hadDataFile && originalDataBytes) {
      fs.writeFileSync(dataFile, originalDataBytes);
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
});
