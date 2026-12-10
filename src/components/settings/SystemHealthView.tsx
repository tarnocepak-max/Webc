import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  Server,
  Database,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  ShieldAlert
} from 'lucide-react';

function getGoogleSheetsStatusColorClass(params: {
  healthError: string | null;
  hasHealthData: boolean;
  configured?: boolean;
  status?: string | null;
}): string {
  if (params.healthError) {
    return 'text-rose-600 dark:text-rose-400';
  }
  if (!params.hasHealthData) {
    return 'text-sky-600 dark:text-sky-400';
  }
  if (!params.configured) {
    return 'text-amber-600 dark:text-amber-400';
  }
  const normalized = String(params.status ?? '').trim().toLowerCase();
  if (!normalized || normalized === 'connected' || normalized === 'terhubung') {
    return 'text-emerald-600 dark:text-emerald-400';
  }
  if (normalized.includes('error') || normalized.includes('fail') || normalized.includes('gagal')) {
    return 'text-rose-600 dark:text-rose-400';
  }
  if (
    normalized.includes('disconnect') ||
    normalized.includes('terputus') ||
    normalized.includes('offline') ||
    normalized.includes('unconfigured') ||
    normalized.includes('belum')
  ) {
    return 'text-amber-600 dark:text-amber-400';
  }
  return 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]';
}

