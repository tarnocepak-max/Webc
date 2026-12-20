import type {
  Ticket,
  DispatchApprovalHistoryEntry,
  ReopenHistoryEntry,
  UserRole
} from '../types/index.ts';
import {
  getTicketCanonicalApprovalStatus,
  getDispatchApprovalOutcomeLabel,
  normalizeDispatchWoAgentStatus,
  isTicketClosed
} from './woLifecycleService.ts';
import { getOperationalTodayDate, getTicketAppointmentDate, parseAppointmentDate } from './appointmentDateParser.ts';

export const MIN_REOPEN_REASON_LENGTH = 10;

export interface ReopenReasonValidationResult {
  valid: boolean;
  trimmed: string;
  error?: string;
}

export function validateReopenReason(rawReason: unknown): ReopenReasonValidationResult {
  const trimmed = typeof rawReason === 'string' ? rawReason.trim() : '';
  if (!trimmed) {
    return {
      valid: false,
      trimmed: '',
      error: 'Alasan pembukaan kembali ticket (Reason for Re-open) wajib diisi.'
    };
  }
  if (trimmed.length < MIN_REOPEN_REASON_LENGTH) {
    return {
      valid: false,
      trimmed,
      error: `Alasan Re-open minimal ${MIN_REOPEN_REASON_LENGTH} karakter (saat ini ${trimmed.length} karakter).`
    };
  }
  return { valid: true, trimmed };
}

export interface WibDayBounds {
  dateWIB: string;
  startIso: string;
  endIso: string;
  startMs: number;
  endMs: number;
  label: string;
}

/**
 * Computes exact UTC timestamps for a calendar day in Asia/Jakarta (WIB, fixed UTC+7):
 * [YYYY-MM-DD 00:00:00.000 WIB, YYYY-MM-DD 23:59:59.999 WIB]
 */
export function getWibDayBoundsIso(dateWib: string): WibDayBounds {
  const clean = /^\d{4}-\d{2}-\d{2}$/.test(String(dateWib || '').trim())
    ? String(dateWib).trim()
    : toWibDateOnly(new Date().toISOString()) || '1970-01-01';
  const startDate = new Date(`${clean}T00:00:00.000+07:00`);
  const endDate = new Date(`${clean}T23:59:59.999+07:00`);
  return {
    dateWIB: clean,
    startIso: startDate.toISOString(),
    endIso: endDate.toISOString(),
    startMs: startDate.getTime(),
    endMs: endDate.getTime(),
    label: '00:00:00 – 23:59:59 WIB'
  };
}

export function toWibDateOnly(isoStr?: string | null): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

export function isTimestampInWibDate(
  isoStr: string | null | undefined,
  targetDateWIB: string
): boolean {
  if (!isoStr || !targetDateWIB) return false;
  const parsed = new Date(isoStr);
  const ms = parsed.getTime();
  if (Number.isNaN(ms)) return false;
  const bounds = getWibDayBoundsIso(targetDateWIB);
  return ms >= bounds.startMs && ms <= bounds.endMs;
}

/**
 * Extracts chronological Dispatch Approval history (newest first), preserving legacy single-field approvals.
 */
export function getDispatchApprovalHistoryList(ticket: Ticket | null | undefined): DispatchApprovalHistoryEntry[] {
  if (!ticket) return [];

  const history: DispatchApprovalHistoryEntry[] = Array.isArray(ticket.approvalHistory)
    ? [...ticket.approvalHistory].filter(Boolean)
    : [];

  // Backfill from active ticket fields if approvalHistory is empty (legacy records)
  const isApprovedNow = getTicketCanonicalApprovalStatus(ticket) === 'APPROVED';
  if (
    history.length === 0 &&
    (isApprovedNow || Boolean(ticket.approvedAt) || Boolean(ticket.dispatchApprovalStatus))
  ) {
    const inferredAgent =
      normalizeDispatchWoAgentStatus(ticket.statusWOAgent) ||
      normalizeDispatchWoAgentStatus(ticket.dispatchApprovalStatus) ||
      'Done';
    history.push({
      id: `legacy_app_${ticket.id}`,
      timestamp: ticket.approvedAt || ticket.closedAt || ticket.updatedAt || ticket.createdAt,
      approvedBy: ticket.approvedBy || ticket.closedBy || 'Dispatch',
      approvedById: ticket.approvedById || ticket.closedById,
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus:
        ticket.dispatchApprovalStatus || getDispatchApprovalOutcomeLabel(inferredAgent),
      woAgentStatus: ticket.statusWOAgent || inferredAgent,
      ticketResult: ticket.ticketResult || 'Closed',
      approvalNotes: ticket.approvalNotes || ticket.closeNotes || '',
      reportStatusLabel: ticket.reportStatusLabel
    });
  }

  // Also backfill from reopenHistory previousApprovedAt if still empty (safety fallback)
  if (history.length === 0 && Array.isArray(ticket.reopenHistory) && ticket.reopenHistory.length > 0) {
    for (const r of ticket.reopenHistory) {
      if (r && (r.previousApprovedAt || r.previousApprovedBy || r.previousDispatchApprovalStatus)) {
        const inferredAgent =
          normalizeDispatchWoAgentStatus(r.previousWoAgentStatus) ||
          normalizeDispatchWoAgentStatus(r.previousDispatchApprovalStatus) ||
          'Done';
        history.push({
          id: `reopen_prev_app_${r.id}`,
          timestamp: r.previousApprovedAt || r.timestamp,
          approvedBy: r.previousApprovedBy || 'Dispatch',
          approvedById: (r as any).previousApprovedById || ticket.approvedById || ticket.closedById,
          approvalStatus: 'APPROVED',
          dispatchApprovalStatus:
            r.previousDispatchApprovalStatus || getDispatchApprovalOutcomeLabel(inferredAgent),
          woAgentStatus: r.previousWoAgentStatus || inferredAgent,
          ticketResult: r.previousTicketResult || 'Closed',
          approvalNotes: r.previousApprovalNotes || ''
        });
      }
    }
  }

  // Also recover from progressReports if an earlier version was approved
  if (history.length === 0 && Array.isArray(ticket.progressReports)) {
    const approvedReport = ticket.progressReports.find(
      p => p && String(p.approvalStatus || '').trim().toUpperCase() === 'APPROVED'
    );
    if (approvedReport) {
      const inferredAgent =
        normalizeDispatchWoAgentStatus((approvedReport as any).finalWoStatus) ||
        normalizeDispatchWoAgentStatus((approvedReport as any).dispatchApprovalStatus) ||
        'Done';
      history.push({
        id: `rep_app_${approvedReport.id}`,
        timestamp: approvedReport.approvedAt || approvedReport.timestamp,
        approvedBy: approvedReport.approvedBy || 'Dispatch',
        approvedById: approvedReport.approvedById,
        approvalStatus: 'APPROVED',
        dispatchApprovalStatus:
          (approvedReport as any).dispatchApprovalStatus || getDispatchApprovalOutcomeLabel(inferredAgent),
        woAgentStatus: (approvedReport as any).finalWoStatus || inferredAgent,
        ticketResult: (approvedReport as any).ticketResult || 'Closed',
        approvalNotes: approvedReport.approvalNotes || '',
        reportStatusLabel: approvedReport.reportStatusLabel || approvedReport.reportStatus
      });
    }
  }

  return history.sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );
}

