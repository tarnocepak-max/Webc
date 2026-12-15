import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Ticket } from '../src/types/index.ts';
import {
  isExcludedTicketCanonical,
  isTicketAssignedCanonical,
  isTicketClosedCanonical,
  isWoCompletedOrClosedCanonical
} from '../shared/woKpiEngine.ts';
import { validateReassignPreconditions } from '../src/services/assignmentClientHelpers.ts';
import { classifyWorkOrder } from '../src/services/woClassificationService.ts';
import {
  CHAR_INSTALLER_USERS,
  CHAR_LEADER_USER,
  CHAR_TODAY_WIB,
  WO_CHARACTERIZATION_TICKETS
} from './fixtures/woClassificationCharacterizationFixture.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * TEST-ONLY EXTRACTION OF SERVER RULE (`server/supabaseAdapter.ts:7822-7849`).
 * Backend file `server/supabaseAdapter.ts` is NOT modified in 4B-2b Tahap 1.
 *
 * Mirrors:
 * - `:7822-7832` (`WO_DELETED_OR_ARCHIVED`): `targetTicket.isDeleted || targetTicket.isArchived`
 * - `:7834-7849` (`WO_COMPLETED_OR_CLOSED`):
 *   `statusWOInstaller === 'Completed' || statusWOInstaller === 'Installed' ||`
 *   `statusWOAgent === 'Done' || statusWOAgent === 'Closed' || ticketResult === 'Closed'`
 */
export function isServerReassignCompletedOrClosedTestOnly(
  ticket: Pick<Ticket, 'statusWOInstaller' | 'statusWOAgent' | 'ticketResult'>
): boolean {
  return (
    ticket.statusWOInstaller === 'Completed' ||
    ticket.statusWOInstaller === 'Installed' ||
    ticket.statusWOAgent === 'Done' ||
    ticket.statusWOAgent === 'Closed' ||
    ticket.ticketResult === 'Closed'
  );
}

export function isServerReassignDeletedOrArchivedTestOnly(
  ticket: Pick<Ticket, 'isDeleted' | 'isArchived'>
): boolean {
  return Boolean(ticket.isDeleted || ticket.isArchived);
}

export function isServerReassignTicketEligibleTestOnly(ticket: Ticket): boolean {
  return (
    !isServerReassignDeletedOrArchivedTestOnly(ticket) &&
    !isServerReassignCompletedOrClosedTestOnly(ticket)
  );
}

// Legacy component predicates (verified unchanged against live source code below)
const legacyLeaderReassignEligible = (t: Ticket): boolean =>
  Boolean(t.installerName) &&
  !(
    t.statusWOInstaller === 'Completed' ||
    t.statusWOInstaller === 'Installed' ||
    t.statusWOAgent === 'Closed' ||
    t.statusWOAgent === 'Resolved'
  );

const legacyLeaderPortalEligible = (t: Ticket): boolean =>
  Boolean(t.installerName) &&
  t.statusWOInstaller !== 'Completed' &&
  t.statusWOInstaller !== 'Installed' &&
  t.statusWOAgent !== 'Closed';

const legacyOverdueCanReassign = (t: Ticket): boolean =>
  Boolean(t.installerName) && !isTicketClosedCanonical(t);

const currentValidateReassignEligible = (t: Ticket): boolean => {
  const switchToBudi = t.installerId === 'inst_andi_02' || t.installerName === 'Andi Wijaya';
  return validateReassignPreconditions({
    ticket: t,
    users: CHAR_INSTALLER_USERS,
    leader: CHAR_LEADER_USER,
    newInstallerName: switchToBudi ? 'Budi Santoso' : 'Andi Wijaya',
    newInstallerId: switchToBudi ? 'inst_budi_01' : 'inst_andi_02',
    reason: 'Teknisi berhalangan hadir'
  }).valid;
};

// Candidate Option (ii) helpers (test-only analysis of proposed 4B-2b refactor)
const optionIiACanReassignUi = (t: Ticket): boolean =>
  !isExcludedTicketCanonical(t) &&
  !isServerReassignCompletedOrClosedTestOnly(t) &&
  isTicketAssignedCanonical(t);

