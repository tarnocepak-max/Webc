import crypto from 'crypto';
import { getSupabaseBackendClient } from './supabaseClient.ts';
import type { LocalStoreBridge } from './centralizedDeletionService.ts';

export type BulkOperationJobType =
  | 'bulk_reschedule'
  | 'overdue_import_reschedule'
  | 'bulk_soft_delete'
  | 'import_purge'
  | 'bulk_verify'
  | 'bulk_approve'
  | 'bulk_reassign';

export type BulkOperationJobStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'completed_with_errors'
  | 'failed'
  | 'cancelled';

export type BulkOperationItemStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'skipped'
  | 'ineligible'
  | 'cancelled';

export interface BulkOperationJobRecord {
  id: string;
  jobType: BulkOperationJobType;
  status: BulkOperationJobStatus;
  fingerprint?: string | null;
  idempotencyKey?: string | null;
  createdById: string;
  createdByName: string;
  createdByRole: string;
  contractorScope?: string | null;
  contractorIdScope?: string | null;
  areaScope?: string | null;
  chunkSize: number;
  totalItems: number;
  processedItems: number;
  succeededItems: number;
  failedItems: number;
  skippedItems: number;
  totalBatches: number;
  completedBatches: number;
  retryCount: number;
  params: Record<string, any>;
  summary: Record<string, any>;
  errorCode?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  startedAt?: string | null;
  updatedAt: string;
  completedAt?: string | null;
  cancelledAt?: string | null;
}

export interface BulkOperationBatchRecord {
  id: string;
  jobId: string;
  batchNumber: number;
  itemCount: number;
  processedCount: number;
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';
  retryCount: number;
  durationMs?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  lockedBy?: string | null;
  lockedAt?: string | null;
  lockExpiresAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  updatedAt: string;
}

export interface BulkOperationItemRecord {
  id: string;
  jobId: string;
  batchNumber: number;
  itemIndex: number;
  targetId: string;
  woNumber?: string | null;
  status: BulkOperationItemStatus;
  attemptCount: number;
  resultCode?: string | null;
  resultMessage?: string | null;
  inputPayload: Record<string, any>;
  resultPayload: Record<string, any>;
  processedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BulkOperationClaimResult {
  claimed: boolean;
  conflict: boolean;
  reason?: string;
  job: BulkOperationJobRecord;
  batch: BulkOperationBatchRecord | null;
  items: BulkOperationItemRecord[];
}

export interface BulkOperationItemCommitInput {
  itemIndex: number;
  status: BulkOperationItemStatus;
  code?: string;
  message?: string;
  woNumber?: string;
  resultPayload?: Record<string, any>;
}

export interface BulkOperationStructuredLog {
  jobId: string;
  jobType: BulkOperationJobType | string;
  stage: string;
  batchNumber?: number;
  durationMs?: number;
  retryCount?: number;
  errorCategory?: string;
  processed?: number;
  succeeded?: number;
  failed?: number;
  skipped?: number;
  total?: number;
  actorRole?: string;
}

export class BulkJobPersistenceError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;
  public readonly isUnavailable: boolean;
  constructor(code: string, message: string, httpStatus = 500, isUnavailable = false) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
    this.isUnavailable = isUnavailable;
  }
}

const SENSITIVE_FIELD_RE = /(password|token|secret|api[-_]?key|authorization|cookie|service_role)/i;

export function sanitizePublicErrorMessage(
  err: unknown,
  fallback = 'Terjadi kesalahan saat memproses operasi batch. Silakan coba lagi.'
): string {
  const raw =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err
        ? String((err as any).message || '')
        : '';
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  const lower = trimmed.toLowerCase();
  // Never expose SQL internals, schema names, stack frames, or credentials
  if (
    lower.includes('relation "') ||
    lower.includes('column "') ||
    lower.includes('sqlstate') ||
    lower.includes('pg_') ||
    lower.includes('violates ') ||
    lower.includes('constraint "') ||
    lower.includes('syntax error at') ||
    lower.includes('permission denied for') ||
    lower.includes('pgrst') ||
    lower.includes('select ') ||
    lower.includes('insert into ') ||
    lower.includes('update public.') ||
    lower.includes(' at /') ||
    SENSITIVE_FIELD_RE.test(trimmed)
  ) {
    return fallback;
  }

  return trimmed.slice(0, 320);
}

export function classifyErrorCategory(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as any).code || '').toUpperCase() : '';
  const msg =
    err && typeof err === 'object' && 'message' in err ? String((err as any).message || '').toLowerCase() : '';
  if (code.includes('TIMEOUT') || msg.includes('timeout') || msg.includes('504') || msg.includes('aborted')) {
    return 'TIMEOUT';
  }
  if (code.includes('LOCK') || code.includes('CONFLICT') || code === '409') {
    return 'CONCURRENCY_CONFLICT';
  }
  if (code.includes('FORBIDDEN') || code.includes('SCOPE') || code === '403') {
    return 'AUTHORIZATION';
  }
  if (code.includes('INVALID') || code === '400' || code === '22P02') {
    return 'VALIDATION';
  }
  if (code === '42P01' || code === 'PGRST205') {
    return 'SCHEMA_MIGRATION_MISSING';
  }
  if (code.includes('DATABASE') || code.includes('UNAVAILABLE') || code === '503' || msg.includes('fetch')) {
    return 'DB_TRANSIENT';
  }
  return 'RUNTIME_ERROR';
}

