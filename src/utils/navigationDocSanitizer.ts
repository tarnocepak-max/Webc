import {
  NavCategoryConfig,
  NavSubmenuItem,
  NavigationConfigDoc,
  StandaloneMenuItem
} from '../types';
import {
  DEFAULT_CANONICAL_CATEGORIES,
  DEFAULT_NAVIGATION_DOC,
  DEFAULT_STANDALONE_MENUS,
  DEFAULT_SUBMENU_ITEMS
} from '../constants/defaultConfig';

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

const CANONICAL_CATEGORY_IDS = new Set(DEFAULT_CANONICAL_CATEGORIES.map(c => c.id));

const REMOVED_MENU_IDS = new Set([
  'schedule',
  'schedule_calendar',
  'reason_report',
  'rootcause',
  'setting_droplist_reason',
  'setting_droplist_rootcause'
]);

const REMOVED_STANDALONE_LABELS = new Set(['schedule', 'jadwal & kalender']);

const REMOVED_SUBMENU_IDS = new Set([
  ...REMOVED_MENU_IDS,
  'settings',
  'master_data',
  'master_data_config',
  'app_settings',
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
  'templates',
  'installer_portal',
  'installer_tasks',
  'installer_dashboard',
  'installer_whatsapp',
  'installer_chat',
  'tickets',
  'wo_management'
]);

const REMOVED_STANDALONE_IDS = new Set([
  ...REMOVED_MENU_IDS,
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
  'installer_chat',
  'database_sync',
  'offline_sync',
  'sheets_sync'
]);

const LEGACY_ID_TO_CANONICAL_ID: Readonly<Record<string, string>> = {
  wo_management: 'tickets',
  import_excel: 'import',
  rekap_laporan: 'contractor_recap',
  report_installer: 'contractor_recap',
  leader_portal: 'wo_assignment',
  data_deletion: 'database_management'
};

export function resolveLegacyCanonicalMenuId(rawId?: string): string {
  const cleanId = String(rawId || '').trim().toLowerCase();
  if (!cleanId) return '';
  return LEGACY_ID_TO_CANONICAL_ID[cleanId] || cleanId;
}

const REMOVED_SUBMENU_LABELS = new Set([
  'reason report',
  'rootcause',
  'root cause',
  'pengaturan aplikasi',
  'konfigurasi master data',
  'pengaturan aplikasi (morajaws)',
  'pengaturan sistem',
  'schedule',
  'jadwal & kalender'
]);

export const FASE_1D_MENU_LABELS: Readonly<Record<string, string>> = {
  tickets: 'Tiket WO',
  wo_management: 'Tiket WO',
  contact_centre: 'LiveChat',
  verification_desk: 'Verifikasi',
  import: 'Import WO',
  import_excel: 'Import WO',
  wo_assignment: 'Assign WO',
  leader_portal: 'Assign WO',
  report_data_wo: 'Report WO',
  history_progress: 'Riwayat Progress WO',
  setup: 'Pusat pengaturan',
  contractor_recap: 'Rekap Total WO per Kontraktor',
  rekap_laporan: 'Rekap Total WO per Kontraktor',
  report_installer: 'Rekap Total WO per Kontraktor',
  database_management: 'Database Application',
  data_deletion: 'Database Application',
  data_sync: 'Sinkronisasi data',
  management_data_portal: 'Audit Kualitas Data & Backup',
  droplist_management: 'Kategori Report',
  setting_droplist: 'Kategori Report',
  staff_leave_schedule: 'Jadwal'
};

const LEGACY_CANONICAL_MENU_LABELS: Readonly<Record<string, Set<string>>> = {
  tickets: new Set(['tickets', 'wo_management', 'ticket myrepublic', 'work order management', 'tiket wo']),
  contact_centre: new Set(['contact_centre', 'contact centre', 'live chat', 'livechat']),
  verification_desk: new Set([
    'verification_desk',
    'antrean verifikasi',
    'verification desk',
    'verifikasi qc',
    'verifikasi'
  ]),
  import: new Set(['import', 'import_excel', 'import data wo', 'import excel', 'import wo']),
  wo_assignment: new Set(['wo_assignment', 'leader_portal', 'dashboard leader', 'assign wo']),
  report_data_wo: new Set(['report_data_wo', 'report data wo', 'report wo']),
  history_progress: new Set(['history_progress', 'history progress', 'riwayat progress wo']),
  setup: new Set(['setup', 'app setting', 'pusat pengaturan']),
  contractor_recap: new Set([
    'contractor_recap',
    'rekap_laporan',
    'report_installer',
    'report installer',
    'rekap laporan',
    'rekap total wo',
    'rekap total wo per kontraktor'
  ]),
  database_management: new Set([
    'database_management',
    'data_deletion',
    'data deletion',
    'hapus data',
    'database application'
  ]),
  data_sync: new Set([
    'data_sync',
    'database_sync',
    'offline_sync',
    'sheets_sync',
    'monitoring sinkronisasi',
    'offline sync engine',
    'google sheets sync',
    'sinkronisasi data'
  ]),
  management_data_portal: new Set([
    'management_data_portal',
    'management data portal',
    'audit kualitas data & backup'
  ]),
  droplist_management: new Set([
    'droplist_management',
    'setting droplist',
    'droplist management',
    'kategori report'
  ]),
  setting_droplist: new Set([
    'setting_droplist',
    'setting droplist',
    'droplist management',
    'kategori report'
  ]),
  staff_leave_schedule: new Set([
    'staff_leave_schedule',
    'cuti & jadwal staf',
    'cuti & jadwal',
    'jadwal & cuti staf',
    'jadwal kerja & cuti staf',
    'jadwal'
  ])
};

