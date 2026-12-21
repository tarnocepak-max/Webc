import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createExpressApp, SERVER_SESSIONS, db, invalidateGlobalConfigCache } from '../server.ts';
import {
  OPERATIONAL_DB_FILE,
  captureEnvSnapshot,
  closeHttpServer,
  computeFileSha256,
  restoreDbAndSessions,
  restoreEnvSnapshot,
  setupIsolatedLocalDb,
  snapshotDbAndSessions
} from './helpers/isolatedLocalDb.ts';
import {
  ATTENDANCE_STORAGE_BUCKET,
  buildStaffMonitoringSnapshot,
  clearPresenceThrottleCacheForTests,
  computeStaffOnlineStatus,
  getJakartaDateWib,
  isSafeAttendanceSelfiePath,
  isValidAttendanceCoordinate,
  normalizeAttendanceUuid as normalizeBackendAttendanceUuid,
  parseAndValidateSelfiePayload,
  sanitizeAttendanceDbErrorMessage,
  sanitizeClientProvidedAttendanceId,
  submitStaffAttendanceCheckIn
} from '../server/staffAttendanceService.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  ATTENDANCE_CHECK_TIMEOUT_MS,
  ATTENDANCE_CHECKIN_TIMEOUT_MS,
  fetchTodayAttendance,
  formatFriendlyAttendanceError,
  generatePureUuid,
  normalizeAttendanceUuid as normalizeFrontendAttendanceUuid,
  sanitizeAttendanceRecord,
  sanitizeLegacyAttendanceLocalStorage,
  submitAttendanceCheckIn
} from '../src/services/staffAttendanceService.ts';
import { createTimeoutError } from '../src/utils/apiClient.ts';

const PURE_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
import {
  INITIAL_FACE_STABILITY_STATE,
  evaluateFaceFrameConditions
} from '../src/services/faceSelfieDetectionService.ts';

// Valid minimal JPEG bytes (SOI + APP0 + SOS + EOI, padded > 32 bytes for validation)
function createValidJpegDataUri(): string {
  const bytes = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
    0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
    0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
    0x13, 0x0f, 0xff, 0xd9
  ]);
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
}

test('WIB date calculation handles UTC midnight boundaries accurately in Asia/Jakarta', () => {
  // 2026-12-03 16:59:00 UTC -> 23:59:00 WIB (2026-12-03)
  assert.equal(getJakartaDateWib(new Date('2026-12-03T16:59:00Z')), '2026-12-03');
  // 2026-12-03 17:01:00 UTC -> 00:01:00 WIB (2026-12-04)
  assert.equal(getJakartaDateWib(new Date('2026-12-03T17:01:00Z')), '2026-12-04');
});

test('GPS & Selfie validation enforce strict security constraints', () => {
  assert.equal(isValidAttendanceCoordinate(-6.2, 106.8166), true);
  assert.equal(isValidAttendanceCoordinate(0, 0), false);
  assert.equal(isValidAttendanceCoordinate(null, 106.8), false);
  assert.equal(isValidAttendanceCoordinate(95, 106.8), false);
  assert.equal(isValidAttendanceCoordinate(-6.2, 200), false);

  const validImg = parseAndValidateSelfiePayload({
    fileData: createValidJpegDataUri(),
    mimeType: 'image/jpeg',
    fileName: 'selfie.jpg'
  });
  assert.equal(validImg.valid, true);

  const spoofedImg = parseAndValidateSelfiePayload({
    fileData: `data:image/jpeg;base64,${Buffer.from('NOT_A_REAL_JPEG_HEADER_PAYLOAD_1234567890').toString('base64')}`,
    mimeType: 'image/jpeg',
    fileName: 'selfie.jpg'
  });
  assert.equal(spoofedImg.valid, false);

  assert.equal(isSafeAttendanceSelfiePath('../secret/file.jpg').valid, false);
  assert.equal(isSafeAttendanceSelfiePath('u-1/2026-12-03/selfie_123.jpg').valid, true);
});

test('Local AI Face Selfie state machine enforces 1 centered face, lighting, and ~1s stability without countdown/manual trigger', () => {
  const frameW = 640;
  const frameH = 480;
  const centeredFace = { originX: 200, originY: 100, width: 240, height: 280, confidence: 0.95 };

  // 0 faces -> NO_FACE
  const noFace = evaluateFaceFrameConditions({
    detections: [],
    averageLuminance: 120,
    frameWidth: frameW,
    frameHeight: frameH,
    stabilityState: INITIAL_FACE_STABILITY_STATE,
    nowMs: 1000
  });
  assert.equal(noFace.status, 'NO_FACE');
  assert.equal(noFace.readyToAutoCapture, false);

  // >1 faces -> MULTIPLE_FACES & resets stability
  const multiFace = evaluateFaceFrameConditions({
    detections: [centeredFace, { originX: 40, originY: 80, width: 120, height: 140 }],
    averageLuminance: 120,
    frameWidth: frameW,
    frameHeight: frameH,
    stabilityState: { stableSinceMs: 500, anchorCenterX: 0.5, anchorCenterY: 0.5, anchorSizeRatio: 0.5 },
    nowMs: 1200
  });
  assert.equal(multiFace.status, 'MULTIPLE_FACES');
  assert.equal(multiFace.nextStabilityState.stableSinceMs, null);

  // Dark lighting -> LOW_LIGHT & resets stability
  const darkRes = evaluateFaceFrameConditions({
    detections: [centeredFace],
    averageLuminance: 20,
    frameWidth: frameW,
    frameHeight: frameH,
    stabilityState: { stableSinceMs: 500, anchorCenterX: 0.5, anchorCenterY: 0.5, anchorSizeRatio: 0.5 },
    nowMs: 1200
  });
  assert.equal(darkRes.status, 'LOW_LIGHT');
  assert.equal(darkRes.nextStabilityState.stableSinceMs, null);

  // Valid centered face starts stabilization at t=1000ms
  const s1 = evaluateFaceFrameConditions({
    detections: [centeredFace],
    averageLuminance: 135,
    frameWidth: frameW,
    frameHeight: frameH,
    stabilityState: INITIAL_FACE_STABILITY_STATE,
    nowMs: 1000
  });
  assert.equal(s1.status, 'STABILIZING');
  assert.equal(s1.readyToAutoCapture, false);

  // Still holding at t=1600ms -> not ready yet
  const s2 = evaluateFaceFrameConditions({
    detections: [centeredFace],
    averageLuminance: 135,
    frameWidth: frameW,
    frameHeight: frameH,
    stabilityState: s1.nextStabilityState,
    nowMs: 1600
  });
  assert.equal(s2.status, 'STABILIZING');
  assert.equal(s2.readyToAutoCapture, false);

  // Sudden large movement resets stability
  const moved = evaluateFaceFrameConditions({
    detections: [{ originX: 300, originY: 160, width: 240, height: 280 }],
    averageLuminance: 135,
    frameWidth: frameW,
    frameHeight: frameH,
    stabilityState: s2.nextStabilityState,
    nowMs: 1800
  });
  assert.equal(moved.status, 'MOVING');
  assert.equal(moved.readyToAutoCapture, false);

  // Holding steady past 1000ms from anchor triggers readyToAutoCapture
  const ready = evaluateFaceFrameConditions({
    detections: [centeredFace],
    averageLuminance: 135,
    frameWidth: frameW,
    frameHeight: frameH,
    stabilityState: s2.nextStabilityState,
    nowMs: 2100
  });
  assert.equal(ready.status, 'READY_TO_CAPTURE');
  assert.equal(ready.readyToAutoCapture, true);
  assert.equal(ready.progress01, 1);
});

