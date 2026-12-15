# MoraJaws Navigation Consolidation (`feat/nav-consolidation`) — Progress Summary

**Terakhir Diperbarui:** 2026-12-15  
**Status Saat Ini:** Commit `4B-2a` disetujui PO dengan 3 catatan. **`4B-2a-fix` (label & tooltip `"Selesai Lapangan"` vs `"Closed (Approved)"`, tanpa perubahan logika) SELESAI. `4B-2b Tahap 1` (ekstraksi aturan server test-only + analisis 22 fixture + perbandingan Opsi i vs ii tanpa ubah komponen) SELESAI. STOP dan tunggu keputusan PO.**

---

## 1. Ringkasan Tahapan (Selesai vs Sisa)

| Tahap / Commit | Judul / Ruang Lingkup | Status | Artefak / Patch |
|---|---|---|---|
| **Tahap 1** | Audit Navigasi, Route Guard, RBAC & Duplikasi UI | **SELESAI** | `docs/nav/01_AUDIT.md`, `docs/nav/KNOWN_ISSUES.md` |
| **Tahap 2** | Desain 7 Grup Domain, Matriks 4 Role × Menu & Pemetaan Alias | **SELESAI** | `docs/nav/02_DESIGN.md`, `docs/nav/patches/tahap-2.patch` |
| **Tahap 3 — Commit 1** | Security Guard Fix (`evaluateRouteAccess` untuk `leader_portal`, `wo_assignment`, `reassign_wo`, `report_data_wo`, `history_progress`, `progress_dashboard` + `navigateTo` redirect) | **SELESAI** | `docs/nav/patches/tahap-3-commit-1.patch` |
| **Tahap 3 — Commit 2** | Ekstraksi `QuotaSettingsView.tsx`, hapus sub-tab duplikat `LeaderPortal.tsx`, integrasi `Tim Teknisi` di `ManagementInstallerView.tsx`, + 7 poin verifikasi/perbaikan bersyarat | **SELESAI** | `docs/nav/patches/tahap-3-commit-2.patch` (inkremental di atas Commit 1) |
| **Tahap 3 — Commit 3** | Konsolidasi Sidebar 7 Grup, hapus `form_sameday` dari `super_admin`, re-surface `management_data_portal`, `report_installer` → `contractor_recap`, mode RO `installer_mgmt` untuk `super_admin`, fix highlight/search `Sidebar.tsx` & `Header.tsx`, update snapshot | **SELESAI** | `docs/nav/patches/tahap-3-commit-3.patch` (inkremental di atas Commit 2) |
| **Tahap 3 — Commit 3b** | Test render SSR `dispatch` read-only/hidden pada `SetupHubView` (`droplists`, `workflows`, `sound`, `whatsapp`) sesuai `DEC-04` + pencatatan `DEC-10` (`staff_attendance`) & `KI-03` (`backgroundOperations.test.ts:324`) | **SELESAI** | `tests/dispatchSetupHubReadOnly.test.ts`, `docs/nav/patches/tahap-3-commit-3b-dispatch-setuphub-test.patch` |
| **Tahap 4A** | Audit & Desain WO Management Terpadu (tanpa perubahan kode runtime) | **SELESAI (DISETUJUI PO)** | `docs/nav/04A_WO_DESIGN.md` |
| **Tahap 4B — Commit 4B-1** | Test karakterisasi (22 fixture WO) & Laporan Selisih rumus lama vs kanonik `shared/woKpiEngine.ts` (tanpa mengubah komponen/perilaku/engine) | **SELESAI (DISETUJUI PO dengan koreksi)** | `tests/fixtures/woClassificationCharacterizationFixture.ts`, `tests/woClassificationCharacterization.test.ts`, `docs/nav/04B1_DIFF_REPORT.md`, `docs/nav/patches/tahap-4b1.patch` |
| **Tahap 4B — Commit 4B-1b** | Perbaikan ekspektasi 2 test regresi (`ticketMyRepublicHelpers.test.ts:461`, `uiLayoutHelpers.test.ts:183`), investigasi Dashboard KPI Selesai / Server Reassign Preconditions / `leaderQuotaService` / `KI-04` placeholder `'-'` / opsi `Failed / Cancelled` (`CHAR-17/18`), kebijakan regresi penuh (`tests/*.test.ts` + `src/**/*.test.ts`) | **SELESAI (DISETUJUI PO)** | `src/services/ticketMyRepublicHelpers.test.ts`, `src/utils/uiLayoutHelpers.test.ts`, `docs/nav/04B1b_FINDINGS.md`, `docs/nav/KNOWN_ISSUES.md`, `docs/nav/patches/tahap-4b1b.patch` |
| **Tahap 4B — Commit 4B-2a** | Migrasi komponen tampilan/laporan (`ReportDataWOView` preset `completed` = `closed` & `wo_installer`, `ContractorAreaRecapView` Opsi B Cancel terpisah, `TextToTableImporter` `CHAR-22` `isDeleted`), pencatatan `KI-05`, & test rekonsiliasi `super_admin`/`dispatch` (`WO Selesai (Closed)` = daftar = KPI `counts.closed`) | **SELESAI (DISETUJUI PO dengan 3 catatan)** | `src/components/reports/ReportDataWOView.tsx`, `src/components/reports/ContractorAreaRecapView.tsx`, `src/components/textToTable/TextToTableImporter.tsx`, `tests/woClassificationCharacterization.test.ts`, `tests/woClassificationReconciliation.test.ts`, `docs/nav/04B2a_REPORT.md`, `docs/nav/KNOWN_ISSUES.md`, `docs/nav/patches/tahap-4b2a.patch` |
| **Tahap 4B — Commit 4B-2a-fix** | Pembedaan label & tooltip metrik tanpa ubah logika: rekap kontraktor `"Selesai Lapangan"` (`isWoCompletedOrClosedCanonical`, non-Cancel) vs laporan WO `"Closed (Approved)"` (`isTicketClosedCanonical`) | **SELESAI** | `src/components/reports/ContractorAreaRecapView.tsx`, `src/components/reports/ReportDataWOView.tsx`, `tests/woClassificationCharacterization.test.ts`, `tests/woClassificationReconciliation.test.ts`, `docs/nav/patches/tahap-4b2a-fix.patch` |
| **Tahap 4B — Commit 4B-2b (Tahap 1)** | Analisis + test only (0 ubah komponen/backend): ekstrak aturan `server/supabaseAdapter.ts:7822-7849`, uji dua arah 22 fixture untuk 4 komponen reassign, resolusi konflik `CHAR-18` (Opsi B) vs `CHAR-19` (`KI-05`) & Opsi (i) vs (ii-A/ii-B) + nasib `CHAR-12..19` | **SELESAI (STOP — menunggu keputusan PO)** | `docs/nav/04B2b_ANALYSIS.md`, `tests/woReassignPreconditionAnalysis.test.ts`, `docs/nav/PROGRESS.md`, `docs/nav/patches/tahap-4b2b1.patch` |
| **Tahap 4B — Commit 4B-2b (Tahap 2) s.d. 4E** | Implementasi komponen kelayakan reassign sesuai opsi terpilih PO, shared dual-dimension filter + filter Leader, tab explorer WO, hapus modul navigasi orphan (`DEC-07`) di akhir | **BELUM DIMULAI** | *Menunggu keputusan PO atas `docs/nav/04B2b_ANALYSIS.md`* |