export function getLatestDispatchApprovalRecord(
  ticket: Ticket | null | undefined
): DispatchApprovalHistoryEntry | null {
  const list = getDispatchApprovalHistoryList(ticket);
  return list.length > 0 ? list[0] : null;
}

/**
 * Extracts chronological Re-open history (newest first).
 */
export function getReopenHistoryList(ticket: Ticket | null | undefined): ReopenHistoryEntry[] {
  if (!ticket) return [];

  const list: ReopenHistoryEntry[] = Array.isArray(ticket.reopenHistory)
    ? [...ticket.reopenHistory].filter(Boolean)
    : [];

  if (list.length === 0 && (ticket.reopenedAt || (ticket.reopenReason && String(ticket.reopenReason).trim()))) {
    list.push({
      id: `legacy_reopen_${ticket.id}`,
      timestamp: ticket.reopenedAt || ticket.updatedAt || ticket.createdAt,
      performedBy: ticket.reopenedBy || ticket.updatedBy || 'Dispatch',
      performedById: ticket.reopenedById,
      reason: ticket.reopenReason || 'Ticket dibuka kembali',
      newApprovalStatus: ticket.approvalStatus,
      newWoAgentStatus: ticket.statusWOAgent,
      newTicketResult: ticket.ticketResult
    });
  }

  return list.sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );
}

/**
 * Strictly compares the approval's Dispatch account identity (`approvedById`)
 * against the logged-in user's stable account identifiers (never display name).
 */
export function matchesDispatchApproverIdentity(
  approval: DispatchApprovalHistoryEntry | null | undefined,
  actorIds: Array<string | undefined | null>
): boolean {
  if (!approval) return false;
  const approvedById = String(approval.approvedById || '').trim();
  if (!approvedById) return false;

  const validActorIds = new Set(
    actorIds
      .map(id => String(id || '').trim())
      .filter(Boolean)
  );
  if (validActorIds.size === 0) return false;
  return validActorIds.has(approvedById);
}

export interface EvaluateTicketMyRepublicOptions {
  todayWIB?: string;
  enforceTodayWIB?: boolean;
  actorUserId?: string;
  actorAuthUserId?: string;
  actorUserIds?: Array<string | undefined | null>;
  enforceActorScope?: boolean;
}

export interface TicketMyRepublicEvaluation {
  includeInTicketMyRepublic: boolean;
  hasDispatchApprovalData: boolean;
  isCurrentlyApproved: boolean;
  hasReopenHistory: boolean;
  isCurrentlyReopened: boolean;
  isEligibleForReopen: boolean;
  canActorReopen: boolean;
  ineligibleReason: string | null;
  latestApproval: DispatchApprovalHistoryEntry | null;
  latestTodayApproval: DispatchApprovalHistoryEntry | null;
  latestReopen: ReopenHistoryEntry | null;
  reopenCount: number;
  approvedOnTodayWIB: boolean;
  matchesActorDispatchScope: boolean;
}

export function evaluateTicketMyRepublicStatus(
  ticket: Ticket | null | undefined,
  actorRole?: UserRole | string,
  options: EvaluateTicketMyRepublicOptions = {}
): TicketMyRepublicEvaluation {
  if (!ticket || ticket.isDeleted || ticket.isArchived) {
    return {
      includeInTicketMyRepublic: false,
      hasDispatchApprovalData: false,
      isCurrentlyApproved: false,
      hasReopenHistory: false,
      isCurrentlyReopened: false,
      isEligibleForReopen: false,
      canActorReopen: false,
      ineligibleReason: 'Ticket tidak tersedia atau telah diarsipkan.',
      latestApproval: null,
      latestTodayApproval: null,
      latestReopen: null,
      reopenCount: 0,
      approvedOnTodayWIB: false,
      matchesActorDispatchScope: false
    };
  }

  const canonicalApproval = getTicketCanonicalApprovalStatus(ticket);
  const ticketResultLower = String(ticket.ticketResult || '').trim().toLowerCase();
  const isCurrentlyApproved = canonicalApproval === 'APPROVED' && ticketResultLower !== 'open';

  const approvalList = getDispatchApprovalHistoryList(ticket);
  const reopenList = getReopenHistoryList(ticket);
  const latestApproval = approvalList[0] || null;
  const latestReopen = reopenList[0] || null;
  const hasDispatchApprovalData = Boolean(latestApproval);
  const hasReopenHistory = reopenList.length > 0;
  const isCurrentlyReopened = !isCurrentlyApproved && hasReopenHistory;

  const targetTodayWIB = String(options.todayWIB || '').trim();
  const latestTodayApproval = targetTodayWIB
    ? approvalList.find(a => isTimestampInWibDate(a.timestamp, targetTodayWIB)) || null
    : null;
  const approvedOnTodayWIB = Boolean(latestTodayApproval);

  const actorIds = [
    options.actorUserId,
    options.actorAuthUserId,
    ...(Array.isArray(options.actorUserIds) ? options.actorUserIds : [])
  ].filter((v): v is string => Boolean(v && String(v).trim()));

  const isDispatchRole = actorRole === 'dispatch';
  const isSuperAdminRole = actorRole === 'super_admin';
  const shouldEnforceToday = Boolean(options.enforceTodayWIB && targetTodayWIB);
  const shouldEnforceActorScope =
    isDispatchRole && Boolean(options.enforceActorScope || actorIds.length > 0);

  const activeApprovalForScope = shouldEnforceToday ? latestTodayApproval : latestApproval;
  const matchesActorDispatchScope = isSuperAdminRole
    ? true
    : isDispatchRole
    ? shouldEnforceActorScope
      ? matchesDispatchApproverIdentity(activeApprovalForScope, actorIds)
      : true
    : true;

  let includeInTicketMyRepublic = isCurrentlyApproved || hasReopenHistory;

  if (shouldEnforceToday) {
    // Only include WOs with actual Dispatch approval/verification timestamp today (WIB)
    includeInTicketMyRepublic = includeInTicketMyRepublic && approvedOnTodayWIB;
  }

  if (shouldEnforceActorScope) {
    includeInTicketMyRepublic = includeInTicketMyRepublic && matchesActorDispatchScope;
  }

  const isEligibleForReopen = isCurrentlyApproved;
  const isAuthorizedActor = isDispatchRole || isSuperAdminRole;
  const canActorReopen = isEligibleForReopen && isAuthorizedActor;

  let ineligibleReason: string | null = null;
  if (isCurrentlyReopened) {
    ineligibleReason = 'Ticket sudah dibuka kembali (Re-opened) dan sedang aktif di proses operasional.';
  } else if (!isEligibleForReopen) {
    ineligibleReason = 'Ticket belum berstatus Approved Dispatch.';
  } else if (!isAuthorizedActor) {
    ineligibleReason = 'Hanya role Dispatch atau Super Admin yang dapat melakukan Re-open Ticket.';
  }

  return {
    includeInTicketMyRepublic,
    hasDispatchApprovalData,
    isCurrentlyApproved,
    hasReopenHistory,
    isCurrentlyReopened,
    isEligibleForReopen,
    canActorReopen,
    ineligibleReason,
    latestApproval: activeApprovalForScope || latestApproval,
    latestTodayApproval,
    latestReopen,
    reopenCount: Math.max(reopenList.length, Number(ticket.reopenCount || 0)),
    approvedOnTodayWIB,
    matchesActorDispatchScope
  };
}