test('Presence online/offline status is completely decoupled from daily attendance check-in', () => {
  const nowMs = Date.parse('2026-12-03T10:00:00Z');
  assert.equal(
    computeStaffOnlineStatus({ lastActiveAt: '2026-12-03T09:59:00Z', isExplicitlyOffline: false }, nowMs).onlineStatus,
    'Online'
  );
  assert.equal(
    computeStaffOnlineStatus({ lastActiveAt: '2026-12-03T09:59:00Z', isExplicitlyOffline: true }, nowMs).onlineStatus,
    'Offline'
  );
  assert.equal(
    computeStaffOnlineStatus({ lastActiveAt: '2026-12-03T09:50:00Z', isExplicitlyOffline: false }, nowMs).onlineStatus,
    'Offline'
  );

  const snapshot = buildStaffMonitoringSnapshot({
    dateWIB: '2026-12-03',
    nowMs,
    users: [
      { id: 'u-a', name: 'Staff A', username: 'a', role: 'installer', active: true },
      { id: 'u-b', name: 'Staff B', username: 'b', role: 'dispatch', active: true }
    ],
    attendanceRows: [
      {
        id: 'att-1',
        userId: 'u-a',
        attendanceDate: '2026-12-03',
        checkInAt: '2026-12-03T01:00:00Z',
        latitude: -6.2,
        longitude: 106.8,
        gpsAccuracy: 12,
        selfiePath: 'u-a/2026-12-03/selfie_1.jpg',
        selfieMimeType: 'image/jpeg',
        selfieSizeBytes: 100
      }
    ],
    presenceRows: [
      // Checked-in staff is explicitly offline
      { userId: 'u-a', lastActiveAt: '2026-12-03T08:00:00Z', isExplicitlyOffline: true },
      // Not-checked-in staff is online
      { userId: 'u-b', lastActiveAt: '2026-12-03T09:59:30Z', isExplicitlyOffline: false }
    ]
  });

  assert.deepEqual(snapshot.summary, {
    totalStaff: 2,
    checkedIn: 1,
    notCheckedIn: 1,
    online: 1,
    offline: 1
  });
  const aRow = snapshot.staff.find(s => s.userId === 'u-a')!;
  const bRow = snapshot.staff.find(s => s.userId === 'u-b')!;
  assert.equal(aRow.attendanceStatus, 'Checked In');
  assert.equal(aRow.onlineStatus, 'Offline');
  assert.equal(bRow.attendanceStatus, 'Not Checked In');
  assert.equal(bRow.onlineStatus, 'Online');
});

