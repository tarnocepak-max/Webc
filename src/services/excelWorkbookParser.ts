import * as XLSX from 'xlsx';
import {
  attachOrderedRowCells,
  isEmptyImportValue,
  type OrderedImportCell
} from './importWhitelistCore.ts';

function formatUtcCalendarDate(date: Date): string {
  // Add +60s guard against SheetJS sub-second rounding before midnight on Excel serial conversions
  const guarded = new Date(date.getTime() + 60_000);
  const y = guarded.getUTCFullYear();
  const m = String(guarded.getUTCMonth() + 1).padStart(2, '0');
  const d = String(guarded.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extractCellStringValue(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';

  if (cell.t === 'd' && cell.v instanceof Date && !isNaN(cell.v.getTime())) {
    return formatUtcCalendarDate(cell.v);
  }

  if (
    cell.t === 'n' &&
    typeof cell.v === 'number' &&
    typeof cell.z === 'string' &&
    XLSX.SSF &&
    typeof XLSX.SSF.is_date === 'function' &&
    XLSX.SSF.is_date(cell.z)
  ) {
    try {
      const parsed = XLSX.SSF.parse_date_code(cell.v);
      if (parsed && parsed.y >= 1900 && parsed.m >= 1 && parsed.d >= 1) {
        return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
      }
    } catch {
      // fall through to numeric handling
    }
  }

  if (cell.t === 'n' && typeof cell.v === 'number') {
    const formatted = typeof cell.w === 'string' ? cell.w.trim() : '';
    // Preserve explicit leading zeros from custom numeric formats like "0000000"
    if (/^0\d+$/.test(formatted)) {
      return formatted;
    }
    return Number.isFinite(cell.v) ? String(cell.v).trim() : '';
  }

  if (cell.t === 'b') {
    return String(Boolean(cell.v));
  }

  if (typeof cell.v === 'string') {
    return cell.v.trim();
  }

  if (typeof cell.w === 'string') {
    return cell.w.trim();
  }

  return String(cell.v).trim();
}

function extractHeaderText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (typeof cell.v === 'string') return cell.v.trim();
  if (typeof cell.w === 'string' && cell.w.trim()) return cell.w.trim();
  return String(cell.v).trim();
}

/**
 * Parse Excel Binary Buffer (.xlsx, .xls) into raw record rows.
 * - Smartly inspects sheet 'Data_WO', 'Order_MYREP', 'Sheet1', 'Work_Orders', or first sheet.
 * - Extracts Excel Date cells / date serials directly as YYYY-MM-DD without locale shifts.
 * - Preserves strings, leading zeros, exact column order, and duplicate headers for conflict checks.
 */
export function parseExcelWorkbook(buffer: ArrayBuffer | Uint8Array): Record<string, string>[] {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true, cellNF: true });
  let targetSheetName = workbook.SheetNames[0];

  if (workbook.SheetNames.includes('Data_WO')) {
    targetSheetName = 'Data_WO';
  } else if (workbook.SheetNames.includes('Order_MYREP')) {
    targetSheetName = 'Order_MYREP';
  } else if (workbook.SheetNames.includes('Sheet1')) {
    targetSheetName = 'Sheet1';
  } else if (workbook.SheetNames.includes('Work_Orders')) {
    targetSheetName = 'Work_Orders';
  }

  const worksheet = workbook.Sheets[targetSheetName];
  if (!worksheet || !worksheet['!ref']) return [];

  const range = XLSX.utils.decode_range(worksheet['!ref']);
  const headers: string[] = [];
  let blankHeaderSeq = 0;

  for (let c = range.s.c; c <= range.e.c; c++) {
    const addr = XLSX.utils.encode_cell({ r: range.s.r, c });
    const headerText = extractHeaderText(worksheet[addr] as XLSX.CellObject | undefined);
    if (!headerText) {
      headers.push(blankHeaderSeq === 0 ? '__EMPTY' : `__EMPTY_${blankHeaderSeq}`);
      blankHeaderSeq++;
    } else {
      headers.push(headerText);
    }
  }

  const result: Record<string, string>[] = [];

  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    const orderedCells: OrderedImportCell[] = [];
    const record: Record<string, string> = {};
    let hasAnyNonEmptyValue = false;

    for (let c = range.s.c; c <= range.e.c; c++) {
      const colIdx = c - range.s.c;
      const colHeader = headers[colIdx];
      const addr = XLSX.utils.encode_cell({ r, c });
      const strVal = extractCellStringValue(worksheet[addr] as XLSX.CellObject | undefined);

      if (strVal !== '') {
        hasAnyNonEmptyValue = true;
      }

      orderedCells.push({
        columnIndex: colIdx,
        header: colHeader,
        value: strVal
      });

      if (!(colHeader in record)) {
        record[colHeader] = strVal;
      } else if (isEmptyImportValue(record[colHeader]) && !isEmptyImportValue(strVal)) {
        // Duplicate exact header: preserve first non-empty value while keeping all cells in orderedCells
        record[colHeader] = strVal;
      }
    }

    if (!hasAnyNonEmptyValue) {
      continue;
    }

    attachOrderedRowCells(record, orderedCells);
    result.push(record);
  }

  return result;
}
