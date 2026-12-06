import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { renderWhatsAppMessage } from '../src/services/whatsappService.ts';
import { executeWorkflowsOnTicket } from '../src/services/workflowEngine.ts';
import { validateBulkAssignSelection } from '../src/services/assignmentClientHelpers.ts';
import { apiFetchJson } from '../src/utils/apiClient.ts';
import { DEFAULT_WORKFLOW_RULES } from '../src/constants/defaultConfig.ts';
import {
  assignTicketInSupabase,
  getWaTemplatesFromSupabase,
  insertWaTemplateToSupabase,
  getWorkOrdersFromSupabasePaginated
} from '../server/supabaseAdapter.ts';
import {
  setSupabaseBackendClientForTesting,
  resetSupabaseBackendClientForTesting
} from '../server/supabaseClient.ts';
import {
  createExpressApp,
  SERVER_SESSIONS,
  getJakartaDateStringServer
} from '../server.ts';
import type { Ticket, User, WhatsAppTemplate } from '../src/types/index.ts';

interface HotfixMockOpts {
  workOrders: any[];
  users: any[];
  waTemplates?: any[];
  failUpdateForWoIds?: string[];
  failHistoryForWoIds?: string[];
  throwUnexpectedUpdateForWoIds?: string[];
}

function createHotfixMockSupabase(opts: HotfixMockOpts) {
  const workOrders = opts.workOrders.map(w => ({ ...w, payload: { ...(w.payload || {}) } }));
  const users = opts.users.map(u => ({ ...u, payload: { ...(u.payload || {}) } }));
  const waTemplates = (opts.waTemplates || []).map(t => ({ ...t, payload: { ...(t.payload || {}) } }));
  const historyRows: any[] = [];
  const auditLogs: any[] = [];
  const failUpdateSet = new Set(opts.failUpdateForWoIds || []);
  const failHistorySet = new Set(opts.failHistoryForWoIds || []);
  const throwUnexpectedSet = new Set(opts.throwUnexpectedUpdateForWoIds || []);

  const readField = (row: any, fieldExpr: string) => {
    const jsonMatch = fieldExpr.match(/^payload->>([a-zA-Z0-9_]+)$/);
    if (jsonMatch) return row.payload?.[jsonMatch[1]];
    return row[fieldExpr];
  };

  const applyFilterConditions = (
    rows: any[],
    eqFilters: Array<[string, any]>,
    inFilters: Array<[string, any[]]>,
    orExprs: string[],
    ilikeFilters: Array<[string, string]>
  ) => {
    return rows.filter(row => {
      for (const [col, val] of eqFilters) {
        if (readField(row, col) !== val) return false;
      }
      for (const [col, vals] of inFilters) {
        if (!vals.includes(readField(row, col))) return false;
      }
      for (const [col, pattern] of ilikeFilters) {
        const clean = String(pattern).replace(/%/g, '').trim().toLowerCase();
        const actual = String(readField(row, col) || '').trim().toLowerCase();
        if (!actual.includes(clean)) return false;
      }
      for (const expr of orExprs) {
        const parts = expr.split(',').map(s => s.trim()).filter(Boolean);
        let anyMatched = false;
        for (const p of parts) {
          const eqMatch = p.match(/^([a-zA-Z0-9_>-]+)\.eq\.(.+)$/);
          if (eqMatch) {
            const colExpr = eqMatch[1];
            const rawVal = eqMatch[2].replace(/^"|"$/g, '');
            if (String(readField(row, colExpr) || '') === rawVal) anyMatched = true;
          }
          const ilikeMatch = p.match(/^([a-zA-Z0-9_>-]+)\.ilike\.(.+)$/);
          if (ilikeMatch) {
            const colExpr = ilikeMatch[1];
            const needle = ilikeMatch[2].replace(/%/g, '').trim().toLowerCase();
            if (String(readField(row, colExpr) || '').toLowerCase().includes(needle)) anyMatched = true;
          }
        }
        if (!anyMatched) return false;
      }
      return true;
    });
  };

  const client: any = {
    from: (table: string) => {
      if (table === 'work_orders') {
        return {
          select: (_cols = '*', selectOpts?: { count?: string }) => {
            const eqFilters: Array<[string, any]> = [];
            const inFilters: Array<[string, any[]]> = [];
            const ilikeFilters: Array<[string, string]> = [];
            const orExprs: string[] = [];
            let rangeBounds: [number, number] | null = null;

            const builder: any = {
              eq: (col: string, val: any) => {
                eqFilters.push([col, val]);
                return builder;
              },
              in: (col: string, vals: any[]) => {
                inFilters.push([col, vals]);
                return builder;
              },
              ilike: (col: string, val: string) => {
                ilikeFilters.push([col, val]);
                return builder;
              },
              gte: () => builder,
              or: (expr: string) => {
                orExprs.push(expr);
                return builder;
              },
              order: () => builder,
              limit: () => builder,
              range: (from: number, to: number) => {
                rangeBounds = [from, to];
                return builder;
              },
              single: async () => {
                const matched = applyFilterConditions(workOrders, eqFilters, inFilters, orExprs, ilikeFilters);
                if (matched.length === 0) {
                  return { data: null, error: { code: 'PGRST116', message: 'Row not found' } };
                }
                return { data: { ...matched[0], payload: { ...(matched[0].payload || {}) } }, error: null };
              },
              maybeSingle: async () => {
                const matched = applyFilterConditions(workOrders, eqFilters, inFilters, orExprs, ilikeFilters);
                return {
                  data: matched[0] ? { ...matched[0], payload: { ...(matched[0].payload || {}) } } : null,
                  error: null
                };
              },
              then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
                const matched = applyFilterConditions(workOrders, eqFilters, inFilters, orExprs, ilikeFilters);
                const sliced = rangeBounds ? matched.slice(rangeBounds[0], rangeBounds[1] + 1) : matched;
                return Promise.resolve({
                  data: sliced.map(r => ({ ...r, payload: { ...(r.payload || {}) } })),
                  count: selectOpts?.count ? matched.length : undefined,
                  error: null
                }).then(resolve, reject);
              }
            };
            return builder;
          },
          update: (updates: Record<string, any>) => ({
            eq: (col: string, val: any) => ({
              select: () => ({
                single: async () => {
                  const idx = workOrders.findIndex(w => w[col] === val);
                  if (idx === -1) {
                    return { data: null, error: { code: 'PGRST116', message: 'Work order not found' } };
                  }
                  if (throwUnexpectedSet.has(workOrders[idx].id)) {
                    throw new Error('Simulated unexpected driver crash');
                  }
                  if (failUpdateSet.has(workOrders[idx].id)) {
                    return { data: null, error: { code: 'ECONNREFUSED', message: 'Simulated Supabase write failure' } };
                  }
                  const { payload: nextPayload, ...directCols } = updates;
                  workOrders[idx] = {
                    ...workOrders[idx],
                    ...directCols,
                    payload: {
                      ...(workOrders[idx].payload || {}),
                      ...(nextPayload || {})
                    }
                  };
                  return {
                    data: { ...workOrders[idx], payload: { ...workOrders[idx].payload } },
                    error: null
                  };
                }
              })
            })
          })
        };
      }

      if (table === 'users') {
        return {
          select: () => {
            const eqFilters: Array<[string, any]> = [];
            const builder: any = {
              eq: (col: string, val: any) => {
                eqFilters.push([col, val]);
                return builder;
              },
              or: () => builder,
              order: () => builder,
              limit: () => builder,
              single: async () => {
                const matched = users.filter(u => eqFilters.every(([c, v]) => u[c] === v));
                return {
                  data: matched[0] ? { ...matched[0] } : null,
                  error: matched[0] ? null : { code: 'PGRST116', message: 'User not found' }
                };
              },
              maybeSingle: async () => {
                const matched = users.filter(u => eqFilters.every(([c, v]) => u[c] === v));
                return { data: matched[0] ? { ...matched[0] } : null, error: null };
              },
              then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
                const matched = users.filter(u => eqFilters.every(([c, v]) => u[c] === v));
                return Promise.resolve({ data: matched.map(u => ({ ...u })), error: null }).then(resolve, reject);
              }
            };
            return builder;
          }
        };
      }

      if (table === 'wa_templates') {
        return {
          select: () => ({
            order: async () => ({ data: waTemplates.map(t => ({ ...t })), error: null })
          }),
          upsert: (rows: any[]) => ({
            select: () => ({
              maybeSingle: async () => {
                const row = rows[0];
                const idx = waTemplates.findIndex(t => t.id === row.id);
                if (idx >= 0) waTemplates[idx] = { ...row };
                else waTemplates.push({ ...row });
                return { data: { ...row }, error: null };
              }
            })
          })
        };
      }

      if (table === 'assignment_history') {
        return {
          insert: (rows: any[]) => ({
            select: () => ({
              maybeSingle: async () => {
                const woId = rows[0]?.work_order_id;
                if (failHistorySet.has(woId)) {
                  return { data: null, error: { code: '23503', message: 'Simulated assignment_history constraint failure' } };
                }
                const saved = { ...rows[0], id: rows[0]?.id || `hist_${historyRows.length + 1}` };
                historyRows.push(saved);
                return { data: saved, error: null };
              }
            })
          })
        };
      }

      if (table === 'audit_logs') {
        return {
          insert: (rows: any[]) => {
            auditLogs.push(...rows);
            return Promise.resolve({ data: rows, error: null });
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
            single: async () => ({ data: null, error: { code: 'PGRST116', message: 'Not found' } }),
            maybeSingle: async () => ({ data: null, error: null }),
            then: (resolve: (v: any) => any) => Promise.resolve({ data: [], error: null }).then(resolve)
          };
          return builder;
        }
      };
    }
  };

  return {
    client,
    getWorkOrders: () => workOrders,
    getHistory: () => historyRows,
    getWaTemplates: () => waTemplates
  };
}

