import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Navigation,
  RefreshCw,
  Wifi,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  ChevronUp,
  ChevronDown,
  LocateFixed,
  CloudUpload
} from 'lucide-react';
import {
  installerGpsTracker,
  type InstallerGpsUiSnapshot
} from '../../services/installerGpsTrackingService';
import { useToast } from '../../context/ToastContext';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';

interface InstallerGpsSyncWidgetProps {
  onRetryGps?: () => void;
  retryBusy?: boolean;
}

export const InstallerGpsSyncWidget: React.FC<InstallerGpsSyncWidgetProps> = ({
  onRetryGps,
  retryBusy = false
}) => {
  const { toast } = useToast();
  const { isHidden: hideForOverlayOrKeyboard } = useBottomNavVisibility();
  const [snap, setSnap] = useState<InstallerGpsUiSnapshot>(() => installerGpsTracker.getSnapshot());
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const unsubState = installerGpsTracker.subscribe(nextSnap => {
      setSnap(nextSnap);
    });
    const unsubToasts = installerGpsTracker.subscribeToasts(evt => {
      if (evt.type === 'success') {
        toast.success(evt.message, evt.title, {
          badge: evt.badge,
          withSound: true
        });
      } else if (evt.type === 'warning') {
        toast.warning(evt.message, evt.title, {
          badge: evt.badge,
          duration: 6000,
          withSound: true
        });
      } else if (evt.type === 'error') {
        toast.error(evt.message, evt.title, {
          badge: evt.badge,
          withSound: true
        });
      } else {
        toast.sync(evt.message, evt.title, {
          badge: evt.badge,
          withSound: false
        });
      }
    });

    return () => {
      unsubState();
      unsubToasts();
    };
  }, [toast]);

  if (!snap.active) return null;

  const isConnected = snap.stage === 'LOCATION_CONNECTED' && snap.locationStatus === 'Location Fresh';
  const isError =
    snap.stage === 'LOCATION_ERROR' ||
    snap.locationStatus === 'Permission Denied' ||
    snap.locationStatus === 'GPS Disabled' ||
    snap.locationStatus === 'No Signal';

  const pulseDotColor = isConnected
    ? 'bg-emerald-500'
    : isError
    ? 'bg-amber-500'
    : 'bg-[var(--theme-primary)] dark:bg-[#7135B5]';

  const statusPillClass = isConnected
    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-400/30'
    : isError
    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-400/35'
    : 'bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-primary-border)] dark:border-[#7135B5]/40';

  const syncIntervalSec = snap.config?.syncIntervalSeconds || 60;

  return (
    <div
      aria-hidden={hideForOverlayOrKeyboard}
      className={`fixed bottom-[76px] right-3 sm:bottom-5 sm:right-5 z-[39] flex flex-col items-end max-w-[calc(100vw-24px)] sm:max-w-[320px] transition-[transform,opacity] duration-200 ease-out ${
        hideForOverlayOrKeyboard
          ? 'translate-y-6 opacity-0 pointer-events-none'
          : 'translate-y-0 opacity-100'
      }`}
      data-testid="installer-gps-sync-widget"
    >
      {expanded && (
        <div
          id="mj-gps-sync-panel"
          className="mb-2 w-[300px] sm:w-[316px] rounded-2xl border border-[var(--theme-border)] dark:border-[#35105E] bg-white/95 dark:bg-[#160D29]/95 backdrop-blur-md shadow-xl p-3.5 text-left mj-gps-panel-enter"
        >
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--theme-border)] dark:border-[#35105E]">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${pulseDotColor}`}
                  />
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${pulseDotColor}`} />
                </span>
                <span className="text-[10px] font-bold tracking-wider uppercase text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  {snap.stageBadge}
                </span>
              </div>
              <p className="mt-0.5 text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                {snap.headline}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Perkecil panel GPS"
              className="min-w-[36px] min-h-[36px] p-1 rounded-lg hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#35105E] active:scale-95 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center cursor-pointer transition-[background-color,transform] duration-150 mj-focus-ring"
              title="Perkecil panel GPS"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-[var(--theme-text-secondary)] dark:text-[#CFC2E8]">
            {snap.detail}
          </p>

          {/* Two Strictly Decoupled Telemetry Badges */}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#22153D] border border-[var(--theme-border)] dark:border-[#35105E] px-2.5 py-1.5">
              <span className="block text-[9px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)] dark:text-[#A996CE]">
                Status Sesi
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white">
                {snap.onlineStatus === 'Online' ? (
                  <Wifi className="w-3 h-3 text-emerald-500" />
                ) : (
                  <WifiOff className="w-3 h-3 text-slate-400" />
                )}
                {snap.onlineStatus}
              </span>
            </div>

            <div className="rounded-xl bg-[var(--theme-bg)] dark:bg-[#22153D] border border-[var(--theme-border)] dark:border-[#35105E] px-2.5 py-1.5">
              <span className="block text-[9px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)] dark:text-[#A996CE]">
                Status Lokasi
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                {isConnected ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                ) : isError ? (
                  <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
                ) : (
                  <Navigation className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#7135B5] shrink-0" />
                )}
                <span className="truncate">{snap.locationStatus}</span>
              </span>
            </div>
          </div>

          {snap.latitude !== null && snap.longitude !== null && (
            <div className="mt-2 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22153D] border border-[var(--theme-border)] dark:border-[#35105E] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px]">
              <span className="font-mono text-[var(--theme-text-primary)] dark:text-[#E5D7FF] truncate">
                {snap.latitude.toFixed(6)}, {snap.longitude.toFixed(6)}
              </span>
              <span className="shrink-0 font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                ±{snap.accuracyMeters ?? '?'}m
              </span>
            </div>
          )}

          {isConnected ? (
            <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-2.5 py-1.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
              <span>Sinkronisasi otomatis aktif setiap {syncIntervalSec} detik</span>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-1.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22153D] border border-[var(--theme-border)] dark:border-[#35105E] px-2.5 py-1.5 text-[10px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CFC2E8]">
                <LocateFixed className="w-3.5 h-3.5 shrink-0 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                <span>
                  {isError
                    ? 'Aktifkan GPS & izin lokasi perangkat lalu tekan Retry GPS.'
                    : `Sinkronisasi lokasi otomatis berjalan setiap ${syncIntervalSec} detik.`}
                </span>
              </div>
              {onRetryGps && (
                <button
                  type="button"
                  data-testid="installer-gps-widget-retry-btn"
                  disabled={retryBusy || snap.isBusy}
                  onClick={onRetryGps}
                  className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A380FE] text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-[filter,transform] duration-150"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retryBusy || snap.isBusy ? 'animate-spin' : ''}`} />
                  <span>{retryBusy || snap.isBusy ? 'Menghubungkan GPS...' : 'Retry GPS'}</span>
                </button>
              )}
            </div>
          )}

          {snap.queuedPointsCount > 0 && (
            <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-amber-500/10 border border-amber-400/30 px-2.5 py-1.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
              <CloudUpload className="w-3.5 h-3.5 shrink-0" />
              <span>{snap.queuedPointsCount} koordinat antre sinkronisasi</span>
            </div>
          )}
        </div>
      )}

      {/* Compact Minimal Pill Trigger */}
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        aria-expanded={expanded}
        aria-controls="mj-gps-sync-panel"
        aria-label={`Status Live GPS Installer: ${snap.locationStatus === 'Permission Denied' ? 'Location Permission Required' : snap.locationStatus}`}
        className={`group flex items-center gap-2 rounded-2xl border px-3 py-1.5 shadow-lg backdrop-blur-md transition-[transform,filter,background-color,border-color] duration-150 hover:scale-[1.015] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A380FE] cursor-pointer ${statusPillClass}`}
        title="Status Live GPS Installer"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          <span
            className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${pulseDotColor}`}
          />
          <span className={`relative inline-flex rounded-full h-2 w-2 ${pulseDotColor}`} />
        </span>
        <MapPin className="w-3.5 h-3.5 shrink-0" />
        <span className="text-[11px] font-bold tracking-tight whitespace-nowrap">
          {snap.locationStatus === 'Permission Denied'
            ? 'Location Permission Required'
            : snap.locationStatus}
        </span>
        {snap.queuedPointsCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-[9px] font-extrabold tabular-nums">
            {snap.queuedPointsCount}
          </span>
        )}
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 opacity-75 shrink-0 transition-transform duration-150" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 opacity-75 shrink-0 transition-transform duration-150" />
        )}
      </button>
    </div>
  );
};
