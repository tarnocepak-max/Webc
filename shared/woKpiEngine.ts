/**
 * MORAJAWS — Pure Isomorphic WO Lifecycle, Scope & KPI Calculation Engine
 *
 * Zero Node.js or Browser-specific dependencies.
 * Shared single source of truth across:
 *  - Backend Express API (`server.ts`, `server/woLifecycleService.ts`, `server/woClassificationService.ts`)
 *  - Frontend Context, Portals & Dashboards (`src/services/woLifecycleService.ts`, `src/context/AppContext.tsx`,
 *    `DashboardKpiSummaryCards`, `OpsCommandHero`, `StitchLeaderCommandHub`, `LeaderProgressDashboardView`,
 *    `InstallerDashboardView`, `InstallerPortal`, `LeaderPortal`, `TicketsTable`)
 *
 * All operational dates are strictly normalized and compared in Asia/Jakarta (WIB / UTC+7).
 */

export type CanonicalReportStatus = 'PENDING' | 'COMPLETE' | 'RESCHEDULE' | 'CANCEL' | 'NONE';
export type CanonicalApprovalStatus = 'NONE' | 'BUTUH APPROVAL' | 'APPROVED' | 'REVISION';
export type DispatchApprovalWoAgentStatus = 'Done' | 'Pending' | 'Reschedule' | 'Cancel';
export type DispatchApprovalOutcome =
  | 'Approved - Done'
  | 'Approved - Pending'
  | 'Approved - Reschedule'
  | 'Approved - Cancel';

export type WOKpiFilterKey =
  | 'total_today'
  | 'unassigned'
  | 'assigned'
  | 'not_checked_in'
  | 'checked_in_progress'
  | 'report_pending'
  | 'report_complete'
  | 'report_reschedule'
  | 'report_cancel'
  | 'butuh_approval'
  | 'approved'
  | 'approved_done'
  | 'approved_pending'
  | 'approved_reschedule'
  | 'approved_cancel'
  | 'revision_rejected'
  | 'revision_unassigned'
  | 'kendala_revisi'
  | 'closed'
  | 'unmapped_distribution'
  | 'field_checkin'
  | 'field_complete'
  | 'field_requested'
  | 'field_reschedule'
  | 'field_pending'
  | 'field_cancel';

export type KpiFreshnessStatus = 'LIVE' | 'STALE' | 'ESTIMASI' | 'ERROR';

export type CanonicalWoPrimaryStage =
  | 'unassigned'
  | 'assigned_waiting'
  | 'checked_in'
  | 'butuh_approval'
  | 'revision'
  | 'pending_kendala'
  | 'reschedule'
  | 'cancel'
  | 'complete_done';

export interface CanonicalFieldDispatchCounts {
  checkIn: number;
  complete: number;
  requested: number;
  reschedule: number;
  pending: number;
  cancel: number;
}

export interface CanonicalKpiCounts {
  totalToday: number;
  unassigned: number;
  assigned: number;
  notCheckedIn: number;
  checkedInProgress: number;
  reportPending: number;
  reportComplete: number;
  reportReschedule: number;
  reportCancel: number;
  butuhApproval: number;
  approved: number;
  approvedDone: number;
  approvedPending: number;
  approvedReschedule: number;
  approvedCancel: number;
  approvalRatePct: number;
  completionRatePct: number;
  revisionRejected: number;
  revisionUnassigned: number;
  kendalaRevisi: number;
  closed: number;
  unmappedDistribution: number;
}

export interface CanonicalKpiSummary {
  dateWIB: string;
  generatedAt: string;
  scopeRole: string;
  contractorFilter: string;
  areaFilter: string;
  counts: CanonicalKpiCounts;
  fieldDispatchCounts: CanonicalFieldDispatchCounts;
  byVendor: any[];
  byArea: any[];
  byLeader: any[];
  byInstaller: any[];
}

// ============================================================================
// 1. STRICT ASIA/JAKARTA (WIB / UTC+7) DATE NORMALIZATION
// ============================================================================

export function getJakartaDateStringCanonical(dateInput: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(dateInput);
  } catch {
    const jakartaMs = dateInput.getTime() + 7 * 60 * 60 * 1000;
    return new Date(jakartaMs).toISOString().slice(0, 10);
  }
}

export function formatWibTimestampShort(isoInput?: string | null): string {
  if (!isoInput) return '—';
  try {
    const dt = new Date(isoInput);
    if (Number.isNaN(dt.getTime())) return '—';
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(dt);
  } catch {
    return '—';
  }
}