/**
 * Antrean Verifikasi QC strictly excludes APPROVED and Closed tickets.
 * Approved tickets move immediately to Ticket MyRepublic and only return if legitimately Re-opened.
 */
export function isEligibleForVerificationQueue(ticket: Ticket | null | undefined): boolean {
  if (!ticket || ticket.isDeleted || ticket.isArchived) return false;
  if (getTicketCanonicalApprovalStatus(ticket) === 'APPROVED') return false;
  if (isTicketClosed(ticket)) return false;
  return true;
}

export interface TicketMyRepublicSummary {
  totalInCenter: number;
  totalApproved: number;
  totalEligibleForReopen: number;
  totalAlreadyReopened: number;
  approvedTodayWIB: number;
  reopenedTodayWIB: number;
  approvedDone: number;
  approvedPending: number;
  approvedReschedule: number;
  approvedCancel: number;
}

export function computeTicketMyRepublicSummary(
  tickets: Ticket[],
  todayWIB: string,
  actorRole?: UserRole | string,
  options: EvaluateTicketMyRepublicOptions = {}
): TicketMyRepublicSummary {
  let totalInCenter = 0;
  let totalApproved = 0;
  let totalEligibleForReopen = 0;
  let totalAlreadyReopened = 0;
  let approvedTodayWIB = 0;
  let reopenedTodayWIB = 0;
  let approvedDone = 0;
  let approvedPending = 0;
  let approvedReschedule = 0;
  let approvedCancel = 0;

  const evalOptions: EvaluateTicketMyRepublicOptions = {
    ...options,
    todayWIB: options.todayWIB || todayWIB
  };

  for (const t of tickets || []) {
    const evalState = evaluateTicketMyRepublicStatus(t, actorRole, evalOptions);
    if (!evalState.includeInTicketMyRepublic) continue;

    totalInCenter++;
    if (evalState.isCurrentlyApproved) {
      totalApproved++;
      const outcome =
        normalizeDispatchWoAgentStatus(evalState.latestApproval?.woAgentStatus) ||
        normalizeDispatchWoAgentStatus(evalState.latestApproval?.dispatchApprovalStatus) ||
        normalizeDispatchWoAgentStatus(t.statusWOAgent) ||
        normalizeDispatchWoAgentStatus(t.dispatchApprovalStatus) ||
        'Done';
      if (outcome === 'Done') approvedDone++;
      else if (outcome === 'Pending') approvedPending++;
      else if (outcome === 'Reschedule') approvedReschedule++;
      else if (outcome === 'Cancel') approvedCancel++;
    }
    if (evalState.isEligibleForReopen) totalEligibleForReopen++;
    if (evalState.hasReopenHistory) totalAlreadyReopened++;

    if (evalState.latestApproval?.timestamp && isTimestampInWibDate(evalState.latestApproval.timestamp, todayWIB)) {
      approvedTodayWIB++;
    }
    if (evalState.latestReopen?.timestamp && isTimestampInWibDate(evalState.latestReopen.timestamp, todayWIB)) {
      reopenedTodayWIB++;
    }
  }

  return {
    totalInCenter,
    totalApproved,
    totalEligibleForReopen,
    totalAlreadyReopened,
    approvedTodayWIB,
    reopenedTodayWIB,
    approvedDone,
    approvedPending,
    approvedReschedule,
    approvedCancel
  };
}

export function getTicketMyRepublicAppointmentDate(ticket: Ticket): string {
  return getTicketAppointmentDate(ticket) || '';
}

function cleanDisplayText(value: unknown): string {
  if (value === undefined || value === null) return '';
  const str = String(value).trim();
  if (!str || str === '-' || str === 'null' || str === 'undefined') return '';
  return str;
}

export function getTicketReportInstallerLabel(ticket: Ticket): string {
  const latestReport = Array.isArray(ticket.progressReports) ? ticket.progressReports[0] : undefined;
  return (
    cleanDisplayText(
      ticket.reportStatusLabel ||
        latestReport?.reportStatusLabel ||
        latestReport?.reportStatus ||
        ticket.technicalReport?.workResult ||
        ticket.statusWOInstaller
    ) || '-'
  );
}

export function getTicketRemarksInstallerText(ticket: Ticket): string {
  const latestReport = Array.isArray(ticket.progressReports) ? ticket.progressReports[0] : undefined;
  return (
    cleanDisplayText(
      ticket.remarksWOInstaller ||
        latestReport?.remarksReport ||
        ticket.technicalReport?.additionalNotes ||
        ticket.technicalReport?.technicalDescription
    ) || '-'
  );
}

export function getTicketRemarksDispatchText(
  ticket: Ticket,
  latestApproval?: DispatchApprovalHistoryEntry | null
): string {
  return (
    cleanDisplayText(
      latestApproval?.approvalNotes ||
        ticket.approvalNotes ||
        ticket.remarksAgent ||
        ticket.closeNotes
    ) || '-'
  );
}

export function getTicketCustomerAddressText(ticket: Ticket): string {
  return (
    cleanDisplayText(ticket.streetName || ticket.address || ticket.streetAlternatif) || '-'
  );
}

export type TicketMyRepublicSortKey =
  | 'approvalDate'
  | 'woNumber'
  | 'customerName'
  | 'appointmentDate'
  | 'contractor'
  | 'area'
  | 'picDispatch';

export interface TicketMyRepublicDailyQueryParams {
  search?: string;
  sortBy?: TicketMyRepublicSortKey | string;
  sortDir?: 'asc' | 'desc' | string;
  page?: number;
  limit?: number | 'ALL' | string;
}

