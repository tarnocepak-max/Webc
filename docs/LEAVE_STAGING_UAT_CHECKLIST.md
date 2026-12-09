# MoraJaws — Staging Migration & UAT Checklist (`026_staff_leave_and_schedule_system`)

Dokumen ini menjadi panduan eksekusi **Migrasi 026 di environment STAGING** serta daftar skenario **User Acceptance Testing (UAT)** end-to-end (UI → Express API → PostgreSQL/Supabase) sebelum persetujuan produksi.

> **Status Tata Kelola Saat Ini:**
> File `migrations/026_staff_leave_and_schedule_system.sql` **BELUM** dieksekusi di produksi dan **TIDAK** didaftarkan pada `FORWARD_MIGRATIONS` di `server/migrationRunner.ts` sampai seluruh tahap STAGING & UAT dinyatakan lulus.

---

## Bagian 1 — Urutan Eksekusi Migrasi `026` di STAGING

Pastikan target koneksi adalah database **STAGING** (bukan produksi) dan ambil backup/snapshot terlebih dahulu sebelum menjalankan DDL.

### 1.0 Persiapan & Backup Staging
- [ ] Ambil snapshot / `pg_dump` database Staging sebelum migrasi:
  ```bash
  pg_dump "$STAGING_DATABASE_URL" -Fc -f "backup_staging_pre_026_$(date +%Y%m%d_%H%M%S).dump"
  ```
- [ ] Pastikan aplikasi Staging berjalan dalam mode Supabase/PostgreSQL (`DATABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` aktif, bukan mode JSON lokal).

### 1.1 Preflight Verify (100% Read-Only)
Jalankan pemeriksaan prasyarat skema dan integritas data awal:
```bash
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/026_preflight_verify.sql
```
Checklist pemeriksaan hasil Preflight:
- [ ] Tabel inti (`public.users`, `public.roles`, `public.app_settings`, `public.work_orders`, `public.staff_attendance`, `public.assignment_history`) terdeteksi lengkap.
- [ ] Kolom `users.session_version` dan unique index `users` (`uq_users_username_lower`, `uq_users_username_normalized`, `uq_users_email_normalized`) ada dan `indisvalid = TRUE`.
- [ ] Nilai `active_dup_groups` untuk `username` maupun `email` bernilai **0** (tidak ada duplikat akun aktif case-insensitive).
- [ ] Catat snapshot checksum MD5 baris baseline (`users`, `roles`, `work_orders`, `assignment_history`) untuk dibandingkan setelah migrasi/rollback.

### 1.2 Eksekusi Migrasi Forward (`026`)
Jalankan skrip migrasi utama dalam satu sesi `psql` dengan `ON_ERROR_STOP=1`:
```bash
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/026_staff_leave_and_schedule_system.sql
```
- [ ] Eksekusi selesai tanpa error SQL (`COMMIT` berhasil).
- [ ] Jalankan reload schema PostgREST jika diperlukan (`NOTIFY pgrst, 'reload schema';` sudah tercantum di skrip).

### 1.3 Post-Migration Verify (100% Read-Only)
Jalankan verifikasi pasca-migrasi:
```bash
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/026_postmigration_verify.sql
```
Checklist pemeriksaan hasil Post-Verify:
- [ ] Seluruh item pada **Section A (PASS/FAIL Summary)** berstatus **`PASS`**:
  - 7 tabel baru terbentuk (`staff_leave_role_policies`, `staff_leave_quotas`, `staff_leave_schedule_rules`, `staff_national_holidays`, `staff_leave_requests`, `staff_work_schedules`, `staff_notifications`) dengan RLS aktif.
  - Kolom tambahan `assignment_history` (`leave_override`, `leave_override_reason`, `leave_schedule_id` + constraint check alasan min. 5 karakter saat override) & `users` (`profile_updated_at`, `username_changed_at`) tersedia.
  - 5 fungsi SQL (`morajaws_staff_scope_matches`, `morajaws_is_cuti_day_deductible`, `morajaws_approve_staff_leave_tx`, `morajaws_create_direct_staff_schedule_tx`, `morajaws_cancel_staff_leave_tx`) berstatus `SECURITY DEFINER` dengan pinned `search_path = public, pg_temp`.
  - Nol grant untuk `PUBLIC`, `anon`, dan `authenticated` pada tabel/fungsi baru (eksklusif `service_role`).
  - Seluruh index & partial unique index valid (`indisvalid = TRUE`).
  - Permission additive (`request_staff_leave`, `manage_staff_leave`, `approve_staff_leave`, `manage_leave_policies`) terpasang tanpa menghapus atau mengubah `manage_leader_schedule`.
