# LEAVE PHASE 1 AUDIT REPORT
## Sistem Penjadwalan Libur, Izin & Cuti Staff (MoraJaws)

**Status Fase:** FASE 1 — Audit Selesai (Tanpa Ubah Kode / Tanpa Eksekusi DDL/Seed)  
**Zona Waktu Bisnis:** `Asia/Jakarta` (WIB)  
**Dokumen Acuan:** `MORAJAWS_PROJECT_RULES.md`

---

## 1. Tujuan Fase 1
Melakukan audit menyeluruh terhadap kode aktual repository MoraJaws (UI → API → Service/Repository → PostgreSQL Supabase & Auth) tanpa mengubah kode produksi maupun menjalankan DDL/seed, guna memetakan dependensi, gap fungsional, risiko keamanan/operasional, serta daftar file dan skema yang perlu dikonfirmasi sebelum memasuki Fase 2 (desain migrasi SQL).

---

## 2. Temuan Audit Terverifikasi (Item 1.1 – 1.5)

### 2.1 Audit Alur UI → API → Repository → Database (Item 1.1)

#### A. Manajemen User, Role & Profil
1. **Endpoint Profil Mandiri (`/api/auth/me` & Password):**
   - `GET /api/auth/me` (`server.ts:6025`) hanya bersifat *read-only* (mengembalikan `sanitizeServerUserForClient(req.user)` dan metadata sesi).
   - `POST /api/auth/change-password` (`server.ts:5254`) menangani ganti password mandiri dengan bcrypt, histori password anti-reuse, rotasi sesi, dan increment `sessionVersion`.
   - **Gap:** Belum ada endpoint self-service update profil (`PUT /api/auth/me` atau `PUT /api/profile`) dan belum ada halaman/modal Profil Pengguna.
   - `POST /api/users/sync-profile` (`server.ts:4781`) telah dinonaktifkan di production (`403 DEPRECATED_ENDPOINT`).
2. **Endpoint Update User Eksisting (Dua Jalur Admin/Leader):**
   - Jalur Admin: `PUT /api/admin/users/:id`, `PATCH /api/admin/users/:id/status`, `POST /api/admin/users/:id/revoke-sessions` (`server.ts:5759–6023`), memakai `requireSuperAdmin`, digunakan oleh `UserManagementView.tsx` via `src/services/authService.ts`.
   - Jalur Operasional: `GET/POST/PUT /api/users` (`server.ts:13723–14187`), `/api/supabase/users` (`server.ts:18350–18750`), dan `/api/installers` (`server.ts:19095–19788`) mengizinkan `super_admin` atau `leader` (khusus installer dalam cakupan kontraktor & area Leader). Staff biasa yang mencoba memanggil `PUT /api/users/:id` ditolak dengan `403`.
3. **Role Dinamis vs Union Statis:**
   - Di database, tabel `public.roles` (`migrations/001_core_morajaws_schema.sql:51`) dan `app_settings.role_permissions` (`server.ts:3030`, `/api/roles/permissions` di `server.ts:20710`, UI `ManagementRoleView.tsx`) mengelola matriks permission secara dinamis.
   - Namun pada level tipe dan validasi, `UserRole` (`src/types/index.ts:1`, `server.ts:5779`, `VALID_SYSTEM_ROLES`) saat ini masih membatasi union ke `'super_admin' | 'dispatch' | 'leader' | 'installer'`. Jika ada role baru/tambahan pada konfigurasi jadwal (`0.3`), perlu sinkronisasi tipe, validasi role pada tabel konfigurasi DB (`leave_role_policies`), dan fallback label UI.

