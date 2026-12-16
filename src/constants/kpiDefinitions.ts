import type { WOKpiFilterKey } from '../types/index.ts';

export type KpiTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';
export type KpiTier = 1 | 2 | 3;
export type StatusFamily = 'report' | 'verification' | 'work';

export type KpiIconName =
  | 'layers'
  | 'user_x'
  | 'user_check'
  | 'clock'
  | 'activity'
  | 'file_warning'
  | 'check_circle'
  | 'calendar_clock'
  | 'x_circle'
  | 'clipboard_check'
  | 'rotate_ccw'
  | 'lock'
  | 'alert_triangle'
  | 'camera'
  | 'clipboard_list'
  | 'hourglass'
  | 'inbox';

export interface KpiDefinition {
  key: WOKpiFilterKey;
  label: string;
  shortLabel: string;
  sublabel: string;
  tone: KpiTone;
  icon: KpiIconName;
  tier: KpiTier;
  family?: StatusFamily;
}

/**
 * Kamus KPI Bersama MoraJaws (Single Source of Truth untuk istilah, label, tone, ikon, dan tier).
 *
 * Istilah baku lintas menu:
 * - Complete   : pekerjaan / laporan selesai
 * - Pending    : pekerjaan / laporan tertunda kendala teknis
 * - Reschedule : penjadwalan ulang
 * - Cancel     : pembatalan
 * - Butuh Approval : antrean verifikasi / persetujuan Dispatch
 * - Belum Assign   : belum ada teknisi ditugaskan
 * - Check-in / Progress : teknisi sedang mengerjakan di lapangan
 * - Perlu Revisi   : dikembalikan Dispatch untuk perbaikan teknisi
 */
