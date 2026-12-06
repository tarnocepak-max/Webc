import * as XLSX from 'xlsx';

/**
 * Parse Excel Binary Buffer (.xlsx, .xls) into raw record rows.
 * Smartly inspects sheet 'Data_WO', 'Sheet1', 'Work_Orders', or the first non-empty sheet,
 * preserving strings and leading zeros.
 */
export function parseExcelWorkbook(buffer: ArrayBuffer | Uint8Array): Record<string, string>[] {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true, raw: false });
  let targetSheetName = workbook.SheetNames[0];

  if (workbook.SheetNames.includes('Data_WO')) {
    targetSheetName = 'Data_WO';
  } else if (workbook.SheetNames.includes('Sheet1')) {
    targetSheetName = 'Sheet1';
  } else if (workbook.SheetNames.includes('Work_Orders')) {
    targetSheetName = 'Work_Orders';
  }

  const worksheet = workbook.Sheets[targetSheetName];
  if (!worksheet) return [];

  const rawJson: any[] = XLSX.utils.sheet_to_json(worksheet, {
    defval: '',
    raw: false
  });

  return rawJson.map(row => {
    const record: Record<string, string> = {};
    Object.entries(row).forEach(([k, v]) => {
      let strVal = '';
      if (v instanceof Date) {
        try {
          const y = v.getFullYear();
          const m = String(v.getMonth() + 1).padStart(2, '0');
          const d = String(v.getDate()).padStart(2, '0');
          strVal = `${y}-${m}-${d}`;
        } catch {
          strVal = String(v);
        }
      } else if (v !== undefined && v !== null) {
        strVal = String(v).trim();
      }
      record[k] = strVal;
    });
    return record;
  });
}
