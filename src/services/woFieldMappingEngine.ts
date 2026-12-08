import {
  CanonicalFieldConfig,
  Ticket,
  Contractor,
  CoverageArea,
  ParsedRowData,
  UserRole,
  WODistributionStatus,
  DetectedImportContractor,
  User,
  ImportMode,
  ImportRowStatusType,
  ImportSourceProfile,
  ImportHeaderInspectionItem,
  ImportMappingConflictInfo
} from '../types/index.ts';
import { parseAppointmentDate, DateParseResult } from './appointmentDateParser.ts';
import {
  analyzeImportHeaders,
  buildImportHeaderInspection,
  detectImportSourceProfile,
  extractInstallerNameFromInput,
  extractWhitelistPayloadWithConflicts,
  getOrderedRowCells,
  isEmptyImportValue,
  isInstallerNameHeader,
  isOrderMyRepSeparateCustomerIdHeader,
  matchWhitelistHeader,
  normalizeImportHeaderName,
  normalizeWoKeyForCompare,
  resolveInstallerForUpdateImport,
  stripAssignmentFieldsFromPayload
} from './importWhitelistCore.ts';

/**
 * STRICT 22-HEADER IMPORT WHITELIST (Canonical Field Definitions)
 * Only these 22 headers are accepted and processed by the MoraJaws import engine.
 * Note: FDT Code and FAT Code appear exactly once each (zero duplicates).
 */
export const MASTER_CANONICAL_FIELDS: CanonicalFieldConfig[] = [
  {
    canonicalField: 'date',
    displayLabel: 'Date',
    aliases: [
      'date',
      'appointment date',
      'appointment_date',
      'ikr date',
      'ikr_date',
      'ikrdate',
      'tanggal',
      'tgl appointment',
      'visit date',
      'schedule date'
    ],
    dataType: 'date',
    category: 'core',
    required: true,
    validationRules: ['iso_or_slash_date'],
    sourceMapping: 'Date',
    normalizationRules: 'normalize_date_iso',
    displayOrder: 1,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'customerId',
    displayLabel: 'ID Customer',
    aliases: [
      'id customer',
      'customer no',
      'customer_no',
      'customerno',
      'cust no',
      'customer id',
      'id_customer',
      'customer_id',
      'customerid',
      'idcustomer',
      'cust id',
      'no pelanggan',
      'id pelanggan'
    ],
    dataType: 'string',
    category: 'customer',
    required: true,
    validationRules: ['required', 'exact_7_digits'],
    sourceMapping: 'ID Customer',
    normalizationRules: 'keep_digits_string',
    displayOrder: 2,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'workOrderNumber',
    displayLabel: 'WO Number',
    aliases: [
      'wo number',
      'wo no',
      'wo. no',
      'wo no.',
      'wo_no',
      'wono',
      'work order number',
      'wo_number',
      'work_order_number',
      'wonumber',
      'no wo',
      'nomor wo',
      'no. wo',
      'wo id'
    ],
    dataType: 'string',
    category: 'core',
    required: true,
    validationRules: ['required', 'unique_wo_number', 'official_wo_format'],
    sourceMapping: 'WO Number',
    normalizationRules: 'uppercase_trim',
    displayOrder: 3,
    visible: true,
    editableByRoles: ['super_admin']
  },
  {
    canonicalField: 'endUserName',
    displayLabel: 'Customer Name',
    aliases: ['customer name', 'end user name', 'customer_name', 'end_user_name', 'customername', 'nama customer', 'nama pelanggan', 'nama'],
    dataType: 'string',
    category: 'customer',
    required: true,
    validationRules: ['required', 'min_length_2'],
    sourceMapping: 'Customer Name',
    normalizationRules: 'title_case_trim',
    displayOrder: 4,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'customerContact1',
    displayLabel: 'Customer Phone',
    aliases: [
      'customer phone',
      'customer telephone',
      'customer_telephone',
      'customertelephone',
      'telephone',
      'customer phone 1',
      'customer phone1',
      'customer contact 1',
      'customer_phone',
      'customer_contact1',
      'customerphone',
      'no hp',
      'no telp',
      'nomor telepon',
      'telepon',
      'phone',
      'mobile'
    ],
    dataType: 'phone',
    category: 'customer',
    required: true,
    validationRules: ['required', 'valid_indonesian_phone'],
    sourceMapping: 'Customer Phone',
    normalizationRules: 'normalize_phone_id',
    displayOrder: 5,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'customerContact2',
    displayLabel: 'Customer Phone2',
    aliases: [
      'customer phone2',
      'customer phone 2',
      'customer mobile',
      'customer_mobile',
      'customermobile',
      'mobile phone',
      'customer contact 2',
      'customer_phone2',
      'customer_phone_2',
      'customer_contact2',
      'customerphone2',
      'no hp 2',
      'no telp 2',
      'phone 2',
      'phone2'
    ],
    dataType: 'phone',
    category: 'customer',
    required: false,
    validationRules: ['valid_indonesian_phone_optional'],
    sourceMapping: 'Customer Phone2',
    normalizationRules: 'normalize_phone_id',
    displayOrder: 6,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'customerContact3',
    displayLabel: 'Customer Phone3',
    aliases: ['customer phone3', 'customer phone 3', 'customer contact 3', 'customer_phone3', 'customer_phone_3', 'customer_contact3', 'customerphone3', 'no hp 3', 'no telp 3', 'phone 3', 'phone3'],
    dataType: 'phone',
    category: 'customer',
    required: false,
    validationRules: ['valid_indonesian_phone_optional'],
    sourceMapping: 'Customer Phone3',
    normalizationRules: 'normalize_phone_id',
    displayOrder: 7,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'contractorName',
    displayLabel: 'Contactor Name',
    aliases: ['contactor name', 'contractor name', 'contactor_name', 'contractor_name', 'contactorname', 'contractorname', 'contractor', 'contactor', 'nama kontraktor', 'kategori kontraktor', 'kategori vendor', 'kategori mitra', 'vendor', 'mitra', 'kontraktor'],
    dataType: 'string',
    category: 'assignment',
    required: true,
    validationRules: ['match_known_contractor'],
    sourceMapping: 'Contactor Name',
    normalizationRules: 'match_contractor_dictionary',
    displayOrder: 8,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'area',
    displayLabel: 'Area',
    aliases: ['area', 'area name', 'area_name', 'areaname', 'wilayah', 'regional', 'region', 'kota', 'city', 'zone'],
    dataType: 'string',
    category: 'location',
    required: true,
    validationRules: ['string'],
    sourceMapping: 'Area',
    normalizationRules: 'title_case_trim',
    displayOrder: 9,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'slotTime',
    displayLabel: 'Slot Time',
    aliases: ['slot time', 'slot_time', 'slottime', 'slot', 'waktu kunjungan', 'jadwal', 'appointment time', 'jam kunjungan', 'time slot'],
    dataType: 'time_slot',
    category: 'core',
    required: false,
    validationRules: ['slot_format'],
    sourceMapping: 'Slot Time',
    normalizationRules: 'normalize_slot_time',
    displayOrder: 10,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'streetName',
    displayLabel: 'Street Name',
    aliases: ['street name', 'customer address', 'customer_address', 'customeraddress', 'street_name', 'streetname', 'street', 'alamat', 'alamat pelanggan', 'jalan', 'nama jalan'],
    dataType: 'string',
    category: 'location',
    required: true,
    validationRules: ['string'],
    sourceMapping: 'Street Name',
    normalizationRules: 'trim',
    displayOrder: 11,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'streetAlternatif',
    displayLabel: 'Street Alternatif',
    aliases: ['street alternatif', 'street_alternatif', 'streetalternatif', 'street alternative', 'alamat alternatif', 'patokan', 'landmark', 'alamat cadangan'],
    dataType: 'string',
    category: 'location',
    required: false,
    validationRules: ['string'],
    sourceMapping: 'Street Alternatif',
    normalizationRules: 'trim',
    displayOrder: 12,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'clusterName',
    displayLabel: 'Cluster Name',
    aliases: ['cluster name', 'cluster_name', 'clustername', 'cluster', 'nama cluster', 'perumahan', 'komplek'],
    dataType: 'string',
    category: 'location',
    required: true,
    validationRules: ['string'],
    sourceMapping: 'Cluster Name',
    normalizationRules: 'title_case_trim',
    displayOrder: 13,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'fdtCode',
    displayLabel: 'FDT Code',
    aliases: ['fdt code', 'cluster id', 'cluster_id', 'clusterid', 'fdt_code', 'fdtcode', 'fdt', 'kode fdt', 'id fdt'],
    dataType: 'string',
    category: 'technical',
    required: true,
    validationRules: ['code_format'],
    sourceMapping: 'FDT Code',
    normalizationRules: 'uppercase_trim',
    displayOrder: 14,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch', 'installer']
  },
  {
    canonicalField: 'fatCode',
    displayLabel: 'FAT Code',
    aliases: ['fat code', 'fat_code', 'fatcode', 'fat', 'kode fat', 'id fat', 'odp code', 'odp'],
    dataType: 'string',
    category: 'technical',
    required: true,
    validationRules: ['code_format'],
    sourceMapping: 'FAT Code',
    normalizationRules: 'uppercase_trim',
    displayOrder: 15,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch', 'installer']
  },
  {
    canonicalField: 'initialTicketCategory',
    displayLabel: 'Ticket Category',
    aliases: ['ticket category', 'ticket_category', 'initial_ticket_category', 'ticketcategory', 'kategori tiket', 'category', 'jenis tiket', 'jenis wo', 'tipe wo', 'tipe tiket'],
    dataType: 'string',
    category: 'core',
    required: false,
    validationRules: ['standard_category'],
    sourceMapping: 'Ticket Category',
    normalizationRules: 'trim',
    displayOrder: 16,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'ticketDate',
    displayLabel: 'Date Report Agent',
    aliases: ['date report agent', 'date_report_agent', 'datereportagent', 'report date agent', 'tgl lapor agent', 'ticket date', 'ticket_date'],
    dataType: 'date',
    category: 'metadata',
    required: false,
    validationRules: ['iso_or_slash_date'],
    sourceMapping: 'Date Report Agent',
    normalizationRules: 'normalize_date_iso',
    displayOrder: 17,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'statusWOAgent',
    displayLabel: 'Status WO Agent',
    aliases: ['status wo agent', 'status_wo_agent', 'statuswoagent', 'status agent', 'wo agent status', 'agent status'],
    dataType: 'status',
    category: 'status',
    required: false,
    validationRules: ['string'],
    sourceMapping: 'Status WO Agent',
    normalizationRules: 'trim',
    displayOrder: 18,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'installationType',
    displayLabel: 'Instalation Type',
    aliases: ['instalation type', 'installation type', 'instalation_type', 'installation_type', 'instalationtype', 'installationtype', 'tipe instalasi'],
    dataType: 'string',
    category: 'technical',
    required: false,
    validationRules: ['string'],
    sourceMapping: 'Instalation Type',
    normalizationRules: 'trim',
    displayOrder: 19,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'homepassType',
    displayLabel: 'Homepass Type',
    aliases: ['homepass type', 'homepass_type', 'homepasstype', 'tipe homepass'],
    dataType: 'string',
    category: 'location',
    required: false,
    validationRules: ['string'],
    sourceMapping: 'Homepass Type',
    normalizationRules: 'trim',
    displayOrder: 20,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'homepassDetailId',
    displayLabel: 'Homepass ID',
    aliases: ['homepass id', 'homepass_id', 'homepassid', 'homepass detail id', 'homepass_detail_id', 'id homepass'],
    dataType: 'string',
    category: 'location',
    required: false,
    validationRules: ['string'],
    sourceMapping: 'Homepass ID',
    normalizationRules: 'trim',
    displayOrder: 21,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  },
  {
    canonicalField: 'oltCode',
    displayLabel: 'OLT Code',
    aliases: ['olt code', 'olt_code', 'oltcode', 'olt', 'kode olt'],
    dataType: 'string',
    category: 'technical',
    required: false,
    validationRules: ['code_format'],
    sourceMapping: 'OLT Code',
    normalizationRules: 'uppercase_trim',
    displayOrder: 22,
    visible: true,
    editableByRoles: ['super_admin', 'dispatch']
  }
];

