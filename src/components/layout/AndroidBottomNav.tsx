import React, { useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { useUIConfig } from '../../context/UIConfigContext';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';
import { DynamicCurvedBottomNav, DynamicCurvedNavItem } from './DynamicCurvedBottomNav';
import { canAccessVerificationDesk, type Permission } from '../../services/authService';
import {
  LayoutDashboard,
  Ticket as TicketIcon,
  ListChecks,
  Hourglass,
  Headset
} from 'lucide-react';

interface AndroidBottomNavProps {
  activeTab: string;
  onNavigate: (tab: string) => void;
  onToggleMenu?: () => void;
  isMenuOpen?: boolean;
}

export interface BuildAndroidBottomNavItemsParams {
  role?: string | null;
  hasPermission?: (permission: Permission) => boolean;
  verifNavMenuItem?: { visible?: boolean; roles?: string[] } | null;
  ticketMyRepublicCount?: number;
  /** @deprecated Use ticketMyRepublicCount (WO Assigned Aggregate Count) */
  totalActiveTickets?: number;
  butuhApprovalCount: number;
  overdueCount?: number;
  unreadMessages: number;
  isMenuOpen?: boolean;
  onNavigate: (tab: string) => void;
  onToggleMenu?: () => void;
}

export function buildAndroidBottomNavItems(
  params: BuildAndroidBottomNavItemsParams
): DynamicCurvedNavItem[] {
  const {
    role,
    hasPermission,
    verifNavMenuItem,
    ticketMyRepublicCount,
    totalActiveTickets,
    butuhApprovalCount,
    overdueCount = 0,
    unreadMessages,
    onNavigate
  } = params;

  const isSuperAdmin = role === 'super_admin';
  const isDispatch = role === 'dispatch';
  const isSuperOrDispatch = isSuperAdmin || isDispatch;
  const canSeeVerification = canAccessVerificationDesk(role, hasPermission, verifNavMenuItem);
  const resolvedTicketMyRepublicCount = isSuperOrDispatch
    ? Number(ticketMyRepublicCount ?? totalActiveTickets ?? 0)
    : 0;

  const list: DynamicCurvedNavItem[] = [];

  // Super Admin has 5 tabs (Dashboard, Tickets, Verification, Overdue, Chat)
  // Dispatch has 4 tabs (Tickets, Verification, Overdue, Chat) and excludes Import WO
  if (!isDispatch) {
    list.push({
      id: 'dashboard',
      label: 'Dashboard',
      mobileLabel: 'Home',
      icon: LayoutDashboard,
      onClick: () => onNavigate('dashboard')
    });
  }

  list.push({
    id: 'tickets',
    label: 'Tickets',
    icon: TicketIcon,
    onClick: () => onNavigate('tickets'),
    badge: resolvedTicketMyRepublicCount > 0 ? resolvedTicketMyRepublicCount : undefined,
    exactBadge: true,
    badgeToneClass: 'bg-[#D45B66] dark:bg-rose-500 text-white font-bold'
  });

  if (canSeeVerification) {
    list.push({
      id: 'verification_desk',
      label: 'Verification',
      mobileLabel: 'Verify',
      icon: ListChecks,
      onClick: () => onNavigate('verification_desk'),
      badge: butuhApprovalCount > 0 ? butuhApprovalCount : undefined,
      badgeToneClass: 'bg-[#D45B66] dark:bg-rose-500 text-white font-bold',
      testId: 'android-bottom-nav-verifikasi'
    });
  }

  list.push(
    {
      id: 'overdue_wo',
      label: 'Overdue',
      icon: Hourglass,
      onClick: () => onNavigate('overdue_wo'),
      badge: overdueCount > 0 ? overdueCount : undefined,
      badgeToneClass: 'bg-[#D45B66] dark:bg-rose-500 text-white font-bold'
    },
    {
      id: 'contact_centre',
      label: 'Chat',
      icon: Headset,
      onClick: () => onNavigate('contact_centre'),
      badge: unreadMessages > 0 ? unreadMessages : undefined,
      badgeToneClass: 'bg-[#218A63] dark:bg-emerald-500 text-white font-bold'
    }
  );

  return list;
}

export const AndroidBottomNav: React.FC<AndroidBottomNavProps> = ({
  activeTab,
  onNavigate
}) => {
  const {
    scopedTickets,
    currentUser,
    totalLiveChatUnreadCount,
    hasPermission,
    ticketMyRepublicCount,
    overdueSummary
  } = useApp();
  const unreadMessages = totalLiveChatUnreadCount;
  const overdueCount = overdueSummary?.totalOverdue || 0;
  const { config, standaloneMenus } = useUIConfig();
  const { isHidden } = useBottomNavVisibility();
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (navRef.current) {
      (navRef.current as HTMLElement & { inert?: boolean }).inert = isHidden;
    }
  }, [isHidden]);

  const butuhApprovalCount = useMemo(
    () =>
      scopedTickets.filter(
        t => !t.isArchived && !t.isDeleted && t.approvalStatus === 'BUTUH APPROVAL'
      ).length,
    [scopedTickets]
  );

  const verifNavMenuItem = useMemo(
    () => standaloneMenus.find(m => m && m.id === 'verification_desk') || null,
    [standaloneMenus]
  );

  const touchSize =
    config.device?.android?.touchTargetSize === 'large'
      ? 'large'
      : config.device?.android?.touchTargetSize === 'compact'
      ? 'compact'
      : 'default';

  const items: DynamicCurvedNavItem[] = useMemo(
    () =>
      buildAndroidBottomNavItems({
        role: currentUser.role,
        hasPermission,
        verifNavMenuItem,
        ticketMyRepublicCount,
        butuhApprovalCount,
        overdueCount,
        unreadMessages,
        onNavigate
      }),
    [
      currentUser.role,
      hasPermission,
      verifNavMenuItem,
      ticketMyRepublicCount,
      butuhApprovalCount,
      overdueCount,
      unreadMessages,
      onNavigate
    ]
  );

  const resolvedActiveId = useMemo(() => {
    return items.some(item => item.id === activeTab) ? activeTab : null;
  }, [items, activeTab]);

  return (
    <nav
      ref={navRef}
      aria-label="Mobile Bottom Navigation"
      aria-hidden={isHidden}
      data-testid="android-bottom-nav"
      data-hidden={isHidden ? 'true' : 'false'}
      className="fixed bottom-[max(0.65rem,env(safe-area-inset-bottom))] inset-x-0 z-40 px-3 pointer-events-none select-none overflow-visible"
    >
      <DynamicCurvedBottomNav
        items={items}
        activeId={resolvedActiveId}
        isHidden={isHidden}
        touchSize={touchSize}
        maxWidthClass="max-w-lg"
      />
    </nav>
  );
};
