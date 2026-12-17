import type {
  NavCategoryConfig,
  NavigationConfigDoc,
  NavSubmenuItem,
  StandaloneMenuItem,
  UserRole
} from '../types/index.ts';
import {
  buildRoleNavigationWorkspace,
  normalizeRoleIdentifier,
  type RoleResolvedSidebarModel
} from '../constants/roleNavigationLayout.ts';
import { canAccessVerificationDesk, type Permission } from '../services/authService.ts';
import { isRemovedScheduleMenu, FASE_1D_MENU_LABELS, migrateLegacyMenuLabel } from './navigationDocSanitizer.ts';
import type { WorkspaceCategoryWithSubmenus } from '../components/layout/sidebar/SidebarTypes.ts';

export { FASE_1D_MENU_LABELS, migrateLegacyMenuLabel };

export interface DispatchScreenApiMismatchEntry {
  permission: Permission;
  menuId: string;
  sidebarStatus: 'hidden';
  reason: string;
}

/**
 * 4 dispatch permissions that exist in RBAC config/audit but whose underlying
 * screen and/or backend API still reject dispatch. Hidden from Sidebar in Fase 1E
 * pending Product Owner decision on whether to unlock UI/API or remove the permissions.
 */
export const DISPATCH_REJECTED_BY_SCREEN_OR_API_PERMISSIONS: readonly DispatchScreenApiMismatchEntry[] = [
  {
    permission: 'database_management',
    menuId: 'database_management',
    sidebarStatus: 'hidden',
    reason:
      'DatabaseManagementView only grants dispatch when delete_wo_data is active; backend requireManagementData & backup endpoints require super_admin.'
  },
  {
    permission: 'view_audit_logs',
    menuId: 'audit_logs',
    sidebarStatus: 'hidden',
    reason:
      'AuditLogViewer (UI) and requireAuditLogViewer (/api/audit-logs, server.ts) both hardcode role === super_admin.'
  },
  {
    permission: 'manage_users',
    menuId: 'users',
    sidebarStatus: 'hidden',
    reason:
      'UserManagementView (UI) and /api/admin/users/* (requireSuperAdmin) both hardcode role === super_admin; users is also a SetupHubView tab.'
  },
  {
    permission: 'import_data',
    menuId: 'import',
    sidebarStatus: 'hidden',
    reason:
      'TextToTableImporter (UI) hardcodes currentUser.role === super_admin (even though backend requireImportPermission checks dispatch import_data).'
  }
];

/**
 * Product Owner RBAC findings documented without UI/API modification (Fase 1F).
 */
export interface ProductOwnerRbacFinding {
  id: string;
  area: string;
  uiSurface: string;
  backendEndpoint: string;
  summary: string;
  actionStatus: 'reported_for_po_decision_do_not_fix';
}

export const PRODUCT_OWNER_RBAC_FINDINGS: readonly ProductOwnerRbacFinding[] = [
  {
    id: 'droplists_dispatch_read_vs_global_post_403',
    area: 'Kategori Report (droplists)',
    uiSurface: 'SetupHubView tab "droplists" (Kategori Report) terbuka untuk role dispatch',
    backendEndpoint: 'POST /api/config/global (server.ts requireSuperAdmin)',
    summary:
      'Tab droplists (Kategori Report) terbuka untuk dispatch di SetupHubView, tetapi /api/config/global menolak simpan dari non-super_admin.',
    actionStatus: 'reported_for_po_decision_do_not_fix'
  }
];

/**
 * Items that are ONLY tabs inside SetupHubView (no standalone screen of their own).
 * Excluded from sidebar workspace in Fase 1E/1F; consolidated under "Pusat pengaturan" (setup).
 */
export const SETUP_HUB_ONLY_MENU_IDS = new Set<string>([
  'droplist_management',
  'setting_droplist',
  'workflows',
  'sound_settings',
  'nav_config',
  'ui_builder',
  'system_health',
  'users',
  'management_role',
  'email_notifications',
  'templates'
]);