export const KPI_DEFINITIONS: Record<WOKpiFilterKey, KpiDefinition> = {
  total_today: {
    key: 'total_today',
    label: 'Total WO Hari Ini',
    shortLabel: 'Total WO',
    sublabel: 'Volume appointment harian (WIB)',
    tone: 'neutral',
    icon: 'layers',
    tier: 1,
    family: 'work'
  },
  unassigned: {
    key: 'unassigned',
    label: 'Belum Assign',
    shortLabel: 'Belum Assign',
    sublabel: 'Menunggu Leader pilih teknisi',
    tone: 'warning',
    icon: 'user_x',
    tier: 1,
    family: 'work'
  },
  assigned: {
    key: 'assigned',
    label: 'Sudah Assign',
    shortLabel: 'Sudah Assign',
    sublabel: 'Teknisi sudah ditugaskan',
    tone: 'info',
    icon: 'user_check',
    tier: 2,
    family: 'work'
  },
  not_checked_in: {
    key: 'not_checked_in',
    label: 'Belum Check-in',
    shortLabel: 'Belum Check-in',
    sublabel: 'Menunggu check-in teknisi di lokasi',
    tone: 'neutral',
    icon: 'clock',
    tier: 2,
    family: 'work'
  },
  checked_in_progress: {
    key: 'checked_in_progress',
    label: 'Check-in / Progress',
    shortLabel: 'Check-in / Progress',
    sublabel: 'Sedang dikerjakan di lapangan',
    tone: 'info',
    icon: 'activity',
    tier: 2,
    family: 'work'
  },
  report_pending: {
    key: 'report_pending',
    label: 'Report Pending',
    shortLabel: 'Pending',
    sublabel: 'Laporan teknisi: Pending',
    tone: 'warning',
    icon: 'file_warning',
    tier: 2,
    family: 'report'
  },
  report_complete: {
    key: 'report_complete',
    label: 'Report Complete',
    shortLabel: 'Complete',
    sublabel: 'Laporan teknisi: Complete',
    tone: 'success',
    icon: 'check_circle',
    tier: 2,
    family: 'report'
  },
  report_reschedule: {
    key: 'report_reschedule',
    label: 'Report Reschedule',
    shortLabel: 'Reschedule',
    sublabel: 'Laporan teknisi: Reschedule',
    tone: 'info',
    icon: 'calendar_clock',
    tier: 2,
    family: 'report'
  },
  report_cancel: {
    key: 'report_cancel',
    label: 'Report Cancel',
    shortLabel: 'Cancel',
    sublabel: 'Laporan teknisi: Cancel',
    tone: 'danger',
    icon: 'x_circle',
    tier: 2,
    family: 'report'
  },
  butuh_approval: {
    key: 'butuh_approval',
    label: 'Butuh Approval',
    shortLabel: 'Butuh Approval',
    sublabel: 'Antrean verifikasi Dispatch',
    tone: 'warning',
    icon: 'clipboard_check',
    tier: 1,
    family: 'verification'
  },
  approved: {
    key: 'approved',
    label: 'Approved',
    shortLabel: 'Approved',
    sublabel: 'Sudah disetujui Dispatch',
    tone: 'success',
    icon: 'check_circle',
    tier: 3,
    family: 'verification'
  },
  approved_done: {
    key: 'approved_done',
    label: 'Approved - Complete',
    shortLabel: 'Approved · Complete',
    sublabel: 'Hasil Dispatch: Complete · Closed',
    tone: 'success',
    icon: 'check_circle',
    tier: 3,
    family: 'verification'
  },
  approved_pending: {
    key: 'approved_pending',
    label: 'Approved - Pending',
    shortLabel: 'Approved · Pending',
    sublabel: 'Hasil Dispatch: Pending · Closed',
    tone: 'warning',
    icon: 'clock',
    tier: 3,
    family: 'verification'
  },
  approved_reschedule: {
    key: 'approved_reschedule',
    label: 'Approved - Reschedule',
    shortLabel: 'Approved · Reschedule',
    sublabel: 'Hasil Dispatch: Reschedule · Closed',
    tone: 'info',
    icon: 'calendar_clock',
    tier: 3,
    family: 'verification'
  },
  approved_cancel: {
    key: 'approved_cancel',
    label: 'Approved - Cancel',
    shortLabel: 'Approved · Cancel',
    sublabel: 'Hasil Dispatch: Cancel · Closed',
    tone: 'danger',
    icon: 'x_circle',
    tier: 3,
    family: 'verification'
  },
  revision_rejected: {
    key: 'revision_rejected',
    label: 'Perlu Revisi',
    shortLabel: 'Perlu Revisi',
    sublabel: 'Dikembalikan ke teknisi',
    tone: 'danger',
    icon: 'rotate_ccw',
    tier: 3,
    family: 'verification'
  },
  revision_unassigned: {
    key: 'revision_unassigned',
    label: 'Revisi / Belum Assign',
    shortLabel: 'Revisi / Belum Assign',
    sublabel: 'Butuh revisi atau penugasan teknisi',
    tone: 'warning',
    icon: 'alert_triangle',
    tier: 3,
    family: 'work'
  },
  kendala_revisi: {
    key: 'kendala_revisi',
    label: 'Kendala / Revisi',
    shortLabel: 'Kendala',
    sublabel: 'Revisi Dispatch atau kendala teknis',
    tone: 'danger',
    icon: 'alert_triangle',
    tier: 2,
    family: 'work'
  },
  closed: {
    key: 'closed',
    label: 'Ticket Closed',
    shortLabel: 'Closed',
    sublabel: 'Finalisasi verifikasi Dispatch',
    tone: 'neutral',
    icon: 'lock',
    tier: 3,
    family: 'verification'
  },
  unmapped_distribution: {
    key: 'unmapped_distribution',
    label: 'Belum Terdistribusi',
    shortLabel: 'Unmapped',
    sublabel: 'Belum masuk scope Leader',
    tone: 'warning',
    icon: 'alert_triangle',
    tier: 2,
    family: 'work'
  },
  // Catatan semantik KPI Field:
  // - field_checkin: aktivitas (non-eksklusif) — dapat beririsan dengan status laporan; jangan dijumlahkan ke total WO unik.
  // - field_complete / field_pending / field_reschedule / field_cancel: status laporan kanonik (saling eksklusif satu sama lain).
  // - field_requested: status awal (sudah assign, belum check-in, belum ada laporan).
  field_checkin: {
    key: 'field_checkin',
    label: 'Check-in',
    shortLabel: 'Check-in',
    sublabel: 'Aktivitas · Foto Rumah + GPS Valid',
    tone: 'info',
    icon: 'camera',
    tier: 2,
    family: 'work'
  },
  field_complete: {
    key: 'field_complete',
    label: 'Complete',
    shortLabel: 'Complete',
    sublabel: 'Laporan teknisi: Complete',
    tone: 'success',
    icon: 'check_circle',
    tier: 2,
    family: 'report'
  },
  field_requested: {
    key: 'field_requested',
    label: 'Tugas Baru',
    shortLabel: 'Tugas Baru',
    sublabel: 'Sudah assign, menunggu check-in',
    tone: 'neutral',
    icon: 'clipboard_list',
    tier: 2,
    family: 'work'
  },
  field_reschedule: {
    key: 'field_reschedule',
    label: 'Reschedule',
    shortLabel: 'Reschedule',
    sublabel: 'Laporan teknisi: Reschedule',
    tone: 'info',
    icon: 'calendar_clock',
    tier: 2,
    family: 'report'
  },
  field_pending: {
    key: 'field_pending',
    label: 'Pending',
    shortLabel: 'Pending',
    sublabel: 'Laporan teknisi: Pending',
    tone: 'warning',
    icon: 'hourglass',
    tier: 2,
    family: 'report'
  },
  field_cancel: {
    key: 'field_cancel',
    label: 'Cancel',
    shortLabel: 'Cancel',
    sublabel: 'Laporan teknisi: Cancel',
    tone: 'danger',
    icon: 'x_circle',
    tier: 2,
    family: 'report'
  }
};

