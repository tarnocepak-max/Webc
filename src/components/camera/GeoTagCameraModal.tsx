import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  X,
  RotateCcw,
  Check,
  MapPin,
  RefreshCw,
  AlertTriangle,
  Satellite,
  SwitchCamera,
  ShieldAlert,
  Clock,
  ImagePlus
} from 'lucide-react';
import {
  GpsPositionSnapshot,
  GpsSignalIndicator,
  acquireCurrentDeviceGps,
  applyGeoTagWatermarkToCanvas,
  buildGpsSnapshotFromCoords,
  buildWatermarkLines,
  queryLocationPermissionStatus
} from '../../services/geolocationService.ts';
import { formatCoordinates, isValidCoordinatePair } from '../../services/mapsService.ts';
import { resolveAreaFromCoordinates } from '../../services/reverseGeocodeService.ts';
import { GeoLocationMiniMap } from '../maps/GeoLocationMiniMap.tsx';
import { TechnicalPhotoSlotKey } from '../../types/index.ts';
import { formatJakartaTimeOnly } from '../../services/workSessionService.ts';
import { useModalLayer } from '../../hooks/useModalLayer';
import { drawVideoWysiwygFrame } from '../../utils/cameraCrop.ts';
import { compressGalleryImageFile } from '../../utils/imageCompression.ts';

export interface CapturedPhotoPayload {
  slotKey: TechnicalPhotoSlotKey;
  title: string;
  fileData: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  capturedAtIso: string;
  captureMethod: 'camera' | 'gallery';
  gps?: GpsPositionSnapshot | null;
  clientCaptureId: string;
}

interface GeoTagCameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  slotKey: TechnicalPhotoSlotKey;
  slotTitle: string;
  slotHint?: string;
  woNumber: string;
  technicianName: string;
  customerName?: string;
  customerId?: string;
  allowGallery?: boolean;
  onConfirmPhoto: (payload: CapturedPhotoPayload) => Promise<void> | void;
}

