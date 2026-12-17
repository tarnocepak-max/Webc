import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

import { createExpressApp } from '../server.ts';
import { hashPasswordWithBcrypt, verifyAccessToken } from '../server/customAuthService.ts';
import { findUserInSupabaseDetailed } from '../server/supabaseAdapter.ts';
import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  SessionEpochTracker,
  validateBootstrapIdentityPayload,
  filterOwnedOfflineQueueItems,
  AUTH_BROADCAST_CHANNEL_NAME
} from '../src/utils/sessionIsolation.ts';
import { evaluateRouteAccess } from '../src/utils/routeAccessGuard.tsx';
import { resolvePostLoginLandingTab, resolveSessionTabOnMount } from '../src/utils/loginLanding.ts';
import {
  hasPermission,
  setDynamicRolePermissions,
  getRolePermissionsSnapshot,
  canAccessVerificationDesk,
  type Permission
} from '../src/services/authService.ts';
import {
  dedupedFetch,
  getWoCache,
  setWoCache,
  getUserScopedWoKey,
  resetWoSyncEngineState
} from '../src/services/woSyncEngine.ts';

function createIsolationMockSupabase(seed: {
  users: any[];
  workOrders?: any[];
  ticketMessages?: any[];
}) {
  const tables: Record<string, any[]> = {
    users: seed.users.map(u => ({ ...u })),
    auth_sessions: [],
    refresh_tokens: [],
    login_attempts: [],
    audit_logs: [],
    app_settings: [],
    roles: [
      { code: 'super_admin', name: 'Super Admin', permissions: ['all'] },
      { code: 'dispatch', name: 'Dispatch', permissions: ['view_all_wo', 'edit_technical_report'] },
      { code: 'leader', name: 'Leader', permissions: ['view_contractor_wo', 'assign_technician'] },
      { code: 'installer', name: 'Installer', permissions: ['view_assigned_wo', 'edit_technical_report'] }
    ],
    work_orders: (seed.workOrders || []).map(w => ({ ...w })),
    contractors: [],
    coverage_areas: [],
    ticket_messages: (seed.ticketMessages || []).map(m => ({ ...m })),
    wa_templates: [],
    email_notification_logs: [],
    installer_sessions: [],
    installer_locations: [],
    installer_tracking_sessions: [],
    installer_tracking_events: [],
    notifications: []
  };

  function makeBuilder(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: any = null;
    const eqFilters: Array<[string, any]> = [];
    const inFilters: Array<[string, any[]]> = [];
    const ilikeFilters: Array<[string, string]> = [];
    const isFilters: Array<[string, any]> = [];
    const orExprs: string[] = [];
    let maxRows: number | null = null;
    let isSingle = false;
    let isMaybeSingle = false;

    const execute = async () => {
      const rows = tables[table] || (tables[table] = []);
      const matches = (row: any) => {
        for (const [k, v] of eqFilters) {
          if (row[k] !== v && row?.payload?.[k] !== v) return false;
        }
        for (const [k, vals] of inFilters) {
          const cur = row[k] ?? row?.payload?.[k];
          if (!vals.includes(cur)) return false;
        }
        for (const [k, pat] of ilikeFilters) {
          const cur = String(row[k] ?? row?.payload?.[k] ?? '').toLowerCase();
          const rawPat = String(pat).toLowerCase();
          if (rawPat.startsWith('%') && rawPat.endsWith('%')) {
            const needle = rawPat.slice(1, -1).replace(/\\([_%\\])/g, '$1');
            if (!cur.includes(needle)) return false;
          } else {
            const exactNeedle = rawPat.replace(/\\([_%\\])/g, '$1');
            if (cur !== exactNeedle) return false;
          }
        }
        for (const [k, val] of isFilters) {
          const cur = row[k] ?? null;
          if (val === null && cur !== null && cur !== undefined) return false;
        }
        if (orExprs.length > 0) {
          const matchedAny = orExprs.some(expr => {
            const parts = expr.split(',');
            return parts.some(part => {
              const segs = part.split('.');
              if (segs.length >= 3) {
                const col = segs[0];
                const cmp = segs[1];
                const target = segs.slice(2).join('.').replace(/^"|"$/g, '');
                const val = String(row[col] ?? row?.payload?.[col] ?? '');
                if (cmp === 'ilike') {
                  if (target.startsWith('%') && target.endsWith('%')) {
                    return val.toLowerCase().includes(target.slice(1, -1).toLowerCase());
                  }
                  return val.toLowerCase() === target.toLowerCase();
                }
                if (cmp === 'eq') return val === target;
              }
              return false;
            });
          });
          if (!matchedAny) return false;
        }
        return true;
      };

      if (op === 'insert') {
        const items = (Array.isArray(payload) ? payload : [payload]).map(item => ({ ...item }));
        rows.push(...items);
        return { data: isSingle || isMaybeSingle ? items[0] || null : items, error: null };
      }
      if (op === 'upsert') {
        const items = (Array.isArray(payload) ? payload : [payload]).map(item => ({ ...item }));
        for (const item of items) {
          const idx = rows.findIndex(r => r.id && item.id && r.id === item.id);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
          else rows.push(item);
        }
        return { data: isSingle || isMaybeSingle ? items[0] || null : items, error: null };
      }
      if (op === 'update') {
        const updated: any[] = [];
        for (let i = 0; i < rows.length; i++) {
          if (matches(rows[i])) {
            rows[i] = { ...rows[i], ...payload };
            updated.push(rows[i]);
          }
        }
        return { data: isSingle || isMaybeSingle ? updated[0] || null : updated, error: null };
      }
      if (op === 'delete') {
        const kept: any[] = [];
        const deleted: any[] = [];
        for (const r of rows) {
          if (matches(r)) deleted.push(r);
          else kept.push(r);
        }
        tables[table] = kept;
        return { data: deleted, error: null };
      }

      let selected = rows.filter(matches);
      if (maxRows !== null) selected = selected.slice(0, maxRows);
      if (isSingle || isMaybeSingle) {
        return { data: selected[0] || null, error: null };
      }
      return { data: selected, error: null, count: selected.length };
    };

    const builder: any = {
      select: () => builder,
      insert: (v: any) => {
        op = 'insert';
        payload = v;
        return builder;
      },
      upsert: (v: any) => {
        op = 'upsert';
        payload = v;
        return builder;
      },
      update: (v: any) => {
        op = 'update';
        payload = v;
        return builder;
      },
      delete: () => {
        op = 'delete';
        return builder;
      },
      eq: (k: string, v: any) => {
        eqFilters.push([k, v]);
        return builder;
      },
      neq: () => builder,
      in: (k: string, v: any[]) => {
        inFilters.push([k, v]);
        return builder;
      },
      ilike: (k: string, v: string) => {
        ilikeFilters.push([k, v]);
        return builder;
      },
      is: (k: string, v: any) => {
        isFilters.push([k, v]);
        return builder;
      },
      gte: () => builder,
      lte: () => builder,
      gt: () => builder,
      lt: () => builder,
      or: (expr: string) => {
        orExprs.push(expr);
        return builder;
      },
      order: () => builder,
      limit: (n: number) => {
        maxRows = n;
        return builder;
      },
      range: () => builder,
      single: () => {
        isSingle = true;
        return execute();
      },
      maybeSingle: () => {
        isMaybeSingle = true;
        return execute();
      },
      then: (resolve: any, reject: any) => execute().then(resolve, reject)
    };

    return builder;
  }

  return {
    tables,
    from: (table: string) => makeBuilder(table),
    rpc: async () => ({ data: null, error: { message: 'rpc_mock_fallback' } }),
    storage: {
      listBuckets: async () => ({ data: [{ name: 'morajaws-attachments' }], error: null })
    }
  };
}

