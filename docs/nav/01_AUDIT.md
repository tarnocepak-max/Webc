# TAHAP 1 — AUDIT NAVIGASI & ARSITEKTUR RUTE MORAJAWS 2.0

**Tanggal Audit:** 2026-12-13  
**Mode:** Read-Only Audit (tidak ada file kode aplikasi yang diubah)  
**Sumber Kebenaran:** Kode aktual pada workspace `/app/applet` (frontend React/Vite, shared engine, dan Express backend `server.ts` + adapter Supabase).  
**Catatan Lingkungan:** Workspace saat ini tidak memiliki direktori `.git`, sehingga verifikasi branch `feat/nav-consolidation` belum dapat dijalankan secara lokal sampai sinkronisasi git tersedia.

---

## A. INVENTARIS MENU, ROUTE, ROLE, KOMPONEN & SUMBER DATA

> **Sumber Konfigurasi Aktif:** `UIConfigContext.tsx` membaca `app_settings` (`navigation_doc`) dengan fallback `DEFAULT_NAVIGATION_DOC` (`src/constants/defaultConfig.ts:389-711`), disanitasi oleh `src/utils/navigationDocSanitizer.ts`, difilter RBAC oleh `src/utils/menuAccessRules.ts`, diproyeksikan per role oleh `src/constants/roleNavigationLayout.ts`, dan di-render oleh `src/components/layout/Sidebar.tsx`, `AndroidBottomNav.tsx`, `LeaderBottomNav.tsx`, `InstallerBottomNav.tsx`, serta di-dispatch oleh `src/App.tsx:1119-1756` bersama `src/utils/routeAccessGuard.tsx`.

### A.1 Menu Utama (Standalone Sidebar) & Rute Operasional Inti

| Menu | Route / ID | Role yang Melihat (Sidebar / Bottom Nav) | Komponen | Fungsi | Sumber Data (Endpoint / Tabel) | Potensi Duplikasi | Rekomendasi |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Dashboard Monitoring** / **Dashboard Leader** | `dashboard` | `super_admin`, `dispatch`, `leader` *(Sidebar + AndroidBottomNav)* | `DashboardOverview` (`OpsCommandHero` + `DashboardKpiSummaryCards` + `SlaAnalyticsAccordion` untuk Admin/Dispatch; `StitchLeaderCommandHub` untuk Leader) | Command center harian WIB, ringkasan KPI & SLA, quick action & antrean prioritas | `/api/bootstrap`, `/api/dashboard/kpi-summary`, `/api/sla/telemetry`, `/api/supabase/work-orders` (`work_orders`, `wo_progress_report_history`, `app_settings`) | **Nyata (sedang):** Untuk `leader`, merender `StitchLeaderCommandHub` yang sama persis dengan tab `dashboard` di `LeaderPortal`. Untuk Dispatch/Admin, `OpsCommandHero` menyematkan `DispatchVerificationDesk`. | Pertahankan `dashboard` sebagai landing utama; hilangkan duplikasi tab `dashboard` di `LeaderPortal` & pertimbangkan tautan langsung daripada mount ganda. |
| **Tiket WO** | `tickets` *(alias: `wo_management`)* | `super_admin`, `dispatch` *(Sidebar + AndroidBottomNav)* | `TicketsTable` (tab Monitoring Harian & `WoAssignedTabView`) | Monitoring Ticket MyRepublic yang di-approve hari ini (`dispatch` scoped ke user sendiri; `super_admin` global) & daftar seluruh WO ter-assign | `/api/work-orders/ticket-myrepublic`, `/api/work-orders/ticket-myrepublic/assigned`, `/api/work-orders/:id/reopen` (`work_orders`, `wo_progress_report_history`) | **Semu** dengan `verification_desk`: nama sama-sama terkait tiket/verifikasi, tetapi `tickets` = monitoring hasil approved hari ini + WO assigned, bukan antrean `BUTUH APPROVAL`. | Pertahankan terpisah di domain **WO Management**; jadikan `wo_management` alias kompatibilitas ke `tickets`. |
| **LiveChat** | `contact_centre` *(alias: `live_chat`, `installer_chat`)* | `super_admin`, `dispatch`, `leader` *(Sidebar + AndroidBottomNav)*; `installer` *(InstallerBottomNav -> `installer_chat`)* | `ContactCentreView` | Pusat komunikasi LiveChat terikat tiket WO (status pesan delivered/read, attachment, eskalasi kendala) | `/api/livechat/unread-summary`, `/api/tickets/:id/messages`, `/api/tickets/:id/messages/read`, `/api/tickets/:id/messages/delivered`, `/api/supabase/realtime/stream` (`ticket_messages`, `attachments`, `work_orders`) | **Nyata (ringan):** 3 route ID (`contact_centre`, `live_chat`, `installer_chat`) merender komponen sama. | Konsolidasikan menjadi 1 ID kanonik (`contact_centre`) dalam domain **Communication Center**; pertahankan alias lama. |
| **Overdue WO** | `overdue_wo` | `super_admin`, `dispatch`, `leader` *(Sidebar)* | `OverdueWorkOrdersView` | Monitoring WO melewati `appointment_date` (< `todayWIB` dan belum closed), bucket keterlambatan, reschedule & exception (Exception khusus `super_admin`) | `/api/work-orders/overdue`, `/api/work-orders/classifications`, `/api/work-orders/:id/reschedule-appointment` (`work_orders`, `v_work_orders_classified`) | Tidak ada | Pertahankan; masukkan ke domain **WO Management** (dengan filter cepat / tab di workspace WO atau tetap menu operasional utama). |
| **Verifikasi** | `verification_desk` | `super_admin`, `dispatch` *(tergantung `canAccessVerificationDesk`; Sidebar + AndroidBottomNav)* | `DispatchVerificationDesk` | Antrean QC teknisi (`BUTUH APPROVAL`), verifikasi laporan teknis, Approve (Closing WO Agent: Done/Pending/Reschedule/Cancel), minta revisi | `/api/work-orders/:id/verify-report`, `/api/work-orders/bulk-verify-report`, `/api/work-orders/:id/approve-report`, `/api/work-orders/bulk-approve-report`, `/api/work-orders/:id/request-revision` (`work_orders`, `wo_progress_report_history`, `wo_photo_evidence`) | **Nyata (sedang):** `DispatchVerificationDesk` dipasang di 2 tempat: route `verification_desk` DAN sub-tab `'verification'` di `OpsCommandHero` (`DashboardOverview`). | Pertahankan sebagai layar tunggal di **WO Management**; di Dashboard cukup ringkasan/preview yang deep-link ke `verification_desk`. |
| **Assign WO** | `wo_assignment` *(lihat `leader_portal`)* | `leader` *(Main Menu Sidebar + `LeaderBottomNav`)* | `LeaderPortal` (`activeLeaderTab="wo_assignment"`) | Penugasan awal WO Unassigned ke teknisi dalam scope kontraktor/area Leader + cek kuota & cuti teknisi | `/api/tickets/assign`, `/api/installers`, `/api/staff-leave/schedules` (`work_orders`, `assignment_history`, `users`, `staff_leave_requests`, `staff_work_schedules`, `wo_distribution_logs`) | **Nyata (berat):** Identik dengan `leader_portal` (`LeaderPortal`). | Jadikan `wo_assignment` kanonik untuk operasi Assign WO; hapus pemisahan semu dari `leader_portal`. |

### A.2 Submenu Workspace (Accordion Sidebar per Kategori)