const optionIiBCanReassignUi = (t: Ticket): boolean =>
  !isExcludedTicketCanonical(t) &&
  !isServerReassignCompletedOrClosedTestOnly(t) &&
  !isTicketClosedCanonical(t) &&
  isTicketAssignedCanonical(t);

const optionIiAValidateReassign = (t: Ticket): boolean =>
  isServerReassignTicketEligibleTestOnly(t);

const optionIiBValidateReassign = (t: Ticket): boolean =>
  isServerReassignTicketEligibleTestOnly(t) && !isTicketClosedCanonical(t);

export interface TwoWayComparison {
  clientAllowServerReject: string[]; // (a) Client lolos, Server tolak (WAJIB 0 sesudah 4B-2b)
  serverAllowClientBlock: string[]; // (b) Server lolos, Client blokir ("lebih ketat dari server")
  clientAllowed: string[];
  serverAllowed: string[];
}

export function evaluateTwoWay(
  tickets: Ticket[],
  clientPred: (t: Ticket) => boolean,
  serverPred: (t: Ticket) => boolean = isServerReassignTicketEligibleTestOnly
): TwoWayComparison {
  const clientAllowServerReject: string[] = [];
  const serverAllowClientBlock: string[] = [];
  const clientAllowed: string[] = [];
  const serverAllowed: string[] = [];

  for (const t of tickets) {
    const c = clientPred(t);
    const s = serverPred(t);
    if (c) clientAllowed.push(t.woNumber);
    if (s) serverAllowed.push(t.woNumber);
    if (c && !s) clientAllowServerReject.push(t.woNumber);
    if (!c && s) serverAllowClientBlock.push(t.woNumber);
  }

  return {
    clientAllowServerReject,
    serverAllowClientBlock,
    clientAllowed,
    serverAllowed
  };
}

test('4B-2b Tahap 1 guard: backend & all 4 reassign components stay completely unmodified while test-only mirror matches server/supabaseAdapter.ts:7822-7849', () => {
  const adapterSrc = readSrc('server/supabaseAdapter.ts');
  assert.ok(
    adapterSrc.includes(
      'if (targetTicket.isDeleted || targetTicket.isArchived)'
    ),
    'server/supabaseAdapter.ts:7822 deleted/archived guard must match mirror'
  );
  assert.ok(
    adapterSrc.includes(
      "targetTicket.statusWOInstaller === 'Completed' ||\n    targetTicket.statusWOInstaller === 'Installed' ||\n    targetTicket.statusWOAgent === 'Done' ||\n    targetTicket.statusWOAgent === 'Closed' ||\n    targetTicket.ticketResult === 'Closed'"
    ),
    'server/supabaseAdapter.ts:7834-7840 WO_COMPLETED_OR_CLOSED rule must match mirror verbatim'
  );

  // Tahap 1 strict guard: components must remain untouched
  const lrSrc = readSrc('src/components/portals/LeaderReassignView.tsx');
  assert.ok(lrSrc.includes("t.statusWOAgent === 'Resolved'"));
  const lpSrc = readSrc('src/components/portals/LeaderPortal.tsx');
  assert.ok(
    lpSrc.includes(
      "ticket.statusWOInstaller === 'Completed' || ticket.statusWOInstaller === 'Installed' || ticket.statusWOAgent === 'Closed'"
    )
  );
  const ovSrc = readSrc('src/components/tickets/OverdueWorkOrdersView.tsx');
  assert.ok(ovSrc.includes('Boolean(ticket.installerName) &&\n                    !isTicketClosed(ticket)'));
  const helperSrc = readSrc('src/services/assignmentClientHelpers.ts');
  assert.ok(
    helperSrc.includes(
      "ticket.statusWOInstaller === 'Completed' ||\n    ticket.statusWOInstaller === 'Installed' ||\n    ticket.statusWOAgent === 'Done' ||\n    ticket.statusWOAgent === 'Closed' ||\n    ticket.ticketResult === 'Closed'"
    )
  );
});

