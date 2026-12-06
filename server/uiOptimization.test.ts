import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  __resetModalStackForTests,
  registerModalLayer,
  shouldHideBottomNavigation,
  getLayerZIndex,
  getHighestActiveLayerZIndex,
  getDynamicPopoverZIndex,
  getOpenModalCount
} from '../src/utils/modalStack.ts';
import {
  isEditableElement,
  detectSoftKeyboardOpen,
  shouldHideBottomNavWithState
} from '../src/hooks/useModalLayer.ts';
import { normalizeToastMessage } from '../src/context/ToastContext.tsx';
import {
  upsertFloatingAction,
  removeFloatingActionByKey,
  resolveActiveFloatingAction,
  computeFloatingLoadingPlacement,
  type FloatingLoadingEntry
} from '../src/context/AnimationContext.tsx';

test('modalStack coordinates nested drawer/modal/camera layers and deterministic z-index ordering', () => {
  __resetModalStackForTests();
  assert.equal(getOpenModalCount(), 0);
  assert.equal(shouldHideBottomNavigation(), false);
  assert.equal(getDynamicPopoverZIndex(), 55);

  const unregisterDrawer = registerModalLayer('mobile-drawer', {
    tier: 'drawer',
    hidesBottomNav: true,
    lockScroll: true
  });
  assert.equal(getOpenModalCount(), 1);
  assert.equal(shouldHideBottomNavigation(), true);
  assert.equal(getLayerZIndex('mobile-drawer', 'drawer'), 60);

  const unregisterModal = registerModalLayer('wo-modal', {
    tier: 'modal',
    hidesBottomNav: true,
    lockScroll: true
  });
  const unregisterCamera = registerModalLayer('camera-capture', {
    tier: 'nested',
    hidesBottomNav: true,
    lockScroll: true
  });

  assert.equal(getOpenModalCount(), 3);
  assert.ok(getLayerZIndex('wo-modal', 'modal') > getLayerZIndex('mobile-drawer', 'drawer'));
  assert.ok(getLayerZIndex('camera-capture', 'nested') > getLayerZIndex('wo-modal', 'modal'));
  assert.equal(getHighestActiveLayerZIndex(), getLayerZIndex('camera-capture', 'nested'));
  assert.ok(getDynamicPopoverZIndex() >= 120);

  // Closing inner camera keeps bottom nav hidden because modal + drawer are still active
  unregisterCamera();
  assert.equal(getOpenModalCount(), 2);
  assert.equal(shouldHideBottomNavigation(), true);

  // Closing modal still keeps drawer open
  unregisterModal();
  assert.equal(getOpenModalCount(), 1);
  assert.equal(shouldHideBottomNavigation(), true);

  // Closing final overlay restores bottom nav visibility
  unregisterDrawer();
  assert.equal(getOpenModalCount(), 0);
  assert.equal(shouldHideBottomNavigation(), false);
  assert.equal(getDynamicPopoverZIndex(), 55);
});

