import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserCodeReader, BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  Camera,
  Check,
  Flashlight,
  FlashlightOff,
  QrCode,
  RefreshCw,
  RotateCcw,
  Satellite,
  ShieldAlert,
  SwitchCamera,
  X
} from 'lucide-react';
import { useVisualViewportModal } from '../../hooks/useVisualViewportModal';
import { useModalLayer } from '../../hooks/useModalLayer';
import {
  GpsPositionSnapshot,
  GpsSignalIndicator,
  acquireCurrentDeviceGps,
  applyGeoTagWatermarkToCanvas,
  buildGpsSnapshotFromCoords,
  buildWatermarkLines
} from '../../services/geolocationService.ts';
import { resolveAreaFromCoordinates } from '../../services/reverseGeocodeService.ts';
import { isValidCoordinatePair } from '../../services/mapsService.ts';
import { drawVideoWysiwygFrame } from '../../utils/cameraCrop.ts';

export interface ParsedBarcodePayload {
  serialNumber: string;
  macAddress?: string;
  rawText: string;
  formatLabel?: string;
  capturedImageDataUrl?: string;
  captureMethod?: 'camera' | 'gallery';
}

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  woNumber?: string;
  technicianName?: string;
  customerId?: string;
  initialSerialNumber?: string;
  allowManualPhotoFallback?: boolean;
  onConfirmSerialNumber: (serialNumber: string, meta?: ParsedBarcodePayload) => void;
}

const SUPPORTED_BARCODE_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.QR_CODE,
  BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.PDF_417,
  BarcodeFormat.AZTEC
];

function createConfiguredReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, any>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_BARCODE_FORMATS);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 160,
    delayBetweenScanSuccess: 500
  });
}

export function parseDeviceBarcodePayload(rawInput: string, formatLabel?: string): ParsedBarcodePayload {
  const rawText = String(rawInput || '').trim();
  if (!rawText) {
    return { serialNumber: '', rawText: '', formatLabel };
  }

  let extractedSn = '';
  let extractedMac = '';

  if (rawText.startsWith('{') && rawText.endsWith('}')) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        const snCandidate =
          parsed.sn ??
          parsed.SN ??
          parsed.serial ??
          parsed.serialNumber ??
          parsed.serial_number ??
          parsed.gpon_sn ??
          parsed.ont_sn ??
          parsed.deviceSerialNumber;
        const macCandidate = parsed.mac ?? parsed.MAC ?? parsed.macAddress ?? parsed.ontMacAddress;
        if (typeof snCandidate === 'string' && snCandidate.trim()) {
          extractedSn = snCandidate.trim();
        }
        if (typeof macCandidate === 'string' && macCandidate.trim()) {
          extractedMac = macCandidate.trim().toUpperCase();
        }
      }
    } catch {
      // Fallback to regex parsing below
    }
  }

  if (!extractedSn) {
    const snMatch = rawText.match(
      /(?:GPON\s*)?(?:DEVICE\s*)?(?:S\/?N|SERIAL(?:\s*NO)?|SN_ONT|ONT_SN)\s*[:=]\s*([A-Za-z0-9\-_]{4,40})/i
    );
    if (snMatch?.[1]) {
      extractedSn = snMatch[1].trim();
    }
  }

  if (!extractedMac) {
    const macMatch = rawText.match(/(?:MAC(?:\s*ADDR(?:ESS)?)?)\s*[:=]\s*([0-9A-Fa-f:-]{12,17})/i);
    if (macMatch?.[1]) {
      extractedMac = macMatch[1].trim().toUpperCase();
    }
  }

  if (!extractedSn && /^https?:\/\//i.test(rawText)) {
    try {
      const url = new URL(rawText);
      const qSn =
        url.searchParams.get('sn') ||
        url.searchParams.get('SN') ||
        url.searchParams.get('serial') ||
        url.searchParams.get('serialNumber');
      if (qSn && qSn.trim()) {
        extractedSn = qSn.trim();
      }
    } catch {
      // Ignore invalid URL
    }
  }

  if (!extractedSn) {
    const firstCleanLine = rawText
      .split(/[\r\n;]+/)
      .map(part => part.trim())
      .find(Boolean);
    if (firstCleanLine) {
      extractedSn = firstCleanLine.replace(/^(?:SN|S\/N)\s+/i, '').replace(/\s+/g, '');
    }
  }

  const normalizedSn = extractedSn.replace(/\s+/g, '').toUpperCase();

  return {
    serialNumber: normalizedSn,
    macAddress: extractedMac || undefined,
    rawText,
    formatLabel
  };
}

