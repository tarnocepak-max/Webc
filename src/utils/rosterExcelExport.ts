import type { LeaveRosterResponse } from '../types/staffLeave';
import { formatRosterTeamTitle, getStaffRoleBadgeMeta } from './staffLeaveHelpers';

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(colIdx0: number): string {
  let n = colIdx0 + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoreZip(entries: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const centralDir: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfv = new DataView(lfh.buffer);
    lfv.setUint32(0, 0x04034b50, true);
    lfv.setUint16(4, 20, true);
    lfv.setUint16(6, 0x0800, true); // UTF-8
    lfv.setUint16(8, 0, true); // STORE
    lfv.setUint16(10, 0, true);
    lfv.setUint16(12, 0, true);
    lfv.setUint32(14, crc, true);
    lfv.setUint32(18, size, true);
    lfv.setUint32(22, size, true);
    lfv.setUint16(26, nameBytes.length, true);
    lfv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    parts.push(lfh, dataBytes);

    const cdf = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cdf.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, size, true);
    cdv.setUint32(24, size, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);
    cdf.set(nameBytes, 46);

    centralDir.push(cdf);
    offset += lfh.length + dataBytes.length;
  }

  let cdSize = 0;
  for (const c of centralDir) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const c of centralDir) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Style indices in xl/styles.xml (cellXfs):
 * 0: Default
 * 1: Title Banner (bold white on dark purple/emerald #166534)
 * 2: Subtitle / Legend (dark slate on soft green #ECFDF5)
 * 3: Header Green (Row 1 days + NO/NAMA/GRUP, bold white on #15803D)
 * 4: Header Yellow (Row 2 date numbers, bold dark #1E293B on #FDE047)
 * 5: Header Holiday Red/Amber (bold dark #7F1D1D on #FECACA)
 * 6: Left Data Cell centered (NO / GRUP)
 * 7: Left Data Cell left-aligned (NAMA)
 * 8: WORK cell (white, subtle gray border)
 * 9: WORK manual override cell (soft green fill #DCFCE7 + bold green border #16A34A)
 * 10: OFF cycle/auto cell (light blue #BAE6FD, dark sky text #0369A1)
 * 11: OFF manual override cell (light blue #BAE6FD + thick green border #16A34A)
 * 12: CUTI cell (violet #DDD6FE, #5B21B6)
 * 13: IZIN cell (amber #FDE68A, #92400E)
 * 14: SAKIT cell (rose #FECDD3, #9F1239)
 * 15: WORK holiday column cell (soft rose tint #FFF1F2)
 * 16: Summary Normal (slate #F1F5F9, bold #0F172A)
 * 17: Summary Alert (< min_active_staff: red #FECACA, bold #991B1B)
 */
function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="10">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF1E293B"/></font>
    <font><b/><sz val="13"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><sz val="9"/><name val="Calibri"/><color rgb="FF065F46"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF1E293B"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF7F1D1D"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF0369A1"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF5B21B6"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF92400E"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF991B1B"/></font>
  </fonts>
  <fills count="13">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF166534"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF15803D"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFDE047"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFECACA"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFBAE6FD"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDDD6FE"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFDE68A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFF1F2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="medium"><color rgb="FF16A34A"/></left>
      <right style="medium"><color rgb="FF16A34A"/></right>
      <top style="medium"><color rgb="FF16A34A"/></top>
      <bottom style="medium"><color rgb="FF16A34A"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="18">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="8" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="9" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="9" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="12" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="9" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

function cellInlineStr(colIdx: number, rowNum: number, val: string, styleIdx: number): string {
  const ref = `${colIndexToLetter(colIdx)}${rowNum}`;
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t>${escapeXml(val)}</t></is></c>`;
}

function cellNumber(colIdx: number, rowNum: number, val: number, styleIdx: number): string {
  const ref = `${colIndexToLetter(colIdx)}${rowNum}`;
  return `<c r="${ref}" s="${styleIdx}"><v>${Number.isFinite(val) ? val : 0}</v></c>`;
}

export function buildRosterExcelBuffer(roster: LeaveRosterResponse): Uint8Array {
  const roleColIdx = 3 + roster.dates.length;
  const totalCols = roleColIdx + 1; // NO, NAMA, GRUP, dates..., ROLE
  const lastColLetter = colIndexToLetter(totalCols - 1);
  const roleColLetter = colIndexToLetter(roleColIdx);
  const title = formatRosterTeamTitle(roster.teamLabel, roster.month);

  const colsXml = [
    `<col min="1" max="1" width="5" customWidth="1"/>`,
    `<col min="2" max="2" width="26" customWidth="1"/>`,
    `<col min="3" max="3" width="12" customWidth="1"/>`,
    roster.dates.length > 0 ? `<col min="4" max="${roleColIdx}" width="6" customWidth="1"/>` : '',
    `<col min="${totalCols}" max="${totalCols}" width="16" customWidth="1"/>`
  ].join('');

  const rowsXml: string[] = [];

  // Row 1: Title banner
  {
    const cells: string[] = [cellInlineStr(0, 1, title, 1)];
    for (let c = 1; c < totalCols; c++) cells.push(cellInlineStr(c, 1, '', 1));
    rowsXml.push(`<row r="1" ht="28" customHeight="1">${cells.join('')}</row>`);
  }

  // Row 2: Legend / Summary info
  {
    const holidayNames = roster.holidays.filter(h => h.isActive).map(h => `${h.holidayDate}: ${h.name}`).join(' | ');
    const legendText = `Siklus 8 Hari (2 Hari Libur) · Min Staff Aktif: ${roster.minActiveStaff}${holidayNames ? ` · Libur Nasional: ${holidayNames}` : ''}`;
    const cells: string[] = [cellInlineStr(0, 2, legendText, 2)];
    for (let c = 1; c < totalCols; c++) cells.push(cellInlineStr(c, 2, '', 2));
    rowsXml.push(`<row r="2" ht="20" customHeight="1">${cells.join('')}</row>`);
  }

  // Row 3: Header Row 1 (NO, NAMA, GRUP, Indonesian day names, ROLE) - Green fill
  {
    const cells: string[] = [
      cellInlineStr(0, 3, 'NO', 3),
      cellInlineStr(1, 3, 'NAMA', 3),
      cellInlineStr(2, 3, 'GRUP', 3)
    ];
    roster.dates.forEach((d, idx) => {
      cells.push(cellInlineStr(3 + idx, 3, d.dayNameShort, d.isHoliday ? 5 : 3));
    });
    cells.push(cellInlineStr(roleColIdx, 3, 'ROLE', 3));
    rowsXml.push(`<row r="3" ht="22" customHeight="1">${cells.join('')}</row>`);
  }

  // Row 4: Header Row 2 (date numbers 1..31) - Yellow fill
  {
    const cells: string[] = [
      cellInlineStr(0, 4, '', 4),
      cellInlineStr(1, 4, '', 4),
      cellInlineStr(2, 4, '', 4)
    ];
    roster.dates.forEach((d, idx) => {
      cells.push(cellNumber(3 + idx, 4, d.dayOfMonth, d.isHoliday ? 5 : 4));
    });
    cells.push(cellInlineStr(roleColIdx, 4, '', 4));
    rowsXml.push(`<row r="4" ht="20" customHeight="1">${cells.join('')}</row>`);
  }

  // Staff rows starting at Row 5
  let rowNum = 5;
  roster.staffRows.forEach((staff, sIdx) => {
    const groupText = staff.leaveGroup ? `G${staff.leaveGroup}` : 'tanpa grup';
    const cells: string[] = [
      cellNumber(0, rowNum, sIdx + 1, 6),
      cellInlineStr(1, rowNum, staff.name, 7),
      cellInlineStr(2, rowNum, groupText, 6)
    ];
    staff.cells.forEach((cell, dIdx) => {
      let style = 8;
      let text = '';
      if (cell.code === 'OFF') {
        style = cell.isManualOverride ? 11 : 10;
        text = 'OFF';
      } else if (cell.code === 'CUTI') {
        style = 12;
        text = 'CUTI';
      } else if (cell.code === 'IZIN') {
        style = 13;
        text = 'IZIN';
      } else if (cell.code === 'SAKIT') {
        style = 14;
        text = 'SAKIT';
      } else if (cell.isManualOverride) {
        style = 9;
        text = 'MASUK';
      } else if (cell.isHoliday) {
        style = 15;
        text = '';
      }
      cells.push(cellInlineStr(3 + dIdx, rowNum, text, style));
    });
    cells.push(cellInlineStr(roleColIdx, rowNum, getStaffRoleBadgeMeta(staff.role).label, 6));
    rowsXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${cells.join('')}</row>`);
    rowNum += 1;
  });

  // Daily Summary Row 1: Jumlah Staff Libur
  {
    const cells: string[] = [
      cellInlineStr(0, rowNum, '', 16),
      cellInlineStr(1, rowNum, 'Jml Staff Libur', 16),
      cellInlineStr(2, rowNum, `Min: ${roster.minActiveStaff}`, 16)
    ];
    roster.dailySummary.forEach((sum, dIdx) => {
      cells.push(cellNumber(3 + dIdx, rowNum, sum.offCount, sum.isBelowMinActive ? 17 : 16));
    });
    cells.push(cellInlineStr(roleColIdx, rowNum, '', 16));
    rowsXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${cells.join('')}</row>`);
    rowNum += 1;
  }

  // Daily Summary Row 2: Persentase Masuk
  {
    const cells: string[] = [
      cellInlineStr(0, rowNum, '', 16),
      cellInlineStr(1, rowNum, '% Masuk Aktif', 16),
      cellInlineStr(2, rowNum, `${roster.staffRows.length} staff`, 16)
    ];
    roster.dailySummary.forEach((sum, dIdx) => {
      cells.push(cellInlineStr(3 + dIdx, rowNum, `${sum.activePercentage}%`, sum.isBelowMinActive ? 17 : 16));
    });
    cells.push(cellInlineStr(roleColIdx, rowNum, '', 16));
    rowsXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${cells.join('')}</row>`);
  }

  const mergeRefs = [
    `<mergeCell ref="A1:${lastColLetter}1"/>`,
    `<mergeCell ref="A2:${lastColLetter}2"/>`,
    `<mergeCell ref="A3:A4"/>`,
    `<mergeCell ref="B3:B4"/>`,
    `<mergeCell ref="C3:C4"/>`,
    `<mergeCell ref="${roleColLetter}3:${roleColLetter}4"/>`
  ];

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"><pane xSplit="3" ySplit="4" topLeftCell="D5" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <mergeCells count="${mergeRefs.length}">${mergeRefs.join('')}</mergeCells>
  <pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Tabel Libur" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildStoreZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: buildStylesXml() },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml }
  ]);
}

export function downloadRosterExcelFile(roster: LeaveRosterResponse): string {
  const bytes = buildRosterExcelBuffer(roster);
  const cleanTeam = String(roster.teamLabel || 'SEMUA_TIM')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const filename = `tabel_libur_${cleanTeam || 'tim'}_${roster.month}.xlsx`;
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
