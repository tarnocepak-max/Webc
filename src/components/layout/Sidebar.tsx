import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { useUIConfig } from '../../context/UIConfigContext';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import { Ticket, StandaloneMenuItem as StandaloneMenuConfig } from '../../types/index.ts';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import {
  countLeaderUnsignWorkOrders,
  formatLeaderUnsignBadge
} from '../../services/assignmentClientHelpers';
import { canAccessVerificationDesk } from '../../services/authService';
import { buildRoleNavigationWorkspace } from '../../constants/roleNavigationLayout';
import { SidebarBrand } from './sidebar/SidebarBrand';
import { StandaloneMenuItem } from './sidebar/StandaloneMenuItem';
import { AccordionNavigation } from './sidebar/AccordionNavigation';
import { SidebarUserProfile } from './sidebar/SidebarUserProfile';
import { MobileNavigationDrawer } from './sidebar/MobileNavigationDrawer';
import { CollapsedFloatingTooltip } from './sidebar/CollapsedFloatingTooltip';
import { ColoredNavIcon, SidebarIconGradientDefs } from './sidebar/ColoredNavIcon';
import { resolveNavCategoryPalette } from './sidebar/navIconPalette';
import {
  FloatingTooltipState,
  SidebarBadgeInfo,
  WorkspaceCategoryWithSubmenus
} from './sidebar/SidebarTypes';
import {
  LayoutDashboard,
  FileSpreadsheet,
  Ticket as TicketIcon,
  Users2,
  MessageSquareQuote,
  Sliders,
  History,
  X,
  RefreshCw,
  Database,
  KeyRound,
  LogOut,
  Calendar,
  Activity,
  MessageSquare,
  ShieldCheck,
  Building2,
  FileText,
  UserCheck,
  BarChart3,
  UserPlus,
  SlidersHorizontal,
  FolderTree,
  Bell,
  Settings as SettingsIcon,
  CheckCircle2,
  ListOrdered,
  Wrench,
  Layers,
  Map as MapIcon,
  MapPin,
  HelpCircle,
  Folder,
  Search,
  Loader2,
  ArrowUpRight,
  ArrowRightLeft,
  Inbox,
  AlertTriangle,
  ClipboardList,
  GitBranch,
  ListFilter,
  Server
} from 'lucide-react';

interface SidebarProps {
  activeTab: string;
  onNavigate: (tab: string) => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  sidebarState: 'expanded' | 'minimized' | 'closed';
  onChangeState: (state: 'expanded' | 'minimized' | 'closed') => void;
}

export const ICON_REGISTRY: Record<string, React.ElementType> = {
  LayoutDashboard,
  FileSpreadsheet,
  Ticket: TicketIcon,
  TicketIcon,
  Users2,
  MessageSquareQuote,
  Sliders,
  History,
  RefreshCw,
  Database,
  KeyRound,
  LogOut,
  Calendar,
  Activity,
  MessageSquare,
  ShieldCheck,
  Building2,
  FileText,
  UserCheck,
  BarChart3,
  UserPlus,
  SlidersHorizontal,
  FolderTree,
  Bell,
  Settings: SettingsIcon,
  CheckCircle2,
  ListOrdered,
  Wrench,
  Layers,
  Map: MapIcon,
  MapIcon,
  MapPin,
  HelpCircle,
  Folder,
  ArrowRightLeft,
  Inbox,
  AlertTriangle,
  ClipboardList,
  GitBranch,
  ListFilter,
  Server
};

export const resolveNavIcon = (iconName?: string): React.ElementType => {
  if (!iconName) return Folder;
  return ICON_REGISTRY[iconName] || Folder;
};

const isMainMenuActive = (itemId: string, activeTab: string): boolean =>
  activeTab === itemId ||
  (itemId === 'tickets' && (activeTab === 'tickets' || activeTab === 'wo_management')) ||
  (itemId === 'wo_assignment' && (activeTab === 'wo_assignment' || activeTab === 'leader_portal')) ||
  (itemId === 'installer_portal' && (activeTab === 'installer_portal' || activeTab === 'installer_dashboard'));

