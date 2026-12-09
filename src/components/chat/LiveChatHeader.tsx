import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  ExternalLink,
  Info,
  MessageSquare,
  MoreVertical,
  ShieldCheck,
  X
} from 'lucide-react';
import { RealtimeConnectionState, Ticket, TypingIndicatorInfo, UserPresenceInfo, UserRole } from '../../types/index.ts';
import { formatChatWibTime, resolveConversationIdentity } from './liveChatHelpers';

export interface LiveChatHeaderMenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
}

export interface LiveChatHeaderProps {
  ticket: Ticket;
  currentRole?: UserRole | string;
  realtimeConnectionState: RealtimeConnectionState;
  isOnline?: boolean;
  counterpartPresence?: UserPresenceInfo;
  activeTypers?: TypingIndicatorInfo[];
  unreadCount?: number;
  activeCategoryName?: string;
  activeCategoryColor?: string;
  showContextStrip?: boolean;
  isDetailActive?: boolean;
  onBack?: () => void;
  onToggleDetail?: () => void;
  onOpenTicketDetail?: (ticket: Ticket) => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onCollapse?: () => void;
  moreMenuItems?: LiveChatHeaderMenuItem[];
  compact?: boolean;
}

/**
 * Shared compact LiveChat conversation header across ContactCentreView,
 * TicketLiveChat, and FullviewLiveChatSection.
 * Note: Call / Telepon action and layout space are intentionally omitted per product policy.
 */
