import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import {
  ModalLayerTier,
  registerModalLayer,
  shouldHideBottomNavigation,
  getDynamicPopoverZIndex,
  getLayerZIndex,
  getOpenModalCount,
  subscribeModalStack
} from '../utils/modalStack';

const NON_KEYBOARD_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit'
]);

/**
 * Pure helper: determines whether an element is a text-entry control
 * likely to invoke a virtual/soft keyboard on mobile touch devices.
 */
export function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tagName = (el.tagName || '').toUpperCase();
  if (tagName === 'TEXTAREA' || tagName === 'SELECT') return true;
  if (tagName === 'INPUT') {
    const inputType = String((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_KEYBOARD_INPUT_TYPES.has(inputType);
  }
  const htmlEl = el as HTMLElement;
  if (typeof htmlEl.isContentEditable === 'boolean' && htmlEl.isContentEditable) {
    return true;
  }
  return htmlEl.getAttribute?.('contenteditable') === 'true';
}

/**
 * Pure helper for unit tests & runtime: detects if a mobile soft keyboard
 * is actively open based on viewport height shrinkage + editable focus.
 */
export function detectSoftKeyboardOpen(params: {
  visualViewportHeight: number;
  baselineHeight: number;
  windowInnerWidth: number;
  isEditableFocused: boolean;
}): boolean {
  if (!params.isEditableFocused) return false;
  if (params.windowInnerWidth >= 1024) return false;
  if (params.baselineHeight <= 0 || params.visualViewportHeight <= 0) return false;
  return params.baselineHeight - params.visualViewportHeight >= 110;
}

/**
 * Pure helper for unit tests & runtime: bottom navigation hides whenever
 * an active overlay/sidebar/camera requests hiding OR a mobile soft keyboard is open.
 */
export function shouldHideBottomNavWithState(params: {
  hasOverlayHidingNav: boolean;
  isKeyboardOpen: boolean;
}): boolean {
  return Boolean(params.hasOverlayHidingNav || params.isKeyboardOpen);
}

export function useHasOpenModal(): boolean {
  return useSyncExternalStore(
    subscribeModalStack,
    shouldHideBottomNavigation,
    () => false
  );
}

export interface BottomNavVisibilityState {
  isHidden: boolean;
  hasOverlay: boolean;
  isKeyboardOpen: boolean;
}

/**
 * Coordinated visibility hook for all mobile Bottom Navigation bars
 * (`AndroidBottomNav`, `InstallerBottomNav`, `LeaderBottomNav`), floating GPS widget,
 * and floating loading indicator positioning.
 *
 * Automatically hides when:
 * - Any overlay, sidebar drawer, modal, camera, scanner, or lightbox is active
 * - An editable input/textarea/select triggers the soft keyboard on mobile viewports
 */
export function useBottomNavVisibility(): BottomNavVisibilityState {
  const hasOverlay = useHasOpenModal();
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    let baselineHeight = Math.max(
      window.innerHeight || 0,
      window.visualViewport?.height || 0
    );
    let focusGraceTimer: ReturnType<typeof setTimeout> | null = null;

    const evaluate = () => {
      const vw = window.innerWidth || 0;
      const vvHeight = window.visualViewport?.height ?? window.innerHeight ?? 0;
      const focused = isEditableElement(document.activeElement);

      if (!focused && vvHeight > baselineHeight) {
        baselineHeight = vvHeight;
      } else if (focused && vvHeight > baselineHeight) {
        baselineHeight = vvHeight;
      }

      const nextOpen = detectSoftKeyboardOpen({
        visualViewportHeight: vvHeight,
        baselineHeight,
        windowInnerWidth: vw,
        isEditableFocused: focused
      });
      setIsKeyboardOpen(prev => (prev === nextOpen ? prev : nextOpen));
    };

    const handleFocusIn = () => {
      if (focusGraceTimer) {
        clearTimeout(focusGraceTimer);
        focusGraceTimer = null;
      }
      // Small delay allows mobile browser visualViewport to resize smoothly
      focusGraceTimer = setTimeout(evaluate, 120);
    };

    const handleFocusOut = () => {
      if (focusGraceTimer) clearTimeout(focusGraceTimer);
      focusGraceTimer = setTimeout(() => {
        if (!isEditableElement(document.activeElement)) {
          baselineHeight = Math.max(
            window.innerHeight || 0,
            window.visualViewport?.height || 0
          );
          setIsKeyboardOpen(false);
        } else {
          evaluate();
        }
      }, 90);
    };

    const handleOrientationOrWindowResize = () => {
      if (!isEditableElement(document.activeElement)) {
        baselineHeight = Math.max(
          window.innerHeight || 0,
          window.visualViewport?.height || 0
        );
      }
      evaluate();
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', evaluate);
    window.addEventListener('resize', handleOrientationOrWindowResize);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      if (focusGraceTimer) clearTimeout(focusGraceTimer);
      vv?.removeEventListener('resize', evaluate);
      window.removeEventListener('resize', handleOrientationOrWindowResize);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  const isHidden = shouldHideBottomNavWithState({
    hasOverlayHidingNav: hasOverlay,
    isKeyboardOpen
  });

  return {
    isHidden,
    hasOverlay,
    isKeyboardOpen
  };
}

export function useOpenModalCount(): number {
  return useSyncExternalStore(
    subscribeModalStack,
    getOpenModalCount,
    () => 0
  );
}

export function useModalPopoverZIndex(): number {
  return useSyncExternalStore(
    subscribeModalStack,
    getDynamicPopoverZIndex,
    () => 55
  );
}

export interface UseModalLayerOptions {
  tier?: ModalLayerTier;
  hidesBottomNav?: boolean;
  lockScroll?: boolean;
}

/**
 * Registers an open modal / drawer / lightbox in the global stack
 * and returns both its deterministic z-index and stable layerId.
 */
export function useModalLayerInfo(
  isOpen: boolean,
  options: UseModalLayerOptions = {}
): { zIndex: number; layerId: string } {
  const reactId = useId();
  const layerId = `layer-${reactId}`;
  const tier = options.tier ?? 'modal';
  const hidesBottomNav = options.hidesBottomNav ?? true;
  const lockScroll = options.lockScroll ?? true;

  useEffect(() => {
    if (!isOpen) return;
    return registerModalLayer(layerId, {
      tier,
      hidesBottomNav,
      lockScroll
    });
  }, [isOpen, layerId, tier, hidesBottomNav, lockScroll]);

  const zIndex = useSyncExternalStore(
    subscribeModalStack,
    () => getLayerZIndex(isOpen ? layerId : null, tier),
    () => getLayerZIndex(null, tier)
  );

  return { zIndex, layerId };
}

/**
 * Registers an open modal / drawer / lightbox in the global stack
 * and returns its deterministic z-index.
 */
export function useModalLayer(
  isOpen: boolean,
  options: UseModalLayerOptions = {}
): number {
  return useModalLayerInfo(isOpen, options).zIndex;
}
