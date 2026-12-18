import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createExpressApp, SERVER_SESSIONS, db } from '../server.ts';
import {
  createInstallerTrackingSession,
  endInstallerTrackingSession,
  recordInstallerLocationUpdate,
  checkInstallerSessionGpsAccess
} from '../server/installerGpsTrackingService.ts';
import {
  INSTALLER_AUTO_GPS_STAGE_LABELS,
  buildInstallerGpsFailure,
  installerGpsTracker
} from '../src/services/installerGpsTrackingService.ts';
import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('Blocking InstallerGpsGate is not imported or rendered and non-blocking GPS widget/dialog are wired in App.tsx', () => {
  const appSrc = read('src/App.tsx');
  const loginSrc = read('src/components/auth/StaffLoginPortal.tsx');
  const ctxSrc = read('src/context/AppContext.tsx');

  for (const banned of [
    'InstallerGpsGate',
    'WAJIB KONEKSI GPS REALTIME',
    'Aktifkan GPS Sebelum Masuk Portal Installer',
    'Kunci Koordinat GPS Perangkat',
    'Hubungkan GPS & Masuk Portal Installer'
  ]) {
    assert.equal(appSrc.includes(banned), false, `App.tsx must not contain ${banned}`);
    assert.equal(loginSrc.includes(banned), false, `StaffLoginPortal.tsx must not contain ${banned}`);
    assert.equal(ctxSrc.includes(banned), false, `AppContext.tsx must not contain ${banned}`);
  }

  assert.equal(appSrc.includes('<InstallerGpsSyncWidget'), true, 'App.tsx must render InstallerGpsSyncWidget');
  assert.equal(appSrc.includes('<InstallerGpsFailureDialog'), true, 'App.tsx must render InstallerGpsFailureDialog');
});

test('Automatic Installer GPS stage labels, failure messages, and maximumAge: 0 invariants match specification', () => {
  assert.deepEqual(INSTALLER_AUTO_GPS_STAGE_LABELS, {
    verifying_account: 'Memverifikasi akun...',
    checking_permission: 'Memeriksa izin GPS...',
    acquiring_coordinates: 'Mengambil koordinat perangkat...',
    syncing_maps: 'Menyinkronkan lokasi ke Monitoring Maps...',
    opening_portal: 'Membuka Portal Installer...'
  });

  // Ensure no fake progress % appears in any stage label
  for (const label of Object.values(INSTALLER_AUTO_GPS_STAGE_LABELS)) {
    assert.equal(label.includes('%'), false);
  }

  assert.equal(
    buildInstallerGpsFailure('PERMISSION_DENIED').errorMessage,
    'Izin lokasi diperlukan untuk mengakses Portal Installer. Aktifkan izin lokasi pada browser Anda.'
  );
  assert.equal(
    buildInstallerGpsFailure('GPS_UNAVAILABLE').errorMessage,
    'GPS perangkat tidak tersedia atau sinyal lokasi tidak terbaca (GPS_POSITION_UNAVAILABLE).'
  );
  assert.equal(
    buildInstallerGpsFailure('GPS_TIMEOUT').errorMessage,
    'Waktu pencarian sinyal GPS perangkat habis (GPS_TIMEOUT). Pastikan GPS aktif dan coba kembali.'
  );
  assert.equal(
    buildInstallerGpsFailure('SYNC_FAILED').errorMessage,
    'Gagal menyinkronkan lokasi ke Monitoring Maps. Periksa koneksi & database lalu coba kembali.'
  );
  assert.equal(
    buildInstallerGpsFailure('CONNECTION_ERROR').errorMessage,
    'Koneksi internet bermasalah. Login Installer belum dapat dilanjutkan.'
  );

  const trackerSrc = read('src/services/installerGpsTrackingService.ts');
  assert.match(trackerSrc, /performAutomaticInitialGpsSync/);
  assert.match(trackerSrc, /maximumAge:\s*0/);
  assert.match(trackerSrc, /syncJson\.location\.locationStatus !== 'Location Fresh'/);
  assert.equal(installerGpsTracker.isVerifiedForSession('inst-test'), false);
});

