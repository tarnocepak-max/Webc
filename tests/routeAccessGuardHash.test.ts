import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  evaluateRouteAccess,
  RestrictedAccessView
} from '../src/utils/routeAccessGuard.tsx';
import {
  INSTALLER_ALLOWED_LANDING_TABS,
  resolveSessionTabOnMount
} from '../src/utils/loginLanding.ts';
import { AccessDeniedRedirectView, AppMainRouteSwitch } from '../src/App.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import type { Permission } from '../src/services/authService.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const allPerms = (_p: Permission) => true;
const noPerms = (_p: Permission) => false;

test('Direct hash URL guard for dispatch blocks leader_portal, wo_assignment, reassign_wo, management_data_portal and allows report routes', () => {
  const blockedForDispatch = [
    '#leader_portal',
    '#wo_assignment',
    '#reassign_wo',
    '#management_data_portal'
  ] as const;

  for (const hashUrl of blockedForDispatch) {
    const resolvedTab = resolveSessionTabOnMount({
      isLoggedIn: true,
      role: 'dispatch',
      hash: hashUrl,
      savedTab: 'dashboard',
      installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
    });
    const expectedRoute = hashUrl.slice(1);
    assert.equal(resolvedTab, expectedRoute, `Hash ${hashUrl} resolves initially before render guard`);

    const decision = evaluateRouteAccess(resolvedTab, 'dispatch', allPerms);
    assert.equal(decision.allowed, false, `dispatch must be denied direct access to ${hashUrl}`);
    assert.equal(decision.redirectTarget, 'dashboard', `dispatch denied on ${hashUrl} must redirect to dashboard`);

    const html = renderToStaticMarkup(
      React.createElement(RestrictedAccessView, {
        routeId: decision.route,
        title: decision.restrictedTitle || 'Akses Dibatasi',
        description: decision.restrictedDescription || 'Tidak memiliki izin.',
        redirectTarget: decision.redirectTarget,
        onRedirect: () => {}
      })
    );
    assert.ok(html.includes('data-testid="route-access-restricted"'));
    assert.ok(html.includes(`data-route="${expectedRoute}"`));
    assert.ok(html.includes('Akses Dibatasi'));
  }

  for (const allowedHash of ['#report_data_wo', '#history_progress', '#progress_dashboard'] as const) {
    const resolvedTab = resolveSessionTabOnMount({
      isLoggedIn: true,
      role: 'dispatch',
      hash: allowedHash,
      savedTab: 'dashboard',
      installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
    });
    const decision = evaluateRouteAccess(resolvedTab, 'dispatch', noPerms);
    assert.equal(decision.allowed, true, `dispatch must be allowed direct access to ${allowedHash}`);
  }
});

test('Direct hash URL guard for leader blocks report_data_wo, history_progress, import, setup, form_sameday and allows leader WO routes', () => {
  const blockedForLeader = [
    '#report_data_wo',
    '#history_progress',
    '#import',
    '#setup',
    '#form_sameday',
    '#management_data_portal'
  ] as const;

  for (const hashUrl of blockedForLeader) {
    const resolvedTab = resolveSessionTabOnMount({
      isLoggedIn: true,
      role: 'leader',
      hash: hashUrl,
      savedTab: 'dashboard',
      installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
    });
    const expectedRoute = hashUrl.slice(1);
    assert.equal(resolvedTab, expectedRoute);

    const decision = evaluateRouteAccess(resolvedTab, 'leader', allPerms);
    assert.equal(decision.allowed, false, `leader must be denied direct access to ${hashUrl}`);
    assert.equal(decision.redirectTarget, 'dashboard', `leader denied on ${hashUrl} must redirect to dashboard`);

    const html = renderToStaticMarkup(
      React.createElement(RestrictedAccessView, {
        routeId: decision.route,
        title: decision.restrictedTitle || 'Akses Dibatasi',
        description: decision.restrictedDescription || 'Tidak memiliki izin.',
        redirectTarget: decision.redirectTarget,
        onRedirect: () => {}
      })
    );
    assert.ok(html.includes('data-testid="route-access-restricted"'));
    assert.ok(html.includes(`data-route="${expectedRoute}"`));
    assert.ok(html.includes('Akses Dibatasi'));
  }

  for (const allowedHash of [
    '#leader_portal',
    '#wo_assignment',
    '#reassign_wo',
    '#progress_dashboard'
  ] as const) {
    const resolvedTab = resolveSessionTabOnMount({
      isLoggedIn: true,
      role: 'leader',
      hash: allowedHash,
      savedTab: 'dashboard',
      installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
    });
    const decision = evaluateRouteAccess(resolvedTab, 'leader', noPerms);
    assert.equal(decision.allowed, true, `leader must be allowed direct access to ${allowedHash}`);
  }
});

