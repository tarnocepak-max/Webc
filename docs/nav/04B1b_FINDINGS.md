# MoraJaws Commit 4B-1b — Hasil Investigasi Pra-4B-2 & Analisis Opsi Operasional

**Tanggal:** 2026-12-15  
**Scope Commit 4B-1b:** Perbaikan ekspektasi 2 unit test regresi (`src/services/ticketMyRepublicHelpers.test.ts:461`, `src/utils/uiLayoutHelpers.test.ts:183`) + investigasi tanpa perubahan kode produksi (`src/` non-test, `shared/`, `server.ts`, `server/`, `api/` = **0 perubahan**).  
**Status:** **STOP — Menunggu keputusan PO** atas item investigasi & opsi `Failed / Cancelled` (`CHAR-17/18`) sebelum memulai **Commit 4B-2**.

---

## 1. Perbaikan Regresi Test (Bukan Known Issue)

1. **`src/services/ticketMyRepublicHelpers.test.ts:461-489` (Regresi Commit 1):**
   - **Penyebab:** Commit 1 memindahkan guard rute `case 'tickets'` / `'wo_management'` di `src/App.tsx:363-379` untuk memanggil `evaluateRouteAccess(activeTab, currentUser.role, hasPermission)` dan merender `<RestrictedAccessView title={decision.restrictedTitle || 'Akses Dibatasi: Tiket WO'} ... />` (merujuk `src/utils/routeAccessGuard.tsx:242-252`), menggantikan toast inline `'Akses Ditolak: Ticket MyRepublic'`.
   - **Perbaikan Test:** Asersi baris `475-488` diperbarui untuk memverifikasi kontrak guard terpusat di `src/App.tsx` (`evaluateRouteAccess`, `<RestrictedAccessView`, `'Akses Dibatasi: Tiket WO'`) **dan** aturan role di `src/utils/routeAccessGuard.tsx` (`normRole !== 'super_admin' && normRole !== 'dispatch'`, `allowed: false`, `'Akses Dibatasi: Tiket WO'`). Seluruh asersi `server.ts` tetap utuh; tidak ada asersi yang dilemahkan.
2. **`src/utils/uiLayoutHelpers.test.ts:249-267` (Regresi Commit 3):**
   - **Penyebab:** Commit 3 mengubah `ITEM_TO_WORKSPACE_MAP` di `src/utils/uiLayoutHelpers.ts:233-285` sesuai struktur 7 grup domain: `leader_portal` & `wo_assignment` dipindah ke `work_order_ops` (`:235-236`), sedangkan `report_data_wo` dipindah ke `reports_analytics` (`:252`).
   - **Perbaikan Test:** Ekspektasi `result.workspaceCategories` dan `byId` diselaraskan ke penempatan Commit 3 (`work_order_ops`, `contractor_field_ops`, `reports_analytics`, `database_integrity`, `system_admin`, `custom_vendor_hub` beserta daftar submenu lengkapnya). Seluruh asersi immutability input, `mainMenus`, dan keutuhan 6 kategori dipertahankan.
3. **Kebijakan Regresi Mulai 4B-1b:** Semua eksekusi regresi penuh wajib menjalankan **kedua pola** (`tests/*.test.ts` **DAN** `src/**/*.test.ts`).

---

## 2. Hasil Investigasi (Tanpa Ubah Kode Produksi)

### 2a. Fungsi Kartu KPI "Selesai" di Dashboard vs `ReportDataWOView` Preset `completed`

Seluruh angka KPI Dashboard dihitung oleh satu sumber kanonik: **`computeKpiSummaryCanonical` (`shared/woKpiEngine.ts:1357`) → `computeKpiCountsFromScopedCanonical` (`shared/woKpiEngine.ts:1219-1290`)** (dipanggil di server maupun client fallback `computeClientKpiSummary` di `src/services/woLifecycleService.ts:647`, serta dibungkus `computeSharedOperationalMetricsCanonical` di `shared/woKpiEngine.ts:1583`).

