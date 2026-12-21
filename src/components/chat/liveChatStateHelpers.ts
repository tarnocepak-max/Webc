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

export type TicketChatCountSource =
  | 'server_exact'
  | 'memory_lower_bound'
  | 'optimistic'
  | 'unknown';

export interface TicketChatCountInfo {
  count: number;
  source: TicketChatCountSource;
  isExact: boolean;
  observedCount: number;
}

export interface MergeTicketChatMetadataOptions {
  existingSource?: TicketChatCountSource;
  incomingSource?: TicketChatCountSource;
  countInfoByTicketId?: Map<string, TicketChatCountInfo>;
  observedCount?: number;
}

export interface ProcessedChatMessageLedger {
  has: (ticketId: string, msg: Partial<TicketMessage> | null | undefined) => boolean;
  record: (ticketId: string, msg: Partial<TicketMessage> | null | undefined) => boolean;
  recordMany: (ticketId: string, msgs: Array<Partial<TicketMessage> | null | undefined>) => number;
  clear: () => void;
}

export function createProcessedChatMessageLedger(): ProcessedChatMessageLedger {
  const keysByTicket = new Map<string, Set<string>>();

  const getTicketKeys = (ticketId: string): Set<string> => {
    const cleanTicketId = String(ticketId || '').trim() || '__global__';
    let keys = keysByTicket.get(cleanTicketId);
    if (!keys) {
      keys = new Set<string>();
      keysByTicket.set(cleanTicketId, keys);
    }
    return keys;
  };

  const extractIdentities = (msg: Partial<TicketMessage> | null | undefined): string[] => {
    if (!msg || isOptimisticDraftMessage(msg)) return [];
    const ids: string[] = [];
    const rawId = String(msg.id || '').trim();
    const rawClientId = String(msg.clientMessageId || '').trim();
    if (rawId) ids.push(`id:${rawId}`);
    if (rawClientId) ids.push(`client:${rawClientId}`);
    return ids;
  };

  return {
    has(ticketId, msg) {
      const identities = extractIdentities(msg);
      if (identities.length === 0) return false;
      const keys = keysByTicket.get(String(ticketId || '').trim() || '__global__');
      if (!keys) return false;
      return identities.some(k => keys.has(k));
    },
    record(ticketId, msg) {
      const identities = extractIdentities(msg);
      if (identities.length === 0) return false;
      const keys = getTicketKeys(ticketId);
      const alreadySeen = identities.some(k => keys.has(k));
      for (const k of identities) {
        keys.add(k);
      }
      return !alreadySeen;
    },
    recordMany(ticketId, msgs) {
      let added = 0;
      for (const m of msgs) {
        if (this.record(ticketId, m)) added += 1;
      }
      return added;
    },
    clear() {
      keysByTicket.clear();
    }
  };
}

/**
 * Synchronous burst-safe message snapshot store.
 * Avoids relying on React render timing between rapid SSE / Delta Sync / HTTP events
 * and never mutates previous state arrays.
 */
export interface TicketMessagesSnapshotStore {
  get: () => TicketMessage[];
  apply: (updater: (prev: TicketMessage[]) => TicketMessage[]) => TicketMessage[];
  reset: () => TicketMessage[];
}

export function createTicketMessagesSnapshotStore(
  initial: TicketMessage[] = [],
  onChange?: (next: TicketMessage[]) => void
): TicketMessagesSnapshotStore {
  let current = initial;
  return {
    get() {
      return current;
    },
    apply(updater) {
      const next = updater(current);
      if (next !== current) {
        current = next;
        onChange?.(next);
      }
      return next;
    },
    reset() {
      if (current.length === 0) return current;
      current = [];
      onChange?.(current);
      return current;
    }
  };
}

function getEffectiveCountSource(
  ticketId: string,
  existingCount: number,
  options?: MergeTicketChatMetadataOptions
): TicketChatCountSource {
  if (options?.existingSource) return options.existingSource;
  const info = ticketId ? options?.countInfoByTicketId?.get(ticketId) : undefined;
  if (info?.source) return info.source;
  return existingCount > 0 ? 'server_exact' : 'unknown';
}

