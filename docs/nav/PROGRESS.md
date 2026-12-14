# MoraJaws Navigation Consolidation (`feat/nav-consolidation`) — Progress Summary

**Terakhir Diperbarui:** 2026-12-14  
**Status Saat Ini:** Tahap 3 — Commit 2 **SELESAI** (termasuk 7 verifikasi & perbaikan bersyarat). **Menunggu persetujuan PO sebelum memulai Commit 3.**

---

## 1. Ringkasan Tahapan (Selesai vs Sisa)

| Tahap / Commit | Judul / Ruang Lingkup | Status | Artefak / Patch |
|---|---|---|---|
| **Tahap 1** | Audit Navigasi, Route Guard, RBAC & Duplikasi UI | **SELESAI** | `docs/nav/01_AUDIT.md`, `docs/nav/KNOWN_ISSUES.md` |
| **Tahap 2** | Desain 7 Grup Domain, Matriks 4 Role × Menu & Pemetaan Alias | **SELESAI** | `docs/nav/02_DESIGN.md`, `docs/nav/patches/tahap-2.patch` |
| **Tahap 3 — Commit 1** | Security Guard Fix (`evaluateRouteAccess` untuk `leader_portal`, `wo_assignment`, `reassign_wo`, `report_data_wo`, `history_progress`, `progress_dashboard` + `navigateTo` redirect) | **SELESAI** | `docs/nav/patches/tahap-3-commit-1.patch` |
| **Tahap 3 — Commit 2** | Ekstraksi `QuotaSettingsView.tsx`, hapus sub-tab duplikat `LeaderPortal.tsx`, integrasi `Tim Teknisi` di `ManagementInstallerView.tsx`, + 7 poin verifikasi/perbaikan bersyarat | **SELESAI (Menunggu ACC PO)** | `docs/nav/patches/tahap-3-commit-2.patch` (inkremental di atas Commit 1) |
| **Tahap 3 — Commit 3** | Konsolidasi Sidebar 7 Grup, hapus `form_sameday` dari `super_admin`, re-surface `management_data_portal`, `report_installer` → `contractor_recap`, mode RO `installer_mgmt` untuk `super_admin`, update highlight `Sidebar.tsx` | **SISA (BELUM DIMULAI)** | *Menunggu persetujuan PO setelah review Commit 2* |
| **Tahap 4 — Commit 4** | Hapus modul navigasi orphan (`NavigationContext`, `defaultNavigationConfig`, `navigationService`, `NavigationManagementView`) setelah verifikasi `0` import aktif | **SISA (BELUM DIMULAI)** | *Setelah Commit 3 selesai & terverifikasi* |

---

## 2. Rekap Keputusan (PO Binding Decisions)

### Keputusan Baseline (`DEC-01` s.d. `DEC-09` dari `docs/nav/02_DESIGN.md`)
- **DEC-01:** Kegagalan baseline subtest Fase 3C (`tests/sidebarBaselineSnapshot.test.ts:369`, 166 kelas `dark:*-[#hex]` pada `navIconPalette.ts`) dicatat sebagai *known issue* di `docs/nav/KNOWN_ISSUES.md` (**JANGAN diperbaiki** pada pekerjaan konsolidasi navigasi).
- **DEC-02:** Pelacakan tanpa `.git` lokal menggunakan daftar file berubah dan patch berurutan (`docs/nav/patches/tahap-*.patch`) per tahap/commit.
- **DEC-03:** `LeaderPortal` dipecah; `quota_settings` menjadi komponen mandiri `QuotaSettingsView.tsx`; seluruh 7 route lama (`leader_portal`, `wo_assignment`, `reassign_wo`, `dashboard`, `progress_dashboard`, `installer_mgmt`, `contractor_recap`) tetap terbuka via alias/route.
- **DEC-04:** RBAC `dispatch` mengikuti backend `requireSuperAdmin`; tidak membuka endpoint backend baru.
- **DEC-05:** `installer_mgmt` untuk `super_admin` dijadikan read-only (sudah mulai diamankan di registrasi installer pada Commit 2; pembatasan row-action edit/reset diselesaikan penuh di Commit 3); `form_sameday` eksklusif `dispatch` (Commit 3).
- **DEC-06:** `report_installer` diarahkan sebagai alias ke `contractor_recap`; `management_data_portal` di-resurface khusus `super_admin` (Commit 3).
- **DEC-07:** Orphan navigation dihapus pada Commit 4 terakhir; `import` di Work Order Management, `monitoring_maps` di Workforce & Contractor (Commit 3).
- **DEC-08:** Security Guard Fix diselesaikan lebih dahulu pada Commit 1 memakai `evaluateRouteAccess` dan aturan `menuAccessRules` yang sudah ada.
- **DEC-09:** Endpoint backend `PUT/PATCH /api/installers/:id` di `server.ts` tidak diubah pada konsolidasi navigasi ini (`KI-02`).

### Perbaikan & Keputusan Teknis Tambahan Saat Verifikasi Bersyarat Commit 2
1. **Ekstraksi `AppMainRouteSwitch` (`src/App.tsx:282-965`):** Dipindahkan apa adanya dari `MainLayout.renderContent()` (`55` `case` branch + `default`, total `App.tsx` = `64` branch / `59` route ID unik + `2` blok redirect `schedule`/`schedule_calendar` = `61` route ID) dengan props opsional `*Override` khusus unit/SSR test agar routing bisa diuji tanpa me-mount konteks penuh `MainLayout`.
2. **Timer Auto-Redirect Stabil (`useRef`):** `RestrictedAccessView` (`src/utils/routeAccessGuard.tsx:385-404`) dan `AccessDeniedRedirectView` (`src/App.tsx:198-226`) kini menyimpan `onRedirect` ke `onRedirectRef` sehingga `useEffect` timer tidak di-reset saat komponen induk mengalami re-render dengan callback inline baru.
3. **Pembatasan Registrasi Installer untuk `super_admin`:** Menutup celah UI pada sub-tab `Tim Teknisi` di `ManagementInstallerView.tsx:1037` (`canRegisterInstaller={isLeader}`) dan `LeaderTechnicianManagementView.tsx` agar tombol `+ Tambah Teknisi`, form registrasi inline, dan handler `onRegisterInstaller` tidak tersedia bagi `super_admin` (selaras dengan backend `403 INSTALLER_REGISTRATION_FORBIDDEN_FOR_SUPERADMIN`), sementara `leader` tetap memiliki izin registrasi penuh.
4. **Patch Inkremental Commit 2:** `docs/nav/patches/tahap-3-commit-2.patch` dibuat bersih sebagai diff inkremental langsung di atas state pasca `tahap-3-commit-1.patch` (menghilangkan trailing whitespace pada baris kosong `src/App.tsx`) dan terverifikasi lulus `git apply --check` secara berurutan (`tahap-3-commit-1.patch` → `tahap-3-commit-2.patch`).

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