---

## 2. Rekap Keputusan (PO Binding Decisions)

### Keputusan Baseline (`DEC-01` s.d. `DEC-10` dari `docs/nav/02_DESIGN.md`)
- **DEC-01:** Kegagalan baseline subtest Fase 3C (`tests/sidebarBaselineSnapshot.test.ts:369`, 166 kelas `dark:*-[#hex]` pada `navIconPalette.ts`) dicatat sebagai *known issue* di `docs/nav/KNOWN_ISSUES.md` (**JANGAN diperbaiki** pada pekerjaan konsolidasi navigasi).
- **DEC-02:** Pelacakan tanpa `.git` lokal menggunakan daftar file berubah dan patch berurutan (`docs/nav/patches/tahap-*.patch`) per tahap/commit.
- **DEC-03:** `LeaderPortal` dipecah; `quota_settings` menjadi komponen mandiri `QuotaSettingsView.tsx`; seluruh 7 route lama (`leader_portal`, `wo_assignment`, `reassign_wo`, `dashboard`, `progress_dashboard`, `installer_mgmt`, `contractor_recap`) tetap terbuka via alias/route.
- **DEC-04:** RBAC `dispatch` mengikuti backend `requireSuperAdmin`; tidak membuka endpoint backend baru. Diverifikasi via SSR test terpisah (`tests/dispatchSetupHubReadOnly.test.ts`).
- **DEC-05:** `installer_mgmt` untuk `super_admin` dijadikan **read-only (roster & absensi)** (registrasi dikunci pada Commit 2; row actions edit/toggle/reset & modal edit/reset dinonaktifkan untuk `super_admin` pada Commit 3); `form_sameday` eksklusif `dispatch` (Commit 3).
- **DEC-06:** `report_installer` diarahkan sebagai alias ke `contractor_recap` (`['super_admin', 'dispatch', 'leader']`); `management_data_portal` di-resurface khusus `super_admin` (Commit 3).
- **DEC-07:** Orphan navigation dihapus pada commit terakhir (Commit 4E) setelah `grep` 0 import aktif; `import` di Work Order Management, `monitoring_maps` di Workforce & Contractor (Commit 3).
- **DEC-08:** Security Guard Fix diselesaikan lebih dahulu pada Commit 1 memakai `evaluateRouteAccess` dan aturan `menuAccessRules` yang sudah ada.
- **DEC-09:** Endpoint backend `PUT/PATCH /api/installers/:id` di `server.ts` tidak diubah pada konsolidasi navigasi ini (`KI-02`).
- **DEC-10:** Pemindahan `staff_attendance` (*Absensi & Monitoring Staf*) dari `system_admin` ke `contractor_field_ops` (*Workforce & Contractor*) karena merupakan fungsi pemantauan kehadiran/shift staf operasional lapangan (sejajar dengan `staff_leave_schedule` & `installer_mgmt`), sementara RBAC & guard tetap eksklusif `super_admin` (`menuAccessRules.ts:286`, `routeAccessGuard.tsx:230`).

