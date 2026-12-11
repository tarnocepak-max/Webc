import type {
  Ticket,
  User,
  DispatchApprovalWoAgentStatus,
  DispatchApprovalOutcome,
  WOKpiFilterKey,
  WOKpiSummary,
  FieldDispatchKpiCounts,
  ProgressReportHistoryItem
} from '../types/index.ts';
import { getTicketAppointmentDate, getJakartaDateString } from './appointmentDateParser.ts';
import { isWoCompletedOrClosed } from './woClassificationService.ts';
import { KPI_FILTER_LABELS, KPI_DEFINITIONS } from '../constants/kpiDefinitions.ts';

export { KPI_FILTER_LABELS, KPI_DEFINITIONS };

export type CanonicalReportStatus = 'PENDING' | 'COMPLETE' | 'RESCHEDULE' | 'CANCEL' | 'NONE';
export type CanonicalApprovalStatus = 'NONE' | 'BUTUH APPROVAL' | 'APPROVED' | 'REVISION';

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

export function normalizeDispatchWoAgentStatus(rawValue: unknown): DispatchApprovalWoAgentStatus | null {
  const s = String(rawValue || '').trim().toUpperCase();
  if (!s) return null;
  if (s === 'APPROVED - DONE' || s === 'DONE' || s === 'COMPLETE' || s === 'COMPLETED' || s === 'RESOLVED') {
    return 'Done';
  }
  if (s === 'APPROVED - PENDING' || s === 'PENDING' || s === 'PENDING TECHNICAL' || s === 'TERTUNDA') {
    return 'Pending';
  }
  if (s === 'APPROVED - RESCHEDULE' || s === 'RESCHEDULE' || s === 'RESCHEDULED') {
    return 'Reschedule';
  }
  if (s === 'APPROVED - CANCEL' || s === 'CANCEL' || s === 'CANCELLED' || s === 'CANCELED' || s === 'BATAL') {
    return 'Cancel';
  }
  return null;
}

export function getDispatchApprovalOutcomeLabel(status: DispatchApprovalWoAgentStatus): DispatchApprovalOutcome {
  switch (status) {
    case 'Pending':
      return 'Approved - Pending';
    case 'Reschedule':
      return 'Approved - Reschedule';
    case 'Cancel':
      return 'Approved - Cancel';
    case 'Done':
    default:
      return 'Approved - Done';
  }
}

export function isValidGeoCoordPair(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001) return false;
  return Math.abs(nLat) <= 90 && Math.abs(nLng) <= 180;
}

export function isTicketAssigned(ticket: Ticket): boolean {
  if (!ticket) return false;
  const hasInstallerName = Boolean(String(ticket.installerName || '').trim());
  const hasInstallerId = Boolean(String(ticket.installerId || ticket.assignedTo || '').trim());
  const st = String(ticket.statusWOInstaller || '').trim().toLowerCase();
  if (st === 'unassigned' && !hasInstallerName) return false;
  return hasInstallerName || hasInstallerId;
}

export function isTicketCheckedIn(ticket: Ticket): boolean {
  if (!ticket) return false;
  if (ticket.checkInAt && String(ticket.checkInAt).trim()) return true;
  const ws = String(ticket.workSessionStatus || '').trim().toLowerCase();
  if (ws === 'sedang dikerjakan' || ws === 'selesai') return true;
  const inst = String(ticket.statusWOInstaller || '').trim().toUpperCase();
  return inst === 'PROGRESS' || inst === 'ON SITE' || inst === 'EN ROUTE' || inst === 'IN PROGRESS';
}

/**
 * Validasi Check-In Field Dispatch KPI:
 * Wajib memiliki:
 * 1. Transaksi Check-In tersimpan (checkInAt)
 * 2. Foto Rumah ('customer_house') tersimpan dengan URL valid
 * 3. Koordinat GPS/Geotag valid (non-null, non-0,0) sesuai SOP
 */
