# MoraJaws Commit 4B-2b (Tahap 1: Analisis + Test Only) — Kelayakan Reassign Client ⊆ Server

**Tanggal:** 2026-12-15  
**Status:** **TAHAP 1 SELESAI — MENUNGGU KEPUTUSAN PO**  
**Batasan Keras Tahap 1:**
- **0 perubahan** pada keempat komponen kelayakan reassign (`LeaderReassignView.tsx`, `LeaderPortal.tsx`, `OverdueWorkOrdersView.tsx`, `assignmentClientHelpers.ts`).
- **0 perubahan** pada `shared/woKpiEngine.ts` maupun backend (`server/supabaseAdapter.ts`, `server.ts`, `api/`).
- Aturan server (`server/supabaseAdapter.ts:7822-7849`) diekstrak ke fungsi **test-only** pada `tests/woReassignPreconditionAnalysis.test.ts` dan diverifikasi langsung terhadap `WO_CHARACTERIZATION_TICKETS` (22 fixture).

---

## 1. Ekstraksi Aturan Server (`server/supabaseAdapter.ts:7822-7849`)

Fungsi backend `reassignTicketInSupabase` memeriksa status tiket sebelum scope/installer/cuti:
1. **Guard Hapus/Arsip (`server/supabaseAdapter.ts:7822-7832` → `409 WO_DELETED_OR_ARCHIVED`):**
   ```ts
   targetTicket.isDeleted || targetTicket.isArchived
   ```
2. **Guard Selesai/Tutup (`server/supabaseAdapter.ts:7834-7849` → `409 WO_COMPLETED_OR_CLOSED`):**
   ```ts
   targetTicket.statusWOInstaller === 'Completed' ||
   targetTicket.statusWOInstaller === 'Installed' ||
   targetTicket.statusWOAgent === 'Done' ||
   targetTicket.statusWOAgent === 'Closed' ||
   targetTicket.ticketResult === 'Closed'
   ```

Catatan penting dari aturan backend eksisting:
- **Case-sensitive** & **tanpa `REVISION` guard** → `WO-CHAR-19` (`statusWOInstaller='Completed'`, `approvalStatus='REJECTED'`) tetap **DITOLAK 409** oleh server (`KI-05`).
- **Tidak memeriksa `statusWOInstaller === 'Failed / Cancelled'` secara terpisah** → `WO-CHAR-18` (`BUTUH APPROVAL`, `ticketResult='Open'`) **LOLOS** di server (selaras PO Opsi B), sedangkan `WO-CHAR-17` (`Approved - Cancel`, `ticketResult='Closed'`) **DITOLAK 409** oleh check `ticketResult === 'Closed'`.
- **Tidak memeriksa `approvalStatus === 'APPROVED'` maupun `closedAt`** → `WO-CHAR-16` (`statusWOInstaller='PROGRESS'`, `statusWOAgent='In Progress'`, `approvalStatus='APPROVED'`, `ticketResult='Open'`) secara teknis **LOLOS** cek state `:7834-7849`.
- **Tidak memeriksa `statusWOAgent === 'Resolved'`** maupun apakah tiket sudah punya teknisi awal (`CHAR-01..03`).

### Hasil Eksekusi Aturan Server pada 22 Fixture (`WO-CHAR-01` s.d. `22`):
- **Server LOLOS (`14` baris):** `WO-CHAR-01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 16, 18, 20`
- **Server TOLAK (`8` baris):**
  - `WO-CHAR-12` (`statusWOInstaller='Completed'`)
  - `WO-CHAR-13` (`statusWOInstaller='Installed'`)
  - `WO-CHAR-14` (`statusWOAgent='Done'`)
  - `WO-CHAR-15` (`ticketResult='Closed'`)
  - `WO-CHAR-17` (`ticketResult='Closed'` pada Approved Cancel)
  - `WO-CHAR-19` (`statusWOInstaller='Completed'` walau `REJECTED`, `KI-05`)
  - `WO-CHAR-21` (`statusWOInstaller='Completed'`, `CHAR_PAST_WIB`)
  - `WO-CHAR-22` (`isDeleted=true` di `:7822`, plus `Completed`/`Closed`)

