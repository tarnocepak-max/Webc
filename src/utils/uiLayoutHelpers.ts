export interface HotdeskViewportMetrics {
  viewportHeight: number;
  viewportTop: number;
  keyboardInset: number;
  isKeyboardOpen: boolean;
}

export interface HotdeskFullscreenStyles {
  backdropPaddingBottom?: string;
  backdropPaddingTop?: string;
  dialogHeight?: string;
  dialogMaxHeight?: string;
}

/**
 * Computes fullscreen sizing styles for Dispatch Hotdesk QC Modal so that
 * desktop and mobile occupy the full viewport while keeping header and action
 * footer reachable when an Android/iOS soft keyboard reduces visualViewport.
 */
export function computeHotdeskModalViewportStyle(
  metrics: HotdeskViewportMetrics
): HotdeskFullscreenStyles {
  const height = Number(metrics.viewportHeight || 0);
  const top = Math.max(0, Number(metrics.viewportTop || 0));
  const keyboardInset = Math.max(0, Number(metrics.keyboardInset || 0));

  if (metrics.isKeyboardOpen && height > 0) {
    const safeH = `${Math.max(320, Math.round(height))}px`;
    return {
      backdropPaddingBottom: keyboardInset > 0 ? `${Math.round(keyboardInset)}px` : undefined,
      backdropPaddingTop: top > 0 ? `${Math.round(top)}px` : undefined,
      dialogHeight: safeH,
      dialogMaxHeight: safeH
    };
  }

  return {
    backdropPaddingBottom: undefined,
    backdropPaddingTop: undefined,
    dialogHeight: undefined,
    dialogMaxHeight: undefined
  };
}

export interface SidebarMenuBase {
  id: string;
  label: string;
  order?: number;
  icon?: string;
  badge?: string | number;
  visible?: boolean;
  highlight?: boolean;
  roles?: string[];
}

export interface SidebarCategoryBase<TSub extends SidebarMenuBase = SidebarMenuBase> {
  id: string;
  name: string;
  icon?: string;
  order?: number;
  isActive?: boolean;
  mode?: 'accordion' | 'static';
  submenus: TSub[];
}

export interface PartitionedSidebarMenus<
  TStandalone extends SidebarMenuBase = SidebarMenuBase,
  TCategory extends SidebarCategoryBase = SidebarCategoryBase
> {
  operationalStandalone: TStandalone[];
  operationalCategories: TCategory[];
  adminStandalone: TStandalone[];
  adminCategories: TCategory[];
}

const ADMIN_STANDALONE_IDS = new Set([
  'users',
  'setup',
  'nav_config',
  'management_role',
  'droplist_management',
  'templates',
  'sound_settings',
  'audit_logs',
  'login_logs',
  'system_health',
  'data_sync',
  'offline_sync',
  'database_management',
  'data_deletion',
  'settings',
  'ui_builder',
  'workflows',
  'quota_settings'
]);

const ADMIN_CATEGORY_IDS = new Set([
  'menu_tambahan',
  'cat_tambahan',
  'app_setting',
  'administration',
  'system_admin'
]);

const ADMIN_SUBMENU_IDS = new Set([
  'setup',
  'nav_config',
  'management_role',
  'droplist_management',
  'templates',
  'sound_settings',
  'audit_logs',
  'login_logs',
  'system_health',
  'data_sync',
  'offline_sync',
  'database_management',
  'data_deletion',
  'users',
  'quota_settings',
  'ui_builder',
  'workflows',
  'settings'
]);

export function isAdminMenuId(menuId?: string): boolean {
  const normalized = String(menuId || '').trim().toLowerCase();
  return ADMIN_STANDALONE_IDS.has(normalized) || ADMIN_SUBMENU_IDS.has(normalized);
}

/**
 * Separates Sidebar items into Operational Queue items vs Administration / App Setting items
 * without altering underlying RBAC-filtered items.
 */
export function partitionSidebarNavigation<
  TStandalone extends SidebarMenuBase,
  TCategory extends SidebarCategoryBase
