import crypto from 'crypto';
import {
  PROTECTED_PRODUCTION_WO_IDS,
  findImportWorkOrdersByDateInSupabase,
  softDeleteWorkOrdersBatchInSupabase
} from './supabaseAdapter.ts';
import {
  type DeletionActor,
  type LocalStoreBridge,
  PROTECTED_WO_NUMBERS,
  recordDeletionLog
} from './centralizedDeletionService.ts';
import { getJakartaDateStringServer } from './woClassificationService.ts';
import {
  type BulkJobPersistenceError,
  type BulkOperationItemCommitInput,
  type BulkOperationItemRecord,
  type BulkOperationJobRecord,
  claimNextBulkOperationBatch,
  commitBulkOperationBatch,
  createBulkOperationJobRecord,
  findActiveOrRecentBulkJob,
  loadBulkOperationJobBundle,
  logBulkOpEvent,
  makeWorkerLockId,
  sanitizePublicErrorMessage,
  updateBulkOperationJobMetadata
} from './bulkOperationJobStore.ts';

export type SoftDeleteOperationStatus =
  | 'preparing'
  | 'processing'
  | 'completed'
  | 'partial'
  | 'failed';

export interface SoftDeleteOperationState {
  operationId: string;
  fingerprint: string;
  mode: 'import_purge' | 'bulk_soft_delete';
  importDate?: string;
  status: SoftDeleteOperationStatus;
  stageLabel: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  reason: string;
  totalCount: number;
  processedCount: number;
  succeededCount: number;
  alreadyDeletedCount: number;
  protectedCount: number;
  notFoundCount: number;
  failedCount: number;
  chunkSize: number;
  nextIndex: number;
  targetIds: string[];
  deletedIds: string[];
  alreadyDeletedIds: string[];
  failedItems: Array<{ id: string; woNumber?: string; code: string; error: string }>;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  lastError?: string | null;
  auditLogged?: boolean;
}

export const DEFAULT_SOFT_DELETE_CHUNK_SIZE = 80;