export interface TicketMyRepublicDailyMonitoringResult {
  tickets: Ticket[];
  total: number;
  totalAuthorizedToday: number;
  page: number;
  limit: number | 'ALL';
  totalPages: number;
  summary: TicketMyRepublicSummary;
  operationalDateWIB: string;
  wibRange: {
    startIso: string;
    endIso: string;
    label: string;
  };
  roleScope: 'ALL_DISPATCH' | 'PERSONAL_DISPATCH';
}

/**
 * Authoritative daily Ticket MyRepublic filter, deduplicator, KPI summary builder, sorter, and paginator.
 * Used identically on the Express backend (source of truth) and in unit tests.
 */
export function buildTicketMyRepublicDailyMonitoringPayload(
  rawTickets: Ticket[],
  actor: { role: UserRole | string; id: string; authUserId?: string; firebaseUid?: string },
  todayWIB: string,
  query: TicketMyRepublicDailyQueryParams = {}
): TicketMyRepublicDailyMonitoringResult {
  const bounds = getWibDayBoundsIso(todayWIB);
  const evalOptions: EvaluateTicketMyRepublicOptions = {
    todayWIB,
    enforceTodayWIB: true,
    actorUserId: actor.id,
    actorAuthUserId: actor.authUserId || actor.firebaseUid,
    enforceActorScope: actor.role === 'dispatch'
  };

  // Deduplicate by ticket.id / woNumber while filtering strictly to today's WIB approvals within role scope
  const deduped = new Map<string, { ticket: Ticket; evalState: TicketMyRepublicEvaluation }>();
  for (const ticket of rawTickets || []) {
    if (!ticket || !ticket.id) continue;
    const evalState = evaluateTicketMyRepublicStatus(ticket, actor.role, evalOptions);
    if (!evalState.includeInTicketMyRepublic) continue;

    const dedupeKey = String(ticket.id || ticket.woNumber).trim();
    if (!deduped.has(dedupeKey)) {
      deduped.set(dedupeKey, { ticket, evalState });
    }
  }

  const authorizedItems = Array.from(deduped.values());
  const authorizedTickets = authorizedItems.map(item => item.ticket);
  const summary = computeTicketMyRepublicSummary(authorizedTickets, todayWIB, actor.role, evalOptions);

  const q = String(query.search || '').trim().toLowerCase();
  const filteredItems = q
    ? authorizedItems.filter(({ ticket, evalState }) => {
        const fields = [
          ticket.woNumber,
          ticket.idCustomer,
          ticket.customerId,
          ticket.customerName,
          ticket.streetName,
          ticket.address,
          ticket.area,
          ticket.city,
          ticket.clusterName,
          ticket.contactorName,
          ticket.contractorName,
          ticket.installerName,
          evalState.latestApproval?.approvedBy,
          ticket.approvedBy,
          getTicketReportInstallerLabel(ticket),
          getTicketRemarksInstallerText(ticket),
          getTicketRemarksDispatchText(ticket, evalState.latestApproval),
          ticket.statusWOAgent
        ];
        return fields.some(val => String(val || '').toLowerCase().includes(q));
      })
    : authorizedItems;

  const validSortKeys: TicketMyRepublicSortKey[] = [
    'approvalDate',
    'woNumber',
    'customerName',
    'appointmentDate',
    'contractor',
    'area',
    'picDispatch'
  ];
  const sortBy: TicketMyRepublicSortKey = validSortKeys.includes(query.sortBy as TicketMyRepublicSortKey)
    ? (query.sortBy as TicketMyRepublicSortKey)
    : 'approvalDate';
  const sortDir: 'asc' | 'desc' =
    String(query.sortDir || '').toLowerCase() === 'asc' ? 'asc' : 'desc';
  const dirMultiplier = sortDir === 'asc' ? 1 : -1;

  const sortedItems = [...filteredItems].sort((a, b) => {
    switch (sortBy) {
      case 'woNumber':
        return String(a.ticket.woNumber || '').localeCompare(String(b.ticket.woNumber || '')) * dirMultiplier;
      case 'customerName':
        return String(a.ticket.customerName || '').localeCompare(String(b.ticket.customerName || '')) * dirMultiplier;
      case 'appointmentDate':
        return (
          (getTicketAppointmentDate(a.ticket) || '').localeCompare(
            getTicketAppointmentDate(b.ticket) || ''
          ) * dirMultiplier
        );
      case 'contractor':
        return (
          String(a.ticket.contactorName || a.ticket.contractorName || '').localeCompare(
            String(b.ticket.contactorName || b.ticket.contractorName || '')
          ) * dirMultiplier
        );
      case 'area':
        return (
          String(a.ticket.area || a.ticket.city || '').localeCompare(
            String(b.ticket.area || b.ticket.city || '')
          ) * dirMultiplier
        );
      case 'picDispatch':
        return (
          String(a.evalState.latestApproval?.approvedBy || a.ticket.approvedBy || '').localeCompare(
            String(b.evalState.latestApproval?.approvedBy || b.ticket.approvedBy || '')
          ) * dirMultiplier
        );
      case 'approvalDate':
      default: {
        const aMs = new Date(a.evalState.latestApproval?.timestamp || a.ticket.approvedAt || a.ticket.updatedAt || 0).getTime() || 0;
        const bMs = new Date(b.evalState.latestApproval?.timestamp || b.ticket.approvedAt || b.ticket.updatedAt || 0).getTime() || 0;
        const diff = (aMs - bMs) * dirMultiplier;
        if (diff !== 0) return diff;
        return String(a.ticket.woNumber || '').localeCompare(String(b.ticket.woNumber || ''));
      }
    }
  });

  const isAllLimit = String(query.limit || '').trim().toUpperCase() === 'ALL';
  const numericLimit = isAllLimit
    ? Math.max(1, sortedItems.length)
    : Math.min(500, Math.max(1, Number(query.limit || 25) || 25));
  const total = sortedItems.length;
  const totalPages = isAllLimit ? 1 : Math.max(1, Math.ceil(total / numericLimit));
  const requestedPage = Math.max(1, Number(query.page || 1) || 1);
  const safePage = Math.min(requestedPage, totalPages);

  const pagedTickets = isAllLimit
    ? sortedItems.map(item => item.ticket)
    : sortedItems
        .slice((safePage - 1) * numericLimit, safePage * numericLimit)
        .map(item => item.ticket);

  return {
    tickets: pagedTickets,
    total,
    totalAuthorizedToday: authorizedTickets.length,
    page: safePage,
    limit: isAllLimit ? 'ALL' : numericLimit,
    totalPages,
    summary,
    operationalDateWIB: todayWIB,
    wibRange: {
      startIso: bounds.startIso,
      endIso: bounds.endIso,
      label: bounds.label
    },
    roleScope: actor.role === 'super_admin' ? 'ALL_DISPATCH' : 'PERSONAL_DISPATCH'
  };
}

