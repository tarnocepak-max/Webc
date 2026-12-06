import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_IMPORT_WHITELIST,
  analyzeImportHeaders,
  extractWhitelistPayloadFromObject,
  computeNonDestructiveCustomerMerge,
  buildCustomerMergePreviewStats,
  extractFullViewWhitelistSections,
  isEmptyImportValue
} from '../src/services/importWhitelistCore.ts';
import { processRawImportWithEngine } from '../src/services/woFieldMappingEngine.ts';
import { parseWorkOrderText } from '../src/services/textToTableParser.ts';
import {
  EnterpriseImportEngine,
  createInMemoryImportTestStore
} from './importJobService.ts';

test('Strict 22-Header Whitelist enforces uniqueness, aliases, duplicate headers, blank headers, and ignores 50-col extras', () => {
  assert.equal(ALLOWED_IMPORT_WHITELIST.length, 22);
  const fdtSpecs = ALLOWED_IMPORT_WHITELIST.filter(f => f.header === 'FDT Code');
  const fatSpecs = ALLOWED_IMPORT_WHITELIST.filter(f => f.header === 'FAT Code');
  assert.equal(fdtSpecs.length, 1);
  assert.equal(fatSpecs.length, 1);

  const official22 = ALLOWED_IMPORT_WHITELIST.map(f => f.header);
  const extra28 = Array.from({ length: 28 }, (_, i) => `Custom_Extra_${i + 1}`);
  const headers50 = [
    '  date ',
    'ID Customer',
    'WO Number',
    'Customer Name',
    'Customer Phone',
    'Customer Phone2',
    'Customer Phone3',
    'Contactor Name',
    'Area',
    'Slot Time',
    'Street Name',
    'Street Alternatif',
    'Cluster Name',
    'FDT Code',
    'FAT Code',
    'Ticket Category',
    'Date Report Agent',
    'Status WO Agent',
    'Installation Type', // alias of Instalation Type
    'Homepass Type',
    'Homepass ID',
    'OLT Code',
    ...extra28
  ];
  assert.equal(headers50.length, 50);

  const analysis = analyzeImportHeaders(headers50);
  assert.equal(analysis.allowedColumns.filter(c => !c.isDuplicateColumn).length, 22);
  assert.equal(analysis.ignoredHeaders.length, 28);
  assert.deepEqual(analysis.ignoredHeaders, extra28);
  assert.equal(analysis.duplicateHeaders.length, 0);

  // Verify official list order is preserved
  assert.equal(official22[13], 'FDT Code');
  assert.equal(official22[14], 'FAT Code');

  // Verify duplicate header & blank header handling + first non-empty preservation + zero leading-zero loss
  const tsvInput = [
    [
      'WO Number',
      'ID Customer',
      'Customer Name',
      'Customer Phone',
      'Customer Phone', // duplicate header
      '', // blank header
      'Secret Internal Field', // outside whitelist
      'Area',
      'Cluster Name',
      'Street Name',
      'FDT Code',
      'FAT Code',
      'Contactor Name',
      'Date',
      'Homepass ID',
      'OLT Code',
      'Instalation Type'
    ].join('\t'),
    [
      'WO-2026-0001',
      '0012345',
      'Siti Aminah',
      '', // first phone cell empty -> duplicate column second cell should fill
      '081200001234',
      'blank-col-val',
      'SHOULD_NOT_BE_STORED',
      'Jakarta Timur',
      'Cluster Anggrek',
      'Jl. Anggrek No. 8',
      'FDT-JT-01',
      'FAT-JT-01-A',
      'PT Mitra Fiber',
      '2026-11-29',
      '0',
      'OLT-JT-09',
      'Aerial FTTH'
    ].join('\t')
  ].join('\n');

  const parsed = parseWorkOrderText(tsvInput);
  assert.equal(parsed.parsedRows.length, 1);
  const row = parsed.parsedRows[0];
  assert.equal(row.mapped.woNumber, 'WO-2026-0001');
  assert.equal(row.mapped.idCustomer, '0012345'); // leading zeros preserved
  assert.equal(row.mapped.customerPhone, '081200001234'); // duplicate col fallback
  assert.equal(row.mapped.homepassDetailId, '0'); // zero value preserved
  assert.equal(row.mapped.oltCode, 'OLT-JT-09');
  assert.equal(row.mapped.installationType, 'Aerial FTTH');
  assert.deepEqual(row.mapped.additionalFields, {});
  assert.deepEqual(row.mapped.unmappedHeaders, []);
  assert.ok(row.ignoredColumns?.includes('Secret Internal Field'));
  assert.ok(parsed.ignoredHeaders?.includes('Secret Internal Field'));
  assert.ok(parsed.duplicateHeaders?.includes('Customer Phone'));

  // Engine sanitization rejects any extra keys outside whitelist
  const engineRes = processRawImportWithEngine(
    [
      {
        'WO Number': 'WO-50COL-01',
        'ID Customer': '7654321',
        'Customer Name': 'Budi',
        'Customer Phone': '08123456789',
        'Contactor Name': 'PT Alpha',
        'Area': 'Bogor',
        'Cluster Name': 'Cluster A',
        'Street Name': 'Jl. Mawar 1',
        'FDT Code': 'FDT-01',
        'FAT Code': 'FAT-01',
        'Date': '2026-11-29',
        'Extra_Secret_Col': 'NEVER_SAVE_ME',
        'Remarks Agent': 'Outside whitelist'
      }
    ],
    new Set<string>()
  );
  assert.equal(engineRes.parsedRows.length, 1);
  assert.deepEqual(engineRes.parsedRows[0].mapped.additionalFields, {});
  assert.deepEqual(engineRes.parsedRows[0].mapped.unmappedHeaders, []);
  assert.deepEqual(engineRes.parsedRows[0].ignoredColumns, ['Extra_Secret_Col', 'Remarks Agent']);
  assert.equal((engineRes.parsedRows[0].mapped as any).remarksAgent, undefined);
  assert.equal((engineRes.parsedRows[0].mapped as any).Extra_Secret_Col, undefined);
});