/**
 * Idempotently upgrades legacy canonical menu labels to Fase 1D/1E standard labels
 * while preserving explicit custom labels edited by admins.
 */
export function migrateLegacyMenuLabel(menuId: string, rawLabel?: string): string {
  const cleanId = String(menuId || '').trim().toLowerCase();
  const trimmed = String(rawLabel || '').trim();
  const target = FASE_1D_MENU_LABELS[cleanId];
  if (!target) return trimmed || menuId;
  if (!trimmed) return target;
  const knownLegacy = LEGACY_CANONICAL_MENU_LABELS[cleanId];
  if (knownLegacy && knownLegacy.has(trimmed.toLowerCase())) {
    return target;
  }
  return trimmed;
}

export const FASE_3B_CATEGORY_NAMES: Readonly<Record<string, string>> = {
  work_order_ops: 'Operasi Work Order',
  contractor_field_ops: 'Kontraktor & lapangan',
  reports_analytics: 'Laporan & analitik',
  database_integrity: 'Database',
  system_admin: 'Administrasi sistem',
  leader_team_quota: 'Tim & kuota',
  leader_field_monitoring: 'Pantauan lapangan'
};

const LEGACY_CANONICAL_CATEGORY_NAMES: Readonly<Record<string, Set<string>>> = {
  work_order_ops: new Set([
    'work_order_ops',
    'work order operations',
    'operasi work order'
  ]),
  contractor_field_ops: new Set([
    'contractor_field_ops',
    'contractor & field operations',
    'contractor & area',
    'contractor area',
    'kontraktor & lapangan'
  ]),
  reports_analytics: new Set([
    'reports_analytics',
    'reports & analytics',
    'laporan & analitik',
    'laporan'
  ]),
  database_integrity: new Set([
    'database_integrity',
    'database & data integrity',
    'database'
  ]),
  system_admin: new Set([
    'system_admin',
    'system administration',
    'app setting',
    'administration',
    'administrasi sistem'
  ]),
  leader_team_quota: new Set(['leader_team_quota', 'tim & kuota']),
  leader_field_monitoring: new Set(['leader_field_monitoring', 'pantauan lapangan'])
};

/**
 * Idempotently migrates persisted English workspace category names from DB
 * to Indonesian canonical names while preserving explicit custom category names.
 */
export function migrateLegacyCategoryName(categoryId: string, rawName?: string): string {
  const cleanId = String(categoryId || '').trim();
  const trimmed = String(rawName || '').trim();
  const target = FASE_3B_CATEGORY_NAMES[cleanId];
  if (!target) return trimmed || cleanId;
  if (!trimmed) return target;
  const knownLegacy = LEGACY_CANONICAL_CATEGORY_NAMES[cleanId];
  if (knownLegacy && knownLegacy.has(trimmed.toLowerCase())) {
    return target;
  }
  return trimmed;
}

const DEFAULT_SUBMENU_BY_ID = new Map<string, NavSubmenuItem>(
  DEFAULT_SUBMENU_ITEMS.map(item => [item.id, item])
);

const DEFAULT_CATEGORY_BY_ID = new Map<string, NavCategoryConfig>(
  DEFAULT_CANONICAL_CATEGORIES.map(cat => [cat.id, cat])
);

const WORK_ORDER_OPS_IDS = new Set(['wo_assignment', 'reassign_wo', 'import', 'form_sameday']);
const LEGACY_DATA_SYNC_IDS = new Set(['database_sync', 'offline_sync', 'sheets_sync']);

export function isRemovedScheduleMenu(id?: string, label?: string): boolean {
  const normId = String(id || '').trim().toLowerCase();
  const normLabel = String(label || '').trim().toLowerCase();
  return (
    normId === 'schedule' ||
    normId === 'schedule_calendar' ||
    normLabel === 'schedule' ||
    normLabel === 'jadwal & kalender'
  );
}

