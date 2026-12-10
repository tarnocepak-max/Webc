import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Folder } from 'lucide-react';

import {
  createExpressApp,
  SERVER_SESSIONS
} from '../server.ts';
import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  DEFAULT_LEADER_QUOTA_CONFIG,
  fetchLeaderTechnicianCapacity,
  resolveLeaderQuotaAccess,
  type TechnicianCapacitySummary
} from '../src/services/leaderQuotaService.ts';
import { LeaderQuotaSidebar } from '../src/components/portals/LeaderQuotaSidebar.tsx';
import { LeaderTwoStepReassignModal } from '../src/components/portals/LeaderTwoStepReassignModal.tsx';
import {
  DEFAULT_NAVIGATION_DOC,
  DEFAULT_SUBMENU_ITEMS
} from '../src/constants/defaultConfig.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import { normalizeNavigationDoc, sanitizeNavCategories, sanitizeSubmenuItems } from '../src/utils/navigationDocSanitizer.ts';
import { normalizeNavigationConfig } from '../src/services/navigationService.ts';
import {
  applyRoleNavigationLayout,
  buildRoleNavigationWorkspace
} from '../src/constants/roleNavigationLayout.ts';
import { AccordionNavigation } from '../src/components/layout/sidebar/AccordionNavigation.tsx';
import { StandaloneMenuItem } from '../src/components/layout/sidebar/StandaloneMenuItem.tsx';
import { DEFAULT_ROLE_PERMISSIONS, canAccessVerificationDesk } from '../src/services/authService.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';
import type { NavigationConfigDoc, Ticket, User, UserRole } from '../src/types/index.ts';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function createStage4MockSupabase() {
  const appSettings = new Map<string, any>([
    [
      'leader_quota_config_pt_fiberindo_mitra',
      {
        setting_key: 'leader_quota_config_pt_fiberindo_mitra',
        setting_value: {
          contractorName: 'PT Fiberindo Mitra',
          defaultMaxDailyQuota: 6,
          enforceStrictLimit: true,
          customInstallerLimits: { 'Installer Satu': 7 }
        },
        version: 3,
        updated_by: 'superadmin',
        updated_at: '2026-12-01T01:00:00.000Z'
      }
    ],
    [
      'leader_quota_config_pt_kompetitor',
      {
        setting_key: 'leader_quota_config_pt_kompetitor',
        setting_value: {
          contractorName: 'PT Kompetitor',
          defaultMaxDailyQuota: 9,
          enforceStrictLimit: false,
          customInstallerLimits: {}
        },
        version: 2,
        updated_by: 'superadmin',
        updated_at: '2026-12-01T01:00:00.000Z'
      }
    ],
    [
      'leader_quota_config_default',
      {
        setting_key: 'leader_quota_config_default',
        setting_value: {
          contractorName: 'default',
          defaultMaxDailyQuota: 12,
          enforceStrictLimit: false,
          customInstallerLimits: {}
        },
        version: 1,
        updated_by: 'superadmin',
        updated_at: '2026-12-01T01:00:00.000Z'
      }
    ]
  ]);

  const users = [
    {
      id: 'usr_super_1',
      name: 'Super Admin MoraJaws',
      username: 'superadmin',
      role: 'super_admin',
      contractor: null,
      active: true,
      is_deleted: false,
      session_version: 1
    },
    {
      id: 'usr_dispatch_1',
      name: 'Dispatch Ops',
      username: 'dispatch_ops',
      role: 'dispatch',
      contractor: null,
      active: true,
      is_deleted: false,
      session_version: 1
    },
    {
      id: 'usr_leader_valid',
      name: 'Leader Mitra Valid',
      username: 'leader_valid',
      role: 'leader',
      contractor: 'PT Fiberindo Mitra',
      contractor_id: 'ctr_fm_01',
      area: 'Bandung 02',
      active: true,
      is_deleted: false,
      session_version: 1
    },
    {
      id: 'usr_leader_null',
      name: 'Leader Null Contractor',
      username: 'leader_null',
      role: 'leader',
      contractor: null,
      contractor_id: null,
      area: 'Bandung 02',
      active: true,
      is_deleted: false,
      session_version: 1
    },
    {
      id: 'usr_leader_empty',
      name: 'Leader Empty Contractor',
      username: 'leader_empty',
      role: 'leader',
      contractor: '',
      contractor_id: null,
      area: 'Bandung 02',
      active: true,
      is_deleted: false,
      session_version: 1
    },
    {
      id: 'usr_leader_ws',
      name: 'Leader Whitespace Contractor',
      username: 'leader_ws',
      role: 'leader',
      contractor: '   \t  ',
      contractor_id: null,
      area: 'Bandung 02',
      active: true,
      is_deleted: false,
      session_version: 1
    },
    {
      id: 'usr_installer_1',
      name: 'Installer Satu',
      username: 'inst_1',
      role: 'installer',
      contractor: 'PT Fiberindo Mitra',
      contractor_id: 'ctr_fm_01',
      area: 'Bandung 02',
      active: true,
      is_deleted: false,
      session_version: 1
    }
  ];

  const client: any = {
    from: (table: string) => {
      if (table === 'users') {
        return {
          select: () => {
            const filters: Array<[string, any]> = [];
            const builder: any = {
              eq: (col: string, val: any) => {
                filters.push([col, val]);
                return builder;
              },
              or: () => builder,
              order: () => builder,
              limit: () => builder,
              single: async () => {
                const matched = users.filter(u => filters.every(([c, v]) => (u as any)[c] === v));
                return {
                  data: matched[0] ? { ...matched[0] } : null,
                  error: matched[0] ? null : { code: 'PGRST116', message: 'Not found' }
                };
              },
              maybeSingle: async () => {
                const matched = users.filter(u => filters.every(([c, v]) => (u as any)[c] === v));
                return { data: matched[0] ? { ...matched[0] } : null, error: null };
              },
              then: (resolve: (v: any) => any) => {
                const matched = users.filter(u => filters.every(([c, v]) => (u as any)[c] === v));
                return Promise.resolve({ data: matched.map(u => ({ ...u })), error: null }).then(resolve);
              }
            };
            return builder;
          }
        };
      }

      if (table === 'app_settings') {
        return {
          select: () => {
            let keyFilter = '';
            const builder: any = {
              eq: (col: string, val: any) => {
                if (col === 'setting_key') keyFilter = String(val);
                return builder;
              },
              maybeSingle: async () => {
                const row = appSettings.get(keyFilter) || null;
                return { data: row ? { ...row } : null, error: null };
              },
              then: (resolve: (v: any) => any) => {
                const rows = keyFilter
                  ? appSettings.has(keyFilter)
                    ? [{ ...appSettings.get(keyFilter) }]
                    : []
                  : Array.from(appSettings.values());
                return Promise.resolve({ data: rows, error: null }).then(resolve);
              }
            };
            return builder;
          },
          upsert: (rows: any[]) => ({
            select: () => ({
              maybeSingle: async () => {
                const row = rows[0];
                const saved = { ...row, created_at: new Date().toISOString() };
                appSettings.set(row.setting_key, saved);
                return { data: { ...saved }, error: null };
              }
            })
          })
        };
      }

      if (table === 'app_setting_versions' || table === 'audit_logs') {
        return {
          insert: (rows: any[]) => ({
            select: () => ({
              maybeSingle: async () => ({ data: rows[0] || null, error: null })
            }),
            then: (resolve: (v: any) => any) => Promise.resolve({ data: rows, error: null }).then(resolve)
          }),
          select: () => Promise.resolve({ data: [], error: null })
        };
      }

      return {
        select: () => {
          const builder: any = {
            eq: () => builder,
            or: () => builder,
            order: () => builder,
            limit: () => builder,
            single: async () => ({ data: null, error: { code: 'PGRST116', message: 'Not found' } }),
            maybeSingle: async () => ({ data: null, error: null }),
            then: (resolve: (v: any) => any) => Promise.resolve({ data: [], error: null }).then(resolve)
          };
          return builder;
        }
      };
    }
  };

  return { client, appSettings };
}

