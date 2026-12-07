# CLEANUP_AUDIT.md — Audit Dokumentasi, Migrasi & Artefak MoraJaws V6 (Tahap 1)

**Tanggal Audit:** 2026-12-07  
**Mode:** Tahap 1 — Audit Saja (Read-Only terhadap kode aplikasi, skrip, dan migrasi; belum ada file yang dipindahkan, diubah, atau dihapus)  
**Cakupan:** 66 file Markdown (`.md`), 34 file SQL (`migrations/*.sql`), 7 file bukti/audit JSON (`all_endpoints_audit.json` & `scripts/evidence/*.json`), serta konfigurasi `.env.example` dan `package.json`.

---

## Ringkasan Temuan Kritis Sebelum Tahap 2

1. **Status Repositori Git**: Direktori kerja saat ini **bukan repositori Git** (`git status` mengembalikan `fatal: not a git repository`). Karena instruksi Tahap 2 menyebut pemindahan dengan `git mv`, pada Tahap 2 perlu konfirmasi apakah:
   - Memindahkan file dengan `mv` biasa ke `docs/archive/<kategori>/`, **atau**
   - Menginisialisasi repo / menjalankan dari environment yang memiliki `.git` agar `git mv` dapat berjalan.
2. **Keamanan Dokumen (`SUPERADMIN_ACCOUNT_SETUP.md`)**: File `SUPERADMIN_ACCOUNT_SETUP.md` memuat kata sandi awal dalam bentuk teks biasa (*plaintext*). File ini wajib diarsipkan (dan disarankan untuk meredaksi nilai kredensialnya saat pemindahan agar mematuhi kebijakan larangan kredensial di dokumen).
3. **Referensi Kode & `package.json`**: Seluruh 6 file di `scripts/evidence/*.json` dan `all_endpoints_audit.json` **direferensikan langsung** oleh skrip di `package.json` dan `scripts/*.ts` — sehingga **TIDAK BOLEH diarsipkan/dipindahkan**.
4. **Database Live**: File `.env` / `DATABASE_URL` / `SUPABASE_DB_URL` tidak tersedia di workspace ini (hanya `.env.example`). Oleh karena itu, status aktual tabel `public.morajaws_schema_migrations` di database live **NOT VERIFIED** dan hanya diaudit secara statis dari `server/migrationRunner.ts` dan isi `migrations/*.sql`.

---

## Area 1: Dokumen Tidak Konsisten / Usang

Basis kebenaran kode aktual (`src/types/index.ts`, `src/services/authService.ts`, `migrations/017_consolidate_roles_to_super_admin.sql`, `server.ts`, `server/customAuthService.ts`, `src/constants/defaultNavigationConfig.ts`, `src/services/navigationService.ts`):
- **Role aktif resmi (4 role):** `super_admin`, `dispatch`, `leader`, `installer`. Role `management_data` dan `it_support` sudah dilebur ke `super_admin` melalui migrasi `017_consolidate_roles_to_super_admin.sql`.
- **Autentikasi produksi:** MoraJaws Custom Authentication (`server/customAuthService.ts`, tabel `users`, `auth_sessions`, `refresh_tokens`, `login_attempts`), bukan Supabase Auth (`auth.users`) ataupun Firebase Auth.
- **Navigasi aktual (`DEFAULT_NAVIGATION_CONFIG`):** 5 menu mandiri (`dashboard`, `tickets`, `contact_centre`, `overdue_wo`, `verification_desk`) dan 5 kategori akordeon (`work_order_ops`, `contractor_field_ops`, `reports_analytics`, `database_integrity`, `system_admin`). Menu `schedule`, `schedule_calendar`, dan `management_data_portal` telah dihapus (`REMOVED_NAV_MENU_IDS`).

### Tabel Audit Area 1

