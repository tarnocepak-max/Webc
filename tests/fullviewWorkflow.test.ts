import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractCustomerContacts,
  extractLocationExtraMeta,
  formatFullviewTimeValue,
  resolveCompletedStatusHierarchy,
  resolveUnsuccessCategories,
  resolveWorkOrderHeaderStatusBadges
} from '../src/utils/fullviewWorkflow.ts';
import { INITIAL_HIERARCHICAL_DROPLISTS } from '../src/services/supabaseConfigService.ts';
import {
  formatInstallerStatusDisplay,
  resolveUnifiedStatusVisual,
  StatusApprovalBadge,
  StatusBadge,
  UNIFIED_NEON_TONES,
  resolveUnifiedRoleBadgeVisual,
  UNIFIED_ROLE_BADGE_TONES,
  UNIFIED_ROLE_BADGE_BASE_CLASS,
  UNIFIED_ROLE_BADGE_SIZE_CLASSES,
  type NeonStatusToneKey
} from '../src/components/common/Badge.tsx';
import { evaluatePhotoEvidenceCompleteness } from '../src/utils/photoEvidenceValidation.ts';
import type { HierarchicalStatus, Ticket } from '../src/types/index.ts';
import { createEmptyPhotoSlotsMap } from '../src/components/portals/fullview/types.ts';

test('extractCustomerContacts deduplicates real customer numbers and ignores placeholders', () => {
  const ticket: Partial<Ticket> = {
    woNumber: 'WO-2026-0001',
    customerName: 'Budi Santoso',
    customerPhone: '0812-3456-7890',
    customerContact1: '+62 812 3456 7890', // duplicate of customerPhone
    customerContact2: '081398765432',
    customerContact3: 'N/A'
  };

  const contacts = extractCustomerContacts(ticket);
  assert.equal(contacts.length, 2);
  assert.equal(contacts[0].raw, '0812-3456-7890');
  assert.equal(contacts[0].telHref, 'tel:081234567890');
  assert.ok(contacts[0].waUrl.includes('https://wa.me/'));
  assert.equal(contacts[1].raw, '081398765432');
  assert.equal(contacts[1].label, 'Kontak 2');

  assert.deepEqual(extractCustomerContacts({ customerPhone: '-', customerContact1: 'kosong' }), []);
  assert.deepEqual(extractCustomerContacts(null), []);
});

test('resolveCompletedStatusHierarchy resolves active COMPLETE statuses from INITIAL_HIERARCHICAL_DROPLISTS without inventing IDs', () => {
  const res = resolveCompletedStatusHierarchy(INITIAL_HIERARCHICAL_DROPLISTS);
  assert.equal(res.isConfigured, true);
  assert.equal(res.hasAnyReasons, true);
  assert.equal(res.defaultStatus?.id, 'hs-complete');
  assert.equal(res.defaultStatus?.name, 'COMPLETE');
  assert.ok((res.defaultStatus?.reasons || []).length >= 1);
});

test('resolveCompletedStatusHierarchy supports custom Completed/Done configs and skips inactive entries', () => {
  const customStatuses: HierarchicalStatus[] = [
    {
      id: 'st-inactive',
      name: 'Completed',
      code: 'COMPLETED',
      order: 1,
      active: false,
      reasons: [{ id: 'r-old', name: 'Old', order: 1, active: true, remarks: [] }]
    },
    {
      id: 'st-done',
      name: 'Done',
      code: 'DONE',
      order: 2,
      active: true,
      reasons: [
        { id: 'r-1', name: 'Aktivasi Sukses', order: 1, active: true, remarks: [] },
        { id: 'r-2', name: 'Disabled Reason', order: 2, active: false, remarks: [] }
      ]
    }
  ];

  const res = resolveCompletedStatusHierarchy(customStatuses);
  assert.equal(res.availableStatuses.length, 1);
  assert.equal(res.defaultStatus?.id, 'st-done');
  assert.equal(res.defaultStatus?.reasons.filter(r => r.active !== false).length, 1);
});