const DASHBOARD_CANONICAL_LABELS = new Set([
  'dashboard',
  'dashboard monitoring',
  'dashboard leader'
]);

/**
 * Resolves the effective sidebar display label for a role (including Leader's "Dashboard Leader").
 */
export function resolveMenuDisplayLabel(
  menuId: string,
  currentLabel?: string,
  role?: UserRole | string | null
): string {
  const normalizedRole = normalizeRoleIdentifier(role);
  const cleanId = String(menuId || '').trim().toLowerCase();
  const trimmed = String(currentLabel || '').trim();

  if (cleanId === 'dashboard' && normalizedRole === 'leader') {
    if (!trimmed || DASHBOARD_CANONICAL_LABELS.has(trimmed.toLowerCase())) {
      return 'Dashboard Leader';
    }
    return trimmed;
  }

  return migrateLegacyMenuLabel(cleanId, trimmed);
}

/**
 * Search aliases so legacy labels and consolidated SetupHub tabs stay searchable in Sidebar.
 */
export const MENU_SEARCH_ALIASES: Readonly<Record<string, string[]>> = {
  dashboard: ['dashboard monitoring', 'dashboard leader', 'home', 'beranda'],
  tickets: ['ticket myrepublic', 'work order', 'wo', 'wo_management', 'wo management', 'tiket wo'],
  contact_centre: ['contact centre', 'live chat', 'livechat', 'live_chat', 'chat', 'pesan'],
  overdue_wo: ['overdue wo', 'terlambat', 'telat', 'jatuh tempo', 'overdue'],
  verification_desk: ['antrean verifikasi', 'verifikasi qc', 'qc desk', 'verification desk', 'verifikasi'],
  import: ['import data wo', 'import excel', 'import_excel', 'import wo', 'impor'],
  form_sameday: ['form sameday', 'form sameday express', 'express', 'sameday'],
  report_data_wo: ['report data wo', 'laporan wo', 'report wo'],
  wo_assignment: ['leader portal', 'leader_portal', 'dashboard leader', 'assign wo', 'penugasan wo', 'bagi tugas'],
  reassign_wo: ['reassign wo', 'pindah tugas', 'alihkan wo'],
  progress_dashboard: ['dashboard progress wo', 'progres wo', 'kemajuan wo'],
  contractor_recap: [
    'rekap total wo per kontraktor',
    'rekap laporan',
    'rekap_laporan',
    'rekap kontraktor',
    'report installer',
    'report_installer'
  ],
  history_progress: ['riwayat progress wo', 'history progress', 'history_progress', 'riwayat progres'],
  location_basecamp: ['kontraktor & basecamp', 'basecamp', 'contractors', 'lokasi kontraktor', 'mitra'],
  monitoring_maps: ['monitoring maps', 'peta lapangan', 'peta', 'lokasi teknisi', 'gps'],
  sla_monitoring: ['monitoring sla kontraktor & vendor', 'sla', 'kepatuhan sla'],
  quota_settings: ['pengaturan kuota', 'kuota harian', 'quota'],
  installer_mgmt: ['management installer', 'teknisi', 'pendaftaran teknisi', 'daftar installer'],
  report_installer: ['report installer', 'rekap total wo per kontraktor', 'contractor recap', 'laporan teknisi', 'kinerja teknisi'],
  staff_leave_schedule: ['jadwal', 'cuti & jadwal staf', 'cuti', 'jadwal libur', 'izin staf'],
  database_management: ['database application', 'data deletion', 'data_deletion', 'hapus data', 'cadangan database'],
  data_sync: ['sinkronisasi data', 'database sync', 'database_sync', 'offline sync', 'offline_sync', 'google sheets sync', 'sheets_sync', 'sinkronisasi'],
  management_data_portal: ['audit kualitas data & backup', 'management data portal', 'management_data_portal', 'backup data', 'kualitas data'],
  audit_logs: ['audit log & history', 'audit trail', 'riwayat aktivitas', 'log audit'],
  login_logs: ['login log', 'riwayat sesi login', 'sesi masuk'],
  staff_attendance: ['absensi & monitoring staf', 'absensi', 'kehadiran staf'],
  setup: [
    'app setting',
    'pusat pengaturan',
    'pengaturan',
    'pengaturan umum',
    'settings',
    'administrasi sistem',
    'setting',
    'droplist',
    'setting_droplist',
    'setting droplist',
    'kategori report',
    'workflows',
    'workflow automation',
    'sound',
    'sound_settings',
    'notifikasi & audio',
    'notifikasi',
    'navigasi',
    'nav config',
    'ui builder',
    'system health',
    'kesehatan sistem',
    'management user',
    'users',
    'management role',
    'email notification',
    'whatsapp',
    'whatsapp templates',
    'template whatsapp',
    'templates'
  ]
};