// -------------------------------------------------------------
// Mandatory Import Columns Specification (BAGIAN 1)
// -------------------------------------------------------------
export interface MandatoryImportColumnDef {
  key: string;
  label: string;
  aliases: string[];
}

export const MANDATORY_IMPORT_COLUMNS: MandatoryImportColumnDef[] = [
  {
    key: 'customerId',
    label: 'Customer ID',
    aliases: ['customer no', 'customer_no', 'customerno', 'cust no', 'customer id', 'id customer', 'customerid', 'id_customer', 'cust id', 'no pelanggan', 'id pelanggan']
  },
  {
    key: 'workOrderNumber',
    label: 'WO Number',
    aliases: ['wo number', 'wo no', 'wo. no', 'wo no.', 'wo_no', 'wono', 'no wo', 'nomor wo', 'work order number', 'wonumber', 'no. wo', 'wo_number', 'wo id']
  },
  {
    key: 'streetName',
    label: 'Street Name',
    aliases: ['street name', 'customer address', 'customer_address', 'customeraddress', 'streetname', 'street_name', 'alamat', 'jalan', 'nama jalan', 'street']
  },
  {
    key: 'clusterName',
    label: 'Cluster Name',
    aliases: ['cluster name', 'clustername', 'cluster_name', 'cluster', 'nama cluster']
  },
  {
    key: 'fatCode',
    label: 'FAT',
    aliases: ['fat', 'fat code', 'fat_code', 'kode fat', 'id fat']
  },
  {
    key: 'fdtCode',
    label: 'FDT',
    aliases: ['fdt', 'fdt code', 'cluster id', 'cluster_id', 'clusterid', 'fdt_code', 'kode fdt', 'id fdt']
  },
  {
    key: 'customerContact1',
    label: 'Customer Phone',
    aliases: ['customer phone', 'customer telephone', 'customer_telephone', 'customertelephone', 'telephone', 'customer phone 1', 'customer phone1', 'customer_phone', 'customerphone', 'no telp', 'no hp', 'phone', 'telepon', 'no handphone']
  },
  {
    key: 'contractorName',
    label: 'Contractor Name',
    aliases: ['contractor name', 'contactor name', 'contractor_name', 'contactor_name', 'nama kontraktor', 'kategori kontraktor', 'kategori vendor', 'kategori mitra', 'vendor', 'mitra', 'kontraktor', 'contractor', 'contactor']
  },
  {
    key: 'area',
    label: 'Area',
    aliases: ['area', 'area name', 'area_name', 'areaname', 'wilayah', 'region']
  },
  {
    key: 'appointmentDate',
    label: 'Appointment Date',
    aliases: ['appointment date', 'ikr date', 'ikr_date', 'ikrdate', 'date', 'appointment_date', 'tanggal janji', 'tgl appointment', 'visit date', 'schedule date', 'tanggal']
  }
];

// -------------------------------------------------------------
// Validation Helpers (Strict Rules from Master Prompt)
// -------------------------------------------------------------

/**
 * Customer ID must be exactly 7 digits: ^[0-9]{7}$
 */
export function isValidCustomerId(id: string | null | undefined): boolean {
  if (!id) return false;
  const cleaned = String(id).trim();
  // Strip optional 'CUST-' or common prefix if formatted, but rule requires exactly 7 digits:
  // If it has digits, check if the numeric portion is 7 digits or standard 7-digit string
  return /^[0-9]{7}$/.test(cleaned);
}

/**
 * Work Order Number must be non-empty and match approved WO pattern (e.g. WO20268269601 or WO-2026-9101)
 */
export function isValidWoNumber(wo: string | null | undefined): boolean {
  if (!wo) return false;
  const cleaned = String(wo).trim();
  return /^WO[-_.]?[0-9A-Z]{4,24}(?:[-_.][0-9A-Z]{1,12})*$/i.test(cleaned);
}