export const LiveChatHeader: React.FC<LiveChatHeaderProps> = ({
  ticket,
  currentRole,
  realtimeConnectionState,
  isOnline = true,
  counterpartPresence,
  activeTypers = [],
  unreadCount = 0,
  activeCategoryName,
  activeCategoryColor,
  showContextStrip = true,
  isDetailActive = false,
  onBack,
  onToggleDetail,
  onOpenTicketDetail,
  onOpenWhatsApp,
  onCollapse,
  moreMenuItems = [],
  compact = false
}) => {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMoreOpen || typeof window === 'undefined') return;
    const handleOutside = (evt: MouseEvent | TouchEvent) => {
      const target = evt.target as Node | null;
      if (target && moreContainerRef.current?.contains(target)) return;
      setIsMoreOpen(false);
    };
    const handleEsc = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') setIsMoreOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isMoreOpen]);

  const identity = resolveConversationIdentity(ticket, currentRole);
  const hideChatCategory = currentRole === 'super_admin' || currentRole === 'dispatch';
  const isStreamLive = isOnline && realtimeConnectionState === 'connected';
  const isPeerOnline = counterpartPresence?.status === 'online';
  const hasCheckIn = Boolean(ticket.checkInAt);

  const statusText =
    activeTypers.length > 0
      ? `${activeTypers[0].userName} mengetik...`
      : isPeerOnline
      ? 'Online'
      : counterpartPresence?.lastSeen
      ? `Dilihat ${formatChatWibTime(counterpartPresence.lastSeen)}`
      : isStreamLive
      ? 'Live'
      : realtimeConnectionState === 'reconnecting' || realtimeConnectionState === 'connecting'
      ? 'Menghubungkan...'
      : 'Offline';

  return (
    <header
      data-testid="livechat-header"
      className={`bg-white/98 dark:bg-[#160D29] border-b border-[var(--theme-border)] dark:border-[#35105E] shrink-0 z-20 ${
        compact ? 'px-2.5 py-2 space-y-1.5' : 'px-3 sm:px-4 py-2 sm:py-2.5 space-y-1.5'
      }`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        {/* Left: Back + Avatar + Generous Conversation Identity */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#261442] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              aria-label="Kembali ke daftar antrean"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}

          <div className="relative shrink-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] dark:from-[#35105E] dark:to-[#1E1238] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-display font-bold text-xs flex items-center justify-center border border-[var(--theme-primary-border)] dark:border-[#7135B5]/55">
              {identity.initials}
            </div>
            <span
              title={isPeerOnline ? 'Online' : isStreamLive ? 'Terhubung' : 'Offline / Menunggu Koneksi'}
              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#160D29] ${
                isPeerOnline
                  ? 'bg-[#16A36A]'
                  : isStreamLive
                  ? 'bg-slate-400 dark:bg-[#A79BC0]'
                  : 'bg-amber-500'
              }`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="font-display font-bold text-[13.5px] sm:text-[14.5px] text-[var(--theme-text-primary)] dark:text-white leading-tight truncate">
                {identity.title}
              </h3>
              <BadgeCheck className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A380FE] shrink-0" />
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white font-mono text-[9.5px] font-bold tabular-nums shrink-0 leading-none">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] min-w-0 mt-0.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  activeTypers.length > 0 || isPeerOnline
                    ? 'bg-[#16A36A] animate-pulse'
                    : isStreamLive
                    ? 'bg-[#38BDF8]'
                    : realtimeConnectionState === 'reconnecting' || realtimeConnectionState === 'connecting'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-rose-500'
                }`}
              />
              <span className="truncate font-medium">
                {statusText} ·{' '}
                <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  {ticket.woNumber}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Right: Operational Actions (NO Call / Phone button) */}
        <div className="flex items-center gap-1 shrink-0 relative" ref={moreContainerRef}>
          {onOpenWhatsApp && (
            <button
              type="button"
              onClick={() => onOpenWhatsApp(ticket)}
              className="w-10 h-10 rounded-full hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-[#16A36A] dark:text-emerald-400 flex items-center justify-center transition-colors cursor-pointer"
              title="Buka WhatsApp Pelanggan"
              aria-label="WhatsApp Pelanggan"
            >
              <MessageSquare className="w-4 h-4" />
            </button>
          )}

          {onToggleDetail && (
            <button
              type="button"
              onClick={onToggleDetail}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isDetailActive
                  ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#35105E] dark:text-[#DAB9FF]'
                  : 'hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#261442] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
              }`}
              title="Ringkasan & Info Work Order"
              aria-label="Info Work Order"
            >
              <Info className="w-4 h-4" />
            </button>
          )}

          {onOpenTicketDetail && (
            <button
              type="button"
              onClick={() => onOpenTicketDetail(ticket)}
              className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[var(--theme-surface-soft)] dark:bg-[#241345] hover:bg-[var(--theme-border)] dark:hover:bg-[#35105E] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] border border-[var(--theme-border-strong)]/70 dark:border-[#4B386B] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Detail WO</span>
            </button>
          )}

          {moreMenuItems.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setIsMoreOpen(prev => !prev)}
                className="w-10 h-10 rounded-full hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#261442] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Opsi lainnya"
                aria-expanded={isMoreOpen}
                title="Opsi Lainnya"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isMoreOpen && (
                <div className="absolute right-0 top-11 z-40 w-56 rounded-2xl border border-[var(--theme-border)] dark:border-[#4B386B] bg-white/98 dark:bg-[#1E1238]/98 backdrop-blur-xl shadow-xl p-1.5 space-y-1 text-xs">
                  {moreMenuItems.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setIsMoreOpen(false);
                        item.onClick();
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2 px-2.5 py-2 rounded-xl text-left font-semibold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] hover:bg-[var(--theme-bg)] dark:hover:bg-[#2D1754] cursor-pointer transition-colors"
                    >
                      <span className="text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              className="w-10 h-10 rounded-full hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#261442] text-[var(--theme-text-muted)] dark:text-[#A79BC0] flex items-center justify-center transition-colors cursor-pointer"
              title="Tutup Panel LiveChat"
              aria-label="Tutup Panel LiveChat"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Slim Single-Line Operational Context Strip */}
      {showContextStrip && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-[var(--theme-bg)] dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <ShieldCheck
              className={`w-3.5 h-3.5 shrink-0 ${
                hasCheckIn ? 'text-[#16A36A]' : 'text-[var(--theme-primary)] dark:text-[#A380FE]'
              }`}
            />
            <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] truncate">
              {ticket.customerName || '-'}
            </span>
            {(ticket.area || ticket.clusterName) && (
              <span className="hidden sm:inline text-[var(--theme-text-muted)] dark:text-[#A79BC0] truncate">
                · {ticket.area || ticket.clusterName}
              </span>
            )}
            {ticket.fatCode && (
              <span className="font-mono text-[10px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] px-1.5 py-0.5 rounded shrink-0">
                {ticket.fatCode}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!hideChatCategory && activeCategoryName && activeCategoryName.toUpperCase() !== 'UNCLASSIFIED' && (
              <span
                className="px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold text-white uppercase tracking-wide"
                style={{ backgroundColor: activeCategoryColor || '#7135B5' }}
              >
                #{activeCategoryName}
              </span>
            )}
            <span
              className={`px-2 py-0.5 rounded-md font-bold text-[10px] uppercase tracking-wide ${
                ticket.approvalStatus === 'BUTUH APPROVAL'
                  ? 'bg-rose-600 text-white'
                  : hasCheckIn
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-300'
                  : 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#2A194B] dark:text-[#DAB9FF]'
              }`}
            >
              {ticket.approvalStatus === 'BUTUH APPROVAL'
                ? 'BUTUH ACC'
                : hasCheckIn
                ? 'Check-in Valid'
                : ticket.statusWOInstaller || 'ASSIGNED'}
            </span>
          </div>
        </div>
      )}
    </header>
  );
};
