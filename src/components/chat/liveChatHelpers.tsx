import React from 'react';
import { Ticket, UserRole } from '../../types/index.ts';

export const getChatInitials = (name?: string): string => {
  if (!name) return 'MJ';
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join('');
};

export const formatChatWibTime = (isoOrDate?: string): string => {
  if (!isoOrDate) return '-';
  try {
    return (
      new Date(isoOrDate).toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' WIB'
    );
  } catch {
    return '-';
  }
};

export const formatChatTimeCompact = (isoOrDate?: string): string => {
  if (!isoOrDate) return '';
  try {
    return new Date(isoOrDate).toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
};

export interface ConversationIdentity {
  title: string;
  initials: string;
  secondaryContext: string;
}

export const resolveConversationIdentity = (
  ticket: Ticket,
  currentRole?: UserRole | string
): ConversationIdentity => {
  const installerName =
    ticket.installerName && ticket.installerName.trim().toLowerCase() !== 'unassigned'
      ? ticket.installerName.trim()
      : '';
  const customerName = (ticket.customerName || '').trim();

  if (currentRole === 'installer') {
    const title = customerName || ticket.woNumber || 'Koordinasi Dispatch';
    return {
      title,
      initials: getChatInitials(title),
      secondaryContext: `Dispatch & Korlap · ${ticket.woNumber || '-'}`
    };
  }

  const title = installerName || customerName || ticket.woNumber || 'LiveChat WO';
  return {
    title,
    initials: getChatInitials(title),
    secondaryContext: customerName && installerName ? `${customerName} · ${ticket.woNumber}` : ticket.woNumber || '-'
  };
};

export const getChatRoleBadge = (role: UserRole | string): React.ReactNode => {
  switch (role) {
    case 'dispatch':
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#1E3A5F] text-[#93C5FD] border border-[#2D507D] text-[9.5px] font-bold uppercase tracking-wide whitespace-nowrap">
          DISPATCH
        </span>
      );
    case 'installer':
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-950/90 text-emerald-300 border border-emerald-700/60 text-[9.5px] font-bold uppercase tracking-wide whitespace-nowrap">
          TEKNISI
        </span>
      );
    case 'leader':
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-950/90 text-amber-300 border border-amber-700/60 text-[9.5px] font-bold uppercase tracking-wide whitespace-nowrap">
          KORLAP
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#2E1B5B] text-[#D8B4FE] border border-[#5B35B1]/60 text-[9.5px] font-bold uppercase tracking-wide whitespace-nowrap">
          SUPER ADMIN
        </span>
      );
  }
};

/**
 * Highlights optical telemetry (e.g. -28.4 dBm), SN codes, and #TAGS inside chat text
 * without altering the stored message string. High-contrast tuned for dark chat bubbles.
 */
export const renderChatHighlightedText = (text: string, isMe: boolean): React.ReactNode => {
  const tokenRegex = /(-?\d+(?:[.,]\d+)?\s*dBm|#[A-Za-z0-9_-]+|SN:\s*[A-Za-z0-9_-]+)/gi;
  const parts = text.split(tokenRegex);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^-?\d+(?:[.,]\d+)?\s*dBm$/i.test(part)) {
      const numeric = parseFloat(part.replace(',', '.'));
      const isCritical = !Number.isNaN(numeric) && numeric < -27;
      return (
        <span
          key={idx}
          className={`inline-block px-1.5 py-0.5 rounded font-mono text-[11.5px] font-bold mx-0.5 ${
            isMe
              ? isCritical
                ? 'bg-rose-500/35 text-rose-100'
                : 'bg-white/20 text-white'
              : isCritical
              ? 'bg-rose-950/90 text-rose-200 border border-rose-700/60'
              : 'bg-[#1D325A] text-[#7DD3FC] border border-[#2F4E85]'
          }`}
        >
          {part}
        </span>
      );
    }
    if (/^#[A-Za-z0-9_-]+$/i.test(part) || /^SN:\s*[A-Za-z0-9_-]+$/i.test(part)) {
      return (
        <span
          key={idx}
          className={`inline-block px-1.5 py-0.5 rounded font-mono text-[11.5px] font-bold mx-0.5 ${
            isMe
              ? 'bg-white/20 text-white'
              : 'bg-[#1D325A] text-[#93C5FD] border border-[#2F4E85]'
          }`}
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};
