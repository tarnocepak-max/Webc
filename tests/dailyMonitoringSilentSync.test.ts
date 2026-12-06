import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shouldShowSyncLoadingToast } from '../src/utils/syncToastPolicy';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('shouldShowSyncLoadingToast suppresses floating toast whenever silent=true across all sync stages', () => {
  assert.equal(
    shouldShowSyncLoadingToast({
      initialSyncDone: false,
      userInitiated: false,
      hasActiveSession: true,
      silent: true
    }),
    false
  );
  assert.equal(
    shouldShowSyncLoadingToast({
      initialSyncDone: false,
      userInitiated: true,
      hasActiveSession: true,
      silent: true
    }),
    false
  );
  assert.equal(
    shouldShowSyncLoadingToast({
      initialSyncDone: true,
      userInitiated: true,
      hasActiveSession: true,
      silent: true
    }),
    false
  );
  assert.equal(
    shouldShowSyncLoadingToast({
      initialSyncDone: true,
      userInitiated: false,
      hasActiveSession: true,
      silent: true
    }),
    false
  );
});

test('AppContext and App.tsx run all automatic background syncs silently and gate error toast on >=2 consecutive failures', () => {
  const appCtxSrc = read('src/context/AppContext.tsx');
  const appSrc = read('src/App.tsx');

  // Explicit silent parameter on core sync functions and default silent=!isUser
  assert.match(appCtxSrc, /const runDeltaSync = async \(options\?: \{ force\?: boolean; userInitiated\?: boolean; silent\?: boolean \}\)/);
  assert.match(appCtxSrc, /const loadCentralData = async \(options\?: \{ userInitiated\?: boolean; silent\?: boolean \}\)/);
  assert.match(appCtxSrc, /const revalidateWoView = async \(\s*viewKey: string,\s*options\?: \{ force\?: boolean; userInitiated\?: boolean; silent\?: boolean \}/);
  assert.match(appCtxSrc, /const isSilent = options\?\.silent \?\? !isUser;/);

  // Automatic sync triggers pass silent: true
  assert.match(appCtxSrc, /loadCentralData\(\{ silent: true \}\)/);
  assert.match(appCtxSrc, /runDeltaSync\(\{ silent: true \}\)/);
  assert.match(appCtxSrc, /runDeltaSync\(\{ force: true, silent: true \}\)/);
  assert.match(appCtxSrc, /refreshDatabaseData\(\{ userInitiated: false, silent: true \}\)/);
  assert.match(appCtxSrc, /refreshActiveTickets\(\{ silent: true \}\)/);
  assert.match(appSrc, /revalidateWoView\(activeTab,\s*\{\s*silent:\s*true\s*\}\)/);

  // Consecutive failure threshold >= 2 for silent background delta sync
  assert.match(appCtxSrc, /syncRetryCountRef\.current >= 2 && !consecutiveSyncErrorToastShownRef\.current/);
  assert.match(appCtxSrc, /toast\.error\('Gagal sinkronisasi, coba lagi'\)/);
});

test('Daily Approval Monitoring (TicketsTable & WoAssignedTabView) uses silent sync, deduplication, stale-while-revalidate, inline Memuat…, and HH:mm:ss timestamp', () => {
  const ticketsTableSrc = read('src/components/tickets/TicketsTable.tsx');
  const woAssignedSrc = read('src/components/tickets/WoAssignedTabView.tsx');

  for (const [label, src] of [
    ['TicketsTable.tsx', ticketsTableSrc],
    ['WoAssignedTabView.tsx', woAssignedSrc]
  ] as const) {
    // Request deduplication guard for identical in-flight query keys
    assert.match(src, /inFlightRequestRef/, `${label} must deduplicate overlapping sync requests`);
    assert.match(src, /if \(activeInFlight\.key === requestKey\)/, `${label} must reuse identical in-flight sync`);

    // Stale-while-revalidate: never show skeleton or error wipeout once initial data is loaded
    assert.match(src, /if \(!hasLoadedOnceRef\.current\)/, `${label} must preserve stale rows on sync failure`);

    // Consecutive failure threshold >= 2 for concise toast
    assert.match(src, /consecutiveFailureCountRef\.current >= 2/, `${label} must require >=2 consecutive failures`);
    assert.match(src, /toast\.error\('Gagal sinkronisasi, coba lagi'\)/, `${label} must emit concise error toast`);

    // Manual Refresh inline indicator & HH:mm:ss last-updated label
    assert.match(src, /\{isRefreshing \? 'Memuat…' : 'Refresh'\}/, `${label} must show Memuat… while refreshing`);
    assert.match(src, /Terakhir diperbarui: \{lastUpdatedLabel\}/, `${label} must show last-updated timestamp`);
    assert.match(src, /formatWibClockTime/, `${label} must format HH:mm:ss WIB clock time`);
  }

  // TicketsTable manual refresh invokes revalidateWoView with silent: true (no floating rocket toast)
  assert.match(ticketsTableSrc, /revalidateWoView\('ticket_myrepublic',\s*\{\s*force:\s*true,\s*silent:\s*true\s*\}\)/);
  assert.match(woAssignedSrc, /revalidateWoView\('ticket_myrepublic_assigned',\s*\{\s*silent:\s*true\s*\}\)/);
});
