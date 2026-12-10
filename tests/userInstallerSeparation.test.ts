import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import {
  DEFAULT_ROLE_PERMISSIONS,
  hasPermission
} from '../src/services/authService.ts';
import {
  DEFAULT_SUBMENU_ITEMS,
  DEFAULT_NAVIGATION_DOC
} from '../src/constants/defaultConfig.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import {
  normalizeNavigationDoc,
  sanitizeSubmenuItems
} from '../src/utils/navigationDocSanitizer.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import { buildFloatingSidebarWorkspace } from '../src/utils/uiLayoutHelpers.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';

import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  createExpressApp,
  SERVER_SESSIONS
} from '../server.ts';

function createUsersAndContractorsMockSupabase(seed: { users: any[]; contractors: any[] }) {
  const users = seed.users.map(u => ({ ...u, payload: { ...(u.payload || {}) } }));
  const contractors = seed.contractors.map(c => ({ ...c }));
  const auditLogs: any[] = [];
  const authSessions: any[] = [];

  const applyEq = (rows: any[], eqFilters: Array<[string, any]>) =>
    rows.filter(r => eqFilters.every(([col, val]) => r[col] === val));

  const buildUsersQuery = () => {
    const eqFilters: Array<[string, any]> = [];
    const builder: any = {
      eq: (col: string, val: any) => {
        eqFilters.push([col, val]);
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => {
        const matched = applyEq(users, eqFilters);
        return { data: matched[0] ? { ...matched[0] } : null, error: null };
      },
      single: async () => {
        const matched = applyEq(users, eqFilters);
        return {
          data: matched[0] ? { ...matched[0] } : null,
          error: matched[0] ? null : { code: 'PGRST116', message: 'Not found' }
        };
      },
      then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
        const matched = applyEq(users, eqFilters);
        return Promise.resolve({ data: matched.map(u => ({ ...u })), error: null }).then(resolve, reject);
      }
    };
    return builder;
  };

  const client: any = {
    from: (table: string) => {
      if (table === 'users') {
        return {
          select: () => buildUsersQuery(),
          insert: (rows: any[]) => ({
            select: () => ({
              single: async () => {
                const row = { ...rows[0] };
                users.push(row);
                return { data: { ...row }, error: null };
              }
            })
          }),
          update: (updates: Record<string, any>) => ({
            eq: (col: string, val: any) => ({
              select: () => ({
                single: async () => {
                  const idx = users.findIndex(u => u[col] === val);
                  if (idx === -1) {
                    return { data: null, error: { code: 'PGRST116', message: 'User not found' } };
                  }
                  users[idx] = {
                    ...users[idx],
                    ...updates,
                    payload: {
                      ...(users[idx].payload || {}),
                      ...(updates.payload || {})
                    }
                  };
                  return { data: { ...users[idx] }, error: null };
                }
              })
            })
          })
        };
      }

      if (table === 'contractors') {
        return {
          select: () => {
            const eqFilters: Array<[string, any]> = [];
            const builder: any = {
              eq: (col: string, val: any) => {
                eqFilters.push([col, val]);
                return builder;
              },
              order: () => builder,
              maybeSingle: async () => {
                const matched = applyEq(contractors, eqFilters);
                return { data: matched[0] ? { ...matched[0] } : null, error: null };
              },
              then: (resolve: (v: any) => any) => {
                const matched = applyEq(contractors, eqFilters);
                return Promise.resolve({ data: matched.map(c => ({ ...c })), error: null }).then(resolve);
              }
            };
            return builder;
          }
        };
      }

      if (table === 'audit_logs') {
        return {
          insert: (rows: any[]) => {
            auditLogs.push(...rows);
            return Promise.resolve({ data: rows, error: null });
          },
          select: () => Promise.resolve({ data: auditLogs, error: null })
        };
      }

      if (table === 'auth_sessions') {
        return {
          select: () => {
            const builder: any = {
              eq: () => builder,
              or: () => builder,
              limit: () => builder,
              maybeSingle: async () => ({ data: null, error: null }),
              then: (resolve: (v: any) => any) => Promise.resolve({ data: authSessions, error: null }).then(resolve)
            };
            return builder;
          },
          update: () => {
            const updateBuilder: any = {
              eq: () => updateBuilder,
              is: () => updateBuilder,
              then: (resolve: (v: any) => any) => Promise.resolve({ data: [], error: null }).then(resolve)
            };
            return updateBuilder;
          }
        };
      }

      return {
        select: () => {
          const builder: any = {
            eq: () => builder,
            or: () => builder,
            order: () => builder,
            limit: () => builder,
            maybeSingle: async () => ({ data: null, error: null }),
            single: async () => ({ data: null, error: { code: 'PGRST116', message: 'Not found' } }),
            then: (resolve: (v: any) => any) => Promise.resolve({ data: [], error: null }).then(resolve)
          };
          return builder;
        },
        insert: () => Promise.resolve({ data: [], error: null }),
        update: () => {
          const updateBuilder: any = {
            eq: () => updateBuilder,
            is: () => updateBuilder,
            then: (resolve: (v: any) => any) => Promise.resolve({ data: [], error: null }).then(resolve)
          };
          return updateBuilder;
        }
      };
    }
  };

  return { client, users, auditLogs };
}

