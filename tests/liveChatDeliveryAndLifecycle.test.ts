import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ChatAttachment, Ticket, TicketMessage } from '../src/types/index.ts';
import {
  applyDraftAttachmentUpdateForTicket,
  applyPendingChatMetaOverlay,
  captureChatMetadataSnapshot,
  classifyHistoryResponseCompleteness,
  computeKendalaReportReconciliation,
  computeSendTicketMessageReconciliation,
  computeSyncedTicketsMetadataFromMessages,
  computeTicketChatMetadataMonotonic,
  createPreviewUrlRegistry,
  createProcessedChatMessageLedger,
  createTicketMessagesSnapshotStore,
  DEFAULT_LEDGER_MAX_ENTRIES_PER_TICKET,
  DEFAULT_LEDGER_MAX_TICKETS,
  DEFAULT_LEDGER_MAX_TOTAL_ENTRIES,
  formatMessageMetadataSnippet,
  getAuthoritativeChatMessageCount,
  isPreviewUrlStillReferencedInComposer,
  isTicketRefreshStillCurrent,
  mergeTicketChatMetadataMonotonic,
  mergeTicketMessagesSafe,
  reconcileKendalaReportMetadata,
  reconcileSendTicketMessageMetadata,
  recordMessagesInProcessedLedger,
  recordMessagesWithCategoryOutcomes,
  resolveDraftAfterTicketSend,
  resolvePaginationBeforeTarget,
  syncTicketsMetadataFromMessages,
  type TicketChatCountInfo,
  type TicketChatMetadataFields
} from '../src/components/chat/liveChatStateHelpers.ts';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: overrides.id || 'tkt-1',
    woNumber: overrides.woNumber || 'WO-1001',
    customerName: overrides.customerName || 'Pelanggan Test',
    address: overrides.address || 'Jl. Test',
    area: overrides.area || 'JAKARTA',
    approvalStatus: overrides.approvalStatus || 'BUTUH APPROVAL',
    assignedTo: overrides.assignedTo || 'inst-1',
    installerId: overrides.installerId || 'inst-1',
    installerName: overrides.installerName || 'Teknisi A',
    chatMessagesCount: overrides.chatMessagesCount ?? 0,
    lastMessageAt: overrides.lastMessageAt,
    lastMessageSnippet: overrides.lastMessageSnippet,
    createdAt: overrides.createdAt || '2026-12-21T01:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-12-21T01:00:00.000Z',
    ...overrides
  } as Ticket;
}

function makeMessage(overrides: Partial<TicketMessage> = {}): TicketMessage {
  return {
    id: overrides.id || 'msg-1',
    ticketId: overrides.ticketId || 'tkt-1',
    woNumber: overrides.woNumber || 'WO-1001',
    senderId: overrides.senderId || 'user-1',
    senderName: overrides.senderName || 'Sender',
    senderRole: overrides.senderRole || 'installer',
    text: overrides.text ?? 'Halo lapangan',
    attachments: overrides.attachments || [],
    timestamp: overrides.timestamp || '2026-12-21T02:00:00.000Z',
    deliveredTo: overrides.deliveredTo || ['user-1'],
    readBy: overrides.readBy || ['user-1'],
    deliveryStatus: overrides.deliveryStatus || 'sent',
    ...overrides
  };
}

function makeAttachment(overrides: Partial<ChatAttachment> = {}): ChatAttachment {
  return {
    id: overrides.id || 'att-1',
    type: 'image',
    url: overrides.url || 'blob:http://localhost/att-1',
    fileName: overrides.fileName || 'foto.jpg',
    fileSize: overrides.fileSize ?? 1024,
    mimeType: overrides.mimeType || 'image/jpeg',
    uploadStatus: overrides.uploadStatus || 'uploaded',
    ...overrides
  };
}

