import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  MAX_AUTO_SYNC_RETRIES,
  canAccessOfflineSyncCenter,
  computeSyncBackoffDelayMs,
  deriveUnifiedOfflineSyncState,
  ensureMutationIdempotencyKey,
  evaluateServerConflictForOfflineMutation,
  getUnuploadedPhotoDraftKeys,
  partitionSyncQueue,
  recoverInterruptedSyncItems,
  selectStaleCacheTicketsToKeep,
  type SyncQueueItemLike
} from '../src/services/offlineSyncEngineHelpers.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import { DEFAULT_SUBMENU_ITEMS } from '../src/constants/defaultConfig.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeQueueItem(overrides: Partial<SyncQueueItemLike> = {}): SyncQueueItemLike {
  return {
    id: 'sync_1',
    entity: 'ticket',
    entityId: 'wo_100',
    action: 'STATUS_CHANGE',
    summary: 'Update status Check-In',
    payload: { updates: { statusWOInstaller: 'In Progress' } },
    createdAt: '2026-11-29T10:00:00.000Z',
    user: { id: 'usr_inst_1', name: 'Budi Teknisi', role: 'installer' },
    retryCount: 0,
    status: 'pending',
    ...overrides
  };
}

test('Offline Sync UI state derivation covers all 5 operational states and server_unreachable', () => {
  const synced = deriveUnifiedOfflineSyncState({
    isOnline: true,
    serverReachable: true,
    isSyncing: false,
    pendingCount: 0,
    failedCount: 0
  });
  assert.equal(synced.status, 'SYNCED');
  assert.equal(synced.tone, 'success');
  assert.equal(synced.connectivity, 'online');

  const syncing = deriveUnifiedOfflineSyncState({
    isOnline: true,
    serverReachable: true,
    isSyncing: true,
    pendingCount: 2,
    failedCount: 0
  });
  assert.equal(syncing.status, 'SYNCING');
  assert.equal(syncing.tone, 'info');

  const queued = deriveUnifiedOfflineSyncState({
    isOnline: true,
    serverReachable: true,
    isSyncing: false,
    pendingCount: 3,
    failedCount: 0
  });
  assert.equal(queued.status, 'QUEUED');
  assert.equal(queued.tone, 'warning');
  assert.equal(queued.totalQueuedCount, 3);

  const syncError = deriveUnifiedOfflineSyncState({
    isOnline: true,
    serverReachable: true,
    isSyncing: false,
    pendingCount: 1,
    failedCount: 2,
    lastSyncError: 'Server 500'
  });
  assert.equal(syncError.status, 'SYNC_ERROR');
  assert.equal(syncError.tone, 'danger');
  assert.equal(syncError.failedCount, 2);
  assert.match(syncError.detail, /Server 500/);

  const unreachable = deriveUnifiedOfflineSyncState({
    isOnline: true,
    serverReachable: false,
    isSyncing: false,
    pendingCount: 0,
    failedCount: 0
  });
  assert.equal(unreachable.status, 'SYNC_ERROR');
  assert.equal(unreachable.connectivity, 'server_unreachable');

  const offline = deriveUnifiedOfflineSyncState({
    isOnline: false,
    serverReachable: false,
    isSyncing: false,
    pendingCount: 4,
    failedCount: 1
  });
  assert.equal(offline.status, 'OFFLINE');
  assert.equal(offline.tone, 'secondary');
  assert.equal(offline.connectivity, 'offline');
  assert.equal(offline.totalQueuedCount, 5);

  const simOffline = deriveUnifiedOfflineSyncState({
    isOnline: false,
    isSimulatedOffline: true,
    serverReachable: false,
    isSyncing: false,
    pendingCount: 0,
    failedCount: 0
  });
  assert.equal(simOffline.status, 'OFFLINE');
  assert.equal(simOffline.connectivity, 'simulated_offline');
});

test('Reload recovery resets interrupted syncing queue items back to pending without data loss', () => {
  const items: SyncQueueItemLike[] = [
    makeQueueItem({ id: 'q_syncing', status: 'syncing', nextRetryAt: '2026-11-29T10:05:00.000Z' }),
    makeQueueItem({ id: 'q_pending', status: 'pending' }),
    makeQueueItem({ id: 'q_failed', status: 'failed', retryCount: 3 })
  ];

  const { recoveredItems, recoveredCount } = recoverInterruptedSyncItems(items);
  assert.equal(recoveredCount, 1);
  assert.equal(recoveredItems[0].status, 'pending');
  assert.equal(recoveredItems[0].nextRetryAt, undefined);
  assert.equal(recoveredItems[1].status, 'pending');
  assert.equal(recoveredItems[2].status, 'failed');
});