test('End-to-end Express attendance, RBAC, selfie download, idempotency, and presence lifecycle', async () => {
  const iso = setupIsolatedLocalDb({ prefix: 'morajaws-staff-att-e2e-' });
  iso.captureDb(db, SERVER_SESSIONS);
  clearPresenceThrottleCacheForTests();

  let server: http.Server | null = null;
  const createdUserIds: string[] = [];
  const createdSessionTokens: string[] = [];
  const createdAttendanceIds: string[] = [];
  const createdUploadFiles: string[] = [];

  try {
    const app = await createExpressApp({ skipVite: true, apiOnly: true });
    server = http.createServer(app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

  const registerTestSession = (role: 'super_admin' | 'dispatch' | 'leader' | 'installer', suffix: string) => {
    const id = `att-test-${role}-${suffix}`;
    const token = `tok_att_${role}_${crypto.randomBytes(8).toString('hex')}`;
    const sessionId = `sess_att_${role}_${crypto.randomBytes(6).toString('hex')}`;
    db.users.push({
      id,
      name: `Test ${role} ${suffix}`,
      username: `test_${role}_${suffix}`,
      email: `${role}_${suffix}@morajaws.test`,
      role,
      active: true,
      mustChangePassword: false,
      sessionVersion: 1,
      passwordHash: 'test_hash',
      createdAt: new Date().toISOString()
    });
    SERVER_SESSIONS.push({
      sessionId,
      token,
      userId: id,
      username: `test_${role}_${suffix}`,
      name: `Test ${role} ${suffix}`,
      role,
      sessionVersion: 1,
      loginAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      status: 'active'
    });
    createdUserIds.push(id);
    createdSessionTokens.push(token);
    return { id, token };
  };

    // 1. Unauthenticated access rejected
    const unauthToday = await fetch(`${baseUrl}/api/attendance/today`);
    assert.equal(unauthToday.status, 401);
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/staff-attendance`);
    assert.equal(unauthAdmin.status, 401);

    const runSuffix = crypto.randomBytes(4).toString('hex');
    const su = registerTestSession('super_admin', runSuffix);
    const disp = registerTestSession('dispatch', runSuffix);
    const leader = registerTestSession('leader', runSuffix);
    const inst = registerTestSession('installer', runSuffix);

    // 2. All 4 roles check-in successfully, and second check-in stays idempotent
    const selfieUri = createValidJpegDataUri();
    let installerSelfiePath = '';
    let installerOriginalCheckInAt = '';

    for (const actor of [
      { ...su, lat: -6.2001, lng: 106.8161 },
      { ...disp, lat: -6.2101, lng: 106.8261 },
      { ...leader, lat: -6.2201, lng: 106.8361 },
      { ...inst, lat: -6.2301, lng: 106.8461 }
    ]) {
      const beforeRes = await fetch(`${baseUrl}/api/attendance/today`, {
        headers: { Authorization: `Bearer ${actor.token}` }
      });
      assert.equal(beforeRes.status, 200);
      const beforeJson = (await beforeRes.json()) as any;
      assert.equal(beforeJson.requireAttendance, true);
      assert.equal(beforeJson.hasCheckedInToday, false);

      const postRes = await fetch(`${baseUrl}/api/attendance/check-in`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${actor.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          latitude: actor.lat,
          longitude: actor.lng,
          gpsAccuracy: 14,
          fileData: selfieUri,
          mimeType: 'image/jpeg',
          fileName: 'selfie.jpg'
        })
      });
      assert.equal(postRes.status, 201);
      const postJson = (await postRes.json()) as any;
      assert.equal(postJson.success, true);
      assert.equal(postJson.alreadyCheckedIn, false);
      assert.match(String(postJson.attendance.id), PURE_UUID_REGEX);
      assert.equal(String(postJson.attendance.id).startsWith('att_'), false);
      createdAttendanceIds.push(postJson.attendance.id);
      createdUploadFiles.push(
        path.resolve(iso.tempDir, 'uploads', ATTENDANCE_STORAGE_BUCKET, postJson.attendance.selfiePath)
      );

      if (actor.id === inst.id) {
        installerSelfiePath = postJson.attendance.selfiePath;
        installerOriginalCheckInAt = postJson.attendance.checkInAt;
      }

      // Duplicate submission same day must NOT overwrite original check_in_at or GPS
      const dupRes = await fetch(`${baseUrl}/api/attendance/check-in`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${actor.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          latitude: -7.9999,
          longitude: 110.9999,
          gpsAccuracy: 99,
          fileData: selfieUri
        })
      });
      assert.equal(dupRes.status, 200);
      const dupJson = (await dupRes.json()) as any;
      assert.equal(dupJson.alreadyCheckedIn, true);
      assert.equal(dupJson.attendance.latitude, actor.lat);
      assert.equal(dupJson.attendance.checkInAt, postJson.attendance.checkInAt);

      // Re-login today check passes directly
      const afterRes = await fetch(`${baseUrl}/api/attendance/today`, {
        headers: { Authorization: `Bearer ${actor.token}` }
      });
      const afterJson = (await afterRes.json()) as any;
      assert.equal(afterJson.hasCheckedInToday, true);
      assert.equal(afterJson.requireAttendance, false);
      assert.equal(afterJson.attendance.checkInAt, postJson.attendance.checkInAt);
    }

    assert.ok(installerSelfiePath);
    assert.ok(installerOriginalCheckInAt);

    // 3. RBAC enforcement on private selfie endpoint & admin monitoring endpoint
    const dispMonitoringRes = await fetch(`${baseUrl}/api/admin/staff-attendance`, {
      headers: { Authorization: `Bearer ${disp.token}` }
    });
    assert.equal(dispMonitoringRes.status, 403);

    const dispOtherSelfie = await fetch(
      `${baseUrl}/api/attendance/selfie?path=${encodeURIComponent(installerSelfiePath)}`,
      { headers: { Authorization: `Bearer ${disp.token}` } }
    );
    assert.equal(dispOtherSelfie.status, 403);

    const traversalSelfie = await fetch(
      `${baseUrl}/api/attendance/selfie?path=${encodeURIComponent('../etc/passwd')}`,
      { headers: { Authorization: `Bearer ${su.token}` } }
    );
    assert.equal(traversalSelfie.status, 400);

    const ownerSelfie = await fetch(
      `${baseUrl}/api/attendance/selfie?path=${encodeURIComponent(installerSelfiePath)}`,
      { headers: { Authorization: `Bearer ${inst.token}` } }
    );
    assert.equal(ownerSelfie.status, 200);
    assert.equal(ownerSelfie.headers.get('content-type'), 'image/jpeg');

    const superAdminSelfie = await fetch(
      `${baseUrl}/api/attendance/selfie?path=${encodeURIComponent(installerSelfiePath)}`,
      { headers: { Authorization: `Bearer ${su.token}` } }
    );
    assert.equal(superAdminSelfie.status, 200);

    // 4. Logout marks presence Offline immediately while attendance remains Checked In
    await fetch(`${baseUrl}/api/presence/heartbeat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${leader.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ status: 'online', source: 'test' })
    });

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${leader.token}` }
    });
    assert.equal(logoutRes.status, 200);

    const adminRes = await fetch(`${baseUrl}/api/admin/staff-attendance`, {
      headers: { Authorization: `Bearer ${su.token}` }
    });
    assert.equal(adminRes.status, 200);
    const adminJson = (await adminRes.json()) as any;
    assert.equal(adminJson.success, true);

    const leaderEntry = adminJson.staff.find((s: any) => s.userId === leader.id);
    assert.ok(leaderEntry);
    assert.equal(leaderEntry.hasCheckedIn, true);
    assert.equal(leaderEntry.attendanceStatus, 'Checked In');
    assert.equal(leaderEntry.isOnline, false);
    assert.equal(leaderEntry.onlineStatus, 'Offline');
  } finally {
    await iso.cleanup({
      server,
      db,
      serverSessions: SERVER_SESSIONS,
      invalidateGlobalConfigCache,
      beforeRestore: () => {
        for (const filePath of createdUploadFiles) {
          try {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
          } catch {}
        }
      },
      afterRestore: () => {
        clearPresenceThrottleCacheForTests();
      },
      label: 'staffAttendanceAndMonitoring E2E'
    });
  }
});

test('Supabase mode staff_attendance omits id on INSERT for gen_random_uuid(), enforces UUID/unique/idempotency, stores selfie & GPS, and feeds monitoring', async () => {
  const envSnapshot = captureEnvSnapshot();
  const operationalHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);
  const dbSnapshot = snapshotDbAndSessions(db, SERVER_SESSIONS);
  process.env.NODE_ENV = 'test';
  process.env.SUPABASE_URL = 'https://test-morajaws.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_attendance_uuid_key_123456';
  process.env.ALLOW_LOCAL_JSON_MODE = 'false';
  clearPresenceThrottleCacheForTests();
  let server: http.Server | null = null;

  const runSuffix = crypto.randomBytes(4).toString('hex');
  const superAdminId = `sb-su-${runSuffix}`;
  const installerId = `sb-inst-${runSuffix}`;

  const supabaseUsers = [
    {
      id: superAdminId,
      name: 'Supabase Superadmin',
      username: `sb_su_${runSuffix}`,
      email: `sb_su_${runSuffix}@morajaws.test`,
      role: 'super_admin',
      active: true,
      is_deleted: false,
      must_change_password: false,
      session_version: 1,
      password_hash: 'test_hash',
      contractor: '',
      area: 'Jakarta',
      phone: '0811111111'
    },
    {
      id: installerId,
      name: 'Supabase Installer',
      username: `sb_inst_${runSuffix}`,
      email: `sb_inst_${runSuffix}@morajaws.test`,
      role: 'installer',
      active: true,
      is_deleted: false,
      must_change_password: false,
      session_version: 1,
      password_hash: 'test_hash',
      contractor: 'PT Mora',
      area: 'Jakarta Selatan',
      phone: '0822222222'
    }
  ];

  const attendanceTable: any[] = [];
  const presenceTable: any[] = [];
  const storageObjects = new Map<string, { buffer: Buffer; contentType: string }>();
  const capturedInsertPayloads: any[] = [];
  let skipPreCheckOnce = false;

  const mockSupabaseClient: any = {
    from(table: string) {
      const filters: Array<(row: any) => boolean> = [];
      let orderCol: string | null = null;
      let orderAsc = true;
      let limitCount: number | null = null;

      const applyQuery = () => {
        let rows =
          table === 'users'
            ? [...supabaseUsers]
            : table === 'staff_attendance'
            ? [...attendanceTable]
            : table === 'staff_presence'
            ? [...presenceTable]
            : [];
        for (const fn of filters) {
          rows = rows.filter(fn);
        }
        if (orderCol) {
          const col = orderCol;
          rows.sort((a, b) => {
            const av = String(a[col] || '');
            const bv = String(b[col] || '');
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        if (limitCount !== null) {
          rows = rows.slice(0, limitCount);
        }
        return rows;
      };

      const builder: any = {
        select() {
          return builder;
        },
        eq(col: string, val: any) {
          filters.push(row => row[col] === val);
          return builder;
        },
        neq(col: string, val: any) {
          filters.push(row => row[col] !== val);
          return builder;
        },
        or() {
          return builder;
        },
        in(col: string, vals: any[]) {
          filters.push(row => Array.isArray(vals) && vals.includes(row[col]));
          return builder;
        },
        ilike(col: string, val: string) {
          const target = String(val || '').toLowerCase();
          filters.push(row => String(row[col] || '').toLowerCase() === target);
          return builder;
        },
        update() {
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending !== false;
          return builder;
        },
        limit(n: number) {
          limitCount = n;
          return builder;
        },
        async maybeSingle() {
          if (table === 'staff_attendance' && skipPreCheckOnce) {
            skipPreCheckOnce = false;
            return { data: null, error: null };
          }
          const rows = applyQuery();
          return { data: rows[0] || null, error: null };
        },
        then(resolve: (val: any) => void, reject?: (err: any) => void) {
          return Promise.resolve({ data: applyQuery(), error: null }).then(resolve, reject);
        },
        insert(payload: any) {
          const rowsToInsert = Array.isArray(payload) ? payload : [payload];
          const inserted: any[] = [];
          let insertError: any = null;

          if (table === 'staff_attendance') {
            for (const row of rowsToInsert) {
              capturedInsertPayloads.push({ ...row });

              // Strictly simulate PostgreSQL column: id uuid NOT NULL DEFAULT gen_random_uuid()
              if ('id' in row && row.id !== undefined) {
                if (typeof row.id !== 'string' || !PURE_UUID_REGEX.test(row.id)) {
                  insertError = {
                    code: '22P02',
                    message: `invalid input syntax for type uuid: "${String(row.id)}"`
                  };
                  break;
                }
              }

              const duplicate = attendanceTable.find(
                existing =>
                  existing.user_id === row.user_id &&
                  existing.attendance_date === row.attendance_date
              );
              if (duplicate) {
                insertError = {
                  code: '23505',
                  message: 'duplicate key value violates unique constraint "uq_staff_attendance_user_date"'
                };
                break;
              }

              const dbRow = {
                ...row,
                id: row.id ?? crypto.randomUUID(),
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
              };
              attendanceTable.push(dbRow);
              inserted.push(dbRow);
            }
          } else if (table === 'audit_logs') {
            inserted.push(...rowsToInsert);
          }

          return {
            select() {
              return {
                async single() {
                  if (insertError) {
                    return { data: null, error: insertError };
                  }
                  return { data: inserted[0] || null, error: null };
                }
              };
            },
            then(resolve: (val: any) => void, reject?: (err: any) => void) {
              return Promise.resolve({
                data: insertError ? null : inserted,
                error: insertError
              }).then(resolve, reject);
            }
          };
        },
        async upsert(payload: any) {
          if (table === 'staff_presence') {
            const idx = presenceTable.findIndex(r => r.user_id === payload.user_id);
            if (idx >= 0) presenceTable[idx] = { ...presenceTable[idx], ...payload };
            else presenceTable.push({ ...payload });
          }
          return { data: [payload], error: null };
        }
      };

      return builder;
    },
    storage: {
      from(bucket: string) {
        return {
          async upload(storagePath: string, fileBuffer: Buffer, opts?: { contentType?: string }) {
            const key = `${bucket}/${storagePath}`;
            storageObjects.set(key, {
              buffer: Buffer.from(fileBuffer),
              contentType: opts?.contentType || 'image/jpeg'
            });
            return { data: { path: storagePath }, error: null };
          },
          async createSignedUrl(storagePath: string) {
            return { data: { signedUrl: `https://test-morajaws.supabase.co/storage/v1/object/sign/${bucket}/${storagePath}` }, error: null };
          },
          async download(storagePath: string) {
            const obj = storageObjects.get(`${bucket}/${storagePath}`);
            if (!obj) {
              return { data: null, error: { message: 'Not found' } };
            }
            return {
              data: {
                type: obj.contentType,
                async arrayBuffer() {
                  return obj.buffer.buffer.slice(
                    obj.buffer.byteOffset,
                    obj.buffer.byteOffset + obj.buffer.byteLength
                  );
                }
              },
              error: null
            };
          },
          async remove(paths: string[]) {
            for (const p of paths) {
              storageObjects.delete(`${bucket}/${p}`);
            }
            return { data: [], error: null };
          }
        };
      }
    }
  };

  try {
    setSupabaseBackendClientForTesting(mockSupabaseClient);

    const app = await createExpressApp({ skipVite: true, apiOnly: true });
    server = http.createServer(app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const createdTokens: string[] = [];
    const registerSession = (u: (typeof supabaseUsers)[number]) => {
      const token = `tok_sb_${u.role}_${crypto.randomBytes(8).toString('hex')}`;
      SERVER_SESSIONS.push({
        sessionId: `sess_sb_${u.role}_${crypto.randomBytes(6).toString('hex')}`,
        token,
        userId: u.id,
        username: u.username,
        name: u.name,
        role: u.role as any,
        sessionVersion: 1,
        loginAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        status: 'active'
      });
      createdTokens.push(token);
      return token;
    };

    const suToken = registerSession(supabaseUsers[0]);
    const instToken = registerSession(supabaseUsers[1]);
    const selfieUri = createValidJpegDataUri();

    // 1. Check-in succeeds with HTTP 201 and valid DB-generated UUID (no 'id' sent on INSERT)
    const checkInRes = await fetch(`${baseUrl}/api/attendance/check-in`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${instToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        latitude: -6.234567,
        longitude: 106.812345,
        gpsAccuracy: 11.4,
        fileData: selfieUri,
        mimeType: 'image/jpeg',
        fileName: 'selfie.jpg'
      })
    });
    assert.equal(checkInRes.status, 201);
    const checkInJson = (await checkInRes.json()) as any;
    assert.equal(checkInJson.success, true);
    assert.equal(checkInJson.alreadyCheckedIn, false);
    assert.equal('id' in capturedInsertPayloads[0], false, 'INSERT payload must omit id so gen_random_uuid() applies');
    assert.match(String(checkInJson.attendance.id), PURE_UUID_REGEX);
    assert.equal(String(checkInJson.attendance.id).startsWith('att_'), false);
    assert.equal(checkInJson.attendance.latitude, -6.234567);
    assert.equal(checkInJson.attendance.longitude, 106.812345);
    assert.equal(checkInJson.attendance.gpsAccuracy, 11.4);

    // 2. Selfie stored in staff-attendance-selfies bucket and retrievable via RBAC endpoint
    const expectedBucketKey = `${ATTENDANCE_STORAGE_BUCKET}/${checkInJson.attendance.selfiePath}`;
    assert.equal(storageObjects.has(expectedBucketKey), true);
    const selfieRes = await fetch(
      `${baseUrl}/api/attendance/selfie?path=${encodeURIComponent(checkInJson.attendance.selfiePath)}`,
      { headers: { Authorization: `Bearer ${suToken}` } }
    );
    assert.equal(selfieRes.status, 200);
    assert.equal(selfieRes.headers.get('content-type'), 'image/jpeg');

    // 3. Idempotent repeat check-in returns HTTP 200 with same UUID and GPS
    const dupRes = await fetch(`${baseUrl}/api/attendance/check-in`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${instToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        latitude: -7.5,
        longitude: 110.5,
        gpsAccuracy: 80,
        fileData: selfieUri
      })
    });
    assert.equal(dupRes.status, 200);
    const dupJson = (await dupRes.json()) as any;
    assert.equal(dupJson.alreadyCheckedIn, true);
    assert.equal(dupJson.attendance.id, checkInJson.attendance.id);
    assert.equal(dupJson.attendance.latitude, -6.234567);
    assert.equal(attendanceTable.length, 1);

    // 4. Unique constraint race simulation (bypassing pre-check hits 23505 and recovers cleanly + deletes orphan selfie)
    skipPreCheckOnce = true;
    const raceRes = await submitStaffAttendanceCheckIn({
      ctx: { isSupabaseMode: true, isLocalJsonModeAllowed: false },
      user: { id: installerId, role: 'installer', name: 'Supabase Installer', username: supabaseUsers[1].username },
      latitude: -6.9,
      longitude: 107.6,
      gpsAccuracy: 25,
      fileData: selfieUri,
      mimeType: 'image/jpeg',
      fileName: 'selfie.jpg'
    });
    assert.equal(raceRes.success, true);
    assert.equal(raceRes.alreadyCheckedIn, true);
    assert.equal(raceRes.attendance?.id, checkInJson.attendance.id);
    assert.equal(attendanceTable.length, 1);
    assert.equal(storageObjects.size, 1, 'Orphan selfie from 23505 race must be removed');

    // 5. Attendance Monitoring reads the Supabase record cleanly
    const adminRes = await fetch(`${baseUrl}/api/admin/staff-attendance`, {
      headers: { Authorization: `Bearer ${suToken}` }
    });
    assert.equal(adminRes.status, 200);
    const adminJson = (await adminRes.json()) as any;
    assert.equal(adminJson.success, true);
    const monitoredInstaller = adminJson.staff.find((s: any) => s.userId === installerId);
    assert.ok(monitoredInstaller);
    assert.equal(monitoredInstaller.hasCheckedIn, true);
    assert.equal(monitoredInstaller.attendanceStatus, 'Checked In');
    assert.equal(monitoredInstaller.latitude, -6.234567);
    assert.equal(monitoredInstaller.longitude, 106.812345);
    assert.equal(monitoredInstaller.selfiePath, checkInJson.attendance.selfiePath);
  } finally {
    try {
      await closeHttpServer(server);
    } finally {
      restoreDbAndSessions(db, SERVER_SESSIONS, dbSnapshot, invalidateGlobalConfigCache);
      clearPresenceThrottleCacheForTests();
      resetSupabaseBackendClientForTesting();
      restoreEnvSnapshot(envSnapshot);
    }
    assert.equal(
      computeFileSha256(OPERATIONAL_DB_FILE),
      operationalHashBefore,
      'Operational data/morajaws_database.json SHA-256 MUST remain unchanged after Supabase attendance test'
    );
  }
});