// ============================================================================
// PART 1: PURE HELPER UNIT TESTS
// ============================================================================
describe('Unit Tests — Refresh Lifecycle, Deduplication, Metadata, Drafts & Preview URLs', () => {
  // 1. Dua tiket refresh bersamaan
  test('Scenario 1: concurrent refreshes for ticket A and ticket B remain valid per ticket', () => {
    const seqByTicket = new Map<string, number>();
    let globalSeq = 0;
    const sessionEpoch = 1;

    const reqA = ++globalSeq;
    seqByTicket.set('tkt-A', reqA);

    const reqB = ++globalSeq;
    seqByTicket.set('tkt-B', reqB);

    assert.equal(
      isTicketRefreshStillCurrent({
        signalAborted: false,
        apiCancelled: false,
        capturedSessionEpoch: sessionEpoch,
        currentSessionEpoch: sessionEpoch,
        latestSeqForTicket: seqByTicket.get('tkt-A'),
        requestSeq: reqA
      }),
      true
    );

    assert.equal(
      isTicketRefreshStillCurrent({
        signalAborted: false,
        apiCancelled: false,
        capturedSessionEpoch: sessionEpoch,
        currentSessionEpoch: sessionEpoch,
        latestSeqForTicket: seqByTicket.get('tkt-B'),
        requestSeq: reqB
      }),
      true
    );

    assert.equal(
      isTicketRefreshStillCurrent({
        signalAborted: false,
        apiCancelled: false,
        capturedSessionEpoch: sessionEpoch,
        currentSessionEpoch: sessionEpoch + 1,
        latestSeqForTicket: seqByTicket.get('tkt-A'),
        requestSeq: reqA
      }),
      false
    );
  });

  // 2. Request lama selesai setelah request terbaru (tiket yang sama)
  test('Scenario 2: stale refresh response for the same ticket is rejected', () => {
    const seqByTicket = new Map<string, number>();
    let globalSeq = 0;
    const sessionEpoch = 1;

    const oldReqA = ++globalSeq;
    seqByTicket.set('tkt-A', oldReqA);

    const newReqA = ++globalSeq;
    seqByTicket.set('tkt-A', newReqA);

    assert.equal(
      isTicketRefreshStillCurrent({
        capturedSessionEpoch: sessionEpoch,
        currentSessionEpoch: sessionEpoch,
        latestSeqForTicket: seqByTicket.get('tkt-A'),
        requestSeq: oldReqA
      }),
      false
    );
    assert.equal(
      isTicketRefreshStillCurrent({
        capturedSessionEpoch: sessionEpoch,
        currentSessionEpoch: sessionEpoch,
        latestSeqForTicket: seqByTicket.get('tkt-A'),
        requestSeq: newReqA
      }),
      true
    );
  });

  // 3. AbortController & reconnect request lifecycle (behavioral simulation without jsdom)
  test('Scenario 3b: AbortController cancels stale ticket switch request and reconnect starts fresh lifecycle', async () => {
    const seqByTicket = new Map<string, number>();
    let globalSeq = 0;
    const sessionEpoch = 1;

    const runRefreshLifecycle = (
      ticketId: string,
      signal: AbortSignal,
      delayMs: number,
      outcome: 'ok' | 'error'
    ): Promise<{ ok: boolean; aborted: boolean; error?: string; ticketId: string }> => {
      const reqSeq = ++globalSeq;
      seqByTicket.set(ticketId, reqSeq);
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          const valid = isTicketRefreshStillCurrent({
            signalAborted: signal.aborted,
            capturedSessionEpoch: sessionEpoch,
            currentSessionEpoch: sessionEpoch,
            latestSeqForTicket: seqByTicket.get(ticketId),
            requestSeq: reqSeq
          });
          if (!valid) {
            resolve({ ok: false, aborted: true, ticketId });
            return;
          }
          if (outcome === 'error') {
            resolve({ ok: false, aborted: false, error: 'Server 503', ticketId });
          } else {
            resolve({ ok: true, aborted: false, ticketId });
          }
        }, delayMs);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve({ ok: false, aborted: true, ticketId });
          },
          { once: true }
        );
      });
    };

    const controller1 = new AbortController();
    const loadingStates: Array<{ label: string; loading: boolean; error: string | null }> = [];

    const req1 = runRefreshLifecycle('tkt-A', controller1.signal, 40, 'ok').then(res => {
      // Mirrors component guard: stop loading before treating aborted separately from error
      loadingStates.push({ label: 'req1', loading: false, error: null });
      if (res.aborted) return res;
      if (!res.ok) loadingStates.push({ label: 'req1-err', loading: false, error: res.error || null });
      return res;
    });

    // Switch / reconnect cancels controller1 and starts controller2
    controller1.abort();
    const controller2 = new AbortController();
    const req2 = runRefreshLifecycle('tkt-A', controller2.signal, 15, 'ok').then(res => {
      loadingStates.push({ label: 'req2', loading: false, error: null });
      return res;
    });
    const [r1, r2] = await Promise.all([req1, req2]);

    // Subsequent reconnect returns a real server error (must be distinguishable from abort)
    const controller3 = new AbortController();
    const r3 = await runRefreshLifecycle('tkt-A', controller3.signal, 25, 'error').then(res => {
      loadingStates.push({ label: 'req3', loading: false, error: res.aborted ? null : res.error || null });
      return res;
    });
    assert.equal(r1.aborted, true);
    assert.equal(r1.ok, false);
    assert.equal(r2.aborted, false);
    assert.equal(r2.ok, true);
    assert.equal(r3.aborted, false);
    assert.equal(r3.ok, false);
    assert.equal(r3.error, 'Server 503');
    assert.ok(loadingStates.every(s => s.loading === false));
    assert.equal(loadingStates.find(s => s.label === 'req1')?.error, null);
    assert.equal(loadingStates.find(s => s.label === 'req3')?.error, 'Server 503');
  });

  // 4. Perpindahan tiket saat pengiriman pesan berlangsung (real draft state behavior)
  test('Scenario 4: switching tickets during sendTicketMessage cleans sent ticket draft without touching active ticket composer', () => {
    const attA1 = makeAttachment({ id: 'att-a1', url: 'blob:http://localhost/a1' });
    const attA2 = makeAttachment({ id: 'att-a2', url: 'blob:http://localhost/a2' });
    const attB1 = makeAttachment({ id: 'att-b1', url: 'blob:http://localhost/b1' });

    const drafts = new Map<string, { text: string; attachments: ChatAttachment[] }>([
      ['tkt-A', { text: 'Pesan A', attachments: [attA1] }],
      ['tkt-B', { text: 'Draft B aktif', attachments: [attB1] }]
    ]);

    // User switched to tkt-B while tkt-A send was in-flight
    const switchedResult = resolveDraftAfterTicketSend({
      sendTicketId: 'tkt-A',
      currentTicketId: 'tkt-B',
      sentText: 'Pesan A',
      sentAttachmentIds: new Set(['att-a1']),
      currentAttachments: [attB1],
      draftsByTicket: drafts
    });
    assert.equal(switchedResult.shouldClearActiveInput, false);
    assert.deepEqual(switchedResult.nextActiveAttachments, [attB1]);
    assert.equal(switchedResult.draftsByTicket.has('tkt-A'), false);
    assert.equal(switchedResult.draftsByTicket.get('tkt-B')?.text, 'Draft B aktif');
    assert.deepEqual(switchedResult.draftsByTicket.get('tkt-B')?.attachments, [attB1]);

    // If user typed additional text/attachment on tkt-A before HTTP returned, preserve unsent parts
    const partialDrafts = new Map<string, { text: string; attachments: ChatAttachment[] }>([
      ['tkt-A', { text: 'Pesan A lanjutan', attachments: [attA1, attA2] }],
      ['tkt-B', { text: 'Draft B aktif', attachments: [attB1] }]
    ]);
    const partialResult = resolveDraftAfterTicketSend({
      sendTicketId: 'tkt-A',
      currentTicketId: 'tkt-B',
      sentText: 'Pesan A',
      sentAttachmentIds: new Set(['att-a1']),
      currentAttachments: [attB1],
      draftsByTicket: partialDrafts
    });
    assert.equal(partialResult.shouldClearActiveInput, false);
    assert.equal(partialResult.draftsByTicket.get('tkt-A')?.text, 'Pesan A lanjutan');
    assert.deepEqual(partialResult.draftsByTicket.get('tkt-A')?.attachments, [attA2]);

    // When still viewing tkt-A, active composer clears sent attachment only
    const sameTicketResult = resolveDraftAfterTicketSend({
      sendTicketId: 'tkt-A',
      currentTicketId: 'tkt-A',
      sentText: 'Pesan A',
      sentAttachmentIds: new Set(['att-a1']),
      currentAttachments: [attA1, attA2],
      draftsByTicket: partialDrafts
    });
    assert.equal(sameTicketResult.shouldClearActiveInput, true);
    assert.deepEqual(sameTicketResult.nextActiveAttachments, [attA2]);
    assert.equal(sameTicketResult.draftsByTicket.has('tkt-A'), false);
  });

  // 4b. Attachment upload finishing after switching tickets
  test('Scenario 4b: attachment upload completing after ticket switch updates only targetTicketId draft', () => {
    const tempA = makeAttachment({ id: 'temp-a', url: 'blob:http://localhost/temp-a', uploadStatus: 'uploading' });
    const uploadedA = makeAttachment({ id: 'srv-a', url: '/api/storage/a.jpg', uploadStatus: 'uploaded' });
    const activeB = makeAttachment({ id: 'att-b', url: 'blob:http://localhost/b', uploadStatus: 'uploaded' });

    const drafts = new Map<string, { text: string; attachments: ChatAttachment[] }>([
      ['tkt-A', { text: 'Draft A', attachments: [tempA] }],
      ['tkt-B', { text: 'Draft B', attachments: [activeB] }]
    ]);

    const res = applyDraftAttachmentUpdateForTicket({
      targetTicketId: 'tkt-A',
      currentTicketId: 'tkt-B',
      currentText: 'Draft B',
      currentAttachments: [activeB],
      draftsByTicket: drafts,
      updater: list => list.map(a => (a.id === 'temp-a' ? uploadedA : a))
    });

    assert.equal(res.updatedActive, false);
    assert.deepEqual(res.nextActiveAttachments, [activeB]);
    assert.deepEqual(res.draftsByTicket.get('tkt-B')?.attachments, [activeB]);
    assert.deepEqual(res.draftsByTicket.get('tkt-A')?.attachments, [uploadedA]);
    assert.equal(res.draftsByTicket.get('tkt-A')?.text, 'Draft A');
  });

  // 5. Pengiriman pesan gagal dan retry (idempotensi & clientMessageId stabil)
  test('Scenario 5: optimistic draft transitions to failed, keeps clientMessageId, and upgrades cleanly on retry', () => {
    const clientMsgId = 'cmsg_retry_1';
    const failedDraft = makeMessage({
      id: `optimistic_${clientMsgId}`,
      clientMessageId: clientMsgId,
      text: 'Pesan lapangan retry',
      deliveryStatus: 'failed',
      localError: 'Timeout'
    });

    const afterRefresh = mergeTicketMessagesSafe([failedDraft], [], {
      replaceTicketIds: new Set(['tkt-1']),
      replaceWoNumbers: new Set(['WO-1001'])
    });
    assert.equal(afterRefresh.length, 1);
    assert.equal(afterRefresh[0].id, `optimistic_${clientMsgId}`);
    assert.equal(afterRefresh[0].deliveryStatus, 'failed');

    const persisted = makeMessage({
      id: 'msg_server_99',
      clientMessageId: clientMsgId,
      text: 'Pesan lapangan retry',
      timestamp: '2026-12-21T02:01:00.000Z',
      deliveryStatus: 'sent'
    });
    const afterRetry = mergeTicketMessagesSafe(afterRefresh, [persisted]);
    assert.equal(afterRetry.length, 1);
    assert.equal(afterRetry[0].id, 'msg_server_99');
    assert.equal(afterRetry[0].clientMessageId, clientMsgId);
    assert.equal(afterRetry[0].deliveryStatus, 'sent');
    assert.equal(afterRetry[0].localError, undefined);
  });

  // 6. SSE dan fetch mengembalikan pesan yang sama
  test('Scenario 6: duplicate messages from SSE and Delta Sync/fetch deduplicate by id and clientMessageId', () => {
    const msgA = makeMessage({
      id: 'msg_100',
      clientMessageId: 'cmsg_100',
      text: 'Status ODP aman',
      timestamp: '2026-12-21T03:00:00.000Z',
      deliveredTo: ['u1'],
      readBy: ['u1']
    });
    const msgACopy = makeMessage({
      id: 'msg_100',
      clientMessageId: 'cmsg_100',
      text: 'Status ODP aman',
      timestamp: '2026-12-21T03:00:00.000Z',
      deliveredTo: ['u1', 'u2'],
      readBy: ['u1', 'u2']
    });
    const merged = mergeTicketMessagesSafe([msgA], [msgACopy]);
    assert.equal(merged.length, 1);
    assert.deepEqual(merged[0].deliveredTo, ['u1', 'u2']);
    assert.deepEqual(merged[0].readBy, ['u1', 'u2']);
  });

  // PRIORITY 1: SSE vs HTTP response in BOTH orders + retry + partial history (NO DOUBLE INCREMENT)
  test('Priority 1: SSE before HTTP response never double-increments count (no json.ticket, !deduplicated)', () => {
    const baseTicket = makeTicket({
      id: 'tkt-1',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Pesan 1'
    });
    const msg1 = makeMessage({ id: 'msg-1', timestamp: '2026-12-21T02:00:00.000Z', text: 'Pesan 1' });
    const optimistic = makeMessage({
      id: 'optimistic_cmsg-2',
      clientMessageId: 'cmsg-2',
      timestamp: '2026-12-21T02:04:50.000Z',
      text: 'Pesan 2',
      deliveryStatus: 'sending'
    });
    const persisted = makeMessage({
      id: 'msg-2',
      clientMessageId: 'cmsg-2',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan 2',
      deliveryStatus: 'sent'
    });

    const store = createTicketMessagesSnapshotStore([msg1, optimistic]);
    const ledger = createProcessedChatMessageLedger();
    const countInfo = new Map<string, TicketChatCountInfo>();
    let tickets = [baseTicket];

    // Step 1: SSE arrives FIRST
    const afterSseMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [persisted]));
    tickets = syncTicketsMetadataFromMessages(tickets, [persisted], afterSseMsgs, {
      ledger,
      countInfoByTicketId: countInfo
    });
    assert.equal(tickets[0].chatMessagesCount, 2);
    assert.equal(countInfo.get('tkt-1')?.source, 'memory_lower_bound');
    assert.equal(countInfo.get('tkt-1')?.isExact, false);

    // Step 2: HTTP response arrives SECOND without json.ticket and !deduplicated
    const afterHttpMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [persisted]));
    tickets = reconcileSendTicketMessageMetadata({
      tickets,
      ticketId: 'tkt-1',
      savedMessage: persisted,
      mergedMessages: afterHttpMsgs,
      serverTicket: null,
      deduplicated: false,
      ledger,
      countInfoByTicketId: countInfo
    });
    assert.equal(tickets[0].chatMessagesCount, 2, 'Count MUST stay 2 — no double increment');

    // Step 3: Retry of same message with same clientMessageId
    tickets = reconcileSendTicketMessageMetadata({
      tickets,
      ticketId: 'tkt-1',
      savedMessage: { ...persisted, id: 'msg-2' },
      mergedMessages: afterHttpMsgs,
      serverTicket: null,
      deduplicated: false,
      ledger,
      countInfoByTicketId: countInfo
    });
    assert.equal(tickets[0].chatMessagesCount, 2, 'Retry MUST NOT increment count again');
    assert.equal(ledger.has('tkt-1', { clientMessageId: 'cmsg-2' }), true);
    assert.equal(ledger.has('tkt-1', { id: 'msg-2' }), true);
  });

  test('Priority 1: HTTP response before SSE never double-increments count and handles retry deduplication', () => {
    const baseTicket = makeTicket({
      id: 'tkt-1',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Pesan 1'
    });
    const msg1 = makeMessage({ id: 'msg-1', timestamp: '2026-12-21T02:00:00.000Z', text: 'Pesan 1' });
    const persisted = makeMessage({
      id: 'msg-2',
      clientMessageId: 'cmsg-2',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan 2'
    });

    const store = createTicketMessagesSnapshotStore([msg1]);
    const ledger = createProcessedChatMessageLedger();
    const countInfo = new Map<string, TicketChatCountInfo>();
    let tickets = [baseTicket];

    // Step 1: HTTP response arrives FIRST without json.ticket
    const afterHttpMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [persisted]));
    tickets = reconcileSendTicketMessageMetadata({
      tickets,
      ticketId: 'tkt-1',
      savedMessage: persisted,
      mergedMessages: afterHttpMsgs,
      serverTicket: null,
      deduplicated: false,
      ledger,
      countInfoByTicketId: countInfo
    });
    assert.equal(tickets[0].chatMessagesCount, 2);
    assert.equal(countInfo.get('tkt-1')?.source, 'memory_lower_bound');
    assert.equal(countInfo.get('tkt-1')?.isExact, false);

    // Step 2: SSE arrives SECOND with the same message
    const afterSseMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [persisted]));
    tickets = syncTicketsMetadataFromMessages(tickets, [persisted], afterSseMsgs, {
      ledger,
      countInfoByTicketId: countInfo
    });
    assert.equal(tickets[0].chatMessagesCount, 2, 'SSE after HTTP MUST NOT double increment');

    // Step 3: Retry payload with matching clientMessageId (even if server omitted id match)
    const retryVariant = makeMessage({
      id: 'msg-2-dup-id',
      clientMessageId: 'cmsg-2',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan 2'
    });
    const afterRetryMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [retryVariant]));
    tickets = reconcileSendTicketMessageMetadata({
      tickets,
      ticketId: 'tkt-1',
      savedMessage: retryVariant,
      mergedMessages: afterRetryMsgs,
      serverTicket: null,
      deduplicated: false,
      ledger,
      countInfoByTicketId: countInfo
    });
    assert.equal(afterRetryMsgs.length, 2, 'msg-1 + deduplicated msg-2 only');
    assert.equal(tickets[0].chatMessagesCount, 2);
  });

  test('Priority 1: HTTP fallback preserves existing server count on partial history instead of guessing +1', () => {
    const serverTicket = makeTicket({
      id: 'tkt-partial',
      chatMessagesCount: 100,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Pesan 100'
    });
    const msg100 = makeMessage({
      id: 'msg-100',
      ticketId: 'tkt-partial',
      timestamp: '2026-12-21T02:00:00.000Z',
      text: 'Pesan 100'
    });
    const msg101 = makeMessage({
      id: 'msg-101',
      clientMessageId: 'cmsg-101',
      ticketId: 'tkt-partial',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan 101'
    });

    const ledger = createProcessedChatMessageLedger();
    const countInfo = new Map<string, TicketChatCountInfo>();
    const merged = mergeTicketMessagesSafe([msg100], [msg101]);

    const updated = reconcileSendTicketMessageMetadata({
      tickets: [serverTicket],
      ticketId: 'tkt-partial',
      savedMessage: msg101,
      mergedMessages: merged,
      serverTicket: null,
      deduplicated: false,
      ledger,
      countInfoByTicketId: countInfo
    });

    // Preserves authoritative server count (100) rather than misleading 100+1 or downgrading to 2
    assert.equal(updated[0].chatMessagesCount, 100);
    assert.equal(updated[0].lastMessageAt, '2026-12-21T02:05:00.000Z');
    assert.equal(updated[0].lastMessageSnippet, 'Pesan 101');
    assert.equal(countInfo.get('tkt-partial')?.observedCount, 2);
  });

  // PRIORITY 2: Burst SSE / Delta events in the same tick before next React render
  test('Priority 2: synchronous SSE + Delta burst preserves every message and metadata before next React render', () => {
    const reactUpdates: TicketMessage[][] = [];
    const store = createTicketMessagesSnapshotStore([], next => {
      // Simulates queuing setTicketMessages without React re-rendering yet
      reactUpdates.push(next);
    });
    const ledger = createProcessedChatMessageLedger();
    const countInfo = new Map<string, TicketChatCountInfo>();

    let tickets = [
      makeTicket({
        id: 'tkt-burst',
        chatMessagesCount: 0,
        lastMessageAt: undefined,
        lastMessageSnippet: undefined
      })
    ];

    const m1 = makeMessage({
      id: 'b-1',
      clientMessageId: 'cb-1',
      ticketId: 'tkt-burst',
      timestamp: '2026-12-21T04:00:00.000Z',
      text: 'Burst 1'
    });
    const m2 = makeMessage({
      id: 'b-2',
      clientMessageId: 'cb-2',
      ticketId: 'tkt-burst',
      timestamp: '2026-12-21T04:01:00.000Z',
      text: 'Burst 2'
    });
    const m3 = makeMessage({
      id: 'b-3',
      clientMessageId: 'cb-3',
      ticketId: 'tkt-burst',
      timestamp: '2026-12-21T04:02:00.000Z',
      text: 'Burst 3'
    });

    // Fire 3 SSE events + duplicate Delta Sync in the exact same tick before any render
    for (const incoming of [[m1], [m2], [m3], [m1, m2]]) {
      const snapshot = store.apply(prev => mergeTicketMessagesSafe(prev, incoming));
      tickets = syncTicketsMetadataFromMessages(tickets, incoming, snapshot, {
        ledger,
        countInfoByTicketId: countInfo
      });
    }

    assert.equal(store.get().length, 3, 'None of the burst messages may be lost');
    assert.deepEqual(
      store.get().map(m => m.id),
      ['b-1', 'b-2', 'b-3']
    );
    assert.equal(tickets[0].chatMessagesCount, 3);
    assert.equal(tickets[0].lastMessageAt, '2026-12-21T04:02:00.000Z');
    assert.equal(tickets[0].lastMessageSnippet, 'Burst 3');
    assert.equal(countInfo.get('tkt-burst')?.source, 'memory_lower_bound');
    assert.equal(countInfo.get('tkt-burst')?.isExact, false);
    // All 4 synchronous burst calls composed cleanly against the up-to-date snapshot
    assert.equal(reactUpdates.length, 4);
  });

  // 7. Metadata tiket tidak terhitung ganda & tidak mundur ke data lebih lama
  test('Scenario 7: ticket metadata syncs monotonically without double counting SSE + Delta Sync', () => {
    const baseTicket = makeTicket({
      id: 'tkt-1',
      woNumber: 'WO-1001',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Pesan pertama'
    });
    const msg1 = makeMessage({
      id: 'msg-1',
      timestamp: '2026-12-21T02:00:00.000Z',
      text: 'Pesan pertama'
    });
    const msg2 = makeMessage({
      id: 'msg-2',
      clientMessageId: 'cmsg-2',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: '',
      attachments: [
        { id: 'a1', type: 'image', url: '/img/1.jpg', fileName: 'odp.jpg', fileSize: 1024, mimeType: 'image/jpeg' }
      ]
    });

    const mergedAfterSse = mergeTicketMessagesSafe([msg1], [msg2]);
    const ticketsAfterSse = syncTicketsMetadataFromMessages([baseTicket], [msg2], mergedAfterSse);
    assert.equal(ticketsAfterSse[0].chatMessagesCount, 2);
    assert.equal(ticketsAfterSse[0].lastMessageAt, '2026-12-21T02:05:00.000Z');
    assert.equal(ticketsAfterSse[0].lastMessageSnippet, '[Foto: odp.jpg]');

    const mergedAfterDelta = mergeTicketMessagesSafe(mergedAfterSse, [msg2]);
    const ticketsAfterDelta = syncTicketsMetadataFromMessages(ticketsAfterSse, [msg2], mergedAfterDelta);
    assert.equal(ticketsAfterDelta[0].chatMessagesCount, 2);
    assert.equal(ticketsAfterDelta, ticketsAfterSse);

    const olderMsg = makeMessage({
      id: 'msg-0',
      timestamp: '2026-12-21T01:30:00.000Z',
      text: 'Pesan lama'
    });
    const mergedWithOlder = mergeTicketMessagesSafe(mergedAfterDelta, [olderMsg]);
    const ticketsAfterOlder = syncTicketsMetadataFromMessages(ticketsAfterDelta, [olderMsg], mergedWithOlder);
    assert.equal(ticketsAfterOlder[0].lastMessageAt, '2026-12-21T02:05:00.000Z');
    assert.equal(ticketsAfterOlder[0].lastMessageSnippet, '[Foto: odp.jpg]');
    assert.equal(ticketsAfterOlder[0].chatMessagesCount, 3);

    const paginatedTicket = makeTicket({
      id: 'tkt-1',
      chatMessagesCount: 120,
      lastMessageAt: '2026-12-21T02:10:00.000Z',
      lastMessageSnippet: 'Terbaru di server'
    });
    const afterPaginated = syncTicketsMetadataFromMessages([paginatedTicket], [msg2], mergedWithOlder);
    assert.equal(afterPaginated[0].chatMessagesCount, 120);
    assert.equal(afterPaginated[0].lastMessageAt, '2026-12-21T02:10:00.000Z');
    assert.equal(afterPaginated[0].lastMessageSnippet, 'Terbaru di server');

    const mergedSendTicket = mergeTicketChatMetadataMonotonic(paginatedTicket, {
      chatMessagesCount: 119,
      lastMessageAt: '2026-12-21T02:09:00.000Z',
      lastMessageSnippet: 'Lebih lama'
    });
    assert.equal(mergedSendTicket.chatMessagesCount, 120);
    assert.equal(mergedSendTicket.lastMessageAt, '2026-12-21T02:10:00.000Z');
    assert.equal(mergedSendTicket.lastMessageSnippet, 'Terbaru di server');

    assert.equal(
      formatMessageMetadataSnippet({
        text: '  ',
        attachments: [{ id: 'x', type: 'image', url: '/x', fileName: '', fileSize: 100, mimeType: 'image/jpeg' }]
      }),
      '[Foto]'
    );
  });

  // PRIORITY 3: Count semantics, out-of-order timestamps, empty snippets, non-chat field isolation, partial history
  test('Priority 3: metadata merge enforces count source semantics, ignores empty snippet overwrites, and protects non-chat fields', () => {
    const countInfo = new Map<string, TicketChatCountInfo>();
    const existing = makeTicket({
      id: 'tkt-meta',
      approvalStatus: 'BUTUH APPROVAL',
      customerName: 'Budi Santoso',
      address: 'Jl. Merdeka 10',
      installerName: 'Andi',
      reopenCount: 2,
      updatedAt: '2026-12-21T05:00:00.000Z',
      chatMessagesCount: 10,
      lastMessageAt: '2026-12-21T05:00:00.000Z',
      lastMessageSnippet: 'Snippet valid'
    });

    // Unrelated non-chat fields and empty snippet on newer timestamp must NOT corrupt ticket
    const merged = mergeTicketChatMetadataMonotonic(
      existing,
      {
        approvalStatus: 'APPROVED',
        customerName: 'WRONG NAME',
        address: 'WRONG ADDRESS',
        installerName: 'WRONG INSTALLER',
        reopenCount: 99,
        updatedAt: '2020-01-01T00:00:00.000Z',
        chatMessagesCount: 12,
        lastMessageAt: '2026-12-21T05:05:00.000Z',
        lastMessageSnippet: '   '
      },
      {
        incomingSource: 'memory_lower_bound',
        countInfoByTicketId: countInfo
      }
    );

    assert.equal(merged.approvalStatus, 'BUTUH APPROVAL');
    assert.equal(merged.customerName, 'Budi Santoso');
    assert.equal(merged.address, 'Jl. Merdeka 10');
    assert.equal(merged.installerName, 'Andi');
    assert.equal(merged.reopenCount, 2);
    assert.equal(merged.updatedAt, '2026-12-21T05:00:00.000Z');
    assert.equal(merged.lastMessageAt, '2026-12-21T05:05:00.000Z');
    assert.equal(merged.lastMessageSnippet, 'Snippet valid');
    assert.equal(countInfo.get('tkt-meta')?.source, 'memory_lower_bound');
    assert.equal(countInfo.get('tkt-meta')?.isExact, false);

    // Authoritative server exact count upgrades metadata source explicitly
    const afterExact = mergeTicketChatMetadataMonotonic(
      merged,
      { chatMessagesCount: 12, lastMessageAt: '2026-12-21T05:05:00.000Z', lastMessageSnippet: 'Dari server' },
      { incomingSource: 'server_exact', countInfoByTicketId: countInfo }
    );
    assert.equal(afterExact.chatMessagesCount, 12);
    assert.equal(countInfo.get('tkt-meta')?.source, 'server_exact');
    assert.equal(countInfo.get('tkt-meta')?.isExact, true);

    // Same timestamp with empty snippet in incoming batch prefers non-empty snippet
    const emptyMsgSameTs = makeMessage({
      id: 'm-z',
      ticketId: 'tkt-same',
      timestamp: '2026-12-21T06:00:00.000Z',
      text: ''
    });
    const validMsgSameTs = makeMessage({
      id: 'm-a',
      ticketId: 'tkt-same',
      timestamp: '2026-12-21T06:00:00.000Z',
      text: 'Pesan bermakna'
    });
    const sameTicket = makeTicket({ id: 'tkt-same', chatMessagesCount: 0 });
    const syncedSame = syncTicketsMetadataFromMessages(
      [sameTicket],
      [emptyMsgSameTs, validMsgSameTs],
      [emptyMsgSameTs, validMsgSameTs],
      { partialHistoryTicketIds: new Set(['tkt-same']), countInfoByTicketId: countInfo }
    );
    assert.equal(syncedSame[0].lastMessageSnippet, 'Pesan bermakna');
    // Partial history ticket does NOT expose lower-bound count as exact total
    assert.equal(syncedSame[0].chatMessagesCount, 0);
    assert.equal(countInfo.get('tkt-same')?.observedCount, 2);
    assert.equal(countInfo.get('tkt-same')?.isExact, false);
  });

  // 10, 11, 12 + Priority 5: Preview URL registry & lightbox active preview safety
  test('Scenario 10, 11, 12 & Priority 5: PreviewUrlRegistry keeps active lightbox blob URL alive across upload/send and revokes when closed', () => {
    const revoked: string[] = [];
    const registry = createPreviewUrlRegistry(url => {
      revoked.push(url);
    });

    const blob1 = 'blob:http://localhost/att-1';
    const blob2 = 'blob:http://localhost/att-2';
    assert.equal(registry.track('https://example.com/photo.jpg'), null);
    assert.equal(registry.track(blob1), blob1);
    assert.equal(registry.track(blob2), blob2);
    assert.equal(registry.size(), 2);

    // Removed before upload finishes -> revoke immediately, second revoke is a no-op
    registry.revokeIfUnused(blob1, () => false);
    registry.revoke(blob1);
    assert.deepEqual(revoked, [blob1]);
    assert.equal(registry.has(blob1), false);

    // Upload completes & replaces attachment URL with server URL WHILE lightbox is still displaying blob2
    const pendingAfterUpload = [makeAttachment({ id: 'temp-2', url: '/api/storage/server-2.jpg' })];
    const drafts = new Map<string, { text: string; attachments: ChatAttachment[] }>([
      ['tkt-1', { text: '', attachments: pendingAfterUpload }]
    ]);
    const stillInLightbox = isPreviewUrlStillReferencedInComposer({
      url: blob2,
      pendingAttachments: pendingAfterUpload,
      draftsByTicket: drafts,
      activeLightboxUrl: blob2,
      excludeAttachmentIds: new Set(['temp-2'])
    });
    assert.equal(stillInLightbox, true);
    registry.revokeIfUnused(blob2, () => stillInLightbox);
    assert.equal(registry.has(blob2), true, 'Active lightbox URL MUST NOT be revoked on upload replace or send');
    assert.deepEqual(revoked, [blob1]);

    // User closes lightbox -> blob2 is now unused and MUST be revoked to prevent memory leak
    const afterLightboxClose = isPreviewUrlStillReferencedInComposer({
      url: blob2,
      pendingAttachments: pendingAfterUpload,
      draftsByTicket: drafts,
      activeLightboxUrl: null
    });
    assert.equal(afterLightboxClose, false);
    registry.revokeIfUnused(blob2, () => afterLightboxClose);
    assert.equal(registry.has(blob2), false);
    assert.deepEqual(revoked, [blob1, blob2]);

    // Unmount revokeAll is idempotent
    registry.revokeAll();
    registry.revokeAll();
    assert.deepEqual(revoked, [blob1, blob2]);
    assert.equal(registry.size(), 0);

    // Throwing revoke implementation does not crash cleanup
    const throwingRegistry = createPreviewUrlRegistry(() => {
      throw new Error('invalid url');
    });
    throwingRegistry.track('blob:http://localhost/broken');
    assert.doesNotThrow(() => throwingRegistry.revokeAll());
  });
});

