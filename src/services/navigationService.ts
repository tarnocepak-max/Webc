import {
  NavigationConfig,
  NavigationCategory,
  NavigationStandaloneMenu,
  NavigationSubmenuItem
} from '../types/navigation';
import { DEFAULT_NAVIGATION_CONFIG } from '../constants/defaultNavigationConfig';
import { supabaseDb, formatSupabaseErrorMessage } from './supabaseDb';
import { FASE_1D_MENU_LABELS, migrateLegacyMenuLabel } from '../utils/navigationDocSanitizer';

const NAV_SETTING_KEY = 'navigation_config';

const REMOVED_NAV_MENU_IDS = new Set(['schedule', 'schedule_calendar', 'management_data_portal']);
const REMOVED_NAV_SUBMENU_IDS = new Set([
  'settings',
  'droplist_management',
  'setting_droplist',
  'workflows',
  'sound_settings',
  'nav_config',
  'ui_builder',
  'system_health',
  'users',
  'management_role',
  'email_notifications'
]);
const REMOVED_NAV_MENU_LABELS = new Set(['schedule', 'jadwal & kalender']);

function isRemovedLegacyNavItem(id: any, label: any): boolean {
  const normId = String(id || '').trim().toLowerCase();
  const normLabel = String(label || '').trim().toLowerCase();
  return !normId || REMOVED_NAV_MENU_IDS.has(normId) || REMOVED_NAV_MENU_LABELS.has(normLabel);
}

/**
 * Normalize navigation configuration to handle legacy aliases and missing defaults.
 */
