import React, { useState, useMemo, useEffect, useRef, Suspense } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { UIConfigProvider, useUIConfig } from './context/UIConfigContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { AnimationProvider, useAnimation } from './context/AnimationContext';
import { OfflineSyncProvider } from './context/OfflineSyncContext';
import { MoraJawsSoundProvider, useMoraJawsSound } from './context/SoundContext';
import { ConfigConflictModal } from './components/common/ConfigConflictModal';
import { LoadingSkeleton } from './components/common/LoadingSkeleton';

import { Header } from './components/layout/Header';
import { Sidebar, dispatchSidebarFocusSearchEvent } from './components/layout/Sidebar';
import { AndroidBottomNav } from './components/layout/AndroidBottomNav';
import { LeaderBottomNav, LeaderTabType } from './components/layout/LeaderBottomNav';
import { InstallerBottomNav } from './components/layout/InstallerBottomNav';

import { InstallerGpsSyncWidget } from './components/maps/InstallerGpsSyncWidget';
import { InstallerGpsFailureDialog } from './components/maps/InstallerGpsFailureDialog';

import { StaffLoginPortal } from './components/auth/StaffLoginPortal';
import { ForcePasswordChangeModal } from './components/auth/ForcePasswordChangeModal';
import { ChangePasswordModal } from './components/auth/ChangePasswordModal';
import { SessionManagementModal } from './components/settings/SessionManagementModal';
import { OfflineBanner } from './components/offline/OfflineBanner';

import { Ticket } from './types';
import { Menu } from 'lucide-react';
import { MoraJawsErrorBoundary } from './components/common/MoraJawsErrorBoundary';
import { LazyModuleErrorBoundary } from './components/common/LazyModuleErrorBoundary';
import { lazyWithChunkRetry } from './utils/lazyChunkRecovery';
import {
  isTicketVisibleToInstallerToday,
  classifyInstallerStatus,
  type StatusFilterCategory
} from './services/woLifecycleService';
import { ThemeBrandBackground } from './components/common/MoraRepublicBrandVisuals';
import { safeLocalStorageGet, safeLocalStorageSet } from './utils/safeStorage';
import { useBottomNavVisibility } from './hooks/useModalLayer';
import type { DeletionNavContext } from './services/deletionManagementService';
import { canAccessVerificationDesk, type Permission } from './services/authService';
import {
  evaluateRouteAccess,
  GuardedHubRoute,
  RestrictedAccessView
} from './utils/routeAccessGuard';
import {
  clearLoginNavigationState,
  resolvePostLoginLandingTab,
  resolveSessionTabOnMount
} from './utils/loginLanding';
import { countLeaderUnsignWorkOrders } from './services/assignmentClientHelpers';
import { StaffAttendanceDialog } from './components/attendance/StaffAttendanceDialog';
import {
  LeaveRestrictedBanner,
  LeaveVerificationErrorView
} from './components/leave/LeaveRestrictedView';
import type { StaffAttendanceTodayResponse } from './types/attendance';
import type { ActiveLeaveAccessInfo, MyProfileSubTab } from './types/staffLeave';
import { fetchTodayAttendance } from './services/staffAttendanceService';
import { useStaffPresenceHeartbeat } from './hooks/useStaffPresenceHeartbeat';

const DashboardOverview = lazyWithChunkRetry(
  () => import('./components/dashboard/DashboardOverview').then(m => ({ default: m.DashboardOverview })),
  'DashboardOverview'
);
const DispatchVerificationDesk = lazyWithChunkRetry(
  () => import('./components/dashboard/DispatchVerificationDesk').then(m => ({ default: m.DispatchVerificationDesk })),
  'DispatchVerificationDesk'
);
const TicketsTable = lazyWithChunkRetry(
  () => import('./components/tickets/TicketsTable').then(m => ({ default: m.TicketsTable })),
  'TicketsTable'
);
const OverdueWorkOrdersView = lazyWithChunkRetry(
  () => import('./components/tickets/OverdueWorkOrdersView').then(m => ({ default: m.OverdueWorkOrdersView })),
  'OverdueWorkOrdersView'
);
const FormSamedayView = lazyWithChunkRetry(
  () => import('./components/sameday/FormSamedayView').then(m => ({ default: m.FormSamedayView })),
  'FormSamedayView'
);
const LeaderPortal = lazyWithChunkRetry(
  () => import('./components/portals/LeaderPortal').then(m => ({ default: m.LeaderPortal })),
  'LeaderPortal'
);
const LeaderProgressDashboardView = lazyWithChunkRetry(
  () => import('./components/portals/LeaderProgressDashboardView').then(m => ({ default: m.LeaderProgressDashboardView })),
  'LeaderProgressDashboardView'
);
const InstallerPortal = lazyWithChunkRetry(
  () => import('./components/portals/InstallerPortal').then(m => ({ default: m.InstallerPortal })),
  'InstallerPortal'
);
const InstallerDashboardView = lazyWithChunkRetry(
  () => import('./components/portals/InstallerDashboardView').then(m => ({ default: m.InstallerDashboardView })),
  'InstallerDashboardView'
);
const InstallerWhatsAppCenter = lazyWithChunkRetry(
  () => import('./components/whatsapp/InstallerWhatsAppCenter').then(m => ({ default: m.InstallerWhatsAppCenter })),
  'InstallerWhatsAppCenter'
);
const ManagementDataPortal = lazyWithChunkRetry(
  () => import('./components/portals/ManagementDataPortal').then(m => ({ default: m.ManagementDataPortal })),
  'ManagementDataPortal'
);
const TicketDetailModal = lazyWithChunkRetry(
  () => import('./components/tickets/TicketDetailModal').then(m => ({ default: m.TicketDetailModal })),
  'TicketDetailModal'
);
const WhatsAppSendModal = lazyWithChunkRetry(
  () => import('./components/whatsapp/WhatsAppSendModal').then(m => ({ default: m.WhatsAppSendModal })),
  'WhatsAppSendModal'
);

const SetupHubView = lazyWithChunkRetry(
  () => import('./components/setup/SetupHubView').then(m => ({ default: m.SetupHubView })),
  'SetupHubView'
);
const ReportDataWOView = lazyWithChunkRetry(
  () => import('./components/reports/ReportDataWOView').then(m => ({ default: m.ReportDataWOView })),
  'ReportDataWOView'
);
const HistoryProgressReportView = lazyWithChunkRetry(
  () => import('./components/reports/HistoryProgressReportView').then(m => ({ default: m.HistoryProgressReportView })),
  'HistoryProgressReportView'
);
const LoginLogView = lazyWithChunkRetry(
  () => import('./components/audit/LoginLogView').then(m => ({ default: m.LoginLogView })),
  'LoginLogView'
);
const AuditLogViewer = lazyWithChunkRetry(
  () => import('./components/audit/AuditLogViewer').then(m => ({ default: m.AuditLogViewer })),
  'AuditLogViewer'
);
const ContractorAreaRecapView = lazyWithChunkRetry(
  () => import('./components/reports/ContractorAreaRecapView').then(m => ({ default: m.ContractorAreaRecapView })),
  'ContractorAreaRecapView'
);
const LocationBasecampView = lazyWithChunkRetry(
  () => import('./components/contractors/LocationBasecampView').then(m => ({ default: m.LocationBasecampView })),
  'LocationBasecampView'
);
const SlaTelemetryDashboardView = lazyWithChunkRetry(
  () => import('./components/sla/SlaTelemetryDashboardView').then(m => ({ default: m.SlaTelemetryDashboardView })),
  'SlaTelemetryDashboardView'
);
const ContactCentreView = lazyWithChunkRetry(
  () => import('./components/contact/ContactCentreView').then(m => ({ default: m.ContactCentreView })),
  'ContactCentreView'
);
const DataSyncHubView = lazyWithChunkRetry(
  () => import('./components/database/DataSyncHubView').then(m => ({ default: m.DataSyncHubView })),
  'DataSyncHubView'
);
const DatabaseManagementView = lazyWithChunkRetry(
  () => import('./components/database/DatabaseManagementView').then(m => ({ default: m.DatabaseManagementView })),
  'DatabaseManagementView'
);
const TextToTableImporter = lazyWithChunkRetry(
  () => import('./components/textToTable/TextToTableImporter').then(m => ({ default: m.TextToTableImporter })),
  'TextToTableImporter'
);
const MonitoringMapsView = lazyWithChunkRetry(
  () => import('./components/maps/MonitoringMapsView').then(m => ({ default: m.MonitoringMapsView })),
  'MonitoringMapsView'
);
const ManagementInstallerView = lazyWithChunkRetry(
  () => import('./components/users/ManagementInstallerView').then(m => ({ default: m.ManagementInstallerView })),
  'ManagementInstallerView'
);
const QuotaSettingsView = lazyWithChunkRetry(
  () => import('./components/workforce/QuotaSettingsView').then(m => ({ default: m.QuotaSettingsView })),
  'QuotaSettingsView'
);
const StaffAttendanceMonitoringView = lazyWithChunkRetry(
  () =>
    import('./components/attendance/StaffAttendanceMonitoringView').then(m => ({
      default: m.StaffAttendanceMonitoringView
    })),
  'StaffAttendanceMonitoringView'
);
const MyProfileView = lazyWithChunkRetry(
  () => import('./components/profile/MyProfileView').then(m => ({ default: m.MyProfileView })),
  'MyProfileView'
);
const StaffLeaveScheduleView = lazyWithChunkRetry(
  () =>
    import('./components/leave/StaffLeaveScheduleView').then(m => ({
      default: m.StaffLeaveScheduleView
    })),
  'StaffLeaveScheduleView'
);

interface AccessDeniedRedirectViewProps {
  title: string;
  description: React.ReactNode;
  redirectTarget: string;
  onRedirect: (target: string) => void;
  delayMs?: number;
}

