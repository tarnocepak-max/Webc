import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_FRONTEND_GPS_CONFIG
} from '../src/services/installerGpsTrackingService.ts';
import {
  MAX_FUTURE_CLOCK_SKEW_SECONDS,
  buildActiveFilterSummary,
  buildBoundingPolygon,
  computeSafeAgeSeconds,
  countActiveMonitoringFilters,
  createDefaultMonitoringFilters,
  escapeHtml,
  evaluateInstallerLiveView,
  getInstallerDisplayMeta,
  getInstallerEventTimestampMs,
  isStrictValidGpsCoordinate,
  mergeInstallerRealtimeUpdate,
  reconcilePolledInstallers,
  shouldAcceptPollResponse
} from '../src/components/maps/monitoringMapsHelpers.ts';
import {
  DEFAULT_GPS_TRACKING_CONFIG,
  buildInstallerLiveLocationView,
  checkInstallerTrackingReadAccess,
  computeEffectiveTrackingStatuses,
  parseGpsPointTimestamp
} from '../server/installerGpsTrackingService.ts';
import type {
  InstallerCurrentLocationRecord,
  InstallerLiveLocationView,
  InstallerSessionRecord
} from '../src/types/index.ts';

const NOW_MS = Date.parse('2026-12-19T08:00:00.000Z');
const isoAgo = (seconds: number) => new Date(NOW_MS - seconds * 1000).toISOString();
const isoAhead = (seconds: number) => new Date(NOW_MS + seconds * 1000).toISOString();

function makeInstallerView(overrides: Partial<InstallerLiveLocationView> = {}): InstallerLiveLocationView {
  return {
    installerId: 'inst-1',
    installerName: 'Budi Santoso',
    username: 'budi.tech',
    phone: '081234567890',
    contractor: 'PT Alpha',
    contractorId: 'c-alpha',
    area: 'Jakarta Selatan',
    sessionId: 'sess-1',
    sessionStatus: 'active',
    loginAt: isoAgo(1800),
    logoutAt: null,
    lastHeartbeatAt: isoAgo(15),
    lastLocationAt: isoAgo(20),
    recordedAt: isoAgo(20),
    latitude: -6.2615,
    longitude: 106.8106,
    accuracy: 8,
    speed: 0,
    heading: 0,
    locationStatus: 'Location Fresh',
    onlineStatus: 'Online',
    hasValidCoordinates: true,
    isActiveLocation: true,
    secondsSinceHeartbeat: 15,
    secondsSinceLocation: 20,
    ...overrides
  };
}

function makeSession(overrides: Partial<InstallerSessionRecord> = {}): InstallerSessionRecord {
  return {
    id: 'sess-1',
    installerId: 'inst-1',
    sessionStatus: 'active',
    loginAt: isoAgo(1800),
    logoutAt: null,
    lastHeartbeatAt: isoAgo(15),
    lastLocationAt: isoAgo(20),
    locationStatus: 'Location Fresh',
    onlineStatus: 'Online',
    ...overrides
  } as InstallerSessionRecord;
}

function makeCurrentLoc(
  overrides: Partial<InstallerCurrentLocationRecord> = {}
): InstallerCurrentLocationRecord {
  return {
    installerId: 'inst-1',
    sessionId: 'sess-1',
    latitude: -6.2615,
    longitude: 106.8106,
    accuracy: 8,
    recordedAt: isoAgo(20),
    locationStatus: 'Location Fresh',
    isActive: true,
    ...overrides
  } as InstallerCurrentLocationRecord;
}

