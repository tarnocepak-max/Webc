import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createExpressApp, SERVER_SESSIONS } from '../server.ts';
import {
  resetSupabaseBackendClientForTesting,
  setSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import { hashPasswordWithBcrypt } from '../server/customAuthService.ts';
import { getJakartaDateWib, getRosterOffGroupForDate } from '../server/staffLeaveService.ts';
import {
  OPERATIONAL_DB_FILE,
  captureEnvSnapshot,
  cloneJsonSafe,
  closeHttpServer,
  computeFileSha256,
  restoreEnvSnapshot
} from './helpers/isolatedLocalDb.ts';

function clone<T>(val: T): T {
  return val === undefined ? val : JSON.parse(JSON.stringify(val));
}

function createLeaveApiSupabaseMock(initial: {
  users: any[];
  workOrders: any[];
  policies?: any[];
  notifications?: any[];
}) {
  const tables: Record<string, any[]> = {
    users: clone(initial.users),
    work_orders: clone(initial.workOrders),
    ticket_history: [],
    assignment_history: [],
    auth_sessions: [],
    user_sessions: [],
    installer_sessions: [],
    installer_current_locations: [],
    activity_logs: [],
    audit_logs: [],
    notifications: [],
    app_settings: [],
    role_permissions: [],
    global_config_versions: [],
    contractors: [
      { id: 'ctr-alpha', name: 'PT Alpha', area: 'Jakarta', active: true, payload: { id: 'ctr-alpha', name: 'PT Alpha', area: 'Jakarta' } },
      { id: 'ctr-beta', name: 'PT Beta', area: 'Bandung', active: true, payload: { id: 'ctr-beta', name: 'PT Beta', area: 'Bandung' } }
    ],
    staff_attendance: [],
    staff_presence: [],
    staff_leave_role_policies: clone(
      initial.policies || [
        {
          role_code: 'super_admin',
          is_leave_enabled: true,
          can_request_own_leave: true,
          auto_approve_own_request: true,
          can_approve_subordinates: true,
          approver_scope: 'global',
          target_roles: ['super_admin', 'admin_pengawas', 'leader', 'dispatch', 'installer', 'helpdesk'],
          annual_leave_quota_days: 12,
          exempt_attendance_when_approved: true,
          block_wo_assignment_when_off: true,
          can_override_wo_leave_block: true
        },
        {
          role_code: 'leader',
          is_leave_enabled: true,
          can_request_own_leave: true,
          auto_approve_own_request: false,
          can_approve_subordinates: true,
          approver_scope: 'contractor_area',
          target_roles: ['installer'],
          annual_leave_quota_days: 12,
          exempt_attendance_when_approved: true,
          block_wo_assignment_when_off: true,
          can_override_wo_leave_block: false
        },
        {
          role_code: 'installer',
          is_leave_enabled: true,
          can_request_own_leave: true,
          auto_approve_own_request: false,
          can_approve_subordinates: false,
          approver_scope: 'none',
          target_roles: [],
          annual_leave_quota_days: 12,
          exempt_attendance_when_approved: true,
          block_wo_assignment_when_off: true,
          can_override_wo_leave_block: false
        }
      ]
    ),
    staff_leave_quotas: [],
    staff_leave_schedule_rules: [
      {
        id: 'rule-global-roster',
        rule_name: 'Standar Operasional',
        scope_type: 'global',
        weekly_off_days: 2,
        rotation_mode: 'rotating',
        fixed_weekdays: [],
        rotation_cycle_days: 8,
        min_active_staff: 1,
        max_concurrent_off: 4,
        respect_national_holidays: true,
        is_active: true,
        priority: 100
      }
    ],
    staff_national_holidays: [],
    staff_leave_requests: [],
    staff_work_schedules: [],
    staff_notifications: clone(initial.notifications || [])
  };

  const state = {
    simulateMissing026: false
  };

  const isMissing026Table = (table: string) =>
    state.simulateMissing026 && table.startsWith('staff_') && table !== 'staff_attendance' && table !== 'staff_presence';

  const makeMissing026Err = (name: string) => ({
    code: '42P01',
    message: `relation "public.${name}" does not exist`,
    details: 'PGRST205: table not found in schema cache'
  });

  function makeQuery(table: string) {
    if (!tables[table]) tables[table] = [];
    const filters: Array<(r: any) => boolean> = [];
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payloadData: any = null;
    let upsertOpts: any = null;
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;
    let isSingle = false;
    let isMaybeSingle = false;
    let headOnly = false;
    let wantCount = false;

    const matchRows = () => tables[table].filter(r => filters.every(fn => fn(r)));

    const execute = async (): Promise<any> => {
      if (isMissing026Table(table)) {
        return { data: null, error: makeMissing026Err(table), count: 0 };
      }

      const nowIso = new Date().toISOString();
      if (op === 'insert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const inserted = items.map(raw => {
          const row = {
            id: raw.id || `row_${crypto.randomBytes(6).toString('hex')}`,
            created_at: raw.created_at || nowIso,
            updated_at: raw.updated_at || nowIso,
            ...clone(raw)
          };
          tables[table].push(row);
          return clone(row);
        });
        if (isSingle) return { data: inserted[0] || null, error: null };
        if (isMaybeSingle) return { data: inserted[0] || null, error: null };
        return { data: inserted, error: null };
      }

      if (op === 'update') {
        const matching = matchRows();
        const updated: any[] = [];
        for (const row of matching) {
          Object.assign(row, clone(payloadData));
          updated.push(clone(row));
        }
        if (isSingle) {
          return updated.length > 0
            ? { data: updated[0], error: null }
            : { data: null, error: { code: 'PGRST116', message: 'Not found' } };
        }
        if (isMaybeSingle) {
          return { data: updated[0] || null, error: null };
        }
        return { data: updated, error: null };
      }

      if (op === 'upsert') {
        const conflictCol = String(upsertOpts?.onConflict || 'id').split(',')[0].trim();
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const out: any[] = [];
        for (const raw of items) {
          const existing = tables[table].find(r => raw[conflictCol] !== undefined && r[conflictCol] === raw[conflictCol]);
          if (existing) {
            Object.assign(existing, clone(raw), { updated_at: raw.updated_at || nowIso });
            out.push(clone(existing));
          } else {
            const row = {
              id: raw.id || `row_${crypto.randomBytes(6).toString('hex')}`,
              created_at: raw.created_at || nowIso,
              updated_at: raw.updated_at || nowIso,
              ...clone(raw)
            };
            tables[table].push(row);
            out.push(clone(row));
          }
        }
        if (isSingle) return { data: out[0] || null, error: null };
        if (isMaybeSingle) return { data: out[0] || null, error: null };
        return { data: out, error: null };
      }

      if (op === 'delete') {
        const matching = new Set(matchRows());
        const removed = [...matching].map(r => clone(r));
        tables[table] = tables[table].filter(r => !matching.has(r));
        return { data: removed, error: null };
      }

      // select
      let rows = matchRows().map(r => clone(r));
      if (orderCol) {
        const col = orderCol;
        rows.sort((a, b) => {
          const av = a[col] ?? '';
          const bv = b[col] ?? '';
          const cmp = String(av).localeCompare(String(bv));
          return orderAsc ? cmp : -cmp;
        });
      }
      const totalCount = rows.length;
      if (rangeFrom !== null && rangeTo !== null) {
        rows = rows.slice(rangeFrom, rangeTo + 1);
      } else if (limitCount !== null && rows.length > limitCount) {
        rows = rows.slice(0, limitCount);
      }
      if (headOnly) {
        return { data: null, count: totalCount, error: null };
      }
      if (isSingle) {
        return rows.length > 0
          ? { data: rows[0], error: null }
          : { data: null, error: { code: 'PGRST116', message: 'Not found' } };
      }
      if (isMaybeSingle) {
        return { data: rows[0] || null, error: null };
      }
      return { data: rows, ...(wantCount ? { count: totalCount } : {}), error: null };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) headOnly = true;
        if (opts?.count) wantCount = true;
        return builder;
      },
      insert(vals: any) {
        op = 'insert';
        payloadData = vals;
        return builder;
      },
      update(vals: any) {
        op = 'update';
        payloadData = vals;
        return builder;
      },
      upsert(vals: any, opts?: any) {
        op = 'upsert';
        payloadData = vals;
        upsertOpts = opts;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push(r => {
          const v = r?.[col];
          if (v === val) return true;
          if (typeof v === 'string' && typeof val === 'string' && (col === 'username' || col === 'email')) {
            return v.toLowerCase() === val.toLowerCase();
          }
          return false;
        });
        return builder;
      },
      neq(col: string, val: any) {
        filters.push(r => r?.[col] !== val);
        return builder;
      },
      in(col: string, vals: any[]) {
        const set = new Set(Array.isArray(vals) ? vals : []);
        filters.push(r => set.has(r?.[col]));
        return builder;
      },
      gte(col: string, val: any) {
        filters.push(r => r?.[col] !== undefined && r?.[col] !== null && String(r[col]) >= String(val));
        return builder;
      },
      lte(col: string, val: any) {
        filters.push(r => r?.[col] !== undefined && r?.[col] !== null && String(r[col]) <= String(val));
        return builder;
      },
      gt(col: string, val: any) {
        filters.push(r => r?.[col] !== undefined && r?.[col] !== null && String(r[col]) > String(val));
        return builder;
      },
      lt(col: string, val: any) {
        filters.push(r => r?.[col] !== undefined && r?.[col] !== null && String(r[col]) < String(val));
        return builder;
      },
      is(col: string, val: any) {
        filters.push(r => (val === null ? r?.[col] === null || r?.[col] === undefined : r?.[col] === val));
        return builder;
      },
      not(col: string, operator: string, val: any) {
        if (operator === 'is' && val === null) {
          filters.push(r => r?.[col] !== null && r?.[col] !== undefined);
        } else {
          filters.push(r => r?.[col] !== val);
        }
        return builder;
      },
      ilike(col: string, pattern: string) {
        const unescaped = String(pattern || '')
          .replace(/^%+/, '')
          .replace(/%+$/, '')
          .replace(/\\_/g, '_')
          .replace(/\\%/g, '%')
          .toLowerCase();
        filters.push(r => {
          const val = String(r?.[col] || '').toLowerCase();
          return val === unescaped || (String(pattern || '').includes('%') && val.includes(unescaped));
        });
        return builder;
      },
      range(from: number, to: number) {
        rangeFrom = from;
        rangeTo = to;
        return builder;
      },
      or(expr: string) {
        const parts = String(expr || '').split(',');
        filters.push(r =>
          parts.some(p => {
            const m = /^([^.]+)\.(eq|ilike)\.(.+)$/.exec(p.trim());
            if (!m) return false;
            const [, col, operator, val] = m;
            if (operator === 'eq') return String(r?.[col] ?? '') === val;
            if (operator === 'ilike') return String(r?.[col] ?? '').toLowerCase() === val.toLowerCase();
            return false;
          })
        );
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
      single() {
        isSingle = true;
        return builder;
      },
      maybeSingle() {
        isMaybeSingle = true;
        return builder;
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      }
    };
    return builder;
  }

  const client: any = {
    from: (table: string) => makeQuery(table),
    rpc: async (fnName: string, params: any) => {
      if (state.simulateMissing026 && fnName.includes('staff_')) {
        return { data: null, error: makeMissing026Err(fnName) };
      }

      const nowIso = new Date().toISOString();
      if (fnName === 'morajaws_approve_staff_leave_tx') {
        const reqRow = tables.staff_leave_requests.find(r => r.id === params.p_request_id);
        if (!reqRow) {
          return { data: { success: false, code: 'NOT_FOUND', message: 'Pengajuan tidak ditemukan.' }, error: null };
        }
        const actorPol = tables.staff_leave_role_policies.find(p => p.role_code === params.p_actor_role);
        if (reqRow.user_id === params.p_actor_id && !actorPol?.auto_approve_own_request) {
          return {
            data: {
              success: false,
              code: 'SELF_APPROVAL_FORBIDDEN',
              message: 'Tidak diperbolehkan menyetujui pengajuan sendiri.'
            },
            error: null
          };
        }
        if (reqRow.status !== 'PENDING') {
          return {
            data: {
              success: false,
              code: 'INVALID_STATUS_TRANSITION',
              message: `Pengajuan sudah berstatus ${reqRow.status}.`
            },
            error: null
          };
        }
        reqRow.status = 'APPROVED';
        reqRow.reviewed_by_id = params.p_actor_id;
        reqRow.reviewed_by_name = params.p_actor_name;
        reqRow.reviewed_at = nowIso;
        reqRow.updated_at = nowIso;
        return { data: { success: true, request: clone(reqRow), quotaDeductedDays: 0 }, error: null };
      }

      if (fnName === 'morajaws_create_direct_staff_schedule_tx') {
        const isAuto = Boolean(params.p_metadata?.autoGenerated || params.p_metadata?.scheduleSource === 'auto');
        const schedSource = isAuto ? 'auto' : params.p_entry_source;
        const reqRow = {
          id: params.p_request_id,
          user_id: params.p_target_user_id,
          user_name_snapshot: params.p_target_user_name,
          user_role_snapshot: params.p_target_user_role,
          contractor_id_snapshot: params.p_contractor_id || null,
          contractor_snapshot: params.p_contractor || null,
          area_snapshot: params.p_area || null,
          entry_source: params.p_entry_source,
          leave_type: params.p_leave_type,
          start_date: params.p_start_date,
          end_date: params.p_end_date,
          total_days: 1,
          quota_deducted_days: 0,
          reason: params.p_reason,
          status: 'APPROVED',
          submitted_by_id: params.p_actor_id,
          submitted_by_name: params.p_actor_name,
          submitted_by_role: params.p_actor_role,
          reviewed_by_id: params.p_actor_id,
          reviewed_by_name: params.p_actor_name,
          reviewed_by_role: params.p_actor_role,
          reviewed_at: nowIso,
          auto_approved: true,
          metadata: clone(params.p_metadata || {}),
          created_at: nowIso,
          updated_at: nowIso
        };
        tables.staff_leave_requests.push(reqRow);

        const existingSched = tables.staff_work_schedules.find(
          s => s.user_id === params.p_target_user_id && s.schedule_date === params.p_start_date && s.status === 'APPROVED'
        );
        if (existingSched) {
          existingSched.status = 'SUPERSEDED';
          existingSched.updated_at = nowIso;
        }
        const schedRow = {
          id: `sws_${crypto.randomBytes(5).toString('hex')}`,
          request_id: reqRow.id,
          user_id: params.p_target_user_id,
          contractor_id_snapshot: params.p_contractor_id || null,
          contractor_snapshot: params.p_contractor || null,
          area_snapshot: params.p_area || null,
          schedule_date: params.p_start_date,
          leave_type: params.p_leave_type,
          deducts_quota: false,
          status: 'APPROVED',
          source: schedSource,
          notes: params.p_reason,
          approved_by_id: params.p_actor_id,
          approved_by_name: params.p_actor_name,
          approved_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso
        };
        tables.staff_work_schedules.push(schedRow);
        return { data: { success: true, request: clone(reqRow), schedules: [clone(schedRow)] }, error: null };
      }

      return { data: { success: false, code: 'UNKNOWN_RPC', message: `Unsupported RPC ${fnName}` }, error: null };
    }
  };

  return { client, tables, state };
}

