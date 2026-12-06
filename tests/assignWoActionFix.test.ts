import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  isTicketAssignedName,
  isTicketUnassignedForInitialAssign,
  validateBulkAssignSelection
} from '../src/services/assignmentClientHelpers.ts';
import { LeaderAssignMatrixPanel } from '../src/components/portals/LeaderAssignMatrixPanel.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { AnimationProvider } from '../src/context/AnimationContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { MoraJawsSoundProvider } from '../src/context/SoundContext.tsx';
import { AppProvider } from '../src/context/AppContext.tsx';
import { UIConfigProvider } from '../src/context/UIConfigContext.tsx';
import {
  assignTicketInSupabase,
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
import type { Ticket, User } from '../src/types/index.ts';

interface MockOpts {
  workOrders: any[];
  users: any[];
  failHistoryForWoIds?: string[];
  failUpdateForWoIds?: string[];
  slowUpdateMs?: number;
}

function createAssignTestMockSupabase(opts: MockOpts) {
  const workOrders = opts.workOrders.map(w => ({ ...w, payload: { ...(w.payload || {}) } }));
  const users = opts.users.map(u => ({ ...u, payload: { ...(u.payload || {}) } }));
  const historyRows: any[] = [];
  const auditLogs: any[] = [];
  const failHistorySet = new Set(opts.failHistoryForWoIds || []);
  const failUpdateSet = new Set(opts.failUpdateForWoIds || []);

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
                  if (opts.slowUpdateMs) {
                    await new Promise(r => setTimeout(r, opts.slowUpdateMs));
                  }
                  const idx = workOrders.findIndex(w => w[col] === val);
                  if (idx === -1) {
                    return { data: null, error: { code: 'PGRST116', message: 'Work order not found' } };
                  }
                  if (failUpdateSet.has(workOrders[idx].id)) {
                    return { data: null, error: { code: 'ECONNREFUSED', message: 'Simulated Supabase write error' } };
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
          }),
          select: () => ({
            eq: () => ({ order: async () => ({ data: historyRows, error: null }) }),
            or: () => ({ order: async () => ({ data: historyRows, error: null }) })
          })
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

      if (table === 'notifications') {
        return {
          insert: (rows: any[]) => Promise.resolve({ data: rows, error: null }),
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

  return {
    client,
    getWorkOrders: () => workOrders,
    getHistory: () => historyRows,
    getAuditLogs: () => auditLogs
  };
}

const LEADER_USER: User = {
  id: 'usr_leader_fix',
  name: 'Leader Budi',
  username: 'leader_budi',
  role: 'leader',
  contractorId: 'ctr_fm',
  contractor: 'PT Fiberindo Mitra',
  area: 'Bandung 02',
  active: true
};

const ACTIVE_INSTALLER: User = {
  id: 'usr_inst_active_01',
  name: 'Rizky Pratama',
  username: 'rizky_p',
  role: 'installer',
  contractorId: 'ctr_fm',
  contractor: 'PT Fiberindo Mitra',
  area: 'Bandung 02',
  phone: '081234567890',
  active: true
};

const INACTIVE_INSTALLER: User = {
  id: 'usr_inst_inactive_02',
  name: 'Teknisi Nonaktif',
  username: 'tech_off',
  role: 'installer',
  contractorId: 'ctr_fm',
  contractor: 'PT Fiberindo Mitra',
  area: 'Bandung 02',
  active: false
};

function makeClientTicket(id: string, woNumber: string, overrides: Partial<Ticket> = {}): Ticket {
  return {
    id,
    woNumber,
    idCustomer: '1234567',
    customerName: 'Pelanggan Uji',
    customerPhone: '081200001111',
    streetName: 'Jl. Merdeka No. 1',
    area: 'Bandung 02',
    contractorId: 'ctr_fm',
    contractorName: 'PT Fiberindo Mitra',
    contactorName: 'PT Fiberindo Mitra',
    appointmentDate: '2026-11-30',
    slotTime: '09:00 - 11:00',
    ticketCategory: 'New Installation',
    statusWOAgent: 'OPEN',
    statusWOInstaller: 'Unassigned',
    installerName: '',
    createdAt: '2026-11-30T01:00:00Z',
    updatedAt: '2026-11-30T01:00:00Z',
    ...overrides
  } as Ticket;
}

// ---------------------------------------------------------------------------
// UI Toolbar & Pre-Assignment Validation Tests (Scenarios 3, 4, 5, 6, 7)
// ---------------------------------------------------------------------------

test('UI: LeaderAssignMatrixPanel renders clickable Tugaskan button even before installer picked, supports loading state & quota prop', () => {
  const t1 = makeClientTicket('wo_ui_1', 'WO-UI-001');
  const t2 = makeClientTicket('wo_ui_2', 'WO-UI-002', { installerName: 'Unassigned', statusWOInstaller: 'Unassigned' });
  const t3 = makeClientTicket('wo_ui_3', 'WO-UI-003', { installerName: 'Rizky Pratama', statusWOInstaller: 'Assigned' });

  const baseProps = {
    totalScopedCount: 2,
    filteredTickets: [t1, t2, t3],
    paginatedTickets: [t1, t2, t3],
    unassignedCount: 2,
    assignedCount: 1,
    inProgressCount: 0,
    completedCount: 0,
    pendingCount: 0,
    problemCount: 0,
    clusterOptions: ['Bandung 02'],
    technicians: [
      {
        installer: ACTIVE_INSTALLER,
        assignedCount: 4,
        completedCount: 0,
        maxLimit: 4,
        hasCustomLimit: false,
        remainingSlots: 0,
        utilizationPct: 100,
        isFull: true,
        liveStatusLabel: 'Standby',
        liveLocationLabel: 'Bandung 02',
        liveTone: 'standby' as const,
        slots: []
      }
    ],
    searchQuery: '',
    onSearchChange: () => {},
    slotFilter: 'ALL',
    onSlotFilterChange: () => {},
    statusFilter: 'all',
    onStatusFilterChange: () => {},
    clusterFilter: 'ALL',
    onClusterFilterChange: () => {},
    installerFilter: 'ALL',
    onInstallerFilterChange: () => {},
    onResetFilters: () => {},
    selectedTicketIds: ['wo_ui_1'],
    onToggleSelectTicket: () => {},
    onSelectAllUnassigned: () => {},
    onClearSelection: () => {},
    bulkQuickInstaller: '',
    onBulkQuickInstallerChange: () => {},
    onExecuteBulkQuickAssign: () => {},
    isLeaderRole: true,
    isSubmittingAssign: false,
    enforceStrictQuotaLimit: false,
    onInlineAssign: () => {},
    onOpenReassignModal: () => {},
    onOpenWhatsAppModal: () => {},
    onSelectTicket: () => {},
    visibleColumns: [],
    renderHeaderCell: () => null,
    renderBodyCell: () => null,
    expandedRowIds: {},
    classifyTicketOperational: () => ({ category: 'unassigned' as const, label: 'Unassigned', progressPercent: 0, color: '' }),
    onExportCopy: () => {},
    onExportCSV: () => {},
    onExportExcel: () => {},
    onPrint: () => {},
    rowsPerPage: 25,
    onRowsPerPageChange: () => {},
    currentPage: 1,
    totalPages: 1,
    onPageChange: () => {}
  };

  const wrapWithProviders = (node: React.ReactElement) =>
    React.createElement(
      ToastProvider,
      null,
      React.createElement(
        AnimationProvider,
        null,
        React.createElement(
          OfflineSyncProvider,
          null,
          React.createElement(
            MoraJawsSoundProvider,
            null,
            React.createElement(
              AppProvider,
              null,
              React.createElement(UIConfigProvider, null, node)
            )
          )
        )
      )
    );

  const htmlDefault = renderToStaticMarkup(
    wrapWithProviders(React.createElement(LeaderAssignMatrixPanel, baseProps))
  );
  assert.ok(htmlDefault.includes('data-testid="leader-bulk-quick-assign-btn"'));
  assert.ok(htmlDefault.includes('Pilih Semua Unassigned Halaman Ini (2 WO)'), 'Must count "Unassigned" string literal as unassigned');
  assert.ok(htmlDefault.includes('>Tugaskan<'));
  assert.ok(
    !/data-testid="leader-bulk-quick-assign-btn"[^>]*disabled=""/.test(htmlDefault),
    'Tugaskan button must NOT be silently disabled when bulkQuickInstaller is empty so click validation feedback always fires'
  );

  const htmlLoading = renderToStaticMarkup(
    wrapWithProviders(React.createElement(LeaderAssignMatrixPanel, { ...baseProps, isSubmittingAssign: true }))
  );
  assert.ok(htmlLoading.includes('Menyimpan...'));
  assert.ok(htmlLoading.includes('aria-busy="true"'));
  assert.ok(htmlLoading.includes('disabled=""'));
});

test('Client validation covers Scenarios 4, 5, 6, 7 (empty WO, empty installer, already assigned, inactive installer, quota)', () => {
  const unassigned1 = makeClientTicket('wo_1', 'WO-001');
  const assigned1 = makeClientTicket('wo_2', 'WO-002', {
    installerName: 'Rizky Pratama',
    installerId: 'usr_inst_active_01',
    statusWOInstaller: 'Assigned'
  });

  // Scenario 4: 0 WOs selected
  const s4 = validateBulkAssignSelection({
    selectedIds: [],
    allTickets: [unassigned1],
    users: [LEADER_USER, ACTIVE_INSTALLER],
    leader: LEADER_USER,
    installerName: ACTIVE_INSTALLER.name,
    installerId: ACTIVE_INSTALLER.id
  });
  assert.equal(s4.valid, false);
  assert.equal(s4.code, 'NO_WO_SELECTED');

  // Scenario 5: WO selected but no technician
  const s5 = validateBulkAssignSelection({
    selectedIds: ['wo_1'],
    allTickets: [unassigned1],
    users: [LEADER_USER, ACTIVE_INSTALLER],
    leader: LEADER_USER,
    installerName: '',
    installerId: ''
  });
  assert.equal(s5.valid, false);
  assert.equal(s5.code, 'NO_INSTALLER_SELECTED');

  // Scenario 6: Already assigned WO rejected before API
  const s6 = validateBulkAssignSelection({
    selectedIds: ['wo_2'],
    allTickets: [assigned1],
    users: [LEADER_USER, ACTIVE_INSTALLER],
    leader: LEADER_USER,
    installerName: ACTIVE_INSTALLER.name,
    installerId: ACTIVE_INSTALLER.id
  });
  assert.equal(s6.valid, false);
  assert.equal(s6.code, 'WO_ALREADY_ASSIGNED');
  assert.equal(isTicketAssignedName('Unassigned'), false);
  assert.equal(isTicketUnassignedForInitialAssign(assigned1).unassigned, false);

  // Scenario 7: Inactive technician rejected before API
  const s7 = validateBulkAssignSelection({
    selectedIds: ['wo_1'],
    allTickets: [unassigned1],
    users: [LEADER_USER, ACTIVE_INSTALLER, INACTIVE_INSTALLER],
    leader: LEADER_USER,
    installerName: INACTIVE_INSTALLER.name,
    installerId: INACTIVE_INSTALLER.id
  });
  assert.equal(s7.valid, false);
  assert.equal(s7.code, 'INSTALLER_INACTIVE');
});

// ---------------------------------------------------------------------------
// End-to-End Backend & Supabase Adapter Scenarios (1, 2, 3, 6, 7, 8, 9, 10, 11)
// ---------------------------------------------------------------------------

test('E2E HTTP + Supabase scenarios 1, 2, 6, 7, 8, 9, 10, 11 via POST /api/tickets/assign', async () => {
  const todayWib = getJakartaDateStringServer();
  const mock = createAssignTestMockSupabase({
    workOrders: [
      {
        id: 'wo_s1',
        wo_number: 'WO-FIX-001',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        slot_time: '09:00 - 11:00',
        status_wo_installer: 'Unassigned',
        installer_name: null,
        installer_id: null,
        is_deleted: false,
        is_archived: false,
        updated_at: `${todayWib}T00:00:00Z`,
        payload: { woNumber: 'WO-FIX-001' }
      },
      {
        id: 'wo_s2_a',
        wo_number: 'WO-FIX-002A',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        slot_time: '09:00 - 11:00',
        status_wo_installer: 'Unassigned',
        installer_name: null,
        installer_id: null,
        is_deleted: false,
        is_archived: false,
        updated_at: `${todayWib}T00:00:00Z`,
        payload: { woNumber: 'WO-FIX-002A' }
      },
      {
        id: 'wo_s2_b',
        wo_number: 'WO-FIX-002B',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        slot_time: '11:00 - 13:00',
        status_wo_installer: 'Unassigned',
        installer_name: null,
        installer_id: null,
        is_deleted: false,
        is_archived: false,
        updated_at: `${todayWib}T00:00:00Z`,
        payload: { woNumber: 'WO-FIX-002B' }
      },
      {
        id: 'wo_s6_assigned',
        wo_number: 'WO-FIX-006',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        slot_time: '13:00 - 15:00',
        status_wo_installer: 'Assigned',
        installer_name: 'Installer Lama',
        installer_id: 'usr_inst_lama',
        installer_uid: 'usr_inst_lama',
        assigned_to_uid: 'usr_inst_lama',
        is_deleted: false,
        is_archived: false,
        updated_at: `${todayWib}T00:00:00Z`,
        payload: { woNumber: 'WO-FIX-006', installerId: 'usr_inst_lama' }
      },
      {
        id: 'wo_s9_fail_hist',
        wo_number: 'WO-FIX-009',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        slot_time: '15:00 - 17:00',
        status_wo_installer: 'Unassigned',
        installer_name: null,
        installer_id: null,
        is_deleted: false,
        is_archived: false,
        updated_at: `${todayWib}T00:00:00Z`,
        payload: { woNumber: 'WO-FIX-009' }
      },
      {
        id: 'wo_s10_untouched',
        wo_number: 'WO-FIX-010',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        slot_time: '15:00 - 17:00',
        status_wo_installer: 'Unassigned',
        installer_name: null,
        installer_id: null,
        is_deleted: false,
        is_archived: false,
        updated_at: `${todayWib}T00:00:00Z`,
        payload: { woNumber: 'WO-FIX-010' }
      }
    ],
    users: [
      {
        id: 'usr_leader_fix',
        name: 'Leader Budi',
        username: 'leader_budi',
        role: 'leader',
        contractor_id: 'ctr_fm',
        contractor: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        active: true,
        is_deleted: false,
        session_version: 1
      },
      {
        id: 'usr_inst_active_01',
        name: 'Rizky Pratama',
        username: 'rizky_p',
        role: 'installer',
        contractor_id: 'ctr_fm',
        contractor: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        phone: '081234567890',
        active: true,
        is_deleted: false,
        session_version: 1
      },
      {
        id: 'usr_inst_inactive_02',
        name: 'Teknisi Nonaktif',
        username: 'tech_off',
        role: 'installer',
        contractor_id: 'ctr_fm',
        contractor: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        active: false,
        is_deleted: false,
        session_version: 1
      }
    ],
    failHistoryForWoIds: ['wo_s9_fail_hist']
  });

  setSupabaseBackendClientForTesting(mock.client);
  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  SERVER_SESSIONS.push({
    sessionId: 'sess_leader_fix',
    token: 'tok_leader_fix',
    userId: 'usr_leader_fix',
    username: 'leader_budi',
    name: 'Leader Budi',
    role: 'leader',
    contractor: 'PT Fiberindo Mitra',
    contractorId: 'ctr_fm',
    area: 'Bandung 02',
    sessionVersion: 1,
    loginAt: nowIso,
    lastActivityAt: nowIso,
    expiresAt: futureIso,
    status: 'active',
    ipAddress: '127.0.0.1',
    userAgent: 'TestSuite',
    deviceType: 'desktop'
  });

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const postAssign = async (body: Record<string, any>) => {
      const res = await fetch(`${baseUrl}/api/tickets/assign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_leader_fix'
        },
        body: JSON.stringify(body)
      });
      const json = await res.json();
      return { status: res.status, json };
    };

    // Scenario 1: Single Unassigned WO assigned to active installer -> persists all columns
    const r1 = await postAssign({
      ticketIds: ['wo_s1'],
      installerId: 'usr_inst_active_01',
      installerName: 'Rizky Pratama',
      idempotencyKey: 'idem_s1_001'
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.success, true);
    assert.equal(r1.json.workOrders.length, 1);
    assert.equal(r1.json.workOrders[0].installerId, 'usr_inst_active_01');
    assert.equal(r1.json.workOrders[0].statusWOInstaller, 'Assigned');
    const dbWo1 = mock.getWorkOrders().find(w => w.id === 'wo_s1');
    assert.equal(dbWo1.installer_id, 'usr_inst_active_01');
    assert.equal(dbWo1.installer_uid, 'usr_inst_active_01');
    assert.equal(dbWo1.assigned_to_uid, 'usr_inst_active_01');
    assert.equal(dbWo1.installer_name, 'Rizky Pratama');
    assert.equal(dbWo1.status_wo_installer, 'Assigned');
    assert.equal(mock.getHistory().length, 1);

    // Scenario 8: Rapid concurrent double-click with identical idempotencyKey -> no duplicate history or error
    const [r8a, r8b] = await Promise.all([
      postAssign({
        ticketIds: ['wo_s1'],
        installerId: 'usr_inst_active_01',
        installerName: 'Rizky Pratama',
        idempotencyKey: 'idem_s1_001'
      }),
      postAssign({
        ticketIds: ['wo_s1'],
        installerId: 'usr_inst_active_01',
        installerName: 'Rizky Pratama',
        idempotencyKey: 'idem_s1_001'
      })
    ]);
    assert.equal(r8a.status, 200);
    assert.equal(r8b.status, 200);
    assert.equal(mock.getHistory().length, 1, 'Double-click must NOT create duplicate assignment_history');

    // Scenario 2: Multiple (2) Unassigned WOs assigned in bulk -> both persisted
    const r2 = await postAssign({
      ticketIds: ['wo_s2_a', 'wo_s2_b'],
      installerId: 'usr_inst_active_01',
      installerName: 'Rizky Pratama',
      idempotencyKey: 'idem_s2_001'
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.success, true);
    assert.equal(r2.json.workOrders.length, 2);
    assert.equal(mock.getHistory().length, 3);

    // Scenario 6: Assigning an already-assigned WO (new action without retry key) -> rejected HTTP 409, old installer preserved
    const r6 = await postAssign({
      ticketIds: ['wo_s6_assigned'],
      installerId: 'usr_inst_active_01',
      installerName: 'Rizky Pratama',
      idempotencyKey: 'idem_s6_001'
    });
    assert.equal(r6.status, 409);
    assert.equal(r6.json.success, false);
    assert.equal(r6.json.code, 'WO_ALREADY_ASSIGNED');
    const dbWo6 = mock.getWorkOrders().find(w => w.id === 'wo_s6_assigned');
    assert.equal(dbWo6.installer_name, 'Installer Lama', 'Existing installer must NOT be overwritten');
    assert.equal(dbWo6.installer_id, 'usr_inst_lama');

    // Scenario 7: Inactive technician -> rejected HTTP 400
    const r7 = await postAssign({
      ticketIds: ['wo_s10_untouched'],
      installerId: 'usr_inst_inactive_02',
      installerName: 'Teknisi Nonaktif',
      idempotencyKey: 'idem_s7_001'
    });
    assert.equal(r7.status, 400);
    assert.equal(r7.json.success, false);

    // Scenario 9: Partial / history failure triggers compensating rollback on failed WO -> stays Unassigned
    const r9 = await postAssign({
      ticketIds: ['wo_s9_fail_hist'],
      installerId: 'usr_inst_active_01',
      installerName: 'Rizky Pratama',
      idempotencyKey: 'idem_s9_001'
    });
    assert.equal(r9.status, 500);
    assert.equal(r9.json.success, false);
    assert.equal(r9.json.code, 'ASSIGNMENT_HISTORY_FAILED');
    const dbWo9 = mock.getWorkOrders().find(w => w.id === 'wo_s9_fail_hist');
    assert.equal(dbWo9.status_wo_installer, 'Unassigned', 'Failed WO must roll back to Unassigned');
    assert.equal(dbWo9.installer_name, null);

    // Scenario 10: Unselected WO remains strictly untouched as Unassigned
    const dbWo10 = mock.getWorkOrders().find(w => w.id === 'wo_s10_untouched');
    assert.equal(dbWo10.status_wo_installer, 'Unassigned');
    assert.equal(dbWo10.installer_name, null);
    assert.equal(dbWo10.installer_id, null);

    // Scenario 11: Assigned WOs appear in Installer Portal paginated feed for usr_inst_active_01
    const installerFeed = await getWorkOrdersFromSupabasePaginated({
      userRole: 'installer',
      userId: 'usr_inst_active_01',
      page: 1,
      limit: 50
    });
    assert.equal(installerFeed.success, true);
    const assignedWoIds = (installerFeed.data?.tickets || []).map((t: any) => t.id).sort();
    assert.deepEqual(assignedWoIds, ['wo_s1', 'wo_s2_a', 'wo_s2_b']);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
  }
});

test('Scenario 8b + 9b: Concurrent lock serializes double-click without idempotencyKey and HTTP 422 reports partial bulk failure accurately', async () => {
  const todayWib = getJakartaDateStringServer();
  const mock = createAssignTestMockSupabase({
    workOrders: [
      {
        id: 'wo_race_1',
        wo_number: 'WO-RACE-001',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        status_wo_installer: 'Unassigned',
        installer_name: null,
        installer_id: null,
        is_deleted: false,
        is_archived: false,
        payload: { woNumber: 'WO-RACE-001' }
      },
      {
        id: 'wo_partial_ok',
        wo_number: 'WO-PART-OK',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        status_wo_installer: 'Unassigned',
        installer_name: null,
        installer_id: null,
        is_deleted: false,
        is_archived: false,
        payload: { woNumber: 'WO-PART-OK' }
      },
      {
        id: 'wo_partial_fail',
        wo_number: 'WO-PART-FAIL',
        contractor_id: 'ctr_fm',
        contractor_name: 'PT Fiberindo Mitra',
        contactor_name: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        appointment_date: todayWib,
        status_wo_installer: 'Assigned',
        installer_name: 'Installer Sebelumnya',
        installer_id: 'usr_inst_prev',
        is_deleted: false,
        is_archived: false,
        payload: { woNumber: 'WO-PART-FAIL' }
      }
    ],
    users: [
      {
        id: 'usr_leader_fix',
        name: 'Leader Budi',
        username: 'leader_budi',
        role: 'leader',
        contractor_id: 'ctr_fm',
        contractor: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        active: true,
        is_deleted: false,
        session_version: 1
      },
      {
        id: 'usr_inst_active_01',
        name: 'Rizky Pratama',
        username: 'rizky_p',
        role: 'installer',
        contractor_id: 'ctr_fm',
        contractor: 'PT Fiberindo Mitra',
        area: 'Bandung 02',
        active: true,
        is_deleted: false
      }
    ],
    slowUpdateMs: 40
  });

  setSupabaseBackendClientForTesting(mock.client);
  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  SERVER_SESSIONS.push({
    sessionId: 'sess_leader_race',
    token: 'tok_leader_race',
    userId: 'usr_leader_fix',
    username: 'leader_budi',
    name: 'Leader Budi',
    role: 'leader',
    contractor: 'PT Fiberindo Mitra',
    contractorId: 'ctr_fm',
    area: 'Bandung 02',
    sessionVersion: 1,
    loginAt: nowIso,
    lastActivityAt: nowIso,
    expiresAt: futureIso,
    status: 'active',
    ipAddress: '127.0.0.1',
    userAgent: 'TestSuite',
    deviceType: 'desktop'
  });

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Concurrent race without shared idempotencyKey: first wins & creates 1 history; second sees WO_ALREADY_ASSIGNED (409)
    const [raceA, raceB] = await Promise.all([
      assignTicketInSupabase({
        workOrderIdOrWoNumber: 'wo_race_1',
        installerId: 'usr_inst_active_01',
        installerName: 'Rizky Pratama',
        performedBy: 'Leader Budi',
        performedByRole: 'leader',
        performedById: 'usr_leader_fix',
        userContractor: 'PT Fiberindo Mitra',
        userContractorId: 'ctr_fm',
        userArea: 'Bandung 02',
        userRole: 'leader',
        requireUnassigned: true,
        idempotencyKey: 'race_key_A'
      }),
      assignTicketInSupabase({
        workOrderIdOrWoNumber: 'wo_race_1',
        installerId: 'usr_inst_active_01',
        installerName: 'Rizky Pratama',
        performedBy: 'Leader Budi',
        performedByRole: 'leader',
        performedById: 'usr_leader_fix',
        userContractor: 'PT Fiberindo Mitra',
        userContractorId: 'ctr_fm',
        userArea: 'Bandung 02',
        userRole: 'leader',
        requireUnassigned: true,
        idempotencyKey: 'race_key_B'
      })
    ]);
    assert.equal(raceA.success, true);
    assert.equal(raceB.success, false);
    assert.equal(raceB.error?.code, 'WO_ALREADY_ASSIGNED');
    assert.equal(mock.getHistory().filter(h => h.work_order_id === 'wo_race_1').length, 1);

    // Scenario 9b: Bulk partial failure returns HTTP 422 with exact workOrders (1) and failed (1)
    const partialRes = await fetch(`${baseUrl}/api/tickets/assign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_leader_race'
      },
      body: JSON.stringify({
        ticketIds: ['wo_partial_ok', 'wo_partial_fail'],
        installerId: 'usr_inst_active_01',
        installerName: 'Rizky Pratama',
        idempotencyKey: 'partial_batch_001'
      })
    });
    const partialJson = await partialRes.json();
    assert.equal(partialRes.status, 422);
    assert.equal(partialJson.success, false);
    assert.equal(partialJson.workOrders.length, 1);
    assert.equal(partialJson.workOrders[0].id, 'wo_partial_ok');
    assert.equal(partialJson.failed.length, 1);
    assert.equal(partialJson.failed[0].id, 'wo_partial_fail');
    assert.equal(partialJson.failed[0].code, 'WO_ALREADY_ASSIGNED');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
  }
});
