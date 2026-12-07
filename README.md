# MoraJaws V6 — Telecom Work Order & Field Dispatch Management

MoraJaws adalah aplikasi operasional Work Order (WO) dan Field Dispatch FTTH (*Fiber To The Home*) yang menghubungkan tim pusat (**Super Admin**, **Dispatch**) dengan mitra lapangan (**Leader / Korlap**, **Installer / Teknisi**).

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
- **Environment Overrides (Dev / Staging / Production):** `DEV_APP_BASE_URL`, `DEV_AUTH_RECOVERY_CALLBACK_URL`, `DEV_SUPABASE_ANON_KEY`, `DEV_SUPABASE_SERVICE_ROLE_KEY`, `DEV_SUPABASE_URL`, `STAGING_ALLOWED_REDIRECT_ORIGINS`, `STAGING_APP_BASE_URL`, `STAGING_AUTH_RECOVERY_CALLBACK_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_SUPABASE_PROJECT_ID`, `STAGING_SUPABASE_SECRET_KEY`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_URL`, `PRODUCTION_ALLOWED_REDIRECT_ORIGINS`, `PRODUCTION_APP_BASE_URL`, `PRODUCTION_AUTH_RECOVERY_CALLBACK_URL`, `PRODUCTION_SUPABASE_ANON_KEY`, `PRODUCTION_SUPABASE_SECRET_KEY`, `PRODUCTION_SUPABASE_SERVICE_ROLE_KEY`, `PRODUCTION_SUPABASE_URL`
- **Email / SMTP / Resend:** `EMAIL_FROM`, `EMAIL_REPLY_TO`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_TEST_ALLOW_SELF_SIGNED`
- **Integrasi Eksternal & Geocoder:** `GEOCODER_PROVIDER`, `GEOCODER_USER_AGENT`, `GOOGLE_CLOUD_PROJECT_ID`, `GOOGLE_OAUTH_ACCESS_TOKEN`, `VITE_GOOGLE_OAUTH_CLIENT_ID`
