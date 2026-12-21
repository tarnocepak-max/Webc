import React, { useEffect, useRef, useState } from 'react';
import {
  ChatAttachment,
  ChatCategoryConfig,
  Ticket,
  TicketMessage,
  User
} from '../../../types/index.ts';
import { useApp } from '../../../context/AppContext';
import { LiveChatHeader } from '../../chat/LiveChatHeader';
import { LiveChatMessageStream } from '../../chat/LiveChatMessageStream';
import { LiveChatComposer } from '../../chat/LiveChatComposer';
import { GeoTagCameraModal } from '../../camera/GeoTagCameraModal';
import { dataUrlToJpegFile } from '../../../utils/cameraCrop';
import { isOptimisticDraftMessage, toSafeMessageTimestampMs } from '../../chat/liveChatStateHelpers';

interface FullviewLiveChatSectionProps {
  chatSectionRef: React.RefObject<HTMLDivElement | null>;
  chatMessagesEndRef: React.RefObject<HTMLDivElement | null>;
  chatInputRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  chatFileInputRef: React.RefObject<HTMLInputElement | null>;
  activeTicket: Ticket;
  currentUser: User;
  messages: TicketMessage[];
  unreadChatCount: number;
  chatCategory: string;
  activeChatCategories: ChatCategoryConfig[];
  currentChatCategoryObj: ChatCategoryConfig | null;
  chatInputText: string;
  onChatInputChange: (val: string) => void;
  chatAttachments: ChatAttachment[];
  isSendingChat: boolean;
  chatError: string | null;
  isChatActive: boolean;
  onActivateChat: () => void;
  onSelectCategory: (cat: string) => void;
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onAttachFile?: (file: File) => void;
  onRemoveAttachment: (id: string) => void;
  onSendMessage: (e?: React.FormEvent, directText?: string) => void;
  onZoomImage: (url: string) => void;
  isLoadingMessages?: boolean;
  messagesError?: string | null;
  onRetryLoadMessages?: () => void;
}

