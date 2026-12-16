# MORAJAWS COMPONENT INVENTORY (TASK UI-01)

- **Scope**: Seluruh `185` file komponen `.tsx` di `src/components/` (`~128.423` total baris kode).
- **Metode Verifikasi**: Pemindaian AST/import & referensi simbol di seluruh `src/` dan `server/` (bukan tebakan nama file).
- **Klasifikasi**: `Essential` | `Shared reusable` | `Duplicate` | `Redundant` | `Decorative only` | `Legacy` | `Unused` | `Needs refactoring`

---

## 1. Ringkasan Statistik Inventory

| Metrik | Jumlah | Keterangan |
|---|---|---|
| Total Komponen (`src/components/**/*.tsx`) | **185** | ~128.423 LOC total |
| Komponen `>= 1.500` baris (**Needs refactoring**) | **25** | Menyumbang >50% kompleksitas UI |
| Komponen Shared Reusable Inti (`>= 3` importer aktif) | **28** | Termasuk `Badge`, `ResponsiveModal`, `Header`, `Sidebar`, `AnimatedCount`, `PaginationBar`, `TableSelectionToolbar` |
| Komponen **Unused (0 referensi aktif)** | **5** | Dikonfirmasi 0 importer di `src/` maupun `server/` |
| Komponen **Test-only / Preview** | **2** | `SidebarFilters.tsx` (1 ref di `server/uiOptimization.test.ts`), `StatusFamilyPreviewPage.tsx` (hanya `main.tsx` dev preview) |

---

## 2. Top 25 Komponen Terbesar (Monolithic Candidates — Needs Refactoring)

