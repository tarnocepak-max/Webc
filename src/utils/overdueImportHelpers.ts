import type { RescheduleImportParsedRowInput } from '../types/index.ts';

export interface StrictImportDateParseResult {
  valid: boolean;
  date: string | null;
  isEmpty: boolean;
  isAmbiguous: boolean;
  rawValue: string;
  formatDetected?: string;
  error?: string;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12
};

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function validateCalendarYmd(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 2000 || year > 2099 || month < 1 || month > 12) return null;
  const maxDays = getDaysInMonth(year, month);
  if (day < 1 || day > maxDays) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Deterministic WIB-safe strict Appointment Date parser for Overdue WO Reschedule Import.
 * - Rejects empty/placeholder values
 * - Handles Excel numeric serial dates accurately without UTC-day shift
 * - Handles JS Date / Firestore-like timestamp objects in Asia/Jakarta (WIB)
 * - Accepts unambiguous YYYY-MM-DD, YYYY/MM/DD, named months (27 Nov 2026), and DD/MM/YYYY with DD > 12
 * - Rejects ambiguous DD/MM/YYYY vs MM/DD/YYYY numeric strings (e.g. 04/05/2026 or 05/25/2026)
 */
export function parseImportAppointmentDateStrict(input: unknown): StrictImportDateParseResult {
  if (input === null || input === undefined) {
    return {
      valid: false,
      date: null,
      isEmpty: true,
      isAmbiguous: false,
      rawValue: '',
      error: 'Appointment Date baru kosong.'
    };
  }

  if (typeof input === 'object') {
    let dateObj: Date | null = null;
    if (typeof (input as any).toDate === 'function') {
      try {
        dateObj = (input as any).toDate();
      } catch {}
    } else if (typeof (input as any).seconds === 'number') {
      dateObj = new Date((input as any).seconds * 1000);
    } else if (input instanceof Date) {
      dateObj = input;
    }

    if (dateObj && !isNaN(dateObj.getTime())) {
      const formatted = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(dateObj);
      return {
        valid: true,
        date: formatted,
        isEmpty: false,
        isAmbiguous: false,
        rawValue: dateObj.toISOString(),
        formatDetected: 'date_object_wib'
      };
    }
  }

  const rawStr = String(input).trim();
  const lowerRaw = rawStr.toLowerCase();
  if (
    !rawStr ||
    rawStr === '-' ||
    lowerRaw === 'null' ||
    lowerRaw === 'undefined' ||
    lowerRaw === 'kosong / invalid' ||
    lowerRaw === 'tidak valid'
  ) {
    return {
      valid: false,
      date: null,
      isEmpty: true,
      isAmbiguous: false,
      rawValue: rawStr,
      error: 'Appointment Date baru kosong.'
    };
  }

  // Excel serial number (e.g. 46353 -> 2026-11-27, UTC epoch-shifted strictly on calendar integer)
  const numericVal =
    typeof input === 'number'
      ? input
      : /^\d+(\.\d+)?$/.test(rawStr)
      ? Number(rawStr)
      : NaN;
  if (!Number.isNaN(numericVal) && numericVal >= 30000 && numericVal <= 75000) {
    const serialInt = Math.floor(numericVal);
    const utcMs = (serialInt - 25569) * 86400000;
    const d = new Date(utcMs);
    const formatted = validateCalendarYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    if (formatted) {
      return {
        valid: true,
        date: formatted,
        isEmpty: false,
        isAmbiguous: false,
        rawValue: rawStr,
        formatDetected: 'excel_serial_number'
      };
    }
  }

  // Full ISO timestamp with TZ (e.g. 2026-11-26T17:00:00.000Z -> 2026-11-27 WIB)
  if (rawStr.includes('T') && (rawStr.endsWith('Z') || rawStr.includes('+') || /-\d{2}:\d{2}$/.test(rawStr))) {
    const d = new Date(rawStr);
    if (!isNaN(d.getTime())) {
      const formatted = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(d);
      return {
        valid: true,
        date: formatted,
        isEmpty: false,
        isAmbiguous: false,
        rawValue: rawStr,
        formatDetected: 'iso_timestamp_wib'
      };
    }
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD (with optional time suffix)
  const isoMatch = rawStr.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T].*)?$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    const formatted = validateCalendarYmd(year, month, day);
    if (!formatted) {
      return {
        valid: false,
        date: null,
        isEmpty: false,
        isAmbiguous: false,
        rawValue: rawStr,
        error: `Tanggal "${rawStr}" tidak valid menurut kalender Masehi.`
      };
    }
    return {
      valid: true,
      date: formatted,
      isEmpty: false,
      isAmbiguous: false,
      rawValue: rawStr,
      formatDetected: 'iso_yyyy_mm_dd'
    };
  }

  // Named month formats: "27 Nov 2026", "27-November-2026", "27 Des 2026"
  const namedMatch = rawStr.match(/^(\d{1,2})[\s/.-]+([A-Za-z]+)[\s/.-]+(\d{4})$/);
  if (namedMatch) {
    const day = parseInt(namedMatch[1], 10);
    const monthKey = namedMatch[2].trim().toLowerCase();
    const year = parseInt(namedMatch[3], 10);
    const month = MONTH_NAME_MAP[monthKey];
    if (month) {
      const formatted = validateCalendarYmd(year, month, day);
      if (formatted) {
        return {
          valid: true,
          date: formatted,
          isEmpty: false,
          isAmbiguous: false,
          rawValue: rawStr,
          formatDetected: 'named_month_d_mmm_yyyy'
        };
      }
      return {
        valid: false,
        date: null,
        isEmpty: false,
        isAmbiguous: false,
        rawValue: rawStr,
        error: `Tanggal "${rawStr}" tidak valid menurut kalender Masehi.`
      };
    }
  }

  // Numeric delimited formats: A/B/YYYY, A-B-YYYY, A.B.YYYY
  const delimitedMatch = rawStr.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (delimitedMatch) {
    const firstPart = parseInt(delimitedMatch[1], 10);
    const secondPart = parseInt(delimitedMatch[2], 10);
    const year = parseInt(delimitedMatch[3], 10);

    if (firstPart > 12 && secondPart >= 1 && secondPart <= 12) {
      const formatted = validateCalendarYmd(year, secondPart, firstPart);
      if (!formatted) {
        return {
          valid: false,
          date: null,
          isEmpty: false,
          isAmbiguous: false,
          rawValue: rawStr,
          error: `Tanggal "${rawStr}" tidak valid menurut kalender Masehi.`
        };
      }
      return {
        valid: true,
        date: formatted,
        isEmpty: false,
        isAmbiguous: false,
        rawValue: rawStr,
        formatDetected: 'dd_mm_yyyy_unambiguous'
      };
    }

    if (firstPart === secondPart && firstPart >= 1 && firstPart <= 12) {
      const formatted = validateCalendarYmd(year, firstPart, secondPart);
      if (formatted) {
        return {
          valid: true,
          date: formatted,
          isEmpty: false,
          isAmbiguous: false,
          rawValue: rawStr,
          formatDetected: 'same_day_month_unambiguous'
        };
      }
    }

    // Reject ambiguous DD/MM vs MM/DD (both <= 12 and unequal, or US MM/DD where secondPart > 12)
    return {
      valid: false,
      date: null,
      isEmpty: false,
      isAmbiguous: true,
      rawValue: rawStr,
      error: `Format tanggal "${rawStr}" ambigu (DD/MM/YYYY vs MM/DD/YYYY). Gunakan format YYYY-MM-DD.`
    };
  }

  return {
    valid: false,
    date: null,
    isEmpty: false,
    isAmbiguous: false,
    rawValue: rawStr,
    error: `Format Appointment Date "${rawStr}" tidak valid (gunakan YYYY-MM-DD atau sel tanggal Excel).`
  };
}