async function httpJson(
  baseUrl: string,
  method: string,
  path: string,
  token?: string,
  body?: any
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, json: parsed };
}

async function setupServerFixture() {
  const todayWib = getJakartaDateWib();
  const currentMonth = todayWib.slice(0, 7);
  const todayOffGroup = getRosterOffGroupForDate(todayWib);
  const passwordHash = await hashPasswordWithBcrypt('Secret123!');

  const makeUserRow = (u: {
    id: string;
    name: string;
    username: string;
    email: string;
    role: string;
    contractorId: string | null;
    contractor: string | null;
    area: string | null;
    leaveGroup?: number | null;
    extraPayload?: Record<string, any>;
  }) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    email: u.email,
    phone: '081234567890',
    role: u.role,
    contractor_id: u.contractorId,
    contractor: u.contractor,
    area: u.area,
    active: true,
    is_deleted: false,
    is_archived: false,
    session_version: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    payload: {
      id: u.id,
      name: u.name,
      username: u.username,
      email: u.email,
      phone: '081234567890',
      role: u.role,
      contractorId: u.contractorId,
      contractor: u.contractor,
      area: u.area,
      active: true,
      isDeleted: false,
      sessionVersion: 1,
      passwordHash,
      leaveGroup: u.leaveGroup ?? null,
      ...(u.extraPayload || {})
    }
  });

  const makeWoRow = (id: string, woNumber: string) => ({
    id,
    wo_number: woNumber,
    customer_id: 'CUST-1001',
    customer_name: 'Pelanggan Uji',
    customer_phone: '081111111111',
    address: 'Jl. Sudirman Jakarta',
    contractor_id: 'ctr-alpha',
    contractor_name: 'PT Alpha',
    contactor_name: 'PT Alpha',
    area: 'Jakarta',
    appointment_date: todayWib,
    slot_time: '09:00 - 11:00',
    status_wo_installer: 'Unassigned',
    status_wo_agent: 'Open',
    installer_id: null,
    installer_user_id: null,
    installer_name: null,
    is_deleted: false,
    is_archived: false,
    updated_at: '2026-01-01T00:00:00Z',
    payload: {
      id,
      woNumber,
      customerId: 'CUST-1001',
      customerName: 'Pelanggan Uji',
      customerPhone: '081111111111',
      address: 'Jl. Sudirman Jakarta',
      contractorId: 'ctr-alpha',
      contractorName: 'PT Alpha',
      contactorName: 'PT Alpha',
      area: 'Jakarta',
      appointmentDate: todayWib,
      appointmentSlot: '09:00 - 11:00',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'Open',
      isDeleted: false
    }
  });

  const mock = createLeaveApiSupabaseMock({
    users: [
      makeUserRow({
        id: 'admin-api-1',
        name: 'Super Admin API',
        username: 'admin_api',
        email: 'admin_api@morajaws.id',
        role: 'super_admin',
        contractorId: null,
        contractor: null,
        area: null
      }),
      makeUserRow({
        id: 'leader-jkt-1',
        name: 'Leader Jakarta API',
        username: 'leader_jkt_api',
        email: 'leader_jkt@morajaws.id',
        role: 'leader',
        contractorId: 'ctr-alpha',
        contractor: 'PT Alpha',
        area: 'Jakarta'
      }),
      makeUserRow({
        id: 'inst-jkt-1',
        name: 'Teknisi Jakarta Satu',
        username: 'inst_jkt_1',
        email: 'inst_jkt_1@morajaws.id',
        role: 'installer',
        contractorId: 'ctr-alpha',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        leaveGroup: todayOffGroup,
        extraPayload: {
          customMarker: 'KEEP_ME_INTACT',
          fcmToken: 'fcm_token_xyz'
        }
      }),
      makeUserRow({
        id: 'inst-bdg-1',
        name: 'Teknisi Bandung Satu',
        username: 'inst_bdg_1',
        email: 'inst_bdg_1@morajaws.id',
        role: 'installer',
        contractorId: 'ctr-beta',
        contractor: 'PT Beta',
        area: 'Bandung',
        leaveGroup: 1
      })
    ],
    workOrders: [
      makeWoRow('wo-prepub-1', 'WO-PREPUB-001'),
      makeWoRow('wo-blocked-1', 'WO-BLOCKED-002'),
      makeWoRow('wo-missing026-1', 'WO-FAILOPEN-003')
    ],
    notifications: [
      {
        id: 'notif-jkt-unread',
        user_id: 'inst-jkt-1',
        notification_type: 'staff_schedule_assigned',
        title: 'Jadwal Jakarta',
        message: 'Notifikasi khusus teknisi Jakarta',
        entity_type: 'staff_work_schedule',
        entity_id: 'sws-1',
        target_tab: 'my_profile',
        severity: 'info',
        is_read: false,
        is_dismissed: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'notif-bdg-secret',
        user_id: 'inst-bdg-1',
        notification_type: 'leave_request_approved',
        title: 'Rahasia Bandung',
        message: 'Notifikasi milik teknisi Bandung',
        entity_type: 'staff_leave_request',
        entity_id: 'slr-bdg-1',
        target_tab: 'my_profile',
        severity: 'success',
        is_read: false,
        is_dismissed: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ]
  });

  const envSnapshot = captureEnvSnapshot();
  const opDbHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);
  const savedSessions = cloneJsonSafe(SERVER_SESSIONS);

  setSupabaseBackendClientForTesting(mock.client);
  SERVER_SESSIONS.length = 0;

  const registerSession = (
    token: string,
    userId: string,
    username: string,
    name: string,
    role: 'super_admin' | 'dispatch' | 'leader' | 'installer',
    contractor?: string
  ) => {
    SERVER_SESSIONS.push({
      sessionId: `sess_${userId}`,
      token,
      userId,
      username,
      name,
      role,
      contractor,
      sessionVersion: 1,
      loginAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      status: 'active'
    });
  };

  registerSession('tok-admin', 'admin-api-1', 'admin_api', 'Super Admin API', 'super_admin');
  registerSession('tok-leader-jkt', 'leader-jkt-1', 'leader_jkt_api', 'Leader Jakarta API', 'leader', 'PT Alpha');
  registerSession('tok-inst-jkt', 'inst-jkt-1', 'inst_jkt_1', 'Teknisi Jakarta Satu', 'installer', 'PT Alpha');
  registerSession('tok-inst-bdg', 'inst-bdg-1', 'inst_bdg_1', 'Teknisi Bandung Satu', 'installer', 'PT Beta');

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as any;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    todayWib,
    currentMonth,
    todayOffGroup,
    mock,
    cleanup: async () => {
      try {
        await closeHttpServer(server);
      } finally {
        SERVER_SESSIONS.splice(0, SERVER_SESSIONS.length, ...(Array.isArray(savedSessions) ? savedSessions : []));
        resetSupabaseBackendClientForTesting();
        restoreEnvSnapshot(envSnapshot);
        const opDbHashAfter = computeFileSha256(OPERATIONAL_DB_FILE);
        assert.equal(
          opDbHashAfter,
          opDbHashBefore,
          'Operational database data/morajaws_database.json must not change during staffLeaveApi.test.ts'
        );
      }
    }
  };
}

