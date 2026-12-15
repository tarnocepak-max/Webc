# MoraJaws Commit 4B-1 — Laporan Selisih Predikat Lama vs Kanonik (`shared/woKpiEngine.ts`)

**Tanggal:** 2026-12-15  
**Scope Commit 4B-1:** Test karakterisasi (`tests/woClassificationCharacterization.test.ts`) + fixture deterministik (`tests/fixtures/woClassificationCharacterizationFixture.ts`, 22 baris WO) + laporan selisih ini.  
**Status Kode Runtime:** **TIDAK DIUBAH** (`src/`, `shared/woKpiEngine.ts`, `server.ts` 0 perubahan). Menunggu persetujuan PO atas laporan selisih sebelum memulai **Commit 4B-2**.

---

## 1. Ringkasan Prinsip Opsi A (`shared/woKpiEngine.ts`)

Sesuai keputusan PO #1 (Opsi A dengan syarat — tanpa mengubah `shared/woKpiEngine.ts` maupun menulis rumus baru):
- **Selesai Pekerjaan Lapangan / Terkunci Operasional:** `isWoCompletedOrClosedCanonical(t)` (`shared/woKpiEngine.ts:984-1009`) — mencakup `ticketResult='closed'`, `approvalStatus='APPROVED'`, `closedAt`, `statusWOAgent ∈ {Done, Resolved, Closed, Cancel, Cancelled}`, `statusWOInstaller ∈ {Completed, Installed, Failed / Cancelled, Cancel, Cancelled}`, dengan **guard `REVISION`**: jika `approvalStatus ∈ {REJECTED, REVISI, REVISION}` dan `ticketResult !== 'closed'`, hasil = `false` (WO kembali terbuka untuk dikerjakan/di-reassign).
- **Closed Resmi:** `isTicketClosedCanonical(t)` (`shared/woKpiEngine.ts:975-982`) — khusus gerbang keluar Antrean Verifikasi (`DispatchVerificationDesk`) & gerbang masuk `Approval Today` / `Re-open` (`ticketResult='closed' || statusWOAgent='closed' || approvalStatus='APPROVED'`).
- **Assigned / Unassigned:** `isTicketAssignedCanonical(t)` (`shared/woKpiEngine.ts:823-839`) dan `!isExcludedTicketCanonical(t)` (`shared/woKpiEngine.ts:452-471`).
- **In Progress (Checked-In):** `isTicketCheckedInCanonical(t) && !isWoCompletedOrClosedCanonical(t)` (`shared/woKpiEngine.ts:841-848`).

---

## 2. Tabel Rumus Lama vs Kanonik & Jumlah Selisih per Komponen