test('Migration 023 defines staff_attendance.id as UUID PRIMARY KEY DEFAULT gen_random_uuid() and remains compatible with Migration 024 & backend', () => {
  const mig023Path = path.resolve(process.cwd(), 'migrations', '023_staff_attendance_and_presence.sql');
  const mig024Path = path.resolve(process.cwd(), 'migrations', '024_staff_attendance_schema_alignment.sql');
  const servicePath = path.resolve(process.cwd(), 'server', 'staffAttendanceService.ts');

  const sql023 = fs.readFileSync(mig023Path, 'utf8');
  const sql024 = fs.readFileSync(mig024Path, 'utf8');
  const serviceSrc = fs.readFileSync(servicePath, 'utf8');

  // 1. Migration 023 creates public.staff_attendance with id UUID PRIMARY KEY DEFAULT gen_random_uuid()
  const tableBlockMatch = sql023.match(
    /CREATE TABLE IF NOT EXISTS public\.staff_attendance\s*\(([\s\S]*?)\);/i
  );
  assert.ok(tableBlockMatch, 'Migration 023 must define CREATE TABLE IF NOT EXISTS public.staff_attendance');
  const tableDef = tableBlockMatch[1];
  assert.match(
    tableDef,
    /\bid\s+UUID\s+PRIMARY\s+KEY\s+DEFAULT\s+gen_random_uuid\(\)/i,
    'staff_attendance.id must be UUID PRIMARY KEY DEFAULT gen_random_uuid()'
  );
  assert.doesNotMatch(tableDef, /\bid\s+TEXT\s+PRIMARY\s+KEY/i);

  // 2. Migration 024 does not alter or conflict with column id type/default
  assert.doesNotMatch(sql024, /ALTER\s+COLUMN\s+id\b/i);
  assert.match(sql024, /ALTER TABLE public\.staff_attendance/i);
  assert.match(sql024, /ALTER COLUMN gps_accuracy DROP NOT NULL/i);

  // 3. Backend Supabase insert omits id and local fallback uses pure crypto.randomUUID()
  assert.doesNotMatch(serviceSrc, /`att_\$\{crypto\.randomUUID\(\)\}`/);
  assert.match(serviceSrc, /id:\s*crypto\.randomUUID\(\)/);
});