test('Direct hash URL guard preserves super_admin access and installer isolation across all 6 guarded routes', () => {
  const routes = [
    'leader_portal',
    'wo_assignment',
    'reassign_wo',
    'report_data_wo',
    'history_progress',
    'progress_dashboard'
  ] as const;

  for (const route of routes) {
    const saDecision = evaluateRouteAccess(`#${route}`, 'super_admin', noPerms);
    assert.equal(saDecision.allowed, true, `super_admin must be allowed on #${route}`);

    const instDecision = evaluateRouteAccess(`#${route}`, 'installer', allPerms);
    assert.equal(instDecision.allowed, false, `installer must be denied on #${route}`);
    assert.equal(instDecision.redirectTarget, 'installer_dashboard');

    const instMountTab = resolveSessionTabOnMount({
      isLoggedIn: true,
      role: 'installer',
      hash: `#${route}`,
      savedTab: 'installer_dashboard',
      installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
    });
    assert.equal(instMountTab, 'installer_dashboard', `installer mount must fall back from #${route}`);
  }

  assert.equal(evaluateRouteAccess('#form_sameday', 'super_admin', allPerms).allowed, false);
});

test('App.tsx enforces evaluateRouteAccess on all 6 target routes and routes all guard redirects through navigateTo', () => {
  const appSrc = readSrc('src/App.tsx');

  for (const route of [
    'report_data_wo',
    'history_progress',
    'leader_portal',
    'wo_assignment',
    'reassign_wo',
    'progress_dashboard',
    'management_data_portal'
  ]) {
    const casePattern = new RegExp(
      `case '${route}':[\\s\\S]{0,650}evaluateRouteAccess\\('${route}',\\s*currentUser\\.role,\\s*hasPermission\\)[\\s\\S]{0,650}<RestrictedAccessView[\\s\\S]{0,500}onRedirect=\\{tab => navigateTo\\(tab\\)\\}`
    );
    assert.match(
      appSrc,
      casePattern,
      `App.tsx case '${route}' must enforce evaluateRouteAccess and redirect via navigateTo`
    );
  }

  assert.equal(
    /onRedirect=\{setActiveTab\}/.test(appSrc),
    false,
    'App.tsx must not use raw setActiveTab for guard redirects so forbidden URL hashes are replaced'
  );
});

test('SSR AppMainRouteSwitch render: dispatch at #wo_assignment renders Akses Dibatasi and never LeaderPortal', () => {
  const dispatchTab = resolveSessionTabOnMount({
    isLoggedIn: true,
    role: 'dispatch',
    hash: '#wo_assignment',
    savedTab: 'dashboard',
    installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
  });
  assert.equal(dispatchTab, 'wo_assignment');

  let leaderPortalRenderCount = 0;
  const dispatchHtml = renderToStaticMarkup(
    React.createElement(AppMainRouteSwitch, {
      activeTab: dispatchTab,
      currentUser: { role: 'dispatch' },
      hasPermission: allPerms,
      navigateTo: () => {},
      setActiveTab: () => {},
      leaderSubTab: 'wo_assignment',
      tickets: [],
      dataDeletionNavContext: null,
      myProfileSubTab: 'akun',
      setMyProfileSubTab: () => {},
      isMobileView: false,
      currentSidebarState: 'expanded',
      handleOpenTicketDetail: () => {},
      handleOpenWhatsAppModal: () => {},
      renderLeaderPortalOverride: () => {
        leaderPortalRenderCount += 1;
        return React.createElement('div', { 'data-testid': 'leader-portal-sentinel' }, 'LEADER_PORTAL_RENDERED');
      }
    })
  );

  assert.equal(leaderPortalRenderCount, 0, 'LeaderPortal must NOT render when dispatch opens #wo_assignment');
  assert.ok(dispatchHtml.includes('data-testid="route-access-restricted"'));
  assert.ok(dispatchHtml.includes('data-route="wo_assignment"'));
  assert.ok(dispatchHtml.includes('Akses Dibatasi'));
  assert.equal(dispatchHtml.includes('LEADER_PORTAL_RENDERED'), false);

  // Positive control: leader opening #wo_assignment renders LeaderPortal instead of Akses Dibatasi
  let positiveRenderCount = 0;
  const leaderHtml = renderToStaticMarkup(
    React.createElement(AppMainRouteSwitch, {
      activeTab: 'wo_assignment',
      currentUser: { role: 'leader' },
      hasPermission: noPerms,
      navigateTo: () => {},
      setActiveTab: () => {},
      leaderSubTab: 'wo_assignment',
      tickets: [],
      dataDeletionNavContext: null,
      myProfileSubTab: 'akun',
      setMyProfileSubTab: () => {},
      isMobileView: false,
      currentSidebarState: 'expanded',
      handleOpenTicketDetail: () => {},
      handleOpenWhatsAppModal: () => {},
      renderLeaderPortalOverride: ({ activeLeaderTab }) => {
        positiveRenderCount += 1;
        return React.createElement(
          'div',
          { 'data-testid': 'leader-portal-sentinel', 'data-leader-tab': activeLeaderTab },
          'LEADER_PORTAL_RENDERED'
        );
      }
    })
  );

  assert.equal(positiveRenderCount, 1);
  assert.ok(leaderHtml.includes('LEADER_PORTAL_RENDERED'));
  assert.ok(leaderHtml.includes('data-leader-tab="wo_assignment"'));
  assert.equal(leaderHtml.includes('Akses Dibatasi'), false);
});

