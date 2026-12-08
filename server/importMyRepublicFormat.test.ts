import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  buildCustomerMergePreviewStats,
  extractWhitelistPayloadWithConflicts,
  matchWhitelistHeader
} from '../src/services/importWhitelistCore.ts';
import { parseExcelWorkbook } from '../src/services/excelWorkbookParser.ts';
import { detectTemplateSignature, parseWorkOrderFile, parseWorkOrderText } from '../src/services/textToTableParser.ts';
import {
  EnterpriseImportEngine,
  createInMemoryImportTestStore
} from './importJobService.ts';
import type { User } from '../src/types/index.ts';

function buildXlsxBufferFromAoA(sheetName: string, aoa: any[][], cellDates = false): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates }) as Buffer;
  return new Uint8Array(buf).buffer;
}

function buildXlsxBufferWithTypedCells(
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number | Date | null>>,
  options?: { numberFormats?: Record<number, string> }
): ArrayBuffer {
  const aoa: any[][] = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
  if (options?.numberFormats) {
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      for (const [cIdxStr, fmt] of Object.entries(options.numberFormats)) {
        const cIdx = Number(cIdxStr);
        const addr = XLSX.utils.encode_cell({ r: rIdx + 1, c: cIdx });
        if (ws[addr]) {
          ws[addr].z = fmt;
        }
      }
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates: true }) as Buffer;
  return new Uint8Array(buf).buffer;
}

const TEST_USERS: User[] = [
  {
    id: 'sa-myrep',
    name: 'Superadmin MoraJaws',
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
    contractor: 'PT Mitra Jaringan Solusi',
    contractorId: 'ctr-mjs',
    phone: '081299883344',
    active: true
  },
  {
    id: 'inst-budi',
    name: 'Budi Pratama',
    username: 'budi.pratama',
    email: 'budi@mjs.id',
    role: 'installer',
    contractor: 'PT Mitra Jaringan Solusi',
    contractorId: 'ctr-mjs',
    phone: '081299883355',
    active: true
  }
];

const TEST_CONTRACTORS = [
  {
    id: 'ctr-mjs',
    name: 'PT Mitra Jaringan Solusi',
    code: 'MJS',
    coverageAreas: ['Jakarta Selatan', 'Tangerang', 'DE CAJUPUTI'],
    active: true
  }
];

test('1. Existing MoraJaws template (public/templates/data_wo_20261028.xlsx) remains 100% compatible without regression', async () => {
  const filePath = path.resolve(process.cwd(), 'public/templates/data_wo_20261028.xlsx');
  assert.equal(fs.existsSync(filePath), true, 'Template data_wo_20261028.xlsx harus tersedia');
  const fileBuf = fs.readFileSync(filePath);
  const arrayBuffer = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength);

  const parsed = parseWorkOrderFile(arrayBuffer, {
    importMode: 'new',
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS as any
  });

  assert.equal(parsed.sourceProfile, 'morajaws');
  assert.equal(parsed.hasMappingConflicts, false);
  assert.equal(parsed.headerCheckPassed, true);
  assert.equal(parsed.parsedRows.length, 2);
  assert.equal(parsed.validCount, 2);

  const row1 = parsed.parsedRows[0];
  assert.equal(row1.mapped.woNumber, 'WO20267399337');
  assert.equal(row1.mapped.idCustomer, '7399337');
  assert.equal(row1.mapped.appointmentDate, '2026-10-28');
  assert.equal(row1.mapped.slotTime, '16:00 - 18:00 WIB');
  assert.equal(row1.mapped.fdtCode, 'FDT-JS-022');
  assert.equal(row1.mapped.fatCode, 'FAT-JS-022-01');
  assert.equal(row1.mapped.homepassDetailId, 'HP-JS-1044');
  // Installer Name wajib diabaikan pada Import WO Baru
  assert.equal(row1.mapped.installerName, undefined);

  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-myrep', name: 'Superadmin MoraJaws', role: 'super_admin' };
  const job = await engine.createImportJob(
    {
      importMode: 'new',
      sourceFile: 'data_wo_20261028.xlsx',
      templateType: detectTemplateSignature(parsed.detectedHeaders),
      totalRows: parsed.parsedRows.length,
      batchSize: 50
    },
    operator
  );
  await engine.stageJobRows(
    job.id,
    parsed.parsedRows.map((r, i) => ({ rowNumber: i + 1, raw: r.raw, mapped: r.mapped }))
  );
  const res = await engine.processNextBatch(job.id, operator);
  assert.equal(res.done, true);
  assert.equal(res.job.successfulRows, 2);

  const saved = store.workOrdersMap.get('wo20267399337');
  assert.ok(saved);
  assert.equal(saved.status_wo_installer, 'Unassigned');
  assert.equal(saved.installer_name ?? null, null);
  assert.equal((saved.payload as any)?.['STB 1 SN'], undefined);
});