test('resolveUnsuccessCategories resolves Pending, Reschedule, Cancel strictly without standalone Kendala Lapangan', () => {
  const categories = resolveUnsuccessCategories(INITIAL_HIERARCHICAL_DROPLISTS);
  assert.equal(categories.length, 3);
  assert.deepEqual(categories.map(c => c.key), ['pending', 'reschedule', 'cancel']);

  const byKey = new Map(categories.map(c => [c.key, c]));
  assert.equal(byKey.get('pending')?.flowType, 'progress_report');
  assert.equal(byKey.get('pending')?.matchedStatus?.id, 'hs-pending');
  assert.equal(byKey.get('pending')?.isConfigured, true);

  assert.equal(byKey.get('reschedule')?.flowType, 'progress_report');
  assert.equal(byKey.get('reschedule')?.matchedStatus?.id, 'hs-enroute');
  assert.equal(byKey.get('reschedule')?.isConfigured, true);

  assert.equal(byKey.get('cancel')?.flowType, 'progress_report');
  assert.equal(byKey.get('cancel')?.matchedStatus?.id, 'hs-cancel');
  assert.equal(byKey.get('cancel')?.isConfigured, true);

  const emptyCfg = resolveUnsuccessCategories([]);
  assert.equal(emptyCfg.find(c => c.key === 'pending')?.isConfigured, false);
  assert.equal(emptyCfg.find(c => c.key === 'reschedule')?.isConfigured, false);
  assert.equal(emptyCfg.find(c => c.key === 'cancel')?.isConfigured, false);
});

test('formatInstallerStatusDisplay renders Assigned as REQUESTED only for installer view', () => {
  assert.equal(formatInstallerStatusDisplay('Assigned', 'installer'), 'REQUESTED');
  assert.equal(formatInstallerStatusDisplay('Pending Assignment', 'installer'), 'Pending Assignment');
  assert.equal(formatInstallerStatusDisplay('Completed', 'installer'), 'Completed');
  assert.equal(formatInstallerStatusDisplay('Assigned', 'dispatch'), 'Assigned');
  assert.equal(formatInstallerStatusDisplay('Assigned', 'leader'), 'Assigned');
});

test('extractLocationExtraMeta & formatFullviewTimeValue extract real optional location tags and WIB times', () => {
  const meta = extractLocationExtraMeta({
    clusterName: 'Cluster Melati',
    homepassDetailId: 'HP-9981',
    homepassType: 'Rumah',
    fatCode: 'FAT-BDG-01',
    additionalFields: { Blok: 'B3', NoRumah: '12', RT: '04', RW: '09' }
  });
  assert.equal(meta.cluster, 'Cluster Melati');
  assert.equal(meta.homepass, 'HP-9981 · Rumah');
  assert.equal(meta.fatCode, 'FAT-BDG-01');
  assert.equal(meta.blokNomor, 'Blok B3 No. 12');
  assert.equal(meta.rtRw, 'RT 04 / RW 09');

  assert.equal(formatFullviewTimeValue(undefined), '-');
  assert.equal(formatFullviewTimeValue(''), '-');
  const wib = formatFullviewTimeValue('2026-11-27T02:15:00.000Z');
  assert.ok(wib.endsWith(' WIB'));
  assert.match(wib, /09[.:]15/);
});

test('evaluatePhotoEvidenceCompleteness preserves 3 mandatory photos SOP enforcement', () => {
  const slots = createEmptyPhotoSlotsMap();
  const initialEval = evaluatePhotoEvidenceCompleteness(slots);
  assert.equal(initialEval.isMandatoryComplete, false);
  assert.equal(initialEval.mandatoryCount, 0);

  slots.customer_house = {
    slotKey: 'customer_house',
    title: 'Foto Rumah Pelanggan',
    url: 'https://example.supabase.co/storage/v1/object/public/wo/house.jpg',
    storagePath: 'wo/house.jpg',
    uploadStatus: 'uploaded',
    uploadedAt: '2026-11-27T03:00:00.000Z'
  };
  slots.fat_pole = {
    slotKey: 'fat_pole',
    title: 'Foto Tiang FAT',
    url: 'https://example.supabase.co/storage/v1/object/public/wo/fat.jpg',
    storagePath: 'wo/fat.jpg',
    uploadStatus: 'uploaded',
    uploadedAt: '2026-11-27T03:01:00.000Z'
  };
  slots.fat_attenuation = {
    slotKey: 'fat_attenuation',
    title: 'Foto Redaman FAT',
    url: 'https://example.supabase.co/storage/v1/object/public/wo/att.jpg',
    storagePath: 'wo/att.jpg',
    uploadStatus: 'uploaded',
    uploadedAt: '2026-11-27T03:02:00.000Z'
  };

  const readyEval = evaluatePhotoEvidenceCompleteness(slots);
  assert.equal(readyEval.isMandatoryComplete, true);
  assert.equal(readyEval.mandatoryCount, 3);
});