// ============================================================================
// PART 2: STATIC WIRING / INTEGRATION CONTRACTS
// (NOT a React DOM render test — jsdom/@testing-library/react not installed)
// ============================================================================
describe('Static Wiring Contracts — Source Integration Checks (No React DOM Runtime)', () => {
  test('Contract A: AppContext wires burst-safe snapshot store, ledger, and per-ticket refresh guards', () => {
    const appCtx = readSrc('src/context/AppContext.tsx');
    assert.ok(appCtx.includes('isTicketRefreshStillCurrent({'));
    assert.ok(appCtx.includes('chatRefreshSeqByTicketRef.current.clear()'));
    assert.ok(!appCtx.includes('aborted: reqSeq !== chatRefreshGlobalSeqRef.current'));
    assert.ok(appCtx.includes('aborted: false,'));
    assert.ok(appCtx.includes('ticketMessagesRef.current.find(m => m.id === localMessageId)'));
    assert.ok(appCtx.includes('createTicketMessagesSnapshotStore('));
    assert.ok(appCtx.includes('createProcessedChatMessageLedger()'));
    assert.ok(appCtx.includes('reconcileSendTicketMessageMetadata({'));
    assert.ok(appCtx.includes('syncTicketsMetadataFromMessages('));
    assert.ok(!appCtx.includes('chatMessagesCount: (Number(t.chatMessagesCount) || 0) + 1'));
  });

  test('Contract B: all 3 LiveChat UI components wire shared draft, lightbox, and AbortController guards', () => {
    for (const file of [
      'src/components/chat/TicketLiveChat.tsx',
      'src/components/contact/ContactCentreView.tsx',
      'src/components/portals/InstallerTicketFullview.tsx'
    ]) {
      const src = readSrc(file);
      assert.ok(
        /setIs(LoadingMessages|LoadingActiveMessages|LoadingChatMessages)\(false\);\s*\n\s*if \(res\.aborted\) return;/.test(
          src
        ),
        `${file} must stop loading spinner before ignoring res.aborted`
      );
      assert.ok(src.includes('const sendTicketId = '), `${file} must capture sendTicketId`);
      assert.ok(src.includes('createPreviewUrlRegistry()'), `${file} must use createPreviewUrlRegistry`);
      assert.ok(src.includes('revokeAll()'), `${file} must revokeAll preview URLs on unmount`);
      assert.ok(src.includes('const targetTicketId = '), `${file} must capture targetTicketId`);
      assert.ok(src.includes('excludeIds'), `${file} must exclude replaced/removed attachment IDs`);
      assert.ok(src.includes('isPreviewUrlStillReferencedInComposer('), `${file} must guard active lightbox URL`);
      assert.ok(src.includes('resolveDraftAfterTicketSend('), `${file} must reuse resolveDraftAfterTicketSend`);
      assert.ok(src.includes('applyDraftAttachmentUpdateForTicket('), `${file} must reuse applyDraftAttachmentUpdateForTicket`);
    }

    const installerSrc = readSrc('src/components/portals/InstallerTicketFullview.tsx');
    assert.ok(installerSrc.includes('liveChatReconnectVersion'));
    assert.ok(installerSrc.includes('new AbortController()'));
    assert.ok(installerSrc.includes('controller.abort()'));
    assert.ok(installerSrc.includes('isChatTicketAccessible'));
    assert.ok(installerSrc.includes('if (res.ok === false)'));
    assert.ok(installerSrc.includes('if (res.aborted) return;'));
    assert.ok(installerSrc.includes('isLoadingMessages={isLoadingChatMessages}'));
    assert.ok(installerSrc.includes('messagesError={chatMessagesLoadError}'));
    assert.ok(installerSrc.includes('onRetryLoadMessages='));
  });
});

// ============================================================================
// PART 3: LIVECHAT-02B1R4 TARGETED DEFECT CORRECTION TESTS
// ============================================================================
describe('B1R4 Priority 1 — Bounded Processed Message Ledger Lifecycle', () => {
  test('deduplicates by id, clientMessageId, late HTTP response, and delayed SSE with ticket isolation', () => {
    const ledger = createProcessedChatMessageLedger({
      maxTickets: 5,
      maxEntriesPerTicket: 10,
      maxTotalEntries: 50
    });

    // First record via optimistic-upgraded persisted message (id + clientMessageId)
    assert.equal(ledger.record('tkt-A', { id: 'm1', clientMessageId: 'c1' }), true);
    assert.equal(ledger.size(), 1);
    assert.equal(ledger.ticketCount(), 1);

    // Duplicate ID
    assert.equal(ledger.has('tkt-A', { id: 'm1' }), true);
    assert.equal(ledger.record('tkt-A', { id: 'm1' }), false);

    // Duplicate clientMessageId (retry after late HTTP response with different server id)
    assert.equal(ledger.has('tkt-A', { clientMessageId: 'c1' }), true);
    assert.equal(ledger.record('tkt-A', { id: 'm1-retry', clientMessageId: 'c1' }), false);
    assert.equal(ledger.size(), 1, 'Retry with matching clientMessageId must unify onto 1 entry');

    // Delayed SSE replay carrying original id
    assert.equal(ledger.has('tkt-A', { id: 'm1' }), true);
    assert.equal(ledger.record('tkt-A', { id: 'm1', clientMessageId: 'c1' }), false);

    // Ticket isolation: same id/clientMessageId on different ticket is distinct
    assert.equal(ledger.has('tkt-B', { id: 'm1', clientMessageId: 'c1' }), false);
    assert.equal(ledger.record('tkt-B', { id: 'm1', clientMessageId: 'c1' }), true);
    assert.equal(ledger.size(), 2);
    assert.equal(ledger.ticketCount(), 2);

    // Optimistic drafts are ignored
    assert.equal(ledger.record('tkt-A', { id: 'optimistic_c9', clientMessageId: 'c9', deliveryStatus: 'sending' }), false);
    assert.equal(ledger.size(), 2);

    // deleteTicket removes ONLY target ticket
    ledger.deleteTicket('tkt-A');
    assert.equal(ledger.has('tkt-A', { id: 'm1' }), false);
    assert.equal(ledger.has('tkt-B', { id: 'm1' }), true);
    assert.equal(ledger.size(), 1);
    assert.equal(ledger.ticketCount(), 1);

    // clear() simulates logout/session reset
    ledger.clear();
    assert.equal(ledger.size(), 0);
    assert.equal(ledger.ticketCount(), 0);
    assert.equal(ledger.has('tkt-B', { id: 'm1' }), false);
  });

  test('enforces maxEntriesPerTicket, maxTickets, maxTotalEntries, and protects retained entries with LRU', () => {
    assert.ok(DEFAULT_LEDGER_MAX_TICKETS > 0);
    assert.ok(DEFAULT_LEDGER_MAX_ENTRIES_PER_TICKET > 0);
    assert.ok(DEFAULT_LEDGER_MAX_TOTAL_ENTRIES >= DEFAULT_LEDGER_MAX_ENTRIES_PER_TICKET);

    const perTicketLedger = createProcessedChatMessageLedger({
      maxTickets: 3,
      maxEntriesPerTicket: 3,
      maxTotalEntries: 10
    });

    perTicketLedger.record('tkt-A', { id: 'a1', clientMessageId: 'ca1' });
    perTicketLedger.record('tkt-A', { id: 'a2', clientMessageId: 'ca2' });
    // Keep tkt-B isolated while filling tkt-A beyond cap
    perTicketLedger.record('tkt-B', { id: 'b1', clientMessageId: 'cb1' });
    // Touch a1 so a2 becomes the oldest in tkt-A
    assert.equal(perTicketLedger.has('tkt-A', { id: 'a1' }), true);
    perTicketLedger.record('tkt-A', { id: 'a3', clientMessageId: 'ca3' });
    perTicketLedger.record('tkt-A', { id: 'a4', clientMessageId: 'ca4' });

    // a2 evicted atomically (both id and clientMessageId gone), while retained a1/a3/a4 stay deduplicated
    assert.equal(perTicketLedger.has('tkt-A', { id: 'a2' }), false);
    assert.equal(perTicketLedger.has('tkt-A', { clientMessageId: 'ca2' }), false);
    assert.equal(perTicketLedger.has('tkt-A', { id: 'a1' }), true);
    assert.equal(perTicketLedger.has('tkt-A', { clientMessageId: 'ca3' }), true);
    assert.equal(perTicketLedger.has('tkt-A', { id: 'a4' }), true);
    // tkt-B unaffected
    assert.equal(perTicketLedger.has('tkt-B', { id: 'b1' }), true);

    // maxTickets eviction removes oldest ticket (tkt-B was refreshed by has() above, so tkt-A is oldest)
    perTicketLedger.record('tkt-C', { id: 'c1' });
    perTicketLedger.record('tkt-D', { id: 'd1' });
    assert.equal(perTicketLedger.ticketCount(), 3);
    assert.equal(perTicketLedger.has('tkt-A', { id: 'a4' }), false);
    assert.equal(perTicketLedger.has('tkt-B', { id: 'b1' }), true);
    assert.equal(perTicketLedger.has('tkt-C', { id: 'c1' }), true);
    assert.equal(perTicketLedger.has('tkt-D', { id: 'd1' }), true);

    // maxTotalEntries global cap evicts oldest from LRU ticket without exceeding cap
    const globalCapLedger = createProcessedChatMessageLedger({
      maxTickets: 10,
      maxEntriesPerTicket: 3,
      maxTotalEntries: 4
    });
    globalCapLedger.record('t1', { id: 'm1' });
    globalCapLedger.record('t1', { id: 'm2' });
    globalCapLedger.record('t2', { id: 'm3' });
    globalCapLedger.record('t2', { id: 'm4' });
    globalCapLedger.record('t3', { id: 'm5' });
    assert.equal(globalCapLedger.size(), 4);
    assert.equal(globalCapLedger.has('t1', { id: 'm1' }), false);
    assert.equal(globalCapLedger.has('t3', { id: 'm5' }), true);
  });
});