test('4B-2b Tahap 1 server rule extraction: exact 22-fixture verdict of server/supabaseAdapter.ts:7822-7849', () => {
  const serverRes = WO_CHARACTERIZATION_TICKETS.filter(isServerReassignTicketEligibleTestOnly).map(
    t => t.woNumber
  );
  const serverRejected = WO_CHARACTERIZATION_TICKETS.filter(
    t => !isServerReassignTicketEligibleTestOnly(t)
  ).map(t => t.woNumber);

  // Server allows 14 fixtures (01..11, 16, 18, 20) and rejects 8 fixtures (12, 13, 14, 15, 17, 19, 21, 22)
  assert.deepEqual(serverRes, [
    'WO-CHAR-01',
    'WO-CHAR-02',
    'WO-CHAR-03',
    'WO-CHAR-04',
    'WO-CHAR-05',
    'WO-CHAR-06',
    'WO-CHAR-07',
    'WO-CHAR-08',
    'WO-CHAR-09',
    'WO-CHAR-10',
    'WO-CHAR-11',
    'WO-CHAR-16',
    'WO-CHAR-18',
    'WO-CHAR-20'
  ]);
  assert.deepEqual(serverRejected, [
    'WO-CHAR-12', // statusWOInstaller='Completed'
    'WO-CHAR-13', // statusWOInstaller='Installed'
    'WO-CHAR-14', // statusWOAgent='Done'
    'WO-CHAR-15', // ticketResult='Closed'
    'WO-CHAR-17', // ticketResult='Closed' (Approved Cancel)
    'WO-CHAR-19', // KI-05: statusWOInstaller='Completed' even though REJECTED
    'WO-CHAR-21', // statusWOInstaller='Completed'
    'WO-CHAR-22'  // isDeleted=true (+ Completed/Closed)
  ]);
});

test('4B-2b Tahap 1 conflict proof: raw !isWoCompletedOrClosedCanonical violates BOTH Option B (CHAR-18) and client<=server (CHAR-19)', () => {
  const naiveCanonical = (t: Ticket) =>
    !isExcludedTicketCanonical(t) &&
    isTicketAssignedCanonical(t) &&
    !isWoCompletedOrClosedCanonical(t);

  const cmp = evaluateTwoWay(WO_CHARACTERIZATION_TICKETS, naiveCanonical);

  // Violates mandatory invariant (a): WO-CHAR-19 passes client (REVISION guard) but server REJECTS 409!
  assert.deepEqual(cmp.clientAllowServerReject, ['WO-CHAR-19']);

  // Violates PO Option B: WO-CHAR-18 is blocked in client even though server allows it!
  assert.ok(cmp.serverAllowClientBlock.includes('WO-CHAR-18'));
  assert.equal(isWoCompletedOrClosedCanonical(WO_CHARACTERIZATION_TICKETS[17]), true);
});

