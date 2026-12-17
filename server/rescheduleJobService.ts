import crypto from 'crypto';
import {
  PROTECTED_PRODUCTION_WO_IDS,
  getWorkOrdersByWoNumbersInSupabase
} from './supabaseAdapter.ts';
import type { LocalStoreBridge } from './centralizedDeletionService.ts';
import {
  type BulkJobPersistenceError,
  type BulkOperationBatchRecord,
  type BulkOperationClaimResult,
  type BulkOperationItemCommitInput,
  type BulkOperationItemRecord,
  type BulkOperationJobRecord,
  checkpointBulkOperationItems,
  claimNextBulkOperationBatch,
  classifyErrorCategory,
  commitBulkOperationBatch,
  createBulkOperationJobRecord,
  findActiveOrRecentBulkJob,
  isActorAllowedToAccessBulkJob,
  loadBulkOperationFailedItems,
  loadBulkOperationJobBundle,
  loadBulkOperationJobHeader,
  loadBulkOperationJobItemsPage,
  logBulkOpEvent,
  makeWorkerLockId,
  runWithBoundedConcurrency,
  sanitizePublicErrorMessage,
  updateBulkOperationJobMetadata
} from './bulkOperationJobStore.ts';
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

export interface RescheduleBatchPreloadContext {
  ticketsById: Map<string, any>;
  ticketsByWoUpper: Map<string, any>;
  replacementsByOriginalId: Map<string, any>;
  reservedPrefixNumbers: Set<string>;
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
    preloadedTicket?: any;
    preloadedExistingReplacement?: any | null;
    skipPrefixDbLookup?: boolean;
    deferLocalSave?: boolean;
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
  preloadBatchContext?: (ticketIds: string[]) => Promise<RescheduleBatchPreloadContext>;
  persistLocalBatchFlush?: () => void;
}

export const DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE = 16;
export const MAX_RESCHEDULE_JOB_CHUNK_SIZE = 50;
export const MAX_RESCHEDULE_JOB_ITEMS = 5000;
export const RESCHEDULE_INLINE_ITEMS_CAP = 250;
export const RESCHEDULE_BATCH_CONCURRENCY = 4;
const DEFAULT_STEP_TIME_BUDGET_MS = 18_000;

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

function mapStoreStatusToRescheduleStatus(status: BulkOperationJobRecord['status']): RescheduleJobStatus {
  switch (status) {
    case 'queued':
      return 'QUEUED';
    case 'processing':
      return 'PROCESSING';
    case 'completed':
      return 'COMPLETED';
    case 'completed_with_errors':
      return 'PARTIAL_FAILED';
    case 'failed':
    case 'cancelled':
      return 'FAILED';
    default:
      return 'PROCESSING';
  }
}

function mapBulkItemToResult(
  it: BulkOperationItemRecord,
  defaultAppointmentDate?: string
): RescheduleJobItemResult | null {
  if (it.status === 'pending' || it.status === 'processing') return null;
  const rp = it.resultPayload || {};
  const statusMapped: RescheduleJobItemResult['status'] =
    it.status === 'succeeded'
      ? 'succeeded'
      : it.status === 'ineligible' || it.status === 'skipped'
        ? 'ineligible'
        : 'failed';

  return {
    ticketId: String(rp.ticketId || it.targetId),
    ...(typeof it.inputPayload?.rowNumber === 'number' ? { rowNumber: it.inputPayload.rowNumber } : {}),
    woNumber: rp.woNumber || it.woNumber || it.inputPayload?.woNumber,
    customerName: rp.customerName || it.inputPayload?.customerName,
    oldAppointmentDate: rp.oldAppointmentDate ?? it.inputPayload?.oldAppointmentDate ?? null,
    newAppointmentDate: String(rp.newAppointmentDate || it.inputPayload?.newAppointmentDate || defaultAppointmentDate || ''),
    slotTime: rp.slotTime || it.inputPayload?.slotTime || undefined,
    status: statusMapped,
    ...(it.resultCode ? { code: it.resultCode } : {}),
    ...(it.resultMessage ? { error: it.resultMessage } : {}),
    ...(rp.newWoId ? { newWoId: rp.newWoId } : {}),
    ...(rp.newWoNumber ? { newWoNumber: rp.newWoNumber } : {}),
    ...(typeof rp.idempotent === 'boolean' ? { idempotent: rp.idempotent } : {}),
    processedAt: it.processedAt || it.updatedAt
  };
}