test('isEditableElement, detectSoftKeyboardOpen, and shouldHideBottomNavWithState detect mobile keyboard & overlay hiding accurately', () => {
  assert.equal(isEditableElement(null), false);
  assert.equal(isEditableElement({ tagName: 'TEXTAREA' } as unknown as Element), true);
  assert.equal(isEditableElement({ tagName: 'SELECT' } as unknown as Element), true);
  assert.equal(isEditableElement({ tagName: 'INPUT', type: 'text' } as unknown as Element), true);
  assert.equal(isEditableElement({ tagName: 'INPUT', type: 'search' } as unknown as Element), true);
  assert.equal(isEditableElement({ tagName: 'INPUT', type: 'checkbox' } as unknown as Element), false);
  assert.equal(isEditableElement({ tagName: 'INPUT', type: 'file' } as unknown as Element), false);
  assert.equal(
    isEditableElement({ tagName: 'DIV', isContentEditable: true } as unknown as Element),
    true
  );

  // Mobile portrait with keyboard open (> 110px height reduction while editable focused)
  assert.equal(
    detectSoftKeyboardOpen({
      visualViewportHeight: 500,
      baselineHeight: 844,
      windowInnerWidth: 390,
      isEditableFocused: true
    }),
    true
  );

  // Desktop viewport (>= 1024) never flags virtual soft keyboard
  assert.equal(
    detectSoftKeyboardOpen({
      visualViewportHeight: 500,
      baselineHeight: 900,
      windowInnerWidth: 1440,
      isEditableFocused: true
    }),
    false
  );

  // Minor browser address bar resize (< 110px) does not falsely hide bottom nav
  assert.equal(
    detectSoftKeyboardOpen({
      visualViewportHeight: 780,
      baselineHeight: 844,
      windowInnerWidth: 390,
      isEditableFocused: true
    }),
    false
  );

  assert.equal(shouldHideBottomNavWithState({ hasOverlayHidingNav: false, isKeyboardOpen: false }), false);
  assert.equal(shouldHideBottomNavWithState({ hasOverlayHidingNav: true, isKeyboardOpen: false }), true);
  assert.equal(shouldHideBottomNavWithState({ hasOverlayHidingNav: false, isKeyboardOpen: true }), true);
});

test('normalizeToastMessage collapses whitespace so duplicate toasts deduplicate reliably', () => {
  assert.equal(normalizeToastMessage('  Data   berhasil\n  disimpan  '), 'Data berhasil disimpan');
  assert.equal(normalizeToastMessage('   '), '');
  assert.equal(
    normalizeToastMessage('WO   berhasil  diperbarui'),
    normalizeToastMessage('WO berhasil diperbarui')
  );
});

test('Floating loading ref-counted queue & placement helpers handle concurrent operations and keyboard avoidance', () => {
  let queue: FloatingLoadingEntry[] = [];

  queue = upsertFloatingAction(queue, 'assign_wo', 'Menugaskan teknisi...', 1000);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].count, 1);
  assert.equal(resolveActiveFloatingAction(queue)?.key, 'assign_wo');

  // Re-entering same key increments ref-count instead of duplicating entries
  queue = upsertFloatingAction(queue, 'assign_wo', 'Menugaskan teknisi...', 1050);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].count, 2);

  // Concurrent second operation becomes top active label (LIFO)
  queue = upsertFloatingAction(queue, 'sync_wo', 'Menyinkronkan data...', 1100);
  assert.equal(queue.length, 2);
  assert.equal(resolveActiveFloatingAction(queue)?.key, 'sync_wo');

  // Completing sync removes it and cleanly falls back to remaining assign_wo
  queue = removeFloatingActionByKey(queue, 'sync_wo');
  assert.equal(queue.length, 1);
  assert.equal(resolveActiveFloatingAction(queue)?.key, 'assign_wo');

  // First decrement leaves ref-count at 1; second removes entry cleanly
  queue = removeFloatingActionByKey(queue, 'assign_wo');
  assert.equal(queue.length, 1);
  assert.equal(queue[0].count, 1);

  queue = removeFloatingActionByKey(queue, 'assign_wo');
  assert.equal(queue.length, 0);
  assert.equal(resolveActiveFloatingAction(queue), null);

  // Placement avoids BottomNav when visible, moves to top-center when keyboard open on mobile
  assert.equal(
    computeFloatingLoadingPlacement({
      isBottomNavHidden: false,
      isKeyboardOpen: false,
      isCompactViewport: true
    }),
    'bottom-above-nav'
  );
  assert.equal(
    computeFloatingLoadingPlacement({
      isBottomNavHidden: true,
      isKeyboardOpen: true,
      isCompactViewport: true
    }),
    'top-center'
  );
  assert.equal(
    computeFloatingLoadingPlacement({
      isBottomNavHidden: true,
      isKeyboardOpen: false,
      isCompactViewport: true
    }),
    'bottom-edge'
  );
  assert.equal(
    computeFloatingLoadingPlacement({
      isBottomNavHidden: false,
      isKeyboardOpen: false,
      isCompactViewport: false
    }),
    'bottom-edge'
  );
});

