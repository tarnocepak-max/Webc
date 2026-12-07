import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildCustomerMergePreviewStats,
  computeUpdateWoPatch,
  resolveInstallerForUpdateImport,
  stripAssignmentFieldsFromPayload
} from '../src/services/importWhitelistCore.ts';
import { parseWorkOrderFile, parseWorkOrderText } from '../src/services/textToTableParser.ts';
import { MASTER_CANONICAL_FIELDS, processRawImportWithEngine } from '../src/services/woFieldMappingEngine.ts';
import { buildRepairParseResultFromErrors } from '../src/services/enterpriseImportService.ts';
import {
  EnterpriseImportEngine,
  createInMemoryImportTestStore
} from './importJobService.ts';
import { PROTECTED_PRODUCTION_WO_IDS } from './supabaseAdapter.ts';
import type { User } from '../src/types/index.ts';

function buildXlsxArrayBuffer(rows: Record<string, any>[]): ArrayBuffer {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'WO_Import');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new Uint8Array(buf).buffer;
}

const TEST_USERS: User[] = [
  {
    id: 'sa-1',
    name: 'Superadmin',
    username: 'superadmin',
    email: 'sa@morajaws.id',
    role: 'super_admin',
    contractor: 'INTERNAL',
    phone: '0810000000',
    active: true
  },
  {
    id: 'inst-andi',
    name: 'Andi Saputra',
    username: 'andi.saputra',
    email: 'andi@mjs.id',
    role: 'installer',
    contractor: 'PT Mitra A',
    contractorId: 'ctr-a',
    phone: '08120000001',
    active: true
  },
  {
    id: 'inst-budi',
    name: 'Budi Pratama',
    username: 'budi.p',
    email: 'budi@mitrab.id',
    role: 'installer',
    contractor: 'PT Mitra B',
    contractorId: 'ctr-b',
    phone: '08120000002',
    active: true
  },
  {
    id: 'inst-inactive',
    name: 'Doni Nonaktif',
    username: 'doni.off',
    email: 'doni@mjs.id',
    role: 'installer',
    contractor: 'PT Mitra A',
    contractorId: 'ctr-a',
    phone: '08120000003',
    active: false,
    accountStatus: 'inactive'
  },
  {
    id: 'inst-ambig-1',
    name: 'Eko Putra',
    username: 'eko.a',
    email: 'eko1@mjs.id',
    role: 'installer',
    contractor: 'PT Mitra A',
    contractorId: 'ctr-a',
    phone: '08120000004',
    active: true
  },
  {
    id: 'inst-ambig-2',
    name: 'Eko Putra',
    username: 'eko.b',
    email: 'eko2@mitrab.id',
    role: 'installer',
    contractor: 'PT Mitra B',
    contractorId: 'ctr-b',
    phone: '08120000005',
    active: true
  },
  {
    id: 'dispatch-1',
    name: 'Rina Dispatch',
    username: 'rina.disp',
    email: 'rina@morajaws.id',
    role: 'dispatch',
    contractor: 'INTERNAL',
    phone: '08120000006',
    active: true
  }
];

const TEST_CONTRACTORS = [
  { id: 'ctr-a', name: 'PT Mitra A', code: 'PTMA', coverageAreas: ['Jakarta Selatan'], active: true },
  { id: 'ctr-b', name: 'PT Mitra B', code: 'PTMB', coverageAreas: ['Bogor'], active: true }
];

