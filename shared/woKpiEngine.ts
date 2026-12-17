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

export const ALL_WO_KPI_FILTER_KEYS: readonly WOKpiFilterKey[] = [
  'total_today',
  'unassigned',
  'assigned',
  'not_checked_in',
  'checked_in_progress',
  'report_pending',
  'report_complete',
  'report_reschedule',
  'report_cancel',
  'butuh_approval',
  'approved',
  'approved_done',
  'approved_pending',
  'approved_reschedule',
  'approved_cancel',
  'revision_rejected',
  'revision_unassigned',
  'kendala_revisi',
  'closed',
  'unmapped_distribution',
  'field_checkin',
  'field_complete',
  'field_requested',
  'field_reschedule',
  'field_pending',
  'field_cancel'
] as const;

export const VALID_WO_KPI_FILTER_KEYS: ReadonlySet<WOKpiFilterKey> = new Set(ALL_WO_KPI_FILTER_KEYS);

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
  approvalRatePct: number | null;
  completionRatePct: number | null;
  revisionRejected: number;
  revisionUnassigned: number;
  kendalaRevisi: number;
  closed: number;
  unmappedDistribution: number;
}

export type FieldKpiMetricCategory = 'activity_non_exclusive' | 'report_status_exclusive' | 'operational_initial_status';

export interface FieldKpiSemanticDefinition {
  key: 'field_checkin' | 'field_complete' | 'field_requested' | 'field_reschedule' | 'field_pending' | 'field_cancel';
  category: FieldKpiMetricCategory;
  mutuallyExclusiveWithOthers: boolean;
  canSumIntoUniqueTotal: boolean;
  summary: string;
}

/**
 * Definisi resmi sifat 6 KPI Field MoraJaws:
 * - `field_checkin` bersifat AKTIVITAS (non-eksklusif): WO yang memiliki bukti check-in sah
 *   (checkInAt + foto customer_house + GPS valid != 0,0) tetap dihitung di `field_checkin`
 *   walaupun kemudian sudah memiliki status laporan Complete/Pending/Reschedule/Cancel.
 * - `field_complete`, `field_pending`, `field_reschedule`, `field_cancel` bersifat STATUS LAPORAN
 *   yang saling eksklusif satu sama lain (tepat satu status laporan kanonik per WO).
 * - `field_requested` adalah status operasional awal (sudah assign, belum check-in, belum workStartedAt,
 *   belum closed, belum ada laporan).
 * - Keenam angka TIDAK BOLEH dijumlahkan menjadi Total WO unik karena `field_checkin` dapat beririsan
 *   dengan status laporan.
 */
export const KPI_FIELD_METRIC_SEMANTICS: Record<FieldKpiSemanticDefinition['key'], FieldKpiSemanticDefinition> = {
  field_checkin: {
    key: 'field_checkin',
    category: 'activity_non_exclusive',
    mutuallyExclusiveWithOthers: false,
    canSumIntoUniqueTotal: false,
    summary: 'Aktivitas check-in sah (foto rumah + GPS valid). Dapat beririsan dengan status laporan; jangan dijumlahkan ke total WO unik.'
  },
  field_complete: {
    key: 'field_complete',
    category: 'report_status_exclusive',
    mutuallyExclusiveWithOthers: true,
    canSumIntoUniqueTotal: false,
    summary: 'Status laporan kanonik COMPLETE (eksklusif terhadap Pending, Reschedule, dan Cancel).'
  },
  field_requested: {
    key: 'field_requested',
    category: 'operational_initial_status',
    mutuallyExclusiveWithOthers: true,
    canSumIntoUniqueTotal: false,
    summary: 'WO sudah assign, belum closed, belum check-in, dan belum memiliki laporan.'
  },
  field_reschedule: {
    key: 'field_reschedule',
    category: 'report_status_exclusive',
    mutuallyExclusiveWithOthers: true,
    canSumIntoUniqueTotal: false,
    summary: 'Status laporan kanonik RESCHEDULE (eksklusif terhadap Complete, Pending, dan Cancel).'
  },
  field_pending: {
    key: 'field_pending',
    category: 'report_status_exclusive',
    mutuallyExclusiveWithOthers: true,
    canSumIntoUniqueTotal: false,
    summary: 'Status laporan kanonik PENDING (eksklusif terhadap Complete, Reschedule, dan Cancel).'
  },
  field_cancel: {
    key: 'field_cancel',
    category: 'report_status_exclusive',
    mutuallyExclusiveWithOthers: true,
    canSumIntoUniqueTotal: false,
    summary: 'Status laporan kanonik CANCEL (eksklusif terhadap Complete, Pending, dan Reschedule).'
  }
};