test('2. Excel Order_MYREP Import WO Baru maps all 13 aliases, accepts without Contractor Name, and enforces Unassigned', async () => {
  const buf = buildXlsxBufferFromAoA('Order_MYREP', [
    [
      'WO NO',
      'IKR Date',
      'Customer ID',
      'Customer No',
      'Customer Name',
      'Customer Address',
      'Customer Telephone',
      'Customer Mobile',
      'Slot Time',
      'Cluster ID',
      'Cluster Name',
      'FAT Code',
      'Area Name',
      'Homepass ID',
      'Installer Name'
    ],
    [
      'WO20268269601',
      '2026-12-08',
      '9998881',
      '1593708',
      'Tjeuw Alvin Felix',
      'DE CAJUPUTI Block AA9',
      '0215551234',
      '081288899900',
      '09:00 - 11:00',
      'PARK1.092',
      'DE CAJUPUTI',
      'B02',
      'Tangerang',
      'HP-MYR-1001',
      'Andi Saputra'
    ]
  ]);

  const parsed = parseWorkOrderFile(buf, {
    importMode: 'new',
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS as any
  });

  assert.equal(parsed.sourceProfile, 'myrepublic');
  assert.equal(detectTemplateSignature(parsed.detectedHeaders), 'ORDER_MYREP');
  assert.equal(parsed.headerCheckPassed, true);
  assert.equal(parsed.hasMappingConflicts, false);
  assert.equal(parsed.validCount, 1);

  const row = parsed.parsedRows[0];
  assert.equal(row.mapped.woNumber, 'WO20268269601');
  assert.equal(row.mapped.appointmentDate, '2026-12-08');
  assert.equal(row.mapped.idCustomer, '1593708');
  assert.equal(row.mapped.customerName, 'Tjeuw Alvin Felix');
  assert.equal(row.mapped.streetName, 'DE CAJUPUTI Block AA9');
  assert.equal(row.mapped.customerPhone, '0215551234');
  assert.equal(row.mapped.customerContact2, '081288899900');
  assert.equal(row.mapped.slotTime, '09:00 - 11:00 WIB');
  assert.equal(row.mapped.fdtCode, 'PARK1.092');
  assert.equal(row.mapped.clusterName, 'DE CAJUPUTI');
  assert.equal(row.mapped.fatCode, 'B02');
  assert.equal(row.mapped.area, 'Tangerang');
  assert.equal(row.mapped.homepassDetailId, 'HP-MYR-1001');
  assert.equal(row.mapped.installerName, undefined);

  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-myrep', name: 'Superadmin MoraJaws', role: 'super_admin' };
  const job = await engine.createImportJob(
    {
      importMode: 'new',
      sourceFile: 'Order_MYREP_1796682461175.xlsx',
      templateType: 'ORDER_MYREP',
      totalRows: 1,
      batchSize: 50
    },
    operator
  );
  const staged = await engine.stageJobRows(job.id, [{ rowNumber: 1, raw: row.raw, mapped: row.mapped }]);
  assert.equal(staged.validCount, 1);
  assert.equal(staged.invalidCount, 0);

  const done = await engine.processNextBatch(job.id, operator);
  assert.equal(done.job.successfulRows, 1);

  const saved = store.workOrdersMap.get('wo20268269601');
  assert.ok(saved);
  assert.equal(saved.id_customer, '1593708');
  assert.equal(saved.fdt_code, 'PARK1.092');
  assert.equal(saved.cluster_name, 'DE CAJUPUTI');
  assert.equal(saved.appointment_date, '2026-12-08');
  assert.equal(saved.status_wo_installer, 'Unassigned');
  assert.equal(saved.installer_name ?? null, null);
});