export function logBulkOpEvent(event: BulkOperationStructuredLog): void {
  const safeEvent: Record<string, any> = {
    ts: new Date().toISOString(),
    component: 'morajaws_bulk_job',
    jobId: String(event.jobId || ''),
    jobType: String(event.jobType || ''),
    stage: String(event.stage || '')
  };
  if (typeof event.batchNumber === 'number') safeEvent.batchNumber = event.batchNumber;
  if (typeof event.durationMs === 'number') safeEvent.durationMs = Math.max(0, Math.round(event.durationMs));
  if (typeof event.retryCount === 'number') safeEvent.retryCount = Math.max(0, event.retryCount);
  if (event.errorCategory) safeEvent.errorCategory = String(event.errorCategory);
  if (typeof event.processed === 'number') safeEvent.processed = event.processed;
  if (typeof event.succeeded === 'number') safeEvent.succeeded = event.succeeded;
  if (typeof event.failed === 'number') safeEvent.failed = event.failed;
  if (typeof event.skipped === 'number') safeEvent.skipped = event.skipped;
  if (typeof event.total === 'number') safeEvent.total = event.total;
  if (event.actorRole) safeEvent.actorRole = String(event.actorRole);

  if (safeEvent.errorCategory && safeEvent.errorCategory !== 'CONCURRENCY_CONFLICT') {
    console.warn('[BULK_OP_EVENT]', JSON.stringify(safeEvent));
  } else {
    console.info('[BULK_OP_EVENT]', JSON.stringify(safeEvent));
  }
}

export async function runWithBoundedConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const maxConc = Math.max(1, Math.min(12, Math.floor(concurrency || 4)));
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runner = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const workers = Array.from({ length: Math.min(maxConc, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

const BULK_JOB_COLUMNS =
  'id,job_type,status,fingerprint,idempotency_key,created_by_id,created_by_name,created_by_role,contractor_scope,contractor_id_scope,area_scope,chunk_size,total_items,processed_items,succeeded_items,failed_items,skipped_items,total_batches,completed_batches,retry_count,params,summary,error_code,error_message,created_at,started_at,updated_at,completed_at,cancelled_at';

const BULK_BATCH_COLUMNS =
  'id,job_id,batch_number,item_count,processed_count,succeeded_count,failed_count,skipped_count,status,retry_count,duration_ms,error_code,error_message,locked_by,locked_at,lock_expires_at,started_at,completed_at,updated_at';

const BULK_ITEM_COLUMNS =
  'id,job_id,batch_number,item_index,target_id,wo_number,status,attempt_count,result_code,result_message,input_payload,result_payload,processed_at,created_at,updated_at';

const BULK_ITEM_COMPACT_COLUMNS =
  'id,job_id,batch_number,item_index,target_id,wo_number,status,attempt_count,result_code,result_message,processed_at,created_at,updated_at';

function isMissingBulkTablesError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('bulk_operation_jobs') ||
    msg.includes('morajaws_claim_bulk_operation_batch')
  );
}

function mapSupabaseJobRow(row: any): BulkOperationJobRecord {
  return {
    id: String(row.id),
    jobType: row.job_type,
    status: row.status,
    fingerprint: row.fingerprint || null,
    idempotencyKey: row.idempotency_key || null,
    createdById: String(row.created_by_id || ''),
    createdByName: String(row.created_by_name || ''),
    createdByRole: String(row.created_by_role || ''),
    contractorScope: row.contractor_scope || null,
    contractorIdScope: row.contractor_id_scope || null,
    areaScope: row.area_scope || null,
    chunkSize: Number(row.chunk_size || 12),
    totalItems: Number(row.total_items || 0),
    processedItems: Number(row.processed_items || 0),
    succeededItems: Number(row.succeeded_items || 0),
    failedItems: Number(row.failed_items || 0),
    skippedItems: Number(row.skipped_items || 0),
    totalBatches: Number(row.total_batches || 0),
    completedBatches: Number(row.completed_batches || 0),
    retryCount: Number(row.retry_count || 0),
    params: row.params && typeof row.params === 'object' ? row.params : {},
    summary: row.summary && typeof row.summary === 'object' ? row.summary : {},
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    createdAt: row.created_at,
    startedAt: row.started_at || null,
    updatedAt: row.updated_at,
    completedAt: row.completed_at || null,
    cancelledAt: row.cancelled_at || null
  };
}

function mapSupabaseBatchRow(row: any): BulkOperationBatchRecord {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    batchNumber: Number(row.batch_number),
    itemCount: Number(row.item_count || 0),
    processedCount: Number(row.processed_count || 0),
    succeededCount: Number(row.succeeded_count || 0),
    failedCount: Number(row.failed_count || 0),
    skippedCount: Number(row.skipped_count || 0),
    status: row.status,
    retryCount: Number(row.retry_count || 0),
    durationMs: typeof row.duration_ms === 'number' ? row.duration_ms : null,
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    lockedBy: row.locked_by || null,
    lockedAt: row.locked_at || null,
    lockExpiresAt: row.lock_expires_at || null,
    startedAt: row.started_at || null,
    completedAt: row.completed_at || null,
    updatedAt: row.updated_at
  };
}