#### B. Sistem Absensi Harian & Presence (`migrations/023` & `024`, `server/staffAttendanceService.ts`)
- Helper waktu WIB kanonis: `getJakartaDateWib` (`server/staffAttendanceService.ts`) dan `getJakartaDateStringServer` (`server.ts`).
- `GET /api/attendance/today` (`server.ts:25627`) mengecek `isAttendanceEligibleRole(user.role)` dan memanggil `getStaffAttendanceForDate`.
- `src/App.tsx:266–369` menjalankan `fetchTodayAttendance()` (`src/services/staffAttendanceService.ts:324`) untuk mengisi state `attendanceGate`. Jika `requireAttendance !== false && !hasCheckedInToday`, UI memblokir masuk ke portal menggunakan `StaffAttendanceDialog` (`src/App.tsx:924–941`).
- **Temuan Kritis di `server/staffAttendanceService.ts:1512–1524`:**
  `buildInstallerAttendanceCapabilities()` secara eksplisit melaporkan:
  - `leaveStatusSupported: false`
  - `unsupportedStatuses: ['SELESAI', 'TERLAMBAT', 'IZIN', 'SAKIT', 'ALPHA']`
  - Belum ada tabel/data libur/izin/cuti yang terhubung dengan `staff_attendance` maupun gate check-in harian.
- **Implikasi:** Jika seorang staff sedang pada status **LIBUR / IZIN / CUTI / SAKIT** yang disetujui untuk hari WIB berjalan:
  1. `GET /api/attendance/today` dan monitoring absensi (`StaffAttendanceMonitoringView.tsx`, `InstallerAttendanceTab.tsx`) harus mengetahui status jadwal/izin aktifnya agar tidak menandai staff sebagai "BELUM CHECK-IN / ALPHA" dan (sesuai kebijakan pemilik proyek) tidak memaksa check-in selfie GPS saat ingin melihat profil/jadwal atau memblokir akses informasi jadwal pribadinya.
  2. Penugasan WO (`assignTicketInSupabase`, `reassignTicketInSupabase`, `LeaderPortal`) harus terintegrasi dengan status libur/izin/cuti installer.

#### C. Notifikasi & Sinkronisasi Realtime
1. **Belum Ada Tabel Notifikasi In-App di Database Production:**
   - Migrasi `019_email_notification_system.sql` hanya berisi antrean & log email SMTP (`email_notification_*`), bukan notifikasi in-app.
   - `useNotificationCenter.ts` (`src/components/notification/useNotificationCenter.ts`) saat ini menyintesis notifikasi **100% di sisi client** dari `tickets`, `ticketMessages`, `offlineSync`, dan `auditLogs`, serta hanya menyimpan status baca/hapus di `localStorage`.
   - `canRoleNavigateToTab` (`useNotificationCenter.ts:90`) membatasi tab tujuan klik notifikasi per role.
2. **Arsitektur Realtime pada Vercel Serverless (`server.ts:20797` & `server.ts:24282`):**
   - `GET /api/supabase/realtime/stream` mendeteksi `isServerlessRuntime()`: di Vercel serverless, koneksi SSE langsung ditutup dengan directive `SERVERLESS_DELTA_MODE` (`delta_polling` tiap `10.000ms` via `GET /api/sync/delta` di `src/context/AppContext.tsx:2457`). Pada server persisten, `broadcastSupabaseChange` (`backendRealtimeBus`) + `startSupabasePostgresRealtimeBridge` mendorong event SSE.
   - **Implikasi:** Notifikasi pengajuan/approval/penolakan libur/izin/cuti **wajib disimpan persisten di tabel PostgreSQL** (mis. `staff_notifications`) dan disinkronkan melalui endpoint API + `delta_polling` / SSE (`broadcastSupabaseChange`) agar andal lintas perangkat di produksi Vercel.

#### D. Audit Log
- `public.audit_logs` bersifat *append-only* (`morajaws_reject_audit_mutation` di `migrations/001`).
- Mutasi kritis wajib memakai `await logServerAuditAsync(..., { level: 'critical' })` (`server.ts:1750`) sebelum response sukses dikirim (`MORAJAWS_PROJECT_RULES.md` §H).
- Pembacaan audit log dilindungi `requireAuditLogViewer` (`server.ts:2734`, khusus `super_admin`) pada `/api/supabase/audit-logs` & `/api/audit-logs`.

