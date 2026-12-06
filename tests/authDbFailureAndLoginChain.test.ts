import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

import { createExpressApp } from '../server.ts';
import { hashPasswordWithBcrypt } from '../server/customAuthService.ts';
import { classifySupabaseError } from '../server/supabaseAdapter.ts';
import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting,
  checkSupabaseConnection
} from '../server/supabaseClient.ts';
import { parseSafeApiResponse } from '../src/utils/apiClient.ts';

function createStatefulMockSupabase(usersList: any[]) {
  const tables: Record<string, any[]> = {
    users: usersList.map(u => ({ ...u })),
    auth_sessions: [],
    refresh_tokens: [],
    login_attempts: [],
    audit_logs: [],
    app_settings: [],
    roles: [
      { code: 'super_admin', name: 'Super Admin', permissions: ['all'] },
      { code: 'dispatch', name: 'Dispatch', permissions: ['view_wo'] },
      { code: 'leader', name: 'Leader', permissions: ['assign_wo'] },
      { code: 'installer', name: 'Installer', permissions: ['update_wo'] }
    ],
    work_orders: [],
    contractors: [],
    coverage_areas: [],
    ticket_messages: [],
    wa_templates: [],
    email_notification_logs: [],
    installer_tracking_sessions: [],
    installer_tracking_events: []
  };

  let forcedErrorByTable: Record<string, any> = {};

  function makeBuilder(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: any = null;
    const eqFilters: Array<[string, any]> = [];
    const inFilters: Array<[string, any[]]> = [];
    const ilikeFilters: Array<[string, string]> = [];
    const isFilters: Array<[string, any]> = [];
    let orExprs: string[] = [];
    let maxRows: number | null = null;
    let isSingle = false;
    let isMaybeSingle = false;

    const execute = async () => {
      if (forcedErrorByTable['*']) {
        return { data: null, error: forcedErrorByTable['*'] };
      }
      if (forcedErrorByTable[table]) {
        return { data: null, error: forcedErrorByTable[table] };
      }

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
          const needle = String(pat).replace(/%/g, '').replace(/\\([_%\\])/g, '$1').toLowerCase();
          if (!cur.includes(needle)) return false;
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
                const target = segs.slice(2).join('.');
                const val = String(row[col] ?? row?.payload?.[col] ?? '');
                if (cmp === 'ilike') return val.toLowerCase() === target.toLowerCase();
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
        const out = isSingle || isMaybeSingle ? items[0] || null : items;
        return { data: out, error: null };
      }
      if (op === 'upsert') {
        const items = (Array.isArray(payload) ? payload : [payload]).map(item => ({ ...item }));
        for (const item of items) {
          const idx = rows.findIndex(r => r.id && item.id && r.id === item.id);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
          else rows.push(item);
        }
        const out = isSingle || isMaybeSingle ? items[0] || null : items;
        return { data: out, error: null };
      }
      if (op === 'update') {
        const updated: any[] = [];
        for (let i = 0; i < rows.length; i++) {
          if (matches(rows[i])) {
            rows[i] = { ...rows[i], ...payload };
            updated.push(rows[i]);
          }
        }
        const out = isSingle || isMaybeSingle ? updated[0] || null : updated;
        return { data: out, error: null };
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
    setForcedError: (table: string, error: any) => {
      forcedErrorByTable[table] = error;
    },
    clearForcedErrors: () => {
      forcedErrorByTable = {};
    },
    from: (table: string) => makeBuilder(table),
    storage: {
      listBuckets: async () => ({ data: [{ name: 'morajaws-attachments' }], error: null })
    }
  };
}

async function startTempServer(handler: http.RequestListener): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

function makeStaffRow(params: {
  id: string;
  username: string;
  email: string;
  name: string;
  role: 'super_admin' | 'dispatch' | 'leader' | 'installer';
  passwordHash: string;
  active?: boolean;
}) {
  return {
    id: params.id,
    username: params.username,
    email: params.email,
    name: params.name,
    role: params.role,
    contractor: params.role === 'installer' || params.role === 'leader' ? 'PT Mitra Fiber' : 'MoraRepublic',
    contractor_id: params.role === 'installer' || params.role === 'leader' ? 'c-mitra' : null,
    area: 'Jakarta Selatan',
    active: params.active !== false,
    account_status: params.active === false ? 'inactive' : 'active',
    is_deleted: false,
    password_hash: params.passwordHash,
    session_version: 1,
    failed_login_count: 0,
    payload: {
      id: params.id,
      username: params.username,
      email: params.email,
      name: params.name,
      role: params.role,
      contractor: params.role === 'installer' || params.role === 'leader' ? 'PT Mitra Fiber' : 'MoraRepublic',
      contractorId: params.role === 'installer' || params.role === 'leader' ? 'c-mitra' : undefined,
      area: 'Jakarta Selatan',
      active: params.active !== false,
      accountStatus: params.active === false ? 'inactive' : 'active',
      passwordHash: params.passwordHash,
      sessionVersion: 1
    }
  };
}

test('Supabase error classifier accurately separates COMING_UP startup, timeout, network, auth key, permission, and schema errors', () => {
  const startup = classifySupabaseError({ code: '57P03', message: 'the database system is starting up' }, { table: 'users' });
  assert.equal(startup.category, 'starting_up');
  assert.equal(startup.httpStatus, 503);
  assert.equal(startup.isUnavailable, true);

  const timeout = classifySupabaseError({ name: 'TimeoutError', code: 'ETIMEDOUT', message: 'Koneksi ke Supabase melebihi batas waktu' });
  assert.equal(timeout.category, 'timeout');
  assert.equal(timeout.httpStatus, 503);

  const authErr = classifySupabaseError({ code: 'PGRST301', message: 'Invalid API key' });
  assert.equal(authErr.category, 'auth_key');
  assert.equal(authErr.httpStatus, 503);

  const permErr = classifySupabaseError({ code: '42501', message: 'permission denied for table users' });
  assert.equal(permErr.category, 'permission');

  const schemaErr = classifySupabaseError({ code: 'PGRST205', message: 'Could not find the table public.users in the schema cache' });
  assert.equal(schemaErr.category, 'schema');
  assert.equal(schemaErr.httpStatus, 503);
});

test('Full login, RBAC, session refresh, and DB outage recovery chain across all 4 staff roles', async () => {
  const prevVercel = process.env.VERCEL;
  const prevCookieOnly = process.env.AUTH_COOKIE_ONLY_MODE;
  const prevAllowLocal = process.env.ALLOW_LOCAL_JSON_MODE;
  const prevSupaUrl = process.env.SUPABASE_URL;
  const prevSupaRole = process.env.SUPABASE_SERVICE_ROLE_KEY;

  process.env.VERCEL = '1';
  process.env.AUTH_COOKIE_ONLY_MODE = 'false';
  process.env.ALLOW_LOCAL_JSON_MODE = 'false';
  process.env.SUPABASE_URL = 'https://mtjweadduogdiagxtvdc.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_key_never_leaked_to_client_123456';

  const pwHash = await hashPasswordWithBcrypt('Mora!77');
  const mockSupabase = createStatefulMockSupabase([
    makeStaffRow({ id: 'u-sa', username: 'sa_prod', email: 'sa@morajaws.id', name: 'Super Admin Prod', role: 'super_admin', passwordHash: pwHash }),
    makeStaffRow({ id: 'u-disp', username: 'disp_prod', email: 'disp@morajaws.id', name: 'Dispatch Prod', role: 'dispatch', passwordHash: pwHash }),
    makeStaffRow({ id: 'u-lead', username: 'lead_prod', email: 'lead@morajaws.id', name: 'Leader Prod', role: 'leader', passwordHash: pwHash }),
    makeStaffRow({ id: 'u-inst', username: 'inst_prod', email: 'inst@morajaws.id', name: 'Installer Prod', role: 'installer', passwordHash: pwHash }),
    makeStaffRow({ id: 'u-off', username: 'off_prod', email: 'off@morajaws.id', name: 'Disabled User', role: 'dispatch', passwordHash: pwHash, active: false })
  ]);

  setSupabaseBackendClientForTesting(mockSupabase);
  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const { server, baseUrl } = await startTempServer(app);

  try {
    // 1. Live /api/supabase/status reflects connected DB and never leaks service role key
    const statusOkRes = await fetch(`${baseUrl}/api/supabase/status`);
    assert.equal(statusOkRes.status, 200);
    const statusOkText = await statusOkRes.text();
    assert.equal(statusOkText.includes('sb_secret_test_key'), false);
    const statusOkJson = JSON.parse(statusOkText);
    assert.equal(statusOkJson.status, 'CONNECTED');
    assert.equal(statusOkJson.databaseConnected, true);

    // 2. All 4 active roles log in cleanly and enforce RBAC
    const roleTokens: Record<string, { access: string; refresh: string }> = {};
    for (const roleSpec of [
      { ident: 'sa_prod', role: 'super_admin' },
      { ident: 'disp_prod', role: 'dispatch' },
      { ident: 'lead_prod', role: 'leader' },
      { ident: 'inst_prod', role: 'installer' }
    ]) {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ identifier: roleSpec.ident, password: 'Mora!77' })
      });
      assert.equal(loginRes.status, 200, `${roleSpec.role} login must succeed`);
      const loginBodyText = await loginRes.text();
      assert.equal(loginBodyText.includes('passwordHash'), false);
      assert.equal(loginBodyText.includes('sb_secret_test_key'), false);

      const loginJson = JSON.parse(loginBodyText);
      assert.equal(loginJson.success, true);
      assert.equal(loginJson.user?.role, roleSpec.role);
      assert.ok(loginJson.tokens?.accessToken);
      assert.ok(loginJson.tokens?.refreshToken);

      roleTokens[roleSpec.role] = {
        access: loginJson.tokens.accessToken,
        refresh: loginJson.tokens.refreshToken
      };

      // Session persistence check (simulating page reload)
      const sessRes = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${loginJson.tokens.accessToken}` }
      });
      assert.equal(sessRes.status, 200);
      const sessJson = await sessRes.json();
      assert.equal(sessJson.authenticated, true);
      assert.equal(sessJson.user?.role, roleSpec.role);

      // Admin user management RBAC check
      const adminUsersRes = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${loginJson.tokens.accessToken}` }
      });
      if (roleSpec.role === 'super_admin') {
        assert.equal(adminUsersRes.status, 200);
      } else {
        assert.equal(adminUsersRes.status, 403);
      }
    }

    // 3. Invalid credentials & disabled user remain crisp 401/403
    const badPwRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'sa_prod', password: 'WrongPassword!' })
    });
    assert.equal(badPwRes.status, 401);
    assert.equal((await badPwRes.json()).code, 'INVALID_CREDENTIALS');

    const unknownRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'does_not_exist_999', password: 'Mora!77' })
    });
    assert.equal(unknownRes.status, 401);
    assert.equal((await unknownRes.json()).code, 'INVALID_CREDENTIALS');

    const disabledRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'off_prod', password: 'Mora!77' })
    });
    assert.equal(disabledRes.status, 403);
    assert.equal((await disabledRes.json()).code, 'ACCOUNT_DISABLED');

    // 4. Simulated Supabase PostgreSQL recovery (COMING_UP / 57P03)
    mockSupabase.setForcedError('*', { code: '57P03', message: 'the database system is starting up', status: 503 });

    const outageLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'sa_prod', password: 'Mora!77' })
    });
    assert.equal(outageLoginRes.status, 503);
    const outageLoginJson = await outageLoginRes.json();
    assert.equal(outageLoginJson.code, 'DATABASE_UNAVAILABLE');
    assert.equal(outageLoginJson.diagnosticCode, 'DATABASE_STARTING_UP');
    assert.ok(outageLoginJson.requestId);
    assert.equal(outageLoginJson.diagnostic?.originalCode, '57P03');

    // Active session must receive 503 DATABASE_UNAVAILABLE (NEVER 401 SESSION_NOT_FOUND)
    const outageSessionRes = await fetch(`${baseUrl}/api/bootstrap?mode=critical`, {
      headers: { Authorization: `Bearer ${roleTokens.super_admin.access}` }
    });
    assert.equal(outageSessionRes.status, 503);
    const outageSessionJson = await outageSessionRes.json();
    assert.equal(outageSessionJson.code, 'DATABASE_UNAVAILABLE');
    assert.equal(outageSessionJson.diagnosticCode, 'DATABASE_STARTING_UP');

    // Refresh token during DB outage must return 503 AND MUST NOT clear active cookies
    const outageRefreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ refreshToken: roleTokens.super_admin.refresh })
    });
    assert.equal(outageRefreshRes.status, 503);
    const outageRefreshCookies = typeof (outageRefreshRes.headers as any).getSetCookie === 'function'
      ? (outageRefreshRes.headers as any).getSetCookie()
      : [];
    assert.equal(outageRefreshCookies.length, 0, 'Must not wipe auth cookies during transient DB outage');
    const outageRefreshJson = await outageRefreshRes.json();
    assert.equal(outageRefreshJson.code, 'DATABASE_UNAVAILABLE');
    assert.equal(outageRefreshJson.diagnosticCode, 'DATABASE_STARTING_UP');

    // /api/supabase/status reflects disconnected startup state accurately
    const outageStatusJson = await (await fetch(`${baseUrl}/api/supabase/status`)).json();
    assert.equal(outageStatusJson.status, 'DISCONNECTED');
    assert.equal(outageStatusJson.databaseConnected, false);
    assert.equal(outageStatusJson.diagnosticCode, 'DATABASE_STARTING_UP');

    // 5. Timeout / Auth key / RLS permission / Missing schema diagnostics
    mockSupabase.setForcedError('*', { name: 'TimeoutError', code: 'ETIMEDOUT', message: 'Koneksi ke Supabase melebihi batas waktu (10 detik).' });
    const timeoutLoginJson = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ identifier: 'sa_prod', password: 'Mora!77' })
      })
    ).json();
    assert.equal(timeoutLoginJson.code, 'DATABASE_UNAVAILABLE');
    assert.equal(timeoutLoginJson.diagnosticCode, 'DATABASE_TIMEOUT');

    mockSupabase.setForcedError('*', { code: 'PGRST301', message: 'Invalid API key' });
    const authErrLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'sa_prod', password: 'Mora!77' })
    });
    assert.equal(authErrLoginRes.status, 503);
    assert.equal((await authErrLoginRes.json()).diagnosticCode, 'DATABASE_AUTH_ERROR');

    mockSupabase.setForcedError('*', { code: '42501', message: 'permission denied for table users' });
    const rlsErrLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'sa_prod', password: 'Mora!77' })
    });
    assert.equal(rlsErrLoginRes.status, 503);
    assert.equal((await rlsErrLoginRes.json()).diagnosticCode, 'DATABASE_PERMISSION_ERROR');

    mockSupabase.setForcedError('*', { code: 'PGRST205', message: 'Could not find the table public.users in the schema cache' });
    const schemaErrLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'sa_prod', password: 'Mora!77' })
    });
    assert.equal(schemaErrLoginRes.status, 503);
    assert.equal((await schemaErrLoginRes.json()).diagnosticCode, 'SCHEMA_NOT_INITIALIZED');

    // 6. Recovery: clear outage -> previously issued refresh token works seamlessly
    mockSupabase.clearForcedErrors();
    const recoveredRefreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ refreshToken: roleTokens.super_admin.refresh })
    });
    assert.equal(recoveredRefreshRes.status, 200);
    const recoveredRefreshJson = await recoveredRefreshRes.json();
    assert.equal(recoveredRefreshJson.success, true);
    assert.ok(recoveredRefreshJson.tokens?.accessToken);

    // 7. Missing credentials / client === null in fail-closed mode returns SUPABASE_NOT_CONFIGURED
    resetSupabaseBackendClientForTesting();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const unconfiguredLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ identifier: 'sa_prod', password: 'Mora!77' })
    });
    assert.equal(unconfiguredLoginRes.status, 503);
    const unconfiguredJson = await unconfiguredLoginRes.json();
    assert.equal(unconfiguredJson.code, 'DATABASE_UNAVAILABLE');
    assert.equal(unconfiguredJson.diagnosticCode, 'SUPABASE_NOT_CONFIGURED');

    const healthCheck = await checkSupabaseConnection();
    assert.equal(healthCheck.status, 'not_configured');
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

test('Frontend safe parser & login error portal properly map HTML 503 proxy and DB codes to MJ-DB-001 instead of MJ-AUTH-004', async () => {
  const html503 = new Response('<html><head><title>503 Service Unavailable</title></head><body>Gateway timeout</body></html>', {
    status: 503,
    headers: { 'content-type': 'text/html' }
  });
  const parsedHtml = await parseSafeApiResponse(html503, '/api/auth/login');
  assert.equal(parsedHtml.ok, false);
  assert.equal(parsedHtml.isHtml, true);
  assert.equal(parsedHtml.code, 'HTML_PROXY_ERROR');

  const portalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/auth/StaffLoginPortal.tsx'), 'utf8');
  assert.match(portalSrc, /TRACKING_SESSION_INIT_FAILED/);
  assert.match(portalSrc, /DATABASE_STARTING_UP/);
  assert.match(portalSrc, /HTML_PROXY_ERROR/);
  assert.match(portalSrc, /errorCode:\s*'MJ-DB-001'/);
  assert.match(portalSrc, /backendErrorCode/);
  assert.match(portalSrc, /requestId:\s*res\.requestId/);
});