export const GROUP_SEARCH_ALIASES: Readonly<Record<string, string[]>> = {
  work_order_ops: ['operasi work order', 'work order operations'],
  contractor_field_ops: ['kontraktor & lapangan', 'contractor & field operations', 'contractor & area'],
  reports_analytics: ['laporan & analitik', 'reports & analytics'],
  database_integrity: ['database', 'database & data integrity'],
  system_admin: ['administrasi sistem', 'system administration', 'app setting'],
  leader_team_quota: ['tim & kuota', 'team & quota'],
  leader_field_monitoring: ['pantauan lapangan', 'field monitoring']
};

export function doesMenuMatchSearch(
  item: { id?: string; label?: string },
  query: string,
  groupName?: string,
  groupId?: string
): boolean {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return false;
  const cleanId = String(item.id || '').trim().toLowerCase();
  const cleanLabel = String(item.label || '').trim().toLowerCase();
  const cleanGroup = String(groupName || '').trim().toLowerCase();
  const cleanGroupId = String(groupId || '').trim();

  if (cleanLabel.includes(q) || cleanId.includes(q) || (cleanGroup && cleanGroup.includes(q))) {
    return true;
  }
  const groupAliases = cleanGroupId ? GROUP_SEARCH_ALIASES[cleanGroupId] : undefined;
  if (Array.isArray(groupAliases) && groupAliases.some(alias => alias.includes(q))) {
    return true;
  }
  const aliases = MENU_SEARCH_ALIASES[cleanId];
  return Array.isArray(aliases) ? aliases.some(alias => alias.includes(q)) : false;
}

export type PermissionChecker = (permission: Permission) => boolean;

/**
 * Single production rule for effective Sidebar menu access.
 * Must reflect what the user can actually open and use in the UI + API (no dead/403 sidebar links).
 */