// =============================================================================
// TICKET MYREPUBLIC — WO ASSIGNED TAB HELPERS (12-Column Operational View)
// =============================================================================

const UNASSIGNED_PLACEHOLDER_VALUES = new Set([
  '-',
  'null',
  'undefined',
  'unassigned',
  'belum assign',
  'belum ditentukan',
  'none',
  'n/a',
  'na'
]);

export function cleanMeaningfulField(value: unknown): string {
  if (value === undefined || value === null) return '';
  const str = String(value).trim();
  if (!str || UNASSIGNED_PLACEHOLDER_VALUES.has(str.toLowerCase())) return '';
  return str;
}

/**
 * Determines whether an active Work Order has an actual technician/installer assignment.
 * Excludes deleted, archived, and Unassigned WOs without inventing new assignment statuses.
 */
export function isTicketAssignedToTechnician(ticket: Ticket | null | undefined): boolean {
  if (!ticket || ticket.isDeleted || ticket.isArchived) return false;

  const installerStatusLower = String(ticket.statusWOInstaller || '').trim().toLowerCase();
  if (installerStatusLower === 'unassigned' || installerStatusLower === 'belum assign') {
    return false;
  }

  const anyTicket = ticket as any;
  const hasInstallerId = Boolean(
    cleanMeaningfulField(ticket.installerId) ||
      cleanMeaningfulField(anyTicket.installerUserId) ||
      cleanMeaningfulField(ticket.installerUid) ||
      cleanMeaningfulField(ticket.assignedToUid) ||
      cleanMeaningfulField(anyTicket.assignedToId)
  );
  const hasTechnicianName = Boolean(
    cleanMeaningfulField(ticket.installerName) ||
      cleanMeaningfulField(ticket.assignedTo)
  );

  return hasInstallerId || hasTechnicianName;
}

export function getTicketAssignedTechnicianName(ticket: Ticket): string {
  const anyTicket = ticket as any;
  return (
    cleanMeaningfulField(ticket.installerName) ||
    cleanMeaningfulField(ticket.assignedTo) ||
    cleanMeaningfulField(ticket.installerId) ||
    cleanMeaningfulField(anyTicket.installerUserId) ||
    cleanMeaningfulField(ticket.installerUid) ||
    '-'
  );
}

export function getTicketContractorDisplay(ticket: Ticket): string {
  return (
    cleanDisplayText(ticket.contractorName || ticket.contactorName || ticket.vendorName) || '-'
  );
}

export function getTicketAreaDisplay(ticket: Ticket): string {
  return cleanDisplayText(ticket.area || ticket.city) || '-';
}

export function getTicketClusterDisplay(ticket: Ticket): string {
  const anyTicket = ticket as any;
  return cleanDisplayText(ticket.clusterName || anyTicket.cluster) || '-';
}

function normalizeWibDateCandidate(raw: unknown): string {
  const clean = cleanDisplayText(raw);
  if (!clean) return '';
  const parsed = parseAppointmentDate(clean);
  if (parsed.isValid && parsed.date) return parsed.date;
  // Never coerce invalid pure calendar strings (e.g. 2026-02-30) via JS Date rollover;
  // only fall back to toWibDateOnly for genuine timestamp strings with time/timezone markers.
  if (!parsed.isValid && !clean.includes(':') && !/gmt|utc/i.test(clean)) {
    return '';
  }
  return toWibDateOnly(clean);
}

export function getTicketCreatedWoDateWIB(ticket: Ticket): string {
  if (!ticket || typeof ticket !== 'object') return '';
  const anyTicket = ticket as any;
  const candidates = [
    anyTicket.tanggalWo,
    ticket.ticketDate,
    ticket.date,
    ticket.dateUpload,
    ticket.createdAt
  ];

  for (const candidate of candidates) {
    const normalized = normalizeWibDateCandidate(candidate);
    if (normalized) return normalized;
  }

  return '';
}

/**
 * Evaluates strictly whether a Ticket's actual Tanggal WO matches today's calendar date
 * in Asia/Jakarta (WIB). Never falls back to appointmentDate.
 * Returns false for yesterday, tomorrow, empty, or invalid dates.
 */
export function isTanggalWoTodayWIB(
  tanggalWoOrTicket: unknown,
  referenceTodayWIB?: string
): boolean {
  if (tanggalWoOrTicket === null || tanggalWoOrTicket === undefined || tanggalWoOrTicket === '') {
    return false;
  }

  const normalizedTanggalWo =
    typeof tanggalWoOrTicket === 'object'
      ? getTicketCreatedWoDateWIB(tanggalWoOrTicket as Ticket)
      : normalizeWibDateCandidate(tanggalWoOrTicket);

  if (!normalizedTanggalWo || !/^\d{4}-\d{2}-\d{2}$/.test(normalizedTanggalWo)) {
    return false;
  }

  const todayWib = getOperationalTodayDate(referenceTodayWIB);
  return normalizedTanggalWo === todayWib;
}

export function getTicketStatusWoDisplay(ticket: Ticket): string {
  return (
    cleanDisplayText(ticket.statusWOAgent) ||
    cleanDisplayText(ticket.statusWOInstaller) ||
    'Assigned'
  );
}

export function getTicketApprovalVerificationLabel(ticket: Ticket): string {
  const dispatchApproval = cleanDisplayText(ticket.dispatchApprovalStatus);
  if (dispatchApproval && dispatchApproval.toUpperCase() !== 'NONE') {
    return dispatchApproval;
  }
  const approval = cleanDisplayText(ticket.approvalStatus);
  if (approval && approval.toUpperCase() !== 'NONE') {
    return approval;
  }
  const reportLabel = cleanDisplayText(ticket.reportStatusLabel);
  if (reportLabel && reportLabel.toUpperCase() !== 'NONE') {
    return reportLabel;
  }
  return 'Belum Verifikasi';
}

/**
 * Resolves the WO Assigned pool strictly within authorized Superadmin / Dispatch role scope.
 */
export function scopeWoAssignedPool(
  allTickets: Ticket[],
  scopedTickets: Ticket[],
  actorRole?: UserRole | string
): Ticket[] {
  if (actorRole !== 'super_admin' && actorRole !== 'dispatch') {
    return [];
  }

  const source =
    actorRole === 'super_admin'
      ? (Array.isArray(allTickets) && allTickets.length > 0 ? allTickets : scopedTickets)
      : (Array.isArray(scopedTickets) && scopedTickets.length > 0 ? scopedTickets : allTickets);

  const deduped = new Map<string, Ticket>();
  for (const ticket of source || []) {
    if (!isTicketAssignedToTechnician(ticket)) continue;
    const key = String(ticket.id || ticket.woNumber || '').trim();
    if (!key || deduped.has(key)) continue;
    deduped.set(key, ticket);
  }

  return Array.from(deduped.values());
}