function projectSidebarForRole(
  doc: NavigationConfigDoc,
  role: UserRole,
  overridePermissions?: string[]
) {
  if (role === 'installer') {
    return buildRoleNavigationWorkspace([], [], role);
  }
  const permSet = new Set(overridePermissions ?? DEFAULT_ROLE_PERMISSIONS[role] ?? []);
  const hasPerm = (p: string) => permSet.has(p as any);

  const canAccessMenuId = (menuId: string): boolean => {
    if (menuId === 'tickets') return ['super_admin', 'dispatch'].includes(role);
    if (menuId === 'verification_desk') return canAccessVerificationDesk(role, hasPerm as any);
    if (menuId === 'overdue_wo') return ['super_admin', 'dispatch', 'leader'].includes(role);
    if (menuId === 'quota_settings') return role === 'super_admin' || role === 'leader';
    if (menuId === 'staff_attendance' || menuId === 'login_logs') return role === 'super_admin';
    if (menuId === 'staff_leave_schedule') return ['super_admin', 'dispatch', 'leader'].includes(role);
    if (menuId === 'installer_mgmt') return role === 'super_admin' || role === 'leader';
    if (menuId === 'database_management' || menuId === 'data_deletion') {
      return role === 'super_admin' || (role === 'dispatch' && hasPerm('delete_wo_data'));
    }
    if (role === 'super_admin') return true;
    const permMap: Record<string, string> = {
      audit_logs: 'view_audit_logs',
      templates: 'manage_whatsapp_templates',
      database_management: 'database_management',
      ui_builder: 'ui_configuration',
      users: 'manage_users',
      import: 'import_data',
      import_excel: 'import_data',
      droplist_management: 'setting_droplist',
      setting_droplist: 'setting_droplist',
      system_health: 'system_health'
    };
    const reqPerm = permMap[menuId];
    return reqPerm ? hasPerm(reqPerm) : true;
  };

  const standalone = (doc.standaloneMenus || []).filter(item => {
    if (!item || item.visible === false) return false;
    if (item.id === 'login_logs' && role !== 'super_admin') return false;
    if (item.id === 'quota_settings' && role !== 'super_admin' && role !== 'leader') return false;
    if (item.id === 'templates' && role !== 'super_admin' && role !== 'dispatch') return false;
    if (item.id === 'database_management') return canAccessMenuId('database_management');
    if (Array.isArray(item.roles) && item.roles.length > 0 && !item.roles.includes(role)) return false;
    return canAccessMenuId(item.id);
  });

  const isDispatchOrLeader = role === 'dispatch' || role === 'leader';
  const categories = (doc.categories || [])
    .filter(cat => {
      if (!cat || cat.isActive === false) return false;
      const catId = String(cat.id || '').toLowerCase();
      const catName = String(cat.name || '').toLowerCase();
      if (isDispatchOrLeader && (catId === 'cat_installer' || catId === 'installer' || catName.includes('installer'))) {
        return false;
      }
      if (
        role === 'leader' &&
        (catId === 'menu_tambahan' ||
          catId === 'cat_tambahan' ||
          catId === 'system_admin' ||
          catId.includes('setting') ||
          catName.includes('setting') ||
          catName.includes('menu tambahan') ||
          catName === 'setup')
      ) {
        return false;
      }
      return true;
    })
    .map(cat => ({
      ...cat,
      submenus: (doc.submenuItems || []).filter(sub => {
        if (!sub || sub.categoryId !== cat.id || sub.visible === false) return false;
        const subId = String(sub.id || '');
        if (
          role === 'leader' &&
          (subId === 'report_installer' ||
            subId === 'offline_sync' ||
            subId === 'setup' ||
            subId === 'nav_config' ||
            subId === 'ui_builder' ||
            subId === 'management_role' ||
            subId === 'droplist_management' ||
            subId === 'setting_droplist' ||
            subId === 'sound_settings' ||
            (subId !== 'quota_settings' && subId.includes('setting')))
        ) {
          return false;
        }
        if (subId === 'login_logs' && role !== 'super_admin') return false;
        if (subId === 'quota_settings' && role !== 'super_admin' && role !== 'leader') return false;
        if (subId === 'templates' && role !== 'super_admin' && role !== 'dispatch') return false;
        if (subId === 'database_management') return canAccessMenuId('database_management');
        if (Array.isArray(sub.roles) && sub.roles.length > 0 && !sub.roles.includes(role)) return false;
        return canAccessMenuId(subId);
      })
    }))
    .filter(cat => cat.submenus.length > 0);

  return buildRoleNavigationWorkspace(standalone, categories, role);
}