export function normalizePhone(rawPhone: string | null | undefined): { normalized: string; valid: boolean } {
  if (!rawPhone) return { normalized: '', valid: false };
  let digits = String(rawPhone).replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = '62' + digits.substring(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  } else if (!digits.startsWith('62') && digits.length >= 8) {
    digits = '62' + digits;
  }
  const valid = /^62[2-9]\d{7,12}$/.test(digits);
  return { normalized: digits, valid };
}

export function normalizeSlotTime(rawSlot: string | null | undefined): string {
  if (!rawSlot) return '';
  const clean = rawSlot.trim();
  if (/^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/.test(clean)) {
    return clean.includes('WIB') ? clean : `${clean} WIB`;
  }
  return clean;
}

export function normalizeDate(rawDate: string | null | undefined): string {
  if (!rawDate) return '';
  const parsed = parseAppointmentDate(rawDate);
  return parsed.date || '';
}

/**
 * Match a raw table header string strictly against the 22-field whitelist.
 * Handles leading/trailing whitespace, case differences, and dot/underscore/hyphen spacing
 * without collapsing semantically different headers.
 */
export function matchHeaderToCanonical(
  rawHeader: string,
  configs: CanonicalFieldConfig[] = MASTER_CANONICAL_FIELDS,
  options?: { sourceHeaders?: Iterable<string> }
): CanonicalFieldConfig | null {
  if (!rawHeader) return null;
  if (options?.sourceHeaders && isOrderMyRepSeparateCustomerIdHeader(rawHeader, options.sourceHeaders)) {
    return null;
  }
  const spec = matchWhitelistHeader(rawHeader, options);
  if (spec) {
    const found = configs.find(
      c =>
        c.canonicalField === spec.canonicalKey ||
        c.sourceMapping?.toLowerCase() === spec.header.toLowerCase() ||
        spec.ticketKeys.includes(c.canonicalField)
    );
    if (found) return found;
  }

  const normalized = normalizeImportHeaderName(rawHeader);
  if (!normalized) return null;
  const whitelistSet = new Set(MASTER_CANONICAL_FIELDS.map(f => f.canonicalField));

  for (const cfg of configs) {
    if (!whitelistSet.has(cfg.canonicalField)) continue;
    if (
      normalizeImportHeaderName(cfg.canonicalField) === normalized ||
      (cfg.sourceMapping && normalizeImportHeaderName(cfg.sourceMapping) === normalized)
    ) {
      return cfg;
    }
  }

  for (const cfg of configs) {
    if (!whitelistSet.has(cfg.canonicalField)) continue;
    for (const alias of cfg.aliases) {
      if (normalizeImportHeaderName(alias) === normalized) {
        return cfg;
      }
    }
  }

  return null;
}

/**
 * 8. WODistributionEngine:
 * Validates WO, Customer ID, matches Contractor, verifies coverage, checks schedule & personnel.
 * Records decision status & reason.
 */
export function runWODistributionEngine(
  ticket: Partial<Ticket>,
  contractors: Contractor[],
  _coverageAreas: CoverageArea[],
  userRole: UserRole = 'super_admin',
  users: User[] = []
): { ticket: Partial<Ticket>; status: WODistributionStatus; reason: string } {
  // Permission verification: Only Super Admin can import/distribute WO
  if (userRole !== 'super_admin') {
    return {
      ticket,
      status: 'pending',
      reason: 'Akses Ditolak: Hanya Super Admin yang berwenang melakukan import dan distribusi WO.'
    };
  }

  const result: Partial<Ticket> = { ...ticket };

  // Step 1: Validate WO Number
  if (!result.woNumber || !isValidWoNumber(result.woNumber)) {
    return {
      ticket: result,
      status: 'pending',
      reason: `Format nomor WO '${result.woNumber || ''}' tidak valid.`
    };
  }

  // Step 2: Validate Customer ID (Strict 7 digits)
  const custId = (result.idCustomer || result.customerId || '').trim();
  const digitsOnly = custId.replace(/\D/g, '');
  if (digitsOnly.length !== 7) {
    return {
      ticket: result,
      status: 'pending',
      reason: `Customer ID '${custId}' wajib tepat 7 digit angka.`
    };
  }

  // Step 3: Match Contractor against Master Contractors (never random fallback)
  const rawContractor = (result.contactorName || result.contractorName || '').trim();
  const norm = (val?: string) => String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normContractor = norm(rawContractor);

  let matchedContractor: Contractor | undefined;
  if (normContractor) {
    matchedContractor = contractors.find(
      c => c.active !== false && (
        norm(c.name) === normContractor ||
        (c.code && norm(c.code) === normContractor) ||
        norm(c.name).includes(normContractor) ||
        normContractor.includes(norm(c.name))
      )
    );
  }

  const activeLeaders = (users || []).filter(
    u => u && u.role === 'leader' && u.active !== false && !u.isDeleted
  );
  const leaderMatchesContractor = (u: User): boolean => {
    const uContrId = norm(u.contractorId);
    const uContrName = norm(u.contractor);
    if (matchedContractor) {
      if (uContrId && norm(matchedContractor.id) === uContrId) return true;
      if (uContrName && (uContrName === norm(matchedContractor.name) || uContrName.includes(norm(matchedContractor.name)) || norm(matchedContractor.name).includes(uContrName))) {
        return true;
      }
      if (matchedContractor.code && uContrName === norm(matchedContractor.code)) return true;
    }
    if (normContractor && uContrName) {
      return uContrName === normContractor || uContrName.includes(normContractor) || normContractor.includes(uContrName);
    }
    return false;
  };

  const contractorLeaders = activeLeaders
    .filter(leaderMatchesContractor)
    .sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));

  if (!rawContractor || (!matchedContractor && contractorLeaders.length === 0)) {
    result.distributionStatus = 'unmapped_contractor';
    result.distributionNotes = rawContractor
      ? `Belum Terdistribusi: Contractor '${rawContractor}' tidak terdaftar di Master Kontraktor.`
      : 'Belum Terdistribusi: Contractor/Vendor pada Work Order kosong.';
    return {
      ticket: result,
      status: 'unmapped_contractor',
      reason: result.distributionNotes
    };
  }

  const canonicalContractorName = matchedContractor?.name || rawContractor;
  if (matchedContractor) {
    result.contactorName = matchedContractor.name;
    result.contractorName = matchedContractor.name;
    result.contractorId = matchedContractor.id;
  }

  // Step 4: Verify Coverage Area if Master Contractor explicitly restricts coverage areas
  const ticketArea = norm(result.area);
  if (matchedContractor && Array.isArray(matchedContractor.coverageAreas) && matchedContractor.coverageAreas.length > 0 && ticketArea) {
    const isAreaCovered = matchedContractor.coverageAreas.some(ca => {
      const nca = norm(ca);
      return nca === ticketArea || nca.includes(ticketArea) || ticketArea.includes(nca);
    });
    if (!isAreaCovered) {
      result.distributionStatus = 'coverage_mismatch';
      result.distributionNotes = `Belum Terdistribusi: Area '${result.area}' di luar cakupan kontraktor ${matchedContractor.name}.`;
      return {
        ticket: result,
        status: 'coverage_mismatch',
        reason: result.distributionNotes
      };
    }
  }

  // Step 5: Match Leader strictly: Contractor + Area first, then Contractor-level Leader
  let resolvedLeader: User | undefined;
  if (ticketArea) {
    resolvedLeader = contractorLeaders.find(u => {
      const la = norm(u.area);
      return la && (la === ticketArea || la.includes(ticketArea) || ticketArea.includes(la));
    });
  }
  if (!resolvedLeader && matchedContractor?.leaderId) {
    resolvedLeader = contractorLeaders.find(u => u.id === matchedContractor.leaderId);
  }
  if (!resolvedLeader && matchedContractor?.leaderName) {
    const targetName = norm(matchedContractor.leaderName);
    resolvedLeader = contractorLeaders.find(u => norm(u.name) === targetName);
  }
  if (!resolvedLeader) {
    resolvedLeader = contractorLeaders.find(u => !norm(u.area)) || contractorLeaders[0];
  }

  if (resolvedLeader) {
    result.leaderId = resolvedLeader.id;
    result.leaderName = resolvedLeader.name;
    result.leaderContact = resolvedLeader.phone || result.leaderContact;
    result.corlapName = resolvedLeader.name;
  } else if (matchedContractor?.leaderName && matchedContractor.leaderName.trim()) {
    result.leaderId = matchedContractor.leaderId || result.leaderId;
    result.leaderName = matchedContractor.leaderName.trim();
    result.corlapName = matchedContractor.leaderName.trim();
  } else {
    result.distributionStatus = 'unmapped_leader';
    result.distributionNotes = `Belum Terdistribusi: Contractor '${canonicalContractorName}' belum memiliki Leader aktif.`;
    return {
      ticket: result,
      status: 'unmapped_leader',
      reason: result.distributionNotes
    };
  }

  // Step 6: Validate Appointment Date & preserve Slot Time
  if (!result.appointmentDate) {
    result.distributionStatus = 'schedule_not_available';
    result.distributionNotes = 'Tanggal kunjungan (Appointment Date) belum ditentukan.';
    return {
      ticket: result,
      status: 'schedule_not_available',
      reason: result.distributionNotes
    };
  }

  // Step 7: Check Installer assignment
  if (result.installerName && result.installerName.trim()) {
    result.statusWOInstaller = result.statusWOInstaller && result.statusWOInstaller !== 'Unassigned'
      ? result.statusWOInstaller
      : 'Assigned';
  } else {
    result.statusWOInstaller = 'Unassigned';
  }

  result.distributionStatus = 'distributed';
  result.distributionNotes = `Terdistribusi otomatis ke Leader ${result.leaderName} (${canonicalContractorName}${result.area ? ` - ${result.area}` : ''}).`;

  return {
    ticket: result,
    status: 'distributed',
    reason: result.distributionNotes
  };
}