---

## 2. Evaluasi Dua Arah pada 22 Fixture — Kondisi Saat Ini (SEBELUM 4B-2b)

Ringkasan perilaku predikat **SAAT INI** (`n = 22` fixture; catatan interaksi pool runtime dijelaskan di kolom catatan):

| Komponen & Lokasi Kode | Predikat Reassign Saat Ini | Client Lolos (`n`) | (a) Client Lolos tapi Server Tolak *(WAJIB 0 sesudah 4B-2b)* | (b) Server Lolos tapi Client Blokir *("Lebih ketat dari server")* |
|---|---|---:|---|---|
| **1. `LeaderReassignView.tsx`**<br>`:106-117, :255-258, :276-284, :1665, :1812` | `Boolean(t.installerName) && !(Completed \| Installed \| Closed \| Resolved)` *(di dalam `todayActivePool`)* | **12** | **3 baris:**<br>- `WO-CHAR-14` (`statusWOAgent='Done'`)<br>- `WO-CHAR-15` (`ticketResult='Closed'`)<br>- `WO-CHAR-17` (`Approved - Cancel` `Closed`) | **5 baris:**<br>- `WO-CHAR-01, 02, 03` *(memang unassigned, bukan alur Reassign)*<br>- `WO-CHAR-04, 05` *(bug: ter-assign via `installerId` tanpa `installerName`)* |
| **2. `LeaderPortal.tsx`**<br>`:600-611, :2651-2656 (`!isFinalized`), :2807, :2879-2887` | `Boolean(t.installerName) && !(Completed \| Installed \| agent Closed)` *(catatan: `:2651` `alreadyAssigned` pakai `isTicketAssignedCanonical`)* | **12** | **3 baris:**<br>- `WO-CHAR-14` (`statusWOAgent='Done'`)<br>- `WO-CHAR-15` (`ticketResult='Closed'`)<br>- `WO-CHAR-17` (`Approved - Cancel` `Closed`) | **5 baris:**<br>- `WO-CHAR-01, 02, 03` *(unassigned)*<br>- `WO-CHAR-04, 05` *(inkonsistensi internal: `:2651` menganggap assigned tetapi `:604` `handleOpenReassignModal` menolak karena `!ticket.installerName`)* |
| **3. `OverdueWorkOrdersView.tsx`**<br>`canReassign` (`:612-623, :1111-1115, :1364-1368`) | `Boolean(t.installerName) && !isTicketClosedCanonical(t)` *(pada pool `overdueTickets` via `classifyWorkOrder`)* | **13** *(predikat mandiri)* | **5 baris (predikat mandiri):**<br>- `WO-CHAR-12` (`Completed`, `BUTUH APPROVAL`)<br>- `WO-CHAR-13` (`Installed`, `BUTUH APPROVAL`)<br>- `WO-CHAR-14` (`Done`)<br>- `WO-CHAR-19` (`Completed` + `REJECTED` → **bocor juga di runtime pool overdue!**)<br>- `WO-CHAR-21` (`Completed` kemarin) | **6 baris:**<br>- `WO-CHAR-01, 02, 03` *(unassigned)*<br>- `WO-CHAR-04, 05` *(hanya `installerId`, tanpa `installerName`)*<br>- `WO-CHAR-16` (`approvalStatus='APPROVED'` diblokir `isTicketClosedCanonical`, padahal server tidak cek `approvalStatus`) |
| **4. `validateReassignPreconditions`**<br>`src/services/assignmentClientHelpers.ts:674-874` | `!isDeleted && !isArchived && !(Completed \| Installed \| Done \| Closed \| ticketResult='Closed')` | **14** | **0 baris** | **0 baris** *(tidak memeriksa apakah WO unassigned `CHAR-01..03` maupun `approvalStatus='APPROVED'` `CHAR-16`)* |

