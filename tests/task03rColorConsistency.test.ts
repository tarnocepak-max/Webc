import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  HeaderCategoryDropdown,
  HeaderDateSortFilterPopover,
  HeaderSearchPopover,
  HeaderSortButton
} from '../src/components/common/InteractiveTableHeader.tsx';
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
  assert.ok(recapSrc.includes("text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300\">\n                {executionRates.completionPct !== null ? `${executionRates.completionPct}%` : '—'}"));
  assert.ok(recapSrc.includes('from-emerald-600 to-emerald-400 dark:from-emerald-500 dark:to-emerald-300 transition-all" style={{ width: `${executionRates.completionPct ?? 0}%` }}'));

  // 2. Chart legend & Completed WO bars
  assert.ok(recapSrc.includes('bg-emerald-500 dark:bg-emerald-400" />\n                <span>Selesai (Complete)</span>'));
  assert.ok(recapSrc.includes("isPeak ? 'fill-emerald-700 dark:fill-emerald-400' : 'fill-emerald-500 dark:fill-emerald-500'"));

  // 3. Mobile completion progress bar & percentage
  assert.ok(recapSrc.includes('from-emerald-600 to-emerald-400 dark:from-emerald-500 dark:to-emerald-300" style={{ width: `${rowRate ?? 0}%` }}'));
  assert.ok(recapSrc.includes("text-emerald-700 dark:text-emerald-300 shrink-0\">\n                              {rowRate !== null ? `${rowRate}%` : '—'}"));

  // 4. Desktop table completion percentages (area header, row, subtotal, grand total)
  assert.ok(recapSrc.includes("text-emerald-700 dark:text-emerald-300\">{groupRate !== null ? `${groupRate}% Selesai` : '—'}"));
  assert.ok(recapSrc.includes("text-emerald-700 dark:text-emerald-300 tabular-nums w-11 text-right\">\n                                  {rowRate !== null ? `${rowRate}%` : '—'}"));
  assert.ok(recapSrc.includes("text-emerald-700 dark:text-emerald-300 text-right\">\n                          {groupRate !== null ? `${groupRate}%` : '—'}"));
  assert.ok(recapSrc.includes("text-emerald-700 dark:text-emerald-300 tabular-nums\">\n                    Completion: {executionRates.completionPct !== null ? `${executionRates.completionPct}%` : '—'}"));
});

