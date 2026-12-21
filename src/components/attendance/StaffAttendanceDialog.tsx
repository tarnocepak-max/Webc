import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CalendarOff,
  CheckCircle2,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  AlertTriangle
} from 'lucide-react';
import { User } from '../../types/index.ts';
import type { StaffAttendanceRecord, StaffAttendanceTodayResponse } from '../../types/attendance.ts';
import { useModalLayer } from '../../hooks/useModalLayer';
import { ThemeBrandBackground } from '../common/MoraRepublicBrandVisuals';
import { acquireCurrentDeviceGps } from '../../services/geolocationService.ts';
import { installerGpsTracker } from '../../services/installerGpsTrackingService.ts';
import { isValidCoordinatePair } from '../../services/mapsService.ts';
import {
  buildClientAddressCacheKey,
  resolveAddressFromCoordinates
} from '../../services/reverseGeocodeService.ts';
import {
  INITIAL_FACE_STABILITY_STATE,
  computeCanvasCenterLuminance,
  createLocalFaceDetector,
  evaluateFaceFrameConditions,
  resetFaceStabilityState,
  type FaceSelfieValidationStatus,
  type FaceStabilityState,
  type LocalFaceDetectorHandle
} from '../../services/faceSelfieDetectionService.ts';
import {
  fetchTodayAttendance,
  formatFriendlyAttendanceError,
  generatePureUuid,
  sanitizeLegacyAttendanceLocalStorage,
  submitAttendanceCheckIn
} from '../../services/staffAttendanceService.ts';

export interface StaffAttendanceDialogProps {
  user: User;
  attendanceDateWIB: string;
  onAttendanceCompleted: (record: StaffAttendanceRecord) => void;
  onLogout: () => void;
  exemptFromCheckIn?: boolean;
  exemptionReason?: string | null;
  leaveStatus?: StaffAttendanceTodayResponse['leaveStatus'];
  nationalHoliday?: StaffAttendanceTodayResponse['nationalHoliday'];
  onExemptionAcknowledged?: () => void;
}

interface CapturedGpsState {
  status: 'acquiring' | 'ready' | 'error';
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  sourceLabel: string;
  errorMessage: string | null;
}

interface ResolvedGpsAddressState {
  status: 'idle' | 'loading' | 'ready' | 'unavailable';
  address: string | null;
  coordKey: string | null;
}

const INITIAL_GPS_ADDRESS_STATE: ResolvedGpsAddressState = {
  status: 'idle',
  address: null,
  coordKey: null
};

const ROLE_DISPLAY: Record<string, string> = {
  super_admin: 'Super Admin',
  dispatch: 'Dispatch',
  leader: 'Leader / Korlap',
  installer: 'Installer'
};

const LEAVE_BADGE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  LIBUR: {
    label: 'JADWAL LIBUR',
    badgeClass: 'bg-sky-500/15 text-sky-800 dark:text-sky-200 border-sky-500/40 dark:border-sky-400/40'
  },
  IZIN: {
    label: 'IZIN DISETUJUI',
    badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/40 dark:border-amber-400/40'
  },
  CUTI: {
    label: 'CUTI TAHUNAN',
    badgeClass: 'bg-violet-500/15 dark:bg-violet-500/20 text-violet-800 dark:text-violet-200 border-violet-500/40 dark:border-violet-400/45'
  },
  SAKIT: {
    label: 'IZIN SAKIT',
    badgeClass: 'bg-rose-500/15 text-rose-800 dark:text-rose-200 border-rose-500/40 dark:border-rose-400/40'
  }
};

