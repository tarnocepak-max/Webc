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
  checkInstallerSessionGpsAccess
} from '../server/installerGpsTrackingService.ts';
import { installerGpsTracker } from '../src/services/installerGpsTrackingService.ts';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

function getTodayWibDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

test('Architecture invariants: non-blocking login, Attendance-before-GPS sequencing, no auto-logout on GPS failure, draft preservation', () => {
  const loginSrc = read('src/components/auth/StaffLoginPortal.tsx');
  const appCtxSrc = read('src/context/AppContext.tsx');
  const appSrc = read('src/App.tsx');
  const dialogSrc = read('src/components/maps/InstallerGpsFailureDialog.tsx');
  const widgetSrc = read('src/components/maps/InstallerGpsSyncWidget.tsx');
  const fullviewSrc = read('src/components/portals/InstallerTicketFullview.tsx');

  // 1. Login confirmation completes without waiting for captureDeviceGpsPosition or performAutomaticInitialGpsSync
  const confirmSlice = loginSrc.slice(
    loginSrc.indexOf('const handleConfirmAndContinueInstaller'),
    loginSrc.indexOf('const handleSubmit')
  );
  assert.equal(confirmSlice.includes('captureDeviceGpsPosition'), false);
  assert.equal(confirmSlice.includes('performAutomaticInitialGpsSync'), false);
  assert.match(confirmSlice, /completePreAuthenticatedInstallerLogin/);
  assert.match(loginSrc, /Login Berhasil/);

  // 2. Attendance gate is NOT blocked by GPS connection; background GPS waits for installerAttendanceCleared
  assert.equal(appSrc.includes('if (isInstaller && !isInstallerGpsConnected)'), false);
  assert.match(
    appSrc,
    /setInstallerAttendanceCleared\(isAttendanceCleared && !isLeaveRestricted && !isLeaveVerificationFailed\)/
  );
  assert.match(
    appSrc,
    /isInstaller && isAttendanceCleared && !currentUser\?\.mustChangePassword && !isLeaveRestricted && !isLeaveVerificationFailed/
  );
  assert.match(
    appCtxSrc,
    /if\s*\(\s*currentUser\.mustChangePassword\s*\|\|\s*!installerAttendanceCleared\s*\|\|\s*staffAccessMode === 'LEAVE_RESTRICTED'\s*\|\|\s*Boolean\(leaveAccessVerificationError\)\s*\)\s*\{\s*setInstallerAutoGpsStage\(null\);\s*if\s*\(\s*staffAccessMode === 'LEAVE_RESTRICTED'\s*\|\|\s*Boolean\(leaveAccessVerificationError\)\s*\)\s*\{\s*installerGpsTracker\.stopTracking\(\);/
  );

  // 3. Single-flight guard prevents duplicate background GPS initialization for same (userId, sessionId)
  assert.match(appCtxSrc, /const attemptKey = `\$\{currentUser\.id\}:\$\{sessionIdFromStorage \|\| 'default'\}`;/);
  assert.match(appCtxSrc, /if \(autoGpsAttemptKeyRef\.current === attemptKey\) \{\s*return;\s*\}/);

  // 4. AppContext background GPS & mid-session revocation NEVER call logout() automatically on GPS failure
  const bgGpsSlice = appCtxSrc.slice(
    appCtxSrc.indexOf('// Non-blocking background Installer Live GPS'),
    appCtxSrc.indexOf('// Explicit Supabase PostgreSQL data refresh')
  );
  assert.equal(bgGpsSlice.includes('logout('), false, 'Background GPS failure/revocation must never auto-logout');
  assert.match(bgGpsSlice, /setInstallerGpsFailure\(/);

  // 5. Retry reuses the same session without creating a new auth session or calling /api/auth/logout
  const retrySlice = appCtxSrc.slice(
    appCtxSrc.indexOf('const retryInstallerGpsPairing'),
    appCtxSrc.indexOf('const hasActiveAuthSession')
  );
  assert.match(retrySlice, /performAutomaticInitialGpsSync/);
  assert.equal(retrySlice.includes('/api/auth/login'), false);
  assert.equal(retrySlice.includes('/api/auth/logout'), false);

  // 6. Failure dialog exposes Retry GPS, Logout, and Lihat WO Hari Ini controls without auto-logout
  assert.match(dialogSrc, /data-testid="installer-gps-failure-dialog"/);
  assert.match(dialogSrc, /data-testid="installer-gps-failure-status"/);
  assert.match(dialogSrc, /data-testid="installer-gps-retry-btn"/);
  assert.match(dialogSrc, /data-testid="installer-gps-logout-btn"/);
  assert.match(dialogSrc, /data-testid="installer-gps-continue-readonly-btn"/);
  assert.match(widgetSrc, /data-testid="installer-gps-widget-retry-btn"/);

  // 7. Operational UI preserves drafts and avoids redundant global DB error modal on GPS gate code
  assert.match(fullviewSrc, /INSTALLER_GPS_VERIFICATION_REQUIRED/);
  assert.match(appCtxSrc, /notifyGpsVerificationRequiredIfNeeded/);
});

test('Client tracker performAutomaticInitialGpsSync handles Permission Denied, No Signal, Retry with same sessionId, and never fabricates coordinates', async () => {
  const prevNav = (globalThis as any).navigator;
  const prevFetch = globalThis.fetch;
  const prevStorage = (globalThis as any).localStorage;
  const memStorage = new Map<string, string>();
  const capturedBodies: any[] = [];
  const statusPayloads: any[] = [];

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear()
    }
  });

  try {
    installerGpsTracker.stopTracking();

    // Case A: Permission denied -> emits LOCATION_ERROR + Permission Denied, keeps sessionId, never fabricates coords
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        permissions: {
          query: async () => ({ state: 'denied', addEventListener: () => {}, removeEventListener: () => {} })
        },
        geolocation: {
          getCurrentPosition: (_ok: any, err: any) => err({ code: 1, message: 'Denied' }),
          watchPosition: () => 1,
          clearWatch: () => {}
        }
      }
    });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/installer-tracking/session/status') && init?.method === 'POST') {
        statusPayloads.push(JSON.parse(String(init.body || '{}')));
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    const deniedRes = await installerGpsTracker.performAutomaticInitialGpsSync({
      userId: 'inst-unit-1',
      role: 'installer',
      sessionId: 'sess-unit-1',
      accessToken: 'tok-unit-1'
    });
    assert.equal(deniedRes.ok, false);
    assert.equal(deniedRes.reason, 'GPS_PERMISSION_DENIED');
    assert.equal(deniedRes.sessionId, 'sess-unit-1');
    const deniedSnap = installerGpsTracker.getSnapshot();
    assert.equal(deniedSnap.active, true);
    assert.equal(deniedSnap.stage, 'LOCATION_ERROR');
    assert.equal(deniedSnap.locationStatus, 'Permission Denied');
    assert.equal(deniedSnap.latitude, null);
    assert.equal(deniedSnap.longitude, null);
    assert.equal(statusPayloads.some(p => p.locationStatus === 'Permission Denied' && p.sessionId === 'sess-unit-1'), true);

    // Case B: Timeout / No Signal -> emits No Signal, preserves sessionId
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        permissions: {
          query: async () => ({ state: 'granted', addEventListener: () => {}, removeEventListener: () => {} })
        },
        geolocation: {
          getCurrentPosition: (_ok: any, err: any) => err({ code: 3, message: 'Timeout' }),
          watchPosition: () => 2,
          clearWatch: () => {}
        }
      }
    });
    const timeoutRes = await installerGpsTracker.performAutomaticInitialGpsSync({
      userId: 'inst-unit-1',
      role: 'installer',
      sessionId: 'sess-unit-1',
      accessToken: 'tok-unit-1'
    });
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutRes.reason, 'GPS_TIMEOUT');
    assert.equal(installerGpsTracker.getSnapshot().locationStatus, 'No Signal');

    // Case C: Retry succeeds -> reuses exact same sessionId & token, becomes Location Fresh
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        permissions: {
          query: async () => ({ state: 'granted', addEventListener: () => {}, removeEventListener: () => {} })
        },
        geolocation: {
          getCurrentPosition: (ok: any) =>
            ok({
              coords: { latitude: -6.917464, longitude: 107.619123, accuracy: 9, speed: 0, heading: 0 },
              timestamp: Date.now()
            }),
          watchPosition: () => 3,
          clearWatch: () => {}
        }
      }
    });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/installer-tracking/location')) {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedBodies.push(body);
        return new Response(
          JSON.stringify({
            success: true,
            location: {
              installerId: 'inst-unit-1',
              sessionId: body.sessionId,
              latitude: body.latitude,
              longitude: body.longitude,
              accuracy: body.accuracy,
              locationStatus: 'Location Fresh',
              onlineStatus: 'Online',
              lastLocationAt: new Date().toISOString()
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    const retryOk = await installerGpsTracker.performAutomaticInitialGpsSync({
      userId: 'inst-unit-1',
      role: 'installer',
      sessionId: 'sess-unit-1',
      accessToken: 'tok-unit-1'
    });
    assert.equal(retryOk.ok, true);
    assert.equal(retryOk.sessionId, 'sess-unit-1');
    assert.equal(capturedBodies.length, 1);
    assert.equal(capturedBodies[0].sessionId, 'sess-unit-1');
    assert.equal(installerGpsTracker.getSnapshot().locationStatus, 'Location Fresh');
    assert.equal(installerGpsTracker.isVerifiedForSession('inst-unit-1', 'sess-unit-1'), true);
  } finally {
    installerGpsTracker.stopTracking();
    globalThis.fetch = prevFetch;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: prevNav
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: prevStorage
    });
  }
});

