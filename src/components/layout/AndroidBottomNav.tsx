import React, { useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { useUIConfig } from '../../context/UIConfigContext';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';
import { DynamicCurvedBottomNav, DynamicCurvedNavItem } from './DynamicCurvedBottomNav';
import { canAccessVerificationDesk, type Permission } from '../../services/authService';
import {
  LayoutDashboard,
  Ticket as TicketIcon,
  Inbox,
  FileSpreadsheet,
  MessageCircle,
  Menu
} from 'lucide-react';

interface AndroidBottomNavProps {
  activeTab: string;
  onNavigate: (tab: string) => void;
  onToggleMenu: () => void;
  isMenuOpen: boolean;
}

export interface BuildAndroidBottomNavItemsParams {
  role?: string | null;
  hasPermission?: (permission: Permission) => boolean;
  verifNavMenuItem?: { visible?: boolean; roles?: string[] } | null;
  woAssignedTodayCount?: number | null;
  butuhApprovalCount: number;
  unreadMessages: number;
  isMenuOpen: boolean;
  onNavigate: (tab: string) => void;
  onToggleMenu: () => void;
}

export function buildAndroidBottomNavItems(
  params: BuildAndroidBottomNavItemsParams
): DynamicCurvedNavItem[] {
  const {
    role,
    hasPermission,
    verifNavMenuItem,
    woAssignedTodayCount,
    butuhApprovalCount,
    unreadMessages,
    isMenuOpen,
    onNavigate,
    onToggleMenu
  } = params;

  const isSuperOrDispatch = role === 'super_admin' || role === 'dispatch';
  const canImportWO = role === 'super_admin';
  const canSeeVerification = canAccessVerificationDesk(role, hasPermission, verifNavMenuItem);
  const resolvedTicketMyRepublicCount =
    isSuperOrDispatch &&
    typeof woAssignedTodayCount === 'number' &&
    Number.isFinite(woAssignedTodayCount) &&
    woAssignedTodayCount > 0
      ? Math.trunc(woAssignedTodayCount)
      : 0;

  const list: DynamicCurvedNavItem[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      mobileLabel: 'Home',
      icon: LayoutDashboard,
      onClick: () => onNavigate('dashboard')
    },
    {
      id: 'tickets',
      label: 'Tiket WO',
      icon: TicketIcon,
      onClick: () => onNavigate('tickets'),
      badge: resolvedTicketMyRepublicCount > 0 ? resolvedTicketMyRepublicCount : undefined,
      exactBadge: true,
      badgeToneClass: 'bg-[#D45B66] dark:bg-rose-500 text-white font-bold'
    }
  ];

  if (canSeeVerification) {
    list.push({
      id: 'verification_desk',
      label: 'Verifikasi',
      icon: Inbox,
      onClick: () => onNavigate('verification_desk'),
      badge: butuhApprovalCount > 0 ? butuhApprovalCount : undefined,
      badgeToneClass: 'bg-[#D45B66] dark:bg-rose-500 text-white font-bold',
      testId: 'android-bottom-nav-verifikasi'
    });
  }

  if (canImportWO) {
    list.push({
      id: 'import',
      label: 'Import WO',
      mobileLabel: 'Import',
      icon: FileSpreadsheet,
      onClick: () => onNavigate('import')
    });
  } else if (isSuperOrDispatch) {
    list.push({
      id: 'report_data_wo',
      label: 'Report WO',
      mobileLabel: 'Report',
      icon: FileSpreadsheet,
      onClick: () => onNavigate('report_data_wo')
    });
  }

  list.push(
    {
      id: 'contact_centre',
      label: 'LiveChat',
      icon: MessageCircle,
      onClick: () => onNavigate('contact_centre'),
      badge: unreadMessages > 0 ? unreadMessages : undefined,
      badgeToneClass: 'bg-[#218A63] dark:bg-emerald-500 text-white font-bold'
    },
    {
      id: '__menu__',
      label: 'Menu',
      icon: Menu,
      onClick: onToggleMenu,
      ariaCurrent: undefined,
      ariaExpanded: isMenuOpen,
      testId: 'mobile-bottom-menu-toggle'
    }
  );

  return list;
}

export const AndroidBottomNav: React.FC<AndroidBottomNavProps> = ({
  activeTab,
  onNavigate,
  onToggleMenu,
  isMenuOpen
}) => {
  const {
    scopedTickets,
    currentUser,
    totalLiveChatUnreadCount,
    hasPermission,
    woAssignedTodayCount,
    staffAccessMode
  } = useApp();
  const isLeaveRestricted =
    currentUser.role === 'dispatch' && staffAccessMode === 'LEAVE_RESTRICTED';
  const unreadMessages = totalLiveChatUnreadCount;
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
        (t) => !t.isArchived && !t.isDeleted && t.approvalStatus === 'BUTUH APPROVAL'
      ).length,
    [scopedTickets]
  );

  const verifNavMenuItem = useMemo(
    () => standaloneMenus.find((m) => m && m.id === 'verification_desk') || null,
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
        woAssignedTodayCount: isLeaveRestricted ? null : woAssignedTodayCount,
        butuhApprovalCount,
        unreadMessages,
        isMenuOpen,
        onNavigate,
        onToggleMenu
      }),
    [
      currentUser.role,
      hasPermission,
      verifNavMenuItem,
      isLeaveRestricted,
      woAssignedTodayCount,
      butuhApprovalCount,
      unreadMessages,
      isMenuOpen,
      onNavigate,
      onToggleMenu
    ]
  );

  const resolvedActiveId = useMemo(() => {
    if (isMenuOpen) return '__menu__';
    return items.some((item) => item.id === activeTab) ? activeTab : null;
  }, [isMenuOpen, items, activeTab]);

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