Pada Dashboard terdapat **3 metrik berbeda** untuk konsep "Selesai / Complete / Closed":

| Kartu / Lokasi Dashboard (`file:line`) | Label UI | Field & Fungsi Kanonik (`shared/woKpiEngine.ts`) | Makna Operasional |
|---|---|---|---|
| **1. `Approved - Complete` (`approved_done`)**<br>• `src/components/dashboard/OpsCommandHero.tsx:120, 651-654`<br>• `src/components/dashboard/WoDistributionMixCard.tsx:19, 169-172`<br>• `src/components/dashboard/DashboardKpiSummaryCards.tsx:260, 291-293`<br>• `src/components/portals/StitchLeaderCommandHub.tsx:603, 1482-1517` | `Approved · Complete` / `Approved Done` | `counts.approvedDone` via **`matchesKpiFilterCanonical(t, 'approved_done')`** (`:1159-1160`), yaitu:<br>`getTicketCanonicalApprovalStatusCanonical(t) === 'APPROVED' && getTicketDispatchWoAgentOutcomeCanonical(t) === 'Done'` (`:945-973, 1267-1269`) | **Hanya** WO yang sudah di-Approve Dispatch dengan hasil `Done`. Tidak menghitung WO yang baru selesai di lapangan (`Completed`/`Installed`, masih `BUTUH APPROVAL`), maupun `Approved - Pending/Reschedule/Cancel`. |
| **2. `Report Complete` / `Selesai` (`report_complete` / `field_complete`)**<br>• `src/components/dashboard/DashboardKpiSummaryCards.tsx:255`<br>• `src/components/portals/InstallerDashboardView.tsx:786`<br>• `src/services/woLifecycleService.ts:629-645`<br>• `src/constants/kpiDefinitions.ts:111-120, 382-389` | `Report Complete` / `Selesai` (Installer) | `counts.reportComplete` / `fieldDispatchCounts.complete` via **`matchesKpiFilterCanonical(t, 'report_complete')`** (`:1142-1144`), yaitu:<br>`getTicketCanonicalReportStatusCanonical(t) === 'COMPLETE'` (`:908-943, 1209, 1262`) | Laporan teknisi bertanda `COMPLETE` (`Completed`/`Installed`/`Done`/`Berhasil`), termasuk yang masih `BUTUH APPROVAL` maupun `APPROVED - Done` (dan masih mencakup `REJECTED` jika laporan terakhirnya Complete). |
| **3. `Ticket Closed` / `Selesai Closed` (`closed`)**<br>• `src/components/dashboard/DashboardKpiSummaryCards.tsx:267, 677` (`"Selesai Closed"`) & kolom tabel Vendor/Area/Leader/Installer (`:1070, 1265, 1507, 1781`)<br>• `src/components/dashboard/StitchOpsCommandCenter.tsx:960-973`<br>• `src/components/dashboard/StitchDispatchWorkspace.tsx:915-918` | `Selesai Closed` / `Ticket Closed` | `counts.closed` via **`isTicketClosedCanonical(t)`** (`:975-982, 1252, 1280`) / `matchesKpiFilterCanonical(t, 'closed')` (`:1182-1183`) | Seluruh WO tertutup resmi (`ticketResult === 'Closed' \|\| statusWOAgent === 'Closed' \|\| approvalStatus === 'APPROVED'`), termasuk `Approved - Pending / Reschedule / Cancel`. |

**Temuan Tambahan pada `ReportDataWOView.tsx`:**
- Saat ini `src/components/reports/ReportDataWOView.tsx` memakai rumus lama yang bahkan tidak konsisten antara isi tabel dan badge tab-nya sendiri:
  - Filter tabel preset `completed` (`:145-152`): `statusWOInstaller === 'Completed' || statusWOAgent === 'Done' || statusWOAgent === 'Closed' || statusWOAgent === 'Resolved'`.
  - Badge hitung tab `'WO Selesai'` (`:515-523`): `statusWOInstaller === 'Completed' || statusWOAgent === 'Done' || statusWOAgent === 'Closed'` (tidak menyertakan `'Resolved'`).
