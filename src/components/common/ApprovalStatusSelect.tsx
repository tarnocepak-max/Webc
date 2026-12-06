import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import { createPortal } from 'react-dom';
import { CalendarClock, Check, ChevronDown, Pause, X } from 'lucide-react';
import type { DispatchApprovalWoAgentStatus } from '../../types/index.ts';
import { useModalPopoverZIndex } from '../../hooks/useModalLayer.ts';

export type ApprovalCategoryKey = 'done' | 'pending' | 'reschedule' | 'cancel';

export interface ApprovalCategoryConfig {
  key: ApprovalCategoryKey;
  value: DispatchApprovalWoAgentStatus;
  label: string;
  subLabel: string;
  ctaText: string;
  iconType: 'check' | 'pause' | 'calendar' | 'cancel';
  vars: {
    bg: string;
    bgHover: string;
    border: string;
    borderSoft: string;
    text: string;
    subText: string;
    iconBg: string;
    iconFg: string;
    checkBg: string;
    ring: string;
  };
  ctaButtonClass: string;
}

/**
 * Konfigurasi terpusat kategori Approval Status (mudah ditambah atau diubah).
 * Nilai internal (`value`) tetap menggunakan tipe backend `DispatchApprovalWoAgentStatus`.
 */
export const APPROVAL_STATUS_CONFIG: Record<ApprovalCategoryKey, ApprovalCategoryConfig> = {
  done: {
    key: 'done',
    value: 'Done',
    label: 'Done',
    subLabel: 'WO Done · Ticket Closed',
    ctaText: 'Approve (Done) & Close Ticket',
    iconType: 'check',
    vars: {
      bg: 'var(--mj-approval-done-bg)',
      bgHover: 'var(--mj-approval-done-bg-hover)',
      border: 'var(--mj-approval-done-border)',
      borderSoft: 'var(--mj-approval-done-border-soft)',
      text: 'var(--mj-approval-done-text)',
      subText: 'var(--mj-approval-done-sub)',
      iconBg: 'var(--mj-approval-done-icon-bg)',
      iconFg: 'var(--mj-approval-done-icon-fg)',
      checkBg: 'var(--mj-approval-done-check-bg)',
      ring: 'var(--mj-approval-done-ring)'
    },
    ctaButtonClass: 'btn-approval-done'
  },
  pending: {
    key: 'pending',
    value: 'Pending',
    label: 'Pending',
    subLabel: 'WO Pending · Ticket Closed',
    ctaText: 'Approve (Pending) & Close Ticket',
    iconType: 'pause',
    vars: {
      bg: 'var(--mj-approval-pending-bg)',
      bgHover: 'var(--mj-approval-pending-bg-hover)',
      border: 'var(--mj-approval-pending-border)',
      borderSoft: 'var(--mj-approval-pending-border-soft)',
      text: 'var(--mj-approval-pending-text)',
      subText: 'var(--mj-approval-pending-sub)',
      iconBg: 'var(--mj-approval-pending-icon-bg)',
      iconFg: 'var(--mj-approval-pending-icon-fg)',
      checkBg: 'var(--mj-approval-pending-check-bg)',
      ring: 'var(--mj-approval-pending-ring)'
    },
    ctaButtonClass: 'btn-approval-pending'
  },
  reschedule: {
    key: 'reschedule',
    value: 'Reschedule',
    label: 'Reschedule',
    subLabel: 'WO Reschedule · Ticket Closed',
    ctaText: 'Approve (Reschedule) & Close Ticket',
    iconType: 'calendar',
    vars: {
      bg: 'var(--mj-approval-reschedule-bg)',
      bgHover: 'var(--mj-approval-reschedule-bg-hover)',
      border: 'var(--mj-approval-reschedule-border)',
      borderSoft: 'var(--mj-approval-reschedule-border-soft)',
      text: 'var(--mj-approval-reschedule-text)',
      subText: 'var(--mj-approval-reschedule-sub)',
      iconBg: 'var(--mj-approval-reschedule-icon-bg)',
      iconFg: 'var(--mj-approval-reschedule-icon-fg)',
      checkBg: 'var(--mj-approval-reschedule-check-bg)',
      ring: 'var(--mj-approval-reschedule-ring)'
    },
    ctaButtonClass: 'btn-approval-reschedule'
  },
  cancel: {
    key: 'cancel',
    value: 'Cancel',
    label: 'Cancel',
    subLabel: 'WO Cancel · Ticket Closed',
    ctaText: 'Approve (Cancel) & Close Ticket',
    iconType: 'cancel',
    vars: {
      bg: 'var(--mj-approval-cancel-bg)',
      bgHover: 'var(--mj-approval-cancel-bg-hover)',
      border: 'var(--mj-approval-cancel-border)',
      borderSoft: 'var(--mj-approval-cancel-border-soft)',
      text: 'var(--mj-approval-cancel-text)',
      subText: 'var(--mj-approval-cancel-sub)',
      iconBg: 'var(--mj-approval-cancel-icon-bg)',
      iconFg: 'var(--mj-approval-cancel-icon-fg)',
      checkBg: 'var(--mj-approval-cancel-check-bg)',
      ring: 'var(--mj-approval-cancel-ring)'
    },
    ctaButtonClass: 'btn-approval-cancel'
  }
};

