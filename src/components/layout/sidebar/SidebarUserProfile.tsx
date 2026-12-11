import React from 'react';
import { KeyRound, LogOut, Shield, User as UserIcon } from 'lucide-react';
import { User, UserRole } from '../../../types/index.ts';
import {
  SIDEBAR_FOCUS_RING_CLASS,
  SIDEBAR_MINI_TOOLTIP_ID,
  TooltipHoverHandler,
  TooltipLeaveHandler
} from './SidebarTypes';
import { RoleBadge } from '../../common/Badge';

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
  tooltipId = SIDEBAR_MINI_TOOLTIP_ID
}) => {
  const displayName = user?.name || user?.username || 'Staff Operasional';
  const username = user?.username ? `@${user.username}` : '';
  const roleLabel = ROLE_LABELS[userRole] || userRole;
  const initials = getInitials(user?.name, user?.username);
  const scopeSubtitle =
    userRole === 'leader' && user?.contractor
      ? `${user.contractor}${user.area ? ` • ${user.area}` : ''}`
      : username;

  if (isMiniMode) {
    return (
      <div className="p-2 border-t border-[var(--theme-sb-border)]/90 dark:border-white/[0.12] flex flex-col items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenProfile}
          onMouseEnter={e => onTooltipShow?.(e, `${displayName} (${roleLabel})`, undefined, 'profile-avatar')}
          onFocus={e => onTooltipShow?.(e, `${displayName} (${roleLabel})`, undefined, 'profile-avatar')}
          onMouseLeave={() => onTooltipHide?.()}
          onBlur={() => onTooltipHide?.()}
          aria-describedby={activeTooltipTriggerId === 'profile-avatar' ? tooltipId : undefined}
          className={`w-11 h-11 rounded-[14px] mj-sb-profile-card dark:bg-white/[0.06] dark:border dark:border-white/[0.14] flex items-center justify-center text-xs font-extrabold text-[var(--sb-primary)] dark:text-[#D8B4FE] cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
          title={`${displayName} (${roleLabel})`}
          aria-label={`${displayName} (${roleLabel})`}
        >
          {initials}
        </button>

        {onOpenProfile && (
          <button
            type="button"
            onClick={onOpenProfile}
            onMouseEnter={e => onTooltipShow?.(e, 'Profil Saya', undefined, 'profile-open')}
            onFocus={e => onTooltipShow?.(e, 'Profil Saya', undefined, 'profile-open')}
            onMouseLeave={() => onTooltipHide?.()}
            onBlur={() => onTooltipHide?.()}
            aria-describedby={activeTooltipTriggerId === 'profile-open' ? tooltipId : undefined}
            className={`w-11 h-9 rounded-xl mj-sb-item text-[var(--sb-primary)] dark:bg-[#281744] dark:border dark:border-[rgba(185,154,255,0.18)] dark:text-[#B99AFF] dark:hover:text-[#DCC5FF] dark:hover:bg-[#35105E] flex items-center justify-center cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
            aria-label="Profil Saya"
          >
            <UserIcon className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onChangePassword}
          onMouseEnter={e => onTooltipShow?.(e, 'Ganti Password', undefined, 'profile-password')}
          onFocus={e => onTooltipShow?.(e, 'Ganti Password', undefined, 'profile-password')}
          onMouseLeave={() => onTooltipHide?.()}
          onBlur={() => onTooltipHide?.()}
          aria-describedby={activeTooltipTriggerId === 'profile-password' ? tooltipId : undefined}
          className={`w-11 h-9 rounded-xl mj-sb-item text-[var(--sb-primary)] dark:bg-[#281744] dark:border dark:border-[rgba(185,154,255,0.18)] dark:text-[#B99AFF] dark:hover:text-[#DCC5FF] dark:hover:bg-[#35105E] flex items-center justify-center cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
          aria-label="Ganti Password"
        >
          <KeyRound className="w-4 h-4" />
        </button>

        {userRole === 'super_admin' && (
          <button
            type="button"
            onClick={onOpenSessions}
            onMouseEnter={e => onTooltipShow?.(e, 'Kelola Sesi Staf', undefined, 'profile-sessions')}
            onFocus={e => onTooltipShow?.(e, 'Kelola Sesi Staf', undefined, 'profile-sessions')}
            onMouseLeave={() => onTooltipHide?.()}
            onBlur={() => onTooltipHide?.()}
            aria-describedby={activeTooltipTriggerId === 'profile-sessions' ? tooltipId : undefined}
            className={`w-11 h-9 rounded-xl mj-sb-item text-[var(--sb-primary)] dark:bg-[#281744] dark:border dark:border-[rgba(185,154,255,0.18)] dark:text-[#B99AFF] dark:hover:text-[#DCC5FF] dark:hover:bg-[#35105E] flex items-center justify-center cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
            aria-label="Kelola Sesi Staf"
          >
            <Shield className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          onMouseEnter={e => onTooltipShow?.(e, 'Keluar / Logout', undefined, 'profile-logout')}
          onFocus={e => onTooltipShow?.(e, 'Keluar / Logout', undefined, 'profile-logout')}
          onMouseLeave={() => onTooltipHide?.()}
          onBlur={() => onTooltipHide?.()}
          aria-describedby={activeTooltipTriggerId === 'profile-logout' ? tooltipId : undefined}
          className={`w-11 h-9 rounded-xl text-[#BC2C3D] dark:text-rose-300 hover:bg-[#FCE9EB] dark:hover:bg-[#BD2B3D] dark:hover:text-white flex items-center justify-center transition-colors duration-200 cursor-pointer ${SIDEBAR_FOCUS_RING_CLASS}`}
          aria-label="Keluar / Logout"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="p-3.5 border-t border-[var(--theme-sb-border)]/90 dark:border-white/[0.12] shrink-0 space-y-2.5">
      <div className="p-2.5 rounded-[16px] mj-sb-profile-card dark:bg-white/[0.06] dark:backdrop-blur-xl dark:border dark:border-white/[0.12] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-[12px] bg-gradient-to-br from-[var(--theme-sb-primary)] to-[var(--theme-sb-secondary)] dark:from-[#7135b5] dark:to-[#9b59f6] text-white font-display font-extrabold text-xs flex items-center justify-center shadow-[0_4px_10px_-3px_rgba(var(--theme-sb-rgb),0.45)] shrink-0">
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <span
              className="text-[12.5px] font-bold text-[var(--sb-text-primary)] dark:text-white truncate min-w-0"
              title={displayName}
            >
              {displayName}
            </span>
            <RoleBadge role={userRole} size="xs" />
          </div>
          {scopeSubtitle && (
            <div
              className="text-xs text-[var(--sb-text-secondary)] dark:text-[#A78BFA] truncate mt-0.5"
              title={scopeSubtitle}
            >
              {scopeSubtitle}
            </div>
          )}
        </div>
      </div>

      {onOpenProfile && (
        <button
          type="button"
          onClick={onOpenProfile}
          className={`w-full flex items-center justify-center gap-1.5 px-3 ${
            isDrawerMode ? 'min-h-[44px]' : 'py-2'
          } rounded-xl bg-[var(--theme-sb-bg)] hover:bg-[var(--theme-sb-soft)] text-[var(--sb-text-primary)] border border-[var(--theme-sb-border)] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_6px_-2px_rgba(var(--theme-sb-deep-rgb),0.08)] dark:btn-3d-lilac dark:border-white/[0.12] dark:bg-[#22123F]/80 dark:text-[#D8B4FE] dark:hover:bg-[#35105E] text-xs font-bold transition-all duration-200 cursor-pointer whitespace-nowrap min-w-0 ${SIDEBAR_FOCUS_RING_CLASS}`}
          title="Profil Saya & Cuti"
        >
          <UserIcon className="w-3.5 h-3.5 text-[var(--sb-primary)] dark:text-[#B99AFF] shrink-0" />
          <span className="truncate">Profil Saya &amp; Cuti</span>
        </button>
      )}

      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onChangePassword}
          className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2 ${
            isDrawerMode ? 'min-h-[44px]' : 'py-2'
          } rounded-xl bg-[var(--theme-sb-bg)] hover:bg-[var(--theme-sb-soft)] text-[var(--sb-text-primary)] border border-[var(--theme-sb-border)] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_6px_-2px_rgba(var(--theme-sb-deep-rgb),0.08)] dark:btn-3d-lilac dark:border-white/[0.12] dark:bg-[#22123F]/80 dark:text-[#D8B4FE] dark:hover:bg-[#35105E] text-xs font-bold transition-all duration-200 cursor-pointer whitespace-nowrap ${SIDEBAR_FOCUS_RING_CLASS}`}
          title="Ganti Password Akun"
        >
          <KeyRound className="w-3.5 h-3.5 text-[var(--sb-primary)] dark:text-[#B99AFF] shrink-0" />
          <span className="truncate">Password</span>
        </button>

        {userRole === 'super_admin' && (
          <button
            type="button"
            onClick={onOpenSessions}
            className={`min-w-0 flex items-center justify-center gap-1.5 px-2.5 ${
              isDrawerMode ? 'min-h-[44px]' : 'py-2'
            } rounded-xl bg-[var(--theme-sb-bg)] hover:bg-[var(--theme-sb-soft)] text-[var(--sb-primary)] border border-[var(--theme-sb-border)] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_6px_-2px_rgba(var(--theme-sb-deep-rgb),0.08)] dark:btn-3d-lilac dark:border-white/[0.12] dark:bg-[#22123F]/80 dark:text-[#D8B4FE] dark:hover:bg-[#35105E] text-xs font-bold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${SIDEBAR_FOCUS_RING_CLASS}`}
            title="Kelola Sesi Staf Aktif"
          >
            <span className="truncate">Sesi</span>
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2 ${
            isDrawerMode ? 'min-h-[44px]' : 'py-2'
          } rounded-xl bg-[#FCE9EB]/90 hover:bg-[#BC2C3D] text-[#B43340] hover:text-white border border-[#BC2C3D]/25 dark:bg-[#DC4C5A]/20 dark:text-rose-200 dark:border-transparent dark:hover:bg-[#BD2B3D] text-xs font-bold transition-all duration-200 cursor-pointer whitespace-nowrap ${SIDEBAR_FOCUS_RING_CLASS}`}
          title="Keluar / Logout"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Keluar</span>
        </button>
      </div>
    </div>
  );
};
