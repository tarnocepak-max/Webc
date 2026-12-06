import type {
  PermanentDeleteItemResult,
  PermanentDeleteOperationState,
  PermanentDeleteOperationStatus
} from './deletionManagementService';

export type BackgroundOperationKind = 'permanent_delete' | 'data_loading';

export type BackgroundOperationState =
  | 'idle'
  | 'pending'
  | 'running'
  | 'completed'
  | 'partial_success'
  | 'failed'
  | 'cancelled';

export type DataLoadingStage =
  | 'Menghubungkan ke database'
  | 'Mengambil data'
  | 'Memproses data'
  | 'Menyinkronkan data'
  | 'Memperbarui tampilan'
  | string;

export interface PermanentDeleteMetrics {
  totalCount: number;
  processedCount: number;
  succeededCount: number;
  alreadyDeletedCount: number;
  blockedCount: number;
  failedCount: number;
  needsResume?: boolean;
  recoveredFromTimeout?: boolean;
  reason?: string;
  results: PermanentDeleteItemResult[];
  backendStatus?: PermanentDeleteOperationStatus;
}

export interface DataLoadingMetrics {
  moduleName: string;
  sourceName?: string;
  stage: DataLoadingStage;
  stageHistory: string[];
  loadedCount: number | null;
  totalCount: number | null;
  /** Strictly backend-derived percentage (0..100), or null when total is unknown */
  progressPercent: number | null;
}

export interface BackgroundOperation {
  operationId: string;
  kind: BackgroundOperationKind;
  state: BackgroundOperationState;
  title: string;
  subtitle: string;
  completionMessage?: string;
  errorMessage?: string;
  isIndeterminate: boolean;
  /** Strictly 0..100 when backend provides progress/total, otherwise null (never simulated) */
  progressPercent: number | null;
  isDismissed: boolean;
  isExpanded: boolean;
  isDetailed?: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  deleteMetrics?: PermanentDeleteMetrics;
  loadingMetrics?: DataLoadingMetrics;
}

export const COMPACT_TOAST_DELAY_MS = 3000;
export const AUTO_HIDE_DONE_DELAY_MS = 6500;
export const TOAST_RING_RADIUS = 44;
export const TOAST_RING_CIRCUMFERENCE = 2 * Math.PI * TOAST_RING_RADIUS;

export function computeRingDashOffset(
  progressPercent: number | null | undefined,
  state?: BackgroundOperationState
): number {
  if (state === 'completed') return 0;
  if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)) {
    return TOAST_RING_CIRCUMFERENCE;
  }
  const pct = Math.min(100, Math.max(0, progressPercent));
  return TOAST_RING_CIRCUMFERENCE * (1 - pct / 100);
}

export const PERMANENT_DELETE_TITLE = 'Menghapus data permanen...';
export const PERMANENT_DELETE_SUBTITLE = 'Proses berjalan di latar belakang...';

export const DATA_LOADING_TITLE = 'Memuat data...';
export const DATA_LOADING_SUBTITLE = 'Sedang mengambil dan menyinkronkan data...';

export const COMPLETION_MESSAGES = {
  permanent_delete: {
    completed: 'Penghapusan data berhasil diselesaikan.',
    partial_success: 'Penghapusan selesai dengan beberapa data gagal diproses.',
    failed: 'Penghapusan data gagal. Periksa detail operasi.'
  },
  data_loading: {
    completed: 'Data berhasil dimuat.',
    failed: 'Gagal memuat data. Silakan coba kembali.'
  }
} as const;

export function isTerminalOperationState(state: BackgroundOperationState): boolean {
  return (
    state === 'completed' ||
    state === 'partial_success' ||
    state === 'failed' ||
    state === 'cancelled'
  );
}

export function isActiveOperationState(state: BackgroundOperationState): boolean {
  return state === 'pending' || state === 'running';
}

export function mapPermanentDeleteStatusToOpState(
  status?: PermanentDeleteOperationStatus
): BackgroundOperationState {
  switch (status) {
    case 'preparing':
      return 'pending';
    case 'verifying':
    case 'processing':
      return 'running';
    case 'completed':
      return 'completed';
    case 'partial':
      return 'partial_success';
    case 'failed':
      return 'failed';
    default:
      return 'idle';
  }
}

export function resolvePermanentDeleteCompletionMessage(
  state: BackgroundOperationState
): string | undefined {
  if (state === 'completed') return COMPLETION_MESSAGES.permanent_delete.completed;
  if (state === 'partial_success') return COMPLETION_MESSAGES.permanent_delete.partial_success;
  if (state === 'failed') return COMPLETION_MESSAGES.permanent_delete.failed;
  return undefined;
}