| # | Komponen | LOC | Refs | Role Utama | Klasifikasi | Kondisi State/Props/API & Catatan |
|---|---|---|---|---|---|---|
| 1 | `textToTable/TextToTableImporter.tsx` | 4.298 | 3 | Superadmin | Essential + **Needs refactoring** | Menggabungkan parser Excel/text, preview modal, import job runner (`enterpriseImportService`), 3 format export, dan tab purge 7 hari dalam 1 komponen (>30 `useState`). |
| 2 | `dashboard/DispatchVerificationDesk.tsx` | 4.121 | 2 | Dispatch, Superadmin | Essential + **Needs refactoring** | Mengelola KPI summary, queue filter, split queue, lightbox evidence, QC checklist 4 item, approve/reject/reschedule modal, & bulk action. Masih memuat 9 kelas `cyan-/teal-`. |
| 3 | `portals/LeaderPortal.tsx` | 4.076 | 4 | Leader | Essential + **Needs refactoring** | Hub tab Leader (Assign, Reassign, Progress, Installer Mgmt, Quota, Recap), 22 `<th>` tag, slot filter, export Excel, WA template builder. |
| 4 | `portals/InstallerTicketFullview.tsx` | 3.540 | 3 | Installer | Essential + **Needs refactoring** | Seluruh alur kerja lapangan (hydrating detail, check-in, barcode scanner, form report, 8 foto slot, speedtest, BAST, livechat modal, draft localStorage). |
| 5 | `portals/StitchLeaderCommandHub.tsx` | 3.004 | 1 | Leader | Duplicate / **Needs refactoring** | Mengulang ringkasan antrean, progress tim, radar peta Leaflet (`SectorGeofenceMiniRadar`), dan quick-assign yang tumpang tindih dengan `LeaderPortal`. |
| 6 | `users/UserManagementView.tsx` | 2.944 | 5 | Superadmin | Essential + **Needs refactoring** | CRUD user, contractor/area scoping, status lock, password reset, role filter, tabel `ResponsiveDataTable`. |
| 7 | `setup/NavigationConfigView.tsx` | 2.917 | 1 | Superadmin | Essential + **Needs refactoring** | Editor konfigurasi menu dinamis + drag/order + preview; menduplikasi `NavigationManagementView.tsx` yang sudah unused. |
| 8 | `database/DataDeletionManagementView.tsx` | 2.736 | 1 | Superadmin | Essential + **Needs refactoring** | Soft-delete, restore, audit log verifikasi DB, & proteksi 3 WO ID terlindungi (`28` `<th>` tags across sub-tables). |
| 9 | `settings/SystemSettings.tsx` | 2.714 | 2 | Superadmin | Essential + **Needs refactoring** | Contractor CRUD, Header Mapping catalog, general app config, SLA settings dalam 1 komponen. |
| 10 | `maps/MonitoringMapsView.tsx` | 2.650 | 3 | Superadmin, Dispatch, Leader | Essential + **Needs refactoring** | Peta Leaflet cluster/marker, tracking GPS teknisi, filter bar padat, drawer detail WO. |
| 11 | `portals/LeaderProgressDashboardView.tsx` | 2.612 | 1 | Leader | Essential + **Needs refactoring** | Monitor progress teknisi + KPI + tabel 9 kolom + export Excel. Sebagian metrik tumpang tindih dengan `StitchLeaderCommandHub`. |
| 12 | `dashboard/DashboardKpiSummaryCards.tsx` | 2.518 | 2 | Superadmin, Dispatch, Leader | Redundant overlap + **Needs refactoring** | Dipakai di `DashboardOverview` setelah `OpsCommandHero`—mengulang metric tile yang sudah tampil di `OpsCommandHero` & `WoDistributionMixCard`. |
| 13 | `leave/StaffLeaveScheduleView.tsx` | 2.476 | 1 | Superadmin, Dispatch, Leader | Essential + **Needs refactoring** | Jadwal cuti/grup teknisi + roster tab + auto-schedule preview. |
| 14 | `tickets/TicketDetailModal.tsx` | 2.112 | 1 | All (non-installer / modal) | Essential + **Needs refactoring** | Detail 46+ field whitelist, map mini, technical report, evidence zoom, approval form, reopen modal, history, & livechat. |
| 15 | `users/ManagementInstallerView.tsx` | 2.055 | 1 | Superadmin | Essential + **Needs refactoring** | Profil teknisi, absensi tab, metrik performa, aksi admin. |
| 16 | `uiBuilder/UIConfigurationBuilder.tsx` | 2.028 | 1 | Superadmin | Essential + **Needs refactoring** | Live editor tema, density, preset kolom tabel, konfigurasi Android/PC. |
| 17 | `portals/LeaderReassignView.tsx` | 1.885 | 1 | Leader | Essential + **Needs refactoring** | Split 8+4 grid, 9+ kolom tabel, mobile cards, `LeaderTwoStepReassignModal`. |
| 18 | `sla/SlaTelemetryDashboardView.tsx` | 1.848 | 2 | Superadmin, Dispatch | Essential + **Needs refactoring** | Leaderboard vendor 9 kolom, chart distribusi SLA, trigger `SlaActionModals`. |
| 19 | `tickets/OverdueWorkOrdersView.tsx` | 1.756 | 3 | Superadmin, Dispatch, Leader | Essential + **Needs refactoring** | Daftar WO Overdue + Exception tab, 5 kartu ringkasan, 11 kolom tabel, modal single reschedule & two-step reassign. |
| 20 | `settings/EmailNotificationCenterView.tsx` | 1.719 | 1 | Superadmin | Essential + **Needs refactoring** | Pengaturan SMTP/notifikasi email, template & log pengiriman. |
| 21 | `reports/ContractorAreaRecapView.tsx` | 1.660 | 1 | Superadmin, Dispatch, Leader | Essential + **Needs refactoring** | Rekap 10 kolom per vendor/area + bar completion rate + export. |
| 22 | `contact/ContactCentreView.tsx` | 1.639 | 3 | Dispatch, Leader, Installer | Essential + **Needs refactoring** | Inbox LiveChat terpusat, filter kategori, thread percakapan, & drawer detail WO. |
| 23 | `dashboard/StitchOpsCommandCenter.tsx` | 1.579 | 1 | Superadmin | Essential + **Needs refactoring** | Telemetry KPI & Critical WO Feed di dalam `OpsCommandHero` untuk Superadmin. |
| 24 | `tickets/TicketsTable.tsx` | 1.519 | 1 | Superadmin, Dispatch, Leader | Essential + **Needs refactoring** | Ticket MyRepublic daily table (9 cols) + drilldown KPI + tab wrapper ke `WoAssignedTabView`. |
| 25 | `portals/InstallerDashboardView.tsx` | 1.506 | 1 | Installer | Essential + **Needs refactoring** | Command hub installer, kartu Hero "Pekerjaan Aktif", kartu "Tugas Baru", kartu KPI bucket, modal bantuan/kendala. |