*(Catatan `KNOWN_ISSUES.md` terbaru: `KI-03` mencatat kegagalan baseline `tests/backgroundOperations.test.ts:324` yang terbukti gagal identik 5 pass / 1 fail pada kondisi sebelum Patch 1–3.)*

### Perbaikan & Keputusan Teknis Tambahan Saat Verifikasi Bersyarat Commit 2
1. **Ekstraksi `AppMainRouteSwitch` (`src/App.tsx:282-965`):** Dipindahkan apa adanya dari `MainLayout.renderContent()` (`55` `case` branch + `default`, total `App.tsx` = `64` branch / `59` route ID unik + `2` blok redirect `schedule`/`schedule_calendar` = `61` route ID) dengan props opsional `*Override` khusus unit/SSR test agar routing bisa diuji tanpa me-mount konteks penuh `MainLayout`. Dikonfirmasi `MainLayout` (`src/App.tsx:1940-1957`) tidak pernah mengisi satu pun prop `*Override` di produksi.
2. **Timer Auto-Redirect Stabil (`useRef`):** `RestrictedAccessView` (`src/utils/routeAccessGuard.tsx:385-404`) dan `AccessDeniedRedirectView` (`src/App.tsx:198-226`) kini menyimpan `onRedirect` ke `onRedirectRef` sehingga `useEffect` timer tidak di-reset saat komponen induk mengalami re-render dengan callback inline baru.
3. **Pembatasan Registrasi Installer untuk `super_admin`:** Menutup celah UI pada sub-tab `Tim Teknisi` di `ManagementInstallerView.tsx:1037` (`canRegisterInstaller={isLeader}`) dan `LeaderTechnicianManagementView.tsx` agar tombol `+ Tambah Teknisi`, form registrasi inline, dan handler `onRegisterInstaller` tidak tersedia bagi `super_admin` (selaras dengan backend `403 INSTALLER_REGISTRATION_FORBIDDEN_FOR_SUPERADMIN`), sementara `leader` tetap memiliki izin registrasi penuh.
4. **Patch Inkremental Commit 2:** `docs/nav/patches/tahap-3-commit-2.patch` dibuat bersih sebagai diff inkremental langsung di atas state pasca `tahap-3-commit-1.patch` dan terverifikasi lulus `git apply --check` secara berurutan (`tahap-3-commit-1.patch` → `tahap-3-commit-2.patch`).