test('1. Import WO Baru ignores Installer Name across Excel, Text-to-Table, Engine, and Async Backend', async () => {
  const xlsxBuffer = buildXlsxArrayBuffer([
    {
      'WO Number': 'WO20269001',
      'ID Customer': '7399001',
      'Customer Name': 'Pelanggan Baru XLSX',
      'Customer Phone': '081234567890',
      'Area': 'Jakarta Selatan',
      'Cluster Name': 'Cluster Melati',
      'Street Name': 'Jl. Melati No. 1',
      'FDT Code': 'FDT-JS-01',
      'FAT Code': 'FAT-JS-01-A',
      'Contactor Name': 'PT Mitra A',
      'Date': '2026-12-01',
      'Installer Name': 'Andi Saputra'
    }
  ]);

  const parsedFile = parseWorkOrderFile(xlsxBuffer, {
    importMode: 'new',
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS as any
  });
  assert.equal(parsedFile.importMode, 'new');
  assert.equal(parsedFile.parsedRows.length, 1);
  const fileRow = parsedFile.parsedRows[0];
  assert.equal(fileRow.isValid, true);
  assert.equal(fileRow.mapped.installerName, undefined);
  assert.equal(fileRow.mapped.installerId, undefined);
  assert.equal((fileRow.mapped as any).assignedTo, undefined);
  assert.ok(parsedFile.ignoredHeaders?.some(h => h.toLowerCase().includes('installer')));

  const textInput = [
    ['WO Number', 'ID Customer', 'Customer Name', 'Customer Phone', 'Area', 'Cluster Name', 'Street Name', 'FDT Code', 'FAT Code', 'Contactor Name', 'Date', 'Installer Name'].join('\t'),
    ['WO20269002', '7399002', 'Pelanggan Baru Text', '081234567891', 'Jakarta Selatan', 'Cluster Anggrek', 'Jl. Anggrek 2', 'FDT-JS-02', 'FAT-JS-02-B', 'PT Mitra A', '2026-12-01', 'Andi Saputra'].join('\t')
  ].join('\n');

  const parsedText = parseWorkOrderText(textInput, {
    importMode: 'new',
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS as any
  });
  assert.equal(parsedText.validCount, 1);
  assert.equal(parsedText.parsedRows[0].mapped.installerName, undefined);

  // Even if staging row attempts to inject assignment fields manually, backend Import WO Baru strips them
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-1', name: 'Superadmin', role: 'super_admin' };

  const job = await engine.createImportJob(
    {
      importMode: 'new',
      sourceFile: 'wo_baru.xlsx',
      duplicatePolicy: 'update_allowed', // ensure backend enforces 'skip' for mode='new'
      totalRows: 2,
      batchSize: 50
    },
    operator
  );
  assert.equal(job.importMode, 'new');
  assert.equal(job.duplicatePolicy, 'skip');

  await engine.stageJobRows(job.id, [
    {
      rowNumber: 1,
      mapped: {
        ...fileRow.mapped,
        installerName: 'Andi Saputra',
        installerId: 'inst-andi',
        assignedTo: 'inst-andi',
        statusWOInstaller: 'Assigned'
      }
    },
    {
      rowNumber: 2,
      mapped: parsedText.parsedRows[0].mapped
    }
  ]);

  const batchRes = await engine.processNextBatch(job.id, operator);
  assert.equal(batchRes.done, true);
  assert.equal(batchRes.job.successfulRows, 2);

  const saved1 = store.workOrdersMap.get('wo20269001');
  const saved2 = store.workOrdersMap.get('wo20269002');
  assert.ok(saved1);
  assert.ok(saved2);
  assert.equal(saved1.installer_name ?? null, null);
  assert.equal(saved1.installer_id ?? null, null);
  assert.equal(saved1.assigned_to ?? null, null);
  assert.equal(saved1.status_wo_installer, 'Unassigned');
  assert.equal(saved2.installer_name ?? null, null);
  assert.equal(saved2.status_wo_installer, 'Unassigned');
});

test('2. Import WO Baru skips duplicate existing WO and duplicate within file without overwriting existing WO', async () => {
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  store.workOrdersMap.set('wo20267770', {
    id: 'wo-rec-777',
    wo_number: 'WO20267770',
    customer_name: 'Pelanggan Lama Asli',
    area: 'Area Lama',
    installer_name: 'Andi Saputra',
    installer_user_id: 'inst-andi',
    status_wo_installer: 'Assigned',
    is_deleted: false,
    is_archived: false
  });

  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-1', name: 'Superadmin', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'new', sourceFile: 'dup_check.xlsx', totalRows: 3, batchSize: 25 },
    operator
  );
  const staged = await engine.stageJobRows(job.id, [
    {
      rowNumber: 1,
      mapped: {
        woNumber: 'WO20267770',
        idCustomer: '7399111',
        customerName: 'TIMPA_TIDAK_BOLEH',
        customerPhone: '08123456789',
        contactorName: 'PT Mitra A',
        area: 'Area Baru Paksa',
        clusterName: 'Cluster X',
        streetName: 'Jl. X',
        fdtCode: 'FDT-1',
        fatCode: 'FAT-1',
        appointmentDate: '2026-12-01'
      }
    },
    {
      rowNumber: 2,
      mapped: {
        woNumber: 'WO20268880',
        idCustomer: '7399112',
        customerName: 'Pelanggan Fresh',
        customerPhone: '08123456780',
        contactorName: 'PT Mitra A',
        area: 'Jakarta Selatan',
        clusterName: 'Cluster Fresh',
        streetName: 'Jl. Fresh 1',
        fdtCode: 'FDT-2',
        fatCode: 'FAT-2',
        appointmentDate: '2026-12-01'
      }
    },
    {
      rowNumber: 3,
      mapped: {
        woNumber: 'WO20268880',
        idCustomer: '7399112',
        customerName: 'Duplikat Dalam File',
        customerPhone: '08123456780',
        contactorName: 'PT Mitra A',
        area: 'Jakarta Selatan',
        clusterName: 'Cluster Fresh',
        streetName: 'Jl. Fresh 1',
        fdtCode: 'FDT-2',
        fatCode: 'FAT-2',
        appointmentDate: '2026-12-01'
      }
    }
  ]);
  assert.equal(staged.duplicateCount, 2);
  assert.equal(staged.validCount, 1);

  const res = await engine.processNextBatch(job.id, operator);
  assert.equal(res.job.successfulRows, 1);
  assert.equal(res.job.duplicateRows, 2);
  assert.equal(store.workOrdersMap.get('wo20267770')?.customer_name, 'Pelanggan Lama Asli');
  assert.equal(store.workOrdersMap.get('wo20267770')?.installer_name, 'Andi Saputra');
});

