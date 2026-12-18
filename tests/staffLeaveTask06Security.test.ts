import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import {
  DEFAULT_STAFF_LEAVE_ROLE_POLICIES,
  doesStaffScopeMatch,
  getLeaveRosterMatrix,
  isLeaderScopeVerified,
  previewCutiDeductionForUser,
  upsertStaffQuota,
  type LeaveActor,
  type LeaveBackendContext
} from '../server/staffLeaveService.ts';
import {
  doesAreaScopeMatchCanonical,
  doesContractorScopeMatchCanonical
} from '../shared/woKpiEngine.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import { createExpressApp, SERVER_SESSIONS } from '../server.ts';
import { hashPasswordWithBcrypt } from '../server/customAuthService.ts';

function buildLocalCtx(): LeaveBackendContext {
  return {
    isSupabaseMode: false,
    isLocalJsonModeAllowed: true,
    localUsers: [
      {
        id: 'sa-1',
        name: 'Super Admin',
        username: 'sa_1',
        role: 'super_admin',
        active: true,
        isDeleted: false
      },
      {
        id: 'leader-jkt',
        name: 'Leader Jakarta',
        username: 'leader_jkt',
        role: 'leader',
        contractorId: 'ctr-a',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        isDeleted: false
      },
      {
        id: 'leader-noarea',
        name: 'Leader Tanpa Area',
        username: 'leader_noarea',
        role: 'leader',
        contractorId: 'ctr-a',
        contractor: 'PT Alpha',
        area: '',
        active: true,
        isDeleted: false
      },
      {
        id: 'inst-jkt',
        name: 'Installer Jakarta',
        username: 'inst_jkt',
        role: 'installer',
        contractorId: 'ctr-a',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        isDeleted: false
      },
      {
        id: 'inst-jkttim',
        name: 'Installer Jakarta Timur',
        username: 'inst_jkttim',
        role: 'installer',
        contractorId: 'ctr-a',
        contractor: 'PT Alpha',
        area: 'Jakarta Timur',
        active: true,
        isDeleted: false
      },
      {
        id: 'inst-bdg',
        name: 'Installer Bandung',
        username: 'inst_bdg',
        role: 'installer',
        contractorId: 'ctr-b',
        contractor: 'PT Beta',
        area: 'Bandung',
        active: true,
        isDeleted: false
      },
      {
        id: 'disp-1',
        name: 'Dispatch Satu',
        username: 'disp_1',
        role: 'dispatch',
        contractorId: 'ctr-a',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        isDeleted: false
      }
    ],
    localPolicies: DEFAULT_STAFF_LEAVE_ROLE_POLICIES.map(p => ({ ...p, targetRoles: [...p.targetRoles] })),
    localQuotas: [],
    localScheduleRules: [],
    localHolidays: [],
    localLeaveRequests: [],
    localWorkSchedules: [],
    localNotifications: []
  };
}

