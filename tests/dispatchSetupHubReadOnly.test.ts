import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SetupHubView, type SetupTabKey } from '../src/components/setup/SetupHubView.tsx';
import { DEFAULT_NAVIGATION_DOC, DEFAULT_UI_CONFIG } from '../src/constants/defaultConfig.ts';
import { DEFAULT_ROLE_PERMISSIONS, type Permission } from '../src/services/authService.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';
import { evaluateRouteAccess } from '../src/utils/routeAccessGuard.tsx';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { AnimationProvider } from '../src/context/AnimationContext.tsx';
import { MoraJawsSoundProvider } from '../src/context/SoundContext.tsx';
import type { User, UserRole } from '../src/types/index.ts';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockUser(role: UserRole): User {
  return {
    id: `usr_${role}_setuphub`,
    name: `Mock ${role}`,
    username: `mock_${role}`,
    role,
    active: true
  };
}

function renderSetupHubForRole(
  role: UserRole,
  initialTab: SetupTabKey,
  perms: Permission[] = DEFAULT_ROLE_PERMISSIONS[role] || []
): string {
  const permSet = new Set<string>(perms);
  const user = createMockUser(role);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [{ id: 'ctr_fm_01', name: 'PT Fiberindo Mitra' }],
    contractorsList: [{ id: 'ctr_fm_01', name: 'PT Fiberindo Mitra' }],
    coverageAreas: [{ id: 'area_1', name: 'Jakarta Selatan' }],
    areasList: [{ id: 'area_1', name: 'Jakarta Selatan' }],
    headerMappings: [],
    rootCauseCategories: [
      { id: 'rc_1', category: 'Kendala Pelanggan', isActive: true, items: ['Rumah Kosong'] }
    ],
    hierarchicalStatuses: [
      {
        id: 'st_1',
        name: 'Pending Technical',
        code: 'PENDING_TECHNICAL',
        color: '#F59E0B',
        order: 1,
        active: true,
        reasons: [
          {
            id: 'rs_1',
            name: 'Tiang Penuh',
            code: 'FAT_FULL',
            order: 1,
            active: true
          }
        ]
      }
    ],
    tickets: [],
    scopedTickets: [],
    templates: [
      {
        id: 'tpl_1',
        name: 'Konfirmasi IKR',
        description: 'Konfirmasi jadwal teknisi',
        category: 'Konfirmasi',
        messageBody: 'Halo {{customerName}}, WO {{woNumber}} terjadwal.',
        availableVariables: ['customerName', 'woNumber'],
        isDefault: true,
        active: true,
        editableByRole: ['super_admin', 'dispatch'],
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
        createdBy: 'System',
        updatedBy: 'System'
      },
      {
        id: 'tpl_2',
        name: 'Followup Jadwal Ulang',
        description: 'Followup penjadwalan ulang',
        category: 'Reschedule',
        messageBody: 'Halo {{customerName}}, mohon konfirmasi jadwal ulang {{woNumber}}.',
        availableVariables: ['customerName', 'woNumber'],
        isDefault: false,
        active: true,
        editableByRole: ['super_admin', 'dispatch'],
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
        createdBy: 'System',
        updatedBy: 'System'
      }
    ],
    waTemplates: [],
    workflowRules: [
      {
        id: 'wf_1',
        name: 'Auto Escalate Overdue > 2 Hari',
        trigger: 'schedule_daily',
        description: 'Menandai eskalasi otomatis untuk WO melewati SLA.',
        enabled: true,
        executionCount: 12,
        lastExecutedAt: '2026-12-14T00:00:00.000Z'
      }
    ],
    overdueTickets: [],
    ticketMessages: [],
    staffLeaveRequests: [],
    overdueSummary: {
      totalOverdue: 0,
      criticalCount: 0,
      highCount: 0,
      warningCount: 0,
      overdueTickets: []
    },
    todayWIB: '2026-12-14',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: Permission) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, [role]: perms },
    totalLiveChatUnreadCount: 0,
    ticketMyRepublicCount: 0,
    databaseStatus: 'connected',
    syncStatus: 'idle',
    globalSyncStatus: { state: 'connected', label: 'Live SSE', detailLabel: 'Realtime active' },
    lastSyncTime: '2026-12-14T01:00:00.000Z',
    refreshDatabaseData: async () => {},
    googleSheetsConfig: {
      spreadsheetId: 'sheet_demo',
      sheetName: 'Work_Orders',
      lastSyncStatus: 'Connected'
    },
    updateGoogleSheetsConfig: async () => {},
    notifications: [],
    unreadAlertsCount: 0,
    auditLogs: [],
    loginLogs: [],
    staffAttendanceRecords: [],
    toggleWorkflowRule: async () => ({ success: true }),
    saveHierarchicalDroplistsDirect: async () => ({ success: true }),
    addHierarchicalStatus: async () => ({ success: true }),
    updateHierarchicalStatus: async () => ({ success: true }),
    deleteHierarchicalStatus: async () => ({ success: true }),
    addHierarchicalReason: async () => ({ success: true }),
    updateHierarchicalReason: async () => ({ success: true }),
    deleteHierarchicalReason: async () => ({ success: true }),
    moveHierarchicalReason: async () => ({ success: true }),
    reconcileDroplistsNow: async () => {}
  };

  const mockUiConfigValue: any = {
    isMobileView: false,
    config: DEFAULT_UI_CONFIG,
    setSidebarState: () => {},
    displayMode: 'desktop',
    canSwitchDisplayMode: false,
    setDisplayMode: () => {},
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings,
    lastCloudSyncTime: '2026-12-14T01:00:00.000Z'
  };

  return renderToStaticMarkup(
    React.createElement(
      ToastProvider,
      null,
      React.createElement(
        AnimationProvider,
        null,
        React.createElement(
          MoraJawsSoundProvider,
          null,
          React.createElement(
            OfflineSyncProvider,
            null,
            React.createElement(
              UIConfigContext.Provider,
              { value: mockUiConfigValue },
              React.createElement(
                AppContext.Provider,
                { value: mockAppValue },
                React.createElement(SetupHubView, { initialTab })
              )
            )
          )
        )
      )
    )
  );
}