export function sanitizeNavCategories(categories?: NavCategoryConfig[]): NavCategoryConfig[] {
  if (!Array.isArray(categories) || categories.length === 0) {
    return DEFAULT_CANONICAL_CATEGORIES.map(c => ({ ...c }));
  }

  const seen = new Set<string>();
  const incomingCanonical = new Map<string, NavCategoryConfig>();
  const customCategories: NavCategoryConfig[] = [];

  for (const cat of categories) {
    if (!cat || !cat.id) continue;
    const rawId = String(cat.id).trim();
    const lowerId = rawId.toLowerCase();
    if (seen.has(lowerId)) continue;
    seen.add(lowerId);

    if (LEGACY_CATEGORY_IDS.has(lowerId)) {
      continue;
    }

    if (CANONICAL_CATEGORY_IDS.has(rawId)) {
      incomingCanonical.set(rawId, { ...cat });
    } else {
      customCategories.push({
        ...cat,
        id: rawId,
        name: cat.name?.trim() || rawId,
        icon: cat.icon || 'FolderTree',
        order: typeof cat.order === 'number' ? cat.order : 99,
        isActive:
          cat.isActive !== undefined
            ? Boolean(cat.isActive)
            : (cat as any).visible !== undefined
            ? Boolean((cat as any).visible)
            : true,
        mode: cat.mode || 'accordion',
        allowMultipleOpen: cat.allowMultipleOpen !== undefined ? Boolean(cat.allowMultipleOpen) : true
      });
    }
  }

  const mergedCanonical: NavCategoryConfig[] = DEFAULT_CANONICAL_CATEGORIES.map(def => {
    const existing = incomingCanonical.get(def.id);
    if (!existing) return { ...def };
    return {
      ...def,
      ...existing,
      id: def.id,
      name: migrateLegacyCategoryName(def.id, existing.name?.trim() || def.name),
      order: typeof existing.order === 'number' ? existing.order : def.order,
      isActive: existing.isActive !== undefined ? Boolean(existing.isActive) : def.isActive,
      mode: existing.mode || def.mode,
      allowMultipleOpen:
        existing.allowMultipleOpen !== undefined ? Boolean(existing.allowMultipleOpen) : def.allowMultipleOpen
    };
  });

  return [...mergedCanonical, ...customCategories].sort((a, b) => (a.order || 99) - (b.order || 99));
}

export function sanitizeStandaloneMenus(items?: StandaloneMenuItem[]): StandaloneMenuItem[] {
  if (!Array.isArray(items)) {
    return DEFAULT_STANDALONE_MENUS.map(m => ({ ...m }));
  }

  const seen = new Set<string>();
  const cleaned = items
    .map(item => {
      if (!item || !item.id) return null;
      const canonicalId = resolveLegacyCanonicalMenuId(item.id);
      const label = String(item.label || '').trim().toLowerCase();
      if (!canonicalId || REMOVED_STANDALONE_IDS.has(canonicalId)) return null;
      if (REMOVED_STANDALONE_LABELS.has(label)) return null;
      if (seen.has(canonicalId)) return null;
      seen.add(canonicalId);
      return {
        ...item,
        id: canonicalId
      };
    })
    .filter((item): item is StandaloneMenuItem => item !== null)
    .map(item => {
      const rawRoles = Array.isArray(item.roles) ? item.roles : ['super_admin'];
      const roles = Array.from(
        new Set(rawRoles.filter(r => r === 'super_admin' || r === 'dispatch' || r === 'leader' || r === 'installer'))
      );
      const migratedLabel = migrateLegacyMenuLabel(item.id, item.label);
      if (item.id === 'tickets') {
        const staffRoles = roles.filter(r => r === 'super_admin' || r === 'dispatch');
        return {
          ...item,
          label: migratedLabel,
          roles: staffRoles.length > 0 ? staffRoles : ['super_admin', 'dispatch']
        };
      }
      if (item.id === 'import') {
        return {
          ...item,
          label: migratedLabel,
          roles: ['super_admin']
        };
      }
      if (item.id === 'monitoring_maps') {
        return {
          ...item,
          label: migratedLabel,
          roles: roles.filter(r => r !== 'installer')
        };
      }
      return {
        ...item,
        label: migratedLabel,
        roles: roles.length > 0 ? roles : ['super_admin']
      };
    });

  const liveChatItem = cleaned.find(
    i =>
      i?.id === 'contact_centre' ||
      ['livechat', 'live chat'].includes(String(i?.label || '').trim().toLowerCase())
  );
  const existingOverdue = cleaned.find(i => i?.id === 'overdue_wo');

  if (!existingOverdue) {
    const ticketsItem = cleaned.find(i => i?.id === 'tickets');
    const targetLiveChatOrder = ticketsItem ? Number(ticketsItem.order || 2) + 0.5 : 2.5;
    const overdueOrder = liveChatItem ? Number(liveChatItem.order || 4) : 4;
    if (liveChatItem && Number(liveChatItem.order || 0) > targetLiveChatOrder) {
      liveChatItem.order = targetLiveChatOrder;
    }
    cleaned.push({
      id: 'overdue_wo',
      label: 'Overdue WO',
      icon: 'AlertTriangle',
      order: overdueOrder,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    });
  } else if (String(existingOverdue.label || '').trim() === 'OVERDUE WO') {
    existingOverdue.label = 'Overdue WO';
    if (liveChatItem && Number(existingOverdue.order || 0) < Number(liveChatItem.order || 0)) {
      const prevOverdueOrder = existingOverdue.order;
      existingOverdue.order = liveChatItem.order;
      liveChatItem.order = prevOverdueOrder;
    }
  }

  const existingVerificationDesk = cleaned.find(i => i?.id === 'verification_desk');
  if (!existingVerificationDesk) {
    const maxOrder = cleaned.reduce((max, item) => Math.max(max, Number(item.order || 0)), 0);
    cleaned.push({
      id: 'verification_desk',
      label: FASE_1D_MENU_LABELS.verification_desk,
      icon: 'Inbox',
      order: Math.max(5, maxOrder + 1),
      visible: true,
      roles: ['super_admin', 'dispatch']
    });
  } else {
    const cleanedVerificationRoles = (existingVerificationDesk.roles || []).filter(
      r => r === 'super_admin' || r === 'dispatch' || r === 'leader' || r === 'installer'
    );
    existingVerificationDesk.label = migrateLegacyMenuLabel(
      'verification_desk',
      existingVerificationDesk.label
    );
    existingVerificationDesk.icon = existingVerificationDesk.icon?.trim() || 'Inbox';
    existingVerificationDesk.roles =
      cleanedVerificationRoles.length > 0 ? cleanedVerificationRoles : ['super_admin', 'dispatch'];
  }

  return cleaned.sort((a, b) => (a.order || 99) - (b.order || 99));
}