- Fungsi **`isWoCompletedOrClosedCanonical(t)`** (`shared/woKpiEngine.ts:984-1009`) **TIDAK** dipakai oleh kartu KPI Dashboard manapun (hanya dipakai `classifyWorkOrder` untuk Overdue dan penguncian Assign/Reassign).
- **Rekomendasi Alignment untuk 4B-2 (menunggu konfirmasi PO fungsi mana yang dijadikan acuan angka laporan = angka KPI):**
  - Jika angka tab `'WO Selesai'` di `ReportDataWOView` harus **sama persis** dengan kartu KPI utama "Complete / Selesai" di Dashboard (`OpsCommandHero`, `WoDistributionMixCard`, `StitchLeaderCommandHub`), maka preset `completed` harus memakai **`matchesKpiFilterCanonical(t, 'approved_done')`** (atau bila yang dimaksud adalah seluruh laporan selesai lapangan: `matchesKpiFilterCanonical(t, 'report_complete')`, atau bila seluruh WO closed resmi: `isTicketClosedCanonical(t)`).
  - **Rencana Test Rekonsiliasi (untuk 4B-2):**
    1. Buat `tests/woClassificationReconciliation.test.ts` menggunakan `WO_CHARACTERIZATION_TICKETS` (`CHAR_TODAY_WIB`) dengan dua pool uji: pool *today active* (tanggal `CHAR_TODAY_WIB`, `!isDeleted && !isArchived`) dan pool *all active*.
    2. Jalankan fungsi KPI Dashboard (`computeKpiSummaryCanonical(tickets, { dateWIB: CHAR_TODAY_WIB, scopeRole: 'super_admin' }).counts`) dan bandingkan langsung `===` dengan fungsi selector preset `completed` yang diekspor dari `ReportDataWOView` (pada filter tanggal `exactAppointmentDate = CHAR_TODAY_WIB`) **dan** badge count tab `'WO Selesai'` di `ReportDataWOView`.
    3. Pastikan invariant tambahan: `badgeCount === renderedFilteredRows.length`, tidak ada `isDeleted`/`isArchived` (`WO-CHAR-22`) yang lolos, dan hasil identik untuk role `super_admin` maupun `dispatch`.

---

### 2b. Aturan Precondition Reassign Server vs Client (`validateReassignPreconditions`)

**Lokasi Aturan Reassign di Server:**
- Route handlers (`server.ts`):
  - Middleware role: `requireLeaderOrAdminForAssignment` (`server.ts:3648-3663`) — izinkan hanya `'leader'` dan `'super_admin'` (`403 REQUIRE_LEADER_ROLE`).
  - `POST /api/tickets/reassign` (`server.ts:8374-8560`) → mode produksi Supabase memanggil `reassignTicketInSupabase` (`server.ts:8417`).
  - `POST /api/work-orders/:id/reassign` & `POST /api/tickets/:id/reassign` (`server.ts:22332-22460`) → memanggil `reassignTicketInSupabase` (`server.ts:22356`).
  - `POST /api/tickets/bulk-reassign` (`server.ts:23599-23750`) → memanggil `reassignTicketInSupabase` (`server.ts:23667`).
- Authoritative Supabase logic: **`reassignTicketInSupabase` (`server/supabaseAdapter.ts:7713-8088`)**.
- Client pre-flight validator: **`validateReassignPreconditions` (`src/services/assignmentClientHelpers.ts:681-874`)**.

**Daftar Perbedaan Client vs Server:**