describe('MM-01 GPS validation & decoupled status evaluator', () => {
  it('frontend default thresholds match backend authoritative thresholds', () => {
    assert.equal(
      DEFAULT_FRONTEND_GPS_CONFIG.heartbeatTimeoutSeconds,
      DEFAULT_GPS_TRACKING_CONFIG.heartbeatTimeoutSeconds
    );
    assert.equal(
      DEFAULT_FRONTEND_GPS_CONFIG.locationStaleThresholdSeconds,
      DEFAULT_GPS_TRACKING_CONFIG.locationStaleThresholdSeconds
    );
    assert.equal(DEFAULT_FRONTEND_GPS_CONFIG.heartbeatTimeoutSeconds, 150);
    assert.equal(DEFAULT_FRONTEND_GPS_CONFIG.locationStaleThresholdSeconds, 180);
  });

  it('rejects null, NaN, Infinity, out-of-range, and Null Island coordinates', () => {
    assert.equal(isStrictValidGpsCoordinate(-6.2615, 106.8106), true);
    assert.equal(isStrictValidGpsCoordinate(null, 106.8), false);
    assert.equal(isStrictValidGpsCoordinate(-6.2, undefined), false);
    assert.equal(isStrictValidGpsCoordinate(NaN, 106.8), false);
    assert.equal(isStrictValidGpsCoordinate(-6.2, Infinity), false);
    assert.equal(isStrictValidGpsCoordinate(-Infinity, 106.8), false);
    assert.equal(isStrictValidGpsCoordinate(91, 106.8), false);
    assert.equal(isStrictValidGpsCoordinate(-91, 106.8), false);
    assert.equal(isStrictValidGpsCoordinate(-6.2, 181), false);
    assert.equal(isStrictValidGpsCoordinate(-6.2, -181), false);
    assert.equal(isStrictValidGpsCoordinate(0, 0), false);
    assert.equal(isStrictValidGpsCoordinate('-6.2' as unknown, '106.8' as unknown), false);
  });

  it('evaluates ONLINE + FRESH when session, heartbeat, coords, and location timestamp are valid', () => {
    const view = evaluateInstallerLiveView(makeInstallerView(), DEFAULT_FRONTEND_GPS_CONFIG, NOW_MS);
    assert.equal(view.onlineStatus, 'Online');
    assert.equal(view.locationStatus, 'Location Fresh');
    assert.equal(view.sessionState, 'active');
    assert.equal(view.gpsPermissionState, 'granted');
    assert.equal(view.locationFreshness, 'fresh');
    assert.equal(view.isLocationValid, true);
    assert.equal(view.hasFutureTimestampSkew, false);
    assert.equal(view.isActiveLocation, true);
    assert.equal(view.displayStateKey, 'online_fresh');
    assert.equal(getInstallerDisplayMeta(view.displayStateKey).color, '#10B981');
  });

  it('marks ONLINE + STALE when heartbeat is fresh but location exceeds 180s threshold', () => {
    const view = evaluateInstallerLiveView(
      makeInstallerView({ lastHeartbeatAt: isoAgo(30), lastLocationAt: isoAgo(240), recordedAt: isoAgo(240) }),
      DEFAULT_FRONTEND_GPS_CONFIG,
      NOW_MS
    );
    assert.equal(view.onlineStatus, 'Online');
    assert.equal(view.locationStatus, 'Location Stale');
    assert.equal(view.locationFreshness, 'stale');
    assert.equal(view.isActiveLocation, false);
    assert.equal(view.displayStateKey, 'online_stale');
    assert.equal(getInstallerDisplayMeta(view.displayStateKey).color, '#F59E0B');
  });

  it('never treats missing, empty, invalid, or timed-out heartbeat as Online', () => {
    for (const badHb of [null, '', 'not-a-date', isoAgo(151)]) {
      const view = evaluateInstallerLiveView(
        makeInstallerView({ lastHeartbeatAt: badHb as string | null }),
        DEFAULT_FRONTEND_GPS_CONFIG,
        NOW_MS
      );
      assert.equal(view.onlineStatus, 'Offline', `expected Offline for heartbeat=${String(badHb)}`);
      assert.equal(view.locationStatus, 'Location Stale');
      assert.equal(view.isActiveLocation, false);
      assert.equal(view.displayStateKey, 'offline');
    }
  });

  it('defensively flags future-skewed timestamps (>60s) on both frontend and backend', () => {
    const futureIso = isoAhead(MAX_FUTURE_CLOCK_SKEW_SECONDS + 120);

    const age = computeSafeAgeSeconds(futureIso, NOW_MS);
    assert.equal(age.isFutureSkew, true);
    assert.equal(age.seconds, null);

    const feView = evaluateInstallerLiveView(
      makeInstallerView({ lastHeartbeatAt: futureIso, lastLocationAt: futureIso, recordedAt: futureIso }),
      DEFAULT_FRONTEND_GPS_CONFIG,
      NOW_MS
    );
    assert.equal(feView.onlineStatus, 'Offline');
    assert.equal(feView.locationStatus, 'Location Stale');
    assert.equal(feView.hasFutureTimestampSkew, true);
    assert.equal(feView.locationFreshness, 'future_skew');
    assert.equal(feView.isActiveLocation, false);

    const beStatus = computeEffectiveTrackingStatuses(
      makeSession({ lastHeartbeatAt: futureIso, lastLocationAt: futureIso }),
      makeCurrentLoc({ recordedAt: futureIso }),
      DEFAULT_GPS_TRACKING_CONFIG,
      NOW_MS
    );
    assert.equal(beStatus.onlineStatus, 'Offline');
    assert.equal(beStatus.locationStatus, 'Location Stale');
    assert.equal(beStatus.secondsSinceHeartbeat, null);
    assert.equal(beStatus.secondsSinceLocation, null);
  });

  it('backend never falls through to Location Fresh when location timestamp is missing/invalid', () => {
    const beStatus = computeEffectiveTrackingStatuses(
      makeSession({ lastHeartbeatAt: isoAgo(10), lastLocationAt: null }),
      makeCurrentLoc({ recordedAt: '' }),
      DEFAULT_GPS_TRACKING_CONFIG,
      NOW_MS
    );
    assert.equal(beStatus.onlineStatus, 'Online');
    assert.equal(beStatus.locationStatus, 'Location Stale');
    assert.equal(beStatus.secondsSinceLocation, null);
  });

  it('preserves explicit GPS Disabled, Permission Denied, No Signal, and Waiting for GPS states', () => {
    const disabled = evaluateInstallerLiveView(
      makeInstallerView({ locationStatus: 'GPS Disabled', latitude: null, longitude: null }),
      DEFAULT_FRONTEND_GPS_CONFIG,
      NOW_MS
    );
    assert.equal(disabled.displayStateKey, 'gps_disabled');
    assert.equal(disabled.gpsPermissionState, 'disabled');
    assert.equal(disabled.hasValidCoordinates, false);

    const denied = evaluateInstallerLiveView(
      makeInstallerView({ locationStatus: 'Permission Denied', latitude: null, longitude: null }),
      DEFAULT_FRONTEND_GPS_CONFIG,
      NOW_MS
    );
    assert.equal(denied.displayStateKey, 'permission_denied');
    assert.equal(denied.gpsPermissionState, 'denied');
    assert.equal(denied.hasValidCoordinates, false);

    const noSignal = evaluateInstallerLiveView(
      makeInstallerView({ locationStatus: 'No Signal', latitude: null, longitude: null }),
      DEFAULT_FRONTEND_GPS_CONFIG,
      NOW_MS
    );
    assert.equal(noSignal.displayStateKey, 'no_signal');

    const waiting = evaluateInstallerLiveView(
      makeInstallerView({ locationStatus: 'Waiting for GPS', latitude: NaN, longitude: NaN }),
      DEFAULT_FRONTEND_GPS_CONFIG,
      NOW_MS
    );
    assert.equal(waiting.displayStateKey, 'waiting_for_gps');
    assert.equal(waiting.latitude, null);
    assert.equal(waiting.longitude, null);
  });

  it('strips invalid coordinates so markers cannot be generated from bad GPS data', () => {
    const view = evaluateInstallerLiveView(
      makeInstallerView({ latitude: 120, longitude: 200, locationStatus: 'Location Fresh' }),
      DEFAULT_FRONTEND_GPS_CONFIG,
      NOW_MS
    );
    assert.equal(view.isLocationValid, false);
    assert.equal(view.hasValidCoordinates, false);
    assert.equal(view.latitude, null);
    assert.equal(view.longitude, null);
    assert.equal(view.isActiveLocation, false);
  });
});