describe('B1R4 Priority 2 — submitKendalaReport Consistency', () => {
  test('HTTP before SSE and SSE before HTTP deduplicate by id/clientMessageId without double-counting', () => {
    const baseTicket = makeTicket({
      id: 'tkt-k',
      statusWOInstaller: 'In Progress',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Check-in'
    });
    const m1 = makeMessage({ id: 'm1', ticketId: 'tkt-k', timestamp: '2026-12-21T02:00:00.000Z', text: 'Check-in' });
    const kendalaMsg = makeMessage({
      id: 'msg_k1',
      clientMessageId: 'ck_1',
      ticketId: 'tkt-k',
      category: 'ISSUE',
      timestamp: '2026-12-21T02:10:00.000Z',
      text: '[LAPORAN KENDALA — Pelanggan Tidak Ada] Rumah kosong'
    });
    const serverTicketStaleChat: Partial<Ticket> = {
      id: 'tkt-k',
      statusWOInstaller: 'Pending Technical',
      remarksWOInstaller: '[Pelanggan Tidak Ada] Rumah kosong',
      kendalaReports: [
        {
          id: 'kr-1',
          ticketId: 'tkt-k',
          woNumber: 'WO-1001',
          installerId: 'inst-1',
          installerName: 'Teknisi A',
          reasonLabel: 'Pelanggan Tidak Ada',
          description: 'Rumah kosong',
          photoUrl: '/api/storage/k1.jpg',
          status: 'Pending Technical',
          createdAt: '2026-12-21T02:10:00.000Z'
        }
      ],
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Check-in'
    };

    // Order A: HTTP response arrives BEFORE SSE
    {
      const store = createTicketMessagesSnapshotStore([m1]);
      const ledger = createProcessedChatMessageLedger();
      const countInfo = new Map<string, TicketChatCountInfo>();
      const complete = new Set(['tkt-k']);
      let tickets = [baseTicket];

      const afterHttpMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [kendalaMsg]));
      tickets = reconcileKendalaReportMetadata({
        tickets,
        ticketId: 'tkt-k',
        serverTicket: serverTicketStaleChat,
        messageEntry: kendalaMsg,
        mergedMessages: afterHttpMsgs,
        ledger,
        countInfoByTicketId: countInfo,
        completeHistoryTicketIds: complete
      });
      assert.equal(afterHttpMsgs.length, 2);
      assert.equal(tickets[0].statusWOInstaller, 'Pending Technical');
      assert.equal(tickets[0].remarksWOInstaller, '[Pelanggan Tidak Ada] Rumah kosong');
      assert.equal(tickets[0].kendalaReports?.length, 1);
      assert.equal(tickets[0].chatMessagesCount, 2);
      assert.equal(tickets[0].lastMessageSnippet, '[LAPORAN KENDALA — Pelanggan Tidak Ada] Rumah kosong');
      assert.equal(tickets[0].chatCategory, 'ISSUE');
      assert.equal(countInfo.get('tkt-k')?.isExact, false);

      // Delayed SSE with same message
      const afterSseMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [kendalaMsg]));
      tickets = syncTicketsMetadataFromMessages(tickets, [kendalaMsg], afterSseMsgs, {
        ledger,
        countInfoByTicketId: countInfo,
        completeHistoryTicketIds: complete
      });
      assert.equal(afterSseMsgs.length, 2);
      assert.equal(tickets[0].chatMessagesCount, 2);
    }

    // Order B: SSE arrives BEFORE HTTP response (plus retry with different server id & same clientMessageId)
    {
      const store = createTicketMessagesSnapshotStore([m1]);
      const ledger = createProcessedChatMessageLedger();
      const countInfo = new Map<string, TicketChatCountInfo>();
      const complete = new Set(['tkt-k']);
      let tickets = [baseTicket];

      const afterSseMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [kendalaMsg]));
      tickets = syncTicketsMetadataFromMessages(tickets, [kendalaMsg], afterSseMsgs, {
        ledger,
        countInfoByTicketId: countInfo,
        completeHistoryTicketIds: complete
      });
      assert.equal(afterSseMsgs.length, 2);
      assert.equal(tickets[0].chatMessagesCount, 2);

      // HTTP returns stale ticket metadata + duplicate clientMessageId with different server id
      const kendalaVariant = makeMessage({ ...kendalaMsg, id: 'msg_k1_alt', clientMessageId: 'ck_1' });
      const afterHttpMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [kendalaVariant]));
      tickets = reconcileKendalaReportMetadata({
        tickets,
        ticketId: 'tkt-k',
        serverTicket: serverTicketStaleChat,
        messageEntry: kendalaVariant,
        mergedMessages: afterHttpMsgs,
        ledger,
        countInfoByTicketId: countInfo,
        completeHistoryTicketIds: complete
      });
      assert.equal(afterHttpMsgs.length, 2, 'Duplicate clientMessageId with different server id must collapse to 1');
      assert.equal(tickets[0].statusWOInstaller, 'Pending Technical');
      assert.equal(tickets[0].remarksWOInstaller, '[Pelanggan Tidak Ada] Rumah kosong');
      assert.equal(tickets[0].kendalaReports?.length, 1);
      assert.equal(tickets[0].chatMessagesCount, 2, 'Stale HTTP ticket must not regress or double count');
      assert.equal(tickets[0].lastMessageAt, '2026-12-21T02:10:00.000Z');
      assert.equal(tickets[0].lastMessageSnippet, '[LAPORAN KENDALA — Pelanggan Tidak Ada] Rumah kosong');
    }
  });
});

describe('B1R4 Priority 3 — Partial History & isExact Count Semantics', () => {
  test('never assumes untracked or partial history counts are server_exact and downgrades on new partial message', () => {
    const countInfo = new Map<string, TicketChatCountInfo>();
    const ticket = makeTicket({
      id: 'tkt-exact',
      chatMessagesCount: 50,
      lastMessageAt: '2026-12-21T05:00:00.000Z',
      lastMessageSnippet: 'Pesan 50'
    });

    // Untracked count is NOT authoritative exact
    assert.equal(getAuthoritativeChatMessageCount(ticket, countInfo), null);

    // Explicitly authoritative server_exact count IS returned by getAuthoritativeChatMessageCount
    const exactTicket = mergeTicketChatMetadataMonotonic(
      ticket,
      { chatMessagesCount: 50, lastMessageAt: '2026-12-21T05:00:00.000Z', lastMessageSnippet: 'Pesan 50' },
      { incomingSource: 'server_exact', countInfoByTicketId: countInfo }
    );
    assert.equal(getAuthoritativeChatMessageCount(exactTicket, countInfo), 50);

    // Partial history + same/older message keeps count 50 & exact status
    const msg50 = makeMessage({
      id: 'm50',
      ticketId: 'tkt-exact',
      timestamp: '2026-12-21T05:00:00.000Z',
      text: 'Pesan 50'
    });
    const afterSame = syncTicketsMetadataFromMessages([exactTicket], [msg50], [msg50], {
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: new Set(['tkt-exact']),
      completeHistoryTicketIds: new Set()
    });
    assert.equal(afterSame[0].chatMessagesCount, 50);
    assert.equal(getAuthoritativeChatMessageCount(afterSame[0], countInfo), 50);

    // Strictly newer message arriving while history is partial preserves 50 (no drop, no blind +1)
    // and HONESTLY downgrades server_exact -> memory_lower_bound (isExact: false)
    const msg51 = makeMessage({
      id: 'm51',
      ticketId: 'tkt-exact',
      timestamp: '2026-12-21T05:05:00.000Z',
      text: 'Pesan 51'
    });
    const afterNew = syncTicketsMetadataFromMessages(afterSame, [msg51], [msg50, msg51], {
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: new Set(['tkt-exact']),
      completeHistoryTicketIds: new Set()
    });
    assert.equal(afterNew[0].chatMessagesCount, 50);
    assert.equal(afterNew[0].lastMessageAt, '2026-12-21T05:05:00.000Z');
    assert.equal(afterNew[0].lastMessageSnippet, 'Pesan 51');
    assert.equal(countInfo.get('tkt-exact')?.source, 'memory_lower_bound');
    assert.equal(countInfo.get('tkt-exact')?.isExact, false);
    assert.equal(getAuthoritativeChatMessageCount(afterNew[0], countInfo), null);

    // Empty partialHistoryTicketIds with empty completeHistoryTicketIds MUST NOT assume completeness
    const unknownTicket = makeTicket({ id: 'tkt-unknown', chatMessagesCount: 0 });
    const afterUnknown = syncTicketsMetadataFromMessages([unknownTicket], [msg51], [msg51], {
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: new Set(),
      completeHistoryTicketIds: new Set()
    });
    assert.equal(afterUnknown[0].chatMessagesCount, 0);
    assert.equal(countInfo.get('tkt-unknown')?.isExact, false);
    assert.equal(getAuthoritativeChatMessageCount(afterUnknown[0], countInfo), null);

    // Optimistic count never becomes server_exact
    const optTicket = mergeTicketChatMetadataMonotonic(
      unknownTicket,
      { chatMessagesCount: 5 },
      { incomingSource: 'optimistic', countInfoByTicketId: countInfo }
    );
    assert.equal(countInfo.get('tkt-unknown')?.source, 'optimistic');
    assert.equal(countInfo.get('tkt-unknown')?.isExact, false);
    assert.equal(getAuthoritativeChatMessageCount(optTicket, countInfo), null);

    // Older timestamp & empty snippet do not overwrite valid metadata
    const afterOlderEmpty = mergeTicketChatMetadataMonotonic(
      afterNew[0],
      { chatMessagesCount: 10, lastMessageAt: '2026-12-21T04:00:00.000Z', lastMessageSnippet: '' },
      { incomingSource: 'memory_lower_bound', countInfoByTicketId: countInfo }
    );
    assert.equal(afterOlderEmpty.chatMessagesCount, 50);
    assert.equal(afterOlderEmpty.lastMessageAt, '2026-12-21T05:05:00.000Z');
    assert.equal(afterOlderEmpty.lastMessageSnippet, 'Pesan 51');
  });
});