test('3 & 4 & 7. Update WO updates valid whitelisted fields + valid Installer Name (name & username), preserves empty fields & operational state', async () => {
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  store.workOrdersMap.set('wo20260001', {
    id: 'rec-upd-01',
    wo_number: 'WO20260001',
    id_customer: '7399201',
    customer_id: '7399201',
    customer_name: 'Nama Lama 01',
    customer_phone: '08129990001',
    area: 'Area Lama',
    cluster_name: 'Cluster Lama',
    street_name: 'Jl. Lama No 1',
    fdt_code: 'FDT-OLD',
    fat_code: 'FAT-OLD',
    contractor_id: 'ctr-a',
    contractor_name: 'PT Mitra A',
    contactor_name: 'PT Mitra A',
    installer_name: '',
    status_wo_installer: 'Unassigned',
    status_wo_agent: 'Scheduled',
    approval_status: 'APPROVED',
    technical_report: { opmDbm: -18.5 },
    work_sessions: [{ id: 'ws-1' }],
    is_deleted: false,
    is_archived: false
  });
  store.workOrdersMap.set('wo20260002', {
    id: 'rec-upd-02',
    wo_number: 'WO20260002',
    id_customer: '7399202',
    customer_id: '7399202',
    customer_name: 'Nama Lama 02',
    customer_phone: '08129990002',
    area: 'Bogor',
    cluster_name: 'Cluster Bogor',
    street_name: 'Jl. Pajajaran 10',
    contractor_id: 'ctr-b',
    contractor_name: 'PT Mitra B',
    contactor_name: 'PT Mitra B',
    installer_name: 'Budi Pratama',
    installer_id: 'inst-budi',
    installer_user_id: 'inst-budi',
    assigned_to: 'inst-budi',
    status_wo_installer: 'Checked-In',
    approval_status: 'BUTUH APPROVAL',
    is_deleted: false,
    is_archived: false
  });

  // Update via XLSX buffer: row 1 assigns by username 'andi.saputra' & updates Street Name;
  // row 2 leaves Installer Name empty -> MUST keep Budi Pratama & updates Cluster Name only
  const xlsxBuf = buildXlsxArrayBuffer([
    {
      'WO Number': 'WO20260001',
      'Street Name': 'Jl. Baru Terupdate 99',
      'Customer Name': '', // empty MUST NOT wipe Nama Lama 01
      'Installer Name': 'andi.saputra', // username lookup
      'Status WO Installer': 'Completed', // operational status MUST be ignored/protected
      'Approval Status': 'REJECTED' // operational status MUST be protected
    },
    {
      'WO Number': 'WO20260002',
      'Cluster Name': 'Cluster Bogor Baru',
      'Installer Name': '' // empty MUST preserve Budi Pratama!
    }
  ]);

  const parsed = parseWorkOrderFile(xlsxBuf, {
    existingWoNumbers: ['WO20260001', 'WO20260002'],
    importMode: 'update',
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS as any
  });
  assert.equal(parsed.importMode, 'update');
  assert.equal(parsed.validCount, 2);
  assert.equal(parsed.parsedRows[0].mapped.installerName, 'Andi Saputra');
  assert.equal(parsed.parsedRows[0].mapped.installerId, 'inst-andi');
  assert.equal(parsed.parsedRows[1].mapped.installerName, undefined);

  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-1', name: 'Superadmin', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'update', sourceFile: 'update_batch.xlsx', totalRows: 2, batchSize: 50 },
    operator
  );
  await engine.stageJobRows(
    job.id,
    parsed.parsedRows.map((r, i) => ({ rowNumber: i + 1, raw: r.raw, mapped: r.mapped }))
  );

  const res = await engine.processNextBatch(job.id, operator);
  assert.equal(res.done, true);
  assert.equal(res.job.updatedRows, 2);

  const rec1 = store.workOrdersMap.get('wo20260001');
  assert.equal(rec1?.street_name, 'Jl. Baru Terupdate 99');
  assert.equal(rec1?.customer_name, 'Nama Lama 01'); // preserved
  assert.equal(rec1?.installer_name, 'Andi Saputra');
  assert.equal(rec1?.installer_id, 'inst-andi');
  assert.equal(rec1?.assignedTo, 'inst-andi');
  assert.equal(rec1?.status_wo_installer, 'Assigned'); // transitioned from Unassigned -> Assigned
  assert.equal(rec1?.approval_status, 'APPROVED'); // operational field preserved
  assert.deepEqual(rec1?.technical_report, { opmDbm: -18.5 }); // operational field preserved
  assert.deepEqual(rec1?.work_sessions, [{ id: 'ws-1' }]); // operational field preserved

  const rec2 = store.workOrdersMap.get('wo20260002');
  assert.equal(rec2?.cluster_name, 'Cluster Bogor Baru');
  assert.equal(rec2?.installer_name, 'Budi Pratama'); // preserved when incoming Installer Name is empty!
  assert.equal(rec2?.installer_user_id, 'inst-budi');
  assert.equal(rec2?.status_wo_installer, 'Checked-In'); // preserved!
});

