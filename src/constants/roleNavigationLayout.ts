import { UserRole } from '../types/index.ts';

export type NavColorCategoryKey =
  | 'dashboard'
  | 'tickets'
  | 'contact'
  | 'overdue'
  | 'wo_ops'
  | 'contractor'
  | 'installer_mgmt'
  | 'monitoring_maps'
  | 'reports'
  | 'database'
  | 'admin';
import {
  buildFloatingSidebarWorkspace,
  type FloatingSidebarModel,
  type SidebarCategoryBase,
  type SidebarMenuBase
} from '../utils/uiLayoutHelpers.ts';

export type RoleNavigationGroupRule =
  | 'all_accordion'
  | 'accordion_min_2'
  | 'isolated_no_sidebar';

export interface RoleNavigationGroupConfig {
  id: string;
  name: string;
  icon: string;
  colorKey: NavColorCategoryKey;
  order: number;
  menuIds: string[];
}

export interface RoleNavigationLayoutConfig {
  role: UserRole;
  hasSidebar: boolean;
  groupRule: RoleNavigationGroupRule;
  mainMenuIds: string[];
  groups: RoleNavigationGroupConfig[];
}

export type RoleWorkspaceCategory<
  TCategory extends SidebarCategoryBase = SidebarCategoryBase
> = TCategory & {
  colorKey?: NavColorCategoryKey;
  displayMode: 'accordion' | 'standalone';
};

export interface RoleStandaloneWorkspaceItem<
  TSub extends SidebarMenuBase = SidebarMenuBase
> {
  categoryId: string;
  categoryName: string;
  colorKey?: NavColorCategoryKey;
  item: TSub;
}

export interface RoleResolvedSidebarModel<
  TStandalone extends SidebarMenuBase = SidebarMenuBase,
  TCategory extends SidebarCategoryBase = SidebarCategoryBase
> {
  hasSidebar: boolean;
  groupRule: RoleNavigationGroupRule;
  mainMenus: TStandalone[];
  workspaceCategories: Array<RoleWorkspaceCategory<TCategory>>;
  accordionCategories: Array<RoleWorkspaceCategory<TCategory>>;
  standaloneWorkspaceItems: Array<
    RoleStandaloneWorkspaceItem<TCategory['submenus'][number]>
  >;
}

const CANONICAL_DEFAULT_CATEGORY_NAMES: Record<string, string> = {
  work_order_ops: 'Operasi Work Order',
  contractor_field_ops: 'Kontraktor & lapangan',
  reports_analytics: 'Laporan & analitik',
  database_integrity: 'Database',
  system_admin: 'Administrasi sistem'
};

const LEGACY_ENGLISH_CATEGORY_NAMES: Record<string, string> = {
  work_order_ops: 'Work Order Operations',
  contractor_field_ops: 'Contractor & Field Operations',
  reports_analytics: 'Reports & Analytics',
  database_integrity: 'Database & Data Integrity',
  system_admin: 'System Administration'
};