export function mergeTicketChatMetadataMonotonic(
  existing: Ticket,
  incoming: Partial<Ticket>,
  options?: MergeTicketChatMetadataOptions
): Ticket {
  const existingCount = Math.max(0, Number(existing.chatMessagesCount) || 0);
  const hasIncomingCount =
    incoming.chatMessagesCount !== undefined && incoming.chatMessagesCount !== null && Number.isFinite(Number(incoming.chatMessagesCount));
  const incomingCount = hasIncomingCount ? Math.max(0, Number(incoming.chatMessagesCount) || 0) : existingCount;

  const existingSource = getEffectiveCountSource(existing.id, existingCount, options);
  const incomingSource: TicketChatCountSource =
    options?.incomingSource || (hasIncomingCount ? 'server_exact' : 'unknown');

  const nextCount = Math.max(existingCount, incomingCount);
  let nextSource: TicketChatCountSource = existingSource;
  if (hasIncomingCount) {
    if (incomingSource === 'server_exact' && incomingCount >= existingCount) {
      nextSource = 'server_exact';
    } else if (incomingCount > existingCount) {
      // Never promote a lower-bound or optimistic count to server_exact
      nextSource = incomingSource;
    } else if (existingSource === 'unknown' && incomingSource !== 'unknown') {
      nextSource = incomingSource;
    }
  }

  const existingLastMs = toSafeMessageTimestampMs(existing.lastMessageAt);
  const incomingLastMs = toSafeMessageTimestampMs(incoming.lastMessageAt);
  const existingSnippetClean = String(existing.lastMessageSnippet || '').trim();
  const incomingSnippetClean = String(incoming.lastMessageSnippet || '').trim();

  const isStrictlyNewer = incomingLastMs > existingLastMs;
  const isSameTsMissingSnippet =
    incomingLastMs > 0 &&
    incomingLastMs === existingLastMs &&
    !existingSnippetClean &&
    Boolean(incomingSnippetClean);

  const nextLastMessageAt = isStrictlyNewer
    ? incoming.lastMessageAt
    : existing.lastMessageAt;

  // Never let an empty snippet or an older event overwrite a valid existing snippet
  const nextSnippet = isStrictlyNewer
    ? incomingSnippetClean
      ? incoming.lastMessageSnippet
      : existing.lastMessageSnippet
    : isSameTsMissingSnippet
    ? incoming.lastMessageSnippet
    : existing.lastMessageSnippet;

  const incomingCategoryClean = String(incoming.chatCategory || '').trim();
  const nextChatCategory =
    incomingCategoryClean && incomingCategoryClean.toUpperCase() !== 'UNCLASSIFIED'
      ? incoming.chatCategory
      : existing.chatCategory;

  if (existing.id && options?.countInfoByTicketId) {
    const prevInfo = options.countInfoByTicketId.get(existing.id);
    const observedCount = options.observedCount ?? prevInfo?.observedCount ?? 0;
    options.countInfoByTicketId.set(existing.id, {
      count: nextCount,
      source: nextSource,
      isExact: nextSource === 'server_exact',
      observedCount
    });
  }

  const changed =
    nextCount !== existing.chatMessagesCount ||
    nextLastMessageAt !== existing.lastMessageAt ||
    nextSnippet !== existing.lastMessageSnippet ||
    nextChatCategory !== existing.chatCategory;

  if (!changed) return existing;

  // Only update chat metadata fields so unrelated non-chat ticket fields are never overwritten
  return {
    ...existing,
    chatMessagesCount: nextCount,
    lastMessageAt: nextLastMessageAt,
    lastMessageSnippet: nextSnippet,
    chatCategory: nextChatCategory
  };
}

export interface SyncTicketsMetadataOptions {
  countInfoByTicketId?: Map<string, TicketChatCountInfo>;
  ledger?: ProcessedChatMessageLedger;
  /** Tickets known to have only partial history loaded in memory */
  partialHistoryTicketIds?: Set<string>;
}