const LEADER: User = {
  id: 'usr_leader_hf',
  name: 'Leader Hotfix',
  username: 'leader_hf',
  role: 'leader',
  contractorId: 'ctr_hf',
  contractor: 'PT MoraMitra Nusantara',
  area: 'Jakarta Selatan',
  active: true
};

const INSTALLER: User = {
  id: 'usr_inst_hf_1',
  name: 'Andi Teknisi',
  username: 'andi_tech',
  role: 'installer',
  contractorId: 'ctr_hf',
  contractor: 'PT MoraMitra Nusantara',
  area: 'Jakarta Selatan',
  phone: '081234567890',
  active: true
};

function makeTicket(id: string, woNumber: string | undefined | null, overrides: Partial<Ticket> = {}): Ticket {
  return {
    id,
    woNumber: woNumber as any,
    idCustomer: '1234567',
    customerName: 'Budi Pelanggan',
    customerPhone: '081299990000',
    streetName: 'Jl. Kemang Raya No. 10',
    clusterName: 'Kemang Residence',
    area: 'Jakarta Selatan',
    contractorId: 'ctr_hf',
    contractorName: 'PT MoraMitra Nusantara',
    contactorName: 'PT MoraMitra Nusantara',
    appointmentDate: '2026-12-01',
    slotTime: '09:00 - 11:00',
    ticketCategory: 'New Installation',
    statusWOAgent: 'OPEN',
    statusWOInstaller: 'Unassigned',
    statusWhatsApp: 'not_prepared',
    installerName: '',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides
  } as Ticket;
}

