import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  openOfflineDb,
  getOfflineTickets,
  addToSyncQueue,
  getPendingSyncQueue,
  updateSyncQueueItem,
  removeSyncQueueItem,
  clearSyncQueue,
  addSyncHistoryRecord,
  getSyncHistory,
  getOfflineSettings,
  saveOfflineSettings,
  exportOfflineDbBackup,
  importOfflineDbBackup,
  getStorageEstimate,
  clearEntireOfflineDb,
  recoverInterruptedSyncQueueItems,
  resetFailedQueueItemsForRetry,
  cleanupStaleTicketCache,
  DEFAULT_OFFLINE_SETTINGS,
  SyncQueueItem,
  SyncHistoryRecord
} from '../services/offlineDb';
import {
  computeSyncBackoffDelayMs,
  deriveUnifiedOfflineSyncState,
  MAX_AUTO_SYNC_RETRIES,
  partitionSyncQueue,
  UnifiedSyncVisualState
} from '../services/offlineSyncEngineHelpers';
import { readCurrentAuthUserId } from '../services/authService';
import {
  AUTH_BROADCAST_CHANNEL_NAME,
  filterOwnedOfflineQueueItems
} from '../utils/sessionIsolation';
import { useToast } from './ToastContext';

export interface AppSyncItemOutcome {
  id: string;
  success: boolean;
  error?: string;
  conflict?: boolean;
  conflictReason?: string;
  permanent?: boolean;
}

export interface AppSyncHandlerResult {
  successCount: number;
  failedCount: number;
  errors: string[];
  outcomes?: AppSyncItemOutcome[];
  serverUnreachable?: boolean;
}

export interface SyncDiagnosticCheck {
  name: string;
  passed: boolean;
  detail: string;
}

interface OfflineSyncContextType {
  isOnline: boolean;
  networkOnline: boolean;
  serverReachable: boolean | null;
  isSimulatedOffline: boolean;
  toggleSimulatedOffline: () => void;
  isSyncing: boolean;
  pendingCount: number;
  activePendingCount: number;
  failedCount: number;
  pendingItems: SyncQueueItem[];
  failedItems: SyncQueueItem[];
  syncHistory: SyncHistoryRecord[];
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  syncVisualState: UnifiedSyncVisualState;
  conflictStrategy: 'local_wins' | 'server_wins' | 'manual';
  setConflictStrategy: (strategy: 'local_wins' | 'server_wins' | 'manual') => Promise<void>;
  autoSyncOnReconnect: boolean;
  setAutoSyncOnReconnect: (enabled: boolean) => Promise<void>;
  syncIntervalMinutes: number;
  storageStats: {
    usageBytes: number;
    quotaBytes: number;
    percentage: number;
    ticketCount: number;
    pendingCount: number;
  };
  isOfflineModalOpen: boolean;
  setIsOfflineModalOpen: (open: boolean) => void;

  enqueueChange: (item: {
    entity: SyncQueueItem['entity'];
    entityId: string;
    action: SyncQueueItem['action'];
    summary: string;
    payload: any;
    idempotencyKey?: string;
    baseUpdatedAt?: string;
    user: { id: string; name: string; role: string };
  }) => Promise<SyncQueueItem>;

  syncNow: (
    trigger?: 'manual' | 'auto_online' | 'periodic'
  ) => Promise<{ success: boolean; syncedCount: number; failedCount: number; message: string }>;
  retryFailed: () => Promise<{ success: boolean; syncedCount: number; failedCount: number; message: string }>;
  retrySingleItem: (id: string) => Promise<{ success: boolean; message: string }>;
  removeQueueItem: (id: string) => Promise<void>;
  clearQueue: () => Promise<void>;
  exportBackup: () => Promise<void>;
  importBackup: (file: File) => Promise<{ success: boolean; message: string }>;
  clearLocalDatabase: () => Promise<void>;
  cleanupStaleCache: () => Promise<number>;
  refreshStorageStats: () => Promise<void>;
  checkServerConnectivity: () => Promise<boolean>;
  runDiagnosticSelfTest: () => Promise<{ ok: boolean; checks: SyncDiagnosticCheck[] }>;