/**
 * Single Source of Truth aggregate counter for Ticket MyRepublic ("WO Assigned Aggregate Count").
 * Counts unique active WOs assigned to a technician/installer within Superadmin/Dispatch RBAC scope.
 */
export function countTicketMyRepublicWoAssigned(
  allTickets: Ticket[],
  scopedTickets: Ticket[],
  actorRole?: UserRole | string
): number {
  return scopeWoAssignedPool(allTickets, scopedTickets, actorRole).length;
}

function parseValidAssignmentTimestamp(
  raw: unknown
): { iso: string; ms: number; dateWIB: string } | null {
  const clean = cleanDisplayText(raw);
  if (!clean) return null;

  // Guard against JS Date rollover on invalid calendar prefixes (e.g. 2026-02-30 or 2026-02-30T10:00:00Z)
  const isoDatePrefix = clean.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s]|$)/);
  if (isoDatePrefix && !parseAppointmentDate(isoDatePrefix[1]).isValid) {
    return null;
  }

  const parsedDate = parseAppointmentDate(clean);
  if (parsedDate.isValid && parsedDate.date) {
    const hasTimeOrTz =
      clean.includes(':') ||
      /t\d{2}/i.test(clean) ||
      /gmt|utc|z$/i.test(clean) ||
      /[+-]\d{2}:?\d{2}$/.test(clean);
    if (hasTimeOrTz) {
      const dt = new Date(clean);
      if (Number.isNaN(dt.getTime())) return null;
      const dateWIB = toWibDateOnly(dt.toISOString());
      if (!dateWIB || !/^\d{4}-\d{2}-\d{2}$/.test(dateWIB)) return null;
      return { iso: dt.toISOString(), ms: dt.getTime(), dateWIB };
    }
    const dt = new Date(`${parsedDate.date}T00:00:00.000+07:00`);
    if (Number.isNaN(dt.getTime())) return null;
    return { iso: clean, ms: dt.getTime(), dateWIB: parsedDate.date };
  }

  if (!clean.includes(':') && !/gmt|utc/i.test(clean)) {
    return null;
  }
  const dt = new Date(clean);
  if (Number.isNaN(dt.getTime())) return null;
  const dateWIB = toWibDateOnly(dt.toISOString());
  if (!dateWIB || !/^\d{4}-\d{2}-\d{2}$/.test(dateWIB)) return null;
  return { iso: dt.toISOString(), ms: dt.getTime(), dateWIB };
}

/**
 * Extracts the latest valid technician assignment timestamp from verified work_orders columns:
 * reassignedAt (`reassigned_at`), assignedAt (`assigned_at`), or dateAssignTechnician (`date_assign_technician`).
 * Strictly NEVER falls back to Tanggal WO, appointmentDate, dateUpload, createdAt, or updatedAt.
 */
export function getTicketLatestAssignmentTimestamp(ticket: Ticket | null | undefined): string {
  if (!ticket || typeof ticket !== 'object') return '';
  const candidates = [ticket.reassignedAt, ticket.assignedAt, ticket.dateAssignTechnician];

  let latest: { iso: string; ms: number; dateWIB: string } | null = null;
  for (const candidate of candidates) {
    const parsed = parseValidAssignmentTimestamp(candidate);
    if (!parsed) continue;
    if (!latest || parsed.ms > latest.ms) {
      latest = parsed;
    }
  }

  return latest ? latest.iso : '';
}

/**
 * Evaluates strictly whether an active assigned WO has a verified assignment event
 * occurring on today's calendar date in Asia/Jakarta (WIB).
 * Never uses Tanggal WO, appointmentDate, createdAt, or updatedAt as a fallback.
 */
export function isTicketAssignedTodayWIB(
  ticket: Ticket | null | undefined,
  referenceTodayWIB?: string
): boolean {
  if (!isTicketAssignedToTechnician(ticket)) return false;
  const latestIso = getTicketLatestAssignmentTimestamp(ticket);
  if (!latestIso) return false;
  const parsed = parseValidAssignmentTimestamp(latestIso);
  if (!parsed) return false;
  const todayWib = getOperationalTodayDate(referenceTodayWIB);
  return parsed.dateWIB === todayWib;
}

/**
 * Counts unique active WOs assigned on the current Asia/Jakarta (WIB) operational date
 * within Superadmin/Dispatch RBAC scope. Deduplicates by WO identity via scopeWoAssignedPool.
 */
export function countTicketMyRepublicWoAssignedToday(
  allTickets: Ticket[],
  scopedTickets: Ticket[],
  actorRole?: UserRole | string,
  referenceTodayWIB?: string
): number {
  const pool = scopeWoAssignedPool(allTickets, scopedTickets, actorRole);
  if (pool.length === 0) return 0;
  const todayWib = getOperationalTodayDate(referenceTodayWIB);
  let count = 0;
  for (const ticket of pool) {
    if (isTicketAssignedTodayWIB(ticket, todayWib)) {
      count++;
    }
  }
  return count;
}

export type WoAssignedSortKey =
  | 'woNumber'
  | 'tanggalWo'
  | 'idCustomer'
  | 'customerName'
  | 'contractorName'
  | 'area'
  | 'cluster'
  | 'installer'
  | 'appointmentDate'
  | 'slotTime'
  | 'statusWo'
  | 'statusApproval';

export type WoAssignedSortDirection = 'asc' | 'desc';

export interface WoAssignedFilterState {
  searchQuery: string;
  area: string;
  contractor: string;
  cluster: string;
  installer: string;
  tanggalWoFrom: string;
  tanggalWoTo: string;
  // Optional legacy single-date field kept for backward compatibility
  tanggalWo?: string;
}

export interface WoAssignedDateRangeValidationResult {
  valid: boolean;
  from: string;
  to: string;
  error?: string;
}

/**
 * Validates and normalizes an optional inclusive date range [from, to].
 * Empty bounds are valid ("Semua Tanggal"). Rejects malformed dates or when to < from.
 */