export interface CanonicalKpiSummary {
  dateWIB: string;
  generatedAt: string;
  scopeRole: string;
  scopeUserId?: string;
  scopeContractorId?: string | null;
  scopeContractor?: string | null;
  scopeArea?: string | null;
  contractorFilter: string;
  areaFilter: string;
  dataCompleteness?: 'COMPLETE' | 'INCOMPLETE';
  completenessWarning?: string;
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

const INVALID_IDENTIFIER_TOKENS = new Set([
  'null',
  'undefined',
  'nan',
  '-',
  '—',
  '–',
  'n/a',
  'na',
  'none',
  'unknown'
]);

const AMBIGUOUS_SCOPE_TOKENS = new Set([
  ...INVALID_IDENTIFIER_TOKENS,
  'all',
  '*',
  'any',
  'semua',
  'semua area',
  'semua vendor',
  'semua contractor',
  'semua kontraktor'
]);

function normalizeCanonicalRecordId(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (INVALID_IDENTIFIER_TOKENS.has(lower)) return '';
  return lower;
}

function normalizeCanonicalWoNumber(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (INVALID_IDENTIFIER_TOKENS.has(lower)) return '';
  return trimmed.toUpperCase().replace(/\s+/g, '');
}

function parseEpochMsSafe(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  const str = String(raw).trim();
  if (!str) return null;
  const ms = Date.parse(str);
  return Number.isNaN(ms) ? null : ms;
}

function getTicketRecencyMs(ticket: any): number {
  if (!ticket || typeof ticket !== 'object') return -1;
  const explicitUpdated =
    parseEpochMsSafe(ticket.updatedAt) ?? parseEpochMsSafe(ticket.updated_at);
  if (explicitUpdated !== null) return explicitUpdated;

  const lifecycleCandidates = [
    ticket.deletedAt,
    ticket.deleted_at,
    ticket.archivedAt,
    ticket.archived_at,
    ticket.closedAt,
    ticket.closed_at,
    ticket.approvedAt,
    ticket.approved_at,
    ticket.rejectedAt,
    ticket.rejected_at,
    ticket.technicalReport?.submittedAt,
    ticket.checkOutAt,
    ticket.checkInAt,
    ticket.createdAt,
    ticket.created_at
  ];
  let best = -1;
  for (const c of lifecycleCandidates) {
    const ms = parseEpochMsSafe(c);
    if (ms !== null && ms > best) best = ms;
  }
  return best;
}

function getTicketCompletenessScore(ticket: any): number {
  if (!ticket || typeof ticket !== 'object') return 0;
  let score = 0;
  if (normalizeCanonicalRecordId(ticket.id)) score += 10;
  if (normalizeCanonicalWoNumber(ticket.woNumber || ticket.wo_number)) score += 6;
  const approval = getTicketCanonicalApprovalStatusCanonical(ticket);
  if (approval === 'APPROVED') score += 8;
  else if (approval === 'BUTUH APPROVAL' || approval === 'REVISION') score += 6;
  if (getTicketCanonicalReportStatusCanonical(ticket) !== 'NONE') score += 5;
  if (hasActualSubmittedTechnicalReportCanonical(ticket)) score += 5;
  if (Array.isArray(ticket.progressReports) && ticket.progressReports.length > 0) score += 4;
  if (hasValidHousePhotoCheckInCanonical(ticket)) score += 4;
  else if (isTicketCheckedInCanonical(ticket)) score += 2;
  if (isTicketAssignedCanonical(ticket)) score += 2;
  if (normScopeIdentity(ticket.contractorId)) score += 2;
  if (normScopeIdentity(ticket.area)) score += 1;
  if (getStrictAppointmentDateCanonical(ticket)) score += 1;
  return score;
}

function pickPreferredTicketRecordCanonical<T extends Record<string, any>>(existing: T, candidate: T): T {
  const existTs = getTicketRecencyMs(existing);
  const candTs = getTicketRecencyMs(candidate);
  if (candTs !== existTs) {
    return candTs > existTs ? candidate : existing;
  }

  const existHasId = Boolean(normalizeCanonicalRecordId(existing.id));
  const candHasId = Boolean(normalizeCanonicalRecordId(candidate.id));
  if (candHasId !== existHasId) {
    return candHasId ? candidate : existing;
  }

  const existScore = getTicketCompletenessScore(existing);
  const candScore = getTicketCompletenessScore(candidate);
  if (candScore !== existScore) {
    return candScore > existScore ? candidate : existing;
  }

  const existId = normalizeCanonicalRecordId(existing.id);
  const candId = normalizeCanonicalRecordId(candidate.id);
  if (candId !== existId) {
    return candId > existId ? candidate : existing;
  }

  const existWo = normalizeCanonicalWoNumber(existing.woNumber || existing.wo_number);
  const candWo = normalizeCanonicalWoNumber(candidate.woNumber || candidate.wo_number);
  return candWo > existWo ? candidate : existing;
}

export interface TicketDedupeDiagnostics {
  inputCount: number;
  outputCount: number;
  excludedCount: number;
  invalidKeyCount: number;
  duplicateIdCount: number;
  duplicateWoNumberCount: number;
}

export function isExcludedTicketCanonical(ticket: any): boolean {
  if (!ticket || typeof ticket !== 'object') return true;
  if (
    Boolean(ticket.isDeleted) ||
    Boolean(ticket.is_deleted) ||
    Boolean(ticket.isArchived) ||
    Boolean(ticket.is_archived)
  ) {
    return true;
  }
  if (
    (typeof ticket.deletedAt === 'string' && ticket.deletedAt.trim() !== '') ||
    (typeof ticket.deleted_at === 'string' && ticket.deleted_at.trim() !== '') ||
    (typeof ticket.archivedAt === 'string' && ticket.archivedAt.trim() !== '') ||
    (typeof ticket.archived_at === 'string' && ticket.archived_at.trim() !== '')
  ) {
    return true;
  }
  return false;
}

/**
 * Non-destructive, deterministic, order-invariant WO deduplication for KPI calculation.
 *
 * Policy:
 * 1. Excludes archived/deleted records (and suppresses stale active twins when a tombstone is newer,
 *    or equal-or-newer for the exact same DB record ID).
 * 2. Drops records that have neither a valid DB `id` nor a valid `woNumber` (placeholders such as
 *    "null", "undefined", "-", "N/A" are rejected).
 * 3. Uses DB `id` as primary record identity and normalized `woNumber` as consistent fallback identity.
 * 4. Merges records with DIFFERENT DB `id`s that share the SAME normalized `woNumber` so a single WO
 *    is never double-counted in KPI metrics.
 * 5. Conflict winner is strictly deterministic and independent of input array order:
 *    newer timestamp (`updatedAt` / lifecycle fallback) -> has valid DB `id` -> higher data richness
 *    -> deterministic lexicographic ID tie-break.
 */
export function dedupeTicketsWithDiagnosticsCanonical<T extends Record<string, any>>(
  tickets: T[]
): { tickets: T[]; stats: TicketDedupeDiagnostics } {
  const input = Array.isArray(tickets) ? tickets : [];
  const stats: TicketDedupeDiagnostics = {
    inputCount: input.length,
    outputCount: 0,
    excludedCount: 0,
    invalidKeyCount: 0,
    duplicateIdCount: 0,
    duplicateWoNumberCount: 0
  };

  const tombstoneById = new Map<string, number>();
  const tombstoneByWo = new Map<string, number>();

  for (const t of input) {
    if (!t || typeof t !== 'object') {
      stats.excludedCount++;
      continue;
    }
    if (isExcludedTicketCanonical(t)) {
      stats.excludedCount++;
      const recId = normalizeCanonicalRecordId(t.id);
      const woKey = normalizeCanonicalWoNumber(t.woNumber || t.wo_number);
      const ts = getTicketRecencyMs(t);
      if (recId) {
        const prev = tombstoneById.get(recId);
        if (prev === undefined || ts > prev) tombstoneById.set(recId, ts);
      }
      if (woKey) {
        const prev = tombstoneByWo.get(woKey);
        if (prev === undefined || ts > prev) tombstoneByWo.set(woKey, ts);
      }
    }
  }

  const slots: Array<T | null> = [];
  const byId = new Map<string, number>();
  const byWo = new Map<string, number>();

  const rebindSlot = (oldIdx: number, newIdx: number) => {
    for (const [k, v] of byId.entries()) {
      if (v === oldIdx) byId.set(k, newIdx);
    }
    for (const [k, v] of byWo.entries()) {
      if (v === oldIdx) byWo.set(k, newIdx);
    }
    slots[oldIdx] = null;
  };

  for (const t of input) {
    if (isExcludedTicketCanonical(t)) continue;
    const recId = normalizeCanonicalRecordId(t.id);
    const woKey = normalizeCanonicalWoNumber(t.woNumber || t.wo_number);
    if (!recId && !woKey) {
      stats.invalidKeyCount++;
      continue;
    }

    const activeTs = getTicketRecencyMs(t);
    if (recId && tombstoneById.has(recId) && tombstoneById.get(recId)! >= activeTs) {
      stats.excludedCount++;
      continue;
    }
    if (woKey && tombstoneByWo.has(woKey) && tombstoneByWo.get(woKey)! > activeTs) {
      stats.excludedCount++;
      continue;
    }

    const existingIdIdx = recId ? byId.get(recId) : undefined;
    const existingWoIdx = woKey ? byWo.get(woKey) : undefined;

    if (existingIdIdx === undefined && existingWoIdx === undefined) {
      const idx = slots.length;
      slots.push(t);
      if (recId) byId.set(recId, idx);
      if (woKey) byWo.set(woKey, idx);
    } else if (existingIdIdx !== undefined && existingWoIdx === undefined) {
      stats.duplicateIdCount++;
      slots[existingIdIdx] = pickPreferredTicketRecordCanonical(slots[existingIdIdx]!, t);
      if (woKey) byWo.set(woKey, existingIdIdx);
    } else if (existingIdIdx === undefined && existingWoIdx !== undefined) {
      stats.duplicateWoNumberCount++;
      slots[existingWoIdx] = pickPreferredTicketRecordCanonical(slots[existingWoIdx]!, t);
      if (recId) byId.set(recId, existingWoIdx);
    } else if (existingIdIdx === existingWoIdx) {
      stats.duplicateIdCount++;
      slots[existingIdIdx!] = pickPreferredTicketRecordCanonical(slots[existingIdIdx!]!, t);
    } else {
      // Candidate bridges two previously separate slots (one by ID, one by WO number)
      stats.duplicateWoNumberCount++;
      const mergedExisting = pickPreferredTicketRecordCanonical(slots[existingIdIdx!]!, slots[existingWoIdx!]!);
      const winner = pickPreferredTicketRecordCanonical(mergedExisting, t);
      const targetIdx = Math.min(existingIdIdx!, existingWoIdx!);
      const droppedIdx = Math.max(existingIdIdx!, existingWoIdx!);
      slots[targetIdx] = winner;
      rebindSlot(droppedIdx, targetIdx);
      if (recId) byId.set(recId, targetIdx);
      if (woKey) byWo.set(woKey, targetIdx);
    }
  }

  const deduped = slots.filter((item): item is T => item !== null);
  stats.outputCount = deduped.length;
  return { tickets: deduped, stats };
}

export function dedupeTicketsByCanonicalIdCanonical<T extends Record<string, any>>(tickets: T[]): T[] {
  return dedupeTicketsWithDiagnosticsCanonical(tickets).tickets;
}

// ============================================================================
// 3. SCOPE & RBAC HELPERS (100% PARITY WITH BACKEND `checkTicketAccess`)
// ============================================================================

function normScope(val?: unknown): string {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normScopeIdentity(val?: unknown): string {
  const n = normScope(val);
  if (!n || AMBIGUOUS_SCOPE_TOKENS.has(n)) return '';
  return n;
}

/**
 * Strict normalized scope text equality.
 * Never performs substring (`includes`) matching and rejects empty/ambiguous wildcard tokens.
 */
export function isScopeTextMatchCanonical(a?: unknown, b?: unknown): boolean {
  const na = normScopeIdentity(a);
  const nb = normScopeIdentity(b);
  if (!na || !nb) return false;
  return na === nb;
}

/**
 * Strict contractor scope matching:
 * 1. Fail-closed when either side lacks a valid non-ambiguous contractor identity.
 * 2. When BOTH sides have `contractorId`, `contractorId` is authoritative: differing IDs ALWAYS return false
 *    even if contractor names are identical or similar.
 * 3. Name matching is used ONLY as fallback when at least one side has no `contractorId`, using strict
 *    normalized exact equality (no substring `includes()`).
 * 4. Cross-field exact match (ID === Name) is allowed ONLY when the opposite side has no `contractorId`
 *    or only supplied a single raw identifier token.
 */
export function doesContractorScopeMatchCanonical(input: {
  userContractorId?: string | null;
  userContractorName?: string | null;
  targetContractorId?: string | null;
  targetContractorName?: string | null;
}): boolean {
  const uId = normScopeIdentity(input.userContractorId);
  const uName = normScopeIdentity(input.userContractorName);
  const tId = normScopeIdentity(input.targetContractorId);
  const tName = normScopeIdentity(input.targetContractorName);

  if (!uId && !uName) return false;
  if (!tId && !tName) return false;

  // Priority 1: Both IDs present -> strictly authoritative (never fall through to name on mismatch)
  if (uId && tId) {
    return uId === tId;
  }

  // Priority 2: Safe exact normalized name fallback when at least one side lacks contractorId
  if (uName && tName) {
    return uName === tName;
  }

  // Priority 3: Exact identifier match when one side only carries the raw contractor identifier in the name slot
  if (uId && !tId && tName) {
    return uId === tName;
  }
  if (tId && !uId && uName) {
    return uName === tId;
  }

  return false;
}

/**
 * Strict Area scope matching:
 * Fail-closed when either userArea or targetArea is empty or ambiguous (e.g. "all", "*", "-").
 * Never widens access via substring matching ("Bandung 01" will NOT match "Bandung 010").
 */
export function doesAreaScopeMatchCanonical(userArea?: string | null, targetArea?: string | null): boolean {
  const ua = normScopeIdentity(userArea);
  const ta = normScopeIdentity(targetArea);
  if (!ua || !ta) return false;
  return ua === ta;
}

export function hasValidLeaderScopeCanonical(
  user: { role?: string; contractorId?: string | null; contractor?: string | null; area?: string | null } | null | undefined
): boolean {
  if (!user) return false;
  const role = String(user.role || '').trim().toLowerCase();
  if (role === 'super_admin' || role === 'dispatch') return true;
  if (role !== 'leader') return false;
  const hasContractor = Boolean(normScopeIdentity(user.contractorId) || normScopeIdentity(user.contractor));
  const hasArea = Boolean(normScopeIdentity(user.area));
  return hasContractor && hasArea;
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
  if (!userId || !normScopeIdentity(userId)) return false;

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
      return false;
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
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approved / counts.totalToday) * 1000) / 10) : null;
  counts.completionRatePct =
    counts.totalToday > 0 ? Math.min(100, Math.round((counts.approvedDone / counts.totalToday) * 1000) / 10) : null;

  return counts;
}

