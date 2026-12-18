import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronUp, Tag } from 'lucide-react';

export interface DropupSelectOption {
  value: string;
  label: string;
  badgeText?: string;
  description?: string;
  color?: string;
}

interface DropupSelectProps {
  value: string;
  options: DropupSelectOption[];
  placeholder?: string;
  compactPlaceholder?: string;
  menuTitle?: string;
  compact?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  clearLabel?: string;
  resetKey?: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
  triggerClassName?: string;
  testId?: string;
}

interface FloatingMenuPosition {
  left: number;
  width: number;
  maxHeight: number;
  openDirection: 'up' | 'down';
  bottom?: number;
  top?: number;
}

const MIN_MENU_HEIGHT_UP = 112;
const PREFERRED_MENU_HEIGHT = 276;
const EDGE_MARGIN = 10;
const MENU_GAP = 8;

export const DropupSelect: React.FC<DropupSelectProps> = ({
  value,
  options,
  placeholder = 'Pilih Kategori...',
  compactPlaceholder = 'Kategori',
  menuTitle,
  compact = false,
  disabled = false,
  allowClear = false,
  clearLabel = 'Umum (Tanpa Tag)',
  resetKey,
  onChange,
  ariaLabel = 'Pilih Kategori Chat',
  className = '',
  triggerClassName = '',
  testId = 'dropup-select'
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<FloatingMenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  // Always start closed when switching conversation/ticket
  useEffect(() => {
    setIsOpen(false);
  }, [resetKey]);

  const selectedOption = options.find(
    opt => opt.value === value || opt.value.toUpperCase() === String(value || '').trim().toUpperCase()
  );

  const computeMenuPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === 'undefined') return;

    const rect = triggerEl.getBoundingClientRect();
    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvLeft = vv ? vv.offsetLeft : 0;
    const vvWidth = vv ? vv.width : window.innerWidth;
    const vvBottom = vvTop + vvHeight;

    const spaceAbove = Math.max(0, rect.top - vvTop - EDGE_MARGIN - MENU_GAP);
    const spaceBelow = Math.max(0, vvBottom - rect.bottom - EDGE_MARGIN - MENU_GAP);

    // Strictly prefer opening UPWARD whenever sufficient top viewport space exists
    const openUpward = spaceAbove >= MIN_MENU_HEIGHT_UP || spaceAbove >= spaceBelow;
    const availableSpace = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(96, Math.min(PREFERRED_MENU_HEIGHT, Math.floor(availableSpace)));

    const desiredWidth = Math.max(rect.width, compact ? 256 : 230);
    const clampedWidth = Math.min(desiredWidth, Math.max(192, vvWidth - EDGE_MARGIN * 2));
    const maxLeft = vvLeft + vvWidth - clampedWidth - EDGE_MARGIN;
    const clampedLeft = Math.max(vvLeft + EDGE_MARGIN, Math.min(rect.left, maxLeft));

    if (openUpward) {
      const bottomOffset = Math.max(EDGE_MARGIN, window.innerHeight - rect.top + MENU_GAP);
      setMenuPos({
        left: clampedLeft,
        width: clampedWidth,
        maxHeight,
        openDirection: 'up',
        bottom: bottomOffset
      });
    } else {
      const topOffset = Math.max(vvTop + EDGE_MARGIN, rect.bottom + MENU_GAP);
      setMenuPos({
        left: clampedLeft,
        width: clampedWidth,
        maxHeight,
        openDirection: 'down',
        top: topOffset
      });
    }
  }, [compact]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    computeMenuPosition();
  }, [isOpen, options.length, computeMenuPosition]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const getOptionEls = () =>
      Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]:not(:disabled)') || []);

    const focusRaf = requestAnimationFrame(() => {
      const items = getOptionEls();
      const selected = items.find(el => el.getAttribute('aria-selected') === 'true');
      (selected || items[0])?.focus({ preventScroll: true });
    });

    const handleReposition = () => computeMenuPosition();
    const handlePointerDown = (evt: MouseEvent | TouchEvent) => {
      const target = evt.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        evt.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (evt.key === 'Tab') {
        setIsOpen(false);
        return;
      }
      if (evt.key === 'ArrowDown' || evt.key === 'ArrowUp' || evt.key === 'Home' || evt.key === 'End') {
        const items = getOptionEls();
        if (items.length === 0) return;
        evt.preventDefault();
        evt.stopPropagation();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (evt.key === 'Home') nextIdx = 0;
        else if (evt.key === 'End') nextIdx = items.length - 1;
        else if (evt.key === 'ArrowDown') nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
        else nextIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
        items[nextIdx]?.focus();
      }
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleReposition);
    vv?.addEventListener('scroll', handleReposition);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      cancelAnimationFrame(focusRaf);
      vv?.removeEventListener('resize', handleReposition);
      vv?.removeEventListener('scroll', handleReposition);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, computeMenuPosition]);

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen(prev => !prev);
  };

  const handleSelect = (optValue: string) => {
    onChange(optValue);
    setIsOpen(false);
  };

  const optionCountLabel = allowClear ? options.length + 1 : options.length;

  return (
    <div className={`relative ${className}`} data-testid={testId}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={ariaLabel}
        title={selectedOption ? `${ariaLabel}: ${selectedOption.label}` : placeholder}
        onClick={handleToggle}
        className={`${
          compact
            ? 'h-8 sm:h-9 min-h-[32px] sm:min-h-[36px] px-2.5 max-w-[144px] sm:max-w-[192px] shrink-0 gap-1.5 rounded-xl'
            : 'w-full min-h-[44px] h-[44px] sm:h-[38px] sm:min-h-[38px] px-3 justify-between gap-2 rounded-xl'
        } border text-left inline-flex items-center transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed mj-focus-ring ${
          isOpen
            ? 'border-[#38BDF8] dark:border-[#A855F7] ring-2 ring-[#38BDF8]/25 dark:ring-[#A855F7]/30 bg-white dark:bg-[#1E2B4A]'
            : 'border-[var(--theme-border)] dark:border-[#2B3D63] bg-white/95 dark:bg-[#15223D] text-[var(--theme-text-primary)] dark:text-[#F1F5F9] hover:border-[#94A3B8] dark:hover:border-[#475569]'
        } ${triggerClassName}`}
      >
        <span className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-1">
          {selectedOption?.color ? (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selectedOption.color }}
            />
          ) : (
            <Tag className="w-3.5 h-3.5 text-current opacity-85 shrink-0" />
          )}
          <span className="text-[11px] font-bold truncate leading-none">
            {selectedOption ? (
              selectedOption.label
            ) : compact ? (
              compactPlaceholder
            ) : (
              placeholder
            )}
          </span>
        </span>
        <ChevronUp
          className={`w-3.5 h-3.5 text-current opacity-80 shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180' : 'rotate-0'
          }`}
        />
      </button>

      {isOpen &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            data-testid={`${testId}-menu`}
            data-dropup-portal="true"
            aria-label={ariaLabel}
            data-dropup-direction={menuPos.openDirection}
            onClick={e => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              maxHeight: `${menuPos.maxHeight}px`,
              ...(menuPos.openDirection === 'up'
                ? { bottom: `${menuPos.bottom}px` }
                : { top: `${menuPos.top}px` }),
              zIndex: 10050
            }}
            className={`rounded-2xl border border-[#DCE6F2] dark:border-[#293B61] bg-white/98 dark:bg-[#0F1B33]/98 backdrop-blur-xl shadow-[0_18px_40px_-8px_rgba(15,23,42,0.28)] dark:shadow-[0_20px_48px_rgba(2,6,23,0.82)] overflow-y-auto overscroll-contain p-1.5 space-y-1 transition-all duration-150 ${
              menuPos.openDirection === 'up'
                ? 'origin-bottom animate-in fade-in slide-in-from-bottom-2 duration-150'
                : 'origin-top animate-in fade-in slide-in-from-top-2 duration-150'
            }`}
          >
            {menuTitle && (
              <div className="px-2.5 py-1.5 border-b border-[var(--theme-bg-secondary)] dark:border-[#1E2E4E] flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#475569] dark:text-[#93C5FD]">
                  {menuTitle}
                </span>
                <span className="text-[10px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                  {optionCountLabel} opsi
                </span>
              </div>
            )}
            {allowClear && (
              <button
                type="button"
                role="option"
                aria-selected={!selectedOption}
                onClick={() => handleSelect('')}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors cursor-pointer mj-focus-ring ${
                  !selectedOption
                    ? 'bg-[#EFF6FF] dark:bg-[#1D3158] text-[#1D4ED8] dark:text-[#93C5FD] border border-[#BFDBFE] dark:border-[#3B82F6]/40 font-bold'
                    : 'text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#162442] border border-transparent font-medium'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs truncate">{clearLabel}</div>
                  <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
                    Kirim pesan tanpa mengubah tag kategori
                  </div>
                </div>
                {!selectedOption && <Check className="w-4 h-4 shrink-0" />}
              </button>
            )}
            {options.length === 0 ? (
              <div className="px-3 py-3 text-center text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Tidak ada kategori aktif.
              </div>
            ) : (
              options.map(opt => {
                const isSelected =
                  opt.value === value ||
                  opt.value.toUpperCase() === String(value || '').trim().toUpperCase();
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(opt.value)}
                    className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors cursor-pointer mj-focus-ring ${
                      isSelected
                        ? 'bg-[#EFF6FF] dark:bg-[#1D3158] text-[#1D4ED8] dark:text-[#E0F2FE] border border-[#BFDBFE] dark:border-[#38BDF8]/40 font-bold'
                        : 'text-[#1E293B] dark:text-[#E2E8F0] hover:bg-[#F8FAFC] dark:hover:bg-[#162442] border border-transparent font-medium'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      {opt.color && (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                          style={{ backgroundColor: opt.color }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs truncate">{opt.label}</div>
                        {opt.description && (
                          <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8] shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
