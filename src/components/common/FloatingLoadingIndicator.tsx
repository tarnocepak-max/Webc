import React, { useEffect, useId, useRef, useState } from 'react';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';
import { MoraRocketMark } from './branding/MoraRocketMark';
import {
  BackgroundOperation,
  COMPACT_TOAST_DELAY_MS,
  TOAST_RING_CIRCUMFERENCE,
  computeRingDashOffset,
  formatProcessedCountText,
  isActiveOperationState
} from '../../services/backgroundOperationsService';

export interface FloatingIndicatorPlacement {
  mode: 'top-right' | 'above-gps' | 'above-nav' | 'bottom-right';
  horizontalAlign: 'center' | 'right';
  bottomCss: string;
  topCss?: string;
}

export function computeFloatingIndicatorLayout(params: {
  isBottomNavHidden: boolean;
  isKeyboardOpen: boolean;
  isCompactViewport: boolean;
  hasBottomRightGpsWidget: boolean;
}): FloatingIndicatorPlacement {
  const horizontalAlign: 'center' | 'right' = params.isCompactViewport ? 'center' : 'right';

  if (params.isKeyboardOpen && params.isCompactViewport) {
    return {
      mode: 'top-right',
      horizontalAlign,
      bottomCss: 'auto',
      topCss: 'calc(max(0px, env(safe-area-inset-top, 0px)) + 14px)'
    };
  }
  if (!params.isBottomNavHidden && params.isCompactViewport) {
    return {
      mode: params.hasBottomRightGpsWidget ? 'above-gps' : 'above-nav',
      horizontalAlign,
      bottomCss: params.hasBottomRightGpsWidget
        ? 'calc(max(12px, env(safe-area-inset-bottom, 0px)) + 132px)'
        : 'calc(max(12px, env(safe-area-inset-bottom, 0px)) + 76px)'
    };
  }
  if (params.hasBottomRightGpsWidget) {
    return {
      mode: 'above-gps',
      horizontalAlign,
      bottomCss: 'max(76px, calc(env(safe-area-inset-bottom, 0px) + 64px))'
    };
  }
  return {
    mode: 'bottom-right',
    horizontalAlign,
    bottomCss: params.isCompactViewport
      ? 'max(14px, env(safe-area-inset-bottom, 0px))'
      : 'max(16px, env(safe-area-inset-bottom, 0px))'
  };
}

export interface FloatingLoadingIndicatorProps {
  isVisible: boolean;
  /** Centralized background operation currently focused in the toast */
  activeOperation?: BackgroundOperation | null;
  /** All currently visible (non-dismissed) background operations for multi-op cycling */
  visibleOperations?: BackgroundOperation[];
  onSelectOperation?: (operationId: string) => void;
  onToggleExpand?: (operationId: string) => void;
  onCollapseOperation?: (operationId: string) => void;
  onViewDetails?: (operationId: string) => void;
  onDismissOperation?: (operationId: string) => void;
  canRetryOperation?: boolean;
  onRetryOperation?: (operationId: string) => void;
  /** Legacy floating-action fallback props */
  label: string;
  subLabel?: string;
  /** Progress value between 0 and 1 when known from backend; indeterminate when undefined */
  progress?: number;
  isDone?: boolean;
  isFailed?: boolean;
  errorMessage?: string;
  totalCount?: number;
  onRetry?: () => void;
  onDismiss?: () => void;
}

