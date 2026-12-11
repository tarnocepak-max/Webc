import React, { createContext, useContext, useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { ErrorDetails, logSystemError } from '../services/errorSystem';
import { GlobalErrorAlert } from '../components/common/GlobalErrorAlert';
import { GlobalLoadingAnimation } from '../components/common/GlobalLoadingAnimation';
import {
  GlobalRefreshAnimation,
  type RefreshDisplayMode
} from '../components/common/GlobalRefreshAnimation';
import { FloatingLoadingIndicator } from '../components/common/FloatingLoadingIndicator';
import { BackgroundOperationDetailModal } from '../components/common/BackgroundOperationDetailModal';
import {
  AUTO_HIDE_DONE_DELAY_MS,
  BackgroundOperation,
  COMPACT_TOAST_DELAY_MS,
  DataLoadingStage,
  buildOperationFromPermanentDeleteState,
  completeDataLoadingOperation as completeDataLoadingOpHelper,
  createDataLoadingOperation as createDataLoadingOpHelper,
  createLoadingOperationId,
  createPendingPermanentDeleteOperation,
  failDataLoadingOperation as failDataLoadingOpHelper,
  getVisibleBackgroundOperations,
  isTerminalOperationState,
  resolvePermanentDeleteCompletionMessage,
  selectDisplayedOperation,
  updateDataLoadingOperation as updateDataLoadingOpHelper,
  upsertBackgroundOperation
} from '../services/backgroundOperationsService';
import {
  DeletionCategory,
  DeletionSubEntity,
  PermanentDeleteOperationState,
  clearSavedPermanentDeleteOpId,
  createClientOperationId,
  executeCentralizedPermanentDeleteBatch,
  fetchActivePermanentDeleteOperations,
  fetchPermanentDeleteOperationStatus,
  loadSavedPermanentDeleteOpId,
  resumeOrExecutePermanentDeleteOperation
} from '../services/deletionManagementService';

export interface LoadingConfig {
  title?: string;
  subtitle?: string;
  fullScreen?: boolean;
  progressPercent?: number;
  statusMessage?: string;
}

export interface RefreshOptions {
  mode?: RefreshDisplayMode;
  steps?: string[];
  stayOpen?: boolean;
}

export interface FloatingLoadingEntry {
  key: string;
  label: string;
  count: number;
  startedAt: number;
  subLabel?: string;
}

export interface GlobalPermanentDeleteStartPayload {
  targets: Array<{
    category: DeletionCategory;
    recordId: string;
    subEntity?: DeletionSubEntity;
    woNumber?: string;
    label?: string;
  }>;
  confirmText: string;
  reason: string;
  operationId?: string;
}

export interface GlobalPermanentDeleteRunResult {
  success: boolean;
  operationId: string;
  operation?: PermanentDeleteOperationState;
  recoveredFromTimeout?: boolean;
  needsResume?: boolean;
  error?: string;
  code?: string;
}

export interface MoraJawsGlobalApi {
  loading: {
    show: (config?: LoadingConfig | string) => void;
    finish: () => void;
    hide: () => void;
    setProgress: (percent?: number) => void;
    setStatus: (message?: string) => void;
  };
  refresh: {
    show: (mode?: RefreshDisplayMode, message?: string, subMessage?: string) => void;
    hide: () => void;
  };
  floating: {
    show: (label?: string, subLabel?: string) => void;
    setProgress: (progress: number) => void;
    done: () => void;
    hide: () => void;
  };
}

declare global {
  interface Window {
    MoraJaws?: MoraJawsGlobalApi;
  }
}

const FLOATING_LEGACY_OP_KEY = '__operational_loading__';
const FLOATING_MANUAL_KEY = '__manual_floating__';
const DATA_LOADING_AUTO_HIDE_MS = AUTO_HIDE_DONE_DELAY_MS;

/**
 * Pure helper: increments or creates a ref-counted floating loading entry.
 */
export function upsertFloatingAction(
  prev: readonly FloatingLoadingEntry[],
  key: string,
  label: string,
  now: number = Date.now(),
  subLabel?: string
): FloatingLoadingEntry[] {
  const cleanKey = String(key || 'default').trim() || 'default';
  const cleanLabel = String(label || 'Memproses data...').trim() || 'Memproses data...';
  const existingIdx = prev.findIndex(item => item.key === cleanKey);
  if (existingIdx === -1) {
    return [
      ...prev,
      { key: cleanKey, label: cleanLabel, subLabel, count: 1, startedAt: now }
    ];
  }
  const next = [...prev];
  const current = next[existingIdx];
  next[existingIdx] = {
    ...current,
    label: cleanLabel,
    subLabel: subLabel !== undefined ? subLabel : current.subLabel,
    count: current.count + 1
  };
  return next;
}

/**
 * Pure helper: decrements ref-count (or removes entry when count reaches 0).
 */
export function removeFloatingActionByKey(
  prev: readonly FloatingLoadingEntry[],
  key: string
): FloatingLoadingEntry[] {
  const cleanKey = String(key || 'default').trim() || 'default';
  const existingIdx = prev.findIndex(item => item.key === cleanKey);
  if (existingIdx === -1) return [...prev];
  const current = prev[existingIdx];
  if (current.count > 1) {
    const next = [...prev];
    next[existingIdx] = { ...current, count: current.count - 1 };
    return next;
  }
  return prev.filter(item => item.key !== cleanKey);
}

/**
 * Pure helper: returns the latest active floating action to render cleanly.
 */
export function resolveActiveFloatingAction(
  entries: readonly FloatingLoadingEntry[]
): FloatingLoadingEntry | null {
  if (!entries || entries.length === 0) return null;
  return entries[entries.length - 1];
}

/**
 * Pure helper: decides safe floating loading placement so it never overlaps
 * Bottom Navigation, open soft keyboard, top-right Toasts, or bottom-right GPS widget.
 */
export function computeFloatingLoadingPlacement(params: {
  isBottomNavHidden: boolean;
  isKeyboardOpen: boolean;
  isCompactViewport: boolean;
}): 'top-center' | 'bottom-above-nav' | 'bottom-edge' {
  if (params.isKeyboardOpen && params.isCompactViewport) return 'top-center';
  if (!params.isBottomNavHidden && params.isCompactViewport) return 'bottom-above-nav';
  return 'bottom-edge';
}

interface AnimationContextType {
  // Global Error Alert Modal
  showGlobalError: (details: ErrorDetails) => void;
  closeGlobalError: () => void;
  activeError: ErrorDetails | null;

  // Global Loading System (Hero Space Loader)
  isLoading: boolean;
  isFinishingLoading: boolean;
  loadingConfig: LoadingConfig;
  startLoading: (config?: LoadingConfig | string) => void;
  stopLoading: (options?: { immediate?: boolean }) => void;
  setLoadingProgress: (percent?: number) => void;
  setLoadingStatus: (message?: string) => void;

  // Global Refresh Animation (Overlay + Top Banner Space Loader)
  isRefreshing: boolean;
  refreshMode: RefreshDisplayMode;
  refreshDone: boolean;
  refreshMessage: { message: string; subMessage: string; steps?: string[] };
  triggerRefresh: (
    action?: () => Promise<void> | void,
    message?: string,
    subMessage?: string,
    options?: RefreshOptions
  ) => Promise<void>;
  dismissRefresh: () => void;

  // Compact Floating Loading Indicator (Interactive Toast, Ref-Counted + Progress + Retry)
  floatingActions: FloatingLoadingEntry[];
  activeFloatingAction: FloatingLoadingEntry | null;
  startFloatingLoading: (
    key: string,
    label: string,
    subLabel?: string,
    options?: { progress?: number; onRetry?: () => void }
  ) => () => void;
  stopFloatingLoading: (key: string) => void;
  failFloatingLoading: (key: string, errorMessage?: string, onRetry?: () => void) => void;
  setFloatingProgress: (progress: number) => void;
  markFloatingDone: () => void;
  hideFloatingLoading: () => void;
  withFloatingLoading: <T>(
    key: string,
    label: string,
    task: () => Promise<T>,
    subLabel?: string
  ) => Promise<T>;

  // Centralized Persistent Background Operations (Permanent Delete & Data Loading)
  backgroundOperations: BackgroundOperation[];
  activeBackgroundOperation: BackgroundOperation | null;
  selectBackgroundOperation: (operationId: string) => void;
  toggleOperationExpanded: (operationId: string) => void;
  collapseOperationToast: (operationId: string) => void;
  dismissOperationToast: (operationId: string) => void;
  removeBackgroundOperation: (operationId: string) => void;
  retryOperation: (operationId: string) => void;
  openOperationDetails: (operationId?: string) => void;
  closeOperationDetails: () => void;

  // Data Loading Operation Tracking
  startDataLoadingOperation: (params: {
    operationId?: string;
    moduleName: string;
    sourceName?: string;
    stage?: DataLoadingStage;
    loadedCount?: number | null;
    totalCount?: number | null;
    progressPercent?: number | null;
    onRetry?: () => void;
  }) => string;
  updateDataLoadingOperationProgress: (
    operationId: string,
    patch: {
      moduleName?: string;
      sourceName?: string;
      stage?: DataLoadingStage;
      loadedCount?: number | null;
      totalCount?: number | null;
      progressPercent?: number | null;
    }
  ) => void;
  completeDataLoadingOperation: (
    operationId: string,
    patch?: {
      loadedCount?: number | null;
      totalCount?: number | null;
      stage?: DataLoadingStage;
    }
  ) => void;
  failDataLoadingOperation: (operationId: string, errorMessage?: string) => void;
  cancelDataLoadingOperation: (operationId: string, reason?: string) => void;

  // Global Permanent Deletion Runner & Refresh Recovery
  startGlobalPermanentDelete: (
    payload: GlobalPermanentDeleteStartPayload
  ) => Promise<GlobalPermanentDeleteRunResult>;
  resumeGlobalPermanentDelete: (
    operationId: string,
    existingOperation?: PermanentDeleteOperationState
  ) => Promise<GlobalPermanentDeleteRunResult>;
  recoverActivePermanentDeleteOperations: (options?: {
    userId?: string;
    role?: string;
  }) => Promise<PermanentDeleteOperationState | null>;
}

export const AnimationContext = createContext<AnimationContextType | undefined>(undefined);

export const AnimationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Error state
  const [activeError, setActiveError] = useState<ErrorDetails | null>(null);

  // Global Loading state (Hero mode)
  const [isLoading, setIsLoading] = useState(false);
  const [isFinishingLoading, setIsFinishingLoading] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState<LoadingConfig>({
    title: 'MoraJaws',
    subtitle: 'Synchronizing Session',
    fullScreen: true
  });

  // Compact floating loading queue (ref-counted legacy actions) + terminal hold states
  const [floatingActions, setFloatingActions] = useState<FloatingLoadingEntry[]>([]);
  const [floatingProgress, setFloatingProgressState] = useState<number | undefined>(undefined);
  const [floatingDoneSnapshot, setFloatingDoneSnapshot] = useState<{
    label: string;
    subLabel?: string;
  } | null>(null);
  const [floatingFailureSnapshot, setFloatingFailureSnapshot] = useState<{
    label: string;
    subLabel?: string;
    errorMessage: string;
    onRetry?: () => void;
  } | null>(null);

  // Centralized Persistent Background Operations Store
  const [backgroundOperations, setBackgroundOperations] = useState<BackgroundOperation[]>([]);
  const [selectedOperationId, setSelectedOperationId] = useState<string | null>(null);
  const [detailModalOpId, setDetailModalOpId] = useState<string | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [resumingOpId, setResumingOpId] = useState<string | null>(null);

  // Global Refresh state (Overlay + Banner mode)
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMode, setRefreshMode] = useState<RefreshDisplayMode>('overlay');
  const [refreshDone, setRefreshDone] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState<{
    message: string;
    subMessage: string;
    steps?: string[];
  }>({
    message: 'Refreshing data...',
    subMessage: 'Menyelaraskan data Work Order & Schedule'
  });

  const isLoadingRef = useRef(false);
  const finishFailsafeTimerRef = useRef<number | null>(null);
  const refreshDoneTimerRef = useRef<number | null>(null);
  const refreshRunIdRef = useRef(0);
  const floatingDoneTimerRef = useRef<number | null>(null);
  const lastFloatingEntryRef = useRef<FloatingLoadingEntry | null>(null);

  const bgOpsRef = useRef<BackgroundOperation[]>([]);
  bgOpsRef.current = backgroundOperations;
  const inFlightPermDeleteIdsRef = useRef<Set<string>>(new Set());
  const inFlightPermDeletePromisesRef = useRef<Map<string, Promise<GlobalPermanentDeleteRunResult>>>(new Map());
  const recoveredBootKeysRef = useRef<Set<string>>(new Set());
  const dataLoadingAutoHideTimersRef = useRef<Map<string, number>>(new Map());
  const compactTimersRef = useRef<Map<string, number>>(new Map());
  const operationRetryHandlersRef = useRef<Map<string, () => void>>(new Map());
  const floatingRetryHandlersRef = useRef<Map<string, () => void>>(new Map());
  const detailModalStateRef = useRef<{ isOpen: boolean; opId: string | null }>({
    isOpen: false,
    opId: null
  });
  detailModalStateRef.current = { isOpen: isDetailModalOpen, opId: detailModalOpId };

  const emitEventSound = (event: 'loading' | 'ready' | 'error') => {
    try {
      window.dispatchEvent(
        new CustomEvent('morajaws:event-sound', {
          detail: { event }
        })
      );
    } catch {}
  };

  useEffect(() => {
    return () => {
      if (finishFailsafeTimerRef.current !== null) {
        window.clearTimeout(finishFailsafeTimerRef.current);
      }
      if (refreshDoneTimerRef.current !== null) {
        window.clearTimeout(refreshDoneTimerRef.current);
      }
      if (floatingDoneTimerRef.current !== null) {
        window.clearTimeout(floatingDoneTimerRef.current);
      }
      dataLoadingAutoHideTimersRef.current.forEach(timerId => {
        window.clearTimeout(timerId);
      });
      dataLoadingAutoHideTimersRef.current.clear();
      compactTimersRef.current.forEach(timerId => {
        window.clearTimeout(timerId);
      });
      compactTimersRef.current.clear();
      operationRetryHandlersRef.current.clear();
      floatingRetryHandlersRef.current.clear();
    };
  }, []);

  const clearCompactTimer = useCallback((operationId: string) => {
    const existing = compactTimersRef.current.get(operationId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      compactTimersRef.current.delete(operationId);
    }
  }, []);

  const scheduleCompactTransition = useCallback(
    (operationId: string) => {
      clearCompactTimer(operationId);
      const timerId = window.setTimeout(() => {
        compactTimersRef.current.delete(operationId);
        setBackgroundOperations(prev =>
          prev.map(op =>
            op.operationId === operationId && op.isExpanded && !op.isDetailed
              ? { ...op, isExpanded: false, isDetailed: false }
              : op
          )
        );
      }, COMPACT_TOAST_DELAY_MS);
      compactTimersRef.current.set(operationId, timerId);
    },
    [clearCompactTimer]
  );

  const clearDataLoadingAutoHideTimer = useCallback((operationId: string) => {
    const existing = dataLoadingAutoHideTimersRef.current.get(operationId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      dataLoadingAutoHideTimersRef.current.delete(operationId);
    }
  }, []);

  const scheduleDataLoadingAutoHide = useCallback(
    (operationId: string) => {
      clearDataLoadingAutoHideTimer(operationId);
      const timerId = window.setTimeout(() => {
        dataLoadingAutoHideTimersRef.current.delete(operationId);
        setBackgroundOperations(prev => {
          const target = prev.find(o => o.operationId === operationId);
          if (!target || target.state !== 'completed') return prev;
          // Pause auto-hide if user expanded/opened details or is inspecting it in modal
          if (
            target.isExpanded ||
            target.isDetailed ||
            (detailModalStateRef.current.isOpen && detailModalStateRef.current.opId === operationId)
          ) {
            return prev;
          }
          return prev.map(o =>
            o.operationId === operationId ? { ...o, isDismissed: true } : o
          );
        });
      }, DATA_LOADING_AUTO_HIDE_MS);
      dataLoadingAutoHideTimersRef.current.set(operationId, timerId);
    },
    [clearDataLoadingAutoHideTimer]
  );

  const showGlobalError = useCallback((details: ErrorDetails) => {
    setActiveError(details);
    emitEventSound('error');
    logSystemError(details).catch(() => {});
  }, []);

  const closeGlobalError = useCallback(() => {
    setActiveError(null);
  }, []);

  const clearFloatingDoneHold = useCallback(() => {
    if (floatingDoneTimerRef.current !== null) {
      window.clearTimeout(floatingDoneTimerRef.current);
      floatingDoneTimerRef.current = null;
    }
    setFloatingDoneSnapshot(null);
    setFloatingFailureSnapshot(null);
  }, []);

  const triggerFloatingDoneHold = useCallback(
    (snapshot: FloatingLoadingEntry | null) => {
      if (!snapshot) return;
      if (floatingDoneTimerRef.current !== null) {
        window.clearTimeout(floatingDoneTimerRef.current);
      }
      setFloatingFailureSnapshot(null);
      setFloatingDoneSnapshot({ label: snapshot.label, subLabel: snapshot.subLabel });
      floatingDoneTimerRef.current = window.setTimeout(() => {
        setFloatingDoneSnapshot(null);
        setFloatingProgressState(undefined);
        floatingDoneTimerRef.current = null;
      }, 950);
    },
    []
  );

  const stopFloatingLoading = useCallback(
    (key: string) => {
      floatingRetryHandlersRef.current.delete(key);
      setFloatingActions(prev => {
        const next = removeFloatingActionByKey(prev, key);
        if (prev.length > 0 && next.length === 0) {
          const finished = prev.find(e => e.key === key) || prev[prev.length - 1];
          lastFloatingEntryRef.current = finished;
          queueMicrotask(() => triggerFloatingDoneHold(finished));
        }
        return next;
      });
    },
    [triggerFloatingDoneHold]
  );

  const failFloatingLoading = useCallback(
    (key: string, errorMessage?: string, onRetry?: () => void) => {
      if (floatingDoneTimerRef.current !== null) {
        window.clearTimeout(floatingDoneTimerRef.current);
        floatingDoneTimerRef.current = null;
      }
      const cleanKey = String(key || 'default').trim() || 'default';
      const registeredRetry = onRetry || floatingRetryHandlersRef.current.get(cleanKey);
      floatingRetryHandlersRef.current.delete(cleanKey);
      setFloatingDoneSnapshot(null);
      setFloatingActions(prev => {
        const matched = prev.find(e => e.key === cleanKey) || prev[prev.length - 1] || lastFloatingEntryRef.current;
        const next = prev.filter(e => e.key !== cleanKey);
        if (next.length === 0) {
          setFloatingFailureSnapshot({
            label: matched?.label || 'Proses gagal',
            subLabel: matched?.subLabel,
            errorMessage: errorMessage || 'Ketuk detail untuk mencoba lagi',
            onRetry: registeredRetry
          });
        }
        return next;
      });
      emitEventSound('error');
    },
    []
  );

  const startFloatingLoading = useCallback(
    (
      key: string,
      label: string,
      subLabel?: string,
      options?: { progress?: number; onRetry?: () => void }
    ): (() => void) => {
      const cleanKey = String(key || 'default').trim() || 'default';
      clearFloatingDoneHold();
      if (typeof options?.progress === 'number' && Number.isFinite(options.progress)) {
        setFloatingProgressState(Math.max(0, Math.min(1, options.progress)));
      } else {
        setFloatingProgressState(undefined);
      }
      if (options?.onRetry) {
        floatingRetryHandlersRef.current.set(cleanKey, options.onRetry);
      }
      setFloatingActions(prev => upsertFloatingAction(prev, cleanKey, label, Date.now(), subLabel));
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        stopFloatingLoading(cleanKey);
      };
    },
    [clearFloatingDoneHold, stopFloatingLoading]
  );

  const withFloatingLoading = useCallback(
    async <T,>(
      key: string,
      label: string,
      task: () => Promise<T>,
      subLabel?: string
    ): Promise<T> => {
      const stop = startFloatingLoading(key, label, subLabel);
      try {
        return await task();
      } finally {
        stop();
      }
    },
    [startFloatingLoading]
  );

  const setFloatingProgress = useCallback((progress: number) => {
    setFloatingProgressState(Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)));
  }, []);

  const markFloatingDone = useCallback(() => {
    setFloatingProgressState(1);
    setFloatingActions(prev => {
      const target = prev[prev.length - 1] || lastFloatingEntryRef.current;
      if (target) {
        queueMicrotask(() => triggerFloatingDoneHold(target));
      }
      return [];
    });
  }, [triggerFloatingDoneHold]);

  const hideFloatingLoading = useCallback(() => {
    clearFloatingDoneHold();
    floatingRetryHandlersRef.current.clear();
    setFloatingProgressState(undefined);
    setFloatingActions([]);
  }, [clearFloatingDoneHold]);

  // --- Centralized Persistent Background Operations Controls ---

  const selectBackgroundOperation = useCallback((operationId: string) => {
    setSelectedOperationId(operationId);
  }, []);

  const toggleOperationExpanded = useCallback(
    (operationId: string) => {
      clearCompactTimer(operationId);
      clearDataLoadingAutoHideTimer(operationId);
      setBackgroundOperations(prev =>
        prev.map(op => {
          if (op.operationId !== operationId) return op;
          if (!op.isExpanded) {
            return { ...op, isExpanded: true, isDetailed: false };
          }
          if (!op.isDetailed) {
            return { ...op, isExpanded: true, isDetailed: true };
          }
          return { ...op, isExpanded: false, isDetailed: false };
        })
      );
    },
    [clearCompactTimer, clearDataLoadingAutoHideTimer]
  );

  const collapseOperationToast = useCallback(
    (operationId: string) => {
      clearCompactTimer(operationId);
      setBackgroundOperations(prev =>
        prev.map(op =>
          op.operationId === operationId
            ? { ...op, isExpanded: false, isDetailed: false }
            : op
        )
      );
    },
    [clearCompactTimer]
  );

  const dismissOperationToast = useCallback(
    (operationId: string) => {
      clearCompactTimer(operationId);
      clearDataLoadingAutoHideTimer(operationId);
      setBackgroundOperations(prev =>
        prev.map(op =>
          op.operationId === operationId
            ? { ...op, isDismissed: true, isExpanded: false, isDetailed: false }
            : op
        )
      );
    },
    [clearCompactTimer, clearDataLoadingAutoHideTimer]
  );

  const removeBackgroundOperation = useCallback(
    (operationId: string) => {
      clearCompactTimer(operationId);
      clearDataLoadingAutoHideTimer(operationId);
      operationRetryHandlersRef.current.delete(operationId);
      setBackgroundOperations(prev =>
        prev.filter(op => op.operationId !== operationId)
      );
      setSelectedOperationId(prev => (prev === operationId ? null : prev));
      setDetailModalOpId(prev => (prev === operationId ? null : prev));
    },
    [clearCompactTimer, clearDataLoadingAutoHideTimer]
  );

  const openOperationDetails = useCallback(
    (operationId?: string) => {
      const fallbackId =
        operationId ||
        selectedOperationId ||
        bgOpsRef.current[bgOpsRef.current.length - 1]?.operationId ||
        null;
      if (fallbackId) {
        clearCompactTimer(fallbackId);
        clearDataLoadingAutoHideTimer(fallbackId);
        setDetailModalOpId(fallbackId);
      }
      setIsDetailModalOpen(true);
    },
    [clearCompactTimer, clearDataLoadingAutoHideTimer, selectedOperationId]
  );

  const closeOperationDetails = useCallback(() => {
    setIsDetailModalOpen(false);
  }, []);

  // --- Data Loading Operation API ---

  const startDataLoadingOperation = useCallback(
    (params: {
      operationId?: string;
      moduleName: string;
      sourceName?: string;
      stage?: DataLoadingStage;
      loadedCount?: number | null;
      totalCount?: number | null;
      progressPercent?: number | null;
      onRetry?: () => void;
    }): string => {
      const opId = params.operationId || createLoadingOperationId('op_load');
      clearCompactTimer(opId);
      clearDataLoadingAutoHideTimer(opId);
      if (params.onRetry) {
        operationRetryHandlersRef.current.set(opId, params.onRetry);
      }
      const nextOp = createDataLoadingOpHelper({
        operationId: opId,
        moduleName: params.moduleName,
        sourceName: params.sourceName,
        stage: params.stage,
        loadedCount: params.loadedCount,
        totalCount: params.totalCount,
        progressPercent: params.progressPercent,
        state: 'running'
      });
      setBackgroundOperations(prev => upsertBackgroundOperation(prev, nextOp));
      setSelectedOperationId(opId);
      scheduleCompactTransition(opId);
      return opId;
    },
    [clearCompactTimer, clearDataLoadingAutoHideTimer, scheduleCompactTransition]
  );

  const updateDataLoadingOperationProgress = useCallback(
    (
      operationId: string,
      patch: {
        moduleName?: string;
        sourceName?: string;
        stage?: DataLoadingStage;
        loadedCount?: number | null;
        totalCount?: number | null;
        progressPercent?: number | null;
      }
    ) => {
      setBackgroundOperations(prev => {
        const existing = prev.find(op => op.operationId === operationId);
        if (!existing) return prev;
        return upsertBackgroundOperation(prev, updateDataLoadingOpHelper(existing, patch));
      });
    },
    []
  );

  const completeDataLoadingOperation = useCallback(
    (
      operationId: string,
      patch?: {
        loadedCount?: number | null;
        totalCount?: number | null;
        stage?: DataLoadingStage;
      }
    ) => {
      operationRetryHandlersRef.current.delete(operationId);
      setBackgroundOperations(prev => {
        const existing = prev.find(op => op.operationId === operationId);
        if (!existing) return prev;
        return upsertBackgroundOperation(prev, completeDataLoadingOpHelper(existing, patch));
      });
      scheduleDataLoadingAutoHide(operationId);
    },
    [scheduleDataLoadingAutoHide]
  );

  const failDataLoadingOperation = useCallback(
    (operationId: string, errorMessage?: string) => {
      clearCompactTimer(operationId);
      clearDataLoadingAutoHideTimer(operationId);
      setBackgroundOperations(prev => {
        const existing = prev.find(op => op.operationId === operationId);
        if (!existing) return prev;
        return upsertBackgroundOperation(prev, failDataLoadingOpHelper(existing, errorMessage));
      });
      emitEventSound('error');
    },
    [clearCompactTimer, clearDataLoadingAutoHideTimer]
  );

  const cancelDataLoadingOperation = useCallback(
    (operationId: string, reason?: string) => {
      clearCompactTimer(operationId);
      clearDataLoadingAutoHideTimer(operationId);
      operationRetryHandlersRef.current.delete(operationId);
      const now = new Date().toISOString();
      setBackgroundOperations(prev => {
        const existing = prev.find(op => op.operationId === operationId);
        if (!existing || existing.kind !== 'data_loading') return prev;
        return upsertBackgroundOperation(prev, {
          ...existing,
          state: 'cancelled',
          title: 'Operasi dibatalkan',
          subtitle: reason || existing.loadingMetrics?.moduleName || existing.subtitle,
          isIndeterminate: false,
          isDismissed: true,
          isExpanded: false,
          isDetailed: false,
          updatedAt: now,
          completedAt: now
        });
      });
    },
    [clearCompactTimer, clearDataLoadingAutoHideTimer]
  );

  // --- Permanent Deletion Global Runner ---

  const syncPermOpIntoStore = useCallback(
    (
      op: PermanentDeleteOperationState,
      extras?: {
        needsResume?: boolean;
        recoveredFromTimeout?: boolean;
        errorMessage?: string;
      }
    ) => {
      setBackgroundOperations(prev => {
        const existing = prev.find(item => item.operationId === op.operationId);
        const built = buildOperationFromPermanentDeleteState(op, existing, extras);
        return upsertBackgroundOperation(prev, built);
      });
    },
    []
  );

  const emitPermDeleteCompletedEvent = useCallback(
    (operation: PermanentDeleteOperationState, recoveredFromTimeout?: boolean) => {
      try {
        window.dispatchEvent(
          new CustomEvent('morajaws:perm-delete-completed', {
            detail: { operation, recoveredFromTimeout }
          })
        );
      } catch {}
    },
    []
  );

  const startGlobalPermanentDelete = useCallback(
    async (
      payload: GlobalPermanentDeleteStartPayload
    ): Promise<GlobalPermanentDeleteRunResult> => {
      const operationId = payload.operationId || createClientOperationId();
      const existingPromise = inFlightPermDeletePromisesRef.current.get(operationId);
      if (existingPromise) {
        setSelectedOperationId(operationId);
        setBackgroundOperations(prev =>
          prev.map(op =>
            op.operationId === operationId ? { ...op, isDismissed: false } : op
          )
        );
        return existingPromise;
      }

      inFlightPermDeleteIdsRef.current.add(operationId);
      clearCompactTimer(operationId);
      clearDataLoadingAutoHideTimer(operationId);
      const pendingOp = createPendingPermanentDeleteOperation({
        operationId,
        totalCount: payload.targets.length,
        reason: payload.reason
      });
      setBackgroundOperations(prev => upsertBackgroundOperation(prev, pendingOp));
      setSelectedOperationId(operationId);
      scheduleCompactTransition(operationId);

      const runnerPromise = (async (): Promise<GlobalPermanentDeleteRunResult> => {
        try {
          const res = await executeCentralizedPermanentDeleteBatch({
            targets: payload.targets,
            confirmText: payload.confirmText,
            reason: payload.reason,
            operationId,
            onProgress: op => {
              syncPermOpIntoStore(op);
              if (op.operationId !== operationId) {
                // Server matched an existing active fingerprint operationId
                clearCompactTimer(operationId);
                setBackgroundOperations(prev =>
                  prev.filter(item => item.operationId !== operationId)
                );
                setSelectedOperationId(op.operationId);
                if (!compactTimersRef.current.has(op.operationId)) {
                  scheduleCompactTransition(op.operationId);
                }
              }
            }
          });

          const resolvedOpId = res.operation?.operationId || res.operationId || operationId;

          if (res.operation) {
            syncPermOpIntoStore(res.operation, {
              needsResume: res.needsResume,
              recoveredFromTimeout: res.recoveredFromTimeout,
              errorMessage: res.error
            });

            const terminalState = buildOperationFromPermanentDeleteState(res.operation).state;
            if (isTerminalOperationState(terminalState)) {
              if (terminalState === 'completed') {
                scheduleDataLoadingAutoHide(resolvedOpId);
              } else {
                clearCompactTimer(resolvedOpId);
                clearDataLoadingAutoHideTimer(resolvedOpId);
              }
              emitEventSound(terminalState === 'failed' ? 'error' : 'ready');
              emitPermDeleteCompletedEvent(res.operation, res.recoveredFromTimeout);
            }
          } else if (!res.success) {
            clearCompactTimer(resolvedOpId);
            clearDataLoadingAutoHideTimer(resolvedOpId);
            const failMsg =
              res.error ||
              resolvePermanentDeleteCompletionMessage('failed') ||
              'Penghapusan data gagal. Periksa detail operasi.';
            setBackgroundOperations(prev =>
              prev.map(item =>
                item.operationId === resolvedOpId
                  ? {
                      ...item,
                      state: 'failed',
                      title: 'Penghapusan data gagal. Periksa detail operasi.',
                      subtitle: failMsg,
                      completionMessage: 'Penghapusan data gagal. Periksa detail operasi.',
                      errorMessage: failMsg,
                      isIndeterminate: false,
                      isDismissed: false,
                      isExpanded: true,
                      isDetailed: true,
                      updatedAt: new Date().toISOString(),
                      completedAt: new Date().toISOString()
                    }
                  : item
              )
            );
            emitEventSound('error');
          }

          return {
            success: res.success,
            operationId: resolvedOpId,
            operation: res.operation,
            recoveredFromTimeout: res.recoveredFromTimeout,
            needsResume: res.needsResume,
            error: res.error,
            code: res.code
          };
        } catch (err: any) {
          clearCompactTimer(operationId);
          clearDataLoadingAutoHideTimer(operationId);
          const errMsg = err?.message || 'Terjadi kesalahan saat menjalankan hapus permanen.';
          setBackgroundOperations(prev =>
            prev.map(item =>
              item.operationId === operationId
                ? {
                    ...item,
                    state: 'failed',
                    title: 'Penghapusan data gagal. Periksa detail operasi.',
                    subtitle: errMsg,
                    completionMessage: 'Penghapusan data gagal. Periksa detail operasi.',
                    errorMessage: errMsg,
                    isIndeterminate: false,
                    isDismissed: false,
                    isExpanded: true,
                    isDetailed: true,
                    updatedAt: new Date().toISOString(),
                    completedAt: new Date().toISOString(),
                    deleteMetrics: item.deleteMetrics
                      ? { ...item.deleteMetrics, needsResume: true }
                      : undefined
                  }
                : item
            )
          );
          emitEventSound('error');
          return {
            success: false,
            operationId,
            needsResume: true,
            error: errMsg
          };
        } finally {
          inFlightPermDeleteIdsRef.current.delete(operationId);
          inFlightPermDeletePromisesRef.current.delete(operationId);
        }
      })();

      inFlightPermDeletePromisesRef.current.set(operationId, runnerPromise);
      return runnerPromise;
    },
    [
      clearCompactTimer,
      clearDataLoadingAutoHideTimer,
      emitPermDeleteCompletedEvent,
      scheduleCompactTransition,
      scheduleDataLoadingAutoHide,
      syncPermOpIntoStore
    ]
  );

  const resumeGlobalPermanentDelete = useCallback(
    async (
      operationId: string,
      existingOperation?: PermanentDeleteOperationState
    ): Promise<GlobalPermanentDeleteRunResult> => {
      const activePromise = inFlightPermDeletePromisesRef.current.get(operationId);
      if (activePromise) {
        setSelectedOperationId(operationId);
        setBackgroundOperations(prev =>
          prev.map(op =>
            op.operationId === operationId ? { ...op, isDismissed: false } : op
          )
        );
        return activePromise;
      }

      inFlightPermDeleteIdsRef.current.add(operationId);
      clearCompactTimer(operationId);
      clearDataLoadingAutoHideTimer(operationId);
      setResumingOpId(operationId);
      setSelectedOperationId(operationId);

      if (existingOperation) {
        syncPermOpIntoStore(existingOperation, {
          needsResume: false,
          errorMessage: ''
        });
      }
      scheduleCompactTransition(operationId);

      const runnerPromise = (async (): Promise<GlobalPermanentDeleteRunResult> => {
        try {
          const res = await resumeOrExecutePermanentDeleteOperation({
            operationId,
            existingOperation,
            chunkSize: 5,
            onProgress: op => {
              syncPermOpIntoStore(op, { needsResume: false });
            }
          });

          if (res.operation) {
            syncPermOpIntoStore(res.operation, {
              needsResume: res.needsResume,
              recoveredFromTimeout: res.recoveredFromTimeout,
              errorMessage: res.error
            });
          }

          if (res.completed && res.operation) {
            clearSavedPermanentDeleteOpId();
            const terminalState = buildOperationFromPermanentDeleteState(res.operation).state;
            if (terminalState === 'completed') {
              scheduleDataLoadingAutoHide(operationId);
            } else {
              clearCompactTimer(operationId);
              clearDataLoadingAutoHideTimer(operationId);
            }
            emitEventSound(terminalState === 'failed' ? 'error' : 'ready');
            emitPermDeleteCompletedEvent(res.operation, res.recoveredFromTimeout);
          } else if (res.error) {
            clearCompactTimer(operationId);
            clearDataLoadingAutoHideTimer(operationId);
            emitEventSound('error');
          }

          return {
            success: Boolean(res.completed && res.operation?.status === 'completed'),
            operationId,
            operation: res.operation,
            recoveredFromTimeout: res.recoveredFromTimeout,
            needsResume: res.needsResume,
            error: res.error
          };
        } catch (err: any) {
          clearCompactTimer(operationId);
          const errMsg = err?.message || 'Gagal menghubungi server.';
          setBackgroundOperations(prev =>
            prev.map(item =>
              item.operationId === operationId
                ? {
                    ...item,
                    errorMessage: errMsg,
                    isExpanded: true,
                    isDetailed: true,
                    deleteMetrics: item.deleteMetrics
                      ? { ...item.deleteMetrics, needsResume: true }
                      : undefined
                  }
                : item
            )
          );
          return {
            success: false,
            operationId,
            needsResume: true,
            error: errMsg
          };
        } finally {
          setResumingOpId(prev => (prev === operationId ? null : prev));
          inFlightPermDeleteIdsRef.current.delete(operationId);
          inFlightPermDeletePromisesRef.current.delete(operationId);
        }
      })();

      inFlightPermDeletePromisesRef.current.set(operationId, runnerPromise);
      return runnerPromise;
    },
    [
      clearCompactTimer,
      clearDataLoadingAutoHideTimer,
      emitPermDeleteCompletedEvent,
      scheduleCompactTransition,
      scheduleDataLoadingAutoHide,
      syncPermOpIntoStore
    ]
  );

  const recoverActivePermanentDeleteOperations = useCallback(
    async (options?: { userId?: string; role?: string }): Promise<PermanentDeleteOperationState | null> => {
      if (options?.role && options.role !== 'super_admin') return null;
      const bootKey = `${options?.userId || 'anon'}:${options?.role || 'super_admin'}`;
      if (recoveredBootKeysRef.current.has(bootKey)) return null;
      recoveredBootKeysRef.current.add(bootKey);

      let savedOpId = loadSavedPermanentDeleteOpId();
      let foundOp: PermanentDeleteOperationState | undefined;

      if (savedOpId) {
        try {
          const res = await fetchPermanentDeleteOperationStatus(savedOpId);
          if (res.success && res.operation) {
            foundOp = res.operation;
          } else {
            clearSavedPermanentDeleteOpId();
            savedOpId = null;
          }
        } catch {
          // Keep saved ID on transient error
        }
      }

      if (!foundOp && !savedOpId) {
        try {
          const activeList = await fetchActivePermanentDeleteOperations();
          if (activeList.success && activeList.operations.length > 0) {
            foundOp = activeList.operations[0];
          }
        } catch {
          // Ignore silent check error
        }
      }

      if (!foundOp) return null;

      const isInFlight =
        foundOp.status === 'preparing' ||
        foundOp.status === 'verifying' ||
        foundOp.status === 'processing';

      if (isInFlight) {
        if (!inFlightPermDeleteIdsRef.current.has(foundOp.operationId)) {
          void resumeGlobalPermanentDelete(foundOp.operationId, foundOp);
        } else {
          syncPermOpIntoStore(foundOp);
        }
        return foundOp;
      }

      // If a saved operation finished just before/during reload, surface its terminal summary once
      if (savedOpId) {
        syncPermOpIntoStore(foundOp, { recoveredFromTimeout: true });
        setSelectedOperationId(foundOp.operationId);
        clearSavedPermanentDeleteOpId();
        if (foundOp.status === 'completed') {
          scheduleCompactTransition(foundOp.operationId);
          scheduleDataLoadingAutoHide(foundOp.operationId);
        }
      }

      return foundOp;
    },
    [
      resumeGlobalPermanentDelete,
      scheduleCompactTransition,
      scheduleDataLoadingAutoHide,
      syncPermOpIntoStore
    ]
  );

  // --- Global Hero Loading & Refresh ---

  const finalizeLoadingOverlay = useCallback(() => {
    if (finishFailsafeTimerRef.current !== null) {
      window.clearTimeout(finishFailsafeTimerRef.current);
      finishFailsafeTimerRef.current = null;
    }
    setIsFinishingLoading(false);
    setIsLoading(false);
  }, []);

  const startLoading = useCallback(
    (config?: LoadingConfig | string) => {
      if (finishFailsafeTimerRef.current !== null) {
        window.clearTimeout(finishFailsafeTimerRef.current);
        finishFailsafeTimerRef.current = null;
      }

      const resolved: LoadingConfig =
        typeof config === 'string'
          ? {
              title: config,
              subtitle: 'Mohon tunggu, memproses data...',
              fullScreen: false
            }
          : config
          ? {
              title: config.title || 'MoraJaws',
              subtitle: config.subtitle || 'Synchronizing Session',
              fullScreen: config.fullScreen === true,
              progressPercent: config.progressPercent,
              statusMessage: config.statusMessage
            }
          : {
              title: 'MoraJaws',
              subtitle: 'Synchronizing Session',
              fullScreen: true
            };

      setLoadingConfig(resolved);
      if (!isLoadingRef.current) {
        isLoadingRef.current = true;
        emitEventSound('loading');
      }

      if (resolved.fullScreen) {
        setIsFinishingLoading(false);
        setIsLoading(true);
      } else {
        const shortLabel = (resolved.title || 'Memproses data...')
          .replace(/\.{3}$/, '')
          .trim();
        clearFloatingDoneHold();
        setFloatingActions(prev =>
          upsertFloatingAction(
            prev.filter(item => item.key !== FLOATING_LEGACY_OP_KEY),
            FLOATING_LEGACY_OP_KEY,
            shortLabel ? `${shortLabel}...` : 'Memproses data...',
            Date.now(),
            resolved.subtitle
          )
        );
      }
    },
    [clearFloatingDoneHold]
  );

  const stopLoading = useCallback(
    (options?: { immediate?: boolean }) => {
      if (isLoadingRef.current) {
        isLoadingRef.current = false;
        emitEventSound('ready');
      }
      setFloatingActions(prev => prev.filter(item => item.key !== FLOATING_LEGACY_OP_KEY));

      if (!isLoading) return;

      if (options?.immediate) {
        finalizeLoadingOverlay();
        return;
      }

      setIsFinishingLoading(true);
      if (finishFailsafeTimerRef.current !== null) {
        window.clearTimeout(finishFailsafeTimerRef.current);
      }
      finishFailsafeTimerRef.current = window.setTimeout(() => {
        finalizeLoadingOverlay();
      }, 2400);
    },
    [finalizeLoadingOverlay, isLoading]
  );

  const setLoadingProgress = useCallback((percent?: number) => {
    setLoadingConfig(prev => ({ ...prev, progressPercent: percent }));
  }, []);

  const setLoadingStatus = useCallback((message?: string) => {
    setLoadingConfig(prev => ({ ...prev, statusMessage: message }));
  }, []);

  const dismissRefresh = useCallback(() => {
    if (refreshDoneTimerRef.current !== null) {
      window.clearTimeout(refreshDoneTimerRef.current);
      refreshDoneTimerRef.current = null;
    }
    refreshRunIdRef.current += 1;
    setRefreshDone(false);
    setIsRefreshing(false);
  }, []);

  const finishManualRefresh = useCallback(() => {
    const runId = ++refreshRunIdRef.current;
    setRefreshDone(true);
    if (refreshDoneTimerRef.current !== null) {
      window.clearTimeout(refreshDoneTimerRef.current);
    }
    refreshDoneTimerRef.current = window.setTimeout(() => {
      if (refreshRunIdRef.current === runId) {
        setIsRefreshing(false);
        setRefreshDone(false);
        refreshDoneTimerRef.current = null;
      }
    }, 900);
  }, []);

  const triggerRefresh = useCallback(
    async (
      action?: () => Promise<void> | void,
      message: string = 'Refreshing data...',
      subMessage: string = 'Menyelaraskan data Work Order & Schedule',
      options?: RefreshOptions
    ) => {
      const runId = ++refreshRunIdRef.current;
      if (refreshDoneTimerRef.current !== null) {
        window.clearTimeout(refreshDoneTimerRef.current);
        refreshDoneTimerRef.current = null;
      }

      const conciseLabel =
        message.replace(/^[A-Z0-9\s\-]{12,}$/, s =>
          s.charAt(0) + s.slice(1).toLowerCase()
        ) || 'Refreshing data...';

      setRefreshMode(options?.mode || 'overlay');
      setRefreshMessage({
        message: conciseLabel,
        subMessage,
        steps: options?.steps
      });
      setRefreshDone(false);
      setIsRefreshing(true);

      try {
        if (action) {
          await Promise.resolve(action());
        }
        if (options?.stayOpen) return;

        if (refreshRunIdRef.current === runId) {
          setRefreshDone(true);
          refreshDoneTimerRef.current = window.setTimeout(() => {
            if (refreshRunIdRef.current === runId) {
              setIsRefreshing(false);
              setRefreshDone(false);
              refreshDoneTimerRef.current = null;
            }
          }, 900);
        }
      } catch (err) {
        if (refreshRunIdRef.current === runId) {
          setRefreshDone(false);
          setIsRefreshing(false);
        }
        throw err;
      }
    },
    []
  );

  // Register window.MoraJaws public API pointing cleanly to live context actions
  const apiRef = useRef({
    startLoading,
    stopLoading,
    setLoadingProgress,
    setLoadingStatus,
    triggerRefresh,
    finishManualRefresh,
    startFloatingLoading,
    setFloatingProgress,
    markFloatingDone,
    hideFloatingLoading
  });

  apiRef.current = {
    startLoading,
    stopLoading,
    setLoadingProgress,
    setLoadingStatus,
    triggerRefresh,
    finishManualRefresh,
    startFloatingLoading,
    setFloatingProgress,
    markFloatingDone,
    hideFloatingLoading
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const api: MoraJawsGlobalApi = {
      loading: {
        show: config => {
          if (typeof config === 'string') {
            apiRef.current.startLoading({ fullScreen: true, title: config });
          } else {
            apiRef.current.startLoading({ fullScreen: true, ...config });
          }
        },
        finish: () => apiRef.current.stopLoading({ immediate: false }),
        hide: () => apiRef.current.stopLoading({ immediate: true }),
        setProgress: pct => apiRef.current.setLoadingProgress(pct),
        setStatus: msg => apiRef.current.setLoadingStatus(msg)
      },
      refresh: {
        show: (mode = 'overlay', msg, sub) => {
          void apiRef.current.triggerRefresh(undefined, msg, sub, {
            mode,
            stayOpen: true
          });
        },
        hide: () => apiRef.current.finishManualRefresh()
      },
      floating: {
        show: (label = 'Memproses data...', subLabel) => {
          apiRef.current.startFloatingLoading(FLOATING_MANUAL_KEY, label, subLabel);
        },
        setProgress: progress => apiRef.current.setFloatingProgress(progress),
        done: () => apiRef.current.markFloatingDone(),
        hide: () => apiRef.current.hideFloatingLoading()
      }
    };
    window.MoraJaws = api;
    return () => {
      if (window.MoraJaws === api) {
        delete window.MoraJaws;
      }
    };
  }, []);

  const visibleBackgroundOps = useMemo(
    () => getVisibleBackgroundOperations(backgroundOperations),
    [backgroundOperations]
  );

  const activeBackgroundOperation = useMemo(
    () => selectDisplayedOperation(backgroundOperations, selectedOperationId),
    [backgroundOperations, selectedOperationId]
  );

  const retryOperation = useCallback(
    (operationId: string) => {
      const target = bgOpsRef.current.find(op => op.operationId === operationId);
      const registeredRetry = operationRetryHandlersRef.current.get(operationId);
      if (registeredRetry) {
        registeredRetry();
        return;
      }
      if (target?.kind === 'permanent_delete' && target.deleteMetrics?.needsResume) {
        void resumeGlobalPermanentDelete(operationId);
      }
    },
    [resumeGlobalPermanentDelete]
  );

  const activeFloatingAction = resolveActiveFloatingAction(floatingActions);
  const isFullscreenOverlayBlocking =
    (isLoading && loadingConfig.fullScreen === true) ||
    (isRefreshing && refreshMode === 'overlay');

  const hasTrackedOp = Boolean(activeBackgroundOperation);
  const hasLegacyFloating = Boolean(
    activeFloatingAction || floatingDoneSnapshot || floatingFailureSnapshot
  );
  const isFloatingVisible =
    !isFullscreenOverlayBlocking && (hasTrackedOp || hasLegacyFloating);

  const floatingLabel =
    activeFloatingAction?.label ||
    floatingDoneSnapshot?.label ||
    floatingFailureSnapshot?.label ||
    'Memproses data...';
  const floatingSub =
    activeFloatingAction?.subLabel ||
    floatingDoneSnapshot?.subLabel ||
    floatingFailureSnapshot?.subLabel ||
    'Proses berjalan di latar belakang';
  const isFloatingDone = Boolean(!activeFloatingAction && floatingDoneSnapshot);
  const isFloatingFailed = Boolean(
    !activeFloatingAction && !floatingDoneSnapshot && floatingFailureSnapshot
  );
  const canRetryActiveOp = Boolean(
    activeBackgroundOperation &&
      (operationRetryHandlersRef.current.has(activeBackgroundOperation.operationId) ||
        (activeBackgroundOperation.kind === 'permanent_delete' &&
          activeBackgroundOperation.deleteMetrics?.needsResume))
  );

  return (
    <AnimationContext.Provider
      value={{
        showGlobalError,
        closeGlobalError,
        activeError,
        isLoading,
        isFinishingLoading,
        loadingConfig,
        startLoading,
        stopLoading,
        setLoadingProgress,
        setLoadingStatus,
        isRefreshing,
        refreshMode,
        refreshDone,
        refreshMessage,
        triggerRefresh,
        dismissRefresh,
        floatingActions,
        activeFloatingAction,
        startFloatingLoading,
        stopFloatingLoading,
        failFloatingLoading,
        setFloatingProgress,
        markFloatingDone,
        hideFloatingLoading,
        withFloatingLoading,
        backgroundOperations,
        activeBackgroundOperation,
        selectBackgroundOperation,
        toggleOperationExpanded,
        collapseOperationToast,
        dismissOperationToast,
        removeBackgroundOperation,
        retryOperation,
        openOperationDetails,
        closeOperationDetails,
        startDataLoadingOperation,
        updateDataLoadingOperationProgress,
        completeDataLoadingOperation,
        failDataLoadingOperation,
        cancelDataLoadingOperation,
        startGlobalPermanentDelete,
        resumeGlobalPermanentDelete,
        recoverActivePermanentDeleteOperations
      }}
    >
      {children}

      {/* Komponen 1: Global Loading Hero Space Overlay */}
      <GlobalLoadingAnimation
        isOpen={isLoading && loadingConfig.fullScreen === true}
        fullScreen={true}
        title={loadingConfig.title}
        subtitle={loadingConfig.subtitle}
        progressPercent={loadingConfig.progressPercent}
        statusMessage={loadingConfig.statusMessage}
        isFinishing={isFinishingLoading}
        onFinishComplete={finalizeLoadingOverlay}
        onDismiss={() => stopLoading({ immediate: true })}
      />

      {/* Komponen 2: Global Refresh (Overlay & Top Slide-Down Banner) */}
      <GlobalRefreshAnimation
        isVisible={isRefreshing}
        mode={refreshMode}
        isDone={refreshDone}
        message={refreshMessage.message}
        subMessage={refreshMessage.subMessage}
        steps={refreshMessage.steps}
        onDismiss={dismissRefresh}
      />

      {/* Komponen 3: Global Persistent Background Operation & Interactive Floating Toast */}
      <FloatingLoadingIndicator
        isVisible={isFloatingVisible}
        activeOperation={activeBackgroundOperation}
        visibleOperations={visibleBackgroundOps}
        onSelectOperation={selectBackgroundOperation}
        onToggleExpand={toggleOperationExpanded}
        onCollapseOperation={collapseOperationToast}
        onViewDetails={openOperationDetails}
        onDismissOperation={dismissOperationToast}
        canRetryOperation={canRetryActiveOp}
        onRetryOperation={retryOperation}
        label={floatingLabel}
        subLabel={floatingSub}
        progress={floatingProgress}
        isDone={isFloatingDone}
        isFailed={isFloatingFailed}
        errorMessage={floatingFailureSnapshot?.errorMessage}
        totalCount={floatingActions.length}
        onRetry={floatingFailureSnapshot?.onRetry}
        onDismiss={hideFloatingLoading}
      />

      {/* Synchronized Operation Detail Modal */}
      <BackgroundOperationDetailModal
        isOpen={isDetailModalOpen}
        operations={backgroundOperations}
        selectedOperationId={detailModalOpId}
        onSelectOperation={opId => setDetailModalOpId(opId)}
        onClose={closeOperationDetails}
        onResumePermanentDelete={async opId => {
          const opRow = backgroundOperations.find(o => o.operationId === opId);
          if (!opRow) return;
          await resumeGlobalPermanentDelete(opId);
        }}
        isResumingId={resumingOpId}
      />

      {/* Global Error Alert Modal */}
      <GlobalErrorAlert
        error={activeError}
        isOpen={Boolean(activeError)}
        onClose={closeGlobalError}
      />
    </AnimationContext.Provider>
  );
};

export const useAnimation = (): AnimationContextType => {
  const context = useContext(AnimationContext);
  if (!context) {
    throw new Error('useAnimation must be used within an AnimationProvider');
  }
  return context;
};
