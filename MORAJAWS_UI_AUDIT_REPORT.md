# MORAJAWS UI/UX AUDIT REPORT (TASK UI-01)

- **Repository**: `tarnocepak-max/Webc` (`main`)
- **Mode**: READ-ONLY AUDIT (Berdasarkan source code aktual pada `src/` & `shared/`)
- **Total Komponen Terpindai**: 185 file TSX di `src/components/` (~128.423 baris UI TSX)
- **Identitas Visual**: Dark Purple Gloss, Lilac, Maroon untuk semantic danger (dipertahankan)

---

## 1. Ringkasan Eksekutif

Frontend MoraJaws memiliki fondasi desain sistem yang kuat (`ResponsiveModal`, `ResponsiveDataTable`, `KpiCard`, `Badge.tsx` dengan 6 semantic tones, serta isolasi route/role di `src/App.tsx` dan `src/utils/routeAccessGuard.tsx`). Namun, pertumbuhan fitur operasional membuat banyak halaman **padat teks, menumpuk kartu KPI duplikat, membengkakkan komponen tunggal hingga 2.500–4.300 baris, dan menampilkan badge/kolom berlebihan**.

Temuan utama audit lintas seluruh role:
1. **Duplikasi KPI & Metrik Dashboard**: Pada `DashboardOverview.tsx` (lines 71–145), peran `super_admin` dan `dispatch` melihat berturut-turut `OpsCommandHero` (yang di dalamnya sudah memuat `DashboardCommandHub` + `WoDistributionMixCard`/`TotalWoDonutIndicator` + `StitchOpsCommandCenter`/`StitchDispatchWorkspace`), diikuti `DashboardKpiSummaryCards` (`variant="unified_compact"`), lalu `SlaAnalyticsAccordion` (`SlaTelemetryDashboardView`). Angka `totalToday`, `butuhApproval`, `unassigned`, dan `approvedDone` tampil **2–3 kali dalam viewport yang sama**.
2. **Komponen Monolitik**: 10 komponen teratas berukuran **2.650–4.298 baris** (`TextToTableImporter.tsx` 4.298L, `DispatchVerificationDesk.tsx` 4.121L, `LeaderPortal.tsx` 4.076L, `InstallerTicketFullview.tsx` 3.540L, `StitchLeaderCommandHub.tsx` 3.004L). State tabel, filter, helper formatting, modal konfirmasi, dan drawer bertumpuk dalam satu file.
3. **Tabel Terlalu Padat & Badge Bertumpuk**: `OverdueWorkOrdersView.tsx` (11 kolom), `TicketsTable.tsx` (9 kolom + stacked multi-badge di `renderActualStatusBlock`), `WoAssignedTabView.tsx` (12 kolom), `ContractorAreaRecapView.tsx` (10 kolom), dan `ReportDataWOView.tsx` (11 kolom) menumpuk multiple badge per sel (`StatusAgentBadge` + `StatusInstallerBadge` + `StatusApprovalBadge` sekaligus) dan menampilkan kolom sekunder secara default.
4. **Komponen Orphan / Tidak Terpakai & Duplikat**: Ditemukan 5 komponen dengan **0 referensi** di source aktif (`NavigationManagementView.tsx` 1.295L, `StaffLeaveSettingsModal.tsx` 915L, `LoginModal.tsx` 199L, `RocketLandingAnimation.tsx` 202L, `ColoredNavIcon.tsx` 151L) dan beberapa pola duplikasi desk/portal antara `OpsCommandHero` vs `DashboardKpiSummaryCards` serta `LeaderPortal` vs `StitchLeaderCommandHub`.
5. **Aksen & Glassmorphism**: `DispatchVerificationDesk.tsx` masih menyisakan 9 pemakaian class `cyan-/teal-` di luar palet MoraJaws Dark Purple/Lilac, sedangkan `GeoTagCameraCheckInModal.tsx` menggunakan `backdrop-blur` 16 kali dan `TicketDetailModal.tsx` menyusun container berlapis-lapis untuk 1 halaman detail.

---

## 2. Pemetaan Route Berdasarkan Role (`src/App.tsx` & `src/utils/routeAccessGuard.tsx`)