| Menu | Route / ID | Role yang Melihat | Komponen | Fungsi | Sumber Data (Endpoint / Tabel) | Potensi Duplikasi | Rekomendasi |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Import WO** | `import` *(alias: `import_excel`)* | `super_admin` *(Sidebar + AndroidBottomNav)* | `TextToTableImporter` | Parsing & validasi import WO Excel/teks, preview staging, bulk import job & distribusi otomatis kontraktor/leader | `/api/imports/preview`, `/api/imports/jobs*`, `/api/imports/history`, `/api/supabase/work-orders/bulk-import` (`import_jobs`, `import_batches`, `import_staging_rows`, `import_row_errors`, `import_history`, `work_orders`) | Tidak ada (meski RBAC backend `requireImportPermission` mendukung `dispatch` dengan `import_data`, UI mengunci ke `super_admin`) | Pertahankan di **WO Management** (atau **Data Management** sesuai keputusan PO); selaraskan policy UI & API. |
| **Form Sameday** | `form_sameday` | `dispatch` *(Sidebar)* — *catatan: tercantum di layout `super_admin` (`roleNavigationLayout.ts:109`) tapi diblokir `menuAccessRules.ts:283` & `routeAccessGuard.tsx:302`* | `FormSamedayView` | Input cepat WO Sameday Express khusus Dispatch Ops | `/api/tickets/sameday` (`work_orders`, `contractors`, `coverage_areas`) | Tidak ada | Pertahankan eksklusif `dispatch` di **WO Management**; hapus dari `ROLE_NAVIGATION_LAYOUTS.super_admin.groups` agar konsisten. |
| **Report WO** | `report_data_wo` | `super_admin`, `dispatch` *(Sidebar + AndroidBottomNav Dispatch)* | `ReportDataWOView` | Laporan tabular rinci seluruh WO, filter kolom lanjutan, ekspor XLSX/CSV/TSV, plus sub-tab `history_progress` | `AppContext` (`tickets` dari `/api/bootstrap`, `/api/work-orders/progressive`, `/api/supabase/work-orders`) + tab internal `/api/work-orders/progress-history` (`work_orders`, `wo_progress_report_history`) | **Nyata (parsial):** Tab internalnya menyematkan `HistoryProgressReportView` yang juga punya route terpisah `history_progress`. | Pertahankan di **Reports & Analytics**; hindari duplikasi tab `history_progress` bila `history_progress` sudah ada di menu Reports. |
| **Dashboard Leader** | `leader_portal` | `super_admin` *(Sidebar)*; *(untuk `leader`, `roleNavigationLayout.ts:445` meleburkannya ke `wo_assignment`)* | `LeaderPortal` (`activeLeaderTab={leaderSubTab}`) | Hub multi-tab Leader: `dashboard`, `progress_dashboard`, `wo_assignment`, `reassign_wo`, `quota_settings`, `installer_mgmt`, `contractor_recap` | `/api/tickets/assign`, `/api/installers`, `/api/bootstrap` (`work_orders`, `assignment_history`, `users`, `contractors`) | **Nyata (berat):** Merender `LeaderPortal` sama dengan `wo_assignment`, `reassign_wo`, `quota_settings`, serta meng-embed `StitchLeaderCommandHub`, `LeaderProgressDashboardView`, `ManagementInstallerView`, `ContractorAreaRecapView`. | Deprekasi sebagai menu terpisah (atau arahkan `super_admin` ke `wo_assignment` / tab konsolidasi), kurangi nested portal. |
| **Reassign WO** | `reassign_wo` | `leader` *(Sidebar Tim & Kuota + LeaderBottomNav)*; `super_admin` via `App.tsx` meski tidak di Sidebar `super_admin` | `LeaderPortal` (`activeLeaderTab="reassign_wo"`) | Alih tugas WO yang sudah punya teknisi ke teknisi lain dengan alasan & riwayat | `/api/tickets/assign` (`requireUnassigned=false`) / `assignmentClientHelpers` (`work_orders`, `assignment_history`) | **Nyata:** Menggunakan komponen induk `LeaderPortal` yang sama dengan `wo_assignment`. | Pertahankan sebagai tab/rute langsung ke mode Reassign di **WO Management** (jangan dobel navigasi dengan `LeaderPortal`). |
| **Dashboard Progress WO** | `progress_dashboard` | `super_admin`, `dispatch`, `leader` *(Sidebar + LeaderBottomNav)* | `LeaderProgressDashboardView` | Pantauan progres pengerjaan lapangan per teknisi/slot/status secara real-time | `AppContext` (`scopedTickets`, `/api/bootstrap`, `/api/supabase/work-orders`, `/api/supabase/realtime/stream`) | **Nyata (parsial):** Juga di-embed sebagai tab di dalam `LeaderPortal` (`LeaderPortal.tsx:3341`). | Pertahankan sebagai view progres di **WO Management** atau **Reports & Analytics**; hapus duplikasi tab internal jika sudah ada di menu. |
| **Rekap Total WO per Kontraktor** | `contractor_recap` *(alias: `rekap_laporan`, `report_installer`)* | `super_admin`, `dispatch`, `leader` *(Sidebar + LeaderBottomNav)* | `ContractorAreaRecapView` | Matriks rekap agregat WO per Kontraktor, Area, Leader & Installer (Complete, Uncomplete, Cancel, Pending) | `AppContext` (`scopedTickets` / `work_orders`, `contractors`, `coverage_areas`) | **Nyata:** 3 route (`contractor_recap`, `rekap_laporan`, `report_installer`) merender `ContractorAreaRecapView`, plus di-embed di `LeaderPortal`. | Gabungkan di **Reports & Analytics** (1 route kanonik `contractor_recap` + alias). |
| **Report Installer** | `report_installer` | `super_admin` *(defaultConfig:621, namun **disembunyikan** di `menuAccessRules.ts:264`? — tidak: `canAccessSidebarMenuId` return `normRole === 'super_admin'`, jadi terlihat oleh `super_admin` saja)* | `ContractorAreaRecapView` (`App.tsx:1447`) | **Sama persis dengan `contractor_recap`** — tidak memiliki komponen khusus report installer! | Sama dengan `contractor_recap` | **Nyata (100% duplikat):** Route ID berbeda tetapi `App.tsx:1445-1463` merender `<ContractorAreaRecapView />` tanpa props berbeda. | Hapus dari Sidebar dan redirect alias ke `contractor_recap` (atau pisahkan jika memang butuh komponen baru). |
| **Kontraktor & Basecamp** | `location_basecamp` *(alias: `contractors`)* | `super_admin`, `dispatch`, `leader` *(Sidebar)* | `LocationBasecampView` | Direktori mitra kontraktor, area cakupan, kontak leader/PIC, serta manajemen basecamp (CRUD Kontraktor/Area khusus `super_admin`) | `/api/contractors`, `/api/coverage-areas`, `/api/supabase/contractors`, `/api/supabase/coverage-areas` (`contractors`, `coverage_areas`, `users`) | **Semu** dengan `monitoring_maps`: ini master direktori & PIC, bukan tracking GPS. **Nyata** antara `location_basecamp` & `contractors`. | Pertahankan 1 route (`location_basecamp`) di **Workforce** / **Data Management**. |
| **Monitoring Maps** | `monitoring_maps` | `super_admin`, `dispatch`, `leader` *(Sidebar + LeaderBottomNav)* | `MonitoringMapsView` | Peta GIS Leaflet live tracking posisi GPS teknisi, lokasi rumah/FAT, status sesi & navigasi ke Assign/Reassign | `/api/installer-tracking/live`, `/api/installer-tracking/history/:installerId`, SSE realtime (`installer_current_locations`, `installer_location_history`, `installer_sessions`, `work_orders`) | Tidak ada | Pertahankan di **Workforce** (pantauan lapangan real-time). |
| **Monitoring SLA Kontraktor & Vendor** | `sla_monitoring` | `super_admin`, `dispatch`, `leader` *(Sidebar)* | `SlaTelemetryDashboardView` | Telemetri kepatuhan SLA per vendor/area, FTR, threshold config, dan aksi eskalasi/teguran vendor | `/api/sla/telemetry`, `/api/sla/config`, `/api/sla/actions` (`work_orders`, `contractors`, `coverage_areas`, `users`, `ticket_messages`, `app_settings`) | **Ringan:** `DashboardOverview` punya `SlaAnalyticsAccordion` (ringkas), ini versi dashboard penuh + konfigurasi PKS/eskalasi. | Pertahankan di **Reports & Analytics**; jaga accordion Dashboard tetap sebagai ringkasan yang deep-link ke sini. |
| **Pengaturan Kuota** | `quota_settings` | `super_admin`, `leader` *(Sidebar)* | `LeaderPortal` (`activeLeaderTab="quota_settings"`) | Pengaturan kuota/kapasitas harian WO per teknisi/area | `AppContext` / API kuota LeaderPortal (`users`, `app_settings`, `contractors`) | **Nyata:** Membuka seluruh `LeaderPortal` hanya untuk tab `quota_settings`. | Ekstrak atau render langsung sub-komponen kuota di **Workforce**, tanpa membuka shell `LeaderPortal` penuh. |
| **Management Installer** | `installer_mgmt` | `super_admin`, `leader` *(Sidebar)* | `ManagementInstallerView` | Daftar teknisi lapangan per kontraktor/area, registrasi teknisi baru (khusus `leader` di backend!), status & absensi harian teknisi | `/api/installers`, `/api/installers/attendance`, `/api/installers/:id/attendance-history` (`users`, `staff_attendance`, `contractors`) | **Nyata (parsial):** Juga di-embed sebagai tab di `LeaderPortal`. **Semu** dengan `users` (`UserManagementView`): khusus teknisi & absensi teknisi. | Pertahankan di **Workforce**; selaraskan hak create/edit antara `super_admin` dan `leader` sesuai backend. |
| **Cuti & Jadwal Staf** | `staff_leave_schedule` | `super_admin`, `dispatch`, `leader` *(Sidebar)* | `StaffLeaveScheduleView` | Roster kerja staf/teknisi, pengajuan/approval cuti/izin, kuota cuti, hari libur nasional, auto-schedule & rule jadwal | `/api/staff-leave/*`, `/api/leave/roster*` (`staff_leave_requests`, `staff_leave_quotas`, `staff_leave_role_policies`, `staff_leave_schedule_rules`, `staff_national_holidays`, `staff_work_schedules`) | Tidak ada (berbeda fungsi dari `staff_attendance` dan `installer_mgmt`) | Pertahankan di **Workforce**. |
| **History Progress Report** *(tidak ada di `DEFAULT_SUBMENU_ITEMS`!)* | `history_progress` | `super_admin`, `dispatch`, `leader` *(hanya via tombol di `DashboardKpiSummaryCards` / `ReportDataWOView` / URL hash)* | `HistoryProgressReportView` | Feed audit append-only histori laporan progres teknisi & keputusan verifikasi/approval Dispatch | `/api/work-orders/progress-history` (`wo_progress_report_history`, `work_orders`) | **Nyata:** Ada di 3 tempat (standalone route `history_progress`, tab di `ReportDataWOView`, dan mode ringkas di `TicketDetailModal`). | Daftarkan resmi ke sidebar **Reports & Analytics** dan hapus tab kembarannya di `ReportDataWOView` (atau sebaliknya). |
| **Database Application** | `database_management` *(alias: `data_deletion`)* | `super_admin`, atau `dispatch` dengan `delete_wo_data` *(Sidebar)* | `DatabaseManagementView` (`DataDeletionManagementView`, `Overview`, `Import History`) | Soft-delete terpusat, permanent delete batch, restore record terhapus, & monitoring riwayat import | `/api/deletion/*`, `/api/supabase/work-orders/deleted`, `/api/supabase/work-orders/:id/restore`, `/api/imports/history`, `/api/admin/backup/download` (`work_orders`, `deletion_logs`, `import_history`, `audit_logs`) | **Nyata (parsial):** `SetupHubView` (untuk Admin) atau `DatabaseManagementView` terintegrasi; `data_deletion` hanyalah initialSubmenu dari komponen sama. | Gabungkan di **Data Management** sebagai 1 entri `database_management` dengan alias `data_deletion`. |
| **Sinkronisasi data** | `data_sync` *(alias: `database_sync`, `sheets_sync`, `offline_sync`)* | `super_admin` *(Sidebar)* | `DataSyncHubView` (tab: `database_sync`, `sheets_sync`, `offline_sync`) | Monitoring status/riwayat sinkronisasi Supabase, integrasi Google Sheets, & antrean Offline Sync Engine | `/api/sync/status`, `/api/sync/history`, `/api/sync/check-connection`, `/api/sync/run`, `/api/integrations/google-sheets/*`, `OfflineSyncContext` (`app_settings`, `work_orders`, IndexedDB/local queue) | **Nyata:** 4 route ID merender hub yang sama; sudah dikonsolidasi dari 3 menu lama. | Pertahankan sebagai 1 menu di **Data Management**; pertahankan alias lama (`offline_sync` dipakai `OfflineBanner` & `Header`). |
| **Pusat pengaturan** | `setup` *(alias/tab routes: `settings`, `users`, `management_role`, `nav_config`, `ui_builder`, `templates`, `workflows`, `sound_settings`, `email_notifications`, `system_health`, `droplist_management`, `setting_droplist*`)* | `super_admin`, `dispatch` *(Sidebar)* — *(tab di dalam difilter sesuai role & RBAC)* | `SetupHubView` | Hub 11 tab: `app_config` (`SystemSettings`), `nav_config` (`NavigationConfigView`), `ui_builder` (`UIConfigurationBuilder`), `workflows` (`WorkflowManager`), `whatsapp` (`TemplateBuilder`), `sound` (`SoundSettingsView`), `email_notifications` (`EmailNotificationCenterView`), `health_logs` (`SystemHealthView`), `droplists` (`DroplistManagementView`), `users` (`UserManagementView`), `roles` (`ManagementRoleView`) | `/api/global-config/*`, `/api/config/global`, `/api/roles/permissions`, `/api/users`, `/api/admin/users/*`, `/api/supabase/wa-templates`, `/api/email-notifications/*`, `/api/health`, `/api/storage/*` (`app_settings`, `global_config_versions`, `roles`, `users`, `wa_templates`, `email_notification_*`, `system_error_logs`) | **Nyata:** Banyak route/deep-link lama (`users`, `templates`, `sound_settings`, `system_health`, dll.) masih berdiri sebagai route top-level di `App.tsx` padahal semuanya masuk ke `SetupHubView`. | Pertahankan `SetupHubView` di **System Admin**; pastikan seluruh deep-link memanggil `navigateTo` dan RBAC tab sinkron dengan endpoint backend. |
| **Audit Log & History** | `audit_logs` | `super_admin` *(Sidebar)* | `AuditLogViewer` | Audit trail seluruh perubahan data/WO/sistem + riwayat versi global config & rollback | `/api/audit-logs`, `/api/supabase/audit-logs`, `/api/global-config/:key/versions`, `/api/global-config/:key/rollback` (`audit_logs`, `global_config_versions`) | **Semu** dengan `login_logs` (berbagi sumber `auditLogs`, tetapi punya fitur config versioning & rollback). | Pertahankan di **System Admin**; pertimbangkan jadikan `login_logs` sebagai tab/filter di `AuditLogViewer` atau tetap terpisah sesuai kebutuhan audit. |
| **Login Log** | `login_logs` | `super_admin` *(Sidebar)* | `LoginLogView` | Monitoring aktivitas autentikasi (login sukses/gagal, logout, revoke sesi) & deteksi anomali | `AppContext.auditLogs` + `/api/audit-logs` + `/api/sessions*` (`audit_logs`, `login_attempts`, `auth_sessions`, `user_sessions`) | **Parsial:** Memfilter sumber data `auditLogs` yang sama dengan `AuditLogViewer`, UI & KPI khususnya berfokus pada keamanan sesi/login. | Pertahankan di **System Admin** (bisa di bawah kategori Audit & Keamanan bersama `audit_logs`). |
| **Absensi & Monitoring Staf** | `staff_attendance` | `super_admin` *(Sidebar)* | `StaffAttendanceMonitoringView` | Monitoring absensi harian ber-selfie & GPS seluruh role staf (Dispatch, Leader, Installer, Admin), riwayat & ekspor | `/api/admin/staff-attendance` (`staff_attendance`, `users`, `staff_presence`, `staff_leave_requests`) | **Semu** dengan `installer_mgmt` tab absensi: `staff_attendance` lintas seluruh role staf & ber-selfie foto/lokasi check-in harian. | Pindahkan/kelompokkan ke **Workforce** (lebih logis daripada `system_admin`, khusus `super_admin`). |

