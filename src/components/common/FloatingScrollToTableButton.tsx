import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';
import {
  isTargetElementVisibleInViewport,
  shouldShowFloatingScrollToTable
} from '../../utils/kpiNavigationHelpers';

export interface FloatingScrollToTableButtonProps {
  /** True only when a KPI card is actively selected on a MODE A (same-page KPI + table) screen */
  enabled: boolean;
  /** Ref attached to the target WO table / queue container on the same page */
  targetRef: React.RefObject<HTMLElement | null>;
  /** Hide button while loading placeholders prevent accurate scrolling */
  isLoading?: boolean;
  /** Accessible label describing the scroll target */
  ariaLabel?: string;
  /** Optional tooltip text */
  title?: string;
  /** Optional callback triggered after scroll starts */
  onScrolled?: () => void;
  /** Optional test ID for automated verification */
  testId?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * MoraJaws Dark Purple Gloss circular floating down-arrow button.
 * Strictly for MODE A (same-page KPI + table navigation) — never mounted globally
 * and never used for cross-menu navigation.
 */
export const FloatingScrollToTableButton: React.FC<FloatingScrollToTableButtonProps> = ({
  enabled,
  targetRef,
  isLoading = false,
  ariaLabel = 'Scroll ke tabel Work Order',
  title = 'Lihat tabel Work Order',
  onScrolled,
  testId = 'floating-scroll-to-table-btn'
}) => {
  const { isHidden: isOverlayHidden } = useBottomNavVisibility();
  const [isTargetVisible, setIsTargetVisible] = useState(false);
  const [hasMountedOnce, setHasMountedOnce] = useState(false);
  const rafIdRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);

  useEffect(() => {
    if (enabled) {
      setHasMountedOnce(true);
    }
  }, [enabled]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const checkVisibilityFallback = useCallback(() => {
    if (typeof window === 'undefined') return;
    const el = targetRef.current;
    if (!el) {
      setIsTargetVisible(false);
      return;
    }
    const rect = el.getBoundingClientRect();
    const visible = isTargetElementVisibleInViewport(
      rect,
      window.innerHeight || 0,
      72,
      window.innerWidth < 1024 ? 148 : 96
    );
    setIsTargetVisible(prev => (prev === visible ? prev : visible));
  }, [targetRef]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setIsTargetVisible(false);
      return;
    }

    const el = targetRef.current;
    checkVisibilityFallback();

    let observer: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        entries => {
          const entry = entries[0];
          if (!entry) return;
          const visible = Boolean(entry.isIntersecting && entry.intersectionRatio >= 0.08);
          setIsTargetVisible(visible);
        },
        {
          root: null,
          rootMargin: window.innerWidth < 1024 ? '-72px 0px -148px 0px' : '-72px 0px -96px 0px',
          threshold: [0, 0.08, 0.2]
        }
      );
      observer.observe(el);
    }

    const handleScrollOrResize = () => {
      checkVisibilityFallback();
    };

    window.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });

    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [enabled, targetRef, checkVisibilityFallback, isLoading]);

  const handleScrollToTable = useCallback(() => {
    if (typeof window === 'undefined') return;
    retryCountRef.current = 0;

    const executeScroll = () => {
      const targetEl = targetRef.current;
      if (!targetEl) {
        if (retryCountRef.current < 4 && typeof window.requestAnimationFrame === 'function') {
          retryCountRef.current += 1;
          rafIdRef.current = window.requestAnimationFrame(executeScroll);
        }
        return;
      }

      const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
      if (typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({ behavior, block: 'start' });
      }
      onScrolled?.();
    };

    if (typeof window.requestAnimationFrame === 'function') {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = window.requestAnimationFrame(executeScroll);
    } else {
      executeScroll();
    }
  }, [targetRef, onScrolled]);

  const shouldShow = shouldShowFloatingScrollToTable({
    enabled,
    isTargetVisible,
    isLoading,
    isOverlayHidden
  });

  if (!hasMountedOnce && !shouldShow) {
    return null;
  }

  return (
    <div
      className={`fixed right-4 sm:right-6 bottom-[calc(5.6rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 z-30 transition-all duration-200 ease-out motion-reduce:transition-none ${
        shouldShow
          ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
          : 'opacity-0 translate-y-2.5 scale-90 pointer-events-none motion-reduce:transform-none'
      }`}
      aria-hidden={!shouldShow}
    >
      <button
        type="button"
        data-testid={testId}
        tabIndex={shouldShow ? 0 : -1}
        aria-label={ariaLabel}
        title={title}
        onClick={handleScrollToTable}
        className={[
          'group relative w-12 h-12 min-w-[48px] min-h-[48px] rounded-full',
          'inline-flex items-center justify-center cursor-pointer select-none',
          'bg-gradient-to-b from-[#9D63F2] via-[#6B21C8] to-[#41107E]',
          'dark:from-[#B486FF] dark:via-[#7330CF] dark:to-[#3A116F]',
          'text-white border border-[#DEC9FF]/80 dark:border-[#C8A8FF]/55',
          'shadow-[0_10px_24px_-6px_rgba(65,16,126,0.55),0_3px_8px_-2px_rgba(65,16,126,0.32),inset_0_1px_1px_rgba(255,255,255,0.48)]',
          'dark:shadow-[0_12px_28px_-6px_rgba(0,0,0,0.72),0_0_20px_rgba(141,67,239,0.42),inset_0_1px_1px_rgba(255,255,255,0.36)]',
          'hover:brightness-110 hover:-translate-y-0.5',
          'active:scale-95 active:translate-y-0.5 active:brightness-95',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--theme-bg)]',
          'transition-all duration-150 ease-out motion-reduce:transition-none motion-reduce:transform-none'
        ].join(' ')}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 top-1 h-3 rounded-full bg-gradient-to-b from-white/40 to-transparent"
        />
        <ArrowDown
          className="relative w-5 h-5 stroke-[2.5] transition-transform duration-150 group-hover:translate-y-0.5 motion-reduce:transition-none motion-reduce:transform-none"
          aria-hidden="true"
        />
      </button>
    </div>
  );
};
