# MoraJaws Navigation Consolidation — Dokumen Desain Struktur Baru (Tahap 2)

**Tanggal:** 2026-12-13  
**Mode Pekerjaan:** Dokumen Desain Saja (**TIDAK ADA PERUBAHAN KODE APLIKASI**)  
**Target Branch:** `feat/nav-consolidation`  
**Dasar Dokumen:** `docs/nav/01_AUDIT.md`, keputusan Product Owner (PO) pasca-Tahap 1, dan verifikasi langsung kode sumber (`src/App.tsx`, `server.ts`, `shared/woKpiEngine.ts`, `src/utils/menuAccessRules.ts`, `src/utils/routeAccessGuard.tsx`, `src/constants/roleNavigationLayout.ts`, `src/constants/defaultConfig.ts`).  
**Isu Baseline Dikecualikan:** Lihat `docs/nav/KNOWN_ISSUES.md` (`tests/sidebarBaselineSnapshot.test.ts` — 166 kelas `dark:*-[#hex]` pada `navIconPalette.ts` **TIDAK** diubah dalam proyek navigasi ini).

---

## DECISIONS — Tabel Keputusan PO & Hasil Verifikasi Prasyarat

| ID | Topik | Keputusan PO (Binding) | Status Implementasi di Desain |
|---|---|---|---|
| **DEC-01** | **Baseline `sidebarBaselineSnapshot` (166 hex)** | Dicatat sebagai *known baseline issue* di `docs/nav/KNOWN_ISSUES.md`. **JANGAN diperbaiki** di pekerjaan konsolidasi navigasi. | Tercatat di `docs/nav/KNOWN_ISSUES.md`. Subtest Fase 3C tidak disentuh. |
| **DEC-02** | **Tracking perubahan tanpa `.git`** | Sertakan daftar file berubah per tahap (`path` + `timestamp`) dan buat patch per tahap (`docs/nav/patches/tahap-N.patch`). PO yang commit ke `feat/nav-consolidation`. | Patch `tahap-2.patch` dibuat setelah dokumen selesai; format berulang untuk Tahap 3+. |
| **DEC-03** | **Pemecahan `LeaderPortal`** | **SETUJU dipecah**: `quota_settings` diekstrak menjadi komponen mandiri di grup Workforce; sub-tab duplikat di dalam `LeaderPortal` dihapus. Semua route lama (`leader_portal`, `wo_assignment`, `reassign_wo`, `dashboard`, `progress_dashboard`, `installer_mgmt`, `contractor_recap`) **WAJIB tetap menjadi alias**. Prasyarat: periksa izin backend `super_admin` sebelum `leader_portal` dialiaskan ke `wo_assignment`. | Verifikasi backend `super_admin` selesai (lihat laporan di bawah — **AMAN & DIDUKUNG BACKEND**). Ekstraksi `QuotaSettingsView` ditandai untuk Tahap 3. |
| **DEC-04** | **RBAC `dispatch`** | **IKUTI BACKEND**. UI disembunyikan atau dijadikan *read-only* sesuai `requireSuperAdmin`. **API backend tidak dibuka.** | 4 izin tersembunyi tetap tersembunyi. Tab `SetupHubView` untuk `dispatch` (`workflows`, `droplists`, `ui_builder`) tetap *read-only*; tombol hapus WA template tetap khusus `super_admin`. |
| **DEC-05** | **`installer_mgmt` & `form_sameday` untuk `super_admin`** | `installer_mgmt` untuk `super_admin` dijadikan **read-only (roster/absensi)**. `form_sameday` **eksklusif `dispatch`**, hapus dari `ROLE_NAVIGATION_LAYOUTS.super_admin`. | `ManagementInstallerView` untuk `super_admin` menyembunyikan aksi mutasi (`Edit`, `Toggle Status`, `Reset Password`, registrasi). `form_sameday` dihapus dari layout `super_admin`. |
| **DEC-06** | **`report_installer` & `management_data_portal`** | `report_installer` = **alias ke `contractor_recap`**, tanpa halaman baru. `management_data_portal` (*Audit Kualitas Data & Backup*) ditampilkan di **Data Management** khusus `super_admin` memakai izin yang sudah ada. | `report_installer` diarahkan ke `ContractorAreaRecapView`; `management_data_portal` diaktifkan kembali pada grup Data Management khusus `super_admin`. |
| **DEC-07** | **Orphan navigation & penempatan menu** | Navigasi orphan (`NavigationContext`, `defaultNavigationConfig`, `navigationService`, `NavigationManagementView`, endpoint `navigation_config`) dibersihkan pada **tahap terakhir dengan commit terpisah** setelah dibuktikan **0 import aktif via `grep`**. `import` ditempatkan di **Work Order Management**. `monitoring_maps` di **Workforce & Contractor**. | Commit khusus terakhir disiapkan pada Tahap 4. `import` dan `monitoring_maps` ditempatkan sesuai arahan. |
| **DEC-08** | **CRITICAL Guard Fix (`App.tsx`)** | Dua temuan CRITICAL *bypass guard* di `App.tsx` wajib menjadi **commit keamanan terpisah di AWAL Tahap 3**. Gunakan `evaluateRouteAccess` dan aturan `menuAccessRules` yang sudah ada; **JANGAN membuat aturan akses baru**. Sertakan test akses langsung via hash URL untuk `dispatch` dan `leader`. | Menjadi **Commit 1 Tahap 3** sebelum refactor layout atau pemecahan `LeaderPortal`. |

---

## Laporan Pemeriksaan Izin Backend `super_admin` (Prasyarat DEC-03 & DEC-05)

Sebelum mengalihkan alias `leader_portal` → `wo_assignment` untuk `super_admin` dan mengubah `installer_mgmt` menjadi *read-only* untuk `super_admin`, pemeriksaan langsung terhadap `server.ts` dan `src/services/authService.ts` menghasilkan temuan berikut:

| Area / Endpoint | File & Baris | Middleware / Otorisasi Backend | Kesesuaian dengan Keputusan PO |
|---|---|---|---|
| **Assign / Reassign WO** (`POST /api/tickets/assign`) | `server.ts:3648-3663` (`requireLeaderOrAdminForAssignment`), `server.ts:7831`, `server.ts:7968-7977` | Mengizinkan `leader` **dan** `super_admin` (termasuk *override* konflik cuti untuk `super_admin`). Menolak `dispatch` & `installer` (`403`). | **AMAN.** Alias `leader_portal` → `wo_assignment` untuk `super_admin` didukung penuh oleh backend. *(Catatan implementasi: `DEFAULT_SUBMENU_ITEMS` di `src/constants/defaultConfig.ts:546,555` saat ini hanya mencantumkan `roles: ['leader']` untuk `wo_assignment` & `reassign_wo`, sedangkan `leader_portal` di baris `537` mencantumkan `['super_admin', 'leader']`. Pada Tahap 3, `wo_assignment` harus mengizinkan `['super_admin', 'leader']` agar konsisten dengan backend).* |
| **Leader Assignment Feed** (`GET /api/leader/assignment-feed`) | `server.ts:23912-23918` | Mengizinkan `leader`, `super_admin`, `dispatch`. | **AMAN** untuk `super_admin` pada `wo_assignment` & `reassign_wo`. |
| **Kapasitas Teknisi** (`GET /api/leader/technician-capacity`) | `server.ts:23486-23540` | Mengizinkan `leader` dan `super_admin` (*read-only*). | **AMAN** untuk `wo_assignment`, `reassign_wo`, dan `quota_settings`. |
| **Konfigurasi Kuota Harian** (`GET /api/leader/quota-config`, `PUT /api/leader/quota-config`) | `server.ts:23446-23580` | **Khusus `super_admin`** (`FORBIDDEN_SUPERADMIN_ONLY` untuk role lain). | **AMAN.** Mendukung ekstraksi `quota_settings` menjadi komponen mandiri dengan kontrol penuh `super_admin` dan tampilan kapasitas *read-only* untuk `leader` (melalui `/api/leader/technician-capacity`). |
| **Roster & Absensi Installer** (`GET /api/installers`, `GET /api/installers/attendance`, `GET /api/installers/:id/attendance-history`) | `server.ts:19350-19548` | Mengizinkan `super_admin` dan `leader` (area terikat). | **AMAN** untuk tampilan *read-only* roster/absensi di `installer_mgmt`. |
| **Registrasi Installer Baru** (`POST /api/installers`) | `server.ts:19550-19569` | **Menolak `super_admin`** (`403 INSTALLER_REGISTRATION_FORBIDDEN_FOR_SUPERADMIN`). Hanya `leader` yang boleh mendaftarkan installer. | **AMAN.** UI registrasi memang sudah disembunyikan untuk `super_admin`. |
| **Mutasi Installer (`PUT/PATCH /api/installers/:id`)** | `server.ts:19789-20043` | Backend mengizinkan `leader` (scoped) dan `super_admin`. **Namun UI `ManagementInstallerView.tsx:1140-1167`** saat ini masih menampilkan tombol *Edit Data Installer*, *Nonaktifkan/Buka Kunci Akun*, dan *Reset Password & Token 1x* untuk `super_admin`. | **WAJIB DISESUAIKAN DI UI (DEC-05):** Pada Tahap 3, `ManagementInstallerView.tsx` untuk `super_admin` dibuat **murni read-only (roster & absensi)** dengan menyembunyikan `getRowActions` mutasi & menampilkan banner informasi bahwa perubahan akun dikelola melalui **Administrasi Sistem → Users (Super Admin)** atau **Leader Area**. |
| **Form Sameday** (`requireDispatch`) | `server.ts:3665-3679` | Hanya mengizinkan `dispatch`. `super_admin` ditolak `403`. | **SESUAI DEC-05:** `form_sameday` dihapus dari `ROLE_NAVIGATION_LAYOUTS.super_admin`. |
| **Audit Kualitas & Backup (`management_data_portal`)** | `server.ts:3628-3646` (`requireManagementData`) & backup endpoints | Hanya `super_admin` (`SUPERADMIN_ONLY_MANAGEMENT_DATA`). `routeAccessGuard.tsx:230` sudah membatasi `management_data_portal` ke `normRole === 'super_admin'`. | **AMAN.** Mengembalikan `management_data_portal` ke grup Data Management khusus `super_admin` memakai izin & guard yang sudah ada. |
| **SetupHubView untuk `dispatch`** | `server.ts:14995, 20812, 20878, 20981` (`requireSuperAdmin`) & `server.ts:20385, 20412` (`wa-templates`) | `POST /api/config/global`, `PUT /api/global-config/:key`, `DELETE /api/supabase/wa-templates/:id` memakai `requireSuperAdmin`. `POST/PUT /api/supabase/wa-templates` memakai `requireTemplateManager` (mengizinkan `dispatch`). | **TERVERIFIKASI:** `WorkflowManager.tsx:48`, `DroplistManagementView.tsx:361`, `UIConfigurationBuilder.tsx:228`, dan `TemplateBuilder.tsx:490` sudah memblokir/menyembunyikan mutasi `requireSuperAdmin` bagi non-`super_admin` (`sound` disimpan lokal per perangkat di `SoundContext.tsx:257`). |