export function resolveDataLoadingCompletionMessage(
  state: BackgroundOperationState
): string | undefined {
  if (state === 'completed') return COMPLETION_MESSAGES.data_loading.completed;
  if (state === 'failed') return COMPLETION_MESSAGES.data_loading.failed;
  return undefined;
}

export function formatProcessedCountText(processedCount: number, totalCount: number): string {
  const safeProcessed = Math.max(0, Math.floor(Number(processedCount) || 0));
  const safeTotal = Math.max(0, Math.floor(Number(totalCount) || 0));
  return `${safeProcessed} dari ${safeTotal} data diproses`;
}

export function computeBackendProgressPercent(
  processedOrLoaded: number | null | undefined,
  total: number | null | undefined,
  explicitPercent?: number | null
): number | null {
  if (typeof explicitPercent === 'number' && Number.isFinite(explicitPercent)) {
    return Math.min(100, Math.max(0, Math.round(explicitPercent)));
  }
  if (
    typeof total === 'number' &&
    Number.isFinite(total) &&
    total > 0 &&
    typeof processedOrLoaded === 'number' &&
    Number.isFinite(processedOrLoaded) &&
    processedOrLoaded >= 0
  ) {
    return Math.min(100, Math.max(0, Math.round((processedOrLoaded / total) * 100)));
  }
  return null;
}

export function createPendingPermanentDeleteOperation(params: {
  operationId: string;
  totalCount: number;
  reason?: string;
  now?: string;
}): BackgroundOperation {
  const now = params.now || new Date().toISOString();
  const totalCount = Math.max(0, Math.floor(Number(params.totalCount) || 0));
  const progressPercent = totalCount > 0 ? 0 : null;
  return {
    operationId: params.operationId,
    kind: 'permanent_delete',
    state: 'pending',
    title: PERMANENT_DELETE_TITLE,
    subtitle: PERMANENT_DELETE_SUBTITLE,
    isIndeterminate: progressPercent === null,
    progressPercent,
    isDismissed: false,
    isExpanded: true,
    isDetailed: false,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    deleteMetrics: {
      totalCount,
      processedCount: 0,
      succeededCount: 0,
      alreadyDeletedCount: 0,
      blockedCount: 0,
      failedCount: 0,
      needsResume: false,
      recoveredFromTimeout: false,
      reason: params.reason,
      results: [],
      backendStatus: 'preparing'
    }
  };
}

export function buildOperationFromPermanentDeleteState(
  op: PermanentDeleteOperationState,
  prev?: BackgroundOperation,
  extras?: {
    needsResume?: boolean;
    recoveredFromTimeout?: boolean;
    errorMessage?: string;
  }
): BackgroundOperation {
  const now = new Date().toISOString();
  const mappedState = mapPermanentDeleteStatusToOpState(op.status);
  const totalCount = Math.max(0, Number(op.totalCount) || 0);
  const processedCount = Math.max(
    0,
    totalCount > 0 ? Math.min(totalCount, Number(op.processedCount) || 0) : Number(op.processedCount) || 0
  );
  const progressPercent = computeBackendProgressPercent(processedCount, totalCount);
  const isTerminal = isTerminalOperationState(mappedState);
  const completionMessage = resolvePermanentDeleteCompletionMessage(mappedState);
  const transitionedToAttention =
    (mappedState === 'partial_success' || mappedState === 'failed') &&
    prev?.state !== mappedState;

  return {
    operationId: op.operationId,
    kind: 'permanent_delete',
    state: mappedState,
    title: isTerminal && completionMessage ? completionMessage : PERMANENT_DELETE_TITLE,
    subtitle: isTerminal ? formatProcessedCountText(processedCount, totalCount) : PERMANENT_DELETE_SUBTITLE,
    completionMessage,
    errorMessage:
      extras?.errorMessage !== undefined
        ? extras.errorMessage
        : op.lastError || prev?.errorMessage || undefined,
    isIndeterminate: progressPercent === null,
    progressPercent,
    isDismissed: transitionedToAttention ? false : (prev?.isDismissed ?? false),
    isExpanded: transitionedToAttention ? true : (prev?.isExpanded ?? true),
    isDetailed: transitionedToAttention ? true : (prev?.isDetailed ?? false),
    createdAt: op.createdAt || prev?.createdAt || now,
    updatedAt: op.updatedAt || now,
    completedAt: op.completedAt || (isTerminal ? now : null),
    deleteMetrics: {
      totalCount,
      processedCount,
      succeededCount: Math.max(0, Number(op.succeededCount) || 0),
      alreadyDeletedCount: Math.max(0, Number(op.alreadyDeletedCount) || 0),
      blockedCount: Math.max(0, Number(op.blockedCount) || 0),
      failedCount: Math.max(0, Number(op.failedCount) || 0),
      needsResume: extras?.needsResume ?? prev?.deleteMetrics?.needsResume ?? false,
      recoveredFromTimeout:
        extras?.recoveredFromTimeout ?? prev?.deleteMetrics?.recoveredFromTimeout ?? false,
      reason: op.reason || prev?.deleteMetrics?.reason,
      results: Array.isArray(op.results) ? op.results : prev?.deleteMetrics?.results || [],
      backendStatus: op.status
    }
  };
}

