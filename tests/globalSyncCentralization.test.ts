import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GLOBAL_AUTO_SYNC_INTERVAL_MS,
  SYNC_INDICATOR_ALLOWED_TABS,
  isSyncIndicatorAllowedOnTab,
  shouldAdvanceWatermark
} from '../src/services/globalRealtimeSyncService';
import { dedupedFetch, clearInFlightFetch } from '../src/services/woSyncEngine';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('GLOBAL_AUTO_SYNC_INTERVAL_MS is locked to 10,000 ms (10 seconds)', () => {
  assert.equal(GLOBAL_AUTO_SYNC_INTERVAL_MS, 10_000);
});

test('shouldAdvanceWatermark enforces monotonic server timestamps', () => {
  assert.equal(shouldAdvanceWatermark('', '2026-12-01T05:00:00.000Z'), true);
  assert.equal(shouldAdvanceWatermark(null, '2026-12-01T05:00:00.000Z'), true);
  assert.equal(
    shouldAdvanceWatermark('2026-12-01T05:00:00.000Z', '2026-12-01T05:00:10.000Z'),
    true
  );
  assert.equal(
    shouldAdvanceWatermark('2026-12-01T05:00:00.000Z', '2026-12-01T05:00:00.000Z'),
    true
  );
  assert.equal(
    shouldAdvanceWatermark('2026-12-01T05:00:10.000Z', '2026-12-01T05:00:05.000Z'),
    false
  );
  assert.equal(shouldAdvanceWatermark('2026-12-01T05:00:10.000Z', 'invalid-date'), false);
  assert.equal(shouldAdvanceWatermark('2026-12-01T05:00:10.000Z', ''), false);
});

test('isSyncIndicatorAllowedOnTab strictly restricts visual indicators to Database, Sync Monitoring, and App Setting tabs', () => {
  const allowedTabs = [
    'database_management',
    'data_deletion',
    'database_sync',
    'setup',
    'settings',
    'users',
    'management_role',
    'nav_config',
    'ui_builder',
    'system_health',
    'workflows',
    'offline_sync',
    'sound_settings',
    'email_notifications',
    'droplist_management',
    'setting_droplist_status',
    'setting_droplist_reason',
    'setting_droplist_rootcause'
  ];

  for (const tab of allowedTabs) {
    assert.equal(isSyncIndicatorAllowedOnTab(tab), true, `Expected ${tab} to be allowed`);
    assert.equal(SYNC_INDICATOR_ALLOWED_TABS.has(tab), true);
  }

  const disallowedOperationalTabs = [
    '',
    null,
    undefined,
    'dashboard',
    'tickets',
    'verification_desk',
    'monitoring_maps',
    'wo_assignment',
    'reassign_wo',
    'progress_dashboard',
    'installer_dashboard',
    'installer_portal',
    'installer_tasks',
    'installer_whatsapp',
    'installer_chat',
    'sla_monitoring',
    'contact_centre',
    'import',
    'form_sameday',
    'report_data_wo',
    'contractor_recap',
    'leader_portal',
    'overdue_wo',
    'quota_settings'
  ];

  for (const tab of disallowedOperationalTabs) {
    assert.equal(isSyncIndicatorAllowedOnTab(tab), false, `Expected ${String(tab)} to be disallowed`);
  }
});

test('dedupedFetch + clearInFlightFetch prevents aborted older promises from clobbering newer forced requests', async () => {
  let resolveFirst!: (val: string) => void;
  let resolveSecond!: (val: string) => void;

  const p1 = dedupedFetch(
    'sync:delta:test',
    () =>
      new Promise<string>(resolve => {
        resolveFirst = resolve;
      })
  );

  const p1Dup = dedupedFetch('sync:delta:test', async () => 'should-not-run');
  assert.equal(p1, p1Dup);

  clearInFlightFetch('sync:delta:test');

  const p2 = dedupedFetch(
    'sync:delta:test',
    () =>
      new Promise<string>(resolve => {
        resolveSecond = resolve;
      })
  );
  assert.notEqual(p1, p2);

  await Promise.resolve();

  // Older request settles first; must NOT remove p2 from inFlightRequests
  resolveFirst('stale-1');
  assert.equal(await p1, 'stale-1');

  const p2Dup = dedupedFetch('sync:delta:test', async () => 'should-still-dedup-p2');
  assert.equal(p2, p2Dup);

  resolveSecond('fresh-2');
  assert.equal(await p2, 'fresh-2');
  clearInFlightFetch('sync:delta:test');
});

