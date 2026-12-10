import { RealtimeConnectionState, RealtimeStatusInfo } from '../types';

export const GLOBAL_AUTO_SYNC_INTERVAL_MS = 10_000;

export const SYNC_INDICATOR_ALLOWED_TABS = new Set<string>([
  'database_management',
  'data_deletion',
  'data_sync',
  'database_sync',
  'setup',
  'settings',
  'users',
  'management_role',
  'nav_config',
  'ui_builder',
  'system_health',
  'workflows',
  'offline_sync',
  'sound_settings',
  'email_notifications',
  'droplist_management',
  'setting_droplist_status',
  'setting_droplist_reason',
  'setting_droplist_rootcause'
]);

export function isSyncIndicatorAllowedOnTab(activeTab?: string | null): boolean {
  const clean = String(activeTab || '').trim();
  return clean.length > 0 && SYNC_INDICATOR_ALLOWED_TABS.has(clean);
}

export function shouldAdvanceWatermark(
  currentIso: string | null | undefined,
  candidateIso: string | null | undefined
): boolean {
  if (!candidateIso) return false;
  const candidateMs = Date.parse(candidateIso);
  if (!Number.isFinite(candidateMs)) return false;
  if (!currentIso) return true;
  const currentMs = Date.parse(currentIso);
  if (!Number.isFinite(currentMs)) return true;
  return candidateMs >= currentMs;
}

export type SyncDomain =
  | 'work_orders'
  | 'kpi'
  | 'master_data'
  | 'users'
  | 'roles'
  | 'config'
  | 'sla'
  | 'operational_date';

export type GlobalSyncStateKey =
  | 'connected'
  | 'polling'
  | 'syncing'
  | 'reconnecting'
  | 'offline'
  | 'error';

export interface GlobalSyncVisualStatus {
  state: GlobalSyncStateKey;
  label: string;
  shortLabel: string;
  detailLabel: string;
  isLiveSse: boolean;
  isPollingFallback: boolean;
  lastUpdatedWib: string;
  dotClass: string;
  textClass: string;
  pillClass: string;
}

export interface DeriveGlobalSyncStatusInput {
  isOnline: boolean;
  isSimulatedOffline?: boolean;
  syncStatus: 'SAVED' | 'SYNCING' | 'LOADING' | 'OFFLINE' | 'ERROR';
  isRefreshing?: boolean;
  isProgressiveHydrating?: boolean;
  realtimeConnectionState: RealtimeConnectionState;
  realtimeStatusInfo?: Partial<RealtimeStatusInfo> | null;
  lastSyncTime?: string | null;
  lastKpiUpdatedAt?: string | null;
  syncError?: string | null;
}

export function formatWibSyncTime(iso?: string | null, withSeconds = false): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return (
    d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      ...(withSeconds ? { second: '2-digit' } : {}),
      hour12: false,
      timeZone: 'Asia/Jakarta'
    }) + ' WIB'
  );
}

/**
 * Derives a consistent, truthful connection/sync visual status across Header,
 * Dashboards, and Role Portals without overclaiming SSE live status when
 * running on delta polling or fallback polling.
 */