function mapSupabaseItemRow(row: any): BulkOperationItemRecord {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    batchNumber: Number(row.batch_number),
    itemIndex: Number(row.item_index),
    targetId: String(row.target_id),
    woNumber: row.wo_number || null,
    status: row.status,
    attemptCount: Number(row.attempt_count || 0),
    resultCode: row.result_code || null,
    resultMessage: row.result_message || null,
    inputPayload: row.input_payload && typeof row.input_payload === 'object' ? row.input_payload : {},
    resultPayload: row.result_payload && typeof row.result_payload === 'object' ? row.result_payload : {},
    processedAt: row.processed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function ensureLocalBulkOpBuckets(db: any): {
  jobs: Record<string, BulkOperationJobRecord>;
  batches: Record<string, BulkOperationBatchRecord[]>;
  items: Record<string, BulkOperationItemRecord[]>;
} {
  if (!db.bulkOpStore || typeof db.bulkOpStore !== 'object') {
    db.bulkOpStore = { jobs: {}, batches: {}, items: {} };
  }
  if (!db.bulkOpStore.jobs) db.bulkOpStore.jobs = {};
  if (!db.bulkOpStore.batches) db.bulkOpStore.batches = {};
  if (!db.bulkOpStore.items) db.bulkOpStore.items = {};
  return db.bulkOpStore;
}

function cloneDeep<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

export function isActorAllowedToAccessBulkJob(
  job: Pick<BulkOperationJobRecord, 'createdById' | 'contractorScope' | 'contractorIdScope' | 'jobType'>,
  actor: { id: string; role: string; contractor?: string; contractorId?: string }
): { allowed: boolean; code?: string; error?: string } {
  const role = String(actor.role || '').trim().toLowerCase();
  if (role === 'installer') {
    return {
      allowed: false,
      code: 'FORBIDDEN_ROLE',
      error: 'Akses Ditolak: Teknisi tidak memiliki izin mengakses operasi batch.'
    };
  }
  if (job.jobType === 'overdue_import_reschedule' || job.jobType === 'bulk_soft_delete' || job.jobType === 'import_purge') {
    if (role !== 'super_admin') {
      return {
        allowed: false,
        code: 'FORBIDDEN_ROLE',
        error: 'Akses Ditolak: Operasi ini hanya dapat diakses oleh Superadmin.'
      };
    }
  }
  if (role === 'super_admin') {
    return { allowed: true };
  }
  if (job.createdById !== actor.id) {
    return {
      allowed: false,
      code: 'FORBIDDEN_JOB_ACCESS',
      error: 'Anda tidak memiliki akses ke operasi batch milik pengguna lain.'
    };
  }
  if (role === 'leader') {
    const uContr = String(actor.contractor || '').trim().toLowerCase();
    const jContr = String(job.contractorScope || '').trim().toLowerCase();
    const uContrId = String(actor.contractorId || '').trim();
    const jContrId = String(job.contractorIdScope || '').trim();
    if (jContrId && uContrId && jContrId !== uContrId) {
      return {
        allowed: false,
        code: 'FORBIDDEN_SCOPE',
        error: 'Akses Ditolak: Operasi batch berada di luar cakupan kontraktor Anda.'
      };
    }
    if (jContr && uContr && jContr !== uContr) {
      return {
        allowed: false,
        code: 'FORBIDDEN_SCOPE',
        error: 'Akses Ditolak: Operasi batch berada di luar cakupan kontraktor Anda.'
      };
    }
  }
  return { allowed: true };
}

export async function createBulkOperationJobRecord(
  bridge: LocalStoreBridge,
  input: {
    jobId: string;
    jobType: BulkOperationJobType;
    fingerprint?: string;
    idempotencyKey?: string;
    actor: { id: string; name: string; role: string; contractor?: string; contractorId?: string; area?: string };
    chunkSize: number;
    params: Record<string, any>;
    summary?: Record<string, any>;
    items: Array<{
      targetId: string;
      woNumber?: string;
      inputPayload: Record<string, any>;
    }>;
  }
): Promise<{
  job: BulkOperationJobRecord;
  batches: BulkOperationBatchRecord[];
  items: BulkOperationItemRecord[];
}> {
  const nowIso = new Date().toISOString();
  const chunkSize = Math.max(1, Math.min(500, Math.floor(input.chunkSize || 12)));
  const totalItems = input.items.length;
  const totalBatches = Math.max(1, Math.ceil(totalItems / chunkSize));

  const job: BulkOperationJobRecord = {
    id: input.jobId,
    jobType: input.jobType,
    status: 'queued',
    fingerprint: input.fingerprint || null,
    idempotencyKey: input.idempotencyKey || null,
    createdById: input.actor.id,
    createdByName: input.actor.name,
    createdByRole: input.actor.role,
    contractorScope: input.actor.contractor || null,
    contractorIdScope: input.actor.contractorId || null,
    areaScope: input.actor.area || null,
    chunkSize,
    totalItems,
    processedItems: 0,
    succeededItems: 0,
    failedItems: 0,
    skippedItems: 0,
    totalBatches,
    completedBatches: 0,
    retryCount: 0,
    params: input.params || {},
    summary: input.summary || {},
    errorCode: null,
    errorMessage: null,
    createdAt: nowIso,
    startedAt: null,
    updatedAt: nowIso,
    completedAt: null,
    cancelledAt: null
  };

  const batches: BulkOperationBatchRecord[] = [];
  const items: BulkOperationItemRecord[] = [];

  for (let b = 0; b < totalBatches; b++) {
    const startIdx = b * chunkSize;
    const endIdx = Math.min(totalItems, startIdx + chunkSize);
    const batchNumber = b + 1;
    batches.push({
      id: `${job.id}_b${batchNumber}`,
      jobId: job.id,
      batchNumber,
      itemCount: endIdx - startIdx,
      processedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      skippedCount: 0,
      status: 'pending',
      retryCount: 0,
      durationMs: null,
      errorCode: null,
      errorMessage: null,
      lockedBy: null,
      lockedAt: null,
      lockExpiresAt: null,
      startedAt: null,
      completedAt: null,
      updatedAt: nowIso
    });

    for (let idx = startIdx; idx < endIdx; idx++) {
      const it = input.items[idx];
      items.push({
        id: `${job.id}_i${idx}`,
        jobId: job.id,
        batchNumber,
        itemIndex: idx,
        targetId: String(it.targetId),
        woNumber: it.woNumber || null,
        status: 'pending',
        attemptCount: 0,
        resultCode: null,
        resultMessage: null,
        inputPayload: it.inputPayload || {},
        resultPayload: {},
        processedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      });
    }
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }

    const { error: jobErr } = await client.from('bulk_operation_jobs').insert({
      id: job.id,
      job_type: job.jobType,
      status: job.status,
      fingerprint: job.fingerprint,
      idempotency_key: job.idempotencyKey,
      created_by_id: job.createdById,
      created_by_name: job.createdByName,
      created_by_role: job.createdByRole,
      contractor_scope: job.contractorScope,
      contractor_id_scope: job.contractorIdScope,
      area_scope: job.areaScope,
      chunk_size: job.chunkSize,
      total_items: job.totalItems,
      processed_items: 0,
      succeeded_items: 0,
      failed_items: 0,
      skipped_items: 0,
      total_batches: job.totalBatches,
      completed_batches: 0,
      retry_count: 0,
      params: job.params,
      summary: job.summary,
      created_at: nowIso,
      updated_at: nowIso
    });
    if (jobErr) {
      if (isMissingBulkTablesError(jobErr)) {
        throw new BulkJobPersistenceError(
          'MIGRATION_027_REQUIRED',
          'Skema antrean batch operasi (Migration 027) belum tersedia di database.',
          503,
          true
        );
      }
      throw new BulkJobPersistenceError(
        'JOB_CREATE_FAILED',
        sanitizePublicErrorMessage(jobErr, 'Gagal membuat pekerjaan bulk di database.'),
        500,
        false
      );
    }

    for (let i = 0; i < batches.length; i += 200) {
      const slice = batches.slice(i, i + 200).map(b => ({
        id: b.id,
        job_id: b.jobId,
        batch_number: b.batchNumber,
        item_count: b.itemCount,
        status: b.status,
        created_at: undefined,
        updated_at: nowIso
      }));
      const cleanSlice = slice.map(({ created_at: _unused, ...rest }) => rest);
      const { error: batchErr } = await client.from('bulk_operation_batches').insert(cleanSlice);
      if (batchErr) {
        throw new BulkJobPersistenceError(
          'BATCH_CREATE_FAILED',
          sanitizePublicErrorMessage(batchErr, 'Gagal membuat batch operasi bulk.'),
          500
        );
      }
    }

    for (let i = 0; i < items.length; i += 400) {
      const slice = items.slice(i, i + 400).map(it => ({
        id: it.id,
        job_id: it.jobId,
        batch_number: it.batchNumber,
        item_index: it.itemIndex,
        target_id: it.targetId,
        wo_number: it.woNumber,
        status: it.status,
        attempt_count: 0,
        input_payload: it.inputPayload,
        result_payload: {},
        created_at: nowIso,
        updated_at: nowIso
      }));
      const { error: itemErr } = await client.from('bulk_operation_items').insert(slice);
      if (itemErr) {
        throw new BulkJobPersistenceError(
          'ITEM_CREATE_FAILED',
          sanitizePublicErrorMessage(itemErr, 'Gagal menyimpan daftar item pekerjaan bulk.'),
          500
        );
      }
    }

    return { job, batches, items };
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    store.jobs[job.id] = cloneDeep(job);
    store.batches[job.id] = cloneDeep(batches);
    store.items[job.id] = cloneDeep(items);
    bridge.saveDatabaseToDisk();
    return { job, batches, items };
  }

  throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Penyimpanan operasi bulk tidak tersedia.', 503, true);
}