#### E. Navigasi, Sidebar & Bottom Navigation
- `src/utils/uiLayoutHelpers.ts:292`, `src/utils/navigationDocSanitizer.ts:29`, `src/services/navigationService.ts:12`, `src/components/layout/Sidebar.tsx:335`, `src/context/NavigationContext.tsx:420`, `src/App.tsx:482,670,715`, dan `server.ts:2893` **secara eksplisit memfilter/menolak menu ID `'schedule'` dan `'schedule_calendar'`** sebagai ID usang yang sudah dihapus.
  - **Aturan Penting:** Fitur baru **TIDAK BOLEH** memakai ID `'schedule'` atau `'schedule_calendar'`. Gunakan ID baru yang bersih (mis. `'staff_leave_schedule'`, `'my_leave'`, `'my_profile'`).
- Sidebar non-installer dikelompokkan ke 5 grup akordeon tetap via `ITEM_TO_WORKSPACE_MAP` (`uiLayoutHelpers.ts:231–279`), dikelola lewat `NavigationManagementView.tsx` dan `DEFAULT_NAVIGATION_CONFIG` (`src/constants/defaultNavigationConfig.ts`), serta disaring oleh `canAccessMenuId` (`Sidebar.tsx:223–250`), `TAB_TITLES` (`Header.tsx`), dan `renderContent()` (`App.tsx`).
- **Kendala Wajib Installer (`MORAJAWS_PROJECT_RULES.md` §G):**
  - Installer **tidak memiliki sidebar**.
  - `InstallerBottomNav.tsx` memiliki tepat **4 tab tetap**: `installer_dashboard`, `installer_tasks`, `installer_whatsapp`, `installer_chat`.
  - `LeaderBottomNav.tsx` memiliki tepat **5 tab tetap**: `progress_dashboard`, `wo_assignment`, `reassign_wo`, `contractor_recap`, `monitoring_maps`.
  - Karena itu, akses **Profil Saya** & **Izin/Cuti/Jadwal Saya** untuk Installer (dan akses cepat semua role) paling tepat ditempatkan pada **Header User Dropdown (`Header.tsx`)** dan **Sidebar Profile Card (`SidebarUserProfile.tsx`)** serta menu Sidebar khusus untuk `super_admin`/`leader`/`dispatch`, **tanpa menambah tab baru di `InstallerBottomNav` maupun `LeaderBottomNav`**.

#### F. Penugasan & Reassign Work Order
- Endpoint `/api/work-orders/:id/assign`, `/api/tickets/:id/assign`, `/api/work-orders/:id/reassign`, `/api/tickets/:id/reassign`, `/api/tickets/bulk-reassign` (`server.ts:21826–22120, 23190–23320`) diproteksi `requireLeaderOrAdminForAssignment` (`server.ts:3573`, khusus `leader`) dan dieksekusi oleh `assignTicketInSupabase` / `reassignTicketInSupabase` (`server/supabaseAdapter.ts:6636, 7298`).
- `LeaderPortal.tsx` juga menampilkan daftar installer saat assignment. Integrasi dengan jadwal libur/izin/cuti dibutuhkan di sini agar status installer (sedang libur/izin/cuti pada `appointmentDate` WO) terlihat dan tervalidasi di backend.

---

### 2.2 Audit Permission `manage_leader_schedule` (Item 1.2)
Berdasarkan `grep` di seluruh `server.ts`, `server/`, `src/`, dan `migrations/`:
- `manage_leader_schedule` ditambahkan pada `migrations/017_consolidate_roles_to_super_admin.sql:31` dan tercantum di `DEFAULT_ROLE_PERMISSIONS` (`server.ts:2780, 2800`) untuk `super_admin` dan `dispatch` (tidak diberikan ke `leader` secara default).
- **Pemakaian aktual saat ini:** Hanya dipakai untuk **Reschedule Overdue Work Order** pada:
  - `server.ts:6647, 6662`
  - `src/components/tickets/OverdueWorkOrdersView.tsx:178, 181`
  - `src/context/AppContext.tsx:8365, 8377`
  - `server/installerTodayOverdueReschedule.test.ts:375`
