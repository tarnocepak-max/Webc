import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SPACE_FLIGHT_DURATION,
  SPACE_HEADING,
  computeFlightTrajectory,
  getSpacePalette,
  resolvePhaseLabel
} from '../src/components/common/animations/SpaceScene';
import {
  computeFloatingIndicatorLayout
} from '../src/components/common/FloatingLoadingIndicator';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  GlobalLoadingAnimation,
  stepHeroProgress
} from '../src/components/common/GlobalLoadingAnimation';
import { GlobalRefreshAnimation } from '../src/components/common/GlobalRefreshAnimation';
import {
  ROCKET3D_HERO_DURATION,
  ROCKET3D_MINI_DURATION,
  computeRocket3DMotionState,
  createRocketScene3D,
  isWebGLAvailable
} from '../src/components/common/animations/RocketScene3D';
import {
  removeFloatingActionByKey,
  resolveActiveFloatingAction,
  upsertFloatingAction
} from '../src/context/AnimationContext';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('SpaceScene constants, phase labels, and Bezier trajectory converge accurately at center', () => {
  assert.equal(SPACE_FLIGHT_DURATION, 3.8);
  assert.equal(SPACE_HEADING, 0.66);

  // Phases
  assert.equal(resolvePhaseLabel(0.2, 'loading'), 'Fase 1 · Meluncur dari jauh');
  assert.equal(resolvePhaseLabel(2.1, 'loading'), 'Fase 2 · Menuju orbit tengah');
  assert.equal(resolvePhaseLabel(4.2, 'loading'), 'Fase 3 · Terbang di antariksa');
  assert.equal(resolvePhaseLabel(4.2, 'done'), 'Selesai');

  // Trajectory starts bottom-left and settles at exact hero center (cx, cy) at q=1
  const start = computeFlightTrajectory(0, 1280, 800, 'hero');
  const end = computeFlightTrajectory(1, 1280, 800, 'hero');
  assert.ok(start.x < start.cx, 'Rocket should enter from left side');
  assert.ok(start.y > start.cy, 'Rocket should enter from bottom side');
  assert.ok(Math.abs(end.x - end.cx) < 0.001, 'Rocket must converge on horizontal center');
  assert.ok(Math.abs(end.y - end.cy) < 0.001, 'Rocket must converge on vertical hero target');

  // Mini & micro modes center vertically in canvas
  const miniEnd = computeFlightTrajectory(1, 360, 200, 'mini');
  assert.equal(miniEnd.cx, 180);
  assert.equal(miniEnd.cy, 100);
  const microEnd = computeFlightTrajectory(1, 48, 48, 'micro');
  assert.equal(microEnd.cx, 24);
  assert.equal(microEnd.cy, 24);
});

test('SpaceScene adaptive Light Mode and Dark Mode palettes enforce contrast & compositing rules', () => {
  const darkPalette = getSpacePalette({ isDark: true, accent: 'indigo' });
  assert.equal(darkPalette.isDark, true);
  assert.equal(darkPalette.composite, 'lighter');
  assert.deepEqual(darkPalette.bgStops, ['#09031C', '#1B0A47', '#10062F']);

  const lightPalette = getSpacePalette({ isDark: false, accent: 'indigo' });
  assert.equal(lightPalette.isDark, false);
  assert.equal(lightPalette.composite, 'source-over');
  // Must use crisp lavender/blue stops (never dark #09031C) and deep amethyst star glow instead of invisible white-on-white
  assert.notEqual(lightPalette.bgStops[0], '#09031C');
  assert.equal(lightPalette.glowRgb.white, '109,40,217');

  // All 5 Light accents map cleanly
  for (const accent of ['indigo', 'blue', 'emerald', 'slate', 'violet'] as const) {
    const p = getSpacePalette({ isDark: false, accent });
    assert.equal(p.composite, 'source-over');
    assert.equal(p.bgStops.length, 3);
  }
});