| Komponen / Modul | Rumus Lama (`file:line`) | Fungsi Kanonik (`shared/woKpiEngine.ts`) | Pool Fixture | Lama | Kanonik | Delta | Jml Baris Berbeda | Hanya di Lama | Hanya di Kanonik |
|---|---|---|---|---:|---:|---:|---:|---|---|
| **`LeaderReassignView.tsx`**<br>`eligibleCount` (*Siap Reassign*) | `Boolean(t.installerName?.trim()) && !(Completed \| Installed \| Closed \| Resolved)` (`:106-117, 256, 277`) | `!isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)` | 20 *(today active)* | **12** | **10** | **-2** | **8** | `WO-CHAR-14, 15, 16, 17, 18` | `WO-CHAR-04, 05, 19` |
| **`LeaderReassignView.tsx`**<br>`isTicketCompletedOrClosed` | `Completed \| Installed \| Closed \| Resolved` (`:106-113`) | `isWoCompletedOrClosedCanonical(t)` | 20 *(today active)* | **3** | **7** | **+4** | **6** | `WO-CHAR-19` | `WO-CHAR-14, 15, 16, 17, 18` |
| **`LeaderReassignView.tsx`**<br>`statusFilter = 'in_progress'` | `installerName && (On Site \| En Route \| agent In Progress)` (`:292-299`) | `!isExcluded && isTicketAssignedCanonical(t) && isTicketCheckedInCanonical(t) && !isWoCompletedOrClosedCanonical(t)` | 20 *(today active)* | **6** | **3** | **-3** | **7** | `WO-CHAR-12, 13, 16, 19, 20` | `WO-CHAR-10, 11` |
| **`LeaderReassignView.tsx`**<br>`statusFilter = 'waiting'` | `installerName && !oldCompleted && !(On Site \| En Route)` (`:300-307`) | `!isExcluded && isTicketAssignedCanonical(t) && !isTicketCheckedInCanonical(t) && !isWoCompletedOrClosedCanonical(t)` | 20 *(today active)* | **11** | **7** | **-4** | **10** | `WO-CHAR-10, 11, 14, 15, 16, 17, 18` | `WO-CHAR-04, 05, 19` |
| **`ReportDataWOView.tsx`**<br>Preset `completed` | `Completed \| Done \| Closed \| Resolved` (`:145-152`) | `isWoCompletedOrClosedCanonical(t)` | 21 *(active)* | **4** | **8** | **+4** | **6** | `WO-CHAR-19` | `WO-CHAR-13, 15, 16, 17, 18` |
| **`ReportDataWOView.tsx`**<br>Preset `wo_installer` | `Boolean(t.installerName)` (`:136-137`) | `isTicketAssignedCanonical(t)` | 21 *(active)* | **16** | **18** | **+2** | **2** | `—` | `WO-CHAR-04, 05` |
| **`assignmentClientHelpers.ts`**<br>`isTicketUnassignedForInitialAssign` | `!deleted && !(Completed\|Installed\|Done\|Closed\|result=Closed) && !name && !id && (!status \|\| Unassigned)` (`:104-153`) | `!isExcluded && !isWoCompletedOrClosedCanonical(t) && !isTicketAssignedCanonical(t)` | 22 *(all)* | **2** | **3** | **+1** | **3** | `WO-CHAR-07` | `WO-CHAR-02, 03` |
| **`assignmentClientHelpers.ts`**<br>`validateReassignPreconditions` | `!(Completed \| Installed \| Done \| Closed \| ticketResult=Closed)` (`:712-718`) | `!isExcluded && !isWoCompletedOrClosedCanonical(t)` | 22 *(all)* | **14** | **13** | **-1** | **3** | `WO-CHAR-16, 18` | `WO-CHAR-19` |
| **`LeaderPortal.tsx`**<br>`isFinalized` | `isDeleted \|\| isArchived \|\| Completed \| Installed \| agent Closed` (`:2652-2656`) | `isExcludedTicketCanonical(t) \|\| isWoCompletedOrClosedCanonical(t)` | 22 *(all)* | **5** | **9** | **+4** | **6** | `WO-CHAR-19` | `WO-CHAR-14, 15, 16, 17, 18` |
| **`LeaderPortal.tsx`**<br>`activeAssignedEligibleForReassign` | `Boolean(installerName) && !(Completed \| Installed \| agent Closed)` (`:2807, 2879-2887`) | `!isExcluded && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)` | 20 *(today active)* | **12** | **10** | **-2** | **8** | `WO-CHAR-14, 15, 16, 17, 18` | `WO-CHAR-04, 05, 19` |
| **`LeaderPortal.tsx`**<br>`installerActiveTicketsMap` / beban aktif | `Boolean(installerName) && statusWOInstaller !== Completed && !== Failed / Cancelled` (`:923, 963`) | `!isExcluded && isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)` | 20 *(today active)* | **11** | **10** | **-1** | **7** | `WO-CHAR-13, 14, 15, 16` | `WO-CHAR-04, 05, 19` |
| **`OverdueWorkOrdersView.tsx`**<br>`canReassign` | `Boolean(installerName) && !isTicketClosed(t)` (`:1114-1115, 1367-1368`) | `isTicketAssignedCanonical(t) && !isWoCompletedOrClosedCanonical(t)` | 21 *(active)* | **13** | **10** | **-3** | **7** | `WO-CHAR-12, 13, 14, 18, 21` | `WO-CHAR-04, 05` |
| **`ticketMyRepublicHelpers.ts`**<br>`isTicketAssignedToTechnician` (`WoAssignedTabView`) | `!deleted && !(Unassigned\|Belum Assign) && cleanMeaningfulField(id\|name)` (`:735-757`) | `!isExcluded && isTicketAssignedCanonical(t)` | 22 *(all)* | **15** | **18** | **+3** | **3** | `—` | `WO-CHAR-05, 06, 07` |
| **`ContractorAreaRecapView.tsx`**<br>`isComplete` | `!isCancel && !Pending && !Reschedule && (Done\|Resolved\|Closed\|Completed\|Installed)` (`:186-194`) | `isWoCompletedOrClosedCanonical(t)` | 21 *(active)* | **5** | **8** | **+3** | **5** | `WO-CHAR-19` | `WO-CHAR-15, 16, 17, 18` |
| **`ContractorAreaRecapView.tsx`**<br>`isAssign` | `Boolean(t.installerName?.trim())` (`:177`) | `isTicketAssignedCanonical(t)` | 21 *(active)* | **16** | **18** | **+2** | **2** | `—` | `WO-CHAR-04, 05` |
| **`TextToTableImporter.tsx`**<br>Export `ASSIGNED` | `!t.isArchived && Boolean(t.installerName)` (`:582-588`) | `!isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t)` | 22 *(all)* | **17** | **18** | **+1** | **3** | `WO-CHAR-22` | `WO-CHAR-04, 05` |
| **`leaderQuotaService.ts`**<br>`completedCount` *(Budi Santoso)* | `Completed \| Installed \| Done \| Closed` (`:409-415`) | `isWoCompletedOrClosedCanonical(t)` *(dalam `instTickets`)* | 20 *(today active)* | **3** | **3** | **0** | **2** | `WO-CHAR-19` | `WO-CHAR-16` |