describe('B1R4 Static Wiring Contracts', () => {
  test('AppContext wires ledger cleanup, completeness sets, and kendala reconciliation', () => {
    const appCtx = readSrc('src/context/AppContext.tsx');
    assert.ok(appCtx.includes('partialHistoryTicketIdsRef'));
    assert.ok(appCtx.includes('completeHistoryTicketIdsRef'));
    assert.ok(appCtx.includes('clearTicketChatState('));
    assert.ok(appCtx.includes('processedChatMessageLedgerRef.current.deleteTicket('));
    assert.ok(appCtx.includes('reconcileKendalaReportMetadata({'));
    assert.ok(appCtx.includes('partialHistoryTicketIds: partialHistoryTicketIdsRef.current'));
    assert.ok(appCtx.includes('completeHistoryTicketIds: completeHistoryTicketIdsRef.current'));
    assert.ok(
      !appCtx.includes('prev.some(m => m.id === res.messageEntry.id) ? prev : [...prev, res.messageEntry]'),
      'submitKendalaReport must not bypass mergeTicketMessagesSafe'
    );
  });

  test('TicketLiveChat eliminates state updater side effects and outer-variable mutation', () => {
    const chatSrc = readSrc('src/components/chat/TicketLiveChat.tsx');
    assert.ok(!chatSrc.includes('replacedRemovedOrUploaded'));
    assert.ok(!/setPendingAttachments\(prev => \{[\s\S]*?\.current =/.test(chatSrc));
    assert.ok(chatSrc.includes('if (res.attachment.url !== localPreviewUrl)'));
    assert.ok(chatSrc.includes('previewUrlRegistryRef.current.revokeAll()'));
  });
});

// ============================================================================
// PART 4: LIVECHAT-02B1R6 — REACT STATE PURITY & STRICTMODE SAFETY
// NOTE: Runtime React DOM / Browser StrictMode tests are NOT TESTED in this
// environment because jsdom, happy-dom, @testing-library/react, playwright,
// puppeteer, and Chromium binaries are not installed.
// ============================================================================
describe('B1R6 Unit Tests — Pure Reconciliation & Double-Invocation Idempotency', () => {
  test('Scenario 1: pure reconciliation helpers produce identical output and zero mutations when called twice', () => {
    const baseTicket = Object.freeze(
      makeTicket({
        id: 'tkt-pure',
        chatMessagesCount: 1,
        lastMessageAt: '2026-12-21T02:00:00.000Z',
        lastMessageSnippet: 'Awal',
        chatCategory: undefined
      })
    );
    const m1 = Object.freeze(
      makeMessage({
        id: 'm1',
        ticketId: 'tkt-pure',
        timestamp: '2026-12-21T02:00:00.000Z',
        text: 'Awal'
      })
    );
    const m2 = Object.freeze(
      makeMessage({
        id: 'm2',
        clientMessageId: 'cm2',
        ticketId: 'tkt-pure',
        category: 'ISSUE',
        timestamp: '2026-12-21T02:05:00.000Z',
        text: 'Ada kendala'
      })
    );
    const frozenTickets = Object.freeze([baseTicket]) as unknown as Ticket[];
    const frozenMerged = Object.freeze([m1, m2]) as unknown as TicketMessage[];
    const baseCountInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-pure', { count: 1, source: 'server_exact', isExact: true, observedCount: 1 }]
    ]);
    const snapshot = captureChatMetadataSnapshot({
      countInfoByTicketId: baseCountInfo,
      partialHistoryTicketIds: new Set<string>(),
      completeHistoryTicketIds: new Set<string>(['tkt-pure'])
    });
    // Record ONCE outside the updater (mirroring AppContext)
    const ledger = createProcessedChatMessageLedger();
    const isNewlyProcessed = ledger.record('tkt-pure', m2);
    assert.equal(isNewlyProcessed, true);

    const ledgerSizeBefore = ledger.size();
    const snapshotEntriesBefore = Array.from(snapshot.countInfoByTicketId.entries());

    // Simulate React StrictMode invoking setTickets updater TWICE for sendTicketMessage
    const sendRun1 = reconcileSendTicketMessageMetadata({
      tickets: frozenTickets,
      ticketId: 'tkt-pure',
      savedMessage: m2,
      mergedMessages: frozenMerged,
      serverTicket: null,
      deduplicated: false,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed,
      countInfoByTicketId: snapshot.countInfoByTicketId,
      partialHistoryTicketIds: snapshot.partialHistoryTicketIds,
      completeHistoryTicketIds: snapshot.completeHistoryTicketIds,
      mutateCountInfo: false
    });
    const sendRun2 = reconcileSendTicketMessageMetadata({
      tickets: frozenTickets,
      ticketId: 'tkt-pure',
      savedMessage: m2,
      mergedMessages: frozenMerged,
      serverTicket: null,
      deduplicated: false,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed,
      countInfoByTicketId: snapshot.countInfoByTicketId,
      partialHistoryTicketIds: snapshot.partialHistoryTicketIds,
      completeHistoryTicketIds: snapshot.completeHistoryTicketIds,
      mutateCountInfo: false
    });
    assert.deepEqual(sendRun1, sendRun2);
    assert.equal(sendRun1[0].chatCategory, 'ISSUE', 'chatCategory must NOT be lost on 1st call');
    assert.equal(sendRun2[0].chatCategory, 'ISSUE', 'chatCategory must NOT be lost on 2nd StrictMode call');
    assert.equal(sendRun2[0].chatMessagesCount, 2);

    // Same double-invocation check for submitKendalaReport
    const kendalaRun1 = reconcileKendalaReportMetadata({
      tickets: frozenTickets,
      ticketId: 'tkt-pure',
      serverTicket: { id: 'tkt-pure', statusWOInstaller: 'Pending Technical' },
      messageEntry: m2,
      mergedMessages: frozenMerged,
      isNewlyProcessed,
      countInfoByTicketId: snapshot.countInfoByTicketId,
      partialHistoryTicketIds: snapshot.partialHistoryTicketIds,
      completeHistoryTicketIds: snapshot.completeHistoryTicketIds,
      mutateCountInfo: false
    });
    const kendalaRun2 = reconcileKendalaReportMetadata({
      tickets: frozenTickets,
      ticketId: 'tkt-pure',
      serverTicket: { id: 'tkt-pure', statusWOInstaller: 'Pending Technical' },
      messageEntry: m2,
      mergedMessages: frozenMerged,
      isNewlyProcessed,
      countInfoByTicketId: snapshot.countInfoByTicketId,
      partialHistoryTicketIds: snapshot.partialHistoryTicketIds,
      completeHistoryTicketIds: snapshot.completeHistoryTicketIds,
      mutateCountInfo: false
    });
    assert.deepEqual(kendalaRun1, kendalaRun2);
    assert.equal(kendalaRun2[0].chatCategory, 'ISSUE', 'kendala chatCategory must survive double invocation');
    assert.equal(kendalaRun2[0].statusWOInstaller, 'Pending Technical');

    // Same double-invocation check for computeSyncedTicketsMetadataFromMessages (SSE / Delta)
    const syncRun1 = computeSyncedTicketsMetadataFromMessages(frozenTickets, [m2], frozenMerged, snapshot);
    const syncRun2 = computeSyncedTicketsMetadataFromMessages(frozenTickets, [m2], frozenMerged, snapshot);
    assert.deepEqual(syncRun1.tickets, syncRun2.tickets);
    assert.deepEqual(
      Array.from(syncRun1.countInfoUpdates.entries()),
      Array.from(syncRun2.countInfoUpdates.entries())
    );

    // Verify ZERO mutation of snapshot or ledger across all updater invocations
    assert.equal(ledger.size(), ledgerSizeBefore);
    assert.deepEqual(Array.from(snapshot.countInfoByTicketId.entries()), snapshotEntriesBefore);
    assert.equal(baseCountInfo.get('tkt-pure')?.count, 1);
  });

  test('Scenario 2, 3 & 4: HTTP/SSE reordering, old replay, and same clientMessageId with different server id stay consistent under double-invocation', () => {
    const baseTicket = makeTicket({
      id: 'tkt-order',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Pesan 1',
      chatCategory: 'PROGRESS'
    });
    const m1 = makeMessage({
      id: 'm1',
      ticketId: 'tkt-order',
      timestamp: '2026-12-21T02:00:00.000Z',
      text: 'Pesan 1'
    });
    const m2Http = makeMessage({
      id: 'm2-http',
      clientMessageId: 'cm-2',
      ticketId: 'tkt-order',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan 2',
      category: 'ISSUE'
    });
    const m2SseAltId = makeMessage({
      id: 'm2-sse-alt',
      clientMessageId: 'cm-2',
      ticketId: 'tkt-order',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan 2'
    });
    const oldReplay = makeMessage({
      id: 'm0-old',
      ticketId: 'tkt-order',
      timestamp: '2026-12-21T01:00:00.000Z',
      text: 'Replay sangat lama',
      category: 'ESCALATION'
    });

    const runOrder = (httpFirst: boolean) => {
      const store = createTicketMessagesSnapshotStore([m1]);
      const ledger = createProcessedChatMessageLedger();
      const countInfo = new Map<string, TicketChatCountInfo>([
        ['tkt-order', { count: 1, source: 'memory_lower_bound', isExact: false, observedCount: 1 }]
      ]);
      const complete = new Set(['tkt-order']);
      let tickets = [baseTicket];

      const applyUpdaterDoubleInvoked = (fn: (prev: Ticket[]) => Ticket[]) => {
        const first = fn(tickets);
        const second = fn(tickets);
        assert.deepEqual(first, second, 'Updater must be deterministic across StrictMode double invocation');
        tickets = second;
      };

      const stepHttp = () => {
        const merged = store.apply(prev => mergeTicketMessagesSafe(prev, [m2Http]));
        const outcome = ledger.recordWithOutcome('tkt-order', m2Http, 'ISSUE');
        const snap = captureChatMetadataSnapshot({
          countInfoByTicketId: countInfo,
          partialHistoryTicketIds: new Set(),
          completeHistoryTicketIds: complete
        });
        const pre = computeSendTicketMessageReconciliation({
          tickets,
          ticketId: 'tkt-order',
          savedMessage: m2Http,
          mergedMessages: merged,
          effectiveCategory: 'ISSUE',
          isNewlyProcessed: outcome.isNewlyProcessed,
          isCategoryEnrichment: outcome.isCategoryEnrichment,
          hadPriorValidCategory: outcome.hadPriorValidCategory,
          ...snap
        });
        for (const [id, info] of pre.countInfoUpdates.entries()) countInfo.set(id, info);
        applyUpdaterDoubleInvoked(prev =>
          reconcileSendTicketMessageMetadata({
            tickets: prev,
            ticketId: 'tkt-order',
            savedMessage: m2Http,
            mergedMessages: merged,
            effectiveCategory: 'ISSUE',
            isNewlyProcessed: outcome.isNewlyProcessed,
            isCategoryEnrichment: outcome.isCategoryEnrichment,
            hadPriorValidCategory: outcome.hadPriorValidCategory,
            ...snap,
            mutateCountInfo: false
          })
        );
      };

      const stepSse = () => {
        const merged = store.apply(prev => mergeTicketMessagesSafe(prev, [m2SseAltId]));
        const messageOutcomes = recordMessagesWithCategoryOutcomes(ledger, tickets, [m2SseAltId]);
        const snap = captureChatMetadataSnapshot({
          countInfoByTicketId: countInfo,
          partialHistoryTicketIds: new Set(),
          completeHistoryTicketIds: complete
        });
        const pre = computeSyncedTicketsMetadataFromMessages(tickets, [m2SseAltId], merged, {
          ...snap,
          messageOutcomes
        });
        for (const [id, info] of pre.countInfoUpdates.entries()) countInfo.set(id, info);
        applyUpdaterDoubleInvoked(prev =>
          syncTicketsMetadataFromMessages(prev, [m2SseAltId], merged, {
            ...snap,
            messageOutcomes,
            mutateCountInfo: false
          })
        );
      };

      if (httpFirst) {
        stepHttp();
        stepSse();
      } else {
        stepSse();
        stepHttp();
      }

      // Old replay arriving AFTER newer message must NOT overwrite snippet, timestamp, or chatCategory
      const mergedReplay = store.apply(prev => mergeTicketMessagesSafe(prev, [oldReplay]));
      const replayOutcome = ledger.recordWithOutcome('tkt-order', oldReplay, 'ESCALATION');
      const replaySnap = captureChatMetadataSnapshot({
        countInfoByTicketId: countInfo,
        partialHistoryTicketIds: new Set(),
        completeHistoryTicketIds: complete
      });
      applyUpdaterDoubleInvoked(prev =>
        reconcileSendTicketMessageMetadata({
          tickets: prev,
          ticketId: 'tkt-order',
          savedMessage: oldReplay,
          mergedMessages: mergedReplay,
          effectiveCategory: 'ESCALATION',
          isNewlyProcessed: replayOutcome.isNewlyProcessed,
          isCategoryEnrichment: replayOutcome.isCategoryEnrichment,
          hadPriorValidCategory: replayOutcome.hadPriorValidCategory,
          ...replaySnap,
          mutateCountInfo: false
        })
      );

      return {
        messageCountInStore: store.get().length,
        ticket: tickets[0],
        ledgerSize: ledger.size()
      };
    };

    const httpFirstResult = runOrder(true);
    const sseFirstResult = runOrder(false);

    // Same clientMessageId with different server IDs collapsed cleanly
    assert.equal(httpFirstResult.messageCountInStore, 3); // m1 + m2 (collapsed) + m0-old
    assert.equal(sseFirstResult.messageCountInStore, 3);
    assert.equal(httpFirstResult.ticket.lastMessageAt, '2026-12-21T02:05:00.000Z');
    assert.equal(sseFirstResult.ticket.lastMessageAt, '2026-12-21T02:05:00.000Z');
    assert.equal(httpFirstResult.ticket.lastMessageSnippet, 'Pesan 2');
    assert.equal(sseFirstResult.ticket.lastMessageSnippet, 'Pesan 2');
    // HTTP-first sets ISSUE and old replay ESCALATION must NOT overwrite it
    assert.equal(httpFirstResult.ticket.chatCategory, 'ISSUE');
    // B1R6R1: SSE-first had no category on SSE, so when HTTP supplies ISSUE for the same clientMessageId,
    // category enrichment safely applies ISSUE without double counting, and old replay ESCALATION cannot overwrite it.
    assert.equal(sseFirstResult.ticket.chatCategory, 'ISSUE');
    assert.equal(httpFirstResult.ledgerSize, 2); // cm-2 unified + m0-old
    assert.equal(sseFirstResult.ledgerSize, 2);
  });

  test('Scenario 5: newer chatCategory is never overwritten by older replay across monotonic, send, and kendala helpers', () => {
    const existing = makeTicket({
      id: 'tkt-cat',
      chatMessagesCount: 5,
      lastMessageAt: '2026-12-21T05:00:00.000Z',
      lastMessageSnippet: 'Latest',
      chatCategory: 'ISSUE'
    });
    const countInfo = new Map<string, TicketChatCountInfo>();

    const monoOlder = computeTicketChatMetadataMonotonic(
      existing,
      { chatCategory: 'PROGRESS', lastMessageAt: '2026-12-21T04:00:00.000Z', lastMessageSnippet: 'Old' },
      { countInfoByTicketId: countInfo }
    );
    assert.equal(monoOlder.ticket.chatCategory, 'ISSUE');
    assert.equal(monoOlder.ticket.lastMessageSnippet, 'Latest');
    assert.equal(countInfo.size, 0, 'computeTicketChatMetadataMonotonic must not mutate input map');

    const olderSendMsg = makeMessage({
      id: 'm-old',
      ticketId: 'tkt-cat',
      timestamp: '2026-12-21T04:00:00.000Z',
      category: 'PROGRESS',
      text: 'Old'
    });
    const sendOlder = computeSendTicketMessageReconciliation({
      tickets: [existing],
      ticketId: 'tkt-cat',
      savedMessage: olderSendMsg,
      mergedMessages: [olderSendMsg],
      effectiveCategory: 'PROGRESS',
      isNewlyProcessed: true,
      countInfoByTicketId: countInfo
    });
    assert.equal(sendOlder.tickets[0].chatCategory, 'ISSUE');

    const kendalaOlder = computeKendalaReportReconciliation({
      tickets: [existing],
      ticketId: 'tkt-cat',
      serverTicket: { id: 'tkt-cat', chatCategory: 'PROGRESS', lastMessageAt: '2026-12-21T04:00:00.000Z' },
      messageEntry: olderSendMsg,
      mergedMessages: [olderSendMsg],
      isNewlyProcessed: true,
      countInfoByTicketId: countInfo
    });
    assert.equal(kendalaOlder.tickets[0].chatCategory, 'ISSUE');

    // Strictly newer category DOES update cleanly
    const newerMono = computeTicketChatMetadataMonotonic(existing, {
      chatCategory: 'RESOLVED',
      lastMessageAt: '2026-12-21T06:00:00.000Z',
      lastMessageSnippet: 'Selesai'
    });
    assert.equal(newerMono.ticket.chatCategory, 'RESOLVED');
  });

  test('Scenario 6, 7, 8 & 9: draft isolation, post-switch upload update, lightbox URL retention, and unmount cleanup', () => {
    const attA = makeAttachment({ id: 'att-a', url: 'blob:http://localhost/a', uploadStatus: 'uploading' });
    const attAUploaded = makeAttachment({ id: 'srv-a', url: '/api/storage/a.jpg', uploadStatus: 'uploaded' });
    const attB = makeAttachment({ id: 'att-b', url: 'blob:http://localhost/b', uploadStatus: 'uploaded' });

    const originalDrafts = new Map<string, { text: string; attachments: ChatAttachment[] }>([
      ['tkt-A', { text: 'Draft A', attachments: [attA] }],
      ['tkt-B', { text: 'Draft B', attachments: [attB] }]
    ]);

    // Upload for ticket A completes after user switched to ticket B
    const res1 = applyDraftAttachmentUpdateForTicket({
      targetTicketId: 'tkt-A',
      currentTicketId: 'tkt-B',
      currentText: 'Draft B',
      currentAttachments: [attB],
      draftsByTicket: originalDrafts,
      updater: list => list.map(a => (a.id === 'att-a' ? attAUploaded : a))
    });
    const res2 = applyDraftAttachmentUpdateForTicket({
      targetTicketId: 'tkt-A',
      currentTicketId: 'tkt-B',
      currentText: 'Draft B',
      currentAttachments: [attB],
      draftsByTicket: originalDrafts,
      updater: list => list.map(a => (a.id === 'att-a' ? attAUploaded : a))
    });

    assert.deepEqual(res1, res2, 'Draft helper must be deterministic across repeated calls');
    assert.deepEqual(originalDrafts.get('tkt-A')?.attachments, [attA], 'Original drafts map must not be mutated');
    assert.deepEqual(res1.draftsByTicket.get('tkt-A')?.attachments, [attAUploaded]);
    assert.deepEqual(res1.draftsByTicket.get('tkt-B')?.attachments, [attB]);
    assert.deepEqual(res1.nextActiveAttachments, [attB]);
    assert.equal(res1.updatedActive, false);

    // Lightbox retains blob URL even after upload replacement, then unmount revokes all remaining URLs
    const revoked: string[] = [];
    const registry = createPreviewUrlRegistry(u => revoked.push(u));
    registry.track(attA.url);
    registry.track(attB.url);

    const stillOpenInLightbox = isPreviewUrlStillReferencedInComposer({
      url: attA.url,
      pendingAttachments: res1.nextActiveAttachments,
      draftsByTicket: res1.draftsByTicket,
      activeLightboxUrl: attA.url,
      excludeAttachmentIds: new Set(['att-a'])
    });
    assert.equal(stillOpenInLightbox, true);
    registry.revokeIfUnused(attA.url, () => stillOpenInLightbox);
    assert.equal(registry.has(attA.url), true, 'URL actively shown in lightbox must remain alive');

    registry.revokeAll();
    assert.deepEqual(revoked.sort(), [attA.url, attB.url].sort());
    assert.equal(registry.size(), 0);
  });

  test('Scenario 10 (updater queue simulation — NOT React DOM): same-tick burst preserves server_exact downgrade and metadata overlay', () => {
    const baseTicket = makeTicket({
      id: 'tkt-burst-exact',
      chatMessagesCount: 50,
      lastMessageAt: '2026-12-21T05:00:00.000Z',
      lastMessageSnippet: 'P50'
    });
    const m50 = makeMessage({ id: 'm50', ticketId: 'tkt-burst-exact', timestamp: '2026-12-21T05:00:00.000Z', text: 'P50' });
    const m51 = makeMessage({ id: 'm51', ticketId: 'tkt-burst-exact', timestamp: '2026-12-21T05:01:00.000Z', text: 'P51' });
    const m52 = makeMessage({ id: 'm52', ticketId: 'tkt-burst-exact', timestamp: '2026-12-21T05:02:00.000Z', text: 'P52' });

    const countInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-burst-exact', { count: 50, source: 'server_exact', isExact: true, observedCount: 1 }]
    ]);
    const pendingOverlay = new Map<string, TicketChatMetadataFields>();
    const partial = new Set(['tkt-burst-exact']);
    const complete = new Set<string>();
    const queuedUpdaters: Array<(prev: Ticket[]) => Ticket[]> = [];

    // Event 1: HTTP send returns server_exact count 51 (before React renders)
    const snap1 = captureChatMetadataSnapshot({
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: partial,
      completeHistoryTicketIds: complete
    });
    const pre1 = computeSendTicketMessageReconciliation({
      tickets: [applyPendingChatMetaOverlay(baseTicket, pendingOverlay.get(baseTicket.id))],
      ticketId: 'tkt-burst-exact',
      savedMessage: m51,
      mergedMessages: [m50, m51],
      serverTicket: { chatMessagesCount: 51, lastMessageAt: m51.timestamp, lastMessageSnippet: 'P51' },
      serverCountSource: 'server_exact',
      serverCountIsExact: true,
      isNewlyProcessed: true,
      ...snap1
    });
    for (const [id, info] of pre1.countInfoUpdates.entries()) countInfo.set(id, info);
    for (const [id, meta] of pre1.chatMetaUpdates.entries()) pendingOverlay.set(id, meta);
    queuedUpdaters.push(prev =>
      reconcileSendTicketMessageMetadata({
        tickets: prev,
        ticketId: 'tkt-burst-exact',
        savedMessage: m51,
        mergedMessages: [m50, m51],
        serverTicket: { chatMessagesCount: 51, lastMessageAt: m51.timestamp, lastMessageSnippet: 'P51' },
        serverCountSource: 'server_exact',
        serverCountIsExact: true,
        isNewlyProcessed: true,
        ...snap1,
        mutateCountInfo: false
      })
    );

    // Event 2: Partial SSE m52 arrives in the SAME tick before React renders
    const snap2 = captureChatMetadataSnapshot({
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: partial,
      completeHistoryTicketIds: complete
    });
    const pre2 = computeSyncedTicketsMetadataFromMessages(
      [applyPendingChatMetaOverlay(baseTicket, pendingOverlay.get(baseTicket.id))],
      [m52],
      [m50, m51, m52],
      snap2
    );
    for (const [id, info] of pre2.countInfoUpdates.entries()) countInfo.set(id, info);
    for (const [id, meta] of pre2.chatMetaUpdates.entries()) pendingOverlay.set(id, meta);
    queuedUpdaters.push(prev =>
      syncTicketsMetadataFromMessages(prev, [m52], [m50, m51, m52], {
        ...snap2,
        mutateCountInfo: false
      })
    );

    // Flush queue with StrictMode double invocation on every updater
    let state = [baseTicket];
    for (const updater of queuedUpdaters) {
      const a = updater(state);
      const b = updater(state);
      assert.deepEqual(a, b);
      state = b;
    }

    assert.equal(state[0].chatMessagesCount, 51, 'Must preserve exact 51 instead of guessing 52 or dropping');
    assert.equal(state[0].lastMessageAt, '2026-12-21T05:02:00.000Z');
    assert.equal(state[0].lastMessageSnippet, 'P52');
    assert.equal(countInfo.get('tkt-burst-exact')?.count, 51);
    assert.equal(countInfo.get('tkt-burst-exact')?.source, 'memory_lower_bound');
    assert.equal(countInfo.get('tkt-burst-exact')?.isExact, false);
  });
});

