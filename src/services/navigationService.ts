import {
  NavigationConfig,
  NavigationCategory,
  NavigationStandaloneMenu,
  NavigationSubmenuItem
} from '../types/navigation';
import { DEFAULT_NAVIGATION_CONFIG } from '../constants/defaultNavigationConfig';
import { supabaseDb, formatSupabaseErrorMessage } from './supabaseDb';
import {
  FASE_1D_MENU_LABELS,
  migrateLegacyCategoryName,
  migrateLegacyMenuLabel,
  resolveLegacyCanonicalMenuId
} from '../utils/navigationDocSanitizer';

const NAV_SETTING_KEY = 'navigation_config';

const REMOVED_NAV_MENU_IDS = new Set([
  'schedule',
  'schedule_calendar',
  'users',
  'management_role',
  'settings',
  'master_data',
  'master_data_config',
  'app_settings',
  'nav_config',
  'ui_builder',
  'system_health',
  'workflows',
  'sound_settings',
  'droplist_management',
  'setting_droplist',
  'email_notifications',
  'templates',
  'installer_portal',
  'installer_tasks',
  'installer_dashboard',
  'installer_whatsapp',
  'installer_chat'
]);
const REMOVED_NAV_SUBMENU_IDS = new Set([
  ...REMOVED_NAV_MENU_IDS,
  'tickets',
  'wo_management'
]);
const LEGACY_NAV_SYNC_IDS = new Set(['database_sync', 'offline_sync', 'sheets_sync']);
const REMOVED_NAV_MENU_LABELS = new Set(['schedule', 'jadwal & kalender']);

