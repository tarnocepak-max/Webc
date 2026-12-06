import { ProgressReportHistoryItem, Ticket } from '../types/index.ts';
import {
  extractProgressReportHistoryClient,
  normalizeCanonicalReportStatus
} from '../services/woLifecycleService.ts';

export interface HistoryReportTimelineEntry {
  stableKey: string;
  id: string;
  ticketId: string;
  woNumber: string;
  versionNumber: number;
  isLatest: boolean;
  submittedAt: string;
  timestampShortWib: string;
  timestampFullWib: string;
  installerName: string;
  installerDisplay: string;
  reportStatus: string;
  reasonReport: string;
  reportSummaryText: string;
  remarksInstaller: string;
  hasRemarks: boolean;
  picDispatch: string;
  hasPicDispatch: boolean;
  approvalStatus: string;
  dispatchApprovalStatus?: string;
  approvalTimestamp?: string;
  approvalNotes?: string;
  verificationNotes?: string;
  revisionReason?: string;
  remarksDispatch: string;
  hasRemarksDispatch: boolean;
  remarksDispatchType: 'verified' | 'revision' | 'approval' | 'none';
  actionType?: 'VERIFIED' | 'APPROVED' | 'REVISION_REQUESTED' | string;
  previousStatus?: string;
  newStatus?: string;
  actorUsername?: string;
  actorRole?: string;
  statusWo: string;
  ticketResult?: string;
}

export interface TimelineExpansionState {
  contextKey: string;
  expandedByKey: Record<string, boolean>;
  knownKeys: Record<string, true>;
}

const PLACEHOLDER_VALUES = new Set(['', '-', 'null', 'undefined', 'n/a', 'none']);

export function normalizeDisplayText(value: unknown): string {
  if (value === undefined || value === null) return '';
  const trimmed = String(value).trim();
  if (PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

export function formatHistoryTimestampShortWib(isoStr?: string | null): string {
  if (!isoStr) return '-';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '-';
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(d);

    const day = parts.find(p => p.type === 'day')?.value || '';
    const month = parts.find(p => p.type === 'month')?.value || '';
    const hour = parts.find(p => p.type === 'hour')?.value || '00';
    const minute = parts.find(p => p.type === 'minute')?.value || '00';

    if (!day || !month) return '-';
    return `${day} ${month}, ${hour}.${minute} WIB`;
  } catch {
    return '-';
  }
}

export function formatHistoryTimestampFullWib(isoStr?: string | null): string {
  if (!isoStr) return '-';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '-';
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(d) + ' WIB'
    );
  } catch {
    return '-';
  }
}

export function formatRoleDisplayName(
  rawName: unknown,
  rawRole?: unknown,
  defaultRoleLabel: string = 'Installer'
): string {
  const cleanName = normalizeDisplayText(rawName);
  if (!cleanName) return '-';
  if (/\([^)]+\)\s*$/.test(cleanName)) {
    return cleanName;
  }

  const roleNorm = String(rawRole || '').trim().toLowerCase();
  let roleLabel = defaultRoleLabel;
  if (roleNorm === 'super_admin' || roleNorm === 'superadmin') roleLabel = 'Superadmin';
  else if (roleNorm === 'dispatch') roleLabel = 'Dispatch';
  else if (roleNorm === 'leader') roleLabel = 'Leader';
  else if (roleNorm === 'installer') roleLabel = 'Installer';

  return roleLabel ? `${cleanName} (${roleLabel})` : cleanName;
}