test('3. Excel Order_MYREP Update WO matches WO NO and updates with/without Installer Name properly', async () => {
  const store = createInMemoryImportTestStore({
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS,
    initialWorkOrders: [
      {
        id: 'wo-exist-1',
        woNumber: 'WO20268269601',
        wo_number: 'WO20268269601',
        idCustomer: '1593708',
        id_customer: '1593708',
        customerName: 'Nama Lama 1',
        customer_name: 'Nama Lama 1',
        area: 'Area Lama',
        clusterName: 'Cluster Lama',
        cluster_name: 'Cluster Lama',
        contractorId: 'ctr-mjs',
        contractor_id: 'ctr-mjs',
        contactorName: 'PT Mitra Jaringan Solusi',
        contactor_name: 'PT Mitra Jaringan Solusi',
        installerId: 'inst-andi',
        installer_id: 'inst-andi',
        installerName: 'Andi Saputra',
        installer_name: 'Andi Saputra',
        statusWOInstaller: 'Assigned',
        status_wo_installer: 'Assigned',
        isDeleted: false,
        isArchived: false
      },
      {
        id: 'wo-exist-2',
        woNumber: 'WO20268269602',
        wo_number: 'WO20268269602',
        idCustomer: '1593709',
        id_customer: '1593709',
        customerName: 'Nama Lama 2',
        customer_name: 'Nama Lama 2',
        area: 'Area Lama 2',
        contractorId: 'ctr-mjs',
        contractor_id: 'ctr-mjs',
        contactorName: 'PT Mitra Jaringan Solusi',
        contactor_name: 'PT Mitra Jaringan Solusi',
        installerId: 'inst-andi',
        installer_id: 'inst-andi',
        installerName: 'Andi Saputra',
        installer_name: 'Andi Saputra',
        statusWOInstaller: 'Assigned',
        status_wo_installer: 'Assigned',
        isDeleted: false,
        isArchived: false
      }
    ]
  });

  // Row 1 updates street & assigns Budi Pratama; Row 2 has no Installer Name -> preserves Andi Saputra
  const buf = buildXlsxBufferFromAoA('Order_MYREP', [
    ['WO NO', 'IKR Date', 'Customer No', 'Customer Address', 'Cluster ID', 'Cluster Name', 'FAT Code', 'Installer Name'],
    ['WO20268269601', '2026-12-08', '1593708', 'DE CAJUPUTI Block AA9', 'PARK1.092', 'DE CAJUPUTI', 'B02', 'Budi Pratama'],
    ['WO20268269602', '2026-12-09', '1593709', 'Jl. Anggrek No. 5', 'PARK1.093', 'DE ANGGREK', 'B03', '']
  ]);

  const parsed = parseWorkOrderFile(buf, {
    importMode: 'update',
    existingWoNumbers: ['WO20268269601', 'WO20268269602'],
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS as any
  });

  assert.equal(parsed.validCount, 2);
  assert.equal(parsed.parsedRows[0].mapped.installerName, 'Budi Pratama');
  assert.equal(parsed.parsedRows[1].mapped.installerName, undefined);

  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-myrep', name: 'Superadmin MoraJaws', role: 'super_admin' };
  const job = await engine.createImportJob(
    {
      importMode: 'update',
      sourceFile: 'Order_MYREP_update.xlsx',
      templateType: 'ORDER_MYREP',
      totalRows: 2,
      batchSize: 50
    },
    operator
  );
  await engine.stageJobRows(
    job.id,
    parsed.parsedRows.map((r, idx) => ({ rowNumber: idx + 1, raw: r.raw, mapped: r.mapped }))
  );
  const res = await engine.processNextBatch(job.id, operator);
  assert.equal(res.job.updatedRows, 2);

  const wo1 = store.workOrdersMap.get('wo20268269601');
  const wo2 = store.workOrdersMap.get('wo20268269602');
  assert.equal(wo1.street_name, 'DE CAJUPUTI Block AA9');
  assert.equal(wo1.fdt_code, 'PARK1.092');
  assert.equal(wo1.installer_name, 'Budi Pratama');
  assert.equal(wo2.street_name, 'Jl. Anggrek No. 5');
  assert.equal(wo2.installer_name, 'Andi Saputra');
});

test('4. Text-to-Table Order_MYREP pipe format normalizes Section E specification example identically', () => {
  const pipeText = [
    'WO NO | IKR Date | Customer No | Customer Name | Customer Address | Cluster ID | Cluster Name | FAT Code',
    'WO20268269601 | 2026-12-08 | 1593708 | Tjeuw Alvin Felix | DE CAJUPUTI Block AA9 | PARK1.092 | DE CAJUPUTI | B02'
  ].join('\n');

  const parsed = parseWorkOrderText(pipeText, {
    importMode: 'update',
    existingWoNumbers: ['WO20268269601'],
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS as any
  });

  assert.equal(parsed.sourceProfile, 'myrepublic');
  assert.equal(parsed.hasMappingConflicts, false);
  assert.equal(parsed.parsedRows.length, 1);
  assert.equal(parsed.validCount, 1);

  const m = parsed.parsedRows[0].mapped;
  assert.equal(m.woNumber, 'WO20268269601');
  assert.equal(m.appointmentDate, '2026-12-08');
  assert.equal(m.idCustomer, '1593708');
  assert.equal(m.customerName, 'Tjeuw Alvin Felix');
  assert.equal(m.streetName, 'DE CAJUPUTI Block AA9');
  assert.equal(m.fdtCode, 'PARK1.092');
  assert.equal(m.clusterName, 'DE CAJUPUTI');
  assert.equal(m.fatCode, 'B02');
});

