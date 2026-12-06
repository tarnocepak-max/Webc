import type { Ticket } from '../types/index.ts';

export type WhitelistCanonicalKey =
  | 'date'
  | 'idCustomer'
  | 'woNumber'
  | 'customerName'
  | 'customerPhone'
  | 'customerContact2'
  | 'customerContact3'
  | 'contactorName'
  | 'area'
  | 'slotTime'
  | 'streetName'
  | 'streetAlternatif'
  | 'clusterName'
  | 'fdtCode'
  | 'fatCode'
  | 'ticketCategory'
  | 'ticketDate'
  | 'statusWOAgent'
  | 'installationType'
  | 'homepassType'
  | 'homepassDetailId'
  | 'oltCode';

export interface WhitelistHeaderSpec {
  order: number;
  header: string;
  canonicalKey: WhitelistCanonicalKey;
  ticketKeys: readonly string[];
  dbColumns: readonly string[];
  aliases: readonly string[];
  section: 'pelanggan' | 'lokasi' | 'jaringan' | 'wo';
  mono?: boolean;
  preserveLeadingZeros?: boolean;
}

/**
 * STRICT 22-HEADER WHITELIST — ALLOWED IMPORT FIELDS
 * Note: FDT Code and FAT Code appear exactly once each (zero duplicates).
 */