export function validateWoAssignedDateRange(
  fromInput?: string | null,
  toInput?: string | null,
  fieldLabel = 'Tanggal'
): WoAssignedDateRangeValidationResult {
  const rawFrom = String(fromInput || '').trim();
  const rawTo = String(toInput || '').trim();

  let normalizedFrom = '';
  if (rawFrom) {
    const parsedFrom = parseAppointmentDate(rawFrom);
    if (!parsedFrom.isValid || !parsedFrom.date) {
      return {
        valid: false,
        from: '',
        to: '',
        error: `Format ${fieldLabel} mulai "${rawFrom}" tidak valid.`
      };
    }
    normalizedFrom = parsedFrom.date;
  }

  let normalizedTo = '';
  if (rawTo) {
    const parsedTo = parseAppointmentDate(rawTo);
    if (!parsedTo.isValid || !parsedTo.date) {
      return {
        valid: false,
        from: normalizedFrom,
        to: '',
        error: `Format ${fieldLabel} akhir "${rawTo}" tidak valid.`
      };
    }
    normalizedTo = parsedTo.date;
  }

  if (normalizedFrom && normalizedTo && normalizedTo < normalizedFrom) {
    return {
      valid: false,
      from: normalizedFrom,
      to: normalizedTo,
      error: `${fieldLabel} akhir tidak boleh lebih kecil daripada ${fieldLabel} mulai.`
    };
  }

  return {
    valid: true,
    from: normalizedFrom,
    to: normalizedTo
  };
}

export interface WoAssignedRowItem {
  ticket: Ticket;
  woNumber: string;
  tanggalWo: string;
  idCustomer: string;
  customerName: string;
  contractorName: string;
  area: string;
  cluster: string;
  installer: string;
  appointmentDate: string;
  slotTime: string;
  statusWo: string;
  statusApproval: string;
}

export function toWoAssignedRow(ticket: Ticket): WoAssignedRowItem {
  return {
    ticket,
    woNumber: cleanDisplayText(ticket.woNumber || ticket.workOrderNumber) || '-',
    tanggalWo: getTicketCreatedWoDateWIB(ticket),
    idCustomer: cleanDisplayText(ticket.idCustomer || ticket.customerId) || '-',
    customerName: cleanDisplayText(ticket.customerName || ticket.endUserName) || '-',
    contractorName: getTicketContractorDisplay(ticket),
    area: getTicketAreaDisplay(ticket),
    cluster: getTicketClusterDisplay(ticket),
    installer: getTicketAssignedTechnicianName(ticket),
    appointmentDate: getTicketAppointmentDate(ticket) || '',
    slotTime: cleanDisplayText(ticket.slotTime) || '-',
    statusWo: getTicketStatusWoDisplay(ticket),
    statusApproval: getTicketApprovalVerificationLabel(ticket)
  };
}

export function filterAndSortWoAssignedTickets(
  pool: Ticket[],
  filters: WoAssignedFilterState,
  sortBy: WoAssignedSortKey = 'appointmentDate',
  sortDir: WoAssignedSortDirection = 'desc'
): WoAssignedRowItem[] {
  const q = String(filters.searchQuery || '').trim().toLowerCase();
  const areaFilter = String(filters.area || 'ALL').trim().toLowerCase();
  const contractorFilter = String(filters.contractor || 'ALL').trim().toLowerCase();
  const clusterFilter = String(filters.cluster || 'ALL').trim().toLowerCase();
  const installerFilter = String(filters.installer || 'ALL').trim().toLowerCase();

  const rawWoFrom = String(filters.tanggalWoFrom || filters.tanggalWo || '').trim();
  const rawWoTo = String(filters.tanggalWoTo || filters.tanggalWo || '').trim();
  const woRange = validateWoAssignedDateRange(rawWoFrom, rawWoTo, 'Tanggal WO');
  if (!woRange.valid) {
    return [];
  }

  const hasWoRange = Boolean(woRange.from || woRange.to);

  const rows: WoAssignedRowItem[] = [];
  for (const ticket of pool || []) {
    if (!isTicketAssignedToTechnician(ticket)) continue;
    const row = toWoAssignedRow(ticket);

    if (q) {
      const matchesSearch =
        row.woNumber.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q) ||
        row.idCustomer.toLowerCase().includes(q) ||
        String(ticket.customerId || '').toLowerCase().includes(q);
      if (!matchesSearch) continue;
    }

    if (areaFilter && areaFilter !== 'all' && row.area.toLowerCase() !== areaFilter) {
      continue;
    }
    if (
      contractorFilter &&
      contractorFilter !== 'all' &&
      row.contractorName.toLowerCase() !== contractorFilter
    ) {
      continue;
    }
    if (clusterFilter && clusterFilter !== 'all' && row.cluster.toLowerCase() !== clusterFilter) {
      continue;
    }
    if (
      installerFilter &&
      installerFilter !== 'all' &&
      row.installer.toLowerCase() !== installerFilter
    ) {
      continue;
    }

    if (hasWoRange) {
      if (!row.tanggalWo) continue;
      if (woRange.from && row.tanggalWo < woRange.from) continue;
      if (woRange.to && row.tanggalWo > woRange.to) continue;
    }

    rows.push(row);
  }

  const multiplier = sortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const valA = String(a[sortBy] || '');
    const valB = String(b[sortBy] || '');
    const cmp = valA.localeCompare(valB, 'id', { numeric: true, sensitivity: 'base' });
    if (cmp !== 0) return cmp * multiplier;
    return a.woNumber.localeCompare(b.woNumber, 'id', { numeric: true });
  });

  return rows;
}

export interface TicketMyRepublicWoAssignedQueryParams {
  search?: string;
  area?: string;
  contractor?: string;
  cluster?: string;
  installer?: string;
  tanggalWo?: string;
  tanggalWoFrom?: string;
  tanggalWoTo?: string;
  sortBy?: WoAssignedSortKey | string;
  sortDir?: WoAssignedSortDirection | string;
  page?: number;
  limit?: number | 'ALL' | string;
}

export interface TicketMyRepublicWoAssignedResult {
  tickets: Ticket[];
  total: number;
  totalAssigned: number;
  totalAssignedToday: number;
  page: number;
  limit: number | 'ALL';
  totalPages: number;
  facets: {
    areas: string[];
    contractors: string[];
    clusters: string[];
    installers: string[];
  };
  roleScope: 'ALL_ASSIGNED';
}

const VALID_WO_ASSIGNED_SORT_KEYS: WoAssignedSortKey[] = [
  'woNumber',
  'tanggalWo',
  'idCustomer',
  'customerName',
  'contractorName',
  'area',
  'cluster',
  'installer',
  'appointmentDate',
  'slotTime',
  'statusWo',
  'statusApproval'
];

/**
 * Authoritative server/client payload builder for Ticket MyRepublic -> WO Assigned tab.
 * Strictly excludes Unassigned/deleted/archived WOs, restricts to Superadmin/Dispatch,
 * builds dynamic dependent facet dropdown options (Area -> Contractor -> Cluster -> Installer),
 * applies 6 combined filters (including inclusive Tanggal WO & Appointment Date ranges) + search + 12-column sort, and paginates.
 */
