# MORAJAWS TABLE & COLUMN AUDIT (TASK UI-01)

- **Scope**: Seluruh tabel operasional utama lintas role (`Superadmin`, `Dispatch`, `Leader`, `Installer`).
- **Klasifikasi Kolom**:
  1. **Essential Column**: Identitas inti atau syarat pengambilan keputusan utama (WO Number, Customer, Status Primer, Aksi).
  2. **Operational Column**: Dibutuhkan untuk filter/eksekusi harian di halaman spesifik (Installer, Area, Appointment/Durasi Overdue).
  3. **Secondary Column**: Konteks tambahan yang dapat dijadikan **Optional** (hidden by default di desktop sempit / masuk panel detail atau sub-baris).
  4. **Redundant Column**: Sudah tercakup di kolom lain atau lebih tepat di `TicketDetailModal` / drawer.
- **Prinsip**: Kolom yang disembunyikan dari tampilan tabel default **tetap dipertahankan di API & database Supabase** serta dapat diakses via Column Settings / Detail WO.

---

## 1. `OverdueWorkOrdersView.tsx` (Dispatch, Superadmin, Leader)
- **Lokasi**: `src/components/tickets/OverdueWorkOrdersView.tsx:1200–1500`
- **Jumlah Kolom Saat Ini**: **11 kolom** (termasuk checkbox bulk reschedule yang akan ditambahkan pada kolom #1 kiri untuk Task 2 -> jika tidak disederhanakan menjadi 12 kolom!)

| # | Header Kolom Aktual | Line | Klasifikasi | Alasan & Evaluasi Operasional | Rekomendasi |
|---|---|---|---|---|---|
| 1 | `WO Number` (+ badge pengganti / original / slotTime) | 1203 | **Essential** | Primary key operasional + link ke detail/reschedule lineage. | **Default Visible** (gabung checkbox seleksi bulk di kolom paling kiri). |
| 2 | `Tanggal WO` (`date`) | 1215 | **Secondary** | Dibutuhkan untuk audit umur tiket, tetapi untuk triage overdue sudah ada `Appointment Date` & `Durasi Overdue`. | **Optional** (tampilkan di detail modal / column toggle). |
| 3 | `ID Customer` | 1227 | **Secondary** | Jarang dibaca saat triage massal overdue; lebih dibutuhkan saat verifikasi spesifik/pencarian. | **Optional** (tetap bisa dicari via search bar/header, pindahkan ke sub-teks opsional atau detail). |
| 4 | `Customer Name` (+ clusterName) | 1239 | **Essential** | Identitas pelanggan & cluster lapangan. | **Default Visible** (tampilkan `customerName` + `clusterName` ringkas). |
| 5 | `Contractor` | 1246 | **Operational** | Penting bagi Superadmin & Dispatch lintas vendor; redundan bagi `leader` single-contractor. | **Default Visible** untuk Superadmin/Dispatch, **Hide otomatis** untuk Leader. |
| 6 | `Area` | 1256 | **Operational** | Menentukan routing wilayah & reassign/reschedule. | **Default Visible** (atau gabung kompak dengan Cluster bila sempit). |
| 7 | `Appointment Date` | 1273 | **Essential** | Dasar langsung status overdue (`< todayWIB`) dan validasi target tanggal baru reschedule. | **Default Visible**. |
| 8 | `Installer & Leader` | 1290 | **Operational** | Menunjukkan kepemilikan teknisi & status active check-in yang memblokir reschedule. | **Default Visible** (`installerName`; pindahkan `leaderName` ke tooltip/detail kecuali kosong). |
| 9 | `Status` (`StatusAgentBadge` + `StatusInstallerBadge` + `StatusApprovalBadge`) | 1307 | **Essential (Overloaded)** | Saat ini menumpuk hingga 3 badge dalam 1 sel. | **Default Visible — SIMPLIFY** menjadi 1 status kerja utama + 1 indikator blocker (`Checked-In` / `Butuh Approval`). |
| 10 | `Durasi Overdue` (`overdueDays` + bucket badge) | 1324 | **Operational** | Kunci prioritas eskalasi (`1 Hari`, `2-3 Hari`, `4-7 Hari`, `>7 Hari`). | **Default Visible** (1 pill durasi ringkas, hilangkan teks ganda). |
| 11 | `ACTION` (dropdown / quick actions) | 1357 | **Essential** | Akses cepat Reschedule, Reassign, Detail, LiveChat, WA. | **Default Visible** (1 tombol Reschedule cepat bila eligible + dropdown menu sekunder). |

**Ringkasan Rekomendasi `OverdueWorkOrdersView`**:
- **Default Visible (7–8 kolom termasuk Checkbox)**: Checkbox Select, WO Number, Customer (+ Cluster), Area (+ Contractor jika Dispatch/Admin), Appointment Date, Durasi Overdue, Installer, Status Ringkas, Aksi.
- **Optional**: Tanggal WO, ID Customer, Leader Name detail.

---

## 2. `TicketsTable.tsx` — Ticket MyRepublic Daily (`9` kolom saat ini)
- **Lokasi**: `src/components/tickets/TicketsTable.tsx:920–970` (Daily) & `1305–1355` (KPI Drilldown)

| # | Kolom Aktual | Line | Klasifikasi | Evaluasi | Rekomendasi |
|---|---|---|---|---|---|
| 1 | `WO Number` & `Appointment` | 925 | **Essential** | ID WO + tanggal appointment WIB. | **Default Visible**. |
| 2 | `Customer` & `Alamat` | 935 | **Essential** | Nama pelanggan, ID customer, alamat ringkas. | **Default Visible** (batasi alamat max 2 baris dengan `line-clamp-2`). |
| 3 | `Contractor`, `Area` & `Installer` | 945 | **Operational** | Menjawab "siapa yang mengerjakan". | **Default Visible**. |
| 4 | `Status kerja` | 955 | **Operational** | Status lapangan teknisi. | **Default Visible** (hindari duplikasi dengan kolom ke-6). |
| 5 | `Report teknisi` & `Remarks` | 956 | **Secondary/Operational** | Remarks teknisi sering panjang dan melebarkan tinggi baris. | **Default Visible (Compact)** — tampilkan badge report + preview remarks 1 baris, lengkap di Review Modal. |
| 6 | `Verifikasi Dispatch` (`StatusApprovalBadge` + `PIC` + `Timestamp`) | 957 | **Essential** | Status final verifikasi Dispatch + approval time. | **Default Visible**. |
| 7 | `Aksi` (`Review` / `Reopen`) | 958 | **Essential** | Membuka `DispatchApprovalReviewModal` atau `ReopenTicketModal`. | **Default Visible**. |

**Drilldown mode (`TicketsTable.tsx:1307-1349`)**: menggabungkan 6 kolom (`WO & Tgl`, `Customer`, `Vendor/Area/Installer`, `Report & Remarks`, `Status WO Aktual`, `Aksi`). Masih menumpuk hingga 3 badge di `Status WO Aktual` (line 515). Sederhanakan stack badge menjadi maksimal 2 badge.

---

## 3. `WoAssignedTabView.tsx` — Tab WO Assigned (`12` kolom saat ini)
- **Lokasi**: `src/components/tickets/WoAssignedTabView.tsx:58–71`
- **Masalah**: 12 kolom horizontal memaksa horizontal scrolling bahkan di layar `1440px`.

| Kolom Aktual | Klasifikasi | Rekomendasi |
|---|---|---|
| `woNumber`, `customerName`, `installer`, `appointmentDate`, `statusWo`, `statusApproval` | **Essential (6 kolom)** | **Default Visible**. |
| `area`, `slotTime` | **Operational (2 kolom)** | **Default Visible** (`slotTime` bisa digabung di bawah `appointmentDate` agar menghemat 1 kolom!). |
| `tanggalWo`, `idCustomer`, `contractorName`, `cluster` | **Secondary / Redundant (4 kolom)** | **Optional / Merge**: Gabungkan `cluster` di bawah `area`, gabung `idCustomer` di bawah `customerName`, pindahkan `tanggalWo` & `contractorName` ke Optional columns. |

**Target setelah penyederhanaan**: Turun dari **12 kolom -> 7 kolom default visible** tanpa kehilangan satu field pun.

---

## 4. `LeaderPortal.tsx` & `LeaderAssignMatrixPanel.tsx` (`9–11` kolom)
- **Lokasi**: `src/components/portals/LeaderPortal.tsx:2015–2105`

| Kolom Aktual | Line | Klasifikasi | Rekomendasi |
|---|---|---|---|
| `#` / Checkbox | 2015 | **Essential** | Pertahankan untuk bulk assign. |
| `WO Number` (+ Tgl WO/Slot) | 2016 | **Essential** | **Default Visible**. |
| `Customer` (+ ID + Alamat/Cluster) | 2035 | **Essential** | **Default Visible**. |
| `Area` / `Cluster` / `FAT` | 2049 | **Operational** | **Default Visible**. |
| `Status` (`statusWOInstaller` / `approval`) | 2068 | **Essential** | **Default Visible** (1 status badge utama). |
| `Installer Selector / Dropdown` | 2087 | **Operational (Primary Action)** | **Default Visible** (core workflow Leader assign). |
| `Appointment & Slot` | 2095 | **Operational** | **Default Visible**. |
| `Bukti Foto` (`0/8`) | 2103 | **Secondary** | **Optional** pada layar Assign Matrix (lebih relevan di tab Progress Monitoring). |
| `ACTION` | 2104 | **Essential** | **Default Visible** via `ActionDropdownMenu`. |

---

## 5. `LeaderReassignView.tsx` (`10` kolom tabel kiri di grid `xl:col-span-8`)
- **Lokasi**: `src/components/portals/LeaderReassignView.tsx:1282–1460`
- **Masalah**: Tabel hanya mendapat 8 dari 12 kolom grid (`~66%` lebar layar) tetapi harus merender 10 kolom (`Cluster`, `Installer`, `WO Number`, `Tanggal WO`, `ID Customer`, `Customer Name`, `Category`, `Appointment & Slot`, `Status`, `Aksi`). Akibatnya hampir seluruh teks terpotong atau tabel scroll horizontal terus-menerus.
- **Rekomendasi**:
  - **Default Visible (6 kolom)**: `WO Number`, `Customer Name (+ Cluster)`, `Installer Saat Ini`, `Appointment & Slot`, `Status`, `Aksi (Reassign)`.
  - **Optional / Pindah ke Panel Kanan Preview** (yang sudah tersedia di `xl:col-span-4`!): `Tanggal WO`, `ID Customer`, `Category`.

---

## 6. `LeaderProgressDashboardView.tsx` (`9` kolom) & `ReportDataWOView.tsx` (`11` kolom) & `ContractorAreaRecapView.tsx` (`10` kolom)

| Halaman | Kolom Aktual | Kolom Redundant / Secondary | Rekomendasi Default Visible |
|---|---|---|---|
| `LeaderProgressDashboardView.tsx:2350+` | 9 kolom (`WO`, `Customer`, `Cluster`, `Installer`, `Slot`, `Progress %`, `Check-in/Out`, `Foto/OPM`, `Aksi`) | `Slot` (sudah di info jadwal), `Cluster` terpisah dari Customer/Area | **7 kolom**: `WO & Slot`, `Customer & Area`, `Installer`, `Progress %`, `Waktu Kerja`, `OPM & Foto`, `Aksi`. |
| `ReportDataWOView.tsx:835-990` | 11 kolom (`No`, `WO`, `Tgl`, `Customer`, `Contractor`, `Area`, `Installer`, `Status`, `Remarks`, `Approval`, `Aksi/Detail`) | `No` (urutan baris), `Tgl WO` terpisah dari `WO`, `Remarks` panjang | **7–8 kolom**: `WO & Tgl`, `Customer`, `Vendor & Area`, `Installer`, `Status Kerja`, `Verifikasi`, `Aksi` (`No` & `Remarks lengkap` jadikan optional/export-only). |
| `ContractorAreaRecapView.tsx:1327-1435` | 10 kolom (`No`, `Area/Vendor`, `Total`, `Done`, `Pending`, `Approved`, `Rate %`, `Cancel/Resch`, `Progress Bar`, `Aksi`) | `No`, pemisahan kolom `Done` vs `Approved` vs `Progress Bar` berulang | **7 kolom**: `Area / Vendor`, `Total WO`, `Selesai (Approved)`, `Pending / Open`, `Kendala / Cancel`, `Completion % (Bar)`, `Aksi`. |

---

## 7. Tabel Admin & Audit (`DatabaseManagementView`, `DataDeletionManagementView`, `SlaTelemetryDashboardView`, `UserManagementView`)

- **`DatabaseManagementView.tsx`** (6 kolom di `ResponsiveDataTable`: `woNumber`, `appointmentDate`, `customer`, `areaContractor`, `installer`, `status`): **Sudah ideal (6 kolom)** — jadikan acuan jumlah kolom untuk tabel lain (`<= 7` kolom default).
- **`DataDeletionManagementView.tsx:1594-1703`** (11–12 kolom di Master Deletion table): jadikan `Deleted By`, `Deletion Reason`, dan `Timestamp` sebagai secondary/expand row kecuali mode audit deletion.
- **`SlaTelemetryDashboardView.tsx:1243-1415`** (9 kolom leaderboard vendor): sembunyikan `quota` dan `avgResponseMinutes` di mode compact/tablet sebagai kolom opsional.
- **`UserManagementView.tsx:1532-1695`** (6 kolom di `ResponsiveDataTable`: `name`, `username`, `role`, `contractor`, `active`, `lastLogin`): **Sudah ringkas dan efektif**; pertahankan.
