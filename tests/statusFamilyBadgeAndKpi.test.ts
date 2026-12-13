import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  KPI_DEFINITIONS,
  type StatusFamily
} from '../src/constants/kpiDefinitions.ts';
import type { Ticket, WOKpiFilterKey } from '../src/types/index.ts';
import {
  getBadgeFamilyClasses,
  mapToneToFamilyTone,
  resolveUnifiedStatusVisual,
  StatusAgentBadge,
  StatusApprovalBadge,
  StatusBadge,
  StatusInstallerBadge,
  StatusReportTeknisiBadge,
  StatusWhatsAppBadge,
  STATUS_BADGE_SIZE_CLASSES,
  UNIFIED_BADGE_BASE_CLASS,
  BADGE_SHARED_BASE_CLASS,
  type BadgeFamilyTone
} from '../src/components/common/Badge.tsx';
import { getKpiToneStyles } from '../src/components/common/kpiIconMap.ts';
import { resolveTechnicianReportStatus } from '../src/services/woLifecycleService.ts';

const VALID_FAMILIES = new Set<StatusFamily>(['report', 'verification', 'work']);
const ALL_TONES: BadgeFamilyTone[] = ['ok', 'warn', 'bad', 'info', 'idle'];

test('getBadgeFamilyClasses enforces distinct static family styles without hardcoded hex or backdrop-filter', () => {
  assert.ok(UNIFIED_BADGE_BASE_CLASS.length > 0, 'Legacy UNIFIED_BADGE_BASE_CLASS export must be retained');
  assert.ok(BADGE_SHARED_BASE_CLASS.includes('inline-flex'));

  assert.ok(STATUS_BADGE_SIZE_CLASSES.xs.length > 0 && STATUS_BADGE_SIZE_CLASSES.sm.length > 0);

  for (const size of ['xs', 'sm'] as const) {
    for (const tone of ALL_TONES) {
      const rep = getBadgeFamilyClasses('report', tone, size);
      const ver = getBadgeFamilyClasses('verification', tone, size);
      const wrk = getBadgeFamilyClasses('work', tone, size);

      assert.ok(rep.includes('rounded-full') && rep.includes('mj-badge-report') && rep.includes(`mj-badge-report-${tone}`));
      if (size === 'xs') {
        assert.ok(rep.includes('mj-badge-report-xs'), 'xs report badge must tighten glow via mj-badge-report-xs');
      } else {
        assert.ok(!rep.includes('mj-badge-report-xs'), 'sm report badge must use default 10px glow');
      }
      assert.ok(ver.includes('rounded-md') && ver.includes('mj-badge-verify') && ver.includes(`mj-badge-verify-${tone}`));
      assert.ok(wrk.includes('mj-badge-work'));
      assert.ok(!wrk.includes('mj-badge-report') && !wrk.includes('mj-badge-verify'));

      for (const cls of [rep, ver, wrk]) {
        assert.doesNotMatch(cls, /#[0-9a-fA-F]{3,8}/, `Unexpected hardcoded hex in class: ${cls}`);
        assert.doesNotMatch(cls, /backdrop-blur|animate-/, `Disallowed blur/animation in badge class: ${cls}`);
      }
    }
  }

  assert.equal(mapToneToFamilyTone('emerald_neon'), 'ok');
  assert.equal(mapToneToFamilyTone('amber_neon'), 'warn');
  assert.equal(mapToneToFamilyTone('pink_neon'), 'bad');
  assert.equal(mapToneToFamilyTone('blue_neon'), 'info');
  assert.equal(mapToneToFamilyTone('violet_glass'), 'idle');
  assert.equal(mapToneToFamilyTone('neutral'), 'idle');
});

test('All KPI_DEFINITIONS entries map cleanly to their validated StatusFamily and disambiguate approved_* shortLabels', () => {
  const expected: Record<WOKpiFilterKey, StatusFamily> = {
    total_today: 'work',
    unassigned: 'work',
    assigned: 'work',
    not_checked_in: 'work',
    checked_in_progress: 'work',
    report_pending: 'report',
    report_complete: 'report',
    report_reschedule: 'report',
    report_cancel: 'report',
    butuh_approval: 'verification',
    approved: 'verification',
    approved_done: 'verification',
    approved_pending: 'verification',
    approved_reschedule: 'verification',
    approved_cancel: 'verification',
    revision_rejected: 'verification',
    revision_unassigned: 'work',
    kendala_revisi: 'work',
    closed: 'verification',
    unmapped_distribution: 'work',
    field_checkin: 'work',
    field_complete: 'report',
    field_requested: 'work',
    field_reschedule: 'report',
    field_pending: 'report',
    field_cancel: 'report'
  };

  const definedKeys = Object.keys(KPI_DEFINITIONS) as WOKpiFilterKey[];
  assert.equal(definedKeys.length, Object.keys(expected).length);

  for (const key of definedKeys) {
    const def = KPI_DEFINITIONS[key];
    assert.ok(def.family && VALID_FAMILIES.has(def.family), `Missing or invalid family for ${key}`);
    assert.equal(def.family, expected[key], `Unexpected family for ${key}`);
  }

  assert.equal(KPI_DEFINITIONS.report_complete.shortLabel, 'Complete');
  assert.equal(KPI_DEFINITIONS.approved_done.shortLabel, 'Approved · Complete');
  assert.equal(KPI_DEFINITIONS.approved_pending.shortLabel, 'Approved · Pending');
  assert.equal(KPI_DEFINITIONS.approved_reschedule.shortLabel, 'Approved · Reschedule');
  assert.equal(KPI_DEFINITIONS.approved_cancel.shortLabel, 'Approved · Cancel');

  assert.notEqual(KPI_DEFINITIONS.report_complete.shortLabel, KPI_DEFINITIONS.approved_done.shortLabel);
  assert.notEqual(KPI_DEFINITIONS.report_pending.shortLabel, KPI_DEFINITIONS.approved_pending.shortLabel);
  assert.notEqual(KPI_DEFINITIONS.report_reschedule.shortLabel, KPI_DEFINITIONS.approved_reschedule.shortLabel);
  assert.notEqual(KPI_DEFINITIONS.report_cancel.shortLabel, KPI_DEFINITIONS.approved_cancel.shortLabel);
});

test('Report, Verification, and Work badges render unified per-family visuals and normalized display labels', () => {
  const mockDoneTicket = {
    id: 'wo-1',
    woNumber: 'WO-001',
    reportStatusLabel: 'DONE',
    progressReports: [{ reportStatus: 'DONE', reportStatusLabel: 'DONE', timestamp: '2026-12-11T10:00:00Z' }]
  } as unknown as Ticket;

  // resolveTechnicianReportStatus business logic remains untouched
  assert.equal(resolveTechnicianReportStatus(mockDoneTicket).label, 'DONE');

  // Display layer normalizes DONE -> Complete and shares report family pill class with StatusBadge variant="report"
  const reportDeskHtml = renderToStaticMarkup(
    React.createElement(StatusReportTeknisiBadge, { ticket: mockDoneTicket, showPrefixLabel: false, size: 'xs' })
  );
  const reportPortalHtml = renderToStaticMarkup(
    React.createElement(StatusBadge, { status: 'COMPLETE', variant: 'report', size: 'xs' })
  );
  assert.ok(reportDeskHtml.includes('>Complete<'), reportDeskHtml);
  assert.ok(reportPortalHtml.includes('>Complete<'), reportPortalHtml);
  assert.ok(reportDeskHtml.includes('mj-badge-report-ok') && reportDeskHtml.includes('rounded-full'));
  assert.ok(reportPortalHtml.includes('mj-badge-report-ok') && reportPortalHtml.includes('rounded-full'));
  assert.ok(reportDeskHtml.includes('<svg') && reportPortalHtml.includes('<svg'));

  // Verification: Complete + Revision contrast clearly (rounded-md embossed dot-only box, no svg icon)
  const revisionHtml = renderToStaticMarkup(
    React.createElement(StatusApprovalBadge, { status: 'REVISION / REJECTED', size: 'xs' })
  );
  assert.ok(revisionHtml.includes('>Revision<'), revisionHtml);
  assert.ok(revisionHtml.includes('mj-badge-verify-bad') && revisionHtml.includes('rounded-md'));
  assert.ok(revisionHtml.includes('mj-badge-verify-dot'));
  assert.ok(!revisionHtml.includes('<svg'), 'Verification badges must render status dot only');

  assert.equal(resolveUnifiedStatusVisual('Approved - Done', 'approval').label, 'Approved · Complete');
  assert.equal(resolveUnifiedStatusVisual('Approved - Pending', 'approval').label, 'Approved · Pending');
  assert.equal(resolveUnifiedStatusVisual('Approved - Reschedule', 'approval').label, 'Approved · Reschedule');
  assert.equal(resolveUnifiedStatusVisual('Approved - Cancel', 'approval').label, 'Approved · Cancel');
  assert.equal(resolveUnifiedStatusVisual('REVISION / REJECTED', 'approval').label, 'Revision');
  assert.equal(resolveUnifiedStatusVisual('RE-OPENED (ACTIVE)', 'approval').label, 'Re-opened (Active)');

  // Work: flat outline neutral, zero SVG icons (including StatusWhatsAppBadge)
  const installerHtml = renderToStaticMarkup(React.createElement(StatusInstallerBadge, { status: 'In Progress' }));
  const agentHtml = renderToStaticMarkup(React.createElement(StatusAgentBadge, { status: 'Pending' }));
  const waHtml = renderToStaticMarkup(React.createElement(StatusWhatsAppBadge, { status: 'confirmed' }));
  assert.ok(installerHtml.includes('mj-badge-work') && !installerHtml.includes('<svg'));
  assert.ok(agentHtml.includes('mj-badge-work') && !agentHtml.includes('<svg'));
  assert.ok(waHtml.includes('mj-badge-work') && !waHtml.includes('<svg'));
});

test('getKpiToneStyles supports 3D glossy report, 3D calm verification, and 3D neutral work with backward-compatible defaults', () => {
  const defaultWork = getKpiToneStyles('success');
  assert.equal(defaultWork.family, 'work');
  assert.equal(defaultWork.cornerTag, undefined);
  assert.ok(defaultWork.cardBorder.includes('mj-kpi-work'));

  const reportOk = getKpiToneStyles('success', false, 'report');
  assert.equal(reportOk.family, 'report');
  assert.equal(reportOk.cornerTag, 'Report');
  assert.equal(reportOk.iconShape, 'rounded-full');
  assert.ok(reportOk.cardSurface.includes('mj-kpi-report'));
  assert.ok(reportOk.iconBg.includes('mj-kpi-report-tile'));
  assert.ok(reportOk.iconText.includes('--mj-report-tile-icon'));
  assert.ok(reportOk.valueText.includes('mj-kpi-report-value'));
  assert.ok(reportOk.labelText.includes('--mj-text-primary'));

  const reportWarn = getKpiToneStyles('warning', false, 'report');
  assert.ok(reportWarn.iconText.includes('--mj-report-tile-icon-warn'));

  const verifyBad = getKpiToneStyles('danger', true, 'verification');
  assert.equal(verifyBad.family, 'verification');
  assert.equal(verifyBad.cornerTag, 'Verified');
  assert.equal(verifyBad.iconShape, 'rounded-md');
  assert.ok(verifyBad.cardSurface.includes('mj-kpi-verify'));
  assert.ok(verifyBad.iconBg.includes('mj-kpi-verify-tile'));
  assert.ok(verifyBad.cardAccent.includes('border-l-4'));
});

test('Status Family CSS tokens in src/index.css meet WCAG AA (>= 4.5:1) on actual light and dark surfaces', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  const darkIdx = css.indexOf('html.dark {');
  assert.ok(darkIdx > 0);
  const lightBlock = css.slice(0, darkIdx);
  const darkBlock = css.slice(darkIdx);

  const getVar = (block: string, name: string): string => {
    const m = block.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `Missing CSS token ${name}`);
    return m[1].trim();
  };
  const parseHex = (hex: string): [number, number, number] => {
    const clean = hex.replace('#', '');
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  };
  const mix = (bg: [number, number, number], fg: [number, number, number], alpha: number): [number, number, number] => [
    bg[0] * (1 - alpha) + fg[0] * alpha,
    bg[1] * (1 - alpha) + fg[1] * alpha,
    bg[2] * (1 - alpha) + fg[2] * alpha
  ];
  const lum = ([r, g, b]: [number, number, number]): number => {
    const c = [r, g, b].map(v => {
      const n = v / 255;
      return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const cr = (a: [number, number, number], b: [number, number, number]): number => {
    const la = lum(a);
    const lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };

  // Shared intensity tokens
  assert.equal(getVar(lightBlock, '--mj-sheen'), '0.62');
  assert.equal(getVar(lightBlock, '--mj-glow-report'), '38%');
  assert.equal(getVar(lightBlock, '--mj-glow-verify'), '18%');
  assert.equal(getVar(lightBlock, '--mj-text-glow'), '0%');

  assert.equal(getVar(darkBlock, '--mj-sheen'), '0.16');
  assert.equal(getVar(darkBlock, '--mj-glow-report'), '62%');
  assert.equal(getVar(darkBlock, '--mj-glow-verify'), '32%');
  assert.equal(getVar(darkBlock, '--mj-text-glow'), '55%');

  const lightPrimary = parseHex('#1F1638');
  const darkPrimary = parseHex('#F5F1FC');

  for (const tone of ALL_TONES) {
    // Report Light: neon text against 22% (top stop), 16% (spec ref), and 12% (bottom stop) on #FFFFFF and #F7F4FB
    const rlBase = parseHex(getVar(lightBlock, `--mj-report-${tone}`));
    const rlTxt = parseHex(getVar(lightBlock, `--mj-report-${tone}-text`));
    for (const surface of ['#FFFFFF', '#F7F4FB']) {
      for (const alpha of [0.22, 0.16, 0.12]) {
        const bg = mix(parseHex(surface), rlBase, alpha);
        assert.ok(cr(rlTxt, bg) >= 4.5, `report light ${tone} on ${surface} @${alpha * 100}% failed (${cr(rlTxt, bg).toFixed(2)})`);
      }
      // Report KPI number & corner marker: primary text 72% mixed with base 28% on 30% top tint
      const kpiNum = mix(rlBase, lightPrimary, 0.72);
      const kpiBg = mix(parseHex(surface), rlBase, 0.30);
      assert.ok(cr(kpiNum, kpiBg) >= 4.5, `report KPI light ${tone} number on ${surface} failed`);
    }

    // Report Dark: neon text against 22% (top stop), 18% (spec ref), and 12% (bottom stop) on #1E1335, #251940, #2C1E4B
    const rdBase = parseHex(getVar(darkBlock, `--mj-report-${tone}`));
    const rdTxt = parseHex(getVar(darkBlock, `--mj-report-${tone}-text`));
    for (const surface of ['#1E1335', '#251940', '#2C1E4B']) {
      for (const alpha of [0.22, 0.18, 0.12]) {
        const bg = mix(parseHex(surface), rdBase, alpha);
        assert.ok(cr(rdTxt, bg) >= 4.5, `report dark ${tone} on ${surface} @${alpha * 100}% failed (${cr(rdTxt, bg).toFixed(2)})`);
      }
      // Report KPI number & corner marker: primary text 72% mixed with base 28% on 30% top tint
      const kpiNum = mix(rdBase, darkPrimary, 0.72);
      const kpiBg = mix(parseHex(surface), rdBase, 0.30);
      assert.ok(cr(kpiNum, kpiBg) >= 4.5, `report KPI dark ${tone} number on ${surface} failed`);
    }

    // Verification Light on #FFFFFF (card) and #F7F4FB (subtle) at 12%, 13%, and 14% (KPI top stop)
    const vlFg = parseHex(getVar(lightBlock, `--mj-verify-${tone}`));
    for (const surface of ['#FFFFFF', '#F7F4FB']) {
      for (const alpha of [0.12, 0.13, 0.14]) {
        const bg = mix(parseHex(surface), vlFg, alpha);
        assert.ok(cr(vlFg, bg) >= 4.5, `verify light ${tone} on ${surface} @${alpha * 100}% failed (${cr(vlFg, bg).toFixed(2)})`);
      }
    }

    // Verification Dark on #1E1335 (card), #251940 (subtle), and #2C1E4B (elevated) at 12%, 13%, and 14%
    const vdFg = parseHex(getVar(darkBlock, `--mj-verify-${tone}`));
    for (const surface of ['#1E1335', '#251940', '#2C1E4B']) {
      for (const alpha of [0.12, 0.13, 0.14]) {
        const bg = mix(parseHex(surface), vdFg, alpha);
        assert.ok(cr(vdFg, bg) >= 4.5, `verify dark ${tone} on ${surface} @${alpha * 100}% failed (${cr(vdFg, bg).toFixed(2)})`);
      }
    }
  }
});

test('Status Family 3D KPI CSS contract enforces extruded edges, hover lift, solid work border, and reduced-motion opt-out', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  const getRuleBody = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`));
    assert.ok(match, `Missing CSS rule for ${selector}`);
    return match[1];
  };

  const kpiReport = getRuleBody('.mj-kpi-report');
  const kpiReportHover = getRuleBody('.mj-kpi-report:hover');
  const kpiReportTile = getRuleBody('.mj-kpi-report-tile');
  const kpiVerify = getRuleBody('.mj-kpi-verify');
  const kpiVerifyHover = getRuleBody('.mj-kpi-verify:hover');
  const kpiVerifyTile = getRuleBody('.mj-kpi-verify-tile');
  const kpiWork = getRuleBody('.mj-kpi-work');
  const kpiWorkHover = getRuleBody('.mj-kpi-work:hover');

  assert.ok(kpiReport.includes('0 4px 0 0 color-mix'));
  assert.ok(kpiReportTile.includes('0 2px 0 0 color-mix'));
  assert.ok(kpiVerifyTile.includes('0 2px 0 0 color-mix'));
  assert.ok(kpiVerify.includes('0 3px 0 0 color-mix'));
  assert.ok(kpiWork.includes('0 3px 0 0 color-mix'));
  assert.equal(kpiWork.includes('dashed'), false, '.mj-kpi-work must not use dashed border');
  assert.ok(kpiWork.includes('border-style: solid'));

  assert.ok(kpiReportHover.includes('translateY(-1px)'));
  assert.ok(kpiVerifyHover.includes('translateY(-1px)'));
  assert.ok(kpiWorkHover.includes('translateY(-1px)'));

  const workHoverIdx = css.indexOf('.mj-kpi-work:hover');
  const rmIdx = css.indexOf('@media (prefers-reduced-motion: reduce)', workHoverIdx);
  assert.ok(rmIdx > workHoverIdx, 'Missing Status Family prefers-reduced-motion block');
  const rmEnd = css.indexOf('}\n}', rmIdx);
  assert.ok(rmEnd > rmIdx);
  const rmBlock = css.slice(rmIdx, rmEnd + 3);
  assert.ok(rmBlock.includes('.mj-kpi-report'));
  assert.ok(rmBlock.includes('.mj-kpi-verify'));
  assert.ok(rmBlock.includes('.mj-kpi-work'));
  assert.ok(rmBlock.includes('.mj-badge-role'));
});