---

## 3. Daftar File Berubah pada Commit 2

| File | Jenis Perubahan | Ringkasan |
|---|---|---|
| `src/components/workforce/QuotaSettingsView.tsx` | **BARU** | Ekstraksi penuh UI & logika kuota (`super_admin` R/W + `leader` read-only + `dispatch` access denied + `DailyLimitSettingsModal`) dari `LeaderPortal.tsx`. |
| `src/components/portals/LeaderPortal.tsx` | **DIUBAH** | Hapus UI/state kuota & sub-tab duplikat (`dashboard`, `progress_dashboard`, `installer_mgmt`, `contractor_recap`); fokus pada `wo_assignment` & `reassign_wo`. |
| `src/components/portals/LeaderTechnicianManagementView.tsx` | **DIUBAH** | Tambah prop opsional `canRegisterInstaller?: boolean` (default `isLeaderRole`) untuk mengontrol visibilitas & eksekusi registrasi teknisi baru. |
| `src/components/users/ManagementInstallerView.tsx` | **DIUBAH** | Integrasi sub-tab `Tim Teknisi`, kunci `canRegisterInstaller={isLeader}` & guard `onRegisterInstaller` agar `super_admin` tidak dapat mengakses aksi registrasi. |
| `src/utils/routeAccessGuard.tsx` | **DIUBAH** | Stabilisasi timer auto-redirect pada `RestrictedAccessView` menggunakan `onRedirectRef = useRef(onRedirect)`. |
| `src/App.tsx` | **DIUBAH** | Arahkan `quota_settings` ke `<QuotaSettingsView />`, petakan `leader_portal` ke `wo_assignment`, ekstrak `AppMainRouteSwitch`, ekspor & stabilkan `AccessDeniedRedirectView` dengan `onRedirectRef`. |
| `tests/leaderPortalSplitQuotaExtract.test.ts` | **BARU** | Verifikasi ekstraksi `QuotaSettingsView` (statis & SSR per role `super_admin`/`leader`/`dispatch`), pemisahan `LeaderPortal`, `ManagementInstallerView` + `Tim Teknisi` registrasi (`super_admin` hidden vs `leader` visible), serta routing `AppMainRouteSwitch`. |
| `tests/routeAccessGuardHash.test.ts` | **DIUBAH** | Tambah test stabilitas timer redirect saat parent re-render & test resolusi `#hash` + akses per role (`super_admin`, `leader`, `dispatch`, `installer`) untuk semua 7 route lama. |
| `tests/uiAccessRefinementAudit.test.ts` | **DIUBAH** | Sesuaikan path baca file audit kuota dari `LeaderPortal.tsx` ke `QuotaSettingsView.tsx` tanpa mengubah/melemahkan asersi. |
| `tests/task05aStage1RoleNavigationLayout.test.ts` | **DIUBAH** | Sesuaikan path baca file kuota & marker slice blok Superadmin di `QuotaSettingsView.tsx` tanpa mengubah/melemahkan 5 asersi read-only. |
| `docs/nav/PROGRESS.md` | **BARU** | Ringkasan progres, keputusan, status selesai/sisa, dan daftar file berubah. |
| `docs/nav/patches/tahap-3-commit-2.patch` | **DIPERBARUI** | Patch inkremental terverifikasi di atas `tahap-3-commit-1.patch`. |

---

## 4. Ringkasan & File Berubah pada Commit 3 (Struktur 7 Grup + Alias + Update Snapshot)