export function autoDistributeTicket(
  ticket: Partial<Ticket>,
  contractors: Contractor[],
  coverageAreas: CoverageArea[],
  users: User[] = []
): Partial<Ticket> {
  const { ticket: res } = runWODistributionEngine(ticket, contractors, coverageAreas, 'super_admin', users);
  return res;
}

/**
 * Generate standard vendor acronym code (e.g. PT Mitra Jaringan Solusi -> MJS)
 */
export function generateContractorCode(name: string): string {
  if (!name) return 'VND';
  const clean = name.replace(/^(PT|CV|UD|PO|KOP|KOPERASI)\.?\s+/i, '').trim();
  const words = clean.split(/\s+/).filter(w => w.length > 0);
  if (words.length >= 2) {
    const letters = words.map(w => w[0]).join('').toUpperCase();
    return letters.slice(0, 5);
  }
  if (words.length === 1 && words[0].length >= 3) {
    return words[0].slice(0, 4).toUpperCase();
  }
  return clean.slice(0, 4).toUpperCase() || 'VND';
}

/**
 * Extract, reconcile, and dynamically recognize Contractor Categories from raw imported rows
 */
export function extractContractorsFromRawRows(
  rawRows: Record<string, string>[],
  headerToCanonicalMap: Record<string, CanonicalFieldConfig | null>,
  existingContractors: Contractor[] = [],
  existingCoverageAreas: CoverageArea[] = []
): {
  detectedContractors: DetectedImportContractor[];
  mergedContractors: Contractor[];
  mergedCoverageAreas: CoverageArea[];
  newCoverageAreaNames: string[];
} {
  const contractorMap = new Map<string, {
    rawName: string;
    areas: Set<string>;
    clusters: Set<string>;
    leaders: Set<string>;
    phones: Set<string>;
    count: number;
  }>();

  const allAreasDetected = new Set<string>();

  rawRows.forEach(row => {
    let contractorName = '';
    let area = '';
    let cluster = '';
    let leader = '';
    let phone = '';

    Object.entries(row).forEach(([rawH, val]) => {
      const v = val !== undefined && val !== null ? String(val).trim() : '';
      if (!v) return;
      const matched = headerToCanonicalMap[rawH];
      if (!matched) return;

      if (matched.canonicalField === 'contractorName') {
        contractorName = v;
      } else if (matched.canonicalField === 'area') {
        area = v;
      } else if (matched.canonicalField === 'clusterName') {
        cluster = v;
      } else if (matched.canonicalField === 'corlapName' || matched.canonicalField === 'leaderName') {
        leader = v;
      } else if (matched.canonicalField === 'corlapContact') {
        phone = v;
      }
    });

    if (area) allAreasDetected.add(area);

    if (contractorName) {
      const key = contractorName.toLowerCase().trim();
      if (!contractorMap.has(key)) {
        contractorMap.set(key, {
          rawName: contractorName,
          areas: new Set<string>(),
          clusters: new Set<string>(),
          leaders: new Set<string>(),
          phones: new Set<string>(),
          count: 0
        });
      }
      const entry = contractorMap.get(key)!;
      entry.count++;
      if (area) entry.areas.add(area);
      if (cluster) entry.clusters.add(cluster);
      if (leader) entry.leaders.add(leader);
      if (phone) entry.phones.add(phone);
    }
  });

  const detectedContractors: DetectedImportContractor[] = [];
  const mergedContractors: Contractor[] = [...existingContractors];

  contractorMap.forEach((data, key) => {
    // Check if contractor already registered in master data
    const existingIndex = mergedContractors.findIndex(
      c => c.name.toLowerCase() === key ||
           (c.code || '').toLowerCase() === key ||
           c.name.toLowerCase().includes(key) ||
           key.includes(c.name.toLowerCase())
    );

    const areasList = Array.from(data.areas);
    const clustersList = Array.from(data.clusters);
    const leaderName = Array.from(data.leaders)[0] || '';
    const phone = Array.from(data.phones)[0] || '';

    if (existingIndex >= 0) {
      const existing = mergedContractors[existingIndex];
      // Merge coverage areas so coverage_mismatch doesn't block valid WOs
      const combinedAreas = Array.from(new Set([...(existing.coverageAreas || []), ...areasList]));
      mergedContractors[existingIndex] = {
        ...existing,
        coverageAreas: combinedAreas,
        leaderName: existing.leaderName || leaderName || undefined,
        phone: existing.phone || phone || undefined
      };

      const existingDetected = detectedContractors.find(
        dc => (existing.id && dc.id === existing.id) ||
              dc.name.toLowerCase().trim() === existing.name.toLowerCase().trim()
      );
      if (existingDetected) {
        existingDetected.woCount += data.count;
        existingDetected.coverageAreas = Array.from(new Set([...existingDetected.coverageAreas, ...combinedAreas]));
        existingDetected.clusters = Array.from(new Set([...(existingDetected.clusters || []), ...clustersList]));
      } else {
        detectedContractors.push({
          id: existing.id,
          name: existing.name,
          code: existing.code,
          coverageAreas: combinedAreas,
          clusters: clustersList,
          leaderName: existing.leaderName || leaderName || undefined,
          phone: existing.phone || phone || undefined,
          email: existing.email,
          isNew: false,
          woCount: data.count
        });
      }
    } else {
      // Newly detected contractor from import! Register automatically if not already added
      const code = generateContractorCode(data.rawName);
      const alreadyDetected = detectedContractors.find(
        dc => dc.name.toLowerCase().trim() === data.rawName.toLowerCase().trim() ||
              (dc.code && dc.code.toLowerCase().trim() === code.toLowerCase().trim())
      );
      if (alreadyDetected) {
        alreadyDetected.woCount += data.count;
        alreadyDetected.coverageAreas = Array.from(new Set([...alreadyDetected.coverageAreas, ...areasList]));
        alreadyDetected.clusters = Array.from(new Set([...(alreadyDetected.clusters || []), ...clustersList]));
      } else {
        const newId = 'c-imp-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4);
        const newContractor: Contractor = {
          id: newId,
          name: data.rawName,
          code,
          coverageAreas: areasList.length > 0 ? areasList : ['Jabodetabek'],
          leaderName: leaderName || undefined,
          phone: phone || undefined,
          email: `ops@${code.toLowerCase()}.morajaws.net`,
          active: true,
          createdAt: new Date().toISOString()
        };

        mergedContractors.push(newContractor);
        detectedContractors.push({
          id: newId,
          name: data.rawName,
          code,
          coverageAreas: newContractor.coverageAreas,
          clusters: clustersList,
          leaderName: leaderName || undefined,
          phone: phone || undefined,
          email: newContractor.email,
          isNew: true,
          woCount: data.count
        });
      }
    }
  });

  // Strict deduplication for detectedContractors
  const uniqueDetected: DetectedImportContractor[] = [];
  const seenDetectedIds = new Set<string>();
  const seenDetectedNames = new Set<string>();
  for (const dc of detectedContractors) {
    const idKey = (dc.id || '').trim();
    const nameKey = (dc.name || '').trim().toLowerCase();
    if (idKey && seenDetectedIds.has(idKey)) continue;
    if (nameKey && seenDetectedNames.has(nameKey)) continue;
    if (idKey) seenDetectedIds.add(idKey);
    if (nameKey) seenDetectedNames.add(nameKey);
    uniqueDetected.push(dc);
  }

  // Reconcile coverage areas
  const mergedCoverageAreas: CoverageArea[] = [...existingCoverageAreas];
  const newCoverageAreaNames: string[] = [];

  allAreasDetected.forEach(areaName => {
    const exists = mergedCoverageAreas.some(ca => ca.name.toLowerCase() === areaName.toLowerCase());
    if (!exists) {
      newCoverageAreaNames.push(areaName);
      mergedCoverageAreas.push({
        id: 'area-imp-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
        name: areaName,
        clusters: [],
        active: true
      });
    }
  });

  return {
    detectedContractors: uniqueDetected,
    mergedContractors,
    mergedCoverageAreas,
    newCoverageAreaNames
  };
}