| Aspek Validasi | Client (`assignmentClientHelpers.ts`) | Server (`supabaseAdapter.ts` / `server.ts`) | Dampak / Catatan Risiko |
|---|---|---|---|
| **1. Status WO Selesai/Tutup (`WO_COMPLETED_OR_CLOSED`)** | Saat ini (`:712-718`): `Completed \| Installed \| Done \| Closed \| ticketResult='Closed'` (**sama persis** dengan server saat ini). | `supabaseAdapter.ts:7834-7849`: `Completed \| Installed \| Done \| Closed \| ticketResult='Closed'` (case-sensitive, **tanpa** `REVISION` guard, **tanpa** cek `APPROVED`/`closedAt`/`Resolved`/`Failed / Cancelled`). | **RISIKO TINGGI pada `CHAR-19` di 4B-2:** Saat Dispatch me-reject laporan (`server.ts:11503-11513` & `AppContext.tsx:7399-7409`), `approvalStatus='REJECTED'` & `statusWOAgent='In Progress'`, tetapi **`statusWOInstaller` tetap `'Completed'`**. Jika 4B-2 mengganti client ke `!isWoCompletedOrClosedCanonical`, client akan **membuka** Reassign untuk `CHAR-19`, **tetapi `supabaseAdapter.ts:7835` akan MENOLAK dengan HTTP `409 WO_COMPLETED_OR_CLOSED`**! Sebaliknya untuk `CHAR-14/16/17/18`, client menolak, namun API langsung di server belum memblokir `approvalStatus='APPROVED'`, `closedAt`, `Resolved`, `Failed / Cancelled`. *(Backend tidak boleh diubah tanpa izin terpisah PO).* |
| **2. Protected Production Soft-Delete IDs** | Tidak ada pengecekan ID khusus selain `ticket.isDeleted \|\| ticket.isArchived` (`:703`). | `supabaseAdapter.ts:7776, 7810` memblokir `PROTECTED_PRODUCTION_WO_IDS` dengan `403 PROTECTED_PRODUCTION_RECORD` / `PROTECTED_RECORD`. | Server lebih ketat (defense-in-depth). |
| **3. Reassign ke Teknisi yang Sama (`SAME_INSTALLER`)** | `assignmentClientHelpers.ts:856-867`: memblokir dengan `400 SAME_INSTALLER`. | `supabaseAdapter.ts`: **TIDAK** memblokir reassign ke installer yang sama. | Client lebih ketat; aman selama UI melalui `validateReassignPreconditions`. |
| **4. Synthetic Installer ID (`^inst-\d{10,}$`)** | `assignmentClientHelpers.ts:810-818`: menolak dengan `400 INSTALLER_ID_INVALID`. | `supabaseAdapter.ts:7906-7958`: hanya lookup ID/nama ke tabel `users` Supabase. | Client mencegah ID sintetis lokal masuk ke payload API. |
| **5. Resolusi Nama vs Username Installer (saat tanpa ID)** | `assignmentClientHelpers.ts:773-799`: cek `name` dan `username` setara dalam `exactMatches`. | `supabaseAdapter.ts:7909-7946`: memprioritaskan `byUsername` tunggal lebih dulu sebelum `activeByName` berdasar scope. | Hampir identik; selisih kecil hanya bila ada username yang bertabrakan dengan display name teknisi lain. |
| **6. Validasi Cakupan Area Tiket untuk `super_admin`** | `isTicketInLeaderScope` (`:85`): selalu `true` untuk `super_admin`; cek contractor + area untuk `leader`. | `supabaseAdapter.ts:7856-7885`: hanya cek scope bila `userRole === 'leader'`. | Selaras. |
| **7. Validasi Cakupan Area Teknisi Pengganti** | `:847`: `isScopeStringMatch(leader.area, matchedInstaller.area)`. | `supabaseAdapter.ts:7990`: `isAreaMatch(matchedInstaller.area, userArea)`. | Selaras (perlu dicatat fungsi helper berbeda implementasi internal). |
| **8. Konflik Cuti/Libur (`INSTALLER_ON_LEAVE` & `leaveOverride`)** | **Tidak dicek di client** (client tidak punya query `staff_work_schedules` di pre-flight; ditangani pasca-respons via `parseReassignApiResponse` `:876`). | `supabaseAdapter.ts:8004-8087`: mengecek `getUserActiveLeaveForDate`, menolak `409 INSTALLER_ON_LEAVE` kecuali `super_admin` mengirim `leaveOverride` valid. | Disengaja server-authoritative. |
| **9. Branch Non-Produksi Local JSON Fallback** | Tidak berlaku. | `server.ts:8509-8550, 22431-22460`: tidak memiliki blok check `WO_COMPLETED_OR_CLOSED` dan `WO_DELETED_OR_ARCHIVED`. | Tidak aktif di produksi Supabase. |

