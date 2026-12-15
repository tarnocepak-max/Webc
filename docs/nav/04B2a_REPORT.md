# MoraJaws Commit 4B-2a — Migrasi Komponen Tampilan/Laporan & Rekonsiliasi KPI

**Tanggal:** 2026-12-15  
**Scope Commit 4B-2a:** Migrasi **HANYA** komponen tampilan/laporan sesuai keputusan PO atas `docs/nav/04B1b_FINDINGS.md`:
1. `src/components/reports/ReportDataWOView.tsx`
2. `src/components/reports/ContractorAreaRecapView.tsx`
3. `src/components/textToTable/TextToTableImporter.tsx` (**hanya `CHAR-22`** untuk mengecualikan `isDeleted`/`isArchived` via `isExcludedTicketCanonical`; filter `KI-04` `installerName` dipertahankan)

**Dikeluarkan / Tidak Diubah di 4B-2a:**
- `shared/woKpiEngine.ts`, `server.ts`, `server/`, `api/`, `src/services/leaderQuotaService.ts`
- 3 komponen `KI-04` placeholder `'-'` (`assignmentClientHelpers.ts`, `ticketMyRepublicHelpers.ts`, `TextToTableImporter.tsx` predikat `ASSIGNED`/`UNASSIGNED`)
- Seluruh komponen kelayakan reassign **`4B-2b`** (`LeaderReassignView.tsx`, `LeaderPortal.tsx`, `OverdueWorkOrdersView.tsx`, `validateReassignPreconditions`)

---

## 1. Laporan Angka Sebelum / Sesudah per Komponen pada 22 Fixture

Sumber dataset: `tests/fixtures/woClassificationCharacterizationFixture.ts` (`22` tiket `WO-CHAR-01` s.d. `WO-CHAR-22`; `activePool` = `21` non-deleted/non-archived; `todayActivePool` pada `CHAR_TODAY_WIB = '2026-12-14'` = `20`).

| Komponen & Predikat | Pool (`n`) | Sebelum | Sesudah (4B-2a) | Delta | Hanya di Sebelum | Hanya di Sesudah | Catatan Keputusan PO |
|---|---:|---:|---:|---:|---|---|---|
| **`ReportDataWOView.tsx`** — Preset `completed` (`'WO Selesai (Closed)'`, tabel **dan** badge tab via `isReportDataWoCompletedTicket`) | `21` (`activePool`) | Tabel: `4`<br>Badge: `4` *(inkonsisten `'Resolved'`)* | Tabel: **`3`**<br>Badge: **`3`** | `-1` | `WO-CHAR-12`, `WO-CHAR-14`, `WO-CHAR-19`, `WO-CHAR-21` | `WO-CHAR-15`, `WO-CHAR-16`, `WO-CHAR-17` | Acuan = `isTicketClosedCanonical` (`counts.closed`); **`WO-CHAR-18` (`Failed / Cancelled` `BUTUH APPROVAL`) TIDAK terhitung**; selisih internal `'Resolved'` antara tabel (`:145-152`) & badge (`:515-523`) dihapus. |
| **`ReportDataWOView.tsx`** — Preset `wo_installer` (`'Kinerja Teknisi'`, tabel **dan** badge tab via `isReportDataWoInstallerTicket`) | `21` (`activePool`) | `16` | **`18`** | `+2` | `—` | `WO-CHAR-04`, `WO-CHAR-05` | Memakai `!isExcludedTicketCanonical(t) && isTicketAssignedCanonical(t)`. |
| **`ContractorAreaRecapView.tsx`** — `isAssign` | `21` (`activePool`) | `16` | **`18`** | `+2` | `—` | `WO-CHAR-04`, `WO-CHAR-05` | Memakai `isTicketAssignedCanonical(t)`. |
| **`ContractorAreaRecapView.tsx`** — `isCancel` (**Opsi B**) | `21` (`activePool`) | `2` | **`2`** | `0` | `—` | `—` | `WO-CHAR-17` & `WO-CHAR-18` tetap terpisah di kolom `Cancel` via `classifyInstallerStatus(t) === 'cancel' \|\| matchesKpiFilterCanonical(..., 'report_cancel') \|\| matchesKpiFilterCanonical(..., 'approved_cancel')`. |
| **`ContractorAreaRecapView.tsx`** — `isComplete` | `21` (`activePool`) | `5` | **`6`** | `+1` | `WO-CHAR-19` (`REJECTED`) | `WO-CHAR-15` (`Closed`), `WO-CHAR-16` (`closedAt`/`APPROVED`) | Memakai `!isCancel && isWoCompletedOrClosedCanonical(t)`; `WO-CHAR-18` tidak bocor ke `Complete` (`todayActivePool`: `complete=5, cancel=2, uncomplete=13, total=20`). |
| **`ContractorAreaRecapView.tsx`** — `isUncomplete` | `21` (`activePool`) | `14` | **`13`** | `-1` | `WO-CHAR-15`, `WO-CHAR-16` | `WO-CHAR-19` (`REJECTED`) | Partisi saling lepas: `6 + 2 + 13 = 21 === totalWO`. |
| **`TextToTableImporter.tsx`** — Export `ALL` (`CHAR-22` saja) | `22` (`allTickets`) | `22` | **`21`** | `-1` | `WO-CHAR-22` (`isDeleted=true`) | `—` | `!isExcludedTicketCanonical(t)` diterapkan seragam pada `handleExportFile` & counter UI `"WO Siap Ekspor"`. |
| **`TextToTableImporter.tsx`** — Export `ASSIGNED` (`CHAR-22` saja; `KI-04` tetap) | `22` (`allTickets`) | `17` | **`16`** | `-1` | `WO-CHAR-22` (`isDeleted=true`) | `—` | Predikat `UNASSIGNED`/`ASSIGNED` (`!t.installerName` / `Boolean(t.installerName)`) dipertahankan sesuai `KI-04`. |