function registerTestSession(user: {
  id: string;
  username: string;
  name: string;
  role: 'super_admin' | 'dispatch' | 'leader' | 'installer';
  contractor?: string;
  contractorId?: string;
  area?: string;
}) {
  const token = `test-tok-${user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  SERVER_SESSIONS.push({
    sessionId: `sess_${user.id}_${Math.random().toString(36).slice(2, 8)}`,
    token,
    userId: user.id,
    username: user.username,
    role: user.role,
    name: user.name,
    contractor: user.contractor,
    contractorId: user.contractorId,
    area: user.area,
    sessionVersion: 1,
    loginAt: nowIso,
    lastActivityAt: nowIso,
    expiresAt: futureIso,
    status: 'active',
    ipAddress: '127.0.0.1',
    userAgent: 'TestSuite',
    deviceType: 'desktop'
  });
  return token;
}

async function httpJson(
  server: http.Server,
  method: string,
  path: string,
  token: string,
  body?: any
): Promise<{ status: number; json: any }> {
  const addr = server.address() as any;
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

test('RBAC role permissions separate Staff creation from Leader-only Installer registration', () => {
  assert.equal(DEFAULT_ROLE_PERMISSIONS.super_admin.includes('create_installer'), false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.super_admin.includes('create_user'), true);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.super_admin.includes('update_user'), true);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.leader.includes('create_installer'), true);
  assert.equal(hasPermission('super_admin', 'create_installer'), false);
  assert.equal(hasPermission('leader', 'create_installer'), true);
  assert.equal(hasPermission('dispatch', 'create_installer'), false);
  assert.equal(hasPermission('installer', 'create_installer'), false);
});

test('Navigation defaults, sanitizers, normalizer, and sidebar builder expose Management Installer under Contractor & Field Operations', () => {
  const docItem = DEFAULT_SUBMENU_ITEMS.find(i => i.id === 'installer_mgmt');
  assert.ok(docItem);
  assert.equal(docItem.label, 'Management Installer');
  assert.equal(docItem.categoryId, 'contractor_field_ops');
  assert.deepEqual(docItem.roles, ['super_admin', 'leader']);

  const cfgItem = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(i => i.id === 'installer_mgmt');
  assert.ok(cfgItem);
  assert.equal(cfgItem.name, 'Management Installer');
  assert.equal(cfgItem.categoryId, 'contractor_field_ops');
  assert.deepEqual(cfgItem.roles, ['super_admin', 'leader']);

  // Sanitizer injects/migrates legacy Pendaftaran Akun Teknisi doc
  const sanitizedSub = sanitizeSubmenuItems([
    {
      id: 'installer_mgmt',
      label: 'Pendaftaran Akun Teknisi',
      icon: 'UserPlus',
      categoryId: 'contractor_area',
      order: 10,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    }
  ]);
  const sanitizedItem = sanitizedSub.find(i => i.id === 'installer_mgmt');
  assert.ok(sanitizedItem);
  assert.equal(sanitizedItem.label, 'Management Installer');
  assert.equal(sanitizedItem.categoryId, 'contractor_field_ops');
  assert.deepEqual(sanitizedItem.roles, ['super_admin', 'leader']);

  // Legacy doc missing installer_mgmt gets auto-injected cleanly without duplicates
  const normalizedDoc = normalizeNavigationDoc({
    ...DEFAULT_NAVIGATION_DOC,
    submenuItems: DEFAULT_NAVIGATION_DOC.submenuItems.filter(s => s.id !== 'installer_mgmt')
  });
  const injectedMatches = normalizedDoc.submenuItems.filter(s => s.id === 'installer_mgmt');
  assert.equal(injectedMatches.length, 1);
  assert.equal(injectedMatches[0].label, 'Management Installer');
  assert.equal(injectedMatches[0].categoryId, 'contractor_field_ops');

  // normalizeNavigationConfig injects/normalizes installer_mgmt as well
  const normNavCfg = normalizeNavigationConfig({
    ...DEFAULT_NAVIGATION_CONFIG,
    submenuItems: DEFAULT_NAVIGATION_CONFIG.submenuItems.filter(s => s.id !== 'installer_mgmt')
  });
  const normCfgItem = normNavCfg.submenuItems.find(s => s.id === 'installer_mgmt');
  assert.ok(normCfgItem);
  assert.equal(normCfgItem.name, 'Management Installer');
  assert.equal(normCfgItem.categoryId, 'contractor_field_ops');

  // Sidebar builder places Management Installer inside WORKSPACE -> Contractor & Field Operations
  const workspace = buildFloatingSidebarWorkspace(
    DEFAULT_NAVIGATION_DOC.standaloneMenus,
    DEFAULT_NAVIGATION_DOC.categories.map(c => ({
      ...c,
      submenus: DEFAULT_NAVIGATION_DOC.submenuItems.filter(s => s.categoryId === c.id)
    }))
  );
  const contractorCat = workspace.workspaceCategories.find(c => c.id === 'contractor_field_ops');
  assert.ok(contractorCat);
  assert.equal(
    contractorCat.submenus.some(s => s.id === 'installer_mgmt' && s.label === 'Management Installer'),
    true
  );

  // Notification navigation check
  assert.equal(canRoleNavigateToTab('super_admin', 'installer_mgmt'), true);
  assert.equal(canRoleNavigateToTab('leader', 'installer_mgmt'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'installer_mgmt'), false);
  assert.equal(canRoleNavigateToTab('installer', 'installer_mgmt'), false);
});

test('HTTP RBAC enforcement separates Management User (Superadmin non-Installer) and Management Installer (Leader registration + scope)', async () => {
  const seedUsers = [
    {
      id: 'sa_1',
      name: 'Super Admin One',
      username: 'superadmin_test',
      email: 'sa@morajaws.id',
      role: 'super_admin',
      active: true,
      is_deleted: false,
      session_version: 1,
      payload: {}
    },
    {
      id: 'dp_1',
      name: 'Dispatch One',
      username: 'dispatch_test',
      email: 'dp@morajaws.id',
      role: 'dispatch',
      active: true,
      is_deleted: false,
      session_version: 1,
      payload: {}
    },
    {
      id: 'ld_alpha',
      name: 'Leader Alpha',
      username: 'leader_alpha',
      email: 'ld.alpha@morajaws.id',
      role: 'leader',
      contractor: 'PT Alpha Mitra',
      contractor_id: 'ctr_alpha',
      area: 'Jakarta Selatan',
      active: true,
      is_deleted: false,
      session_version: 1,
      payload: {}
    },
    {
      id: 'inst_alpha_1',
      name: 'Installer Alpha Existing',
      username: 'inst_alpha_1',
      email: 'inst.alpha1@morajaws.id',
      phone: '0811111111',
      role: 'installer',
      contractor: 'PT Alpha Mitra',
      contractor_id: 'ctr_alpha',
      area: 'Jakarta Selatan',
      active: true,
      is_deleted: false,
      session_version: 1,
      payload: {}
    },
    {
      id: 'inst_beta_1',
      name: 'Installer Beta Existing',
      username: 'inst_beta_1',
      email: 'inst.beta1@morajaws.id',
      phone: '0822222222',
      role: 'installer',
      contractor: 'PT Beta Mitra',
      contractor_id: 'ctr_beta',
      area: 'Bekasi',
      active: true,
      is_deleted: false,
      session_version: 1,
      payload: {}
    }
  ];

  const seedContractors = [
    {
      id: 'ctr_alpha',
      name: 'PT Alpha Mitra',
      code: 'ALP',
      coverage_areas: ['Jakarta Selatan', 'Depok'],
      active: true,
      is_archived: false
    },
    {
      id: 'ctr_beta',
      name: 'PT Beta Mitra',
      code: 'BET',
      coverage_areas: ['Bekasi'],
      active: true,
      is_archived: false
    }
  ];

  const mockDb = createUsersAndContractorsMockSupabase({
    users: seedUsers,
    contractors: seedContractors
  });
  setSupabaseBackendClientForTesting(mockDb.client);

  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

  const saToken = registerTestSession({
    id: 'sa_1',
    username: 'superadmin_test',
    name: 'Super Admin One',
    role: 'super_admin'
  });
  const dpToken = registerTestSession({
    id: 'dp_1',
    username: 'dispatch_test',
    name: 'Dispatch One',
    role: 'dispatch'
  });
  const leaderAlphaToken = registerTestSession({
    id: 'ld_alpha',
    username: 'leader_alpha',
    name: 'Leader Alpha',
    role: 'leader',
    contractor: 'PT Alpha Mitra',
    contractorId: 'ctr_alpha',
    area: 'Jakarta Selatan'
  });
  const installerToken = registerTestSession({
    id: 'inst_alpha_1',
    username: 'inst_alpha_1',
    name: 'Installer Alpha Existing',
    role: 'installer',
    contractor: 'PT Alpha Mitra',
    contractorId: 'ctr_alpha',
    area: 'Jakarta Selatan'
  });
  const instBetaToken = registerTestSession({
    id: 'inst_beta_1',
    username: 'inst_beta_1',
    name: 'Installer Beta Existing',
    role: 'installer',
    contractor: 'PT Beta Mitra',
    contractorId: 'ctr_beta',
    area: 'Bekasi'
  });

  try {
    // 1. Superadmin creates non-installer dispatch user -> 201
    const createDispatchRes = await httpJson(server, 'POST', '/api/admin/users', saToken, {
      name: 'Dispatcher Baru',
      username: 'dp_baru',
      email: 'dp.baru@morajaws.id',
      role: 'dispatch',
      password: 'Mj7x!9qZ'
    });
    assert.equal(createDispatchRes.status, 201);
    assert.equal(createDispatchRes.json?.success, true);

    // 2. Superadmin blocked from creating installer on ALL endpoints -> 403
    for (const [method, endpoint] of [
      ['POST', '/api/admin/users'],
      ['POST', '/api/users'],
      ['POST', '/api/supabase/users'],
      ['POST', '/api/installers']
    ] as const) {
      const blocked = await httpJson(server, method, endpoint, saToken, {
        name: 'Blocked SA Installer',
        username: `blocked_sa_${endpoint.replace(/\W+/g, '_')}`,
        email: `blocked_${endpoint.replace(/\W+/g, '_')}@morajaws.id`,
        phone: '08123456789',
        role: 'installer',
        contractor: 'PT Alpha Mitra',
        contractorId: 'ctr_alpha',
        area: 'Jakarta Selatan',
        password: 'Mj7x!9qZ'
      });
      assert.equal(blocked.status, 403, `Expected 403 on ${method} ${endpoint} for super_admin creating installer`);
      assert.equal(blocked.json?.success, false);
    }

    // 3. Superadmin cannot convert an existing non-installer account into installer -> 403
    const convertRes = await httpJson(server, 'PUT', '/api/admin/users/dp_1', saToken, {
      role: 'installer',
      contractor: 'PT Alpha Mitra',
      area: 'Jakarta Selatan'
    });
    assert.equal(convertRes.status, 403);

    // 4. Superadmin CAN update existing Installer & issue single-use reset token -> 200
    const saEditInstRes = await httpJson(server, 'PATCH', '/api/installers/inst_alpha_1', saToken, {
      phone: '0811119999'
    });
    assert.equal(saEditInstRes.status, 200);
    assert.equal(saEditInstRes.json?.installer?.phone, '0811119999');

    const saResetTokRes = await httpJson(server, 'POST', '/api/admin/users/inst_alpha_1/issue-reset-token', saToken, {
      ttlHours: 24
    });
    assert.equal(saResetTokRes.status, 200);
    assert.ok(saResetTokRes.json?.oneTimeToken);

    // 5. Leader registers new Installer within own contractor & area scope via POST /api/installers -> 201
    const leaderCreateRes = await httpJson(server, 'POST', '/api/installers', leaderAlphaToken, {
      name: 'Teknisi Alpha Baru',
      username: 'tek_alpha_baru',
      phone: '081999888777',
      email: 'tek.alpha.baru@morajaws.id',
      area: 'Jakarta Selatan',
      contractor: 'PT Alpha Mitra',
      contractorId: 'ctr_alpha'
    });
    assert.equal(leaderCreateRes.status, 201);
    assert.equal(leaderCreateRes.json?.success, true);
    assert.equal(leaderCreateRes.json?.installer?.role, 'installer');
    assert.equal(leaderCreateRes.json?.installer?.contractor, 'PT Alpha Mitra');
    assert.equal(leaderCreateRes.json?.installer?.area, 'Jakarta Selatan');
    assert.ok(leaderCreateRes.json?.oneTimeToken);

    // 6. Duplicate username / name / email rejected -> 409
    const dupRes = await httpJson(server, 'POST', '/api/installers', leaderAlphaToken, {
      name: 'Teknisi Alpha Duplicate',
      username: 'tek_alpha_baru',
      phone: '081999888778',
      area: 'Jakarta Selatan'
    });
    assert.equal(dupRes.status, 409);

    // 7. Leader blocked from registering Installer for another contractor or area -> 403
    const crossCtrCreate = await httpJson(server, 'POST', '/api/installers', leaderAlphaToken, {
      name: 'Cross Contractor Tech',
      username: 'cross_ctr_tech',
      phone: '081777666555',
      contractor: 'PT Beta Mitra',
      contractorId: 'ctr_beta',
      area: 'Jakarta Selatan'
    });
    assert.equal(crossCtrCreate.status, 403);

    const crossAreaCreate = await httpJson(server, 'POST', '/api/installers', leaderAlphaToken, {
      name: 'Cross Area Tech',
      username: 'cross_area_tech',
      phone: '081777666444',
      contractor: 'PT Alpha Mitra',
      contractorId: 'ctr_alpha',
      area: 'Bekasi'
    });
    assert.equal(crossAreaCreate.status, 403);

    // 8. Leader blocked from creating non-Installer roles
    const nonInstCreate = await httpJson(server, 'POST', '/api/installers', leaderAlphaToken, {
      name: 'Illegal Leader Role',
      username: 'illegal_leader_role',
      phone: '081222333444',
      role: 'dispatch'
    });
    assert.equal(nonInstCreate.status, 403);

    // 9. GET /api/installers scoping
    const leaderListRes = await httpJson(server, 'GET', '/api/installers', leaderAlphaToken);
    assert.equal(leaderListRes.status, 200);
    const leaderIds = (leaderListRes.json?.installers || []).map((u: any) => u.id);
    assert.equal(leaderIds.includes('inst_alpha_1'), true);
    assert.equal(leaderIds.includes('inst_beta_1'), false);

    const saListRes = await httpJson(server, 'GET', '/api/installers', saToken);
    assert.equal(saListRes.status, 200);
    const saIds = (saListRes.json?.installers || []).map((u: any) => u.id);
    assert.equal(saIds.includes('inst_alpha_1'), true);
    assert.equal(saIds.includes('inst_beta_1'), true);

    const dpListRes = await httpJson(server, 'GET', '/api/installers', dpToken);
    assert.equal(dpListRes.status, 403);

    // Active installer receives 403 Forbidden; revoked installer session receives 401 Unauthorized
    const activeInstListRes = await httpJson(server, 'GET', '/api/installers', instBetaToken);
    assert.equal(activeInstListRes.status, 403);

    const revokedInstListRes = await httpJson(server, 'GET', '/api/installers', installerToken);
    assert.equal(revokedInstListRes.status, 401);

    // 10. Leader can update own scoped installer, blocked from cross-contractor installer
    const leaderEditOwn = await httpJson(server, 'PATCH', '/api/installers/inst_alpha_1', leaderAlphaToken, {
      phone: '0811117777'
    });
    assert.equal(leaderEditOwn.status, 200);
    assert.equal(leaderEditOwn.json?.installer?.phone, '0811117777');

    const leaderEditBeta = await httpJson(server, 'PATCH', '/api/installers/inst_beta_1', leaderAlphaToken, {
      phone: '0899999999'
    });
    assert.equal(leaderEditBeta.status, 403);

    // Leader blocked from resetting installer password directly
    const leaderResetPwd = await httpJson(server, 'POST', '/api/auth/admin/reset-password', leaderAlphaToken, {
      targetUserId: 'inst_alpha_1',
      newPassword: 'Mj7x!9qZ',
      confirmPassword: 'Mj7x!9qZ'
    });
    assert.equal(leaderResetPwd.status, 403);
  } finally {
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