---

## 3. Contoh Baris Fixture yang Hasilnya Berbeda

| No. WO Fixture | Kondisi / Atribut Kunci | Perbedaan Hasil (Rumus Lama vs Kanonik) | Dampak Operasional |
|---|---|---|---|
| **`WO-CHAR-02`** | `installerName=""`, `installerId=""`, `statusWOInstaller="Belum Assign"` | `isTicketUnassignedForInitialAssign`: **Lama = `false`** *(dianggap sudah assign)* → **Kanonik = `true`** *(unassigned)* | WO dengan status legacy `'Belum Assign'` kembali bisa di-assign Leader. |
| **`WO-CHAR-04`** | `installerName=""`, `installerId="inst_budi_01"`, `statusWOInstaller="Assigned"` | `LeaderReassignView`, `LeaderPortal`, `ReportDataWOView`, `ContractorAreaRecapView`, `TextToTableImporter`: **Lama = `false`** → **Kanonik = `true`** | WO yang terpasang lewat `installerId` tetap terhitung di semua view & bisa di-reassign. |
| **`WO-CHAR-05`** | `installerName=""`, `installerId="inst_andi_02"`, `statusWOInstaller="Belum Assign"` | `isTicketAssignedToTechnician` (`WoAssignedTabView`) & view lain: **Lama = `false`** → **Kanonik = `true`** | Menghilangkan selisih counter `WO Assigned` terhadap KPI Dashboard. |
| **`WO-CHAR-07`** | `installerName="-"`, `installerId=""`, `statusWOInstaller="Unassigned"` | `isTicketAssignedToTechnician` & `isTicketAssignedName`: **`false`** *(tolak `'-'`)*, sedangkan **`isTicketAssignedCanonical`: `true`** *(hanya cek `.trim()` non-kosong)* | **Temuan edge case engine:** lihat Catatan PO #2 di bawah sebelum 4B-2. |
| **`WO-CHAR-10`** | `statusWOInstaller="PROGRESS"`, `workSessionStatus="Sedang Dikerjakan"`, `checkInAt` terisi, `statusWOAgent="OPEN"` | `LeaderReassignView` `in_progress`: **Lama = `false`** *(masuk `waiting`)* → **Kanonik = `true`** | WO yang sudah check-in tidak lagi tersesat ke filter `Menunggu`. |
| **`WO-CHAR-12` & `WO-CHAR-13`** | `statusWOInstaller="Completed"` (`12`) / `"Installed"` (`13`), `statusWOAgent="In Progress"`, `approvalStatus="BUTUH APPROVAL"` | `ReportDataWOView` `completed` melewatkan `WO-CHAR-13` (`Installed`); `Overdue` `canReassign` & `LeaderReassignView` `in_progress` meloloskan `12` & `13` → **Kanonik (Opsi A): terkunci dari Reassign & masuk `completed`, namun TETAP di `DispatchVerificationDesk`** (`isTicketClosedCanonical = false`). | Memisahkan selesai lapangan vs closed resmi sesuai Opsi A. |
| **`WO-CHAR-14`** | `statusWOInstaller="Assigned"`, `statusWOAgent="Done"`, `approvalStatus="NONE"` | `LeaderReassignView` `eligibleCount` & `LeaderPortal`: **Lama = `true`** *(bisa reassign)* → **Kanonik = `false`** *(terkunci)* | Menghilangkan error selisih saat `LeaderReassignView` mengirim reassign yang ditolak backend. |
| **`WO-CHAR-15`** | `statusWOInstaller="Assigned"`, `statusWOAgent="OPEN"`, `ticketResult="Closed"` | `LeaderReassignView`, `ReportDataWOView`, `LeaderPortal`, `ContractorAreaRecapView`: **Lama tidak menganggap Closed** → **Kanonik = `true` (Closed)** | Seluruh komponen konsisten menghormati `ticketResult === 'Closed'`. |
| **`WO-CHAR-16`** | `statusWOInstaller="PROGRESS"`, `statusWOAgent="In Progress"`, `approvalStatus="APPROVED"`, `ticketResult="Open"` | `LeaderReassignView`, `assignmentClientHelpers`, `ReportDataWOView`, `LeaderPortal`, `leaderQuotaService`: **Lama masih menganggap aktif** → **Kanonik = Closed/Completed** | WO yang sudah di-approve Dispatch tidak lagi bisa di-reassign atau tertinggal dari laporan selesai. |
| **`WO-CHAR-17` & `WO-CHAR-18`** | `statusWOInstaller="Failed / Cancelled"` (`17` `APPROVED`, `18` `BUTUH APPROVAL`) | `LeaderReassignView`, `assignmentClientHelpers` (`18`), `ReportDataWOView`: **Lama = masih aktif / belum selesai** → **`isWoCompletedOrClosedCanonical` = `true`** | Lihat Catatan PO #1 untuk `ReportDataWOView` preset `completed`. |
| **`WO-CHAR-19`** | `statusWOInstaller="Completed"`, `approvalStatus="REJECTED"` (`REVISION`), `ticketResult="Open"` | **Semua rumus lama menganggap WO ini `Completed` (terkunci dari reassign)** → **`isWoCompletedOrClosedCanonical` = `false` (REVISION guard)** | Teknisi/Leader kini dapat memproses & me-reassign WO yang ditolak/revisi Dispatch. |
| **`WO-CHAR-22`** | `isDeleted=true`, `installerName="Budi Santoso"`, `statusWOInstaller="Completed"` | `TextToTableImporter` export `ASSIGNED` (**Lama = `true`**, hanya cek `!isArchived`) → **Kanonik = `false`** | Ticket terhapus tidak ikut terekspor. |

