import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle
} from 'lucide-react';
import { ResponsiveModal } from './ResponsiveModal';
import {
  BackgroundOperation,
  formatProcessedCountText,
  getOperationStatusLabel,
  isActiveOperationState
} from '../../services/backgroundOperationsService';

export interface BackgroundOperationDetailModalProps {
  isOpen: boolean;
  operations: BackgroundOperation[];
  selectedOperationId: string | null;
  onSelectOperation: (operationId: string) => void;
  onClose: () => void;
  onResumePermanentDelete?: (operationId: string) => Promise<void> | void;
  isResumingId?: string | null;
}

export const BackgroundOperationDetailModal: React.FC<BackgroundOperationDetailModalProps> = ({
  isOpen,
  operations,
  selectedOperationId,
  onSelectOperation,
  onClose,
  onResumePermanentDelete,
  isResumingId
}) => {
  const activeOp =
    operations.find(op => op.operationId === selectedOperationId) ||
    operations[operations.length - 1] ||
    null;

  const renderStateIcon = (op: BackgroundOperation) => {
    if (op.state === 'completed') {
      return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    }
    if (op.state === 'partial_success') {
      return <AlertTriangle className="w-4 h-4 text-amber-500" />;
    }
    if (op.state === 'failed') {
      return <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />;
    }
    if (op.state === 'cancelled') {
      return <XCircle className="w-4 h-4 text-slate-500 dark:text-slate-400" />;
    }
    if (op.kind === 'permanent_delete') {
      return <ShieldAlert className="w-4 h-4 text-rose-500 dark:text-[#D8B4FE]" />;
    }
    return <Database className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#38BDF8]" />;
  };

  const renderStatusBadge = (op: BackgroundOperation) => {
    const label = getOperationStatusLabel(op.state);
    if (op.state === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3" /> {label}
        </span>
      );
    }
    if (op.state === 'partial_success') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800 whitespace-nowrap">
          <AlertTriangle className="w-3 h-3" /> {label}
        </span>
      );
    }
    if (op.state === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800 whitespace-nowrap">
          <XCircle className="w-3 h-3" /> {label}
        </span>
      );
    }
    if (op.state === 'running' || op.state === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-violet-100 text-violet-700 dark:bg-[#35105E] dark:text-[#D8B4FE] border border-violet-200 dark:border-[#7135B5]/60 whitespace-nowrap">
          <Loader2 className="w-3 h-3 animate-spin" /> {label}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap">
        <Clock className="w-3 h-3" /> {label}
      </span>
    );
  };

  return (
    <ResponsiveModal
      isOpen={isOpen && Boolean(activeOp)}
      onClose={onClose}
      variant="dark_purple"
      size="lg"
      mobileVariant="sheet"
      title={activeOp ? activeOp.title : 'Detail Operasi Latar Belakang'}
      subtitle={
        activeOp
          ? `${activeOp.kind === 'permanent_delete' ? 'Permanent Data Deletion' : 'Data Loading & Synchronization'} · ID: ${activeOp.operationId}`
          : undefined
      }
      icon={activeOp ? renderStateIcon(activeOp) : <Database className="w-4 h-4" />}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          {activeOp?.kind === 'permanent_delete' &&
            activeOp.deleteMetrics?.needsResume &&
            onResumePermanentDelete && (
              <button
                type="button"
                data-testid="detail-modal-resume-perm-delete-btn"
                disabled={isResumingId === activeOp.operationId}
                onClick={() => void onResumePermanentDelete(activeOp.operationId)}
                className="btn-3d-crimson px-4 py-2 min-h-[38px] rounded-xl text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    isResumingId === activeOp.operationId ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {isResumingId === activeOp.operationId
                    ? 'Melanjutkan...'
                    : 'Cek Status & Lanjutkan Sisa'}
                </span>
              </button>
            )}
          <button
            type="button"
            data-testid="close-bg-op-detail-modal-btn"
            onClick={onClose}
            className="btn-3d-lilac px-4 py-2 min-h-[38px] rounded-xl font-bold text-xs cursor-pointer whitespace-nowrap"
          >
            Tutup
          </button>
        </div>
      }
    >
      {activeOp && (
        <div className="space-y-4 text-xs" data-testid="background-operation-detail-modal">
          {/* Concurrent Operations Switcher when > 1 operation tracked */}
          {operations.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {operations.map(op => {
                const isSelected = op.operationId === activeOp.operationId;
                const isRunning = isActiveOperationState(op.state);
                return (
                  <button
                    key={op.operationId}
                    type="button"
                    onClick={() => onSelectOperation(op.operationId)}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-all whitespace-nowrap ${
                      isSelected
                        ? 'bg-[var(--theme-primary)] text-white border-[var(--theme-primary-deep)] dark:bg-[#5B289B] dark:border-[#9353D3]'
                        : 'bg-white/80 dark:bg-[#22123F] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#35105E] hover:border-[var(--theme-primary)]'
                    }`}
                  >
                    {isRunning && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>
                      {op.kind === 'permanent_delete'
                        ? 'Hapus Permanen'
                        : op.loadingMetrics?.moduleName || 'Memuat Data'}
                    </span>
                    {typeof op.progressPercent === 'number' && (
                      <span className="font-mono opacity-85 tabular-nums">
                        {op.progressPercent}%
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Header Summary Card */}
          <div className="p-3.5 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#4A2580] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-extrabold text-[13px] text-[var(--theme-text-primary)] dark:text-white">
                  {activeOp.completionMessage || activeOp.title}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                  {activeOp.subtitle}
                </div>
              </div>
              {renderStatusBadge(activeOp)}
            </div>

            {/* Progress Bar (Determinate from backend OR Indeterminate sweep) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]">
                <span>
                  {activeOp.kind === 'permanent_delete' && activeOp.deleteMetrics
                    ? formatProcessedCountText(
                        activeOp.deleteMetrics.processedCount,
                        activeOp.deleteMetrics.totalCount
                      )
                    : activeOp.loadingMetrics?.stage || 'Memproses...'}
                </span>
                <span>
                  {activeOp.state === 'completed' && activeOp.progressPercent === null
                    ? 'Selesai'
                    : activeOp.progressPercent !== null
                    ? `${activeOp.progressPercent}%`
                    : 'Menunggu ukuran data'}
                </span>
              </div>

              {activeOp.isIndeterminate && isActiveOperationState(activeOp.state) ? (
                <div className="mj-indet !my-0" aria-label="Progress tidak terukur" />
              ) : (
                <div className="w-full h-2.5 rounded-full bg-[var(--theme-border)] dark:bg-[#2D1852] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      activeOp.state === 'failed'
                        ? 'bg-rose-500'
                        : activeOp.state === 'partial_success'
                        ? 'bg-amber-500'
                        : activeOp.state === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#38BDF8]'
                    }`}
                    style={{
                      width: `${
                        activeOp.state === 'completed'
                          ? 100
                          : activeOp.progressPercent !== null
                          ? activeOp.progressPercent
                          : 0
                      }%`
                    }}
                  />
                </div>
              )}
            </div>

            {activeOp.deleteMetrics?.recoveredFromTimeout && (
              <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200 text-[11px] font-semibold">
                Status transaksi berhasil direkonsiliasi langsung dari server tanpa menjalankan hapus ulang ganda.
              </div>
            )}

            {activeOp.errorMessage && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">
                {activeOp.errorMessage}
              </div>
            )}
          </div>

          {/* Permanent Delete Details */}
          {activeOp.kind === 'permanent_delete' && activeOp.deleteMetrics && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center font-mono tabular-nums">
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-300">Berhasil</div>
                  <div
                    className="text-base font-black text-emerald-800 dark:text-emerald-200"
                    data-testid="detail-perm-succeeded"
                  >
                    {activeOp.deleteMetrics.succeededCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800">
                  <div className="text-[10px] text-sky-700 dark:text-sky-300">Sudah Terhapus</div>
                  <div
                    className="text-base font-black text-sky-800 dark:text-sky-200"
                    data-testid="detail-perm-already-deleted"
                  >
                    {activeOp.deleteMetrics.alreadyDeletedCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800">
                  <div className="text-[10px] text-amber-700 dark:text-amber-300">Diblokir FK</div>
                  <div
                    className="text-base font-black text-amber-800 dark:text-amber-200"
                    data-testid="detail-perm-blocked"
                  >
                    {activeOp.deleteMetrics.blockedCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800">
                  <div className="text-[10px] text-rose-700 dark:text-rose-300">Gagal</div>
                  <div
                    className="text-base font-black text-rose-800 dark:text-rose-200"
                    data-testid="detail-perm-failed"
                  >
                    {activeOp.deleteMetrics.failedCount}
                  </div>
                </div>
              </div>

              {activeOp.deleteMetrics.reason && (
                <div className="p-2.5 rounded-xl bg-white dark:bg-[#1E1038] border border-[var(--theme-border)] dark:border-[#35105E] text-[11px]">
                  <span className="font-bold text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                    Alasan Penghapusan:{' '}
                  </span>
                  <span className="text-[var(--theme-text-primary)] dark:text-white">
                    {activeOp.deleteMetrics.reason}
                  </span>
                </div>
              )}

              {activeOp.deleteMetrics.results.length > 0 && (
                <div className="max-h-60 overflow-y-auto rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] divide-y divide-[var(--theme-border)] dark:divide-[#2D1852] bg-white dark:bg-[#1E1038]">
                  {activeOp.deleteMetrics.results.map(item => (
                    <div
                      key={`${item.category}:${item.recordId}`}
                      className="px-3 py-2 flex items-start justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                          {item.woNumber || item.label || item.recordId}
                        </div>
                        {item.message && (
                          <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] break-words">
                            {item.message}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 uppercase whitespace-nowrap ${
                          item.status === 'deleted'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : item.status === 'already_deleted'
                            ? 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                            : item.status === 'blocked_fk' || item.status === 'protected'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : item.status === 'failed'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {item.status === 'deleted'
                          ? 'Berhasil'
                          : item.status === 'already_deleted'
                          ? 'Sudah Terhapus'
                          : item.status === 'blocked_fk'
                          ? 'Diblokir FK'
                          : item.status === 'protected'
                          ? 'Dilindungi'
                          : item.status === 'failed'
                          ? 'Gagal'
                          : 'Antrean'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Data Loading Details */}
          {activeOp.kind === 'data_loading' && activeOp.loadingMetrics && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-white dark:bg-[#1E1038] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                    Modul / Sumber Data
                  </div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                    {activeOp.loadingMetrics.moduleName}
                  </div>
                  {activeOp.loadingMetrics.sourceName && (
                    <div className="text-[10.5px] font-mono text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                      {activeOp.loadingMetrics.sourceName}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-white dark:bg-[#1E1038] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                    Jumlah Data
                  </div>
                  <div className="font-mono font-black text-sm tabular-nums text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                    {activeOp.loadingMetrics.loadedCount !== null
                      ? activeOp.loadingMetrics.totalCount !== null
                        ? `${activeOp.loadingMetrics.loadedCount.toLocaleString('id-ID')} / ${activeOp.loadingMetrics.totalCount.toLocaleString('id-ID')} data`
                        : `${activeOp.loadingMetrics.loadedCount.toLocaleString('id-ID')} data dimuat`
                      : activeOp.loadingMetrics.totalCount !== null
                      ? `0 / ${activeOp.loadingMetrics.totalCount.toLocaleString('id-ID')} data`
                      : 'Menghitung dari backend...'}
                  </div>
                </div>
              </div>

              {activeOp.loadingMetrics.stageHistory.length > 0 && (
                <div className="p-3 rounded-xl bg-white dark:bg-[#1E1038] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                  <div className="text-[10.5px] uppercase tracking-wider font-bold text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                    Tahapan Proses
                  </div>
                  <div className="space-y-1.5">
                    {activeOp.loadingMetrics.stageHistory.map((st, idx) => {
                      const isLatest = idx === activeOp.loadingMetrics!.stageHistory.length - 1;
                      const isActiveStep = isLatest && isActiveOperationState(activeOp.state);
                      return (
                        <div key={`${st}-${idx}`} className="flex items-center gap-2 text-[11px]">
                          {isActiveStep ? (
                            <Loader2 className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#38BDF8] animate-spin shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          <span
                            className={
                              isLatest
                                ? 'font-bold text-[var(--theme-text-primary)] dark:text-white'
                                : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'
                            }
                          >
                            {st}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Metadata Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
            <span>Operation ID: {activeOp.operationId}</span>
            <span>Diperbarui: {new Date(activeOp.updatedAt).toLocaleTimeString('id-ID')}</span>
          </div>
        </div>
      )}
    </ResponsiveModal>
  );
};
