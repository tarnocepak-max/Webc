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
  data_intake: 'Data Intake',
  team_staff: 'Team & Staff',
  contractors_quota: 'Contractors & Quota',
  reports: 'Reports',
  data_sync: 'Data & Sync',
  users_access: 'Users & Access',
  comms_automation: 'Comms & Automation',
  system: 'System',
  monitoring: 'Monitoring',
  reports_staff: 'Reports & Staff',
  settings: 'Settings',
  // Legacy v3 names
  work_order_ops: 'Work Order Operations',
  contractor_field_ops: 'Contractor & Field Operations',
  reports_analytics: 'Reports & Analytics',
  database_integrity: 'Database & Data Integrity',
  system_admin: 'System Administration'
};

const SYSTEM_AND_LEGACY_CATEGORY_IDS = new Set([
  'data_intake',
  'team_staff',
  'contractors_quota',
  'reports',
  'data_sync',
  'users_access',
  'comms_automation',
  'system',
  'monitoring',
  'reports_staff',
  'settings',
  'work_order_ops',
  'contractor_field_ops',
  'reports_analytics',
  'database_integrity',
  'system_admin',
  'contractor_area',
  'cat_contractor_area',
  'installer',
  'cat_installer',
  'menu_tambahan',
  'cat_tambahan',
  'app_setting',
  'administration'
]);