>(
  standaloneMenus: TStandalone[],
  categoriesWithSubmenus: TCategory[]
): PartitionedSidebarMenus<TStandalone, TCategory> {
  const operationalStandalone: TStandalone[] = [];
  const adminStandalone: TStandalone[] = [];

  for (const item of standaloneMenus || []) {
    if (!item || !item.id) continue;
    if (isAdminMenuId(item.id)) {
      adminStandalone.push(item);
    } else {
      operationalStandalone.push(item);
    }
  }

  const operationalCategories: TCategory[] = [];
  const adminCategories: TCategory[] = [];

  for (const cat of categoriesWithSubmenus || []) {
    if (!cat || !Array.isArray(cat.submenus) || cat.submenus.length === 0) continue;
    const catId = String(cat.id || '').trim().toLowerCase();
    const isWholeAdminCategory = ADMIN_CATEGORY_IDS.has(catId);

    if (isWholeAdminCategory) {
      adminCategories.push(cat);
      continue;
    }

    const opSubs = cat.submenus.filter(sub => !isAdminMenuId(sub.id));
    const admSubs = cat.submenus.filter(sub => isAdminMenuId(sub.id));

    if (opSubs.length > 0) {
      operationalCategories.push({ ...cat, submenus: opSubs });
    }
    if (admSubs.length > 0) {
      for (const sub of admSubs) {
        if (!adminStandalone.some(existing => existing.id === sub.id)) {
          adminStandalone.push(sub as unknown as TStandalone);
        }
      }
    }
  }

  return {
    operationalStandalone,
    operationalCategories,
    adminStandalone,
    adminCategories
  };
}

export const MAIN_STANDALONE_IDS = [
  'dashboard',
  'tickets',
  'contact_centre',
  'overdue_wo',
  'verification_desk'
] as const;

export const WORKSPACE_ACCORDION_DEFS = [
  {
    id: 'work_order_ops',
    name: 'Work Order Operations',
    icon: 'ClipboardList',
    order: 1
  },
  {
    id: 'contractor_field_ops',
    name: 'Contractor & Field Operations',
    icon: 'Building2',
    order: 2
  },
  {
    id: 'reports_analytics',
    name: 'Reports & Analytics',
    icon: 'BarChart3',
    order: 3
  },
  {
    id: 'database_integrity',
    name: 'Database & Data Integrity',
    icon: 'Database',
    order: 4
  },
  {
    id: 'system_admin',
    name: 'System Administration',
    icon: 'Sliders',
    order: 5
  }
] as const;

export type WorkspaceAccordionId = (typeof WORKSPACE_ACCORDION_DEFS)[number]['id'];

const ITEM_TO_WORKSPACE_MAP: Record<string, WorkspaceAccordionId> = {
  // 1. Work Order Operations
  import: 'work_order_ops',
  import_excel: 'work_order_ops',
  form_sameday: 'work_order_ops',
  report_data_wo: 'work_order_ops',

  // 2. Contractor & Field Operations
  leader_portal: 'contractor_field_ops',
  wo_assignment: 'contractor_field_ops',
  reassign_wo: 'contractor_field_ops',
  progress_dashboard: 'contractor_field_ops',
  contractor_recap: 'contractor_field_ops',
  rekap_laporan: 'contractor_field_ops',
  location_basecamp: 'contractor_field_ops',
  contractors: 'contractor_field_ops',
  monitoring_maps: 'contractor_field_ops',
  sla_monitoring: 'contractor_field_ops',
  quota_settings: 'contractor_field_ops',
  installer_mgmt: 'contractor_field_ops',
  report_installer: 'contractor_field_ops',
  staff_leave_schedule: 'contractor_field_ops',

  // 3. Reports & Analytics
  history_progress: 'reports_analytics',

  // 4. Database & Data Integrity
  database_management: 'database_integrity',
  data_deletion: 'database_integrity',
  data_sync: 'database_integrity',
  database_sync: 'database_integrity',
  offline_sync: 'database_integrity',
  sheets_sync: 'database_integrity',

  // 5. System Administration
  users: 'system_admin',
  management_role: 'system_admin',
  droplist_management: 'system_admin',
  setting_droplist: 'system_admin',
  settings: 'system_admin',
  setup: 'system_admin',
  nav_config: 'system_admin',
  ui_builder: 'system_admin',
  audit_logs: 'system_admin',
  login_logs: 'system_admin',
  system_health: 'system_admin',
  templates: 'system_admin',
  workflows: 'system_admin',
  sound_settings: 'system_admin',
  email_notifications: 'system_admin'
};

const LEGACY_CATEGORY_IDS = new Set([
  'contractor_area',
  'cat_contractor_area',
  'installer',
  'cat_installer',
  'menu_tambahan',
  'cat_tambahan',
  'app_setting',
  'administration'
]);

const DEPRECATED_REMOVED_MENU_IDS = new Set([
  'schedule',
  'schedule_calendar'
]);

const WORKSPACE_DEF_MAP = new Map<string, (typeof WORKSPACE_ACCORDION_DEFS)[number]>(
  WORKSPACE_ACCORDION_DEFS.map(def => [def.id, def])
);