export function hasValidHousePhotoCheckIn(ticket: Ticket): boolean {
  if (!ticket) return false;
  const hasCheckInTs = Boolean(ticket.checkInAt && String(ticket.checkInAt).trim());
  if (!hasCheckInTs) return false;

  const slots = Array.isArray(ticket.technicalReport?.photoSlots)
    ? ticket.technicalReport!.photoSlots
    : [];
  const houseSlot = slots.find(
    s => s && s.slotKey === 'customer_house' && Boolean(String(s.url || '').trim()) && s.uploadStatus !== 'failed'
  );
  const houseLoc = ticket.houseLocation;
  const hasSavedHousePhoto = Boolean(houseSlot?.url || String(houseLoc?.photoUrl || '').trim());
  if (!hasSavedHousePhoto) return false;

  const slotGpsOk = Boolean(
    houseSlot &&
      houseSlot.geotagStatus !== 'missing' &&
      isValidGeoCoordPair(houseSlot.latitude, houseSlot.longitude)
  );
  const locGpsOk = Boolean(houseLoc && isValidGeoCoordPair(houseLoc.latitude, houseLoc.longitude));

  return slotGpsOk || locGpsOk;
}

export function normalizeCanonicalReportStatus(rawValue: unknown): CanonicalReportStatus {
  const s = String(rawValue || '').trim().toUpperCase();
  if (!s) return 'NONE';
  if (s.includes('CANCEL') || s.includes('FAILED') || s.includes('BATAL')) return 'CANCEL';
  if (s.includes('RESCHEDULE') || s.includes('RESCH')) return 'RESCHEDULE';
  if (s.includes('PENDING') || s.includes('TERTUNDA') || s.includes('KENDALA') || s.includes('UNCOMPLETE')) return 'PENDING';
  if (s.includes('COMPLETE') || s.includes('INSTALLED') || s.includes('BERHASIL') || s.includes('DONE') || s.includes('RESOLVED')) {
    return 'COMPLETE';
  }
  return 'NONE';
}

export function getTicketCanonicalReportStatus(ticket: Ticket): CanonicalReportStatus {
  if (!ticket) return 'NONE';
  const latestReport = Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0
    ? ticket.progressReports[0]
    : null;

  const tr = ticket.technicalReport;
  const hasActualTechReport = Boolean(
    tr &&
      (String(tr.submittedAt || '').trim() ||
        String(tr.mainCategory || '').trim() ||
        String(tr.workResult || '').trim())
  );

  const hasExplicitReportSignal = Boolean(
    latestReport || hasActualTechReport || String(ticket.reportStatusLabel || '').trim()
  );

  const hasSubmittedReport = Boolean(
    hasExplicitReportSignal ||
      ['BUTUH APPROVAL', 'WAITING APPROVAL', 'APPROVED', 'REJECTED', 'REVISI', 'REVISION'].includes(
        String(ticket.approvalStatus || '').trim().toUpperCase()
      )
  );

  if (!hasSubmittedReport) return 'NONE';

  const candidates = [
    latestReport?.reportStatusLabel,
    latestReport?.reportStatus,
    ticket.reportStatusLabel,
    tr?.mainCategory,
    tr?.workResult,
    ...(hasExplicitReportSignal ? [ticket.statusWOInstaller, ticket.statusWOAgent] : [])
  ];

  for (const c of candidates) {
    const normalized = normalizeCanonicalReportStatus(c);
    if (normalized !== 'NONE') return normalized;
  }

  return 'NONE';
}