function mapJobBundleToRescheduleState(
  job: BulkOperationJobRecord,
  items: BulkOperationItemRecord[],
  _batches?: BulkOperationBatchRecord[],
  options?: { recentResults?: RescheduleJobItemResult[]; itemsTruncated?: boolean }
): RescheduleJobState {
  const params = job.params || {};
  const summary = job.summary || {};
  const source: RescheduleJobSource =
    job.jobType === 'overdue_import_reschedule' ? 'superadmin_import' : 'bulk_selection';

  const mappedItems: RescheduleJobInputItem[] = items.map(it => ({
    ticketId: it.targetId,
    woNumber: it.woNumber || it.inputPayload?.woNumber,
    customerName: it.inputPayload?.customerName,
    oldAppointmentDate: it.inputPayload?.oldAppointmentDate ?? null,
    newAppointmentDate: String(it.inputPayload?.newAppointmentDate || params.defaultAppointmentDate || ''),
    ...(it.inputPayload?.slotTime ? { slotTime: it.inputPayload.slotTime } : {}),
    ...(it.inputPayload?.reason ? { reason: it.inputPayload.reason } : {}),
    ...(typeof it.inputPayload?.rowNumber === 'number' ? { rowNumber: it.inputPayload.rowNumber } : {})
  }));

  const mappedResults: RescheduleJobItemResult[] = [];
  let succeededCount = 0;
  let failedCount = 0;
  let ineligibleCount = 0;
  let firstPendingIdx = items.length;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.status === 'pending' || it.status === 'processing') {
      if (firstPendingIdx === items.length) firstPendingIdx = i;
      continue;
    }
    const mapped = mapBulkItemToResult(it, params.defaultAppointmentDate);
    if (!mapped) continue;
    if (mapped.status === 'succeeded') succeededCount++;
    else if (mapped.status === 'ineligible') ineligibleCount++;
    else failedCount++;
    mappedResults.push(mapped);
  }

  // Lightweight summary path when items were intentionally omitted (large jobs or list views)
  const isTruncated = Boolean(
    options?.itemsTruncated ?? (items.length < job.totalItems && job.totalItems > 0)
  );
  if (items.length === 0 && job.totalItems > 0) {
    succeededCount = job.succeededItems;
    failedCount = job.failedItems;
    ineligibleCount = job.skippedItems;
    firstPendingIdx = Math.min(job.totalItems, job.processedItems);
    if (Array.isArray(options?.recentResults) && options.recentResults.length > 0) {
      mappedResults.push(...options.recentResults);
    }
  }

  const totalItems = Math.max(job.totalItems, mappedItems.length);
  const processedCount = items.length > 0 ? succeededCount + failedCount + ineligibleCount : job.processedItems;
  const remainingCount = Math.max(0, totalItems - processedCount);
  const progressPercent = totalItems > 0 ? Math.min(100, Math.round((processedCount / totalItems) * 100)) : 100;
  const status = mapStoreStatusToRescheduleStatus(job.status);

  const stageLabel =
    summary.stageLabel ||
    (status === 'QUEUED'
      ? `Antrean siap (${totalItems} WO)`
      : status === 'PROCESSING'
        ? `Diproses ${processedCount}/${totalItems} WO (${succeededCount} berhasil)...`
        : status === 'COMPLETED'
          ? `Selesai: ${succeededCount} WO berhasil di-reschedule.`
          : status === 'PARTIAL_FAILED'
            ? `Selesai sebagian: ${succeededCount} berhasil, ${failedCount} gagal, ${ineligibleCount} dilewati.`
            : `Gagal: ${succeededCount}/${totalItems} WO berhasil diproses.`);

  return {
    jobId: job.id,
    fingerprint: job.fingerprint || '',
    source,
    status,
    stageLabel,
    actorUserId: job.createdById,
    actorName: job.createdByName,
    actorRole: job.createdByRole,
    reason: String(params.reason || ''),
    defaultAppointmentDate: params.defaultAppointmentDate,
    slotTime: params.slotTime ?? null,
    operationalDateWIB: String(params.operationalDateWIB || getJakartaDateStringServer()),
    chunkSize: job.chunkSize,
    totalItems,
    nextIndex: firstPendingIdx,
    processedCount,
    succeededCount,
    failedCount,
    ineligibleCount,
    remainingCount,
    progressPercent,
    ...(isTruncated ? { itemsTruncated: true } : {}),
    items: mappedItems,
    results: mappedResults,
    ...(params.importMeta ? { importMeta: params.importMeta } : {}),
    ...(params.parentJobId ? { parentJobId: params.parentJobId } : {}),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt || null,
    completedAt: job.completedAt || null,
    lastError: job.errorMessage || null,
    auditLogged: Boolean(summary.auditLogged)
  };
}

export async function loadRescheduleJob(
  bridge: LocalStoreBridge,
  jobId: string,
  options?: { includeItems?: boolean }
): Promise<RescheduleJobState | null> {
  const job = await loadBulkOperationJobHeader(bridge, jobId);
  if (!job) return null;
  if (job.jobType !== 'bulk_reschedule' && job.jobType !== 'overdue_import_reschedule') {
    return null;
  }

  const shouldLoadFullItems =
    options?.includeItems === true ||
    (options?.includeItems !== false && job.totalItems <= RESCHEDULE_INLINE_ITEMS_CAP);

  if (shouldLoadFullItems) {
    const bundle = await loadBulkOperationJobBundle(bridge, jobId, { includeItems: true });
    if (!bundle) return null;
    return mapJobBundleToRescheduleState(bundle.job, bundle.items, bundle.batches, { itemsTruncated: false });
  }

  // For large jobs (> 250 items), avoid transferring all items on every poll; load up to 100 failed/ineligible summaries
  const recentIssuePage = await loadBulkOperationJobItemsPage(bridge, jobId, {
    status: ['failed', 'ineligible', 'skipped'],
    limit: 100,
    includePayloads: true
  });
  const recentResults = recentIssuePage.items
    .map(it => mapBulkItemToResult(it, job.params?.defaultAppointmentDate))
    .filter((r): r is RescheduleJobItemResult => Boolean(r));

  return mapJobBundleToRescheduleState(job, [], undefined, {
    recentResults,
    itemsTruncated: job.totalItems > 0
  });
}