function isRemovedLegacyNavItem(id: any, label: any): boolean {
  const normId = resolveLegacyCanonicalMenuId(String(id || ''));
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
      name: migrateLegacyCategoryName(id, c.name || c.title || `Kategori ${idx + 1}`),
      icon: c.icon || 'FolderTree',
      order: typeof c.order === 'number' ? c.order : idx + 1,
      visible: c.visible !== undefined ? Boolean(c.visible) : c.active !== undefined ? Boolean(c.active) : true,
      mode: c.mode || (c.isAccordion === false ? 'static' : 'accordion'),
      allowMultipleOpen: c.allowMultipleOpen !== undefined ? Boolean(c.allowMultipleOpen) : true
    });
  }

  const normalizeBadgeTone = (rawColor: any): NavigationStandaloneMenu['badgeColor'] => {
    if (rawColor === 'emerald') return 'purple';
    if (rawColor === 'rose' || rawColor === 'amber' || rawColor === 'purple') return rawColor;
    return undefined;
  };

  const cleanRolesList = (roles: any): NavigationStandaloneMenu['roles'] => {
    if (!Array.isArray(roles)) return undefined;
    const valid = roles.filter(
      (r: any) => r === 'super_admin' || r === 'dispatch' || r === 'leader' || r === 'installer'
    );
    return valid.length > 0 ? Array.from(new Set(valid)) : undefined;
  };

  const submenuPromotionFromStandalone = new Set(['import', 'contractor_recap', 'database_management', 'management_data_portal', 'setup']);
  const promotedSubmenuItems: any[] = [];
  const legacySyncVisibleFlags: boolean[] = [];

  const rawStandalone = Array.isArray(raw.standaloneMenus) ? raw.standaloneMenus : DEFAULT_NAVIGATION_CONFIG.standaloneMenus;
  const seenStandaloneIds = new Set<string>();
  const standaloneMenus: NavigationStandaloneMenu[] = [];
  for (let idx = 0; idx < rawStandalone.length; idx++) {
    const m = rawStandalone[idx];
    if (!m || isRemovedLegacyNavItem(m.id, m.name || m.label)) continue;
    const canonicalId = resolveLegacyCanonicalMenuId(m.id);
    if (LEGACY_NAV_SYNC_IDS.has(canonicalId)) {
      legacySyncVisibleFlags.push(m.visible !== undefined ? Boolean(m.visible) : m.active !== undefined ? Boolean(m.active) : true);
      continue;
    }
    if (submenuPromotionFromStandalone.has(canonicalId)) {
      promotedSubmenuItems.push({ ...m, id: canonicalId });
      continue;
    }
    if (seenStandaloneIds.has(canonicalId)) continue;
    seenStandaloneIds.add(canonicalId);
    standaloneMenus.push({
      id: canonicalId,
      name: migrateLegacyMenuLabel(canonicalId, m.name || m.label),
      icon: m.icon || (canonicalId === 'verification_desk' ? 'Inbox' : 'LayoutDashboard'),
      order: typeof m.order === 'number' ? m.order : idx + 1,
      visible: m.visible !== undefined ? Boolean(m.visible) : m.active !== undefined ? Boolean(m.active) : true,
      roles: cleanRolesList(m.roles) || (canonicalId === 'verification_desk' ? ['super_admin', 'dispatch'] : undefined),
      badgeKey: m.badgeKey,
      badgeColor: normalizeBadgeTone(m.badgeColor)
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
        badgeColor: normalizeBadgeTone(overdueDefault.badgeColor)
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

  const rawSubmenus = [
    ...(Array.isArray(raw.submenuItems) ? raw.submenuItems : DEFAULT_NAVIGATION_CONFIG.submenuItems),
    ...promotedSubmenuItems
  ];
  const seenSubmenuIds = new Set<string>();
  const submenuItems: NavigationSubmenuItem[] = [];
  let legacySubVerification: any = null;
  const hasExplicitDataSync = rawSubmenus.some(
    s => String(s?.id || '').trim().toLowerCase() === 'data_sync'
  );

  for (let idx = 0; idx < rawSubmenus.length; idx++) {
    const s = rawSubmenus[idx];
    if (!s || isRemovedLegacyNavItem(s.id, s.name || s.label)) continue;
    const cleanSubId = resolveLegacyCanonicalMenuId(String(s.id));
    if (LEGACY_NAV_SYNC_IDS.has(cleanSubId)) {
      legacySyncVisibleFlags.push(s.visible !== undefined ? Boolean(s.visible) : s.active !== undefined ? Boolean(s.active) : true);
      continue;
    }
    if (cleanSubId === 'verification_desk') {
      if (!legacySubVerification) legacySubVerification = s;
      continue;
    }
    if (cleanSubId === 'tickets') {
      if (!seenStandaloneIds.has('tickets')) {
        seenStandaloneIds.add('tickets');
        standaloneMenus.push({
          id: 'tickets',
          name: migrateLegacyMenuLabel('tickets', s.name || s.label),
          icon: s.icon || 'Ticket',
          order: 2,
          visible: s.visible !== undefined ? Boolean(s.visible) : true,
          roles: cleanRolesList(s.roles) || ['super_admin', 'dispatch']
        });
      }
      continue;
    }
    if (REMOVED_NAV_SUBMENU_IDS.has(cleanSubId)) continue;
    if (seenSubmenuIds.has(cleanSubId)) continue;
    seenSubmenuIds.add(cleanSubId);

    const rawCatId = s.categoryId || s.parentCategoryId || 'system_admin';
    const isReportDataWoLegacyCat =
      cleanSubId === 'report_data_wo' &&
      (!rawCatId || rawCatId === 'work_order_ops' || rawCatId === 'menu_tambahan' || rawCatId === 'cat_tambahan');
    const isImportLegacyCat =
      cleanSubId === 'import' &&
      (!rawCatId || rawCatId === 'menu_tambahan' || rawCatId === 'cat_tambahan' || rawCatId === 'Mandiri');
    const isRecapLegacyCat =
      (cleanSubId === 'contractor_recap' || cleanSubId === 'progress_dashboard' || cleanSubId === 'sla_monitoring' || cleanSubId === 'history_progress') &&
      (!rawCatId || rawCatId === 'contractor_field_ops' || rawCatId === 'work_order_ops' || rawCatId === 'contractor_area' || rawCatId === 'cat_contractor_area');
    const isWoAssignLegacyCat =
      (cleanSubId === 'wo_assignment' || cleanSubId === 'reassign_wo') &&
      (!rawCatId || rawCatId === 'contractor_field_ops' || rawCatId === 'contractor_area' || rawCatId === 'cat_contractor_area');
    const isDatabaseLegacyCat =
      (cleanSubId === 'database_management' || cleanSubId === 'management_data_portal') &&
      (!rawCatId || rawCatId === 'system_admin' || rawCatId === 'app_setting' || rawCatId === 'administration');

    const resolvedCategoryId =
      isImportLegacyCat || isWoAssignLegacyCat
        ? 'work_order_ops'
        : isReportDataWoLegacyCat || isRecapLegacyCat
        ? 'reports_analytics'
        : isDatabaseLegacyCat
        ? 'database_integrity'
        : rawCatId;
    const resolvedOrder = isReportDataWoLegacyCat && s.order === 3
      ? 1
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
    const isImportMenu = cleanSubId === 'import';
    const isDataSyncMenu = cleanSubId === 'data_sync';
    const isManagementDataMenu = cleanSubId === 'management_data_portal';
    const isWoAssignMenu = cleanSubId === 'wo_assignment' || cleanSubId === 'reassign_wo';
    const isHistoryProgressMenu = cleanSubId === 'history_progress';
    submenuItems.push({
      id: cleanSubId,
      name: isInstallerMgmt
        ? 'Management Installer'
        : migrateLegacyMenuLabel(cleanSubId, s.name || s.label),
      icon: isInstallerMgmt
        ? s.icon || 'UserPlus'
        : isStaffAttendance
        ? s.icon || 'UserCheck'
        : isStaffLeaveSchedule
        ? s.icon || 'Calendar'
        : isDataSyncMenu
        ? s.icon || 'RefreshCw'
        : isManagementDataMenu
        ? s.icon || 'Shield'
        : s.icon || 'FileSpreadsheet',
      categoryId: isSetupHubMenu
        ? 'system_admin'
        : isStaffAttendance || isStaffLeaveSchedule
        ? 'contractor_field_ops'
        : isImportMenu || isWoAssignMenu
        ? 'work_order_ops'
        : isHistoryProgressMenu || isReportDataWoLegacyCat || isRecapLegacyCat
        ? 'reports_analytics'
        : isDataSyncMenu || isManagementDataMenu
        ? 'database_integrity'
        : finalSubCatId,
      order: resolvedOrder,
      visible: s.visible !== undefined ? Boolean(s.visible) : s.active !== undefined ? Boolean(s.active) : true,
      roles: isInstallerMgmt || isWoAssignMenu
        ? ['super_admin', 'leader']
        : isStaffAttendance || isImportMenu || isDataSyncMenu || isManagementDataMenu
        ? ['super_admin']
        : isSetupHubMenu || isHistoryProgressMenu
        ? ['super_admin', 'dispatch']
        : isStaffLeaveSchedule
        ? ['super_admin', 'dispatch', 'leader']
        : cleanedSubRoles || (cleanSubId === 'report_data_wo' ? ['super_admin', 'dispatch'] : undefined),
      badgeKey: s.badgeKey,
      badgeColor: normalizeBadgeTone(s.badgeColor),
      highlight: Boolean(s.highlight)
    });
  }

  if (!seenSubmenuIds.has('data_sync')) {
    const syncDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'data_sync');
    submenuItems.push({
      id: 'data_sync',
      name: FASE_1D_MENU_LABELS.data_sync,
      icon: syncDefault?.icon || 'RefreshCw',
      categoryId: 'database_integrity',
      order: typeof syncDefault?.order === 'number' ? syncDefault.order : 2,
      visible:
        hasExplicitDataSync || legacySyncVisibleFlags.length === 0
          ? syncDefault?.visible !== undefined
            ? Boolean(syncDefault.visible)
            : true
          : legacySyncVisibleFlags.some(Boolean),
      roles: ['super_admin'],
      badgeKey: syncDefault?.badgeKey,
      badgeColor: normalizeBadgeTone(syncDefault?.badgeColor),
      highlight: Boolean((syncDefault as any)?.highlight)
    });
    seenSubmenuIds.add('data_sync');
  }

  if (!seenSubmenuIds.has('management_data_portal')) {
    const mgmtDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'management_data_portal');
    submenuItems.push({
      id: 'management_data_portal',
      name: mgmtDefault?.name || 'Audit Kualitas Data & Backup',
      icon: mgmtDefault?.icon || 'Shield',
      categoryId: 'database_integrity',
      order: typeof mgmtDefault?.order === 'number' ? mgmtDefault.order : 3,
      visible: mgmtDefault?.visible !== undefined ? Boolean(mgmtDefault.visible) : true,
      roles: ['super_admin'],
      badgeKey: mgmtDefault?.badgeKey,
      badgeColor: normalizeBadgeTone(mgmtDefault?.badgeColor),
      highlight: Boolean((mgmtDefault as any)?.highlight)
    });
    seenSubmenuIds.add('management_data_portal');
  }

  if (!seenSubmenuIds.has('history_progress')) {
    const histDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'history_progress');
    submenuItems.push({
      id: 'history_progress',
      name: histDefault?.name || 'Riwayat Progress WO',
      icon: histDefault?.icon || 'Clock',
      categoryId: 'reports_analytics',
      order: typeof histDefault?.order === 'number' ? histDefault.order : 3,
      visible: histDefault?.visible !== undefined ? Boolean(histDefault.visible) : true,
      roles: ['super_admin', 'dispatch'],
      badgeKey: histDefault?.badgeKey,
      badgeColor: normalizeBadgeTone(histDefault?.badgeColor),
      highlight: Boolean((histDefault as any)?.highlight)
    });
    seenSubmenuIds.add('history_progress');
  }

  if (!seenSubmenuIds.has('installer_mgmt')) {
    const installerDefault = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'installer_mgmt');
    if (installerDefault) {
      submenuItems.push({
        id: installerDefault.id,
        name: 'Management Installer',
        icon: installerDefault.icon || 'UserPlus',
        categoryId: installerDefault.categoryId || 'contractor_field_ops',
        order: typeof installerDefault.order === 'number' ? installerDefault.order : 3,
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
      order: typeof leaveDefault?.order === 'number' ? leaveDefault.order : 5,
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
        categoryId: 'contractor_field_ops',
        order: typeof attendanceDefault.order === 'number' ? attendanceDefault.order : 6,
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
      badgeColor: normalizeBadgeTone(legacySubVerification?.badgeColor ?? verificationDefault?.badgeColor)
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
