import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import { upsertWoPhotoEvidenceToSupabase } from '../server/supabaseAdapter.ts';
import {
  getEmailNotificationConfig,
  saveEmailNotificationConfig
} from '../server/emailNotificationService.ts';
import {
  getEffectiveGpsTrackingConfig,
  createInstallerTrackingSession,
  recordInstallerLocationUpdate,
  endInstallerTrackingSession
} from '../server/installerGpsTrackingService.ts';
import { FORWARD_MIGRATIONS } from '../server/migrationRunner.ts';
import { setupIsolatedLocalDb } from './helpers/isolatedLocalDb.ts';

test('Migration ordering covers schema init, auth, superadmin seed, soft delete, and customer merge', () => {
  const idx007Base = FORWARD_MIGRATIONS.findIndex(m => m === '007_phase16a2_staging_schema_initialization.sql');
  const idx006 = FORWARD_MIGRATIONS.findIndex(m => m === '006_custom_authentication_schema.sql');
  const idx007Seed = FORWARD_MIGRATIONS.findIndex(m => m === '007_provision_primary_superadmin.sql');
  assert.ok(
    idx007Base >= 0 && idx006 > idx007Base && idx007Seed > idx006,
    '007_phase16a2 must precede 006, which must precede 007_provision_primary_superadmin'
  );
  assert.ok(FORWARD_MIGRATIONS.some(m => m.startsWith('021_soft_delete')), '021 soft delete migration present');
  assert.ok(FORWARD_MIGRATIONS.some(m => m.startsWith('022_centralized_deletion')), '022 deletion migration present');
  assert.ok(FORWARD_MIGRATIONS.some(m => m.startsWith('022_customer_merge')), '022 customer merge migration present');
});

test('app_settings queries use setting_key/setting_value and fat_port photo evidence degrades cleanly', async () => {
  const seenQueries: Array<{ table: string; columns: string[]; op: string; payload?: any }> = [];
  const mockRows: Record<string, any[]> = {
    app_settings: [],
    wo_photo_evidence: []
  };
  const mockClient: any = {
    from(table: string) {
      let op = 'select';
      let payload: any = null;
      const cols: string[] = [];
      const eqFilters: Record<string, any> = {};
      const builder: any = {
        select(_sel?: string) {
          return builder;
        },
        eq(col: string, val: any) {
          cols.push(col);
          eqFilters[col] = val;
          return builder;
        },
        upsert(val: any, opts?: any) {
          op = 'upsert';
          payload = { val, opts };
          seenQueries.push({ table, columns: cols, op, payload });
          if (table === 'app_settings') {
            const existingIdx = mockRows.app_settings.findIndex(r => r.setting_key === val.setting_key);
            if (existingIdx >= 0) mockRows.app_settings[existingIdx] = val;
            else mockRows.app_settings.push(val);
          }
          return builder;
        },
        maybeSingle: async () => {
          seenQueries.push({ table, columns: cols, op });
          const hit = (mockRows[table] || []).find(r =>
            Object.entries(eqFilters).every(([k, v]) => r[k] === v)
          );
          return { data: hit || null, error: null };
        },
        then(resolve: any) {
          seenQueries.push({ table, columns: cols, op });
          return Promise.resolve({ data: mockRows[table] || [], error: null }).then(resolve);
        }
      };
      return builder;
    }
  };

  setSupabaseBackendClientForTesting(mockClient);
  try {
    await saveEmailNotificationConfig(
      { enabled: true, recipientEmails: ['ops@test.local'] } as any,
      { id: 'u-1', name: 'Tester' }
    );
    const loadedEmail = await getEmailNotificationConfig();
    assert.equal(loadedEmail.enabled, true);

    mockRows.app_settings.push({
      setting_key: 'gps_tracking_config',
      setting_value: { enabled: true, syncIntervalSeconds: 45 }
    });
    const loadedGps = await getEffectiveGpsTrackingConfig();
    assert.equal(loadedGps.enabled, true);
    assert.ok(loadedGps.syncIntervalSeconds === 45 || loadedGps.syncIntervalSeconds === 60);

    for (const q of seenQueries.filter(s => s.table === 'app_settings')) {
      for (const col of q.columns) {
        assert.equal(col, 'setting_key', `Expected setting_key filter, got ${col}`);
      }
      if (q.op === 'upsert') {
        assert.equal(q.payload.opts?.onConflict, 'setting_key');
        assert.ok('setting_key' in q.payload.val && 'setting_value' in q.payload.val);
        assert.equal('key' in q.payload.val, false);
        assert.equal('value' in q.payload.val, false);
      }
    }

    const fatPortRes = await upsertWoPhotoEvidenceToSupabase({
      id: 'ev-test-fatport-1',
      ticketId: 'wo-test-1',
      woNumber: 'WO-TEST-1',
      slotKey: 'fat_port',
      slotTitle: 'Foto Port FAT',
      photoUrl: '/api/storage/adapter/download?bucket=x&path=y',
      capturedAt: new Date().toISOString(),
      technicianId: 'u-inst-1'
    });
    assert.equal(fatPortRes.persisted, false);
    assert.equal(fatPortRes.skippedSchemaPending, true);
    assert.equal(fatPortRes.error, undefined);
  } finally {
    resetSupabaseBackendClientForTesting();
  }
});