### A.3 Rute Khusus Installer, Profil, Portal Tersembunyi & Dead Code

| Menu | Route / ID | Role yang Melihat | Komponen | Fungsi | Sumber Data (Endpoint / Tabel) | Potensi Duplikasi | Rekomendasi |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Dashboard Teknisi** | `installer_dashboard` | `installer` *(InstallerBottomNav & Header)* | `InstallerDashboardView` | Beranda khusus teknisi: ringkasan tugas hari ini (`todayWIB`), progres, shortcut tugas/WA/chat | `AppContext` (`scopedTickets`, `/api/bootstrap`, `/api/work-orders/classifications`) | Tidak ada | Pertahankan sebagai landing utama Installer (terisolasi tanpa sidebar). |
| **Tugas Saya** | `installer_tasks` *(alias: `installer_portal`)* | `installer` *(InstallerBottomNav)*; `super_admin` via URL hash (`routeAccessGuard:278`) | `InstallerPortal` | Daftar & eksekusi WO teknisi hari ini (Check-in GPS + Foto Rumah, upload 8 slot foto bukti, speedtest, report progress/kendala, tanda tangan) | `/api/tickets/:id/check-in`, `/api/tickets/:id/progress-report`, `/api/tickets/:id/report`, `/api/tickets/:id/kendala-report`, `/api/storage/adapter/upload` (`work_orders`, `wo_photo_evidence`, `wo_kendala_reports`, `wo_progress_report_history`, `attachments`) | **Nyata:** `installer_portal` dan `installer_tasks` merender komponen sama. | Pertahankan `installer_tasks` (dengan alias `installer_portal`) untuk Installer. |
| **WhatsApp (Teknisi)** | `installer_whatsapp` *(alias: `whatsapp`)* | `installer` *(InstallerBottomNav)* | `InstallerWhatsAppCenter` | Pusat pengiriman pesan konfirmasi janji pelanggan via template WhatsApp | `AppContext` (`scopedTickets`, `waTemplates`) + `WhatsAppSendModal` (`/api/supabase/wa-templates`, `work_orders`) | **Nyata:** `installer_whatsapp` dan `whatsapp` merender komponen sama. | Pertahankan 1 ID (`installer_whatsapp` + alias `whatsapp`). |
| **Live Chat (Teknisi)** | `installer_chat` *(alias: `live_chat`, `contact_centre`)* | `installer` *(InstallerBottomNav)* | `ContactCentreView` | Live chat teknisi dengan tim Dispatch/Leader untuk WO aktif hari ini | Sama dengan `contact_centre` | **Nyata:** 3 ID merender `ContactCentreView`. | Pertahankan `installer_chat` alias ke `contact_centre`. |
| **Profil Saya** | `my_profile` | Semua role *(Header dropdown & SidebarUserProfile footer)* | `MyProfileView` (`akun`, `cuti_izin`, `keamanan`) | Kelola profil akun, pengajuan & saldo cuti pribadi, ganti sandi & sesi | `/api/staff-leave/my-summary`, `/api/staff-leave/cuti-preview`, `/api/staff-leave/requests`, `/api/sessions/revoke` (`users`, `staff_leave_requests`, `staff_leave_quotas`, `auth_sessions`) | Tidak ada | Pertahankan di User Menu (tidak perlu di sidebar utama). |
| **Portal Pengelolaan Data (Kualitas Data)** | `management_data_portal` | **Tersembunyi di Sidebar** (`menuAccessRules.ts:359,423`); hanya bisa dibuka via URL hash oleh `super_admin` (`routeAccessGuard:230`) | `ManagementDataPortal` | Audit kualitas data WO (CID bukan 7 digit, WO duplikat, tanggal kosong, audit field kanonik), backup JSON, & shortcut ke `data_deletion` | `AppContext` (`tickets`), `/api/admin/backup/download`, event `morajaws:navigate-data-deletion` (`work_orders`, `deletion_logs`) | **Semu** dengan `database_management`: fokus pada validasi kualitas data & backup, bukan delete/restore. | Aktifkan kembali di **Data Management** (atau gabungkan sebagai tab "Audit Kualitas Data" di `DatabaseManagementView`). |
| **Manajemen Navigasi (Orphan / Dead Code)** | *(tidak ada route di `App.tsx`)* | Tidak ada (tidak ter-mount di app) | `NavigationManagementView` + `NavigationContext` + `defaultNavigationConfig.ts` + `navigationService.ts` | Editor navigasi versi lama yang menulis key `navigation_config` | `/api/global-config/navigation_config`, `/api/supabase/settings/navigation_config` (`app_settings`) | **Nyata (Dead/Conflicting System):** Bersaing langsung secara konsep dengan `NavigationConfigView` (`SetupHubView` tab `nav_config` di `UIConfigContext` yang memakai key `navigation_doc`). | Hapus/arsipkan sistem navigasi orphan (`NavigationContext`, `defaultNavigationConfig.ts`, `navigationService.ts`, `NavigationManagementView.tsx`) pada tahap pembersihan setelah verifikasi backend. |

---

## B. PETA ROUTE LAMA → ALIAS, DEEP LINK & BADGE/COUNTER