test('HTTP API: PUT /api/leave/roster enforces role & leader scope, preserves unrelated users.payload keys, and writes audit logs', async () => {
  const fx = await setupServerFixture();
  try {
    // 1. Out-of-scope leader (Jakarta trying to edit Bandung installer) -> 403 OUT_OF_APPROVER_SCOPE
    const outScopeRes = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-leader-jkt', {
      targetUserId: 'inst-bdg-1',
      leaveGroup: 2
    });
    assert.equal(outScopeRes.status, 403);
    assert.equal(outScopeRes.json.code, 'OUT_OF_APPROVER_SCOPE');

    // 2. Non-admin installer calling PUT /api/leave/roster -> 403 FORBIDDEN_ROLE
    const nonAdminRes = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-inst-jkt', {
      targetUserId: 'inst-jkt-1',
      leaveGroup: 2
    });
    assert.equal(nonAdminRes.status, 403);
    assert.equal(nonAdminRes.json.code, 'FORBIDDEN_ROLE');

    // 3. In-scope leader updating inst-jkt-1 leaveGroup -> 200, keeps customMarker/fcmToken/passwordHash intact
    const nextGroup = fx.todayOffGroup === 4 ? 2 : 4;
    const okGroupRes = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-leader-jkt', {
      targetUserId: 'inst-jkt-1',
      leaveGroup: nextGroup
    });
    assert.equal(okGroupRes.status, 200);
    assert.equal(okGroupRes.json.data.leaveGroup, nextGroup);

    const updatedUser = fx.mock.tables.users.find(u => u.id === 'inst-jkt-1')!;
    assert.equal(updatedUser.payload.leaveGroup, nextGroup);
    assert.equal(updatedUser.payload.customMarker, 'KEEP_ME_INTACT');
    assert.equal(updatedUser.payload.fcmToken, 'fcm_token_xyz');
    assert.ok(updatedUser.payload.passwordHash);

    const auditEntry = fx.mock.tables.activity_logs.find(l => l.action === 'STAFF_ROSTER_GROUP_UPDATED') ||
      fx.mock.tables.audit_logs.find(l => l.action === 'STAFF_ROSTER_GROUP_UPDATED');
    assert.ok(auditEntry);
  } finally {
    await fx.cleanup();
  }
});