describe('B1R6 Static Wiring Contracts — State Updater Purity', () => {
  test('AppContext keeps all 4 LiveChat setTickets updaters free of ledger and countInfo mutations', () => {
    const appCtx = readSrc('src/context/AppContext.tsx');
    assert.ok(appCtx.includes('captureChatMetadataSnapshot({'));
    assert.ok(appCtx.includes('recordMessagesWithCategoryOutcomes('));
    assert.ok(appCtx.includes('recordWithOutcome('));
    assert.ok(appCtx.includes('isCategoryEnrichment: sendOutcome.isCategoryEnrichment'));
    assert.ok(appCtx.includes('messageOutcomes: sseMessageOutcomes'));
    assert.ok(appCtx.includes('messageOutcomes: deltaMessageOutcomes'));
    assert.ok(appCtx.includes('pendingTicketChatMetaRef'));
    assert.ok(appCtx.includes('computeSyncedTicketsMetadataFromMessages('));
    assert.ok(appCtx.includes('computeKendalaReportReconciliation({'));
    assert.ok(appCtx.includes('computeSendTicketMessageReconciliation({'));

    const mutateFalseMatches = appCtx.match(/mutateCountInfo:\s*false/g) || [];
    assert.equal(
      mutateFalseMatches.length,
      4,
      'All 4 setTickets reconciliation paths (SSE, Delta Sync, submitKendalaReport, sendTicketMessage) must pass mutateCountInfo: false'
    );

    assert.ok(
      !/ledger:\s*processedChatMessageLedgerRef\.current/.test(appCtx),
      'AppContext must never pass mutable processedChatMessageLedgerRef into reconciliation calls inside setTickets'
    );
    assert.ok(
      !/countInfoByTicketId:\s*ticketChatCountInfoRef\.current\s*,[\s\S]{0,120}mutateCountInfo/.test(appCtx),
      'AppContext must pass snapshotted countInfoByTicketId, not live ticketChatCountInfoRef, to setTickets updaters'
    );
    assert.ok(appCtx.includes('pendingTicketChatMetaRef.current.delete(cleanId);'));
    assert.ok((appCtx.match(/pendingTicketChatMetaRef\.current\.clear\(\);/g) || []).length >= 3);
  });

  test('ContactCentreView, InstallerTicketFullview, and TicketLiveChat have zero ref mutations inside attachment state updaters', () => {
    for (const file of [
      'src/components/contact/ContactCentreView.tsx',
      'src/components/portals/InstallerTicketFullview.tsx',
      'src/components/chat/TicketLiveChat.tsx'
    ]) {
      const src = readSrc(file);
      assert.ok(
        !/set(?:PendingAttachments|ChatAttachments)\(\s*\w+\s*=>\s*\{[\s\S]*?\.current\s*=/.test(src),
        `${file} must not mutate any ref inside setPendingAttachments/setChatAttachments updater`
      );
      assert.ok(
        !/set(?:PendingAttachments|ChatAttachments)\(\s*\w+\s*=>\s*\{[\s\S]*?applyDraftAttachmentUpdateForTicket/.test(
          src
        ),
        `${file} must compute applyDraftAttachmentUpdateForTicket outside state updater`
      );
    }
  });
});

// ============================================================================
// PART 5: LIVECHAT-02B1R6R1 — CHAT CATEGORY RECONCILIATION EDGE-CASE CORRECTION
// Uses exact production API contract shapes from:
// - POST /api/tickets/:id/messages (server.ts:27277-27285, 27380-27388)
// - mapSupabaseMessageToModel (server/appFlowHelpers.ts:256-302)
// NOTE: Runtime React DOM / Browser StrictMode tests are NOT TESTED here because
// jsdom/@testing-library/react/playwright/Chromium are not installed.
// ============================================================================
describe('B1R6R1 Unit Tests — Category Conflict Rules & SSE/HTTP Ordering (API Contract Shapes)', () => {
  // Mirrors POST /api/tickets/:id/messages JSON response contract
  interface SendMessageApiResponse {
    success: true;
    deduplicated: boolean;
    message: TicketMessage;
    ticket: Ticket;
    checkInTriggered: false;
    checkedIn: false;
    hasProgressTrigger: false;
  }

  // Mirrors mapSupabaseMessageToModel output (message carries `category`, never `chatCategory`)
  function makeApiMessage(overrides: Partial<TicketMessage> = {}): TicketMessage {
    return {
      id: overrides.id ?? 'msg_1766304300000_ab12',
      ...(overrides.clientMessageId !== undefined ? { clientMessageId: overrides.clientMessageId } : {}),
      ticketId: overrides.ticketId ?? 'tkt-r1',
      woNumber: overrides.woNumber ?? 'WO-R1-01',
      senderId: overrides.senderId ?? 'inst-1',
      senderName: overrides.senderName ?? 'Teknisi A',
      senderRole: overrides.senderRole ?? 'installer',
      text: overrides.text ?? 'Update instalasi ODP',
      category: overrides.category, // intentionally own-property `undefined` when omitted (matches mapSupabaseMessageToModel)
      attachments: overrides.attachments ?? [],
      timestamp: overrides.timestamp ?? '2026-12-21T02:05:00.000Z',
      updatedAt: overrides.updatedAt ?? overrides.timestamp ?? '2026-12-21T02:05:00.000Z',
      deliveredTo: overrides.deliveredTo ?? ['inst-1'],
      deliveredAt: overrides.deliveredAt ?? { 'inst-1': '2026-12-21T02:05:00.000Z' },
      readBy: overrides.readBy ?? ['inst-1'],
      readAt: overrides.readAt ?? { 'inst-1': '2026-12-21T02:05:00.000Z' },
      isCheckIn: Boolean(overrides.isCheckIn)
    };
  }

  function makeSendResponse(
    msg: TicketMessage,
    ticket: Ticket,
    deduplicated = false
  ): SendMessageApiResponse {
    return {
      success: true,
      deduplicated,
      message: msg,
      ticket,
      checkInTriggered: false,
      checkedIn: false,
      hasProgressTrigger: false
    };
  }

  test('R1-1: HTTP-first then SSE applies HTTP category once, ignores SSE duplicate/conflict, zero double count', () => {
    const baseTicket = makeTicket({
      id: 'tkt-r1',
      woNumber: 'WO-R1-01',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      lastMessageSnippet: 'Awal',
      chatCategory: 'PROGRESS'
    });
    const m1 = makeApiMessage({
      id: 'msg_1',
      timestamp: '2026-12-21T02:00:00.000Z',
      text: 'Awal',
      category: 'PROGRESS'
    });
    const m2Http = makeApiMessage({
      id: 'msg_2',
      clientMessageId: 'cmsg_2',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Kendala kabel putus',
      category: 'ISSUE'
    });
    const httpRes = makeSendResponse(m2Http, {
      ...baseTicket,
      chatMessagesCount: 2,
      lastMessageAt: '2026-12-21T02:05:00.000Z',
      lastMessageSnippet: 'Kendala kabel putus',
      chatCategory: 'ISSUE'
    });
    // SSE duplicate arrives after HTTP with conflicting category PROGRESS
    const m2Sse = makeApiMessage({
      ...m2Http,
      category: 'PROGRESS'
    });

    const store = createTicketMessagesSnapshotStore([m1]);
    const ledger = createProcessedChatMessageLedger();
    const countInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-r1', { count: 1, source: 'server_exact', isExact: true, observedCount: 1 }]
    ]);
    const complete = new Set(['tkt-r1']);

    // HTTP arrives first
    const mergedAfterHttp = store.apply(prev => mergeTicketMessagesSafe(prev, [httpRes.message]));
    const sendOutcome = ledger.recordWithOutcome('tkt-r1', httpRes.message, 'ISSUE');
    const snapHttp = captureChatMetadataSnapshot({
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: new Set(),
      completeHistoryTicketIds: complete
    });
    const ticketsAfterHttp = reconcileSendTicketMessageMetadata({
      tickets: [baseTicket],
      ticketId: 'tkt-r1',
      savedMessage: httpRes.message,
      mergedMessages: mergedAfterHttp,
      serverTicket: httpRes.ticket,
      deduplicated: httpRes.deduplicated,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed: sendOutcome.isNewlyProcessed,
      isCategoryEnrichment: sendOutcome.isCategoryEnrichment,
      hadPriorValidCategory: sendOutcome.hadPriorValidCategory,
      ...snapHttp,
      mutateCountInfo: false
    });
    assert.equal(ticketsAfterHttp[0].chatCategory, 'ISSUE');
    assert.equal(ticketsAfterHttp[0].chatMessagesCount, 2);
    assert.equal(sendOutcome.isNewlyProcessed, true);
    assert.equal(ledger.size(), 1);

    // SSE arrives second with conflicting category
    const mergedAfterSse = store.apply(prev => mergeTicketMessagesSafe(prev, [m2Sse]));
    const sseOutcomes = recordMessagesWithCategoryOutcomes(ledger, ticketsAfterHttp, [m2Sse]);
    const ticketsAfterSse = syncTicketsMetadataFromMessages(ticketsAfterHttp, [m2Sse], mergedAfterSse, {
      countInfoByTicketId: countInfo,
      messageOutcomes: sseOutcomes,
      completeHistoryTicketIds: complete,
      mutateCountInfo: false
    });
    assert.equal(mergedAfterSse.length, 2);
    assert.equal(ticketsAfterSse[0].chatMessagesCount, 2, 'No double count when SSE follows HTTP');
    assert.equal(ticketsAfterSse[0].chatCategory, 'ISSUE', 'SSE replay must not overwrite HTTP category ISSUE');
    assert.equal(ledger.size(), 1);
  });

  test('R1-2: SSE-first WITHOUT category then HTTP WITH category enriches chatCategory safely (both serverTicket and null fallback)', () => {
    for (const includeServerTicket of [true, false]) {
      const baseTicket = makeTicket({
        id: 'tkt-r1',
        woNumber: 'WO-R1-01',
        chatMessagesCount: 1,
        lastMessageAt: '2026-12-21T02:00:00.000Z',
        lastMessageSnippet: 'Awal',
        chatCategory: 'PROGRESS'
      });
      const m1 = makeApiMessage({
        id: 'msg_1',
        timestamp: '2026-12-21T02:00:00.000Z',
        text: 'Awal',
        category: 'PROGRESS'
      });
      const optimistic = makeApiMessage({
        id: 'optimistic_cmsg_2',
        clientMessageId: 'cmsg_2',
        timestamp: '2026-12-21T02:04:55.000Z',
        text: 'Laporan kendala ODP',
        category: 'ISSUE',
        deliveryStatus: 'sending'
      });
      // SSE arrives without category (own-property `category: undefined` like mapSupabaseMessageToModel)
      const m2SseNoCategory = makeApiMessage({
        id: 'msg_2',
        clientMessageId: 'cmsg_2',
        timestamp: '2026-12-21T02:05:00.000Z',
        text: 'Laporan kendala ODP',
        category: undefined
      });
      const m2HttpWithCategory = makeApiMessage({
        id: 'msg_2',
        clientMessageId: 'cmsg_2',
        timestamp: '2026-12-21T02:05:00.000Z',
        text: 'Laporan kendala ODP',
        category: 'ISSUE'
      });
      const httpRes = makeSendResponse(m2HttpWithCategory, {
        ...baseTicket,
        chatMessagesCount: 2,
        lastMessageAt: '2026-12-21T02:05:00.000Z',
        lastMessageSnippet: 'Laporan kendala ODP',
        chatCategory: 'ISSUE'
      });

      const store = createTicketMessagesSnapshotStore([m1, optimistic]);
      const ledger = createProcessedChatMessageLedger();
      const countInfo = new Map<string, TicketChatCountInfo>([
        ['tkt-r1', { count: 1, source: 'memory_lower_bound', isExact: false, observedCount: 1 }]
      ]);
      const complete = new Set(['tkt-r1']);

      // Step 1: SSE arrives FIRST without category
      const mergedAfterSse = store.apply(prev => mergeTicketMessagesSafe(prev, [m2SseNoCategory]));
      // Message-level category preserved from optimistic draft instead of being wiped by category: undefined
      assert.equal(mergedAfterSse.find(m => m.id === 'msg_2')?.category, 'ISSUE');

      const sseOutcomes = recordMessagesWithCategoryOutcomes(ledger, [baseTicket], [m2SseNoCategory]);
      const snapSse = captureChatMetadataSnapshot({
        countInfoByTicketId: countInfo,
        partialHistoryTicketIds: new Set(),
        completeHistoryTicketIds: complete
      });
      const ticketsAfterSse = syncTicketsMetadataFromMessages([baseTicket], [m2SseNoCategory], mergedAfterSse, {
        ...snapSse,
        messageOutcomes: sseOutcomes,
        mutateCountInfo: false
      });
      assert.equal(ticketsAfterSse[0].chatMessagesCount, 2);
      assert.equal(ticketsAfterSse[0].lastMessageAt, '2026-12-21T02:05:00.000Z');
      assert.equal(ticketsAfterSse[0].chatCategory, 'PROGRESS', 'Uncategorized SSE leaves prior ticket category');
      assert.equal(ledger.size(), 1);

      // Step 2: HTTP arrives SECOND with same clientMessageId and valid category ISSUE
      const mergedAfterHttp = store.apply(prev => mergeTicketMessagesSafe(prev, [httpRes.message]));
      const httpOutcome = ledger.recordWithOutcome('tkt-r1', httpRes.message, 'ISSUE');
      assert.equal(httpOutcome.isNewlyProcessed, false, 'Ledger must still deduplicate message identity');
      assert.equal(httpOutcome.hadPriorValidCategory, false);
      assert.equal(httpOutcome.isCategoryEnrichment, true);
      assert.equal(ledger.size(), 1, 'Ledger must stay at 1 unified entry');

      const snapHttp = captureChatMetadataSnapshot({
        countInfoByTicketId: countInfo,
        partialHistoryTicketIds: new Set(),
        completeHistoryTicketIds: complete
      });
      const pre = computeSendTicketMessageReconciliation({
        tickets: ticketsAfterSse,
        ticketId: 'tkt-r1',
        savedMessage: httpRes.message,
        mergedMessages: mergedAfterHttp,
        serverTicket: includeServerTicket ? httpRes.ticket : null,
        deduplicated: false,
        effectiveCategory: 'ISSUE',
        isNewlyProcessed: httpOutcome.isNewlyProcessed,
        isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
        hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
        ...snapHttp
      });
      const ticketsAfterHttp = reconcileSendTicketMessageMetadata({
        tickets: ticketsAfterSse,
        ticketId: 'tkt-r1',
        savedMessage: httpRes.message,
        mergedMessages: mergedAfterHttp,
        serverTicket: includeServerTicket ? httpRes.ticket : null,
        deduplicated: false,
        effectiveCategory: 'ISSUE',
        isNewlyProcessed: httpOutcome.isNewlyProcessed,
        isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
        hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
        ...snapHttp,
        mutateCountInfo: false
      });

      assert.deepEqual(pre.tickets, ticketsAfterHttp);
      assert.equal(mergedAfterHttp.length, 2, 'No duplicate message rows');
      assert.equal(ticketsAfterHttp[0].chatMessagesCount, 2, 'No double count after SSE-first then HTTP-second');
      assert.equal(
        ticketsAfterHttp[0].chatCategory,
        'ISSUE',
        `HTTP category ISSUE must apply after uncategorized SSE (includeServerTicket=${includeServerTicket})`
      );

      // Step 3: Late retry after a newer message (RESOLVED at 02:10) must NOT overwrite RESOLVED
      const ticketWithNewer = makeTicket({
        ...ticketsAfterHttp[0],
        lastMessageAt: '2026-12-21T02:10:00.000Z',
        lastMessageSnippet: 'Selesai',
        chatCategory: 'RESOLVED'
      });
      const retryOutcome = ledger.recordWithOutcome('tkt-r1', httpRes.message, 'ISSUE');
      assert.equal(retryOutcome.isNewlyProcessed, false);
      assert.equal(retryOutcome.hadPriorValidCategory, true);
      assert.equal(retryOutcome.isCategoryEnrichment, false);
      const afterLateRetry = reconcileSendTicketMessageMetadata({
        tickets: [ticketWithNewer],
        ticketId: 'tkt-r1',
        savedMessage: httpRes.message,
        mergedMessages: mergedAfterHttp,
        serverTicket: includeServerTicket ? httpRes.ticket : null,
        deduplicated: true,
        effectiveCategory: 'ISSUE',
        isNewlyProcessed: retryOutcome.isNewlyProcessed,
        isCategoryEnrichment: retryOutcome.isCategoryEnrichment,
        hadPriorValidCategory: retryOutcome.hadPriorValidCategory,
        ...snapHttp,
        mutateCountInfo: false
      });
      assert.equal(afterLateRetry[0].chatCategory, 'RESOLVED');
    }
  });

  test('R1-3: SSE-first WITH category then HTTP with conflicting category preserves first valid category without double count', () => {
    const baseTicket = makeTicket({
      id: 'tkt-r1',
      woNumber: 'WO-R1-01',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      chatCategory: 'PROGRESS'
    });
    const m1 = makeApiMessage({
      id: 'msg_1',
      timestamp: '2026-12-21T02:00:00.000Z',
      text: 'Awal',
      category: 'PROGRESS'
    });
    const m2SseWithCategory = makeApiMessage({
      id: 'msg_2',
      clientMessageId: 'cmsg_2',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan berkategori dari SSE',
      category: 'ISSUE'
    });
    const m2HttpConflicting = makeApiMessage({
      id: 'msg_2',
      clientMessageId: 'cmsg_2',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Pesan berkategori dari SSE',
      category: 'ESCALATION'
    });
    const httpRes = makeSendResponse(m2HttpConflicting, {
      ...baseTicket,
      chatMessagesCount: 2,
      lastMessageAt: '2026-12-21T02:05:00.000Z',
      lastMessageSnippet: 'Pesan berkategori dari SSE',
      chatCategory: 'ESCALATION'
    });

    const store = createTicketMessagesSnapshotStore([m1]);
    const ledger = createProcessedChatMessageLedger();
    const countInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-r1', { count: 1, source: 'memory_lower_bound', isExact: false, observedCount: 1 }]
    ]);
    const complete = new Set(['tkt-r1']);

    // SSE arrives FIRST with category ISSUE
    const mergedAfterSse = store.apply(prev => mergeTicketMessagesSafe(prev, [m2SseWithCategory]));
    const sseOutcomes = recordMessagesWithCategoryOutcomes(ledger, [baseTicket], [m2SseWithCategory]);
    const ticketsAfterSse = syncTicketsMetadataFromMessages([baseTicket], [m2SseWithCategory], mergedAfterSse, {
      countInfoByTicketId: countInfo,
      messageOutcomes: sseOutcomes,
      completeHistoryTicketIds: complete,
      mutateCountInfo: false
    });
    assert.equal(ticketsAfterSse[0].chatCategory, 'ISSUE');
    assert.equal(ticketsAfterSse[0].chatMessagesCount, 2);

    // HTTP arrives SECOND with conflicting category ESCALATION for same clientMessageId
    const mergedAfterHttp = store.apply(prev => mergeTicketMessagesSafe(prev, [httpRes.message]));
    const httpOutcome = ledger.recordWithOutcome('tkt-r1', httpRes.message, 'ESCALATION');
    assert.equal(httpOutcome.isNewlyProcessed, false);
    assert.equal(httpOutcome.hadPriorValidCategory, true);
    assert.equal(httpOutcome.priorCategory, 'ISSUE');
    assert.equal(httpOutcome.isCategoryEnrichment, false);

    const ticketsAfterHttp = reconcileSendTicketMessageMetadata({
      tickets: ticketsAfterSse,
      ticketId: 'tkt-r1',
      savedMessage: httpRes.message,
      mergedMessages: mergedAfterHttp,
      serverTicket: httpRes.ticket,
      deduplicated: false,
      effectiveCategory: 'ESCALATION',
      isNewlyProcessed: httpOutcome.isNewlyProcessed,
      isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
      hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
      countInfoByTicketId: countInfo,
      completeHistoryTicketIds: complete,
      mutateCountInfo: false
    });
    assert.equal(ticketsAfterHttp[0].chatCategory, 'ISSUE', 'SSE valid category must not be flipped by HTTP');
    assert.equal(ticketsAfterHttp[0].chatMessagesCount, 2, 'No double count');
    assert.equal(ledger.size(), 1);
  });

  test('R1-4, R1-5 & R1-6: older replay, identical-timestamp replay, identical-timestamp new message, and UNCLASSIFIED guard', () => {
    const existing = Object.freeze(
      makeTicket({
        id: 'tkt-conflict',
        chatMessagesCount: 5,
        lastMessageAt: '2026-12-21T05:00:00.000Z',
        lastMessageSnippet: 'Latest',
        chatCategory: 'ISSUE'
      })
    );

    // 4. Older replay (smaller timestamp)
    const olderReplay = computeTicketChatMetadataMonotonic(
      existing,
      { chatCategory: 'PROGRESS', lastMessageAt: '2026-12-21T04:59:59.000Z', lastMessageSnippet: 'Old' },
      { categoryContext: { messageId: 'm-old', isReplay: true, isNewlyProcessed: false } }
    );
    assert.equal(olderReplay.ticket.chatCategory, 'ISSUE');

    // 5a. Identical timestamp explicit replay
    const sameTsExplicitReplay = computeTicketChatMetadataMonotonic(
      existing,
      { chatCategory: 'PROGRESS', lastMessageAt: '2026-12-21T05:00:00.000Z' },
      {
        categoryContext: {
          messageId: 'm-5',
          clientMessageId: 'cm-5',
          origin: 'replay',
          isReplay: true,
          isNewlyProcessed: false
        }
      }
    );
    assert.equal(sameTsExplicitReplay.ticket.chatCategory, 'ISSUE');

    // 5b. Identical timestamp unknown origin defaults conservatively (no random overwrite)
    const sameTsUnknown = computeTicketChatMetadataMonotonic(existing, {
      chatCategory: 'PROGRESS',
      lastMessageAt: '2026-12-21T05:00:00.000Z'
    });
    assert.equal(sameTsUnknown.ticket.chatCategory, 'ISSUE');

    // 5c. Identical timestamp same message identity with valid existing category keeps existing
    const sameTsSameId = computeTicketChatMetadataMonotonic(
      existing,
      { chatCategory: 'ESCALATION', lastMessageAt: '2026-12-21T05:00:00.000Z' },
      {
        categoryContext: {
          messageId: 'm-5',
          clientMessageId: 'cm-5',
          existingMessageId: 'm-5',
          existingClientMessageId: 'cm-5',
          origin: 'new_message',
          isNewlyProcessed: true
        }
      }
    );
    assert.equal(sameTsSameId.ticket.chatCategory, 'ISSUE');

    // 6. Identical timestamp NEW message with valid category DOES apply
    const sameTsNewMsg = computeTicketChatMetadataMonotonic(
      existing,
      { chatCategory: 'RESOLVED', lastMessageAt: '2026-12-21T05:00:00.000Z' },
      {
        categoryContext: {
          messageId: 'm-6',
          clientMessageId: 'cm-6',
          existingMessageId: 'm-5',
          existingClientMessageId: 'cm-5',
          origin: 'new_message',
          isNewlyProcessed: true
        }
      }
    );
    assert.equal(sameTsNewMsg.ticket.chatCategory, 'RESOLVED');

    // UNCLASSIFIED never overwrites valid category (even on strictly newer timestamp or new message)
    const unclassifiedNewer = computeTicketChatMetadataMonotonic(
      existing,
      { chatCategory: 'UNCLASSIFIED', lastMessageAt: '2026-12-21T06:00:00.000Z' },
      { categoryContext: { messageId: 'm-7', origin: 'new_message', isNewlyProcessed: true } }
    );
    assert.equal(unclassifiedNewer.ticket.chatCategory, 'ISSUE');

    // Timestampless replay never overwrites timestamped valid category
    const noTsReplay = computeTicketChatMetadataMonotonic(
      existing,
      { chatCategory: 'PROGRESS', lastMessageAt: undefined },
      { categoryContext: { messageId: 'm-nots', isReplay: true } }
    );
    assert.equal(noTsReplay.ticket.chatCategory, 'ISSUE');
  });

  test('R1-7: same clientMessageId with different server IDs unifies identity, enriches category once, and never double counts', () => {
    const baseTicket = makeTicket({
      id: 'tkt-r1',
      woNumber: 'WO-R1-01',
      chatMessagesCount: 1,
      lastMessageAt: '2026-12-21T02:00:00.000Z',
      chatCategory: 'PROGRESS'
    });
    const m1 = makeApiMessage({ id: 'srv-1', timestamp: '2026-12-21T02:00:00.000Z', category: 'PROGRESS' });
    const sseAlt = makeApiMessage({
      id: 'srv-2-sse-alt',
      clientMessageId: 'cm-shared',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Status ODP',
      category: undefined
    });
    const httpCanonical = makeApiMessage({
      id: 'srv-2-http',
      clientMessageId: 'cm-shared',
      timestamp: '2026-12-21T02:05:00.000Z',
      text: 'Status ODP',
      category: 'ISSUE'
    });

    const store = createTicketMessagesSnapshotStore([m1]);
    const ledger = createProcessedChatMessageLedger();
    const countInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-r1', { count: 1, source: 'memory_lower_bound', isExact: false, observedCount: 1 }]
    ]);
    const complete = new Set(['tkt-r1']);

    const afterSseMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [sseAlt]));
    const sseOutcomes = recordMessagesWithCategoryOutcomes(ledger, [baseTicket], [sseAlt]);
    const afterSseTickets = syncTicketsMetadataFromMessages([baseTicket], [sseAlt], afterSseMsgs, {
      countInfoByTicketId: countInfo,
      messageOutcomes: sseOutcomes,
      completeHistoryTicketIds: complete,
      mutateCountInfo: false
    });
    assert.equal(ledger.size(), 1);
    assert.equal(afterSseTickets[0].chatMessagesCount, 2);
    assert.equal(afterSseTickets[0].chatCategory, 'PROGRESS');

    // HTTP arrives with DIFFERENT server id, SAME clientMessageId, and valid category ISSUE
    const afterHttpMsgs = store.apply(prev => mergeTicketMessagesSafe(prev, [httpCanonical]));
    const httpOutcome = ledger.recordWithOutcome('tkt-r1', httpCanonical, 'ISSUE');
    assert.equal(afterHttpMsgs.length, 2, 'Messages must collapse by clientMessageId');
    assert.equal(ledger.size(), 1, 'Ledger must unify both server ids onto 1 entry');
    assert.equal(ledger.has('tkt-r1', { id: 'srv-2-sse-alt' }), true);
    assert.equal(ledger.has('tkt-r1', { id: 'srv-2-http' }), true);
    assert.equal(httpOutcome.isNewlyProcessed, false);
    assert.equal(httpOutcome.isCategoryEnrichment, true);

    const afterHttpTickets = reconcileSendTicketMessageMetadata({
      tickets: afterSseTickets,
      ticketId: 'tkt-r1',
      savedMessage: httpCanonical,
      mergedMessages: afterHttpMsgs,
      serverTicket: null,
      deduplicated: false,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed: httpOutcome.isNewlyProcessed,
      isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
      hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
      countInfoByTicketId: countInfo,
      completeHistoryTicketIds: complete,
      mutateCountInfo: false
    });
    assert.equal(afterHttpTickets[0].chatMessagesCount, 2);
    assert.equal(afterHttpTickets[0].chatCategory, 'ISSUE');
  });

  test('R1-8 & R1-9: double invocation determinism and zero mutation of ledger or snapshot during pure helpers', () => {
    const frozenTicket = Object.freeze(
      makeTicket({
        id: 'tkt-freeze',
        chatMessagesCount: 2,
        lastMessageAt: '2026-12-21T02:05:00.000Z',
        lastMessageSnippet: 'Uncat SSE',
        chatCategory: 'PROGRESS'
      })
    );
    const frozenMsg = Object.freeze(
      makeApiMessage({
        id: 'msg-freeze-2',
        clientMessageId: 'cm-freeze-2',
        ticketId: 'tkt-freeze',
        timestamp: '2026-12-21T02:05:00.000Z',
        text: 'Uncat SSE',
        category: 'ISSUE'
      })
    );
    const frozenTickets = Object.freeze([frozenTicket]) as unknown as Ticket[];
    const frozenMerged = Object.freeze([frozenMsg]) as unknown as TicketMessage[];

    const baseCountInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-freeze', Object.freeze({ count: 2, source: 'server_exact', isExact: true, observedCount: 1 })]
    ]);
    const snapshot = captureChatMetadataSnapshot({
      countInfoByTicketId: baseCountInfo,
      partialHistoryTicketIds: new Set(),
      completeHistoryTicketIds: new Set(['tkt-freeze'])
    });
    const ledger = createProcessedChatMessageLedger();
    // Simulate SSE-first uncategorized already recorded
    ledger.recordWithOutcome('tkt-freeze', { ...frozenMsg, category: undefined });
    const httpOutcome = ledger.recordWithOutcome('tkt-freeze', frozenMsg, 'ISSUE');
    assert.equal(httpOutcome.isCategoryEnrichment, true);

    const ledgerSizeBefore = ledger.size();
    const ledgerTicketCountBefore = ledger.ticketCount();
    const snapshotCountBefore = Array.from(snapshot.countInfoByTicketId.entries());
    const snapshotPartialBefore = Array.from(snapshot.partialHistoryTicketIds.values());
    const snapshotCompleteBefore = Array.from(snapshot.completeHistoryTicketIds.values());

    const mono1 = computeTicketChatMetadataMonotonic(
      frozenTicket,
      { chatCategory: 'ISSUE', lastMessageAt: '2026-12-21T02:05:00.000Z' },
      {
        countInfoByTicketId: snapshot.countInfoByTicketId,
        categoryContext: {
          messageId: frozenMsg.id,
          clientMessageId: frozenMsg.clientMessageId,
          origin: 'same_message_enrichment',
          isCategoryEnrichment: true,
          isNewlyProcessed: false,
          isReplay: false
        }
      }
    );
    const mono2 = computeTicketChatMetadataMonotonic(
      frozenTicket,
      { chatCategory: 'ISSUE', lastMessageAt: '2026-12-21T02:05:00.000Z' },
      {
        countInfoByTicketId: snapshot.countInfoByTicketId,
        categoryContext: {
          messageId: frozenMsg.id,
          clientMessageId: frozenMsg.clientMessageId,
          origin: 'same_message_enrichment',
          isCategoryEnrichment: true,
          isNewlyProcessed: false,
          isReplay: false
        }
      }
    );
    assert.deepEqual(mono1, mono2);
    assert.equal(mono1.ticket.chatCategory, 'ISSUE');

    const comp1 = computeSendTicketMessageReconciliation({
      tickets: frozenTickets,
      ticketId: 'tkt-freeze',
      savedMessage: frozenMsg,
      mergedMessages: frozenMerged,
      serverTicket: null,
      deduplicated: false,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed: httpOutcome.isNewlyProcessed,
      isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
      hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
      ...snapshot
    });
    const comp2 = computeSendTicketMessageReconciliation({
      tickets: frozenTickets,
      ticketId: 'tkt-freeze',
      savedMessage: frozenMsg,
      mergedMessages: frozenMerged,
      serverTicket: null,
      deduplicated: false,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed: httpOutcome.isNewlyProcessed,
      isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
      hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
      ...snapshot
    });
    assert.deepEqual(comp1.tickets, comp2.tickets);
    assert.deepEqual(Array.from(comp1.countInfoUpdates.entries()), Array.from(comp2.countInfoUpdates.entries()));
    assert.deepEqual(Array.from(comp1.chatMetaUpdates.entries()), Array.from(comp2.chatMetaUpdates.entries()));

    const rec1 = reconcileSendTicketMessageMetadata({
      tickets: frozenTickets,
      ticketId: 'tkt-freeze',
      savedMessage: frozenMsg,
      mergedMessages: frozenMerged,
      serverTicket: null,
      deduplicated: false,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed: httpOutcome.isNewlyProcessed,
      isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
      hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
      ...snapshot,
      mutateCountInfo: false
    });
    const rec2 = reconcileSendTicketMessageMetadata({
      tickets: frozenTickets,
      ticketId: 'tkt-freeze',
      savedMessage: frozenMsg,
      mergedMessages: frozenMerged,
      serverTicket: null,
      deduplicated: false,
      effectiveCategory: 'ISSUE',
      isNewlyProcessed: httpOutcome.isNewlyProcessed,
      isCategoryEnrichment: httpOutcome.isCategoryEnrichment,
      hadPriorValidCategory: httpOutcome.hadPriorValidCategory,
      ...snapshot,
      mutateCountInfo: false
    });
    assert.deepEqual(rec1, rec2);
    assert.equal(rec1[0].chatCategory, 'ISSUE');

    // Verify ZERO mutation of ledger or snapshot across all pure helper invocations
    assert.equal(ledger.size(), ledgerSizeBefore);
    assert.equal(ledger.ticketCount(), ledgerTicketCountBefore);
    assert.deepEqual(Array.from(snapshot.countInfoByTicketId.entries()), snapshotCountBefore);
    assert.deepEqual(Array.from(snapshot.partialHistoryTicketIds.values()), snapshotPartialBefore);
    assert.deepEqual(Array.from(snapshot.completeHistoryTicketIds.values()), snapshotCompleteBefore);
  });
});

