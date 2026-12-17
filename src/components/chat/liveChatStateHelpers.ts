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
