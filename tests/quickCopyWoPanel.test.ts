import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  copyTextToClipboardSafe,
  extractCompleteQuickCopyAddress,
  extractQuickCopyWoData,
  formatQuickCopyAllText
} from '../src/utils/quickCopyWoHelpers.ts';

const ROOT = process.cwd();

test('extractQuickCopyWoData extracts all 4 core fields accurately without truncating long address', () => {
  const longStreet =
    'Jl. Boulevard Raya Sektor 9 Blok K12 No. 188B Kavling Taman Anggrek Residence Tahap 3';
  const ticket = {
    id: 'wo-1',
    woNumber: 'WO-20261130-0091',
    customerName: 'Budi Santoso',
    idCustomer: '0045129',
    streetName: longStreet,
    streetAlternatif: 'Dekat Gerbang Timur Pos Satpam Utama',
    clusterName: 'Taman Anggrek Residence',
    area: 'Pondok Aren',
    city: 'Tangerang Selatan',
    postalCode: '15229',
    customerPhone: '08123456789',
    slotTime: '09:00-11:00',
    ticketCategory: 'New Installation'
  };

  const data = extractQuickCopyWoData(ticket);

  assert.equal(data.woNumber, 'WO-20261130-0091');
  assert.equal(data.customerName, 'Budi Santoso');
  assert.equal(data.idCustomer, '0045129');
  assert.ok(data.address.includes('Blok K12 No. 188B'), 'Address should keep full street/block/number');
  assert.ok(data.address.includes('Tangerang Selatan'), 'Address should include city');
  assert.ok(data.address.includes('15229'), 'Address should include postal code');
  assert.ok(data.address.includes('Dekat Gerbang Timur Pos Satpam Utama'), 'Address should include landmark');
  assert.ok(!data.address.includes('...'), 'Address must never be truncated');
});

test('extractQuickCopyWoData supports fallback alias keys and ignores placeholder values', () => {
  const ticket = {
    workOrderNumber: 'WO-ALIAS-778',
    endUserName: 'Siti Aminah',
    customerId: '0123456',
    streetName: '-',
    address: 'Jl. Melati No. 42, Kel. Cipete Selatan, Kec. Cilandak, Jakarta Selatan'
  };

  const data = extractQuickCopyWoData(ticket);
  assert.equal(data.woNumber, 'WO-ALIAS-778');
  assert.equal(data.customerName, 'Siti Aminah');
  assert.equal(data.idCustomer, '0123456');
  assert.ok(data.address.includes('Jl. Melati No. 42'));
  assert.ok(data.address.includes('Cilandak'));
  assert.ok(data.address.includes('Jakarta Selatan'));
});

test('formatQuickCopyAllText produces exact 4-line format in required order', () => {
  const formatted = formatQuickCopyAllText({
    woNumber: 'WO-9901',
    customerName: 'Andi Wijaya',
    idCustomer: '1234567',
    address: 'Jl. Kenanga No. 10, Bekasi Barat'
  });

  assert.equal(
    formatted,
    [
      'WO Number: WO-9901',
      'Customer Name: Andi Wijaya',
      'ID Customer: 1234567',
      'Alamat: Jl. Kenanga No. 10, Bekasi Barat'
    ].join('\n')
  );
});

test('formatQuickCopyAllText omits empty or placeholder fields cleanly without blank labels', () => {
  const extracted = extractQuickCopyWoData({
    woNumber: 'WO-8802',
    customerName: 'N/A',
    idCustomer: '  ',
    streetName: '-',
    address: 'null',
    area: 'kosong'
  });

  assert.equal(extracted.woNumber, 'WO-8802');
  assert.equal(extracted.customerName, '');
  assert.equal(extracted.idCustomer, '');
  assert.equal(extracted.address, '');

  const formatted = formatQuickCopyAllText(extracted);
  assert.equal(formatted, 'WO Number: WO-8802');
  assert.ok(!formatted.includes('Customer Name:'));
  assert.ok(!formatted.includes('ID Customer:'));
  assert.ok(!formatted.includes('Alamat:'));
});