export function matchesContractorAndAreaFilterCanonical(
  ticket: any,
  contractorFilter: string = 'ALL',
  areaFilter: string = 'ALL'
): boolean {
  if (!ticket) return false;
  if (contractorFilter && contractorFilter !== 'ALL') {
    const matchContrById = isScopeTextMatchCanonical(contractorFilter, ticket.contractorId);
    const matchContrByName = isScopeTextMatchCanonical(
      contractorFilter,
      ticket.contractorName || ticket.contactorName
    );
    if (!matchContrById && !matchContrByName) return false;
  }
  if (areaFilter && areaFilter !== 'ALL') {
    if (!isScopeTextMatchCanonical(ticket.area, areaFilter)) return false;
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

export interface CanonicalKpiDrilldownPayload<T = any> {
  tickets: T[];
  total: number;
  totalUnfiltered: number;
  page: number;
  limit: number | 'ALL';
  totalPages: number;
  filterKey: WOKpiFilterKey;
  dateWIB: string;
  contractorFilter: string;
  areaFilter: string;
  installerName?: string;
  scopeRole: string;
}

function getKpiDrilldownSortComparable(ticket: any, sortBy: string): string | number {
  if (!ticket) return '';
  switch (sortBy) {
    case 'woNumber':
      return String(ticket.woNumber || ticket.workOrderNumber || '').toLowerCase();
    case 'customerName':
      return String(ticket.customerName || '').toLowerCase();
    case 'contractor':
      return String(ticket.contactorName || ticket.contractorName || '').toLowerCase();
    case 'area':
      return String(ticket.area || '').toLowerCase();
    case 'picDispatch':
      return String(ticket.approvedBy || ticket.rejectedBy || '').toLowerCase();
    case 'approvalDate': {
      const ts = Date.parse(String(ticket.approvedAt || ticket.rejectedAt || ticket.updatedAt || ticket.createdAt || ''));
      return Number.isFinite(ts) ? ts : 0;
    }
    case 'appointmentDate':
      return String(getStrictAppointmentDateCanonical(ticket) || '');
    case 'installerName':
      return String(ticket.installerName || ticket.assignedTo || '').toLowerCase();
    case 'workStatus':
      return String(
        ticket.statusWOAgent ||
          ticket.approvalStatus ||
          ticket.reportStatusLabel ||
          ticket.statusWOInstaller ||
          ''
      ).toLowerCase();
    case 'checkInAt': {
      const ts = Date.parse(String(ticket.checkInAt || ''));
      return Number.isFinite(ts) ? ts : 0;
    }
    case 'updatedAt':
    default: {
      const ts = Date.parse(String(ticket.updatedAt || ticket.createdAt || ''));
      return Number.isFinite(ts) ? ts : 0;
    }
  }
}

export function buildKpiDrilldownPayloadCanonical<T extends Record<string, any>>(
  scopedTickets: T[],
  options: {
    filterKey: WOKpiFilterKey;
    dateWIB: string;
    scopeRole?: string;
    contractorFilter?: string;
    areaFilter?: string;
    installerName?: string;
    search?: string;
    sortBy?: string;
    sortDir?: 'asc' | 'desc' | string;
    page?: number;
    limit?: number | 'ALL' | string;
  }
): CanonicalKpiDrilldownPayload<T> {
  const {
    filterKey,
    dateWIB,
    scopeRole = '',
    contractorFilter = 'ALL',
    areaFilter = 'ALL',
    installerName,
    search = '',
    sortBy = 'updatedAt',
    sortDir = 'desc',
    page = 1,
    limit = 25
  } = options;

  const drilldownMatched = filterTicketsForKpiDrilldownCanonical(scopedTickets || [], {
    dateWIB,
    scopeRole,
    contractorFilter,
    areaFilter,
    installerName,
    filterKey
  });

  const totalUnfiltered = drilldownMatched.length;
  const q = String(search || '').trim().toLowerCase();

  const searched = q
    ? drilldownMatched.filter(t => {
        const hay = [
          t.woNumber,
          t.workOrderNumber,
          t.idCustomer,
          t.customerId,
          t.ticketNumber,
          t.customerName,
          t.customerPhone,
          t.area,
          t.clusterName,
          t.contactorName,
          t.contractorName,
          t.installerName,
          t.assignedTo,
          t.approvedBy,
          t.rejectedBy,
          t.address,
          t.streetName,
          t.fdtCode,
          t.fatCode,
          t.statusWOAgent,
          t.statusWOInstaller,
          t.reportStatusLabel
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
    : drilldownMatched;

  const total = searched.length;
  const dirMul = String(sortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
  const effectiveSortBy = String(sortBy || 'updatedAt').trim() || 'updatedAt';

  const sorted = searched.slice().sort((a, b) => {
    const va = getKpiDrilldownSortComparable(a, effectiveSortBy);
    const vb = getKpiDrilldownSortComparable(b, effectiveSortBy);
    let cmp = 0;
    if (typeof va === 'number' && typeof vb === 'number') {
      cmp = va - vb;
    } else {
      cmp = String(va).localeCompare(String(vb), 'id', { numeric: true });
    }
    if (cmp !== 0) return cmp * dirMul;
    return String(a.woNumber || a.id || '').localeCompare(String(b.woNumber || b.id || ''), 'id', { numeric: true });
  });

  const isAll = String(limit).toUpperCase() === 'ALL';
  if (isAll) {
    return {
      tickets: sorted,
      total,
      totalUnfiltered,
      page: 1,
      limit: 'ALL',
      totalPages: 1,
      filterKey,
      dateWIB,
      contractorFilter: contractorFilter || 'ALL',
      areaFilter: areaFilter || 'ALL',
      ...(installerName ? { installerName } : {}),
      scopeRole
    };
  }

  const parsedLimit = Number(limit);
  const safeLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(500, Math.floor(parsedLimit)) : 25;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const parsedPage = Number(page);
  const safePage = Number.isFinite(parsedPage) && parsedPage > 0 ? Math.min(Math.floor(parsedPage), totalPages) : 1;
  const startIdx = (safePage - 1) * safeLimit;

  return {
    tickets: sorted.slice(startIdx, startIdx + safeLimit),
    total,
    totalUnfiltered,
    page: safePage,
    limit: safeLimit,
    totalPages,
    filterKey,
    dateWIB,
    contractorFilter: contractorFilter || 'ALL',
    areaFilter: areaFilter || 'ALL',
    ...(installerName ? { installerName } : {}),
    scopeRole
  };
}

export function computeKpiSummaryCanonical(
  scopedTickets: any[],
  options: {
    dateWIB: string;
    scopeRole: string;
    scopeUserId?: string;
    scopeContractorId?: string | null;
    scopeContractor?: string | null;
    scopeArea?: string | null;
    contractorFilter?: string;
    areaFilter?: string;
    dataCompleteness?: 'COMPLETE' | 'INCOMPLETE';
    completenessWarning?: string;
  }
): CanonicalKpiSummary {
  const {
    dateWIB,
    scopeRole,
    scopeUserId,
    scopeContractorId,
    scopeContractor,
    scopeArea,
    contractorFilter = 'ALL',
    areaFilter = 'ALL',
    dataCompleteness = 'COMPLETE',
    completenessWarning
  } = options;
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
    ...(scopeUserId !== undefined ? { scopeUserId } : {}),
    ...(scopeContractorId !== undefined ? { scopeContractorId } : {}),
    ...(scopeContractor !== undefined ? { scopeContractor } : {}),
    ...(scopeArea !== undefined ? { scopeArea } : {}),
    contractorFilter: contractorFilter || 'ALL',
    areaFilter: areaFilter || 'ALL',
    dataCompleteness,
    ...(completenessWarning ? { completenessWarning } : {}),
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
// 7. METRIC FORMATTING & KPI FRESHNESS STATE RESOLVER
// ============================================================================

/**
 * Formats a KPI percentage strictly distinguishing:
 * - hard error -> "ERROR"
 * - unavailable prerequisite (e.g. quota config missing) -> "Belum tersedia"
 * - zero denominator / null -> "—" (or custom naLabel such as "N/A")
 * - valid zero -> "0%"
 */
export function formatKpiMetricPct(
  value: number | null | undefined,
  options: {
    isError?: boolean;
    isUnavailable?: boolean;
    unavailableLabel?: string;
    naLabel?: string;
  } = {}
): string {
  if (options.isError) return 'ERROR';
  if (options.isUnavailable) return options.unavailableLabel ?? 'Belum tersedia';
  if (value === null || value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
    return options.naLabel ?? '—';
  }
  return `${value}%`;
}

/**
 * Verifies whether a cached backend KPI summary strictly matches the active user,
 * role, scope identity, operational WIB date, and contractor/area filters.
 */
export function isKpiSummaryMatchedCanonical(
  kpiSummary: CanonicalKpiSummary | null | undefined,
  expected: {
    dateWIB: string;
    scopeRole?: string | null;
    scopeUserId?: string | null;
    scopeContractorId?: string | null;
    scopeContractor?: string | null;
    scopeArea?: string | null;
    contractorFilter?: string;
    areaFilter?: string;
  }
): boolean {
  if (!kpiSummary) return false;
  if (kpiSummary.dateWIB !== expected.dateWIB) return false;

  const expectedRole = normScope(expected.scopeRole);
  const summaryRole = normScope(kpiSummary.scopeRole);
  if (expectedRole && summaryRole !== expectedRole) return false;

  if (kpiSummary.scopeUserId && expected.scopeUserId && kpiSummary.scopeUserId !== expected.scopeUserId) {
    return false;
  }

  if (expectedRole === 'leader') {
    if (
      (kpiSummary.scopeContractorId || kpiSummary.scopeContractor) &&
      !doesContractorScopeMatchCanonical({
        userContractorId: expected.scopeContractorId,
        userContractorName: expected.scopeContractor,
        targetContractorId: kpiSummary.scopeContractorId,
        targetContractorName: kpiSummary.scopeContractor
      })
    ) {
      return false;
    }
    if (kpiSummary.scopeArea && !doesAreaScopeMatchCanonical(expected.scopeArea, kpiSummary.scopeArea)) {
      return false;
    }
  }

  if (expected.contractorFilter !== undefined) {
    const expC = expected.contractorFilter || 'ALL';
    const sumC = kpiSummary.contractorFilter || 'ALL';
    if (expC === 'ALL' || sumC === 'ALL') {
      if (expC !== sumC) return false;
    } else if (!isScopeTextMatchCanonical(expC, sumC)) {
      return false;
    }
  }

  if (expected.areaFilter !== undefined) {
    const expA = expected.areaFilter || 'ALL';
    const sumA = kpiSummary.areaFilter || 'ALL';
    if (expA === 'ALL' || sumA === 'ALL') {
      if (expA !== sumA) return false;
    } else if (!isScopeTextMatchCanonical(expA, sumA)) {
      return false;
    }
  }

  return true;
}

export function resolveKpiFreshnessStatus(params: {
  kpiSummary: CanonicalKpiSummary | null | undefined;
  kpiError: string | null | undefined;
  isMatchedFilter?: boolean;
  hasLocalTickets?: boolean;
  isRefreshing?: boolean;
}): KpiFreshnessStatus {
  const {
    kpiSummary,
    kpiError,
    isMatchedFilter = true,
    hasLocalTickets = false,
    isRefreshing = false
  } = params;
  const hasError = Boolean(kpiError && String(kpiError).trim());
  const isIncomplete = kpiSummary?.dataCompleteness === 'INCOMPLETE';

  if (kpiSummary && isMatchedFilter && !isIncomplete) {
    return hasError || isRefreshing ? 'STALE' : 'LIVE';
  }
  if (hasError || isIncomplete) {
    return hasLocalTickets && !isIncomplete && kpiSummary && !isMatchedFilter ? 'ESTIMASI' : 'ERROR';
  }
  if (kpiSummary && !isMatchedFilter) {
    return 'ESTIMASI';
  }
  if (hasLocalTickets) {
    return 'ESTIMASI';
  }
  return 'ESTIMASI';
}

// ============================================================================
// 8. LEADER PROGRESS EXCLUSIVE LIFECYCLE DISTRIBUTION ENGINE (EXACT 100.0%)
// ============================================================================

export type LeaderProgressLifecycleCategoryKey =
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

export const LEADER_PROGRESS_LIFECYCLE_ORDER: readonly LeaderProgressLifecycleCategoryKey[] = [
  'belum_assign',
  'tugas_baru',
  'checkin_progress',
  'report_complete',
  'wo_selesai',
  'pending',
  'reschedule',
  'cancel',
  'perlu_revisi',
  'status_tidak_terpetakan'
] as const;

export const LEADER_PROGRESS_LIFECYCLE_LABELS: Record<LeaderProgressLifecycleCategoryKey, string> = {
  belum_assign: 'Belum Assign',
  tugas_baru: 'Tugas Baru',
  checkin_progress: 'Check-in / Progress',
  report_complete: 'Report Complete',
  wo_selesai: 'WO Selesai',
  pending: 'Pending',
  reschedule: 'Reschedule',
  cancel: 'Cancel',
  perlu_revisi: 'Perlu Revisi',
  status_tidak_terpetakan: 'Status Tidak Terpetakan'
};

export interface LeaderProgressLifecycleClassification {
  category: LeaderProgressLifecycleCategoryKey;
  label: string;
  isButuhApproval: boolean;
  isUnmapped: boolean;
  unmappedReasons: string[];
  signals: {
    hasValidAssignment: boolean;
    isCheckedIn: boolean;
    approvalToken: string;
    dispatchOutcomeToken: string | null;
    reportToken: string;
    statusWOAgentToken: string;
    statusWOInstallerToken: string;
  };
}

export interface LeaderProgressIntegrityAnomaly {
  key: string;
  woNumber: string;
  duplicateCount: number;
  conflictType: 'duplicate_record' | 'conflicting_date_or_status';
  detail: string;
}

export interface LeaderProgressDistributionValidation {
  isValid: boolean;
  expectedTotal: number;
  countSum: number;
  normalClassifiedCount: number;
  unmappedCount: number;
  percentageSumTenths: number;
  percentageSumDisplay: string;
  errors: string[];
}

export interface LeaderProgressDistributionResult<T = any> {
  period: {
    startDateWIB: string;
    endDateWIB: string;
    isSingleDay: boolean;
    startInclusiveWibLabel: string;
    endExclusiveDateWIB: string;
    endExclusiveWibLabel: string;
  };
  totalDistinctWo: number;
  categoryCounts: Record<LeaderProgressLifecycleCategoryKey, number>;
  categoryPercentages: Record<LeaderProgressLifecycleCategoryKey, number | null>;
  categoryPercentageTenths: Record<LeaderProgressLifecycleCategoryKey, number | null>;
  normalClassifiedCount: number;
  unmappedCount: number;
  butuhApprovalCount: number;
  butuhApprovalTickets: T[];
  missingAppointmentDateCount: number;
  missingAppointmentDateTickets: T[];
  invalidIdentityCount: number;
  duplicateResolvedCount: number;
  integrityAnomalies: LeaderProgressIntegrityAnomaly[];
  validation: LeaderProgressDistributionValidation;
  baseTickets: T[];
  classificationsByTicketId: Map<string, LeaderProgressLifecycleClassification>;
}

const INVALID_INSTALLER_NAME_TOKENS = new Set([
  ...INVALID_IDENTIFIER_TOKENS,
  'unassigned',
  'belum assign',
  'belum di-assign'
]);

function normExactToken(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim().toUpperCase().replace(/\s+/g, ' ');
}

function addDaysYmdWib(ymd: string, deltaDays: number): string {
  const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return ymd;
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays);
  const dt = new Date(utc);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWibPeriodBoundsCanonical(
  startDateInput?: string | null,
  endDateInput?: string | null,
  fallbackDateWib: string = getJakartaDateStringCanonical()
): {
  startDateWIB: string;
  endDateWIB: string;
  isSingleDay: boolean;
  startInclusiveWibLabel: string;
  endExclusiveDateWIB: string;
  endExclusiveWibLabel: string;
} {
  const safeFallback = normalizeStrictAppointmentDateCanonical(fallbackDateWib) || getJakartaDateStringCanonical();
  let start = normalizeStrictAppointmentDateCanonical(startDateInput) || safeFallback;
  let end = normalizeStrictAppointmentDateCanonical(endDateInput) || start;
  if (end < start) {
    const tmp = start;
    start = end;
    end = tmp;
  }
  const endExclusiveDateWIB = addDaysYmdWib(end, 1);
  return {
    startDateWIB: start,
    endDateWIB: end,
    isSingleDay: start === end,
    startInclusiveWibLabel: `${start} 00:00:00 WIB`,
    endExclusiveDateWIB,
    endExclusiveWibLabel: `< ${endExclusiveDateWIB} 00:00:00 WIB`
  };
}

export function isAppointmentDateInWibPeriodCanonical(
  ticket: any,
  startDateWIB: string,
  endDateWIB: string
): boolean {
  const appDate = getStrictAppointmentDateCanonical(ticket);
  if (!appDate) return false;
  return appDate >= startDateWIB && appDate <= endDateWIB;
}

function hasValidLeaderAssignmentIdentity(ticket: any): boolean {
  if (!ticket || typeof ticket !== 'object') return false;
  const instName = normScope(ticket.installerName);
  const hasValidName = Boolean(instName && !INVALID_INSTALLER_NAME_TOKENS.has(instName));
  const rawIds = [
    ticket.installerId,
    ticket.installerUserId,
    ticket.installerUid,
    ticket.assignedToUid,
    ticket.assignedToId
  ];
  const hasValidId = rawIds.some(v => Boolean(normalizeCanonicalRecordId(v)));
  const assignedToNorm = normScope(ticket.assignedTo);
  const hasValidAssignedTo = Boolean(assignedToNorm && !INVALID_INSTALLER_NAME_TOKENS.has(assignedToNorm));
  return hasValidName || hasValidId || hasValidAssignedTo;
}

function pickLatestProgressReportEntry(ticket: any): any | null {
  const list = Array.isArray(ticket?.progressReports) ? ticket.progressReports : [];
  if (list.length === 0) return null;
  if (list.length === 1) return list[0] || null;
  let best = list[0];
  let bestScore = (typeof best?.versionNumber === 'number' ? best.versionNumber : 0) * 1e13 + (parseEpochMsSafe(best?.timestamp) ?? 0);
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const score =
      (typeof item.versionNumber === 'number' ? item.versionNumber : 0) * 1e13 +
      (parseEpochMsSafe(item.timestamp) ?? 0);
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best || null;
}

type ExactReportToken = 'NONE' | 'COMPLETE' | 'PENDING' | 'RESCHEDULE' | 'CANCEL' | 'UNMAPPED';

function mapExactStructuredReportToken(raw: unknown): ExactReportToken {
  const tok = normExactToken(raw);
  if (!tok) return 'NONE';
  if (tok === 'COMPLETE' || tok === 'COMPLETED' || tok === 'DONE' || tok === 'INSTALLED' || tok === 'BERHASIL') {
    return 'COMPLETE';
  }
  if (tok === 'PENDING' || tok === 'TERTUNDA' || tok === 'KENDALA' || tok === 'PENDING TECHNICAL') {
    return 'PENDING';
  }
  if (tok === 'RESCHEDULE' || tok === 'RESCHEDULED' || tok === 'RESCH') {
    return 'RESCHEDULE';
  }
  if (
    tok === 'CANCEL' ||
    tok === 'CANCELLED' ||
    tok === 'CANCELED' ||
    tok === 'FAILED' ||
    tok === 'FAILED / CANCELLED' ||
    tok === 'BATAL' ||
    tok === 'UNSUCCESS'
  ) {
    return 'CANCEL';
  }
  return 'UNMAPPED';
}

type ExactApprovalToken = 'NONE' | 'BUTUH_APPROVAL' | 'APPROVED' | 'REVISION' | 'UNMAPPED';

function mapExactApprovalToken(raw: unknown): ExactApprovalToken {
  const tok = normExactToken(raw);
  if (!tok || tok === 'NONE') return 'NONE';
  if (tok === 'BUTUH APPROVAL' || tok === 'WAITING APPROVAL' || tok === 'PENDING APPROVAL') {
    return 'BUTUH_APPROVAL';
  }
  if (tok === 'APPROVED') return 'APPROVED';
  if (tok === 'REJECTED' || tok === 'REVISI' || tok === 'REVISION' || tok === 'REVISION / REJECTED') {
    return 'REVISION';
  }
  return 'UNMAPPED';
}

type ExactDispatchOutcomeToken = DispatchApprovalWoAgentStatus | 'NONE' | 'UNMAPPED';

function mapExactDispatchOutcomeToken(raw: unknown): ExactDispatchOutcomeToken {
  const tok = normExactToken(raw);
  if (!tok) return 'NONE';
  if (tok === 'APPROVED - DONE' || tok === 'DONE' || tok === 'COMPLETE' || tok === 'COMPLETED' || tok === 'RESOLVED') {
    return 'Done';
  }
  if (tok === 'APPROVED - PENDING' || tok === 'PENDING' || tok === 'PENDING TECHNICAL' || tok === 'TERTUNDA') {
    return 'Pending';
  }
  if (tok === 'APPROVED - RESCHEDULE' || tok === 'RESCHEDULE' || tok === 'RESCHEDULED') {
    return 'Reschedule';
  }
  if (tok === 'APPROVED - CANCEL' || tok === 'CANCEL' || tok === 'CANCELLED' || tok === 'CANCELED' || tok === 'BATAL') {
    return 'Cancel';
  }
  return 'UNMAPPED';
}

type ExactAgentToken = 'EMPTY' | 'OPEN_PENDING_DEFAULT' | 'OPEN_ACTIVE' | 'DONE' | 'CLOSED' | 'RESCHEDULE' | 'CANCEL' | 'UNMAPPED';

function mapExactAgentStatusToken(raw: unknown): ExactAgentToken {
  const tok = normExactToken(raw);
  if (!tok) return 'EMPTY';
  if (tok === 'PENDING') return 'OPEN_PENDING_DEFAULT';
  if (tok === 'ASSIGNED' || tok === 'IN PROGRESS' || tok === 'PROGRESS' || tok === 'OPEN') return 'OPEN_ACTIVE';
  if (tok === 'DONE' || tok === 'COMPLETE' || tok === 'COMPLETED' || tok === 'RESOLVED') return 'DONE';
  if (tok === 'CLOSED') return 'CLOSED';
  if (tok === 'RESCHEDULE' || tok === 'RESCHEDULED') return 'RESCHEDULE';
  if (tok === 'CANCEL' || tok === 'CANCELLED' || tok === 'CANCELED' || tok === 'BATAL') return 'CANCEL';
  return 'UNMAPPED';
}

type ExactInstallerToken =
  | 'UNASSIGNED'
  | 'ASSIGNED'
  | 'ACTIVE_PROGRESS'
  | 'COMPLETED'
  | 'PENDING_TECHNICAL'
  | 'RESCHEDULE'
  | 'CANCEL'
  | 'UNMAPPED';

function mapExactInstallerStatusToken(raw: unknown): ExactInstallerToken {
  const tok = normExactToken(raw);
  if (!tok || tok === 'UNASSIGNED') return 'UNASSIGNED';
  if (tok === 'ASSIGNED') return 'ASSIGNED';
  if (
    tok === 'EN ROUTE' ||
    tok === 'ON SITE' ||
    tok === 'IN PROGRESS' ||
    tok === 'PROGRESS' ||
    tok === 'SEDANG DIKERJAKAN'
  ) {
    return 'ACTIVE_PROGRESS';
  }
  if (tok === 'COMPLETED' || tok === 'COMPLETE' || tok === 'INSTALLED') return 'COMPLETED';
  if (tok === 'PENDING TECHNICAL' || tok === 'PENDING') return 'PENDING_TECHNICAL';
  if (tok === 'RESCHEDULE' || tok === 'RESCHEDULED') return 'RESCHEDULE';
  if (tok === 'FAILED / CANCELLED' || tok === 'CANCEL' || tok === 'CANCELLED' || tok === 'CANCELED') {
    return 'CANCEL';
  }
  return 'UNMAPPED';
}

/**
 * Deterministic single-source-of-truth Exclusive Lifecycle Classifier for Leader Progress.
 *
 * Guarantees:
 * - Every WO maps to EXACTLY ONE of the 10 primary categories.
 * - `Report Complete` (submitted COMPLETE awaiting final approval) and `WO Selesai` (`Approved - Done`) are strictly separated.
 * - `Butuh Approval` is returned solely as secondary verification flag (`isButuhApproval`), NEVER as a primary category.
 * - Unrecognized, unmapped, or contradictory statuses map strictly to `status_tidak_terpetakan` (NEVER silently to `Pending`).
 * - Exact token matching only (no substring matching that could misclassify unknown/custom strings).
 */
export function classifyLeaderProgressLifecycle(ticket: any): LeaderProgressLifecycleClassification {
  const unmappedReasons: string[] = [];

  if (!ticket || typeof ticket !== 'object') {
    return {
      category: 'status_tidak_terpetakan',
      label: LEADER_PROGRESS_LIFECYCLE_LABELS.status_tidak_terpetakan,
      isButuhApproval: false,
      isUnmapped: true,
      unmappedReasons: ['Objek WO tidak valid'],
      signals: {
        hasValidAssignment: false,
        isCheckedIn: false,
        approvalToken: 'NONE',
        dispatchOutcomeToken: null,
        reportToken: 'NONE',
        statusWOAgentToken: 'EMPTY',
        statusWOInstallerToken: 'UNASSIGNED'
      }
    };
  }

  const approvalRaw = ticket.approvalStatus;
  const dispatchOutcomeRaw = ticket.dispatchApprovalStatus;
  const ticketResultRaw = normExactToken(ticket.ticketResult);
  const agentRaw = ticket.statusWOAgent ?? ticket.status_wo_agent;
  const installerRaw = ticket.statusWOInstaller ?? ticket.status_wo_installer;
  const waStatusRaw = normExactToken(ticket.statusWhatsApp ?? ticket.status_whatsapp);

  const latestReport = pickLatestProgressReportEntry(ticket);
  const structuredReportRawCandidates = [
    latestReport?.reportStatusLabel,
    latestReport?.reportStatus,
    ticket.reportStatusLabel
  ];
  const fallbackTechCandidates = [
    ticket.technicalReport?.mainCategory,
    ticket.technicalReport?.workResult
  ];

  const approvalToken = mapExactApprovalToken(approvalRaw);
  const dispatchOutcomeToken = mapExactDispatchOutcomeToken(dispatchOutcomeRaw);
  const agentToken = mapExactAgentStatusToken(agentRaw);
  const installerToken = mapExactInstallerStatusToken(installerRaw);

  let reportToken: ExactReportToken = 'NONE';
  for (const cand of structuredReportRawCandidates) {
    const t = mapExactStructuredReportToken(cand);
    if (t === 'UNMAPPED') {
      unmappedReasons.push(`Status laporan "${String(cand).trim()}" belum terpetakan`);
      reportToken = 'UNMAPPED';
      break;
    }
    if (t !== 'NONE') {
      reportToken = t;
      break;
    }
  }
  if (reportToken === 'NONE') {
    for (const cand of fallbackTechCandidates) {
      const t = mapExactStructuredReportToken(cand);
      if (t !== 'NONE' && t !== 'UNMAPPED') {
        reportToken = t;
        break;
      }
    }
  }

  if (approvalToken === 'UNMAPPED') {
    unmappedReasons.push(`approvalStatus "${String(approvalRaw).trim()}" belum terpetakan`);
  }
  if (dispatchOutcomeToken === 'UNMAPPED') {
    unmappedReasons.push(`dispatchApprovalStatus "${String(dispatchOutcomeRaw).trim()}" belum terpetakan`);
  }
  if (ticketResultRaw && ticketResultRaw !== 'OPEN' && ticketResultRaw !== 'CLOSED') {
    unmappedReasons.push(`ticketResult "${String(ticket.ticketResult).trim()}" belum terpetakan`);
  }
  if (agentToken === 'UNMAPPED') {
    unmappedReasons.push(`statusWOAgent "${String(agentRaw).trim()}" belum terpetakan`);
  }
  if (installerToken === 'UNMAPPED') {
    unmappedReasons.push(`statusWOInstaller "${String(installerRaw).trim()}" belum terpetakan`);
  }

  const isButuhApproval = approvalToken === 'BUTUH_APPROVAL';
  const hasValidAssignment = hasValidLeaderAssignmentIdentity(ticket);
  const wsToken = normExactToken(ticket.workSessionStatus ?? ticket.work_session_status);
  const isCheckedIn =
    Boolean(ticket.checkInAt && String(ticket.checkInAt).trim()) ||
    Boolean(ticket.workStartedAt && String(ticket.workStartedAt).trim()) ||
    wsToken === 'SEDANG DIKERJAKAN' ||
    wsToken === 'SELESAI' ||
    installerToken === 'ACTIVE_PROGRESS';

  const makeResult = (
    category: LeaderProgressLifecycleCategoryKey,
    extraReasons: string[] = []
  ): LeaderProgressLifecycleClassification => {
    const mergedReasons = [...unmappedReasons, ...extraReasons];
    return {
      category,
      label: LEADER_PROGRESS_LIFECYCLE_LABELS[category],
      isButuhApproval,
      isUnmapped: category === 'status_tidak_terpetakan',
      unmappedReasons: mergedReasons,
      signals: {
        hasValidAssignment,
        isCheckedIn,
        approvalToken,
        dispatchOutcomeToken: dispatchOutcomeToken === 'NONE' ? null : String(dispatchOutcomeToken),
        reportToken,
        statusWOAgentToken: agentToken,
        statusWOInstallerToken: installerToken
      }
    };
  };

  if (unmappedReasons.length > 0) {
    return makeResult('status_tidak_terpetakan');
  }

  const isClosed = ticketResultRaw === 'CLOSED' || agentToken === 'CLOSED';

  // Rule 1: Perlu Revisi (returned by Dispatch for technician revision)
  if (approvalToken === 'REVISION') {
    if (isClosed) {
      return makeResult('status_tidak_terpetakan', ['Konflik: status revisi namun ticketResult Closed']);
    }
    return makeResult('perlu_revisi');
  }

  // Rule 2: Approved / Closed Final Dispatch Outcomes
  if (approvalToken === 'APPROVED' || isClosed) {
    let agentOutcome: DispatchApprovalWoAgentStatus | null = null;
    if (agentToken === 'DONE' || agentToken === 'CLOSED') agentOutcome = 'Done';
    else if (agentToken === 'OPEN_PENDING_DEFAULT') agentOutcome = 'Pending';
    else if (agentToken === 'RESCHEDULE') agentOutcome = 'Reschedule';
    else if (agentToken === 'CANCEL') agentOutcome = 'Cancel';

    const dispatchOutcome: DispatchApprovalWoAgentStatus | null =
      dispatchOutcomeToken !== 'NONE' && dispatchOutcomeToken !== 'UNMAPPED' ? dispatchOutcomeToken : null;

    if (dispatchOutcome && agentOutcome && dispatchOutcome !== agentOutcome) {
      return makeResult('status_tidak_terpetakan', [
        `Konflik hasil final: dispatchApprovalStatus (${dispatchOutcome}) vs statusWOAgent (${agentOutcome})`
      ]);
    }

    const resolvedFinal = dispatchOutcome || agentOutcome || (
      reportToken === 'COMPLETE'
        ? 'Done'
        : reportToken === 'PENDING'
        ? 'Pending'
        : reportToken === 'RESCHEDULE'
        ? 'Reschedule'
        : reportToken === 'CANCEL'
        ? 'Cancel'
        : null
    );

    if (resolvedFinal === 'Done') return makeResult('wo_selesai');
    if (resolvedFinal === 'Pending') return makeResult('pending');
    if (resolvedFinal === 'Reschedule') return makeResult('reschedule');
    if (resolvedFinal === 'Cancel') return makeResult('cancel');

    return makeResult('status_tidak_terpetakan', ['WO Approved/Closed tanpa outcome final yang tervalidasi']);
  }

  // Rule 3: Reschedule (open / superseded / report RESCHEDULE)
  const isReschedule =
    Boolean(ticket.isRescheduledSuperseded) ||
    Boolean(ticket.rescheduledToWoId && String(ticket.rescheduledToWoId).trim()) ||
    agentToken === 'RESCHEDULE' ||
    reportToken === 'RESCHEDULE' ||
    installerToken === 'RESCHEDULE' ||
    waStatusRaw === 'RESCHEDULE_REQUESTED';

  if (isReschedule) {
    return makeResult('reschedule');
  }

  // Rule 4: Cancel (open cancel report / installer Failed / Agent Cancel)
  const isCancel =
    agentToken === 'CANCEL' ||
    reportToken === 'CANCEL' ||
    installerToken === 'CANCEL' ||
    waStatusRaw === 'CANCELLED';

  if (isCancel) {
    return makeResult('cancel');
  }

  // Rule 5: Report Complete (submitted COMPLETE awaiting final approval, NOT yet Approved - Done)
  const isReportComplete =
    reportToken === 'COMPLETE' ||
    installerToken === 'COMPLETED' ||
    agentToken === 'DONE';

  if (isReportComplete) {
    return makeResult('report_complete');
  }

  // Rule 6: Pending (valid technical Pending report / Pending Technical state — NEVER raw default statusWOAgent='Pending' alone!)
  const hasKendalaPending =
    Array.isArray(ticket.kendalaReports) &&
    ticket.kendalaReports.length > 0 &&
    installerToken !== 'ACTIVE_PROGRESS';
  const isPending =
    reportToken === 'PENDING' ||
    installerToken === 'PENDING_TECHNICAL' ||
    hasKendalaPending;

  if (isPending) {
    return makeResult('pending');
  }

  // Consistency check: BUTUH APPROVAL without any recognized submitted outcome
  if (isButuhApproval) {
    return makeResult('status_tidak_terpetakan', [
      'approvalStatus BUTUH APPROVAL tanpa status laporan yang terpetakan'
    ]);
  }

  // Rule 7: Belum Assign (missing valid installer identity)
  if (!hasValidAssignment) {
    if (isCheckedIn) {
      return makeResult('status_tidak_terpetakan', [
        'WO berstatus check-in/progress namun belum memiliki assignment installer yang valid'
      ]);
    }
    return makeResult('belum_assign');
  }

  // Rule 8: Check-in / Progress (valid assignment + checked in / active progress)
  if (isCheckedIn) {
    return makeResult('checkin_progress');
  }

  // Rule 9: Tugas Baru (valid assignment, not yet checked in)
  return makeResult('tugas_baru');
}

/**
 * Largest Remainder Method (Hamilton apportionment) at 0.1% precision (tenths of a percent)
 * so displayed 1-decimal percentages sum to EXACTLY 100.0% whenever N_total > 0.
 */
export function computeExclusivePercentagesLargestRemainder(
  counts: Record<LeaderProgressLifecycleCategoryKey, number>,
  total: number
): {
  percentages: Record<LeaderProgressLifecycleCategoryKey, number | null>;
  tenths: Record<LeaderProgressLifecycleCategoryKey, number | null>;
  sumTenths: number;
} {
  const percentages = {} as Record<LeaderProgressLifecycleCategoryKey, number | null>;
  const tenths = {} as Record<LeaderProgressLifecycleCategoryKey, number | null>;

  if (!Number.isFinite(total) || total <= 0) {
    for (const key of LEADER_PROGRESS_LIFECYCLE_ORDER) {
      percentages[key] = null;
      tenths[key] = null;
    }
    return { percentages, tenths, sumTenths: 0 };
  }

  const items = LEADER_PROGRESS_LIFECYCLE_ORDER.map((key, idx) => {
    const count = Math.max(0, Math.trunc(counts[key] || 0));
    const numerator = count * 1000;
    const floorVal = Math.floor(numerator / total);
    const remainder = numerator % total;
    return { key, idx, count, floorVal, remainder };
  });

  const allocated = items.map(it => it.floorVal);
  const floorSum = allocated.reduce((acc, v) => acc + v, 0);
  const deficit = 1000 - floorSum;

  if (deficit > 0) {
    const eligible = items
      .filter(it => it.count > 0)
      .sort((a, b) => {
        if (b.remainder !== a.remainder) return b.remainder - a.remainder;
        return a.idx - b.idx;
      });
    for (let i = 0; i < deficit && i < eligible.length; i++) {
      allocated[eligible[i].idx] += 1;
    }
  }

  let sumTenths = 0;
  for (let i = 0; i < items.length; i++) {
    const tVal = allocated[i];
    sumTenths += tVal;
    tenths[items[i].key] = tVal;
    percentages[items[i].key] = tVal / 10;
  }

  return { percentages, tenths, sumTenths };
}

function detectIntegrityAnomaliesInPool<T extends Record<string, any>>(
  activeScopedTickets: T[],
  dedupedTickets: T[]
): LeaderProgressIntegrityAnomaly[] {
  const anomalies: LeaderProgressIntegrityAnomaly[] = [];
  const winnerById = new Map<string, T>();
  const winnerByWo = new Map<string, T>();

  for (const w of dedupedTickets) {
    const id = normalizeCanonicalRecordId(w.id);
    const wo = normalizeCanonicalWoNumber(w.woNumber || w.wo_number);
    if (id) winnerById.set(id, w);
    if (wo) winnerByWo.set(wo, w);
  }

  const groupedByCanonical = new Map<string, { winner: T; twins: T[]; woNumber: string }>();

  for (const raw of activeScopedTickets) {
    if (!raw || isExcludedTicketCanonical(raw)) continue;
    const id = normalizeCanonicalRecordId(raw.id);
    const wo = normalizeCanonicalWoNumber(raw.woNumber || raw.wo_number);
    if (!id && !wo) continue;
    const winner = (id && winnerById.get(id)) || (wo && winnerByWo.get(wo));
    if (!winner) continue;
    const groupKey = normalizeCanonicalRecordId(winner.id) || normalizeCanonicalWoNumber(winner.woNumber || winner.wo_number);
    if (!groupKey) continue;
    if (!groupedByCanonical.has(groupKey)) {
      groupedByCanonical.set(groupKey, {
        winner,
        twins: [],
        woNumber: String(winner.woNumber || raw.woNumber || groupKey)
      });
    }
    groupedByCanonical.get(groupKey)!.twins.push(raw);
  }

  for (const [key, group] of groupedByCanonical.entries()) {
    if (group.twins.length <= 1) continue;
    const winnerDate = getStrictAppointmentDateCanonical(group.winner) || 'MISSING';
    const winnerStage = classifyLeaderProgressLifecycle(group.winner).category;
    let hasConflict = false;
    const conflictDetails: string[] = [];

    for (const twin of group.twins) {
      if (twin === group.winner) continue;
      const twinDate = getStrictAppointmentDateCanonical(twin) || 'MISSING';
      const twinStage = classifyLeaderProgressLifecycle(twin).category;
      const twinId = normalizeCanonicalRecordId(twin.id);
      const winnerId = normalizeCanonicalRecordId(group.winner.id);
      if (twinId && winnerId && twinId !== winnerId) {
        hasConflict = true;
        conflictDetails.push(`ID berbeda (${twin.id} vs ${group.winner.id})`);
      }
      if (twinDate !== winnerDate) {
        hasConflict = true;
        conflictDetails.push(`tanggal berbeda (${twinDate} vs ${winnerDate})`);
      }
      if (twinStage !== winnerStage) {
        hasConflict = true;
        conflictDetails.push(`status berbeda (${twinStage} vs ${winnerStage})`);
      }
    }

    anomalies.push({
      key,
      woNumber: group.woNumber,
      duplicateCount: group.twins.length,
      conflictType: hasConflict ? 'conflicting_date_or_status' : 'duplicate_record',
      detail: hasConflict
        ? `${group.twins.length} record untuk ${group.woNumber} memiliki konflik (${Array.from(new Set(conflictDetails)).join('; ')}); resolusi memakai record terbaru (${group.winner.id}).`
        : `${group.twins.length} salinan identik untuk ${group.woNumber} digabung menjadi 1 WO kanonis.`
    });
  }

  return anomalies;
}

/**
 * Single authoritative calculation entry point for Leader Progress Exclusive Lifecycle Distribution.
 */
export function computeLeaderProgressDistribution<T extends Record<string, any>>(params: {
  tickets: T[];
  scopedTickets?: T[];
  currentUser: {
    id?: string | null;
    firebaseUid?: string | null;
    role?: string;
    contractorId?: string | null;
    contractor?: string | null;
    area?: string | null;
  } | null | undefined;
  startDateWIB?: string | null;
  endDateWIB?: string | null;
  fallbackDateWIB?: string;
  allScopedForMissingDate?: T[];
}): LeaderProgressDistributionResult<T> {
  const {
    tickets,
    scopedTickets,
    currentUser,
    startDateWIB,
    endDateWIB,
    fallbackDateWIB = getJakartaDateStringCanonical(),
    allScopedForMissingDate
  } = params;

  const period = getWibPeriodBoundsCanonical(startDateWIB, endDateWIB, fallbackDateWIB);

  const emptyCounts = {} as Record<LeaderProgressLifecycleCategoryKey, number>;
  for (const key of LEADER_PROGRESS_LIFECYCLE_ORDER) {
    emptyCounts[key] = 0;
  }

  const role = String(currentUser?.role || '').trim().toLowerCase();
  if (!currentUser || (role === 'leader' && !hasValidLeaderScopeCanonical(currentUser))) {
    const emptyPct = computeExclusivePercentagesLargestRemainder(emptyCounts, 0);
    return {
      period,
      totalDistinctWo: 0,
      categoryCounts: emptyCounts,
      categoryPercentages: emptyPct.percentages,
      categoryPercentageTenths: emptyPct.tenths,
      normalClassifiedCount: 0,
      unmappedCount: 0,
      butuhApprovalCount: 0,
      butuhApprovalTickets: [],
      missingAppointmentDateCount: 0,
      missingAppointmentDateTickets: [],
      invalidIdentityCount: 0,
      duplicateResolvedCount: 0,
      integrityAnomalies: [],
      validation: {
        isValid: true,
        expectedTotal: 0,
        countSum: 0,
        normalClassifiedCount: 0,
        unmappedCount: 0,
        percentageSumTenths: 0,
        percentageSumDisplay: '—',
        errors: []
      },
      baseTickets: [],
      classificationsByTicketId: new Map()
    };
  }

  const rawPool = role === 'leader' ? (scopedTickets ?? tickets ?? []) : (tickets ?? []);
  const scopedActive = scopeTicketsCanonical(rawPool, currentUser);
  const { tickets: dedupedScoped, stats } = dedupeTicketsWithDiagnosticsCanonical(scopedActive);
  const integrityAnomalies = detectIntegrityAnomaliesInPool(scopedActive, dedupedScoped);

  // Detect WOs without valid Appointment Date (from broader scoped pool if provided, else dedupedScoped)
  const missingDateSource = allScopedForMissingDate
    ? dedupeTicketsByCanonicalIdCanonical(scopeTicketsCanonical(allScopedForMissingDate, currentUser))
    : dedupedScoped;
  const missingAppointmentDateTickets = missingDateSource.filter(
    t => !isExcludedTicketCanonical(t) && !getStrictAppointmentDateCanonical(t)
  );

  // Filter strictly to WIB Appointment Date period [startDateWIB, endDateWIB]
  const baseTickets = dedupedScoped.filter(
    t => !isExcludedTicketCanonical(t) && isAppointmentDateInWibPeriodCanonical(t, period.startDateWIB, period.endDateWIB)
  );

  const categoryCounts = { ...emptyCounts };
  const classificationsByTicketId = new Map<string, LeaderProgressLifecycleClassification>();
  const butuhApprovalTickets: T[] = [];

  for (const t of baseTickets) {
    const res = classifyLeaderProgressLifecycle(t);
    const key = String(t.id || normalizeCanonicalWoNumber(t.woNumber || t.wo_number));
    classificationsByTicketId.set(key, res);
    categoryCounts[res.category] += 1;
    if (res.isButuhApproval) {
      butuhApprovalTickets.push(t);
    }
  }

  const totalDistinctWo = baseTickets.length;
  const pctRes = computeExclusivePercentagesLargestRemainder(categoryCounts, totalDistinctWo);
  const countSum = LEADER_PROGRESS_LIFECYCLE_ORDER.reduce((acc, k) => acc + categoryCounts[k], 0);
  const unmappedCount = categoryCounts.status_tidak_terpetakan;
  const normalClassifiedCount = Math.max(0, countSum - unmappedCount);

  const errors: string[] = [];
  if (countSum !== totalDistinctWo) {
    errors.push(`Total seluruh kategori (${countSum}) tidak sama dengan denominator (${totalDistinctWo}).`);
  }
  if (totalDistinctWo > 0 && pctRes.sumTenths !== 1000) {
    errors.push(`Total persentase distribusi (${(pctRes.sumTenths / 10).toFixed(1)}%) tidak sama dengan 100.0%.`);
  }

  return {
    period,
    totalDistinctWo,
    categoryCounts,
    categoryPercentages: pctRes.percentages,
    categoryPercentageTenths: pctRes.tenths,
    normalClassifiedCount,
    unmappedCount,
    butuhApprovalCount: butuhApprovalTickets.length,
    butuhApprovalTickets,
    missingAppointmentDateCount: missingAppointmentDateTickets.length,
    missingAppointmentDateTickets,
    invalidIdentityCount: stats.invalidKeyCount,
    duplicateResolvedCount: stats.duplicateIdCount + stats.duplicateWoNumberCount,
    integrityAnomalies,
    validation: {
      isValid: errors.length === 0,
      expectedTotal: totalDistinctWo,
      countSum,
      normalClassifiedCount,
      unmappedCount,
      percentageSumTenths: pctRes.sumTenths,
      percentageSumDisplay: totalDistinctWo > 0 ? `${(pctRes.sumTenths / 10).toFixed(1)}%` : '—',
      errors
    },
    baseTickets,
    classificationsByTicketId
  };
}