export function buildTicketMyRepublicWoAssignedPayload(
  rawTickets: Ticket[],
  actor: { role: UserRole | string; id?: string },
  query: TicketMyRepublicWoAssignedQueryParams = {},
  referenceTodayWIB?: string
): TicketMyRepublicWoAssignedResult {
  const pool = scopeWoAssignedPool(rawTickets, rawTickets, actor.role);
  const operationalDateWIB = getOperationalTodayDate(referenceTodayWIB);
  const totalAssignedToday = pool.reduce(
    (acc, ticket) => acc + (isTicketAssignedTodayWIB(ticket, operationalDateWIB) ? 1 : 0),
    0
  );

  const selectedArea = String(query.area || 'ALL').trim();
  const selectedContractor = String(query.contractor || 'ALL').trim();
  const selectedCluster = String(query.cluster || 'ALL').trim();

  const selectedAreaLower = selectedArea.toLowerCase();
  const selectedContractorLower = selectedContractor.toLowerCase();
  const selectedClusterLower = selectedCluster.toLowerCase();

  const areaSet = new Set<string>();
  const contractorSet = new Set<string>();
  const clusterSet = new Set<string>();
  const installerSet = new Set<string>();

  for (const ticket of pool) {
    const row = toWoAssignedRow(ticket);
    if (row.area !== '-') areaSet.add(row.area);

    const matchesArea =
      !selectedAreaLower || selectedAreaLower === 'all' || row.area.toLowerCase() === selectedAreaLower;
    const matchesContractor =
      !selectedContractorLower ||
      selectedContractorLower === 'all' ||
      row.contractorName.toLowerCase() === selectedContractorLower;
    const matchesCluster =
      !selectedClusterLower ||
      selectedClusterLower === 'all' ||
      row.cluster.toLowerCase() === selectedClusterLower;

    // Contractor options narrow dynamically when Area is selected
    if (matchesArea && row.contractorName !== '-') {
      contractorSet.add(row.contractorName);
    }

    // Cluster options narrow dynamically when Area or Contractor is selected
    if (matchesArea && matchesContractor && row.cluster !== '-') {
      clusterSet.add(row.cluster);
    }

    // Installer options reflect relevant technicians in active Area/Contractor/Cluster context
    if (matchesArea && matchesContractor && matchesCluster && row.installer !== '-') {
      installerSet.add(row.installer);
    }
  }

  const sortBy: WoAssignedSortKey = VALID_WO_ASSIGNED_SORT_KEYS.includes(
    query.sortBy as WoAssignedSortKey
  )
    ? (query.sortBy as WoAssignedSortKey)
    : 'appointmentDate';
  const sortDir: WoAssignedSortDirection =
    String(query.sortDir || '').toLowerCase() === 'asc' ? 'asc' : 'desc';

  const filters: WoAssignedFilterState = {
    searchQuery: String(query.search || ''),
    area: selectedArea || 'ALL',
    contractor: selectedContractor || 'ALL',
    cluster: selectedCluster || 'ALL',
    installer: String(query.installer || 'ALL'),
    tanggalWoFrom: String(query.tanggalWoFrom || query.tanggalWo || ''),
    tanggalWoTo: String(query.tanggalWoTo || query.tanggalWo || '')
  };

  const filteredRows = filterAndSortWoAssignedTickets(pool, filters, sortBy, sortDir);

  const isAllLimit = String(query.limit || '').trim().toUpperCase() === 'ALL';
  const numericLimit = isAllLimit
    ? Math.max(1, filteredRows.length)
    : Math.min(500, Math.max(1, Number(query.limit || 25) || 25));
  const total = filteredRows.length;
  const totalPages = isAllLimit ? 1 : Math.max(1, Math.ceil(total / numericLimit));
  const requestedPage = Math.max(1, Number(query.page || 1) || 1);
  const safePage = Math.min(requestedPage, totalPages);

  const pagedTickets = isAllLimit
    ? filteredRows.map(r => r.ticket)
    : filteredRows
        .slice((safePage - 1) * numericLimit, safePage * numericLimit)
        .map(r => r.ticket);

  return {
    tickets: pagedTickets,
    total,
    totalAssigned: pool.length,
    totalAssignedToday,
    page: safePage,
    limit: isAllLimit ? 'ALL' : numericLimit,
    totalPages,
    facets: {
      areas: Array.from(areaSet).sort((a, b) => a.localeCompare(b)),
      contractors: Array.from(contractorSet).sort((a, b) => a.localeCompare(b)),
      clusters: Array.from(clusterSet).sort((a, b) => a.localeCompare(b)),
      installers: Array.from(installerSet).sort((a, b) => a.localeCompare(b))
    },
    roleScope: 'ALL_ASSIGNED'
  };
}

function fnv1aHashUpdate(hash: number, str: string): number {
  let h = hash >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Computes a fast O(N) deterministic sync signature across ALL tickets in memory
 * (without slicing/capping at 60/80 items) so WO Assigned aggregate counts always
 * revalidate when any WO assignment, unassignment, archive, or deletion occurs.
 */
export function computeWoAssignedSyncSignature(tickets: Ticket[]): string {
  if (!Array.isArray(tickets) || tickets.length === 0) {
    return '0:0:0';
  }
  let assignedActiveCount = 0;
  let hash = 0x811c9dc5;
  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i];
    if (!t) continue;
    const assigned = isTicketAssignedToTechnician(t);
    if (assigned) {
      assignedActiveCount++;
    }
    const piece = `${t.id || ''}:${t.updatedAt || ''}:${t.isDeleted ? 1 : 0}:${t.isArchived ? 1 : 0}:${t.installerId || ''}:${t.installerName || ''}:${t.assignedTo || ''}:${t.assignedAt || ''}:${t.reassignedAt || ''}:${t.dateAssignTechnician || ''}:${t.statusWOAgent || ''}:${t.statusWOInstaller || ''}:${t.approvalStatus || ''}|`;
    hash = fnv1aHashUpdate(hash, piece);
  }
  return `${tickets.length}:${assignedActiveCount}:${hash.toString(16)}`;
}

/**
 * Computes a fast O(N) deterministic sync signature across ALL tickets for Approval Today updates.
 */
export function computeApprovalTodaySyncSignature(tickets: Ticket[]): string {
  if (!Array.isArray(tickets) || tickets.length === 0) {
    return '0:0:0';
  }
  let approvedOrReopenedCount = 0;
  let hash = 0x811c9dc5;
  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i];
    if (!t) continue;
    if (t.approvedAt || t.reopenedAt || t.approvalStatus === 'APPROVED') {
      approvedOrReopenedCount++;
      const piece = `${t.id || ''}:${t.updatedAt || ''}:${t.approvalStatus || ''}:${t.approvedAt || ''}:${t.reopenedAt || ''}:${t.isDeleted ? 1 : 0}:${t.isArchived ? 1 : 0}|`;
      hash = fnv1aHashUpdate(hash, piece);
    }
  }
  return `${tickets.length}:${approvedOrReopenedCount}:${hash.toString(16)}`;
}
