# PHASE 3D — BADGE & KPI 3D REDESIGN, TEST AUDIT, AND LOCKFILE REPORT

**Tanggal:** 2026-12-13  
**Aplikasi:** MoraJaws (`React/Vite + Express + Supabase`)  
**Aturan Acuan:** `MORAJAWS_PROJECT_RULES.md` & instruksi Phase 3D  

---

## 1. Tujuan

Menyelesaikan redesain komponen status Dashboard KPI, Status Badge (`Report`, `Verification`, `Work`), dan `RoleBadge` menjadi tampilan 3D yang konsisten menggunakan token CSS semantik yang sudah ada (tanpa hex literal baru, tanpa `backdrop-filter`/animasi pada badge, tanpa kelas `dark:` warna baru), memperbarui tes unit yang usang (Task D), mengaudit 6 tes yang sudah gagal sebelum pekerjaan dimulai (Task E — audit saja), menyelaraskan lockfile deployment (Task F), serta mendokumentasikan hasil verifikasi lengkap.

---

## 2. Hasil Baseline (Sebelum Perubahan)

Perintah awal dijalankan pada workspace bersih sebelum ada perubahan file:

| Langkah / Perintah | Hasil | Catatan |
| :--- | :--- | :--- |
| `npm install --no-package-lock` | **PASS** (exit 0) | `up to date, audited 231 packages` (Node `v22.23.5`, npm `10.9.9`; warning `EBADENGINE` untuk `@zxing/library@0.23.0` yang meminta `node >= 24.0.0`) |
| `npx tsx --test tests/*.test.ts` | **337 total: 326 PASS, 11 FAIL** | Acuan prompt menyebut `329 tes, 11 gagal`; di codebase aktual terdapat 337 test case dengan **11 gagal** yang persis terbagi menjadi 5 gagal Task D (usang akibat refactor sebelumnya) + 6 gagal Task E |
| `npx tsc --noEmit` | **PASS** (exit 0) | 0 type error |
| `npx vite build` | **PASS** (exit 0) | Selesai dalam 28.26s |

Rincian **11 kegagalan baseline**:
1. **Task D (5 tes usang):**
   - `tests/task03rColorConsistency.test.ts` (3 gagal): assertion string lama sebelum refactor null-safe rate (`—` dan `?? 0`) dan judul `"KPI 2: Complete"`.
   - `tests/fullviewWorkflow.test.ts` (2 gagal): tes `resolveUnifiedStatusVisual ... 13 statuses` mengharapkan 13 kelas container/dot terpisah dan prefix `dark:` alih-alih 6 token semantik `--mj-status-*`, serta `resolveUnifiedRoleBadgeVisual` masih mengecek styling datar lama.
2. **Task E (6 gagal pra-eksis):**
   - `tests/backgroundOperations.test.ts:286` (1 gagal)
   - `tests/staffLeavePhase3.test.ts:14` (1 gagal pada import modul)
   - `tests/fase3aSidebarSimpleIcons.test.ts:113` (1 gagal)
   - `tests/fase3cSidebarColorTokens.test.ts:121` (1 gagal)
   - `tests/sidebarBaselineSnapshot.test.ts:369` (1 gagal langsung)
   - `tests/fase1NavigationRestructure.test.ts:47` -> memicu ulang `tests/sidebarBaselineSnapshot.test.ts:369` (1 gagal duplikat)

---

## 3. Implementasi & Daftar File yang Diubah per Task

> **Catatan Git/Commit:** Direktori `.git` tidak tersedia di workspace sandbox `/app/applet` (`git status` -> `fatal: not a git repository`), sehingga commit terpisah per task tidak dapat dieksekusi di environment ini. Seluruh perubahan dicatat per task di bawah ini untuk dijadikan commit terpisah saat sinkronisasi ke Git repository utama.