test('HTTP API: self-approval is rejected (403) and PATCH /api/profile enforces password confirmation, unique username (409), and forbidden fields (400)', async () => {
  const fx = await setupServerFixture();
  try {
    // 1. Leader submits own leave request and tries to self-approve -> 403 SELF_APPROVAL_FORBIDDEN
    const submitRes = await httpJson(fx.baseUrl, 'POST', '/api/staff-leave/requests', 'tok-leader-jkt', {
      leaveType: 'CUTI',
      startDate: fx.todayWib,
      endDate: fx.todayWib,
      reason: 'Keperluan keluarga'
    });
    assert.equal(submitRes.status, 200);
    const reqId = submitRes.json.data.request.id;

    const selfApproveRes = await httpJson(
      fx.baseUrl,
      'POST',
      `/api/staff-leave/requests/${encodeURIComponent(reqId)}/approve`,
      'tok-leader-jkt',
      {}
    );
    assert.equal(selfApproveRes.status, 403);
    assert.equal(selfApproveRes.json.code, 'SELF_APPROVAL_FORBIDDEN');

    // 2. PATCH /api/profile without currentPassword -> 400 CURRENT_PASSWORD_REQUIRED
    const noPwRes = await httpJson(fx.baseUrl, 'PATCH', '/api/profile', 'tok-inst-jkt', {
      name: 'Teknisi Baru',
      phone: '081999888777',
      email: 'inst_jkt_1@morajaws.id',
      username: 'inst_jkt_1'
    });
    assert.equal(noPwRes.status, 400);
    assert.equal(noPwRes.json.code, 'CURRENT_PASSWORD_REQUIRED');

    // 3. PATCH /api/profile with wrong currentPassword -> 401 INVALID_CURRENT_PASSWORD
    const badPwRes = await httpJson(fx.baseUrl, 'PATCH', '/api/profile', 'tok-inst-jkt', {
      name: 'Teknisi Baru',
      phone: '081999888777',
      email: 'inst_jkt_1@morajaws.id',
      username: 'inst_jkt_1',
      currentPassword: 'WrongPassword!'
    });
    assert.equal(badPwRes.status, 401);
    assert.equal(badPwRes.json.code, 'INVALID_CURRENT_PASSWORD');

    // 4. PATCH /api/profile with duplicate username -> 409 USERNAME_TAKEN
    const dupUserRes = await httpJson(fx.baseUrl, 'PATCH', '/api/profile', 'tok-inst-jkt', {
      name: 'Teknisi Jakarta Satu',
      phone: '081999888777',
      email: 'inst_jkt_1@morajaws.id',
      username: 'inst_bdg_1',
      currentPassword: 'Secret123!'
    });
    assert.equal(dupUserRes.status, 409);
    assert.equal(dupUserRes.json.code, 'USERNAME_TAKEN');

    // 5. PATCH /api/profile with forbidden field (role / leaveGroup) -> 400 FORBIDDEN_PROFILE_FIELDS
    const forbiddenFieldRes = await httpJson(fx.baseUrl, 'PATCH', '/api/profile', 'tok-inst-jkt', {
      name: 'Teknisi Jakarta Satu',
      role: 'super_admin',
      leaveGroup: 4,
      currentPassword: 'Secret123!'
    });
    assert.equal(forbiddenFieldRes.status, 400);
    assert.equal(forbiddenFieldRes.json.code, 'FORBIDDEN_PROFILE_FIELDS');

    // 6. PATCH /api/profile valid update -> 200 and omits raw payload/passwordHash
    const okProfileRes = await httpJson(fx.baseUrl, 'PATCH', '/api/profile', 'tok-inst-jkt', {
      name: 'Teknisi Jakarta Terverifikasi',
      phone: '081999888777',
      currentPassword: 'Secret123!'
    });
    assert.equal(okProfileRes.status, 200);
    assert.equal(okProfileRes.json.success, true);
    assert.equal(okProfileRes.json.user.name, 'Teknisi Jakarta Terverifikasi');
    assert.equal(okProfileRes.json.user.payload, undefined);
    assert.equal(okProfileRes.json.user.passwordHash, undefined);
  } finally {
    await fx.cleanup();
  }
});