### Bukti Mengapa `!isWoCompletedOrClosedCanonical` Mentah Tidak Dapat Dipakai di 4B-2b
Jika komponen dipaksa memakai `!isWoCompletedOrClosedCanonical(t)`:
- **Melanggar syarat mutlak `(a) = 0` pada `WO-CHAR-19`:** `isWoCompletedOrClosedCanonical(CHAR-19) = false` (karena `REVISION` guard menganggap `REJECTED` aktif kembali), sehingga client meloloskan `WO-CHAR-19` padahal `server/supabaseAdapter.ts:7835` menolaknya dengan HTTP `409 WO_COMPLETED_OR_CLOSED` (`KI-05`).
- **Melanggar keputusan PO Opsi B pada `WO-CHAR-18`:** `isWoCompletedOrClosedCanonical(CHAR-18) = true` (`Failed / Cancelled` dianggap selesai di `:1004`), sehingga client memblokir reassign `WO-CHAR-18` padahal Opsi B & server mengharuskan `WO-CHAR-18` **tetap bisa di-reassign**.

---

## 3. Penyelesaian Konflik: Opsi (i) vs Opsi (ii) & Analisis Risiko

Sesuai aturan bahwa komponen **tidak boleh menulis pengecualian ad-hoc atau rumus baru langsung di komponen**, berikut perbandingan dua opsi arsitektural:

### Opsi (i): Pertahankan Kondisi Lama Khusus Cabang Kelayakan Reassign (0 refactor predikat)
Menjaga kondisi lama di masing-masing cabang kelayakan reassign seperti kondisi sebelum 4B-2b.

- **Arah (a) Client lolos tapi Server tolak:**
  - `LeaderReassignView`: **3** (`CHAR-14, 15, 17`) ❌ **GAGAL syarat `(a) = 0`**
  - `LeaderPortal`: **3** (`CHAR-14, 15, 17`) ❌ **GAGAL syarat `(a) = 0`**
  - `OverdueWorkOrdersView`: **5** predikat mandiri (`CHAR-12, 13, 14, 19, 21`) & **bocor di runtime** untuk `CHAR-19` overdue ❌ **GAGAL syarat `(a) = 0`**
  - `validateReassignPreconditions`: **0**
- **Arah (b) Server lolos tapi Client blokir:** sama persis dengan kondisi SEBELUM (`LeaderReassignView` & `LeaderPortal` = `5`; `Overdue` = `6`; `validateReassignPreconditions` = `0`).
- **Risiko Opsi (i):**
  1. **Risiko Kritis Operasional:** Syarat wajib `(a) = 0` tidak tercapai. Leader tetap melihat tombol *Reassign Teknisi* pada `CHAR-14` (`Done`), `CHAR-15` (`Closed`), `CHAR-17` (`Approved - Cancel` `Closed`), serta `CHAR-19` di tab Overdue, lalu menerima error HTTP `409 WO_COMPLETED_OR_CLOSED` saat submit.
  2. **Fragmentasi Berlanjut:** Keempat titik tetap menggunakan 4 kondisi berbeda, tidak membaca `installerId` (`CHAR-04, 05`), dan `LeaderPortal.tsx` tetap mengandung kontradiksi internal antara `:2651` (`isTicketAssignedCanonical`) vs `:604` (`!ticket.installerName`).

### Opsi (ii): Satu Helper Bernama Jelas Sebagai Cermin Aturan Server (`server/supabaseAdapter.ts:7822-7849`)
Mengekstrak aturan server menjadi **satu helper bersama** (mis. di `src/services/assignmentClientHelpers.ts`) yang didokumentasikan eksplisit merujuk `server/supabaseAdapter.ts:7822-7849` (bersifat sementara sampai cacat backend `KI-05` & `approvalStatus` dibereskan). Di bawah Opsi (ii), kami sajikan **dua sub-varian** terkait batas **"lebih ketat dari server" (`(b)`)** untuk keputusan PO:

#### Sub-Opsi (ii-A): Cermin Server Murni + Assigned Guard pada UI
- **Definisi konseptual:**
  - Helper kunci server: `isTicketLockedForReassignByServerRule(t)` = `isExcludedTicketCanonical(t) || isServerReassignCompletedOrClosedMirror(t)` (cermin 1:1 `server/supabaseAdapter.ts:7822-7849`).
  - UI (`LeaderReassignView`, `LeaderPortal`, `Overdue`): `!isTicketLockedForReassignByServerRule(t) && isTicketAssignedCanonical(t)`
  - Validator (`validateReassignPreconditions`): `!isTicketLockedForReassignByServerRule(t)` *(di samping validasi scope/reason/target installer/same-installer yang sudah ada)*
- **Arah (a) Client lolos tapi Server tolak:** **0 di semua 4 komponen** ✅ (`CHAR-12, 13, 14, 15, 17, 19, 21, 22` seluruhnya diblokir).
- **Arah (b) Server lolos tapi Client blokir:**
  - `LeaderReassignView`, `LeaderPortal`, `OverdueWorkOrdersView`: **3 baris** (`WO-CHAR-01, 02, 03` — tiket *Unassigned*, harus melalui menu **Assign WO**, bukan Reassign). `WO-CHAR-04 & 05` (`installerId` tanpa nama) kini lolos dan sinkron dengan `LeaderPortal:2651`.
  - `validateReassignPreconditions`: **0 baris** (cermin murni aturan state `:7822-7849`).
- **Risiko Sub-Opsi (ii-A):**
  1. **`WO-CHAR-16` (`APPROVED` saat `statusWOInstaller='PROGRESS'`) melonggar di `OverdueWorkOrdersView`:** Sebelumnya `Overdue` memblokir `CHAR-16` melalui `isTicketClosedCanonical`, sedangkan pada (ii-A) seluruh UI akan meloloskan `CHAR-16` karena `server/supabaseAdapter.ts:7834-7849` lupa memeriksa `approvalStatus === 'APPROVED'`.
  2. **Dependensi `KI-04` (`WO-CHAR-07`, `installerName='-'`):** Menggunakan `isTicketAssignedCanonical` membuat `CHAR-07` tetap dianggap assigned di 3 UI (sama seperti kondisi lama `Boolean(t.installerName)`), hingga perbaikan placeholder `'-'` di `shared/woKpiEngine.ts` diputuskan.

#### Sub-Opsi (ii-B — Rekomendasi): Cermin Server + Lock Resmi (`isTicketClosedCanonical`) + Assigned Guard pada UI
- **Definisi konseptual:** Composing purely from existing canonical functions + the single server-mirror helper (tanpa kondisi ad-hoc baru):
  - Helper lock: `isTicketLockedForReassign(t)` = `isTicketLockedForReassignByServerRule(t) || isTicketClosedCanonical(t)`
  - UI (`LeaderReassignView`, `LeaderPortal`, `Overdue`): `!isTicketLockedForReassign(t) && isTicketAssignedCanonical(t)`
  - Validator (`validateReassignPreconditions`): juga memblokir `isTicketClosedCanonical(t)` pada tahap state check.
- **Arah (a) Client lolos tapi Server tolak:** **0 di semua 4 komponen** ✅.
- **Arah (b) Server lolos tapi Client blokir ("lebih ketat dari server"):**
  - `LeaderReassignView`, `LeaderPortal`, `OverdueWorkOrdersView`: **4 baris**:
    1. `WO-CHAR-01` — Unassigned bersih (bukan alur Reassign)
    2. `WO-CHAR-02` — Unassigned legacy `'Belum Assign'` (bukan alur Reassign)
    3. `WO-CHAR-03` — Orphan status `'Assigned'` tanpa `installerName`/`installerId` (bukan alur Reassign)
    4. **`WO-CHAR-16`** — `approvalStatus === 'APPROVED'` oleh Dispatch (`isTicketClosedCanonical = true`), diblokir secara sadar di client agar WO yang sudah disahkan Dispatch tidak dialihkan ulang walau field `statusWOInstaller='PROGRESS'`/`statusWOAgent='In Progress'` belum tertutup di `:7834-7849`.
  - `validateReassignPreconditions`: **1 baris** (`WO-CHAR-16` — atau `4` bila kelak dituntut `isTicketAssignedCanonical`).