export interface FloatingSidebarModel<
  TStandalone extends SidebarMenuBase = SidebarMenuBase,
  TCategory extends SidebarCategoryBase = SidebarCategoryBase
> {
  mainMenus: TStandalone[];
  workspaceCategories: TCategory[];
}

/**
 * Pure runtime mapper that organizes both the new 5-category schema and any legacy
 * 3-category / 8-standalone Supabase navigation_doc into the 4 Main Navigation items
 * + 5 Workspace Accordion categories without mutating or overwriting persisted configs.
 */
export function buildFloatingSidebarWorkspace<
  TStandalone extends SidebarMenuBase,
  TCategory extends SidebarCategoryBase
>(
  standaloneMenus: TStandalone[],
  categoriesWithSubmenus: TCategory[]
): FloatingSidebarModel<TStandalone, TCategory> {
  const mainOrderMap = new Map<string, number>(
    MAIN_STANDALONE_IDS.map((id, idx) => [id, idx])
  );

  const mainMenus: TStandalone[] = [];
  const mainSeen = new Set<string>();
  const customStandaloneExtras: TStandalone[] = [];

  const categoryBuckets = new Map<
    string,
    {
      meta: Omit<TCategory, 'submenus'>;
      submenus: SidebarMenuBase[];
      seenIds: Set<string>;
    }
  >();

  const ensureCategoryBucket = (
    catId: string,
    override?: Partial<Omit<TCategory, 'submenus'>>
  ) => {
    const existing = categoryBuckets.get(catId);
    if (existing) return existing;
    const canonical = WORKSPACE_DEF_MAP.get(catId);
    const meta = {
      id: catId,
      name: override?.name || canonical?.name || catId,
      icon: override?.icon || canonical?.icon || 'FolderTree',
      order: override?.order ?? canonical?.order ?? 99,
      isActive: override?.isActive !== false,
      mode: override?.mode || 'accordion'
    } as Omit<TCategory, 'submenus'>;
    const bucket = {
      meta,
      submenus: [] as SidebarMenuBase[],
      seenIds: new Set<string>()
    };
    categoryBuckets.set(catId, bucket);
    return bucket;
  };

  // Pre-seed canonical workspace categories in configured order if present in categoriesWithSubmenus
  for (const cat of categoriesWithSubmenus || []) {
    if (!cat || !cat.id) continue;
    if (WORKSPACE_DEF_MAP.has(cat.id)) {
      ensureCategoryBucket(cat.id, {
        name: cat.name,
        icon: cat.icon,
        order: cat.order,
        isActive: cat.isActive,
        mode: cat.mode
      } as Partial<Omit<TCategory, 'submenus'>>);
    }
  }

  const pushSubmenuToBucket = (targetCatId: string, item: SidebarMenuBase) => {
    const bucket = ensureCategoryBucket(targetCatId);
    if (bucket.seenIds.has(item.id)) return;
    bucket.seenIds.add(item.id);
    bucket.submenus.push(item);
  };

  let hadLegacyStandaloneRedirect = false;
  let hadLegacyCategory = false;

  // 1. Distribute standaloneMenus: keep Main Navigation items, route known legacy standalones into workspace categories
  for (const item of standaloneMenus || []) {
    if (!item || !item.id || item.visible === false) continue;
    if (DEPRECATED_REMOVED_MENU_IDS.has(String(item.id).toLowerCase())) continue;
    if (mainOrderMap.has(item.id)) {
      if (!mainSeen.has(item.id)) {
        mainSeen.add(item.id);
        mainMenus.push(item);
      }
      continue;
    }

    const mappedWorkspaceCat = ITEM_TO_WORKSPACE_MAP[item.id];
    if (mappedWorkspaceCat) {
      hadLegacyStandaloneRedirect = true;
      pushSubmenuToBucket(mappedWorkspaceCat, {
        ...item,
        order: item.order ?? 99
      });
    } else {
      customStandaloneExtras.push(item);
    }
  }

  // Append any custom unknown standalone items after the canonical main items
  customStandaloneExtras.forEach(extra => {
    if (!mainSeen.has(extra.id)) {
      mainSeen.add(extra.id);
      mainMenus.push(extra);
    }
  });

  // 2. Distribute categoriesWithSubmenus
  for (const cat of categoriesWithSubmenus || []) {
    if (!cat || !Array.isArray(cat.submenus) || cat.submenus.length === 0) continue;
    const isCanonical = WORKSPACE_DEF_MAP.has(cat.id);
    const isLegacy = LEGACY_CATEGORY_IDS.has(cat.id.toLowerCase());
    if (isLegacy) hadLegacyCategory = true;

    for (const sub of cat.submenus) {
      if (!sub || !sub.id || sub.visible === false) continue;
      if (DEPRECATED_REMOVED_MENU_IDS.has(String(sub.id).toLowerCase())) continue;
      if (mainOrderMap.has(sub.id)) {
        if (!mainSeen.has(sub.id)) {
          mainSeen.add(sub.id);
          mainMenus.push(sub as unknown as TStandalone);
        }
        continue;
      }

      if (isCanonical) {
        const targetBucketId =
          sub.id === 'report_data_wo' && cat.id === 'reports_analytics'
            ? 'work_order_ops'
            : cat.id;
        pushSubmenuToBucket(targetBucketId, sub);
      } else if (isLegacy) {
        const mappedWorkspaceCat = ITEM_TO_WORKSPACE_MAP[sub.id] || 'system_admin';
        pushSubmenuToBucket(mappedWorkspaceCat, sub);
      } else {
        // Preserve custom admin-defined category
        ensureCategoryBucket(cat.id, {
          name: cat.name,
          icon: cat.icon,
          order: cat.order ?? 50,
          isActive: cat.isActive,
          mode: cat.mode
        } as Partial<Omit<TCategory, 'submenus'>>);
        pushSubmenuToBucket(cat.id, sub);
      }
    }
  }

  const isLegacyLayoutInput = hadLegacyCategory || hadLegacyStandaloneRedirect;
  mainMenus.sort((a, b) => {
    if (!isLegacyLayoutInput) {
      const aOrder =
        typeof a.order === 'number'
          ? a.order
          : mainOrderMap.has(a.id)
          ? mainOrderMap.get(a.id)! + 1
          : 99;
      const bOrder =
        typeof b.order === 'number'
          ? b.order
          : mainOrderMap.has(b.id)
          ? mainOrderMap.get(b.id)! + 1
          : 99;
      if (aOrder !== bOrder) return aOrder - bOrder;
    }
    const aIdx = mainOrderMap.has(a.id) ? mainOrderMap.get(a.id)! : 100 + (a.order || 0);
    const bIdx = mainOrderMap.has(b.id) ? mainOrderMap.get(b.id)! : 100 + (b.order || 0);
    return aIdx - bIdx;
  });

  const workspaceCategories: TCategory[] = Array.from(categoryBuckets.values())
    .filter(bucket => bucket.submenus.length > 0 && bucket.meta.isActive !== false)
    .sort((a, b) => (a.meta.order || 99) - (b.meta.order || 99))
    .map(bucket => ({
      ...bucket.meta,
      submenus: [...bucket.submenus].sort((a, b) => (a.order || 99) - (b.order || 99))
    }) as TCategory);

  return {
    mainMenus,
    workspaceCategories
  };
}


