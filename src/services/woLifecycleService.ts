import type {
  Ticket,
  User,
  DispatchApprovalWoAgentStatus,
  DispatchApprovalOutcome,
  WOKpiFilterKey,
  WOKpiSummary,
  FieldDispatchKpiCounts,
  ProgressReportHistoryItem,
  KpiFreshnessStatus
} from '../types/index.ts';
import { getTicketAppointmentDate, getJakartaDateString } from './appointmentDateParser.ts';
import { KPI_FILTER_LABELS, KPI_DEFINITIONS, LEADER_PROGRESS_KPI_ITEMS } from '../constants/kpiDefinitions.ts';
import {
  type CanonicalReportStatus,
  type CanonicalApprovalStatus,
  type CanonicalWoPrimaryStage,
  type SharedOperationalMetricsCanonical,
  normalizeDispatchWoAgentStatusCanonical,
  getDispatchApprovalOutcomeLabelCanonical,
  isValidGeoCoordPairCanonical,
  isTicketAssignedCanonical,
  isTicketCheckedInCanonical,
  hasValidHousePhotoCheckInCanonical,
  normalizeCanonicalReportStatusCanonical,
  getTicketCanonicalReportStatusCanonical,
  getTicketCanonicalApprovalStatusCanonical,
  getTicketDispatchWoAgentOutcomeCanonical,
  isTicketClosedCanonical,
  isFieldRequestedWoCanonical,
  isTicketUnmappedDistributionCanonical,
  isExcludedTicketCanonical,
  dedupeTicketsByCanonicalIdCanonical,
  computeFieldDispatchCountsCanonical,
  matchesKpiFilterCanonical,
  scopeTicketsCanonical,
  computeKpiCountsFromScopedCanonical,
  computeSharedOperationalMetricsCanonical,
  computeKpiSummaryCanonical,
  isInstallerActiveCheckedInUnfinishedCanonical,
  isTicketVisibleToInstallerTodayCanonical,
  hasValidLeaderScopeCanonical,
  isTicketInLeaderScopeCanonical,
  isTicketInInstallerScopeCanonical,
  getCanonicalWoPrimaryStage,
  getStrictAppointmentDateCanonical,
  normalizeStrictAppointmentDateCanonical,
  resolveKpiFreshnessStatus,
  formatWibTimestampShort,
  formatKpiMetricPct,
  isKpiSummaryMatchedCanonical,
  isScopeTextMatchCanonical,
  doesContractorScopeMatchCanonical,
  doesAreaScopeMatchCanonical,
  matchesContractorAndAreaFilterCanonical,
  filterTicketsForKpiDrilldownCanonical,
  ALL_WO_KPI_FILTER_KEYS,
  VALID_WO_KPI_FILTER_KEYS,
  buildKpiDrilldownPayloadCanonical,
  KPI_FIELD_METRIC_SEMANTICS,
  type LeaderProgressLifecycleCategoryKey,
  type LeaderProgressLifecycleClassification,
  type LeaderProgressIntegrityAnomaly,
  type LeaderProgressDistributionValidation,
  type LeaderProgressDistributionResult,
  LEADER_PROGRESS_LIFECYCLE_ORDER,
  LEADER_PROGRESS_LIFECYCLE_LABELS,
  getWibPeriodBoundsCanonical,
  isAppointmentDateInWibPeriodCanonical,
  classifyLeaderProgressLifecycle,
  computeExclusivePercentagesLargestRemainder,
  computeLeaderProgressDistribution
} from '../../shared/woKpiEngine.ts';

export {
  KPI_FILTER_LABELS,
  KPI_DEFINITIONS,
  KPI_FIELD_METRIC_SEMANTICS,
  getCanonicalWoPrimaryStage,
  resolveKpiFreshnessStatus,
  formatWibTimestampShort,
  formatKpiMetricPct,
  isKpiSummaryMatchedCanonical,
  isScopeTextMatchCanonical,
  doesContractorScopeMatchCanonical,
  doesAreaScopeMatchCanonical,
  matchesContractorAndAreaFilterCanonical,
  filterTicketsForKpiDrilldownCanonical,
  ALL_WO_KPI_FILTER_KEYS,
  VALID_WO_KPI_FILTER_KEYS,
  buildKpiDrilldownPayloadCanonical,
  LEADER_PROGRESS_LIFECYCLE_ORDER,
  LEADER_PROGRESS_LIFECYCLE_LABELS,
  getWibPeriodBoundsCanonical,
  isAppointmentDateInWibPeriodCanonical,
  classifyLeaderProgressLifecycle,
  computeExclusivePercentagesLargestRemainder,
  computeLeaderProgressDistribution
};

export type {
  CanonicalReportStatus,
  CanonicalApprovalStatus,
  CanonicalWoPrimaryStage,
  KpiFreshnessStatus,
  LeaderProgressLifecycleCategoryKey,
  LeaderProgressLifecycleClassification,
  LeaderProgressIntegrityAnomaly,
  LeaderProgressDistributionValidation,
  LeaderProgressDistributionResult
};

export interface DispatchApprovalOption {
  woAgentStatus: DispatchApprovalWoAgentStatus;
  dispatchApprovalLabel: DispatchApprovalOutcome;
  ticketResult: 'Closed';
  shortLabel: string;
  description: string;
}

export const DISPATCH_APPROVAL_OPTIONS: DispatchApprovalOption[] = [
  {
    woAgentStatus: 'Done',
    dispatchApprovalLabel: 'Approved - Done',
    ticketResult: 'Closed',
    shortLabel: 'Done',
    description: 'WO telah selesai dan hasil pekerjaan disetujui Dispatch (Ticket Closed)'
  },
  {
    woAgentStatus: 'Pending',
    dispatchApprovalLabel: 'Approved - Pending',
    ticketResult: 'Closed',
    shortLabel: 'Pending',
    description: 'WO belum dapat diselesaikan dan membutuhkan tindak lanjut (Ticket Closed)'
  },
  {
    woAgentStatus: 'Reschedule',
    dispatchApprovalLabel: 'Approved - Reschedule',
    ticketResult: 'Closed',
    shortLabel: 'Reschedule',
    description: 'WO harus dijadwalkan ulang sesuai hasil verifikasi (Ticket Closed)'
  },
  {
    woAgentStatus: 'Cancel',
    dispatchApprovalLabel: 'Approved - Cancel',
    ticketResult: 'Closed',
    shortLabel: 'Cancel',
    description: 'WO dibatalkan berdasarkan hasil verifikasi Dispatch (Ticket Closed)'
  }
];

export function hasValidLeaderScope(
  user: Pick<User, 'role' | 'contractorId' | 'contractor' | 'area'> | null | undefined
): boolean {
  return hasValidLeaderScopeCanonical(user);
}

export function isTicketInLeaderScopeCanonicalClient(
  ticket: Ticket | null | undefined,
  user: Pick<User, 'role' | 'contractorId' | 'contractor' | 'area'> | null | undefined
): boolean {
  return isTicketInLeaderScopeCanonical(ticket, user);
}

export function isTicketInInstallerScopeCanonicalClient(
  ticket: Ticket | null | undefined,
  user: Pick<User, 'id' | 'firebaseUid' | 'role' | 'contractorId' | 'contractor'> | null | undefined
): boolean {
  return isTicketInInstallerScopeCanonical(ticket, user);
}

