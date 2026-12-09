import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ClipboardList, Hash, MapPin, User, IdCard } from 'lucide-react';
import type { Ticket } from '../../types/index.ts';
import { useToast } from '../../context/ToastContext';
import {
  copyTextToClipboardSafe,
  extractQuickCopyWoData,
  formatQuickCopyAllText,
  type QuickCopyFieldKey
} from '../../utils/quickCopyWoHelpers';

export interface QuickCopyWoPanelProps {
  ticket: Partial<Ticket> | null | undefined;
  variant?: 'modal' | 'fullview';
  className?: string;
}

interface QuickCopyItemConfig {
  key: Exclude<QuickCopyFieldKey, 'all'>;
  label: string;
  value: string;
  icon: React.ReactNode;
  isPrimaryWo?: boolean;
  isMono?: boolean;
  isAddress?: boolean;
}

export const QuickCopyWoPanel: React.FC<QuickCopyWoPanelProps> = ({
  ticket,
  variant = 'modal',
  className = ''
}) => {
  const { toast } = useToast();
  const [copiedKey, setCopiedKey] = useState<QuickCopyFieldKey | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const data = useMemo(() => extractQuickCopyWoData(ticket), [ticket]);
  const copyAllPayload = useMemo(() => formatQuickCopyAllText(data), [data]);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  if (!ticket || !copyAllPayload) {
    return null;
  }

  const triggerCopiedFeedback = (key: QuickCopyFieldKey, toastMessage: string) => {
    setCopiedKey(key);
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = setTimeout(() => {
      setCopiedKey(current => (current === key ? null : current));
    }, 1800);

    toast.success(toastMessage, 'Copied', {
      duration: 2000,
      withSound: false
    });
  };

  const handleCopySingle = async (
    key: Exclude<QuickCopyFieldKey, 'all'>,
    label: string,
    value: string
  ) => {
    if (!value) return;
    const ok = await copyTextToClipboardSafe(value);
    if (ok) {
      triggerCopiedFeedback(key, `${label} disalin ke clipboard`);
    } else {
      toast.warning(`Gagal menyalin ${label} secara otomatis`, 'Clipboard', {
        duration: 2500,
        withSound: false
      });
    }
  };

  const handleCopyAll = async () => {
    if (!copyAllPayload) return;
    const ok = await copyTextToClipboardSafe(copyAllPayload);
    if (ok) {
      triggerCopiedFeedback('all', 'Semua data utama WO disalin ke clipboard');
    } else {
      toast.warning('Gagal menyalin data WO secara otomatis', 'Clipboard', {
        duration: 2500,
        withSound: false
      });
    }
  };

  const items: QuickCopyItemConfig[] = [
    {
      key: 'woNumber',
      label: 'WO Number',
      value: data.woNumber,
      icon: <Hash className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />,
      isPrimaryWo: true,
      isMono: true
    },
    {
      key: 'customerName',
      label: 'Customer Name',
      value: data.customerName,
      icon: <User className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#C4B5FD]" />
    },
    {
      key: 'idCustomer',
      label: 'ID Customer',
      value: data.idCustomer,
      icon: <IdCard className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A380FE]" />,
      isMono: true
    },
    {
      key: 'address',
      label: 'Alamat',
      value: data.address,
      icon: <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />,
      isAddress: true
    }
  ];

  const isAllCopied = copiedKey === 'all';

  return (
    <section
      data-testid="quick-copy-wo-panel"
      aria-label="Quick Copy Information"
      className={`relative overflow-hidden border transition-colors ${
        variant === 'fullview' ? 'rounded-2xl' : 'rounded-xl'
      } bg-white/88 backdrop-blur-md border-[var(--theme-primary-border)] ring-1 ring-[var(--theme-primary)]/12 shadow-[0_6px_22px_-8px_rgba(var(--theme-primary-deep-rgb),0.14),inset_0_1px_0_rgba(255,255,255,0.85)] dark:bg-[#1E1238]/92 dark:border-[#4B386B] dark:ring-[#A380FE]/20 dark:shadow-[0_0_22px_-8px_rgba(163,128,254,0.32),inset_0_1px_0_rgba(255,255,255,0.06)] p-3 sm:p-3.5 ${className}`}
    >
      {/* Subtle Top Crystal / Neon Accent Hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-[var(--theme-secondary)]/70 via-[var(--theme-primary)]/80 to-[var(--theme-secondary)]/70 dark:from-[#7135B5]/70 dark:via-[#A380FE]/85 dark:to-[#DAB9FF]/70"
      />

      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[var(--theme-border)] dark:border-[#35105E]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-[var(--theme-secondary-soft)] border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:bg-[#2A174D] dark:border-[#4B386B] dark:text-[#DAB9FF]">
            <ClipboardList className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[12px] sm:text-[12.5px] font-bold tracking-tight text-[var(--theme-text-primary)] dark:text-white leading-tight truncate">
              Quick Copy Information
            </h3>
          </div>
        </div>

        <button
          type="button"
          data-testid="quick-copy-all-btn"
          onClick={handleCopyAll}
          disabled={!copyAllPayload}
          className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-[11px] font-bold transition-all cursor-pointer shrink-0 border ${
            isAllCopied
              ? 'bg-[#E4F5EC] text-[#218A63] border-[#9CD9BA] dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-500/60 shadow-xs'
              : 'bg-[var(--theme-bg)] hover:bg-[var(--theme-bg-secondary)] active:scale-[0.98] text-[var(--theme-text-primary)] border-[var(--theme-primary-border)] shadow-[0_2px_6px_-2px_rgba(var(--theme-primary-deep-rgb),0.12)] dark:bg-[#2B174D] dark:hover:bg-[#381F63] dark:text-[#EDE3FF] dark:border-[#5D418A]'
          }`}
          title="Salin WO Number, Customer Name, ID Customer, dan Alamat lengkap"
        >
          {isAllCopied ? (
            <>
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 shrink-0 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
              <span>Copy Semua Data</span>
            </>
          )}
        </button>
      </div>

      {/* 4 Primary Information Fields Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {items.map(item => {
          const isCopied = copiedKey === item.key;
          const isEmpty = !item.value;

          return (
            <div
              key={item.key}
              data-testid={`quick-copy-field-${item.key}`}
              className={`group flex items-start justify-between gap-2.5 rounded-lg border px-2.5 py-2 transition-colors min-w-0 ${
                item.isAddress ? 'md:col-span-3' : ''
              } ${
                item.isPrimaryWo
                  ? 'bg-[var(--theme-primary-softer)]/95 border-[var(--theme-primary-border)] dark:bg-[#170D2C]/90 dark:border-[#533880]'
                  : 'bg-[var(--theme-surface-soft)]/90 border-[var(--theme-border)] dark:bg-[#160C2A]/75 dark:border-[#371D63]'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <span className="mt-0.5 shrink-0">{item.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#A79BC0] leading-none mb-1">
                    {item.label}
                  </div>
                  {isEmpty ? (
                    <span className="text-[12px] italic text-[#94A3B8] dark:text-[#7E6B9E]">
                      Tidak tersedia
                    </span>
                  ) : (
                    <div
                      data-testid={`quick-copy-value-${item.key}`}
                      className={
                        item.isPrimaryWo
                          ? 'font-mono font-extrabold text-[14.5px] sm:text-[15.5px] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tracking-tight tabular-nums break-all leading-snug'
                          : item.isMono
                          ? 'font-mono font-bold text-[12.5px] sm:text-[13px] text-[var(--theme-text-primary)] dark:text-[#EDE3FF] tabular-nums break-all leading-snug'
                          : item.isAddress
                          ? 'font-medium text-[12px] sm:text-[12.5px] text-[var(--theme-text-primary)] dark:text-[#E8DDFF] whitespace-normal break-words [overflow-wrap:anywhere] leading-snug'
                          : 'font-semibold text-[12.5px] sm:text-[13px] text-[var(--theme-text-primary)] dark:text-white whitespace-normal break-words leading-snug'
                      }
                    >
                      {item.value}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                data-testid={`quick-copy-btn-${item.key}`}
                disabled={isEmpty}
                onClick={() => handleCopySingle(item.key, item.label, item.value)}
                aria-label={`Copy ${item.label}`}
                title={isEmpty ? `${item.label} kosong` : `Salin ${item.label}`}
                className={`inline-flex items-center justify-center gap-1 h-8 min-w-[34px] px-2 rounded-lg text-[10.5px] font-bold transition-all shrink-0 border ${
                  isEmpty
                    ? 'opacity-40 cursor-not-allowed bg-[#F1F5F9] text-[#94A3B8] border-[var(--theme-border)] dark:bg-[#21143B] dark:text-[#7E6B9E] dark:border-[#35105E]'
                    : isCopied
                    ? 'cursor-pointer bg-[#E4F5EC] text-[#218A63] border-[#9CD9BA] dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-emerald-500/60'
                    : 'cursor-pointer bg-white hover:bg-[var(--theme-primary-softer)] active:scale-[0.97] text-[var(--theme-primary-deep)] border-[var(--theme-primary-border)] shadow-xs dark:bg-[#251547] dark:hover:bg-[#331E5F] dark:text-[#D9C7FF] dark:border-[#4B386B]'
                }`}
              >
                {isCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Copy</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
