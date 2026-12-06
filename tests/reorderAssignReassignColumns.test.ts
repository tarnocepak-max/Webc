import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mergeLeaderColumnsConfig } from '../src/utils/uiLayoutHelpers.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Assign WO (DEFAULT_LEADER_COLUMNS) places Cluster immediately after Checkbox Select and retains all columns', () => {
  const modalSrc = readSrc('src/components/portals/LeaderColumnSettingsModal.tsx');
  const match = modalSrc.match(/export const DEFAULT_LEADER_COLUMNS: ColumnConfig\[\] = \[([\s\S]*?)\];/);
  assert.ok(match, 'DEFAULT_LEADER_COLUMNS array should exist');

  const ids = [...match[1].matchAll(/id:\s*'([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(ids, [
    'checkbox',
    'clusterName',
    'woNumber',
    'date',
    'idCustomer',
    'customerName',
    'customerPhone',
    'area',
    'streetName',
    'appointmentDate',
    'slotTime',
    'contractor',
    'installer',
    'status',
    'workStatus',
    'checkInAt',
    'checkOutAt',
    'workDuration',
    'progress',
    'lastUpdate',
    'action'
  ]);
});

test('LeaderPortal and UIConfigurationBuilder use v2 column storage key and prominent Cluster rendering', () => {
  const leaderPortalSrc = readSrc('src/components/portals/LeaderPortal.tsx');
  const uiBuilderSrc = readSrc('src/components/uiBuilder/UIConfigurationBuilder.tsx');
  const assignPanelSrc = readSrc('src/components/portals/LeaderAssignMatrixPanel.tsx');

  assert.match(leaderPortalSrc, /morajaws_leader_columns_v2_/);
  assert.match(leaderPortalSrc, /morajaws_leader_columns_v2_global/);
  assert.match(uiBuilderSrc, /morajaws_leader_columns_v2_/);
  assert.match(uiBuilderSrc, /morajaws_leader_columns_v2_global/);

  // Cluster cell in LeaderPortal should not use truncate and should have comfortable min-width
  assert.match(leaderPortalSrc, /case 'clusterName':[\s\S]*?min-w-\[155px\]/);
  // Mobile Assign WO cards highlight Cluster prominently
  assert.match(assignPanelSrc, /Cluster:\s*\{t\.clusterName \|\| t\.area \|\| '-'\}/);

  // mergeLeaderColumnsConfig with empty/missing v2 storage yields Cluster right after Checkbox
  const merged = mergeLeaderColumnsConfig(null, [
    { id: 'checkbox', label: 'Pilih', visible: true, canHide: false },
    { id: 'clusterName', label: 'Cluster', visible: true, canHide: true },
    { id: 'woNumber', label: 'WO Number', visible: true, canHide: false }
  ]);
  assert.deepEqual(
    merged.map(c => c.id),
    ['checkbox', 'clusterName', 'woNumber']
  );
});

test('Reassign Cluster & Installer (LeaderReassignView) orders headers and body cells with Cluster and Installer first', () => {
  const reassignSrc = readSrc('src/components/portals/LeaderReassignView.tsx');

  // Verify thead headers order
  const theadMatch = reassignSrc.match(/<thead[\s\S]*?<\/thead>/);
  assert.ok(theadMatch, 'Desktop table thead should exist');
  const thead = theadMatch[0];

  const expectedHeaderMarkers = [
    'label="Cluster"',
    'label="Installer / Technician"',
    'label="WO Number"',
    'label="Tanggal WO"',
    'label="ID Customer"',
    'label="Customer Name"',
    'label="Category"',
    'label="Appointment"',
    'label="Status"',
    '>ACTION</th>'
  ];

  let prevIdx = -1;
  for (const marker of expectedHeaderMarkers) {
    const idx = thead.indexOf(marker);
    assert.ok(idx > prevIdx, `Expected header marker "${marker}" to appear in order (idx=${idx}, prev=${prevIdx})`);
    prevIdx = idx;
  }

  // Verify tbody cells order matches thead order
  const tbodyMatch = reassignSrc.match(/<tbody[\s\S]*?<\/tbody>/);
  assert.ok(tbodyMatch, 'Desktop table tbody should exist');
  const tbody = tbodyMatch[0];

  const expectedBodyMarkers = [
    '{/* 1. CLUSTER */}',
    '{/* 2. INSTALLER / TECHNICIAN */}',
    '{/* 3. WO NUMBER */}',
    '{/* 4. TANGGAL WO */}',
    '{/* 5. ID CUSTOMER */}',
    '{/* 6. CUSTOMER NAME */}',
    '{/* 7. CATEGORY */}',
    '{/* 8. APPOINTMENT & SLOT */}',
    '{/* 9. STATUS */}',
    '{/* 10. ACTION */}'
  ];

  prevIdx = -1;
  for (const marker of expectedBodyMarkers) {
    const idx = tbody.indexOf(marker);
    assert.ok(idx > prevIdx, `Expected body cell marker "${marker}" to appear in order (idx=${idx}, prev=${prevIdx})`);
    prevIdx = idx;
  }

  // Verify sorting & filtering support for Cluster, Installer, Tanggal WO, and ID Customer
  assert.match(reassignSrc, /case 'clusterName':/);
  assert.match(reassignSrc, /case 'installerName':/);
  assert.match(reassignSrc, /case 'date':/);
  assert.match(reassignSrc, /case 'idCustomer':/);
  assert.match(reassignSrc, /setClusterFilter\(/);
  assert.match(reassignSrc, /setIdCustomerSearch\(/);

  // Verify mobile card prioritizes Cluster and Installer / Teknisi at top
  const mobileMatch = reassignSrc.match(/3A\. MOBILE MODE[\s\S]*?3B\. DESKTOP MODE/);
  assert.ok(mobileMatch, 'Mobile mode block should exist');
  const mobileBlock = mobileMatch[0];
  const clusterMobileIdx = mobileBlock.indexOf('t.clusterName || t.area');
  const installerMobileIdx = mobileBlock.indexOf('Installer / Teknisi');
  const woMobileIdx = mobileBlock.indexOf('{t.woNumber}');
  assert.ok(clusterMobileIdx > -1 && installerMobileIdx > -1 && woMobileIdx > -1);
  assert.ok(clusterMobileIdx < installerMobileIdx && installerMobileIdx < woMobileIdx);
});