test('5 & 6. Update WO rejects non-existent, soft-deleted, archived, protected WOs & invalid/inactive/ambiguous installers without creating WOs', async () => {
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  store.workOrdersMap.set('wo20263001', {
    id: 'rec-act-1',
    wo_number: 'WO20263001',
    id_customer: '7399301',
    customer_name: 'Pelanggan Aktif Sama Persis',
    contractor_name: 'PT Mitra A',
    contactor_name: 'PT Mitra A',
    installer_name: 'Andi Saputra',
    installer_user_id: 'inst-andi',
    is_deleted: false,
    is_archived: false
  });
  store.workOrdersMap.set('wo20263002', {
    id: 'rec-del-1',
    wo_number: 'WO20263002',
    customer_name: 'Deleted WO',
    is_deleted: true,
    is_archived: false
  });
  store.workOrdersMap.set('wo20263003', {
    id: 'rec-arc-1',
    wo_number: 'WO20263003',
    customer_name: 'Archived WO',
    is_deleted: false,
    is_archived: true
  });
  const protectedId = Array.from(PROTECTED_PRODUCTION_WO_IDS)[0];
  store.workOrdersMap.set(protectedId, {
    id: protectedId,
    wo_number: 'WO20263004',
    customer_name: 'Protected Legacy WO',
    area: 'Legacy Protected Area',
    is_deleted: false,
    is_archived: false
  });

  // 1) Engine & Parser checks: Customer Name alone MUST NEVER match! Unknown WO fails; bad installer fails.
  const activeSet = new Set(['WO20263001', 'WO20263011', 'WO20263012', 'WO20263013']);
  const engineValidation = processRawImportWithEngine(
    [
      { 'WO Number': 'WOGHOST999', 'Customer Name': 'Pelanggan Aktif Sama Persis', 'Area': 'Jakarta' }, // wrong WO, matching customer name only -> WO TIDAK DITEMUKAN
      { 'WO Number': 'WO20263001', 'Installer Name': 'Teknisi Fiktif' }, // not_found installer
      { 'WO Number': 'WO20263011', 'Installer Name': 'Doni Nonaktif' }, // inactive installer
      { 'WO Number': 'WO20263012', 'Installer Name': 'Eko Putra' }, // ambiguous installer without contractor scope
      { 'WO Number': 'WO20263013', 'Installer Name': 'Rina Dispatch' } // wrong role (dispatch, not installer)
    ],
    activeSet,
    TEST_CONTRACTORS as any,
    [],
    MASTER_CANONICAL_FIELDS,
    'super_admin',
    TEST_USERS,
    'update'
  );

  assert.equal(engineValidation.parsedRows[0].statusType, 'WO TIDAK DITEMUKAN');
  assert.equal(engineValidation.parsedRows[0].isValid, false);
  assert.equal(engineValidation.parsedRows[1].statusType, 'INSTALLER TIDAK VALID');
  assert.equal(engineValidation.parsedRows[2].statusType, 'INSTALLER TIDAK VALID');
  assert.equal(engineValidation.parsedRows[3].statusType, 'INSTALLER TIDAK VALID');
  assert.equal(engineValidation.parsedRows[4].statusType, 'INSTALLER TIDAK VALID');

  // When contractor disambiguates Eko Putra -> succeeds!
  const scoped = resolveInstallerForUpdateImport('Eko Putra', TEST_USERS, { contractorName: 'PT Mitra B' });
  assert.equal(scoped.status, 'matched');
  assert.equal(scoped.installer?.id, 'inst-ambig-2');

  // 2) Backend staging checks for deleted, archived, protected, missing, and invalid installers
  const initialCount = store.workOrdersMap.size;
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-1', name: 'Superadmin', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'update', sourceFile: 'update_rejects.xlsx', totalRows: 5, batchSize: 50 },
    operator
  );
  const staged = await engine.stageJobRows(job.id, [
    { rowNumber: 1, mapped: { woNumber: 'WOGHOST999', area: 'New Area' } },
    { rowNumber: 2, mapped: { woNumber: 'WO20263002', area: 'New Area' } },
    { rowNumber: 3, mapped: { woNumber: 'WO20263003', area: 'New Area' } },
    { rowNumber: 4, mapped: { woNumber: 'WO20263004', area: 'Tamper Attempt' } },
    { rowNumber: 5, mapped: { woNumber: 'WO20263001', installerName: 'Doni Nonaktif' } }
  ]);

  assert.equal(staged.validCount, 0);
  assert.equal(staged.invalidCount, 5);
  assert.equal(store.workOrdersMap.size, initialCount); // ZERO auto-created WOs!
  assert.equal(store.workOrdersMap.get(protectedId)?.area, 'Legacy Protected Area');
  assert.equal(store.workOrdersMap.get('wo20263001')?.installer_name, 'Andi Saputra'); // unchanged

  const rowErrors = await engine.getImportJobErrors(job.id);
  const codes = rowErrors.map(e => e.errorCode);
  assert.ok(codes.includes('WO_NOT_FOUND'));
  assert.ok(codes.includes('PROTECTED_WO'));
  assert.ok(codes.includes('INACTIVE_INSTALLER'));
});