describe('MM-01 realtime merge, ordering & polling reliability', () => {
  it('ignores malformed payloads and inserts new valid installers', () => {
    const initial = [makeInstallerView({ installerId: 'inst-1' })];
    assert.equal(mergeInstallerRealtimeUpdate(initial, null), initial);
    assert.equal(
      mergeInstallerRealtimeUpdate(initial, { installerId: '' } as InstallerLiveLocationView),
      initial
    );
    const added = mergeInstallerRealtimeUpdate(initial, makeInstallerView({ installerId: 'inst-2' }));
    assert.equal(added.length, 2);
    assert.equal(added[0].installerId, 'inst-2');
  });

  it('rejects out-of-order delayed events and suppresses exact duplicates', () => {
    const current = makeInstallerView({
      lastLocationAt: isoAgo(10),
      recordedAt: isoAgo(10),
      lastHeartbeatAt: isoAgo(10),
      latitude: -6.26
    });
    const list = [current];

    const staleEvent = makeInstallerView({
      lastLocationAt: isoAgo(120),
      recordedAt: isoAgo(120),
      lastHeartbeatAt: isoAgo(120),
      latitude: -6.30
    });
    assert.equal(mergeInstallerRealtimeUpdate(list, staleEvent), list);
    assert.equal(mergeInstallerRealtimeUpdate(list, { ...current }), list);
  });

  it('preserves newer valid coordinates when a newer heartbeat carries older coordinates', () => {
    const current = makeInstallerView({
      lastLocationAt: isoAgo(15),
      recordedAt: isoAgo(15),
      lastHeartbeatAt: isoAgo(20),
      latitude: -6.2615,
      longitude: 106.8106
    });
    const heartbeatWithOldCoord = makeInstallerView({
      lastLocationAt: isoAgo(90),
      recordedAt: isoAgo(90),
      lastHeartbeatAt: isoAgo(5),
      latitude: -6.2999,
      longitude: 106.8999
    });
    const next = mergeInstallerRealtimeUpdate([current], heartbeatWithOldCoord);
    assert.equal(next[0].latitude, -6.2615);
    assert.equal(next[0].longitude, 106.8106);
    assert.equal(next[0].lastHeartbeatAt, isoAgo(5));
  });

  it('handles DELETE events cleanly', () => {
    const list = [makeInstallerView({ installerId: 'inst-1' }), makeInstallerView({ installerId: 'inst-2' })];
    const next = mergeInstallerRealtimeUpdate(list, makeInstallerView({ installerId: 'inst-1' }), 'DELETE');
    assert.deepEqual(
      next.map(i => i.installerId),
      ['inst-2']
    );
  });

  it('reconcilePolledInstallers prevents stale poll snapshot from rolling back newer realtime push', () => {
    const realtimeNewer = makeInstallerView({
      installerId: 'inst-1',
      lastLocationAt: isoAgo(5),
      recordedAt: isoAgo(5),
      lastHeartbeatAt: isoAgo(5),
      latitude: -6.25
    });
    const stalePolled = makeInstallerView({
      installerId: 'inst-1',
      lastLocationAt: isoAgo(60),
      recordedAt: isoAgo(60),
      lastHeartbeatAt: isoAgo(60),
      latitude: -6.29
    });
    const newPolled = makeInstallerView({
      installerId: 'inst-2',
      lastLocationAt: isoAgo(20),
      recordedAt: isoAgo(20),
      lastHeartbeatAt: isoAgo(20)
    });
    assert.ok(getInstallerEventTimestampMs(realtimeNewer) > getInstallerEventTimestampMs(stalePolled));
    const reconciled = reconcilePolledInstallers([realtimeNewer], [stalePolled, newPolled]);
    assert.equal(reconciled.length, 2);
    assert.equal(reconciled[0].latitude, -6.25);
    assert.equal(reconciled[1].installerId, 'inst-2');
  });

  it('shouldAcceptPollResponse blocks stale sequences and unmounted updates', () => {
    assert.equal(shouldAcceptPollResponse(2, 3, true), false);
    assert.equal(shouldAcceptPollResponse(5, 5, true), true);
    assert.equal(shouldAcceptPollResponse(6, 5, true), true);
    assert.equal(shouldAcceptPollResponse(10, 5, false), false);
  });

  it('MM-02 rejects dateless realtime overwrites and future-skewed events, and recovers from poisoned future records', () => {
    const valid = makeInstallerView({
      installerId: 'inst-1',
      lastLocationAt: isoAgo(20),
      recordedAt: isoAgo(20),
      lastHeartbeatAt: isoAgo(15),
      latitude: -6.26
    });
    const dateless = makeInstallerView({
      installerId: 'inst-1',
      lastLocationAt: null,
      recordedAt: null,
      lastHeartbeatAt: '',
      logoutAt: null,
      latitude: -6.99
    });
    assert.equal(mergeInstallerRealtimeUpdate([valid], dateless, 'UPSERT', NOW_MS)[0].latitude, -6.26);

    const futureIso = isoAhead(MAX_FUTURE_CLOCK_SKEW_SECONDS + 300);
    const futureEvent = makeInstallerView({
      installerId: 'inst-1',
      lastLocationAt: futureIso,
      recordedAt: futureIso,
      lastHeartbeatAt: futureIso,
      latitude: -6.77
    });
    assert.equal(
      mergeInstallerRealtimeUpdate([valid], futureEvent, 'UPSERT', NOW_MS)[0].latitude,
      -6.26
    );

    // If a future-skewed record somehow entered state, a valid authoritative record must replace it
    const recovered = mergeInstallerRealtimeUpdate([futureEvent], valid, 'UPSERT', NOW_MS);
    assert.equal(recovered[0].latitude, -6.26);
    const reconciled = reconcilePolledInstallers([futureEvent], [valid], NOW_MS);
    assert.equal(reconciled[0].latitude, -6.26);
    // And valid state must reject a future-skewed or dateless polled entry
    assert.equal(reconcilePolledInstallers([valid], [futureEvent], NOW_MS)[0].latitude, -6.26);
    assert.equal(reconcilePolledInstallers([valid], [dateless], NOW_MS)[0].latitude, -6.26);
  });

  it('MM-02 normalizes Unix seconds vs milliseconds timestamps and rejects invalid/non-fresh backend isActiveLocation', () => {
    const expectedMs = Date.parse('2026-12-19T08:00:00.000Z');
    const unixSec = Math.floor(expectedMs / 1000);
    assert.equal(parseGpsPointTimestamp(unixSec)?.getTime(), expectedMs);
    assert.equal(parseGpsPointTimestamp(expectedMs)?.getTime(), expectedMs);
    assert.equal(parseGpsPointTimestamp(String(unixSec))?.getTime(), expectedMs);
    assert.equal(parseGpsPointTimestamp('2026-12-19T08:00:00.000Z')?.getTime(), expectedMs);
    assert.equal(parseGpsPointTimestamp('not-a-timestamp'), null);
    assert.equal(parseGpsPointTimestamp(NaN), null);
    assert.equal(parseGpsPointTimestamp(-100), null);

    const staleView = buildInstallerLiveLocationView(
      { id: 'inst-1', name: 'Budi', username: 'budi' },
      makeSession({ lastHeartbeatAt: isoAgo(10), lastLocationAt: isoAgo(300) }),
      makeCurrentLoc({ recordedAt: isoAgo(300), locationStatus: 'Location Fresh', isActive: true }),
      DEFAULT_GPS_TRACKING_CONFIG,
      NOW_MS
    );
    assert.equal(staleView?.onlineStatus, 'Online');
    assert.equal(staleView?.locationStatus, 'Location Stale');
    assert.equal(staleView?.isActiveLocation, false);

    const freshView = buildInstallerLiveLocationView(
      { id: 'inst-1', name: 'Budi', username: 'budi' },
      makeSession({ lastHeartbeatAt: isoAgo(10), lastLocationAt: isoAgo(20) }),
      makeCurrentLoc({ recordedAt: isoAgo(20), locationStatus: 'Location Fresh', isActive: true }),
      DEFAULT_GPS_TRACKING_CONFIG,
      NOW_MS
    );
    assert.equal(freshView?.isActiveLocation, true);
  });
});

