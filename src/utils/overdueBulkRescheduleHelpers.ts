import { Ticket, User, UserRole } from '../types/index.ts';
import { getTicketAppointmentDate, parseAppointmentDate } from '../services/appointmentDateParser.ts';
import { isTicketInLeaderScope } from '../services/assignmentClientHelpers.ts';
import {
  isInstallerActiveCheckedInUnfinished,
  isTicketClosed
} from '../services/woLifecycleService.ts';

export interface OverdueEligibilityResult {
  eligible: boolean;
  code?:
    | 'EXCEPTION_VIEW_MODE'
    | 'FORBIDDEN_ROLE_PERMISSION'
    | 'DELETED_OR_ARCHIVED'
    | 'ALREADY_RESCHEDULED'
    | 'WO_CLOSED'
    | 'WO_ACTIVE_CHECKIN'
    | 'OUT_OF_LEADER_SCOPE';
  reason?: string;
}

export interface EvaluateEligibilityContext {
  canRoleReschedule: boolean;
  role: UserRole;
  user: User;
  viewMode: 'overdue' | 'exception';
}

export function evaluateOverdueRescheduleEligibility(
  ticket: Ticket | null | undefined,
  ctx: EvaluateEligibilityContext
): OverdueEligibilityResult {
  if (ctx.viewMode !== 'overdue') {
    return {
      eligible: false,
      code: 'EXCEPTION_VIEW_MODE',
      reason: 'WO pada tab Exception Tanggal wajib diperbaiki tanggalnya terlebih dahulu.'
    };
  }
  if (!ctx.canRoleReschedule) {
    return {
      eligible: false,
      code: 'FORBIDDEN_ROLE_PERMISSION',
      reason: 'Role atau izin RBAC Anda tidak mengizinkan reschedule WO.'
    };
  }
  if (!ticket || ticket.isDeleted || ticket.isArchived) {
    return {
      eligible: false,
      code: 'DELETED_OR_ARCHIVED',
      reason: 'WO sudah dihapus atau diarsipkan.'
    };
  }
  if (ticket.rescheduledToWoId || ticket.rescheduledToWoNumber || ticket.isRescheduledSuperseded) {
    return {
      eligible: false,
      code: 'ALREADY_RESCHEDULED',
      reason: `Sudah di-reschedule menjadi ${ticket.rescheduledToWoNumber || ticket.rescheduledToWoId}.`
    };
  }
  if (isTicketClosed(ticket)) {
    return {
      eligible: false,
      code: 'WO_CLOSED',
      reason: 'WO sudah selesai atau ditutup (Closed).'
    };
  }
  if (isInstallerActiveCheckedInUnfinished(ticket)) {
    return {
      eligible: false,
      code: 'WO_ACTIVE_CHECKIN',
      reason: 'WO sedang aktif Check-In di lapangan (belum Check-Out).'
    };
  }
  if (ctx.role === 'leader' && !isTicketInLeaderScope(ticket, ctx.user)) {
    return {
      eligible: false,
      code: 'OUT_OF_LEADER_SCOPE',
      reason: 'WO berada di luar cakupan Contractor dan Area Anda.'
    };
  }
  return { eligible: true };
}