export const ALLOWED_IMPORT_WHITELIST: readonly WhitelistHeaderSpec[] = [
  {
    order: 1,
    header: 'Date',
    canonicalKey: 'date',
    ticketKeys: ['date', 'appointmentDate'],
    dbColumns: ['date', 'appointment_date'],
    aliases: ['date', 'appointment date', 'appointment_date', 'tanggal', 'tgl appointment', 'visit date', 'schedule date'],
    section: 'wo',
    mono: true
  },
  {
    order: 2,
    header: 'ID Customer',
    canonicalKey: 'idCustomer',
    ticketKeys: ['idCustomer', 'customerId'],
    dbColumns: ['id_customer', 'customer_id'],
    aliases: ['id customer', 'customer id', 'id_customer', 'customer_id', 'customerid', 'idcustomer', 'cust id', 'no pelanggan', 'id pelanggan'],
    section: 'pelanggan',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 3,
    header: 'WO Number',
    canonicalKey: 'woNumber',
    ticketKeys: ['woNumber', 'workOrderNumber'],
    dbColumns: ['wo_number', 'work_order_number'],
    aliases: ['wo number', 'work order number', 'wo_number', 'work_order_number', 'wonumber', 'no wo', 'nomor wo', 'no. wo', 'wo id'],
    section: 'wo',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 4,
    header: 'Customer Name',
    canonicalKey: 'customerName',
    ticketKeys: ['customerName', 'endUserName'],
    dbColumns: ['customer_name', 'end_user_name'],
    aliases: ['customer name', 'end user name', 'customer_name', 'end_user_name', 'customername', 'nama customer', 'nama pelanggan', 'nama'],
    section: 'pelanggan'
  },
  {
    order: 5,
    header: 'Customer Phone',
    canonicalKey: 'customerPhone',
    ticketKeys: ['customerPhone', 'customerContact1'],
    dbColumns: ['customer_phone', 'customer_contact1'],
    aliases: ['customer phone', 'customer phone 1', 'customer phone1', 'customer contact 1', 'customer_phone', 'customer_contact1', 'customerphone', 'no hp', 'no telp', 'nomor telepon', 'telepon', 'phone', 'mobile'],
    section: 'pelanggan',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 6,
    header: 'Customer Phone2',
    canonicalKey: 'customerContact2',
    ticketKeys: ['customerContact2'],
    dbColumns: ['customer_contact2'],
    aliases: ['customer phone2', 'customer phone 2', 'customer contact 2', 'customer_phone2', 'customer_phone_2', 'customer_contact2', 'customerphone2', 'no hp 2', 'no telp 2', 'phone 2', 'phone2'],
    section: 'pelanggan',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 7,
    header: 'Customer Phone3',
    canonicalKey: 'customerContact3',
    ticketKeys: ['customerContact3'],
    dbColumns: ['customer_contact3'],
    aliases: ['customer phone3', 'customer phone 3', 'customer contact 3', 'customer_phone3', 'customer_phone_3', 'customer_contact3', 'customerphone3', 'no hp 3', 'no telp 3', 'phone 3', 'phone3'],
    section: 'pelanggan',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 8,
    header: 'Contactor Name',
    canonicalKey: 'contactorName',
    ticketKeys: ['contactorName', 'contractorName'],
    dbColumns: ['contactor_name', 'contractor_name'],
    aliases: ['contactor name', 'contractor name', 'contactor_name', 'contractor_name', 'contactorname', 'contractorname', 'contractor', 'contactor', 'nama kontraktor', 'kategori kontraktor', 'kategori vendor', 'kategori mitra', 'vendor', 'mitra', 'kontraktor'],
    section: 'wo'
  },
  {
    order: 9,
    header: 'Area',
    canonicalKey: 'area',
    ticketKeys: ['area'],
    dbColumns: ['area'],
    aliases: ['area', 'wilayah', 'regional', 'region', 'kota', 'city', 'zone'],
    section: 'lokasi'
  },
  {
    order: 10,
    header: 'Slot Time',
    canonicalKey: 'slotTime',
    ticketKeys: ['slotTime'],
    dbColumns: ['slot_time'],
    aliases: ['slot time', 'slot_time', 'slottime', 'slot', 'waktu kunjungan', 'jadwal', 'appointment time', 'jam kunjungan', 'time slot'],
    section: 'wo',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 11,
    header: 'Street Name',
    canonicalKey: 'streetName',
    ticketKeys: ['streetName'],
    dbColumns: ['street_name'],
    aliases: ['street name', 'street_name', 'streetname', 'street', 'alamat', 'alamat pelanggan', 'jalan', 'nama jalan'],
    section: 'lokasi'
  },
  {
    order: 12,
    header: 'Street Alternatif',
    canonicalKey: 'streetAlternatif',
    ticketKeys: ['streetAlternatif'],
    dbColumns: ['street_alternatif'],
    aliases: ['street alternatif', 'street_alternatif', 'streetalternatif', 'street alternative', 'alamat alternatif', 'patokan', 'landmark', 'alamat cadangan'],
    section: 'lokasi'
  },
  {
    order: 13,
    header: 'Cluster Name',
    canonicalKey: 'clusterName',
    ticketKeys: ['clusterName'],
    dbColumns: ['cluster_name'],
    aliases: ['cluster name', 'cluster_name', 'clustername', 'cluster', 'nama cluster', 'perumahan', 'komplek'],
    section: 'lokasi'
  },
  {
    order: 14,
    header: 'FDT Code',
    canonicalKey: 'fdtCode',
    ticketKeys: ['fdtCode'],
    dbColumns: ['fdt_code'],
    aliases: ['fdt code', 'fdt_code', 'fdtcode', 'fdt', 'kode fdt', 'id fdt'],
    section: 'jaringan',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 15,
    header: 'FAT Code',
    canonicalKey: 'fatCode',
    ticketKeys: ['fatCode'],
    dbColumns: ['fat_code'],
    aliases: ['fat code', 'fat_code', 'fatcode', 'fat', 'kode fat', 'id fat', 'odp code', 'odp'],
    section: 'jaringan',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 16,
    header: 'Ticket Category',
    canonicalKey: 'ticketCategory',
    ticketKeys: ['ticketCategory', 'initialTicketCategory'],
    dbColumns: ['ticket_category', 'initial_ticket_category'],
    aliases: ['ticket category', 'ticket_category', 'initial_ticket_category', 'ticketcategory', 'kategori tiket', 'category', 'jenis tiket', 'jenis wo', 'tipe wo', 'tipe tiket'],
    section: 'wo'
  },
  {
    order: 17,
    header: 'Date Report Agent',
    canonicalKey: 'ticketDate',
    ticketKeys: ['ticketDate'],
    dbColumns: ['ticket_date'],
    aliases: ['date report agent', 'date_report_agent', 'datereportagent', 'report date agent', 'tgl lapor agent', 'ticket date', 'ticket_date'],
    section: 'wo',
    mono: true
  },
  {
    order: 18,
    header: 'Status WO Agent',
    canonicalKey: 'statusWOAgent',
    ticketKeys: ['statusWOAgent'],
    dbColumns: ['status_wo_agent'],
    aliases: ['status wo agent', 'status_wo_agent', 'statuswoagent', 'status agent', 'wo agent status', 'agent status'],
    section: 'wo'
  },
  {
    order: 19,
    header: 'Instalation Type',
    canonicalKey: 'installationType',
    ticketKeys: ['installationType'],
    dbColumns: ['installation_type'],
    aliases: ['instalation type', 'installation type', 'instalation_type', 'installation_type', 'instalationtype', 'installationtype', 'tipe instalasi'],
    section: 'jaringan'
  },
  {
    order: 20,
    header: 'Homepass Type',
    canonicalKey: 'homepassType',
    ticketKeys: ['homepassType'],
    dbColumns: ['homepass_type'],
    aliases: ['homepass type', 'homepass_type', 'homepasstype', 'tipe homepass'],
    section: 'lokasi'
  },
  {
    order: 21,
    header: 'Homepass ID',
    canonicalKey: 'homepassDetailId',
    ticketKeys: ['homepassDetailId'],
    dbColumns: ['homepass_detail_id'],
    aliases: ['homepass id', 'homepass_id', 'homepassid', 'homepass detail id', 'homepass_detail_id', 'id homepass'],
    section: 'lokasi',
    mono: true,
    preserveLeadingZeros: true
  },
  {
    order: 22,
    header: 'OLT Code',
    canonicalKey: 'oltCode',
    ticketKeys: ['oltCode'],
    dbColumns: ['olt_code'],
    aliases: ['olt code', 'olt_code', 'oltcode', 'olt', 'kode olt'],
    section: 'jaringan',
    mono: true,
    preserveLeadingZeros: true
  }
] as const;

