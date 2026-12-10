import {
  NavigationConfig,
  NavigationCategory,
  NavigationStandaloneMenu,
  NavigationSubmenuItem
} from '../types/navigation';
import { DEFAULT_NAVIGATION_CONFIG } from '../constants/defaultNavigationConfig';
import { supabaseDb, formatSupabaseErrorMessage } from './supabaseDb';

const NAV_SETTING_KEY = 'navigation_config';

const REMOVED_NAV_MENU_IDS = new Set(['schedule', 'schedule_calendar', 'management_data_portal']);
const REMOVED_NAV_MENU_LABELS = new Set(['schedule', 'jadwal & kalender']);

const LEGACY_CATEGORY_IDS = new Set([
  'work_order_ops',
  'contractor_field_ops',
  'reports_analytics',
  'database_integrity',
  'system_admin',
  'menu_tambahan',
  'cat_tambahan',
  'cat_installer',
  'installer'
]);

const LEGACY_DEFAULT_LABELS: Record<string, string[]> = {
  dashboard: ['dashboard monitoring', 'monitoring dashboard'],
  tickets: ['ticket myrepublic', 'work order management', 'myrepublic tickets'],
  verification_desk: ['antrean verifikasi', 'antrean verifikasi & qc desk', 'verification queue'],
  overdue_wo: ['overdue wo'],
  contact_centre: ['contact centre', 'livechat'],
  import: ['import data wo', 'import wo data'],
  sheets_sync: ['google sheets sync'],
  form_sameday: ['form sameday express', 'same-day form'],
  wo_assignment: ['assign wo'],
  reassign_wo: ['reassign wo'],
  leader_portal: ['dashboard leader', 'dashboard area', 'leader dashboard'],
  installer_mgmt: ['management installer', 'installer management'],
  staff_leave_schedule: ['cuti & jadwal staf', 'leave & schedule'],
  staff_attendance: ['monitoring absensi', 'monitoring absensi & lokasi', 'attendance monitor'],
  monitoring_maps: ['monitoring maps'],
  location_basecamp: ['kontraktor & basecamp', 'basecamp', 'contractors & basecamps'],
  sla_monitoring: ['monitoring sla kontraktor & vendor', 'sla monitoring'],
  quota_settings: ['pengaturan kuota', 'quota settings'],
  progress_dashboard: ['dashboard progress wo', 'wo progress dashboard'],
  report_data_wo: ['report data wo', 'wo data report'],
  contractor_recap: ['rekap total wo', 'rekap total wo per kontraktor', 'wo recap by contractor'],
  report_installer: ['report installer', 'installer report'],
  database_management: ['database application'],
  database_sync: ['monitoring sinkronisasi', 'sync monitoring'],
  offline_sync: ['offline sync engine'],
  users: ['manajemen user', 'management user', 'manajemen akun', 'user management'],
  management_role: ['role & permission', 'role management'],
  login_logs: ['riwayat sesi login', 'login logs'],
  templates: ['template whatsapp', 'whatsapp templates'],
  workflows: ['otomasi workflow', 'workflow automation'],
  sound_settings: ['pengaturan notifikasi', 'notification settings'],
  setup: ['app setting', 'app settings'],
  droplist_management: ['kategori report', 'droplist management', 'droplist settings'],
  nav_config: ['konfigurasi menu', 'konfigurasi menu navigasi', 'navigation config'],
  ui_builder: ['ui configuration builder'],
  system_health: ['kesehatan sistem', 'system health'],
  audit_logs: ['audit trail log', 'audit log & history']
};

function resolveMigratedLabel(
  id: string,
  rawLabel: unknown,
  defaultLabel: string,
  isMigratingToV4: boolean
): string {
  const trimmed = String(rawLabel || '').trim();
  if (!trimmed) return defaultLabel;

  const lower = trimmed.toLowerCase();
  if (id === 'installer_mgmt' && lower === 'management installer') {
    return defaultLabel;
  }

  if (isMigratingToV4) {
    const knownLegacy = LEGACY_DEFAULT_LABELS[id] || [];
    if (knownLegacy.includes(lower)) {
      return defaultLabel;
    }
  }
  return trimmed;
}

