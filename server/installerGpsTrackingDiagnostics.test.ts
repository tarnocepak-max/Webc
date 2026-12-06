import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createExpressApp, SERVER_SESSIONS } from '../server.ts';
import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  createInstallerTrackingSessionDetailed,
  ensureInstallerTrackingSession,
  recordInstallerLocationUpdate,
  getScopedInstallerLiveLocations
} from './installerGpsTrackingService.ts';
import {
  normalizeInstallerGpsFailureReason,
  isInstallerGpsGateFailureCode,
  buildInstallerGpsFailure
} from '../src/services/installerGpsTrackingService.ts';

function createTrackingSupabaseMock(options?: {
  sessionInsertError?: { code?: string; message: string; details?: string; hint?: string } | null;
  sessionSelectError?: { code?: string; message: string; details?: string; hint?: string } | null;
  rpcError?: { code?: string; message: string; details?: string; hint?: string } | null;
  fallbackLocationError?: { code?: string; message: string; details?: string; hint?: string } | null;
}) {
  const installerUser = {
    id: 'inst-gps-01',
    name: 'Andi Wijaya GPS',
    username: 'andi_gps',
    email: 'andi_gps@morajaws.local',
    role: 'installer',
    phone: '081234567001',
    contractor: 'Mitra BDG-01',
    contractor_id: 'c-bdg-01',
    area: 'Bandung',
    active: true,
    is_deleted: false,
    created_at: '2026-01-01T00:00:00Z'
  };

  const dispatchUser = {
    id: 'disp-gps-01',
    name: 'Dispatch Ops',
    username: 'dispatch_ops',
    email: 'dispatch_ops@morajaws.local',
    role: 'dispatch',
    active: true,
    is_deleted: false,
    created_at: '2026-01-01T00:00:00Z'
  };

  const installerSessions: any[] = [];
  const installerCurrentLocations: any[] = [];
  const installerLocationHistory: any[] = [];
  const auditLogs: any[] = [];

  function makeQuery(rowsProvider: () => any[], forcedError?: any) {
    const filters: Array<(row: any) => boolean> = [];
    let isSingle = false;
    let isMaybeSingle = false;
    let limitCount: number | null = null;

    const execute = async () => {
      if (forcedError) {
        return { data: null, error: forcedError };
      }
      let data = rowsProvider().filter(r => filters.every(fn => fn(r)));
      if (limitCount !== null) {
        data = data.slice(0, limitCount);
      }
      if (isSingle) {
        return data.length > 0
          ? { data: { ...data[0] }, error: null }
          : { data: null, error: { message: 'Not found', code: 'PGRST116' } };
      }
      if (isMaybeSingle) {
        return { data: data.length > 0 ? { ...data[0] } : null, error: null };
      }
      return { data: data.map(r => ({ ...r })), error: null, count: data.length };
    };

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: any) => {
        filters.push(r => r && r[col] === val);
        return builder;
      },
      neq: (col: string, val: any) => {
        filters.push(r => r && r[col] !== val);
        return builder;
      },
      ilike: (col: string, val: any) => {
        const needle = String(val || '').toLowerCase();
        filters.push(r => r && String(r[col] || '').toLowerCase() === needle);
        return builder;
      },
      in: (col: string, vals: any[]) => {
        filters.push(r => r && (vals || []).includes(r[col]));
        return builder;
      },
      or: (expr: string) => {
        const parts = String(expr || '').split(',').map(p => p.trim());
        filters.push(r =>
          parts.some(p => {
            const m = p.match(/^([a-zA-Z0-9_]+)\.eq\.(.+)$/);
            if (!m) return true;
            return String(r?.[m[1]] || '') === m[2];
          })
        );
        return builder;
      },
      is: (col: string, val: any) => {
        filters.push(r => (val === null ? r?.[col] == null : r?.[col] === val));
        return builder;
      },
      not: () => builder,
      filter: () => builder,
      contains: () => builder,
      order: () => builder,
      limit: (n: number) => {
        limitCount = n;
        return builder;
      },
      range: () => builder,
      gt: () => builder,
      gte: () => builder,
      lt: () => builder,
      lte: () => builder,
      single: async () => {
        isSingle = true;
        return execute();
      },
      maybeSingle: async () => {
        isMaybeSingle = true;
        return execute();
      },
      then: (resolve: (v: any) => any, reject?: (e: any) => any) => execute().then(resolve, reject)
    };
    return builder;
  }

  function makeUpdateChain(rowsProvider: () => any[], updates: any, forcedError?: any) {
    const filters: Array<(row: any) => boolean> = [];
    const apply = async () => {
      if (forcedError) {
        return { data: null, error: forcedError };
      }
      const matched = rowsProvider().filter(r => filters.every(fn => fn(r)));
      matched.forEach(r => Object.assign(r, updates));
      return { data: matched.map(r => ({ ...r })), error: null };
    };
    const chain: any = {
      eq: (col: string, val: any) => {
        filters.push(r => r && r[col] === val);
        return chain;
      },
      select: () => ({
        then: (resolve: (v: any) => any, reject?: (e: any) => any) => apply().then(resolve, reject)
      }),
      then: (resolve: (v: any) => any, reject?: (e: any) => any) => apply().then(resolve, reject)
    };
    return chain;
  }

  const client: any = {
    from: (table: string) => {
      if (table === 'users') {
        return {
          select: () => makeQuery(() => [installerUser, dispatchUser])
        };
      }
      if (table === 'app_settings') {
        return {
          select: () => makeQuery(() => [])
        };
      }
      if (table === 'installer_sessions') {
        return {
          select: () => makeQuery(() => installerSessions, options?.sessionSelectError || null),
          insert: async (rows: any[]) => {
            if (options?.sessionInsertError) {
              return { data: null, error: options.sessionInsertError };
            }
            for (const row of rows) {
              if (installerSessions.some(s => s.session_id === row.session_id)) {
                return {
                  data: null,
                  error: {
                    code: '23505',
                    message: 'duplicate key value violates unique constraint "installer_sessions_session_id_key"'
                  }
                };
              }
              installerSessions.push({ ...row });
            }
            return { data: rows, error: null };
          },
          update: (updates: any) => makeUpdateChain(() => installerSessions, updates)
        };
      }
      if (table === 'installer_current_locations') {
        return {
          select: () => makeQuery(() => installerCurrentLocations),
          upsert: async (rows: any[]) => {
            if (options?.fallbackLocationError) {
              return { data: null, error: options.fallbackLocationError };
            }
            for (const row of rows) {
              const idx = installerCurrentLocations.findIndex(
                c => c.installer_id === row.installer_id
              );
              if (idx >= 0) {
                installerCurrentLocations[idx] = { ...installerCurrentLocations[idx], ...row };
              } else {
                installerCurrentLocations.push({ ...row });
              }
            }
            return { data: rows, error: null };
          },
          update: (updates: any) => makeUpdateChain(() => installerCurrentLocations, updates)
        };
      }
      if (table === 'installer_location_history') {
        return {
          select: () => makeQuery(() => installerLocationHistory),
          insert: async (rows: any[]) => {
            installerLocationHistory.push(...rows.map(r => ({ ...r })));
            return { data: rows, error: null };
          }
        };
      }
      if (table === 'audit_logs') {
        return {
          insert: async (rows: any[]) => {
            auditLogs.push(...rows);
            return { data: rows, error: null };
          }
        };
      }
      return {
        select: () => makeQuery(() => []),
        insert: async () => ({ data: [], error: null }),
        update: () => makeUpdateChain(() => [], {})
      };
    },
    rpc: async (fnName: string, args: any) => {
      if (fnName === 'upsert_installer_live_location') {
        if (options?.rpcError) {
          return { data: null, error: options.rpcError };
        }
        const sess = installerSessions.find(s => s.session_id === args.p_session_id);
        if (!sess) {
          return { data: null, error: { code: 'P0002', message: 'SESSION_NOT_FOUND' } };
        }
        if (sess.installer_id !== args.p_installer_id) {
          return { data: null, error: { code: '42501', message: 'SESSION_OWNER_MISMATCH' } };
        }
        if (sess.session_status !== 'active') {
          return {
            data: null,
            error: { code: 'P0001', message: `SESSION_INACTIVE_${String(sess.session_status).toUpperCase()}` }
          };
        }
        const nowIso = new Date().toISOString();
        const recordedAt = args.p_recorded_at || nowIso;
        sess.last_heartbeat_at = nowIso;
        sess.last_location_at = recordedAt;
        sess.online_status = 'Online';
        sess.location_status = 'Location Fresh';
        sess.updated_at = nowIso;

        const existingIdx = installerCurrentLocations.findIndex(
          c => c.installer_id === args.p_installer_id
        );
        const locRow = {
          id: `icl_${args.p_installer_id}`,
          installer_id: args.p_installer_id,
          session_id: args.p_session_id,
          latitude: args.p_latitude,
          longitude: args.p_longitude,
          accuracy: args.p_accuracy,
          speed: args.p_speed,
          heading: args.p_heading,
          recorded_at: recordedAt,
          location_status: 'Location Fresh',
          is_active: true,
          updated_at: nowIso
        };
        if (existingIdx >= 0) {
          installerCurrentLocations[existingIdx] = locRow;
        } else {
          installerCurrentLocations.push(locRow);
        }

        if (args.p_record_history !== false) {
          installerLocationHistory.push({
            id: `ilh_${installerLocationHistory.length + 1}`,
            installer_id: args.p_installer_id,
            session_id: args.p_session_id,
            latitude: args.p_latitude,
            longitude: args.p_longitude,
            accuracy: args.p_accuracy,
            speed: args.p_speed,
            heading: args.p_heading,
            recorded_at: recordedAt,
            created_at: nowIso
          });
        }
        return { data: null, error: null };
      }
      if (fnName === 'cleanup_expired_installer_location_history') {
        return { data: 0, error: null };
      }
      return { data: null, error: null };
    }
  };

  return {
    client,
    installerUser,
    dispatchUser,
    state: {
      installerSessions,
      installerCurrentLocations,
      installerLocationHistory
    }
  };
}