- **Kesimpulan:** Belum ada logika penjadwalan libur/izin/cuti staff sama sekali. Permission `manage_leader_schedule` **tidak boleh dialihfungsikan** agar workflow Overdue WO tidak rusak; fitur baru harus menggunakan permission terpisah (mis. `manage_staff_leave`, `approve_staff_leave`, `request_staff_leave`) serta tabel kebijakan role (`leave_role_policies`).

---

### 2.3 Audit Middleware & Scoping Contractor/Area Leader (Item 1.3)
- `requireAuth` (`server.ts:2694`): Memvalidasi token/sesi dan memuat `req.user` + `req.session` serta cek `MUST_CHANGE_PASSWORD_EXEMPT_PATHS` (`server.ts:4148`).
- `requireSuperAdmin` (`server.ts:2719`): Membatasi akses hanya `req.user.role === 'super_admin'`.
- `requireDynamicPermission` / `hasDynamicPermission` (`server.ts:3030+`): Memeriksa permission dinamis dari `app_settings.role_permissions` & tabel `roles`.
- `requireLeaderOrAdminForAssignment` (`server.ts:3573`): Membatasi assignment/reassign WO hanya untuk role `leader`.
- **Scoping Leader terhadap Installer:**
  - `isLeaderAllowedToManageInstaller(leader, installer)` (`server.ts:402`) dan `isInstallerWithinActorScope(actor, installer)` (`server/staffAttendanceService.ts:1473`), menggunakan helper kanonis `doesContractorScopeMatch` dan `isAreaMatch` (`server/appFlowHelpers.ts:42, 60`).
  - **Fail-closed:** Jika `leader` tidak memiliki `contractor`/`contractorId`, pencocokan gagal (`false`). Jika kedua pihak memiliki `area`, wajib cocok dengan `isAreaMatch`.
  - Pola scoping yang sama akan dipakai ulang pada service pengajuan/penjadwalan/approval libur installer oleh Leader.

---

### 2.4 Audit Halaman Profil & Entry Point UI (Item 1.4)
- **Belum ada halaman/komponen Profil Saya** (`ProfileView` / `EditProfileModal`).
- `SidebarUserProfile.tsx` (173 baris, tampil untuk `super_admin`, `dispatch`, `leader` — bukan `installer`): hanya menampilkan kartu info statis + tombol `Password` (`ChangePasswordModal`), `Sesi` (`super_admin`), dan `Keluar`.
- `Header.tsx`:
  - Dropdown Installer (`Header.tsx:313–400`): hanya berisi info akun + `Sync Cloud Sekarang` + `Ganti Password` + `Keluar / Logout dari Sistem`.
  - Dropdown Non-Installer (`Header.tsx:702–796`): hanya berisi `Manajemen Akun & Pengguna` (khusus `super_admin`) + `Ganti Password` + `Keluar / Logout dari Sistem`.
- **Rancangan Entry Point (Mempertahankan UI Night Mode & Bottom Nav):**
  - Tambahkan aksi **"Profil Saya"** dan **"Jadwal & Izin / Cuti"** pada dropdown avatar `Header.tsx` (berlaku untuk semua role termasuk `installer`) serta jadikan kartu user di `SidebarUserProfile.tsx` dapat diklik menuju Profil/Jadwal Saya.
  - Untuk `installer`, tampilan Profil & Jadwal/Ajukan Izin dibuka melalui view/modal khusus yang terhubung ke tab aman tanpa mengubah 4 tab `InstallerBottomNav`.
  - Untuk `super_admin`, `leader`, dan `dispatch`, selain entry point profil, tambahkan menu terkelola (atau tab di Management) untuk mengelola jadwal libur & persetujuan izin/cuti sesuai wewenang role.