// ============================================================================
// B1R7 — AUTHORITATIVE MESSAGE COUNT, COMPLETENESS & COMPOSITE CURSOR HELPERS
// ============================================================================
describe('B1R7 Unit Tests — Authoritative Count Semantics & Completeness Helpers', () => {
  test('never promotes unverified serverTicket (+1 legacy payload) to server_exact', () => {
    const baseTicket = makeTicket({
      id: 'tkt-b1r7-1',
      chatMessagesCount: 50,
      lastMessageAt: '2026-12-21T05:00:00.000Z',
      lastMessageSnippet: 'P50'
    });
    const m51 = makeMessage({
      id: 'm51',
      clientMessageId: 'cm51',
      ticketId: 'tkt-b1r7-1',
      timestamp: '2026-12-21T05:01:00.000Z',
      text: 'P51'
    });

    const countInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-b1r7-1', { count: 50, source: 'server_exact', isExact: true, observedCount: 1 }]
    ]);

    // Missing serverCountSource / serverCountIsExact MUST NOT claim server_exact
    const unverified = computeSendTicketMessageReconciliation({
      tickets: [baseTicket],
      ticketId: 'tkt-b1r7-1',
      savedMessage: m51,
      mergedMessages: [m51],
      serverTicket: { chatMessagesCount: 51, lastMessageAt: m51.timestamp, lastMessageSnippet: 'P51' },
      isNewlyProcessed: true,
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: new Set(['tkt-b1r7-1']),
      completeHistoryTicketIds: new Set()
    });
    assert.equal(unverified.tickets[0].chatMessagesCount, 51);
    assert.equal(unverified.countInfoUpdates.get('tkt-b1r7-1')?.source, 'unknown');
    assert.equal(unverified.countInfoUpdates.get('tkt-b1r7-1')?.isExact, false);
    assert.equal(getAuthoritativeChatMessageCount(unverified.tickets[0], unverified.countInfoUpdates), null);

    // Explicitly authoritative source+isExact=true IS accepted as server_exact
    const verified = computeSendTicketMessageReconciliation({
      tickets: [baseTicket],
      ticketId: 'tkt-b1r7-1',
      savedMessage: m51,
      mergedMessages: [m51],
      serverTicket: { chatMessagesCount: 50, lastMessageAt: m51.timestamp, lastMessageSnippet: 'P51' },
      serverCountSource: 'server_exact',
      serverCountIsExact: true,
      serverAuthoritativeCount: 52,
      isNewlyProcessed: true,
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: new Set(['tkt-b1r7-1']),
      completeHistoryTicketIds: new Set()
    });
    assert.equal(verified.tickets[0].chatMessagesCount, 52);
    assert.equal(verified.countInfoUpdates.get('tkt-b1r7-1')?.source, 'server_exact');
    assert.equal(verified.countInfoUpdates.get('tkt-b1r7-1')?.isExact, true);
    assert.equal(getAuthoritativeChatMessageCount(verified.tickets[0], verified.countInfoUpdates), 52);

    // Claiming server_exact with isExact=false MUST be rejected
    const inconsistent = computeSendTicketMessageReconciliation({
      tickets: [baseTicket],
      ticketId: 'tkt-b1r7-1',
      savedMessage: m51,
      mergedMessages: [m51],
      serverTicket: { chatMessagesCount: 51, lastMessageAt: m51.timestamp, lastMessageSnippet: 'P51' },
      serverCountSource: 'server_exact',
      serverCountIsExact: false,
      isNewlyProcessed: true,
      countInfoByTicketId: countInfo,
      partialHistoryTicketIds: new Set(['tkt-b1r7-1']),
      completeHistoryTicketIds: new Set()
    });
    assert.equal(inconsistent.countInfoUpdates.get('tkt-b1r7-1')?.source, 'unknown');
    assert.equal(inconsistent.countInfoUpdates.get('tkt-b1r7-1')?.isExact, false);
    assert.equal(getAuthoritativeChatMessageCount(inconsistent.tickets[0], inconsistent.countInfoUpdates), null);
  });

  test('downgrades server_exact on strictly newer non-authoritative event without changing higher count', () => {
    const countInfo = new Map<string, TicketChatCountInfo>([
      ['tkt-b1r7-2', { count: 25, source: 'server_exact', isExact: true, observedCount: 25 }]
    ]);
    const exactTicket = makeTicket({
      id: 'tkt-b1r7-2',
      chatMessagesCount: 25,
      lastMessageAt: '2026-12-21T05:00:00.000Z',
      lastMessageSnippet: 'P25'
    });
    const { ticket, countInfo: updatedInfo } = computeTicketChatMetadataMonotonic(
      exactTicket,
      { lastMessageAt: '2026-12-21T05:02:00.000Z', lastMessageSnippet: 'P26' },
      { incomingSource: 'unknown', countInfoByTicketId: countInfo }
    );
    assert.equal(ticket.chatMessagesCount, 25);
    assert.equal(ticket.lastMessageSnippet, 'P26');
    assert.equal(updatedInfo?.source, 'memory_lower_bound');
    assert.equal(updatedInfo?.isExact, false);
    const mapAfter = new Map<string, TicketChatCountInfo>(updatedInfo ? [['tkt-b1r7-2', updatedInfo]] : []);
    assert.equal(getAuthoritativeChatMessageCount(ticket, mapAfter), null);
  });

  test('classifyHistoryResponseCompleteness strictly distinguishes complete, partial, and unknown', () => {
    assert.equal(classifyHistoryResponseCompleteness({ hasMore: false, isComplete: true, truncated: false }), 'complete');
    assert.equal(classifyHistoryResponseCompleteness({ hasMore: true, isComplete: false, truncated: false }), 'partial');
    assert.equal(classifyHistoryResponseCompleteness({ hasMore: false, isComplete: false, truncated: true }), 'partial');
    assert.equal(classifyHistoryResponseCompleteness({ hasMore: true, isComplete: true, truncated: false }), 'partial');
    // Missing isComplete MUST NOT promote partial/legacy responses to complete
    assert.equal(classifyHistoryResponseCompleteness({ hasMore: false }), 'unknown');
    assert.equal(classifyHistoryResponseCompleteness({ hasMore: false, isComplete: false }), 'unknown');
    assert.equal(classifyHistoryResponseCompleteness(null), 'unknown');
    assert.equal(classifyHistoryResponseCompleteness({}), 'unknown');
  });

  test('resolvePaginationBeforeTarget derives smallest persisted id for identical timestamps and ignores optimistic drafts', () => {
    const ts = '2026-12-21T06:00:00.000Z';
    const msgs: TicketMessage[] = [
      makeMessage({ id: 'optimistic_000', ticketId: 'tkt-b1r7-cur', timestamp: ts, deliveryStatus: 'sending' }),
      makeMessage({ id: 'msg_020', ticketId: 'tkt-b1r7-cur', timestamp: ts }),
      makeMessage({ id: 'msg_015', ticketId: 'tkt-b1r7-cur', timestamp: ts }),
      makeMessage({ id: 'msg_001', ticketId: 'other-tkt', timestamp: ts }),
      makeMessage({ id: 'msg_099', ticketId: 'tkt-b1r7-cur', timestamp: '2026-12-21T06:01:00.000Z' })
    ];

    assert.deepEqual(
      resolvePaginationBeforeTarget({
        messages: msgs,
        ticketId: 'tkt-b1r7-cur',
        beforeCursor: ts
      }),
      { before: ts, beforeId: 'msg_015' }
    );

    // Explicit beforeId wins
    assert.deepEqual(
      resolvePaginationBeforeTarget({
        messages: msgs,
        ticketId: 'tkt-b1r7-cur',
        beforeCursor: ts,
        beforeId: 'msg_012'
      }),
      { before: ts, beforeId: 'msg_012' }
    );

    // Composite c1. cursor is passed through intact
    assert.deepEqual(
      resolvePaginationBeforeTarget({
        messages: msgs,
        ticketId: 'tkt-b1r7-cur',
        beforeCursor: 'c1.eyJ0IjoiMjAyNi0xMi0yMVQwNjowMDowMC4wMDBaIiwiaWQiOiJtc2dfMDE1In0'
      }),
      { before: 'c1.eyJ0IjoiMjAyNi0xMi0yMVQwNjowMDowMC4wMDBaIiwiaWQiOiJtc2dfMDE1In0' }
    );
  });
});

