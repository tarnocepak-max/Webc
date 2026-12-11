import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('Single master MoraRocketMark asset is shared across all branding, animations, and UI surfaces', () => {
  const masterSrc = read('src/components/common/branding/MoraRocketMark.tsx');
  assert.match(masterSrc, /export const MoraRocketMark/);
  assert.match(masterSrc, /#160D29/);
  assert.match(masterSrc, /#7135B5/);
  assert.match(masterSrc, /#8B5CF6/);
  assert.match(masterSrc, /#A380FE/);
  assert.match(masterSrc, /#DAB9FF/);
  assert.match(masterSrc, /#F5EEFF/);
  assert.match(masterSrc, /#FFFFFF/);
  assert.match(masterSrc, /#FB923C/);
  assert.match(masterSrc, /#F97316/);
  assert.match(masterSrc, /#FDE047/);
  assert.doesNotMatch(masterSrc, /#(22D3EE|06B6D4|14B8A6|A5F3FC|5EEAD4|2DD4BF)/i);
  assert.equal(masterSrc.includes('mrmCyanTeal'), false);

  const consumers = [
    'src/components/common/MoraJawsLogo.tsx',
    'src/components/common/branding/MoraSidebarLogo.tsx',
    'src/components/common/animations/RocketLandingAnimation.tsx',
    'src/components/common/animations/RocketLoadingToast.tsx',
    'src/components/common/MoraRepublicBrandVisuals.tsx',
    'src/components/common/EmptyState.tsx',
    'src/components/auth/StaffLoginPortal.tsx',
    'src/components/auth/LoginModal.tsx',
    'src/components/layout/Header.tsx'
  ];

  for (const rel of consumers) {
    const src = read(rel);
    assert.match(src, /MoraRocketMark/, `${rel} must reuse master MoraRocketMark`);
  }

  // Ensure legacy MoraRepublicRocket delegates cleanly to MoraRocketMark with no separate rocket SVG hull
  const visualsSrc = read('src/components/common/MoraRepublicBrandVisuals.tsx');
  assert.equal(visualsSrc.includes('MoraRepublic Rocket Emblem'), false);
});

test('Login page preserves form structure, displays full MoraJaws stacked logo, and triggers non-blocking account initialization', () => {
  const loginSrc = read('src/components/auth/StaffLoginPortal.tsx');
  assert.match(loginSrc, /<MoraJawsLogo[\s\S]*variant="full"[\s\S]*layout="stacked"/);
  assert.match(loginSrc, /fullScreen:\s*true/);
  assert.match(loginSrc, /title:\s*'Preparing Workspace'/);
  assert.match(loginSrc, /stopLoading\(\{\s*immediate:\s*true\s*\}\)/);
  assert.match(loginSrc, /autoComplete="username"/);
  assert.match(loginSrc, /autoComplete="current-password"/);

  const appSrc = read('src/App.tsx');
  assert.match(appSrc, /useAnimation/);
  assert.match(appSrc, /if \(!isLoading \|\| loadingConfig\.fullScreen !== true\) return;/);
  assert.match(appSrc, /isAttendanceCleared && !databaseLoading && !isDataLoading/);
});

test('Account Initialization uses RocketScene3D GlobalLoadingAnimation with SVG fallback and preserves RocketLandingAnimation reduced-motion support', () => {
  const landingSrc = read('src/components/common/animations/RocketLandingAnimation.tsx');
  assert.match(landingSrc, /'descending'/);
  assert.match(landingSrc, /'landing'/);
  assert.match(landingSrc, /'idle'/);
  assert.match(landingSrc, /window\.clearTimeout\(landingTimer\)/);
  assert.match(landingSrc, /window\.clearTimeout\(idleTimer\)/);
  assert.match(landingSrc, /prefers-reduced-motion: reduce/);

  const globalLoadingSrc = read('src/components/common/GlobalLoadingAnimation.tsx');
  assert.match(globalLoadingSrc, /createRocketScene3D\(canvas,\s*'hero'/);
  assert.match(globalLoadingSrc, /<MoraRocketMark/);
  assert.match(globalLoadingSrc, /mj-pill-bar/);
  assert.equal(globalLoadingSrc.includes('mj-g-title'), true);
  assert.equal(globalLoadingSrc.includes('mj-g-title-jaws bg-clip-text text-transparent'), true);
  assert.equal(globalLoadingSrc.includes('mj-g-subtitle'), false);

  const cssSrc = read('src/index.css');
  assert.match(cssSrc, /@keyframes morajaws-rocket-descent/);
  assert.match(cssSrc, /@keyframes morajaws-mini-rocket-land/);
  assert.match(cssSrc, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.mj-rocket-landing-descent/);
});

test('Sidebar uses compact Mora identity + rocket + minimal fiber optic without redundant taglines', () => {
  const sidebarLogoSrc = read('src/components/common/branding/MoraSidebarLogo.tsx');
  assert.match(sidebarLogoSrc, /<MoraRocketMark/);
  assert.match(sidebarLogoSrc, /brandLabel === 'Mora'/);
  assert.equal(sidebarLogoSrc.includes('OPERATIONS CONTROL CENTER'), false);
  assert.equal(/<span[^>]*>[^<]*MoraJaws 2\.0/.test(sidebarLogoSrc), false);

  const brandSrc = read('src/components/layout/sidebar/SidebarBrand.tsx');
  assert.match(brandSrc, /<MoraSidebarLogo/);
  assert.match(brandSrc, /mj-sb-brand-mini-btn/);
  assert.match(brandSrc, /mj-sb-brand-mini-sheen/);
  assert.match(brandSrc, /mj-sb-brand-mini-glow/);
  assert.doesNotMatch(brandSrc, /#22D3EE/i);

  const cssSrc = read('src/index.css');
  assert.match(cssSrc, /--sb-brand-mini-bg:\s*linear-gradient\(to bottom right,\s*#230E3D,\s*#4C1D95,\s*#7135B5\)/);
  assert.match(cssSrc, /--sb-brand-mini-bg:\s*linear-gradient\(to bottom right,\s*#160D29,\s*#35105E,\s*#7135B5\)/);
  assert.match(cssSrc, /--sb-brand-mini-border:\s*rgba\(163,\s*128,\s*254,/);
  assert.match(cssSrc, /--sb-brand-mini-sheen:\s*linear-gradient\(to right,\s*rgba\(218,\s*185,\s*255,/);
});

test('Top Bar displays Rocket symbol on the left with thin fiber trail and zero Mora/MoraJaws text', () => {
  const headerSrc = read('src/components/layout/Header.tsx');
  const topbarMatches = headerSrc.match(/data-testid="floating-topbar"/g) || [];
  assert.equal(topbarMatches.length, 2);

  assert.match(headerSrc, /<MoraRocketMark/);
  assert.equal(headerSrc.includes('MoraJawsLogo'), false);
  assert.equal(headerSrc.includes("config.global.appName || 'MoraJaws'"), false);
  assert.equal(headerSrc.includes('MoraJaws Ops'), false);
});

test('Loading Toasts integrate mini RocketLoadingToast and AnimationContext mounts Canvas FloatingLoadingIndicator', () => {
  const toastSrc = read('src/components/notification/NotificationToast.tsx');
  assert.match(toastSrc, /loading:\s*\{[\s\S]*?<RocketLoadingToast size="(?:pill|toast)" \/>/);
  assert.equal((toastSrc.match(/<RocketLoadingToast/g) || []).length, 1);
  assert.match(toastSrc, /<CheckCircle2/);
  assert.match(toastSrc, /<AlertTriangle/);
  assert.match(toastSrc, /<XCircle/);
  assert.match(toastSrc, /<Info/);

  const animCtxSrc = read('src/context/AnimationContext.tsx');
  assert.match(animCtxSrc, /<FloatingLoadingIndicator/);
  assert.match(animCtxSrc, /<GlobalRefreshAnimation/);
  assert.match(animCtxSrc, /<GlobalLoadingAnimation/);
});