test('HTTP API: POST /api/leave/roster/publish turns cycle OFF into single source of truth for attendance gate & 409 WO block, with super_admin-only override', async () => {
  const fx = await setupServerFixture();
  try {
    // 1. Before publish: cycle OFF exists only as draft in roster UI (staff_work_schedules is empty)
    const preRoster = await httpJson(
      fx.baseUrl,
      'GET',
      `/api/leave/roster?month=${encodeURIComponent(fx.currentMonth)}`,
      'tok-leader-jkt'
    );
    assert.equal(preRoster.status, 200);
    assert.equal(preRoster.json.data.publicationStatus, 'NOT_PUBLISHED');
    assert.equal(fx.mock.tables.staff_work_schedules.length, 0);

    // Attendance today STILL requires check-in before publish, and WO assign succeeds (200)
    const preAtt = await httpJson(fx.baseUrl, 'GET', '/api/attendance/today', 'tok-inst-jkt');
    assert.equal(preAtt.status, 200);
    assert.equal(preAtt.json.requireAttendance, true);
    assert.equal(preAtt.json.exemptFromCheckIn, false);

    const preAssign = await httpJson(fx.baseUrl, 'POST', '/api/tickets/assign', 'tok-leader-jkt', {
      ticketId: 'wo-prepub-1',
      installerId: 'inst-jkt-1',
      installerName: 'Teknisi Jakarta Satu',
      slotTime: '09:00 - 11:00'
    });
    assert.equal(preAssign.status, 200);

    // 2. Publish month via Leader -> writes source='auto' APPROVED rows to staff_work_schedules
    const pubRes = await httpJson(fx.baseUrl, 'POST', '/api/leave/roster/publish', 'tok-leader-jkt', {
      month: fx.currentMonth
    });
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.json.data.publicationStatus, 'PUBLISHED');
    assert.ok(pubRes.json.data.publishedCount >= 1);
    const todaySched = fx.mock.tables.staff_work_schedules.find(
      s => s.user_id === 'inst-jkt-1' && s.schedule_date === fx.todayWib && s.status === 'APPROVED'
    );
    assert.ok(todaySched);
    assert.equal(todaySched.source, 'auto');
    assert.equal(todaySched.leave_type, 'LIBUR');

    // 3. After publish: Attendance gate exempts installer today (requireAttendance=false, exemptFromCheckIn=true)
    const postAtt = await httpJson(fx.baseUrl, 'GET', '/api/attendance/today', 'tok-inst-jkt');
    assert.equal(postAtt.status, 200);
    assert.equal(postAtt.json.requireAttendance, false);
    assert.equal(postAtt.json.exemptFromCheckIn, true);
    assert.equal(postAtt.json.leaveStatus.leaveType, 'LIBUR');

    // 4. After publish: Assigning WO to installer on LIBUR date returns 409 INSTALLER_ON_LEAVE
    const blockedAssign = await httpJson(fx.baseUrl, 'POST', '/api/tickets/assign', 'tok-leader-jkt', {
      ticketId: 'wo-blocked-1',
      installerId: 'inst-jkt-1',
      installerName: 'Teknisi Jakarta Satu',
      slotTime: '09:00 - 11:00'
    });
    assert.equal(blockedAssign.status, 409);
    assert.equal(blockedAssign.json.code, 'INSTALLER_ON_LEAVE');

    // 5. Leave override attempted by leader -> 403 FORBIDDEN_LEAVE_OVERRIDE
    const leaderOverride = await httpJson(fx.baseUrl, 'POST', '/api/tickets/assign', 'tok-leader-jkt', {
      ticketId: 'wo-blocked-1',
      installerId: 'inst-jkt-1',
      installerName: 'Teknisi Jakarta Satu',
      slotTime: '09:00 - 11:00',
      leaveOverride: true,
      leaveOverrideReason: 'Leader mencoba override'
    });
    assert.equal(leaderOverride.status, 403);
    assert.equal(leaderOverride.json.code, 'FORBIDDEN_LEAVE_OVERRIDE');

    // 6. Leave override by super_admin -> 200 OK
    const adminOverride = await httpJson(fx.baseUrl, 'POST', '/api/tickets/assign', 'tok-admin', {
      ticketId: 'wo-blocked-1',
      installerId: 'inst-jkt-1',
      installerName: 'Teknisi Jakarta Satu',
      slotTime: '09:00 - 11:00',
      leaveOverride: true,
      leaveOverrideReason: 'Kebutuhan darurat disetujui Superadmin'
    });
    assert.equal(adminOverride.status, 200);
    assert.equal(adminOverride.json.success, true);
  } finally {
    await fx.cleanup();
  }
});

