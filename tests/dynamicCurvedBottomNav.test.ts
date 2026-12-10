import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { resolveCurvedNavGeometry } from '../src/components/layout/DynamicCurvedBottomNav.tsx';

test('resolveCurvedNavGeometry computes dynamic tab counts (3, 4, 5) and active indices cleanly', () => {
  const threeItems = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(resolveCurvedNavGeometry(threeItems, 'a'), {
    tabCount: 3,
    activeIndex: 0,
    hasActive: true
  });
  assert.deepEqual(resolveCurvedNavGeometry(threeItems, 'c'), {
    tabCount: 3,
    activeIndex: 2,
    hasActive: true
  });

  const fourItems = [
    { id: 'installer_dashboard' },
    { id: 'installer_tasks' },
    { id: 'installer_whatsapp' },
    { id: 'installer_chat' }
  ];
  assert.deepEqual(resolveCurvedNavGeometry(fourItems, 'installer_whatsapp'), {
    tabCount: 4,
    activeIndex: 2,
    hasActive: true
  });

  const fiveItems = [
    { id: 'wo_assignment' },
    { id: 'progress_dashboard' },
    { id: 'installer_mgmt' },
    { id: 'contractor_recap' },
    { id: 'quota_settings' }
  ];
  assert.deepEqual(resolveCurvedNavGeometry(fiveItems, 'quota_settings'), {
    tabCount: 5,
    activeIndex: 4,
    hasActive: true
  });

  assert.deepEqual(resolveCurvedNavGeometry(fiveItems, 'audit_logs'), {
    tabCount: 5,
    activeIndex: -1,
    hasActive: false
  });
  assert.deepEqual(resolveCurvedNavGeometry(fiveItems, null), {
    tabCount: 5,
    activeIndex: -1,
    hasActive: false
  });
});

test('Dynamic Curved Active Notch Bottom Navigation integrates Light & Dark Mode, SVG notch, and Android/role contracts', () => {
  const root = process.cwd();
  const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

  const curvedSrc = read('src/components/layout/DynamicCurvedBottomNav.tsx');
  const androidSrc = read('src/components/layout/AndroidBottomNav.tsx');
  const installerSrc = read('src/components/layout/InstallerBottomNav.tsx');
  const leaderSrc = read('src/components/layout/LeaderBottomNav.tsx');
  const headerSrc = read('src/components/layout/Header.tsx');
  const cssSrc = read('src/index.css');

  // Shared curved engine invariants
  assert.match(curvedSrc, /mj-curved-nav-carrier/);
  assert.match(curvedSrc, /mj-curved-nav-notch-svg/);
  assert.match(curvedSrc, /mj-curved-nav-circle/);
  assert.match(curvedSrc, /mj-curved-nav-icon-active/);
  assert.match(curvedSrc, /mj-curved-nav-icon-idle/);
  assert.match(curvedSrc, /--mj-nav-count/);
  assert.match(curvedSrc, /--mj-nav-idx/);
  assert.match(curvedSrc, /overflow-visible/);

  // Role bottom navigation wrappers preserve contracts, testids, safe-area & role menus
  for (const [src, testId] of [
    [androidSrc, 'android-bottom-nav'],
    [installerSrc, 'installer-bottom-nav'],
    [leaderSrc, 'leader-bottom-nav']
  ] as const) {
    assert.match(src, /DynamicCurvedBottomNav/);
    assert.match(src, /useBottomNavVisibility/);
    assert.match(src, /\.inert\s*=/);
    assert.match(src, /aria-hidden=\{isHidden\}/);
    assert.match(src, /env\(safe-area-inset-bottom\)/);
    assert.match(src, /overflow-visible/);
    assert.equal(src.includes(`data-testid="${testId}"`), true);
  }

  // AndroidBottomNav enforces Dispatch 4-tab & Superadmin 5-tab contracts without import, and Header handles mobile drawer toggle
  assert.match(headerSrc, /data-testid="mobile-header-menu-toggle"/);
  assert.match(androidSrc, /'dashboard'/);
  assert.match(androidSrc, /'tickets'/);
  assert.match(androidSrc, /'verification_desk'/);
  assert.match(androidSrc, /'overdue_wo'/);
  assert.match(androidSrc, /'contact_centre'/);
  assert.equal(androidSrc.includes("'import'"), false);

  // InstallerBottomNav enforces today-only 4-tab contract without legacy tabs
  assert.equal(installerSrc.includes('installer_history'), false);
  assert.equal(installerSrc.includes('installer_progress'), false);
  assert.equal(installerSrc.includes("'schedule'"), false);
  assert.match(installerSrc, /navigator\.vibrate/);
  assert.match(installerSrc, /label:\s*'My Tasks'/);

  // LeaderBottomNav preserves all 5 Stage 2 leader workflow routes
  for (const route of [
    'wo_assignment',
    'progress_dashboard',
    'installer_mgmt',
    'contractor_recap',
    'quota_settings'
  ]) {
    assert.equal(leaderSrc.includes(route), true, `LeaderBottomNav must include ${route}`);
  }

  // CSS Light & Dark Mode tokens + GPU carrier transform + reduced motion + Header untouched
  assert.match(cssSrc, /html:not\(\.dark\)[\s\S]*--mj-cnav-bg-top:/);
  assert.match(cssSrc, /html\.dark[\s\S]*--mj-cnav-bg-top:/);
  assert.match(cssSrc, /\.mj-curved-nav-carrier[\s\S]*translate3d/);
  assert.match(cssSrc, /prefers-reduced-motion:\s*reduce[\s\S]*\.mj-curved-nav-carrier/);
  assert.match(cssSrc, /\.mj-glass-capsule/);
  assert.match(cssSrc, /\.mj-floating-nav-pill-active/);
});