test('8. Preview stats & EnterpriseImportEngine.previewImportMerge compute exact Update WO counts without mutating DB', async () => {
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  store.workOrdersMap.set('wo20264001', {
    id: 'rec-prev-1',
    wo_number: 'WO20264001',
    id_customer: '7399401',
    customer_name: 'Prev One',
    is_deleted: false,
    is_archived: false
  });

  const stats = buildCustomerMergePreviewStats({
    rows: [
      { rowNumber: 1, mapped: { woNumber: 'WO20264001', area: 'Bekasi', installerName: 'Andi Saputra' }, isValid: true },
      { rowNumber: 2, mapped: { woNumber: 'WOMISSING1', area: 'Bekasi' }, isValid: true },
      { rowNumber: 3, mapped: { woNumber: 'WO20264001', installerName: 'Ghost Inst' }, isValid: true }
    ],
    existingRecords: Array.from(store.workOrdersMap.values()),
    ignoredHeaders: ['Extra_Col'],
    importMode: 'update',
    users: TEST_USERS
  });
  assert.equal(stats.importMode, 'update');
  assert.equal(stats.willUpdateCount, 1);
  assert.equal(stats.willCreateCount, 0);
  assert.equal(stats.notFoundWoCount, 1);
  assert.equal(stats.invalidInstallerCount, 1);

  const engine = new EnterpriseImportEngine(store);
  const serverPreview = await engine.previewImportMerge(
    [
      { rowNumber: 1, mapped: { woNumber: 'WO20264001', area: 'Depok', installerName: 'Andi Saputra' }, isValid: true },
      { rowNumber: 2, mapped: { woNumber: 'WOMISSING2', area: 'Depok' }, isValid: true }
    ],
    [],
    'update'
  );
  assert.equal(serverPreview.importMode, 'update');
  assert.equal(serverPreview.willUpdateCount, 1);
  assert.equal(serverPreview.notFoundWoCount, 1);
  // Read-only preview must not mutate DB
  assert.equal(store.workOrdersMap.get('wo20264001')?.area, undefined);
});