---

### 2c. Dampak `leaderQuotaService.ts` pada Kuota Harian (DIKELUARKAN dari 4B-2)

Analisis pada `src/services/leaderQuotaService.ts:384-595`:
1. **`instTickets` (`buildTechnicianCapacitySummaries`, `:394-401`):**
   - Menyaring tiket harian teknisi dengan: `norm(t.installerName) === norm(inst.name)`, filter `targetDate`, dan `t.statusWOInstaller !== 'Failed / Cancelled'`.
   - **`assignedCount = instTickets.length`** (`:408`), **`remainingSlots = Math.max(0, maxLimit - assignedCount)`** (`:417`), **`isFull = assignedCount >= maxLimit`** (`:418`).
   - Nilai `isFull` dan `remainingSlots` menjadi **hard/soft gate** di UI: `LeaderQuotaModals.tsx:301, 452` (Assign), `LeaderTwoStepReassignModal.tsx:168, 605` (Reassign), `LeaderQuotaSidebar.tsx:198`, `LeaderTechnicianManagementView.tsx:848, 871`, `QuotaSettingsView.tsx:562-571`.
2. **Dampak jika rumus diganti:**
   - **Bila hanya `completedCount` (`:409-415`) diganti ke `isWoCompletedOrClosedCanonical(t)`:**
     - Tidak mengubah `assignedCount`, `remainingSlots`, maupun `isFull`.
     - **Namun** mengubah angka progres selesai per teknisi: `WO-CHAR-16` (`APPROVED` saat status installer masih `PROGRESS`) naik +1 (bahkan bila outcome `Pending`/`Reschedule`/`Cancel`), `WO-CHAR-19` (`REJECTED`) turun -1, dan varian `'Cancel'`/`'Cancelled'` yang tidak memakai string persis `'Failed / Cancelled'` akan ikut terhitung sebagai `completedCount`!
   - **Bila `instTickets` (`:394-401`) ikut disamakan dengan `isTicketAssignedCanonical` (membaca `installerId` tanpa nama) atau mengubah pengecualian status:**
     - Menambahkan pencocokan `installerId` akan membuat tiket `CHAR-04/05` langsung mengonsumsi kuota harian teknisi (`assignedCount` +1, `remainingSlots` -1, dapat memicu `isFull = true` dan memblokir Assign/Reassign saat `enforceStrictLimit` aktif).
     - Mengecualikan `isWoCompletedOrClosedCanonical(t)` dari `instTickets` akan **merusak akuntansi kuota harian** (pekerjaan yang sudah selesai pada hari itu tidak lagi dihitung ke beban harian, sehingga slot kuota terbuka kembali secara tidak sah).
     - Mengganti `!== 'Failed / Cancelled'` menjadi `!isCancel` (`statusWOAgent === 'Cancel'`/`'Cancelled'`) akan membebaskan kuota untuk seluruh varian pembatalan.
   - **Catatan `computeAutoBalancePlan` (`:526-595`):** Juga masih memakai `norm(t.installerName)` dan `!ticket.installerName?.trim()`, belum memakai `installerId`.
3. **Keputusan PO:** Seluruh `leaderQuotaService.ts` **DIKELUARKAN dari Commit 4B-2** sampai ada persetujuan terpisah.

---