test('ID Customer Non-Destructive Merge preserves existing non-empty fields, fills empty fields, protects status/assignments, and ignores soft-deleted/archived WOs', async () => {
  const existing = {
    id: 'wo-rec-1',
    wo_number: 'WO-CUST-100',
    id_customer: '7778889',
    customer_id: '7778889',
    customer_name: 'Andi Existing',
    customer_phone: '081111111111',
    customer_contact2: '',
    customer_contact3: null,
    area: 'Jakarta Selatan',
    cluster_name: 'Cluster Existing',
    street_name: 'Jl. Existing 1',
    street_alternatif: '-',
    fdt_code: 'FDT-OLD',
    fat_code: '',
    olt_code: 'null',
    homepass_id: undefined,
    homepass_type: '0',
    installation_type: 'Underground',
    status_wo_installer: 'Checked-In',
    approval_status: 'BUTUH APPROVAL',
    installer_name: 'Teknisi A',
    installer_user_id: 'inst-001',
    is_deleted: false,
    is_archived: false
  };

  const incoming = extractWhitelistPayloadFromObject({
    'WO Number': 'WO-CUST-999', // must NOT overwrite existing.wo_number
    'ID Customer': '7778889',
    'Customer Name': 'SHOULD NOT OVERWRITE',
    'Customer Phone': '', // empty must NOT wipe existing
    'Customer Phone2': '082222222222', // empty -> FILL
    'Customer Phone3': '083333333333', // null -> FILL
    'Street Alternatif': 'Patokan Masjid', // '-' -> FILL
    'FAT Code': 'FAT-NEW-01', // '' -> FILL
    'OLT Code': 'OLT-NEW-01', // 'null' -> FILL
    'Homepass ID': '0', // undefined -> FILL with '0'
    'Homepass Type': 'Apartment', // existing is '0' (non-empty!) -> PRESERVE '0'
    'Contactor Name': 'PT Mitra Baru',
    'Status WO Installer': 'Completed', // protected -> never touched
    'Installer Name': 'Hacker Teknisi' // protected -> never touched
  });

  const mergeRes = computeNonDestructiveCustomerMerge(existing, incoming);
  assert.equal(mergeRes.camelPatch.customerContact2, '082222222222');
  assert.equal(mergeRes.camelPatch.customerContact3, '083333333333');
  assert.equal(mergeRes.camelPatch.streetAlternatif, 'Patokan Masjid');
  assert.equal(mergeRes.camelPatch.fatCode, 'FAT-NEW-01');
  assert.equal(mergeRes.camelPatch.oltCode, 'OLT-NEW-01');
  assert.equal(mergeRes.camelPatch.homepassDetailId, '0');
  assert.equal(mergeRes.camelPatch.contactorName, 'PT Mitra Baru');

  // Existing non-empty fields MUST NOT be in patch
  assert.equal(mergeRes.camelPatch.customerName, undefined);
  assert.equal(mergeRes.camelPatch.customerPhone, undefined);
  assert.equal(mergeRes.camelPatch.homepassType, undefined);
  assert.equal(mergeRes.camelPatch.woNumber, undefined);
  assert.equal(mergeRes.postgresPatch.wo_number, undefined);
  assert.equal(mergeRes.postgresPatch.status_wo_installer, undefined);
  assert.equal(mergeRes.postgresPatch.installer_name, undefined);

  // Full store integration test: multiple active WOs with same ID Customer remain distinct WOs & receive empty-field backfill,
  // while soft-deleted/archived WOs with same ID Customer remain completely untouched.
  const store = createInMemoryImportTestStore();
  const operator = { id: 'sa-1', name: 'Superadmin', role: 'super_admin' };

  store.workOrdersMap.set('wo-cust-a1', {
    id: 'wo-cust-a1',
    wo_number: 'WO-CUST-A1',
    id_customer: '7778889',
    customer_id: '7778889',
    customer_name: 'Nama Lama A1',
    customer_phone: '081111111111',
    customer_contact2: '',
    area: 'Jakarta Selatan',
    cluster_name: 'Cluster Lama',
    street_name: 'Jl. Lama 1',
    fdt_code: 'FDT-1',
    fat_code: 'FAT-1',
    olt_code: '',
    contractor_name: 'PT A',
    contactor_name: 'PT A',
    status_wo_installer: 'Checked-In',
    installer_user_id: 'inst-99',
    installer_name: 'Teknisi Tetap',
    is_deleted: false,
    is_archived: false
  });
  store.workOrdersMap.set('wo-cust-a2', {
    id: 'wo-cust-a2',
    wo_number: 'WO-CUST-A2',
    id_customer: '7778889',
    customer_id: '7778889',
    customer_name: 'Nama Lama A2',
    customer_phone: '',
    customer_contact2: '',
    area: 'Jakarta Selatan',
    cluster_name: 'Cluster Lama',
    street_name: 'Jl. Lama 2',
    fdt_code: 'FDT-2',
    fat_code: 'FAT-2',
    olt_code: 'OLT-2-KEEP',
    contractor_name: 'PT A',
    contactor_name: 'PT A',
    is_deleted: false,
    is_archived: false
  });
  store.workOrdersMap.set('wo-cust-deleted', {
    id: 'wo-cust-deleted',
    wo_number: 'WO-CUST-DELETED',
    id_customer: '7778889',
    customer_id: '7778889',
    olt_code: '',
    is_deleted: true,
    is_archived: false
  });
  store.workOrdersMap.set('wo-cust-archived', {
    id: 'wo-cust-archived',
    wo_number: 'WO-CUST-ARCHIVED',
    id_customer: '7778889',
    customer_id: '7778889',
    olt_code: '',
    is_deleted: false,
    is_archived: true
  });

  const engine = new EnterpriseImportEngine(store);

  // Read-only preview MUST NOT modify database state
  const preview = await engine.previewImportMerge(
    [
      {
        rowNumber: 1,
        mapped: {
          woNumber: 'WO-CUST-A3',
          idCustomer: '7778889',
          customerName: 'Nama Baru A3',
          customerPhone: '089999999999',
          customerContact2: '082222222222',
          area: 'Jakarta Pusat',
          clusterName: 'Cluster Baru',
          streetName: 'Jl. Baru 3',
          fdtCode: 'FDT-3',
          fatCode: 'FAT-3',
          oltCode: 'OLT-NEW',
          contactorName: 'PT A',
          appointmentDate: '2026-11-29'
        }
      }
    ],
    ['Ignored Col 1', 'Ignored Col 2']
  );
  assert.equal(preview.matchedCustomerIdCount, 1);
  assert.equal(preview.matchedWoCount, 0); // WO-CUST-A3 is a new WO number
  assert.equal(preview.rowDetails?.[0]?.matchedExistingCustomerCount, 2); // Only A1 & A2 (deleted/archived excluded!)
  assert.ok(preview.fieldsToFillCount >= 3);
  assert.ok(preview.unchangedPopulatedFieldsCount >= 1);
  assert.equal(preview.ignoredHeadersCount, 2);
  // Zero writes from preview
  assert.equal(store.workOrdersMap.get('wo-cust-a1')?.olt_code, '');
  assert.equal(store.workOrdersMap.has('wo-cust-a3'), false);

  // Execute actual import
  const job = await engine.createImportJob(
    { sourceFile: 'merge_test.xlsx', totalRows: 1, batchSize: 25, duplicatePolicy: 'skip' },
    operator
  );
  await engine.stageJobRows(job.id, [
    {
      rowNumber: 1,
      mapped: {
        woNumber: 'WO-CUST-A3',
        idCustomer: '7778889',
        customerName: 'Nama Baru A3',
        customerPhone: '089999999999',
        customerContact2: '082222222222',
        area: 'Jakarta Pusat',
        clusterName: 'Cluster Baru',
        streetName: 'Jl. Baru 3',
        fdtCode: 'FDT-3',
        fatCode: 'FAT-3',
        oltCode: 'OLT-NEW',
        contactorName: 'PT A',
        appointmentDate: '2026-11-29',
        extraBadField: 'IGNORE_THIS'
      } as any
    }
  ]);
  const res = await engine.processNextBatch(job.id, operator);
  assert.equal(res.job.successfulRows, 1);

  // Separate WOs A1, A2, A3 all exist distinctly
  const a1 = store.workOrdersMap.get('wo-cust-a1')!;
  const a2 = store.workOrdersMap.get('wo-cust-a2')!;
  const a3 = store.workOrdersMap.get('wo-cust-a3')!;
  assert.ok(a1 && a2 && a3);
  assert.equal(a1.wo_number, 'WO-CUST-A1');
  assert.equal(a2.wo_number, 'WO-CUST-A2');
  assert.equal(a3.wo_number, 'WO-CUST-A3');

  // Empty fields filled, existing non-empty fields preserved, operational status untouched
  assert.equal(a1.customer_name, 'Nama Lama A1');
  assert.equal(a1.customer_phone, '081111111111');
  assert.equal(a1.customer_contact2, '082222222222');
  assert.equal(a1.olt_code, 'OLT-NEW');
  assert.equal(a1.status_wo_installer, 'Checked-In');
  assert.equal(a1.installer_name, 'Teknisi Tetap');

  assert.equal(a2.customer_phone, '089999999999');
  assert.equal(a2.customer_contact2, '082222222222');
  assert.equal(a2.olt_code, 'OLT-2-KEEP'); // Existing kept!

  // Soft-deleted and archived records remain completely untouched
  assert.equal(store.workOrdersMap.get('wo-cust-deleted')?.olt_code, '');
  assert.equal(store.workOrdersMap.get('wo-cust-archived')?.olt_code, '');
});

