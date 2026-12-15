import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Ticket } from '../src/types/index.ts';
import {
  isExcludedTicketCanonical,
  isTicketAssignedCanonical,
  isTicketCheckedInCanonical,
  isTicketClosedCanonical,
  isWoCompletedOrClosedCanonical
} from '../shared/woKpiEngine.ts';
import {
  isTicketUnassignedForInitialAssign,
  validateReassignPreconditions
} from '../src/services/assignmentClientHelpers.ts';
import {
  isTicketAssignedToTechnician,
  isEligibleForVerificationQueue
} from '../src/services/ticketMyRepublicHelpers.ts';
import {
  buildTechnicianCapacitySummaries,
  DEFAULT_LEADER_QUOTA_CONFIG
} from '../src/services/leaderQuotaService.ts';
import { classifyWorkOrder, isWoCompletedOrClosed } from '../src/services/woClassificationService.ts';
import {
  CHAR_INSTALLER_USERS,
  CHAR_LEADER_USER,
  CHAR_TODAY_WIB,
  WO_CHARACTERIZATION_FIXTURE_ROWS,
  WO_CHARACTERIZATION_TICKETS
} from './fixtures/woClassificationCharacterizationFixture.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

export interface CharacterizationDiffEntry {
  key: string;
  component: string;
  oldRuleSummary: string;
  canonicalRuleSummary: string;
  poolSize: number;
  oldWos: string[];
  canonicalWos: string[];
  onlyInOld: string[];
  onlyInCanonical: string[];
  diffCount: number;
}

function comparePredicate(
  key: string,
  component: string,
  oldRuleSummary: string,
  canonicalRuleSummary: string,
  pool: Ticket[],
  oldPred: (t: Ticket) => boolean,
  canonicalPred: (t: Ticket) => boolean
): CharacterizationDiffEntry {
  const oldWos = pool.filter(oldPred).map(t => t.woNumber);
  const canonicalWos = pool.filter(canonicalPred).map(t => t.woNumber);
  const oldSet = new Set(oldWos);
  const canSet = new Set(canonicalWos);
  const onlyInOld = oldWos.filter(wo => !canSet.has(wo));
  const onlyInCanonical = canonicalWos.filter(wo => !oldSet.has(wo));
  return {
    key,
    component,
    oldRuleSummary,
    canonicalRuleSummary,
    poolSize: pool.length,
    oldWos,
    canonicalWos,
    onlyInOld,
    onlyInCanonical,
    diffCount: onlyInOld.length + onlyInCanonical.length
  };
}

// Mirrors of component-inline predicates (verified against live source code by test #1 below)
const oldLeaderReassignCompleted = (t: Ticket): boolean =>
  t.statusWOInstaller === 'Completed' ||
  t.statusWOInstaller === 'Installed' ||
  t.statusWOAgent === 'Closed' ||
  t.statusWOAgent === 'Resolved';

const oldLeaderReassignAssigned = (t: Ticket): boolean =>
  Boolean(t.installerName && t.installerName.trim());

const oldLeaderReassignEligible = (t: Ticket): boolean =>
  oldLeaderReassignAssigned(t) && !oldLeaderReassignCompleted(t);

const oldLeaderReassignInProgress = (t: Ticket): boolean =>
  oldLeaderReassignAssigned(t) &&
  (t.statusWOInstaller === 'On Site' ||
    t.statusWOInstaller === 'En Route' ||
    t.statusWOAgent === 'In Progress');

const oldLeaderReassignWaiting = (t: Ticket): boolean =>
  oldLeaderReassignAssigned(t) &&
  !oldLeaderReassignCompleted(t) &&
  t.statusWOInstaller !== 'On Site' &&
  t.statusWOInstaller !== 'En Route';

const oldReportCompleted = (t: Ticket): boolean =>
  t.statusWOInstaller === 'Completed' ||
  t.statusWOAgent === 'Done' ||
  t.statusWOAgent === 'Closed' ||
  t.statusWOAgent === 'Resolved';

const oldLeaderPortalFinalized = (t: Ticket): boolean =>
  Boolean(t.isDeleted || t.isArchived) ||
  t.statusWOInstaller === 'Completed' ||
  t.statusWOInstaller === 'Installed' ||
  t.statusWOAgent === 'Closed';

