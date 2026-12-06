import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeFloatingIndicatorLayout } from '../src/components/common/FloatingLoadingIndicator';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('Responsive floating indicator placement: desktop bottom-right vs mobile bottom-center above bottom nav', () => {
  const desktop = computeFloatingIndicatorLayout({
    isBottomNavHidden: true,
    isKeyboardOpen: false,
    isCompactViewport: false,
    hasBottomRightGpsWidget: false
  });
  assert.equal(desktop.mode, 'bottom-right');
  assert.equal(desktop.horizontalAlign, 'right');

  const mobileWithNav = computeFloatingIndicatorLayout({
    isBottomNavHidden: false,
    isKeyboardOpen: false,
    isCompactViewport: true,
    hasBottomRightGpsWidget: false
  });
  assert.equal(mobileWithNav.mode, 'above-nav');
  assert.equal(mobileWithNav.horizontalAlign, 'center');
  assert.match(mobileWithNav.bottomCss, /env\(safe-area-inset-bottom/);

  const mobileWithGps = computeFloatingIndicatorLayout({
    isBottomNavHidden: false,
    isKeyboardOpen: false,
    isCompactViewport: true,
    hasBottomRightGpsWidget: true
  });
  assert.equal(mobileWithGps.mode, 'above-gps');
  assert.equal(mobileWithGps.horizontalAlign, 'center');
});

test('Interactive floating toast reuses MoraRocketMark, enforces non-blocking CSS, and wires retry without polling', () => {
  const floatingSrc = read('src/components/common/FloatingLoadingIndicator.tsx');
  assert.match(floatingSrc, /<MoraRocketMark/);
  assert.match(floatingSrc, /floating-op-retry-btn/);
  assert.match(floatingSrc, /Coba lagi/);
  assert.match(floatingSrc, /MutationObserver/);
  assert.equal(floatingSrc.includes('setInterval('), false);
  assert.match(floatingSrc, /!isIndeterminate && pctBadgeText/);

  const cssSrc = read('src/index.css');
  assert.match(cssSrc, /\.mj-itoast-host\s*\{[\s\S]*pointer-events:\s*none;/);
  assert.match(cssSrc, /\.mj-itoast-host\[data-align='center'\]\s*\{[\s\S]*justify-content:\s*center;/);
  assert.match(cssSrc, /@media \(max-width:\s*1023px\)\s*\{\s*\.mj-itoast-host\s*\{\s*justify-content:\s*center;/);
  assert.match(cssSrc, /\.mj-itoast\s*\{[\s\S]*width:\s*min\(336px,\s*calc\(100vw - 24px\)\)/);
  assert.match(cssSrc, /\.mj-itoast\.indet \.mj-it-ring\s*\{\s*animation:\s*mj-it-spin/);
  assert.match(cssSrc, /\.mj-itoast\.indet \.mj-it-pct\s*\{\s*display:\s*none;/);
  assert.match(cssSrc, /\.mj-it-fill::after/);
});

test('AnimationContext & AppContext support 3-step tap progression and real Coba lagi retry callbacks', () => {
  const animSrc = read('src/context/AnimationContext.tsx');
  assert.match(animSrc, /retryOperation/);
  assert.match(animSrc, /collapseOperationToast/);
  assert.match(animSrc, /failFloatingLoading/);
  assert.match(animSrc, /if \(!op\.isExpanded\)[\s\S]*isExpanded:\s*true,\s*isDetailed:\s*false/);
  assert.match(animSrc, /if \(!op\.isDetailed\)[\s\S]*isExpanded:\s*true,\s*isDetailed:\s*true/);

  const appCtxSrc = read('src/context/AppContext.tsx');
  assert.match(appCtxSrc, /operationId:\s*'op_load_delta_sync'[\s\S]*onRetry:/);
  assert.match(appCtxSrc, /operationId:\s*'op_load_central_data'[\s\S]*onRetry:/);
});

test('LoadingSkeleton uses directional .mj-sk shimmer & .mj-sk-tbl scan beam with Light/Dark tokens and reduced motion', () => {
  const skelSrc = read('src/components/common/LoadingSkeleton.tsx');
  assert.match(skelSrc, /mj-sk-tbl/);
  assert.match(skelSrc, /mj-sk/);
  assert.match(skelSrc, /aria-busy="true"/);

  const cssSrc = read('src/index.css');
  assert.match(cssSrc, /--mj-sk-1:\s*#e9e1fa/i);
  assert.match(cssSrc, /--mj-sk-2:\s*#faf7ff/i);
  assert.match(cssSrc, /--mj-sk-1:\s*#2a1a52/i);
  assert.match(cssSrc, /--mj-sk-2:\s*#3d2873/i);
  assert.match(cssSrc, /\.mj-sk-tbl::after/);
  assert.match(cssSrc, /prefers-reduced-motion: reduce[\s\S]*\.mj-sk[\s\S]*\.mj-sk-tbl::after/);
});

test('Installer sync & pairing flows never use blocking Fullview Hero or Overlay Refresh by default', () => {
  const loginSrc = read('src/components/auth/StaffLoginPortal.tsx');
  assert.match(loginSrc, /res\.user\.role !== 'installer'\)\s*\{\s*startLoading\(\{\s*fullScreen:\s*true/);
  assert.match(loginSrc, /startFloatingLoading\(\s*'installer_pairing_stage'/);

  const installerDashSrc = read('src/components/portals/InstallerDashboardView.tsx');
  assert.match(installerDashSrc, /triggerRefresh\([\s\S]*\{\s*mode:\s*'banner'\s*\}/);
  assert.equal(installerDashSrc.includes("mode: 'overlay'"), false);

  const installerTicketSrc = read('src/components/portals/InstallerTicketFullview.tsx');
  assert.match(installerTicketSrc, /startFloatingLoading\(floatingCheckoutKey/);
  assert.match(installerTicketSrc, /stopFloatingLoading\(floatingCheckoutKey\)/);
  assert.equal(installerTicketSrc.includes('fullScreen: true'), false);
});