### Ringkasan Implementasi Commit 3
- **Struktur 7 Grup Domain:**
  - `super_admin` & `dispatch`: `Menu utama` + 5 grup workspace (`work_order_ops`, `contractor_field_ops`, `reports_analytics`, `database_integrity`, `system_admin`; `reports_analytics` terisi penuh, grup kosong otomatis disembunyikan).
  - `leader`: 4 menu utama (`dashboard` / `Dashboard Leader`, `wo_assignment` / `Assign WO`, `overdue_wo`, `contact_centre`) + 2 grup workspace (`leader_team_quota`, `leader_field_monitoring`).
  - `installer`: terisolasi tanpa sidebar (`hasSidebar: false`, Bottom Nav 4 tab tidak berubah).
- **Perubahan Permission Sesuai Persetujuan (Rule 1):**
  - `wo_assignment` & `reassign_wo` ditambahkan `'super_admin'` (`['super_admin', 'leader']`).
  - `history_progress` ditambahkan ke `DEFAULT_SUBMENU_ITEMS` (`reports_analytics`, `roles: ['super_admin', 'dispatch']`).
  - `report_installer` dialiaskan identik dengan `contractor_recap` (`['super_admin', 'dispatch', 'leader']`) di `menuAccessRules.ts` & `routeAccessGuard.tsx`.
  - `management_data_portal` (`Audit Kualitas Data & Backup`) di-resurface di `database_integrity` khusus `super_admin`.
  - `form_sameday` dihapus dari `ROLE_NAVIGATION_LAYOUTS.super_admin.groups` (eksklusif `dispatch`).
  - `ManagementInstallerView.tsx` dikunci menjadi **Read-Only (roster & absensi)** untuk `super_admin` (`DEC-05`).
  - Zero perubahan pada `DEFAULT_ROLE_PERMISSIONS` (`src/services/authService.ts`), `server.ts`, maupun `api/`.
- **Perbaikan Audit Highlight, Search & Header (Rule 5):**
  - `Sidebar.tsx`: `isMainMenuActive` & `isSubmenuActive` kini menyorot aktif + memperluas grup accordion otomatis untuk seluruh alias (`live_chat`, `wo_management`, `leader_portal`, `import_excel`, `contractors`, `rekap_laporan`, `report_installer`, `data_deletion`, `database_sync`, `sheets_sync`, `offline_sync`) dan seluruh 16 tab/route `SetupHub`.
  - `menuAccessRules.ts`: `MENU_SEARCH_ALIASES` & `GROUP_SEARCH_ALIASES` mencakup label baru maupun alias lama.
  - `Header.tsx`: melengkapi `TAB_TITLES` untuk semua rute/alias baru & tab `SetupHub`.
- **Gap Fitur (Tidak Dibuat Halaman Placeholder — Rule 7):**
  - **"Analisis Kontraktor"**: belum memiliki komponen/halaman khusus di kode (belum dibuat, dicatat sebagai gap; saat ini terwakili sebagian oleh `contractor_recap` & `sla_monitoring`).
  - **"Laporan Kinerja Teknisi" (terpisah)**: `report_installer` kini menjadi alias resmi ke `contractor_recap` sesuai `DEC-06` sampai modul khusus kinerja per teknisi dibangun bila dibutuhkan.

### Daftar File Berubah pada Commit 3