| Task | Status | File yang Diubah | Ringkasan Perubahan |
| :--- | :--- | :--- | :--- |
| **Task A — Badge 3D** | **DONE** | `src/index.css` | Mempertahankan `.mj-badge-report` tetap utuh (A1); memperbarui `.mj-badge-verify` menjadi `box-shadow` 3D (kilap `inset 0 1px 0`, `inset 0 -1px 0`, tepi bawah extruded `0 2px 0 0`, dan soft glow `--mj-glow-verify`) dengan bentuk tetap `rounded-md` (A2); memperbarui `.mj-badge-work` menjadi pill netral 3D (`linear-gradient` berbasis `--mj-surface-card` + `--mj-text-secondary`, `box-shadow` `inset 0 1px 0` & `0 2px 0 0`, tanpa glow warna) (A3); memperbarui komentar header blok badge (A4). |
| **Task B — Role Badge 3D** | **DONE** | `src/components/common/Badge.tsx`, `src/index.css` | Menambahkan `mj-badge-role` di awal `UNIFIED_ROLE_BADGE_BASE_CLASS` (B1); menambahkan arbitrary CSS variable `[--mj-role-edge:var(--mj-...)]` pada kelima entry `UNIFIED_ROLE_BADGE_TONES[*].container` tanpa mengubah warna atau label role (B2); menambahkan rule `.mj-badge-role` sebelum blok KPI Surfaces (B3) dan memasukkannya ke `@media (prefers-reduced-motion: reduce)` (B4). |
| **Task C — Kartu KPI 3D** | **DONE** | `src/index.css` *(audit `src/components/dashboard/DashboardKpiSummaryCards.tsx`: tidak perlu edit)* | Memperbarui `.mj-kpi-report` (+ `:hover` `translateY(-1px)`, tepi `0 4px 0 0` -> `0 5px 0 0`, ambient glow) & `.mj-kpi-report-tile` (`0 2px 0 0`) (C1); `.mj-kpi-verify` (+ `:hover`, tepi `0 3px 0 0` -> `0 4px 0 0`, tetap `border-left: 4px`) & `.mj-kpi-verify-tile` (C2); `.mj-kpi-work` (`border-style: solid`, gradient background netral, `0 3px 0 0`, `:hover` `translateY(-1px)` & `0 4px 0 0`) (C3); memastikan ketiganya tetap ada di `prefers-reduced-motion` (C4); audit `DashboardKpiSummaryCards.tsx` memastikan tidak ada `overflow-hidden` pada container kartu dan grid memakai `gap-3`/`gap-3.5` (12–14px) sehingga tepi 3–5px tidak terpotong (C5). |
| **Task D — Perbaiki Tes Usang** | **DONE** | `tests/task03rColorConsistency.test.ts`, `tests/fullviewWorkflow.test.ts`, `tests/statusFamilyBadgeAndKpi.test.ts` | Memperbarui pencocokan string null-safe dan marker `KPI 2: Complete` sambil menjaga ketatnya pengecekan warna Emerald (D1); menyelaraskan ekspektasi `resolveUnifiedStatusVisual` ke 13 tone / 6 container / 6 dot berbasis token `--mj-status-*` tanpa hex literal (D2); memperbarui `resolveUnifiedRoleBadgeVisual` ke kontrak 3D `.mj-badge-role` + `--mj-role-edge` + impor `fs`/`path` (D3); memperbarui judul tes `getKpiToneStyles` menyebut 3D dan menambah 1 tes kontrak CSS 3D KPI & `prefers-reduced-motion` (D4). |
| **Task E — Audit 6 Tes Gagal** | **AUDIT ONLY** | *(Tidak ada file kode/tes yang diubah)* | Audit akar masalah, klasifikasi `(a)/(b)/(c)`, dan usulan perbaikan terdokumentasi di Bagian 6. |
| **Task F — Lock File** | **DONE** | `package-lock.json` *(dihasilkan via `npm install`)* | Menentukan `npm` sebagai package manager build/deploy utama sesuai `vercel.json`; meregenerasi `package-lock.json` tanpa mengubah `package.json`, `bun.lock`, atau meng-upgrade versi paket; memverifikasi `npm ci` lulus penuh (`added 224 packages`). |