- [ ] Nilai MD5 baseline pada data lama identik dengan hasil Preflight.

### 1.4 Uji Rollback di Staging (`026_rollback.sql`)
Uji kesiapan rollback di Staging sebelum menguji UAT aplikasi:
1. Jalankan rollback:
   ```bash
   psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/026_rollback.sql
   ```
2. Verifikasi pasca-rollback:
   - [ ] 7 tabel `staff_leave_*` / `staff_work_schedules` / `staff_national_holidays` / `staff_notifications` serta 5 fungsi `morajaws_*leave*` / `morajaws_is_cuti_day_deductible` / `morajaws_staff_scope_matches` terhapus bersih.
   - [ ] Kolom `users.session_version`, unique index `users`, permission `manage_leader_schedule`, serta data `work_orders`, `staff_attendance`, dan `assignment_history` lama **tetap utuh**.
3. Terapkan kembali migrasi `026` di Staging dan jalankan ulang `026_postmigration_verify.sql` sebelum memulai UAT fungsional di bawah:
   ```bash
   psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/026_staff_leave_and_schedule_system.sql
   psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/026_postmigration_verify.sql
   ```

---

## Bagian 2 — Skenario Uji Manual UAT per Role (Staging)

Gunakan akun uji terpisah di Staging untuk setiap role (`installer` Mitra A Area Selatan, `installer` Mitra B Area Utara, `leader` Mitra A Area Selatan, `dispatch`, dan `super_admin`).

### Skenario 1 — Installer: Pengajuan `CUTI`, `IZIN`, `SAKIT` & Batalkan `PENDING`
**Aktor:** `installer` (Mitra A)
1. Login sebagai `installer`; pastikan tampilan tetap tanpa sidebar dengan 4 tab bottom navigation.
2. Buka dropdown avatar di Header → klik **Profil Saya** → pilih tab **Cuti & Izin Saya**.
3. Uji pratinjau pengajuan **`CUTI`** (mis. rentang 3 hari yang mencakup 1 hari libur nasional atau 1 jadwal `LIBUR` hasil auto-publish `source='auto'`):
   - [ ] Pratinjau menampilkan jumlah hari potong kuota yang mengecualikan hari libur nasional (`deduct_annual_quota = false`) serta baris `APPROVED` `source='auto'` (tanpa rumus rotasi indeks pool).
4. Submit pengajuan **`CUTI`**, lalu submit pengajuan **`IZIN`** dan **`SAKIT`** pada tanggal berbeda:
   - [ ] Ketiga pengajuan muncul di riwayat berstatus `PENDING`.
   - [ ] `IZIN` dan `SAKIT` menampilkan pemotongan kuota `0 hari`; `CUTI` belum memotong kuota final sebelum di-approve (atau kuota tetap konsisten sesuai rule).
5. Klik **Batalkan** pada salah satu pengajuan yang masih berstatus `PENDING`:
   - [ ] Status berubah menjadi `CANCELLED`; refresh browser dan pastikan status persisten di DB.

### Skenario 2 — Leader: Approve Dalam Scope & Penolakan Di Luar Scope
**Aktor:** `leader` (Mitra A, Area Selatan)
1. Login sebagai `leader`; pastikan bottom navigation tetap 5 tab dan menu **`Cuti & Jadwal Staf`** (`staff_leave_schedule`) muncul di sidebar.
2. Buka **Cuti & Jadwal Staf** → tab **Antrean Persetujuan**:
   - [ ] Pengajuan installer Mitra A (Area Selatan) terlihat.
   - [ ] Pengajuan installer Mitra B / area lain **tidak** dapat disetujui oleh Leader ini.