test('5. Text-to-Table supports Tab (Excel paste with blank first col), Comma, Semicolon, extra spaces, and mixed case', () => {
  const tsvWithBlankFirstCol = [
    '  Homepass ID  \t  WO NO \t IKR Date \t Customer No \t Customer Name \t Customer Address \t Cluster ID \t Cluster Name \t FAT Code \t Area Name \t Customer Mobile ',
    '\tWO20268269601\t2026-12-08\t1593708\tTjeuw Alvin Felix\tDE CAJUPUTI Block AA9\tPARK1.092\tDE CAJUPUTI\tB02\tTangerang\t08120001122'
  ].join('\n');

  const csvComma = [
    'wo no,ikr date,customer no,customer name,customer address,cluster id,cluster name,fat code,area name,customer mobile',
    'WO20268269601,2026-12-08,1593708,Tjeuw Alvin Felix,DE CAJUPUTI Block AA9,PARK1.092,DE CAJUPUTI,B02,Tangerang,08120001122'
  ].join('\n');

  const csvSemicolon = [
    'WO NO;IKR Date;Customer No;Customer Name;Customer Address;Cluster ID;Cluster Name;FAT Code;Area Name;Customer Telephone',
    'WO20268269601;2026-12-08;1593708;Tjeuw Alvin Felix;DE CAJUPUTI Block AA9;PARK1.092;DE CAJUPUTI;B02;Tangerang;0215556789'
  ].join('\n');

  const resTsv = parseWorkOrderText(tsvWithBlankFirstCol, { importMode: 'new', users: TEST_USERS });
  const resComma = parseWorkOrderText(csvComma, { importMode: 'new', users: TEST_USERS });
  const resSemi = parseWorkOrderText(csvSemicolon, { importMode: 'new', users: TEST_USERS });

  for (const res of [resTsv, resComma, resSemi]) {
    assert.equal(res.sourceProfile, 'myrepublic');
    assert.equal(res.validCount, 1);
    const m = res.parsedRows[0].mapped;
    assert.equal(m.woNumber, 'WO20268269601');
    assert.equal(m.appointmentDate, '2026-12-08');
    assert.equal(m.idCustomer, '1593708');
    assert.equal(m.streetName, 'DE CAJUPUTI Block AA9');
    assert.equal(m.fdtCode, 'PARK1.092');
    assert.equal(m.clusterName, 'DE CAJUPUTI');
    assert.equal(m.fatCode, 'B02');
    assert.equal(m.area, 'Tangerang');
  }
  // Confirm blank first TSV cell stayed empty and did NOT shift WO NO into Homepass ID
  assert.equal(resTsv.parsedRows[0].mapped.homepassDetailId, undefined);
});

test('6. Special rule: Customer No -> idCustomer while Order_MYREP Customer ID stays separate and NEVER substitutes', async () => {
  // Case A: Both present -> Customer No wins; Customer ID ignored/separate
  const rowBoth = {
    'WO NO': 'WO20268269601',
    'IKR Date': '2026-12-08',
    'Customer ID': '8887771',
    'Customer No': '1593708',
    'Customer Name': 'Tjeuw Alvin Felix',
    'Customer Address': 'DE CAJUPUTI Block AA9',
    'Customer Telephone': '0215551122',
    'Cluster ID': 'PARK1.092',
    'Cluster Name': 'DE CAJUPUTI',
    'FAT Code': 'B02',
    'Area Name': 'Tangerang'
  };
  const extractedBoth = extractWhitelistPayloadWithConflicts(rowBoth, { sourceHeaders: Object.keys(rowBoth) });
  assert.equal(extractedBoth.conflicts.length, 0);
  assert.equal(extractedBoth.payload.idCustomer, '1593708');

  // Case B: Customer No blank while Order_MYREP Customer ID populated -> idCustomer MUST remain empty (invalid missing Customer ID)
  const bufBlankCustNo = buildXlsxBufferFromAoA('Order_MYREP', [
    ['WO NO', 'IKR Date', 'Customer ID', 'Customer No', 'Customer Name', 'Customer Address', 'Customer Mobile', 'Cluster ID', 'Cluster Name', 'FAT Code', 'Area Name'],
    ['WO20268269699', '2026-12-08', '8887772', '', 'Pelanggan Tanpa CustNo', 'Jl. Tes 1', '08123456789', 'PARK1.092', 'DE CAJUPUTI', 'B02', 'Tangerang']
  ]);
  const parsedBlank = parseWorkOrderFile(bufBlankCustNo, { importMode: 'new', users: TEST_USERS });
  assert.equal(parsedBlank.parsedRows[0].mapped.idCustomer, undefined);
  assert.equal(parsedBlank.parsedRows[0].isValid, false);
  const custIdInspection = parsedBlank.headerMappingInspection?.find(i => i.sourceHeader === 'Customer ID');
  assert.ok(custIdInspection);
  assert.equal(custIdInspection.mappingStatus, 'unmapped');
  assert.equal(custIdInspection.isSeparateSourceField, true);

  // Case C: Legacy MoraJaws header "Customer ID" WITHOUT Order_MYREP context still maps normally
  const legacySpec = matchWhitelistHeader('Customer ID', {
    sourceHeaders: ['WO Number', 'Customer ID', 'Customer Name', 'Area', 'Contactor Name', 'Date']
  });
  assert.ok(legacySpec);
  assert.equal(legacySpec.canonicalKey, 'idCustomer');
});