> Catatan tambahan: Menjalankan `npm run build` (`vite build && node scripts/build_vercel_api.mjs`) memperbarui output artefak build `dist/` dan `api/_server.mjs`. Tidak ada perubahan pada Sidebar, navigasi, sistem cuti/libur, autentikasi, endpoint API, database, migrasi SQL, atau RLS.

---

## 4. Perubahan Alur Data / API & Dampak Keamanan

- **Perubahan Alur Data / API:** Tidak ada (`0` perubahan endpoint, skema, query, atau logika bisnis).
- **Dampak Keamanan:** Tidak ada (`0` perubahan RBAC, session, cookie, RLS, atau kredensial; tidak ada data production yang disentuh).

---

## 5. Hasil Test, Typecheck, Lint, dan Build (Sebelum vs Sesudah)

| Pemeriksaan | Sebelum (Baseline) | Sesudah Perubahan | Status |
| :--- | :--- | :--- | :--- |
| `npx tsx --test tests/task03rColorConsistency.test.ts tests/fullviewWorkflow.test.ts tests/statusFamilyBadgeAndKpi.test.ts` | 17 PASS, 5 FAIL | **22 PASS, 0 FAIL** | **PASS** |
| `npx tsx --test tests/*.test.ts` | 337 total: 326 PASS, 11 FAIL | **338 total: 332 PASS, 6 FAIL** *(semua 6 kegagalan hanya berasal dari Task E)* | **PASS (sesuai target 332/338)** |
| `npx tsc --noEmit` | PASS (exit 0) | **PASS (exit 0)** | **PASS** |
| `npx vite build` | PASS (28.26s) | **PASS (27.71s)** | **PASS** |
| `npm run build` (`vite build && node scripts/build_vercel_api.mjs`) | Tidak dijalankan di baseline | **PASS** (`vite build` 28.52s; `api/_server.mjs` 2,482.8 KB dibundel dengan `0` `.ts` imports) | **PASS** |
| `npm ci` | Gagal (lockfile tidak ada / tidak sinkron di repo asal) | **PASS** (`added 224 packages, audited 231 packages in 24s`) | **PASS** |
| Route preview `/__dev/status-family-preview` (HTTP check) | — | `GET http://127.0.0.1:3000/__dev/status-family-preview` -> HTTP `200` | **PASS (HTTP only)** |

*(Hasil `compile_applet` dan `lint_applet` diverifikasi pada langkah penutupan setelah laporan ini selesai ditulis.)*

---

## 6. Hasil Audit Task E (6 Tes Pra-Eksis yang Gagal — Audit Saja)

Sesuai instruksi, tidak ada file Sidebar, sistem cuti, ataupun tes Task E yang dimodifikasi.

### 1) `tests/backgroundOperations.test.ts:286`
- **Judul Tes:** `Architecture & UI invariants: no simulated progress, no perm-delete Cancel button, global recovery & cleanup wired`
- **Akar Masalah:** Gagal pada baris 324: `assert.ok(cssSrc.includes('linear-gradient(90deg, #8d39ed, #6848ef, #35cfe6)'))`. Gradient progress bar di `src/index.css` telah diperbarui memakai token CSS pada desain Space Loading / Interactive Toast v2 (`.mj-pill-grad` baris 5843: `#7c3aed, var(--mj-load-violet) 35%, var(--mj-load-blue) 70%, var(--mj-load-cyan)`; `.mj-it-fill` baris 6463: `#7135b5, var(--mj-load-violet-2), var(--mj-load-cyan)`). Seluruh invariant fungsional lainnya tetap lulus.
- **Klasifikasi:** **(a) Tes usang**
- **Usulan Perbaikan:** Perbarui assertion baris 324 pada `tests/backgroundOperations.test.ts` agar memverifikasi gradient bertoken pada `.mj-pill-grad` dan `.mj-it-fill` (`--mj-load-violet`, `--mj-load-cyan`), bukan string hex literal lama `#8d39ed, #6848ef, #35cfe6`.