### B.1 Peta Route Lama → Target / Alias Saat Ini

| Route Lama / Alias | Target Kanonik Saat Ini | Mekanisme Penanganan di Kode | Catatan Kompatibilitas |
| :--- | :--- | :--- | :--- |
| `wo_management` | `tickets` | `navigationDocSanitizer.ts:93` (`LEGACY_ID_TO_CANONICAL_ID`), `App.tsx:1270-1271`, `routeAccessGuard.tsx:242`, `Sidebar.tsx:42` | Aman untuk deep-link & `navigation_doc` lama. |
| `import_excel` | `import` | `navigationDocSanitizer.ts:94`, `App.tsx:1622-1623`, `routeAccessGuard.tsx:218`, `menuAccessRules.ts:266-267` | Aman. |
| `rekap_laporan` | `contractor_recap` | `navigationDocSanitizer.ts:95`, `App.tsx:1445-1446`, `routeAccessGuard.tsx:254`, `Sidebar.tsx:54`, `App.tsx:781` | Aman. |
| `report_installer` | `contractor_recap` | `App.tsx:1445-1447` merender `<ContractorAreaRecapView />`; `routeAccessGuard.tsx:230` membatasi khusus `super_admin` | Anomali: `report_installer` dibatasi `super_admin`, sedangkan `contractor_recap` bisa diakses `dispatch` & `leader`, padahal komponennya identik. |
| `data_deletion` | `database_management` (`initialSubmenu="data_deletion"`) | `navigationDocSanitizer.ts:96`, `App.tsx:1590-1615`, `routeAccessGuard.tsx:203`, `Sidebar.tsx:48`, event `morajaws:navigate-data-deletion` (`App.tsx:903-907`) | Aman; membawa payload `DeletionNavContext` (kategori/search). |
| `database_sync`, `offline_sync`, `sheets_sync` | `data_sync` (`DataSyncHubView` tab masing-masing) | `navigationDocSanitizer.ts:274,479,808,833`, `App.tsx:1576-1589`, `routeAccessGuard.tsx:39-44`, `Sidebar.tsx:49-53` | `offline_sync` dipanggil aktif oleh `OfflineBanner`, `Header`, & `useNotificationCenter`. |
| `contractors` | `location_basecamp` | `App.tsx:1465-1466`, `routeAccessGuard.tsx:266` | Aman (tidak ada di sidebar highlight `Sidebar.tsx:46`). |
| `live_chat` | `contact_centre` (non-installer) / `installer_chat` (installer) | `App.tsx:1188-1190, 1537-1538` | `Sidebar.tsx:40` belum menyertakan `live_chat` sebagai active alias untuk `contact_centre`. |
| `installer_portal` | `installer_tasks` (atau `installer_dashboard` untuk legacy label) | `App.tsx:1167-1168, 1509-1510`, `routeAccessGuard.tsx:278`, `InstallerBottomNav.tsx:32`, `Sidebar.tsx:44` | Konsisten. |
| `whatsapp` (installer) | `installer_whatsapp` | `App.tsx:1180-1181`, `InstallerBottomNav.tsx:35` | Khusus mode installer. |
| `leader_portal` | `wo_assignment` (untuk `leader` di Sidebar); tetap `leader_portal` untuk `super_admin` | `roleNavigationLayout.ts:445-453`, `App.tsx:1376-1385`, `Sidebar.tsx:43` | **Bug guard:** `App.tsx:1376` belum memblokir `dispatch`. |
| `settings`, `users`, `management_role`, `ui_builder`, `templates`, `system_health`, `workflows`, `nav_config`, `sound_settings`, `email_notifications`, `droplist_management`, `setting_droplist`, `setting_droplist_status`, `setting_droplist_reason`, `setting_droplist_rootcause` | `setup` (`SetupHubView` dengan `initialTab` sesuai mapping) | `SETUP_HUB_ONLY_MENU_IDS` (`menuAccessRules.ts:90-102`), `SETUP_ROUTE_RULES` (`routeAccessGuard.tsx:52-142`), `App.tsx:1363,1643,1725-1745` | `setting_droplist_reason` & `setting_droplist_rootcause` sudah dihapus dari sidebar (`navigationDocSanitizer.ts:33-34`) tetapi masih di-route ke `droplists` di `App.tsx:1734-1735`. `Sidebar.tsx:55` hanya highlight `setup` untuk `settings` & `templates`, belum untuk tab hub lainnya. |
| `schedule`, `schedule_calendar` | Dihapus → redirect ke home tab per role (`dashboard` / `installer_dashboard`) | `navigationDocSanitizer.ts:28-29,276-285`, `loginLanding.ts:134-135`, `App.tsx:695-697,744-746`, `routeAccessGuard.tsx:322-330` | Aman. |

### B.2 Deep Link Antar-Komponen & URL Hash

1. **URL Hash & Session Storage Persistence (`src/App.tsx:512-548, 693-775`, `src/utils/loginLanding.ts`)**:
   - Format deep-link URL menggunakan `window.location.hash` (`#verification_desk`, `#overdue_wo`, `#wo_assignment`, `#data_deletion`, dll.) dan disimpan per user ke `localStorage` key `morajaws_active_tab_${userId || role}`.
   - Saat login baru (`StaffLoginPortal` -> `clearLoginNavigationState`), hash & `morajaws_active_tab_*` dibersihkan agar user masuk ke 1A home (`dashboard` atau `installer_dashboard`). Saat refresh, `hash > localStorage > landingTab`.
2. **Deep Link Internal Lintas Halaman / Komponen**:
   - `DashboardOverview.tsx:72-78` (KPI card drill-down): `leader` → `wo_assignment`, `installer` → `installer_tasks`, lainnya → `tickets` (mengatur `activeKpiDrilldown` context).
   - `DashboardOverview.tsx:112, 129`: klik History Report → `history_progress`.
   - `OpsCommandHero.tsx:225-332, 741, 777`: tombol cepat ke `tickets`, `overdue_wo`, `form_sameday`, `import`, `monitoring_maps`, `system_health`.
   - `StitchDispatchWorkspace.tsx:292-830`: tombol cepat ke `overdue_wo`, `verification_desk`, `form_sameday`, `contact_centre`, `tickets`, `monitoring_maps`.
   - `StitchLeaderCommandHub.tsx:927-2558`: navigasi internal ke `wo_assignment`, `reassign_wo`, `installer_mgmt`, `monitoring_maps`.
   - `MonitoringMapsView.tsx:1659`: tombol dari info marker tiket → `reassign_wo` (jika sudah ada `installerName`) atau `wo_assignment`.
   - `SlaTelemetryDashboardView.tsx:374,385,401`: aksi SLA → `tickets` dan `contact_centre`.
   - `ManagementDataPortal.tsx:575,813`: `navigateToDataDeletion(...)` memicu `CustomEvent('morajaws:navigate-data-deletion')` → `App.tsx:903-907` → `data_deletion` dengan konteks search/kategori.
   - `StaffLeaveScheduleView` (`App.tsx:1699-1703`): membuka `my_profile` sekaligus menyetel `myProfileSubTab = 'cuti_izin'`.
   - `Header.tsx:270-840`: link ke `installer_dashboard`, `dashboard`, `my_profile`, `form_sameday` (tombol Sameday cepat), `users` (dropdown profil Superadmin), `offline_sync` (klik status sinkronisasi), `tickets` (dari quick search fallback).
   - `NotificationBell.tsx:119`: ikon pengaturan suara → `sound_settings`.
   - `useNotificationCenter.ts:933-972`: klik notifikasi → `offline_sync`, membuka `TicketDetailModal`, atau `target.tab` + `CustomEvent('morajaws:set-my-profile-subtab')`.
   - `OfflineBanner` (`App.tsx:1905`): klik Sync Center (khusus `super_admin`) → `offline_sync`.
   - `TicketDetailModal.tsx` (`App.tsx:1947-1948`): setelah Approve & Close oleh `dispatch` → otomatis kembali ke `dashboard`.
   - `TextToTableImporter.tsx` (`App.tsx:1639`): `onImportSuccess` → pindah ke `tickets` (catatan: memakai `setActiveTab('tickets')`, bukan `navigateTo`).
   - `CustomEvent('morajaws:open-live-chat')` (`App.tsx:896-902`): membuka `installer_chat` / `contact_centre` dan langsung memilih `liveChatInitialTicketId`.

### B.3 Badge & Counter yang Bergantung pada Menu