export const ROLE_NAVIGATION_LAYOUTS: Record<UserRole, RoleNavigationLayoutConfig> = {
  super_admin: {
    role: 'super_admin',
    hasSidebar: true,
    groupRule: 'accordion_min_2',
    mainMenuIds: [
      'dashboard',
      'tickets',
      'contact_centre',
      'overdue_wo',
      'verification_desk'
    ],
    groups: [
      {
        id: 'work_order_ops',
        name: 'Operasi Work Order',
        icon: 'ClipboardList',
        colorKey: 'wo_ops',
        order: 1,
        menuIds: ['wo_assignment', 'reassign_wo', 'import']
      },
      {
        id: 'contractor_field_ops',
        name: 'Kontraktor & lapangan',
        icon: 'Building2',
        colorKey: 'contractor',
        order: 2,
        menuIds: [
          'location_basecamp',
          'monitoring_maps',
          'installer_mgmt',
          'quota_settings',
          'staff_leave_schedule',
          'staff_attendance'
        ]
      },
      {
        id: 'reports_analytics',
        name: 'Laporan & analitik',
        icon: 'BarChart3',
        colorKey: 'reports',
        order: 3,
        menuIds: [
          'report_data_wo',
          'contractor_recap',
          'history_progress',
          'sla_monitoring',
          'progress_dashboard'
        ]
      },
      {
        id: 'database_integrity',
        name: 'Database',
        icon: 'Database',
        colorKey: 'database',
        order: 4,
        menuIds: ['database_management', 'data_sync', 'management_data_portal']
      },
      {
        id: 'system_admin',
        name: 'Administrasi sistem',
        icon: 'Sliders',
        colorKey: 'admin',
        order: 5,
        menuIds: ['setup', 'audit_logs', 'login_logs']
      }
    ]
  },

  dispatch: {
    role: 'dispatch',
    hasSidebar: true,
    groupRule: 'accordion_min_2',
    mainMenuIds: [
      'dashboard',
      'tickets',
      'contact_centre',
      'overdue_wo',
      'verification_desk'
    ],
    groups: [
      {
        id: 'work_order_ops',
        name: 'Operasi Work Order',
        icon: 'ClipboardList',
        colorKey: 'wo_ops',
        order: 1,
        menuIds: ['form_sameday']
      },
      {
        id: 'contractor_field_ops',
        name: 'Kontraktor & lapangan',
        icon: 'Building2',
        colorKey: 'contractor',
        order: 2,
        menuIds: [
          'location_basecamp',
          'monitoring_maps',
          'staff_leave_schedule'
        ]
      },
      {
        id: 'reports_analytics',
        name: 'Laporan & analitik',
        icon: 'BarChart3',
        colorKey: 'reports',
        order: 3,
        menuIds: [
          'report_data_wo',
          'contractor_recap',
          'history_progress',
          'sla_monitoring',
          'progress_dashboard'
        ]
      },
      {
        id: 'database_integrity',
        name: 'Database',
        icon: 'Database',
        colorKey: 'database',
        order: 4,
        menuIds: ['database_management', 'data_deletion']
      },
      {
        id: 'system_admin',
        name: 'Administrasi sistem',
        icon: 'Sliders',
        colorKey: 'admin',
        order: 5,
        menuIds: ['setup']
      }
    ]
  },

  leader: {
    role: 'leader',
    hasSidebar: true,
    groupRule: 'accordion_min_2',
    mainMenuIds: ['dashboard', 'wo_assignment', 'overdue_wo', 'contact_centre'],
    groups: [
      {
        id: 'leader_team_quota',
        name: 'Tim & kuota',
        icon: 'Users2',
        colorKey: 'contractor',
        order: 1,
        menuIds: ['reassign_wo', 'installer_mgmt', 'quota_settings', 'staff_leave_schedule']
      },
      {
        id: 'leader_field_monitoring',
        name: 'Pantauan lapangan',
        icon: 'Map',
        colorKey: 'monitoring_maps',
        order: 2,
        menuIds: [
          'progress_dashboard',
          'contractor_recap',
          'location_basecamp',
          'monitoring_maps',
          'sla_monitoring'
        ]
      }
    ]
  },

  installer: {
    role: 'installer',
    hasSidebar: false,
    groupRule: 'isolated_no_sidebar',
    mainMenuIds: [],
    groups: []
  }
};

export function normalizeRoleIdentifier(role?: string | null): UserRole {
  const norm = String(role || '').trim().toLowerCase();
  if (norm === 'super_admin') return 'super_admin';
  if (norm === 'dispatch') return 'dispatch';
  if (norm === 'leader') return 'leader';
  return 'installer';
}

export function getRoleNavigationLayoutConfig(
  role?: string | null
): RoleNavigationLayoutConfig {
  const normalizedRole = normalizeRoleIdentifier(role);
  return ROLE_NAVIGATION_LAYOUTS[normalizedRole];
}