describe('MM-01 filter helpers, geometry & HTML escaping', () => {
  const today = '2026-12-19';
  const statusLabels: Parameters<typeof buildActiveFilterSummary>[1]['statusLabels'] = {
    unassigned: 'Unassigned',
    assigned: 'Assigned',
    checkin: 'Check-In',
    in_progress: 'In Progress',
    qc_pending: 'QC Pending',
    completed: 'Completed',
    problem: 'Problem'
  };

  it('counts and summarizes active filters while respecting Leader locked scope', () => {
    const defaults = createDefaultMonitoringFilters(today);
    assert.equal(countActiveMonitoringFilters(defaults, { isLeaderMode: false, todayWIB: today }), 0);

    const active = {
      ...defaults,
      vendorFilter: 'PT Alpha',
      areaFilter: 'Jakarta Selatan',
      leaderFilter: 'Andi',
      techOnlineFilter: 'Online' as const,
      gpsStatusFilter: 'Location Fresh' as const,
      showOpticalLayer: false,
      showAllDates: true
    };
    assert.equal(countActiveMonitoringFilters(active, { isLeaderMode: false, todayWIB: today }), 7);
    assert.equal(countActiveMonitoringFilters(active, { isLeaderMode: true, todayWIB: today }), 4);

    const leaderSummary = buildActiveFilterSummary(active, {
      isLeaderMode: true,
      todayWIB: today,
      statusLabels,
      formatDate: d => d
    });
    assert.equal(leaderSummary.some(s => s.id === 'vendorFilter'), false);
    assert.equal(leaderSummary.some(s => s.id === 'areaFilter'), false);
    assert.equal(leaderSummary.some(s => s.id === 'leaderFilter'), false);
    assert.equal(leaderSummary.some(s => s.id === 'techOnlineFilter'), true);
    assert.equal(leaderSummary.some(s => s.id === 'showOpticalLayer'), true);
  });

  it('builds convex hull polygon safely and escapes untrusted HTML', () => {
    assert.deepEqual(buildBoundingPolygon([[0, 0], [1, 1]]), []);
    const hull = buildBoundingPolygon([
      [0, 0],
      [0, 2],
      [2, 2],
      [2, 0],
      [1, 1]
    ]);
    assert.equal(hull.length, 4);
    assert.equal(
      escapeHtml('<img src=x onerror="alert(\'xss\')">&'),
      '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;'
    );
  });
});