export async function loadBulkOperationJobHeader(
  bridge: LocalStoreBridge,
  jobId: string
): Promise<BulkOperationJobRecord | null> {
  const cleanId = String(jobId || '').trim();
  if (!cleanId) return null;

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }
    const { data: jobRow, error: jobErr } = await client
      .from('bulk_operation_jobs')
      .select(BULK_JOB_COLUMNS)
      .eq('id', cleanId)
      .maybeSingle();

    if (jobErr) {
      if (isMissingBulkTablesError(jobErr)) {
        throw new BulkJobPersistenceError(
          'MIGRATION_027_REQUIRED',
          'Skema antrean batch operasi (Migration 027) belum tersedia di database.',
          503,
          true
        );
      }
      throw new BulkJobPersistenceError('JOB_LOAD_FAILED', sanitizePublicErrorMessage(jobErr), 500);
    }
    return jobRow ? mapSupabaseJobRow(jobRow) : null;
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    const job = store.jobs[cleanId];
    return job ? cloneDeep(job) : null;
  }

  return null;
}

export async function loadBulkOperationJobItemsPage(
  bridge: LocalStoreBridge,
  jobId: string,
  options?: {
    status?: BulkOperationItemStatus | BulkOperationItemStatus[];
    cursorIndex?: number;
    offset?: number;
    limit?: number;
    includePayloads?: boolean;
  }
): Promise<{
  items: BulkOperationItemRecord[];
  hasMore: boolean;
  nextCursorIndex: number | null;
}> {
  const cleanId = String(jobId || '').trim();
  const limit = Math.max(1, Math.min(500, Math.floor(options?.limit || 100)));
  const statuses = options?.status
    ? Array.isArray(options.status)
      ? options.status
      : [options.status]
    : null;
  const cursorIndex =
    typeof options?.cursorIndex === 'number' && options.cursorIndex >= 0
      ? Math.floor(options.cursorIndex)
      : null;
  const offset =
    cursorIndex === null && typeof options?.offset === 'number' && options.offset >= 0
      ? Math.floor(options.offset)
      : 0;

  if (!cleanId) {
    return { items: [], hasMore: false, nextCursorIndex: null };
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }
    const cols = options?.includePayloads === false ? BULK_ITEM_COMPACT_COLUMNS : BULK_ITEM_COLUMNS;
    let q = client
      .from('bulk_operation_items')
      .select(cols)
      .eq('job_id', cleanId)
      .order('item_index', { ascending: true });
    if (statuses && statuses.length > 0) {
      q = q.in('status', statuses);
    }
    if (cursorIndex !== null) {
      q = q.gt('item_index', cursorIndex).limit(limit + 1);
    } else if (offset > 0) {
      q = q.range(offset, offset + limit);
    } else {
      q = q.limit(limit + 1);
    }
    const { data, error } = await q;
    if (error) {
      throw new BulkJobPersistenceError('JOB_LOAD_FAILED', sanitizePublicErrorMessage(error), 500);
    }
    const rows = Array.isArray(data) ? data : [];
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced.map(mapSupabaseItemRow);
    const nextCursorIndex = hasMore && items.length > 0 ? items[items.length - 1].itemIndex : null;
    return { items, hasMore, nextCursorIndex };
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    let filtered = (store.items[cleanId] || []).slice().sort((a, b) => a.itemIndex - b.itemIndex);
    if (statuses && statuses.length > 0) {
      const statusSet = new Set(statuses);
      filtered = filtered.filter(it => statusSet.has(it.status));
    }
    if (cursorIndex !== null) {
      filtered = filtered.filter(it => it.itemIndex > cursorIndex);
    } else if (offset > 0) {
      filtered = filtered.slice(offset);
    }
    const hasMore = filtered.length > limit;
    const items = filtered.slice(0, limit).map(cloneDeep);
    const nextCursorIndex = hasMore && items.length > 0 ? items[items.length - 1].itemIndex : null;
    return { items, hasMore, nextCursorIndex };
  }

  return { items: [], hasMore: false, nextCursorIndex: null };
}