export const SystemHealthView: React.FC = () => {
  const { tickets, auditLogs, googleSheetsConfig, users } = useApp();

  const [healthData, setHealthData] = useState<{
    status: string;
    server?: {
      environment?: string;
    };
    database?: {
      active?: boolean;
      primaryTarget?: string;
      status?: string;
    };
    integrations?: {
      googleSheets?: {
        configured?: boolean;
        status?: string;
        sheetName?: string;
      };
    };
    serverTime: string;
  } | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const fetchHealth = async () => {
    setIsLoading(true);
    setHealthError(null);
    try {
      const res = await fetch('/api/health', { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        setHealthData(d);
      } else {
        setHealthError(`HTTP ${res.status}`);
      }
    } catch (err: any) {
      setHealthError(err?.message || 'Koneksi /api/health gagal');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 15000);
    return () => clearInterval(interval);
  }, []);

  const recentErrors = auditLogs
    .filter(l => {
      const act = String(l.action || '').toLowerCase();
      return act.includes('failed') || act.includes('blocked') || act.includes('error');
    })
    .slice(0, 10);

  const recentAuthFailures = auditLogs
    .filter(l => l.entity === 'auth' && (String(l.action || '').toLowerCase().includes('failed') || String(l.action || '').toLowerCase().includes('blocked')))
    .slice(0, 5);

  const isBackendHealthy = !healthError && healthData?.status === 'ok';
  const dbStatusCode = healthData?.database?.status;
  const dbStatusLabel = healthError
    ? 'Gagal Memeriksa (/api/health)'
    : !healthData
    ? isLoading
      ? 'Memeriksa Koneksi...'
      : 'Menunggu /api/health'
    : healthData.database?.active || dbStatusCode === 'SUPABASE_CONNECTED'
    ? dbStatusCode === 'LOCAL_DEVELOPMENT'
      ? 'Terhubung (Mode Lokal Dev)'
      : 'Terhubung'
    : dbStatusCode === 'SUPABASE_ERROR'
    ? 'Koneksi Bermasalah'
    : 'Terputus';

  const sheetsHealth = healthData?.integrations?.googleSheets;
  const sheetsStatusLabel = healthError
    ? 'Gagal Memeriksa (/api/health)'
    : !healthData
    ? isLoading
      ? 'Memeriksa Koneksi...'
      : 'Menunggu /api/health'
    : sheetsHealth?.configured
    ? sheetsHealth.status === 'Connected' || !sheetsHealth.status
      ? 'Terhubung'
      : sheetsHealth.status
    : 'Belum Dikonfigurasi';
  const sheetsStatusColorClass = getGoogleSheetsStatusColorClass({
    healthError,
    hasHealthData: Boolean(healthData),
    configured: sheetsHealth?.configured,
    status: sheetsHealth?.status
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] dark:from-[#5B289B] dark:to-[#35105E] border border-[var(--theme-primary-border)] dark:border-transparent text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] flex items-center justify-center font-bold shadow-[0_4px_12px_rgba(var(--theme-primary-deep-rgb),0.14)] dark:shadow-[0_6px_14px_rgba(53,16,94,0.28)] shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                  healthError
                    ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                    : isBackendHealthy
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                }`}
              >
                {healthError
                  ? `Health Check Gagal (${healthError})`
                  : isBackendHealthy
                  ? 'Server & API Operasional'
                  : isLoading
                  ? 'Memeriksa Status...'
                  : 'Menunggu Respons Server'}
              </span>
            </div>
            <h2 className="text-base font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight">
              Status Sistem &amp; Koneksi
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchHealth}
          className="btn-3d-lilac px-3.5 py-2 font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh Diagnostik</span>
        </button>
      </div>

      {/* 4 Health Status Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Server Status */}
        <div className="card-3d-lavender p-4 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] uppercase">Layanan Server</span>
            <Server className={`w-4 h-4 ${healthError ? 'text-rose-600' : isBackendHealthy ? 'text-emerald-600' : 'text-amber-500'}`} />
          </div>
          <div className={`text-lg font-black flex items-center gap-1.5 ${healthError ? 'text-rose-600' : isBackendHealthy ? 'text-emerald-600' : 'text-amber-600'}`}>
            {healthError ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>
              {healthError
                ? 'Tidak Terjangkau'
                : isBackendHealthy
                ? 'Aktif & Terhubung'
                : 'Memeriksa...'}
            </span>
          </div>
          <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-mono">
            Mode: {healthData?.server?.environment || (healthError ? 'Offline' : 'Memuat...')}
          </div>
        </div>

        {/* Work Order Data Status */}
        <div className="card-3d-lavender p-4 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] uppercase">Data Work Order</span>
            <Database className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]" />
          </div>
          <div className="text-lg font-black text-[var(--theme-text-primary)] dark:text-white font-mono tabular-nums flex items-center gap-1.5">
            <span>{tickets.length} Work Orders</span>
          </div>
          <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-mono">
            Status: {dbStatusLabel}
          </div>
        </div>

        {/* Google Sheets Status */}
        <div className="card-3d-lavender p-4 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] uppercase">Sinkronisasi Google Sheets</span>
            <FileSpreadsheet className={`w-4 h-4 ${sheetsStatusColorClass}`} />
          </div>
          <div className={`text-lg font-black ${sheetsStatusColorClass}`}>
            {sheetsStatusLabel}
          </div>
          <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
            {googleSheetsConfig.spreadsheetTitle || sheetsHealth?.sheetName || googleSheetsConfig.sheetName || 'Spreadsheet belum dipilih'}
          </div>
        </div>

        {/* Access & Accounts */}
        <div className="card-3d-lavender p-4 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] uppercase">Akses &amp; Akun</span>
            <ShieldCheck className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]" />
          </div>
          <div className="text-lg font-black text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] font-mono tabular-nums">
            {users.length} Akun
          </div>
          <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
            4 role aktif
          </div>
        </div>
      </div>

      {/* Diagnostics Grid: Recent Errors & Auth Security Failures */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
        {/* Recent System Alerts */}
        <div className="card-3d-lavender p-5 rounded-2xl space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--theme-border)] dark:border-[#35105E] pb-2.5">
            <h3 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Log Peringatan &amp; Kesalahan Terbaru</span>
            </h3>
            <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-mono tabular-nums">{recentErrors.length} Tercatat</span>
          </div>

          {recentErrors.length === 0 ? (
            <div className="py-8 text-center text-emerald-600 dark:text-emerald-400 font-bold">
              Tidak ada kesalahan sistem atau anomali terkini.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {recentErrors.map(err => (
                <div key={err.id} className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] space-y-0.5">
                  <div className="flex items-center justify-between font-bold text-amber-900 dark:text-amber-200">
                    <span>{err.action}</span>
                    <span className="font-mono text-[9.5px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">{new Date(err.timestamp).toLocaleTimeString('id-ID')}</span>
                  </div>
                  <div className="text-[var(--theme-text-secondary)] dark:text-[#D9CCF2]">{err.details}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Authentication Security Monitor */}
        <div className="card-3d-lavender p-5 rounded-2xl space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--theme-border)] dark:border-[#35105E] pb-2.5">
            <h3 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-500" />
              <span>Proteksi Autentikasi &amp; Brute-Force Gate</span>
            </h3>
            <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-mono">Batas 5x Gagal</span>
          </div>

          <div className="space-y-2 pt-1">
            <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] uppercase block">
              Percobaan Login Gagal / Ditolak Terbaru:
            </span>
            {recentAuthFailures.length === 0 ? (
              <div className="text-[var(--theme-text-muted)] dark:text-[#A78BFA] text-[11px] italic">
                Tidak ada upaya login mencurigakan yang diblokir.
              </div>
            ) : (
              recentAuthFailures.map(log => (
                <div key={log.id} className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10.5px]">
                  <strong>{log.action}</strong>: {log.details}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
