import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Bot,
  ChevronUp,
  FileText,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Maximize2,
  MessageSquare,
  RefreshCw,
  Router,
  Tag
} from 'lucide-react';
import { Ticket, TicketMessage, User } from '../../types/index.ts';
import { getSafePreviewUrl, formatFileSize } from '../../services/storageCompatibility';
import { formatJakartaTimeOnly } from '../../services/workSessionService';
import { MessageStatusReceipt } from './MessageStatusReceipt';
import {
  formatChatTimeCompact,
  formatChatWibTime,
  getChatInitials,
  getChatRoleBadge,
  renderChatHighlightedText
} from './liveChatHelpers';

export interface LiveChatMessageStreamProps {
  ticket: Ticket;
  currentUser: User;
  messages: TicketMessage[];
  streamRef: React.RefObject<HTMLDivElement | null>;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  hasOlderMessages: boolean;
  isLoadingOlder: boolean;
  onLoadOlder: () => void;
  showNewMessageJump: boolean;
  onJumpToLatest: () => void;
  onZoomImage: (url: string) => void;
  onRetryMessage: (messageId: string) => void;
  activeTypers?: Array<{ userId: string; userName: string }>;
  todayLabel?: string;
  showAssignmentTelemetry?: boolean;
  emptySubtitle?: string;
  className?: string;
  isLoadingMessages?: boolean;
  messagesError?: string | null;
  onRetryLoadMessages?: () => void;
}

const GROUP_WINDOW_MS = 3 * 60 * 1000;