// ---------------------------------------------------------------------------
// Root Cause Regression: Undefined templateBody / raw DB wa_templates row
// ---------------------------------------------------------------------------
test('Root Cause Regression: renderWhatsAppMessage & executeWorkflowsOnTicket never throw undefined replace on raw DB wa_templates or non-string custom fields', () => {
  // 1. Direct call with undefined/null templateBody must not throw TypeError: Cannot read properties of undefined (reading 'replace')
  const ticket = makeTicket('wo_tpl_1', 'WO-TPL-001', {
    additionalFields: {
      numericFlag: 42 as any,
      boolFlag: true as any,
      nestedObj: { x: 1 } as any
    }
  });
  const undefRes = renderWhatsAppMessage(undefined as any, ticket);
  assert.equal(undefRes.renderedText, '');
  assert.equal(undefRes.hasWarnings, true);

  const nullRes = renderWhatsAppMessage(null as any, ticket);
  assert.equal(nullRes.renderedText, '');

  // 2. Non-string additionalFields must not throw val.trim is not a function
  const tplRes = renderWhatsAppMessage('WO {{wo_number}} numeric={{numericFlag}} bool={{boolFlag}} obj={{nestedObj}}', ticket);
  assert.equal(tplRes.renderedText, 'WO WO-TPL-001 numeric=42 bool=true obj=');

  // 3. Raw PostgreSQL wa_templates row (has `body`, lacks `messageBody`) passed into executeWorkflowsOnTicket
  const rawDbTemplate = {
    id: 'tpl_schedule_confirmation',
    name: 'DB Template',
    category: 'Konfirmasi Jadwal Kunjungan',
    body: 'Halo {{customer_name}}, WO {{wo_number}} ditugaskan ke {{installer_name}}.',
    active: true,
    payload: {}
  } as unknown as WhatsAppTemplate;

  const wfRes = executeWorkflowsOnTicket(
    { ...ticket, installerName: 'Andi Teknisi', statusWOInstaller: 'Assigned' },
    'installer_assigned',
    DEFAULT_WORKFLOW_RULES.map(r => ({ ...r })),
    [rawDbTemplate],
    LEADER.name,
    LEADER.role
  );
  assert.equal(wfRes.ticket.waMessagePreview, 'Halo Budi Pelanggan, WO WO-TPL-001 ditugaskan ke Andi Teknisi.');
  assert.equal(wfRes.ticket.statusWhatsApp, 'ready');

  // 4. Template with BOTH messageBody and body undefined must still not throw inside executeWorkflowsOnTicket
  const brokenTemplate = { id: 'tpl_broken', name: 'Broken', active: true } as unknown as WhatsAppTemplate;
  const wfBrokenRes = executeWorkflowsOnTicket(
    { ...ticket, installerName: 'Andi Teknisi' },
    'installer_assigned',
    DEFAULT_WORKFLOW_RULES.map(r => ({ ...r })),
    [brokenTemplate],
    LEADER.name,
    LEADER.role
  );
  assert.equal(wfBrokenRes.ticket.id, 'wo_tpl_1');
});