test('FloatingIndicator layout avoids Bottom Nav, soft keyboard, and InstallerGpsSyncWidget', () => {
  const desktopDefault = computeFloatingIndicatorLayout({
    isBottomNavHidden: true,
    isKeyboardOpen: false,
    isCompactViewport: false,
    hasBottomRightGpsWidget: false
  });
  assert.equal(desktopDefault.mode, 'bottom-right');

  const desktopInstaller = computeFloatingIndicatorLayout({
    isBottomNavHidden: true,
    isKeyboardOpen: false,
    isCompactViewport: false,
    hasBottomRightGpsWidget: true
  });
  assert.equal(desktopInstaller.mode, 'above-gps');

  const mobileNav = computeFloatingIndicatorLayout({
    isBottomNavHidden: false,
    isKeyboardOpen: false,
    isCompactViewport: true,
    hasBottomRightGpsWidget: false
  });
  assert.equal(mobileNav.mode, 'above-nav');

  const mobileKeyboard = computeFloatingIndicatorLayout({
    isBottomNavHidden: true,
    isKeyboardOpen: true,
    isCompactViewport: true,
    hasBottomRightGpsWidget: false
  });
  assert.equal(mobileKeyboard.mode, 'top-right');
});

test('AnimationContext ref-counted floating actions & window.MoraJaws public API integrity', () => {
  let queue = upsertFloatingAction([], 'save_wo', 'Saving changes…', 100);
  queue = upsertFloatingAction(queue, 'save_wo', 'Saving changes…', 105);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].count, 2);

  queue = upsertFloatingAction(queue, 'upload_photo', 'Uploading photo…', 110);
  assert.equal(resolveActiveFloatingAction(queue)?.key, 'upload_photo');

  queue = removeFloatingActionByKey(queue, 'save_wo');
  assert.equal(queue[0].count, 1);
  queue = removeFloatingActionByKey(queue, 'save_wo');
  assert.equal(queue.length, 1);
  assert.equal(resolveActiveFloatingAction(queue)?.key, 'upload_photo');

  const animCtxSrc = read('src/context/AnimationContext.tsx');
  assert.match(animCtxSrc, /window\.MoraJaws\s*=\s*api/);
  assert.match(animCtxSrc, /loading:\s*\{[\s\S]*show:[\s\S]*finish:[\s\S]*hide:[\s\S]*setProgress:[\s\S]*setStatus:/);
  assert.match(animCtxSrc, /refresh:\s*\{[\s\S]*show:[\s\S]*hide:/);
  assert.match(animCtxSrc, /floating:\s*\{[\s\S]*show:[\s\S]*setProgress:[\s\S]*done:[\s\S]*hide:/);
});

test('All three Space Loading components & CSS tokens support Light/Dark themes and non-blocking banner pointer-events', () => {
  const spaceSrc = read('src/components/common/animations/SpaceScene.ts');
  assert.match(spaceSrc, /MutationObserver/);
  assert.match(spaceSrc, /data-mj-theme-mode/);
  assert.match(spaceSrc, /data-mj-accent/);
  assert.match(spaceSrc, /visibilitychange/);
  assert.match(spaceSrc, /prefers-reduced-motion: reduce/);
  assert.match(spaceSrc, /dispose\(\)/);

  const cssSrc = read('src/index.css');
  assert.match(cssSrc, /--mj-load-bg-0:\s*#f6f1ff/i);
  assert.match(cssSrc, /html\.dark\s*\{[\s\S]*--mj-load-bg-0:\s*#09031c/i);
  assert.match(cssSrc, /\.mj-global-refresh\.banner\s*\{[\s\S]*pointer-events:\s*none/);
  assert.match(cssSrc, /\.mj-global-refresh\.banner\s+\.mj-r-card\s*\{[\s\S]*pointer-events:\s*auto/);
  assert.match(cssSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  const globalSrc = read('src/components/common/GlobalLoadingAnimation.tsx');
  assert.match(globalSrc, /clipPath\s*=\s*`inset\(0 \$\{100 - p\}% 0 0 round 99px\)`/);
  assert.match(globalSrc, /createRocketScene3D\(canvas,\s*'hero'/);
  assert.match(globalSrc, /sceneRef\.current\.boost\s*=\s*1/);

  const refreshSrc = read('src/components/common/GlobalRefreshAnimation.tsx');
  assert.match(refreshSrc, /createRocketScene3D\(canvas,\s*'mini'/);
  assert.match(refreshSrc, /scene\.calm\s*=\s*isDone\s*\?\s*1\s*:\s*0/);
  assert.match(refreshSrc, /Data diperbarui/);

  const rocket3dSrc = read('src/components/common/animations/RocketScene3D.ts');
  assert.match(rocket3dSrc, /import\('three'\)/);
  assert.match(rocket3dSrc, /SRGBColorSpace/);
  assert.match(rocket3dSrc, /webglcontextlost/);
  assert.match(rocket3dSrc, /dispose\(\)/);

  const floatSrc = read('src/components/common/FloatingLoadingIndicator.tsx');
  assert.match(floatSrc, /mj-itoast/);
  assert.match(floatSrc, /mj-it-ring/);
  assert.match(floatSrc, /mj-it-bars/);
  assert.match(floatSrc, /mj-it-pct/);
  assert.match(floatSrc, /Selesai/);
});

test('RocketScene3D motion trajectory, dynamic-import WebGL fallback, and full resource dispose() behavior', async () => {
  assert.equal(ROCKET3D_HERO_DURATION, 3.8);
  assert.equal(ROCKET3D_MINI_DURATION, 1.4);

  const heroStart = computeRocket3DMotionState(0, 'hero', 0, 0);
  const heroEnd = computeRocket3DMotionState(3.8, 'hero', 0, 0);
  assert.ok(heroStart.rx < 0 && heroStart.ry < 0 && heroStart.scaleFactor < heroEnd.scaleFactor);
  assert.equal(heroEnd.rx, 0);
  assert.ok(Math.abs(heroEnd.ry) < 0.2);
  assert.equal(heroEnd.rz, 0);

  const warped = computeRocket3DMotionState(4.2, 'hero', 1, 0);
  assert.ok(warped.hoverY > 15, 'Boost fin=1 must launch rocket upward out of frame');
  const calmed = computeRocket3DMotionState(1.4, 'mini', 0, 1);
  const normalMini = computeRocket3DMotionState(1.4, 'mini', 0, 0);
  assert.ok(calmed.spd < normalMini.spd, 'calm=1 must slow star streaks on refresh completion');

  // WebGL unavailable triggers fallback cleanly without throwing
  assert.equal(isWebGLAvailable(null), false);
  let fallbackReason: string | null = null;
  const fakeCanvasNoGl = {
    getContext: () => null,
    clientWidth: 320,
    clientHeight: 200,
    addEventListener: () => {},
    removeEventListener: () => {},
    closest: () => null
  } as unknown as HTMLCanvasElement;
  const noGlResult = await createRocketScene3D(fakeCanvasNoGl, 'hero', {
    onFallback: reason => {
      fallbackReason = reason;
    }
  });
  assert.equal(noGlResult, null);
  assert.equal(fallbackReason, 'webgl-unavailable');

  // Verify real dispose() disposes geometries, materials, textures, and renderer when mounted
  const origWindow = (globalThis as Record<string, unknown>).window;
  const origDocument = (globalThis as Record<string, unknown>).document;
  const origMutationObserver = (globalThis as Record<string, unknown>).MutationObserver;
  let disposedGeos = 0;
  let disposedMats = 0;
  let disposedTex = 0;
  let disposedRenderer = 0;
  let observerDisconnected = 0;

  try {
    class FakeMutationObserver {
      observe() {}
      disconnect() { observerDisconnected++; }
      takeRecords() { return []; }
    }
    (globalThis as Record<string, unknown>).MutationObserver = FakeMutationObserver;
    const mockCtx2d = {
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      fillStyle: ''
    };
    const fakeDoc = {
      documentElement: { classList: { contains: () => true }, dataset: {} },
      body: { classList: { contains: () => false } },
      visibilityState: 'visible',
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => mockCtx2d
      }),
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    (globalThis as Record<string, unknown>).document = fakeDoc;
    (globalThis as Record<string, unknown>).window = {
      devicePixelRatio: 1,
      innerWidth: 1280,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
    };

    const fakeGlCanvas = {
      getContext: () => ({}),
      clientWidth: 640,
      clientHeight: 480,
      addEventListener: () => {},
      removeEventListener: () => {},
      closest: () => null
    } as unknown as HTMLCanvasElement;

    const sceneChildren: unknown[] = [];
    class FakeObj {
      children: FakeObj[] = [];
      position = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };
      rotation = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };
      scale = { x: 1, y: 1, z: 1, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; }, setScalar(s: number) { this.x = s; this.y = s; this.z = s; } };
      frustumCulled = true;
      lookAt() {}
      updateProjectionMatrix() {}
      add(c: FakeObj) { this.children.push(c); sceneChildren.push(c); }
      traverse(fn: (o: FakeObj) => void) {
        fn(this);
        for (const c of this.children) c.traverse(fn);
      }
    }
    class FakeGeo {
      attributes = {
        position: { needsUpdate: false },
        color: { needsUpdate: false }
      };
      setAttribute() {}
      translate() {}
      dispose() { disposedGeos++; }
    }
    class FakeMat {
      blending = 0;
      opacity = 1;
      needsUpdate = false;
      map?: { dispose: () => void };
      constructor(opts: Record<string, unknown> = {}) {
        if (opts.map) this.map = opts.map as { dispose: () => void };
      }
      dispose() { disposedMats++; }
    }
    class FakeTex {
      colorSpace = '';
      dispose() { disposedTex++; }
    }

    const mockThree = {
      SRGBColorSpace: 'srgb',
      ACESFilmicToneMapping: 4,
      DoubleSide: 2,
      AdditiveBlending: 2,
      NormalBlending: 1,
      WebGLRenderer: class {
        outputColorSpace = '';
        toneMapping = 0;
        toneMappingExposure = 1;
        setPixelRatio() {}
        setClearColor() {}
        setSize() {}
        render() {}
        dispose() { disposedRenderer++; }
      },
      Scene: FakeObj,
      PerspectiveCamera: FakeObj,
      Group: FakeObj,
      AmbientLight: class extends FakeObj { intensity = 1; },
      DirectionalLight: class extends FakeObj { intensity = 1; },
      PointLight: class extends FakeObj { intensity = 1; },
      CanvasTexture: FakeTex,
      MeshPhysicalMaterial: FakeMat,
      MeshStandardMaterial: FakeMat,
      MeshBasicMaterial: FakeMat,
      SpriteMaterial: FakeMat,
      PointsMaterial: FakeMat,
      LineBasicMaterial: FakeMat,
      SplineCurve: class { getPoints() { return []; } },
      Vector2: class {},
      LatheGeometry: FakeGeo,
      TorusGeometry: FakeGeo,
      Shape: class { moveTo() {} lineTo() {} closePath() {} },
      ExtrudeGeometry: FakeGeo,
      CircleGeometry: FakeGeo,
      SphereGeometry: FakeGeo,
      ConeGeometry: FakeGeo,
      BufferGeometry: FakeGeo,
      BufferAttribute: class { needsUpdate = false; },
      Mesh: class extends FakeObj {
        geometry: FakeGeo;
        material: FakeMat;
        constructor(g: FakeGeo, m: FakeMat) { super(); this.geometry = g; this.material = m; }
      },
      Sprite: class extends FakeObj {
        material: FakeMat;
        constructor(m: FakeMat) { super(); this.material = m; }
      },
      Points: class extends FakeObj {
        geometry: FakeGeo;
        material: FakeMat;
        constructor(g: FakeGeo, m: FakeMat) { super(); this.geometry = g; this.material = m; }
      },
      LineSegments: class extends FakeObj {
        geometry: FakeGeo;
        material: FakeMat;
        constructor(g: FakeGeo, m: FakeMat) { super(); this.geometry = g; this.material = m; }
      }
    };

    const scene = await createRocketScene3D(fakeGlCanvas, 'hero', {
      loadThree: async () => mockThree as unknown as typeof import('three')
    });
    assert.ok(scene, 'createRocketScene3D should resolve with stubbed Three & WebGL canvas');
    scene.active = true;
    scene.update(0.016);
    assert.equal(scene.isDisposed(), false);
    scene.dispose();
    assert.equal(scene.isDisposed(), true);
    assert.equal(disposedRenderer, 1);
    assert.ok(disposedGeos >= 10, 'All scene geometries must be disposed');
    assert.ok(disposedMats >= 10, 'All scene materials must be disposed');
    assert.equal(disposedTex, 1, 'Canvas glow texture must be disposed');
    assert.ok(observerDisconnected >= 1, 'Theme MutationObserver must disconnect on dispose');
  } finally {
    (globalThis as Record<string, unknown>).window = origWindow;
    (globalThis as Record<string, unknown>).document = origDocument;
    (globalThis as Record<string, unknown>).MutationObserver = origMutationObserver;
  }
});

test('Hero GlobalLoadingAnimation renders MoraJaws wordmark without subtitle/status clutter, completes progress to 100%, and Refresh renders done state', () => {
  // Visual SSR check: Hero renders ONLY "MoraJaws" wordmark above progress bar (no subtitle, phase, or percentage labels)
  const heroHtml = renderToStaticMarkup(
    React.createElement(GlobalLoadingAnimation, {
      isOpen: true,
      fullScreen: true,
      title: 'MoraJaws',
      subtitle: 'Synchronizing Session',
      statusMessage: 'Memuat data',
      onDismiss: () => {}
    })
  );
  assert.match(heroHtml, /data-testid="global-loading-animation"/);
  assert.match(heroHtml, /role="progressbar"/);
  assert.equal(heroHtml.includes('mj-g-title'), true);
  assert.equal(heroHtml.includes('mj-g-title-mora'), true);
  assert.equal(heroHtml.includes('mj-g-title-jaws'), true);
  assert.equal(heroHtml.includes('Mora'), true);
  assert.equal(heroHtml.includes('Jaws'), true);
  assert.equal(heroHtml.includes('mj-g-subtitle'), false);
  assert.equal(heroHtml.includes('mj-g-meta'), false);
  assert.equal(heroHtml.includes('Synchronizing Session'), false);
  assert.equal(heroHtml.includes('Fase 1'), false);

  // Refresh done SSR check
  const refreshDoneHtml = renderToStaticMarkup(
    React.createElement(GlobalRefreshAnimation, {
      isVisible: true,
      mode: 'overlay',
      isDone: true
    })
  );
  assert.match(refreshDoneHtml, /mj-r-cv/);
  assert.match(refreshDoneHtml, /Data diperbarui/);

  // Real progress state machine: cruises <= 92% while loading, hits 100% + completedNow on finishing
  let state: {
    elapsed: number;
    progress: number;
    phaseState: 'idle' | 'loading' | 'finishing' | 'done';
  } = { elapsed: 0, progress: 0, phaseState: 'loading' };
  for (let i = 0; i < 400; i++) {
    const res = stepHeroProgress({ ...state, finishing: false, dt: 0.05 });
    state = { elapsed: res.elapsed, progress: res.progress, phaseState: res.phaseState };
  }
  assert.ok(state.progress <= 92, 'Unfinished hero progress must cap at <= 92%');
  assert.equal(state.phaseState, 'loading');

  let completedCount = 0;
  for (let i = 0; i < 40; i++) {
    const res = stepHeroProgress({ ...state, finishing: true, dt: 0.05 });
    state = { elapsed: res.elapsed, progress: res.progress, phaseState: res.phaseState };
    if (res.completedNow) completedCount++;
  }
  assert.equal(state.progress, 100);
  assert.equal(state.phaseState, 'done');
  assert.equal(completedCount, 1);
});

test('App boot & module refresh triggers integrate Global Loading, Overlay Refresh, Banner Refresh, and Floating Indicator', () => {
  const appSrc = read('src/App.tsx');
  assert.match(appSrc, /bootLoaderTriggeredRef/);
  assert.match(appSrc, /startLoading\([\s\S]*fullScreen:\s*true/);

  const headerSrc = read('src/components/layout/Header.tsx');
  assert.match(headerSrc, /triggerRefresh\([\s\S]*\{\s*mode:\s*'overlay'\s*\}/);

  const bannerConsumers = [
    'src/components/dashboard/StitchOpsCommandCenter.tsx',
    'src/components/dashboard/OpsCommandHero.tsx',
    'src/components/dashboard/StitchDispatchWorkspace.tsx',
    'src/components/dashboard/DispatchVerificationDesk.tsx',
    'src/components/portals/InstallerDashboardView.tsx',
    'src/components/portals/LeaderProgressDashboardView.tsx',
    'src/components/portals/StitchLeaderCommandHub.tsx',
    'src/components/sla/SlaTelemetryDashboardView.tsx',
    'src/components/contact/ContactCentreView.tsx',
    'src/components/sheets/GoogleSheetsSyncView.tsx',
    'src/components/setup/SetupHubView.tsx'
  ];

  for (const rel of bannerConsumers) {
    const src = read(rel);
    assert.match(src, /triggerRefresh\([\s\S]*mode:\s*'banner'/, `${rel} must trigger non-blocking banner refresh`);
  }
});