| Role | Route / Tab Aktif | Komponen Entry Utama | Catatan Arsitektur |
|---|---|---|---|
| **SUPERADMIN** | `dashboard`, `tickets`, `overdue_wo`, `monitoring_maps`, `hot_desk_qc` (alias), `verification_desk`, `report_data_wo`, `history_progress`, `contractor_recap`, `sla_monitoring`, `import`, `database`, `data_sync_hub`, `google_sheets`, `data_deletion`, `users`, `management_role`, `management_installer`, `location_basecamp`, `staff_leave`, `attendance_monitoring`, `settings`, `setup_hub`, `ui_builder`, `navigation_config`, `system_health`, `audit_log`, `login_log`, `profile` | `DashboardOverview`, `TicketsTable`, `OverdueWorkOrdersView`, `DatabaseManagementView`, `UserManagementView`, `TextToTableImporter`, `SystemSettings`, `SetupHubView`, `ReportDataWOView`, `MonitoringMapsView`, `TicketDetailModal` | Memiliki akses ke seluruh 5 standalone menu + 5 kategori accordion di `defaultNavigationConfig.ts`. `SetupHubView` juga meng-embed `UserManagementView`, `SystemSettings`, `NavigationConfigView`, `UIConfigurationBuilder`. |
| **DISPATCH** | `dashboard`, `tickets`, `overdue_wo`, `verification_desk`, `hot_desk_qc`, `form_sameday`, `monitoring_maps`, `contractor_recap`, `report_data_wo`, `history_progress`, `sla_monitoring`, `contact_centre`, `whatsapp_center`, `staff_leave`, `attendance_monitoring`, `database` (read/filtered), `profile` | `DashboardOverview` -> `OpsCommandHero` + `StitchDispatchWorkspace` + `DashboardKpiSummaryCards`, `DispatchVerificationDesk`, `TicketsTable`, `OverdueWorkOrdersView`, `MonitoringMapsView`, `FormSamedayView`, `ReportDataWOView`, `ContactCentreView` | `hot_desk_qc` dan `verification_desk` serta tab `verification` di `OpsCommandHero` memanggil `DispatchVerificationDesk` yang sama—menimbulkan duplikasi titik masuk untuk antrean QC yang sama. |
| **LEADER** | `dashboard`, `leader_portal` (`wo_assignment`, `reassign_wo`, `progress_dashboard`, `installer_mgmt`, `quota_settings`, `contractor_recap`), `tickets`, `overdue_wo`, `monitoring_maps`, `staff_leave`, `contact_centre`, `profile` | `DashboardOverview` -> `StitchLeaderCommandHub`, `LeaderPortal` (membungkus `LeaderAssignMatrixPanel`, `LeaderReassignView`, `LeaderProgressDashboardView`, `LeaderTechnicianManagementView`, `QuotaSettingsView`, `ContractorAreaRecapView`), `OverdueWorkOrdersView`, `LeaderBottomNav` | `StitchLeaderCommandHub` (3.004L) mengulang ringkasan antrean assign, radar peta, dan progress teknisi yang juga ada di `LeaderPortal` (4.076L) dan `LeaderProgressDashboardView` (2.612L). |
| **INSTALLER** | Isolated switch di `App.tsx` (lines 1875–1946): `installer_dashboard`, `installer_portal` (WO list), `installer_chat`, `installer_leave`, `profile` + fullscreen `InstallerTicketFullview` + `GeoTagCameraCheckInModal` + `InstallerGpsSyncWidget` | `InstallerDashboardView`, `InstallerPortal`, `InstallerTicketFullview`, `GeoTagCameraCheckInModal`, `InstallerWhatsAppCenter`, `ContactCentreView`, `InstallerBottomNav` | Navigasi paling terisolasi. Namun `InstallerDashboardView` + `InstallerPortal` memiliki kartu WO, banner revisi/redaman, dan filter yang sebagian tumpang tindih; `InstallerTicketFullview` (3.540L) menampung seluruh workflow lapangan dalam 1 komponen. |

---

## 3. Audit Mendalam Per Role & Halaman