---

### 2.5 Audit Tabel `public.users` & Sinkronisasi Auth (Item 1.5)
- **Struktur `public.users`** (`migrations/001:141–189` & `migrations/006:19–37`):
  - Kolom relevan: `id`, `name`, `username` (`uq_users_username_lower`), `email` (`uq_users_email_normalized`), `alt_email`, `phone`, `role` (`REFERENCES roles(code)`), `role_id`, `contractor_id`, `contractor`, `area`, `cluster_name`, `active`, `account_status`, `must_change_password`, `session_version`, `password_hash`, `is_archived`, `is_deleted`, `payload`.
- **Temuan Penting Sinkronisasi Auth:**
  - Berbeda dengan asumsi lama di `migrations/001`/`005`, `server/supabaseAuthAdapter.ts:9–14`, `server/customAuthService.ts:33–41`, dan `migrations/020_enterprise_import_architecture.sql:7–9` menegaskan bahwa **ketergantungan pada Supabase Auth (`auth.users`) sudah dihapus dan kolom `public.users.auth_user_id` tidak ada di skema produksi aktif**.
  - Autentikasi produksi berjalan di atas **MoraJaws Custom Auth** (`public.users` + `public.auth_sessions` + `public.refresh_tokens`) dengan validasi `session_version`.
  - `updateUserInSupabase` (`server/supabaseAdapter.ts:1362–1374`) meng-increment `session_version` saat `active`, `role`, `contractor`, `area`, atau `passwordHash` berubah; sedangkan perubahan `name`, `phone`, atau `email` belum otomatis memancarkan event realtime update profil ke sesi lain atau menandai ulang metadata sesi di memory (`SERVER_SESSIONS` / `auth_sessions`).

---

## 3. Rencana Implementasi Arsitektural (Ringkasan Fase 2–5)