test('TASK 03S: Complete numeric cells & mobile Comp chips use Emerald while Assign, Pending, Cancel, and progress bars remain intact', () => {
  const recapSrc = readWorkspaceFile('src/components/reports/ContractorAreaRecapView.tsx');

  // Helper to extract bounded code sections so assertions target exact elements/contexts
  const sliceBetween = (startMarker: string, endMarker: string, fromIndex = 0): string => {
    const start = recapSrc.indexOf(startMarker, fromIndex);
    assert.ok(start > -1, `Expected marker not found: ${startMarker}`);
    const end = recapSrc.indexOf(endMarker, start);
    assert.ok(end > start, `Expected end marker not found: ${endMarker}`);
    return recapSrc.slice(start, end);
  };

  // --- A. Mobile Contractor Card 5-chip grid ---
  const mobileCardSection = sliceBetween(
    'Mobile Grouped Cards Representation for Hierarchical Area -> Contractor Matrix',
    'Subtotal {group.areaName}'
  );
  const cardAssignStart = mobileCardSection.indexOf('>Assign<');
  const cardUnasgnStart = mobileCardSection.indexOf('>Unasgn<');
  const cardCompStart = mobileCardSection.indexOf('>Comp<');
  const cardPendStart = mobileCardSection.indexOf('>Pend<');
  const cardCancelStart = mobileCardSection.indexOf('>Cancel<');
  assert.ok(
    cardAssignStart > -1 &&
      cardUnasgnStart > cardAssignStart &&
      cardCompStart > cardUnasgnStart &&
      cardPendStart > cardCompStart &&
      cardCancelStart > cardPendStart
  );

  // Extract individual chip containers from mobileCardSection
  const assignChipStart = mobileCardSection.lastIndexOf('<div className="rounded-lg', cardAssignStart);
  const unasgnChipStart = mobileCardSection.lastIndexOf('<div className="rounded-lg', cardUnasgnStart);
  const compChipStart = mobileCardSection.lastIndexOf('<div className="rounded-lg', cardCompStart);
  const pendChipStart = mobileCardSection.lastIndexOf('<div className="rounded-lg', cardPendStart);
  const cancelChipStart = mobileCardSection.lastIndexOf('<div className="rounded-lg', cardCancelStart);

  const mobileAssignBlock = mobileCardSection.slice(assignChipStart, unasgnChipStart);
  const mobileUnasgnBlock = mobileCardSection.slice(unasgnChipStart, compChipStart);
  const mobileCompBlock = mobileCardSection.slice(compChipStart, pendChipStart);
  const mobilePendBlock = mobileCardSection.slice(pendChipStart, cancelChipStart);
  const mobileCancelBlock = mobileCardSection.slice(
    cancelChipStart,
    mobileCardSection.indexOf('from-emerald-600', cancelChipStart)
  );

  // Mobile Comp chip must use Emerald Light/Dark for container, label, and {c.complete}
  assert.ok(mobileCompBlock.includes('bg-emerald-50 dark:bg-emerald-950/40'), 'Mobile Comp chip container must use Emerald Light/Dark');
  assert.ok(mobileCompBlock.includes('text-emerald-700 dark:text-emerald-300 font-semibold">Comp<'), 'Mobile Comp label must use Emerald Light/Dark');
  assert.ok(mobileCompBlock.includes('text-emerald-700 dark:text-emerald-300 tabular-nums">\n                              {c.complete}'), 'Mobile c.complete value must use Emerald Light/Dark');
  assert.equal(mobileCompBlock.includes('--theme-primary'), false, 'Mobile Comp chip must not use theme purple/lilac');
  assert.equal(mobileCompBlock.includes('#2E1654') || mobileCompBlock.includes('#D8B4FE'), false, 'Mobile Comp chip must not use dark purple/lilac');

  // Mobile Assign, Unasgn, Pend, Cancel regression checks
  assert.ok(mobileAssignBlock.includes('bg-emerald-50 dark:bg-emerald-950/40'));
  assert.ok(mobileAssignBlock.includes('text-emerald-700 dark:text-emerald-400 font-semibold">Assign<'));
  assert.ok(mobileAssignBlock.includes('text-emerald-700 dark:text-emerald-300 tabular-nums">\n                              {c.assign}'));

  assert.ok(mobileUnasgnBlock.includes('bg-amber-50 dark:bg-amber-950/40'));
  assert.ok(mobileUnasgnBlock.includes('text-amber-800 dark:text-amber-400 font-semibold">Unasgn<'));
  assert.ok(mobileUnasgnBlock.includes('text-amber-800 dark:text-amber-300 tabular-nums">\n                              {c.unassign}'));

  assert.ok(mobilePendBlock.includes('bg-[var(--theme-secondary-soft)]/80 dark:bg-[#2E1654]/60'));
  assert.ok(mobilePendBlock.includes('text-[#1D5863] dark:text-[#D8B4FE] font-semibold">Pend<'));
  assert.ok(mobilePendBlock.includes('text-[#1D5863] dark:text-[#E8DDFF] tabular-nums">\n                              {c.uncomplete}'));
  assert.equal(mobilePendBlock.includes('emerald'), false, 'Mobile Pend chip must not change to Emerald');

  assert.ok(mobileCancelBlock.includes('bg-rose-50 dark:bg-rose-950/40'));
  assert.ok(mobileCancelBlock.includes('text-[#881337] dark:text-rose-400 font-semibold">Cancel<'));
  assert.ok(mobileCancelBlock.includes('text-[#881337] dark:text-rose-300 tabular-nums">\n                              {c.cancel}'));
  assert.equal(mobileCancelBlock.includes('emerald'), false, 'Mobile Cancel chip must stay Rose');

  // Mobile progress bar & percentage remain Emerald
  assert.ok(mobileCardSection.includes('from-emerald-600 to-emerald-400 dark:from-emerald-500 dark:to-emerald-300" style={{ width: `${rowRate ?? 0}%` }}'));
  assert.ok(mobileCardSection.includes("text-emerald-700 dark:text-emerald-300 shrink-0\">\n                              {rowRate !== null ? `${rowRate}%` : '—'}"));

  // --- B. Mobile Subtotal & Mobile Grand Total ---
  const mobileSubtotalSection = sliceBetween('Subtotal {group.areaName}', 'GRAND TOTAL</span>');
  assert.ok(
    mobileSubtotalSection.includes('text-emerald-700 dark:text-emerald-300">Comp {group.subtotal.complete}</span>'),
    'Mobile subtotal Comp {group.subtotal.complete} must use Emerald Light/Dark'
  );
  assert.ok(
    mobileSubtotalSection.includes('· Pend {group.subtotal.uncomplete}'),
    'Mobile subtotal Pend {group.subtotal.uncomplete} must remain intact'
  );

  const mobileGrandTotalStart = recapSrc.indexOf('GRAND TOTAL</span>');
  const mobileGrandTotalSection = sliceBetween('GRAND TOTAL</span>', '<table className="w-full text-left text-xs border-collapse">', mobileGrandTotalStart);
  const mgtAssignLabelIdx = mobileGrandTotalSection.indexOf('>Assign<');
  const mgtCompLabelIdx = mobileGrandTotalSection.indexOf('>Comp<');
  const mgtPendLabelIdx = mobileGrandTotalSection.indexOf('>Pend<');
  const mgtCancelLabelIdx = mobileGrandTotalSection.indexOf('>Cancel<');
  const mgtAssignStart = mobileGrandTotalSection.lastIndexOf('<div className="rounded-lg', mgtAssignLabelIdx);
  const mgtCompStart = mobileGrandTotalSection.lastIndexOf('<div className="rounded-lg', mgtCompLabelIdx);
  const mgtPendStart = mobileGrandTotalSection.lastIndexOf('<div className="rounded-lg', mgtPendLabelIdx);
  const mgtCancelStart = mobileGrandTotalSection.lastIndexOf('<div className="rounded-lg', mgtCancelLabelIdx);
  const mgtAssign = mobileGrandTotalSection.slice(mgtAssignStart, mgtCompStart);
  const mgtCompBlock = mobileGrandTotalSection.slice(mgtCompStart, mgtPendStart);
  const mgtPendBlock = mobileGrandTotalSection.slice(mgtPendStart, mgtCancelStart);
  const mgtCancelBlock = mobileGrandTotalSection.slice(mgtCancelStart);

  assert.ok(mgtAssign.includes('text-emerald-700 dark:text-emerald-300 font-semibold">Assign<'));
  assert.ok(mgtCompBlock.includes('text-emerald-700 dark:text-emerald-300 font-semibold">Comp<'), 'Mobile Grand Total Comp label must use Emerald Light/Dark');
  assert.ok(mgtCompBlock.includes('text-emerald-700 dark:text-emerald-300 tabular-nums">{grandTotal.complete}<'), 'Mobile Grand Total grandTotal.complete must use Emerald Light/Dark');
  assert.equal(mgtCompBlock.includes('--theme-primary') || mgtCompBlock.includes('#DAB9FF'), false, 'Mobile Grand Total Comp must not use purple/lilac');

  assert.ok(mgtPendBlock.includes('text-[#1D5863] dark:text-[#D8B4FE] font-semibold">Pend<'));
  assert.equal(mgtPendBlock.includes('emerald'), false, 'Mobile Grand Total Pend must not use Emerald');

  assert.ok(mgtCancelBlock.includes('text-rose-700 dark:text-rose-300 font-semibold">Cancel<'));
  assert.equal(mgtCancelBlock.includes('emerald'), false, 'Mobile Grand Total Cancel must stay Rose');

  // --- C. Desktop Table Row (c.complete), Subtotal (group.subtotal.complete), Grand Total (grandTotal.complete) ---
  const desktopTableStart = recapSrc.indexOf('<table className="w-full text-left text-xs border-collapse">');
  const desktopRowSection = sliceBetween('{c.totalWO}', 'Subtotal {group.areaName}', desktopTableStart);
  assert.ok(
    desktopRowSection.includes('<td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">\n                              {c.assign}\n                            </td>'),
    'Desktop c.assign must use accessible Emerald Light/Dark (emerald-700 / dark:emerald-400)'
  );
  assert.ok(
    desktopRowSection.includes('<td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800 dark:text-amber-400 tabular-nums">\n                              {c.unassign}\n                            </td>'),
    'Desktop c.unassign must use accessible Amber Light/Dark (amber-800 / dark:amber-400)'
  );
  assert.ok(
    desktopRowSection.includes('<td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">\n                              {c.complete}\n                            </td>'),
    'Desktop c.complete must use Emerald Light/Dark'
  );
  assert.ok(
    desktopRowSection.includes('<td className="py-2.5 px-3 text-right font-mono font-bold text-[#1D5863] dark:text-[#E9D5FF] tabular-nums">\n                              {c.uncomplete}\n                            </td>'),
    'Desktop c.uncomplete must keep teal-cyan hue (#1D5863) and not change to Emerald'
  );
  assert.ok(
    desktopRowSection.includes('<td className="py-2.5 px-3 text-right font-mono font-bold text-[#881337] dark:text-rose-400 tabular-nums">\n                              {c.cancel}\n                            </td>'),
    'Desktop c.cancel must stay Rose'
  );
  assert.ok(
    desktopRowSection.includes('from-emerald-600 to-emerald-400 dark:from-emerald-500 dark:to-emerald-300') &&
      desktopRowSection.includes("text-emerald-700 dark:text-emerald-300 tabular-nums w-11 text-right\">\n                                  {rowRate !== null ? `${rowRate}%` : '—'}"),
    'Desktop row progress bar and percentage must remain Emerald'
  );

  const desktopSubtotalSection = sliceBetween('Subtotal {group.areaName}', 'GRAND TOTAL KESELURUHAN', recapSrc.indexOf('<table className="w-full'));
  assert.ok(
    desktopSubtotalSection.includes('<td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">\n                          {group.subtotal.assign}\n                        </td>'),
    'Desktop group.subtotal.assign must use accessible Emerald Light/Dark'
  );
  assert.ok(
    desktopSubtotalSection.includes('<td className="py-2 px-3 text-right font-mono font-bold text-amber-800 dark:text-amber-400 tabular-nums">\n                          {group.subtotal.unassign}\n                        </td>'),
    'Desktop group.subtotal.unassign must use accessible Amber Light/Dark'
  );
  assert.ok(
    desktopSubtotalSection.includes('<td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">\n                          {group.subtotal.complete}\n                        </td>'),
    'Desktop group.subtotal.complete must use Emerald Light/Dark'
  );
  assert.ok(
    desktopSubtotalSection.includes('<td className="py-2 px-3 text-right font-mono font-bold text-[#1D5863] dark:text-[#E9D5FF] tabular-nums">\n                          {group.subtotal.uncomplete}\n                        </td>'),
    'Desktop group.subtotal.uncomplete must keep teal-cyan hue (#1D5863) and not change to Emerald'
  );
  assert.ok(
    desktopSubtotalSection.includes('<td className="py-2 px-3 text-right font-mono font-bold text-[#881337] dark:text-rose-400 tabular-nums">\n                          {group.subtotal.cancel}\n                        </td>'),
    'Desktop group.subtotal.cancel must stay Rose'
  );
  assert.ok(
    desktopSubtotalSection.includes("text-emerald-700 dark:text-emerald-300 text-right\">\n                          {groupRate !== null ? `${groupRate}%` : '—'}"),
    'Desktop subtotal groupRate% must remain Emerald'
  );

  const desktopGrandTotalSection = sliceBetween('GRAND TOTAL KESELURUHAN', '</tbody>', desktopTableStart);
  assert.ok(
    desktopGrandTotalSection.includes('<td className="py-3 px-3 text-right font-mono text-emerald-800 dark:text-emerald-300 tabular-nums">\n                    {grandTotal.assign}\n                  </td>'),
    'Desktop grandTotal.assign must use accessible emerald-800 / dark:emerald-300'
  );
  assert.ok(
    desktopGrandTotalSection.includes('<td className="py-3 px-3 text-right font-mono text-amber-800 dark:text-amber-300 tabular-nums">\n                    {grandTotal.unassign}\n                  </td>'),
    'Desktop grandTotal.unassign must use accessible Amber Light/Dark'
  );
  assert.ok(
    desktopGrandTotalSection.includes('<td className="py-3 px-3 text-right font-mono text-emerald-800 dark:text-emerald-300 tabular-nums">\n                    {grandTotal.complete}\n                  </td>'),
    'Desktop grandTotal.complete must use accessible emerald-800 / dark:emerald-300'
  );
  assert.ok(
    desktopGrandTotalSection.includes('<td className="py-3 px-3 text-right font-mono text-[#1D5863] dark:text-[#E9D5FF] tabular-nums">\n                    {grandTotal.uncomplete}\n                  </td>'),
    'Desktop grandTotal.uncomplete must keep teal-cyan hue (#1D5863) and not change to Emerald'
  );
  assert.ok(
    desktopGrandTotalSection.includes('<td className="py-3 px-3 text-right font-mono text-rose-700 dark:text-rose-300 tabular-nums">\n                    {grandTotal.cancel}\n                  </td>'),
    'Desktop grandTotal.cancel must stay Rose'
  );
  assert.ok(
    desktopGrandTotalSection.includes("text-emerald-700 dark:text-emerald-300 tabular-nums\">\n                    Completion: {executionRates.completionPct !== null ? `${executionRates.completionPct}%` : '—'}"),
    'Desktop grand total Completion% must remain Emerald'
  );
});