- **Risiko Sub-Opsi (ii-B):**
  1. **Gap client lebih ketat dari server untuk `CHAR-16`:** Jika suatu saat ada kebutuhan bisnis mengalihkan WO yang sudah `APPROVED` (`CHAR-16`) tanpa re-open Dispatch, client akan menolaknya (perilaku yang justru diinginkan secara SOP).
  2. **Keterkaitan sekunder di `LeaderReassignView.tsx`:** Fungsi `isTicketCompletedOrClosed(t)` di `LeaderReassignView.tsx:106` saat ini juga dipakai di `getReassignBadge` (`:129`) dan filter tab `'waiting'` (`:302`). Pada implementasi Tahap 2, pemisahan helper kelayakan reassign dari `isWoCompletedOrClosedCanonical` menjaga `WO-CHAR-18` (`Failed / Cancelled`) tetap menampilkan badge crimson `FAILED / CANCELLED` (`:147`) bukan hijau selesai, dan tetap bisa di-reassign sesuai Opsi B.
  3. **Dependensi `KI-04` (`WO-CHAR-07`, `installerName='-'`):** Sama dengan (ii-A) dan kondisi lama: `CHAR-07` masih lolos hingga `isTicketAssignedCanonical` dibersihkan pada task `KI-04`.

---

## 4. Nasib `WO-CHAR-12` s.d. `WO-CHAR-19` per Komponen (Sebelum vs Sesudah tiap Opsi)

Keterangan: **LOLOS** = memenuhi syarat state/assignment untuk Reassign (`true`); **BLOKIR** = tombol/aksi/validator menolak Reassign (`false`).