### 2d. Rencana 3 Komponen Terdampak Placeholder `"-"` — DITUNDA & Dicatat sebagai **KI-04**

- **Akar Masalah Engine (`shared/woKpiEngine.ts:823-839`):**
  - `isTicketAssignedCanonical(ticket)` hanya mengecek `Boolean(String(ticket.installerName || '').trim())` dan `Boolean(String(ticket.installerId || ...).trim())` tanpa membersihkan placeholder kotor seperti `'-'`, `'null'`, `'undefined'`, `'belum assign'`, `'none'`, `'n/a'`.
  - Akibatnya, untuk fixture `WO-CHAR-07` (`installerName: '-'`, `installerId: ''`, `statusWOInstaller: 'Unassigned'`), `isTicketAssignedCanonical` masih mengembalikan `false` **hanya** karena `st === 'unassigned' && !hasInstallerName` kebetulan gagal? **SALAH — justru mengembalikan `true`!** Karena `hasInstallerName = Boolean('-') === true`, sehingga `!hasInstallerName` menjadi `false`, guard `st === 'unassigned'` dilewati, dan `isTicketAssignedCanonical` mengembalikan **`true`** (menganggap `'-'` adalah nama teknisi valid)!
- **3 Komponen Terdampak (saat ini masih aman memakai sanitizer lokal):**
  1. `src/services/assignmentClientHelpers.ts:99-102` (`isTicketAssignedName` menolak `'unassigned'` & `'-'`; `UNASSIGNED_LEGACY_PLACEHOLDERS` di `:155`).
  2. `src/services/ticketMyRepublicHelpers.ts:712-757` (`cleanMeaningfulField` di `isTicketAssignedToTechnician`, dipakai oleh `WoAssignedTabView.tsx`).
  3. `src/components/textToTable/TextToTableImporter.tsx:587-588` (saat ini masih `Boolean(t.installerName)` untuk export `ASSIGNED`, tetapi akan terpapar `'-'` jika diganti ke `isTicketAssignedCanonical` sebelum engine diperbaiki).
- **Keputusan PO:** `shared/woKpiEngine.ts` **TIDAK diubah**. Pemindahan ketiga komponen tersebut ke `isTicketAssignedCanonical` **DITUNDA**, dan cacat placeholder `'-'` pada `isTicketAssignedCanonical` dicatat sebagai **Known Issue `KI-04`** di `docs/nav/KNOWN_ISSUES.md` untuk keputusan terpisah.

---

## 3. Opsi Keputusan `Failed / Cancelled` (`CHAR-17` / `CHAR-18`) — Menunggu Konfirmasi PO

Sesuai instruksi PO, **tidak ada predikat yang bergantung pada `isWoCompletedOrClosedCanonical` yang boleh diganti** sebelum PO memilih salah satu dari dua opsi berikut:

- **Konteks Fixture:**
  - **`WO-CHAR-17`:** `statusWOInstaller='Failed / Cancelled'`, `statusWOAgent='Cancel'`, `approvalStatus='APPROVED'`, `dispatchApprovalStatus='Approved - Cancel'`, `ticketResult='Closed'`.
  - **`WO-CHAR-18`:** `statusWOInstaller='Failed / Cancelled'`, `statusWOAgent='OPEN'`, `approvalStatus='BUTUH APPROVAL'`, `ticketResult='Open'` (teknisi sudah lapor gagal/batal, **belum** di-approve Dispatch).

### Perbandingan Dampak per Komponen: Opsi A vs Opsi B