function normalizeHeaderKey(header: string): string {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HEADER_ALIASES = {
  woNumber: new Set([
    'wo_number',
    'wo_no',
    'no_wo',
    'nomor_wo',
    'work_order',
    'work_order_number',
    'wonumber'
  ]),
  woId: new Set(['wo_id', 'ticket_id', 'internal_id', 'id_wo']),
  customerId: new Set(['customer_id', 'id_customer', 'id_pelanggan', 'customerid', 'idcustomer']),
  customerName: new Set(['customer_name', 'nama_pelanggan', 'pelanggan', 'customername']),
  explicitNewDate: new Set([
    'new_appointment_date',
    'appointment_date_baru',
    'jadwal_baru',
    'target_appointment_date',
    'reschedule_date',
    'new_date',
    'tanggal_baru',
    'new_appointment'
  ]),
  appointmentDate: new Set([
    'appointment_date',
    'appointment',
    'schedule_appointment',
    'schedule_appointment_date',
    'schedule_date',
    'tanggal_appointment',
    'jadwal_appointment',
    'appointmentdate'
  ]),
  oldAppointmentDate: new Set([
    'old_appointment_date',
    'appointment_date_lama',
    'jadwal_lama'
  ]),
  slotTime: new Set(['slot_time', 'slot_waktu', 'slottime', 'slot']),
  reason: new Set(['reason', 'alasan', 'alasan_reschedule', 'reschedule_reason'])
};

export interface ParsedOverdueWorksheetResult {
  rows: RescheduleImportParsedRowInput[];
  detectedColumns: {
    hasWoNumber: boolean;
    hasAppointmentDate: boolean;
    hasExplicitNewDate: boolean;
    rawHeaders: string[];
  };
}

function isCellValuePresent(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === 'number') return !Number.isNaN(val);
  if (val instanceof Date) return !isNaN(val.getTime());
  return String(val).trim() !== '';
}

