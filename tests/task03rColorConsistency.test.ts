import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveAutoProvisioningBadgeState } from '../src/components/dashboard/DispatchVerificationDesk.tsx';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('PROV-SYNC / PENDING badge conditional rendering & Light/Dark mode colors stay synchronized across all ONT SN states', () => {
  const emptyCases = [undefined, null, '', '   ', '-', 'null', 'undefined'];
  for (const val of emptyCases) {
    const state = resolveAutoProvisioningBadgeState(val);
    assert.equal(state.isProvSync, false);
    assert.equal(state.label, 'PENDING');
    assert.equal(state.ontSerialValue, '');
    assert.ok(state.badgeClass.includes('bg-[#FFF2D9] text-[#9D661F]'), 'PENDING Light Mode must use Amber');
    assert.ok(state.badgeClass.includes('dark:bg-amber-500/12 dark:text-amber-300'), 'PENDING Dark Mode must use Amber');
    assert.equal(state.badgeClass.includes('cyan'), false, 'PENDING must never use Cyan');
  }

  const validCases = ['ZTEG12345678', '  HWTC99887766  '];
  for (const val of validCases) {
    const state = resolveAutoProvisioningBadgeState(val);
    assert.equal(state.isProvSync, true);
    assert.equal(state.label, 'PROV-SYNC');
    assert.equal(state.ontSerialValue, val.trim());
    assert.ok(state.badgeClass.includes('bg-cyan-50 text-cyan-800'), 'PROV-SYNC Light Mode must use Cyan');
    assert.ok(state.badgeClass.includes('dark:bg-cyan-500/12 dark:text-cyan-300'), 'PROV-SYNC Dark Mode must use Cyan');
    assert.equal(state.badgeClass.includes('amber') || state.badgeClass.includes('#FFF2D9'), false, 'PROV-SYNC must never use Amber');
  }

  const deskSrc = readWorkspaceFile('src/components/dashboard/DispatchVerificationDesk.tsx');
  const provSectionStart = deskSrc.indexOf('PROVISIONING SUMMARY MINI-WIDGET');
  const provSectionEnd = deskSrc.indexOf('INLINE RESCHEDULE PANEL');
  assert.ok(provSectionStart > -1 && provSectionEnd > provSectionStart);
  const provSection = deskSrc.slice(provSectionStart, provSectionEnd);

  assert.ok(provSection.includes('resolveAutoProvisioningBadgeState(selectedProof?.ontSerial)'));
  assert.ok(provSection.includes('{provBadge.label}'));
  assert.ok(provSection.includes('${provBadge.badgeClass}'));
  assert.equal(
    provSection.includes('selectedProof.ontSerial && (selectedProof.isOpmOptimal || selectedTicket.oltRegistrationStatus)'),
    false,
    'Old mismatched color condition combining ontSerial with isOpmOptimal/oltRegistrationStatus must be removed'
  );
});

test('ContractorAreaRecapView Completed indicators consistently use Emerald in Light and Dark modes', () => {
  const recapSrc = readWorkspaceFile('src/components/reports/ContractorAreaRecapView.tsx');

  // 1. KPI 2 completion percentage & progress bar
  assert.ok(recapSrc.includes('text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300">\n                {executionRates.completionPct}%'));
  assert.ok(recapSrc.includes('from-emerald-600 to-emerald-400 dark:from-emerald-500 dark:to-emerald-300 transition-all" style={{ width: `${executionRates.completionPct}%` }}'));

  // 2. Chart legend & Completed WO bars
  assert.ok(recapSrc.includes('bg-emerald-500 dark:bg-emerald-400" />\n                <span>Selesai (Complete)</span>'));
  assert.ok(recapSrc.includes("isPeak ? 'fill-emerald-700 dark:fill-emerald-400' : 'fill-emerald-500 dark:fill-emerald-500'"));

  // 3. Mobile completion progress bar & percentage
  assert.ok(recapSrc.includes('from-emerald-600 to-emerald-400 dark:from-emerald-500 dark:to-emerald-300" style={{ width: `${rowRate}%` }}'));
  assert.ok(recapSrc.includes('text-emerald-700 dark:text-emerald-300 shrink-0">\n                              {rowRate}%'));

  // 4. Desktop table completion percentages (area header, row, subtotal, grand total)
  assert.ok(recapSrc.includes('text-emerald-700 dark:text-emerald-300">{groupRate}% Selesai'));
  assert.ok(recapSrc.includes('text-emerald-700 dark:text-emerald-300 tabular-nums w-11 text-right">\n                                  {rowRate}%'));
  assert.ok(recapSrc.includes('text-emerald-700 dark:text-emerald-300 text-right">\n                          {groupRate}%'));
  assert.ok(recapSrc.includes('text-emerald-700 dark:text-emerald-300 tabular-nums">\n                    Completion: {executionRates.completionPct}%'));
});
