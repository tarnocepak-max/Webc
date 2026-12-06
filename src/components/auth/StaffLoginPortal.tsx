import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp, PendingInstallerAuthPayload } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import { useAnimation } from '../../context/AnimationContext';
import { useModalLayer } from '../../hooks/useModalLayer';
import { MoraJawsLogo } from '../common/MoraJawsLogo';
import { ThemeBrandBackground } from '../common/MoraRepublicBrandVisuals';
import { MoraRocketMark } from '../common/branding/MoraRocketMark';
import { INSTALLER_AUTO_GPS_STAGE_LABELS } from '../../services/installerGpsTrackingService';
import { safeLocalStorageGet, safeLocalStorageRemove, safeLocalStorageSet } from '../../utils/safeStorage';
import { UserRole } from '../../types/index.ts';
import {
  Lock,
  User as UserIcon,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  Server,
  KeyRound,
  CheckCircle2,
  Check,
  X,
  Navigation,
  Loader2,
  RotateCcw
} from 'lucide-react';
import { resetPasswordWithToken } from '../../services/authService';
import { MAX_PASSWORD_LENGTH, validateStrongPasswordClient } from '../../utils/passwordPolicy';

const REMEMBERED_IDENTIFIER_STORAGE_KEY = 'morajaws_remembered_identifier';

export const INSTALLER_CONFIRMATION_STAGE_LABELS = {
  initializingSession: 'Menginisialisasi sesi Installer...',
  openingPortal: 'Membuka Portal Installer...'
} as const;

interface StaffLoginPortalProps {
  onLoginSuccess?: (role: UserRole) => void;
}