export function sanitizeSubmenuItems(
  items?: NavSubmenuItem[],
  validCategoryIds?: Set<string>
): NavSubmenuItem[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const legacySyncVisibleFlags: boolean[] = [];
  const hasExplicitDataSync = items.some(
    item => String(item?.id || '').trim().toLowerCase() === 'data_sync'
  );
  const cleaned = items
    .map(item => {
      if (!item || !item.id) return null;
      const rawLowerId = String(item.id).trim().toLowerCase();
      const id = resolveLegacyCanonicalMenuId(rawLowerId);
      const label = String(item.label || '').trim().toLowerCase();
      if (!id) return null;
      if (id === 'verification_desk') return null;
      if (LEGACY_DATA_SYNC_IDS.has(id)) {
        legacySyncVisibleFlags.push(item.visible !== false);
        return null;
      }
      if (REMOVED_SUBMENU_IDS.has(id) || REMOVED_SUBMENU_LABELS.has(label)) {
        return null;
      }
      if (seen.has(id)) return null;
      seen.add(id);
      return {
        ...item,
        id
      };
    })
    .filter((item): item is NavSubmenuItem => item !== null)
    .map(item => {
      const cleanRoleList = (Array.isArray(item.roles) ? item.roles : []).filter(
        r => r === 'super_admin' || r === 'dispatch' || r === 'leader' || r === 'installer'
      );
      const safeRoles = Array.from(new Set(cleanRoleList));
      const canonicalDefault = DEFAULT_SUBMENU_BY_ID.get(item.id);
      const rawCatId = String(item.categoryId || '').trim();
      const rawCatLower = rawCatId.toLowerCase();
      const isKnownValidCategory =
        DEFAULT_CATEGORY_BY_ID.has(rawCatId) || Boolean(validCategoryIds && validCategoryIds.has(rawCatId));
      const hasLegacyOrMissingCategory =
        !rawCatLower || LEGACY_CATEGORY_IDS.has(rawCatLower) || !isKnownValidCategory;

      const resolvedCanonicalCategory =
        canonicalDefault && hasLegacyOrMissingCategory ? canonicalDefault.categoryId : rawCatId;

      if (item.id === 'setup') {
        return {
          ...item,
          label: migrateLegacyMenuLabel('setup', item.label),
          categoryId: resolvedCanonicalCategory || 'system_admin',
          roles: ['super_admin', 'dispatch']
        };
      }
      if (item.id === 'quota_settings') {
        return {
          ...item,
          label: 'Pengaturan Kuota',
          categoryId: resolvedCanonicalCategory || 'contractor_field_ops',
          roles: ['super_admin', 'leader']
        };
      }
      if (item.id === 'login_logs') {
        return {
          ...item,
          categoryId: resolvedCanonicalCategory || 'system_admin',
          roles: ['super_admin']
        };
      }
      if (item.id === 'wo_assignment') {
        const shouldMigrateCat = hasLegacyOrMissingCategory || rawCatLower === 'contractor_field_ops';
        return {
          ...item,
          label: migrateLegacyMenuLabel('wo_assignment', item.label),
          icon: item.icon || 'UserCheck',
          categoryId: shouldMigrateCat ? 'work_order_ops' : resolvedCanonicalCategory || 'work_order_ops',
          order: shouldMigrateCat ? 1 : item.order,
          roles: ['super_admin', 'leader']
        };
      }
      if (item.id === 'reassign_wo') {
        const shouldMigrateCat = hasLegacyOrMissingCategory || rawCatLower === 'contractor_field_ops';
        return {
          ...item,
          categoryId: shouldMigrateCat ? 'work_order_ops' : resolvedCanonicalCategory || 'work_order_ops',
          order: shouldMigrateCat ? 2 : item.order,
          roles: ['super_admin', 'leader']
        };
      }
      if (item.id === 'sound_settings') {
        return {
          ...item,
          categoryId: resolvedCanonicalCategory || 'system_admin',
          roles: safeRoles.filter(r => r !== 'leader' && r !== 'installer')
        };
      }
      if (item.id === 'droplist_management') {
        return {
          ...item,
          label: 'Kategori Report',
          categoryId: resolvedCanonicalCategory || 'system_admin',
          roles: safeRoles.length > 0 ? safeRoles : ['super_admin', 'dispatch']
        };
      }
      if (item.id === 'contractor_recap') {
        const shouldMigrateCat = hasLegacyOrMissingCategory || rawCatLower === 'contractor_field_ops';
        return {
          ...item,
          label: migrateLegacyMenuLabel('contractor_recap', item.label),
          icon: item.icon || 'FileText',
          categoryId: shouldMigrateCat ? 'reports_analytics' : resolvedCanonicalCategory || 'reports_analytics',
          order: shouldMigrateCat ? 2 : item.order,
          roles: ['super_admin', 'dispatch', 'leader']
        };
      }
      if (item.id === 'progress_dashboard') {
        const shouldMigrateCat = hasLegacyOrMissingCategory || rawCatLower === 'contractor_field_ops';
        return {
          ...item,
          label: item.label?.trim() || 'Dashboard Progress WO',
          icon: item.icon || 'BarChart3',
          categoryId: shouldMigrateCat ? 'reports_analytics' : resolvedCanonicalCategory || 'reports_analytics',
          order: shouldMigrateCat ? 5 : item.order,
          roles: ['super_admin', 'dispatch', 'leader']
        };
      }
      if (item.id === 'sla_monitoring') {
        const shouldMigrateCat = hasLegacyOrMissingCategory || rawCatLower === 'contractor_field_ops';
        return {
          ...item,
          label: 'Monitoring SLA Kontraktor & Vendor',
          categoryId: shouldMigrateCat ? 'reports_analytics' : resolvedCanonicalCategory || 'reports_analytics',
          order: shouldMigrateCat ? 4 : item.order,
          roles: ['super_admin', 'dispatch', 'leader']
        };
      }
      if (item.id === 'history_progress') {
        const shouldMigrateCat =
          hasLegacyOrMissingCategory ||
          rawCatLower === 'contractor_field_ops' ||
          rawCatLower === 'work_order_ops';
        return {
          ...item,
          label: migrateLegacyMenuLabel('history_progress', item.label),
          icon: item.icon || 'Clock',
          categoryId: shouldMigrateCat ? 'reports_analytics' : resolvedCanonicalCategory || 'reports_analytics',
          order: shouldMigrateCat ? 3 : item.order,
          roles: ['super_admin', 'dispatch']
        };
      }
      if (item.id === 'installer_mgmt') {
        return {
          ...item,
          label: 'Management Installer',
          icon: item.icon || 'UserPlus',
          categoryId: resolvedCanonicalCategory || 'contractor_field_ops',
          roles: ['super_admin', 'leader']
        };
      }
      if (item.id === 'data_sync') {
        return {
          ...item,
          label: 'Sinkronisasi data',
          icon: item.icon || 'RefreshCw',
          categoryId: resolvedCanonicalCategory || 'database_integrity',
          roles: ['super_admin']
        };
      }
      if (item.id === 'management_data_portal') {
        return {
          ...item,
          label: migrateLegacyMenuLabel('management_data_portal', item.label),
          icon: item.icon || 'Shield',
          categoryId: hasLegacyOrMissingCategory ? 'database_integrity' : resolvedCanonicalCategory || 'database_integrity',
          roles: ['super_admin']
        };
      }
      if (item.id === 'staff_attendance') {
        const shouldMigrateCat = hasLegacyOrMissingCategory || rawCatLower === 'system_admin';
        return {
          ...item,
          label: item.label?.trim() || 'Absensi & Monitoring Staf',
          icon: item.icon || 'UserCheck',
          categoryId: shouldMigrateCat ? 'contractor_field_ops' : resolvedCanonicalCategory || 'contractor_field_ops',
          roles: ['super_admin']
        };
      }
      if (item.id === 'staff_leave_schedule') {
        return {
          ...item,
          label: migrateLegacyMenuLabel('staff_leave_schedule', item.label),
          icon: item.icon || 'Calendar',
          categoryId: resolvedCanonicalCategory || 'contractor_field_ops',
          roles: ['super_admin', 'dispatch', 'leader']
        };
      }
      if (item.id === 'report_data_wo') {
        const isLegacyReportCat =
          !rawCatLower ||
          rawCatLower === 'work_order_ops' ||
          rawCatLower === 'menu_tambahan' ||
          rawCatLower === 'cat_tambahan' ||
          rawCatLower === 'laporan' ||
          hasLegacyOrMissingCategory;
        return {
          ...item,
          label: migrateLegacyMenuLabel('report_data_wo', item.label),
          icon: item.icon || 'FileBarChart2',
          categoryId: isLegacyReportCat ? 'reports_analytics' : resolvedCanonicalCategory || 'reports_analytics',
          order: isLegacyReportCat ? 1 : item.order,
          roles: safeRoles.length > 0 ? safeRoles : ['super_admin', 'dispatch']
        };
      }
      if (WORK_ORDER_OPS_IDS.has(item.id) && hasLegacyOrMissingCategory) {
        return {
          ...item,
          label: migrateLegacyMenuLabel(item.id, item.label),
          categoryId: 'work_order_ops',
          order: canonicalDefault?.order ?? item.order,
          roles: safeRoles.length > 0 ? safeRoles : canonicalDefault?.roles || ['super_admin', 'dispatch']
        };
      }
      return {
        ...item,
        label: migrateLegacyMenuLabel(item.id, item.label),
        categoryId: resolvedCanonicalCategory || 'system_admin',
        roles: safeRoles.length > 0 ? safeRoles : canonicalDefault?.roles || ['super_admin']
      };
    });

  const usesWorkspaceCategories = cleaned.some(i => CANONICAL_CATEGORY_IDS.has(i.categoryId));
  const defaultContractorCat = usesWorkspaceCategories ? 'contractor_field_ops' : 'contractor_area';

  if (!seen.has('wo_assignment')) {
    seen.add('wo_assignment');
    const defAssign = DEFAULT_SUBMENU_BY_ID.get('wo_assignment');
    cleaned.push({
      id: 'wo_assignment',
      label: defAssign?.label || 'Assign WO',
      icon: defAssign?.icon || 'UserCheck',
      categoryId: 'work_order_ops',
      order: defAssign?.order ?? 1,
      visible: true,
      roles: ['super_admin', 'leader']
    });
  }

  if (!seen.has('report_data_wo')) {
    const defaultReport = DEFAULT_SUBMENU_BY_ID.get('report_data_wo');
    if (defaultReport) {
      seen.add('report_data_wo');
      cleaned.push({ ...defaultReport });
    }
  }

  if (!seen.has('history_progress')) {
    seen.add('history_progress');
    const defaultHistory = DEFAULT_SUBMENU_BY_ID.get('history_progress');
    cleaned.push({
      id: 'history_progress',
      label: defaultHistory?.label || 'Riwayat Progress WO',
      icon: defaultHistory?.icon || 'Clock',
      categoryId: 'reports_analytics',
      order: defaultHistory?.order ?? 3,
      visible: true,
      roles: ['super_admin', 'dispatch']
    });
  }

  if (!seen.has('reassign_wo')) {
    seen.add('reassign_wo');
    cleaned.push({
      id: 'reassign_wo',
      label: 'Reassign WO',
      icon: 'ArrowRightLeft',
      categoryId: 'work_order_ops',
      order: 2,
      visible: true,
      roles: ['super_admin', 'leader']
    });
  }

  if (!seen.has('sla_monitoring')) {
    seen.add('sla_monitoring');
    cleaned.push({
      id: 'sla_monitoring',
      label: 'Monitoring SLA Kontraktor & Vendor',
      icon: 'Activity',
      categoryId: 'reports_analytics',
      order: 4,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    });
  }

  if (!seen.has('installer_mgmt')) {
    seen.add('installer_mgmt');
    const defaultInstallerMgmt = DEFAULT_SUBMENU_BY_ID.get('installer_mgmt');
    cleaned.push({
      id: 'installer_mgmt',
      label: 'Management Installer',
      icon: defaultInstallerMgmt?.icon || 'UserPlus',
      categoryId: defaultContractorCat,
      order: defaultInstallerMgmt?.order ?? 3,
      visible: true,
      roles: ['super_admin', 'leader']
    });
  }

  if (!seen.has('staff_attendance')) {
    seen.add('staff_attendance');
    const defaultAttendance = DEFAULT_SUBMENU_BY_ID.get('staff_attendance');
    cleaned.push({
      id: 'staff_attendance',
      label: defaultAttendance?.label || 'Absensi & Monitoring Staf',
      icon: defaultAttendance?.icon || 'UserCheck',
      categoryId: defaultContractorCat,
      order: defaultAttendance?.order ?? 6,
      visible: true,
      roles: ['super_admin']
    });
  }

  if (!seen.has('staff_leave_schedule')) {
    seen.add('staff_leave_schedule');
    const defaultLeave = DEFAULT_SUBMENU_BY_ID.get('staff_leave_schedule');
    cleaned.push({
      id: 'staff_leave_schedule',
      label: defaultLeave?.label || 'Jadwal',
      icon: defaultLeave?.icon || 'Calendar',
      categoryId: defaultContractorCat,
      order: defaultLeave?.order ?? 5,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    });
  }

  if (!seen.has('quota_settings')) {
    seen.add('quota_settings');
    const defaultQuota = DEFAULT_SUBMENU_BY_ID.get('quota_settings');
    cleaned.push({
      id: 'quota_settings',
      label: defaultQuota?.label || 'Pengaturan Kuota',
      icon: defaultQuota?.icon || 'SlidersHorizontal',
      categoryId: defaultContractorCat,
      order: defaultQuota?.order ?? 4,
      visible: true,
      roles: ['super_admin', 'leader']
    });
  }

  if (!seen.has('data_sync')) {
    seen.add('data_sync');
    const defaultDataSync = DEFAULT_SUBMENU_BY_ID.get('data_sync');
    const shouldBeVisible =
      hasExplicitDataSync || legacySyncVisibleFlags.length === 0
        ? defaultDataSync?.visible ?? true
        : legacySyncVisibleFlags.some(Boolean);
    cleaned.push({
      id: 'data_sync',
      label: defaultDataSync?.label || 'Sinkronisasi data',
      icon: defaultDataSync?.icon || 'RefreshCw',
      categoryId: 'database_integrity',
      order: defaultDataSync?.order ?? 2,
      visible: shouldBeVisible,
      roles: ['super_admin']
    });
  }

  if (!seen.has('management_data_portal')) {
    seen.add('management_data_portal');
    const defaultMgmtData = DEFAULT_SUBMENU_BY_ID.get('management_data_portal');
    cleaned.push({
      id: 'management_data_portal',
      label: defaultMgmtData?.label || 'Audit Kualitas Data & Backup',
      icon: defaultMgmtData?.icon || 'Shield',
      categoryId: 'database_integrity',
      order: defaultMgmtData?.order ?? 3,
      visible: defaultMgmtData?.visible ?? true,
      roles: ['super_admin']
    });
  }

  return cleaned;
}