export function getTicketCanonicalApprovalStatus(ticket: Ticket): CanonicalApprovalStatus {
  if (!ticket) return 'NONE';
  const raw = String(ticket.approvalStatus || '').trim().toUpperCase();
  if (raw === 'BUTUH APPROVAL' || raw === 'WAITING APPROVAL' || raw === 'PENDING APPROVAL') {
    return 'BUTUH APPROVAL';
  }
  if (raw === 'APPROVED') return 'APPROVED';
  if (raw === 'REJECTED' || raw === 'REVISI' || raw === 'REVISION' || raw === 'REVISION / REJECTED') {
    return 'REVISION';
  }
  return 'NONE';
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
  if (!ticket) return null;
  if (getTicketCanonicalApprovalStatus(ticket) !== 'APPROVED') return null;

  const fromAgent = normalizeDispatchWoAgentStatus(ticket.statusWOAgent);
  if (fromAgent) return fromAgent;

  const fromDispatchLabel = normalizeDispatchWoAgentStatus(ticket.dispatchApprovalStatus);
  if (fromDispatchLabel) return fromDispatchLabel;

  // Legacy fallback for records stored prior to decoupling Ticket Closed vs WO Agent Done
  const repStatus = getTicketCanonicalReportStatus(ticket);
  if (repStatus === 'PENDING') return 'Pending';
  if (repStatus === 'RESCHEDULE') return 'Reschedule';
  if (repStatus === 'CANCEL') return 'Cancel';
  return 'Done';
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
  if (!ticket) return false;
  if (String(ticket.ticketResult || '').trim().toLowerCase() === 'closed') return true;
  if (String(ticket.statusWOAgent || '').trim().toLowerCase() === 'closed') return true;
  if (getTicketCanonicalApprovalStatus(ticket) === 'APPROVED') return true;
  return false;
}

export function isFieldRequestedWo(ticket: Ticket): boolean {
  if (!ticket || ticket.isDeleted || ticket.isArchived) return false;
  if (!isTicketAssigned(ticket)) return false;
  if (isTicketClosed(ticket)) return false;
  if (getTicketCanonicalReportStatus(ticket) !== 'NONE') return false;
  if (isTicketCheckedIn(ticket) || Boolean(ticket.workStartedAt)) return false;
  return true;
}

export function isTicketUnmappedDistribution(ticket: Ticket): boolean {
  if (!ticket) return false;
  const ds = String(ticket.distributionStatus || '').trim().toLowerCase();
  if (ds === 'unmapped_contractor' || ds === 'unmapped_leader' || ds === 'coverage_mismatch' || ds === 'schedule_not_available') {
    return true;
  }
  return !String(ticket.leaderName || '').trim() && ds !== 'distributed';
}

export function dedupeTicketsByCanonicalId<T extends { id?: string; woNumber?: string; isDeleted?: boolean; isArchived?: boolean }>(
  tickets: T[]
): T[] {
  const map = new Map<string, T>();
  (tickets || []).forEach(t => {
    if (!t || t.isDeleted || t.isArchived) return;
    const key = String(t.id || t.woNumber || '').trim();
    if (!key) return;
    map.set(key, t);
  });
  return Array.from(map.values());
}