test('UUID normalizers, localStorage legacy cleanup, and Indonesian error formatter strip att_ prefixes safely', () => {
  const legacyId = 'att_CFC85510-412D-45C1-BC41-B780DE6E3C47';
  const expectedUuid = 'cfc85510-412d-45c1-bc41-b780de6e3c47';

  assert.equal(normalizeFrontendAttendanceUuid(legacyId), expectedUuid);
  assert.equal(normalizeBackendAttendanceUuid(legacyId), expectedUuid);
  assert.equal(normalizeFrontendAttendanceUuid('att_not-a-valid-uuid'), null);
  assert.equal(normalizeBackendAttendanceUuid('not-a-valid-uuid'), null);

  const generated = generatePureUuid();
  assert.match(generated, PURE_UUID_REGEX);
  assert.equal(generated.startsWith('att_'), false);

  const sanitizedRecord = sanitizeAttendanceRecord({
    id: legacyId,
    userId: 'u-inst-1',
    attendanceDate: '2026-12-06'
  });
  assert.equal(sanitizedRecord.id, expectedUuid);

  const clientCheck = sanitizeClientProvidedAttendanceId(legacyId);
  assert.equal(clientCheck.hadLegacyPrefix, true);
  assert.equal(clientCheck.normalizedUuid, expectedUuid);

  // Mock window.localStorage to verify legacy att_ values in attendance keys get cleaned
  const store = new Map<string, string>([
    ['morajaws_attendance_draft', JSON.stringify({ id: legacyId, attemptId: legacyId, ok: true })],
    ['morajaws_attendance_last_id', legacyId],
    ['unrelated_key', JSON.stringify({ id: 'att_keep_me' })]
  ]);
  const prevWindow = (globalThis as any).window;
  (globalThis as any).window = {
    localStorage: {
      get length() {
        return store.size;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      getItem(k: string) {
        return store.has(k) ? store.get(k)! : null;
      },
      setItem(k: string, v: string) {
        store.set(k, String(v));
      },
      removeItem(k: string) {
        store.delete(k);
      }
    }
  };

  try {
    const cleanedCount = sanitizeLegacyAttendanceLocalStorage();
    assert.equal(cleanedCount, 2);
    const updatedDraft = JSON.parse(store.get('morajaws_attendance_draft') || '{}');
    assert.equal(updatedDraft.id, expectedUuid);
    assert.equal(updatedDraft.attemptId, expectedUuid);
    assert.equal(store.get('morajaws_attendance_last_id'), expectedUuid);
    assert.equal(JSON.parse(store.get('unrelated_key') || '{}').id, 'att_keep_me');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  }

  // Error formatter hides raw SQL/UUID internals and outputs friendly Indonesian guidance
  const prevConsoleError = console.error;
  console.error = () => {};
  try {
    const friendlyClient = formatFriendlyAttendanceError(
      new Error('invalid input syntax for type uuid: "att_cfc85510-412d-45c1-bc41-b780de6e3c47"'),
      'test'
    );
    assert.doesNotMatch(friendlyClient, /invalid input syntax|postgres|sql|att_/i);
    assert.match(friendlyClient, /Kirim Ulang|Ambil Ulang Foto/i);

    const friendlyServer = sanitizeAttendanceDbErrorMessage(
      { code: '22P02', message: 'invalid input syntax for type uuid: "att_123"' },
      'Fallback error'
    );
    assert.doesNotMatch(friendlyServer, /invalid input syntax|att_123|22P02/i);
    assert.match(friendlyServer, /Format data absensi|Kirim Ulang/i);
  } finally {
    console.error = prevConsoleError;
  }
});

test('POST /api/attendance/check-in ignores legacy client att_ id payloads and returns sanitized error when DB rejects', async () => {
  const installerId = 'u-inst-legacy-payload-test';
  const envSnapshot = captureEnvSnapshot();
  const operationalHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);
  const dbSnapshot = snapshotDbAndSessions(db, SERVER_SESSIONS);

  process.env.NODE_ENV = 'test';
  process.env.SUPABASE_URL = 'https://mock-legacy-uuid.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key';
  process.env.ALLOW_LOCAL_JSON_MODE = 'false';
  clearPresenceThrottleCacheForTests();
  let server: http.Server | null = null;

  const capturedInserts: any[] = [];
  let forceUuidDbFailure = false;
  const mockUsers = [
    {
      id: installerId,
      username: 'legacy_installer',
      name: 'Legacy Test Installer',
      role: 'installer',
      active: true,
      is_deleted: false,
      must_change_password: false,
      session_version: 1,
      password_hash: 'test_hash'
    }
  ];

  const mockClient: any = {
    storage: {
      from() {
        return {
          async upload(storagePath: string) {
            return { data: { path: storagePath }, error: null };
          },
          async createSignedUrl(storagePath: string) {
            return {
              data: { signedUrl: `https://mock-legacy-uuid.supabase.co/storage/v1/object/sign/${storagePath}` },
              error: null
            };
          },
          async remove() {
            return { error: null };
          }
        };
      }
    },
    from(table: string) {
      const filters: Array<(row: any) => boolean> = [];
      const applyRows = () => {
        let rows = table === 'users' ? [...mockUsers] : [];
        for (const fn of filters) rows = rows.filter(fn);
        return rows;
      };
      const builder: any = {
        select() {
          return builder;
        },
        eq(col: string, val: any) {
          filters.push(row => row[col] === val);
          return builder;
        },
        neq(col: string, val: any) {
          filters.push(row => row[col] !== val);
          return builder;
        },
        or() {
          return builder;
        },
        in(col: string, vals: any[]) {
          filters.push(row => Array.isArray(vals) && vals.includes(row[col]));
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        update() {
          return builder;
        },
        async maybeSingle() {
          return { data: applyRows()[0] || null, error: null };
        },
        then(resolve: (val: any) => void, reject?: (err: any) => void) {
          return Promise.resolve({ data: applyRows(), error: null }).then(resolve, reject);
        },
        async upsert() {
          return { data: [], error: null };
        },
        insert(payload: any) {
          const rows = Array.isArray(payload) ? payload : [payload];
          if (table === 'staff_attendance') {
            capturedInserts.push(...rows);
          }
          return {
            select() {
              return {
                single: async () => {
                  if (table === 'staff_attendance' && forceUuidDbFailure) {
                    return {
                      data: null,
                      error: {
                        code: '22P02',
                        message: 'invalid input syntax for type uuid: "att_cfc85510-412d-45c1-bc41-b780de6e3c47"'
                      }
                    };
                  }
                  return {
                    data: {
                      id: crypto.randomUUID(),
                      ...rows[0],
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString()
                    },
                    error: null
                  };
                }
              };
            },
            then(resolve: (val: any) => void, reject?: (err: any) => void) {
              return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
            }
          };
        }
      };
      return builder;
    }
  };

  const prevWarn = console.warn;
  const prevErr = console.error;
  console.warn = () => {};
  console.error = () => {};

  try {
    setSupabaseBackendClientForTesting(mockClient);
    const app = await createExpressApp({ skipVite: true, apiOnly: true });
    server = http.createServer(app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const token = `tok_legacy_test_${crypto.randomBytes(6).toString('hex')}`;
    SERVER_SESSIONS.push({
      token,
      sessionId: `sess_legacy_${crypto.randomBytes(4).toString('hex')}`,
      userId: installerId,
      role: 'installer',
      name: 'Legacy Test Installer',
      username: 'legacy_installer',
      sessionVersion: 1,
      loginAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      status: 'active'
    });

    // 1. Client mistakenly sends legacy `id` and `clientAttemptId` with `att_` prefix; server must strip/omit
    const okRes = await fetch(`${baseUrl}/api/attendance/check-in`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        id: 'att_cfc85510-412d-45c1-bc41-b780de6e3c47',
        attendanceId: 'att_cfc85510-412d-45c1-bc41-b780de6e3c47',
        clientAttemptId: 'att_cfc85510-412d-45c1-bc41-b780de6e3c47',
        latitude: -6.201,
        longitude: 106.821,
        gpsAccuracy: 10,
        fileData: createValidJpegDataUri(),
        mimeType: 'image/jpeg',
        fileName: 'selfie.jpg'
      })
    });
    assert.equal(okRes.status, 201);
    const okJson = (await okRes.json()) as any;
    assert.equal(okJson.success, true);
    assert.equal('id' in capturedInserts[0], false);
    assert.match(String(okJson.attendance.id), PURE_UUID_REGEX);
    assert.equal(String(okJson.attendance.id).startsWith('att_'), false);

    // 2. When Supabase fails with raw 22P02 UUID error, HTTP response returns sanitized Indonesian error
    forceUuidDbFailure = true;
    const failRes = await fetch(`${baseUrl}/api/attendance/check-in`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        latitude: -6.201,
        longitude: 106.821,
        gpsAccuracy: 10,
        fileData: createValidJpegDataUri(),
        mimeType: 'image/jpeg',
        fileName: 'selfie.jpg'
      })
    });
    assert.equal(failRes.status, 503);
    const failJson = (await failRes.json()) as any;
    assert.equal(failJson.success, false);
    assert.doesNotMatch(String(failJson.error), /invalid input syntax|att_cfc85510|22P02/i);
    assert.match(String(failJson.error), /Kirim Ulang|Format data/i);
  } finally {
    console.warn = prevWarn;
    console.error = prevErr;
    try {
      await closeHttpServer(server);
    } finally {
      restoreDbAndSessions(db, SERVER_SESSIONS, dbSnapshot, invalidateGlobalConfigCache);
      clearPresenceThrottleCacheForTests();
      resetSupabaseBackendClientForTesting();
      restoreEnvSnapshot(envSnapshot);
    }
    assert.equal(
      computeFileSha256(OPERATIONAL_DB_FILE),
      operationalHashBefore,
      'Operational data/morajaws_database.json SHA-256 MUST remain unchanged after legacy att_ test'
    );
  }
});