export function normalizeDispatchWoAgentStatus(rawValue: unknown): DispatchApprovalWoAgentStatus | null {
  return normalizeDispatchWoAgentStatusCanonical(rawValue);
}

export function getDispatchApprovalOutcomeLabel(status: DispatchApprovalWoAgentStatus): DispatchApprovalOutcome {
  return getDispatchApprovalOutcomeLabelCanonical(status);
}

export function isValidGeoCoordPair(lat: unknown, lng: unknown): boolean {
  return isValidGeoCoordPairCanonical(lat, lng);
}

export function isTicketAssigned(ticket: Ticket): boolean {
  return isTicketAssignedCanonical(ticket);
}

export function isTicketCheckedIn(ticket: Ticket): boolean {
  return isTicketCheckedInCanonical(ticket);
}

/**
 * Validasi Check-In Field Dispatch KPI:
 * Wajib memiliki:
 * 1. Transaksi Check-In tersimpan (checkInAt)
 * 2. Foto Rumah ('customer_house') tersimpan dengan URL valid
 * 3. Koordinat GPS/Geotag valid (non-null, non-0,0) sesuai SOP
 */
export function hasValidHousePhotoCheckIn(ticket: Ticket): boolean {
  return hasValidHousePhotoCheckInCanonical(ticket);
}

export function normalizeCanonicalReportStatus(rawValue: unknown): CanonicalReportStatus {
  return normalizeCanonicalReportStatusCanonical(rawValue);
}

export function getTicketCanonicalReportStatus(ticket: Ticket): CanonicalReportStatus {
  return getTicketCanonicalReportStatusCanonical(ticket);
}

export function getTicketCanonicalApprovalStatus(ticket: Ticket): CanonicalApprovalStatus {
  return getTicketCanonicalApprovalStatusCanonical(ticket);
}

export type TechnicianReportStatusKey =
  | 'REPORT_SUBMITTED'
  | 'REPORT_PENDING'
  | 'REPORT_RESCHEDULE'
  | 'REPORT_UNSUCCESS'
  | 'REPORT_REVISION'
  | 'NOT_SUBMITTED';

export interface TechnicianReportStatusResolution {
  key: TechnicianReportStatusKey;
  label: string;
  tone:
    | 'emerald_neon'
    | 'amber_neon'
    | 'blue_neon'
    | 'crimson_neon'
    | 'orange_neon'
    | 'pink_neon'
    | 'violet_glass'
    | 'slate_neutral';
  hasReport: boolean;
  rawStatus?: string;
  submittedAt?: string;
  detail: string;
}

/**
 * Resolves the Technician Report Status badge strictly from authoritative technician
 * report fields persisted in Supabase (progressReports, technicalReport,
 * reportStatusLabel, kendalaReports, and technician statusWOInstaller fallback
 * when a report exists). Never reads or overrides with Dispatch approvalStatus,
 * dispatchApprovalStatus, or statusWOAgent.
 */
export function resolveTechnicianReportStatus(
  ticket: Ticket | null | undefined
): TechnicianReportStatusResolution {
  if (!ticket) {
    return {
      key: 'NOT_SUBMITTED',
      label: 'Belum Ada Report',
      tone: 'slate_neutral',
      hasReport: false,
      detail: 'Data Work Order belum tersedia.'
    };
  }

  const latestReport =
    Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0
      ? ticket.progressReports[0]
      : null;
  const tr = ticket.technicalReport;
  const hasActualTechReport = Boolean(
    tr &&
      (String(tr.submittedAt || '').trim() ||
        String(tr.mainCategory || '').trim() ||
        String(tr.workResult || '').trim())
  );
  const rawReportLabel = String(
    latestReport?.reportStatusLabel ||
      latestReport?.reportStatus ||
      ticket.reportStatusLabel ||
      tr?.mainCategory ||
      tr?.workResult ||
      ''
  ).trim();
  const hasSubmittedReport = Boolean(
    latestReport ||
      hasActualTechReport ||
      rawReportLabel
  );
  const submittedAt = latestReport?.timestamp || tr?.submittedAt || undefined;
  const kendalaCount = Array.isArray(ticket.kendalaReports) ? ticket.kendalaReports.length : 0;

  if (!hasSubmittedReport) {
    if (kendalaCount > 0) {
      return {
        key: 'REPORT_PENDING',
        label: 'PENDING',
        tone: 'amber_neon',
        hasReport: true,
        rawStatus: 'KENDALA',
        detail: `Terdapat ${kendalaCount} laporan kendala lapangan dari teknisi.`
      };
    }
    return {
      key: 'NOT_SUBMITTED',
      label: 'Belum Ada Report',
      tone: 'slate_neutral',
      hasReport: false,
      detail: 'Teknisi belum mengirim laporan pekerjaan ke database.'
    };
  }

  const technicianCandidates = [
    latestReport?.reportStatusLabel,
    latestReport?.reportStatus,
    ticket.reportStatusLabel,
    tr?.mainCategory,
    tr?.workResult,
    ticket.statusWOInstaller
  ];

  let canonicalTechnicianStatus: CanonicalReportStatus = 'NONE';
  let matchedRaw = rawReportLabel;
  for (const candidate of technicianCandidates) {
    const trimmed = String(candidate || '').trim();
    if (!trimmed) continue;
    const upperCandidate = trimmed.toUpperCase();
    if (upperCandidate.includes('UNSUCCESS')) {
      canonicalTechnicianStatus = 'CANCEL';
      matchedRaw = trimmed;
      break;
    }
    const normalized = normalizeCanonicalReportStatus(trimmed);
    if (normalized !== 'NONE') {
      canonicalTechnicianStatus = normalized;
      if (!matchedRaw) matchedRaw = trimmed;
      break;
    }
  }

  if (canonicalTechnicianStatus === 'CANCEL') {
    return {
      key: 'REPORT_UNSUCCESS',
      label: 'CANCEL',
      tone: 'crimson_neon',
      hasReport: true,
      rawStatus: matchedRaw || 'CANCEL',
      submittedAt,
      detail: `Laporan teknisi berstatus ${matchedRaw || 'CANCEL'}.`
    };
  }

  if (canonicalTechnicianStatus === 'PENDING') {
    return {
      key: 'REPORT_PENDING',
      label: 'PENDING',
      tone: 'amber_neon',
      hasReport: true,
      rawStatus: matchedRaw || 'PENDING',
      submittedAt,
      detail: `Laporan teknisi berstatus ${matchedRaw || 'PENDING'}.`
    };
  }

  if (canonicalTechnicianStatus === 'RESCHEDULE') {
    return {
      key: 'REPORT_RESCHEDULE',
      label: 'RESCHEDULE',
      tone: 'blue_neon',
      hasReport: true,
      rawStatus: matchedRaw || 'RESCHEDULE',
      submittedAt,
      detail: `Laporan teknisi berstatus ${matchedRaw || 'RESCHEDULE'}.`
    };
  }

  if (canonicalTechnicianStatus === 'COMPLETE') {
    return {
      key: 'REPORT_SUBMITTED',
      label: 'DONE',
      tone: 'emerald_neon',
      hasReport: true,
      rawStatus: matchedRaw || 'COMPLETE',
      submittedAt,
      detail: `Laporan teknisi berstatus ${matchedRaw || 'DONE'}.`
    };
  }

  if (kendalaCount > 0) {
    return {
      key: 'REPORT_PENDING',
      label: 'PENDING',
      tone: 'amber_neon',
      hasReport: true,
      rawStatus: matchedRaw || 'KENDALA',
      submittedAt,
      detail: `Terdapat ${kendalaCount} laporan kendala lapangan dari teknisi.`
    };
  }

  return {
    key: 'NOT_SUBMITTED',
    label: 'Belum Ada Report',
    tone: 'slate_neutral',
    hasReport: false,
    detail: 'Status laporan teknisi belum tersedia.'
  };
}

