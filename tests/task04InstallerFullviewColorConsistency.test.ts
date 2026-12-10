import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('TASK 04: InstallerTicketFullview replaces all 11 legacy #2E7D8B decorative brand accents with MoraJaws Purple/Lilac theme tokens while preserving Dark Mode', () => {
  const src = readWorkspaceFile('src/components/portals/InstallerTicketFullview.tsx');

  // Zero remaining legacy #2E7D8B or teal-* tokens anywhere in InstallerTicketFullview.tsx
  assert.equal(src.includes('#2E7D8B'), false, 'InstallerTicketFullview.tsx must not contain legacy #2E7D8B');
  assert.equal(/\bteal-/.test(src), false, 'InstallerTicketFullview.tsx must not contain Tailwind teal-* classes');

  // 1. Line 1985: Profile avatar button gradient
  assert.ok(
    src.includes(
      'className="w-9 h-9 rounded-full bg-gradient-to-br from-[var(--theme-primary-deep)] to-[var(--theme-primary)] dark:bg-none dark:bg-[#7135b5] text-white font-display font-bold text-xs flex items-center justify-center shadow-xs cursor-pointer relative"'
    ),
    'Profile avatar must use MoraJaws Purple gradient in Light Mode and preserve dark:bg-[#7135b5]'
  );

  // 2. Line 2093: DURASI KERJA label
  assert.ok(
    src.includes(
      '<div className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">\n                  <Timer className="w-3 h-3" />\n                  <span>DURASI KERJA</span>'
    ),
    'DURASI KERJA label must use --theme-primary-deep in Light Mode and preserve dark:text-[#DAB9FF]'
  );

  // 3. Line 2204: Data Pelanggan section icon badge
  assert.ok(
    src.includes(
      '<span className="w-6 h-6 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">\n                    <User className="w-3.5 h-3.5" />'
    ),
    'Data Pelanggan icon container must use --theme-primary-soft + --theme-primary-deep and preserve Dark Mode'
  );

  // 4. Line 2315: Copy address icon
  assert.ok(
    src.includes(
      '<Copy className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0 mt-0.5" />'
    ),
    'Address block Copy icon must use --theme-primary-deep and preserve dark:text-[#DAB9FF]'
  );

  // 5. Line 2391: Buka Google Maps button decorative MapPin icon
  assert.ok(
    src.includes(
      '<MapPin className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />\n                  <span>Buka Google Maps</span>'
    ),
    'Buka Google Maps MapPin icon must use --theme-primary-deep and preserve dark:text-[#DAB9FF]'
  );

  // 6. Line 2466: Bukti Foto Fisik header Camera icon badge
  assert.ok(
    src.includes(
      '<span className="w-6 h-6 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">\n                      <Camera className="w-3.5 h-3.5" />'
    ),
    'Bukti Foto Fisik Camera badge must use --theme-primary-soft + --theme-primary-deep and preserve Dark Mode'
  );

  // 7. Line 2546: OPM READING (1490 nm RX) header title accent
  assert.ok(
    src.includes(
      '<span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">\n                        <Gauge className="w-3.5 h-3.5" />\n                        <span>OPM READING (1490 nm RX)</span>'
    ),
    'OPM READING title label must use --theme-primary-deep and preserve dark:text-[#DAB9FF]'
  );

  // 8. Line 2633: ONT device identity Router icon
  assert.ok(
    src.includes(
      '<Router className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />'
    ),
    'ONT Router icon must use --theme-primary-deep and preserve dark:text-[#DAB9FF]'
  );

  // 9. Line 2759: Port FAT Aktif input Cable icon
  assert.ok(
    src.includes(
      '<Cable className="w-4 h-4 absolute right-2.5 top-2.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] pointer-events-none" />'
    ),
    'Port FAT Aktif Cable icon must use --theme-primary-deep and preserve dark:text-[#DAB9FF]'
  );

  // 10. Line 2767: Material Terpakai field label Package icon
  assert.ok(
    src.includes(
      '<Package className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />\n                      <span>Material Terpakai di Lapangan</span>'
    ),
    'Material Terpakai Package icon must use --theme-primary-deep and preserve dark:text-[#DAB9FF]'
  );

  // 11. Line 3117: VALIDASI AKHIR QC & CHECK-OUT eyebrow label
  assert.ok(
    src.includes(
      '<span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">\n                      VALIDASI AKHIR QC &amp; CHECK-OUT'
    ),
    'VALIDASI AKHIR QC & CHECK-OUT label must use --theme-primary-deep and preserve dark:text-[#DAB9FF]'
  );
});