export async function loadBulkOperationFailedItems(
  bridge: LocalStoreBridge,
  jobId: string,
  limit = 5000
): Promise<BulkOperationItemRecord[]> {
  const cleanId = String(jobId || '').trim();
  if (!cleanId) return [];

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }
    const out: BulkOperationItemRecord[] = [];
    let cursor: number | undefined;
    const maxCap = Math.max(1, Math.min(10_000, limit));
    while (out.length < maxCap) {
      const pageLimit = Math.min(500, maxCap - out.length);
      const page = await loadBulkOperationJobItemsPage(bridge, cleanId, {
        status: 'failed',
        cursorIndex: cursor,
        limit: pageLimit,
        includePayloads: true
      });
      out.push(...page.items);
      if (!page.hasMore || page.nextCursorIndex === null) break;
      cursor = page.nextCursorIndex;
    }
    return out;
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    return (store.items[cleanId] || [])
      .filter(it => it.status === 'failed')
      .sort((a, b) => a.itemIndex - b.itemIndex)
      .slice(0, limit)
      .map(cloneDeep);
  }

  return [];
}

export async function loadBulkOperationJobBundle(
  bridge: LocalStoreBridge,
  jobId: string,
  options?: { includeItems?: boolean; includePayloads?: boolean; itemLimit?: number }
): Promise<{
  job: BulkOperationJobRecord;
  batches: BulkOperationBatchRecord[];
  items: BulkOperationItemRecord[];
} | null> {
  const cleanId = String(jobId || '').trim();
  if (!cleanId) return null;

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }

    const { data: jobRow, error: jobErr } = await client
      .from('bulk_operation_jobs')
      .select(BULK_JOB_COLUMNS)
      .eq('id', cleanId)
      .maybeSingle();

    if (jobErr) {
      if (isMissingBulkTablesError(jobErr)) {
        throw new BulkJobPersistenceError(
          'MIGRATION_027_REQUIRED',
          'Skema antrean batch operasi (Migration 027) belum tersedia di database.',
          503,
          true
        );
      }
      throw new BulkJobPersistenceError('JOB_LOAD_FAILED', sanitizePublicErrorMessage(jobErr), 500);
    }
    if (!jobRow) return null;

    const { data: batchRows, error: batchErr } = await client
      .from('bulk_operation_batches')
      .select(BULK_BATCH_COLUMNS)
      .eq('job_id', cleanId)
      .order('batch_number', { ascending: true });
    if (batchErr) {
      throw new BulkJobPersistenceError('JOB_LOAD_FAILED', sanitizePublicErrorMessage(batchErr), 500);
    }

    const items: BulkOperationItemRecord[] = [];
    if (options?.includeItems !== false) {
      const itemCols = options?.includePayloads === false ? BULK_ITEM_COMPACT_COLUMNS : BULK_ITEM_COLUMNS;
      const maxCap = typeof options?.itemLimit === 'number' && options.itemLimit > 0 ? options.itemLimit : Infinity;
      let offset = 0;
      const PAGE = Math.min(1000, Number.isFinite(maxCap) ? maxCap : 1000);
      while (items.length < maxCap) {
        const remaining = Number.isFinite(maxCap) ? maxCap - items.length : PAGE;
        const pageCount = Math.min(PAGE, remaining);
        const { data: itemRows, error: itemErr } = await client
          .from('bulk_operation_items')
          .select(itemCols)
          .eq('job_id', cleanId)
          .order('item_index', { ascending: true })
          .range(offset, offset + pageCount - 1);
        if (itemErr) {
          throw new BulkJobPersistenceError('JOB_LOAD_FAILED', sanitizePublicErrorMessage(itemErr), 500);
        }
        const chunk = Array.isArray(itemRows) ? itemRows : [];
        items.push(...chunk.map(mapSupabaseItemRow));
        if (chunk.length < pageCount) break;
        offset += pageCount;
      }
    }

    return {
      job: mapSupabaseJobRow(jobRow),
      batches: (batchRows || []).map(mapSupabaseBatchRow),
      items
    };
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    const job = store.jobs[cleanId];
    if (!job) return null;
    const rawItems =
      options?.includeItems !== false
        ? typeof options?.itemLimit === 'number' && options.itemLimit > 0
          ? (store.items[cleanId] || []).slice(0, options.itemLimit)
          : store.items[cleanId] || []
        : [];
    return {
      job: cloneDeep(job),
      batches: cloneDeep(store.batches[cleanId] || []),
      items: cloneDeep(rawItems)
    };
  }

  return null;
}