export function getTicketDispatchWoAgentOutcome(ticket: Ticket): DispatchApprovalWoAgentStatus | null {
  return getTicketDispatchWoAgentOutcomeCanonical(ticket);
}

export function getRecommendedDispatchWoAgentStatus(ticket: Ticket): DispatchApprovalWoAgentStatus {
  if (!ticket) return 'Done';
  const existingApproved = getTicketDispatchWoAgentOutcome(ticket);
  if (existingApproved) return existingApproved;

  const repStatus = getTicketCanonicalReportStatus(ticket);
  if (repStatus === 'PENDING') return 'Pending';
  if (repStatus === 'RESCHEDULE') return 'Reschedule';
  if (repStatus === 'CANCEL') return 'Cancel';
  if (repStatus === 'COMPLETE') return 'Done';

  return normalizeDispatchWoAgentStatus(ticket.dispatchApprovalStatus) || 'Done';
}

export function isTicketClosed(ticket: Ticket): boolean {
  return isTicketClosedCanonical(ticket);
}

export function isFieldRequestedWo(ticket: Ticket): boolean {
  return isFieldRequestedWoCanonical(ticket);
}

export function isTicketUnmappedDistribution(ticket: Ticket): boolean {
  return isTicketUnmappedDistributionCanonical(ticket);
}

export function dedupeTicketsByCanonicalId<T extends { id?: string; woNumber?: string; isDeleted?: boolean; isArchived?: boolean }>(
  tickets: T[]
): T[] {
  return dedupeTicketsByCanonicalIdCanonical(tickets as any[]) as T[];
}

export function computeFieldDispatchCounts(tickets: Ticket[]): FieldDispatchKpiCounts {
  return computeFieldDispatchCountsCanonical(tickets);
}

export interface HotDeskReportStatusCounts {
  done: number;
  pending: number;
  reschedule: number;
  cancel: number;
  total: number;
}

/**
 * Classifies a single Work Order into at most one canonical report/outcome bucket
 * (Done | Pending | Reschedule | Cancel | null) so there is never double counting:
 * 1. Authoritative Dispatch-approved WO Agent outcome (`APPROVED`) or explicit final
 *    `statusWOAgent` (`Done`, `Pending`, `Reschedule`, `Cancel`) takes precedence.
 * 2. Otherwise falls back to the technician's submitted report status (`COMPLETE` -> `Done`,
 *    `PENDING` -> `Pending`, `RESCHEDULE` -> `Reschedule`, `CANCEL` -> `Cancel`).
 */
export function resolveHotDeskWoReportCategory(
  ticket: Ticket | null | undefined
): DispatchApprovalWoAgentStatus | null {
  if (!ticket || ticket.isDeleted || ticket.isArchived) return null;

  const approvedOutcome = getTicketDispatchWoAgentOutcome(ticket);
  if (approvedOutcome) return approvedOutcome;

  const canonicalReport = getTicketCanonicalReportStatus(ticket);
  switch (canonicalReport) {
    case 'COMPLETE':
      return 'Done';
    case 'PENDING':
      return 'Pending';
    case 'RESCHEDULE':
      return 'Reschedule';
    case 'CANCEL':
      return 'Cancel';
    default:
      break;
  }

  if (
    ticket.statusWhatsApp === 'reschedule_requested' ||
    String(ticket.approvalStatus || '').trim().toUpperCase() === 'APPROVED'
  ) {
    return normalizeDispatchWoAgentStatus(ticket.statusWOAgent);
  }

  return null;
}

export function computeHotDeskReportStatusCounts(
  tickets: Ticket[]
): HotDeskReportStatusCounts {
  const deduped = dedupeTicketsByCanonicalId(tickets || []);
  const counts: HotDeskReportStatusCounts = {
    done: 0,
    pending: 0,
    reschedule: 0,
    cancel: 0,
    total: 0
  };

  for (const t of deduped) {
    const category = resolveHotDeskWoReportCategory(t);
    if (!category) continue;
    counts.total++;
    if (category === 'Done') counts.done++;
    else if (category === 'Pending') counts.pending++;
    else if (category === 'Reschedule') counts.reschedule++;
    else if (category === 'Cancel') counts.cancel++;
  }

  return counts;
}

export function matchesKpiFilter(ticket: Ticket, filterKey: WOKpiFilterKey): boolean {
  return matchesKpiFilterCanonical(ticket, filterKey);
}

export function filterTicketsForKpiDrilldown(
  scopedTickets: Ticket[],
  options: {
    dateWIB?: string;
    scopeRole?: string;
    contractorFilter?: string;
    areaFilter?: string;
    installerName?: string;
    filterKey?: WOKpiFilterKey;
  } = {}
): Ticket[] {
  return filterTicketsForKpiDrilldownCanonical(scopedTickets as any[], options) as Ticket[];
}

export function scopeTicketsForRoleClient(tickets: Ticket[], user: User | null | undefined): Ticket[] {
  return scopeTicketsCanonical(tickets as any[], user) as Ticket[];
}

export function computeKpiCountsFromScopedTickets(scoped: Ticket[]): WOKpiSummary['counts'] {
  return computeKpiCountsFromScopedCanonical(scoped);
}

export type WoMapStatusBucket =
  | 'unassigned'
  | 'assigned'
  | 'checkin'
  | 'in_progress'
  | 'qc_pending'
  | 'completed'
  | 'problem';

/**
 * Classifies a ticket into a Monitoring Maps bucket strictly using canonical
 * lifecycle rules so Maps KPI counts match `computeClientKpiSummary`.
 */
export function classifyWoMapStatus(ticket: Ticket): WoMapStatusBucket {
  const approval = getTicketCanonicalApprovalStatus(ticket);
  if (isTicketClosed(ticket) || approval === 'APPROVED') {
    return 'completed';
  }
  if (matchesKpiFilter(ticket, 'kendala_revisi')) {
    return 'problem';
  }
  if (approval === 'BUTUH APPROVAL') {
    return 'qc_pending';
  }
  if (!isTicketAssigned(ticket)) {
    return 'unassigned';
  }
  if (isTicketCheckedIn(ticket)) {
    const inst = String(ticket.statusWOInstaller || '').trim();
    const ws = String(ticket.workSessionStatus || '').trim();
    if (
      inst === 'On Site' ||
      inst === 'In Progress' ||
      inst === 'PROGRESS' ||
      ws === 'Sedang Dikerjakan' ||
      !hasValidHousePhotoCheckIn(ticket)
    ) {
      return 'in_progress';
    }
    return 'checkin';
  }
  return 'assigned';
}