---

## Urutan Commit Tahap 3 & Tahap 4 (Wajib Guard Fix Terlebih Dahulu)

1. **Tahap 3 — Commit 1 (Security Commit — WAJIB PERTAMA):**  
   **Judul:** `fix(security): enforce routeAccessGuard for leader_portal/wo_assignment/reassign_wo and report routes in App.tsx`  
   **Cakupan:**
   - Menutup *bypass* guard pada `src/App.tsx:1376-1405` (`leader_portal`, `wo_assignment`, `reassign_wo`) agar memanggil `evaluateRouteAccess` yang sudah ada (memblokir `dispatch` & `installer` ke `RestrictedAccessView`).
   - Menutup *bypass* guard pada `src/App.tsx:1334-1344, 1406-1412` (`report_data_wo`, `history_progress`, `progress_dashboard`) agar dievaluasi lewat `evaluateRouteAccess` memakai aturan akses yang **sudah ada** di `DEFAULT_SUBMENU_ITEMS` / `ROLE_NAVIGATION_LAYOUTS` / `menuAccessRules.ts` **tanpa membuat aturan akses baru**.
   - Memastikan callback `onRedirect` pada `RestrictedAccessView` & `GuardedHubRoute` di `App.tsx` menggunakan `navigateTo` (bukan hanya `setActiveTab`) sehingga URL hash (`window.location.hash`) ikut bersih saat redirect.
   - Menambahkan unit/integration test akses langsung via hash URL untuk role `dispatch` (`#leader_portal`, `#wo_assignment`, `#reassign_wo`, `#management_data_portal`) dan role `leader` (`#report_data_wo`, `#history_progress`, `#import`, `#setup`, `#form_sameday`).

2. **Tahap 3 — Commit 2 (`LeaderPortal` Decomposition & `QuotaSettingsView` Extraction):**  
   **Judul:** `refactor(leader): extract QuotaSettingsView and remove duplicate sub-tabs from LeaderPortal`  
   **Cakupan:**
   - Ekstrak panel `quota_settings` dari `src/components/portals/LeaderPortal.tsx:3879-4061` (+ `DailyLimitSettingsModal` & logika fetch/save kuota di `LeaderPortal.tsx:250-380`) menjadi komponen mandiri `src/components/workforce/QuotaSettingsView.tsx`.
   - Hapus switcher sub-tab duplikat internal di `LeaderPortal.tsx` yang menduplikasi menu sidebar (`dashboard`, `progress_dashboard`, `installer_mgmt`, `contractor_recap`, `quota_settings`), sehingga `LeaderPortal.tsx` fokus pada `wo_assignment` & `reassign_wo` (atau alias `leader_portal` → `wo_assignment`).
   - Pastikan seluruh route lama tetap menjadi alias valid (zero breaking links dari widget `StitchLeaderCommandHub` maupun bookmark hash).

3. **Tahap 3 — Commit 3 (Konsolidasi Menu 7 Grup, Aliasing & Konsistensi RBAC UI):**  
   **Judul:** `feat(nav): consolidate sidebar into 7 domain groups, preserve aliases, enforce super_admin read-only installer_mgmt`  
   **Cakupan:**
   - Update `src/constants/defaultConfig.ts`, `src/constants/roleNavigationLayout.ts`, `src/utils/menuAccessRules.ts`, `src/utils/routeAccessGuard.tsx` sesuai Struktur Menu 7 Grup:
     - Hapus `form_sameday` dari `ROLE_NAVIGATION_LAYOUTS.super_admin`.
     - Tambahkan `wo_assignment` (alias `leader_portal`) & `reassign_wo` untuk `super_admin` di grup **Work Order Management** (atau konsisten antara `super_admin` & `leader`).
     - Tempatkan `import` di **Work Order Management** dan `monitoring_maps` di **Workforce & Contractor**.
     - Aktifkan `management_data_portal` di **Data Management** khusus `super_admin` memakai izin yang sudah ada.
     - Aktifkan `history_progress` di `DEFAULT_SUBMENU_ITEMS` agar grup **Reports & Analytics** muncul sesuai layout.
     - Jadikan `report_installer` alias penuh ke `contractor_recap` (`ContractorAreaRecapView`, tanpa halaman baru).
   - Jadikan `ManagementInstallerView.tsx` **read-only (roster & absensi)** untuk `super_admin`.
   - Perbaiki *active menu highlight* di `src/components/layout/Sidebar.tsx:40-56` (menambahkan `report_installer` ke `contractor_recap`, `leader_portal` pada `isSubmenuActive('wo_assignment')` bila di grup, `management_data_portal`, serta alias `SetupHub`).
   - Perbarui test snapshot navigasi (`tests/fase1NavigationRestructure.test.ts`, `tests/fase1FCompatibilityAndLanding.test.ts`, dll. — tanpa menyentuh subtest Fase 3C 166 hex di `sidebarBaselineSnapshot.test.ts`).

4. **Tahap 4 — Commit 4 (Tahap Terakhir — Commit Terpisah Pembersihan Navigasi Orphan):**  
   **Judul:** `chore(nav): remove unused NavigationContext and legacy navigation_config pipeline`  
   **Prasyarat Wajib:** Jalankan `grep -rnIE "NavigationContext|navigation_config|defaultNavigationConfig|navigationService|NavigationManagementView" src/ server.ts api/ tests/` dan buktikan **0 import aktif** di modul runtime (`src/App.tsx`, `src/main.tsx`, komponen aktif) sebelum menghapus.  
   **Cakupan:**
   - Hapus file orphan frontend (`src/context/NavigationContext.tsx`, `src/constants/defaultNavigationConfig.ts`, `src/services/navigationService.ts`, `src/components/settings/NavigationManagementView.tsx`).
   - Hapus/bersihkan test orphan khusus pipeline lama (`tests/syncNavigationConfig.test.ts`, dll.) serta evaluasi endpoint/referensi `navigation_config` di `server.ts` / `api/_server.mjs` (pastikan aman untuk production Supabase sebelum disentuh — detail risiko di Bagian 5).

---

## 1. Struktur Menu Baru per Grup (Menggunakan Halaman yang Sudah Ada)

Prinsip konsolidasi: **7 grup domain** yang jelas untuk role bersidebar (`super_admin`, `dispatch`, `leader`), tetap memakai rule `accordion_min_2` (grup dengan ≥ 2 item tampil sebagai accordion, grup dengan 1 item tampil sebagai item mandiri agar tidak ada grup berisi 1 anak yang membuang klik), dan **mode terisolasi (`isolated_no_sidebar`)** untuk `installer`.

> **Legenda Status Komponen:**
> - `[EXISTING]` = Halaman/komponen sudah ada dan siap dipakai langsung.
> - `[EXTRACT / REFACTOR — JANGAN DIBUAT DI TAHAP 2]` = Perlu ekstraksi/penyesuaian pada komponen yang sudah ada saat Tahap 3 (tanpa membuat fitur bisnis baru).

