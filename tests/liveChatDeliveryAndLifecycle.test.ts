import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Ticket, TicketMessage } from '../src/types/index.ts';
import {
  createPreviewUrlRegistry,
  formatMessageMetadataSnippet,
  isTicketRefreshStillCurrent,
  mergeTicketChatMetadataMonotonic,
  mergeTicketMessagesSafe,
  syncTicketsMetadataFromMessages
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

// 1. Dua tiket refresh bersamaan
test('Scenario 1: concurrent refreshes for ticket A and ticket B remain valid per ticket', () => {
  const seqByTicket = new Map<string, number>();
  let globalSeq = 0;
  const sessionEpoch = 1;

  const reqA = ++globalSeq;
  seqByTicket.set('tkt-A', reqA);

  const reqB = ++globalSeq;
  seqByTicket.set('tkt-B', reqB);

  // Ticket A finishes after Ticket B started — MUST NOT be treated as aborted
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

  // Ticket B is also current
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

  // Logout/session reset invalidates both tickets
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

// 3. Perpindahan tiket saat refresh berlangsung
test('Scenario 3: AppContext uses per-ticket refresh validity and components terminate loading safely', () => {
  const appCtx = readSrc('src/context/AppContext.tsx');
  assert.ok(
    appCtx.includes('isTicketRefreshStillCurrent({'),
    'AppContext refreshMessagesForTicket must validate using isTicketRefreshStillCurrent'
  );
  assert.ok(
    appCtx.includes('chatRefreshSeqByTicketRef.current.clear()'),
    'AppContext reset/logout must clear per-ticket sequence map'
  );
  assert.ok(
    !appCtx.includes('aborted: reqSeq !== chatRefreshGlobalSeqRef.current'),
    'AppContext must NOT compare per-ticket aborted flag against global sequence'
  );
  assert.ok(
    appCtx.includes('aborted: false,'),
    'Valid refresh response must explicitly return aborted: false'
  );

  // Aborted controller rejects in-flight ticket switch refresh
  assert.equal(
    isTicketRefreshStillCurrent({
      signalAborted: true,
      capturedSessionEpoch: 1,
      currentSessionEpoch: 1,
      latestSeqForTicket: 5,
      requestSeq: 5
    }),
    false
  );

  // TicketLiveChat, ContactCentreView, and InstallerTicketFullview must clear loading before checking res.aborted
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
  }
});

// 4. Perpindahan tiket saat pengiriman pesan berlangsung
test('Scenario 4: switching tickets during sendTicketMessage does not clear or leak into new ticket composer', () => {
  for (const file of [
    'src/components/chat/TicketLiveChat.tsx',
    'src/components/contact/ContactCentreView.tsx',
    'src/components/portals/InstallerTicketFullview.tsx'
  ]) {
    const src = readSrc(file);
    assert.ok(
      src.includes('const sendTicketId = '),
      `${file} must capture sendTicketId before awaiting sendTicketMessage`
    );
    assert.ok(
      /current(Chat|Active)?TicketIdRef\.current === sendTicketId/.test(src),
      `${file} must only clear active composer when still viewing sendTicketId`
    );
  }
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

  // Refresh while failed draft exists must preserve draft
  const afterRefresh = mergeTicketMessagesSafe([failedDraft], [], {
    replaceTicketIds: new Set(['tkt-1']),
    replaceWoNumbers: new Set(['WO-1001'])
  });
  assert.equal(afterRefresh.length, 1);
  assert.equal(afterRefresh[0].id, `optimistic_${clientMsgId}`);
  assert.equal(afterRefresh[0].deliveryStatus, 'failed');

  // Retry succeeds and server returns persisted message with same clientMessageId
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

  const appCtx = readSrc('src/context/AppContext.tsx');
  assert.ok(
    appCtx.includes('ticketMessagesRef.current.find(m => m.id === localMessageId)'),
    'retryTicketMessage fallback should read ticketMessagesRef.current to avoid stale closure'
  );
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

  // SSE delivers msg2 (e.g., local JSON mode without work_orders broadcast)
  const mergedAfterSse = mergeTicketMessagesSafe([msg1], [msg2]);
  const ticketsAfterSse = syncTicketsMetadataFromMessages([baseTicket], [msg2], mergedAfterSse);
  assert.equal(ticketsAfterSse[0].chatMessagesCount, 2);
  assert.equal(ticketsAfterSse[0].lastMessageAt, '2026-12-21T02:05:00.000Z');
  assert.equal(ticketsAfterSse[0].lastMessageSnippet, '[Foto: odp.jpg]');

  // Delta Sync delivers msg2 again — count MUST stay 2, same reference returned
  const mergedAfterDelta = mergeTicketMessagesSafe(mergedAfterSse, [msg2]);
  const ticketsAfterDelta = syncTicketsMetadataFromMessages(ticketsAfterSse, [msg2], mergedAfterDelta);
  assert.equal(ticketsAfterDelta[0].chatMessagesCount, 2);
  assert.equal(ticketsAfterDelta, ticketsAfterSse);

  // Older message arrives out-of-order — MUST NOT overwrite newer lastMessageAt/snippet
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

  // Paginated server ticket with higher chatMessagesCount (120) must NEVER regress to observedCount (3)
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

  // Monotonic sendTicketMessage server ticket merge never regresses newer SSE metadata
  const mergedSendTicket = mergeTicketChatMetadataMonotonic(paginatedTicket, {
    chatMessagesCount: 119,
    lastMessageAt: '2026-12-21T02:09:00.000Z',
    lastMessageSnippet: 'Lebih lama'
  });
  assert.equal(mergedSendTicket.chatMessagesCount, 120);
  assert.equal(mergedSendTicket.lastMessageAt, '2026-12-21T02:10:00.000Z');
  assert.equal(mergedSendTicket.lastMessageSnippet, 'Terbaru di server');

  // Snippet helper handles photo without fileName
  assert.equal(
    formatMessageMetadataSnippet({
      text: '  ',
      attachments: [{ id: 'x', type: 'image', url: '/x', fileName: '', fileSize: 100, mimeType: 'image/jpeg' }]
    }),
    '[Foto]'
  );
  assert.ok(readSrc('src/context/AppContext.tsx').includes('syncTicketsMetadataFromMessages('));
  assert.ok(readSrc('src/context/AppContext.tsx').includes('mergeTicketChatMetadataMonotonic('));
});

// 8 & 9. Installer reconnect, refresh, abort on ticket switch/unmount, error handling
test('Scenario 8 & 9: InstallerTicketFullview wires AbortController, reconnect version, accessibility guard, and error/aborted handling', () => {
  const installerSrc = readSrc('src/components/portals/InstallerTicketFullview.tsx');
  assert.ok(installerSrc.includes('liveChatReconnectVersion'), 'Installer must reconcile on liveChatReconnectVersion');
  assert.ok(installerSrc.includes('new AbortController()'), 'Installer must abort refresh requests on switch/unmount');
  assert.ok(installerSrc.includes('controller.abort()'), 'Installer effect cleanup must abort in-flight request');
  assert.ok(installerSrc.includes('isChatTicketAccessible'), 'Installer must guard refresh to active accessible ticket');
  assert.ok(installerSrc.includes('if (res.ok === false)'), 'Installer must handle res.ok === false error state');
  assert.ok(installerSrc.includes('if (res.aborted) return;'), 'Installer must treat aborted separately from error');
  assert.ok(installerSrc.includes('isLoadingMessages={isLoadingChatMessages}'), 'Installer must forward loading state');
  assert.ok(installerSrc.includes('messagesError={chatMessagesLoadError}'), 'Installer must forward error state');
  assert.ok(installerSrc.includes('onRetryLoadMessages='), 'Installer must forward retry handler');
});

// 10, 11, 12. Attachment preview URL cleanup (removed early, cross-ticket upload, unmount, no double revoke)
test('Scenario 10, 11, 12: PreviewUrlRegistry safely tracks, revokes on remove/replace/unmount, skips active refs, prevents double revoke', () => {
  const revoked: string[] = [];
  const registry = createPreviewUrlRegistry(url => {
    revoked.push(url);
  });

  // Track blob URLs and ignore non-blob URLs
  assert.equal(registry.track('https://example.com/photo.jpg'), null);
  assert.equal(registry.track('blob:http://localhost/att-1'), 'blob:http://localhost/att-1');
  assert.equal(registry.track('blob:http://localhost/att-2'), 'blob:http://localhost/att-2');
  assert.equal(registry.size(), 2);

  // Scenario 10: removed before upload finishes -> revoke immediately, second revoke is a no-op
  registry.revokeIfUnused('blob:http://localhost/att-1', () => false);
  registry.revoke('blob:http://localhost/att-1');
  assert.deepEqual(revoked, ['blob:http://localhost/att-1']);
  assert.equal(registry.has('blob:http://localhost/att-1'), false);

  // Active reference guard prevents premature revoke
  registry.revokeIfUnused('blob:http://localhost/att-2', () => true);
  assert.equal(registry.has('blob:http://localhost/att-2'), true);
  assert.deepEqual(revoked, ['blob:http://localhost/att-1']);

  // Scenario 12: unmount revokes all remaining tracked URLs exactly once
  registry.revokeAll();
  registry.revokeAll();
  assert.deepEqual(revoked, ['blob:http://localhost/att-1', 'blob:http://localhost/att-2']);
  assert.equal(registry.size(), 0);

  // Throwing revoke implementation does not crash cleanup
  const throwingRegistry = createPreviewUrlRegistry(() => {
    throw new Error('invalid url');
  });
  throwingRegistry.track('blob:http://localhost/broken');
  assert.doesNotThrow(() => throwingRegistry.revokeAll());

  // Scenario 11: verify all 3 UI components track, isolate by targetTicketId, and revoke on unmount
  for (const file of [
    'src/components/chat/TicketLiveChat.tsx',
    'src/components/contact/ContactCentreView.tsx',
    'src/components/portals/InstallerTicketFullview.tsx'
  ]) {
    const src = readSrc(file);
    assert.ok(src.includes('createPreviewUrlRegistry()'), `${file} must use createPreviewUrlRegistry`);
    assert.ok(src.includes('revokeAll()'), `${file} must revokeAll preview URLs on unmount`);
    assert.ok(src.includes('const targetTicketId = '), `${file} must capture targetTicketId for uploads`);
    assert.ok(src.includes('excludeIds'), `${file} must exclude replaced/removed attachment IDs from ref check`);
  }
});