test('TASK 04: Semantic and technical status colors remain intact in InstallerTicketFullview', () => {
  const src = readWorkspaceFile('src/components/portals/InstallerTicketFullview.tsx');

  // Online / offline indicator dot
  assert.ok(src.includes("isOnline ? 'bg-emerald-500' : 'bg-amber-500'"));

  // Check-in status pill (Emerald / Amber)
  assert.ok(src.includes("? 'bg-[#E4F5EC] dark:bg-emerald-950/50 text-[#218A63] dark:text-emerald-300 border-[#B7E4CC] dark:border-emerald-700/60'"));
  assert.ok(src.includes(": 'bg-[#FFF2D9] dark:bg-amber-950/50 text-[#9D661F] dark:text-amber-300 border-[#F2CF95] dark:border-amber-700/60'"));

  // Copied address Emerald check
  assert.ok(src.includes('<Check className="w-3.5 h-3.5 text-[#218A63] dark:text-emerald-600 shrink-0 mt-0.5" />'));
  assert.ok(src.includes('<Check className="w-3.5 h-3.5 text-[#218A63] dark:text-emerald-400" />'));

  // Closed WO (Emerald) & Revision (Rose)
  assert.ok(src.includes('Work Order Terverifikasi Dispatch (Read-Only)'));
  assert.ok(src.includes('Revisi Laporan Diminta Dispatch'));
  assert.ok(src.includes('bg-[#FCE9EB] dark:bg-rose-950/40 border border-[#F3C5CA] dark:border-rose-800/60 text-[#9B2C37] dark:text-rose-200'));

  // OPM PASS / Out of Spec semantic colors & progress bar
  assert.ok(src.includes("label: 'PASS (Optimal)'"));
  assert.ok(src.includes("label: 'Out of Spec (SOP)'"));
  assert.ok(src.includes("opmStatus.isOutOfSpec ? 'text-[#9B2C37] dark:text-rose-300' : 'text-[var(--theme-text-primary)] dark:text-white'"));
  assert.ok(src.includes("'bg-[#D45B66] dark:bg-[#BA1A1A]'"));
  assert.ok(src.includes("'bg-gradient-to-r from-[#218A63] to-[var(--theme-secondary)] dark:from-emerald-400 dark:to-[#A380FE]'"));

  // ONT SN validation Emerald
  assert.ok(src.includes("ontSerialNumber.trim() ? 'text-[#218A63] dark:text-emerald-400 font-semibold'"));
  assert.ok(src.includes('<CheckCircle2 className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#218A63] dark:text-emerald-600" />'));

  // Signature clear Trash2 Rose, LiveChat badge Rose, Footer progress statuses
  assert.ok(src.includes('<Trash2 className="w-3 h-3 text-[#9B2C37] dark:text-[#ba1a1a]" />'));
  assert.ok(src.includes('bg-[#D45B66] dark:bg-rose-600 text-white'));
  assert.ok(src.includes('text-[#218A63] dark:text-emerald-400 font-bold inline-flex items-center gap-1'));
  assert.ok(src.includes('text-[#9D661F] dark:text-amber-300 font-bold inline-flex items-center gap-1'));
  assert.ok(src.includes('text-[#9B2C37] dark:text-rose-300 font-bold inline-flex items-center gap-1'));
});