| File | Alasan | Tindakan yang Diusulkan | Risiko |
|---|---|---|---|
| `README.md` | Masih menggunakan templat bawaan Google AI Studio (menyebut `GEMINI_API_KEY` di `.env.local`, tautan AI Studio generik, tidak menjelaskan MoraJaws V6, Express, Supabase, Vercel, maupun variabel `.env.example`). | **Perbarui** `README.md` di root sesuai draf usulan di bawah (ringkasan proyek, stack, cara menjalankan, struktur folder, daftar env dari `.env.example` tanpa nilai rahasia). | **Rendah** — hanya memperbarui dokumentasi root, tidak menyentuh kode. |
| `docs/SUPABASE_ARCHITECTURE.md` | Menyebut `"RBAC 6-Role Guards"`, `"Matriks 6 Role"`, serta mencantumkan `management_data` (7 permissions) dan `it_support` (6 permissions) sebagai role aktif (baris 19, 71, 84–85). Juga menyebut `"21 public tables"` yang belum mencakup tabel migrasi `015`–`024` (GPS, password reset, kendala, email, import jobs, deletion logs, attendance). | **Perbarui** in-place menjadi dokumen arsitektur aktif 4 role (`super_admin`, `dispatch`, `leader`, `installer`) sesuai `src/services/authService.ts` dan migrasi `017`–`025`. | **Rendah** — tetap berada di `docs/` sebagai acuan aktif yang akurat. |
| `docs/FIRESTORE_TO_POSTGRESQL_MAPPING.md` | Baris 14 menyebut `"daftar 6 role resmi"` dan baris 44 menyebut unduh backup `"khusus super_admin dan management_data"`. Masih menyebut `"21 tabel PostgreSQL"`. | **Perbarui** in-place: ubah referensi 6 role & `management_data` ke 4 role final (`super_admin`), serta beri catatan tabel tambahan dari migrasi `015`–`024`. | **Rendah** — dokumen acuan mapping tetap utuh dan akurat. |
| `docs/DATABASE_SCHEMA_COMPATIBILITY_REPORT.md` | Hanya mengaudit migrasi `001`–`009` dan menyatakan `009` belum dieksekusi oleh runner, padahal kini sudah ada `server/migrationRunner.ts` dan migrasi hingga `025`. | **Perbarui** ringkasan status (menambahkan catatan `server/migrationRunner.ts` dan cakupan migrasi `010`–`025`) atau tandai sebagai laporan kompatibilitas baseline `001`–`009`. | **Rendah** — tidak mengubah skema SQL. |
| `migrations/README.md` | Hanya mendokumentasikan `001_core_morajaws_schema.sql`, mencantumkan 6 kode role (`management_data`, `it_support`), dan mencantumkan contoh kredensial default lama (`12345678`, `datamgmt`) yang sudah usang/tidak aman. | **Perbarui** in-place agar mendokumentasikan urutan kanonik `FORWARD_MIGRATIONS` dari `server/migrationRunner.ts`, 4 role final, dan menghapus contoh password default lama. | **Rendah** — tidak mengubah file `.sql` apa pun. |
| `MORAJAWS_UI_UX_APPFLOW_PRESENTATION.md` | Kontradiksi besar dengan kode aktual: (1) mengklaim **6 role** aktif termasuk `management_data` & `it_support` (baris 3, 20, 23, 62, 70–71, 122–124, 142, 145, 718); (2) menyebut menu `schedule` & `management_data_portal` yang sudah dihapus di `navigationService.ts`; (3) menyebut 7 standalone + 3 accordion vs aktual 5 standalone + 5 accordion (`DEFAULT_NAVIGATION_CONFIG`); (4) wireframe login menyebut `"Diverifikasi via Supabase Auth"` padahal memakai Custom Auth. | **Pilih salah satu saat persetujuan:** (Opsi A — Disarankan) **Arsipkan** ke `docs/archive/architecture/` karena sudah digantikan PRD & kode UI aktual; atau (Opsi B) **Perbarui** seluruh bagian role/navigasi/auth agar selaras dengan 4 role. | **Sedang (jika diedit)** karena file 719 baris dengan diagram Mermaid/ASCII; **Rendah (jika diarsipkan)** karena tidak direferensikan kode. |
| `MORAJAWS_FULL_AUDIT_NEXT_PHASE.md` | Dibuat 2026-11-06 saat Firebase/Firestore masih aktif (`firebase`, `firebase-admin`, `server/firebaseAdmin.ts`), `server.ts` 8.139 baris (kini 25.882 baris), dan role `Management Data` masih disebut. Sepenuhnya usang. | **Arsipkan** ke `docs/archive/audits/`. | **Rendah** — tidak direferensikan kode/skrip. |
| `MORAJAWS_PHASE16A_MIGRATION_PLAN.md` | Rencana draf migrasi yang menargetkan Supabase Auth (`auth.users`) dan draf `006_phase16a_schema_alignment_and_droplists.sql` serta `export_firestore_production_backup.ts` (skrip sudah dihapus saat Firebase removal). | **Arsipkan** ke `docs/archive/plans/`. | **Rendah** — tidak direferensikan kode/skrip. |
| `MORAJAWs_UI_UX_UPDATE_REPORT.md` | Laporan patch historis (penamaan kapitalisasi tidak konsisten `MORAJAWs_`), menyatakan dependensi belum terpasang dan belum menjalankan lint/build. | **Arsipkan** ke `docs/archive/reports/`. | **Rendah** — tidak direferensikan kode/skrip. |
| `SUPERADMIN_ACCOUNT_SETUP.md` | Catatan provisioning historis untuk `007_provision_primary_superadmin.sql`. **Mengandung kata sandi awal plaintext** dan akun pribadi di dokumen markdown. | **Arsipkan** ke `docs/archive/reports/` (disarankan meredaksi nilai password di dalamnya saat Tahap 2 jika diizinkan, agar tidak ada kredensial plaintext di dokumen). | **Sedang** — wajib pastikan tidak melanggar kebijakan larangan penghapusan permanen sambil menghilangkan paparan password plaintext. |
| `walkthrough.md` | Laporan verifikasi keamanan PoC historis (pasca audit bulk-import & Vercel bundle). Tidak direferensikan kode atau `package.json`. | **Arsipkan** ke `docs/archive/reports/`. | **Rendah** — tidak direferensikan kode/skrip. |
| `MORAJAWS_PROJECT_RULES.md` | Dokumen aturan wajib proyek. Masih konsisten (Express -> Supabase, proteksi 3 WO, aturan WO WIB). *Catatan kecil:* bagian B menyebut Firestore/Firebase sebagai arsip transisi, dan bagian F menyebut Supabase Auth sebagai target meski implementasi saat ini memakai Custom Auth di atas Supabase PostgreSQL. | **Pertahankan di root (TIDAK diarsipkan / TIDAK diubah tanpa instruksi eksplisit)**. | **Tinggi jika dipindahkan** — acuan utama proyek. |
| `public/assets/aistudio/PRD___Platform_Dispatch___Work_Order_Lapangan_FTTH_001538d3.md` | PRD aktif yang sudah menyebut **4 role final** (`super_admin`, `dispatch`, `leader`, `installer`) dan migrasi 017. Namun berada di dalam `public/assets/aistudio/`. | **Pertahankan / JANGAN disentuh** karena aturan melarang menyentuh `public/`. *(Catatan opsional untuk Tahap 2 jika diizinkan: salin sebagai `docs/PRD.md` tanpa menghapus sumber di `public/`).* | **Tinggi jika `public/` disentuh** — melanggar batasan area terlarang. |

### Usulan `README.md` Baru (Untuk Persetujuan Tahap 2)

Berikut rancangan isi `README.md` yang sesuai dengan kondisi aktual repository MoraJaws V6 (tanpa secret/nilai `.env`):