export const ROLE_NAVIGATION_LAYOUTS: Record<UserRole, RoleNavigationLayoutConfig> = {
  super_admin: {
    role: 'super_admin',
    hasSidebar: true,
    groupRule: 'all_accordion',
    mainMenuIds: [
      'dashboard',
      'verification_desk',
      'overdue_wo',
      'tickets',
      'contact_centre'
    ],
    groups: [
      {
        id: 'data_intake',
        name: 'Data Intake',
        icon: 'Upload',
        colorKey: 'data_intake',
        order: 1,
        menuIds: ['import', 'sheets_sync']
      },
      {
        id: 'team_staff',
        name: 'Team & Staff',
        icon: 'Users',
        colorKey: 'team_staff',
        order: 2,
        menuIds: [
          'leader_portal',
          'installer_mgmt',
          'staff_leave_schedule',
          'staff_attendance',
          'monitoring_maps'
        ]
      },
      {
        id: 'contractors_quota',
        name: 'Contractors & Quota',
        icon: 'Building2',
        colorKey: 'contractors_quota',
        order: 3,
        menuIds: ['location_basecamp', 'sla_monitoring', 'quota_settings']
      },
      {
        id: 'reports',
        name: 'Reports',
        icon: 'BarChart3',
        colorKey: 'reports',
        order: 4,
        menuIds: [
          'progress_dashboard',
          'report_data_wo',
          'contractor_recap',
          'report_installer'
        ]
      },
      {
        id: 'data_sync',
        name: 'Data & Sync',
        icon: 'Database',
        colorKey: 'data_sync',
        order: 5,
        menuIds: ['database_management', 'database_sync', 'offline_sync']
      },
      {
        id: 'users_access',
        name: 'Users & Access',
        icon: 'ShieldCheck',
        colorKey: 'users_access',
        order: 6,
        menuIds: ['users', 'management_role', 'login_logs']
      },
      {
        id: 'comms_automation',
        name: 'Comms & Automation',
        icon: 'MessageSquare',
        colorKey: 'comms_automation',
        order: 7,
        menuIds: ['templates', 'workflows', 'sound_settings']
      },
      {
        id: 'system',
        name: 'System',
        icon: 'Settings',
        colorKey: 'system',
        order: 8,
        menuIds: [
          'setup',
          'droplist_management',
          'nav_config',
          'ui_builder',
          'system_health',
          'audit_logs'
        ]
      }
    ]
  },

  dispatch: {
    role: 'dispatch',
    hasSidebar: true,
    groupRule: 'accordion_min_2',
    mainMenuIds: [
      'tickets',
      'verification_desk',
      'overdue_wo',
      'contact_centre',
      'form_sameday'
    ],
    groups: [
      {
        id: 'monitoring',
        name: 'Monitoring',
        icon: 'Activity',
        colorKey: 'monitoring',
        order: 1,
        menuIds: [
          'dashboard',
          'progress_dashboard',
          'contractor_recap',
          'sla_monitoring',
          'monitoring_maps',
          'location_basecamp'
        ]
      },
      {
        id: 'reports_staff',
        name: 'Reports & Staff',
        icon: 'BarChart3',
        colorKey: 'reports',
        order: 2,
        menuIds: ['report_data_wo', 'staff_leave_schedule']
      },
      {
        id: 'settings',
        name: 'Settings',
        icon: 'Settings',
        colorKey: 'system',
        order: 3,
        menuIds: [
          'setup',
          'droplist_management',
          'templates',
          'workflows',
          'sound_settings',
          'login_logs',
          'database_management'
        ]
      }
    ]
  },

  leader: {
    role: 'leader',
    hasSidebar: true,
    groupRule: 'accordion_min_2',
    mainMenuIds: [
      'wo_assignment',
      'reassign_wo',
      'leader_portal',
      'overdue_wo',
      'progress_dashboard',
      'installer_mgmt',
      'quota_settings',
      'contractor_recap',
      'contact_centre',
      'staff_leave_schedule'
    ],
    groups: [
      {
        id: 'monitoring',
        name: 'Monitoring',
        icon: 'Activity',
        colorKey: 'monitoring',
        order: 1,
        menuIds: [
          'dashboard',
          'location_basecamp',
          'sla_monitoring',
          'monitoring_maps'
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
  if (canonicalName && cleanPersisted.toLowerCase() === canonicalName.toLowerCase()) {
    return defaultRoleGroupName;
  }
  return cleanPersisted;
}

/**
 * Projects an already RBAC-filtered sidebar workspace onto the role's layout config:
 * - Preserves all existing visibility & permission exclusions (never adds forbidden items).
 * - Orders & regroups system-category / standalone items according to the role's layout:
 *   - For dispatch & leader, system items dynamically project across main menus & role groups
 *     (e.g., dashboard moves into Monitoring; form_sameday / wo_assignment become standalone).
 *   - For super_admin, uses the 8 canonical groups while honoring custom admin moves between groups.
 *   - Custom admin-created categories (non-system IDs like cat_custom_*) always stay intact!
 * - Hides empty groups (0 visible menus).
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
  const normalizedRole = normalizeRoleIdentifier(role);
  const layout = ROLE_NAVIGATION_LAYOUTS[normalizedRole];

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

  const roleGroupMap = new Map<string, RoleNavigationGroupConfig>(
    layout.groups.map(group => [group.id, group])
  );

  // Separate custom admin categories from system/legacy categories
  const customCategories: TCategory[] = [];
  const systemItemPool = new Map<string, SidebarMenuBase>();
  const systemCategorySourceMap = new Map<string, TCategory>();

  for (const item of workspace.mainMenus || []) {
    if (!item || !item.id || item.visible === false) continue;
    if (!systemItemPool.has(item.id)) {
      systemItemPool.set(item.id, item);
    }
  }

  for (const cat of workspace.workspaceCategories || []) {
    if (!cat || cat.isActive === false) continue;
    const validSubs = (cat.submenus || []).filter(
      sub => Boolean(sub && sub.id && sub.visible !== false)
    );
    if (validSubs.length === 0) continue;

    if (!SYSTEM_AND_LEGACY_CATEGORY_IDS.has(cat.id)) {
      customCategories.push({ ...cat, submenus: validSubs });
      continue;
    }

    systemCategorySourceMap.set(cat.id, cat);
    for (const sub of validSubs) {
      if (!systemItemPool.has(sub.id)) {
        systemItemPool.set(sub.id, sub);
      }
    }
  }

  // If super_admin input already uses explicit v4 canonical categories (no legacy v3 categories)
  // AND an admin manually placed an item in a different canonical category, preserve that category assignment.
  const hasAnyLegacyCategory = Array.from(systemCategorySourceMap.keys()).some(id =>
    ['work_order_ops', 'contractor_field_ops', 'reports_analytics', 'database_integrity', 'system_admin'].includes(id)
  );
  const preserveCanonicalPlacementForSuperAdmin =
    normalizedRole === 'super_admin' && !hasAnyLegacyCategory && systemCategorySourceMap.size > 0;

  if (preserveCanonicalPlacementForSuperAdmin) {
    const mainOrderIndex = new Map<string, number>(
      layout.mainMenuIds.map((id, idx) => [id, idx])
    );
    const mainMenus = [...(workspace.mainMenus || [])]
      .filter(item => Boolean(item && item.id && item.visible !== false))
      .sort((a, b) => {
        const aKnown = mainOrderIndex.has(a.id);
        const bKnown = mainOrderIndex.has(b.id);
        if (aKnown && bKnown) return mainOrderIndex.get(a.id)! - mainOrderIndex.get(b.id)!;
        if (aKnown) return -1;
        if (bKnown) return 1;
        return (a.order || 99) - (b.order || 99);
      });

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
          if (aKnown && bKnown) return submenuOrderMap.get(a.id)! - submenuOrderMap.get(b.id)!;
          if (aKnown) return -1;
          if (bKnown) return 1;
        }
        return (a.order || 99) - (b.order || 99);
      });

      workspaceCategories.push({
        ...cat,
        name: roleGroup ? resolveGroupDisplayName(cat.id, cat.name, roleGroup.name) : cat.name,
        icon: roleGroup?.icon || cat.icon || 'FolderTree',
        colorKey: roleGroup?.colorKey,
        order: roleGroup ? roleGroup.order : cat.order ?? 99,
        mode: 'accordion',
        displayMode: 'accordion',
        submenus: orderedSubmenus
      } as RoleWorkspaceCategory<TCategory>);
    }

    workspaceCategories.sort((a, b) => (a.order || 99) - (b.order || 99));
    return {
      hasSidebar: true,
      groupRule: layout.groupRule,
      mainMenus,
      workspaceCategories,
      accordionCategories: workspaceCategories,
      standaloneWorkspaceItems: []
    };
  }

  // Projection path (for dispatch, leader, and legacy super_admin inputs):
  // Place filtered items cleanly onto mainMenuIds + layout.groups
  const consumedIds = new Set<string>();
  const mainMenus: TStandalone[] = [];

  for (const id of layout.mainMenuIds) {
    const item = systemItemPool.get(id);
    if (item) {
      consumedIds.add(id);
      mainMenus.push(item as TStandalone);
    }
  }

  const workspaceCategories: Array<RoleWorkspaceCategory<TCategory>> = [];

  for (const group of layout.groups) {
    const groupSubs: SidebarMenuBase[] = [];
    for (const id of group.menuIds) {
      const item = systemItemPool.get(id);
      if (item && !consumedIds.has(id)) {
        consumedIds.add(id);
        groupSubs.push(item);
      }
    }
    if (groupSubs.length === 0) continue;

    const existingSourceCat = systemCategorySourceMap.get(group.id);
    const displayMode: 'accordion' | 'standalone' =
      layout.groupRule === 'all_accordion'
        ? 'accordion'
        : groupSubs.length >= 2
        ? 'accordion'
        : 'standalone';

    workspaceCategories.push({
      id: group.id,
      name: existingSourceCat
        ? resolveGroupDisplayName(group.id, existingSourceCat.name, group.name)
        : group.name,
      icon: group.icon || existingSourceCat?.icon || 'FolderTree',
      colorKey: group.colorKey,
      order: group.order,
      isActive: true,
      mode: displayMode === 'accordion' ? 'accordion' : 'static',
      displayMode,
      submenus: groupSubs
    } as RoleWorkspaceCategory<TCategory>);
  }

  // Preserve custom admin-defined categories untouched (with role's accordion rule)
  for (const customCat of customCategories) {
    const subs = [...(customCat.submenus || [])].sort(
      (a, b) => (a.order || 99) - (b.order || 99)
    );
    if (subs.length === 0) continue;
    subs.forEach(s => consumedIds.add(s.id));
    const displayMode: 'accordion' | 'standalone' =
      layout.groupRule === 'all_accordion'
        ? 'accordion'
        : subs.length >= 2
        ? 'accordion'
        : 'standalone';

    workspaceCategories.push({
      ...customCat,
      order: customCat.order ?? 50,
      mode: displayMode === 'accordion' ? 'accordion' : 'static',
      displayMode,
      submenus: subs
    } as RoleWorkspaceCategory<TCategory>);
  }

  // Append any unmapped custom standalone/system extras so nothing authorized is ever lost
  for (const [id, item] of systemItemPool.entries()) {
    if (!consumedIds.has(id)) {
      consumedIds.add(id);
      mainMenus.push(item as TStandalone);
    }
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