test('Backend enforces Installer GPS verification before allowing access to protected routes and Monitoring Maps sync', async () => {
  const dataFile = path.resolve('data/morajaws_database.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDataBytes = hadDataFile ? fs.readFileSync(dataFile) : null;
  const prevLocalMode = process.env.ALLOW_LOCAL_JSON_MODE;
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

  const token = `tok_auto_gps_${crypto.randomBytes(10).toString('hex')}`;
  const sessionId = `sess_auto_gps_${crypto.randomBytes(8).toString('hex')}`;
  const installerId = 'inst-auto-gps-01';
  const testTicketId = 'wo-test-1';
  const todayWib = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const hadExistingTicket = db.tickets.some(t => t.id === testTicketId);

  db.users.push({
    id: installerId,
    name: 'Installer Auto GPS',
    username: 'installer_auto_gps',
    email: 'installer_auto_gps@morajaws.test',
    role: 'installer',
    contractor: 'Mitra JKT-01',
    area: 'Jakarta',
    active: true,
    sessionVersion: 1,
    passwordHash: 'test_hash',
    createdAt: new Date().toISOString()
  });

  if (!hadExistingTicket) {
    db.tickets.push({
      id: testTicketId,
      woNumber: 'WO-AUTO-GPS-001',
      customerId: 'CUST-AUTO-GPS-001',
      idCustomer: 'CUST-AUTO-GPS-001',
      customerName: 'Pelanggan Auto GPS',
      customerAddress: 'Jl. Sudirman No. 1, Jakarta',
      customerContact: '081234560001',
      contractorName: 'Mitra JKT-01',
      contactorName: 'Mitra JKT-01',
      area: 'Jakarta',
      appointmentDate: todayWib,
      slotTime: '09:00 - 11:00',
      installerId,
      installerName: 'Installer Auto GPS',
      statusWOAgent: 'In Progress',
      statusWOInstaller: 'Assigned',
      workSessionStatus: 'Belum Check-in',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    } as any);
  }

  SERVER_SESSIONS.push({
    sessionId,
    token,
    userId: installerId,
    username: 'installer_auto_gps',
    name: 'Installer Auto GPS',
    role: 'installer',
    contractor: 'Mitra JKT-01',
    area: 'Jakarta',
    sessionVersion: 1,
    loginAt: new Date().toISOString(),
    lastActivityAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    ipAddress: '127.0.0.1',
    userAgent: 'TestRunner',
    status: 'active'
  });

  const created = await createInstallerTrackingSession({
    installer: {
      id: installerId,
      name: 'Installer Auto GPS',
      username: 'installer_auto_gps',
      contractor: 'Mitra JKT-01',
      area: 'Jakarta'
    },
    sessionId
  });
  assert.ok(created);
  assert.equal(created.locationStatus, 'Waiting for GPS');

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  try {
    // 1. Before GPS verification:
    //    - Read-only Portal routes MUST succeed (200) so Installer sees today's WIB Work Orders immediately.
    //    - Operational mutation routes MUST fail-closed with 403 INSTALLER_GPS_VERIFICATION_REQUIRED.
    for (const ep of [
      '/api/bootstrap?mode=critical',
      '/api/tickets',
      '/api/work-orders',
      '/api/work-orders/progressive?phase=full&page=1&limit=50',
      '/api/tickets/wo-test-1/messages'
    ]) {
      const res = await fetch(`${baseUrl}${ep}`, { headers: authHeaders });
      assert.equal(res.status, 200, `Expected 200 read-only before GPS sync on ${ep}`);
    }

    for (const op of [
      { method: 'POST', ep: '/api/tickets/wo-test-1/check-in', body: { latitude: -6.2, longitude: 106.8 } },
      { method: 'POST', ep: '/api/tickets/wo-test-1/progress-report', body: { reportStatusLabel: 'COMPLETE' } },
      { method: 'POST', ep: '/api/tickets/wo-test-1/photo-evidence', body: {} },
      { method: 'POST', ep: '/api/tickets/wo-test-1/messages', body: { text: 'Update progres' } },
      { method: 'PATCH', ep: '/api/tickets/wo-test-1', body: { remarksWOInstaller: 'Blocked before GPS' } }
    ]) {
      const res = await fetch(`${baseUrl}${op.ep}`, {
        method: op.method,
        headers: authHeaders,
        body: JSON.stringify(op.body)
      });
      const body = await res.json();
      assert.equal(res.status, 403, `Expected 403 before GPS sync on ${op.method} ${op.ep}`);
      assert.equal(body.code, 'INSTALLER_GPS_VERIFICATION_REQUIRED');
    }

    const statusBefore = await fetch(`${baseUrl}/api/installer-tracking/session/status`, {
      headers: authHeaders
    }).then(r => r.json());
    assert.equal(statusBefore.allowed, false);
    assert.equal(statusBefore.gpsVerified, false);

    // 2. Null Island (0, 0) and stale timestamp (>120s old) must be rejected
    const nullIslandRes = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId,
        latitude: 0,
        longitude: 0,
        accuracy: 10,
        timestamp: new Date().toISOString()
      })
    });
    assert.equal(nullIslandRes.status, 400);

    const staleRes = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId,
        latitude: -6.2088,
        longitude: 106.8456,
        accuracy: 15,
        timestamp: new Date(Date.now() - 180_000).toISOString()
      })
    });
    assert.equal(staleRes.status, 400);

    // 3. Valid live GPS update succeeds and unlocks protected Installer routes
    const validSyncRes = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId,
        latitude: -6.2088,
        longitude: 106.8456,
        accuracy: 12,
        timestamp: new Date().toISOString()
      })
    });
    const validSyncBody = await validSyncRes.json();
    assert.equal(validSyncRes.status, 200);
    assert.equal(validSyncBody.success, true);
    assert.equal(validSyncBody.location?.locationStatus, 'Location Fresh');

    const statusAfter = await fetch(`${baseUrl}/api/installer-tracking/session/status`, {
      headers: authHeaders
    }).then(r => r.json());
    assert.equal(statusAfter.allowed, true);
    assert.equal(statusAfter.gpsVerified, true);

    const ticketsAfterRes = await fetch(`${baseUrl}/api/tickets`, { headers: authHeaders });
    assert.equal(ticketsAfterRes.status, 200);

    const woAfterRes = await fetch(`${baseUrl}/api/work-orders`, { headers: authHeaders });
    assert.equal(woAfterRes.status, 200);

    // 4. Mid-session permission denial revokes backend access immediately
    const denyRes = await fetch(`${baseUrl}/api/installer-tracking/session/status`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId,
        locationStatus: 'Permission Denied'
      })
    });
    assert.equal(denyRes.status, 200);

    const readTicketsAfterRevoke = await fetch(`${baseUrl}/api/tickets`, { headers: authHeaders });
    assert.equal(readTicketsAfterRevoke.status, 200, 'Read-only WO feed stays accessible on GPS revocation');

    const revokedActionRes = await fetch(`${baseUrl}/api/tickets/wo-test-1/messages`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ text: 'Blocked after permission denial' })
    });
    const revokedActionBody = await revokedActionRes.json();
    assert.equal(revokedActionRes.status, 403);
    assert.equal(revokedActionBody.code, 'INSTALLER_GPS_VERIFICATION_REQUIRED');

    // 5. Fail-closed: sessions without a tracking session row are NOT granted GPS verification
    const missingTrackingAccess = await checkInstallerSessionGpsAccess(
      { id: installerId, role: 'installer' },
      { sessionId: 'sess_no_tracking_row' }
    );
    assert.equal(missingTrackingAccess.allowed, false);
    assert.equal(missingTrackingAccess.hasTrackingSession, false);
    assert.equal(missingTrackingAccess.gpsVerified, false);
    assert.equal(missingTrackingAccess.locationStatus, 'Waiting for GPS');
  } finally {
    await endInstallerTrackingSession({ installerId, sessionId });
    const idx = SERVER_SESSIONS.findIndex(s => s.token === token);
    if (idx >= 0) SERVER_SESSIONS.splice(idx, 1);
    const uIdx = db.users.findIndex(u => u.id === installerId);
    if (uIdx >= 0) db.users.splice(uIdx, 1);
    if (!hadExistingTicket) {
      const tIdx = db.tickets.findIndex(t => t.id === testTicketId);
      if (tIdx >= 0) db.tickets.splice(tIdx, 1);
    }
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (prevSupabaseUrl !== undefined) process.env.SUPABASE_URL = prevSupabaseUrl;
    if (prevSupabaseKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupabaseKey;
    if (prevLocalMode !== undefined) process.env.ALLOW_LOCAL_JSON_MODE = prevLocalMode;
    else delete process.env.ALLOW_LOCAL_JSON_MODE;
    if (hadDataFile && originalDataBytes) {
      fs.writeFileSync(dataFile, originalDataBytes);
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
});

test('recordInstallerLocationUpdate fails loudly when Supabase fallback persistence fails', async () => {
  const prevSupabaseUrl = process.env.SUPABASE_URL;
  const prevSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevLocalMode = process.env.ALLOW_LOCAL_JSON_MODE;

  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  process.env.ALLOW_LOCAL_JSON_MODE = 'false';

  const sessionId = `sess_sb_fail_${crypto.randomBytes(6).toString('hex')}`;
  const installerId = 'inst-sb-fail-01';

  const mockSupabaseClient: any = {
    rpc: async () => ({ data: null, error: { message: 'rpc_missing' } }),
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === 'installer_sessions') {
              return {
                data: {
                  id: 'row-1',
                  installer_id: installerId,
                  session_id: sessionId,
                  login_at: new Date().toISOString(),
                  last_heartbeat_at: new Date().toISOString(),
                  last_location_at: null,
                  online_status: 'Online',
                  location_status: 'Waiting for GPS',
                  session_status: 'active',
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString()
                },
                error: null
              };
            }
            return { data: null, error: null };
          }
        })
      }),
      update: () => ({
        eq: () => ({
          eq: async () => ({ error: { message: 'simulated db write failure' } })
        })
      }),
      upsert: async () => ({ error: { message: 'simulated db upsert failure' } }),
      insert: async () => ({ error: null })
    })
  };

  setSupabaseBackendClientForTesting(mockSupabaseClient);
  try {
    const res = await recordInstallerLocationUpdate({
      installer: {
        id: installerId,
        role: 'installer',
        name: 'Installer Fail Test',
        username: 'inst_fail'
      },
      requireFreshVerification: true,
      point: {
        sessionId,
        latitude: -6.2,
        longitude: 106.8,
        accuracy: 10,
        timestamp: new Date().toISOString()
      }
    });

    assert.equal(res.success, false);
    assert.equal(res.status, 503);
    assert.equal(res.code, 'MONITORING_SYNC_FAILED');
  } finally {
    resetSupabaseBackendClientForTesting();
    if (prevSupabaseUrl !== undefined) process.env.SUPABASE_URL = prevSupabaseUrl;
    else delete process.env.SUPABASE_URL;
    if (prevSupabaseKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupabaseKey;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (prevLocalMode !== undefined) process.env.ALLOW_LOCAL_JSON_MODE = prevLocalMode;
    else delete process.env.ALLOW_LOCAL_JSON_MODE;
  }
});