function resolveGroupDisplayName(
  catId: string,
  persistedName: string | undefined,
  defaultRoleGroupName: string
): string {
  const cleanPersisted = String(persistedName || '').trim();
  const canonicalName = CANONICAL_DEFAULT_CATEGORY_NAMES[catId];
  const legacyEnglishName = LEGACY_ENGLISH_CATEGORY_NAMES[catId];
  if (!cleanPersisted || cleanPersisted === catId) {
    return defaultRoleGroupName;
  }
  const lower = cleanPersisted.toLowerCase();
  // Preserve explicit non-canonical custom group labels edited in Navigation Config,
  // while migrating canonical English or Indonesian defaults to defaultRoleGroupName.
  if (
    (canonicalName && lower === canonicalName.toLowerCase()) ||
    (legacyEnglishName && lower === legacyEnglishName.toLowerCase())
  ) {
    return defaultRoleGroupName;
  }
  return cleanPersisted;
}

const LEGACY_SYNC_SUBMENU_IDS = new Set(['database_sync', 'offline_sync', 'sheets_sync']);
const LEADER_CANONICAL_SOURCE_CATS = new Set([
  'work_order_ops',
  'contractor_field_ops',
  'reports_analytics'
]);
const LEADER_TEAM_QUOTA_IDS = new Set([
  'reassign_wo',
  'installer_mgmt',
  'quota_settings',
  'staff_leave_schedule'
]);

/**
 * Projects an already RBAC-filtered sidebar workspace onto the role's layout config:
 * - Preserves all existing visibility & permission exclusions (never adds forbidden items).
 * - Orders main menus, groups, and submenus according to the role's default layout.
 * - For leader: promotes canonical Assign WO (`wo_assignment`, merged with duplicate `leader_portal`)
 *   into Main Navigation and groups canonical Leader submenus into `Tim & kuota` and
 *   `Pantauan lapangan`, without moving items from custom admin categories.
 * - Attaches group name, icon, and colorKey metadata cleanly without mutating persisted DB configs.
 * - Hides empty groups.
 * - Enforces accordion rules:
 *   - super_admin, dispatch & leader: groups with >= 2 visible menus use accordion; groups with 1 visible menu become standalone.
 *   - installer: isolated with no sidebar.
 */
export function applyRoleNavigationLayout<
  TStandalone extends SidebarMenuBase,
  TCategory extends SidebarCategoryBase
