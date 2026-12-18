import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../context/AppContext';
import { UserRole } from '../../types';
import { useVisualViewportModal } from '../../hooks/useVisualViewportModal';
import { useModalLayerInfo } from '../../hooks/useModalLayer';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { MoraRocketMark } from '../common/branding/MoraRocketMark';
import {
  Lock,
  User,
  ArrowRight,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  X
} from 'lucide-react';

interface LoginModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onLoginSuccess?: (role: UserRole) => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess
}) => {
  const { login } = useApp();

  const titleId = useId();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const vv = useVisualViewportModal(isOpen, dialogRef);
  const { zIndex: layerZ, layerId } = useModalLayerInfo(isOpen, { tier: 'modal' });

  useDialogA11y({
    isOpen,
    containerRef: dialogRef,
    onClose,
    canClose: !loading,
    layerId,
    trapFocus: true,
    restoreFocus: true
  });

  useEffect(() => {
    setError(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    if (!username.trim() || !password) {
      setError('Nama pengguna dan kata sandi wajib diisi.');
      return;
    }
    setLoading(true);

    try {
      const res = await Promise.resolve(login(username.trim(), password));
      setLoading(false);

      if (res.success && res.user) {
        onLoginSuccess?.(res.user.role);
        onClose?.();
      } else {
        setError(res.error || 'Kombinasi nama pengguna atau kata sandi tidak valid.');
      }
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || 'Gagal login.');
    }
  };

  const modalContent = (
    <div
      style={{
        zIndex: layerZ,
        ...(vv.keyboardInset > 0 ? { paddingBottom: `${vv.keyboardInset}px` } : {})
      }}
      onClick={() => {
        if (onClose && !loading) onClose();
      }}
      className="fixed inset-0 flex items-end sm:items-center justify-center bg-slate-950/70 p-0 sm:p-4 backdrop-blur-xs mj-modal-backdrop-enter"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={e => e.stopPropagation()}
        style={
          vv.viewportHeight
            ? { maxHeight: `${Math.max(300, vv.viewportHeight - (vv.isKeyboardOpen ? 8 : 20))}px` }
            : undefined
        }
        className="bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden mj-sheet-enter sm:mj-modal-enter"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 sm:py-5 bg-gradient-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white relative shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#261442] border border-[#A380FE]/40 flex items-center justify-center shadow-md shrink-0">
                <MoraRocketMark size={24} orientation="angled" withTrail={true} showEngineFlame={true} engineState="idle" />
              </div>
              <div className="min-w-0">
                <h3 id={titleId} className="font-bold text-sm sm:text-base tracking-tight truncate">MoraJaws Security Portal</h3>
                <p className="text-xs text-indigo-200 font-medium truncate">Autentikasi & Verifikasi Akun Staf</p>
              </div>
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                aria-label="Tutup dialog"
                className="w-11 h-11 min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed mj-focus-ring"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Clean Login Form */}
        <div className="p-5 sm:p-6 space-y-4 text-xs min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {/* Form */}
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Username atau Email
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder="Masukkan username atau email..."
                  className="w-full pl-9 pr-3 py-2.5 min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Kata Sandi (Password Hashed)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi..."
                  className="w-full pl-9 pr-11 py-2.5 min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label="Toggle visibilitas sandi"
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 text-xs flex items-center gap-2 mj-expand-reveal">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full py-2.5 px-4 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mj-focus-ring"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{loading ? 'Memvalidasi Kredensial...' : 'Masuk ke Sistem MoraJaws'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </div>

      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
