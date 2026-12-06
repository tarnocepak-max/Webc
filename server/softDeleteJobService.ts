import crypto from 'crypto';
import { getSupabaseBackendClient } from './supabaseClient.ts';
import {
  PROTECTED_PRODUCTION_WO_IDS,
  findImportWorkOrdersByDateInSupabase,
  softDeleteWorkOrdersBatchInSupabase
} from './supabaseAdapter.ts';
import {
  type DeletionActor,
  type LocalStoreBridge,
  PROTECTED_WO_NUMBERS,
  recordDeletionLog,
  sanitizeDeletionPayload
} from './centralizedDeletionService.ts';
import { getJakartaDateStringServer } from './woClassificationService.ts';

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
const SOFT_DELETE_OP_PREFIX = 'soft_delete_op:';
const SOFT_DELETE_OP_MUTEX = new Map<string, { startedAt: number; actorId: string }>();
const SOFT_DELETE_OP_HOT_CACHE = new Map<string, SoftDeleteOperationState>();
const SOFT_DELETE_STEP_LOCK_TTL_MS = 60_000;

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

function ensureLocalSoftDeleteCollection(db: any): void {
  if (!db || typeof db !== 'object') return;
  if (!Array.isArray(db.softDeleteOperations)) {
    db.softDeleteOperations = [];
  }
}

function acquireSoftDeleteStepMutex(operationId: string, actorId: string): boolean {
  const cur = SOFT_DELETE_OP_MUTEX.get(operationId);
  if (cur && Date.now() - cur.startedAt < SOFT_DELETE_STEP_LOCK_TTL_MS) {
    return false;
  }
  SOFT_DELETE_OP_MUTEX.set(operationId, { startedAt: Date.now(), actorId });
  return true;
}

function releaseSoftDeleteStepMutex(operationId: string): void {
  SOFT_DELETE_OP_MUTEX.delete(operationId);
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

async function saveSoftDeleteOperation(
  bridge: LocalStoreBridge,
  op: SoftDeleteOperationState
): Promise<void> {
  const snapshot: SoftDeleteOperationState = JSON.parse(JSON.stringify(op));
  SOFT_DELETE_OP_HOT_CACHE.set(op.operationId, snapshot);

  if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalSoftDeleteCollection(bridge.db);
    const list: SoftDeleteOperationState[] = bridge.db.softDeleteOperations;
    const idx = list.findIndex(x => x.operationId === op.operationId);
    if (idx >= 0) list[idx] = snapshot;
    else {
      list.unshift(snapshot);
      if (list.length > 100) list.length = 100;
    }
    bridge.saveDatabaseToDisk();
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        await client.from('app_settings').upsert(
          {
            setting_key: `${SOFT_DELETE_OP_PREFIX}${op.operationId}`,
            setting_value: sanitizeDeletionPayload(snapshot),
            description: `Soft Delete Operation (${op.mode}, ${op.totalCount} records) by ${op.actorName}`,
            updated_by: op.actorName,
            updated_at: op.updatedAt
          },
          { onConflict: 'setting_key' }
        );
      } catch {
        // Hot cache still preserves state in-process when persistence hiccups
      }
    }
  }
}

export async function loadSoftDeleteOperation(
  bridge: LocalStoreBridge,
  operationId: string
): Promise<SoftDeleteOperationState | null> {
  const cleanId = String(operationId || '').trim();
  if (!cleanId) return null;

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data } = await client
          .from('app_settings')
          .select('setting_value')
          .eq('setting_key', `${SOFT_DELETE_OP_PREFIX}${cleanId}`)
          .maybeSingle();
        if (data?.setting_value && typeof data.setting_value === 'object') {
          const loaded = data.setting_value as SoftDeleteOperationState;
          SOFT_DELETE_OP_HOT_CACHE.set(cleanId, loaded);
          return JSON.parse(JSON.stringify(loaded));
        }
      } catch {}
    }
  }

  if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalSoftDeleteCollection(bridge.db);
    const found = (bridge.db.softDeleteOperations || []).find(
      (x: SoftDeleteOperationState) => x.operationId === cleanId
    );
    if (found) return JSON.parse(JSON.stringify(found));
  }

  const cached = SOFT_DELETE_OP_HOT_CACHE.get(cleanId);
  return cached ? JSON.parse(JSON.stringify(cached)) : null;
}