export function deriveGlobalSyncStatus(input: DeriveGlobalSyncStatusInput): GlobalSyncVisualStatus {
  const {
    isOnline,
    isSimulatedOffline = false,
    syncStatus,
    isRefreshing = false,
    isProgressiveHydrating = false,
    realtimeConnectionState,
    realtimeStatusInfo,
    lastSyncTime,
    lastKpiUpdatedAt,
    syncError
  } = input;

  const latestIso = lastKpiUpdatedAt || lastSyncTime || realtimeStatusInfo?.lastEventAt || realtimeStatusInfo?.lastConnectedAt || null;
  const lastUpdatedWib = formatWibSyncTime(latestIso, false);
  const isDeltaPolling = realtimeStatusInfo?.transport === 'delta_polling';
  const attempt = realtimeStatusInfo?.reconnectAttempt || 1;

  if (!isOnline || syncStatus === 'OFFLINE') {
    return {
      state: 'offline',
      label: isSimulatedOffline ? 'Simulasi Offline' : 'Offline',
      shortLabel: 'OFFLINE',
      detailLabel: lastUpdatedWib ? `Offline · Terakhir ${lastUpdatedWib}` : 'Offline · Menggunakan cache lokal',
      isLiveSse: false,
      isPollingFallback: false,
      lastUpdatedWib,
      dotClass: 'bg-[#D45B66] dark:bg-rose-500',
      textClass: 'text-[#9B2C37] dark:text-rose-300',
      pillClass:
        'bg-[#FCE9EB] text-[#9B2C37] dark:bg-rose-500/15 dark:text-rose-300 border border-[#D45B66]/30 dark:border-rose-500/25'
    };
  }

  if (syncStatus === 'ERROR') {
    return {
      state: 'error',
      label: 'Sync Error',
      shortLabel: 'ERROR',
      detailLabel: syncError || 'Gagal menyinkronkan data dari server',
      isLiveSse: false,
      isPollingFallback: false,
      lastUpdatedWib,
      dotClass: 'bg-[#D45B66] dark:bg-rose-500',
      textClass: 'text-[#9B2C37] dark:text-rose-300',
      pillClass:
        'bg-[#FCE9EB] text-[#9B2C37] dark:bg-rose-500/15 dark:text-rose-300 border border-[#D45B66]/30 dark:border-rose-500/25'
    };
  }

  if (isRefreshing || syncStatus === 'SYNCING' || syncStatus === 'LOADING' || isProgressiveHydrating) {
    return {
      state: 'syncing',
      label: 'Syncing...',
      shortLabel: 'SYNCING',
      detailLabel: 'Menyelaraskan data terbaru dari Supabase...',
      isLiveSse: realtimeConnectionState === 'connected' && !isDeltaPolling,
      isPollingFallback: isDeltaPolling,
      lastUpdatedWib,
      dotClass: 'bg-[var(--theme-primary)] dark:bg-[#a855f7] animate-pulse',
      textClass: 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]',
      pillClass:
        'bg-[var(--theme-primary-softer)] text-[var(--theme-primary-deep)] dark:bg-[#7135b5]/15 dark:text-[#DAB9FF] border border-[var(--theme-primary)]/25 dark:border-[#7135b5]/30'
    };
  }

  if (realtimeConnectionState === 'reconnecting' || realtimeConnectionState === 'connecting') {
    return {
      state: 'reconnecting',
      label:
        realtimeConnectionState === 'connecting'
          ? 'Connecting...'
          : isDeltaPolling
          ? `Sync Retry (${attempt})`
          : `Reconnecting (${attempt})`,
      shortLabel: realtimeConnectionState === 'connecting' ? 'CONNECTING' : `RETRY ${attempt}`,
      detailLabel: isDeltaPolling
        ? `Mencoba menyambungkan ulang Delta Sync (#${attempt})`
        : `Menghubungkan ulang stream SSE (#${attempt})`,
      isLiveSse: false,
      isPollingFallback: isDeltaPolling,
      lastUpdatedWib,
      dotClass: 'bg-[#C88735] dark:bg-amber-400 animate-pulse',
      textClass: 'text-[#9D661F] dark:text-amber-300',
      pillClass:
        'bg-[#FFF2D9] text-[#9D661F] dark:bg-amber-500/15 dark:text-amber-300 border border-[#C88735]/30 dark:border-amber-500/25'
    };
  }

  if (realtimeConnectionState === 'connected') {
    if (isDeltaPolling) {
      return {
        state: 'polling',
        label: 'Polling Sync',
        shortLabel: 'POLLING',
        detailLabel: lastUpdatedWib
          ? `Delta Polling adaptif aktif · Sync ${lastUpdatedWib}`
          : 'Delta Polling adaptif aktif',
        isLiveSse: false,
        isPollingFallback: true,
        lastUpdatedWib,
        dotClass: 'bg-[#3E81C6] dark:bg-sky-400 animate-pulse',
        textClass: 'text-[#3E81C6] dark:text-sky-300',
        pillClass:
          'bg-[#E7F1FB] text-[#3E81C6] dark:bg-sky-500/15 dark:text-sky-300 border border-[#3E81C6]/30 dark:border-sky-500/25'
      };
    }

    return {
      state: 'connected',
      label: 'Live SSE',
      shortLabel: 'LIVE',
      detailLabel: lastUpdatedWib
        ? `Realtime SSE aktif · Sync ${lastUpdatedWib}`
        : 'Realtime SSE aktif & terverifikasi',
      isLiveSse: true,
      isPollingFallback: false,
      lastUpdatedWib,
      dotClass: 'bg-[#218A63] dark:bg-emerald-400 animate-pulse',
      textClass: 'text-[#218A63] dark:text-emerald-300',
      pillClass:
        'bg-[#E4F5EC] text-[#218A63] dark:bg-emerald-500/12 dark:text-emerald-300 border border-[#218A63]/25 dark:border-emerald-500/20'
    };
  }

  return {
    state: 'polling',
    label: 'Polling Fallback',
    shortLabel: 'FALLBACK',
    detailLabel: lastUpdatedWib
      ? `SSE terputus — fallback sync aktif (${lastUpdatedWib})`
      : 'SSE terputus — menggunakan polling fallback',
    isLiveSse: false,
    isPollingFallback: true,
    lastUpdatedWib,
    dotClass: 'bg-[#C88735] dark:bg-amber-400',
    textClass: 'text-[#9D661F] dark:text-amber-300',
    pillClass:
      'bg-[#FFF2D9] text-[#9D661F] dark:bg-amber-500/15 dark:text-amber-300 border border-[#C88735]/30 dark:border-amber-500/25'
  };
}