export function reconcileSelectedIds(
  currentSelectedIds: string[],
  eligibleVisibleIds: Set<string>
): string[] {
  if (!Array.isArray(currentSelectedIds) || currentSelectedIds.length === 0) return [];
  const seen = new Set<string>();
  const next: string[] = [];
  for (const rawId of currentSelectedIds) {
    const id = String(rawId || '').trim();
    if (!id || seen.has(id) || !eligibleVisibleIds.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

export function toggleSingleSelectedId(
  currentSelectedIds: string[],
  ticketId: string,
  eligible: boolean
): string[] {
  const cleanId = String(ticketId || '').trim();
  if (!cleanId) return currentSelectedIds;
  const exists = currentSelectedIds.includes(cleanId);
  if (exists) {
    return currentSelectedIds.filter(id => id !== cleanId);
  }
  if (!eligible) {
    return currentSelectedIds;
  }
  return Array.from(new Set([...currentSelectedIds, cleanId]));
}

export function computePageSelectionState(
  eligiblePageIds: string[],
  selectedIdSet: Set<string>
): {
  eligibleCount: number;
  selectedOnPageCount: number;
  allSelected: boolean;
  indeterminate: boolean;
} {
  const uniquePageIds = Array.from(new Set(eligiblePageIds.filter(Boolean)));
  const eligibleCount = uniquePageIds.length;
  let selectedOnPageCount = 0;
  for (const id of uniquePageIds) {
    if (selectedIdSet.has(id)) selectedOnPageCount++;
  }
  const allSelected = eligibleCount > 0 && selectedOnPageCount === eligibleCount;
  const indeterminate = selectedOnPageCount > 0 && selectedOnPageCount < eligibleCount;
  return {
    eligibleCount,
    selectedOnPageCount,
    allSelected,
    indeterminate
  };
}

export function toggleSelectAllOnPage(
  currentSelectedIds: string[],
  eligiblePageIds: string[]
): string[] {
  const uniquePageIds = Array.from(new Set(eligiblePageIds.filter(Boolean)));
  if (uniquePageIds.length === 0) return currentSelectedIds;
  const selectedSet = new Set(currentSelectedIds);
  const allSelected = uniquePageIds.every(id => selectedSet.has(id));
  if (allSelected) {
    const pageSet = new Set(uniquePageIds);
    return currentSelectedIds.filter(id => !pageSet.has(id));
  }
  const merged = new Set(currentSelectedIds);
  for (const id of uniquePageIds) {
    merged.add(id);
  }
  return Array.from(merged);
}

export interface BulkRescheduleValidationResult {
  valid: boolean;
  normalizedDate: string | null;
  error: string | null;
  sameDateCount: number;
  sameDateWoNumbers: string[];
}

export function validateBulkRescheduleInput(
  selectedTickets: Ticket[],
  rawNewDate: string
): BulkRescheduleValidationResult {
  if (!Array.isArray(selectedTickets) || selectedTickets.length === 0) {
    return {
      valid: false,
      normalizedDate: null,
      error: 'Pilih minimal 1 Work Order Overdue yang memenuhi syarat.',
      sameDateCount: 0,
      sameDateWoNumbers: []
    };
  }
  const parsed = parseAppointmentDate(rawNewDate);
  const normalized = parsed.isValid && !parsed.isEmpty ? parsed.date : null;
  if (!normalized) {
    return {
      valid: false,
      normalizedDate: null,
      error: 'Pilih tanggal Schedule Appointment baru yang valid (YYYY-MM-DD).',
      sameDateCount: 0,
      sameDateWoNumbers: []
    };
  }

  const sameDateTickets = selectedTickets.filter(t => getTicketAppointmentDate(t) === normalized);
  const sameDateWoNumbers = sameDateTickets.map(t => t.woNumber || t.id);

  if (sameDateTickets.length === selectedTickets.length) {
    return {
      valid: false,
      normalizedDate: normalized,
      error: `Semua WO terpilih sudah memiliki Appointment Date ${normalized}. Pilih tanggal lain.`,
      sameDateCount: sameDateTickets.length,
      sameDateWoNumbers
    };
  }

  const activeCheckIn = selectedTickets.filter(t => isInstallerActiveCheckedInUnfinished(t));
  if (activeCheckIn.length > 0) {
    return {
      valid: false,
      normalizedDate: normalized,
      error: `${activeCheckIn.length} WO sedang aktif Check-In di lapangan (${activeCheckIn.map(t => t.woNumber).slice(0, 3).join(', ')}) dan tidak dapat dijadwalkan ulang.`,
      sameDateCount: sameDateTickets.length,
      sameDateWoNumbers
    };
  }

  return {
    valid: true,
    normalizedDate: normalized,
    error: null,
    sameDateCount: sameDateTickets.length,
    sameDateWoNumbers
  };
}