test('End-to-End Backend: Non-blocking read-only WO access before GPS vs Fail-Closed operational gates, Retry without duplicate sessions, and role isolation', async () => {
  const dataFile = path.resolve('data/morajaws_database.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDataBytes = hadDataFile ? fs.readFileSync(dataFile) : null;
  const prevSupabaseUrl = process.env.SUPABASE_URL;
  const prevSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevLocalMode = process.env.ALLOW_LOCAL_JSON_MODE;

  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.ALLOW_LOCAL_JSON_MODE = 'true';

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const pwPlain = 'NonBlockTest!99';
  const pwHash = await hashPasswordWithBcrypt(pwPlain);
  const instId = `inst-nb-${crypto.randomBytes(4).toString('hex')}`;
  const dispId = `disp-nb-${crypto.randomBytes(4).toString('hex')}`;
  const instUsername = `inst_nb_${crypto.randomBytes(3).toString('hex')}`;
  const dispUsername = `disp_nb_${crypto.randomBytes(3).toString('hex')}`;
  const woId = `wo-nb-${crypto.randomBytes(4).toString('hex')}`;
  const woNumber = `WO-NB-${Date.now()}`;
  const todayWib = getTodayWibDate();

  db.users.push(
    {
      id: instId,
      name: 'Installer NonBlocking',
      username: instUsername,
      email: `${instUsername}@morajaws.test`,
      role: 'installer',
      contractor: 'Mitra BDG-01',
      area: 'Bandung',
      active: true,
      sessionVersion: 1,
      passwordHash: pwHash,
      createdAt: new Date().toISOString()
    },
    {
      id: dispId,
      name: 'Dispatch NonBlocking',
      username: dispUsername,
      email: `${dispUsername}@morajaws.test`,
      role: 'dispatch',
      contractor: 'Moratelindo',
      area: 'Bandung',
      active: true,
      sessionVersion: 1,
      passwordHash: pwHash,
      createdAt: new Date().toISOString()
    }
  );

  db.tickets.push({
    id: woId,
    woNumber,
    idCustomer: '9988776',
    customerName: 'Pelanggan NonBlocking',
    customerAddress: 'Jl. Asia Afrika No. 1, Bandung',
    customerContact: '081200001111',
    contractorName: 'Mitra BDG-01',
    contactorName: 'Mitra BDG-01',
    area: 'Bandung',
    appointmentDate: todayWib,
    slotTime: '09:00 - 11:00',
    installerId: instId,
    installerName: 'Installer NonBlocking',
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'Assigned',
    workSessionStatus: 'Belum Check-in',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  } as any);

  const createdSessionIds: string[] = [];

  try {
    // 1. Login returns session & tokens immediately without waiting for GPS
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: instUsername, password: pwPlain })
    });
    const loginJson = await loginRes.json();
    assert.equal(loginRes.status, 200);
    assert.equal(loginJson.success, true);
    assert.ok(loginJson.sessionId);
    assert.ok(loginJson.tokens?.accessToken);
    createdSessionIds.push(loginJson.sessionId);

    const instHeaders = {
      Authorization: `Bearer ${loginJson.tokens.accessToken}`,
      'Content-Type': 'application/json'
    };

    // 2. Read-only endpoints ALL succeed (200) while GPS is still Waiting for GPS
    const bootstrapRes = await fetch(`${baseUrl}/api/bootstrap?mode=critical`, { headers: instHeaders });
    const bootstrapJson = await bootstrapRes.json();
    assert.equal(bootstrapRes.status, 200);
    assert.equal(bootstrapJson.gpsVerificationRequired, true);
    assert.ok(
      (bootstrapJson.tickets || []).some((t: any) => t.id === woId),
      'Bootstrap must include today assigned WO even while GPS is Waiting for GPS'
    );

    for (const readEp of [
      '/api/tickets',
      '/api/work-orders',
      '/api/work-orders/progressive?phase=full&page=1&limit=50',
      `/api/work-orders/${woId}`,
      `/api/tickets/${woId}`,
      `/api/tickets/${woId}/messages`
    ]) {
      const r = await fetch(`${baseUrl}${readEp}`, { headers: instHeaders });
      assert.equal(r.status, 200, `Read-only ${readEp} must succeed (200) while GPS Waiting`);
    }

    // 3. ALL 8 operational mutations are strictly blocked with 403 INSTALLER_GPS_VERIFICATION_REQUIRED
    const blockedMutations = [
      { method: 'POST', path: `/api/tickets/${woId}/check-in`, body: { latitude: -6.9175, longitude: 107.6191 } },
      { method: 'POST', path: `/api/tickets/${woId}/photo-evidence`, body: {} },
      { method: 'POST', path: `/api/tickets/${woId}/progress-report`, body: { reportStatusLabel: 'COMPLETE' } },
      { method: 'POST', path: `/api/tickets/${woId}/report`, body: { statusWOInstaller: 'Complete' } },
      { method: 'POST', path: `/api/tickets/${woId}/kendala-report`, body: { remarks: 'Kendala test' } },
      { method: 'POST', path: `/api/tickets/${woId}/messages`, body: { text: 'LiveChat blocked before GPS', category: 'PROGRESS' } },
      { method: 'PUT', path: `/api/tickets/${woId}`, body: { remarksWOInstaller: 'PUT blocked' } },
      { method: 'PATCH', path: `/api/tickets/${woId}`, body: { remarksWOInstaller: 'PATCH blocked' } },
      { method: 'PATCH', path: `/api/supabase/work-orders/${woId}`, body: { remarksWOInstaller: 'Supabase PATCH blocked' } }
    ];

    for (const op of blockedMutations) {
      const resp = await fetch(`${baseUrl}${op.path}`, {
        method: op.method,
        headers: instHeaders,
        body: JSON.stringify(op.body)
      });
      const respJson = await resp.json();
      assert.equal(resp.status, 403, `Expected 403 on ${op.method} ${op.path} before GPS verification`);
      assert.equal(respJson.code, 'INSTALLER_GPS_VERIFICATION_REQUIRED');
    }

    // 4. Non-installer roles (Dispatch) remain unrestricted on read & operational actions without GPS
    const dispLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: dispUsername, password: pwPlain })
    }).then(r => r.json());
    assert.equal(dispLogin.success, true);
    const dispHeaders = {
      Authorization: `Bearer ${dispLogin.tokens.accessToken}`,
      'Content-Type': 'application/json'
    };

    const dispMsgRes = await fetch(`${baseUrl}/api/tickets/${woId}/messages`, {
      method: 'POST',
      headers: dispHeaders,
      body: JSON.stringify({ text: 'Dispatch coordinate without installer GPS' })
    });
    assert.equal(dispMsgRes.status, 200, 'Dispatch must not be blocked by Installer GPS check');

    // Monitoring Maps sees Installer in Waiting for GPS before GPS lock
    const liveBefore = await fetch(`${baseUrl}/api/installer-tracking/live`, { headers: dispHeaders }).then(r => r.json());
    const entryBefore = (liveBefore.installers || []).find((row: any) => row.installerId === instId);
    assert.ok(entryBefore);
    assert.equal(entryBefore.locationStatus, 'Waiting for GPS');

    // 5. Simulate GPS failure statuses (Permission Denied, No Signal, GPS Disabled) -> session stays active, ops stay 403
    for (const failStatus of ['Permission Denied', 'No Signal', 'GPS Disabled'] as const) {
      const stRes = await fetch(`${baseUrl}/api/installer-tracking/session/status`, {
        method: 'POST',
        headers: instHeaders,
        body: JSON.stringify({ sessionId: loginJson.sessionId, locationStatus: failStatus })
      });
      assert.equal(stRes.status, 200);

      // Auth session remains valid!
      const sessionCheck = await fetch(`${baseUrl}/api/auth/session`, { headers: instHeaders });
      assert.equal(sessionCheck.status, 200, `Auth session must remain active during ${failStatus}`);

      // Operational action still returns 403
      const blockedCheckIn = await fetch(`${baseUrl}/api/tickets/${woId}/check-in`, {
        method: 'POST',
        headers: instHeaders,
        body: JSON.stringify({ latitude: -6.9175, longitude: 107.6191 })
      });
      assert.equal(blockedCheckIn.status, 403);

      // Monitoring Maps reflects exact failure status
      const liveDuringFail = await fetch(`${baseUrl}/api/installer-tracking/live`, { headers: dispHeaders }).then(r => r.json());
      const entryFail = (liveDuringFail.installers || []).find((row: any) => row.installerId === instId);
      assert.equal(entryFail?.locationStatus, failStatus);
    }

    // 6. Fail-closed checkInstallerSessionGpsAccess on missing tracking session
    const noRowAccess = await checkInstallerSessionGpsAccess(
      { id: instId, role: 'installer' },
      { sessionId: 'sess_does_not_exist_123' }
    );
    assert.equal(noRowAccess.allowed, false);
    assert.equal(noRowAccess.hasTrackingSession, false);
    assert.equal(noRowAccess.gpsVerified, false);

    // 7. Null Island (0,0) and stale GPS rejected with 400
    const nullRes = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: instHeaders,
      body: JSON.stringify({
        sessionId: loginJson.sessionId,
        latitude: 0,
        longitude: 0,
        accuracy: 10,
        timestamp: new Date().toISOString()
      })
    });
    assert.equal(nullRes.status, 400);

    // 8. Retry GPS pairing reuses exact sessionId without creating duplicate active tracking sessions
    await createInstallerTrackingSession({
      installer: { id: instId, name: 'Installer NonBlocking', username: instUsername },
      sessionId: loginJson.sessionId
    });
    const retrySync = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: instHeaders,
      body: JSON.stringify({
        sessionId: loginJson.sessionId,
        latitude: -6.917464,
        longitude: 107.619123,
        accuracy: 10,
        timestamp: new Date().toISOString()
      })
    });
    const retryJson = await retrySync.json();
    assert.equal(retrySync.status, 200);
    assert.equal(retryJson.location?.locationStatus, 'Location Fresh');

    const activeTrackingSessions = ((db as any).installerSessions as any[]).filter(
      s => s.installerId === instId && s.sessionStatus === 'active'
    );
    assert.equal(activeTrackingSessions.length, 1, 'Retry must reuse existing session without creating duplicates');
    assert.equal(activeTrackingSessions[0].sessionId, loginJson.sessionId);

    // Monitoring Maps sees Location Fresh after Retry
    const liveAfterRetry = await fetch(`${baseUrl}/api/installer-tracking/live`, { headers: dispHeaders }).then(r => r.json());
    const entryFresh = (liveAfterRetry.installers || []).find((row: any) => row.installerId === instId);
    assert.equal(entryFresh?.locationStatus, 'Location Fresh');
    assert.equal(entryFresh?.latitude, -6.917464);
    assert.equal(entryFresh?.longitude, 107.619123);

    // 9. Operational endpoint unlocks cleanly once Location Fresh
    const msgAfterRetry = await fetch(`${baseUrl}/api/tickets/${woId}/messages`, {
      method: 'POST',
      headers: instHeaders,
      body: JSON.stringify({ text: 'LiveChat unlocked after Retry GPS', category: 'PROGRESS' })
    });
    assert.equal(msgAfterRetry.status, 200);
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
    for (let i = db.tickets.length - 1; i >= 0; i--) {
      if (db.tickets[i].id === woId) {
        db.tickets.splice(i, 1);
      }
    }
    if (typeof (server as any).closeAllConnections === 'function') {
      (server as any).closeAllConnections();
    }
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (prevSupabaseUrl !== undefined) process.env.SUPABASE_URL = prevSupabaseUrl;
    else delete process.env.SUPABASE_URL;
    if (prevSupabaseKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupabaseKey;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (prevLocalMode !== undefined) process.env.ALLOW_LOCAL_JSON_MODE = prevLocalMode;
    else delete process.env.ALLOW_LOCAL_JSON_MODE;
    if (hadDataFile && originalDataBytes) {
      fs.writeFileSync(dataFile, originalDataBytes);
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
});