test('7. FDT rule: Cluster ID strictly maps to FDT Code and never overwrites or maps to Cluster Name', () => {
  const fdtSpec = matchWhitelistHeader('Cluster ID', {
    sourceHeaders: ['WO NO', 'Cluster ID', 'Cluster Name']
  });
  const clusterSpec = matchWhitelistHeader('Cluster Name', {
    sourceHeaders: ['WO NO', 'Cluster ID', 'Cluster Name']
  });
  assert.equal(fdtSpec?.canonicalKey, 'fdtCode');
  assert.equal(clusterSpec?.canonicalKey, 'clusterName');

  const pipeText = [
    'WO NO | IKR Date | Customer No | Customer Name | Customer Address | Cluster ID | Cluster Name | FAT Code | Area Name | Customer Mobile',
    'WO20268269610 | 2026-12-08 | 1593710 | Andi Wijaya | Jl. Mawar 10 | PARK1.092 | DE CAJUPUTI | B02 | Tangerang | 08129990001'
  ].join('\n');
  const parsed = parseWorkOrderText(pipeText, { importMode: 'new', users: TEST_USERS });
  assert.equal(parsed.parsedRows[0].mapped.fdtCode, 'PARK1.092');
  assert.equal(parsed.parsedRows[0].mapped.clusterName, 'DE CAJUPUTI');
  assert.notEqual(parsed.parsedRows[0].mapped.clusterName, 'PARK1.092');
});

test('8. IKR Date parses ISO, Excel Date object, Excel serial (46364), and DD/MM/YYYY separately from Slot Time, rejecting invalid/empty dates', () => {
  // Excel serial 46364 = 2026-12-08 in Excel 1900 date system
  const buf = buildXlsxBufferWithTypedCells(
    'Order_MYREP',
    ['WO NO', 'IKR Date', 'Slot Time', 'Customer No', 'Customer Name', 'Customer Address', 'Customer Mobile', 'Cluster ID', 'Cluster Name', 'FAT Code', 'Area Name'],
    [
      ['WO20268269611', '2026-12-08', '09:00 - 11:00', '1593711', 'User ISO', 'Jl. 1', '08120001111', 'PARK1.092', 'CL-A', 'B01', 'Tangerang'],
      ['WO20268269612', new Date(Date.UTC(2026, 11, 8, 0, 0, 0)), '11:00 - 13:00', '1593712', 'User DateObj', 'Jl. 2', '08120001112', 'PARK1.092', 'CL-A', 'B01', 'Tangerang'],
      ['WO20268269613', 46364, '13:00 - 15:00', '1593713', 'User Serial', 'Jl. 3', '08120001113', 'PARK1.092', 'CL-A', 'B01', 'Tangerang'],
      ['WO20268269614', '08/12/2026', '15:00 - 17:00', '1593714', 'User DMY', 'Jl. 4', '08120001114', 'PARK1.092', 'CL-A', 'B01', 'Tangerang'],
      ['WO20268269615', '2026-02-31', '09:00 - 11:00', '1593715', 'User InvalidDate', 'Jl. 5', '08120001115', 'PARK1.092', 'CL-A', 'B01', 'Tangerang'],
      ['WO20268269616', '', '09:00 - 11:00', '1593716', 'User EmptyDate', 'Jl. 6', '08120001116', 'PARK1.092', 'CL-A', 'B01', 'Tangerang']
    ],
    { numberFormats: { 2: 'yyyy-mm-dd' } }
  );

  // Also test raw Excel numeric serial when number format is m/d/yy
  const wbExcelRows = parseExcelWorkbook(buf);
  assert.equal(wbExcelRows.length, 6);

  const parsed = parseWorkOrderFile(buf, { importMode: 'new', users: TEST_USERS });
  assert.equal(parsed.validCount, 4);
  assert.equal(parsed.problematicCount, 2);

  for (let i = 0; i < 4; i++) {
    assert.equal(parsed.parsedRows[i].isValid, true);
    assert.equal(parsed.parsedRows[i].mapped.appointmentDate, '2026-12-08');
    assert.equal(parsed.parsedRows[i].mapped.date, '2026-12-08');
    assert.ok(parsed.parsedRows[i].mapped.slotTime);
    assert.equal(parsed.parsedRows[i].mapped.appointmentDate.includes(':'), false);
  }
  assert.equal(parsed.parsedRows[4].isValid, false);
  assert.equal(parsed.parsedRows[5].isValid, false);
});

