# MORAJAWS RESPONSIVE & ANDROID AUDIT (TASK UI-01)

- **Target Viewport**: Desktop (`>=1280px`), Tablet (`768px–1279px`), Android Smartphone (`360px–430px` portrait).
- **Primitives Audit**: `useResponsiveViewport.ts`, `useVisualViewportModal.ts`, `ResponsiveModal.tsx`, `ResponsiveDataTable.tsx`, `DynamicCurvedBottomNav.tsx`, `AndroidBottomNav.tsx`, `LeaderBottomNav.tsx`, `InstallerBottomNav.tsx`.

---

## 1. Kekuatan Fondasi Responsif Saat Ini

1. **Modal & Soft Keyboard Android (`ResponsiveModal.tsx:74-123`)**: Menggunakan `useVisualViewportModal` untuk menyesuaikan `maxHeight` dan `paddingBottom` saat keyboard virtual Android muncul, serta `mobileVariant="sheet"` (`max-h-[92dvh] rounded-t-[22px]`) + `useModalLayer` yang otomatis menyembunyikan Bottom Nav saat modal terbuka (`hidesBottomNav = true`).
2. **Tabel -> Card Otomatis (`ResponsiveDataTable.tsx:161-166`)**: Komponen yang memakai `ResponsiveDataTable` (`DatabaseManagementView`, `UserManagementView`, `ManagementDataPortal`, `HistoryProgressReportView`, `AuditLogViewer`, `SlaTelemetryDashboardView`) otomatis beralih menjadi *Mobile Priority Cards* saat `isCompactUI` aktif.
3. **Bottom Navigation Khusus Role**: `AndroidBottomNav`, `LeaderBottomNav`, dan `InstallerBottomNav` memakai `DynamicCurvedBottomNav` + `pb-24` padding pada kontainer halaman (`InstallerDashboardView.tsx:461`).

---

## 2. Masalah Responsif yang Ditemukan di Source Code