test('Supabase DAL wa_templates: getWaTemplatesFromSupabase & insertWaTemplateToSupabase map body <-> messageBody cleanly', async () => {
  const mock = createHotfixMockSupabase({
    workOrders: [],
    users: [],
    waTemplates: [
      {
        id: 'tpl_db_1',
        name: 'Konfirmasi Jadwal',
        category: 'Konfirmasi Jadwal Kunjungan',
        body: 'Halo {{customer_name}}, WO {{wo_number}} siap dikerjakan.',
        active: true,
        payload: {}
      }
    ]
  });
  setSupabaseBackendClientForTesting(mock.client);
  try {
    const fetched = await getWaTemplatesFromSupabase();
    assert.equal(fetched.success, true);
    assert.equal(fetched.data?.length, 1);
    assert.equal(typeof fetched.data?.[0].messageBody, 'string');
    assert.equal(fetched.data?.[0].messageBody, 'Halo {{customer_name}}, WO {{wo_number}} siap dikerjakan.');

    const saved = await insertWaTemplateToSupabase({
      id: 'tpl_db_1',
      name: 'Konfirmasi Jadwal Updated',
      category: 'Konfirmasi Jadwal Kunjungan',
      messageBody: 'Update: {{wo_number}} untuk {{customer_name}}',
      isDefault: true
    });
    assert.equal(saved.success, true);
    assert.equal(saved.data.messageBody, 'Update: {{wo_number}} untuk {{customer_name}}');
    assert.equal(saved.data.body, 'Update: {{wo_number}} untuk {{customer_name}}');
    assert.equal(saved.data.isDefault, true);
  } finally {
    resetSupabaseBackendClientForTesting();
  }
});