const RADIAL_BAR_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export const FloatingLoadingIndicator: React.FC<FloatingLoadingIndicatorProps> = ({
  isVisible,
  activeOperation = null,
  visibleOperations = [],
  onSelectOperation,
  onToggleExpand,
  onCollapseOperation,
  onViewDetails,
  onDismissOperation,
  canRetryOperation = false,
  onRetryOperation,
  label,
  subLabel = 'Proses berjalan di latar belakang',
  progress,
  isDone = false,
  isFailed: legacyFailed = false,
  errorMessage,
  totalCount = 1,
  onRetry,
  onDismiss
}) => {
  const uid = useId().replace(/:/g, '');
  const ringGradId = `mjItRingGrad-${uid}`;

  const { isHidden: isBottomNavHidden, isKeyboardOpen } = useBottomNavVisibility();
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [hasGpsWidget, setHasGpsWidget] = useState<boolean>(false);
  const [hasAttendanceDialog, setHasAttendanceDialog] = useState<boolean>(false);

  // Legacy floating-action local expand/compact/detail state (used only when activeOperation is null)
  const [legacyUi, setLegacyUi] = useState<{ expanded: boolean; detailed: boolean }>({
    expanded: true,
    detailed: false
  });
  const legacyCompactTimerRef = useRef<number | null>(null);
  const lastLegacySessionRef = useRef<string>('');

  const clearLegacyCompactTimer = () => {
    if (legacyCompactTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(legacyCompactTimerRef.current);
      legacyCompactTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setIsCompactViewport(window.innerWidth < 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const effectiveIsVisible = Boolean(isVisible && !hasAttendanceDialog);

  // Coordinate with GlobalLoadingAnimation via body.mj-f-open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (effectiveIsVisible) {
      document.body.classList.add('mj-f-open');
    } else {
      document.body.classList.remove('mj-f-open');
    }
    return () => {
      document.body.classList.remove('mj-f-open');
    };
  }, [effectiveIsVisible]);

  // Observe whether InstallerGpsSyncWidget or blocking StaffAttendanceDialog is mounted
  useEffect(() => {
    if (!isVisible || typeof document === 'undefined') {
      setHasAttendanceDialog(false);
      return;
    }
    let rafId: number | null = null;
    const check = () => {
      const nextGps = Boolean(document.querySelector('[data-testid="installer-gps-sync-widget"]'));
      const nextAttendance = Boolean(document.querySelector('[data-testid="staff-attendance-dialog"]'));
      setHasGpsWidget(prev => (prev === nextGps ? prev : nextGps));
      setHasAttendanceDialog(prev => (prev === nextAttendance ? prev : nextAttendance));
    };
    check();
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    const observer = new MutationObserver(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        check();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [isVisible]);

  // Manage 3-second auto-compact timer for legacy floating actions (when activeOperation is absent)
  useEffect(() => {
    if (!effectiveIsVisible || activeOperation) {
      clearLegacyCompactTimer();
      lastLegacySessionRef.current = '';
      return;
    }

    if (legacyFailed) {
      clearLegacyCompactTimer();
      setLegacyUi({ expanded: true, detailed: true });
      return;
    }

    const sessionSig = `${label}::${totalCount}`;
    if (lastLegacySessionRef.current !== sessionSig) {
      lastLegacySessionRef.current = sessionSig;
      setLegacyUi({ expanded: true, detailed: false });
      clearLegacyCompactTimer();
      legacyCompactTimerRef.current = window.setTimeout(() => {
        legacyCompactTimerRef.current = null;
        setLegacyUi(prev =>
          prev.expanded && !prev.detailed ? { expanded: false, detailed: false } : prev
        );
      }, COMPACT_TOAST_DELAY_MS);
    }

    return () => {
      clearLegacyCompactTimer();
    };
  }, [effectiveIsVisible, activeOperation, label, totalCount, legacyFailed]);

  useEffect(() => {
    return () => {
      clearLegacyCompactTimer();
    };
  }, []);

  const opState = activeOperation?.state;
  const isOpActive = activeOperation
    ? isActiveOperationState(activeOperation.state)
    : !isDone && !legacyFailed;
  const isCompleted = activeOperation ? activeOperation.state === 'completed' : isDone;
  const isPartial = activeOperation?.state === 'partial_success';
  const isFailed = activeOperation ? activeOperation.state === 'failed' : legacyFailed;

  const resolvedPercent: number | null = activeOperation
    ? activeOperation.state === 'completed'
      ? 100
      : activeOperation.progressPercent !== null
      ? Math.min(100, Math.max(0, Math.round(activeOperation.progressPercent)))
      : null
    : isDone
    ? 100
    : typeof progress === 'number' && Number.isFinite(progress)
    ? Math.min(100, Math.max(0, Math.round(progress * 100)))
    : null;

  const isIndeterminate = activeOperation
    ? activeOperation.isIndeterminate && isOpActive
    : !isDone && !legacyFailed && resolvedPercent === null;

  const uiExpanded = activeOperation ? Boolean(activeOperation.isExpanded) : legacyUi.expanded;
  const uiDetailed = activeOperation ? Boolean(activeOperation.isDetailed) : legacyUi.detailed;

  const placement = computeFloatingIndicatorLayout({
    isBottomNavHidden,
    isKeyboardOpen,
    isCompactViewport,
    hasBottomRightGpsWidget: hasGpsWidget
  });

  // Derive Title & Progress copy strictly from actual backend state
  let displayTitle: string;
  let displaySubtitle: string;

  if (activeOperation) {
    displayTitle = activeOperation.title;
    if (activeOperation.kind === 'permanent_delete' && activeOperation.deleteMetrics) {
      const dm = activeOperation.deleteMetrics;
      const countText = formatProcessedCountText(dm.processedCount, dm.totalCount);
      const pctSuffix = resolvedPercent !== null ? ` · ${resolvedPercent}%` : '';
      if (isFailed && dm.processedCount === 0 && activeOperation.errorMessage) {
        displaySubtitle = activeOperation.errorMessage;
      } else {
        displaySubtitle = `${countText}${pctSuffix}`;
      }
    } else if (activeOperation.kind === 'data_loading' && activeOperation.loadingMetrics) {
      const lm = activeOperation.loadingMetrics;
      if (isFailed) {
        displaySubtitle =
          activeOperation.errorMessage || 'Ketuk detail untuk mencoba lagi';
      } else if (lm.loadedCount !== null && lm.totalCount !== null) {
        const pctSuffix = resolvedPercent !== null ? ` · ${resolvedPercent}%` : '';
        displaySubtitle = `${lm.loadedCount.toLocaleString('id-ID')} dari ${lm.totalCount.toLocaleString('id-ID')} data dimuat${pctSuffix}`;
      } else if (lm.loadedCount !== null) {
        displaySubtitle = `${lm.loadedCount.toLocaleString('id-ID')} data dimuat · ${lm.stage}`;
      } else {
        displaySubtitle = `${lm.moduleName} · ${lm.stage}`;
      }
    } else {
      displaySubtitle = activeOperation.subtitle;
    }
  } else {
    const cleanLabel = label.replace(/…|\.{3}$/g, '').trim();
    displayTitle = isDone
      ? 'Selesai'
      : legacyFailed
      ? 'Gagal memuat'
      : totalCount > 1
      ? `${label} (${totalCount})`
      : label;
    if (isDone) {
      displaySubtitle = `${cleanLabel} · 100%`;
    } else if (legacyFailed) {
      displaySubtitle = errorMessage || 'Ketuk detail untuk mencoba lagi';
    } else if (resolvedPercent !== null) {
      displaySubtitle = `${subLabel} · ${resolvedPercent}%`;
    } else {
      displaySubtitle = subLabel;
    }
  }

  const visibleOpsCount = visibleOperations.length;
  const activeOpIdx = activeOperation
    ? visibleOperations.findIndex(o => o.operationId === activeOperation.operationId)
    : -1;

  const cycleOperation = (dir: -1 | 1) => {
    if (!activeOperation || visibleOpsCount <= 1 || !onSelectOperation) return;
    const nextIdx = (activeOpIdx + dir + visibleOpsCount) % visibleOpsCount;
    onSelectOperation(visibleOperations[nextIdx].operationId);
  };

  const handleDismissClick = () => {
    if (activeOperation && onDismissOperation) {
      onDismissOperation(activeOperation.operationId);
    } else if (onDismiss) {
      clearLegacyCompactTimer();
      onDismiss();
    }
  };

  const handleToastTap = () => {
    if (!effectiveIsVisible) return;
    if (activeOperation && onToggleExpand) {
      onToggleExpand(activeOperation.operationId);
      return;
    }
    clearLegacyCompactTimer();
    setLegacyUi(prev => {
      if (!prev.expanded) return { expanded: true, detailed: false };
      if (!prev.detailed) return { expanded: true, detailed: true };
      return { expanded: false, detailed: false };
    });
  };

  const handleCollapseToCompact = () => {
    if (!effectiveIsVisible) return;
    if (activeOperation) {
      if (onCollapseOperation) {
        onCollapseOperation(activeOperation.operationId);
      } else if (onToggleExpand) {
        onToggleExpand(activeOperation.operationId);
      }
      return;
    }
    clearLegacyCompactTimer();
    setLegacyUi({ expanded: false, detailed: false });
  };

  const handleRetryClick = () => {
    if (activeOperation && onRetryOperation) {
      onRetryOperation(activeOperation.operationId);
      return;
    }
    if (!activeOperation && onRetry) {
      onRetry();
    }
  };

  const handleToastClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    handleToastTap();
  };

  const handleToastKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
      e.preventDefault();
      handleToastTap();
    }
  };

  const stateClass = isCompleted
    ? 'done'
    : isPartial
    ? 'partial'
    : isFailed
    ? 'failed'
    : '';

  const displayPercent = isCompleted ? 100 : (resolvedPercent ?? 0);
  const pctBadgeText =
    isCompleted || isPartial
      ? '✓'
      : isFailed
      ? '!'
      : resolvedPercent !== null
      ? `${displayPercent}%`
      : '';
  const ringDashOffset = computeRingDashOffset(
    resolvedPercent,
    opState ?? (isDone ? 'completed' : isFailed ? 'failed' : 'running')
  );
  const displayOpId = activeOperation?.operationId || 'op_background_task';

  const showRetryButton =
    (isFailed || isPartial) &&
    Boolean(
      (activeOperation && canRetryOperation && onRetryOperation) ||
        (!activeOperation && onRetry)
    );

  const ariaLabel = uiExpanded
    ? uiDetailed
      ? 'Detail operasi. Tekan untuk mengecilkan'
      : `${displayTitle}. Tekan untuk melihat detail`
    : `${displayTitle} ${
        resolvedPercent === null && !isCompleted && !isFailed
          ? 'berjalan'
          : isFailed
          ? 'gagal'
          : `${displayPercent} persen`
      }. Tekan untuk membuka detail`;

  const hostStyle = {
    '--mj-float-bottom': placement.bottomCss,
    ...(placement.topCss ? { top: placement.topCss, bottom: 'auto' } : {})
  } as React.CSSProperties;

  return (
    <div
      className={`mj-itoast-host ${placement.mode === 'top-right' ? 'has-kb' : ''} ${
        placement.mode === 'above-nav' || placement.mode === 'above-gps' ? 'has-nav' : ''
      }`}
      data-align={placement.horizontalAlign}
      style={hostStyle}
    >
      <section
        className={[
          'mj-floating-indicator',
          'mj-itoast',
          effectiveIsVisible ? 'show' : 'hidden',
          !uiExpanded ? 'compact' : '',
          uiExpanded && uiDetailed ? 'detailed' : '',
          isIndeterminate ? 'indet mj-f-indet' : '',
          stateClass
        ]
          .filter(Boolean)
          .join(' ')}
        role="button"
        tabIndex={effectiveIsVisible ? 0 : -1}
        aria-expanded={uiExpanded}
        aria-live="polite"
        aria-hidden={!effectiveIsVisible}
        aria-label={ariaLabel}
        data-testid="floating-loading-indicator"
        data-placement={placement.mode}
        data-align={placement.horizontalAlign}
        data-op-kind={activeOperation?.kind || 'generic'}
        data-op-state={opState || (isDone ? 'completed' : isFailed ? 'failed' : 'running')}
        data-compact={!uiExpanded ? 'true' : 'false'}
        onClick={handleToastClick}
        onKeyDown={handleToastKeyDown}
      >
        {/* Circular Emblem: Ring + Radial Converging Bars + MoraRocket + Status/Percent Pill */}
        <div className="mj-it-emb">
          <svg className="mj-it-ring" viewBox="0 0 100 100" aria-hidden="true">
            <defs>
              <linearGradient id={ringGradId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#7c3aed" />
                <stop offset="0.52" stopColor="#8b5cf6" />
                <stop offset="1" stopColor="#38bdf8" />
              </linearGradient>
            </defs>
            <circle className="mj-it-ring-tr" cx="50" cy="50" r="44" />
            <circle
              className="mj-it-ring-vl"
              cx="50"
              cy="50"
              r="44"
              stroke={
                isCompleted
                  ? 'var(--mj-it-ok)'
                  : isPartial
                  ? 'var(--mj-it-warn)'
                  : isFailed
                  ? 'var(--mj-it-err)'
                  : `url(#${ringGradId})`
              }
              style={
                !isIndeterminate
                  ? {
                      strokeDasharray: TOAST_RING_CIRCUMFERENCE.toFixed(2),
                      strokeDashoffset: ringDashOffset
                    }
                  : undefined
              }
            />
          </svg>

          <div className="mj-it-bars" aria-hidden="true">
            {RADIAL_BAR_INDEXES.map(i => (
              <i
                key={i}
                className="mj-it-bar"
                style={
                  {
                    '--a': `${i * 45}deg`,
                    '--d': `${(i * 0.08).toFixed(2)}s`
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          <div className="mj-it-disc" aria-hidden="true">
            <MoraRocketMark
              size={26}
              withTrail={false}
              engineState={isCompleted || isFailed ? 'idle' : 'descending'}
              ariaLabel=""
            />
          </div>

          {!isIndeterminate && pctBadgeText && (
            <span className="mj-it-pct" data-testid="floating-toast-compact-pct">
              {pctBadgeText}
            </span>
          )}
        </div>

        {/* Expanded Summary Row */}
        <div className="mj-it-copy">
          <div className="mj-it-trow">
            <div className="mj-it-title" title={displayTitle}>
              {displayTitle}
            </div>
            {activeOperation && visibleOpsCount > 1 && uiExpanded && (
              <div className="mj-it-pager" aria-label="Pilih operasi aktif">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    cycleOperation(-1);
                  }}
                  aria-label="Operasi sebelumnya"
                >
                  ‹
                </button>
                <span className="tabular-nums">
                  {activeOpIdx + 1}/{visibleOpsCount}
                </span>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    cycleOperation(1);
                  }}
                  aria-label="Operasi berikutnya"
                >
                  ›
                </button>
              </div>
            )}
          </div>

          <div className="mj-it-ptxt" title={displaySubtitle}>
            {displaySubtitle}
          </div>

          <div className="mj-it-track" aria-hidden="true">
            <div
              className="mj-it-fill"
              style={
                !isIndeterminate
                  ? {
                      width: `${
                        isCompleted
                          ? 100
                          : resolvedPercent !== null
                          ? displayPercent
                          : isFailed || isPartial
                          ? 100
                          : 0
                      }%`
                    }
                  : undefined
              }
            />
          </div>
        </div>

        {/* Dismiss Button (Hides toast UI only, never aborts backend) */}
        {(onDismiss || onDismissOperation) && (
          <button
            className="mj-it-close"
            type="button"
            data-testid="floating-op-dismiss-btn"
            onClick={e => {
              e.stopPropagation();
              handleDismissClick();
            }}
            aria-label="Sembunyikan toast (proses tetap berjalan)"
            title="Sembunyikan toast (proses tetap berjalan)"
          >
            ×
          </button>
        )}

        {/* Detailed Panel (Shown on second tap or automatically on partial/failed) */}
        <div className="mj-it-detail" data-testid="floating-op-expanded-panel">
          {activeOperation?.kind === 'permanent_delete' && activeOperation.deleteMetrics && (
            <div className="mj-it-grid">
              <div className="mj-it-st o">
                Berhasil
                <b>{activeOperation.deleteMetrics.succeededCount}</b>
              </div>
              <div className="mj-it-st i">
                Sudah Terhapus
                <b>{activeOperation.deleteMetrics.alreadyDeletedCount}</b>
              </div>
              <div className="mj-it-st w">
                Diblokir FK
                <b>{activeOperation.deleteMetrics.blockedCount}</b>
              </div>
              <div className="mj-it-st e">
                Gagal
                <b>{activeOperation.deleteMetrics.failedCount}</b>
              </div>
            </div>
          )}

          {activeOperation?.kind === 'data_loading' && activeOperation.loadingMetrics && (
            <div className="mj-it-load-grid">
              <div className="mj-it-st-row">
                <span>Modul</span>
                <strong title={activeOperation.loadingMetrics.moduleName}>
                  {activeOperation.loadingMetrics.moduleName}
                </strong>
              </div>
              <div className="mj-it-st-row">
                <span>Tahapan</span>
                <strong title={activeOperation.loadingMetrics.stage}>
                  {activeOperation.loadingMetrics.stage}
                </strong>
              </div>
              <div className="mj-it-st-row">
                <span>Data</span>
                <strong className="tabular-nums">
                  {activeOperation.loadingMetrics.loadedCount !== null
                    ? activeOperation.loadingMetrics.totalCount !== null
                      ? `${activeOperation.loadingMetrics.loadedCount.toLocaleString('id-ID')} / ${activeOperation.loadingMetrics.totalCount.toLocaleString('id-ID')}`
                      : `${activeOperation.loadingMetrics.loadedCount.toLocaleString('id-ID')} dimuat`
                    : activeOperation.loadingMetrics.totalCount !== null
                    ? `0 / ${activeOperation.loadingMetrics.totalCount.toLocaleString('id-ID')}`
                    : 'Dinamis'}
                </strong>
              </div>
            </div>
          )}

          {!activeOperation && (
            <div className="mj-it-load-grid">
              <div className="mj-it-st-row">
                <span>Proses</span>
                <strong title={subLabel}>{subLabel}</strong>
              </div>
              <div className="mj-it-st-row">
                <span>Status</span>
                <strong>{isDone ? 'Selesai' : legacyFailed ? 'Gagal' : 'Berjalan'}</strong>
              </div>
            </div>
          )}

          <div className="mj-it-dfoot">
            <span className="mj-it-op-id" title={displayOpId}>
              ID: {displayOpId}
            </span>
            <div className="mj-it-dfoot-actions">
              {showRetryButton && (
                <button
                  type="button"
                  data-testid="floating-op-retry-btn"
                  className="mj-it-btn-primary"
                  onClick={e => {
                    e.stopPropagation();
                    handleRetryClick();
                  }}
                >
                  Coba lagi
                </button>
              )}
              <button
                type="button"
                data-testid="floating-op-expand-btn"
                className="mj-it-btn-secondary"
                onClick={e => {
                  e.stopPropagation();
                  handleCollapseToCompact();
                }}
              >
                Kecilkan
              </button>
              {activeOperation && onViewDetails && (
                <button
                  type="button"
                  data-testid="floating-op-view-details-btn"
                  className="mj-it-btn-primary"
                  onClick={e => {
                    e.stopPropagation();
                    onViewDetails(activeOperation.operationId);
                  }}
                >
                  Lihat Detail
                </button>
              )}
            </div>
          </div>
        </div>

        <span className="mj-it-sr">
          {uiExpanded ? '' : isIndeterminate ? 'Memproses' : `${displayPercent} persen`}
        </span>
      </section>
    </div>
  );
};