test('Queue partitioning excludes failed & backoff items from immediate auto-sync loop', () => {
  const nowMs = Date.parse('2026-11-29T10:00:10.000Z');
  const items: SyncQueueItemLike[] = [
    makeQueueItem({ id: 'ready_1', status: 'pending', retryCount: 0 }),
    makeQueueItem({
      id: 'backoff_1',
      status: 'pending',
      retryCount: 1,
      nextRetryAt: '2026-11-29T10:00:30.000Z'
    }),
    makeQueueItem({ id: 'failed_explicit', status: 'failed', retryCount: 1 }),
    makeQueueItem({
      id: 'failed_max_retries',
      status: 'pending',
      retryCount: MAX_AUTO_SYNC_RETRIES
    }),
    makeQueueItem({ id: 'inflight_1', status: 'syncing' })
  ];

  const partitioned = partitionSyncQueue(items, nowMs);
  assert.deepEqual(
    partitioned.readyPending.map(i => i.id),
    ['ready_1']
  );
  assert.deepEqual(
    partitioned.backoffPending.map(i => i.id),
    ['backoff_1']
  );
  assert.deepEqual(
    partitioned.failed.map(i => i.id),
    ['failed_explicit', 'failed_max_retries']
  );
  assert.deepEqual(
    partitioned.inFlight.map(i => i.id),
    ['inflight_1']
  );
  assert.deepEqual(
    partitioned.allPending.map(i => i.id),
    ['ready_1', 'backoff_1']
  );
});

test('Exponential backoff with jitter grows smoothly and respects max cap', () => {
  const d0 = computeSyncBackoffDelayMs(0, { jitterRandom: () => 0.5 }); // exact 1.0x -> 3000ms
  const d1 = computeSyncBackoffDelayMs(1, { jitterRandom: () => 0.5 }); // exact 1.0x -> 6000ms
  const d2 = computeSyncBackoffDelayMs(2, { jitterRandom: () => 0.5 }); // exact 1.0x -> 12000ms
  const d10 = computeSyncBackoffDelayMs(10, { jitterRandom: () => 1.0 }); // capped at 60000ms

  assert.equal(d0, 3000);
  assert.equal(d1, 6000);
  assert.equal(d2, 12000);
  assert.equal(d10, 60_000);
});

test('Idempotency keys remain stable on retry and generate unique deterministic format when missing', () => {
  const explicit = ensureMutationIdempotencyKey({
    explicitKey: 'report_wo100_12345',
    action: 'REPORT',
    entityId: 'wo_100',
    actorId: 'usr_inst_1'
  });
  assert.equal(explicit, 'report_wo100_12345');

  const generated = ensureMutationIdempotencyKey({
    action: 'STATUS_CHANGE',
    entityId: 'wo-100',
    actorId: 'usr_inst_1',
    createdAt: '2026-11-29T10:00:00.000Z'
  });
  assert.match(generated, /^idemp_status_change_wo-100_usr_inst_1_/);
});

test('Server conflict protection prevents stale offline overwrites of Dispatch/Leader updates', () => {
  const baseItem = makeQueueItem({
    action: 'REPORT',
    baseUpdatedAt: '2026-11-29T09:00:00.000Z',
    user: { id: 'usr_inst_1', name: 'Teknisi A', role: 'installer' }
  });

  // 1. Approved / Closed by Dispatch on server
  const approvedConflict = evaluateServerConflictForOfflineMutation(
    { id: 'wo_100', approvalStatus: 'APPROVED', statusWOAgent: 'Closed' },
    baseItem,
    'server_wins'
  );
  assert.equal(approvedConflict.hasConflict, true);
  assert.equal(approvedConflict.code, 'CONFLICT_ALREADY_APPROVED_OR_CLOSED');

  // 2. Reassigned to another installer by Leader on server
  const reassignedConflict = evaluateServerConflictForOfflineMutation(
    {
      id: 'wo_100',
      installerId: 'usr_inst_2',
      installerName: 'Teknisi B',
      updatedAt: '2026-11-29T09:05:00.000Z',
      updatedBy: 'Leader Area'
    },
    baseItem,
    'server_wins'
  );
  assert.equal(reassignedConflict.hasConflict, true);
  assert.equal(reassignedConflict.code, 'CONFLICT_REASSIGNED_BY_LEADER');

  // 3. Newer server edit by Dispatch/Leader under server_wins
  const newerServerConflict = evaluateServerConflictForOfflineMutation(
    {
      id: 'wo_100',
      installerId: 'usr_inst_1',
      installerName: 'Teknisi A',
      updatedAt: '2026-11-29T09:10:00.000Z',
      updatedBy: 'Dispatch Ops'
    },
    baseItem,
    'server_wins'
  );
  assert.equal(newerServerConflict.hasConflict, true);
  assert.equal(newerServerConflict.code, 'CONFLICT_SERVER_NEWER');

  // 4. Same installer retry without newer Dispatch/Leader edit proceeds cleanly
  const cleanResult = evaluateServerConflictForOfflineMutation(
    {
      id: 'wo_100',
      installerId: 'usr_inst_1',
      installerName: 'Teknisi A',
      updatedAt: '2026-11-29T08:50:00.000Z',
      updatedBy: 'Teknisi A'
    },
    baseItem,
    'server_wins'
  );
  assert.equal(cleanResult.hasConflict, false);
});