| File | Jenis Perubahan | Ringkasan |
|---|---|---|
| `src/constants/defaultConfig.ts` | **DIUBAH** | Susun ulang `DEFAULT_SUBMENU_ITEMS` ke struktur 7 grup (`wo_assignment`, `reassign_wo`, `history_progress`, `management_data_portal`, `report_data_wo` → `reports_analytics`, `staff_attendance` → `contractor_field_ops`). |
| `src/constants/defaultNavigationConfig.ts` | **DIUBAH** | Selaraskan `DEFAULT_NAVIGATION_CONFIG.submenuItems` dengan struktur Commit 3. |
| `src/constants/roleNavigationLayout.ts` | **DIUBAH** | Hapus `form_sameday` dari `super_admin`, perbarui `dispatch.groups`, agregasi submenus Leader dari `work_order_ops`/`contractor_field_ops`/`reports_analytics`. |
| `src/utils/uiLayoutHelpers.ts` | **DIUBAH** | Perbarui `ITEM_TO_WORKSPACE_MAP` dan hapus override Commit 2 `report_data_wo`. |
| `src/utils/navigationDocSanitizer.ts` | **DIUBAH** | Alias `leader_portal`→`wo_assignment` & `report_installer`→`contractor_recap`, migrasi kategori, re-enable & inject item kanonik Commit 3. |
| `src/services/navigationService.ts` | **DIUBAH** | Selaraskan normalisasi/migrasi legacy `navigation_config` & strict idempotency. |
| `src/utils/menuAccessRules.ts` | **DIUBAH** | Terapkan aturan akses & alias pencarian Commit 3 (hanya perubahan yang disetujui). |
| `src/utils/routeAccessGuard.tsx` | **DIUBAH** | Aliaskan akses `report_installer` identik dengan `contractor_recap` (`super_admin`, `dispatch`, `leader`). |
| `src/components/notification/useNotificationCenter.ts` | **DIUBAH** | Sinkronkan `canRoleNavigateToTab` untuk `contractor_recap`, `rekap_laporan`, `report_installer`, `progress_dashboard`. |
| `src/components/layout/sidebar/iconRegistry.ts` | **DIUBAH** | Tambah ikon `management_data_portal: Shield`. |
| `src/components/layout/Sidebar.tsx` | **DIUBAH** | Fix active highlight & auto-expand grup untuk semua alias & 16 tab `SetupHub` (0 `dark:*-[#hex]`). |
| `src/components/layout/Header.tsx` | **DIUBAH** | Lengkapi `TAB_TITLES` untuk item & alias Commit 3 serta tab `SetupHub`. |
| `src/components/users/ManagementInstallerView.tsx` | **DIUBAH** | Enforced mode Read-Only (`DEC-05`) untuk `super_admin` (sembunyikan row actions & kunci handler/modal edit & reset). |
| `tests/sidebarBaselineSnapshot.test.ts` | **DIUBAH** | Update `PHASE1_MENU_SNAPSHOT` & ekspektasi diff Phase 0 → Commit 3 (`KI-01` 166 hex tidak disentuh). |
| `tests/fase1NavigationRestructure.test.ts` | **DIUBAH** | Update ekspektasi struktur 7 grup (`reports_analytics` terisi, `dispatch` `work_order_ops` standalone). |
| `tests/fase3bSidebarUxContent.test.ts` | **DIUBAH** | Update ekspektasi grup accordion pertama `dispatch` (`contractor_field_ops`) di subtest `3B.6`. |
| `tests/task05aStage1RoleNavigationLayout.test.ts` | **DIUBAH** | Update asersi grup Commit 3 (`reports_analytics`, `work_order_ops` standalone dispatch, agregasi Leader). |
| `tests/task05bRemediation.test.ts` | **DIUBAH** | Update asersi Stage 4 untuk `reports_analytics`, `management_data_portal`, & urutan `work_order_ops`. |
| `tests/moveReportDataWoMenu.test.ts` | **DIUBAH** | Update asersi penempatan `report_data_wo` di `reports_analytics` (`order: 1`). |
| `tests/leaderPortalSplitQuotaExtract.test.ts` | **DIUBAH** | Tambah asersi RO `super_admin` pada `ManagementInstallerView` & `report_installer` → `contractor_recap` untuk `leader`/`dispatch`/`super_admin`. |
| `tests/syncNavigationConfig.test.ts` | **DIUBAH** | Update urutan `work_order_ops` & migrasi `report_data_wo` ke `reports_analytics`. |
| `tests/removeScheduleMenu.test.ts` | **DIUBAH** | Update urutan `work_order_ops` pada test anti-Schedule. |
| `tests/commit3NavigationConsolidation.test.ts` | **BARU** | Verifikasi menyeluruh 61 route ID × 4 role, rule permission, zero `*Override` di `MainLayout`, SSR highlight + alias + 16 SetupHub tabs, & search alias. |
| `docs/nav/PROGRESS.md` | **DIUBAH** | Pencatatan status Commit 3, gap, daftar file, & gate STOP. |
| `docs/nav/patches/tahap-3-commit-3.patch` | **BARU** | Patch inkremental Commit 3 terverifikasi berurutan (`1 → 2 → 3`). |