### A. SUPERADMIN
1. **Dashboard & Total WO Donut KPI (`DashboardOverview.tsx`, `OpsCommandHero.tsx`, `TotalWoDonutIndicator.tsx`, `WoDistributionMixCard.tsx`, `DashboardKpiSummaryCards.tsx`)**:
   - *Masalah*: `DashboardOverview.tsx:78-113` merender `OpsCommandHero` (dengan `WoDistributionMixCard`/`TotalWoDonutIndicator` + `StitchOpsCommandCenter`) **dan** `DashboardKpiSummaryCards` (`variant="unified_compact"`) secara vertikal berurutan. Angka Total WO, Assigned, Checked-In, Butuh Approval, Approved Done, Pending/Reschedule/Cancel muncul di donut, lalu di 3 headline card, lalu di 8+ compact metric tiles, lalu di `StitchOpsCommandCenter`.
   - *Rekomendasi*: Pertahankan `TotalWoDonutIndicator` sebagai ringkasan distribusi eksklusif (karena menjamin sum segments == totalToday), hilangkan pengulangan counter yang sama di `DashboardKpiSummaryCards` atau jadikan ringkasan 1 baris/expandable secondary panel.
2. **Operational KPI & SLA (`DashboardKpiSummaryCards.tsx` 2.518L, `SlaAnalyticsAccordion.tsx` 121L, `SlaTelemetryDashboardView.tsx` 1.848L)**:
   - *Masalah*: Banyak tile KPI sekunder (`notCheckedIn`, `reportPending`, `reportReschedule`, `reportCancel`) tampil sejajar dengan KPI utama dan teks sublabel deskriptif yang panjang; `SlaTelemetryDashboardView` memuat leaderboard vendor 9 kolom + 2 chart + panel risiko.
   - *Rekomendasi*: Jadikan KPI Tier-1 (Total Hari Ini, Butuh Approval, Belum Assign, Selesai Approved) sebagai primary row; lipat sub-metrik report dan SLA breakdown ke tab/accordion dengan definisi denominator eksplisit.
3. **Monitoring (`MonitoringMapsView.tsx` 2.650L, `DatabaseSyncMonitoringView.tsx` 645L)**:
   - *Masalah*: Header monitoring memiliki strip filter bertumpuk (search + status chips + contractor + legend GPS/cluster + panel inspector) yang menyisakan tinggi viewport terbatas untuk kanvas peta Leaflet pada laptop/tablet.
   - *Rekomendasi*: Ringkas filter peta ke 1 toolbar baris + drawer detail kanan/bawah on-select.
4. **Database Application (`DatabaseManagementView.tsx` 1.373L, `DataDeletionManagementView.tsx` 2.736L, `ManagementDataPortal.tsx` 1.033L, `TextToTableImporter.tsx` 4.298L)**:
   - *Masalah*: Terdapat **tumpang tindih fungsi** antara `DatabaseManagementView` (Master WO Database, Import History, Duplicate Checker, Data Validation, Data Archive, Data Deletion, Audit Log) dan `ManagementDataPortal` (Dashboard kualitas data, WO Data tab, Import Validation). `TextToTableImporter.tsx` sepanjang 4.298 baris memuat tab Import, Export (3 template), dan History Delete sekaligus dengan instruksi panjang & card berlapis.
   - *Rekomendasi*: Pisahkan sub-modul `TextToTableImporter` (Import runner, Export builder, Purge panel) ke komponen terpisah; ringkas copy instruksi menjadi ringkasan 2–3 poin.
5. **User & Contractor Management (`UserManagementView.tsx` 2.944L, `ManagementRoleView.tsx` 1.109L, `SystemSettings.tsx` 2.714L, `LocationBasecampView.tsx` 177L)**:
   - *Masalah*: `UserManagementView.tsx` mencampur manajemen akun, role permissions preview, mass password reset, dan filter bertingkat; `SystemSettings.tsx` sepanjang 2.714 baris memuat contractor management, canonical header mappings, SLA settings, dan general config dalam satu file raksasa.
   - *Rekomendasi*: Pertahankan seluruh modal & validasi RBAC, pecah sub-tab ke lazy subcomponents, dan sederhanakan deskripsi header yang mengulang nama tab.
