import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DebouncedDomainSyncCoordinator,
  deriveGlobalSyncStatus,
  SequenceGuard,
  SyncDomain
} from './globalRealtimeSyncService';

test('SequenceGuard tracks latest sequence per key and rejects stale responses', () => {
  const guard = new SequenceGuard();
  const s1 = guard.next('kpi');
  const s2 = guard.next('kpi');
  const sOther = guard.next('sla');

  assert.equal(guard.isLatest('kpi', s1), false);
  assert.equal(guard.isLatest('kpi', s2), true);
  assert.equal(guard.isLatest('sla', sOther), true);

  guard.reset('kpi');
  assert.equal(guard.current('kpi'), 0);
  assert.equal(guard.isLatest('sla', sOther), true);
});

test('DebouncedDomainSyncCoordinator coalesces burst events across domains into one flush', async () => {
  const flushes: SyncDomain[][] = [];
  const coordinator = new DebouncedDomainSyncCoordinator({
    debounceMs: 60,
    onFlush: async (domains) => {
      flushes.push(Array.from(domains).sort());
    }
  });

  coordinator.schedule('work_orders');
  coordinator.schedule(['kpi', 'work_orders']);
  coordinator.schedule('master_data');

  assert.deepEqual(coordinator.getPendingDomains().sort(), ['kpi', 'master_data', 'work_orders']);

  await new Promise(resolve => setTimeout(resolve, 95));
  assert.equal(flushes.length, 1);
  assert.deepEqual(flushes[0], ['kpi', 'master_data', 'work_orders']);
  assert.deepEqual(coordinator.getPendingDomains(), []);

  coordinator.dispose();
});

test('deriveGlobalSyncStatus accurately distinguishes Live SSE, Polling Sync, Syncing, Reconnecting, Offline, and Error', () => {
  const live = deriveGlobalSyncStatus({
    isOnline: true,
    syncStatus: 'SAVED',
    realtimeConnectionState: 'connected',
    realtimeStatusInfo: { transport: 'sse' },
    lastKpiUpdatedAt: '2026-11-28T05:00:00.000Z'
  });
  assert.equal(live.state, 'connected');
  assert.equal(live.isLiveSse, true);
  assert.equal(live.isPollingFallback, false);
  assert.equal(live.label, 'Live SSE');

  const polling = deriveGlobalSyncStatus({
    isOnline: true,
    syncStatus: 'SAVED',
    realtimeConnectionState: 'connected',
    realtimeStatusInfo: { transport: 'delta_polling' }
  });
  assert.equal(polling.state, 'polling');
  assert.equal(polling.isLiveSse, false);
  assert.equal(polling.isPollingFallback, true);
  assert.equal(polling.label, 'Polling Sync');

  const disconnectedFallback = deriveGlobalSyncStatus({
    isOnline: true,
    syncStatus: 'SAVED',
    realtimeConnectionState: 'disconnected',
    realtimeStatusInfo: { transport: 'sse' }
  });
  assert.equal(disconnectedFallback.state, 'polling');
  assert.equal(disconnectedFallback.label, 'Polling Fallback');

  const syncing = deriveGlobalSyncStatus({
    isOnline: true,
    syncStatus: 'SYNCING',
    realtimeConnectionState: 'connected',
    realtimeStatusInfo: { transport: 'sse' }
  });
  assert.equal(syncing.state, 'syncing');
  assert.equal(syncing.label, 'Syncing...');

  const reconnecting = deriveGlobalSyncStatus({
    isOnline: true,
    syncStatus: 'SAVED',
    realtimeConnectionState: 'reconnecting',
    realtimeStatusInfo: { transport: 'sse', reconnectAttempt: 2 }
  });
  assert.equal(reconnecting.state, 'reconnecting');
  assert.equal(reconnecting.label, 'Reconnecting (2)');

  const offline = deriveGlobalSyncStatus({
    isOnline: false,
    syncStatus: 'OFFLINE',
    realtimeConnectionState: 'disconnected'
  });
  assert.equal(offline.state, 'offline');
  assert.equal(offline.label, 'Offline');

  const err = deriveGlobalSyncStatus({
    isOnline: true,
    syncStatus: 'ERROR',
    realtimeConnectionState: 'connected',
    syncError: 'Timeout'
  });
  assert.equal(err.state, 'error');
  assert.equal(err.label, 'Sync Error');
  assert.equal(err.detailLabel, 'Timeout');
});