describe('MM-01 security & RBAC regression', () => {
  const target = {
    installerId: 'inst-alpha-jaksel',
    contractor: 'PT Alpha',
    contractorId: 'c-alpha',
    area: 'Jakarta Selatan'
  };

  it('allows super_admin and dispatch across all records', () => {
    assert.equal(checkInstallerTrackingReadAccess(target, { id: 'sa-1', role: 'super_admin' }), true);
    assert.equal(checkInstallerTrackingReadAccess(target, { id: 'dp-1', role: 'dispatch' }), true);
  });

  it('scopes leader strictly to matching contractor and area', () => {
    assert.equal(
      checkInstallerTrackingReadAccess(target, {
        id: 'ld-1',
        role: 'leader',
        contractor: 'PT Alpha',
        contractorId: 'c-alpha',
        area: 'Jakarta Selatan'
      }),
      true
    );
    assert.equal(
      checkInstallerTrackingReadAccess(target, {
        id: 'ld-2',
        role: 'leader',
        contractor: 'PT Beta',
        contractorId: 'c-beta',
        area: 'Jakarta Selatan'
      }),
      false
    );
    assert.equal(
      checkInstallerTrackingReadAccess(target, {
        id: 'ld-3',
        role: 'leader',
        contractor: 'PT Alpha',
        contractorId: 'c-alpha',
        area: 'Bandung'
      }),
      false
    );
    assert.equal(
      checkInstallerTrackingReadAccess(
        { installerId: 'inst-no-area', contractor: 'PT Alpha', contractorId: 'c-alpha', area: '' },
        {
          id: 'ld-4',
          role: 'leader',
          contractor: 'PT Alpha',
          contractorId: 'c-alpha',
          area: 'Jakarta Selatan'
        }
      ),
      false
    );
  });

  it('restricts installer to self-only and denies unknown roles', () => {
    assert.equal(
      checkInstallerTrackingReadAccess(target, { id: 'inst-alpha-jaksel', role: 'installer' }),
      true
    );
    assert.equal(
      checkInstallerTrackingReadAccess(target, { id: 'inst-other', role: 'installer' }),
      false
    );
    assert.equal(checkInstallerTrackingReadAccess(target, { id: 'u-1', role: 'guest' }), false);
  });
});