test('4B-2b Tahap 1 two-way matrix on 22 fixtures: CURRENT (BEFORE) / Option (i) vs Option (ii-A) vs Option (ii-B)', () => {
  const all = WO_CHARACTERIZATION_TICKETS;

  // --- 1. LeaderReassignView (BEFORE === Option i on standalone rule) ---
  const lrBefore = evaluateTwoWay(all, legacyLeaderReassignEligible);
  assert.deepEqual(
    lrBefore.clientAllowServerReject,
    ['WO-CHAR-14', 'WO-CHAR-15', 'WO-CHAR-17'],
    'BEFORE / Option (i) LeaderReassignView leaks CHAR-14, 15, 17 to server 409'
  );
  assert.deepEqual(lrBefore.serverAllowClientBlock, [
    'WO-CHAR-01',
    'WO-CHAR-02',
    'WO-CHAR-03',
    'WO-CHAR-04',
    'WO-CHAR-05'
  ]);

  // --- 2. LeaderPortal (BEFORE === Option i on standalone rule) ---
  const lpBefore = evaluateTwoWay(all, legacyLeaderPortalEligible);
  assert.deepEqual(
    lpBefore.clientAllowServerReject,
    ['WO-CHAR-14', 'WO-CHAR-15', 'WO-CHAR-17'],
    'BEFORE / Option (i) LeaderPortal leaks CHAR-14, 15, 17 to server 409'
  );
  assert.deepEqual(lpBefore.serverAllowClientBlock, [
    'WO-CHAR-01',
    'WO-CHAR-02',
    'WO-CHAR-03',
    'WO-CHAR-04',
    'WO-CHAR-05'
  ]);

  // --- 3. OverdueWorkOrdersView canReassign (BEFORE === Option i on standalone predicate across 22 fixtures) ---
  const ovBefore = evaluateTwoWay(all, legacyOverdueCanReassign);
  assert.deepEqual(
    ovBefore.clientAllowServerReject,
    ['WO-CHAR-12', 'WO-CHAR-13', 'WO-CHAR-14', 'WO-CHAR-19', 'WO-CHAR-21'],
    'BEFORE / Option (i) Overdue canReassign predicate leaks CHAR-12, 13, 14, 19, 21 to server 409'
  );
  assert.deepEqual(ovBefore.serverAllowClientBlock, [
    'WO-CHAR-01',
    'WO-CHAR-02',
    'WO-CHAR-03',
    'WO-CHAR-04',
    'WO-CHAR-05',
    'WO-CHAR-16'
  ]);

  // Runtime overdueTickets filter proof: CHAR-19 with past appointmentDate enters Overdue and STILL leaks 409 under BEFORE!
  const char19Past: Ticket = {
    ...all.find(t => t.woNumber === 'WO-CHAR-19')!,
    appointmentDate: '2026-12-12'
  };
  assert.equal(classifyWorkOrder(char19Past, CHAR_TODAY_WIB).isOverdue, true);
  assert.equal(legacyOverdueCanReassign(char19Past), true);
  assert.equal(isServerReassignTicketEligibleTestOnly(char19Past), false);

  // --- 4. validateReassignPreconditions (BEFORE) ---
  const valBefore = evaluateTwoWay(all, currentValidateReassignEligible);
  assert.deepEqual(valBefore.clientAllowServerReject, []);
  assert.deepEqual(valBefore.serverAllowClientBlock, []);

  // --- Candidate Option (ii-A): mirror server + isTicketAssignedCanonical on UI views ---
  const uiIiA = evaluateTwoWay(all, optionIiACanReassignUi);
  assert.deepEqual(uiIiA.clientAllowServerReject, [], 'Option (ii-A) UI MUST have 0 client-allow/server-reject');
  assert.deepEqual(uiIiA.serverAllowClientBlock, [
    'WO-CHAR-01', // unassigned (no installer)
    'WO-CHAR-02', // unassigned ('Belum Assign')
    'WO-CHAR-03'  // orphan 'Assigned' without installerName/installerId
  ]);
  const valIiA = evaluateTwoWay(all, optionIiAValidateReassign);
  assert.deepEqual(valIiA.clientAllowServerReject, []);
  assert.deepEqual(valIiA.serverAllowClientBlock, []);

  // --- Candidate Option (ii-B): mirror server + !isTicketClosedCanonical + isTicketAssignedCanonical on UI views ---
  const uiIiB = evaluateTwoWay(all, optionIiBCanReassignUi);
  assert.deepEqual(uiIiB.clientAllowServerReject, [], 'Option (ii-B) UI MUST have 0 client-allow/server-reject');
  assert.deepEqual(uiIiB.serverAllowClientBlock, [
    'WO-CHAR-01', // unassigned (no installer)
    'WO-CHAR-02', // unassigned ('Belum Assign')
    'WO-CHAR-03', // orphan 'Assigned' without installerName/installerId
    'WO-CHAR-16'  // APPROVED by Dispatch (isTicketClosedCanonical=true; server rule omits approvalStatus)
  ]);
  const valIiB = evaluateTwoWay(all, optionIiBValidateReassign);
  assert.deepEqual(valIiB.clientAllowServerReject, [], 'Option (ii-B) validator MUST have 0 client-allow/server-reject');
  assert.deepEqual(valIiB.serverAllowClientBlock, ['WO-CHAR-16']);
});