export const StaffAttendanceDialog: React.FC<StaffAttendanceDialogProps> = ({
  user,
  attendanceDateWIB,
  onAttendanceCompleted,
  onLogout,
  exemptFromCheckIn = false,
  exemptionReason = null,
  leaveStatus = null,
  nationalHoliday = null,
  onExemptionAcknowledged
}) => {
  useModalLayer(true, { tier: 'critical', hidesBottomNav: true, lockScroll: true });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<LocalFaceDetectorHandle | null>(null);
  const rafRef = useRef<number | null>(null);
  const stabilityRef = useRef<FaceStabilityState>(INITIAL_FACE_STABILITY_STATE);
  const mountedRef = useRef(true);
  const hasCapturedRef = useRef(false);
  const submittingRef = useRef(false);
  const submissionAttemptIdRef = useRef<string | null>(null);
  const addressAbortRef = useRef<AbortController | null>(null);
  const addressRequestSeqRef = useRef(0);

  const [cameraStatus, setCameraStatus] = useState<'initializing' | 'streaming' | 'captured' | 'error'>('initializing');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceStatus, setFaceStatus] = useState<FaceSelfieValidationStatus>('NO_FACE');
  const [faceMessage, setFaceMessage] = useState<string>('Menyiapkan kamera depan & detektor wajah lokal...');
  const [faceWarning, setFaceWarning] = useState<boolean>(false);
  const [stabilityProgress, setStabilityProgress] = useState<number>(0);

  const [capturedSelfieUrl, setCapturedSelfieUrl] = useState<string | null>(null);
  const [gpsState, setGpsState] = useState<CapturedGpsState>({
    status: 'acquiring',
    latitude: null,
    longitude: null,
    accuracyMeters: null,
    sourceLabel: '',
    errorMessage: null
  });
  const [gpsAddressState, setGpsAddressState] = useState<ResolvedGpsAddressState>(
    INITIAL_GPS_ADDRESS_STATE
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<'submitting' | 'reconciling' | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cameraRetryNonce, setCameraRetryNonce] = useState(0);

  const stopCameraTracks = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {}
    }
  }, []);

  const closeDetector = useCallback(() => {
    if (detectorRef.current) {
      detectorRef.current.close();
      detectorRef.current = null;
    }
  }, []);

  const resetGpsAddressLookup = useCallback(() => {
    addressRequestSeqRef.current += 1;
    if (addressAbortRef.current) {
      addressAbortRef.current.abort();
      addressAbortRef.current = null;
    }
    setGpsAddressState(INITIAL_GPS_ADDRESS_STATE);
  }, []);

  // Acquire one-time GPS (reusing verified Installer snapshot when present so no duplicate GPS session starts)
  const acquireAttendanceGps = useCallback(async () => {
    resetGpsAddressLookup();
    setGpsState({
      status: 'acquiring',
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      sourceLabel: '',
      errorMessage: null
    });

    if (user.role === 'installer') {
      const snap = installerGpsTracker.getSnapshot();
      if (
        snap.active &&
        isValidCoordinatePair(snap.latitude, snap.longitude) &&
        !(Math.abs(Number(snap.latitude)) < 0.000001 && Math.abs(Number(snap.longitude)) < 0.000001)
      ) {
        if (!mountedRef.current) return;
        setGpsState({
          status: 'ready',
          latitude: Number(snap.latitude),
          longitude: Number(snap.longitude),
          accuracyMeters: snap.accuracyMeters ?? null,
          sourceLabel: 'GPS Terverifikasi (Sesi Installer)',
          errorMessage: null
        });
        return;
      }
    }

    const res = await acquireCurrentDeviceGps({ timeoutMs: 12000, maximumAgeMs: 0 });
    if (!mountedRef.current) return;

    if (!res.snapshot || !isValidCoordinatePair(res.snapshot.latitude, res.snapshot.longitude)) {
      setGpsState({
        status: 'error',
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        sourceLabel: '',
        errorMessage:
          res.errorMessage ||
          'Gagal memperoleh koordinat GPS perangkat. Aktifkan izin lokasi lalu coba lagi.'
      });
      return;
    }

    setGpsState({
      status: 'ready',
      latitude: res.snapshot.latitude,
      longitude: res.snapshot.longitude,
      accuracyMeters: res.snapshot.accuracyMeters,
      sourceLabel: 'GPS Perangkat (Check-in 1x)',
      errorMessage: null
    });
  }, [user.role, resetGpsAddressLookup]);

  const gpsAddressCoordKey =
    !exemptFromCheckIn &&
    gpsState.status === 'ready' &&
    isValidCoordinatePair(gpsState.latitude, gpsState.longitude)
      ? buildClientAddressCacheKey(Number(gpsState.latitude), Number(gpsState.longitude))
      : null;

  // Non-blocking reverse geocoding for the active GPS coordinate (device GPS or verified Installer snapshot).
  useEffect(() => {
    if (!gpsAddressCoordKey || gpsState.latitude === null || gpsState.longitude === null) {
      addressRequestSeqRef.current += 1;
      if (addressAbortRef.current) {
        addressAbortRef.current.abort();
        addressAbortRef.current = null;
      }
      setGpsAddressState(prev => (prev.status === 'idle' && !prev.address && !prev.coordKey ? prev : INITIAL_GPS_ADDRESS_STATE));
      return;
    }

    const targetLat = Number(gpsState.latitude);
    const targetLng = Number(gpsState.longitude);
    const targetKey = gpsAddressCoordKey;

    if (addressAbortRef.current) {
      addressAbortRef.current.abort();
    }
    const controller = new AbortController();
    addressAbortRef.current = controller;
    const reqSeq = ++addressRequestSeqRef.current;

    setGpsAddressState({
      status: 'loading',
      address: null,
      coordKey: targetKey
    });

    resolveAddressFromCoordinates(targetLat, targetLng, {
      signal: controller.signal
    })
      .then(result => {
        if (!mountedRef.current || controller.signal.aborted || reqSeq !== addressRequestSeqRef.current) {
          return;
        }
        if (result.aborted) return;
        if (result.resolved && result.address) {
          setGpsAddressState({
            status: 'ready',
            address: result.address,
            coordKey: targetKey
          });
        } else {
          setGpsAddressState({
            status: 'unavailable',
            address: null,
            coordKey: targetKey
          });
        }
      })
      .catch(() => {
        if (!mountedRef.current || controller.signal.aborted || reqSeq !== addressRequestSeqRef.current) {
          return;
        }
        setGpsAddressState({
          status: 'unavailable',
          address: null,
          coordKey: targetKey
        });
      });

    return () => {
      controller.abort();
      if (addressAbortRef.current === controller) {
        addressAbortRef.current = null;
      }
    };
  }, [gpsAddressCoordKey]);

  useEffect(() => {
    mountedRef.current = true;
    sanitizeLegacyAttendanceLocalStorage();
    if (!exemptFromCheckIn) {
      void acquireAttendanceGps();
    }
    return () => {
      mountedRef.current = false;
      addressRequestSeqRef.current += 1;
      if (addressAbortRef.current) {
        addressAbortRef.current.abort();
        addressAbortRef.current = null;
      }
      stopCameraTracks();
      closeDetector();
    };
  }, [exemptFromCheckIn, acquireAttendanceGps, stopCameraTracks, closeDetector]);

  // Capture JPEG snapshot cleanly from video element (mirrored horizontally to match preview)
  const captureAutomaticSelfie = useCallback((videoEl: HTMLVideoElement): string | null => {
    const rawW = videoEl.videoWidth || 640;
    const rawH = videoEl.videoHeight || 480;
    const maxDim = 720;
    const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
    const targetW = Math.max(320, Math.round(rawW * scale));
    const targetH = Math.max(240, Math.round(rawH * scale));

    const canvas = captureCanvasRef.current || document.createElement('canvas');
    captureCanvasRef.current = canvas;
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.translate(targetW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(videoEl, 0, 0, targetW, targetH);
    ctx.restore();

    return canvas.toDataURL('image/jpeg', 0.86);
  }, []);

  // Initialize front camera + local MediaPipe FaceDetector
  useEffect(() => {
    if (exemptFromCheckIn || hasCapturedRef.current) return;
    let cancelled = false;

    const startCameraAndDetector = async () => {
      stopCameraTracks();
      stabilityRef.current = resetFaceStabilityState();
      setCameraStatus('initializing');
      setCameraError(null);
      setFaceStatus('NO_FACE');
      setFaceWarning(false);
      setStabilityProgress(0);
      setFaceMessage('Mengaktifkan kamera depan & model deteksi wajah...');

      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        if (!cancelled) {
          setCameraStatus('error');
          setCameraError(
            'Akses kamera membutuhkan koneksi aman (HTTPS). Buka aplikasi melalui URL HTTPS agar absensi selfie dapat berjalan.'
          );
        }
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraStatus('error');
          setCameraError('Perangkat atau browser ini tidak mendukung akses kamera.');
        }
        return;
      }

      try {
        const [stream, detector] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'user',
              width: { ideal: 640 },
              height: { ideal: 480 }
            },
            audio: false
          }),
          detectorRef.current ? Promise.resolve(detectorRef.current) : createLocalFaceDetector()
        ]);

        if (cancelled || !mountedRef.current) {
          for (const t of stream.getTracks()) {
            try {
              t.stop();
            } catch {}
          }
          if (!detectorRef.current) {
            detector.close();
          }
          return;
        }

        mediaStreamRef.current = stream;
        detectorRef.current = detector;

        const videoEl = videoRef.current;
        if (!videoEl) {
          for (const t of stream.getTracks()) {
            try {
              t.stop();
            } catch {}
          }
          return;
        }

        videoEl.srcObject = stream;
        await videoEl.play();

        if (cancelled || !mountedRef.current) return;
        setCameraStatus('streaming');
        setFaceMessage('Posisikan wajah Anda di tengah bingkai oval.');

        let lastProcessMs = 0;
        let lastVideoTimestamp = -1;

        const runLoop = (rafNow: number) => {
          if (cancelled || !mountedRef.current || hasCapturedRef.current) return;

          const vid = videoRef.current;
          const det = detectorRef.current;
          if (!vid || !det || vid.readyState < 2 || vid.videoWidth <= 0 || vid.videoHeight <= 0) {
            rafRef.current = requestAnimationFrame(runLoop);
            return;
          }

          // ~12 fps detection cadence to keep mobile CPU lightweight
          if (rafNow - lastProcessMs < 80) {
            rafRef.current = requestAnimationFrame(runLoop);
            return;
          }
          lastProcessMs = rafNow;

          const nowPerf = Math.max(lastVideoTimestamp + 1, Math.round(performance.now()));
          lastVideoTimestamp = nowPerf;

          let detections: ReturnType<LocalFaceDetectorHandle['detectVideoFrame']> = [];
          try {
            detections = det.detectVideoFrame(vid, nowPerf);
          } catch {
            detections = [];
          }

          // Sample average luminance on small offscreen canvas
          const lumCanvas = analysisCanvasRef.current || document.createElement('canvas');
          analysisCanvasRef.current = lumCanvas;
          const sampleW = 160;
          const sampleH = 120;
          if (lumCanvas.width !== sampleW) lumCanvas.width = sampleW;
          if (lumCanvas.height !== sampleH) lumCanvas.height = sampleH;
          const lumCtx = lumCanvas.getContext('2d', { willReadFrequently: true });
          let avgLum = 120;
          if (lumCtx) {
            lumCtx.drawImage(vid, 0, 0, sampleW, sampleH);
            avgLum = computeCanvasCenterLuminance(lumCtx, sampleW, sampleH);
          }

          const evalRes = evaluateFaceFrameConditions({
            detections,
            averageLuminance: avgLum,
            frameWidth: vid.videoWidth,
            frameHeight: vid.videoHeight,
            stabilityState: stabilityRef.current,
            nowMs: Date.now()
          });

          stabilityRef.current = evalRes.nextStabilityState;
          setFaceStatus(evalRes.status);
          setFaceMessage(evalRes.feedbackMessage);
          setFaceWarning(evalRes.isWarning);
          setStabilityProgress(evalRes.progress01);

          if (evalRes.readyToAutoCapture) {
            const dataUrl = captureAutomaticSelfie(vid);
            if (dataUrl) {
              hasCapturedRef.current = true;
              submissionAttemptIdRef.current = generatePureUuid();
              setCapturedSelfieUrl(dataUrl);
              setCameraStatus('captured');
              stopCameraTracks();
              closeDetector();
              return;
            }
          }

          rafRef.current = requestAnimationFrame(runLoop);
        };

        rafRef.current = requestAnimationFrame(runLoop);
      } catch (err: any) {
        if (cancelled || !mountedRef.current) return;
        stopCameraTracks();
        console.error('[StaffAttendance][camera-init]', err);
        const errName = String(err?.name || '');
        const msg =
          errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
            ? 'Izin kamera ditolak oleh browser. Aktifkan izin Kamera pada pengaturan situs (ikon gembok di bilah alamat HTTPS) lalu tekan "Coba Aktifkan Kamera".'
            : errName === 'NotFoundError' || errName === 'DevicesNotFoundError'
            ? 'Kamera depan tidak ditemukan pada perangkat ini.'
            : errName === 'NotReadableError' || errName === 'TrackStartError'
            ? 'Kamera sedang digunakan oleh aplikasi lain. Tutup aplikasi lain lalu coba lagi.'
            : errName === 'OverconstrainedError'
            ? 'Kamera depan tidak mendukung resolusi yang diminta. Silakan muat ulang halaman.'
            : 'Gagal mengaktifkan kamera depan atau model deteksi wajah. Silakan coba lagi.';
        setCameraStatus('error');
        setCameraError(msg);
      }
    };

    void startCameraAndDetector();

    return () => {
      cancelled = true;
      stopCameraTracks();
    };
  }, [exemptFromCheckIn, cameraRetryNonce, captureAutomaticSelfie, closeDetector, stopCameraTracks]);

  const handleSafeLogout = useCallback(() => {
    stopCameraTracks();
    closeDetector();
    onLogout();
  }, [stopCameraTracks, closeDetector, onLogout]);

  // Automatic backend submission once both selfie & GPS are ready
  const executeSubmission = useCallback(
    async (explicitAttemptId?: string) => {
      if (submittingRef.current) return;
      if (!capturedSelfieUrl) return;
      if (gpsState.status !== 'ready' || gpsState.latitude === null || gpsState.longitude === null) return;

      const activeAttemptId =
        explicitAttemptId || submissionAttemptIdRef.current || generatePureUuid();
      submissionAttemptIdRef.current = activeAttemptId;

      submittingRef.current = true;
      setIsSubmitting(true);
      setSubmitPhase('submitting');
      setSubmitError(null);

      try {
        const res = await submitAttendanceCheckIn({
          attemptId: activeAttemptId,
          latitude: gpsState.latitude,
          longitude: gpsState.longitude,
          gpsAccuracy: gpsState.accuracyMeters,
          selfieDataUrl: capturedSelfieUrl,
          mimeType: 'image/jpeg',
          fileName: 'attendance_selfie.jpg',
          onPhaseChange: phase => {
            if (mountedRef.current) {
              setSubmitPhase(phase);
            }
          }
        });
        if (!mountedRef.current) return;
        onAttendanceCompleted(res.attendance);
      } catch (err: any) {
        if (!mountedRef.current) return;
        if (err?.isAuthError) {
          handleSafeLogout();
          return;
        }
        setSubmitError(formatFriendlyAttendanceError(err, 'submit-check-in'));
      } finally {
        submittingRef.current = false;
        if (mountedRef.current) {
          setIsSubmitting(false);
          setSubmitPhase(null);
        }
      }
    },
    [capturedSelfieUrl, gpsState, onAttendanceCompleted, handleSafeLogout]
  );

  useEffect(() => {
    if (
      capturedSelfieUrl &&
      gpsState.status === 'ready' &&
      !isSubmitting &&
      !submitError
    ) {
      void executeSubmission();
    }
  }, [capturedSelfieUrl, gpsState.status, isSubmitting, submitError, executeSubmission]);

  // Reconcile server state BEFORE re-uploading selfie on retry so a committed check-in after timeout never duplicates
  const handleRetrySubmission = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitPhase('reconciling');
    setSubmitError(null);

    try {
      const checkRes = await fetchTodayAttendance({ maxRetries: 0, timeoutMs: 8_000 });
      if (!mountedRef.current) return;
      if (checkRes.hasCheckedInToday && checkRes.attendance) {
        onAttendanceCompleted(checkRes.attendance);
        return;
      }
    } catch (reconcileErr: any) {
      if (!mountedRef.current) return;
      if (reconcileErr?.isAuthError) {
        submittingRef.current = false;
        setIsSubmitting(false);
        setSubmitPhase(null);
        handleSafeLogout();
        return;
      }
      // Continue to submitAttempt below if status check had transient error; backend check-in enforces idempotency
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
        setSubmitPhase(null);
      }
    }

    const activeAttemptId = submissionAttemptIdRef.current || generatePureUuid();
    submissionAttemptIdRef.current = activeAttemptId;
    void executeSubmission(activeAttemptId);
  };

  // Resets selfie, error, stability state, and attempt ID cleanly
  const handleRetakeSelfie = () => {
    if (submittingRef.current) return;
    hasCapturedRef.current = false;
    submissionAttemptIdRef.current = null;
    stabilityRef.current = resetFaceStabilityState();
    setCapturedSelfieUrl(null);
    setSubmitError(null);
    setSubmitPhase(null);
    setCameraError(null);
    setFaceStatus('NO_FACE');
    setFaceWarning(false);
    setStabilityProgress(0);
    setCameraRetryNonce(n => n + 1);
  };

  const roleLabel = ROLE_DISPLAY[user.role] || user.role;
  const normalizedLeaveType = String(leaveStatus?.leaveType || '').trim().toUpperCase();
  const leaveBadgeMeta = LEAVE_BADGE_LABELS[normalizedLeaveType] || null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-[var(--theme-bg)] dark:bg-[#160D29] px-3 pt-4 pb-28 sm:px-5 sm:py-6 sm:pb-24 flex justify-center items-start sm:items-center">
      <ThemeBrandBackground variant="login" />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mj-attendance-dialog-title"
        data-testid="staff-attendance-dialog"
        className="relative z-10 my-auto w-full max-w-md rounded-2xl bg-white/95 dark:bg-[#130A26]/95 border border-[#DDD6FE] dark:border-[#8648F5]/35 shadow-[0_24px_60px_rgba(32,12,68,0.28)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.75)] backdrop-blur-xl overflow-hidden"
      >
        {/* Compact Header */}
        <div className="px-4 py-3.5 border-b border-[var(--theme-border)] dark:border-[#3D1D72] bg-gradient-to-r from-[#F4EEFF] via-white to-[#EEF4FF] dark:from-[#26114D] dark:via-[#1B0D37] dark:to-[#221044] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#5B289B]/45 border border-[var(--theme-primary-border)] dark:border-[#A380FE]/35 flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] shrink-0">
              {exemptFromCheckIn ? <CalendarOff className="w-4.5 h-4.5" /> : <ShieldCheck className="w-4.5 h-4.5" />}
            </div>
            <div className="min-w-0">
              <h2
                id="mj-attendance-dialog-title"
                className="font-display font-extrabold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white truncate"
              >
                {exemptFromCheckIn ? 'Status Kehadiran Hari Ini' : 'Absensi Staf Harian'}
              </h2>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                {user.name} · {roleLabel} · {attendanceDateWIB} WIB
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSafeLogout}
            disabled={isSubmitting}
            className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 border border-rose-200 dark:border-rose-500/35 bg-rose-50/90 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition cursor-pointer shrink-0 disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>

        {/* Body */}
        {exemptFromCheckIn ? (
          <div className="p-4 pb-5 space-y-4" data-testid="attendance-exemption-card">
            <div className="p-4 rounded-2xl border border-[#DDD6FE] dark:border-[#4E2E8F] bg-gradient-to-br from-[#F7F3FF] to-white dark:from-[#1D1038] dark:to-[#130A26] space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {leaveBadgeMeta ? (
                  <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-extrabold tracking-wide ${leaveBadgeMeta.badgeClass}`}>
                    {leaveBadgeMeta.label}
                  </span>
                ) : nationalHoliday ? (
                  <span className="px-2.5 py-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 text-[11px] font-extrabold tracking-wide inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    HARI LIBUR NASIONAL
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 text-[11px] font-extrabold tracking-wide">
                    DIBEBASKAN CHECK-IN
                  </span>
                )}
                <span className="text-[11px] font-mono tabular-nums text-[var(--theme-text-muted)] dark:text-[#BFB2DC]">
                  {attendanceDateWIB} WIB
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                  {nationalHoliday
                    ? nationalHoliday.name
                    : leaveStatus
                    ? `Status Anda: ${normalizedLeaveType}`
                    : 'Check-In Harian Dibebaskan'}
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-relaxed">
                  {exemptionReason ||
                    leaveStatus?.notes ||
                    (nationalHoliday
                      ? `Tanggal ${attendanceDateWIB} merupakan hari libur (${nationalHoliday.name}). Check-in harian tidak diwajibkan.`
                      : 'Anda terdaftar libur/izin/cuti pada tanggal ini. Absensi selfie dan GPS dibebaskan.')}
                </p>
              </div>

              <div className="px-3 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-600/35 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500 dark:text-emerald-300" />
                <span>
                  Anda tetap dapat mengakses portal, melihat jadwal &amp; riwayat cuti, serta memperbarui profil akun tanpa check-in selfie hari ini.
                </span>
              </div>
            </div>

            <button
              type="button"
              data-testid="attendance-exemption-continue-btn"
              onClick={() => onExemptionAcknowledged?.()}
              className="w-full btn-3d-primary py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Masuk ke Portal</span>
            </button>
          </div>
        ) : (
        <div className="p-4 pb-5 space-y-3.5">
          {/* Camera Frame */}
          <div className="relative mx-auto w-full max-w-[300px] aspect-[3/4] rounded-2xl overflow-hidden bg-[#0B0618] border border-[var(--theme-border)] dark:border-[#4B2985] shadow-inner">
            {capturedSelfieUrl ? (
              <img
                src={capturedSelfieUrl}
                alt="Hasil foto absensi staf"
                className="w-full h-full object-cover"
              />
            ) : (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover -scale-x-100"
              />
            )}

            {/* Oval Face Alignment Guide & Smooth Stability Ring */}
            {cameraStatus === 'streaming' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className={`w-[64%] h-[68%] rounded-[999px] border-2 transition-colors duration-200 shadow-[0_0_0_9999px_rgba(7,4,18,0.42)] ${
                    faceStatus === 'READY_TO_CAPTURE' || faceStatus === 'STABILIZING'
                      ? 'border-emerald-400'
                      : faceWarning
                      ? 'border-amber-400'
                      : 'border-white/60'
                  }`}
                />
              </div>
            )}

            {/* Live AI Stability Indicator Strip (No countdown, no manual button) */}
            {cameraStatus === 'streaming' && (
              <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-black/50 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-100 rounded-full ${
                      faceWarning ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.round(stabilityProgress * 100)}%` }}
                  />
                </div>
                <div
                  className={`px-2.5 py-1.5 rounded-xl backdrop-blur-md text-[11px] font-semibold text-center border ${
                    faceWarning
                      ? 'bg-amber-950/80 border-amber-400/40 text-amber-100'
                      : 'bg-[#120826]/80 border-white/15 text-white'
                  }`}
                >
                  {faceMessage}
                </div>
              </div>
            )}

            {/* Initializing overlay */}
            {cameraStatus === 'initializing' && (
              <div className="absolute inset-0 bg-[#0B0618]/85 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                <div className="w-9 h-9 rounded-full border-2 border-violet-400/30 border-t-violet-300 animate-spin" />
                <p className="text-xs font-semibold text-white">Mengaktifkan Kamera Depan...</p>
                <p className="text-[11px] text-white/65">
                  Foto akan diambil otomatis saat 1 wajah stabil terdeteksi.
                </p>
              </div>
            )}

            {/* Error overlay */}
            {cameraStatus === 'error' && (
              <div className="absolute inset-0 bg-[#120822]/95 flex flex-col items-center justify-center gap-3 p-4 text-center">
                <Camera className="w-8 h-8 text-rose-400" />
                <p className="text-xs font-bold text-white">Kamera Tidak Aktif</p>
                <p className="text-[11px] text-rose-200 leading-relaxed">{cameraError}</p>
                <button
                  type="button"
                  onClick={handleRetakeSelfie}
                  className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Coba Aktifkan Kamera</span>
                </button>
              </div>
            )}

            {/* Captured overlay */}
            {cameraStatus === 'captured' && (
              <div className="absolute inset-x-2.5 bottom-2.5 px-2.5 py-1.5 rounded-xl bg-emerald-950/85 border border-emerald-400/40 text-emerald-100 text-[11px] font-semibold flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>Selfie otomatis tertangkap</span>
              </div>
            )}
          </div>

          {/* One-Time GPS Verification Row */}
          <div
            data-testid="attendance-gps-card"
            className={`px-3 py-2.5 rounded-xl border flex items-start justify-between gap-2.5 text-xs ${
              gpsState.status === 'ready'
                ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-500/35 text-emerald-900 dark:text-emerald-200'
                : gpsState.status === 'error'
                ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200 dark:border-rose-500/35 text-rose-900 dark:text-rose-200'
                : 'bg-[var(--theme-surface-soft)] dark:bg-[#1E1138] border-[var(--theme-border)] dark:border-[#4B2985] text-[var(--theme-text-primary)] dark:text-[#E8DDFF]'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-0.5">
                {gpsState.status === 'acquiring' && (
                  <p className="font-semibold text-[11px] truncate">Mengambil koordinat GPS check-in...</p>
                )}
                {gpsState.status === 'ready' && (
                  <>
                    <p className="font-bold text-[11px] truncate">{gpsState.sourceLabel}</p>
                    <p
                      data-testid="attendance-gps-coords"
                      className="font-mono text-[10px] opacity-85 truncate tabular-nums"
                    >
                      {gpsState.latitude?.toFixed(6)}, {gpsState.longitude?.toFixed(6)}
                      {gpsState.accuracyMeters !== null ? ` (±${Math.round(gpsState.accuracyMeters)}m)` : ''}
                    </p>
                    <p
                      data-testid="attendance-gps-address"
                      className="text-[10px] leading-snug text-emerald-800/85 dark:text-emerald-100/80 break-words whitespace-normal"
                    >
                      {gpsAddressState.coordKey !== gpsAddressCoordKey ||
                      gpsAddressState.status === 'idle' ||
                      gpsAddressState.status === 'loading'
                        ? 'Mencari alamat...'
                        : gpsAddressState.status === 'ready' && gpsAddressState.address
                        ? `Alamat: ${gpsAddressState.address}`
                        : 'Alamat tidak tersedia'}
                    </p>
                  </>
                )}
                {gpsState.status === 'error' && (
                  <p className="text-[11px] font-semibold leading-snug">{gpsState.errorMessage}</p>
                )}
              </div>
            </div>

            {gpsState.status === 'error' && (
              <button
                type="button"
                onClick={() => void acquireAttendanceGps()}
                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold shrink-0 cursor-pointer hover:bg-rose-500 transition"
              >
                Ulangi GPS
              </button>
            )}
            {gpsState.status === 'acquiring' && (
              <div className="w-4 h-4 border-2 border-current/25 border-t-current rounded-full animate-spin shrink-0 mt-0.5" />
            )}
            {gpsState.status === 'ready' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-300 shrink-0 mt-0.5" />
            )}
          </div>

          {/* Submission Progress or Error */}
          {isSubmitting && (
            <div className="px-3 py-2.5 rounded-xl bg-violet-50 dark:bg-violet-950/45 border border-violet-200 dark:border-violet-500/35 flex items-center justify-center gap-2 text-xs font-bold text-violet-900 dark:text-violet-100">
              <div className="w-4 h-4 border-2 border-violet-400/35 border-t-violet-500 dark:border-t-violet-200 rounded-full animate-spin" />
              <span>
                {submitPhase === 'reconciling'
                  ? 'Memeriksa status absensi di server...'
                  : 'Menyimpan absensi ke server MoraJaws...'}
              </span>
            </div>
          )}

          {submitError && (
            <div
              data-testid="attendance-submit-error"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/45 border border-rose-200 dark:border-rose-500/40 space-y-2.5"
            >
              <div className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{submitError}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 justify-end pt-0.5">
                <button
                  type="button"
                  data-testid="attendance-retake-btn"
                  onClick={handleRetakeSelfie}
                  disabled={isSubmitting}
                  className="btn-3d-lilac px-3 py-2 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  Ambil Ulang Foto
                </button>
                <button
                  type="button"
                  data-testid="attendance-retry-btn"
                  onClick={handleRetrySubmission}
                  disabled={gpsState.status !== 'ready' || !capturedSelfieUrl || isSubmitting}
                  className="btn-3d-primary px-3 py-2 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  Kirim Ulang
                </button>
              </div>
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
};