test('Task 06 (1.1): previewCutiDeductionForUser enforces self-allowed, scope checks, and LEADER_SCOPE_INCOMPLETE', async () => {
  const ctx = buildLocalCtx();
  const leaderJkt: LeaveActor = { id: 'leader-jkt', role: 'leader' };
  const leaderNoArea: LeaveActor = { id: 'leader-noarea', role: 'leader' };
  const instJkt: LeaveActor = { id: 'inst-jkt', role: 'installer' };
  const sa: LeaveActor = { id: 'sa-1', role: 'super_admin' };

  // Self preview always allowed (200) for installer
  const instSelf = await previewCutiDeductionForUser(ctx, instJkt, {
    userId: 'inst-jkt',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(instSelf.success, true);

  // Leader without area previewing SELF -> 200 allowed
  const leaderNoAreaSelf = await previewCutiDeductionForUser(ctx, leaderNoArea, {
    userId: 'leader-noarea',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(leaderNoAreaSelf.success, true);

  // Leader without area previewing ANY OTHER user -> 403 LEADER_SCOPE_INCOMPLETE
  const leaderNoAreaOther = await previewCutiDeductionForUser(ctx, leaderNoArea, {
    userId: 'inst-jkt',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(leaderNoAreaOther.success, false);
  assert.equal(leaderNoAreaOther.statusCode, 403);
  assert.equal(leaderNoAreaOther.code, 'LEADER_SCOPE_INCOMPLETE');

  // Leader Jakarta previewing Installer in exact scope (Jakarta) -> 200
  const leaderInScope = await previewCutiDeductionForUser(ctx, leaderJkt, {
    userId: 'inst-jkt',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(leaderInScope.success, true);

  // Leader Jakarta previewing Installer in "Jakarta Timur" (substring must NOT match) -> 403 OUT_OF_APPROVER_SCOPE
  const leaderSubstring = await previewCutiDeductionForUser(ctx, leaderJkt, {
    userId: 'inst-jkttim',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(leaderSubstring.success, false);
  assert.equal(leaderSubstring.statusCode, 403);
  assert.equal(leaderSubstring.code, 'OUT_OF_APPROVER_SCOPE');

  // Leader Jakarta previewing Installer Bandung -> 403 OUT_OF_APPROVER_SCOPE
  const leaderOutOfScope = await previewCutiDeductionForUser(ctx, leaderJkt, {
    userId: 'inst-bdg',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(leaderOutOfScope.success, false);
  assert.equal(leaderOutOfScope.statusCode, 403);
  assert.equal(leaderOutOfScope.code, 'OUT_OF_APPROVER_SCOPE');

  // Leader Jakarta previewing Dispatch (role not in target_roles) -> 403 OUT_OF_APPROVER_SCOPE
  const leaderWrongRole = await previewCutiDeductionForUser(ctx, leaderJkt, {
    userId: 'disp-1',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(leaderWrongRole.success, false);
  assert.equal(leaderWrongRole.statusCode, 403);
  assert.equal(leaderWrongRole.code, 'OUT_OF_APPROVER_SCOPE');

  // Installer attempting to preview another installer -> 403 OUT_OF_APPROVER_SCOPE
  const instOther = await previewCutiDeductionForUser(ctx, instJkt, {
    userId: 'inst-bdg',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(instOther.success, false);
  assert.equal(instOther.statusCode, 403);
  assert.equal(instOther.code, 'OUT_OF_APPROVER_SCOPE');

  // Superadmin can preview any target user -> 200
  const saOther = await previewCutiDeductionForUser(ctx, sa, {
    userId: 'inst-bdg',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(saOther.success, true);

  // Spoofed actor.role in input does not elevate installer privileges (server reads authoritative user record)
  const spoofedActor: LeaveActor = { id: 'inst-jkt', role: 'super_admin' };
  const spoofRes = await previewCutiDeductionForUser(ctx, spoofedActor, {
    userId: 'inst-bdg',
    leaveType: 'CUTI',
    startDate: '2026-12-21',
    endDate: '2026-12-23'
  });
  assert.equal(spoofRes.success, false);
  assert.equal(spoofRes.statusCode, 403);
  assert.equal(spoofRes.code, 'OUT_OF_APPROVER_SCOPE');
});

test('Task 06 (1.2): Canonical scope matcher rejects substring matches and empty/ambiguous area', () => {
  // Area exact match only (no substring)
  assert.equal(doesAreaScopeMatchCanonical('Jakarta', 'Jakarta Timur'), false);
  assert.equal(doesAreaScopeMatchCanonical('Jakarta Timur', 'Jakarta'), false);
  assert.equal(doesAreaScopeMatchCanonical('Jakarta', '  jakarta  '), true);

  // Empty / ambiguous area rejected
  assert.equal(doesAreaScopeMatchCanonical('', 'Jakarta'), false);
  assert.equal(doesAreaScopeMatchCanonical(null, 'Jakarta'), false);
  assert.equal(doesAreaScopeMatchCanonical(undefined, 'Jakarta'), false);
  assert.equal(doesAreaScopeMatchCanonical('all', 'Jakarta'), false);
  assert.equal(doesAreaScopeMatchCanonical('Jakarta', ''), false);

  // Contractor ID-first & no substring
  assert.equal(
    doesContractorScopeMatchCanonical({
      userContractorId: 'ctr-1',
      userContractorName: 'PT Alpha',
      targetContractorId: 'ctr-2',
      targetContractorName: 'PT Alpha'
    }),
    false
  );
  assert.equal(
    doesContractorScopeMatchCanonical({
      userContractorName: 'PT Alpha',
      targetContractorName: 'PT Alpha Fiber'
    }),
    false
  );

  // doesStaffScopeMatch strictly rejects Jakarta vs Jakarta Timur and empty area
  assert.equal(
    doesStaffScopeMatch(
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta' },
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta Timur' }
    ),
    false
  );
  assert.equal(
    doesStaffScopeMatch(
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: '' },
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta' }
    ),
    false
  );
  assert.equal(
    doesStaffScopeMatch(
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta' },
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: '' }
    ),
    false
  );
  assert.equal(
    doesStaffScopeMatch(
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta' },
      { contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta' }
    ),
    true
  );

  // Ambiguous area token fails leader scope verification
  assert.equal(isLeaderScopeVerified({ contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'all' }), false);
  assert.equal(isLeaderScopeVerified({ contractorId: 'ctr-a', contractor: 'PT Alpha', area: '' }), false);
  assert.equal(isLeaderScopeVerified({ contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta' }), true);
});

test('Task 06 (1.3): upsertStaffQuota omits used_days from payload and rejects QUOTA_BELOW_USED_DAYS', async () => {
  const capturedUpserts: Array<{ payload: Record<string, any>; options: any }> = [];
  let currentRow: Record<string, any> | null = {
    id: 'slq_existing_1',
    user_id: 'inst-1',
    quota_year: 2026,
    annual_quota_days: 12,
    carry_over_days: 1,
    adjustment_days: 0,
    used_days: 5,
    notes: 'Existing note',
    updated_by_id: 'sa-1',
    updated_by_name: 'Super Admin',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z'
  };

  const mockSupabase: any = {
    from(table: string) {
      if (table === 'users') {
        return {
          select() {
            return {
              eq() {
                return Promise.resolve({
                  data: [
                    {
                      id: 'sa-1',
                      name: 'Super Admin',
                      username: 'sa_1',
                      role: 'super_admin',
                      active: true,
                      is_deleted: false,
                      is_archived: false,
                      account_status: 'active',
                      payload: { id: 'sa-1', name: 'Super Admin', role: 'super_admin', active: true, isDeleted: false }
                    },
                    {
                      id: 'inst-1',
                      name: 'Installer Satu',
                      username: 'inst_1',
                      role: 'installer',
                      active: true,
                      is_deleted: false,
                      is_archived: false,
                      account_status: 'active',
                      payload: { id: 'inst-1', name: 'Installer Satu', role: 'installer', active: true, isDeleted: false }
                    }
                  ],
                  error: null
                });
              }
            };
          }
        };
      }
      if (table === 'staff_leave_role_policies') {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle() {
                    return Promise.resolve({
                      data: {
                        role_code: 'installer',
                        is_leave_enabled: true,
                        annual_leave_quota_days: 12
                      },
                      error: null
                    });
                  }
                };
              }
            };
          }
        };
      }
      if (table === 'staff_leave_quotas') {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      maybeSingle() {
                        return Promise.resolve({ data: currentRow, error: null });
                      }
                    };
                  }
                };
              }
            };
          },
          upsert(payload: Record<string, any>, options: any) {
            capturedUpserts.push({ payload, options });
            return {
              select() {
                return {
                  single() {
                    const merged = {
                      ...(currentRow || { used_days: 0, created_at: new Date().toISOString() }),
                      ...payload
                    };
                    currentRow = merged;
                    return Promise.resolve({ data: merged, error: null });
                  }
                };
              }
            };
          }
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    }
  };

  setSupabaseBackendClientForTesting(mockSupabase);
  try {
    const ctx: LeaveBackendContext = { isSupabaseMode: true, isLocalJsonModeAllowed: false };
    const saActor: LeaveActor = { id: 'sa-1', role: 'super_admin', name: 'Super Admin' };

    // 1. Reject when annual (4) + carry_over (0) + adjustment (0) < used_days (5)
    const belowRes = await upsertStaffQuota(ctx, saActor, 'inst-1', {
      quotaYear: 2026,
      annualQuotaDays: 4,
      carryOverDays: 0,
      adjustmentDays: 0,
      notes: 'Harus ditolak'
    });
    assert.equal(belowRes.success, false);
    assert.equal(belowRes.statusCode, 409);
    assert.equal(belowRes.code, 'QUOTA_BELOW_USED_DAYS');
    assert.equal(capturedUpserts.length, 0);

    // 2. Valid update must NOT send used_days in upsert payload
    const okRes = await upsertStaffQuota(ctx, saActor, 'inst-1', {
      quotaYear: 2026,
      annualQuotaDays: 10,
      carryOverDays: 2,
      adjustmentDays: -1,
      notes: 'Penyesuaian resmi'
    });
    assert.equal(okRes.success, true);
    assert.equal(capturedUpserts.length, 1);

    const payload = capturedUpserts[0].payload;
    assert.equal(Object.prototype.hasOwnProperty.call(payload, 'used_days'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(payload, 'created_at'), false);
    assert.deepEqual(
      Object.keys(payload).sort(),
      [
        'adjustment_days',
        'annual_quota_days',
        'carry_over_days',
        'id',
        'notes',
        'quota_year',
        'updated_at',
        'updated_by_id',
        'updated_by_name',
        'user_id'
      ]
    );
    // Existing used_days preserved on server side
    assert.equal(okRes.data?.usedDays, 5);
  } finally {
    resetSupabaseBackendClientForTesting();
  }
});

test('Task 06 (1.4): getLeaveRosterMatrix lets unverified leader see own schedule read-only with empty team', async () => {
  const ctx = buildLocalCtx();
  const leaderNoArea: LeaveActor = { id: 'leader-noarea', role: 'leader' };

  const res = await getLeaveRosterMatrix(ctx, leaderNoArea, { month: '2026-12' });
  assert.equal(res.success, true);
  assert.equal(res.data?.canEdit, false);
  assert.equal(res.data?.canManageInstallers, false);
  assert.equal(res.data?.canManageNonInstallers, false);
  assert.equal(res.data?.isSelfOnly, true);
  assert.equal(res.data?.availableTeams.length, 0);
  assert.equal(res.data?.staffRows.length, 1);
  assert.equal(res.data?.staffRows[0].userId, 'leader-noarea');
  assert.equal(res.data?.staffRows[0].canManage, false);
  assert.equal(res.data?.staffRows[0].readOnlyReason, 'READ ONLY — SCOPE LEADER BELUM LENGKAP');
});

test('Task 06 (1.1 HTTP): /api/staff-leave/cuti-preview derives actor from server session and ignores spoofed body actor', async () => {
  const pwHash = await hashPasswordWithBcrypt('Secret123!');
  const usersTable = [
    {
      id: 'sa-http',
      name: 'SA',
      username: 'sa_http',
      email: 'sa@mj.test',
      phone: '0812',
      role: 'super_admin',
      contractor_id: null,
      contractor: null,
      area: null,
      active: true,
      is_deleted: false,
      is_archived: false,
      account_status: 'active',
      session_version: 1,
      payload: { id: 'sa-http', name: 'SA', username: 'sa_http', email: 'sa@mj.test', role: 'super_admin', active: true, isDeleted: false, sessionVersion: 1, passwordHash: pwHash }
    },
    {
      id: 'ldr-http-noarea',
      name: 'Leader No Area',
      username: 'ldr_na',
      email: 'lna@mj.test',
      phone: '0812',
      role: 'leader',
      contractor_id: 'ctr-a',
      contractor: 'PT Alpha',
      area: '',
      active: true,
      is_deleted: false,
      is_archived: false,
      account_status: 'active',
      session_version: 1,
      payload: { id: 'ldr-http-noarea', name: 'Leader No Area', username: 'ldr_na', email: 'lna@mj.test', role: 'leader', contractorId: 'ctr-a', contractor: 'PT Alpha', area: '', active: true, isDeleted: false, sessionVersion: 1, passwordHash: pwHash }
    },
    {
      id: 'inst-http-1',
      name: 'Inst 1',
      username: 'inst_1',
      email: 'i1@mj.test',
      phone: '0812',
      role: 'installer',
      contractor_id: 'ctr-a',
      contractor: 'PT Alpha',
      area: 'Jakarta',
      active: true,
      is_deleted: false,
      is_archived: false,
      account_status: 'active',
      session_version: 1,
      payload: { id: 'inst-http-1', name: 'Inst 1', username: 'inst_1', email: 'i1@mj.test', role: 'installer', contractorId: 'ctr-a', contractor: 'PT Alpha', area: 'Jakarta', active: true, isDeleted: false, sessionVersion: 1, passwordHash: pwHash }
    }
  ];
  const policiesTable = DEFAULT_STAFF_LEAVE_ROLE_POLICIES.map(p => ({
    role_code: p.roleCode,
    is_leave_enabled: p.isLeaveEnabled,
    can_request_own_leave: p.canRequestOwnLeave,
    can_be_scheduled: p.canBeScheduled,
    can_approve_subordinates: p.canApproveSubordinates,
    approver_scope: p.approverScope,
    target_roles: p.targetRoles,
    auto_approve_own_request: p.autoApproveOwnRequest,
    auto_approve_direct_schedule: p.autoApproveDirectSchedule,
    can_override_wo_leave_block: p.canOverrideWoLeaveBlock,
    exempt_attendance_when_approved: p.exemptAttendanceWhenApproved,
    annual_leave_quota_days: p.annualLeaveQuotaDays
  }));

  const makeQuery = (rows: any[]) => {
    let filtered = [...rows];
    const q: any = {
      select() { return q; },
      eq(col: string, val: any) { filtered = filtered.filter(r => r[col] === val); return q; },
      in(col: string, vals: any[]) { filtered = filtered.filter(r => vals.includes(r[col])); return q; },
      gte(col: string, val: any) { filtered = filtered.filter(r => r[col] >= val); return q; },
      lte(col: string, val: any) { filtered = filtered.filter(r => r[col] <= val); return q; },
      order() { return q; },
      limit(n: number) { filtered = filtered.slice(0, n); return q; },
      maybeSingle() { return Promise.resolve({ data: filtered[0] || null, error: null }); },
      single() { return Promise.resolve({ data: filtered[0] || null, error: filtered[0] ? null : { code: 'PGRST116', message: 'Not found' } }); },
      then(resolve: any, reject: any) { return Promise.resolve({ data: filtered, error: null }).then(resolve, reject); }
    };
    return q;
  };

  const mockClient: any = {
    from(table: string) {
      if (table === 'users') return makeQuery(usersTable);
      if (table === 'staff_leave_role_policies') return makeQuery(policiesTable);
      if (table === 'staff_leave_schedule_rules') return makeQuery([]);
      if (table === 'staff_national_holidays') return makeQuery([]);
      if (table === 'staff_work_schedules') return makeQuery([]);
      if (table === 'app_settings') return makeQuery([]);
      if (table === 'role_permissions') return makeQuery([]);
      if (table === 'global_config_versions') return makeQuery([]);
      if (table === 'auth_sessions' || table === 'user_sessions' || table === 'installer_sessions') return makeQuery([]);
      if (table === 'audit_logs' || table === 'activity_logs') {
        return {
          insert() { return Promise.resolve({ data: null, error: null }); },
          ...makeQuery([])
        };
      }
      return makeQuery([]);
    }
  };

  const prevSessionsLen = SERVER_SESSIONS.length;
  setSupabaseBackendClientForTesting(mockClient);
  const tok = `tok_${crypto.randomBytes(8).toString('hex')}`;
  SERVER_SESSIONS.push({
    sessionId: `sess_ldr_na_${crypto.randomBytes(4).toString('hex')}`,
    token: tok,
    userId: 'ldr-http-noarea',
    username: 'ldr_na',
    name: 'Leader No Area',
    role: 'leader',
    contractor: 'PT Alpha',
    sessionVersion: 1,
    loginAt: new Date().toISOString(),
    lastActivityAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    status: 'active'
  });

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Self preview for unverified leader -> 200 (even without targetUserId)
    const selfRes = await fetch(`${baseUrl}/api/staff-leave/cuti-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: JSON.stringify({ leaveType: 'CUTI', startDate: '2026-12-21', endDate: '2026-12-22' })
    });
    assert.equal(selfRes.status, 200);

    // 2. Other target WITH spoofed body actor/role fields -> still 403 LEADER_SCOPE_INCOMPLETE from session actor
    const spoofRes = await fetch(`${baseUrl}/api/staff-leave/cuti-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: JSON.stringify({
        leaveType: 'CUTI',
        startDate: '2026-12-21',
        endDate: '2026-12-22',
        targetUserId: 'inst-http-1',
        actorId: 'sa-http',
        actorRole: 'super_admin',
        role: 'super_admin'
      })
    });
    assert.equal(spoofRes.status, 403);
    const spoofJson = (await spoofRes.json()) as any;
    assert.equal(spoofJson.code, 'LEADER_SCOPE_INCOMPLETE');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = prevSessionsLen;
    resetSupabaseBackendClientForTesting();
  }
});
