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

---

## KI-04: Cacat Mesin `isTicketAssignedCanonical` terhadap Placeholder `'-'` / `'Unassigned'` (`WO-CHAR-07`)

- **Lokasi Engine:** `shared/woKpiEngine.ts:823-839` (`isTicketAssignedCanonical`)
- **Akar Masalah Terverifikasi:**
  - `isTicketAssignedCanonical(ticket)` hanya memeriksa `Boolean(String(ticket.installerName || '').trim())` dan `Boolean(String(ticket.installerId || ...).trim())`, tanpa menyaring token placeholder kotor seperti `'-'`, `'null'`, `'undefined'`, `'belum assign'`, `'none'`, atau `'n/a'`.
  - Pada fixture `WO-CHAR-07` (`installerName: '-'`, `installerId: ''`, `statusWOInstaller: 'Unassigned'`), `hasInstallerName` bernilai `true` sehingga guard `if (st === 'unassigned' && !hasInstallerName) return false;` (`:837`) dilewati dan fungsi mengembalikan **`true`** (menganggap `'-'` sebagai teknisi terpasang).
- **3 Komponen yang Terdampak & Ditunda:**
  1. `src/services/assignmentClientHelpers.ts:99-102, 137-141` (`isTicketAssignedName`, `isTicketUnassignedForInitialAssign`)
  2. `src/services/ticketMyRepublicHelpers.ts:712-757` (`cleanMeaningfulField`, `isTicketAssignedToTechnician`, dipakai oleh `WoAssignedTabView.tsx`)
  3. `src/components/textToTable/TextToTableImporter.tsx:587-588` (filter export `ASSIGNED` / `UNASSIGNED`)
- **Keputusan PO & Kebijakan Eksekusi (Commit 4B-1b):**
  - `shared/woKpiEngine.ts` **TIDAK diubah** saat ini.
  - Migrasi ketiga komponen di atas ke `isTicketAssignedCanonical` **DITUNDA** dari Commit 4B-2 sampai PO mengambil keputusan terpisah atas perbaikan `isTicketAssignedCanonical`. *(Catatan: perbaikan `CHAR-22` untuk mengecualikan `isDeleted` dari export `TextToTableImporter.tsx` tetap dijadwalkan di 4B-2a tanpa menyentuh predikat nama teknisi).*

---

## KI-05: Cacat Precondition Reassign Backend `WO_COMPLETED_OR_CLOSED` (`server/supabaseAdapter.ts:7834-7849`, `WO-CHAR-19`)

- **Lokasi Server:** `server/supabaseAdapter.ts:7834-7849` (`reassignTicketInSupabase`)
- **Perilaku Saat Ini di Backend:**
  - Server menentukan `isCompletedOrClosed` dengan memeriksa `statusWOInstaller === 'Completed' || statusWOInstaller === 'Installed' || statusWOAgent === 'Done' || statusWOAgent === 'Closed' || ticketResult === 'Closed'` (case-sensitive), **tanpa** `REVISION` guard (`approvalStatus === 'REJECTED'` & `statusWOAgent === 'In Progress'`), dan **tanpa** memeriksa `approvalStatus === 'APPROVED'`, `closedAt`, `statusWOAgent === 'Resolved'`, maupun `statusWOInstaller === 'Failed / Cancelled'`.
  - Akibatnya, pada `WO-CHAR-19` (laporan ditolak Dispatch: `approvalStatus: 'REJECTED'`, `statusWOAgent: 'In Progress'`, sementara `statusWOInstaller` tetap `'Completed'`), backend menolak reassign dengan HTTP `409 WO_COMPLETED_OR_CLOSED`.
  - Sebaliknya, `WO-CHAR-14` (`Resolved`), `WO-CHAR-16` (`closedAt` terisi), `WO-CHAR-17` (`Failed / Cancelled` + `APPROVED`), dan `WO-CHAR-18` (`Failed / Cancelled` + `BUTUH APPROVAL`) tidak diblokir oleh check `WO_COMPLETED_OR_CLOSED` tersebut.
- **Keputusan PO & Kebijakan Eksekusi (Commit 4B-2):**
  - Backend `server/supabaseAdapter.ts` dan `server.ts` **TIDAK diubah** di Commit 4B-2.
  - **Prinsip wajib:** client **TIDAK BOLEH** lebih longgar daripada server untuk kelayakan reassign (`client-eligible ⊆ server-eligible`). Persetujuan `CHAR-19` dicabut **khusus** untuk konteks reassign (`LeaderReassignView`, `LeaderPortal` eligible reassign, `OverdueWorkOrdersView` `canReassign`, `validateReassignPreconditions` di Commit 4B-2b): `WO-CHAR-19` tetap harus diblokir di client selama backend belum diperbaiki; `WO-CHAR-17` tetap terkunci; `WO-CHAR-18` tetap bisa di-reassign (Opsi B, selaras dengan server).
  - Untuk konteks tampilan/laporan (`ReportDataWOView`, `ContractorAreaRecapView`, `isFinalized`), aturan kanonik (`isTicketClosedCanonical` / `isWoCompletedOrClosedCanonical`, termasuk `REVISION` guard `CHAR-19`) tetap dipakai.