### 1.1 Grup 1 — Dashboard (Standalone Utama)
| Menu ID | Label Tampil (Per Role) | Komponen Target | Status Komponen | Keterangan |
|---|---|---|---|---|
| `dashboard` | `Dashboard Monitoring` (`super_admin`, `dispatch`) / `Dashboard Leader` (`leader`) | `DashboardOverview.tsx` (`OpsCommandHero`, `StitchOpsCommandCenter`, `StitchDispatchWorkspace`, atau `StitchLeaderCommandHub`) | `[EXISTING]` | Landing default pasca-login untuk 3 role desktop/leader. Sub-view `verification` di `OpsCommandHero` diselaraskan ke `verification_desk` (lihat Bagian 7). |

### 1.2 Grup 2 — Work Order Management (`work_order_ops`)
| Penempatan | Menu ID | Label Kanonik | Role yang Melihat | Komponen Target | Status Komponen |
|---|---|---|---|---|---|
| Utama (Pinned) | `tickets` | `Semua WO` / `Tiket WO` | `super_admin`, `dispatch` | `TicketsTable.tsx` (`Approval Today` + `WO Assigned`) | `[EXISTING]` |
| Utama (Pinned) | `overdue_wo` | `Overdue WO` | `super_admin`, `dispatch`, `leader` | `OverdueWorkOrdersView.tsx` | `[EXISTING]` |
| Utama (Pinned) | `verification_desk` | `Antrean Verifikasi` / `Verifikasi` | `super_admin`, `dispatch` | `DispatchVerificationDesk.tsx` | `[EXISTING]` |
| Grup WO Mgmt | `wo_assignment` | `Assign WO` *(alias: `leader_portal`)* | `super_admin`, `leader` *(Pinned Utama u/ `leader`)* | `LeaderPortal.tsx` (mode `wo_assignment`) | `[REFACTOR — Tahap 3 Commit 2]` (hapus sub-tab duplikat; `leader_portal` jadi alias) |
| Grup WO Mgmt | `reassign_wo` | `Reassign WO` | `super_admin`, `leader` | `LeaderPortal.tsx` (mode `reassign_wo` / `LeaderReassignView.tsx`) | `[EXISTING]` |
| Grup WO Mgmt | `import` | `Import WO` *(DEC-07: masuk WO Management)* | `super_admin` | `TextToTableImporter.tsx` | `[EXISTING]` |
| Grup WO Mgmt | `form_sameday` | `Form Sameday` *(DEC-05: eksklusif `dispatch`)* | `dispatch` | `FormSamedayView.tsx` | `[EXISTING]` (hapus dari layout `super_admin`) |

> *Catatan `accordion_min_2`:* Untuk `super_admin` (`wo_assignment`, `reassign_wo`, `import` = 3 item → accordion) dan `dispatch` (hanya `form_sameday` = 1 item di grup ini → otomatis tampil ringkas sebagai standalone workspace item sesuai `accordion_min_2`, tanpa folder 1 anak). Untuk `leader`, `wo_assignment` tetap menjadi *main menu* teratas (mengikuti UX Leader cepat 1-klik) dan `reassign_wo` berada di grup kerja `leader`.

### 1.3 Grup 3 — Communication Center (Standalone / Grup Komunikasi)
| Penempatan | Menu ID | Label Kanonik | Role yang Melihat | Komponen Target | Status Komponen |
|---|---|---|---|---|---|
| Utama (Pinned) | `contact_centre` | `LiveChat` *(alias: `live_chat`)* | `super_admin`, `dispatch`, `leader` | `ContactCentreView.tsx` | `[EXISTING]` |

> *Catatan:* Di grup Komunikasi untuk role `super_admin`/`dispatch`/`leader`, hanya ada `contact_centre` sebagai halaman operasional chat mandiri (sementara *Template WhatsApp* [`whatsapp`] tetap menjadi tab di `SetupHubView` pada System Administration dan *WhatsApp Pelanggan* [`installer_whatsapp`] tetap di mode terisolasi Installer). Dengan aturan `accordion_min_2`, 1 item pada grup ini otomatis tampil langsung sebagai `LiveChat` tanpa accordion kosong.

### 1.4 Grup 4 — Workforce & Contractor (`contractor_field_ops`)
| Menu ID | Label Kanonik | Role yang Melihat | Komponen Target | Status Komponen |
|---|---|---|---|---|
| `location_basecamp` | `Kontraktor & Basecamp` | `super_admin`, `dispatch`, `leader` | `LocationBasecampView.tsx` | `[EXISTING]` |
| `monitoring_maps` | `Monitoring Maps` *(DEC-07: di Workforce)* | `super_admin`, `dispatch`, `leader` | `MonitoringMapsView.tsx` | `[EXISTING]` |
| `installer_mgmt` | `Management Installer` *(DEC-05: **read-only roster/absensi** u/ `super_admin`; full u/ `leader`)* | `super_admin` (RO), `leader` (R/W scoped) | `ManagementInstallerView.tsx` | `[REFACTOR — Tahap 3 Commit 3]` (mode read-only untuk `super_admin`) |
| `quota_settings` | `Pengaturan Kuota` | `super_admin` (R/W), `leader` (RO kapasitas) | **`QuotaSettingsView.tsx`** *(diekstrak dari `LeaderPortal.tsx:3879-4061`)* | `[EXTRACT — Tahap 3 Commit 2; JANGAN DIBUAT DI TAHAP 2]` |
| `staff_leave_schedule` | `Cuti & Jadwal Staf` | `super_admin`, `dispatch`, `leader` | `StaffLeaveScheduleView.tsx` | `[EXISTING]` |
| `staff_attendance` | `Absensi & Monitoring Staf` *(staff internal / presensi)* | `super_admin` | `StaffAttendanceMonitoringView.tsx` | `[EXISTING]` |

> *Catatan `staff_attendance`:* Dipindahkan/dikonsolidasikan dari `system_admin` ke **Workforce & Contractor** karena fungsinya memantau absensi & jam kerja staf lapangan/operasional (tetap khusus `super_admin` sesuai backend).

### 1.5 Grup 5 — Reports & Analytics (`reports_analytics`)
| Menu ID | Label Kanonik | Role yang Melihat | Komponen Target | Status Komponen |
|---|---|---|---|---|
| `report_data_wo` | `Report WO` | `super_admin`, `dispatch` | `ReportDataWOView.tsx` | `[EXISTING]` *(catatan deduplikasi tab internal `history_progress` ditandai di Bagian 7)* |
| `contractor_recap` | `Rekap Total WO per Kontraktor` *(alias: `rekap_laporan`, `report_installer`)* | `super_admin`, `dispatch`, `leader` | `ContractorAreaRecapView.tsx` | `[EXISTING]` (tanpa halaman baru untuk `report_installer`) |
| `history_progress` | `Riwayat Progress WO` | `super_admin`, `dispatch` | `HistoryProgressReportView.tsx` | `[EXISTING]` (ditambahkan ke `DEFAULT_SUBMENU_ITEMS` agar grup Reports & Analytics tidak lagi kosong) |
| `sla_monitoring` | `Monitoring SLA Kontraktor & Vendor` | `super_admin`, `dispatch`, `leader` | `SlaTelemetryDashboardView.tsx` | `[EXISTING]` |
| `progress_dashboard` | `Dashboard Progress WO` | `super_admin`, `dispatch`, `leader` | `LeaderProgressDashboardView.tsx` | `[EXISTING]` |

### 1.6 Grup 6 — Data Management (`database_integrity`)
| Menu ID | Label Kanonik | Role yang Melihat | Komponen Target | Status Komponen |
|---|---|---|---|---|
| `database_management` | `Database Application` *(alias: `data_deletion` untuk dispatch)* | `super_admin` (full), `dispatch` (hanya jika punya `delete_wo_data` → langsung subtab `data_deletion`) | `DatabaseManagementView.tsx` (`DataDeletionManagementView`) | `[EXISTING]` |
| `data_sync` | `Sinkronisasi Data` *(hub tab: `database_sync`, `sheets_sync`, `offline_sync`)* | `super_admin` | `DataSyncHubView.tsx` | `[EXISTING]` |
| `management_data_portal` | `Audit Kualitas Data & Backup` *(DEC-06: re-surface khusus `super_admin`)* | `super_admin` | `ManagementDataPortal.tsx` | `[EXISTING]` *(perlu hapus blokir `itemId === 'management_data_portal'` di `menuAccessRules.ts`)* |

### 1.7 Grup 7 — System Administration (`system_admin`)
| Menu ID | Label Kanonik | Role yang Melihat | Komponen Target | Status Komponen |
|---|---|---|---|---|
| `setup` | `Pusat Pengaturan` *(11-tab Hub: `app_config`, `nav_config`*, `ui_builder`, `interface_behavior`, `branding`, `ops_telemetry`, `db_monitoring`, `offline_sync`, `sheets_sync`, `workflows`, `whatsapp`, `sound`, `email_notifications`, `health_logs`, `health_audit`, `health_login`, `contractors`, `coverage`, `header_mapping`, `droplists`, `users`, `roles`, `database`)* | `super_admin` (full), `dispatch` (tab terbatas: `workflows` [RO], `sound` [lokal], `whatsapp` [R/W tanpa delete], `droplists` [RO], plus `ui_builder`/`health_logs` hanya jika permission aktif) | `SetupHubView.tsx` | `[EXISTING]` |
| `audit_logs` | `Audit Log & History` | `super_admin` | `AuditLogViewer.tsx` | `[EXISTING]` |
| `login_logs` | `Login Log` | `super_admin` | `LoginLogView.tsx` | `[EXISTING]` |