```markdown
# MoraJaws V6 — Telecom Work Order & Field Dispatch Management

MoraJaws adalah aplikasi operasional Work Order (WO) dan Field Dispatch FTTH (Fiber To The Home) yang menghubungkan tim pusat (**Super Admin**, **Dispatch**) dengan mitra lapangan (**Leader / Korlap**, **Installer / Teknisi**).

## Arsitektur & Tech Stack

- **Frontend:** React 19, TypeScript 5.7, Vite 6, Tailwind CSS v4, Lucide Icons, Leaflet Maps, ZXing, XLSX
- **Backend Proxy:** Node.js 22.x, Express 4.21 (`server.ts` + `server/*.ts`), Server-Sent Events (SSE) untuk pembaruan realtime, Nodemailer / Resend untuk notifikasi email
- **Database & Storage:** Supabase PostgreSQL (via `server/supabaseAdapter.ts` dengan `service_role` di backend saja) & Supabase Storage (`morajaws-reports`, `staff-attendance-selfies`)
- **Autentikasi:** MoraJaws Custom Authentication (`server/customAuthService.ts`) dengan `bcryptjs`, HttpOnly cookies (`mora_access_token`, `mora_refresh_token`) + Bearer token, rotasi refresh token, `session_version` revocation, dan proteksi brute-force
- **RBAC Final (4 Role):** `super_admin`, `dispatch`, `leader`, `installer`
- **Deployment Target:** Vercel (`vercel.json`, `api/index.js`, `api/_server.mjs` dibundel oleh `scripts/build_vercel_api.mjs`)

## Menjalankan Secara Lokal

**Prasyarat:** Node.js `22.x`

1. Pasang dependensi:
   ```bash
   npm install
   ```
2. Salin `.env.example` menjadi `.env` dan isi variabel lingkungan sesuai environment target (jangan commit `.env`).
3. Jalankan development server (Express + Vite middleware pada port 3000):
   ```bash
   npm run dev
   ```
4. Verifikasi tipe TypeScript & build produksi:
   ```bash
   npm run lint
   npm run build
   ```
5. Menjalankan server produksi:
   ```bash
   npm start
   ```

## Struktur Folder

- `src/` — Aplikasi React SPA (komponen UI per domain, context, services, hooks, types, utils)
- `server/` — Layanan backend modular (Supabase client/adapter/storage, custom auth, attendance, GPS tracking, email notification, import job, `migrationRunner.ts`)
- `server.ts` — Entry point Express server & router API `/api/*`
- `api/` — Entry point Vercel Serverless (`index.js` & bundel `_server.mjs` hasil build)
- `migrations/` — Skrip migrasi SQL PostgreSQL Supabase (`001`–`025`)
- `scripts/` — Skrip audit, build Vercel bundle, dan test integrasi (`scripts/evidence/` untuk bukti uji)
- `tests/` — Unit & integration test suite berbasis `node --test`
- `docs/` — Dokumentasi arsitektur, pemetaan skema, dan arsip laporan historis (`docs/archive/`)
- `public/` — Aset statis publik
- `data/` — Fixture lokal development & arsip backup historis read-only

## Daftar Environment Variables (dari `.env.example`)

> Isi nilai pada `.env` lokal atau secret manager deployment. Jangan pernah menaruh nilai rahasia di repository atau bundle frontend.

- **Runtime & Server:** `APP_ENV`, `APP_BASE_URL`, `HOST`, `DEFAULT_APP_PORT`, `DISABLE_HMR`, `API_ONLY_MODE`, `ALLOW_LOCAL_JSON_MODE`, `ENABLE_SSE_SANDBOX`
- **CORS & Auth Cookies/Redirect:** `CORS_ALLOWED_ORIGINS`, `AUTH_COOKIE_ONLY_MODE`, `AUTH_ALLOWED_REDIRECT_ORIGINS`, `AUTH_RECOVERY_CALLBACK_URL`, `CRON_SECRET`, `SANDBOX_SUPER_ADMIN_EMAILS`
- **Supabase & PostgreSQL:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_URL`, `DATABASE_URL`, `POSTGRES_URL`
- **Supabase Storage:** `SUPABASE_STORAGE_ENABLED`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_ATTENDANCE_BUCKET`
- **Environment Overrides (Dev / Staging / Production):** `DEV_*`, `STAGING_*`, `PRODUCTION_*` (`APP_BASE_URL`, `ALLOWED_REDIRECT_ORIGINS`, `AUTH_RECOVERY_CALLBACK_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `STAGING_SUPABASE_PROJECT_ID`)
- **Email / SMTP / Resend:** `EMAIL_FROM`, `EMAIL_REPLY_TO`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_TEST_ALLOW_SELF_SIGNED`
- **Integrasi Eksternal & Geocoder:** `GEOCODER_PROVIDER`, `GEOCODER_USER_AGENT`, `GOOGLE_CLOUD_PROJECT_ID`, `GOOGLE_OAUTH_ACCESS_TOKEN`, `VITE_GOOGLE_OAUTH_CLIENT_ID`
```

---

## Area 2: Migrasi Bernomor Ganda di `migrations/`

Folder `migrations/` saat ini berisi **34 file `.sql`** dan `README.md`. Runner otomatis di `server/migrationRunner.ts` (`FORWARD_MIGRATIONS`) hanya mengeksekusi **21 file** tertentu secara berurutan ke tabel pelacak `public.morajaws_schema_migrations (filename PRIMARY KEY, checksum, applied_at)`.

### Pemeriksaan Identitas `001` vs `002`
- `migrations/001_core_morajaws_schema.sql`: **26.561 bytes** — MD5: `c291fe4eeadeeb0344ce8c4f5b9041b8`
- `migrations/002_schema_corrections.sql`: **26.561 bytes** — MD5: `c291fe4eeadeeb0344ce8c4f5b9041b8`
- **Hasil `diff -u`:** **100% identik byte-per-byte** (header `002_schema_corrections.sql` bahkan masih bertuliskan `MIGRATION 001 (REVISED)`). Keduanya **tidak** dipakai oleh `server/migrationRunner.ts` karena sudah dikonsolidasikan ke `007_phase16a2_staging_schema_initialization.sql`.

### Tabel Audit Area 2 (Migrasi Bernomor Ganda & Status Runner/DB)

| File | Alasan | Tindakan yang Diusulkan | Risiko |
|---|---|---|---|
| `migrations/001_core_morajaws_schema.sql` & `migrations/002_schema_corrections.sql` | Ukuran sama persis (26.561 B) dan **100% identik** (`c291fe4eeadeeb0344ce8c4f5b9041b8`). Header `002` masih tertulis `MIGRATION 001`. Tidak ada di `FORWARD_MIGRATIONS` (`migrationRunner.ts`), namun `001` masih direferensikan oleh `scripts/test_phase6_rls_security.ts`, `server/supabaseAdapter.ts`, dan `tests/woAssignmentAndInstallerSearch.test.ts`. | **JANGAN hapus/ubah di Tahap 2.** Dokumentasikan di `migrations/README.md` bahwa `001`/`002` adalah skema historis identik yang digantikan oleh `007_phase16a2_staging_schema_initialization.sql`. | **Tinggi jika dihapus** — akan mematahkan referensi dokumentasi & logika tes lama. |
| `migrations/006_custom_authentication_schema.sql` *(pasangan 006)* | **DIPAKAI** oleh `server/migrationRunner.ts` (`FORWARD_MIGRATIONS` urutan #2). Membuat kolom auth di `public.users`, tabel `auth_sessions`, `refresh_tokens`, `login_attempts`. Direferensikan `tests/infraRecoveryVerification.test.ts` & `scripts/test_custom_authentication.ts`. Status DB live: **NOT VERIFIED** (tidak ada `DATABASE_URL` di workspace). | **Pertahankan nama & isi.** Jangan diubah agar checksum & riwayat `morajaws_schema_migrations` di DB tidak rusak. | **Kritis jika di-rename** — `tests/infraRecoveryVerification.test.ts` & DB ledger akan gagal. |
| `migrations/006_phase16a_schema_alignment_and_droplists.sql` *(pasangan 006)* | **TIDAK dipakai** oleh `server/migrationRunner.ts`. Status `DRAFT PROPOSAL` yang masih menggunakan `auth.uid()` dan 6 role (`management_data`, `it_support`). Sebagian index & `report_categories` sudah tercover di `007_phase16a2_staging_schema_initialization.sql`. Status DB live: **NOT APPLIED / NOT VERIFIED**. | **Pertahankan file (jangan hapus)**; tandai sebagai draf historis superseded di `migrations/README.md` (rencana penataan aman: pindahkan ke subfolder `migrations/drafts/` hanya bila disetujui bersama pembaruan dokumentasi). | **Rendah** selama tidak ada di `FORWARD_MIGRATIONS`. |
| `migrations/007_phase16a2_staging_schema_initialization.sql` *(kelompok 007 — #1)* | **DIPAKAI** oleh `server/migrationRunner.ts` (`FORWARD_MIGRATIONS` urutan #1 — dijalankan sebelum `006_custom_authentication_schema.sql`!). Menginisialisasi 19 tabel inti & proteksi 3 legacy WO. Direferensikan `tests/infraRecoveryVerification.test.ts`, `scripts/audit_preflight_19_tables.ts`, `scripts/execute_phase16a2_*.ts`. Status DB live: **NOT VERIFIED**. | **Pertahankan nama & isi.** Urutan #1 di `FORWARD_MIGRATIONS` diuji eksplisit oleh `tests/infraRecoveryVerification.test.ts`. | **Kritis jika di-rename/dipindah** — merusak bootstrap DB baru & test unit. |
| `migrations/007_provision_primary_superadmin.sql` *(kelompok 007 — #2)* | **DIPAKAI** oleh `server/migrationRunner.ts` (`FORWARD_MIGRATIONS` urutan #3). Seed idempoten akun superadmin utama. Direferensikan `tests/infraRecoveryVerification.test.ts`. Status DB live: **NOT VERIFIED**. | **Pertahankan nama & isi.** | **Kritis jika di-rename/dipindah**. |
| `migrations/007_phase16a2_1_preflight_schema_audit.sql`, `migrations/007_phase16a2_rollback_plan.sql`, `migrations/007_phase16a2_staging_account_alignment_reference.sql` *(kelompok 007 — #3, #4, #5)* | **TIDAK dipakai** oleh `server/migrationRunner.ts`. Ketiganya adalah skrip utilitas/referensi (preflight read-only, rencana rollback, referensi alignment `auth.users` staging). **Direferensikan langsung** oleh `scripts/execute_phase16a2_1_safety_and_alignment_test.ts`. Status DB live: **N/A (bukan forward migration)**. | **Pertahankan nama & lokasi di `migrations/`** karena skrip test membaca path langsung `migrations/007_phase16a2_*.sql`. Dokumentasikan perannya di `migrations/README.md`. | **Tinggi jika dipindah/rename** — mematahkan `scripts/execute_phase16a2_1_safety_and_alignment_test.ts`. |
| `migrations/014_wo_expiry_overdue_management.sql` *(pasangan 014)* | **DIPAKAI** oleh `server/migrationRunner.ts` (`FORWARD_MIGRATIONS` urutan #10). Membuat indeks & view `public.v_work_orders_classified`. Direferensikan `scripts/verify_wo_overdue_management.ts`. Status DB live: **NOT VERIFIED**. | **Pertahankan nama & isi.** | **Tinggi jika diubah/rename**. |
| `migrations/014_rollback_wo_expiry_overdue_management.sql` *(pasangan 014)* | **TIDAK dipakai** oleh `server/migrationRunner.ts`. Skrip rollback manual (`DROP VIEW`/`DROP INDEX`). **Direferensikan langsung** oleh `scripts/verify_wo_overdue_management.ts:704`. | **Pertahankan nama & lokasi** di `migrations/` agar `verify_wo_overdue_management.ts` tetap lulus. Dokumentasikan sebagai rollback manual. | **Tinggi jika dipindah/rename** — mematahkan `verify_wo_overdue_management.ts`. |
| `migrations/020_enterprise_import_architecture.sql` *(kelompok 020 — #1)* | **DIPAKAI** oleh `server/migrationRunner.ts` (`FORWARD_MIGRATIONS` urutan #16). Membuat 5 tabel import & 7 fungsi RPC. Status DB live: **NOT VERIFIED**. | **Pertahankan nama & isi.** | **Tinggi jika diubah/rename**. |
| `migrations/020_preflight_verify.sql` & `migrations/020_postmigration_verify.sql` *(kelompok 020 — #2, #3)* | **TIDAK dipakai** oleh `server/migrationRunner.ts`. Keduanya skrip verifikasi SQL 100% read-only (pra & pasca migrasi 020). Status DB live: **N/A (verifikasi manual)**. | **Pertahankan nama & isi** (atau dokumentasikan di `migrations/README.md` sebagai skrip verifikasi manual). | **Rendah** — tidak ada referensi kode yang memanggilnya langsung. |
| `migrations/022_centralized_deletion_management.sql` *(pasangan 022 — #1)* | **DIPAKAI** oleh `server/migrationRunner.ts` (`FORWARD_MIGRATIONS` urutan #18). Menambah kolom soft-delete, `deletion_logs`, & 4 RPC deletion. Direferensikan `tests/infraRecoveryVerification.test.ts`. Status DB live: **NOT VERIFIED**. | **Pertahankan nama & isi.** | **Kritis jika di-rename** — `tests/infraRecoveryVerification.test.ts` & DB ledger bergantung pada nama `022_centralized_deletion...`. |
| `migrations/022_customer_merge_non_destructive.sql` *(pasangan 022 — #2)* | **DIPAKAI** oleh `server/migrationRunner.ts` (`FORWARD_MIGRATIONS` urutan #19). Memperbarui `morajaws_commit_import_batch_atomic`. Direferensikan `tests/infraRecoveryVerification.test.ts`. Status DB live: **NOT VERIFIED**. | **Pertahankan nama & isi.** | **Kritis jika di-rename** — `tests/infraRecoveryVerification.test.ts` & DB ledger bergantung pada nama `022_customer_merge...`. |
| *(Temuan tambahan)* `migrations/025_add_speedtest_photo_evidence_slot.sql` | File migrasi baru untuk slot `'fat_port'` & `'speedtest'`, namun **belum masuk ke `FORWARD_MIGRATIONS`** di `server/migrationRunner.ts`. | **Catat untuk review terpisah** (jangan sentuh `server/migrationRunner.ts` saat pembersihan dokumen ini, kecuali diminta). | **Sedang** — environment baru yang mengandalkan `migrationRunner.ts` tidak otomatis menjalankan `025`. |

### Rencana Penomoran Ulang / Penataan Migrasi yang Aman (Usulan Rekomendasi)

Karena `server/migrationRunner.ts` menyimpan `filename` sebagai **Primary Key** di `public.morajaws_schema_migrations`, mengganti nama file yang sudah masuk `FORWARD_MIGRATIONS` secara sepihak pada database yang sudah berjalan akan menyebabkan runner menganggap migrasi tersebut *belum dijalankan* dan menjalankannya ulang.

**Rencana aman bertahap (tanpa merusak DB produksi/staging maupun test):**
1. **Jangan rename** ke-21 file di `FORWARD_MIGRATIONS` (termasuk `006_custom_authentication_schema.sql`, `007_phase16a2_staging_schema_initialization.sql`, `007_provision_primary_superadmin.sql`, `014_wo_expiry_overdue_management.sql`, `020_enterprise_import_architecture.sql`, `022_centralized_deletion_management.sql`, `022_customer_merge_non_destructive.sql`).
2. Jika suatu saat ingin menghilangkan angka ganda di `FORWARD_MIGRATIONS`, wajib disertai **skrip rekonsiliasi ledger** di `migrationRunner.ts` (mis. `legacyAliases` / `UPDATE public.morajaws_schema_migrations SET filename = <baru> WHERE filename = <lama>`) **dan** pembaruan `tests/infraRecoveryVerification.test.ts` serta skrip `scripts/*.ts` secara atomik dalam satu PR khusus backend/DB.
3. Untuk file **non-forward** yang bernomor ganda:
   - Yang direferensikan skrip (`007_phase16a2_1_preflight...`, `007_phase16a2_rollback_plan`, `007_phase16a2_staging_account...`, `014_rollback_...`) **biarkan di `migrations/`** atau update path di skrip tes bersamaan jika dipindah ke `migrations/manual/`.
   - Untuk migrasi baru ke depan, gunakan penomoran unik berurutan mulai `026_*` dan daftarkan langsung di `FORWARD_MIGRATIONS` (`server/migrationRunner.ts`) sekaligus evaluasi pendaftaran `025_add_speedtest_photo_evidence_slot.sql`.

---

## Area 3: Laporan Fase dan Bukti Lama

### Pengelompokan Berdasarkan Fase & Status Referensi

1. **Acuan Aktif (TIDAK BOLEH DIARSIPKAN):**
   - `MORAJAWS_PROJECT_RULES.md`
   - `public/assets/aistudio/PRD___Platform_Dispatch___Work_Order_Lapangan_FTTH_001538d3.md`
   - `docs/SUPABASE_ARCHITECTURE.md`, `docs/FIRESTORE_TO_POSTGRESQL_MAPPING.md`, `docs/DATABASE_SCHEMA_COMPATIBILITY_REPORT.md`, `migrations/README.md`, `README.md` *(diperbarui di tempat, bukan diarsipkan)*
2. **Bukti & Audit JSON yang Direferensikan oleh `package.json` / `scripts/` (TIDAK BOLEH DIARSIPKAN):**
   - `all_endpoints_audit.json` — ditulis oleh `scripts/execute_phase14c2_1_reconciliation_test.ts` (`package.json`: `test:phase14c.2.1`, `test:reconcile`)
   - `scripts/evidence/phase14c1_executed_evidence.json` — dipakai/ditulis oleh `execute_phase14c1_endpoint_integration_test.ts` (`test:phase14c.1`), `execute_phase14c2_1_reconciliation_test.ts`, `execute_phase14c2_4_assertion_integrity_test.ts` (`test:phase14c.2.4`), `execute_phase14c2_4_1_regression_test.ts` (`test:phase14c.2.4.1`)
   - `scripts/evidence/phase14c2_executed_evidence.json` — dipakai oleh `execute_phase14c2_1_reconciliation_test.ts`, `execute_phase14c2_4_assertion_integrity_test.ts`, `execute_phase14c2_4_1_regression_test.ts`
   - `scripts/evidence/phase14c2_4_1_regression_evidence.json` — ditulis oleh `execute_phase14c2_4_1_regression_test.ts` (`test:phase14c.2.4.1`)
   - `scripts/evidence/phase14c3_executed_evidence.json` — ditulis/dipakai oleh `execute_phase14c3_endpoint_integration_test.ts` (`test:phase14c.3`) & `execute_phase14c2_1_reconciliation_test.ts`
   - `scripts/evidence/phase15a_executed_evidence.json` — ditulis oleh `execute_phase15a_supabase_auth_test.ts` (`test:phase15a`)
   - `scripts/evidence/phase15a1_executed_evidence.json` — ditulis oleh `execute_phase15a1_session_hardening_test.ts` (`test:phase15a.1`)
3. **Laporan Historis Fase (Pekerjaan Selesai, 0 Referensi dari Kode/Build/Test):**
   - **Audit Phase 0 (3 file):** `AUDIT_PHASE0_ACTUAL_ARCHITECTURE.md`, `AUDIT_PHASE0_DEPLOYMENT_READINESS.md`, `AUDIT_PHASE0_SECURITY_FINDINGS.md`
   - **Phase 14C (10 file):** `PHASE14C2_1_AUDIT_REPORT.md`, `PHASE14C2_2_EVIDENCE_INTEGRITY_REPORT.md`, `PHASE14C2_3_BACKUP_INVENTORY.md`, `PHASE14C2_3_EVIDENCE_INTEGRITY_REPORT.md`, `PHASE14C2_3_REMEDIATION_PLAN.md`, `PHASE14C2_3_SECURITY_AUDIT_REPORT.md`, `PHASE14C2_4_ASSERTION_INTEGRITY_REPORT.md`, `PHASE14C2_4_TEST_EXECUTION_REPORT.md`, `PHASE14C2_4_2_HISTORICAL_EVIDENCE_REVIEW.md`, `PHASE14C2_4_2_REGRESSION_REPORT.md`
   - **Phase 14R (2 file):** `PHASE14R_FAIL_CLOSED_PREPARATION.md`, `PHASE14R_IMPLEMENTATION_REPORT.md`
   - **Phase 15A (5 file):** `PHASE15A_AUTH_IMPLEMENTATION_REPORT.md`, `PHASE15A_CHANGED_FILES.md`, `PHASE15A_LOGIN_TEST_REPORT.md`, `PHASE15A_SCHEMA_REQUIREMENTS.md`, `PHASE15A_SECURITY_REPORT.md`
   - **Phase 15A.1 (6 file):** `PHASE15A1_CHANGED_FILES.md`, `PHASE15A1_IDENTITY_MAPPING_REPORT.md`, `PHASE15A1_IMPLEMENTATION_REPORT.md`, `PHASE15A1_SCHEMA_RLS_REVIEW.md`, `PHASE15A1_SECURITY_REPORT.md`, `PHASE15A1_SESSION_TEST_REPORT.md`
   - **Phase 15A.2 (1 file):** `PHASE15A2_SECURITY_HARDENING_REPORT.md`
   - **Phase 15A.4 (7 file):** `PHASE15A4_BASELINE_AUDIT.md`, `PHASE15A4_CHANGED_FILES.md`, `PHASE15A4_CODE_RECONCILIATION_REPORT.md`, `PHASE15A4_REGRESSION_TEST_REPORT.md`, `PHASE15A4_REMAINING_ISSUES.md`, `PHASE15A4_SECURITY_VALIDATION_REPORT.md`, `PHASE15A4_STARTUP_REPAIR_REPORT.md`
   - **Phase 15A.5 (4 file):** `PHASE15A5_ACCEPTANCE_CHECKLIST.md`, `PHASE15A5_BASELINE_NOTES.md`, `PHASE15A5_GEMINI_IMPLEMENTATION_PROMPT.md`, `PHASE15A5_START_HERE.md`
   - **Phase 15A.6 (8 file):** `PHASE15A6_BASELINE_AUDIT.md`, `PHASE15A6_CHANGED_FILES.md`, `PHASE15A6_FINAL_STATUS.md`, `PHASE15A6_LOGIN_ROOT_CAUSE_REPORT.md`, `PHASE15A6_REMAINING_ISSUES.md`, `PHASE15A6_SESSION_SECURITY_REPORT.md`, `PHASE15A6_SYSTEM_FAILURE_ANALYSIS.md`, `PHASE15A6_TEST_EXECUTION_REPORT.md`
   - **Phase 15A.7 (3 file):** `PHASE15A7_3_ACCEPTANCE_REPORT.md`, `PHASE15A7_5_COMPLETION_REPORT.md`, `PHASE15A7_6_COMPLETION_REPORT.md`
   - **Phase 16A / 16A.2.1 (2 file):** `MORAJAWS_PHASE16A_MIGRATION_PLAN.md`, `PHASE16A2_1_SAFETY_CORRECTION_REPORT.md`
   - **Transisi / Perbaikan Spesifik (7 file):** `FIREBASE_REMOVAL_REPORT.md`, `LOGIN_REPAIR_REPORT.md`, `LOGIN_REPAIR_START_HERE.md`, `MORAJAWS_FULL_AUDIT_NEXT_PHASE.md`, `MORAJAWs_UI_UX_UPDATE_REPORT.md`, `SUPERADMIN_ACCOUNT_SETUP.md`, `walkthrough.md`

### Tabel Audit Area 3

| File | Alasan | Tindakan yang Diusulkan | Risiko |
|---|---|---|---|
| `AUDIT_PHASE0_ACTUAL_ARCHITECTURE.md`, `AUDIT_PHASE0_DEPLOYMENT_READINESS.md`, `AUDIT_PHASE0_SECURITY_FINDINGS.md` | Laporan audit baseline Phase 0 (2026-11-23). Bersifat historis; beberapa temuan telah diperbaiki (`migrationRunner.ts`, `vercel.json`, `consolidateLegacyRolesOnStartup`). Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase0/`. | **Rendah** — tidak ada referensi di kode atau `package.json`. |
| `PHASE14C2_1_AUDIT_REPORT.md`, `PHASE14C2_2_EVIDENCE_INTEGRITY_REPORT.md`, `PHASE14C2_3_BACKUP_INVENTORY.md`, `PHASE14C2_3_EVIDENCE_INTEGRITY_REPORT.md`, `PHASE14C2_3_REMEDIATION_PLAN.md`, `PHASE14C2_3_SECURITY_AUDIT_REPORT.md`, `PHASE14C2_4_ASSERTION_INTEGRITY_REPORT.md`, `PHASE14C2_4_TEST_EXECUTION_REPORT.md`, `PHASE14C2_4_2_HISTORICAL_EVIDENCE_REVIEW.md`, `PHASE14C2_4_2_REGRESSION_REPORT.md` (10 file) | Laporan historis Phase 14C (06 Nov 2026), pekerjaan sudah selesai. Tidak direferensikan kode atau skrip (`scripts/*.ts` hanya menyebut teks/JSON evidence, bukan file `.md` ini). | **Arsipkan** ke `docs/archive/phase14c/`. | **Rendah** — histori tetap utuh di arsip. |
| `PHASE14R_FAIL_CLOSED_PREPARATION.md`, `PHASE14R_IMPLEMENTATION_REPORT.md` (2 file) | Laporan historis Phase 14R (remediasi fail-closed). Pekerjaan sudah selesai. Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase14r/`. | **Rendah** — tidak ada referensi di kode/`package.json`. |
| `PHASE15A_AUTH_IMPLEMENTATION_REPORT.md`, `PHASE15A_CHANGED_FILES.md`, `PHASE15A_LOGIN_TEST_REPORT.md`, `PHASE15A_SCHEMA_REQUIREMENTS.md`, `PHASE15A_SECURITY_REPORT.md` (5 file) | Laporan historis Phase 15A (07 Nov 2026), masih menyebut Supabase Auth & 6 role. Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase15a/`. | **Rendah** — tidak ada referensi di kode/`package.json`. |
| `PHASE15A1_CHANGED_FILES.md`, `PHASE15A1_IDENTITY_MAPPING_REPORT.md`, `PHASE15A1_IMPLEMENTATION_REPORT.md`, `PHASE15A1_SCHEMA_RLS_REVIEW.md`, `PHASE15A1_SECURITY_REPORT.md`, `PHASE15A1_SESSION_TEST_REPORT.md` (6 file) | Laporan historis Phase 15A.1 (07 Nov 2026), masih menyebut 6 role & draf migrasi 005. Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase15a/`. | **Rendah** — tidak ada referensi di kode/`package.json`. |
| `PHASE15A2_SECURITY_HARDENING_REPORT.md` (1 file) | Laporan patch historis Phase 15A.2. Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase15a/`. | **Rendah**. |
| `PHASE15A4_BASELINE_AUDIT.md`, `PHASE15A4_CHANGED_FILES.md`, `PHASE15A4_CODE_RECONCILIATION_REPORT.md`, `PHASE15A4_REGRESSION_TEST_REPORT.md`, `PHASE15A4_REMAINING_ISSUES.md`, `PHASE15A4_SECURITY_VALIDATION_REPORT.md`, `PHASE15A4_STARTUP_REPAIR_REPORT.md` (7 file) | Laporan historis Phase 15A.4 (startup repair & rekonsiliasi). Menyebut `IT Support`. Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase15a/`. | **Rendah**. |
| `PHASE15A5_ACCEPTANCE_CHECKLIST.md`, `PHASE15A5_BASELINE_NOTES.md`, `PHASE15A5_GEMINI_IMPLEMENTATION_PROMPT.md`, `PHASE15A5_START_HERE.md` (4 file) | Dokumen instruksi & checklist ZIP historis Phase 15A.5 (masih menyebut `management_data`, `it_support`, dan ZIP 2026). Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase15a/`. | **Rendah**. |
| `PHASE15A6_BASELINE_AUDIT.md`, `PHASE15A6_CHANGED_FILES.md`, `PHASE15A6_FINAL_STATUS.md`, `PHASE15A6_LOGIN_ROOT_CAUSE_REPORT.md`, `PHASE15A6_REMAINING_ISSUES.md`, `PHASE15A6_SESSION_SECURITY_REPORT.md`, `PHASE15A6_SYSTEM_FAILURE_ANALYSIS.md`, `PHASE15A6_TEST_EXECUTION_REPORT.md` (8 file) | Laporan historis Phase 15A.6 (07 Nov 2026, masih menyebut 6 role & `supabaseAuthAdapter` era lama). Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase15a/`. | **Rendah**. |
| `PHASE15A7_3_ACCEPTANCE_REPORT.md`, `PHASE15A7_5_COMPLETION_REPORT.md`, `PHASE15A7_6_COMPLETION_REPORT.md` (3 file) | Laporan historis Phase 15A.7 (07–08 Nov 2026, staging login Supabase Auth & session hardening). Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase15a/`. | **Rendah**. |
| `PHASE16A2_1_SAFETY_CORRECTION_REPORT.md` (1 file) | Laporan historis Phase 16A.2.1 (09 Nov 2026, koreksi keamanan migrasi 007). Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/phase16a/`. | **Rendah**. |
| `FIREBASE_REMOVAL_REPORT.md` (1 file) | Laporan historis migrasi penghapusan Firebase & Firestore (pekerjaan selesai; masih mencantumkan 6 role pada matriks lama). Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/reports/`. | **Rendah**. |
| `LOGIN_REPAIR_REPORT.md`, `LOGIN_REPAIR_START_HERE.md` (2 file) | Catatan perbaikan login ZIP historis (mengacu ke Supabase Auth `signInWithPassword` sebelum Custom Auth penuh). Tidak direferensikan kode. | **Arsipkan** ke `docs/archive/reports/`. | **Rendah**. |
| `all_endpoints_audit.json` | **DIREFERENSIKAN** oleh `scripts/execute_phase14c2_1_reconciliation_test.ts:913` yang dijalankan lewat `npm run test:phase14c.2.1` dan `npm run test:reconcile` di `package.json`. | **JANGAN diarsipkan / biarkan di root.** | **Tinggi jika dipindahkan** — memecahkan script test di `package.json`. |
| `scripts/evidence/phase14c1_executed_evidence.json`, `phase14c2_executed_evidence.json`, `phase14c2_4_1_regression_evidence.json`, `phase14c3_executed_evidence.json`, `phase15a_executed_evidence.json`, `phase15a1_executed_evidence.json` (6 file) | **DIREFERENSIKAN** oleh skrip di `scripts/` yang terdaftar di `package.json` (`test:phase14c.1`, `test:phase14c.2.1`, `test:phase14c.2.4`, `test:phase14c.2.4.1`, `test:phase14c.3`, `test:phase15a`, `test:phase15a.1`, `test:reconcile`). | **JANGAN diarsipkan / biarkan di `scripts/evidence/`.** | **Tinggi jika dipindahkan** — memecahkan test suite di `package.json`. |
| `MORAJAWS_PROJECT_RULES.md` | **Acuan Aktif Wajib.** Konstitusi aturan pengembangan MoraJaws. | **JANGAN diarsipkan / pertahankan di root.** | **Tinggi jika dipindahkan**. |
| *(Catatan artefak non-dokumen di root)* `ui-simplify-export.tar.gz` (30 MB) | Arsip tarball ekspor di root; tidak direferensikan oleh `package.json` maupun kode (`vite.config.ts` melarang `.tar.gz`/`.zip` masuk `dist/`). | **Biarkan (atau tanyakan apakah ingin diarsipkan ke luar repo)** — jangan dihapus permanen. | **Rendah** (hanya memakan ruang disk). |

---

## Ringkasan Kuantitatif untuk Persetujuan Tahap 2

- **Total dokumen yang diusulkan untuk DIARSIPKAN (`docs/archive/<kategori>/`)**: **57 file `.md`** di root (atau **58 file** bila `MORAJAWS_UI_UX_APPFLOW_PRESENTATION.md` ikut diarsipkan, bukan diperbarui in-place).
  - `docs/archive/phase0/`: 3 file
  - `docs/archive/phase14c/`: 10 file
  - `docs/archive/phase14r/`: 2 file
  - `docs/archive/phase15a/`: 34 file
  - `docs/archive/phase16a/`: 2 file (`MORAJAWS_PHASE16A_MIGRATION_PLAN.md`, `PHASE16A2_1_SAFETY_CORRECTION_REPORT.md`)
  - `docs/archive/reports/`: 6 file (`FIREBASE_REMOVAL_REPORT.md`, `LOGIN_REPAIR_REPORT.md`, `LOGIN_REPAIR_START_HERE.md`, `MORAJAWs_UI_UX_UPDATE_REPORT.md`, `SUPERADMIN_ACCOUNT_SETUP.md`, `walkthrough.md`) + `MORAJAWS_FULL_AUDIT_NEXT_PHASE.md` ke `docs/archive/audits/` (1 file) -> total 57 file (atau 58 dengan `MORAJAWS_UI_UX_APPFLOW_PRESENTATION.md`).
- **Dokumen yang diusulkan untuk DIPERBARUI IN-PLACE**:
  1. `README.md` (tulis ulang sesuai MoraJaws V6 & `.env.example`)
  2. `docs/SUPABASE_ARCHITECTURE.md` (perbarui 6 role -> 4 role & arsitektur terkini)
  3. `docs/FIRESTORE_TO_POSTGRESQL_MAPPING.md` (perbarui 6 role/`management_data` -> 4 role)
  4. `docs/DATABASE_SCHEMA_COMPATIBILITY_REPORT.md` (tambahkan status `migrationRunner.ts` & `010`–`025`)
  5. `migrations/README.md` (dokumentasikan `FORWARD_MIGRATIONS`, 4 role, dan hapus contoh kredensial default lama)
  6. *(Opsional sesuai pilihan Anda)* `MORAJAWS_UI_UX_APPFLOW_PRESENTATION.md` (arsipkan ke `docs/archive/architecture/` atau perbarui in-place).
- **File yang SENGAJA TIDAK DISENTUH / TIDAK DIARSIPKAN**:
  - `MORAJAWS_PROJECT_RULES.md`
  - `public/assets/aistudio/PRD___Platform_Dispatch___Work_Order_Lapangan_FTTH_001538d3.md`
  - `all_endpoints_audit.json`
  - Seluruh 6 file di `scripts/evidence/*.json`
  - Seluruh 34 file di `migrations/*.sql`
  - Seluruh kode di `src/`, `server/`, `server.ts`, `api/`, `public/`, `tests/`
- **Dokumen Baru yang Akan Dibuat di Tahap 2**:
  - `docs/archive/INDEX.md` (daftar seluruh file yang dipindahkan, tanggal, dan alasannya).

---

**Status Tahap 1:** SELESAI. Menunggu persetujuan dan arahan Anda sebelum memulai Tahap 2:
1. Konfirmasi metode pemindahan karena tidak ada `.git` di workspace (pakai `mv` biasa atau Anda ingin inisialisasi git terlebih dahulu?).
2. Pilihan untuk `MORAJAWS_UI_UX_APPFLOW_PRESENTATION.md`: **Arsipkan** atau **Perbarui ke 4 role**?
3. Persetujuan apakah `SUPERADMIN_ACCOUNT_SETUP.md` boleh diredaksi nilai password awal plaintext-nya saat dipindah ke `docs/archive/`.