export function createDataLoadingOperation(params: {
  operationId: string;
  moduleName: string;
  sourceName?: string;
  stage?: DataLoadingStage;
  loadedCount?: number | null;
  totalCount?: number | null;
  progressPercent?: number | null;
  state?: 'pending' | 'running';
  now?: string;
}): BackgroundOperation {
  const now = params.now || new Date().toISOString();
  const stage = params.stage || 'Menghubungkan ke database';
  const loadedCount =
    typeof params.loadedCount === 'number' && Number.isFinite(params.loadedCount)
      ? Math.max(0, Math.floor(params.loadedCount))
      : null;
  const totalCount =
    typeof params.totalCount === 'number' && Number.isFinite(params.totalCount) && params.totalCount >= 0
      ? Math.floor(params.totalCount)
      : null;
  const progressPercent = computeBackendProgressPercent(
    loadedCount,
    totalCount,
    params.progressPercent
  );

  return {
    operationId: params.operationId,
    kind: 'data_loading',
    state: params.state || 'running',
    title: DATA_LOADING_TITLE,
    subtitle: DATA_LOADING_SUBTITLE,
    isIndeterminate: progressPercent === null,
    progressPercent,
    isDismissed: false,
    isExpanded: true,
    isDetailed: false,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    loadingMetrics: {
      moduleName: params.moduleName,
      sourceName: params.sourceName,
      stage,
      stageHistory: [stage],
      loadedCount,
      totalCount,
      progressPercent
    }
  };
}

export function updateDataLoadingOperation(
  prev: BackgroundOperation,
  patch: {
    moduleName?: string;
    sourceName?: string;
    stage?: DataLoadingStage;
    loadedCount?: number | null;
    totalCount?: number | null;
    progressPercent?: number | null;
    state?: BackgroundOperationState;
  },
  now: string = new Date().toISOString()
): BackgroundOperation {
  if (prev.kind !== 'data_loading') return prev;
  const prevMetrics = prev.loadingMetrics || {
    moduleName: 'Data Sistem',
    stage: 'Menghubungkan ke database',
    stageHistory: [],
    loadedCount: null,
    totalCount: null,
    progressPercent: null
  };

  const nextStage = patch.stage !== undefined ? patch.stage : prevMetrics.stage;
  const nextHistory =
    nextStage && prevMetrics.stageHistory[prevMetrics.stageHistory.length - 1] !== nextStage
      ? [...prevMetrics.stageHistory, nextStage]
      : prevMetrics.stageHistory;

  const nextLoaded =
    patch.loadedCount !== undefined
      ? patch.loadedCount !== null && Number.isFinite(patch.loadedCount)
        ? Math.max(0, Math.floor(patch.loadedCount))
        : null
      : prevMetrics.loadedCount;

  const nextTotal =
    patch.totalCount !== undefined
      ? patch.totalCount !== null && Number.isFinite(patch.totalCount) && patch.totalCount >= 0
        ? Math.floor(patch.totalCount)
        : null
      : prevMetrics.totalCount;

  const nextPercent =
    patch.progressPercent !== undefined
      ? computeBackendProgressPercent(nextLoaded, nextTotal, patch.progressPercent)
      : computeBackendProgressPercent(nextLoaded, nextTotal, null);

  return {
    ...prev,
    state: patch.state || prev.state,
    isIndeterminate: nextPercent === null,
    progressPercent: nextPercent,
    updatedAt: now,
    loadingMetrics: {
      moduleName: patch.moduleName ?? prevMetrics.moduleName,
      sourceName: patch.sourceName ?? prevMetrics.sourceName,
      stage: nextStage,
      stageHistory: nextHistory,
      loadedCount: nextLoaded,
      totalCount: nextTotal,
      progressPercent: nextPercent
    }
  };
}