export function canAccessSidebarMenuId(
  menuId: string,
  role: UserRole | string | null | undefined,
  permissionChecker: PermissionChecker
): boolean {
  const normRole = normalizeRoleIdentifier(role);
  const cleanId = String(menuId || '').trim().toLowerCase();

  if (!cleanId || normRole === 'installer') {
    return false;
  }

  // Hub-only items are never shown in sidebar workspace (consolidated under Pusat pengaturan)
  if (SETUP_HUB_ONLY_MENU_IDS.has(cleanId)) {
    return false;
  }

  if (cleanId === 'tickets' || cleanId === 'wo_management') {
    return normRole === 'super_admin' || normRole === 'dispatch';
  }
  if (cleanId === 'verification_desk') {
    return canAccessVerificationDesk(normRole, permissionChecker);
  }
  if (cleanId === 'overdue_wo') {
    return normRole === 'super_admin' || normRole === 'dispatch' || normRole === 'leader';
  }
  if (cleanId === 'quota_settings') {
    return normRole === 'super_admin' || normRole === 'leader';
  }
  if (cleanId === 'wo_assignment' || cleanId === 'reassign_wo' || cleanId === 'leader_portal') {
    return normRole === 'super_admin' || normRole === 'leader';
  }
  if (cleanId === 'report_data_wo' || cleanId === 'history_progress') {
    return normRole === 'super_admin' || normRole === 'dispatch';
  }
  if (
    cleanId === 'contractor_recap' ||
    cleanId === 'rekap_laporan' ||
    cleanId === 'report_installer'
  ) {
    return normRole === 'super_admin' || normRole === 'dispatch' || normRole === 'leader';
  }
  if (
    cleanId === 'staff_attendance' ||
    cleanId === 'login_logs' ||
    cleanId === 'data_sync' ||
    cleanId === 'database_sync' ||
    cleanId === 'offline_sync' ||
    cleanId === 'sheets_sync' ||
    cleanId === 'management_data_portal' ||
    cleanId === 'audit_logs' ||
    cleanId === 'import' ||
    cleanId === 'import_excel'
  ) {
    // Hidden from dispatch even if view_audit_logs / import_data are toggled:
    // AuditLogViewer + /api/audit-logs and TextToTableImporter reject dispatch.
    return normRole === 'super_admin';
  }
  if (cleanId === 'database_management' || cleanId === 'data_deletion') {
    // Hidden from dispatch if only database_management is granted (screen & /api/deletion/* require delete_wo_data).
    return (
      normRole === 'super_admin' ||
      (normRole === 'dispatch' && permissionChecker('delete_wo_data'))
    );
  }
  if (cleanId === 'setup') {
    return normRole === 'super_admin' || normRole === 'dispatch';
  }
  if (cleanId === 'form_sameday') {
    return normRole === 'dispatch';
  }
  if (cleanId === 'staff_leave_schedule') {
    return normRole === 'super_admin' || normRole === 'dispatch' || normRole === 'leader';
  }
  if (cleanId === 'installer_mgmt') {
    return normRole === 'super_admin' || normRole === 'leader';
  }

  return true;
}

export interface SidebarDocInput {
  categories?: NavCategoryConfig[] | null;
  standaloneMenus?: StandaloneMenuItem[] | null;
  submenuItems?: NavSubmenuItem[] | null;
}

/**
 * Single production workspace resolver shared verbatim by Sidebar.tsx and all unit/SSR tests.
 */
