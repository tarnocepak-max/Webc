import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeHotDeskReportStatusCounts,
  resolveHotDeskWoReportCategory,
  resolveTechnicianReportStatus
} from '../src/services/woLifecycleService.ts';
import { isEligibleForVerificationQueue } from '../src/services/ticketMyRepublicHelpers.ts';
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
  APPROVAL_STATUS_CONFIG,
  APPROVAL_STATUS_OPTIONS,
  getApprovalStatusConfig
} from '../src/components/common/ApprovalStatusSelect.tsx';
import { resolveUnifiedStatusVisual } from '../src/components/common/Badge.tsx';
import type { Ticket } from '../src/types/index.ts';

function createHotDeskMockSupabase(opts: { workOrders: any[]; users: any[] }) {
  const workOrders = opts.workOrders.map(w => ({ ...w, payload: { ...(w.payload || {}) } }));
  const users = opts.users.map(u => ({ ...u, payload: { ...(u.payload || {}) } }));
  const progressHistoryRows: any[] = [];
  const auditLogs: any[] = [];

  const readField = (row: any, fieldExpr: string) => {
    const jsonMatch = fieldExpr.match(/^payload->>([a-zA-Z0-9_]+)$/);
    if (jsonMatch) return row.payload?.[jsonMatch[1]];
    return row[fieldExpr];
  };

  const applyFilters = (
    rows: any[],
    eqFilters: Array<[string, any]>,
    inFilters: Array<[string, any[]]>,
    orExprs: string[]
  ) => {
    return rows.filter(row => {
      for (const [col, val] of eqFilters) {
        if (readField(row, col) !== val) return false;
      }
      for (const [col, vals] of inFilters) {
        if (!vals.includes(readField(row, col))) return false;
      }
      for (const expr of orExprs) {
        const parts = expr.split(',').map(s => s.trim()).filter(Boolean);
        let matchedAny = false;
        for (const p of parts) {
          const eqMatch = p.match(/^([a-zA-Z0-9_>-]+)\.eq\.(.+)$/);
          if (eqMatch) {
            const colExpr = eqMatch[1];
            const rawVal = eqMatch[2].replace(/^"|"$/g, '');
            if (String(readField(row, colExpr) || '') === rawVal) matchedAny = true;
          }
        }
        if (!matchedAny) return false;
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
            const orExprs: string[] = [];

            const builder: any = {
              eq: (col: string, val: any) => {
                eqFilters.push([col, val]);
                return builder;
              },
              in: (col: string, vals: any[]) => {
                inFilters.push([col, vals]);
                return builder;
              },
              ilike: () => builder,
              gte: () => builder,
              or: (expr: string) => {
                orExprs.push(expr);
                return builder;
              },
              order: () => builder,
              limit: () => builder,
              range: () => builder,
              single: async () => {
                const matched = applyFilters(workOrders, eqFilters, inFilters, orExprs);
                if (matched.length === 0) {
                  return { data: null, error: { code: 'PGRST116', message: 'Row not found' } };
                }
                return { data: { ...matched[0], payload: { ...(matched[0].payload || {}) } }, error: null };
              },
              maybeSingle: async () => {
                const matched = applyFilters(workOrders, eqFilters, inFilters, orExprs);
                return {
                  data: matched[0] ? { ...matched[0], payload: { ...(matched[0].payload || {}) } } : null,
                  error: null
                };
              },
              then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
                const matched = applyFilters(workOrders, eqFilters, inFilters, orExprs);
                return Promise.resolve({
                  data: matched.map(r => ({ ...r, payload: { ...(r.payload || {}) } })),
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

      if (table === 'wo_progress_report_history') {
        return {
          insert: async (rows: any[]) => {
            const inserted = rows.map(r => ({
              ...r,
              created_at: r.created_at || new Date().toISOString()
            }));
            progressHistoryRows.push(...inserted);
            return { data: inserted, error: null };
          },
          select: () => {
            const eqFilters: Array<[string, any]> = [];
            const builder: any = {
              eq: (col: string, val: any) => {
                eqFilters.push([col, val]);
                return builder;
              },
              order: () => builder,
              limit: () => builder,
              then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
                const matched = progressHistoryRows.filter(row =>
                  eqFilters.every(([col, val]) => row[col] === val)
                );
                return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
              }
            };
            return builder;
          }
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

      if (table === 'audit_logs') {
        return {
          insert: async (rows: any[]) => {
            auditLogs.push(...rows);
            return { data: rows, error: null };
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

  return { client, workOrders, progressHistoryRows };
}

function makeBaseTicket(id: string, overrides: Partial<Ticket> = {}): Ticket {
  return {
    id,
    woNumber: `WO-${id}`,
    idCustomer: `CUST-${id}`,
    customerName: `Pelanggan ${id}`,
    address: 'Jl. Mampang No. 1',
    area: 'Jakarta Selatan',
    package: 'MyGamer 250 Mbps',
    statusWOInstaller: 'Progress',
    statusWOAgent: 'Open',
    contactorName: 'PT Mora',
    leaderName: 'Leader A',
    installerName: 'Teknisi A',
    appointmentDate: '2026-12-01',
    slotTime: '09:00 - 11:00 WIB',
    approvalStatus: 'NONE',
    updatedAt: new Date().toISOString(),
    ...overrides
  } as Ticket;
}

test('computeHotDeskReportStatusCounts & resolveHotDeskWoReportCategory: accurate 4-status counts without double counting', () => {
  const donePendingApprove = makeBaseTicket('1', {
    approvalStatus: 'BUTUH APPROVAL',
    reportStatusLabel: 'COMPLETE',
    statusWOAgent: 'Pending', // stale pre-approval agent status must NOT override technician COMPLETE report
    technicalReport: { submittedAt: '2026-12-01T02:00:00.000Z', workResult: 'COMPLETE' } as any
  });
  const pendingReport = makeBaseTicket('2', {
    approvalStatus: 'BUTUH APPROVAL',
    reportStatusLabel: 'PENDING',
    technicalReport: { submittedAt: '2026-12-01T02:05:00.000Z', workResult: 'PENDING' } as any
  });
  const pendingReclassifiedAsRescheduleOnApprove = makeBaseTicket('3', {
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Reschedule',
    statusWOAgent: 'Reschedule',
    ticketResult: 'Closed',
    reportStatusLabel: 'PENDING', // technician originally reported PENDING, Dispatch finalized Reschedule
    technicalReport: { submittedAt: '2026-12-01T02:10:00.000Z', workResult: 'PENDING' } as any
  });
  const cancelReport = makeBaseTicket('4', {
    approvalStatus: 'BUTUH APPROVAL',
    reportStatusLabel: 'CANCEL',
    technicalReport: { submittedAt: '2026-12-01T02:15:00.000Z', workResult: 'CANCEL' } as any
  });
  const unreportedImportPending = makeBaseTicket('5', {
    approvalStatus: 'NONE',
    statusWOAgent: 'Pending',
    reportStatusLabel: ''
  });
  const deletedTicket = makeBaseTicket('6', {
    isDeleted: true,
    approvalStatus: 'BUTUH APPROVAL',
    reportStatusLabel: 'COMPLETE'
  });

  // Duplicate ID 1 & ID 2 included intentionally to verify zero double counting
  const counts = computeHotDeskReportStatusCounts([
    donePendingApprove,
    donePendingApprove,
    pendingReport,
    pendingReport,
    pendingReclassifiedAsRescheduleOnApprove,
    cancelReport,
    unreportedImportPending,
    deletedTicket
  ]);

  assert.equal(resolveHotDeskWoReportCategory(donePendingApprove), 'Done');
  assert.equal(resolveHotDeskWoReportCategory(pendingReport), 'Pending');
  assert.equal(resolveHotDeskWoReportCategory(pendingReclassifiedAsRescheduleOnApprove), 'Reschedule');
  assert.equal(resolveHotDeskWoReportCategory(cancelReport), 'Cancel');
  assert.equal(resolveHotDeskWoReportCategory(unreportedImportPending), null);
  assert.equal(resolveHotDeskWoReportCategory(deletedTicket), null);

  assert.deepEqual(counts, {
    done: 1,
    pending: 1,
    reschedule: 1,
    cancel: 1,
    total: 4
  });
});

test('Backend /api/work-orders/:id/approve-report: preserves remarksAgent strictly separate from Dispatch approvalNotes and syncs queue eligibility', async () => {
  const today = getJakartaDateStringServer();
  const users = [
    {
      id: 'u_hd_dispatch',
      username: 'dispatch_hd',
      name: 'Dispatch HotDesk',
      role: 'dispatch',
      status: 'active',
      payload: { id: 'u_hd_dispatch', username: 'dispatch_hd', name: 'Dispatch HotDesk', role: 'dispatch' }
    },
    {
      id: 'u_hd_leader',
      username: 'leader_hd',
      name: 'Leader Only',
      role: 'leader',
      status: 'active',
      payload: { id: 'u_hd_leader', username: 'leader_hd', name: 'Leader Only', role: 'leader' }
    }
  ];

  const workOrders = [
    {
      id: 'wo_sep_existing_agent',
      wo_number: 'WO-SEP-1',
      customer_id: '88001',
      customer_name: 'Pelanggan Note Asli',
      area: 'Jakarta Selatan',
      appointment_date: today,
      status_wo_installer: 'Completed',
      status_wo_agent: 'Open',
      is_deleted: false,
      is_archived: false,
      payload: {
        id: 'wo_sep_existing_agent',
        woNumber: 'WO-SEP-1',
        idCustomer: '88001',
        customerName: 'Pelanggan Note Asli',
        area: 'Jakarta Selatan',
        appointmentDate: today,
        contactorName: 'PT Mora',
        approvalStatus: 'BUTUH APPROVAL',
        reportStatusLabel: 'COMPLETE',
        remarksAgent: 'Catatan asli Agent CS sebelum lapangan',
        technicalReport: { submittedAt: `${today}T03:00:00.000Z`, workResult: 'COMPLETE' },
        progressReports: [{ id: 'pr_sep_1', reportStatus: 'COMPLETE', timestamp: `${today}T03:05:00.000Z` }]
      }
    },
    {
      id: 'wo_sep_empty_agent',
      wo_number: 'WO-SEP-2',
      customer_id: '88002',
      customer_name: 'Pelanggan Tanpa Agent Note',
      area: 'Jakarta Pusat',
      appointment_date: today,
      status_wo_installer: 'Pending Technical',
      status_wo_agent: 'Open',
      is_deleted: false,
      is_archived: false,
      payload: {
        id: 'wo_sep_empty_agent',
        woNumber: 'WO-SEP-2',
        idCustomer: '88002',
        customerName: 'Pelanggan Tanpa Agent Note',
        area: 'Jakarta Pusat',
        appointmentDate: today,
        contactorName: 'PT Mora',
        approvalStatus: 'BUTUH APPROVAL',
        reportStatusLabel: 'PENDING',
        technicalReport: { submittedAt: `${today}T03:10:00.000Z`, workResult: 'PENDING' },
        progressReports: [{ id: 'pr_sep_2', reportStatus: 'PENDING', timestamp: `${today}T03:15:00.000Z` }]
      }
    }
  ];

  const mock = createHotDeskMockSupabase({ workOrders, users });
  setSupabaseBackendClientForTesting(mock.client);

  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  SERVER_SESSIONS.push(
    {
      sessionId: 'sess_hd_dispatch',
      token: 'tok_hd_dispatch',
      userId: 'u_hd_dispatch',
      username: 'dispatch_hd',
      name: 'Dispatch HotDesk',
      role: 'dispatch',
      contractor: '',
      contractorId: '',
      area: '',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'HotDeskTest',
      deviceType: 'desktop'
    },
    {
      sessionId: 'sess_hd_leader',
      token: 'tok_hd_leader',
      userId: 'u_hd_leader',
      username: 'leader_hd',
      name: 'Leader Only',
      role: 'leader',
      contractor: 'PT Mora',
      contractorId: 'c1',
      area: 'Jakarta Selatan',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'HotDeskTest',
      deviceType: 'desktop'
    }
  );

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const reqJson = async (token: string, urlPath: string, body?: any) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body ?? {})
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  };

  try {
    // 1. Non-dispatch role forbidden
    const forbiddenRes = await reqJson('tok_hd_leader', '/api/work-orders/wo_sep_existing_agent/approve-report', {
      woAgentStatus: 'Done',
      remarks: 'Ditolak karena bukan dispatch'
    });
    assert.equal(forbiddenRes.status, 403);
    assert.equal(forbiddenRes.json.code, 'REQUIRE_DISPATCH_ROLE');

    // 2. Direct approval preserves existing Agent Note separately from Dispatch QC Remarks
    const res1 = await reqJson('tok_hd_dispatch', '/api/work-orders/wo_sep_existing_agent/approve-report', {
      woAgentStatus: 'Done',
      remarks: 'Instalasi sangat rapi, redaman prima.',
      remarksSource: 'HOT_DESK_DIRECT_INPUT'
    });
    assert.equal(res1.status, 200);
    assert.equal(res1.json.success, true);
    assert.equal(res1.json.ticket.statusWOAgent, 'Done');
    assert.equal(res1.json.ticket.ticketResult, 'Closed');
    assert.equal(res1.json.ticket.approvalNotes, 'Instalasi sangat rapi, redaman prima.');
    assert.equal(res1.json.ticket.remarksAgent, 'Catatan asli Agent CS sebelum lapangan');
    assert.equal(res1.json.ticket.approvedBy, 'Dispatch HotDesk');
    assert.equal(isEligibleForVerificationQueue(res1.json.ticket), false);

    // 3. Direct approval with Reschedule on empty remarksAgent does NOT copy Dispatch Remarks into remarksAgent
    const res2 = await reqJson('tok_hd_dispatch', '/api/work-orders/wo_sep_empty_agent/approve-report', {
      woAgentStatus: 'Reschedule',
      remarks: 'Pelanggan tidak ada di lokasi, dijadwalkan ulang besok.',
      remarksSource: 'HOT_DESK_DIRECT_INPUT'
    });
    assert.equal(res2.status, 200);
    assert.equal(res2.json.ticket.statusWOAgent, 'Reschedule');
    assert.equal(res2.json.ticket.dispatchApprovalStatus, 'Approved - Reschedule');
    assert.equal(res2.json.ticket.approvalNotes, 'Pelanggan tidak ada di lokasi, dijadwalkan ulang besok.');
    assert.equal(res2.json.ticket.remarksAgent ?? '', '');
    assert.equal(resolveHotDeskWoReportCategory(res2.json.ticket), 'Reschedule');

    // 4. Duplicate approval on already-approved WO returns 409 ALREADY_APPROVED
    const dupRes = await reqJson('tok_hd_dispatch', '/api/work-orders/wo_sep_existing_agent/approve-report', {
      woAgentStatus: 'Done',
      remarks: 'Duplikat approve harus ditolak'
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.json.code, 'ALREADY_APPROVED');

    // 5. Post-approval counts sync cleanly across all 4 badges (Done: 1, Reschedule: 1, Pending: 0, Cancel: 0)
    const updatedCounts = computeHotDeskReportStatusCounts([res1.json.ticket, res2.json.ticket]);
    assert.deepEqual(updatedCounts, {
      done: 1,
      pending: 0,
      reschedule: 1,
      cancel: 0,
      total: 2
    });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
  }
});

test('Hot Desk QC Verification UI & Context Contracts: direct approve without modal, single per-WO status badge, 4 quick remarks, draft preservation & remarks separation', () => {
  const deskSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/dashboard/DispatchVerificationDesk.tsx'),
    'utf8'
  );
  const appCtxSrc = fs.readFileSync(path.join(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');

  // 1. Individual Hot Desk approval uses handleDirectHotDeskApprove and never opens single-approve confirmation modal
  assert.ok(deskSrc.includes('const handleDirectHotDeskApprove = async ()'), 'Direct approve handler must exist');
  assert.ok(deskSrc.includes('ticketSnapshot: freshTicket'), 'Direct approve must pass fresh ticketSnapshot');
  assert.equal(
    deskSrc.includes("actionType: 'APPROVED'") &&
      deskSrc.includes("mode: 'single'") &&
      deskSrc.includes("mode: 'single',\n      actionType: 'APPROVED'"),
    false,
    'Individual Hot Desk approval must NOT open WoVerificationRemarksModal confirmation popup'
  );

  // 2. Confirmation modal stays active for Bulk Approve, Bulk Verify, and Revision
  assert.ok(deskSrc.includes("handleOpenBulkActionConfirm('APPROVED')"), 'Bulk Approve modal trigger must remain');
  assert.ok(deskSrc.includes("handleOpenBulkActionConfirm('VERIFIED')"), 'Bulk Verify modal trigger must remain');
  assert.ok(deskSrc.includes("actionType: 'REVISION_REQUESTED'"), 'Revision modal trigger must remain');

  // 3. No 4-badge recapitulation strips in Hot Desk QC Verifikasi; single per-WO StatusReportTeknisiBadge in modal
  assert.equal(deskSrc.includes('data-testid="hotdesk-hasil-report-header"'), false, '4-badge header recapitulation strip must be removed');
  assert.equal(deskSrc.includes('data-testid="hotdesk-hasil-report-footer-summary"'), false, '4-badge footer recapitulation strip must be removed');
  assert.equal(deskSrc.includes('RINGKASAN HASIL REPORT TEKNISI'), false, 'Recapitulation summary label must be removed');
  assert.equal(deskSrc.includes('hotDeskStatusBadgeItems'), false, '4-badge recapitulation array must be removed');
  const modalStart = deskSrc.indexOf('role="dialog"');
  const modalBody = modalStart > -1 ? deskSrc.slice(modalStart) : '';
  const modalBadgeOccurrences = modalBody.match(/<StatusReportTeknisiBadge/g) || [];
  assert.equal(modalBadgeOccurrences.length, 1, 'Hot Desk modal must render exactly 1 StatusReportTeknisiBadge for the active WO');

  // 4. Technician report badge mapping & strict separation from Dispatch approval/WO Agent decision
  const pendThenApprovedReschedule = makeBaseTicket('sep_badge_1', {
    approvalStatus: 'APPROVED',
    dispatchApprovalStatus: 'Approved - Reschedule',
    statusWOAgent: 'Reschedule',
    reportStatusLabel: 'Pending',
    progressReports: [{ id: 'pr_sep', reportStatus: 'Pending', timestamp: '2026-12-01T03:00:00.000Z' } as any],
    technicalReport: { submittedAt: '2026-12-01T03:00:00.000Z', mainCategory: 'Pending', workResult: 'Tiang Penuh' } as any
  });
  const badgeBeforeAndAfterApprove = resolveTechnicianReportStatus(pendThenApprovedReschedule);
  assert.equal(badgeBeforeAndAfterApprove.label, 'PENDING');
  assert.equal(badgeBeforeAndAfterApprove.tone, 'amber_neon');

  const doneTechReport = makeBaseTicket('sep_badge_2', {
    approvalStatus: 'BUTUH APPROVAL',
    reportStatusLabel: 'Done',
    progressReports: [{ id: 'pr_done', reportStatus: 'Done', timestamp: '2026-12-01T04:00:00.000Z' } as any]
  });
  assert.equal(resolveTechnicianReportStatus(doneTechReport).label, 'DONE');
  assert.equal(resolveTechnicianReportStatus(doneTechReport).tone, 'emerald_neon');

  const reschTechReport = makeBaseTicket('sep_badge_3', {
    approvalStatus: 'BUTUH APPROVAL',
    reportStatusLabel: 'Reschedule'
  });
  assert.equal(resolveTechnicianReportStatus(reschTechReport).label, 'RESCHEDULE');
  assert.equal(resolveTechnicianReportStatus(reschTechReport).tone, 'blue_neon');

  const cancelTechReport = makeBaseTicket('sep_badge_4', {
    approvalStatus: 'BUTUH APPROVAL',
    reportStatusLabel: 'Cancel'
  });
  assert.equal(resolveTechnicianReportStatus(cancelTechReport).label, 'CANCEL');
  assert.equal(resolveTechnicianReportStatus(cancelTechReport).tone, 'crimson_neon');
  assert.equal(resolveUnifiedStatusVisual(doneTechReport.approvalStatus, 'approval').tone, 'orange_neon');
  assert.equal(resolveUnifiedStatusVisual('WAITING APPROVAL', 'approval').tone, 'orange_neon');
  assert.equal(resolveUnifiedStatusVisual('REJECTED', 'approval').tone, 'pink_neon');

  // 5. Quick Remarks templates preserved and guarded
  assert.ok(deskSrc.includes('+ Instalasi Sangat Rapi'));
  assert.ok(deskSrc.includes('+ Redaman Kurang Bagus'));
  assert.ok(deskSrc.includes('+ Foto Rumah Buram'));
  assert.ok(deskSrc.includes('+ Labeling Belum Terbaca'));

  // 6. Draft & selectedWoAgentStatus preservation across same-ticket background refresh
  assert.ok(deskSrc.includes('prevSelectedTicketIdRef.current === selectedTicket.id'));

  // 7. AppContext supports ticketSnapshot and never mixes approval remarks into remarksAgent fallback
  const approveStart = appCtxSrc.indexOf('const approveProgressReport = async');
  const approveEnd = appCtxSrc.indexOf('const bulkApproveProgressReports = async');
  const approveFnBody = appCtxSrc.slice(approveStart, approveEnd);
  assert.ok(approveFnBody.includes('options?.ticketSnapshot || getTicketById(ticketId)'));
  assert.equal(
    approveFnBody.includes('remarksAgent: options?.remarksAgent || cleanRemarks'),
    false,
    'AppContext approveProgressReport must NOT copy Dispatch QC remarks into remarksAgent'
  );
});

test('ApprovalStatusSelect configuration, tokens, accessibility, and CTA button synchronization match mobile-first QC specification', () => {
  // 1. Single config object covers done, pending, reschedule, cancel with preserved internal values
  assert.deepEqual(Object.keys(APPROVAL_STATUS_CONFIG), ['done', 'pending', 'reschedule', 'cancel']);
  assert.equal(APPROVAL_STATUS_OPTIONS.length, 4);

  assert.equal(APPROVAL_STATUS_CONFIG.done.value, 'Done');
  assert.equal(APPROVAL_STATUS_CONFIG.done.label, 'Done');
  assert.equal(APPROVAL_STATUS_CONFIG.done.subLabel, 'WO Done · Ticket Closed');
  assert.equal(APPROVAL_STATUS_CONFIG.done.ctaText, 'Approve (Done) & Close Ticket');
  assert.equal(APPROVAL_STATUS_CONFIG.done.ctaButtonClass, 'btn-approval-done');

  assert.equal(APPROVAL_STATUS_CONFIG.pending.value, 'Pending');
  assert.equal(APPROVAL_STATUS_CONFIG.pending.label, 'Pending');
  assert.equal(APPROVAL_STATUS_CONFIG.pending.subLabel, 'WO Pending · Ticket Closed');
  assert.equal(APPROVAL_STATUS_CONFIG.pending.ctaText, 'Approve (Pending) & Close Ticket');
  assert.equal(APPROVAL_STATUS_CONFIG.pending.ctaButtonClass, 'btn-approval-pending');

  assert.equal(APPROVAL_STATUS_CONFIG.reschedule.value, 'Reschedule');
  assert.equal(APPROVAL_STATUS_CONFIG.reschedule.label, 'Reschedule');
  assert.equal(APPROVAL_STATUS_CONFIG.reschedule.subLabel, 'WO Reschedule · Ticket Closed');
  assert.equal(APPROVAL_STATUS_CONFIG.reschedule.ctaText, 'Approve (Reschedule) & Close Ticket');
  assert.equal(APPROVAL_STATUS_CONFIG.reschedule.ctaButtonClass, 'btn-approval-reschedule');

  assert.equal(APPROVAL_STATUS_CONFIG.cancel.value, 'Cancel');
  assert.equal(APPROVAL_STATUS_CONFIG.cancel.label, 'Cancel');
  assert.equal(APPROVAL_STATUS_CONFIG.cancel.subLabel, 'WO Cancel · Ticket Closed');
  assert.equal(APPROVAL_STATUS_CONFIG.cancel.ctaText, 'Approve (Cancel) & Close Ticket');
  assert.equal(APPROVAL_STATUS_CONFIG.cancel.ctaButtonClass, 'btn-approval-cancel');

  assert.equal(getApprovalStatusConfig('Approved - Pending').key, 'pending');
  assert.equal(getApprovalStatusConfig('Reschedule').key, 'reschedule');
  assert.equal(getApprovalStatusConfig('Cancel').key, 'cancel');
  assert.equal(getApprovalStatusConfig(undefined).key, 'done');

  // 2. ApprovalStatusSelect implements ARIA listbox, keyboard navigation, mobile bottom-sheet, and touch sizing
  const selectSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/common/ApprovalStatusSelect.tsx'),
    'utf8'
  );
  assert.match(selectSrc, /role="listbox"/);
  assert.match(selectSrc, /role="option"/);
  assert.match(selectSrc, /aria-selected=\{isSelected\}/);
  assert.match(selectSrc, /role="combobox"/);
  assert.match(selectSrc, /ArrowDown/);
  assert.match(selectSrc, /ArrowUp/);
  assert.match(selectSrc, /Escape/);
  assert.match(selectSrc, /min-h-\[54px\]/);
  assert.match(selectSrc, /text-\[15px\]/);
  assert.match(selectSrc, /text-\[12px\]/);
  assert.match(selectSrc, /border-2/);
  assert.doesNotMatch(selectSrc, /type="radio"/);

  // 3. CSS variables & dark-mode tokens + synced CTA classes exist in index.css
  const cssSrc = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
  for (const key of ['done', 'pending', 'reschedule', 'cancel']) {
    assert.ok(cssSrc.includes(`--mj-approval-${key}-bg:`), `Missing light CSS var for ${key}`);
    assert.ok(cssSrc.includes(`--mj-approval-${key}-text:`), `Missing text CSS var for ${key}`);
    assert.ok(cssSrc.includes(`.btn-approval-${key}`), `Missing CTA button class for ${key}`);
  }

  // 4. Hot Desk QC & inline QC & TicketDetailModal wire ApprovalStatusSelect and synced CTA buttons
  const deskSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/dashboard/DispatchVerificationDesk.tsx'),
    'utf8'
  );
  const ticketModalSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/tickets/TicketDetailModal.tsx'),
    'utf8'
  );
  const remarksModalSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/tickets/WoVerificationRemarksModal.tsx'),
    'utf8'
  );

  assert.ok(deskSrc.includes('<ApprovalStatusSelect'), 'DispatchVerificationDesk must render ApprovalStatusSelect');
  assert.ok(deskSrc.includes('selectedApprovalConfig.ctaButtonClass'));
  assert.ok(deskSrc.includes('selectedApprovalConfig.ctaText'));
  assert.ok(ticketModalSrc.includes('<ApprovalStatusSelect'), 'TicketDetailModal must render ApprovalStatusSelect');
  assert.ok(remarksModalSrc.includes('<ApprovalStatusSelect'), 'WoVerificationRemarksModal must render ApprovalStatusSelect');
});