6. **Reports & Settings (`ReportDataWOView.tsx` 1.057L, `SetupHubView.tsx` 765L, `NavigationConfigView.tsx` 2.917L, `UIConfigurationBuilder.tsx` 2.028L)**:
   - *Masalah*: `ReportDataWOView` menampilkan 11 kolom tabel secara default termasuk beberapa kolom remarks panjang; `NavigationConfigView` (2.917L) dan `NavigationManagementView` (1.295L, `refs=0`) adalah **duplikat legacy** untuk pengaturan menu yang sama.
   - *Rekomendasi*: Arsipkan/hapus `NavigationManagementView.tsx` (setelah verifikasi final tidak ada dynamic route), pertahankan `NavigationConfigView` dan `SetupHubView`.
7. **Work Order Fullview (`TicketDetailModal.tsx` 2.112L)**:
   - *Masalah*: `TicketDetailModal` merender kartu nested untuk Customer Info, Location/Map (`WorkOrderLocationsCard` + `GeoLocationMiniMap`), Network/FAT/OLT, Assignment, Technical Report, Evidence Grid, Approval Decision, dan LiveChat dalam satu scroll modal panjang.
   - *Rekomendasi*: Gunakan tab ringkas atau collapsible section default-tertutup untuk "Network Specs" dan "Audit/Activity History" sementara Aksi Approval/Assign/Chat tetap 1 klik.

### B. DISPATCH
1. **Dashboard, Approval Monitoring, Daily Approval (`OpsCommandHero.tsx`, `StitchDispatchWorkspace.tsx` 994L, `DispatchVerificationDesk.tsx` 4.121L)**:
   - *Masalah*: `DispatchVerificationDesk.tsx` dapat diakses dari 3 jalur: tab `Antrean Verifikasi QC` di `OpsCommandHero`, route `verification_desk`, dan route `hot_desk_qc`. Selain itu, `DispatchVerificationDesk` merender KPI queue header, filter chips, 12-item split queue, evidence lightbox, 4-item QC checklist, **dan** modal konfirmasi di 1 file 4.121 baris serta masih memiliki 9 kelas `cyan-/teal-`.
   - *Rekomendasi*: Jadikan 1 komponen terstruktur (split queue card + inspector panel), buang warna aksen `cyan-/teal-` ke Dark Purple/Lilac, pertahankan seluruh QC checklist, approval outcome (`Done/Pending/Reschedule/Cancel`), revision remarks, dan audit trail.
2. **WO Assignment & Monitoring (`TicketsTable.tsx` 1.519L, `WoAssignedTabView.tsx` 972L, `OverdueWorkOrdersView.tsx` 1.756L)**:
   - *Masalah*: `TicketsTable.tsx` memiliki dua tab (`Ticket MyRepublic` & `WO Assigned` via `WoAssignedTabView`). Di `TicketsTable` (lines 955–957 & 1337–1348), satu baris menampilkan hingga 3–4 badge status bertumpuk (`StatusApprovalBadge` + `StatusAgentBadge` + `StatusInstallerBadge`). Di `OverdueWorkOrdersView.tsx`, 5 kartu summary di atas tabel memakan tinggi layar sebelum Dispatch melihat daftar WO overdue.
   - *Rekomendasi*: Tampilkan **1 Status Primer** yang paling relevan per konteks + indikator sekunder ringkas; ringkas summary strip Overdue menjadi bar KPI 1-baris horizontal pada desktop / 2x2 grid ringkas di mobile; pertahankan `DispatchApprovalReviewModal` & `ReopenTicketModal`.
3. **Monitoring Maps & HOT DESK QC & Reports (`MonitoringMapsView.tsx`, `FormSamedayView.tsx` 307L, `HistoryProgressReportView.tsx` 832L)**:
   - *Masalah*: `FormSamedayView.tsx` sudah cukup ringkas (307L), sedangkan `HistoryProgressReportView.tsx` menumpuk 9 kolom dengan teks panjang pada `reasonRemarks` dan `approverNotes`.

### C. LEADER
1. **Dashboard & Leader Progress (`StitchLeaderCommandHub.tsx` 3.004L, `LeaderProgressDashboardView.tsx` 2.612L)**:
   - *Masalah*: Kedua komponen ini bersama-sama mencapai **5.616 baris** dan sama-sama menampilkan KPI progress tim, distribusi status installer, antrean WO area leader, dan export. `StitchLeaderCommandHub` juga menyertakan peta mini `SectorGeofenceMiniRadar` dan modal quick-assign yang mirip dengan `LeaderPortal`.
   - *Rekomendasi*: Konsolidasikan sumber data metrik via `computeSharedOperationalMetrics`, ringkas card header berulang di `LeaderProgressDashboardView`, dan pertahankan `LeaderBottomNav` pada mobile.
