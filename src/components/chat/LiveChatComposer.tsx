import React, { useEffect, useRef } from 'react';
import {
  AlertCircle,
  Camera,
  Loader2,
  Paperclip,
  Send,
  Shield,
  X
} from 'lucide-react';
import { ChatAttachment, ChatCategoryConfig, Ticket, UserRole } from '../../types/index.ts';
import { getSafePreviewUrl } from '../../services/storageCompatibility';
import { DropupSelect } from '../common/DropupSelect';

export interface LiveChatComposerProps {
  ticket: Ticket;
  userRole: UserRole | string;
  userArea?: string;
  userContractor?: string;
  inputText: string;
  onInputChange: (val: string) => void;
  onInputFocus?: () => void;
  onSend: (e?: React.FormEvent) => void;
  isSubmitting: boolean;
  pendingAttachments: ChatAttachment[];
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveAttachment: (id: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  cameraInputRef?: React.RefObject<HTMLInputElement | null>;
  textareaRef?: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  selectedCategory: string;
  activeCategories: ChatCategoryConfig[];
  onSelectCategory: (cat: string) => void;
  errorMessage?: string | null;
  onDismissError?: () => void;
  categoryDropupTestId?: string;
  compact?: boolean;
  cameraOnly?: boolean;
  onOpenLiveCamera?: () => void;
}

/**
 * Shared compact LiveChat composer with a two-row layout:
 * Row 1 (Toolbar): Kategori, Lampiran, Kamera
 * Row 2 (Message Input): Rounded multiline textarea + tactile Send button
 */
export const LiveChatComposer: React.FC<LiveChatComposerProps> = ({
  ticket,
  userRole,
  userArea,
  userContractor,
  inputText,
  onInputChange,
  onInputFocus,
  onSend,
  isSubmitting,
  pendingAttachments,
  onFileSelect,
  onRemoveAttachment,
  fileInputRef,
  cameraInputRef,
  textareaRef,
  selectedCategory,
  activeCategories,
  onSelectCategory,
  errorMessage,
  onDismissError,
  categoryDropupTestId = 'livechat-category-dropup',
  compact = false,
  cameraOnly = false,
  onOpenLiveCamera
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const internalTextareaRef = useRef<HTMLTextAreaElement>(null);

  const isLeader = userRole === 'leader';
  const isInstaller = userRole === 'installer';
  const hasUploadingAttachment = pendingAttachments.some(a => a.uploadStatus === 'uploading');
  const readyAttachments = pendingAttachments.filter(a => a.uploadStatus !== 'failed');
  const normalizedSelected = (selectedCategory || '').trim().toUpperCase();
  const hasValidCategory = Boolean(normalizedSelected && normalizedSelected !== 'UNCLASSIFIED');
  const canSend =
    !isSubmitting &&
    !hasUploadingAttachment &&
    (!isInstaller || hasValidCategory) &&
    (Boolean(inputText.trim()) || readyAttachments.length > 0);

  // Auto-grow textarea cleanly up to ~4 lines
  useEffect(() => {
    const el = internalTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 32), 104);
    el.style.height = `${nextHeight}px`;
  }, [inputText, ticket.id]);

