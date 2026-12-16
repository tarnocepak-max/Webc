import crypto from 'crypto';
import { getSupabaseBackendClient } from './supabaseClient.ts';
import {
  PROTECTED_PRODUCTION_WO_IDS,
  getWorkOrdersByWoNumbersInSupabase
} from './supabaseAdapter.ts';
import type { LocalStoreBridge } from './centralizedDeletionService.ts';
import {
  classifyWorkOrderServer,
  getJakartaDateStringServer,
  getStrictAppointmentDateServer,
  isInstallerActiveCheckedInUnfinished,
  isWoCompletedOrClosedServer
} from './woClassificationService.ts';
import { parseImportAppointmentDateStrict } from '../src/utils/overdueImportHelpers.ts';
import type {
  ImportValidationStatus,
  RescheduleImportParsedRowInput,
  RescheduleImportPreviewResponse,
  RescheduleImportPreviewSummary,
  RescheduleImportRowPreview,
  RescheduleJobInputItem,
  RescheduleJobItemResult,
  RescheduleJobSource,
  RescheduleJobState,
  RescheduleJobStatus
} from '../src/types/index.ts';

export interface RescheduleActor {
  id: string;
  name: string;
  role: string;
  contractor?: string;
  contractorId?: string;
  area?: string;
}

export interface RescheduleExecutionDelegates {
  executeSingleReschedule: (params: {
    cleanId: string;
    user: RescheduleActor;
    normalizedNewDate: string;
    reason: string;
    slotTimeOverride?: string;
    rawIdemKey?: string;
    extraReservedUpper?: Set<string>;
    preloadedAuthUsers?: any[];
    preloadedAuthContractors?: any[];
    forceInsertFailure?: boolean;
    forceOldUpdateFailure?: boolean;
    auditSource?: string;
    deferNotification?: boolean;
    deferAuditWrite?: boolean;
    rescheduleJobId?: string;
  }) => Promise<
    | {
        success: true;
        status: 200;
        idempotent?: boolean;
        responsePayload: {
          success: true;
          ticket: any;
          data: any;
          newTicket: any;
          oldTicket: any;
          oldAppointmentDate: string | null;
          newAppointmentDate: string;
          operationalDateWIB: string;
          idempotent?: boolean;
        };
      }
    | {
        success: false;
        status: number;
        code: string;
        error: string;
        existingReplacement?: any;
        ticketMeta?: {
          ticketId: string;
          woNumber?: string;
          customerName?: string;
          oldAppointmentDate?: string | null;
        };
      }
  >;
  loadAuthMetadata: () => Promise<{ users: any[]; contractors: any[] }>;
  notifyChunkLeaders: (tickets: any[], users: any[]) => Promise<void>;
  getNow: () => Date;
}

export const DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE = 8;
export const MAX_RESCHEDULE_JOB_CHUNK_SIZE = 25;
export const MAX_RESCHEDULE_JOB_ITEMS = 1500;
const DEFAULT_STEP_TIME_BUDGET_MS = 18_000;
const RESCHEDULE_JOB_PREFIX = 'reschedule_job:';
const RESCHEDULE_JOB_MUTEX = new Map<string, { startedAt: number; actorId: string }>();
const RESCHEDULE_JOB_HOT_CACHE = new Map<string, RescheduleJobState>();
const RESCHEDULE_JOB_IDEM_CACHE = new Map<string, { jobId: string; ts: number }>();
const RESCHEDULE_STEP_LOCK_TTL_MS = 45_000;
const INELIGIBLE_RESCHEDULE_CODES = new Set([
  'WO_ACTIVE_CHECKIN',
  'WO_ALREADY_COMPLETED',
  'WO_ALREADY_RESCHEDULED',
  'WO_SOFT_DELETED',
  'WO_ARCHIVED',
  'PROTECTED_RECORD',
  'SAME_APPOINTMENT_DATE',
  'FORBIDDEN_SCOPE',
  'NOT_FOUND'
]);

function normalizeWoKey(val: unknown): string {
  return String(val || '').trim().toUpperCase().replace(/\s+/g, '');
}

