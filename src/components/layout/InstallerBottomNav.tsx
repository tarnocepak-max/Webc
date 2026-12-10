import React, { useEffect, useMemo, useRef } from 'react';
import { LayoutDashboard, ClipboardList, MessageSquare, MessageCircle } from 'lucide-react';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';
import { DynamicCurvedBottomNav, DynamicCurvedNavItem } from './DynamicCurvedBottomNav';

interface InstallerBottomNavProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  pendingTasksCount?: number;
  unreadMessagesCount?: number;
  waPendingCount?: number;
}

export const InstallerBottomNav: React.FC<InstallerBottomNavProps> = ({
  activeTab,
  onTabChange,
  pendingTasksCount = 0,
  unreadMessagesCount = 0,
  waPendingCount = 0
}) => {
  const { isHidden } = useBottomNavVisibility();
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (navRef.current) {
      (navRef.current as HTMLElement & { inert?: boolean }).inert = isHidden;
    }
  }, [isHidden]);

  const resolvedActiveId = useMemo(() => {
    if (activeTab === 'installer_dashboard') return 'installer_dashboard';
    if (activeTab === 'installer_portal' || activeTab === 'installer_tasks') {
      return 'installer_tasks';
    }
    if (activeTab === 'installer_whatsapp' || activeTab === 'whatsapp') {
      return 'installer_whatsapp';
    }
    if (activeTab === 'installer_chat' || activeTab === 'contact_centre' || activeTab === 'live_chat') {
      return 'installer_chat';
    }
    return 'installer_dashboard';
  }, [activeTab]);

  const triggerHapticAndNavigate = (tabId: string) => {
    if (typeof window !== 'undefined' && window.navigator?.vibrate) {
      try {
        window.navigator.vibrate(15);
      } catch {
        // ignore unsupported vibrate errors
      }
    }
    onTabChange(tabId);
  };

  const items: DynamicCurvedNavItem[] = useMemo(
    () => [
      {
        id: 'installer_dashboard',
        label: 'Dashboard',
        icon: LayoutDashboard,
        onClick: () => triggerHapticAndNavigate('installer_dashboard')
      },
      {
        id: 'installer_tasks',
        label: 'Tugas Saya',
        icon: ClipboardList,
        onClick: () => triggerHapticAndNavigate('installer_tasks'),
        badge: pendingTasksCount > 0 ? pendingTasksCount : undefined,
        badgeToneClass: 'bg-[#C88735] dark:bg-amber-500 text-white font-bold'
      },
      {
        id: 'installer_whatsapp',
        label: 'WhatsApp',
        icon: MessageSquare,
        onClick: () => triggerHapticAndNavigate('installer_whatsapp'),
        showDot: waPendingCount > 0,
        dotAriaLabel: 'Ada konfirmasi WhatsApp tertunda'
      },
      {
        id: 'installer_chat',
        label: 'Live Chat',
        icon: MessageCircle,
        onClick: () => triggerHapticAndNavigate('installer_chat'),
        badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined,
        badgeToneClass: 'bg-[#D45B66] dark:bg-rose-500 text-white font-bold'
      }
    ],
    [pendingTasksCount, unreadMessagesCount, waPendingCount, onTabChange]
  );

  return (
    <nav
      ref={navRef}
      aria-label="Navigasi Bawah Teknisi"
      aria-hidden={isHidden}
      data-testid="installer-bottom-nav"
      data-hidden={isHidden ? 'true' : 'false'}
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-0 z-40 px-3 pointer-events-none select-none overflow-visible"
    >
      <DynamicCurvedBottomNav
        items={items}
        activeId={resolvedActiveId}
        isHidden={isHidden}
        touchSize="default"
        maxWidthClass="max-w-md"
      />
    </nav>
  );
};