/**
 * Extract contractors and coverage areas from an array of Partial<Ticket> (used during bulkImportTickets)
 */
export function extractContractorsFromTickets(
  tickets: Partial<Ticket>[],
  existingContractors: Contractor[] = [],
  existingCoverageAreas: CoverageArea[] = []
): {
  newContractors: Contractor[];
  updatedContractors: Contractor[];
  newCoverageAreas: CoverageArea[];
} {
  const newContractors: Contractor[] = [];
  const updatedContractors: Contractor[] = [];
  const mergedContractorMap = new Map<string, Contractor>();

  existingContractors.forEach(c => {
    mergedContractorMap.set(c.name.toLowerCase().trim(), { ...c });
  });

  const existingAreaNames = new Set(existingCoverageAreas.map(a => a.name.toLowerCase().trim()));
  const newCoverageAreas: CoverageArea[] = [];

  tickets.forEach(t => {
    const rawT = t as Record<string, any>;
    const contractorName = (t.contactorName || t.contractorName || rawT.contractor || rawT['kategori kontraktor'] || rawT.vendor || rawT.mitra || '').trim();
    const area = (t.area || rawT.coverageArea || '').trim();
    const cluster = (t.clusterName || '').trim();
    const leader = (t.corlapName || t.leaderName || '').trim();
    const phone = (t.corlapContact || '').trim();

    if (area && !existingAreaNames.has(area.toLowerCase())) {
      existingAreaNames.add(area.toLowerCase());
      newCoverageAreas.push({
        id: 'area-imp-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
        name: area,
        clusters: cluster ? [cluster] : [],
        active: true
      });
    }

    if (contractorName) {
      const key = contractorName.toLowerCase();
      let matchedContractor: Contractor | undefined;

      for (const [k, c] of mergedContractorMap.entries()) {
        if (k === key || c.code.toLowerCase() === key || k.includes(key) || key.includes(k)) {
          matchedContractor = c;
          break;
        }
      }

      if (matchedContractor) {
        let changed = false;
        if (area && !matchedContractor.coverageAreas.some(ca => ca.toLowerCase() === area.toLowerCase())) {
          matchedContractor.coverageAreas.push(area);
          changed = true;
        }
        if (!matchedContractor.leaderName && leader) {
          matchedContractor.leaderName = leader;
          changed = true;
        }
        if (!matchedContractor.phone && phone) {
          matchedContractor.phone = phone;
          changed = true;
        }
        if (changed && !updatedContractors.some(c => c.id === matchedContractor!.id)) {
          updatedContractors.push(matchedContractor);
        }
      } else {
        const code = generateContractorCode(contractorName);
        const newC: Contractor = {
          id: 'c-imp-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
          name: contractorName,
          code,
          coverageAreas: area ? [area] : ['Jabodetabek'],
          leaderName: leader || undefined,
          phone: phone || undefined,
          email: `ops@${code.toLowerCase()}.morajaws.net`,
          active: true,
          createdAt: new Date().toISOString()
        };
        mergedContractorMap.set(key, newC);
        newContractors.push(newC);
      }
    }
  });

  // Deduplicate newContractors
  const uniqueNewContractors: Contractor[] = [];
  const seenNewIds = new Set<string>();
  const seenNewNames = new Set<string>();
  for (const c of newContractors) {
    const idKey = (c.id || '').trim();
    const nameKey = (c.name || '').trim().toLowerCase();
    if (idKey && seenNewIds.has(idKey)) continue;
    if (nameKey && seenNewNames.has(nameKey)) continue;
    if (idKey) seenNewIds.add(idKey);
    if (nameKey) seenNewNames.add(nameKey);
    uniqueNewContractors.push(c);
  }

  return {
    newContractors: uniqueNewContractors,
    updatedContractors,
    newCoverageAreas
  };
}

/**
 * WOFieldMappingEngine Main Processor:
 * Parses raw table rows (or Excel objects), preserves unmapped & unnamed columns in `additionalFields`,
 * validates WO format, uniqueness, and strict 7-digit Customer ID.
 */