test('Auto-redirect timer in RestrictedAccessView & AccessDeniedRedirectView does not reset when parent re-renders with new inline callbacks', () => {
  const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  assert.ok(internals && 'H' in internals, 'React hook dispatcher slot expected');

  function runComponentWithRerenders(renderFn: (cb: (target: string) => void) => void) {
    const refs: Array<{ current: any }> = [];
    const effects: Array<{ deps: any[] | undefined; cleanup: (() => void) | void; fn: () => (() => void) | void }> = [];
    let hookCursor = 0;

    const prevH = internals.H;
    const prevWindow = (globalThis as any).window;
    let nextTimerId = 1;
    const activeTimers = new Map<number, { fn: () => void; delay: number }>();
    let setTimeoutCount = 0;
    let clearTimeoutCount = 0;

    (globalThis as any).window = {
      setTimeout: (fn: () => void, delay: number) => {
        setTimeoutCount += 1;
        const id = nextTimerId++;
        activeTimers.set(id, { fn, delay });
        return id;
      },
      clearTimeout: (id: number) => {
        clearTimeoutCount += 1;
        activeTimers.delete(id);
      }
    };

    const dispatcher = {
      useRef: (init: any) => {
        const idx = hookCursor++;
        if (!refs[idx]) refs[idx] = { current: init };
        return refs[idx];
      },
      useEffect: (fn: () => (() => void) | void, deps?: any[]) => {
        const idx = hookCursor++;
        const prev = effects[idx];
        const depsChanged =
          !prev ||
          !deps ||
          !prev.deps ||
          deps.length !== prev.deps.length ||
          deps.some((d, i) => !Object.is(d, prev.deps![i]));
        if (depsChanged) {
          if (prev?.cleanup) prev.cleanup();
          effects[idx] = { deps, fn, cleanup: undefined };
        }
      }
    };

    try {
      internals.H = dispatcher;

      // Render 1 (mount)
      hookCursor = 0;
      const calls1: string[] = [];
      renderFn(target => calls1.push(`cb1:${target}`));
      effects.forEach(e => {
        if (!e.cleanup && e.fn) e.cleanup = e.fn();
      });
      assert.equal(setTimeoutCount, 1);
      assert.equal(clearTimeoutCount, 0);

      // Render 2 & 3 (parent re-renders passing brand-new inline onRedirect functions)
      const callsLatest: string[] = [];
      hookCursor = 0;
      renderFn(target => callsLatest.push(`cb2:${target}`));
      hookCursor = 0;
      renderFn(target => callsLatest.push(`cb3:${target}`));

      // Timer MUST NOT be cleared or re-scheduled across parent re-renders
      assert.equal(setTimeoutCount, 1, 'setTimeout must not re-run when only onRedirect identity changes');
      assert.equal(clearTimeoutCount, 0, 'clearTimeout must not reset active timer on parent re-render');
      assert.equal(activeTimers.size, 1);

      // Simulate timer firing -> must invoke the LATEST callback (cb3)
      const firstTimer = Array.from(activeTimers.values())[0];
      firstTimer.fn();
      assert.deepEqual(calls1, []);
      assert.deepEqual(callsLatest, ['cb3:dashboard']);

      // Unmount cleanup clears timer
      effects.forEach(e => {
        if (typeof e.cleanup === 'function') e.cleanup();
      });
      assert.equal(clearTimeoutCount, 1);
    } finally {
      internals.H = prevH;
      if (prevWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = prevWindow;
    }
  }

  runComponentWithRerenders(cb =>
    RestrictedAccessView({
      routeId: 'wo_assignment',
      title: 'Akses Dibatasi',
      description: 'Ditolak',
      redirectTarget: 'dashboard',
      onRedirect: cb,
      delayMs: 1500
    })
  );

  runComponentWithRerenders(cb =>
    AccessDeniedRedirectView({
      title: 'Akses Ditolak',
      description: 'Ditolak',
      redirectTarget: 'dashboard',
      onRedirect: cb,
      delayMs: 1200
    })
  );
});

test('All 7 legacy routes resolve via #hash and render expected view or guard per role (super_admin, leader, dispatch, installer)', () => {
  const legacyRoutes = [
    'leader_portal',
    'wo_assignment',
    'reassign_wo',
    'dashboard',
    'progress_dashboard',
    'installer_mgmt',
    'contractor_recap'
  ] as const;

  const expectedAllowedByRole: Record<'super_admin' | 'leader' | 'dispatch' | 'installer', Record<(typeof legacyRoutes)[number], boolean>> = {
    super_admin: {
      leader_portal: true,
      wo_assignment: true,
      reassign_wo: true,
      dashboard: true,
      progress_dashboard: true,
      installer_mgmt: true,
      contractor_recap: true
    },
    leader: {
      leader_portal: true,
      wo_assignment: true,
      reassign_wo: true,
      dashboard: true,
      progress_dashboard: true,
      installer_mgmt: true,
      contractor_recap: true
    },
    dispatch: {
      leader_portal: false,
      wo_assignment: false,
      reassign_wo: false,
      dashboard: true,
      progress_dashboard: true,
      installer_mgmt: false,
      contractor_recap: true
    },
    installer: {
      leader_portal: false,
      wo_assignment: false,
      reassign_wo: false,
      dashboard: false,
      progress_dashboard: false,
      installer_mgmt: false,
      contractor_recap: false
    }
  };

  for (const role of ['super_admin', 'leader', 'dispatch', 'installer'] as const) {
    for (const route of legacyRoutes) {
      const mountedTab = resolveSessionTabOnMount({
        isLoggedIn: true,
        role,
        hash: `#${route}`,
        savedTab: role === 'installer' ? 'installer_dashboard' : 'dashboard',
        installerAllowedTabs: INSTALLER_ALLOWED_LANDING_TABS
      });

      if (role === 'installer') {
        assert.equal(mountedTab, 'installer_dashboard', `installer hash #${route} must isolate to installer_dashboard`);
        if (route !== 'dashboard') {
          assert.equal(evaluateRouteAccess(route, role, allPerms).allowed, false);
        }
        continue;
      }

      assert.equal(mountedTab, route, `${role} opening #${route} must resolve activeTab to ${route}`);

      let renderedTarget = '';
      const html = renderToStaticMarkup(
        React.createElement(
          ToastProvider,
          null,
          React.createElement(AppMainRouteSwitch, {
            activeTab: mountedTab,
            currentUser: { role },
            hasPermission: noPerms,
            navigateTo: () => {},
            setActiveTab: () => {},
            leaderSubTab: 'wo_assignment',
            tickets: [],
            dataDeletionNavContext: null,
            myProfileSubTab: 'akun',
            setMyProfileSubTab: () => {},
            isMobileView: false,
            currentSidebarState: 'expanded',
            handleOpenTicketDetail: () => {},
            handleOpenWhatsAppModal: () => {},
            renderDashboardOverride: () => {
              renderedTarget = 'dashboard';
              return React.createElement('div', null, 'DASHBOARD_OK');
            },
            renderLeaderPortalOverride: ({ activeLeaderTab }) => {
              renderedTarget = `leader:${activeLeaderTab}`;
              return React.createElement('div', null, `LEADER_OK:${activeLeaderTab}`);
            },
            renderProgressDashboardOverride: () => {
              renderedTarget = 'progress_dashboard';
              return React.createElement('div', null, 'PROGRESS_OK');
            },
            renderManagementInstallerOverride: () => {
              renderedTarget = 'installer_mgmt';
              return React.createElement('div', null, 'INSTALLER_MGMT_OK');
            },
            renderContractorRecapOverride: () => {
              renderedTarget = 'contractor_recap';
              return React.createElement('div', null, 'RECAP_OK');
            }
          })
        )
      );

      const shouldAllow = expectedAllowedByRole[role][route];
      if (shouldAllow) {
        assert.notEqual(renderedTarget, '', `${role} on #${route} must render component`);
        assert.equal(html.includes('Akses Dibatasi'), false, `${role} on #${route} must not be blocked`);
        assert.equal(html.includes('Akses Ditolak'), false, `${role} on #${route} must not be denied`);
      } else {
        assert.equal(renderedTarget, '', `${role} on #${route} must NOT render protected component`);
        assert.ok(
          html.includes('Akses Dibatasi') || html.includes('Akses Ditolak'),
          `${role} on #${route} must render access guard`
        );
      }
    }
  }
});