export function completeDataLoadingOperation(
  prev: BackgroundOperation,
  patch?: {
    loadedCount?: number | null;
    totalCount?: number | null;
    stage?: DataLoadingStage;
  },
  now: string = new Date().toISOString()
): BackgroundOperation {
  const updated = updateDataLoadingOperation(
    prev,
    {
      stage: patch?.stage || 'Memperbarui tampilan',
      loadedCount: patch?.loadedCount,
      totalCount: patch?.totalCount
    },
    now
  );
  const metrics = updated.loadingMetrics!;
  const hasKnownTotal = typeof metrics.totalCount === 'number' && metrics.totalCount > 0;
  const completionMessage = COMPLETION_MESSAGES.data_loading.completed;

  return {
    ...updated,
    state: 'completed',
    title: completionMessage,
    subtitle:
      metrics.loadedCount !== null
        ? `${metrics.moduleName} · ${metrics.loadedCount.toLocaleString('id-ID')} data dimuat`
        : metrics.moduleName,
    completionMessage,
    isIndeterminate: false,
    progressPercent: hasKnownTotal ? 100 : updated.progressPercent,
    updatedAt: now,
    completedAt: now,
    loadingMetrics: {
      ...metrics,
      progressPercent: hasKnownTotal ? 100 : metrics.progressPercent
    }
  };
}

export function failDataLoadingOperation(
  prev: BackgroundOperation,
  errorMessage?: string,
  now: string = new Date().toISOString()
): BackgroundOperation {
  const completionMessage = COMPLETION_MESSAGES.data_loading.failed;
  const metrics = prev.loadingMetrics;
  return {
    ...prev,
    state: 'failed',
    title: completionMessage,
    subtitle: errorMessage || metrics?.moduleName || DATA_LOADING_SUBTITLE,
    completionMessage,
    errorMessage: errorMessage || completionMessage,
    isIndeterminate: false,
    isDismissed: false,
    isExpanded: true,
    isDetailed: true,
    updatedAt: now,
    completedAt: now
  };
}

export function upsertBackgroundOperation(
  prevList: readonly BackgroundOperation[],
  nextOp: BackgroundOperation,
  maxRetained = 15
): BackgroundOperation[] {
  const idx = prevList.findIndex(op => op.operationId === nextOp.operationId);
  if (idx >= 0) {
    const next = [...prevList];
    next[idx] = nextOp;
    return next;
  }
  const combined = [...prevList, nextOp];
  if (combined.length <= maxRetained) return combined;
  // Prune oldest terminal operations first while keeping all active operations
  const active = combined.filter(op => isActiveOperationState(op.state));
  const terminal = combined
    .filter(op => !isActiveOperationState(op.state))
    .slice(-Math.max(1, maxRetained - active.length));
  return [...terminal, ...active];
}

export function getVisibleBackgroundOperations(
  operations: readonly BackgroundOperation[]
): BackgroundOperation[] {
  return operations.filter(op => !op.isDismissed && op.state !== 'idle');
}

function getOperationPriorityScore(op: BackgroundOperation): number {
  if (op.kind === 'permanent_delete' && isActiveOperationState(op.state)) return 100;
  if (op.kind === 'data_loading' && isActiveOperationState(op.state)) return 80;
  if (op.state === 'failed' || op.state === 'partial_success') return 60;
  if (op.state === 'completed') return 40;
  return 20;
}

export function selectDisplayedOperation(
  operations: readonly BackgroundOperation[],
  preferredOperationId?: string | null
): BackgroundOperation | null {
  const visible = getVisibleBackgroundOperations(operations);
  if (visible.length === 0) return null;
  if (preferredOperationId) {
    const preferred = visible.find(op => op.operationId === preferredOperationId);
    if (preferred) return preferred;
  }
  const sorted = [...visible].sort((a, b) => {
    const diff = getOperationPriorityScore(b) - getOperationPriorityScore(a);
    if (diff !== 0) return diff;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
  return sorted[0];
}

export function getOperationStatusLabel(state: BackgroundOperationState): string {
  switch (state) {
    case 'idle':
      return 'Idle';
    case 'pending':
      return 'Menunggu';
    case 'running':
      return 'Berjalan';
    case 'completed':
      return 'Selesai';
    case 'partial_success':
      return 'Sebagian Berhasil';
    case 'failed':
      return 'Gagal';
    case 'cancelled':
      return 'Dibatalkan';
  }
}

export function createLoadingOperationId(prefix = 'op_load'): string {
  const rnd =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rnd}`;
}