async function findInFlightSoftDeleteByFingerprint(
  bridge: LocalStoreBridge,
  fingerprint: string
): Promise<SoftDeleteOperationState | null> {
  const now = Date.now();
  const MAX_ACTIVE_AGE_MS = 10 * 60_000;

  for (const op of SOFT_DELETE_OP_HOT_CACHE.values()) {
    if (
      op.fingerprint === fingerprint &&
      (op.status === 'preparing' || op.status === 'processing') &&
      now - (Date.parse(op.updatedAt) || 0) < MAX_ACTIVE_AGE_MS
    ) {
      return JSON.parse(JSON.stringify(op));
    }
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data } = await client
          .from('app_settings')
          .select('setting_value')
          .like('setting_key', `${SOFT_DELETE_OP_PREFIX}%`)
          .order('updated_at', { ascending: false })
          .limit(20);
        for (const row of data || []) {
          const op = row?.setting_value as SoftDeleteOperationState | undefined;
          if (
            op &&
            op.fingerprint === fingerprint &&
            (op.status === 'preparing' || op.status === 'processing') &&
            now - (Date.parse(op.updatedAt) || 0) < MAX_ACTIVE_AGE_MS
          ) {
            return op;
          }
        }
      } catch {}
    }
  }

  if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalSoftDeleteCollection(bridge.db);
    const found = (bridge.db.softDeleteOperations || []).find(
      (op: SoftDeleteOperationState) =>
        op.fingerprint === fingerprint &&
        (op.status === 'preparing' || op.status === 'processing') &&
        now - (Date.parse(op.updatedAt) || 0) < MAX_ACTIVE_AGE_MS
    );
    if (found) return JSON.parse(JSON.stringify(found));
  }

  return null;
}