2. **Assign WO & Reassign WO (`LeaderPortal.tsx` 4.076L, `LeaderAssignMatrixPanel.tsx` 1.131L, `LeaderReassignView.tsx` 1.885L, `LeaderTwoStepReassignModal.tsx` 920L)**:
   - *Masalah*: `LeaderPortal.tsx` berukuran 4.076L dengan 22 `<th>` across embedded tables + filter bar + slot matrix + upload assign modal. `LeaderReassignView.tsx` memakai split layout 8+4 kolom yang cukup baik, tetapi tabel kirinya tetap memuat 9+ kolom sehingga memaksa horizontal scroll di viewport `xl` ke bawah.
   - *Rekomendasi*: Kolaps kolom sekunder (`Tanggal WO`, `ID Customer`, `Category`) ke detail baris atau tooltip/preview panel kanan yang sudah tersedia di `LeaderReassignView`.
3. **Technician Management, Contractor Area Recap, Quota Management (`LeaderTechnicianManagementView.tsx` 1.161L, `ContractorAreaRecapView.tsx` 1.660L, `QuotaSettingsView.tsx` 786L)**:
   - *Masalah*: `ContractorAreaRecapView.tsx` memuat 10 kolom angka statistik berderet + search + 2 sub-view. `QuotaSettingsView` sudah relatif terfokus (786L), namun penjelasan slot & limit dapat dipersingkat menjadi badge ringkas.

### D. INSTALLER
1. **Installer Dashboard & Work Order List (`InstallerDashboardView.tsx` 1.506L, `InstallerPortal.tsx` 1.263L)**:
   - *Masalah*: Pada `InstallerPortal` (lines 774–860 & variant lainnya), setiap kartu WO memiliki header 3-4 badge sekaligus (`StatusBadge` report + `StatusApprovalBadge` + `StatusInstallerBadge`), inner rounded container bertingkat untuk alamat (`WorkOrderAddressBlock`), lalu inner grid 2x2 untuk slot/OPM/waktu/check-in, lalu footer foto/FAT + action button—terlalu banyak border bersarang untuk layar Android 360px.
   - *Rekomendasi*: Gunakan flat divider antar blok di dalam 1 kartu WO (tanpa nested border box di dalam kartu), batasi maks 2 badge pada header kartu (Status Operasional Primer + Status Approval/Revisi jika relevan).
2. **Work Order Detail, Check-in, Progress Report, Photo Evidence (`InstallerTicketFullview.tsx` 3.540L, `GeoTagCameraCheckInModal.tsx` 1.405L, `PhotoEvidenceMatrixSection.tsx` 789L)**:
   - *Masalah*: `InstallerTicketFullview.tsx` (3.540L) menggabungkan header WO, quick copy, alamat, pre-check-in, check-in kamera/GPS, timer durasi kerja, barcode scanner, form laporan teknis + OPM/dropcore, matrix 8 slot foto, BAST signature, QC confirm sheet, dan floating live chat. `GeoTagCameraCheckInModal` memakai 16 lapis `backdrop-blur`.
   - *Rekomendasi*: Pertahankan **seluruh** step check-in GPS, 8 slot foto evidence, speedtest/OPM validation, dan BAST signature (protected business logic). Sederhanakan tampilan dengan stepper progres 4 langkah yang konsisten (Check-In -> Bukti Foto -> Teknis & OPM -> Selesai/Kendala) tanpa nested `<details>` + summary box berulang.
3. **Chat & GPS Monitoring (`ContactCentreView.tsx` 1.639L, `TicketLiveChat.tsx` 468L, `InstallerGpsSyncWidget.tsx` 253L)**:
   - *Masalah*: `ContactCentreView.tsx` (1.639L) memadukan list percakapan, kategori badge, composer, attachment preview, dan side drawer detail (`ContactTicketDetailDrawer` 598L). Pada mobile, header percakapan memakan ruang vertikal cukup tinggi sebelum stream chat.