describe('B1R7 Static Wiring Contracts — Authoritative Count & Composite Cursor', () => {
  test('server.ts eliminates +1 count writes and wires composite cursor + exact count metadata', () => {
    const serverSrc = readSrc('server.ts');
    assert.ok(!serverSrc.includes('(Number(ticketData.chatMessagesCount) || 0) + 1'));
    assert.ok(!serverSrc.includes('(Number(ticket.chatMessagesCount) || 0) + 1'));
    assert.ok(serverSrc.includes('countTicketMessagesInSupabase('));
    assert.ok(serverSrc.includes('parseTicketMessageCursor('));
    assert.ok(serverSrc.includes('compareTicketMessagesChronological'));
    assert.ok(serverSrc.includes('chatMessagesCountSource'));
    assert.ok(serverSrc.includes('chatMessagesCountIsExact'));
    assert.ok(serverSrc.includes('isComplete:'));
    assert.ok(serverSrc.includes('truncated:'));
    // Ensure kendala report route stays untouched (no clientMessageId injection added in B1R7)
    const kendalaStart = serverSrc.indexOf("app.post('/api/tickets/:id/kendala-report'");
    const kendalaEnd = serverSrc.indexOf("app.get('/api/tickets/:id/kendala-reports'", kendalaStart);
    assert.ok(kendalaStart > 0 && kendalaEnd > kendalaStart, 'kendala-report route must remain intact');
    const kendalaSection = serverSrc.slice(kendalaStart, kendalaEnd);
    assert.ok(!kendalaSection.includes('clientMessageId'), 'kendala-report must not gain clientMessageId in B1R7');
  });

  test('AppContext and supabaseDb wire strict completeness, composite cursor target, and getAuthoritativeChatMessageCount', () => {
    const appCtx = readSrc('src/context/AppContext.tsx');
    const dbSrc = readSrc('src/services/supabaseDb.ts');
    assert.ok(appCtx.includes('classifyHistoryResponseCompleteness(data)'));
    assert.ok(appCtx.includes('classifyHistoryResponseCompleteness(res)'));
    assert.ok(appCtx.includes('resolvePaginationBeforeTarget({'));
    assert.ok(appCtx.includes('getAuthoritativeChatMessageCount('));
    assert.ok(appCtx.includes('getTicketAuthoritativeChatCount'));
    assert.ok(appCtx.includes('serverCountSource: json.chatMessagesCountSource'));
    assert.ok(appCtx.includes('serverCountIsExact: json.chatMessagesCountIsExact'));
    assert.ok(dbSrc.includes("qs.set('beforeId'"));
    assert.ok(dbSrc.includes('totalMessagesCount'));
    assert.ok(dbSrc.includes('countSource'));
    assert.ok(dbSrc.includes('countIsExact'));
    assert.ok(dbSrc.includes('isComplete: json.isComplete === true'));
    assert.ok(dbSrc.includes('truncated: json.truncated === true'));
  });
});