test('9. Update WO preserves existing populated & protected fields when incoming Order_MYREP cells are blank', async () => {
  const store = createInMemoryImportTestStore({
    users: TEST_USERS,
    contractors: TEST_CONTRACTORS,
    initialWorkOrders: [
      {
        id: 'wo-preserve-1',
        woNumber: 'WO20268269620',
        wo_number: 'WO20268269620',
        idCustomer: '1593720',
        id_customer: '1593720',
        customerName: 'Nama Eksisting Asli',
        customer_name: 'Nama Eksisting Asli',
        customerPhone: '081233344455',
        customer_phone: '081233344455',
        area: 'Jakarta Selatan',
        clusterName: 'Cluster Asli',
        cluster_name: 'Cluster Asli',
        streetName: 'Jl. Asli No. 1',
        street_name: 'Jl. Asli No. 1',
        fdtCode: 'FDT-ASLI-01',
        fdt_code: 'FDT-ASLI-01',
        fatCode: 'FAT-ASLI-01',
        fat_code: 'FAT-ASLI-01',
        slotTime: '09:00 - 11:00',
        slot_time: '09:00 - 11:00',
        installerId: 'inst-andi',
        installer_id: 'inst-andi',
        installerName: 'Andi Saputra',
        installer_name: 'Andi Saputra',
        statusWOInstaller: 'In Progress',
        status_wo_installer: 'In Progress',
        approvalStatus: 'APPROVED',
        approval_status: 'APPROVED',
        technicalReport: { serialNumber: 'SN-KEEP-999' },
        isDeleted: false,
        isArchived: false
      }
    ]
  });

  const pipeUpdate = [
    'WO NO | Customer Address | Cluster Name | FAT Code | Area Name | Installer Name',
    'WO20268269620 | Jl. Baru Diperbarui No. 99 | | | | '
  ].join('\n');
  const parsed = parseWorkOrderText(pipeUpdate, {
    importMode: 'update',
    existingWoNumbers: ['WO20268269620'],
    users: TEST_USERS
  });
  assert.equal(parsed.validCount, 1);

  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-myrep', name: 'Superadmin MoraJaws', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'update', sourceFile: 'update_blank.txt', templateType: 'ORDER_MYREP', totalRows: 1 },
    operator
  );
  await engine.stageJobRows(job.id, [{ rowNumber: 1, raw: parsed.parsedRows[0].raw, mapped: parsed.parsedRows[0].mapped }]);
  const done = await engine.processNextBatch(job.id, operator);
  assert.equal(done.job.updatedRows, 1);

  const rec = store.workOrdersMap.get('wo20268269620');
  assert.equal(rec.street_name, 'Jl. Baru Diperbarui No. 99');
  // Blank incoming values must NOT clear existing fields
  assert.equal(rec.cluster_name, 'Cluster Asli');
  assert.equal(rec.fat_code, 'FAT-ASLI-01');
  assert.equal(rec.area, 'Jakarta Selatan');
  assert.equal(rec.installer_name, 'Andi Saputra');
  // Protected operational & approval fields remain untouched
  assert.equal(rec.status_wo_installer, 'In Progress');
  assert.equal(rec.approvalStatus || rec.approval_status, 'APPROVED');
  assert.deepEqual(rec.technicalReport, { serialNumber: 'SN-KEEP-999' });
});

test('10. Installer Name is excluded from processed fields on Import WO Baru and optional on Update WO', () => {
  const input = [
    'WO NO | IKR Date | Customer No | Customer Name | Customer Address | Cluster ID | Cluster Name | FAT Code | Area Name | Customer Mobile | Installer Name',
    'WO20268269630 | 2026-12-08 | 1593730 | Budi | Jl. Tes 30 | PARK1.092 | DE CAJUPUTI | B02 | Tangerang | 08121112223 | Andi Saputra'
  ].join('\n');

  const newRes = parseWorkOrderText(input, { importMode: 'new', users: TEST_USERS });
  const newInst = newRes.headerMappingInspection?.find(i => i.sourceHeader === 'Installer Name');
  assert.ok(newInst);
  assert.equal(newInst.mappingStatus, 'unmapped');
  assert.equal(newInst.isIgnoredInMode, true);
  assert.equal(newRes.parsedRows[0].mapped.installerName, undefined);

  const updRes = parseWorkOrderText(input, {
    importMode: 'update',
    existingWoNumbers: ['WO20268269630'],
    users: TEST_USERS
  });
  const updInst = updRes.headerMappingInspection?.find(i => i.sourceHeader === 'Installer Name');
  assert.ok(updInst);
  assert.equal(updInst.mappingStatus, 'mapped');
  assert.equal(updRes.parsedRows[0].mapped.installerName, 'Andi Saputra');
});

test('11. Update WO with unknown WO NO creates ZERO new work orders and marks row failed cleanly', async () => {
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  assert.equal(store.workOrdersMap.size, 0);

  const pipeUnknown = [
    'WO NO | Customer Address | Cluster ID',
    'WO20269999999 | Jl. Tidak Ada | PARK9.999'
  ].join('\n');
  const parsed = parseWorkOrderText(pipeUnknown, {
    importMode: 'update',
    existingWoNumbers: [],
    users: TEST_USERS
  });
  assert.equal(parsed.notFoundCount, 1);
  assert.equal(parsed.validCount, 0);
  assert.equal(parsed.parsedRows[0].statusType, 'WO TIDAK DITEMUKAN');

  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-myrep', name: 'Superadmin MoraJaws', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'update', sourceFile: 'unknown_update.txt', templateType: 'ORDER_MYREP', totalRows: 1 },
    operator
  );
  const staged = await engine.stageJobRows(job.id, [
    { rowNumber: 1, raw: parsed.parsedRows[0].raw, mapped: parsed.parsedRows[0].mapped }
  ]);
  assert.equal(staged.invalidCount, 1);

  const res = await engine.processNextBatch(job.id, operator);
  assert.equal(res.job.successfulRows, 0);
  assert.equal(res.job.updatedRows, 0);
  assert.equal(store.workOrdersMap.size, 0, 'Update WO tidak boleh membuat WO baru');
});