test('4B-2b Tahap 1 fate of WO-CHAR-12..19 across components & options', () => {
  const char12to19 = WO_CHARACTERIZATION_TICKETS.filter(t => {
    const n = Number(t.woNumber.replace('WO-CHAR-', ''));
    return n >= 12 && n <= 19;
  });
  assert.equal(char12to19.length, 8);

  const mapVerdicts = (pred: (t: Ticket) => boolean) =>
    Object.fromEntries(char12to19.map(t => [t.woNumber, pred(t)]));

  // Server baseline
  assert.deepEqual(mapVerdicts(isServerReassignTicketEligibleTestOnly), {
    'WO-CHAR-12': false,
    'WO-CHAR-13': false,
    'WO-CHAR-14': false,
    'WO-CHAR-15': false,
    'WO-CHAR-16': true,
    'WO-CHAR-17': false,
    'WO-CHAR-18': true,
    'WO-CHAR-19': false
  });

  // BEFORE / Option (i)
  assert.deepEqual(mapVerdicts(legacyLeaderReassignEligible), {
    'WO-CHAR-12': false,
    'WO-CHAR-13': false,
    'WO-CHAR-14': true,
    'WO-CHAR-15': true,
    'WO-CHAR-16': true,
    'WO-CHAR-17': true,
    'WO-CHAR-18': true,
    'WO-CHAR-19': false
  });
  assert.deepEqual(mapVerdicts(legacyLeaderPortalEligible), {
    'WO-CHAR-12': false,
    'WO-CHAR-13': false,
    'WO-CHAR-14': true,
    'WO-CHAR-15': true,
    'WO-CHAR-16': true,
    'WO-CHAR-17': true,
    'WO-CHAR-18': true,
    'WO-CHAR-19': false
  });
  assert.deepEqual(mapVerdicts(legacyOverdueCanReassign), {
    'WO-CHAR-12': true,
    'WO-CHAR-13': true,
    'WO-CHAR-14': true,
    'WO-CHAR-15': false,
    'WO-CHAR-16': false,
    'WO-CHAR-17': false,
    'WO-CHAR-18': true,
    'WO-CHAR-19': true
  });
  assert.deepEqual(mapVerdicts(currentValidateReassignEligible), {
    'WO-CHAR-12': false,
    'WO-CHAR-13': false,
    'WO-CHAR-14': false,
    'WO-CHAR-15': false,
    'WO-CHAR-16': true,
    'WO-CHAR-17': false,
    'WO-CHAR-18': true,
    'WO-CHAR-19': false
  });

  // Option (ii-A): consistent across all 4 components on CHAR-12..19
  assert.deepEqual(mapVerdicts(optionIiACanReassignUi), {
    'WO-CHAR-12': false,
    'WO-CHAR-13': false,
    'WO-CHAR-14': false,
    'WO-CHAR-15': false,
    'WO-CHAR-16': true,
    'WO-CHAR-17': false,
    'WO-CHAR-18': true,
    'WO-CHAR-19': false
  });
  assert.deepEqual(mapVerdicts(optionIiAValidateReassign), mapVerdicts(optionIiACanReassignUi));

  // Option (ii-B): locks CHAR-16 (APPROVED) as well, consistent across all 4 components
  assert.deepEqual(mapVerdicts(optionIiBCanReassignUi), {
    'WO-CHAR-12': false,
    'WO-CHAR-13': false,
    'WO-CHAR-14': false,
    'WO-CHAR-15': false,
    'WO-CHAR-16': false,
    'WO-CHAR-17': false,
    'WO-CHAR-18': true,
    'WO-CHAR-19': false
  });
  assert.deepEqual(mapVerdicts(optionIiBValidateReassign), mapVerdicts(optionIiBCanReassignUi));
});
