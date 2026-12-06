import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatInstallerSlotTimeBadge,
  getVisibleInstallerCardWorkType
} from '../src/utils/installerTicketCardHelpers.ts';

const ROOT = process.cwd();

test('formatInstallerSlotTimeBadge formats standard ranges into crisp WIB display', () => {
  assert.deepEqual(formatInstallerSlotTimeBadge('13:00 - 15:00'), {
    label: '13.00 – 15.00 WIB',
    isEmpty: false
  });
  assert.deepEqual(formatInstallerSlotTimeBadge('13:00-15:00 WIB'), {
    label: '13.00 – 15.00 WIB',
    isEmpty: false
  });
  assert.deepEqual(formatInstallerSlotTimeBadge('9:00 – 11:00'), {
    label: '09.00 – 11.00 WIB',
    isEmpty: false
  });
  assert.deepEqual(formatInstallerSlotTimeBadge('13.00 – 15.00 WIB'), {
    label: '13.00 – 15.00 WIB',
    isEmpty: false
  });
  assert.deepEqual(formatInstallerSlotTimeBadge('08:30'), {
    label: '08.30 WIB',
    isEmpty: false
  });
  assert.deepEqual(formatInstallerSlotTimeBadge('Slot Pagi'), {
    label: 'Slot Pagi',
    isEmpty: false
  });
});

test('formatInstallerSlotTimeBadge handles empty/null/invalid slot values without fabricating hours', () => {
  for (const emptyVal of [null, undefined, '', '   ', '-', '--', 'N/A', 'null', 'undefined', 'kosong']) {
    const res = formatInstallerSlotTimeBadge(emptyVal);
    assert.equal(res.isEmpty, true);
    assert.equal(res.label, 'Slot belum tersedia');
    assert.ok(!/\d{2}\.\d{2}/.test(res.label), 'Must never fabricate a time range');
  }
});

test('getVisibleInstallerCardWorkType hides Maintenance Complaint and Maintenance Request only', () => {
  assert.equal(getVisibleInstallerCardWorkType('Maintenance Complaint', null), null);
  assert.equal(getVisibleInstallerCardWorkType('maintenance complaint', null), null);
  assert.equal(getVisibleInstallerCardWorkType('Maintenance Request', null), null);
  assert.equal(getVisibleInstallerCardWorkType(null, 'Maintenance Request'), null);
  assert.equal(getVisibleInstallerCardWorkType('MAINTENANCE_COMPLAINT', null), null);

  assert.equal(getVisibleInstallerCardWorkType('New Installation', null), 'New Installation');
  assert.equal(getVisibleInstallerCardWorkType('PSB', null), 'PSB');
  assert.equal(getVisibleInstallerCardWorkType('', 'Relocation'), 'Relocation');
  assert.equal(getVisibleInstallerCardWorkType('', ''), 'New Installation');
});

test('InstallerPortal Ticket Cards use InstallerSlotTimeBadge once per card and remove Appointment/Maintenance labels', () => {
  const portalSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/portals/InstallerPortal.tsx'),
    'utf8'
  );
  const badgeSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/portals/InstallerSlotTimeBadge.tsx'),
    'utf8'
  );

  // Exactly 3 usages — one per Ticket Card bucket variant (selesai, dalam_proses, tugas_baru)
  const badgeMatches = portalSrc.match(/<InstallerSlotTimeBadge\b/g) || [];
  assert.equal(
    badgeMatches.length,
    3,
    'InstallerPortal should render InstallerSlotTimeBadge exactly once per Ticket Card variant'
  );

  // Old Appointment card field & Maintenance labels removed from Ticket Cards
  assert.ok(!portalSrc.includes('>Appointment<'), 'Appointment cell label should be replaced in Ticket Cards');
  assert.ok(!portalSrc.includes('workTypeLabel'), 'Raw workTypeLabel should not bypass Maintenance filter');
  assert.ok(portalSrc.includes('getVisibleInstallerCardWorkType'), 'InstallerPortal must filter Maintenance labels');

  const headerSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/portals/WorkOrderHeader.tsx'),
    'utf8'
  );

  // Existing operational features preserved (tab UI delegated to WorkOrderHeader, 3 card buckets kept in InstallerPortal)
  assert.ok(portalSrc.includes('<WorkOrderHeader'), 'InstallerPortal must render WorkOrderHeader');
  for (const requiredHeaderToken of ['Semua', 'Requested', 'Progress', 'Approved']) {
    assert.ok(headerSrc.includes(`label: '${requiredHeaderToken}'`), `WorkOrderHeader tab missing: ${requiredHeaderToken}`);
  }
  assert.ok(
    portalSrc.includes("if (filter === 'tugas_baru') return 'requested';"),
    'InstallerPortal must map Tugas Baru bucket filter to Requested WorkOrderHeader tab'
  );
  assert.ok(
    portalSrc.includes('CARD VARIANT A: TUGAS BARU'),
    'InstallerPortal must preserve Tugas Baru Ticket Card variant'
  );
  for (const requiredToken of [
    "cardBucket === 'selesai'",
    "cardBucket === 'dalam_proses'",
    'Selesai',
    'sortBy',
    'searchQuery',
    'Detail WO',
    'Check-in &amp; Mulai',
    'openCustomerAddressInGoogleMaps',
    'onOpenWhatsApp',
    'WorkOrderAddressBlock'
  ]) {
    assert.ok(portalSrc.includes(requiredToken), `Existing feature missing: ${requiredToken}`);
  }

  // Badge responsive & clean 3D constraints
  assert.ok(badgeSrc.includes('max-w-full min-w-0'), 'Badge must prevent overflow on narrow screens');
  const outerBadgeTag = badgeSrc.match(/data-testid="installer-slot-time-badge"[\s\S]*?>/)?.[0] || '';
  assert.ok(outerBadgeTag.length > 0, 'Outer badge tag must exist');
  assert.ok(!/(?:^|\s)w-(\d+|\[)/.test(outerBadgeTag), 'Badge container must not use fixed width');
  assert.ok(badgeSrc.includes('Clock'), 'Badge must integrate Clock icon');
  assert.ok(!/\bfetch\s*\(/.test(badgeSrc), 'Badge must not perform network calls');
});