3. Setujui pengajuan `CUTI` milik installer Mitra A yang sebagian harinya bertumpukan dengan jadwal `LIBUR` (`source='auto'`) masa depan:
   - [ ] Approval berhasil (tidak gagal `SCHEDULE_DATE_CONFLICT`).
   - [ ] Baris `auto` pada tanggal yang bertumpukan berubah menjadi `SUPERSEDED`, kuota `CUTI` hanya terpotong sesuai hari non-auto non-holiday, dan kalender tim menampilkan `CUTI`.
4. Uji batalkan pengajuan `CUTI` yang sudah `APPROVED` tersebut (atau direct schedule masa depan):
   - [ ] Kuota cuti dikembalikan (`used_days` berkurang) dan baris `auto` masa depan yang sebelumnya `SUPERSEDED` otomatis pulih menjadi `APPROVED`.
5. Uji penolakan scope via API / inspeksi jaringan menggunakan ID pengajuan installer Mitra B:
   - [ ] Server merespons HTTP **`403 OUT_OF_APPROVER_SCOPE`** dan data di DB tidak berubah.

### Skenario 3 — Superadmin: Approval Lintas Role (`dispatch`, `leader`) & Konfigurasi Kebijakan
**Aktor:** `super_admin`
1. Pastikan user `dispatch` dan `leader` mengajukan `CUTI`/`IZIN` melalui **Profil Saya → Cuti & Izin Saya**.
2. Login sebagai `super_admin`, buka menu **Cuti & Jadwal Staf**:
   - [ ] Antrean persetujuan menampilkan pengajuan `dispatch`, `leader`, maupun `installer` lintas contractor/area.
   - [ ] Superadmin dapat menyetujui/menolak pengajuan `dispatch` dan `leader`.
3. Uji tab **Kebijakan Role**, **Jatah Cuti**, **Aturan Jadwal Otomatis**, dan **Hari Libur Nasional**:
   - [ ] Perubahan kebijakan role, penyesuaian jatah cuti (`adjustment_days`), penambahan aturan jadwal otomatis, serta pembuatan hari libur nasional (`deduct_annual_quota = false`) tersimpan di PostgreSQL dan bertahan setelah refresh.

### Skenario 4 — Auto-Generate Preview lalu Publish Jadwal Libur
**Aktor:** `leader` (dalam scope) dan/atau `super_admin`
1. Buka **Cuti & Jadwal Staf** → tab **Jadwal Langsung & Auto-Generate**.
2. Pilih rentang tanggal (mis. 7–14 hari ke depan) dan klik **Preview Jadwal Otomatis**:
   - [ ] Daftar kandidat jadwal `LIBUR` ditampilkan dengan informasi `poolKey`, jumlah aktif vs libur, dan peringatan guard coverage (`MIN_ACTIVE_STAFF_GUARD` / `MAX_CONCURRENT_OFF_GUARD` / libur nasional dilewati) bila berlaku.
   - [ ] Belum ada baris baru di `staff_work_schedules` sebelum tombol Publish ditekan.
3. Klik **Publish Jadwal Terpilih**:
   - [ ] Jadwal `LIBUR` tersimpan sebagai `APPROVED` dengan `source = 'auto'`.
   - [ ] Indikator coverage pada tab **Kalender Libur** langsung ter-update sesuai hasil publish.

### Skenario 5 — Ubah Profil Mandiri (`name`, `phone`, `email`, `username`) & Keamanan Sandi
**Aktor:** Semua role (uji minimal `installer` & `leader`)
1. Buka **Profil Saya** → tab **Akun**.
2. Ubah `name`, `phone`, `email`, dan `username`, masukkan kata sandi saat ini yang **salah** → klik Simpan:
   - [ ] Ditolak HTTP `401 INVALID_CURRENT_PASSWORD` dengan pesan Bahasa Indonesia; data tidak berubah.
3. Masukkan kata sandi saat ini yang **benar** → klik Simpan:
   - [ ] Berhasil disimpan; token/sesi dirotasi otomatis tanpa error auth di request berikutnya; reload halaman dan pastikan profil baru tetap tampil.
   - [ ] Login ulang memakai `username` baru dan kata sandi tetap berjalan normal.