describe('MM-01 UI/UX, Leaflet optimization & accessibility source contracts', () => {
  const filterMenuSrc = fs.readFileSync(
    path.resolve('src/components/maps/MonitoringMapsFilterMenu.tsx'),
    'utf8'
  );
  const mapsViewSrc = fs.readFileSync(
    path.resolve('src/components/maps/MonitoringMapsView.tsx'),
    'utf8'
  );
  const miniMapSrc = fs.readFileSync(
    path.resolve('src/components/maps/GeoLocationMiniMap.tsx'),
    'utf8'
  );

  it('KebabFilterIcon renders 3 horizontal progressive-length bars (short -> medium -> long)', () => {
    assert.ok(filterMenuSrc.includes('<line x1="3" y1="6" x2="10" y2="6" />'));
    assert.ok(filterMenuSrc.includes('<line x1="3" y1="12" x2="16" y2="12" />'));
    assert.ok(filterMenuSrc.includes('<line x1="3" y1="18" x2="21" y2="18" />'));
  });

  it('Filter menu applies MoraJaws Dark Purple Gloss tokens, draft/Apply, Reset, a11y, and 44px mobile touch targets', () => {
    for (const token of ['#7135B5', '#160D29', '#A380FE', '#DAB9FF', '#F5EEFF']) {
      assert.ok(filterMenuSrc.includes(token), `missing palette token ${token}`);
    }
    assert.ok(filterMenuSrc.includes('Terapkan'));
    assert.ok(filterMenuSrc.includes('Reset Filter'));
    assert.ok(filterMenuSrc.includes('aria-expanded={isOpen}'));
    assert.ok(filterMenuSrc.includes('aria-controls={panelId}'));
    assert.ok(filterMenuSrc.includes('aria-pressed={'));
    assert.ok(filterMenuSrc.includes('min-h-[44px]'));
    assert.ok(filterMenuSrc.includes('useDialogA11y'));
    assert.ok(filterMenuSrc.includes('Scope Vendor, Area, dan Leader dikunci'));
  });

  it('MonitoringMapsView uses single persistent L.map, separated layers, keyed marker diffing, ResizeObserver, AbortController, and reconnect sync', () => {
    assert.ok(mapsViewSrc.includes('perimeterLayerRef'));
    assert.ok(mapsViewSrc.includes('fatLayerRef'));
    assert.ok(mapsViewSrc.includes('geofenceLayerRef'));
    assert.ok(mapsViewSrc.includes('woLayerRef'));
    assert.ok(mapsViewSrc.includes('installerLayerRef'));
    assert.ok(mapsViewSrc.includes('woMarkersRef'));
    assert.ok(mapsViewSrc.includes('installerMarkersRef'));
    assert.ok(mapsViewSrc.includes('fatMarkersRef'));
    assert.ok(mapsViewSrc.includes('new ResizeObserver'));
    assert.ok(mapsViewSrc.includes('orientationchange'));
    assert.ok(mapsViewSrc.includes('new AbortController'));
    assert.ok(mapsViewSrc.includes('subscribeRealtimeStatus'));
    assert.ok(mapsViewSrc.includes('subscribeReconnect'));
    assert.ok(mapsViewSrc.includes('mergeInstallerRealtimeUpdate'));
    assert.ok(mapsViewSrc.includes('reconcilePolledInstallers'));
    assert.equal(mapsViewSrc.includes('getLocationStatusBadgeMeta'), false);
    assert.equal(mapsViewSrc.includes('to-[#2E7D8B]'), false);
    assert.equal(mapsViewSrc.includes('RealtimeSyncIndicator'), false);
    assert.equal(mapsViewSrc.includes('globalSyncStatus'), false);
    assert.ok(mapsViewSrc.includes('if (leaderArea && (!u.area || !isScopeTextMatch(u.area, leaderArea))) return false;'));
    assert.ok(mapsViewSrc.includes('if (leaderArea && (!item.area || !isScopeTextMatch(item.area, leaderArea))) return false;'));
    assert.ok(mapsViewSrc.includes('Polling Adaptif'));
    assert.ok(mapsViewSrc.includes('15000'));
    assert.ok(filterMenuSrc.includes('(0 hasil)'));
    assert.ok(miniMapSrc.includes('new ResizeObserver'));
    assert.ok(miniMapSrc.includes('orientationchange'));
  });
});
