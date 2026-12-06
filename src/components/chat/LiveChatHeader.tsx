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
      className={`bg-white/98 dark:bg-[#0F172A] border-b border-[var(--theme-border)] dark:border-[#1E2E4E] shrink-0 z-20 ${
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
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#1E293B] text-[var(--theme-text-primary)] dark:text-[#F1F5F9] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              aria-label="Kembali ke daftar antrean"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}

          <div className="relative shrink-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] dark:from-[#1D325A] dark:to-[#27184A] text-[var(--theme-primary-deep)] dark:text-[#93C5FD] font-display font-bold text-xs flex items-center justify-center border border-[var(--theme-primary-border)] dark:border-[#334B7A]">
              {identity.initials}
            </div>
            <span
              title={isPeerOnline ? 'Online' : isStreamLive ? 'Koneksi SSE Live' : 'Offline / Menunggu Koneksi'}
              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#0F172A] ${
                isPeerOnline
                  ? 'bg-[#16A36A]'
                  : isStreamLive
                  ? 'bg-slate-400'
                  : 'bg-amber-500'
              }`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="font-display font-bold text-[13.5px] sm:text-[14.5px] text-[#1E293B] dark:text-white leading-tight truncate">
                {identity.title}
              </h3>
              <BadgeCheck className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8] shrink-0" />
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white font-mono text-[9.5px] font-bold tabular-nums shrink-0 leading-none">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#94A3B8] min-w-0 mt-0.5">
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
                <span className="font-mono font-bold text-[#2563EB] dark:text-[#7DD3FC]">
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
                  ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#1D325A] dark:text-[#7DD3FC]'
                  : 'hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]'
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
              className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#F1F5F9] dark:bg-[#182746] hover:bg-[var(--theme-border)] dark:hover:bg-[#22355E] text-[#1E293B] dark:text-[#E2E8F0] border border-[#CBD5E1]/70 dark:border-[#2C4270] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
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
                className="w-10 h-10 rounded-full hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Opsi lainnya"
                aria-expanded={isMoreOpen}
                title="Opsi Lainnya"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isMoreOpen && (
                <div className="absolute right-0 top-11 z-40 w-56 rounded-2xl border border-[var(--theme-border)] dark:border-[#293B61] bg-white/98 dark:bg-[#0F1B33]/98 backdrop-blur-xl shadow-xl p-1.5 space-y-1 text-xs">
                  {moreMenuItems.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setIsMoreOpen(false);
                        item.onClick();
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2 px-2.5 py-2 rounded-xl text-left font-semibold text-[var(--theme-text-primary)] dark:text-[#E2E8F0] hover:bg-[var(--theme-bg)] dark:hover:bg-[#18294A] cursor-pointer transition-colors"
                    >
                      <span className="text-[#2563EB] dark:text-[#7DD3FC] shrink-0">{item.icon}</span>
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
              className="w-10 h-10 rounded-full hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8] flex items-center justify-center transition-colors cursor-pointer"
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
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-[var(--theme-bg)] dark:bg-[#15223D] border border-[var(--theme-border)] dark:border-[#243659] text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <ShieldCheck
              className={`w-3.5 h-3.5 shrink-0 ${
                hasCheckIn ? 'text-[#16A36A]' : 'text-[#2563EB] dark:text-[#38BDF8]'
              }`}
            />
            <span className="font-semibold text-[#1E293B] dark:text-[#F1F5F9] truncate">
              {ticket.customerName || '-'}
            </span>
            {(ticket.area || ticket.clusterName) && (
              <span className="hidden sm:inline text-[#64748B] dark:text-[#94A3B8] truncate">
                · {ticket.area || ticket.clusterName}
              </span>
            )}
            {ticket.fatCode && (
              <span className="font-mono text-[10px] font-bold text-[#2563EB] dark:text-[#7DD3FC] bg-white dark:bg-[#0B1326] border border-[var(--theme-border)] dark:border-[#2D446E] px-1.5 py-0.5 rounded shrink-0">
                {ticket.fatCode}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!hideChatCategory && activeCategoryName && activeCategoryName.toUpperCase() !== 'UNCLASSIFIED' && (
              <span
                className="px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold text-white uppercase tracking-wide"
                style={{ backgroundColor: activeCategoryColor || '#4F46E5' }}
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
                  : 'bg-[var(--theme-border)] text-[#334155] dark:bg-[#1E3256] dark:text-[#93C5FD]'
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