export const FullviewLiveChatSection: React.FC<FullviewLiveChatSectionProps> = ({
  chatSectionRef,
  chatMessagesEndRef,
  chatInputRef,
  chatFileInputRef,
  activeTicket,
  currentUser,
  messages,
  unreadChatCount,
  chatCategory,
  activeChatCategories,
  currentChatCategoryObj,
  chatInputText,
  onChatInputChange,
  chatAttachments,
  isSendingChat,
  chatError,
  isChatActive,
  onActivateChat,
  onSelectCategory,
  onFileSelect,
  onAttachFile,
  onRemoveAttachment,
  onSendMessage,
  onZoomImage,
  isLoadingMessages,
  messagesError,
  onRetryLoadMessages
}) => {
  const {
    realtimeConnectionState,
    presenceByUserId,
    typingByTicketId,
    retryTicketMessage,
    loadOlderTicketMessages,
    getTicketPaginationCursor
  } = useApp();

  const streamRef = useRef<HTMLDivElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const isNearBottomRef = useRef(true);
  const prevCountRef = useRef(messages.length);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(true);
  const nextCursorRef = useRef<{
    nextCursor: string | null;
    nextCursorCreatedAt: string | null;
    nextCursorId: string | null;
  } | null>(null);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [showContextStrip, setShowContextStrip] = useState(false);
  const [showLiveCamera, setShowLiveCamera] = useState(false);

  const isInstaller = currentUser?.role === 'installer';
  const isSuperAdminOrDispatch = currentUser?.role === 'super_admin' || currentUser?.role === 'dispatch';

  useEffect(() => {
    setHasOlderMessages(true);
    nextCursorRef.current = null;
    setShowJumpToLatest(false);
    isNearBottomRef.current = true;
  }, [activeTicket.id]);

  // Synchronize initial bounded-history composite cursor & hasMore from AppContext after refresh completes
  useEffect(() => {
    if (isLoadingMessages) return;
    const cached = getTicketPaginationCursor?.(activeTicket.id) || null;
    if (!cached) return;
    setHasOlderMessages(cached.hasMore);
    nextCursorRef.current =
      cached.hasMore && (cached.nextCursor || (cached.nextCursorCreatedAt && cached.nextCursorId))
        ? {
            nextCursor: cached.nextCursor || null,
            nextCursorCreatedAt: cached.nextCursorCreatedAt || null,
            nextCursorId: cached.nextCursorId || null
          }
        : null;
  }, [activeTicket.id, isLoadingMessages, messages.length, getTicketPaginationCursor]);

  useEffect(() => {
    const prevCount = prevCountRef.current;
    prevCountRef.current = messages.length;
    const last = messages[messages.length - 1];
    const lastIsMine = Boolean(last && currentUser?.id && last.senderId === currentUser.id);
    if (isNearBottomRef.current || lastIsMine || prevCount === 0) {
      chatMessagesEndRef.current?.scrollIntoView({ behavior: prevCount === 0 ? 'auto' : 'smooth' });
      setShowJumpToLatest(false);
    } else if (messages.length > prevCount) {
      setShowJumpToLatest(true);
    }
  }, [messages.length, activeTicket.id, currentUser?.id, chatMessagesEndRef]);

  const handleStreamScroll = () => {
    const el = streamRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) setShowJumpToLatest(false);
  };

  const handleLoadOlder = async () => {
    if (isLoadingOlder || !hasOlderMessages) return;
    const el = streamRef.current;
    const prevHeight = el?.scrollHeight || 0;
    const prevTop = el?.scrollTop || 0;
    const persisted = messages.filter(m => m && !isOptimisticDraftMessage(m));
    const oldestPersisted = persisted.reduce<typeof messages[number] | undefined>((oldest, cur) => {
      if (!oldest) return cur;
      const diff = toSafeMessageTimestampMs(cur.timestamp) - toSafeMessageTimestampMs(oldest.timestamp);
      if (diff !== 0) return diff < 0 ? cur : oldest;
      return String(cur.id || '') < String(oldest.id || '') ? cur : oldest;
    }, undefined);
    const storedCursor = nextCursorRef.current || getTicketPaginationCursor?.(activeTicket.id) || null;
    const beforeCursor =
      storedCursor?.nextCursor || storedCursor?.nextCursorCreatedAt || oldestPersisted?.timestamp;
    const beforeId = storedCursor?.nextCursor
      ? undefined
      : storedCursor?.nextCursorId || oldestPersisted?.id;
    setIsLoadingOlder(true);
    try {
      const res = await loadOlderTicketMessages(activeTicket.id, beforeCursor, 50, beforeId);
      setHasOlderMessages(res.hasMore);
      nextCursorRef.current =
        res.hasMore && (res.nextCursor || (res.nextCursorCreatedAt && res.nextCursorId))
          ? {
              nextCursor: res.nextCursor || null,
              nextCursorCreatedAt: res.nextCursorCreatedAt || null,
              nextCursorId: res.nextCursorId || null
            }
          : null;
      if (el && res.messages.length > 0) {
        window.requestAnimationFrame(() => {
          el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
        });
      }
    } finally {
      setIsLoadingOlder(false);
    }
  };

  const activeTypers = (typingByTicketId[activeTicket.id] || []).filter(
    t => t.isTyping && t.userId !== currentUser?.id && Date.parse(t.expiresAt) > Date.now()
  );

  const counterpartId = isInstaller
    ? messages.find(m => m.senderId && m.senderId !== currentUser?.id)?.senderId
    : activeTicket.installerUid || activeTicket.installerId || activeTicket.assignedToUid;
  const counterpartPresence = counterpartId ? presenceByUserId[counterpartId] : undefined;

  const hasValidCat = Boolean(
    chatCategory && chatCategory.trim() && chatCategory.trim().toUpperCase() !== 'UNCLASSIFIED'
  );

  return (
    <div
      ref={chatSectionRef}
      onClick={() => {
        if (!isChatActive) onActivateChat();
      }}
      className="flex flex-col flex-1 h-full min-h-0 rounded-xl overflow-hidden border border-[var(--theme-border)] dark:border-[#1E2E4E] bg-[#0B1326] shadow-xs"
    >
      <LiveChatHeader
        ticket={activeTicket}
        currentRole={currentUser?.role}
        realtimeConnectionState={realtimeConnectionState}
        counterpartPresence={counterpartPresence}
        activeTypers={activeTypers}
        unreadCount={unreadChatCount}
        activeCategoryName={
          isSuperAdminOrDispatch
            ? undefined
            : hasValidCat
            ? chatCategory
            : activeTicket.chatCategory
        }
        activeCategoryColor={isSuperAdminOrDispatch ? undefined : currentChatCategoryObj?.color}
        showContextStrip={showContextStrip}
        isDetailActive={showContextStrip}
        onToggleDetail={() => setShowContextStrip(prev => !prev)}
        compact
      />

      <LiveChatMessageStream
        ticket={activeTicket}
        currentUser={currentUser}
        messages={messages}
        streamRef={streamRef}
        messagesEndRef={chatMessagesEndRef}
        onScroll={handleStreamScroll}
        hasOlderMessages={hasOlderMessages}
        isLoadingOlder={isLoadingOlder}
        onLoadOlder={handleLoadOlder}
        showNewMessageJump={showJumpToLatest}
        onJumpToLatest={() => {
          chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
          setShowJumpToLatest(false);
          isNearBottomRef.current = true;
        }}
        onZoomImage={onZoomImage}
        onRetryMessage={retryTicketMessage}
        activeTypers={activeTypers}
        isLoadingMessages={isLoadingMessages}
        messagesError={messagesError}
        onRetryLoadMessages={onRetryLoadMessages}
      />

      <LiveChatComposer
        ticket={activeTicket}
        userRole={currentUser?.role || 'installer'}
        userArea={currentUser?.area}
        userContractor={currentUser?.contractor}
        inputText={chatInputText}
        onInputChange={onChatInputChange}
        onInputFocus={onActivateChat}
        onSend={e => onSendMessage(e)}
        isSubmitting={isSendingChat}
        pendingAttachments={chatAttachments}
        onFileSelect={onFileSelect}
        onRemoveAttachment={onRemoveAttachment}
        fileInputRef={chatFileInputRef}
        cameraInputRef={cameraInputRef}
        textareaRef={chatInputRef}
        selectedCategory={chatCategory}
        activeCategories={activeChatCategories}
        onSelectCategory={onSelectCategory}
        errorMessage={chatError}
        categoryDropupTestId="fullview-chat-category-dropup"
        compact
        cameraOnly={isInstaller}
        onOpenLiveCamera={isInstaller ? () => setShowLiveCamera(true) : undefined}
      />

      {isInstaller && showLiveCamera && (
        <GeoTagCameraModal
          isOpen={showLiveCamera}
          onClose={() => setShowLiveCamera(false)}
          slotKey="customer_install"
          slotTitle="Foto LiveChat Lapangan"
          slotHint="Foto kamera langsung dengan GPS & stempel bukti MoraJaws"
          woNumber={activeTicket.woNumber}
          technicianName={currentUser?.name || 'Teknisi'}
          customerName={activeTicket.customerName}
          customerId={activeTicket.customerId || activeTicket.idCustomer || undefined}
          onConfirmPhoto={payload => {
            const file = dataUrlToJpegFile(payload.fileData, payload.fileName);
            if (onAttachFile) {
              onAttachFile(file);
            } else {
              onFileSelect({
                target: { files: [file], value: '' }
              } as unknown as React.ChangeEvent<HTMLInputElement>);
            }
          }}
        />
      )}
    </div>
  );
};
