import React, { useEffect } from 'react';
import { useModalLayer } from '../../../hooks/useModalLayer';

interface MobileNavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export const MobileNavigationDrawer: React.FC<MobileNavigationDrawerProps> = ({
  isOpen,
  onClose,
  children
}) => {
  const drawerZ = useModalLayer(isOpen, {
    tier: 'drawer',
    hidesBottomNav: true,
    lockScroll: true
  });

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      <div
        style={{ zIndex: Math.max(45, drawerZ - 2) }}
        className="fixed inset-0 bg-[rgba(var(--theme-sb-deep-rgb),0.35)] dark:bg-slate-950/70 backdrop-blur-xs transition-opacity duration-200"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        data-testid="app-sidebar"
        data-drawer-mode="true"
        data-mini-mode="false"
        style={{ zIndex: drawerZ }}
        className="fixed inset-y-0 left-0 w-[86vw] max-w-[320px] sm:max-w-[340px] rounded-r-[22px] mj-floating-sidebar-drawer dark:bg-[#140B29]/95 dark:backdrop-blur-2xl dark:text-[#CEC0E8] dark:border-r dark:border-white/[0.14] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)] flex flex-col h-dvh pb-safe select-none transition-transform duration-200 ease-out"
      >
        {children}
      </aside>
    </>
  );
};