export function resolveSidebarMenuWorkspace(
  doc: SidebarDocInput,
  role: UserRole | string | null | undefined,
  permissionChecker: PermissionChecker
): RoleResolvedSidebarModel<StandaloneMenuItem, WorkspaceCategoryWithSubmenus> {
  const userRole = normalizeRoleIdentifier(role);
  if (userRole === 'installer') {
    return buildRoleNavigationWorkspace([], [], userRole);
  }

  const rawStandalone = Array.isArray(doc?.standaloneMenus) ? doc.standaloneMenus : [];
  const rawCategories = Array.isArray(doc?.categories) ? doc.categories : [];
  const rawSubmenus = Array.isArray(doc?.submenuItems) ? doc.submenuItems : [];

  // 1. Standalone Main Menus
  const list: StandaloneMenuItem[] = rawStandalone.map(m => (m ? { ...m } : m));

  if (
    !list.some(m => m && m.id === 'verification_desk') &&
    (userRole === 'super_admin' || userRole === 'dispatch')
  ) {
    const legacySub = rawSubmenus.find(s => s && s.id === 'verification_desk');
    list.push({
      id: 'verification_desk',
      label: legacySub?.label || FASE_1D_MENU_LABELS.verification_desk,
      icon: legacySub?.icon || 'Inbox',
      order: 5,
      visible: legacySub?.visible !== undefined ? legacySub.visible : true,
      roles:
        Array.isArray(legacySub?.roles) && legacySub.roles.length > 0
          ? legacySub.roles
          : ['super_admin', 'dispatch']
    });
  }

  const existingOverdueWo = list.find(m => m && m.id === 'overdue_wo');
  if (!existingOverdueWo && (userRole === 'super_admin' || userRole === 'dispatch' || userRole === 'leader')) {
    list.push({
      id: 'overdue_wo',
      label: 'Overdue WO',
      icon: 'AlertTriangle',
      order: 4,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    });
  } else if (existingOverdueWo && String(existingOverdueWo.label || '').trim() === 'OVERDUE WO') {
    existingOverdueWo.label = 'Overdue WO';
  }

  const filteredStandalone = list
    .filter(item => {
      if (!item || item.visible === false) return false;
      const itemId = String(item.id || '').trim().toLowerCase();
      if (!itemId) return false;
      if (isRemovedScheduleMenu(itemId, item.label)) {
        return false;
      }
      if (SETUP_HUB_ONLY_MENU_IDS.has(itemId)) {
        return false;
      }
      if (itemId === 'database_management') {
        return canAccessSidebarMenuId('database_management', userRole, permissionChecker);
      }
      if (
        Array.isArray(item.roles) &&
        item.roles.length > 0 &&
        !item.roles.includes(userRole)
      ) {
        return false;
      }
      return canAccessSidebarMenuId(itemId, userRole, permissionChecker);
    })
    .map(item => ({
      ...item,
      label: resolveMenuDisplayLabel(item.id, item.label, userRole)
    }))
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  // 2. Workspace Accordion Categories
  const isDispatchOrLeader = userRole === 'dispatch' || userRole === 'leader';
  const filteredCategoriesWithSubmenus: WorkspaceCategoryWithSubmenus[] = [...rawCategories]
    .filter(cat => {
      if (!cat || cat.isActive === false) return false;
      const catId = String(cat.id || '').toLowerCase();
      const catName = String(cat.name || '').toLowerCase();
      if (
        isDispatchOrLeader &&
        (catId === 'cat_installer' || catId === 'installer' || catName.includes('installer'))
      ) {
        return false;
      }
      if (
        userRole === 'leader' &&
        (catId === 'menu_tambahan' ||
          catId === 'cat_tambahan' ||
          catId === 'system_admin' ||
          catId.includes('setting') ||
          catName.includes('setting') ||
          catName.includes('menu tambahan') ||
          catName === 'setup')
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(cat => {
      const catId = String(cat.id || '');
      const matchingSubmenus = rawSubmenus
        .filter(sub => {
          if (!sub || String(sub.categoryId || '') !== catId) return false;
          if (sub.visible === false) return false;
          const subId = String(sub.id || '').trim().toLowerCase();
          const subCatId = String(sub.categoryId || '').trim().toLowerCase();
          if (!subId) return false;
          if (
            isRemovedScheduleMenu(subId, sub.label) ||
            subId === 'verification_desk'
          ) {
            return false;
          }
          if (SETUP_HUB_ONLY_MENU_IDS.has(subId)) {
            return false;
          }
          if (
            userRole === 'dispatch' &&
            (subCatId === 'installer' ||
              subId === 'installer_mgmt')
          ) {
            return false;
          }
          if (
            userRole === 'leader' &&
            (subId === 'offline_sync' ||
              subId === 'setup' ||
              (subId !== 'quota_settings' && subId.includes('setting')))
          ) {
            return false;
          }
          if (subId === 'database_management') {
            return canAccessSidebarMenuId('database_management', userRole, permissionChecker);
          }
          if (
            Array.isArray(sub.roles) &&
            sub.roles.length > 0 &&
            !sub.roles.includes(userRole)
          ) {
            return false;
          }
          return canAccessSidebarMenuId(subId, userRole, permissionChecker);
        })
        .map(sub => ({
          ...sub,
          label: resolveMenuDisplayLabel(sub.id, sub.label, userRole)
        }))
        .sort((a, b) => (a.order || 0) - (b.order || 0));

      return {
        ...cat,
        submenus: matchingSubmenus
      };
    })
    .filter(cat => cat.submenus.length > 0);

  return buildRoleNavigationWorkspace(
    filteredStandalone,
    filteredCategoriesWithSubmenus,
    userRole
  );
}
