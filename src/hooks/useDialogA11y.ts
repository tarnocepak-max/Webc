import { useEffect, useRef } from 'react';
import { trapDrawerTabNavigation } from '../components/layout/sidebar/MobileNavigationDrawer';
import { getTopmostModalLayerId } from '../utils/modalStack';

export interface UseDialogA11yOptions {
  isOpen: boolean;
  containerRef: React.RefObject<HTMLElement | null>;
  onClose?: () => void;
  /** When false, Escape will not close the dialog (e.g. while an async mutation is submitting). */
  canClose?: boolean;
  /** Optional modalStack layer ID; when provided, only the topmost layer handles Escape & Tab trap. */
  layerId?: string | null;
  /** Trap Tab/Shift+Tab inside containerRef (default true). */
  trapFocus?: boolean;
  /** Restore focus to previously active element on close (default true). */
  restoreFocus?: boolean;
  /** Optional initial element to focus when opened. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}

/**
 * Shared accessibility & keyboard primitive for modals, drawers, and dialogs:
 * - Topmost-layer-only Escape handling (nested modals close one at a time)
 * - Focus trapping (reusing proven MobileNavigationDrawer helper)
 * - Safe focus restoration back to the triggering control on close
 */
export function useDialogA11y({
  isOpen,
  containerRef,
  onClose,
  canClose = true,
  layerId,
  trapFocus = true,
  restoreFocus = true,
  initialFocusRef
}: UseDialogA11yOptions): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const canCloseRef = useRef(canClose);

  useEffect(() => {
    onCloseRef.current = onClose;
    canCloseRef.current = canClose;
  }, [onClose, canClose]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;

    const active = document.activeElement as HTMLElement | null;
    previousFocusRef.current =
      active && active !== document.body && typeof active.focus === 'function' ? active : null;

    let focusRaf: number | null = null;
    if (typeof requestAnimationFrame === 'function') {
      focusRaf = requestAnimationFrame(() => {
        const container = containerRef.current;
        if (!container) return;
        if (initialFocusRef?.current && typeof initialFocusRef.current.focus === 'function') {
          initialFocusRef.current.focus();
          return;
        }
        if (document.activeElement && container.contains(document.activeElement)) {
          return;
        }
        // Focus container only if no focusable child already claimed focus
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus({ preventScroll: true });
      });
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (layerId) {
        const topId = getTopmostModalLayerId();
        if (topId && topId !== layerId) return;
      }

      if (e.key === 'Escape') {
        if (onCloseRef.current && canCloseRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (trapFocus && e.key === 'Tab' && containerRef.current) {
        trapDrawerTabNavigation(e, containerRef.current, document.activeElement);
      }
    };

    window.addEventListener('keydown', handleKeyDown, false);

    return () => {
      if (focusRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(focusRaf);
      }
      window.removeEventListener('keydown', handleKeyDown, false);
      if (restoreFocus) {
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        if (prev && typeof prev.focus === 'function' && prev.isConnected !== false) {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              if (prev.isConnected !== false) {
                prev.focus({ preventScroll: true });
              }
            });
          } else {
            prev.focus();
          }
        }
      }
    };
  }, [isOpen, containerRef, layerId, trapFocus, restoreFocus, initialFocusRef]);
}