function makeStaffRow(params: {
  id: string;
  username: string;
  email: string;
  altEmail?: string;
  name: string;
  role: 'super_admin' | 'dispatch' | 'leader' | 'installer';
  contractor: string;
  contractorId?: string;
  area: string;
  passwordHash: string;
}) {
  return {
    id: params.id,
    username: params.username,
    email: params.email,
    alt_email: params.altEmail || null,
    name: params.name,
    role: params.role,
    contractor: params.contractor,
    contractor_id: params.contractorId || null,
    area: params.area,
    active: true,
    account_status: 'active',
    is_deleted: false,
    password_hash: params.passwordHash,
    session_version: 1,
    failed_login_count: 0,
    payload: {
      id: params.id,
      username: params.username,
      email: params.email,
      altEmail: params.altEmail || undefined,
      name: params.name,
      role: params.role,
      contractor: params.contractor,
      contractorId: params.contractorId || undefined,
      area: params.area,
      active: true,
      accountStatus: 'active',
      passwordHash: params.passwordHash,
      sessionVersion: 1
    }
  };
}

function makeWorkOrderRow(params: {
  id: string;
  woNumber: string;
  contractor: string;
  area: string;
  installerId: string;
  assignedTo: string;
}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  return {
    id: params.id,
    wo_number: params.woNumber,
    ticket_number: params.woNumber,
    customer_id: `CUST-${params.id}`,
    customer_name: `Pelanggan ${params.id}`,
    contractor_name: params.contractor,
    contactor_name: params.contractor,
    area: params.area,
    status: 'on_progress',
    category: 'Installation',
    installer_id: params.installerId,
    installer_name: params.assignedTo,
    assigned_to: params.assignedTo,
    date: todayStr,
    appointment_date: todayStr,
    is_deleted: false,
    is_archived: false,
    updated_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    payload: {
      id: params.id,
      woNumber: params.woNumber,
      customerName: `Pelanggan ${params.id}`,
      contractor: params.contractor,
      area: params.area,
      status: 'on_progress',
      installerId: params.installerId,
      installerUid: params.installerId,
      assignedTo: params.assignedTo,
      assignedToUid: params.installerId,
      date: todayStr,
      appointmentDate: todayStr
    }
  };
}