export const AccessDeniedRedirectView: React.FC<AccessDeniedRedirectViewProps> = ({
  title,
  description,
  redirectTarget,
  onRedirect,
  delayMs = 1200
}) => {
  const onRedirectRef = useRef(onRedirect);
  onRedirectRef.current = onRedirect;

  useEffect(() => {
    if (delayMs <= 0) return;
    const timer = window.setTimeout(() => {
      onRedirectRef.current(redirectTarget);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [redirectTarget, delayMs]);

  return (
    <div className="p-8 text-center bg-white dark:bg-[#1E1238] rounded-2xl border-2 border-rose-300 dark:border-[#BA1A1A]/60 shadow-md max-w-lg mx-auto my-12 space-y-3">
      <div className="w-12 h-12 bg-rose-100 dark:bg-[#480123]/80 text-rose-600 dark:text-[#FFDAD6] rounded-full flex items-center justify-center mx-auto font-bold text-lg">
        ✕
      </div>
      <h3 className="font-bold text-[var(--theme-text-primary)] dark:text-white text-base">{title}</h3>
      <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">{description}</p>
    </div>
  );
};

const WO_NAVIGATION_ROUTES = new Set([
  'tickets',
  'dashboard',
  'overdue_wo',
  'leader_portal',
  'wo_assignment',
  'reassign_wo',
  'progress_dashboard',
  'contractor_recap',
  'rekap_laporan',
  'sla_monitoring',
  'management_data_portal',
  'location_basecamp',
  'installer_portal',
  'installer_dashboard',
  'installer_tasks',
  'verification_desk',
  'history_progress',
  'monitoring_maps'
]);

const DASHBOARD_TABS = new Set([
  'dashboard',
  'installer_dashboard',
  'progress_dashboard'
]);

const getRoleSafeDefaultTab = (role?: string): string => {
  return resolvePostLoginLandingTab(role);
};

export interface AppMainRouteSwitchProps {
  activeTab: string;
  currentUser: { role: string };
  hasPermission: (permission: Permission) => boolean;
  navigateTo: (tab: string) => void;
  setActiveTab: (tab: string) => void;
  leaderSubTab: LeaderTabType;
  tickets: Ticket[];
  dataDeletionNavContext: DeletionNavContext | null;
  myProfileSubTab: MyProfileSubTab;
  setMyProfileSubTab: (tab: MyProfileSubTab) => void;
  isMobileView: boolean;
  currentSidebarState: string;
  liveChatInitialTicketId?: string;
  lastNonChatTab?: string;
  handleOpenTicketDetail: (
    ticket: Ticket,
    defaultTab?: 'overview' | 'report' | 'chat' | 'history'
  ) => void;
  handleOpenWhatsAppModal: (ticket: Ticket) => void;
  renderLeaderPortalOverride?: (props: {
    activeLeaderTab: 'wo_assignment' | 'reassign_wo' | LeaderTabType;
  }) => React.ReactNode;
  renderDashboardOverride?: () => React.ReactNode;
  renderQuotaSettingsOverride?: () => React.ReactNode;
  renderManagementInstallerOverride?: () => React.ReactNode;
  renderProgressDashboardOverride?: () => React.ReactNode;
  renderContractorRecapOverride?: () => React.ReactNode;
}

export const AppMainRouteSwitch: React.FC<AppMainRouteSwitchProps> = ({
  activeTab,
  currentUser,
  hasPermission,
  navigateTo,
  setActiveTab,
  leaderSubTab,
  tickets,
  dataDeletionNavContext,
  myProfileSubTab,
  setMyProfileSubTab,
  isMobileView,
  currentSidebarState,
  liveChatInitialTicketId,
  lastNonChatTab = 'dashboard',
  handleOpenTicketDetail,
  handleOpenWhatsAppModal,
  renderLeaderPortalOverride,
  renderDashboardOverride,
  renderQuotaSettingsOverride,
  renderManagementInstallerOverride,
  renderProgressDashboardOverride,
  renderContractorRecapOverride
}) => {
  switch (activeTab) {
    // Dispatch Management
    case 'dashboard': {
      const decision = evaluateRouteAccess('dashboard', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId="dashboard"
            title={decision.restrictedTitle || 'Akses Dibatasi: Dashboard'}
            description={
              decision.restrictedDescription ||
              `Dashboard tidak tersedia untuk peran Anda (${currentUser.role}).`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      if (renderDashboardOverride) {
        return <>{renderDashboardOverride()}</>;
      }
      return (
        <DashboardOverview
          onNavigate={tab => navigateTo(tab)}
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
        />
      );
    }
    case 'verification_desk': {
      const canAccessVerification = canAccessVerificationDesk(currentUser.role, hasPermission);
      if (!canAccessVerification) {
        return (
          <RestrictedAccessView
            routeId="verification_desk"
            title="Akses Dibatasi: Verifikasi"
            description={`Modul Verifikasi QC hanya tersedia untuk Super Admin dan Dispatch. Role Anda (${currentUser.role}) tidak memiliki izin.`}
            redirectTarget={getRoleSafeDefaultTab(currentUser.role)}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <DispatchVerificationDesk
          onNavigate={tab => navigateTo(tab)}
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
        />
      );
    }
    case 'monitoring_maps': {
      const canAccessMonitoringMaps =
        currentUser.role === 'super_admin' ||
        currentUser.role === 'dispatch' ||
        currentUser.role === 'leader';
      if (!canAccessMonitoringMaps) {
        return (
          <AccessDeniedRedirectView
            title="Akses Ditolak: Monitoring Maps GIS"
            description={`Modul Monitoring Maps hanya tersedia untuk Super Admin, Dispatch, dan Leader/Korlap. Role Anda (${currentUser.role}) tidak memiliki izin.`}
            redirectTarget={getRoleSafeDefaultTab(currentUser.role)}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <MonitoringMapsView
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
          onNavigate={tab => navigateTo(tab)}
        />
      );
    }
    case 'tickets':
    case 'wo_management': {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Tiket WO'}
            description={
              decision.restrictedDescription ||
              `Menu Tiket WO hanya tersedia untuk Super Admin dan Dispatch. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <TicketsTable
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
          onNavigate={tab => navigateTo(tab)}
        />
      );
    }
    case 'overdue_wo': {
      const canAccessOverdue =
        currentUser.role === 'super_admin' ||
        currentUser.role === 'dispatch' ||
        currentUser.role === 'leader';
      if (!canAccessOverdue) {
        const redirectTarget = getRoleSafeDefaultTab(currentUser.role);
        return (
          <AccessDeniedRedirectView
            title="Akses Ditolak: Overdue WO"
            description={`Menu Overdue WO hanya tersedia untuk Super Admin, Dispatch, dan Leader/Korlap. Role Anda (${currentUser.role}) tidak memiliki izin.`}
            redirectTarget={redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <OverdueWorkOrdersView
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
          onNavigate={tab => navigateTo(tab)}
        />
      );
    }
    case 'form_sameday': {
      const decision = evaluateRouteAccess('form_sameday', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId="form_sameday"
            title={decision.restrictedTitle || 'Akses Dibatasi: Form Sameday'}
            description={decision.restrictedDescription || 'Form Sameday Express eksklusif untuk peran Dispatch Ops.'}
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return <FormSamedayView />;
    }
    case 'report_data_wo': {
      const decision = evaluateRouteAccess('report_data_wo', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Report WO'}
            description={
              decision.restrictedDescription ||
              `Menu Report WO hanya tersedia untuk Super Admin dan Dispatch. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return <ReportDataWOView />;
    }
    case 'history_progress': {
      const decision = evaluateRouteAccess('history_progress', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Riwayat Progress WO'}
            description={
              decision.restrictedDescription ||
              `Menu Riwayat Progress WO hanya tersedia untuk Super Admin dan Dispatch. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <HistoryProgressReportView
          onSelectTicket={tid => {
            const found = tickets.find(t => t.id === tid);
            if (found) handleOpenTicketDetail(found, 'history');
          }}
        />
      );
    }
    case 'login_logs': {
      const decision = evaluateRouteAccess('login_logs', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId="login_logs"
            title={decision.restrictedTitle || 'Akses Dibatasi: Login Log'}
            description={
              decision.restrictedDescription ||
              `Log aktivitas login dilindungi dan hanya dapat diakses oleh Super Admin. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return <LoginLogView />;
    }
    case 'setting_droplist':
      return (
        <GuardedHubRoute
          route={activeTab}
          role={currentUser.role}
          hasPermission={hasPermission}
          onRedirect={tab => navigateTo(tab)}
          renderSetupHub={tab => <SetupHubView initialTab={tab} onNavigateTab={next => setActiveTab(next)} />}
          renderDataSyncHub={tab => <DataSyncHubView initialTab={tab} />}
        />
      );

    // Leader & Contractor Basecamp (WO CONTRACTOR)
    case 'leader_portal': {
      const decision = evaluateRouteAccess('leader_portal', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Portal Leader'}
            description={
              decision.restrictedDescription ||
              `Modul Leader Area (${decision.route}) hanya tersedia untuk Super Admin dan Leader. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      const nextLeaderTab: 'wo_assignment' | 'reassign_wo' =
        leaderSubTab === 'reassign_wo' ? 'reassign_wo' : 'wo_assignment';
      if (renderLeaderPortalOverride) {
        return <>{renderLeaderPortalOverride({ activeLeaderTab: nextLeaderTab })}</>;
      }
      return (
        <LeaderPortal
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
          onNavigate={tab => navigateTo(tab)}
          activeLeaderTab={nextLeaderTab}
          onLeaderTabChange={tab => navigateTo(tab)}
        />
      );
    }
    case 'wo_assignment': {
      const decision = evaluateRouteAccess('wo_assignment', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Portal Leader'}
            description={
              decision.restrictedDescription ||
              `Modul Leader Area (${decision.route}) hanya tersedia untuk Super Admin dan Leader. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      if (renderLeaderPortalOverride) {
        return <>{renderLeaderPortalOverride({ activeLeaderTab: 'wo_assignment' })}</>;
      }
      return (
        <LeaderPortal
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
          onNavigate={tab => navigateTo(tab)}
          activeLeaderTab="wo_assignment"
          onLeaderTabChange={tab => navigateTo(tab)}
        />
      );
    }
    case 'reassign_wo': {
      const decision = evaluateRouteAccess('reassign_wo', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Portal Leader'}
            description={
              decision.restrictedDescription ||
              `Modul Leader Area (${decision.route}) hanya tersedia untuk Super Admin dan Leader. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      if (renderLeaderPortalOverride) {
        return <>{renderLeaderPortalOverride({ activeLeaderTab: 'reassign_wo' })}</>;
      }
      return (
        <LeaderPortal
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
          onNavigate={tab => navigateTo(tab)}
          activeLeaderTab="reassign_wo"
          onLeaderTabChange={tab => navigateTo(tab)}
        />
      );
    }
    case 'progress_dashboard': {
      const decision = evaluateRouteAccess('progress_dashboard', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Dashboard Progress WO'}
            description={
              decision.restrictedDescription ||
              `Dashboard Progress WO hanya tersedia untuk Super Admin, Dispatch, dan Leader. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      if (renderProgressDashboardOverride) {
        return <>{renderProgressDashboardOverride()}</>;
      }
      return (
        <LeaderProgressDashboardView
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
        />
      );
    }
    case 'installer_mgmt':
      if (currentUser.role !== 'super_admin' && currentUser.role !== 'leader') {
        return (
          <AccessDeniedRedirectView
            title="Akses Ditolak: Management Installer"
            description={`Modul Management Installer hanya dapat diakses oleh Leader Area dan Superadmin. Role Anda (${currentUser.role}) tidak memiliki izin.`}
            redirectTarget={getRoleSafeDefaultTab(currentUser.role)}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      if (renderManagementInstallerOverride) {
        return <>{renderManagementInstallerOverride()}</>;
      }
      return (
        <ManagementInstallerView
          onSelectTicket={handleOpenTicketDetail}
          onNavigate={tab => navigateTo(tab)}
        />
      );
    case 'quota_settings':
      if (currentUser.role !== 'super_admin' && currentUser.role !== 'leader') {
        return (
          <AccessDeniedRedirectView
            title="Akses Ditolak: Pengaturan Kuota WO Teknisi"
            description={`Kapasitas dan Pengaturan Kuota Harian WO Teknisi hanya tersedia untuk Superadmin dan Leader Area. Role Anda (${currentUser.role}) tidak memiliki izin.`}
            redirectTarget={getRoleSafeDefaultTab(currentUser.role)}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      if (renderQuotaSettingsOverride) {
        return <>{renderQuotaSettingsOverride()}</>;
      }
      return <QuotaSettingsView />;
    case 'contractor_recap':
    case 'rekap_laporan':
    case 'report_installer': {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Rekap Laporan'}
            description={
              decision.restrictedDescription ||
              `Halaman ini tidak tersedia untuk peran ${currentUser.role}.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      if (renderContractorRecapOverride) {
        return <>{renderContractorRecapOverride()}</>;
      }
      return <ContractorAreaRecapView />;
    }
    case 'location_basecamp':
    case 'contractors': {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Kontraktor & Basecamp'}
            description={
              decision.restrictedDescription ||
              `Modul Kontraktor & Basecamp hanya tersedia untuk Super Admin, Dispatch, dan Leader.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return <LocationBasecampView />;
    }
    case 'sla_monitoring': {
      const canAccessSla =
        currentUser.role === 'super_admin' ||
        currentUser.role === 'dispatch' ||
        currentUser.role === 'leader';
      if (!canAccessSla) {
        const redirectTarget = getRoleSafeDefaultTab(currentUser.role);
        return (
          <AccessDeniedRedirectView
            title="Akses Ditolak: Monitoring SLA Kontraktor & Vendor"
            description={`Modul Monitoring SLA Kontraktor & Vendor hanya tersedia untuk Super Admin, Dispatch, dan Leader/Korlap. Role Anda (${currentUser.role}) tidak memiliki izin.`}
            redirectTarget={redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <SlaTelemetryDashboardView
          onSelectTicket={handleOpenTicketDetail}
          onNavigate={tab => navigateTo(tab)}
        />
      );
    }

    // Technician Portal (TASK INSTALLER) - Protected (Bagian 3: Only Superadmin and Installer)
    case 'installer_portal':
    case 'installer_tasks': {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Portal Installer'}
            description={
              decision.restrictedDescription ||
              `Modul Installer hanya tersedia untuk Super Admin dan Installer.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }

      return (
        <InstallerPortal
          initialFilter={activeTab === 'installer_tasks' ? 'tugas_baru' : 'all'}
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
        />
      );
    }

    // Contact & Messaging
    case 'contact_centre':
    case 'live_chat': {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: LiveChat'}
            description={
              decision.restrictedDescription ||
              `LiveChat tidak tersedia untuk peran Anda (${currentUser.role}).`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <ContactCentreView
          initialTicketId={liveChatInitialTicketId}
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
          onExitLiveChat={
            isMobileView || currentSidebarState === 'closed'
              ? () => navigateTo(lastNonChatTab || 'dashboard')
              : undefined
          }
        />
      );
    }

    // Data Operations & Sync (Superadmin Exclusive)
    case 'management_data_portal': {
      const decision = evaluateRouteAccess('management_data_portal', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId="management_data_portal"
            title={decision.restrictedTitle || 'Akses Dibatasi: Khusus Super Admin'}
            description={
              decision.restrictedDescription ||
              `Portal Pengelolaan Data dilindungi dan hanya dapat diakses oleh Super Admin. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <ManagementDataPortal
          onSelectTicket={handleOpenTicketDetail}
          onOpenWhatsApp={handleOpenWhatsAppModal}
        />
      );
    }
    case 'data_sync':
    case 'database_sync':
    case 'sheets_sync':
    case 'offline_sync':
      return (
        <GuardedHubRoute
          route={activeTab}
          role={currentUser.role}
          hasPermission={hasPermission}
          onRedirect={tab => navigateTo(tab)}
          renderSetupHub={tab => <SetupHubView initialTab={tab} onNavigateTab={next => setActiveTab(next)} />}
          renderDataSyncHub={tab => <DataSyncHubView initialTab={tab} />}
        />
      );
    case 'database_management':
    case 'data_deletion': {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Database Application'}
            description={
              decision.restrictedDescription ||
              'Akses Database Application tidak tersedia untuk peran Anda.'
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      const resolvedSubmenu =
        activeTab === 'data_deletion'
          ? 'data_deletion'
          : currentUser.role === 'super_admin'
          ? dataDeletionNavContext
            ? 'data_deletion'
            : 'overview'
          : 'data_deletion';
      return (
        <DatabaseManagementView
          initialSubmenu={resolvedSubmenu}
          initialDeletionContext={dataDeletionNavContext}
        />
      );
    }
    case 'import':
    case 'import_excel': {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId={decision.route}
            title={decision.restrictedTitle || 'Akses Dibatasi: Import WO'}
            description={
              decision.restrictedDescription ||
              'Otoritas modul Import WO di antarmuka dibatasi khusus untuk Super Admin.'
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return <TextToTableImporter onImportSuccess={() => setActiveTab('tickets')} />;
    }

    // System, Roles, Users & Config (Consolidated into SETUP TERPUSAT MORAJAWS)
    case 'users':
    case 'management_role':
    case 'settings':
    case 'ui_builder':
      return (
        <GuardedHubRoute
          route={activeTab}
          role={currentUser.role}
          hasPermission={hasPermission}
          onRedirect={tab => navigateTo(tab)}
          renderSetupHub={tab => <SetupHubView initialTab={tab} onNavigateTab={next => setActiveTab(next)} />}
          renderDataSyncHub={tab => <DataSyncHubView initialTab={tab} />}
        />
      );
    case 'audit_logs': {
      const decision = evaluateRouteAccess('audit_logs', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId="audit_logs"
            title={decision.restrictedTitle || 'Akses Dibatasi: Audit Log'}
            description={
              decision.restrictedDescription ||
              'Audit Log dilindungi khusus Super Admin di layar dan API backend.'
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return <AuditLogViewer />;
    }
    case 'my_profile': {
      const decision = evaluateRouteAccess('my_profile', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId="my_profile"
            title={decision.restrictedTitle || 'Akses Dibatasi: Profil Saya'}
            description={
              decision.restrictedDescription ||
              `Halaman Profil tidak tersedia untuk peran Anda (${currentUser.role}).`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return (
        <MyProfileView
          initialSubTab={myProfileSubTab}
          onSubTabChange={setMyProfileSubTab}
        />
      );
    }
    case 'staff_leave_schedule': {
      const canAccessStaffLeave =
        currentUser.role === 'super_admin' ||
        currentUser.role === 'dispatch' ||
        currentUser.role === 'leader';
      if (!canAccessStaffLeave) {
        return (
          <AccessDeniedRedirectView
            title="Akses Ditolak: Jadwal"
            description="Modul Jadwal hanya tersedia untuk Superadmin, Dispatch, dan Leader/Korlap."
            redirectTarget={getRoleSafeDefaultTab(currentUser.role)}
            onRedirect={tab => navigateTo(tab)}
            delayMs={1200}
          />
        );
      }
      return (
        <StaffLeaveScheduleView
          onOpenMyProfileLeave={() => {
            setMyProfileSubTab('cuti_izin');
            navigateTo('my_profile');
          }}
        />
      );
    }
    case 'staff_attendance': {
      const decision = evaluateRouteAccess('staff_attendance', currentUser.role, hasPermission);
      if (!decision.allowed) {
        return (
          <RestrictedAccessView
            routeId="staff_attendance"
            title={decision.restrictedTitle || 'Akses Dibatasi: Monitoring Absensi Staf'}
            description={
              decision.restrictedDescription ||
              `Menu Absensi & Monitoring Staf hanya tersedia untuk Super Admin. Role Anda (${currentUser.role}) tidak memiliki izin.`
            }
            redirectTarget={decision.redirectTarget}
            onRedirect={tab => navigateTo(tab)}
          />
        );
      }
      return <StaffAttendanceMonitoringView />;
    }
    case 'templates':
    case 'system_health':
    case 'workflows':
    case 'setup':
    case 'nav_config':
    case 'sound_settings':
    case 'email_notifications':
    case 'droplist_management':
    case 'setting_droplist_status':
    case 'setting_droplist_reason':
    case 'setting_droplist_rootcause':
      return (
        <GuardedHubRoute
          route={activeTab}
          role={currentUser.role}
          hasPermission={hasPermission}
          onRedirect={tab => navigateTo(tab)}
          renderSetupHub={tab => <SetupHubView initialTab={tab} onNavigateTab={next => setActiveTab(next)} />}
          renderDataSyncHub={tab => <DataSyncHubView initialTab={tab} />}
        />
      );

    default: {
      const decision = evaluateRouteAccess(activeTab, currentUser.role, hasPermission);
      return (
        <RestrictedAccessView
          routeId={decision.route}
          title={decision.restrictedTitle || 'Akses Dibatasi'}
          description={
            decision.restrictedDescription ||
            `Halaman "${activeTab}" tidak tersedia atau tidak diizinkan untuk peran Anda (${currentUser.role}).`
          }
          redirectTarget={decision.redirectTarget}
          onRedirect={tab => navigateTo(tab)}
        />
      );
    }
  }
};

const MainLayout: React.FC = () => {
  const {
    currentUser,
    isLoggedIn,
    tickets,
    todayWIB,
    totalLiveChatUnreadCount,
    rolePermissions,
    hasPermission,
    globalConflict,
    resolveGlobalConflict,
    clearGlobalConflict,
    setActiveKpiDrilldown,
    kpiContractorFilter,
    kpiAreaFilter,
    activateDashboardRefresh,
    revalidateWoView,
    isChangePasswordModalOpen,
    setIsChangePasswordModalOpen,
    applyRotatedPasswordSession,
    completeMandatoryPasswordChange,
    logout,
    databaseLoading,
    isDataLoading,
    setInstallerAttendanceCleared,
    installerGpsFailure,
    installerGpsRetryBusy,
    retryInstallerGpsPairing,
    closeInstallerGpsFailureDialog,
    staffAccessMode,
    activeLeaveInfo,
    leaveAccessVerificationError,
    applyLeaveAccessState,
    refreshStaffNotifications,
    loadCentralData
  } = useApp();
  const { config, setSidebarState, isMobileView, uiConflict, resolveUiConflict, clearUiConflict } = useUIConfig();
  const { soundConflict, resolveSoundConflict, clearSoundConflict } = useMoraJawsSound();
  const { toast } = useToast();
  const {
    isLoading,
    loadingConfig,
    startLoading,
    stopLoading,
    recoverActivePermanentDeleteOperations
  } = useAnimation();
  const bootLoaderTriggeredRef = useRef(false);
  const { isHidden: isBottomNavHidden } = useBottomNavVisibility();
  const isInstaller = Boolean(isLoggedIn && currentUser?.role === 'installer');
  const isLeaveSubjectRole = Boolean(
    isLoggedIn && (currentUser?.role === 'dispatch' || currentUser?.role === 'installer')
  );
  const isLeaveRestricted = Boolean(isLeaveSubjectRole && staffAccessMode === 'LEAVE_RESTRICTED');
  const isLeaveVerificationFailed = Boolean(
    isLeaveSubjectRole && Boolean(leaveAccessVerificationError)
  );
  const [isCheckingLeaveStatus, setIsCheckingLeaveStatus] = useState(false);

  // Daily WIB Staff Attendance gate (checked once per workday after login & password change)
  const attendanceKey = isLoggedIn && currentUser?.id ? `${currentUser.id}:${todayWIB}` : '';
  const [attendanceGate, setAttendanceGate] = useState<{
    key: string;
    status: 'idle' | 'checking' | 'required' | 'exempt' | 'verified' | 'error';
    attendanceDateWIB?: string;
    errorMessage?: string;
    isAuthError?: boolean;
    exemptFromCheckIn?: boolean;
    exemptionReason?: string | null;
    leaveStatus?: StaffAttendanceTodayResponse['leaveStatus'];
    nationalHoliday?: StaffAttendanceTodayResponse['nationalHoliday'];
  }>({ key: '', status: 'idle' });
  const [attendanceCheckNonce, setAttendanceCheckNonce] = useState(0);

  const isAttendanceEligibleGate = Boolean(
    isLoggedIn &&
      currentUser?.id &&
      currentUser?.mustChangePassword !== true
  );

  const isAttendanceCleared = Boolean(
    attendanceKey &&
      attendanceGate.key === attendanceKey &&
      attendanceGate.status === 'verified'
  );

  // Lightweight independent Online/Offline staff presence heartbeat (disabled during LEAVE_RESTRICTED or verification failure)
  useStaffPresenceHeartbeat({
    enabled: Boolean(
      isLoggedIn &&
        currentUser?.id &&
        currentUser?.mustChangePassword !== true &&
        isAttendanceCleared &&
        !isLeaveRestricted &&
        !isLeaveVerificationFailed
    ),
    userId: currentUser?.id
  });

  const isAttendanceChecking = Boolean(
    isAttendanceEligibleGate &&
      attendanceKey &&
      (attendanceGate.key !== attendanceKey ||
        attendanceGate.status === 'idle' ||
        attendanceGate.status === 'checking')
  );

  const isAttendanceBlockingOverlay = Boolean(
    isAttendanceEligibleGate &&
      attendanceGate.key === attendanceKey &&
      (attendanceGate.status === 'required' ||
        attendanceGate.status === 'exempt' ||
        attendanceGate.status === 'error')
  );

  useEffect(() => {
    setInstallerAttendanceCleared(isAttendanceCleared && !isLeaveRestricted && !isLeaveVerificationFailed);
  }, [isAttendanceCleared, isLeaveRestricted, isLeaveVerificationFailed, setInstallerAttendanceCleared]);

  useEffect(() => {
    if (!isLoggedIn || !currentUser?.id) {
      setAttendanceGate({ key: '', status: 'idle' });
      return;
    }
    if (!isAttendanceEligibleGate || !attendanceKey) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    setAttendanceGate(prev =>
      prev.key === attendanceKey && prev.status === 'verified'
        ? prev
        : { key: attendanceKey, status: 'checking' }
    );

    fetchTodayAttendance({ signal: controller.signal })
      .then(res => {
        if (cancelled || controller.signal.aborted) return;

        if (isLeaveSubjectRole && res.accessMode === 'LEAVE_RESTRICTED') {
          applyLeaveAccessState({
            accessMode: 'LEAVE_RESTRICTED',
            activeLeave: (res.activeLeave as ActiveLeaveAccessInfo | null) || null,
            verificationFailed: false,
            error: null
          });
          setAttendanceGate({
            key: attendanceKey,
            status: 'verified',
            attendanceDateWIB: res.attendanceDateWIB || todayWIB,
            exemptFromCheckIn: true,
            exemptionReason: res.exemptionReason || null,
            leaveStatus: res.leaveStatus || null
          });
          return;
        }

        if (isLeaveSubjectRole && (isLeaveRestricted || isLeaveVerificationFailed)) {
          applyLeaveAccessState({
            accessMode: 'NORMAL',
            activeLeave: null,
            verificationFailed: false,
            error: null
          });
          void loadCentralData({ silent: true });
        }

        if (res.hasCheckedInToday) {
          setAttendanceGate({
            key: attendanceKey,
            status: 'verified',
            attendanceDateWIB: res.attendanceDateWIB || todayWIB
          });
        } else if (res.exemptFromCheckIn || res.requireAttendance === false) {
          let alreadyAck = false;
          try {
            alreadyAck = window.sessionStorage.getItem(`morajaws_att_exempt_ack_${attendanceKey}`) === '1';
          } catch {}
          setAttendanceGate({
            key: attendanceKey,
            status: alreadyAck ? 'verified' : 'exempt',
            attendanceDateWIB: res.attendanceDateWIB || todayWIB,
            exemptFromCheckIn: true,
            exemptionReason: res.exemptionReason || null,
            leaveStatus: res.leaveStatus || null,
            nationalHoliday: res.nationalHoliday || null
          });
        } else {
          setAttendanceGate({
            key: attendanceKey,
            status: 'required',
            attendanceDateWIB: res.attendanceDateWIB || todayWIB
          });
        }
      })
      .catch(err => {
        if (cancelled || controller.signal.aborted || err?.cancelled) return;
        const isAuthError = Boolean(err?.isAuthError);
        const errCode = String(err?.code || '').trim().toUpperCase();
        const errMsg = err?.message || 'Gagal memverifikasi status absensi harian.';
        if (isLeaveSubjectRole && errCode === 'STAFF_LEAVE_STATUS_UNAVAILABLE') {
          applyLeaveAccessState({
            verificationFailed: true,
            error: {
              code: errCode,
              message: errMsg
            }
          });
        }
        setAttendanceGate({
          key: attendanceKey,
          status: 'error',
          errorMessage: errMsg,
          isAuthError
        });
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isLoggedIn, currentUser?.id, isAttendanceEligibleGate, attendanceKey, todayWIB, attendanceCheckNonce, isLeaveSubjectRole]);

  useEffect(() => {
    if (!isLoggedIn || currentUser?.mustChangePassword || currentUser?.role !== 'super_admin') {
      return;
    }
    void recoverActivePermanentDeleteOperations({
      userId: currentUser.id,
      role: currentUser.role
    });
  }, [
    isLoggedIn,
    currentUser?.id,
    currentUser?.mustChangePassword,
    currentUser?.role,
    recoverActivePermanentDeleteOperations
  ]);

  useEffect(() => {
    if (!isLoggedIn || currentUser?.mustChangePassword) {
      bootLoaderTriggeredRef.current = false;
      if (isLoading && loadingConfig.fullScreen === true) {
        stopLoading({ immediate: true });
      }
      return;
    }

    if (isAttendanceBlockingOverlay) {
      if (isLoading && loadingConfig.fullScreen === true) {
        stopLoading({ immediate: true });
      }
      return;
    }

    if (isLoading && loadingConfig.fullScreen === true) {
      bootLoaderTriggeredRef.current = true;
      return;
    }

    const needsInitialSplash =
      isAttendanceChecking || (isAttendanceCleared && databaseLoading && tickets.length === 0);

    if (!bootLoaderTriggeredRef.current && needsInitialSplash) {
      bootLoaderTriggeredRef.current = true;
      startLoading({
        fullScreen: true,
        title: 'MoraJaws',
        subtitle: 'Synchronizing Session'
      });
    }
  }, [
    isLoggedIn,
    currentUser?.mustChangePassword,
    isAttendanceChecking,
    isAttendanceBlockingOverlay,
    isAttendanceCleared,
    databaseLoading,
    tickets.length,
    isLoading,
    loadingConfig.fullScreen,
    startLoading,
    stopLoading
  ]);

  useEffect(() => {
    if (!isLoading || loadingConfig.fullScreen !== true) return;
    if (
      !isLoggedIn ||
      currentUser?.mustChangePassword ||
      isAttendanceBlockingOverlay ||
      (isAttendanceCleared && !databaseLoading && !isDataLoading)
    ) {
      const immediate =
        !isLoggedIn || currentUser?.mustChangePassword || isAttendanceBlockingOverlay;
      stopLoading(immediate ? { immediate: true } : undefined);
    }
  }, [
    isLoading,
    loadingConfig.fullScreen,
    isLoggedIn,
    currentUser?.mustChangePassword,
    isAttendanceBlockingOverlay,
    isAttendanceCleared,
    databaseLoading,
    isDataLoading,
    stopLoading
  ]);

  const installerAllowedTabs = useMemo(
    () => [
      'installer_dashboard',
      'installer_portal',
      'installer_tasks',
      'installer_whatsapp',
      'whatsapp',
      'installer_chat',
      'live_chat',
      'contact_centre',
      'my_profile'
    ],
    []
  );

  // Initial active tab resolution: preserves URL hash > localStorage on refresh while logged in, else 1A landing
  const getInitialActiveTab = (): string => {
    if (!isLoggedIn) return 'dashboard';
    const role = currentUser?.role;
    try {
      const hash = window.location.hash.replace('#', '').trim();
      const saved = safeLocalStorageGet(`morajaws_active_tab_${currentUser?.id || role}`);
      const resolved = resolveSessionTabOnMount({
        isLoggedIn,
        role,
        hash,
        savedTab: saved,
        installerAllowedTabs
      });
      const guard = evaluateRouteAccess(
        resolved,
        role,
        hasPermission,
        isLeaveRestricted ? 'LEAVE_RESTRICTED' : 'NORMAL'
      );
      return guard.allowed ? resolved : guard.redirectTarget;
    } catch {
      return getRoleSafeDefaultTab(role);
    }
  };

  const [activeTab, setActiveTab] = useState<string>(getInitialActiveTab);
  const [dashboardActivationNonce, setDashboardActivationNonce] = useState<number>(0);
  const [lazyRetryNonce, setLazyRetryNonce] = useState<number>(0);
  const prevIsLoggedInRef = useRef<boolean>(isLoggedIn);
  const prevDashboardTabRef = useRef<string | null>(null);
  const lastActivatedDashboardKeyRef = useRef<string>('');

  useEffect(() => {
    const wasLoggedIn = prevIsLoggedInRef.current;
    prevIsLoggedInRef.current = isLoggedIn;
    if (!isLoggedIn) {
      prevDashboardTabRef.current = null;
      lastActivatedDashboardKeyRef.current = '';
      return;
    }
    if (!wasLoggedIn && isLoggedIn && currentUser?.role) {
      const landingTab = resolvePostLoginLandingTab(currentUser.role);
      setActiveTab(landingTab);
      if (DASHBOARD_TABS.has(landingTab)) {
        setDashboardActivationNonce(n => n + 1);
      }
      try {
        const userKey = currentUser?.id || currentUser?.role || 'default';
        safeLocalStorageSet(`morajaws_active_tab_${userKey}`, landingTab);
        if (window.location.hash !== `#${landingTab}`) {
          window.history.replaceState({ tab: landingTab }, '', `#${landingTab}`);
        }
      } catch {}
    }
  }, [isLoggedIn, currentUser?.id, currentUser?.role]);

  // Force my_profile while Dispatch or Installer is in LEAVE_RESTRICTED mode
  useEffect(() => {
    if (!isLeaveRestricted) return;
    if (activeTab !== 'my_profile') {
      setActiveTab('my_profile');
      try {
        const userKey = currentUser?.id || currentUser?.role || 'default';
        safeLocalStorageSet(`morajaws_active_tab_${userKey}`, 'my_profile');
        if (window.location.hash !== '#my_profile') {
          window.history.replaceState({ tab: 'my_profile' }, '', '#my_profile');
        }
      } catch {}
    }
    setIsDetailModalOpen(false);
    setSelectedTicket(null);
    setIsWhatsAppModalOpen(false);
    setWhatsAppTicket(null);
  }, [isLeaveRestricted, activeTab, currentUser?.id, currentUser?.role]);

  // Security guard: Reject any cross-date query params or disallowed route/hash for Installer
  useEffect(() => {
    if (!isInstaller || isLeaveRestricted) return;

    const inspectAndRejectCrossDateUrl = () => {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const crossDateKeys = [
          'date',
          'appointmentDate',
          'dateFrom',
          'dateTo',
          'startDate',
          'endDate',
          'from',
          'to',
          'targetDate',
          'woDate',
          'filterDate',
          'month',
          'week'
        ];
        const hasCrossDateParam = crossDateKeys.some(k => {
          const v = searchParams.get(k);
          if (v === null || v.trim() === '') return false;
          if ((k === 'date' || k === 'appointmentDate' || k === 'targetDate' || k === 'woDate') && v.trim() === todayWIB) {
            return false;
          }
          return true;
        });
        const crossScopeBoolKeys = ['includeArchived', 'includeDeleted', 'includeOverdue', 'showAll', 'allDates', 'all'];
        const hasCrossScopeBool = crossScopeBoolKeys.some(k => {
          const v = String(searchParams.get(k) || '').trim().toLowerCase();
          return v === 'true' || v === '1';
        });
        const crossScopeStrKeys = ['dateScope', 'scope', 'viewMode', 'classification', 'tab'];
        const hasCrossScopeStr = crossScopeStrKeys.some(k => {
          const v = String(searchParams.get(k) || '').trim().toLowerCase();
          if (!v || v === 'today') return false;
          if (k === 'tab' && installerAllowedTabs.includes(v)) return false;
          return true;
        });

        const rawHash = window.location.hash.replace('#', '').trim();
        const hasDisallowedHash = Boolean(rawHash && !installerAllowedTabs.includes(rawHash));
        const hasDisallowedTab = !installerAllowedTabs.includes(activeTab);

        if (hasCrossDateParam || hasCrossScopeBool || hasCrossScopeStr || hasDisallowedHash || hasDisallowedTab) {
          const safeTab = installerAllowedTabs.includes(activeTab) ? activeTab : 'installer_dashboard';
          setActiveTab(safeTab);
          const userKey = currentUser?.id || currentUser?.role || 'default';
          safeLocalStorageSet(`morajaws_active_tab_${userKey}`, safeTab);
          [...crossDateKeys, ...crossScopeBoolKeys, ...crossScopeStrKeys].forEach(k => searchParams.delete(k));
          const remainingSearch = searchParams.toString();
          const cleanUrl = `${window.location.pathname}${remainingSearch ? `?${remainingSearch}` : ''}#${safeTab}`;
          window.history.replaceState({ tab: safeTab }, '', cleanUrl);
          toast.error(
            'Akses tanggal lain ditolak. Teknisi hanya dapat mengakses tugas hari ini.',
            'Akses Tanggal Lain Ditolak'
          );
        }
      } catch (e) {}
    };

    inspectAndRejectCrossDateUrl();
    window.addEventListener('hashchange', inspectAndRejectCrossDateUrl);
    return () => window.removeEventListener('hashchange', inspectAndRejectCrossDateUrl);
  }, [isInstaller, activeTab, installerAllowedTabs, currentUser, todayWIB]);

  // Dynamic RBAC enforcement when Super Admin updates role permissions live via SSE
  useEffect(() => {
    if (!isLoggedIn || !currentUser?.role || currentUser.role === 'super_admin') return;
    if (isLeaveRestricted) {
      if (activeTab !== 'my_profile') {
        setActiveTab('my_profile');
      }
      return;
    }
    if (activeTab === 'database_management' || activeTab === 'data_deletion') {
      const canAccessDb = currentUser.role === 'dispatch' && hasPermission('delete_wo_data');
      if (canAccessDb) return;
      setActiveTab(getRoleSafeDefaultTab(currentUser.role));
      return;
    }
    const tabPermMap: Record<string, any> = {
      templates: 'manage_whatsapp_templates',
      data_deletion: 'delete_wo_data',
      ui_builder: 'ui_configuration',
      droplist_management: 'setting_droplist',
      setting_droplist: 'setting_droplist',
      setting_droplist_status: 'setting_droplist',
      setting_droplist_reason: 'setting_droplist',
      setting_droplist_rootcause: 'setting_droplist',
      system_health: 'system_health'
    };
    if (activeTab === 'verification_desk' && !canAccessVerificationDesk(currentUser.role, hasPermission)) {
      setActiveTab(getRoleSafeDefaultTab(currentUser.role));
      toast.warning(
        'Hak akses untuk Antrean Verifikasi tidak tersedia untuk akun Anda.',
        'Hak Akses Diperbarui'
      );
      return;
    }
    // super_admin already returns early at the top of this effect; only leader (and super_admin) may access installer_mgmt
    if (activeTab === 'installer_mgmt' && currentUser.role !== 'leader') {
      setActiveTab(getRoleSafeDefaultTab(currentUser.role));
      toast.warning(
        'Menu Management Installer hanya tersedia untuk Superadmin dan Leader Area.',
        'Hak Akses Dibatasi'
      );
      return;
    }
    const reqPerm = tabPermMap[activeTab];
    if (reqPerm && !hasPermission(reqPerm)) {
      setActiveTab(getRoleSafeDefaultTab(currentUser.role));
      toast.warning(
        'Hak akses untuk halaman ini baru saja dicabut oleh Super Admin. Dialihkan ke beranda aman.',
        'Hak Akses Diperbarui'
      );
      return;
    }
    const routeDecision = evaluateRouteAccess(
      activeTab,
      currentUser.role,
      hasPermission,
      isLeaveRestricted ? 'LEAVE_RESTRICTED' : 'NORMAL'
    );
    if (!routeDecision.allowed) {
      setActiveTab(routeDecision.redirectTarget);
    }
  }, [rolePermissions, isLoggedIn, currentUser?.role, activeTab, isLeaveRestricted]);

  const getInitialLeaderSubTab = (): LeaderTabType => {
    if (
      ['progress_dashboard', 'wo_assignment', 'reassign_wo', 'contractor_recap', 'monitoring_maps'].includes(
        activeTab
      )
    ) {
      return activeTab as LeaderTabType;
    }
    return 'wo_assignment';
  };

  const [leaderSubTab, setLeaderSubTab] = useState<LeaderTabType>(getInitialLeaderSubTab);
  const [myProfileSubTab, setMyProfileSubTab] = useState<MyProfileSubTab>('akun');
  const [installerTaskFilter, setInstallerTaskFilter] = useState<StatusFilterCategory>('all');
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const liveSelectedTicket = useMemo(() => {
    if (!selectedTicket) return null;
    return tickets.find(t => t.id === selectedTicket.id) || selectedTicket;
  }, [selectedTicket, tickets]);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [detailDefaultTab, setDetailDefaultTab] = useState<'overview' | 'report' | 'chat' | 'history'>('overview');
  const [whatsAppTicket, setWhatsAppTicket] = useState<Ticket | null>(null);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [liveChatInitialTicketId, setLiveChatInitialTicketId] = useState<string | undefined>(undefined);
  const [dataDeletionNavContext, setDataDeletionNavContext] = useState<DeletionNavContext | null>(null);

  // Central Navigation Dispatcher: updates activeTab, leaderSubTab, localStorage, and history state
  const navigateTo = (tab: string, pushHistory = true) => {
    let targetTab = tab;
    if (targetTab === 'schedule' || targetTab === 'schedule_calendar') {
      targetTab = getRoleSafeDefaultTab(currentUser?.role);
    }
    // Strict isolation: map any disallowed tabs back to installer_dashboard
    if (isInstaller && !installerAllowedTabs.includes(tab)) {
      targetTab = 'installer_dashboard';
    }
    if (
      currentUser?.role !== 'super_admin' &&
      currentUser?.role !== 'leader' &&
      targetTab === 'quota_settings'
    ) {
      targetTab = getRoleSafeDefaultTab(currentUser?.role);
    }
    if (targetTab === 'installer_mgmt' && currentUser?.role !== 'super_admin' && currentUser?.role !== 'leader') {
      targetTab = getRoleSafeDefaultTab(currentUser?.role);
    }
    if (targetTab === 'verification_desk' && !canAccessVerificationDesk(currentUser?.role, hasPermission)) {
      targetTab = getRoleSafeDefaultTab(currentUser?.role);
    }
    const routeDecision = evaluateRouteAccess(
      targetTab,
      currentUser?.role,
      hasPermission,
      isLeaveRestricted ? 'LEAVE_RESTRICTED' : 'NORMAL'
    );
    if (!routeDecision.allowed) {
      targetTab = routeDecision.redirectTarget;
    }
    if (targetTab === 'database_management') {
      setDataDeletionNavContext(null);
    }
    if (targetTab === 'dashboard' || targetTab === 'installer_dashboard') {
      setActiveKpiDrilldown(null);
    }

    setActiveTab(targetTab);
    if (DASHBOARD_TABS.has(targetTab)) {
      setDashboardActivationNonce(n => n + 1);
    }
    if (
      ['progress_dashboard', 'wo_assignment', 'reassign_wo', 'contractor_recap', 'monitoring_maps'].includes(
        targetTab
      )
    ) {
      setLeaderSubTab(targetTab as LeaderTabType);
    }
    try {
      const userKey = currentUser?.id || currentUser?.role || 'default';
      safeLocalStorageSet(`morajaws_active_tab_${userKey}`, targetTab);
    } catch (e) {}
    if (pushHistory) {
      if (window.location.hash !== `#${targetTab}`) {
        window.history.pushState({ tab: targetTab }, '', `#${targetTab}`);
      }
    }
  };

  // Browser Back/Forward history navigation listener
  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      const hash = window.location.hash.replace('#', '').trim();
      let targetTab = e.state?.tab || hash;
      if (targetTab) {
        if (targetTab === 'schedule' || targetTab === 'schedule_calendar') {
          targetTab = getRoleSafeDefaultTab(currentUser?.role);
        }
        if (isInstaller && !installerAllowedTabs.includes(targetTab)) {
          targetTab = 'installer_dashboard';
        }
        if (
          currentUser?.role !== 'super_admin' &&
          currentUser?.role !== 'leader' &&
          targetTab === 'quota_settings'
        ) {
          targetTab = getRoleSafeDefaultTab(currentUser?.role);
        }
        if (targetTab === 'installer_mgmt' && currentUser?.role !== 'super_admin' && currentUser?.role !== 'leader') {
          targetTab = getRoleSafeDefaultTab(currentUser?.role);
        }
        if (targetTab === 'verification_desk' && !canAccessVerificationDesk(currentUser?.role, hasPermission)) {
          targetTab = getRoleSafeDefaultTab(currentUser?.role);
        }
        const popDecision = evaluateRouteAccess(
          targetTab,
          currentUser?.role,
          hasPermission,
          isLeaveRestricted ? 'LEAVE_RESTRICTED' : 'NORMAL'
        );
        if (!popDecision.allowed) {
          targetTab = popDecision.redirectTarget;
          if (window.location.hash !== `#${targetTab}`) {
            window.history.replaceState({ tab: targetTab }, '', `#${targetTab}`);
          }
        }
        if (targetTab === 'dashboard' || targetTab === 'installer_dashboard') {
          setActiveKpiDrilldown(null);
        }
        setActiveTab(targetTab);
        if (DASHBOARD_TABS.has(targetTab)) {
          setDashboardActivationNonce(n => n + 1);
        }
        if (
          ['progress_dashboard', 'wo_assignment', 'reassign_wo', 'contractor_recap', 'monitoring_maps'].includes(
            targetTab
          )
        ) {
          setLeaderSubTab(targetTab as LeaderTabType);
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isInstaller, installerAllowedTabs, currentUser?.role, isLeaveRestricted]);

  // Compute active tab for Leader Bottom Navigation
  const activeLeaderBottomTab: LeaderTabType = useMemo(() => {
    if (activeTab === 'progress_dashboard') return 'progress_dashboard';
    if (activeTab === 'reassign_wo') return 'reassign_wo';
    if (activeTab === 'contractor_recap' || activeTab === 'rekap_laporan' || activeTab === 'report_installer') {
      return 'contractor_recap';
    }
    if (activeTab === 'monitoring_maps') return 'monitoring_maps';
    if (activeTab === 'wo_assignment') return 'wo_assignment';
    if (
      ['progress_dashboard', 'wo_assignment', 'reassign_wo', 'contractor_recap', 'monitoring_maps'].includes(
        leaderSubTab
      )
    ) {
      return leaderSubTab;
    }
    return 'wo_assignment';
  }, [activeTab, leaderSubTab]);

  // Scoped unassigned (Unsign) tickets count for Leader's contractor & area (strictly today WIB)
  const leaderUnassignedCount = useMemo(() => {
    if (!isLoggedIn || currentUser?.role !== 'leader') return 0;
    return countLeaderUnsignWorkOrders(tickets, currentUser, todayWIB);
  }, [isLoggedIn, tickets, currentUser, todayWIB]);

  // Helper matching for logged-in technician
  const isInstallerMatch = (ticketInstaller: string | undefined, installerName: string) => {
    if (!ticketInstaller || !ticketInstaller.trim()) return false;
    const tInst = String(ticketInstaller).toLowerCase().trim();
    const effInst = String(installerName).toLowerCase().trim();
    if (!tInst || !effInst) return false;
    if (tInst === effInst) return true;
    if (tInst.includes(effInst) || effInst.includes(tInst)) return true;
    const cleanEff = effInst.replace(/\(.*?\)/g, '').trim();
    if (cleanEff && (tInst.includes(cleanEff) || cleanEff.includes(tInst))) return true;
    return false;
  };

  // Scoped pending tickets count for logged-in Installer (strictly today WIB + active checked-in)
  const installerPendingCount = useMemo(() => {
    if (!isLoggedIn || !isInstaller) return 0;
    const myName = (currentUser?.name || '').toLowerCase().trim();
    const myId = currentUser?.id || '';
    const myUsername = (currentUser?.username || '').toLowerCase().trim();

    return tickets.filter(t => {
      if (t.isArchived || t.isDeleted) return false;
      if (!isTicketVisibleToInstallerToday(t, todayWIB)) return false;
      const assigned = (myId && t.assignedTo === myId) || (myUsername && t.assignedTo === myUsername);
      const tInst = (t.installerName || '').toLowerCase().trim();
      const nameMatch =
        (myName && (tInst === myName || isInstallerMatch(t.installerName, myName))) ||
        (myUsername && (tInst === myUsername || isInstallerMatch(t.installerName, myUsername)));
      if (!assigned && !nameMatch) return false;

      const cat = classifyInstallerStatus(t);
      return cat === 'pending';
    }).length;
  }, [isLoggedIn, isInstaller, tickets, currentUser, todayWIB]);

  // Personal unread LiveChat counter strictly scoped to active today WOs assigned to this Installer
  const installerUnreadChatCount = useMemo(() => {
    if (!isLoggedIn || !isInstaller) return 0;
    return totalLiveChatUnreadCount;
  }, [isLoggedIn, isInstaller, totalLiveChatUnreadCount]);

  // Scoped unconfirmed WhatsApp count for logged-in Installer (strictly today WIB + active checked-in)
  const installerWaPendingCount = useMemo(() => {
    if (!isLoggedIn || !isInstaller) return 0;
    const myName = (currentUser?.name || '').toLowerCase().trim();
    const myId = currentUser?.id || '';
    const myUsername = (currentUser?.username || '').toLowerCase().trim();

    return tickets.filter(t => {
      if (t.isArchived || t.isDeleted) return false;
      if (!isTicketVisibleToInstallerToday(t, todayWIB)) return false;
      const assigned = (myId && t.assignedTo === myId) || (myUsername && t.assignedTo === myUsername);
      const tInst = (t.installerName || '').toLowerCase().trim();
      const nameMatch =
        (myName && (tInst === myName || isInstallerMatch(t.installerName, myName))) ||
        (myUsername && (tInst === myUsername || isInstallerMatch(t.installerName, myUsername)));
      if (!assigned && !nameMatch) return false;
      return t.statusWhatsApp !== 'confirmed' && t.statusWhatsApp !== 'cancelled';
    }).length;
  }, [isLoggedIn, isInstaller, tickets, currentUser, todayWIB]);

  const isFullWidth = config.global.contentWidth === 'full';
  const isFullChatMode = activeTab === 'contact_centre' || activeTab === 'installer_chat' || activeTab === 'live_chat';
  const currentSidebarState = config.global.sidebarState || (config.global.sidebarCollapsed ? 'minimized' : 'expanded');
  const lastNonChatTabRef = useRef<string>(resolvePostLoginLandingTab(currentUser?.role));

  useEffect(() => {
    if (!isFullChatMode && activeTab) {
      lastNonChatTabRef.current = activeTab;
    }
  }, [isFullChatMode, activeTab]);

  // Global Ctrl+K / Cmd+K shortcut -> open Sidebar (if closed) & focus Sidebar Global Search
  useEffect(() => {
    if (!isLoggedIn || isInstaller || isLeaveRestricted) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (currentSidebarState === 'closed') {
          setSidebarState('expanded');
        }
        dispatchSidebarFocusSearchEvent({
          focusSearch: true,
          expandIfCollapsed: true,
          source: 'shortcut'
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLoggedIn, isInstaller, isLeaveRestricted, currentSidebarState, setSidebarState]);

  useEffect(() => {
    if (!isLoggedIn) return;
    const handleOpenLiveChat = (e: Event) => {
      const detail = (e as CustomEvent<{ ticketId?: string }>).detail;
      if (detail?.ticketId) {
        setLiveChatInitialTicketId(detail.ticketId);
      }
      navigateTo(isInstaller ? 'installer_chat' : 'contact_centre');
    };
    const handleNavigateDataDeletion = (e: Event) => {
      const detail = (e as CustomEvent<DeletionNavContext | undefined>).detail;
      setDataDeletionNavContext(detail ? { ...detail } : null);
      navigateTo('data_deletion');
    };
    const handleSetMyProfileSubTab = (e: Event) => {
      const detail = (e as CustomEvent<{ subTab?: MyProfileSubTab }>).detail;
      if (detail?.subTab) {
        setMyProfileSubTab(detail.subTab);
      }
    };
    window.addEventListener('morajaws:open-live-chat', handleOpenLiveChat);
    window.addEventListener('morajaws:navigate-data-deletion', handleNavigateDataDeletion);
    window.addEventListener('morajaws:set-my-profile-subtab', handleSetMyProfileSubTab);
    return () => {
      window.removeEventListener('morajaws:open-live-chat', handleOpenLiveChat);
      window.removeEventListener('morajaws:navigate-data-deletion', handleNavigateDataDeletion);
      window.removeEventListener('morajaws:set-my-profile-subtab', handleSetMyProfileSubTab);
    };
  }, [isLoggedIn, isInstaller]);

  // Explicit Dashboard Activation Fresh Fetch (initial post-gate mount, return from menu, re-click, scope/filter change)
  useEffect(() => {
    if (
      !isLoggedIn ||
      currentUser?.mustChangePassword ||
      !isAttendanceCleared ||
      isLeaveRestricted ||
      isLeaveVerificationFailed
    ) {
      return;
    }
    if (!DASHBOARD_TABS.has(activeTab)) {
      prevDashboardTabRef.current = activeTab;
      return;
    }
    const prevTab = prevDashboardTabRef.current;
    const reason: 'initial_open' | 'tab_switch' | 'reclick' =
      prevTab === null ? 'initial_open' : prevTab === activeTab ? 'reclick' : 'tab_switch';

    const activationKey = [
      activeTab,
      dashboardActivationNonce,
      currentUser?.id || '',
      currentUser?.role || '',
      currentUser?.contractorId || '',
      currentUser?.contractor || '',
      currentUser?.area || '',
      todayWIB,
      kpiContractorFilter,
      kpiAreaFilter
    ].join('|');

    if (lastActivatedDashboardKeyRef.current === activationKey) {
      return;
    }
    lastActivatedDashboardKeyRef.current = activationKey;
    prevDashboardTabRef.current = activeTab;

    void activateDashboardRefresh({
      tab: activeTab,
      reason,
      activationKey,
      force: true
    });
  }, [
    isLoggedIn,
    currentUser?.id,
    currentUser?.role,
    currentUser?.contractorId,
    currentUser?.contractor,
    currentUser?.area,
    currentUser?.mustChangePassword,
    isAttendanceCleared,
    isLeaveRestricted,
    isLeaveVerificationFailed,
    activeTab,
    dashboardActivationNonce,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    activateDashboardRefresh
  ]);

  // SWR background revalidation whenever navigating between non-dashboard WO routes
  useEffect(() => {
    if (!isLoggedIn || currentUser?.mustChangePassword || isLeaveRestricted || isLeaveVerificationFailed) return;
    if (WO_NAVIGATION_ROUTES.has(activeTab) && !DASHBOARD_TABS.has(activeTab)) {
      void revalidateWoView(activeTab, { silent: true });
    }
  }, [isLoggedIn, currentUser?.mustChangePassword, isLeaveRestricted, isLeaveVerificationFailed, activeTab, revalidateWoView]);

  // Unauthenticated Staff Protection: Render dedicated Staff Login Portal
  if (!isLoggedIn) {
    return (
      <StaffLoginPortal
        onLoginSuccess={(role) => {
          clearLoginNavigationState();
          navigateTo(resolvePostLoginLandingTab(role));
        }}
      />
    );
  }

  // Mandatory Password Reset Gate: Block access to main operational features until password changed
  if (currentUser?.mustChangePassword === true) {
    return (
      <div className="min-h-dvh mj-aurora-bg flex items-center justify-center p-4">
        <ForcePasswordChangeModal
          user={currentUser}
          onPasswordChanged={completeMandatoryPasswordChange}
          onLogout={() => { void logout(); }}
        />
      </div>
    );
  }

  // Fail-closed service error screen if leave schedule verification fails for Dispatch / Installer
  if (isLeaveVerificationFailed && leaveAccessVerificationError) {
    const handleRetryLeaveVerification = async () => {
      if (isCheckingLeaveStatus) return;
      setIsCheckingLeaveStatus(true);
      try {
        const res = await fetchTodayAttendance();
        if (res.accessMode === 'LEAVE_RESTRICTED') {
          applyLeaveAccessState({
            accessMode: 'LEAVE_RESTRICTED',
            activeLeave: (res.activeLeave as ActiveLeaveAccessInfo | null) || null,
            verificationFailed: false,
            error: null
          });
          setAttendanceGate({
            key: attendanceKey,
            status: 'verified',
            attendanceDateWIB: res.attendanceDateWIB || todayWIB,
            exemptFromCheckIn: true,
            exemptionReason: res.exemptionReason || null,
            leaveStatus: res.leaveStatus || null
          });
        } else {
          applyLeaveAccessState({
            accessMode: 'NORMAL',
            activeLeave: null,
            verificationFailed: false,
            error: null
          });
          setAttendanceCheckNonce(n => n + 1);
          void loadCentralData({ silent: true });
        }
      } catch (err: any) {
        applyLeaveAccessState({
          verificationFailed: true,
          error: {
            code: String(err?.code || 'STAFF_LEAVE_STATUS_UNAVAILABLE'),
            message:
              err?.message ||
              'Status jadwal izin/libur masih belum dapat diverifikasi. Silakan coba beberapa saat lagi.'
          }
        });
      } finally {
        setIsCheckingLeaveStatus(false);
      }
    };

    return (
      <LeaveVerificationErrorView
        error={leaveAccessVerificationError}
        userName={currentUser?.name}
        isRetrying={isCheckingLeaveStatus}
        onRetry={() => void handleRetryLeaveVerification()}
        onLogout={() => { void logout(); }}
      />
    );
  }

  // Mandatory Daily Staff Attendance Gate (WIB workday): Block portal access until checked in or exempted
  if (!isLeaveRestricted && !isAttendanceCleared) {
    if (
      attendanceGate.key === attendanceKey &&
      (attendanceGate.status === 'required' || attendanceGate.status === 'exempt')
    ) {
      return (
        <StaffAttendanceDialog
          user={currentUser}
          attendanceDateWIB={attendanceGate.attendanceDateWIB || todayWIB}
          exemptFromCheckIn={attendanceGate.status === 'exempt' || Boolean(attendanceGate.exemptFromCheckIn)}
          exemptionReason={attendanceGate.exemptionReason || null}
          leaveStatus={attendanceGate.leaveStatus || null}
          nationalHoliday={attendanceGate.nationalHoliday || null}
          onExemptionAcknowledged={() => {
            try {
              window.sessionStorage.setItem(`morajaws_att_exempt_ack_${attendanceKey}`, '1');
            } catch {}
            setAttendanceGate(prev => ({
              ...prev,
              key: attendanceKey,
              status: 'verified'
            }));
          }}
          onAttendanceCompleted={() => {
            setAttendanceGate({
              key: attendanceKey,
              status: 'verified',
              attendanceDateWIB: attendanceGate.attendanceDateWIB || todayWIB
            });
            toast.success('Absensi harian berhasil dicatat. Selamat bertugas!', 'Absensi Tercatat');
          }}
          onLogout={logout}
        />
      );
    }

    if (attendanceGate.key === attendanceKey && attendanceGate.status === 'error') {
      return (
        <div className="min-h-dvh bg-[var(--theme-bg)] dark:bg-[#160D29] flex items-center justify-center p-4 relative overflow-hidden">
          <ThemeBrandBackground variant="login" />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="mj-attendance-error-title"
            data-testid="attendance-verification-error-dialog"
            className="relative z-10 w-full max-w-sm rounded-2xl bg-white/95 dark:bg-[#1E1238]/95 border border-rose-200 dark:border-[#BA1A1A]/50 shadow-2xl backdrop-blur-xl p-5 space-y-3 text-center"
          >
            <h2
              id="mj-attendance-error-title"
              className="text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white"
            >
              Verifikasi Absensi Gagal
            </h2>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-white/75 leading-relaxed">
              {attendanceGate.errorMessage || 'Tidak dapat menghubungi layanan absensi harian.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => logout()}
                className="btn-3d-lilac px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                Keluar
              </button>
              {!attendanceGate.isAuthError && (
                <button
                  type="button"
                  disabled={isAttendanceChecking}
                  onClick={() => {
                    if (isAttendanceChecking) return;
                    bootLoaderTriggeredRef.current = false;
                    setAttendanceGate({ key: attendanceKey, status: 'checking' });
                    setAttendanceCheckNonce(n => n + 1);
                  }}
                  className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Coba Lagi
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        className="min-h-dvh bg-[var(--theme-bg)] dark:bg-[#160D29] relative overflow-hidden"
        aria-busy="true"
        aria-label="Memuat portal MoraJaws"
      >
        <ThemeBrandBackground variant="loading" />
      </div>
    );
  }

  const handleOpenTicketDetail = (ticket: Ticket, defaultTab: 'overview' | 'report' | 'chat' | 'history' = 'overview') => {
    if (isLeaveRestricted || isLeaveVerificationFailed) {
      return;
    }
    if (isInstaller) {
      const myName = (currentUser.name || '').toLowerCase().trim();
      const myId = currentUser.id || '';
      const myUsername = (currentUser.username || '').toLowerCase().trim();
      const tInst = (ticket.installerName || '').toLowerCase().trim();
      const isMine =
        (myId && ticket.assignedTo === myId) ||
        (myUsername && (ticket.assignedTo === myUsername || (ticket.assignedTo && ticket.assignedTo.toLowerCase() === myUsername))) ||
        (myName && (tInst === myName || isInstallerMatch(ticket.installerName, myName))) ||
        (myUsername && (tInst === myUsername || isInstallerMatch(ticket.installerName, myUsername)));

      if (!isMine) {
        toast.error('Akses ditolak: Anda hanya dapat mengakses tiket yang ditugaskan kepada Anda.');
        return;
      }

      if (!isTicketVisibleToInstallerToday(ticket, todayWIB)) {
        toast.error(
          `Akses ditolak: Teknisi hanya dapat mengakses Work Order tugas hari ini (${todayWIB} WIB).`,
          'Akses Tanggal Lain Ditolak'
        );
        return;
      }

      if (activeTab === 'installer_portal' || activeTab === 'installer_tasks') {
        // Installer uses the dedicated fullview experience inside InstallerPortal
        return;
      }
    }
    setSelectedTicket(ticket);
    setDetailDefaultTab(defaultTab);
    setIsDetailModalOpen(true);
  };

  const handleOpenWhatsAppModal = (ticket: Ticket) => {
    if (isLeaveRestricted || isLeaveVerificationFailed) {
      return;
    }
    if (isInstaller) {
      const myName = (currentUser.name || '').toLowerCase().trim();
      const myId = currentUser.id || '';
      const myUsername = (currentUser.username || '').toLowerCase().trim();
      const tInst = (ticket.installerName || '').toLowerCase().trim();
      const isMine =
        (myId && ticket.assignedTo === myId) ||
        (myUsername && (ticket.assignedTo === myUsername || (ticket.assignedTo && ticket.assignedTo.toLowerCase() === myUsername))) ||
        (myName && (tInst === myName || isInstallerMatch(ticket.installerName, myName))) ||
        (myUsername && (tInst === myUsername || isInstallerMatch(ticket.installerName, myUsername)));

      if (!isMine) {
        toast.error('Akses ditolak: Tiket ini bukan milik Anda.');
        return;
      }

      if (!isTicketVisibleToInstallerToday(ticket, todayWIB)) {
        toast.error(
          `Akses ditolak: Teknisi hanya dapat mengirim konfirmasi untuk Work Order tugas hari ini (${todayWIB} WIB).`,
          'Akses Tanggal Lain Ditolak'
        );
        return;
      }
    }
    setWhatsAppTicket(ticket);
    setIsWhatsAppModalOpen(true);
  };

  // Render view based on active tab with fallback
  const renderContent = () => {
    // Dedicated LEAVE_RESTRICTED view: ONLY allowlisted profile, personal schedule/leave, account settings
    if (isLeaveRestricted) {
      const handleRefreshLeaveStatus = async () => {
        if (isCheckingLeaveStatus) return;
        setIsCheckingLeaveStatus(true);
        try {
          const [attRes] = await Promise.all([
            fetchTodayAttendance(),
            refreshStaffNotifications().catch(() => {})
          ]);
          if (attRes.accessMode === 'LEAVE_RESTRICTED') {
            applyLeaveAccessState({
              accessMode: 'LEAVE_RESTRICTED',
              activeLeave: (attRes.activeLeave as ActiveLeaveAccessInfo | null) || null,
              verificationFailed: false,
              error: null
            });
            toast.info('Status akun Anda masih dalam periode izin/libur yang disetujui.', 'Status Izin Aktif');
          } else {
            applyLeaveAccessState({
              accessMode: 'NORMAL',
              activeLeave: null,
              verificationFailed: false,
              error: null
            });
            setAttendanceCheckNonce(n => n + 1);
            void loadCentralData({ silent: true });
            toast.success('Periode izin/libur telah berakhir. Akses operasional dipulihkan otomatis.', 'Akses Normal');
          }
        } catch (err: any) {
          if (String(err?.code || '').toUpperCase() === 'STAFF_LEAVE_STATUS_UNAVAILABLE') {
            applyLeaveAccessState({
              verificationFailed: true,
              error: {
                code: 'STAFF_LEAVE_STATUS_UNAVAILABLE',
                message: err?.message || 'Status jadwal tidak dapat diverifikasi saat ini.'
              }
            });
          } else {
            toast.error(err?.message || 'Gagal memeriksa ulang status jadwal.');
          }
        } finally {
          setIsCheckingLeaveStatus(false);
        }
      };

      return (
        <div data-testid="leave-restricted-workspace" className="space-y-2">
          <LeaveRestrictedBanner
            activeLeave={activeLeaveInfo}
            userRole={currentUser?.role || 'installer'}
            activeSubTab={myProfileSubTab}
            onSelectSubTab={subTab => setMyProfileSubTab(subTab)}
            onOpenChangePassword={() => setIsChangePasswordModalOpen(true)}
            onLogout={() => { void logout(); }}
            onRefreshStatus={() => void handleRefreshLeaveStatus()}
            isRefreshing={isCheckingLeaveStatus}
          />
          <MyProfileView
            initialSubTab={myProfileSubTab}
            onSubTabChange={setMyProfileSubTab}
          />
        </div>
      );
    }

    const handleInstallerNavigateTab = (tab: string, filter?: string) => {
      if (filter === 'field_requested') {
        setInstallerTaskFilter('tugas_baru');
      } else if (filter === 'field_checkin') {
        setInstallerTaskFilter('dalam_proses');
      } else if (
        filter === 'field_complete' ||
        filter === 'field_reschedule' ||
        filter === 'field_pending' ||
        filter === 'field_cancel'
      ) {
        setInstallerTaskFilter('selesai');
      } else if (
        filter &&
        [
          'tugas_baru',
          'dalam_proses',
          'selesai',
          'all',
          'pending',
          'butuh_approval',
          'revision',
          'done',
          'reschedule',
          'cancel'
        ].includes(filter)
      ) {
        setInstallerTaskFilter(filter as StatusFilterCategory);
      } else if (tab === 'installer_tasks') {
        setInstallerTaskFilter('tugas_baru');
      } else {
        setInstallerTaskFilter('tugas_baru');
      }
      navigateTo(tab);
    };

    // EXCLUSIVE INSTALLER VIEWPORT (Dashboard, Tugas Saya, WhatsApp, Live Chat Center)
    if (isInstaller) {
      switch (activeTab) {
        case 'installer_dashboard':
          return (
            <InstallerDashboardView
              onNavigateTab={handleInstallerNavigateTab}
              onSelectTicket={handleOpenTicketDetail}
              onOpenWhatsApp={handleOpenWhatsAppModal}
            />
          );
        case 'installer_portal':
        case 'installer_tasks':
          return (
            <InstallerPortal
              initialFilter={
                installerTaskFilter === 'all' && activeTab === 'installer_tasks'
                  ? 'tugas_baru'
                  : installerTaskFilter
              }
              onSelectTicket={handleOpenTicketDetail}
              onOpenWhatsApp={handleOpenWhatsAppModal}
            />
          );
        case 'installer_whatsapp':
        case 'whatsapp':
          return (
            <InstallerWhatsAppCenter
              onOpenWhatsAppModal={handleOpenWhatsAppModal}
              onSelectTicket={handleOpenTicketDetail}
            />
          );
        case 'installer_chat':
        case 'live_chat':
        case 'contact_centre':
          return (
            <ContactCentreView
              initialTicketId={liveChatInitialTicketId}
              onSelectTicket={handleOpenTicketDetail}
              onOpenWhatsApp={handleOpenWhatsAppModal}
            />
          );
        case 'my_profile':
          return (
            <MyProfileView
              initialSubTab={myProfileSubTab}
              onSubTabChange={setMyProfileSubTab}
            />
          );
        default:
          return (
            <InstallerDashboardView
              onNavigateTab={handleInstallerNavigateTab}
              onSelectTicket={handleOpenTicketDetail}
              onOpenWhatsApp={handleOpenWhatsAppModal}
            />
          );
      }
    }

    return (
      <AppMainRouteSwitch
        activeTab={activeTab}
        currentUser={currentUser}
        hasPermission={hasPermission}
        navigateTo={navigateTo}
        setActiveTab={setActiveTab}
        leaderSubTab={leaderSubTab}
        tickets={tickets}
        dataDeletionNavContext={dataDeletionNavContext}
        myProfileSubTab={myProfileSubTab}
        setMyProfileSubTab={setMyProfileSubTab}
        isMobileView={isMobileView}
        currentSidebarState={currentSidebarState}
        liveChatInitialTicketId={liveChatInitialTicketId}
        lastNonChatTab={lastNonChatTabRef.current}
        handleOpenTicketDetail={handleOpenTicketDetail}
        handleOpenWhatsAppModal={handleOpenWhatsAppModal}
      />
    );
  };

  return (
    <div
      className="h-dvh flex flex-col overflow-hidden mj-aurora-bg text-[var(--theme-text-primary)] dark:text-[#f3effc] transition-colors relative"
    >
      <ThemeBrandBackground variant="workspace" />

      {/* Main Workspace Frame */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative z-10">
        {/* Navigation Sidebar: STRICTLY NOT RENDERED FOR INSTALLER */}
        {!isInstaller && (
          <Sidebar
            activeTab={activeTab}
            onNavigate={tab => navigateTo(tab)}
            onSelectTicket={handleOpenTicketDetail}
            sidebarState={currentSidebarState}
            onChangeState={state => setSidebarState(state)}
          />
        )}

        {/* Right Column: Sticky Header (Hidden during Full LiveChat) + Content Viewport */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {!isFullChatMode && (
            <Header
              activeTab={activeTab}
              onNavigate={tab => navigateTo(tab)}
              onSelectTicket={handleOpenTicketDetail}
            />
          )}

          {/* Floating Open Menu Button when sidebar is closed on desktop mode */}
          {!isInstaller && !isMobileView && currentSidebarState === 'closed' && !isDetailModalOpen && !isWhatsAppModalOpen && (
            <button
              type="button"
              onClick={() => setSidebarState('expanded')}
              className="hidden md:flex fixed bottom-6 left-6 z-30 items-center gap-2 px-4 py-2.5 mj-tactile-btn-primary text-xs rounded-xl cursor-pointer whitespace-nowrap"
              title="Buka Menu Navigasi"
            >
              <Menu className="w-4 h-4 shrink-0" />
              <span>Buka Menu</span>
            </button>
          )}

          {/* Content Viewport with responsive floating topbar & bottom navigation spacing */}
          <main
            data-display-mode={isMobileView ? 'mobile' : 'desktop'}
            className={
              isFullChatMode
                ? `flex-1 min-h-0 flex flex-col overflow-hidden p-0 pt-safe w-full ${
                    (isInstaller ||
                      (currentUser.role === 'leader' && isMobileView) ||
                      (isMobileView && config.device?.android?.showBottomNavigation !== false)) &&
                    !isBottomNavHidden
                      ? 'pb-[calc(5.25rem+env(safe-area-inset-bottom))]'
                      : 'pb-0'
                  }`
                : `flex-1 overflow-y-auto overflow-x-hidden ${
                    isMobileView ? 'p-3 pt-4 sm:p-4 sm:pt-4 pb-28 w-full' : 'p-3 pt-4 sm:p-5 lg:p-6'
                  } ${
                    isInstaller
                      ? 'pb-28 w-full'
                      : currentUser.role === 'leader' && isMobileView
                      ? 'pb-28'
                      : isMobileView && config.device?.android?.showBottomNavigation !== false
                      ? 'pb-28'
                      : ''
                  }`
            }
          >
            <div
              className={
                isFullChatMode
                  ? 'flex-1 min-h-0 w-full flex flex-col'
                  : isInstaller || isMobileView || isFullWidth || (config.device?.mode === 'pc' && config.device?.pc?.wideScreenFullWidth)
                  ? 'w-full min-w-0'
                  : 'max-w-7xl mx-auto min-w-0'
              }
            >
              <LazyModuleErrorBoundary
                activeTab={activeTab}
                onNavigate={tab => navigateTo(tab)}
                onRetryModule={() => setLazyRetryNonce(prev => prev + 1)}
              >
                <Suspense key={`${activeTab}-${lazyRetryNonce}`} fallback={<LoadingSkeleton variant="table" rows={6} />}>
                  {renderContent()}
                </Suspense>
              </LazyModuleErrorBoundary>
            </div>
          </main>
        </div>
      </div>

      {/* Bottom Ergonomic Navigation (hidden during LEAVE_RESTRICTED — no operational tabs shown) */}
      {isLeaveRestricted ? null : isInstaller ? (
        <InstallerBottomNav
          activeTab={activeTab}
          onTabChange={tab => {
            if (tab === 'installer_tasks') {
              setActiveKpiDrilldown(null);
              setInstallerTaskFilter('tugas_baru');
            }
            navigateTo(tab);
          }}
          pendingTasksCount={installerPendingCount}
          unreadMessagesCount={installerUnreadChatCount}
          waPendingCount={installerWaPendingCount}
        />
      ) : currentUser.role === 'leader' ? (
        isMobileView && (
          <LeaderBottomNav
            activeTab={activeLeaderBottomTab}
            onTabChange={tab => {
              navigateTo(tab);
            }}
            unassignedCount={leaderUnassignedCount}
          />
        )
      ) : (
        isMobileView && config.device?.android?.showBottomNavigation !== false && (
          <AndroidBottomNav
            activeTab={activeTab}
            onNavigate={tab => {
              navigateTo(tab);
              if (currentSidebarState === 'expanded') {
                setSidebarState('closed');
              }
            }}
            isMenuOpen={currentSidebarState === 'expanded'}
            onToggleMenu={() => {
              setSidebarState(currentSidebarState === 'expanded' ? 'closed' : 'expanded');
            }}
          />
        )
      )}

      {/* Modals & Offline Alerts */}
      <SessionManagementModal />
      <ChangePasswordModal
        isOpen={Boolean(isChangePasswordModalOpen && isLoggedIn && currentUser?.id && !currentUser?.mustChangePassword)}
        user={currentUser}
        onClose={() => setIsChangePasswordModalOpen(false)}
        onPasswordChanged={applyRotatedPasswordSession}
      />
      <OfflineBanner
        onOpenSyncCenter={currentUser.role === 'super_admin' ? () => navigateTo('offline_sync') : undefined}
      />
      <ConfigConflictModal
        conflict={globalConflict || uiConflict || soundConflict}
        onReloadLatest={async () => {
          if (globalConflict) {
            await resolveGlobalConflict('reload');
          } else if (uiConflict) {
            await resolveUiConflict('reload');
          } else if (soundConflict) {
            await resolveSoundConflict('reload');
          }
        }}
        onForceOverwrite={async () => {
          if (globalConflict) {
            await resolveGlobalConflict('overwrite');
          } else if (uiConflict) {
            await resolveUiConflict('overwrite');
          } else if (soundConflict) {
            await resolveSoundConflict('overwrite');
          }
        }}
        onClose={() => {
          if (globalConflict) clearGlobalConflict();
          else if (uiConflict) clearUiConflict();
          else if (soundConflict) clearSoundConflict();
        }}
      />

      {!isLeaveRestricted && !isLeaveVerificationFailed && isDetailModalOpen && liveSelectedTicket && (
        <Suspense fallback={null}>
          <TicketDetailModal
            ticket={liveSelectedTicket}
            isOpen={isDetailModalOpen}
            defaultTab={detailDefaultTab}
            onClose={() => {
              setIsDetailModalOpen(false);
              setSelectedTicket(null);
            }}
            onApprovedAndClosed={() => {
              setIsDetailModalOpen(false);
              setSelectedTicket(null);
              if (currentUser.role === 'dispatch') {
                navigateTo('dashboard');
              }
            }}
            onOpenWhatsApp={ticket => {
              setIsDetailModalOpen(false);
              handleOpenWhatsAppModal(ticket);
            }}
          />
        </Suspense>
      )}

      {!isLeaveRestricted && !isLeaveVerificationFailed && isWhatsAppModalOpen && whatsAppTicket && (
        <Suspense fallback={null}>
          <WhatsAppSendModal
            ticket={whatsAppTicket}
            isOpen={isWhatsAppModalOpen}
            onClose={() => {
              setIsWhatsAppModalOpen(false);
              setWhatsAppTicket(null);
            }}
          />
        </Suspense>
      )}

      {isInstaller && isAttendanceCleared && !currentUser?.mustChangePassword && !isLeaveRestricted && !isLeaveVerificationFailed && (
        <>
          <InstallerGpsSyncWidget
            onRetryGps={() => void retryInstallerGpsPairing()}
            retryBusy={installerGpsRetryBusy}
          />
          <InstallerGpsFailureDialog
            failure={installerGpsFailure}
            isRetrying={installerGpsRetryBusy}
            onRetry={() => void retryInstallerGpsPairing()}
            onLogout={() => logout()}
            onDismiss={closeInstallerGpsFailureDialog}
          />
        </>
      )}
    </div>
  );
};

export default function App() {
  useEffect(() => {
    try {
      (window as any).__MORAJAWS_MARK_BOOTED__?.();
    } catch {}
  }, []);

  return (
    <ToastProvider>
      <AnimationProvider>
        <OfflineSyncProvider>
          <MoraJawsSoundProvider>
            <AppProvider>
              <UIConfigProvider>
                <MoraJawsErrorBoundary fallbackTitle="Kendala Antarmuka MoraJaws">
                  <MainLayout />
                </MoraJawsErrorBoundary>
              </UIConfigProvider>
            </AppProvider>
          </MoraJawsSoundProvider>
        </OfflineSyncProvider>
      </AnimationProvider>
    </ToastProvider>
  );
}