export const APPROVAL_STATUS_KEYS: readonly ApprovalCategoryKey[] = [
  'done',
  'pending',
  'reschedule',
  'cancel'
];

export const APPROVAL_STATUS_OPTIONS: readonly ApprovalCategoryConfig[] =
  APPROVAL_STATUS_KEYS.map(key => APPROVAL_STATUS_CONFIG[key]);

export function getApprovalStatusConfig(
  rawStatus?: DispatchApprovalWoAgentStatus | string | null
): ApprovalCategoryConfig {
  const normalized = String(rawStatus || '').trim().toLowerCase();
  if (normalized === 'pending' || normalized === 'approved - pending') {
    return APPROVAL_STATUS_CONFIG.pending;
  }
  if (normalized === 'reschedule' || normalized === 'approved - reschedule') {
    return APPROVAL_STATUS_CONFIG.reschedule;
  }
  if (normalized === 'cancel' || normalized === 'approved - cancel') {
    return APPROVAL_STATUS_CONFIG.cancel;
  }
  return APPROVAL_STATUS_CONFIG.done;
}

export const ApprovalCategoryIcon: React.FC<{
  iconType: ApprovalCategoryConfig['iconType'];
  className?: string;
}> = ({ iconType, className = 'w-4 h-4' }) => {
  switch (iconType) {
    case 'pause':
      return <Pause className={className} strokeWidth={2.4} aria-hidden="true" />;
    case 'calendar':
      return <CalendarClock className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'cancel':
      return <X className={className} strokeWidth={2.6} aria-hidden="true" />;
    case 'check':
    default:
      return <Check className={className} strokeWidth={2.7} aria-hidden="true" />;
  }
};

interface PopoverPosition {
  left: number;
  width: number;
  maxHeight: number;
  openDirection: 'up' | 'down';
  top?: number;
  bottom?: number;
}

export interface ApprovalStatusSelectProps {
  id?: string;
  value: DispatchApprovalWoAgentStatus;
  onChange: (nextStatus: DispatchApprovalWoAgentStatus) => void;
  disabled?: boolean;
  label?: string;
  ariaLabel?: string;
  resetKey?: string | number;
  className?: string;
  testId?: string;
}

const ANIMATION_MS = 175;
const EDGE_MARGIN = 12;
const MENU_GAP = 8;
const PREFERRED_POPOVER_HEIGHT = 296;