test('StaffAttendanceDialog & FloatingLoadingIndicator prevent button overlap, reconcile retries cleanly, and guard HTTPS media', () => {
  const dialogPath = path.resolve(process.cwd(), 'src', 'components', 'attendance', 'StaffAttendanceDialog.tsx');
  const floatingPath = path.resolve(process.cwd(), 'src', 'components', 'common', 'FloatingLoadingIndicator.tsx');
  const dialogSrc = fs.readFileSync(dialogPath, 'utf8');
  const floatingSrc = fs.readFileSync(floatingPath, 'utf8');

  // 1. Retry ("Kirim Ulang") reconciles today's attendance first and preserves pure UUIDs (never att_)
  const retryIdx = dialogSrc.indexOf('const handleRetrySubmission');
  assert.ok(retryIdx !== -1, 'handleRetrySubmission must exist');
  const retryBlock = dialogSrc.slice(retryIdx, retryIdx + 1200);
  assert.ok(retryBlock.includes('fetchTodayAttendance'), 'handleRetrySubmission must reconcile status before re-uploading');
  assert.ok(retryBlock.includes('generatePureUuid()'), 'handleRetrySubmission must fall back to pure UUID');
  assert.doesNotMatch(dialogSrc, /att_/i);

  // 2. Retake ("Ambil Ulang Foto") resets selfie, error, stability, and attempt ID
  const retakeIdx = dialogSrc.indexOf('const handleRetakeSelfie');
  assert.ok(retakeIdx !== -1, 'handleRetakeSelfie must exist');
  const retakeBlock = dialogSrc.slice(retakeIdx, retakeIdx + 600);
  assert.ok(retakeBlock.includes('setCapturedSelfieUrl(null)'), 'handleRetakeSelfie must clear captured selfie');
  assert.ok(retakeBlock.includes('setSubmitError(null)'), 'handleRetakeSelfie must clear submit error');
  assert.ok(retakeBlock.includes('submissionAttemptIdRef.current = null'), 'handleRetakeSelfie must clear attempt ID');
  assert.ok(retakeBlock.includes('resetFaceStabilityState()'), 'handleRetakeSelfie must reset face stability');

  // 3. Scrollable modal layout preserves bottom clearance above floating widgets and wraps buttons cleanly
  assert.match(dialogSrc, /overflow-y-auto/);
  assert.match(dialogSrc, /pb-28/);
  assert.match(dialogSrc, /data-testid="staff-attendance-dialog"/);
  assert.match(dialogSrc, /data-testid="attendance-retake-btn"/);
  assert.match(dialogSrc, /data-testid="attendance-retry-btn"/);

  // 4. FloatingLoadingIndicator yields when StaffAttendanceDialog is mounted
  assert.match(floatingSrc, /\[data-testid="staff-attendance-dialog"\]/);
  assert.match(floatingSrc, /effectiveIsVisible\s*=\s*Boolean\(isVisible\s*&&\s*!hasAttendanceDialog\)/);
});