export async function getActiveOrRecentSoftDeleteOperations(
  bridge: LocalStoreBridge,
  actor: DeletionActor
): Promise<SoftDeleteOperationState[]> {
  if (actor.role !== 'super_admin') return [];
  const map = new Map<string, SoftDeleteOperationState>();

  for (const op of SOFT_DELETE_OP_HOT_CACHE.values()) {
    map.set(op.operationId, JSON.parse(JSON.stringify(op)));
  }

  if (bridge.isSupabaseMode()) {
    const client = getSupabaseBackendClient();
    if (client) {
      try {
        const { data } = await client
          .from('app_settings')
          .select('setting_value')
          .like('setting_key', `${SOFT_DELETE_OP_PREFIX}%`)
          .order('updated_at', { ascending: false })
          .limit(15);
        for (const row of data || []) {
          const op = row?.setting_value as SoftDeleteOperationState | undefined;
          if (op?.operationId) map.set(op.operationId, op);
        }
      } catch {}
    }
  } else if (bridge.isLocalJsonModeAllowed()) {
    ensureLocalSoftDeleteCollection(bridge.db);
    for (const op of (bridge.db.softDeleteOperations || []).slice(0, 15)) {
      if (op?.operationId) map.set(op.operationId, JSON.parse(JSON.stringify(op)));
    }
  }

  return Array.from(map.values())
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    .slice(0, 10);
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
        error:
          lookupRes.error?.message ||
          `Gagal mengambil daftar Work Order tanggal import ${retention.cleanDate} dari Supabase.`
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

  const inFlight = await findInFlightSoftDeleteByFingerprint(bridge, fingerprint);
  if (inFlight) {
    return { success: true, reused: true, operation: inFlight };
  }

  const nowIso = new Date().toISOString();
  const chunkSize = Math.max(20, Math.min(100, Number(options?.chunkSize) || DEFAULT_SOFT_DELETE_CHUNK_SIZE));

  const op: SoftDeleteOperationState = {
    operationId: makeSoftDeleteOperationId(options?.operationId),
    fingerprint,
    mode: 'import_purge',
    importDate: retention.cleanDate,
    status: 'preparing',
    stageLabel: `Menyiapkan penghapusan ${cleanTargetIds.length} WO tanggal ${retention.cleanDate}...`,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    reason: cleanReason,
    totalCount: cleanTargetIds.length,
    processedCount: 0,
    succeededCount: 0,
    alreadyDeletedCount: 0,
    protectedCount: 0,
    notFoundCount: 0,
    failedCount: 0,
    chunkSize,
    nextIndex: 0,
    targetIds: cleanTargetIds,
    deletedIds: [],
    alreadyDeletedIds: [],
    failedItems: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: null,
    lastError: null,
    auditLogged: false
  };

  await saveSoftDeleteOperation(bridge, op);
  return { success: true, reused: false, operation: op };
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

  const inFlight = await findInFlightSoftDeleteByFingerprint(bridge, fingerprint);
  if (inFlight) {
    return { success: true, reused: true, operation: inFlight };
  }

  const nowIso = new Date().toISOString();
  const chunkSize = Math.max(20, Math.min(100, Number(options?.chunkSize) || DEFAULT_SOFT_DELETE_CHUNK_SIZE));

  const op: SoftDeleteOperationState = {
    operationId: makeSoftDeleteOperationId(options?.operationId),
    fingerprint,
    mode: 'bulk_soft_delete',
    status: 'preparing',
    stageLabel: `Menyiapkan soft delete ${cleanTargetIds.length} Work Order...`,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    reason: cleanReason,
    totalCount: cleanTargetIds.length,
    processedCount: 0,
    succeededCount: 0,
    alreadyDeletedCount: 0,
    protectedCount: 0,
    notFoundCount: 0,
    failedCount: 0,
    chunkSize,
    nextIndex: 0,
    targetIds: cleanTargetIds,
    deletedIds: [],
    alreadyDeletedIds: [],
    failedItems: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: null,
    lastError: null,
    auditLogged: false
  };

  await saveSoftDeleteOperation(bridge, op);
  return { success: true, reused: false, operation: op };
}