export async function findActiveOrRecentBulkJob(
  bridge: LocalStoreBridge,
  criteria: {
    jobType: BulkOperationJobType | BulkOperationJobType[];
    fingerprint?: string;
    idempotencyKey?: string;
    actorId?: string;
    actorRole?: string;
    onlyActive?: boolean;
    limit?: number;
  }
): Promise<BulkOperationJobRecord[]> {
  const types = Array.isArray(criteria.jobType) ? criteria.jobType : [criteria.jobType];
  const limit = Math.max(1, Math.min(50, criteria.limit || 20));

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) return [];
    let q = client
      .from('bulk_operation_jobs')
      .select(BULK_JOB_COLUMNS)
      .in('job_type', types)
      .order('updated_at', { ascending: false })
      .limit(limit);

    if (criteria.onlyActive) {
      q = q.in('status', ['queued', 'processing']);
    }
    if (criteria.fingerprint) {
      q = q.eq('fingerprint', criteria.fingerprint);
    }
    if (criteria.idempotencyKey) {
      q = q.eq('idempotency_key', criteria.idempotencyKey);
    }
    if (criteria.actorId && String(criteria.actorRole || '').toLowerCase() !== 'super_admin') {
      q = q.eq('created_by_id', criteria.actorId);
    }

    const { data, error } = await q;
    if (error) {
      if (isMissingBulkTablesError(error)) {
        throw new BulkJobPersistenceError(
          'MIGRATION_027_REQUIRED',
          'Skema antrean batch operasi (Migration 027) belum tersedia di database.',
          503,
          true
        );
      }
      throw new BulkJobPersistenceError('JOB_LIST_FAILED', sanitizePublicErrorMessage(error), 500);
    }
    return (data || []).map(mapSupabaseJobRow);
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    return Object.values(store.jobs)
      .filter(j => {
        if (!types.includes(j.jobType)) return false;
        if (criteria.onlyActive && j.status !== 'queued' && j.status !== 'processing') return false;
        if (criteria.fingerprint && j.fingerprint !== criteria.fingerprint) return false;
        if (criteria.idempotencyKey && j.idempotencyKey !== criteria.idempotencyKey) return false;
        if (criteria.actorId && String(criteria.actorRole || '').toLowerCase() !== 'super_admin') {
          if (j.createdById !== criteria.actorId) return false;
        }
        return true;
      })
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
      .slice(0, limit)
      .map(cloneDeep);
  }

  return [];
}

export async function claimNextBulkOperationBatch(
  bridge: LocalStoreBridge,
  jobId: string,
  workerId: string,
  leaseSeconds = 45
): Promise<BulkOperationClaimResult> {
  const cleanId = String(jobId || '').trim();
  const safeLease = Math.max(10, Math.min(180, Math.floor(leaseSeconds || 45)));

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }
    const { data, error } = await client.rpc('morajaws_claim_bulk_operation_batch', {
      p_job_id: cleanId,
      p_worker_id: workerId,
      p_lease_seconds: safeLease,
      p_allow_reclaim_expired: true
    });
    if (error) {
      if (isMissingBulkTablesError(error)) {
        throw new BulkJobPersistenceError(
          'MIGRATION_027_REQUIRED',
          'Skema antrean batch operasi (Migration 027) belum tersedia di database.',
          503,
          true
        );
      }
      if (String(error.message || '').includes('BULK_JOB_NOT_FOUND')) {
        throw new BulkJobPersistenceError('JOB_NOT_FOUND', 'Pekerjaan bulk tidak ditemukan.', 404);
      }
      throw new BulkJobPersistenceError('BATCH_CLAIM_FAILED', sanitizePublicErrorMessage(error), 500);
    }

    return {
      claimed: Boolean(data?.claimed),
      conflict: Boolean(data?.conflict),
      reason: data?.reason ? String(data.reason) : undefined,
      job: mapSupabaseJobRow(data.job),
      batch: data?.batch ? mapSupabaseBatchRow(data.batch) : null,
      items: Array.isArray(data?.items) ? data.items.map(mapSupabaseItemRow) : []
    };
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    const job = store.jobs[cleanId];
    if (!job) {
      throw new BulkJobPersistenceError('JOB_NOT_FOUND', 'Pekerjaan bulk tidak ditemukan.', 404);
    }
    if (['completed', 'completed_with_errors', 'failed', 'cancelled'].includes(job.status)) {
      return {
        claimed: false,
        conflict: false,
        reason: 'JOB_TERMINAL',
        job: cloneDeep(job),
        batch: null,
        items: []
      };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const lockExpIso = new Date(nowMs + safeLease * 1000).toISOString();
    const batches = store.batches[cleanId] || [];

    const candidate = batches
      .filter(
        b =>
          b.status === 'pending' ||
          (b.status === 'processing' && (!b.lockExpiresAt || Date.parse(b.lockExpiresAt) < nowMs))
      )
      .sort((a, b) => a.batchNumber - b.batchNumber)[0];

    if (!candidate) {
      const hasActiveLock = batches.some(
        b => b.status === 'processing' && b.lockExpiresAt && Date.parse(b.lockExpiresAt) >= nowMs
      );
      return {
        claimed: false,
        conflict: hasActiveLock,
        reason: hasActiveLock ? 'BATCH_LOCKED_BY_OTHER_WORKER' : 'NO_PENDING_BATCHES',
        job: cloneDeep(job),
        batch: null,
        items: []
      };
    }

    candidate.status = 'processing';
    candidate.lockedBy = workerId;
    candidate.lockedAt = nowIso;
    candidate.lockExpiresAt = lockExpIso;
    if (!candidate.startedAt) candidate.startedAt = nowIso;
    candidate.updatedAt = nowIso;

    if (job.status === 'queued') job.status = 'processing';
    if (!job.startedAt) job.startedAt = nowIso;
    job.updatedAt = nowIso;

    const batchItems = (store.items[cleanId] || []).filter(
      it => it.batchNumber === candidate.batchNumber && (it.status === 'pending' || it.status === 'processing')
    );
    bridge.saveDatabaseToDisk();

    return {
      claimed: true,
      conflict: false,
      job: cloneDeep(job),
      batch: cloneDeep(candidate),
      items: cloneDeep(batchItems)
    };
  }

  throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Penyimpanan operasi bulk tidak tersedia.', 503, true);
}