test('Global sync engine uses 10s interval, guards auth/logout cleanup, and never re-adds removed roles', () => {
  const appCtx = readSrc('src/context/AppContext.tsx');
  const supabaseDbSrc = readSrc('src/services/supabaseDb.ts');
  const serverSrc = readSrc('server.ts');

  assert.ok(appCtx.includes('GLOBAL_AUTO_SYNC_INTERVAL_MS'));
  assert.ok(appCtx.includes("clearInFlightFetch('sync:delta')"));
  assert.ok(appCtx.includes('shouldAdvanceWatermark'));
  assert.ok(appCtx.includes('syncSeqGuardRef.current.reset()'));
  assert.ok(!appCtx.includes('management_data'));
  assert.ok(!appCtx.includes('it_support'));

  assert.ok(supabaseDbSrc.includes('private recommendedPollMs = 10000;'));
  assert.ok(serverSrc.includes('recommendedPollMs: 10000'));
});

test('Operational views hide global sync badges while the 3 centralized views display truthful WIB sync indicators', () => {
  const headerSrc = readSrc('src/components/layout/Header.tsx');
  assert.ok(headerSrc.includes('CompactSyncIndicator'));
  assert.ok(headerSrc.includes('isSyncIndicatorAllowedOnTab(activeTab)'));
  assert.ok(!headerSrc.includes('data-testid="cloud-sync-indicator"'));
  assert.ok(!headerSrc.includes('data-testid="installer-compact-sync-indicator"'));
  assert.ok(!headerSrc.includes('renderConnectionMonitorPopover'));

  const operationalFiles = [
    'src/components/tickets/TicketsTable.tsx',
    'src/components/portals/InstallerTicketFullview.tsx',
    'src/components/portals/InstallerDashboardView.tsx',
    'src/components/dashboard/OpsCommandHero.tsx',
    'src/components/dashboard/DashboardKpiSummaryCards.tsx',
    'src/components/dashboard/DispatchVerificationDesk.tsx',
    'src/components/dashboard/StitchOpsCommandCenter.tsx',
    'src/components/dashboard/SlaAnalyticsAccordion.tsx',
    'src/components/sla/SlaTelemetryDashboardView.tsx',
    'src/components/portals/LeaderPortal.tsx',
    'src/components/portals/StitchLeaderCommandHub.tsx',
    'src/components/portals/LeaderProgressDashboardView.tsx',
    'src/components/portals/LeaderReassignView.tsx',
    'src/components/tickets/TicketDetailModal.tsx',
    'src/components/reports/ContractorAreaRecapView.tsx',
    'src/components/maps/MonitoringMapsView.tsx'
  ];

  for (const file of operationalFiles) {
    const src = readSrc(file);
    assert.ok(!src.includes('globalSyncStatus'), `${file} must not render globalSyncStatus`);
    assert.ok(!src.includes('RealtimeSyncIndicator'), `${file} must not render RealtimeSyncIndicator`);
    assert.ok(!src.includes('CompactSyncIndicator'), `${file} must not render CompactSyncIndicator`);
    assert.ok(!src.includes('Auto-Refresh (10s)'), `${file} must not expose duplicate 10s toggle`);
    assert.ok(!src.includes('Auto-Refresh 15s'), `${file} must not expose duplicate 15s toggle`);
    assert.ok(!src.includes('SUPABASE SYNC:'), `${file} must not render SUPABASE SYNC strip`);
  }

  const dbMgmtSrc = readSrc('src/components/database/DatabaseManagementView.tsx');
  const dbSyncSrc = readSrc('src/components/database/DatabaseSyncMonitoringView.tsx');
  const setupHubSrc = readSrc('src/components/setup/SetupHubView.tsx');

  for (const [name, src] of [
    ['DatabaseManagementView.tsx', dbMgmtSrc],
    ['DatabaseSyncMonitoringView.tsx', dbSyncSrc],
    ['SetupHubView.tsx', setupHubSrc]
  ]) {
    assert.ok(src.includes('<RealtimeSyncIndicator'), `${name} must render <RealtimeSyncIndicator>`);
    assert.ok(src.includes('globalSyncStatus.state'), `${name} must bind truthful globalSyncStatus.state`);
    assert.ok(src.includes('lastSyncTime'), `${name} must pass lastSyncTime`);
  }

  assert.ok(!setupHubSrc.includes("'SSE Live Sync Active'"));
  assert.ok(!setupHubSrc.includes("'SSE Active'"));
  assert.ok(dbSyncSrc.includes("timeZone: 'Asia/Jakarta'"));
});