test('creates installer tracking session idempotently, upserts GPS coords, and syncs Monitoring Maps', async () => {
  const mock = createTrackingSupabaseMock();
  setSupabaseBackendClientForTesting(mock.client);
  try {
    const sessId = 'sess_gps_happy_01';
    const created1 = await createInstallerTrackingSessionDetailed({
      installer: {
        id: mock.installerUser.id,
        name: mock.installerUser.name,
        username: mock.installerUser.username,
        contractor: mock.installerUser.contractor,
        contractorId: mock.installerUser.contractor_id,
        area: mock.installerUser.area
      },
      sessionId: sessId,
      userAgent: 'TestBrowser/1.0'
    });
    assert.equal(created1.success, true);
    assert.equal(created1.session?.sessionId, sessId);
    assert.equal(mock.state.installerSessions.length, 1);

    // Retry / duplicate creation with same sessionId must reuse existing row cleanly without duplicates
    const created2 = await createInstallerTrackingSessionDetailed({
      installer: {
        id: mock.installerUser.id,
        name: mock.installerUser.name,
        username: mock.installerUser.username
      },
      sessionId: sessId
    });
    assert.equal(created2.success, true);
    assert.equal(created2.session?.sessionId, sessId);
    assert.equal(mock.state.installerSessions.length, 1);

    // Coordinate upsert via recordInstallerLocationUpdate
    const locRes = await recordInstallerLocationUpdate({
      installer: {
        id: mock.installerUser.id,
        role: 'installer',
        name: mock.installerUser.name,
        username: mock.installerUser.username,
        contractor: mock.installerUser.contractor,
        contractorId: mock.installerUser.contractor_id,
        area: mock.installerUser.area
      },
      requireFreshVerification: true,
      point: {
        sessionId: sessId,
        latitude: -6.917464,
        longitude: 107.619123,
        accuracy: 12,
        timestamp: new Date().toISOString()
      }
    });
    assert.equal(locRes.success, true);
    assert.equal(locRes.view?.locationStatus, 'Location Fresh');
    assert.equal(locRes.view?.onlineStatus, 'Online');
    assert.equal(locRes.view?.latitude, -6.917464);
    assert.equal(locRes.view?.longitude, 107.619123);

    // Visible on Monitoring Maps scoped endpoint
    const liveView = await getScopedInstallerLiveLocations({
      id: mock.dispatchUser.id,
      role: 'dispatch'
    });
    assert.equal(liveView.success, true);
    const matched = liveView.installers.find(i => i.installerId === mock.installerUser.id);
    assert.ok(matched);
    assert.equal(matched.locationStatus, 'Location Fresh');
    assert.equal(matched.isActiveLocation, true);
    assert.equal(matched.latitude, -6.917464);
    assert.equal(matched.longitude, 107.619123);
  } finally {
    resetSupabaseBackendClientForTesting();
  }
});