const oldLeaderPortalEligibleReassign = (t: Ticket): boolean =>
  Boolean(t.installerName) &&
  t.statusWOInstaller !== 'Completed' &&
  t.statusWOInstaller !== 'Installed' &&
  t.statusWOAgent !== 'Closed';

const oldContractorRecapCancel = (t: Ticket): boolean =>
  t.statusWOInstaller === 'Failed / Cancelled' ||
  t.statusWOAgent === 'Cancelled' ||
  (t as any).statusWOInstaller === 'Cancel' ||
  (t as any).statusWOAgent === 'Cancel' ||
  t.statusWhatsApp === 'cancelled';

const oldContractorRecapComplete = (t: Ticket): boolean =>
  !oldContractorRecapCancel(t) &&
  t.statusWOAgent !== 'Pending' &&
  t.statusWOAgent !== 'Reschedule' &&
  (t.statusWOAgent === 'Done' ||
    t.statusWOAgent === 'Resolved' ||
    t.statusWOAgent === 'Closed' ||
    t.statusWOInstaller === 'Completed' ||
    t.statusWOInstaller === 'Installed');

export function computeAllCharacterizationDiffs(): CharacterizationDiffEntry[] {
  const allTickets = WO_CHARACTERIZATION_TICKETS;
  const activePool = allTickets.filter(t => !isExcludedTicketCanonical(t));
  const todayActivePool = activePool.filter(t => t.appointmentDate === CHAR_TODAY_WIB);

  return [
    comparePredicate(
      'leader_reassign_eligible',
      'LeaderReassignView.tsx (eligibleCount / Siap Reassign)',
      'Boolean(t.installerName?.trim()) && !(Completed|Installed|Closed|Resolved)',
      '!isExcluded && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)',
      todayActivePool,
      oldLeaderReassignEligible,
      t => !isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'leader_reassign_completed',
      'LeaderReassignView.tsx (isTicketCompletedOrClosed)',
      'Completed | Installed | Closed | Resolved',
      'isWoCompletedOrClosedCanonical(t)',
      todayActivePool,
      oldLeaderReassignCompleted,
      isWoCompletedOrClosedCanonical
    ),
    comparePredicate(
      'leader_reassign_in_progress',
      'LeaderReassignView.tsx (statusFilter=in_progress)',
      'installerName && (On Site | En Route | agent In Progress)',
      '!isExcluded && isTicketAssignedCanonical(t) && isTicketCheckedInCanonical(t) && !isWoCompletedOrClosedCanonical(t)',
      todayActivePool,
      oldLeaderReassignInProgress,
      t => !isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t) && isTicketCheckedInCanonical(t) && !isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'leader_reassign_waiting',
      'LeaderReassignView.tsx (statusFilter=waiting)',
      'installerName && !oldCompleted && !(On Site | En Route)',
      '!isExcluded && isTicketAssignedCanonical(t) && !isTicketCheckedInCanonical(t) && !isWoCompletedOrClosedCanonical(t)',
      todayActivePool,
      oldLeaderReassignWaiting,
      t => !isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t) && !isTicketCheckedInCanonical(t) && !isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'report_completed',
      'ReportDataWOView.tsx (preset completed)',
      'Completed | Done | Closed | Resolved',
      'isWoCompletedOrClosedCanonical(t)',
      activePool,
      oldReportCompleted,
      isWoCompletedOrClosedCanonical
    ),
    comparePredicate(
      'report_wo_installer',
      'ReportDataWOView.tsx (preset wo_installer)',
      'Boolean(t.installerName)',
      'isTicketAssignedCanonical(t)',
      activePool,
      t => Boolean(t.installerName),
      isTicketAssignedCanonical
    ),
    comparePredicate(
      'assign_initial_eligible',
      'assignmentClientHelpers.ts (isTicketUnassignedForInitialAssign)',
      '!deleted && !(Completed|Installed|Done|Closed|result=Closed) && !name && !id && (!status || Unassigned)',
      '!isExcluded && !isWoCompletedOrClosedCanonical(t) && !isTicketAssignedCanonical(t)',
      allTickets,
      t => isTicketUnassignedForInitialAssign(t).unassigned,
      t => !isExcludedTicketCanonical(t) && !isWoCompletedOrClosedCanonical(t) && !isTicketAssignedCanonical(t)
    ),
    comparePredicate(
      'assign_reassign_allowed',
      'assignmentClientHelpers.ts (validateReassignPreconditions)',
      '!(Completed | Installed | Done | Closed | ticketResult=Closed)',
      '!isExcluded && !isWoCompletedOrClosedCanonical(t)',
      allTickets,
      t => {
        const switchToBudi =
          t.installerId === 'inst_andi_02' || t.installerName === 'Andi Wijaya';
        return validateReassignPreconditions({
          ticket: t,
          users: CHAR_INSTALLER_USERS,
          leader: CHAR_LEADER_USER,
          newInstallerName: switchToBudi ? 'Budi Santoso' : 'Andi Wijaya',
          newInstallerId: switchToBudi ? 'inst_budi_01' : 'inst_andi_02',
          reason: 'Teknisi berhalangan hadir'
        }).valid;
      },
      t => !isExcludedTicketCanonical(t) && !isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'leader_portal_finalized',
      'LeaderPortal.tsx (isFinalized)',
      'isDeleted || isArchived || Completed | Installed | agent Closed',
      'isExcludedTicketCanonical(t) || isWoCompletedOrClosedCanonical(t)',
      allTickets,
      oldLeaderPortalFinalized,
      t => isExcludedTicketCanonical(t) || isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'leader_portal_reassign_eligible',
      'LeaderPortal.tsx (activeAssignedEligibleForReassign)',
      'Boolean(installerName) && !(Completed | Installed | agent Closed)',
      '!isExcluded && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)',
      todayActivePool,
      oldLeaderPortalEligibleReassign,
      t => !isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'leader_portal_active_wo',
      'LeaderPortal.tsx (installerActiveTicketsMap)',
      'Boolean(installerName) && statusWOInstaller !== Completed && !== Failed / Cancelled',
      '!isExcluded && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)',
      todayActivePool,
      t =>
        Boolean(t.installerName) &&
        t.statusWOInstaller !== 'Completed' &&
        t.statusWOInstaller !== 'Failed / Cancelled',
      t => !isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'overdue_can_reassign',
      'OverdueWorkOrdersView.tsx (canReassign)',
      'Boolean(installerName) && !isTicketClosedCanonical(t)',
      'isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)',
      activePool,
      t => Boolean(t.installerName) && !isTicketClosedCanonical(t),
      t => isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)
    ),
    comparePredicate(
      'wo_assigned_tab_pool',
      'ticketMyRepublicHelpers.ts / WoAssignedTabView (isTicketAssignedToTechnician)',
      '!deleted && !(Unassigned|Belum Assign) && cleanMeaningfulField(id|name)',
      '!isExcluded && isTicketAssignedCanonical(t)',
      allTickets,
      isTicketAssignedToTechnician,
      t => !isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t)
    ),
    comparePredicate(
      'contractor_recap_complete',
      'ContractorAreaRecapView.tsx (isComplete)',
      '!isCancel && !Pending && !Reschedule && (Done|Resolved|Closed|Completed|Installed)',
      'isWoCompletedOrClosedCanonical(t)',
      activePool,
      oldContractorRecapComplete,
      isWoCompletedOrClosedCanonical
    ),
    comparePredicate(
      'contractor_recap_assign',
      'ContractorAreaRecapView.tsx (isAssign)',
      'Boolean(t.installerName?.trim())',
      'isTicketAssignedCanonical(t)',
      activePool,
      t => Boolean(t.installerName && t.installerName.trim()),
      isTicketAssignedCanonical
    ),
    comparePredicate(
      'importer_export_assigned',
      'TextToTableImporter.tsx (exportStatus=ASSIGNED)',
      '!t.isArchived && Boolean(t.installerName)',
      '!isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t)',
      allTickets,
      t => !t.isArchived && Boolean(t.installerName),
      t => !isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t)
    )
  ];
}