export function isValidYmdCalendarDateCanonical(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function normalizeStrictAppointmentDateCanonical(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw >= 25569 && raw <= 90000) {
      const utcMs = Math.round((raw - 25569) * 86400 * 1000);
      const dt = new Date(utcMs);
      if (!Number.isNaN(dt.getTime())) {
        return getJakartaDateStringCanonical(dt);
      }
    }
    return null;
  }

  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : getJakartaDateStringCanonical(raw);
  }

  const str = String(raw).trim();
  if (!str) return null;
  const lower = str.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === 'invalid date' || lower === 'nan' || lower === '-') {
    return null;
  }

  const ymdMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/);
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    if (str.includes('T') && (str.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(str))) {
      const dt = new Date(str);
      if (!Number.isNaN(dt.getTime())) {
        return getJakartaDateStringCanonical(dt);
      }
      return null;
    }
    if (!isValidYmdCalendarDateCanonical(y, m, d)) return null;
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s|$)/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (!isValidYmdCalendarDateCanonical(y, m, d)) return null;
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  return null;
}

export function getStrictAppointmentDateCanonical(ticket: any): string | null {
  if (!ticket || typeof ticket !== 'object') return null;
  const candidates = [
    ticket.appointmentDate,
    ticket.appointment_date,
    ticket.scheduleAppointment,
    ticket.scheduleAppointmentDate,
    ticket.scheduleDate,
    ticket.scheduledDate,
    ticket.schedule_date
  ];
  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim() !== '') {
      const normalized = normalizeStrictAppointmentDateCanonical(c);
      if (normalized) return normalized;
    }
  }
  return null;
}

// ============================================================================
// 2. DEDUPLICATION & ARCHIVED/DELETED EXCLUSION
// ============================================================================

export function isExcludedTicketCanonical(ticket: any): boolean {
  return !ticket || typeof ticket !== 'object' || Boolean(ticket.isDeleted) || Boolean(ticket.isArchived);
}

export function dedupeTicketsByCanonicalIdCanonical<T extends Record<string, any>>(tickets: T[]): T[] {
  const map = new Map<string, T>();
  (tickets || []).forEach(t => {
    if (isExcludedTicketCanonical(t)) return;
    const key = String(t.id || t.woNumber || '').trim();
    if (!key) return;
    map.set(key, t);
  });
  return Array.from(map.values());
}

// ============================================================================
// 3. SCOPE & RBAC HELPERS (100% PARITY WITH BACKEND `checkTicketAccess`)
// ============================================================================