export function computeFieldDispatchCounts(tickets: Ticket[]): FieldDispatchKpiCounts {
  const deduped = dedupeTicketsByCanonicalId(tickets);
  const result: FieldDispatchKpiCounts = {
    checkIn: 0,
    complete: 0,
    requested: 0,
    reschedule: 0,
    pending: 0,
    cancel: 0
  };

  deduped.forEach(t => {
    const reportStatus = getTicketCanonicalReportStatus(t);
    if (hasValidHousePhotoCheckIn(t)) result.checkIn++;
    if (reportStatus === 'COMPLETE') result.complete++;
    if (isFieldRequestedWo(t)) result.requested++;
    if (reportStatus === 'RESCHEDULE') result.reschedule++;
    if (reportStatus === 'PENDING') result.pending++;
    if (reportStatus === 'CANCEL') result.cancel++;
  });

  return result;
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
  const assigned = isTicketAssigned(ticket);
  const checkedIn = isTicketCheckedIn(ticket);
  const validHouseCheckIn = hasValidHousePhotoCheckIn(ticket);
  const reportStatus = getTicketCanonicalReportStatus(ticket);
  const approvalStatus = getTicketCanonicalApprovalStatus(ticket);
  const approvedOutcome = getTicketDispatchWoAgentOutcome(ticket);
  const closed = isTicketClosed(ticket);

  switch (filterKey) {
    case 'total_today':
      return true;
    case 'unassigned':
      return !assigned;
    case 'assigned':
      return assigned;
    case 'not_checked_in':
      return !checkedIn && !closed;
    case 'checked_in_progress':
      return checkedIn && !closed && approvalStatus !== 'APPROVED';
    case 'report_pending':
    case 'field_pending':
      return reportStatus === 'PENDING';
    case 'report_complete':
    case 'field_complete':
      return reportStatus === 'COMPLETE';
    case 'report_reschedule':
    case 'field_reschedule':
      return reportStatus === 'RESCHEDULE';
    case 'report_cancel':
    case 'field_cancel':
      return reportStatus === 'CANCEL';
    case 'field_checkin':
      return validHouseCheckIn;
    case 'field_requested':
      return isFieldRequestedWo(ticket);
    case 'butuh_approval':
      return approvalStatus === 'BUTUH APPROVAL';
    case 'approved':
      return approvalStatus === 'APPROVED';
    case 'approved_done':
      return approvedOutcome === 'Done';
    case 'approved_pending':
      return approvedOutcome === 'Pending';
    case 'approved_reschedule':
      return approvedOutcome === 'Reschedule';
    case 'approved_cancel':
      return approvedOutcome === 'Cancel';
    case 'revision_rejected':
      return approvalStatus === 'REVISION';
    case 'revision_unassigned':
      return !assigned || approvalStatus === 'REVISION';
    case 'kendala_revisi':
      return (
        !closed &&
        approvalStatus !== 'APPROVED' &&
        approvalStatus !== 'BUTUH APPROVAL' &&
        (approvalStatus === 'REVISION' ||
          ticket.statusWOInstaller === 'Pending Technical' ||
          ticket.statusWOInstaller === 'Failed / Cancelled' ||
          reportStatus === 'PENDING' ||
          reportStatus === 'CANCEL')
      );
    case 'closed':
      return closed;
    case 'unmapped_distribution':
      return isTicketUnmappedDistribution(ticket);
    default:
      return true;
  }
}

export function scopeTicketsForRoleClient(tickets: Ticket[], user: User | null | undefined): Ticket[] {
  if (!user) return [];
  const role = user.role;
  if (role === 'super_admin' || role === 'dispatch') {
    return tickets;
  }
  if (role === 'leader') {
    const myName = (user.name || '').trim().toLowerCase();
    const myContractor = (user.contractor || '').trim().toLowerCase();
    const myArea = (user.area || '').trim().toLowerCase();
    return tickets.filter(t => {
      const tContr = (t.contactorName || t.contractorName || '').trim().toLowerCase();
      if (myContractor && tContr && !tContr.includes(myContractor) && !myContractor.includes(tContr)) {
        return false;
      }
      if (myArea) {
        const tArea = (t.area || '').trim().toLowerCase();
        if (tArea && !tArea.includes(myArea) && !myArea.includes(tArea)) return false;
      }
      const tLeader = (t.leaderName || '').trim().toLowerCase();
      if (tLeader && myName && tLeader !== myName && !myContractor) return false;
      return true;
    });
  }
  if (role === 'installer') {
    const myId = user.id || '';
    const myUsername = (user.username || '').trim().toLowerCase();
    const myName = (user.name || '').trim().toLowerCase().replace(/\(.*?\)/g, '').trim();
    return tickets.filter(t => {
      if (myId && (t.assignedTo === myId || t.installerId === myId || t.assignedToUid === myId)) return true;
      if (myUsername && t.assignedTo?.toLowerCase() === myUsername) return true;
      const tInst = (t.installerName || '').trim().toLowerCase();
      if (myName && tInst && (tInst === myName || tInst.includes(myName) || myName.includes(tInst))) return true;
      return false;
    });
  }
  return [];
}