test('UI optimization invariants are wired across BottomNav, camera/drawer overlays, and action loading guards', () => {
  const root = process.cwd();
  const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

  // All 3 mobile BottomNavs + floating GPS widget coordinate through useBottomNavVisibility & inert
  for (const navPath of [
    'src/components/layout/AndroidBottomNav.tsx',
    'src/components/layout/InstallerBottomNav.tsx',
    'src/components/layout/LeaderBottomNav.tsx'
  ]) {
    const src = read(navPath);
    assert.match(src, /useBottomNavVisibility/);
    assert.match(src, /\.inert\s*=/);
    assert.match(src, /aria-hidden=\{isHidden\}/);
  }
  assert.match(read('src/components/maps/InstallerGpsSyncWidget.tsx'), /useBottomNavVisibility/);

  // Camera, scanner, drawer, notification & auth modals register with modalStack
  for (const overlayPath of [
    'src/components/layout/sidebar/MobileNavigationDrawer.tsx',
    'src/components/camera/GeoTagCameraModal.tsx',
    'src/components/camera/GeoTagCameraCheckInModal.tsx',
    'src/components/camera/BarcodeScannerModal.tsx',
    'src/components/notification/NotificationDrawer.tsx',
    'src/components/notification/NotificationModal.tsx',
    'src/components/SidebarFilters.tsx',
    'src/components/contact/ContactTicketDetailDrawer.tsx',
    'src/components/sla/SlaActionModals.tsx',
    'src/components/sla/SlaConfigModal.tsx',
    'src/components/auth/ChangePasswordModal.tsx',
    'src/components/auth/ForcePasswordChangeModal.tsx',
    'src/components/common/GlobalErrorAlert.tsx'
  ]) {
    const src = read(overlayPath);
    assert.match(src, /useModalLayer/, `${overlayPath} must register with useModalLayer`);
  }

  // Scoped loading + double-click guards in operational flows
  assert.match(read('src/components/whatsapp/WhatsAppSendModal.tsx'), /inFlightRef/);
  assert.match(read('src/components/whatsapp/WhatsAppSendModal.tsx'), /withFloatingLoading/);
  assert.match(read('src/components/tickets/OverdueWorkOrdersView.tsx'), /rescheduleInFlightRef/);
  assert.match(read('src/components/tickets/OverdueWorkOrdersView.tsx'), /withFloatingLoading/);
  assert.match(read('src/components/tickets/TechnicalReportForm.tsx'), /submitInFlightRef/);
  assert.match(read('src/components/tickets/TechnicalReportForm.tsx'), /withFloatingLoading/);
  assert.match(read('src/components/database/DatabaseManagementView.tsx'), /saveEditInFlightRef/);
  assert.match(read('src/components/database/DatabaseManagementView.tsx'), /archiveInFlightRef/);
  assert.match(read('src/components/users/UserManagementView.tsx'), /statusInFlightRef/);
  assert.match(read('src/components/portals/LeaderPortal.tsx'), /assignInFlightRef/);
  assert.match(read('src/components/textToTable/TextToTableImporter.tsx'), /importInFlightRef/);
  assert.match(read('src/components/portals/InstallerTicketFullview.tsx'), /startFloatingLoading/);
});