| Menu Target | Lokasi Render Badge | Rumus / Sumber Hitungan | Ketergantungan & Risiko |
| :--- | :--- | :--- | :--- |
| `verification_desk` | `Sidebar.tsx:459-465`, `AndroidBottomNav.tsx:85,156-162` | Jumlah `(canCrossDateSearch ? tickets : scopedTickets)` yang `!isArchived && !isDeleted && approvalStatus === 'BUTUH APPROVAL'` | Bergantung langsung pada menu ID `verification_desk`; jika ID diubah/digabung ke hub tanpa pemetaan badge, counter QC hilang dari sidebar & bottom nav. |
| `contact_centre` / `installer_chat` | `Sidebar.tsx:466-472`, `AndroidBottomNav.tsx:115`, `InstallerBottomNav.tsx:84` | `totalLiveChatUnreadCount` dari `AppContext` (`/api/livechat/unread-summary` + SSE `ticket_messages`) | Sama: bergantung pada ID `contact_centre` / `installer_chat`. |
| `wo_assignment` / `leader_portal` | `Sidebar.tsx:473-482`, `LeaderBottomNav.tsx:49`, `App.tsx:797-800` | `countLeaderUnsignWorkOrders(tickets, currentUser, todayWIB)` + `formatLeaderUnsignBadge` (strictly today WIB, scope contractor+area Leader) | Jika `leader_portal` dihapus, `wo_assignment` tetap memicu badge ini; tetapi jika digabung ke parent lain, mapper badge wajib dipertahankan. |
| `overdue_wo` | `Sidebar.tsx:483-489` | `overdueSummary.totalOverdue` dari `AppContext` (`/api/work-orders/classifications` / `overdues` engine) | Jika `overdue_wo` dipindah menjadi tab dalam menu WO Management, badge perlu ditarik ke tab/parent agar tidak hilang. |
| `tickets` | `Sidebar.tsx:490-497`, `AndroidBottomNav.tsx:73-75` | `ticketMyRepublicCount` dari `AppContext` (`/api/work-orders/ticket-myrepublic/assigned` aggregate count, mode `exact: true`) | Badge bersifat **exact count** (bukan `99+`); bergantung pada ID `tickets`. |
| `installer_tasks` | `InstallerBottomNav.tsx:68`, `App.tsx:816-835` | `installerPendingCount`: WO hari ini WIB milik teknisi dengan `classifyInstallerStatus(t) === 'pending'` | Terikat langsung pada bottom nav teknisi. |
| `installer_whatsapp` | `InstallerBottomNav.tsx:76-77`, `App.tsx:844-861` | `waPendingCount > 0` (dot indicator): WO hari ini milik teknisi dengan `statusWhatsApp !== 'confirmed' && statusWhatsApp !== 'cancelled'` | Terikat langsung pada bottom nav teknisi. |

---

## C. DUPLIKASI NYATA VS DUPLIKASI SEMU

### C.1 Duplikasi NYATA (Bukti Komponen / Endpoint / Filter Identik)

1. **`leader_portal` vs `wo_assignment` vs `reassign_wo` vs `quota_settings` + Tab Internal `LeaderPortal`**
   - **Bukti:** `App.tsx:1376-1405, 1436-1444` keempat rute tersebut seluruhnya me-mount komponen yang sama: `<LeaderPortal />`. Bahkan `roleNavigationLayout.ts:446` mencatat: *"wo_assignment and leader_portal open identical Assign WO screen for leader"*.
   - **Lebih parah (Nested Duplication):** `LeaderPortal.tsx:3239-3245, 3332-3879` juga menyediakan tab internal untuk:
     - `dashboard` → `<StitchLeaderCommandHub />` (identik dengan `#dashboard` untuk `leader` di `DashboardOverview.tsx:81-90`)
     - `progress_dashboard` → `<LeaderProgressDashboardView />` (identik dengan rute `#progress_dashboard` di `App.tsx:1408`)
     - `installer_mgmt` → `<ManagementInstallerView />` (identik dengan rute `#installer_mgmt` di `App.tsx:1424`)
     - `contractor_recap` → `<ContractorAreaRecapView />` (identik dengan rute `#contractor_recap` di `App.tsx:1463`)
2. **`contractor_recap` vs `rekap_laporan` vs `report_installer`**
   - **Bukti:** `App.tsx:1445-1464` me-mount `<ContractorAreaRecapView />` untuk ketiga rute tanpa perbedaan prop atau filter sedikit pun. `report_installer` tidak memiliki komponen khusus teknisi—100% duplikat dari `contractor_recap`.
3. **`HistoryProgressReportView` Hadir di 3 Tempat**
   - **Bukti:**
     1. Rute standalone `history_progress` (`App.tsx:1336-1344`),
     2. Sub-tab `'history_progress'` di dalam `ReportDataWOView` (`ReportDataWOView.tsx:565`),
     3. Tab history di dalam `TicketDetailModal` (`TicketDetailModal.tsx:1913`).
   - Rute `history_progress` menggunakan endpoint yang sama `/api/work-orders/progress-history`.
4. **`DispatchVerificationDesk` Hadir di 2 Tempat**
   - **Bukti:** Rute standalone `verification_desk` (`App.tsx:1239-1245`) dan tab `'verification'` di dalam `OpsCommandHero` (`OpsCommandHero.tsx:517`) pada `#dashboard`. Sumber data & action endpoint sama persis (`/api/work-orders/:id/verify-report`, `/approve-report`, `/request-revision`).
5. **Dual Navigation Config Engine (Aktif vs Orphan)**
   - **Bukti:**
     - **Aktif:** `UIConfigContext.tsx` + `defaultConfig.ts` + `navigationDocSanitizer.ts` + `NavigationConfigView.tsx` (`SetupHubView` tab `nav_config`) → menyimpan ke `app_settings` key `navigation_doc`.
     - **Orphan (tidak di-mount di `App.tsx:1998-2013`):** `NavigationContext.tsx` + `defaultNavigationConfig.ts` + `navigationService.ts` + `NavigationManagementView.tsx` → menyimpan ke key `navigation_config`. `server.ts:3167,3219,3237,3263,3328` masih memelihara handler untuk keduanya.
6. **Rute Top-Level yang Juga Menjadi Tab di `SetupHubView` & Duplikasi Tab `SetupHubView` dengan Menu Sidebar**
   - **Bukti:** `App.tsx:1363, 1643-1656, 1725-1745` me-mount `<SetupHubView>` untuk 16 route berbeda (`setup`, `settings`, `users`, `management_role`, `ui_builder`, `templates`, `system_health`, `workflows`, `nav_config`, `sound_settings`, `email_notifications`, `droplist_management`, `setting_droplist*`). Di sisi lain, `SetupHubView.tsx` juga pernah/masih meng-import hub sub-view (seperti database/sync/logs) yang juga punya rute sidebar (`database_management`, `data_sync`, `audit_logs`, `login_logs`).
7. **Rute Alias Kembar yang Merender Hub / View Identik**
   - `DataSyncHubView`: 4 route (`data_sync`, `database_sync`, `sheets_sync`, `offline_sync`) di `App.tsx:1576-1589`.
   - `DatabaseManagementView`: 2 route (`database_management`, `data_deletion`) di `App.tsx:1590-1620`.
   - `ContactCentreView`: 3 route (`contact_centre`, `live_chat`, `installer_chat`) di `App.tsx:1188-1197, 1537-1550`.
   - `InstallerPortal`: 2 route (`installer_portal`, `installer_tasks`) di `App.tsx:1167-1179, 1509-1533`.
   - `InstallerWhatsAppCenter`: 2 route (`installer_whatsapp`, `whatsapp`) di `App.tsx:1180-1187`.
   - `LocationBasecampView`: 2 route (`location_basecamp`, `contractors`) di `App.tsx:1465-1483`.
8. **Global Work Order Quick Search Ganda**
   - **Bukti:** `Header.tsx:119-160` (shortcut `/`) dan `Sidebar.tsx:397-455` (shortcut `Ctrl+K`) keduanya memanggil `/api/tickets/search?q=...` dengan filter lokal identik sebagai fallback.

### C.2 Duplikasi SEMU (Nama Mirip, Fungsi / Data / Endpoint Berbeda)

| Pasangan Menu | Mengapa Terlihat Mirip | Mengapa Sebenarnya Berbeda (Bukti Teknis) |
| :--- | :--- | :--- |
| **`verification_desk` vs `tickets`** | Keduanya memantau "Verifikasi / Ticket Approval" | `verification_desk` (`DispatchVerificationDesk`) = antrean kerja aktif `approvalStatus === 'BUTUH APPROVAL'` yang butuh tindakan Verify/Approve/Revision; `tickets` (`TicketsTable`) = monitoring harian `ticket-myrepublic` yang **sudah di-Approve hari ini** + daftar `WO Assigned` (`/api/work-orders/ticket-myrepublic` & `/assigned`). |
| **`report_data_wo` vs `contractor_recap`** | Keduanya bernama "Report / Rekap WO" | `report_data_wo` (`ReportDataWOView`) = tabel operasional detail per nomor WO dengan filter kolom & ekspor XLSX/CSV/TSV; `contractor_recap` (`ContractorAreaRecapView`) = tabel agregat/matriks pivot per Kontraktor & Area. |
| **`location_basecamp` vs `monitoring_maps`** | Keduanya terkait lokasi kontraktor/teknisi | `location_basecamp` (`LocationBasecampView`) = master direktori vendor/kontraktor, coverage area, & PIC Leader (`/api/contractors`, `/api/coverage-areas`); `monitoring_maps` (`MonitoringMapsView`) = peta GIS live tracking GPS teknisi & geofence (`/api/installer-tracking/live`). |
| **`audit_logs` vs `login_logs` vs `history_progress`** | Semuanya berisi "Log / History" | `audit_logs` (`AuditLogViewer`) = audit seluruh aktivitas sistem/WO + version rollback `global_config_versions`; `login_logs` (`LoginLogView`) = keamanan autentikasi & sesi (`auth_sessions`, `login_attempts`, filter `audit_logs` khusus auth); `history_progress` (`HistoryProgressReportView`) = histori append-only laporan lapangan teknisi & verifikasi Dispatch (`wo_progress_report_history`). |
| **`installer_mgmt` vs `users` vs `staff_attendance` vs `staff_leave_schedule`** | Keempatnya mengelola "Staf / User / Teknisi" | `installer_mgmt` = roster teknisi & absensi teknisi oleh Leader (`/api/installers`); `users` = akun semua role & status user oleh Super Admin (`/api/users`, `/api/admin/users`); `staff_attendance` = audit absensi selfie/GPS lintas semua role (`/api/admin/staff-attendance`); `staff_leave_schedule` = cuti, izin, libur nasional, kuota & auto-roster jadwal kerja (`/api/staff-leave/*`, `/api/leave/roster`). |
| **`management_data_portal` vs `database_management`** | Keduanya di kategori Database & Data Integrity | `management_data_portal` = validasi kualitas data (CID 7 digit, duplikasi WO, anomali tanggal, backup JSON); `database_management` = lifecycle deletion (soft-delete, permanent-delete batch, restore, import history `/api/deletion/*`). |