function isRemovedLegacyNavItem(id: any, label: any): boolean {
  const normId = String(id || '').trim().toLowerCase();
  const normLabel = String(label || '').trim().toLowerCase();
  return !normId || REMOVED_NAV_MENU_IDS.has(normId) || REMOVED_NAV_MENU_LABELS.has(normLabel);
}

/**
 * Normalize navigation configuration to handle legacy aliases, v4 upgrades, and missing defaults.
 */
export function normalizeNavigationConfig(raw: any): NavigationConfig {
  if (!raw || typeof raw !== 'object') {
    return normalizeNavigationConfig({ ...DEFAULT_NAVIGATION_CONFIG });
  }

  const rawCategories = Array.isArray(raw.categories) ? raw.categories : DEFAULT_NAVIGATION_CONFIG.categories;
  const hasLegacyCategoryIds = rawCategories.some((c: any) => LEGACY_CATEGORY_IDS.has(String(c?.id || '')));
  const rawVersion = typeof raw.navigationVersion === 'number' ? raw.navigationVersion : 2;
  const isMigratingToV4 = rawVersion < 4 || hasLegacyCategoryIds;

  const canonicalCategoryById = new Map(DEFAULT_NAVIGATION_CONFIG.categories.map(c => [c.id, c]));
  const canonicalStandaloneById = new Map(DEFAULT_NAVIGATION_CONFIG.standaloneMenus.map(m => [m.id, m]));
  const canonicalSubmenuById = new Map(DEFAULT_NAVIGATION_CONFIG.submenuItems.map(s => [s.id, s]));

  const seenCategoryIds = new Set<string>();
  const categories: NavigationCategory[] = [];

  if (isMigratingToV4) {
    for (const defCat of DEFAULT_NAVIGATION_CONFIG.categories) {
      seenCategoryIds.add(defCat.id);
      categories.push({ ...defCat });
    }
    for (let idx = 0; idx < rawCategories.length; idx++) {
      const c = rawCategories[idx];
      if (!c) continue;
      const id = String(c.id || `cat_${idx + 1}`);
      if (LEGACY_CATEGORY_IDS.has(id) || seenCategoryIds.has(id)) continue;
      seenCategoryIds.add(id);
      categories.push({
        id,
        name: c.name || c.title || `Category ${idx + 1}`,
        icon: c.icon || 'FolderTree',
        order: typeof c.order === 'number' ? c.order : categories.length + 1,
        visible: c.visible !== undefined ? Boolean(c.visible) : c.active !== undefined ? Boolean(c.active) : true,
        mode: c.mode || (c.isAccordion === false ? 'static' : 'accordion'),
        allowMultipleOpen: c.allowMultipleOpen !== undefined ? Boolean(c.allowMultipleOpen) : true
      });
    }
  } else {
    for (let idx = 0; idx < rawCategories.length; idx++) {
      const c = rawCategories[idx];
      if (!c) continue;
      const id = c.id || `cat_${idx + 1}`;
      if (seenCategoryIds.has(id)) continue;
      seenCategoryIds.add(id);
      const canonical = canonicalCategoryById.get(id);
      categories.push({
        id,
        name: c.name || c.title || canonical?.name || `Category ${idx + 1}`,
        icon: c.icon || canonical?.icon || 'FolderTree',
        order: typeof c.order === 'number' ? c.order : idx + 1,
        visible: c.visible !== undefined ? Boolean(c.visible) : c.active !== undefined ? Boolean(c.active) : true,
        mode: c.mode || (c.isAccordion === false ? 'static' : 'accordion'),
        allowMultipleOpen: c.allowMultipleOpen !== undefined ? Boolean(c.allowMultipleOpen) : true
      });
    }
    for (const defCat of DEFAULT_NAVIGATION_CONFIG.categories) {
      if (!seenCategoryIds.has(defCat.id)) {
        seenCategoryIds.add(defCat.id);
        categories.push({ ...defCat });
      }
    }
  }

  const cleanRolesList = (roles: any): NavigationStandaloneMenu['roles'] => {
    if (!Array.isArray(roles)) return undefined;
    const valid = roles.filter(
      (r: any) => r === 'super_admin' || r === 'dispatch' || r === 'leader' || r === 'installer'
    );
    return valid.length > 0 ? Array.from(new Set(valid)) : undefined;
  };

  const rawStandalone = Array.isArray(raw.standaloneMenus) ? raw.standaloneMenus : DEFAULT_NAVIGATION_CONFIG.standaloneMenus;
  const seenStandaloneIds = new Set<string>();
  const standaloneMenus: NavigationStandaloneMenu[] = [];
  for (let idx = 0; idx < rawStandalone.length; idx++) {
    const m = rawStandalone[idx];
    if (!m || isRemovedLegacyNavItem(m.id, m.name || m.label)) continue;
    if (seenStandaloneIds.has(m.id)) continue;
    seenStandaloneIds.add(m.id);

    const canonical = canonicalStandaloneById.get(m.id);
    const defaultLabel = canonical?.name || m.id;
    standaloneMenus.push({
      id: m.id,
      name: resolveMigratedLabel(m.id, m.name || m.label, defaultLabel, isMigratingToV4),
      icon: isMigratingToV4 && canonical ? canonical.icon : m.icon || canonical?.icon || 'LayoutDashboard',
      order: isMigratingToV4 && canonical ? canonical.order : typeof m.order === 'number' ? m.order : idx + 1,
      visible: m.visible !== undefined ? Boolean(m.visible) : m.active !== undefined ? Boolean(m.active) : true,
      roles: cleanRolesList(m.roles) || canonical?.roles,
      badgeKey: m.badgeKey ?? canonical?.badgeKey,
      badgeColor: m.badgeColor ?? canonical?.badgeColor
    });
  }

  for (const defMenu of DEFAULT_NAVIGATION_CONFIG.standaloneMenus) {
    if (!seenStandaloneIds.has(defMenu.id)) {
      seenStandaloneIds.add(defMenu.id);
      standaloneMenus.push({ ...defMenu });
    }
  }

  const rawSubmenus = Array.isArray(raw.submenuItems) ? raw.submenuItems : DEFAULT_NAVIGATION_CONFIG.submenuItems;
  const seenSubmenuIds = new Set<string>();
  const submenuItems: NavigationSubmenuItem[] = [];

  for (let idx = 0; idx < rawSubmenus.length; idx++) {
    const s = rawSubmenus[idx];
    if (!s || isRemovedLegacyNavItem(s.id, s.name || s.label)) continue;
    if (String(s.id).trim().toLowerCase() === 'verification_desk') continue;
    if (seenSubmenuIds.has(s.id)) continue;
    seenSubmenuIds.add(s.id);

    const canonical = canonicalSubmenuById.get(s.id);
    const rawCatId = s.categoryId || s.parentCategoryId || 'system';
    const resolvedCategoryId =
      canonical && (isMigratingToV4 || LEGACY_CATEGORY_IDS.has(String(rawCatId)) || !seenCategoryIds.has(String(rawCatId)))
        ? canonical.categoryId
        : seenCategoryIds.has(String(rawCatId))
        ? String(rawCatId)
        : canonical?.categoryId || 'system';
    const resolvedOrder =
      isMigratingToV4 && canonical
        ? canonical.order
        : typeof s.order === 'number'
        ? s.order
        : canonical?.order ?? idx + 1;

    const cleanedSubRoles = cleanRolesList(s.roles);
    const normId = String(s.id).trim().toLowerCase();
    const isInstallerMgmt = normId === 'installer_mgmt';
    const isStaffAttendance = normId === 'staff_attendance';
    const isStaffLeaveSchedule = normId === 'staff_leave_schedule';
    const isQuotaSettings = normId === 'quota_settings';

    submenuItems.push({
      id: s.id,
      name: resolveMigratedLabel(s.id, s.name || s.label, canonical?.name || s.id, isMigratingToV4),
      icon: isMigratingToV4 && canonical ? canonical.icon : s.icon || canonical?.icon || 'FileSpreadsheet',
      categoryId: resolvedCategoryId,
      order: resolvedOrder,
      visible: s.visible !== undefined ? Boolean(s.visible) : s.active !== undefined ? Boolean(s.active) : true,
      roles: isInstallerMgmt
        ? ['super_admin', 'leader']
        : isStaffAttendance
        ? ['super_admin']
        : isStaffLeaveSchedule
        ? ['super_admin', 'dispatch', 'leader']
        : isQuotaSettings
        ? ['super_admin', 'leader']
        : cleanedSubRoles || canonical?.roles,
      badgeKey: s.badgeKey ?? canonical?.badgeKey,
      badgeColor: s.badgeColor ?? canonical?.badgeColor,
      highlight: Boolean(s.highlight)
    });
  }

  for (const defSub of DEFAULT_NAVIGATION_CONFIG.submenuItems) {
    if (!seenSubmenuIds.has(defSub.id)) {
      seenSubmenuIds.add(defSub.id);
      submenuItems.push({ ...defSub });
    }
  }

  categories.sort((a, b) => (a.order || 99) - (b.order || 99));
  standaloneMenus.sort((a, b) => (a.order || 99) - (b.order || 99));
  submenuItems.sort((a, b) => (a.order || 99) - (b.order || 99));

  const accordionSettings = {
    allowMultipleOpen:
      raw.accordionSettings?.allowMultipleOpen ??
      raw.accordionSettings?.allowMultipleOpenGroups ??
      true,
    defaultExpandedCategoryIds: isMigratingToV4
      ? DEFAULT_NAVIGATION_CONFIG.accordionSettings.defaultExpandedCategoryIds
      : Array.isArray(raw.accordionSettings?.defaultExpandedCategoryIds)
      ? raw.accordionSettings.defaultExpandedCategoryIds
      : DEFAULT_NAVIGATION_CONFIG.accordionSettings.defaultExpandedCategoryIds,
    smoothAnimation: raw.accordionSettings?.smoothAnimation ?? true
  };

  return {
    categories,
    standaloneMenus,
    submenuItems,
    accordionSettings,
    navigationVersion: Math.max(4, rawVersion),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    updatedBy: raw.updatedBy || 'System'
  };
}