test('Dark Mode sidebar normal icon refinement preserves Light Mode, active/expanded states, and removes cyan/glossy idle dark chips', async () => {
  const { NAV_CATEGORY_PALETTES } = await import('../src/components/layout/sidebar/navIconPalette.ts');
  const root = process.cwd();
  const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

  // All 9 categories use unified #281744 Dark Mode idle container & subtle lavender border without cyan/teal/dark gradients
  for (const [key, palette] of Object.entries(NAV_CATEGORY_PALETTES)) {
    assert.match(palette.chipClass, /dark:bg-\[#281744\]/, `${key} idle chipClass must use #281744 in Dark Mode`);
    assert.match(
      palette.chipClass,
      /dark:border-\[rgba\(185,154,255,0\.18\)\]/,
      `${key} idle chipClass must use rgba(185,154,255,0.18) border in Dark Mode`
    );
    assert.equal(
      /dark:(?:from|to|via)-/.test(palette.chipClass),
      false,
      `${key} idle chipClass must not use multi-hue dark gradients`
    );
    if (key !== 'admin') {
      assert.match(palette.chipClass, /dark:bg-none/, `${key} idle chipClass must clear light gradient in Dark Mode`);
      assert.match(palette.chipClass, /bg-gradient-to-br/, `${key} Light Mode gradient must remain intact`);
      assert.match(palette.activeChipClass, /bg-gradient-to-br/, `${key} activeChipClass must remain intact`);
    }
    assert.ok(palette.activeRowClass.length > 0, `${key} activeRowClass must remain intact`);
  }

  const coloredIconSrc = read('src/components/layout/sidebar/ColoredNavIcon.tsx');
  // Light Mode SVG gradient stroke and active white stroke preserved
  assert.match(coloredIconSrc, /stroke=\{`url\(#\$\{palette\.gradId\}\)`\}/);
  assert.match(coloredIconSrc, /stroke="#FFFFFF"/);
  // Dark Mode idle hierarchy (#B99AFF main/category vs #B9A5D8 submenu/search -> #DCC5FF hover)
  assert.match(coloredIconSrc, /text-\[#B99AFF\]/);
  assert.match(coloredIconSrc, /text-\[#B9A5D8\]/);
  assert.match(coloredIconSrc, /group-hover:text-\[#DCC5FF\]/);
  // White glossy dark inset shadow removed from idle chips
  assert.equal(coloredIconSrc.includes('dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'), false);

  const accordionSrc = read('src/components/layout/sidebar/AccordionNavigation.tsx');
  assert.match(accordionSrc, /isOpen \|\| hasActiveChild/);
  assert.match(accordionSrc, /dark:text-\[#B99AFF\]/);

  const brandSrc = read('src/components/layout/sidebar/SidebarBrand.tsx');
  assert.match(brandSrc, /dark:bg-\[#281744\]/);
  assert.match(brandSrc, /dark:from-transparent/);
});

test('Global Topbar is conditionally omitted in LiveChat across all roles and non-blocking Installer GPS status widget + failure dialog are mounted in App.tsx', () => {
  const root = process.cwd();
  const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

  const appSrc = read('src/App.tsx');
  const headerSrc = read('src/components/layout/Header.tsx');

  // 1. LiveChat full-chat mode covers all LiveChat tab IDs and omits <Header /> via conditional rendering
  assert.match(
    appSrc,
    /const isFullChatMode = activeTab === 'contact_centre' \|\| activeTab === 'installer_chat' \|\| activeTab === 'live_chat';/
  );
  assert.match(appSrc, /\{!isFullChatMode && \(\s*<Header\b/);
  assert.match(appSrc, /p-0 pt-safe w-full/);

  // Both Installer and Staff headers share data-testid="floating-topbar"
  const topbarMatches = headerSrc.match(/data-testid="floating-topbar"/g) || [];
  assert.equal(topbarMatches.length, 2);

  // 2. Non-blocking InstallerGpsSyncWidget and InstallerGpsFailureDialog are rendered after Attendance clears
  const widgetSrc = read('src/components/maps/InstallerGpsSyncWidget.tsx');
  const appCtxSrc = read('src/context/AppContext.tsx');
  assert.equal(appSrc.includes('<InstallerGpsSyncWidget'), true);
  assert.equal(appSrc.includes('<InstallerGpsFailureDialog'), true);

  // 3. Blocking InstallerGpsGate and blocking `if (isInstaller && !isInstallerGpsConnected)` screen are removed; background tracking remains intact
  assert.equal(appSrc.includes('InstallerGpsGate'), false);
  assert.equal(appSrc.includes('if (isInstaller && !isInstallerGpsConnected)'), false);
  assert.match(widgetSrc, /installerGpsTracker\.subscribe\(/);
  assert.match(widgetSrc, /installerGpsTracker\.subscribeToasts\(/);
  assert.match(appCtxSrc, /installerGpsTracker\.subscribe\(/);
});

test('LiveChatComposer removes Aksi Cepat & Template button/menu and uses compact Installer-only DropupSelect inside composer', () => {
  const root = process.cwd();
  const composerSrc = fs.readFileSync(path.join(root, 'src/components/chat/LiveChatComposer.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(root, 'src/components/chat/LiveChatHeader.tsx'), 'utf8');
  const contactSrc = fs.readFileSync(path.join(root, 'src/components/contact/ContactCentreView.tsx'), 'utf8');

  // Quick actions & SOP templates button/menu remain removed
  assert.equal(composerSrc.includes('Aksi Cepat & Template'), false);
  assert.equal(composerSrc.includes('showQuickMenu'), false);

  // Static horizontal category bar removed; compact DropupSelect gated behind isInstaller inside <form>
  assert.equal(composerSrc.indexOf('role="group"'), -1);
  assert.match(composerSrc, /\{isInstaller\s*&&\s*\([\s\S]*?<DropupSelect/);
  assert.match(composerSrc, /resetKey=\{ticket\.id\}/);
  assert.match(composerSrc, /activeCategories\.map\(/);

  // Superadmin & Dispatch hide category chips & filter popover
  assert.match(headerSrc, /hideChatCategory\s*=\s*currentRole\s*===\s*'super_admin'\s*\|\|\s*currentRole\s*===\s*'dispatch'/);
  assert.match(contactSrc, /isSuperAdminOrDispatch\s*=\s*userRole\s*===\s*'super_admin'\s*\|\|\s*userRole\s*===\s*'dispatch'/);
});

test('Compact Toast Loading redesign shrinks footprint by ~35-45% across desktop/mobile and preserves Light/Dark theme tokens', () => {
  const root = process.cwd();
  const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  const notifToastSrc = fs.readFileSync(path.join(root, 'src/components/notification/NotificationToast.tsx'), 'utf8');

  // FloatingLoadingIndicator (.mj-itoast) reduced from 560px / --e:96px to <=336px / --e:46px (40px on mobile)
  assert.match(css, /\.mj-itoast\s*\{[\s\S]*?--e:\s*46px;[\s\S]*?width:\s*min\(336px,\s*calc\(100vw - 24px\)\);[\s\S]*?border-radius:\s*14px;/);
  assert.match(css, /@media \(max-width: 480px\)[\s\S]*?\.mj-itoast\s*\{[\s\S]*?--e:\s*40px;[\s\S]*?width:\s*min\(304px,\s*calc\(100vw - 20px\)\);/);
  assert.match(css, /\.mj-itoast\.compact \.mj-it-disc\s*\{[\s\S]*?background:\s*var\(--mj-it-disc\);/);

  // GlobalRefreshAnimation compact banner shrunk from 520px to <=336px
  assert.match(css, /\.mj-global-refresh\.banner \.mj-r-card\s*\{[\s\S]*?width:\s*min\(336px,\s*calc\(100vw - 24px\)\);[\s\S]*?border-radius:\s*14px;/);

  // NotificationToast loading type uses compact RocketLoadingToast pill & tighter sizing without changing non-loading toasts
  assert.match(notifToastSrc, /icon:\s*<RocketLoadingToast size="pill" \/>/);
  assert.match(notifToastSrc, /const isLoadingToast = category === 'loading';/);
  assert.match(notifToastSrc, /mj-ios-toast-loading/);
});




