import React, { useEffect, useRef } from 'react';
import { normalizeRoleIdentifier } from '../constants/roleNavigationLayout.ts';
import { canAccessVerificationDesk, type Permission } from '../services/authService.ts';
import { resolvePostLoginLandingTab } from './loginLanding.ts';
import type { UserRole } from '../types/index.ts';
import type { StaffAccessMode } from '../types/staffLeave.ts';
import type { DataSyncTabKey } from '../components/database/DataSyncHubView.tsx';

export type SetupHubTargetTab =
  | 'app_config'
  | 'nav_config'
  | 'ui_builder'
  | 'workflows'
  | 'whatsapp'
  | 'sound'
  | 'email_notifications'
  | 'health_logs'
  | 'droplists'
  | 'users'
  | 'roles';

export type GuardedHubType = 'setup' | 'data_sync';

export interface RouteGuardDecision {
  route: string;
  allowed: boolean;
  hub?: GuardedHubType;
  initialTab?: string;
  restrictedTitle?: string;
  restrictedDescription?: string;
  redirectTarget: string;
}

export type RoutePermissionChecker = (permission: Permission) => boolean;

export function getRoleSafeHomeTab(role?: UserRole | string | null): string {
  return resolvePostLoginLandingTab(role);
}

const DATA_SYNC_ROUTE_TO_TAB: Readonly<Record<string, DataSyncTabKey>> = {
  data_sync: 'database_sync',
  database_sync: 'database_sync',
  sheets_sync: 'sheets_sync',
  offline_sync: 'offline_sync'
};

interface SetupRouteRule {
  tab: SetupHubTargetTab;
  label: string;
  check: (role: UserRole, hasPerm: RoutePermissionChecker) => boolean;
}

const SETUP_ROUTE_RULES: Readonly<Record<string, SetupRouteRule>> = {
  setup: {
    tab: 'app_config',
    label: 'Pusat pengaturan',
    check: role => role === 'super_admin' || role === 'dispatch'
  },
  users: {
    tab: 'users',
    label: 'Management User',
    // UserManagementView & /api/admin/users/* hardcode super_admin
    check: role => role === 'super_admin'
  },
  management_role: {
    tab: 'roles',
    label: 'Role & Permission',
    check: role => role === 'super_admin'
  },
  settings: {
    tab: 'app_config',
    label: 'Pengaturan Umum',
    check: role => role === 'super_admin'
  },
  nav_config: {
    tab: 'nav_config',
    label: 'Konfigurasi Menu Navigasi',
    check: role => role === 'super_admin'
  },
  email_notifications: {
    tab: 'email_notifications',
    label: 'Email Notification',
    check: role => role === 'super_admin'
  },
  ui_builder: {
    tab: 'ui_builder',
    label: 'UI Configuration Builder',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('ui_configuration'))
  },
  system_health: {
    tab: 'health_logs',
    label: 'System Health',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('system_health'))
  },
  workflows: {
    tab: 'workflows',
    label: 'Workflow Automation',
    check: role => role === 'super_admin' || role === 'dispatch'
  },
  sound_settings: {
    tab: 'sound',
    label: 'Notifikasi & Audio',
    check: role => role === 'super_admin' || role === 'dispatch'
  },
  droplist_management: {
    tab: 'droplists',
    label: 'Kategori Report',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('setting_droplist'))
  },
  setting_droplist: {
    tab: 'droplists',
    label: 'Kategori Report',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('setting_droplist'))
  },
  setting_droplist_status: {
    tab: 'droplists',
    label: 'Kategori Report',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('setting_droplist'))
  },
  setting_droplist_reason: {
    tab: 'droplists',
    label: 'Kategori Report',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('setting_droplist'))
  },
  setting_droplist_rootcause: {
    tab: 'droplists',
    label: 'Kategori Report',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('setting_droplist'))
  },
  templates: {
    tab: 'whatsapp',
    label: 'Template WhatsApp',
    check: (role, hasPerm) =>
      role === 'super_admin' || (role === 'dispatch' && hasPerm('manage_whatsapp_templates'))
  }
};

/**
 * Evaluates effective route & hub-tab access for direct/hash navigation.
 * Ensures unauthorized roles receive "Akses Dibatasi" instead of falling back
 * into another hub tab or an unrelated screen.
 */