export interface SharedMapKpiStats {
  total: number;
  assigned: number;
  unassigned: number;
  checkin: number;
  inProgress: number;
  qcPending: number;
  completed: number;
  problem: number;
  withHouseCheckIn: number;
  withoutHouseCheckIn: number;
  activeTechCount: number;
  totalTechCount: number;
}

export function computeMapKpiStats(
  tickets: Ticket[],
  options: { totalTechCount?: number } = {}
): SharedMapKpiStats {
  const deduped = dedupeTicketsByCanonicalId(tickets || []);
  const canonicalCounts = computeKpiCountsFromScopedTickets(deduped);

  let checkin = 0;
  let inProgress = 0;
  let problem = 0;
  let withHouseCheckIn = 0;
  const activeTechNames = new Set<string>();

  deduped.forEach(t => {
    const bucket = classifyWoMapStatus(t);
    if (bucket === 'checkin') checkin++;
    if (bucket === 'in_progress') inProgress++;
    if (bucket === 'problem') problem++;
    if (hasValidHousePhotoCheckIn(t)) withHouseCheckIn++;

    if (t.installerName && ['checkin', 'in_progress', 'qc_pending', 'completed'].includes(bucket)) {
      activeTechNames.add(t.installerName.toLowerCase().trim());
    }
  });

  return {
    total: canonicalCounts.totalToday,
    assigned: canonicalCounts.assigned,
    unassigned: canonicalCounts.unassigned,
    checkin,
    inProgress,
    qcPending: canonicalCounts.butuhApproval,
    completed: canonicalCounts.closed,
    problem,
    withHouseCheckIn,
    withoutHouseCheckIn: Math.max(0, canonicalCounts.totalToday - withHouseCheckIn),
    activeTechCount: activeTechNames.size,
    totalTechCount: options.totalTechCount ?? 0
  };
}

export type SharedOperationalMetrics = SharedOperationalMetricsCanonical<Ticket>;

/**
 * Shared operational KPI aggregator for Command Hub & Role Portals.
 * Ensures Total, Unassigned, Assigned, Check-in/Progress, Butuh Approval,
 * Approved/Complete, and Kendala/Revisi match `computeClientKpiSummary` 1:1.
 */
export function computeSharedOperationalMetrics(tickets: Ticket[]): SharedOperationalMetrics {
  return computeSharedOperationalMetricsCanonical(tickets);
}

export interface InstallerPrimaryKpiCounts {
  tugasBaru: number;
  checkIn: number;
  selesai: number;
  kendala: number;
}

export function computeInstallerPrimaryKpiCounts(
  tickets: Ticket[],
  fieldCountsOverride?: FieldDispatchKpiCounts,
  kpiCountsOverride?: Partial<Pick<WOKpiSummary['counts'], 'kendalaRevisi'>>
): InstallerPrimaryKpiCounts {
  const deduped = dedupeTicketsByCanonicalId(tickets || []);
  const fieldCounts = fieldCountsOverride || computeFieldDispatchCounts(deduped);
  let kendala = 0;
  if (typeof kpiCountsOverride?.kendalaRevisi === 'number') {
    kendala = kpiCountsOverride.kendalaRevisi;
  } else {
    deduped.forEach(t => {
      if (matchesKpiFilter(t, 'kendala_revisi')) kendala++;
    });
  }
  return {
    tugasBaru: fieldCounts.requested,
    checkIn: fieldCounts.checkIn,
    selesai: fieldCounts.complete,
    kendala
  };
}

export type LeaderProgressCategoryKey = (typeof LEADER_PROGRESS_KPI_ITEMS)[number]['category'];
export type LeaderProgressStatFilterKey = 'all' | LeaderProgressCategoryKey;

export interface LeaderProgressStatCounts {
  unassign: number;
  untouch: number;
  assign: number;
  complete: number;
  uncomplete: number;
  cancel: number;
  total: number;
}

export function getLeaderProgressKpiKeyForCategory(category: LeaderProgressCategoryKey): WOKpiFilterKey {
  const matched = LEADER_PROGRESS_KPI_ITEMS.find(item => item.category === category);
  return matched ? matched.kpiKey : 'total_today';
}

export function computeLeaderProgressBaseTickets(params: {
  tickets: Ticket[];
  scopedTickets?: Ticket[];
  currentUser: Pick<User, 'id' | 'firebaseUid' | 'role' | 'contractorId' | 'contractor' | 'area'> | null | undefined;
  todayJakarta: string;
}): Ticket[] {
  const { tickets, scopedTickets, currentUser, todayJakarta } = params;
  if (!currentUser) return [];
  const role = String(currentUser.role || '').trim().toLowerCase();
  if (role === 'leader' && !hasValidLeaderScope(currentUser)) return [];

  const targetDate = normalizeStrictAppointmentDateCanonical(todayJakarta) || getJakartaDateString(0);
  const rawPool = role === 'leader' ? (scopedTickets ?? tickets ?? []) : (tickets ?? []);
  const scoped = scopeTicketsCanonical(rawPool, currentUser);
  const deduped = dedupeTicketsByCanonicalId(scoped);

  return deduped.filter(t => {
    if (isExcludedTicketCanonical(t)) return false;
    const appDate = getStrictAppointmentDateCanonical(t);
    return Boolean(appDate && appDate === targetDate);
  });
}

export function computeLeaderProgressStatCounts(baseLeaderTickets: Ticket[]): LeaderProgressStatCounts {
  const deduped = dedupeTicketsByCanonicalId(baseLeaderTickets || []);
  const counts: LeaderProgressStatCounts = {
    unassign: 0,
    untouch: 0,
    assign: 0,
    complete: 0,
    uncomplete: 0,
    cancel: 0,
    total: deduped.length
  };

  for (const t of deduped) {
    for (const item of LEADER_PROGRESS_KPI_ITEMS) {
      if (matchesKpiFilter(t, item.kpiKey)) {
        counts[item.category]++;
      }
    }
  }

  return counts;
}

