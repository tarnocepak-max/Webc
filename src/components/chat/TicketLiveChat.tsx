import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Ticket, ChatAttachment } from '../../types/index.ts';
import { useApp } from '../../context/AppContext';
import { getSafePreviewUrl } from '../../services/storageCompatibility';
import { Image as ImageIcon } from 'lucide-react';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { LiveChatHeader } from './LiveChatHeader';
import { LiveChatMessageStream } from './LiveChatMessageStream';
import { LiveChatComposer } from './LiveChatComposer';
import { GeoTagCameraModal } from '../camera/GeoTagCameraModal';
import { dataUrlToJpegFile } from '../../utils/cameraCrop';
import {
  applyDraftAttachmentUpdateForTicket,
  createPreviewUrlRegistry,
  isOptimisticDraftMessage,
  isPreviewUrlStillReferencedInComposer,
  resolveDraftAfterTicketSend,
  toSafeMessageTimestampMs
} from './liveChatStateHelpers';

interface TicketLiveChatProps {
  ticket: Ticket;
  initialCategory?: string;
  heightClass?: string;
  onCollapse?: () => void;
  onBack?: () => void;
  onOpenTicketDetail?: (ticket: Ticket) => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
}

export const TicketLiveChat: React.FC<TicketLiveChatProps> = ({
  ticket,
  initialCategory,
  heightClass = 'h-[560px]',
  onCollapse,
  onBack,
  onOpenTicketDetail,
  onOpenWhatsApp
}) => {
  const {
    currentUser,
    getMessagesForTicket,
    refreshMessagesForTicket,
    getTicketUnreadCount,
    liveChatReconnectVersion,
    sendTicketMessage,
    retryTicketMessage,
    sendTypingIndicator,
    loadOlderTicketMessages,
    uploadChatAttachment,
    markTicketMessagesAsRead,
    toast,
    chatCategories,
    setTicketChatCategory,
    realtimeConnectionState,
    presenceByUserId,
    typingByTicketId
  } = useApp();

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showContextSummary, setShowContextSummary] = useState(true);
  const [hasOlderMessages, setHasOlderMessages] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [showNewMessageJump, setShowNewMessageJump] = useState(false);
  const [showLiveCamera, setShowLiveCamera] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [messagesLoadError, setMessagesLoadError] = useState<string | null>(null);
  const [chatRetryNonce, setChatRetryNonce] = useState(0);
  const fetchSeqRef = useRef<number>(0);
  const nextCursorRef = useRef<{
    nextCursor: string | null;
    nextCursorCreatedAt: string | null;
    nextCursorId: string | null;
  } | null>(null);

  const draftsByTicketRef = useRef<Map<string, { text: string; attachments: ChatAttachment[] }>>(new Map());
  const prevTicketIdRef = useRef<string>(ticket.id);
  const currentTicketIdRef = useRef<string>(ticket.id);
  const inputTextRef = useRef<string>(inputText);
  const pendingAttachmentsRef = useRef<ChatAttachment[]>(pendingAttachments);
  const isMountedRef = useRef<boolean>(true);
  const previewUrlRegistryRef = useRef(createPreviewUrlRegistry());
  const zoomImageRef = useRef<string | null>(zoomImage);
  const prevZoomImageRef = useRef<string | null>(zoomImage);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);
  const typingThrottleRef = useRef<number>(0);
  const typingIdleTimerRef = useRef<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const isInstaller = currentUser.role === 'installer';
  const isLeader = currentUser.role === 'leader';
  const isSuperAdminOrDispatch = currentUser.role === 'super_admin' || currentUser.role === 'dispatch';

  const activeCategories = useMemo(() => {
    const seen = new Set<string>();
    return (chatCategories || []).filter(c => {
      if (c.active === false || (c as any).isActive === false) return false;
      const upper = String(c.name || '').trim().toUpperCase();
      if (!upper || upper === 'UNCLASSIFIED' || seen.has(upper)) return false;
      seen.add(upper);
      return true;
    });
  }, [chatCategories]);

  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    if (initialCategory && initialCategory.trim()) return initialCategory;
    return ticket.chatCategory && ticket.chatCategory.toUpperCase() !== 'UNCLASSIFIED' ? ticket.chatCategory : '';
  });

  useEffect(() => {
    if (initialCategory && initialCategory.trim()) {
      setSelectedCategory(initialCategory);
      return;
    }
    if (ticket.chatCategory && ticket.chatCategory.toUpperCase() !== 'UNCLASSIFIED') {
      setSelectedCategory(ticket.chatCategory);
    } else {
      setSelectedCategory('');
    }
  }, [ticket.id, ticket.chatCategory, initialCategory]);

  const currentCategoryObj = (chatCategories || []).find(
    c =>
      c.name.toUpperCase() === String(selectedCategory || ticket.chatCategory || '').toUpperCase() ||
      c.id.toUpperCase() === String(selectedCategory || ticket.chatCategory || '').toUpperCase()
  );

  const messages = getMessagesForTicket(ticket.id);

  currentTicketIdRef.current = ticket.id;
  inputTextRef.current = inputText;
  pendingAttachmentsRef.current = pendingAttachments;

  zoomImageRef.current = zoomImage;

  const isPreviewUrlStillReferenced = (url: string, excludeAttachmentIds?: Set<string>): boolean => {
    return isPreviewUrlStillReferencedInComposer({
      url,
      pendingAttachments: pendingAttachmentsRef.current,
      draftsByTicket: draftsByTicketRef.current,
      activeLightboxUrl: zoomImageRef.current,
      excludeAttachmentIds
    });
  };

  const applyDraftAttachmentUpdate = (
    targetTicketId: string,
    updater: (list: ChatAttachment[]) => ChatAttachment[]
  ) => {
    if (!isMountedRef.current) return;
    const result = applyDraftAttachmentUpdateForTicket({
      targetTicketId,
      currentTicketId: currentTicketIdRef.current,
      currentText: inputTextRef.current,
      currentAttachments: pendingAttachmentsRef.current,
      draftsByTicket: draftsByTicketRef.current,
      updater
    });
    draftsByTicketRef.current = result.draftsByTicket;
    if (result.updatedActive) {
      pendingAttachmentsRef.current = result.nextActiveAttachments;
      setPendingAttachments(result.nextActiveAttachments);
    }
  };

  useEffect(() => {
    const prevUrl = prevZoomImageRef.current;
    prevZoomImageRef.current = zoomImage;
    if (prevUrl && prevUrl !== zoomImage) {
      previewUrlRegistryRef.current.revokeIfUnused(prevUrl, u => isPreviewUrlStillReferenced(u));
    }
  }, [zoomImage]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      previewUrlRegistryRef.current.revokeAll();
    };
  }, []);

  // Preserve & restore per-ticket unsent draft + reset pagination state
  useEffect(() => {
    const prevId = prevTicketIdRef.current;
    if (prevId && prevId !== ticket.id) {
      draftsByTicketRef.current.set(prevId, {
        text: inputTextRef.current,
        attachments: pendingAttachmentsRef.current
      });
      const restored = draftsByTicketRef.current.get(ticket.id);
      setInputText(restored?.text || '');
      setPendingAttachments(restored?.attachments || []);
      setHasOlderMessages(true);
      nextCursorRef.current = null;
      setShowNewMessageJump(false);
      isNearBottomRef.current = true;
    }
    prevTicketIdRef.current = ticket.id;
  }, [ticket.id]);

  // Keep current draft synced in ref
  useEffect(() => {
    draftsByTicketRef.current.set(ticket.id, { text: inputText, attachments: pendingAttachments });
  }, [ticket.id, inputText, pendingAttachments]);

  // Fresh fetch on ticket change or realtime reconnect with cancellation guard
  useEffect(() => {
    const controller = new AbortController();
    const seq = ++fetchSeqRef.current;
    setIsLoadingMessages(true);
    setMessagesLoadError(null);

    void refreshMessagesForTicket(ticket.id, { signal: controller.signal }).then(res => {
      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;
      setIsLoadingMessages(false);
      if (res.aborted) return;
      if (res.ok === false) {
        setMessagesLoadError(res.error || 'Gagal memuat percakapan dari server.');
      } else {
        setMessagesLoadError(null);
        if (res.hasMore && (res.nextCursor || (res.nextCursorCreatedAt && res.nextCursorId))) {
          setHasOlderMessages(true);
          nextCursorRef.current = {
            nextCursor: res.nextCursor || null,
            nextCursorCreatedAt: res.nextCursorCreatedAt || null,
            nextCursorId: res.nextCursorId || null
          };
        } else if (res.isComplete || res.hasMore === false) {
          setHasOlderMessages(false);
          nextCursorRef.current = null;
        }
      }
    });

    return () => {
      controller.abort();
    };
  }, [ticket.id, liveChatReconnectVersion, chatRetryNonce, refreshMessagesForTicket]);

  // Auto mark messages as read ONLY when chat pane is genuinely visible and has unread messages
  useEffect(() => {
    const tryMark = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const uid = String(currentUser?.id || '').trim();
      const hasLocalUnread =
        Boolean(uid) &&
        messages.some(m => String(m.senderId || '').trim() !== uid && !(Array.isArray(m.readBy) && m.readBy.includes(uid)));
      if (hasLocalUnread || getTicketUnreadCount(ticket.id) > 0) {
        markTicketMessagesAsRead(ticket.id);
      }
    };
    tryMark();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') tryMark();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [ticket.id, messages, currentUser?.id, getTicketUnreadCount, markTicketMessagesAsRead]);

  const handleStreamScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 90;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) setShowNewMessageJump(false);
  };

  useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;
    const lastMsg = messages[messages.length - 1];
    const lastIsMine = Boolean(lastMsg && currentUser?.id && lastMsg.senderId === currentUser.id);
    if (isNearBottomRef.current || lastIsMine || prevCount === 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: prevCount === 0 ? 'auto' : 'smooth' });
      setShowNewMessageJump(false);
    } else if (messages.length > prevCount) {
      setShowNewMessageJump(true);
    }
  }, [messages.length, ticket.id, currentUser?.id]);

  useEffect(() => {
    return () => {
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      sendTypingIndicator(ticket.id, false).catch(() => {});
    };
  }, [ticket.id, sendTypingIndicator]);

  const handleLoadOlderMessages = async () => {
    if (isLoadingOlder || !hasOlderMessages) return;
    const el = scrollContainerRef.current;
    const prevScrollHeight = el?.scrollHeight || 0;
    const prevScrollTop = el?.scrollTop || 0;
    const persisted = messages.filter(m => m && !isOptimisticDraftMessage(m));
    const oldestPersisted = persisted.reduce<typeof messages[number] | undefined>((oldest, cur) => {
      if (!oldest) return cur;
      const diff = toSafeMessageTimestampMs(cur.timestamp) - toSafeMessageTimestampMs(oldest.timestamp);
      if (diff !== 0) return diff < 0 ? cur : oldest;
      return String(cur.id || '') < String(oldest.id || '') ? cur : oldest;
    }, undefined);
    const storedCursor = nextCursorRef.current;
    const beforeCursor =
      storedCursor?.nextCursor || storedCursor?.nextCursorCreatedAt || oldestPersisted?.timestamp;
    const beforeId = storedCursor?.nextCursor
      ? undefined
      : storedCursor?.nextCursorId || oldestPersisted?.id;
    setIsLoadingOlder(true);
    try {
      const res = await loadOlderTicketMessages(ticket.id, beforeCursor, 50, beforeId);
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
          const newScrollHeight = el.scrollHeight;
          el.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
        });
      }
    } finally {
      setIsLoadingOlder(false);
    }
  };

  const attachChatFile = (file: File) => {
    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    if (!validTypes.includes(file.type)) {
      const msg = 'Format foto harus JPG, JPEG, PNG, atau WebP.';
      setErrorMessage(msg);
      toast.error(msg, 'Format Tidak Didukung');
      setTimeout(() => setErrorMessage(null), 4000);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      const msg = `Ukuran file "${file.name}" melebihi batas maksimal 5MB.`;
      setErrorMessage(msg);
      toast.error(msg, 'File Terlalu Besar');
      setTimeout(() => setErrorMessage(null), 4000);
      return;
    }

    const targetTicketId = ticket.id;
    const tempId = 'att-up-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
    const localPreviewUrl = URL.createObjectURL(file);
    previewUrlRegistryRef.current.track(localPreviewUrl);
    const uploadingPlaceholder: ChatAttachment = {
      id: tempId,
      type: 'image',
      url: localPreviewUrl,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
      uploadStatus: 'uploading'
    };
    applyDraftAttachmentUpdate(targetTicketId, prev => [...prev, uploadingPlaceholder]);

    uploadChatAttachment(targetTicketId, file)
      .then(res => {
        if (!isMountedRef.current) {
          previewUrlRegistryRef.current.revoke(localPreviewUrl);
          return;
        }
        if (res.success && res.attachment) {
          const uploadedAttachment: ChatAttachment = { ...res.attachment, uploadStatus: 'uploaded' };
          applyDraftAttachmentUpdate(targetTicketId, prev => {
            if (!prev.some(att => att.id === tempId)) return prev;
            return prev.map(att => (att.id === tempId ? uploadedAttachment : att));
          });
          if (res.attachment.url !== localPreviewUrl) {
            const excludeIds = new Set([tempId]);
            previewUrlRegistryRef.current.revokeIfUnused(localPreviewUrl, u =>
              isPreviewUrlStillReferenced(u, excludeIds)
            );
          }
          toast.info(`Foto ${file.name} siap dikirim.`, 'Lampiran Terunggah');
        } else {
          applyDraftAttachmentUpdate(targetTicketId, prev =>
            prev.map(att =>
              att.id === tempId
                ? { ...att, uploadStatus: 'failed', error: res.error || 'Gagal upload' }
                : att
            )
          );
          toast.error(res.error || `Gagal mengunggah ${file.name}.`, 'Upload Gagal');
        }
      })
      .catch(() => {
        if (!isMountedRef.current) return;
        applyDraftAttachmentUpdate(targetTicketId, prev =>
          prev.map(att =>
            att.id === tempId ? { ...att, uploadStatus: 'failed', error: 'Koneksi upload gagal' } : att
          )
        );
        toast.error(`Gagal mengunggah ${file.name}.`, 'Upload Gagal');
      });
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach(attachChatFile);

    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleRemovePendingAttachment = (id: string) => {
    const targetTicketId = currentTicketIdRef.current;
    const removed = pendingAttachmentsRef.current.find(att => att.id === id);
    applyDraftAttachmentUpdate(targetTicketId, prev => prev.filter(att => att.id !== id));
    if (removed?.url) {
      if (zoomImageRef.current === removed.url) {
        zoomImageRef.current = null;
        setZoomImage(null);
      }
      const excludeIds = new Set([id]);
      previewUrlRegistryRef.current.revokeIfUnused(removed.url, u =>
        isPreviewUrlStillReferenced(u, excludeIds)
      );
    }
  };

  const hasValidCategory = Boolean(
    selectedCategory && selectedCategory.trim() && selectedCategory.toUpperCase() !== 'UNCLASSIFIED'
  );

  const handleSelectCategory = (catName: string) => {
    if (isLeader) return;
    setSelectedCategory(catName);
    setErrorMessage(null);
    if (catName) {
      setTicketChatCategory(ticket.id, catName);
    }
  };

  const hasUploadingAttachment = pendingAttachments.some(att => att.uploadStatus === 'uploading');
  const readyAttachments = pendingAttachments.filter(att => att.uploadStatus !== 'failed');

  const handleInputTextChange = (val: string) => {
    setInputText(val);
    if (isLeader) return;
    const now = Date.now();
    if (val.trim()) {
      if (now - typingThrottleRef.current > 2000) {
        typingThrottleRef.current = now;
        sendTypingIndicator(ticket.id, true).catch(() => {});
      }
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = window.setTimeout(() => {
        sendTypingIndicator(ticket.id, false).catch(() => {});
      }, 3200);
    } else {
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      sendTypingIndicator(ticket.id, false).catch(() => {});
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmitting || isLeader || hasUploadingAttachment) return;

    if (isInstaller && !hasValidCategory) {
      const msg = 'Pilih kategori chat terlebih dahulu (mis. PROGRESS) sebelum memulai percakapan.';
      setErrorMessage(msg);
      toast.error(msg, 'Kategori Wajib Dipilih');
      return;
    }

    if (!inputText.trim() && readyAttachments.length === 0) return;

    const sendTicketId = ticket.id;
    const sentText = inputText.trim();
    const sentAttachments = readyAttachments;
    const sentAttachmentIds = new Set(sentAttachments.map(a => a.id));
    const sentCategory = hasValidCategory ? selectedCategory : undefined;

    if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
    sendTypingIndicator(sendTicketId, false).catch(() => {});

    setIsSubmitting(true);
    try {
      const result = await sendTicketMessage(
        sendTicketId,
        sentText,
        sentAttachments,
        sentCategory
      );

      if (result.success) {
        const draftResult = resolveDraftAfterTicketSend({
          sendTicketId,
          currentTicketId: currentTicketIdRef.current,
          sentText,
          sentAttachmentIds,
          currentAttachments: pendingAttachmentsRef.current,
          draftsByTicket: draftsByTicketRef.current
        });
        draftsByTicketRef.current = draftResult.draftsByTicket;
        if (draftResult.shouldClearActiveInput) {
          setInputText('');
          pendingAttachmentsRef.current = draftResult.nextActiveAttachments;
          setPendingAttachments(draftResult.nextActiveAttachments);
          setErrorMessage(null);
        }
        sentAttachments.forEach(att => {
          if (att.url) {
            previewUrlRegistryRef.current.revokeIfUnused(att.url, u =>
              isPreviewUrlStillReferenced(u, sentAttachmentIds)
            );
          }
        });
      } else {
        const err = result.error || 'Gagal mengirim pesan.';
        if (currentTicketIdRef.current === sendTicketId) {
          setErrorMessage(err);
          setTimeout(() => {
            if (isMountedRef.current && currentTicketIdRef.current === sendTicketId) {
              setErrorMessage(null);
            }
          }, 4000);
        }
        toast.error(err, 'Gagal Mengirim');
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const counterpartId = isInstaller
    ? messages.find(m => m.senderId && m.senderId !== currentUser?.id)?.senderId
    : ticket.installerUid || ticket.installerId || ticket.assignedToUid;
  const counterpartPresence = counterpartId ? presenceByUserId[counterpartId] : undefined;
  const activeTypers = (typingByTicketId[ticket.id] || []).filter(
    t => t.isTyping && t.userId !== currentUser?.id && Date.parse(t.expiresAt) > Date.now()
  );

  return (
    <div className={`flex flex-col ${heightClass} bg-[#0B1326] overflow-hidden relative`}>
      <LiveChatHeader
        ticket={ticket}
        currentRole={currentUser.role}
        realtimeConnectionState={realtimeConnectionState}
        counterpartPresence={counterpartPresence}
        activeTypers={activeTypers}
        activeCategoryName={
          isSuperAdminOrDispatch
            ? undefined
            : hasValidCategory
            ? selectedCategory
            : ticket.chatCategory
        }
        activeCategoryColor={isSuperAdminOrDispatch ? undefined : currentCategoryObj?.color}
        showContextStrip={showContextSummary}
        onBack={onBack}
        onToggleDetail={() =>
          onOpenTicketDetail ? onOpenTicketDetail(ticket) : setShowContextSummary(prev => !prev)
        }
        onOpenWhatsApp={onOpenWhatsApp}
        onCollapse={onCollapse}
        compact
      />

      <LiveChatMessageStream
        ticket={ticket}
        currentUser={currentUser}
        messages={messages}
        streamRef={scrollContainerRef}
        messagesEndRef={messagesEndRef}
        onScroll={handleStreamScroll}
        hasOlderMessages={hasOlderMessages}
        isLoadingOlder={isLoadingOlder}
        onLoadOlder={handleLoadOlderMessages}
        showNewMessageJump={showNewMessageJump}
        onJumpToLatest={() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
          setShowNewMessageJump(false);
          isNearBottomRef.current = true;
        }}
        onZoomImage={setZoomImage}
        onRetryMessage={retryTicketMessage}
        activeTypers={activeTypers}
        isLoadingMessages={isLoadingMessages}
        messagesError={messagesLoadError}
        onRetryLoadMessages={() => setChatRetryNonce(n => n + 1)}
      />

      <LiveChatComposer
        ticket={ticket}
        userRole={currentUser.role}
        userArea={currentUser.area}
        userContractor={currentUser.contractor}
        inputText={inputText}
        onInputChange={handleInputTextChange}
        onSend={handleSendMessage}
        isSubmitting={isSubmitting}
        pendingAttachments={pendingAttachments}
        onFileSelect={handleFileSelect}
        onRemoveAttachment={handleRemovePendingAttachment}
        fileInputRef={fileInputRef}
        cameraInputRef={cameraInputRef}
        textareaRef={inputRef}
        selectedCategory={selectedCategory}
        activeCategories={activeCategories}
        onSelectCategory={handleSelectCategory}
        errorMessage={errorMessage}
        onDismissError={() => setErrorMessage(null)}
        categoryDropupTestId="ticket-livechat-category-dropup"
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
          woNumber={ticket.woNumber}
          technicianName={currentUser.name || 'Teknisi'}
          customerName={ticket.customerName}
          customerId={ticket.customerId || ticket.idCustomer || undefined}
          onConfirmPhoto={payload => {
            const file = dataUrlToJpegFile(payload.fileData, payload.fileName);
            attachChatFile(file);
          }}
        />
      )}

      {/* Fullscreen Lightbox / Zoom Modal */}
      <ResponsiveModal
        isOpen={Boolean(zoomImage)}
        onClose={() => setZoomImage(null)}
        size="xl"
        mobileVariant="fullscreen"
        zIndexClass="z-70"
        icon={<ImageIcon className="w-4 h-4" />}
        title="Preview Lampiran Foto LiveChat"
      >
        {zoomImage && (
          <div className="flex items-center justify-center min-h-[260px] bg-slate-950/90 rounded-xl p-2 sm:p-4">
            <img
              src={getSafePreviewUrl(zoomImage)}
              alt="Bukti Lapangan Zoom"
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[75dvh] object-contain rounded-xl shadow-2xl"
            />
          </div>
        )}
      </ResponsiveModal>
    </div>
  );
};