export async function loadRescheduleJobItemsPage(
  bridge: LocalStoreBridge,
  jobId: string,
  actor: RescheduleActor,
  options?: {
    status?:
      | 'pending'
      | 'processing'
      | 'succeeded'
      | 'failed'
      | 'skipped'
      | 'ineligible'
      | Array<'pending' | 'processing' | 'succeeded' | 'failed' | 'skipped' | 'ineligible'>;
    cursorIndex?: number;
    offset?: number;
    limit?: number;
  }
): Promise<{
  success: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  results?: RescheduleJobItemResult[];
  total?: number;
  hasMore?: boolean;
  nextCursorIndex?: number | null;
}> {
  const job = await loadBulkOperationJobHeader(bridge, jobId);
  if (!job || (job.jobType !== 'bulk_reschedule' && job.jobType !== 'overdue_import_reschedule')) {
    return {
      success: false,
      statusCode: 404,
      code: 'JOB_NOT_FOUND',
      error: 'Job Bulk Reschedule tidak ditemukan.'
    };
  }
  const accessCheck = isActorAllowedToAccessBulkJob(job, actor);
  if (!accessCheck.allowed) {
    return {
      success: false,
      statusCode: 403,
      code: accessCheck.code || 'FORBIDDEN_JOB_ACCESS',
      error: accessCheck.error || 'Anda tidak memiliki akses ke item job ini.'
    };
  }
  const page = await loadBulkOperationJobItemsPage(bridge, jobId, {
    status: options?.status,
    cursorIndex: options?.cursorIndex,
    offset: options?.offset,
    limit: options?.limit || 100,
    includePayloads: true
  });
  const results = page.items.map(it => {
    const mapped = mapBulkItemToResult(it, job.params?.defaultAppointmentDate);
    if (mapped) return mapped;
    return {
      ticketId: it.targetId,
      ...(typeof it.inputPayload?.rowNumber === 'number' ? { rowNumber: it.inputPayload.rowNumber } : {}),
      woNumber: it.woNumber || it.inputPayload?.woNumber,
      customerName: it.inputPayload?.customerName,
      oldAppointmentDate: it.inputPayload?.oldAppointmentDate ?? null,
      newAppointmentDate: String(it.inputPayload?.newAppointmentDate || job.params?.defaultAppointmentDate || ''),
      slotTime: it.inputPayload?.slotTime || undefined,
      status: 'failed' as const,
      code: 'PENDING',
      error: 'Belum selesai diproses'
    };
  });
  return {
    success: true,
    results,
    total: job.totalItems,
    hasMore: page.hasMore,
    nextCursorIndex: page.nextCursorIndex
  };
}

