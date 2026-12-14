import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppMainRouteSwitch } from '../src/App';
import { AppContext } from '../src/context/AppContext';
import { AnimationProvider } from '../src/context/AnimationContext';
import { ToastProvider } from '../src/context/ToastContext';
import { QuotaSettingsView } from '../src/components/workforce/QuotaSettingsView';

const assetLoaderSource = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'leaflet') {
    return { url: 'virtual:leaflet', shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
export async function load(url, context, nextLoad) {
  if (url === 'virtual:leaflet') {
    return {
      format: 'module',
      shortCircuit: true,
      source: 'const noop = () => ({ addTo: () => ({}) }); export default { icon: noop, map: noop, tileLayer: noop, marker: noop };'
    };
  }
  if (/\\.(jpg|jpeg|png|webp|gif|svg|css)(\\?.*)?$/i.test(url)) {
    return { format: 'module', shortCircuit: true, source: 'export default "";' };
  }
  return nextLoad(url, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(assetLoaderSource).toString('base64')}`);

const ROOT = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function createMockAppContextValue(role: 'super_admin' | 'leader' | 'dispatch' | 'installer') {
  return {
    currentUser: {
      id: `usr_${role}_1`,
      name: `${role} Test`,
      username: `${role}_test`,
      role,
      contractor: role === 'leader' ? 'PT Mitra Test' : undefined,
      contractorId: role === 'leader' ? 'ctr_1' : undefined,
      area: role === 'leader' ? 'Jakarta Selatan' : undefined,
      active: true
    },
    tickets: [],
    users: [
      {
        id: 'inst_1',
        name: 'Teknisi Satu',
        username: 'teknisi_1',
        role: 'installer',
        contractor: 'PT Mitra Test',
        contractorId: 'ctr_1',
        area: 'Jakarta Selatan',
        active: true
      }
    ],
    contractors: [{ id: 'ctr_1', name: 'PT Mitra Test', coverageAreas: ['Jakarta Selatan'] }],
    contractorsList: ['PT Mitra Test'],
    coverageAreas: [{ id: 'area_1', name: 'Jakarta Selatan' }],
    areasList: ['Jakarta Selatan'],
    todayWIB: '2026-12-14',
    toast: {
      success: () => {},
      error: () => {},
      warning: () => {},
      info: () => {}
    },
    refreshActiveTickets: async () => {},
    refreshDatabaseData: async () => {},
    registerInstallerAccount: async () => ({
      success: role === 'leader',
      error: role === 'leader' ? undefined : 'Forbidden'
    })
  } as any;
}

function renderRouteForRole(role: string, activeTab: string, leaderSubTab: 'wo_assignment' | 'reassign_wo' = 'wo_assignment') {
  let renderedMarker = '';
  const html = renderToStaticMarkup(
    React.createElement(
      ToastProvider,
      null,
      React.createElement(AppMainRouteSwitch, {
        activeTab,
        currentUser: { role },
        hasPermission: () => false,
        navigateTo: () => {},
        setActiveTab: () => {},
        leaderSubTab,
        tickets: [],
        dataDeletionNavContext: null,
        myProfileSubTab: 'akun',
        setMyProfileSubTab: () => {},
        isMobileView: false,
        currentSidebarState: 'open',
        handleOpenTicketDetail: () => {},
        handleOpenWhatsAppModal: () => {},
        renderLeaderPortalOverride: ({ activeLeaderTab }) => {
          renderedMarker = `leader_portal:${activeLeaderTab}`;
          return React.createElement(
            'div',
            { 'data-testid': `leader-portal-${activeLeaderTab}` },
            `LeaderPortal (${activeLeaderTab})`
          );
        },
        renderQuotaSettingsOverride: () => {
          renderedMarker = 'quota_settings';
          return React.createElement(
            'div',
            { 'data-testid': 'standalone-quota-settings' },
            'QuotaSettingsView'
          );
        },
        renderManagementInstallerOverride: () => {
          renderedMarker = 'installer_mgmt';
          return React.createElement(
            'div',
            { 'data-testid': 'standalone-management-installer' },
            'ManagementInstallerView'
          );
        },
        renderProgressDashboardOverride: () => {
          renderedMarker = 'progress_dashboard';
          return React.createElement(
            'div',
            { 'data-testid': 'standalone-progress-dashboard' },
            'LeaderProgressDashboardView'
          );
        },
        renderContractorRecapOverride: () => {
          renderedMarker = 'contractor_recap';
          return React.createElement(
            'div',
            { 'data-testid': 'standalone-contractor-recap' },
            'ContractorAreaRecapView'
          );
        }
      })
    )
  );
  return { html, renderedMarker };
}

test('Commit 2 QuotaSettingsView preserves identical super_admin write vs leader read-only permissions', () => {
  const quotaSrc = readSrc('src/components/workforce/QuotaSettingsView.tsx');

  // Role-safe backend calls: Superadmin uses quota-config, Leader uses read-only technician-capacity
  assert.match(quotaSrc, /resolveLeaderQuotaAccess/);
  assert.match(quotaSrc, /isSuperAdminRole\s*\?\s*fetchLeaderQuotaConfig\(contractorScope\)\s*:\s*fetchLeaderTechnicianCapacity\(\)/);
  assert.match(quotaSrc, /saveQuotaSettings[\s\S]*?if\s*\(!isSuperAdminRole\)/);
  assert.match(quotaSrc, /saveLeaderQuotaConfig\(next\)/);
  assert.match(quotaSrc, /supabaseDb\.subscribeToChanges/);
  assert.doesNotMatch(quotaSrc, /fetchLeaderTechnicianCapacity\(\s*currentUser\?\.contractor/);

  // Leader read-only section strictly precedes Superadmin editable section and contains no edit controls
  const roIdx = quotaSrc.indexOf('data-testid="leader-quota-readonly-view"');
  const saIdx = quotaSrc.indexOf('{isSuperAdminRole && (');
  assert.ok(roIdx > 0 && saIdx > roIdx);
  const roSlice = quotaSrc.slice(roIdx, saIdx);
  assert.doesNotMatch(roSlice, /<select/);
  assert.doesNotMatch(roSlice, /<input/);
  assert.doesNotMatch(roSlice, /saveQuotaSettings/);
  assert.doesNotMatch(roSlice, /setIsDailyLimitModalOpen/);

  // Superadmin section preserves contractor select, default limit input, strict limit toggle, and DailyLimitSettingsModal
  const saSlice = quotaSrc.slice(saIdx);
  assert.match(saSlice, /allQuotaContractors/);
  assert.match(saSlice, /defaultMaxDailyQuota/);
  assert.match(saSlice, /enforceStrictLimit/);
  assert.match(saSlice, /Kelola Custom Limit/);
  assert.match(saSlice, /<DailyLimitSettingsModal/);
});

test('Commit 2 SSR QuotaSettingsView render: super_admin sees edit form, leader sees leader-quota-readonly-view, dispatch denied', () => {
  const renderQuotaForRole = (role: 'super_admin' | 'leader' | 'dispatch') =>
    renderToStaticMarkup(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          AppContext.Provider,
          { value: createMockAppContextValue(role) },
          React.createElement(QuotaSettingsView)
        )
      )
    );

  // 1. super_admin sees editable quota form and NOT leader-quota-readonly-view
  const saHtml = renderQuotaForRole('super_admin');
  assert.ok(saHtml.includes('Manajemen Kuota Harian'));
  assert.ok(saHtml.includes('Pengaturan Kuota Harian &amp; Limit Teknisi'));
  assert.ok(saHtml.includes('Strict Limit Enforcement'));
  assert.ok(saHtml.includes('Kelola Custom Limit'));
  assert.ok(saHtml.includes('type="number"'));
  assert.ok(saHtml.includes('type="checkbox"'));
  assert.equal(saHtml.includes('leader-quota-readonly-view'), false);

  // 2. leader sees leader-quota-readonly-view without edit inputs/selects/buttons
  const leaderHtml = renderQuotaForRole('leader');
  assert.ok(leaderHtml.includes('data-testid="leader-quota-readonly-view"'));
  assert.ok(leaderHtml.includes('Mode Read-Only'));
  assert.equal(leaderHtml.includes('Kelola Custom Limit'), false);
  assert.equal(leaderHtml.includes('type="number"'), false);
  assert.equal(leaderHtml.includes('type="checkbox"'), false);
  assert.equal(leaderHtml.includes('<select'), false);

  // 3. dispatch is denied
  const dispatchHtml = renderQuotaForRole('dispatch');
  assert.ok(dispatchHtml.includes('Akses Ditolak: Pengaturan Kuota WO Teknisi'));
  assert.equal(dispatchHtml.includes('leader-quota-readonly-view'), false);
  assert.equal(dispatchHtml.includes('Kelola Custom Limit'), false);
  assert.equal(dispatchHtml.includes('type="number"'), false);
});

test('Commit 2 LeaderPortal removes duplicate sub-tabs while keeping Assign WO & Reassign WO intact', () => {
  const leaderSrc = readSrc('src/components/portals/LeaderPortal.tsx');

  // LeaderPortalTab strictly narrowed to operational assignment tabs
  assert.match(leaderSrc, /export type LeaderPortalTab = 'wo_assignment' \| 'reassign_wo';/);

  // Duplicate sub-views removed from LeaderPortal
  assert.doesNotMatch(leaderSrc, /StitchLeaderCommandHub/);
  assert.doesNotMatch(leaderSrc, /LeaderProgressDashboardView/);
  assert.doesNotMatch(leaderSrc, /ContractorAreaRecapView/);
  assert.doesNotMatch(leaderSrc, /LeaderTechnicianManagementView/);
  assert.doesNotMatch(leaderSrc, /data-testid="leader-quota-readonly-view"/);

  // Operational tabs + live quota bar + DailyLimitSettingsModal for super_admin remain intact
  assert.match(leaderSrc, /id:\s*'wo_assignment'/);
  assert.match(leaderSrc, /id:\s*'reassign_wo'/);
  assert.match(leaderSrc, /<LeaderAssignMatrixPanel/);
  assert.match(leaderSrc, /<LeaderQuotaSidebar/);
  assert.match(leaderSrc, /<LeaderReassignView/);
  assert.match(leaderSrc, /<DailyLimitSettingsModal/);
  assert.match(leaderSrc, /onNavigate\?\.\('installer_mgmt'\)/);
  assert.match(leaderSrc, /onNavigate\('progress_dashboard'\)/);
});

test('Commit 2 ManagementInstallerView integrates Tim Teknisi sub-tab and hides registration UI for super_admin while preserving leader registration', async () => {
  const { ManagementInstallerView } = await import('../src/components/users/ManagementInstallerView');
  const { LeaderTechnicianManagementView } = await import('../src/components/portals/LeaderTechnicianManagementView');
  const mgmtSrc = readSrc('src/components/users/ManagementInstallerView.tsx');

  assert.match(mgmtSrc, /useState<'data' \| 'roster' \| 'attendance'>\('data'\)/);
  assert.match(mgmtSrc, /Data Installer/);
  assert.match(mgmtSrc, /Absensi Installer/);
  assert.match(mgmtSrc, /Tim Teknisi/);
  assert.match(mgmtSrc, /<LeaderTechnicianManagementView[\s\S]*?canRegisterInstaller=\{isLeader\}/);
  assert.match(mgmtSrc, /<InstallerDetailModal/);
  assert.match(mgmtSrc, /resolveLeaderQuotaAccess/);
  assert.match(mgmtSrc, /fetchLeaderQuotaConfig/);
  assert.match(mgmtSrc, /fetchLeaderTechnicianCapacity\(\)/);
  assert.match(mgmtSrc, /registerInstallerAccount/);
  assert.match(mgmtSrc, /onNavigate\?\.\('wo_assignment'\)/);

  // SSR render of ManagementInstallerView: super_admin does NOT see "+ Daftarkan Installer"; leader DOES
  const renderMgmt = (role: 'super_admin' | 'leader') =>
    renderToStaticMarkup(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          AnimationProvider,
          null,
          React.createElement(
            AppContext.Provider,
            { value: createMockAppContextValue(role) },
            React.createElement(ManagementInstallerView)
          )
        )
      )
    );

  const saMgmtHtml = renderMgmt('super_admin');
  assert.equal(saMgmtHtml.includes('Daftarkan Installer'), false);
  assert.equal(saMgmtHtml.includes('Edit Data Installer'), false);
  assert.equal(saMgmtHtml.includes('Nonaktifkan Akun'), false);
  assert.equal(saMgmtHtml.includes('Reset Password &amp; Token 1x'), false);
  assert.ok(saMgmtHtml.includes('Mode lihat-saja (Read-Only)'));
  assert.ok(saMgmtHtml.includes('SUPERADMIN GOVERNANCE VIEW'));

  const leaderMgmtHtml = renderMgmt('leader');
  assert.ok(leaderMgmtHtml.includes('Daftarkan Installer'));
  assert.ok(leaderMgmtHtml.includes('LEADER FIELD AUTHORITY'));

  // SSR render of Tim Teknisi (LeaderTechnicianManagementView) with ManagementInstallerView's props:
  // super_admin passes canRegisterInstaller=false -> "+ Tambah Teknisi" is hidden; leader passes true -> visible
  const renderRoster = (canRegisterInstaller: boolean) =>
    renderToStaticMarkup(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(LeaderTechnicianManagementView, {
          displayContractor: 'PT Mitra Test',
          displayArea: 'Jakarta Selatan',
          clusterOptions: [],
          technicians: [],
          todayTickets: [],
          allContractorTickets: [],
          isLeaderRole: true,
          canRegisterInstaller,
          onRefresh: () => {},
          onSelectTechnicianDetail: () => {},
          onAssignWorkOrderToTechnician: () => {},
          onSelectTicket: () => {},
          onRegisterInstaller: async () => ({ success: canRegisterInstaller })
        })
      )
    );

  assert.equal(renderRoster(false).includes('+ Tambah Teknisi'), false);
  assert.ok(renderRoster(true).includes('+ Tambah Teknisi'));
});

test('Commit 2 SSR AppMainRouteSwitch preserves all legacy route aliases and role permissions', () => {
  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /case 'quota_settings':[\s\S]*?return <QuotaSettingsView \/>/);
  assert.match(appSrc, /case 'installer_mgmt':[\s\S]*?<ManagementInstallerView/);

  // quota_settings renders standalone QuotaSettingsView for super_admin & leader, denies dispatch
  const saQuota = renderRouteForRole('super_admin', 'quota_settings');
  assert.equal(saQuota.renderedMarker, 'quota_settings');
  const leaderQuota = renderRouteForRole('leader', 'quota_settings');
  assert.equal(leaderQuota.renderedMarker, 'quota_settings');
  const dispatchQuota = renderRouteForRole('dispatch', 'quota_settings');
  assert.equal(dispatchQuota.renderedMarker, '');
  assert.match(dispatchQuota.html, /Akses Ditolak: Pengaturan Kuota WO Teknisi/);

  // Legacy leader_portal alias + canonical wo_assignment & reassign_wo routes render LeaderPortal
  const leaderPortalAssign = renderRouteForRole('leader', 'leader_portal', 'wo_assignment');
  assert.equal(leaderPortalAssign.renderedMarker, 'leader_portal:wo_assignment');
  const leaderPortalReassign = renderRouteForRole('leader', 'leader_portal', 'reassign_wo');
  assert.equal(leaderPortalReassign.renderedMarker, 'leader_portal:reassign_wo');
  const woAssign = renderRouteForRole('leader', 'wo_assignment');
  assert.equal(woAssign.renderedMarker, 'leader_portal:wo_assignment');
  const reassignWo = renderRouteForRole('leader', 'reassign_wo');
  assert.equal(reassignWo.renderedMarker, 'leader_portal:reassign_wo');

  // Split targets remain accessible at their canonical routes + legacy recap aliases
  assert.equal(renderRouteForRole('leader', 'installer_mgmt').renderedMarker, 'installer_mgmt');
  assert.equal(renderRouteForRole('super_admin', 'installer_mgmt').renderedMarker, 'installer_mgmt');
  assert.equal(renderRouteForRole('leader', 'progress_dashboard').renderedMarker, 'progress_dashboard');
  assert.equal(renderRouteForRole('leader', 'contractor_recap').renderedMarker, 'contractor_recap');
  assert.equal(renderRouteForRole('leader', 'rekap_laporan').renderedMarker, 'contractor_recap');
  assert.equal(renderRouteForRole('super_admin', 'report_installer').renderedMarker, 'contractor_recap');
  assert.equal(renderRouteForRole('dispatch', 'report_installer').renderedMarker, 'contractor_recap');
  assert.equal(renderRouteForRole('leader', 'report_installer').renderedMarker, 'contractor_recap');
});
