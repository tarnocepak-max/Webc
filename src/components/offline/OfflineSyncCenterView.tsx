import React, { useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Database,
  Download,
  FileText,
  HardDrive,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Stethoscope,
  Trash2,
  Upload,
  UserCheck,
  Wifi,
  WifiOff
} from 'lucide-react';
import { useOfflineSync, SyncDiagnosticCheck } from '../../context/OfflineSyncContext';
import { useApp } from '../../context/AppContext';
import { canAccessOfflineSyncCenter } from '../../services/offlineSyncEngineHelpers';
import { CompactSyncIndicator } from './CompactSyncIndicator';

export const OfflineSyncCenterView: React.FC = () => {
  const {
    isOnline,
    networkOnline,
    serverReachable,
    isSimulatedOffline,
    toggleSimulatedOffline,
    isSyncing,
    activePendingCount,
    failedCount,
    pendingItems,
    syncHistory,
    lastSyncedAt,
    lastSyncError,
    syncVisualState,
    conflictStrategy,
    setConflictStrategy,
    autoSyncOnReconnect,
    setAutoSyncOnReconnect,
    storageStats,
    syncNow,
    retryFailed,
    retrySingleItem,
    removeQueueItem,
    clearQueue,
    exportBackup,
    importBackup,
    clearLocalDatabase,
    cleanupStaleCache,
    checkServerConnectivity,
    runDiagnosticSelfTest
  } = useOfflineSync();

  const { currentUser, tickets } = useApp();
  const [activeSubSection, setActiveSubSection] = useState<'overview' | 'queue' | 'activity' | 'recovery'>('overview');
  const [diagnosticChecks, setDiagnosticChecks] = useState<SyncDiagnosticCheck[] | null>(null);
  const [isRunningDiagnostic, setIsRunningDiagnostic] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [confirmResetDb, setConfirmResetDb] = useState(false);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Defense in depth: Strictly Superadmin only
  if (!canAccessOfflineSyncCenter(currentUser?.role)) {
    return (
      <div className="card-3d-lavender rounded-2xl p-6 sm:p-8 border border-[#F3C5CA] dark:border-rose-900/70 text-center max-w-lg mx-auto space-y-3 my-6">
        <div className="w-12 h-12 bg-[#FCE9EB] dark:bg-rose-950/60 text-[#9B2C37] dark:text-rose-300 rounded-2xl flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white text-base">
          Akses Ditolak: Sync Center Terbatas
        </h3>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-relaxed">
          Konsol diagnostik &amp; recovery Offline Sync Engine hanya dapat diakses oleh <strong>Superadmin</strong>.
        </p>
      </div>
    );
  }

  const formatBytes = (bytes: number) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
  };

  const formatWibDateTime = (isoString?: string | null) => {
    if (!isoString) return 'Belum pernah sinkron';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return `${d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta'
    })} WIB`;
  };

  const handleRunDiagnostic = async () => {
    setIsRunningDiagnostic(true);
    try {
      const res = await runDiagnosticSelfTest();
      setDiagnosticChecks(res.checks);
    } finally {
      setIsRunningDiagnostic(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImporting(true);
    await importBackup(file);
    setIsImporting(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const getActionBadge = (action: string) => {
    switch (action) {
      case 'STATUS_CHANGE':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-[var(--theme-bg-secondary)] text-[var(--theme-text-primary)] dark:bg-blue-950/60 dark:text-blue-300">
            <Activity className="w-3 h-3" /> Status WO
          </span>
        );
      case 'REPORT':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-[var(--theme-secondary-soft)] text-[#218A63] dark:bg-emerald-950/60 dark:text-emerald-300">
            <FileText className="w-3 h-3" /> Report
          </span>
        );
      case 'CHAT':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-indigo-950/60 dark:text-indigo-300">
            <MessageSquare className="w-3 h-3" /> Chat
          </span>
        );
      case 'ASSIGN':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-[#FFF2D9] text-[#9D661F] dark:bg-amber-950/60 dark:text-amber-300">
            <UserCheck className="w-3 h-3" /> Assign
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-[var(--theme-bg)] text-[var(--theme-text-primary)] dark:bg-slate-800 dark:text-slate-300">
            {action}
          </span>
        );
    }
  };

  const cachedWoCount = Math.max(storageStats.ticketCount, tickets.length);

  return (
    <div className="space-y-4" data-testid="superadmin-sync-center">
      {/* ================================================================ */}
      {/* 1. HEADER: OFFLINE SYNC ENGINE                                   */}
      {/* ================================================================ */}
      <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[var(--theme-secondary-soft)] via-[var(--theme-bg-secondary)] to-[var(--theme-primary-soft)] dark:from-[#2E1459] dark:to-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#4A258D] text-[var(--theme-text-primary)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-base sm:text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight">
                  Offline Sync Engine
                </h2>
                <CompactSyncIndicator testId="sync-center-status-badge" />
              </div>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-0.5">
                Background Synchronization &amp; Recovery · Superadmin Console
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleSimulatedOffline}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                isSimulatedOffline
                  ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border-[var(--theme-primary)] dark:bg-purple-900/50 dark:text-purple-200 dark:border-purple-500'
                  : 'bg-[var(--theme-bg)] hover:bg-[var(--theme-bg-secondary)] text-[var(--theme-text-primary)] border-[var(--theme-border)] dark:bg-[#1E1238] dark:hover:bg-[#2A194B] dark:text-[#EEDBFF] dark:border-[#3B1D78]'
              }`}
            >
              {isSimulatedOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              <span>{isSimulatedOffline ? 'Matikan Simulasi Offline' : 'Simulate Offline'}</span>
            </button>

            {failedCount > 0 && (
              <button
                type="button"
                onClick={() => void retryFailed()}
                disabled={!isOnline || isSyncing}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FCE9EB] hover:bg-[#F9D7DB] text-[#9B2C37] border border-[#D45B66]/40 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 dark:border-rose-700/60 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Retry Failed Queue ({failedCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void syncNow('manual')}
              disabled={!isOnline || isSyncing}
              className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Menyinkronkan...' : 'Manual Sync'}</span>
            </button>
          </div>
        </div>

        {/* Sub-section Tabs */}
        <div className="mj-tactile-tab-bar rounded-xl flex items-center gap-1.5 p-1.5 text-xs font-semibold overflow-x-auto no-scrollbar">
          {[
            { id: 'overview' as const, label: 'Overview KPI', icon: HardDrive },
            { id: 'queue' as const, label: `Antrean (${pendingItems.length})`, icon: Clock },
            { id: 'activity' as const, label: `Sync Activity (${syncHistory.length})`, icon: Activity },
            { id: 'recovery' as const, label: 'Recovery & Diagnostics', icon: Stethoscope }
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeSubSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubSection(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'btn-3d-primary font-bold'
                    : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:text-[var(--theme-text-primary)] dark:hover:text-white hover:bg-white/70 dark:hover:bg-[#261942]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================ */}
      {/* 2. OVERVIEW KPI                                                  */}
      {/* ================================================================ */}
      {activeSubSection === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-white/90 dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] shadow-xs">
              <div className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#A79BC0]">Cached WO</div>
              <div className="text-2xl font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-1 tabular-nums">
                {cachedWoCount}
              </div>
              <div className="text-[10.5px] text-[#218A63] dark:text-emerald-400 mt-1 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> IndexedDB Snapshot
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/90 dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] shadow-xs">
              <div className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#A79BC0]">Pending Queue</div>
              <div className="text-2xl font-display font-extrabold text-[#9D661F] dark:text-amber-300 mt-1 tabular-nums">
                {activePendingCount}
              </div>
              <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1">
                {activePendingCount === 0 ? 'Tidak ada antrean tertunda' : 'Menunggu sinkronisasi'}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/90 dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] shadow-xs">
              <div className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#A79BC0]">Failed Queue</div>
              <div className={`text-2xl font-display font-extrabold mt-1 tabular-nums ${
                failedCount > 0 ? 'text-[#9B2C37] dark:text-rose-300' : 'text-[var(--theme-text-primary)] dark:text-white'
              }`}>
                {failedCount}
              </div>
              <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1 truncate">
                {failedCount > 0 ? lastSyncError || 'Perlu Retry manual' : '0 kegagalan aktif'}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/90 dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] shadow-xs">
              <div className="text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#A79BC0]">Last Sync</div>
              <div className="text-xs font-mono font-bold text-[var(--theme-text-primary)] dark:text-white mt-1.5 leading-snug">
                {formatWibDateTime(lastSyncedAt)}
              </div>
              <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1 font-mono">
                Status: {syncVisualState.shortLabel}
              </div>
            </div>
          </div>

          {/* Connectivity & Storage Strip */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`p-2 rounded-xl ${
                  !networkOnline || isSimulatedOffline
                    ? 'bg-[#EEF2F6] text-[#475569] dark:bg-slate-800 dark:text-slate-300'
                    : serverReachable === false
                    ? 'bg-[#FCE9EB] text-[#9B2C37] dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-[var(--theme-secondary-soft)] text-[#218A63] dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}>
                  {!networkOnline || isSimulatedOffline ? (
                    <CloudOff className="w-4 h-4" />
                  ) : (
                    <Cloud className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Internet vs Server Reachability
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] truncate">
                    Browser: <strong>{networkOnline ? 'Online' : 'Offline'}</strong> · Server API:{' '}
                    <strong>
                      {isSimulatedOffline
                        ? 'Simulasi Offline'
                        : serverReachable === true
                        ? 'Terjangkau'
                        : serverReachable === false
                        ? 'Tidak Terjangkau'
                        : 'Memeriksa...'}
                    </strong>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void checkServerConnectivity()}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-[var(--theme-bg-secondary)] text-[var(--theme-text-primary)] border border-[var(--theme-border)] dark:bg-[#22123F] dark:hover:bg-[#2E1459] dark:text-[#EEDBFF] dark:border-[#4A258D] cursor-pointer shrink-0"
              >
                Ping Server
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-xl bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#2E1459] dark:text-[#DAB9FF]">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Storage IndexedDB ({formatBytes(storageStats.usageBytes)})
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] truncate">
                    {storageStats.ticketCount} WO ter-cache · {pendingItems.length} total antrean
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void cleanupStaleCache()}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-[var(--theme-bg-secondary)] text-[var(--theme-text-primary)] border border-[var(--theme-border)] dark:bg-[#22123F] dark:hover:bg-[#2E1459] dark:text-[#EEDBFF] dark:border-[#4A258D] cursor-pointer shrink-0"
              >
                Bersihkan Cache Lama
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* 2B. PENDING & FAILED QUEUE INSPECTOR                             */}
      {/* ================================================================ */}
      {activeSubSection === 'queue' && (
        <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                Antrean Mutasi Offline ({pendingItems.length})
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                {activePendingCount} pending · {failedCount} failed (tidak akan di-loop ulang secara otomatis)
              </p>
            </div>

            <div className="flex items-center gap-2">
              {failedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void retryFailed()}
                  disabled={!isOnline || isSyncing}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--theme-primary-soft)] hover:bg-[#DDD9F4] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:bg-[#2E1459] dark:text-[#DAB9FF] dark:border-[#5B35B1] cursor-pointer disabled:opacity-50"
                >
                  Retry Failed ({failedCount})
                </button>
              )}
              {pendingItems.length > 0 && (
                confirmClearQueue ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClearQueue(false);
                        void clearQueue();
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 text-white cursor-pointer"
                    >
                      Ya, Kosongkan
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearQueue(false)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearQueue(true)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-[#9B2C37] dark:text-rose-300 bg-[#FCE9EB] dark:bg-rose-950/40 border border-[#F3C5CA] dark:border-rose-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Kosongkan Antrean</span>
                  </button>
                )
              )}
            </div>
          </div>

          {pendingItems.length === 0 ? (
            <div className="p-8 text-center rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
              <CheckCircle2 className="w-8 h-8 mx-auto text-[#218A63] dark:text-emerald-400 mb-2" />
              <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                Tidak Ada Antrean Mutasi Offline
              </div>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1">
                Seluruh mutasi lapangan telah berhasil dikirim ke server.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] overflow-hidden bg-white dark:bg-[#160D29]">
              {pendingItems.map(item => (
                <div
                  key={item.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {getActionBadge(item.action)}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          item.status === 'failed'
                            ? 'bg-[#FCE9EB] text-[#9B2C37] dark:bg-rose-950/60 dark:text-rose-300'
                            : item.status === 'syncing'
                            ? 'bg-[#E7F1FB] text-[#2E5E99] dark:bg-sky-950/60 dark:text-sky-300'
                            : 'bg-[#FFF2D9] text-[#9D661F] dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {item.status} (retry {item.retryCount})
                      </span>
                      {item.conflictDetected && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
                          CONFLICT
                        </span>
                      )}
                    </div>
                    <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">{item.summary}</div>
                    <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#A79BC0] flex flex-wrap gap-x-2 gap-y-0.5">
                      <span>WO/Entity: {item.entityId}</span>
                      <span>·</span>
                      <span>Oleh: {item.user.name} ({item.user.role})</span>
                      <span>·</span>
                      <span>{formatWibDateTime(item.createdAt)}</span>
                    </div>
                    {(item.conflictReason || item.lastError || item.error) && (
                      <div className="text-[11px] text-[#9B2C37] dark:text-rose-300 font-medium">
                        {item.conflictReason || item.lastError || item.error}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void retrySingleItem(item.id)}
                      disabled={!isOnline || isSyncing}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[var(--theme-bg-secondary)] hover:bg-[var(--theme-secondary-soft)] text-[var(--theme-text-primary)] dark:bg-[#2A194B] dark:hover:bg-[#35105E] dark:text-[#DAB9FF] cursor-pointer disabled:opacity-50"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeQueueItem(item.id)}
                      className="p-1.5 rounded-lg text-[var(--theme-text-muted)] hover:text-[#9B2C37] hover:bg-[#FCE9EB] dark:hover:bg-rose-950/40 cursor-pointer"
                      title="Hapus item antrean"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* 3. SYNC ACTIVITY                                                 */}
      {/* ================================================================ */}
      {activeSubSection === 'activity' && (
        <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">Sync Activity Log</h3>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
              Riwayat eksekusi latar belakang, manual sync, dan recovery
            </p>
          </div>

          {syncHistory.length === 0 ? (
            <div className="p-8 text-center rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
              <Activity className="w-8 h-8 mx-auto text-[var(--theme-text-muted)] mb-2" />
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">Belum ada riwayat aktivitas sinkronisasi.</p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] overflow-hidden bg-white dark:bg-[#160D29] text-xs">
              {syncHistory.map(hist => (
                <div key={hist.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-[var(--theme-text-primary)] dark:text-white">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          hist.status === 'success'
                            ? 'bg-[#218A63]'
                            : hist.status === 'partial'
                            ? 'bg-[#C88735]'
                            : 'bg-[#D45B66]'
                        }`}
                      />
                      <span className="truncate">{hist.details}</span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#A79BC0] flex flex-wrap gap-x-2">
                      <span>{formatWibDateTime(hist.timestamp)}</span>
                      <span>·</span>
                      <span>Durasi: {hist.durationMs}ms</span>
                      <span>·</span>
                      <span className="uppercase">{hist.trigger}</span>
                    </div>
                  </div>
                  <div className="text-[11px] font-mono font-bold text-[var(--theme-text-primary)] dark:text-[#EEDBFF] shrink-0">
                    {hist.successCount} sukses / {hist.failedCount} gagal / {hist.itemsProcessed} total
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* 4. RECOVERY & DIAGNOSTICS                                        */}
      {/* ================================================================ */}
      {activeSubSection === 'recovery' && (
        <div className="space-y-4">
          {/* Diagnostic Self-Test */}
          <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                  <Stethoscope className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                  <span>Diagnostic Test &amp; Recovery</span>
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                  Verifikasi kesehatan IndexedDB, konektivitas server API, handler sync, dan integritas antrean
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRunDiagnostic()}
                disabled={isRunningDiagnostic}
                className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Activity className={`w-3.5 h-3.5 ${isRunningDiagnostic ? 'animate-spin' : ''}`} />
                <span>{isRunningDiagnostic ? 'Menguji...' : 'Diagnostic Test'}</span>
              </button>
            </div>

            {diagnosticChecks && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {diagnosticChecks.map(chk => (
                  <div
                    key={chk.name}
                    className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                      chk.passed
                        ? 'bg-[#E4F5EC]/70 border-[#B7E4CC] text-[#218A63] dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                        : 'bg-[#FCE9EB]/80 border-[#F3C5CA] text-[#9B2C37] dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300'
                    }`}
                  >
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold">{chk.name}</div>
                      <div className="text-[11px] opacity-90">{chk.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Conflict Policy & Auto-Sync */}
          <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
            <h4 className="font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
              <span>Kebijakan Resolusi Konflik &amp; Background Sync</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 ${
                  conflictStrategy === 'server_wins'
                    ? 'bg-[var(--theme-primary-soft)] border-[var(--theme-primary)] text-[var(--theme-text-primary)] dark:bg-indigo-950/50 dark:border-indigo-500 dark:text-indigo-200'
                    : 'bg-white dark:bg-[#160D29] border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                }`}
              >
                <input
                  type="radio"
                  name="syncConflictStrategy"
                  checked={conflictStrategy === 'server_wins'}
                  onChange={() => void setConflictStrategy('server_wins')}
                  className="mt-0.5"
                />
                <div>
                  <span className="font-bold block">Server Wins (Direkomendasikan)</span>
                  <span className="text-[11px] opacity-85 block mt-0.5">
                    Melindungi pembaruan Dispatch/Leader terbaru di server dari timpaan cache lokal lama.
                  </span>
                </div>
              </label>

              <label
                className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 ${
                  conflictStrategy === 'local_wins'
                    ? 'bg-[var(--theme-primary-soft)] border-[var(--theme-primary)] text-[var(--theme-text-primary)] dark:bg-indigo-950/50 dark:border-indigo-500 dark:text-indigo-200'
                    : 'bg-white dark:bg-[#160D29] border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                }`}
              >
                <input
                  type="radio"
                  name="syncConflictStrategy"
                  checked={conflictStrategy === 'local_wins'}
                  onChange={() => void setConflictStrategy('local_wins')}
                  className="mt-0.5"
                />
                <div>
                  <span className="font-bold block">Local Wins (Tetap Lindungi Closed/Reassigned)</span>
                  <span className="text-[11px] opacity-85 block mt-0.5">
                    Mengizinkan pembaruan lapangan selama WO belum Closed/Approved/Reassigned di server.
                  </span>
                </div>
              </label>
            </div>

            <label className="pt-2 flex items-center justify-between border-t border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer">
              <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#EEDBFF]">
                Otomatis sinkronisasi di latar belakang saat koneksi pulih
              </span>
              <input
                type="checkbox"
                checked={autoSyncOnReconnect}
                onChange={e => void setAutoSyncOnReconnect(e.target.checked)}
                className="w-4 h-4 accent-[var(--theme-primary)] rounded cursor-pointer"
              />
            </label>
          </div>

          {/* JSON Backup & Safe Reset */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-3">
              <h4 className="font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#218A63] dark:text-emerald-400" />
                <span>Backup &amp; Restore Database Offline (.JSON)</span>
              </h4>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void exportBackup()}
                  className="px-3.5 py-2 rounded-xl bg-[#218A63] hover:bg-[#1A7050] text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Ekspor JSON</span>
                </button>
                <label className="px-3.5 py-2 rounded-xl bg-white hover:bg-[var(--theme-bg-secondary)] text-[var(--theme-text-primary)] border border-[var(--theme-border)] dark:bg-[#22123F] dark:hover:bg-[#2E1459] dark:text-[#EEDBFF] dark:border-[#4A258D] font-bold flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isImporting ? 'Memulihkan...' : 'Impor JSON'}</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleFileUpload}
                    className="hidden"
                    disabled={isImporting}
                  />
                </label>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#FCE9EB]/50 dark:bg-rose-950/20 border border-[#F3C5CA] dark:border-rose-900/40 flex items-center justify-between gap-3">
              <div>
                <h5 className="font-bold text-[#9B2C37] dark:text-rose-200">Reset IndexedDB Lokal</h5>
                <p className="text-[11px] text-[#9B2C37]/85 dark:text-rose-300 mt-0.5">
                  Hapus seluruh cache lokal &amp; antrean pada browser ini.
                </p>
              </div>
              {confirmResetDb ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmResetDb(false);
                      void clearLocalDatabase();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                  >
                    Konfirmasi Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetDb(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetDb(true)}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 cursor-pointer"
                >
                  Reset DB Lokal
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