export async function listRescheduleJobsForActor(
  bridge: LocalStoreBridge,
  actor: RescheduleActor,
  options?: { onlyActive?: boolean }
): Promise<RescheduleJobState[]> {
  const rows = await findActiveOrRecentBulkJob(bridge, {
    jobType: ['bulk_reschedule', 'overdue_import_reschedule'],
    actorId: actor.id,
    actorRole: actor.role,
    onlyActive: Boolean(options?.onlyActive),
    limit: 12
  });

  return rows
    .filter(j => isActorAllowedToAccessBulkJob(j, actor).allowed)
    .map(j => mapJobBundleToRescheduleState(j, []));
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

  const startedMs = Date.now();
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

  // Batch fetch matching Work Orders in chunks without N+1 roundtrips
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
        error: sanitizePublicErrorMessage(
          batchRes.error?.message,
          'Gagal memvalidasi Work Order terhadap database Supabase.'
        )
      };
    }
    dbTicketsPool = batchRes.data;
  } else if (bridge.isLocalJsonModeAllowed()) {
    dbTicketsPool = Array.isArray(bridge.db?.tickets) ? bridge.db.tickets : [];
  }

  const activeByWoNumber = new Map<string, any[]>();
  const deletedByWoNumber = new Map<string, any[]>();

  for (const t of dbTicketsPool) {
    if (!t) continue;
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

  logBulkOpEvent({
    jobId: 'preview',
    jobType: 'overdue_import_reschedule',
    stage: 'preview_completed',
    durationMs: Date.now() - startedMs,
    total: summary.totalRows,
    succeeded: summary.readyCount,
    skipped: summary.skippedOrErrorCount,
    actorRole: actor.role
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

  try {
    if (params.jobId) {
      const existingById = await loadRescheduleJob(bridge, params.jobId);
      if (existingById) {
        return { success: true, reused: true, job: existingById };
      }
    }

    if (cleanIdem) {
      const persistedIdem = await findActiveOrRecentBulkJob(bridge, {
        jobType: 'bulk_reschedule',
        idempotencyKey: cleanIdem,
        actorId: actor.id,
        actorRole: actor.role,
        limit: 1
      });
      if (persistedIdem.length > 0) {
        const full = await loadRescheduleJob(bridge, persistedIdem[0].id);
        if (full) return { success: true, reused: true, job: full };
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

    const activeByFingerprint = await findActiveOrRecentBulkJob(bridge, {
      jobType: 'bulk_reschedule',
      fingerprint,
      onlyActive: true,
      limit: 1
    });
    if (activeByFingerprint.length > 0) {
      const full = await loadRescheduleJob(bridge, activeByFingerprint[0].id);
      if (full) return { success: true, reused: true, job: full };
    }

    const todayWIB = getJakartaDateStringServer(nowDate);
    const chunkSize = Math.max(
      1,
      Math.min(MAX_RESCHEDULE_JOB_CHUNK_SIZE, Number(params.chunkSize) || DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE)
    );
    const newJobId = makeRescheduleJobId(params.jobId);

    const created = await createBulkOperationJobRecord(bridge, {
      jobId: newJobId,
      jobType: 'bulk_reschedule',
      fingerprint,
      idempotencyKey: cleanIdem || undefined,
      actor,
      chunkSize,
      params: {
        reason: cleanReason,
        defaultAppointmentDate: parsedDate.date!,
        slotTime: cleanSlotTime || null,
        operationalDateWIB: todayWIB
      },
      summary: {
        stageLabel: `Antrean siap (${items.length} WO → ${parsedDate.date})`,
        auditLogged: false
      },
      items: items.map(it => ({
        targetId: it.ticketId,
        woNumber: it.woNumber,
        inputPayload: {
          newAppointmentDate: it.newAppointmentDate,
          ...(it.slotTime ? { slotTime: it.slotTime } : {}),
          ...(it.reason ? { reason: it.reason } : {})
        }
      }))
    });

    logBulkOpEvent({
      jobId: newJobId,
      jobType: 'bulk_reschedule',
      stage: 'job_created',
      total: items.length,
      actorRole: actor.role
    });

    const inlineItems = created.items.length <= RESCHEDULE_INLINE_ITEMS_CAP ? created.items : [];
    return {
      success: true,
      reused: false,
      job: mapJobBundleToRescheduleState(created.job, inlineItems, created.batches, {
        itemsTruncated: created.items.length > RESCHEDULE_INLINE_ITEMS_CAP
      })
    };
  } catch (err: any) {
    const persistenceErr = err as BulkJobPersistenceError;
    return {
      success: false,
      statusCode: persistenceErr.httpStatus || 500,
      code: persistenceErr.code || 'JOB_START_FAILED',
      error: sanitizePublicErrorMessage(err, 'Gagal membuat pekerjaan Bulk Reschedule.')
    };
  }
}

/**
 * Starts a persistent async Superadmin Overdue Import Reschedule Job.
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
  try {
    if (params.jobId) {
      const existingById = await loadRescheduleJob(bridge, params.jobId);
      if (existingById) return { success: true, reused: true, job: existingById };
    }
    if (cleanIdem) {
      const persistedIdem = await findActiveOrRecentBulkJob(bridge, {
        jobType: 'overdue_import_reschedule',
        idempotencyKey: cleanIdem,
        actorId: actor.id,
        actorRole: actor.role,
        limit: 1
      });
      if (persistedIdem.length > 0) {
        const full = await loadRescheduleJob(bridge, persistedIdem[0].id);
        if (full) return { success: true, reused: true, job: full };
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
    const activeByFingerprint = await findActiveOrRecentBulkJob(bridge, {
      jobType: 'overdue_import_reschedule',
      fingerprint,
      onlyActive: true,
      limit: 1
    });
    if (activeByFingerprint.length > 0) {
      const full = await loadRescheduleJob(bridge, activeByFingerprint[0].id);
      if (full) return { success: true, reused: true, job: full, preview };
    }

    const chunkSize = Math.max(
      1,
      Math.min(MAX_RESCHEDULE_JOB_CHUNK_SIZE, Number(params.chunkSize) || DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE)
    );
    const newJobId = makeRescheduleJobId(params.jobId);

    const created = await createBulkOperationJobRecord(bridge, {
      jobId: newJobId,
      jobType: 'overdue_import_reschedule',
      fingerprint,
      idempotencyKey: cleanIdem || undefined,
      actor,
      chunkSize,
      params: {
        reason: cleanReason,
        defaultAppointmentDate: items[0]?.newAppointmentDate,
        slotTime: null,
        operationalDateWIB: preview.operationalDateWIB,
        importMeta: {
          fileName: params.fileName,
          totalFileRows: preview.summary.totalRows,
          skippedOrErrorCount: preview.summary.skippedOrErrorCount,
          noChangeCount: preview.summary.noChangeCount,
          summary: preview.summary,
          skippedRows: skippedRows.slice(0, 500)
        }
      },
      summary: {
        stageLabel: `Antrean import siap (${items.length} WO valid dari ${preview.summary.totalRows} baris)`,
        auditLogged: false
      },
      items: items.map(it => ({
        targetId: it.ticketId,
        woNumber: it.woNumber,
        inputPayload: {
          woNumber: it.woNumber,
          customerName: it.customerName,
          oldAppointmentDate: it.oldAppointmentDate,
          newAppointmentDate: it.newAppointmentDate,
          ...(it.slotTime ? { slotTime: it.slotTime } : {}),
          ...(it.reason ? { reason: it.reason } : {}),
          ...(typeof it.rowNumber === 'number' ? { rowNumber: it.rowNumber } : {})
        }
      }))
    });

    logBulkOpEvent({
      jobId: newJobId,
      jobType: 'overdue_import_reschedule',
      stage: 'job_created',
      total: items.length,
      skipped: preview.summary.skippedOrErrorCount,
      actorRole: actor.role
    });

    const inlineItems = created.items.length <= RESCHEDULE_INLINE_ITEMS_CAP ? created.items : [];
    return {
      success: true,
      reused: false,
      job: mapJobBundleToRescheduleState(created.job, inlineItems, created.batches, {
        itemsTruncated: created.items.length > RESCHEDULE_INLINE_ITEMS_CAP
      }),
      preview
    };
  } catch (err: any) {
    const persistenceErr = err as BulkJobPersistenceError;
    return {
      success: false,
      statusCode: persistenceErr.httpStatus || 500,
      code: persistenceErr.code || 'JOB_START_FAILED',
      error: sanitizePublicErrorMessage(err, 'Gagal membuat pekerjaan Import Reschedule.')
    };
  }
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
  const sourceHeader = await loadBulkOperationJobHeader(bridge, sourceJobId);
  if (
    !sourceHeader ||
    (sourceHeader.jobType !== 'bulk_reschedule' && sourceHeader.jobType !== 'overdue_import_reschedule')
  ) {
    return {
      success: false,
      statusCode: 404,
      code: 'JOB_NOT_FOUND',
      error: 'Job Bulk Reschedule sumber tidak ditemukan.'
    };
  }

  const accessCheck = isActorAllowedToAccessBulkJob(sourceHeader, actor);
  if (!accessCheck.allowed) {
    return {
      success: false,
      statusCode: 403,
      code: accessCheck.code || 'FORBIDDEN_JOB_ACCESS',
      error: accessCheck.error || 'Anda tidak memiliki akses mengulang job Reschedule milik pengguna lain.'
    };
  }

  const sourceParams = sourceHeader.params || {};
  const failedRecords = await loadBulkOperationFailedItems(bridge, sourceJobId, MAX_RESCHEDULE_JOB_ITEMS);
  const retryItems: RescheduleJobInputItem[] = failedRecords.map(it => ({
    ticketId: it.targetId,
    woNumber: it.woNumber || it.inputPayload?.woNumber,
    customerName: it.inputPayload?.customerName,
    oldAppointmentDate: it.inputPayload?.oldAppointmentDate ?? null,
    newAppointmentDate: String(
      it.inputPayload?.newAppointmentDate || sourceParams.defaultAppointmentDate || ''
    ),
    ...(it.inputPayload?.slotTime ? { slotTime: it.inputPayload.slotTime } : {}),
    ...(it.inputPayload?.reason ? { reason: it.inputPayload.reason } : {}),
    ...(typeof it.inputPayload?.rowNumber === 'number' ? { rowNumber: it.inputPayload.rowNumber } : {})
  }));

  if (retryItems.length === 0) {
    return {
      success: false,
      statusCode: 400,
      code: 'NO_FAILED_ITEMS',
      error: 'Tidak ada WO berstatus Gagal yang perlu diulang pada job ini.'
    };
  }

  const sourceKind: RescheduleJobSource =
    sourceHeader.jobType === 'overdue_import_reschedule' ? 'superadmin_import' : 'bulk_selection';
  const sourceReason = String(sourceParams.reason || '');
  const sourceSlotTime = sourceParams.slotTime ?? null;

  const fingerprint = buildJobFingerprint(
    actor.id,
    sourceKind,
    retryItems,
    sourceReason,
    sourceSlotTime,
    sourceHeader.id
  );

  const jobType = sourceHeader.jobType;

  try {
    const inFlight = await findActiveOrRecentBulkJob(bridge, {
      jobType,
      fingerprint,
      onlyActive: true,
      limit: 1
    });
    if (inFlight.length > 0) {
      const full = await loadRescheduleJob(bridge, inFlight[0].id);
      if (full) return { success: true, reused: true, job: full };
    }

    const todayWIB = getJakartaDateStringServer(nowDate);
    const chunkSize = Math.max(
      1,
      Math.min(
        MAX_RESCHEDULE_JOB_CHUNK_SIZE,
        Number(options?.chunkSize) || sourceHeader.chunkSize || DEFAULT_RESCHEDULE_JOB_CHUNK_SIZE
      )
    );
    const retryJobId = makeRescheduleJobId();

    const created = await createBulkOperationJobRecord(bridge, {
      jobId: retryJobId,
      jobType,
      fingerprint,
      idempotencyKey: options?.idempotencyKey,
      actor,
      chunkSize,
      params: {
        reason: sourceReason,
        defaultAppointmentDate: sourceParams.defaultAppointmentDate,
        slotTime: sourceSlotTime,
        operationalDateWIB: todayWIB,
        parentJobId: sourceHeader.id
      },
      summary: {
        stageLabel: `Retry WO gagal siap (${retryItems.length} WO dari job sebelumnya)`,
        auditLogged: false
      },
      items: retryItems.map(it => ({
        targetId: it.ticketId,
        woNumber: it.woNumber,
        inputPayload: {
          woNumber: it.woNumber,
          customerName: it.customerName,
          oldAppointmentDate: it.oldAppointmentDate,
          newAppointmentDate: it.newAppointmentDate,
          ...(it.slotTime ? { slotTime: it.slotTime } : {}),
          ...(it.reason ? { reason: it.reason } : {}),
          ...(typeof it.rowNumber === 'number' ? { rowNumber: it.rowNumber } : {})
        }
      }))
    });

    logBulkOpEvent({
      jobId: retryJobId,
      jobType,
      stage: 'retry_job_created',
      total: retryItems.length,
      retryCount: 1,
      actorRole: actor.role
    });

    const inlineItems = created.items.length <= RESCHEDULE_INLINE_ITEMS_CAP ? created.items : [];
    return {
      success: true,
      reused: false,
      job: mapJobBundleToRescheduleState(created.job, inlineItems, created.batches, {
        itemsTruncated: created.items.length > RESCHEDULE_INLINE_ITEMS_CAP
      })
    };
  } catch (err: any) {
    const persistenceErr = err as BulkJobPersistenceError;
    return {
      success: false,
      statusCode: persistenceErr.httpStatus || 500,
      code: persistenceErr.code || 'RETRY_CREATE_FAILED',
      error: sanitizePublicErrorMessage(err, 'Gagal menyiapkan job retry untuk WO yang gagal.')
    };
  }
}

/**
 * Advances a persistent Reschedule Job by ONE batch claimed atomically via
 * `FOR UPDATE SKIP LOCKED` + lease TTL. Executes batch items with bounded
 * concurrency (`CONCURRENCY = 4`) after a batch pre-fetch so Vercel 30s timeouts
 * never occur and mid-batch crashes resume cleanly without duplicate updates.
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
  const initialJob = await loadBulkOperationJobHeader(bridge, jobId);
  if (
    !initialJob ||
    (initialJob.jobType !== 'bulk_reschedule' && initialJob.jobType !== 'overdue_import_reschedule')
  ) {
    return {
      success: false,
      statusCode: 404,
      code: 'JOB_NOT_FOUND',
      error: 'Job Bulk Reschedule tidak ditemukan.'
    };
  }

  const accessCheck = isActorAllowedToAccessBulkJob(initialJob, actor);
  if (!accessCheck.allowed) {
    return {
      success: false,
      statusCode: 403,
      code: accessCheck.code || 'FORBIDDEN_JOB_ACCESS',
      error: accessCheck.error || 'Anda tidak memiliki akses mengeksekusi job Reschedule milik pengguna lain.'
    };
  }

  if (['completed', 'completed_with_errors', 'failed', 'cancelled'].includes(initialJob.status)) {
    const terminalJob = await loadRescheduleJob(bridge, jobId);
    return {
      success: true,
      inProgress: false,
      job: terminalJob || mapJobBundleToRescheduleState(initialJob, []),
      chunkNewTickets: [],
      chunkOldTickets: []
    };
  }

  const workerId = makeWorkerLockId('rs');
  const startedMs = Date.now();
  const timeBudgetMs = Math.max(2000, Math.min(22_000, Number(options.timeBudgetMs) || DEFAULT_STEP_TIME_BUDGET_MS));

  let claimRes: BulkOperationClaimResult;
  try {
    claimRes = await claimNextBulkOperationBatch(bridge, jobId, workerId, 45);
  } catch (err: any) {
    const pErr = err as BulkJobPersistenceError;
    return {
      success: false,
      statusCode: pErr.httpStatus || 500,
      code: pErr.code || 'BATCH_CLAIM_FAILED',
      error: sanitizePublicErrorMessage(err, 'Gagal mengklaim batch reschedule.')
    };
  }

  if (!claimRes.claimed || !claimRes.batch) {
    const latestState = await loadRescheduleJob(bridge, jobId);
    if (claimRes.conflict) {
      return {
        success: false,
        statusCode: 409,
        code: 'JOB_BATCH_CONTENTION',
        error: 'Batch sedang diproses oleh request lain. Silakan tunggu sejenak.',
        job: latestState || mapJobBundleToRescheduleState(claimRes.job, [])
      };
    }
    return {
      success: true,
      inProgress: false,
      job: latestState || mapJobBundleToRescheduleState(claimRes.job, []),
      chunkNewTickets: [],
      chunkOldTickets: []
    };
  }

  const batch = claimRes.batch;
  const claimedItems: BulkOperationItemRecord[] = claimRes.items;
  const params = claimRes.job.params || {};
  const source: RescheduleJobSource =
    claimRes.job.jobType === 'overdue_import_reschedule' ? 'superadmin_import' : 'bulk_selection';

  const { users: authUsers, contractors: authContractors } = await delegates.loadAuthMetadata();
  const targetIdsForPreload = claimedItems.map(it => it.targetId).filter(Boolean);
  const preloadCtx = delegates.preloadBatchContext
    ? await delegates.preloadBatchContext(targetIdsForPreload)
    : undefined;

  const reservedUpper = new Set<string>(preloadCtx?.reservedPrefixNumbers || []);

  const chunkNewTickets: any[] = [];
  const chunkOldTickets: any[] = [];
  const commitResults: BulkOperationItemCommitInput[] = [];
  const pendingCheckpointBuffer: BulkOperationItemCommitInput[] = [];

  await runWithBoundedConcurrency(claimedItems, RESCHEDULE_BATCH_CONCURRENCY, async item => {
    if (commitResults.length > 0 && Date.now() - startedMs >= timeBudgetMs) {
      return;
    }

    const input = item.inputPayload || {};
    const ticketId = item.targetId;
    const itemIdemKey = `${jobId}::${ticketId}`;
    const preloadedTicket =
      preloadCtx?.ticketsById.get(ticketId) ||
      preloadCtx?.ticketsByWoUpper.get(normalizeWoKey(ticketId)) ||
      undefined;
    const resolvedTicketId = preloadedTicket?.id ? String(preloadedTicket.id) : ticketId;
    const preloadedReplacement = preloadCtx
      ? preloadCtx.replacementsByOriginalId.get(resolvedTicketId) ?? null
      : undefined;

    try {
      const execRes = await delegates.executeSingleReschedule({
        cleanId: ticketId,
        user: actor,
        normalizedNewDate: String(input.newAppointmentDate || params.defaultAppointmentDate || ''),
        reason: String(input.reason ?? params.reason ?? ''),
        slotTimeOverride: input.slotTime || params.slotTime || undefined,
        rawIdemKey: itemIdemKey,
        extraReservedUpper: reservedUpper,
        preloadedAuthUsers: authUsers,
        preloadedAuthContractors: authContractors,
        preloadedTicket,
        preloadedExistingReplacement: preloadedReplacement,
        skipPrefixDbLookup: Boolean(preloadCtx),
        deferLocalSave: true,
        forceInsertFailure: Boolean(options.forceInsertFailIds?.has(ticketId)),
        forceOldUpdateFailure: Boolean(options.forceOldUpdateFailIds?.has(ticketId)),
        auditSource:
          source === 'superadmin_import' ? 'overdue_import_reschedule_job' : 'bulk_reschedule_job',
        deferNotification: true,
        deferAuditWrite: true,
        rescheduleJobId: jobId
      });

      let commitItem: BulkOperationItemCommitInput;
      if ('responsePayload' in execRes) {
        const p = execRes.responsePayload;
        if (p.newTicket?.woNumber) reservedUpper.add(normalizeWoKey(p.newTicket.woNumber));
        chunkNewTickets.push(p.newTicket);
        chunkOldTickets.push(p.oldTicket);
        commitItem = {
          itemIndex: item.itemIndex,
          status: 'succeeded',
          woNumber: p.oldTicket?.woNumber || input.woNumber || item.woNumber || undefined,
          resultPayload: {
            ticketId: p.oldTicket?.id || ticketId,
            woNumber: p.oldTicket?.woNumber || input.woNumber,
            customerName: p.oldTicket?.customerName || input.customerName,
            oldAppointmentDate: p.oldAppointmentDate ?? input.oldAppointmentDate ?? null,
            newAppointmentDate: p.newAppointmentDate,
            slotTime: p.newTicket?.slotTime || input.slotTime || undefined,
            newWoId: p.newTicket?.id,
            newWoNumber: p.newTicket?.woNumber,
            idempotent: Boolean(execRes.idempotent || p.idempotent)
          }
        };
      } else if (
        execRes.code === 'WO_ALREADY_RESCHEDULED' &&
        execRes.existingReplacement &&
        (execRes.existingReplacement.additionalFields?.rescheduleJobId === jobId ||
          execRes.existingReplacement.rescheduleJobId === jobId)
      ) {
        const repl = execRes.existingReplacement;
        if (repl.woNumber) reservedUpper.add(normalizeWoKey(repl.woNumber));
        chunkNewTickets.push(repl);
        commitItem = {
          itemIndex: item.itemIndex,
          status: 'succeeded',
          woNumber: execRes.ticketMeta?.woNumber || input.woNumber || item.woNumber || undefined,
          resultPayload: {
            ticketId: execRes.ticketMeta?.ticketId || ticketId,
            woNumber: execRes.ticketMeta?.woNumber || input.woNumber,
            customerName: execRes.ticketMeta?.customerName || input.customerName,
            oldAppointmentDate: execRes.ticketMeta?.oldAppointmentDate ?? input.oldAppointmentDate ?? null,
            newAppointmentDate: String(input.newAppointmentDate || params.defaultAppointmentDate || ''),
            slotTime: repl.slotTime || input.slotTime || undefined,
            newWoId: repl.id,
            newWoNumber: repl.woNumber,
            idempotent: true
          }
        };
      } else {
        const isIneligible = INELIGIBLE_RESCHEDULE_CODES.has(execRes.code);
        commitItem = {
          itemIndex: item.itemIndex,
          status: isIneligible ? 'ineligible' : 'failed',
          code: execRes.code,
          message: sanitizePublicErrorMessage(execRes.error, 'Gagal memproses reschedule WO.'),
          woNumber: execRes.ticketMeta?.woNumber || input.woNumber || item.woNumber || undefined,
          resultPayload: {
            ticketId: execRes.ticketMeta?.ticketId || ticketId,
            woNumber: execRes.ticketMeta?.woNumber || input.woNumber,
            customerName: execRes.ticketMeta?.customerName || input.customerName,
            oldAppointmentDate: execRes.ticketMeta?.oldAppointmentDate ?? input.oldAppointmentDate ?? null,
            newAppointmentDate: String(input.newAppointmentDate || params.defaultAppointmentDate || ''),
            slotTime: input.slotTime || params.slotTime || undefined
          }
        };
      }

      commitResults.push(commitItem);
      pendingCheckpointBuffer.push(commitItem);

      if (pendingCheckpointBuffer.length >= 4 && claimedItems.length > 6) {
        const flushSlice = pendingCheckpointBuffer.splice(0, pendingCheckpointBuffer.length);
        await checkpointBulkOperationItems(bridge, jobId, batch.batchNumber, workerId, flushSlice).catch(() => {});
      }
    } catch (itemErr: any) {
      commitResults.push({
        itemIndex: item.itemIndex,
        status: 'failed',
        code: 'ITEM_EXECUTION_ERROR',
        message: sanitizePublicErrorMessage(itemErr, 'Terjadi error saat memproses WO ini.'),
        woNumber: input.woNumber || item.woNumber || undefined,
        resultPayload: {
          ticketId,
          woNumber: input.woNumber,
          customerName: input.customerName,
          newAppointmentDate: String(input.newAppointmentDate || params.defaultAppointmentDate || '')
        }
      });
    }
  });

  if (delegates.persistLocalBatchFlush) {
    delegates.persistLocalBatchFlush();
  }

  const durationMs = Math.max(1, Date.now() - startedMs);
  const committed = await commitBulkOperationBatch(
    bridge,
    jobId,
    batch.batchNumber,
    workerId,
    commitResults,
    durationMs
  );

  if (chunkNewTickets.length > 0) {
    await delegates.notifyChunkLeaders(chunkNewTickets, authUsers).catch(() => {});
  }

  const stepResultsMapped: RescheduleJobItemResult[] = commitResults.map(cr => ({
    ticketId: String(cr.resultPayload?.ticketId || ''),
    woNumber: cr.woNumber,
    customerName: cr.resultPayload?.customerName,
    oldAppointmentDate: cr.resultPayload?.oldAppointmentDate ?? null,
    newAppointmentDate: String(cr.resultPayload?.newAppointmentDate || params.defaultAppointmentDate || ''),
    slotTime: cr.resultPayload?.slotTime,
    status:
      cr.status === 'succeeded'
        ? 'succeeded'
        : cr.status === 'ineligible' || cr.status === 'skipped'
          ? 'ineligible'
          : 'failed',
    ...(cr.code ? { code: cr.code } : {}),
    ...(cr.message ? { error: cr.message } : {}),
    ...(cr.resultPayload?.newWoId ? { newWoId: cr.resultPayload.newWoId } : {}),
    ...(cr.resultPayload?.newWoNumber ? { newWoNumber: cr.resultPayload.newWoNumber } : {}),
    ...(typeof cr.resultPayload?.idempotent === 'boolean' ? { idempotent: cr.resultPayload.idempotent } : {}),
    processedAt: new Date().toISOString()
  }));

  let finalJobState: RescheduleJobState;
  if (committed.job.totalItems <= RESCHEDULE_INLINE_ITEMS_CAP) {
    const fullState = await loadRescheduleJob(bridge, jobId, { includeItems: true });
    finalJobState =
      fullState ||
      mapJobBundleToRescheduleState(committed.job, [], [committed.batch], {
        recentResults: stepResultsMapped,
        itemsTruncated: true
      });
  } else {
    finalJobState = mapJobBundleToRescheduleState(committed.job, [], [committed.batch], {
      recentResults: stepResultsMapped,
      itemsTruncated: true
    });
  }

  const finished = !committed.hasMorePending;
  if (finished && !finalJobState.auditLogged) {
    await updateBulkOperationJobMetadata(bridge, jobId, {
      summary: {
        ...(committed.job.summary || {}),
        auditLogged: true,
        stageLabel: finalJobState.stageLabel
      },
      errorMessage:
        finalJobState.results.find(r => r.status === 'failed')?.error ||
        (finalJobState.failedCount > 0 ? `${finalJobState.failedCount} Work Order gagal diproses.` : null)
    });
    finalJobState.auditLogged = true;
    await bridge.logServerAuditAsync(
      source === 'superadmin_import' ? 'Overdue WO Import Rescheduled' : 'Overdue WO Bulk Rescheduled',
      'work_order',
      finalJobState.jobId,
      `${source === 'superadmin_import' ? 'Import Reschedule' : 'Bulk Reschedule'} (${finalJobState.status}) oleh ${actor.name} (${actor.role}): ${finalJobState.succeededCount}/${finalJobState.totalItems} berhasil, ${finalJobState.ineligibleCount} tidak memenuhi syarat, ${finalJobState.failedCount} gagal.${finalJobState.reason ? ` Alasan: ${finalJobState.reason}` : ''}`,
      actor,
      {
        metadata: {
          jobId: finalJobState.jobId,
          source: finalJobState.source,
          parentJobId: finalJobState.parentJobId || null,
          totalItems: finalJobState.totalItems,
          succeededCount: finalJobState.succeededCount,
          failedCount: finalJobState.failedCount,
          ineligibleCount: finalJobState.ineligibleCount,
          fileName: finalJobState.importMeta?.fileName || null,
          reason: finalJobState.reason || null
        }
      }
    );
  }

  logBulkOpEvent({
    jobId,
    jobType: claimRes.job.jobType,
    stage: finished ? 'job_completed' : 'batch_committed',
    batchNumber: batch.batchNumber,
    durationMs,
    retryCount: batch.retryCount,
    processed: finalJobState.processedCount,
    succeeded: finalJobState.succeededCount,
    failed: finalJobState.failedCount,
    skipped: finalJobState.ineligibleCount,
    total: finalJobState.totalItems,
    actorRole: actor.role,
    ...(finalJobState.failedCount > 0 ? { errorCategory: classifyErrorCategory({ message: finalJobState.lastError }) } : {})
  });

  return {
    success: true,
    inProgress: !finished,
    job: finalJobState,
    chunkNewTickets,
    chunkOldTickets
  };
}