test('DEC-04 SSR: SetupHubView tab droplists renders strictly read-only for dispatch and editable for super_admin', () => {
  const dispatchHtml = renderSetupHubForRole('dispatch', 'droplists');
  assert.ok(dispatchHtml.includes('Mode Baca (Read-Only):'));
  assert.ok(
    dispatchHtml.includes('hanya dapat dilakukan oleh <strong>Super Admin</strong>'),
    'Droplists read-only notice must render for dispatch'
  );
  assert.match(
    dispatchHtml,
    /<button[^>]*disabled=""[^>]*>[\s\S]*?Rekonsiliasi Data[\s\S]*?<\/button>/,
    'Rekonsiliasi Data button must be disabled for dispatch'
  );
  assert.match(
    dispatchHtml,
    /<button[^>]*disabled=""[^>]*>[\s\S]*?\+ Tambah Status WO \(Level 1\)[\s\S]*?<\/button>/,
    '+ Tambah Status WO button must be disabled for dispatch'
  );

  const saHtml = renderSetupHubForRole('super_admin', 'droplists');
  assert.equal(saHtml.includes('Mode Baca (Read-Only):'), false);
  assert.doesNotMatch(
    saHtml,
    /<button[^>]*disabled=""[^>]*>[\s\S]*?\+ Tambah Status WO \(Level 1\)[\s\S]*?<\/button>/,
    '+ Tambah Status WO button must be enabled for super_admin'
  );
});