export function filterLeaderProgressTickets(
  baseLeaderTickets: Ticket[],
  options: {
    selectedCategory?: LeaderProgressStatFilterKey;
    activeKpiDrilldown?: {
      filterKey: WOKpiFilterKey;
      contractor?: string;
      area?: string;
      installerName?: string;
    } | null;
    installerFilter?: string;
    areaFilter?: string;
    workStatusFilter?: string;
    woSearch?: string;
    searchQuery?: string;
    getWorkStatus?: (t: Ticket) => string;
  } = {}
): Ticket[] {
  const {
    selectedCategory = 'all',
    activeKpiDrilldown = null,
    installerFilter = 'ALL',
    areaFilter = 'ALL',
    workStatusFilter = 'ALL',
    woSearch = '',
    searchQuery = '',
    getWorkStatus
  } = options;

  const selectedKpiKey =
    selectedCategory !== 'all' ? getLeaderProgressKpiKeyForCategory(selectedCategory) : null;

  return dedupeTicketsByCanonicalId(baseLeaderTickets || []).filter(t => {
    if (activeKpiDrilldown) {
      if (
        !matchesContractorAndAreaFilterCanonical(
          t,
          activeKpiDrilldown.contractor || 'ALL',
          activeKpiDrilldown.area || 'ALL'
        )
      ) {
        return false;
      }
      if (
        activeKpiDrilldown.installerName &&
        String(t.installerName || '').trim().toLowerCase() !==
          activeKpiDrilldown.installerName.trim().toLowerCase()
      ) {
        return false;
      }
      if (!matchesKpiFilter(t, activeKpiDrilldown.filterKey)) return false;
    }

    if (selectedKpiKey && !matchesKpiFilter(t, selectedKpiKey)) {
      return false;
    }

    if (installerFilter !== 'ALL') {
      if (String(t.installerName || '').trim().toLowerCase() !== installerFilter.trim().toLowerCase()) {
        return false;
      }
    }

    if (areaFilter !== 'ALL') {
      if (String(t.area || '').trim().toLowerCase() !== areaFilter.trim().toLowerCase()) {
        return false;
      }
    }

    if (workStatusFilter !== 'ALL' && getWorkStatus) {
      if (getWorkStatus(t) !== workStatusFilter) return false;
    }

    if (woSearch.trim()) {
      const q = woSearch.trim().toLowerCase();
      const hay = `${t.woNumber || ''} ${t.idCustomer || ''} ${t.customerName || ''} ${t.clusterName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const wo = (t.woNumber || '').toLowerCase();
      const cid = (t.idCustomer || '').toLowerCase();
      const cname = (t.customerName || '').toLowerCase();
      const inst = (t.installerName || '').toLowerCase();
      const addr = (t.address || t.streetName || '').toLowerCase();
      const cluster = (t.clusterName || (t as any).cluster || '').toLowerCase();
      const fdt = `${t.fdtCode || ''} ${t.fatCode || ''}`.toLowerCase();
      return (
        wo.includes(q) ||
        cid.includes(q) ||
        cname.includes(q) ||
        inst.includes(q) ||
        addr.includes(q) ||
        cluster.includes(q) ||
        fdt.includes(q)
      );
    }

    return true;
  });
}

export type LeaderProgressDistributionFilterKey =
  | 'all'
  | 'butuh_approval'
  | LeaderProgressLifecycleCategoryKey;

/**
 * Maps Dashboard KPI drilldown keys (`WOKpiFilterKey`) to the exact 10 exclusive
 * Leader Progress lifecycle categories (plus secondary `butuh_approval`).
 * Returns `null` for non-exclusive aggregate keys (e.g. `total_today`, `kendala_revisi`, `assigned`).
 */
export function mapKpiDrilldownToLifecycleCategory(
  filterKey?: WOKpiFilterKey | null
): LeaderProgressDistributionFilterKey | null {
  switch (filterKey) {
    case 'unassigned':
      return 'belum_assign';
    case 'field_requested':
      return 'tugas_baru';
    case 'checked_in_progress':
      return 'checkin_progress';
    case 'report_complete':
    case 'field_complete':
      return 'report_complete';
    case 'approved_done':
      return 'wo_selesai';
    case 'report_pending':
    case 'field_pending':
      return 'pending';
    case 'report_reschedule':
    case 'field_reschedule':
      return 'reschedule';
    case 'report_cancel':
    case 'field_cancel':
      return 'cancel';
    case 'revision_rejected':
      return 'perlu_revisi';
    case 'unmapped_distribution':
      return 'status_tidak_terpetakan';
    case 'butuh_approval':
      return 'butuh_approval';
    default:
      return null;
  }
}

function matchesDistributionCategory(
  ticket: Ticket,
  category: LeaderProgressDistributionFilterKey
): boolean {
  if (category === 'all') return true;
  const classification = classifyLeaderProgressLifecycle(ticket);
  if (category === 'butuh_approval') {
    return classification.isButuhApproval;
  }
  return classification.category === category;
}

/**
 * Single-source-of-truth drilldown filter for Leader Progress Exclusive Lifecycle Distribution.
 * Uses the exact same `classifyLeaderProgressLifecycle(t)` predicate used to compute category counts,
 * guaranteeing 1:1 count parity between KPI cards and drilldown results before search/sort/pagination.
 */
export function filterLeaderProgressDistributionTickets(
  baseLeaderTickets: Ticket[],
  options: {
    selectedCategory?: LeaderProgressDistributionFilterKey;
    activeKpiDrilldown?: {
      filterKey: WOKpiFilterKey;
      contractor?: string;
      area?: string;
      installerName?: string;
    } | null;
    installerFilter?: string;
    areaFilter?: string;
    workStatusFilter?: string;
    woSearch?: string;
    searchQuery?: string;
    getWorkStatus?: (t: Ticket) => string;
  } = {}
): Ticket[] {
  const {
    selectedCategory = 'all',
    activeKpiDrilldown = null,
    installerFilter = 'ALL',
    areaFilter = 'ALL',
    workStatusFilter = 'ALL',
    woSearch = '',
    searchQuery = '',
    getWorkStatus
  } = options;

  const mappedDrilldownCategory = activeKpiDrilldown
    ? mapKpiDrilldownToLifecycleCategory(activeKpiDrilldown.filterKey)
    : null;

  return dedupeTicketsByCanonicalId(baseLeaderTickets || []).filter(t => {
    if (activeKpiDrilldown) {
      if (
        !matchesContractorAndAreaFilterCanonical(
          t,
          activeKpiDrilldown.contractor || 'ALL',
          activeKpiDrilldown.area || 'ALL'
        )
      ) {
        return false;
      }
      if (
        activeKpiDrilldown.installerName &&
        String(t.installerName || '').trim().toLowerCase() !==
          activeKpiDrilldown.installerName.trim().toLowerCase()
      ) {
        return false;
      }
      if (mappedDrilldownCategory) {
        if (!matchesDistributionCategory(t, mappedDrilldownCategory)) return false;
      } else if (!matchesKpiFilter(t, activeKpiDrilldown.filterKey)) {
        return false;
      }
    }

    if (selectedCategory !== 'all' && !matchesDistributionCategory(t, selectedCategory)) {
      return false;
    }

    if (installerFilter !== 'ALL') {
      if (String(t.installerName || '').trim().toLowerCase() !== installerFilter.trim().toLowerCase()) {
        return false;
      }
    }

    if (areaFilter !== 'ALL') {
      if (String(t.area || '').trim().toLowerCase() !== areaFilter.trim().toLowerCase()) {
        return false;
      }
    }

    if (workStatusFilter !== 'ALL' && getWorkStatus) {
      if (getWorkStatus(t) !== workStatusFilter) return false;
    }

    if (woSearch.trim()) {
      const q = woSearch.trim().toLowerCase();
      const hay = `${t.woNumber || ''} ${t.idCustomer || ''} ${t.customerName || ''} ${t.clusterName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const wo = (t.woNumber || '').toLowerCase();
      const cid = (t.idCustomer || '').toLowerCase();
      const cname = (t.customerName || '').toLowerCase();
      const inst = (t.installerName || '').toLowerCase();
      const addr = (t.address || t.streetName || '').toLowerCase();
      const cluster = (t.clusterName || (t as any).cluster || '').toLowerCase();
      const fdt = `${t.fdtCode || ''} ${t.fatCode || ''}`.toLowerCase();
      return (
        wo.includes(q) ||
        cid.includes(q) ||
        cname.includes(q) ||
        inst.includes(q) ||
        addr.includes(q) ||
        cluster.includes(q) ||
        fdt.includes(q)
      );
    }

    return true;
  });
}

export function resolveLeaderProgressDisplayState(params: {
  isDataLoading: boolean;
  isKpiLoading: boolean;
  hasKpiSummary: boolean;
  kpiError: string | null | undefined;
  activePoolLength: number;
  baseLeaderTicketCount: number;
  freshnessStatus: KpiFreshnessStatus;
}): {
  showLoadingPlaceholder: boolean;
  isHardErrorNoData: boolean;
} {
  const {
    isDataLoading,
    isKpiLoading,
    hasKpiSummary,
    kpiError,
    activePoolLength,
    baseLeaderTicketCount,
    freshnessStatus
  } = params;
  const hasError = Boolean(kpiError && String(kpiError).trim());
  const showLoadingPlaceholder =
    activePoolLength === 0 && !hasError && (isDataLoading || (isKpiLoading && !hasKpiSummary));
  const isHardErrorNoData =
    !showLoadingPlaceholder &&
    baseLeaderTicketCount === 0 &&
    (freshnessStatus === 'ERROR' || (hasError && activePoolLength === 0));
  return {
    showLoadingPlaceholder,
    isHardErrorNoData
  };
}

export function computeClientKpiSummary(
  tickets: Ticket[],
  user: User,
  options: { dateWIB?: string; contractorFilter?: string; areaFilter?: string } = {}
): WOKpiSummary {
  const dateWIB = options.dateWIB || getJakartaDateString(0);
  const contractorFilter = options.contractorFilter || 'ALL';
  const areaFilter = options.areaFilter || 'ALL';
  const scoped = scopeTicketsForRoleClient(tickets, user);
  const res = computeKpiSummaryCanonical(scoped, {
    dateWIB,
    scopeRole: user.role,
    contractorFilter,
    areaFilter
  });
  return {
    ...res,
    scopeRole: user.role
  } as WOKpiSummary;
}

export function extractProgressReportHistoryClient(tickets: Ticket[]): ProgressReportHistoryItem[] {
  const items: ProgressReportHistoryItem[] = [];
  (tickets || []).forEach(t => {
    if (!t || t.isDeleted) return;
    const reports = Array.isArray(t.progressReports) ? t.progressReports : [];
    const totalVersions = reports.length;
    const approvalHistList = Array.isArray(t.approvalHistory) ? t.approvalHistory : [];
    const verificationHistList = Array.isArray(t.verificationHistory) ? t.verificationHistory : [];

    reports.forEach((rep: any, idx: number) => {
      if (!rep) return;
      const versionNumber =
        typeof rep.versionNumber === 'number' && Number.isFinite(rep.versionNumber) && rep.versionNumber > 0
          ? rep.versionNumber
          : totalVersions - idx;
      const isLatest = idx === 0;
      const repApproval =
        isLatest && t.approvalStatus === 'APPROVED'
          ? 'APPROVED'
          : rep.approvalStatus || (isLatest ? t.approvalStatus : undefined) || 'BUTUH APPROVAL';
      const canonicalReport = normalizeCanonicalReportStatus(
        rep.reportStatusLabel || rep.reportStatus || t.reportStatusLabel
      );

      const approvedOutcome = getTicketDispatchWoAgentOutcome(t);
      const repOutcome =
        normalizeDispatchWoAgentStatus(rep.finalWoStatus) ||
        normalizeDispatchWoAgentStatus(rep.dispatchApprovalStatus) ||
        (repApproval === 'APPROVED' ? approvedOutcome || 'Done' : null);

      const matchingApprovalHist =
        repApproval === 'APPROVED'
          ? approvalHistList.find(
              (ah: any) =>
                ah &&
                (ah.timestamp === rep.approvedAt ||
                  (isLatest && ah.timestamp === t.approvedAt) ||
                  ah.reportVersionNumber === versionNumber)
            ) || (isLatest ? approvalHistList[0] : undefined)
          : undefined;

      const actionType =
        repApproval === 'APPROVED'
          ? 'APPROVED'
          : repApproval === 'REJECTED' || repApproval === 'REVISI'
          ? 'REVISION_REQUESTED'
          : 'REPORT_SUBMITTED';

      items.push({
        id: rep.id || `${t.id}_v${versionNumber}`,
        ticketId: t.id,
        woNumber: t.woNumber || t.workOrderNumber || '',
        appointmentDate: rep.appointmentDate || getTicketAppointmentDate(t),
        slotTime: rep.slotTime || t.slotTime || '',
        customerName: t.customerName || '',
        installerName: rep.installerName || rep.submittedBy || t.installerName || '-',
        vendorName: t.contactorName || t.contractorName || '-',
        area: t.area || '-',
        leaderName: t.leaderName || '-',
        versionNumber,
        reportStatus: canonicalReport !== 'NONE' ? canonicalReport : (rep.reportStatusLabel || rep.reportStatus || '-'),
        reasonReport: rep.reasonReportLabel || rep.reasonReport || '',
        rootCause: rep.rootcauseLabel || rep.rootCause || '',
        remarks: rep.remarksReport || rep.remarks || t.remarksWOInstaller || '-',
        submittedAt: rep.timestamp || t.updatedAt || t.createdAt,
        submittedBy: rep.submittedBy || t.installerName || '-',
        approvalStatus:
          repApproval === 'APPROVED'
            ? 'APPROVED'
            : repApproval === 'REJECTED' || repApproval === 'REVISI'
            ? 'REVISION / REJECTED'
            : 'WAITING APPROVAL',
        dispatchApprovalStatus:
          rep.dispatchApprovalStatus ||
          (repApproval === 'APPROVED' && repOutcome ? getDispatchApprovalOutcomeLabel(repOutcome) : undefined),
        ticketResult:
          rep.ticketResult || (repApproval === 'APPROVED' ? 'Closed' : undefined),
        dispatchApprover:
          rep.approvedBy ||
          rep.rejectedBy ||
          (isLatest
            ? repApproval === 'APPROVED'
              ? t.approvedBy
              : repApproval === 'REJECTED' || repApproval === 'REVISI'
              ? t.rejectedBy
              : undefined
            : undefined),
        dispatchApproverId:
          rep.approvedById ||
          rep.rejectedById ||
          (isLatest ? (repApproval === 'APPROVED' ? t.approvedById : t.rejectedById) : undefined),
        approvalTimestamp:
          rep.approvedAt ||
          rep.rejectedAt ||
          (isLatest
            ? repApproval === 'APPROVED'
              ? t.approvedAt
              : repApproval === 'REJECTED' || repApproval === 'REVISI'
              ? t.rejectedAt
              : undefined
            : undefined),
        approvalNotes:
          rep.approvalNotes ||
          (isLatest && repApproval === 'APPROVED' ? t.approvalNotes : undefined),
        revisionReason:
          rep.revisionReason ||
          rep.rejectionReason ||
          (isLatest && (repApproval === 'REJECTED' || repApproval === 'REVISI')
            ? t.rejectionReason
            : undefined),
        finalWoStatus:
          repApproval === 'APPROVED'
            ? repOutcome || 'Done'
            : normalizeDispatchWoAgentStatus(rep.finalWoStatus) || t.statusWOAgent || 'In Progress',
        actionType,
        previousStatus:
          rep.previousStatus ||
          matchingApprovalHist?.previousStatus ||
          (actionType === 'APPROVED' || actionType === 'REVISION_REQUESTED' ? 'BUTUH APPROVAL' : undefined),
        newStatus:
          rep.newStatus ||
          matchingApprovalHist?.newStatus ||
          (actionType === 'APPROVED' ? 'APPROVED' : actionType === 'REVISION_REQUESTED' ? 'REJECTED' : undefined),
        actorUserId:
          rep.actorUserId ||
          matchingApprovalHist?.actorUserId ||
          rep.approvedById ||
          rep.rejectedById ||
          undefined,
        actorUsername: rep.actorUsername || matchingApprovalHist?.actorUsername || undefined,
        actorRole:
          rep.actorRole ||
          matchingApprovalHist?.actorRole ||
          (actionType !== 'REPORT_SUBMITTED' ? 'dispatch' : rep.userRole || 'installer')
      });
    });

    verificationHistList.forEach((vh: any, idx: number) => {
      if (!vh || vh.actionType !== 'VERIFIED') return;
      const verTimestamp = vh.timestamp || t.technicalReport?.verifiedAt || t.updatedAt || t.createdAt;
      const canonicalReport = normalizeCanonicalReportStatus(t.reportStatusLabel || t.statusWOInstaller);
      items.push({
        id: vh.id || `ver_${t.id}_${idx}`,
        ticketId: t.id,
        woNumber: vh.woNumber || t.woNumber || t.workOrderNumber || '',
        appointmentDate: getTicketAppointmentDate(t),
        slotTime: t.slotTime || '',
        customerName: t.customerName || '',
        installerName: t.technicalReport?.submittedBy || t.installerName || '-',
        installerId: t.installerId || undefined,
        vendorName: t.contactorName || t.contractorName || '-',
        area: t.area || '-',
        leaderName: t.leaderName || '-',
        versionNumber: totalVersions > 0 ? totalVersions : 1,
        reportStatus: canonicalReport !== 'NONE' ? canonicalReport : 'COMPLETE',
        reasonReport: t.reasonReportLabel || t.technicalReport?.workResult || 'Verifikasi Laporan Teknis',
        rootCause: t.rootcauseLabel || t.technicalReport?.rootCause || '',
        remarks: vh.remarks || t.verificationNotes || t.technicalReport?.verificationNotes || '-',
        submittedAt: verTimestamp,
        submittedBy: vh.actorName || vh.actorUsername || 'Dispatch',
        approvalStatus: 'VERIFIED',
        dispatchApprovalStatus: 'VERIFIED',
        dispatchApprover: vh.actorName || vh.actorUsername || t.technicalReport?.verifiedBy,
        dispatchApproverId: vh.actorUserId || t.technicalReport?.verifiedById,
        approvalTimestamp: verTimestamp,
        approvalNotes: vh.remarks,
        verificationNotes: vh.remarks,
        finalWoStatus: t.statusWOAgent || 'In Progress',
        actionType: 'VERIFIED',
        previousStatus: vh.previousStatus || 'BELUM VERIFIKASI',
        newStatus: vh.newStatus || 'TERVERIFIKASI',
        actorUserId: vh.actorUserId,
        actorUsername: vh.actorUsername,
        actorRole: vh.actorRole || 'dispatch'
      });
    });

    if (
      t.technicalReport?.verifiedByDispatch &&
      !verificationHistList.some((vh: any) => vh && vh.actionType === 'VERIFIED')
    ) {
      const verTs = t.technicalReport.verifiedAt || t.updatedAt || t.createdAt;
      const verRemarks = t.technicalReport.verificationNotes || t.verificationNotes || '';
      items.push({
        id: `ver_legacy_${t.id}`,
        ticketId: t.id,
        woNumber: t.woNumber || t.workOrderNumber || '',
        appointmentDate: getTicketAppointmentDate(t),
        slotTime: t.slotTime || '',
        customerName: t.customerName || '',
        installerName: t.technicalReport.submittedBy || t.installerName || '-',
        installerId: t.installerId || undefined,
        vendorName: t.contactorName || t.contractorName || '-',
        area: t.area || '-',
        leaderName: t.leaderName || '-',
        versionNumber: totalVersions > 0 ? totalVersions : 1,
        reportStatus: normalizeCanonicalReportStatus(t.reportStatusLabel) !== 'NONE' ? normalizeCanonicalReportStatus(t.reportStatusLabel) : 'COMPLETE',
        reasonReport: t.technicalReport.workResult || 'Verifikasi Laporan Teknis',
        rootCause: t.technicalReport.rootCause || '',
        remarks: verRemarks || t.technicalReport.technicalDescription || '-',
        submittedAt: verTs,
        submittedBy: t.technicalReport.verifiedBy || 'Dispatch',
        approvalStatus: 'VERIFIED',
        dispatchApprovalStatus: 'VERIFIED',
        dispatchApprover: t.technicalReport.verifiedBy,
        dispatchApproverId: t.technicalReport.verifiedById,
        approvalTimestamp: verTs,
        approvalNotes: verRemarks || undefined,
        verificationNotes: verRemarks || undefined,
        finalWoStatus: t.statusWOAgent || 'In Progress',
        actionType: 'VERIFIED',
        previousStatus: 'BELUM VERIFIKASI',
        newStatus: 'TERVERIFIKASI',
        actorUserId: t.technicalReport.verifiedById,
        actorRole: 'dispatch'
      });
    }

    if (reports.length === 0 && approvalHistList.length > 0) {
      approvalHistList.forEach((ah: any, idx: number) => {
        if (!ah) return;
        items.push({
          id: ah.id || `app_legacy_${t.id}_${idx}`,
          ticketId: t.id,
          woNumber: t.woNumber || t.workOrderNumber || '',
          appointmentDate: getTicketAppointmentDate(t),
          slotTime: t.slotTime || '',
          customerName: t.customerName || '',
          installerName: t.technicalReport?.submittedBy || t.installerName || '-',
          installerId: t.installerId || undefined,
          vendorName: t.contactorName || t.contractorName || '-',
          area: t.area || '-',
          leaderName: t.leaderName || '-',
          versionNumber: ah.reportVersionNumber || 1,
          reportStatus: ah.reportStatusLabel || 'COMPLETE',
          reasonReport: t.reasonReportLabel || t.technicalReport?.workResult || '',
          rootCause: t.rootcauseLabel || '',
          remarks: ah.approvalNotes || t.remarksWOInstaller || '-',
          submittedAt: ah.timestamp || t.approvedAt || t.updatedAt,
          submittedBy: ah.approvedBy || t.approvedBy || '-',
          approvalStatus: 'APPROVED',
          dispatchApprovalStatus: ah.dispatchApprovalStatus || t.dispatchApprovalStatus,
          ticketResult: ah.ticketResult || 'Closed',
          dispatchApprover: ah.approvedBy,
          dispatchApproverId: ah.actorUserId || ah.approvedById,
          approvalTimestamp: ah.timestamp,
          approvalNotes: ah.approvalNotes,
          finalWoStatus: ah.woAgentStatus || t.statusWOAgent || 'Done',
          actionType: ah.actionType || 'APPROVED',
          previousStatus: ah.previousStatus || 'BUTUH APPROVAL',
          newStatus: ah.newStatus || 'APPROVED',
          actorUserId: ah.actorUserId || ah.approvedById,
          actorUsername: ah.actorUsername,
          actorRole: ah.actorRole || 'dispatch'
        });
      });
    }
  });

  return items.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
}

// KPI_FILTER_LABELS & KPI_DEFINITIONS are imported and re-exported from ../constants/kpiDefinitions.ts

/**
 * Operational Exception:
 * Returns true if the Work Order has an active Check-In session that has NOT Checked Out yet
 * and has NOT been completed/closed. Ensures an in-progress WO stays accessible across 00:00 WIB.
 */
export function isInstallerActiveCheckedInUnfinished(ticket: Ticket | null | undefined): boolean {
  return isInstallerActiveCheckedInUnfinishedCanonical(ticket);
}

/**
 * Strict Installer Today-Only Visibility Gate (Asia/Jakarta WIB):
 * - Visible if Appointment Date === todayWIB (Asia/Jakarta), OR
 * - Operational Exception: already Checked-In and NOT yet Checked-Out / completed.
 */
export function isTicketVisibleToInstallerToday(
  ticket: Ticket | null | undefined,
  todayWIB: string = getJakartaDateString(0)
): boolean {
  return isTicketVisibleToInstallerTodayCanonical(ticket, todayWIB);
}

export type InstallerWoBucket = 'tugas_baru' | 'dalam_proses' | 'selesai';

export type StatusFilterCategory =
  | InstallerWoBucket
  | 'all'
  | 'pending'
  | 'butuh_approval'
  | 'revision'
  | 'done'
  | 'reschedule'
  | 'cancel';

export const classifyInstallerStatus = (ticket: Ticket): 'done' | 'pending' | 'reschedule' | 'cancel' => {
  const isCancel =
    ticket.statusWOInstaller === 'Failed / Cancelled' ||
    ticket.statusWOAgent === 'Cancelled' ||
    ticket.statusWhatsApp === 'cancelled' ||
    (ticket as any).statusWOInstaller === 'Cancel' ||
    (ticket as any).statusWOAgent === 'Cancel';

  if (isCancel) return 'cancel';

  const remarksInst = String(ticket.remarksWOInstaller ?? '').toLowerCase();
  const remarksAg = String(ticket.remarksAgent ?? '').toLowerCase();
  const appType = String(ticket.appointmentType ?? '').toLowerCase();
  const ticketCat = String(ticket.ticketCategory ?? '').toLowerCase();
  const isReschedule =
    ticket.statusWhatsApp === 'reschedule_requested' ||
    (ticket.statusWOInstaller === 'Pending Technical' &&
      (remarksInst.includes('reschedule') || remarksAg.includes('reschedule'))) ||
    remarksAg.includes('reschedule') ||
    remarksInst.includes('reschedule') ||
    appType.includes('reschedule') ||
    ticketCat.includes('reschedule') ||
    (ticket as any).statusWOInstaller === 'Reschedule';

  if (isReschedule) return 'reschedule';

  const isDone =
    ticket.statusWOInstaller === 'Completed' ||
    ticket.statusWOInstaller === 'Installed' ||
    ticket.statusWOAgent === 'Resolved' ||
    ticket.statusWOAgent === 'Closed' ||
    ticket.approvalStatus === 'APPROVED';

  if (isDone) return 'done';

  return 'pending';
};

export type WoHeaderTab = 'all' | 'requested' | 'progress' | 'approved';

/**
 * Splits Installer WOs strictly into 3 operational buckets:
 * 1. tugas_baru   (Requested / Newly assigned / Belum Check-In)
 * 2. dalam_proses (Sudah Check-In / In Progress / Belum Check-Out / Revisi)
 * 3. selesai      (Report selesai & Check-Out valid / Closed / Approved)
 */
export const classifyInstallerWoBucket = (ticket: Ticket): InstallerWoBucket => {
  const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);
  const canonicalReport = getTicketCanonicalReportStatus(ticket);
  const closed = isTicketClosed(ticket);

  const isCompletedStatus =
    closed ||
    canonicalApproval === 'APPROVED' ||
    (canonicalApproval !== 'REVISION' &&
      (Boolean(ticket.checkOutAt) ||
        (Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0) ||
        ['Completed', 'Installed', 'Failed / Cancelled', 'Cancel', 'Cancelled'].includes(
          String(ticket.statusWOInstaller || '')
        ) ||
        ['Resolved', 'Closed', 'Cancelled', 'Cancel'].includes(String(ticket.statusWOAgent || '')) ||
        canonicalReport === 'COMPLETE' ||
        canonicalReport === 'CANCEL'));

  if (isCompletedStatus) {
    return 'selesai';
  }

  const isCheckedInOrActive =
    canonicalApproval === 'REVISION' ||
    Boolean(ticket.checkInAt) ||
    Boolean(ticket.workStartedAt) ||
    isTicketCheckedIn(ticket) ||
    ['On Site', 'En Route', 'In Progress', 'Progress', 'Pending Technical'].includes(
      String(ticket.statusWOInstaller || '')
    ) ||
    ticket.workSessionStatus === 'Sedang Dikerjakan';

  if (isCheckedInOrActive) {
    return 'dalam_proses';
  }

  return 'tugas_baru';
};