*\*Catatan tab `nav_config` di `SetupHubView`: Memakai `NavigationConfigView.tsx` (yang mengelola `DEFAULT_NAVIGATION_DOC` di `UIConfigContext`), BUKAN `NavigationManagementView.tsx` yang orphan.*

### 1.8 User Menu & Mode Terisolasi Installer (`installer`)
- **User Menu (Header/Sidebar Footer):** `my_profile` (`UserProfileView.tsx` — semua role) `[EXISTING]`, `Ubah Password`, `Session Timeout`.
- **Installer (`isolated_no_sidebar`, Bottom Nav 4 item + Header Profile):**
  - `installer_dashboard` (`InstallerDashboardView.tsx`) `[EXISTING]` — landing default installer.
  - `installer_tasks` (`InstallerPortal.tsx` filter `tugas_baru`; alias `installer_portal` filter `all`) `[EXISTING]`.
  - `installer_whatsapp` (`InstallerWhatsAppCenter.tsx`) `[EXISTING]`.
  - `installer_chat` (`ContactCentreView.tsx` mode installer) `[EXISTING]`.

---

## 2. Tabel Pemetaan Route Lama → Route / Tab Baru + Jenis Redirect / Alias

Seluruh route lama dijamin tetap bekerja melalui resolusi di `App.tsx`, `routeAccessGuard.tsx`, `Sidebar.tsx`, dan `navigationDocSanitizer.ts` tanpa broken URL hash (`#route`).