export const LiveChatMessageStream: React.FC<LiveChatMessageStreamProps> = ({
  ticket,
  currentUser,
  messages,
  streamRef,
  messagesEndRef,
  onScroll,
  hasOlderMessages,
  isLoadingOlder,
  onLoadOlder,
  showNewMessageJump,
  onJumpToLatest,
  onZoomImage,
  onRetryMessage,
  activeTypers = [],
  todayLabel,
  showAssignmentTelemetry = false,
  emptySubtitle,
  className = '',
  isLoadingMessages = false,
  messagesError = null,
  onRetryLoadMessages
}) => {
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});
  const hideChatCategory = currentUser?.role === 'super_admin' || currentUser?.role === 'dispatch';

  const hasRealTelemetry = Boolean(
    ticket.rosetRedamanDbm !== undefined ||
      ticket.fatRedamanDbm !== undefined ||
      ticket.ontSerialNumber ||
      ticket.dropcoreLengthMeter ||
      ticket.dropcoreLength
  );

  const checkpointText = ticket.checkInAt
    ? `${ticket.installerName || 'Teknisi'} Check-in Kamera & GPS (${formatJakartaTimeOnly(ticket.checkInAt)} WIB)`
    : ticket.workStartedAt
    ? `Mulai pengerjaan (${formatJakartaTimeOnly(ticket.workStartedAt)} WIB) · ${ticket.area || ticket.clusterName || '-'}`
    : ticket.assignedAt
    ? `Assigned ke ${ticket.installerName || 'Teknisi'} · ${ticket.slotTime || ticket.area || '-'}`
    : todayLabel
    ? `Hari Ini — ${todayLabel} • ${ticket.area || ticket.clusterName || '-'}`
    : null;

  return (
    <div className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${className}`}>
      <div
        ref={streamRef}
        onScroll={onScroll}
        data-testid="livechat-message-stream"
        className="mj-livechat-wallpaper flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-3 sm:px-5 py-3.5 relative"
      >
        <div className="max-w-3xl mx-auto flex flex-col">
          {/* Load Older Pagination */}
          {messages.length >= 25 && hasOlderMessages && (
            <div className="flex justify-center mb-3">
              <button
                type="button"
                onClick={onLoadOlder}
                disabled={isLoadingOlder}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#13203A]/95 border border-[#2A3E66] text-[11px] font-semibold text-[#93C5FD] hover:bg-[#1A2B4D] active:scale-[0.97] cursor-pointer disabled:opacity-50 shadow-sm transition-[background-color,transform] duration-150"
              >
                {isLoadingOlder ? <Loader2 className="w-3 h-3 animate-spin" /> : <ChevronUp className="w-3 h-3" />}
                <span>{isLoadingOlder ? 'Memuat pesan...' : 'Muat pesan sebelumnya'}</span>
              </button>
            </div>
          )}

          {/* Real System Checkpoint Pill */}
          {checkpointText && (
            <div className="flex justify-center mb-3">
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#111D35]/90 border border-[#243759] text-[#CBD5E1] text-[11px] font-medium shadow-xs max-w-full">
                <MapPin className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                <span className="truncate">{checkpointText}</span>
              </div>
            </div>
          )}

          {/* Optional Assignment Telemetry System Event */}
          {showAssignmentTelemetry && (ticket.assignedAt || ticket.dateAssignTechnician || ticket.installerName) && (
            <div className="flex items-start gap-2.5 mb-3.5 w-full">
              <div className="w-7 h-7 rounded-full bg-[#162442] border border-[#2C4270] flex items-center justify-center text-[#7DD3FC] shrink-0 mt-0.5">
                <Bot className="w-3.5 h-3.5" />
              </div>
              <div className="flex-1 min-w-0 rounded-2xl rounded-tl-xs bg-[#111D35]/92 border border-[#243759] p-3 text-[var(--theme-border)] shadow-xs">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[10px] font-bold text-[#7DD3FC] uppercase tracking-wider">
                    Telemetri Penugasan WO
                  </span>
                  <span className="font-mono text-[10.5px] text-[#94A3B8] tabular-nums shrink-0">
                    {ticket.assignedAt
                      ? formatChatWibTime(ticket.assignedAt)
                      : ticket.dateAssignTechnician || ticket.slotTime || '-'}
                  </span>
                </div>
                <p className="text-xs text-[#CBD5E1] leading-relaxed break-words">
                  <span className="font-mono font-bold text-[#93C5FD]">[SYSTEM]</span>{' '}
                  {ticket.woNumber} terdistribusi ke mitra{' '}
                  <strong className="text-white">{ticket.contactorName || ticket.contractorName || '-'}</strong>. Teknisi{' '}
                  <strong className="text-white">{ticket.installerName || 'Unassigned'}</strong> ditugaskan pada{' '}
                  {ticket.slotTime || 'slot aktif'}.
                </p>
                {(ticket.fatCode || ticket.area || ticket.distributionStatus) && (
                  <div className="mt-1.5 pt-1.5 border-t border-[#1E2E4E] flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#94A3B8] font-mono">
                    {ticket.area && <span>Area: {ticket.area}</span>}
                    {ticket.fatCode && (
                      <span>
                        FAT: {ticket.fatCode}
                        {ticket.fatPort ? ` (${ticket.fatPort})` : ''}
                      </span>
                    )}
                    {ticket.distributionStatus && (
                      <span className="text-emerald-400 font-semibold uppercase">
                        {ticket.distributionStatus.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Non-empty thread error banner with retry */}
          {messages.length > 0 && messagesError && (
            <div className="mb-3 rounded-xl bg-rose-950/75 border border-rose-700/60 px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-100">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                <span className="truncate">{messagesError}</span>
              </div>
              {onRetryLoadMessages && (
                <button
                  type="button"
                  onClick={onRetryLoadMessages}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-700/80 hover:bg-rose-600 text-white text-[11px] font-bold shrink-0 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Coba Lagi</span>
                </button>
              )}
            </div>
          )}

          {/* Message List, Loading, Error, or Empty State */}
          {messages.length === 0 ? (
            isLoadingMessages ? (
              <div className="min-h-[210px] flex flex-col items-center justify-center text-center p-6 space-y-2.5 my-4 rounded-2xl bg-[#101C33]/80 border border-[#223456]">
                <div className="w-11 h-11 rounded-2xl bg-[#17284A] text-[#7DD3FC] flex items-center justify-center border border-[#2A4270]">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
                <h4 className="font-display font-bold text-white text-sm">
                  Memuat Percakapan {ticket.woNumber}...
                </h4>
                <p className="text-xs max-w-sm text-[#94A3B8] leading-relaxed">
                  Mengambil riwayat pesan terbaru dari server untuk Work Order ini.
                </p>
              </div>
            ) : messagesError ? (
              <div className="min-h-[210px] flex flex-col items-center justify-center text-center p-6 space-y-3 my-4 rounded-2xl bg-rose-950/40 border border-rose-700/50">
                <div className="w-11 h-11 rounded-2xl bg-rose-950/80 text-rose-300 flex items-center justify-center border border-rose-700/60">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-display font-bold text-white text-sm">
                    Gagal Memuat Percakapan {ticket.woNumber}
                  </h4>
                  <p className="text-xs max-w-sm text-rose-200/90 leading-relaxed">
                    {messagesError}
                  </p>
                </div>
                {onRetryLoadMessages && (
                  <button
                    type="button"
                    onClick={onRetryLoadMessages}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shadow-sm cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Muat Ulang Percakapan</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="min-h-[210px] flex flex-col items-center justify-center text-center p-6 space-y-2.5 my-4 rounded-2xl bg-[#101C33]/80 border border-[#223456]">
                <div className="w-11 h-11 rounded-2xl bg-[#17284A] text-[#7DD3FC] flex items-center justify-center border border-[#2A4270]">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <h4 className="font-display font-bold text-white text-sm">
                  Belum Ada Percakapan pada {ticket.woNumber}
                </h4>
                <p className="text-xs max-w-sm text-[#94A3B8] leading-relaxed">
                  {emptySubtitle ||
                    (currentUser.role === 'installer'
                      ? 'Gunakan LiveChat ini untuk koordinasi teknis, foto bukti lapangan, atau update progres dengan Dispatch/Korlap.'
                      : currentUser.role === 'leader'
                      ? 'Menunggu komunikasi antara Dispatch dan Teknisi Lapangan (Mode Pantau).'
                      : `Mulai koordinasi lapangan bersama ${ticket.installerName || 'Teknisi'} untuk redaman OPM, ONT, atau kendala lokasi.`)}
                </p>
              </div>
            )
          ) : (
            messages.map((msg, idx) => {
              const isMe = Boolean(
                currentUser?.id && msg.senderId
                  ? msg.senderId === currentUser.id
                  : msg.senderRole === currentUser?.role
              );
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const prevSenderKey = prevMsg ? prevMsg.senderId || prevMsg.senderRole : '';
              const curSenderKey = msg.senderId || msg.senderRole;
              const timeDiff = prevMsg
                ? Math.abs(new Date(msg.timestamp).getTime() - new Date(prevMsg.timestamp).getTime())
                : Infinity;
              const isGroupedWithPrev = Boolean(prevMsg && prevSenderKey === curSenderKey && timeDiff < GROUP_WINDOW_MS);

              const hasCategory = Boolean(msg.category && String(msg.category).toUpperCase() !== 'UNCLASSIFIED');
              const showCategoryBadge = !hideChatCategory && hasCategory;
              const timeCompact = formatChatTimeCompact(msg.timestamp);

              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-2 mj-chat-bubble-enter ${isMe ? 'justify-end' : 'justify-start'} ${
                    isGroupedWithPrev ? 'mt-1' : idx === 0 ? 'mt-0' : 'mt-3'
                  }`}
                >
                  {/* Incoming Avatar (only shown on first bubble of sender group) */}
                  {!isMe && (
                    <div className="w-7 shrink-0">
                      {!isGroupedWithPrev && (
                        <div className="w-7 h-7 rounded-full bg-[#192948] text-[#93C5FD] border border-[#2D4472] font-display font-bold text-[10px] flex items-center justify-center">
                          {getChatInitials(msg.senderName)}
                        </div>
                      )}
                    </div>
                  )}

                  <div className={`flex flex-col min-w-0 max-w-[85%] sm:max-w-[74%] ${isMe ? 'items-end' : 'items-start'}`}>
                    {/* Sender Header (group start only for clean compact feel) */}
                    {!isGroupedWithPrev && (
                      <div className="flex items-center gap-1.5 text-[11px] flex-wrap px-1 mb-1">
                        {isMe ? (
                          <span className="font-semibold text-[#93C5FD]">
                            Anda ({msg.senderName?.split(' ')[0] || 'User'})
                          </span>
                        ) : (
                          <>
                            <span className="font-bold text-[#F1F5F9] truncate max-w-[160px]">
                              {msg.senderName}
                            </span>
                            {getChatRoleBadge(msg.senderRole)}
                          </>
                        )}
                      </div>
                    )}

                    {/* Modern Compact Rounded Bubble */}
                    <div
                      className={`px-3.5 py-2 space-y-1.5 min-w-[96px] max-w-full ${
                        isMe
                          ? `bg-gradient-to-br from-[#2563EB] to-[#4338CA] text-white shadow-[0_2px_10px_rgba(2,6,23,0.38)] ${
                              isGroupedWithPrev ? 'rounded-2xl rounded-tr-md' : 'rounded-2xl rounded-tr-xs'
                            }`
                          : `bg-[#15233E]/96 text-[#F1F5F9] border border-[#26395E] shadow-[0_2px_10px_rgba(2,6,23,0.32)] ${
                              isGroupedWithPrev ? 'rounded-2xl rounded-tl-md' : 'rounded-2xl rounded-tl-xs'
                            }`
                      }`}
                    >
                      {(showCategoryBadge || msg.isCheckIn) && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold uppercase tracking-wide ${
                              isMe
                                ? 'bg-white/18 text-white'
                                : 'bg-[#1E335A] text-[#7DD3FC] border border-[#2F4E85]'
                            }`}
                          >
                            <Tag className="w-2.5 h-2.5" />
                            <span>
                              {showCategoryBadge
                                ? `#${msg.category}${msg.isCheckIn ? ' · CHECK-IN' : ''}`
                                : 'CHECK-IN'}
                            </span>
                          </span>
                        </div>
                      )}

                      {msg.text && (
                        <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                          {renderChatHighlightedText(msg.text, isMe)}
                        </p>
                      )}

                      {/* Inline Image & File Attachments */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className={`grid gap-2 pt-1 ${msg.attachments.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                          {msg.attachments.map(att => {
                            const previewUrl = getSafePreviewUrl(att.url);
                            const isBroken = Boolean(brokenImageIds[att.id]);
                            const isFile = att.type === 'file';

                            if (isFile) {
                              return (
                                <a
                                  key={att.id}
                                  href={previewUrl || att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-2 p-2 rounded-xl bg-black/20 border border-white/15 hover:bg-black/30 transition-colors min-w-0"
                                >
                                  <FileText className="w-4 h-4 text-[#7DD3FC] shrink-0" />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[11px] font-semibold truncate">{att.fileName}</div>
                                    {att.fileSize > 0 && (
                                      <div className="text-[9.5px] opacity-75 font-mono">
                                        {formatFileSize(att.fileSize)}
                                      </div>
                                    )}
                                  </div>
                                </a>
                              );
                            }

                            return (
                              <div
                                key={att.id}
                                onClick={() => !isBroken && previewUrl && onZoomImage(previewUrl || att.url)}
                                className={`group relative rounded-xl overflow-hidden border border-white/15 bg-black/25 ${
                                  !isBroken && previewUrl ? 'cursor-pointer' : ''
                                }`}
                              >
                                {isBroken || !previewUrl ? (
                                  <div className="h-28 flex flex-col items-center justify-center p-2 text-center gap-1 text-[#CBD5E1]">
                                    <ImageIcon className="w-5 h-5 text-[#7DD3FC]" />
                                    <span className="text-[10.5px] font-medium truncate max-w-full">{att.fileName}</span>
                                  </div>
                                ) : (
                                  <>
                                    <img
                                      src={previewUrl}
                                      alt={att.fileName}
                                      referrerPolicy="no-referrer"
                                      onError={() =>
                                        setBrokenImageIds(prev => ({ ...prev, [att.id]: true }))
                                      }
                                      className="w-full h-32 object-cover transition-transform duration-200 group-hover:scale-105"
                                    />
                                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white gap-1 text-xs font-semibold">
                                      <Maximize2 className="w-3.5 h-3.5" />
                                      <span>Perbesar</span>
                                    </div>
                                    <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-1.5 flex items-center justify-between gap-2 text-[10px] text-white">
                                      <span className="font-medium truncate">{att.fileName}</span>
                                      <span className="px-1.5 py-0.5 rounded-full bg-[#16A36A] text-white font-bold text-[9px] shrink-0">
                                        {att.fileSize > 0 ? formatFileSize(att.fileSize) : 'Foto'}
                                      </span>
                                    </div>
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Compact Bubble Footer: Timestamp + Delivery Receipt */}
                      <div className={`flex items-center gap-1.5 pt-0.5 ${isMe ? 'justify-end' : 'justify-end'}`}>
                        <span
                          className={`font-mono text-[10px] tabular-nums leading-none ${
                            isMe ? 'text-white/75' : 'text-[#94A3B8]'
                          }`}
                        >
                          {timeCompact} WIB
                        </span>
                        {isMe && (
                          <MessageStatusReceipt
                            message={msg}
                            senderId={currentUser?.id}
                            variant="onDark"
                            showLabel={false}
                            onRetry={onRetryMessage}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {/* Real Optical & Device Telemetry Terminal Block */}
          {hasRealTelemetry && (
            <div className="mt-3.5 rounded-2xl bg-[#101C33]/92 text-slate-100 p-3 font-mono text-[11px] space-y-1.5 shadow-sm border border-[#243759]">
              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-[#7DD3FC]">
                <span className="flex items-center gap-1.5 font-bold">
                  <Router className="w-3.5 h-3.5" />
                  <span>Telemetry Perangkat WO</span>
                </span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                  {ticket.checkInAt ? 'TERVERIFIKASI' : 'LIVE WO'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                {ticket.fatCode && (
                  <div>
                    <span className="text-slate-400">FAT:</span> {ticket.fatCode}
                    {ticket.fatPort ? ` (${ticket.fatPort})` : ''}
                  </div>
                )}
                {ticket.ontSerialNumber && (
                  <div className="truncate">
                    <span className="text-slate-400">SN:</span> {ticket.ontSerialNumber}
                  </div>
                )}
                {ticket.rosetRedamanDbm !== undefined && ticket.rosetRedamanDbm !== null && (
                  <div
                    className={
                      Number(ticket.rosetRedamanDbm) < -27
                        ? 'text-rose-300 font-bold'
                        : 'text-emerald-300 font-bold'
                    }
                  >
                    <span className="text-slate-400 font-normal">Rx Roset:</span> {ticket.rosetRedamanDbm} dBm
                  </div>
                )}
                {(ticket.dropcoreLengthMeter || ticket.dropcoreLength) && (
                  <div>
                    <span className="text-slate-400">Dropcore:</span>{' '}
                    {ticket.dropcoreLengthMeter || ticket.dropcoreLength}m
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Typing Indicator */}
          {activeTypers.length > 0 && (
            <div className="mt-2.5 flex items-center gap-2 text-[11px] text-[#93C5FD] px-2 italic">
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-2xl rounded-tl-xs bg-[#15233E]/95 border border-[#26395E]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] animate-bounce" />
                <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] animate-bounce" style={{ animationDelay: '120ms' }} />
                <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] animate-bounce" style={{ animationDelay: '240ms' }} />
              </span>
              <span>{activeTypers.map(t => t.userName).join(', ')} sedang mengetik...</span>
            </div>
          )}

          <div ref={messagesEndRef} className="h-1" />
        </div>
      </div>

      {/* Floating Jump-to-Latest Pill (strictly inside stream bounds, above composer) */}
      {showNewMessageJump && (
        <div className="absolute bottom-3 right-4 z-20 mj-popover-enter">
          <button
            type="button"
            onClick={onJumpToLatest}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.96] text-white text-xs font-bold shadow-lg cursor-pointer transition-[background-color,transform] duration-150"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>Pesan baru</span>
          </button>
        </div>
      )}
    </div>
  );
};