test('4B-2a guard: migrated display/report components use canonical predicates while 4B-2b & KI-04 predicates stay untouched', () => {
  // Deferred to 4B-2b (still legacy until 4B-2b client<=server refactor)
  const leaderReassignSrc = readSrc('src/components/portals/LeaderReassignView.tsx');
  assert.ok(leaderReassignSrc.includes('function isTicketCompletedOrClosed(t: Ticket): boolean'));
  assert.ok(leaderReassignSrc.includes("t.statusWOInstaller === 'Completed' ||\n    t.statusWOInstaller === 'Installed' ||\n    t.statusWOAgent === 'Closed' ||\n    t.statusWOAgent === 'Resolved'"));
  assert.ok(leaderReassignSrc.includes("t.statusWOInstaller !== 'On Site' &&\n          t.statusWOInstaller !== 'En Route' &&\n          t.statusWOAgent !== 'In Progress'"));

  const leaderPortalSrc = readSrc('src/components/portals/LeaderPortal.tsx');
  assert.ok(leaderPortalSrc.includes("t.statusWOInstaller === 'Completed' ||\n          t.statusWOInstaller === 'Installed' ||\n          t.statusWOAgent === 'Closed'"));
  assert.ok(leaderPortalSrc.includes("Boolean(t.installerName) &&\n        t.statusWOInstaller !== 'Completed' &&\n        t.statusWOInstaller !== 'Installed' &&\n        t.statusWOAgent !== 'Closed'"));
  assert.ok(leaderPortalSrc.includes("if (t.installerName && t.statusWOInstaller !== 'Completed' && t.statusWOInstaller !== 'Failed / Cancelled')"));

  const overdueSrc = readSrc('src/components/tickets/OverdueWorkOrdersView.tsx');
  assert.ok(overdueSrc.includes('Boolean(ticket.installerName) &&\n                    !isTicketClosed(ticket)'));

  // Migrated in 4B-2a: ReportDataWOView.tsx (preset completed -> closed, wo_installer -> isTicketAssignedCanonical, Resolved mismatch removed)
  const reportSrc = readSrc('src/components/reports/ReportDataWOView.tsx');
  assert.ok(reportSrc.includes("export function isReportDataWoCompletedTicket(ticket: Ticket): boolean"));
  assert.ok(reportSrc.includes("!isExcludedTicketCanonical(ticket) && isTicketClosedCanonical(ticket)"));
  assert.ok(reportSrc.includes("!isExcludedTicketCanonical(ticket) && isTicketAssignedCanonical(ticket)"));
  assert.ok(reportSrc.includes("label: 'Closed (Approved)'"));
  assert.ok(reportSrc.includes('title={tab.tooltip}'));
  assert.ok(reportSrc.includes("count: activeTickets.filter(isReportDataWoCompletedTicket).length"));
  assert.equal(reportSrc.includes("t.statusWOAgent !== 'Resolved'"), false, 'Internal Resolved mismatch must be removed');

  // Migrated in 4B-2a: ContractorAreaRecapView.tsx (isAssign, isCancel Option B, isComplete, !isExcludedTicketCanonical)
  const recapSrc = readSrc('src/components/reports/ContractorAreaRecapView.tsx');
  assert.ok(recapSrc.includes('export function classifyContractorRecapTicket(t: Ticket): ContractorRecapTicketStatus'));
  assert.ok(recapSrc.includes('Selesai Lapangan'));
  assert.ok(recapSrc.includes('CONTRACTOR_RECAP_COMPLETE_TOOLTIP'));
  assert.ok(recapSrc.includes('const isAssign = isTicketAssignedCanonical(t);'));
  assert.ok(recapSrc.includes("classifyInstallerStatus(t) === 'cancel'"));
  assert.ok(recapSrc.includes("matchesKpiFilterCanonical(t, 'report_cancel')"));
  assert.ok(recapSrc.includes("matchesKpiFilterCanonical(t, 'approved_cancel')"));
  assert.ok(recapSrc.includes('const isComplete = !isCancel && isWoCompletedOrClosedCanonical(t);'));
  assert.equal(recapSrc.includes('const isAssign = Boolean(t.installerName && t.installerName.trim());'), false);

  // Migrated in 4B-2a ONLY for CHAR-22 (isDeleted/isArchived via isExcludedTicketCanonical); KI-04 ASSIGNED/UNASSIGNED kept untouched
  const importerSrc = readSrc('src/components/textToTable/TextToTableImporter.tsx');
  assert.ok(importerSrc.includes('let list = tickets.filter(t => !isExcludedTicketCanonical(t));'));
  assert.ok(importerSrc.includes("if (exportStatus === 'UNASSIGNED') list = list.filter(t => !t.installerName);"));
  assert.ok(importerSrc.includes("else if (exportStatus === 'ASSIGNED') list = list.filter(t => Boolean(t.installerName));"));
});