function normalizeCustomerKey(val: unknown): string {
  return String(val || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function makeRescheduleJobId(clientProvided?: string): string {
  const clean = String(clientProvided || '').trim();
  if (/^[A-Za-z0-9_-]{8,90}$/.test(clean)) {
    return clean;
  }
  return `job_rs_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
}

function buildJobFingerprint(
  actorId: string,
  source: RescheduleJobSource,
  items: RescheduleJobInputItem[],
  reason: string,
  slotTime?: string | null,
  parentJobId?: string
): string {
  const canonical = items
    .map(i => `${i.ticketId}:${i.newAppointmentDate}:${i.slotTime || ''}`)
    .sort()
    .join('|');
  return crypto
    .createHash('sha256')
    .update(`${actorId}::${source}::${parentJobId || ''}::${slotTime || ''}::${reason.trim()}::${canonical}`)
    .digest('hex')
    .slice(0, 32);
}

function ensureLocalRescheduleCollection(db: any): void {
  if (!db || typeof db !== 'object') return;
  if (!Array.isArray(db.rescheduleJobs)) {
    db.rescheduleJobs = [];
  }
}

function acquireRescheduleStepMutex(jobId: string, actorId: string): boolean {
  const cur = RESCHEDULE_JOB_MUTEX.get(jobId);
  if (cur && Date.now() - cur.startedAt < RESCHEDULE_STEP_LOCK_TTL_MS) {
    return false;
  }
  RESCHEDULE_JOB_MUTEX.set(jobId, { startedAt: Date.now(), actorId });
  return true;
}

function releaseRescheduleStepMutex(jobId: string): void {
  RESCHEDULE_JOB_MUTEX.delete(jobId);
}

function recomputeJobCounters(job: RescheduleJobState): void {
  let succeeded = 0;
  let failed = 0;
  let ineligible = 0;
  for (const r of job.results) {
    if (r.status === 'succeeded') succeeded++;
    else if (r.status === 'ineligible' || r.status === 'skipped') ineligible++;
    else failed++;
  }
  job.succeededCount = succeeded;
  job.failedCount = failed;
  job.ineligibleCount = ineligible;
  job.processedCount = job.results.length;
  job.remainingCount = Math.max(0, job.totalItems - job.processedCount);
  job.progressPercent =
    job.totalItems > 0 ? Math.min(100, Math.round((job.processedCount / job.totalItems) * 100)) : 100;
}

async function saveRescheduleJob(
  bridge: LocalStoreBridge,
  job: RescheduleJobState
): Promise<void> {
  recomputeJobCounters(job);
  const snapshot: RescheduleJobState = JSON.parse(JSON.stringify(job));
  RESCHEDULE_JOB_HOT_CACHE.set(job.jobId, snapshot);

  if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalRescheduleCollection(bridge.db);
    const list: RescheduleJobState[] = bridge.db.rescheduleJobs;
    const idx = list.findIndex(x => x.jobId === job.jobId);
    if (idx >= 0) list[idx] = snapshot;
    else {
      list.unshift(snapshot);
      if (list.length > 80) list.length = 80;
    }
    bridge.saveDatabaseToDisk();
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        await client.from('app_settings').upsert(
          {
            setting_key: `${RESCHEDULE_JOB_PREFIX}${job.jobId}`,
            setting_value: snapshot,
            description: `Reschedule Job (${job.source}, ${job.totalItems} items) by ${job.actorName}`,
            updated_by: job.actorName,
            updated_at: job.updatedAt
          },
          { onConflict: 'setting_key' }
        );
      } catch {
        // Hot cache preserves in-process state if transient persistence hiccup occurs
      }
    }
  }
}

export async function loadRescheduleJob(
  bridge: LocalStoreBridge,
  jobId: string
): Promise<RescheduleJobState | null> {
  const cleanId = String(jobId || '').trim();
  if (!cleanId) return null;

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data } = await client
          .from('app_settings')
          .select('setting_value')
          .eq('setting_key', `${RESCHEDULE_JOB_PREFIX}${cleanId}`)
          .maybeSingle();
        if (data?.setting_value && typeof data.setting_value === 'object') {
          const loaded = data.setting_value as RescheduleJobState;
          RESCHEDULE_JOB_HOT_CACHE.set(cleanId, loaded);
          return JSON.parse(JSON.stringify(loaded));
        }
      } catch {}
    }
  }

  if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalRescheduleCollection(bridge.db);
    const found = (bridge.db.rescheduleJobs || []).find(
      (x: RescheduleJobState) => x.jobId === cleanId
    );
    if (found) return JSON.parse(JSON.stringify(found));
  }

  const cached = RESCHEDULE_JOB_HOT_CACHE.get(cleanId);
  return cached ? JSON.parse(JSON.stringify(cached)) : null;
}

async function findInFlightRescheduleJobByFingerprint(
  bridge: LocalStoreBridge,
  fingerprint: string
): Promise<RescheduleJobState | null> {
  const now = Date.now();
  const MAX_ACTIVE_AGE_MS = 15 * 60_000;

  for (const job of RESCHEDULE_JOB_HOT_CACHE.values()) {
    if (
      job.fingerprint === fingerprint &&
      (job.status === 'QUEUED' || job.status === 'PROCESSING') &&
      now - (Date.parse(job.updatedAt) || 0) < MAX_ACTIVE_AGE_MS
    ) {
      return JSON.parse(JSON.stringify(job));
    }
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data } = await client
          .from('app_settings')
          .select('setting_value')
          .like('setting_key', `${RESCHEDULE_JOB_PREFIX}%`)
          .order('updated_at', { ascending: false })
          .limit(20);
        for (const row of data || []) {
          const job = row?.setting_value as RescheduleJobState | undefined;
          if (
            job &&
            job.fingerprint === fingerprint &&
            (job.status === 'QUEUED' || job.status === 'PROCESSING') &&
            now - (Date.parse(job.updatedAt) || 0) < MAX_ACTIVE_AGE_MS
          ) {
            RESCHEDULE_JOB_HOT_CACHE.set(job.jobId, job);
            return JSON.parse(JSON.stringify(job));
          }
        }
      } catch {}
    }
  }

  if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalRescheduleCollection(bridge.db);
    const found = (bridge.db.rescheduleJobs || []).find(
      (job: RescheduleJobState) =>
        job.fingerprint === fingerprint &&
        (job.status === 'QUEUED' || job.status === 'PROCESSING') &&
        now - (Date.parse(job.updatedAt) || 0) < MAX_ACTIVE_AGE_MS
    );
    if (found) return JSON.parse(JSON.stringify(found));
  }

  return null;
}

export async function listRescheduleJobsForActor(
  bridge: LocalStoreBridge,
  actor: RescheduleActor,
  options?: { onlyActive?: boolean }
): Promise<RescheduleJobState[]> {
  const map = new Map<string, RescheduleJobState>();

  const matchesActor = (job: RescheduleJobState | undefined): job is RescheduleJobState => {
    if (!job?.jobId) return false;
    if (actor.role === 'super_admin' || job.actorUserId === actor.id) {
      if (options?.onlyActive) {
        return job.status === 'QUEUED' || job.status === 'PROCESSING';
      }
      return true;
    }
    return false;
  };

  for (const job of RESCHEDULE_JOB_HOT_CACHE.values()) {
    if (matchesActor(job)) {
      map.set(job.jobId, JSON.parse(JSON.stringify(job)));
    }
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data } = await client
          .from('app_settings')
          .select('setting_value')
          .like('setting_key', `${RESCHEDULE_JOB_PREFIX}%`)
          .order('updated_at', { ascending: false })
          .limit(20);
        for (const row of data || []) {
          const job = row?.setting_value as RescheduleJobState | undefined;
          if (matchesActor(job)) {
            map.set(job.jobId, job);
          }
        }
      } catch {}
    }
  } else if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalRescheduleCollection(bridge.db);
    for (const job of (bridge.db.rescheduleJobs || []).slice(0, 25)) {
      if (matchesActor(job)) {
        map.set(job.jobId, JSON.parse(JSON.stringify(job)));
      }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    .slice(0, 12);
}

/**
 * Authoritative Superadmin Preview & Strict Validation for Overdue WO Reschedule Import.
 */
export async function previewOverdueImportRows(
  bridge: LocalStoreBridge,
  actor: RescheduleActor,
  params: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
  },
  nowDate: Date = new Date()
): Promise<{
  success: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  preview?: RescheduleImportPreviewResponse;
}> {
  if (actor.role !== 'super_admin') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Akses Ditolak: Fitur Import Reschedule Massal Overdue WO hanya tersedia untuk role Superadmin.'
    };
  }

  if (!bridge.isSupabaseMode() && !bridge.isLocalJsonModeAllowed()) {
    return {
      success: false,
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      error: 'Database authoritative Supabase belum dikonfigurasi pada server.'
    };
  }

  const inputRows = Array.isArray(params.rows) ? params.rows : [];
  if (inputRows.length === 0) {
    return {
      success: false,
      statusCode: 400,
      code: 'EMPTY_IMPORT_ROWS',
      error: 'File tidak berisi baris Work Order yang dapat divalidasi.'
    };
  }

  if (inputRows.length > MAX_RESCHEDULE_JOB_ITEMS) {
    return {
      success: false,
      statusCode: 400,
      code: 'IMPORT_LIMIT_EXCEEDED',
      error: `Maksimal ${MAX_RESCHEDULE_JOB_ITEMS} baris per file import.`
    };
  }

  const todayWIB = getJakartaDateStringServer(nowDate);
  const woNumbersToFetch: string[] = [];
  const woIdsToFetch: string[] = [];
  const fileWoCounts = new Map<string, number>();

  for (const r of inputRows) {
    const cleanWo = String(r?.woNumber || '').trim();
    const normWo = normalizeWoKey(cleanWo);
    if (normWo) {
      fileWoCounts.set(normWo, (fileWoCounts.get(normWo) || 0) + 1);
      woNumbersToFetch.push(cleanWo);
    }
    const cleanId = String(r?.woId || '').trim();
    if (cleanId) woIdsToFetch.push(cleanId);
  }

  // Batch fetch matching Work Orders from authoritative DB (no N+1)
  let dbTicketsPool: any[] = [];
  if (bridge.isSupabaseMode()) {
    const batchRes = await getWorkOrdersByWoNumbersInSupabase(woNumbersToFetch, {
      includeDeleted: true,
      woIds: woIdsToFetch
    });
    if (!batchRes.success || !batchRes.data) {
      return {
        success: false,
        statusCode: batchRes.error?.isUnavailable ? 503 : 500,
        code: batchRes.error?.code || 'DB_LOOKUP_FAILED',
        error: batchRes.error?.message || 'Gagal memvalidasi Work Order terhadap database Supabase.'
      };
    }
    dbTicketsPool = batchRes.data;
  } else if (bridge.isLocalJsonModeAllowed()) {
    dbTicketsPool = Array.isArray(bridge.db?.tickets) ? bridge.db.tickets : [];
  }

  const activeByWoNumber = new Map<string, any[]>();
  const deletedByWoNumber = new Map<string, any[]>();
  const byTicketId = new Map<string, any>();

  for (const t of dbTicketsPool) {
    if (!t) continue;
    if (t.id) byTicketId.set(String(t.id), t);
    const key = normalizeWoKey(t.woNumber || t.workOrderNumber);
    if (!key) continue;
    if (t.isDeleted) {
      const arr = deletedByWoNumber.get(key) || [];
      arr.push(t);
      deletedByWoNumber.set(key, arr);
    } else {
      const arr = activeByWoNumber.get(key) || [];
      arr.push(t);
      activeByWoNumber.set(key, arr);
    }
  }

  const summary: RescheduleImportPreviewSummary = {
    totalRows: inputRows.length,
    validWoCount: 0,
    readyCount: 0,
    notFoundCount: 0,
    duplicateCount: 0,
    notOverdueCount: 0,
    notEligibleCount: 0,
    invalidDateCount: 0,
    noChangeCount: 0,
    conflictCount: 0,
    skippedOrErrorCount: 0
  };

  const previewRows: RescheduleImportRowPreview[] = inputRows.map((row, idx) => {
    const rowNumber = Number(row?.rowNumber) || idx + 2;
    const rawWo = String(row?.woNumber || '').trim();
    const normWo = normalizeWoKey(rawWo);
    const dateParse = parseImportAppointmentDateStrict(row?.newAppointmentDateRaw);
    const slotTime = row?.slotTime ? String(row.slotTime).trim().slice(0, 60) : undefined;

    const finalize = (
      status: ImportValidationStatus,
      reason: string,
      ticket?: any,
      oldAppointmentDate: string | null = null
    ): RescheduleImportRowPreview => {
      const isReady = status === 'READY';
      switch (status) {
        case 'READY':
          summary.readyCount++;
          break;
        case 'WO_NOT_FOUND':
          summary.notFoundCount++;
          break;
        case 'DUPLICATE_WO':
          summary.duplicateCount++;
          break;
        case 'NOT_OVERDUE':
          summary.notOverdueCount++;
          break;
        case 'NOT_ELIGIBLE':
          summary.notEligibleCount++;
          break;
        case 'INVALID_DATE':
          summary.invalidDateCount++;
          break;
        case 'NO_CHANGE':
          summary.noChangeCount++;
          break;
        case 'DATA_CONFLICT':
          summary.conflictCount++;
          break;
      }
      if (!isReady) {
        summary.skippedOrErrorCount++;
      }
      return {
        rowNumber,
        woNumber: ticket?.woNumber || rawWo || `(Baris ${rowNumber})`,
        ticketId: ticket?.id ? String(ticket.id) : undefined,
        customerId: ticket?.idCustomer || ticket?.customerId || row?.customerId || undefined,
        customerName: ticket?.customerName || row?.customerName || undefined,
        oldAppointmentDate,
        newAppointmentDate: dateParse.valid ? dateParse.date : null,
        rawNewAppointmentDate: dateParse.rawValue,
        slotTime,
        validationStatus: status,
        reason,
        eligibleForExecution: isReady
      };
    };

    if (!rawWo || normWo.length < 3) {
      return finalize('WO_NOT_FOUND', 'WO Number kosong atau tidak valid pada baris file.');
    }

    if ((fileWoCounts.get(normWo) || 0) > 1) {
      return finalize('DUPLICATE_WO', `WO Number "${rawWo}" muncul lebih dari satu kali dalam file import.`);
    }

    const activeMatches = activeByWoNumber.get(normWo) || [];
    const deletedMatches = deletedByWoNumber.get(normWo) || [];

    if (activeMatches.length > 1) {
      return finalize(
        'DATA_CONFLICT',
        `Terdapat ${activeMatches.length} record Work Order aktif yang menggunakan WO Number "${rawWo}" di database.`
      );
    }

    if (activeMatches.length === 0) {
      if (deletedMatches.length > 0) {
        return finalize(
          'NOT_ELIGIBLE',
          `WO "${rawWo}" sudah dihapus (soft delete) dan tidak dapat dijadwalkan ulang.`
        );
      }
      return finalize('WO_NOT_FOUND', `WO Number "${rawWo}" tidak ditemukan di database.`);
    }

    const ticket = activeMatches[0];
    summary.validWoCount++;

    const oldDate =
      getStrictAppointmentDateServer(ticket) ||
      (ticket.appointmentDate ? String(ticket.appointmentDate).trim() : null);

    // Optional identity verification if WO ID or Customer ID is supplied in Excel
    const rowWoId = String(row?.woId || '').trim();
    if (rowWoId && rowWoId !== String(ticket.id)) {
      return finalize(
        'DATA_CONFLICT',
        `WO ID "${rowWoId}" pada file tidak sesuai dengan ID record database (${ticket.id}).`,
        ticket,
        oldDate
      );
    }

    const rowCustKey = normalizeCustomerKey(row?.customerId);
    const dbCustKey = normalizeCustomerKey(ticket.idCustomer || ticket.customerId);
    if (rowCustKey && dbCustKey && rowCustKey !== dbCustKey) {
      return finalize(
        'DATA_CONFLICT',
        `Customer ID pada file (${row?.customerId}) tidak cocok dengan data WO di database (${ticket.idCustomer || ticket.customerId}).`,
        ticket,
        oldDate
      );
    }

    if (
      PROTECTED_PRODUCTION_WO_IDS.has(String(ticket.id)) ||
      PROTECTED_PRODUCTION_WO_IDS.has(String(ticket.woNumber || ''))
    ) {
      return finalize(
        'NOT_ELIGIBLE',
        'Work Order produksi dilindungi secara mutlak dan tidak dapat dimodifikasi.',
        ticket,
        oldDate
      );
    }

    if (ticket.isArchived) {
      return finalize('NOT_ELIGIBLE', 'Work Order sudah diarsipkan dan tidak dapat di-reschedule.', ticket, oldDate);
    }

    if (ticket.rescheduledToWoId || ticket.rescheduledToWoNumber || ticket.isRescheduledSuperseded) {
      return finalize(
        'NOT_ELIGIBLE',
        `WO sudah di-reschedule sebelumnya menjadi ${ticket.rescheduledToWoNumber || ticket.rescheduledToWoId}.`,
        ticket,
        oldDate
      );
    }

    if (isWoCompletedOrClosedServer(ticket)) {
      return finalize(
        'NOT_ELIGIBLE',
        'Work Order sudah selesai atau ditutup (Done/Closed) sehingga tidak dapat di-reschedule.',
        ticket,
        oldDate
      );
    }

    if (isInstallerActiveCheckedInUnfinished(ticket)) {
      return finalize(
        'NOT_ELIGIBLE',
        'Work Order sedang aktif dikerjakan (Check-In belum selesai) di lapangan.',
        ticket,
        oldDate
      );
    }

    const cls = classifyWorkOrderServer(ticket, todayWIB);
    if (cls.classification !== 'OVERDUE') {
      return finalize(
        'NOT_OVERDUE',
        `Status WO saat ini "${cls.classification}" (bukan OVERDUE terhadap acuan ${todayWIB}).`,
        ticket,
        oldDate
      );
    }

    if (!dateParse.valid || !dateParse.date) {
      return finalize(
        'INVALID_DATE',
        dateParse.error || 'Format Appointment Date baru tidak valid.',
        ticket,
        oldDate
      );
    }

    if (oldDate && dateParse.date === oldDate) {
      return finalize(
        'NO_CHANGE',
        `Appointment Date baru (${dateParse.date}) sama dengan jadwal saat ini.`,
        ticket,
        oldDate
      );
    }

    return finalize(
      'READY',
      `Siap di-reschedule (${oldDate || '-'} → ${dateParse.date})`,
      ticket,
      oldDate
    );
  });

  return {
    success: true,
    preview: {
      success: true,
      operationalDateWIB: todayWIB,
      fileName: params.fileName,
      summary,
      rows: previewRows
    }
  };
}

/**
 * Starts a persistent async Bulk Selection Reschedule Job.
 * Prevents duplicates via idempotencyKey + canonical active job fingerprint.
 */
export async function startBulkRescheduleJob(
  bridge: LocalStoreBridge,
  actor: RescheduleActor,
  params: {
    ticketIds: string[];
    appointmentDate: string;
    reason?: string;
    slotTime?: string;
    idempotencyKey?: string;
    jobId?: string;
    chunkSize?: number;
  },
  nowDate: Date = new Date()
): Promise<{
  success: boolean;
  reused?: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  job?: RescheduleJobState;
}> {
  if (!bridge.isSupabaseMode() && !bridge.isLocalJsonModeAllowed()) {
    return {
      success: false,
      statusCode: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'Database authoritative Supabase belum dikonfigurasi pada server.'
    };
  }

  const cleanIds = Array.from(
    new Set((params.ticketIds || []).map(id => String(id || '').trim()).filter(Boolean))
  );
  if (cleanIds.length === 0) {
    return {
      success: false,
      statusCode: 400,
      code: 'EMPTY_TICKET_IDS',
      error: 'Pilih minimal 1 Work Order untuk diproses Bulk Reschedule.'
    };
  }
  if (cleanIds.length > MAX_RESCHEDULE_JOB_ITEMS) {
    return {
      success: false,
      statusCode: 400,
      code: 'BATCH_LIMIT_EXCEEDED',
      error: `Maksimal ${MAX_RESCHEDULE_JOB_ITEMS} Work Order per job Bulk Reschedule.`
    };
  }

  const parsedDate = parseImportAppointmentDateStrict(params.appointmentDate);
  if (!parsedDate.valid || !parsedDate.date) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_DATE_FORMAT',
      error: parsedDate.error || 'Format Appointment Date baru tidak valid.'
    };
  }

  const cleanReason = String(params.reason || '').trim().slice(0, 500);
  const cleanSlotTime = params.slotTime ? String(params.slotTime).trim().slice(0, 60) : undefined;
  const cleanIdem = String(params.idempotencyKey || '').trim();

  if (params.jobId) {
    const existingById = await loadRescheduleJob(bridge, params.jobId);
    if (existingById) {
      return { success: true, reused: true, job: existingById };
    }
  }

  if (cleanIdem) {
    const idemHit = RESCHEDULE_JOB_IDEM_CACHE.get(`${actor.id}::${cleanIdem}`);
    if (idemHit && Date.now() - idemHit.ts < 15 * 60_000) {
      const existingJob = await loadRescheduleJob(bridge, idemHit.jobId);
      if (existingJob) return { success: true, reused: true, job: existingJob };
    }
  }

  const items: RescheduleJobInputItem[] = cleanIds.map(ticketId => ({
    ticketId,
    newAppointmentDate: parsedDate.date!,
    ...(cleanSlotTime ? { slotTime: cleanSlotTime } : {}),
    ...(cleanReason ? { reason: cleanReason } : {})
  }));

  const fingerprint = buildJobFingerprint(
    actor.id,
    'bulk_selection',
    items,
    cleanReason,
    cleanSlotTime
  );

  const inFlight = await findInFlightRescheduleJobByFingerprint(bridge, fingerprint);
  if (inFlight) {
    return { success: true, reused: true, job: inFlight };
  }

  const nowIso = nowDate.toISOString();
  const todayWIB = getJakartaDateStringServer(nowDate);
  const chunkSize = Math.max(
    1,
    Math.min(MAX_RESCHEDULE_JOB_CHUNK_SIZE, Number(params.chunkSize) || DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE)
  );

  const job: RescheduleJobState = {
    jobId: makeRescheduleJobId(params.jobId),
    fingerprint,
    source: 'bulk_selection',
    status: 'QUEUED',
    stageLabel: `Antrean siap (${items.length} WO → ${parsedDate.date})`,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    reason: cleanReason,
    defaultAppointmentDate: parsedDate.date!,
    slotTime: cleanSlotTime || null,
    operationalDateWIB: todayWIB,
    chunkSize,
    totalItems: items.length,
    nextIndex: 0,
    processedCount: 0,
    succeededCount: 0,
    failedCount: 0,
    ineligibleCount: 0,
    remainingCount: items.length,
    progressPercent: 0,
    items,
    results: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    startedAt: null,
    completedAt: null,
    lastError: null,
    auditLogged: false
  };

  await saveRescheduleJob(bridge, job);
  if (cleanIdem) {
    RESCHEDULE_JOB_IDEM_CACHE.set(`${actor.id}::${cleanIdem}`, { jobId: job.jobId, ts: Date.now() });
  }
  return { success: true, reused: false, job };
}

/**
 * Starts a persistent async Superadmin Overdue Import Reschedule Job.
 * Re-validates rows authoritatively against live DB right before creating the job.
 */
export async function startOverdueImportRescheduleJob(
  bridge: LocalStoreBridge,
  actor: RescheduleActor,
  params: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
    reason?: string;
    idempotencyKey?: string;
    jobId?: string;
    chunkSize?: number;
  },
  nowDate: Date = new Date()
): Promise<{
  success: boolean;
  reused?: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  job?: RescheduleJobState;
  preview?: RescheduleImportPreviewResponse;
}> {
  if (actor.role !== 'super_admin') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Akses Ditolak: Hanya Superadmin yang dapat mengeksekusi Import Reschedule Massal.'
    };
  }

  const cleanIdem = String(params.idempotencyKey || '').trim();
  if (params.jobId) {
    const existingById = await loadRescheduleJob(bridge, params.jobId);
    if (existingById) return { success: true, reused: true, job: existingById };
  }
  if (cleanIdem) {
    const idemHit = RESCHEDULE_JOB_IDEM_CACHE.get(`${actor.id}::${cleanIdem}`);
    if (idemHit && Date.now() - idemHit.ts < 15 * 60_000) {
      const existingJob = await loadRescheduleJob(bridge, idemHit.jobId);
      if (existingJob) return { success: true, reused: true, job: existingJob };
    }
  }

  const previewRes = await previewOverdueImportRows(
    bridge,
    actor,
    { fileName: params.fileName, rows: params.rows },
    nowDate
  );
  if (!previewRes.success || !previewRes.preview) {
    return {
      success: false,
      statusCode: previewRes.statusCode || 400,
      code: previewRes.code || 'PREVIEW_FAILED',
      error: previewRes.error || 'Validasi file import gagal.'
    };
  }

  const preview = previewRes.preview;
  const readyRows = preview.rows.filter(
    r => r.validationStatus === 'READY' && r.ticketId && r.newAppointmentDate
  );
  const skippedRows = preview.rows.filter(r => !r.eligibleForExecution);

  if (readyRows.length === 0) {
    return {
      success: false,
      statusCode: 400,
      code: 'NO_READY_ROWS',
      error: 'Tidak ada baris valid (READY) yang siap di-reschedule dari file ini.',
      preview
    };
  }

  const cleanReason =
    String(params.reason || '').trim().slice(0, 500) ||
    `Import Reschedule Massal (${params.fileName || 'Excel'})`;

  const items: RescheduleJobInputItem[] = readyRows.map(r => ({
    ticketId: r.ticketId!,
    woNumber: r.woNumber,
    customerName: r.customerName,
    oldAppointmentDate: r.oldAppointmentDate,
    newAppointmentDate: r.newAppointmentDate!,
    ...(r.slotTime ? { slotTime: r.slotTime } : {}),
    reason: cleanReason,
    rowNumber: r.rowNumber
  }));

  const fingerprint = buildJobFingerprint(
    actor.id,
    'superadmin_import',
    items,
    cleanReason
  );
  const inFlight = await findInFlightRescheduleJobByFingerprint(bridge, fingerprint);
  if (inFlight) {
    return { success: true, reused: true, job: inFlight, preview };
  }

  const nowIso = nowDate.toISOString();
  const chunkSize = Math.max(
    1,
    Math.min(MAX_RESCHEDULE_JOB_CHUNK_SIZE, Number(params.chunkSize) || DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE)
  );

  const job: RescheduleJobState = {
    jobId: makeRescheduleJobId(params.jobId),
    fingerprint,
    source: 'superadmin_import',
    status: 'QUEUED',
    stageLabel: `Antrean import siap (${items.length} WO valid dari ${preview.summary.totalRows} baris)`,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    reason: cleanReason,
    defaultAppointmentDate: items[0]?.newAppointmentDate,
    slotTime: null,
    operationalDateWIB: preview.operationalDateWIB,
    chunkSize,
    totalItems: items.length,
    nextIndex: 0,
    processedCount: 0,
    succeededCount: 0,
    failedCount: 0,
    ineligibleCount: 0,
    remainingCount: items.length,
    progressPercent: 0,
    items,
    results: [],
    importMeta: {
      fileName: params.fileName,
      totalFileRows: preview.summary.totalRows,
      skippedOrErrorCount: preview.summary.skippedOrErrorCount,
      noChangeCount: preview.summary.noChangeCount,
      summary: preview.summary,
      skippedRows
    },
    createdAt: nowIso,
    updatedAt: nowIso,
    startedAt: null,
    completedAt: null,
    lastError: null,
    auditLogged: false
  };

  await saveRescheduleJob(bridge, job);
  if (cleanIdem) {
    RESCHEDULE_JOB_IDEM_CACHE.set(`${actor.id}::${cleanIdem}`, { jobId: job.jobId, ts: Date.now() });
  }
  return { success: true, reused: false, job, preview };
}

/**
 * Creates a Retry child job strictly containing ONLY failed items from a prior job.
 * Succeeded and permanent ineligible rows are NEVER re-processed.
 */
export async function retryFailedRescheduleJob(
  bridge: LocalStoreBridge,
  actor: RescheduleActor,
  sourceJobId: string,
  options?: { chunkSize?: number; idempotencyKey?: string },
  nowDate: Date = new Date()
): Promise<{
  success: boolean;
  reused?: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  job?: RescheduleJobState;
}> {
  const sourceJob = await loadRescheduleJob(bridge, sourceJobId);
  if (!sourceJob) {
    return {
      success: false,
      statusCode: 404,
      code: 'JOB_NOT_FOUND',
      error: 'Job Bulk Reschedule sumber tidak ditemukan.'
    };
  }

  if (actor.role !== 'super_admin' && sourceJob.actorUserId !== actor.id) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_JOB_ACCESS',
      error: 'Anda tidak memiliki akses mengulang job Reschedule milik pengguna lain.'
    };
  }

  if (sourceJob.source === 'superadmin_import' && actor.role !== 'super_admin') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Hanya Superadmin yang dapat mengulang job Import Reschedule.'
    };
  }

  const failedTicketIds = new Set(
    sourceJob.results.filter(r => r.status === 'failed').map(r => r.ticketId)
  );
  const retryItems = sourceJob.items.filter(item => failedTicketIds.has(item.ticketId));

  if (retryItems.length === 0) {
    return {
      success: false,
      statusCode: 400,
      code: 'NO_FAILED_ITEMS',
      error: 'Tidak ada WO berstatus Gagal yang perlu diulang pada job ini.'
    };
  }

  const fingerprint = buildJobFingerprint(
    actor.id,
    sourceJob.source,
    retryItems,
    sourceJob.reason,
    sourceJob.slotTime,
    sourceJob.jobId
  );
  const inFlight = await findInFlightRescheduleJobByFingerprint(bridge, fingerprint);
  if (inFlight) {
    return { success: true, reused: true, job: inFlight };
  }

  const nowIso = nowDate.toISOString();
  const todayWIB = getJakartaDateStringServer(nowDate);
  const chunkSize = Math.max(
    1,
    Math.min(
      MAX_RESCHEDULE_JOB_CHUNK_SIZE,
      Number(options?.chunkSize) || sourceJob.chunkSize || DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE
    )
  );

  const retryJob: RescheduleJobState = {
    jobId: makeRescheduleJobId(),
    fingerprint,
    source: sourceJob.source,
    status: 'QUEUED',
    stageLabel: `Retry WO gagal siap (${retryItems.length} WO dari job sebelumnya)`,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    reason: sourceJob.reason,
    defaultAppointmentDate: sourceJob.defaultAppointmentDate,
    slotTime: sourceJob.slotTime || null,
    operationalDateWIB: todayWIB,
    chunkSize,
    totalItems: retryItems.length,
    nextIndex: 0,
    processedCount: 0,
    succeededCount: 0,
    failedCount: 0,
    ineligibleCount: 0,
    remainingCount: retryItems.length,
    progressPercent: 0,
    items: retryItems,
    results: [],
    parentJobId: sourceJob.jobId,
    createdAt: nowIso,
    updatedAt: nowIso,
    startedAt: null,
    completedAt: null,
    lastError: null,
    auditLogged: false
  };

  await saveRescheduleJob(bridge, retryJob);
  return { success: true, reused: false, job: retryJob };
}

function finalizeJobTerminalStatus(job: RescheduleJobState, nowIso: string): RescheduleJobStatus {
  if (job.failedCount === 0 && job.ineligibleCount === 0 && job.succeededCount > 0) {
    job.status = 'COMPLETED';
    job.stageLabel = `Selesai: ${job.succeededCount} WO berhasil di-reschedule.`;
  } else if (job.succeededCount > 0) {
    job.status = 'PARTIAL_FAILED';
    job.stageLabel = `Selesai sebagian: ${job.succeededCount} berhasil, ${job.failedCount} gagal, ${job.ineligibleCount} dilewati.`;
  } else {
    job.status = 'FAILED';
    job.stageLabel = `Gagal: 0 dari ${job.totalItems} WO berhasil diproses.`;
  }
  job.completedAt = nowIso;
  return job.status;
}

/**
 * Advances a persistent Reschedule Job by ONE safe chunk with a time-budget guard (< 18s),
 * persisting checkpoints so HTTP 504 / connection drops can resume seamlessly without re-processing
 * already completed WOs.
 */
export async function stepRescheduleJob(
  bridge: LocalStoreBridge,
  actor: RescheduleActor,
  jobId: string,
  options: {
    chunkSize?: number;
    timeBudgetMs?: number;
    forceInsertFailIds?: Set<string>;
    forceOldUpdateFailIds?: Set<string>;
  },
  delegates: RescheduleExecutionDelegates
): Promise<{
  success: boolean;
  inProgress?: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  job?: RescheduleJobState;
  chunkNewTickets?: any[];
  chunkOldTickets?: any[];
}> {
  const loaded = await loadRescheduleJob(bridge, jobId);
  if (!loaded) {
    return {
      success: false,
      statusCode: 404,
      code: 'JOB_NOT_FOUND',
      error: 'Job Bulk Reschedule tidak ditemukan.'
    };
  }

  if (actor.role !== 'super_admin' && loaded.actorUserId !== actor.id) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_JOB_ACCESS',
      error: 'Anda tidak memiliki akses mengeksekusi job Reschedule milik pengguna lain.'
    };
  }

  if (loaded.source === 'superadmin_import' && actor.role !== 'super_admin') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Hanya Superadmin yang dapat mengeksekusi job Import Reschedule.'
    };
  }

  if (
    loaded.status === 'COMPLETED' ||
    loaded.status === 'PARTIAL_FAILED' ||
    loaded.status === 'FAILED' ||
    loaded.nextIndex >= loaded.totalItems
  ) {
    return { success: true, inProgress: false, job: loaded, chunkNewTickets: [], chunkOldTickets: [] };
  }

  if (!acquireRescheduleStepMutex(loaded.jobId, actor.id)) {
    return { success: true, inProgress: true, job: loaded, chunkNewTickets: [], chunkOldTickets: [] };
  }

  const startedMs = Date.now();
  const timeBudgetMs = Math.max(2000, Math.min(22_000, Number(options.timeBudgetMs) || DEFAULT_STEP_TIME_BUDGET_MS));

  try {
    const job = (await loadRescheduleJob(bridge, jobId)) || loaded;
    const nowStartIso = delegates.getNow().toISOString();
    if (!job.startedAt) job.startedAt = nowStartIso;

    const chunkSize = Math.max(
      1,
      Math.min(MAX_RESCHEDULE_JOB_CHUNK_SIZE, Number(options.chunkSize || job.chunkSize) || DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE)
    );
    const totalBatches = Math.max(1, Math.ceil(job.totalItems / chunkSize));
    const currentBatchNum = Math.min(totalBatches, Math.floor(job.nextIndex / chunkSize) + 1);
    const targetChunkEnd = Math.min(job.totalItems, job.nextIndex + chunkSize);

    job.status = 'PROCESSING';
    job.stageLabel = `Memproses batch ${currentBatchNum}/${totalBatches} (${job.processedCount}/${job.totalItems} WO)...`;
    job.updatedAt = nowStartIso;
    await saveRescheduleJob(bridge, job);

    const processedResultByTicketId = new Map<string, RescheduleJobItemResult>();
    const reservedUpper = new Set<string>();
    for (const r of job.results) {
      processedResultByTicketId.set(r.ticketId, r);
      if (r.newWoNumber) reservedUpper.add(normalizeWoKey(r.newWoNumber));
    }

    const { users: authUsers, contractors: authContractors } = await delegates.loadAuthMetadata();
    const chunkNewTickets: any[] = [];
    const chunkOldTickets: any[] = [];
    let actualCursor = job.nextIndex;
    let itemsAttemptedThisStep = 0;

    for (let idx = job.nextIndex; idx < targetChunkEnd; idx++) {
      if (itemsAttemptedThisStep > 0 && Date.now() - startedMs >= timeBudgetMs) {
        break;
      }
      const item = job.items[idx];
      actualCursor = idx + 1;

      if (!item || !item.ticketId) continue;

      // Never re-process an item already persisted in job.results
      if (processedResultByTicketId.has(item.ticketId)) {
        continue;
      }

      itemsAttemptedThisStep++;
      const itemIdemKey = `${job.jobId}::${item.ticketId}`;
      const execRes = await delegates.executeSingleReschedule({
        cleanId: item.ticketId,
        user: actor,
        normalizedNewDate: item.newAppointmentDate,
        reason: item.reason ?? job.reason ?? '',
        slotTimeOverride: item.slotTime || job.slotTime || undefined,
        rawIdemKey: itemIdemKey,
        extraReservedUpper: reservedUpper,
        preloadedAuthUsers: authUsers,
        preloadedAuthContractors: authContractors,
        forceInsertFailure: Boolean(options.forceInsertFailIds?.has(item.ticketId)),
        forceOldUpdateFailure: Boolean(options.forceOldUpdateFailIds?.has(item.ticketId)),
        auditSource:
          job.source === 'superadmin_import'
            ? 'overdue_import_reschedule_job'
            : 'bulk_reschedule_job',
        deferNotification: true,
        deferAuditWrite: true,
        rescheduleJobId: job.jobId
      });

      const itemDoneIso = delegates.getNow().toISOString();

      if ('responsePayload' in execRes) {
        const p = execRes.responsePayload;
        if (p.newTicket?.woNumber) {
          reservedUpper.add(normalizeWoKey(p.newTicket.woNumber));
        }
        chunkNewTickets.push(p.newTicket);
        chunkOldTickets.push(p.oldTicket);
        const resItem: RescheduleJobItemResult = {
          ticketId: p.oldTicket?.id || item.ticketId,
          rowNumber: item.rowNumber,
          woNumber: p.oldTicket?.woNumber || item.woNumber,
          customerName: p.oldTicket?.customerName || item.customerName,
          oldAppointmentDate: p.oldAppointmentDate ?? item.oldAppointmentDate ?? null,
          newAppointmentDate: p.newAppointmentDate,
          slotTime: p.newTicket?.slotTime || item.slotTime || undefined,
          status: 'succeeded',
          newWoId: p.newTicket?.id,
          newWoNumber: p.newTicket?.woNumber,
          idempotent: Boolean(execRes.idempotent || p.idempotent),
          processedAt: itemDoneIso
        };
        processedResultByTicketId.set(item.ticketId, resItem);
        job.results.push(resItem);
      } else if (
        execRes.code === 'WO_ALREADY_RESCHEDULED' &&
        execRes.existingReplacement &&
        (execRes.existingReplacement.additionalFields?.rescheduleJobId === job.jobId ||
          execRes.existingReplacement.rescheduleJobId === job.jobId)
      ) {
        // Reconcile item succeeded in a timed-out previous gateway invocation for THIS exact job
        const repl = execRes.existingReplacement;
        if (repl.woNumber) reservedUpper.add(normalizeWoKey(repl.woNumber));
        chunkNewTickets.push(repl);
        const resItem: RescheduleJobItemResult = {
          ticketId: execRes.ticketMeta?.ticketId || item.ticketId,
          rowNumber: item.rowNumber,
          woNumber: execRes.ticketMeta?.woNumber || item.woNumber,
          customerName: execRes.ticketMeta?.customerName || item.customerName,
          oldAppointmentDate: execRes.ticketMeta?.oldAppointmentDate ?? item.oldAppointmentDate ?? null,
          newAppointmentDate: item.newAppointmentDate,
          slotTime: repl.slotTime || item.slotTime || undefined,
          status: 'succeeded',
          newWoId: repl.id,
          newWoNumber: repl.woNumber,
          idempotent: true,
          processedAt: itemDoneIso
        };
        processedResultByTicketId.set(item.ticketId, resItem);
        job.results.push(resItem);
      } else {
        const isIneligible = INELIGIBLE_RESCHEDULE_CODES.has(execRes.code);
        const resItem: RescheduleJobItemResult = {
          ticketId: execRes.ticketMeta?.ticketId || item.ticketId,
          rowNumber: item.rowNumber,
          woNumber: execRes.ticketMeta?.woNumber || item.woNumber,
          customerName: execRes.ticketMeta?.customerName || item.customerName,
          oldAppointmentDate: execRes.ticketMeta?.oldAppointmentDate ?? item.oldAppointmentDate ?? null,
          newAppointmentDate: item.newAppointmentDate,
          slotTime: item.slotTime || job.slotTime || undefined,
          status: isIneligible ? 'ineligible' : 'failed',
          code: execRes.code,
          error: execRes.error,
          processedAt: itemDoneIso
        };
        processedResultByTicketId.set(item.ticketId, resItem);
        job.results.push(resItem);
      }

      // Periodic in-chunk checkpoint every 4 items so abrupt gateway disconnect loses minimal progress
      if (itemsAttemptedThisStep % 4 === 0 && idx + 1 < targetChunkEnd) {
        job.nextIndex = actualCursor;
        job.updatedAt = itemDoneIso;
        await saveRescheduleJob(bridge, job);
      }
    }

    const nowEndIso = delegates.getNow().toISOString();
    job.nextIndex = actualCursor;
    job.updatedAt = nowEndIso;
    recomputeJobCounters(job);
    job.lastError = job.results.find(r => r.status === 'failed')?.error || null;

    if (chunkNewTickets.length > 0) {
      await delegates.notifyChunkLeaders(chunkNewTickets, authUsers).catch(() => {});
    }

    const finished = job.nextIndex >= job.totalItems;
    if (finished) {
      finalizeJobTerminalStatus(job, nowEndIso);
      if (!job.auditLogged) {
        job.auditLogged = true;
        await bridge.logServerAuditAsync(
          job.source === 'superadmin_import'
            ? 'Overdue WO Import Rescheduled'
            : 'Overdue WO Bulk Rescheduled',
          'work_order',
          job.jobId,
          `${job.source === 'superadmin_import' ? 'Import Reschedule' : 'Bulk Reschedule'} (${job.status}) oleh ${actor.name} (${actor.role}): ${job.succeededCount}/${job.totalItems} berhasil, ${job.ineligibleCount} tidak memenuhi syarat, ${job.failedCount} gagal.${job.reason ? ` Alasan: ${job.reason}` : ''}`,
          actor,
          {
            metadata: {
              jobId: job.jobId,
              source: job.source,
              parentJobId: job.parentJobId || null,
              totalItems: job.totalItems,
              succeededCount: job.succeededCount,
              failedCount: job.failedCount,
              ineligibleCount: job.ineligibleCount,
              fileName: job.importMeta?.fileName || null,
              reason: job.reason || null
            }
          }
        );
      }
    } else {
      job.stageLabel = `Diproses ${job.processedCount}/${job.totalItems} WO (${job.succeededCount} berhasil)...`;
    }

    await saveRescheduleJob(bridge, job);
    return {
      success: true,
      inProgress: !finished,
      job,
      chunkNewTickets,
      chunkOldTickets
    };
  } finally {
    releaseRescheduleStepMutex(jobId);
  }
}