export function computeKpiCountsFromScopedTickets(scoped: Ticket[]): WOKpiSummary['counts'] {
  const deduped = dedupeTicketsByCanonicalId(scoped || []);
  const counts: WOKpiSummary['counts'] = {
    totalToday: deduped.length,
    unassigned: 0,
    assigned: 0,
    notCheckedIn: 0,
    checkedInProgress: 0,
    reportPending: 0,
    reportComplete: 0,
    reportReschedule: 0,
    reportCancel: 0,
    butuhApproval: 0,
    approved: 0,
    approvedDone: 0,
    approvedPending: 0,
    approvedReschedule: 0,
    approvedCancel: 0,
    approvalRatePct: 0,
    completionRatePct: 0,
    revisionRejected: 0,
    closed: 0,
    unmappedDistribution: 0
  };

  deduped.forEach(t => {
    const assigned = isTicketAssigned(t);
    const checkedIn = isTicketCheckedIn(t);
    const reportStatus = getTicketCanonicalReportStatus(t);
    const approvalStatus = getTicketCanonicalApprovalStatus(t);
    const approvedOutcome = getTicketDispatchWoAgentOutcome(t);
    const closed = isTicketClosed(t);
    const unmapped = isTicketUnmappedDistribution(t);

    if (assigned) counts.assigned++; else counts.unassigned++;
    if (!checkedIn && !closed) counts.notCheckedIn++;
    if (checkedIn && !closed && approvalStatus !== 'APPROVED') counts.checkedInProgress++;
    if (reportStatus === 'PENDING') counts.reportPending++;
    else if (reportStatus === 'COMPLETE') counts.reportComplete++;
    else if (reportStatus === 'RESCHEDULE') counts.reportReschedule++;
    else if (reportStatus === 'CANCEL') counts.reportCancel++;
    if (approvalStatus === 'BUTUH APPROVAL') counts.butuhApproval++;
    else if (approvalStatus === 'APPROVED') {
      counts.approved++;
      if (approvedOutcome === 'Done') counts.approvedDone++;
      else if (approvedOutcome === 'Pending') counts.approvedPending++;
      else if (approvedOutcome === 'Reschedule') counts.approvedReschedule++;
      else if (approvedOutcome === 'Cancel') counts.approvedCancel++;
    } else if (approvalStatus === 'REVISION') counts.revisionRejected++;
    if (closed) counts.closed++;
    if (unmapped) counts.unmappedDistribution++;
  });

  counts.approvalRatePct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approved / counts.totalToday) * 1000) / 10) : 0;
  counts.completionRatePct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approvedDone / counts.totalToday) * 1000) / 10) : 0;

  return counts;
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

export interface SharedOperationalMetrics {
  counts: WOKpiSummary['counts'];
  fieldDispatchCounts: FieldDispatchKpiCounts;
  unassignedTickets: Ticket[];
  otwAssignedCount: number;
  kendalaRevisiCount: number;
  pendingTechnicalCount: number;
  completedAvgDurationMin: number;
  houseValidCount: number;
  houseEligibleCount: number;
  submittedReportsCount: number;
  rxDbmValues: number[];
}

/**
 * Shared operational KPI aggregator for Command Hub & Role Portals.
 * Ensures Total, Unassigned, Assigned, Check-in/Progress, Butuh Approval,
 * Approved/Complete, and Kendala/Revisi match `computeClientKpiSummary` 1:1.
 */