export const ApprovalStatusSelect: React.FC<ApprovalStatusSelectProps> = ({
  id,
  value,
  onChange,
  disabled = false,
  label,
  ariaLabel = 'Approval Status',
  resetKey,
  className = '',
  testId = 'approval-status-select'
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isRendered, setIsRendered] = useState(false);
  const [isAnimatedIn, setIsAnimatedIn] = useState(false);
  const [isMobileSheet, setIsMobileSheet] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() =>
    Math.max(
      0,
      APPROVAL_STATUS_OPTIONS.findIndex(opt => opt.value === value)
    )
  );
  const [hoveredKey, setHoveredKey] = useState<ApprovalCategoryKey | null>(null);
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const generatedId = useId();
  const triggerId = id || `${generatedId}-trigger`;
  const listboxId = `${generatedId}-listbox`;
  const popoverZ = useModalPopoverZIndex();

  const selectedConfig = getApprovalStatusConfig(value);
  const selectedIndex = Math.max(
    0,
    APPROVAL_STATUS_OPTIONS.findIndex(opt => opt.value === selectedConfig.value)
  );

  // Sync mobile bottom-sheet breakpoint dynamically
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewportMode = () => {
      setIsMobileSheet(window.innerWidth < 640);
    };
    syncViewportMode();
    window.addEventListener('resize', syncViewportMode);
    return () => window.removeEventListener('resize', syncViewportMode);
  }, []);

  // Reset open state when active ticket changes
  useEffect(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsOpen(false);
    setIsAnimatedIn(false);
    setIsRendered(false);
  }, [resetKey]);

  const computePopoverPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === 'undefined') return;

    const rect = triggerEl.getBoundingClientRect();
    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvLeft = vv ? vv.offsetLeft : 0;
    const vvWidth = vv ? vv.width : window.innerWidth;
    const vvBottom = vvTop + vvHeight;

    const spaceBelow = Math.max(0, vvBottom - rect.bottom - EDGE_MARGIN - MENU_GAP);
    const spaceAbove = Math.max(0, rect.top - vvTop - EDGE_MARGIN - MENU_GAP);

    const openDownward = spaceBelow >= 230 || spaceBelow >= spaceAbove;
    const availableSpace = openDownward ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(160, Math.min(PREFERRED_POPOVER_HEIGHT, Math.floor(availableSpace)));

    const desiredWidth = Math.max(rect.width, 290);
    const clampedWidth = Math.min(desiredWidth, Math.max(240, vvWidth - EDGE_MARGIN * 2));
    const maxLeft = vvLeft + vvWidth - clampedWidth - EDGE_MARGIN;
    const clampedLeft = Math.max(vvLeft + EDGE_MARGIN, Math.min(rect.left, maxLeft));

    if (openDownward) {
      setPopoverPos({
        left: clampedLeft,
        width: clampedWidth,
        maxHeight,
        openDirection: 'down',
        top: Math.max(vvTop + EDGE_MARGIN, rect.bottom + MENU_GAP)
      });
    } else {
      setPopoverPos({
        left: clampedLeft,
        width: clampedWidth,
        maxHeight,
        openDirection: 'up',
        bottom: Math.max(EDGE_MARGIN, window.innerHeight - rect.top + MENU_GAP)
      });
    }
  }, []);

  // Manage enter/exit animation lifecycle (175ms smooth transition)
  useEffect(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (isOpen) {
      setIsRendered(true);
      setHighlightedIndex(selectedIndex);
      if (!isMobileSheet) {
        computePopoverPosition();
      }
      const raf1 = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimatedIn(true);
          optionRefs.current[selectedIndex]?.focus({ preventScroll: true });
        });
      });
      return () => cancelAnimationFrame(raf1);
    }

    setIsAnimatedIn(false);
    if (isRendered) {
      closeTimerRef.current = setTimeout(() => {
        setIsRendered(false);
        closeTimerRef.current = null;
      }, ANIMATION_MS);
    }
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen, isMobileSheet, selectedIndex, computePopoverPosition]);

  useLayoutEffect(() => {
    if (!isOpen || isMobileSheet) return;
    computePopoverPosition();
  }, [isOpen, isMobileSheet, computePopoverPosition]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const handleSelectOption = useCallback(
    (opt: ApprovalCategoryConfig) => {
      onChange(opt.value);
      closeMenu(true);
    },
    [onChange, closeMenu]
  );

  // Outside tap/click, viewport resize/scroll, and Escape capture
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const handleReposition = () => {
      if (!isMobileSheet) computePopoverPosition();
    };

    const handlePointerDown = (evt: MouseEvent | TouchEvent) => {
      const target = evt.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      closeMenu(false);
    };

    const handleCaptureKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        evt.stopPropagation();
        closeMenu(true);
      }
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleReposition);
    vv?.addEventListener('scroll', handleReposition);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleCaptureKeyDown, { capture: true });

    return () => {
      vv?.removeEventListener('resize', handleReposition);
      vv?.removeEventListener('scroll', handleReposition);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleCaptureKeyDown, { capture: true });
    };
  }, [isOpen, isMobileSheet, computePopoverPosition, closeMenu]);

  const handleTriggerKeyDown = (evt: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (evt.key === 'ArrowDown' || evt.key === 'ArrowUp') {
      evt.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      } else {
        const delta = evt.key === 'ArrowDown' ? 1 : -1;
        const nextIdx =
          (highlightedIndex + delta + APPROVAL_STATUS_OPTIONS.length) %
          APPROVAL_STATUS_OPTIONS.length;
        setHighlightedIndex(nextIdx);
        optionRefs.current[nextIdx]?.focus();
      }
    } else if (evt.key === 'Enter' || evt.key === ' ') {
      evt.preventDefault();
      setIsOpen(prev => !prev);
    }
  };

  const handleListboxKeyDown = (evt: React.KeyboardEvent<HTMLDivElement>) => {
    const count = APPROVAL_STATUS_OPTIONS.length;
    if (evt.key === 'ArrowDown') {
      evt.preventDefault();
      const next = (highlightedIndex + 1) % count;
      setHighlightedIndex(next);
      optionRefs.current[next]?.focus();
    } else if (evt.key === 'ArrowUp') {
      evt.preventDefault();
      const prev = (highlightedIndex - 1 + count) % count;
      setHighlightedIndex(prev);
      optionRefs.current[prev]?.focus();
    } else if (evt.key === 'Home') {
      evt.preventDefault();
      setHighlightedIndex(0);
      optionRefs.current[0]?.focus();
    } else if (evt.key === 'End') {
      evt.preventDefault();
      setHighlightedIndex(count - 1);
      optionRefs.current[count - 1]?.focus();
    } else if (evt.key === 'Enter' || evt.key === ' ') {
      evt.preventDefault();
      const chosen = APPROVAL_STATUS_OPTIONS[highlightedIndex];
      if (chosen) handleSelectOption(chosen);
    } else if (evt.key === 'Tab') {
      closeMenu(false);
    }
  };

  const renderOptionsList = () => (
    <div
      id={listboxId}
      role="listbox"
      aria-label={ariaLabel}
      aria-activedescendant={`${listboxId}-opt-${APPROVAL_STATUS_OPTIONS[highlightedIndex]?.key || 'done'}`}
      onKeyDown={handleListboxKeyDown}
      className="space-y-2"
    >
      {APPROVAL_STATUS_OPTIONS.map((opt, idx) => {
        const isSelected = opt.value === selectedConfig.value;
        const isHovered = hoveredKey === opt.key;
        return (
          <button
            key={opt.key}
            ref={el => {
              optionRefs.current[idx] = el;
            }}
            id={`${listboxId}-opt-${opt.key}`}
            type="button"
            role="option"
            aria-selected={isSelected}
            data-testid={`${testId}-option-${opt.key}`}
            onMouseEnter={() => {
              setHoveredKey(opt.key);
              setHighlightedIndex(idx);
            }}
            onMouseLeave={() => setHoveredKey(null)}
            onFocus={() => setHighlightedIndex(idx)}
            onClick={() => handleSelectOption(opt)}
            style={{
              backgroundColor: isHovered && !isSelected ? opt.vars.bgHover : opt.vars.bg,
              borderColor: isSelected ? opt.vars.border : opt.vars.borderSoft,
              boxShadow: isSelected
                ? `0 0 0 1px ${opt.vars.border}, 0 6px 14px -6px ${opt.vars.ring}`
                : undefined
            }}
            className={`w-full min-h-[54px] px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${
              isSelected ? 'border-2' : 'border'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span
                style={{
                  backgroundColor: opt.vars.iconBg,
                  color: opt.vars.iconFg
                }}
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              >
                <ApprovalCategoryIcon iconType={opt.iconType} className="w-4 h-4" />
              </span>

              <div className="min-w-0 flex-1">
                <div
                  style={{ color: opt.vars.text }}
                  className="text-[15px] font-bold leading-tight truncate"
                >
                  {opt.label}
                </div>
                <div
                  style={{ color: opt.vars.subText }}
                  className="text-[12px] font-medium leading-snug mt-0.5 truncate"
                >
                  {opt.subLabel}
                </div>
              </div>
            </div>

            {isSelected && (
              <span
                style={{ backgroundColor: opt.vars.checkBg }}
                aria-hidden="true"
                className="w-6 h-6 rounded-full text-white flex items-center justify-center shrink-0 shadow-sm"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={3} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const computedPortalZ = Math.max(10060, popoverZ);

  return (
    <div className={`relative ${className}`} data-testid={testId}>
      {label && (
        <label
          htmlFor={triggerId}
          className="block text-xs font-bold text-[var(--theme-text-primary)] dark:text-white mb-1.5"
        >
          {label}
        </label>
      )}

      {/* Trigger Button — synced background & border with selected category */}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isRendered ? listboxId : undefined}
        aria-label={`${ariaLabel}: ${selectedConfig.label}`}
        data-testid={`${testId}-trigger`}
        data-selected-category={selectedConfig.key}
        onClick={() => !disabled && setIsOpen(prev => !prev)}
        onKeyDown={handleTriggerKeyDown}
        style={{
          backgroundColor: selectedConfig.vars.bg,
          borderColor: selectedConfig.vars.border,
          boxShadow: isOpen ? `0 0 0 3px ${selectedConfig.vars.ring}` : undefined
        }}
        className="w-full min-h-[54px] px-3 py-2 rounded-xl border-2 text-left flex items-center justify-between gap-2.5 transition-all duration-150 cursor-pointer focus:outline-none disabled:opacity-55 disabled:cursor-not-allowed"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            style={{
              backgroundColor: selectedConfig.vars.iconBg,
              color: selectedConfig.vars.iconFg
            }}
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
          >
            <ApprovalCategoryIcon iconType={selectedConfig.iconType} className="w-4 h-4" />
          </span>

          <div className="min-w-0 flex-1">
            <div
              style={{ color: selectedConfig.vars.text }}
              className="text-[15px] font-bold leading-tight truncate"
            >
              {selectedConfig.label}
            </div>
            <div
              style={{ color: selectedConfig.vars.subText }}
              className="text-[12px] font-medium leading-snug mt-0.5 truncate"
            >
              {selectedConfig.subLabel}
            </div>
          </div>
        </div>

        <ChevronDown
          style={{ color: selectedConfig.vars.text }}
          className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : 'rotate-0'
          }`}
          aria-hidden="true"
        />
      </button>

      {/* Mobile Bottom Sheet (< 640px) or Desktop Floating Popover (>= 640px) */}
      {isRendered &&
        typeof document !== 'undefined' &&
        createPortal(
          isMobileSheet ? (
            <div
              style={{ zIndex: computedPortalZ }}
              className="fixed inset-0 flex items-end justify-center"
              onClick={e => e.stopPropagation()}
            >
              {/* Dimmed Backdrop — tap outside to close */}
              <div
                aria-hidden="true"
                onClick={() => closeMenu(false)}
                className={`mj-approval-backdrop fixed inset-0 bg-black/55 backdrop-blur-[2px] ${
                  isAnimatedIn ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {/* Mobile Bottom Sheet Container */}
              <div
                ref={menuRef}
                data-testid={`${testId}-sheet`}
                className={`mj-approval-sheet relative z-10 w-full rounded-t-2xl border-t border-[var(--theme-border)] dark:border-[#3D1D72] bg-white dark:bg-[#130A26] shadow-[0_-16px_44px_rgba(15,23,42,0.28)] dark:shadow-[0_-16px_44px_rgba(0,0,0,0.75)] px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] ${
                  isAnimatedIn
                    ? 'translate-y-0 opacity-100'
                    : 'translate-y-full opacity-0'
                }`}
              >
                <div className="flex justify-center pb-2.5">
                  <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/25" />
                </div>

                <div className="flex items-center justify-between gap-3 pb-3">
                  <div>
                    <div className="text-[15px] font-bold text-[var(--theme-text-primary)] dark:text-white leading-tight">
                      Pilih Approval Status
                    </div>
                    <div className="text-[12px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                      Menentukan status akhir WO &amp; menutup tiket
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => closeMenu(true)}
                    aria-label="Tutup pilihan status approval"
                    className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center bg-slate-100 dark:bg-[#22123F] text-slate-700 dark:text-[#E8DDFF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {renderOptionsList()}
              </div>
            </div>
          ) : (
            popoverPos && (
              <div
                ref={menuRef}
                data-testid={`${testId}-popover`}
                onClick={e => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  left: `${popoverPos.left}px`,
                  width: `${popoverPos.width}px`,
                  maxHeight: `${popoverPos.maxHeight}px`,
                  zIndex: computedPortalZ,
                  ...(popoverPos.openDirection === 'down'
                    ? { top: `${popoverPos.top}px` }
                    : { bottom: `${popoverPos.bottom}px` })
                }}
                className={`mj-approval-popover rounded-2xl border border-[var(--theme-border)] dark:border-[#3D1D72] bg-white dark:bg-[#130A26] shadow-[0_20px_48px_-8px_rgba(15,23,42,0.28)] dark:shadow-[0_24px_56px_rgba(0,0,0,0.8)] p-2.5 overflow-y-auto overscroll-contain ${
                  popoverPos.openDirection === 'down' ? 'origin-top' : 'origin-bottom'
                } ${
                  isAnimatedIn
                    ? 'opacity-100 translate-y-0 scale-100'
                    : popoverPos.openDirection === 'down'
                    ? 'opacity-0 -translate-y-1.5 scale-[0.98]'
                    : 'opacity-0 translate-y-1.5 scale-[0.98]'
                }`}
              >
                {renderOptionsList()}
              </div>
            )
          ),
          document.body
        )}
    </div>
  );
};