/**
 * Monotonic sequence guard per domain key so out-of-order responses never
 * overwrite newer state after rapid filter changes or burst realtime events.
 */
export class SequenceGuard {
  private seqMap = new Map<string, number>();

  next(key: string): number {
    const nextVal = (this.seqMap.get(key) || 0) + 1;
    this.seqMap.set(key, nextVal);
    return nextVal;
  }

  current(key: string): number {
    return this.seqMap.get(key) || 0;
  }

  isLatest(key: string, seq: number): boolean {
    return this.seqMap.get(key) === seq;
  }

  reset(key?: string): void {
    if (key) {
      this.seqMap.delete(key);
    } else {
      this.seqMap.clear();
    }
  }
}

export interface DebouncedDomainSyncOptions {
  debounceMs?: number;
  onFlush: (domains: Set<SyncDomain>) => void | Promise<void>;
}

/**
 * Coalesces burst realtime/DB change notifications across domains within a single
 * debounce window (default 380ms) to avoid polling storms and redundant fetches.
 */
export class DebouncedDomainSyncCoordinator {
  private debounceMs: number;
  private onFlush: (domains: Set<SyncDomain>) => void | Promise<void>;
  private pendingDomains = new Set<SyncDomain>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(options: DebouncedDomainSyncOptions) {
    this.debounceMs = Math.max(50, options.debounceMs ?? 380);
    this.onFlush = options.onFlush;
  }

  schedule(domains: SyncDomain | SyncDomain[]): void {
    if (this.disposed) return;
    const list = Array.isArray(domains) ? domains : [domains];
    list.forEach(d => this.pendingDomains.add(d));

    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flushNow();
    }, this.debounceMs);
  }

  async flushNow(): Promise<void> {
    if (this.disposed) return;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pendingDomains.size === 0) return;
    const batch = new Set(this.pendingDomains);
    this.pendingDomains.clear();
    await this.onFlush(batch);
  }

  getPendingDomains(): SyncDomain[] {
    return Array.from(this.pendingDomains);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingDomains.clear();
  }
}