const isSubmenuActive = (subId: string, activeTab: string): boolean =>
  activeTab === subId ||
  (subId === 'database_management' && activeTab === 'data_deletion') ||
  (subId === 'data_sync' &&
    (activeTab === 'data_sync' ||
      activeTab === 'database_sync' ||
      activeTab === 'offline_sync' ||
      activeTab === 'sheets_sync')) ||
  (subId === 'contractor_recap' && activeTab === 'rekap_laporan') ||
  (subId === 'setup' && (activeTab === 'setup' || activeTab === 'settings'));

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onNavigate,
  onSelectTicket,
  sidebarState,
  onChangeState
}) => {
  const {
    currentUser,
    tickets,
    scopedTickets,
    overdueSummary,
    todayWIB,
    logout,
    setIsSessionModalOpen,
    setIsChangePasswordModalOpen,
    hasPermission,
    rolePermissions,
    totalLiveChatUnreadCount,
    ticketMyRepublicCount
  } = useApp();
  const {
    isMobileView,
    config,
    navCategories,
    standaloneMenus,
    submenuItems,
    accordionSettings
  } = useUIConfig();
  const { isOnline } = useOfflineSync();

  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Ticket[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [floatingTooltip, setFloatingTooltip] = useState<FloatingTooltipState | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleResize = () => {
      setIsCompactViewport(window.innerWidth < 1024);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isDrawerMode = isMobileView || isCompactViewport;
  const isMiniMode = !isDrawerMode && sidebarState === 'minimized';
  const userRole = currentUser?.role || 'installer';
  const isInstaller = userRole === 'installer';
  const canCrossDateSearch = userRole === 'super_admin' || userRole === 'dispatch';

  const handleTooltipShow = useCallback(
    (
      e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
      label: string,
      badgeText?: string | number
    ) => {
      if (!isMiniMode) return;
      const rect = e.currentTarget.getBoundingClientRect();
      setFloatingTooltip({
        label,
        badgeText,
        top: rect.top + rect.height / 2,
        left: rect.right + 12
      });
    },
    [isMiniMode]
  );

  const handleTooltipHide = useCallback(() => {
    setFloatingTooltip(null);
  }, []);

  useEffect(() => {
    if (!isMiniMode) {
      setFloatingTooltip(null);
    }
  }, [isMiniMode]);

  const DISPATCH_GRANTABLE_PERM_MAP: Record<string, string> = {
    audit_logs: 'view_audit_logs',
    ui_builder: 'ui_configuration',
    users: 'manage_users',
    import: 'import_data',
    import_excel: 'import_data',
    system_health: 'system_health'
  };

  const canAccessMenuId = (menuId: string): boolean => {
    if (menuId === 'tickets') {
      return ['super_admin', 'dispatch'].includes(userRole);
    }
    if (menuId === 'verification_desk') {
      return canAccessVerificationDesk(userRole, hasPermission);
    }
    if (menuId === 'overdue_wo') {
      return ['super_admin', 'dispatch', 'leader'].includes(userRole);
    }
    if (menuId === 'quota_settings') {
      return userRole === 'super_admin' || userRole === 'leader';
    }
    if (
      menuId === 'staff_attendance' ||
      menuId === 'login_logs' ||
      menuId === 'data_sync' ||
      menuId === 'database_sync' ||
      menuId === 'offline_sync' ||
      menuId === 'sheets_sync'
    ) {
      return userRole === 'super_admin';
    }
    if (menuId === 'staff_leave_schedule') {
      return ['super_admin', 'dispatch', 'leader'].includes(userRole);
    }
    if (menuId === 'installer_mgmt') {
      return userRole === 'super_admin' || userRole === 'leader';
    }
    if (menuId === 'database_management' || menuId === 'data_deletion') {
      return (
        userRole === 'super_admin' ||
        (userRole === 'dispatch' &&
          (hasPermission('delete_wo_data') || hasPermission('database_management')))
      );
    }
    if (userRole === 'super_admin') return true;
    const permMap: Record<string, any> = {
      audit_logs: 'view_audit_logs',
      templates: 'manage_whatsapp_templates',
      database_management: 'database_management',
      ui_builder: 'ui_configuration',
      users: 'manage_users',
      import: 'import_data',
      import_excel: 'import_data',
      droplist_management: 'setting_droplist',
      setting_droplist: 'setting_droplist',
      system_health: 'system_health'
    };
    const reqPerm = permMap[menuId];
    return reqPerm ? hasPermission(reqPerm) : true;
  };


  const unassignedCount = useMemo(
    () => countLeaderUnsignWorkOrders(tickets, currentUser, todayWIB),
    [tickets, currentUser, todayWIB]
  );
  const butuhApprovalCount = useMemo(
    () =>
      (canCrossDateSearch ? tickets : scopedTickets).filter(
        t => !t.isArchived && !t.isDeleted && t.approvalStatus === 'BUTUH APPROVAL'
      ).length,
    [canCrossDateSearch, tickets, scopedTickets]
  );

  // =========================================================================
  // 1. STANDALONE MENUS (RBAC-filtered before runtime workspace mapping)
  // =========================================================================
  const filteredStandaloneMenus = useMemo<StandaloneMenuConfig[]>(() => {
    if (isInstaller) {
      return [
        {
          id: 'installer_portal',
          label: 'Dashboard Installer',
          icon: 'LayoutDashboard',
          order: 1,
          visible: true,
          roles: ['installer']
        },
        {
          id: 'installer_tasks',
          label: 'Tugas Saya',
          icon: 'CheckCircle2',
          order: 2,
          visible: true,
          roles: ['installer']
        }
      ];
    }

    const rawList: StandaloneMenuConfig[] = Array.isArray(standaloneMenus) ? standaloneMenus : [];
    const list: StandaloneMenuConfig[] = rawList.map(m => (m ? { ...m } : m));

    if (!list.some(m => m && m.id === 'verification_desk') && (userRole === 'super_admin' || userRole === 'dispatch')) {
      const legacySub = Array.isArray(submenuItems)
        ? submenuItems.find(s => s && s.id === 'verification_desk')
        : undefined;
      list.push({
        id: 'verification_desk',
        label: legacySub?.label || 'Antrean Verifikasi',
        icon: legacySub?.icon || 'Inbox',
        order: 5,
        visible: legacySub?.visible !== undefined ? legacySub.visible : true,
        roles:
          Array.isArray(legacySub?.roles) && legacySub.roles.length > 0
            ? legacySub.roles
            : ['super_admin', 'dispatch']
      });
    }

    const existingOverdueWo = list.find(m => m && m.id === 'overdue_wo');
    if (!existingOverdueWo && ['super_admin', 'dispatch', 'leader'].includes(userRole)) {
      list.push({
        id: 'overdue_wo',
        label: 'Overdue WO',
        icon: 'AlertTriangle',
        order: 4,
        visible: true,
        roles: ['super_admin', 'dispatch', 'leader']
      });
    } else if (existingOverdueWo && String(existingOverdueWo.label || '').trim() === 'OVERDUE WO') {
      existingOverdueWo.label = 'Overdue WO';
    }

    return [...list]
      .filter(item => {
        if (!item || item.visible === false) return false;
        const itemId = String(item.id || '').toLowerCase();
        if (itemId === 'schedule' || itemId === 'schedule_calendar') return false;
        if (item.id === 'login_logs' && userRole !== 'super_admin') return false;
        if (item.id === 'quota_settings' && userRole !== 'super_admin' && userRole !== 'leader') return false;
        if (item.id === 'templates' && userRole !== 'super_admin' && userRole !== 'dispatch') return false;
        if (item.id === 'database_management') {
          return canAccessMenuId('database_management');
        }
        if (userRole === 'dispatch' && DISPATCH_GRANTABLE_PERM_MAP[item.id]) {
          return canAccessMenuId(item.id);
        }
        if (Array.isArray(item.roles) && item.roles.length > 0 && (!userRole || !item.roles.includes(userRole))) return false;
        if (!canAccessMenuId(item.id)) return false;
        return true;
      })
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  }, [isInstaller, standaloneMenus, submenuItems, userRole, rolePermissions]);

  // =========================================================================
  // 2. KATEGORI ACCORDION (RBAC-filtered before runtime workspace mapping)
  // =========================================================================
  const filteredCategoriesWithSubmenus = useMemo<WorkspaceCategoryWithSubmenus[]>(() => {
    if (isInstaller) return [];

    const categories = Array.isArray(navCategories) ? navCategories : [];
    const allSubmenus = Array.isArray(submenuItems) ? submenuItems : [];
    const isDispatchOrLeader = userRole === 'dispatch' || userRole === 'leader';

    return [...categories]
      .filter(cat => {
        if (!cat || cat.isActive === false) return false;
        const catId = String(cat.id || '').toLowerCase();
        const catName = String(cat.name || '').toLowerCase();
        // Role DISPATCH dan LEADER tidak boleh melihat kategori installer legacy (Hanya super_admin & installer)
        if (isDispatchOrLeader && (catId === 'cat_installer' || catId === 'installer' || catName.includes('installer'))) {
          return false;
        }
        // Role LEADER tidak memiliki kategori Setting / Setup / Menu Tambahan
        if (
          userRole === 'leader' &&
          (catId === 'menu_tambahan' ||
            catId === 'cat_tambahan' ||
            catId === 'system_admin' ||
            catId.includes('setting') ||
            catName.includes('setting') ||
            catName.includes('menu tambahan') ||
            catName === 'setup')
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map(cat => {
        const catId = String(cat.id || '');
        const matchingSubmenus = allSubmenus
          .filter(sub => {
            if (!sub || String(sub.categoryId || '') !== catId) return false;
            if (sub.visible === false) return false;
            const subId = String(sub.id || '');
            const subCatId = String(sub.categoryId || '');
            if (subId === 'schedule' || subId === 'schedule_calendar' || subId === 'verification_desk') {
              return false;
            }
            // Role DISPATCH tidak boleh melihat pendaftaran/menu installer
            if (userRole === 'dispatch' && (subCatId === 'installer' || subId === 'report_installer' || subId === 'installer_mgmt')) {
              return false;
            }
            // Role LEADER tidak boleh melihat report installer maupun menu setting
            if (
              userRole === 'leader' &&
              (subId === 'report_installer' ||
                subId === 'offline_sync' ||
                subId === 'setup' ||
                subId === 'nav_config' ||
                subId === 'ui_builder' ||
                subId === 'management_role' ||
                subId === 'droplist_management' ||
                subId === 'setting_droplist' ||
                subId === 'sound_settings' ||
                (subId !== 'quota_settings' && subId.includes('setting')))
            ) {
              return false;
            }
            if (subId === 'login_logs' && userRole !== 'super_admin') {
              return false;
            }
            if (subId === 'quota_settings' && userRole !== 'super_admin' && userRole !== 'leader') {
              return false;
            }
            if (subId === 'templates' && userRole !== 'super_admin' && userRole !== 'dispatch') {
              return false;
            }
            if (subId === 'database_management') {
              return canAccessMenuId('database_management');
            }
            if (userRole === 'dispatch' && DISPATCH_GRANTABLE_PERM_MAP[subId]) {
              return canAccessMenuId(subId);
            }
            if (Array.isArray(sub.roles) && sub.roles.length > 0 && (!userRole || !sub.roles.includes(userRole))) return false;
            if (!canAccessMenuId(subId)) return false;
            return true;
          })
          .sort((a, b) => (a.order || 0) - (b.order || 0));

        return {
          ...cat,
          submenus: matchingSubmenus
        };
      })
      .filter(cat => cat.submenus.length > 0);
  }, [isInstaller, navCategories, submenuItems, userRole, rolePermissions]);

  // Role-based runtime reorganization into Main Navigation + Workspace (Accordion / Standalone rules per role)
  const { hasSidebar, mainMenus, workspaceCategories } = useMemo(
    () =>
      buildRoleNavigationWorkspace(
        filteredStandaloneMenus,
        filteredCategoriesWithSubmenus,
        userRole
      ),
    [filteredStandaloneMenus, filteredCategoriesWithSubmenus, userRole]
  );

  // =========================================================================
  // 3. ACCORDION STATE (Kategori Independen)
  // =========================================================================
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    workspaceCategories.forEach(cat => {
      if (cat.displayMode === 'standalone') return;
      const hasActive = cat.submenus.some(sub => isSubmenuActive(sub.id, activeTab));
      initial[cat.id] =
        hasActive ||
        cat.mode === 'static' ||
        cat.id === 'work_order_ops' ||
        cat.id === 'leader_team_quota';
    });
    return initial;
  });

  // Ensure active category expands when activeTab navigates into it
  useEffect(() => {
    workspaceCategories.forEach(cat => {
      if (cat.displayMode === 'standalone') return;
      const hasActive = cat.submenus.some(sub => isSubmenuActive(sub.id, activeTab));
      if (hasActive) {
        setOpenGroups(prev => (prev[cat.id] ? prev : { ...prev, [cat.id]: true }));
      }
    });
  }, [activeTab, workspaceCategories]);

  const toggleGroup = (groupId: string, mode?: 'accordion' | 'static') => {
    if (mode === 'static') return;
    setOpenGroups(prev => {
      const isCurrentlyOpen = !!prev[groupId];
      const allowMultiple = accordionSettings?.allowMultipleOpenGroups !== false;

      if (allowMultiple) {
        return {
          ...prev,
          [groupId]: !isCurrentlyOpen
        };
      }

      const next: Record<string, boolean> = {};
      workspaceCategories.forEach(c => {
        if (c.mode === 'static') next[c.id] = true;
      });
      next[groupId] = !isCurrentlyOpen;
      return next;
    });
  };

  const handleItemClick = (id: string) => {
    onNavigate(id);
    setFloatingTooltip(null);
    if (isDrawerMode && config?.device?.android?.autoCloseSidebarOnNavigate !== false) {
      onChangeState('closed');
    }
  };

  // Focus Sidebar Search Input when triggered via Ctrl+K / custom event
  useEffect(() => {
    if (sidebarState === 'closed' || isInstaller) return;
    const focusSearch = () => {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
    };
    if ((window as any).__mjFocusSidebarSearch) {
      (window as any).__mjFocusSidebarSearch = false;
      focusSearch();
    }
    const handler = () => focusSearch();
    window.addEventListener('morajaws:focus-sidebar-search', handler);
    return () => window.removeEventListener('morajaws:focus-sidebar-search', handler);
  }, [sidebarState, isInstaller]);

  // Live RBAC-filtered Menus & Submenus search
  const matchedMenus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{
      id: string;
      categoryId?: string;
      label: string;
      icon?: string;
      group?: string;
      badge?: string | number;
    }> = [];
    mainMenus.forEach(item => {
      const labelMatch = String(item.label || '').toLowerCase().includes(q);
      const idMatch = String(item.id || '').toLowerCase().includes(q);
      if (labelMatch || idMatch) {
        results.push({
          id: item.id,
          label: item.label,
          icon: item.icon,
          group: 'Menu utama',
          badge: item.badge
        });
      }
    });
    workspaceCategories.forEach(cat => {
      const catMatch = String(cat.name || '').toLowerCase().includes(q);
      cat.submenus.forEach(sub => {
        const labelMatch = String(sub.label || '').toLowerCase().includes(q);
        const idMatch = String(sub.id || '').toLowerCase().includes(q);
        if (catMatch || labelMatch || idMatch) {
          results.push({
            id: sub.id,
            categoryId: cat.id,
            label: sub.label,
            icon: sub.icon,
            group: cat.name,
            badge: sub.badge
          });
        }
      });
    });
    return results;
  }, [searchQuery, mainMenus, workspaceCategories]);

  // Unified Work Order live search (cross-date server API for Superadmin/Dispatch, scoped local fallback for others/offline)
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchError('');
      setIsSearching(false);
      return;
    }

    const qLower = q.toLowerCase();
    const pool = canCrossDateSearch ? tickets : scopedTickets;
    const localSearch = () =>
      pool
        .filter(
          t =>
            !t.isDeleted &&
            (t.woNumber?.toLowerCase().includes(qLower) ||
              t.idCustomer?.toLowerCase().includes(qLower) ||
              t.customerName?.toLowerCase().includes(qLower) ||
              t.customerPhone?.toLowerCase().includes(qLower) ||
              t.installerName?.toLowerCase().includes(qLower))
        )
        .slice(0, 12);

    if (!canCrossDateSearch || !isOnline) {
      setSearchResults(localSearch());
      setSearchError('');
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    setSearchError('');
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/tickets/search?q=${encodeURIComponent(q)}`, {
          credentials: 'include'
        });
        if (!res.ok) throw new Error('Search request failed');
        const json = await res.json();
        if (!cancelled) {
          setSearchResults(Array.isArray(json.tickets) ? json.tickets.slice(0, 12) : localSearch());
        }
      } catch {
        if (!cancelled) {
          setSearchResults(localSearch());
          setSearchError('Menggunakan pencarian lokal (endpoint server tidak merespons).');
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, canCrossDateSearch, isOnline, tickets, scopedTickets]);

  const getItemBadge = useCallback(
    (itemId: string, defaultBadge?: string | number): SidebarBadgeInfo | null => {
      if (itemId === 'verification_desk' && butuhApprovalCount > 0) {
        return {
          text: butuhApprovalCount > 99 ? '99+' : butuhApprovalCount,
          color: 'rose'
        };
      }
      if (itemId === 'contact_centre' && totalLiveChatUnreadCount > 0) {
        return {
          text: totalLiveChatUnreadCount > 99 ? '99+' : totalLiveChatUnreadCount,
          color: 'rose'
        };
      }
      if ((itemId === 'wo_assignment' || itemId === 'leader_portal') && unassignedCount > 0) {
        const badgeText = formatLeaderUnsignBadge(unassignedCount);
        if (badgeText) {
          return { text: badgeText, color: 'amber' };
        }
      }
      if (itemId === 'overdue_wo' && overdueSummary.totalOverdue > 0) {
        return {
          text: overdueSummary.totalOverdue > 99 ? '99+' : overdueSummary.totalOverdue,
          color: 'rose'
        };
      }
      if (itemId === 'tickets' && ticketMyRepublicCount > 0) {
        return {
          text: ticketMyRepublicCount,
          color: 'purple',
          exact: true
        };
      }
      if (defaultBadge !== undefined) {
        return { text: defaultBadge, color: 'purple' };
      }
      return null;
    },
    [butuhApprovalCount, totalLiveChatUnreadCount, unassignedCount, overdueSummary.totalOverdue, ticketMyRepublicCount]
  );

  // KHUSUS ROLE INSTALLER: Sidebar HILANG SEPENUHNYA (Bottom Navigation ONLY)
  if (sidebarState === 'closed' || isInstaller || !hasSidebar) {
    return null;
  }

  const sidebarContent = (
    <>
      <SidebarIconGradientDefs />
      {/* Section A — Brand Header */}
      <SidebarBrand
        appName={config.global.appName}
        isDrawerMode={isDrawerMode}
        isMiniMode={isMiniMode}
        onExpand={() => onChangeState('expanded')}
        onCollapse={() => onChangeState('minimized')}
        onCloseDrawer={() => onChangeState('closed')}
      />

      {/* Global Search Bar */}
      {isMiniMode ? (
        <div className="px-2 py-2.5 border-b border-[var(--theme-sb-border)]/90 dark:border-white/10 flex flex-col items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              (window as any).__mjFocusSidebarSearch = true;
              onChangeState('expanded');
            }}
            onMouseEnter={e => handleTooltipShow(e, 'Cari menu & No. WO (Ctrl+K)')}
            onFocus={e => handleTooltipShow(e, 'Cari menu & No. WO (Ctrl+K)')}
            onMouseLeave={handleTooltipHide}
            onBlur={handleTooltipHide}
            className="w-11 h-10 rounded-[14px] mj-sb-item bg-[var(--theme-sb-bg)] dark:bg-[#281744] dark:hover:bg-[#35105E] text-[var(--theme-sb-primary)] dark:text-[#B99AFF] dark:hover:text-[#DCC5FF] flex items-center justify-center border border-[var(--theme-sb-border)] dark:border-[rgba(185,154,255,0.18)] cursor-pointer"
            aria-label="Cari di Sidebar"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="px-3.5 py-2.5 border-b border-[var(--theme-sb-border)]/90 dark:border-white/[0.12] shrink-0">
          <div className="relative flex items-center w-full">
            <Search className="w-3.5 h-3.5 text-[var(--theme-sb-text-secondary)] dark:text-[#B9A5D8] absolute left-3 pointer-events-none shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape' && searchQuery) {
                  e.stopPropagation();
                  setSearchQuery('');
                }
              }}
              placeholder="Cari menu, fitur, No. WO..."
              aria-label="Global Search Sidebar"
              data-testid="sidebar-global-search"
              className="w-full pl-8 pr-12 py-2 rounded-[12px] text-xs mj-sb-search-input dark:bg-[#22123F] dark:hover:bg-[#2A1650] dark:focus:bg-[#2A1650] dark:text-white dark:placeholder-[#8B8495] dark:border dark:border-[#35105E] dark:focus:border-[#A78BFA]/70 dark:focus:ring-2 dark:focus:ring-[#7135b5]/20 outline-none transition-all duration-200"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2 p-1 rounded-md text-[var(--theme-sb-text-secondary)] dark:text-[#A78BFA] hover:text-[var(--theme-sb-primary)] dark:hover:text-white hover:bg-[var(--theme-sb-soft)] dark:hover:bg-[#35105E] transition-colors cursor-pointer"
                title="Bersihkan pencarian"
                aria-label="Bersihkan pencarian"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              !isDrawerMode && (
                <kbd className="absolute right-2.5 px-1.5 py-0.5 bg-[var(--theme-sb-soft)] dark:bg-[#160D29]/90 border border-[var(--theme-sb-border)] dark:border-[#35105E] rounded-md text-[9px] font-mono font-bold text-[var(--theme-sb-primary)] dark:text-[#A78BFA] pointer-events-none">
                  Ctrl K
                </kbd>
              )
            )}
          </div>
        </div>
      )}

      {/* Navigation Viewport */}
      <nav className={`flex-1 ${isMiniMode ? 'px-2 py-3 space-y-2' : 'px-3.5 py-3 space-y-4'} overflow-y-auto scrollbar-thin`}>
        {isMiniMode ? (
          <div className="flex flex-col items-center gap-1.5">
            {/* Collapsed Section B: Main Navigation */}
            {mainMenus.map(item => {
              const Icon = resolveNavIcon(item.icon);
              const isActive = isMainMenuActive(item.id, activeTab);
              const badgeInfo = getItemBadge(item.id, item.badge);
              return (
                <StandaloneMenuItem
                  key={item.id}
                  id={item.id}
                  label={item.label}
                  icon={Icon}
                  isActive={isActive}
                  isMiniMode
                  isDrawerMode={false}
                  badgeInfo={badgeInfo}
                  onClick={handleItemClick}
                  onTooltipShow={handleTooltipShow}
                  onTooltipHide={handleTooltipHide}
                />
              );
            })}

            {workspaceCategories.length > 0 && (
              <div className="w-8 h-px bg-[var(--theme-sb-border)] dark:bg-[#35105E] my-1.5" />
            )}

            {/* Collapsed Section C: Workspace Items */}
            {workspaceCategories.flatMap(cat =>
              cat.submenus.map(item => {
                const SubIcon = resolveNavIcon(item.icon);
                const isActive = isSubmenuActive(item.id, activeTab);
                const badgeInfo = getItemBadge(item.id, item.badge);
                return (
                  <StandaloneMenuItem
                    key={item.id}
                    id={item.id}
                    categoryId={cat.id}
                    colorKey={cat.colorKey}
                    label={`${cat.name}: ${item.label}`}
                    icon={SubIcon}
                    isActive={isActive}
                    isMiniMode
                    isDrawerMode={false}
                    badgeInfo={badgeInfo}
                    onClick={handleItemClick}
                    onTooltipShow={handleTooltipShow}
                    onTooltipHide={handleTooltipHide}
                  />
                );
              })
            )}
          </div>
        ) : searchQuery.trim() ? (
          <div className="space-y-3" data-testid="sidebar-search-results">
            {/* Group A: Live RBAC Menu & Feature Results */}
            <div className="space-y-1">
              <div className="px-2 py-1 flex items-center justify-between text-[10px] font-bold text-[var(--theme-sb-text-secondary)] dark:text-[#A78BFA] uppercase tracking-wider">
                <span>Menu &amp; Fitur</span>
                <span className="font-mono text-[var(--theme-sb-primary)] dark:text-[#D8B4FE]">{matchedMenus.length}</span>
              </div>
              {matchedMenus.length === 0 ? (
                <p className="px-2.5 py-1.5 text-[11px] text-[var(--theme-sb-text-secondary)] italic">
                  Tidak ada menu yang cocok.
                </p>
              ) : (
                matchedMenus.map(item => {
                  const ItemIcon = resolveNavIcon(item.icon);
                  const isActive = isMainMenuActive(item.id, activeTab) || isSubmenuActive(item.id, activeTab);
                  const itemPalette = resolveNavCategoryPalette(item.id, item.categoryId);
                  return (
                    <button
                      key={`search-menu-${item.id}`}
                      type="button"
                      onClick={() => {
                        handleItemClick(item.id);
                        setSearchQuery('');
                      }}
                      style={isActive ? { boxShadow: itemPalette.activeGlowShadow } : undefined}
                      className={`group w-full flex items-center gap-2.5 px-2.5 ${
                        isDrawerMode ? 'min-h-[44px] py-2' : 'py-2'
                      } rounded-[12px] text-xs cursor-pointer transition-all duration-200 ${
                        isActive
                          ? `backdrop-blur-md font-bold ${itemPalette.activeRowClass}`
                          : `border border-transparent text-[var(--theme-sb-text-primary)] dark:text-[#CEC0E8] dark:hover:text-white hover:-translate-y-[1px] ${itemPalette.hoverRowClass}`
                      }`}
                    >
                      <ColoredNavIcon
                        icon={ItemIcon}
                        itemId={item.id}
                        categoryId={item.categoryId}
                        isActive={isActive}
                        variant="search"
                      />
                      <div className="flex-1 min-w-0 text-left">
                        <div className="truncate font-semibold">{item.label}</div>
                        {item.group && (
                          <div className={`text-[9.5px] truncate ${isActive ? 'opacity-80' : 'text-[var(--theme-sb-text-secondary)] dark:text-[#A78BFA]/80'}`}>
                            {item.group}
                          </div>
                        )}
                      </div>
                      <ArrowUpRight
                        className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${
                          isActive ? 'opacity-90' : 'text-[var(--theme-sb-text-secondary)] dark:text-[#A78BFA]'
                        }`}
                      />
                    </button>
                  );
                })
              )}
            </div>

            {/* Group B: Live Work Order Search Results */}
            <div className="space-y-1 pt-2 border-t border-[var(--theme-sb-border)] dark:border-[#35105E]/60">
              <div className="px-2 py-1 flex items-center justify-between text-[10px] font-bold text-[var(--theme-sb-text-secondary)] dark:text-[#A78BFA] uppercase tracking-wider">
                <span>Work Order</span>
                {isSearching ? (
                  <Loader2 className="w-3 h-3 animate-spin text-[var(--theme-sb-primary)] dark:text-[#D8B4FE]" />
                ) : (
                  <span className="font-mono text-[var(--theme-sb-primary)] dark:text-[#D8B4FE]">{searchResults.length}</span>
                )}
              </div>

              {searchError && (
                <p className="px-2.5 py-1 text-[10px] text-amber-700 dark:text-amber-300/90">{searchError}</p>
              )}

              {!isSearching && searchResults.length === 0 ? (
                <p className="px-2.5 py-1.5 text-[11px] text-[var(--theme-sb-text-secondary)] italic">
                  Tidak ada Work Order cocok.
                </p>
              ) : (
                searchResults.map(t => {
                  const apptDate = getTicketAppointmentDate(t) || '-';
                  return (
                    <button
                      key={`search-wo-${t.id}`}
                      type="button"
                      onClick={() => {
                        if (onSelectTicket) {
                          onSelectTicket(t, 'overview');
                        } else {
                          onNavigate('tickets');
                        }
                        if (isDrawerMode && config?.device?.android?.autoCloseSidebarOnNavigate !== false) {
                          onChangeState('closed');
                        }
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-[12px] bg-[var(--theme-sb-bg)] dark:bg-[#1E1236]/80 hover:bg-[var(--theme-sb-soft)] dark:hover:bg-[#35105E] border border-[var(--theme-sb-border)] dark:border-[#35105E]/70 transition-colors cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono text-[11px] font-bold text-[var(--theme-sb-primary)] dark:text-white truncate">
                          {t.woNumber || '-'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--theme-sb-soft)] dark:bg-[#35105E] text-[var(--theme-sb-primary)] dark:text-[#D8B4FE] text-[9px] font-bold shrink-0">
                          {apptDate}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium text-[var(--theme-sb-text-primary)] dark:text-[#CEC0E8] truncate">
                        {t.customerName || '-'}
                      </div>
                      <div className="flex items-center justify-between gap-1.5 text-[9.5px] text-[var(--theme-sb-text-secondary)] dark:text-[#8B8495]">
                        <span className="truncate">{t.idCustomer || t.installerName || '-'}</span>
                        <span className="text-[var(--theme-sb-primary)] dark:text-[#A78BFA] font-semibold shrink-0">
                          {t.statusWOInstaller || t.statusWOAgent || 'OPEN'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Section B — Menu utama (Standalone Menus) */}
            <section className="space-y-1.5" data-testid="sidebar-section-operational">
              <div className="px-2 text-[10px] font-extrabold text-[var(--theme-sb-text-secondary)] dark:text-[#8B8495] uppercase tracking-[0.12em]">
                Menu utama
              </div>
              <div className="space-y-1">
                {mainMenus.map(item => {
                  const Icon = resolveNavIcon(item.icon);
                  const isActive = isMainMenuActive(item.id, activeTab);
                  const badgeInfo = getItemBadge(item.id, item.badge);

                  return (
                    <StandaloneMenuItem
                      key={item.id}
                      id={item.id}
                      label={item.label}
                      icon={Icon}
                      isActive={isActive}
                      isMiniMode={false}
                      isDrawerMode={isDrawerMode}
                      badgeInfo={badgeInfo}
                      onClick={handleItemClick}
                    />
                  );
                })}
              </div>
            </section>

            {/* Section C — Ruang kerja (Workspace Accordion Categories) */}
            {workspaceCategories.length > 0 && (
              <section
                className="pt-3 border-t border-[var(--theme-sb-border)]/90 dark:border-white/[0.12] space-y-2"
                data-testid="sidebar-section-workspace"
              >
                <div className="px-2 text-[10px] font-extrabold text-[var(--theme-sb-text-secondary)] dark:text-[#A78BFA] uppercase tracking-[0.12em]">
                  Ruang kerja
                </div>
                <AccordionNavigation
                  categories={workspaceCategories}
                  activeTab={activeTab}
                  openGroups={openGroups}
                  isDrawerMode={isDrawerMode}
                  onToggleGroup={toggleGroup}
                  onItemClick={handleItemClick}
                  resolveIcon={resolveNavIcon}
                  getBadge={getItemBadge}
                  isSubmenuActive={isSubmenuActive}
                />
              </section>
            )}
          </>
        )}
      </nav>

      {/* Section D — User Profile Footer */}
      <SidebarUserProfile
        user={currentUser}
        userRole={userRole}
        isMiniMode={isMiniMode}
        isDrawerMode={isDrawerMode}
        onOpenProfile={() => handleItemClick('my_profile')}
        onChangePassword={() => setIsChangePasswordModalOpen(true)}
        onOpenSessions={() => setIsSessionModalOpen(true)}
        onLogout={logout}
        onTooltipShow={handleTooltipShow}
        onTooltipHide={handleTooltipHide}
      />
    </>
  );

  if (isDrawerMode) {
    return (
      <MobileNavigationDrawer isOpen onClose={() => onChangeState('closed')}>
        {sidebarContent}
      </MobileNavigationDrawer>
    );
  }

  return (
    <>
      <aside
        data-testid="app-sidebar"
        data-drawer-mode="false"
        data-mini-mode={isMiniMode ? 'true' : 'false'}
        className={`relative my-3 ml-3 h-[calc(100dvh-1.5rem)] rounded-[22px] ${
          isMiniMode ? 'w-[76px]' : 'w-[280px]'
        } mj-floating-sidebar-surface dark:bg-white/[0.06] dark:backdrop-blur-2xl dark:text-[#CEC0E8] dark:border dark:border-white/[0.14] dark:shadow-[0_20px_50px_rgba(0,0,0,0.28)] transition-[width] duration-200 ease-out flex flex-col shrink-0 select-none overflow-hidden`}
      >
        {sidebarContent}
      </aside>
      {isMiniMode && <CollapsedFloatingTooltip tooltip={floatingTooltip} />}
    </>
  );
};