---

## 4. Temuan Lintas Komponen (Text, Container, Badge, Button, KPI)

| Kategori Audit | Masalah Dominan | Contoh File & Line | Rekomendasi Utama |
|---|---|---|---|
| **Text Audit** | Subtitle & deskripsi operasional panjang mengulang judul menu; teks badge/label menduplikasi ikon/kolom sebelah | `DashboardKpiSummaryCards.tsx:506-513`, `TextToTableImporter.tsx:180-190`, `OverdueWorkOrdersView.tsx:860-900` | Hapus subtitle deskriptif yang hanya mengulang judul halaman; pertahankan label WIB & peringatan validasi bisnis. |
| **Card & Container** | Nested card 3–4 lapis (`bg-white` -> `card-3d-lavender` -> `bg-surface-soft rounded-xl border` -> inner pill) | `InstallerPortal.tsx:809-854`, `TicketDetailModal.tsx`, `OpsCommandHero.tsx` | Gunakan `border-t` separator datar di dalam card utama alih-alih sub-box berbingkai di dalam kartu. |
| **Badge & Icon** | 3 status badge ditumpuk dalam 1 sel/header + ikon dekoratif di judul/tombol + sisa warna cyan/teal | `TicketsTable.tsx:514-530`, `OverdueWorkOrdersView.tsx`, `DispatchVerificationDesk.tsx` (9 `cyan-/teal-`) | Maksimal 1 Status Primer + 1 Approval badge per baris/kartu; hilangkan kelas `cyan-/teal-`. |
| **Button & Action** | Aksi sekunder (`Copy WO`, `Maps`, `WhatsApp`, `History`) tampil berjejer di row/header atau terduplikasi di hero & sidebar | `LeaderPortal.tsx:2289-2320`, `OverdueWorkOrdersView.tsx:772-830` | Pertahankan `ActionDropdownMenu` sebagai satu pintu aksi sekunder di desktop; sediakan max 2 tombol utama pada mobile card. |
| **KPI & Chart** | Angka `totalToday`, `butuhApproval`, `unassigned`, `approvedDone` diulang di Hero, Donut, Cards, dan Queue Tab | `DashboardOverview.tsx:78-115`, `OpsCommandHero.tsx:518-650`, `DashboardKpiSummaryCards.tsx:487-680` | Satukan hierarki KPI menjadi 1 Donut/Summary strip + maksimal 4 KPI inti; sembunyikan breakdown sekunder ke accordion/tab. |

---

## 5. Daftar Elemen Wajib Dipertahankan (Protected Business Logic)

Sesuai `MORAJAWS_PROJECT_RULES.md` dan aturan audit UI-01, elemen berikut **DILARANG dihapus/diubah logikanya**:
1. **RBAC & Route Guards**: `AppMainRouteSwitch`, `routeAccessGuard.tsx`, `menuAccessRules.ts`, isolasi role Installer (`App.tsx:1875-1946`), serta scope Kontraktor/Area/Leader.
2. **Lifecycle & Status WO**: Pemisahan `statusWOAgent`, `statusWOInstaller`, `reportStatusLabel`, dan `approvalStatus` (`BUTUH APPROVAL`, `APPROVED`, `REJECTED`, `REVISI`) di `woLifecycleService.ts` & `Badge.tsx`.
3. **Appointment Date WIB & Overdue Rules**: Logika `Asia/Jakarta` (WIB), kalkulasi `overdueDays` / duration bucket (`1_day`, `2_3_days`, `4_7_days`, `gt_7_days`), serta flow pembuatan WO pengganti (`-RS1`, `-RS2`) yang menjaga WO lama tetap tersimpan sebagai histori (`isRescheduledSuperseded`).
4. **Field Compliance & Evidence**: Check-In Kamera + Geotag GPS (`GeoTagCameraCheckInModal`), 8 slot photo evidence (`PhotoEvidenceMatrixSection`), validasi OPM/ONT/Speedtest, dan tanda tangan BAST pelanggan.
5. **Audit & Keamanan**: Protected soft-delete WO IDs, audit log logging (`AuditLogViewer`), `LeaveOverrideConfirmModal`, serta konfirmasi destruktif `SuperAdminDeleteModal`.