test('DEC-04 SSR: SetupHubView tab workflows renders strictly read-only for dispatch and interactive for super_admin', () => {
  const dispatchHtml = renderSetupHubForRole('dispatch', 'workflows');
  assert.ok(dispatchHtml.includes('Mode Baca Saja:'));
  assert.ok(
    dispatchHtml.includes('Hanya Super Admin yang dapat mengaktifkan atau menonaktifkan Workflow Rules global.')
  );
  assert.match(
    dispatchHtml,
    /<button[^>]*disabled=""[^>]*>[\s\S]*?ACTIVE[\s\S]*?<\/button>/,
    'Workflow rule toggle button must be disabled for dispatch'
  );

  const saHtml = renderSetupHubForRole('super_admin', 'workflows');
  assert.equal(saHtml.includes('Mode Baca Saja:'), false);
  assert.doesNotMatch(
    saHtml,
    /<button[^>]*disabled=""[^>]*>[\s\S]*?ACTIVE[\s\S]*?<\/button>/,
    'Workflow rule toggle button must be enabled for super_admin'
  );
});

test('DEC-04 SSR & scope guard: SetupHubView tab sound is local-device only for dispatch and hides super_admin-only controls/tabs', () => {
  const dispatchSoundHtml = renderSetupHubForRole('dispatch', 'sound');
  assert.ok(dispatchSoundHtml.includes('Mengikuti Standar Audio Global'));
  assert.ok(
    dispatchSoundHtml.includes('tanpa mengubah default global Super Admin'),
    'Sound settings must inform dispatch that changes do not alter global Super Admin defaults'
  );
  assert.equal(
    dispatchSoundHtml.includes('Email Notification Center'),
    false,
    'Email Notification Center shortcut must be hidden for dispatch'
  );

  // Verify SoundContext never hits global DB endpoint for non-super_admin
  const soundCtxSrc = readSrc('src/context/SoundContext.tsx');
  assert.match(
    soundCtxSrc,
    /if\s*\(!token\s*\|\|\s*role\s*!==\s*'super_admin'\)\s*\{[\s\S]*?writePersonalOverrides\(userId,\s*next\);[\s\S]*?return\s*\{\s*success:\s*true\s*\};/,
    'SoundContext must keep non-super_admin updates strictly local per device'
  );

  // Super Admin-only tabs must stay omitted/blocked for dispatch even if passed as initialTab
  for (const forbiddenTab of ['app_config', 'nav_config', 'email_notifications', 'contractors', 'roles'] as SetupTabKey[]) {
    const html = renderSetupHubForRole('dispatch', forbiddenTab);
    assert.equal(html.includes('Hak Akses:'), true);
    assert.equal(html.includes('Identitas white-label'), false, `Tab ${forbiddenTab} must be hidden for dispatch`);
    assert.equal(html.includes('Menu Navigasi'), false, `nav_config must be hidden for dispatch`);
    assert.equal(html.includes('Email Notification'), false, `email_notifications must be hidden for dispatch`);
    assert.equal(html.includes('Master Kontraktor'), false, `contractors must be hidden for dispatch`);
    assert.equal(html.includes('Role &amp; Permission'), false, `roles must be hidden for dispatch`);
  }

  // WhatsApp template delete button remains hidden for dispatch while super_admin sees it
  const dispatchWaHtml = renderSetupHubForRole('dispatch', 'whatsapp');
  assert.equal(dispatchWaHtml.includes('title="Hapus Template"'), false);

  const saWaHtml = renderSetupHubForRole('super_admin', 'whatsapp');
  assert.equal(saWaHtml.includes('title="Hapus Template"'), true);

  // Direct route guard check for setup droplists/workflows/sound & super_admin tabs
  const dispNoExtra = (p: Permission) => (DEFAULT_ROLE_PERMISSIONS.dispatch || []).includes(p);
  assert.equal(evaluateRouteAccess('droplist_management', 'dispatch', dispNoExtra).allowed, true);
  assert.equal(evaluateRouteAccess('workflows', 'dispatch', dispNoExtra).allowed, true);
  assert.equal(evaluateRouteAccess('sound_settings', 'dispatch', dispNoExtra).allowed, true);
  assert.equal(evaluateRouteAccess('nav_config', 'dispatch', dispNoExtra).allowed, false);
  assert.equal(evaluateRouteAccess('email_notifications', 'dispatch', dispNoExtra).allowed, false);
  assert.equal(evaluateRouteAccess('management_role', 'dispatch', dispNoExtra).allowed, false);
});
