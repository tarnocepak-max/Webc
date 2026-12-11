import React, { useEffect, useRef } from 'react';
import { useModalLayer } from '../../../hooks/useModalLayer';

interface MobileNavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function hasSelfOrAncestor(el: Element, predicate: (node: Element) => boolean): boolean {
  let curr: Element | null = el;
  while (curr) {
    if (predicate(curr)) return true;
    curr = curr.parentElement;
  }
  return false;
}

function isFocusableCandidate(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.hasAttribute('disabled')) {
    return false;
  }
  if (el.getAttribute('aria-disabled') === 'true') {
    return false;
  }
  if (
    hasSelfOrAncestor(
      el,
      node =>
        node.hasAttribute('inert') ||
        node.hasAttribute('hidden') ||
        node.getAttribute('aria-hidden') === 'true'
    )
  ) {
    return false;
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    } catch {
      // Ignore synthetic elements not supported by getComputedStyle
    }
  }
  return true;
}

export function getDrawerFocusableElements(container: ParentNode): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter(isFocusableCandidate);
}

export function findInitialDrawerFocusTarget(container: ParentNode): HTMLElement | null {
  const explicitClose = container.querySelector<HTMLElement>(
    '[data-sidebar-close="true"], button[aria-label="Tutup Menu"]'
  );
  if (explicitClose && isFocusableCandidate(explicitClose)) {
    return explicitClose;
  }
  const focusables = getDrawerFocusableElements(container);
  return focusables[0] ?? null;
}

export function trapDrawerTabNavigation(
  event: { key: string; shiftKey?: boolean; preventDefault: () => void },
  container: ParentNode & { contains?: (node: Node | null) => boolean },
  activeElement: Element | null
): boolean {
  if (event.key !== 'Tab') return false;

  const focusables = getDrawerFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    if (typeof (container as unknown as HTMLElement).focus === 'function') {
      (container as unknown as HTMLElement).focus();
    }
    return true;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const isInsideContainer =
    typeof container.contains === 'function' ? container.contains(activeElement) : focusables.includes(activeElement as HTMLElement);

  if (event.shiftKey) {
    if (!isInsideContainer || activeElement === first) {
      event.preventDefault();
      last.focus();
      return true;
    }
    return false;
  }

  if (!isInsideContainer || activeElement === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

export const MobileNavigationDrawer: React.FC<MobileNavigationDrawerProps> = ({
  isOpen,
  onClose,
  children
}) => {
  const drawerRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const drawerZ = useModalLayer(isOpen, {
    tier: 'drawer',
    hidesBottomNav: true,
    lockScroll: true
  });

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;

    const active = document.activeElement;
    if (
      active &&
      active !== document.body &&
      typeof (active as HTMLElement).focus === 'function'
    ) {
      previousFocusRef.current = active as HTMLElement;
    } else {
      previousFocusRef.current = null;
    }

    const drawerEl = drawerRef.current;
    if (drawerEl) {
      const initialTarget = findInitialDrawerFocusTarget(drawerEl);
      if (initialTarget) {
        initialTarget.focus();
      } else {
        drawerEl.focus();
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && drawerRef.current) {
        trapDrawerTabNavigation(e, drawerRef.current, document.activeElement);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const triggerEl = previousFocusRef.current;
      previousFocusRef.current = null;
      if (
        triggerEl &&
        triggerEl.isConnected !== false &&
        typeof triggerEl.focus === 'function'
      ) {
        triggerEl.focus();
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      <div
        style={{ zIndex: Math.max(45, drawerZ - 2) }}
        className="fixed inset-0 mj-sb-backdrop bg-[rgba(var(--theme-sb-deep-rgb),0.35)] dark:bg-[#0B041B]/75 transition-opacity duration-200"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Menu navigasi"
        tabIndex={-1}
        data-testid="app-sidebar"
        data-drawer-mode="true"
        data-mini-mode="false"
        style={{ zIndex: drawerZ }}
        className="fixed inset-y-0 left-0 w-[86vw] max-w-[320px] sm:max-w-[340px] rounded-r-[14px] mj-floating-sidebar-drawer dark:bg-[#160D29]/95 dark:text-[#CEC0E8] dark:border-r dark:border-[#4B386B]/80 dark:shadow-[0_20px_50px_rgba(0,0,0,0.48)] flex flex-col h-dvh pb-safe select-none transition-transform duration-200 ease-out"
      >
        {children}
      </aside>
    </>
  );
};