export interface AppSettingCategoryInput<K extends string = string> {
  id: string;
  code: string;
  title: string;
  tabKeys: K[];
}

export interface AppSettingTabBase<K extends string = string> {
  key: K;
}

export function buildAppSettingCategories<
  K extends string,
  TTab extends AppSettingTabBase<K>,
  TCat extends AppSettingCategoryInput<K>
>(
  accessibleTabs: TTab[],
  categoriesDef: TCat[]
): Array<TCat & { items: TTab[] }> {
  return (categoriesDef || [])
    .map(cat => ({
      ...cat,
      items: cat.tabKeys
        .map(k => accessibleTabs.find(t => t.key === k))
        .filter((t): t is TTab => Boolean(t))
    }))
    .filter(cat => cat.items.length > 0);
}

export interface LeaderColumnConfigShape {
  id: string;
  label: string;
  visible: boolean;
  canHide?: boolean;
}

/**
 * Merges saved Leader column preferences with DEFAULT_LEADER_COLUMNS,
 * preserving user ordering/visibility and enforcing mandatory columns.
 */
export function mergeLeaderColumnsConfig<T extends LeaderColumnConfigShape>(
  savedCols: unknown,
  defaultCols: T[]
): T[] {
  if (!Array.isArray(savedCols) || savedCols.length === 0) {
    return defaultCols.map(col => ({ ...col }));
  }

  const orderedCols: T[] = [];
  const seen = new Set<string>();

  for (const item of savedCols) {
    if (!item || typeof item !== 'object') continue;
    const id = String((item as LeaderColumnConfigShape).id || '');
    if (!id || seen.has(id)) continue;
    const def = defaultCols.find(d => d.id === id);
    if (!def) continue;
    seen.add(id);
    const isLocked = def.canHide === false;
    orderedCols.push({
      ...def,
      visible: isLocked ? true : Boolean((item as LeaderColumnConfigShape).visible)
    });
  }

  for (const def of defaultCols) {
    if (!seen.has(def.id)) {
      orderedCols.push({ ...def });
    }
  }

  return orderedCols;
}