export const ALLOWED_IMPORT_HEADER_NAMES: readonly string[] = ALLOWED_IMPORT_WHITELIST.map(s => s.header);

export const WHITELIST_CANONICAL_SET = new Set<string>(
  ALLOWED_IMPORT_WHITELIST.flatMap(s => [...s.ticketKeys, s.canonicalKey, ...s.dbColumns])
);

const ALIAS_TO_SPEC = new Map<string, WhitelistHeaderSpec>();

export function normalizeImportHeaderName(rawHeader: string): string {
  return String(rawHeader || '')
    .trim()
    .toLowerCase()
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

for (const spec of ALLOWED_IMPORT_WHITELIST) {
  ALIAS_TO_SPEC.set(normalizeImportHeaderName(spec.header), spec);
  ALIAS_TO_SPEC.set(normalizeImportHeaderName(spec.canonicalKey), spec);
  for (const tk of spec.ticketKeys) {
    ALIAS_TO_SPEC.set(normalizeImportHeaderName(tk), spec);
  }
  for (const col of spec.dbColumns) {
    ALIAS_TO_SPEC.set(normalizeImportHeaderName(col), spec);
  }
  for (const alias of spec.aliases) {
    const norm = normalizeImportHeaderName(alias);
    if (!ALIAS_TO_SPEC.has(norm)) {
      ALIAS_TO_SPEC.set(norm, spec);
    }
  }
}

export function matchWhitelistHeader(rawHeader: string): WhitelistHeaderSpec | null {
  if (!rawHeader) return null;
  const trimmed = String(rawHeader).trim();
  if (!trimmed || trimmed.startsWith('__EMPTY') || /^unnamed_column_\d+$/i.test(trimmed)) {
    return null;
  }
  const normalized = normalizeImportHeaderName(trimmed);
  if (!normalized) return null;
  return ALIAS_TO_SPEC.get(normalized) || null;
}

export interface HeaderClassificationResult {
  allowedColumns: Array<{
    rawHeader: string;
    spec: WhitelistHeaderSpec;
    isDuplicateColumn: boolean;
  }>;
  ignoredHeaders: string[];
  duplicateHeaders: string[];
  blankHeadersCount: number;
}

export function analyzeImportHeaders(rawHeaders: string[]): HeaderClassificationResult {
  const allowedColumns: HeaderClassificationResult['allowedColumns'] = [];
  const ignoredHeaders: string[] = [];
  const duplicateHeaders: string[] = [];
  const seenSpecs = new Set<WhitelistCanonicalKey>();
  let blankHeadersCount = 0;

  for (const rawH of rawHeaders) {
    const trimmed = String(rawH || '').trim();
    if (!trimmed || trimmed.startsWith('__EMPTY') || /^unnamed_column_\d+$/i.test(trimmed)) {
      blankHeadersCount++;
      continue;
    }
    const spec = matchWhitelistHeader(trimmed);
    if (!spec) {
      ignoredHeaders.push(trimmed);
      continue;
    }
    const isDuplicateColumn = seenSpecs.has(spec.canonicalKey);
    if (isDuplicateColumn) {
      duplicateHeaders.push(trimmed);
    } else {
      seenSpecs.add(spec.canonicalKey);
    }
    allowedColumns.push({
      rawHeader: rawH,
      spec,
      isDuplicateColumn
    });
  }

  return {
    allowedColumns,
    ignoredHeaders: Array.from(new Set(ignoredHeaders)),
    duplicateHeaders: Array.from(new Set(duplicateHeaders)),
    blankHeadersCount
  };
}

/**
 * Empty vs Valid Value Guard:
 * Treats null, undefined, "", whitespace, "-", "null", "undefined" as empty.
 * Preserves 0, "0", false, leading-zero IDs/phones/codes as VALID non-empty values.
 */
export function isEmptyImportValue(val: unknown): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === 'number') return !Number.isFinite(val);
  if (typeof val === 'boolean') return false;
  if (typeof val === 'object') return true;
  const s = String(val).trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  return s === '-' || lower === 'null' || lower === 'undefined' || lower === 'nan';
}