---

## D. TEMUAN AUDIT (CRITICAL / HIGH / MEDIUM / LOW)

### CRITICAL
1. **Bypass Guard Rute di `App.tsx` untuk `leader_portal`, `wo_assignment`, `reassign_wo` (`dispatch` dapat membuka `LeaderPortal`)**
   - **Lokasi:** `src/App.tsx:1376-1405` vs `src/utils/routeAccessGuard.tsx:290-300`.
   - **Bukti:** `evaluateRouteAccess` dan `Sidebar` melarang `dispatch` membuka `leader_portal`, `wo_assignment`, dan `reassign_wo`. Namun `switch (activeTab)` di `App.tsx:1376-1405` **langsung me-return `<LeaderPortal />` tanpa memanggil `evaluateRouteAccess`**. User `dispatch` yang mengetik `#leader_portal` / `#wo_assignment` / `#reassign_wo` di URL hash akan melihat seluruh UI LeaderPortal (walau `POST /api/tickets/assign` tetap mengembalikan `403` dari `server.ts:3648`).
2. **Tidak Ada Guard Sama Sekali di `App.tsx` untuk `report_data_wo`, `history_progress`, dan `progress_dashboard`**
   - **Lokasi:** `src/App.tsx:1334-1344, 1406-1412` & `src/utils/routeAccessGuard.tsx`.
   - **Bukti:** `evaluateRouteAccess` tidak memiliki aturan untuk `report_data_wo`, `history_progress`, maupun `progress_dashboard`, dan `App.tsx` langsung merender `<ReportDataWOView />`, `<HistoryProgressReportView />`, dan `<LeaderProgressDashboardView />`. Akibatnya, `leader` yang diblokir di Sidebar tetap bisa menavigasi ke `#report_data_wo` melalui hash URL.

### HIGH
3. **Dua Sistem Konfigurasi Navigasi Paralel (Aktif vs Orphan)**
   - **Lokasi:** `UIConfigContext.tsx` (`navigation_doc`) vs `NavigationContext.tsx` + `defaultNavigationConfig.ts` + `navigationService.ts` + `NavigationManagementView.tsx` (`navigation_config`), serta `server.ts:3167,3219,3237,3263,3328`.
   - **Dampak:** Risiko kebingungan saat konsolidasi menu jika pengembang mengubah `defaultNavigationConfig.ts` yang ternyata tidak pernah dipakai aplikasi.
4. **Ketidaksesuaian UI vs Backend RBAC pada `SetupHubView` (Khusus `dispatch`) & `ManagementInstallerView` (Khusus `super_admin`)**
   - **Bukti 1 (`droplists` / `workflows` / `sound`):** `SetupHubView` membuka tab `droplists`, `workflows`, dan `sound` untuk `dispatch` (`routeAccessGuard.tsx:96-141`), sedangkan `POST /api/config/global` (`server.ts:14995`), `PUT /api/global-config/:key` (`server.ts:20812`), dan `PUT /api/roles/permissions` (`server.ts:20981`) seluruhnya memakai `requireSuperAdmin`. (Sudah dicatat sebagian di `menuAccessRules.ts:74-84`).
   - **Bukti 2 (`installer_mgmt`):** Sidebar & `routeAccessGuard.tsx:290` menampilkan `installer_mgmt` untuk `super_admin`, padahal `POST /api/installers` (`server.ts:19553-19568`) dan `POST /api/users` (`server.ts:14025-14040`) **secara eksplisit menolak `super_admin`** dengan `403 INSTALLER_REGISTRATION_FORBIDDEN_FOR_SUPERADMIN` (hanya `leader` yang boleh mendaftarkan teknisi).
   - **Bukti 3 (4 Permission Tersembunyi `dispatch`):** `database_management`, `view_audit_logs`, `manage_users`, `import_data` tetap muncul sebagai toggle RBAC namun disembunyikan keras di `menuAccessRules.ts:31-60` karena screen/API menolak `dispatch`.
5. **`form_sameday` Konflik Antara Layout Role dan Guard**
   - **Lokasi:** `src/constants/roleNavigationLayout.ts:109` mencantumkan `'form_sameday'` di `ROLE_NAVIGATION_LAYOUTS.super_admin`, sedangkan `menuAccessRules.ts:283-285`, `routeAccessGuard.tsx:302-310`, `FormSamedayView.tsx:89`, dan `server.ts:3665` membatasinya eksklusif hanya untuk `dispatch`.
6. **Duplikasi Portal & Nested Screen Menimbulkan Konteks Ganda**
   - **Lokasi:** `LeaderPortal` (`App.tsx:1376-1444`, `LeaderPortal.tsx:3332-3879`), `DashboardOverview`/`OpsCommandHero`, dan `ReportDataWOView` meng-embed komponen yang juga menjadi menu mandiri (`StitchLeaderCommandHub`, `DispatchVerificationDesk`, `LeaderProgressDashboardView`, `ManagementInstallerView`, `ContractorAreaRecapView`, `HistoryProgressReportView`).
7. **Kesenjangan Active-State & Inkonsistensi Sinkronisasi Tab (`setActiveTab` vs `navigateTo`)**
   - **Lokasi:** `App.tsx:1370, 1586, 1653, 1742` memanggil `onNavigateTab={next => setActiveTab(next)}` untuk `SetupHubView`, `App.tsx:1639` memanggil `setActiveTab('tickets')` pasca import, dan banyak `RestrictedAccessView` di `App.tsx` meneruskan `onRedirect={setActiveTab}` alih-alih `navigateTo`. Akibatnya URL `#hash` dan `localStorage` tidak ikut ter-update ketika terjadi redirect/navigasi internal.

### MEDIUM
8. **Kategori `Laporan & analitik` (`reports_analytics`) Kosong Secara Default**
   - **Lokasi:** `src/constants/defaultConfig.ts:639` mengosongkan `reports_analytics`, padahal `roleNavigationLayout.ts:131-137, 193-199` mengharapkan `history_progress` berada di dalamnya. Sementara `report_data_wo` diletakkan di `work_order_ops`, dan `contractor_recap` / `sla_monitoring` di `contractor_field_ops`.
9. **Active Highlight Sidebar Tidak Lengkap untuk Alias & Tab `SetupHubView`**
   - **Lokasi:** `Sidebar.tsx:40-55`. Saat `activeTab` adalah `live_chat`, menu `contact_centre` tidak menyala; saat `activeTab` adalah `report_installer`, `contractor_recap` tidak menyala; saat `activeTab` adalah `users`, `management_role`, `ui_builder`, `workflows`, `nav_config`, `sound_settings`, `email_notifications`, `droplist_management`, `system_health`, `setting_droplist*`, menu `setup` tidak menyala.
10. **Aturan Role Fragmented di Banyak File**
    - Allowlist role & daftar rute tersebar di ≥8 file: `defaultConfig.ts`, `roleNavigationLayout.ts`, `menuAccessRules.ts`, `routeAccessGuard.tsx`, `navigationDocSanitizer.ts`, `loginLanding.ts`, `App.tsx` (`WO_NAVIGATION_ROUTES`, `installerAllowedTabs`, `tabPermMap`, inline `switch`), dan `Header.tsx` (`TAB_TITLES`).
11. **`management_data_portal` Dihapus dari Sidebar Namun Masih Ada di `App.tsx` & `routeAccessGuard.tsx`**
    - Fitur audit kualitas data (CID 7 digit, anomali tanggal, duplikat WO) hanya bisa diakses jika `super_admin` tahu URL `#management_data_portal`.

### LOW
12. **`TAB_TITLES` di `Header.tsx:41-82` Tidak Lengkap**
    - Rute valid seperti `history_progress`, `report_installer`, `staff_attendance`, `ui_builder`, `workflows`, `sound_settings`, `email_notifications`, `rekap_laporan`, `wo_management`, `contractors`, `live_chat`, `import_excel` jatuh ke judul fallback.
13. **Dua Global Quick Search Identik (`Header.tsx` `/` vs `Sidebar.tsx` `Ctrl+K`)**
    - Berfungsi baik, namun menduplikasi state & debounce fetch ke `/api/tickets/search`.
14. **Ketidakselarasan Penamaan `report_installer`**
    - Label berbunyi "Report Installer" (`defaultConfig.ts:622`), padahal komponen (`ContractorAreaRecapView`) menampilkan rekap kontraktor & area.

---

## E. KESIAPAN HALAMAN TERHADAP 6 USULAN DOMAIN RANCANGAN

> Kesimpulan utama: **Hampir seluruh fungsionalitas inti sudah ada** di codebase saat ini; konsolidasi ke 6 domain pada umumnya **tidak membutuhkan rebuild komponen bisnis**, melainkan **re-grouping menu/tab wrapper + normalisasi guard & alias route** (kecuali jika ingin UI wrapper/hub baru).