/**
 * Classifies an Installer WO into one of 3 operational header tabs
 * (`requested` | `progress` | `approved`), where `all = requested + progress + approved`:
 * - requested: ditugaskan ke installer, belum check-in & belum ada report/approval
 * - progress: sudah check-in / aktif dikerjakan, report dikirim menunggu approval Dispatch (BUTUH APPROVAL), atau revisi Dispatch (REVISION)
 * - approved: sudah disetujui Dispatch (APPROVED / closed) -> Done / Pending / Reschedule / Cancel
 */
export const classifyInstallerWoTab = (ticket: Ticket): Exclude<WoHeaderTab, 'all'> => {
  const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);
  if (canonicalApproval === 'APPROVED' || isTicketClosed(ticket)) {
    return 'approved';
  }

  const canonicalReport = getTicketCanonicalReportStatus(ticket);
  const hasReports = Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0;
  const legacyBucket = classifyInstallerWoBucket(ticket);

  if (
    canonicalApproval === 'BUTUH APPROVAL' ||
    canonicalApproval === 'REVISION' ||
    isTicketCheckedIn(ticket) ||
    Boolean(ticket.checkInAt && String(ticket.checkInAt).trim()) ||
    Boolean(ticket.checkOutAt && String(ticket.checkOutAt).trim()) ||
    Boolean(ticket.workStartedAt && String(ticket.workStartedAt).trim()) ||
    canonicalReport !== 'NONE' ||
    hasReports ||
    legacyBucket !== 'tugas_baru'
  ) {
    return 'progress';
  }

  return 'requested';
};

