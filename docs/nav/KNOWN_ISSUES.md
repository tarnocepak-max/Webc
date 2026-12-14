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

---

## KI-03: Kegagalan Baseline `tests/backgroundOperations.test.ts:324` (Token CSS Progress Gradient)

*(Catatan penomoran: ID `KI-02` sudah terpakai untuk temuan endpoint `PUT/PATCH /api/installers/:id` di atas, sehingga temuan ini dicatat sebagai **KI-03**).*

- **Lokasi Test:** `tests/backgroundOperations.test.ts:324` — subtest `"background job UX guard: index.css defines linear indeterminate progress bar styles"`
- **Perintah Verifikasi:** `npx tsx --test tests/backgroundOperations.test.ts`
- **Bukti Pengujian Kondisi Baseline (Tanpa Patch 1–3):**
  - Pengujian dijalankan ulang pada salinan sumber *baseline* setelah `git apply -R` berurutan atas `tahap-3-commit-3.patch`, `tahap-3-commit-2.patch`, dan `tahap-3-commit-1.patch` (`PATCHES_REVERTED_OK`):
    - **5 pass, 1 fail** (identik dengan kondisi sesudah Patch 1–3).
    - Output kegagalan pada baseline:
      ```text
      AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:
        assert.ok(cssSrc.includes('linear-gradient(90deg, #8d39ed, #6848ef, #35cfe6)'))
          at TestContext.<anonymous> (/tmp/baseline_nav_check/tests/backgroundOperations.test.ts:324:10)
      ```
  - `grep -n "src/index.css\|backgroundOperations" docs/nav/patches/*.patch` mengembalikan **0 hasil** (kedua file tidak pernah disentuh oleh Patch 1–3).
- **Akar Masalah Terverifikasi:**
  - `src/index.css:6463` memakai token CSS variabel (`background: linear-gradient(90deg, #7135b5, var(--mj-load-violet-2), var(--mj-load-cyan));`), bukan literal hex `#8d39ed, #6848ef, #35cfe6` yang dicari oleh assertion lama di `tests/backgroundOperations.test.ts:324`.
- **Kebijakan Eksekusi:**
  - Bukan regresi konsolidasi navigasi; dicatat sebagai *known baseline issue* dan **TIDAK diubah** di branch konsolidasi navigasi (`feat/nav-consolidation`).