| Domain Usulan | Menu / Fitur Eksisting yang Masuk | Status Komponen Saat Ini | Kebutuhan Komponen Baru (Ya/Tidak & Catatan) |
| :--- | :--- | :--- | :--- |
| **1. WO Management** | `tickets` (Ticket MyRepublic & WO Assigned), `verification_desk`, `overdue_wo`, `wo_assignment` / `reassign_wo` (untuk Leader), `form_sameday` (Dispatch), `import` (Super Admin — atau di Data Management) | **Semua halaman sudah ada:** `TicketsTable`, `DispatchVerificationDesk`, `OverdueWorkOrdersView`, `LeaderPortal` (Assign/Reassign), `FormSamedayView`, `TextToTableImporter`, `LeaderProgressDashboardView`. | **Tidak wajib komponen bisnis baru.** Opsional hanya **thin tabbed shell** jika sebagian sub-menu digabung, atau tetap accordion 1 grup dengan badge masing-masing (`tickets`, `verification_desk`, `overdue_wo`, `wo_assignment`). Wajib: pecah/rapikan `LeaderPortal` agar tidak duplikasi. |
| **2. Communication Center** | `contact_centre` / `live_chat` / `installer_chat`, `installer_whatsapp` / `whatsapp` (Installer), `templates` (Template WA) | **Sudah ada:** `ContactCentreView`, `InstallerWhatsAppCenter`, `WhatsAppSendModal`, `TemplateBuilder` (di `SetupHubView`), `NotificationBell`. | **Tidak butuh komponen baru** untuk LiveChat & WA Installer; jika ingin menyatukan `ContactCentreView` + `WhatsApp Template` + `Log Distribusi WA` dalam 1 area, cukup **wrapper tab ringan** atau biarkan `templates` di System Admin dan `contact_centre` sebagai pusat komunikasi utama. |
| **3. Workforce** | `installer_mgmt`, `staff_attendance`, `staff_leave_schedule`, `quota_settings`, `location_basecamp`, `monitoring_maps` *(pantauan teknisi lapangan)* | **Semua halaman sudah ada:** `ManagementInstallerView`, `StaffAttendanceMonitoringView`, `StaffLeaveScheduleView`, `LeaderPortal` (tab `quota_settings`), `LocationBasecampView`, `MonitoringMapsView`. | **Minimal (Refactor ringan):** Ekstrak tab `quota_settings` dari `LeaderPortal` menjadi komponen mandiri (`QuotaSettingsView` / reuse komponen tab kuota) agar Super Admin/Leader tidak harus membuka shell `LeaderPortal`. Halaman lain sudah lengkap. |
| **4. Reports & Analytics** | `report_data_wo`, `contractor_recap` (`rekap_laporan`, `report_installer`), `history_progress`, `sla_monitoring`, `progress_dashboard` | **Semua halaman sudah ada:** `ReportDataWOView`, `ContractorAreaRecapView`, `HistoryProgressReportView`, `SlaTelemetryDashboardView`, `LeaderProgressDashboardView`. | **Tidak butuh komponen baru** (kecuali jika "Report Installer" memang diinginkan menjadi laporan KPI per teknisi yang berbeda dari `ContractorAreaRecapView`, barulah butuh 1 view/mode baru). Cukup isi kategori `reports_analytics` yang saat ini kosong di `defaultConfig.ts`. |
| **5. Data Management** | `database_management` (`data_deletion`), `data_sync` (`database_sync`, `sheets_sync`, `offline_sync`), `management_data_portal` (Audit Kualitas Data & Backup), `import` *(opsional bila dipindah dari WO Ops)* | **Semua halaman sudah ada:** `DatabaseManagementView` (+ `DataDeletionManagementView`), `DataSyncHubView`, `ManagementDataPortal`, `TextToTableImporter`. | **Tidak butuh komponen bisnis baru.** Cukup mengembalikan/menautkan `ManagementDataPortal` sebagai tab/menu "Kualitas Data & Backup" di dalam domain Data Management agar tidak tersembunyi. |
| **6. System Admin** | `setup` (`app_config`, `nav_config`, `ui_builder`, `workflows`, `templates`, `sound`, `email_notifications`, `health_logs`, `droplists`, `users`, `roles`), `audit_logs`, `login_logs` | **Semua halaman sudah ada:** `SetupHubView` (11 tab lengkap), `AuditLogViewer`, `LoginLogView`. | **Tidak butuh komponen baru.** Cukup membersihkan `NavigationContext` / `NavigationManagementView` yang mati, memperbaiki `onNavigateTab` agar memakai `navigateTo`, dan menyinkronkan RBAC tab `dispatch` vs `super_admin`. |

---

## F. STATUS & ATURAN BISNIS AKTUAL DALAM KODE (KUTIP FILE & BARIS)

> Seluruh definisi di bawah diambil langsung dari source of truth kanonik (`shared/woKpiEngine.ts`, `server/woClassificationService.ts`, `src/services/woClassificationService.ts`, `src/services/woLifecycleService.ts`, `src/services/assignmentClientHelpers.ts`, dan `server.ts`). **Tidak ada pengubahan rumus atau asumsi.**

### 1. Overdue
- **Definisi Kanonik (`server/woClassificationService.ts:6-15, 100-191` & `src/services/woClassificationService.ts:124-217`):**
  - Menggunakan tanggal kunjungan ketat `Asia/Jakarta` (`WIB`, UTC+7) melalui `getStrictAppointmentDate`.
  - Diklasifikasikan `'OVERDUE'` jika dan hanya jika:
    1. Tiket bukan deleted/archived,
    2. `!isWoCompletedOrClosed(ticket)` (`server/woClassificationService.ts:108-115`), dan
    3. `appDate < refDateWIB` secara leksikografis format `YYYY-MM-DD` (`server/woClassificationService.ts:127-130`, `src/services/woClassificationService.ts:151-154`).
  - **Penting (`server/woClassificationService.ts:15-16`):** Overdue adalah *derived temporal classification*, **TIDAK PERNAH menimpa** `statusWOAgent`, `statusWOInstaller`, atau `statusWhatsApp`.
  - **Bucket Durasi (`server/woClassificationService.ts:132-141`):**
    - `1_day`: selisih 1 hari (`overdueDays === 1`)
    - `2_3_days`: 2–3 hari
    - `4_7_days`: 4–7 hari
    - `gt_7_days`: `> 7` hari
  - **Exception (`server/woClassificationService.ts:117-125`):** Jika `appDate` kosong/tidak valid & belum closed → `'EXCEPTION'` (hanya boleh dilihat `super_admin` di `server.ts:12722-12735` & `OverdueWorkOrdersView.tsx:175`).
  - **Pembatasan Installer (`server.ts:12354-12367`):** Role `installer` selalu ditolak `403 FORBIDDEN_CROSS_DATE_ACCESS` pada `/api/work-orders/overdue`.

### 2. Verifikasi / Approval
- **Nilai Kanonik `approvalStatus` (`shared/woKpiEngine.ts:945-956`):**
  - `'BUTUH APPROVAL'` — mencakup raw `'BUTUH APPROVAL'`, `'WAITING APPROVAL'`, `'PENDING APPROVAL'`.
  - `'APPROVED'` — raw `'APPROVED'`.
  - `'REVISION'` — mencakup raw `'REJECTED'`, `'REVISI'`, `'REVISION'`, `'REVISION / REJECTED'`.
  - `'NONE'` — status lainnya / belum ada laporan submit.
- **2 Tahap Terpisah pada Server (`server.ts:10831-11610`):**
  1. **Verifikasi Teknis (`executeSingleVerifyWorkOrder`, `server.ts:10831-11032`, endpoint `/api/work-orders/:id/verify-report` & `/bulk-verify-report`):**
     - Hanya `dispatch` atau `super_admin` (`server.ts:11617`).
     - Wajib punya `technicalReport`, belum `verifiedByDispatch` (`server.ts:10869-10884`), dan wajib `remarks` minimal 3 karakter (`server.ts:11632`).
     - Menyetel `technicalReport.verifiedByDispatch = true`, mencatat `verificationHistory` & `wo_progress_report_history` (`approvalStatus: 'VERIFIED'`). **Belum menutup WO.**
  2. **Approval Final Dispatch (`executeSingleApproveWorkOrder`, `server.ts:11036-11415`, endpoint `/api/work-orders/:id/approve-report` & `/bulk-approve-report`):**
     - Hanya dapat diproses jika `currentApproval === 'BUTUH APPROVAL'` dan punya `progressReports` atau `technicalReport` (`server.ts:11116-11135`). Jika sudah `'APPROVED'` ditolak `409 ALREADY_APPROVED` (`server.ts:11108`).
     - Memakai in-memory lock `approveInFlightTicketIds` (`server.ts:11034,11060`).
     - Memerlukan remarks (input modal atau `resolvePersistedWoRemarks` dari verifikasi sebelumnya, `server.ts:11137-11172`).
     - Memetakan `statusWOAgent` kanonik menjadi salah satu dari 4 outcome (`shared/woKpiEngine.ts:781-813`): `'Done'` (`'Approved - Done'`), `'Pending'` (`'Approved - Pending'`), `'Reschedule'` (`'Approved - Reschedule'`), `'Cancel'` (`'Approved - Cancel'`), menyetel `approvalStatus = 'APPROVED'`, `ticketResult = 'Closed'`, `closedAt = now`, sekaligus mengisi `verifiedByDispatch = true` jika belum, dan append ke `wo_progress_report_history` dengan rollback kompensasi jika gagal (`server.ts:11258-11375`).
  3. **Permintaan Revisi (`executeSingleRevisionWorkOrder`, `server.ts:11417-11610`, `/api/work-orders/:id/request-revision`):**
     - Hanya jika `currentApproval === 'BUTUH APPROVAL'`.
     - Menyetel `approvalStatus = 'REJECTED'`, `statusWOAgent = 'In Progress'` (`server.ts:11504-11510`), mencatat `DISPATCH_REVISION_REQUESTED` di `wo_progress_report_history` (`approvalStatus: 'REVISION / REJECTED'`).
  4. **Re-open Ticket (`POST /api/work-orders/:id/reopen`, `server.ts:11920-11960+`):**
     - Hanya `dispatch` / `super_admin`, wajib `reason` ≥ 10 karakter (`server.ts:11941`).