export function evaluateRouteAccess(
  rawRoute: string,
  role: UserRole | string | null | undefined,
  permissionChecker: RoutePermissionChecker,
  accessMode: StaffAccessMode = 'NORMAL'
): RouteGuardDecision {
  const cleanRoute = String(rawRoute || '').replace(/^#/, '').trim().toLowerCase();
  const normRole = normalizeRoleIdentifier(role);

  // Strict temporary allowlist during approved leave for Dispatch & Installer ONLY.
  // Super Admin and Leader are never restricted by this rule.
  if (
    accessMode === 'LEAVE_RESTRICTED' &&
    (normRole === 'dispatch' || normRole === 'installer')
  ) {
    if (cleanRoute === 'my_profile') {
      return {
        route: cleanRoute,
        allowed: true,
        redirectTarget: 'my_profile'
      };
    }
    return {
      route: cleanRoute,
      allowed: false,
      restrictedTitle: 'Akses Operasional Dibatasi (Status Izin/Libur)',
      restrictedDescription:
        'Akun Anda sedang dalam jadwal izin/libur yang disetujui. Hanya menu profil, jadwal pribadi, riwayat cuti/izin, notifikasi pribadi, dan pengaturan akun yang dapat diakses.',
      redirectTarget: 'my_profile'
    };
  }

  const redirectTarget = getRoleSafeHomeTab(normRole);

  if (DATA_SYNC_ROUTE_TO_TAB[cleanRoute]) {
    const syncTab = DATA_SYNC_ROUTE_TO_TAB[cleanRoute];
    if (normRole === 'super_admin') {
      return {
        route: cleanRoute,
        allowed: true,
        hub: 'data_sync',
        initialTab: syncTab,
        redirectTarget
      };
    }
    return {
      route: cleanRoute,
      allowed: false,
      hub: 'data_sync',
      restrictedTitle: 'Akses Dibatasi: Sinkronisasi Data',
      restrictedDescription: `Rute sinkronisasi (${cleanRoute}) hanya tersedia untuk Super Admin. Peran Anda (${normRole}) tidak memiliki izin membuka tab ini.`,
      redirectTarget
    };
  }

  const setupRule = SETUP_ROUTE_RULES[cleanRoute];
  if (setupRule) {
    const isAllowed = setupRule.check(normRole, permissionChecker);
    if (isAllowed) {
      const resolvedInitialTab =
        cleanRoute === 'setup' && normRole === 'dispatch' ? 'workflows' : setupRule.tab;
      return {
        route: cleanRoute,
        allowed: true,
        hub: 'setup',
        initialTab: resolvedInitialTab,
        redirectTarget
      };
    }
    return {
      route: cleanRoute,
      allowed: false,
      hub: 'setup',
      restrictedTitle: `Akses Dibatasi: ${setupRule.label}`,
      restrictedDescription: `Tab hub "${setupRule.label}" (#${cleanRoute}) tidak tersedia untuk peran ${normRole}. Anda akan diarahkan ke beranda operasional aman.`,
      redirectTarget
    };
  }

  if (cleanRoute === 'database_management' || cleanRoute === 'data_deletion') {
    const allowed =
      normRole === 'super_admin' ||
      (normRole === 'dispatch' && permissionChecker('delete_wo_data'));
    if (!allowed) {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Database Application',
        restrictedDescription: `Modul Database Application / Penghapusan Data hanya tersedia untuk Super Admin atau Dispatch dengan izin efektif delete_wo_data. Peran Anda (${normRole}) tidak memiliki otoritas efektif.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'import' || cleanRoute === 'import_excel') {
    if (normRole !== 'super_admin') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Import WO',
        restrictedDescription: `Otoritas modul Import WO di antarmuka saat ini dibatasi khusus untuk Super Admin. Peran Anda (${normRole}) tidak memiliki akses efektif.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'audit_logs' || cleanRoute === 'login_logs' || cleanRoute === 'staff_attendance' || cleanRoute === 'management_data_portal') {
    if (normRole !== 'super_admin') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Khusus Super Admin',
        restrictedDescription: `Rute (${cleanRoute}) hanya tersedia untuk Super Admin. Peran Anda (${normRole}) tidak memiliki izin membuka halaman ini.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'tickets' || cleanRoute === 'wo_management') {
    if (normRole !== 'super_admin' && normRole !== 'dispatch') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Tiket WO',
        restrictedDescription: `Menu Tiket WO hanya tersedia untuk Super Admin dan Dispatch. Peran Anda (${normRole}) tidak memiliki izin.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'contractor_recap' || cleanRoute === 'rekap_laporan' || cleanRoute === 'report_installer') {
    if (normRole !== 'super_admin' && normRole !== 'dispatch' && normRole !== 'leader') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Rekap Total WO per Kontraktor',
        restrictedDescription: `Rekap Total WO hanya tersedia untuk Super Admin, Dispatch, dan Leader. Peran Anda (${normRole}) tidak memiliki izin.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'report_data_wo') {
    if (normRole !== 'super_admin' && normRole !== 'dispatch') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Report WO',
        restrictedDescription: `Menu Report WO hanya tersedia untuk Super Admin dan Dispatch. Peran Anda (${normRole}) tidak memiliki izin.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'history_progress') {
    if (normRole !== 'super_admin' && normRole !== 'dispatch') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Riwayat Progress WO',
        restrictedDescription: `Menu Riwayat Progress WO hanya tersedia untuk Super Admin dan Dispatch. Peran Anda (${normRole}) tidak memiliki izin.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'progress_dashboard') {
    if (normRole !== 'super_admin' && normRole !== 'dispatch' && normRole !== 'leader') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Dashboard Progress WO',
        restrictedDescription: `Dashboard Progress WO hanya tersedia untuk Super Admin, Dispatch, dan Leader. Peran Anda (${normRole}) tidak memiliki izin.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'location_basecamp' || cleanRoute === 'contractors') {
    if (normRole !== 'super_admin' && normRole !== 'dispatch' && normRole !== 'leader') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Kontraktor & Basecamp',
        restrictedDescription: `Modul Kontraktor & Basecamp hanya tersedia untuk Super Admin, Dispatch, dan Leader.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'installer_portal' || cleanRoute === 'installer_tasks') {
    if (normRole !== 'super_admin' && normRole !== 'installer') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Portal Installer',
        restrictedDescription: `Modul Installer hanya tersedia untuk Super Admin dan Installer. Peran Anda (${normRole}) tidak memiliki akses.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'leader_portal' || cleanRoute === 'wo_assignment' || cleanRoute === 'reassign_wo' || cleanRoute === 'quota_settings' || cleanRoute === 'installer_mgmt') {
    if (normRole !== 'super_admin' && normRole !== 'leader') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Portal Leader',
        restrictedDescription: `Modul Leader Area (${cleanRoute}) hanya tersedia untuk Super Admin dan Leader. Peran Anda (${normRole}) tidak memiliki akses.`,
        redirectTarget
      };
    }
  }

  if (cleanRoute === 'form_sameday' && normRole !== 'dispatch') {
    return {
      route: cleanRoute,
      allowed: false,
      restrictedTitle: 'Akses Dibatasi: Form Sameday',
      restrictedDescription: `Form Sameday Express eksklusif untuk peran Dispatch Ops. Peran Anda (${normRole}) tidak memiliki akses.`,
      redirectTarget
    };
  }

  if (cleanRoute === 'verification_desk' && !canAccessVerificationDesk(normRole, permissionChecker)) {
    return {
      route: cleanRoute,
      allowed: false,
      restrictedTitle: 'Akses Dibatasi: Verifikasi',
      restrictedDescription: `Modul Verifikasi hanya tersedia untuk Super Admin dan Dispatch dengan izin efektif.`,
      redirectTarget
    };
  }

  if (cleanRoute === 'schedule' || cleanRoute === 'schedule_calendar') {
    return {
      route: cleanRoute,
      allowed: false,
      restrictedTitle: 'Akses Dibatasi: Menu Schedule Dihapus',
      restrictedDescription: 'Menu Schedule telah dihapus pada navigasi terbaru. Anda diarahkan ke beranda operasional.',
      redirectTarget
    };
  }

  if (
    cleanRoute === 'dashboard' ||
    cleanRoute === 'monitoring_maps' ||
    cleanRoute === 'overdue_wo' ||
    cleanRoute === 'sla_monitoring' ||
    cleanRoute === 'staff_leave_schedule'
  ) {
    if (normRole !== 'super_admin' && normRole !== 'dispatch' && normRole !== 'leader') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Halaman Operasional Non-Teknisi',
        restrictedDescription: `Halaman (${cleanRoute}) hanya tersedia untuk Super Admin, Dispatch, dan Leader. Peran Anda (${normRole}) tidak memiliki akses.`,
        redirectTarget
      };
    }
    return {
      route: cleanRoute,
      allowed: true,
      redirectTarget
    };
  }

  if (
    cleanRoute === 'installer_dashboard' ||
    cleanRoute === 'installer_whatsapp' ||
    cleanRoute === 'whatsapp' ||
    cleanRoute === 'installer_chat'
  ) {
    if (normRole !== 'installer') {
      return {
        route: cleanRoute,
        allowed: false,
        restrictedTitle: 'Akses Dibatasi: Khusus Portal Installer',
        restrictedDescription: `Halaman (${cleanRoute}) hanya tersedia untuk peran Installer. Peran Anda (${normRole}) tidak memiliki akses.`,
        redirectTarget
      };
    }
    return {
      route: cleanRoute,
      allowed: true,
      redirectTarget
    };
  }

  if (
    cleanRoute === 'contact_centre' ||
    cleanRoute === 'live_chat' ||
    cleanRoute === 'my_profile'
  ) {
    if (
      normRole === 'super_admin' ||
      normRole === 'dispatch' ||
      normRole === 'leader' ||
      normRole === 'installer'
    ) {
      return {
        route: cleanRoute,
        allowed: true,
        redirectTarget
      };
    }
  }

  // Known explicit routes that already passed their role guards above
  const EXPLICIT_GUARDED_ROUTES = new Set([
    'database_management',
    'data_deletion',
    'import',
    'import_excel',
    'audit_logs',
    'login_logs',
    'staff_attendance',
    'management_data_portal',
    'tickets',
    'wo_management',
    'contractor_recap',
    'rekap_laporan',
    'report_installer',
    'report_data_wo',
    'history_progress',
    'progress_dashboard',
    'location_basecamp',
    'contractors',
    'installer_portal',
    'installer_tasks',
    'leader_portal',
    'wo_assignment',
    'reassign_wo',
    'quota_settings',
    'installer_mgmt',
    'form_sameday',
    'verification_desk'
  ]);

  if (EXPLICIT_GUARDED_ROUTES.has(cleanRoute)) {
    return {
      route: cleanRoute,
      allowed: true,
      redirectTarget
    };
  }

  // Fail closed on unknown routes
  return {
    route: cleanRoute,
    allowed: false,
    restrictedTitle: 'Akses Dibatasi: Rute Tidak Dikenal',
    restrictedDescription: `Rute "${cleanRoute || '-'}" tidak terdaftar atau tidak diizinkan untuk peran Anda (${normRole}).`,
    redirectTarget
  };
}