export const GeoTagCameraModal: React.FC<GeoTagCameraModalProps> = ({
  isOpen,
  onClose,
  slotKey,
  slotTitle,
  slotHint,
  woNumber,
  technicianName,
  customerName,
  customerId,
  allowGallery = false,
  onConfirmPhoto
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'initializing' | 'ready' | 'error'>('initializing');
  const [cameraErrorMsg, setCameraErrorMsg] = useState<string>('');

  const [gpsState, setGpsState] = useState<GpsSignalIndicator>('WAITING_GPS');
  const [gpsSnapshot, setGpsSnapshot] = useState<GpsPositionSnapshot | null>(null);
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string>('');
  const [isRefreshingGps, setIsRefreshingGps] = useState(false);

  const [areaInfo, setAreaInfo] = useState<{ kecamatan: string; daerah: string }>({
    kecamatan: '-',
    daerah: '-'
  });
  const [nowIso, setNowIso] = useState<string>(() => new Date().toISOString());

  const [rawCapturedCanvasData, setRawCapturedCanvasData] = useState<{
    cleanDataUrl: string;
    watermarkedDataUrl: string;
    capturedAtIso: string;
    captureMethod: 'camera' | 'gallery';
    gpsAtCapture: GpsPositionSnapshot | null;
    fileSizeBytes: number;
    fileName: string;
  } | null>(null);

  const [includeWatermark, setIncludeWatermark] = useState(true);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isProcessingGallery, setIsProcessingGallery] = useState(false);
  const [galleryErrorMsg, setGalleryErrorMsg] = useState('');
  const cameraZ = useModalLayer(isOpen, {
    tier: 'nested',
    hidesBottomNav: true,
    lockScroll: true
  });

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isConfirming) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, isConfirming, onClose]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        navigator.geolocation.clearWatch(watchIdRef.current);
      } catch {}
      watchIdRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async (targetFacing: 'environment' | 'user') => {
    stopCameraStream();
    setCameraState('initializing');
    setCameraErrorMsg('');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraErrorMsg('Browser ini tidak mendukung akses kamera langsung (getUserMedia).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState('ready');
    } catch (err: any) {
      let msg = 'Kamera perangkat tidak dapat dibuka.';
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        msg = 'Izin kamera ditolak oleh pengguna atau browser. Berikan izin kamera agar dokumentasi lapangan dapat diambil langsung.';
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        msg = 'Tidak ada perangkat kamera yang terdeteksi pada perangkat ini.';
      } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
        msg = 'Kamera sedang digunakan oleh aplikasi lain.';
      } else if (err?.message) {
        msg = `Gagal membuka kamera: ${err.message}`;
      }
      setCameraState('error');
      setCameraErrorMsg(msg);
    }
  }, [stopCameraStream]);

  const startGpsTracking = useCallback(async () => {
    stopGpsWatch();
    setGpsErrorMsg('');
    setGpsState('WAITING_GPS');

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsState('GPS_UNAVAILABLE');
      setGpsErrorMsg('Perangkat tidak mendukung Geolocation GPS.');
      return;
    }

    const perm = await queryLocationPermissionStatus();
    if (perm === 'denied') {
      setGpsState('PERMISSION_DENIED');
      setGpsErrorMsg('Izin lokasi ditolak. Aktifkan izin lokasi pada browser/perangkat.');
      return;
    }

    const initial = await acquireCurrentDeviceGps({ timeoutMs: 8000, maximumAgeMs: 0 });
    if (initial.snapshot) {
      setGpsSnapshot(initial.snapshot);
      setGpsState(initial.snapshot.signalIndicator);
    } else if (initial.errorCode === 'PERMISSION_DENIED') {
      setGpsState('PERMISSION_DENIED');
      setGpsErrorMsg(initial.errorMessage || 'Izin lokasi ditolak.');
      return;
    }

    try {
      watchIdRef.current = navigator.geolocation.watchPosition(
        pos => {
          const snap = buildGpsSnapshotFromCoords(pos.coords, 'granted');
          if (snap) {
            setGpsSnapshot(snap);
            setGpsState(snap.signalIndicator);
            setGpsErrorMsg('');
          }
        },
        err => {
          if (err.code === err.PERMISSION_DENIED) {
            setGpsState('PERMISSION_DENIED');
            setGpsErrorMsg('Izin lokasi ditolak oleh pengguna.');
          } else if (!gpsSnapshot) {
            setGpsState(err.code === err.TIMEOUT ? 'GPS_WEAK_SIGNAL' : 'GPS_UNAVAILABLE');
            setGpsErrorMsg('Menunggu sinyal GPS yang lebih stabil...');
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0
        }
      );
    } catch {}
  }, [stopGpsWatch, gpsSnapshot]);

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      stopGpsWatch();
      setRawCapturedCanvasData(null);
      setAreaInfo({ kecamatan: '-', daerah: '-' });
      return;
    }

    setRawCapturedCanvasData(null);
    setIncludeWatermark(true);
    setGalleryErrorMsg('');
    startCamera(facingMode);
    startGpsTracking();

    const timer = window.setInterval(() => {
      setNowIso(new Date().toISOString());
    }, 1000);

    return () => {
      window.clearInterval(timer);
      stopCameraStream();
      stopGpsWatch();
    };
  }, [isOpen]);

  // Trigger reverse geocoding ONLY when GPS coordinates lock or move >= 50m (never blocking shutter)
  useEffect(() => {
    if (!isOpen || !gpsSnapshot || !isValidCoordinatePair(gpsSnapshot.latitude, gpsSnapshot.longitude)) {
      return;
    }
    let cancelled = false;
    resolveAreaFromCoordinates(gpsSnapshot.latitude, gpsSnapshot.longitude).then(res => {
      if (cancelled) return;
      setAreaInfo({
        kecamatan: res.kecamatan || '-',
        daerah: res.daerah || '-'
      });
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, gpsSnapshot?.latitude, gpsSnapshot?.longitude]);

  const handleToggleCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    startCamera(next);
  };

  const handleRefreshGps = async () => {
    if (isRefreshingGps) return;
    setIsRefreshingGps(true);
    setGpsErrorMsg('');
    const res = await acquireCurrentDeviceGps({ timeoutMs: 10000, maximumAgeMs: 0 });
    if (res.snapshot) {
      setGpsSnapshot(res.snapshot);
      setGpsState(res.snapshot.signalIndicator);
    } else if (res.errorCode) {
      setGpsState(res.errorCode);
      setGpsErrorMsg(res.errorMessage || 'Gagal memperbarui lokasi GPS.');
    }
    setIsRefreshingGps(false);
  };

  const handleTakePhoto = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth <= 0) return;

    let activeGps = gpsSnapshot;
    if (!activeGps) {
      const quickGps = await acquireCurrentDeviceGps({ timeoutMs: 3500, maximumAgeMs: 5000 });
      if (quickGps.snapshot) {
        activeGps = quickGps.snapshot;
        setGpsSnapshot(quickGps.snapshot);
        setGpsState(quickGps.snapshot.signalIndicator);
      }
    }

    const frame = drawVideoWysiwygFrame({
      video,
      viewportEl: viewportRef.current,
      digitalZoomScale: 1,
      mirrorHorizontal: facingMode === 'user',
      maxEdge: 1600
    });
    if (!frame) return;

    const capturedAtIso = new Date().toISOString();
    const cleanDataUrl = frame.canvas.toDataURL('image/jpeg', 0.85);

    const wmCanvas = document.createElement('canvas');
    wmCanvas.width = frame.width;
    wmCanvas.height = frame.height;
    const wmCtx = wmCanvas.getContext('2d');
    if (wmCtx) {
      wmCtx.drawImage(frame.canvas, 0, 0);
      applyGeoTagWatermarkToCanvas(wmCanvas, {
        woNumber,
        slotTitle,
        technicianName,
        customerName,
        customerId,
        kecamatan: areaInfo.kecamatan,
        daerah: areaInfo.daerah,
        capturedAtIso,
        latitude: activeGps?.latitude,
        longitude: activeGps?.longitude,
        accuracyMeters: activeGps?.accuracyMeters,
        geotagStatus: activeGps?.geotagStatus
      });
    }

    const watermarkedDataUrl = wmCanvas.toDataURL('image/jpeg', 0.86);
    const approxBytes = Math.round(((watermarkedDataUrl.split(',')[1] || '').length * 3) / 4);

    setIncludeWatermark(true);
    setRawCapturedCanvasData({
      cleanDataUrl,
      watermarkedDataUrl,
      capturedAtIso,
      captureMethod: 'camera',
      gpsAtCapture: activeGps,
      fileSizeBytes: approxBytes,
      fileName: `${woNumber}_${slotKey}_${Date.now()}.jpg`
    });
    stopCameraStream();
  };

  const handleGalleryFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !allowGallery) return;

    setGalleryErrorMsg('');
    setIsProcessingGallery(true);
    try {
      const compressed = await compressGalleryImageFile(file, {
        fallbackFileName: `${woNumber}_${slotKey}_${Date.now()}`
      });

      let activeGps = gpsSnapshot;
      if (!activeGps) {
        const quickGps = await acquireCurrentDeviceGps({ timeoutMs: 3500, maximumAgeMs: 30000 }).catch(
          () => ({ snapshot: undefined })
        );
        if (quickGps.snapshot) {
          activeGps = quickGps.snapshot;
          setGpsSnapshot(quickGps.snapshot);
          setGpsState(quickGps.snapshot.signalIndicator);
        }
      }

      const capturedAtIso = new Date().toISOString();
      let watermarkedDataUrl = compressed.fileData;
      try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Preview gagal dimuat.'));
          img.src = compressed.fileData;
        });
        const wmCanvas = document.createElement('canvas');
        wmCanvas.width = compressed.width;
        wmCanvas.height = compressed.height;
        const wmCtx = wmCanvas.getContext('2d');
        if (wmCtx) {
          wmCtx.drawImage(img, 0, 0, compressed.width, compressed.height);
          applyGeoTagWatermarkToCanvas(wmCanvas, {
            woNumber,
            slotTitle,
            technicianName,
            customerName,
            customerId,
            kecamatan: areaInfo.kecamatan,
            daerah: areaInfo.daerah,
            capturedAtIso,
            latitude: activeGps?.latitude,
            longitude: activeGps?.longitude,
            accuracyMeters: activeGps?.accuracyMeters,
            geotagStatus: activeGps?.geotagStatus
          });
          watermarkedDataUrl = wmCanvas.toDataURL('image/jpeg', 0.85);
        }
      } catch {
        watermarkedDataUrl = compressed.fileData;
      }

      // Default to clean screenshot for gallery uploads so speedtest numbers stay unobstructed
      setIncludeWatermark(false);
      setRawCapturedCanvasData({
        cleanDataUrl: compressed.fileData,
        watermarkedDataUrl,
        capturedAtIso,
        captureMethod: 'gallery',
        gpsAtCapture: activeGps || null,
        fileSizeBytes: compressed.fileSizeBytes,
        fileName: compressed.fileName
      });
      stopCameraStream();
    } catch (err: any) {
      setGalleryErrorMsg(err?.message || 'Gagal memproses gambar dari galeri.');
    } finally {
      setIsProcessingGallery(false);
    }
  };

  const handleRetake = () => {
    setRawCapturedCanvasData(null);
    setIncludeWatermark(true);
    setGalleryErrorMsg('');
    startCamera(facingMode);
    if (!gpsSnapshot) {
      startGpsTracking();
    }
  };

  const handleConfirm = async () => {
    if (!rawCapturedCanvasData || isConfirming) return;
    setIsConfirming(true);
    try {
      const chosenDataUrl = includeWatermark
        ? rawCapturedCanvasData.watermarkedDataUrl
        : rawCapturedCanvasData.cleanDataUrl;
      const approxBytes = Math.round(((chosenDataUrl.split(',')[1] || '').length * 3) / 4);
      await onConfirmPhoto({
        slotKey,
        title: slotTitle,
        fileData: chosenDataUrl,
        fileName: rawCapturedCanvasData.fileName,
        fileSizeBytes: approxBytes,
        mimeType: 'image/jpeg',
        capturedAtIso: rawCapturedCanvasData.capturedAtIso,
        captureMethod: rawCapturedCanvasData.captureMethod,
        gps: rawCapturedCanvasData.gpsAtCapture,
        clientCaptureId: `cap_${woNumber}_${slotKey}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      });
      onClose();
    } finally {
      setIsConfirming(false);
    }
  };

  const activeGpsForBanner = rawCapturedCanvasData ? rawCapturedCanvasData.gpsAtCapture : gpsSnapshot;
  const hasValidGps = Boolean(
    activeGpsForBanner && isValidCoordinatePair(activeGpsForBanner.latitude, activeGpsForBanner.longitude)
  );

  const liveWatermarkLines = useMemo(
    () =>
      buildWatermarkLines({
        woNumber,
        slotTitle,
        technicianName,
        customerName,
        customerId,
        kecamatan: areaInfo.kecamatan,
        daerah: areaInfo.daerah,
        capturedAtIso: rawCapturedCanvasData?.capturedAtIso || nowIso,
        latitude: activeGpsForBanner?.latitude,
        longitude: activeGpsForBanner?.longitude,
        accuracyMeters: activeGpsForBanner?.accuracyMeters,
        geotagStatus: activeGpsForBanner?.geotagStatus
      }),
    [
      woNumber,
      slotTitle,
      technicianName,
      customerName,
      customerId,
      areaInfo.kecamatan,
      areaInfo.daerah,
      rawCapturedCanvasData?.capturedAtIso,
      nowIso,
      activeGpsForBanner
    ]
  );

  if (!isOpen) return null;

  const isAutoLocationSlot = slotKey === 'customer_house' || slotKey === 'fat_attenuation';

  const gpsBadgeConfig = (() => {
    if (gpsState === 'GPS_ACQUIRED' && activeGpsForBanner) {
      return {
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
        label: `GPS Locked (±${Math.round(activeGpsForBanner.accuracyMeters)}m)`
      };
    }
    if (gpsState === 'GPS_WEAK_SIGNAL' && activeGpsForBanner) {
      return {
        cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/40',
        label: `GPS Weak (±${Math.round(activeGpsForBanner.accuracyMeters)}m)`
      };
    }
    if (gpsState === 'PERMISSION_DENIED') {
      return {
        cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border-rose-500/40',
        label: 'Location Permission Denied'
      };
    }
    if (gpsState === 'GPS_UNAVAILABLE') {
      return {
        cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border-rose-500/40',
        label: 'GPS Unavailable'
      };
    }
    return {
      cls: 'bg-[var(--theme-primary-soft)] dark:bg-[#5B289B]/40 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-primary-border)] dark:border-[#A380FE]/45',
      label: 'Mencari GPS...'
    };
  })();

  const previewUrl = rawCapturedCanvasData
    ? includeWatermark
      ? rawCapturedCanvasData.watermarkedDataUrl
      : rawCapturedCanvasData.cleanDataUrl
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Ambil foto ${slotTitle}`}
      style={{ zIndex: cameraZ }}
      className="fixed inset-0 h-[100dvh] w-full bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] flex flex-col overflow-hidden select-none"
    >
      {/* Top Bar */}
      <header className="px-3.5 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 bg-[var(--theme-surface)]/95 dark:bg-[#1C0F36]/95 backdrop-blur-xl border-b border-[var(--theme-border-strong)] dark:border-[#4B2985]/70 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Camera className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#A380FE] shrink-0" />
            <h3 className="font-display font-bold text-sm text-[var(--theme-text-primary)] dark:text-white truncate">
              {slotTitle}
            </h3>
          </div>
          <p className="font-mono text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
            WO: {woNumber} {slotHint ? `• ${slotHint}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          disabled={isConfirming}
          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-slate-200 dark:hover:bg-[#3A206B] border border-[var(--theme-border)] dark:border-[#5D30B5]/55 text-[var(--theme-text-primary)] dark:text-white flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
          aria-label="Tutup Kamera"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Live GPS Status Strip */}
      <div className="px-3.5 sm:px-5 py-2 bg-[var(--theme-bg-secondary)] dark:bg-[#160D29]/95 border-b border-[var(--theme-border)] dark:border-[#3D1D72] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold flex items-center gap-1.5 ${gpsBadgeConfig.cls}`}>
          <Satellite className={`w-3.5 h-3.5 ${gpsState === 'WAITING_GPS' ? 'animate-pulse' : ''}`} />
          <span>{gpsBadgeConfig.label}</span>
        </div>

        <div className="flex items-center gap-2">
          {hasValidGps && activeGpsForBanner && (
            <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums hidden xs:inline">
              {formatCoordinates(activeGpsForBanner.latitude, activeGpsForBanner.longitude)}
            </span>
          )}
          <button
            type="button"
            onClick={handleRefreshGps}
            disabled={isRefreshingGps || Boolean(rawCapturedCanvasData)}
            aria-label="Refresh GPS"
            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[var(--theme-surface)] dark:bg-[#2A154F]/85 hover:bg-[var(--theme-primary-soft)] dark:hover:bg-[#3A206B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-border-strong)] dark:border-[#6A35C7]/55 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingGps ? 'animate-spin' : ''}`} />
            <span>Refresh GPS</span>
          </button>
        </div>
      </div>

      {/* Auto WO Location Banner */}
      {isAutoLocationSlot && (
        <div className="px-3.5 sm:px-5 py-1.5 bg-[var(--theme-primary-softer)] dark:bg-[#241247]/90 border-b border-[var(--theme-primary-border)] dark:border-[#5D30B5]/60 flex items-start gap-2 text-[11px] text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] shrink-0">
          <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A380FE] shrink-0 mt-0.5" />
          <span>
            {slotKey === 'customer_house'
              ? 'Koordinat GPS dari Foto Rumah akan otomatis memperbarui Lokasi Rumah pada Work Order.'
              : 'Koordinat GPS dari Foto Redaman FAT akan otomatis memperbarui Lokasi FAT pada Work Order.'}
          </span>
        </div>
      )}

      {/* Body Stage: Fullscreen Live Viewport OR Preview Confirmation */}
      {!rawCapturedCanvasData ? (
        <div
          ref={viewportRef}
          className="relative flex-1 min-h-0 w-full bg-black flex items-center justify-center overflow-hidden"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${
              facingMode === 'user' ? '-scale-x-100' : ''
            } ${cameraState === 'ready' ? 'block' : 'hidden'}`}
          />

          {cameraState === 'initializing' && (
            <div className="flex flex-col items-center gap-2.5 text-[#E8DDFF] text-xs">
              <RefreshCw className="w-7 h-7 animate-spin text-[#A380FE]" />
              <span>Mengaktifkan kamera langsung...</span>
            </div>
          )}

          {cameraState === 'error' && (
            <div className="p-6 text-center space-y-3.5 max-w-sm">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-rose-300 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="text-xs text-rose-100 font-semibold leading-relaxed">
                {cameraErrorMsg}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] dark:bg-[#7135B5] dark:hover:bg-[#8648F5] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Coba Buka Kamera Lagi</span>
                </button>
                {allowGallery && (
                  <button
                    type="button"
                    disabled={isProcessingGallery}
                    onClick={() => galleryInputRef.current?.click()}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>{isProcessingGallery ? 'Memproses...' : 'Pilih dari Galeri'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Switch Camera Button */}
          {cameraState === 'ready' && (
            <button
              type="button"
              onClick={handleToggleCamera}
              aria-label="Ganti Kamera Depan atau Belakang"
              className="absolute top-3 right-3 min-h-[44px] px-3 py-2 rounded-xl bg-[#160D29]/85 hover:bg-[#26114D] text-white border border-[#A380FE]/35 text-xs font-semibold flex items-center gap-1.5 cursor-pointer backdrop-blur-xs"
            >
              <SwitchCamera className="w-4 h-4 text-[#DAB9FF]" />
              <span>{facingMode === 'environment' ? 'Kamera Belakang' : 'Kamera Depan'}</span>
            </button>
          )}

          {(gpsErrorMsg || galleryErrorMsg) && (
            <div className="absolute top-3 left-3 right-44 max-w-xs p-2.5 rounded-xl bg-amber-950/85 border border-amber-500/60 text-[11px] text-amber-100 flex items-start gap-2 pointer-events-none">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>{galleryErrorMsg || gpsErrorMsg}</span>
            </div>
          )}

          {/* Live Shared Watermark Preview Strip */}
          {cameraState === 'ready' && includeWatermark && (
            <div
              data-testid="camera-live-watermark-overlay"
              className="absolute inset-x-0 bottom-0 px-3.5 py-2.5 bg-gradient-to-t from-[#120826]/95 via-[#120826]/80 to-transparent pointer-events-none"
            >
              <div className="font-mono text-[10px] sm:text-[11px] font-semibold leading-snug space-y-0.5">
                {liveWatermarkLines.map((line, idx) => (
                  <div
                    key={idx}
                    style={{ color: line.color }}
                    className={`truncate ${line.dividerBefore ? 'mt-1 pt-1 border-t border-white/20' : ''}`}
                  >
                    {line.text}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto overscroll-contain bg-[var(--theme-bg)] dark:bg-[#160D29]">
          <div className="relative flex-1 min-h-[42dvh] bg-black flex items-center justify-center overflow-hidden">
            <img
              src={previewUrl}
              alt={slotTitle}
              className="w-full h-full max-h-[60dvh] object-contain mx-auto"
            />
          </div>

          {/* Metadata & MiniMap Card */}
          <div className="p-3.5 sm:p-4 bg-[var(--theme-surface)] dark:bg-[#1C0F36] border-t border-[var(--theme-border)] dark:border-[#4B2985]/60 space-y-2.5 text-xs shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A380FE]" />
                <span>Diambil: {formatJakartaTimeOnly(rawCapturedCanvasData.capturedAtIso)} WIB</span>
              </span>
              <label className="flex items-center gap-2 min-h-[36px] text-xs font-medium text-[var(--theme-text-primary)] dark:text-[#E8DDFF] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeWatermark}
                  onChange={e => setIncludeWatermark(e.target.checked)}
                  className="w-4 h-4 rounded accent-[var(--theme-primary)] dark:accent-[#A380FE]"
                />
                <span>Watermark Geotag</span>
              </label>
            </div>

            {hasValidGps && activeGpsForBanner ? (
              <GeoLocationMiniMap
                latitude={activeGpsForBanner.latitude}
                longitude={activeGpsForBanner.longitude}
                accuracyMeters={activeGpsForBanner.accuracyMeters}
                geotagStatus={activeGpsForBanner.geotagStatus}
                label={slotTitle}
                markerVariant={
                  slotKey === 'customer_house'
                    ? 'house'
                    : slotKey === 'fat_attenuation'
                    ? 'fat'
                    : 'photo'
                }
                heightClass="h-28"
                compact
              />
            ) : (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Koordinat GPS tidak tersedia pada foto ini. Status geotag dicatat sebagai{' '}
                  <strong>Geotag Missing</strong>
                  {isAutoLocationSlot ? ' dan lokasi WO tidak akan diperbarui otomatis.' : '.'}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Hidden Gallery Picker (JPEG / PNG / WebP) */}
      {allowGallery && (
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleGalleryFileChange}
          className="hidden"
          data-testid="camera-modal-gallery-input"
        />
      )}

      {/* Footer Controls */}
      <footer className="px-4 py-3 pb-[max(0.95rem,env(safe-area-inset-bottom))] bg-[var(--theme-surface)]/95 dark:bg-[#1C0F36]/95 backdrop-blur-xl border-t border-[var(--theme-border-strong)] dark:border-[#4B2985]/70 shrink-0">
        {!rawCapturedCanvasData ? (
          <div className="max-w-lg mx-auto flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="Batal Ambil Foto"
              className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-slate-200 dark:hover:bg-[#3A206B] border border-[var(--theme-border-strong)] dark:border-[#5D30B5]/55 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] text-xs font-bold cursor-pointer shrink-0"
            >
              Batal
            </button>

            {allowGallery && (
              <button
                type="button"
                disabled={isProcessingGallery}
                onClick={() => galleryInputRef.current?.click()}
                aria-label="Pilih dari Galeri"
                data-testid="camera-modal-gallery-btn"
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-[var(--theme-primary-soft)] dark:hover:bg-[#3A206B] border border-[var(--theme-border-strong)] dark:border-[#6A35C7]/55 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <ImagePlus className="w-4 h-4 shrink-0" />
                <span>{isProcessingGallery ? 'Memproses...' : 'Pilih dari Galeri'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={cameraState !== 'ready'}
              onClick={handleTakePhoto}
              aria-label="Ambil Foto Sekarang"
              className="flex-1 max-w-[240px] min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] dark:bg-[#7135B5] dark:hover:bg-[#8648F5] disabled:opacity-45 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg cursor-pointer"
            >
              <Camera className="w-5 h-5" />
              <span>Ambil Foto</span>
            </button>
          </div>
        ) : (
          <div className="max-w-lg mx-auto flex items-center gap-3">
            <button
              type="button"
              disabled={isConfirming}
              onClick={handleRetake}
              aria-label="Ulangi Foto"
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-slate-200 dark:hover:bg-[#3A206B] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] text-xs font-bold flex items-center justify-center gap-1.5 border border-[var(--theme-border-strong)] dark:border-[#5D30B5]/55 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Ulangi</span>
            </button>
            <button
              type="button"
              disabled={isConfirming}
              onClick={handleConfirm}
              aria-label="Konfirmasi dan Simpan Foto"
              className="flex-[1.5] min-h-[48px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-60"
            >
              {isConfirming ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>{isConfirming ? 'Mengunggah...' : 'Simpan Foto'}</span>
            </button>
          </div>
        )}
      </footer>
    </div>
  );
};