/**
 * Parses raw worksheet JSON rows (from SheetJS XLSX.utils.sheet_to_json) into structured
 * import rows, compatible with the existing Overdue WO Export format regardless of column order
 * or extra columns.
 */
export function parseOverdueExportWorksheetRows(
  rawRows: Array<Record<string, any>>
): ParsedOverdueWorksheetResult {
  const headerSet = new Set<string>();
  let hasWoNumber = false;
  let hasAppointmentDate = false;
  let hasExplicitNewDate = false;

  const parsedRows: RescheduleImportParsedRowInput[] = [];

  (rawRows || []).forEach((rowObj, idx) => {
    if (!rowObj || typeof rowObj !== 'object') return;
    const entries = Object.entries(rowObj);
    const hasAnyValue = entries.some(([, v]) => isCellValuePresent(v));
    if (!hasAnyValue) return;

    let woNumber = '';
    let woId: string | undefined;
    let customerId: string | undefined;
    let customerName: string | undefined;
    let explicitNewDateVal: unknown = undefined;
    let explicitNewDateKeySeen = false;
    let appointmentDateVal: unknown = undefined;
    let oldAppointmentDateVal: unknown = undefined;
    let slotTime: string | undefined;
    let reason: string | undefined;

    for (const [rawKey, val] of entries) {
      if (rawKey.startsWith('__EMPTY')) continue;
      headerSet.add(rawKey);
      const nk = normalizeHeaderKey(rawKey);
      if (HEADER_ALIASES.woNumber.has(nk)) {
        hasWoNumber = true;
        woNumber = String(val ?? '').trim();
      } else if (HEADER_ALIASES.woId.has(nk)) {
        const s = String(val ?? '').trim();
        if (s && s !== '-') woId = s;
      } else if (HEADER_ALIASES.customerId.has(nk)) {
        const s = String(val ?? '').trim();
        if (s && s !== '-') customerId = s;
      } else if (HEADER_ALIASES.customerName.has(nk)) {
        const s = String(val ?? '').trim();
        if (s && s !== '-') customerName = s;
      } else if (HEADER_ALIASES.explicitNewDate.has(nk)) {
        hasExplicitNewDate = true;
        explicitNewDateKeySeen = true;
        explicitNewDateVal = val;
      } else if (HEADER_ALIASES.appointmentDate.has(nk)) {
        hasAppointmentDate = true;
        appointmentDateVal = val;
      } else if (HEADER_ALIASES.oldAppointmentDate.has(nk)) {
        oldAppointmentDateVal = val;
      } else if (HEADER_ALIASES.slotTime.has(nk)) {
        const s = String(val ?? '').trim();
        if (s && s !== '-') slotTime = s.slice(0, 60);
      } else if (HEADER_ALIASES.reason.has(nk)) {
        const s = String(val ?? '').trim();
        if (s && s !== '-') reason = s.slice(0, 500);
      }
    }

    const chosenNewDateRaw = explicitNewDateKeySeen
      ? isCellValuePresent(explicitNewDateVal)
        ? explicitNewDateVal
        : ''
      : appointmentDateVal ?? '';

    const chosenOldDateRaw =
      oldAppointmentDateVal !== undefined
        ? oldAppointmentDateVal
        : explicitNewDateKeySeen
        ? appointmentDateVal
        : undefined;

    parsedRows.push({
      rowNumber: idx + 2,
      woNumber,
      woId,
      customerId,
      customerName,
      oldAppointmentDateRaw: chosenOldDateRaw,
      newAppointmentDateRaw: chosenNewDateRaw,
      slotTime,
      reason
    });
  });

  return {
    rows: parsedRows,
    detectedColumns: {
      hasWoNumber,
      hasAppointmentDate,
      hasExplicitNewDate,
      rawHeaders: Array.from(headerSet)
    }
  };
}
