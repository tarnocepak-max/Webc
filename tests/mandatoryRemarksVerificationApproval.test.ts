import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MANDATORY_REMARKS_PLACEHOLDER,
  extractMandatoryRemarksFromBody,
  validateMandatoryRemarks
} from '../src/utils/verificationRemarksHelpers.ts';
import { extractProgressReportHistoryClient } from '../src/services/woLifecycleService.ts';
import {
  buildTimelineEntriesFromTicket,
  mapHistoryItemsToTimelineEntries
} from '../src/utils/historyReportTimelineHelpers.ts';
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

interface MockDbOpts {
  workOrders: any[];
  users: any[];
  failProgressHistoryForWoIds?: string[];
}

function createVerificationMockSupabase(opts: MockDbOpts) {
  const workOrders = opts.workOrders.map(w => ({ ...w, payload: { ...(w.payload || {}) } }));
  const users = opts.users.map(u => ({ ...u, payload: { ...(u.payload || {}) } }));
  const progressHistoryRows: any[] = [];
  const auditLogs: any[] = [];
  const failHistorySet = new Set(opts.failProgressHistoryForWoIds || []);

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
              ilike: () => builder,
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
            const first = rows[0];
            if (first && failHistorySet.has(first.ticket_id)) {
              return {
                data: null,
                error: { code: '23514', message: 'Simulated wo_progress_report_history insert failure' }
              };
            }
            const inserted = rows.map(r => ({
              ...r,
              created_at: r.created_at || r.approval_decision_at || r.report_submitted_at || new Date().toISOString()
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
                const sorted = [...matched].sort(
                  (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
                );
                return Promise.resolve({ data: sorted, error: null }).then(resolve, reject);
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

  return {
    client,
    getWorkOrders: () => workOrders,
    getProgressHistoryRows: () => progressHistoryRows,
    getAuditLogs: () => auditLogs
  };
}

const DISPATCH_USER: User = {
  id: 'usr_dispatch_mr',
  name: 'Rays Dispatch',
  username: 'rays',
  role: 'dispatch',
  active: true
};

const SUPERADMIN_USER: User = {
  id: 'usr_super_mr',
  name: 'Manager Ops',
  username: 'manager01',
  role: 'super_admin',
  active: true
};

const LEADER_USER: User = {
  id: 'usr_leader_mr',
  name: 'Leader Area',
  username: 'leader01',
  role: 'leader',
  contractorId: 'ctr_1',
  contractor: 'PT MoraMitra',
  area: 'Jakarta Selatan',
  active: true
};

const INSTALLER_USER: User = {
  id: 'usr_installer_mr',
  name: 'Budi Installer',
  username: 'budi_inst',
  role: 'installer',
  contractorId: 'ctr_1',
  contractor: 'PT MoraMitra',
  area: 'Jakarta Selatan',
  active: true
};

function makeWorkOrderRow(id: string, woNum: string, todayWib: string, overrides: Record<string, any> = {}) {
  const reportObj = {
    id: `tr_${id}`,
    ticketId: id,
    workResult: 'Instalasi Sukses',
    technicalDescription: 'ONT terpasang rapi, redaman -18.2 dBm',
    correctiveAction: 'Aktivasi ONT & speedtest OK',
    opticalPowerDbm: '-18.2 dBm',
    submittedBy: 'Budi Installer',
    submittedAt: `${todayWib}T05:00:00.000Z`,
    verifiedByDispatch: false
  };
  const progressReportEntry = {
    id: `rep_${id}_v1`,
    ticketId: id,
    timestamp: `${todayWib}T05:05:00.000Z`,
    submittedBy: 'Budi Installer',
    submittedById: INSTALLER_USER.id,
    installerName: 'Budi Installer',
    reportStatus: 'COMPLETE',
    reasonReport: 'Instalasi Selesai',
    remarksReport: 'ONT aktif normal',
    approvalStatus: 'BUTUH APPROVAL',
    versionNumber: 1
  };
  return {
    id,
    wo_number: woNum,
    contractor_id: 'ctr_1',
    contractor_name: 'PT MoraMitra',
    contactor_name: 'PT MoraMitra',
    area: 'Jakarta Selatan',
    customer_name: `Pelanggan ${woNum}`,
    customer_phone: '081234567890',
    appointment_date: todayWib,
    slot_time: '09:00 - 11:00',
    status_wo_agent: 'In Progress',
    status_wo_installer: 'Completed',
    installer_id: INSTALLER_USER.id,
    installer_name: INSTALLER_USER.name,
    approval_status: 'BUTUH APPROVAL',
    is_deleted: false,
    is_archived: false,
    updated_at: `${todayWib}T05:05:00.000Z`,
    technical_report: reportObj,
    progress_reports: [progressReportEntry],
    payload: {
      woNumber: woNum,
      idCustomer: '7654321',
      customerName: `Pelanggan ${woNum}`,
      approvalStatus: 'BUTUH APPROVAL',
      statusWOAgent: 'In Progress',
      statusWOInstaller: 'Completed',
      reportStatusLabel: 'COMPLETE',
      reasonReportLabel: 'Instalasi Selesai',
      technicalReport: reportObj,
      progressReports: [progressReportEntry],
      verificationHistory: [],
      approvalHistory: []
    },
    ...overrides
  };
}

// ---------------------------------------------------------------------------
// Unit tests for verificationRemarksHelpers & UI Source Contracts
// ---------------------------------------------------------------------------
test('Mandatory Remarks helper rejects null, undefined, non-string, empty string, and whitespace-only strings', () => {
  assert.equal(validateMandatoryRemarks(null).valid, false);
  assert.equal(validateMandatoryRemarks(undefined).valid, false);
  assert.equal(validateMandatoryRemarks(123).valid, false);
  assert.equal(validateMandatoryRemarks('').valid, false);
  assert.equal(validateMandatoryRemarks('   \n\t   ').valid, false);

  const ok = validateMandatoryRemarks('  Data WO dan evidence sudah sesuai  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.trimmed, 'Data WO dan evidence sudah sesuai');

  assert.equal(extractMandatoryRemarksFromBody({}).valid, false);
  assert.equal(extractMandatoryRemarksFromBody({ remarks: '   ' }).valid, false);
  assert.equal(extractMandatoryRemarksFromBody({ notes: 'OK sesuai SOP' }).valid, true);
  assert.equal(extractMandatoryRemarksFromBody({ reason: 'Foto ulang barcode' }).valid, true);
});

test('All Verification & Approval UI action points enforce WoVerificationRemarksModal and exact dialog copy', () => {
  const modalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/tickets/WoVerificationRemarksModal.tsx'),
    'utf8'
  );
  assert.match(modalSrc, /Konfirmasi Verifikasi WO/);
  assert.match(modalSrc, /Konfirmasi Approval WO/);
  assert.match(modalSrc, /Konfirmasi Permintaan Revisi WO/);
  assert.match(modalSrc, /Remarks/);
  assert.match(modalSrc, /Batal/);
  assert.match(modalSrc, /Konfirmasi Verifikasi/);
  assert.match(modalSrc, /Konfirmasi Approval/);
  assert.match(modalSrc, /validateMandatoryRemarks/);
  assert.equal(
    MANDATORY_REMARKS_PLACEHOLDER,
    'Masukkan alasan atau keterangan verifikasi/approval WO...'
  );

  for (const relPath of [
    'src/components/tickets/TechnicalReportForm.tsx',
    'src/components/tickets/TicketDetailModal.tsx',
    'src/components/contact/ContactTicketDetailDrawer.tsx',
    'src/components/dashboard/DispatchVerificationDesk.tsx'
  ]) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.match(src, /WoVerificationRemarksModal/, `${relPath} must use WoVerificationRemarksModal`);
  }

  // Ensure ContactTicketDetailDrawer no longer labels Dispatch approval notes as optional
  const drawerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/contact/ContactTicketDetailDrawer.tsx'),
    'utf8'
  );
  assert.doesNotMatch(drawerSrc, /opsional/i);
});

// ---------------------------------------------------------------------------
// Integration tests for all 12 Mandatory Remarks Backend + History Scenarios
// ---------------------------------------------------------------------------
test('All 12 Mandatory Remarks Verification, Approval, Revision, Bulk, RBAC, Rollback & History Report Scenarios', async () => {
  const todayWib = getJakartaDateStringServer();
  const mock = createVerificationMockSupabase({
    workOrders: [
      makeWorkOrderRow('wo_verify_ok', 'WO-MR-001', todayWib),
      makeWorkOrderRow('wo_approve_ok', 'WO-MR-002', todayWib),
      makeWorkOrderRow('wo_reject_test', 'WO-MR-003', todayWib),
      makeWorkOrderRow('wo_bulk_v1', 'WO-MR-BV1', todayWib),
      makeWorkOrderRow('wo_bulk_v2', 'WO-MR-BV2', todayWib),
      makeWorkOrderRow('wo_bulk_a1', 'WO-MR-BA1', todayWib),
      makeWorkOrderRow('wo_bulk_a2', 'WO-MR-BA2', todayWib),
      makeWorkOrderRow('wo_rollback_1', 'WO-MR-RB1', todayWib)
    ],
    users: [
      { ...DISPATCH_USER, is_deleted: false, session_version: 1 },
      { ...SUPERADMIN_USER, is_deleted: false, session_version: 1 },
      { ...LEADER_USER, contractor_id: 'ctr_1', is_deleted: false, session_version: 1 },
      { ...INSTALLER_USER, contractor_id: 'ctr_1', is_deleted: false, session_version: 1 }
    ],
    failProgressHistoryForWoIds: ['wo_rollback_1']
  });

  setSupabaseBackendClientForTesting(mock.client);
  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  const pushSession = (token: string, u: User) => {
    SERVER_SESSIONS.push({
      sessionId: `sess_${token}`,
      token,
      userId: u.id,
      username: u.username,
      name: u.name,
      role: u.role,
      contractor: u.contractor || '',
      contractorId: u.contractorId || '',
      area: u.area || '',
      sessionVersion: 1,
      loginAt: nowIso,
      lastActivityAt: nowIso,
      expiresAt: futureIso,
      status: 'active',
      ipAddress: '127.0.0.1',
      userAgent: 'MandatoryRemarksTest',
      deviceType: 'desktop'
    });
  };
  pushSession('tok_dispatch', DISPATCH_USER);
  pushSession('tok_super', SUPERADMIN_USER);
  pushSession('tok_leader', LEADER_USER);
  pushSession('tok_installer', INSTALLER_USER);

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const reqJson = async (method: string, route: string, token: string, body?: any) => {
      const res = await fetch(`${baseUrl}${route}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      return { status: res.status, json: await res.json() };
    };

    // Scenario 2 & 3: Verify WO without remarks / empty / null / whitespace-only -> REJECTED 400
    for (const badBody of [{}, { remarks: '' }, { remarks: null }, { remarks: '   \n\t  ' }]) {
      const badVerify = await reqJson('POST', '/api/work-orders/wo_verify_ok/verify-report', 'tok_dispatch', badBody);
      assert.equal(badVerify.status, 400);
      assert.equal(badVerify.json.code, 'MANDATORY_REMARKS_REQUIRED');
    }
    assert.equal(
      mock.getWorkOrders().find(w => w.id === 'wo_verify_ok')?.technical_report?.verifiedByDispatch,
      false
    );

    // Scenario 1: Verify WO with valid Remarks -> SUCCEEDS + saves history entry with actor from req.user
    const okVerify = await reqJson('POST', '/api/work-orders/wo_verify_ok/verify-report', 'tok_dispatch', {
      remarks: '  Data WO dan evidence sudah sesuai  ',
      // Forged actor fields in body MUST be ignored in favor of req.user
      actorUsername: 'hacker_spoof',
      actorRole: 'super_admin'
    });
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.json.success, true);
    assert.equal(okVerify.json.ticket.technicalReport.verifiedByDispatch, true);
    assert.equal(okVerify.json.ticket.technicalReport.verificationNotes, 'Data WO dan evidence sudah sesuai');
    assert.equal(okVerify.json.ticket.verificationHistory.length, 1);
    assert.equal(okVerify.json.ticket.verificationHistory[0].actionType, 'VERIFIED');
    assert.equal(okVerify.json.ticket.verificationHistory[0].previousStatus, 'BELUM VERIFIKASI');
    assert.equal(okVerify.json.ticket.verificationHistory[0].newStatus, 'TERVERIFIKASI');
    assert.equal(okVerify.json.ticket.verificationHistory[0].actorUserId, DISPATCH_USER.id);
    assert.equal(okVerify.json.ticket.verificationHistory[0].actorUsername, 'rays');
    assert.equal(okVerify.json.ticket.verificationHistory[0].actorRole, 'dispatch');

    const verifyHistRow = mock.getProgressHistoryRows().find(r => r.ticket_id === 'wo_verify_ok');
    assert.ok(verifyHistRow, 'wo_progress_report_history row must exist for VERIFIED');
    assert.equal(verifyHistRow.approval_status, 'VERIFIED');
    assert.equal(verifyHistRow.payload.actionType, 'VERIFIED');
    assert.equal(verifyHistRow.payload.remarks, 'Data WO dan evidence sudah sesuai');
    assert.equal(verifyHistRow.payload.actorUsername, 'rays');
    assert.equal(verifyHistRow.payload.actorRole, 'dispatch');

    // Scenario 5: Approve WO without Remarks -> REJECTED 400 & status stays BUTUH APPROVAL
    for (const badBody of [{}, { notes: '' }, { notes: '   \t\n ' }, { remarks: null }]) {
      const badApprove = await reqJson('POST', '/api/work-orders/wo_approve_ok/approve-report', 'tok_super', {
        woAgentStatus: 'Done',
        ...badBody
      });
      assert.equal(badApprove.status, 400);
      assert.equal(badApprove.json.code, 'MANDATORY_REMARKS_REQUIRED');
    }
    assert.equal(mock.getWorkOrders().find(w => w.id === 'wo_approve_ok')?.approval_status, 'BUTUH APPROVAL');

    // Scenario 4: Approve WO with valid Remarks -> SUCCEEDS + saves history entry
    const okApprove = await reqJson('POST', '/api/work-orders/wo_approve_ok/approve-report', 'tok_super', {
      woAgentStatus: 'Done',
      remarks: 'Pekerjaan telah memenuhi standar operasional'
    });
    assert.equal(okApprove.status, 200);
    assert.equal(okApprove.json.success, true);
    assert.equal(okApprove.json.ticket.approvalStatus, 'APPROVED');
    assert.equal(okApprove.json.ticket.approvalNotes, 'Pekerjaan telah memenuhi standar operasional');
    assert.equal(okApprove.json.ticket.approvalHistory[0].actionType, 'APPROVED');
    assert.equal(okApprove.json.ticket.approvalHistory[0].previousStatus, 'BUTUH APPROVAL');
    assert.equal(okApprove.json.ticket.approvalHistory[0].newStatus, 'APPROVED');
    assert.equal(okApprove.json.ticket.approvalHistory[0].actorUsername, 'manager01');
    assert.equal(okApprove.json.ticket.approvalHistory[0].actorRole, 'super_admin');

    const approveHistRow = mock.getProgressHistoryRows().find(r => r.ticket_id === 'wo_approve_ok');
    assert.ok(approveHistRow, 'wo_progress_report_history row must exist for APPROVED');
    assert.equal(approveHistRow.approval_status, 'APPROVED');
    assert.equal(approveHistRow.approval_notes, 'Pekerjaan telah memenuhi standar operasional');
    assert.equal(approveHistRow.payload.actionType, 'APPROVED');
    assert.equal(approveHistRow.payload.actorUsername, 'manager01');

    // Scenario 6: Direct API bypass attempts (request-revision empty, bulk empty, PUT/PATCH tickets bypass) -> REJECTED
    const badRevision = await reqJson('POST', '/api/work-orders/wo_reject_test/request-revision', 'tok_dispatch', {
      reason: '   '
    });
    assert.equal(badRevision.status, 400);
    assert.equal(badRevision.json.code, 'MANDATORY_REMARKS_REQUIRED');

    const bypassApprovePatch = await reqJson('PATCH', '/api/tickets/wo_reject_test', 'tok_dispatch', {
      approvalStatus: 'APPROVED'
    });
    assert.equal(bypassApprovePatch.status, 400);
    assert.equal(bypassApprovePatch.json.code, 'USE_DISPATCH_APPROVAL_WORKFLOW');

    const bypassVerifyPut = await reqJson('PUT', '/api/tickets/wo_reject_test', 'tok_dispatch', {
      technicalReport: { verifiedByDispatch: true }
    });
    assert.equal(bypassVerifyPut.status, 400);
    assert.equal(bypassVerifyPut.json.code, 'USE_DISPATCH_VERIFY_WORKFLOW');

    // Valid revision with mandatory remarks
    const okRevision = await reqJson('POST', '/api/work-orders/wo_reject_test/request-revision', 'tok_dispatch', {
      remarks: 'Foto OPM belum terbaca jelas, mohon foto ulang.'
    });
    assert.equal(okRevision.status, 200);
    assert.equal(okRevision.json.ticket.approvalStatus, 'REJECTED');
    assert.equal(okRevision.json.ticket.rejectionReason, 'Foto OPM belum terbaca jelas, mohon foto ulang.');

    // Scenario 7: Unauthorized roles (leader & installer) rejected with 403
    for (const unauthTok of ['tok_leader', 'tok_installer']) {
      const r1 = await reqJson('POST', '/api/work-orders/wo_bulk_v1/verify-report', unauthTok, {
        remarks: 'Percobaan bypass role'
      });
      assert.equal(r1.status, 403);
      assert.equal(r1.json.code, 'REQUIRE_DISPATCH_ROLE');

      const r2 = await reqJson('POST', '/api/work-orders/wo_bulk_a1/approve-report', unauthTok, {
        remarks: 'Percobaan bypass role',
        woAgentStatus: 'Done'
      });
      assert.equal(r2.status, 403);
      assert.equal(r2.json.code, 'REQUIRE_DISPATCH_ROLE');

      const r3 = await reqJson('POST', '/api/work-orders/bulk-verify-report', unauthTok, {
        ticketIds: ['wo_bulk_v1'],
        remarks: 'Percobaan bypass role'
      });
      assert.equal(r3.status, 403);

      const r4 = await reqJson('POST', '/api/work-orders/bulk-approve-report', unauthTok, {
        ticketIds: ['wo_bulk_a1'],
        remarks: 'Percobaan bypass role'
      });
      assert.equal(r4.status, 403);
    }

    // Scenario 9: Bulk Verification with empty remarks rejected; valid remarks generates per-WO history entries
    const badBulkVerify = await reqJson('POST', '/api/work-orders/bulk-verify-report', 'tok_dispatch', {
      ticketIds: ['wo_bulk_v1', 'wo_bulk_v2'],
      remarks: '   '
    });
    assert.equal(badBulkVerify.status, 400);
    assert.equal(badBulkVerify.json.code, 'MANDATORY_REMARKS_REQUIRED');

    const okBulkVerify = await reqJson('POST', '/api/work-orders/bulk-verify-report', 'tok_dispatch', {
      ticketIds: ['wo_bulk_v1', 'wo_bulk_v2'],
      remarks: 'Bulk verifikasi evidence dan redaman optik OK'
    });
    assert.equal(okBulkVerify.status, 200);
    assert.equal(okBulkVerify.json.succeededCount, 2);
    for (const id of ['wo_bulk_v1', 'wo_bulk_v2']) {
      const hRow = mock.getProgressHistoryRows().find(r => r.ticket_id === id && r.payload?.actionType === 'VERIFIED');
      assert.ok(hRow, `Expected VERIFIED history row for ${id}`);
      assert.equal(hRow.payload.remarks, 'Bulk verifikasi evidence dan redaman optik OK');
      assert.equal(hRow.payload.actorUsername, 'rays');
    }

    // Scenario 8: Bulk Approval with empty remarks rejected; valid remarks generates per-WO history entries
    const badBulkApprove = await reqJson('POST', '/api/work-orders/bulk-approve-report', 'tok_super', {
      ticketIds: ['wo_bulk_a1', 'wo_bulk_a2'],
      woAgentStatus: 'Done',
      remarks: ''
    });
    assert.equal(badBulkApprove.status, 400);
    assert.equal(badBulkApprove.json.code, 'MANDATORY_REMARKS_REQUIRED');

    const okBulkApprove = await reqJson('POST', '/api/work-orders/bulk-approve-report', 'tok_super', {
      ticketIds: ['wo_bulk_a1', 'wo_bulk_a2'],
      woAgentStatus: 'Done',
      remarks: 'Bulk approval batch siang sesuai SOP'
    });
    assert.equal(okBulkApprove.status, 200);
    assert.equal(okBulkApprove.json.succeededCount, 2);
    for (const id of ['wo_bulk_a1', 'wo_bulk_a2']) {
      const hRow = mock.getProgressHistoryRows().find(r => r.ticket_id === id && r.payload?.actionType === 'APPROVED');
      assert.ok(hRow, `Expected APPROVED history row for ${id}`);
      assert.equal(hRow.approval_notes, 'Bulk approval batch siang sesuai SOP');
      assert.equal(hRow.payload.actorUsername, 'manager01');
    }

    // Scenario 10: Simulated wo_progress_report_history insert failure triggers compensating rollback
    const rollbackVerify = await reqJson('POST', '/api/work-orders/wo_rollback_1/verify-report', 'tok_dispatch', {
      remarks: 'Harus rollback jika history gagal'
    });
    assert.equal(rollbackVerify.status, 500);
    assert.equal(rollbackVerify.json.code, 'HISTORY_PERSISTENCE_FAILED');
    const woRbAfterVerify = mock.getWorkOrders().find(w => w.id === 'wo_rollback_1');
    assert.equal(woRbAfterVerify?.technical_report?.verifiedByDispatch, false);
    assert.equal(woRbAfterVerify?.payload?.verificationHistory?.length, 0);

    const rollbackApprove = await reqJson('POST', '/api/work-orders/wo_rollback_1/approve-report', 'tok_super', {
      woAgentStatus: 'Done',
      remarks: 'Harus rollback jika history gagal'
    });
    assert.equal(rollbackApprove.status, 500);
    assert.equal(rollbackApprove.json.code, 'HISTORY_PERSISTENCE_FAILED');
    const woRbAfterApprove = mock.getWorkOrders().find(w => w.id === 'wo_rollback_1');
    assert.equal(woRbAfterApprove?.payload?.approvalStatus, 'BUTUH APPROVAL');
    assert.equal(woRbAfterApprove?.status_wo_agent, 'In Progress');

    // Scenario 11: Refresh persistence (GET /api/tickets & GET /api/work-orders/progress-history)
    const ticketsRes = await reqJson('GET', '/api/tickets', 'tok_dispatch');
    assert.equal(ticketsRes.status, 200);
    const refreshedTickets: any[] = Array.isArray(ticketsRes.json?.tickets)
      ? ticketsRes.json.tickets
      : Array.isArray(ticketsRes.json?.data)
      ? ticketsRes.json.data
      : [];
    const refreshedVerifiedTicket = refreshedTickets.find(t => t.id === 'wo_verify_ok');
    assert.equal(refreshedVerifiedTicket?.technicalReport?.verificationNotes, 'Data WO dan evidence sudah sesuai');
    assert.equal(refreshedVerifiedTicket?.verificationHistory?.[0]?.remarks, 'Data WO dan evidence sudah sesuai');
    const refreshedApprovedTicket = refreshedTickets.find(t => t.id === 'wo_approve_ok');
    assert.equal(refreshedApprovedTicket?.approvalNotes, 'Pekerjaan telah memenuhi standar operasional');

    const histRes = await reqJson('GET', '/api/work-orders/progress-history', 'tok_dispatch');
    assert.equal(histRes.status, 200);
    assert.equal(histRes.json.success, true);
    const items: any[] = histRes.json.data;
    assert.ok(Array.isArray(items) && items.length >= 3);
    const verifiedEntry = items.find(i => i.ticketId === 'wo_verify_ok' && i.actionType === 'VERIFIED');
    const approvedEntry = items.find(i => i.ticketId === 'wo_approve_ok' && i.actionType === 'APPROVED');
    const revisionEntry = items.find(i => i.ticketId === 'wo_reject_test' && i.actionType === 'REVISION_REQUESTED');

    assert.ok(verifiedEntry, 'Refreshed history must contain VERIFIED entry');
    assert.equal(verifiedEntry.verificationNotes, 'Data WO dan evidence sudah sesuai');
    assert.equal(verifiedEntry.actorUsername, 'rays');
    assert.equal(verifiedEntry.previousStatus, 'BELUM VERIFIKASI');
    assert.equal(verifiedEntry.newStatus, 'TERVERIFIKASI');

    assert.ok(approvedEntry, 'Refreshed history must contain APPROVED entry');
    assert.equal(approvedEntry.approvalNotes, 'Pekerjaan telah memenuhi standar operasional');
    assert.equal(approvedEntry.actorUsername, 'manager01');
    assert.equal(approvedEntry.previousStatus, 'BUTUH APPROVAL');
    assert.equal(approvedEntry.newStatus, 'APPROVED');

    assert.ok(revisionEntry, 'Refreshed history must contain REVISION_REQUESTED entry');
    assert.equal(revisionEntry.revisionReason, 'Foto OPM belum terbaca jelas, mohon foto ulang.');
    assert.equal(revisionEntry.actorUsername, 'rays');

    // Scenario 12: Timeline & History Report helper renders VERIFIED, APPROVED, REVISION, and legacy fallback cleanly
    const timelineEntries = mapHistoryItemsToTimelineEntries([verifiedEntry, approvedEntry, revisionEntry]);
    const tlVerified = timelineEntries.find(e => e.actionType === 'VERIFIED');
    const tlApproved = timelineEntries.find(e => e.actionType === 'APPROVED');
    const tlRevision = timelineEntries.find(e => e.actionType === 'REVISION_REQUESTED');
    assert.equal(tlVerified?.remarksDispatchType, 'verified');
    assert.equal(tlVerified?.remarksDispatch, 'Data WO dan evidence sudah sesuai');
    assert.equal(tlApproved?.remarksDispatchType, 'approval');
    assert.equal(tlApproved?.remarksDispatch, 'Pekerjaan telah memenuhi standar operasional');
    assert.equal(tlRevision?.remarksDispatchType, 'revision');
    assert.equal(tlRevision?.remarksDispatch, 'Foto OPM belum terbaca jelas, mohon foto ulang.');

    const legacyEmptyRemarksTicket: Ticket = {
      id: 'wo_legacy_empty',
      woNumber: 'WO-LEGACY-001',
      idCustomer: '1112223',
      customerName: 'Legacy Customer',
      customerPhone: '08120000000',
      area: 'Jakarta Barat',
      slotTime: '09:00 - 11:00',
      ticketCategory: 'PSB',
      contactorName: 'PT Mora',
      statusWOAgent: 'Done',
      statusWOInstaller: 'Completed',
      statusWhatsApp: 'confirmed',
      approvalStatus: 'APPROVED',
      approvedBy: 'Old Dispatch',
      approvedAt: '2026-10-01T08:00:00.000Z',
      createdAt: '2026-10-01T06:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
      approvalHistory: [
        {
          id: 'ah_legacy_1',
          timestamp: '2026-10-01T08:00:00.000Z',
          approvedBy: 'Old Dispatch',
          approvalStatus: 'APPROVED',
          dispatchApprovalStatus: 'APPROVED - DONE',
          woAgentStatus: 'Done',
          ticketResult: 'Closed'
        }
      ]
    } as Ticket;
    const legacyClientHist = extractProgressReportHistoryClient([legacyEmptyRemarksTicket]);
    const legacyTl = buildTimelineEntriesFromTicket(legacyEmptyRemarksTicket, legacyClientHist);
    assert.equal(legacyTl.length, 1);
    assert.equal(legacyTl[0].hasRemarksDispatch, false);
    assert.equal(legacyTl[0].actionType, 'APPROVED');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
  }
});

test('Smart Approval Conditions A-D, Status Report Teknisi Badge Mapping, Concurrency & UI Contracts', async () => {
  const { resolvePersistedWoRemarks, hasExplicitRemarksInBody } = await import(
    '../src/utils/verificationRemarksHelpers.ts'
  );
  const { resolveTechnicianReportStatus } = await import('../src/services/woLifecycleService.ts');

  const today = getJakartaDateStringServer();

  // 1. STATUS REPORT TEKNISI mapping strictly from actual Supabase/WO technician report fields (never approvalStatus / statusWOAgent)
  assert.equal(resolveTechnicianReportStatus(null).key, 'NOT_SUBMITTED');
  assert.equal(
    resolveTechnicianReportStatus({
      id: 't_none',
      woNumber: 'WO-0',
      approvalStatus: 'BELUM SUBMIT',
      statusWOInstaller: 'Assigned'
    } as any).key,
    'NOT_SUBMITTED'
  );
  assert.equal(
    resolveTechnicianReportStatus({
      id: 't_approved_no_report',
      woNumber: 'WO-0B',
      approvalStatus: 'APPROVED',
      statusWOAgent: 'Done',
      dispatchApprovalStatus: 'Approved - Done'
    } as any).key,
    'NOT_SUBMITTED',
    'Approval or WO Agent status alone must never fabricate a technician report badge'
  );
  assert.equal(
    resolveTechnicianReportStatus({
      id: 't_sub',
      woNumber: 'WO-1',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'COMPLETE',
      progressReports: [{ id: 'pr1', reportStatus: 'COMPLETE', timestamp: '2026-11-23T08:00:00Z' }]
    } as any).label,
    'DONE'
  );
  assert.equal(
    resolveTechnicianReportStatus({
      id: 't_pend',
      woNumber: 'WO-2',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'PENDING',
      kendalaReports: [{ id: 'k1', reasonLabel: 'Tiang Penuh', description: 'ODP penuh' }]
    } as any).label,
    'PENDING'
  );
  assert.equal(
    resolveTechnicianReportStatus({
      id: 't_resch',
      woNumber: 'WO-3',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'RESCHEDULE'
    } as any).label,
    'RESCHEDULE'
  );
  assert.equal(
    resolveTechnicianReportStatus({
      id: 't_cancel',
      woNumber: 'WO-4',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusLabel: 'CANCEL'
    } as any).label,
    'CANCEL'
  );
  assert.equal(
    resolveTechnicianReportStatus({
      id: 't_rev',
      woNumber: 'WO-5',
      approvalStatus: 'REVISION',
      statusWOAgent: 'Pending',
      reportStatusLabel: 'COMPLETE'
    } as any).label,
    'DONE',
    'Dispatch REVISION or statusWOAgent must never overwrite technician report status'
  );

  // 2. Cross-WO isolation & empty/unsaved draft rejection in resolvePersistedWoRemarks
  assert.equal(hasExplicitRemarksInBody({}), false);
  assert.equal(hasExplicitRemarksInBody({ remarks: '' }), true);
  assert.equal(
    resolvePersistedWoRemarks(
      {
        id: 'wo_B',
        woNumber: 'WO-B',
        verificationNotes: 'Milik WO B'
      },
      'wo_A'
    ).found,
    false,
    'Must reject remarks if ticket.id does not match expectedTicketId'
  );
  assert.equal(
    resolvePersistedWoRemarks({
      id: 'wo_blank',
      woNumber: 'WO-BLANK',
      verificationNotes: '   ',
      approvalNotes: '-',
      remarksAgent: 'Draft agent note only'
    }).found,
    false,
    'Whitespace, dash, and remarksAgent-only fields must never count as persisted QC remarks'
  );

  // 3. Backend Smart Approval integration scenarios (Conditions A, B, C, D & Concurrent double-click)
  const users = [
    {
      ...DISPATCH_USER,
      id: 'u_dispatch_sa',
      username: 'rays_sa',
      name: 'Rays Smart',
      is_deleted: false,
      session_version: 1
    }
  ];

  const workOrders = [
    makeWorkOrderRow('wo_cond_a', 'WO-COND-A', today, {
      technical_report: {
        submittedAt: `${today}T05:00:00.000Z`,
        workResult: 'COMPLETE',
        verifiedByDispatch: true,
        verificationNotes: 'Dispatch verification valid dan lengkap'
      },
      payload: {
        id: 'wo_cond_a',
        woNumber: 'WO-COND-A',
        idCustomer: '7100001',
        customerName: 'Pelanggan Kondisi A',
        area: 'Jakarta Selatan',
        appointmentDate: today,
        contactorName: 'PT Mora',
        approvalStatus: 'BUTUH APPROVAL',
        reportStatusLabel: 'COMPLETE',
        verificationNotes: 'Dispatch verification valid dan lengkap',
        verificationHistory: [
          {
            id: 'vh_cond_a_1',
            actionType: 'VERIFIED',
            remarks: 'Dispatch verification valid dan lengkap',
            ticketId: 'wo_cond_a',
            woNumber: 'WO-COND-A'
          }
        ],
        technicalReport: {
          submittedAt: `${today}T05:00:00.000Z`,
          workResult: 'COMPLETE',
          verifiedByDispatch: true,
          verificationNotes: 'Dispatch verification valid dan lengkap'
        },
        progressReports: [{ id: 'pr_a', reportStatus: 'COMPLETE', timestamp: `${today}T05:05:00.000Z` }]
      }
    }),
    makeWorkOrderRow('wo_cond_b', 'WO-COND-B', today, {
      payload: {
        id: 'wo_cond_b',
        woNumber: 'WO-COND-B',
        idCustomer: '7100002',
        customerName: 'Pelanggan Kondisi B',
        area: 'Jakarta Pusat',
        appointmentDate: today,
        contactorName: 'PT Mora',
        approvalStatus: 'BUTUH APPROVAL',
        reportStatusLabel: 'COMPLETE',
        approvalNotes: 'Approval remarks sebelumnya valid',
        approvalHistory: [
          {
            id: 'ah_prev_b',
            approvalStatus: 'APPROVED',
            approvalNotes: 'Approval remarks sebelumnya valid',
            timestamp: `${today}T04:00:00.000Z`
          }
        ],
        technicalReport: { submittedAt: `${today}T05:00:00.000Z`, workResult: 'COMPLETE' },
        progressReports: [{ id: 'pr_b', reportStatus: 'COMPLETE', timestamp: `${today}T05:05:00.000Z` }]
      }
    }),
    makeWorkOrderRow('wo_cond_c', 'WO-COND-C', today, {
      payload: {
        id: 'wo_cond_c',
        woNumber: 'WO-COND-C',
        idCustomer: '7100003',
        customerName: 'Pelanggan Kondisi C',
        area: 'Jakarta Timur',
        appointmentDate: today,
        contactorName: 'PT Mora',
        approvalStatus: 'BUTUH APPROVAL',
        reportStatusLabel: 'COMPLETE',
        technicalReport: { submittedAt: `${today}T05:00:00.000Z`, workResult: 'COMPLETE' },
        progressReports: [{ id: 'pr_c', reportStatus: 'COMPLETE', timestamp: `${today}T05:05:00.000Z` }]
      }
    }),
    makeWorkOrderRow('wo_cond_d', 'WO-COND-D', today, {
      status_wo_agent: 'Done',
      payload: {
        id: 'wo_cond_d',
        woNumber: 'WO-COND-D',
        idCustomer: '7100004',
        customerName: 'Pelanggan Kondisi D',
        area: 'Jakarta Barat',
        appointmentDate: today,
        contactorName: 'PT Mora',
        approvalStatus: 'APPROVED',
        dispatchApprovalStatus: 'Approved - Done',
        ticketResult: 'Closed',
        approvalNotes: 'Sudah diapprove sebelumnya',
        approvalHistory: [
          { id: 'ah_d_1', approvalStatus: 'APPROVED', approvalNotes: 'Sudah diapprove sebelumnya' }
        ],
        technicalReport: { submittedAt: `${today}T05:00:00.000Z`, workResult: 'COMPLETE' },
        progressReports: [{ id: 'pr_d', reportStatus: 'COMPLETE', timestamp: `${today}T05:05:00.000Z` }]
      }
    }),
    makeWorkOrderRow('wo_concurrent', 'WO-CONCURRENT', today, {
      technical_report: {
        submittedAt: `${today}T05:00:00.000Z`,
        workResult: 'COMPLETE',
        verificationNotes: 'Persisted notes for concurrency test'
      },
      payload: {
        id: 'wo_concurrent',
        woNumber: 'WO-CONCURRENT',
        idCustomer: '7100005',
        customerName: 'Pelanggan Concurrent',
        area: 'Jakarta Utara',
        appointmentDate: today,
        contactorName: 'PT Mora',
        approvalStatus: 'BUTUH APPROVAL',
        verificationNotes: 'Persisted notes for concurrency test',
        technicalReport: {
          submittedAt: `${today}T05:00:00.000Z`,
          workResult: 'COMPLETE',
          verificationNotes: 'Persisted notes for concurrency test'
        },
        progressReports: [{ id: 'pr_cc', reportStatus: 'COMPLETE', timestamp: `${today}T05:05:00.000Z` }]
      }
    })
  ];

  const mock = createVerificationMockSupabase({ workOrders, users });
  // Inject a slight delay on work_orders update to test server approveInFlightTicketIds lock
  const origFrom = mock.client.from.bind(mock.client);
  const delayedClient: any = {
    ...mock.client,
    from: (table: string) => {
      const base = origFrom(table);
      if (table === 'work_orders') {
        const origUpdate = base.update.bind(base);
        return {
          ...base,
          update: (updates: Record<string, any>) => {
            const chain = origUpdate(updates);
            return {
              eq: (col: string, val: any) => {
                const sub = chain.eq(col, val);
                return {
                  select: () => ({
                    single: async () => {
                      await new Promise(r => setTimeout(r, 40));
                      return sub.select().single();
                    }
                  })
                };
              }
            };
          }
        };
      }
      return base;
    }
  };

  setSupabaseBackendClientForTesting(delayedClient);

  const savedSessions = [...SERVER_SESSIONS];
  SERVER_SESSIONS.length = 0;
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  SERVER_SESSIONS.push({
    sessionId: 'sess_tok_dispatch_sa',
    token: 'tok_dispatch_sa',
    userId: 'u_dispatch_sa',
    username: 'rays_sa',
    name: 'Rays Smart',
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
    userAgent: 'SmartApprovalTest',
    deviceType: 'desktop'
  });

  const app = await createExpressApp({ skipVite: true, apiOnly: true });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const reqJson = async (method: string, urlPath: string, body?: any) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        Authorization: 'Bearer tok_dispatch_sa',
        'Content-Type': 'application/json'
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  };

  try {
    // Condition A: Omitting body remarks auto-resolves persisted Dispatch Verification Remarks
    const resA = await reqJson('POST', '/api/work-orders/wo_cond_a/approve-report', { woAgentStatus: 'Done' });
    assert.equal(resA.status, 200);
    assert.equal(resA.json.success, true);
    assert.equal(resA.json.ticket.approvalNotes, 'Dispatch verification valid dan lengkap');
    assert.equal(resA.json.ticket.approvalHistory[0].remarksSource, 'dispatch_verification_remarks');
    assert.equal(resA.json.ticket.approvalHistory[0].reusedExistingRemarks, true);
    assert.equal(resA.json.ticket.approvalHistory[0].referencedHistoryId, 'vh_cond_a_1');

    // Condition B: Omitting body remarks auto-resolves persisted Approval Remarks & preserves prior history
    const resB = await reqJson('POST', '/api/work-orders/wo_cond_b/approve-report', { woAgentStatus: 'Done' });
    assert.equal(resB.status, 200);
    assert.equal(resB.json.ticket.approvalNotes, 'Approval remarks sebelumnya valid');
    assert.equal(resB.json.ticket.approvalHistory[0].remarksSource, 'existing_approval_remarks');
    assert.equal(resB.json.ticket.approvalHistory[0].referencedHistoryId, 'ah_prev_b');
    assert.equal(resB.json.ticket.approvalHistory.length, 2, 'Must preserve old approval history without erasing it');

    // Condition C: No persisted remarks -> omitted body returns 400 MANDATORY_REMARKS_REQUIRED; valid body succeeds
    const resCEmpty = await reqJson('POST', '/api/work-orders/wo_cond_c/approve-report', { woAgentStatus: 'Done' });
    assert.equal(resCEmpty.status, 400);
    assert.equal(resCEmpty.json.code, 'MANDATORY_REMARKS_REQUIRED');

    const resCOk = await reqJson('POST', '/api/work-orders/wo_cond_c/approve-report', {
      woAgentStatus: 'Done',
      remarks: 'Diinput lewat modal wajib'
    });
    assert.equal(resCOk.status, 200);
    assert.equal(resCOk.json.ticket.approvalHistory[0].remarksSource, 'MANUAL_MODAL_INPUT');
    assert.equal(resCOk.json.ticket.approvalHistory[0].reusedExistingRemarks, false);

    // Condition D: Already approved -> blocked with 409 ALREADY_APPROVED & zero duplicate history entries
    const beforeDCount = mock.getProgressHistoryRows().filter(r => r.ticket_id === 'wo_cond_d').length;
    const resD = await reqJson('POST', '/api/work-orders/wo_cond_d/approve-report', {});
    assert.equal(resD.status, 409);
    assert.equal(resD.json.code, 'ALREADY_APPROVED');
    assert.equal(mock.getProgressHistoryRows().filter(r => r.ticket_id === 'wo_cond_d').length, beforeDCount);

    // Concurrent double-click prevention on server
    const [cc1, cc2] = await Promise.all([
      reqJson('POST', '/api/work-orders/wo_concurrent/approve-report', {}),
      reqJson('POST', '/api/work-orders/wo_concurrent/approve-report', {})
    ]);
    const statuses = [cc1.status, cc2.status].sort();
    assert.deepEqual(statuses, [200, 409], 'One concurrent request succeeds and the duplicate is rejected with 409');
    const ccHistRows = mock.getProgressHistoryRows().filter(r => r.ticket_id === 'wo_concurrent');
    assert.equal(ccHistRows.length, 1, 'Concurrent double-click must produce exactly 1 history entry');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    SERVER_SESSIONS.length = 0;
    SERVER_SESSIONS.push(...savedSessions);
    resetSupabaseBackendClientForTesting();
  }

  // 4. Static UI, Non-Optimistic State, Dark Mode & Mobile Layout Audit
  const deskSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/dashboard/DispatchVerificationDesk.tsx'), 'utf8');
  const appCtxSrc = fs.readFileSync(path.join(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');

  assert.ok(deskSrc.includes('StatusReportTeknisiBadge'), 'DispatchVerificationDesk must render StatusReportTeknisiBadge');
  assert.ok(deskSrc.includes('resolvePersistedWoRemarks'), 'DispatchVerificationDesk must use resolvePersistedWoRemarks');
  assert.ok(deskSrc.includes('refreshTicketById'), 'DispatchVerificationDesk must fetch latest WO state before approve');
  assert.ok(deskSrc.includes('approveInFlightRef'), 'DispatchVerificationDesk must have synchronous double-click guard');
  assert.ok(deskSrc.includes('Check-out'), 'DispatchVerificationDesk must display check-out timestamp when available');
  assert.ok(deskSrc.includes('min-h-[44px]'), 'Mobile footer buttons must maintain >=44px touch targets');
  assert.ok(deskSrc.includes('dark:bg-[#1e1238]'), 'Night Mode classes must remain intact');
  assert.equal(deskSrc.includes('Waiting Verification'), false, 'Forbidden label Waiting Verification must remain absent');

  const approveStart = appCtxSrc.indexOf('const approveProgressReport = async');
  const approveEnd = appCtxSrc.indexOf('const bulkApproveProgressReports = async');
  const approveFnBody = appCtxSrc.slice(approveStart, approveEnd);
  const apiCallPos = approveFnBody.indexOf('await supabaseDb.approveWorkOrderReport');
  const stateUpdatePos = approveFnBody.indexOf('setTickets(prev => prev.map');
  assert.ok(apiCallPos > 0 && stateUpdatePos > apiCallPos, 'AppContext must only update ticket state AFTER backend confirm');
});