  // Keep composer visible above Android soft keyboard when visualViewport resizes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const handleViewportResize = () => {
      if (window.innerWidth >= 1024) return;
      const activeEl = document.activeElement;
      if (activeEl && wrapperRef.current?.contains(activeEl)) {
        wrapperRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };
    vv.addEventListener('resize', handleViewportResize);
    return () => vv.removeEventListener('resize', handleViewportResize);
  }, []);

  const setMergedTextareaRef = (node: HTMLTextAreaElement | null) => {
    internalTextareaRef.current = node;
    if (textareaRef && 'current' in textareaRef) {
      (textareaRef as React.MutableRefObject<HTMLTextAreaElement | HTMLInputElement | null>).current = node;
    }
  };

  if (isLeader) {
    return (
      <footer
        data-testid="livechat-leader-readonly"
        className="px-3 sm:px-4 py-2.5 bg-amber-50/95 dark:bg-[#111D35] border-t border-amber-200 dark:border-[#243759] flex items-center justify-between gap-2.5 shrink-0 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-xs text-amber-950 dark:text-amber-300 truncate">
              Mode Pantau: Leader / Korlap (Read-Only)
            </div>
            <p className="text-[11px] text-amber-800 dark:text-[#94A3B8] truncate">
              Area {userArea || ticket.area || '-'} · {userContractor || ticket.contactorName || ticket.contractorName || '-'}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold text-[#16A36A] shrink-0">
          <span className="w-2 h-2 rounded-full bg-[#16A36A]" />
          <span>Monitor</span>
        </span>
      </footer>
    );
  }

  return (
    <div
      ref={wrapperRef}
      data-testid="livechat-composer-wrapper"
      className="bg-white/95 dark:bg-[#0D162A] backdrop-blur-md border-t border-[var(--theme-border)] dark:border-[#1E2E4E] shrink-0 z-20"
    >
      {/* Error Alert */}
      {errorMessage && (
        <div role="alert" className="mx-3 mt-2 p-2 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs flex items-center justify-between gap-2 mj-expand-reveal">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{errorMessage}</span>
          </div>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              className="p-1 hover:opacity-75 cursor-pointer shrink-0 rounded-md mj-focus-ring"
              aria-label="Tutup pesan error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Pending Attachments Strip */}
      {pendingAttachments.length > 0 && (
        <div className="px-3 py-2 bg-[var(--theme-bg)] dark:bg-[#131F38] border-b border-[var(--theme-border)] dark:border-[#1E2E4E] flex items-center gap-2 overflow-x-auto mj-expand-reveal">
          {pendingAttachments.map(att => (
            <div
              key={att.id}
              className={`relative shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden border-2 ${
                att.uploadStatus === 'failed'
                  ? 'border-rose-500'
                  : att.uploadStatus === 'uploading'
                  ? 'border-amber-400'
                  : 'border-[#2563EB]'
              }`}
            >
              <img src={getSafePreviewUrl(att.url)} alt={att.fileName} className="w-full h-full object-cover" />
              {att.uploadStatus === 'uploading' && (
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </div>
              )}
              {att.uploadStatus === 'failed' && (
                <div className="absolute inset-0 bg-rose-900/75 flex items-center justify-center text-white text-[9px] font-bold">
                  Gagal
                </div>
              )}
              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                className="absolute top-0.5 right-0.5 p-1 bg-rose-600 hover:bg-rose-700 text-white rounded-full cursor-pointer shadow-xs before:content-[''] before:absolute before:-inset-1.5 mj-focus-ring"
                aria-label="Hapus lampiran"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          <span className="text-[11px] font-semibold text-[#334155] dark:text-[#CBD5E1] whitespace-nowrap">
            {hasUploadingAttachment
              ? 'Mengunggah foto...'
              : `${readyAttachments.length} foto siap dikirim`}
          </span>
        </div>
      )}

      {/* Hidden File & Camera Inputs (omitted when Installer cameraOnly live camera is enforced) */}
      {!cameraOnly && cameraInputRef && (
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/jpg"
          capture="environment"
          onChange={onFileSelect}
          className="hidden"
        />
      )}
      {!cameraOnly && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/jpg"
          multiple
          onChange={onFileSelect}
          className="hidden"
        />
      )}

      {/* Two-Row LiveChat Composer */}
      <form
        onSubmit={e => {
          e.preventDefault();
          onSend(e);
        }}
        className={`flex flex-col gap-1.5 min-w-0 ${
          compact
            ? 'px-2.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]'
            : 'px-2.5 sm:px-4 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))]'
        }`}
      >
        {/* Row 1: Chat Toolbar (Kategori, Lampiran, Kamera) */}
        <div
          data-testid="livechat-composer-toolbar"
          className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-x-auto"
        >
          {/* Kategori (Installer only; matches existing category system) */}
          {isInstaller && (
            <DropupSelect
              compact
              allowClear={false}
              compactPlaceholder="Kategori"
              placeholder="Kategori"
              menuTitle="Kategori Chat"
              resetKey={ticket.id}
              value={hasValidCategory ? selectedCategory : ''}
              options={activeCategories.map(cat => ({
                value: cat.name,
                label: `#${cat.name}`,
                description: cat.description,
                color: cat.color
              }))}
              onChange={onSelectCategory}
              disabled={isSubmitting}
              ariaLabel="Pilih Kategori Chat"
              testId={categoryDropupTestId}
              className="shrink-0"
              triggerClassName={
                !hasValidCategory
                  ? 'border-amber-400/90 dark:border-amber-500/70 bg-amber-50/95 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1.5px_0_0_rgba(245,158,11,0.3)] dark:shadow-none'
                  : 'border-[#BFDBFE] dark:border-[#38BDF8]/50 bg-gradient-to-b from-white to-[#EFF6FF] dark:bg-none dark:bg-[#1D3158] text-[#1D4ED8] dark:text-[#7DD3FC] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_1.5px_0_0_#BFDBFE] dark:shadow-none'
              }
            />
          )}

          {/* Lampiran (Hidden in Installer cameraOnly mode) */}
          {!cameraOnly && (
            <button
              type="button"
              data-testid="livechat-attach-btn"
              disabled={isSubmitting}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 sm:h-9 px-2.5 rounded-xl border border-[var(--theme-border)] dark:border-[#273A60] bg-gradient-to-b from-white to-[var(--theme-surface-soft)] dark:bg-none dark:bg-[#15223D] hover:border-[var(--theme-secondary)] dark:hover:bg-[#1E3156] dark:hover:border-[#38BDF8]/60 text-[var(--theme-text-primary)] dark:text-[#93C5FD] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_1.5px_0_0_var(--theme-border-strong)] dark:shadow-none active:translate-y-[1px] inline-flex items-center gap-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-all mj-focus-ring"
              title="Lampirkan Foto Lapangan"
              aria-label="Lampirkan Foto"
            >
              <Paperclip className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#93C5FD] shrink-0" />
              <span>Lampiran</span>
            </button>
          )}

          {/* Kamera */}
          {(cameraOnly || cameraInputRef) && (
            <button
              type="button"
              data-testid="livechat-camera-btn"
              disabled={isSubmitting}
              onClick={() => {
                if (cameraOnly && onOpenLiveCamera) {
                  onOpenLiveCamera();
                  return;
                }
                cameraInputRef?.current?.click();
              }}
              className="h-8 sm:h-9 px-2.5 rounded-xl border border-[var(--theme-border)] dark:border-[#273A60] bg-gradient-to-b from-white to-[var(--theme-surface-soft)] dark:bg-none dark:bg-[#15223D] hover:border-[var(--theme-secondary)] dark:hover:bg-[#1E3156] dark:hover:border-[#38BDF8]/60 text-[var(--theme-text-primary)] dark:text-[#93C5FD] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_1.5px_0_0_var(--theme-border-strong)] dark:shadow-none active:translate-y-[1px] inline-flex items-center gap-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-all mj-focus-ring"
              title="Ambil Foto Kamera"
              aria-label="Ambil Foto Kamera"
            >
              <Camera className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#93C5FD] shrink-0" />
              <span>Kamera</span>
            </button>
          )}
        </div>

        {/* Row 2: Message Input (Textarea left + Send button right) */}
        <div
          data-testid="livechat-composer-input-row"
          className="flex items-end gap-2 min-w-0"
        >
          <div className="flex-1 min-w-0 flex items-center bg-[#F1F5F9]/95 dark:bg-[#15223D] rounded-[20px] px-3 py-1 border border-[#D8E2EE] dark:border-[#273A60] shadow-[inset_0_1.5px_3px_rgba(38,54,74,0.06),0_1px_0_rgba(255,255,255,0.9)] dark:shadow-inner focus-within:bg-white dark:focus-within:bg-[#15223D] focus-within:border-[#2563EB] dark:focus-within:border-[#38BDF8] transition-colors">
            <textarea
              ref={setMergedTextareaRef}
              rows={1}
              value={inputText}
              onFocus={() => {
                onInputFocus?.();
                if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                  window.setTimeout(() => {
                    wrapperRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                  }, 160);
                }
              }}
              onChange={e => onInputChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (canSend) onSend();
                }
              }}
              placeholder="Ketik pesan..."
              aria-label="Ketik pesan"
              className="w-full min-h-[32px] max-h-[104px] bg-transparent py-1.5 text-[13.5px] leading-5 text-[#1E293B] dark:text-white placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none resize-none overflow-y-auto"
            />
          </div>

          <button
            type="submit"
            data-testid="livechat-send-btn"
            aria-busy={isSubmitting}
            disabled={!canSend}
            className={`w-[42px] h-[42px] rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer mj-focus-ring ${
              canSend
                ? 'bg-gradient-to-b from-[#3B82F6] to-[#2563EB] hover:from-[#2563EB] hover:to-[#1D4ED8] dark:bg-none dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white border border-white/30 dark:border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_2.5px_0_0_#1D4ED8,0_4px_10px_-2px_rgba(37,99,235,0.32)] dark:shadow-sm active:translate-y-[1.5px] dark:active:translate-y-0 dark:active:scale-95'
                : 'bg-[#CBD5E1] dark:bg-[#1E2E4E] text-[#64748B] dark:text-[#64748B] border border-transparent opacity-70 cursor-not-allowed shadow-none'
            }`}
            title="Kirim Pesan"
            aria-label="Kirim Pesan"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </form>
    </div>
  );
};

