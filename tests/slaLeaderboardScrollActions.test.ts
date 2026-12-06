import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ResponsiveDataTable } from '../src/components/common/ResponsiveDataTable';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

interface SampleVendor {
  id: string;
  name: string;
  area: string;
}

test('ResponsiveDataTable renders non-sticky Aksi Manajemen column when stickyActions=false while preserving sticky top header and touch scroll', () => {
  const rows: SampleVendor[] = [
    { id: 'v1', name: 'PT Mitra Jaya Nusantara', area: 'Pekanbaru' },
    { id: 'v2', name: 'PT Fiber Optic Sejahtera', area: 'Medan' }
  ];

  const html = renderToStaticMarkup(
    React.createElement(ResponsiveDataTable<SampleVendor>, {
      data: rows,
      getRowKey: r => r.id,
      layoutMode: 'table',
      stickyHeader: true,
      stickyActions: false,
      actionThClassName: 'min-w-[160px]',
      actionTdClassName: 'min-w-[160px]',
      showHorizontalScrollFade: true,
      desktopActionHeader: 'Aksi Manajemen',
      mobileTitle: r => r.name,
      columns: [
        {
          key: 'name',
          label: 'Mitra Kontraktor & Area Kerja',
          render: r => React.createElement('span', null, `${r.name} — Area: ${r.area}`)
        }
      ],
      renderDesktopActions: () =>
        React.createElement(
          'div',
          { className: 'flex items-center justify-end gap-1.5 whitespace-nowrap' },
          React.createElement('button', { type: 'button' }, 'Detail WO')
        )
    })
  );

  // Scroll container has horizontal scroll + iOS touch momentum scrolling
  assert.match(html, /overflow-x-auto \[-webkit-overflow-scrolling:touch\]/);

  // Sticky top thead preserved
  assert.match(html, /<thead[^>]*class="[^"]*sticky top-0 z-10[^"]*"/);

  // Action <th> has min-w-[160px] and NO sticky/right-0/z-20/sticky-shadow classes
  const actionThMatch = html.match(/<th[^>]*>Aksi Manajemen<\/th>/);
  assert.ok(actionThMatch, 'Expected Aksi Manajemen <th> to be rendered');
  assert.match(actionThMatch[0], /min-w-\[160px\]/);
  assert.equal(actionThMatch[0].includes('sticky'), false);
  assert.equal(actionThMatch[0].includes('right-0'), false);
  assert.equal(actionThMatch[0].includes('z-20'), false);
  assert.equal(actionThMatch[0].includes('shadow-['), false);

  // Action <td> has min-w-[160px] and NO sticky/right-0/z-10/bg-inherit/sticky-shadow classes
  const actionTdMatches = html.match(/<td[^>]*class="[^"]*min-w-\[160px\][^"]*"[^>]*>/g) || [];
  assert.equal(actionTdMatches.length, 2);
  for (const tdTag of actionTdMatches) {
    assert.equal(tdTag.includes('sticky'), false);
    assert.equal(tdTag.includes('right-0'), false);
    assert.equal(tdTag.includes('z-10'), false);
    assert.equal(tdTag.includes('bg-inherit'), false);
    assert.equal(tdTag.includes('shadow-['), false);
  }
});

test('ResponsiveDataTable preserves default sticky right-0 action column for existing consumers when stickyActions is omitted', () => {
  const html = renderToStaticMarkup(
    React.createElement(ResponsiveDataTable<{ id: string; name: string }>, {
      data: [{ id: '1', name: 'Row 1' }],
      getRowKey: r => r.id,
      layoutMode: 'table',
      desktopActionHeader: 'ACTION',
      mobileTitle: r => r.name,
      columns: [{ key: 'name', label: 'Name', render: r => r.name }],
      renderDesktopActions: () => React.createElement('button', { type: 'button' }, 'Edit')
    })
  );

  const actionThMatch = html.match(/<th[^>]*>ACTION<\/th>/);
  assert.ok(actionThMatch);
  assert.match(actionThMatch[0], /sticky right-0 z-20/);
});

test('SlaTelemetryDashboardView configures un-frozen Aksi Manajemen, 160px min-width, scroll fade, and multi-line wrapping for Mitra Kontraktor', () => {
  const slaSrc = read('src/components/sla/SlaTelemetryDashboardView.tsx');

  // Un-frozen action column & layout props
  assert.match(slaSrc, /stickyHeader/);
  assert.match(slaSrc, /stickyActions=\{false\}/);
  assert.match(slaSrc, /actionThClassName="min-w-\[160px\]"/);
  assert.match(slaSrc, /actionTdClassName="min-w-\[160px\]"/);
  assert.match(slaSrc, /showHorizontalScrollFade/);

  // Contractor name & area/technicians wrap instead of single-line truncate
  assert.match(slaSrc, /widthClass:\s*'min-w-\[220px\] max-w-\[280px\]'/);
  assert.match(slaSrc, /line-clamp-2 leading-snug break-words/);
  assert.match(slaSrc, /flex flex-wrap items-center gap-x-1\.5 gap-y-0\.5/);

  // Existing handlers, sorting, and SLA legend preserved
  assert.match(slaSrc, /onClick=\{\(\) => setDrilldownVendor\(vendor\)\}/);
  assert.match(slaSrc, /onClick=\{\(\) => openVendorChat\(vendor\)\}/);
  assert.match(slaSrc, /EXCELLENT/);
  assert.match(slaSrc, /GOOD\/WARN/);
  assert.match(slaSrc, /CRITICAL/);
});