---

## 2. Rekonsiliasi KPI Dashboard ↔ `ReportDataWOView` (`super_admin` & `dispatch`)

Diverifikasi pada `tests/woClassificationReconciliation.test.ts` (baik selektor murni maupun render SSR `renderToStaticMarkup` dengan `initialReportType="completed"` & `initialExactAppointmentDate={CHAR_TODAY_WIB}`):

- **`super_admin`:**
  - `computeKpiSummaryCanonical(..., { dateWIB: CHAR_TODAY_WIB, scopeRole: 'super_admin' }).counts.closed` = **`3`** (`WO-CHAR-15, WO-CHAR-16, WO-CHAR-17`)
  - Badge tab `'WO Selesai (Closed)'` = **`3`**
  - Banner `'Hasil Laporan: 3 Work Order'` & jumlah baris `<tr>` ter-render = **`3`**
  - `WO-CHAR-18` (`Failed / Cancelled`, `BUTUH APPROVAL`), `WO-CHAR-12/13/14/19/21`, & `WO-CHAR-22` (`isDeleted`) = **0 baris**
- **`dispatch`:**
  - `computeKpiSummaryCanonical(..., { dateWIB: CHAR_TODAY_WIB, scopeRole: 'dispatch' }).counts.closed` = **`3`**
  - Badge tab `'WO Selesai (Closed)'` = **`3`**
  - Banner `'Hasil Laporan: 3 Work Order'` & jumlah baris `<tr>` ter-render = **`3`**

---

## 3. Pencatatan `KI-05` & Cek Kecil `tests/backgroundOperations.test.ts` (`:324` vs `:286`)

- **`KI-05` (`docs/nav/KNOWN_ISSUES.md`):** Cacat backend `server/supabaseAdapter.ts:7834-7849` (`WO_COMPLETED_OR_CLOSED`) dicatat tanpa mengubah backend, sebagai dasar aturan `client-eligible ⊆ server-eligible` untuk Commit **4B-2b**.
- **Cek Kecil `backgroundOperations.test.ts` (`:286` vs `:324`):**
  - File `tests/backgroundOperations.test.ts` dan `src/index.css` **tidak berubah** dan masih merupakan kegagalan baseline **KI-03** yang sama persis (`5 pass, 1 fail`).
  - Runner `node:test` (`npx tsx --test`) mencetak dua nomor baris berbeda dalam laporan kegagalan yang sama:
    - `location: '.../tests/backgroundOperations.test.ts:286:1'` → baris awal deklarasi `test('Architecture & UI invariants: ...')` (ringkasan test);
    - `stack: at TestContext.<anonymous> (.../tests/backgroundOperations.test.ts:324:10)` → baris tepat assertion `assert.ok(cssSrc.includes('linear-gradient(90deg, #8d39ed, #6848ef, #35cfe6)'))`.