export function normalizeStringPreserveZeros(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  if (typeof val === 'boolean') return String(val);
  if (typeof val === 'object') return '';
  return String(val).trim();
}

export function isValidIncomingImportValue(val: unknown): boolean {
  return !isEmptyImportValue(val);
}

/**
 * Extracts ONLY the 22 whitelisted fields from any incoming import object
 * (camelCase, snake_case, or raw display header keys).
 * Extra keys outside the 22-field whitelist are strictly ignored.
 */
export function extractWhitelistPayloadFromObject(
  input: Record<string, any> | null | undefined,
  options?: {
    preserveInternalDistributionFields?: boolean;
    preserveExplicitTestOperationalFields?: boolean;
  }
): Record<string, any> {
  const out: Record<string, any> = {
    additionalFields: {},
    unmappedHeaders: []
  };
  if (!input || typeof input !== 'object') return out;

  // Map raw keys in insertion order; first non-empty value for a canonical spec wins.
  for (const [rawKey, rawVal] of Object.entries(input)) {
    if (rawKey === 'additionalFields' || rawKey === 'unmappedHeaders' || rawKey === 'raw' || rawKey === 'payload') {
      continue;
    }
    const spec = matchWhitelistHeader(rawKey);
    if (!spec) continue;
    const strVal = normalizeStringPreserveZeros(rawVal);
    if (isEmptyImportValue(strVal)) continue;

    for (const tk of spec.ticketKeys) {
      if (isEmptyImportValue(out[tk])) {
        out[tk] = strVal;
      }
    }
  }

  // Normalize paired synonyms for consistency
  if (out.woNumber && !out.workOrderNumber) out.workOrderNumber = out.woNumber;
  if (out.workOrderNumber && !out.woNumber) out.woNumber = out.workOrderNumber;
  if (out.idCustomer && !out.customerId) out.customerId = out.idCustomer;
  if (out.customerId && !out.idCustomer) out.idCustomer = out.customerId;
  if (out.customerName && !out.endUserName) out.endUserName = out.customerName;
  if (out.endUserName && !out.customerName) out.customerName = out.endUserName;
  if (out.customerPhone && !out.customerContact1) out.customerContact1 = out.customerPhone;
  if (out.customerContact1 && !out.customerPhone) out.customerPhone = out.customerContact1;
  if (out.contactorName && !out.contractorName) out.contractorName = out.contactorName;
  if (out.contractorName && !out.contactorName) out.contactorName = out.contractorName;
  if (out.ticketCategory && !out.initialTicketCategory) out.initialTicketCategory = out.ticketCategory;
  if (out.initialTicketCategory && !out.ticketCategory) out.ticketCategory = out.initialTicketCategory;
  if (out.date && !out.appointmentDate && /^\d{4}-\d{2}-\d{2}$/.test(String(out.date).trim())) {
    out.appointmentDate = String(out.date).trim();
  }
  if (out.appointmentDate && !out.date) {
    out.date = out.appointmentDate;
  }

  // Carry internal import metadata (non-spreadsheet) when explicitly allowed
  const safeInternalKeys = [
    'id',
    'fileName',
    'importBatchId',
    'importedAt',
    'importDate',
    'dateUpload',
    'updatedBy',
    'customerPhoneNormalized'
  ];
  for (const k of safeInternalKeys) {
    if (input[k] !== undefined && input[k] !== null && typeof input[k] !== 'object') {
      out[k] = input[k];
    }
  }

  if (options?.preserveInternalDistributionFields) {
    const distKeys = [
      'contractorId',
      'leaderId',
      'leaderName',
      'leaderContact',
      'corlapName',
      'distributionStatus',
      'distributionNotes',
      'distributedAt',
      'distributedBy'
    ];
    for (const k of distKeys) {
      if (input[k] !== undefined && input[k] !== null && typeof input[k] !== 'object') {
        out[k] = input[k];
      }
    }
  }

  if (options?.preserveExplicitTestOperationalFields) {
    const opKeys = [
      'installerId',
      'installerUid',
      'installerUserId',
      'assignedTo',
      'assignedToUid',
      'installerName',
      'statusWOInstaller',
      'statusWhatsApp'
    ];
    for (const k of opKeys) {
      if (input[k] !== undefined && input[k] !== null && typeof input[k] !== 'object') {
        out[k] = input[k];
      }
    }
  }

  return out;
}

