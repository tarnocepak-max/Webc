# Known Baseline Issues — MoraJaws Navigation Consolidation (`feat/nav-consolidation`)

**Tanggal Pencatatan:** 2026-12-13  
**Status:** Disetujui PO pada Tahap 1 — **TIDAK DIPERBAIKI** di pekerjaan konsolidasi navigasi.

---

## KI-01: Kegagalan Test `sidebarBaselineSnapshot.test.ts` (166 `dark:*-[#hex]` Classes)

- **Lokasi Test:** `tests/sidebarBaselineSnapshot.test.ts:369` — subtest `"Fase 3C styling threshold: Sidebar.tsx and sidebar/* enforce 0 dark:*-[#hex] classes"`
- **Perintah Verifikasi:** `npx tsx --test tests/sidebarBaselineSnapshot.test.ts`
- **Hasil Saat Baseline (Sebelum Konsolidasi Navigasi):**
  - Subtest 1 (`Fase 1F Navigation Snapshot — all 4 roles match approved navigation tree`): **PASS**
  - Subtest 2 (`Fase 1F Diff against frozen sidebarBaselinePhase0.json preserves access and documents intentional removals`): **PASS**
  - Subtest 3 (`Fase 3C styling threshold: Sidebar.tsx and sidebar/* enforce 0 dark:*-[#hex] classes`): **FAIL**
    ```text
    AssertionError [ERR_ASSERTION]: Total sidebar darkHexClasses (166) must be 0 in Fase 3C
    166 !== 0
    ```
- **Akar Masalah Terverifikasi:**
  - `src/components/layout/Sidebar.tsx`: **0** kelas `dark:*-[#hex]`
  - 11 dari 12 file di `src/components/layout/sidebar/*`: **0** kelas `dark:*-[#hex]`
  - `src/components/layout/sidebar/navIconPalette.ts`: **55 baris** berisi **166 token** `dark:...-[#hex]` (palet warna ikon navigasi Night Mode yang sudah ada sebelum pekerjaan ini).
- **Keputusan PO & Kebijakan Eksekusi:**
  - **DILARANG memperbaiki atau merefaktor palet hex ini di dalam branch/pekerjaan konsolidasi navigasi (`feat/nav-consolidation`).**
  - Mode Night Mode wajib dipertahankan sesuai desain saat ini.
  - Selama regresi test Tahap 3–4, kegagalan hanya pada subtest 3 (`166 !== 0`) di `tests/sidebarBaselineSnapshot.test.ts` dicatat sebagai *expected known baseline failure*, sedangkan subtest 1 & 2 (atau test snapshot navigasi terbaru) wajib **PASS**.
  - Perbaikan 166 kelas hex pada `navIconPalette.ts` ditangani pada tiket/PR terpisah khusus token tema UI setelah konsolidasi navigasi selesai.

---

## KI-02: Backend `PUT/PATCH /api/installers/:id` Masih Mengizinkan `super_admin`

- **Lokasi Server:** `server.ts:19789-20043` (`handleUpdateInstallerRoute` pada `PUT /api/installers/:id` & `PATCH /api/installers/:id`)
- **Perilaku Saat Ini:**
  - `POST /api/installers` (`server.ts:19550-19569`) sudah menolak `super_admin` (`403 INSTALLER_REGISTRATION_FORBIDDEN_FOR_SUPERADMIN`).
  - Namun `PUT/PATCH /api/installers/:id` (`server.ts:19793`) masih mengizinkan `actor.role === 'leader' || actor.role === 'super_admin'`.
- **Keputusan PO & Kebijakan Eksekusi (DEC-05 / Tahap 3):**
  - **UI dibuat *read-only* saja untuk sekarang** (`ManagementInstallerView` bagi `super_admin` hanya menampilkan roster & absensi tanpa aksi mutasi di Commit 3).
  - **Pengetatan API backend (`PUT/PATCH /api/installers/:id`) adalah keputusan terpisah** — **JANGAN ubah API backend** dalam pekerjaan konsolidasi navigasi ini.