test('HTTP API: /api/sync/delta loads scoped staff_notifications and blocks reading/dismissing another user notifications', async () => {
  const fx = await setupServerFixture();
  try {
    // 1. /api/sync/delta as inst-jkt-1 sees ONLY notif-jkt-unread, never notif-bdg-secret
    const deltaRes = await httpJson(
      fx.baseUrl,
      'GET',
      '/api/sync/delta?since=2026-01-01T00:00:00.000Z',
      'tok-inst-jkt'
    );
    assert.equal(deltaRes.status, 200);
    assert.equal(deltaRes.json.staffNotificationUnreadCount, 1);
    assert.equal(deltaRes.json.staffNotifications.length, 1);
    assert.equal(deltaRes.json.staffNotifications[0].id, 'notif-jkt-unread');

    // 2. inst-jkt-1 cannot mark inst-bdg-1 notification read or dismissed (404, owner state untouched)
    const crossRead = await httpJson(
      fx.baseUrl,
      'POST',
      '/api/staff-notifications/notif-bdg-secret/read',
      'tok-inst-jkt',
      {}
    );
    assert.equal(crossRead.status, 404);

    const crossDismiss = await httpJson(
      fx.baseUrl,
      'POST',
      '/api/notifications/notif-bdg-secret/dismiss',
      'tok-inst-jkt',
      {}
    );
    assert.equal(crossDismiss.status, 404);

    const ownerNotif = fx.mock.tables.staff_notifications.find(n => n.id === 'notif-bdg-secret')!;
    assert.equal(ownerNotif.is_read, false);
    assert.equal(ownerNotif.is_dismissed, false);

    // 3. inst-jkt-1 CAN read own notification -> unread count drops to 0
    const ownRead = await httpJson(
      fx.baseUrl,
      'POST',
      '/api/staff-notifications/notif-jkt-unread/read',
      'tok-inst-jkt',
      {}
    );
    assert.equal(ownRead.status, 200);
    const deltaAfter = await httpJson(
      fx.baseUrl,
      'GET',
      '/api/sync/delta?since=2026-01-01T00:00:00.000Z',
      'tok-inst-jkt'
    );
    assert.equal(deltaAfter.status, 200);
    assert.equal(deltaAfter.json.staffNotificationUnreadCount, 0);
  } finally {
    await fx.cleanup();
  }
});

test('HTTP API pre-migration resilience: ONLY /api/leave/*, /api/staff-leave/*, /api/notifications* and /api/staff-notifications* return 503; login, attendance, WO assign, and /api/sync/delta stay 200 fail-open with warning logs', async () => {
  const fx = await setupServerFixture();
  fx.mock.state.simulateMissing026 = true;

  const capturedWarns: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: any[]) => {
    capturedWarns.push(args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };

  try {
    // Endpoints backed by Migration 026 MUST return 503 SCHEMA_NOT_INITIALIZED
    const leaveEndpoints: Array<[string, string, string, any?]> = [
      ['GET', `/api/leave/roster?month=${encodeURIComponent(fx.currentMonth)}`, 'tok-leader-jkt'],
      ['PUT', '/api/leave/roster', 'tok-leader-jkt', { targetUserId: 'inst-jkt-1', date: fx.todayWib, status: 'OFF' }],
      ['POST', '/api/leave/roster/publish', 'tok-leader-jkt', { month: fx.currentMonth }],
      ['GET', '/api/staff-leave/requests', 'tok-inst-jkt'],
      ['GET', '/api/staff-notifications', 'tok-inst-jkt'],
      ['GET', '/api/notifications', 'tok-inst-jkt']
    ];
    for (const [method, path, token, body] of leaveEndpoints) {
      const r = await httpJson(fx.baseUrl, method, path, token, body);
      assert.equal(r.status, 503, `Expected 503 for ${method} ${path}, got ${r.status}`);
      assert.equal(r.json.code, 'SCHEMA_NOT_INITIALIZED');
    }

    // Core operational endpoints MUST stay 200 OK (fail-open)
    const loginRes = await httpJson(fx.baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'inst_jkt_1',
      password: 'Secret123!'
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json.success, true);

    const attResInst = await httpJson(fx.baseUrl, 'GET', '/api/attendance/today', 'tok-inst-jkt');
    // Intentional security hardening (fail-closed): subject roles (installer/dispatch) cannot
    // proceed through /api/attendance/today when staff_work_schedules is missing/unverifiable.
    assert.equal(attResInst.status, 503);
    assert.equal(attResInst.json.success, false);
    assert.equal(attResInst.json.code, 'STAFF_LEAVE_STATUS_UNAVAILABLE');
    assert.equal(attResInst.json.verificationFailed, true);
    assert.equal(attResInst.json.schemaMissing, true);

    // Non-subject roles (leader) stay fail-open (200 OK) with [Fail-Open] warning log.
    const attResLeader = await httpJson(fx.baseUrl, 'GET', '/api/attendance/today', 'tok-leader-jkt');
    assert.equal(attResLeader.status, 200);
    assert.equal(attResLeader.json.success, true);

    const assignRes = await httpJson(fx.baseUrl, 'POST', '/api/tickets/assign', 'tok-leader-jkt', {
      ticketId: 'wo-missing026-1',
      installerId: 'inst-jkt-1',
      installerName: 'Teknisi Jakarta Satu',
      slotTime: '09:00 - 11:00'
    });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.json.success, true);

    const deltaRes = await httpJson(
      fx.baseUrl,
      'GET',
      '/api/sync/delta?since=2026-01-01T00:00:00.000Z',
      'tok-inst-jkt'
    );
    assert.equal(deltaRes.status, 200);
    assert.equal(deltaRes.json.success, true);
    assert.deepEqual(deltaRes.json.staffNotifications, []);
    assert.equal(deltaRes.json.staffNotificationUnreadCount, 0);

    // Confirm fail-open warnings were emitted
    const failOpenLogs = capturedWarns.filter(msg => msg.includes('[Fail-Open]'));
    assert.ok(failOpenLogs.length >= 3, `Expected >= 3 [Fail-Open] warning logs, got ${failOpenLogs.length}`);
  } finally {
    console.warn = origWarn;
    await fx.cleanup();
  }
});

