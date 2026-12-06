import type { Ticket, UserRole } from '../types/index.ts';

export type SyncQueueItemStatus = 'pending' | 'syncing' | 'failed';
export type SyncConflictStrategy = 'server_wins' | 'local_wins' | 'manual';

export interface SyncQueueItemLike {
  id: string;
  entity: string;
  entityId: string;
  action: 'STATUS_CHANGE' | 'REPORT' | 'CHAT' | 'ASSIGN' | 'UPDATE';
  summary: string;
  payload: any;
  createdAt: string;
  user: { id: string; name: string; role: string };
  retryCount: number;
  status: SyncQueueItemStatus;
  lastError?: string;
  idempotencyKey?: string;
  nextRetryAt?: string;
  baseUpdatedAt?: string;
  conflictDetected?: boolean;
  conflictReason?: string;
}

export type UnifiedSyncStatusKey =
  | 'SYNCED'
  | 'SYNCING'
  | 'QUEUED'
  | 'SYNC_ERROR'
  | 'OFFLINE';

export type ConnectivityStateKey =
  | 'online'
  | 'server_unreachable'
  | 'offline'
  | 'simulated_offline';

export interface UnifiedSyncVisualState {
  status: UnifiedSyncStatusKey;
  tone: 'success' | 'info' | 'warning' | 'danger' | 'secondary';
  label: string;
  shortLabel: string;
  detail: string;
  connectivity: ConnectivityStateKey;
  pendingCount: number;
  failedCount: number;
  totalQueuedCount: number;
}

export const MAX_AUTO_SYNC_RETRIES = 3;
export const SYNC_BACKOFF_BASE_MS = 3000;
export const SYNC_BACKOFF_MAX_MS = 60_000;

/**
 * Checks whether a user role is permitted to access the full Offline Sync Center.
 * Strictly Superadmin only (Installer, Leader, and Dispatch must NOT access Sync Center diagnostics/storage tabs).
 */
export function canAccessOfflineSyncCenter(role?: UserRole | string | null): boolean {
  return String(role || '').trim().toLowerCase() === 'super_admin';
}

/**
 * Generates or normalizes a stable idempotency key for an offline mutation
 * so retries never submit duplicate WO progress reports or assignments.
 */