test('preserves exact PostgreSQL/RLS/Schema diagnostic codes without swallowing errors', async () => {
  // 1. RLS error (42501) -> RLS_PERMISSION_DENIED
  {
    const mock = createTrackingSupabaseMock({
      sessionInsertError: {
        code: '42501',
        message: 'new row violates row-level security policy for table "installer_sessions"',
        details: 'Failing row contains (inst_sess_1, inst-gps-01)',
        hint: 'Ensure service_role bypasses RLS or policy allows insert'
      }
    });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const res = await createInstallerTrackingSessionDetailed({
        installer: { id: mock.installerUser.id, name: mock.installerUser.name, username: mock.installerUser.username },
        sessionId: 'sess_rls_fail_01'
      });
      assert.equal(res.success, false);
      assert.equal(res.code, 'RLS_PERMISSION_DENIED');
      assert.equal(res.failedOperation, 'INSERT_INSTALLER_SESSION');
      assert.equal(res.pgError?.code, '42501');
      assert.match(res.pgError?.message || '', /row-level security/i);
      assert.match(res.pgError?.hint || '', /service_role/i);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  }

  // 2. Missing table / unmigrated schema (PGRST205 / 42P01) -> SCHEMA_NOT_INITIALIZED
  {
    const mock = createTrackingSupabaseMock({
      sessionSelectError: {
        code: 'PGRST205',
        message: "Could not find the table 'public.installer_sessions' in the schema cache",
        hint: 'Run migration 015_installer_live_gps_tracking.sql'
      }
    });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const res = await ensureInstallerTrackingSession({
        installer: { id: mock.installerUser.id, name: mock.installerUser.name, username: mock.installerUser.username },
        sessionId: 'sess_schema_missing_01'
      });
      assert.equal(res.success, false);
      assert.equal(res.code, 'SCHEMA_NOT_INITIALIZED');
      assert.equal(res.pgError?.code, 'PGRST205');
      assert.equal(res.failedOperation, 'LOOKUP_INSTALLER_SESSION');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  }

  // 3. Other insert error (e.g. NOT NULL / constraint 23502) -> TRACKING_SESSION_INSERT_FAILED
  {
    const mock = createTrackingSupabaseMock({
      sessionInsertError: {
        code: '23502',
        message: 'null value in column "installer_id" violates not-null constraint',
        details: 'Column installer_id cannot be null'
      }
    });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const res = await createInstallerTrackingSessionDetailed({
        installer: { id: mock.installerUser.id, name: mock.installerUser.name, username: mock.installerUser.username },
        sessionId: 'sess_insert_fail_01'
      });
      assert.equal(res.success, false);
      assert.equal(res.code, 'TRACKING_SESSION_INSERT_FAILED');
      assert.equal(res.pgError?.code, '23502');
      assert.match(res.pgError?.details || '', /installer_id/i);
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  }

  // 4. Invalid coordinates (0, 0) -> GPS_COORDINATE_INVALID
  {
    const mock = createTrackingSupabaseMock();
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const res = await recordInstallerLocationUpdate({
        installer: { id: mock.installerUser.id, role: 'installer' },
        point: { sessionId: 'sess_any', latitude: 0, longitude: 0 }
      });
      assert.equal(res.success, false);
      assert.equal(res.code, 'GPS_COORDINATE_INVALID');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  }

  // 5. Location upsert + fallback failure -> MONITORING_SYNC_FAILED with diagnostic
  {
    const mock = createTrackingSupabaseMock({
      rpcError: { code: '42883', message: 'function upsert_installer_live_location does not exist' },
      fallbackLocationError: { code: 'XX000', message: 'internal connection reset on location upsert' }
    });
    setSupabaseBackendClientForTesting(mock.client);
    try {
      const sessId = 'sess_loc_fail_01';
      await createInstallerTrackingSessionDetailed({
        installer: { id: mock.installerUser.id, name: mock.installerUser.name, username: mock.installerUser.username },
        sessionId: sessId
      });
      const res = await recordInstallerLocationUpdate({
        installer: { id: mock.installerUser.id, role: 'installer' },
        point: { sessionId: sessId, latitude: -6.2, longitude: 106.8, accuracy: 15 }
      });
      assert.equal(res.success, false);
      assert.equal(res.code, 'MONITORING_SYNC_FAILED');
      assert.equal(res.failedOperation, 'UPSERT_INSTALLER_LIVE_LOCATION');
      assert.equal(res.pgError?.code, 'XX000');
    } finally {
      resetSupabaseBackendClientForTesting();
    }
  }
});