test('HTTP API: Superadmin global scope sees all active roles, Leader fail-closed rejects spoofing, and PUT /api/leave/roster RESET_ROSTER preserves history + writes audit log', async () => {
  const fx = await setupServerFixture();
  try {
    // Seed a dispatch user and an unverified leader (blank area) to test global vs fail-closed rules
    const pwHash = fx.mock.tables.users[0].payload.passwordHash;
    fx.mock.tables.users.push(
      {
        id: 'disp-api-1',
        name: 'Dispatch API',
        username: 'disp_api',
        email: 'disp@morajaws.id',
        phone: '081234567890',
        role: 'dispatch',
        contractor_id: 'ctr-alpha',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        active: true,
        is_deleted: false,
        is_archived: false,
        session_version: 1,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        payload: {
          id: 'disp-api-1',
          name: 'Dispatch API',
          username: 'disp_api',
          email: 'disp@morajaws.id',
          role: 'dispatch',
          contractorId: 'ctr-alpha',
          contractor: 'PT Alpha',
          area: 'Jakarta',
          active: true,
          isDeleted: false,
          sessionVersion: 1,
          passwordHash: pwHash,
          leaveGroup: null
        }
      },
      {
        id: 'leader-noarea-1',
        name: 'Leader Tanpa Area',
        username: 'leader_noarea',
        email: 'lno@morajaws.id',
        phone: '081234567890',
        role: 'leader',
        contractor_id: 'ctr-alpha',
        contractor: 'PT Alpha',
        area: '',
        active: true,
        is_deleted: false,
        is_archived: false,
        session_version: 1,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        payload: {
          id: 'leader-noarea-1',
          name: 'Leader Tanpa Area',
          username: 'leader_noarea',
          email: 'lno@morajaws.id',
          role: 'leader',
          contractorId: 'ctr-alpha',
          contractor: 'PT Alpha',
          area: '',
          active: true,
          isDeleted: false,
          sessionVersion: 1,
          passwordHash: pwHash
        }
      }
    );
    SERVER_SESSIONS.push({
      sessionId: 'sess_leader_noarea',
      token: 'tok-leader-noarea',
      userId: 'leader-noarea-1',
      username: 'leader_noarea',
      name: 'Leader Tanpa Area',
      role: 'leader',
      contractor: 'PT Alpha',
      sessionVersion: 1,
      loginAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      status: 'active'
    });

    // 1. Superadmin roster returns ALL active roles (super_admin, leader, dispatch, installer) with read-only flags on Installer rows
    const adminRoster = await httpJson(
      fx.baseUrl,
      'GET',
      `/api/leave/roster?month=${encodeURIComponent(fx.currentMonth)}`,
      'tok-admin'
    );
    assert.equal(adminRoster.status, 200);
    const adminRows: any[] = adminRoster.json.data.staffRows || [];
    const roles = new Set(adminRows.map((r: any) => r.role));
    assert.equal(roles.has('super_admin'), true);
    assert.equal(roles.has('leader'), true);
    assert.equal(roles.has('dispatch'), true);
    assert.equal(roles.has('installer'), true);
    const instAdminRow = adminRows.find(r => r.userId === 'inst-jkt-1');
    const dispAdminRow = adminRows.find(r => r.userId === 'disp-api-1');
    assert.equal(instAdminRow?.canManage, false);
    assert.equal(instAdminRow?.readOnlyReason, 'READ ONLY — MANAGED BY LEADER');
    assert.equal(dispAdminRow?.canManage, true);
    assert.equal(dispAdminRow?.readOnlyReason, null);

    // 1b. Superadmin MUST receive 403 INSTALLER_MANAGED_BY_LEADER when mutating Installers or Installer schedule rules
    const day05 = `${fx.currentMonth}-05`;
    const day06 = `${fx.currentMonth}-06`;
    const adminEditInst = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-admin', {
      targetUserId: 'inst-jkt-1',
      date: day05,
      status: 'OFF'
    });
    assert.equal(adminEditInst.status, 403);
    assert.equal(adminEditInst.json.code, 'INSTALLER_MANAGED_BY_LEADER');

    const adminDirectInst = await httpJson(fx.baseUrl, 'POST', '/api/staff-leave/direct-schedule', 'tok-admin', {
      targetUserId: 'inst-jkt-1',
      leaveType: 'LIBUR',
      startDate: day06,
      endDate: day06,
      reason: 'Harus ditolak 403'
    });
    assert.equal(adminDirectInst.status, 403);
    assert.equal(adminDirectInst.json.code, 'INSTALLER_MANAGED_BY_LEADER');

    const adminPreviewInstRole = await httpJson(fx.baseUrl, 'POST', '/api/staff-leave/schedules/auto-preview', 'tok-admin', {
      startDate: `${fx.currentMonth}-01`,
      endDate: `${fx.currentMonth}-07`,
      roleFilter: 'installer'
    });
    assert.equal(adminPreviewInstRole.status, 403);
    assert.equal(adminPreviewInstRole.json.code, 'INSTALLER_MANAGED_BY_LEADER');

    const adminPublishInstOnly = await httpJson(fx.baseUrl, 'POST', '/api/leave/roster/publish', 'tok-admin', {
      month: fx.currentMonth,
      contractor: 'PT Beta',
      area: 'Bandung'
    });
    assert.equal(adminPublishInstOnly.status, 403);
    assert.equal(adminPublishInstOnly.json.code, 'INSTALLER_MANAGED_BY_LEADER');

    const adminRuleInst = await httpJson(fx.baseUrl, 'POST', '/api/staff-leave/rules', 'tok-admin', {
      ruleName: 'Rule Installer Ditolak',
      scopeType: 'role',
      roleCode: 'installer',
      weeklyOffDays: 2,
      rotationMode: 'rotating'
    });
    assert.equal(adminRuleInst.status, 403);
    assert.equal(adminRuleInst.json.code, 'INSTALLER_MANAGED_BY_LEADER');

    // 1c. Superadmin CAN manage non-Installer disp-api-1 via roster & direct schedule
    const adminEditDisp = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-admin', {
      targetUserId: 'disp-api-1',
      date: day05,
      status: 'OFF',
      reason: 'Libur dispatch oleh Superadmin'
    });
    assert.equal(adminEditDisp.status, 200);
    const adminDirectDisp = await httpJson(fx.baseUrl, 'POST', '/api/staff-leave/direct-schedule', 'tok-admin', {
      targetUserId: 'disp-api-1',
      leaveType: 'LIBUR',
      startDate: day06,
      endDate: day06,
      reason: 'Kompensasi dispatch'
    });
    assert.equal(adminDirectDisp.status, 200);

    // 2. Leader with missing area sees only self (read-only), empty team, cannot reset
    const noAreaRoster = await httpJson(
      fx.baseUrl,
      'GET',
      `/api/leave/roster?month=${encodeURIComponent(fx.currentMonth)}`,
      'tok-leader-noarea'
    );
    assert.equal(noAreaRoster.status, 200);
    assert.equal(noAreaRoster.json.data.canEdit, false);
    assert.equal(noAreaRoster.json.data.canManageInstallers, false);
    assert.equal(noAreaRoster.json.data.isSelfOnly, true);
    assert.equal(noAreaRoster.json.data.availableTeams.length, 0);
    assert.equal(noAreaRoster.json.data.staffRows.length, 1);
    assert.equal(noAreaRoster.json.data.staffRows[0].userId, 'leader-noarea-1');
    assert.equal(noAreaRoster.json.data.staffRows[0].canManage, false);

    const noAreaReset = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-leader-noarea', {
      action: 'RESET_ROSTER',
      month: fx.currentMonth,
      dryRun: true
    });
    assert.equal(noAreaReset.status, 403);

    // 3. Leader Jakarta auto-preview spoofing userIds or contractor -> 403
    const spoofPreview = await httpJson(
      fx.baseUrl,
      'POST',
      '/api/staff-leave/schedules/auto-preview',
      'tok-leader-jkt',
      {
        startDate: `${fx.currentMonth}-01`,
        endDate: `${fx.currentMonth}-07`,
        userIds: ['inst-bdg-1']
      }
    );
    assert.equal(spoofPreview.status, 403);

    // 4. Leader Jakarta publishes cycle OFF + manual edit on inst-jkt-1, plus protected CUTI on a distinct date
    const pubJkt = await httpJson(fx.baseUrl, 'POST', '/api/leave/roster/publish', 'tok-leader-jkt', {
      month: fx.currentMonth
    });
    assert.equal(pubJkt.status, 200);

    await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-leader-jkt', {
      targetUserId: 'inst-jkt-1',
      date: day05,
      status: 'OFF',
      reason: 'Manual override untuk test reset HTTP'
    });
    await httpJson(fx.baseUrl, 'POST', '/api/staff-leave/direct-schedule', 'tok-leader-jkt', {
      targetUserId: 'inst-jkt-1',
      leaveType: 'CUTI',
      startDate: day06,
      endDate: day06,
      reason: 'Cuti terlindungi test reset HTTP'
    });

    const auditCountBeforeDry = fx.mock.tables.audit_logs.length;

    // 5. Dry-run RESET_ROSTER via PUT /api/leave/roster -> 200, does NOT mutate DB or write audit log
    const dryRes = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-leader-jkt', {
      action: 'RESET_ROSTER',
      month: fx.currentMonth,
      targetUserId: 'inst-jkt-1',
      dryRun: true
    });
    assert.equal(dryRes.status, 200);
    assert.equal(dryRes.json.data.action, 'RESET_ROSTER');
    assert.equal(dryRes.json.data.dryRun, true);
    assert.ok(dryRes.json.data.resettableCount >= 1);
    assert.equal(dryRes.json.data.skippedProtectedCount, 1);
    assert.equal(fx.mock.tables.audit_logs.length, auditCountBeforeDry);

    // 6. Execute committed RESET_ROSTER -> 200, writes STAFF_ROSTER_RESET audit log, preserves CUTI and cancelled history
    const execRes = await httpJson(fx.baseUrl, 'PUT', '/api/leave/roster', 'tok-leader-jkt', {
      action: 'RESET_ROSTER',
      month: fx.currentMonth,
      targetUserId: 'inst-jkt-1',
      dryRun: false,
      reason: 'Reset test HTTP single staff'
    });
    assert.equal(execRes.status, 200);
    assert.equal(execRes.json.data.action, 'RESET_ROSTER');
    assert.equal(execRes.json.data.dryRun, false);
    assert.equal(execRes.json.data.resetCount, dryRes.json.data.resettableCount);
    assert.equal(execRes.json.data.skippedProtectedCount, 1);

    const cutiSched = fx.mock.tables.staff_work_schedules.find(
      s => s.user_id === 'inst-jkt-1' && s.schedule_date === day06 && s.leave_type === 'CUTI'
    );
    assert.equal(cutiSched?.status, 'APPROVED');

    const cancelledHistory = fx.mock.tables.staff_work_schedules.filter(
      s => s.user_id === 'inst-jkt-1' && s.status === 'CANCELLED'
    );
    assert.ok(cancelledHistory.length >= 1);

    const resetAudit = fx.mock.tables.audit_logs.find(a => a.action === 'STAFF_ROSTER_RESET');
    assert.ok(resetAudit, 'Expected STAFF_ROSTER_RESET audit log entry after committed reset');
  } finally {
    await fx.cleanup();
  }
});