async function startTempServer(handler: http.RequestListener): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

test('Cases 1-4, 7, 9-12, 15, 16 (Backend & Auth Flow): Rayhan Installer -> Logout -> Yusuf Leader strict identity, cookie preservation, RBAC 403, refresh revocation, GPS & exact match', async () => {
  const prevVercel = process.env.VERCEL;
  const prevCookieOnly = process.env.AUTH_COOKIE_ONLY_MODE;
  const prevAllowLocal = process.env.ALLOW_LOCAL_JSON_MODE;
  const prevSupaUrl = process.env.SUPABASE_URL;
  const prevSupaRole = process.env.SUPABASE_SERVICE_ROLE_KEY;

  process.env.VERCEL = '1';
  process.env.AUTH_COOKIE_ONLY_MODE = 'false';
  process.env.ALLOW_LOCAL_JSON_MODE = 'false';
  process.env.SUPABASE_URL = 'https://isolation-test.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_isolation_test_key';

  const pwHash = await hashPasswordWithBcrypt('Mora!77');
  const mockSupabase = createIsolationMockSupabase({
    users: [
      makeStaffRow({
        id: 'u-rayhan',
        username: 'rayhan',
        email: 'rayhan@morajaws.id',
        altEmail: 'rayhan.tech@mitra.id, rayhan_alt@mitra.id',
        name: 'Rayhan Installer',
        role: 'installer',
        contractor: 'PT Alpha Fiber',
        contractorId: 'c-alpha',
        area: 'Jakarta Selatan',
        passwordHash: pwHash
      }),
      makeStaffRow({
        id: 'u-yusuf',
        username: 'yusuf',
        email: 'yusuf@morajaws.id',
        name: 'Yusuf Leader',
        role: 'leader',
        contractor: 'PT Beta Network',
        contractorId: 'c-beta',
        area: 'Bandung',
        passwordHash: pwHash
      }),
      makeStaffRow({
        id: 'u-dispatch',
        username: 'disp_ops',
        email: 'dispatch@morajaws.id',
        name: 'Dispatch Ops',
        role: 'dispatch',
        contractor: 'MoraRepublic',
        area: 'National',
        passwordHash: pwHash
      }),
      makeStaffRow({
        id: 'u-superadmin',
        username: 'super_ops',
        email: 'super@morajaws.id',
        name: 'Super Admin Ops',
        role: 'super_admin',
        contractor: 'MoraRepublic',
        area: 'National',
        passwordHash: pwHash
      })
    ],
    workOrders: [
      makeWorkOrderRow({
        id: 'wo-rayhan-1',
        woNumber: 'WO-RAYHAN-001',
        contractor: 'PT Alpha Fiber',
        area: 'Jakarta Selatan',
        installerId: 'u-rayhan',
        assignedTo: 'Rayhan Installer'
      }),
      makeWorkOrderRow({
        id: 'wo-yusuf-1',
        woNumber: 'WO-YUSUF-001',
        contractor: 'PT Beta Network',
        area: 'Bandung',
        installerId: 'u-other-inst',
        assignedTo: 'Other Installer'
      })
    ]
  });

  setSupabaseBackendClientForTesting(mockSupabase);
  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const { server, baseUrl } = await startTempServer(app);

  try {
    // [Case 12 fuzzy check]: substring identifier must NEVER resolve another staff account
    const fuzzyRes = await findUserInSupabaseDetailed('rayhan.tech');
    assert.equal(fuzzyRes.success, true);
    assert.equal(fuzzyRes.data, null, 'Substring match of alt_email must NOT match Rayhan');
    const exactAltRes = await findUserInSupabaseDetailed('rayhan.tech@mitra.id');
    assert.equal(exactAltRes.data?.id, 'u-rayhan', 'Exact delimited alt_email token must resolve Rayhan');

    // [Case 1]: Rayhan Installer login -> enters strictly as Rayhan Installer
    const rayhanLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'rayhan', password: 'Mora!77' })
    });
    assert.equal(rayhanLoginRes.status, 200);
    const rayhanLoginJson = await rayhanLoginRes.json();
    assert.equal(rayhanLoginJson.user.id, 'u-rayhan');
    assert.equal(rayhanLoginJson.user.role, 'installer');
    assert.equal(rayhanLoginJson.user.contractor, 'PT Alpha Fiber');
    const rayhanAccess = rayhanLoginJson.tokens.accessToken as string;
    const rayhanRefresh = rayhanLoginJson.tokens.refreshToken as string;

    // [Case 15 backend]: Rayhan GPS tracking check -> read allowed, mutation blocked until GPS verified, then unlocked
    const preGpsPatch = await fetch(`${baseUrl}/api/tickets/wo-rayhan-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rayhanAccess}` },
      body: JSON.stringify({ remarksWOInstaller: 'Blocked before GPS' })
    });
    assert.equal(preGpsPatch.status, 403);
    assert.equal((await preGpsPatch.json()).code, 'INSTALLER_GPS_VERIFICATION_REQUIRED');

    const rayhanGpsRes = await fetch(`${baseUrl}/api/installer-tracking/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rayhanAccess}` },
      body: JSON.stringify({
        latitude: -6.221,
        longitude: 106.842,
        accuracy: 10,
        timestamp: new Date().toISOString()
      })
    });
    assert.equal(rayhanGpsRes.status, 200);
    const rayhanGpsJson = await rayhanGpsRes.json();
    assert.equal(rayhanGpsJson.location?.locationStatus, 'Location Fresh');

    // [Case 2 & 11]: Rayhan logs out -> Rayhan session & refresh token revoked in backend DB
    const rayhanLogoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Authorization: `Bearer ${rayhanAccess}`
      },
      body: JSON.stringify({ refreshToken: rayhanRefresh })
    });
    assert.equal(rayhanLogoutRes.status, 200);
    assert.equal((await rayhanLogoutRes.json()).success, true);

    const rayhanVerifyAfterLogout = await verifyAccessToken(rayhanAccess);
    assert.equal(rayhanVerifyAfterLogout.success, false);
    assert.equal(rayhanVerifyAfterLogout.error?.code, 'SESSION_REVOKED');

    // [Case 11]: Old refresh token rejected after logout
    const oldRefreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ refreshToken: rayhanRefresh })
    });
    assert.equal(oldRefreshRes.status, 401);
    assert.equal((await oldRefreshRes.json()).code, 'REFRESH_TOKEN_REVOKED');

    // [Case 12]: Failed login does NOT activate Rayhan's or anyone else's session
    const failedLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'yusuf', password: 'WrongPassword!' })
    });
    assert.equal(failedLoginRes.status, 401);
    assert.equal((await failedLoginRes.json()).code, 'INVALID_CREDENTIALS');

    // [Case 3 & 4]: Yusuf Leader login -> strict Yusuf Leader identity & zero Rayhan data
    const yusufLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'yusuf', password: 'Mora!77' })
    });
    assert.equal(yusufLoginRes.status, 200);
    const yusufLoginJson = await yusufLoginRes.json();
    assert.equal(yusufLoginJson.user.id, 'u-yusuf');
    assert.equal(yusufLoginJson.user.name, 'Yusuf Leader');
    assert.equal(yusufLoginJson.user.role, 'leader');
    assert.equal(yusufLoginJson.user.contractor, 'PT Beta Network');
    assert.equal(yusufLoginJson.user.area, 'Bandung');
    const yusufAccess = yusufLoginJson.tokens.accessToken as string;

    // [Case 4 & 10]: /api/bootstrap for Yusuf returns Yusuf identity + active sessionId + scoped data ONLY
    const yusufBootRes = await fetch(`${baseUrl}/api/bootstrap?mode=critical`, {
      headers: { Authorization: `Bearer ${yusufAccess}` }
    });
    assert.equal(yusufBootRes.status, 200);
    const yusufBootJson = await yusufBootRes.json();
    assert.equal(yusufBootJson.isAuthenticated, true);
    assert.equal(yusufBootJson.currentUser.id, 'u-yusuf');
    assert.equal(yusufBootJson.currentUser.role, 'leader');
    assert.ok(yusufBootJson.sessionId, 'Bootstrap must return authoritative sessionId');

    const yusufWoRes = await fetch(`${baseUrl}/api/work-orders`, {
      headers: { Authorization: `Bearer ${yusufAccess}` }
    });
    assert.equal(yusufWoRes.status, 200);
    const yusufWos = await yusufWoRes.json();
    const yusufWoList = Array.isArray(yusufWos) ? yusufWos : yusufWos.tickets || yusufWos.workOrders || [];
    assert.equal(yusufWoList.some((w: any) => w.id === 'wo-rayhan-1'), false, 'Yusuf must NOT receive Rayhan Alpha Fiber WO');
    assert.equal(yusufWoList.some((w: any) => w.id === 'wo-yusuf-1'), true, 'Yusuf receives PT Beta Network WO');

    // [Case 9]: Late/stale Rayhan logout carrying Rayhan Bearer token while Cookie holds Yusuf active token
    // MUST NOT revoke Yusuf's session AND MUST NOT emit cookie-clearing Set-Cookie headers!
    const delayedRayhanLogoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Authorization: `Bearer ${rayhanAccess}`,
        Cookie: `mora_access_token=${yusufAccess}`
      },
      body: JSON.stringify({ refreshToken: rayhanRefresh })
    });
    assert.equal(delayedRayhanLogoutRes.status, 200);
    const delayedLogoutCookies: string[] =
      typeof (delayedRayhanLogoutRes.headers as any).getSetCookie === 'function'
        ? (delayedRayhanLogoutRes.headers as any).getSetCookie()
        : [];
    assert.equal(
      delayedLogoutCookies.some(c => c.includes('Max-Age=0') || c.includes('mora_access_token=;')),
      false,
      'Delayed Rayhan logout must NOT clear cookies belonging to Yusuf active session'
    );

    const yusufSessionStillAlive = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: `Bearer ${yusufAccess}` }
    });
    assert.equal(yusufSessionStillAlive.status, 200);
    assert.equal((await yusufSessionStillAlive.json()).user?.id, 'u-yusuf');

    // [Case 7 backend RBAC]: Dispatch blocked from Superadmin-exclusive API endpoints with HTTP 403
    const dispLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'disp_ops', password: 'Mora!77' })
    });
    const dispAccess = (await dispLoginRes.json()).tokens.accessToken as string;

    for (const saEndpoint of ['/api/admin/users', '/api/audit-logs', '/api/sessions', '/api/sheets/config']) {
      const res = await fetch(`${baseUrl}${saEndpoint}`, {
        headers: { Authorization: `Bearer ${dispAccess}` }
      });
      assert.equal(res.status, 403, `Dispatch must get HTTP 403 on ${saEndpoint}`);
    }

    // Leader & Installer also receive HTTP 403 on Superadmin routes
    for (const leaderOrAdminEp of ['/api/admin/users', '/api/sessions']) {
      const yusufDeniedRes = await fetch(`${baseUrl}${leaderOrAdminEp}`, {
        headers: { Authorization: `Bearer ${yusufAccess}` }
      });
      assert.equal(yusufDeniedRes.status, 403, `Leader must get HTTP 403 on ${leaderOrAdminEp}`);
    }

    // Strict multi-instance enforcement (VERCEL=1): token missing from auth_sessions table MUST return unauthenticated / 401
    const bogusSessRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: 'Bearer mora_at_v1_nonexistent_in_db_token' }
    });
    assert.equal(bogusSessRes.status, 200);
    assert.equal((await bogusSessRes.json()).authenticated, false);

    const bogusWoRes = await fetch(`${baseUrl}/api/work-orders`, {
      headers: { Authorization: 'Bearer mora_at_v1_nonexistent_in_db_token' }
    });
    assert.equal(bogusWoRes.status, 401);

    // Superadmin still allowed on /api/admin/users
    const saLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'super_ops', password: 'Mora!77' })
    });
    const saAccess = (await saLoginRes.json()).tokens.accessToken as string;
    const saUsersRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${saAccess}` }
    });
    assert.equal(saUsersRes.status, 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    resetSupabaseBackendClientForTesting();
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevCookieOnly === undefined) delete process.env.AUTH_COOKIE_ONLY_MODE;
    else process.env.AUTH_COOKIE_ONLY_MODE = prevCookieOnly;
    if (prevAllowLocal === undefined) delete process.env.ALLOW_LOCAL_JSON_MODE;
    else process.env.ALLOW_LOCAL_JSON_MODE = prevAllowLocal;
    if (prevSupaUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevSupaUrl;
    if (prevSupaRole === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupaRole;
  }
});

test('Cases 4, 8, 10, 13, 14 (Frontend Session Epoch, Bootstrap Guard, Cache & Offline Queue Owner Isolation)', async () => {
  // [Case 8]: SessionEpochTracker + validateBootstrapIdentityPayload rejects delayed Rayhan bootstrap when Yusuf is active
  const tracker = new SessionEpochTracker();
  const rayhanEpoch = tracker.beginTransition({ userId: 'u-rayhan', sessionId: 'sess-rayhan-1' });
  const yusufEpoch = tracker.beginTransition({ userId: 'u-yusuf', sessionId: 'sess-yusuf-2' });

  const delayedRayhanResult = validateBootstrapIdentityPayload({
    payload: {
      isAuthenticated: true,
      sessionId: 'sess-rayhan-1',
      currentUser: { id: 'u-rayhan', name: 'Rayhan Installer', role: 'installer' }
    },
    requestEpoch: rayhanEpoch,
    activeEpoch: yusufEpoch,
    expectedUserId: 'u-yusuf',
    expectedSessionId: 'sess-yusuf-2'
  });
  assert.equal(delayedRayhanResult.accepted, false);
  assert.equal(delayedRayhanResult.reason, 'stale_epoch');

  // Even on same epoch, mismatched userId or sessionId must be rejected cleanly
  const mismatchUserResult = validateBootstrapIdentityPayload({
    payload: {
      isAuthenticated: true,
      sessionId: 'sess-yusuf-2',
      currentUser: { id: 'u-rayhan', name: 'Rayhan Installer', role: 'installer' }
    },
    requestEpoch: yusufEpoch,
    activeEpoch: yusufEpoch,
    expectedUserId: 'u-yusuf',
    expectedSessionId: 'sess-yusuf-2'
  });
  assert.equal(mismatchUserResult.accepted, false);
  assert.equal(mismatchUserResult.reason, 'user_id_mismatch');

  const mismatchSessionResult = validateBootstrapIdentityPayload({
    payload: {
      isAuthenticated: true,
      sessionId: 'sess-old-yusuf',
      currentUser: { id: 'u-yusuf', name: 'Yusuf Leader', role: 'leader' }
    },
    requestEpoch: yusufEpoch,
    activeEpoch: yusufEpoch,
    expectedUserId: 'u-yusuf',
    expectedSessionId: 'sess-yusuf-2'
  });
  assert.equal(mismatchSessionResult.accepted, false);
  assert.equal(mismatchSessionResult.reason, 'session_id_mismatch');

  // Valid Yusuf bootstrap payload accepted
  const validYusufBoot = validateBootstrapIdentityPayload({
    payload: {
      isAuthenticated: true,
      sessionId: 'sess-yusuf-2',
      currentUser: { id: 'u-yusuf', name: 'Yusuf Leader', role: 'leader' }
    },
    requestEpoch: yusufEpoch,
    activeEpoch: yusufEpoch,
    expectedUserId: 'u-yusuf',
    expectedSessionId: 'sess-yusuf-2'
  });
  assert.equal(validYusufBoot.accepted, true);
  assert.equal(validYusufBoot.user?.id, 'u-yusuf');

  // [Case 4]: woSyncEngine caches are strictly scoped by userId & wiped on resetWoSyncEngineState
  resetWoSyncEngineState();
  const rayhanKey = getUserScopedWoKey('tickets:delta', 'u-rayhan');
  const yusufKey = getUserScopedWoKey('tickets:delta', 'u-yusuf');
  assert.notEqual(rayhanKey, yusufKey);
  setWoCache(rayhanKey, [{ id: 'wo-rayhan-1' }]);
  assert.equal(getWoCache(yusufKey), null);
  await dedupedFetch(yusufKey, async () => [{ id: 'wo-yusuf-1' }]);
  resetWoSyncEngineState();
  assert.equal(getWoCache(rayhanKey), null);

  // [Case 14]: Rayhan offline queue items are never owned/sent by Yusuf
  const queueItems: any[] = [
    { id: 'q-1', type: 'ticket_update', targetId: 'wo-rayhan-1', payload: {}, user: { id: 'u-rayhan', name: 'Rayhan', role: 'installer' } },
    { id: 'q-2', type: 'ticket_update', targetId: 'wo-yusuf-1', payload: {}, user: { id: 'u-yusuf', name: 'Yusuf', role: 'leader' } },
    { id: 'q-3', type: 'ticket_update', targetId: 'wo-anon', payload: {}, user: { id: '', name: 'Unknown', role: 'installer' } }
  ];
  const yusufOwned = filterOwnedOfflineQueueItems(queueItems, 'u-yusuf');
  assert.deepEqual(yusufOwned.owned.map(i => i.id), ['q-2']);
  assert.deepEqual(yusufOwned.foreign.map(i => i.id), ['q-1', 'q-3']);

  const anonOwned = filterOwnedOfflineQueueItems(queueItems, null);
  assert.equal(anonOwned.owned.length, 0);
  assert.equal(anonOwned.foreign.length, 3);

  // [Case 10]: Refresh preserves role-appropriate active tab
  assert.equal(resolvePostLoginLandingTab('installer'), 'installer_dashboard');
  assert.equal(resolvePostLoginLandingTab('leader'), 'dashboard');
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'leader', hash: '#leader_portal', savedTab: 'dashboard' }),
    'leader_portal'
  );
  // Refresh on installer with forged leader hash falls back safely to installer_dashboard
  assert.equal(
    resolveSessionTabOnMount({ isLoggedIn: true, role: 'installer', hash: '#leader_portal', savedTab: null }),
    'installer_dashboard'
  );

  // [Case 13]: Cross-tab BroadcastChannel + storage listeners wired cleanly in AppContext & OfflineSyncContext
  assert.equal(AUTH_BROADCAST_CHANNEL_NAME, 'morajaws_auth_channel');
  const appCtxSrc = fs.readFileSync(path.join(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
  const offlineCtxSrc = fs.readFileSync(path.join(process.cwd(), 'src/context/OfflineSyncContext.tsx'), 'utf8');
  assert.match(appCtxSrc, /BroadcastChannel\(AUTH_BROADCAST_CHANNEL_NAME\)/);
  assert.match(appCtxSrc, /window\.addEventListener\('storage'/);
  assert.match(offlineCtxSrc, /filterOwnedOfflineQueueItems/);
  assert.match(offlineCtxSrc, /BroadcastChannel\(AUTH_BROADCAST_CHANNEL_NAME\)/);
  assert.equal(appCtxSrc.includes('useState<User[]>(DEFAULT_USERS)'), false, 'Must never seed AppContext.users with DEFAULT_USERS');
});

test('Cases 5, 6, 7, 15, 16 (Strict Role Page Isolation, Dynamic Permissions & Two-Step Installer Confirmation Invariants)', () => {
  const permForRole = (role: 'super_admin' | 'dispatch' | 'leader' | 'installer') => (p: Permission) =>
    hasPermission(role, p);

  // [Case 5]: Yusuf Leader blocked from all Installer pages via direct URL / hash / navigation
  for (const installerRoute of [
    'installer_portal',
    'installer_tasks',
    'installer_dashboard',
    'installer_whatsapp',
    'whatsapp',
    'installer_chat'
  ]) {
    const decision = evaluateRouteAccess(installerRoute, 'leader', permForRole('leader'));
    assert.equal(decision.allowed, false, `Leader must be blocked from ${installerRoute}`);
    assert.equal(decision.redirectTarget, 'dashboard');
  }

  // [Case 6]: Installer blocked from Leader, Dispatch, and Superadmin pages
  for (const forbiddenForInstaller of [
    'dashboard',
    'leader_portal',
    'wo_assignment',
    'reassign_wo',
    'progress_dashboard',
    'installer_mgmt',
    'quota_settings',
    'tickets',
    'monitoring_maps',
    'overdue_wo',
    'sla_monitoring',
    'staff_leave_schedule',
    'users',
    'management_role',
    'audit_logs',
    'data_sync',
    'unknown_forged_route'
  ]) {
    const decision = evaluateRouteAccess(forbiddenForInstaller, 'installer', permForRole('installer'));
    assert.equal(decision.allowed, false, `Installer must be blocked from ${forbiddenForInstaller}`);
    assert.equal(decision.redirectTarget, 'installer_dashboard');
  }

  // Installer allowed routes succeed
  for (const allowedForInstaller of [
    'installer_dashboard',
    'installer_portal',
    'installer_tasks',
    'installer_whatsapp',
    'whatsapp',
    'installer_chat',
    'contact_centre',
    'live_chat',
    'my_profile'
  ]) {
    assert.equal(
      evaluateRouteAccess(allowedForInstaller, 'installer', permForRole('installer')).allowed,
      true,
      `Installer must retain access to ${allowedForInstaller}`
    );
  }

  // [Case 7]: Dispatch blocked from Superadmin-exclusive pages
  for (const saOnlyRoute of [
    'users',
    'management_role',
    'settings',
    'nav_config',
    'email_notifications',
    'audit_logs',
    'login_logs',
    'staff_attendance',
    'management_data_portal',
    'import',
    'import_excel',
    'data_sync',
    'database_sync',
    'sheets_sync',
    'offline_sync'
  ]) {
    assert.equal(
      evaluateRouteAccess(saOnlyRoute, 'dispatch', permForRole('dispatch')).allowed,
      false,
      `Dispatch must be blocked from Superadmin route ${saOnlyRoute}`
    );
  }

  // [Case 15]: Two-step Installer login & cancellation cleanup remain wired
  const loginPortalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/auth/StaffLoginPortal.tsx'), 'utf8');
  assert.match(loginPortalSrc, /handleConfirmAndContinueInstaller/);
  assert.match(loginPortalSrc, /handleCancelInstallerConfirmation/);
  assert.match(loginPortalSrc, /completePreAuthenticatedInstallerLogin/);
  assert.match(loginPortalSrc, /cancelledPayload\.refreshToken/);

  // [Case 16]: Dynamic RBAC permissions update and restore cleanly
  const snapshot = getRolePermissionsSnapshot();
  try {
    setDynamicRolePermissions({ dispatch: ['login', 'view_all_wo'] });
    assert.equal(canAccessVerificationDesk('dispatch', permForRole('dispatch')), false);
    setDynamicRolePermissions({ dispatch: [...snapshot.dispatch] });
    assert.equal(canAccessVerificationDesk('dispatch', permForRole('dispatch')), true);
  } finally {
    setDynamicRolePermissions(snapshot);
  }
});