4. Pindah ke tab **Keamanan** → klik tombol ubah sandi (`ChangePasswordModal`):
   - [ ] Modal sandi eksisting terbuka dan pergantian sandi berfungsi normal.

### Skenario 6 — Check-In Absensi Harian (`/api/attendance/today`) Saat Libur / Cuti / Libur Nasional
**Aktor:** `installer` (atau role wajib absensi yang memiliki jadwal `APPROVED` hari ini / hari libur nasional aktif)
1. Pastikan akun uji memiliki jadwal `LIBUR` / `CUTI` / `IZIN` / `SAKIT` berstatus `APPROVED` pada tanggal hari ini (WIB), atau tanggal hari ini ditandai sebagai Hari Libur Nasional aktif.
2. Login dengan akun tersebut setelah logout / sesi baru:
   - [ ] `StaffAttendanceDialog` terbuka menampilkan status libur/cuti/izin/sakit/libur nasional beserta alasannya (tanpa memaksa inisialisasi kamera/GPS check-in).
   - [ ] Klik **Masuk ke Portal**: pengguna langsung masuk ke portal operasional normal; refresh halaman pada sesi yang sama tidak memblokir ulang.
3. Verifikasi pula user tanpa jadwal libur pada hari yang sama masih wajib check-in kamera + GPS seperti biasa.

### Skenario 7 — Assign/Reassign WO ke Installer Sedang Libur (`409`) & Override Superadmin
**Aktor A:** `leader` | **Aktor B:** `super_admin`
**Prasyarat:** Installer X memiliki jadwal `APPROVED` (`LIBUR`/`CUTI`/`IZIN`/`SAKIT`) pada tanggal appointment WO uji.
1. Login sebagai **`leader`**, coba assign / bulk-assign / reassign (di `LeaderPortal`, `StitchLeaderCommandHub`, `OverdueWorkOrdersView`, maupun `TicketDetailModal`) ke Installer X pada tanggal tersebut:
   - [ ] Server menolak dengan HTTP **`409 INSTALLER_ON_LEAVE`**.
   - [ ] Muncul `LeaveOverrideConfirmModal` yang menjelaskan nama teknisi, status libur, dan tanggal WO, hanya menyediakan tombol **Pilih Teknisi Lain** (tanpa textarea maupun tombol override).
2. Login sebagai **`super_admin`**, lakukan aksi assign / reassign yang sama ke Installer X:
   - [ ] Muncul `LeaveOverrideConfirmModal` dengan panel **Override Superadmin**.
   - [ ] Input alasan `< 5` karakter (mis. `"tes"` atau spasi): tombol **Override & Tetap Tugaskan** tetap nonaktif / validasi menolak.
   - [ ] Input alasan `>= 5` karakter (mis. `"Piket darurat gangguan prioritas area selatan"`) lalu submit:
     - [ ] Assign/Reassign berhasil; `assignment_history` mencatat `leave_override = true` dan `leave_override_reason` di database.

### Skenario 8 — Notifikasi Masuk & Sinkronisasi Status Baca Server (`staff_notifications`)
**Aktor:** `installer` & `leader` / `super_admin`
1. Saat `installer` mengirim pengajuan baru, cek ikon lonceng notifikasi di akun `leader` (dalam scope) dan/atau `super_admin`:
   - [ ] Notifikasi baru muncul pada kategori **Cuti & Jadwal** (`leave_schedule`) dengan status belum dibaca (badge unread bertambah).
   - [ ] Klik notifikasi mengarahkan ke tab **`staff_leave_schedule`**.
2. Setelah `leader` menyetujui/menolak pengajuan, cek ikon lonceng di akun `installer`:
   - [ ] Notifikasi keputusan muncul; klik notifikasi mengarahkan ke **`my_profile`** sub-tab **Cuti & Izin Saya**.
3. Klik **Tandai Dibaca** atau **Tandai Semua Dibaca**, lalu **reload halaman** (`F5`):
   - [ ] Status `is_read` tetap `true` setelah reload (tersinkron dari tabel `staff_notifications` di Supabase, bukan hanya state lokal browser).
   - [ ] Uji hapus/bersihkan notifikasi yang sudah dibaca → status `is_dismissed = true` bertahan setelah reload.