>(
  workspace: FloatingSidebarModel<TStandalone, TCategory>,
  role?: string | null
): RoleResolvedSidebarModel<TStandalone, TCategory> {
  const normalizedRole = normalizeRoleIdentifier(role);
  const layout = getRoleNavigationLayoutConfig(normalizedRole);

  if (!layout.hasSidebar || layout.groupRule === 'isolated_no_sidebar') {
    return {
      hasSidebar: false,
      groupRule: 'isolated_no_sidebar',
      mainMenus: [],
      workspaceCategories: [],
      accordionCategories: [],
      standaloneWorkspaceItems: []
    };
  }

  const mainOrderIndex = new Map<string, number>(
    layout.mainMenuIds.map((id, idx) => [id, idx])
  );
  const mainMenus: TStandalone[] = [...(workspace.mainMenus || [])].filter(
    item => Boolean(item && item.id && item.visible !== false)
  );
  const mainMenuSeen = new Set<string>(mainMenus.map(m => m.id));

  const roleGroupMap = new Map<string, RoleNavigationGroupConfig>(
    layout.groups.map(group => [group.id, group])
  );

  const pushWorkspaceCategory = (
    targetList: Array<RoleWorkspaceCategory<TCategory>>,
    catMeta: SidebarCategoryBase,
    items: SidebarMenuBase[]
  ) => {
    if (items.length === 0) return;
    const roleGroup = roleGroupMap.get(catMeta.id);
    const submenuOrderMap = roleGroup
      ? new Map<string, number>(roleGroup.menuIds.map((id, idx) => [id, idx]))
      : null;

    const orderedSubmenus = [...items].sort((a, b) => {
      if (submenuOrderMap) {
        const aKnown = submenuOrderMap.has(a.id);
        const bKnown = submenuOrderMap.has(b.id);
        if (aKnown && bKnown) {
          return submenuOrderMap.get(a.id)! - submenuOrderMap.get(b.id)!;
        }
        if (aKnown) return -1;
        if (bKnown) return 1;
      }
      return (a.order || 99) - (b.order || 99);
    });

    const displayMode: 'accordion' | 'standalone' =
      layout.groupRule === 'all_accordion'
        ? 'accordion'
        : orderedSubmenus.length >= 2
        ? 'accordion'
        : 'standalone';

    targetList.push({
      ...catMeta,
      name: roleGroup
        ? resolveGroupDisplayName(catMeta.id, catMeta.name, roleGroup.name)
        : catMeta.name,
      icon: roleGroup?.icon || catMeta.icon || 'FolderTree',
      colorKey: roleGroup?.colorKey,
      order: roleGroup ? roleGroup.order : catMeta.order ?? 99,
      mode: displayMode === 'accordion' ? 'accordion' : 'static',
      displayMode,
      submenus: orderedSubmenus
    } as RoleWorkspaceCategory<TCategory>);
  };

  const workspaceCategories: Array<RoleWorkspaceCategory<TCategory>> = [];
  const leaderCanonicalSubmenus: SidebarMenuBase[] = [];
  const leaderSeenSubIds = new Set<string>();

  for (const cat of workspace.workspaceCategories || []) {
    if (!cat || cat.isActive === false) continue;
    let validSubmenus = (cat.submenus || []).filter(
      sub => Boolean(sub && sub.id && sub.visible !== false)
    );
    if (validSubmenus.length === 0) continue;

    // Defense-in-depth consolidation if un-sanitized legacy sync submenus appear in database_integrity
    if (cat.id === 'database_integrity') {
      const hasDataSync = validSubmenus.some(sub => sub.id === 'data_sync');
      const legacySyncs = validSubmenus.filter(sub => LEGACY_SYNC_SUBMENU_IDS.has(sub.id));
      if (legacySyncs.length > 0) {
        validSubmenus = validSubmenus.filter(sub => !LEGACY_SYNC_SUBMENU_IDS.has(sub.id));
        if (!hasDataSync) {
          validSubmenus.push({
            id: 'data_sync',
            label: 'Sinkronisasi data',
            icon: 'RefreshCw',
            order: Math.min(...legacySyncs.map(s => s.order ?? 2)),
            visible: true,
            roles: ['super_admin']
          } as TCategory['submenus'][number]);
        }
      }
    }

    // Leader-only canonical restructuring across work_order_ops, contractor_field_ops, reports_analytics
    // (custom admin categories remain untouched)
    if (normalizedRole === 'leader' && LEADER_CANONICAL_SOURCE_CATS.has(cat.id)) {
      for (const sub of validSubmenus) {
        if (!leaderSeenSubIds.has(sub.id)) {
          leaderSeenSubIds.add(sub.id);
          leaderCanonicalSubmenus.push(sub);
        }
      }
      continue;
    }

    pushWorkspaceCategory(workspaceCategories, cat, validSubmenus);
  }

  if (normalizedRole === 'leader' && leaderCanonicalSubmenus.length > 0) {
    const hasWoAssignment =
      leaderCanonicalSubmenus.some(sub => sub.id === 'wo_assignment') ||
      mainMenuSeen.has('wo_assignment');
    const teamQuotaSubs: SidebarMenuBase[] = [];
    const fieldMonitoringSubs: SidebarMenuBase[] = [];

    for (const sub of leaderCanonicalSubmenus) {
      if (sub.id === 'wo_assignment') {
        if (!mainMenuSeen.has('wo_assignment')) {
          mainMenuSeen.add('wo_assignment');
          mainMenus.push({
            ...(sub as unknown as TStandalone),
            id: 'wo_assignment',
            label: sub.label || 'Assign WO',
            icon: sub.icon || 'UserCheck'
          });
        }
        continue;
      }
      if (sub.id === 'leader_portal') {
        if (!hasWoAssignment && !mainMenuSeen.has('leader_portal')) {
          mainMenuSeen.add('leader_portal');
          mainMenus.push(sub as unknown as TStandalone);
        }
        continue;
      }
      if (LEADER_TEAM_QUOTA_IDS.has(sub.id)) {
        teamQuotaSubs.push(sub);
      } else {
        fieldMonitoringSubs.push(sub);
      }
    }

    const teamQuotaCfg = roleGroupMap.get('leader_team_quota');
    const fieldMonCfg = roleGroupMap.get('leader_field_monitoring');

    if (teamQuotaSubs.length > 0 && teamQuotaCfg) {
      pushWorkspaceCategory(
        workspaceCategories,
        {
          id: teamQuotaCfg.id,
          name: teamQuotaCfg.name,
          icon: teamQuotaCfg.icon,
          order: teamQuotaCfg.order,
          isActive: true,
          mode: 'accordion',
          submenus: teamQuotaSubs
        },
        teamQuotaSubs
      );
    }

    if (fieldMonitoringSubs.length > 0 && fieldMonCfg) {
      pushWorkspaceCategory(
        workspaceCategories,
        {
          id: fieldMonCfg.id,
          name: fieldMonCfg.name,
          icon: fieldMonCfg.icon,
          order: fieldMonCfg.order,
          isActive: true,
          mode: 'accordion',
          submenus: fieldMonitoringSubs
        },
        fieldMonitoringSubs
      );
    }
  }

  mainMenus.sort((a, b) => {
    const aKnown = mainOrderIndex.has(a.id);
    const bKnown = mainOrderIndex.has(b.id);
    if (aKnown && bKnown) {
      return mainOrderIndex.get(a.id)! - mainOrderIndex.get(b.id)!;
    }
    if (aKnown) return -1;
    if (bKnown) return 1;
    return (a.order || 99) - (b.order || 99);
  });

  workspaceCategories.sort((a, b) => (a.order || 99) - (b.order || 99));

  const accordionCategories = workspaceCategories.filter(
    cat => cat.displayMode === 'accordion'
  );
  const standaloneWorkspaceItems: Array<
    RoleStandaloneWorkspaceItem<TCategory['submenus'][number]>
  > = workspaceCategories
    .filter(cat => cat.displayMode === 'standalone' && cat.submenus.length === 1)
    .map(cat => ({
      categoryId: cat.id,
      categoryName: cat.name,
      colorKey: cat.colorKey,
      item: cat.submenus[0]
    }));

  return {
    hasSidebar: true,
    groupRule: layout.groupRule,
    mainMenus,
    workspaceCategories,
    accordionCategories,
    standaloneWorkspaceItems
  };
}

/**
 * Combines floating workspace normalization with role-based layout projection.
 */
export function buildRoleNavigationWorkspace<
  TStandalone extends SidebarMenuBase,
  TCategory extends SidebarCategoryBase
>(
  standaloneMenus: TStandalone[],
  categoriesWithSubmenus: TCategory[],
  role?: string | null
): RoleResolvedSidebarModel<TStandalone, TCategory> {
  const layout = getRoleNavigationLayoutConfig(role);
  if (!layout.hasSidebar || layout.groupRule === 'isolated_no_sidebar') {
    return {
      hasSidebar: false,
      groupRule: 'isolated_no_sidebar',
      mainMenus: [],
      workspaceCategories: [],
      accordionCategories: [],
      standaloneWorkspaceItems: []
    };
  }
  const baseWorkspace = buildFloatingSidebarWorkspace(
    standaloneMenus,
    categoriesWithSubmenus
  );
  return applyRoleNavigationLayout(baseWorkspace, role);
}