function makeSoftDeleteOperationId(clientProvided?: string): string {
  const clean = String(clientProvided || '').trim();
  if (/^[A-Za-z0-9_-]{8,80}$/.test(clean)) {
    return clean;
  }
  return `op_sd_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
}

function buildSoftDeleteFingerprint(
  actorId: string,
  mode: 'import_purge' | 'bulk_soft_delete',
  targetIds: string[],
  reason: string,
  importDate?: string
): string {
  const canonicalIds = Array.from(new Set(targetIds.map(id => String(id).trim()).filter(Boolean)))
    .sort()
    .join('|');
  return crypto
    .createHash('sha256')
    .update(`${actorId}::${mode}::${importDate || ''}::${canonicalIds}::${reason.trim()}`)
    .digest('hex')
    .slice(0, 32);
}

export function validateImportDateRetentionWIB(importDate: string): {
  valid: boolean;
  cleanDate: string;
  diffDays: number;
  code?: string;
  error?: string;
} {
  const cleanDate = String(importDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return {
      valid: false,
      cleanDate,
      diffDays: 0,
      code: 'INVALID_IMPORT_DATE',
      error: 'Format tanggal import tidak valid (gunakan YYYY-MM-DD).'
    };
  }

  const todayWIB = getJakartaDateStringServer();
  const todayMs = Date.parse(`${todayWIB}T00:00:00.000Z`);
  const targetMs = Date.parse(`${cleanDate}T00:00:00.000Z`);
  if (!Number.isFinite(todayMs) || !Number.isFinite(targetMs)) {
    return {
      valid: false,
      cleanDate,
      diffDays: 0,
      code: 'INVALID_IMPORT_DATE',
      error: 'Tanggal import tidak dapat diproses.'
    };
  }

  const diffDays = Math.round((todayMs - targetMs) / (1000 * 60 * 60 * 24));
  if (diffDays > 7) {
    return {
      valid: false,
      cleanDate,
      diffDays,
      code: 'RETENTION_WINDOW_EXCEEDED',
      error: `Batas Retensi: Data import tanggal ${cleanDate} berjarak ${diffDays} hari lalu (melebihi batas maksimal 7 hari kalender WIB) sehingga terkunci untuk audit.`
    };
  }

  return {
    valid: true,
    cleanDate,
    diffDays
  };
}

export function matchesTicketImportDate(ticket: any, cleanDate: string): boolean {
  if (!ticket || ticket.isDeleted || ticket.isArchived) return false;
  const id = String(ticket.id || '').trim();
  const wo = String(ticket.woNumber || '').trim();
  if (
    PROTECTED_PRODUCTION_WO_IDS.has(id) ||
    PROTECTED_PRODUCTION_WO_IDS.has(wo) ||
    PROTECTED_WO_NUMBERS.has(wo.toUpperCase())
  ) {
    return false;
  }

  const d =
    ticket.importDate ||
    (ticket.importedAt
      ? String(ticket.importedAt).includes('T')
        ? String(ticket.importedAt).split('T')[0]
        : String(ticket.importedAt).slice(0, 10)
      : '') ||
    (ticket.createdAt
      ? String(ticket.createdAt).includes('T')
        ? String(ticket.createdAt).split('T')[0]
        : String(ticket.createdAt).slice(0, 10)
      : '') ||
    (ticket.date
      ? String(ticket.date).includes('T')
        ? String(ticket.date).split('T')[0]
        : String(ticket.date).slice(0, 10)
      : '');

  return d === cleanDate || ticket.date === cleanDate;
}

function mapJobStatusToSoftDeleteStatus(status: BulkOperationJobRecord['status']): SoftDeleteOperationStatus {
  switch (status) {
    case 'queued':
      return 'preparing';
    case 'processing':
      return 'processing';
    case 'completed':
      return 'completed';
    case 'completed_with_errors':
      return 'partial';
    case 'failed':
    case 'cancelled':
      return 'failed';
    default:
      return 'processing';
  }
}

function mapBundleToSoftDeleteState(
  job: BulkOperationJobRecord,
  items: BulkOperationItemRecord[]
): SoftDeleteOperationState {
  const mode: 'import_purge' | 'bulk_soft_delete' =
    job.jobType === 'import_purge' ? 'import_purge' : 'bulk_soft_delete';
  const params = job.params || {};
  const summary = job.summary || {};

  const targetIds = items.map(it => it.targetId);
  const deletedIds: string[] = [];
  const alreadyDeletedIds: string[] = [];
  const failedItems: Array<{ id: string; woNumber?: string; code: string; error: string }> = [];
  let protectedCount = 0;
  let notFoundCount = 0;
  let nextIndex = items.length;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.status === 'pending' || it.status === 'processing') {
      if (nextIndex === items.length) nextIndex = i;
      continue;
    }
    if (it.status === 'succeeded') {
      deletedIds.push(it.targetId);
    } else if (it.status === 'skipped') {
      alreadyDeletedIds.push(it.targetId);
      if (it.resultCode === 'NOT_FOUND') notFoundCount++;
    } else {
      if (it.resultCode === 'PROTECTED_RECORD') protectedCount++;
      failedItems.push({
        id: it.targetId,
        woNumber: it.woNumber || undefined,
        code: it.resultCode || 'DELETE_FAILED',
        error: it.resultMessage || 'Gagal menandai soft delete Work Order.'
      });
    }
  }

  const totalCount = Math.max(job.totalItems, items.length);
  const succeededCount = items.length > 0 ? deletedIds.length : job.succeededItems;
  const alreadyDeletedCount = items.length > 0 ? alreadyDeletedIds.length : job.skippedItems;
  const failedCount = items.length > 0 ? failedItems.length : job.failedItems;
  const processedCount = Math.min(totalCount, succeededCount + alreadyDeletedCount + failedCount);
  const status = mapJobStatusToSoftDeleteStatus(job.status);

  const stageLabel =
    summary.stageLabel ||
    (status === 'preparing'
      ? `Menyiapkan soft delete ${totalCount} Work Order...`
      : status === 'processing'
        ? `Menghapus ${processedCount} dari ${totalCount} WO...`
        : status === 'completed'
          ? `Selesai: ${succeededCount} WO berhasil dihapus.`
          : status === 'partial'
            ? `Sebagian berhasil: ${succeededCount} dihapus, ${failedCount} gagal.`
            : `Gagal menghapus ${failedCount} WO.`);

  return {
    operationId: job.id,
    fingerprint: job.fingerprint || '',
    mode,
    importDate: params.importDate,
    status,
    stageLabel,
    actorUserId: job.createdById,
    actorName: job.createdByName,
    actorRole: job.createdByRole,
    reason: String(params.reason || ''),
    totalCount,
    processedCount,
    succeededCount,
    alreadyDeletedCount,
    protectedCount,
    notFoundCount,
    failedCount,
    chunkSize: job.chunkSize,
    nextIndex,
    targetIds,
    deletedIds,
    alreadyDeletedIds,
    failedItems,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    completedAt: job.completedAt || null,
    lastError: job.errorMessage || failedItems[0]?.error || null,
    auditLogged: Boolean(summary.auditLogged)
  };
}

export async function loadSoftDeleteOperation(
  bridge: LocalStoreBridge,
  operationId: string
): Promise<SoftDeleteOperationState | null> {
  const bundle = await loadBulkOperationJobBundle(bridge, operationId, { includeItems: true });
  if (!bundle) return null;
  if (bundle.job.jobType !== 'import_purge' && bundle.job.jobType !== 'bulk_soft_delete') {
    return null;
  }
  return mapBundleToSoftDeleteState(bundle.job, bundle.items);
}

export async function getActiveOrRecentSoftDeleteOperations(
  bridge: LocalStoreBridge,
  actor: DeletionActor
): Promise<SoftDeleteOperationState[]> {
  if (actor.role !== 'super_admin') return [];
  const jobs = await findActiveOrRecentBulkJob(bridge, {
    jobType: ['import_purge', 'bulk_soft_delete'],
    actorId: actor.id,
    actorRole: actor.role,
    limit: 10
  });
  return jobs.map(j => mapBundleToSoftDeleteState(j, []));
}

export async function startImportPurgeOperation(
  bridge: LocalStoreBridge,
  actor: DeletionActor,
  importDate: string,
  reason: string,
  options?: { operationId?: string; chunkSize?: number }
): Promise<{
  success: boolean;
  reused?: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  operation?: SoftDeleteOperationState;
}> {
  if (actor.role !== 'super_admin') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Akses Ditolak: Hanya Superadmin yang berwenang menghapus data import Work Order.'
    };
  }

  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_REASON',
      error: 'Alasan penghapusan batch wajib diisi minimal 5 karakter.'
    };
  }

  const retention = validateImportDateRetentionWIB(importDate);
  if (!retention.valid) {
    return {
      success: false,
      statusCode: 400,
      code: retention.code,
      error: retention.error
    };
  }

  try {
    if (options?.operationId) {
      const existingById = await loadSoftDeleteOperation(bridge, options.operationId);
      if (existingById) {
        return { success: true, reused: true, operation: existingById };
      }
    }

    if (!bridge.isSupabaseMode() && !bridge.isLocalJsonModeAllowed()) {
      return {
        success: false,
        statusCode: 503,
        code: 'DATABASE_UNAVAILABLE',
        error: 'Database authoritative Supabase belum dikonfigurasi pada server.'
      };
    }

    let targetIds: string[] = [];
    if (bridge.isSupabaseMode()) {
      const lookupRes = await findImportWorkOrdersByDateInSupabase(retention.cleanDate);
      if (!lookupRes.success || !lookupRes.data) {
        return {
          success: false,
          statusCode: lookupRes.error?.isUnavailable ? 503 : 500,
          code: lookupRes.error?.code || 'QUERY_FAILED',
          error: sanitizePublicErrorMessage(
            lookupRes.error?.message,
            `Gagal mengambil daftar Work Order tanggal import ${retention.cleanDate} dari Supabase.`
          )
        };
      }
      targetIds = lookupRes.data.map(r => r.id);
    } else if (bridge.isLocalJsonModeAllowed()) {
      targetIds = (bridge.db?.tickets || [])
        .filter((t: any) => matchesTicketImportDate(t, retention.cleanDate))
        .map((t: any) => String(t.id));
    }

    const cleanTargetIds = Array.from(new Set(targetIds.map(id => String(id).trim()).filter(Boolean)));
    if (cleanTargetIds.length === 0) {
      return {
        success: false,
        statusCode: 404,
        code: 'NO_MATCHING_WORK_ORDERS',
        error: `Tidak ditemukan Work Order aktif yang diimpor pada tanggal ${retention.cleanDate}.`
      };
    }

    const fingerprint = buildSoftDeleteFingerprint(
      actor.id,
      'import_purge',
      cleanTargetIds,
      cleanReason,
      retention.cleanDate
    );

    const inFlight = await findActiveOrRecentBulkJob(bridge, {
      jobType: 'import_purge',
      fingerprint,
      onlyActive: true,
      limit: 1
    });
    if (inFlight.length > 0) {
      const full = await loadSoftDeleteOperation(bridge, inFlight[0].id);
      if (full) return { success: true, reused: true, operation: full };
    }

    const chunkSize = Math.max(20, Math.min(100, Number(options?.chunkSize) || DEFAULT_SOFT_DELETE_CHUNK_SIZE));
    const operationId = makeSoftDeleteOperationId(options?.operationId);

    const created = await createBulkOperationJobRecord(bridge, {
      jobId: operationId,
      jobType: 'import_purge',
      fingerprint,
      actor,
      chunkSize,
      params: {
        reason: cleanReason,
        importDate: retention.cleanDate
      },
      summary: {
        stageLabel: `Menyiapkan penghapusan ${cleanTargetIds.length} WO tanggal ${retention.cleanDate}...`,
        auditLogged: false
      },
      items: cleanTargetIds.map(id => ({
        targetId: id,
        inputPayload: { targetId: id, importDate: retention.cleanDate }
      }))
    });

    logBulkOpEvent({
      jobId: operationId,
      jobType: 'import_purge',
      stage: 'job_created',
      total: cleanTargetIds.length,
      actorRole: actor.role
    });

    return {
      success: true,
      reused: false,
      operation: mapBundleToSoftDeleteState(created.job, created.items)
    };
  } catch (err: any) {
    const pErr = err as BulkJobPersistenceError;
    return {
      success: false,
      statusCode: pErr.httpStatus || 500,
      code: pErr.code || 'SOFT_DELETE_START_FAILED',
      error: sanitizePublicErrorMessage(err, 'Gagal menyiapkan operasi hapus batch import.')
    };
  }
}

export async function startBulkSoftDeleteOperation(
  bridge: LocalStoreBridge,
  actor: DeletionActor,
  ticketIds: string[],
  reason: string,
  options?: { operationId?: string; chunkSize?: number }
): Promise<{
  success: boolean;
  reused?: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  operation?: SoftDeleteOperationState;
}> {
  if (actor.role !== 'super_admin') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Akses Ditolak: Hanya Superadmin yang berwenang menghapus data Work Order.'
    };
  }

  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_REASON',
      error: 'Alasan penghapusan massal wajib diisi minimal 5 karakter.'
    };
  }

  const cleanTargetIds = Array.from(
    new Set((ticketIds || []).map(id => String(id || '').trim()).filter(Boolean))
  );
  if (cleanTargetIds.length === 0) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_TARGETS',
      error: 'Daftar ID Work Order yang akan dihapus wajib disertakan.'
    };
  }

  try {
    if (options?.operationId) {
      const existingById = await loadSoftDeleteOperation(bridge, options.operationId);
      if (existingById) {
        return { success: true, reused: true, operation: existingById };
      }
    }

    if (!bridge.isSupabaseMode() && !bridge.isLocalJsonModeAllowed()) {
      return {
        success: false,
        statusCode: 503,
        code: 'DATABASE_UNAVAILABLE',
        error: 'Database authoritative Supabase belum dikonfigurasi pada server.'
      };
    }

    const fingerprint = buildSoftDeleteFingerprint(
      actor.id,
      'bulk_soft_delete',
      cleanTargetIds,
      cleanReason
    );

    const inFlight = await findActiveOrRecentBulkJob(bridge, {
      jobType: 'bulk_soft_delete',
      fingerprint,
      onlyActive: true,
      limit: 1
    });
    if (inFlight.length > 0) {
      const full = await loadSoftDeleteOperation(bridge, inFlight[0].id);
      if (full) return { success: true, reused: true, operation: full };
    }

    const chunkSize = Math.max(20, Math.min(100, Number(options?.chunkSize) || DEFAULT_SOFT_DELETE_CHUNK_SIZE));
    const operationId = makeSoftDeleteOperationId(options?.operationId);

    const created = await createBulkOperationJobRecord(bridge, {
      jobId: operationId,
      jobType: 'bulk_soft_delete',
      fingerprint,
      actor,
      chunkSize,
      params: { reason: cleanReason },
      summary: {
        stageLabel: `Menyiapkan soft delete ${cleanTargetIds.length} Work Order...`,
        auditLogged: false
      },
      items: cleanTargetIds.map(id => ({
        targetId: id,
        inputPayload: { targetId: id }
      }))
    });

    logBulkOpEvent({
      jobId: operationId,
      jobType: 'bulk_soft_delete',
      stage: 'job_created',
      total: cleanTargetIds.length,
      actorRole: actor.role
    });

    return {
      success: true,
      reused: false,
      operation: mapBundleToSoftDeleteState(created.job, created.items)
    };
  } catch (err: any) {
    const pErr = err as BulkJobPersistenceError;
    return {
      success: false,
      statusCode: pErr.httpStatus || 500,
      code: pErr.code || 'SOFT_DELETE_START_FAILED',
      error: sanitizePublicErrorMessage(err, 'Gagal menyiapkan operasi hapus massal Work Order.')
    };
  }
}

export async function stepSoftDeleteOperation(
  bridge: LocalStoreBridge,
  actor: DeletionActor,
  operationId: string,
  _requestedChunkSize?: number
): Promise<{
  success: boolean;
  inProgress?: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  operation?: SoftDeleteOperationState;
}> {
  if (actor.role !== 'super_admin') {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Hanya Superadmin yang dapat mengeksekusi operasi soft delete.'
    };
  }

  const loaded = await loadSoftDeleteOperation(bridge, operationId);
  if (!loaded) {
    return {
      success: false,
      statusCode: 404,
      code: 'OPERATION_NOT_FOUND',
      error: 'Operasi penghapusan tidak ditemukan.'
    };
  }

  if (loaded.status === 'completed' || loaded.status === 'partial' || loaded.nextIndex >= loaded.totalCount) {
    return { success: true, operation: loaded };
  }

  const workerId = makeWorkerLockId('sd');
  const startedMs = Date.now();
  const claimRes = await claimNextBulkOperationBatch(bridge, operationId, workerId, 45);
  if (!claimRes.claimed || !claimRes.batch) {
    const fresh = (await loadSoftDeleteOperation(bridge, operationId)) || loaded;
    return {
      success: true,
      inProgress: Boolean(claimRes.conflict),
      operation: fresh
    };
  }

  const batch = claimRes.batch;
  const claimedItems = claimRes.items;
  const pendingSlice = claimedItems.map(it => it.targetId);
  const itemByTargetId = new Map(claimedItems.map(it => [it.targetId, it]));
  const commitResults: BulkOperationItemCommitInput[] = [];
  const handledIdxSet = new Set<number>();

  const recordItem = (
    targetId: string,
    status: BulkOperationItemCommitInput['status'],
    code?: string,
    message?: string,
    woNumber?: string
  ) => {
    const item = itemByTargetId.get(targetId);
    if (!item || handledIdxSet.has(item.itemIndex)) return;
    handledIdxSet.add(item.itemIndex);
    commitResults.push({
      itemIndex: item.itemIndex,
      status,
      code,
      message,
      woNumber
    });
  };

  if (pendingSlice.length > 0 && bridge.isSupabaseMode()) {
    const batchRes = await softDeleteWorkOrdersBatchInSupabase(
      pendingSlice,
      loaded.reason,
      loaded.actorName
    );

    if (
      batchRes.error &&
      batchRes.succeededIds.length === 0 &&
      batchRes.alreadyDeletedIds.length === 0
    ) {
      const safeMsg = sanitizePublicErrorMessage(
        batchRes.error.message,
        'Gagal menghubungi database Supabase saat memproses batch.'
      );
      for (const it of claimedItems) {
        recordItem(it.targetId, 'failed', batchRes.error.code || 'SOFT_DELETE_STEP_FAILED', safeMsg);
      }
      await commitBulkOperationBatch(
        bridge,
        operationId,
        batch.batchNumber,
        workerId,
        commitResults,
        Math.max(1, Date.now() - startedMs)
      );
      const updatedOp = (await loadSoftDeleteOperation(bridge, operationId)) || loaded;
      return {
        success: false,
        statusCode: batchRes.error.isUnavailable ? 503 : 500,
        code: batchRes.error.code || 'SOFT_DELETE_STEP_FAILED',
        error: safeMsg,
        operation: updatedOp
      };
    }

    for (const id of batchRes.succeededIds) recordItem(id, 'succeeded', 'DELETED');
    for (const id of batchRes.alreadyDeletedIds) recordItem(id, 'skipped', 'ALREADY_DELETED');
    for (const id of batchRes.notFoundIds) recordItem(id, 'skipped', 'NOT_FOUND');
    for (const id of batchRes.protectedIds) {
      recordItem(id, 'failed', 'PROTECTED_RECORD', 'Record WO produksi dilindungi secara mutlak.');
    }
    for (const id of batchRes.lockedIds) {
      recordItem(id, 'failed', 'ACTIVE_IMPORT_IN_PROGRESS', 'Work Order terkait job import yang masih aktif.');
    }
    for (const f of batchRes.failed) {
      recordItem(f.id, 'failed', f.code, sanitizePublicErrorMessage(f.message));
    }

    for (const updatedTicket of batchRes.updatedTickets) {
      if (updatedTicket) {
        bridge.broadcastSupabaseChange('work_orders', 'DELETE', updatedTicket);
      }
    }
  }

  if (pendingSlice.length > 0 && bridge.isLocalJsonModeAllowed()) {
    const nowIso = new Date().toISOString();
    const targetSet = new Set(pendingSlice);
    const ticketsList: any[] = bridge.db?.tickets || [];
    const foundLocal = new Set<string>();

    for (const t of ticketsList) {
      if (!t || (!targetSet.has(String(t.id)) && !targetSet.has(String(t.woNumber || '')))) continue;
      const tId = String(t.id);
      foundLocal.add(tId);
      if (t.woNumber) foundLocal.add(String(t.woNumber));

      if (!bridge.isSupabaseMode()) {
        if (
          PROTECTED_PRODUCTION_WO_IDS.has(tId) ||
          PROTECTED_PRODUCTION_WO_IDS.has(String(t.woNumber || '')) ||
          PROTECTED_WO_NUMBERS.has(String(t.woNumber || '').toUpperCase())
        ) {
          recordItem(tId, 'failed', 'PROTECTED_RECORD', 'Record WO produksi dilindungi secara mutlak.', t.woNumber);
          continue;
        }
        if (t.isDeleted) {
          recordItem(tId, 'skipped', 'ALREADY_DELETED', undefined, t.woNumber);
          continue;
        }
      }

      if (!bridge.isSupabaseMode() || handledIdxSet.has(itemByTargetId.get(tId)?.itemIndex ?? -1)) {
        t.isDeleted = true;
        t.deletedAt = nowIso;
        t.deletedBy = loaded.actorName;
        t.deletionReason = loaded.reason;
        t.updatedAt = nowIso;
        t.updatedBy = loaded.actorName;
        if (!bridge.isSupabaseMode()) {
          recordItem(tId, 'succeeded', 'DELETED', undefined, t.woNumber);
        }
      }
    }

    if (!bridge.isSupabaseMode()) {
      for (const id of pendingSlice) {
        if (!foundLocal.has(id)) {
          recordItem(id, 'skipped', 'NOT_FOUND');
        }
      }
    }
    bridge.saveDatabaseToDisk();
  }

  // Ensure every claimed item has a status commit entry
  for (const it of claimedItems) {
    if (!handledIdxSet.has(it.itemIndex)) {
      recordItem(it.targetId, 'skipped', 'ALREADY_HANDLED');
    }
  }

  const durationMs = Math.max(1, Date.now() - startedMs);
  const committed = await commitBulkOperationBatch(
    bridge,
    operationId,
    batch.batchNumber,
    workerId,
    commitResults,
    durationMs
  );

  const updatedOp = (await loadSoftDeleteOperation(bridge, operationId)) || mapBundleToSoftDeleteState(committed.job, []);

  if (!committed.hasMorePending && !updatedOp.auditLogged) {
    await updateBulkOperationJobMetadata(bridge, operationId, {
      summary: { ...(committed.job.summary || {}), auditLogged: true, stageLabel: updatedOp.stageLabel }
    });
    updatedOp.auditLogged = true;
    await recordDeletionLog(bridge, {
      transactionId: updatedOp.operationId,
      deletionType: 'soft_delete',
      category: 'work_orders',
      sourceTable: 'work_orders',
      recordId:
        updatedOp.mode === 'import_purge'
          ? String(updatedOp.importDate || updatedOp.deletedIds[0] || updatedOp.operationId)
          : updatedOp.deletedIds.slice(0, 10).join(',') || updatedOp.operationId,
      actorUserId: updatedOp.actorUserId,
      actorName: updatedOp.actorName,
      actorRole: updatedOp.actorRole,
      reason: updatedOp.reason,
      relatedCounts: {
        total: updatedOp.totalCount,
        succeeded: updatedOp.succeededCount,
        alreadyDeleted: updatedOp.alreadyDeletedCount,
        protected: updatedOp.protectedCount,
        failed: updatedOp.failedCount
      },
      status: updatedOp.status === 'failed' ? 'failed' : 'success',
      metadata: {
        mode: updatedOp.mode,
        importDate: updatedOp.importDate || null,
        chunkSize: updatedOp.chunkSize
      }
    });
    await bridge.logServerAuditAsync(
      updatedOp.mode === 'import_purge' ? 'Imported Tickets Soft Deleted by Date' : 'Bulk WO Soft Deleted',
      updatedOp.mode === 'import_purge' ? 'import_batch' : 'ticket',
      updatedOp.importDate || `${updatedOp.succeededCount} items`,
      `Super Admin ${updatedOp.actorName} menandai soft delete ${updatedOp.succeededCount} dari ${updatedOp.totalCount} WO (${updatedOp.mode}${updatedOp.importDate ? ` tanggal ${updatedOp.importDate}` : ''}). Alasan: ${updatedOp.reason}`,
      { id: updatedOp.actorUserId, name: updatedOp.actorName, role: updatedOp.actorRole }
    );
  }

  logBulkOpEvent({
    jobId: operationId,
    jobType: committed.job.jobType,
    stage: committed.hasMorePending ? 'batch_committed' : 'job_completed',
    batchNumber: batch.batchNumber,
    durationMs,
    processed: updatedOp.processedCount,
    succeeded: updatedOp.succeededCount,
    failed: updatedOp.failedCount,
    skipped: updatedOp.alreadyDeletedCount,
    total: updatedOp.totalCount,
    actorRole: actor.role
  });

  return { success: true, operation: updatedOp };
}