function normScope(val?: unknown): string {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isScopeTextMatchCanonical(a?: unknown, b?: unknown): boolean {
  const na = normScope(a);
  const nb = normScope(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

export function doesContractorScopeMatchCanonical(input: {
  userContractorId?: string | null;
  userContractorName?: string | null;
  targetContractorId?: string | null;
  targetContractorName?: string | null;
}): boolean {
  const uId = normScope(input.userContractorId);
  const uName = normScope(input.userContractorName);
  const tId = normScope(input.targetContractorId);
  const tName = normScope(input.targetContractorName);

  if (!uId && !uName) return false;
  if (!tId && !tName) return false;

  if (uId && tId && uId === tId) return true;
  if (uName && tName && isScopeTextMatchCanonical(uName, tName)) return true;
  if (uId && tName && isScopeTextMatchCanonical(uId, tName)) return true;
  if (uName && tId && isScopeTextMatchCanonical(uName, tId)) return true;
  return false;
}

export function doesAreaScopeMatchCanonical(userArea?: string | null, targetArea?: string | null): boolean {
  const ua = normScope(userArea);
  if (!ua) return true;
  const ta = normScope(targetArea);
  if (!ta) return false;
  return isScopeTextMatchCanonical(ta, ua);
}

export function hasValidLeaderScopeCanonical(
  user: { role?: string; contractorId?: string | null; contractor?: string | null; area?: string | null } | null | undefined
): boolean {
  if (!user) return false;
  const role = String(user.role || '').trim().toLowerCase();
  if (role === 'super_admin' || role === 'dispatch') return true;
  if (role !== 'leader') return false;
  return Boolean(normScope(user.contractorId) || normScope(user.contractor));
}

export function isTicketInLeaderScopeCanonical(
  ticket: any,
  leader: { role?: string; contractorId?: string | null; contractor?: string | null; area?: string | null } | null | undefined
): boolean {
  if (isExcludedTicketCanonical(ticket) || !leader) return false;
  const role = String(leader.role || '').trim().toLowerCase();
  if (role === 'super_admin' || role === 'dispatch') return true;
  if (role !== 'leader') return false;

  const matchContr = doesContractorScopeMatchCanonical({
    userContractorId: leader.contractorId,
    userContractorName: leader.contractor,
    targetContractorId: ticket.contractorId,
    targetContractorName: ticket.contractorName || ticket.contactorName
  });
  if (!matchContr) return false;

  return doesAreaScopeMatchCanonical(leader.area, ticket.area);
}

export function isTicketInInstallerScopeCanonical(
  ticket: any,
  installer: {
    id?: string | null;
    firebaseUid?: string | null;
    role?: string;
    contractorId?: string | null;
    contractor?: string | null;
  } | null | undefined
): boolean {
  if (isExcludedTicketCanonical(ticket) || !installer) return false;
  if (String(installer.role || '').trim().toLowerCase() !== 'installer') return false;

  const userId = String(installer.id || '').trim();
  if (!userId) return false;

  const matchContr = doesContractorScopeMatchCanonical({
    userContractorId: installer.contractorId,
    userContractorName: installer.contractor,
    targetContractorId: ticket.contractorId,
    targetContractorName: ticket.contractorName || ticket.contactorName
  });
  if (!matchContr) return false;

  const assignedId = String(
    ticket.installerId ||
      ticket.installerUserId ||
      ticket.installerUid ||
      ticket.assignedToUid ||
      ticket.assignedToId ||
      ''
  ).trim();
  if (!assignedId) return false;

  const fbUid = String(installer.firebaseUid || '').trim();
  return assignedId === userId || (Boolean(fbUid) && assignedId === fbUid);
}

export function scopeTicketsCanonical<T extends Record<string, any>>(
  tickets: T[],
  user: {
    id?: string | null;
    firebaseUid?: string | null;
    role?: string;
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
  } | null | undefined
): T[] {
  if (!user || !Array.isArray(tickets)) return [];
  const role = String(user.role || '').trim().toLowerCase();
  if (role === 'super_admin' || role === 'dispatch') {
    return tickets.filter(t => !isExcludedTicketCanonical(t));
  }
  if (role === 'leader') {
    return tickets.filter(t => isTicketInLeaderScopeCanonical(t, user));
  }
  if (role === 'installer') {
    return tickets.filter(t => isTicketInInstallerScopeCanonical(t, user));
  }
  return [];
}

// ============================================================================
// 4. CANONICAL WO LIFECYCLE PREDICATES & CLASSIFIERS
// ============================================================================

export function normalizeDispatchWoAgentStatusCanonical(rawValue: unknown): DispatchApprovalWoAgentStatus | null {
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

export function getDispatchApprovalOutcomeLabelCanonical(
  status: DispatchApprovalWoAgentStatus
): DispatchApprovalOutcome {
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

export function isValidGeoCoordPairCanonical(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001) return false;
  return Math.abs(nLat) <= 90 && Math.abs(nLng) <= 180;
}

export function isTicketAssignedCanonical(ticket: any): boolean {
  if (!ticket) return false;
  const hasInstallerName = Boolean(String(ticket.installerName || '').trim());
  const hasInstallerId = Boolean(
    String(
      ticket.installerId ||
        ticket.installerUserId ||
        ticket.installerUid ||
        ticket.assignedToUid ||
        ticket.assignedTo ||
        ''
    ).trim()
  );
  const st = String(ticket.statusWOInstaller || '').trim().toLowerCase();
  if (st === 'unassigned' && !hasInstallerName) return false;
  return hasInstallerName || hasInstallerId;
}

export function isTicketCheckedInCanonical(ticket: any): boolean {
  if (!ticket) return false;
  if (ticket.checkInAt && String(ticket.checkInAt).trim()) return true;
  const ws = String(ticket.workSessionStatus || ticket.work_session_status || '').trim().toLowerCase();
  if (ws === 'sedang dikerjakan' || ws === 'selesai') return true;
  const inst = String(ticket.statusWOInstaller || ticket.status_wo_installer || '').trim().toUpperCase();
  return inst === 'PROGRESS' || inst === 'ON SITE' || inst === 'EN ROUTE' || inst === 'IN PROGRESS';
}

export function hasValidHousePhotoCheckInCanonical(ticket: any): boolean {
  if (!ticket) return false;
  const hasCheckInTs = Boolean(ticket.checkInAt && String(ticket.checkInAt).trim());
  if (!hasCheckInTs) return false;

  const slots = Array.isArray(ticket.technicalReport?.photoSlots) ? ticket.technicalReport.photoSlots : [];
  const houseSlot = slots.find(
    (s: any) =>
      s &&
      s.slotKey === 'customer_house' &&
      Boolean(String(s.url || '').trim()) &&
      s.uploadStatus !== 'failed'
  );
  const houseLoc = ticket.houseLocation;
  const hasSavedHousePhoto = Boolean(houseSlot?.url || String(houseLoc?.photoUrl || '').trim());
  if (!hasSavedHousePhoto) return false;

  const slotGpsOk = Boolean(
    houseSlot &&
      houseSlot.geotagStatus !== 'missing' &&
      isValidGeoCoordPairCanonical(houseSlot.latitude, houseSlot.longitude)
  );
  const locGpsOk = Boolean(houseLoc && isValidGeoCoordPairCanonical(houseLoc.latitude, houseLoc.longitude));

  return slotGpsOk || locGpsOk;
}

export function normalizeCanonicalReportStatusCanonical(rawValue: unknown): CanonicalReportStatus {
  const s = String(rawValue || '').trim().toUpperCase();
  if (!s) return 'NONE';
  if (s.includes('CANCEL') || s.includes('FAILED') || s.includes('BATAL')) return 'CANCEL';
  if (s.includes('RESCHEDULE') || s.includes('RESCH')) return 'RESCHEDULE';
  if (s.includes('PENDING') || s.includes('TERTUNDA') || s.includes('KENDALA') || s.includes('UNCOMPLETE')) {
    return 'PENDING';
  }
  if (
    s.includes('COMPLETE') ||
    s.includes('INSTALLED') ||
    s.includes('BERHASIL') ||
    s.includes('DONE') ||
    s.includes('RESOLVED')
  ) {
    return 'COMPLETE';
  }
  return 'NONE';
}

export function hasActualSubmittedTechnicalReportCanonical(ticket: any): boolean {
  if (!ticket) return false;
  const tr = ticket.technicalReport;
  if (!tr || typeof tr !== 'object') return false;
  return Boolean(
    String(tr.submittedAt || '').trim() ||
      String(tr.mainCategory || '').trim() ||
      String(tr.workResult || '').trim()
  );
}

export function getTicketCanonicalReportStatusCanonical(ticket: any): CanonicalReportStatus {
  if (!ticket) return 'NONE';
  const latestReport =
    Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0 ? ticket.progressReports[0] : null;
  const tr = ticket.technicalReport;
  const hasActualTechReport = hasActualSubmittedTechnicalReportCanonical(ticket);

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
    const normalized = normalizeCanonicalReportStatusCanonical(c);
    if (normalized !== 'NONE') return normalized;
  }

  return 'NONE';
}

export function getTicketCanonicalApprovalStatusCanonical(ticket: any): CanonicalApprovalStatus {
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

export function getTicketDispatchWoAgentOutcomeCanonical(ticket: any): DispatchApprovalWoAgentStatus | null {
  if (!ticket) return null;
  if (getTicketCanonicalApprovalStatusCanonical(ticket) !== 'APPROVED') return null;

  const fromAgent = normalizeDispatchWoAgentStatusCanonical(ticket.statusWOAgent);
  if (fromAgent) return fromAgent;

  const fromDispatchLabel = normalizeDispatchWoAgentStatusCanonical(ticket.dispatchApprovalStatus);
  if (fromDispatchLabel) return fromDispatchLabel;

  const repStatus = getTicketCanonicalReportStatusCanonical(ticket);
  if (repStatus === 'PENDING') return 'Pending';
  if (repStatus === 'RESCHEDULE') return 'Reschedule';
  if (repStatus === 'CANCEL') return 'Cancel';
  return 'Done';
}

export function isTicketClosedCanonical(ticket: any): boolean {
  if (!ticket) return false;
  if (String(ticket.ticketResult || '').trim().toLowerCase() === 'closed') return true;
  const agent = String(ticket.statusWOAgent || '').trim().toLowerCase();
  if (agent === 'closed') return true;
  if (getTicketCanonicalApprovalStatusCanonical(ticket) === 'APPROVED') return true;
  return false;
}

export function isWoCompletedOrClosedCanonical(ticket: any): boolean {
  if (!ticket || typeof ticket !== 'object') return false;

  const ticketResult = String(ticket.ticketResult || '').trim().toLowerCase();
  const approvalStatus = getTicketCanonicalApprovalStatusCanonical(ticket);

  if (approvalStatus === 'REVISION' && ticketResult !== 'closed') {
    return false;
  }

  if (ticketResult === 'closed') return true;
  if (approvalStatus === 'APPROVED') return true;
  if (ticket.closedAt && String(ticket.closedAt).trim()) return true;

  const agent = String(ticket.statusWOAgent || ticket.status_wo_agent || '').trim().toLowerCase();
  if (['done', 'resolved', 'closed', 'cancel', 'cancelled'].includes(agent)) {
    return true;
  }

  const installer = String(ticket.statusWOInstaller || ticket.status_wo_installer || '').trim().toLowerCase();
  if (['completed', 'installed', 'failed / cancelled', 'cancel', 'cancelled'].includes(installer)) {
    return true;
  }

  return false;
}

export function isInstallerActiveCheckedInUnfinishedCanonical(ticket: any): boolean {
  if (isExcludedTicketCanonical(ticket)) return false;

  if (ticket.checkOutAt && String(ticket.checkOutAt).trim() !== '') {
    return false;
  }
  if (isWoCompletedOrClosedCanonical(ticket)) {
    return false;
  }

  const hasCheckInAt = Boolean(ticket.checkInAt && String(ticket.checkInAt).trim() !== '');
  const workSessionStatus = String(ticket.workSessionStatus || ticket.work_session_status || '')
    .trim()
    .toLowerCase();
  const hasOpenSession =
    Array.isArray(ticket.workSessions) &&
    ticket.workSessions.some(
      (s: any) =>
        s &&
        String(s.status || '').trim().toLowerCase() === 'sedang dikerjakan' &&
        (!s.checkOutAt || String(s.checkOutAt).trim() === '')
    );

  return hasCheckInAt || workSessionStatus === 'sedang dikerjakan' || hasOpenSession;
}

export function isTicketVisibleToInstallerTodayCanonical(
  ticket: any,
  todayWIB: string = getJakartaDateStringCanonical()
): boolean {
  if (isExcludedTicketCanonical(ticket)) return false;

  const refDate = normalizeStrictAppointmentDateCanonical(todayWIB) || getJakartaDateStringCanonical();
  const appDate = getStrictAppointmentDateCanonical(ticket);
  if (appDate && appDate === refDate) {
    return true;
  }

  return isInstallerActiveCheckedInUnfinishedCanonical(ticket);
}

export function isFieldRequestedWoCanonical(ticket: any): boolean {
  if (isExcludedTicketCanonical(ticket)) return false;
  if (!isTicketAssignedCanonical(ticket)) return false;
  if (isTicketClosedCanonical(ticket)) return false;
  if (getTicketCanonicalReportStatusCanonical(ticket) !== 'NONE') return false;
  if (isTicketCheckedInCanonical(ticket) || Boolean(ticket.workStartedAt)) return false;
  return true;
}

export function isTicketUnmappedDistributionCanonical(ticket: any): boolean {
  if (!ticket) return false;
  const ds = String(ticket.distributionStatus || '').trim().toLowerCase();
  if (
    ds === 'unmapped_contractor' ||
    ds === 'unmapped_leader' ||
    ds === 'coverage_mismatch' ||
    ds === 'schedule_not_available'
  ) {
    return true;
  }
  return !String(ticket.leaderName || '').trim() && ds !== 'distributed';
}

/**
 * Mutually exclusive canonical primary stage for a single Work Order.
 * Ensures every WO belongs to exactly one primary lifecycle stage.
 */
export function getCanonicalWoPrimaryStage(ticket: any): CanonicalWoPrimaryStage {
  const approval = getTicketCanonicalApprovalStatusCanonical(ticket);
  const report = getTicketCanonicalReportStatusCanonical(ticket);
  const approvedOutcome = getTicketDispatchWoAgentOutcomeCanonical(ticket);
  const closed = isTicketClosedCanonical(ticket);
  const assigned = isTicketAssignedCanonical(ticket);
  const checkedIn = isTicketCheckedInCanonical(ticket);

  if (closed || approval === 'APPROVED') {
    if (approvedOutcome === 'Cancel' || report === 'CANCEL') return 'cancel';
    if (approvedOutcome === 'Reschedule' || report === 'RESCHEDULE') return 'reschedule';
    if (approvedOutcome === 'Pending' || report === 'PENDING') return 'pending_kendala';
    return 'complete_done';
  }
  if (approval === 'REVISION') return 'revision';
  if (approval === 'BUTUH APPROVAL') return 'butuh_approval';
  if (
    report === 'CANCEL' ||
    ticket?.statusWOInstaller === 'Failed / Cancelled'
  ) {
    return 'cancel';
  }
  if (report === 'RESCHEDULE') return 'reschedule';
  if (report === 'PENDING' || ticket?.statusWOInstaller === 'Pending Technical') {
    return 'pending_kendala';
  }
  if (report === 'COMPLETE' || ticket?.statusWOInstaller === 'Completed' || ticket?.statusWOInstaller === 'Installed') {
    return 'complete_done';
  }
  if (!assigned) return 'unassigned';
  if (checkedIn) return 'checked_in';
  return 'assigned_waiting';
}

// ============================================================================
// 5. UNIFIED KPI FILTER PREDICATE (26 CANONICAL FILTER KEYS)
// ============================================================================

export function matchesKpiFilterCanonical(ticket: any, filterKey: WOKpiFilterKey): boolean {
  if (!ticket || isExcludedTicketCanonical(ticket)) return false;

  const assigned = isTicketAssignedCanonical(ticket);
  const checkedIn = isTicketCheckedInCanonical(ticket);
  const validHouseCheckIn = hasValidHousePhotoCheckInCanonical(ticket);
  const reportStatus = getTicketCanonicalReportStatusCanonical(ticket);
  const approvalStatus = getTicketCanonicalApprovalStatusCanonical(ticket);
  const approvedOutcome = getTicketDispatchWoAgentOutcomeCanonical(ticket);
  const closed = isTicketClosedCanonical(ticket);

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
      return isFieldRequestedWoCanonical(ticket);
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
      return isTicketUnmappedDistributionCanonical(ticket);
    default:
      return true;
  }
}

// ============================================================================
// 6. SHARED KPI AGGREGATORS (IDENTICAL ON BACKEND & FRONTEND)
// ============================================================================

export function computeFieldDispatchCountsCanonical(tickets: any[]): CanonicalFieldDispatchCounts {
  const deduped = dedupeTicketsByCanonicalIdCanonical(tickets || []);
  const result: CanonicalFieldDispatchCounts = {
    checkIn: 0,
    complete: 0,
    requested: 0,
    reschedule: 0,
    pending: 0,
    cancel: 0
  };

  deduped.forEach(t => {
    const reportStatus = getTicketCanonicalReportStatusCanonical(t);
    if (hasValidHousePhotoCheckInCanonical(t)) result.checkIn++;
    if (reportStatus === 'COMPLETE') result.complete++;
    if (isFieldRequestedWoCanonical(t)) result.requested++;
    if (reportStatus === 'RESCHEDULE') result.reschedule++;
    if (reportStatus === 'PENDING') result.pending++;
    if (reportStatus === 'CANCEL') result.cancel++;
  });

  return result;
}

export function computeKpiCountsFromScopedCanonical(scoped: any[]): CanonicalKpiCounts {
  const deduped = dedupeTicketsByCanonicalIdCanonical(scoped || []);
  const counts: CanonicalKpiCounts = {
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
    revisionUnassigned: 0,
    kendalaRevisi: 0,
    closed: 0,
    unmappedDistribution: 0
  };

  deduped.forEach(t => {
    const assigned = isTicketAssignedCanonical(t);
    const checkedIn = isTicketCheckedInCanonical(t);
    const reportStatus = getTicketCanonicalReportStatusCanonical(t);
    const approvalStatus = getTicketCanonicalApprovalStatusCanonical(t);
    const approvedOutcome = getTicketDispatchWoAgentOutcomeCanonical(t);
    const closed = isTicketClosedCanonical(t);
    const unmapped = isTicketUnmappedDistributionCanonical(t);

    if (assigned) counts.assigned++;
    else counts.unassigned++;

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
    } else if (approvalStatus === 'REVISION') {
      counts.revisionRejected++;
    }

    if (matchesKpiFilterCanonical(t, 'revision_unassigned')) counts.revisionUnassigned++;
    if (matchesKpiFilterCanonical(t, 'kendala_revisi')) counts.kendalaRevisi++;

    if (closed) counts.closed++;
    if (unmapped) counts.unmappedDistribution++;
  });

  counts.approvalRatePct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approved / counts.totalToday) * 1000) / 10) : 0;
  counts.completionRatePct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approvedDone / counts.totalToday) * 1000) / 10) : 0;

  return counts;
}

