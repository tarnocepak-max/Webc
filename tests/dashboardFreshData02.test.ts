import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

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
  ALL_WO_KPI_FILTER_KEYS,
  resolveKpiFreshnessStatus,
  buildKpiDrilldownPayloadCanonical
} from '../shared/woKpiEngine.ts';
import type { Ticket, User } from '../src/types/index.ts';

function getTodayWib(): string {
  return getJakartaDateStringServer(new Date());
}

function getYesterdayWib(): string {
  const [y, m, d] = getTodayWib().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

const TODAY_WIB = getTodayWib();
const YESTERDAY_WIB = getYesterdayWib();

const SUPERADMIN_USER: User = {
  id: 'usr_super_fd02',
  username: 'super_fd02',
  name: 'Superadmin FD02',
  role: 'super_admin',
  active: true
};

const DISPATCH_USER: User = {
  id: 'usr_disp_fd02',
  username: 'disp_fd02',
  name: 'Dispatch FD02',
  role: 'dispatch',
  active: true
};

const LEADER_USER: User = {
  id: 'usr_lead_fd02',
  username: 'lead_fd02',
  name: 'Leader Mitra Alpha',
  role: 'leader',
  contractorId: 'ctr_alpha',
  contractor: 'PT Alpha Fiber',
  area: 'Jakarta Selatan',
  active: true
};

const INSTALLER_USER: User = {
  id: 'usr_inst_fd02',
  username: 'inst_fd02',
  name: 'Teknisi Budi',
  role: 'installer',
  contractorId: 'ctr_alpha',
  contractor: 'PT Alpha Fiber',
  area: 'Jakarta Selatan',
  active: true
};

function makeWoRow(overrides: Record<string, any>) {
  const id = overrides.id || `wo_${Math.random().toString(36).slice(2, 8)}`;
  const woNumber = overrides.wo_number || overrides.woNumber || `WO-${id.toUpperCase()}`;
  const appointmentDate = overrides.appointment_date || TODAY_WIB;
  const contractorId = overrides.contractor_id ?? 'ctr_alpha';
  const contractorName = overrides.contractor_name ?? 'PT Alpha Fiber';
  const area = overrides.area ?? 'Jakarta Selatan';
  const nowIso = new Date().toISOString();

  const basePayload = {
    id,
    woNumber,
    idCustomer: overrides.id_customer || 'CUST-001',
    customerName: overrides.customer_name || `Pelanggan ${woNumber}`,
    customerAddress: overrides.customer_address || 'Jl. Sudirman No. 1',
    contractorId,
    contractorName,
    contactorName: contractorName,
    area,
    appointmentDate,
    slotTime: '09:00 - 11:00',
    statusWOAgent: overrides.status_wo_agent || 'In Progress',
    statusWOInstaller: overrides.status_wo_installer || 'Assigned',
    installerId: overrides.installer_id ?? null,
    installerName: overrides.installer_name ?? null,
    assignedTo: overrides.installer_id ?? undefined,
    assignedToUid: overrides.installer_id ?? undefined,
    reportStatusLabel: overrides.report_status_label ?? undefined,
    dispatchApprovalStatus: overrides.dispatch_approval_status ?? undefined,
    approvalStatus: overrides.approval_status ?? undefined,
    ticketResult: overrides.ticket_result ?? undefined,
    checkInAt: overrides.check_in_at ?? undefined,
    checkOutAt: overrides.check_out_at ?? undefined,
    closedAt: overrides.closed_at ?? undefined,
    progressReports: overrides.progress_reports ?? [],
    isDeleted: false,
    isArchived: false,
    updatedAt: overrides.updated_at || nowIso
  };

  return {
    id,
    wo_number: woNumber,
    id_customer: basePayload.idCustomer,
    customer_name: basePayload.customerName,
    customer_address: basePayload.customerAddress,
    contractor_id: contractorId,
    contractor_name: contractorName,
    contactor_name: contractorName,
    area,
    appointment_date: appointmentDate,
    slot_time: '09:00 - 11:00',
    status_wo_agent: basePayload.statusWOAgent,
    status_wo_installer: basePayload.statusWOInstaller,
    installer_id: basePayload.installerId,
    installer_name: basePayload.installerName,
    approval_status: basePayload.approvalStatus ?? null,
    ticket_result: basePayload.ticketResult ?? null,
    closed_at: basePayload.closedAt ?? null,
    check_in_at: basePayload.checkInAt ?? null,
    check_out_at: basePayload.checkOutAt ?? null,
    is_deleted: false,
    is_archived: false,
    created_at: nowIso,
    updated_at: basePayload.updatedAt,
    payload: {
      ...basePayload,
      ...(overrides.payload || {})
    }
  };
}

function createMockSupabase(initialWorkOrders: any[], users: User[]) {
  const workOrders = initialWorkOrders.map(w => ({ ...w, payload: { ...(w.payload || {}) } }));
  const dbUsers = users.map(u => ({
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    contractor_id: u.contractorId || null,
    contractor: u.contractor || null,
    area: u.area || null,
    active: true,
    is_deleted: false,
    session_version: 1,
    payload: u
  }));

  const state = {
    failWorkOrders: false
  };

  const buildQuery = (table: string) => {
    const store = table === 'work_orders' ? workOrders : table === 'users' ? dbUsers : [];
    const filters: Array<(r: any) => boolean> = [];
    let limitVal: number | null = null;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;
    let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';
    let countMode: string | null = null;

    const execute = async () => {
      if (table === 'work_orders' && state.failWorkOrders) {
        return { data: null, error: { code: 'MOCK_SUPABASE_DOWN', message: 'Supabase unavailable' }, count: null };
      }
      let rows = store.filter(r => filters.every(fn => fn(r)));
      const total = rows.length;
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
      return { data: rows, error: null, count: countMode ? total : rows.length };
    };

    const builder: any = {
      select: (_c?: string, opts?: { count?: string }) => {
        if (opts?.count) countMode = opts.count;
        return builder;
      },
      eq: (col: string, val: any) => {
        filters.push(r => (r[col] !== undefined ? r[col] : r.payload?.[col]) === val);
        return builder;
      },
      neq: (col: string, val: any) => {
        filters.push(r => (r[col] !== undefined ? r[col] : r.payload?.[col]) !== val);
        return builder;
      },
      gte: (col: string, val: any) => {
        filters.push(r => String(r[col] ?? '') >= String(val ?? ''));
        return builder;
      },
      lte: (col: string, val: any) => {
        filters.push(r => String(r[col] ?? '') <= String(val ?? ''));
        return builder;
      },
      in: (col: string, val: any[]) => {
        filters.push(r => val.includes(r[col] !== undefined ? r[col] : r.payload?.[col]));
        return builder;
      },
      or: () => builder,
      order: () => builder,
      limit: (n: number) => {
        limitVal = n;
        return builder;
      },
      range: (f: number, t: number) => {
        rangeFrom = f;
        rangeTo = t;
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
      then: (res: any, rej: any) => execute().then(res, rej)
    };
    return builder;
  };

  return {
    client: { from: (t: string) => buildQuery(t) } as any,
    workOrders,
    state
  };
}

function makeSession(token: string, user: User) {
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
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
    sessionVersion: 1,
    loginAt: nowIso,
    lastActivityAt: nowIso,
    expiresAt: futureIso,
    status: 'active' as const,
    ipAddress: '127.0.0.1',
    userAgent: 'DashboardFreshData02Test',
    deviceType: 'desktop' as const
  };
}

async function startServer(initialRows: any[]) {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://mock-fd02.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock_key_fd02';

  const mock = createMockSupabase(initialRows, [
    SUPERADMIN_USER,
    DISPATCH_USER,
    LEADER_USER,
    INSTALLER_USER
  ]);
  setSupabaseBackendClientForTesting(mock.client);

  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;
  SERVER_SESSIONS.push(
    makeSession('tok_super_fd02', SUPERADMIN_USER),
    makeSession('tok_disp_fd02', DISPATCH_USER),
    makeSession('tok_lead_fd02', LEADER_USER),
    makeSession('tok_inst_fd02', INSTALLER_USER)
  );

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const cleanup = async () => {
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
  };

  return { baseUrl, mock, cleanup };
}

test('resolveKpiFreshnessStatus truthfully reflects LIVE, STALE while refreshing, ESTIMASI fallback, and ERROR states', () => {
  const validSummary: any = { totalToday: 5, scopeRole: 'super_admin' };

  assert.equal(
    resolveKpiFreshnessStatus({
      kpiSummary: validSummary,
      kpiError: null,
      isMatchedFilter: true,
      hasLocalTickets: true,
      isRefreshing: false
    }),
    'LIVE'
  );

  // Never claim LIVE while a fresh fetch is actively updating cached/old data
  assert.equal(
    resolveKpiFreshnessStatus({
      kpiSummary: validSummary,
      kpiError: null,
      isMatchedFilter: true,
      hasLocalTickets: true,
      isRefreshing: true
    }),
    'STALE'
  );

  // Cached summary + network error -> STALE
  assert.equal(
    resolveKpiFreshnessStatus({
      kpiSummary: validSummary,
      kpiError: 'Supabase timeout',
      isMatchedFilter: true,
      hasLocalTickets: true,
      isRefreshing: false
    }),
    'STALE'
  );

  // Local fallback without matched backend summary -> ESTIMASI (never LIVE)
  assert.equal(
    resolveKpiFreshnessStatus({
      kpiSummary: null,
      kpiError: null,
      isMatchedFilter: false,
      hasLocalTickets: true,
      isRefreshing: false
    }),
    'ESTIMASI'
  );

  // No data + error -> ERROR
  assert.equal(
    resolveKpiFreshnessStatus({
      kpiSummary: null,
      kpiError: 'Connection refused',
      isMatchedFilter: false,
      hasLocalTickets: false,
      isRefreshing: false
    }),
    'ERROR'
  );
});

test('buildKpiDrilldownPayloadCanonical separates lifecycle categories and supports search/sort/pagination', () => {
  const tReportComplete = {
    id: '1',
    woNumber: 'WO-001',
    customerName: 'Alpha',
    appointmentDate: TODAY_WIB,
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'Completed',
    reportStatusLabel: 'Report COMPLETE',
    installerName: 'Teknisi Budi',
    contractorName: 'PT Alpha Fiber',
    area: 'Jakarta Selatan',
    progressReports: [{ id: 'pr_1', reportStatus: 'COMPLETE', statusWOInstaller: 'Completed' }]
  } as unknown as Ticket;

  const tApprovedDone = {
    id: '2',
    woNumber: 'WO-002',
    customerName: 'Beta',
    appointmentDate: TODAY_WIB,
    statusWOAgent: 'Done',
    statusWOInstaller: 'Completed',
    dispatchApprovalStatus: 'Approved - Done',
    approvalStatus: 'APPROVED',
    ticketResult: 'DONE',
    contractorName: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  } as unknown as Ticket;

  const tClosed = {
    id: '3',
    woNumber: 'WO-003',
    customerName: 'Gamma',
    appointmentDate: TODAY_WIB,
    statusWOAgent: 'Closed',
    statusWOInstaller: 'Completed',
    dispatchApprovalStatus: 'Closed',
    approvalStatus: 'CLOSED',
    ticketResult: 'CLOSED',
    closedAt: new Date().toISOString(),
    contractorName: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  } as unknown as Ticket;

  const tReportResch = {
    id: '4',
    woNumber: 'WO-004',
    customerName: 'Delta',
    appointmentDate: TODAY_WIB,
    statusWOAgent: 'In Progress',
    statusWOInstaller: 'Reschedule',
    reportStatusLabel: 'Report RESCHEDULE',
    contractorName: 'PT Alpha Fiber',
    area: 'Jakarta Selatan',
    progressReports: [{ id: 'pr_4', reportStatus: 'RESCHEDULE', statusWOInstaller: 'Reschedule' }]
  } as unknown as Ticket;

  const tApprovedResch = {
    id: '5',
    woNumber: 'WO-005',
    customerName: 'Epsilon',
    appointmentDate: TODAY_WIB,
    statusWOAgent: 'Reschedule',
    statusWOInstaller: 'Reschedule',
    dispatchApprovalStatus: 'Approved - Reschedule',
    approvalStatus: 'APPROVED',
    contractorName: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  } as unknown as Ticket;

  const pool = [tReportComplete, tApprovedDone, tClosed, tReportResch, tApprovedResch];

  assert.deepEqual(
    buildKpiDrilldownPayloadCanonical(pool, { filterKey: 'report_complete', dateWIB: TODAY_WIB }).tickets.map(t => t.id),
    ['1']
  );
  assert.deepEqual(
    buildKpiDrilldownPayloadCanonical(pool, { filterKey: 'approved_done', dateWIB: TODAY_WIB }).tickets.map(t => t.id),
    ['2']
  );
  assert.deepEqual(
    buildKpiDrilldownPayloadCanonical(pool, { filterKey: 'closed', dateWIB: TODAY_WIB }).tickets.map(t => t.id),
    ['2', '3', '5']
  );
  assert.deepEqual(
    buildKpiDrilldownPayloadCanonical(pool, { filterKey: 'report_reschedule', dateWIB: TODAY_WIB }).tickets.map(t => t.id),
    ['4']
  );
  assert.deepEqual(
    buildKpiDrilldownPayloadCanonical(pool, { filterKey: 'approved_reschedule', dateWIB: TODAY_WIB }).tickets.map(t => t.id),
    ['5']
  );

  // Pagination & search
  const paged = buildKpiDrilldownPayloadCanonical(pool, {
    filterKey: 'total_today',
    dateWIB: TODAY_WIB,
    sortBy: 'woNumber',
    sortDir: 'desc',
    page: 2,
    limit: 2
  });
  assert.equal(paged.total, 5);
  assert.equal(paged.totalPages, 3);
  assert.deepEqual(paged.tickets.map(t => t.woNumber), ['WO-003', 'WO-002']);

  const searched = buildKpiDrilldownPayloadCanonical(pool, {
    filterKey: 'total_today',
    dateWIB: TODAY_WIB,
    search: 'Delta'
  });
  assert.equal(searched.totalUnfiltered, 5);
  assert.equal(searched.total, 1);
  assert.equal(searched.tickets[0].woNumber, 'WO-004');
  assert.ok(ALL_WO_KPI_FILTER_KEYS.includes('report_complete'));
});

test('Backend /api/dashboard/kpi-summary and /api/work-orders/kpi-drilldown enforce no-store, RBAC scope, live Supabase mutation reflection, and fail-closed errors', async () => {
  const rows = [
    makeWoRow({
      id: 'wo_rc_1',
      wo_number: 'WO-ALPHA-001',
      customer_name: 'Pelanggan Complete Pending',
      contractor_id: 'ctr_alpha',
      contractor_name: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      installer_id: INSTALLER_USER.id,
      installer_name: INSTALLER_USER.name,
      status_wo_agent: 'In Progress',
      status_wo_installer: 'Completed',
      report_status_label: 'Report COMPLETE',
      approval_status: 'BUTUH APPROVAL',
      check_in_at: new Date(Date.now() - 3600_000).toISOString(),
      check_out_at: new Date().toISOString(),
      progress_reports: [{ id: 'r1', reportStatus: 'COMPLETE', statusWOInstaller: 'Completed' }]
    }),
    makeWoRow({
      id: 'wo_ad_2',
      wo_number: 'WO-ALPHA-002',
      customer_name: 'Pelanggan Approved Done',
      contractor_id: 'ctr_alpha',
      contractor_name: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      installer_id: 'inst_other',
      installer_name: 'Teknisi lain',
      status_wo_agent: 'Done',
      status_wo_installer: 'Completed',
      dispatch_approval_status: 'Approved - Done',
      approval_status: 'APPROVED',
      ticket_result: 'DONE',
      check_in_at: new Date(Date.now() - 7200_000).toISOString(),
      check_out_at: new Date(Date.now() - 1800_000).toISOString()
    }),
    makeWoRow({
      id: 'wo_beta_3',
      wo_number: 'WO-BETA-003',
      customer_name: 'Pelanggan Beta Closed',
      contractor_id: 'ctr_beta',
      contractor_name: 'PT Beta Net',
      area: 'Depok',
      installer_id: 'inst_beta',
      installer_name: 'Teknisi Beta',
      status_wo_agent: 'Closed',
      status_wo_installer: 'Completed',
      dispatch_approval_status: 'Closed',
      approval_status: 'CLOSED',
      ticket_result: 'CLOSED',
      closed_at: new Date().toISOString()
    }),
    makeWoRow({
      id: 'wo_yest_4',
      wo_number: 'WO-ALPHA-YEST',
      appointment_date: YESTERDAY_WIB,
      contractor_id: 'ctr_alpha',
      contractor_name: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      installer_id: INSTALLER_USER.id,
      installer_name: INSTALLER_USER.name,
      status_wo_agent: 'In Progress',
      status_wo_installer: 'Assigned'
    })
  ];

  const { baseUrl, mock, cleanup } = await startServer(rows);
  try {
    // 1. Unauthenticated rejected (401)
    const unauth = await fetch(`${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today`);
    assert.equal(unauth.status, 401);

    // 2. Superadmin KPI summary + no-store headers
    const superSumRes = await fetch(`${baseUrl}/api/dashboard/kpi-summary?date=${TODAY_WIB}`, {
      headers: { Authorization: 'Bearer tok_super_fd02' }
    });
    assert.equal(superSumRes.status, 200);
    assert.match(superSumRes.headers.get('cache-control') || '', /no-store/i);
    const superSumJson = await superSumRes.json();
    assert.equal(superSumJson.summary.counts.totalToday, 3);
    assert.equal(superSumJson.summary.counts.reportComplete, 1);
    assert.equal(superSumJson.summary.counts.approvedDone, 1);
    assert.equal(superSumJson.summary.counts.closed, 2);

    // 3. Superadmin drilldown separates report_complete vs approved_done vs closed
    const ddReport = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=report_complete&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    assert.equal(ddReport.status, 200);
    assert.match(ddReport.headers.get('cache-control') || '', /no-store/i);
    const ddReportJson = await ddReport.json();
    assert.equal(ddReportJson.total, 1);
    assert.equal(ddReportJson.tickets[0].id, 'wo_rc_1');

    const ddApprovedDone = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=approved_done&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    const ddApprovedDoneJson = await ddApprovedDone.json();
    assert.equal(ddApprovedDoneJson.total, 1);
    assert.equal(ddApprovedDoneJson.tickets[0].id, 'wo_ad_2');

    const ddClosed = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=closed&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    const ddClosedJson = await ddClosed.json();
    assert.equal(ddClosedJson.total, 2);
    assert.deepEqual(
      ddClosedJson.tickets.map((t: any) => t.id).sort(),
      ['wo_ad_2', 'wo_beta_3']
    );

    // 4. Dispatch sees all operational today WOs + search works server-side
    const dispSearch = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today&date=${TODAY_WIB}&search=Approved%20Done`,
      { headers: { Authorization: 'Bearer tok_disp_fd02' } }
    );
    assert.equal(dispSearch.status, 200);
    const dispSearchJson = await dispSearch.json();
    assert.equal(dispSearchJson.totalUnfiltered, 3);
    assert.equal(dispSearchJson.total, 1);
    assert.equal(dispSearchJson.tickets[0].id, 'wo_ad_2');

    // 5. Leader scoped strictly to PT Alpha Fiber / Jakarta Selatan; cross-vendor override blocked (403)
    const leadDd = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_lead_fd02' } }
    );
    assert.equal(leadDd.status, 200);
    const leadDdJson = await leadDd.json();
    assert.equal(leadDdJson.total, 2);
    assert.ok(leadDdJson.tickets.every((t: any) => t.contractorName === 'PT Alpha Fiber'));

    const leadOverrideSummary = await fetch(
      `${baseUrl}/api/dashboard/kpi-summary?date=${TODAY_WIB}&contractor=${encodeURIComponent('PT Beta Net')}`,
      { headers: { Authorization: 'Bearer tok_lead_fd02' } }
    );
    assert.equal(leadOverrideSummary.status, 403);

    const leadOverrideDrill = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today&date=${TODAY_WIB}&area=Depok`,
      { headers: { Authorization: 'Bearer tok_lead_fd02' } }
    );
    assert.equal(leadOverrideDrill.status, 403);

    // 6. Installer sees only own assigned today WOs; cross-date & installerName spoofing blocked (403)
    const instDd = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_inst_fd02' } }
    );
    assert.equal(instDd.status, 200);
    const instDdJson = await instDd.json();
    assert.equal(instDdJson.total, 1);
    assert.equal(instDdJson.tickets[0].id, 'wo_rc_1');

    const instCrossDate = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today&date=${YESTERDAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_inst_fd02' } }
    );
    assert.equal(instCrossDate.status, 403);

    const instSpoof = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today&date=${TODAY_WIB}&installerName=${encodeURIComponent('Teknisi lain')}`,
      { headers: { Authorization: 'Bearer tok_inst_fd02' } }
    );
    assert.equal(instSpoof.status, 403);

    // 7. Invalid filterKey rejected (400)
    const badKey = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=bogus_metric&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    assert.equal(badKey.status, 400);

    // 8. Live DB mutation immediately changes subsequent drilldown & summary
    const beforeMutButuh = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=butuh_approval&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    const beforeMutButuhJson = await beforeMutButuh.json();
    assert.equal(beforeMutButuhJson.total, 1);
    assert.equal(beforeMutButuhJson.tickets[0].id, 'wo_rc_1');

    mock.workOrders[0].status_wo_agent = 'Done';
    mock.workOrders[0].approval_status = 'APPROVED';
    mock.workOrders[0].ticket_result = 'DONE';
    mock.workOrders[0].payload.statusWOAgent = 'Done';
    mock.workOrders[0].payload.dispatchApprovalStatus = 'Approved - Done';
    mock.workOrders[0].payload.approvalStatus = 'APPROVED';
    mock.workOrders[0].payload.ticketResult = 'DONE';

    const afterMutButuh = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=butuh_approval&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    const afterMutButuhJson = await afterMutButuh.json();
    assert.equal(afterMutButuhJson.total, 0);

    const afterMutApproved = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=approved_done&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    const afterMutApprovedJson = await afterMutApproved.json();
    assert.equal(afterMutApprovedJson.total, 2);

    // 9. Supabase failure fails closed with 503 (never 200 zero-masked fallback)
    mock.state.failWorkOrders = true;

    const failSum = await fetch(`${baseUrl}/api/dashboard/kpi-summary?date=${TODAY_WIB}`, {
      headers: { Authorization: 'Bearer tok_super_fd02' }
    });
    assert.equal(failSum.status, 503);
    const failSumJson = await failSum.json();
    assert.equal(failSumJson.success, false);

    const failDd = await fetch(
      `${baseUrl}/api/work-orders/kpi-drilldown?filterKey=total_today&date=${TODAY_WIB}`,
      { headers: { Authorization: 'Bearer tok_super_fd02' } }
    );
    assert.equal(failDd.status, 503);
    const failDdJson = await failDd.json();
    assert.equal(failDdJson.success, false);
  } finally {
    await cleanup();
  }
});

test('Architecture contracts: Dashboard activation, real LeaderPortal refresh, progress_reports invalidation, and elimination of client drilldown filter in TicketsTable', () => {
  const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

  const appSrc = read('src/App.tsx');
  const ctxSrc = read('src/context/AppContext.tsx');
  const ticketsTableSrc = read('src/components/tickets/TicketsTable.tsx');
  const leaderViewSrc = read('src/components/portals/LeaderProgressDashboardView.tsx');
  const installerPortalSrc = read('src/components/portals/InstallerPortal.tsx');
  const leaderPortalSrc = read('src/components/portals/LeaderPortal.tsx');
  const badgeSrc = read('src/components/common/KpiFreshnessBadge.tsx');

  // Task A: App.tsx explicit Dashboard activation hooks & throttle bypass via activateDashboardRefresh
  assert.match(appSrc, /const DASHBOARD_TABS = new Set\(\[[\s\S]*?'dashboard'[\s\S]*?'installer_dashboard'[\s\S]*?'progress_dashboard'[\s\S]*?\]\)/);
  assert.match(appSrc, /setDashboardActivationNonce\(n => n \+ 1\)/);
  assert.match(appSrc, /void activateDashboardRefresh\(\{/);
  assert.match(ctxSrc, /refreshKpiSummary\(\{[\s\S]*?force:\s*options\.force\s*\?\?\s*true[\s\S]*?silent:\s*false/);
  assert.match(ctxSrc, /kpiInFlightRef\.current/);

  // Task B & G: KpiFreshnessBadge supports STALE · MEMPERBARUI / STALE · SYNC while refreshing
  assert.match(badgeSrc, /isRefreshing\?: boolean/);
  assert.match(badgeSrc, /STALE · MEMPERBARUI/);

  // Task B: LeaderPortal performs real backend refresh instead of fake toast
  assert.match(leaderPortalSrc, /refreshActiveTickets\(\{ userInitiated: true \}\)/);
  assert.match(leaderPortalSrc, /refreshKpiSummary\(\{ force: true \}\)/);

  // Task C: TicketsTable no longer imports/uses filterTicketsForKpiDrilldown from local scopedTickets
  assert.equal(ticketsTableSrc.includes('filterTicketsForKpiDrilldown'), false);
  assert.match(ticketsTableSrc, /supabaseDb\s*\.fetchDashboardKpiDrilldown/);
  assert.match(leaderViewSrc, /supabaseDb\s*\.fetchDashboardKpiDrilldown/);
  assert.match(installerPortalSrc, /supabaseDb\s*\.fetchDashboardKpiDrilldown/);

  // Task D: progress_reports SSE & delta mutations invalidate both work_orders & kpi + woMutationVersion
  assert.match(ctxSrc, /schedule\(\['work_orders', 'kpi'\]\)/);
  assert.match(ctxSrc, /setWoMutationVersion\(v => v \+ 1\)/);
});