---

## 5. Verifikasi Bersyarat Commit 3 (Commit 3b) & Tahap 4A (Audit WO)

- **Commit 3b (`docs/nav/patches/tahap-3-commit-3b-dispatch-setuphub-test.patch`):**
  - `tests/dispatchSetupHubReadOnly.test.ts` (**BARU**, 3 subtest SSR + route guard): memverifikasi tab `droplists`, `workflows`, `sound`, dan `whatsapp` pada `SetupHubView` untuk role `dispatch` berjalan read-only/lokal tanpa membuka API backend (`DEC-04`), serta memblokir/menyembunyikan tab khusus `super_admin`.
  - `docs/nav/KNOWN_ISSUES.md` (**DIUBAH**): mencatat `KI-03` (`tests/backgroundOperations.test.ts:324` gagal identik `5 pass, 1 fail` pada kondisi baseline sebelum Patch 1–3).
  - `docs/nav/02_DESIGN.md` (**DIUBAH**): mencatat `DEC-10` (justifikasi pemindahan `staff_attendance` dari `system_admin` ke `contractor_field_ops`).
- **Tahap 4A (`docs/nav/04A_WO_DESIGN.md`):**
  - Pemetaan 6 komponen WO + `LeaderPortal`/`LeaderReassignView`, audit fungsi klasifikasi & pembuktian rumus ganda, rancangan Saved Views 2-dimensi terpisah pada satu dataset kanonik, inventaris filter kurang (termasuk filter `Leader` yang hilang UI-nya di `OverdueWorkOrdersView`), checklist fitur lama, rencana Commit `4B`–`4E` + test rekonsiliasi, dan 5 keputusan PO.
  - **Status Eksekusi:** ZERO perubahan kode aplikasi (`src/`, `server.ts`, `shared/`). **STOP — menunggu persetujuan PO sebelum Commit 4B.**

---

## 6. Commit 4B-1 & Commit 4B-1b (Karakterisasi, Perbaikan Regresi Test, & Investigasi Pra-4B-2)

- **Commit 4B-1 (`docs/nav/patches/tahap-4b1.patch`):**
  - `tests/fixtures/woClassificationCharacterizationFixture.ts` (**BARU**): 22 fixture WO deterministik (`WO-CHAR-01` s.d. `WO-CHAR-22`).
  - `tests/woClassificationCharacterization.test.ts` (**BARU**): test karakterisasi rumus lama vs kanonik `shared/woKpiEngine.ts`.
  - `docs/nav/04B1_DIFF_REPORT.md` (**BARU**): laporan selisih per komponen dan item butuh konfirmasi PO.
- **Commit 4B-1b (`docs/nav/patches/tahap-4b1b.patch` — ZERO perubahan kode produksi):**
  - `src/services/ticketMyRepublicHelpers.test.ts:461-491` (**DIUBAH**): perbarui ekspektasi test regresi Commit 1 agar memverifikasi `evaluateRouteAccess` + `<RestrictedAccessView>` `'Akses Dibatasi: Tiket WO'` di `src/App.tsx` dan `src/utils/routeAccessGuard.tsx` tanpa melemahkan asersi `server.ts`.
  - `src/utils/uiLayoutHelpers.test.ts:249-267` (**DIUBAH**): perbarui ekspektasi `workspaceCategories` dan `byId` ke 6 grup domain Commit 3 (`reports_analytics`, `work_order_ops`, dll.) tanpa melemahkan asersi immutability.
  - `docs/nav/04B1b_FINDINGS.md` (**BARU**): hasil investigasi Dashboard KPI Selesai vs `ReportDataWOView` (+ rencana test rekonsiliasi), perbedaan server vs client reassign precondition (termasuk gap backend `CHAR-19`), dampak `leaderQuotaService.ts` (dikeluarkan dari 4B-2), penundaan 3 komponen `KI-04`, serta perbandingan Opsi A vs Opsi B untuk `Failed / Cancelled` (`CHAR-17/18`).
  - `docs/nav/KNOWN_ISSUES.md` (**DIUBAH**): pencatatan **KI-04** (cacat placeholder `'-'` pada `isTicketAssignedCanonical` di `shared/woKpiEngine.ts:823-839`).
  - **Kebijakan Regresi Baru:** Mulai Commit 4B-1b, setiap regresi penuh wajib mencakup **`tests/*.test.ts` DAN `src/**/*.test.ts`**.