// ============================================================================
// 1. BACKEND QUOTA SECURITY (STAGE 1 + STAGE 4)
// ============================================================================
test('Stage 4 Backend Quota: Leader bound to req.user.contractor, fail-closed on null/empty/whitespace, ignores ?contractor= overrides, Superadmin & RBAC preserved', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://mock-project.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock_service_role_key_for_test';

  const mock = createStage4MockSupabase();
  setSupabaseBackendClientForTesting(mock.client);
  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();

  SERVER_SESSIONS.push(
    {
      sessionId: 's_sa',
      token: 't_sa',
      userId: 'usr_super_1',
      username: 'superadmin',
      name: 'Super Admin MoraJaws',
      role: 'super_admin',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'TestSuite',
      deviceType: 'desktop'
    },
    {
      sessionId: 's_disp',
      token: 't_disp',
      userId: 'usr_dispatch_1',
      username: 'dispatch_ops',
      name: 'Dispatch Ops',
      role: 'dispatch',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'TestSuite',
      deviceType: 'desktop'
    },
    {
      sessionId: 's_lead_valid',
      token: 't_lead_valid',
      userId: 'usr_leader_valid',
      username: 'leader_valid',
      name: 'Leader Mitra Valid',
      role: 'leader',
      contractor: 'PT Fiberindo Mitra',
      contractorId: 'ctr_fm_01',
      area: 'Bandung 02',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'TestSuite',
      deviceType: 'desktop'
    },
    {
      sessionId: 's_lead_null',
      token: 't_lead_null',
      userId: 'usr_leader_null',
      username: 'leader_null',
      name: 'Leader Null Contractor',
      role: 'leader',
      contractor: undefined,
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'TestSuite',
      deviceType: 'desktop'
    },
    {
      sessionId: 's_lead_empty',
      token: 't_lead_empty',
      userId: 'usr_leader_empty',
      username: 'leader_empty',
      name: 'Leader Empty Contractor',
      role: 'leader',
      contractor: '',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'TestSuite',
      deviceType: 'desktop'
    },
    {
      sessionId: 's_lead_ws',
      token: 't_lead_ws',
      userId: 'usr_leader_ws',
      username: 'leader_ws',
      name: 'Leader Whitespace Contractor',
      role: 'leader',
      contractor: '   \t  ',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'TestSuite',
      deviceType: 'desktop'
    },
    {
      sessionId: 's_inst',
      token: 't_inst',
      userId: 'usr_installer_1',
      username: 'inst_1',
      name: 'Installer Satu',
      role: 'installer',
      contractor: 'PT Fiberindo Mitra',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'TestSuite',
      deviceType: 'mobile'
    }
  );

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Leader with valid contractor -> 200 readOnly scoped to own contractor
    const rValid = await fetch(`${baseUrl}/api/leader/technician-capacity`, {
      headers: { Authorization: 'Bearer t_lead_valid' }
    });
    assert.equal(rValid.status, 200);
    const jValid = await rValid.json();
    assert.equal(jValid.success, true);
    assert.equal(jValid.readOnly, true);
    assert.equal(jValid.config.contractorName, 'PT Fiberindo Mitra');
    assert.equal(jValid.config.defaultMaxDailyQuota, 6);
    assert.equal(jValid.key, 'leader_quota_config_pt_fiberindo_mitra');

    // 2. Leader sending different contractor query param -> query ignored, still PT Fiberindo Mitra
    const rCross = await fetch(`${baseUrl}/api/leader/technician-capacity?contractor=${encodeURIComponent('PT Kompetitor')}`, {
      headers: { Authorization: 'Bearer t_lead_valid' }
    });
    assert.equal(rCross.status, 200);
    const jCross = await rCross.json();
    assert.equal(jCross.config.contractorName, 'PT Fiberindo Mitra');
    assert.equal(jCross.config.defaultMaxDailyQuota, 6);
    assert.equal(jCross.key, 'leader_quota_config_pt_fiberindo_mitra');

    // 3. Leader sending ?contractor=default -> query ignored, never returns default config (12)
    const rQueryDefault = await fetch(`${baseUrl}/api/leader/technician-capacity?contractor=default`, {
      headers: { Authorization: 'Bearer t_lead_valid' }
    });
    assert.equal(rQueryDefault.status, 200);
    const jQueryDefault = await rQueryDefault.json();
    assert.equal(jQueryDefault.config.contractorName, 'PT Fiberindo Mitra');
    assert.equal(jQueryDefault.config.defaultMaxDailyQuota, 6);

    // 4. Leader without contractor (null / empty) or whitespace -> 403 fail-closed even with ?contractor=
    for (const [label, tok] of [
      ['null', 't_lead_null'],
      ['empty', 't_lead_empty'],
      ['whitespace', 't_lead_ws']
    ] as const) {
      for (const qs of ['', '?contractor=PT%20Fiberindo%20Mitra', '?contractor=default']) {
        const res = await fetch(`${baseUrl}/api/leader/technician-capacity${qs}`, {
          headers: { Authorization: `Bearer ${tok}` }
        });
        assert.equal(res.status, 403, `Expected 403 for leader (${label}) with qs="${qs}"`);
        const json = await res.json();
        assert.equal(json.success, false);
        assert.equal(json.code, 'LEADER_CONTRACTOR_REQUIRED');
        assert.equal(json.config, undefined);
      }
    }

    // 5. Superadmin reads requested contractor and falls back to 'default' when none provided (existing behavior)
    const rSaKomp = await fetch(`${baseUrl}/api/leader/technician-capacity?contractor=${encodeURIComponent('PT Kompetitor')}`, {
      headers: { Authorization: 'Bearer t_sa' }
    });
    assert.equal(rSaKomp.status, 200);
    const jSaKomp = await rSaKomp.json();
    assert.equal(jSaKomp.config.contractorName, 'PT Kompetitor');
    assert.equal(jSaKomp.config.defaultMaxDailyQuota, 9);

    const rSaDef = await fetch(`${baseUrl}/api/leader/technician-capacity`, {
      headers: { Authorization: 'Bearer t_sa' }
    });
    assert.equal(rSaDef.status, 200);
    const jSaDef = await rSaDef.json();
    assert.equal(jSaDef.config.contractorName, 'default');
    assert.equal(jSaDef.config.defaultMaxDailyQuota, 12);

    // 6. Dispatch & Installer rejected on GET /api/leader/technician-capacity
    for (const [roleLabel, tok] of [
      ['dispatch', 't_disp'],
      ['installer', 't_inst']
    ] as const) {
      const res = await fetch(`${baseUrl}/api/leader/technician-capacity?contractor=PT%20Fiberindo%20Mitra`, {
        headers: { Authorization: `Bearer ${tok}` }
      });
      assert.equal(res.status, 403, `Expected 403 for ${roleLabel}`);
      const json = await res.json();
      assert.equal(json.code, 'FORBIDDEN');
    }

    // 7. Leader rejected on GET & PUT /api/leader/quota-config; persisted quota stays untouched
    const getCfgRes = await fetch(`${baseUrl}/api/leader/quota-config?contractor=PT%20Fiberindo%20Mitra`, {
      headers: { Authorization: 'Bearer t_lead_valid' }
    });
    assert.equal(getCfgRes.status, 403);
    assert.equal((await getCfgRes.json()).code, 'FORBIDDEN_SUPERADMIN_ONLY');

    const putCfgRes = await fetch(`${baseUrl}/api/leader/quota-config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer t_lead_valid'
      },
      body: JSON.stringify({
        contractorName: 'PT Fiberindo Mitra',
        defaultMaxDailyQuota: 1,
        enforceStrictLimit: false
      })
    });
    assert.equal(putCfgRes.status, 403);
    assert.equal((await putCfgRes.json()).code, 'FORBIDDEN_SUPERADMIN_ONLY');
    assert.equal(
      mock.appSettings.get('leader_quota_config_pt_fiberindo_mitra').setting_value.defaultMaxDailyQuota,
      6
    );
  } finally {
    if (typeof (server as any).closeAllConnections === 'function') {
      (server as any).closeAllConnections();
    }
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});

// ============================================================================
// 2. FRONTEND QUOTA BEHAVIOR (STAGE 1 + STAGE 4)
// ============================================================================
test('Stage 4 Frontend Quota: resolveLeaderQuotaAccess & fetchLeaderTechnicianCapacity never fallback to default, reject unbound Leader, and propagate rejection cleanly', async () => {
  // Access resolution checks
  const validLeader = resolveLeaderQuotaAccess({ role: 'leader', contractor: '  PT Fiberindo Mitra  ' }, 'PT Kompetitor');
  assert.equal(validLeader.canFetch, true);
  assert.equal(validLeader.contractorScope, 'PT Fiberindo Mitra');
  assert.equal(validLeader.sendQueryContractor, false);
  assert.equal(validLeader.unavailableReason, null);

  for (const emptyVal of [undefined, null, '', '   \t ']) {
    const res = resolveLeaderQuotaAccess({ role: 'leader', contractor: emptyVal as any }, 'PT Kompetitor');
    assert.equal(res.canFetch, false);
    assert.equal(res.contractorScope, '');
    assert.equal(res.sendQueryContractor, false);
    assert.ok(res.unavailableReason && res.unavailableReason.length > 10);
  }

  const saSelected = resolveLeaderQuotaAccess({ role: 'super_admin', contractor: '' }, 'PT Kompetitor');
  assert.equal(saSelected.canFetch, true);
  assert.equal(saSelected.contractorScope, 'PT Kompetitor');
  assert.equal(saSelected.sendQueryContractor, true);

  assert.equal(resolveLeaderQuotaAccess({ role: 'dispatch', contractor: 'PT A' }).canFetch, false);
  assert.equal(resolveLeaderQuotaAccess({ role: 'installer', contractor: 'PT A' }).canFetch, false);
  assert.equal(resolveLeaderQuotaAccess(null).canFetch, false);

  // Runtime fetchLeaderTechnicianCapacity behavior with mocked fetch & storage
  const prevFetch = globalThis.fetch;
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const requestedUrls: string[] = [];

  const mockStorage = {
    getItem: (k: string) => (k === 'morajaws_auth_session' ? JSON.stringify({ token: 'fake_tok' }) : null),
    setItem: () => {},
    removeItem: () => {}
  };
  (globalThis as any).window = { localStorage: mockStorage };
  (globalThis as any).localStorage = mockStorage;

  try {
    globalThis.fetch = (async (input: any) => {
      requestedUrls.push(String(input));
      return new Response(
        JSON.stringify({
          success: false,
          code: 'LEADER_CONTRACTOR_REQUIRED',
          error: 'Identitas kontraktor akun Leader belum terikat.'
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const failedRes = await fetchLeaderTechnicianCapacity();
    assert.equal(requestedUrls.length, 1);
    assert.equal(requestedUrls[0], '/api/leader/technician-capacity');
    assert.equal(failedRes.success, false);
    assert.equal(failedRes.status, 403);
    assert.equal(failedRes.code, 'LEADER_CONTRACTOR_REQUIRED');
    assert.equal(failedRes.readOnly, true);
    assert.equal(failedRes.config.contractorName, '');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = prevWindow;
    if (prevLocalStorage === undefined) delete (globalThis as any).localStorage;
    else (globalThis as any).localStorage = prevLocalStorage;
  }
});

test('Stage 4 Frontend Quota UI: LeaderQuotaSidebar & LeaderTwoStepReassignModal render unavailable state without fake defaults and all callers obey resolveLeaderQuotaAccess', () => {
  const sampleInstaller: User = {
    id: 'inst_1',
    name: 'Installer Satu',
    username: 'inst_1',
    role: 'installer',
    contractor: 'PT Fiberindo Mitra',
    area: 'Bandung 02',
    active: true
  };
  const sampleSummary: TechnicianCapacitySummary = {
    installer: sampleInstaller,
    assignedCount: 4,
    completedCount: 1,
    maxLimit: 4,
    hasCustomLimit: false,
    remainingSlots: 0,
    utilizationPct: 100,
    isFull: true,
    liveStatusLabel: 'Standby',
    liveLocationLabel: 'Bandung 02',
    liveTone: 'standby',
    slots: []
  };

  // 1. LeaderQuotaSidebar unavailable rendering
  const unavailableSidebarHtml = renderToStaticMarkup(
    React.createElement(LeaderQuotaSidebar, {
      quotaConfig: { ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' },
      technicians: [sampleSummary],
      auditFeed: [],
      isLeaderRole: true,
      canManageQuota: false,
      isSavingQuota: false,
      isQuotaUnavailable: true,
      quotaUnavailableReason: 'Identitas kontraktor akun Leader belum terikat.',
      selectedCount: 0,
      hasUnassignedTickets: true,
      onToggleStrictEnforcement: () => {},
      onDirectAssignToTechnician: () => {},
      onSelectTicket: () => {},
      onOpenAllAuditTrail: () => {},
      onSelectTechnicianFilter: () => {}
    })
  );
  assert.ok(unavailableSidebarHtml.includes('data-testid="leader-sidebar-quota-unavailable-badge"'));
  assert.ok(unavailableSidebarHtml.includes('data-testid="leader-sidebar-quota-unavailable"'));
  assert.ok(unavailableSidebarHtml.includes('Identitas kontraktor akun Leader belum terikat.'));
  assert.equal(unavailableSidebarHtml.includes('Strict Enforced'), false);
  assert.equal(unavailableSidebarHtml.includes('Tiket/Teknisi/Hari'), false);
  assert.equal(unavailableSidebarHtml.includes('<select'), false);

  // 2. LeaderTwoStepReassignModal unavailable rendering & non-locking behavior when backend quota unavailable
  const sampleTicket: Ticket = {
    id: 'wo_1',
    woNumber: 'WO-2026-999',
    idCustomer: 'CUST-001',
    date: '2026-12-01',
    ticketCategory: 'IKR',
    customerName: 'Pelanggan Uji',
    customerPhone: '08123456789',
    streetName: 'Jl. Merdeka',
    area: 'Bandung 02',
    slotTime: 'Slot 1 (09:00 - 11:00)',
    contactorName: 'PT Fiberindo Mitra',
    contractorName: 'PT Fiberindo Mitra',
    installerName: 'Teknisi Asal',
    statusWOInstaller: 'Assigned',
    statusWOAgent: 'Pending',
    statusWhatsApp: 'ready',
    isArchived: false,
    createdAt: '2026-12-01T01:00:00.000Z',
    updatedAt: '2026-12-01T01:00:00.000Z'
  };

  const reassignHtml = renderToStaticMarkup(
    React.createElement(LeaderTwoStepReassignModal, {
      isOpen: true,
      onClose: () => {},
      ticket: sampleTicket,
      technicians: [sampleSummary],
      quotaConfig: { ...DEFAULT_LEADER_QUOTA_CONFIG, enforceStrictLimit: true },
      currentUser: {
        id: 'usr_lead',
        name: 'Leader Uji',
        username: 'leader_uji',
        role: 'leader',
        contractor: '',
        active: true
      },
      displayContractor: 'Kontraktor Belum Terikat',
      displayArea: 'Bandung 02',
      isLeaderRole: true,
      isSubmitting: false,
      quotaUnavailableReason: 'Identitas kontraktor akun Leader belum terikat.',
      onConfirmReassign: () => {}
    })
  );
  assert.ok(reassignHtml.includes('data-testid="reassign-quota-unavailable-banner"'));
  assert.ok(reassignHtml.includes('Identitas kontraktor akun Leader belum terikat.'));
  // Candidate button must not be strict-locked when quotaUnavailableReason is active
  assert.equal(reassignHtml.includes('cursor-not-allowed'), false);

  // 3. All 3 frontend quota callers consistently enforce resolveLeaderQuotaAccess and avoid contractorsList[0] / 'default' fallback for Leader
  const leaderPortalSrc = readWorkspaceFile('src/components/portals/LeaderPortal.tsx');
  const commandHubSrc = readWorkspaceFile('src/components/portals/StitchLeaderCommandHub.tsx');
  const overdueSrc = readWorkspaceFile('src/components/tickets/OverdueWorkOrdersView.tsx');

  for (const [name, src] of [
    ['LeaderPortal.tsx', leaderPortalSrc],
    ['StitchLeaderCommandHub.tsx', commandHubSrc],
    ['OverdueWorkOrdersView.tsx', overdueSrc]
  ] as const) {
    assert.match(src, /resolveLeaderQuotaAccess/, `${name} must use resolveLeaderQuotaAccess`);
    assert.match(src, /fetchLeaderTechnicianCapacity\(/, `${name} must call fetchLeaderTechnicianCapacity`);
    assert.doesNotMatch(
      src,
      /fetchLeaderTechnicianCapacity\(\s*currentUser\?\.contractor/,
      `${name} must not pass raw client contractor for Leader`
    );
  }
  assert.doesNotMatch(leaderPortalSrc, /contractorsList\?\.\[0\]\?\.name\s*\|\|\s*'default'/);
  assert.doesNotMatch(commandHubSrc, /contractorsList\?\.\[0\]\?\.name\s*\|\|\s*'default'/);
  assert.doesNotMatch(overdueSrc, /contractorsList\?\.\[0\]\?\.name\s*\|\|\s*'default'/);
});

// ============================================================================
// 3. NAVIGATION COMPATIBILITY: navigation_doc & navigation_config (STAGE 2 + 4)
// ============================================================================
test('Stage 4 Navigation Compatibility: navigation_doc preserves custom categories, submenus moved into custom categories, visible:false, custom labels, order, and SSE payloads', () => {
  const savedDocInput: Partial<NavigationConfigDoc> = {
    navigationVersion: 7,
    categories: [
      ...DEFAULT_NAVIGATION_DOC.categories.map(c =>
        c.id === 'reports_analytics' ? { ...c, isActive: false } : { ...c }
      ),
      {
        id: 'cat_custom_audit',
        name: 'Audit Operasional Kustom',
        icon: 'ShieldCheck',
        order: 2.5,
        isActive: true,
        mode: 'accordion',
        allowMultipleOpen: true
      },
      {
        id: 'cat_custom_hidden',
        name: 'Kategori Tersembunyi',
        icon: 'FolderTree',
        order: 99,
        isActive: false,
        mode: 'accordion',
        allowMultipleOpen: true
      }
    ],
    standaloneMenus: DEFAULT_NAVIGATION_DOC.standaloneMenus.map(m =>
      m.id === 'overdue_wo'
        ? { ...m, visible: false, label: 'Antrean Overdue Custom', order: 6 }
        : { ...m }
    ),
    submenuItems: [
      ...DEFAULT_SUBMENU_ITEMS.map(sub => {
        if (sub.id === 'audit_logs') {
          return {
            ...sub,
            label: 'Log Audit Wilayah (Custom)',
            categoryId: 'cat_custom_audit',
            order: 2,
            roles: ['super_admin', 'leader'] as UserRole[]
          };
        }
        if (sub.id === 'staff_leave_schedule') {
          return { ...sub, visible: false };
        }
        return { ...sub };
      }),
      {
        id: 'custom_vendor_kpi',
        label: 'KPI Vendor Kustom',
        icon: 'Activity',
        categoryId: 'cat_custom_audit',
        order: 1,
        visible: true,
        roles: ['super_admin', 'dispatch', 'leader']
      }
    ]
  };

  // Pass 1 & Pass 2 idempotency (simulating cloud load + SSE update normalization)
  const normalizedPass1 = normalizeNavigationDoc(savedDocInput);
  const normalizedPass2 = normalizeNavigationDoc(normalizedPass1);
  assert.deepEqual(normalizedPass2.categories, normalizedPass1.categories);
  assert.deepEqual(normalizedPass2.standaloneMenus, normalizedPass1.standaloneMenus);
  assert.deepEqual(normalizedPass2.submenuItems, normalizedPass1.submenuItems);

  // Custom category and hidden flags preserved
  const customCat = normalizedPass1.categories.find(c => c.id === 'cat_custom_audit');
  assert.ok(customCat);
  assert.equal(customCat.name, 'Audit Operasional Kustom');
  assert.equal(customCat.order, 2.5);
  assert.equal(customCat.isActive, true);

  const hiddenCustomCat = normalizedPass1.categories.find(c => c.id === 'cat_custom_hidden');
  assert.ok(hiddenCustomCat);
  assert.equal(hiddenCustomCat.isActive, false);

  const hiddenReports = normalizedPass1.categories.find(c => c.id === 'reports_analytics');
  assert.ok(hiddenReports);
  assert.equal(hiddenReports.isActive, false);

  // Moved canonical submenu & custom submenu stay inside cat_custom_audit with custom labels & order
  const movedAudit = normalizedPass1.submenuItems.find(s => s.id === 'audit_logs');
  assert.ok(movedAudit);
  assert.equal(movedAudit.categoryId, 'cat_custom_audit');
  assert.equal(movedAudit.label, 'Log Audit Wilayah (Custom)');
  assert.equal(movedAudit.order, 2);

  const customSub = normalizedPass1.submenuItems.find(s => s.id === 'custom_vendor_kpi');
  assert.ok(customSub);
  assert.equal(customSub.categoryId, 'cat_custom_audit');
  assert.equal(customSub.order, 1);

  // visible: false preserved
  assert.equal(normalizedPass1.standaloneMenus.find(m => m.id === 'overdue_wo')?.visible, false);
  assert.equal(normalizedPass1.standaloneMenus.find(m => m.id === 'overdue_wo')?.label, 'Antrean Overdue Custom');
  assert.equal(normalizedPass1.submenuItems.find(s => s.id === 'staff_leave_schedule')?.visible, false);

  // Cache hydration equivalence (same calls as UIConfigContext init state):
  // sanitizeNavCategories -> validCatIds -> sanitizeSubmenuItems must NOT reset audit_logs back to system_admin
  const cachedCats = sanitizeNavCategories(normalizedPass1.categories);
  const cachedSubs = sanitizeSubmenuItems(
    normalizedPass1.submenuItems,
    new Set(cachedCats.map(c => c.id))
  );
  assert.equal(cachedSubs.find(s => s.id === 'audit_logs')?.categoryId, 'cat_custom_audit');
  assert.equal(cachedSubs.find(s => s.id === 'custom_vendor_kpi')?.categoryId, 'cat_custom_audit');

  // Runtime Sidebar projection respects visible:false and renders custom category with ordered children
  const superAdminWs = projectSidebarForRole(normalizedPass1, 'super_admin');
  assert.equal(superAdminWs.mainMenus.some(m => m.id === 'overdue_wo'), false);
  assert.equal(superAdminWs.workspaceCategories.some(c => c.id === 'cat_custom_hidden'), false);
  assert.equal(superAdminWs.workspaceCategories.some(c => c.id === 'reports_analytics'), false);
  const wsCustomCat = superAdminWs.workspaceCategories.find(c => c.id === 'cat_custom_audit');
  assert.ok(wsCustomCat);
  assert.equal(wsCustomCat.name, 'Audit Operasional Kustom');
  assert.deepEqual(
    wsCustomCat.submenus.map(s => s.id),
    ['custom_vendor_kpi', 'audit_logs']
  );
  assert.equal(
    superAdminWs.workspaceCategories.some(c => c.submenus.some(s => s.id === 'staff_leave_schedule')),
    false
  );
});

test('Stage 4 Navigation Compatibility: navigation_config preserved without reset, isolated keys from navigation_doc, and cloud overrides stale local cache', () => {
  // Saved navigation_config with custom category, custom item, visible:false, and custom label
  const savedNavConfig = {
    navigationVersion: 9,
    categories: [
      ...DEFAULT_NAVIGATION_CONFIG.categories,
      {
        id: 'cat_regional_custom',
        name: 'Operasional Regional',
        icon: 'Building2',
        order: 6,
        visible: true,
        mode: 'accordion'
      }
    ],
    standaloneMenus: DEFAULT_NAVIGATION_CONFIG.standaloneMenus.map(m =>
      m.id === 'overdue_wo' ? { ...m, visible: false, name: 'WO Terlambat' } : m
    ),
    submenuItems: [
      ...DEFAULT_NAVIGATION_CONFIG.submenuItems.map(s =>
        s.id === 'sla_monitoring'
          ? { ...s, name: 'Monitoring SLA Kustom', visible: false }
          : s
      ),
      {
        id: 'regional_briefing',
        name: 'Briefing Regional',
        icon: 'FileText',
        categoryId: 'cat_regional_custom',
        order: 1,
        visible: true,
        roles: ['super_admin', 'dispatch']
      }
    ]
  };

  const normalizedCfg = normalizeNavigationConfig(savedNavConfig);
  assert.equal(normalizedCfg.categories.some(c => c.id === 'cat_regional_custom' && c.name === 'Operasional Regional'), true);
  assert.equal(normalizedCfg.standaloneMenus.find(m => m.id === 'overdue_wo')?.visible, false);
  assert.equal(normalizedCfg.standaloneMenus.find(m => m.id === 'overdue_wo')?.name, 'WO Terlambat');
  assert.equal(normalizedCfg.submenuItems.find(s => s.id === 'sla_monitoring')?.visible, false);
  assert.equal(normalizedCfg.submenuItems.find(s => s.id === 'sla_monitoring')?.name, 'Monitoring SLA Kustom');
  assert.equal(
    normalizedCfg.submenuItems.some(s => s.id === 'regional_briefing' && s.categoryId === 'cat_regional_custom'),
    true
  );

  // Verify two systems do not share Supabase setting_key or localStorage keys and UIConfigContext/App.tsx wire navigation_doc cleanly
  const uiConfigSrc = readWorkspaceFile('src/context/UIConfigContext.tsx');
  const navCtxSrc = readWorkspaceFile('src/context/NavigationContext.tsx');
  const navServiceSrc = readWorkspaceFile('src/services/navigationService.ts');
  const appSrc = readWorkspaceFile('src/App.tsx');
  const setupHubSrc = readWorkspaceFile('src/components/setup/SetupHubView.tsx');

  assert.match(uiConfigSrc, /getGlobalConfig<NavigationConfigDoc>\('navigation_doc'\)/);
  assert.match(uiConfigSrc, /morajaws_nav_categories_v6/);
  assert.match(uiConfigSrc, /DO NOT overwrite confirmed localStorage cache on unconfirmed draft edits/);
  assert.match(uiConfigSrc, /sanitizeSubmenuItems\(parsed,\s*validCatIds\)/);
  assert.match(navCtxSrc, /NAV_STORAGE_KEY\s*=\s*'morajaws_navigation_config_v2'/);
  assert.match(navCtxSrc, /getGlobalConfig<NavigationConfig>\('navigation_config'\)/);
  assert.match(navServiceSrc, /NAV_SETTING_KEY\s*=\s*'navigation_config'/);

  // App uses UIConfigProvider (navigation_doc), not NavigationProvider; SetupHubView uses NavigationConfigView
  assert.match(appSrc, /UIConfigProvider/);
  assert.doesNotMatch(appSrc, /NavigationProvider/);
  assert.match(setupHubSrc, /NavigationConfigView/);
  assert.doesNotMatch(setupHubSrc, /NavigationManagementView/);
});

// ============================================================================
// 4. ROLE LAYOUT, CUSTOM CATEGORIES & RENDERING (STAGE 3 + STAGE 4)
// ============================================================================
test('Stage 4 Role Layout & Accordion/Standalone Rendering: all 4 roles, RBAC gates, custom categories, and menuIds ordering-only rule', () => {
  const baseDoc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  // Add a custom category with 1 visible item and 2 visible items to test Leader/Dispatch/Superadmin projection & SSR
  const docWithCustom: NavigationConfigDoc = normalizeNavigationDoc({
    ...baseDoc,
    categories: [
      ...baseDoc.categories,
      {
        id: 'cat_custom_ops',
        name: 'Operasional Kustom',
        icon: 'FolderTree',
        order: 10,
        isActive: true,
        mode: 'accordion',
        allowMultipleOpen: true
      }
    ],
    submenuItems: [
      ...baseDoc.submenuItems,
      {
        id: 'custom_brief_one',
        label: 'Briefing Satu',
        icon: 'FileText',
        categoryId: 'cat_custom_ops',
        order: 1,
        visible: true,
        roles: ['super_admin', 'dispatch', 'leader']
      },
      {
        id: 'custom_brief_two',
        label: 'Briefing Dua',
        icon: 'Activity',
        categoryId: 'cat_custom_ops',
        order: 2,
        visible: true,
        roles: ['super_admin', 'dispatch']
      }
    ]
  });

  // 1. SUPER_ADMIN: all non-empty groups accordion (even 1-item), login_logs visible
  const saWs = projectSidebarForRole(docWithCustom, 'super_admin');
  assert.equal(saWs.hasSidebar, true);
  assert.equal(saWs.groupRule, 'all_accordion');
  assert.equal(saWs.standaloneWorkspaceItems.length, 0);
  assert.ok(saWs.workspaceCategories.every(c => c.displayMode === 'accordion'));
  assert.equal(
    saWs.workspaceCategories.some(c => c.submenus.some(s => s.id === 'login_logs')),
    true
  );
  const saHtml = renderToStaticMarkup(
    React.createElement(AccordionNavigation, {
      categories: saWs.workspaceCategories as any,
      activeTab: 'dashboard',
      openGroups: { cat_custom_ops: true, system_admin: true },
      isDrawerMode: false,
      onToggleGroup: () => {},
      onItemClick: () => {},
      resolveIcon: () => Folder,
      getBadge: () => null,
      isSubmenuActive: (id, tab) => id === tab
    })
  );
  assert.ok(saHtml.includes('data-group-id="cat_custom_ops" data-nav-mode="accordion"'));
  assert.equal(saHtml.includes('data-nav-mode="standalone"'), false);

  // 2. DISPATCH: without delete_wo_data -> no database_management/database_integrity; custom cat (2 menus) -> accordion
  const dispDefaultWs = projectSidebarForRole(docWithCustom, 'dispatch');
  assert.equal(dispDefaultWs.hasSidebar, true);
  assert.equal(dispDefaultWs.groupRule, 'accordion_min_2');
  assert.equal(dispDefaultWs.workspaceCategories.some(c => c.id === 'database_integrity'), false);
  assert.equal(
    dispDefaultWs.workspaceCategories.some(c => c.submenus.some(s => s.id === 'login_logs' || s.id === 'quota_settings')),
    false
  );
  assert.equal(
    dispDefaultWs.workspaceCategories.find(c => c.id === 'cat_custom_ops')?.displayMode,
    'accordion'
  );

  // Dispatch WITH delete_wo_data -> database_integrity (1 menu) becomes standalone!
  const dispDeleteWs = projectSidebarForRole(docWithCustom, 'dispatch', [
    ...DEFAULT_ROLE_PERMISSIONS.dispatch,
    'delete_wo_data'
  ]);
  const dispDbCat = dispDeleteWs.workspaceCategories.find(c => c.id === 'database_integrity');
  assert.ok(dispDbCat);
  assert.equal(dispDbCat.displayMode, 'standalone');
  assert.deepEqual(
    dispDbCat.submenus.map(s => s.id),
    ['database_management']
  );
  const dispHtml = renderToStaticMarkup(
    React.createElement(AccordionNavigation, {
      categories: dispDeleteWs.workspaceCategories as any,
      activeTab: 'database_management',
      openGroups: {},
      isDrawerMode: false,
      onToggleGroup: () => {},
      onItemClick: () => {},
      resolveIcon: () => Folder,
      getBadge: () => null,
      isSubmenuActive: (id, tab) => id === tab
    })
  );
  assert.ok(dispHtml.includes('data-group-id="database_integrity" data-nav-mode="standalone"'));
  assert.ok(dispHtml.includes('Database Application'));

  // 3. LEADER: leader_team_quota & leader_field_monitoring (>=2 menus) accordion + quota_settings read-only;
  // custom category (1 leader-visible menu) -> standalone! login_logs & database_management excluded
  const leaderWs = projectSidebarForRole(docWithCustom, 'leader');
  assert.equal(leaderWs.hasSidebar, true);
  assert.equal(leaderWs.workspaceCategories.find(c => c.id === 'leader_team_quota')?.displayMode, 'accordion');
  assert.equal(leaderWs.workspaceCategories.find(c => c.id === 'leader_field_monitoring')?.displayMode, 'accordion');
  const leaderCustomCat = leaderWs.workspaceCategories.find(c => c.id === 'cat_custom_ops');
  assert.ok(leaderCustomCat);
  assert.equal(leaderCustomCat.name, 'Operasional Kustom');
  assert.equal(leaderCustomCat.displayMode, 'standalone');
  assert.deepEqual(
    leaderCustomCat.submenus.map(s => s.id),
    ['custom_brief_one']
  );
  assert.equal(
    leaderWs.workspaceCategories.some(c => c.submenus.some(s => s.id === 'login_logs' || s.id === 'database_management')),
    false
  );
  const leaderHtml = renderToStaticMarkup(
    React.createElement(AccordionNavigation, {
      categories: leaderWs.workspaceCategories as any,
      activeTab: 'reassign_wo',
      openGroups: { leader_team_quota: true },
      isDrawerMode: false,
      onToggleGroup: () => {},
      onItemClick: () => {},
      resolveIcon: () => Folder,
      getBadge: () => null,
      isSubmenuActive: (id, tab) => id === tab
    })
  );
  assert.ok(leaderHtml.includes('data-group-id="cat_custom_ops" data-nav-mode="standalone"'));
  assert.ok(leaderHtml.includes('Briefing Satu'));
  assert.ok(leaderHtml.includes('data-group-id="leader_team_quota" data-nav-mode="accordion"'));

  // StandaloneMenuItem direct render works cleanly
  const standaloneHtml = renderToStaticMarkup(
    React.createElement(StandaloneMenuItem, {
      id: 'dashboard',
      label: 'Dashboard Monitoring',
      icon: Folder,
      isActive: true,
      isMiniMode: false,
      isDrawerMode: false,
      badgeInfo: null,
      onClick: () => {}
    })
  );
  assert.ok(standaloneHtml.includes('data-nav-mode="standalone"'));
  assert.ok(standaloneHtml.includes('aria-current="page"'));

  // 4. INSTALLER: isolated with no sidebar
  const instWs = projectSidebarForRole(docWithCustom, 'installer');
  assert.equal(instWs.hasSidebar, false);
  assert.equal(instWs.groupRule, 'isolated_no_sidebar');
  assert.deepEqual(instWs.mainMenus, []);
  assert.deepEqual(instWs.workspaceCategories, []);

  // 5. Prove menuIds ONLY orders within category and does NOT move a menu moved into a custom category
  const movedMenuDoc = normalizeNavigationDoc({
    ...baseDoc,
    categories: [
      ...baseDoc.categories,
      {
        id: 'cat_custom_exec',
        name: 'Eksekutif',
        icon: 'Shield',
        order: 9,
        isActive: true,
        mode: 'accordion',
        allowMultipleOpen: true
      }
    ],
    submenuItems: baseDoc.submenuItems.map(s =>
      s.id === 'contractor_recap' ? { ...s, categoryId: 'cat_custom_exec', order: 1 } : s
    )
  });
  const movedWs = projectSidebarForRole(movedMenuDoc, 'super_admin');
  const execCat = movedWs.workspaceCategories.find(c => c.id === 'cat_custom_exec');
  assert.ok(execCat);
  assert.equal(execCat.submenus.some(s => s.id === 'contractor_recap'), true);
  assert.equal(
    movedWs.workspaceCategories.find(c => c.id === 'contractor_field_ops')?.submenus.some(s => s.id === 'contractor_recap'),
    false
  );

  // 6. applyRoleNavigationLayout never moves across groups even when canonical cat contains custom items
  const layoutMixed = applyRoleNavigationLayout(
    {
      mainMenus: [{ id: 'dashboard', label: 'Dashboard Monitoring', order: 1, visible: true }],
      workspaceCategories: [
        {
          id: 'work_order_ops',
          name: 'Work Order Operations',
          order: 1,
          isActive: true,
          mode: 'accordion',
          submenus: [
            { id: 'custom_extra_wo', label: 'Extra WO', order: 1, visible: true },
            { id: 'report_data_wo', label: 'Report Data WO', order: 2, visible: true },
            { id: 'import', label: 'Import Data WO', order: 3, visible: true }
          ]
        }
      ]
    },
    'super_admin'
  );
  assert.deepEqual(
    layoutMixed.workspaceCategories[0].submenus.map(s => s.id),
    ['import', 'report_data_wo', 'custom_extra_wo']
  );

  // 7. Route, landing page & RBAC gate stability
  assert.equal(canRoleNavigateToTab('super_admin', 'login_logs'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'login_logs'), false);
  assert.equal(canRoleNavigateToTab('leader', 'login_logs'), false);
  assert.equal(canRoleNavigateToTab('installer', 'login_logs'), false);
  assert.equal(canRoleNavigateToTab('leader', 'quota_settings'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'quota_settings'), false);
});