### 2) `tests/staffLeavePhase3.test.ts:14`
- **Judul Tes:** Top-level suite load (`tests/staffLeavePhase3.test.ts`)
- **Akar Masalah:** `SyntaxError: The requested module '../server/staffLeaveService.ts' does not provide an export named 'getStaffAvailabilityList'`. Fungsi `getStaffAvailabilityList` sudah tidak diekspor lagi oleh `server/staffLeaveService.ts` setelah modul roster/jadwal cuti berkembang menggunakan API baru (misalnya `listStaffSchedules`, `getLeaveRosterMatrix`, dan `publishMonthlyRosterSchedules` di `server/staffLeaveService.ts` & endpoint `/api/leave/roster`).
- **Klasifikasi:** **(a) Tes usang** (akibat penghapusan/penggantian fungsi service pada modul staff leave)
- **Usulan Perbaikan:** Konfirmasi ke pemilik proyek apakah `getStaffAvailabilityList` memang sudah pensiun dan digantikan oleh `getLeaveRosterMatrix` (`/api/leave/roster`). Jika ya, perbarui import & skenario tes pada baris 14 dan baris 399–405 di `tests/staffLeavePhase3.test.ts` ke API roster/schedule aktif saat ini.

### 3–6) Empat Tes Guard Sidebar Lama (Fase 3A / 3C)
Keempat kegagalan berikut menguji aturan lama Sidebar monokrom datar (Fase 3A/3C) yang **bertentangan langsung dengan desain Floating Glassmorphism Sidebar yang telah disetujui pemilik**:

3. **`tests/fase3aSidebarSimpleIcons.test.ts:113`**  
   - **Judul Tes:** `3A.1: Sidebar.tsx and sidebar/* contain zero hover:-translate, activeGlowShadow, backdrop-blur, or linearGradient and remove legacy icon palette/tile files`  
   - **Akar Masalah:** Tes mewajibkan `src/components/layout/sidebar/navIconPalette.ts` dan `src/components/layout/sidebar/ColoredNavIcon.tsx` dihapus serta melarang `linearGradient`, `activeGlowShadow`, `ColoredNavIcon`, `SidebarIconGradientDefs`, `navIconPalette`. Pada implementasi yang disetujui saat ini, kedua file tersebut aktif dipakai oleh Floating Glassmorphism Sidebar (`ColoredNavIcon.tsx` memakai 4 `<linearGradient>` SVG + `SidebarIconGradientDefs`; `navIconPalette.ts` mendefinisikan 12 `activeGlowShadow`).
4. **`tests/fase3cSidebarColorTokens.test.ts:121`**  
   - **Judul Tes:** `3C.1 Guard: Sidebar.tsx dan sidebar/* memiliki 0 dark:*-[#hex], 0 kelas dark: warna, dan 0 hex literal UI`  
   - **Akar Masalah:** Gagal langsung di `ColoredNavIcon.tsx` karena memiliki 5 kelas `dark:` (`dark:ring-white/20`, `dark:shadow-[0_2px_8px_-2px_rgba(8,4,20,0.55)]`, `dark:shadow-[0_2px_6px_-2px_rgba(8,4,20,0.55),inset_0_1px_0_rgba(255,255,255,0.08)]`, `dark:hidden`, `dark:block`), dan `navIconPalette.ts` juga memuat `177` kelas `dark:` (termasuk `166` `dark:*-[#hex]`) serta literal hex warna ikon/chip.
5. **`tests/sidebarBaselineSnapshot.test.ts:369`**  
   - **Judul Tes:** `Fase 3C styling threshold: Sidebar.tsx and sidebar/* enforce 0 dark:*-[#hex] classes`  
   - **Akar Masalah:** `Sidebar.tsx` sendiri memiliki `0` `darkHexClasses`, namun `src/components/layout/sidebar/navIconPalette.ts` memiliki `166` `dark:*-[#hex]` classes sehingga total `166 !== 0`.
6. **`tests/fase1NavigationRestructure.test.ts:47` (eksekusi duplikat `sidebarBaselineSnapshot.test.ts:369`)**  
   - **Akar Masalah:** `tests/fase1NavigationRestructure.test.ts` mengimpor `PHASE0_BASELINE_MENU_SNAPSHOT` dan `PHASE1_MENU_SNAPSHOT` dari `./sidebarBaselineSnapshot.test.ts`, sehingga seluruh blok `test(...)` di dalam `sidebarBaselineSnapshot.test.ts` ikut tereksekusi untuk kedua kalinya saat menjalankan `tests/*.test.ts`.