test('4B-1 characterization: records exact before/after counts & differing fixture rows across all components', () => {
  const diffs = computeAllCharacterizationDiffs();
  const byKey = new Map(diffs.map(d => [d.key, d]));

  if (process.env.PRINT_DIFF_REPORT === '1') {
    console.log(
      JSON.stringify(
        {
          totalFixtureRows: WO_CHARACTERIZATION_FIXTURE_ROWS.length,
          diffs: diffs.map(d => ({
            key: d.key,
            component: d.component,
            poolSize: d.poolSize,
            oldCount: d.oldWos.length,
            canonicalCount: d.canonicalWos.length,
            delta: d.canonicalWos.length - d.oldWos.length,
            onlyInOld: d.onlyInOld,
            onlyInCanonical: d.onlyInCanonical,
            diffCount: d.diffCount
          }))
        },
        null,
        2
      )
    );
  }

  // 1. LeaderReassignView.tsx
  assert.deepEqual(byKey.get('leader_reassign_eligible')!.onlyInOld, [
    'WO-CHAR-14', // statusWOAgent='Done'
    'WO-CHAR-15', // ticketResult='Closed'
    'WO-CHAR-16', // approvalStatus='APPROVED'
    'WO-CHAR-17', // Approved - Cancel + Closed
    'WO-CHAR-18'  // Failed / Cancelled
  ]);
  assert.deepEqual(byKey.get('leader_reassign_eligible')!.onlyInCanonical, [
    'WO-CHAR-04', // installerId without installerName
    'WO-CHAR-05', // installerId + status 'Belum Assign'
    'WO-CHAR-19'  // REVISION guard: previously Completed, now REJECTED
  ]);
  assert.equal(byKey.get('leader_reassign_eligible')!.oldWos.length, 12);
  assert.equal(byKey.get('leader_reassign_eligible')!.canonicalWos.length, 10);

  assert.deepEqual(byKey.get('leader_reassign_completed')!.onlyInOld, ['WO-CHAR-19']);
  assert.deepEqual(byKey.get('leader_reassign_completed')!.onlyInCanonical, [
    'WO-CHAR-14',
    'WO-CHAR-15',
    'WO-CHAR-16',
    'WO-CHAR-17',
    'WO-CHAR-18'
  ]);
  assert.equal(byKey.get('leader_reassign_completed')!.oldWos.length, 3);
  assert.equal(byKey.get('leader_reassign_completed')!.canonicalWos.length, 7);

  assert.deepEqual(byKey.get('leader_reassign_in_progress')!.onlyInOld, [
    'WO-CHAR-12', // Completed + statusWOAgent='In Progress'
    'WO-CHAR-13', // Installed + statusWOAgent='In Progress'
    'WO-CHAR-16', // APPROVED + statusWOAgent='In Progress'
    'WO-CHAR-19', // REVISION + statusWOAgent='In Progress'
    'WO-CHAR-20'  // Re-opened Assigned + statusWOAgent='In Progress' (no check-in!)
  ]);
  assert.deepEqual(byKey.get('leader_reassign_in_progress')!.onlyInCanonical, [
    'WO-CHAR-10', // statusWOInstaller='PROGRESS' + checkInAt
    'WO-CHAR-11'  // statusWOInstaller='Assigned' + checkInAt
  ]);

  assert.deepEqual(byKey.get('leader_reassign_waiting')!.onlyInOld, [
    'WO-CHAR-10',
    'WO-CHAR-11',
    'WO-CHAR-14',
    'WO-CHAR-15',
    'WO-CHAR-16',
    'WO-CHAR-17',
    'WO-CHAR-18'
  ]);
  assert.deepEqual(byKey.get('leader_reassign_waiting')!.onlyInCanonical, [
    'WO-CHAR-04',
    'WO-CHAR-05',
    'WO-CHAR-19'
  ]);

  // 2. ReportDataWOView.tsx
  assert.deepEqual(byKey.get('report_completed')!.onlyInOld, ['WO-CHAR-19']);
  assert.deepEqual(byKey.get('report_completed')!.onlyInCanonical, [
    'WO-CHAR-13', // Installed
    'WO-CHAR-15', // ticketResult='Closed'
    'WO-CHAR-16', // APPROVED
    'WO-CHAR-17', // Approved - Cancel
    'WO-CHAR-18'  // Failed / Cancelled
  ]);
  assert.equal(byKey.get('report_completed')!.oldWos.length, 4);
  assert.equal(byKey.get('report_completed')!.canonicalWos.length, 8);

  assert.deepEqual(byKey.get('report_wo_installer')!.onlyInOld, []);
  assert.deepEqual(byKey.get('report_wo_installer')!.onlyInCanonical, ['WO-CHAR-04', 'WO-CHAR-05']);

  // 3. assignmentClientHelpers.ts
  assert.deepEqual(byKey.get('assign_initial_eligible')!.onlyInOld, ['WO-CHAR-07']);
  assert.deepEqual(byKey.get('assign_initial_eligible')!.onlyInCanonical, [
    'WO-CHAR-02', // Belum Assign without ID/Name
    'WO-CHAR-03'  // Orphan status 'Assigned' without ID/Name
  ]);

  assert.deepEqual(byKey.get('assign_reassign_allowed')!.onlyInOld, [
    'WO-CHAR-16', // APPROVED
    'WO-CHAR-18'  // Failed / Cancelled
  ]);
  assert.deepEqual(byKey.get('assign_reassign_allowed')!.onlyInCanonical, [
    'WO-CHAR-19'  // REVISION guard
  ]);

  // 4. LeaderPortal.tsx
  assert.deepEqual(byKey.get('leader_portal_finalized')!.onlyInOld, ['WO-CHAR-19']);
  assert.deepEqual(byKey.get('leader_portal_finalized')!.onlyInCanonical, [
    'WO-CHAR-14',
    'WO-CHAR-15',
    'WO-CHAR-16',
    'WO-CHAR-17',
    'WO-CHAR-18'
  ]);

  assert.deepEqual(byKey.get('leader_portal_reassign_eligible')!.onlyInOld, [
    'WO-CHAR-14',
    'WO-CHAR-15',
    'WO-CHAR-16',
    'WO-CHAR-17',
    'WO-CHAR-18'
  ]);
  assert.deepEqual(byKey.get('leader_portal_reassign_eligible')!.onlyInCanonical, [
    'WO-CHAR-04',
    'WO-CHAR-05',
    'WO-CHAR-19'
  ]);

  assert.deepEqual(byKey.get('leader_portal_active_wo')!.onlyInOld, [
    'WO-CHAR-13',
    'WO-CHAR-14',
    'WO-CHAR-15',
    'WO-CHAR-16'
  ]);
  assert.deepEqual(byKey.get('leader_portal_active_wo')!.onlyInCanonical, [
    'WO-CHAR-04',
    'WO-CHAR-05',
    'WO-CHAR-19'
  ]);

  // 5. OverdueWorkOrdersView.tsx
  assert.deepEqual(byKey.get('overdue_can_reassign')!.onlyInOld, [
    'WO-CHAR-12', // Completed, BUTUH APPROVAL
    'WO-CHAR-13', // Installed, BUTUH APPROVAL
    'WO-CHAR-14', // Done
    'WO-CHAR-18', // Failed / Cancelled, BUTUH APPROVAL
    'WO-CHAR-21'  // Yesterday Completed, BUTUH APPROVAL
  ]);
  assert.deepEqual(byKey.get('overdue_can_reassign')!.onlyInCanonical, [
    'WO-CHAR-04',
    'WO-CHAR-05'
  ]);

  // 6. ticketMyRepublicHelpers.ts / WoAssignedTabView
  assert.deepEqual(byKey.get('wo_assigned_tab_pool')!.onlyInOld, []);
  assert.deepEqual(byKey.get('wo_assigned_tab_pool')!.onlyInCanonical, [
    'WO-CHAR-05', // installerId + status 'Belum Assign'
    'WO-CHAR-06', // installerName + status 'Unassigned'
    'WO-CHAR-07'  // installerName='-' placeholder accepted by isTicketAssignedCanonical
  ]);

  // 7. ContractorAreaRecapView.tsx
  assert.deepEqual(byKey.get('contractor_recap_complete')!.onlyInOld, ['WO-CHAR-19']);
  assert.deepEqual(byKey.get('contractor_recap_complete')!.onlyInCanonical, [
    'WO-CHAR-15',
    'WO-CHAR-16',
    'WO-CHAR-17',
    'WO-CHAR-18'
  ]);
  assert.deepEqual(byKey.get('contractor_recap_assign')!.onlyInOld, []);
  assert.deepEqual(byKey.get('contractor_recap_assign')!.onlyInCanonical, [
    'WO-CHAR-04',
    'WO-CHAR-05'
  ]);

  // 8. TextToTableImporter.tsx
  assert.deepEqual(byKey.get('importer_export_assigned')!.onlyInOld, ['WO-CHAR-22']); // isDeleted=true
  assert.deepEqual(byKey.get('importer_export_assigned')!.onlyInCanonical, ['WO-CHAR-04', 'WO-CHAR-05']);

  // 9. leaderQuotaService.ts completedCount
  const allTickets = WO_CHARACTERIZATION_TICKETS;
  const activePool = allTickets.filter(t => !isExcludedTicketCanonical(t));
  const todayActivePool = activePool.filter(t => t.appointmentDate === CHAR_TODAY_WIB);
  const techSummaries = buildTechnicianCapacitySummaries({
    installers: CHAR_INSTALLER_USERS,
    todayTickets: todayActivePool,
    quotaConfig: DEFAULT_LEADER_QUOTA_CONFIG,
    targetDate: CHAR_TODAY_WIB
  });
  const budiSummary = techSummaries.find(s => s.installer.id === 'inst_budi_01')!;
  const budiCanonicalCompleted = todayActivePool.filter(
    t =>
      t.installerName === 'Budi Santoso' &&
      t.statusWOInstaller !== 'Failed / Cancelled' &&
      isWoCompletedOrClosedCanonical(t)
  );
  // Old counts WO-CHAR-12, 14, 19 (3); Canonical counts WO-CHAR-12, 14, 16 (3) — WO-CHAR-19 removed by REVISION guard, WO-CHAR-16 added by APPROVED
  assert.equal(budiSummary.completedCount, 3);
  assert.equal(budiCanonicalCompleted.length, 3);
  assert.equal(
    todayActivePool.some(t => t.woNumber === 'WO-CHAR-19' && t.installerName === 'Budi Santoso'),
    true
  );

  // 10. Opsi A lifecycle separation invariants on WO-CHAR-12, 13, 18, 21
  for (const woNum of ['WO-CHAR-12', 'WO-CHAR-13', 'WO-CHAR-18', 'WO-CHAR-21']) {
    const t = allTickets.find(x => x.woNumber === woNum)!;
    assert.equal(isWoCompletedOrClosedCanonical(t), true, `${woNum} must be field-done`);
    assert.equal(isTicketClosedCanonical(t), false, `${woNum} must NOT be officially closed yet`);
    assert.equal(isEligibleForVerificationQueue(t), true, `${woNum} must remain in Verification Queue`);
    assert.equal(classifyWorkOrder(t, CHAR_TODAY_WIB).isOverdue, false, `${woNum} must NOT be Overdue`);
    assert.equal(isWoCompletedOrClosed(t), true, `${woNum} matches woClassificationService`);
  }
});
