import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, LogOut, MoreVertical, Shield, User as UserIcon } from 'lucide-react';
import { User, UserRole } from '../../../types/index.ts';
import {
  SIDEBAR_FOCUS_RING_CLASS,
  SIDEBAR_MINI_TOOLTIP_ID,
  TooltipHoverHandler,
  TooltipLeaveHandler
} from './SidebarTypes';

interface SidebarUserProfileProps {
  user: User | null;
  userRole: UserRole;
  isMiniMode: boolean;
  isDrawerMode: boolean;
  onOpenProfile?: () => void;
  onChangePassword: () => void;
  onOpenSessions: () => void;
  onLogout: () => void;
  onTooltipShow?: TooltipHoverHandler;
  onTooltipHide?: TooltipLeaveHandler;
  activeTooltipTriggerId?: string | null;
  tooltipId?: string;
  defaultMenuOpen?: boolean;
}

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  dispatch: 'Dispatch Ops',
  leader: 'Leader Area',
  installer: 'Installer'
};

function getInitials(name?: string, username?: string): string {
  const source = (name || username || 'MJ').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function resolveUserScopeSubtitle(user: User | null): string {
  if (!user) return '';
  const parts = [user.contractor, user.area]
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);
  return parts.join(' • ');
}

export function resolveProfileMenuNextIndex(
  currentIndex: number,
  key: string,
  itemCount: number
): number {
  if (itemCount <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return itemCount - 1;
  if (key === 'ArrowDown') {
    if (currentIndex < 0) return 0;
    return (currentIndex + 1) % itemCount;
  }
  if (key === 'ArrowUp') {
    if (currentIndex < 0) return itemCount - 1;
    return (currentIndex - 1 + itemCount) % itemCount;
  }
  return currentIndex;
}

interface ProfileMenuAction {
  id: 'profile' | 'password' | 'sessions';
  label: string;
  icon: React.ElementType;
  onSelect: () => void;
}

export const SidebarUserProfile: React.FC<SidebarUserProfileProps> = ({
  user,
  userRole,
  isMiniMode,
  isDrawerMode,
  onOpenProfile,
  onChangePassword,
  onOpenSessions,
  onLogout,
  onTooltipShow,
  onTooltipHide,
  activeTooltipTriggerId,
  tooltipId = SIDEBAR_MINI_TOOLTIP_ID,
  defaultMenuOpen = false
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(defaultMenuOpen);
  const [miniPopupPos, setMiniPopupPos] = useState<{ left: number; bottom: number }>({
    left: 92,
    bottom: 16
  });

  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusRef = useRef<'first' | 'last' | null>(null);

  const displayName = user?.name || user?.username || 'Staff Operasional';
  const roleLabel = ROLE_LABELS[userRole] || userRole;
  const initials = getInitials(user?.name, user?.username);
  const scopeSubtitle = resolveUserScopeSubtitle(user);

  const menuActions = useMemo<ProfileMenuAction[]>(() => {
    const actions: ProfileMenuAction[] = [];
    if (onOpenProfile) {
      actions.push({
        id: 'profile',
        label: 'Profil Saya & Cuti',
        icon: UserIcon,
        onSelect: onOpenProfile
      });
    }
    actions.push({
      id: 'password',
      label: 'Password',
      icon: KeyRound,
      onSelect: onChangePassword
    });
    if (userRole === 'super_admin') {
      actions.push({
        id: 'sessions',
        label: 'Sesi',
        icon: Shield,
        onSelect: onOpenSessions
      });
    }
    return actions;
  }, [onOpenProfile, onChangePassword, onOpenSessions, userRole]);

  const updateMiniPopupCoordinates = useCallback(() => {
    if (!isMiniMode || !triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    setMiniPopupPos({
      left: rect.right + 12,
      bottom: Math.max(12, window.innerHeight - rect.bottom)
    });
  }, [isMiniMode]);

  const closeMenu = useCallback((restoreFocus: boolean) => {
    pendingFocusRef.current = null;
    setIsMenuOpen(false);
    if (restoreFocus && typeof window !== 'undefined') {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const openMenu = useCallback(
    (focusTarget: 'first' | 'last' | null) => {
      pendingFocusRef.current = focusTarget;
      if (isMiniMode) {
        updateMiniPopupCoordinates();
      }
      onTooltipHide?.();
      setIsMenuOpen(true);
    },
    [isMiniMode, onTooltipHide, updateMiniPopupCoordinates]
  );

  useEffect(() => {
    if (!isMenuOpen) return;

    if (isMiniMode) {
      updateMiniPopupCoordinates();
    }

    const focusTarget = pendingFocusRef.current;
    if (focusTarget) {
      pendingFocusRef.current = null;
      const targetIndex = focusTarget === 'last' ? menuActions.length - 1 : 0;
      const timer = setTimeout(() => {
        itemRefs.current[targetIndex]?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isMenuOpen, isMiniMode, menuActions.length, updateMiniPopupCoordinates]);

  useEffect(() => {
    if (!isMenuOpen || typeof document === 'undefined') return;

    const handleOutsideMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        containerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false);
    };

    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
    };

    document.addEventListener('mousedown', handleOutsideMouseDown);
    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
      document.removeEventListener('keydown', handleDocumentKeyDown);
    };
  }, [isMenuOpen, closeMenu]);

  useEffect(() => {
    setIsMenuOpen(defaultMenuOpen);
  }, [isMiniMode, defaultMenuOpen]);

  const handleTriggerClick = () => {
    if (isMenuOpen) {
      closeMenu(false);
    } else {
      openMenu('first');
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (isMenuOpen) {
        closeMenu(true);
      } else {
        openMenu('first');
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isMenuOpen) {
        openMenu('first');
      } else {
        itemRefs.current[0]?.focus();
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isMenuOpen) {
        openMenu('last');
      } else {
        itemRefs.current[menuActions.length - 1]?.focus();
      }
      return;
    }
    if (event.key === 'Escape' && isMenuOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    }
  };

  const handleMenuItemKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      closeMenu(false);
      return;
    }
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      const nextIndex = resolveProfileMenuNextIndex(index, event.key, menuActions.length);
      if (nextIndex >= 0) {
        itemRefs.current[nextIndex]?.focus();
      }
    }
  };

  const popoverMenuNode = isMenuOpen ? (
    <div
      ref={popoverRef}
      id={menuId}
      role="menu"
      aria-label="Menu akun pengguna"
      data-testid="sidebar-profile-popover"
      style={
        isMiniMode
          ? {
              position: 'fixed',
              left: `${miniPopupPos.left}px`,
              bottom: `${miniPopupPos.bottom}px`,
              zIndex: 80,
              minWidth: '216px'
            }
          : undefined
      }
      className={
        isMiniMode
          ? 'mj-sb-popover rounded-xl p-1.5 space-y-1'
          : 'mj-sb-popover absolute bottom-full left-0 right-0 mb-2 rounded-xl p-1.5 space-y-1 z-50'
      }
    >
      {menuActions.map((action, index) => {
        const ActionIcon = action.icon;
        return (
          <button
            key={action.id}
            ref={el => {
              itemRefs.current[index] = el;
            }}
            type="button"
            role="menuitem"
            onClick={() => {
              closeMenu(false);
              action.onSelect();
            }}
            onKeyDown={e => handleMenuItemKeyDown(e, index)}
            className={`w-full flex items-center gap-2.5 px-3 ${
              isDrawerMode ? 'min-h-[44px]' : 'min-h-[38px]'
            } rounded-lg text-[13px] font-medium mj-sb-popover-item text-left cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
          >
            <ActionIcon
              className="w-4 h-4 text-[var(--sb-primary)] shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">{action.label}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  if (isMiniMode) {
    return (
      <div
        ref={containerRef}
        data-testid="sidebar-user-footer"
        className="relative p-2 border-t border-[var(--theme-sb-border)]/90 dark:border-white/[0.12] flex flex-col items-center gap-1.5 shrink-0"
      >
        <button
          ref={triggerRef}
          type="button"
          onClick={handleTriggerClick}
          onKeyDown={handleTriggerKeyDown}
          onMouseEnter={e =>
            onTooltipShow?.(e, `${displayName} (${roleLabel})`, undefined, 'profile-avatar')
          }
          onFocus={e =>
            onTooltipShow?.(e, `${displayName} (${roleLabel})`, undefined, 'profile-avatar')
          }
          onMouseLeave={() => onTooltipHide?.()}
          onBlur={() => onTooltipHide?.()}
          aria-describedby={activeTooltipTriggerId === 'profile-avatar' ? tooltipId : undefined}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-controls={menuId}
          className={`w-11 h-11 rounded-[14px] mj-sb-profile-card flex items-center justify-center text-xs font-extrabold text-[var(--sb-primary)] cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
          title={`${displayName} (${roleLabel})`}
          aria-label={`${displayName} (${roleLabel})`}
        >
          {initials}
        </button>

        <button
          type="button"
          onClick={onLogout}
          onMouseEnter={e => onTooltipShow?.(e, 'Keluar / Logout', undefined, 'profile-logout')}
          onFocus={e => onTooltipShow?.(e, 'Keluar / Logout', undefined, 'profile-logout')}
          onMouseLeave={() => onTooltipHide?.()}
          onBlur={() => onTooltipHide?.()}
          aria-describedby={activeTooltipTriggerId === 'profile-logout' ? tooltipId : undefined}
          className={`w-11 h-10 rounded-xl mj-sb-logout-btn flex items-center justify-center cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
          aria-label="Keluar / Logout"
          title="Keluar / Logout"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
        </button>

        {popoverMenuNode && typeof document !== 'undefined'
          ? createPortal(popoverMenuNode, document.body)
          : popoverMenuNode}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="sidebar-user-footer"
      className="relative p-3 border-t border-[var(--theme-sb-border)]/90 dark:border-white/[0.12] shrink-0"
    >
      {popoverMenuNode}

      <div className="p-2 rounded-[14px] mj-sb-profile-card flex items-center gap-2 min-w-0">
        <div
          aria-hidden="true"
          className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-[var(--theme-sb-primary)] to-[var(--theme-sb-secondary)] text-white font-display font-extrabold text-xs flex items-center justify-center shrink-0"
        >
          {initials}
        </div>

        <div className="flex-1 min-w-0">
          <div
            className="text-[12.5px] font-bold text-[var(--sb-text-primary)] truncate"
            title={displayName}
          >
            {displayName}
          </div>
          {scopeSubtitle && (
            <div
              className="text-xs text-[var(--sb-text-secondary)] truncate"
              title={scopeSubtitle}
            >
              {scopeSubtitle}
            </div>
          )}
        </div>

        <button
          ref={triggerRef}
          type="button"
          onClick={handleTriggerClick}
          onKeyDown={handleTriggerKeyDown}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-controls={menuId}
          aria-label="Menu akun pengguna"
          title="Menu akun"
          className={`shrink-0 ${
            isDrawerMode ? 'w-11 h-11' : 'w-8 h-8'
          } rounded-[10px] mj-sb-item flex items-center justify-center text-[var(--sb-text-secondary)] cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
        >
          <MoreVertical className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onLogout}
          aria-label="Keluar"
          title="Keluar / Logout"
          className={`shrink-0 ${
            isDrawerMode ? 'min-h-[44px] px-3' : 'h-8 px-2'
          } rounded-[10px] mj-sb-logout-btn text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${SIDEBAR_FOCUS_RING_CLASS}`}
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );
};