- **Klasifikasi (Ke-4 Tes Sidebar):** **(c) Bentrok dengan keputusan desain** (plus bug struktur tes duplikat pada impor antar file test untuk #6).
- **Usulan Perbaikan (Menunggu Keputusan Pemilik):**
  1. Arsipkan atau perbarui guard `3A.1`, `3C.1`, dan `Fase 3C styling threshold` agar memvalidasi kontrak desain **Floating Glassmorphism Sidebar** yang disetujui (tetap menjaga `Sidebar.tsx` bebas hex, serta memvalidasi `ColoredNavIcon` dan kontras 6 tema) atau, jika pemilik tetap ingin menghapus `dark:*-[#hex]` dari `navIconPalette.ts`, pindahkan definisi warna chip/gradient ikon ke CSS variables ter-scope tanpa mengubah tampilan visual.
  2. Ekstrak `PHASE0_BASELINE_MENU_SNAPSHOT` / `PHASE1_MENU_SNAPSHOT` ke modul helper non-`.test.ts` agar `sidebarBaselineSnapshot.test.ts` tidak dijalankan dua kali oleh `tests/fase1NavigationRestructure.test.ts`.

---

## 7. Temuan Task F (Package Manager & Lock File)

- **Konfigurasi Deployment Aktual:**
  - `vercel.json` menggunakan `"framework": "vite"`, `"buildCommand": "npm run build"`, `"outputDirectory": "dist"`, dan **tidak** mendefinisikan `"installCommand"`.
  - `package.json` menetapkan `"engines": { "node": "22.x" }` dan script `"build": "vite build && node scripts/build_vercel_api.mjs"`.
  - Di root workspace saat awal audit, hanya terdapat `bun.lock` (sinkron 100% dengan 33 dependensi `package.json`; `bun install --frozen-lockfile --dry-run` lulus dalam 7ms), sedangkan `package-lock.json` belum ada di sandbox workspace (meski di repo GitHub asal pengguna melaporkan terdapat `package-lock.json` lama yang menyebabkan `npm ci` gagal).
- **Analisis Package Manager:**
  - Karena `vercel.json` eksplisit menjalankan `"npm run build"` dan repo GitHub menyertakan `package-lock.json` (yang diprioritaskan Vercel di atas `bun.lock` saat auto-detect `installCommand`), **npm** adalah package manager yang dipakai pipeline deployment/CI saat `package-lock.json` ada di repo. (Alternatif lain bila ingin sepenuhnya memakai Bun adalah menghapus `package-lock.json` di GitHub dan menambahkan `"installCommand": "bun install"` di `vercel.json`, namun mempertahankan sinkronisasi `npm` adalah pilihan paling aman karena `buildCommand` sudah `npm run build`).
- **Tindakan & Verifikasi:**
  - Menjalankan `npm install` (sebelumnya diverifikasi via `npm install --dry-run` -> `up to date` tanpa upgrade paket apa pun) untuk menghasilkan `package-lock.json` yang sinkron penuh dengan versi `node_modules` saat ini (yang juga cocok dengan `bun.lock`).
  - Memverifikasi `package.json` dan `bun.lock` tidak berubah.
  - Memverifikasi **`npm ci`** penuh: **PASS** (`added 224 packages, and audited 231 packages in 24s`).
  - Saat push ke GitHub, pastikan `package-lock.json` baru ini di-commit dalam commit terpisah agar menggantikan `package-lock.json` lama yang tidak sinkron.

---

## 8. Risiko Tersisa & Hal yang Belum Bisa Diverifikasi

1. **Verifikasi Visual Browser Langsung (`NOT VERIFIED` di headless browser):**  
   Container environment tidak memiliki `chromium` / `playwright` / `puppeteer` terpasang, sehingga inspeksi visual rendered DOM (`/__dev/status-family-preview`, Light Mode & Dark Mode, viewport mobile 390px, kontras aktual antar-layer setelah kompositing CSS, dan absence of layout shift di browser nyata) **belum dapat diverifikasi secara visual**. Pemeriksaan yang berhasil dilakukan baru sebatas audit statis markup `StatusFamilyPreviewPage.tsx` (grid `gap-3`, padding sel tabel `py-3 px-4`, tidak ada `overflow-hidden` pemotong tepi KPI), `npm run build`, dan HTTP `200` pada endpoint preview dev server.
2. **Pembuatan Commit Git Lokal (`NOT EXECUTED`):**  
   Workspace tidak memiliki direktori `.git`, sehingga commit terpisah per task (Task A, B, C, D, F) harus dilakukan saat menerapkan patch ke clone Git repository lokal/remote.
3. **Koneksi Production Supabase & Deployment Vercel Nyata (`NOT VERIFIED`):**  
   Tidak ada perubahan API/DB/migrasi pada fase ini, dan tidak ada kredensial/akses deployment Vercel atau Supabase production pada ruang lingkup tugas ini.

---

## 9. Rekomendasi Fase Berikutnya

1. Buka `http://localhost:3000/__dev/status-family-preview` secara visual pada browser (mode Light, Dark, dan Mobile 390px), dan opsional perbarui teks deskriptif dev-only di `src/components/dev/StatusFamilyPreviewPage.tsx` baris 301, 313, dan 325 agar selaras dengan tampilan 3D terbaru.
2. Putuskan tindak lanjut **Task E** (izin pembaruan tes usang `backgroundOperations.test.ts` & `staffLeavePhase3.test.ts`, serta penyelarasan tes Sidebar Fase 3A/3C dengan desain Floating Glassmorphism Sidebar yang disetujui).
3. Commit perubahan per task secara terpisah (termasuk `package-lock.json` hasil regenerasi pada commit khusus lockfile) ke repository Git.

---

## Ringkasan 10 Baris

1. Baseline awal tercatat: `337` tes (`326` lulus, `11` gagal = 5 Task D + 6 Task E), `tsc --noEmit` bersih, `vite build` sukses.
2. Task A selesai di `src/index.css`: `.mj-badge-report` tetap utuh; `.mj-badge-verify` & `.mj-badge-work` menjadi 3D token-based tanpa hex literal.
3. Task B selesai di `Badge.tsx` & `src/index.css`: `RoleBadge` kini 3D via `.mj-badge-role` dan `--mj-role-edge` dengan warna/label role tetap utuh.
4. Task C selesai di `src/index.css`: kartu KPI `report`, `verify`, dan `work` memakai tepi 3D extruded, hover lift `-1px`, dan `prefers-reduced-motion`; `DashboardKpiSummaryCards.tsx` aman dari terpotong.
5. Task D selesai: seluruh 5 tes usang pada `task03rColorConsistency`, `fullviewWorkflow`, plus kontrak CSS 3D di `statusFamilyBadgeAndKpi` kini lulus (`22/22`).
6. Verifikasi suite penuh pasca-perubahan: **`338` tes — `332` lulus, `6` gagal** (hanya sisa 6 kegagalan pra-eksis di Task E).
7. Audit Task E (tanpa ubah kode): `backgroundOperations` & `staffLeavePhase3` adalah **(a) tes usang**; 4 tes Sidebar adalah **(c) bentrok dengan Floating Glassmorphism Sidebar** (+ 1 duplikat impor tes).
8. Audit Task F: `vercel.json` memakai `npm run build`; `package-lock.json` diregenerasi via `npm install` tanpa upgrade paket dan **`npm ci` kini lulus penuh** (`224` paket).
9. Build & typecheck akhir bersih: `npx tsc --noEmit`, `npx vite build`, dan `npm run build` (`api/_server.mjs`) sukses.
10. Belum terverifikasi: rendering visual browser nyata pada `/__dev/status-family-preview` (tidak ada Playwright/Chromium di container) serta commit Git (tidak ada `.git` di sandbox).