| Fixture & Kondisi Kunci | Server (`:7822-7849`) | Komponen | SEBELUM | Opsi (i) | Opsi (ii-A) | Opsi (ii-B) |
|---|---|---|---|---|---|---|
| **`WO-CHAR-12`**<br>`Completed`, `In Progress`, `BUTUH APPROVAL` | **TOLAK** (`409`) | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | BLOKIR<br>BLOKIR<br>**LOLOS (a)** ❌<br>BLOKIR | BLOKIR<br>BLOKIR<br>**LOLOS (a)** ❌<br>BLOKIR | BLOKIR<br>BLOKIR<br>**BLOKIR** ✅<br>BLOKIR | BLOKIR<br>BLOKIR<br>**BLOKIR** ✅<br>BLOKIR |
| **`WO-CHAR-13`**<br>`Installed`, `In Progress`, `BUTUH APPROVAL` | **TOLAK** (`409`) | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | BLOKIR<br>BLOKIR<br>**LOLOS (a)** ❌<br>BLOKIR | BLOKIR<br>BLOKIR<br>**LOLOS (a)** ❌<br>BLOKIR | BLOKIR<br>BLOKIR<br>**BLOKIR** ✅<br>BLOKIR | BLOKIR<br>BLOKIR<br>**BLOKIR** ✅<br>BLOKIR |
| **`WO-CHAR-14`**<br>`Assigned`, `statusWOAgent='Done'`, `NONE` | **TOLAK** (`409`) | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | **LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>BLOKIR | **LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>BLOKIR | **BLOKIR** ✅<br>**BLOKIR** ✅<br>**BLOKIR** ✅<br>BLOKIR | **BLOKIR** ✅<br>**BLOKIR** ✅<br>**BLOKIR** ✅<br>BLOKIR |
| **`WO-CHAR-15`**<br>`Assigned`, `OPEN`, `ticketResult='Closed'` | **TOLAK** (`409`) | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | **LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>BLOKIR<br>BLOKIR | **LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>BLOKIR<br>BLOKIR | **BLOKIR** ✅<br>**BLOKIR** ✅<br>BLOKIR<br>BLOKIR | **BLOKIR** ✅<br>**BLOKIR** ✅<br>BLOKIR<br>BLOKIR |
| **`WO-CHAR-16`**<br>`PROGRESS`, `In Progress`, **`APPROVED`**, `Open` | **LOLOS** *(server tak cek `APPROVED`)* | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | LOLOS<br>LOLOS<br>BLOKIR **(b)**<br>LOLOS | LOLOS<br>LOLOS<br>BLOKIR **(b)**<br>LOLOS | LOLOS<br>LOLOS<br>**LOLOS** *(melonggar)*<br>LOLOS | **BLOKIR (b)**<br>**BLOKIR (b)**<br>BLOKIR **(b)**<br>**BLOKIR (b)** |
| **`WO-CHAR-17`**<br>`Failed / Cancelled`, `Cancel`, `APPROVED`, `Closed` | **TOLAK** (`409`) | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | **LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>BLOKIR<br>BLOKIR | **LOLOS (a)** ❌<br>**LOLOS (a)** ❌<br>BLOKIR<br>BLOKIR | **BLOKIR** ✅<br>**BLOKIR** ✅<br>BLOKIR<br>BLOKIR | **BLOKIR** ✅<br>**BLOKIR** ✅<br>BLOKIR<br>BLOKIR |
| **`WO-CHAR-18`**<br>`Failed / Cancelled`, `OPEN`, `BUTUH APPROVAL`, `Open` | **LOLOS** *(Opsi B)* | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | LOLOS<br>LOLOS<br>LOLOS<br>LOLOS | LOLOS<br>LOLOS<br>LOLOS<br>LOLOS | LOLOS *(Opsi B)*<br>LOLOS *(Opsi B)*<br>LOLOS *(Opsi B)*<br>LOLOS *(Opsi B)* | LOLOS *(Opsi B)*<br>LOLOS *(Opsi B)*<br>LOLOS *(Opsi B)*<br>LOLOS *(Opsi B)* |
| **`WO-CHAR-19`**<br>`Completed`, `In Progress`, `REJECTED` *(KI-05)* | **TOLAK** (`409`) | `LeaderReassignView`<br>`LeaderPortal`<br>`Overdue canReassign`<br>`validateReassign` | BLOKIR<br>BLOKIR<br>**LOLOS (a)** ❌<br>BLOKIR | BLOKIR<br>BLOKIR<br>**LOLOS (a)** ❌<br>BLOKIR | BLOKIR<br>BLOKIR<br>**BLOKIR** ✅<br>BLOKIR | BLOKIR<br>BLOKIR<br>**BLOKIR** ✅<br>BLOKIR |

---

## 5. Poin Keputusan PO Sebelum Tahap 2 (`4B-2b` Implementasi Komponen)

1. **Pemilihan Arsitektur Konflik:** Pilih **Opsi (i)** atau **Opsi (ii)** (rekomendasi: **Opsi (ii)**, karena hanya Opsi (ii) yang memenuhi `(a) = 0`).
2. **Bila memilih Opsi (ii), persetujuan atas daftar `(b) Server lolos tapi Client blokir` ("lebih ketat dari server"):**
   - **Setujui `(b)` untuk `WO-CHAR-01, 02, 03`** (tiket belum di-assign / tidak punya teknisi wajib melalui Assign WO, bukan Reassign).
   - **Pilih Sub-opsi `(ii-A)` atau `(ii-B)` untuk `WO-CHAR-16` (`approvalStatus === 'APPROVED'`):**
     - `(ii-A)` menyamakan 100% status lock dengan server (tetapi melonggarkan `OverdueWorkOrdersView` untuk WO `APPROVED` yang status instalasinya tertinggal `PROGRESS`).
     - **`(ii-B)` (rekomendasi)** memblokir `WO-CHAR-16` di semua 4 komponen memakai `isTicketClosedCanonical` sebagai pengaman operasional atas `APPROVED` Dispatch (`(b)` bertambah 1 baris: `WO-CHAR-16`).
3. **Konfirmasi ruang lingkup `LeaderPortal:2652` (`!isFinalized`)** ikut diseragamkan memakai helper Opsi (ii) bersama `:608`, `:2807`, dan `:2879-2887` agar tidak ada celah dropdown baris vs modal reassign.
