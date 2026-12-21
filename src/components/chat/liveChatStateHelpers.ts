import type { Ticket, TicketMessage, UserRole } from '../../types/index.ts';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser.ts';

export function toSafeMessageTimestampMs(ts?: string | null): number {
  if (!ts) return 0;
  const parsed = Date.parse(String(ts));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isOptimisticDraftMessage(msg: Partial<TicketMessage> | null | undefined): boolean {
  if (!msg) return false;
  const id = String(msg.id || '');
  return (
    msg.deliveryStatus === 'sending' ||
    msg.deliveryStatus === 'failed' ||
    id.startsWith('optimistic_')
  );
}

function doesMessageBelongToTargets(
  msg: TicketMessage,
  targetIds?: Set<string>,
  targetWoUppers?: Set<string>
): boolean {
  if (targetIds && targetIds.size > 0 && msg.ticketId && targetIds.has(String(msg.ticketId))) {
    return true;
  }
  if (targetWoUppers && targetWoUppers.size > 0 && msg.woNumber) {
    const woUpper = String(msg.woNumber).trim().toUpperCase();
    if (woUpper && targetWoUppers.has(woUpper)) return true;
  }
  return false;
}

/**
 * Merges incoming authoritative or realtime/delta messages with existing state:
 * - Deduplicates by `id` AND `clientMessageId`
 * - Upgrades `optimistic_*` drafts seamlessly when the persisted copy with the same `clientMessageId` arrives
 * - Preserves `sending` / `failed` drafts when replacing authoritative ticket messages
 * - Sorts deterministically with safe timestamp parsing + id tie-breaker
 */
export function mergeTicketMessagesSafe(
  existing: TicketMessage[],
  incoming: TicketMessage[],
  options?: {
    replaceTicketIds?: Set<string>;
    replaceWoNumbers?: Set<string>;
  }
): TicketMessage[] {
  const byId = new Map<string, TicketMessage>();
  const clientKeyToId = new Map<string, string>();
  const incomingClientIds = new Set<string>();

  for (const m of incoming) {
    if (!m) continue;
    const cKey = String(m.clientMessageId || '').trim();
    if (cKey) incomingClientIds.add(cKey);
  }

  const upsert = (msg: TicketMessage, isIncoming: boolean) => {
    if (!msg) return;
    const rawId = String(msg.id || '').trim();
    const clientId = String(msg.clientMessageId || '').trim();
    if (!rawId && !clientId) return;

    const existingIdForClient = clientId ? clientKeyToId.get(clientId) : undefined;
    const effectiveExisting =
      (rawId ? byId.get(rawId) : undefined) ||
      (existingIdForClient ? byId.get(existingIdForClient) : undefined);

    if (effectiveExisting) {
      const oldId = String(effectiveExisting.id || '').trim();
      const existingIsOpt = isOptimisticDraftMessage(effectiveExisting);
      const nextIsOpt = isOptimisticDraftMessage(msg);

      // Prefer persisted server id over optimistic id
      const resolvedId =
        !nextIsOpt && rawId
          ? rawId
          : !existingIsOpt && oldId
          ? oldId
          : rawId || oldId;

      if (oldId && resolvedId && oldId !== resolvedId) {
        byId.delete(oldId);
      }

      const mergedDelivered = Array.from(
        new Set([
          ...(Array.isArray(effectiveExisting.deliveredTo) ? effectiveExisting.deliveredTo : []),
          ...(Array.isArray(msg.deliveredTo) ? msg.deliveredTo : [])
        ])
      );
      const mergedReadBy = Array.from(
        new Set([
          ...(Array.isArray(effectiveExisting.readBy) ? effectiveExisting.readBy : []),
          ...(Array.isArray(msg.readBy) ? msg.readBy : [])
        ])
      );

      const merged: TicketMessage = {
        ...effectiveExisting,
        ...msg,
        id: resolvedId,
        clientMessageId: clientId || effectiveExisting.clientMessageId,
        deliveredTo: mergedDelivered.length > 0 ? mergedDelivered : msg.deliveredTo || effectiveExisting.deliveredTo,
        readBy: mergedReadBy.length > 0 ? mergedReadBy : msg.readBy || effectiveExisting.readBy,
        deliveredAt: {
          ...(effectiveExisting.deliveredAt || {}),
          ...(msg.deliveredAt || {})
        },
        readAt: {
          ...(effectiveExisting.readAt || {}),
          ...(msg.readAt || {})
        },
        deliveryStatus: isIncoming
          ? msg.deliveryStatus || 'sent'
          : msg.deliveryStatus || effectiveExisting.deliveryStatus,
        localError: isIncoming && !nextIsOpt ? undefined : msg.localError
      };

      byId.set(resolvedId, merged);
      if (merged.clientMessageId) {
        clientKeyToId.set(String(merged.clientMessageId).trim(), resolvedId);
      }
      return;
    }

    const finalId = rawId || `optimistic_${clientId}`;
    const normalized: TicketMessage = {
      ...msg,
      id: finalId,
      ...(isIncoming && !isOptimisticDraftMessage(msg)
        ? { deliveryStatus: msg.deliveryStatus || 'sent', localError: undefined }
        : {})
    };
    byId.set(finalId, normalized);
    if (clientId) {
      clientKeyToId.set(clientId, finalId);
    }
  };

  const replaceIds = options?.replaceTicketIds;
  const replaceWos = options?.replaceWoNumbers;
  const hasReplaceTarget = Boolean(
    (replaceIds && replaceIds.size > 0) || (replaceWos && replaceWos.size > 0)
  );

  for (const m of existing) {
    if (!m) continue;
    if (hasReplaceTarget && doesMessageBelongToTargets(m, replaceIds, replaceWos)) {
      const cKey = String(m.clientMessageId || '').trim();
      const keepDraft = isOptimisticDraftMessage(m) && (!cKey || !incomingClientIds.has(cKey));
      if (!keepDraft) continue;
    }
    upsert(m, false);
  }

  for (const m of incoming) {
    if (!m) continue;
    upsert(m, true);
  }

  return Array.from(byId.values()).sort((a, b) => {
    const diff = toSafeMessageTimestampMs(a.timestamp) - toSafeMessageTimestampMs(b.timestamp);
    if (diff !== 0) return diff;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

export function hasTicketInstallerAssignment(ticket: Ticket | null | undefined): boolean {
  if (!ticket) return false;
  const anyTicket = ticket as any;
  const rawFields = [
    ticket.installerUid,
    ticket.installerId,
    ticket.assignedToUid,
    anyTicket.installerUserId,
    anyTicket.assignedToId,
    ticket.assignedTo,
    ticket.installerName
  ];
  return rawFields.some(val => {
    const trimmed = String(val || '').trim();
    return Boolean(trimmed && trimmed.toLowerCase() !== 'unassigned' && trimmed !== '-');
  });
}

export function isTicketVisibleInContactCentreQueue(params: {
  ticket: Ticket;
  todayWIB: string;
  userRole: UserRole | string;
  unreadCount: number;
  cachedMessagesCount: number;
  initialTicketId?: string;
  selectedTicketId?: string;
}): boolean {
  const {
    ticket: t,
    todayWIB,
    userRole,
    unreadCount,
    cachedMessagesCount,
    initialTicketId,
    selectedTicketId
  } = params;

  if (!t || t.isArchived || t.isDeleted) return false;

  const isToday = getTicketAppointmentDate(t) === todayWIB;
  const hasChatActivity =
    Number(t.chatMessagesCount || 0) > 0 ||
    Boolean(String(t.lastMessageAt || '').trim()) ||
    cachedMessagesCount > 0;
  const isExplicitlySelected =
    Boolean(initialTicketId && t.id === initialTicketId) ||
    Boolean(selectedTicketId && t.id === selectedTicketId);

  if (!isToday && unreadCount === 0 && !hasChatActivity && !isExplicitlySelected) {
    return false;
  }

  if (userRole === 'installer') {
    return true;
  }

  return (
    hasTicketInstallerAssignment(t) ||
    unreadCount > 0 ||
    hasChatActivity ||
    isExplicitlySelected
  );
}

export function matchesContactCentreSearch(
  ticket: Ticket,
  messages: TicketMessage[],
  rawQuery: string
): boolean {
  const q = String(rawQuery || '').toLowerCase().trim();
  if (!q) return true;
  const anyTicket = ticket as any;
  const fields = [
    ticket.woNumber,
    ticket.customerName,
    ticket.idCustomer,
    ticket.customerId,
    ticket.customerPhone,
    ticket.installerName,
    ticket.installerId,
    ticket.installerUid,
    ticket.assignedToUid,
    ticket.assignedTo,
    anyTicket.installerUserId,
    anyTicket.assignedToId
  ];
  if (fields.some(f => String(f || '').toLowerCase().includes(q))) {
    return true;
  }
  return messages.some(m => String(m?.text || '').toLowerCase().includes(q));
}

export function computeEffectiveUnreadCountsByTicket(params: {
  currentUserId: string;
  isLoggedIn: boolean;
  ticketMessages: TicketMessage[];
  scopedTickets: Ticket[];
  serverUnreadByTicket: Record<string, number> | null;
  locallyReadTicketIds?: Set<string>;
}): Record<string, number> {
  const {
    currentUserId,
    isLoggedIn,
    ticketMessages,
    scopedTickets,
    serverUnreadByTicket,
    locallyReadTicketIds
  } = params;

  const cleanUid = String(currentUserId || '').trim();
  const map: Record<string, number> = {};
  if (!cleanUid || !isLoggedIn) return map;

  const byId = new Set<string>();
  const woToId = new Map<string, string>();
  for (const t of scopedTickets) {
    if (!t || t.isDeleted || t.isArchived) continue;
    if (t.id) byId.add(t.id);
    if (t.woNumber && t.id) woToId.set(String(t.woNumber).trim().toUpperCase(), t.id);
  }

  const seenMsgIds = new Set<string>();
  for (const m of ticketMessages) {
    if (!m) continue;
    if (m.id) {
      if (seenMsgIds.has(m.id)) continue;
      seenMsgIds.add(m.id);
    }
    if (String(m.senderId || '').trim() === cleanUid) continue;
    const readers = Array.isArray(m.readBy) ? m.readBy : [];
    if (readers.includes(cleanUid)) continue;

    let resolvedId: string | undefined;
    if (m.ticketId && byId.has(m.ticketId)) {
      resolvedId = m.ticketId;
    } else if (m.woNumber) {
      resolvedId = woToId.get(String(m.woNumber).trim().toUpperCase());
    }
    if (!resolvedId) continue;
    map[resolvedId] = (map[resolvedId] || 0) + 1;
  }

  if (serverUnreadByTicket && typeof serverUnreadByTicket === 'object') {
    for (const [rawKey, rawCount] of Object.entries(serverUnreadByTicket)) {
      const serverCount = Number(rawCount || 0);
      if (!Number.isFinite(serverCount) || serverCount <= 0) continue;
      const resolvedId = byId.has(rawKey)
        ? rawKey
        : woToId.get(String(rawKey).trim().toUpperCase());
      if (!resolvedId) continue;
      if (locallyReadTicketIds?.has(resolvedId)) continue;
      map[resolvedId] = Math.max(map[resolvedId] || 0, serverCount);
    }
  }

  return map;
}

export function isTicketRefreshStillCurrent(params: {
  signalAborted?: boolean;
  apiCancelled?: boolean;
  capturedSessionEpoch: number;
  currentSessionEpoch: number;
  latestSeqForTicket: number | undefined;
  requestSeq: number;
}): boolean {
  if (params.signalAborted || params.apiCancelled) return false;
  if (params.capturedSessionEpoch !== params.currentSessionEpoch) return false;
  return params.latestSeqForTicket === params.requestSeq;
}

export function formatMessageMetadataSnippet(msg: Partial<TicketMessage> | null | undefined): string {
  const text = String(msg?.text || '').trim();
  if (text) return text;
  const firstAtt =
    Array.isArray(msg?.attachments) && msg.attachments.length > 0 ? msg.attachments[0] : null;
  if (firstAtt?.fileName) return `[Foto: ${firstAtt.fileName}]`;
  if (firstAtt) return '[Foto]';
  return '';
}

export function mergeTicketChatMetadataMonotonic(
  existing: Ticket,
  incoming: Partial<Ticket>
): Ticket {
  const existingCount = Math.max(0, Number(existing.chatMessagesCount) || 0);
  const incomingCount =
    incoming.chatMessagesCount !== undefined ? Math.max(0, Number(incoming.chatMessagesCount) || 0) : existingCount;

  const existingLastMs = toSafeMessageTimestampMs(existing.lastMessageAt);
  const incomingLastMs = toSafeMessageTimestampMs(incoming.lastMessageAt);

  const shouldTakeIncomingLast =
    incomingLastMs > existingLastMs ||
    (incomingLastMs === existingLastMs &&
      incomingLastMs > 0 &&
      !String(existing.lastMessageSnippet || '').trim() &&
      Boolean(String(incoming.lastMessageSnippet || '').trim()));

  return {
    ...existing,
    ...incoming,
    chatMessagesCount: Math.max(existingCount, incomingCount),
    lastMessageAt:
      incomingLastMs > existingLastMs ? incoming.lastMessageAt : existing.lastMessageAt ?? incoming.lastMessageAt,
    lastMessageSnippet: shouldTakeIncomingLast
      ? incoming.lastMessageSnippet ?? existing.lastMessageSnippet
      : existing.lastMessageSnippet
  };
}

/**
 * Synchronizes ticket metadata (lastMessageAt, lastMessageSnippet, chatMessagesCount)
 * from incoming persisted messages without double-counting duplicates or regressing older state.
 */
export function syncTicketsMetadataFromMessages(
  tickets: Ticket[],
  incomingMessages: TicketMessage[],
  mergedMessages: TicketMessage[]
): Ticket[] {
  if (!Array.isArray(tickets) || tickets.length === 0) return tickets;
  if (!Array.isArray(incomingMessages) || incomingMessages.length === 0) return tickets;

  const persistedIncoming = incomingMessages.filter(m => m && !isOptimisticDraftMessage(m));
  if (persistedIncoming.length === 0) return tickets;

  // Map canonical ticket id and WO number -> ticket index
  const idToIdx = new Map<string, number>();
  const woToIdx = new Map<string, number>();
  tickets.forEach((t, idx) => {
    if (!t) return;
    if (t.id) idToIdx.set(String(t.id), idx);
    const woUpper = String(t.woNumber || '').trim().toUpperCase();
    if (woUpper) woToIdx.set(woUpper, idx);
  });

  const resolveIdx = (m: TicketMessage): number => {
    if (m.ticketId && idToIdx.has(String(m.ticketId))) return idToIdx.get(String(m.ticketId))!;
    const woUpper = String(m.woNumber || '').trim().toUpperCase();
    if (woUpper && woToIdx.has(woUpper)) return woToIdx.get(woUpper)!;
    return -1;
  };

  // Group latest persisted incoming message per ticket index
  const latestByIdx = new Map<number, TicketMessage>();
  for (const m of persistedIncoming) {
    const idx = resolveIdx(m);
    if (idx < 0) continue;
    const prevLatest = latestByIdx.get(idx);
    if (!prevLatest) {
      latestByIdx.set(idx, m);
      continue;
    }
    const prevMs = toSafeMessageTimestampMs(prevLatest.timestamp);
    const nextMs = toSafeMessageTimestampMs(m.timestamp);
    if (nextMs > prevMs || (nextMs === prevMs && String(m.id || '') > String(prevLatest.id || ''))) {
      latestByIdx.set(idx, m);
    }
  }
  if (latestByIdx.size === 0) return tickets;

  // Count unique persisted messages per affected ticket index from deduplicated mergedMessages
  const uniqueKeysByIdx = new Map<number, Set<string>>();
  for (const m of mergedMessages) {
    if (!m || isOptimisticDraftMessage(m)) continue;
    const idx = resolveIdx(m);
    if (idx < 0 || !latestByIdx.has(idx)) continue;
    let keys = uniqueKeysByIdx.get(idx);
    if (!keys) {
      keys = new Set<string>();
      uniqueKeysByIdx.set(idx, keys);
    }
    const dedupeKey = m.id ? `id:${m.id}` : m.clientMessageId ? `client:${m.clientMessageId}` : '';
    if (dedupeKey) keys.add(dedupeKey);
  }

  let nextTickets: Ticket[] | null = null;
  for (const [idx, latestMsg] of latestByIdx.entries()) {
    const existingTicket = tickets[idx];
    if (!existingTicket) continue;

    const existingLastMs = toSafeMessageTimestampMs(existingTicket.lastMessageAt);
    const incomingLastMs = toSafeMessageTimestampMs(latestMsg.timestamp);
    const snippet = formatMessageMetadataSnippet(latestMsg);
    const observedCount = uniqueKeysByIdx.get(idx)?.size || 0;
    const existingCount = Math.max(0, Number(existingTicket.chatMessagesCount) || 0);
    const nextCount = Math.max(existingCount, observedCount);

    const isStrictlyNewer = incomingLastMs > existingLastMs;
    const isSameTsMissingSnippet =
      incomingLastMs > 0 &&
      incomingLastMs === existingLastMs &&
      !String(existingTicket.lastMessageSnippet || '').trim() &&
      Boolean(snippet);

    const nextLastMessageAt = isStrictlyNewer ? latestMsg.timestamp : existingTicket.lastMessageAt;
    const nextSnippet =
      isStrictlyNewer && snippet
        ? snippet
        : isSameTsMissingSnippet
        ? snippet
        : existingTicket.lastMessageSnippet;

    const changed =
      nextCount !== existingCount ||
      nextLastMessageAt !== existingTicket.lastMessageAt ||
      nextSnippet !== existingTicket.lastMessageSnippet;

    if (changed) {
      if (!nextTickets) nextTickets = [...tickets];
      nextTickets[idx] = {
        ...existingTicket,
        chatMessagesCount: nextCount,
        lastMessageAt: nextLastMessageAt,
        lastMessageSnippet: nextSnippet
      };
    }
  }

  return nextTickets || tickets;
}

export interface PreviewUrlRegistry {
  track: (url: string | null | undefined) => string | null;
  revoke: (url: string | null | undefined) => void;
  revokeIfUnused: (url: string | null | undefined, isStillReferenced: (u: string) => boolean) => void;
  revokeAll: () => void;
  has: (url: string | null | undefined) => boolean;
  size: () => number;
}

export function createPreviewUrlRegistry(
  revokeImpl: (url: string) => void = url => {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }
): PreviewUrlRegistry {
  const owned = new Set<string>();
  const isBlobUrl = (url?: string | null): url is string =>
    typeof url === 'string' && url.startsWith('blob:');

  const safeRevoke = (url: string) => {
    if (!owned.has(url)) return;
    owned.delete(url);
    try {
      revokeImpl(url);
    } catch {
      // Ignore already-invalid object URL errors during cleanup
    }
  };

  return {
    track(url) {
      if (!isBlobUrl(url)) return null;
      owned.add(url);
      return url;
    },
    revoke(url) {
      if (!isBlobUrl(url)) return;
      safeRevoke(url);
    },
    revokeIfUnused(url, isStillReferenced) {
      if (!isBlobUrl(url) || !owned.has(url)) return;
      if (isStillReferenced(url)) return;
      safeRevoke(url);
    },
    revokeAll() {
      const urls = Array.from(owned);
      owned.clear();
      for (const url of urls) {
        try {
          revokeImpl(url);
        } catch {
          // Ignore already-invalid object URL errors during cleanup
        }
      }
    },
    has(url) {
      return isBlobUrl(url) && owned.has(url);
    },
    size() {
      return owned.size;
    }
  };
}