test('12. Conflicting mapped headers are detected, block execution cleanly, and consistent duplicate headers pass', async () => {
  // Case A: Conflicting WO NO vs WO Number AND Cluster ID vs FDT Code
  const conflictCsv = [
    'WO NO,WO Number,IKR Date,Customer No,Customer Name,Customer Address,Customer Mobile,Cluster ID,FDT Code,Cluster Name,FAT Code,Area Name',
    'WO20268269640,WO20268269999,2026-12-08,1593740,Pelanggan Konflik,Jl. Konflik,08127778889,PARK1.092,FDT-LAIN,DE CAJUPUTI,B02,Tangerang'
  ].join('\n');

  const parsedConflict = parseWorkOrderText(conflictCsv, { importMode: 'new', users: TEST_USERS });
  assert.equal(parsedConflict.hasMappingConflicts, true);
  assert.ok((parsedConflict.mappingConflicts?.length || 0) >= 2);
  assert.equal(parsedConflict.parsedRows[0].isValid, false);
  const conflictHeaders = parsedConflict.headerMappingInspection?.filter(i => i.mappingStatus === 'conflict') || [];
  assert.ok(conflictHeaders.length >= 2);

  // Preview API rejects / reports conflict with zero DB writes
  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  const engine = new EnterpriseImportEngine(store);
  const preview = await engine.previewImportMerge(
    parsedConflict.parsedRows.map((r, i) => ({ rowNumber: i + 1, raw: r.raw, mapped: r.mapped, isValid: r.isValid })),
    [],
    'new'
  );
  assert.equal(preview.hasMappingConflicts, true);
  assert.ok((preview.conflictCount || 0) >= 1);

  // Backend stageJobRows MUST reject conflicting raw payload with MAPPING_CONFLICT and never commit to workOrdersMap
  const operator = { id: 'sa-myrep', name: 'Superadmin MoraJaws', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'new', sourceFile: 'conflict.csv', templateType: 'ORDER_MYREP', totalRows: 1 },
    operator
  );
  const staged = await engine.stageJobRows(job.id, [
    { rowNumber: 1, raw: parsedConflict.parsedRows[0].raw, mapped: parsedConflict.parsedRows[0].mapped }
  ]);
  assert.equal(staged.invalidCount, 1);
  const proc = await engine.processNextBatch(job.id, operator);
  assert.equal(proc.job.successfulRows, 0);
  assert.equal(store.workOrdersMap.size, 0);

  // Case B: Identical values across aliased duplicate headers -> NO conflict
  const consistentCsv = [
    'WO NO,WO Number,IKR Date,Customer No,Customer Name,Customer Address,Customer Mobile,Cluster ID,FDT Code,Cluster Name,FAT Code,Area Name',
    'WO20268269641,WO20268269641,2026-12-08,1593741,Pelanggan Konsisten,Jl. Konsisten,08127778890,PARK1.092,PARK1.092,DE CAJUPUTI,B02,Tangerang'
  ].join('\n');
  const parsedConsistent = parseWorkOrderText(consistentCsv, { importMode: 'new', users: TEST_USERS });
  assert.equal(parsedConsistent.hasMappingConflicts, false);
  assert.equal(parsedConsistent.validCount, 1);
});

test('13. Header normalization handles whitespace, casing, underscores, and hyphens identically across Excel & Text-to-Table', () => {
  const messyHeaders = [
    '  wo_no ',
    'IKR-Date',
    '  Customer   No ',
    'customer_name',
    'Customer---Address',
    'Cluster_ID',
    'CLUSTER   NAME',
    'fat-code',
    'Area_Name',
    'Homepass-ID',
    'Slot_Time',
    'Customer   Telephone',
    'CUSTOMER_MOBILE'
  ];
  const rowValues = [
    'WO20268269650',
    '2026-12-08',
    '1593750',
    'Normalisasi Test',
    'Jl. Normalisasi 50',
    'PARK1.092',
    'DE CAJUPUTI',
    'B02',
    'Tangerang',
    'HP-50',
    '09:00 - 11:00',
    '0215550050',
    '08125550050'
  ];

  const buf = buildXlsxBufferFromAoA('Order_MYREP', [messyHeaders, rowValues]);
  const excelRes = parseWorkOrderFile(buf, { importMode: 'new', users: TEST_USERS });
  const textRes = parseWorkOrderText([messyHeaders.join(' | '), rowValues.join(' | ')].join('\n'), {
    importMode: 'new',
    users: TEST_USERS
  });

  assert.equal(excelRes.validCount, 1);
  assert.equal(textRes.validCount, 1);

  for (const key of [
    'woNumber',
    'appointmentDate',
    'idCustomer',
    'customerName',
    'streetName',
    'fdtCode',
    'clusterName',
    'fatCode',
    'area',
    'homepassDetailId',
    'slotTime',
    'customerPhone',
    'customerContact2'
  ] as const) {
    assert.equal(excelRes.parsedRows[0].mapped[key], textRes.parsedRows[0].mapped[key]);
  }
});