| Area / Halaman | Breakpoint Terdampak | Masalah Aktual & Bukti Source | Dampak di Android / Tablet | Rekomendasi Perbaikan |
|---|---|---|---|---|
| **Raw `<table>` Non-Responsive** (`LeaderPortal.tsx`, `ReportDataWOView.tsx`, `ContractorAreaRecapView.tsx`) | Mobile (`360–640px`) & Tablet (`768–1024px`) | Berbeda dengan `OverdueWorkOrdersView` & `LeaderReassignView` (yang punya branch `isCompactUI`), beberapa sub-tabel di `LeaderPortal.tsx` dan `ReportDataWOView.tsx:835+` serta `ContractorAreaRecapView.tsx:1327+` merender `<table>` murni dengan 10–11 kolom tanpa card mode di mobile. | Horizontal overflow berat, kolom terlalu sempit, sel status bertumpuk, sulit mengetuk tombol aksi di kolom kanan. | Migrasikan ke `ResponsiveDataTable` atau tambahkan branch card list kompak saat `isCompactUI`. |
| **Kartu Installer Nested Berlebihan** (`InstallerPortal.tsx:774-860`) | Android (`360–390px`) | Header kartu memiliki `@[385px]` container query dengan 3 badge (`StatusBadge`, `StatusApprovalBadge`, `StatusInstallerBadge`) + inner rounded box untuk alamat + inner grid 2x2. Pada layar `360px`, badge wrap menjadi 2–3 baris dan tinggi satu kartu WO melebihi 420px. | Hanya 1 kartu terlihat per layar di Android; tombol aksi cepat membutuhkan scroll ekstra. | Gunakan max 2 badge, hilangkan border container ganda di dalam kartu, pertahankan target sentuh `min-h-[44px]` pada tombol Check-In & Buka Detail. |
| **5 Summary Cards di Atas Overdue Table** (`OverdueWorkOrdersView.tsx:1000-1070`) | Android & Tablet | 5 kartu bucket durasi di atas daftar menyita ~360–440px tinggi layar di mobile sebelum 1 pun tiket Overdue terlihat, ditambah filter bar yang masih tersusun vertikal. | User harus scroll 1 layar penuh hanya untuk mencapai daftar WO overdue pertama. | Di mobile/tablet, tampilkan horizontal snap/scroll strip compact filter chips untuk bucket durasi (`Total`, `1 Hr`, `2-3 Hr`, `4-7 Hr`, `>7 Hr`) alih-alih 5 kartu besar bertumpuk. |
| **Header + Command Hub Bertumpuk** (`Header.tsx` + `OpsCommandHero.tsx` + `DashboardKpiSummaryCards.tsx`) | Android & Tablet | Gabungan Header global (`~64px`) + `DashboardCommandHub` + `CommandHubGraphic` + `WoDistributionMixCard` + `DashboardKpiSummaryCards` mendorong konten operasional aktif sangat jauh ke bawah. | First screen mobile didominasi hero dan angka duplikat. | Sembunyikan `CommandHubGraphic` di `< md`, ringkas metadata header menjadi 1 baris ringkas, dan kompres quick actions ke scroll horizontal compact. |
| **Toolbar Selection vs Bottom Nav** (`OverdueWorkOrdersView.tsx`, `TableSelectionToolbar.tsx`) | Android (`< 768px`) | Jika toolbar selection diletakkan di bottom-fixed tanpa memperhitungkan `AndroidBottomNav`/`LeaderBottomNav` (`~76px + safe-area-inset-bottom`), tombol bulk action berisiko tertutup atau bertabrakan dengan bottom nav. | Tombol Bulk Action sulit diklik di Android. | Tempatkan `TableSelectionToolbar` sticky di **atas** list/header atau beri offset `bottom-[calc(5.2rem+env(safe-area-inset-bottom))]` ketika BottomNav aktif; pada mobile, sticky-top toolbar lebih aman dan tidak menutupi BottomNav. |
| **Split Table 10 Kolom** (`LeaderReassignView.tsx:1275-1450`) | Tablet Landscape / Laptop (`1024–1280px`) | `xl:col-span-8` memberi lebar hanya ~65% pada `1280px` (~800px), memaksa tabel 10 kolom melakukan horizontal scroll terus-menerus sementara `xl:col-span-4` kosong ketika belum pilih tiket. | Pemotongan teks nama pelanggan & installer. | Kurangi kolom tabel kiri dari 10 -> 6 kolom dan tampilkan detail sisanya di panel kanan. |
| **GPU Blur Overuse di Kamera Check-In** (`GeoTagCameraCheckInModal.tsx`) | Android Low-Mid Tier | Memakai 16 instance `backdrop-blur` bersamaan di atas live `<video>` camera feed. | Frame drop / stutter saat live camera preview dan scroll kontrol check-in di WebView/Chrome Android. | Kurangi `backdrop-blur` menjadi solid translucent (`bg-[#160D29]/90`) pada kontrol di atas video. |
| **Modal `TicketDetailModal` Panjang** (`TicketDetailModal.tsx`) | Android & Tablet | Menumpuk semua section (overview, map, teknis, foto, approval, chat, history) vertikal dalam satu scrollable dialog. | Sulit melompat langsung ke bagian approval atau livechat di Android. | Tambahkan tab switcher internal di header `TicketDetailModal` untuk memisahkan `Detail & Aksi`, `Bukti Teknis`, `LiveChat`, dan `Histori`. |

---

## 3. Checklist Verifikasi Ergonomi Android (Standar MoraJaws)

- **Touch Target Minimum**: Semua checkbox, tombol aksi, dan chip filter baru (termasuk Bulk Reschedule Task 2) **wajib `>= 44x44px`** (`min-h-[44px] min-w-[44px]` atau hit-area padding memadai) di mobile.
- **No Horizontal Page Overflow**: Kontainer utama halaman harus memakai `min-w-0 overflow-x-hidden` sehingga scroll horizontal hanya terjadi di dalam wrapper tabel desktop (`overflow-x-auto`), bukan pada viewport halaman.
- **Safe Area & Visual Viewport**: Semua bottom-sheet modal dan toast konfirmasi wajib menjaga `pb-[max(0.85rem,env(safe-area-inset-bottom))]` (sudah ditangani otomatis jika menggunakan `ResponsiveModal`).
- **Teks Terpotong vs Wrapping**: Judul modal dan nama pelanggan wajib memakai `break-normal [overflow-wrap:anywhere]` (jangan `truncate` pada `customerName` di kartu mobile utama).