  // Register state updater from AppContext
  registerAppSyncHandler: (
    handler: (
      items: SyncQueueItem[],
      options?: { conflictStrategy: 'local_wins' | 'server_wins' | 'manual' }
    ) => Promise<AppSyncHandlerResult>
  ) => void;
}

const OfflineSyncContext = createContext<OfflineSyncContextType | undefined>(undefined);

export const OfflineSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useToast();
  const [networkOnline, setNetworkOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });
  const [serverReachable, setServerReachable] = useState<boolean | null>(null);
  const [isSimulatedOffline, setIsSimulatedOffline] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [pendingItems, setPendingItems] = useState<SyncQueueItem[]>([]);
  const [syncHistory, setSyncHistory] = useState<SyncHistoryRecord[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [conflictStrategy, setConflictStrategyState] = useState<'local_wins' | 'server_wins' | 'manual'>(
    DEFAULT_OFFLINE_SETTINGS.conflictResolution
  );
  const [autoSyncOnReconnect, setAutoSyncOnReconnectState] = useState<boolean>(true);
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState<number>(
    DEFAULT_OFFLINE_SETTINGS.syncIntervalMinutes
  );
  const [storageStats, setStorageStats] = useState({
    usageBytes: 0,
    quotaBytes: 0,
    percentage: 0,
    ticketCount: 0,
    pendingCount: 0
  });
  const [isOfflineModalOpen, setIsOfflineModalOpen] = useState<boolean>(false);
  const [activeUserId, setActiveUserId] = useState<string | null>(() => readCurrentAuthUserId());
  const activeUserIdRef = useRef<string | null>(activeUserId);
  activeUserIdRef.current = activeUserId;

  // Synchronous mutex lock preventing overlapping sync executions
  const syncInFlightRef = useRef<boolean>(false);

  // App sync handler ref (injected by AppContext)
  const appSyncHandlerRef = useRef<
    ((
      items: SyncQueueItem[],
      options?: { conflictStrategy: 'local_wins' | 'server_wins' | 'manual' }
    ) => Promise<AppSyncHandlerResult>) | null
  >(null);

  const registerAppSyncHandler = useCallback(
    (
      handler: (
        items: SyncQueueItem[],
        options?: { conflictStrategy: 'local_wins' | 'server_wins' | 'manual' }
      ) => Promise<AppSyncHandlerResult>
    ) => {
      appSyncHandlerRef.current = handler;
    },
    []
  );

  // Effective online status (false if browser offline OR simulated offline)
  const isOnline = networkOnline && !isSimulatedOffline;

  // Partition queue into pending vs failed
  const queuePartitions = useMemo(() => partitionSyncQueue(pendingItems as any[]), [pendingItems]);
  const activePendingCount = queuePartitions.allPending.length;
  const failedItems = queuePartitions.failed as SyncQueueItem[];
  const failedCount = failedItems.length;

  const checkServerConnectivity = useCallback(async (): Promise<boolean> => {
    if (!networkOnline || isSimulatedOffline) {
      setServerReachable(false);
      return false;
    }
    if (typeof fetch === 'undefined') {
      setServerReachable(true);
      return true;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const resp = await fetch('/api/system/operational-date', {
        method: 'GET',
        cache: 'no-store',
        signal: controller?.signal
      });
      const ok = Boolean(resp && resp.ok);
      setServerReachable(ok);
      return ok;
    } catch {
      setServerReachable(false);
      return false;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }, [networkOnline, isSimulatedOffline]);

  // Load initial settings and pending items from IndexedDB (strictly scoped to active authenticated user)
  const refreshQueue = useCallback(async () => {
    try {
      const currentUid = readCurrentAuthUserId();
      activeUserIdRef.current = currentUid;
      const allPending = await getPendingSyncQueue();
      const { owned } = filterOwnedOfflineQueueItems(allPending, currentUid);
      setPendingItems(owned);
      const firstErrItem = owned.find(i => i.status === 'failed' && (i.conflictReason || i.lastError || i.error));
      if (firstErrItem) {
        setLastSyncError(firstErrItem.conflictReason || firstErrItem.lastError || firstErrItem.error || null);
      } else if (owned.every(i => i.status !== 'failed')) {
        setLastSyncError(null);
      }
      const hist = await getSyncHistory();
      setSyncHistory(hist);
      const stats = await getStorageEstimate();
      setStorageStats({ ...stats, pendingCount: owned.length });
    } catch (err) {
      console.warn('Error refreshing sync queue from IndexedDB:', err);
    }
  }, []);

  const refreshStorageStats = useCallback(async () => {
    try {
      const stats = await getStorageEstimate();
      setStorageStats(stats);
    } catch (err) {
      console.warn('Error updating storage estimate:', err);
    }
  }, []);

  useEffect(() => {
    async function initDbAndSettings() {
      try {
        await openOfflineDb();
        // Recover any items left in 'syncing' state from abrupt reload/crash
        await recoverInterruptedSyncQueueItems().catch(() => 0);

        const settings = await getOfflineSettings();
        setConflictStrategyState(settings.conflictResolution);
        setAutoSyncOnReconnectState(settings.autoSyncOnReconnect);
        setIsSimulatedOffline(settings.simulateOffline);
        setLastSyncedAt(settings.lastSyncedAt);
        setSyncIntervalMinutes(settings.syncIntervalMinutes || 5);

        await refreshQueue();
        if (typeof navigator === 'undefined' || navigator.onLine) {
          void checkServerConnectivity();
        }
      } catch (e) {
        console.warn('Offline DB init error:', e);
      }
    }
    initDbAndSettings();
  }, [refreshQueue, checkServerConnectivity]);

  // Re-scope offline queue immediately on login, logout, or cross-tab account change
  useEffect(() => {
    const syncAuthIdentity = () => {
      const nextUid = readCurrentAuthUserId();
      if (nextUid !== activeUserIdRef.current) {
        activeUserIdRef.current = nextUid;
        setActiveUserId(nextUid);
        setLastSyncError(null);
      }
      void refreshQueue();
    };

    window.addEventListener('morajaws:auth-changed', syncAuthIdentity);
    window.addEventListener('storage', syncAuthIdentity);
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(AUTH_BROADCAST_CHANNEL_NAME);
        bc.onmessage = () => syncAuthIdentity();
      }
    } catch {}
    return () => {
      window.removeEventListener('morajaws:auth-changed', syncAuthIdentity);
      window.removeEventListener('storage', syncAuthIdentity);
      try {
        bc?.close();
      } catch {}
    };
  }, [refreshQueue]);

  // Network listeners (quiet background tracking without repeated toast spam)
  useEffect(() => {
    const handleOnline = () => {
      setNetworkOnline(true);
      void checkServerConnectivity();
    };

    const handleOffline = () => {
      setNetworkOnline(false);
      setServerReachable(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [checkServerConnectivity]);

  // Execute sync
  const syncNow = useCallback(
    async (
      trigger: 'manual' | 'auto_online' | 'periodic' = 'manual'
    ): Promise<{
      success: boolean;
      syncedCount: number;
      failedCount: number;
      message: string;
    }> => {
      const isBackgroundTrigger = trigger !== 'manual';

      if (!isOnline) {
        const msg = 'Perangkat sedang offline. Perubahan tetap aman di antrean lokal.';
        if (!isBackgroundTrigger) {
          showToast(msg, 'warning');
        }
        return { success: false, syncedCount: 0, failedCount: 0, message: msg };
      }

      if (syncInFlightRef.current) {
        return { success: false, syncedCount: 0, failedCount: 0, message: 'Sinkronisasi sedang berlangsung...' };
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      const startTime = Date.now();

      try {
        // Always check real server reachability before processing queue
        const reachable = await checkServerConnectivity();
        if (!reachable) {
          const msg = 'Koneksi internet terdeteksi, namun server backend tidak dapat dijangkau.';
          setLastSyncError(msg);
          if (!isBackgroundTrigger) {
            showToast(msg, 'warning');
          }
          return { success: false, syncedCount: 0, failedCount: 0, message: msg };
        }

        const capturedSyncUserId = readCurrentAuthUserId();
        if (!capturedSyncUserId) {
          await refreshQueue();
          return { success: false, syncedCount: 0, failedCount: 0, message: 'Tidak ada sesi pengguna aktif untuk menyinkronkan antrean.' };
        }

        const rawQueue = await getPendingSyncQueue();
        const { owned: allQueue } = filterOwnedOfflineQueueItems(rawQueue, capturedSyncUserId);
        const { readyPending } = partitionSyncQueue(allQueue as any[]);
        const itemsToProcess = readyPending as SyncQueueItem[];

        if (itemsToProcess.length === 0) {
          if (!isBackgroundTrigger) {
            const now = new Date().toISOString();
            setLastSyncedAt(now);
            await saveOfflineSettings({
              conflictResolution: conflictStrategy,
              autoSyncOnReconnect,
              simulateOffline: isSimulatedOffline,
              lastSyncedAt: now,
              syncIntervalMinutes
            });

            const failedRemaining = allQueue.filter(i => i.status === 'failed').length;
            if (failedRemaining > 0) {
              const msg = `Terdapat ${failedRemaining} antrean gagal. Gunakan tombol Retry untuk mencoba ulang.`;
              showToast(msg, 'warning');
              await refreshQueue();
              return { success: false, syncedCount: 0, failedCount: failedRemaining, message: msg };
            }

            await addSyncHistoryRecord({
              trigger,
              itemsProcessed: 0,
              successCount: 0,
              failedCount: 0,
              durationMs: Date.now() - startTime,
              status: 'success',
              details: 'Pemeriksaan sinkronisasi: Seluruh data lokal sudah selaras dengan server.'
            });
            showToast('Seluruh data sudah tersinkronisasi dengan server.', 'info');
            await refreshQueue();
          }
          return { success: true, syncedCount: 0, failedCount: 0, message: 'Database sudah tersinkronisasi.' };
        }

        if (!appSyncHandlerRef.current) {
          // CRITICAL DATA INTEGRITY GUARD:
          // Never delete unconfirmed queue items when AppContext sync handler is unavailable.
          const msg = 'Handler sinkronisasi aplikasi belum siap; antrean lokal dipertahankan dengan aman.';
          if (!isBackgroundTrigger) {
            showToast(msg, 'warning');
          }
          return { success: false, syncedCount: 0, failedCount: 0, message: msg };
        }

        // Mark selected items as 'syncing' in IndexedDB before calling handler
        for (const item of itemsToProcess) {
          await updateSyncQueueItem(item.id, { status: 'syncing' });
        }

        const result = await appSyncHandlerRef.current(itemsToProcess, { conflictStrategy });
        // Abort queue mutation if the active user changed/logged out while handler ran
        const postHandlerUid = readCurrentAuthUserId();
        if (!postHandlerUid || postHandlerUid !== capturedSyncUserId) {
          for (const item of itemsToProcess) {
            await updateSyncQueueItem(item.id, { status: 'pending' }).catch(() => {});
          }
          await refreshQueue();
          return {
            success: false,
            syncedCount: 0,
            failedCount: 0,
            message: 'Sesi pengguna berubah saat sinkronisasi berjalan; antrean lama dipertahankan terisolasi.'
          };
        }
        if (result.serverUnreachable) {
          setServerReachable(false);
        } else {
          setServerReachable(true);
        }

        const outcomeById = new Map<string, AppSyncItemOutcome>(
          (result.outcomes || []).map(o => [o.id, o])
        );

        let successCount = 0;
        let failedCount = 0;
        const errors: string[] = [...(result.errors || [])];

        if (outcomeById.size > 0) {
          for (const item of itemsToProcess) {
            const outcome = outcomeById.get(item.id);
            if (!outcome) {
              // Unknown outcome -> keep safely as pending without dropping data
              await updateSyncQueueItem(item.id, {
                status: 'pending',
                nextRetryAt: new Date(Date.now() + computeSyncBackoffDelayMs(item.retryCount)).toISOString()
              });
              continue;
            }
            if (outcome.success) {
              await removeSyncQueueItem(item.id);
              successCount++;
            } else {
              failedCount++;
              const nextRetryCount = (item.retryCount || 0) + 1;
              const isTerminal =
                Boolean(outcome.permanent) ||
                Boolean(outcome.conflict) ||
                nextRetryCount >= MAX_AUTO_SYNC_RETRIES;
              const errMsg = outcome.conflictReason || outcome.error || 'Gagal menyinkronkan perubahan ke server.';
              if (!errors.includes(errMsg)) errors.push(errMsg);

              await updateSyncQueueItem(item.id, {
                status: isTerminal ? 'failed' : 'pending',
                retryCount: nextRetryCount,
                error: errMsg,
                lastError: errMsg,
                conflictDetected: Boolean(outcome.conflict),
                conflictReason: outcome.conflictReason,
                nextRetryAt: isTerminal
                  ? undefined
                  : new Date(Date.now() + computeSyncBackoffDelayMs(nextRetryCount - 1)).toISOString()
              });
            }
          }
        } else {
          // Legacy summary-only handler compatibility
          successCount = result.successCount;
          failedCount = result.failedCount;
          if (failedCount > 0) {
            for (const item of itemsToProcess) {
              const nextRetryCount = (item.retryCount || 0) + 1;
              const isTerminal = nextRetryCount >= MAX_AUTO_SYNC_RETRIES;
              await updateSyncQueueItem(item.id, {
                status: isTerminal ? 'failed' : 'pending',
                retryCount: nextRetryCount,
                error: errors[0] || 'Gagal sinkronisasi item.',
                lastError: errors[0] || 'Gagal sinkronisasi item.',
                nextRetryAt: isTerminal
                  ? undefined
                  : new Date(Date.now() + computeSyncBackoffDelayMs(nextRetryCount - 1)).toISOString()
              });
            }
          }
        }

        const durationMs = Date.now() - startTime;
        const now = new Date().toISOString();
        if (successCount > 0 || failedCount === 0) {
          setLastSyncedAt(now);
        }
        if (failedCount === 0) {
          setLastSyncError(null);
        } else if (errors.length > 0) {
          setLastSyncError(errors[0]);
        }

        await saveOfflineSettings({
          conflictResolution: conflictStrategy,
          autoSyncOnReconnect,
          simulateOffline: isSimulatedOffline,
          lastSyncedAt: successCount > 0 || failedCount === 0 ? now : lastSyncedAt,
          syncIntervalMinutes
        });

        await addSyncHistoryRecord({
          trigger,
          itemsProcessed: itemsToProcess.length,
          successCount,
          failedCount,
          durationMs,
          status: failedCount === 0 ? 'success' : successCount > 0 ? 'partial' : 'failed',
          details:
            failedCount === 0
              ? `Sinkronisasi ${successCount} antrean berhasil.`
              : `Sinkronisasi ${successCount} berhasil, ${failedCount} gagal${errors[0] ? ` (${errors[0]})` : ''}.`
        });

        await refreshQueue();

        if (failedCount === 0) {
          if (!isBackgroundTrigger || successCount > 0) {
            showToast(`Sinkronisasi selesai: ${successCount} perubahan tersimpan ke server.`, 'success');
          }
          return {
            success: true,
            syncedCount: successCount,
            failedCount: 0,
            message: `Berhasil menyinkronkan ${successCount} perubahan.`
          };
        } else {
          if (!isBackgroundTrigger) {
            showToast(
              `Sinkronisasi ${successCount} berhasil, ${failedCount} gagal${errors[0] ? `: ${errors[0]}` : ''}.`,
              'warning'
            );
          }
          return {
            success: false,
            syncedCount: successCount,
            failedCount,
            message: errors[0] || `Sinkronisasi parsial: ${successCount} sukses, ${failedCount} gagal.`
          };
        }
      } catch (err: any) {
        // Reset any items left in 'syncing' state back to 'pending' with backoff
        await recoverInterruptedSyncQueueItems().catch(() => 0);
        const errMsg = err?.message || 'Gagal menjalankan sinkronisasi.';
        setLastSyncError(errMsg);
        if (!isBackgroundTrigger) {
          showToast(errMsg, 'error');
        }
        await refreshQueue();
        return { success: false, syncedCount: 0, failedCount: 1, message: errMsg };
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [
      isOnline,
      checkServerConnectivity,
      conflictStrategy,
      autoSyncOnReconnect,
      isSimulatedOffline,
      syncIntervalMinutes,
      lastSyncedAt,
      showToast,
      refreshQueue
    ]
  );

  // Explicit manual retry for failed items
  const retryFailed = useCallback(async () => {
    const count = await resetFailedQueueItemsForRetry().catch(() => 0);
    if (count === 0) {
      return await syncNow('manual');
    }
    await refreshQueue();
    return await syncNow('manual');
  }, [refreshQueue, syncNow]);

  // Retry a single failed/pending item explicitly
  const retrySingleItem = useCallback(
    async (id: string): Promise<{ success: boolean; message: string }> => {
      await updateSyncQueueItem(id, {
        status: 'pending',
        retryCount: 0,
        nextRetryAt: undefined
      });
      await refreshQueue();
      const res = await syncNow('manual');
      return { success: res.success, message: res.message };
    },
    [refreshQueue, syncNow]
  );

  // Auto-sync ONLY for active 'pending' items (never infinite-looping on 'failed' items)
  // Uses exponential backoff delay when items have nextRetryAt in the future.
  useEffect(() => {
    if (!isOnline || !autoSyncOnReconnect || isSyncing || syncInFlightRef.current) return;
    if (queuePartitions.allPending.length === 0) return;

    const nowMs = Date.now();
    let delayMs = 1200;

    if (queuePartitions.readyPending.length === 0 && queuePartitions.backoffPending.length > 0) {
      const nextEarliest = Math.min(
        ...queuePartitions.backoffPending
          .map(i => (i.nextRetryAt ? Date.parse(i.nextRetryAt) : nowMs + 3000))
          .filter(Number.isFinite)
      );
      delayMs = Math.max(1200, Math.min(60_000, nextEarliest - nowMs));
    }

    const timer = setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void syncNow('auto_online');
    }, delayMs);

    return () => clearTimeout(timer);
  }, [
    isOnline,
    autoSyncOnReconnect,
    isSyncing,
    queuePartitions.allPending.length,
    queuePartitions.readyPending.length,
    queuePartitions.backoffPending,
    syncNow
  ]);

  // Quiet periodic background sync respecting syncIntervalMinutes (visibility-aware)
  useEffect(() => {
    if (!isOnline || !autoSyncOnReconnect || activePendingCount === 0) return;
    const intervalMs = Math.max(1, syncIntervalMinutes) * 60_000;
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!syncInFlightRef.current) {
        void syncNow('periodic');
      }
    }, intervalMs);

    return () => clearInterval(intervalId);
  }, [isOnline, autoSyncOnReconnect, activePendingCount, syncIntervalMinutes, syncNow]);

  // Toggle simulated offline mode (Superadmin Diagnostic Tool)
  const toggleSimulatedOffline = useCallback(async () => {
    const nextState = !isSimulatedOffline;
    setIsSimulatedOffline(nextState);
    if (nextState) {
      setServerReachable(false);
    } else {
      void checkServerConnectivity();
    }
    await saveOfflineSettings({
      conflictResolution: conflictStrategy,
      autoSyncOnReconnect,
      simulateOffline: nextState,
      lastSyncedAt,
      syncIntervalMinutes
    });

    if (nextState) {
      showToast('Mode Simulasi Offline AKTIF. Perubahan akan masuk antrean lokal.', 'warning');
    } else {
      showToast('Mode Simulasi Offline DINONAKTIFKAN.', 'success');
    }
  }, [
    isSimulatedOffline,
    conflictStrategy,
    autoSyncOnReconnect,
    lastSyncedAt,
    syncIntervalMinutes,
    checkServerConnectivity,
    showToast
  ]);

  // Conflict strategy changer
  const setConflictStrategy = useCallback(
    async (strategy: 'local_wins' | 'server_wins' | 'manual') => {
      setConflictStrategyState(strategy);
      await saveOfflineSettings({
        conflictResolution: strategy,
        autoSyncOnReconnect,
        simulateOffline: isSimulatedOffline,
        lastSyncedAt,
        syncIntervalMinutes
      });
      showToast(
        `Strategi resolusi konflik: ${
          strategy === 'local_wins'
            ? 'Prioritas Lokal'
            : strategy === 'server_wins'
            ? 'Prioritas Server (Source of Truth)'
            : 'Konfirmasi Manual'
        }`,
        'info'
      );
    },
    [autoSyncOnReconnect, isSimulatedOffline, lastSyncedAt, syncIntervalMinutes, showToast]
  );

  // Auto-sync on reconnect changer
  const setAutoSyncOnReconnect = useCallback(
    async (enabled: boolean) => {
      setAutoSyncOnReconnectState(enabled);
      await saveOfflineSettings({
        conflictResolution: conflictStrategy,
        autoSyncOnReconnect: enabled,
        simulateOffline: isSimulatedOffline,
        lastSyncedAt,
        syncIntervalMinutes
      });
      showToast(`Auto-sync latar belakang: ${enabled ? 'Diaktifkan' : 'Dinonaktifkan'}`, 'info');
    },
    [conflictStrategy, isSimulatedOffline, lastSyncedAt, syncIntervalMinutes, showToast]
  );

  // Enqueue a mutation
  const enqueueChange = useCallback(
    async (item: {
      entity: SyncQueueItem['entity'];
      entityId: string;
      action: SyncQueueItem['action'];
      summary: string;
      payload: any;
      idempotencyKey?: string;
      baseUpdatedAt?: string;
      user: { id: string; name: string; role: string };
    }): Promise<SyncQueueItem> => {
      const queued = await addToSyncQueue(item);
      await refreshQueue();
      return queued;
    },
    [refreshQueue]
  );

  // Remove a single queue item
  const removeQueueItem = useCallback(
    async (id: string) => {
      await removeSyncQueueItem(id);
      await refreshQueue();
      showToast('Item antrean berhasil dihapus.', 'info');
    },
    [refreshQueue, showToast]
  );

  // Clear queue items owned strictly by the currently authenticated user (never touches other staff queues)
  const clearQueue = useCallback(async () => {
    const currentUid = readCurrentAuthUserId();
    if (!currentUid) {
      await clearSyncQueue();
    } else {
      const all = await getPendingSyncQueue().catch(() => []);
      const { owned } = filterOwnedOfflineQueueItems(all, currentUid);
      for (const item of owned) {
        await removeSyncQueueItem(item.id).catch(() => {});
      }
    }
    setLastSyncError(null);
    await refreshQueue();
    showToast('Antrean sinkronisasi milik sesi aktif telah dikosongkan.', 'info');
  }, [refreshQueue, showToast]);

  // Safe stale cache cleanup (preserves pending tickets)
  const cleanupStaleCache = useCallback(async (): Promise<number> => {
    const removed = await cleanupStaleTicketCache(500, 14);
    await refreshStorageStats();
    showToast(
      removed > 0
        ? `Berhasil membersihkan ${removed} cache WO lama yang sudah tersinkron.`
        : 'Tidak ada cache lama yang perlu dibersihkan.',
      'info'
    );
    return removed;
  }, [refreshStorageStats, showToast]);

  // Diagnostic self-test for Superadmin Sync Center
  const runDiagnosticSelfTest = useCallback(async (): Promise<{
    ok: boolean;
    checks: SyncDiagnosticCheck[];
  }> => {
    const checks: SyncDiagnosticCheck[] = [];

    try {
      await openOfflineDb();
      const cachedTickets = await getOfflineTickets();
      checks.push({
        name: 'IndexedDB Storage Engine',
        passed: true,
        detail: `MoraJaws_OfflineDB siap (${cachedTickets.length} WO ter-cache)`
      });
    } catch (e: any) {
      checks.push({
        name: 'IndexedDB Storage Engine',
        passed: false,
        detail: e?.message || 'IndexedDB gagal dibuka'
      });
    }

    const reachable = await checkServerConnectivity();
    checks.push({
      name: 'Backend API Reachability',
      passed: reachable,
      detail: reachable
        ? 'Endpoint server merespons normal'
        : isSimulatedOffline
        ? 'Mode Simulasi Offline aktif'
        : 'Server tidak terjangkau'
    });

    checks.push({
      name: 'App Sync Handler Registered',
      passed: Boolean(appSyncHandlerRef.current),
      detail: appSyncHandlerRef.current
        ? 'Handler sinkronisasi dua arah aktif'
        : 'Handler sinkronisasi belum terdaftar'
    });

    checks.push({
      name: 'Queue Integrity & Interrupted Recovery',
      passed: queuePartitions.inFlight.length === 0,
      detail:
        queuePartitions.inFlight.length === 0
          ? `${activePendingCount} pending, ${failedCount} failed, 0 orphaned syncing`
          : `${queuePartitions.inFlight.length} item masih berstatus syncing`
    });

    const ok = checks.every(c => c.passed);
    return { ok, checks };
  }, [
    checkServerConnectivity,
    isSimulatedOffline,
    queuePartitions.inFlight.length,
    activePendingCount,
    failedCount
  ]);

  // Export JSON backup
  const exportBackup = useCallback(async () => {
    try {
      const backupJson = await exportOfflineDbBackup();
      const blob = new Blob([backupJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `morajaws_offline_db_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Cadangan database offline berhasil diunduh.', 'success');
    } catch (e: any) {
      showToast('Gagal mengekspor berkas cadangan: ' + e?.message, 'error');
    }
  }, [showToast]);

  // Import JSON backup
  const importBackup = useCallback(
    async (file: File): Promise<{ success: boolean; message: string }> => {
      try {
        const text = await file.text();
        const res = await importOfflineDbBackup(text);
        if (res.success) {
          await refreshQueue();
          showToast(`Berhasil memulihkan ${res.importedTickets} tiket ke database lokal.`, 'success');
          return { success: true, message: `Berhasil memulihkan ${res.importedTickets} tiket.` };
        } else {
          showToast('Gagal memulihkan database: ' + res.error, 'error');
          return { success: false, message: res.error || 'Gagal memulihkan database.' };
        }
      } catch (e: any) {
        showToast('Gagal membaca berkas: ' + e?.message, 'error');
        return { success: false, message: e?.message || 'Gagal membaca berkas.' };
      }
    },
    [refreshQueue, showToast]
  );

  // Clear entire local DB
  const clearLocalDatabase = useCallback(async () => {
    try {
      await clearEntireOfflineDb();
      setLastSyncError(null);
      await refreshQueue();
      showToast('Database lokal berhasil dibersihkan.', 'info');
    } catch (e: any) {
      showToast('Gagal membersihkan database: ' + e?.message, 'error');
    }
  }, [refreshQueue, showToast]);

  const syncVisualState = useMemo(
    () =>
      deriveUnifiedOfflineSyncState({
        isOnline: networkOnline,
        isSimulatedOffline,
        serverReachable,
        isSyncing,
        pendingCount: activePendingCount,
        failedCount,
        lastSyncError,
        lastSyncedAt
      }),
    [
      networkOnline,
      isSimulatedOffline,
      serverReachable,
      isSyncing,
      activePendingCount,
      failedCount,
      lastSyncError,
      lastSyncedAt
    ]
  );

  return (
    <OfflineSyncContext.Provider
      value={{
        isOnline,
        networkOnline,
        serverReachable,
        isSimulatedOffline,
        toggleSimulatedOffline,
        isSyncing,
        pendingCount: pendingItems.length,
        activePendingCount,
        failedCount,
        pendingItems,
        failedItems,
        syncHistory,
        lastSyncedAt,
        lastSyncError,
        syncVisualState,
        conflictStrategy,
        setConflictStrategy,
        autoSyncOnReconnect,
        setAutoSyncOnReconnect,
        syncIntervalMinutes,
        storageStats,
        isOfflineModalOpen,
        setIsOfflineModalOpen,
        enqueueChange,
        syncNow,
        retryFailed,
        retrySingleItem,
        removeQueueItem,
        clearQueue,
        exportBackup,
        importBackup,
        clearLocalDatabase,
        cleanupStaleCache,
        refreshStorageStats,
        checkServerConnectivity,
        runDiagnosticSelfTest,
        registerAppSyncHandler
      }}
    >
      {children}
    </OfflineSyncContext.Provider>
  );
};

export const useOfflineSync = () => {
  const context = useContext(OfflineSyncContext);
  if (!context) {
    throw new Error('useOfflineSync must be used within an OfflineSyncProvider');
  }
  return context;
};
