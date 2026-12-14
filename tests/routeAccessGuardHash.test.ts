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