| Komponen / Predikat | Opsi A: `Failed / Cancelled` Dianggap Selesai & Terkunci (`CHAR-17` & `CHAR-18` terkunci) | Opsi B: `Failed / Cancelled` Belum Approved (`CHAR-18`) Tetap Bisa Di-reassign (`CHAR-17` terkunci) |
|---|---|---|
| **Mekanisme Predikat** | Menggunakan `isWoCompletedOrClosedCanonical(t)` langsung (`shared/woKpiEngine.ts:984-1009` sudah memasukkan `'failed / cancelled'`, `'cancel'`, `'cancelled'`). | Memerlukan predikat reassign terpisah (`!isTicketClosedCanonical(t)` dan tidak `Completed`/`Installed`/`Done`/`Resolved`, dengan `REVISION` guard), **atau** mengubah `isWoCompletedOrClosedCanonical` agar tidak menganggap `Failed / Cancelled` non-approved sebagai selesai (harus diputuskan apakah `Overdue` ikut terdampak). |
| **`LeaderReassignView.tsx`**<br>(`eligibleCount`, `isTicketCompletedOrClosed`, `waiting`) | `CHAR-17` & `CHAR-18` keluar dari `eligibleCount` (*Siap Reassign*), masuk `isTicketCompletedOrClosed` (terkunci/selesai). Catatan: di filter `problem` (`:96-104`), `Failed / Cancelled` masih terdeteksi sebagai isu jika tidak difilter `!isCompletedOrClosed`. | `CHAR-18` **tetap masuk `eligibleCount` & filter `problem`** sehingga Leader bisa mengalihkan WO yang gagal/batal ke teknisi lain sebelum Dispatch menutup tiket. `CHAR-17` tetap terkunci (`APPROVED`/`Closed`). |
| **`LeaderPortal.tsx`**<br>(`isFinalized`, `activeAssignedEligibleForReassign`, `installerActiveTicketsMap`) | `CHAR-17` & `CHAR-18` terkunci (`isFinalized = true`), dropdown installer & tombol Reassign nonaktif, dan keluar dari daftar beban aktif reassign. | `CHAR-18` **tetap terbuka** (`isFinalized = false`), Leader dapat mengganti teknisi dari dropdown atau menu aksi Reassign. `CHAR-17` tetap terkunci. |
| **`OverdueWorkOrdersView.tsx`**<br>(`canReassign`) | `CHAR-17` & `CHAR-18` tidak dapat di-reassign (dan `classifyWorkOrder` di `woClassificationService.ts:55-85` sudah mengeluarkan `Failed / Cancelled` dari daftar Overdue). | Bila `classifyWorkOrder` tetap memakai `isWoCompletedOrClosed` (`:80`), `CHAR-18` tidak muncul di daftar Overdue (sehingga `canReassign` pada view Overdue hanya berdampak jika ada WO Overdue berstatus cancel lain atau jika `classifyWorkOrder` ikut dibuka). |
| **`assignmentClientHelpers.ts`**<br>(`validateReassignPreconditions`, `isTicketUnassignedForInitialAssign`) | Client menolak `CHAR-17` & `CHAR-18` dengan `WO_COMPLETED_OR_CLOSED`. *(Gap server: `supabaseAdapter.ts:7834` saat ini belum memblokir `CHAR-18` jika dipanggil langsung).* | Client mengizinkan `CHAR-18` dan menolak `CHAR-17` (`ticketResult === 'Closed'`). **100% konsisten** dengan kondisi `server/supabaseAdapter.ts:7834-7840` saat ini (untuk `CHAR-18`) tanpa perlu mengubah backend! |
| **`ReportDataWOView.tsx`**<br>(Preset `completed` = `WO Selesai`) | **Wajib dipisah:** Preset `WO Selesai` **tidak boleh** langsung memakai `isWoCompletedOrClosedCanonical(t)` jika tidak ingin `Failed / Cancelled` (`CHAR-17`, `CHAR-18`) terhitung sebagai WO Berhasil/Selesai. Harus memakai fungsi KPI Dashboard (`approved_done` / `report_complete`) atau `getCanonicalWoPrimaryStage(t) === 'complete_done'`. | Baik memakai fungsi KPI Dashboard (`approved_done`/`report_complete`) maupun predikat non-cancel, `CHAR-17` & `CHAR-18` tidak masuk `WO Selesai`. |
| **`ContractorAreaRecapView.tsx`**<br>(`isComplete` vs `isCancel`) | `isCancel` (`:179-184`) sudah menangkap `Failed / Cancelled` terpisah; `isComplete` tidak boleh langsung memakai `isWoCompletedOrClosedCanonical` mentah agar `CHAR-17`/`18` tidak pindah ke kolom `Complete`. | `CHAR-17` & `CHAR-18` tetap masuk kolom `Cancel`, tidak pernah masuk kolom `Complete`. |
| **`DispatchVerificationDesk.tsx`** | Tidak berubah: `CHAR-18` tetap di Antrean Verifikasi (`isTicketClosedCanonical = false`), `CHAR-17` keluar (`APPROVED`/`Closed`). | Sama: `CHAR-18` tetap di Antrean Verifikasi sampai Dispatch Approve atau Leader me-reassign ulang. |