| Route Lama / Legacy ID | Route Kanonik Baru / Sub-Tab | Grup Domain Baru | Jenis Redirect / Alias | Perilaku URL Hash & Highlight Sidebar |
|---|---|---|---|---|
| `dashboard` | `dashboard` (Role-aware: Ops Command Hub / Leader Command Hub) | Dashboard | **Canonical** | Tetap `#dashboard`; Main Menu `dashboard` aktif. |
| `leader_portal` | `wo_assignment` (`LeaderPortal` mode `wo_assignment`) | Work Order Management *(Pinned utk `leader`, Group utk `super_admin`)* | **Route Alias + Guard** (`evaluateRouteAccess` izin `super_admin` & `leader`) | Tetap `#leader_portal` (atau redirect mulus ke `#wo_assignment` via alias di `App.tsx`); Sidebar menyorot `wo_assignment`. |
| `wo_assignment` | `wo_assignment` | Work Order Management | **Canonical** | `#wo_assignment` aktif; disorot di Main Menu (`leader`) / Group (`super_admin`). |
| `reassign_wo` | `reassign_wo` | Work Order Management | **Canonical** | `#reassign_wo` aktif; disorot di grup terkait. |
| `wo_management` | `tickets` | Work Order Management | **Route Alias** (`App.tsx:1257`) | `App.tsx` merender `TicketsTable`; `Sidebar.tsx:42` menyorot `tickets`. |
| `tickets` | `tickets` (Sub-tab `approval_today` / `wo_assigned`) | Work Order Management | **Canonical** | `#tickets` aktif. |
| `overdue_wo` | `overdue_wo` | Work Order Management | **Canonical** | `#overdue_wo` aktif. |
| `verification_desk` | `verification_desk` | Work Order Management | **Canonical** | `#verification_desk` aktif. |
| `import_excel` | `import` | Work Order Management | **Route Alias** (`App.tsx:1284` + `routeAccessGuard.tsx:218`) | Guard `super_admin`; merender `TextToTableImporter`; `Sidebar` perlu menyorot `import` untuk `import_excel`. |
| `import` | `import` | Work Order Management | **Canonical** (khusus `super_admin`) | `#import` aktif. |
| `form_sameday` | `form_sameday` | Work Order Management | **Canonical** (eksklusif `dispatch`) | `super_admin` yang akses `#form_sameday` diarahkan ke `RestrictedAccessView` → `#dashboard`. |
| `contact_centre`, `live_chat` | `contact_centre` | Communication Center | **Canonical (`contact_centre`) / Alias (`live_chat`)** | `App.tsx:1537-1538` merender `ContactCentreView`; `Sidebar` menyorot `contact_centre` untuk `live_chat`. |
| `contractors` | `location_basecamp` | Workforce & Contractor | **Route Alias** (`App.tsx:1465-1466`) | Merender `LocationBasecampView`; `Sidebar` menyorot `location_basecamp` untuk `contractors`. |
| `location_basecamp` | `location_basecamp` | Workforce & Contractor | **Canonical** | `#location_basecamp` aktif. |
| `monitoring_maps` | `monitoring_maps` | Workforce & Contractor *(DEC-07)* | **Canonical** | `#monitoring_maps` aktif. |
| `installer_mgmt` | `installer_mgmt` | Workforce & Contractor | **Canonical** (`super_admin` = RO, `leader` = R/W) | `#installer_mgmt` aktif. |
| `quota_settings` | `quota_settings` (`QuotaSettingsView.tsx` mandiri) | Workforce & Contractor | **Canonical (Refactored Target)** | Memutus ketergantungan render ke `LeaderPortal`; `LeaderBottomNav` / `StitchLeaderCommandHub` tetap memicu `#quota_settings`. |
| `staff_leave_schedule` | `staff_leave_schedule` | Workforce & Contractor | **Canonical** | `#staff_leave_schedule` aktif. |
| `staff_attendance` | `staff_attendance` | Workforce & Contractor *(pindah dari `system_admin`)* | **Canonical** (khusus `super_admin`) | `#staff_attendance` aktif. |
| `report_data_wo` | `report_data_wo` | Reports & Analytics | **Canonical** + **Guard `evaluateRouteAccess`** | Blokir `leader` & `installer` via hash URL di Commit 1. |
| `rekap_laporan` | `contractor_recap` | Reports & Analytics | **Route Alias** (`App.tsx:1445-1447`) | Merender `ContractorAreaRecapView`; `Sidebar.tsx:54` menyorot `contractor_recap`. |
| `report_installer` | `contractor_recap` | Reports & Analytics | **Route Alias** (`DEC-06`, tanpa halaman baru) | Disamakan aksesnya ke `contractor_recap` (`super_admin`, `dispatch`, `leader`); `Sidebar` menyorot `contractor_recap`. *(Lihat Butir Persetujuan #1 di Bagian 7).* |
| `contractor_recap` | `contractor_recap` | Reports & Analytics | **Canonical** | `#contractor_recap` aktif. |
| `history_progress` | `history_progress` | Reports & Analytics | **Canonical** + **Guard `evaluateRouteAccess`** | Ditambahkan ke `DEFAULT_SUBMENU_ITEMS`; guard blokir akses tak berizin via hash URL. |
| `sla_monitoring` | `sla_monitoring` | Reports & Analytics | **Canonical** | `#sla_monitoring` aktif. |
| `progress_dashboard` | `progress_dashboard` | Reports & Analytics | **Canonical** + **Guard `evaluateRouteAccess`** | Diizinkan untuk `super_admin`, `dispatch`, `leader`; diblokir untuk `installer`. |
| `data_deletion` | `database_management` (sub-tab `data_deletion`) | Data Management | **Hub Sub-Tab Alias** (`App.tsx:1592-1595`) | `super_admin` & `dispatch` (`delete_wo_data`) masuk `DatabaseManagementView(initialSubmenu="data_deletion")`; `Sidebar.tsx:48` menyorot `database_management`. |
| `database_management` | `database_management` | Data Management | **Canonical** | `#database_management` aktif. |
| `database_sync`, `sheets_sync`, `offline_sync` | `data_sync` (masing-masing initialTab) | Data Management | **Hub Sub-Tab Alias** (`GuardedHubRoute`) | Khusus `super_admin`; membuka `DataSyncHubView` tab terkait; `Sidebar.tsx:49-53` menyorot `data_sync`. |
| `data_sync` | `data_sync` | Data Management | **Canonical** (khusus `super_admin`) | `#data_sync` aktif. |
| `management_data_portal` | `management_data_portal` | Data Management *(DEC-06)* | **Canonical** (khusus `super_admin`) | Kembali tampil di Sidebar Data Management khusus `super_admin`; `#management_data_portal` aktif. |
| `settings` | `setup` (tab `app_config`) | System Administration | **Hub Sub-Tab Alias** (`evaluateRouteAccess`) | Khusus `super_admin`. `Sidebar.tsx:55` menyorot `setup`. |
| `nav_config`, `ui_builder`, `workflows`, `sound_settings`, `droplist_management`, `setting_droplist`, `setting_droplist_*`, `templates`, `email_notifications`, `users`, `management_role`, `system_health` | `setup` (tab internal sesuai `SETUP_ROUTE_RULES`) | System Administration | **Hub Sub-Tab Alias** (`GuardedHubRoute`) | Menerapkan aturan akses per-tab di `routeAccessGuard.tsx:52-142`; `Sidebar` menyorot `setup`. |
| `setup` | `setup` (`app_config` u/ `super_admin`; `workflows` u/ `dispatch`) | System Administration | **Canonical** | `#setup` aktif. |
| `audit_logs`, `login_logs` | `audit_logs`, `login_logs` | System Administration | **Canonical** (khusus `super_admin`) | `#audit_logs` / `#login_logs` aktif. |
| `installer_portal` | `installer_portal` (semua tugas) / `installer_tasks` (filter `tugas_baru`) | Installer Isolated | **Canonical / Sub-view** (`InstallerPortal`) | Hanya `installer` & `super_admin` (untuk preview). |
| `installer_dashboard`, `installer_whatsapp`, `installer_chat` | `installer_dashboard`, `installer_whatsapp`, `installer_chat` | Installer Isolated | **Canonical** | Bottom nav Installer menyorot tab aktif. |
| `my_profile` | `my_profile` | User Menu | **Canonical** | `#my_profile` aktif untuk semua role terautentikasi. |
| `schedule`, `schedule_calendar` | *(Dihapus)* → Redirect ke `getRoleSafeHomeTab(role)` | — | **Hard Block + Auto-Redirect** (`routeAccessGuard.tsx:322`) | Menampilkan `RestrictedAccessView` lalu redirect aman ke `dashboard` / `installer_dashboard`. |

---

## 3. Matriks Akses 4 Role × Menu (Dengan Sumber Permission Asli)

Keterangan simbol:
- **R/W** = Tampil & dapat baca/tulis penuh (atau terlingkup kontraktor/area untuk Leader)
- **RO** = Tampil *read-only* (tombol mutasi disembunyikan/dinonaktifkan mengikuti backend)
- **COND** = Tampil hanya jika permission dinamis terkait aktif (`hasPermission(...)`)
- **HIDE** = Disembunyikan dari navigasi & diblokir guard route (`RestrictedAccessView` / `AccessDeniedRedirectView`)

| Menu / Route ID | Super Admin | Dispatch | Leader | Installer | Sumber Aturan UI | Sumber Izin / Middleware Backend (`server.ts` & `authService.ts`) |
|---|---|---|---|---|---|---|
| `dashboard` | **R/W** | **R/W** | **R/W** *(Dashboard Leader)* | **HIDE** *(pakai `installer_dashboard`)* | `DEFAULT_STANDALONE_MENUS`, `DashboardOverview.tsx` | `login` + `GET /api/work-orders/kpi-summary` (scoped by role) |
| `tickets` / `wo_management` | **R/W** | **R/W** | **HIDE** | **HIDE** | `menuAccessRules.ts:245`, `routeAccessGuard.tsx:242` | `view_all_wo` + `GET /api/work-orders/ticket-myrepublic`, `/ticket-myrepublic/assigned` |
| `overdue_wo` | **R/W** | **R/W** | **R/W** *(scoped)* | **HIDE** | `menuAccessRules.ts:251`, `App.tsx:1295` | `view_all_wo` / `view_contractor_wo` + `GET /api/work-orders/classifications` |
| `verification_desk` | **R/W** | **R/W** | **HIDE** | **HIDE** | `canAccessVerificationDesk()` (`authService.ts:138`) | `view_all_wo` + `edit_technical_report` (`POST /api/tickets/:id/approve-close` dll.) |
| `wo_assignment` *(alias `leader_portal`)* | **R/W** *(all)* | **HIDE** *(Commit 1 Guard)* | **R/W** *(scoped)* | **HIDE** | `routeAccessGuard.tsx:290`, `App.tsx` (Commit 1 fix), `defaultConfig.ts` | `requireLeaderOrAdminForAssignment` (`POST /api/tickets/assign`), `GET /api/leader/assignment-feed` |
| `reassign_wo` | **R/W** *(all)* | **HIDE** *(Commit 1 Guard)* | **R/W** *(scoped)* | **HIDE** | `routeAccessGuard.tsx:290`, `App.tsx` (Commit 1 fix) | `requireLeaderOrAdminForAssignment` (`POST /api/tickets/assign` mode reassign) |
| `import` / `import_excel` | **R/W** | **HIDE** *(DEC-04: UI `TextToTableImporter` menolak dispatch)* | **HIDE** | **HIDE** | `menuAccessRules.ts:54,266`, `routeAccessGuard.tsx:218` | `import_data` (`server.ts` requireImportPermission; UI dikunci ke `super_admin`) |
| `form_sameday` | **HIDE** *(DEC-05: dihapus dr layout)* | **R/W** | **HIDE** | **HIDE** | `menuAccessRules.ts:283`, `routeAccessGuard.tsx:302`, `ROLE_NAVIGATION_LAYOUTS` | `requireDispatch` (`server.ts:3665`) |
| `contact_centre` / `live_chat` | **R/W** | **R/W** | **R/W** *(scoped)* | **HIDE** *(pakai `installer_chat`)* | `DEFAULT_STANDALONE_MENUS`, `ContactCentreView.tsx` | `access_live_chat` |
| `location_basecamp` / `contractors` | **R/W** | **R/W** *(lihat detail/view)* | **R/W** *(scoped)* | **HIDE** | `routeAccessGuard.tsx:266` | `manage_contractors` / `view_contractor_wo` |
| `monitoring_maps` | **R/W** | **R/W** | **R/W** *(scoped)* | **HIDE** | `DEFAULT_SUBMENU_ITEMS:585`, `ROLE_NAVIGATION_LAYOUTS` | `view_all_wo` / `view_contractor_wo` + `GET /api/installers/attendance` |
| `installer_mgmt` | **RO** *(DEC-05: Roster & Absensi saja)* | **HIDE** | **R/W** *(registrasi & edit scoped)* | **HIDE** | `menuAccessRules.ts:289`, `routeAccessGuard.tsx:290`, `ManagementInstallerView.tsx` | `GET /api/installers*` (`super_admin` & `leader`); `POST /api/installers` (`leader` only, tolak `super_admin` 403) |
| `quota_settings` | **R/W** | **HIDE** | **RO** *(kapasitas tim)* | **HIDE** | `menuAccessRules.ts:254`, `routeAccessGuard.tsx:290`, `leaderQuotaService.ts` | `GET/PUT /api/leader/quota-config` (`super_admin` only); `GET /api/leader/technician-capacity` (`leader` & `super_admin`) |
| `staff_leave_schedule` | **R/W** | **R/W** | **R/W** *(scoped)* | **HIDE** | `menuAccessRules.ts:286` | `manage_leader_schedule` / `staffLeaveService.ts` |
| `staff_attendance` | **R/W** | **HIDE** | **HIDE** | **HIDE** | `menuAccessRules.ts:258`, `routeAccessGuard.tsx:230` | `requireSuperAdmin` / attendance staff monitoring |
| `report_data_wo` | **R/W** | **R/W** | **HIDE** *(Commit 1 Guard)* | **HIDE** | `DEFAULT_SUBMENU_ITEMS:520`, `ROLE_NAVIGATION_LAYOUTS`, `App.tsx` (Commit 1) | `view_all_wo` (`super_admin`, `dispatch`) |
| `contractor_recap` / `rekap_laporan` / `report_installer` | **R/W** | **R/W** | **R/W** *(scoped)* | **HIDE** | `routeAccessGuard.tsx:254`, `ROLE_NAVIGATION_LAYOUTS` | `view_all_wo` / `view_contractor_wo` |
| `history_progress` | **R/W** | **R/W** | **HIDE** *(Commit 1 Guard — lihat Butir #2 Bag. 7)* | **HIDE** | `ROLE_NAVIGATION_LAYOUTS`, `App.tsx` (Commit 1) | `/api/work-orders/progress-history` |
| `sla_monitoring` | **R/W** | **R/W** | **R/W** *(scoped)* | **HIDE** | `App.tsx:1484` | `view_all_wo` / `view_contractor_wo` |
| `progress_dashboard` | **R/W** | **R/W** | **R/W** *(scoped)* | **HIDE** *(Commit 1 Guard)* | `DEFAULT_SUBMENU_ITEMS:558`, `ROLE_NAVIGATION_LAYOUTS`, `App.tsx` (Commit 1) | `view_all_wo` / `view_contractor_wo` |
| `database_management` / `data_deletion` | **R/W** | **COND** *(hanya jika `delete_wo_data` aktif → tab `data_deletion`)* | **HIDE** | **HIDE** | `menuAccessRules.ts:33,273`, `routeAccessGuard.tsx:203`, `DatabaseManagementView.tsx:74` | `requireManagementData` (`super_admin` full); endpoint deletion cek `delete_wo_data` |
| `data_sync` (`database_sync`, `sheets_sync`, `offline_sync`) | **R/W** | **HIDE** | **HIDE** | **HIDE** | `menuAccessRules.ts:260`, `routeAccessGuard.tsx:158` | `requireSuperAdmin` |
| `management_data_portal` | **R/W** *(DEC-06)* | **HIDE** | **HIDE** | **HIDE** | `routeAccessGuard.tsx:230`, `App.tsx:1553`, `ROLE_NAVIGATION_LAYOUTS.super_admin` | `requireManagementData` (`server.ts:3628`, `super_admin` only) |
| `setup` (`SetupHubView` tabs) | **R/W** *(11+ tab)* | **RO / Parsial:** `workflows` (RO), `droplists` (RO), `sound` (lokal), `whatsapp` (R/W tanpa delete); `ui_builder`/`health_logs` (`COND` & RO) | **HIDE** | **HIDE** | `SetupHubView.tsx:203-380`, `routeAccessGuard.tsx:52-142`, `TemplateBuilder.tsx:490` | `requireSuperAdmin` (`POST /api/config/global`, `PUT /api/global-config/:key`, `DELETE /api/supabase/wa-templates/:id`); `requireTemplateManager` (`POST/PUT wa-templates`) |
| `audit_logs` | **R/W** | **HIDE** *(DEC-04)* | **HIDE** | **HIDE** | `menuAccessRules.ts:40,265`, `routeAccessGuard.tsx:230` | `requireAuditLogViewer` (`server.ts` hardcode `super_admin`) |
| `login_logs` | **R/W** | **HIDE** | **HIDE** | **HIDE** | `menuAccessRules.ts:259`, `routeAccessGuard.tsx:230` | `requireSuperAdmin` |
| `installer_dashboard`, `installer_tasks`, `installer_portal`, `installer_whatsapp`, `installer_chat` | **R/W** *(preview)* | **HIDE** | **HIDE** | **R/W** *(scoped `installerId`)* | `routeAccessGuard.tsx:278`, `loginLanding.ts` | `view_assigned_wo`, `edit_technical_report`, `access_live_chat` |
| `my_profile` | **R/W** | **R/W** | **R/W** | **R/W** | `App.tsx` | `login` |

---

## 4. Rancangan Tab / Saved View WO (Satu Dataset / Endpoint + Filter Field/Status Asli)

### 4.1 Arsitektur Dataset Tunggal Kanonik
Seluruh tampilan Work Order di MoraJaws bersumber dari **SATU tabel & domain model kanonik `tickets`** di Supabase/PostgreSQL yang disinkronkan melalui `AppContext` (`/api/work-orders/progressive` + `/api/work-orders/classifications`, dan untuk daftar terpaginasi berkinerja tinggi di `TicketsTable` memakai proyeksi server atas tabel `tickets` yang sama: `/api/work-orders/ticket-myrepublic`, `/api/work-orders/ticket-myrepublic/assigned`, serta `/api/leader/assignment-feed`) dengan predikat klasifikasi tunggal dari `shared/woKpiEngine.ts` & `src/services/woClassificationService.ts`.

Setiap tab/menu WO bekerja sebagai **Saved View (filter deterministik atas field & status asli `Ticket`)**, bukan duplikasi penyimpanan data:

### 4.2 Field & Nilai Status Kanonik Asli dari Kode
1. **Flag Siklus Hidup Dasar:** `isDeleted` (`boolean`), `isArchived` (`boolean`). Semua view aktif wajib mensyaratkan `!t.isDeleted && !t.isArchived`.
2. **Referensi Tanggal Operasional (WIB):** `appointmentDate` (diurai oleh `parseAppointmentDate` / `getTicketWODate` di `src/services/woDateFilterEngine.ts:125`, dibandingkan dengan `todayWIB` `Asia/Jakarta`).
3. **Status Penugasan Teknisi (`statusWOInstaller` & assignment fields):**
   - Belum ditugaskan: `installerName` kosong / `'Unassigned'` / `statusWOInstaller === 'Unassigned'` dan `installerId` kosong (`isTicketAssignedCanonical` di `shared/woKpiEngine.ts:823`).
   - Nilai `statusWOInstaller` asli: `'Unassigned' | 'Assigned' | 'En Route' | 'On Site' | 'Progress' | 'Pending Technical' | 'Completed' | 'Installed' | 'Failed / Cancelled'`.
4. **Status Verifikasi & Persetujuan Dispatch (`approvalStatus`, `dispatchApprovalStatus`, `statusWOAgent`):**
   - `approvalStatus` kanonik (`getTicketCanonicalApprovalStatus`): `'BUTUH APPROVAL' | 'APPROVED' | 'REVISION' | 'NONE'`.
   - `statusWOAgent` kanonik (`normalizeDispatchWoAgentStatusCanonical`, `shared/woKpiEngine.ts:781`): `'OPEN' | 'In Progress' | 'Done' | 'Pending' | 'Reschedule' | 'Cancel' | 'Closed' | 'Resolved'`.
   - `dispatchApprovalStatus`: `'Approved - Done' | 'Approved - Pending' | 'Approved - Reschedule' | 'Approved - Cancel'`.
   - `ticketResult`: `'Closed'`, beserta `closedAt`, `approvedAt`, `reopenHistory`, `assignmentHistory`.
5. **Status Sesi Kerja & Laporan Teknisi:**
   - `checkInAt`, `checkOutAt`, `workSessionStatus` (`'Belum Check-In' | 'Sedang Dikerjakan' | 'Selesai'`), `reportStatusLabel`, `technicalReport.submittedAt`.

### 4.3 Definisi Saved View / Tab Operasional WO
| Nama Tab / Saved View | Lokasi UI | Sumber Dataset / Endpoint | Predikat Filter Eksak (Field & Status Asli) |
|---|---|---|---|
| **Semua WO — Approval Today** | `tickets` (Tab `approval_today`) | `tickets` via `/api/work-orders/ticket-myrepublic` | `!isDeleted && !isArchived && (approvedAt in todayWIB OR approvalStatus === 'APPROVED' today WIB OR reopenedTodayWIB)` + opsi filter `activeKpiDrilldown` dari Dashboard |
| **Semua WO — WO Assigned** | `tickets` (Tab `wo_assigned`) | `tickets` via `/api/work-orders/ticket-myrepublic/assigned` | `!isDeleted && !isArchived && isTicketAssignedCanonical(t)` (punya `installerName`/`installerId` aktif) dengan filter `Area`, `Contractor`, `Cluster`, `Installer`, rentang `tanggalWo` |
| **Overdue WO** | `overdue_wo` | `tickets` + `overdueSummary` (`/api/work-orders/classifications`) | `classifyWorkOrder(t, todayWIB).classification === 'OVERDUE'`, yaitu `appointmentDate < todayWIB` dan belum closed (`!isTicketClosed(t)`). Sub-filter bucket: `1_day`, `2_3_days`, `4_7_days`, `gt_7_days` |
| **Antrean Verifikasi** | `verification_desk` | `scopedTickets` / `tickets` (satu dataset `AppContext`) | `!isDeleted && !isArchived && approvalStatus === 'BUTUH APPROVAL'` (teknisi sudah submit laporan & `checkOutAt` / laporan teknis siap verifikasi QC Dispatch) |
| **Assign WO (Belum Di-assign)** | `wo_assignment` (`LeaderPortal`) | `tickets` + `/api/leader/assignment-feed` | `!isDeleted && !isArchived && appointmentDate === todayWIB` (utk Leader) && `isTicketUnassignedForInitialAssign(t)` && `!isTicketCancelledOrExcludedForAssign(t)` (`statusWOAgent !== 'Cancel'/'Closed'`) |
| **Reassign WO** | `reassign_wo` (`LeaderReassignView`) | `tickets` + `/api/leader/assignment-feed` | `!isDeleted && !isArchived && isTicketAssignedCanonical(t)` && `!isTicketClosed(t)` & dalam scope kontraktor/area user |
| **Form Sameday Express** | `form_sameday` | `tickets` (input/pembuatan & list WO sameday pada tabel `tickets` yang sama) | `appointmentDate === todayWIB` + penanda tipe sameday / input cepat WO baru oleh Dispatch |
| **Report Data WO — Presets** | `report_data_wo` (`ReportDataWOView.tsx:60-214`) | `tickets` (`activeTickets = tickets.filter(t => !t.isArchived && !t.isDeleted)`) | `all_wo`: semua `activeTickets`; `wo_agent`: `agentId \|\| remarksAgent`; `wo_installer`: `Boolean(installerName)`; `pending`: `statusWOInstaller === 'Pending Technical' \|\| statusWOAgent in ['Pending','Reschedule']`; `completed`: `statusWOInstaller === 'Completed' \|\| statusWOAgent in ['Done','Closed','Resolved']`; `overdue`: `classification === 'OVERDUE'`; `reassign_history`: `assignmentHistory.length > 0`; `incomplete_data`: `!(/^[0-9]{7}$/.test(idCustomer)) \|\| !appointmentDate \|\| !customerPhone` |

---

## 5. Daftar File yang Akan Diubah per Tahap Berikutnya + Risiko + Rollback

### 5.1 Rencana File per Commit

#### Tahap 3 — Commit 1 (Security Guard Fix — PALING AWAL)
| File | Perubahan yang Direncanakan |
|---|---|
| `src/App.tsx` | Pasang `evaluateRouteAccess` pada `case 'leader_portal'`, `case 'wo_assignment'`, `case 'reassign_wo'`, `case 'report_data_wo'`, `case 'history_progress'`, `case 'progress_dashboard'`; ubah `onRedirect={setActiveTab}` menjadi `onRedirect={tab => navigateTo(tab)}` pada `RestrictedAccessView` / `GuardedHubRoute`. |
| `src/utils/routeAccessGuard.tsx` | Tambahkan evaluasi rute `report_data_wo`, `history_progress`, `progress_dashboard` menggunakan definisi role/permission yang sudah ada di `DEFAULT_SUBMENU_ITEMS` / `ROLE_NAVIGATION_LAYOUTS` / `menuAccessRules.ts` (tanpa aturan akses baru). |
| `tests/routeAccessGuardHash.test.ts` *(file test baru)* | Test akses langsung via hash URL untuk `dispatch` (`#leader_portal`, `#wo_assignment`, `#reassign_wo`, `#management_data_portal`) & `leader` (`#report_data_wo`, `#history_progress`, `#import`, `#setup`, `#form_sameday`). |

#### Tahap 3 — Commit 2 (`LeaderPortal` Split & Ekstraksi `QuotaSettingsView`)
| File | Perubahan yang Direncanakan |
|---|---|
| `src/components/workforce/QuotaSettingsView.tsx` *(ekstraksi baru)* | Pindahkan UI & state `quota_settings` + modal `DailyLimitSettingsModal` dari `LeaderPortal.tsx:250-380, 3879-4061` ke komponen mandiri (mendukung R/W `super_admin` dan RO kapasitas `leader`). |
| `src/components/portals/LeaderPortal.tsx` | Hapus render `quota_settings`, hapus sub-tab duplikat internal (`dashboard`, `progress_dashboard`, `installer_mgmt`, `contractor_recap`), fokus ke `wo_assignment` & `reassign_wo` (`leader_portal` otomatis memetakan ke `wo_assignment`). |
| `src/App.tsx` | Arahkan `case 'quota_settings'` ke `<QuotaSettingsView />` (tidak lagi membungkus `<LeaderPortal activeLeaderTab="quota_settings" />`); arahkan `case 'leader_portal'` ke `wo_assignment`. |

#### Tahap 3 — Commit 3 (Konsolidasi 7 Grup, Alias, & Read-Only `installer_mgmt`)
| File | Perubahan yang Direncanakan |
|---|---|
| `src/constants/defaultConfig.ts` | Perbarui `DEFAULT_CANONICAL_CATEGORIES` (7 grup domain), `DEFAULT_STANDALONE_MENUS`, dan `DEFAULT_SUBMENU_ITEMS` (`wo_assignment`/`reassign_wo` izinkan `super_admin` & `leader`; `import` di `work_order_ops`; `monitoring_maps` & `staff_attendance` di `contractor_field_ops`; `history_progress`, `progress_dashboard`, `contractor_recap`, `sla_monitoring`, `report_data_wo` di `reports_analytics`; `management_data_portal` di `database_integrity` khusus `super_admin`; hapus `form_sameday` dari layout `super_admin`). |
| `src/constants/roleNavigationLayout.ts` | Selaraskan `ROLE_NAVIGATION_LAYOUTS` (`super_admin`, `dispatch`, `leader`) dengan 7 grup domain, hapus `form_sameday` dari `super_admin`, tempatkan `management_data_portal` di `database_integrity` untuk `super_admin`, pindahkan menu laporan ke `reports_analytics`, `monitoring_maps` & `staff_attendance` ke Workforce. |
| `src/utils/menuAccessRules.ts` | Hapus penolakan paksa `management_data_portal` di baris `359, 423` dan pastikan `canAccessSidebarMenuId('management_data_portal', ...)` mengizinkan `super_admin` saja; pastikan `report_installer` konsisten sebagai alias `contractor_recap`. |
| `src/utils/routeAccessGuard.tsx` | Pastikan `report_installer` mengikuti aturan `contractor_recap` (`super_admin`, `dispatch`, `leader`) tanpa halaman baru (sesuai konfirmasi PO #1). |
| `src/components/users/ManagementInstallerView.tsx` | Terapkan mode **read-only (roster & absensi)** untuk `super_admin`: tampilkan banner informasi RO, sembunyikan `getRowActions` mutasi (`Edit`, `Toggle Status`, `Reset Password`) bagi `super_admin`. |
| `src/components/layout/Sidebar.tsx` | Perbarui `isMainMenuActive` & `isSubmenuActive` agar menyorot `contractor_recap` saat `activeTab === 'report_installer'`, `wo_assignment` saat `activeTab === 'leader_portal'`, `import` saat `import_excel`, `location_basecamp` saat `contractors`, dan `contact_centre` saat `live_chat`. |
| `src/components/layout/Header.tsx` | Pastikan `TAB_TITLES` memiliki judul bersih untuk `management_data_portal` (`Audit Kualitas Data & Backup`), `history_progress`, dan `report_installer`. |
| `tests/fase1NavigationRestructure.test.ts`, `tests/fase1FCompatibilityAndLanding.test.ts`, `tests/sidebarBaselineSnapshot.test.ts` *(hanya snapshot menu Fase 1→2 jika disetujui, TIDAK menyentuh test hex Fase 3C)* | Perbarui ekspektasi snapshot struktur menu baru; pertahankan seluruh test akses & keamanan. |

#### Tahap 4 — Commit 4 (Commit Terpisah — Pembersihan Navigasi Orphan)
| File | Perubahan yang Direncanakan |
|---|---|
| `src/context/NavigationContext.tsx` *(hapus)* | Hapus setelah bukti `grep` menunjukkan 0 import aktif di aplikasi. |
| `src/constants/defaultNavigationConfig.ts` *(hapus)* | Hapus setelah bukti `grep` menunjukkan 0 import aktif di aplikasi. |
| `src/services/navigationService.ts` *(hapus)* | Hapus setelah bukti `grep` menunjukkan 0 import aktif di aplikasi. |
| `src/components/settings/NavigationManagementView.tsx` *(hapus)* | Hapus setelah bukti `grep` menunjukkan 0 import aktif di aplikasi. |
| `tests/syncNavigationConfig.test.ts` & test lain yang mengimpor modul orphan | Hapus atau perbarui agar tidak gagal karena file orphan dihapus. |
| `server.ts`, `api/_server.mjs` *(opsional / hati-hati)* | Evaluasi apakah endpoint `/api/navigation-config` masih dibutuhkan untuk backward-compat klien lama; jika masih ada klien ter-cache, pertimbangkan menandai deprecated dulu daripada langsung menghapus handler DB. |

### 5.2 Analisis Risiko & Mitigasi
1. **Risiko Snapshot Test Lama Gagal (`fase1NavigationRestructure.test.ts`, `sidebarBaselineSnapshot.test.ts` subtest 1–2):** Mengubah `ROLE_NAVIGATION_LAYOUTS` dan `DEFAULT_SUBMENU_ITEMS` pasti mengubah struktur grup di snapshot lama.  
   *Mitigasi:* Update snapshot menu pada Commit 3 secara eksplisit setelah struktur menu baru disetujui, sambil mempertahankan subtest Fase 3C (166 hex) tidak berubah sesuai `KNOWN_ISSUES.md`.
2. **Risiko Regresi URL Hash saat Reload atau Redirect:** Jika `RestrictedAccessView` hanya memanggil `setActiveTab` tanpa `navigateTo`, hash URL lama (`#wo_assignment`) tetap menempel di browser saat role `dispatch` ter-redirect.  
   *Mitigasi:* Commit 1 mengganti semua `onRedirect={setActiveTab}` di blok guard `App.tsx` dengan `navigateTo`.
3. **Risiko `QuotaSettingsView` Kehilangan Sinkronisasi State WO/Teknisi:** Panel kuota di `LeaderPortal` sebelumnya berbagi memo `summaryMetrics` dan `technicianSummaries` lokal.  
   *Mitigasi:* Commit 2 memindahkan perhitungan kapasitas memakai `buildTechnicianCapacitySummaries` yang sudah ada di `src/services/leaderQuotaService.ts` + `useApp()` (`tickets`, `users`, `todayWIB`, `contractorsList`).
4. **Risiko Konflik Data `navigation_config` di Supabase (`app_settings`):** Menghapus API `navigation_config` di `server.ts` terlalu agresif dapat memengaruhi tab browser lama yang belum refresh.  
   *Mitigasi:* Commit 4 hanya menghapus modul frontend orphan yang terbukti 0 import via `grep`, dan membiarkan tabel/endpoint read-only deprecated jika diperlukan untuk masa transisi.
5. **Risiko `OpsCommandHero` Duplikasi Antrean Verifikasi:** `OpsCommandHero` (`DashboardOverview`) memiliki tab internal `'verification'` yang merender `DispatchVerificationDesk`.  
   *Mitigasi:* Biarkan tetap aman atau ubah menjadi tautan langsung ke `#verification_desk` sesuai persetujuan PO (lihat Bagian 7).

### 5.3 Rencana Rollback
Karena setiap tahap dan sub-perubahan terpisah menjadi commit atomik + file patch (`docs/nav/patches/tahap-N.patch`):
- **Rollback Commit 4 (Orphan cleanup):** `git revert <sha-commit-4>` — mengembalikan 4 file orphan tanpa memengaruhi struktur 7 grup maupun guard keamanan.
- **Rollback Commit 3 (Konsolidasi 7 grup):** `git revert <sha-commit-3>` — struktur sidebar kembali ke layout Fase 1, sementara refactor `QuotaSettingsView` (Commit 2) dan perbaikan keamanan guard `App.tsx` (Commit 1) tetap aktif & aman.
- **Rollback Commit 2 (`LeaderPortal` split):** `git revert <sha-commit-2>` — mengembalikan `quota_settings` ke `LeaderPortal` tanpa melemahkan guard keamanan Commit 1.
- **Rollback darurat tanpa `.git` lokal:** Terapkan reverse patch `git apply -R docs/nav/patches/tahap-N.patch` di repository PO.

---

## 6. Rencana Test (Navigasi, Role, Guard Hash URL, Regresi, Visual)

1. **Test Keamanan Guard & Akses Langsung via Hash URL (Wajib di Tahap 3 Commit 1):**
   - **Role `dispatch`:**
     - `#leader_portal`, `#wo_assignment`, `#reassign_wo` → `evaluateRouteAccess` mengembalikan `allowed: false`, merender `RestrictedAccessView`, dan `navigateTo` mengarahkan ke `#dashboard`.
     - `#management_data_portal`, `#import`, `#audit_logs`, `#login_logs`, `#data_sync`, `#installer_mgmt`, `#quota_settings` → diblokir (`allowed: false`).
   - **Role `leader`:**
     - `#report_data_wo`, `#history_progress`, `#management_data_portal`, `#import`, `#setup`, `#form_sameday`, `#audit_logs`, `#login_logs`, `#data_sync`, `#verification_desk`, `#tickets` → diblokir (`allowed: false`) dan diarahkan ke `#dashboard`.
   - **Role `super_admin`:**
     - `#form_sameday` → diblokir (`allowed: false`, eksklusif `dispatch`).
     - `#leader_portal` → diarahkan mulus ke `wo_assignment` (`allowed: true`).
     - `#management_data_portal` → `allowed: true`.
   - **Role `installer`:**
     - Semua route non-installer (`#dashboard`, `#wo_assignment`, `#report_data_wo`, `#progress_dashboard`, `#setup`, dll.) → diblokir dan diarahkan ke `#installer_dashboard`.
2. **Test Pemetaan Route & Alias Navigasi:**
   - Memverifikasi semua route legacy (`leader_portal`, `wo_management`, `import_excel`, `rekap_laporan`, `report_installer`, `data_deletion`, `database_sync`, `sheets_sync`, `offline_sync`, `contractors`, `live_chat`, `settings`, `installer_portal`) merender komponen target yang benar dan menyorot item sidebar/bottom-nav yang sesuai (`isMainMenuActive` / `isSubmenuActive`).
   - Memverifikasi `schedule` & `schedule_calendar` tetap terblokir dan diarahkan ke beranda aman role.
3. **Test Konsistensi RBAC & Read-Only UI (`dispatch` & `super_admin`):**
   - `ManagementInstallerView` sebagai `super_admin`: tab roster & absensi tampil, **0 tombol mutasi** (`Edit Data Installer`, `Nonaktifkan Akun`, `Reset Password`, `Daftarkan Installer`) muncul di DOM.
   - `SetupHubView` sebagai `dispatch`: `workflows`, `droplists`, `ui_builder` dalam mode *read-only*; `TemplateBuilder` tidak menampilkan tombol hapus (`Trash2`); `users`, `roles`, `nav_config`, `app_config` tidak muncul.
   - `QuotaSettingsView` sebagai `super_admin` (input edit aktif) vs `leader` (ringkasan kapasitas tampil tanpa kontrol ubah config global).
4. **Test Regresi Build, Lint & Suite Test Eksisting:**
   - `npm run lint` (TypeScript strict & lint bersih).
   - `npm run build` (`vite build` + server bundle bersih).
   - `npx tsx --test tests/*.test.ts` (khususnya `routeAccessGuard`, `woCounterRbacSync`, `kpiUnification`, `kpiDashboardAccuracy`, `t1_1KpiIntegrityAndDispatchScope`, `staffLeaveFrontend`, `fase1NavigationRestructure`, `fase1FCompatibilityAndLanding`).
   - Catatan `tests/sidebarBaselineSnapshot.test.ts`: Subtest 1 & 2 (atau snapshot konsolidasi terbaru) **PASS**; Subtest 3 (166 hex di `navIconPalette.ts`) tetap dicatat sebagai known baseline failure sesuai `docs/nav/KNOWN_ISSUES.md`.
5. **Test Visual & Responsif (Manual / Browser Verification):**
   - Desktop Sidebar (Expanded & Minimized Mini-Tooltip) dalam **Night Mode** dan Light Mode: pastikan 7 grup domain rapi, ikon & kontras teks terbaca, badge counter (`tickets`, `overdue_wo`, `verification_desk`, `contact_centre`, `wo_assignment`) sinkron.
   - Mobile Drawer & Bottom Nav (`AndroidBottomNav` untuk `super_admin`/`dispatch`, `LeaderBottomNav` untuk `leader`, `InstallerBottomNav` untuk `installer`): tidak ada overflow horizontal, tombol sentuh ≥ 40px, dan seluruh alias route sinkron.

---

## 7. Poin yang Membutuhkan Persetujuan PO Sebelum Memulai Tahap 3

Mohon konfirmasi PO untuk 5 poin detail implementasi berikut sebelum kode Tahap 3 ditulis:

1. **`[BUTUH PERSETUJUAN PO]` Akses Role pada Alias `report_installer` → `contractor_recap`:**  
   Saat ini `src/utils/routeAccessGuard.tsx:230` membatasi `report_installer` hanya untuk `super_admin`, sedangkan `contractor_recap` terbuka untuk `super_admin`, `dispatch`, dan `leader`. Karena PO memutuskan `report_installer` menjadi **alias ke `contractor_recap`** tanpa halaman baru, apakah `#report_installer` juga diizinkan mengikuti aturan akses `contractor_recap` (`super_admin`, `dispatch`, `leader`), atau tetap dibatasi khusus `super_admin`? *(Rekomendasi desain: ikuti `contractor_recap` agar perilaku alias 100% konsisten).*
2. **`[BUTUH PERSETUJUAN PO]` Route `#history_progress` untuk Role `leader`:**  
   Di `ROLE_NAVIGATION_LAYOUTS` & `DEFAULT_SUBMENU_ITEMS`, `history_progress` hanya ada di `super_admin` & `dispatch` (`leader` melihat riwayat tiket lewat modal `TicketDetailModal` tab `'history'`). Saat Commit 1 memasang `evaluateRouteAccess` pada `case 'history_progress'` memakai aturan `menuAccessRules` yang sudah ada, apakah dikonfirmasi bahwa route langsung `#history_progress` memang diblokir untuk `leader` (hanya `super_admin` & `dispatch`)? *(Rekomendasi desain: YA, sesuai `ROLE_NAVIGATION_LAYOUTS` yang sudah ada).*
3. **`[BUTUH PERSETUJUAN PO]` Posisi `wo_assignment` & `reassign_wo` untuk `super_admin` vs `leader`:**  
   Untuk `leader`, `wo_assignment` saat ini dipin di **Main Menu** (atas) dan `reassign_wo` di dalam grup `Tim & kuota` (Workforce). Untuk `super_admin`, keduanya direncanakan masuk ke grup **Work Order Management** (bersama `import`) agar Main Menu `super_admin` tidak melebihi 5 item (`Dashboard`, `Tiket WO`, `LiveChat`, `Overdue WO`, `Verifikasi`). Apakah pembagian posisi `wo_assignment` & `reassign_wo` ini disetujui?
4. **`[BUTUH PERSETUJUAN PO]` Deduplikasi Sub-Tab Internal `history_progress` di `ReportDataWOView` & Tab `verification` di `OpsCommandHero`:**  
   - `ReportDataWOView.tsx:62` saat ini menyisipkan tab internal `history_progress` yang merender ulang `<HistoryProgressReportView />` padahal `history_progress` menjadi menu tersendiri di grup **Reports & Analytics**.  
   - `OpsCommandHero.tsx` di `DashboardOverview` masih memiliki tab internal `verification` selain menu utama `verification_desk`.  
   Apakah kedua shortcut duplikat ini di Tahap 3 cukup diarahkan sebagai tautan navigasi ke menu kanoniknya (`navigateTo('history_progress')` & `navigateTo('verification_desk')`), atau tetap dipertahankan sebagai *embedded preview*? *(Rekomendasi desain: ubah menjadi tombol navigasi cepat ke menu kanonik atau pertahankan hingga Tahap 3 Commit 3 jika diperlukan operasional cepat).*
5. **`[BUTUH PERSETUJUAN PO]` Pembaruan Snapshot `tests/fase1NavigationRestructure.test.ts` & `tests/sidebarBaselineSnapshot.test.ts` (Subtest 1 & 2):**  
   Perubahan pengelompokan 7 grup (`Reports & Analytics`, `management_data_portal`, penghapusan `form_sameday` dari `super_admin`, dll.) akan mengubah output `resolveSidebarMenuWorkspace`. Apakah disetujui memperbarui `PHASE1_MENU_SNAPSHOT` / test ekspektasi di Commit 3 agar mencerminkan struktur konsolidasi baru (tetap mempertahankan Subtest 3 — 166 hex tidak disentuh)?

---

**Status Tahap 2:** Selesai (Dokumen Desain & `KNOWN_ISSUES.md` + `tahap-2.patch`). Menunggu persetujuan PO sebelum memulai **Tahap 3 — Commit 1 (Security Guard Fix)**.
