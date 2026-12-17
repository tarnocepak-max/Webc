import { authenticatedFetch, getAuthHeaders } from './authService';
import {
  createCombinedSignal,
  parseSafeApiResponse
} from '../utils/apiClient';
import {
  Contractor,
  CoverageArea,
  ImportBatchSummary,
  ImportHistoryRecord,
  ImportJobSummary,
  ImportMergePreviewSummary,
  ImportMode,
  ImportRowErrorRecord,
  ImportTemplateType,
  ParsedRowData,
  TextToTableResult,
  Ticket,
  User
} from '../types/index.ts';
import { MASTER_CANONICAL_FIELDS, processRawImportWithEngine } from './woFieldMappingEngine.ts';
import {
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
  safeSessionStorageRemove,
  safeSessionStorageSet
} from '../utils/safeStorage';

const ACTIVE_IMPORT_JOB_KEY = 'morajaws_active_import_job_id';
const LAST_IMPORT_JOB_PREFIX = 'morajaws_last_import_job_';
const STAGE_CHUNK_SIZE = 400; // Well below Vercel 4.5MB payload limit even for 46-column rows
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const STAGE_REQUEST_TIMEOUT_MS = 26_000;
const BATCH_REQUEST_TIMEOUT_MS = 27_000;

export interface RunEnterpriseImportParams {
  importMode?: ImportMode;
  importName?: string;
  sourceFile: string;
  sourceFormat: string;
  templateType: ImportTemplateType | string;
  duplicatePolicy: 'skip' | 'update_allowed';
  autoRegisterContractors: boolean;
  batchSize?: number;
  clientRequestId?: string;
  rows: Array<{
    rowNumber: number;
    raw?: Record<string, any>;
    mapped: Record<string, any>;
  }>;
  validationMode?: 'strict' | 'standard';
  signal?: AbortSignal;
  onJobUpdate?: (job: ImportJobSummary, phaseLabel?: string) => void;
}

export function getSavedActiveImportJobId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const id = window.sessionStorage.getItem(ACTIVE_IMPORT_JOB_KEY);
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function saveActiveImportJobId(jobId: string | null): void {
  if (!jobId) {
    safeSessionStorageRemove(ACTIVE_IMPORT_JOB_KEY);
    return;
  }
  safeSessionStorageSet(ACTIVE_IMPORT_JOB_KEY, jobId);
}

export function getLastImportJobStorageKey(userId?: string | null): string {
  const safeId = String(userId || 'anon').trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'anon';
  return `${LAST_IMPORT_JOB_PREFIX}${safeId}`;
}

export function saveLastImportJobId(userId: string | undefined | null, jobId: string | null): void {
  const key = getLastImportJobStorageKey(userId);
  if (!jobId || !jobId.trim()) {
    safeLocalStorageRemove(key);
    return;
  }
  safeLocalStorageSet(key, jobId.trim(), { maxBytes: 1024 });
}

export function getLastImportJobId(userId?: string | null): string | null {
  const id = safeLocalStorageGet(getLastImportJobStorageKey(userId));
  return id && id.trim() ? id.trim() : null;
}

export function getImportJobIdFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const id = params.get('importJobId');
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function syncImportJobIdToUrl(jobId: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    const url = new URL(window.location.href);
    if (jobId && jobId.trim()) {
      url.searchParams.set('importJobId', jobId.trim());
    } else {
      url.searchParams.delete('importJobId');
    }
    window.history.replaceState(window.history.state, '', url.toString());
  } catch {
    // ignore URL update error in restricted frames
  }
}

class ImportApiError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  diagnosticCode?: string;
  target?: string;
  constructor(
    message: string,
    status: number,
    code: string,
    retryable = false,
    diagnosticCode?: string,
    target?: string
  ) {
    super(message);
    this.name = 'ImportApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    if (diagnosticCode) this.diagnosticCode = diagnosticCode;
    if (target) this.target = target;
  }
}

function makeClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `impreq_${crypto.randomUUID()}`;
  }
  return `impreq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function createAbortError(): Error {
  const err = new Error('Operasi import dibatalkan.');
  err.name = 'AbortError';
  return err;
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function computeBackoffMs(attempt: number, baseMs = 450, maxMs = 6000): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * Math.min(350, exp * 0.3));
  return Math.min(maxMs, exp + jitter);
}

function isTransientImportError(err: unknown): boolean {
  if (!err || (err instanceof Error && err.name === 'AbortError')) return false;
  if (err instanceof ImportApiError) {
    if (
      err.code === 'MIGRATION_020_REQUIRED' ||
      err.code === 'PERMISSION_DENIED' ||
      err.code === 'DATABASE_UNAVAILABLE' ||
      err.code === 'IMPORT_JOB_CANCELLED' ||
      err.code === 'IMPORT_STAGING_INCOMPLETE' ||
      err.code === 'INVALID_JOB_STATE' ||
      err.diagnosticCode === 'TABLE_MISSING' ||
      err.diagnosticCode === 'RPC_MISSING' ||
      err.diagnosticCode === 'RPC_SIGNATURE_MISMATCH' ||
      err.diagnosticCode === 'PERMISSION_DENIED' ||
      err.diagnosticCode === 'INVALID_SCHEMA'
    ) {
      return false;
    }
    if (err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
      return false;
    }
    return err.retryable || err.status === 408 || err.status === 429 || err.status === 502 || err.status === 503 || err.status === 504 || err.code === 'DATABASE_TRANSIENT_ERROR';
  }
  // Browser fetch network errors throw TypeError
  return err instanceof TypeError;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const timeoutMs = init.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const callerSignal = init.signal ?? undefined;
  if (callerSignal?.aborted) {
    throw createAbortError();
  }

  const combined = createCombinedSignal(callerSignal, timeoutMs);
  try {
    return await authenticatedFetch(
      url,
      {
        ...init,
        credentials: init.credentials || 'include',
        signal: combined.signal
      },
      { timeoutMs }
    );
  } catch (err: any) {
    if (combined.didTimeout() || err?.isTimeout) {
      throw new ImportApiError(
        `Permintaan ke server import timeout setelah ${Math.round(timeoutMs / 1000)} detik.`,
        408,
        'REQUEST_TIMEOUT',
        true
      );
    }
    if (callerSignal?.aborted) {
      throw createAbortError();
    }
    throw err;
  } finally {
    combined.cleanup();
  }
}

async function apiRequest<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; maxRetries?: number } = {}
): Promise<T> {
  const maxRetries = Math.max(0, init.maxRetries ?? 2);
  const callerSignal = init.signal ?? undefined;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (callerSignal?.aborted) {
      throw createAbortError();
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
        ...((init.headers as Record<string, string>) || {})
      };
      const res = await fetchWithTimeout(url, { ...init, headers });
      const parsed = await parseSafeApiResponse<any>(res, url);
      const json = parsed.data;
      if (!parsed.ok || json?.success === false) {
        const errMsg = parsed.error || json?.error?.message || json?.error || `HTTP ${res.status}`;
        const errCode = String(parsed.code || json?.error?.code || json?.code || `HTTP_${res.status}`);
        const diagnosticCode = typeof json?.error?.diagnosticCode === 'string' ? json.error.diagnosticCode : undefined;
        const target = typeof json?.error?.target === 'string' ? json.error.target : undefined;
        const isSchemaOrPermissionError =
          errCode === 'MIGRATION_020_REQUIRED' ||
          errCode === 'PERMISSION_DENIED' ||
          diagnosticCode === 'TABLE_MISSING' ||
          diagnosticCode === 'RPC_MISSING' ||
          diagnosticCode === 'RPC_SIGNATURE_MISMATCH' ||
          diagnosticCode === 'PERMISSION_DENIED' ||
          diagnosticCode === 'INVALID_SCHEMA';
        const retryable = isSchemaOrPermissionError
          ? false
          : Boolean(parsed.isTransient) ||
            Boolean(json?.error?.retryable) ||
            res.status === 408 ||
            res.status === 429 ||
            res.status === 502 ||
            res.status === 503 ||
            res.status === 504;
        throw new ImportApiError(
          typeof errMsg === 'string' ? errMsg : 'Permintaan import server gagal.',
          res.status || 502,
          errCode,
          retryable,
          diagnosticCode,
          target
        );
      }
      return json.data as T;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isTransientImportError(err)) {
        await waitWithAbort(computeBackoffMs(attempt), callerSignal);
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

const inFlightDetailRequests = new Map<string, Promise<ImportJobSummary>>();
const activeJobLoops = new Map<string, Promise<ImportJobSummary>>();

export async function listImportJobs(limit = 20): Promise<ImportJobSummary[]> {
  return apiRequest<ImportJobSummary[]>(`/api/imports/jobs?limit=${limit}`, { maxRetries: 2 });
}

export async function getImportJobDetail(jobId: string): Promise<ImportJobSummary> {
  const existing = inFlightDetailRequests.get(jobId);
  if (existing) return existing;

  const req = apiRequest<ImportJobSummary>(`/api/imports/jobs/${encodeURIComponent(jobId)}`, {
    maxRetries: 2
  }).finally(() => {
    inFlightDetailRequests.delete(jobId);
  });
  inFlightDetailRequests.set(jobId, req);
  return req;
}

export async function listImportHistory(limit = 50): Promise<ImportHistoryRecord[]> {
  return apiRequest<ImportHistoryRecord[]>(`/api/imports/history?limit=${limit}`, { maxRetries: 2 });
}

export async function getImportJobErrors(jobId: string, limit = 500, offset = 0): Promise<ImportRowErrorRecord[]> {
  return apiRequest<ImportRowErrorRecord[]>(
    `/api/imports/jobs/${encodeURIComponent(jobId)}/errors?limit=${limit}&offset=${offset}`,
    { maxRetries: 2 }
  );
}

export async function fetchWorkOrdersByImportJob(
  jobId: string,
  limit = 3000
): Promise<{ job: ImportJobSummary; tickets: Ticket[]; total: number }> {
  return apiRequest<{ job: ImportJobSummary; tickets: Ticket[]; total: number }>(
    `/api/imports/jobs/${encodeURIComponent(jobId)}/work-orders?limit=${limit}`,
    { maxRetries: 2 }
  );
}

export async function previewEnterpriseImport(params: {
  importMode?: ImportMode;
  rows: Array<{
    rowNumber?: number;
    woNumber?: string;
    idCustomer?: string;
    customerId?: string;
    raw?: Record<string, any>;
    mapped?: Record<string, any>;
    isValid?: boolean;
    isDuplicate?: boolean;
  }>;
  ignoredHeaders?: string[];
  signal?: AbortSignal;
}): Promise<ImportMergePreviewSummary> {
  return apiRequest<ImportMergePreviewSummary>('/api/imports/preview', {
    method: 'POST',
    signal: params.signal,
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    maxRetries: 1,
    body: JSON.stringify({
      importMode: params.importMode === 'update' ? 'update' : 'new',
      rows: params.rows.slice(0, 2000),
      ignoredHeaders: params.ignoredHeaders || []
    })
  });
}

export async function cancelImportJob(jobId: string): Promise<ImportJobSummary> {
  const job = await apiRequest<ImportJobSummary>(`/api/imports/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
    maxRetries: 1
  });
  return job;
}