test('9. buildRepairParseResultFromErrors preserves Update WO mode and re-validates installer against users', () => {
  const repair = buildRepairParseResultFromErrors({
    serverErrors: [
      {
        id: 'err-1',
        jobId: 'job-upd-1',
        batchNumber: 1,
        rowNumber: 1,
        woNumber: 'WO20265001',
        errorCode: 'INVALID_INSTALLER',
        errorMessage: 'Installer tidak ditemukan',
        rawPayload: {
          'WO Number': 'WO20265001',
          'Area': 'Jakarta Barat',
          'Installer Name': 'Teknisi Salah'
        },
        createdAt: new Date().toISOString()
      }
    ],
    existingWoNumbers: ['WO20265001'],
    users: TEST_USERS,
    importMode: 'update'
  });

  assert.equal(repair.rehydratedCount, 1);
  assert.equal(repair.parseResult.importMode, 'update');
  assert.equal(repair.parseResult.parsedRows[0].statusType, 'INSTALLER TIDAK VALID');
});

test('10. Multi-batch async Update WO processes staged batches cleanly with progress & updatedRows tracking', async () => {
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  const totalRows = 30;
  for (let i = 1; i <= totalRows; i++) {
    const wo = `WO202660${String(i).padStart(2, '0')}`;
    store.workOrdersMap.set(wo.toLowerCase(), {
      id: `rec-b-${i}`,
      wo_number: wo,
      id_customer: `73995${String(i).padStart(2, '0')}`,
      customer_name: `Pelanggan ${i}`,
      area: 'Area Awal',
      contractor_id: 'ctr-a',
      contractor_name: 'PT Mitra A',
      contactor_name: 'PT Mitra A',
      installer_name: '',
      status_wo_installer: 'Unassigned',
      is_deleted: false,
      is_archived: false
    });
  }

  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-1', name: 'Superadmin', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'update', sourceFile: 'multi_batch_update.xlsx', totalRows, batchSize: 25 },
    operator
  );
  assert.equal(job.totalBatches, 2);

  await engine.stageJobRows(
    job.id,
    Array.from({ length: totalRows }, (_, idx) => ({
      rowNumber: idx + 1,
      mapped: {
        woNumber: `WO202660${String(idx + 1).padStart(2, '0')}`,
        area: 'Area Final Batch',
        installerName: 'Andi Saputra'
      }
    }))
  );

  let done = false;
  let finalJob: any = null;
  let loops = 0;
  while (!done && loops < 10) {
    loops++;
    const step = await engine.processNextBatch(job.id, operator);
    done = step.done;
    finalJob = step.job;
  }

  assert.equal(done, true);
  assert.equal(finalJob.completedBatches, 2);
  assert.equal(finalJob.updatedRows, totalRows);
  assert.equal(finalJob.status, 'completed');
  assert.equal(store.workOrdersMap.get('wo20266030')?.area, 'Area Final Batch');
  assert.equal(store.workOrdersMap.get('wo20266030')?.installer_name, 'Andi Saputra');
  assert.equal(store.workOrdersMap.get('wo20266030')?.status_wo_installer, 'Assigned');

  // Verify stripAssignmentFieldsFromPayload clears all assignment keys cleanly
  const stripped = stripAssignmentFieldsFromPayload(
    {
      woNumber: 'WO20269999',
      installerName: 'Andi',
      installerId: '1',
      assignedTo: '1',
      statusWOInstaller: 'Assigned'
    },
    { resetStatusToUnassigned: true }
  );
  assert.equal(stripped.installerName, undefined);
  assert.equal(stripped.installerId, undefined);
  assert.equal(stripped.assignedTo, undefined);
  assert.equal(stripped.statusWOInstaller, 'Unassigned');

  // Verify computeUpdateWoPatch preserves empty fields
  const patch = computeUpdateWoPatch(
    { id: 'rec-1', area: 'Existing Area', cluster_name: 'Old Cluster' },
    { area: '', clusterName: 'New Cluster' },
    null,
    { updatedBy: 'Tester', nowIso: new Date().toISOString() }
  );
  assert.equal(patch.postgresPatch.area, undefined);
  assert.equal(patch.postgresPatch.cluster_name, 'New Cluster');
});