export function normalizeNavigationDoc(rawDoc?: Partial<NavigationConfigDoc> | null): NavigationConfigDoc {
  if (!rawDoc || typeof rawDoc !== 'object') {
    const defaultCats = sanitizeNavCategories(DEFAULT_CANONICAL_CATEGORIES);
    return {
      ...DEFAULT_NAVIGATION_DOC,
      categories: defaultCats,
      standaloneMenus: sanitizeStandaloneMenus(DEFAULT_STANDALONE_MENUS),
      submenuItems: sanitizeSubmenuItems(DEFAULT_SUBMENU_ITEMS, new Set(defaultCats.map(c => c.id)))
    };
  }

  const categories = sanitizeNavCategories(
    Array.isArray(rawDoc.categories) && rawDoc.categories.length > 0
      ? rawDoc.categories
      : DEFAULT_CANONICAL_CATEGORIES
  );

  const rawStandalone =
    Array.isArray(rawDoc.standaloneMenus) && rawDoc.standaloneMenus.length > 0
      ? rawDoc.standaloneMenus
      : DEFAULT_STANDALONE_MENUS;

  const rawSubmenus =
    Array.isArray(rawDoc.submenuItems) && rawDoc.submenuItems.length > 0
      ? [...rawDoc.submenuItems]
      : [...DEFAULT_SUBMENU_ITEMS];

  // Extract verification_desk or standalone tickets/wo_management if previously saved in submenuItems
  let legacySubVerification: NavSubmenuItem | undefined;
  const remainingRawSubmenus: NavSubmenuItem[] = [];
  const legacyStandalonePromotions: StandaloneMenuItem[] = [];

  for (const sub of rawSubmenus) {
    if (!sub || !sub.id) continue;
    const canonicalSubId = resolveLegacyCanonicalMenuId(sub.id);
    if (canonicalSubId === 'verification_desk') {
      if (!legacySubVerification) {
        legacySubVerification = sub;
      }
      continue;
    }
    if (canonicalSubId === 'tickets') {
      legacyStandalonePromotions.push({
        id: 'tickets',
        label: migrateLegacyMenuLabel('tickets', sub.label),
        icon: sub.icon || 'Ticket',
        order: typeof sub.order === 'number' ? sub.order : 2,
        visible: sub.visible !== undefined ? sub.visible : true,
        roles: Array.isArray(sub.roles) && sub.roles.length > 0 ? sub.roles : ['super_admin', 'dispatch']
      });
      continue;
    }
    if (LEGACY_DATA_SYNC_IDS.has(canonicalSubId)) {
      remainingRawSubmenus.push(sub);
      continue;
    }
    if (REMOVED_SUBMENU_IDS.has(canonicalSubId)) {
      continue;
    }
    remainingRawSubmenus.push({
      ...sub,
      id: canonicalSubId
    });
  }

  // Move any legacy standalone items that belong in workspace submenu categories (e.g. import/import_excel, rekap_laporan, data_deletion, setup, monitoring_maps)
  // and strip legacy SetupHub-only / installer_portal / legacy sync IDs from standaloneMenus.
  const existingSubIds = new Set(remainingRawSubmenus.map(s => resolveLegacyCanonicalMenuId(s?.id)));
  const filteredStandaloneInput: StandaloneMenuItem[] = [];

  for (const menu of rawStandalone) {
    if (!menu || !menu.id) continue;
    const rawLowerId = String(menu.id).trim().toLowerCase();
    const id = resolveLegacyCanonicalMenuId(rawLowerId);
    if (isRemovedScheduleMenu(id, menu.label)) {
      continue;
    }
    if (LEGACY_DATA_SYNC_IDS.has(id)) {
      if (!existingSubIds.has('data_sync')) {
        remainingRawSubmenus.push({
          id: rawLowerId,
          label: menu.label,
          icon: menu.icon || 'RefreshCw',
          categoryId: 'database_integrity',
          order: 2,
          visible: menu.visible !== undefined ? menu.visible : true,
          roles: ['super_admin']
        });
      }
      continue;
    }
    if (REMOVED_STANDALONE_IDS.has(id)) {
      continue;
    }
    const defaultSub = DEFAULT_SUBMENU_BY_ID.get(id);
    if (defaultSub) {
      if (!existingSubIds.has(id)) {
        existingSubIds.add(id);
        remainingRawSubmenus.push({
          ...defaultSub,
          label: migrateLegacyMenuLabel(id, menu.label || defaultSub.label),
          icon: menu.icon || defaultSub.icon,
          visible: menu.visible !== undefined ? menu.visible : defaultSub.visible,
          roles: Array.isArray(menu.roles) && menu.roles.length > 0 ? menu.roles : defaultSub.roles
        });
      }
      continue;
    }
    filteredStandaloneInput.push({
      ...menu,
      id
    });
  }

  for (const promoted of legacyStandalonePromotions) {
    if (!filteredStandaloneInput.some(m => resolveLegacyCanonicalMenuId(m.id) === promoted.id)) {
      filteredStandaloneInput.push(promoted);
    }
  }

  if (legacySubVerification && !filteredStandaloneInput.some(m => m.id === 'verification_desk')) {
    const maxOrder = filteredStandaloneInput.reduce((max, m) => Math.max(max, Number(m.order || 0)), 0);
    filteredStandaloneInput.push({
      id: 'verification_desk',
      label: migrateLegacyMenuLabel('verification_desk', legacySubVerification.label),
      icon: legacySubVerification.icon?.trim() || 'Inbox',
      order: Math.max(5, maxOrder + 1),
      visible: legacySubVerification.visible !== undefined ? legacySubVerification.visible : true,
      roles:
        Array.isArray(legacySubVerification.roles) && legacySubVerification.roles.length > 0
          ? legacySubVerification.roles
          : ['super_admin', 'dispatch']
    });
  }

  // Ensure Work Order Operations core items exist when upgrading from legacy config
  for (const woId of WORK_ORDER_OPS_IDS) {
    if (!existingSubIds.has(woId)) {
      const def = DEFAULT_SUBMENU_BY_ID.get(woId);
      if (def) {
        existingSubIds.add(woId);
        remainingRawSubmenus.push({ ...def });
      }
    }
  }

  const standaloneMenus = sanitizeStandaloneMenus(
    filteredStandaloneInput.length > 0 ? filteredStandaloneInput : DEFAULT_STANDALONE_MENUS
  );
  const validCategoryIds = new Set(categories.map(c => c.id));
  const submenuItems = sanitizeSubmenuItems(remainingRawSubmenus, validCategoryIds);

  return {
    categories,
    standaloneMenus,
    submenuItems,
    accordionSettings: rawDoc.accordionSettings || { allowMultipleOpenGroups: true },
    navigationVersion:
      typeof rawDoc.navigationVersion === 'number' && Number.isFinite(rawDoc.navigationVersion)
        ? rawDoc.navigationVersion
        : DEFAULT_NAVIGATION_DOC.navigationVersion,
    updatedAt: rawDoc.updatedAt || new Date().toISOString(),
    updatedBy: rawDoc.updatedBy || 'System'
  };
}