test('TASK 03U: Desktop Complete column header uses Emerald consistently across Default, Ascending, and Descending sorting states while Hero KPI and other columns stay intact', () => {
  const recapSrc = readWorkspaceFile('src/components/reports/ContractorAreaRecapView.tsx');

  // 1. Desktop table header checks
  const theadStart = recapSrc.indexOf('<thead>');
  const theadEnd = recapSrc.indexOf('</thead>', theadStart);
  assert.ok(theadStart > -1 && theadEnd > theadStart, 'Desktop table <thead> must exist');
  const theadSection = recapSrc.slice(theadStart, theadEnd);

  const completeHeaderBlock = `<th className="py-3 px-3 text-right text-emerald-800 dark:text-emerald-300" aria-sort={getAriaSort('complete')}>\n                    <div className="flex justify-end">\n                      <HeaderSortButton\n                        label="Complete"\n                        sortActive={sortState.column === 'complete'}\n                        sortDir={sortState.column === 'complete' ? sortState.direction : null}\n                        onCycleSort={() => handleSort('complete')}\n                        preserveTextColor\n                      />\n                    </div>\n                  </th>`;
  assert.ok(
    theadSection.includes(completeHeaderBlock),
    'Desktop Complete column header must use text-emerald-800 dark:text-emerald-300, aria-sort, and preserveTextColor on HeaderSortButton'
  );

  // Ensure other column headers keep their semantic colors & aria-sort
  assert.ok(theadSection.includes('<th className="py-3 px-3 text-right text-emerald-800 dark:text-emerald-300" aria-sort={getAriaSort(\'assign\')}>\n                    <div className="flex justify-end">\n                      <HeaderSortButton\n                        label="Assign"'));
  assert.ok(theadSection.includes('<th className="py-3 px-3 text-right text-amber-800 dark:text-amber-300" aria-sort={getAriaSort(\'unassign\')}>\n                    <div className="flex justify-end">\n                      <HeaderSortButton\n                        label="Unassign"'));
  assert.ok(theadSection.includes('<th className="py-3 px-3 text-right text-[#1D5863] dark:text-[#D8B4FE]" aria-sort={getAriaSort(\'uncomplete\')}>\n                    <div className="flex justify-end">\n                      <HeaderSortButton\n                        label="Pending"'));
  assert.ok(theadSection.includes('<th className="py-3 px-3 text-right text-rose-700 dark:text-rose-300" aria-sort={getAriaSort(\'cancel\')}>\n                    <div className="flex justify-end">\n                      <HeaderSortButton\n                        label="Cancel"'));

  // 2. Hero KPI grandTotal.complete must remain neutral text
  const heroStart = recapSrc.indexOf('KPI 2: Complete');
  const heroEnd = recapSrc.indexOf('KPI 3:', heroStart);
  assert.ok(heroStart > -1 && heroEnd > heroStart);
  const heroSection = recapSrc.slice(heroStart, heroEnd);
  assert.ok(
    heroSection.includes('text-[var(--theme-text-primary)] dark:text-white tabular-nums">\n                {grandTotal.complete}'),
    'Hero KPI grandTotal.complete must remain neutral text'
  );

  // 3. HeaderSortButton rendering across Default, Asc, and Desc states
  const renderCompleteHeader = (sortActive: boolean, sortDir: 'asc' | 'desc' | null) =>
    renderToStaticMarkup(
      React.createElement(
        'th',
        {
          className: 'py-3 px-3 text-right text-emerald-800 dark:text-emerald-300',
          'aria-sort': sortActive && sortDir ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
        },
        React.createElement(HeaderSortButton, {
          label: 'Complete',
          sortActive,
          sortDir,
          onCycleSort: () => {},
          preserveTextColor: true
        })
      )
    );

  const defaultHtml = renderCompleteHeader(false, null);
  const ascHtml = renderCompleteHeader(true, 'asc');
  const descHtml = renderCompleteHeader(true, 'desc');

  for (const [stateName, html] of [
    ['Default', defaultHtml],
    ['Ascending', ascHtml],
    ['Descending', descHtml]
  ] as const) {
    assert.ok(html.includes('text-emerald-800 dark:text-emerald-300'), `${stateName}: parent th must retain Emerald Light/Dark`);
    assert.ok(html.includes('text-inherit'), `${stateName}: button must inherit parent Emerald color`);
    assert.equal(html.includes('text-[var(--theme-primary-deep)]'), false, `${stateName}: must not override with primary-deep`);
    assert.equal(html.includes('dark:text-white'), false, `${stateName}: must not override with dark:text-white`);
    assert.equal(html.includes('dark:text-[#38BDF8]'), false, `${stateName}: icon must not override with sky blue`);
  }
  assert.ok(defaultHtml.includes('aria-sort="none"'));
  assert.ok(ascHtml.includes('aria-sort="ascending"'));
  assert.ok(descHtml.includes('aria-sort="descending"'));

  // 4. Default HeaderSortButton (without preserveTextColor) must keep active purple/white text & sky blue icon
  const otherAscHtml = renderToStaticMarkup(
    React.createElement(HeaderSortButton, {
      label: 'Total WO',
      sortActive: true,
      sortDir: 'asc',
      onCycleSort: () => {}
    })
  );
  assert.ok(otherAscHtml.includes('text-[var(--theme-primary-deep)]'));
  assert.ok(otherAscHtml.includes('dark:text-white'));
  assert.ok(otherAscHtml.includes('dark:text-[#38BDF8]'));
});