function playScanSuccessBeep(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 250);
  } catch {
    // Audio feedback is purely optional
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  title = 'Scan Barcode / QR SN Perangkat',
  subtitle = 'Arahkan kamera ke stiker barcode SN ONT atau perangkat Wi-Fi',
  woNumber,
  technicianName = 'Teknisi MoraJaws',
  customerId,
  initialSerialNumber,
  allowManualPhotoFallback = true,
  onConfirmSerialNumber
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const scanHandledRef = useRef(false);
  const vv = useVisualViewportModal(isOpen);
  const scannerZ = useModalLayer(isOpen, {
    tier: 'nested',
    hidesBottomNav: true,
    lockScroll: true
  });

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'initializing' | 'scanning' | 'detected' | 'error'>(
    'initializing'
  );
  const [errorMessage, setErrorMessage] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);

  const [gpsState, setGpsState] = useState<GpsSignalIndicator>('WAITING_GPS');
  const [gpsSnapshot, setGpsSnapshot] = useState<GpsPositionSnapshot | null>(null);
  const [areaInfo, setAreaInfo] = useState<{ kecamatan: string; daerah: string }>({
    kecamatan: '-',
    daerah: '-'
  });
  const [nowIso, setNowIso] = useState<string>(() => new Date().toISOString());

  const [detectedPayload, setDetectedPayload] = useState<ParsedBarcodePayload | null>(null);
  const [editableSn, setEditableSn] = useState('');
  const [isCapturingManualSticker, setIsCapturingManualSticker] = useState(false);

  const reader = useMemo(() => createConfiguredReader(), []);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        navigator.geolocation.clearWatch(watchIdRef.current);
      } catch {}
      watchIdRef.current = null;
    }
  }, []);

  const stopScannerResources = useCallback(() => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {}
      controlsRef.current = null;
    }

    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {}
      });
      activeStreamRef.current = null;
    }

    if (videoRef.current) {
      const currentStream = videoRef.current.srcObject as MediaStream | null;
      if (currentStream) {
        currentStream.getTracks().forEach(track => {
          try {
            track.stop();
          } catch {}
        });
      }
      videoRef.current.srcObject = null;
    }

    try {
      BrowserCodeReader.releaseAllStreams();
    } catch {}

    setTorchSupported(false);
    setTorchEnabled(false);
  }, []);

  const gpsRef = useRef<GpsPositionSnapshot | null>(null);
  const areaRef = useRef<{ kecamatan: string; daerah: string }>({ kecamatan: '-', daerah: '-' });
  const facingModeRef = useRef<'environment' | 'user'>('environment');

  useEffect(() => {
    gpsRef.current = gpsSnapshot;
  }, [gpsSnapshot]);

  useEffect(() => {
    areaRef.current = areaInfo;
  }, [areaInfo]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    if (!gpsSnapshot || !isValidCoordinatePair(gpsSnapshot.latitude, gpsSnapshot.longitude)) return;
    let active = true;
    resolveAreaFromCoordinates(gpsSnapshot.latitude, gpsSnapshot.longitude).then(res => {
      if (active) setAreaInfo(res);
    });
    return () => {
      active = false;
    };
  }, [gpsSnapshot?.latitude, gpsSnapshot?.longitude]);

  useEffect(() => {
    if (!isOpen || cameraState === 'detected') return;
    setNowIso(new Date().toISOString());
    const id = window.setInterval(() => setNowIso(new Date().toISOString()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen, cameraState]);

  const startGpsTracking = useCallback(async () => {
    setGpsState('WAITING_GPS');
    const res = await acquireCurrentDeviceGps({ timeoutMs: 8000 });
    if (res.snapshot) {
      setGpsSnapshot(res.snapshot);
      setGpsState(res.snapshot.signalIndicator);
    } else {
      setGpsState(res.errorCode || 'GPS_UNAVAILABLE');
    }

    if (typeof navigator !== 'undefined' && navigator.geolocation && watchIdRef.current === null) {
      try {
        watchIdRef.current = navigator.geolocation.watchPosition(
          pos => {
            const snap = buildGpsSnapshotFromCoords(pos.coords);
            if (!snap) return;
            setGpsSnapshot(snap);
            setGpsState(snap.signalIndicator);
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
        );
      } catch {}
    }
  }, []);

  const captureWysiwygStickerDataUrl = useCallback(
    (includeWm: boolean): { cleanUrl?: string; watermarkedUrl?: string } => {
      const videoEl = videoRef.current;
      if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return {};
      const frame = drawVideoWysiwygFrame({
        video: videoEl,
        viewportEl: viewportRef.current,
        mirrorHorizontal: facingModeRef.current === 'user',
        maxEdge: 1400
      });
      if (!frame) return {};

      const cleanUrl = frame.canvas.toDataURL('image/jpeg', 0.86);
      if (!includeWm) {
        return { cleanUrl, watermarkedUrl: cleanUrl };
      }

      const wmCanvas = document.createElement('canvas');
      wmCanvas.width = frame.width;
      wmCanvas.height = frame.height;
      const wmCtx = wmCanvas.getContext('2d');
      if (wmCtx) {
        wmCtx.drawImage(frame.canvas, 0, 0);
        const snap = gpsRef.current;
        const area = areaRef.current;
        applyGeoTagWatermarkToCanvas(wmCanvas, {
          woNumber: woNumber || '-',
          slotTitle: 'Scan SN Perangkat',
          technicianName: technicianName || 'Teknisi MoraJaws',
          customerId: customerId || undefined,
          kecamatan: area.kecamatan,
          daerah: area.daerah,
          capturedAtIso: new Date().toISOString(),
          latitude: snap?.latitude,
          longitude: snap?.longitude,
          accuracyMeters: snap?.accuracyMeters,
          geotagStatus: snap?.geotagStatus || 'missing'
        });
      }

      return {
        cleanUrl,
        watermarkedUrl: wmCanvas.toDataURL('image/jpeg', 0.86)
      };
    },
    [woNumber, technicianName, customerId]
  );

  const handleDecodedRawText = useCallback(
    (
      rawText: string,
      formatLabel?: string,
      preCapturedWatermarkedUrl?: string
    ) => {
      if (scanHandledRef.current) return;
      const parsed = parseDeviceBarcodePayload(rawText, formatLabel);
      if (!parsed.serialNumber) return;

      const captured = preCapturedWatermarkedUrl
        ? { watermarkedUrl: preCapturedWatermarkedUrl }
        : captureWysiwygStickerDataUrl(true);

      scanHandledRef.current = true;
      playScanSuccessBeep();
      setDetectedPayload({
        ...parsed,
        capturedImageDataUrl: captured.watermarkedUrl,
        captureMethod: 'camera'
      });
      setEditableSn(parsed.serialNumber);
      setCameraState('detected');
      stopScannerResources();
    },
    [captureWysiwygStickerDataUrl, stopScannerResources]
  );

  const startLiveScanner = useCallback(
    async (targetFacing: 'environment' | 'user') => {
      stopScannerResources();
      scanHandledRef.current = false;
      setDetectedPayload(null);
      setErrorMessage('');
      setCameraState('initializing');

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setErrorMessage(
          'Browser tidak mendukung akses kamera langsung. Gunakan perangkat mobile HTTPS atau isi SN secara manual.'
        );
        return;
      }

      const videoEl = videoRef.current;
      if (!videoEl) return;

      const constraints: MediaStreamConstraints = {
        audio: false,
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      };

      try {
        const controls = await reader.decodeFromConstraints(
          constraints,
          videoEl,
          (result, _err) => {
            if (result && !scanHandledRef.current) {
              const rawText = result.getText();
              const fmt = result.getBarcodeFormat?.();
              const fmtLabel = fmt !== undefined ? BarcodeFormat[fmt] : undefined;
              handleDecodedRawText(rawText, fmtLabel);
            }
          }
        );

        controlsRef.current = controls;
        const stream = videoEl.srcObject as MediaStream | null;
        activeStreamRef.current = stream;

        if (stream) {
          const videoTrack = stream.getVideoTracks()[0];
          const caps = (videoTrack?.getCapabilities?.() as any) || {};
          setTorchSupported(Boolean(caps?.torch) || BrowserCodeReader.mediaStreamIsTorchCompatible(stream));
        }

        setCameraState('scanning');
      } catch (err: any) {
        let msg = 'Kamera barcode tidak dapat dibuka.';
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          msg =
            'Izin kamera ditolak oleh browser/perangkat. Izinkan akses kamera pada pengaturan browser lalu coba lagi.';
        } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
          msg = 'Kamera tidak terdeteksi pada perangkat ini.';
        } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
          msg = 'Kamera sedang digunakan oleh aplikasi lain. Tutup aplikasi kamera lain lalu coba lagi.';
        } else if (err?.message) {
          msg = `Gagal memulai scanner kamera: ${err.message}`;
        }
        stopScannerResources();
        setCameraState('error');
        setErrorMessage(msg);
      }
    },
    [handleDecodedRawText, reader, stopScannerResources]
  );

  useEffect(() => {
    if (!isOpen) {
      stopScannerResources();
      stopGpsWatch();
      scanHandledRef.current = false;
      setDetectedPayload(null);
      setEditableSn(String(initialSerialNumber || '').trim().toUpperCase());
      setErrorMessage('');
      setAreaInfo({ kecamatan: '-', daerah: '-' });
      return;
    }

    setEditableSn(String(initialSerialNumber || '').trim().toUpperCase());
    startGpsTracking();

    const startTimer = setTimeout(() => {
      startLiveScanner(facingMode);
    }, 60);

    return () => {
      clearTimeout(startTimer);
      stopScannerResources();
      stopGpsWatch();
    };
  }, [isOpen, facingMode, initialSerialNumber, startGpsTracking, startLiveScanner, stopGpsWatch, stopScannerResources]);

  const handleToggleTorch = async () => {
    const nextTorch = !torchEnabled;
    if (controlsRef.current?.switchTorch) {
      try {
        await controlsRef.current.switchTorch(nextTorch);
        setTorchEnabled(nextTorch);
        return;
      } catch {}
    }

    const track = activeStreamRef.current?.getVideoTracks()?.[0];
    if (track) {
      try {
        await BrowserCodeReader.mediaStreamSetTorch(track, nextTorch);
        setTorchEnabled(nextTorch);
      } catch {
        setTorchSupported(false);
      }
    }
  };

  const handleSwitchCamera = () => {
    setFacingMode(prev => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleRescan = () => {
    startLiveScanner(facingMode);
  };

  const handleCaptureStickerFromCamera = async () => {
    if (cameraState !== 'scanning' || isCapturingManualSticker) return;
    setIsCapturingManualSticker(true);
    setErrorMessage('');
    try {
      const { cleanUrl, watermarkedUrl } = captureWysiwygStickerDataUrl(true);
      if (!cleanUrl || !watermarkedUrl) {
        setErrorMessage('Frame kamera belum siap. Arahkan kamera ke stiker SN lalu coba lagi.');
        return;
      }

      try {
        const result = await reader.decodeFromImageUrl(cleanUrl);
        const rawText = result.getText();
        const fmt = result.getBarcodeFormat?.();
        const fmtLabel = fmt !== undefined ? BarcodeFormat[fmt] : undefined;
        scanHandledRef.current = false;
        handleDecodedRawText(rawText, fmtLabel, watermarkedUrl);
      } catch {
        if (allowManualPhotoFallback) {
          scanHandledRef.current = true;
          const fallbackSn = String(initialSerialNumber || '').trim().toUpperCase();
          playScanSuccessBeep();
          setDetectedPayload({
            serialNumber: fallbackSn,
            rawText: fallbackSn,
            formatLabel: 'MANUAL',
            capturedImageDataUrl: watermarkedUrl,
            captureMethod: 'camera'
          });
          setEditableSn(fallbackSn);
          setCameraState('detected');
          setErrorMessage(
            'Barcode tidak terbaca otomatis, tetapi foto stiker kamera tersimpan. Lengkapi Serial Number secara manual.'
          );
          stopScannerResources();
        } else {
          setErrorMessage(
            'Barcode tidak terbaca otomatis. Pastikan fokus tajam pada stiker SN dan pencahayaan cukup.'
          );
        }
      }
    } finally {
      setIsCapturingManualSticker(false);
    }
  };

  const handleConfirm = () => {
    const finalSn = editableSn.trim().toUpperCase();
    if (!finalSn) return;
    stopScannerResources();
    onConfirmSerialNumber(
      finalSn,
      detectedPayload
        ? { ...detectedPayload, serialNumber: finalSn, captureMethod: 'camera' }
        : { serialNumber: finalSn, rawText: finalSn, captureMethod: 'camera' }
    );
  };

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isCapturingManualSticker) {
        stopScannerResources();
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, isCapturingManualSticker, stopScannerResources, onClose]);

  const liveWatermarkLines = useMemo(
    () =>
      buildWatermarkLines({
        woNumber: woNumber || '-',
        slotTitle: 'Scan SN Perangkat',
        technicianName: technicianName || 'Teknisi MoraJaws',
        customerId: customerId || undefined,
        kecamatan: areaInfo.kecamatan,
        daerah: areaInfo.daerah,
        capturedAtIso: nowIso,
        latitude: gpsSnapshot?.latitude,
        longitude: gpsSnapshot?.longitude,
        accuracyMeters: gpsSnapshot?.accuracyMeters,
        geotagStatus: gpsSnapshot?.geotagStatus
      }),
    [woNumber, technicianName, customerId, areaInfo.kecamatan, areaInfo.daerah, nowIso, gpsSnapshot]
  );

  if (!isOpen) return null;

  const gpsStatusLabel =
    gpsState === 'GPS_ACQUIRED' && gpsSnapshot
      ? `GPS ±${Math.round(gpsSnapshot.accuracyMeters)}m`
      : gpsState === 'GPS_WEAK_SIGNAL' && gpsSnapshot
      ? `GPS Lemah ±${Math.round(gpsSnapshot.accuracyMeters)}m`
      : 'Mencari GPS...';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-scanner-modal-title"
      style={{
        zIndex: scannerZ,
        ...(vv.keyboardInset > 0 ? { paddingBottom: `${vv.keyboardInset}px` } : {})
      }}
      className="fixed inset-0 h-[100dvh] w-full flex flex-col bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] overflow-hidden select-none animate-in fade-in duration-150"
    >
      {/* Top Bar */}
      <header className="px-3.5 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 bg-[var(--theme-surface)]/95 dark:bg-[#1C0F36]/95 backdrop-blur-xl border-b border-[var(--theme-border-strong)] dark:border-[#4B2985]/70 flex items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#5B289B]/40 border border-[var(--theme-primary-border)] dark:border-[#A380FE]/40 text-[var(--theme-primary)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2
                id="barcode-scanner-modal-title"
                className="font-display font-bold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white truncate"
              >
                {title}
              </h2>
              {woNumber && (
                <span className="px-2 py-0.5 rounded bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 border border-[var(--theme-border)] dark:border-[#5D30B5]/50 font-mono text-[10px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  {woNumber}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-snug truncate">
              {subtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            stopScannerResources();
            onClose();
          }}
          aria-label="Tutup kamera scanner barcode"
          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-slate-200 dark:hover:bg-[#3A206B] border border-[var(--theme-border)] dark:border-[#5D30B5]/55 text-[var(--theme-text-primary)] dark:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* GPS Status Bar */}
      <div className="px-3.5 sm:px-5 py-1.5 bg-[var(--theme-bg-secondary)] dark:bg-[#160D29]/95 border-b border-[var(--theme-border)] dark:border-[#3D1D72] flex items-center justify-between gap-2 text-[11px] font-mono shrink-0">
        <div className="flex items-center gap-1.5 text-[var(--theme-primary-deep)] dark:text-emerald-300 font-bold">
          <Satellite className={`w-3.5 h-3.5 ${gpsState === 'WAITING_GPS' ? 'animate-pulse' : ''}`} />
          <span>{gpsStatusLabel}</span>
        </div>
        <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
          {areaInfo.kecamatan !== '-' ? `${areaInfo.kecamatan} · ${areaInfo.daerah}` : 'Kamera Langsung'}
        </span>
      </div>

      {/* Main Viewport Stage */}
      {!detectedPayload ? (
        <div
          ref={viewportRef}
          className="relative flex-1 min-h-0 w-full bg-black flex items-center justify-center overflow-hidden"
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover ${
              facingMode === 'user' ? '-scale-x-100' : ''
            } ${cameraState === 'error' ? 'hidden' : 'block'}`}
          />

          {/* Reticle Overlay */}
          {(cameraState === 'scanning' || cameraState === 'initializing') && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 pb-28">
              <div className="relative w-full max-w-[300px] h-40 sm:h-44 rounded-xl border-2 border-[#A380FE]/85 shadow-[0_0_0_9999px_rgba(16,8,36,0.52)]">
                <span className="absolute -top-1 -left-1 w-5 h-5 border-t-4 border-l-4 border-[#DAB9FF] rounded-tl-md" />
                <span className="absolute -top-1 -right-1 w-5 h-5 border-t-4 border-r-4 border-[#DAB9FF] rounded-tr-md" />
                <span className="absolute -bottom-1 -left-1 w-5 h-5 border-b-4 border-l-4 border-[#DAB9FF] rounded-bl-md" />
                <span className="absolute -bottom-1 -right-1 w-5 h-5 border-b-4 border-r-4 border-[#DAB9FF] rounded-br-md" />
                <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_10px_rgba(52,211,153,0.9)] motion-safe:animate-pulse" />
              </div>

              <span className="mt-4 px-3 py-1 rounded-full bg-[#120826]/85 border border-[#A380FE]/30 font-mono text-[10.5px] font-semibold text-white">
                {cameraState === 'initializing'
                  ? 'Mengaktifkan kamera langsung...'
                  : 'Posisikan Barcode 1D / QR Code di dalam kotak'}
              </span>
            </div>
          )}

          {/* Live Camera Controls Overlay */}
          {cameraState === 'scanning' && (
            <div className="absolute top-3 right-3 flex items-center gap-2">
              {torchSupported && (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  aria-label={torchEnabled ? 'Matikan Flash' : 'Nyalakan Flash'}
                  title={torchEnabled ? 'Matikan Senter' : 'Nyalakan Senter'}
                  className={`w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                    torchEnabled
                      ? 'bg-amber-400 text-[#160D29] border-amber-300'
                      : 'bg-[#160D29]/85 text-white border-[#A380FE]/35 hover:bg-[#26114D]'
                  }`}
                >
                  {torchEnabled ? (
                    <FlashlightOff className="w-5 h-5" />
                  ) : (
                    <Flashlight className="w-5 h-5" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleSwitchCamera}
                aria-label="Ganti kamera depan atau belakang"
                title="Ganti Kamera"
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-[#160D29]/85 border border-[#A380FE]/35 text-white hover:bg-[#26114D] flex items-center justify-center cursor-pointer transition-colors"
              >
                <SwitchCamera className="w-5 h-5 text-[#DAB9FF]" />
              </button>
            </div>
          )}

          {/* Error Notice while scanning */}
          {cameraState !== 'error' && errorMessage && (
            <div className="absolute top-3 left-3 right-28 max-w-sm rounded-xl bg-amber-950/90 border border-amber-500/60 px-3 py-2 text-xs text-amber-100 leading-snug">
              {errorMessage}
            </div>
          )}

          {/* Live Shared Watermark HUD */}
          {cameraState === 'scanning' && (
            <div
              data-testid="barcode-live-watermark-overlay"
              className="pointer-events-none absolute inset-x-0 bottom-0 px-3.5 py-2.5 bg-gradient-to-t from-[#120826]/95 via-[#120826]/80 to-transparent"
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

          {/* Camera Error + Inline Manual Fallback */}
          {cameraState === 'error' && (
            <div className="p-5 sm:p-6 text-center space-y-3.5 max-w-sm w-full">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-rose-300 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <p className="text-xs text-rose-100 leading-relaxed font-medium">
                {errorMessage}
              </p>
              <button
                type="button"
                onClick={handleRescan}
                aria-label="Coba Buka Kamera Lagi"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] dark:bg-[#7135B5] dark:hover:bg-[#8648F5] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Coba Buka Kamera Lagi</span>
              </button>

              {allowManualPhotoFallback && (
                <div className="pt-2 text-left space-y-2 border-t border-[#4B2985]/60">
                  <label
                    htmlFor="fallback-manual-sn"
                    className="block text-[11px] font-bold text-[#E8DDFF]"
                  >
                    Input Manual Serial Number (SN)
                  </label>
                  <input
                    id="fallback-manual-sn"
                    type="text"
                    value={editableSn}
                    onChange={e => setEditableSn(e.target.value.toUpperCase())}
                    placeholder="Ketik SN ONT / Perangkat"
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#1C0F36] border border-[#6A35C7]/60 font-mono font-bold text-sm text-white placeholder:text-[#A99BC8] uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#A380FE]"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Detected / Captured Preview Stage */
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto overscroll-contain bg-[var(--theme-bg)] dark:bg-[#160D29]">
          {detectedPayload.capturedImageDataUrl && (
            <div className="relative flex-1 min-h-[40dvh] bg-black flex items-center justify-center overflow-hidden">
              <img
                src={detectedPayload.capturedImageDataUrl}
                alt="Foto Stiker Barcode SN"
                className="w-full h-full max-h-[58dvh] object-contain mx-auto"
              />
            </div>
          )}

          <div className="p-4 bg-[var(--theme-surface)] dark:bg-[#1C0F36] border-t border-[var(--theme-border)] dark:border-[#4B2985]/60 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="scanned-sn-preview"
                className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white"
              >
                Serial Number (SN) {detectedPayload.formatLabel === 'MANUAL' ? 'Manual' : 'Terdeteksi'}
              </label>
              <div className="flex items-center gap-1.5">
                {detectedPayload.formatLabel && (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-bold">
                    {detectedPayload.formatLabel}
                  </span>
                )}
                {detectedPayload.macAddress && (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 border border-[var(--theme-border)] dark:border-[#5D30B5]/50 text-[var(--theme-text-secondary)] dark:text-[#E8DDFF]">
                    MAC: {detectedPayload.macAddress}
                  </span>
                )}
              </div>
            </div>

            {errorMessage && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 leading-snug">
                {errorMessage}
              </div>
            )}

            <input
              id="scanned-sn-preview"
              type="text"
              value={editableSn}
              onChange={e => setEditableSn(e.target.value.toUpperCase())}
              placeholder="Ketik / Verifikasi SN Perangkat"
              className="w-full min-h-[46px] px-3 py-2 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border-strong)] dark:border-[#6A35C7]/60 font-mono font-bold text-sm text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A380FE]"
            />

            <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-snug">
              Pastikan nilai di atas sesuai stiker GPON SN / SN perangkat Wi-Fi (bukan MAC atau Part No.). Anda bisa mengedit langsung atau Scan Ulang.
            </p>
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <footer className="px-4 py-3 pb-[max(0.95rem,env(safe-area-inset-bottom))] bg-[var(--theme-surface)]/95 dark:bg-[#1C0F36]/95 backdrop-blur-xl border-t border-[var(--theme-border-strong)] dark:border-[#4B2985]/70 flex items-center gap-2.5 shrink-0">
        {detectedPayload ? (
          <>
            <button
              type="button"
              onClick={handleRescan}
              aria-label="Scan Ulang Barcode"
              className="min-h-[48px] px-4 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-slate-200 dark:hover:bg-[#3A206B] border border-[var(--theme-border-strong)] dark:border-[#5D30B5]/55 text-[var(--theme-text-primary)] dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Scan Ulang</span>
            </button>
            <button
              type="button"
              disabled={!editableSn.trim()}
              onClick={handleConfirm}
              aria-label="Gunakan Serial Number Ini"
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>Gunakan SN Ini</span>
            </button>
          </>
        ) : cameraState === 'error' ? (
          <>
            <button
              type="button"
              onClick={() => {
                stopScannerResources();
                onClose();
              }}
              aria-label="Batal Scan Barcode"
              className="min-h-[48px] px-4 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-slate-200 dark:hover:bg-[#3A206B] border border-[var(--theme-border-strong)] dark:border-[#5D30B5]/55 text-[var(--theme-text-primary)] dark:text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Batal
            </button>
            {allowManualPhotoFallback && (
              <button
                type="button"
                disabled={!editableSn.trim()}
                onClick={handleConfirm}
                aria-label="Simpan SN Manual"
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] dark:bg-[#7135B5] dark:hover:bg-[#8648F5] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Simpan SN Manual</span>
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                stopScannerResources();
                onClose();
              }}
              aria-label="Batal Scan Barcode"
              className="min-h-[48px] px-4 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#2A154F]/85 hover:bg-slate-200 dark:hover:bg-[#3A206B] border border-[var(--theme-border-strong)] dark:border-[#5D30B5]/55 text-[var(--theme-text-primary)] dark:text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleCaptureStickerFromCamera}
              disabled={cameraState !== 'scanning' || isCapturingManualSticker}
              aria-label="Ambil Foto Stiker Barcode dari Kamera"
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] dark:bg-[#7135B5] dark:hover:bg-[#8648F5] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>{isCapturingManualSticker ? 'Membaca Foto...' : 'Ambil Foto Stiker (Kamera)'}</span>
            </button>
          </>
        )}
      </footer>
    </div>
  );
};