test('Express API enforces /api/users RBAC scoping, field whitelisting, session revocation, and Google Sheets status/test contracts', async () => {
  const iso = setupIsolatedLocalDb({ prefix: 'morajaws-infra-recovery-' });
  let server: http.Server | null = null;
  let dbRef: any = null;
  let sessionsRef: any[] | null = null;
  let invalidateCacheRef: ((key?: string) => void) | null = null;
  let instUserId = '';
  let instSessionId = '';

  try {
    const serverMod = await import('../server.ts');
    const { createExpressApp, db, SERVER_SESSIONS, invalidateGlobalConfigCache } = serverMod;
    dbRef = db;
    sessionsRef = SERVER_SESSIONS;
    invalidateCacheRef = invalidateGlobalConfigCache;
    iso.captureDb(db, SERVER_SESSIONS);

    const app = await createExpressApp({ skipVite: true, apiOnly: true });

  const mkUser = (
    id: string,
    role: 'super_admin' | 'dispatch' | 'leader' | 'installer',
    extra: Record<string, any> = {}
  ) => {
    let u = db.users.find((x: any) => x.id === id);
    if (!u) {
      u = {
        id,
        name: `Test ${id}`,
        username: `${id}_sec_test`,
        email: `${id}@test.local`,
        role,
        active: true,
        mustChangePassword: false,
        passwordHash: '$2a$10$secretHashValueShouldNeverLeak',
        sessionVersion: 1,
        createdAt: new Date().toISOString(),
        ...extra
      };
      db.users.push(u);
    } else {
      Object.assign(u, {
        role,
        active: true,
        isDeleted: false,
        passwordHash: '$2a$10$secretHashValueShouldNeverLeak',
        ...extra
      });
    }
    return u;
  };

  const saUser = mkUser('u-sec-sa', 'super_admin');
  const dspUser = mkUser('u-sec-dsp', 'dispatch');
  const ldrUser = mkUser('u-sec-ldr', 'leader', { contractor: 'PT Mitra Sec', area: 'Jakarta Selatan' });
  const instUser = mkUser('u-sec-inst', 'installer', { contractor: 'PT Mitra Sec', area: 'Jakarta Selatan' });
  const otherInstUser = mkUser('u-sec-inst-other', 'installer', { contractor: 'PT Vendor Lain', area: 'Bandung' });

  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 3600_000).toISOString();
  const makeSession = (u: any, suffix: string) => {
    const token = `sec-tok-${suffix}-${crypto.randomBytes(8).toString('hex')}`;
    const sessionId = `sec-sess-${suffix}`;
    SERVER_SESSIONS.push({
      sessionId,
      token,
      userId: u.id,
      userName: u.name,
      role: u.role,
      contractor: u.contractor,
      area: u.area,
      sessionVersion: u.sessionVersion || 1,
      status: 'active',
      createdAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: expiresIso
    } as any);
    return { token, sessionId };
  };

  const saSess = makeSession(saUser, 'sa');
  const dspSess = makeSession(dspUser, 'dsp');
  const ldrSess = makeSession(ldrUser, 'ldr');
  const instSess = makeSession(instUser, 'inst');
  instUserId = instUser.id;
  instSessionId = instSess.sessionId;

  const instTrackingSess = await createInstallerTrackingSession({
    installer: {
      id: instUser.id,
      name: instUser.name,
      username: instUser.username,
      contractor: instUser.contractor,
      area: instUser.area
    },
    sessionId: instSess.sessionId
  });
  assert.ok(instTrackingSess, 'Installer tracking session fixture must be created');
  const instGpsRes = await recordInstallerLocationUpdate({
    installer: {
      id: instUser.id,
      role: instUser.role,
      name: instUser.name,
      username: instUser.username,
      contractor: instUser.contractor,
      area: instUser.area
    },
    point: {
      sessionId: instSess.sessionId,
      latitude: -6.2615,
      longitude: 106.8106,
      accuracy: 10,
      timestamp: new Date().toISOString()
    },
    suppressBroadcast: true
  });
  assert.equal(instGpsRes.success, true, 'Installer GPS verification fixture must succeed');

  const todayWib = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

  const woId = `wo_sec_${Date.now()}`;
  db.tickets.push({
    id: woId,
    woNumber: `WO-SEC-${Date.now()}`,
    customerId: '1234567',
    customerName: 'Pelanggan Uji Sec',
    appointmentDate: todayWib,
    contractor: 'PT Mitra Sec',
    contractorName: 'PT Mitra Sec',
    contactorName: 'PT Mitra Sec',
    area: 'Jakarta Selatan',
    installerId: instUser.id,
    installerUserId: instUser.id,
    installerUid: instUser.id,
    installerName: instUser.name,
    statusWOAgent: 'Pending',
    statusWOInstaller: 'Assigned',
    approvalStatus: 'MENUNGGU_PENGERJAAN',
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso
  });

  server = http.createServer(app);
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const api = (urlPath: string, token?: string, init: RequestInit = {}) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((init.headers as Record<string, string>) || {})
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return fetch(`${baseUrl}${urlPath}`, { ...init, headers });
  };
    // Sanitize passwordHash on /api/auth/session and /api/users
    const sessRes = await api('/api/auth/session', saSess.token);
    assert.equal(sessRes.status, 200);
    const sessJson = await sessRes.json();
    assert.equal('passwordHash' in (sessJson.user || {}), false);

    // Superadmin sees full non-deleted user roster
    const saUsersRes = await api('/api/users', saSess.token);
    assert.equal(saUsersRes.status, 200);
    const saUsersJson = await saUsersRes.json();
    const saUsersList = saUsersJson.users || [];
    assert.ok(saUsersList.some((u: any) => u.id === otherInstUser.id));
    for (const u of saUsersList) {
      assert.equal('passwordHash' in u, false);
      assert.equal('password' in u, false);
    }

    // Leader only sees self + installers in own contractor/area scope
    const ldrUsersRes = await api('/api/users', ldrSess.token);
    assert.equal(ldrUsersRes.status, 200);
    const ldrUsersList = (await ldrUsersRes.json()).users || [];
    assert.ok(ldrUsersList.some((u: any) => u.id === ldrUser.id));
    assert.ok(ldrUsersList.some((u: any) => u.id === instUser.id));
    assert.equal(ldrUsersList.some((u: any) => u.id === otherInstUser.id), false);
    assert.equal(ldrUsersList.some((u: any) => u.id === saUser.id), false);

    // Installer only sees self
    const instUsersRes = await api('/api/users', instSess.token);
    assert.equal(instUsersRes.status, 200);
    const instUsersList = (await instUsersRes.json()).users || [];
    assert.equal(instUsersList.length, 1);
    assert.equal(instUsersList[0].id, instUser.id);

    // Dispatch sees non-deleted list
    const dspUsersRes = await api('/api/users', dspSess.token);
    assert.equal(dspUsersRes.status, 200);
    const dspUsersList = (await dspUsersRes.json()).users || [];
    assert.ok(dspUsersList.some((u: any) => u.id === ldrUser.id));

    // Installer privilege escalation blocks on PATCH /api/tickets/:id
    const instEsc1 = await api(`/api/tickets/${encodeURIComponent(woId)}`, instSess.token, {
      method: 'PATCH',
      body: JSON.stringify({ approvalStatus: 'APPROVED', ticketResult: 'SUCCESS' })
    });
    assert.equal(instEsc1.status, 403);

    const instEsc2 = await api(`/api/tickets/${encodeURIComponent(woId)}`, instSess.token, {
      method: 'PATCH',
      body: JSON.stringify({ installerUserId: 'u-other-inst' })
    });
    assert.equal(instEsc2.status, 403);

    // Full-object echo from Installer with an allowed field strips immutable fields & succeeds
    const instOk = await api(`/api/tickets/${encodeURIComponent(woId)}`, instSess.token, {
      method: 'PATCH',
      body: JSON.stringify({
        woNumber: 'HACKED-WO-NUM',
        contractor: 'HACKED-CONTRACTOR',
        chatCategory: 'PROGRESS',
        remarks: 'Update teknisi valid'
      })
    });
    assert.equal(instOk.status, 200);
    const updatedWo = db.tickets.find((t: any) => t.id === woId);
    assert.notEqual(updatedWo.woNumber, 'HACKED-WO-NUM');
    assert.equal(updatedWo.contractor, 'PT Mitra Sec');
    assert.equal(updatedWo.chatCategory, 'PROGRESS');

    // Leader role escalation block on PATCH /api/supabase/users/:id
    const ldrUserEsc = await api(`/api/supabase/users/${encodeURIComponent(instUser.id)}`, ldrSess.token, {
      method: 'PATCH',
      body: JSON.stringify({ role: 'super_admin', phone: '08111222333' })
    });
    assert.equal(ldrUserEsc.status, 403);
    assert.equal(instUser.role, 'installer');

    // Valid Leader PATCH updates whitelisted phone, ignores non-whitelisted fields, and revokes target session
    const ldrUserValid = await api(`/api/supabase/users/${encodeURIComponent(instUser.id)}`, ldrSess.token, {
      method: 'PATCH',
      body: JSON.stringify({ phone: '08111222333', failedLoginCount: 999 })
    });
    assert.equal(ldrUserValid.status, 200);
    assert.equal(instUser.phone, '08111222333');
    assert.notEqual((instUser as any).failedLoginCount, 999);

    const instRevokedByPatch = await api('/api/auth/session', instSess.token);
    assert.equal(instRevokedByPatch.status, 401);

    const instSess2 = makeSession(instUser, 'inst2');

    // Sessions listing & revocation RBAC
    const ldrListSess = await api('/api/sessions', ldrSess.token);
    assert.equal(ldrListSess.status, 403);

    const saListSess = await api('/api/sessions', saSess.token);
    assert.equal(saListSess.status, 200);
    assert.ok(((await saListSess.json()).sessions || []).length >= 3);

    const instRevokeSa = await api('/api/sessions/revoke', instSess2.token, {
      method: 'POST',
      body: JSON.stringify({ sessionId: saSess.sessionId })
    });
    assert.equal(instRevokeSa.status, 403);

    const saRevokeInst = await api('/api/sessions/revoke', saSess.token, {
      method: 'POST',
      body: JSON.stringify({ sessionId: instSess2.sessionId })
    });
    assert.equal(saRevokeInst.status, 200);
    const instPostRevoke = await api('/api/auth/session', instSess2.token);
    assert.equal(instPostRevoke.status, 401);

    // Google Sheets status & validation contract checks
    const gsStatus = await api('/api/integrations/google-sheets/status', saSess.token);
    assert.equal(gsStatus.status, 200);
    const gsStatusJson = await gsStatus.json();
    assert.equal(gsStatusJson.success, true);
    assert.ok('enabled' in gsStatusJson && 'config' in gsStatusJson && 'lastError' in gsStatusJson);

    const gsTestMissing = await api('/api/integrations/google-sheets/test', saSess.token, {
      method: 'POST',
      body: JSON.stringify({})
    });
    assert.equal(gsTestMissing.status, 400);
    const gsTestMissingJson = await gsTestMissing.json();
    assert.equal(gsTestMissingJson.success, false);
    assert.ok(Boolean(gsTestMissingJson.message && gsTestMissingJson.error));

    const syncStatus = await api('/api/sync/status', saSess.token);
    assert.equal(syncStatus.status, 200);
    assert.ok(typeof (await syncStatus.json()).totalRecordsRead === 'number');

    const syncHist = await api('/api/sync/history', saSess.token);
    assert.equal(syncHist.status, 200);
    assert.ok(Array.isArray((await syncHist.json()).history));

    // Vercel bundle sanity
    const bundledMod = await import('../api/_server.mjs');
    assert.equal(typeof bundledMod.default, 'function');
  } finally {
    await iso.cleanup({
      server,
      db: dbRef,
      serverSessions: sessionsRef,
      invalidateGlobalConfigCache: invalidateCacheRef || undefined,
      beforeRestore: async () => {
        if (instUserId && instSessionId) {
          await endInstallerTrackingSession({ installerId: instUserId, sessionId: instSessionId }).catch(() => {});
        }
      },
      label: 'infraRecoveryVerification'
    });
  }
});