test('API Concurrency & Preview: duplicate submit rejected 409, double approve rejected 409, and auto-preview returns dailyCoverageSummary', async () => {
  const fx = await setupServerFixture();
  try {
    const startDate = `${fx.currentMonth}-22`;
    const endDate = `${fx.currentMonth}-23`;

    // 1. Concurrent submit for same user & overlapping dates -> 1 wins (200), 1 fails (409)
    const [r1, r2] = await Promise.all([
      httpJson(fx.baseUrl, 'POST', '/api/staff-leave/requests', 'tok-inst-jkt', {
        leaveType: 'IZIN',
        startDate,
        endDate,
        reason: 'Race submit HTTP 1'
      }),
      httpJson(fx.baseUrl, 'POST', '/api/staff-leave/requests', 'tok-inst-jkt', {
        leaveType: 'IZIN',
        startDate,
        endDate,
        reason: 'Race submit HTTP 2'
      })
    ]);
    const wins = [r1, r2].filter(r => r.status === 200);
    const dups = [r1, r2].filter(r => r.status === 409);
    assert.equal(wins.length, 1);
    assert.equal(dups.length, 1);

    const requestId = wins[0].json.data.request.id;

    // 2. Concurrent approve on same requestId -> 1 wins (200), 1 fails (409 INVALID_STATUS_TRANSITION)
    const [a1, a2] = await Promise.all([
      httpJson(fx.baseUrl, 'POST', `/api/staff-leave/requests/${requestId}/approve`, 'tok-leader-jkt'),
      httpJson(fx.baseUrl, 'POST', `/api/staff-leave/requests/${requestId}/approve`, 'tok-leader-jkt')
    ]);
    const appOk = [a1, a2].filter(r => r.status === 200);
    const appErr = [a1, a2].filter(r => r.status === 409);
    assert.equal(appOk.length, 1);
    assert.equal(appErr.length, 1);

    // 3. Auto-preview returns dailyCoverageSummary with before vs after stats
    const prev = await httpJson(fx.baseUrl, 'POST', '/api/staff-leave/schedules/auto-preview', 'tok-leader-jkt', {
      startDate: `${fx.currentMonth}-22`,
      endDate: `${fx.currentMonth}-24`,
      overrideRotationMode: 'rotating',
      overrideWeeklyOffDays: 1,
      overrideMaxConcurrentOff: 1,
      overrideMinActiveStaff: 0
    });
    assert.equal(prev.status, 200);
    assert.ok(Array.isArray(prev.json.data.dailyCoverageSummary));
    assert.equal(prev.json.data.dailyCoverageSummary.length, 3);
    const s22 = prev.json.data.dailyCoverageSummary[0];
    assert.equal(s22.date, `${fx.currentMonth}-22`);
    assert.ok(s22.totalStaff >= 1);
  } finally {
    await fx.cleanup();
  }
});