export function processRawImportWithEngine(
  rawRows: Record<string, string>[],
  existingWoNumbers: Set<string>,
  contractors: Contractor[] = [],
  coverageAreas: CoverageArea[] = [],
  customConfigs: CanonicalFieldConfig[] = MASTER_CANONICAL_FIELDS,
  operatorRole: UserRole = 'super_admin',
  users: User[] = [],
  importMode: ImportMode = 'new'
): {
  importMode: ImportMode;
  sourceProfile: ImportSourceProfile;
  parsedRows: ParsedRowData[];
  validCount: number;
  problematicCount: number;
  duplicateCount: number;
  notFoundCount: number;
  invalidInstallerCount: number;
  readyToImportCount: number;
  unrecognizedHeaders: string[];
  ignoredHeaders: string[];
  duplicateHeaders: string[];
  detectedHeaders: string[];
  missingMandatoryHeaders: string[];
  headerCheckPassed: boolean;
  headerMappingInspection: ImportHeaderInspectionItem[];
  mappingConflicts: ImportMappingConflictInfo[];
  hasMappingConflicts: boolean;
  detectedContractors: DetectedImportContractor[];
  newCoverageAreas: string[];
} {
  if (rawRows.length === 0) {
    return {
      importMode,
      sourceProfile: 'custom',
      parsedRows: [],
      validCount: 0,
      problematicCount: 0,
      duplicateCount: 0,
      notFoundCount: 0,
      invalidInstallerCount: 0,
      readyToImportCount: 0,
      unrecognizedHeaders: [],
      ignoredHeaders: [],
      duplicateHeaders: [],
      detectedHeaders: [],
      missingMandatoryHeaders: [],
      headerCheckPassed: true,
      headerMappingInspection: [],
      mappingConflicts: [],
      hasMappingConflicts: false,
      detectedContractors: [],
      newCoverageAreas: []
    };
  }

  const normalizedExistingWoSet = new Set(
    Array.from(existingWoNumbers || [])
      .map(w => normalizeWoKeyForCompare(w))
      .filter(Boolean)
  );

  // 1. Detect headers (preserving ordered duplicate headers when available) & classify according to importMode
  const firstRowOrdered = getOrderedRowCells(rawRows[0]);
  const detectedHeaders =
    firstRowOrdered && firstRowOrdered.length > 0
      ? firstRowOrdered.map(c => c.header)
      : Object.keys(rawRows[0]);

  const sourceProfile = detectImportSourceProfile(detectedHeaders);
  const isMyRepublicProfile = sourceProfile === 'myrepublic' || sourceProfile === 'mixed';
  const headerClassification = analyzeImportHeaders(detectedHeaders, { importMode });
  const headerToCanonicalMap: Record<string, CanonicalFieldConfig | null> = {};
  const ignoredHeaders: string[] = [...headerClassification.ignoredHeaders];

  detectedHeaders.forEach((rawH, idx) => {
    const isUnnamed =
      !rawH || rawH.trim() === '' || rawH.startsWith('__EMPTY') || /^unnamed_column_\d+$/i.test(rawH.trim());
    const headerLabel = isUnnamed ? `UNNAMED_COLUMN_${idx + 1}` : rawH;
    const match = isUnnamed
      ? null
      : matchHeaderToCanonical(headerLabel, customConfigs, { sourceHeaders: detectedHeaders });
    headerToCanonicalMap[rawH] = match;
  });

  // 2. Check mandatory headers:
  //    - 'update': ONLY WO Number is mandatory (plus any optional whitelisted fields + Installer Name)
  //    - 'new' (Order_MYREP): Contactor Name is optional in file; Customer Mobile may cover Customer Phone
  const matchedCanonicalKeys = new Set(
    Object.values(headerToCanonicalMap)
      .filter((cfg): cfg is CanonicalFieldConfig => Boolean(cfg))
      .map(cfg => cfg.canonicalField)
  );
  const hasContractorHeader = matchedCanonicalKeys.has('contractorName');
  const hasPhone2Header = matchedCanonicalKeys.has('customerContact2');

  const missingMandatoryHeaders: string[] = [];
  const requiredColumnsForMode =
    importMode === 'update'
      ? MANDATORY_IMPORT_COLUMNS.filter(col => col.key === 'workOrderNumber')
      : MANDATORY_IMPORT_COLUMNS.filter(col => {
          if (isMyRepublicProfile && col.key === 'contractorName' && !hasContractorHeader) {
            return false;
          }
          return true;
        });

  requiredColumnsForMode.forEach(col => {
    let directMatch =
      matchedCanonicalKeys.has(col.key) ||
      (col.key === 'appointmentDate' && matchedCanonicalKeys.has('date'));
    if (!directMatch && isMyRepublicProfile && col.key === 'customerContact1' && hasPhone2Header) {
      directMatch = true;
    }
    if (!directMatch) {
      const aliasMatch = detectedHeaders.some(rawH => {
        if (isOrderMyRepSeparateCustomerIdHeader(rawH, detectedHeaders)) return false;
        const cleanHeader = normalizeImportHeaderName(rawH);
        return Boolean(cleanHeader) && col.aliases.some(a => normalizeImportHeaderName(a) === cleanHeader);
      });
      if (!aliasMatch) {
        missingMandatoryHeaders.push(col.label);
      }
    }
  });

  const headerCheckPassed = missingMandatoryHeaders.length === 0;

  // Automatically extract & reconcile Contractor Categories from imported rows
  const {
    detectedContractors,
    mergedContractors,
    mergedCoverageAreas,
    newCoverageAreaNames
  } = extractContractorsFromRawRows(rawRows, headerToCanonicalMap, contractors, coverageAreas);

  const parsedRows: ParsedRowData[] = [];
  const seenWosInBatch = new Set<string>();
  const invalidCanonicalKeysByHeader = new Map<string, string>();
  const markInvalidCanonicalKey = (canonicalKey: string, note: string) => {
    if (!invalidCanonicalKeysByHeader.has(canonicalKey)) {
      invalidCanonicalKeysByHeader.set(canonicalKey, note);
    }
  };

  let validCount = 0;
  let problematicCount = 0;
  let duplicateCount = 0;
  let notFoundCount = 0;
  let invalidInstallerCount = 0;

  rawRows.forEach((row, rowIndex) => {
    const mapped: Partial<Ticket> = {
      additionalFields: {},
      unmappedHeaders: []
    };
    const ignoredColumns: string[] = [];
    const validationErrors: string[] = [];
    let rowAppointmentDateMeta: DateParseResult | undefined = undefined;
    let rawAppointmentDateValue = '';

    // Centralized whitelist + priority + conflict extraction (single source of truth)
    const { payload: whitelistPayload, conflicts: rowConflicts } = extractWhitelistPayloadWithConflicts(row, {
      sourceHeaders: detectedHeaders
    });

    const orderedCells = getOrderedRowCells(row);
    const cellEntries: Array<{ rawHeader: string; rawVal: string }> = orderedCells
      ? orderedCells.map(c => ({ rawHeader: c.header, rawVal: String(c.value ?? '').trim() }))
      : Object.entries(row).map(([k, v]) => ({
          rawHeader: k,
          rawVal: v !== undefined && v !== null ? String(v).trim() : ''
        }));

    for (const { rawHeader } of cellEntries) {
      const isUnnamed =
        !rawHeader || rawHeader.trim() === '' || rawHeader.startsWith('__EMPTY') || /^unnamed_column_\d+$/i.test(rawHeader.trim());
      if (isUnnamed) continue;
      if (isInstallerNameHeader(rawHeader)) {
        if (importMode === 'new') {
          // Installer Name ignored completely in 'new' mode
        }
        continue;
      }
      if (!headerToCanonicalMap[rawHeader] && !matchWhitelistHeader(rawHeader, { sourceHeaders: detectedHeaders })) {
        ignoredColumns.push(rawHeader);
      }
    }

    if (whitelistPayload.woNumber) {
      const upperWo = String(whitelistPayload.woNumber).trim().toUpperCase();
      mapped.woNumber = upperWo;
      mapped.workOrderNumber = upperWo;
    }
    if (whitelistPayload.ticketDate) {
      const rawTd = String(whitelistPayload.ticketDate).trim();
      mapped.ticketDate = normalizeDate(rawTd) || rawTd;
    }
    if (whitelistPayload.ticketCategory || whitelistPayload.initialTicketCategory) {
      const cat = String(whitelistPayload.ticketCategory || whitelistPayload.initialTicketCategory).trim();
      mapped.ticketCategory = cat;
      mapped.initialTicketCategory = cat;
    }
    if (whitelistPayload.appointmentDate || whitelistPayload.date) {
      rawAppointmentDateValue = String(whitelistPayload.appointmentDate || whitelistPayload.date).trim();
      rowAppointmentDateMeta = parseAppointmentDate(rawAppointmentDateValue);
      if (rowAppointmentDateMeta.isValid && rowAppointmentDateMeta.date) {
        mapped.appointmentDate = rowAppointmentDateMeta.date;
        mapped.date = rowAppointmentDateMeta.date;
      }
    }
    if (whitelistPayload.slotTime) {
      mapped.slotTime = normalizeSlotTime(String(whitelistPayload.slotTime));
    }
    if (whitelistPayload.idCustomer || whitelistPayload.customerId) {
      const cidStr = String(whitelistPayload.idCustomer || whitelistPayload.customerId).trim();
      mapped.idCustomer = cidStr;
      mapped.customerId = cidStr;
    }
    if (whitelistPayload.customerName || whitelistPayload.endUserName) {
      const nameStr = String(whitelistPayload.customerName || whitelistPayload.endUserName).trim();
      mapped.customerName = nameStr;
      mapped.endUserName = nameStr;
    }
    if (whitelistPayload.customerPhone || whitelistPayload.customerContact1) {
      const p1 = String(whitelistPayload.customerPhone || whitelistPayload.customerContact1).trim();
      const { normalized } = normalizePhone(p1);
      mapped.customerPhone = p1;
      mapped.customerContact1 = p1;
      mapped.customerPhoneNormalized = normalized;
    }
    if (whitelistPayload.customerContact2) {
      mapped.customerContact2 = String(whitelistPayload.customerContact2).trim();
    }
    if (whitelistPayload.customerContact3) {
      mapped.customerContact3 = String(whitelistPayload.customerContact3).trim();
    }
    if (whitelistPayload.area) mapped.area = String(whitelistPayload.area).trim();
    if (whitelistPayload.clusterName) mapped.clusterName = String(whitelistPayload.clusterName).trim();
    if (whitelistPayload.streetName) mapped.streetName = String(whitelistPayload.streetName).trim();
    if (whitelistPayload.streetAlternatif) mapped.streetAlternatif = String(whitelistPayload.streetAlternatif).trim();
    if (whitelistPayload.statusWOAgent) mapped.statusWOAgent = String(whitelistPayload.statusWOAgent).trim();
    if (whitelistPayload.installationType) mapped.installationType = String(whitelistPayload.installationType).trim();
    if (whitelistPayload.homepassType) mapped.homepassType = String(whitelistPayload.homepassType).trim();
    if (whitelistPayload.homepassDetailId) mapped.homepassDetailId = String(whitelistPayload.homepassDetailId).trim();
    if (whitelistPayload.oltCode) mapped.oltCode = String(whitelistPayload.oltCode).trim().toUpperCase();
    if (whitelistPayload.fdtCode) mapped.fdtCode = String(whitelistPayload.fdtCode).trim().toUpperCase();
    if (whitelistPayload.fatCode) mapped.fatCode = String(whitelistPayload.fatCode).trim().toUpperCase();
    if (whitelistPayload.contactorName || whitelistPayload.contractorName) {
      const cName = String(whitelistPayload.contactorName || whitelistPayload.contractorName).trim();
      mapped.contactorName = cName;
      mapped.contractorName = cName;
    }

    // Preserve explicit update-mode installerName
    if (importMode === 'update') {
      const instFromRow = extractInstallerNameFromInput(row);
      if (instFromRow) {
        mapped.installerName = instFromRow;
      }
    }

    if (importMode === 'new') {
      // Run WODistributionEngine and STRICTLY strip all installer assignment fields in 'new' mode
      const distResult = runWODistributionEngine(mapped, mergedContractors, mergedCoverageAreas, operatorRole, users);
      Object.assign(mapped, distResult.ticket);
      const stripped = stripAssignmentFieldsFromPayload(mapped, { resetStatusToUnassigned: true });
      for (const k of Object.keys(mapped)) {
        if (!(k in stripped)) {
          delete (mapped as Record<string, any>)[k];
        }
      }
      Object.assign(mapped, stripped);
      mapped.additionalFields = {};
      mapped.unmappedHeaders = [];
    } else {
      // Update WO mode: only enrich contractor/leader metadata if contractor was supplied; never clear statusWOInstaller when Installer Name is blank
      if (mapped.contactorName || mapped.contractorName) {
        const distResult = runWODistributionEngine(mapped, mergedContractors, mergedCoverageAreas, operatorRole, users);
        if (distResult.ticket.contractorId) mapped.contractorId = distResult.ticket.contractorId;
        if (distResult.ticket.contractorName) mapped.contractorName = distResult.ticket.contractorName;
        if (distResult.ticket.contactorName) mapped.contactorName = distResult.ticket.contactorName;
        if (distResult.ticket.leaderId) mapped.leaderId = distResult.ticket.leaderId;
        if (distResult.ticket.leaderName) mapped.leaderName = distResult.ticket.leaderName;
        if (distResult.ticket.leaderContact) mapped.leaderContact = distResult.ticket.leaderContact;
        if (distResult.ticket.corlapName) mapped.corlapName = distResult.ticket.corlapName;
      }
      mapped.additionalFields = {};
      mapped.unmappedHeaders = [];
    }

    const emptyFields: string[] = [];
    const formatErrors: string[] = [];
    const problematicColumns: string[] = [];
    const mappingConflictErrors: string[] = rowConflicts.map(c => c.reason);
    for (const c of rowConflicts) {
      problematicColumns.push(c.targetFieldLabel);
    }

    const woNumVal = (mapped.woNumber || mapped.workOrderNumber || '').trim().toUpperCase();
    const canonWo = normalizeWoKeyForCompare(woNumVal);
    let isDuplicate = false;
    let dupReason = '';
    let isWoNotFound = false;
    let woNotFoundReason = '';
    let installerStatus: ParsedRowData['installerStatus'] = 'none';
    let installerErrorReason = '';

    if (importMode === 'update') {
      // Primary matching key: WO Number ONLY (never match by customerName alone)
      if (!woNumVal) {
        emptyFields.push('WO Number');
        problematicColumns.push('WO Number');
        markInvalidCanonicalKey('woNumber', 'WO Number kosong pada sebagian baris');
      } else if (!isValidWoNumber(woNumVal)) {
        formatErrors.push(`Format nomor WO '${woNumVal}' tidak valid (contoh: WO20267399330)`);
        problematicColumns.push('WO Number');
        markInvalidCanonicalKey('woNumber', `Format WO "${woNumVal}" tidak valid`);
      } else if (seenWosInBatch.has(canonWo)) {
        isDuplicate = true;
        dupReason = `Nomor WO ${woNumVal} duplikat dalam file update yang sama`;
        problematicColumns.push('WO Number');
      } else {
        seenWosInBatch.add(canonWo);
        if (!normalizedExistingWoSet.has(canonWo)) {
          isWoNotFound = true;
          woNotFoundReason = `Nomor WO ${woNumVal} tidak ditemukan di database WO aktif`;
          problematicColumns.push('WO Number');
        }
      }

      // Optional fields: validate ONLY if provided (non-empty)
      const custIdVal = (mapped.idCustomer || mapped.customerId || '').trim();
      if (custIdVal && !isValidCustomerId(custIdVal)) {
        formatErrors.push(`Customer ID '${custIdVal}' tidak valid (harus 7 digit angka)`);
        problematicColumns.push('Customer ID');
        markInvalidCanonicalKey('idCustomer', `Customer ID "${custIdVal}" bukan 7 digit angka`);
      }

      const phoneVal = (mapped.customerPhone || mapped.customerContact1 || '').trim();
      if (phoneVal) {
        const { valid: phoneValid } = normalizePhone(phoneVal);
        if (!phoneValid && phoneVal.replace(/\D/g, '').length < 8) {
          formatErrors.push(`Nomor telepon pelanggan '${phoneVal}' tidak valid`);
          problematicColumns.push('Customer Phone');
          markInvalidCanonicalKey('customerPhone', `Nomor telepon "${phoneVal}" tidak valid`);
        }
      }

      const phone2Val = (mapped.customerContact2 || '').trim();
      if (phone2Val) {
        const { valid: phone2Valid } = normalizePhone(phone2Val);
        if (!phone2Valid && phone2Val.replace(/\D/g, '').length < 8) {
          formatErrors.push(`Nomor telepon 2 pelanggan '${phone2Val}' tidak valid`);
          problematicColumns.push('Customer Phone2');
          markInvalidCanonicalKey('customerContact2', `Nomor telepon 2 "${phone2Val}" tidak valid`);
        }
      }

      if (rawAppointmentDateValue) {
        const parsedCheck: DateParseResult = rowAppointmentDateMeta || parseAppointmentDate(rawAppointmentDateValue);
        if (!parsedCheck.isValid || !parsedCheck.date) {
          formatErrors.push(parsedCheck.error || `Format tanggal Appointment Date '${rawAppointmentDateValue}' tidak valid`);
          problematicColumns.push('Appointment Date');
          markInvalidCanonicalKey('date', `Tanggal "${rawAppointmentDateValue}" tidak valid`);
        } else {
          mapped.appointmentDate = parsedCheck.date;
          mapped.date = parsedCheck.date;
        }
      }

      // Installer Name mapping & validation (preserve existing if blank)
      const incomingInstaller = extractInstallerNameFromInput(mapped, row);
      if (incomingInstaller) {
        if (users && users.length > 0) {
          const instRes = resolveInstallerForUpdateImport(incomingInstaller, users, {
            contractorId: mapped.contractorId,
            contractorName: mapped.contractorName || mapped.contactorName
          });
          if (instRes.status === 'matched' && instRes.installer) {
            installerStatus = 'matched';
            mapped.installerId = instRes.installer.id;
            mapped.installerUid = instRes.installer.id;
            mapped.assignedTo = instRes.installer.id;
            mapped.assignedToUid = instRes.installer.id;
            mapped.installerName = instRes.installer.name;
            if (instRes.installer.phone) mapped.installerContact = instRes.installer.phone;
            if (instRes.installer.email) mapped.installerEmail = instRes.installer.email;
          } else if (instRes.status !== 'empty') {
            installerStatus = instRes.status;
            installerErrorReason = instRes.reason || `Installer '${incomingInstaller}' tidak valid`;
            problematicColumns.push('Installer Name');
            markInvalidCanonicalKey('installerName', installerErrorReason);
          }
        } else {
          mapped.installerName = incomingInstaller;
        }
      }
    } else {
      // STRICT 'new' (Import WO Baru) ROW VALIDATION
      const custIdVal = (mapped.idCustomer || mapped.customerId || '').trim();
      if (!custIdVal) {
        emptyFields.push('Customer ID');
        problematicColumns.push('Customer ID');
        markInvalidCanonicalKey('idCustomer', 'Customer ID (Customer No) kosong');
      } else if (!isValidCustomerId(custIdVal)) {
        formatErrors.push(`Customer ID '${custIdVal}' tidak valid (harus 7 digit angka)`);
        problematicColumns.push('Customer ID');
        markInvalidCanonicalKey('idCustomer', `Customer ID "${custIdVal}" bukan 7 digit angka`);
      }

      if (!woNumVal) {
        emptyFields.push('WO Number');
        problematicColumns.push('WO Number');
        markInvalidCanonicalKey('woNumber', 'WO Number kosong');
      } else if (!isValidWoNumber(woNumVal)) {
        formatErrors.push(`Format nomor WO '${woNumVal}' tidak valid (contoh: WO20267399330)`);
        problematicColumns.push('WO Number');
        markInvalidCanonicalKey('woNumber', `Format WO "${woNumVal}" tidak valid`);
      } else if (seenWosInBatch.has(canonWo)) {
        isDuplicate = true;
        dupReason = `Nomor WO ${woNumVal} duplikat dalam file impor`;
        problematicColumns.push('WO Number');
      } else if (normalizedExistingWoSet.has(canonWo)) {
        isDuplicate = true;
        dupReason = `Nomor WO ${woNumVal} sudah ada di database Supabase PostgreSQL (duplikat dicegah)`;
        problematicColumns.push('WO Number');
      } else {
        seenWosInBatch.add(canonWo);
      }

      const streetVal = (mapped.streetName || '').trim();
      if (!streetVal) {
        emptyFields.push('Street Name');
        problematicColumns.push('Street Name');
      }

      const clusterVal = (mapped.clusterName || '').trim();
      if (!clusterVal) {
        emptyFields.push('Cluster Name');
        problematicColumns.push('Cluster Name');
      }

      const fatVal = (mapped.fatCode || '').trim();
      if (!fatVal) {
        emptyFields.push('FAT');
        problematicColumns.push('FAT');
      }

      const fdtVal = (mapped.fdtCode || '').trim();
      if (!fdtVal) {
        emptyFields.push('FDT');
        problematicColumns.push('FDT');
      }

      const phoneVal = (mapped.customerPhone || mapped.customerContact1 || '').trim();
      const phone2Val = (mapped.customerContact2 || '').trim();
      if (!phoneVal && !(isMyRepublicProfile && phone2Val)) {
        emptyFields.push('Customer Phone');
        problematicColumns.push('Customer Phone');
      } else {
        if (phoneVal) {
          const { valid: phoneValid } = normalizePhone(phoneVal);
          if (!phoneValid && phoneVal.replace(/\D/g, '').length < 8) {
            formatErrors.push(`Nomor telepon pelanggan '${phoneVal}' tidak valid`);
            problematicColumns.push('Customer Phone');
            markInvalidCanonicalKey('customerPhone', `Nomor telepon "${phoneVal}" tidak valid`);
          }
        }
        if (phone2Val) {
          const { valid: phone2Valid } = normalizePhone(phone2Val);
          if (!phone2Valid && phone2Val.replace(/\D/g, '').length < 8) {
            formatErrors.push(`Nomor telepon 2 pelanggan '${phone2Val}' tidak valid`);
            problematicColumns.push('Customer Phone2');
            markInvalidCanonicalKey('customerContact2', `Nomor telepon 2 "${phone2Val}" tidak valid`);
          }
        }
      }

      const contractorVal = (mapped.contractorName || mapped.contactorName || '').trim();
      if (!contractorVal && !(isMyRepublicProfile && !hasContractorHeader)) {
        emptyFields.push('Contractor Name');
        problematicColumns.push('Contractor Name');
      }

      const areaVal = (mapped.area || '').trim();
      if (!areaVal) {
        emptyFields.push('Area');
        problematicColumns.push('Area');
      }

      const rawApptInput = rawAppointmentDateValue || mapped.appointmentDate || '';
      if (!rawApptInput) {
        emptyFields.push('Appointment Date');
        problematicColumns.push('Appointment Date');
        markInvalidCanonicalKey('date', 'Appointment Date kosong pada sebagian baris');
      } else {
        const parsedCheck: DateParseResult = rowAppointmentDateMeta || parseAppointmentDate(rawApptInput);
        if (!parsedCheck.isValid || !parsedCheck.date) {
          formatErrors.push(parsedCheck.error || `Format tanggal Appointment Date '${rawApptInput}' tidak valid`);
          problematicColumns.push('Appointment Date');
          markInvalidCanonicalKey('date', `Tanggal "${rawApptInput}" tidak valid`);
        } else {
          mapped.appointmentDate = parsedCheck.date;
          mapped.date = parsedCheck.date;
        }
      }
    }

    // Determine Status Type (mapping conflicts always block validity)
    let statusType: ImportRowStatusType;

    if (mappingConflictErrors.length > 0) {
      statusType = 'FORMAT TIDAK VALID';
      validationErrors.push(...mappingConflictErrors);
    } else if (isDuplicate) {
      statusType = 'WO DUPLIKAT';
      validationErrors.push(dupReason);
    } else if (!headerCheckPassed) {
      statusType = 'HEADER TIDAK DITEMUKAN';
      validationErrors.push(`Header wajib tidak ditemukan pada file: ${missingMandatoryHeaders.join(', ')}`);
    } else if (emptyFields.length > 0) {
      statusType = 'DATA KOSONG';
      validationErrors.push(`Kolom wajib kosong: ${emptyFields.join(', ')}`);
    } else if (isWoNotFound) {
      statusType = 'WO TIDAK DITEMUKAN';
      validationErrors.push(woNotFoundReason);
    } else if (installerErrorReason) {
      statusType = 'INSTALLER TIDAK VALID';
      validationErrors.push(installerErrorReason);
    } else if (formatErrors.length > 0) {
      statusType = 'FORMAT TIDAK VALID';
      validationErrors.push(...formatErrors);
    } else {
      statusType = 'VALID';
    }

    const isValid = statusType === 'VALID' && !isDuplicate && mappingConflictErrors.length === 0;

    if (isDuplicate) duplicateCount++;
    if (isWoNotFound) notFoundCount++;
    if (installerErrorReason) invalidInstallerCount++;
    if (isValid) validCount++; else problematicCount++;

    parsedRows.push({
      rowIndex,
      raw: row,
      mapped,
      isValid,
      statusType,
      problematicColumns: Array.from(new Set(problematicColumns)),
      validationErrors,
      ...(mappingConflictErrors.length > 0 ? { mappingConflictErrors } : {}),
      isDuplicate,
      unrecognizedColumns: [],
      ignoredColumns: Array.from(new Set(ignoredColumns)),
      importMode,
      installerStatus,
      appointmentDateMeta: rowAppointmentDateMeta
    });
  });

  const inspectionResult = buildImportHeaderInspection({
    rawHeaders: detectedHeaders,
    rows: rawRows,
    importMode,
    invalidCanonicalKeysByHeader
  });

  const readyToImportCount = parsedRows.filter(r => r.isValid && !r.isDuplicate).length;

  return {
    importMode,
    sourceProfile: inspectionResult.sourceProfile,
    parsedRows,
    validCount,
    problematicCount,
    duplicateCount,
    notFoundCount,
    invalidInstallerCount,
    readyToImportCount,
    unrecognizedHeaders: ignoredHeaders,
    ignoredHeaders,
    duplicateHeaders: headerClassification.duplicateHeaders,
    detectedHeaders,
    missingMandatoryHeaders,
    headerCheckPassed,
    headerMappingInspection: inspectionResult.headerMappingInspection,
    mappingConflicts: inspectionResult.mappingConflicts,
    hasMappingConflicts: inspectionResult.hasMappingConflicts,
    detectedContractors,
    newCoverageAreas: newCoverageAreaNames
  };
}