export function normalizeNavigationConfig(raw: any): NavigationConfig {
  if (!raw || typeof raw !== 'object') {
    return normalizeNavigationConfig({ ...DEFAULT_NAVIGATION_CONFIG });
  }

  const rawCategories = Array.isArray(raw.categories) ? raw.categories : DEFAULT_NAVIGATION_CONFIG.categories;
  const seenCategoryIds = new Set<string>();
  const categories: NavigationCategory[] = [];
  for (let idx = 0; idx < rawCategories.length; idx++) {
    const c = rawCategories[idx];
    if (!c) continue;
    const id = c.id || `cat_${idx + 1}`;
    if (seenCategoryIds.has(id)) continue;
    seenCategoryIds.add(id);
    categories.push({
      id,
      name: c.name || c.title || `Kategori ${idx + 1}`,
      icon: c.icon || 'FolderTree',
      order: typeof c.order === 'number' ? c.order : idx + 1,
      visible: c.visible !== undefined ? Boolean(c.visible) : c.active !== undefined ? Boolean(c.active) : true,
      mode: c.mode || (c.isAccordion === false ? 'static' : 'accordion'),
      allowMultipleOpen: c.allowMultipleOpen !== undefined ? Boolean(c.allowMultipleOpen) : true
    });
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
    standaloneMenus.push({
      id: m.id,
      name: migrateLegacyMenuLabel(m.id, m.name || m.label),
      icon: m.icon || (m.id === 'verification_desk' ? 'Inbox' : 'LayoutDashboard'),
      order: typeof m.order === 'number' ? m.order : idx + 1,
      visible: m.visible !== undefined ? Boolean(m.visible) : m.active !== undefined ? Boolean(m.active) : true,
      roles: cleanRolesList(m.roles) || (m.id === 'verification_desk' ? ['super_admin', 'dispatch'] : undefined),
      badgeKey: m.badgeKey,
      badgeColor: m.badgeColor
    });
  }

  const liveChatMenu = standaloneMenus.find(
    m => m.id === 'contact_centre' || String(m.name || '').trim().toLowerCase() === 'livechat'
  );
  const existingOverdueMenu = standaloneMenus.find(m => m.id === 'overdue_wo');
  if (!existingOverdueMenu) {
    const ticketsMenu = standaloneMenus.find(m => m.id === 'tickets');
    const overdueDefault = DEFAULT_NAVIGATION_CONFIG.standaloneMenus.find(m => m.id === 'overdue_wo');
    if (overdueDefault) {
      const targetLiveChatOrder = ticketsMenu ? Number(ticketsMenu.order || 2) + 0.5 : 2.5;
      const overdueOrder = liveChatMenu ? Number(liveChatMenu.order || 6) : 6;
      if (liveChatMenu && Number(liveChatMenu.order || 0) > targetLiveChatOrder) {
        liveChatMenu.order = targetLiveChatOrder;
      }
      standaloneMenus.push({
        id: overdueDefault.id,
        name: 'Overdue WO',
        icon: overdueDefault.icon || 'AlertTriangle',
        order: overdueOrder,
        visible: overdueDefault.visible !== undefined ? Boolean(overdueDefault.visible) : true,
        roles: cleanRolesList(overdueDefault.roles),
        badgeKey: overdueDefault.badgeKey,
        badgeColor: overdueDefault.badgeColor
      });
      seenStandaloneIds.add('overdue_wo');
    }
  } else if (String(existingOverdueMenu.name || '').trim() === 'OVERDUE WO') {
    existingOverdueMenu.name = 'Overdue WO';
    if (liveChatMenu && Number(existingOverdueMenu.order || 0) < Number(liveChatMenu.order || 0)) {
      const prevOverdueOrder = existingOverdueMenu.order;
      existingOverdueMenu.order = liveChatMenu.order;
      liveChatMenu.order = prevOverdueOrder;
    }
  }

  const rawSubmenus = Array.isArray(raw.submenuItems) ? raw.submenuItems : DEFAULT_NAVIGATION_CONFIG.submenuItems;
  const seenSubmenuIds = new Set<string>();
  const submenuItems: NavigationSubmenuItem[] = [];
  let legacySubVerification: any = null;

  for (let idx = 0; idx < rawSubmenus.length; idx++) {
    const s = rawSubmenus[idx];
    if (!s || isRemovedLegacyNavItem(s.id, s.name || s.label)) continue;
    const cleanSubId = String(s.id).trim().toLowerCase();
    if (REMOVED_NAV_SUBMENU_IDS.has(cleanSubId)) continue;
    if (cleanSubId === 'verification_desk') {
      if (!legacySubVerification) legacySubVerification = s;
      continue;
    }
    if (seenSubmenuIds.has(s.id)) continue;
    seenSubmenuIds.add(s.id);

    const rawCatId = s.categoryId || s.parentCategoryId || 'system_admin';
    const isReportDataWoLegacyCat =
      s.id === 'report_data_wo' &&
      (!rawCatId || rawCatId === 'reports_analytics' || rawCatId === 'menu_tambahan' || rawCatId === 'cat_tambahan');
    const resolvedCategoryId = isReportDataWoLegacyCat ? 'work_order_ops' : rawCatId;
    const resolvedOrder = isReportDataWoLegacyCat && s.order === 1
      ? 3
      : typeof s.order === 'number'
      ? s.order
      : idx + 1;

    const cleanedSubRoles = cleanRolesList(s.roles);
    const isInstallerMgmt = cleanSubId === 'installer_mgmt';
    const normLegacyCat = String(resolvedCategoryId || '').trim().toLowerCase();
    const finalSubCatId =
      isInstallerMgmt &&
      (!normLegacyCat ||
        normLegacyCat === 'contractor_area' ||
        normLegacyCat === 'installer' ||
        normLegacyCat === 'cat_installer' ||
        normLegacyCat === 'wo contractor')
        ? 'contractor_field_ops'
        : resolvedCategoryId;

    const isStaffAttendance = cleanSubId === 'staff_attendance';
    const isStaffLeaveSchedule = cleanSubId === 'staff_leave_schedule';
    const isSetupHubMenu = cleanSubId === 'setup';
    submenuItems.push({
      id: s.id,
      name: isInstallerMgmt
        ? 'Management Installer'
        : migrateLegacyMenuLabel(cleanSubId, s.name || s.label),
      icon: isInstallerMgmt
        ? s.icon || 'UserPlus'
        : isStaffAttendance
        ? s.icon || 'UserCheck'
        : isStaffLeaveSchedule
        ? s.icon || 'Calendar'
        : s.icon || 'FileSpreadsheet',
      categoryId: isStaffAttendance || isSetupHubMenu
        ? 'system_admin'
        : isStaffLeaveSchedule
        ? 'contractor_field_ops'
        : finalSubCatId,
      order: resolvedOrder,
      visible: s.visible !== undefined ? Boolean(s.visible) : s.active !== undefined ? Boolean(s.active) : true,
      roles: isInstallerMgmt
        ? ['super_admin', 'leader']
        : isStaffAttendance
        ? ['super_admin']
        : isSetupHubMenu
        ? ['super_admin', 'dispatch']
        : isStaffLeaveSchedule
        ? ['super_admin', 'dispatch', 'leader']
        : cleanedSubRoles || (s.id === 'report_data_wo' ? ['super_admin', 'dispatch'] : undefined),
      badgeKey: s.badgeKey,
      badgeColor: s.badgeColor,
      highlight: Boolean(s.highlight)
    });
  }

  if (!seenSubmenuIds.has('installer_mgmt')) {
    const installerDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'installer_mgmt');
    if (installerDefault) {
      submenuItems.push({
        id: installerDefault.id,
        name: 'Management Installer',
        icon: installerDefault.icon || 'UserPlus',
        categoryId: installerDefault.categoryId || 'contractor_field_ops',
        order: typeof installerDefault.order === 'number' ? installerDefault.order : 5,
        visible: installerDefault.visible !== undefined ? Boolean(installerDefault.visible) : true,
        roles: ['super_admin', 'leader'],
        badgeKey: installerDefault.badgeKey,
        badgeColor: installerDefault.badgeColor,
        highlight: Boolean((installerDefault as any).highlight)
      });
      seenSubmenuIds.add('installer_mgmt');
    }
  }

  if (!seenSubmenuIds.has('staff_leave_schedule')) {
    const leaveDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'staff_leave_schedule');
    submenuItems.push({
      id: 'staff_leave_schedule',
      name: leaveDefault?.name || 'Cuti & Jadwal Staf',
      icon: leaveDefault?.icon || 'Calendar',
      categoryId: 'contractor_field_ops',
      order: typeof leaveDefault?.order === 'number' ? leaveDefault.order : 6,
      visible: leaveDefault?.visible !== undefined ? Boolean(leaveDefault.visible) : true,
      roles: ['super_admin', 'dispatch', 'leader'],
      badgeKey: leaveDefault?.badgeKey,
      badgeColor: leaveDefault?.badgeColor,
      highlight: Boolean((leaveDefault as any)?.highlight)
    });
    seenSubmenuIds.add('staff_leave_schedule');
  }

  if (!seenSubmenuIds.has('staff_attendance')) {
    const attendanceDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'staff_attendance');
    if (attendanceDefault) {
      submenuItems.push({
        id: attendanceDefault.id,
        name: attendanceDefault.name || attendanceDefault.id,
        icon: attendanceDefault.icon || 'UserCheck',
        categoryId: 'system_admin',
        order: typeof attendanceDefault.order === 'number' ? attendanceDefault.order : 8,
        visible: attendanceDefault.visible !== undefined ? Boolean(attendanceDefault.visible) : true,
        roles: ['super_admin'],
        badgeKey: attendanceDefault.badgeKey,
        badgeColor: attendanceDefault.badgeColor,
        highlight: Boolean((attendanceDefault as any).highlight)
      });
      seenSubmenuIds.add('staff_attendance');
    }
  }

  if (!seenSubmenuIds.has('setup')) {
    const setupDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'setup');
    submenuItems.push({
      id: 'setup',
      name: FASE_1D_MENU_LABELS.setup,
      icon: setupDefault?.icon || 'Sliders',
      categoryId: 'system_admin',
      order: typeof setupDefault?.order === 'number' ? setupDefault.order : 1,
      visible: setupDefault?.visible !== undefined ? Boolean(setupDefault.visible) : true,
      roles: ['super_admin', 'dispatch'],
      badgeKey: setupDefault?.badgeKey,
      badgeColor: setupDefault?.badgeColor,
      highlight: true
    });
    seenSubmenuIds.add('setup');
  }

  if (!seenStandaloneIds.has('verification_desk')) {
    const verificationDefault = DEFAULT_NAVIGATION_CONFIG.standaloneMenus.find(m => m.id === 'verification_desk');
    const maxStandaloneOrder = standaloneMenus.reduce((max, m) => Math.max(max, Number(m.order || 0)), 0);
    const legacyRoles = legacySubVerification ? cleanRolesList(legacySubVerification.roles) : undefined;
    standaloneMenus.push({
      id: 'verification_desk',
      name: migrateLegacyMenuLabel(
        'verification_desk',
        (legacySubVerification?.name || legacySubVerification?.label || verificationDefault?.name || '').trim()
      ),
      icon: legacySubVerification?.icon || verificationDefault?.icon || 'Inbox',
      order: Math.max(5, maxStandaloneOrder + 1),
      visible:
        legacySubVerification?.visible !== undefined
          ? Boolean(legacySubVerification.visible)
          : legacySubVerification?.active !== undefined
          ? Boolean(legacySubVerification.active)
          : true,
      roles: legacyRoles || cleanRolesList(verificationDefault?.roles) || ['super_admin', 'dispatch'],
      badgeKey: legacySubVerification?.badgeKey ?? verificationDefault?.badgeKey,
      badgeColor: legacySubVerification?.badgeColor ?? verificationDefault?.badgeColor
    });
    seenStandaloneIds.add('verification_desk');
  }

  standaloneMenus.sort((a, b) => (a.order || 99) - (b.order || 99));

  // Ensure canonical category exists if any migrated submenu targets it (e.g. work_order_ops)
  for (const sub of submenuItems) {
    if (!seenCategoryIds.has(sub.categoryId)) {
      const canonicalCat = DEFAULT_NAVIGATION_CONFIG.categories.find(c => c.id === sub.categoryId);
      if (canonicalCat) {
        seenCategoryIds.add(canonicalCat.id);
        categories.push({
          id: canonicalCat.id,
          name: canonicalCat.name,
          icon: canonicalCat.icon || 'FolderTree',
          order: typeof canonicalCat.order === 'number' ? canonicalCat.order : categories.length + 1,
          visible: canonicalCat.visible !== undefined ? Boolean(canonicalCat.visible) : true,
          mode: canonicalCat.mode || 'accordion',
          allowMultipleOpen: canonicalCat.allowMultipleOpen !== undefined ? Boolean(canonicalCat.allowMultipleOpen) : true
        });
      }
    }
  }

  const accordionSettings = {
    allowMultipleOpen:
      raw.accordionSettings?.allowMultipleOpen ??
      raw.accordionSettings?.allowMultipleOpenGroups ??
      true,
    defaultExpandedCategoryIds: Array.isArray(raw.accordionSettings?.defaultExpandedCategoryIds)
      ? raw.accordionSettings.defaultExpandedCategoryIds
      : DEFAULT_NAVIGATION_CONFIG.accordionSettings.defaultExpandedCategoryIds,
    smoothAnimation: raw.accordionSettings?.smoothAnimation ?? true
  };

  return {
    categories,
    standaloneMenus,
    submenuItems,
    accordionSettings,
    navigationVersion: typeof raw.navigationVersion === 'number' ? raw.navigationVersion : 2,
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
    navigationVersion: (config.navigationVersion || 1) + 1,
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