test('AppContext mutations await Supabase persistence before confirming success', () => {
  const appCtx = fs.readFileSync(path.resolve('src/context/AppContext.tsx'), 'utf8');
  assert.match(appCtx, /const deleteUser = async \(userId: string/);
  assert.match(appCtx, /const res = await supabaseDb\.deleteUser\(userId, reason\)/);
  assert.match(appCtx, /const deleteCustomerData = async \(customerId: string/);
  assert.match(appCtx, /const registerInstallerAccount = async \(/);
  assert.match(appCtx, /const res = await supabaseDb\.createUser\(newUser\)/);
  assert.match(appCtx, /const createTicket = async \(/);
  assert.match(appCtx, /const res = await supabaseDb\.createWorkOrder\(processed\)/);
  assert.match(appCtx, /const updateTicketStatus = async \(/);
  assert.match(appCtx, /const res = await supabaseDb\.updateWorkOrder\(updatedTicketItem\.id, updatedTicketItem\)/);
  assert.match(appCtx, /const deleteTemplate = async \(id: string\)[\s\S]*?currentUser\.role !== 'super_admin'/);

  const tplBuilder = fs.readFileSync(path.resolve('src/components/whatsapp/TemplateBuilder.tsx'), 'utf8');
  assert.match(tplBuilder, /currentUser\.role === 'super_admin' && templates\.length > 1 && !tpl\.isDefault/);
  assert.match(tplBuilder, /const res = await deleteTemplate\(pendingDeleteTemplate\.id\)/);

  const sheetsView = fs.readFileSync(path.resolve('src/components/sheets/GoogleSheetsSyncView.tsx'), 'utf8');
  assert.match(sheetsView, /data\.success \|\| data\.connected/);
  assert.match(sheetsView, /data\.sheets[\s\S]*?data\.availableTabs/);
});