export function ensureMutationIdempotencyKey(params: {
  explicitKey?: string | null;
  action: string;
  entityId: string;
  actorId?: string;
  createdAt?: string;
}): string {
  const existing = String(params.explicitKey || '').trim();
  if (existing) return existing;
  const ts = params.createdAt ? Date.parse(params.createdAt) || Date.now() : Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  const cleanEntity = String(params.entityId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanActor = String(params.actorId || 'sys').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `idemp_${params.action.toLowerCase()}_${cleanEntity}_${cleanActor}_${ts}_${rand}`;
}

/**
 * Computes exponential backoff delay with bounded jitter (3s -> 6s -> 12s ... capped at 60s).
 */
export function computeSyncBackoffDelayMs(
  retryCount: number,
  options?: {
    baseMs?: number;
    maxMs?: number;
    jitterRandom?: () => number;
  }
): number {
  const baseMs = Math.max(500, options?.baseMs ?? SYNC_BACKOFF_BASE_MS);
  const maxMs = Math.max(baseMs, options?.maxMs ?? SYNC_BACKOFF_MAX_MS);
  const safeAttempt = Math.max(0, Math.floor(retryCount));
  const exp = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  const rand = options?.jitterRandom ? options.jitterRandom() : Math.random();
  const clampedRand = Math.min(1, Math.max(0, rand));
  // +- 20% jitter around exponential delay, clamped to [baseMs, maxMs]
  const jitterFactor = 0.8 + clampedRand * 0.4;
  return Math.min(maxMs, Math.max(baseMs, Math.round(exp * jitterFactor)));
}

/**
 * Recovers interrupted 'syncing' items left behind after browser reload/crash.
 * Returns normalized items and how many items were recovered back to 'pending'.
 */
export function recoverInterruptedSyncItems<T extends SyncQueueItemLike>(items: T[]): {
  recoveredItems: T[];
  recoveredCount: number;
} {
  let recoveredCount = 0;
  const recoveredItems = (items || []).map(item => {
    if (item && item.status === 'syncing') {
      recoveredCount++;
      return {
        ...item,
        status: 'pending' as const,
        nextRetryAt: undefined,
        lastError: item.lastError || 'Sinkronisasi terhenti saat halaman dimuat ulang; siap dilanjutkan.'
      };
    }
    return item;
  });
  return { recoveredItems, recoveredCount };
}

/**
 * Partitions queue items cleanly so auto-sync NEVER loops infinitely on failed items
 * or items still inside their exponential backoff window.
 */
export function partitionSyncQueue<T extends SyncQueueItemLike>(
  items: T[],
  nowMs: number = Date.now()
): {
  readyPending: T[];
  backoffPending: T[];
  failed: T[];
  inFlight: T[];
  allPending: T[];
} {
  const readyPending: T[] = [];
  const backoffPending: T[] = [];
  const failed: T[] = [];
  const inFlight: T[] = [];
  const allPending: T[] = [];

  for (const item of items || []) {
    if (!item) continue;
    if (item.status === 'syncing') {
      inFlight.push(item);
    } else if (item.status === 'failed' || item.retryCount >= MAX_AUTO_SYNC_RETRIES) {
      failed.push(item);
    } else {
      allPending.push(item);
      const retryTs = item.nextRetryAt ? Date.parse(item.nextRetryAt) : NaN;
      if (Number.isFinite(retryTs) && retryTs > nowMs) {
        backoffPending.push(item);
      } else {
        readyPending.push(item);
      }
    }
  }

  return { readyPending, backoffPending, failed, inFlight, allPending };
}

/**
 * Derives the 5 exact operational UI states:
 * SYNCED | SYNCING | QUEUED | SYNC_ERROR | OFFLINE
 */
export function deriveUnifiedOfflineSyncState(input: {
  isOnline: boolean;
  isSimulatedOffline?: boolean;
  serverReachable?: boolean | null;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  lastSyncError?: string | null;
  lastSyncedAt?: string | null;
}): UnifiedSyncVisualState {
  const {
    isOnline,
    isSimulatedOffline = false,
    serverReachable = true,
    isSyncing,
    pendingCount,
    failedCount,
    lastSyncError
  } = input;

  const totalQueuedCount = pendingCount + failedCount;
  const connectivity: ConnectivityStateKey = isSimulatedOffline
    ? 'simulated_offline'
    : !isOnline
    ? 'offline'
    : serverReachable === false
    ? 'server_unreachable'
    : 'online';

  if (isSimulatedOffline || !isOnline) {
    return {
      status: 'OFFLINE',
      tone: 'secondary',
      label: isSimulatedOffline ? 'Simulasi Offline' : 'Offline',
      shortLabel: 'OFFLINE',
      detail:
        totalQueuedCount > 0
          ? `Perangkat offline · ${totalQueuedCount} perubahan menunggu koneksi`
          : isSimulatedOffline
          ? 'Mode simulasi offline aktif'
          : 'Tidak ada koneksi internet · Menggunakan data lokal',
      connectivity,
      pendingCount,
      failedCount,
      totalQueuedCount
    };
  }

  if (isSyncing) {
    return {
      status: 'SYNCING',
      tone: 'info',
      label: 'Syncing',
      shortLabel: 'SYNCING',
      detail:
        pendingCount > 0
          ? `Menyinkronkan ${pendingCount} perubahan ke server...`
          : 'Menyelaraskan data dengan server...',
      connectivity,
      pendingCount,
      failedCount,
      totalQueuedCount
    };
  }

  if (failedCount > 0 || serverReachable === false) {
    const detailMsg =
      failedCount > 0
        ? `${failedCount} antrean gagal disinkronkan${lastSyncError ? `: ${lastSyncError}` : ''}`
        : lastSyncError || 'Koneksi internet aktif, namun server tidak dapat dijangkau';
    return {
      status: 'SYNC_ERROR',
      tone: 'danger',
      label: failedCount > 0 ? `Sync Error (${failedCount})` : 'Sync Error',
      shortLabel: 'SYNC ERROR',
      detail: detailMsg,
      connectivity,
      pendingCount,
      failedCount,
      totalQueuedCount
    };
  }

  if (pendingCount > 0) {
    return {
      status: 'QUEUED',
      tone: 'warning',
      label: `Queued (${pendingCount})`,
      shortLabel: 'QUEUED',
      detail: `${pendingCount} perubahan menunggu sinkronisasi latar belakang`,
      connectivity,
      pendingCount,
      failedCount,
      totalQueuedCount
    };
  }

  return {
    status: 'SYNCED',
    tone: 'success',
    label: 'Synced',
    shortLabel: 'SYNCED',
    detail: 'Seluruh data tersinkronisasi dengan server',
    connectivity,
    pendingCount: 0,
    failedCount: 0,
    totalQueuedCount: 0
  };
}

export interface ConflictCheckResult {
  hasConflict: boolean;
  reason?: string;
  code?: string;
}

/**
 * Protects newer Dispatch or Leader server updates from being silently overwritten
 * by stale local/offline mutations when replaying the sync queue.
 */
export function evaluateServerConflictForOfflineMutation(
  serverTicket: Partial<Ticket> | null | undefined,
  item: SyncQueueItemLike,
  conflictStrategy: SyncConflictStrategy = 'server_wins'
): ConflictCheckResult {
  if (!serverTicket) {
    return { hasConflict: false };
  }

  const serverApproval = String(serverTicket.approvalStatus || '').trim().toUpperCase();
  const serverAgentStatus = String(serverTicket.statusWOAgent || '').trim().toUpperCase();

  // 1. Protect closed/approved Dispatch decisions from stale installer offline status/report overwrites
  if (
    item.action !== 'CHAT' &&
    (serverApproval === 'APPROVED' || serverAgentStatus === 'CLOSED')
  ) {
    return {
      hasConflict: true,
      code: 'CONFLICT_ALREADY_APPROVED_OR_CLOSED',
      reason: `WO sudah berstatus ${serverTicket.approvalStatus || serverTicket.statusWOAgent} oleh Dispatch di server.`
    };
  }

  // 2. Protect Leader reassignment: if installer submitted offline change for a WO reassigned to someone else
  if (item.user?.role === 'installer' && item.action !== 'ASSIGN') {
    const actorId = String(item.user.id || '').trim();
    const serverAssignedId = String(serverTicket.installerId || serverTicket.assignedTo || '').trim();
    const serverInstallerName = String(serverTicket.installerName || '').trim().toLowerCase();
    const actorName = String(item.user.name || '').trim().toLowerCase();

    if (actorId && serverAssignedId && actorId !== serverAssignedId) {
      if (!actorName || !serverInstallerName || serverInstallerName !== actorName) {
        return {
          hasConflict: true,
          code: 'CONFLICT_REASSIGNED_BY_LEADER',
          reason: `WO telah dialihkan ke teknisi lain (${serverTicket.installerName || serverAssignedId}) oleh Leader di server.`
        };
      }
    }
  }

  // 3. Timestamp comparison for server_wins when Dispatch/Leader modified the ticket after offline edit started
  const baseIso = item.baseUpdatedAt || item.createdAt;
  const baseTs = baseIso ? Date.parse(baseIso) : NaN;
  const serverTs = serverTicket.updatedAt ? Date.parse(String(serverTicket.updatedAt)) : NaN;

  if (
    (conflictStrategy === 'server_wins' || conflictStrategy === 'manual') &&
    Number.isFinite(baseTs) &&
    Number.isFinite(serverTs) &&
    serverTs > baseTs + 1500
  ) {
    const updatedByLower = String(serverTicket.updatedBy || '').toLowerCase();
    const actorLower = String(item.user?.name || '').toLowerCase();
    if (!actorLower || (updatedByLower && updatedByLower !== actorLower)) {
      return {
        hasConflict: true,
        code: 'CONFLICT_SERVER_NEWER',
        reason: `Data server diperbarui lebih baru oleh ${serverTicket.updatedBy || 'Dispatch/Leader'} pada ${serverTicket.updatedAt}.`
      };
    }
  }

  return { hasConflict: false };
}

/**
 * Checks whether a ticket's photoSlots still contain un-uploaded local-only drafts.
 */
export function getUnuploadedPhotoDraftKeys(ticketOrSlots: any): string[] {
  const slots = Array.isArray(ticketOrSlots)
    ? ticketOrSlots
    : Array.isArray(ticketOrSlots?.technicalReport?.photoSlots)
    ? ticketOrSlots.technicalReport.photoSlots
    : Array.isArray(ticketOrSlots?.photoSlots)
    ? ticketOrSlots.photoSlots
    : [];

  const keys: string[] = [];
  for (const slot of slots) {
    if (!slot || typeof slot !== 'object') continue;
    const status = String(slot.uploadStatus || '').toLowerCase();
    const url = String(slot.url || '');
    const isDataUrl = url.startsWith('data:');
    if (status === 'pending_offline' || status === 'failed' || status === 'uploading' || (isDataUrl && !slot.storagePath)) {
      keys.push(String(slot.slotKey || slot.title || 'photo'));
    }
  }
  return keys;
}

/**
 * Safely selects cached tickets to retain, guaranteeing that unsynced/pending tickets
 * are NEVER evicted during cache compaction or stale cleanup.
 */
export function selectStaleCacheTicketsToKeep<T extends Partial<Ticket> & { id: string }>(
  tickets: T[],
  options?: {
    maxTickets?: number;
    maxAgeDays?: number;
    nowMs?: number;
  }
): { kept: T[]; removedCount: number } {
  const maxTickets = Math.max(10, options?.maxTickets ?? 500);
  const maxAgeDays = Math.max(1, options?.maxAgeDays ?? 14);
  const nowMs = options?.nowMs ?? Date.now();
  const cutoffMs = nowMs - maxAgeDays * 24 * 60 * 60 * 1000;

  const dirty: T[] = [];
  const freshSynced: T[] = [];

  for (const t of tickets || []) {
    if (!t || !t.id) continue;
    const isPending = (t as any)._offlineSyncStatus === 'pending';
    if (isPending) {
      dirty.push(t);
      continue;
    }
    const tsStr = (t as any)._offlineLastModified || t.updatedAt || t.createdAt;
    const ts = tsStr ? Date.parse(String(tsStr)) : NaN;
    if (Number.isFinite(ts) && ts < cutoffMs) {
      continue;
    }
    freshSynced.push(t);
  }

  const remainingSlots = Math.max(0, maxTickets - dirty.length);
  const sortedFresh = [...freshSynced].sort((a, b) => {
    const ta = Date.parse(String(a.updatedAt || a.createdAt || 0)) || 0;
    const tb = Date.parse(String(b.updatedAt || b.createdAt || 0)) || 0;
    return tb - ta;
  });

  const kept = [...dirty, ...sortedFresh.slice(0, remainingSlots)];
  const removedCount = Math.max(0, (tickets?.length || 0) - kept.length);
  return { kept, removedCount };
}