export const StaffLoginPortal: React.FC<StaffLoginPortalProps> = ({ onLoginSuccess }) => {
  const {
    login,
    completePreAuthenticatedInstallerLogin,
    loginFlashError,
    clearLoginFlashError
  } = useApp();
  const { toast } = useToast();
  const { startLoading, stopLoading, startFloatingLoading, showGlobalError } = useAnimation();

  const [username, setUsername] = useState<string>(() => {
    if (loginFlashError?.identifier) return loginFlashError.identifier;
    return safeLocalStorageGet(REMEMBERED_IDENTIFIER_STORAGE_KEY) || '';
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorActionHint, setErrorActionHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeStageLabel, setActiveStageLabel] = useState<string | null>(null);
  const loginInFlightRef = useRef(false);
  const [rememberSession, setRememberSession] = useState(true);

  // Two-step Installer confirmation dialog state (Step B & Step C)
  const [pendingInstallerAuth, setPendingInstallerAuth] = useState<PendingInstallerAuthPayload | null>(null);
  const [isConfirmingPortal, setIsConfirmingPortal] = useState(false);
  const [confirmStageLabel, setConfirmStageLabel] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmActionHint, setConfirmActionHint] = useState<string | null>(null);
  const confirmInFlightRef = useRef(false);

  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const [tokenMode, setTokenMode] = useState(false);
  const [tokenIdentifier, setTokenIdentifier] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [tokenNewPassword, setTokenNewPassword] = useState('');
  const [tokenConfirmPassword, setTokenConfirmPassword] = useState('');
  const [showTokenNewPassword, setShowTokenNewPassword] = useState(false);
  const [tokenSubmitting, setTokenSubmitting] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [tokenSuccess, setTokenSuccess] = useState<string | null>(null);

  const isConfirmDialogOpen = Boolean(pendingInstallerAuth);
  const confirmDialogZ = useModalLayer(isConfirmDialogOpen, {
    tier: 'confirm',
    lockScroll: true
  });

  useEffect(() => {
    const initialIdentifier = (
      loginFlashError?.identifier ||
      safeLocalStorageGet(REMEMBERED_IDENTIFIER_STORAGE_KEY) ||
      ''
    ).trim();
    if (initialIdentifier && !username) {
      setUsername(initialIdentifier);
    }
  }, [loginFlashError?.identifier]);

  const tokenPolicy = validateStrongPasswordClient(tokenNewPassword, {
    username: tokenIdentifier.trim()
  });

  const handleUsernameChange = (nextVal: string) => {
    setUsername(nextVal);
    if (error) setError(null);
    if (errorActionHint) setErrorActionHint(null);
  };

  const handleTokenResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTokenError(null);
    setTokenSuccess(null);

    if (!tokenIdentifier.trim() || !resetTokenInput.trim()) {
      setTokenError('Username/email dan token reset satu-kali wajib diisi.');
      return;
    }
    if (!tokenPolicy.valid) {
      setTokenError(tokenPolicy.error || 'Kata sandi baru belum memenuhi kebijakan keamanan.');
      return;
    }
    if (tokenNewPassword !== tokenConfirmPassword) {
      setTokenError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setTokenSubmitting(true);
    try {
      const res = await resetPasswordWithToken({
        identifier: tokenIdentifier.trim(),
        token: resetTokenInput.trim(),
        newPassword: tokenNewPassword,
        confirmPassword: tokenConfirmPassword
      });
      if (!res.ok || !res.data?.success) {
        setTokenError(res.data?.error || 'Token reset tidak valid atau telah kedaluwarsa.');
        return;
      }
      setTokenSuccess('Kata sandi baru berhasil ditetapkan. Silakan login dengan kata sandi baru Anda.');
      toast.success('Kata sandi berhasil diperbarui melalui token pemulihan.', 'Reset Berhasil');
      setUsername(tokenIdentifier.trim());
      setPassword('');
      setResetTokenInput('');
      setTokenNewPassword('');
      setTokenConfirmPassword('');
      setTokenMode(false);
    } catch (err: any) {
      setTokenError(err?.message || 'Gagal menghubungi server pemulihan sandi.');
    } finally {
      setTokenSubmitting(false);
    }
  };

  const handleCancelInstallerConfirmation = () => {
    if (confirmInFlightRef.current || isConfirmingPortal) return;
    const cancelledPayload = pendingInstallerAuth;
    setPendingInstallerAuth(null);
    setConfirmError(null);
    setConfirmActionHint(null);
    setConfirmStageLabel(null);
    stopLoading({ immediate: true });

    if (cancelledPayload?.accessToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cancelledPayload.accessToken}`
        }
      }).catch(() => {});
    }
  };

  useEffect(() => {
    if (!isConfirmDialogOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmInFlightRef.current && !isConfirmingPortal) {
        handleCancelInstallerConfirmation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isConfirmDialogOpen, isConfirmingPortal]);

  // Step C — Installer GPS Pairing + Operational Sync with Inline Compact Loading ONLY
  const handleConfirmAndContinueInstaller = async () => {
    if (confirmInFlightRef.current || isConfirmingPortal || !pendingInstallerAuth) return;

    confirmInFlightRef.current = true;
    setIsConfirmingPortal(true);
    setConfirmError(null);
    setConfirmActionHint(null);

    let stopFloating = startFloatingLoading(
      'installer_pairing_stage',
      INSTALLER_CONFIRMATION_STAGE_LABELS.initializingSession
    );
    const setCompactStage = (label: string) => {
      setConfirmStageLabel(label);
      stopFloating();
      stopFloating = startFloatingLoading('installer_pairing_stage', label);
    };

    try {
      // Stage 1: Validate authenticated Installer session
      setCompactStage(INSTALLER_CONFIRMATION_STAGE_LABELS.initializingSession);
      if (!pendingInstallerAuth.user?.id || pendingInstallerAuth.user.role !== 'installer') {
        throw {
          message: 'Sesi autentikasi Installer tidak valid. Silakan login kembali.',
          requireRelogin: true
        };
      }

      const authHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(pendingInstallerAuth.accessToken
          ? { Authorization: `Bearer ${pendingInstallerAuth.accessToken}` }
          : {})
      };
      const sessionRes = await fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'include',
        headers: authHeaders
      });
      const sessionJson = await sessionRes.json().catch(() => null);
      if (!sessionRes.ok || !sessionJson?.authenticated || sessionJson?.user?.role !== 'installer') {
        throw {
          message: 'Sesi login Installer telah berakhir atau tidak tervalidasi. Silakan login ulang.',
          requireRelogin: true
        };
      }

      const activeSessionId =
        String(sessionJson?.session?.sessionId || pendingInstallerAuth.sessionId || '').trim();

      // Stage 2: Open Attendance Gate / Installer Portal immediately while GPS pairing runs in background
      setCompactStage(INSTALLER_CONFIRMATION_STAGE_LABELS.openingPortal);
      const completeRes = await completePreAuthenticatedInstallerLogin({
        ...pendingInstallerAuth,
        sessionId: activeSessionId || pendingInstallerAuth.sessionId || ''
      });

      if (!completeRes.success || !completeRes.user) {
        throw {
          message: completeRes.error || 'Gagal membuka Portal Installer.'
        };
      }

      stopFloating();
      setPendingInstallerAuth(null);
      setConfirmError(null);
      setConfirmActionHint(null);
      toast.success(`Selamat datang kembali, ${completeRes.user.name}!`, 'LOGIN BERHASIL');
      onLoginSuccess?.('installer');
    } catch (err: any) {
      stopFloating();
      const errMsg =
        err?.message || 'Gagal mengonfirmasi sesi Installer. Silakan coba lagi.';
      const hint = err?.actionHint || null;
      toast.error(errMsg, 'Konfirmasi Sesi Gagal');

      if (err?.requireRelogin) {
        setPendingInstallerAuth(null);
        setError(errMsg);
      } else {
        setConfirmError(errMsg);
        setConfirmActionHint(hint);
      }
    } finally {
      confirmInFlightRef.current = false;
      setIsConfirmingPortal(false);
      setConfirmStageLabel(null);
    }
  };

  // Step A — Clean Authentication (No GPS calls or GPS blocking pre-login)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginInFlightRef.current) return;
    setError(null);
    setErrorActionHint(null);
    clearLoginFlashError();

    const cleanUser = username.trim();
    if (!cleanUser) {
      setError('Nama pengguna atau alamat email wajib diisi.');
      return;
    }
    if (!password) {
      setError('Kata sandi wajib diisi.');
      return;
    }

    if (rememberSession) {
      safeLocalStorageSet(REMEMBERED_IDENTIFIER_STORAGE_KEY, cleanUser);
    } else {
      safeLocalStorageRemove(REMEMBERED_IDENTIFIER_STORAGE_KEY);
    }

    loginInFlightRef.current = true;
    setLoading(true);
    setActiveStageLabel(INSTALLER_AUTO_GPS_STAGE_LABELS.verifying_account);
    let stopFloating = startFloatingLoading(
      'staff_auth_stage',
      INSTALLER_AUTO_GPS_STAGE_LABELS.verifying_account
    );

    try {
      const res = await login(cleanUser, password, {
        deferInstallerPortalEntry: true,
        onStageChange: stageLabel => {
          setActiveStageLabel(stageLabel);
          stopFloating();
          stopFloating = startFloatingLoading('staff_auth_stage', stageLabel);
        }
      });

      if (res.success && res.pendingInstallerConfirmation && res.pendingInstallerPayload) {
        stopFloating();
        stopLoading({ immediate: true });
        setConfirmError(null);
        setConfirmActionHint(null);
        setPendingInstallerAuth(res.pendingInstallerPayload);
        return;
      }

      if (res.success && res.user) {
        stopFloating();
        if (res.user.mustChangePassword) {
          stopLoading({ immediate: true });
        } else if (res.user.role !== 'installer') {
          startLoading({
            fullScreen: true,
            title: 'Preparing Workspace',
            subtitle: 'Synchronizing Session & Operational Data'
          });
        }
        toast.success(`Selamat datang kembali, ${res.user.name}!`, 'LOGIN BERHASIL');
        onLoginSuccess?.(res.user.role);
      } else {
        stopFloating();
        stopLoading({ immediate: true });
        const errorMsg =
          res.error || 'Kredensial login tidak valid. Pastikan nama pengguna dan kata sandi benar.';
        setError(errorMsg);
        setErrorActionHint(res.actionHint || null);
        toast.error(errorMsg, 'Login Gagal');

        const dbOutageErrorCodes = new Set([
          'DATABASE_UNAVAILABLE',
          'SUPABASE_NOT_CONFIGURED',
          'INVALID_SUPABASE_CONFIG',
          'DATABASE_STARTING_UP',
          'DATABASE_TIMEOUT',
          'DATABASE_UNREACHABLE',
          'SCHEMA_NOT_INITIALIZED',
          'DATABASE_AUTH_ERROR',
          'DATABASE_PERMISSION_ERROR',
          'DATABASE_QUERY_ERROR',
          'SESSION_PERSIST_FAILED',
          'TRACKING_SESSION_INIT_FAILED',
          'RLS_PERMISSION_DENIED',
          'SERVER_INIT_ERROR',
          'HTML_PROXY_ERROR',
          'HTML_WARMUP_ERROR'
        ]);
        const normalizedCode = String(res.errorCode || '').trim().toUpperCase();
        const normalizedDiagCode = String(res.diagnosticCode || '').trim().toUpperCase();
        const isDbOutageError =
          dbOutageErrorCodes.has(normalizedCode) || dbOutageErrorCodes.has(normalizedDiagCode);
        const isNetworkOrTimeoutError =
          res.errorCode === 'auth/network-request-failed' ||
          res.errorCode === 'NETWORK_OFFLINE' ||
          normalizedCode === 'NETWORK_ERROR' ||
          normalizedCode === 'TIMEOUT';
        const techDetails = res.technicalDetails || errorMsg;
        const backendErrorCode = res.diagnosticCode || res.errorCode;

        if (res.errorCode === 'ACCOUNT_NOT_FOUND' || res.errorCode === 'auth/user-not-found') {
          showGlobalError({
            errorCode: 'MJ-AUTH-002',
            backendErrorCode,
            requestId: res.requestId,
            module: 'Authentication',
            operation: 'User Lookup',
            description: 'Akun tidak terdaftar pada direktori internal MoraJaws.',
            message: 'Hubungi Superadmin untuk mendapatkan akses MoraJaws.',
            technicalDetails: techDetails,
            severity: 'MEDIUM',
            status: 'OPEN'
          });
        } else if (res.errorCode === 'ACCOUNT_LOCKED' || res.errorCode === 'auth/too-many-requests') {
          showGlobalError({
            errorCode: 'MJ-AUTH-LOCK',
            backendErrorCode,
            requestId: res.requestId,
            module: 'Authentication',
            operation: 'Brute Force Protection',
            description: 'Akun dikunci sementara karena terlalu banyak percobaan gagal.',
            message: 'Terlalu banyak percobaan login gagal. Akun dikunci sementara demi keamanan.',
            technicalDetails: techDetails,
            severity: 'HIGH',
            status: 'OPEN'
          });
        } else if (res.errorCode === 'ACCOUNT_DISABLED' || res.errorCode === 'auth/user-disabled') {
          showGlobalError({
            errorCode: 'MJ-AUTH-DISABLED',
            backendErrorCode,
            requestId: res.requestId,
            module: 'Authentication',
            operation: 'Account Status Check',
            description: 'Akun dinonaktifkan.',
            message: 'Akun Anda telah dinonaktifkan oleh Administrator. Hubungi Superadmin.',
            technicalDetails: techDetails,
            severity: 'HIGH',
            status: 'OPEN'
          });
        } else if (
          res.errorCode === 'MJ-AUTH-001' ||
          res.errorCode === 'AUTH_INVALID_CREDENTIALS' ||
          res.errorCode === 'INVALID_CREDENTIALS' ||
          res.errorCode === 'auth/wrong-password'
        ) {
          showGlobalError({
            errorCode: 'MJ-AUTH-001',
            backendErrorCode,
            requestId: res.requestId,
            module: 'Authentication',
            operation: 'Staff Credential Login',
            description: 'Autentikasi gagal. Kredensial tidak cocok.',
            message: 'Autentikasi gagal. Kredensial tidak cocok.',
            technicalDetails: techDetails,
            severity: 'MEDIUM',
            status: 'OPEN'
          });
        } else if (isDbOutageError) {
          showGlobalError({
            errorCode: 'MJ-DB-001',
            backendErrorCode,
            requestId: res.requestId,
            module: 'Authentication',
            operation: 'Database Connectivity',
            description: 'Database Supabase PostgreSQL tidak dapat dijangkau.',
            message: errorMsg,
            technicalDetails: techDetails,
            severity: 'HIGH',
            status: 'OPEN'
          });
        } else if (isNetworkOrTimeoutError) {
          showGlobalError({
            errorCode: 'MJ-NET-001',
            backendErrorCode,
            requestId: res.requestId,
            module: 'Authentication',
            operation: 'Staff Network Connection',
            description:
              normalizedCode === 'TIMEOUT'
                ? 'Permintaan autentikasi melebihi batas waktu.'
                : 'Koneksi jaringan terputus.',
            message: errorMsg,
            technicalDetails: techDetails,
            severity: 'HIGH',
            status: 'OPEN'
          });
        } else {
          showGlobalError({
            errorCode: 'MJ-AUTH-004',
            backendErrorCode,
            requestId: res.requestId,
            module: 'Authentication',
            operation: 'Staff Authentication',
            description: 'Kendala autentikasi akun staf.',
            message: errorMsg,
            technicalDetails: techDetails,
            severity: 'MEDIUM',
            status: 'OPEN'
          });
        }
      }
    } catch (err: any) {
      stopFloating();
      stopLoading({ immediate: true });
      const errTxt = err?.message || 'Terjadi gangguan saat menghubungkan ke server autentikasi.';
      setError(errTxt);
      toast.error(errTxt, 'Login Gagal');
      showGlobalError({
        errorCode: 'MJ-SYS-001',
        module: 'Authentication',
        operation: 'Staff Login Exception',
        description: 'Gagal menghubungi sistem autentikasi.',
        message: 'Gagal menghubungi sistem autentikasi.',
        technicalDetails: errTxt,
        severity: 'HIGH',
        status: 'OPEN'
      });
    } finally {
      loginInFlightRef.current = false;
      setLoading(false);
      setActiveStageLabel(null);
    }
  };

  const confirmationDialogNode =
    isConfirmDialogOpen && pendingInstallerAuth ? (
      <div
        role="presentation"
        style={{ zIndex: confirmDialogZ }}
        onClick={() => {
          if (!isConfirmingPortal) handleCancelInstallerConfirmation();
        }}
        className="fixed inset-0 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="installer-login-confirm-title"
          aria-describedby="installer-login-confirm-desc"
          data-testid="installer-login-confirmation-dialog"
          onClick={e => e.stopPropagation()}
          className="relative w-full max-w-md rounded-2xl bg-white/95 dark:bg-[#0D0A28]/95 border border-[var(--theme-primary-border)] dark:border-white/[0.16] shadow-[0_24px_60px_-12px_rgba(67,56,202,0.3)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl overflow-hidden animate-in zoom-in-95 duration-150"
        >
          <div className="h-1 w-full bg-gradient-to-r from-[#7135B5] via-[#A380FE] to-[#10B981]" />

          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 dark:bg-emerald-500/20 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="installer-login-confirm-title"
                  className="font-display font-bold text-base text-[#1E1B3A] dark:text-white"
                >
                  Login Berhasil
                </h2>
                <p
                  id="installer-login-confirm-desc"
                  className="text-xs sm:text-[13px] text-[var(--theme-text-secondary)] dark:text-white/80 leading-relaxed mt-1"
                >
                  Selamat Bekerja Team. Lanjutkan untuk membuka Portal Installer.
                </p>
                <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F4F1FF] dark:bg-white/[0.08] border border-[#DDD6FE] dark:border-white/[0.12] text-[11px] font-semibold text-[#4C1D95] dark:text-purple-200">
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {pendingInstallerAuth.user.name}
                    {pendingInstallerAuth.user.area ? ` • ${pendingInstallerAuth.user.area}` : ''}
                  </span>
                </div>
              </div>
            </div>

            {isConfirmingPortal && confirmStageLabel && (
              <div
                data-testid="installer-confirm-inline-loading"
                className="px-3.5 py-2.5 rounded-xl bg-[#F4F1FF] dark:bg-[#19123B]/90 border border-[#DDD6FE] dark:border-violet-400/30 flex items-center gap-2.5 text-xs text-[#4C1D95] dark:text-cyan-100"
              >
                <Loader2 className="w-4 h-4 text-[#7C3AED] dark:text-cyan-300 animate-spin shrink-0" />
                <span className="font-semibold truncate">{confirmStageLabel}</span>
              </div>
            )}

            {confirmError && !isConfirmingPortal && (
              <div
                role="alert"
                data-testid="installer-confirm-error"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="font-semibold leading-snug">{confirmError}</div>
                  {confirmActionHint && (
                    <p className="text-[11px] text-rose-700/90 dark:text-rose-200/80 leading-snug">
                      {confirmActionHint}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                data-testid="installer-confirm-cancel-btn"
                disabled={isConfirmingPortal}
                onClick={handleCancelInstallerConfirmation}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--theme-border-strong)] dark:border-white/[0.16] bg-[var(--theme-surface-soft)] dark:bg-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.12] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white/90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Batal
              </button>

              <button
                type="button"
                data-testid="installer-confirm-continue-btn"
                disabled={isConfirmingPortal}
                onClick={handleConfirmAndContinueInstaller}
                className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[#7C3AED] via-[#6D28D9] to-[#4F46E5] hover:brightness-110 border border-purple-300/40 shadow-[0_3px_0_#4C1D95,0_8px_18px_-4px_rgba(109,40,217,0.45)] flex items-center justify-center gap-2 cursor-pointer active:translate-y-0.5 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isConfirmingPortal ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span className="truncate">{confirmStageLabel || 'Memproses...'}</span>
                  </>
                ) : confirmError ? (
                  <>
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Coba Lagi</span>
                  </>
                ) : (
                  <>
                    <span>Konfirmasi &amp; Lanjutkan</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <div className="min-h-screen bg-[var(--theme-bg)] dark:bg-[#070B24] flex flex-col justify-center items-center p-4 sm:p-6 lg:p-8 relative overflow-hidden transition-colors selection:bg-purple-500/30 selection:text-white pt-safe pb-safe">
      <ThemeBrandBackground variant="login" />

      <div
        aria-hidden="true"
        className="hidden lg:block fixed bottom-10 right-10 z-[1] pointer-events-none opacity-90 drop-shadow-[0_12px_28px_rgba(113,53,181,0.32)]"
      >
        <MoraRocketMark size={74} orientation="angled" withTrail={true} showEngineFlame={true} engineState="idle" />
      </div>

      <div className="relative z-10 w-full max-w-md flex flex-col items-center">
        {/* Brand Header */}
        <div className="text-center mb-5 flex flex-col items-center">
          <div className="mb-3 flex items-center justify-center gap-2">
            <MoraJawsLogo
              size="lg"
              variant="full"
              layout="stacked"
              showSubtitle={true}
              animated={true}
              withGlow={true}
            />
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-white/80 dark:bg-white/[0.10] backdrop-blur-md border border-[var(--theme-primary-border)] dark:border-white/[0.16] rounded-full text-[var(--theme-primary-deep)] dark:text-cyan-200 text-xs font-semibold shadow-sm">
            <Server className="w-3.5 h-3.5 text-[#0891B2] dark:text-[#5de6ff]" />
            <span>MoraRepublic Fiber Operations Command</span>
          </div>

          <p className="text-xs sm:text-sm text-[var(--theme-text-secondary)] dark:text-white/70 mt-2.5 max-w-sm mx-auto leading-relaxed">
            Masukkan identitas akun resmi MoraJaws. Hak akses dan peran staf diverifikasi melalui Supabase Auth.
          </p>
        </div>

        {/* Login Card */}
        <div className="w-full bg-white/85 dark:bg-[#0D0A28]/78 border border-white/95 dark:border-white/[0.16] rounded-2xl shadow-[0_24px_60px_-14px_rgba(67,56,202,0.18),0_0_0_1px_rgba(216,204,243,0.7)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.2)] p-5 sm:p-8 backdrop-blur-2xl relative overflow-hidden">
          <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-[#7135B5]/80 via-[#A380FE] to-[#DAB9FF]/80" />
          {(error || loginFlashError?.message) && (
            <div
              role="alert"
              data-testid="login-error-banner"
              className="mb-5 p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 rounded-xl flex items-start gap-3 text-xs text-rose-800 dark:text-rose-200 animate-in fade-in duration-200"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed space-y-1">
                <div className="font-semibold">{error || loginFlashError?.message}</div>
                {(errorActionHint || loginFlashError?.actionHint) && (
                  <p className="text-[11px] text-rose-700/90 dark:text-rose-200/85">
                    {errorActionHint || loginFlashError?.actionHint}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Supabase Auth Gateway Notice */}
          <div className="mb-5 p-3.5 bg-[#F4F1FF]/85 dark:bg-white/[0.06] border border-[#DDD6FE] dark:border-white/[0.12] rounded-xl flex items-center justify-between gap-3 text-xs text-[var(--theme-text-primary)] dark:text-white/90 backdrop-blur-md">
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="w-5 h-5 text-[#6D28D9] dark:text-[#DAB9FF] shrink-0" />
              <div className="leading-snug min-w-0">
                <span className="font-bold text-[#1E1B3A] dark:text-white block truncate">Portal Autentikasi Staf MoraJaws</span>
                <span className="text-[var(--theme-text-secondary)] dark:text-white/60 text-[11px] block truncate">MoraJaws Custom Authentication &amp; Supabase PostgreSQL</span>
              </div>
            </div>
            <div className="hidden sm:block shrink-0 opacity-90">
              <MoraRocketMark size={24} orientation="angled" withTrail={true} showEngineFlame={false} engineState="off" />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Username / Email field */}
            <div>
              <label className="block text-xs font-bold text-[var(--theme-text-primary)] dark:text-slate-200 mb-1.5">
                Nama Pengguna atau Email
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#64748B] dark:text-slate-400">
                  <UserIcon className="w-4 h-4" />
                </div>
                <input
                  ref={usernameInputRef}
                  type="text"
                  autoFocus
                  required
                  autoComplete="username"
                  placeholder="Masukkan nama pengguna atau email"
                  value={username}
                  onChange={e => handleUsernameChange(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] bg-[var(--theme-surface-soft)] dark:bg-white/[0.07] border border-[var(--theme-border-strong)] dark:border-white/[0.16] rounded-xl text-sm sm:text-xs font-medium text-[#1E1B3A] dark:text-white placeholder-[var(--theme-text-muted)] dark:placeholder-white/40 shadow-[inset_0_2px_4px_rgba(var(--theme-text-rgb),0.05)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)] focus:outline-hidden focus:ring-2 focus:ring-[#7C3AED]/35 dark:focus:ring-purple-400/50 focus:bg-white dark:focus:bg-white/[0.11] transition-all"
                />
              </div>
            </div>

            {/* Password field */}
            <div>
              <label className="block text-xs font-bold text-[var(--theme-text-primary)] dark:text-slate-200 mb-1.5">
                Kata Sandi
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#64748B] dark:text-white/45">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi akun"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full pl-10 pr-11 py-2.5 min-h-[44px] bg-[var(--theme-surface-soft)] dark:bg-white/[0.07] border border-[var(--theme-border-strong)] dark:border-white/[0.16] rounded-xl text-sm sm:text-xs font-medium text-[#1E1B3A] dark:text-white placeholder-[var(--theme-text-muted)] dark:placeholder-white/40 shadow-[inset_0_2px_4px_rgba(var(--theme-text-rgb),0.05)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)] focus:outline-hidden focus:ring-2 focus:ring-[#7C3AED]/35 dark:focus:ring-purple-400/50 focus:bg-white dark:focus:bg-white/[0.11] transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 min-w-[44px] flex items-center justify-center text-[#64748B] hover:text-[#1E1B3A] dark:text-white/50 dark:hover:text-white transition-colors cursor-pointer"
                  title={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember session checkbox */}
            <div className="flex items-center justify-between text-xs pt-1">
              <label className="flex items-center gap-2.5 cursor-pointer select-none text-[var(--theme-text-secondary)] dark:text-white/75 min-h-[36px]">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={e => setRememberSession(e.target.checked)}
                  className="w-4 h-4 rounded border-[#CBD5E1] dark:border-white/25 bg-white dark:bg-white/10 text-purple-600 focus:ring-purple-500"
                />
                <span>Simpan sesi aktif terproteksi</span>
              </label>
            </div>

            {loading && activeStageLabel && (
              <div
                data-testid="login-compact-stage-indicator"
                className="px-3.5 py-2.5 rounded-xl bg-[#F4F1FF] dark:bg-[#19123B]/90 border border-[#DDD6FE] dark:border-violet-400/30 flex items-center gap-2.5 text-xs text-[#4C1D95] dark:text-cyan-100 shadow-xs"
              >
                <Navigation className="w-3.5 h-3.5 text-[#7C3AED] dark:text-cyan-300 animate-pulse shrink-0" />
                <span className="font-semibold truncate">{activeStageLabel}</span>
              </div>
            )}

            {/* Submit button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 min-h-[48px] py-3 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[#7C3AED] via-[#6D28D9] to-[#4F46E5] hover:brightness-110 border border-purple-300/40 shadow-[0_4px_0_#4C1D95,0_10px_22px_-4px_rgba(109,40,217,0.45)] flex items-center justify-center gap-2 cursor-pointer active:translate-y-0.5 transition-all disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                  <span className="truncate">{activeStageLabel || 'Memverifikasi akun...'}</span>
                </>
              ) : (
                <>
                  <span>Masuk ke Sistem</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {tokenSuccess && !tokenMode && (
            <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{tokenSuccess}</span>
            </div>
          )}

          {!tokenMode ? (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => {
                  setTokenIdentifier(username);
                  setTokenError(null);
                  setTokenSuccess(null);
                  setTokenMode(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--theme-primary-deep)] hover:text-[#6D28D9] dark:text-cyan-200/90 dark:hover:text-cyan-100 underline underline-offset-4 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Punya Token Reset Sandi? Atur Ulang Kata Sandi</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleTokenResetSubmit} className="mt-5 pt-5 border-t border-[var(--theme-border)] dark:border-white/15 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#1E1B3A] dark:text-white flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#6D28D9] dark:text-[#5de6ff]" />
                  <span>Pemulihan Sandi dengan Token Satu-Kali</span>
                </span>
                <button
                  type="button"
                  onClick={() => setTokenMode(false)}
                  className="text-[var(--theme-text-secondary)] hover:text-[#1E1B3A] dark:text-white/60 dark:hover:text-white cursor-pointer"
                >
                  Tutup
                </button>
              </div>

              {tokenError && (
                <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 rounded-xl text-rose-800 dark:text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span>{tokenError}</span>
                </div>
              )}

              <input
                type="text"
                required
                placeholder="Username atau Email"
                value={tokenIdentifier}
                onChange={e => setTokenIdentifier(e.target.value)}
                className="w-full px-3 py-2 min-h-[40px] bg-[var(--theme-surface-soft)] dark:bg-white/[0.06] border border-[var(--theme-border-strong)] dark:border-white/[0.15] rounded-xl text-[#1E1B3A] dark:text-white placeholder-[var(--theme-text-muted)] dark:placeholder-white/40"
              />

              <input
                type="text"
                required
                placeholder="Tempel Token Reset dari Superadmin"
                value={resetTokenInput}
                onChange={e => setResetTokenInput(e.target.value)}
                className="w-full px-3 py-2 min-h-[40px] bg-[var(--theme-surface-soft)] dark:bg-white/[0.06] border border-[var(--theme-border-strong)] dark:border-white/[0.15] rounded-xl text-[#1E1B3A] dark:text-white font-mono placeholder-[var(--theme-text-muted)] dark:placeholder-white/40"
              />

              <div className="relative">
                <input
                  type={showTokenNewPassword ? 'text' : 'password'}
                  required
                  maxLength={MAX_PASSWORD_LENGTH}
                  placeholder={`Kata Sandi Baru (Maks. ${MAX_PASSWORD_LENGTH} karakter)`}
                  value={tokenNewPassword}
                  onChange={e => setTokenNewPassword(e.target.value.slice(0, MAX_PASSWORD_LENGTH))}
                  className="w-full pl-3 pr-10 py-2 min-h-[40px] bg-[var(--theme-surface-soft)] dark:bg-white/[0.06] border border-[var(--theme-border-strong)] dark:border-white/[0.15] rounded-xl text-[#1E1B3A] dark:text-white placeholder-[var(--theme-text-muted)] dark:placeholder-white/40"
                />
                <button
                  type="button"
                  onClick={() => setShowTokenNewPassword(v => !v)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#64748B] hover:text-[#1E1B3A] dark:text-white/60 dark:hover:text-white cursor-pointer"
                  tabIndex={-1}
                >
                  {showTokenNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <input
                type="password"
                required
                maxLength={MAX_PASSWORD_LENGTH}
                placeholder="Konfirmasi Kata Sandi Baru"
                value={tokenConfirmPassword}
                onChange={e => setTokenConfirmPassword(e.target.value.slice(0, MAX_PASSWORD_LENGTH))}
                className="w-full px-3 py-2 min-h-[40px] bg-[var(--theme-surface-soft)] dark:bg-white/[0.06] border border-[var(--theme-border-strong)] dark:border-white/[0.15] rounded-xl text-[#1E1B3A] dark:text-white placeholder-[var(--theme-text-muted)] dark:placeholder-white/40"
              />

              {tokenNewPassword && (
                <div className="p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-black/25 border border-[var(--theme-border)] dark:border-white/10 space-y-1 text-[11px]">
                  {tokenPolicy.rules.map(r => (
                    <div key={r.id} className={`flex items-center gap-1.5 ${r.passed ? 'text-emerald-600 dark:text-emerald-300' : 'text-[#64748B] dark:text-white/55'}`}>
                      {r.passed ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                      <span>{r.label}</span>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={tokenSubmitting}
                className="w-full min-h-[40px] py-2 px-4 rounded-xl font-bold text-white bg-gradient-to-r from-[#6D28D9] to-[#7C3AED] border border-purple-300/30 hover:brightness-110 cursor-pointer disabled:opacity-50"
              >
                {tokenSubmitting ? 'Memvalidasi Token...' : 'Tetapkan Kata Sandi Baru'}
              </button>
            </form>
          )}

          {/* Security footnote */}
          <div className="mt-6 pt-5 border-t border-[var(--theme-border)] dark:border-white/10 text-center space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-white/60">
              <Lock className="w-3.5 h-3.5 text-[#0891B2] dark:text-[#5de6ff]" />
              <span>Akses dibatasi hanya untuk staf berwenang. Semua aktivitas diaudit.</span>
            </div>
            <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--theme-primary)]/85 dark:text-purple-300/70">
              Powered by MoraRepublic Technology Ecosystem
            </div>
          </div>
        </div>
      </div>

      {typeof document !== 'undefined' && confirmationDialogNode
        ? createPortal(confirmationDialogNode, document.body)
        : confirmationDialogNode}
    </div>
  );
};
