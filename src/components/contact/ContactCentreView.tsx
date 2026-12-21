import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import { Ticket, ChatAttachment, ChatCategoryConfig } from '../../types';
import {
  Search,
  Image as ImageIcon,
  X,
  AlertCircle,
  CheckCircle2,
  Tag,
  Settings,
  Trash2,
  Edit2,
  PanelRightOpen,
  RefreshCw,
  FileText,
  SlidersHorizontal,
  Headphones,
  Copy,
  Check,
  Volume2,
  VolumeX,
  BellRing,
  ArrowLeft
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { useMoraJawsSound } from '../../context/SoundContext';
import { useAnimation } from '../../context/AnimationContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { formatIndonesianWODate } from '../../services/woDateFilterEngine';
import { ContactTicketDetailDrawer } from './ContactTicketDetailDrawer';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { formatChatWibTime } from '../chat/liveChatHelpers';
import { LiveChatHeader, LiveChatHeaderMenuItem } from '../chat/LiveChatHeader';
import { LiveChatMessageStream } from '../chat/LiveChatMessageStream';
import { LiveChatComposer } from '../chat/LiveChatComposer';
import {
  applyDraftAttachmentUpdateForTicket,
  createPreviewUrlRegistry,
  isOptimisticDraftMessage,
  isPreviewUrlStillReferencedInComposer,
  isTicketVisibleInContactCentreQueue,
  matchesContactCentreSearch,
  resolveDraftAfterTicketSend,
  toSafeMessageTimestampMs
} from '../chat/liveChatStateHelpers';

interface ContactCentreViewProps {
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onExitLiveChat?: () => void;
  initialTicketId?: string;
}

const formatWibTime = formatChatWibTime;

export const ContactCentreView: React.FC<ContactCentreViewProps> = ({
  onSelectTicket,
  onOpenWhatsApp,
  onExitLiveChat,
  initialTicketId
}) => {
  const { isCompactUI } = useResponsiveViewport();
  const {
    scopedTickets,
    tickets,
    currentUser,
    todayWIB,
    ticketMessages,
    totalLiveChatUnreadCount,
    sendTicketMessage,
    markTicketMessagesAsRead,
    getMessagesForTicket,
    refreshMessagesForTicket,
    getTicketUnreadCount,
    liveChatReconnectVersion,
    unreadSummaryError,
    refreshLiveChatUnreadSummary,
    chatCategories,
    addChatCategory,
    updateChatCategory,
    deleteChatCategory,
    toggleChatCategoryActive,
    setTicketChatCategory,
    refreshDatabaseData,
    realtimeConnectionState,
    presenceByUserId,
    typingByTicketId,
    retryTicketMessage,
    sendTypingIndicator,
    loadOlderTicketMessages,
    uploadChatAttachment
  } = useApp();
  const { isOnline } = useOfflineSync();
  const { toast } = useToast();
  const { triggerRefresh } = useAnimation();
  const {
    soundSettings,
    audioEngineState,
    unlockAudio,
    updateSoundSettings,
    previewSound
  } = useMoraJawsSound();

  const isLiveChatSoundOn =
    soundSettings.enabled &&
    !soundSettings.muteNormal &&
    (soundSettings.categories?.live_chat ?? true);

  const handleToggleLiveChatSound = async () => {
    await unlockAudio();
    if (!isLiveChatSoundOn) {
      await updateSoundSettings({
        enabled: true,
        muteNormal: false,
        categories: {
          ...soundSettings.categories,
          live_chat: true
        }
      });
      previewSound('live_chat');
    } else {
      await updateSoundSettings({
        categories: {
          ...soundSettings.categories,
          live_chat: false
        }
      });
    }
  };

  const handleUnlockLiveChatAudio = async () => {
    const state = await unlockAudio();
    if (state === 'running' || state === 'idle') {
      previewSound('live_chat');
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>(() =>
    !initialTicketId && totalLiveChatUnreadCount > 0 ? 'all_unread' : 'all'
  ); // 'all', 'all_unread', 'approval', 'field', or categoryId
  const [selectedTicketId, setSelectedTicketId] = useState<string>(initialTicketId || '');
  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFilterPopoverOpen, setIsFilterPopoverOpen] = useState(false);
  const [copiedWoId, setCopiedWoId] = useState<string | null>(null);

  // Full Chat Mode: Detail Drawer collapsed by default for maximum chat canvas
  const [isDetailDrawerOpen, setIsDetailDrawerOpen] = useState(false);
  // Mobile view switch between queue list & chat thread
  const [mobilePane, setMobilePane] = useState<'queue' | 'chat'>('queue');

  // Settings Modal State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ChatCategoryConfig | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#5145A6');
  const [newCatDesc, setNewCatDesc] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatStreamRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);
  const draftsByTicketRef = useRef<Map<string, { text: string; attachments: ChatAttachment[] }>>(new Map());
  const prevActiveTicketIdRef = useRef<string>('');
  const currentActiveTicketIdRef = useRef<string>('');
  const inputTextRef = useRef<string>(inputText);
  const pendingAttachmentsRef = useRef<ChatAttachment[]>(pendingAttachments);
  const isMountedRef = useRef<boolean>(true);
  const previewUrlRegistryRef = useRef(createPreviewUrlRegistry());
  const zoomImageRef = useRef<string | null>(zoomImage);
  const prevZoomImageRef = useRef<string | null>(zoomImage);
  const typingThrottleRef = useRef<number>(0);
  const typingIdleTimerRef = useRef<number | null>(null);
  const [showNewMessageJump, setShowNewMessageJump] = useState(false);
  const [hasOlderByTicket, setHasOlderByTicket] = useState<Record<string, boolean>>({});
  const nextCursorByTicketRef = useRef<
    Map<string, { nextCursor: string | null; nextCursorCreatedAt: string | null; nextCursorId: string | null }>
  >(new Map());
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [isLoadingActiveMessages, setIsLoadingActiveMessages] = useState(false);
  const [activeMessagesError, setActiveMessagesError] = useState<string | null>(null);
  const [chatRetryNonce, setChatRetryNonce] = useState(0);
  const activeFetchSeqRef = useRef<number>(0);

  const userRole = currentUser?.role || 'installer';
  const isLeader = userRole === 'leader';
  const isInstaller = userRole === 'installer';
  const isSuperAdminOrDispatch = userRole === 'super_admin' || userRole === 'dispatch';
  const canManageCategories = false;

  useEffect(() => {
    if (!isFilterPopoverOpen || typeof window === 'undefined') return;
    const handleOutside = (evt: MouseEvent | TouchEvent) => {
      const target = evt.target as Node | null;
      if (target && filterPopoverRef.current?.contains(target)) return;
      setIsFilterPopoverOpen(false);
    };
    const handleEsc = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') setIsFilterPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isFilterPopoverOpen]);

  // Sync initialTicketId if passed externally
  useEffect(() => {
    if (initialTicketId) {
      setSelectedTicketId(initialTicketId);
      setMobilePane('chat');
    }
  }, [initialTicketId]);

  // 1A. Available tickets for current user role - Strict RBAC scopedTickets + todayWIB / active chat / unread
  const availableTickets = useMemo(() => {
    return (scopedTickets || []).filter(t =>
      isTicketVisibleInContactCentreQueue({
        ticket: t,
        todayWIB,
        userRole,
        unreadCount: getTicketUnreadCount(t.id),
        cachedMessagesCount: getMessagesForTicket(t.id).length,
        initialTicketId,
        selectedTicketId
      })
    );
  }, [scopedTickets, todayWIB, userRole, getTicketUnreadCount, getMessagesForTicket, ticketMessages, initialTicketId, selectedTicketId]);

  // Unique active technicians count for left panel footer
  const activeTechnicianCount = useMemo(() => {
    const set = new Set<string>();
    availableTickets.forEach(t => {
      if (t.installerName && t.installerName.trim()) {
        set.add(t.installerName.trim().toLowerCase());
      }
    });
    return set.size;
  }, [availableTickets]);

  // Search filter across customer name, WO, ID, phone, technician, UID, and chat messages
  const searchFilteredTickets = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return availableTickets;

    return availableTickets.filter(t => matchesContactCentreSearch(t, getMessagesForTicket(t.id), q));
  }, [availableTickets, searchQuery, getMessagesForTicket, ticketMessages]);

  // Group tickets by Chat Category
  const groupedTickets = useMemo(() => {
    const activeCats = (chatCategories || []).filter(c => c.isActive !== false && (c as any).active !== false);
    const groups: {
      category: ChatCategoryConfig;
      tickets: Ticket[];
      unreadCount: number;
    }[] = [];

    activeCats.forEach(cat => {
      const catTickets = searchFilteredTickets.filter(t => {
        const tCat = (t.chatCategory || '').trim().toUpperCase();
        return tCat === cat.id.toUpperCase() || tCat === cat.name.toUpperCase();
      });
      const unreadTotal = catTickets.reduce((acc, t) => acc + getTicketUnreadCount(t.id), 0);
      groups.push({
        category: cat,
        tickets: catTickets,
        unreadCount: unreadTotal
      });
    });

    const activeCatKeys = new Set(activeCats.flatMap(c => [c.id.toUpperCase(), c.name.toUpperCase()]));
    const unclassifiedTickets = searchFilteredTickets.filter(t => {
      const tCat = (t.chatCategory || '').trim().toUpperCase();
      return !tCat || !activeCatKeys.has(tCat);
    });
    const unclassifiedUnread = unclassifiedTickets.reduce((acc, t) => acc + getTicketUnreadCount(t.id), 0);

    if (unclassifiedTickets.length > 0 || groups.length === 0) {
      groups.push({
        category: {
          id: 'UNCLASSIFIED',
          name: 'UNCLASSIFIED',
          description: 'Chat tanpa kategori yang ditentukan',
          color: '#64748B',
          order: 999,
          active: true,
          isActive: true,
          createdAt: '2026-01-01T00:00:00Z'
        },
        tickets: unclassifiedTickets,
        unreadCount: unclassifiedUnread
      });
    }

    return groups;
  }, [chatCategories, searchFilteredTickets, getTicketUnreadCount]);

  const allUnreadTickets = useMemo(() => {
    return searchFilteredTickets.filter(t => getTicketUnreadCount(t.id) > 0);
  }, [searchFilteredTickets, getTicketUnreadCount, ticketMessages]);

  const approvalTickets = useMemo(() => {
    return searchFilteredTickets.filter(t => t.approvalStatus === 'BUTUH APPROVAL');
  }, [searchFilteredTickets]);

  const fieldTickets = useMemo(() => {
    return searchFilteredTickets.filter(t => {
      const stage = String(t.statusWOInstaller || '').toUpperCase();
      return (
        stage.includes('PROGRESS') ||
        stage.includes('ON SITE') ||
        stage.includes('ON THE WAY') ||
        stage.includes('EN ROUTE') ||
        stage === 'ASSIGNED'
      );
    });
  }, [searchFilteredTickets]);

  // Sorted conversation list (unread/latest activity first)
  const conversationList = useMemo(() => {
    let base: Ticket[];
    if (activeCategoryFilter === 'all_unread') {
      base = allUnreadTickets;
    } else if (activeCategoryFilter === 'approval') {
      base = approvalTickets;
    } else if (activeCategoryFilter === 'field') {
      base = fieldTickets;
    } else if (activeCategoryFilter !== 'all') {
      const group = groupedTickets.find(g => g.category.id === activeCategoryFilter);
      base = group ? group.tickets : [];
    } else {
      base = searchFilteredTickets;
    }

    return [...base].sort((a, b) => {
      const unreadA = getTicketUnreadCount(a.id);
      const unreadB = getTicketUnreadCount(b.id);
      if (unreadA !== unreadB) return unreadB - unreadA;
      const timeA = toSafeMessageTimestampMs(a.lastMessageAt);
      const timeB = toSafeMessageTimestampMs(b.lastMessageAt);
      if (timeA !== timeB) return timeB - timeA;
      return String(a.woNumber || '').localeCompare(String(b.woNumber || ''));
    });
  }, [
    activeCategoryFilter,
    allUnreadTickets,
    approvalTickets,
    fieldTickets,
    groupedTickets,
    searchFilteredTickets,
    getTicketUnreadCount
  ]);

  // Auto-select first ticket if current selection is missing or invalid
  useEffect(() => {
    if (!selectedTicketId && conversationList.length > 0) {
      setSelectedTicketId(conversationList[0].id);
    } else if (
      selectedTicketId &&
      !availableTickets.some(t => t.id === selectedTicketId) &&
      conversationList.length > 0
    ) {
      setSelectedTicketId(conversationList[0].id);
    }
  }, [conversationList, selectedTicketId, availableTickets]);

  const activeTicket = useMemo(() => {
    return availableTickets.find(t => t.id === selectedTicketId) || conversationList[0] || null;
  }, [availableTickets, selectedTicketId, conversationList]);

  const activeMessages = useMemo(() => {
    if (!activeTicket) return [];
    return getMessagesForTicket(activeTicket.id);
  }, [activeTicket, getMessagesForTicket, ticketMessages]);

  currentActiveTicketIdRef.current = activeTicket?.id || '';
  inputTextRef.current = inputText;
  pendingAttachmentsRef.current = pendingAttachments;

  zoomImageRef.current = zoomImage;

  const isPreviewUrlStillReferenced = useCallback((url: string, excludeAttachmentIds?: Set<string>): boolean => {
    return isPreviewUrlStillReferencedInComposer({
      url,
      pendingAttachments: pendingAttachmentsRef.current,
      draftsByTicket: draftsByTicketRef.current,
      activeLightboxUrl: zoomImageRef.current,
      excludeAttachmentIds
    });
  }, []);

  const applyDraftAttachmentUpdate = useCallback(
    (targetTicketId: string, updater: (list: ChatAttachment[]) => ChatAttachment[]) => {
      if (!isMountedRef.current) return;
      const result = applyDraftAttachmentUpdateForTicket({
        targetTicketId,
        currentTicketId: currentActiveTicketIdRef.current,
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
    },
    []
  );

  useEffect(() => {
    const prevUrl = prevZoomImageRef.current;
    prevZoomImageRef.current = zoomImage;
    if (prevUrl && prevUrl !== zoomImage) {
      previewUrlRegistryRef.current.revokeIfUnused(prevUrl, u => isPreviewUrlStillReferenced(u));
    }
  }, [zoomImage, isPreviewUrlStillReferenced]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      previewUrlRegistryRef.current.revokeAll();
    };
  }, []);

  // Fresh authoritative fetch when active conversation changes or SSE reconnects (with AbortController + request sequence guard)
  useEffect(() => {
    const targetId = activeTicket?.id;
    if (!targetId) {
      setIsLoadingActiveMessages(false);
      setActiveMessagesError(null);
      return;
    }

    const controller = new AbortController();
    const seq = ++activeFetchSeqRef.current;
    setIsLoadingActiveMessages(true);
    setActiveMessagesError(null);

    void refreshMessagesForTicket(targetId, { signal: controller.signal }).then(res => {
      if (controller.signal.aborted || seq !== activeFetchSeqRef.current) return;
      setIsLoadingActiveMessages(false);
      if (res.aborted) return;
      if (res.ok === false) {
        setActiveMessagesError(res.error || 'Gagal memuat percakapan dari server.');
      } else {
        setActiveMessagesError(null);
        if (res.hasMore && (res.nextCursor || (res.nextCursorCreatedAt && res.nextCursorId))) {
          setHasOlderByTicket(prev => ({ ...prev, [targetId]: true }));
          nextCursorByTicketRef.current.set(targetId, {
            nextCursor: res.nextCursor || null,
            nextCursorCreatedAt: res.nextCursorCreatedAt || null,
            nextCursorId: res.nextCursorId || null
          });
        } else if (res.isComplete || res.hasMore === false) {
          setHasOlderByTicket(prev => ({ ...prev, [targetId]: false }));
          nextCursorByTicketRef.current.delete(targetId);
        }
      }
    });

    return () => {
      controller.abort();
    };
  }, [activeTicket?.id, liveChatReconnectVersion, chatRetryNonce, refreshMessagesForTicket]);

  // Universal category selection state (shared across Installer required & Dispatch/Superadmin optional)
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  useEffect(() => {
    if (!activeTicket) {
      setSelectedCategory('');
      return;
    }
    const existing = activeTicket.chatCategory?.trim();
    if (existing && existing.toUpperCase() !== 'UNCLASSIFIED') {
      setSelectedCategory(existing);
    } else {
      setSelectedCategory('');
    }
  }, [activeTicket?.id, activeTicket?.chatCategory]);

  const activeCategories = useMemo(() => {
    const seen = new Set<string>();
    return (chatCategories || []).filter(c => {
      if (c.isActive === false || (c as any).active === false) return false;
      const upper = String(c.name || '').trim().toUpperCase();
      if (!upper || upper === 'UNCLASSIFIED' || seen.has(upper)) return false;
      seen.add(upper);
      return true;
    });
  }, [chatCategories]);

  // Preserve & restore per-ticket unsent draft + reset scroll state when switching tickets
  useEffect(() => {
    const nextId = activeTicket?.id || '';
    const prevId = prevActiveTicketIdRef.current;
    if (prevId && prevId !== nextId) {
      draftsByTicketRef.current.set(prevId, {
        text: inputTextRef.current,
        attachments: pendingAttachmentsRef.current
      });
      const restored = nextId ? draftsByTicketRef.current.get(nextId) : undefined;
      setInputText(restored?.text || '');
      setPendingAttachments(restored?.attachments || []);
      setShowNewMessageJump(false);
      isNearBottomRef.current = true;
      prevMsgCountRef.current = 0;
    }
    prevActiveTicketIdRef.current = nextId;
  }, [activeTicket?.id]);

  useEffect(() => {
    if (activeTicket?.id) {
      draftsByTicketRef.current.set(activeTicket.id, { text: inputText, attachments: pendingAttachments });
    }
  }, [activeTicket?.id, inputText, pendingAttachments]);

  // Auto mark read ONLY when conversation is genuinely visible to user
  // (desktop pane or mobile chat pane open, AND browser tab visible)
  useEffect(() => {
    const tryMarkRead = () => {
      if (!activeTicket) return;
      if (isCompactUI && mobilePane !== 'chat') return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (getTicketUnreadCount(activeTicket.id) > 0) {
        markTicketMessagesAsRead(activeTicket.id);
      }
    };

    tryMarkRead();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        tryMarkRead();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [activeTicket?.id, activeMessages.length, isCompactUI, mobilePane, getTicketUnreadCount, markTicketMessagesAsRead]);

  const handleChatStreamScroll = () => {
    const el = chatStreamRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) setShowNewMessageJump(false);
  };

  // Smart auto scroll to latest message only when near bottom or sending own message
  useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    prevMsgCountRef.current = activeMessages.length;
    const lastMsg = activeMessages[activeMessages.length - 1];
    const lastIsMine = Boolean(lastMsg && currentUser?.id && lastMsg.senderId === currentUser.id);
    if (isNearBottomRef.current || lastIsMine || prevCount === 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: prevCount === 0 ? 'auto' : 'smooth' });
      setShowNewMessageJump(false);
    } else if (activeMessages.length > prevCount) {
      setShowNewMessageJump(true);
    }
  }, [activeMessages.length, activeTicket?.id, currentUser?.id]);

  useEffect(() => {
    return () => {
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      if (activeTicket?.id) sendTypingIndicator(activeTicket.id, false).catch(() => {});
    };
  }, [activeTicket?.id, sendTypingIndicator]);

  const handleLoadOlderMessages = async () => {
    if (!activeTicket || isLoadingOlder) return;
    if (hasOlderByTicket[activeTicket.id] === false) return;
    const el = chatStreamRef.current;
    const prevHeight = el?.scrollHeight || 0;
    const prevTop = el?.scrollTop || 0;
    const persisted = activeMessages.filter(m => m && !isOptimisticDraftMessage(m));
    const oldestPersisted = persisted.reduce<typeof activeMessages[number] | undefined>((oldest, cur) => {
      if (!oldest) return cur;
      const diff = toSafeMessageTimestampMs(cur.timestamp) - toSafeMessageTimestampMs(oldest.timestamp);
      if (diff !== 0) return diff < 0 ? cur : oldest;
      return String(cur.id || '') < String(oldest.id || '') ? cur : oldest;
    }, undefined);
    const storedCursor = nextCursorByTicketRef.current.get(activeTicket.id) || null;
    const beforeCursor =
      storedCursor?.nextCursor || storedCursor?.nextCursorCreatedAt || oldestPersisted?.timestamp;
    const beforeId = storedCursor?.nextCursor
      ? undefined
      : storedCursor?.nextCursorId || oldestPersisted?.id;
    setIsLoadingOlder(true);
    try {
      const res = await loadOlderTicketMessages(activeTicket.id, beforeCursor, 50, beforeId);
      setHasOlderByTicket(prev => ({ ...prev, [activeTicket.id]: res.hasMore }));
      if (res.hasMore && (res.nextCursor || (res.nextCursorCreatedAt && res.nextCursorId))) {
        nextCursorByTicketRef.current.set(activeTicket.id, {
          nextCursor: res.nextCursor || null,
          nextCursorCreatedAt: res.nextCursorCreatedAt || null,
          nextCursorId: res.nextCursorId || null
        });
      } else {
        nextCursorByTicketRef.current.delete(activeTicket.id);
      }
      if (el && res.messages.length > 0) {
        window.requestAnimationFrame(() => {
          el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
        });
      }
    } finally {
      setIsLoadingOlder(false);
    }
  };

  // Keyboard shortcut Shift + D to toggle Ticket Detail Drawer (safely ignored inside text inputs)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!activeTicket) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setIsDetailDrawerOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTicket]);

  const handleRefreshQueue = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await triggerRefresh(
        async () => {
          await refreshDatabaseData();
          await refreshLiveChatUnreadSummary({ force: true });
          if (activeTicket?.id) {
            setChatRetryNonce(n => n + 1);
          }
        },
        'Refreshing LiveChat...',
        'Menyinkronkan antrean percakapan dan status pesan',
        { mode: 'banner' }
      );
      toast.success('Antrean LiveChat disinkronkan dengan server.');
    } catch {
      toast.error('Gagal menyegarkan data LiveChat.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !activeTicket) return;

    const targetTicketId = activeTicket.id;
    Array.from(files).forEach(file => {
      const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
      if (!validTypes.includes(file.type)) {
        toast.error('Format lampiran harus JPG, PNG, atau WebP.', 'Format Ditolak');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast.error(`Ukuran file "${file.name}" melebihi batas 5MB.`, 'Ukuran File Terlalu Besar');
        return;
      }

      const tempId = 'att-up-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      const localPreviewUrl = URL.createObjectURL(file);
      previewUrlRegistryRef.current.track(localPreviewUrl);
      applyDraftAttachmentUpdate(targetTicketId, prev => [
        ...prev,
        {
          id: tempId,
          type: 'image',
          url: localPreviewUrl,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type,
          uploadStatus: 'uploading'
        }
      ]);

      uploadChatAttachment(targetTicketId, file)
        .then(res => {
          if (!isMountedRef.current) {
            previewUrlRegistryRef.current.revoke(localPreviewUrl);
            return;
          }
          if (res.success && res.attachment) {
            applyDraftAttachmentUpdate(targetTicketId, prev => {
              if (!prev.some(att => att.id === tempId)) return prev;
              return prev.map(att => (att.id === tempId ? { ...res.attachment!, uploadStatus: 'uploaded' } : att));
            });
            if (res.attachment.url !== localPreviewUrl) {
              const excludeIds = new Set([tempId]);
              previewUrlRegistryRef.current.revokeIfUnused(localPreviewUrl, u =>
                isPreviewUrlStillReferenced(u, excludeIds)
              );
            }
            toast.info(`Foto "${file.name}" terunggah & siap dikirim.`, 'Foto Siap');
          } else {
            applyDraftAttachmentUpdate(targetTicketId, prev =>
              prev.map(att => (att.id === tempId ? { ...att, uploadStatus: 'failed', error: res.error } : att))
            );
            toast.error(res.error || `Gagal mengunggah "${file.name}".`, 'Upload Gagal');
          }
        })
        .catch(() => {
          if (!isMountedRef.current) return;
          applyDraftAttachmentUpdate(targetTicketId, prev =>
            prev.map(att => (att.id === tempId ? { ...att, uploadStatus: 'failed', error: 'Koneksi gagal' } : att))
          );
          toast.error(`Gagal mengunggah "${file.name}".`, 'Upload Gagal');
        });
    });

    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleRemovePendingAttachment = useCallback(
    (id: string) => {
      const targetTicketId = currentActiveTicketIdRef.current;
      const removed = pendingAttachmentsRef.current.find(a => a.id === id);
      applyDraftAttachmentUpdate(targetTicketId, prev => prev.filter(a => a.id !== id));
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
    },
    [applyDraftAttachmentUpdate, isPreviewUrlStillReferenced]
  );

  const hasUploadingAttachment = pendingAttachments.some(att => att.uploadStatus === 'uploading');
  const readyAttachments = pendingAttachments.filter(att => att.uploadStatus !== 'failed');

  const handleComposerChange = (val: string) => {
    setInputText(val);
    if (!activeTicket || isLeader) return;
    const now = Date.now();
    if (val.trim()) {
      if (now - typingThrottleRef.current > 2000) {
        typingThrottleRef.current = now;
        sendTypingIndicator(activeTicket.id, true).catch(() => {});
      }
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = window.setTimeout(() => {
        sendTypingIndicator(activeTicket.id, false).catch(() => {});
      }, 3200);
    } else {
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      sendTypingIndicator(activeTicket.id, false).catch(() => {});
    }
  };

  const handleSendMessage = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (!activeTicket || isSubmitting || hasUploadingAttachment) return;

      if (isLeader) {
        toast.error(
          'Akses Ditolak: Role Leader hanya berfungsi sebagai pemantauan percakapan (Read-Only).',
          'Akses Dibatasi'
        );
        return;
      }

      const hasValidSelectedCategory = Boolean(
        selectedCategory &&
          selectedCategory.trim() &&
          selectedCategory.trim().toUpperCase() !== 'UNCLASSIFIED'
      );

      if (isInstaller && !hasValidSelectedCategory) {
        const msg = 'Pilih kategori chat terlebih dahulu (mis. PROGRESS) sebelum mengirim pesan.';
        setErrorMessage(msg);
        toast.error(msg, 'Kategori Wajib Dipilih');
        return;
      }

      if (!inputText.trim() && readyAttachments.length === 0) return;

      const sendTicketId = activeTicket.id;
      const sentText = inputText.trim();
      const sentAttachments = readyAttachments;
      const sentAttachmentIds = new Set(sentAttachments.map(a => a.id));

      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      sendTypingIndicator(sendTicketId, false).catch(() => {});

      setIsSubmitting(true);
      try {
        const chosenCategory = hasValidSelectedCategory ? selectedCategory.trim() : undefined;

        const res = await sendTicketMessage(sendTicketId, sentText, sentAttachments, chosenCategory);

        if (res.success) {
          const draftResult = resolveDraftAfterTicketSend({
            sendTicketId,
            currentTicketId: currentActiveTicketIdRef.current,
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
          if (currentActiveTicketIdRef.current === sendTicketId) {
            setErrorMessage(res.error || 'Gagal mengirim pesan.');
          }
          toast.error(res.error || 'Gagal mengirim pesan.', 'Error');
        }
      } finally {
        if (isMountedRef.current) {
          setIsSubmitting(false);
        }
      }
    },
    [
      activeTicket,
      isSubmitting,
      hasUploadingAttachment,
      isLeader,
      isInstaller,
      selectedCategory,
      inputText,
      readyAttachments,
      sendTicketMessage,
      sendTypingIndicator,
      toast,
      isPreviewUrlStillReferenced
    ]
  );

  const handleCategoryChangeForActiveTicket = async (categoryName: string) => {
    if (!activeTicket || isLeader) return;
    setSelectedCategory(categoryName);
    setErrorMessage(null);
    if (categoryName) {
      const ok = await setTicketChatCategory(activeTicket.id, categoryName);
      if (ok) {
        toast.success(`Kategori chat diperbarui menjadi "${categoryName}".`, 'Kategori Diperbarui');
      }
    } else {
      toast.info('Tag kategori pesan dikosongkan (Umum).');
    }
  };

  const handleCopyWoSummary = async () => {
    if (!activeTicket) return;
    const text = `${activeTicket.woNumber} | ${activeTicket.customerName} (ID: ${
      activeTicket.idCustomer || activeTicket.customerId || '-'
    }) | FAT: ${activeTicket.fatCode || '-'} | Teknisi: ${activeTicket.installerName || '-'}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWoId(activeTicket.id);
      toast.success(`Ringkasan ${activeTicket.woNumber} disalin.`, 'Disalin');
      setTimeout(() => setCopiedWoId(null), 1800);
    } catch {
      toast.error('Gagal menyalin ringkasan WO.');
    }
  };

  const isStreamLive = isOnline && realtimeConnectionState === 'connected';
  const formattedTodayLabel = formatIndonesianWODate(todayWIB);

  const activeTicketTypers = activeTicket
    ? (typingByTicketId[activeTicket.id] || []).filter(
        tp => tp.isTyping && tp.userId !== currentUser?.id && Date.parse(tp.expiresAt) > Date.now()
      )
    : [];
  const activeCounterpartId = activeTicket
    ? isInstaller
      ? activeMessages.find(m => m.senderId && m.senderId !== currentUser?.id)?.senderId
      : activeTicket.installerUid || activeTicket.installerId || activeTicket.assignedToUid
    : undefined;
  const activeCounterpartPresence = activeCounterpartId ? presenceByUserId[activeCounterpartId] : undefined;

  const renderQueueCard = (t: Ticket) => {
    const isSelected = t.id === activeTicket?.id;
    const unread = getTicketUnreadCount(t.id);
    const msgs = getMessagesForTicket(t.id);
    const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
    const queueTypers = (typingByTicketId[t.id] || []).filter(
      tp => tp.isTyping && tp.userId !== currentUser?.id && Date.parse(tp.expiresAt) > Date.now()
    );
    const queuePeerId = isInstaller
      ? msgs.find(m => m.senderId && m.senderId !== currentUser?.id)?.senderId
      : t.installerUid || t.installerId || t.assignedToUid;
    const queuePeerOnline = queuePeerId ? presenceByUserId[queuePeerId]?.status === 'online' : false;
    const catConfig = (chatCategories || []).find(
      c =>
        c.name.toUpperCase() === (t.chatCategory || '').toUpperCase() ||
        c.id.toUpperCase() === (t.chatCategory || '').toUpperCase()
    );
    const categoryLabel = isSuperAdminOrDispatch
      ? ''
      : catConfig?.name || (t.chatCategory && t.chatCategory.toUpperCase() !== 'UNCLASSIFIED' ? t.chatCategory : '');
    const lastTime = lastMsg?.timestamp || t.lastMessageAt;
    const isUrgent =
      (t.ticketCategory || '').toUpperCase().includes('SAMEDAY') ||
      (t.ticketCategory || '').toUpperCase().includes('EXPRESS') ||
      (t.appointmentType || '').toUpperCase().includes('SAMEDAY');
    const isB2B =
      (t.ticketCategory || '').toUpperCase().includes('B2B') ||
      (t.serviceType || '').toUpperCase().includes('B2B') ||
      (t.customerName || '').toUpperCase().startsWith('PT ');

    const approvalBadgeText =
      t.approvalStatus === 'BUTUH APPROVAL'
        ? 'BUTUH ACC'
        : t.approvalStatus === 'REVISI'
        ? 'REVISI'
        : null;

    return (
      <button
        key={t.id}
        type="button"
        onClick={() => {
          setSelectedTicketId(t.id);
          setMobilePane('chat');
        }}
        className={`relative w-full text-left p-3.5 rounded-2xl transition-all duration-150 cursor-pointer border ${
          isSelected
            ? 'bg-gradient-to-br from-[var(--theme-primary-softer)] via-white to-[var(--theme-secondary-soft)] dark:from-[#241145] dark:via-[#241145] dark:to-[#241145] dark:bg-[#241145] border-[var(--theme-primary)]/50 dark:border-[#A380FE]/60 shadow-[0_3px_0_var(--theme-border),0_8px_16px_-6px_rgba(var(--theme-primary-deep-rgb),0.14)] dark:shadow-[0_3px_0_#130826]'
            : 'bg-white dark:bg-[#1E1238] border-[var(--theme-border)] dark:border-[#3B1D78] hover:bg-[var(--theme-bg)] dark:hover:bg-[#27104A]/80'
        }`}
      >
        {isSelected && (
          <span
            aria-hidden="true"
            className="absolute left-1.5 top-3 bottom-3 w-1 rounded-full bg-[var(--theme-primary)] dark:bg-[#D8B4FE]"
          />
        )}
        <div className={`${isSelected ? 'pl-3' : ''} flex flex-col gap-1`}>
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[11px] font-mono font-bold tracking-wider truncate tabular-nums ${
                isSelected ? 'text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]' : 'text-[var(--theme-text-muted)] dark:text-[#C5B3DF]'
              }`}
            >
              {t.woNumber}
            </span>
            <span className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#A493C2] shrink-0 tabular-nums">
              {lastTime ? formatWibTime(lastTime) : t.slotTime || '-'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display text-[13.5px] font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
              {t.customerName}
            </h4>
            <div className="flex items-center gap-1.5 shrink-0">
              {isUrgent && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-extrabold uppercase tracking-wider">
                  EXPRESS
                </span>
              )}
              {!isUrgent && isB2B && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] text-[9.5px] font-bold">
                  B2B
                </span>
              )}
              {unread > 0 ? (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--theme-primary)] dark:bg-[#7135B5] text-white font-mono text-[10px] font-bold flex items-center justify-center shadow-xs tabular-nums">
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : (
                <span className="w-2 h-2 rounded-full bg-[#CBD7E6] dark:bg-[#4B386B]" />
              )}
            </div>
          </div>

          <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] truncate">
            {queueTypers.length > 0 ? (
              <span className="italic font-semibold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                {queueTypers[0].userName} sedang mengetik...
              </span>
            ) : lastMsg ? (
              <>
                <span className={`font-semibold ${isSelected ? 'text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]' : 'text-[var(--theme-text-primary)] dark:text-white'}`}>
                  {lastMsg.senderName?.split(' ')[0]}:
                </span>{' '}
                {lastMsg.text || (lastMsg.attachments?.length ? `[${lastMsg.attachments.length} Foto Bukti]` : '')}
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 font-semibold text-[#16A36A] dark:text-emerald-400">
                  {queuePeerOnline && <span className="w-1.5 h-1.5 rounded-full bg-[#16A36A]" />}
                  {t.installerName || 'Teknisi'}:
                </span>{' '}
                {t.lastMessageSnippet || 'Channel siap koordinasi lapangan'}
              </>
            )}
          </p>

          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            {t.slotTime && (
              <span className="px-1.5 py-0.5 rounded bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] text-[10px] font-medium tracking-wide truncate max-w-[110px]">
                {t.slotTime}
              </span>
            )}
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                isSelected
                  ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#35105E] dark:text-[#D8B4FE]'
                  : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] dark:bg-[#27104A] dark:text-[#C5B3DF]'
              }`}
            >
              {t.statusWOInstaller || 'ASSIGNED'}
            </span>
            {approvalBadgeText && (
              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-200 text-[10px] font-bold uppercase">
                {approvalBadgeText}
              </span>
            )}
            {categoryLabel && (
              <span
                className="font-mono text-[10px] font-bold truncate"
                style={{ color: catConfig?.color || '#5145A6' }}
              >
                #{categoryLabel}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="flex flex-col w-full h-full min-h-0 flex-1 overflow-hidden bg-[var(--theme-bg)] dark:bg-[#140827]">
      {/* Main Fullscreen Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative bg-[var(--theme-bg)] dark:bg-[#140827]">
        {/* LEFT PANEL: Live Feeds Queue Strip */}
        <aside
          className={`${
            isCompactUI
              ? mobilePane === 'queue'
                ? 'flex w-full'
                : 'hidden'
              : 'flex w-72 lg:w-80 xl:w-96'
          } flex-shrink-0 flex-col bg-white dark:bg-[#160D29] shadow-sm z-10 min-h-0 overflow-hidden border-r border-[var(--theme-border)] dark:border-[#35105E]`}
        >
          {/* Panel Header: Search, Live Counts & Filter Chips */}
          <div className="p-3 bg-white dark:bg-[#160D29] flex flex-col gap-2.5 border-b border-[var(--theme-border)] dark:border-[#35105E] shrink-0 relative">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {onExitLiveChat && (
                  <button
                    type="button"
                    onClick={onExitLiveChat}
                    className="w-9 h-9 rounded-xl btn-3d-icon flex items-center justify-center shrink-0 cursor-pointer"
                    title="Kembali dari LiveChat"
                    aria-label="Kembali dari LiveChat"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 shadow-xs ${
                    isStreamLive ? 'bg-[#16A36A]' : 'bg-amber-500'
                  }`}
                  title={isStreamLive ? 'Koneksi Live Terhubung' : 'Mode Lokal / Offline'}
                />
                <span className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                  Live Feeds
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-[#27104A] text-[#2E7D8B] dark:text-[#D8B4FE] text-[11px] font-bold tabular-nums shrink-0 border border-[var(--theme-primary-border)] dark:border-[#5B35B1]">
                  {availableTickets.length} Aktif
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {audioEngineState === 'suspended' && isLiveChatSoundOn && (
                  <button
                    type="button"
                    onClick={() => void handleUnlockLiveChatAudio()}
                    className="h-10 px-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 flex items-center gap-1.5 text-[11px] font-bold cursor-pointer hover:bg-amber-100 dark:hover:bg-amber-900/70 transition-colors shrink-0"
                    title="Browser menahan audio otomatis. Klik untuk mengaktifkan suara Live Chat."
                    aria-label="Aktifkan Suara Live Chat"
                  >
                    <BellRing className="w-3.5 h-3.5 animate-pulse" />
                    <span className="hidden sm:inline">Aktifkan Suara</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleToggleLiveChatSound()}
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                    isLiveChatSoundOn
                      ? 'bg-[var(--theme-primary-soft)] dark:bg-[#27104A] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] border-[var(--theme-primary)]/40 dark:border-[#7135B5]/40'
                      : 'btn-3d-icon text-[var(--theme-text-muted)] dark:text-[#A493C2]'
                  }`}
                  title={
                    isLiveChatSoundOn
                      ? 'Suara Live Chat Aktif (Klik untuk senyapkan)'
                      : 'Suara Live Chat Senyap (Klik untuk aktifkan & tes suara)'
                  }
                  aria-label={isLiveChatSoundOn ? 'Senyapkan Suara Live Chat' : 'Aktifkan Suara Live Chat'}
                >
                  {isLiveChatSoundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                {!isSuperAdminOrDispatch && (
                  <div ref={filterPopoverRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setIsFilterPopoverOpen(prev => !prev)}
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                        isFilterPopoverOpen || !['all', 'all_unread', 'approval', 'field'].includes(activeCategoryFilter)
                          ? 'bg-[var(--theme-primary-soft)] dark:bg-[#27104A] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] border-[var(--theme-primary)]/50 dark:border-[#7135B5]/50'
                          : 'btn-3d-icon'
                      }`}
                      title="Filter Lanjutan & Kategori Chat"
                      aria-label="Filter Lanjutan"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                    </button>

                    {/* Category Popover Menu */}
                    {isFilterPopoverOpen && (
                      <div className="card-3d-lavender absolute right-0 top-12 z-30 w-64 rounded-xl p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between px-1 pb-1 border-b border-[var(--theme-border)] dark:border-[#35105E]">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
                            Topik Operasional
                          </span>
                          {canManageCategories && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsFilterPopoverOpen(false);
                                setIsSettingsOpen(true);
                              }}
                              className="text-[11px] font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <Settings className="w-3 h-3" />
                              <span>Kelola Tag</span>
                            </button>
                          )}
                        </div>
                        <div className="max-h-48 overflow-y-auto space-y-1">
                          {groupedTickets.map(g => {
                            const isCatSelected = activeCategoryFilter === g.category.id;
                            return (
                              <button
                                key={g.category.id}
                                type="button"
                                onClick={() => {
                                  setActiveCategoryFilter(isCatSelected ? 'all' : g.category.id);
                                  setIsFilterPopoverOpen(false);
                                }}
                                className={`w-full flex items-center justify-between px-2.5 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  isCatSelected
                                    ? 'bg-[var(--theme-primary)] dark:bg-[#58149C] text-white'
                                    : 'text-[var(--theme-text-primary)] dark:text-[#E8DDFF] hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#27104A]'
                                }`}
                              >
                                <span className="truncate">#{g.category.name}</span>
                                <span className="font-mono text-[11px] opacity-80 tabular-nums">
                                  {g.tickets.length}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Search Well */}
            <div className="relative w-full flex items-center">
              <Search className="w-4 h-4 text-[var(--theme-text-muted)] dark:text-[#A493C2] absolute left-3.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Cari WO, ID Pelanggan, Teknisi..."
                className="tactile-debossed-input w-full min-h-[44px] pl-10 pr-9 py-2 bg-[var(--theme-bg)] dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#4B386B] rounded-xl text-xs text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] focus:bg-white dark:focus:bg-[#160D29] transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 p-1 text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Horizontal Filter Segment Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 no-scrollbar">
              <button
                type="button"
                onClick={() => setActiveCategoryFilter('all')}
                className={`px-3 min-h-[38px] rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer tabular-nums transition-all shrink-0 ${
                  activeCategoryFilter === 'all'
                    ? 'tactile-chip-active'
                    : 'tactile-chip text-[var(--theme-text-secondary)]'
                }`}
              >
                Semua ({searchFilteredTickets.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveCategoryFilter('all_unread')}
                className={`px-3 min-h-[38px] rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer tabular-nums transition-all shrink-0 ${
                  activeCategoryFilter === 'all_unread'
                    ? 'tactile-chip-active'
                    : 'tactile-chip text-[var(--theme-text-secondary)]'
                }`}
              >
                Unread ({allUnreadTickets.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveCategoryFilter('approval')}
                className={`px-3 min-h-[38px] rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer tabular-nums transition-all shrink-0 ${
                  activeCategoryFilter === 'approval'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800/60'
                }`}
              >
                Approval ({approvalTickets.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveCategoryFilter('field')}
                className={`px-3 min-h-[38px] rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer tabular-nums transition-all shrink-0 ${
                  activeCategoryFilter === 'field'
                    ? 'tactile-chip-active'
                    : 'tactile-chip text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]'
                }`}
              >
                Lapangan ({fieldTickets.length})
              </button>
            </div>
          </div>

          {/* Unread Summary Error Notice (never silently resets unread to 0) */}
          {unreadSummaryError && (
            <div className="mx-2.5 mt-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/70 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-100">
              <span className="truncate font-medium">{unreadSummaryError}</span>
              <button
                type="button"
                onClick={() => void refreshLiveChatUnreadSummary({ force: true })}
                className="font-bold underline shrink-0 cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Scrollable Ticket List */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 space-y-2.5 bg-[var(--theme-bg)] dark:bg-[#140827]">
            {conversationList.length === 0 ? (
              <div className="p-7 text-center text-xs text-[var(--theme-text-muted)] dark:text-[#C5B3DF] space-y-2.5">
                {activeCategoryFilter === 'all_unread' ? (
                  <>
                    <CheckCircle2 className="w-8 h-8 text-[#16A36A] mx-auto" />
                    <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                      Semua Pesan Baru Telah Dibaca
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      Tidak ada WO dengan chat masuk belum dibaca. Riwayat chat tetap tersimpan pada tab Semua & Detail Tiket.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveCategoryFilter('all')}
                      className="btn-3d-primary px-4 min-h-[40px] rounded-xl text-[11px] font-bold cursor-pointer"
                    >
                      Lihat Semua ({searchFilteredTickets.length})
                    </button>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-7 h-7 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] mx-auto" />
                    <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                      Tidak Ada Tiket di Antrean
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      {searchQuery
                        ? 'Tidak ada Work Order yang cocok dengan kata kunci pencarian Anda.'
                        : 'Belum ada Work Order sesuai filter yang aktif untuk hari ini.'}
                    </p>
                    {activeCategoryFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setActiveCategoryFilter('all')}
                        className="btn-3d-lilac px-4 min-h-[40px] rounded-xl text-[11px] font-bold cursor-pointer"
                      >
                        Reset Filter
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : (
              conversationList.map(t => renderQueueCard(t))
            )}
          </div>

          {/* Quick Operator Footprint */}
          <div className="px-3.5 py-2.5 bg-white dark:bg-[#160D29] border-t border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between text-[11px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF] shrink-0 gap-2">
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <Headphones className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] shrink-0" />
              <span className="truncate font-medium">
                {currentUser?.role === 'installer' ? 'Teknisi' : currentUser?.role === 'leader' ? 'Korlap' : 'Dispatcher'}:{' '}
                <strong className="text-[var(--theme-text-primary)] dark:text-white">{currentUser?.name || '-'}</strong>
              </span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2] uppercase">
                {currentUser?.area || activeTicket?.area || `${activeTechnicianCount} TECH`}
              </span>
              <button
                type="button"
                onClick={handleRefreshQueue}
                disabled={isRefreshing}
                className="btn-3d-icon w-8 h-8 !text-[var(--theme-primary-deep)] dark:!text-[#D8B4FE] font-bold cursor-pointer disabled:opacity-50"
                title="Sinkronkan antrean chat"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </aside>

        {/* CENTER/MAIN: SHARED MODERN LIVECHAT CONVERSATION WORKSPACE */}
        <section
          className={`${
            isCompactUI && mobilePane === 'queue' ? 'hidden' : 'flex'
          } flex-1 flex-col h-full bg-[#0B1326] min-w-0 relative overflow-hidden`}
        >
          {activeTicket ? (
            (() => {
              const activeCategoryObj = (chatCategories || []).find(
                c =>
                  c.name.toUpperCase() === String(selectedCategory || activeTicket.chatCategory || '').toUpperCase() ||
                  c.id.toUpperCase() === String(selectedCategory || activeTicket.chatCategory || '').toUpperCase()
              );

              const moreMenuItems: LiveChatHeaderMenuItem[] = [
                {
                  id: 'toggle-drawer',
                  label: isDetailDrawerOpen ? 'Tutup Ringkasan WO' : 'Buka Ringkasan WO',
                  icon: <PanelRightOpen className="w-3.5 h-3.5" />,
                  onClick: () => setIsDetailDrawerOpen(prev => !prev)
                },
                ...(onSelectTicket
                  ? [
                      {
                        id: 'open-report',
                        label: 'Buka Tab Laporan Teknisi',
                        icon: <FileText className="w-3.5 h-3.5" />,
                        onClick: () => onSelectTicket(activeTicket, 'report')
                      }
                    ]
                  : []),
                {
                  id: 'copy-wo',
                  label: copiedWoId === activeTicket.id ? 'Ringkasan Disalin' : 'Salin Ringkasan WO',
                  icon:
                    copiedWoId === activeTicket.id ? (
                      <Check className="w-3.5 h-3.5 text-[#16A36A]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    ),
                  onClick: handleCopyWoSummary
                },
                ...(canManageCategories
                  ? [
                      {
                        id: 'manage-cat',
                        label: 'Kelola Kategori Chat',
                        icon: <Settings className="w-3.5 h-3.5" />,
                        onClick: () => setIsSettingsOpen(true)
                      }
                    ]
                  : []),
                {
                  id: 'refresh-chat',
                  label: 'Sinkronkan LiveChat',
                  icon: <RefreshCw className="w-3.5 h-3.5" />,
                  onClick: handleRefreshQueue
                }
              ];

              return (
                <>
                  <LiveChatHeader
                    ticket={activeTicket}
                    currentRole={userRole}
                    realtimeConnectionState={realtimeConnectionState}
                    isOnline={isOnline}
                    counterpartPresence={activeCounterpartPresence}
                    activeTypers={activeTicketTypers}
                    activeCategoryName={
                      isSuperAdminOrDispatch
                        ? undefined
                        : selectedCategory && selectedCategory.toUpperCase() !== 'UNCLASSIFIED'
                        ? selectedCategory
                        : activeTicket.chatCategory
                    }
                    activeCategoryColor={isSuperAdminOrDispatch ? undefined : activeCategoryObj?.color}
                    isDetailActive={isDetailDrawerOpen}
                    onBack={isCompactUI ? () => setMobilePane('queue') : undefined}
                    onToggleDetail={() => setIsDetailDrawerOpen(prev => !prev)}
                    onOpenTicketDetail={
                      onSelectTicket ? t => onSelectTicket(t, 'overview') : undefined
                    }
                    onOpenWhatsApp={onOpenWhatsApp}
                    moreMenuItems={moreMenuItems}
                  />

                  <LiveChatMessageStream
                    ticket={activeTicket}
                    currentUser={currentUser}
                    messages={activeMessages}
                    streamRef={chatStreamRef}
                    messagesEndRef={messagesEndRef}
                    onScroll={handleChatStreamScroll}
                    hasOlderMessages={hasOlderByTicket[activeTicket.id] !== false}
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
                    activeTypers={activeTicketTypers}
                    todayLabel={formattedTodayLabel}
                    showAssignmentTelemetry={true}
                    isLoadingMessages={isLoadingActiveMessages}
                    messagesError={activeMessagesError}
                    onRetryLoadMessages={() => setChatRetryNonce(n => n + 1)}
                  />

                  <LiveChatComposer
                    ticket={activeTicket}
                    userRole={userRole}
                    userArea={currentUser?.area}
                    userContractor={currentUser?.contractor}
                    inputText={inputText}
                    onInputChange={handleComposerChange}
                    onSend={handleSendMessage}
                    isSubmitting={isSubmitting}
                    pendingAttachments={pendingAttachments}
                    onFileSelect={handleFileSelect}
                    onRemoveAttachment={handleRemovePendingAttachment}
                    fileInputRef={fileInputRef}
                    cameraInputRef={cameraInputRef}
                    textareaRef={composerRef}
                    selectedCategory={selectedCategory}
                    activeCategories={activeCategories}
                    onSelectCategory={handleCategoryChangeForActiveTicket}
                    errorMessage={errorMessage}
                    onDismissError={() => setErrorMessage(null)}
                    categoryDropupTestId="contact-centre-category-dropup"
                  />
                </>
              );
            })()
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-[var(--theme-text-muted)] dark:text-[#C5B3DF] space-y-2.5">
              {isCompactUI && (
                <button
                  type="button"
                  onClick={() => setMobilePane('queue')}
                  className="btn-3d-primary px-4 min-h-[44px] rounded-xl text-xs font-bold cursor-pointer"
                >
                  Lihat Daftar Antrean WO
                </button>
              )}
              <p className="text-xs font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Pilih Work Order di daftar untuk membuka LiveChat.
              </p>
            </div>
          )}
        </section>

        {/* RIGHT PANEL: Collapsible Ticket Detail Drawer (Shift + D) */}
        {activeTicket && (
          <ContactTicketDetailDrawer
            ticket={activeTicket}
            isOpen={isDetailDrawerOpen}
            onClose={() => setIsDetailDrawerOpen(false)}
            onOpenFullModal={onSelectTicket}
            onOpenWhatsApp={onOpenWhatsApp}
          />
        )}
      </div>

      {/* Lightbox Zoom Modal */}
      <ResponsiveModal
        isOpen={Boolean(zoomImage)}
        onClose={() => setZoomImage(null)}
        size="xl"
        mobileVariant="fullscreen"
        zIndexClass="z-70"
        icon={<ImageIcon className="w-4 h-4" />}
        title="Bukti Foto Lapangan"
      >
        {zoomImage && (
          <div className="flex items-center justify-center min-h-[260px] bg-[var(--theme-text-primary)]/95 dark:bg-[#160D29]/95 rounded-xl p-2 sm:p-4">
            <img
              src={zoomImage}
              alt="Bukti Foto Zoom"
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[75dvh] object-contain rounded-xl shadow-2xl"
            />
          </div>
        )}
      </ResponsiveModal>

      {/* Admin Chat Category Management Modal */}
      {canManageCategories && (
      <ResponsiveModal
        isOpen={isSettingsOpen}
        onClose={() => {
          setIsSettingsOpen(false);
          setEditingCategory(null);
        }}
        size="lg"
        mobileVariant="sheet"
        zIndexClass="z-60"
        icon={<Tag className="w-4 h-4" />}
        title="Pengaturan Kategori Chat (Contact Center)"
        subtitle="Kelola kategori percakapan untuk pengelompokan unread chat dan alur komunikasi operasional."
        footer={
          <button
            type="button"
            onClick={() => {
              setIsSettingsOpen(false);
              setEditingCategory(null);
            }}
            className="btn-3d-primary px-4 py-2 text-xs font-bold rounded-xl cursor-pointer min-h-[44px]"
          >
            Selesai
          </button>
        }
      >
        <div className="space-y-4">
          {/* Create / Edit Category Form */}
          <div className="mj-tactile-well p-4 border border-[var(--theme-border)] dark:border-[#35105E] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-[10.5px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] block mb-1">
                  Nama Kategori (Wajib)
                </label>
                <input
                  type="text"
                  placeholder="Mis. PROGRESS, KENDALA_REDAMAN..."
                  value={newCatName}
                  onChange={e => setNewCatName(e.target.value)}
                  className="tactile-debossed-input w-full min-h-[42px] px-3 py-1.5 bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] rounded-lg text-xs text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] block mb-1">
                  Warna Tag
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={newCatColor}
                    onChange={e => setNewCatColor(e.target.value)}
                    className="w-10 h-10 rounded border border-[var(--theme-border)] dark:border-[#4B386B] cursor-pointer"
                  />
                  <span className="text-xs font-mono text-[var(--theme-text-primary)] dark:text-white">{newCatColor}</span>
                </div>
              </div>
            </div>

            <div>
              <label className="text-[10.5px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] block mb-1">
                Deskripsi Operasional (Opsional)
              </label>
              <input
                type="text"
                placeholder="Keterangan alur penanganan tiket..."
                value={newCatDesc}
                onChange={e => setNewCatDesc(e.target.value)}
                className="tactile-debossed-input w-full min-h-[42px] px-3 py-1.5 bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] rounded-lg text-xs text-[var(--theme-text-primary)] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {editingCategory && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCategory(null);
                    setNewCatName('');
                    setNewCatDesc('');
                    setNewCatColor('#5145A6');
                  }}
                  className="btn-3d-ceramic px-3 min-h-[40px] py-1.5 text-xs rounded-lg cursor-pointer"
                >
                  Batal Edit
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  if (!newCatName.trim()) {
                    toast.error('Nama kategori tidak boleh kosong', 'Validasi Gagal');
                    return;
                  }
                  const res = editingCategory
                    ? await updateChatCategory(editingCategory.id, {
                        name: newCatName.trim().toUpperCase(),
                        color: newCatColor,
                        description: newCatDesc.trim()
                      })
                    : await addChatCategory({
                        name: newCatName.trim().toUpperCase(),
                        color: newCatColor,
                        description: newCatDesc.trim(),
                        order: (chatCategories?.length || 0) + 1,
                        active: true,
                        isActive: true
                      });
                  if (!res.success) return;
                  setEditingCategory(null);
                  setNewCatName('');
                  setNewCatDesc('');
                  setNewCatColor('#5145A6');
                }}
                className="btn-3d-primary px-4 min-h-[40px] py-1.5 text-xs font-bold rounded-lg cursor-pointer"
              >
                {editingCategory ? 'Simpan Perubahan' : 'Tambahkan Kategori'}
              </button>
            </div>
          </div>

          {/* Responsive Category List Table */}
          <ResponsiveDataTable<ChatCategoryConfig>
            data={chatCategories || []}
            getRowKey={cat => cat.id}
            maxTableHeightClass="max-h-72"
            mobileTitle={cat => (
              <div className="flex items-center gap-2">
                <span className="inline-block w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                <span>{cat.name}</span>
              </div>
            )}
            mobileSubtitle={cat => cat.description || undefined}
            mobileStatus={cat => {
              const usageCount = tickets.filter(
                t => (t.chatCategory || '').toUpperCase() === cat.name.toUpperCase()
              ).length;
              return (
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      cat.isActive
                        ? 'bg-[#ECFDF5] text-[#16A36A] dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {cat.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>
                  <span className="text-[10px] text-[var(--theme-text-muted)] font-mono tabular-nums">
                    {usageCount} tiket
                  </span>
                </div>
              );
            }}
            columns={
              [
                {
                  key: 'color',
                  label: 'Warna',
                  widthClass: 'w-12',
                  priority: 'hidden_mobile',
                  render: cat => (
                    <span
                      className="inline-block w-4 h-4 rounded-full shadow-2xs"
                      style={{ backgroundColor: cat.color }}
                    />
                  )
                },
                {
                  key: 'name',
                  label: 'Nama Kategori',
                  priority: 'primary',
                  render: cat => {
                    const usageCount = tickets.filter(
                      t => (t.chatCategory || '').toUpperCase() === cat.name.toUpperCase()
                    ).length;
                    return (
                      <div>
                        <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">{cat.name}</div>
                        {cat.description && (
                          <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">{cat.description}</div>
                        )}
                        <div className="text-[10px] text-[var(--theme-text-muted)] font-mono mt-0.5 tabular-nums">
                          Digunakan pada {usageCount} tiket
                        </div>
                      </div>
                    );
                  }
                },
                {
                  key: 'status',
                  label: 'Status',
                  priority: 'primary',
                  render: cat => (
                    <button
                      type="button"
                      onClick={() => toggleChatCategoryActive(cat.id)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                        cat.isActive
                          ? 'bg-[#ECFDF5] text-[#16A36A] dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {cat.isActive ? 'Aktif' : 'Nonaktif'}
                    </button>
                  )
                }
              ] as ResponsiveColumn<ChatCategoryConfig>[]
            }
            getRowActions={cat => [
              {
                id: 'toggle_active',
                label: cat.isActive ? 'Nonaktifkan' : 'Aktifkan',
                icon: <CheckCircle2 className="w-3.5 h-3.5" />,
                onClick: () => toggleChatCategoryActive(cat.id)
              },
              {
                id: 'edit',
                label: 'Edit Kategori',
                icon: <Edit2 className="w-3.5 h-3.5" />,
                onClick: () => {
                  setEditingCategory(cat);
                  setNewCatName(cat.name);
                  setNewCatColor(cat.color);
                  setNewCatDesc(cat.description || '');
                }
              },
              {
                id: 'delete',
                label: 'Hapus Kategori',
                icon: <Trash2 className="w-3.5 h-3.5" />,
                tone: 'danger',
                onClick: () => {
                  deleteChatCategory(cat.id);
                  toast.info(
                    `Kategori ${cat.name} dihapus. Tiket terkait dipindahkan ke UNCLASSIFIED.`,
                    'Dihapus'
                  );
                }
              }
            ]}
            renderDesktopActions={cat => (
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingCategory(cat);
                    setNewCatName(cat.name);
                    setNewCatColor(cat.color);
                    setNewCatDesc(cat.description || '');
                  }}
                  className="p-1 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#35105E] rounded cursor-pointer"
                  title="Edit Kategori"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteChatCategory(cat.id);
                    toast.info(
                      `Kategori ${cat.name} dihapus. Tiket terkait dipindahkan ke UNCLASSIFIED.`,
                      'Dihapus'
                    );
                  }}
                  className="p-1 text-[#DC4C5A] hover:bg-[#FEF2F2] dark:hover:bg-rose-950 rounded cursor-pointer"
                  title="Hapus Kategori"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          />
        </div>
      </ResponsiveModal>
      )}
    </div>
  );
};