test('Photo evidence un-uploaded draft detector identifies pending_offline, failed, and local data URLs', () => {
  const keys = getUnuploadedPhotoDraftKeys({
    technicalReport: {
      photoSlots: [
        { slotKey: 'rumah_tampak_depan', url: 'https://cdn.example.com/ok.jpg', uploadStatus: 'uploaded', storagePath: 'wo/1.jpg' },
        { slotKey: 'redaman_fat', url: 'data:image/jpeg;base64,abc', uploadStatus: 'pending_offline' },
        { slotKey: 'modem_sn', url: 'data:image/jpeg;base64,xyz', uploadStatus: 'failed' },
        { slotKey: 'speedtest_hasil', url: 'data:image/jpeg;base64,raw' }
      ]
    }
  });
  assert.deepEqual(keys, ['redaman_fat', 'modem_sn', 'speedtest_hasil']);
});

test('Stale cache compaction preserves all pending dirty tickets while evicting old synced cache', () => {
  const nowMs = Date.parse('2026-11-29T12:00:00.000Z');
  const tickets = [
    {
      id: 'dirty_old',
      updatedAt: '2026-10-01T10:00:00.000Z',
      _offlineSyncStatus: 'pending'
    },
    {
      id: 'synced_very_old',
      updatedAt: '2026-10-01T10:00:00.000Z',
      _offlineSyncStatus: 'synced'
    },
    {
      id: 'synced_recent',
      updatedAt: '2026-11-28T10:00:00.000Z',
      _offlineSyncStatus: 'synced'
    }
  ] as any[];

  const { kept, removedCount } = selectStaleCacheTicketsToKeep(tickets, {
    maxTickets: 10,
    maxAgeDays: 14,
    nowMs
  });
  assert.equal(removedCount, 1);
  assert.deepEqual(
    kept.map(t => t.id),
    ['dirty_old', 'synced_recent']
  );
});

test('RBAC: Offline Sync Center is strictly restricted to Superadmin across helpers, config, and navigation', () => {
  assert.equal(canAccessOfflineSyncCenter('super_admin'), true);
  assert.equal(canAccessOfflineSyncCenter('dispatch'), false);
  assert.equal(canAccessOfflineSyncCenter('leader'), false);
  assert.equal(canAccessOfflineSyncCenter('installer'), false);
  assert.equal(canAccessOfflineSyncCenter(null), false);

  const navItem =
    DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'data_sync') ||
    DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'offline_sync');
  assert.ok(navItem, 'data_sync navigation item must exist');
  assert.deepEqual(navItem.roles, ['super_admin']);

  const submenuItem =
    DEFAULT_SUBMENU_ITEMS.find(m => m.id === 'data_sync') ||
    DEFAULT_SUBMENU_ITEMS.find(m => m.id === 'offline_sync');
  assert.ok(submenuItem, 'data_sync submenu item must exist in defaultConfig');
  assert.deepEqual(submenuItem.roles, ['super_admin']);

  assert.equal(canRoleNavigateToTab('super_admin', 'offline_sync'), true);
  assert.equal(canRoleNavigateToTab('super_admin', 'data_sync'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'offline_sync'), false);
  assert.equal(canRoleNavigateToTab('dispatch', 'data_sync'), false);
  assert.equal(canRoleNavigateToTab('leader', 'offline_sync'), false);
  assert.equal(canRoleNavigateToTab('installer', 'offline_sync'), false);
});

test('Operational-Friendly UI architecture: zero modal triggers in Installer portals & App shell', () => {
  const appSrc = readWorkspaceFile('src/App.tsx');
  assert.ok(
    !appSrc.includes('<OfflineSyncModal'),
    'App.tsx must not mount intrusive global OfflineSyncModal'
  );
  assert.ok(
    appSrc.includes("case 'offline_sync':"),
    'App.tsx must route offline_sync tab inside protected Superadmin view'
  );

  const installerFiles = [
    'src/components/portals/InstallerDashboardView.tsx',
    'src/components/portals/InstallerPortal.tsx',
    'src/components/portals/InstallerTicketFullview.tsx',
    'src/components/notification/useNotificationCenter.ts'
  ];
  for (const rel of installerFiles) {
    const src = readWorkspaceFile(rel);
    assert.ok(
      !src.includes('setIsOfflineModalOpen'),
      `${rel} must not call setIsOfflineModalOpen`
    );
    assert.ok(
      !src.includes('OfflineSyncModal'),
      `${rel} must not import or render OfflineSyncModal`
    );
  }

  const headerSrc = readWorkspaceFile('src/components/layout/Header.tsx');
  assert.ok(!headerSrc.includes('setIsOfflineModalOpen'));
  assert.ok(headerSrc.includes('CompactSyncIndicator'));
  assert.ok(!headerSrc.includes('Pusat Sinkronisasi Offline'));

  const bannerSrc = readWorkspaceFile('src/components/offline/OfflineBanner.tsx');
  assert.ok(!bannerSrc.includes('setIsOfflineModalOpen'));
  assert.ok(bannerSrc.includes('canAccessOfflineSyncCenter'));
});