### 3. Unassigned
- **Predikat Penugasan Kanonik (`shared/woKpiEngine.ts:823-839`):**
  - `isTicketAssignedCanonical(ticket)` bernilai `false` (Unassigned) bila tidak ada `installerName` dan tidak ada ID teknisi (`installerId || installerUserId || installerUid || assignedToUid || assignedTo`), **atau** `statusWOInstaller.toLowerCase() === 'unassigned'` dan `installerName` kosong.
  - Pada `getCanonicalWoPrimaryStage` (`shared/woKpiEngine.ts:1108`): mengembalikan `'unassigned'` jika belum closed, tidak ber-approval `REVISION`/`BUTUH APPROVAL`, tidak punya report selesai/pending/cancel/reschedule, dan `!assigned`.
- **Validasi Initial Assign (`src/services/assignmentClientHelpers.ts:104-153` & `server.ts:7831-7965`):**
  - Endpoint `POST /api/tickets/assign` diproteksi `requireLeaderOrAdminForAssignment` (`leader` atau `super_admin`, `server.ts:3648-3663`).
  - Ditolak (`WO_COMPLETED_OR_CLOSED` / `WO_DELETED_OR_ARCHIVED` / `WO_ALREADY_ASSIGNED`) jika sudah punya `installerName` valid (selain `unassigned` / `-`), `installerId`/`assignedToUid`, atau `statusWOInstaller` bukan kosong/`unassigned` (`assignmentClientHelpers.ts:135-150`). Untuk yang sudah ter-assign wajib memakai mode Reassign (`requireUnassigned = false`).
  - **KPI Unmapped Distribution (`shared/woKpiEngine.ts:1061-1073`):** Berbeda dari Unassigned installer — `distributionStatus` bernilai `unmapped_contractor`, `unmapped_leader`, `coverage_mismatch`, `schedule_not_available`, atau `!leaderName` (selama `distributionStatus !== 'distributed'`).

### 4. In Progress
- **State Transisi Multi-Dimensi (`shared/woKpiEngine.ts:841-848, 1011-1035, 1052-1059, 1079-1111, 1135-1138` & `server.ts:10178-10193`):**
  - **Assigned Waiting (`field_requested`):** Sudah assign, `!closed`, report `'NONE'`, dan belum check-in (`!isTicketCheckedInCanonical && !workStartedAt`) (`shared/woKpiEngine.ts:1052-1059, 1110`).
  - **Sedang Dikerjakan / Check-In (`isTicketCheckedInCanonical`, `shared/woKpiEngine.ts:841-848`):**
    - `checkInAt` terisi, **atau**
    - `workSessionStatus` in `['sedang dikerjakan', 'selesai']`, **atau**
    - `statusWOInstaller` (uppercase) in `['PROGRESS', 'ON SITE', 'EN ROUTE', 'IN PROGRESS']`.
  - **Active Check-in Progress (`checked_in_progress` KPI, `shared/woKpiEngine.ts:1137-1138`):** `checkedIn && !closed && approvalStatus !== 'APPROVED'`.
  - **Active Unfinished Installer Exception (`isInstallerActiveCheckedInUnfinishedCanonical`, `shared/woKpiEngine.ts:1011-1035`):** Jika `!checkOutAt && !isWoCompletedOrClosedCanonical && (checkInAt || workSessionStatus === 'sedang dikerjakan' || openWorkSession)`, teknisi tetap dapat melihat tiket ini walau `appointmentDate !== todayWIB`.
  - **Saat Teknisi Submit Progress Report (`server.ts:10128-10193`):**
    - Sistem melakukan auto check-out (`checkOutAt = now`, `workSessionStatus = 'Selesai'`), mengubah `statusWOInstaller` (`Completed` / `Pending Technical` / `Failed / Cancelled`), menyetel `approvalStatus = 'BUTUH APPROVAL'`, dan menyetel `statusWOAgent = 'In Progress'` (kecuali jika sudah closed).
  - **Saat Dispatch Meminta Revisi (`server.ts:11504-11510`):** `approvalStatus = 'REJECTED'` dan `statusWOAgent = 'In Progress'`.

### 5. Completed
- **2 Level Status Selesai (Lapangan vs Penutupan Akhir):**
  1. **Selesai di Laporan Teknisi (`normalizeCanonicalReportStatusCanonical`, `shared/woKpiEngine.ts:877-895` & `server.ts:10171-10176`):**
     - Saat teknisi submit laporan selesai (`COMPLETE`), `statusWOInstaller` diset `'Completed'` (`server.ts:8832, 10176`), namun `approvalStatus` masih `'BUTUH APPROVAL'` dan `statusWOAgent` masih `'In Progress'` sampai Dispatch menyetujui.
  2. **Closed / Completed Kanonik (`isTicketClosedCanonical` `shared/woKpiEngine.ts:975-982` & `isWoCompletedOrClosedCanonical` `shared/woKpiEngine.ts:984-1009`):**
     - **Pengecualian Revisi (`shared/woKpiEngine.ts:990-992`):** Jika `approvalStatus === 'REVISION'` dan `ticketResult !== 'closed'`, maka `isWoCompletedOrClosedCanonical` mengembalikan **`false`** (tidak dianggap selesai/overdue-exempt!).
     - Jika tidak dalam status revisi terbuka, WO dianggap **Completed/Closed** apabila salah satu terpenuhi:
       - `ticketResult.toLowerCase() === 'closed'` (`shared/woKpiEngine.ts:994`),
       - `approvalStatus === 'APPROVED'` (`shared/woKpiEngine.ts:995`),
       - `closedAt` terisi (`shared/woKpiEngine.ts:996`),
       - `statusWOAgent` (lowercase) in `['done', 'resolved', 'closed', 'cancel', 'cancelled']` (`shared/woKpiEngine.ts:999`),
       - `statusWOInstaller` (lowercase) in `['completed', 'installed', 'failed / cancelled', 'cancel', 'cancelled']` (`shared/woKpiEngine.ts:1004`).
     - **Perbedaan Penutup:** `isTicketClosedCanonical` (`975-982`) lebih ketat (`ticketResult === 'closed'`, `statusWOAgent === 'closed'`, atau `approvalStatus === 'APPROVED'`), sedangkan `isWoCompletedOrClosedCanonical` (`984-1009`, dipakai untuk filter klasifikasi `'COMPLETED'` & pengecualian Overdue) juga menganggap `Done/Resolved/Cancel/Completed/Installed` selesai kecuali sedang `REVISION`.
     - **Completion Rate KPI (`shared/woKpiEngine.ts:1286-1287`):** Hanya menghitung `approvedDone / totalToday` (bukan Approved Pending/Reschedule/Cancel).

---

## G. PERTANYAAN TERBUKA UNTUK PRODUCT OWNER

1. **Nasib `LeaderPortal` & `leader_portal` vs `wo_assignment` / `reassign_wo` / `quota_settings`:**  
   Apakah di Tahap 2 kita boleh langsung memisahkan `quota_settings` keluar dari `LeaderPortal` (menjadi view/tab di Workforce) serta menghapus sub-tab duplikat di dalam `LeaderPortal` (`dashboard`, `progress_dashboard`, `installer_mgmt`, `contractor_recap`), lalu memensiunkan `leader_portal` menjadi alias redirect ke `wo_assignment` (termasuk untuk `super_admin`)?
2. **Keputusan 4 Permission `dispatch` yang Tertutup (`database_management`, `view_audit_logs`, `manage_users`, `import_data`) & Tab `SetupHubView` (`droplists`, `workflows`, `sound`):**  
   Sesuai `menuAccessRules.ts:31-84`, 4 permission `dispatch` ini ditolak di screen/API, sementara `droplists`/`workflows`/`sound` terbuka di UI `dispatch` tetapi API `/api/global-config/*` & `/api/config/global` mengunci ke `requireSuperAdmin`. Apakah pada konsolidasi ini menu/tab tersebut **dibersihkan dari peran `dispatch`** (read-only/hidden) atau **dibuka endpoint-nya untuk `dispatch`**?
3. **Kewenangan `super_admin` di `installer_mgmt` & `form_sameday`:**  
   - Backend (`server.ts:19553, 14025`) melarang keras `super_admin` mendaftarkan akun teknisi (hanya `leader`), tetapi `installer_mgmt` tampil di sidebar `super_admin`. Apakah `super_admin` memang hanya read-only roster teknisi di Workforce, atau perlu penyesuaian label/aksi?
   - `form_sameday` saat ini eksklusif `dispatch` (bahkan `super_admin` ditolak). Apakah tetap eksklusif `dispatch` (berarti cukup hapus dari `ROLE_NAVIGATION_LAYOUTS.super_admin`)?
4. **Menu `report_installer` (`ContractorAreaRecapView`) & `management_data_portal`:**  
   - `report_installer` saat ini 100% duplikat `contractor_recap`. Apakah kita jadikan alias ke `contractor_recap` saja, atau memang Anda berencana membuat laporan kinerja individu teknisi yang berbeda?
   - `management_data_portal` (Audit Kualitas Data & Backup JSON) saat ini disembunyikan dari sidebar `super_admin`. Apakah kita tampilkan kembali di bawah domain **Data Management** (atau gabung sebagai tab di `DatabaseManagementView`)?
5. **Pembersihan Dead Code `NavigationContext` / `defaultNavigationConfig.ts` / `NavigationManagementView.tsx`:**  
   Karena `App.tsx` hanya memakai `UIConfigContext` (`navigation_doc`) dan sama sekali tidak me-mount `NavigationProvider` (`navigation_config`), apakah Anda menyetujui penghapusan atau pengarsipan file navigasi orphan tersebut pada tahap pembersihan nanti (tanpa menyentuh tabel/kolom DB)?
6. **Penempatan `import` (Import WO) dan `monitoring_maps`:**  
   Apakah **Import WO (`import`)** lebih diinginkan berada di **WO Management** atau di **Data Management**? Dan apakah **Monitoring Maps (`monitoring_maps`)** masuk ke **Workforce** (pantauan teknisi lapangan) atau tetap dekat **WO Management**?