---

## 7. Commit `4B-2a-fix`, Catatan Operasional PO, & `4B-2b` Tahap 1

- **Commit `4B-2a-fix` (`docs/nav/patches/tahap-4b2a-fix.patch` — tanpa perubahan logika):**
  - `src/components/reports/ContractorAreaRecapView.tsx`: label KPI 2 diubah menjadi `"Selesai Lapangan"` (dan heading riwayat terbaru menjadi `"WO Selesai Lapangan Terakhir"`) dengan tooltip `CONTRACTOR_RECAP_COMPLETE_TOOLTIP` yang menjelaskan `isWoCompletedOrClosedCanonical` di luar Cancel (`REJECTED`/Revisi dikecualikan).
  - `src/components/reports/ReportDataWOView.tsx`: label tab preset `completed` diubah menjadi `"Closed (Approved)"` dengan tooltip penjelas `isTicketClosedCanonical` (`ticketResult='Closed'`, `statusWOAgent='Closed'`, atau `approvalStatus='APPROVED'`, selaras kartu KPI `Selesai Closed`).
  - `tests/woClassificationCharacterization.test.ts` & `tests/woClassificationReconciliation.test.ts`: penyesuaian label string + tambahan asersi keberadaan tooltip (`title=`) tanpa mengurangi/melemahkan asersi logika.
- **Catatan Operasional PO #3 (Menunggu Konfirmasi Operasional):**
  - Sejak migrasi `4B-2a`, **`CHAR-14`** (`statusWOAgent='Done'`, belum `APPROVED`), **`CHAR-21`** (appointment kemarin, `statusWOInstaller='Completed'`, `approvalStatus='BUTUH APPROVAL'`), serta tiket **`statusWOAgent='Resolved'` yang belum `APPROVED`** **tidak lagi dihitung dalam `"WO Selesai"` (`Closed (Approved)`)** di `ReportDataWOView` preset `completed`, melainkan tetap dianggap `"Selesai Lapangan"` di `ContractorAreaRecapView` sampai diverifikasi/disahkan Dispatch. **Status: menunggu konfirmasi operasional PO.**
- **Commit `4B-2b` Tahap 1 (`docs/nav/patches/tahap-4b2b1.patch` — 0 perubahan komponen & backend):**
  - `tests/woReassignPreconditionAnalysis.test.ts` (**BARU**): ekstraksi test-only aturan `server/supabaseAdapter.ts:7822-7849`, verifikasi dua arah pada 22 fixture (`(a)` client lolos/server tolak vs `(b)` server lolos/client blokir), pembuktian konflik `!isWoCompletedOrClosedCanonical` pada `CHAR-18` & `CHAR-19`, dan tabel nasib `WO-CHAR-12` s.d. `19` per komponen.
  - `docs/nav/04B2b_ANALYSIS.md` (**BARU**): laporan analisis lengkap untuk keputusan PO antara **Opsi (i)** (pertahankan kondisi lama khusus cabang reassign — masih gagal `(a)=0`) vs **Opsi (ii-A / ii-B)** (satu helper cermin `server/supabaseAdapter.ts:7822-7849` — `(a)=0`), beserta persetujuan daftar `(b)` ("lebih ketat dari server": `WO-CHAR-01..03` unassigned dan `WO-CHAR-16` `APPROVED`).