export function matchesContractorAndAreaFilterCanonical(
  ticket: any,
  contractorFilter: string = 'ALL',
  areaFilter: string = 'ALL'
): boolean {
  if (!ticket) return false;
  if (contractorFilter && contractorFilter !== 'ALL') {
    const matchContr = doesContractorScopeMatchCanonical({
      userContractorName: contractorFilter,
      targetContractorId: ticket.contractorId,
      targetContractorName: ticket.contactorName || ticket.contractorName
    });
    if (!matchContr) return false;
  }
  if (areaFilter && areaFilter !== 'ALL') {
    const aName = normScope(ticket.area);
    if (aName !== normScope(areaFilter)) return false;
  }
  return true;
}

export function filterTicketsForKpiDrilldownCanonical<T extends Record<string, any>>(
  scopedTickets: T[],
  options: {
    dateWIB?: string;
    scopeRole?: string;
    contractorFilter?: string;
    areaFilter?: string;
    installerName?: string;
    filterKey?: WOKpiFilterKey;
  } = {}
): T[] {
  const {
    dateWIB,
    scopeRole = '',
    contractorFilter = 'ALL',
    areaFilter = 'ALL',
    installerName,
    filterKey = 'total_today'
  } = options;
  const dedupedAll = dedupeTicketsByCanonicalIdCanonical(scopedTickets || []);
  const normTargetInst = normScope(installerName);

  return dedupedAll.filter(t => {
    if (dateWIB) {
      const appDate = getStrictAppointmentDateCanonical(t);
      const matchesToday = Boolean(appDate && appDate === dateWIB);
      const matchesInstallerCheckInException =
        String(scopeRole || '').toLowerCase() === 'installer' &&
        isInstallerActiveCheckedInUnfinishedCanonical(t);
      if (!matchesToday && !matchesInstallerCheckInException) return false;
    }

    if (!matchesContractorAndAreaFilterCanonical(t, contractorFilter, areaFilter)) {
      return false;
    }

    if (normTargetInst) {
      const tInst = normScope(t.installerName || t.assignedTo);
      if (!tInst || tInst !== normTargetInst) return false;
    }

    return matchesKpiFilterCanonical(t, filterKey);
  });
}