function pickPreferredLatestMessage(a: TicketMessage, b: TicketMessage): TicketMessage {
  const msA = toSafeMessageTimestampMs(a.timestamp);
  const msB = toSafeMessageTimestampMs(b.timestamp);
  if (msB > msA) return b;
  if (msA > msB) return a;
  const snippetA = formatMessageMetadataSnippet(a);
  const snippetB = formatMessageMetadataSnippet(b);
  if (!snippetA && snippetB) return b;
  if (snippetA && !snippetB) return a;
  return String(b.id || '') > String(a.id || '') ? b : a;
}

/**
 * Synchronizes ticket metadata (lastMessageAt, lastMessageSnippet, chatMessagesCount)
 * from incoming persisted messages without double-counting duplicates or regressing older state.
 * Preserves existing server counts when memory only holds a partial history lower-bound.
 */
export function syncTicketsMetadataFromMessages(
  tickets: Ticket[],
  incomingMessages: TicketMessage[],
  mergedMessages: TicketMessage[],
  options?: SyncTicketsMetadataOptions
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

  // Group latest persisted incoming message per ticket index and record identities in ledger
  const latestByIdx = new Map<number, TicketMessage>();
  for (const m of persistedIncoming) {
    const idx = resolveIdx(m);
    if (idx < 0) continue;
    const targetTicket = tickets[idx];
    if (options?.ledger && targetTicket?.id) {
      options.ledger.record(targetTicket.id, m);
    }
    const prevLatest = latestByIdx.get(idx);
    latestByIdx.set(idx, prevLatest ? pickPreferredLatestMessage(prevLatest, m) : m);
  }
  if (latestByIdx.size === 0) return tickets;

  // Count unique persisted messages per affected ticket index from deduplicated mergedMessages
  // Unify id and clientMessageId via a canonical union map so a message is never counted twice
  const uniqueCountByIdx = new Map<number, number>();
  const idSetByIdx = new Map<number, Set<string>>();
  const clientSetByIdx = new Map<number, Set<string>>();
  const pairedIdToClientByIdx = new Map<number, Set<string>>();

  for (const m of mergedMessages) {
    if (!m || isOptimisticDraftMessage(m)) continue;
    const idx = resolveIdx(m);
    if (idx < 0 || !latestByIdx.has(idx)) continue;
    const rawId = String(m.id || '').trim();
    const rawClient = String(m.clientMessageId || '').trim();
    if (!rawId && !rawClient) continue;

    let ids = idSetByIdx.get(idx);
    if (!ids) {
      ids = new Set<string>();
      idSetByIdx.set(idx, ids);
    }
    let clients = clientSetByIdx.get(idx);
    if (!clients) {
      clients = new Set<string>();
      clientSetByIdx.set(idx, clients);
    }
    let paired = pairedIdToClientByIdx.get(idx);
    if (!paired) {
      paired = new Set<string>();
      pairedIdToClientByIdx.set(idx, paired);
    }

    const seenId = Boolean(rawId && ids.has(rawId));
    const seenClient = Boolean(rawClient && clients.has(rawClient));
    if (rawId) ids.add(rawId);
    if (rawClient) clients.add(rawClient);

    if (!seenId && !seenClient) {
      uniqueCountByIdx.set(idx, (uniqueCountByIdx.get(idx) || 0) + 1);
    }
    if (rawId && rawClient) {
      paired.add(`${rawId}::${rawClient}`);
    }
  }

  let nextTickets: Ticket[] | null = null;
  for (const [idx, latestMsg] of latestByIdx.entries()) {
    const existingTicket = tickets[idx];
    if (!existingTicket) continue;

    const existingLastMs = toSafeMessageTimestampMs(existingTicket.lastMessageAt);
    const incomingLastMs = toSafeMessageTimestampMs(latestMsg.timestamp);
    const snippet = formatMessageMetadataSnippet(latestMsg);
    const observedCount = uniqueCountByIdx.get(idx) || 0;
    const existingCount = Math.max(0, Number(existingTicket.chatMessagesCount) || 0);
    const isPartialHistory = Boolean(
      existingTicket.id && options?.partialHistoryTicketIds?.has(existingTicket.id)
    );
    const prevInfo = existingTicket.id ? options?.countInfoByTicketId?.get(existingTicket.id) : undefined;
    const existingSource: TicketChatCountSource =
      prevInfo && existingCount <= prevInfo.count
        ? prevInfo.source
        : existingCount > 0
        ? 'server_exact'
        : 'unknown';

    // Never replace a higher server count with a smaller in-memory lower-bound.
    // For partial history tickets without a higher count, preserve existing metadata rather than guessing.
    const nextCount = isPartialHistory
      ? Math.max(existingCount, 0)
      : Math.max(existingCount, observedCount);

    const nextSource: TicketChatCountSource =
      !isPartialHistory && observedCount > existingCount
        ? 'memory_lower_bound'
        : existingSource;

    if (existingTicket.id && options?.countInfoByTicketId) {
      options.countInfoByTicketId.set(existingTicket.id, {
        count: nextCount,
        source: nextSource,
        isExact: nextSource === 'server_exact',
        observedCount
      });
    }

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

/**
 * Reconciles ticket chat metadata after an HTTP sendTicketMessage response.
 * Guarantees order-independence with SSE, idempotency on retries, and never blindly does count + 1
 * when the message identity (id or clientMessageId) was already processed or history is partial.
 */
export function reconcileSendTicketMessageMetadata(params: {
  tickets: Ticket[];
  ticketId: string;
  savedMessage: TicketMessage;
  mergedMessages: TicketMessage[];
  serverTicket?: Partial<Ticket> | null;
  deduplicated?: boolean;
  effectiveCategory?: string;
  ledger: ProcessedChatMessageLedger;
  countInfoByTicketId?: Map<string, TicketChatCountInfo>;
  partialHistoryTicketIds?: Set<string>;
}): Ticket[] {
  const {
    tickets,
    ticketId,
    savedMessage,
    mergedMessages,
    serverTicket,
    deduplicated,
    effectiveCategory,
    ledger,
    countInfoByTicketId,
    partialHistoryTicketIds
  } = params;

  const isNewlyProcessed = ledger.record(ticketId, savedMessage);

  if (serverTicket) {
    const incomingWithCategory =
      effectiveCategory && !serverTicket.chatCategory
        ? { ...serverTicket, chatCategory: effectiveCategory }
        : serverTicket;
    return tickets.map(t =>
      t.id === ticketId
        ? mergeTicketChatMetadataMonotonic(t, incomingWithCategory, {
            incomingSource: 'server_exact',
            countInfoByTicketId
          })
        : t
    );
  }

  // No authoritative server ticket in response:
  // Synchronize metadata using deduplicated mergedMessages (lower-bound only, never blind +1).
  let nextTickets = syncTicketsMetadataFromMessages(tickets, [savedMessage], mergedMessages, {
    countInfoByTicketId,
    ledger,
    partialHistoryTicketIds
  });

  // If the message was newly processed, not deduplicated, and a valid category was supplied,
  // merge only chatCategory without touching chatMessagesCount or non-chat fields.
  if (effectiveCategory && !deduplicated && isNewlyProcessed) {
    nextTickets = nextTickets.map(t =>
      t.id === ticketId
        ? mergeTicketChatMetadataMonotonic(
            t,
            { chatCategory: effectiveCategory },
            { countInfoByTicketId }
          )
        : t
    );
  }

  return nextTickets;
}

export interface PreviewUrlRegistry {
  track: (url: string | null | undefined) => string | null;
  revoke: (url: string | null | undefined) => void;
  revokeIfUnused: (url: string | null | undefined, isStillReferenced: (u: string) => boolean) => void;
  revokeAll: () => void;
  has: (url: string | null | undefined) => boolean;
  size: () => number;
}

export function isPreviewUrlStillReferencedInComposer(params: {
  url: string;
  pendingAttachments: Array<{ id: string; url?: string }>;
  draftsByTicket: Map<string, { text: string; attachments: Array<{ id: string; url?: string }> }>;
  activeLightboxUrl?: string | null;
  excludeAttachmentIds?: Set<string>;
}): boolean {
  const { url, pendingAttachments, draftsByTicket, activeLightboxUrl, excludeAttachmentIds } = params;
  if (!url) return false;
  if (activeLightboxUrl && activeLightboxUrl === url) return true;
  const matches = (a: { id: string; url?: string }) =>
    a.url === url && (!excludeAttachmentIds || !excludeAttachmentIds.has(a.id));
  if (pendingAttachments.some(matches)) return true;
  for (const draft of draftsByTicket.values()) {
    if (draft.attachments.some(matches)) return true;
  }
  return false;
}

export interface TicketComposerDraft {
  text: string;
  attachments: Array<{ id: string; url?: string; [key: string]: any }>;
}

export function resolveDraftAfterTicketSend<T extends { id: string; url?: string }>(params: {
  sendTicketId: string;
  currentTicketId: string;
  sentText: string;
  sentAttachmentIds: Set<string>;
  currentAttachments: T[];
  draftsByTicket: Map<string, { text: string; attachments: T[] }>;
}): {
  shouldClearActiveInput: boolean;
  nextActiveAttachments: T[];
  draftsByTicket: Map<string, { text: string; attachments: T[] }>;
} {
  const {
    sendTicketId,
    currentTicketId,
    sentText,
    sentAttachmentIds,
    currentAttachments,
    draftsByTicket
  } = params;

  const nextDrafts = new Map(draftsByTicket);

  if (currentTicketId === sendTicketId) {
    const nextActiveAttachments = currentAttachments.filter(att => !sentAttachmentIds.has(att.id));
    nextDrafts.delete(sendTicketId);
    return {
      shouldClearActiveInput: true,
      nextActiveAttachments,
      draftsByTicket: nextDrafts
    };
  }

  const otherDraft = nextDrafts.get(sendTicketId);
  if (otherDraft) {
    const remaining = otherDraft.attachments.filter(att => !sentAttachmentIds.has(att.id));
    if (otherDraft.text.trim() === sentText && remaining.length === 0) {
      nextDrafts.delete(sendTicketId);
    } else {
      nextDrafts.set(sendTicketId, {
        text: otherDraft.text.trim() === sentText ? '' : otherDraft.text,
        attachments: remaining
      });
    }
  }

  return {
    shouldClearActiveInput: false,
    nextActiveAttachments: currentAttachments,
    draftsByTicket: nextDrafts
  };
}

export function applyDraftAttachmentUpdateForTicket<T>(params: {
  targetTicketId: string;
  currentTicketId: string;
  currentText: string;
  currentAttachments: T[];
  draftsByTicket: Map<string, { text: string; attachments: T[] }>;
  updater: (list: T[]) => T[];
}): {
  updatedActive: boolean;
  nextActiveAttachments: T[];
  draftsByTicket: Map<string, { text: string; attachments: T[] }>;
} {
  const {
    targetTicketId,
    currentTicketId,
    currentText,
    currentAttachments,
    draftsByTicket,
    updater
  } = params;
  const nextDrafts = new Map(draftsByTicket);

  if (currentTicketId === targetTicketId) {
    const nextActive = updater(currentAttachments);
    const existingDraft = nextDrafts.get(targetTicketId);
    nextDrafts.set(targetTicketId, {
      text: existingDraft?.text ?? currentText,
      attachments: nextActive
    });
    return {
      updatedActive: true,
      nextActiveAttachments: nextActive,
      draftsByTicket: nextDrafts
    };
  }

  const existingDraft = nextDrafts.get(targetTicketId);
  if (existingDraft) {
    nextDrafts.set(targetTicketId, {
      ...existingDraft,
      attachments: updater(existingDraft.attachments)
    });
  }

  return {
    updatedActive: false,
    nextActiveAttachments: currentAttachments,
    draftsByTicket: nextDrafts
  };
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