/**
 * Protected operational fields that MUST NEVER be touched by ID Customer merge.
 */
export const PROTECTED_OPERATIONAL_KEYS = new Set<string>([
  'id',
  'woNumber',
  'wo_number',
  'workOrderNumber',
  'work_order_number',
  'statusWOInstaller',
  'status_wo_installer',
  'approvalStatus',
  'approval_status',
  'dispatchApprovalStatus',
  'dispatch_approval_status',
  'ticketResult',
  'ticket_result',
  'installerId',
  'installer_id',
  'installerUid',
  'installer_uid',
  'installerUserId',
  'installerName',
  'installer_name',
  'assignedTo',
  'assigned_to',
  'assignedAt',
  'assigned_at',
  'reassignedAt',
  'reassigned_at',
  'assignmentHistory',
  'technicalReport',
  'technical_report',
  'progressReports',
  'kendalaReports',
  'workSessions',
  'work_sessions',
  'checkInAt',
  'check_in_at',
  'checkOutAt',
  'closedAt',
  'closed_at',
  'closedBy',
  'closed_by',
  'isDeleted',
  'is_deleted',
  'isArchived',
  'is_archived'
]);

export interface NonDestructiveMergeResult {
  camelPatch: Record<string, any>;
  postgresPatch: Record<string, any>;
  fieldsFilled: string[];
  fieldsUnchangedPopulated: number;
}

function getValueFromRecordKeys(record: Record<string, any>, keys: readonly string[]): unknown {
  for (const k of keys) {
    const val = record?.[k];
    if (!isEmptyImportValue(val)) {
      return normalizeStringPreserveZeros(val);
    }
  }
  return undefined;
}

/**
 * Computes strictly non-destructive merge updates for a single existing active record
 * matching by ID Customer:
 *   RULE: Existing Non-Empty > Incoming.
 *   Only empty whitelisted fields on existing are filled from valid incoming values.
 *   Never touches WO Number, operational statuses, installer assignments, reports, or soft-deleted/archived records.
 */
export function computeNonDestructiveCustomerMerge(
  existingRecord: Record<string, any>,
  incomingRecord: Record<string, any>
): NonDestructiveMergeResult {
  const camelPatch: Record<string, any> = {};
  const postgresPatch: Record<string, any> = {};
  const fieldsFilled: string[] = [];
  let fieldsUnchangedPopulated = 0;

  if (
    Boolean(existingRecord?.isDeleted || existingRecord?.is_deleted) ||
    Boolean(existingRecord?.isArchived || existingRecord?.is_archived)
  ) {
    return { camelPatch, postgresPatch, fieldsFilled, fieldsUnchangedPopulated };
  }

  for (const spec of ALLOWED_IMPORT_WHITELIST) {
    // Never mutate WO Number or ID Customer identity via merge (except backfilling missing customer_id alias if id_customer exists)
    if (spec.canonicalKey === 'woNumber') {
      const hasExisting = getValueFromRecordKeys(existingRecord, [...spec.ticketKeys, ...spec.dbColumns]) !== undefined;
      if (hasExisting) fieldsUnchangedPopulated++;
      continue;
    }

    const existingVal = getValueFromRecordKeys(existingRecord, [...spec.ticketKeys, ...spec.dbColumns]);
    const incomingVal = getValueFromRecordKeys(incomingRecord, [...spec.ticketKeys, ...spec.dbColumns]);

    if (existingVal !== undefined) {
      fieldsUnchangedPopulated++;
      continue;
    }

    if (incomingVal !== undefined) {
      // Special guard for Date -> appointment_date (only set appointment_date if valid ISO YYYY-MM-DD)
      if (spec.canonicalKey === 'date') {
        const strDate = String(incomingVal).trim();
        camelPatch.date = strDate;
        postgresPatch.date = strDate;
        if (/^\d{4}-\d{2}-\d{2}$/.test(strDate)) {
          camelPatch.appointmentDate = strDate;
          postgresPatch.appointment_date = strDate;
        }
      } else {
        for (const tk of spec.ticketKeys) {
          camelPatch[tk] = incomingVal;
        }
        for (const col of spec.dbColumns) {
          postgresPatch[col] = incomingVal;
        }
      }
      fieldsFilled.push(spec.header);
    }
  }

  // Keep phone normalized column synced ONLY if customerPhone itself was empty and filled
  if (postgresPatch.customer_phone && isEmptyImportValue(existingRecord?.customer_phone_normalized ?? existingRecord?.customerPhoneNormalized)) {
    const norm = incomingRecord?.customerPhoneNormalized ?? incomingRecord?.customer_phone_normalized;
    if (!isEmptyImportValue(norm)) {
      camelPatch.customerPhoneNormalized = String(norm).trim();
      postgresPatch.customer_phone_normalized = String(norm).trim();
    }
  }

  return {
    camelPatch,
    postgresPatch,
    fieldsFilled,
    fieldsUnchangedPopulated
  };
}