export function computeSharedOperationalMetrics(tickets: Ticket[]): SharedOperationalMetrics {
  const deduped = dedupeTicketsByCanonicalId(tickets || []);
  const counts = computeKpiCountsFromScopedTickets(deduped);
  const fieldDispatchCounts = computeFieldDispatchCounts(deduped);
  const unassignedTickets: Ticket[] = [];

  let otwAssignedCount = 0;
  let kendalaRevisiCount = 0;
  let pendingTechnicalCount = 0;
  let houseValidCount = 0;
  let houseEligibleCount = 0;
  let submittedReportsCount = 0;
  const durationMinsList: number[] = [];
  const rxDbmValues: number[] = [];

  deduped.forEach(t => {
    const assigned = isTicketAssigned(t);
    const checkedIn = isTicketCheckedIn(t);
    const approval = getTicketCanonicalApprovalStatus(t);
    const rep = getTicketCanonicalReportStatus(t);
    const closed = isTicketClosed(t);
    const isKendala = matchesKpiFilter(t, 'kendala_revisi');

    if (!assigned) {
      unassignedTickets.push(t);
    }

    if (checkedIn || closed || approval !== 'NONE') {
      houseEligibleCount += 1;
      const validHouse =
        t.houseLocation?.geotagStatus === 'valid' ||
        t.technicalReport?.photoSlots?.some(s => s.slotKey === 'customer_house' && s.geotagStatus === 'valid') ||
        isValidGeoCoordPair(t.houseLocation?.latitude, t.houseLocation?.longitude);
      if (validHouse) houseValidCount += 1;
    }

    if (approval !== 'NONE' || rep !== 'NONE' || Boolean(t.technicalReport)) {
      submittedReportsCount += 1;
    }

    if (isKendala) {
      kendalaRevisiCount += 1;
      if (approval !== 'REVISION') {
        pendingTechnicalCount += 1;
      }
    }

    if (closed || approval === 'APPROVED') {
      let dur = typeof t.workDurationMinutes === 'number' && t.workDurationMinutes > 0 ? t.workDurationMinutes : 0;
      if (!dur && t.checkInAt && t.checkOutAt) {
        const diff = (new Date(t.checkOutAt).getTime() - new Date(t.checkInAt).getTime()) / 60000;
        if (Number.isFinite(diff) && diff > 0 && diff < 720) dur = diff;
      }
      if (dur > 0) durationMinsList.push(dur);
    } else if (assigned && !checkedIn && approval !== 'BUTUH APPROVAL' && !isKendala) {
      otwAssignedCount += 1;
    }

    const rawRx = t.rosetRedamanDbm ?? t.technicalReport?.opticalPowerDbm ?? t.technicalReport?.opticalPowerRx;
    const parsedRx = rawRx !== undefined && rawRx !== null ? parseFloat(String(rawRx)) : NaN;
    if (Number.isFinite(parsedRx) && parsedRx < 0 && parsedRx > -50) {
      rxDbmValues.push(parsedRx);
    }
  });

  const completedAvgDurationMin =
    durationMinsList.length > 0
      ? durationMinsList.reduce((a, b) => a + b, 0) / durationMinsList.length
      : 0;

  return {
    counts,
    fieldDispatchCounts,
    unassignedTickets,
    otwAssignedCount,
    kendalaRevisiCount,
    pendingTechnicalCount,
    completedAvgDurationMin,
    houseValidCount,
    houseEligibleCount,
    submittedReportsCount,
    rxDbmValues
  };
}

export interface InstallerPrimaryKpiCounts {
  tugasBaru: number;
  checkIn: number;
  selesai: number;
  kendala: number;
}