test('TASK 03W: HeaderSortButton and adjacent triggers meet WCAG 2.2 SC 2.5.8 target sizing, focus-visible, icon contrast, and th aria-sort semantics', () => {
  const headerSrc = readWorkspaceFile('src/components/common/InteractiveTableHeader.tsx');
  const recapSrc = readWorkspaceFile('src/components/reports/ContractorAreaRecapView.tsx');

  // 1. ArrowUpDown default icon contrast upgraded from opacity-55 to opacity-80
  assert.equal(headerSrc.includes('opacity-55'), false, 'Low-contrast opacity-55 must be removed from ArrowUpDown');
  const defaultSortHtml = renderToStaticMarkup(
    React.createElement(HeaderSortButton, {
      label: 'Assign',
      sortActive: false,
      sortDir: null,
      onCycleSort: () => {}
    })
  );
  assert.ok(defaultSortHtml.includes('opacity-80'), 'Default ArrowUpDown icon must use opacity-80');

  // 2. WCAG 2.2 SC 2.5.8 target size (>= 24x24 CSS px) & focus-visible indicator on HeaderSortButton
  assert.ok(defaultSortHtml.includes('min-h-[24px] min-w-[24px]'), 'HeaderSortButton must enforce >= 24x24px target size');
  assert.ok(defaultSortHtml.includes('focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2'), 'HeaderSortButton must provide explicit solid focus-visible outline');
  assert.ok(defaultSortHtml.includes('focus-visible:outline-[#58149C] dark:focus-visible:outline-[#D8B4FE]'));
  assert.ok(defaultSortHtml.includes('aria-label="Urutkan Assign (Default — klik untuk Ascending)"'));
  assert.ok(defaultSortHtml.includes('title="Urutkan Assign (Default — klik untuk Ascending)"'));

  const preserveHtml = renderToStaticMarkup(
    React.createElement(HeaderSortButton, {
      label: 'Complete',
      sortActive: true,
      sortDir: 'desc',
      onCycleSort: () => {},
      preserveTextColor: true
    })
  );
  assert.ok(preserveHtml.includes('focus-visible:outline-current'), 'preserveTextColor HeaderSortButton must use focus-visible:outline-current');
  assert.ok(preserveHtml.includes('aria-label="Urutan Complete: Descending (klik untuk reset ke Default)"'));

  // 3. Adjacent filter/search/date trigger buttons must be 24x24px (w-6 h-6) with focus-visible & #475569 icon
  assert.equal(headerSrc.includes('w-[22px] h-[22px]'), false, 'Sub-24px trigger size w-[22px] h-[22px] must be removed');
  const searchHtml = renderToStaticMarkup(
    React.createElement(HeaderSearchPopover, {
      label: 'Cari',
      value: '',
      onChange: () => {}
    })
  );
  const categoryHtml = renderToStaticMarkup(
    React.createElement(HeaderCategoryDropdown, {
      label: 'Area',
      value: 'ALL',
      defaultValue: 'ALL',
      options: [{ value: 'ALL', label: 'Semua' }],
      onChange: () => {},
      sortActive: false,
      sortDir: null,
      onCycleSort: () => {}
    })
  );
  const dateHtml = renderToStaticMarkup(
    React.createElement(HeaderDateSortFilterPopover, {
      label: 'Rentang Tanggal',
      sortActive: false,
      sortDir: null,
      onCycleSort: () => {},
      exactDate: '',
      dateFrom: '',
      dateTo: '',
      onChangeDates: () => {}
    })
  );
  for (const [name, html] of [
    ['HeaderSearchPopover', searchHtml],
    ['HeaderCategoryDropdown', categoryHtml],
    ['HeaderDateSortFilterPopover', dateHtml]
  ] as const) {
    assert.ok(html.includes('w-6 h-6 min-w-[24px] min-h-[24px]'), `${name} trigger must enforce >= 24x24px target size`);
    assert.ok(html.includes('focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2'), `${name} trigger must include explicit solid focus-visible outline`);
    assert.ok(html.includes('text-[#475569]'), `${name} idle trigger must use accessible #475569 foreground in Light Mode`);
  }

  // 4. All 8 sortable <th> elements in ContractorAreaRecapView must declare aria-sort; No and Aksi must not
  const theadStart = recapSrc.indexOf('<thead>');
  const theadEnd = recapSrc.indexOf('</thead>', theadStart);
  const theadSection = recapSrc.slice(theadStart, theadEnd);
  assert.ok(theadSection.includes('<th className="py-3 px-4 w-12 text-center">No</th>'));
  assert.ok(theadSection.includes('<th className="py-3 px-4 text-right">Aksi</th>'));
  const ariaSortMatches = theadSection.match(/aria-sort=\{getAriaSort\(/g) || [];
  assert.equal(ariaSortMatches.length, 8, 'All 8 sortable <th> elements must bind aria-sort={getAriaSort(...)}');
});