test('HTTP endpoints /api/installer-tracking/session/ensure, /location, and /live return structured diagnostics and Monitoring Maps sync', async () => {
  const mock = createTrackingSupabaseMock();
  setSupabaseBackendClientForTesting(mock.client);

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const instToken = 'tok_inst_gps_test';
  const dispToken = 'tok_disp_gps_test';
  const sessId = 'sess_http_gps_01';
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 600_000).toISOString();

  SERVER_SESSIONS.push(
    {
      sessionId: sessId,
      token: instToken,
      userId: mock.installerUser.id,
      username: mock.installerUser.username,
      name: mock.installerUser.name,
      role: 'installer',
      contractor: mock.installerUser.contractor,
      contractorId: mock.installerUser.contractor_id,
      area: mock.installerUser.area,
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'GpsDiagnosticsTest',
      deviceType: 'mobile'
    } as any,
    {
      sessionId: 'sess_disp_01',
      token: dispToken,
      userId: mock.dispatchUser.id,
      username: mock.dispatchUser.username,
      name: mock.dispatchUser.name,
      role: 'dispatch',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'GpsDiagnosticsTest',
      deviceType: 'desktop'
    } as any
  );

  try {
    const ensureRes = await fetch(`${baseUrl}/api/installer-tracking/session/ensure`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${instToken}`
      },
      body: JSON.stringify({ sessionId: sessId })
    });
    const ensureJson = await ensureRes.json();
    assert.equal(ensureRes.status, 200);
    assert.equal(ensureJson.success, true);
    assert.equal(ensureJson.sessionId, sessId);

    const locRes = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${instToken}`
      },
      body: JSON.stringify({
        sessionId: sessId,
        latitude: -6.905977,
        longitude: 107.613144,
        accuracy: 10,
        timestamp: new Date().toISOString()
      })
    });
    const locJson = await locRes.json();
    assert.equal(locRes.status, 200);
    assert.equal(locJson.success, true);
    assert.equal(locJson.location.locationStatus, 'Location Fresh');

    const liveRes = await fetch(`${baseUrl}/api/installer-tracking/live`, {
      headers: { Authorization: `Bearer ${dispToken}` }
    });
    const liveJson = await liveRes.json();
    assert.equal(liveRes.status, 200);
    assert.equal(liveJson.success, true);
    const entry = liveJson.installers.find((i: any) => i.installerId === mock.installerUser.id);
    assert.ok(entry);
    assert.equal(entry.locationStatus, 'Location Fresh');
    assert.equal(entry.latitude, -6.905977);
  } finally {
    for (const tok of [instToken, dispToken]) {
      const idx = SERVER_SESSIONS.findIndex(s => s.token === tok);
      if (idx >= 0) SERVER_SESSIONS.splice(idx, 1);
    }
    await new Promise<void>(resolve => server.close(() => resolve()));
    resetSupabaseBackendClientForTesting();
  }
});