---

## 4. Poin Catatan untuk Keputusan PO Sebelum Commit 4B-2

1. **`ReportDataWOView.tsx` preset `completed` vs `Failed / Cancelled` (`WO-CHAR-17`, `WO-CHAR-18`):**
   - `isWoCompletedOrClosedCanonical(t)` (fungsi kanonik eksisting di `shared/woKpiEngine.ts:984`) mengembalikan `true` untuk status terminal batal (`Failed / Cancelled`, `Cancel`, `Cancelled`) sebagaimana dipakai oleh `classifyWorkOrder` (Overdue) & Dashboard.
   - Mohon konfirmasi PO pada 4B-2: apakah preset `completed` di `ReportDataWOView` memakai `isWoCompletedOrClosedCanonical(t)` secara langsung (hasil = **8**, mencakup seluruh status terminal selesai/batal), **atau** memfilter tambahan `!['cancel']` melalui `getCanonicalWoPrimaryStage(t) === 'complete_done'` (juga fungsi eksisting di `shared/woKpiEngine.ts:1079`)?
2. **Placeholder `installerName: '-'` (`WO-CHAR-07`) pada `isTicketAssignedCanonical`:**
   - `shared/woKpiEngine.ts:825` mengecek `Boolean(String(ticket.installerName || '').trim())` tanpa membersihkan token `'-'` / `'Unassigned'`, berbeda dengan `cleanMeaningfulField` di `ticketMyRepublicHelpers.ts:724` dan `isTicketAssignedName` di `assignmentClientHelpers.ts:99`.
   - Sesuai arahan Commit 4B-1 (`JANGAN ubah engine`), `shared/woKpiEngine.ts` tidak disentuh. Pada Commit 4B-2, bila `WoAssignedTabView` dan `assignmentClientHelpers` diarahkan ke `isTicketAssignedCanonical(t)`, data kotor `installerName === '-'` akan ikut dianggap assigned (kecuali PO mengizinkan penyesuaian terpisah pada `WoAssignedTabView` atau `shared/woKpiEngine.ts` di luar ruang lingkup).
