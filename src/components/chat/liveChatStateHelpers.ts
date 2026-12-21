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

      const incomingCategoryClean = String(msg.category || '').trim();
      const hasValidIncomingMsgCategory = Boolean(
        incomingCategoryClean && incomingCategoryClean.toUpperCase() !== 'UNCLASSIFIED'
      );
      const hasValidExistingMsgCategory = Boolean(
        String(effectiveExisting.category || '').trim() &&
          String(effectiveExisting.category || '').trim().toUpperCase() !== 'UNCLASSIFIED'
      );
      const resolvedCategory = hasValidIncomingMsgCategory
        ? msg.category
        : hasValidExistingMsgCategory
        ? effectiveExisting.category
        : msg.category ?? effectiveExisting.category;

      const merged: TicketMessage = {
        ...effectiveExisting,
        ...msg,
        id: resolvedId,
        clientMessageId: clientId || effectiveExisting.clientMessageId,
        ...(resolvedCategory !== undefined ? { category: resolvedCategory } : {}),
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

export interface DeltaMessagesDiffResult {
  newMessages: TicketMessage[];
  changedMessages: TicketMessage[];
  allChanged: TicketMessage[];
}

function areStringArraysEqualAsSet(a?: string[] | null, b?: string[] | null): boolean {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];
  if (listA.length === 0 && listB.length === 0) return true;
  const setA = new Set(listA.map(String));
  const setB = new Set(listB.map(String));
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

/**
 * Classifies incoming delta messages against the current in-memory message list so
 * idle polls returning already-synced messages skip redundant full sorts, React re-renders,
 * unread summary refetches, and duplicate realtime fan-out events.
 */
export function diffChangedDeltaTicketMessages(
  existing: TicketMessage[],
  incoming: TicketMessage[]
): DeltaMessagesDiffResult {
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return { newMessages: [], changedMessages: [], allChanged: [] };
  }
  const byId = new Map<string, TicketMessage>();
  const byClientId = new Map<string, TicketMessage>();
  if (Array.isArray(existing)) {
    for (const m of existing) {
      if (!m) continue;
      const id = String(m.id || '').trim();
      const cid = String(m.clientMessageId || '').trim();
      if (id) byId.set(id, m);
      if (cid) byClientId.set(cid, m);
    }
  }

  const newMessages: TicketMessage[] = [];
  const changedMessages: TicketMessage[] = [];
  const allChanged: TicketMessage[] = [];
  const seenKeys = new Set<string>();

  for (const msg of incoming) {
    if (!msg) continue;
    const rawId = String(msg.id || '').trim();
    const rawCid = String(msg.clientMessageId || '').trim();
    if (!rawId && !rawCid) continue;
    const dedupeKey = rawId || `client:${rawCid}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const prev = (rawId ? byId.get(rawId) : undefined) || (rawCid ? byClientId.get(rawCid) : undefined);
    if (!prev) {
      newMessages.push(msg);
      allChanged.push(msg);
      continue;
    }

    const prevId = String(prev.id || '').trim();
    const prevIsOptimistic = isOptimisticDraftMessage(prev);
    const nextIsOptimistic = isOptimisticDraftMessage(msg);
    const upgradedFromOptimistic = prevIsOptimistic && !nextIsOptimistic;
    const idChanged = Boolean(rawId && prevId && rawId !== prevId && !nextIsOptimistic);
    const textChanged = String(prev.text ?? '') !== String(msg.text ?? '');
    const categoryChanged =
      String(msg.category || '').trim().length > 0 &&
      String(msg.category || '').trim().toUpperCase() !== 'UNCLASSIFIED' &&
      String(prev.category || '').trim().toUpperCase() !== String(msg.category || '').trim().toUpperCase();
    const deliveredChanged = !areStringArraysEqualAsSet(prev.deliveredTo, msg.deliveredTo);
    const readChanged = !areStringArraysEqualAsSet(prev.readBy, msg.readBy);
    const prevAttLen = Array.isArray(prev.attachments) ? prev.attachments.length : 0;
    const nextAttLen = Array.isArray(msg.attachments) ? msg.attachments.length : 0;
    const attachmentsChanged = prevAttLen !== nextAttLen;
    const updatedAtChanged =
      Boolean(msg.updatedAt) &&
      String(msg.updatedAt) !== String(prev.updatedAt || '');
    const statusChanged =
      Boolean(msg.deliveryStatus) &&
      msg.deliveryStatus !== prev.deliveryStatus &&
      !prevIsOptimistic;

    if (
      upgradedFromOptimistic ||
      idChanged ||
      textChanged ||
      categoryChanged ||
      deliveredChanged ||
      readChanged ||
      attachmentsChanged ||
      updatedAtChanged ||
      statusChanged
    ) {
      changedMessages.push(msg);
      allChanged.push(msg);
    }
  }

  return { newMessages, changedMessages, allChanged };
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

export function normalizeValidChatCategory(raw?: string | null): string | undefined {
  const clean = String(raw || '').trim();
  if (!clean || clean.toUpperCase() === 'UNCLASSIFIED') return undefined;
  return clean;
}

export type TicketChatCategoryOrigin =
  | 'new_message'
  | 'same_message_enrichment'
  | 'replay'
  | 'server_authoritative'
  | 'pending_overlay'
  | 'unknown';

export interface TicketChatCategoryContext {
  /** Message server id associated with the incoming category update (when known). */
  messageId?: string;
  /** Client idempotency key associated with the incoming category update (when known). */
  clientMessageId?: string;
  /** Server id of the message that currently owns `existing.chatCategory` (when known). */
  existingMessageId?: string;
  /** Client idempotency key of the message that currently owns `existing.chatCategory` (when known). */
  existingClientMessageId?: string;
  /** Classification of the incoming category update relative to message lifecycle. */
  origin?: TicketChatCategoryOrigin;
  /** True when the incoming message identity was freshly observed for this ticket. */
  isNewlyProcessed?: boolean;
  /** True when the incoming update explicitly represents a replay/retry of an already-processed message. */
  isReplay?: boolean;
  /**
   * True when the same message identity was previously recorded WITHOUT a valid category
   * (e.g., SSE arrived first without category) and this call is the first time a valid category is supplied.
   */
  isCategoryEnrichment?: boolean;
}

export interface MergeTicketChatMetadataOptions {
  existingSource?: TicketChatCountSource;
  incomingSource?: TicketChatCountSource;
  countInfoByTicketId?: ReadonlyMap<string, TicketChatCountInfo>;
  observedCount?: number;
  categoryContext?: TicketChatCategoryContext;
  /**
   * When false, `countInfoByTicketId` is treated as read-only and never mutated.
   * Always set to `false` inside React state updaters (StrictMode safety).
   */
  mutateCountInfo?: boolean;
}

export type TicketChatMetadataFields = Pick<
  Ticket,
  'chatMessagesCount' | 'lastMessageAt' | 'lastMessageSnippet' | 'chatCategory'
>;

export interface ImmutableChatMetadataSnapshot {
  countInfoByTicketId: ReadonlyMap<string, TicketChatCountInfo>;
  partialHistoryTicketIds: ReadonlySet<string>;
  completeHistoryTicketIds: ReadonlySet<string>;
}

/**
 * Captures immutable snapshots of chat metadata refs BEFORE queuing a React `setTickets(prev => ...)`
 * updater so the updater never reads or mutates live refs across StrictMode double-invocations.
 */
export function captureChatMetadataSnapshot(params: {
  countInfoByTicketId: ReadonlyMap<string, TicketChatCountInfo>;
  partialHistoryTicketIds: ReadonlySet<string>;
  completeHistoryTicketIds: ReadonlySet<string>;
}): ImmutableChatMetadataSnapshot {
  return {
    countInfoByTicketId: new Map(params.countInfoByTicketId),
    partialHistoryTicketIds: new Set(params.partialHistoryTicketIds),
    completeHistoryTicketIds: new Set(params.completeHistoryTicketIds)
  };
}

/**
 * Resolves the canonical ticket index matching `msg` by ticketId first, then case-insensitive woNumber.
 */
function buildTicketIndexLookups(tickets: ReadonlyArray<Ticket>): {
  idToIdx: Map<string, number>;
  woToIdx: Map<string, number>;
} {
  const idToIdx = new Map<string, number>();
  const woToIdx = new Map<string, number>();
  tickets.forEach((t, idx) => {
    if (!t) return;
    if (t.id) idToIdx.set(String(t.id), idx);
    const woUpper = String(t.woNumber || '').trim().toUpperCase();
    if (woUpper) woToIdx.set(woUpper, idx);
  });
  return { idToIdx, woToIdx };
}

function resolveTicketIndexForMessage(
  msg: Partial<TicketMessage>,
  idToIdx: Map<string, number>,
  woToIdx: Map<string, number>
): number {
  if (msg.ticketId && idToIdx.has(String(msg.ticketId))) return idToIdx.get(String(msg.ticketId))!;
  const woUpper = String(msg.woNumber || '').trim().toUpperCase();
  if (woUpper && woToIdx.has(woUpper)) return woToIdx.get(woUpper)!;
  return -1;
}

export function getProcessedMessageOutcomeKey(
  msg: Partial<TicketMessage> | null | undefined
): string {
  if (!msg) return '';
  const rawClient = String(msg.clientMessageId || '').trim();
  if (rawClient) return `client:${rawClient}`;
  const rawId = String(msg.id || '').trim();
  return rawId ? `id:${rawId}` : '';
}

/**
 * Records persisted incoming messages into the deduplication ledger OUTSIDE React state updaters
 * and returns per-message recording & category-enrichment outcomes for pure reconciliation.
 */
export function recordMessagesWithCategoryOutcomes(
  ledger: ProcessedChatMessageLedger,
  tickets: ReadonlyArray<Ticket>,
  incomingMessages: ReadonlyArray<TicketMessage>
): Map<string, ProcessedMessageRecordOutcome> {
  const outcomes = new Map<string, ProcessedMessageRecordOutcome>();
  if (!Array.isArray(incomingMessages) || incomingMessages.length === 0) return outcomes;
  const { idToIdx, woToIdx } = buildTicketIndexLookups(tickets);
  for (const m of incomingMessages) {
    if (!m || isOptimisticDraftMessage(m)) continue;
    const idx = resolveTicketIndexForMessage(m, idToIdx, woToIdx);
    const canonicalTicketId =
      idx >= 0 && tickets[idx]?.id ? String(tickets[idx].id) : String(m.ticketId || '').trim();
    if (!canonicalTicketId) continue;
    const outcome = ledger.recordWithOutcome(canonicalTicketId, m);
    const key = getProcessedMessageOutcomeKey(m);
    if (key) outcomes.set(key, outcome);
    const rawId = String(m.id || '').trim();
    if (rawId) outcomes.set(`id:${rawId}`, outcome);
    const rawClient = String(m.clientMessageId || '').trim();
    if (rawClient) outcomes.set(`client:${rawClient}`, outcome);
  }
  return outcomes;
}

/**
 * Records persisted incoming messages into the deduplication ledger OUTSIDE React state updaters.
 * Returns the number of newly recorded distinct message identities.
 */
export function recordMessagesInProcessedLedger(
  ledger: ProcessedChatMessageLedger,
  tickets: ReadonlyArray<Ticket>,
  incomingMessages: ReadonlyArray<TicketMessage>
): number {
  if (!Array.isArray(incomingMessages) || incomingMessages.length === 0) return 0;
  const { idToIdx, woToIdx } = buildTicketIndexLookups(tickets);
  let added = 0;
  for (const m of incomingMessages) {
    if (!m || isOptimisticDraftMessage(m)) continue;
    const idx = resolveTicketIndexForMessage(m, idToIdx, woToIdx);
    const canonicalTicketId =
      idx >= 0 && tickets[idx]?.id ? String(tickets[idx].id) : String(m.ticketId || '').trim();
    if (!canonicalTicketId) continue;
    if (ledger.record(canonicalTicketId, m)) added += 1;
  }
  return added;
}

/**
 * Overlays same-tick monotonic chat metadata computed prior to the next React render onto a ticket
 * without mutating `ticketsRef.current` or any non-chat ticket fields.
 */
export function applyPendingChatMetaOverlay(
  ticket: Ticket,
  pending: Partial<TicketChatMetadataFields> | undefined
): Ticket {
  if (!pending) return ticket;
  return computeTicketChatMetadataMonotonic(ticket, pending, {
    categoryContext: { origin: 'pending_overlay' }
  }).ticket;
}

function toChatMetaFields(ticket: Ticket): TicketChatMetadataFields {
  return {
    chatMessagesCount: ticket.chatMessagesCount,
    lastMessageAt: ticket.lastMessageAt,
    lastMessageSnippet: ticket.lastMessageSnippet,
    chatCategory: ticket.chatCategory
  };
}

export interface ProcessedChatMessageLedgerOptions {
  /** Maximum distinct tickets retained in memory (LRU eviction across tickets). */
  maxTickets?: number;
  /** Maximum distinct message entries retained per ticket (LRU eviction within ticket). */
  maxEntriesPerTicket?: number;
  /** Global safety cap across all tickets (evicts from least-recently-used ticket first). */
  maxTotalEntries?: number;
}

export const DEFAULT_LEDGER_MAX_TICKETS = 200;
export const DEFAULT_LEDGER_MAX_ENTRIES_PER_TICKET = 500;
export const DEFAULT_LEDGER_MAX_TOTAL_ENTRIES = 20_000;

export interface ProcessedMessageRecordOutcome {
  /** True when neither `id` nor `clientMessageId` existed in the ticket ledger bucket. */
  isNewlyProcessed: boolean;
  /** True when the matched ledger entry had already been observed with a valid non-UNCLASSIFIED category. */
  hadPriorValidCategory: boolean;
  /** Previously recorded valid category for this message identity, if any. */
  priorCategory?: string;
  /** True when an already-recorded message without a valid category receives a valid category for the first time. */
  isCategoryEnrichment: boolean;
}

export interface ProcessedChatMessageLedger {
  has: (ticketId: string, msg: Partial<TicketMessage> | null | undefined) => boolean;
  record: (ticketId: string, msg: Partial<TicketMessage> | null | undefined) => boolean;
  recordWithOutcome: (
    ticketId: string,
    msg: Partial<TicketMessage> | null | undefined,
    candidateCategory?: string
  ) => ProcessedMessageRecordOutcome;
  recordMany: (ticketId: string, msgs: Array<Partial<TicketMessage> | null | undefined>) => number;
  deleteTicket: (ticketId: string) => void;
  clear: () => void;
  size: () => number;
  ticketCount: () => number;
}

interface LedgerEntry {
  idKey?: string;
  clientKey?: string;
  /** First valid non-UNCLASSIFIED category observed for this message identity. */
  category?: string;
  /** Safe epoch ms timestamp observed for this message identity (0 if unknown). */
  timestampMs?: number;
}

interface LedgerTicketBucket {
  order: Map<number, LedgerEntry>;
  keyToSeq: Map<string, number>;
}

/**
 * Bounded, deterministic, per-ticket deduplication ledger for persisted LiveChat messages.
 *
 * Retention & eviction contract:
 * - Each distinct message is stored as a single paired entry linking its `id` and `clientMessageId`,
 *   so eviction never leaves a half-evicted identity pair behind.
 * - Both ticket order and per-ticket entry order use LRU semantics (`Map` insertion order),
 *   so recently seen/retried messages stay protected while older entries are bounded deterministically
 *   without timers or background cleanup intervals.
 * - Trade-off: once an entry is evicted (exceeding `maxEntriesPerTicket`, `maxTickets`, or
 *   `maxTotalEntries`), a very late duplicate/SSE replay of that evicted message may return `false`
 *   from `has()` and be treated as unseen by the ledger (though `mergeTicketMessagesSafe` still
 *   deduplicates anything currently resident in memory).
 */
export function createProcessedChatMessageLedger(
  options?: ProcessedChatMessageLedgerOptions
): ProcessedChatMessageLedger {
  const maxTickets = Math.max(1, Math.floor(options?.maxTickets ?? DEFAULT_LEDGER_MAX_TICKETS));
  const maxEntriesPerTicket = Math.max(
    1,
    Math.floor(options?.maxEntriesPerTicket ?? DEFAULT_LEDGER_MAX_ENTRIES_PER_TICKET)
  );
  const maxTotalEntries = Math.max(
    maxEntriesPerTicket,
    Math.floor(options?.maxTotalEntries ?? DEFAULT_LEDGER_MAX_TOTAL_ENTRIES)
  );

  const bucketsByTicket = new Map<string, LedgerTicketBucket>();
  let nextSeq = 1;
  let totalEntries = 0;

  const normalizeTicketKey = (ticketId: string): string =>
    String(ticketId || '').trim() || '__global__';

  const extractKeys = (
    msg: Partial<TicketMessage> | null | undefined
  ): { idKey?: string; clientKey?: string } | null => {
    if (!msg || isOptimisticDraftMessage(msg)) return null;
    const rawId = String(msg.id || '').trim();
    const rawClientId = String(msg.clientMessageId || '').trim();
    if (!rawId && !rawClientId) return null;
    return {
      ...(rawId ? { idKey: `id:${rawId}` } : {}),
      ...(rawClientId ? { clientKey: `client:${rawClientId}` } : {})
    };
  };

  const removeSeqFromBucket = (ticketKey: string, bucket: LedgerTicketBucket, seq: number) => {
    const entry = bucket.order.get(seq);
    if (!entry) return;
    bucket.order.delete(seq);
    if (entry.idKey && bucket.keyToSeq.get(entry.idKey) === seq) {
      bucket.keyToSeq.delete(entry.idKey);
    }
    if (entry.clientKey && bucket.keyToSeq.get(entry.clientKey) === seq) {
      bucket.keyToSeq.delete(entry.clientKey);
    }
    totalEntries = Math.max(0, totalEntries - 1);
    if (bucket.order.size === 0) {
      bucketsByTicket.delete(ticketKey);
    }
  };

  const touchTicketBucket = (ticketKey: string, bucket: LedgerTicketBucket) => {
    bucketsByTicket.delete(ticketKey);
    bucketsByTicket.set(ticketKey, bucket);
  };

  const getOrCreateBucket = (ticketKey: string): LedgerTicketBucket => {
    let bucket = bucketsByTicket.get(ticketKey);
    if (!bucket) {
      bucket = { order: new Map<number, LedgerEntry>(), keyToSeq: new Map<string, number>() };
      bucketsByTicket.set(ticketKey, bucket);
    } else {
      touchTicketBucket(ticketKey, bucket);
    }
    return bucket;
  };

  const evictIfNeeded = (activeTicketKey: string) => {
    const activeBucket = bucketsByTicket.get(activeTicketKey);
    while (activeBucket && activeBucket.order.size > maxEntriesPerTicket) {
      const oldestSeq = activeBucket.order.keys().next().value;
      if (oldestSeq === undefined) break;
      removeSeqFromBucket(activeTicketKey, activeBucket, oldestSeq);
    }

    while (bucketsByTicket.size > maxTickets) {
      const oldestTicketKey = bucketsByTicket.keys().next().value;
      if (oldestTicketKey === undefined) break;
      const oldestBucket = bucketsByTicket.get(oldestTicketKey);
      if (oldestBucket) {
        totalEntries = Math.max(0, totalEntries - oldestBucket.order.size);
      }
      bucketsByTicket.delete(oldestTicketKey);
    }

    while (totalEntries > maxTotalEntries) {
      let evicted = false;
      for (const [candidateKey, candidateBucket] of bucketsByTicket.entries()) {
        if (candidateKey === activeTicketKey && bucketsByTicket.size > 1) continue;
        const oldestSeq = candidateBucket.order.keys().next().value;
        if (oldestSeq !== undefined) {
          removeSeqFromBucket(candidateKey, candidateBucket, oldestSeq);
          evicted = true;
          break;
        }
      }
      if (!evicted) break;
    }
  };

  return {
    has(ticketId, msg) {
      const keys = extractKeys(msg);
      if (!keys) return false;
      const ticketKey = normalizeTicketKey(ticketId);
      const bucket = bucketsByTicket.get(ticketKey);
      if (!bucket) return false;
      const seq =
        (keys.idKey ? bucket.keyToSeq.get(keys.idKey) : undefined) ??
        (keys.clientKey ? bucket.keyToSeq.get(keys.clientKey) : undefined);
      if (seq === undefined) return false;
      const entry = bucket.order.get(seq);
      if (entry) {
        // Refresh recency on read so actively retried entries stay protected
        bucket.order.delete(seq);
        bucket.order.set(seq, entry);
        touchTicketBucket(ticketKey, bucket);
        return true;
      }
      return false;
    },
    recordWithOutcome(ticketId, msg, candidateCategory) {
      const keys = extractKeys(msg);
      if (!keys) {
        return {
          isNewlyProcessed: false,
          hadPriorValidCategory: false,
          priorCategory: undefined,
          isCategoryEnrichment: false
        };
      }
      const incomingValidCategory = normalizeValidChatCategory(
        candidateCategory !== undefined ? candidateCategory : msg?.category
      );
      const incomingTsMs = toSafeMessageTimestampMs(msg?.timestamp);
      const ticketKey = normalizeTicketKey(ticketId);
      const bucket = getOrCreateBucket(ticketKey);

      const seqById = keys.idKey ? bucket.keyToSeq.get(keys.idKey) : undefined;
      const seqByClient = keys.clientKey ? bucket.keyToSeq.get(keys.clientKey) : undefined;
      const alreadySeen = seqById !== undefined || seqByClient !== undefined;

      if (alreadySeen) {
        const primarySeq = seqById ?? seqByClient!;
        const primaryEntry = bucket.order.get(primarySeq) || {};

        // Unify separate prior entries if id and clientMessageId were previously recorded apart
        if (seqById !== undefined && seqByClient !== undefined && seqById !== seqByClient) {
          const secondaryEntry = bucket.order.get(seqByClient);
          if (secondaryEntry?.idKey && !primaryEntry.idKey) primaryEntry.idKey = secondaryEntry.idKey;
          if (secondaryEntry?.clientKey && !primaryEntry.clientKey) {
            primaryEntry.clientKey = secondaryEntry.clientKey;
          }
          if (secondaryEntry?.category && !primaryEntry.category) {
            primaryEntry.category = secondaryEntry.category;
          }
          if (secondaryEntry?.timestampMs && !primaryEntry.timestampMs) {
            primaryEntry.timestampMs = secondaryEntry.timestampMs;
          }
          removeSeqFromBucket(ticketKey, bucket, seqByClient);
        }

        const hadPriorValidCategory = Boolean(primaryEntry.category);
        const priorCategory = primaryEntry.category;
        const isCategoryEnrichment = !hadPriorValidCategory && Boolean(incomingValidCategory);

        if (isCategoryEnrichment && incomingValidCategory) {
          primaryEntry.category = incomingValidCategory;
        }
        if (incomingTsMs > 0 && (!primaryEntry.timestampMs || incomingTsMs > primaryEntry.timestampMs)) {
          primaryEntry.timestampMs = incomingTsMs;
        }

        if (keys.idKey) {
          primaryEntry.idKey = keys.idKey;
          bucket.keyToSeq.set(keys.idKey, primarySeq);
        }
        if (keys.clientKey) {
          primaryEntry.clientKey = keys.clientKey;
          bucket.keyToSeq.set(keys.clientKey, primarySeq);
        }

        bucket.order.delete(primarySeq);
        bucket.order.set(primarySeq, primaryEntry);
        evictIfNeeded(ticketKey);
        return {
          isNewlyProcessed: false,
          hadPriorValidCategory,
          priorCategory,
          isCategoryEnrichment
        };
      }

      const seq = nextSeq++;
      const entry: LedgerEntry = {
        ...(incomingValidCategory ? { category: incomingValidCategory } : {}),
        ...(incomingTsMs > 0 ? { timestampMs: incomingTsMs } : {})
      };
      if (keys.idKey) {
        entry.idKey = keys.idKey;
        bucket.keyToSeq.set(keys.idKey, seq);
      }
      if (keys.clientKey) {
        entry.clientKey = keys.clientKey;
        bucket.keyToSeq.set(keys.clientKey, seq);
      }
      bucket.order.set(seq, entry);
      totalEntries += 1;
      evictIfNeeded(ticketKey);
      return {
        isNewlyProcessed: true,
        hadPriorValidCategory: false,
        priorCategory: undefined,
        isCategoryEnrichment: false
      };
    },
    record(ticketId, msg) {
      return this.recordWithOutcome(ticketId, msg).isNewlyProcessed;
    },
    recordMany(ticketId, msgs) {
      let added = 0;
      for (const m of msgs) {
        if (this.record(ticketId, m)) added += 1;
      }
      return added;
    },
    deleteTicket(ticketId) {
      const ticketKey = normalizeTicketKey(ticketId);
      const bucket = bucketsByTicket.get(ticketKey);
      if (!bucket) return;
      totalEntries = Math.max(0, totalEntries - bucket.order.size);
      bucketsByTicket.delete(ticketKey);
    },
    clear() {
      bucketsByTicket.clear();
      totalEntries = 0;
    },
    size() {
      return totalEntries;
    },
    ticketCount() {
      return bucketsByTicket.size;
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
  _existingCount: number,
  options?: MergeTicketChatMetadataOptions
): TicketChatCountSource {
  if (options?.existingSource) return options.existingSource;
  const info = ticketId ? options?.countInfoByTicketId?.get(ticketId) : undefined;
  if (info?.source) return info.source;
  // Never assume an untracked chatMessagesCount is authoritative `server_exact`.
  return 'unknown';
}

/**
 * Returns the ticket's message count ONLY when tracked as an authoritative `server_exact` value.
 * Lower-bound, optimistic, and unknown counts return `null` so consumers never display them as exact totals.
 */
export function getAuthoritativeChatMessageCount(
  ticket: Pick<Ticket, 'id' | 'chatMessagesCount'> | null | undefined,
  countInfoByTicketId?: ReadonlyMap<string, TicketChatCountInfo>
): number | null {
  if (!ticket?.id || !countInfoByTicketId) return null;
  const info = countInfoByTicketId.get(ticket.id);
  if (!info || !info.isExact || info.source !== 'server_exact') return null;
  const count = Number(info.count);
  return Number.isFinite(count) && count >= 0 ? count : null;
}

export type HistoryCompletenessClassification = 'complete' | 'partial' | 'unknown';

/**
 * Classifies whether a message-history API response PROVES full history completeness.
 * - `truncated: true` or `hasMore: true` is always `'partial'`.
 * - `'complete'` requires explicit `hasMore === false`, `isComplete === true`, and `truncated !== true`.
 * - Missing or ambiguous fields default conservatively to `'unknown'` (never promoted to complete).
 */
export function classifyHistoryResponseCompleteness(response: {
  hasMore?: boolean | null;
  isComplete?: boolean | null;
  truncated?: boolean | null;
} | null | undefined): HistoryCompletenessClassification {
  if (!response || typeof response !== 'object') return 'unknown';
  if (response.truncated === true || response.hasMore === true) return 'partial';
  if (response.hasMore === false && response.isComplete === true) {
    return 'complete';
  }
  return 'unknown';
}

/**
 * Resolves a deterministic `(before, beforeId)` pagination boundary from already-loaded persisted
 * messages so callers that only pass `oldest.timestamp` still issue a composite cursor query and
 * never skip messages sharing an identical timestamp.
 */
export function resolvePaginationBeforeTarget(params: {
  messages: TicketMessage[];
  ticketId: string;
  woNumber?: string;
  beforeCursor?: string;
  beforeId?: string;
}): { before?: string; beforeId?: string } {
  const rawBefore = String(params.beforeCursor || '').trim();
  const rawBeforeId = String(params.beforeId || '').trim();
  if (!rawBefore) return {};
  if (rawBefore.startsWith('c1.')) {
    return { before: rawBefore, ...(rawBeforeId ? { beforeId: rawBeforeId } : {}) };
  }
  if (rawBeforeId) {
    return { before: rawBefore, beforeId: rawBeforeId };
  }

  const woUpper = String(params.woNumber || '').trim().toUpperCase();
  let smallestId = '';
  for (const m of params.messages || []) {
    if (!m || isOptimisticDraftMessage(m)) continue;
    const matchesTicket =
      (m.ticketId && m.ticketId === params.ticketId) ||
      (woUpper && m.woNumber && m.woNumber.trim().toUpperCase() === woUpper);
    if (!matchesTicket) continue;
    if (String(m.timestamp || '').trim() !== rawBefore) continue;
    const mId = String(m.id || '').trim();
    if (!mId) continue;
    if (!smallestId || mId < smallestId) {
      smallestId = mId;
    }
  }
  return {
    before: rawBefore,
    ...(smallestId ? { beforeId: smallestId } : {})
  };
}

/**
 * Pure monotonic merge for ticket chat metadata (`chatMessagesCount`, `lastMessageAt`,
 * `lastMessageSnippet`, `chatCategory`).
 * NEVER mutates `existing`, `incoming`, or `options.countInfoByTicketId`.
 */
export function computeTicketChatMetadataMonotonic(
  existing: Ticket,
  incoming: Partial<Ticket>,
  options?: MergeTicketChatMetadataOptions
): { ticket: Ticket; countInfo?: TicketChatCountInfo } {
  const existingCount = Math.max(0, Number(existing.chatMessagesCount) || 0);
  const hasIncomingCount =
    incoming.chatMessagesCount !== undefined &&
    incoming.chatMessagesCount !== null &&
    Number.isFinite(Number(incoming.chatMessagesCount));
  const incomingCount = hasIncomingCount
    ? Math.max(0, Number(incoming.chatMessagesCount) || 0)
    : existingCount;

  const existingSource = getEffectiveCountSource(existing.id, existingCount, options);
  const incomingSource: TicketChatCountSource = options?.incomingSource || 'unknown';

  const existingLastMs = toSafeMessageTimestampMs(existing.lastMessageAt);
  const incomingLastMs = toSafeMessageTimestampMs(incoming.lastMessageAt);
  const existingSnippetClean = String(existing.lastMessageSnippet || '').trim();
  const incomingSnippetClean = String(incoming.lastMessageSnippet || '').trim();

  const isStrictlyNewer = incomingLastMs > existingLastMs;

  const nextCount = Math.max(existingCount, incomingCount);
  let nextSource: TicketChatCountSource = existingSource;
  if (hasIncomingCount) {
    if (incomingSource === 'server_exact' && incomingCount >= existingCount) {
      nextSource = 'server_exact';
    } else if (incomingCount > existingCount) {
      // Never promote a lower-bound, optimistic, or unknown count to server_exact
      nextSource = incomingSource;
    } else if (
      existingSource === 'server_exact' &&
      incomingSource !== 'server_exact' &&
      isStrictlyNewer
    ) {
      // A strictly newer event without an authoritative exact count invalidates the prior exact marker
      nextSource = incomingSource === 'optimistic' ? 'optimistic' : 'memory_lower_bound';
    } else if (existingSource === 'unknown' && incomingSource !== 'unknown') {
      nextSource = incomingSource;
    }
  } else if (
    existingSource === 'server_exact' &&
    incomingSource !== 'server_exact' &&
    isStrictlyNewer
  ) {
    nextSource = incomingSource === 'optimistic' ? 'optimistic' : 'memory_lower_bound';
  }
  const isSameTsMissingSnippet =
    incomingLastMs > 0 &&
    incomingLastMs === existingLastMs &&
    !existingSnippetClean &&
    Boolean(incomingSnippetClean);

  const nextLastMessageAt = isStrictlyNewer ? incoming.lastMessageAt : existing.lastMessageAt;

  // Never let an empty snippet or an older event overwrite a valid existing snippet
  const nextSnippet = isStrictlyNewer
    ? incomingSnippetClean
      ? incoming.lastMessageSnippet
      : existing.lastMessageSnippet
    : isSameTsMissingSnippet
    ? incoming.lastMessageSnippet
    : existing.lastMessageSnippet;

  const existingCategoryClean = normalizeValidChatCategory(existing.chatCategory);
  const incomingCategoryClean = normalizeValidChatCategory(incoming.chatCategory);
  const hasValidExistingCategory = Boolean(existingCategoryClean);
  const hasValidIncomingCategory = Boolean(incomingCategoryClean);
  const isIncomingOlderThanExisting =
    incomingLastMs > 0 && existingLastMs > 0 && incomingLastMs < existingLastMs;
  const isSameTimestamp = incomingLastMs === existingLastMs;

  const ctx = options?.categoryContext;
  const incomingMsgId = String(ctx?.messageId || '').trim();
  const incomingClientId = String(ctx?.clientMessageId || '').trim();
  const existingMsgId = String(ctx?.existingMessageId || '').trim();
  const existingClientId = String(ctx?.existingClientMessageId || '').trim();
  const isSameMessageIdentity = Boolean(
    (incomingClientId && existingClientId && incomingClientId === existingClientId) ||
      (incomingMsgId && existingMsgId && incomingMsgId === existingMsgId)
  );
  const origin: TicketChatCategoryOrigin = ctx?.origin || 'unknown';
  const isExplicitReplay = Boolean(ctx?.isReplay) || origin === 'replay';
  const isCategoryEnrichment =
    Boolean(ctx?.isCategoryEnrichment) || origin === 'same_message_enrichment';
  const isConfirmedNewMessage =
    !isExplicitReplay &&
    !isSameMessageIdentity &&
    (origin === 'new_message' || ctx?.isNewlyProcessed === true);

  let nextChatCategory = existing.chatCategory;
  if (!hasValidIncomingCategory) {
    // UNCLASSIFIED or empty category NEVER overwrites an existing category
    nextChatCategory = existing.chatCategory;
  } else if (!hasValidExistingCategory) {
    // Fill missing/UNCLASSIFIED category unless incoming is an explicitly older replay
    if (!(isExplicitReplay && isIncomingOlderThanExisting)) {
      nextChatCategory = incoming.chatCategory;
    }
  } else if (existingCategoryClean!.toUpperCase() === incomingCategoryClean!.toUpperCase()) {
    // Preserve stable reference & casing when normalized category matches
    nextChatCategory = existing.chatCategory;
  } else if (isIncomingOlderThanExisting) {
    // Older message or replay never overwrites a newer valid category
    nextChatCategory = existing.chatCategory;
  } else if (incomingLastMs > existingLastMs && existingLastMs >= 0) {
    // Strictly newer timestamp: apply only if it is not an explicit replay
    if (!isExplicitReplay) {
      nextChatCategory = incoming.chatCategory;
    }
  } else if (existingLastMs > 0 && incomingLastMs === 0) {
    // Incoming lacks timestamp while existing is timestamped: reject unless authoritative non-replay
    if (origin === 'server_authoritative' && !isExplicitReplay && !isSameMessageIdentity) {
      nextChatCategory = incoming.chatCategory;
    }
  } else if (isSameTimestamp) {
    // Deterministic same-timestamp conflict resolution:
    // 1. Explicit replays NEVER overwrite an existing valid category.
    // 2. Same-message HTTP enrichment (after uncategorized SSE) MAY fill the message's first valid category
    //    when not strictly older and not already recorded with a valid category.
    // 3. Same message identity that already owns a valid category keeps existing.
    // 4. Verified same-tick pending overlay (already vetted before queuing) applies cleanly.
    // 5. Confirmed new messages with valid category apply cleanly.
    // 6. Unknown origin at identical timestamp defaults conservatively to keeping existing (prevents random flips).
    if (isExplicitReplay) {
      nextChatCategory = existing.chatCategory;
    } else if (isCategoryEnrichment) {
      nextChatCategory = incoming.chatCategory;
    } else if (isSameMessageIdentity) {
      nextChatCategory = existing.chatCategory;
    } else if (origin === 'pending_overlay') {
      nextChatCategory = incoming.chatCategory;
    } else if (isConfirmedNewMessage) {
      nextChatCategory = incoming.chatCategory;
    } else {
      nextChatCategory = existing.chatCategory;
    }
  }

  let countInfo: TicketChatCountInfo | undefined;
  if (existing.id && options?.countInfoByTicketId) {
    const prevInfo = options.countInfoByTicketId.get(existing.id);
    const observedCount = options.observedCount ?? prevInfo?.observedCount ?? 0;
    countInfo = {
      count: nextCount,
      source: nextSource,
      isExact: nextSource === 'server_exact',
      observedCount
    };
  }

  const changed =
    nextCount !== existing.chatMessagesCount ||
    nextLastMessageAt !== existing.lastMessageAt ||
    nextSnippet !== existing.lastMessageSnippet ||
    nextChatCategory !== existing.chatCategory;

  const ticket = changed
    ? {
        ...existing,
        chatMessagesCount: nextCount,
        lastMessageAt: nextLastMessageAt,
        lastMessageSnippet: nextSnippet,
        chatCategory: nextChatCategory
      }
    : existing;

  return { ticket, countInfo };
}

export function mergeTicketChatMetadataMonotonic(
  existing: Ticket,
  incoming: Partial<Ticket>,
  options?: MergeTicketChatMetadataOptions
): Ticket {
  const { ticket, countInfo } = computeTicketChatMetadataMonotonic(existing, incoming, options);
  if (
    existing.id &&
    countInfo &&
    options?.countInfoByTicketId &&
    options.mutateCountInfo !== false &&
    options.countInfoByTicketId instanceof Map
  ) {
    (options.countInfoByTicketId as Map<string, TicketChatCountInfo>).set(existing.id, countInfo);
  }
  return ticket;
}

export interface SyncTicketsMetadataOptions {
  countInfoByTicketId?: ReadonlyMap<string, TicketChatCountInfo>;
  ledger?: ProcessedChatMessageLedger;
  /**
   * Precomputed per-message ledger outcomes captured OUTSIDE React state updaters.
   * Keyed by `getProcessedMessageOutcomeKey(msg)`, `id:<id>`, or `client:<clientMessageId>`.
   */
  messageOutcomes?: ReadonlyMap<string, ProcessedMessageRecordOutcome>;
  /** Tickets known to have only partial history loaded in memory */
  partialHistoryTicketIds?: ReadonlySet<string>;
  /**
   * Tickets confirmed to have complete history loaded in memory (e.g., server returned `hasMore: false`).
   * When provided, any ticket NOT present in this set is treated as incomplete/unknown rather than
   * assuming completeness just because `partialHistoryTicketIds` is empty.
   */
  completeHistoryTicketIds?: ReadonlySet<string>;
  /**
   * When false, `countInfoByTicketId` is treated as read-only and never mutated.
   * Always set to `false` inside React state updaters (StrictMode safety).
   */
  mutateCountInfo?: boolean;
}

export interface TicketMetadataReconciliationResult {
  tickets: Ticket[];
  countInfoUpdates: Map<string, TicketChatCountInfo>;
  chatMetaUpdates: Map<string, TicketChatMetadataFields>;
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
 * Pure computation of synchronized ticket metadata from incoming persisted messages.
 * NEVER mutates `tickets`, `options.countInfoByTicketId`, or any ledger.
 */
export function computeSyncedTicketsMetadataFromMessages(
  tickets: Ticket[],
  incomingMessages: TicketMessage[],
  mergedMessages: TicketMessage[],
  options?: Omit<SyncTicketsMetadataOptions, 'ledger' | 'mutateCountInfo'>
): TicketMetadataReconciliationResult {
  const countInfoUpdates = new Map<string, TicketChatCountInfo>();
  const chatMetaUpdates = new Map<string, TicketChatMetadataFields>();

  if (!Array.isArray(tickets) || tickets.length === 0) {
    return { tickets, countInfoUpdates, chatMetaUpdates };
  }
  if (!Array.isArray(incomingMessages) || incomingMessages.length === 0) {
    return { tickets, countInfoUpdates, chatMetaUpdates };
  }

  const persistedIncoming = incomingMessages.filter(m => m && !isOptimisticDraftMessage(m));
  if (persistedIncoming.length === 0) {
    return { tickets, countInfoUpdates, chatMetaUpdates };
  }

  const { idToIdx, woToIdx } = buildTicketIndexLookups(tickets);

  // Group latest persisted incoming message per ticket index (pure — no ledger mutation)
  const latestByIdx = new Map<number, TicketMessage>();
  for (const m of persistedIncoming) {
    const idx = resolveTicketIndexForMessage(m, idToIdx, woToIdx);
    if (idx < 0) continue;
    const prevLatest = latestByIdx.get(idx);
    latestByIdx.set(idx, prevLatest ? pickPreferredLatestMessage(prevLatest, m) : m);
  }
  if (latestByIdx.size === 0) {
    return { tickets, countInfoUpdates, chatMetaUpdates };
  }

  // Count unique persisted messages per affected ticket index from deduplicated mergedMessages
  // Unify id and clientMessageId via a canonical union map so a message is never counted twice
  const uniqueCountByIdx = new Map<number, number>();
  const idSetByIdx = new Map<number, Set<string>>();
  const clientSetByIdx = new Map<number, Set<string>>();

  for (const m of mergedMessages) {
    if (!m || isOptimisticDraftMessage(m)) continue;
    const idx = resolveTicketIndexForMessage(m, idToIdx, woToIdx);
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

    const seenId = Boolean(rawId && ids.has(rawId));
    const seenClient = Boolean(rawClient && clients.has(rawClient));
    if (rawId) ids.add(rawId);
    if (rawClient) clients.add(rawClient);

    if (!seenId && !seenClient) {
      uniqueCountByIdx.set(idx, (uniqueCountByIdx.get(idx) || 0) + 1);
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
    const isExplicitlyPartial = Boolean(
      existingTicket.id && options?.partialHistoryTicketIds?.has(existingTicket.id)
    );
    const isConfirmedComplete = options?.completeHistoryTicketIds
      ? Boolean(existingTicket.id && options.completeHistoryTicketIds.has(existingTicket.id))
      : !isExplicitlyPartial;
    const isPartialHistory = isExplicitlyPartial || !isConfirmedComplete;
    const prevInfo = existingTicket.id
      ? options?.countInfoByTicketId?.get(existingTicket.id)
      : undefined;
    const existingSource: TicketChatCountSource =
      prevInfo && existingCount <= prevInfo.count ? prevInfo.source : 'unknown';

    const isStrictlyNewer = incomingLastMs > existingLastMs;
    const hasNewEvidenceBeyondExactSnapshot =
      isStrictlyNewer || (existingLastMs === 0 && existingCount > 0 && observedCount > 0);

    // Never replace a higher server count with a smaller in-memory lower-bound.
    // For partial/unverified history tickets, keep the existing count rather than guessing +1,
    // and downgrade any prior `server_exact` marker when proven newer messages arrive.
    const nextCount = isPartialHistory
      ? Math.max(existingCount, 0)
      : Math.max(existingCount, observedCount);

    let nextSource: TicketChatCountSource = existingSource;
    if (!isPartialHistory && observedCount > existingCount) {
      nextSource = 'memory_lower_bound';
    } else if (
      isPartialHistory &&
      existingSource === 'server_exact' &&
      hasNewEvidenceBeyondExactSnapshot
    ) {
      nextSource = 'memory_lower_bound';
    }

    if (existingTicket.id && options?.countInfoByTicketId) {
      countInfoUpdates.set(existingTicket.id, {
        count: nextCount,
        source: nextSource,
        isExact: nextSource === 'server_exact',
        observedCount
      });
    }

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

    const latestValidCategory = normalizeValidChatCategory(latestMsg.category);
    const outcomeLookupKey = getProcessedMessageOutcomeKey(latestMsg);
    const msgOutcome =
      (outcomeLookupKey ? options?.messageOutcomes?.get(outcomeLookupKey) : undefined) ||
      (latestMsg.clientMessageId
        ? options?.messageOutcomes?.get(`client:${String(latestMsg.clientMessageId).trim()}`)
        : undefined) ||
      (latestMsg.id ? options?.messageOutcomes?.get(`id:${String(latestMsg.id).trim()}`) : undefined);

    let nextChatCategory = existingTicket.chatCategory;
    if (latestValidCategory) {
      const catResult = computeTicketChatMetadataMonotonic(
        existingTicket,
        {
          chatCategory: latestValidCategory,
          ...(latestMsg.timestamp ? { lastMessageAt: latestMsg.timestamp } : {})
        },
        {
          categoryContext: {
            messageId: latestMsg.id,
            clientMessageId: latestMsg.clientMessageId,
            origin: msgOutcome?.isCategoryEnrichment
              ? 'same_message_enrichment'
              : msgOutcome?.isNewlyProcessed
              ? 'new_message'
              : msgOutcome
              ? 'replay'
              : 'unknown',
            isNewlyProcessed: msgOutcome?.isNewlyProcessed,
            isCategoryEnrichment: msgOutcome?.isCategoryEnrichment,
            isReplay: msgOutcome
              ? !msgOutcome.isNewlyProcessed && !msgOutcome.isCategoryEnrichment
              : false
          }
        }
      );
      nextChatCategory = catResult.ticket.chatCategory;
    }

    const changed =
      nextCount !== existingCount ||
      nextLastMessageAt !== existingTicket.lastMessageAt ||
      nextSnippet !== existingTicket.lastMessageSnippet ||
      nextChatCategory !== existingTicket.chatCategory;

    if (changed) {
      if (!nextTickets) nextTickets = [...tickets];
      const updatedTicket: Ticket = {
        ...existingTicket,
        chatMessagesCount: nextCount,
        lastMessageAt: nextLastMessageAt,
        lastMessageSnippet: nextSnippet,
        chatCategory: nextChatCategory
      };
      nextTickets[idx] = updatedTicket;
      if (existingTicket.id) {
        chatMetaUpdates.set(existingTicket.id, toChatMetaFields(updatedTicket));
      }
    }
  }

  return { tickets: nextTickets || tickets, countInfoUpdates, chatMetaUpdates };
}

/**
 * Synchronizes ticket metadata (lastMessageAt, lastMessageSnippet, chatMessagesCount)
 * from incoming persisted messages without double-counting duplicates or regressing older state.
 * Preserves existing server counts when memory only holds a partial history lower-bound.
 *
 * For React StrictMode safety inside `setTickets(prev => ...)`, omit `ledger` and set
 * `mutateCountInfo: false` (record into the ledger and commit countInfo outside the updater).
 */
export function syncTicketsMetadataFromMessages(
  tickets: Ticket[],
  incomingMessages: TicketMessage[],
  mergedMessages: TicketMessage[],
  options?: SyncTicketsMetadataOptions
): Ticket[] {
  const messageOutcomes = options?.ledger
    ? recordMessagesWithCategoryOutcomes(options.ledger, tickets, incomingMessages)
    : options?.messageOutcomes;
  const result = computeSyncedTicketsMetadataFromMessages(tickets, incomingMessages, mergedMessages, {
    countInfoByTicketId: options?.countInfoByTicketId,
    messageOutcomes,
    partialHistoryTicketIds: options?.partialHistoryTicketIds,
    completeHistoryTicketIds: options?.completeHistoryTicketIds
  });
  if (
    options?.countInfoByTicketId &&
    options.mutateCountInfo !== false &&
    options.countInfoByTicketId instanceof Map
  ) {
    const targetMap = options.countInfoByTicketId as Map<string, TicketChatCountInfo>;
    for (const [id, info] of result.countInfoUpdates.entries()) {
      targetMap.set(id, info);
    }
  }
  return result.tickets;
}

export interface ReconcileSendTicketMessageParams {
  tickets: Ticket[];
  ticketId: string;
  savedMessage: TicketMessage;
  mergedMessages: TicketMessage[];
  serverTicket?: Partial<Ticket> | null;
  deduplicated?: boolean;
  effectiveCategory?: string;
  /**
   * Precomputed deduplication result captured from `ledger.recordWithOutcome(...)` OUTSIDE React state updaters.
   * When provided, the helper never touches `ledger` and remains 100% pure across StrictMode replays.
   */
  isNewlyProcessed?: boolean;
  /**
   * Precomputed flag indicating the same message identity was previously recorded WITHOUT a valid category
   * (e.g., SSE-first without category) and this HTTP response supplies its first valid category.
   */
  isCategoryEnrichment?: boolean;
  /** Optional flag indicating the previously recorded message identity already had a valid category. */
  hadPriorValidCategory?: boolean;
  ledger?: ProcessedChatMessageLedger;
  countInfoByTicketId?: ReadonlyMap<string, TicketChatCountInfo>;
  partialHistoryTicketIds?: ReadonlySet<string>;
  completeHistoryTicketIds?: ReadonlySet<string>;
  /**
   * Explicit provenance of `serverTicket.chatMessagesCount` (from backend response metadata).
   * `server_exact` is ONLY accepted when `serverCountSource === 'server_exact'` AND
   * `serverCountIsExact === true`. Missing or unverified metadata defaults to `'unknown'`.
   */
  serverCountSource?: TicketChatCountSource;
  serverCountIsExact?: boolean;
  /** Optional authoritative count returned explicitly by the backend endpoint. */
  serverAuthoritativeCount?: number | null;
  /**
   * When false, `countInfoByTicketId` is treated as read-only and never mutated.
   * Always set to `false` inside React state updaters (StrictMode safety).
   */
  mutateCountInfo?: boolean;
}

/**
 * Pure reconciliation of ticket chat metadata after an HTTP `sendTicketMessage` response.
 * NEVER mutates `tickets`, `countInfoByTicketId`, or any ledger.
 */
export function computeSendTicketMessageReconciliation(
  params: Omit<ReconcileSendTicketMessageParams, 'ledger' | 'mutateCountInfo'> & {
    isNewlyProcessed: boolean;
  }
): TicketMetadataReconciliationResult {
  const {
    tickets,
    ticketId,
    savedMessage,
    mergedMessages,
    serverTicket,
    deduplicated,
    effectiveCategory,
    isNewlyProcessed,
    isCategoryEnrichment,
    hadPriorValidCategory,
    serverCountSource,
    serverCountIsExact,
    serverAuthoritativeCount,
    countInfoByTicketId,
    partialHistoryTicketIds,
    completeHistoryTicketIds
  } = params;

  const countInfoUpdates = new Map<string, TicketChatCountInfo>();
  const chatMetaUpdates = new Map<string, TicketChatMetadataFields>();
  const workingCountInfo = countInfoByTicketId ? new Map(countInfoByTicketId) : undefined;

  // Use explicit effectiveCategory when supplied; otherwise fall back to savedMessage.category
  const hasExplicitEffectiveCategory = Boolean(String(effectiveCategory || '').trim());
  const resolvedIncomingCategory = hasExplicitEffectiveCategory
    ? normalizeValidChatCategory(effectiveCategory)
    : normalizeValidChatCategory(savedMessage.category);

  const isReplay = Boolean(
    deduplicated || (!isNewlyProcessed && !isCategoryEnrichment && hadPriorValidCategory !== false)
  );
  // If caller explicitly passed isCategoryEnrichment=true (from ledger.recordWithOutcome),
  // allow reconciling the HTTP category even when SSE recorded the message id/clientMessageId first.
  const canEnrichFromHttp = Boolean(isCategoryEnrichment) && Boolean(resolvedIncomingCategory);
  const categoryContext: TicketChatCategoryContext = {
    messageId: savedMessage.id,
    clientMessageId: savedMessage.clientMessageId,
    isNewlyProcessed,
    isCategoryEnrichment: canEnrichFromHttp,
    isReplay: canEnrichFromHttp ? false : isReplay,
    origin: canEnrichFromHttp
      ? 'same_message_enrichment'
      : deduplicated || (!isNewlyProcessed && !canEnrichFromHttp)
      ? 'replay'
      : serverTicket
      ? 'server_authoritative'
      : 'new_message'
  };

  if (serverTicket) {
    const isAuthoritativeServerCount =
      serverCountSource === 'server_exact' && serverCountIsExact === true;
    const resolvedIncomingCountSource: TicketChatCountSource = isAuthoritativeServerCount
      ? 'server_exact'
      : serverCountSource === 'memory_lower_bound' || serverCountSource === 'optimistic'
      ? serverCountSource
      : 'unknown';
    const hasExplicitAuthoritativeCount =
      isAuthoritativeServerCount &&
      typeof serverAuthoritativeCount === 'number' &&
      Number.isFinite(serverAuthoritativeCount) &&
      serverAuthoritativeCount >= 0;

    const serverHasValidCategory = Boolean(normalizeValidChatCategory(serverTicket.chatCategory));
    const incomingWithMeta: Partial<Ticket> = {
      ...serverTicket,
      ...(resolvedIncomingCategory && !serverHasValidCategory
        ? { chatCategory: resolvedIncomingCategory }
        : {}),
      ...(hasExplicitAuthoritativeCount
        ? { chatMessagesCount: Math.floor(serverAuthoritativeCount as number) }
        : {})
    };
    const nextTickets = tickets.map(t => {
      if (t.id !== ticketId) return t;
      const { ticket: updated, countInfo } = computeTicketChatMetadataMonotonic(
        t,
        incomingWithMeta,
        {
          incomingSource: resolvedIncomingCountSource,
          countInfoByTicketId: workingCountInfo,
          categoryContext
        }
      );
      if (countInfo) {
        countInfoUpdates.set(ticketId, countInfo);
      }
      if (updated !== t) {
        chatMetaUpdates.set(ticketId, toChatMetaFields(updated));
      }
      return updated;
    });
    return { tickets: nextTickets, countInfoUpdates, chatMetaUpdates };
  }

  // No authoritative server ticket in response:
  // Synchronize metadata using deduplicated mergedMessages (lower-bound only, never blind +1).
  const syncResult = computeSyncedTicketsMetadataFromMessages(
    tickets,
    [savedMessage],
    mergedMessages,
    {
      countInfoByTicketId: workingCountInfo,
      partialHistoryTicketIds,
      completeHistoryTicketIds
    }
  );
  let nextTickets = syncResult.tickets;
  for (const [id, info] of syncResult.countInfoUpdates.entries()) {
    countInfoUpdates.set(id, info);
    workingCountInfo?.set(id, info);
  }
  for (const [id, meta] of syncResult.chatMetaUpdates.entries()) {
    chatMetaUpdates.set(id, meta);
  }

  // Apply valid category when:
  // - message is newly processed and not deduplicated, OR
  // - message was recorded earlier by SSE without a valid category and HTTP supplies its first valid category
  // Always guarded by deterministic timestamp/identity rules without touching chatMessagesCount or non-chat fields.
  const shouldApplyCategory =
    Boolean(resolvedIncomingCategory) &&
    ((!deduplicated && isNewlyProcessed) || canEnrichFromHttp);

  if (shouldApplyCategory && resolvedIncomingCategory) {
    nextTickets = nextTickets.map(t => {
      if (t.id !== ticketId) return t;
      const { ticket: updated, countInfo } = computeTicketChatMetadataMonotonic(
        t,
        {
          chatCategory: resolvedIncomingCategory,
          ...(savedMessage.timestamp ? { lastMessageAt: savedMessage.timestamp } : {})
        },
        {
          countInfoByTicketId: workingCountInfo,
          categoryContext
        }
      );
      if (countInfo) {
        countInfoUpdates.set(ticketId, countInfo);
      }
      if (updated !== t) {
        chatMetaUpdates.set(ticketId, toChatMetaFields(updated));
      }
      return updated;
    });
  }

  return { tickets: nextTickets, countInfoUpdates, chatMetaUpdates };
}

/**
 * Reconciles ticket chat metadata after an HTTP sendTicketMessage response.
 * Guarantees order-independence with SSE, idempotency on retries, safe SSE-first then HTTP-second
 * category enrichment, and never blindly does count + 1 when the message identity (id or clientMessageId)
 * was already processed or history is partial.
 *
 * For React StrictMode safety inside `setTickets(prev => ...)`, pass precomputed `isNewlyProcessed`
 * and `isCategoryEnrichment`, omit `ledger`, and set `mutateCountInfo: false`.
 */
export function reconcileSendTicketMessageMetadata(
  params: ReconcileSendTicketMessageParams
): Ticket[] {
  const hasExplicitEffectiveCategory = Boolean(String(params.effectiveCategory || '').trim());
  const candidateCategory = hasExplicitEffectiveCategory
    ? normalizeValidChatCategory(params.effectiveCategory)
    : normalizeValidChatCategory(params.savedMessage.category);

  let isNewlyProcessed: boolean;
  let isCategoryEnrichment = params.isCategoryEnrichment;
  let hadPriorValidCategory = params.hadPriorValidCategory;

  if (params.isNewlyProcessed !== undefined) {
    isNewlyProcessed = params.isNewlyProcessed;
  } else if (params.ledger) {
    const outcome = params.ledger.recordWithOutcome(
      params.ticketId,
      params.savedMessage,
      candidateCategory
    );
    isNewlyProcessed = outcome.isNewlyProcessed;
    if (isCategoryEnrichment === undefined) {
      isCategoryEnrichment = outcome.isCategoryEnrichment;
    }
    if (hadPriorValidCategory === undefined) {
      hadPriorValidCategory = outcome.hadPriorValidCategory;
    }
  } else {
    isNewlyProcessed = false;
  }

  const result = computeSendTicketMessageReconciliation({
    tickets: params.tickets,
    ticketId: params.ticketId,
    savedMessage: params.savedMessage,
    mergedMessages: params.mergedMessages,
    serverTicket: params.serverTicket,
    deduplicated: params.deduplicated,
    effectiveCategory: params.effectiveCategory,
    isNewlyProcessed,
    isCategoryEnrichment,
    hadPriorValidCategory,
    serverCountSource: params.serverCountSource,
    serverCountIsExact: params.serverCountIsExact,
    serverAuthoritativeCount: params.serverAuthoritativeCount,
    countInfoByTicketId: params.countInfoByTicketId,
    partialHistoryTicketIds: params.partialHistoryTicketIds,
    completeHistoryTicketIds: params.completeHistoryTicketIds
  });

  if (
    params.countInfoByTicketId &&
    params.mutateCountInfo !== false &&
    params.countInfoByTicketId instanceof Map
  ) {
    const targetMap = params.countInfoByTicketId as Map<string, TicketChatCountInfo>;
    for (const [id, info] of result.countInfoUpdates.entries()) {
      targetMap.set(id, info);
    }
  }

  return result.tickets;
}

export interface ReconcileKendalaReportParams {
  tickets: Ticket[];
  ticketId: string;
  serverTicket?: Partial<Ticket> | null;
  messageEntry?: TicketMessage | null;
  mergedMessages?: TicketMessage[];
  /**
   * Precomputed deduplication result captured from `ledger.record(...)` OUTSIDE React state updaters.
   * When provided, the helper never touches `ledger` and remains 100% pure across StrictMode replays.
   */
  isNewlyProcessed?: boolean;
  ledger?: ProcessedChatMessageLedger;
  countInfoByTicketId?: ReadonlyMap<string, TicketChatCountInfo>;
  partialHistoryTicketIds?: ReadonlySet<string>;
  completeHistoryTicketIds?: ReadonlySet<string>;
  /**
   * When false, `countInfoByTicketId` is treated as read-only and never mutated.
   * Always set to `false` inside React state updaters (StrictMode safety).
   */
  mutateCountInfo?: boolean;
}

/**
 * Pure reconciliation of ticket state and chat metadata after a successful
 * `POST /api/tickets/:id/kendala-report`.
 * NEVER mutates `tickets`, `countInfoByTicketId`, or any ledger.
 */
export function computeKendalaReportReconciliation(
  params: Omit<ReconcileKendalaReportParams, 'ledger' | 'mutateCountInfo'> & {
    isNewlyProcessed: boolean;
  }
): TicketMetadataReconciliationResult {
  const {
    tickets,
    ticketId,
    serverTicket,
    messageEntry,
    mergedMessages,
    isNewlyProcessed,
    countInfoByTicketId,
    partialHistoryTicketIds,
    completeHistoryTicketIds
  } = params;

  const countInfoUpdates = new Map<string, TicketChatCountInfo>();
  const chatMetaUpdates = new Map<string, TicketChatMetadataFields>();
  const workingCountInfo = countInfoByTicketId ? new Map(countInfoByTicketId) : undefined;

  let nextTickets = tickets;

  if (serverTicket && serverTicket.id) {
    nextTickets = nextTickets.map(t => {
      if (t.id !== ticketId) return t;
      const { ticket: mergedChat, countInfo } = computeTicketChatMetadataMonotonic(
        t,
        serverTicket,
        {
          incomingSource: 'unknown',
          countInfoByTicketId: workingCountInfo
        }
      );
      if (countInfo) {
        countInfoUpdates.set(ticketId, countInfo);
        workingCountInfo?.set(ticketId, countInfo);
      }
      const updatedTicket: Ticket = {
        ...t,
        ...serverTicket,
        chatMessagesCount: mergedChat.chatMessagesCount,
        lastMessageAt: mergedChat.lastMessageAt,
        lastMessageSnippet: mergedChat.lastMessageSnippet,
        chatCategory: mergedChat.chatCategory
      };
      chatMetaUpdates.set(ticketId, toChatMetaFields(updatedTicket));
      return updatedTicket;
    });
  }

  const hasValidMsgIdentity = Boolean(
    messageEntry &&
      !isOptimisticDraftMessage(messageEntry) &&
      (String(messageEntry.id || '').trim() || String(messageEntry.clientMessageId || '').trim())
  );

  if (hasValidMsgIdentity && messageEntry) {
    const normalizedMsg: TicketMessage = {
      ...messageEntry,
      deliveryStatus: messageEntry.deliveryStatus || 'sent'
    };
    const syncResult = computeSyncedTicketsMetadataFromMessages(
      nextTickets,
      [normalizedMsg],
      mergedMessages || [normalizedMsg],
      {
        countInfoByTicketId: workingCountInfo,
        partialHistoryTicketIds,
        completeHistoryTicketIds
      }
    );
    nextTickets = syncResult.tickets;
    for (const [id, info] of syncResult.countInfoUpdates.entries()) {
      countInfoUpdates.set(id, info);
      workingCountInfo?.set(id, info);
    }
    for (const [id, meta] of syncResult.chatMetaUpdates.entries()) {
      chatMetaUpdates.set(id, meta);
    }

    const msgCategory = normalizeValidChatCategory(normalizedMsg.category);
    if (msgCategory && isNewlyProcessed) {
      nextTickets = nextTickets.map(t => {
        if (t.id !== ticketId) return t;
        const { ticket: updated, countInfo } = computeTicketChatMetadataMonotonic(
          t,
          {
            chatCategory: msgCategory,
            ...(normalizedMsg.timestamp ? { lastMessageAt: normalizedMsg.timestamp } : {})
          },
          {
            countInfoByTicketId: workingCountInfo,
            categoryContext: {
              messageId: normalizedMsg.id,
              clientMessageId: normalizedMsg.clientMessageId,
              isNewlyProcessed,
              isReplay: !isNewlyProcessed,
              origin: isNewlyProcessed ? 'new_message' : 'replay'
            }
          }
        );
        if (countInfo) {
          countInfoUpdates.set(ticketId, countInfo);
        }
        if (updated !== t) {
          chatMetaUpdates.set(ticketId, toChatMetaFields(updated));
        }
        return updated;
      });
    }
  }

  return { tickets: nextTickets, countInfoUpdates, chatMetaUpdates };
}

/**
 * Reconciles ticket state and chat metadata after a successful `POST /api/tickets/:id/kendala-report`.
 *
 * The backend updates `work_orders` BEFORE inserting the LiveChat `#ISSUE` message, so `serverTicket`
 * updates non-chat workflow fields while chat metadata (`chatMessagesCount`, `lastMessageAt`,
 * `lastMessageSnippet`, `chatCategory`) is merged monotonically and NEVER falsely promoted to `server_exact`.
 *
 * For React StrictMode safety inside `setTickets(prev => ...)`, pass precomputed `isNewlyProcessed`,
 * omit `ledger`, and set `mutateCountInfo: false`.
 */
export function reconcileKendalaReportMetadata(
  params: ReconcileKendalaReportParams
): Ticket[] {
  const hasValidMsgIdentity = Boolean(
    params.messageEntry &&
      !isOptimisticDraftMessage(params.messageEntry) &&
      (String(params.messageEntry.id || '').trim() ||
        String(params.messageEntry.clientMessageId || '').trim())
  );
  const normalizedMsg =
    hasValidMsgIdentity && params.messageEntry
      ? {
          ...params.messageEntry,
          deliveryStatus: params.messageEntry.deliveryStatus || 'sent'
        }
      : null;

  const isNewlyProcessed =
    params.isNewlyProcessed !== undefined
      ? params.isNewlyProcessed
      : normalizedMsg && params.ledger
      ? params.ledger.record(params.ticketId, normalizedMsg)
      : false;

  const result = computeKendalaReportReconciliation({
    tickets: params.tickets,
    ticketId: params.ticketId,
    serverTicket: params.serverTicket,
    messageEntry: params.messageEntry,
    mergedMessages: params.mergedMessages,
    isNewlyProcessed,
    countInfoByTicketId: params.countInfoByTicketId,
    partialHistoryTicketIds: params.partialHistoryTicketIds,
    completeHistoryTicketIds: params.completeHistoryTicketIds
  });

  if (
    params.countInfoByTicketId &&
    params.mutateCountInfo !== false &&
    params.countInfoByTicketId instanceof Map
  ) {
    const targetMap = params.countInfoByTicketId as Map<string, TicketChatCountInfo>;
    for (const [id, info] of result.countInfoUpdates.entries()) {
      targetMap.set(id, info);
    }
  }

  return result.tickets;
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