export async function stepSoftDeleteOperation(
  bridge: LocalStoreBridge,
  actor: DeletionActor,
  operationId: string,
  requestedChunkSize?: number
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

  const op = await loadSoftDeleteOperation(bridge, operationId);
  if (!op) {
    return {
      success: false,
      statusCode: 404,
      code: 'OPERATION_NOT_FOUND',
      error: 'Operasi penghapusan tidak ditemukan.'
    };
  }

  if (op.status === 'completed' || op.nextIndex >= op.totalCount) {
    return { success: true, operation: op };
  }

  if (!acquireSoftDeleteStepMutex(op.operationId, actor.id)) {
    return { success: true, inProgress: true, operation: op };
  }

  try {
    const chunkSize = Math.max(
      10,
      Math.min(100, Number(requestedChunkSize || op.chunkSize) || DEFAULT_SOFT_DELETE_CHUNK_SIZE)
    );
    const totalBatches = Math.max(1, Math.ceil(op.totalCount / chunkSize));
    const currentBatchNum = Math.min(totalBatches, Math.floor(op.nextIndex / chunkSize) + 1);
    const chunkEnd = Math.min(op.totalCount, op.nextIndex + chunkSize);
    const rawSlice = op.targetIds.slice(op.nextIndex, chunkEnd);

    op.status = 'processing';
    op.stageLabel = `Menghapus batch ${currentBatchNum}/${totalBatches} (${chunkEnd} dari ${op.totalCount} WO)...`;
    op.updatedAt = new Date().toISOString();
    await saveSoftDeleteOperation(bridge, op);

    const alreadyProcessedSet = new Set<string>([
      ...op.deletedIds,
      ...op.alreadyDeletedIds
    ]);
    const pendingSlice = rawSlice.filter(id => !alreadyProcessedSet.has(id));

    const deletedSet = new Set<string>(op.deletedIds);
    const alreadyDeletedSet = new Set<string>(op.alreadyDeletedIds);
    const failedById = new Map<string, { id: string; woNumber?: string; code: string; error: string }>();
    for (const f of op.failedItems) {
      failedById.set(f.id, f);
    }

    if (pendingSlice.length > 0 && bridge.isSupabaseMode()) {
      const batchRes = await softDeleteWorkOrdersBatchInSupabase(
        pendingSlice,
        op.reason,
        op.actorName
      );

      if (
        batchRes.error &&
        batchRes.succeededIds.length === 0 &&
        batchRes.alreadyDeletedIds.length === 0
      ) {
        op.lastError = batchRes.error.message || 'Gagal menghubungi database Supabase saat memproses batch.';
        op.updatedAt = new Date().toISOString();
        if (!batchRes.error.isUnavailable) {
          op.status = 'failed';
          op.stageLabel = `Gagal pada batch ${currentBatchNum}/${totalBatches}`;
        } else {
          op.stageLabel = `Menunggu retry batch ${currentBatchNum}/${totalBatches} (koneksi terputus)`;
        }
        await saveSoftDeleteOperation(bridge, op);
        return {
          success: false,
          statusCode: batchRes.error.isUnavailable ? 503 : 500,
          code: batchRes.error.code || 'SOFT_DELETE_STEP_FAILED',
          error: op.lastError,
          operation: op
        };
      }

      for (const id of batchRes.succeededIds) {
        deletedSet.add(id);
        failedById.delete(id);
      }
      for (const id of batchRes.alreadyDeletedIds) {
        alreadyDeletedSet.add(id);
        failedById.delete(id);
      }
      for (const id of batchRes.protectedIds) {
        op.protectedCount += 1;
        failedById.set(id, {
          id,
          code: 'PROTECTED_RECORD',
          error: 'Record WO produksi dilindungi secara mutlak.'
        });
      }
      for (const id of batchRes.lockedIds) {
        failedById.set(id, {
          id,
          code: 'ACTIVE_IMPORT_IN_PROGRESS',
          error: 'Work Order terkait job import yang masih aktif.'
        });
      }
      for (const id of batchRes.notFoundIds) {
        op.notFoundCount += 1;
        alreadyDeletedSet.add(id);
      }
      for (const f of batchRes.failed) {
        failedById.set(f.id, {
          id: f.id,
          code: f.code,
          error: f.message
        });
      }

      for (const updatedTicket of batchRes.updatedTickets) {
        if (updatedTicket) {
          bridge.broadcastSupabaseChange('work_orders', 'DELETE', updatedTicket);
        }
      }
    }

    // Mirror / execute on Local JSON store when permitted
    if (pendingSlice.length > 0 && bridge.isLocalJsonModeAllowed()) {
      const nowIso = new Date().toISOString();
      const targetSet = new Set(pendingSlice);
      const ticketsList: any[] = bridge.db?.tickets || [];
      const foundLocal = new Set<string>();

      for (const t of ticketsList) {
        if (!t || (!targetSet.has(String(t.id)) && !targetSet.has(String(t.woNumber || '')))) {
          continue;
        }
        const tId = String(t.id);
        foundLocal.add(tId);
        if (t.woNumber) foundLocal.add(String(t.woNumber));

        if (!bridge.isSupabaseMode()) {
          if (
            PROTECTED_PRODUCTION_WO_IDS.has(tId) ||
            PROTECTED_PRODUCTION_WO_IDS.has(String(t.woNumber || '')) ||
            PROTECTED_WO_NUMBERS.has(String(t.woNumber || '').toUpperCase())
          ) {
            op.protectedCount += 1;
            failedById.set(tId, {
              id: tId,
              woNumber: t.woNumber,
              code: 'PROTECTED_RECORD',
              error: 'Record WO produksi dilindungi secara mutlak.'
            });
            continue;
          }
          if (t.isDeleted) {
            alreadyDeletedSet.add(tId);
            continue;
          }
        }

        if (!bridge.isSupabaseMode() || deletedSet.has(tId)) {
          t.isDeleted = true;
          t.deletedAt = nowIso;
          t.deletedBy = op.actorName;
          t.deletionReason = op.reason;
          t.updatedAt = nowIso;
          t.updatedBy = op.actorName;
          if (!bridge.isSupabaseMode()) {
            deletedSet.add(tId);
          }
        }
      }

      if (!bridge.isSupabaseMode()) {
        for (const id of pendingSlice) {
          if (!foundLocal.has(id) && !deletedSet.has(id) && !alreadyDeletedSet.has(id) && !failedById.has(id)) {
            op.notFoundCount += 1;
            alreadyDeletedSet.add(id);
          }
        }
      }
      bridge.saveDatabaseToDisk();
    }

    op.deletedIds = Array.from(deletedSet);
    op.alreadyDeletedIds = Array.from(alreadyDeletedSet);
    op.failedItems = Array.from(failedById.values());
    op.nextIndex = chunkEnd;
    op.succeededCount = op.deletedIds.length;
    op.alreadyDeletedCount = op.alreadyDeletedIds.length;
    op.failedCount = op.failedItems.length;
    op.processedCount = Math.min(
      op.totalCount,
      op.succeededCount + op.alreadyDeletedCount + op.failedCount
    );
    op.lastError = op.failedItems[0]?.error || null;
    op.updatedAt = new Date().toISOString();

    if (op.nextIndex >= op.totalCount) {
      const anySuccess = op.succeededCount + op.alreadyDeletedCount > 0;
      if (op.failedCount === 0) {
        op.status = 'completed';
        op.stageLabel = `Selesai: ${op.succeededCount} WO berhasil dihapus.`;
      } else if (anySuccess) {
        op.status = 'partial';
        op.stageLabel = `Sebagian berhasil: ${op.succeededCount} dihapus, ${op.failedCount} gagal.`;
      } else {
        op.status = 'failed';
        op.stageLabel = `Gagal menghapus ${op.failedCount} WO.`;
      }
      op.completedAt = new Date().toISOString();

      if (!op.auditLogged) {
        op.auditLogged = true;
        await recordDeletionLog(bridge, {
          transactionId: op.operationId,
          deletionType: 'soft_delete',
          category: 'work_orders',
          sourceTable: 'work_orders',
          recordId:
            op.mode === 'import_purge'
              ? String(op.importDate || op.deletedIds[0] || op.operationId)
              : op.deletedIds.slice(0, 10).join(',') || op.operationId,
          actorUserId: op.actorUserId,
          actorName: op.actorName,
          actorRole: op.actorRole,
          reason: op.reason,
          relatedCounts: {
            total: op.totalCount,
            succeeded: op.succeededCount,
            alreadyDeleted: op.alreadyDeletedCount,
            protected: op.protectedCount,
            failed: op.failedCount
          },
          status: op.status === 'failed' ? 'failed' : 'success',
          metadata: {
            mode: op.mode,
            importDate: op.importDate || null,
            chunkSize
          }
        });
        await bridge.logServerAuditAsync(
          op.mode === 'import_purge' ? 'Imported Tickets Soft Deleted by Date' : 'Bulk WO Soft Deleted',
          op.mode === 'import_purge' ? 'import_batch' : 'ticket',
          op.importDate || `${op.succeededCount} items`,
          `Super Admin ${op.actorName} menandai soft delete ${op.succeededCount} dari ${op.totalCount} WO (${op.mode}${op.importDate ? ` tanggal ${op.importDate}` : ''}). Alasan: ${op.reason}`,
          { id: op.actorUserId, name: op.actorName, role: op.actorRole }
        );
      }
    }

    await saveSoftDeleteOperation(bridge, op);
    return { success: true, operation: op };
  } finally {
    releaseSoftDeleteStepMutex(op.operationId);
  }
}