const FORBIDDEN_OPERATIONAL_ACTION_PATTERN =
  /(^|[-_.\s])(delete|hapus|soft_delete|hard_delete|purge|archive|arsip)([-_.\s]|$)/i;

export function isForbiddenOperationalQueueActionId(actionId?: string): boolean {
  const normalized = String(actionId || '').trim();
  if (!normalized) return false;
  return FORBIDDEN_OPERATIONAL_ACTION_PATTERN.test(normalized);
}

/**
 * Ensures Delete WO / Archive WO actions are never rendered inside Operational Queue
 * menus while leaving dedicated admin portals & backend services untouched.
 */
export function sanitizeOperationalQueueActions<T extends { id: string; hidden?: boolean }>(
  actions: T[]
): T[] {
  return (actions || []).filter(
    item => item && !item.hidden && !isForbiddenOperationalQueueActionId(item.id)
  );
}

export interface DropdownMenuRectInput {
  triggerTop: number;
  triggerBottom: number;
  triggerLeft: number;
  triggerRight: number;
  viewportWidth: number;
  viewportHeight: number;
  menuWidth: number;
  menuHeight: number;
  align?: 'left' | 'right';
  bottomNavSafeInset?: number;
}

export function computeDropdownMenuPosition(input: DropdownMenuRectInput): {
  top: number;
  left: number;
  maxHeight: number;
} {
  const vw = Math.max(240, Number(input.viewportWidth || 1024));
  const vh = Math.max(280, Number(input.viewportHeight || 768));
  const menuW = Math.min(Number(input.menuWidth || 220), vw - 16);
  const bottomInset =
    typeof input.bottomNavSafeInset === 'number'
      ? Math.max(8, input.bottomNavSafeInset)
      : vw < 768
      ? 84
      : 12;
  const usableBottom = vh - bottomInset;
  const maxHeight = Math.max(160, usableBottom - 16);
  const menuH = Math.min(Math.max(48, Number(input.menuHeight || 160)), maxHeight);

  let left = input.align === 'left' ? input.triggerLeft : input.triggerRight - menuW;
  if (left + menuW > vw - 8) left = vw - menuW - 8;
  if (left < 8) left = 8;

  let top = input.triggerBottom + 6;
  const spaceBelow = usableBottom - top;
  const spaceAbove = input.triggerTop - 14;
  if (spaceBelow < menuH && spaceAbove > spaceBelow) {
    top = input.triggerTop - menuH - 6;
  }
  top = Math.max(8, Math.min(top, Math.max(8, usableBottom - menuH)));

  return {
    top: Math.round(top),
    left: Math.round(left),
    maxHeight: Math.round(maxHeight)
  };
}

export interface AndroidCardConfigInput {
  layoutType?: string;
  touchTargetSize?: string;
  cardDensity?: string;
  showQuickCall?: boolean;
  showQuickWhatsApp?: boolean;
  showQuickDetail?: boolean;
  highContrastBadges?: boolean;
}

export interface NormalizedAndroidCardConfig {
  layoutType: 'cards' | 'compact_list';
  touchTargetSize: 'standard' | 'comfortable';
  cardDensity: 'compact' | 'comfortable' | 'spacious';
  showQuickCall: boolean;
  showQuickWhatsApp: boolean;
  showQuickDetail: boolean;
  highContrastBadges: boolean;
}

export function normalizeAndroidCardSettings(
  raw?: AndroidCardConfigInput | null
): NormalizedAndroidCardConfig {
  const cfg = raw || {};
  return {
    layoutType: cfg.layoutType === 'compact_list' ? 'compact_list' : 'cards',
    touchTargetSize: cfg.touchTargetSize === 'standard' ? 'standard' : 'comfortable',
    cardDensity:
      cfg.cardDensity === 'compact' || cfg.cardDensity === 'spacious'
        ? cfg.cardDensity
        : 'comfortable',
    showQuickCall: cfg.showQuickCall !== false,
    showQuickWhatsApp: cfg.showQuickWhatsApp !== false,
    showQuickDetail: cfg.showQuickDetail !== false,
    highContrastBadges: cfg.highContrastBadges !== false
  };
}