export function computeKpiSummaryCanonical(
  scopedTickets: any[],
  options: {
    dateWIB: string;
    scopeRole: string;
    contractorFilter?: string;
    areaFilter?: string;
  }
): CanonicalKpiSummary {
  const { dateWIB, scopeRole, contractorFilter = 'ALL', areaFilter = 'ALL' } = options;
  const activeTodayTickets = filterTicketsForKpiDrilldownCanonical(scopedTickets || [], {
    dateWIB,
    scopeRole,
    contractorFilter,
    areaFilter,
    filterKey: 'total_today'
  });

  const counts = computeKpiCountsFromScopedCanonical(activeTodayTickets);
  const fieldDispatchCounts = computeFieldDispatchCountsCanonical(activeTodayTickets);

  const vendorMap = new Map<string, any>();
  const areaMap = new Map<string, any>();
  const leaderMap = new Map<string, any>();
  const installerMap = new Map<string, any>();

  activeTodayTickets.forEach(t => {
    const assigned = isTicketAssignedCanonical(t);
    const checkedIn = isTicketCheckedInCanonical(t);
    const reportStatus = getTicketCanonicalReportStatusCanonical(t);
    const approvalStatus = getTicketCanonicalApprovalStatusCanonical(t);
    const approvedOutcome = getTicketDispatchWoAgentOutcomeCanonical(t);
    const closed = isTicketClosedCanonical(t);
    const unmapped = isTicketUnmappedDistributionCanonical(t);

    // Vendor Breakdown
    const vendorName = String(t.contactorName || t.contractorName || 'Tanpa Vendor').trim() || 'Tanpa Vendor';
    if (!vendorMap.has(vendorName)) {
      vendorMap.set(vendorName, {
        contractorId: t.contractorId || undefined,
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
    if (assigned) vb.assigned++;
    else vb.unassigned++;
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

    // Area Breakdown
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

    // Leader Breakdown
    const leaderName = String(t.leaderName || 'Belum Terdistribusi').trim() || 'Belum Terdistribusi';
    const leaderKey = `${leaderName}::${vendorName}`;
    if (!leaderMap.has(leaderKey)) {
      leaderMap.set(leaderKey, {
        leaderName,
        contractorName: vendorName,
        total: 0,
        unassigned: 0,
        assigned: 0,
        checkedInProgress: 0,
        butuhApproval: 0,
        closed: 0
      });
    }
    const lb = leaderMap.get(leaderKey);
    lb.total++;
    if (assigned) lb.assigned++;
    else lb.unassigned++;
    if (checkedIn && !closed && approvalStatus !== 'APPROVED') lb.checkedInProgress++;
    if (approvalStatus === 'BUTUH APPROVAL') lb.butuhApproval++;
    if (closed) lb.closed++;

    // Installer Breakdown
    if (assigned) {
      const installerName = String(t.installerName || t.assignedTo || 'Teknisi').trim() || 'Teknisi';
      const instKey = `${installerName}::${vendorName}`;
      if (!installerMap.has(instKey)) {
        installerMap.set(instKey, {
          installerName,
          contractorName: vendorName,
          area: areaName,
          total: 0,
          checkedInProgress: 0,
          butuhApproval: 0,
          approved: 0,
          approvedDone: 0,
          revisionRejected: 0,
          closed: 0
        });
      }
      const ib = installerMap.get(instKey);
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

  return {
    dateWIB,
    generatedAt: new Date().toISOString(),
    scopeRole,
    contractorFilter: contractorFilter || 'ALL',
    areaFilter: areaFilter || 'ALL',
    counts,
    fieldDispatchCounts,
    byVendor: Array.from(vendorMap.values()).sort((a, b) => b.total - a.total),
    byArea: Array.from(areaMap.values()).sort((a, b) => b.total - a.total),
    byLeader: Array.from(leaderMap.values()).sort((a, b) => b.total - a.total),
    byInstaller: Array.from(installerMap.values()).sort((a, b) => b.total - a.total)
  };
}

export interface SharedOperationalMetricsCanonical<T = any> {
  counts: CanonicalKpiCounts;
  fieldDispatchCounts: CanonicalFieldDispatchCounts;
  unassignedTickets: T[];
  otwAssignedCount: number;
  kendalaRevisiCount: number;
  pendingTechnicalCount: number;
  completedAvgDurationMin: number;
  houseValidCount: number;
  houseEligibleCount: number;
  houseGeotagPct: number | null;
  submittedReportsCount: number;
  ftrNumerator: number;
  ftrDenominator: number;
  ftrRatePct: number | null;
  slaPct: number | null;
  approvalRatePct: number | null;
  rxDbmValues: number[];
}

export function computeSharedOperationalMetricsCanonical<T extends Record<string, any>>(
  tickets: T[]
): SharedOperationalMetricsCanonical<T> {
  const deduped = dedupeTicketsByCanonicalIdCanonical(tickets || []);
  const counts = computeKpiCountsFromScopedCanonical(deduped);
  const fieldDispatchCounts = computeFieldDispatchCountsCanonical(deduped);
  const unassignedTickets: T[] = [];

  let otwAssignedCount = 0;
  let kendalaRevisiCount = 0;
  let pendingTechnicalCount = 0;
  let houseValidCount = 0;
  let houseEligibleCount = 0;
  let submittedReportsCount = 0;
  let ftrNumerator = 0;
  const durationMinsList: number[] = [];
  const rxDbmValues: number[] = [];

  deduped.forEach(t => {
    const assigned = isTicketAssignedCanonical(t);
    const checkedIn = isTicketCheckedInCanonical(t);
    const approval = getTicketCanonicalApprovalStatusCanonical(t);
    const rep = getTicketCanonicalReportStatusCanonical(t);
    const closed = isTicketClosedCanonical(t);
    const isKendala = matchesKpiFilterCanonical(t, 'kendala_revisi');
    const hasProgressReports = Array.isArray(t.progressReports) && t.progressReports.length > 0;
    const hasSubmittedReport =
      approval !== 'NONE' ||
      rep !== 'NONE' ||
      hasActualSubmittedTechnicalReportCanonical(t) ||
      hasProgressReports;

    if (!assigned) {
      unassignedTickets.push(t);
    }

    if (checkedIn || closed || approval !== 'NONE') {
      houseEligibleCount += 1;
      const validHouse =
        t.houseLocation?.geotagStatus === 'valid' ||
        t.technicalReport?.photoSlots?.some(
          (s: any) => s.slotKey === 'customer_house' && s.geotagStatus === 'valid'
        ) ||
        isValidGeoCoordPairCanonical(t.houseLocation?.latitude, t.houseLocation?.longitude);
      if (validHouse) houseValidCount += 1;
    }

    if (hasSubmittedReport) {
      submittedReportsCount += 1;
      const hasRevisionHistory =
        Array.isArray(t.approvalHistory) &&
        t.approvalHistory.some(
          (ah: any) =>
            ah &&
            (ah.actionType === 'REVISION_REQUESTED' ||
              String(ah.newStatus || '').toUpperCase().includes('REJECT') ||
              String(ah.newStatus || '').toUpperCase().includes('REVISI'))
        );
      const isCleanFirstTime =
        approval !== 'REVISION' &&
        !hasRevisionHistory &&
        !t.rejectedAt &&
        rep !== 'CANCEL' &&
        rep !== 'PENDING' &&
        rep !== 'RESCHEDULE';
      if (isCleanFirstTime) {
        ftrNumerator += 1;
      }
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
    durationMinsList.length > 0 ? durationMinsList.reduce((a, b) => a + b, 0) / durationMinsList.length : 0;

  const houseGeotagPct =
    houseEligibleCount > 0 ? Math.round((houseValidCount / houseEligibleCount) * 1000) / 10 : null;
  const ftrDenominator = submittedReportsCount;
  const ftrRatePct =
    ftrDenominator > 0 ? Math.round((ftrNumerator / ftrDenominator) * 1000) / 10 : null;
  const slaPct = counts.totalToday > 0 ? counts.completionRatePct : null;
  const approvalRatePct = counts.totalToday > 0 ? counts.approvalRatePct : null;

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
    houseGeotagPct,
    submittedReportsCount,
    ftrNumerator,
    ftrDenominator,
    ftrRatePct,
    slaPct,
    approvalRatePct,
    rxDbmValues
  };
}

// ============================================================================
// 7. KPI FRESHNESS STATE RESOLVER (LIVE / STALE / ESTIMASI / ERROR)
// ============================================================================

export function resolveKpiFreshnessStatus(params: {
  kpiSummary: CanonicalKpiSummary | null | undefined;
  kpiError: string | null | undefined;
  isMatchedFilter?: boolean;
  hasLocalTickets?: boolean;
}): KpiFreshnessStatus {
  const { kpiSummary, kpiError, isMatchedFilter = true, hasLocalTickets = false } = params;
  const hasError = Boolean(kpiError && String(kpiError).trim());

  if (kpiSummary && isMatchedFilter) {
    return hasError ? 'STALE' : 'LIVE';
  }
  if (hasError && !kpiSummary) {
    return 'ERROR';
  }
  if (kpiSummary && !isMatchedFilter) {
    return hasError ? 'STALE' : 'ESTIMASI';
  }
  if (hasLocalTickets) {
    return hasError ? 'STALE' : 'ESTIMASI';
  }
  return hasError ? 'ERROR' : 'ESTIMASI';
}