export const KPI_FILTER_LABELS: Record<WOKpiFilterKey, string> = Object.keys(KPI_DEFINITIONS).reduce(
  (acc, key) => {
    const k = key as WOKpiFilterKey;
    acc[k] = KPI_DEFINITIONS[k].label;
    return acc;
  },
  {} as Record<WOKpiFilterKey, string>
);

export const ACTIONABLE_KPI_KEYS: ReadonlySet<WOKpiFilterKey> = new Set<WOKpiFilterKey>([
  'butuh_approval',
  'unassigned',
  'revision_rejected',
  'kendala_revisi'
]);

export const DASHBOARD_TIER1_HEADLINE_KEYS: WOKpiFilterKey[] = [
  'total_today',
  'butuh_approval',
  'unassigned'
];

export const DASHBOARD_TIER2_LIFECYCLE_KEYS: WOKpiFilterKey[] = [
  'checked_in_progress',
  'report_pending',
  'report_complete',
  'report_reschedule',
  'report_cancel'
];

export const DASHBOARD_TIER3_APPROVAL_KEYS: WOKpiFilterKey[] = [
  'butuh_approval',
  'approved',
  'approved_done',
  'approved_pending',
  'approved_reschedule',
  'approved_cancel',
  'revision_rejected',
  'closed'
];

export const INSTALLER_PRIMARY_KPI_KEYS: Array<{
  id: 'tugas_baru' | 'checkin' | 'selesai' | 'kendala';
  filterKey: WOKpiFilterKey;
  label: string;
  sublabel: string;
  tone: KpiTone;
  icon: KpiIconName;
}> = [
  {
    id: 'tugas_baru',
    filterKey: 'field_requested',
    label: KPI_DEFINITIONS.field_requested.label,
    sublabel: KPI_DEFINITIONS.field_requested.sublabel,
    tone: 'neutral',
    icon: 'clipboard_list'
  },
  {
    id: 'checkin',
    filterKey: 'field_checkin',
    label: KPI_DEFINITIONS.field_checkin.label,
    sublabel: KPI_DEFINITIONS.field_checkin.sublabel,
    tone: 'info',
    icon: 'camera'
  },
  {
    id: 'selesai',
    filterKey: 'field_complete',
    label: 'Selesai',
    sublabel: 'Laporan selesai atau Approved',
    tone: 'success',
    icon: 'check_circle'
  },
  {
    id: 'kendala',
    filterKey: 'kendala_revisi',
    label: 'Kendala',
    sublabel: KPI_DEFINITIONS.kendala_revisi.sublabel,
    tone: 'danger',
    icon: 'alert_triangle'
  }
];

