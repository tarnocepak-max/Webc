import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';

import {
  createExpressApp,
  SERVER_SESSIONS,
  getJakartaDateStringServer
} from '../server.ts';

import {
  mergeTicketMessagesSafe,
  hasTicketInstallerAssignment,
  isTicketVisibleInContactCentreQueue,
  matchesContactCentreSearch,
  computeEffectiveUnreadCountsByTicket
} from '../src/components/chat/liveChatStateHelpers.ts';

import type { Ticket, TicketMessage, User } from '../src/types/index.ts';

function getJakartaDateOffset(offsetDays: number): string {
  const baseDateStr = getJakartaDateStringServer(new Date());
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

const TODAY_WIB = getJakartaDateOffset(0);
const YESTERDAY_WIB = getJakartaDateOffset(-1);

const SUPERADMIN_USER: User = {
  id: 'usr_super_lc',
  username: 'super_lc',
  name: 'Superadmin LiveChat',
  role: 'super_admin',
  active: true
};

const DISPATCH_USER: User = {
  id: 'usr_dispatch_lc',
  username: 'dispatch_lc',
  name: 'Dispatch LiveChat',
  role: 'dispatch',
  active: true
};

const LEADER_OTHER_SCOPE: User = {
  id: 'usr_leader_other_lc',
  username: 'leader_other_lc',
  name: 'Leader Scope Lain',
  role: 'leader',
  contractorId: 'ctr_other',
  contractor: 'PT Mitra Lain',
  area: 'Jakarta Selatan',
  active: true
};

const INSTALLER_A: User = {
  id: 'usr_inst_a_lc',
  username: 'inst_a_lc',
  name: 'Teknisi Andi',
  role: 'installer',
  contractorId: 'ctr_fm',
  contractor: 'PT Fiberindo',
  area: 'Bandung 01',
  phone: '081200010001',
  active: true
};

const INSTALLER_B: User = {
  id: 'usr_inst_b_lc',
  username: 'inst_b_lc',
  name: 'Teknisi Budi',
  role: 'installer',
  contractorId: 'ctr_fm',
  contractor: 'PT Fiberindo',
  area: 'Bandung 01',
  phone: '081200010002',
  active: true
};

function makeWoRow(overrides: Record<string, any>) {
  const id = overrides.id || `wo_${Math.random().toString(36).slice(2, 8)}`;
  const woNumber = overrides.wo_number || overrides.woNumber || `WO-${id.toUpperCase()}`;
  const appointmentDate = overrides.appointment_date || overrides.appointmentDate || TODAY_WIB;
  const installerId = overrides.installer_id !== undefined ? overrides.installer_id : overrides.installerId;
  const installerUid = overrides.installer_uid !== undefined ? overrides.installer_uid : overrides.installerUid;
  const installerName = overrides.installer_name !== undefined ? overrides.installer_name : overrides.installerName;

  const basePayload = {
    id,
    woNumber,
    idCustomer: overrides.id_customer || 'CUST-001',
    customerName: overrides.customer_name || `Pelanggan ${woNumber}`,
    customerAddress: 'Jl. Asia Afrika No. 1',
    customerContact: '081299990000',
    contractorId: overrides.contractor_id || 'ctr_fm',
    contractorName: overrides.contractor_name || 'PT Fiberindo',
    contactorName: overrides.contractor_name || 'PT Fiberindo',
    area: overrides.area || 'Bandung 01',
    appointmentDate,
    slotTime: overrides.slot_time || '09:00 - 11:00',
    statusWOAgent: overrides.status_wo_agent || 'In Progress',
    statusWOInstaller: overrides.status_wo_installer || 'Assigned',
    installerId: installerId ?? undefined,
    installerUid: installerUid ?? undefined,
    installerName: installerName ?? undefined,
    assignedTo: installerId ?? installerUid ?? undefined,
    assignedToUid: installerUid ?? installerId ?? undefined,
    isDeleted: false,
    isArchived: false,
    ...(overrides.payload || {})
  };

  return {
    id,
    wo_number: woNumber,
    id_customer: basePayload.idCustomer,
    customer_name: basePayload.customerName,
    customer_address: basePayload.customerAddress,
    customer_contact: basePayload.customerContact,
    contractor_id: basePayload.contractorId,
    contractor_name: basePayload.contractorName,
    contactor_name: basePayload.contactorName,
    area: basePayload.area,
    appointment_date: appointmentDate,
    slot_time: basePayload.slotTime,
    status_wo_agent: basePayload.statusWOAgent,
    status_wo_installer: basePayload.statusWOInstaller,
    installer_id: installerId ?? null,
    installer_uid: installerUid ?? null,
    installer_name: installerName ?? null,
    is_deleted: false,
    is_archived: false,
    created_at: overrides.created_at || '2026-12-01T01:00:00.000Z',
    updated_at: overrides.updated_at || new Date().toISOString(),
    payload: basePayload,
    ...overrides
  };
}

function createMockSupabase(opts: {
  workOrders: any[];
  users: any[];
  messages?: any[];
  installerSessions?: any[];
  installerCurrentLocations?: any[];
}) {
  const workOrders = opts.workOrders.map(w => ({ ...w, payload: { ...(w.payload || {}) } }));
  const users = opts.users.map(u => ({ ...u, payload: { ...(u.payload || {}) } }));
  const messages: any[] = (opts.messages || []).map(m => ({ ...m, payload: { ...(m.payload || {}) } }));
  const auditLogs: any[] = [];
  const installerSessions = (opts.installerSessions || []).map(s => ({ ...s }));
  const installerCurrentLocations = (opts.installerCurrentLocations || []).map(l => ({ ...l }));

  const flags = {
    failTicketMessagesRead: false,
    failTicketMessagesUpdate: false,
    failWorkOrdersRead: false
  };

  const getTableStore = (table: string) => {
    if (table === 'work_orders') return workOrders;
    if (table === 'users') return users;
    if (table === 'ticket_messages') return messages;
    if (table === 'audit_logs') return auditLogs;
    if (table === 'installer_sessions') return installerSessions;
    if (table === 'installer_current_locations') return installerCurrentLocations;
    return [];
  };

  const getValueByPath = (row: any, col: string): any => {
    if (col.startsWith('payload->>')) {
      const key = col.slice('payload->>'.length);
      return row.payload?.[key];
    }
    return row[col] !== undefined ? row[col] : row.payload?.[col];
  };

  const stripQuotes = (v: string) => {
    const trimmed = v.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    return trimmed;
  };

  const applyCondition = (row: any, col: string, op: string, val: any): boolean => {
    const rowVal = getValueByPath(row, col);
    if (op === 'eq') return rowVal === val;
    if (op === 'neq') return rowVal !== val;
    if (op === 'gte') return String(rowVal || '') >= String(val || '');
    if (op === 'lte') return String(rowVal || '') <= String(val || '');
    if (op === 'in') return Array.isArray(val) && val.includes(rowVal);
    if (op === 'contains') {
      if (val && typeof val === 'object' && rowVal && typeof rowVal === 'object') {
        return Object.entries(val).every(([k, expected]) => rowVal[k] === expected);
      }
      return false;
    }
    if (op === 'ilike') {
      const pattern = String(val).replace(/%/g, '').toLowerCase();
      return String(rowVal || '').toLowerCase().includes(pattern);
    }
    return true;
  };

  const evalOr = (row: any, expr: string): boolean => {
    const parts = expr.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    return parts.some(part => {
      const m = part.trim().match(/^([^.]+)\.(eq|ilike)\.(.+)$/);
      if (!m) return false;
      const [, col, op, rawVal] = m;
      return applyCondition(row, col, op, stripQuotes(rawVal));
    });
  };

  const buildQuery = (table: string) => {
    const store = getTableStore(table);
    const filters: Array<(r: any) => boolean> = [];
    let limitVal: number | null = null;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;
    const orders: Array<{ col: string; asc: boolean }> = [];
    let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';
    let opMode: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let writePayload: any = null;
    let countMode: string | null = null;

    const execute = async () => {
      if (table === 'ticket_messages' && opMode === 'select' && flags.failTicketMessagesRead) {
        return { data: null, error: { code: '57014', message: 'Simulated ticket_messages read error' }, count: null };
      }
      if (table === 'ticket_messages' && opMode === 'update' && flags.failTicketMessagesUpdate) {
        return { data: null, error: { code: '57014', message: 'Simulated ticket_messages update error' }, count: null };
      }
      if (table === 'work_orders' && opMode === 'select' && flags.failWorkOrdersRead) {
        return { data: null, error: { code: '57014', message: 'Simulated work_orders read error' }, count: null };
      }

      if (opMode === 'insert') {
        const items = Array.isArray(writePayload) ? writePayload : [writePayload];
        const inserted: any[] = [];
        for (const item of items) {
          const rec = { ...item, id: item.id || `${table}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
          store.push(rec);
          inserted.push(rec);
        }
        const data = singleMode !== 'none' ? inserted[0] || null : inserted;
        return { data, error: null, count: inserted.length };
      }

      if (opMode === 'upsert') {
        const items = Array.isArray(writePayload) ? writePayload : [writePayload];
        const out: any[] = [];
        for (const item of items) {
          const idx = store.findIndex(r => r.id === item.id || (item.wo_number && r.wo_number === item.wo_number));
          if (idx >= 0) {
            store[idx] = { ...store[idx], ...item, payload: { ...(store[idx].payload || {}), ...(item.payload || {}) } };
            out.push(store[idx]);
          } else {
            const rec = { ...item, id: item.id || `${table}_${Date.now()}` };
            store.push(rec);
            out.push(rec);
          }
        }
        const data = singleMode !== 'none' ? out[0] || null : out;
        return { data, error: null, count: out.length };
      }

      if (opMode === 'update') {
        const matched = store.filter(r => filters.every(fn => fn(r)));
        for (const r of matched) {
          Object.assign(r, writePayload);
          if (writePayload.payload) {
            r.payload = { ...(r.payload || {}), ...writePayload.payload };
          }
        }
        const data = singleMode !== 'none' ? matched[0] || null : matched;
        return { data, error: null, count: matched.length };
      }

      let rows = store.filter(r => filters.every(fn => fn(r)));
      const totalCount = rows.length;
      if (orders.length > 0) {
        rows = [...rows].sort((a, b) => {
          for (const o of orders) {
            const av = String(a[o.col] ?? '');
            const bv = String(b[o.col] ?? '');
            const cmp = o.asc ? av.localeCompare(bv) : bv.localeCompare(av);
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
      }
      if (rangeFrom !== null && rangeTo !== null) {
        rows = rows.slice(rangeFrom, rangeTo + 1);
      } else if (limitVal !== null) {
        rows = rows.slice(0, limitVal);
      }

      if (singleMode === 'single') {
        if (rows.length === 0) return { data: null, error: { code: 'PGRST116', message: 'Not found' }, count: 0 };
        return { data: rows[0], error: null, count: 1 };
      }
      if (singleMode === 'maybeSingle') {
        return { data: rows[0] || null, error: null, count: rows.length };
      }
      return { data: rows, error: null, count: countMode ? totalCount : rows.length };
    };

    const builder: any = {
      select: (_cols?: string, opts?: { count?: string }) => {
        if (opts?.count) countMode = opts.count;
        return builder;
      },
      insert: (payload: any) => {
        opMode = 'insert';
        writePayload = payload;
        return builder;
      },
      upsert: (payload: any) => {
        opMode = 'upsert';
        writePayload = payload;
        return builder;
      },
      update: (payload: any) => {
        opMode = 'update';
        writePayload = payload;
        return builder;
      },
      eq: (col: string, val: any) => {
        filters.push(r => applyCondition(r, col, 'eq', val));
        return builder;
      },
      neq: (col: string, val: any) => {
        filters.push(r => applyCondition(r, col, 'neq', val));
        return builder;
      },
      gte: (col: string, val: any) => {
        filters.push(r => applyCondition(r, col, 'gte', val));
        return builder;
      },
      lte: (col: string, val: any) => {
        filters.push(r => applyCondition(r, col, 'lte', val));
        return builder;
      },
      in: (col: string, val: any[]) => {
        filters.push(r => applyCondition(r, col, 'in', val));
        return builder;
      },
      contains: (col: string, val: any) => {
        filters.push(r => applyCondition(r, col, 'contains', val));
        return builder;
      },
      ilike: (col: string, val: string) => {
        filters.push(r => applyCondition(r, col, 'ilike', val));
        return builder;
      },
      or: (expr: string) => {
        filters.push(r => evalOr(r, expr));
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orders.push({ col, asc: opts?.ascending !== false });
        return builder;
      },
      limit: (n: number) => {
        limitVal = n;
        return builder;
      },
      range: (from: number, to: number) => {
        rangeFrom = from;
        rangeTo = to;
        return builder;
      },
      single: () => {
        singleMode = 'single';
        return execute();
      },
      maybeSingle: () => {
        singleMode = 'maybeSingle';
        return execute();
      },
      then: (resolve: any, reject: any) => execute().then(resolve, reject)
    };
    return builder;
  };

  return {
    client: { from: (table: string) => buildQuery(table) } as any,
    flags,
    getMessages: () => messages,
    getInstallerSessions: () => installerSessions,
    getInstallerLocations: () => installerCurrentLocations
  };
}

function makeSession(token: string, user: User) {
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  return {
    sessionId: `sess_${user.id}`,
    token,
    userId: user.id,
    username: user.username!,
    name: user.name,
    role: user.role,
    contractor: user.contractor,
    contractorId: user.contractorId,
    area: user.area,
    phone: user.phone,
    sessionVersion: 1,
    loginAt: nowIso,
    lastActivityAt: nowIso,
    expiresAt: futureIso,
    status: 'active' as const,
    ipAddress: '127.0.0.1',
    userAgent: 'LiveChatVisibilityTestSuite',
    deviceType: user.role === 'installer' ? ('mobile' as const) : ('desktop' as const)
  };
}

async function startLiveChatTestServer(workOrders: any[], seededMessages: any[] = [], enableGpsForInstallerA = true) {
  const prevSupabaseUrl = process.env.SUPABASE_URL;
  const prevSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://mock-project.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock_service_role_key_for_test';

  const dbUsers = [SUPERADMIN_USER, DISPATCH_USER, LEADER_OTHER_SCOPE, INSTALLER_A, INSTALLER_B].map(u => ({
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    contractor_id: u.contractorId || null,
    contractor: u.contractor || null,
    area: u.area || null,
    phone: u.phone || null,
    active: true,
    is_deleted: false,
    session_version: 1,
    payload: u
  }));

  const nowIso = new Date().toISOString();
  const gpsUsers = enableGpsForInstallerA ? [INSTALLER_A, INSTALLER_B] : [INSTALLER_B];
  const seededInstallerSessions = gpsUsers.map(u => ({
    id: `inst_sess_${u.id}`,
    installer_id: u.id,
    session_id: `sess_${u.id}`,
    login_at: nowIso,
    last_heartbeat_at: nowIso,
    last_location_at: nowIso,
    online_status: 'Online',
    location_status: 'Location Fresh',
    session_status: 'active',
    created_at: nowIso,
    updated_at: nowIso
  }));
  const seededInstallerCurrentLocations = gpsUsers.map(u => ({
    installer_id: u.id,
    installer_name: u.name,
    latitude: -6.9175,
    longitude: 107.6191,
    accuracy: 10,
    location_status: 'Location Fresh',
    online_status: 'Online',
    last_location_at: nowIso,
    updated_at: nowIso
  }));

  const mock = createMockSupabase({
    workOrders,
    users: dbUsers,
    messages: seededMessages,
    installerSessions: seededInstallerSessions,
    installerCurrentLocations: seededInstallerCurrentLocations
  });
  setSupabaseBackendClientForTesting(mock.client);

  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;
  SERVER_SESSIONS.push(
    makeSession('tok_super_lc', SUPERADMIN_USER),
    makeSession('tok_dispatch_lc', DISPATCH_USER),
    makeSession('tok_leader_other_lc', LEADER_OTHER_SCOPE),
    makeSession('tok_inst_a_lc', INSTALLER_A),
    makeSession('tok_inst_b_lc', INSTALLER_B)
  );

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const api = async (method: string, routePath: string, token: string, body?: any) => {
    const res = await fetch(`${baseUrl}${routePath}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  const cleanup = async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
    if (prevSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevSupabaseUrl;
    if (prevSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupabaseKey;
  };

  return { api, mock, cleanup };
}

// ============================================================================
// 1. PERSISTENCE TESTS
// ============================================================================
test('Persistence: Installer GPS rejected (403) preserves failed optimistic draft; retry with same clientMessageId deduplicates cleanly', async () => {
  const woToday = makeWoRow({
    id: 'wo-persist-1',
    wo_number: 'WO-PERSIST-001',
    appointment_date: TODAY_WIB,
    installer_uid: INSTALLER_A.id,
    installer_name: INSTALLER_A.name
  });

  // 1A: Start server WITHOUT GPS session for Installer A -> 403 GPS error
  const noGpsCtx = await startLiveChatTestServer([woToday], [], false);
  try {
    const blocked = await noGpsCtx.api('POST', '/api/tickets/wo-persist-1/messages', 'tok_inst_a_lc', {
      text: 'OTW ke rumah pelanggan',
      category: 'PROGRESS',
      clientMessageId: 'cmsg_retry_001'
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.code, 'INSTALLER_GPS_VERIFICATION_REQUIRED');
    assert.equal(noGpsCtx.mock.getMessages().length, 0);

    // Client-side failed optimistic draft remains preserved across fresh server fetch returning []
    const localDraft: TicketMessage = {
      id: 'optimistic_cmsg_retry_001',
      clientMessageId: 'cmsg_retry_001',
      ticketId: 'wo-persist-1',
      woNumber: 'WO-PERSIST-001',
      senderId: INSTALLER_A.id,
      senderName: INSTALLER_A.name,
      senderRole: 'installer',
      text: 'OTW ke rumah pelanggan',
      category: 'PROGRESS',
      attachments: [],
      timestamp: new Date().toISOString(),
      deliveryStatus: 'failed',
      localError: blocked.json.error
    };
    const afterRefreshWhileFailed = mergeTicketMessagesSafe([localDraft], [], {
      replaceTicketIds: new Set(['wo-persist-1'])
    });
    assert.equal(afterRefreshWhileFailed.length, 1);
    assert.equal(afterRefreshWhileFailed[0].deliveryStatus, 'failed');
  } finally {
    await noGpsCtx.cleanup();
  }

  // 1B: Retry with GPS active + same clientMessageId twice (simulating timeout & retry) -> single persisted message
  const ctx = await startLiveChatTestServer([woToday], [], true);
  try {
    const first = await ctx.api('POST', '/api/tickets/wo-persist-1/messages', 'tok_inst_a_lc', {
      text: 'OTW ke rumah pelanggan',
      category: 'PROGRESS',
      clientMessageId: 'cmsg_retry_001'
    });
    assert.equal(first.status, 200);
    assert.equal(first.json.success, true);

    const retry = await ctx.api('POST', '/api/tickets/wo-persist-1/messages', 'tok_inst_a_lc', {
      text: 'OTW ke rumah pelanggan',
      category: 'PROGRESS',
      clientMessageId: 'cmsg_retry_001'
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.json.deduplicated, true);
    assert.equal(retry.json.message.id, first.json.message.id);
    assert.equal(ctx.mock.getMessages().length, 1);

    // Client merge upgrades optimistic draft into single persisted message
    const merged = mergeTicketMessagesSafe(
      [
        {
          id: 'optimistic_cmsg_retry_001',
          clientMessageId: 'cmsg_retry_001',
          ticketId: 'wo-persist-1',
          woNumber: 'WO-PERSIST-001',
          senderId: INSTALLER_A.id,
          senderName: INSTALLER_A.name,
          senderRole: 'installer',
          text: 'OTW ke rumah pelanggan',
          attachments: [],
          timestamp: new Date().toISOString(),
          deliveryStatus: 'failed'
        }
      ],
      [first.json.message],
      { replaceTicketIds: new Set(['wo-persist-1']) }
    );
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, first.json.message.id);
    assert.equal(merged[0].deliveryStatus, 'sent');
  } finally {
    await ctx.cleanup();
  }
});

// ============================================================================
// 2. VISIBILITY & PAGINATION TESTS
// ============================================================================
test('Visibility: Installer message via installerUid appears in Superadmin & Dispatch GET/delta/bootstrap and paginates >1000 rows without truncation', async () => {
  const woToday = makeWoRow({
    id: 'wo-vis-1',
    wo_number: 'WO-VIS-001',
    appointment_date: TODAY_WIB,
    installer_uid: INSTALLER_A.id,
    installer_id: null,
    installer_name: INSTALLER_A.name
  });
  const woOther = makeWoRow({
    id: 'wo-vis-2',
    wo_number: 'WO-VIS-002',
    appointment_date: TODAY_WIB,
    installer_id: INSTALLER_B.id,
    installer_name: INSTALLER_B.name
  });

  // Seed 1050 historical messages on wo-vis-2 to prove >1000-row pagination works without Supabase 1000 cap
  const bulkMessages: any[] = [];
  const baseTime = Date.now() - 2 * 60 * 60 * 1000;
  for (let i = 0; i < 1050; i++) {
    const ts = new Date(baseTime + i * 1000).toISOString();
    bulkMessages.push({
      id: `msg_bulk_${String(i).padStart(4, '0')}`,
      ticket_id: 'wo-vis-2',
      wo_number: 'WO-VIS-002',
      sender_id: INSTALLER_B.id,
      sender_name: INSTALLER_B.name,
      sender_role: 'installer',
      message_text: `Bulk msg ${i}`,
      attachments: [],
      created_at: ts,
      payload: {
        readBy: [INSTALLER_B.id],
        deliveredTo: [INSTALLER_B.id],
        updatedAt: ts
      }
    });
  }

  const ctx = await startLiveChatTestServer([woToday, woOther], bulkMessages);
  try {
    const sendRes = await ctx.api('POST', '/api/tickets/wo-vis-1/messages', 'tok_inst_a_lc', {
      text: 'Redaman OPM -19.2 dBm normal',
      category: 'PROGRESS',
      clientMessageId: 'cmsg_vis_001'
    });
    assert.equal(sendRes.status, 200);

    // Superadmin GET /messages sees technician message
    const superGet = await ctx.api('GET', '/api/tickets/wo-vis-1/messages', 'tok_super_lc');
    assert.equal(superGet.status, 200);
    assert.ok(superGet.json.messages.some((m: any) => m.id === sendRes.json.message.id));

    // Dispatch GET /messages sees technician message
    const dispatchGet = await ctx.api('GET', '/api/tickets/wo-vis-1/messages', 'tok_dispatch_lc');
    assert.equal(dispatchGet.status, 200);
    assert.ok(dispatchGet.json.messages.some((m: any) => m.id === sendRes.json.message.id));

    // Superadmin /api/tickets/wo-vis-2/messages returns all 1050 messages (no 1000 cap)
    const superBulkGet = await ctx.api('GET', '/api/tickets/wo-vis-2/messages', 'tok_super_lc');
    assert.equal(superBulkGet.status, 200);
    assert.equal(superBulkGet.json.messages.length, 1050);

    // /api/bootstrap?mode=secondary includes technician message for Dispatch
    const bootSec = await ctx.api('GET', '/api/bootstrap?mode=secondary', 'tok_dispatch_lc');
    assert.equal(bootSec.status, 200);
    assert.ok(
      Array.isArray(bootSec.json.ticketMessages) &&
        bootSec.json.ticketMessages.some((m: any) => m.id === sendRes.json.message.id),
      'Bootstrap secondary should hydrate recent technician message'
    );

    // Switching WO safely keeps each WO's messages isolated
    const mergedAfterSwitch = mergeTicketMessagesSafe(
      superBulkGet.json.messages,
      superGet.json.messages,
      { replaceTicketIds: new Set(['wo-vis-1']), replaceWoNumbers: new Set(['WO-VIS-001']) }
    );
    assert.equal(mergedAfterSwitch.filter(m => m.ticketId === 'wo-vis-1').length, 1);
    assert.equal(mergedAfterSwitch.filter(m => m.ticketId === 'wo-vis-2').length, 1050);
  } finally {
    await ctx.cleanup();
  }
});

// ============================================================================
// 3. INBOX QUEUE & SEARCH TESTS
// ============================================================================
test('Inbox: keeps today, overdue with chat, historical with chat, installerUid/installerId/assignedToUid; filters & search work', () => {
  const todayAssignedUid = {
    id: 'wo-1',
    woNumber: 'WO-TODAY-UID',
    customerName: 'Andi Today',
    appointmentDate: TODAY_WIB,
    installerUid: 'uid-tech-1',
    chatMessagesCount: 0
  } as Ticket;

  const overdueWithChat = {
    id: 'wo-2',
    woNumber: 'WO-OVERDUE-CHAT',
    customerName: 'Budi Overdue',
    appointmentDate: YESTERDAY_WIB,
    installerId: 'id-tech-2',
    chatMessagesCount: 3,
    lastMessageAt: new Date().toISOString()
  } as Ticket;

  const historicalWithCachedChatOnly = {
    id: 'wo-3',
    woNumber: 'WO-HIST-CACHED',
    customerName: 'Citra Historical',
    appointmentDate: '2026-10-01',
    assignedToUid: 'uid-tech-3',
    chatMessagesCount: 0
  } as Ticket;

  const historicalSilentNoChat = {
    id: 'wo-4',
    woNumber: 'WO-HIST-SILENT',
    customerName: 'Deni Silent',
    appointmentDate: '2026-10-01',
    installerUid: 'uid-tech-4',
    chatMessagesCount: 0
  } as Ticket;

  assert.equal(hasTicketInstallerAssignment(todayAssignedUid), true);
  assert.equal(hasTicketInstallerAssignment(overdueWithChat), true);
  assert.equal(hasTicketInstallerAssignment(historicalWithCachedChatOnly), true);

  assert.equal(
    isTicketVisibleInContactCentreQueue({
      ticket: todayAssignedUid,
      todayWIB: TODAY_WIB,
      userRole: 'dispatch',
      unreadCount: 0,
      cachedMessagesCount: 0
    }),
    true
  );

  // Overdue WO with technician chat (even when already read: unreadCount = 0) stays visible!
  assert.equal(
    isTicketVisibleInContactCentreQueue({
      ticket: overdueWithChat,
      todayWIB: TODAY_WIB,
      userRole: 'super_admin',
      unreadCount: 0,
      cachedMessagesCount: 0
    }),
    true
  );

  // Historical WO with cached messages stays visible!
  assert.equal(
    isTicketVisibleInContactCentreQueue({
      ticket: historicalWithCachedChatOnly,
      todayWIB: TODAY_WIB,
      userRole: 'dispatch',
      unreadCount: 0,
      cachedMessagesCount: 1
    }),
    true
  );

  // Historical WO with zero chat/unread/selection is hidden from live queue
  assert.equal(
    isTicketVisibleInContactCentreQueue({
      ticket: historicalSilentNoChat,
      todayWIB: TODAY_WIB,
      userRole: 'dispatch',
      unreadCount: 0,
      cachedMessagesCount: 0
    }),
    false
  );

  // Search matches installerUid, installerId, assignedToUid, and message text
  assert.equal(matchesContactCentreSearch(todayAssignedUid, [], 'uid-tech-1'), true);
  assert.equal(matchesContactCentreSearch(overdueWithChat, [], 'id-tech-2'), true);
  assert.equal(matchesContactCentreSearch(historicalWithCachedChatOnly, [], 'uid-tech-3'), true);
  assert.equal(
    matchesContactCentreSearch(
      overdueWithChat,
      [{ id: 'm1', ticketId: 'wo-2', woNumber: 'WO-OVERDUE-CHAT', senderId: 'u1', senderName: 'T', senderRole: 'installer', text: 'OPM -21 dBm', attachments: [], timestamp: TODAY_WIB }],
      'opm -21'
    ),
    true
  );
});

// ============================================================================
// 4. UNREAD & READ RECEIPT TESTS
// ============================================================================
test('Unread: increments for Superadmin & Dispatch, stays 0 for sender, readBy is per-user, and DB 503 fails closed without zeroing unread', async () => {
  const woUnread = makeWoRow({
    id: 'wo-unread-1',
    wo_number: 'WO-UNREAD-001',
    appointment_date: TODAY_WIB,
    installer_uid: INSTALLER_A.id,
    installer_name: INSTALLER_A.name
  });

  const ctx = await startLiveChatTestServer([woUnread]);
  try {
    const postRes = await ctx.api('POST', '/api/tickets/wo-unread-1/messages', 'tok_inst_a_lc', {
      text: 'Mohon ACC laporan',
      category: 'PROGRESS',
      clientMessageId: 'cmsg_unread_1'
    });
    assert.equal(postRes.status, 200);

    // Sender (Installer A) unread = 0
    const instSummary = await ctx.api('GET', '/api/livechat/unread-summary', 'tok_inst_a_lc');
    assert.equal(instSummary.status, 200);
    assert.equal(instSummary.json.totalUnreadMessages, 0);

    // Superadmin unread = 1, Dispatch unread = 1 (consistent across relogin)
    const superSummary1 = await ctx.api('GET', '/api/livechat/unread-summary', 'tok_super_lc');
    const dispatchSummary1 = await ctx.api('GET', '/api/livechat/unread-summary', 'tok_dispatch_lc');
    assert.equal(superSummary1.status, 200);
    assert.equal(dispatchSummary1.status, 200);
    assert.equal(superSummary1.json.unreadByTicket['wo-unread-1'], 1);
    assert.equal(dispatchSummary1.json.unreadByTicket['wo-unread-1'], 1);

    // Client effective unread combines server unread summary on fresh login (empty local ticketMessages)
    const clientUnreadAfterRelogin = computeEffectiveUnreadCountsByTicket({
      currentUserId: DISPATCH_USER.id,
      isLoggedIn: true,
      ticketMessages: [],
      scopedTickets: [{ id: 'wo-unread-1', woNumber: 'WO-UNREAD-001' } as Ticket],
      serverUnreadByTicket: dispatchSummary1.json.unreadByTicket
    });
    assert.equal(clientUnreadAfterRelogin['wo-unread-1'], 1);

    // Superadmin marks read -> Superadmin unread = 0, Dispatch unread STAYS 1 (per-user readBy)
    const readRes = await ctx.api('POST', '/api/tickets/wo-unread-1/messages/read', 'tok_super_lc');
    assert.equal(readRes.status, 200);

    const superSummary2 = await ctx.api('GET', '/api/livechat/unread-summary', 'tok_super_lc');
    const dispatchSummary2 = await ctx.api('GET', '/api/livechat/unread-summary', 'tok_dispatch_lc');
    assert.equal(superSummary2.json.totalUnreadMessages, 0);
    assert.equal(dispatchSummary2.json.unreadByTicket['wo-unread-1'], 1);

    // Simulated DB failure on ticket_messages -> 503 DATABASE_UNAVAILABLE (never fake 0!)
    ctx.mock.flags.failTicketMessagesRead = true;
    const failedSummary = await ctx.api('GET', '/api/livechat/unread-summary', 'tok_dispatch_lc');
    assert.equal(failedSummary.status, 503);
    assert.equal(failedSummary.json.code, 'DATABASE_UNAVAILABLE');
  } finally {
    await ctx.cleanup();
  }
});

// ============================================================================
// 5. REALTIME DEDUPE & DELTA POLLING (>400 MESSAGES/24H) TESTS
// ============================================================================
test('Realtime & Delta: /api/sync/delta recovers newest technician messages even past 450 messages in 24h, fails closed on DB error, and client dedupes SSE duplicates', async () => {
  const woDelta = makeWoRow({
    id: 'wo-delta-1',
    wo_number: 'WO-DELTA-001',
    appointment_date: TODAY_WIB,
    installer_uid: INSTALLER_A.id,
    installer_name: INSTALLER_A.name
  });

  // Seed 460 recent messages within 24h so old ascending .limit(400) would have dropped the newest ones
  const recentBulk: any[] = [];
  const startMs = Date.now() - 30 * 60 * 1000;
  for (let i = 0; i < 460; i++) {
    const ts = new Date(startMs + i * 1000).toISOString();
    recentBulk.push({
      id: `msg_delta_${String(i).padStart(4, '0')}`,
      ticket_id: 'wo-delta-1',
      wo_number: 'WO-DELTA-001',
      sender_id: INSTALLER_A.id,
      sender_name: INSTALLER_A.name,
      sender_role: 'installer',
      message_text: `Delta stream ${i}`,
      attachments: [],
      created_at: ts,
      payload: {
        readBy: [INSTALLER_A.id],
        deliveredTo: [INSTALLER_A.id],
        updatedAt: ts
      }
    });
  }

  const ctx = await startLiveChatTestServer([woDelta], recentBulk);
  try {
    const freshSend = await ctx.api('POST', '/api/tickets/wo-delta-1/messages', 'tok_inst_a_lc', {
      text: 'Pesan ke-461 terbaru setelah reconnect',
      category: 'PROGRESS',
      clientMessageId: 'cmsg_delta_newest'
    });
    assert.equal(freshSend.status, 200);

    const sinceIso = new Date(startMs - 5000).toISOString();
    const deltaRes = await ctx.api('GET', `/api/sync/delta?since=${encodeURIComponent(sinceIso)}`, 'tok_dispatch_lc');
    assert.equal(deltaRes.status, 200);
    assert.ok(
      deltaRes.json.ticketMessages.some((m: any) => m.id === freshSend.json.message.id),
      'Delta sync must recover the newest message beyond row 400'
    );

    // Duplicate SSE events with invalid/missing timestamp sort deterministically without duplicating
    const sseDupes = mergeTicketMessagesSafe(
      [freshSend.json.message],
      [
        freshSend.json.message,
        { ...freshSend.json.message, timestamp: 'invalid-ts' }
      ]
    );
    assert.equal(sseDupes.length, 1);

    // DB failure on delta -> 503 DATABASE_UNAVAILABLE
    ctx.mock.flags.failTicketMessagesRead = true;
    const deltaErr = await ctx.api('GET', `/api/sync/delta?since=${encodeURIComponent(sinceIso)}`, 'tok_dispatch_lc');
    assert.equal(deltaErr.status, 503);
    assert.equal(deltaErr.json.code, 'DATABASE_UNAVAILABLE');
  } finally {
    await ctx.cleanup();
  }
});

// ============================================================================
// 6. SECURITY & RBAC TESTS
// ============================================================================
test('Security & RBAC: enforces scope for Leader/Installer, Leader read-only, non-existent ID 404, and ignores client-spoofed identity/ticketId', async () => {
  const woA = makeWoRow({
    id: 'wo-sec-a',
    wo_number: 'WO-SEC-A',
    appointment_date: TODAY_WIB,
    installer_uid: INSTALLER_A.id,
    installer_name: INSTALLER_A.name
  });
  const woB = makeWoRow({
    id: 'wo-sec-b',
    wo_number: 'WO-SEC-B',
    appointment_date: TODAY_WIB,
    installer_id: INSTALLER_B.id,
    installer_name: INSTALLER_B.name
  });

  const ctx = await startLiveChatTestServer([woA, woB]);
  try {
    // Leader read-only blocked on POST
    const leaderPost = await ctx.api('POST', '/api/tickets/wo-sec-a/messages', 'tok_leader_other_lc', {
      text: 'Coba kirim sebagai leader'
    });
    assert.equal(leaderPost.status, 403);
    assert.equal(leaderPost.json.code, 'LEADER_READ_ONLY_CHAT');

    // Leader out-of-scope blocked on GET
    const leaderOutScopeGet = await ctx.api('GET', '/api/tickets/wo-sec-a/messages', 'tok_leader_other_lc');
    assert.equal(leaderOutScopeGet.status, 403);
    assert.equal(leaderOutScopeGet.json.code, 'FORBIDDEN_SCOPE');

    // Installer A blocked on Installer B's WO (GET, POST, READ)
    const instBGet = await ctx.api('GET', '/api/tickets/wo-sec-b/messages', 'tok_inst_a_lc');
    assert.equal(instBGet.status, 403);
    const instBPost = await ctx.api('POST', '/api/tickets/wo-sec-b/messages', 'tok_inst_a_lc', {
      text: 'Pesan ilegal ke WO B',
      category: 'PROGRESS'
    });
    assert.equal(instBPost.status, 403);
    const instBRead = await ctx.api('POST', '/api/tickets/wo-sec-b/messages/read', 'tok_inst_a_lc');
    assert.equal(instBRead.status, 403);

    // Manipulated / non-existent WO ID fails closed with 404 (never returns 200 empty array)
    const unknownGet = await ctx.api('GET', '/api/tickets/wo-does-not-exist/messages', 'tok_inst_a_lc');
    assert.equal(unknownGet.status, 404);
    assert.equal(unknownGet.json.code, 'WORK_ORDER_NOT_FOUND');

    // Manipulated body ticketId/senderId/senderRole/installerId ignored -> server derives from DB & req.user
    const spoofedPost = await ctx.api('POST', '/api/tickets/wo-sec-a/messages', 'tok_dispatch_lc', {
      text: 'Pesan resmi dispatch',
      ticketId: 'wo-sec-b',
      woNumber: 'WO-SEC-B',
      senderId: 'usr_super_lc',
      senderRole: 'super_admin',
      installerId: INSTALLER_B.id
    });
    assert.equal(spoofedPost.status, 200);
    assert.equal(spoofedPost.json.message.ticketId, 'wo-sec-a');
    assert.equal(spoofedPost.json.message.woNumber, 'WO-SEC-A');
    assert.equal(spoofedPost.json.message.senderId, DISPATCH_USER.id);
    assert.equal(spoofedPost.json.message.senderRole, 'dispatch');
  } finally {
    await ctx.cleanup();
  }
});