test('frontend GPS error classification separates hardware permission/timeout from DB/RLS/Sync errors', () => {
  const codes = [
    'GPS_PERMISSION_DENIED',
    'GPS_POSITION_UNAVAILABLE',
    'GPS_TIMEOUT',
    'GPS_COORDINATE_INVALID',
    'TRACKING_SESSION_INSERT_FAILED',
    'TRACKING_SESSION_INIT_FAILED',
    'RLS_PERMISSION_DENIED',
    'SCHEMA_NOT_INITIALIZED',
    'MONITORING_SYNC_FAILED'
  ] as const;

  for (const code of codes) {
    assert.equal(isInstallerGpsGateFailureCode(code), true);
    assert.equal(normalizeInstallerGpsFailureReason(code), code);
    const built = buildInstallerGpsFailure(code);
    assert.equal(built.ok, false);
    assert.equal(built.reason, code);
    assert.ok(built.errorMessage && built.errorMessage.length > 10);
    assert.ok(built.actionHint && built.actionHint.length > 10);
  }

  assert.equal(normalizeInstallerGpsFailureReason('PERMISSION_DENIED'), 'GPS_PERMISSION_DENIED');
  assert.equal(normalizeInstallerGpsFailureReason('GPS_UNAVAILABLE'), 'GPS_POSITION_UNAVAILABLE');
  assert.equal(normalizeInstallerGpsFailureReason('SYNC_FAILED'), 'MONITORING_SYNC_FAILED');
});