---

## 3. Komponen Shared Reusable Inti (Wajib Dipertahankan)

| Komponen | LOC | Importers | Fungsi & Kepatuhan |
|---|---|---|---|
| `common/Badge.tsx` | 888 | 49 | Sumber tunggal semantic status tokens (`success`, `warning`, `danger`, `info`, `assigned`, `closed`), `RoleBadge`, `StatusAgentBadge`, `StatusInstallerBadge`, `StatusApprovalBadge`. **KEEP**. |
| `common/ResponsiveModal.tsx` | 215 | 39 | Portal modal responsif dengan bottom-sheet di Android/mobile (`useVisualViewportModal` + keyboard inset + `useModalLayer`). **KEEP**. |
| `layout/Header.tsx` | 872 | 87 | Header global, switcher scope/status sinkronisasi, `NotificationBell`, trigger menu mobile. **KEEP (SIMPLIFY header clutter)**. |
| `layout/Sidebar.tsx` | 983 | 25 | Navigasi desktop + mobile drawer delegasi ke `AccordionNavigation` & `StandaloneMenuItem`. **KEEP**. |
| `common/AnimatedCount.tsx` | 212 | 18 | Transisi angka KPI yang terintegrasi dengan state `isLoading` & `null` fallback saat error. **KEEP**. |
| `common/InteractiveTableHeader.tsx` | 715 | 14 | `HeaderSearchPopover`, `HeaderCategoryDropdown`, `HeaderDateSortFilterPopover`, `HeaderSortButton` — standar header tabel interaktif. **KEEP**. |
| `common/ActionDropdownMenu.tsx` | 191 | 11 | Menu aksi sekunder per baris tabel/kartu (menggantikan deretan tombol ikon). **KEEP — perluas adopsinya**. |
| `common/PaginationBar.tsx` | 101 | 8 | Kontrol pagination standar PC/mobile. **KEEP**. |
| `common/ResponsiveDataTable.tsx` | 623 | 8 | Tabel desktop + Mobile Priority Cards + `TableSelectionToolbar` + expand detail. **KEEP — jadikan standar tunggal seluruh tabel**. |
| `common/SearchableInstallerSelect.tsx` | 438 | 5 | Pemilih teknisi dengan indikator leave/kuota & search. **KEEP**. |
| `common/TableSelectionToolbar.tsx` | 56 | 4 | Contextual floating selection toolbar (dipakai saat `selectedCount >= 1`). **KEEP — gunakan untuk Bulk Reschedule**. |
| `common/KpiCard.tsx` | 420 | 3 | Kartu KPI standar dengan tone semantic & selectable active state. **KEEP**. |
| `common/KpiFreshnessBadge.tsx` | 79 | 5 | Indikator `LIVE` / `ESTIMASI` / `STALE` / `ERROR` (business requirement kejujuran data). **KEEP**. |
| `dashboard/DashboardCommandHub.tsx` | 624 | 4 | Header command hub lintas role (Superadmin, Dispatch, Leader, Installer). **KEEP (SIMPLIFY badges/actions)**. |
| `dashboard/TotalWoDonutIndicator.tsx` | 571 | 3 | Donut distribusi eksklusif (`sum segments === totalToday`). **KEEP**. |
| `layout/DynamicCurvedBottomNav.tsx` | 247 | 3 | Basis bottom navigation mobile untuk `AndroidBottomNav`, `LeaderBottomNav`, `InstallerBottomNav`. **KEEP**. |

---

## 4. Komponen Duplicate, Redundant, Legacy, Unused & Decorative

