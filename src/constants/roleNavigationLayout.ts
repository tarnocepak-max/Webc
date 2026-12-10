import { UserRole } from '../types/index.ts';
import type { NavColorCategoryKey } from '../components/layout/sidebar/navIconPalette.ts';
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
    groupRule: 'all_accordion',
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
        name: 'Work Order Operations',
        icon: 'ClipboardList',
        colorKey: 'wo_ops',
        order: 1,
        menuIds: ['import', 'form_sameday', 'report_data_wo']
      },
      {
        id: 'contractor_field_ops',
        name: 'Contractor & Field Operations',
        icon: 'Building2',
        colorKey: 'contractor',
        order: 2,
        menuIds: [
          'leader_portal',
          'progress_dashboard',
          'contractor_recap',
          'location_basecamp',
          'monitoring_maps',
          'sla_monitoring',
          'quota_settings',
          'installer_mgmt',
          'report_installer',
          'staff_leave_schedule'
        ]
      },
      {
        id: 'reports_analytics',
        name: 'Reports & Analytics',
        icon: 'BarChart3',
        colorKey: 'reports',
        order: 3,
        menuIds: ['history_progress']
      },
      {
        id: 'database_integrity',
        name: 'Database & Data Integrity',
        icon: 'Database',
        colorKey: 'database',
        order: 4,
        menuIds: [
          'database_management',
          'database_sync',
          'offline_sync',
          'sheets_sync'
        ]
      },
      {
        id: 'system_admin',
        name: 'System Administration',
        icon: 'Sliders',
        colorKey: 'admin',
        order: 5,
        menuIds: [
          'users',
          'management_role',
          'droplist_management',
          'setup',
          'nav_config',
          'ui_builder',
          'audit_logs',
          'login_logs',
          'staff_attendance',
          'system_health',
          'templates',
          'workflows',
          'sound_settings'
        ]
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
        name: 'Work Order Operations',
        icon: 'ClipboardList',
        colorKey: 'wo_ops',
        order: 1,
        menuIds: ['form_sameday', 'report_data_wo']
      },
      {
        id: 'contractor_field_ops',
        name: 'Contractor & Field Operations',
        icon: 'Building2',
        colorKey: 'contractor',
        order: 2,
        menuIds: [
          'progress_dashboard',
          'contractor_recap',
          'location_basecamp',
          'monitoring_maps',
          'sla_monitoring',
          'staff_leave_schedule'
        ]
      },
      {
        id: 'reports_analytics',
        name: 'Reports & Analytics',
        icon: 'BarChart3',
        colorKey: 'reports',
        order: 3,
        menuIds: ['history_progress']
      },
      {
        id: 'database_integrity',
        name: 'Database & Data Integrity',
        icon: 'Database',
        colorKey: 'database',
        order: 4,
        menuIds: ['database_management', 'data_deletion']
      },
      {
        id: 'system_admin',
        name: 'System Administration',
        icon: 'Sliders',
        colorKey: 'admin',
        order: 5,
        menuIds: [
          'droplist_management',
          'setup',
          'templates',
          'workflows',
          'sound_settings'
        ]
      }
    ]
  },

  leader: {
    role: 'leader',
    hasSidebar: true,
    groupRule: 'accordion_min_2',
    mainMenuIds: ['dashboard', 'contact_centre', 'overdue_wo'],
    groups: [
      {
        id: 'contractor_field_ops',
        name: 'Contractor & Field Operations',
        icon: 'Building2',
        colorKey: 'contractor',
        order: 1,
        menuIds: [
          'wo_assignment',
          'reassign_wo',
          'leader_portal',
          'progress_dashboard',
          'installer_mgmt',
          'quota_settings',
          'contractor_recap',
          'location_basecamp',
          'monitoring_maps',
          'sla_monitoring',
          'staff_leave_schedule'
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
  if (!cleanPersisted || cleanPersisted === catId) {
    return defaultRoleGroupName;
  }
  // Preserve explicit non-canonical custom group labels edited in Navigation Config,
  // while using canonical role group display name when persisted matches canonical/default.
  if (canonicalName && cleanPersisted.toLowerCase() === canonicalName.toLowerCase()) {
    return defaultRoleGroupName;
  }
  return cleanPersisted;
}

/**
 * Projects an already RBAC-filtered sidebar workspace onto the role's layout config:
 * - Preserves all existing visibility & permission exclusions (never adds forbidden items).
 * - Orders main menus, groups, and submenus according to the role's default layout.
 * - Attaches group name, icon, and colorKey metadata cleanly without mutating persisted DB configs.
 * - Hides empty groups.
 * - Enforces accordion rules:
 *   - super_admin: all non-empty groups use accordion.
 *   - dispatch & leader: groups with >= 2 visible menus use accordion; groups with 1 visible menu become standalone.
 *   - installer: isolated with no sidebar.
 */
export function applyRoleNavigationLayout<
  TStandalone extends SidebarMenuBase,
  TCategory extends SidebarCategoryBase
>(
  workspace: FloatingSidebarModel<TStandalone, TCategory>,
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

  const mainOrderIndex = new Map<string, number>(
    layout.mainMenuIds.map((id, idx) => [id, idx])
  );
  const mainMenus = [...(workspace.mainMenus || [])]
    .filter(item => Boolean(item && item.id && item.visible !== false))
    .sort((a, b) => {
      const aKnown = mainOrderIndex.has(a.id);
      const bKnown = mainOrderIndex.has(b.id);
      if (aKnown && bKnown) {
        return mainOrderIndex.get(a.id)! - mainOrderIndex.get(b.id)!;
      }
      if (aKnown) return -1;
      if (bKnown) return 1;
      return (a.order || 99) - (b.order || 99);
    });

  const roleGroupMap = new Map<string, RoleNavigationGroupConfig>(
    layout.groups.map(group => [group.id, group])
  );

  const workspaceCategories: Array<RoleWorkspaceCategory<TCategory>> = [];

  for (const cat of workspace.workspaceCategories || []) {
    if (!cat || cat.isActive === false) continue;
    const validSubmenus = (cat.submenus || []).filter(
      sub => Boolean(sub && sub.id && sub.visible !== false)
    );
    if (validSubmenus.length === 0) continue;

    const roleGroup = roleGroupMap.get(cat.id);
    const submenuOrderMap = roleGroup
      ? new Map<string, number>(roleGroup.menuIds.map((id, idx) => [id, idx]))
      : null;

    const orderedSubmenus = [...validSubmenus].sort((a, b) => {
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

    workspaceCategories.push({
      ...cat,
      name: roleGroup
        ? resolveGroupDisplayName(cat.id, cat.name, roleGroup.name)
        : cat.name,
      icon: roleGroup?.icon || cat.icon || 'FolderTree',
      colorKey: roleGroup?.colorKey,
      order: roleGroup ? roleGroup.order : cat.order ?? 99,
      mode: displayMode === 'accordion' ? 'accordion' : 'static',
      displayMode,
      submenus: orderedSubmenus
    } as RoleWorkspaceCategory<TCategory>);
  }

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