export async function checkpointBulkOperationItems(
  bridge: LocalStoreBridge,
  jobId: string,
  batchNumber: number,
  workerId: string,
  itemResults: BulkOperationItemCommitInput[]
): Promise<void> {
  if (!itemResults || itemResults.length === 0) return;

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) return;

    const { error: rpcErr } = await client.rpc('morajaws_checkpoint_bulk_operation_items', {
      p_job_id: jobId,
      p_batch_number: batchNumber,
      p_worker_id: workerId,
      p_item_results: itemResults
    });
    if (!rpcErr) {
      return;
    }
    const errCode = String(rpcErr?.code || '');
    const errMsg = String(rpcErr?.message || '').toLowerCase();
    const isMissingRpc =
      errCode === '42883' ||
      errCode === 'PGRST202' ||
      errMsg.includes('morajaws_checkpoint_bulk_operation_items');
    if (!isMissingRpc) {
      return;
    }

    const nowIso = new Date().toISOString();
    const { data: batchRow } = await client
      .from('bulk_operation_batches')
      .select('locked_by, status')
      .eq('job_id', jobId)
      .eq('batch_number', batchNumber)
      .maybeSingle();
    if (!batchRow || batchRow.locked_by !== workerId || batchRow.status !== 'processing') {
      return;
    }

    await runWithBoundedConcurrency(itemResults, 4, async r => {
      await client
        .from('bulk_operation_items')
        .update({
          status: r.status,
          result_code: r.code || null,
          result_message: r.message || null,
          wo_number: r.woNumber || undefined,
          result_payload: r.resultPayload || {},
          processed_at: nowIso,
          updated_at: nowIso
        })
        .eq('job_id', jobId)
        .eq('batch_number', batchNumber)
        .eq('item_index', r.itemIndex)
        .in('status', ['pending', 'processing', 'failed']);
    });
    return;
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    const batch = (store.batches[jobId] || []).find(b => b.batchNumber === batchNumber);
    if (!batch || batch.lockedBy !== workerId || batch.status !== 'processing') return;
    const items = store.items[jobId] || [];
    const nowIso = new Date().toISOString();
    for (const r of itemResults) {
      const it = items.find(x => x.batchNumber === batchNumber && x.itemIndex === r.itemIndex);
      if (!it) continue;
      if (!['succeeded', 'skipped', 'ineligible'].includes(it.status)) {
        it.status = r.status;
        it.resultCode = r.code || null;
        it.resultMessage = r.message || null;
        if (r.woNumber) it.woNumber = r.woNumber;
        if (r.resultPayload) it.resultPayload = r.resultPayload;
        it.processedAt = nowIso;
        it.updatedAt = nowIso;
      }
    }
    bridge.saveDatabaseToDisk();
  }
}

export async function commitBulkOperationBatch(
  bridge: LocalStoreBridge,
  jobId: string,
  batchNumber: number,
  workerId: string,
  itemResults: BulkOperationItemCommitInput[],
  durationMs: number
): Promise<{
  job: BulkOperationJobRecord;
  batch: BulkOperationBatchRecord;
  hasMorePending: boolean;
}> {
  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }
    const { data, error } = await client.rpc('morajaws_commit_bulk_operation_batch', {
      p_job_id: jobId,
      p_batch_number: batchNumber,
      p_worker_id: workerId,
      p_item_results: itemResults,
      p_duration_ms: Math.max(1, Math.round(durationMs))
    });
    if (error) {
      if (String(error.message || '').includes('BULK_BATCH_LOCK_LOST')) {
        throw new BulkJobPersistenceError(
          'BATCH_LOCK_LOST',
          'Lock batch operasi sudah kedaluwarsa atau berpindah ke proses lain.',
          409
        );
      }
      throw new BulkJobPersistenceError('BATCH_COMMIT_FAILED', sanitizePublicErrorMessage(error), 500);
    }
    return {
      job: mapSupabaseJobRow(data.job),
      batch: mapSupabaseBatchRow(data.batch),
      hasMorePending: Boolean(data.hasMorePending)
    };
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    const job = store.jobs[jobId];
    const batches = store.batches[jobId] || [];
    const batch = batches.find(b => b.batchNumber === batchNumber);
    if (!job || !batch) {
      throw new BulkJobPersistenceError('JOB_NOT_FOUND', 'Batch pekerjaan tidak ditemukan.', 404);
    }
    if (batch.status === 'completed') {
      const hasMore = batches.some(b => b.status === 'pending' || b.status === 'processing');
      return { job: cloneDeep(job), batch: cloneDeep(batch), hasMorePending: hasMore };
    }
    if (batch.status !== 'processing' || batch.lockedBy !== workerId) {
      throw new BulkJobPersistenceError('BATCH_LOCK_LOST', 'Lock batch operasi sudah berpindah.', 409);
    }

    const nowIso = new Date().toISOString();
    const allItems = store.items[jobId] || [];
    for (const r of itemResults) {
      const it = allItems.find(x => x.batchNumber === batchNumber && x.itemIndex === r.itemIndex);
      if (!it) continue;
      if (!['succeeded', 'skipped', 'ineligible'].includes(it.status)) {
        it.status = r.status;
      }
      it.attemptCount += 1;
      if (r.code) it.resultCode = r.code;
      if (r.message) it.resultMessage = r.message;
      if (r.woNumber) it.woNumber = r.woNumber;
      if (r.resultPayload) it.resultPayload = r.resultPayload;
      it.processedAt = nowIso;
      it.updatedAt = nowIso;
    }

    const batchItems = allItems.filter(x => x.batchNumber === batchNumber);
    const batchPending = batchItems.filter(x => x.status === 'pending' || x.status === 'processing').length;
    batch.processedCount = batchItems.filter(x => !['pending', 'processing'].includes(x.status)).length;
    batch.succeededCount = batchItems.filter(x => x.status === 'succeeded').length;
    batch.failedCount = batchItems.filter(x => x.status === 'failed').length;
    batch.skippedCount = batchItems.filter(x => x.status === 'skipped' || x.status === 'ineligible').length;
    batch.status = batchPending > 0 ? 'pending' : 'completed';
    batch.durationMs = Math.max(1, Math.round(durationMs));
    batch.lockedBy = null;
    batch.lockedAt = null;
    batch.lockExpiresAt = null;
    if (batchPending === 0 && !batch.completedAt) batch.completedAt = nowIso;
    batch.updatedAt = nowIso;

    job.processedItems = allItems.filter(x => !['pending', 'processing'].includes(x.status)).length;
    job.succeededItems = allItems.filter(x => x.status === 'succeeded').length;
    job.failedItems = allItems.filter(x => x.status === 'failed').length;
    job.skippedItems = allItems.filter(x => x.status === 'skipped' || x.status === 'ineligible').length;
    job.completedBatches = batches.filter(b => b.status === 'completed').length;
    const pendingBatches = batches.filter(b => b.status === 'pending' || b.status === 'processing').length;

    if (job.status !== 'cancelled') {
      if (pendingBatches === 0) {
        job.completedAt = job.completedAt || nowIso;
        if (job.failedItems > 0 && job.succeededItems === 0 && job.skippedItems === 0) {
          job.status = 'failed';
        } else if (job.failedItems > 0) {
          job.status = 'completed_with_errors';
        } else {
          job.status = 'completed';
        }
      } else {
        job.status = 'processing';
      }
    }
    job.updatedAt = nowIso;
    bridge.saveDatabaseToDisk();

    return {
      job: cloneDeep(job),
      batch: cloneDeep(batch),
      hasMorePending: pendingBatches > 0
    };
  }

  throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Penyimpanan operasi bulk tidak tersedia.', 503, true);
}