export function computeInstallerPrimaryKpiCounts(
  tickets: Ticket[],
  fieldCountsOverride?: FieldDispatchKpiCounts
): InstallerPrimaryKpiCounts {
  const deduped = dedupeTicketsByCanonicalId(tickets || []);
  const fieldCounts = fieldCountsOverride || computeFieldDispatchCounts(deduped);
  let kendala = 0;
  deduped.forEach(t => {
    if (matchesKpiFilter(t, 'kendala_revisi')) kendala++;
  });
  return {
    tugasBaru: fieldCounts.requested,
    checkIn: fieldCounts.checkIn,
    selesai: fieldCounts.complete,
    kendala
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

  const scoped = dedupeTicketsByCanonicalId(scopeTicketsForRoleClient(tickets, user)).filter(t => {
    if (!t || t.isDeleted || t.isArchived) return false;
    const d = getTicketAppointmentDate(t);
    if (!d || d !== dateWIB) return false;
    if (contractorFilter !== 'ALL') {
      const c = String(t.contactorName || t.contractorName || '').trim().toLowerCase();
      if (c !== contractorFilter.trim().toLowerCase()) return false;
    }
    if (areaFilter !== 'ALL') {
      const a = String(t.area || '').trim().toLowerCase();
      if (a !== areaFilter.trim().toLowerCase()) return false;
    }
    return true;
  });

  const counts = computeKpiCountsFromScopedTickets(scoped);
  const fieldDispatchCounts = computeFieldDispatchCounts(scoped);

  const vendorMap = new Map<string, any>();
  const areaMap = new Map<string, any>();
  const leaderMap = new Map<string, any>();
  const installerMap = new Map<string, any>();

  scoped.forEach(t => {
    const assigned = isTicketAssigned(t);
    const checkedIn = isTicketCheckedIn(t);
    const reportStatus = getTicketCanonicalReportStatus(t);
    const approvalStatus = getTicketCanonicalApprovalStatus(t);
    const approvedOutcome = getTicketDispatchWoAgentOutcome(t);
    const closed = isTicketClosed(t);
    const unmapped = isTicketUnmappedDistribution(t);

    const vendorName = String(t.contactorName || t.contractorName || 'Tanpa Vendor').trim() || 'Tanpa Vendor';
    if (!vendorMap.has(vendorName)) {
      vendorMap.set(vendorName, {
        contractorId: t.contractorId,
        contractorName: vendorName,
        total: 0,
        unassigned: 0,
        assigned: 0,
        notCheckedIn: 0,
        checkedInProgress: 0,
        reportPending: 0,
        reportComplete: 0,
        reportReschedule: 0,
        reportCancel: 0,
        butuhApproval: 0,
        approved: 0,
        approvedDone: 0,
        approvedPending: 0,
        approvedReschedule: 0,
        approvedCancel: 0,
        revisionRejected: 0,
        closed: 0,
        unmapped: 0
      });
    }
    const vb = vendorMap.get(vendorName);
    vb.total++;
    if (assigned) vb.assigned++; else vb.unassigned++;
    if (!checkedIn && !closed) vb.notCheckedIn++;
    if (checkedIn && !closed && approvalStatus !== 'APPROVED') vb.checkedInProgress++;
    if (reportStatus === 'PENDING') vb.reportPending++;
    if (reportStatus === 'COMPLETE') vb.reportComplete++;
    if (reportStatus === 'RESCHEDULE') vb.reportReschedule++;
    if (reportStatus === 'CANCEL') vb.reportCancel++;
    if (approvalStatus === 'BUTUH APPROVAL') vb.butuhApproval++;
    if (approvalStatus === 'APPROVED') {
      vb.approved++;
      if (approvedOutcome === 'Done') vb.approvedDone++;
      else if (approvedOutcome === 'Pending') vb.approvedPending++;
      else if (approvedOutcome === 'Reschedule') vb.approvedReschedule++;
      else if (approvedOutcome === 'Cancel') vb.approvedCancel++;
    }
    if (approvalStatus === 'REVISION') vb.revisionRejected++;
    if (closed) vb.closed++;
    if (unmapped) vb.unmapped++;

    const areaName = String(t.area || 'Tanpa Area').trim() || 'Tanpa Area';
    if (!areaMap.has(areaName)) {
      areaMap.set(areaName, {
        area: areaName,
        total: 0,
        unassigned: 0,
        checkedInProgress: 0,
        butuhApproval: 0,
        approved: 0,
        approvedDone: 0,
        approvedPending: 0,
        approvedReschedule: 0,
        approvedCancel: 0,
        closed: 0
      });
    }
    const ab = areaMap.get(areaName);
    ab.total++;
    if (!assigned) ab.unassigned++;
    if (checkedIn && !closed && approvalStatus !== 'APPROVED') ab.checkedInProgress++;
    if (approvalStatus === 'BUTUH APPROVAL') ab.butuhApproval++;
    if (approvalStatus === 'APPROVED') {
      ab.approved++;
      if (approvedOutcome === 'Done') ab.approvedDone++;
      else if (approvedOutcome === 'Pending') ab.approvedPending++;
      else if (approvedOutcome === 'Reschedule') ab.approvedReschedule++;
      else if (approvedOutcome === 'Cancel') ab.approvedCancel++;
    }
    if (closed) ab.closed++;

    const leaderName = String(t.leaderName || 'Belum Terdistribusi').trim() || 'Belum Terdistribusi';
    const lKey = `${leaderName}::${vendorName}`;
    if (!leaderMap.has(lKey)) {
      leaderMap.set(lKey, { leaderName, contractorName: vendorName, total: 0, unassigned: 0, assigned: 0, checkedInProgress: 0, butuhApproval: 0, closed: 0 });
    }
    const lb = leaderMap.get(lKey);
    lb.total++;
    if (assigned) lb.assigned++; else lb.unassigned++;
    if (checkedIn && !closed && approvalStatus !== 'APPROVED') lb.checkedInProgress++;
    if (approvalStatus === 'BUTUH APPROVAL') lb.butuhApproval++;
    if (closed) lb.closed++;

    if (assigned) {
      const installerName = String(t.installerName || t.assignedTo || 'Teknisi').trim() || 'Teknisi';
      const iKey = `${installerName}::${vendorName}`;
      if (!installerMap.has(iKey)) {
        installerMap.set(iKey, { installerName, contractorName: vendorName, area: areaName, total: 0, checkedInProgress: 0, butuhApproval: 0, approved: 0, approvedDone: 0, revisionRejected: 0, closed: 0 });
      }
      const ib = installerMap.get(iKey);
      ib.total++;
      if (checkedIn && !closed && approvalStatus !== 'APPROVED') ib.checkedInProgress++;
      if (approvalStatus === 'BUTUH APPROVAL') ib.butuhApproval++;
      if (approvalStatus === 'APPROVED') {
        ib.approved++;
        if (approvedOutcome === 'Done') ib.approvedDone++;
      }
      if (approvalStatus === 'REVISION') ib.revisionRejected++;
      if (closed) ib.closed++;
    }
  });

  counts.approvalRatePct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approved / counts.totalToday) * 1000) / 10) : 0;
  counts.completionRatePct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approvedDone / counts.totalToday) * 1000) / 10) : 0;

  return {
    dateWIB,
    generatedAt: new Date().toISOString(),
    scopeRole: user.role,
    contractorFilter,
    areaFilter,
    counts,
    fieldDispatchCounts,
    byVendor: Array.from(vendorMap.values()).sort((a, b) => b.total - a.total),
    byArea: Array.from(areaMap.values()).sort((a, b) => b.total - a.total),
    byLeader: Array.from(leaderMap.values()).sort((a, b) => b.total - a.total),
    byInstaller: Array.from(installerMap.values()).sort((a, b) => b.total - a.total)
  };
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
  if (!ticket || ticket.isDeleted || ticket.isArchived) return false;
  if (ticket.checkOutAt && String(ticket.checkOutAt).trim() !== '') return false;
  if (isWoCompletedOrClosed(ticket)) return false;

  const hasCheckInAt = Boolean(ticket.checkInAt && String(ticket.checkInAt).trim() !== '');
  const workSessionStatus = String(ticket.workSessionStatus || '').trim().toLowerCase();
  const hasOpenSession =
    Array.isArray(ticket.workSessions) &&
    ticket.workSessions.some(
      s =>
        s &&
        String(s.status || '').trim().toLowerCase() === 'sedang dikerjakan' &&
        (!s.checkOutAt || String(s.checkOutAt).trim() === '')
    );

  return hasCheckInAt || workSessionStatus === 'sedang dikerjakan' || hasOpenSession;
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
  if (!ticket || ticket.isDeleted || ticket.isArchived) return false;
  const appDate = getTicketAppointmentDate(ticket);
  if (appDate && appDate === todayWIB) return true;
  return isInstallerActiveCheckedInUnfinished(ticket);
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