export interface CustomerMergePreviewSummary {
  totalSourceRows: number;
  validRows: number;
  invalidRows: number;
  matchedCustomerIdCount: number;
  matchedWoCount: number;
  fieldsToFillCount: number;
  unchangedPopulatedFieldsCount: number;
  ignoredHeadersCount: number;
  ignoredHeaders: string[];
  duplicateWoCount: number;
  missingCustomerIdCount: number;
  missingWoNumberCount: number;
  rowDetails?: Array<{
    rowNumber: number;
    woNumber: string;
    idCustomer: string;
    matchedExistingWo: boolean;
    matchedExistingCustomerCount: number;
    fieldsToFill: string[];
    unchangedFieldsCount: number;
  }>;
}

export function canonicalCustomerKey(rawId: unknown): string {
  if (isEmptyImportValue(rawId)) return '';
  return String(rawId).trim();
}

export function normalizeWoKeyForCompare(rawWo: unknown): string {
  if (rawWo === undefined || rawWo === null) return '';
  return String(rawWo).trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Pure non-destructive preview calculator (ZERO DB writes).
 */
export function buildCustomerMergePreviewStats(params: {
  rows: Array<{
    rowNumber?: number;
    woNumber?: unknown;
    idCustomer?: unknown;
    customerId?: unknown;
    mapped?: Record<string, any>;
    raw?: Record<string, any>;
    isValid?: boolean;
    isDuplicate?: boolean;
  }>;
  existingRecords: Array<Record<string, any>>;
  ignoredHeaders?: string[];
}): CustomerMergePreviewSummary {
  const { rows, existingRecords, ignoredHeaders = [] } = params;

  const activeRecords = existingRecords.filter(
    r => r && !r.isDeleted && !r.is_deleted && !r.isArchived && !r.is_archived
  );

  const woSet = new Set<string>();
  const byCustomer = new Map<string, Array<Record<string, any>>>();

  for (const rec of activeRecords) {
    const woKey = normalizeWoKeyForCompare(rec.woNumber ?? rec.wo_number ?? rec.workOrderNumber ?? rec.work_order_number);
    if (woKey) woSet.add(woKey);

    const cid = canonicalCustomerKey(rec.idCustomer ?? rec.id_customer ?? rec.customerId ?? rec.customer_id);
    if (cid) {
      if (!byCustomer.has(cid)) byCustomer.set(cid, []);
      byCustomer.get(cid)!.push(rec);
    }
  }

  let validRows = 0;
  let invalidRows = 0;
  let matchedCustomerIdCount = 0;
  let matchedWoCount = 0;
  let fieldsToFillCount = 0;
  let unchangedPopulatedFieldsCount = 0;
  let duplicateWoCount = 0;
  let missingCustomerIdCount = 0;
  let missingWoNumberCount = 0;

  const seenBatchWo = new Set<string>();
  const rowDetails: NonNullable<CustomerMergePreviewSummary['rowDetails']> = [];

  rows.forEach((row, idx) => {
    const mapped = row.mapped && typeof row.mapped === 'object' ? row.mapped : (row as Record<string, any>);
    const sanitizedIncoming = extractWhitelistPayloadFromObject({
      ...(row.raw || {}),
      ...mapped
    });

    const woNorm = normalizeWoKeyForCompare(row.woNumber ?? sanitizedIncoming.woNumber ?? sanitizedIncoming.workOrderNumber);
    const cidNorm = canonicalCustomerKey(row.idCustomer ?? row.customerId ?? sanitizedIncoming.idCustomer ?? sanitizedIncoming.customerId);

    if (!woNorm) missingWoNumberCount++;
    if (!cidNorm) missingCustomerIdCount++;

    const inBatchDup = Boolean(woNorm && seenBatchWo.has(woNorm));
    if (woNorm) seenBatchWo.add(woNorm);

    const inDbWoMatch = Boolean(woNorm && woSet.has(woNorm));
    if (inDbWoMatch) matchedWoCount++;
    if (inBatchDup || inDbWoMatch || row.isDuplicate) duplicateWoCount++;

    const isRowValid = row.isValid !== undefined ? Boolean(row.isValid) : Boolean(woNorm && !inBatchDup && !inDbWoMatch);
    if (isRowValid) validRows++;
    else invalidRows++;

    const custMatches = cidNorm ? byCustomer.get(cidNorm) || [] : [];
    if (custMatches.length > 0) {
      matchedCustomerIdCount++;
    }

    const rowFilledSet = new Set<string>();
    let rowUnchanged = 0;

    for (const existing of custMatches) {
      const mergeRes = computeNonDestructiveCustomerMerge(existing, sanitizedIncoming);
      for (const f of mergeRes.fieldsFilled) {
        rowFilledSet.add(f);
      }
      fieldsToFillCount += mergeRes.fieldsFilled.length;
      rowUnchanged += mergeRes.fieldsUnchangedPopulated;
      unchangedPopulatedFieldsCount += mergeRes.fieldsUnchangedPopulated;
    }

    rowDetails.push({
      rowNumber: row.rowNumber ?? idx + 1,
      woNumber: woNorm,
      idCustomer: cidNorm,
      matchedExistingWo: inDbWoMatch,
      matchedExistingCustomerCount: custMatches.length,
      fieldsToFill: Array.from(rowFilledSet),
      unchangedFieldsCount: rowUnchanged
    });
  });

  const cleanIgnored = Array.from(new Set(ignoredHeaders.map(h => String(h || '').trim()).filter(Boolean)));

  return {
    totalSourceRows: rows.length,
    validRows,
    invalidRows,
    matchedCustomerIdCount,
    matchedWoCount,
    fieldsToFillCount,
    unchangedPopulatedFieldsCount,
    ignoredHeadersCount: cleanIgnored.length,
    ignoredHeaders: cleanIgnored,
    duplicateWoCount,
    missingCustomerIdCount,
    missingWoNumberCount,
    rowDetails
  };
}

export interface FullViewWhitelistFieldItem {
  canonicalKey: WhitelistCanonicalKey;
  label: string;
  value: string;
  mono?: boolean;
}

export interface FullViewWhitelistSection {
  key: 'pelanggan' | 'lokasi' | 'jaringan' | 'wo';
  title: string;
  fields: FullViewWhitelistFieldItem[];
}

/**
 * Extracts grouped Ticket Full View sections covering all 22 whitelisted headers:
 * - Informasi Pelanggan (5)
 * - Informasi Lokasi (6)
 * - Informasi Jaringan (4)
 * - Informasi WO (7)
 * Guarantees:
 * - Zero duplicate fields across sections
 * - Zero empty fields or placeholder values ("-", "null", "undefined", etc.)
 * - Empty sections are omitted completely
 */
export function extractFullViewWhitelistSections(
  ticket: Partial<Ticket> | Record<string, any> | null | undefined,
  options?: {
    formatDate?: (raw: string) => string;
  }
): FullViewWhitelistSection[] {
  if (!ticket || typeof ticket !== 'object') return [];

  const getFieldDisplay = (keys: readonly string[], extraFallbackKeys: readonly string[] = []): string => {
    for (const k of [...keys, ...extraFallbackKeys]) {
      const val = (ticket as any)[k];
      if (!isEmptyImportValue(val)) {
        return normalizeStringPreserveZeros(val);
      }
    }
    return '';
  };

  const formatDateValue = (raw: string): string => {
    if (!raw) return '';
    if (options?.formatDate) {
      const formatted = options.formatDate(raw);
      return isEmptyImportValue(formatted) ? raw : formatted;
    }
    return raw;
  };

  const sectionDefs: Array<{
    key: FullViewWhitelistSection['key'];
    title: string;
    items: Array<{
      canonicalKey: WhitelistCanonicalKey;
      label: string;
      value: string;
      mono?: boolean;
    }>;
  }> = [
    {
      key: 'pelanggan',
      title: 'Informasi Pelanggan',
      items: [
        { canonicalKey: 'idCustomer', label: 'ID Customer', value: getFieldDisplay(['idCustomer', 'customerId']), mono: true },
        { canonicalKey: 'customerName', label: 'Customer Name', value: getFieldDisplay(['customerName', 'endUserName']) },
        { canonicalKey: 'customerPhone', label: 'Customer Phone', value: getFieldDisplay(['customerPhone', 'customerContact1']), mono: true },
        { canonicalKey: 'customerContact2', label: 'Customer Phone2', value: getFieldDisplay(['customerContact2']), mono: true },
        { canonicalKey: 'customerContact3', label: 'Customer Phone3', value: getFieldDisplay(['customerContact3']), mono: true }
      ]
    },
    {
      key: 'lokasi',
      title: 'Informasi Lokasi',
      items: [
        { canonicalKey: 'streetName', label: 'Street Name', value: getFieldDisplay(['streetName']) },
        { canonicalKey: 'streetAlternatif', label: 'Street Alternatif', value: getFieldDisplay(['streetAlternatif']) },
        { canonicalKey: 'clusterName', label: 'Cluster Name', value: getFieldDisplay(['clusterName']) },
        { canonicalKey: 'area', label: 'Area', value: getFieldDisplay(['area']) },
        { canonicalKey: 'homepassType', label: 'Homepass Type', value: getFieldDisplay(['homepassType']) },
        { canonicalKey: 'homepassDetailId', label: 'Homepass ID', value: getFieldDisplay(['homepassDetailId']), mono: true }
      ]
    },
    {
      key: 'jaringan',
      title: 'Informasi Jaringan',
      items: [
        { canonicalKey: 'oltCode', label: 'OLT Code', value: getFieldDisplay(['oltCode']), mono: true },
        { canonicalKey: 'fdtCode', label: 'FDT Code', value: getFieldDisplay(['fdtCode', 'fdt']), mono: true },
        { canonicalKey: 'fatCode', label: 'FAT Code', value: getFieldDisplay(['fatCode', 'fat']), mono: true },
        { canonicalKey: 'installationType', label: 'Instalation Type', value: getFieldDisplay(['installationType']) }
      ]
    },
    {
      key: 'wo',
      title: 'Informasi WO',
      items: [
        { canonicalKey: 'woNumber', label: 'WO Number', value: getFieldDisplay(['woNumber', 'workOrderNumber']), mono: true },
        {
          canonicalKey: 'date',
          label: 'Date',
          value: formatDateValue(getFieldDisplay(['appointmentDate', 'date'])),
          mono: true
        },
        { canonicalKey: 'slotTime', label: 'Slot Time', value: getFieldDisplay(['slotTime']), mono: true },
        { canonicalKey: 'ticketCategory', label: 'Ticket Category', value: getFieldDisplay(['ticketCategory', 'initialTicketCategory']) },
        { canonicalKey: 'contactorName', label: 'Contactor Name', value: getFieldDisplay(['contactorName', 'contractorName']) },
        { canonicalKey: 'ticketDate', label: 'Date Report Agent', value: formatDateValue(getFieldDisplay(['ticketDate'])), mono: true },
        { canonicalKey: 'statusWOAgent', label: 'Status WO Agent', value: getFieldDisplay(['statusWOAgent']) }
      ]
    }
  ];

  const seenCanonicalKeys = new Set<WhitelistCanonicalKey>();
  const result: FullViewWhitelistSection[] = [];

  for (const sec of sectionDefs) {
    const visibleFields: FullViewWhitelistFieldItem[] = [];
    for (const item of sec.items) {
      if (seenCanonicalKeys.has(item.canonicalKey)) continue;
      if (isEmptyImportValue(item.value)) continue;
      seenCanonicalKeys.add(item.canonicalKey);
      visibleFields.push(item);
    }
    if (visibleFields.length > 0) {
      result.push({
        key: sec.key,
        title: sec.title,
        fields: visibleFields
      });
    }
  }

  return result;
}