test('Post-login splash suppresses LOGIN BERHASIL toast, eliminates duplicate Verifikasi Absensi Gagal toast, and aligns timeouts', async () => {
  const loginPath = path.resolve(process.cwd(), 'src', 'components', 'auth', 'StaffLoginPortal.tsx');
  const appPath = path.resolve(process.cwd(), 'src', 'App.tsx');
  const svcPath = path.resolve(process.cwd(), 'src', 'services', 'staffAttendanceService.ts');

  const loginSrc = fs.readFileSync(loginPath, 'utf8');
  const appSrc = fs.readFileSync(appPath, 'utf8');
  const svcSrc = fs.readFileSync(svcPath, 'utf8');

  // 1. No success toast after login, while error toasts remain intact
  assert.equal(loginSrc.includes('LOGIN BERHASIL'), false);
  assert.equal(loginSrc.includes('Selamat datang kembali,'), false);
  assert.match(loginSrc, /toast\.error\(errorMsg,\s*'Login Gagal'\)/);

  // 2. No "Memeriksa status absensi harian..." / "Portal Staf MoraJaws" overlay card in App.tsx
  assert.equal(appSrc.includes('Memeriksa status absensi harian'), false);
  assert.equal(appSrc.includes('Portal Staf MoraJaws'), false);

  // 3. Single error modal without duplicate toast.error('Verifikasi Absensi Gagal')
  assert.match(appSrc, /isAttendanceChecking/);
  assert.match(appSrc, /isAttendanceBlockingOverlay/);
  assert.equal(appSrc.includes("toast.error(errMsg, 'Verifikasi Absensi Gagal')"), false);
  assert.match(appSrc, /data-testid="attendance-verification-error-dialog"/);
  assert.match(appSrc, /useStaffPresenceHeartbeat\(\{[\s\S]*isAttendanceCleared/);

  // 4. Aligned timeouts (12s check > 10s Supabase timeout, 24s check-in < 30s Vercel ceiling) & friendly timeout message
  assert.equal(ATTENDANCE_CHECK_TIMEOUT_MS, 12_000);
  assert.equal(ATTENDANCE_CHECKIN_TIMEOUT_MS, 24_000);
  assert.ok(svcSrc.includes('ATTENDANCE_CHECK_TIMEOUT_MS = 12_000'));
  const timeoutErr = createTimeoutError(ATTENDANCE_CHECK_TIMEOUT_MS);
  const timeoutMsg = formatFriendlyAttendanceError(timeoutErr, 'fetch-today');
  assert.match(timeoutMsg, /Coba Lagi/);
  assert.doesNotMatch(timeoutMsg, /9 detik/i);
  assert.doesNotMatch(timeoutMsg, /Kirim Ulang/);
});

test('Attendance resilience across 9 failure, retry, reconciliation, concurrent click, and expired session scenarios', async () => {
  const prevFetch = globalThis.fetch;
  const prevStorage = (globalThis as any).localStorage;
  const prevWindow = (globalThis as any).window;
  const prevConsoleErr = console.error;
  console.error = () => {};

  const store = new Map<string, string>();
  const mockStorage = {
    get length() {
      return store.size;
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k: string, v: string) {
      store.set(k, String(v));
    },
    removeItem(k: string) {
      store.delete(k);
    }
  };
  (globalThis as any).localStorage = mockStorage;
  const dispatchedEvents: string[] = [];
  (globalThis as any).window = {
    localStorage: mockStorage,
    dispatchEvent: (ev: any) => {
      if (ev?.type) dispatchedEvents.push(ev.type);
      return true;
    }
  };

  const resetSession = () => {
    store.set('morajaws_logged_in', 'true');
    store.set(
      'morajaws_auth_session',
      JSON.stringify({
        userId: 'u-inst-1',
        token: 'tok_valid_1',
        refreshToken: 'rt_valid_1'
      })
    );
    dispatchedEvents.length = 0;
  };

  const sampleRecord = {
    id: crypto.randomUUID(),
    userId: 'u-inst-1',
    attendanceDate: '2026-12-08',
    checkInAt: '2026-12-08T01:00:00.000Z',
    latitude: -6.2,
    longitude: 106.8,
    gpsAccuracy: 10,
    selfiePath: 'u-inst-1/2026-12-08.jpg',
    selfieMimeType: 'image/jpeg',
    selfieSizeBytes: 1200
  };

  try {
    // Scenario 1: Normal connection succeeds immediately
    resetSession();
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount += 1;
      return new Response(
        JSON.stringify({
          success: true,
          attendanceDateWIB: '2026-12-08',
          requireAttendance: false,
          hasCheckedInToday: true,
          attendance: sampleRecord
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;
    const s1 = await fetchTodayAttendance({ retryDelayMs: 50 });
    assert.equal(s1.hasCheckedInToday, true);
    assert.equal(callCount, 1);

    // Scenario 2: Slow / flaky network recovers via bounded exponential backoff retry
    resetSession();
    let s2Calls = 0;
    globalThis.fetch = (async () => {
      s2Calls += 1;
      if (s2Calls < 3) {
        return new Response(
          JSON.stringify({ success: false, code: 'GATEWAY_TIMEOUT', error: 'Transient 503' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          attendanceDateWIB: '2026-12-08',
          requireAttendance: true,
          hasCheckedInToday: false,
          attendance: null
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;
    const s2 = await fetchTodayAttendance({ maxRetries: 2, retryDelayMs: 50 });
    assert.equal(s2.requireAttendance, true);
    assert.equal(s2Calls, 3);

    // Scenario 3: Disconnected network fails safely after bounded retries with friendly message
    resetSession();
    let s3Calls = 0;
    globalThis.fetch = (async () => {
      s3Calls += 1;
      throw new TypeError('Failed to fetch');
    }) as any;
    await assert.rejects(
      () => fetchTodayAttendance({ maxRetries: 2, retryDelayMs: 50 }),
      (err: any) => {
        assert.equal(err.isNetworkError, true);
        assert.match(err.message, /Coba Lagi/);
        return true;
      }
    );
    assert.equal(s3Calls, 3);

    // Scenario 4: Server timeout error triggers bounded retry and never exposes hardcoded "9 detik"
    resetSession();
    let s4Calls = 0;
    globalThis.fetch = (async () => {
      s4Calls += 1;
      throw createTimeoutError(ATTENDANCE_CHECK_TIMEOUT_MS);
    }) as any;
    await assert.rejects(
      () => fetchTodayAttendance({ maxRetries: 2, retryDelayMs: 50 }),
      (err: any) => {
        assert.equal(err.isTimeout, true);
        assert.match(err.message, /melebihi batas waktu.*Coba Lagi/);
        assert.doesNotMatch(err.message, /9 detik/i);
        return true;
      }
    );
    assert.equal(s4Calls, 2); // bounded at most 1 retry for full timeouts

    // Scenario 5: Database 503 / DATABASE_UNAVAILABLE surfaces cleanly without false success
    resetSession();
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          success: false,
          code: 'DATABASE_UNAVAILABLE',
          error: 'Database produksi tidak tersedia.'
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )) as any;
    await assert.rejects(
      () => fetchTodayAttendance({ maxRetries: 1, retryDelayMs: 50 }),
      (err: any) => {
        assert.equal(err.status, 503);
        assert.match(err.message, /Coba Lagi/);
        return true;
      }
    );

    // Scenario 6 (Backend single-flight concurrency): Rapid parallel POST check-ins coalesce cleanly into 1 storage/DB write
    const concIso = setupIsolatedLocalDb({ prefix: 'morajaws-staff-att-conc-' });
    clearPresenceThrottleCacheForTests();
    const localRows: any[] = [];
    const concurrentCtx = {
      isSupabaseMode: false,
      isLocalJsonModeAllowed: true,
      localAttendanceRows: localRows,
      localPresenceRows: [],
      saveLocalDb: () => {}
    };
    try {
      const [c1, c2, c3] = await Promise.all([
        submitStaffAttendanceCheckIn({
          ctx: concurrentCtx,
          user: { id: 'u-conc-1', role: 'installer', name: 'Conc', username: 'conc' },
          latitude: -6.2,
          longitude: 106.8,
          gpsAccuracy: 10,
          fileData: createValidJpegDataUri(),
          mimeType: 'image/jpeg',
          fileName: 'selfie.jpg'
        }),
        submitStaffAttendanceCheckIn({
          ctx: concurrentCtx,
          user: { id: 'u-conc-1', role: 'installer', name: 'Conc', username: 'conc' },
          latitude: -6.2,
          longitude: 106.8,
          gpsAccuracy: 10,
          fileData: createValidJpegDataUri(),
          mimeType: 'image/jpeg',
          fileName: 'selfie.jpg'
        }),
        submitStaffAttendanceCheckIn({
          ctx: concurrentCtx,
          user: { id: 'u-conc-1', role: 'installer', name: 'Conc', username: 'conc' },
          latitude: -6.2,
          longitude: 106.8,
          gpsAccuracy: 10,
          fileData: createValidJpegDataUri(),
          mimeType: 'image/jpeg',
          fileName: 'selfie.jpg'
        })
      ]);
      assert.equal(localRows.length, 1, 'Concurrent clicks must create at most 1 attendance row');
      assert.equal(c1.success && c2.success && c3.success, true);
      assert.equal(c2.alreadyCheckedIn || c3.alreadyCheckedIn, true);
      const createdPath = path.resolve(concIso.tempDir, 'uploads', ATTENDANCE_STORAGE_BUCKET, localRows[0].selfiePath);
      if (fs.existsSync(createdPath)) fs.unlinkSync(createdPath);
    } finally {
      await concIso.cleanup({
        afterRestore: () => clearPresenceThrottleCacheForTests(),
        label: 'staffAttendanceAndMonitoring Scenario 6 concurrency'
      });
    }

    // Scenario 7: Server commits check-in, response drops/times out -> frontend reconciles via /api/attendance/today & succeeds without duplicate
    resetSession();
    const phases: string[] = [];
    globalThis.fetch = (async (url: string) => {
      if (String(url).includes('/api/attendance/check-in')) {
        throw createTimeoutError(ATTENDANCE_CHECKIN_TIMEOUT_MS);
      }
      if (String(url).includes('/api/attendance/today')) {
        return new Response(
          JSON.stringify({
            success: true,
            attendanceDateWIB: '2026-12-08',
            requireAttendance: false,
            hasCheckedInToday: true,
            attendance: sampleRecord
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL ${url}`);
    }) as any;
    const s7 = await submitAttendanceCheckIn({
      latitude: -6.2,
      longitude: 106.8,
      gpsAccuracy: 12,
      selfieDataUrl: createValidJpegDataUri(),
      onPhaseChange: p => phases.push(p)
    });
    assert.equal(s7.success, true);
    assert.equal(s7.alreadyCheckedIn, true);
    assert.equal(s7.attendance.id, sampleRecord.id);
    assert.deepEqual(phases, ['submitting', 'reconciling']);

    // Scenario 8: "Coba Lagi" after initial timeout recovers cleanly when server responds
    resetSession();
    let s8Phase = 'fail';
    globalThis.fetch = (async () => {
      if (s8Phase === 'fail') {
        throw createTimeoutError(ATTENDANCE_CHECK_TIMEOUT_MS);
      }
      return new Response(
        JSON.stringify({
          success: true,
          attendanceDateWIB: '2026-12-08',
          requireAttendance: false,
          hasCheckedInToday: true,
          attendance: sampleRecord
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;
    await assert.rejects(() => fetchTodayAttendance({ maxRetries: 0, retryDelayMs: 50 }));
    s8Phase = 'ok';
    const s8 = await fetchTodayAttendance({ maxRetries: 0, retryDelayMs: 50 });
    assert.equal(s8.hasCheckedInToday, true);

    // Scenario 9: Expired session (401 TOKEN_EXPIRED + failed refresh) NEVER retries /api/attendance/today and marks isAuthError
    resetSession();
    let s9AttendanceCalls = 0;
    let s9RefreshCalls = 0;
    globalThis.fetch = (async (url: string) => {
      if (String(url).includes('/api/attendance/today')) {
        s9AttendanceCalls += 1;
        return new Response(
          JSON.stringify({ success: false, code: 'TOKEN_EXPIRED', error: 'Sesi login telah kedaluwarsa.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(url).includes('/api/auth/refresh')) {
        s9RefreshCalls += 1;
        return new Response(
          JSON.stringify({ success: false, code: 'TOKEN_EXPIRED', error: 'Refresh token kedaluwarsa.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL ${url}`);
    }) as any;
    await assert.rejects(
      () => fetchTodayAttendance({ maxRetries: 2, retryDelayMs: 50 }),
      (err: any) => {
        assert.equal(err.isAuthError, true);
        assert.equal(err.status, 401);
        assert.match(err.message, /kedaluwarsa/i);
        return true;
      }
    );
    assert.equal(s9AttendanceCalls, 1, '401 must never loop through fetchTodayAttendance retries');
    assert.equal(s9RefreshCalls, 1, 'authenticatedFetch refreshes at most once');
    assert.ok(dispatchedEvents.includes('morajaws:session-expired'));
  } finally {
    console.error = prevConsoleErr;
    globalThis.fetch = prevFetch;
    (globalThis as any).localStorage = prevStorage;
    (globalThis as any).window = prevWindow;
  }
});

test('StaffAttendanceDialog displays reverse-geocoded address below GPS coords without blocking check-in or altering payload', () => {
  const dialogPath = path.resolve(process.cwd(), 'src', 'components', 'attendance', 'StaffAttendanceDialog.tsx');
  const dialogSrc = fs.readFileSync(dialogPath, 'utf8');

  // 1. Address state is strictly separate from CapturedGpsState
  const capturedGpsBlock = dialogSrc.match(/interface CapturedGpsState \{[\s\S]*?\}/);
  assert.ok(capturedGpsBlock, 'CapturedGpsState must exist');
  assert.equal(capturedGpsBlock[0].includes('address'), false, 'CapturedGpsState must remain unchanged');
  assert.match(dialogSrc, /interface ResolvedGpsAddressState \{/);
  assert.match(dialogSrc, /useState<ResolvedGpsAddressState>/);

  // 2. Uses shared client reverse geocode helper keyed at 5 decimals for both device GPS & Installer snapshot
  assert.match(dialogSrc, /installerGpsTracker\.getSnapshot\(\)/);
  assert.match(dialogSrc, /sourceLabel:\s*'GPS Terverifikasi \(Sesi Installer\)'/);
  assert.match(dialogSrc, /sourceLabel:\s*'GPS Perangkat \(Check-in 1x\)'/);
  assert.match(dialogSrc, /buildClientAddressCacheKey\(Number\(gpsState\.latitude\),\s*Number\(gpsState\.longitude\)\)/);
  assert.match(dialogSrc, /resolveAddressFromCoordinates\(targetLat,\s*targetLng,\s*\{\s*signal:\s*controller\.signal\s*\}\)/);
  assert.equal(dialogSrc.includes('nominatim.openstreetmap.org'), false, 'Frontend must never call Nominatim directly');

  // 3. Stale request protection, reset on GPS retry, and unmount abort cleanup
  assert.match(dialogSrc, /addressRequestSeqRef\.current\s*\+=\s*1/);
  assert.match(dialogSrc, /reqSeq\s*!==\s*addressRequestSeqRef\.current/);
  assert.match(dialogSrc, /controller\.abort\(\)/);
  assert.match(dialogSrc, /resetGpsAddressLookup\(\)/);

  // 4. Address renders directly below coordinates inside the same GPS card, wraps long text, supports Light/Dark mode
  const gpsCardIdx = dialogSrc.indexOf('data-testid="attendance-gps-card"');
  const coordsIdx = dialogSrc.indexOf('data-testid="attendance-gps-coords"');
  const addressIdx = dialogSrc.indexOf('data-testid="attendance-gps-address"');
  const errorBranchIdx = dialogSrc.indexOf("gpsState.status === 'error'", addressIdx);
  assert.ok(gpsCardIdx !== -1 && coordsIdx > gpsCardIdx && addressIdx > coordsIdx && errorBranchIdx > addressIdx);

  const addressElementSlice = dialogSrc.slice(addressIdx, errorBranchIdx);
  assert.match(addressElementSlice, /break-words/);
  assert.match(addressElementSlice, /whitespace-normal/);
  assert.equal(addressElementSlice.includes('truncate'), false, 'Address row must wrap instead of truncating');
  assert.match(addressElementSlice, /text-emerald-800/);
  assert.match(addressElementSlice, /dark:text-emerald-100/);
  assert.ok(addressElementSlice.includes("'Mencari alamat...'"));
  assert.ok(addressElementSlice.includes('`Alamat: ${gpsAddressState.address}`'));
  assert.ok(addressElementSlice.includes("'Alamat tidak tersedia'"));
  assert.ok(addressElementSlice.includes('gpsAddressState.coordKey !== gpsAddressCoordKey'));

  // 5. Check-in submission neither waits for nor sends reverse-geocoded address
  const submitCallMatch = dialogSrc.match(/submitAttendanceCheckIn\(\{[\s\S]*?\}\);/);
  assert.ok(submitCallMatch, 'submitAttendanceCheckIn call must exist');
  assert.equal(submitCallMatch[0].includes('address'), false, 'Check-in payload must not include address');
  const autoSubmitMatch = dialogSrc.match(/if\s*\(\s*capturedSelfieUrl\s*&&\s*gpsState\.status === 'ready'[\s\S]*?\)/);
  assert.ok(autoSubmitMatch, 'Auto check-in guard must exist');
  assert.equal(autoSubmitMatch[0].includes('gpsAddressState'), false, 'Auto check-in must never wait for address lookup');

  // 6. Legacy att_ prefix guard remains clean
  assert.doesNotMatch(dialogSrc, /att_/i);
});