export const INSTALLER_FIELD_MATRIX_KEYS: WOKpiFilterKey[] = [
  'field_checkin',
  'field_complete',
  'field_requested',
  'field_reschedule',
  'field_pending',
  'field_cancel'
];

export const LEADER_HUB_KPI_KEYS: WOKpiFilterKey[] = [
  'total_today',
  'unassigned',
  'checked_in_progress',
  'butuh_approval',
  'approved_done',
  'kendala_revisi'
];

/**
 * Konfigurasi 6 Kartu KPI pada Leader Progress (Model B: Operational KPI).
 *
 * Seluruh kartu dievaluasi via `matchesKpiFilter(ticket, item.kpiKey)` pada `shared/woKpiEngine.ts`
 * sehingga angka kartu dan hasil drilldown selalu 100% identik:
 * - unassign   (`unassigned`)          : WO belum memiliki penugasan teknisi
 * - untouch    (`field_requested`)     : WO sudah ditugaskan, belum check-in & belum ada laporan
 * - assign     (`checked_in_progress`) : WO sudah check-in & masih terbuka (belum closed / approved)
 * - complete   (`report_complete`)     : Laporan teknisi berstatus COMPLETE
 * - uncomplete (`report_pending`)      : Laporan teknisi berstatus PENDING (kendala teknis; tidak mencampur Reschedule/Revision)
 * - cancel     (`report_cancel`)       : Laporan teknisi berstatus CANCEL
 *
 * Catatan operasional: Sebagai Operational KPI, kartu tidak dipaksa saling eksklusif (mis. WO yang
 * sudah check-in dan mengirim laporan COMPLETE dengan status BUTUH APPROVAL dihitung pada
 * `checked_in_progress` dan `report_complete`). Status khusus seperti Butuh Approval, Reschedule,
 * dan Perlu Revisi tetap tersedia melalui toggle `KPI Lifecycle` dan filter `Semua Status`.
 */
export const LEADER_PROGRESS_KPI_ITEMS = [
  {
    category: 'unassign' as const,
    kpiKey: 'unassigned' as WOKpiFilterKey,
    label: KPI_DEFINITIONS.unassigned.label,
    tone: KPI_DEFINITIONS.unassigned.tone,
    icon: 'inbox' as KpiIconName
  },
  {
    category: 'untouch' as const,
    kpiKey: 'field_requested' as WOKpiFilterKey,
    label: KPI_DEFINITIONS.field_requested.label,
    tone: KPI_DEFINITIONS.field_requested.tone,
    icon: 'clock' as KpiIconName
  },
  {
    category: 'assign' as const,
    kpiKey: 'checked_in_progress' as WOKpiFilterKey,
    label: KPI_DEFINITIONS.checked_in_progress.label,
    tone: KPI_DEFINITIONS.checked_in_progress.tone,
    icon: 'activity' as KpiIconName
  },
  {
    category: 'complete' as const,
    kpiKey: 'report_complete' as WOKpiFilterKey,
    label: KPI_DEFINITIONS.report_complete.shortLabel,
    tone: KPI_DEFINITIONS.report_complete.tone,
    icon: 'check_circle' as KpiIconName
  },
  {
    category: 'uncomplete' as const,
    kpiKey: 'report_pending' as WOKpiFilterKey,
    label: KPI_DEFINITIONS.report_pending.shortLabel,
    tone: KPI_DEFINITIONS.report_pending.tone,
    icon: 'alert_triangle' as KpiIconName
  },
  {
    category: 'cancel' as const,
    kpiKey: 'report_cancel' as WOKpiFilterKey,
    label: KPI_DEFINITIONS.report_cancel.shortLabel,
    tone: KPI_DEFINITIONS.report_cancel.tone,
    icon: 'x_circle' as KpiIconName
  }
];