/**
 * Load navigation configuration from Supabase PostgreSQL via Express backend proxy.
 */
export async function loadNavigationConfigFromSupabase(): Promise<NavigationConfig | null> {
  const res = await supabaseDb.getAppSetting(NAV_SETTING_KEY);
  if (!res.success) {
    throw new Error(formatSupabaseErrorMessage(res.error, 'Gagal memuat konfigurasi navigasi dari Supabase PostgreSQL.'));
  }
  const raw = res.data?.value ?? res.data;
  if (raw === null || raw === undefined) {
    return null;
  }
  return normalizeNavigationConfig(raw);
}

/**
 * Save navigation configuration to Supabase PostgreSQL via Express backend proxy.
 */
export async function saveNavigationConfigToSupabase(
  config: NavigationConfig,
  operatorName: string = 'Super Admin'
): Promise<{ success: boolean; updatedAt: string; error?: string }> {
  const updatedAt = new Date().toISOString();
  const payload: NavigationConfig = {
    ...config,
    navigationVersion: Math.max(4, (config.navigationVersion || 4) + 1),
    updatedAt,
    updatedBy: operatorName
  };

  const res = await supabaseDb.saveAppSetting(
    NAV_SETTING_KEY,
    payload,
    `MoraJaws navigation configuration updated by ${operatorName}`
  );

  if (!res.success) {
    throw new Error(formatSupabaseErrorMessage(res.error, 'Gagal menyimpan konfigurasi navigasi ke Supabase PostgreSQL.'));
  }

  return { success: true, updatedAt: res.updatedAt || updatedAt };
}

/**
 * Subscribe to real-time navigation configuration updates via Express SSE.
 */
export function subscribeToNavigationConfig(
  onUpdate: (config: NavigationConfig) => void,
  onError?: (error: Error) => void
): () => void {
  return supabaseDb.subscribeToChanges({
    table: 'app_settings',
    onPayload: (payload) => {
      try {
        const key = payload?.record?.key ?? payload?.key ?? payload?.new?.setting_key;
        const val = payload?.record?.value ?? payload?.value ?? payload?.new?.setting_value;
        if (key === NAV_SETTING_KEY && val) {
          onUpdate(normalizeNavigationConfig(val));
        }
      } catch (err: any) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    },
    onError: (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