test('Ticket Full View Whitelist Sections group all 22 fields cleanly, hide empty fields/placeholders, and omit empty sections', () => {
  const populatedSections = extractFullViewWhitelistSections(
    {
      appointmentDate: '2026-11-29',
      idCustomer: '7399350',
      woNumber: 'WO20267399350',
      customerName: 'Budi Santoso',
      customerPhone: '081299885566',
      customerContact2: '081299885577',
      customerContact3: '081299885588',
      contactorName: 'PT Mitra Solusi',
      area: 'Jakarta Selatan',
      slotTime: '09:00 - 11:00 WIB',
      streetName: 'Jl. Kenanga No. 15',
      streetAlternatif: 'Sebelah Apotek',
      clusterName: 'Grand Melati',
      fdtCode: 'FDT-JS-015',
      fatCode: 'FAT-JS-015-02',
      ticketCategory: 'New Installation FTTH',
      ticketDate: '2026-11-28',
      statusWOAgent: 'Pending',
      installationType: 'Aerial FTTH',
      homepassType: 'Residence',
      homepassDetailId: '0',
      oltCode: 'OLT-JKS-01'
    },
    { formatDate: d => `FMT:${d}` }
  );

  assert.equal(populatedSections.length, 4);
  const allRenderedFields = populatedSections.flatMap(s => s.fields);
  assert.equal(allRenderedFields.length, 22);
  assert.equal(new Set(allRenderedFields.map(i => i.label)).size, 22); // zero duplicate labels
  assert.equal(new Set(allRenderedFields.map(i => i.canonicalKey)).size, 22); // zero duplicate canonical keys
  assert.ok(allRenderedFields.some(i => i.label === 'Homepass ID' && i.value === '0'));
  assert.ok(allRenderedFields.some(i => i.label === 'Date' && i.value === 'FMT:2026-11-29'));

  // Sparse ticket with empty/placeholder values omits empty fields and omits empty Network section completely
  const sparseSections = extractFullViewWhitelistSections({
    woNumber: 'WO-SPARSE-01',
    idCustomer: 'null',
    customerName: 'Siti',
    customerPhone: '-',
    area: 'Bandung',
    fdtCode: '',
    fatCode: 'undefined',
    oltCode: '   '
  });

  assert.ok(!sparseSections.some(s => s.key === 'jaringan'));
  const sparseItems = sparseSections.flatMap(s => s.fields);
  assert.deepEqual(
    sparseItems.map(i => i.canonicalKey),
    ['customerName', 'area', 'woNumber']
  );
  assert.equal(isEmptyImportValue('0'), false);
  assert.equal(isEmptyImportValue('-'), true);
  assert.equal(isEmptyImportValue('null'), true);

  // Also test buildCustomerMergePreviewStats directly
  const stats = buildCustomerMergePreviewStats({
    rows: [
      {
        rowNumber: 1,
        woNumber: 'WO-NEW',
        idCustomer: '1234567',
        mapped: { woNumber: 'WO-NEW', idCustomer: '1234567', oltCode: 'OLT-X', area: 'NEW_AREA' }
      }
    ],
    existingRecords: [
      { woNumber: 'WO-OLD', idCustomer: '1234567', area: 'KEEP_AREA', oltCode: '', isDeleted: false, isArchived: false }
    ],
    ignoredHeaders: ['Extra 1']
  });
  assert.equal(stats.matchedCustomerIdCount, 1);
  assert.equal(stats.matchedWoCount, 0);
  assert.equal(stats.rowDetails?.[0]?.matchedExistingCustomerCount, 1);
  assert.equal(stats.fieldsToFillCount, 1);
  assert.equal(stats.unchangedPopulatedFieldsCount, 3);
  assert.equal(stats.ignoredHeadersCount, 1);
});