function getSafeTimeMs(isoStr?: string | null): number {
  if (!isoStr) return 0;
  const ms = new Date(isoStr).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function buildTimelineStableKey(item: {
  id?: string;
  ticketId?: string;
  versionNumber?: number;
  submittedAt?: string;
}): string {
  const cleanId = normalizeDisplayText(item.id);
  if (cleanId) return cleanId;
  const tid = normalizeDisplayText(item.ticketId) || 'wo';
  const ver = Number(item.versionNumber) > 0 ? Number(item.versionNumber) : 1;
  const ts = normalizeDisplayText(item.submittedAt) || 'na';
  return `${tid}::v${ver}::${ts}`;
}

export function mapHistoryItemsToTimelineEntries(
  items: ProgressReportHistoryItem[],
  options: { ticket?: Ticket | null } = {}
): HistoryReportTimelineEntry[] {
  const ticket = options.ticket || null;
  const rawList = Array.isArray(items) ? items.filter(Boolean) : [];

  const sorted = [...rawList].sort((a, b) => {
    const timeDiff = getSafeTimeMs(b.submittedAt) - getSafeTimeMs(a.submittedAt);
    if (timeDiff !== 0) return timeDiff;
    return Number(b.versionNumber || 0) - Number(a.versionNumber || 0);
  });

  const total = sorted.length;
  const seenKeys = new Set<string>();

  return sorted.map((item, idx) => {
    const versionNumber =
      typeof item.versionNumber === 'number' && Number.isFinite(item.versionNumber) && item.versionNumber > 0
        ? item.versionNumber
        : total - idx;
    const isLatest = idx === 0;

    const rawInstaller =
      normalizeDisplayText(item.installerName) ||
      normalizeDisplayText(item.submittedBy) ||
      normalizeDisplayText(ticket?.installerName) ||
      '-';

    const reportStatusRaw =
      normalizeDisplayText(item.reportStatus) ||
      (isLatest ? normalizeDisplayText(ticket?.reportStatusLabel) : '') ||
      '-';
    const canonicalReport = normalizeCanonicalReportStatus(reportStatusRaw);
    const reportStatus = canonicalReport !== 'NONE' ? canonicalReport : reportStatusRaw;
    const reasonReport = normalizeDisplayText(item.reasonReport);
    const reportSummaryText =
      reasonReport && reasonReport.toUpperCase() !== reportStatus.toUpperCase()
        ? `${reportStatus !== '-' ? `${reportStatus} · ` : ''}${reasonReport}`
        : reportStatus;

    const remarksInstaller = normalizeDisplayText(item.remarks);
    const picDispatch = normalizeDisplayText(item.dispatchApprover);

    const approvalStatus =
      normalizeDisplayText(item.approvalStatus) ||
      (isLatest && ticket?.approvalStatus && ticket.approvalStatus !== 'NONE'
        ? ticket.approvalStatus
        : 'WAITING APPROVAL');

    const statusWo =
      normalizeDisplayText(item.finalWoStatus) ||
      (isLatest ? normalizeDisplayText(ticket?.statusWOAgent) : '') ||
      'In Progress';

    let stableKey = buildTimelineStableKey({
      id: item.id,
      ticketId: item.ticketId || ticket?.id,
      versionNumber,
      submittedAt: item.submittedAt
    });
    if (seenKeys.has(stableKey)) {
      stableKey = `${stableKey}::v${versionNumber}`;
    }
    seenKeys.add(stableKey);

    const approvalNotes = normalizeDisplayText(item.approvalNotes) || undefined;
    const verificationNotes = normalizeDisplayText(item.verificationNotes) || undefined;
    const revisionReason = normalizeDisplayText(item.revisionReason) || undefined;
    const rawActionType = normalizeDisplayText(item.actionType);
    const inferredActionType =
      rawActionType ||
      (approvalStatus.toUpperCase() === 'VERIFIED'
        ? 'VERIFIED'
        : revisionReason || approvalStatus.toUpperCase().includes('REVISION') || approvalStatus.toUpperCase().includes('REJECTED')
        ? 'REVISION_REQUESTED'
        : approvalStatus.toUpperCase() === 'APPROVED'
        ? 'APPROVED'
        : undefined);

    const remarksDispatch = revisionReason || verificationNotes || approvalNotes || '';
    const remarksDispatchType: 'verified' | 'revision' | 'approval' | 'none' = revisionReason
      ? 'revision'
      : inferredActionType === 'VERIFIED' && remarksDispatch
      ? 'verified'
      : approvalNotes || verificationNotes
      ? 'approval'
      : 'none';

    return {
      stableKey,
      id: normalizeDisplayText(item.id) || stableKey,
      ticketId: normalizeDisplayText(item.ticketId) || ticket?.id || '',
      woNumber: normalizeDisplayText(item.woNumber) || ticket?.woNumber || '',
      versionNumber,
      isLatest,
      submittedAt: item.submittedAt || '',
      timestampShortWib: formatHistoryTimestampShortWib(item.submittedAt),
      timestampFullWib: formatHistoryTimestampFullWib(item.submittedAt),
      installerName: rawInstaller,
      installerDisplay: formatRoleDisplayName(rawInstaller, 'installer', 'Installer'),
      reportStatus,
      reasonReport,
      reportSummaryText,
      remarksInstaller: remarksInstaller || '-',
      hasRemarks: Boolean(remarksInstaller),
      picDispatch: picDispatch || '-',
      hasPicDispatch: Boolean(picDispatch),
      approvalStatus,
      dispatchApprovalStatus: normalizeDisplayText(item.dispatchApprovalStatus) || undefined,
      approvalTimestamp: normalizeDisplayText(item.approvalTimestamp) || undefined,
      approvalNotes,
      verificationNotes,
      revisionReason,
      remarksDispatch: remarksDispatch || '-',
      hasRemarksDispatch: Boolean(remarksDispatch),
      remarksDispatchType,
      actionType: inferredActionType,
      previousStatus: normalizeDisplayText(item.previousStatus) || undefined,
      newStatus: normalizeDisplayText(item.newStatus) || undefined,
      actorUsername: normalizeDisplayText(item.actorUsername) || undefined,
      actorRole: normalizeDisplayText(item.actorRole) || undefined,
      statusWo,
      ticketResult: normalizeDisplayText(item.ticketResult) || undefined
    };
  });
}

export function buildTimelineEntriesFromTicket(
  ticket: Ticket | null | undefined,
  serverItems?: ProgressReportHistoryItem[] | null
): HistoryReportTimelineEntry[] {
  if (!ticket) {
    return serverItems && serverItems.length > 0
      ? mapHistoryItemsToTimelineEntries(serverItems)
      : [];
  }

  const clientItems = extractProgressReportHistoryClient([ticket]);
  const hasProgressReports = Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0;

  if (!hasProgressReports && ticket.technicalReport) {
    const legacyId = normalizeDisplayText(ticket.technicalReport.id) || `rep-legacy-${ticket.id}`;
    const legacySubmittedAt =
      ticket.technicalReport.submittedAt || ticket.updatedAt || ticket.createdAt;
    const legacyItem: ProgressReportHistoryItem = {
      id: legacyId,
      ticketId: ticket.id,
      woNumber: ticket.woNumber || ticket.workOrderNumber || '',
      appointmentDate: ticket.appointmentDate || '',
      slotTime: ticket.slotTime || '',
      customerName: ticket.customerName || '',
      installerName:
        normalizeDisplayText(ticket.technicalReport.submittedBy) ||
        normalizeDisplayText(ticket.installerName) ||
        'Teknisi Lapangan',
      vendorName: ticket.contactorName || ticket.contractorName || '-',
      area: ticket.area || '-',
      leaderName: ticket.leaderName || '-',
      versionNumber: 1,
      reportStatus:
        normalizeDisplayText(ticket.reportStatusLabel) ||
        normalizeDisplayText(ticket.statusWOInstaller) ||
        'COMPLETE',
      reasonReport:
        normalizeDisplayText(ticket.reasonReportLabel) ||
        normalizeDisplayText(ticket.technicalReport.workResult) ||
        'Laporan Teknis Awal',
      remarks:
        normalizeDisplayText(ticket.technicalReport.technicalDescription) ||
        normalizeDisplayText(ticket.remarksWOInstaller) ||
        normalizeDisplayText(ticket.technicalReport.correctiveAction) ||
        'Pengerjaan telah dilaksanakan sesuai prosedur teknis.',
      submittedAt: legacySubmittedAt,
      submittedBy:
        normalizeDisplayText(ticket.technicalReport.submittedBy) ||
        normalizeDisplayText(ticket.installerName) ||
        'Teknisi Lapangan',
      approvalStatus:
        ticket.approvalStatus === 'APPROVED'
          ? 'APPROVED'
          : ticket.approvalStatus === 'REJECTED' || ticket.approvalStatus === 'REVISI'
          ? 'REVISION / REJECTED'
          : 'WAITING APPROVAL',
      dispatchApprovalStatus: ticket.dispatchApprovalStatus,
      ticketResult: ticket.ticketResult,
      dispatchApprover: ticket.approvedBy || ticket.rejectedBy,
      approvalTimestamp: ticket.approvedAt || ticket.rejectedAt,
      approvalNotes: ticket.approvalStatus === 'APPROVED' ? ticket.approvalNotes : undefined,
      revisionReason:
        ticket.approvalStatus === 'REJECTED' || ticket.approvalStatus === 'REVISI'
          ? ticket.rejectionReason
          : undefined,
      finalWoStatus: ticket.statusWOAgent || 'In Progress'
    };
    clientItems.push(legacyItem);
  }

  // Merge server items & freshest client ticket items by record ID (prefer freshest client approval/status on the active ticket)
  const mergedById = new Map<string, ProgressReportHistoryItem>();
  (serverItems || []).forEach(item => {
    if (item && (!item.ticketId || item.ticketId === ticket.id)) {
      mergedById.set(item.id, item);
    }
  });
  clientItems.forEach(clientItem => {
    const existing = mergedById.get(clientItem.id);
    if (!existing) {
      mergedById.set(clientItem.id, clientItem);
      return;
    }
    mergedById.set(clientItem.id, {
      ...existing,
      ...clientItem,
      dispatchApprover: clientItem.dispatchApprover || existing.dispatchApprover,
      approvalTimestamp: clientItem.approvalTimestamp || existing.approvalTimestamp,
      approvalNotes: clientItem.approvalNotes || existing.approvalNotes,
      revisionReason: clientItem.revisionReason || existing.revisionReason,
      dispatchApprovalStatus: clientItem.dispatchApprovalStatus || existing.dispatchApprovalStatus
    });
  });

  return mapHistoryItemsToTimelineEntries(Array.from(mergedById.values()), { ticket });
}

export function createInitialTimelineExpansionState(
  entries: HistoryReportTimelineEntry[],
  contextKey: string
): TimelineExpansionState {
  const expandedByKey: Record<string, boolean> = {};
  const knownKeys: Record<string, true> = {};

  entries.forEach((entry, idx) => {
    expandedByKey[entry.stableKey] = idx === 0;
    knownKeys[entry.stableKey] = true;
  });

  return {
    contextKey,
    expandedByKey,
    knownKeys
  };
}

/**
 * Reconciles timeline collapse/expand state across realtime updates.
 * - Switching `contextKey` (different WO) resets to latest=expanded, older=collapsed.
 * - Same `contextKey`: preserves user-toggled & known card states strictly by stableKey.
 * - Unseen newly arrived version at index 0 auto-expands without clobbering existing cards.
 */
export function reconcileTimelineExpandedState(
  prevState: TimelineExpansionState,
  entries: HistoryReportTimelineEntry[],
  nextContextKey: string
): TimelineExpansionState {
  if (prevState.contextKey !== nextContextKey) {
    return createInitialTimelineExpansionState(entries, nextContextKey);
  }

  let hasChange = false;
  const nextExpanded: Record<string, boolean> = { ...prevState.expandedByKey };
  const nextKnown: Record<string, true> = { ...prevState.knownKeys };

  entries.forEach((entry, idx) => {
    const key = entry.stableKey;
    if (!nextKnown[key]) {
      nextKnown[key] = true;
      nextExpanded[key] = idx === 0;
      hasChange = true;
    } else if (nextExpanded[key] === undefined) {
      nextExpanded[key] = idx === 0;
      hasChange = true;
    }
  });

  if (!hasChange) return prevState;

  return {
    contextKey: nextContextKey,
    expandedByKey: nextExpanded,
    knownKeys: nextKnown
  };
}

export function toggleTimelineCardState(
  prevState: TimelineExpansionState,
  stableKey: string
): TimelineExpansionState {
  const current = Boolean(prevState.expandedByKey[stableKey]);
  return {
    ...prevState,
    knownKeys: {
      ...prevState.knownKeys,
      [stableKey]: true
    },
    expandedByKey: {
      ...prevState.expandedByKey,
      [stableKey]: !current
    }
  };
}