// ---------------------------------------------------------------------------
// All 12 Required Assignment Scenarios
// ---------------------------------------------------------------------------
test('All 12 Required Bulk Assignment Hotfix Scenarios (1, 2, many, select-all, valid/invalid tech ID, missing WO number, incomplete cluster, empty optional, timeout, Supabase failure, refresh persistence)', async () => {
  const todayWib = getJakartaDateStringServer();
  const makeDbRow = (id: string, woNum: string | null, overrides: Record<string, any> = {}) => ({
    id,
    wo_number: woNum,
    contractor_id: 'ctr_hf',
    contractor_name: 'PT MoraMitra Nusantara',
    contactor_name: 'PT MoraMitra Nusantara',
    cluster_name: 'Kemang Residence',
    area: 'Jakarta Selatan',
    customer_name: 'Pelanggan Test',
    customer_phone: '081299990000',
    appointment_date: todayWib,
    slot_time: '09:00 - 11:00',
    status_wo_installer: 'Unassigned',
    installer_name: null,
    installer_id: null,
    is_deleted: false,
    is_archived: false,
    updated_at: `${todayWib}T00:00:00Z`,
    payload: {
      ...(woNum ? { woNumber: woNum } : {}),
      customerName: 'Pelanggan Test',
      customerPhone: '081299990000'
    },
    ...overrides
  });

  // Generate 15 WOs for scenarios 1..4 + edge-case WOs
  const manyRows = Array.from({ length: 12 }, (_, idx) =>
    makeDbRow(`wo_many_${idx + 1}`, `WO-MANY-${String(idx + 1).padStart(3, '0')}`)
  );

  const mock = createHotfixMockSupabase({
    workOrders: [
      makeDbRow('wo_one', 'WO-ONE-001'),
      makeDbRow('wo_two_a', 'WO-TWO-001'),
      makeDbRow('wo_two_b', 'WO-TWO-002'),
      ...manyRows,
      // Scenario 7: WO row in DB with missing wo_number
      makeDbRow('wo_missing_num', null),
      // Scenario 8: Incomplete cluster & area metadata (keeps customerPhone so workflow runs on incomplete cluster)
      makeDbRow('wo_incomplete_cluster', 'WO-CLUSTER-INC', {
        cluster_name: null,
        street_name: null,
        customer_name: 'Pelanggan Cluster',
        customer_phone: '081299990000',
        payload: { woNumber: 'WO-CLUSTER-INC', customerName: 'Pelanggan Cluster', customerPhone: '081299990000' }
      }),
      // Scenario 9: Empty optional fields
      makeDbRow('wo_empty_opt', 'WO-EMPTY-OPT', {
        slot_time: null,
        remarks_wo_installer: null,
        customer_phone: null,
        payload: { woNumber: 'WO-EMPTY-OPT' }
      }),
      // Scenario 11: DB update fail & history fail (rollback)
      makeDbRow('wo_db_fail', 'WO-DB-FAIL'),
      makeDbRow('wo_hist_fail', 'WO-HIST-FAIL')
    ],
    users: [
      {
        id: LEADER.id,
        name: LEADER.name,
        username: LEADER.username,
        role: 'leader',
        contractor_id: 'ctr_hf',
        contractor: 'PT MoraMitra Nusantara',
        area: 'Jakarta Selatan',
        active: true,
        is_deleted: false,
        session_version: 1
      },
      {
        id: INSTALLER.id,
        name: INSTALLER.name,
        username: INSTALLER.username,
        role: 'installer',
        contractor_id: 'ctr_hf',
        contractor: 'PT MoraMitra Nusantara',
        area: 'Jakarta Selatan',
        phone: INSTALLER.phone,
        active: true,
        is_deleted: false,
        session_version: 1
      }
    ],
    waTemplates: [
      {
        id: 'tpl_schedule_confirmation',
        name: 'Konfirmasi Jadwal Kunjungan',
        category: 'Konfirmasi Jadwal Kunjungan',
        body: 'Halo {{customer_name}}, WO {{wo_number}} ({{cluster_name}}) ditugaskan ke {{installer_name}}.',
        active: true,
        payload: { isDefault: true }
      }
    ],
    failUpdateForWoIds: ['wo_db_fail'],
    failHistoryForWoIds: ['wo_hist_fail']
  });

  setSupabaseBackendClientForTesting(mock.client);
  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  SERVER_SESSIONS.push({
    sessionId: 'sess_hf_leader',
    token: 'tok_hf_leader',
    userId: LEADER.id,
    username: LEADER.username,
    name: LEADER.name,
    role: 'leader',
    contractor: LEADER.contractor!,
    contractorId: LEADER.contractorId!,
    area: LEADER.area!,
    sessionVersion: 1,
    loginAt: nowIso,
    lastActivityAt: nowIso,
    expiresAt: futureIso,
    status: 'active',
    ipAddress: '127.0.0.1',
    userAgent: 'HotfixTest',
    deviceType: 'desktop'
  });

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const postAssign = async (body: any) => {
      const res = await fetch(`${baseUrl}/api/tickets/assign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_hf_leader'
        },
        body: JSON.stringify(body)
      });
      return { status: res.status, json: await res.json() };
    };

    // Scenario 1 + 5: Assign 1 WO with valid Technician ID
    const s1 = await postAssign({
      ticketIds: ['wo_one'],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name,
      idempotencyKey: 'hf_s1'
    });
    assert.equal(s1.status, 200);
    assert.equal(s1.json.success, true);
    assert.equal(s1.json.workOrders.length, 1);
    assert.equal(s1.json.workOrders[0].installerId, INSTALLER.id);

    // Scenario 2: Assign 2 WOs
    const s2 = await postAssign({
      ticketIds: ['wo_two_a', 'wo_two_b'],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name,
      idempotencyKey: 'hf_s2'
    });
    assert.equal(s2.status, 200);
    assert.equal(s2.json.workOrders.length, 2);

    // Scenario 3 & 4: Assign many WOs (12 WOs — e.g. Select All on page)
    const manyIds = manyRows.map(r => r.id);
    const s3 = await postAssign({
      ticketIds: manyIds,
      installerId: INSTALLER.id,
      installerName: INSTALLER.name,
      idempotencyKey: 'hf_s3'
    });
    assert.equal(s3.status, 200);
    assert.equal(s3.json.workOrders.length, 12);

    // Scenario 6: Technician ID undefined / null / non-string
    const s6Client = validateBulkAssignSelection({
      selectedIds: ['wo_incomplete_cluster'],
      allTickets: [makeTicket('wo_incomplete_cluster', 'WO-CLUSTER-INC')],
      users: [LEADER, INSTALLER],
      leader: LEADER,
      installerName: undefined,
      installerId: null
    });
    assert.equal(s6Client.valid, false);
    assert.equal(s6Client.code, 'NO_INSTALLER_SELECTED');

    const s6HttpNull = await postAssign({
      ticketIds: ['wo_incomplete_cluster'],
      installerId: null,
      installerName: undefined
    });
    assert.equal(s6HttpNull.status, 400);
    assert.equal(s6HttpNull.json.code, 'INVALID_INPUT');

    const s6HttpObj = await postAssign({
      ticketIds: ['wo_incomplete_cluster'],
      installerId: { bad: true },
      installerName: null
    });
    assert.equal(s6HttpObj.status, 400);
    assert.equal(s6HttpObj.json.code, 'INVALID_INPUT');

    // Scenario 7: WO Number undefined / null (client & server & DB record missing wo_number)
    const s7Client = validateBulkAssignSelection({
      selectedIds: ['wo_missing_num'],
      allTickets: [makeTicket('wo_missing_num', undefined)],
      users: [LEADER, INSTALLER],
      leader: LEADER,
      installerName: INSTALLER.name,
      installerId: INSTALLER.id
    });
    assert.equal(s7Client.valid, false);
    assert.equal(s7Client.code, 'INVALID_WO_NUMBER');

    const s7HttpMissingPayload = await postAssign({
      ticketIds: [null, undefined],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name
    });
    assert.equal(s7HttpMissingPayload.status, 400);
    assert.equal(s7HttpMissingPayload.json.code, 'INVALID_ID');

    const s7HttpMissingDbWoNum = await postAssign({
      ticketIds: ['wo_missing_num'],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name
    });
    assert.equal(s7HttpMissingDbWoNum.status, 400);
    assert.equal(s7HttpMissingDbWoNum.json.code, 'INVALID_WO_NUMBER');
    assert.equal(mock.getWorkOrders().find(w => w.id === 'wo_missing_num')?.status_wo_installer, 'Unassigned');

    // Scenario 8: Incomplete cluster data -> succeeds cleanly without crashing workflow or assignment
    const s8 = await postAssign({
      ticketIds: ['wo_incomplete_cluster'],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name,
      idempotencyKey: 'hf_s8'
    });
    assert.equal(s8.status, 200);
    assert.equal(s8.json.workOrders[0].statusWOInstaller, 'Assigned');

    // Scenario 9: Payload with empty optional fields (slotTime: '', remarks: '', customerPhone missing)
    const s9 = await postAssign({
      ticketIds: ['wo_empty_opt'],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name,
      slotTime: '',
      remarks: '',
      reason: '',
      idempotencyKey: 'hf_s9'
    });
    assert.equal(s9.status, 200);
    assert.equal(s9.json.workOrders[0].statusWOInstaller, 'Assigned');

    // Verify workflow execution on incomplete cluster + empty phone + bootstrap DB template doesn't crash
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { Authorization: 'Bearer tok_hf_leader' }
    });
    assert.equal(bootRes.status, 200);
    const bootJson = await bootRes.json();
    assert.ok(Array.isArray(bootJson.templates));
    assert.equal(typeof bootJson.templates[0].messageBody, 'string');
    const wfAfterBoot = executeWorkflowsOnTicket(
      s8.json.workOrders[0],
      'installer_assigned',
      DEFAULT_WORKFLOW_RULES.map(r => ({ ...r })),
      bootJson.templates,
      LEADER.name,
      LEADER.role
    );
    assert.ok(wfAfterBoot.ticket.waMessagePreview?.includes('WO-CLUSTER-INC'));

    const wfEmptyOpt = executeWorkflowsOnTicket(
      s9.json.workOrders[0],
      'installer_assigned',
      DEFAULT_WORKFLOW_RULES.map(r => ({ ...r })),
      bootJson.templates,
      LEADER.name,
      LEADER.role
    );
    assert.equal(wfEmptyOpt.ticket.id, 'wo_empty_opt');

    // Scenario 10: API timeout simulation via apiFetchJson
    const timeoutRes = await apiFetchJson('/api/tickets/assign', {
      method: 'POST',
      timeoutMs: 25,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted') as any;
            err.name = 'AbortError';
            reject(err);
          });
        })
    });
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutRes.timedOut, true);
    assert.equal(timeoutRes.code, 'TIMEOUT');

    // Scenario 11: Supabase write failure & history failure rollback (no partial state)
    const s11UpdateFail = await postAssign({
      ticketIds: ['wo_db_fail'],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name,
      idempotencyKey: 'hf_s11a'
    });
    assert.equal(s11UpdateFail.status, 503);
    assert.equal(mock.getWorkOrders().find(w => w.id === 'wo_db_fail')?.status_wo_installer, 'Unassigned');

    const s11HistFail = await postAssign({
      ticketIds: ['wo_hist_fail'],
      installerId: INSTALLER.id,
      installerName: INSTALLER.name,
      idempotencyKey: 'hf_s11b'
    });
    assert.equal(s11HistFail.status, 500);
    assert.equal(s11HistFail.json.code, 'ASSIGNMENT_HISTORY_FAILED');
    const rolledBackWo = mock.getWorkOrders().find(w => w.id === 'wo_hist_fail');
    assert.equal(rolledBackWo?.status_wo_installer, 'Unassigned');
    assert.equal(rolledBackWo?.installer_name, null);

    // Also test direct adapter resilience when an unexpected exception occurs
    const s11Unexpected = await assignTicketInSupabase({
      workOrderIdOrWoNumber: { nested: 'bad' } as any,
      installerId: INSTALLER.id,
      performedBy: LEADER.name,
      performedByRole: 'leader',
      userRole: 'leader'
    });
    assert.equal(s11Unexpected.success, false);
    assert.equal(s11Unexpected.error?.code, 'INVALID_ID');

    // Scenario 12: Refresh persistence — paginated feed for Installer returns all 17 assigned WOs
    const refreshFeed = await getWorkOrdersFromSupabasePaginated({
      userRole: 'installer',
      userId: INSTALLER.id,
      page: 1,
      limit: 50
    });
    assert.equal(refreshFeed.success, true);
    assert.equal(refreshFeed.data?.tickets.length, 17);
    assert.ok(refreshFeed.data?.tickets.every((t: any) => t.statusWOInstaller === 'Assigned' && t.installerId === INSTALLER.id));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
  }
});