export async function downloadImportErrorsCsv(jobId: string): Promise<void> {
  const res = await fetchWithTimeout(`/api/imports/jobs/${encodeURIComponent(jobId)}/errors?format=csv`, {
    headers: getAuthHeaders(),
    timeoutMs: STAGE_REQUEST_TIMEOUT_MS
  });
  if (!res.ok) {
    throw new Error(`Gagal mengunduh laporan error (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `morajaws_import_errors_${jobId}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Processes pending batches for an existing job ID sequentially.
 * Safe for both initial execution and resuming an interrupted job after page refresh.
 */
export async function runPendingBatchesLoop(
  jobId: string,
  options?: {
    signal?: AbortSignal;
    retryFailed?: boolean;
    onJobUpdate?: (job: ImportJobSummary, phaseLabel?: string) => void;
  }
): Promise<ImportJobSummary> {
  const existingLoop = activeJobLoops.get(jobId);
  if (existingLoop) {
    return existingLoop;
  }

  const runLoop = (async () => {
    saveActiveImportJobId(jobId);

    let latestJob = await apiRequest<ImportJobSummary>(`/api/imports/jobs/${encodeURIComponent(jobId)}/start`, {
      method: 'POST',
      body: JSON.stringify({}),
      signal: options?.signal,
      timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
      maxRetries: 2
    });
    options?.onJobUpdate?.(latestJob, `Memulai pemrosesan batch (${latestJob.totalBatches} batch)...`);

    let lockWaitAttempts = 0;
    let gatewayRecoveryAttempts = 0;
    while (true) {
      if (options?.signal?.aborted) {
        break;
      }

      let res: {
        job: ImportJobSummary;
        processedBatch: ImportBatchSummary | null;
        done: boolean;
      };
      try {
        res = await apiRequest<{
          job: ImportJobSummary;
          processedBatch: ImportBatchSummary | null;
          done: boolean;
        }>(`/api/imports/jobs/${encodeURIComponent(jobId)}/process-next`, {
          method: 'POST',
          body: JSON.stringify({ retryFailed: Boolean(options?.retryFailed) }),
          signal: options?.signal,
          timeoutMs: BATCH_REQUEST_TIMEOUT_MS,
          maxRetries: 0
        });
        lockWaitAttempts = 0;
        gatewayRecoveryAttempts = 0;
      } catch (err: any) {
        if (
          err instanceof ImportApiError &&
          err.code === 'BATCH_LOCK_CONTENTION' &&
          lockWaitAttempts < 15 &&
          !options?.signal?.aborted
        ) {
          const waitMs = computeBackoffMs(Math.min(lockWaitAttempts, 4), 700, 5000);
          lockWaitAttempts++;
          options?.onJobUpdate?.(latestJob, 'Menunggu batch worker lain selesai...');
          await waitWithAbort(waitMs, options?.signal);
          continue;
        }

        const isGatewayOrTimeout =
          !options?.signal?.aborted &&
          (isTransientImportError(err) ||
            (err instanceof ImportApiError &&
              (err.status === 504 ||
                err.status === 502 ||
                err.status === 503 ||
                err.status === 408 ||
                err.code === 'REQUEST_TIMEOUT' ||
                err.code === 'HTML_PROXY_ERROR')));

        if (isGatewayOrTimeout && gatewayRecoveryAttempts < 5) {
          gatewayRecoveryAttempts++;
          options?.onJobUpdate?.(
            latestJob,
            `Gateway timeout terdeteksi — merekonsiliasi status job di server (percobaan ${gatewayRecoveryAttempts}/5)...`
          );

          let reconciledJob: ImportJobSummary | null = null;
          for (let poll = 0; poll < 4; poll++) {
            if (options?.signal?.aborted) break;
            await waitWithAbort(computeBackoffMs(poll, 1000, 8000), options?.signal);
            try {
              reconciledJob = await getImportJobDetail(jobId);
              break;
            } catch {
              // Retry reconciliation poll with exponential backoff
            }
          }

          if (reconciledJob) {
            latestJob = reconciledJob;
            options?.onJobUpdate?.(
              latestJob,
              `Status tersinkronisasi (${latestJob.processedRows}/${latestJob.totalRows} baris diproses)...`
            );
            if (
              latestJob.status === 'completed' ||
              latestJob.status === 'completed_with_errors' ||
              latestJob.status === 'cancelled' ||
              latestJob.status === 'failed'
            ) {
              break;
            }
            continue;
          }
        }
        throw err;
      }

      latestJob = res.job;
      const batchLabel = res.processedBatch
        ? `Batch ${res.processedBatch.batchNumber}/${latestJob.totalBatches} (${res.processedBatch.status})`
        : 'Menyelesaikan sinkronisasi...';
      options?.onJobUpdate?.(latestJob, batchLabel);

      if (
        res.done ||
        latestJob.status === 'completed' ||
        latestJob.status === 'completed_with_errors' ||
        latestJob.status === 'cancelled' ||
        latestJob.status === 'failed'
      ) {
        break;
      }
    }

    if (
      latestJob.status === 'completed' ||
      latestJob.status === 'completed_with_errors' ||
      latestJob.status === 'cancelled' ||
      latestJob.status === 'failed'
    ) {
      saveActiveImportJobId(null);
    }

    return latestJob;
  })().finally(() => {
    activeJobLoops.delete(jobId);
  });

  activeJobLoops.set(jobId, runLoop);
  return runLoop;
}

export async function retryFailedImportBatches(
  jobId: string,
  options?: {
    signal?: AbortSignal;
    onJobUpdate?: (job: ImportJobSummary, phaseLabel?: string) => void;
  }
): Promise<ImportJobSummary> {
  const queuedJob = await apiRequest<ImportJobSummary>(`/api/imports/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    body: JSON.stringify({}),
    signal: options?.signal,
    maxRetries: 2
  });
  options?.onJobUpdate?.(queuedJob, 'Mengulang batch yang gagal...');
  return runPendingBatchesLoop(jobId, {
    signal: options?.signal,
    onJobUpdate: options?.onJobUpdate
  });
}

/**
 * Full end-to-end Asynchronous Chunked Batch Import workflow:
 * 1) Creates persistent import_job + batch partition plan on server (idempotent via clientRequestId).
 * 2) Streams parsed rows to import_staging_rows in 400-row chunks (safe under Vercel 4.5MB limit).
 * 3) Triggers sequential idempotent batch execution until completion or cancellation.
 */
export async function executeEnterpriseAsyncImport(params: RunEnterpriseImportParams): Promise<ImportJobSummary> {
  const { rows, signal, onJobUpdate } = params;
  if (!rows || rows.length === 0) {
    throw new Error('Tidak ada baris valid untuk diimpor.');
  }

  const clientRequestId = params.clientRequestId || makeClientRequestId();

  const importMode: ImportMode = params.importMode === 'update' ? 'update' : 'new';

  // 1. Create job (idempotent across transient retry via clientRequestId)
  let job = await apiRequest<ImportJobSummary>('/api/imports/jobs', {
    method: 'POST',
    signal,
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    maxRetries: 2,
    body: JSON.stringify({
      importMode,
      importName: params.importName || params.sourceFile,
      sourceFile: params.sourceFile,
      sourceFormat: params.sourceFormat,
      templateType: params.templateType,
      duplicatePolicy: importMode === 'update' ? 'update_allowed' : params.duplicatePolicy,
      autoRegisterContractors: params.autoRegisterContractors,
      batchSize: params.batchSize || 100,
      totalRows: rows.length,
      clientRequestId
    })
  });

  saveActiveImportJobId(job.id);
  onJobUpdate?.(job, `Menyiapkan staging (${rows.length} baris)...`);

  // 2. Upload staging chunks (max 400 rows each)
  for (let i = 0; i < rows.length; i += STAGE_CHUNK_SIZE) {
    if (signal?.aborted) break;
    const chunk = rows.slice(i, i + STAGE_CHUNK_SIZE);
    const stageRes = await apiRequest<{
      job: ImportJobSummary;
      stagedCount: number;
    }>(`/api/imports/jobs/${encodeURIComponent(job.id)}/stage`, {
      method: 'POST',
      signal,
      timeoutMs: STAGE_REQUEST_TIMEOUT_MS,
      maxRetries: 2,
      body: JSON.stringify({
        rows: chunk,
        startRowNumber: i + 1,
        validationMode: params.validationMode || 'strict'
      })
    });
    job = stageRes.job;
    onJobUpdate?.(
      job,
      `Mengunggah staging ${Math.min(i + chunk.length, rows.length)} / ${rows.length} baris...`
    );
  }

  if (signal?.aborted) {
    return job;
  }

  // 3. Process batches sequentially
  return runPendingBatchesLoop(job.id, { signal, onJobUpdate });
}

const CANONICAL_TO_HEADER_FALLBACK: Record<string, string> = {
  date: 'Date',
  appointmentDate: 'Appointment Date',
  idCustomer: 'ID Customer',
  customerId: 'ID Customer',
  woNumber: 'WO Number',
  workOrderNumber: 'WO Number',
  customerName: 'Customer Name',
  endUserName: 'Customer Name',
  customerPhone: 'Customer Phone',
  customerContact1: 'Customer Phone',
  customerContact2: 'Customer Phone2',
  customerContact3: 'Customer Phone3',
  contactorName: 'Contactor Name',
  contractorName: 'Contactor Name',
  area: 'Area',
  slotTime: 'Slot Time',
  streetName: 'Street Name',
  streetAlternatif: 'Street Alternatif',
  clusterName: 'Cluster Name',
  fdtCode: 'FDT Code',
  fatCode: 'FAT Code',
  ticketCategory: 'Ticket Category',
  initialTicketCategory: 'Ticket Category',
  ticketDate: 'Date Report Agent',
  statusWOAgent: 'Status WO Agent',
  installationType: 'Instalation Type',
  homepassType: 'Homepass Type',
  homepassDetailId: 'Homepass ID',
  oltCode: 'OLT Code'
};

function extractRawRecordFromError(err: ImportRowErrorRecord): Record<string, string> | null {
  const payload = err.rawPayload;
  if (!payload || typeof payload !== 'object') {
    if (!err.woNumber) return null;
    return { 'WO Number': String(err.woNumber) };
  }

  const rawSource =
    payload.raw && typeof payload.raw === 'object' && !Array.isArray(payload.raw)
      ? (payload.raw as Record<string, any>)
      : null;

  if (rawSource && Object.keys(rawSource).length > 0) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawSource)) {
      out[k] = v === undefined || v === null ? '' : String(v);
    }
    if (err.woNumber && !out['WO Number'] && !out['woNumber']) {
      out['WO Number'] = String(err.woNumber);
    }
    return out;
  }

  const mappedSource =
    payload.mapped && typeof payload.mapped === 'object' && !Array.isArray(payload.mapped)
      ? (payload.mapped as Record<string, any>)
      : (payload as Record<string, any>);

  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(mappedSource)) {
    if (v === undefined || v === null || typeof v === 'object') continue;
    const header = CANONICAL_TO_HEADER_FALLBACK[k] || k;
    out[header] = String(v);
  }
  if (err.woNumber && !out['WO Number']) {
    out['WO Number'] = String(err.woNumber);
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Rehydrates ONLY failed (non-duplicate) rows from backend error logs and/or local invalid preview rows
 * into a fresh editable TextToTableResult so users can repair & re-import them without re-importing succeeded WOs.
 */
export function buildRepairParseResultFromErrors(params: {
  serverErrors: ImportRowErrorRecord[];
  localFailedRows?: ParsedRowData[];
  existingWoNumbers: string[];
  contractors?: Contractor[];
  coverageAreas?: CoverageArea[];
  importMode?: ImportMode;
  users?: User[];
}): {
  parseResult: TextToTableResult;
  rehydratedCount: number;
  skippedDuplicateCount: number;
} {
  const {
    serverErrors,
    localFailedRows = [],
    existingWoNumbers,
    contractors = [],
    coverageAreas = [],
    importMode = 'new',
    users = []
  } = params;

  const existingWoSet = new Set(
    (existingWoNumbers || []).map(w => String(w || '').trim().toUpperCase()).filter(Boolean)
  );

  let skippedDuplicateCount = 0;
  const candidateRows: Array<{ raw: Record<string, string>; backendMessage?: string; woKey?: string }> = [];
  const seenKeys = new Set<string>();

  for (const err of serverErrors || []) {
    if (err.errorCode === 'WO_DUPLICATE') {
      skippedDuplicateCount++;
      continue;
    }
    const raw = extractRawRecordFromError(err);
    if (!raw) continue;
    const woKey = String(err.woNumber || raw['WO Number'] || raw['woNumber'] || '').trim().toUpperCase();
    const dedupeKey = woKey ? `wo:${woKey}` : `srv:${err.rowNumber}:${JSON.stringify(raw)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    candidateRows.push({ raw, backendMessage: err.errorMessage, woKey });
  }

  for (const localRow of localFailedRows || []) {
    if (localRow.isDuplicate || localRow.statusType === 'WO DUPLIKAT') {
      skippedDuplicateCount++;
      continue;
    }
    if (localRow.isValid) continue;
    const rawCopy: Record<string, string> = {};
    for (const [k, v] of Object.entries(localRow.raw || {})) {
      rawCopy[k] = v === undefined || v === null ? '' : String(v);
    }
    const woKey = String(localRow.mapped?.woNumber || rawCopy['WO Number'] || rawCopy['No WO'] || '')
      .trim()
      .toUpperCase();
    const dedupeKey = woKey ? `wo:${woKey}` : `loc:${localRow.rowIndex}:${JSON.stringify(rawCopy)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    candidateRows.push({
      raw: rawCopy,
      backendMessage: localRow.validationErrors?.[0],
      woKey
    });
  }

  if (candidateRows.length === 0) {
    return {
      parseResult: {
        totalDetected: 0,
        validCount: 0,
        problematicCount: 0,
        duplicateCount: 0,
        readyToImportCount: 0,
        unrecognizedHeaders: [],
        detectedHeaders: [],
        missingMandatoryHeaders: [],
        headerCheckPassed: true,
        sourceProfile: 'custom',
        headerMappingInspection: [],
        mappingConflicts: [],
        hasMappingConflicts: false,
        parsedRows: [],
        detectedContractors: [],
        newCoverageAreas: []
      },
      rehydratedCount: 0,
      skippedDuplicateCount
    };
  }

  // Normalize unified header order across all failed rows without shifting columns
  const headerOrder: string[] = [];
  const seenHeaders = new Set<string>();
  for (const item of candidateRows) {
    for (const key of Object.keys(item.raw)) {
      if (!seenHeaders.has(key)) {
        seenHeaders.add(key);
        headerOrder.push(key);
      }
    }
  }

  const normalizedRawRows = candidateRows.map(item => {
    const rec: Record<string, string> = {};
    for (const h of headerOrder) {
      rec[h] = item.raw[h] ?? '';
    }
    return rec;
  });

  const engineResult = processRawImportWithEngine(
    normalizedRawRows,
    existingWoSet,
    contractors,
    coverageAreas,
    MASTER_CANONICAL_FIELDS,
    'super_admin',
    users,
    importMode
  );

  const enrichedRows: ParsedRowData[] = engineResult.parsedRows.map((row, idx) => {
    const backendMsg = candidateRows[idx]?.backendMessage;
    if (backendMsg && row.validationErrors.length === 0 && !row.isValid) {
      return {
        ...row,
        validationErrors: [backendMsg]
      };
    }
    return row;
  });

  return {
    parseResult: {
      importMode,
      totalDetected: enrichedRows.length,
      validCount: enrichedRows.filter(r => r.isValid && !r.isDuplicate).length,
      problematicCount: enrichedRows.filter(r => !r.isValid && !r.isDuplicate).length,
      duplicateCount: enrichedRows.filter(r => r.isDuplicate).length,
      notFoundCount: enrichedRows.filter(r => r.statusType === 'WO TIDAK DITEMUKAN').length,
      invalidInstallerCount: enrichedRows.filter(r => r.statusType === 'INSTALLER TIDAK VALID').length,
      readyToImportCount: enrichedRows.filter(r => r.isValid && !r.isDuplicate).length,
      unrecognizedHeaders: engineResult.unrecognizedHeaders,
      ignoredHeaders: engineResult.ignoredHeaders,
      duplicateHeaders: engineResult.duplicateHeaders,
      detectedHeaders: engineResult.detectedHeaders,
      missingMandatoryHeaders: engineResult.missingMandatoryHeaders,
      headerCheckPassed: engineResult.headerCheckPassed,
      sourceProfile: engineResult.sourceProfile,
      headerMappingInspection: engineResult.headerMappingInspection,
      mappingConflicts: engineResult.mappingConflicts,
      hasMappingConflicts: engineResult.hasMappingConflicts,
      parsedRows: enrichedRows,
      detectedContractors: engineResult.detectedContractors,
      newCoverageAreas: engineResult.newCoverageAreas
    },
    rehydratedCount: enrichedRows.length,
    skippedDuplicateCount
  };
}