test('resolveUnifiedStatusVisual enforces distinct Neon Exclusive color mapping for all 13 statuses and suppresses VERIFIED badge', () => {
  // 1. RESCHEDULE -> Blue Neon
  assert.equal(resolveUnifiedStatusVisual('RESCHEDULE', 'report').tone, 'blue_neon');
  assert.equal(resolveUnifiedStatusVisual('RESCHEDULED', 'wo_agent').tone, 'blue_neon');
  assert.equal(resolveUnifiedStatusVisual('Approved - Reschedule', 'approval').tone, 'blue_neon');
  assert.equal(
    resolveUnifiedStatusVisual('APPROVED', 'approval', { dispatchApprovalStatus: 'Approved - Reschedule' }).tone,
    'blue_neon'
  );
  assert.equal(
    resolveUnifiedStatusVisual('APPROVED', 'approval', { woAgentStatus: 'Reschedule' }).tone,
    'blue_neon'
  );
  assert.equal(
    resolveUnifiedStatusVisual('APPROVED', 'approval', { reportStatus: 'RESCHEDULE' }).tone,
    'blue_neon'
  );

  // 2. PENDING -> Amber Neon (pure yellow); BUTUH APPROVAL / WAITING APPROVAL -> Orange Neon
  assert.equal(resolveUnifiedStatusVisual('PENDING', 'report').tone, 'amber_neon');
  assert.equal(resolveUnifiedStatusVisual('PENDING TECHNICAL', 'wo_installer').tone, 'amber_neon');
  assert.equal(resolveUnifiedStatusVisual('Approved - Pending', 'approval').tone, 'amber_neon');
  assert.equal(
    resolveUnifiedStatusVisual('APPROVED', 'approval', { dispatchApprovalStatus: 'Approved - Pending' }).tone,
    'amber_neon'
  );
  assert.equal(
    resolveUnifiedStatusVisual('APPROVED', 'approval', { woAgentStatus: 'Pending' }).tone,
    'amber_neon'
  );
  assert.equal(resolveUnifiedStatusVisual('BUTUH APPROVAL', 'approval').tone, 'orange_neon');
  assert.equal(resolveUnifiedStatusVisual('WAITING APPROVAL', 'approval').tone, 'orange_neon');

  // 3. DONE / COMPLETE / APPROVED - DONE -> Emerald Neon; Plain APPROVED (no outcome) -> Lime Neon
  assert.equal(resolveUnifiedStatusVisual('COMPLETE', 'report').tone, 'emerald_neon');
  assert.equal(resolveUnifiedStatusVisual('COMPLETED', 'wo_installer').tone, 'emerald_neon');
  assert.equal(resolveUnifiedStatusVisual('DONE', 'wo_agent').tone, 'emerald_neon');
  assert.equal(resolveUnifiedStatusVisual('INSTALLED', 'wo_agent').tone, 'emerald_neon');
  assert.equal(resolveUnifiedStatusVisual('RESOLVED', 'report').tone, 'emerald_neon');
  assert.equal(resolveUnifiedStatusVisual('CHECK-OUT', 'checkin').tone, 'emerald_neon');
  assert.equal(resolveUnifiedStatusVisual('APPROVED', 'approval').tone, 'lime_neon');
  assert.equal(resolveUnifiedStatusVisual('Approved - Done', 'approval').tone, 'emerald_neon');
  assert.equal(
    resolveUnifiedStatusVisual('APPROVED', 'approval', { woAgentStatus: 'Done' }).tone,
    'emerald_neon'
  );

  // 4. CANCEL -> Crimson Neon; REVISION / REJECTED / REVISI -> Pink Neon
  assert.equal(resolveUnifiedStatusVisual('CANCEL', 'report').tone, 'crimson_neon');
  assert.equal(resolveUnifiedStatusVisual('CANCELLED', 'wo_agent').tone, 'crimson_neon');
  assert.equal(resolveUnifiedStatusVisual('FAILED / CANCELLED', 'wo_installer').tone, 'crimson_neon');
  assert.equal(resolveUnifiedStatusVisual('Approved - Cancel', 'approval').tone, 'crimson_neon');
  assert.equal(
    resolveUnifiedStatusVisual('APPROVED', 'approval', { reportStatus: 'Cancel' }).tone,
    'crimson_neon'
  );
  assert.equal(resolveUnifiedStatusVisual('REJECTED', 'approval').tone, 'pink_neon');
  assert.equal(resolveUnifiedStatusVisual('REVISI', 'approval').tone, 'pink_neon');
  assert.equal(resolveUnifiedStatusVisual('REVISION / REJECTED', 'approval').tone, 'pink_neon');

  // 5. Distinct operational states, neutral, and closed
  assert.equal(resolveUnifiedStatusVisual('ASSIGNED', 'auto').tone, 'violet_glass');
  assert.equal(resolveUnifiedStatusVisual('REQUESTED', 'auto').tone, 'violet_glass');
  assert.equal(resolveUnifiedStatusVisual('EN ROUTE', 'auto').tone, 'cyan_neon');
  assert.equal(resolveUnifiedStatusVisual('ON SITE', 'auto').tone, 'fuchsia_neon');
  assert.equal(resolveUnifiedStatusVisual('CHECK-IN', 'auto').tone, 'fuchsia_neon');
  assert.equal(resolveUnifiedStatusVisual('IN PROGRESS', 'auto').tone, 'indigo_neon');
  assert.equal(resolveUnifiedStatusVisual('PROGRESS', 'auto').tone, 'indigo_neon');
  assert.equal(resolveUnifiedStatusVisual('UNASSIGNED', 'assignment').tone, 'slate_neutral');
  assert.equal(resolveUnifiedStatusVisual('', 'auto').tone, 'slate_neutral');
  assert.equal(resolveUnifiedStatusVisual('CLOSED', 'auto').tone, 'slate_closed');

  // 6. Verify VERIFIED / TERVERIFIKASI WO badge is suppressed (renders nothing)
  const verifiedVisual = resolveUnifiedStatusVisual('VERIFIED', 'approval');
  assert.equal(verifiedVisual.hidden, true);
  assert.equal(verifiedVisual.label, '');
  const terverifikasiVisual = resolveUnifiedStatusVisual('TERVERIFIKASI', 'approval');
  assert.equal(terverifikasiVisual.hidden, true);
  assert.equal(terverifikasiVisual.label, '');
  assert.equal(renderToStaticMarkup(React.createElement(StatusBadge, { status: 'VERIFIED', variant: 'approval' })), '');
  assert.equal(renderToStaticMarkup(React.createElement(StatusBadge, { status: 'TERVERIFIKASI', variant: 'approval' })), '');
  assert.equal(renderToStaticMarkup(React.createElement(StatusApprovalBadge, { status: 'VERIFIED' })), '');
  assert.equal(
    renderToStaticMarkup(
      React.createElement(StatusApprovalBadge, { status: 'TERVERIFIKASI', dispatchApprovalStatus: 'TERVERIFIKASI' })
    ),
    ''
  );
  assert.ok(renderToStaticMarkup(React.createElement(StatusBadge, { status: 'APPROVED', variant: 'approval' })).includes('Approved'));

  // 7. Verify all 13 main statuses produce 13 distinct tones & container styles
  const thirteenStatuses: Array<[string, NeonStatusToneKey]> = [
    ['UNASSIGNED', 'slate_neutral'],
    ['ASSIGNED', 'violet_glass'],
    ['EN ROUTE', 'cyan_neon'],
    ['ON SITE', 'fuchsia_neon'],
    ['IN PROGRESS', 'indigo_neon'],
    ['BUTUH APPROVAL', 'orange_neon'],
    ['APPROVED', 'lime_neon'],
    ['REVISION / REJECTED', 'pink_neon'],
    ['DONE', 'emerald_neon'],
    ['PENDING', 'amber_neon'],
    ['RESCHEDULE', 'blue_neon'],
    ['CANCEL', 'crimson_neon'],
    ['CLOSED', 'slate_closed']
  ];
  const resolvedTones = new Set<string>();
  const resolvedContainers = new Set<string>();
  const resolvedDots = new Set<string>();
  for (const [statusLabel, expectedTone] of thirteenStatuses) {
    const res = resolveUnifiedStatusVisual(statusLabel, 'auto');
    assert.equal(res.tone, expectedTone);
    assert.ok(res.label.length > 0);
    resolvedTones.add(res.tone);
    resolvedContainers.add(res.style);
    resolvedDots.add(res.dot || '');
  }
  assert.equal(resolvedTones.size, 13);
  assert.equal(resolvedContainers.size, 6);
  assert.equal(resolvedDots.size, 6);
  assert.equal('teal_neon' in UNIFIED_NEON_TONES, false);

  // 8. Verify ALL 13 tones map to canonical --mj-status-* CSS tokens without hardcoded hex
  const allToneKeys = Object.keys(UNIFIED_NEON_TONES) as NeonStatusToneKey[];
  assert.equal(allToneKeys.length, 13);
  for (const key of allToneKeys) {
    assert.match(
      UNIFIED_NEON_TONES[key].container,
      /var\(--mj-status-(?:success|warning|danger|info|assigned|closed)-bg\)/
    );
    assert.match(
      UNIFIED_NEON_TONES[key].container,
      /var\(--mj-status-(?:success|warning|danger|info|assigned|closed)-border\)/
    );
    assert.match(
      UNIFIED_NEON_TONES[key].dot,
      /var\(--mj-status-(?:success|warning|danger|info|assigned|closed)-dot\)/
    );
    assert.doesNotMatch(UNIFIED_NEON_TONES[key].container, /#[0-9a-fA-F]{3,8}/);
    assert.doesNotMatch(UNIFIED_NEON_TONES[key].dot, /#[0-9a-fA-F]{3,8}/);
  }
});

test('resolveWorkOrderHeaderStatusBadges eliminates duplicate COMPLETE badge while preserving distinct statuses', () => {
  // Exact reported bug: statusWOInstaller = COMPLETE and canonicalReport = COMPLETE
  const duplicateComplete = resolveWorkOrderHeaderStatusBadges({
    statusWOInstaller: 'COMPLETE',
    canonicalReport: 'COMPLETE',
    displayRole: 'installer'
  });
  assert.equal(duplicateComplete.hasDuplicateStatusSuppressed, true);
  assert.deepEqual(duplicateComplete.primaryWorkStatus, {
    status: 'COMPLETE',
    variant: 'report'
  });
  assert.equal(duplicateComplete.secondaryReportStatus, null);
  assert.equal(
    resolveUnifiedStatusVisual(
      duplicateComplete.primaryWorkStatus.status,
      duplicateComplete.primaryWorkStatus.variant
    ).label,
    'COMPLETE'
  );

  // Equivalent completion synonyms (Completed / Installed + COMPLETE) also collapse to single COMPLETE badge
  for (const syn of ['Completed', 'Installed', 'Done']) {
    const res = resolveWorkOrderHeaderStatusBadges({
      statusWOInstaller: syn,
      canonicalReport: 'COMPLETE',
      displayRole: 'installer'
    });
    assert.equal(res.hasDuplicateStatusSuppressed, true);
    assert.equal(res.primaryWorkStatus.status, 'COMPLETE');
    assert.equal(res.secondaryReportStatus, null);
  }

  // Non-complete redundant outcome pairs (Pending Technical + PENDING, Failed / Cancelled + CANCEL)
  const duplicatePending = resolveWorkOrderHeaderStatusBadges({
    statusWOInstaller: 'Pending Technical',
    canonicalReport: 'PENDING',
    displayRole: 'installer'
  });
  assert.equal(duplicatePending.hasDuplicateStatusSuppressed, true);
  assert.equal(duplicatePending.primaryWorkStatus.status, 'PENDING');
  assert.equal(duplicatePending.secondaryReportStatus, null);

  // Distinct operational state + report state (e.g. In Progress during revision after prior PENDING report)
  const distinctStates = resolveWorkOrderHeaderStatusBadges({
    statusWOInstaller: 'In Progress',
    canonicalReport: 'PENDING',
    displayRole: 'installer'
  });
  assert.equal(distinctStates.hasDuplicateStatusSuppressed, false);
  assert.deepEqual(distinctStates.primaryWorkStatus, {
    status: 'In Progress',
    variant: 'wo_installer',
    displayRole: 'installer'
  });
  assert.equal(distinctStates.secondaryReportStatus, 'PENDING');

  // No report submitted yet -> keeps installer operational status (Assigned -> REQUESTED for installer)
  const preReport = resolveWorkOrderHeaderStatusBadges({
    statusWOInstaller: 'Assigned',
    canonicalReport: 'NONE',
    displayRole: 'installer'
  });
  assert.equal(preReport.hasDuplicateStatusSuppressed, false);
  assert.equal(preReport.secondaryReportStatus, null);
  assert.equal(
    resolveUnifiedStatusVisual(
      formatInstallerStatusDisplay(preReport.primaryWorkStatus.status, preReport.primaryWorkStatus.displayRole),
      preReport.primaryWorkStatus.variant
    ).label,
    'REQUESTED'
  );
});

test('resolveUnifiedRoleBadgeVisual enforces identical 3D structural geometry across all roles while preserving role color identities', () => {
  const cases = [
    { role: 'super_admin', expectedKey: 'super_admin', expectedLabel: 'Superadmin', textCheck: 'text-white' },
    { role: 'dispatch', expectedKey: 'dispatch', expectedLabel: 'Dispatch', textCheck: 'text-[var(--mj-status-info-text)]' },
    { role: 'leader', expectedKey: 'leader', expectedLabel: 'Leader Area', textCheck: 'text-[var(--mj-status-assigned-text)]' },
    { role: 'installer', expectedKey: 'installer', expectedLabel: 'Installer', textCheck: 'text-[var(--mj-status-success-text)]' },
    { role: 'custom_auditor', expectedKey: 'default', expectedLabel: 'custom auditor', textCheck: 'text-[var(--mj-status-closed-text)]' }
  ] as const;

  const baseTokens = new Set<string>();
  const sizeSmTokens = new Set<string>();
  const sizeXsTokens = new Set<string>();

  for (const item of cases) {
    const sm = resolveUnifiedRoleBadgeVisual(item.role, undefined, 'sm');
    const xs = resolveUnifiedRoleBadgeVisual(item.role, undefined, 'xs');

    assert.equal(sm.roleKey, item.expectedKey);
    assert.equal(sm.label, item.expectedLabel);
    baseTokens.add(sm.baseClass);
    sizeSmTokens.add(sm.sizeClass);
    sizeXsTokens.add(xs.sizeClass);

    // Every role shares identical pill radius, border, font-weight, whitespace, and 3D depth structure
    assert.ok(sm.baseClass.includes('mj-badge-role'));
    assert.match(sm.baseClass, /\brounded-full\b/);
    assert.match(sm.baseClass, /\bborder\b/);
    assert.match(sm.baseClass, /\bfont-bold\b/);
    assert.match(sm.baseClass, /\bwhitespace-nowrap\b/);

    // Every role uses token-backed border + --mj-role-edge variable, zero hex literals
    assert.match(sm.containerClass, /border-\[var\(--mj-/);
    assert.match(sm.containerClass, /\[--mj-role-edge:var\(--mj-[^)]+\)\]/);
    assert.doesNotMatch(sm.containerClass, /#[0-9a-fA-F]{3,8}/);
    assert.ok(sm.containerClass.includes(item.textCheck));
    assert.ok(sm.dotClass.length > 0);
    assert.match(sm.dotClass, /var\(--mj-/);
    assert.doesNotMatch(sm.dotClass, /#[0-9a-fA-F]{3,8}/);
  }

  // Structural base and size classes must be 100% identical across all roles
  assert.equal(baseTokens.size, 1);
  assert.equal(sizeSmTokens.size, 1);
  assert.equal(sizeXsTokens.size, 1);
  assert.equal([...baseTokens][0], UNIFIED_ROLE_BADGE_BASE_CLASS);
  assert.equal([...sizeSmTokens][0], UNIFIED_ROLE_BADGE_SIZE_CLASSES.sm);
  assert.equal([...sizeXsTokens][0], UNIFIED_ROLE_BADGE_SIZE_CLASSES.xs);

  // Verify .mj-badge-role 3D CSS primitive in src/index.css
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  const roleCssMatch = css.match(/\.mj-badge-role\s*\{([^}]+)\}/);
  assert.ok(roleCssMatch, 'src/index.css must define .mj-badge-role');
  const roleCssBody = roleCssMatch[1];
  assert.ok(roleCssBody.includes('linear-gradient'));
  assert.ok(roleCssBody.includes('inset 0 1px 0'));
  assert.ok(roleCssBody.includes('0 2px 0 0'));
  assert.ok(roleCssBody.includes('--mj-role-edge'));

  // Custom label override works cleanly for compact slots without mutating role color tone
  const compactAdmin = resolveUnifiedRoleBadgeVisual('super_admin', 'ADMIN', 'xs');
  assert.equal(compactAdmin.roleKey, 'super_admin');
  assert.equal(compactAdmin.label, 'ADMIN');
  assert.equal(compactAdmin.containerClass, UNIFIED_ROLE_BADGE_TONES.super_admin.container);
});

test('InstallerPortal removes legacy Kendala button & modal while keeping proportional Maps + LiveChat and Unsuccess WO kendala support', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const installerPortalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/portals/InstallerPortal.tsx'),
    'utf8'
  );

  // Legacy Kendala button, ShieldAlert icon, kendalaTicket state, and modal are gone
  assert.doesNotMatch(installerPortalSrc, /KendalaReportModal/);
  assert.doesNotMatch(installerPortalSrc, /ShieldAlert/);
  assert.doesNotMatch(installerPortalSrc, /setKendalaTicket/);
  assert.doesNotMatch(installerPortalSrc, /<span>Kendala<\/span>/);

  // Maps & LiveChat buttons occupy balanced 2-column grid without empty 3rd slot
  assert.match(installerPortalSrc, /className="grid grid-cols-2 gap-2 pt-0\.5"/);
  assert.match(installerPortalSrc, /<span className="truncate">Maps<\/span>/);
  assert.match(installerPortalSrc, /<span className="truncate">LiveChat<\/span>/);

  // Legacy modal file is deleted
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'src/components/tickets/KendalaReportModal.tsx')),
    false
  );

  // Unsuccess WO still supports Kendala Lapangan & Kendala Jaringan via Pending + Level-2 reasons + Remarks + evidence
  const unsuccessCats = resolveUnsuccessCategories(INITIAL_HIERARCHICAL_DROPLISTS);
  const pendingReasons = (unsuccessCats.find(c => c.key === 'pending')?.reasons || []).map(r => r.name);
  assert.ok(
    pendingReasons.some(n => n.includes('Akses Rumah / Lokasi Terkendala')),
    'Unsuccess Pending must include Kendala Lapangan reason'
  );
  assert.ok(
    pendingReasons.some(n => n.includes('Kendala Redaman Tinggi / LOS') || n.includes('Fat Loss')),
    'Unsuccess Pending must include Kendala Jaringan reason'
  );

  const unsuccessModalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/portals/fullview/UnsuccessStatusModal.tsx'),
    'utf8'
  );
  assert.match(unsuccessModalSrc, /SearchableReasonDropdown/);
  assert.match(unsuccessModalSrc, /Remarks \*/);
  assert.match(unsuccessModalSrc, /evaluateReportPhotoEvidenceRequirement/);
  assert.match(unsuccessModalSrc, /onSubmitUnsuccessReport/);
});