test('14. Unrecognized extra Order_MYREP columns remain unmapped and are never persisted operationally', async () => {
  const buf = buildXlsxBufferFromAoA('Order_MYREP', [
    [
      'WO NO',
      'IKR Date',
      'Customer No',
      'Customer Name',
      'Customer Address',
      'Customer Mobile',
      'Cluster ID',
      'Cluster Name',
      'FAT Code',
      'Area Name',
      'SO Number',
      'Package Name',
      'Sales Channel',
      'Create Date'
    ],
    [
      'WO20268269660',
      '2026-12-08',
      '1593760',
      'Pelanggan Extra',
      'Jl. Extra 60',
      '081260006000',
      'PARK1.092',
      'DE CAJUPUTI',
      'B02',
      'Tangerang',
      'SO-9999',
      'Jetstream 250Mbps',
      'Direct Sales',
      '2026-12-01'
    ]
  ]);

  const parsed = parseWorkOrderFile(buf, { importMode: 'new', users: TEST_USERS });
  assert.equal(parsed.validCount, 1);
  assert.ok(parsed.unrecognizedHeaders.includes('SO Number'));
  assert.ok(parsed.unrecognizedHeaders.includes('Package Name'));

  const soInspection = parsed.headerMappingInspection?.find(i => i.sourceHeader === 'SO Number');
  assert.equal(soInspection?.mappingStatus, 'unmapped');

  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  const engine = new EnterpriseImportEngine(store);
  const operator = { id: 'sa-myrep', name: 'Superadmin MoraJaws', role: 'super_admin' };
  const job = await engine.createImportJob(
    { importMode: 'new', sourceFile: 'extra_cols.xlsx', templateType: 'ORDER_MYREP', totalRows: 1 },
    operator
  );
  await engine.stageJobRows(job.id, [{ rowNumber: 1, raw: parsed.parsedRows[0].raw, mapped: parsed.parsedRows[0].mapped }]);
  await engine.processNextBatch(job.id, operator);

  const saved = store.workOrdersMap.get('wo20268269660');
  assert.ok(saved);
  assert.equal((saved as any).so_number, undefined);
  assert.equal((saved.payload as any)?.['SO Number'], undefined);
  assert.equal((saved.payload as any)?.additionalFields?.['Package Name'], undefined);
});

test('15. Preview Modal inspection & pre-execution checks verify status badges, sample values, and zero DB side effects', async () => {
  const input = [
    'WO NO | IKR Date | Customer ID | Customer No | Customer Name | Customer Address | Cluster ID | Cluster Name | FAT Code | Area Name | Customer Mobile | Installer Name | Extra Col',
    'WO20268269670 | 2026-12-08 | 7770001 | 1593770 | Preview User | Jl. Preview 70 | PARK1.092 | DE CAJUPUTI | B02 | Tangerang | 081270007000 | Andi Saputra | ValExtra'
  ].join('\n');

  const parsedNew = parseWorkOrderText(input, { importMode: 'new', users: TEST_USERS });
  const inspection = parsedNew.headerMappingInspection || [];
  assert.equal(inspection.length, 13);

  const woNoItem = inspection.find(i => i.sourceHeader === 'WO NO');
  assert.equal(woNoItem?.targetFieldLabel, 'WO Number');
  assert.equal(woNoItem?.mappingStatus, 'mapped');
  assert.equal(woNoItem?.sampleValue, 'WO20268269670');

  const custIdItem = inspection.find(i => i.sourceHeader === 'Customer ID');
  assert.equal(custIdItem?.mappingStatus, 'unmapped');
  assert.equal(custIdItem?.isSeparateSourceField, true);

  const installerNewItem = inspection.find(i => i.sourceHeader === 'Installer Name');
  assert.equal(installerNewItem?.mappingStatus, 'unmapped');
  assert.equal(installerNewItem?.isIgnoredInMode, true);

  const store = createInMemoryImportTestStore({ users: TEST_USERS, contractors: TEST_CONTRACTORS });
  const engine = new EnterpriseImportEngine(store);
  const preview = await engine.previewImportMerge(
    parsedNew.parsedRows.map((r, i) => ({
      rowNumber: i + 1,
      woNumber: r.mapped.woNumber,
      idCustomer: r.mapped.idCustomer,
      raw: r.raw,
      mapped: r.mapped,
      isValid: r.isValid,
      isDuplicate: r.isDuplicate
    })),
    parsedNew.ignoredHeaders || [],
    'new'
  );

  assert.equal(preview.sourceProfile, 'myrepublic');
  assert.equal(preview.hasMappingConflicts, false);
  assert.equal(preview.willCreateCount, 1);
  assert.equal(store.workOrdersMap.size, 0, 'Preview tidak boleh menulis ke database');

  // Verify buildCustomerMergePreviewStats directly detects conflict when raw has conflict
  const directPreviewConflict = buildCustomerMergePreviewStats({
    rows: [
      {
        rowNumber: 1,
        raw: {
          'WO NO': 'WO20268269671',
          'WO Number': 'WO20268269999',
          'Customer No': '1593771'
        },
        mapped: { woNumber: 'WO20268269671', idCustomer: '1593771' }
      }
    ],
    existingRecords: [],
    importMode: 'new'
  });
  assert.equal(directPreviewConflict.hasMappingConflicts, true);
  assert.equal(directPreviewConflict.willCreateCount, 0);
});