**Catatan Ringkas untuk PO:**
- Jika operasional menghendaki **semua laporan `Failed / Cancelled` dari teknisi harus diverifikasi/ditutup Dispatch dulu (tidak boleh di-reassign Leader)** → pilih **Opsi A** *(catatan: `ReportDataWOView` & `ContractorAreaRecapView` tetap memisahkan `Cancel` dari `Complete`)*.
- Jika operasional menghendaki **Leader masih bisa me-reassign WO `Failed / Cancelled` yang belum di-approve Dispatch (`CHAR-18`) ke teknisi lain** → pilih **Opsi B** *(keunggulan teknis: selaras langsung dengan backend `supabaseAdapter.ts:7834-7840` untuk `CHAR-18` tanpa ubah server)*.

---

## 4. Ringkasan Ruang Lingkup yang Sudah Disetujui PO untuk Commit 4B-2 (Setelah Keputusan Item 2a & 3)

Perbaikan berikut sudah disetujui PO dan siap dieksekusi di **Commit 4B-2** setelah PO mengonfirmasi Item **2a** (fungsi KPI Dashboard untuk `ReportDataWOView`) & Item **3** (Opsi A vs Opsi B untuk `Failed / Cancelled`), serta keputusan apakah backend `server/supabaseAdapter.ts:7834` perlu penyelarasan untuk `CHAR-19`:

- **`CHAR-12` / `CHAR-13`** (`Completed` / `Installed`, `BUTUH APPROVAL`): kunci dari Assign/Reassign (`LeaderReassignView`, `LeaderPortal`, `OverdueWorkOrdersView`, `assignmentClientHelpers`), tetap di Antrean Verifikasi (`DispatchVerificationDesk`).
- **`CHAR-14` / `CHAR-15` / `CHAR-16`** (`statusWOAgent='Done'`, `ticketResult='Closed'`, `approvalStatus='APPROVED'`): tidak dianggap aktif / terkunci dari Reassign.
- **`CHAR-19`** (`approvalStatus='REJECTED'` / `REVISION` pada `Completed`): dibuka kembali untuk diproses/re-assign *(dengan catatan sinkronisasi server `supabaseAdapter.ts:7834-7840` pada Bagian 2b)*.
- **`CHAR-22`** (`isDeleted=true`): tidak ikut diekspor di `TextToTableImporter` (`handleExportFile` wajib mengecualikan `t.isDeleted` selain `!t.isArchived`, tanpa mengubah predikat nama teknisi yang ditunda karena KI-04).
- **`CHAR-04` / `CHAR-05`** (`installerId` terisi tanpa `installerName`): dihitung `assigned` pada komponen non-placeholder (`LeaderReassignView`, `ReportDataWOView` preset `wo_installer`, `ContractorAreaRecapView`, `OverdueWorkOrdersView` `canReassign`, `LeaderPortal` non-quota UI) — sementara `assignmentClientHelpers`, `WoAssignedTabView`, `TextToTableImporter` (bagian `installerName`), dan `leaderQuotaService` tetap **ditunda / dikeluarkan** sesuai instruksi PO.