export async function retryFailedBulkOperationItems(
  bridge: LocalStoreBridge,
  jobId: string
): Promise<{ job: BulkOperationJobRecord; retriedCount: number }> {
  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) {
      throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Database Supabase tidak tersedia.', 503, true);
    }
    const { data, error } = await client.rpc('morajaws_retry_failed_bulk_operation_items', {
      p_job_id: jobId
    });
    if (error) {
      if (String(error.message || '').includes('BULK_JOB_NOT_FOUND')) {
        throw new BulkJobPersistenceError('JOB_NOT_FOUND', 'Pekerjaan bulk tidak ditemukan.', 404);
      }
      if (String(error.message || '').includes('BULK_JOB_CANCELLED')) {
        throw new BulkJobPersistenceError('JOB_CANCELLED', 'Pekerjaan sudah dibatalkan.', 409);
      }
      throw new BulkJobPersistenceError('JOB_RETRY_FAILED', sanitizePublicErrorMessage(error), 500);
    }
    return {
      job: mapSupabaseJobRow(data.job),
      retriedCount: Number(data?.retriedCount || 0)
    };
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    const job = store.jobs[jobId];
    if (!job) {
      throw new BulkJobPersistenceError('JOB_NOT_FOUND', 'Pekerjaan bulk tidak ditemukan.', 404);
    }
    if (job.status === 'cancelled') {
      throw new BulkJobPersistenceError('JOB_CANCELLED', 'Pekerjaan sudah dibatalkan.', 409);
    }

    const nowIso = new Date().toISOString();
    const items = store.items[jobId] || [];
    const failedItems = items.filter(it => it.status === 'failed');
    if (failedItems.length === 0) {
      return { job: cloneDeep(job), retriedCount: 0 };
    }

    const batchSet = new Set<number>();
    for (const it of failedItems) {
      it.status = 'pending';
      it.resultCode = null;
      it.resultMessage = null;
      it.processedAt = null;
      it.updatedAt = nowIso;
      batchSet.add(it.batchNumber);
    }

    const batches = store.batches[jobId] || [];
    for (const b of batches) {
      if (batchSet.has(b.batchNumber)) {
        b.status = 'pending';
        b.retryCount += 1;
        b.lockedBy = null;
        b.lockedAt = null;
        b.lockExpiresAt = null;
        b.errorCode = null;
        b.errorMessage = null;
        b.completedAt = null;
        b.updatedAt = nowIso;
      }
    }

    job.status = 'processing';
    job.retryCount += 1;
    job.completedAt = null;
    job.errorCode = null;
    job.errorMessage = null;
    job.updatedAt = nowIso;
    bridge.saveDatabaseToDisk();

    return { job: cloneDeep(job), retriedCount: failedItems.length };
  }

  throw new BulkJobPersistenceError('DATABASE_UNAVAILABLE', 'Penyimpanan operasi bulk tidak tersedia.', 503, true);
}

export async function updateBulkOperationJobMetadata(
  bridge: LocalStoreBridge,
  jobId: string,
  patch: {
    summary?: Record<string, any>;
    errorCode?: string | null;
    errorMessage?: string | null;
    status?: BulkOperationJobStatus;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (!client) return;
    const upd: Record<string, any> = { updated_at: nowIso };
    if (patch.summary !== undefined) upd.summary = patch.summary;
    if (patch.errorCode !== undefined) upd.error_code = patch.errorCode;
    if (patch.errorMessage !== undefined) upd.error_message = patch.errorMessage;
    if (patch.status !== undefined) upd.status = patch.status;
    await client.from('bulk_operation_jobs').update(upd).eq('id', jobId);
    return;
  }

  if (bridge.isLocalJsonModeAllowed()) {
    const store = ensureLocalBulkOpBuckets(bridge.db);
    const job = store.jobs[jobId];
    if (!job) return;
    if (patch.summary !== undefined) job.summary = { ...(job.summary || {}), ...patch.summary };
    if (patch.errorCode !== undefined) job.errorCode = patch.errorCode;
    if (patch.errorMessage !== undefined) job.errorMessage = patch.errorMessage;
    if (patch.status !== undefined) job.status = patch.status;
    job.updatedAt = nowIso;
    bridge.saveDatabaseToDisk();
  }
}

export function makeWorkerLockId(prefix = 'wrk'): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}