1. **Fase 2 — Migrasi SQL (Draft di `migrations/026_*.sql`, TIDAK dieksekusi tanpa izin):**
   - `staff_leave_role_policies`: tabel konfigurasi role mana yang dapat menjadi `approver` dan/atau `schedulable_target` (bukan hardcode, tetap menghormati matriks awal untuk `super_admin`, `dispatch`, `leader`, `installer`, serta role baru di `public.roles`).
   - `staff_work_schedules` (atau `staff_day_off_schedules`): jadwal libur rutin / off-day / shift per staff per tanggal `DATE` (`Asia/Jakarta`), unik per `(user_id, schedule_date)` untuk entri aktif.
   - `staff_leave_requests`: pengajuan `LIBUR` / `IZIN` / `CUTI` / `SAKIT` dengan `start_date`, `end_date`, `leave_type`, `reason`, `status` (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`), `approver_id`, `approved_at`, `rejection_reason`, snapshot `contractor_id`/`contractor`/`area`.
   - `staff_leave_daily_overrides` atau view/materialized daily status: resolusi status harian staff pada rentang tanggal disetujui (menghindari duplikasi/overlap tanggal disetujui via constraint/trigger atau transaksi atomik).
   - `staff_notifications`: tabel notifikasi in-app persisten per user (`user_id`, `type`, `title`, `message`, `target_tab`, `entity_type`, `entity_id`, `is_read`, `read_at`, `created_at`).
   - Penambahan kolom opsional profil di `public.users` bila perlu (mis. `avatar_url`/`bio`/`emergency_contact` — cek kebutuhan pemilik).

2. **Fase 3 — Backend Express Services & API Routes:**
   - `server/staffLeaveService.ts`: validasi tanggal WIB, deteksi bentrok tanggal, matriks kewenangan berbasis `staff_leave_role_policies` + `isLeaderAllowedToManageInstaller`, auto-audit untuk `super_admin`, notifikasi `staff_notifications`, serta `await logServerAuditAsync(..., { level: 'critical' })`.
   - Endpoint self-service profil `GET/PUT /api/profile` (atau `PUT /api/auth/me`) dengan validasi input ketat, cek duplikasi email/username, dan sinkronisasi sesi.
   - Integrasi ke `staffAttendanceService.ts` (`GET /api/attendance/today`, `getInstallerAttendanceMonitoringData`, `getSuperadminStaffMonitoringData`) dan `assignTicketInSupabase` / `reassignTicketInSupabase`.
   - Integrasi `staff_notifications` ke SSE `broadcastSupabaseChange` dan `/api/sync/delta`.

3. **Fase 4 & 5 — Frontend UI/UX & Pengujian:**
   - Halaman/Panel **Profil Saya** (akses dari `Header` semua role & `SidebarUserProfile`).
   - Modul **Jadwal Libur, Izin & Cuti** (pengajuan mandiri, kalender/daftar jadwal, panel approval `leader` ter-scope & `super_admin` global, serta tab konfigurasi role jadwal untuk `super_admin`).
   - Notifikasi real-time via `useNotificationCenter.ts` yang membaca `staff_notifications` dari backend.
   - Verifikasi `lint`, `build`, dan test integrasi backend/scoping tanpa menyentuh data production atau 3 WO terlindungi.

---

## 4. Daftar File yang Direncanakan Diubah / Dibuat (Untuk Fase 2–5)

### File Baru (Rencana)
- `migrations/026_staff_leave_and_schedule_system.sql`
- `server/staffLeaveService.ts`
- `src/types/leave.ts`
- `src/services/staffLeaveService.ts`
- `src/components/profile/UserProfileModal.tsx` (atau `UserProfileView.tsx`)
- `src/components/leave/StaffLeaveScheduleView.tsx`
- `src/components/leave/MyLeaveSchedulePanel.tsx`
- `server/staffLeaveService.test.ts` (unit/integration test terisolasi)

### File Eksisting yang Akan Dimodifikasi (Rencana Minimal)
- **Backend:** `server.ts`, `server/staffAttendanceService.ts`, `server/supabaseAdapter.ts`
- **Frontend Shared/State:** `src/types/index.ts`, `src/constants/defaultNavigationConfig.ts`, `src/utils/uiLayoutHelpers.ts`, `src/context/AppContext.tsx`, `src/components/notification/useNotificationCenter.ts`
- **Frontend UI:** `src/components/layout/Header.tsx`, `src/components/layout/Sidebar.tsx`, `src/components/layout/sidebar/SidebarUserProfile.tsx`, `src/components/users/ManagementRoleView.tsx` (atau tab kebijakan role di view jadwal), `src/components/users/InstallerAttendanceTab.tsx`, `src/components/attendance/StaffAttendanceMonitoringView.tsx`, `src/components/portals/LeaderPortal.tsx`, `src/App.tsx`

---

## 5. Risiko & Mitigasi yang Teridentifikasi
1. **Vercel Serverless & SSE:** SSE tidak persisten di Vercel (`SERVERLESS_DELTA_MODE`). **Mitigasi:** Simpan notifikasi di tabel `staff_notifications` Postgres dan sertakan delta notifikasi di `/api/sync/delta` (atau endpoint polling ringan) selain emit SSE.
2. **Bentrok Penugasan WO saat Installer Libur/Izin/Cuti:** WO bisa terlanjur di-assign ke installer yang sedang tidak masuk. **Mitigasi:** Tampilkan badge status libur/izin/cuti di daftar installer `LeaderPortal` & validasi di backend `assignTicketInSupabase`/`reassignTicketInSupabase`.
3. **Deadlock Attendance Gate di Login:** `StaffAttendanceDialog` memblokir portal bila `hasCheckedInToday === false`. **Mitigasi:** Pada hari WIB di mana staff memiliki jadwal `LIBUR` atau `IZIN`/`CUTI`/`SAKIT` yang berstatus `APPROVED`, `GET /api/attendance/today` menandai status hari tersebut agar staff tidak terjebak check-in selfie saat ingin mengakses profil/status izin (perlu konfirmasi aturan bisnis).
4. **Menu ID Sanitasi:** ID `'schedule'` & `'schedule_calendar'` dibuang otomatis oleh `navigationDocSanitizer.ts` & `Sidebar.tsx`. **Mitigasi:** Gunakan ID menu baru (mis. `'staff_leave_schedule'`).
5. **Custom Auth vs Supabase `auth.users`:** Produksi memakai MoraJaws Custom Auth (`public.users`). Perubahan profil mandiri tidak memanggil Supabase Auth Admin API karena `auth_user_id` tidak ada di skema aktif; cukup update `public.users` + refresh session state & audit log.
6. **Lintas Hari & Overlap Pengajuan:** Zona UTC vs WIB bisa menggeser tanggal `1 hari`. **Mitigasi:** Seluruh kolom tanggal jadwal/cuti bertipe `DATE` murni (tanpa `timestamptz`) dan dihitung memakai `getJakartaDateWib`. Validasi overlap dilakukan secara atomik di server/DB.

---

## 6. Pertanyaan Konfirmasi untuk Pemilik Proyek (Sebelum Masuk Fase 2)
Mohon konfirmasi 5 poin berikut agar desain migrasi SQL di Fase 2 tepat sasaran:
1. **Matriks Kewenangan & `super_admin`:** Apakah matriks awal disetujui:
   - `installer` → diatur/di-approve `leader` (terbatas kontraktor & area) + override `super_admin`;
   - `leader`, `dispatch`, dan role non-installer lain → diatur/di-approve `super_admin`;
   - `super_admin` → auto-approve (dicatat di `audit_logs`);
   - serta konfigurasi role penjadwalan dinamis disimpan di tabel `staff_leave_role_policies` yang dikelola `super_admin`?
2. **Edit Profil Mandiri (`Profile`):** Kolom apa saja yang boleh diubah sendiri oleh staff pada halaman Profil (misalnya hanya `name`, `phone`, `email`, atau juga `username`)? Rekomendasi keamanan: `username`, `role`, `contractor`, `area`, dan `active` tetap *read-only* bagi non-super_admin agar tidak merusak jejak audit & login identifier; `name`, `phone`, `email` boleh diubah dengan validasi keunikan email.
3. **Perilaku Attendance Check-in saat Libur / Izin / Cuti / Sakit:** Jika staff memiliki jadwal `LIBUR` atau pengajuan `IZIN`/`CUTI`/`SAKIT` yang `APPROVED` pada hari WIB berjalan:
   - Apakah attendance gate login **dibebaskan** (atau diberi status `IZIN`/`LIBUR`/`CUTI` dengan opsi tetap bisa melihat aplikasi/profil tanpa wajib selfie check-in), atau tetap diblokir kecuali untuk membuka modal profil/cuti?
   - Selain itu, apakah `leader` yang menggantikan/menginput jadwal libur langsung (bukan pengajuan dari installer) berstatus langsung `APPROVED`?
4. **Perilaku Assignment WO saat Installer Libur/Izin/Cuti:** Jika installer sedang `LIBUR` / `IZIN` / `CUTI` / `SAKIT` yang `APPROVED` pada tanggal `appointmentDate` WO:
   - Apakah sistem harus **menolak keras (strict block `409`)** penugasan/reassign ke installer tersebut, atau **menampilkan peringatan + mengizinkan override** oleh Leader?
5. **Ruang Lingkup Role Tambahan:** Apakah tabel `public.roles` diizinkan ditambah role baru lewat UI Role Management, atau cukup memanfaatkan role yang ada di `public.roles` (`super_admin`, `dispatch`, `leader`, `installer`, `management_data`, `it_support`) untuk dipetakan di tabel kebijakan jadwal?