export type LeaderProgressLifecycleCategoryId =
  | 'belum_assign'
  | 'tugas_baru'
  | 'checkin_progress'
  | 'report_complete'
  | 'wo_selesai'
  | 'pending'
  | 'reschedule'
  | 'cancel'
  | 'perlu_revisi'
  | 'status_tidak_terpetakan';

export interface LeaderProgressLifecycleItemDef {
  order: number;
  category: LeaderProgressLifecycleCategoryId;
  label: string;
  description: string;
  tone: KpiTone;
  family: StatusFamily;
  icon: KpiIconName;
  isException?: boolean;
}

/**
 * 10 Kategori Lifecycle Utama Leader Progress (Exclusive Lifecycle Distribution — 100.0%).
 * Urutan dan definisi mengacu persis pada spesifikasi arsitektur Leader Progress:
 * 1. Belum Assign
 * 2. Tugas Baru
 * 3. Check-in / Progress
 * 4. Report Complete
 * 5. WO Selesai
 * 6. Pending
 * 7. Reschedule
 * 8. Cancel
 * 9. Perlu Revisi
 * 10. Status Tidak Terpetakan (kategori pengecualian kualitas data)
 */
export const LEADER_PROGRESS_LIFECYCLE_ITEMS: readonly LeaderProgressLifecycleItemDef[] = [
  {
    order: 1,
    category: 'belum_assign',
    label: 'Belum Assign',
    description: 'WO belum memiliki assignment installer yang valid',
    tone: 'warning',
    family: 'work',
    icon: 'user_x'
  },
  {
    order: 2,
    category: 'tugas_baru',
    label: 'Tugas Baru',
    description: 'WO sudah di-assign, belum check-in',
    tone: 'neutral',
    family: 'work',
    icon: 'clipboard_list'
  },
  {
    order: 3,
    category: 'checkin_progress',
    label: 'Check-in / Progress',
    description: 'WO sudah check-in dan dalam proses pengerjaan',
    tone: 'info',
    family: 'work',
    icon: 'activity'
  },
  {
    order: 4,
    category: 'report_complete',
    label: 'Report Complete',
    description: 'Laporan COMPLETE dikirim, menunggu persetujuan akhir',
    tone: 'info',
    family: 'report',
    icon: 'clipboard_check'
  },
  {
    order: 5,
    category: 'wo_selesai',
    label: 'WO Selesai',
    description: 'Disetujui Dispatch (Approved - Done)',
    tone: 'success',
    family: 'verification',
    icon: 'check_circle'
  },
  {
    order: 6,
    category: 'pending',
    label: 'Pending',
    description: 'WO berada pada status Pending yang valid',
    tone: 'warning',
    family: 'report',
    icon: 'hourglass'
  },
  {
    order: 7,
    category: 'reschedule',
    label: 'Reschedule',
    description: 'WO berada pada status Reschedule yang valid',
    tone: 'info',
    family: 'report',
    icon: 'calendar_clock'
  },
  {
    order: 8,
    category: 'cancel',
    label: 'Cancel',
    description: 'WO berada pada status Cancel yang valid',
    tone: 'danger',
    family: 'report',
    icon: 'x_circle'
  },
  {
    order: 9,
    category: 'perlu_revisi',
    label: 'Perlu Revisi',
    description: 'Laporan / pekerjaan dikembalikan untuk revisi',
    tone: 'danger',
    family: 'verification',
    icon: 'rotate_ccw'
  },
  {
    order: 10,
    category: 'status_tidak_terpetakan',
    label: 'Status Tidak Terpetakan',
    description: 'Status database belum memiliki pemetaan lifecycle tervalidasi',
    tone: 'danger',
    family: 'work',
    icon: 'alert_triangle',
    isException: true
  }
];