test('extractCompleteQuickCopyAddress returns empty string for null or empty inputs', () => {
  assert.equal(extractCompleteQuickCopyAddress(null), '');
  assert.equal(extractCompleteQuickCopyAddress(undefined), '');
  assert.equal(extractCompleteQuickCopyAddress({ streetName: '-', address: 'N/A' }), '');
});

test('copyTextToClipboardSafe copies text cleanly via navigator.clipboard without mutating payload', async () => {
  const originalClipboard = (globalThis as { navigator?: { clipboard?: unknown } }).navigator?.clipboard;
  const captured: string[] = [];

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (txt: string) => {
          captured.push(txt);
        }
      }
    }
  });

  try {
    const ok = await copyTextToClipboardSafe('WO Number: WO-123\nCustomer Name: Budi');
    assert.equal(ok, true);
    assert.deepEqual(captured, ['WO Number: WO-123\nCustomer Name: Budi']);

    const emptyOk = await copyTextToClipboardSafe('');
    assert.equal(emptyOk, false);
  } finally {
    if (originalClipboard !== undefined) {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: originalClipboard }
      });
    }
  }
});

test('TicketDetailModal and InstallerTicketFullview mount QuickCopyWoPanel at the top before main detail zones', () => {
  const modalSource = fs.readFileSync(
    path.join(ROOT, 'src/components/tickets/TicketDetailModal.tsx'),
    'utf8'
  );
  const fullviewSource = fs.readFileSync(
    path.join(ROOT, 'src/components/portals/InstallerTicketFullview.tsx'),
    'utf8'
  );
  const panelSource = fs.readFileSync(
    path.join(ROOT, 'src/components/tickets/QuickCopyWoPanel.tsx'),
    'utf8'
  );

  // Mounted before Zone 1 in TicketDetailModal
  const modalPanelIdx = modalSource.indexOf('<QuickCopyWoPanel ticket={ticket}');
  const modalZone1Idx = modalSource.indexOf('ZONE 1: DISPATCH APPROVAL');
  assert.ok(modalPanelIdx > 0, 'TicketDetailModal must render QuickCopyWoPanel');
  assert.ok(modalZone1Idx > modalPanelIdx, 'QuickCopyWoPanel must appear before Zone 1 in TicketDetailModal');
  assert.ok(modalSource.includes('HistoryProgressReportView'), 'TicketDetailModal must keep HistoryProgressReportView');

  // Mounted before Section 1 in InstallerTicketFullview
  const fullviewPanelIdx = fullviewSource.indexOf('<QuickCopyWoPanel ticket={activeTicket}');
  const fullviewSection1Idx = fullviewSource.indexOf('SECTION 1: WORK ORDER SUMMARY');
  assert.ok(fullviewPanelIdx > 0, 'InstallerTicketFullview must render QuickCopyWoPanel');
  assert.ok(fullviewSection1Idx > fullviewPanelIdx, 'QuickCopyWoPanel must appear before Section 1 in InstallerTicketFullview');
  assert.equal(fullviewSource.includes('HistoryReportTimeline'), false, 'InstallerTicketFullview must not render HistoryReportTimeline');
  assert.equal(fullviewSource.includes('history-report-wo-section'), false, 'InstallerTicketFullview must not render history-report-wo-section');

  // QuickCopyWoPanel must not make API calls or mutate state/popups
  assert.ok(!/\bfetch\s*\(/.test(panelSource), 'QuickCopyWoPanel must not invoke fetch()');
  assert.ok(!/window\.(alert|open)\s*\(/.test(panelSource), 'QuickCopyWoPanel must not call window.alert/open');
  assert.ok(panelSource.includes('Copy Semua Data'), 'QuickCopyWoPanel must include Copy Semua Data button');
});
