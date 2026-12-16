# MORAJAWS UI REDESIGN & SIMPLIFICATION PRIORITY ROADMAP (TASK UI-01)

- **Prinsip Eksekusi**: Tahap 0 adalah fitur operasional mendesak (Task 2: Bulk Reschedule Overdue WO) yang diimplementasikan terlebih dahulu tanpa mengubah arsitektur global lain. Tahap P0–P3 selanjutnya adalah peta jalan perbaikan hasil audit UI-01.
- **Aturan Ketat**: Setiap perubahan UI bertahap **wajib** mempertahankan RBAC, definisi KPI WIB, workflow approval/check-in/evidence, dan audit logging.

---

## Priority Matrix Ringkas

| Priority | Fokus Utama | Dampak Operasional | Estimasi Risiko Regresi |
|---|---|---|---|
| **P0** | Eliminasi duplikasi KPI Dashboard, penyederhanaan kartu Installer Android, perbaikan blur kamera, & modularisasi `DispatchVerificationDesk` (hilangkan `cyan-/teal-`). | Kecepatan akses tugas lapangan & verifikasi QC naik signifikan; beban render Android turun. | Low–Medium |
| **P1** | Penyederhanaan kolom tabel (`OverdueWorkOrdersView`, `WoAssignedTabView`, `LeaderReassignView`), konversi raw `<table>` ke responsive cards, pembersihan 5 komponen unused (`refs=0`), & tabulasi `TicketDetailModal` + `TextToTableImporter`. | Menghilangkan horizontal scroll konstan di laptop/tablet dan mengurangi waktu scroll detail tiket. | Low–Medium |
| **P2** | Konsolidasi overlap `LeaderProgressDashboardView` vs `StitchLeaderCommandHub` dan `ManagementDataPortal` vs `DatabaseManagementView`; ringkas kolom laporan (`ReportDataWOView`, `ContractorAreaRecapView`); kompak-kan header `ContactCentreView` & `MonitoringMapsView`. | Struktur kode berkurang ~10.000+ LOC duplikat; pemeliharaan lintas role jauh lebih cepat. | Medium |
| **P3** | Pemecahan file monolitik admin berisiko rendah (`SystemSettings`, `UserManagementView`, `DataDeletionManagementView`, `NavigationConfigView`) menjadi sub-modul terpisah. | Maintainability & code-splitting bundle Vite lebih optimal. | Low |

---

## Gelombang Implementasi yang Direkomendasikan

### Wave 1 — Quick Wins & Mobile Ergonomics (Risiko Rendah, Dampak Tinggi — **P0/P1**)
1. **Hapus 5 Komponen Dead Code (`refs=0`)**:
   - `NavigationManagementView.tsx` (1.295L), `StaffLeaveSettingsModal.tsx` (915L), `RocketLandingAnimation.tsx` (202L), `LoginModal.tsx` (199L), `ColoredNavIcon.tsx` (151L) -> pengurangan **2.762 baris** kode mati instan (dengan verifikasi akhir test suite).
2. **Bersihkan Anomali Tema & Blur Berlebih**:
   - Ganti 9 kelas `cyan-/teal-` di `DispatchVerificationDesk.tsx` menjadi palet Purple Gloss / Lilac / Semantic tone dari `Badge.tsx`.
   - Kurangi `backdrop-blur` bertumpuk di `GeoTagCameraCheckInModal.tsx` (dari 16 menjadi <=2 pada container luar saja).
3. **Sederhanakan Kartu Mobile Installer (`InstallerPortal.tsx`) & Summary Overdue Mobile (`OverdueWorkOrdersView.tsx`)**:
   - Hapus inner nested border box di kartu WO Installer, batasi 2 badge status pada header kartu.
   - Ubah 5 kartu summary Overdue di mobile menjadi filter chip strip horizontal agar daftar WO langsung muncul di *above-the-fold*.
4. **Sembunyikan Elemen Dekoratif di Mobile**:
   - Sembunyikan `CommandHubGraphic.tsx` pada `< md`, hilangkan teks subtitle yang mengulang judul tab.

### Wave 2 — Pengurangan Kepadatan Tabel & Dashboard (**P0/P1**)
1. **Deduplikasi KPI Dashboard (`DashboardOverview.tsx`, `OpsCommandHero.tsx`, `DashboardKpiSummaryCards.tsx`)**:
   - Satukan Headline KPI + Donut `TotalWoDonutIndicator` menjadi 1 lapisan utama; jadikan detail breakdown sekunder lipatan opsional tanpa mengubah `WOKpiSummary` API maupun `WOKpiFilterKey` drilldown.
2. **Standarisasi Kolom Tabel Default (`<= 7–8` kolom)**:
   - `WoAssignedTabView.tsx`: 12 -> 7 kolom default visible (+ column toggle untuk sisanya).
   - `LeaderReassignView.tsx`: 10 -> 6 kolom di tabel kiri (detail lain pindah ke panel preview kanan).
   - `OverdueWorkOrdersView.tsx`: 11 -> 8 kolom default (termasuk kolom checkbox seleksi bulk).
   - `TicketsTable.tsx` & `ReportDataWOView.tsx`: batasi tinggi remarks/alamat + max 2 badge status per sel.
3. **Tabulasi `TicketDetailModal.tsx`**:
   - Pisahkan section Overview/Aksi, Teknis/Foto, LiveChat, dan Histori menjadi tab ringkas dengan sticky footer aksi.

### Wave 3 — Refactoring Monolith & Konsolidasi Portal (**P1/P2**)
1. **Pecah 5 Komponen >2.500 Baris**:
   - `TextToTableImporter.tsx` (4.298L) -> 3 sub-komponen tab lazy.
   - `DispatchVerificationDesk.tsx` (4.121L) -> Queue, Inspector, Decision Modal.
   - `LeaderPortal.tsx` (4.076L) -> Tab router tipis mendelegasikan ke panel masing-masing.
   - `InstallerTicketFullview.tsx` (3.540L) -> Stepper 4 fase lapangan.
   - `StitchLeaderCommandHub.tsx` (3.004L) + `LeaderProgressDashboardView.tsx` (2.612L) -> berbagi widget progress & metrik terpusat.
2. **Konvergensi Portal Data Admin**:
   - Konsolidasikan fitur tumpang tindih antara `ManagementDataPortal.tsx` dan `DatabaseManagementView.tsx`.

### Wave 4 — Pemecahan Admin Settings & Telemetry (**P3**)
- Modularisasi `UserManagementView.tsx`, `SystemSettings.tsx`, `DataDeletionManagementView.tsx`, `NavigationConfigView.tsx`, dan migrasi tabel statis terakhir (`ReportDataWOView`, `ContractorAreaRecapView`) ke `ResponsiveDataTable`.

---

## Ringkasan Metrik Target Setelah Roadmap Selesai

| Indikator | Kondisi Saat Ini (Audit) | Target Pasca-Simplifikasi |
|---|---|---|
| Kolom tabel default rata-rata | 9–12 kolom | **6–8 kolom** (sisanya optional / drawer) |
| Badge status per baris / kartu | 3–4 badge bertumpuk | **1–2 badge** (primer + approval/blocker) |
| Pengulangan KPI Dashboard | 3 lapis identik | **1 sumber headline + 1 donut eksklusif** |
| Komponen dead code (`refs=0`) | 5 file (2.762 LOC) | **0 file** |
| Komponen monolitik >2.500 LOC | 13 file | **0 file** (dipecah modular per domain) |