export interface RestrictedAccessViewProps {
  title?: string;
  description: React.ReactNode;
  redirectTarget: string;
  onRedirect?: (target: string) => void;
  delayMs?: number;
  routeId?: string;
}

export const RestrictedAccessView: React.FC<RestrictedAccessViewProps> = ({
  title = 'Akses Dibatasi',
  description,
  redirectTarget,
  onRedirect,
  delayMs = 1500,
  routeId
}) => {
  const onRedirectRef = useRef(onRedirect);
  onRedirectRef.current = onRedirect;
  const hasOnRedirect = Boolean(onRedirect);

  useEffect(() => {
    if (!hasOnRedirect || delayMs <= 0) return;
    const timer = window.setTimeout(() => {
      onRedirectRef.current?.(redirectTarget);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [redirectTarget, hasOnRedirect, delayMs]);

  return (
    <div
      data-testid="route-access-restricted"
      data-route={routeId || ''}
      className="p-8 text-center bg-white dark:bg-[#1E1238] rounded-2xl border-2 border-rose-300 dark:border-[#BA1A1A]/60 shadow-md max-w-lg mx-auto my-12 space-y-3"
    >
      <div className="w-12 h-12 bg-rose-100 dark:bg-[#480123]/80 text-rose-600 dark:text-[#FFDAD6] rounded-full flex items-center justify-center mx-auto font-bold text-lg">
        ✕
      </div>
      <h3 className="font-bold text-[var(--theme-text-primary)] dark:text-white text-base">
        {title}
      </h3>
      <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">{description}</p>
      {onRedirect && (
        <button
          type="button"
          onClick={() => onRedirect(redirectTarget)}
          className="mt-2 inline-flex items-center px-4 py-2 rounded-xl text-xs font-bold bg-[var(--theme-primary)] text-white hover:opacity-95 cursor-pointer"
        >
          Kembali ke Beranda
        </button>
      )}
    </div>
  );
};

export interface GuardedHubRouteProps {
  route: string;
  role: UserRole | string | null | undefined;
  hasPermission: RoutePermissionChecker;
  onRedirect?: (target: string) => void;
  renderSetupHub: (initialTab: SetupHubTargetTab) => React.ReactNode;
  renderDataSyncHub: (initialTab: DataSyncTabKey) => React.ReactNode;
}

export const GuardedHubRoute: React.FC<GuardedHubRouteProps> = ({
  route,
  role,
  hasPermission,
  onRedirect,
  renderSetupHub,
  renderDataSyncHub
}) => {
  const decision = evaluateRouteAccess(route, role, hasPermission);
  if (!decision.allowed) {
    return (
      <RestrictedAccessView
        routeId={decision.route}
        title={decision.restrictedTitle || 'Akses Dibatasi'}
        description={
          decision.restrictedDescription ||
          'Anda tidak memiliki hak akses untuk membuka halaman hub ini.'
        }
        redirectTarget={decision.redirectTarget}
        onRedirect={onRedirect}
      />
    );
  }
  if (decision.hub === 'data_sync') {
    return <>{renderDataSyncHub((decision.initialTab || 'database_sync') as DataSyncTabKey)}</>;
  }
  if (decision.hub === 'setup') {
    return <>{renderSetupHub((decision.initialTab || 'app_config') as SetupHubTargetTab)}</>;
  }
  return null;
};