| Komponen | LOC | Refs | Klasifikasi | Temuan Verifikasi Source | Rekomendasi |
|---|---|---|---|---|---|
| `settings/NavigationManagementView.tsx` | 1.295 | 0 | **Unused / Legacy Duplicate** | 0 importer di seluruh repo. Digantikan oleh `setup/NavigationConfigView.tsx` (2.917L). | **REMOVE** (setelah verifikasi build & route map). |
| `leave/StaffLeaveSettingsModal.tsx` | 915 | 0 | **Unused / Legacy** | 0 importer; pengaturan roster & cuti ditangani langsung di `StaffLeaveScheduleView.tsx` & `LeaveRosterTab.tsx`. | **REMOVE**. |
| `common/animations/RocketLandingAnimation.tsx` | 202 | 0 | **Unused / Decorative only** | 0 importer di seluruh repo. | **REMOVE**. |
| `auth/LoginModal.tsx` | 199 | 0 | **Unused / Legacy** | 0 importer; login aktif memakai `auth/StaffLoginPortal.tsx` (901L). | **REMOVE**. |
| `layout/sidebar/ColoredNavIcon.tsx` | 151 | 0 | **Unused / Decorative only** | 0 importer di `Sidebar.tsx` maupun `AccordionNavigation.tsx`. | **REMOVE**. |
| `SidebarFilters.tsx` | 266 | 1 | **Legacy / Test-only** | Hanya direferensikan oleh `server/uiOptimization.test.ts`, tidak dirender di `App.tsx` atau `Sidebar.tsx`. | **ARCHIVE / CHECK TEST FIRST**. |
| `dashboard/DashboardKpiSummaryCards.tsx` | 2.518 | 2 | **Redundant (Partial)** | Dirender di bawah `OpsCommandHero` pada `DashboardOverview.tsx:98`, mengulang KPI headline dan `approvalPreviewQueue` yang sudah ada di `StitchDispatchWorkspace` & `DispatchVerificationDesk`. | **SIMPLIFY / MERGE** dengan `OpsCommandHero`. |
| `portals/StitchLeaderCommandHub.tsx` | 3.004 | 1 | **Duplicate (Partial)** | Mengulang daftar antrean, quick assign modal, dan progress ringkasan yang juga dimiliki `LeaderPortal.tsx` + `LeaderProgressDashboardView.tsx`. | **SIMPLIFY** sebagai summary hub ringan dan delegasikan action ke `LeaderPortal`. |
| `portals/ManagementDataPortal.tsx` | 1.033 | 1 | **Redundant (Partial)** | Mengulang overview kualitas data & tabel master WO yang juga ada di `DatabaseManagementView.tsx`. | **MERGE / REFACTOR** agar berbagi sub-komponen dengan `DatabaseManagementView`. |
| `dashboard/CommandHubGraphic.tsx` | 92 | 1 | **Decorative only** | Ilustrasi SVG dekoratif di kanan `DashboardCommandHub.tsx`. | **REMOVE pada mobile/tablet** agar tidak memakan ruang vertikal. |
| `notification/NotificationBadge.tsx` | 31 | 1 | **Shared micro-component** | Wrapper badge angka bell di `Header.tsx`. | **KEEP**. |
| `tickets/WoDistributionMixCard` (`dashboard/WoDistributionMixCard.tsx`) | 74 | 2 | **Shared reusable** | Wrapper layout tipis untuk `TotalWoDonutIndicator`. | **KEEP**. |

---

## 5. Catatan Ketergantungan API & Permission Sebelum Modifikasi

1. **Jangan hapus komponen hanya karena LOC kecil**: `TableSelectionToolbar` (56L), `KpiFreshnessBadge` (79L), `TactileAlertBanner` (32L), `WorkOrderAddressBlock` (97L) adalah shared primitives krusial dengan kontrak test (`server/uiOptimization.test.ts`, `server/installerTodayOverdueReschedule.test.ts`).
2. **Contract Tests**: `server/uiOptimization.test.ts` mengimpor atau membaca string dari banyak komponen (`MobileNavigationDrawer`, `AccordionNavigation`, `SidebarBrand`, `InstallerTicketFullview`, `OverdueWorkOrdersView`, `BarcodeScannerModal`, `NotificationModal`, `RocketLoadingToast`, `SidebarFilters`, `AndroidBottomNav`, `LeaderBottomNav`, `InstallerBottomNav`). Setiap penghapusan komponen di atas harus memeriksa referensi di `server/*.test.ts`.
