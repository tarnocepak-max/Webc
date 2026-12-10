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
  'administration',
  // Legacy v3 5-category IDs
  'work_order_ops',
  'contractor_field_ops',
  'reports_analytics',
  'database_integrity',
  'system_admin'
]);

const CANONICAL_CATEGORY_IDS = new Set(DEFAULT_CANONICAL_CATEGORIES.map(c => c.id));

const REMOVED_MENU_IDS = new Set([
  'schedule',
  'schedule_calendar',
  'management_data_portal',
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
  'app_settings'
]);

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

const DEFAULT_STANDALONE_BY_ID = new Map<string, StandaloneMenuItem>(
  DEFAULT_STANDALONE_MENUS.map(item => [item.id, item])
);

const DEFAULT_SUBMENU_BY_ID = new Map<string, NavSubmenuItem>(
  DEFAULT_SUBMENU_ITEMS.map(item => [item.id, item])
);

const DEFAULT_CATEGORY_BY_ID = new Map<string, NavCategoryConfig>(
  DEFAULT_CANONICAL_CATEGORIES.map(cat => [cat.id, cat])
);

// Legacy unedited labels eligible for safe v4 English upgrade when migrating docs < v4
const LEGACY_DEFAULT_LABELS_BY_ID: Record<string, Set<string>> = {
  dashboard: new Set(['dashboard monitoring']),
  verification_desk: new Set(['antrean verifikasi', 'antrean verifikasi & qc desk']),
  overdue_wo: new Set(['overdue wo']),
  tickets: new Set(['ticket myrepublic', 'work order management']),
  contact_centre: new Set(['contact centre', 'livechat', 'live chat']),
  import: new Set(['import data wo']),
  form_sameday: new Set(['form sameday', 'form sameday express']),
  report_data_wo: new Set(['report data wo']),
  leader_portal: new Set(['dashboard leader', 'dashboard area']),
  wo_assignment: new Set(['assign wo']),
  reassign_wo: new Set(['reassign wo']),
  progress_dashboard: new Set(['dashboard progress wo']),
  contractor_recap: new Set(['rekap total wo per kontraktor', 'rekap total wo']),
  location_basecamp: new Set(['kontraktor & basecamp', 'basecamp']),
  monitoring_maps: new Set(['monitoring maps']),
  sla_monitoring: new Set(['monitoring sla kontraktor & vendor']),
  quota_settings: new Set(['pengaturan kuota']),
  installer_mgmt: new Set(['management installer']),
  report_installer: new Set(['report installer']),
  staff_leave_schedule: new Set(['cuti & jadwal staf']),
  staff_attendance: new Set(['absensi & monitoring staf']),
  database_management: new Set(['database application']),
  database_sync: new Set(['monitoring sinkronisasi']),
  offline_sync: new Set(['offline sync engine']),
  sheets_sync: new Set(['google sheets sync']),
  users: new Set(['management user', 'manajemen akun']),
  management_role: new Set(['management role', 'role & permission']),
  droplist_management: new Set(['setting droplist', 'droplist management', 'kategori report']),
  setup: new Set(['app setting']),
  nav_config: new Set(['konfigurasi menu navigasi', 'konfigurasi menu']),
  ui_builder: new Set(['ui configuration builder']),
  audit_logs: new Set(['audit log & history', 'audit trail log']),
  login_logs: new Set(['login log', 'riwayat sesi login']),
  system_health: new Set(['system health', 'kesehatan sistem']),
  templates: new Set(['whatsapp templates', 'template whatsapp']),
  workflows: new Set(['workflow automation']),
  sound_settings: new Set(['pengaturan notifikasi'])
};

function isLegacyDefaultLabel(id: string, label?: string): boolean {
  const norm = String(label || '').trim().toLowerCase();
  if (!norm) return true;
  const known = LEGACY_DEFAULT_LABELS_BY_ID[id];
  return Boolean(known && known.has(norm));
}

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
      name: existing.name?.trim() ? existing.name : def.name,
      order: typeof existing.order === 'number' ? existing.order : def.order,
      isActive: existing.isActive !== undefined ? Boolean(existing.isActive) : def.isActive,
      mode: existing.mode || def.mode,
      allowMultipleOpen:
        existing.allowMultipleOpen !== undefined ? Boolean(existing.allowMultipleOpen) : def.allowMultipleOpen
    };
  });

  return [...mergedCanonical, ...customCategories].sort((a, b) => (a.order || 99) - (b.order || 99));
}

export function sanitizeStandaloneMenus(
  items?: StandaloneMenuItem[],
  options?: { upgradeLegacyDefaults?: boolean }
): StandaloneMenuItem[] {
  if (!Array.isArray(items)) {
    return DEFAULT_STANDALONE_MENUS.map(m => ({ ...m }));
  }

  const upgradeLegacyDefaults = Boolean(options?.upgradeLegacyDefaults);
  const seen = new Set<string>();
  const cleaned = items
    .filter(item => {
      if (!item || !item.id) return false;
      const id = String(item.id).trim().toLowerCase();
      const label = String(item.label || '').trim().toLowerCase();
      if (seen.has(id)) return false;
      if (id === 'management_data_portal' || id === 'schedule' || id === 'schedule_calendar') return false;
      if (REMOVED_STANDALONE_LABELS.has(label)) return false;
      seen.add(id);
      return true;
    })
    .map(item => {
      const canonical = DEFAULT_STANDALONE_BY_ID.get(item.id);
      const rawRoles = Array.isArray(item.roles) ? item.roles : ['super_admin'];
      const roles = Array.from(
        new Set(rawRoles.filter(r => r === 'super_admin' || r === 'dispatch' || r === 'leader' || r === 'installer'))
      );

      let nextLabel = item.label;
      let nextIcon = item.icon;
      let nextOrder = item.order;

      if (canonical && upgradeLegacyDefaults) {
        if (isLegacyDefaultLabel(item.id, item.label)) {
          nextLabel = canonical.label;
        }
        nextIcon = canonical.icon;
        nextOrder = canonical.order;
      }

      if (item.id === 'import') {
        return {
          ...item,
          label: nextLabel,
          icon: nextIcon,
          order: nextOrder,
          roles: ['super_admin']
        };
      }
      if (item.id === 'monitoring_maps') {
        return {
          ...item,
          label: nextLabel,
          icon: nextIcon,
          order: nextOrder,
          roles: roles.filter(r => r !== 'installer')
        };
      }
      return {
        ...item,
        label: nextLabel,
        icon: nextIcon,
        order: nextOrder,
        roles: roles.length > 0 ? roles : ['super_admin']
      };
    });

  const existingOverdue = cleaned.find(i => i?.id === 'overdue_wo');
  if (!existingOverdue) {
    const defOverdue = DEFAULT_STANDALONE_BY_ID.get('overdue_wo')!;
    cleaned.push({ ...defOverdue });
    seen.add('overdue_wo');
  } else if (String(existingOverdue.label || '').trim() === 'OVERDUE WO') {
    existingOverdue.label = 'Overdue WO';
  }

  const existingVerificationDesk = cleaned.find(i => i?.id === 'verification_desk');
  if (!existingVerificationDesk) {
    const defVer = DEFAULT_STANDALONE_BY_ID.get('verification_desk')!;
    cleaned.push({ ...defVer });
    seen.add('verification_desk');
  } else {
    const cleanedVerificationRoles = (existingVerificationDesk.roles || []).filter(
      r => r === 'super_admin' || r === 'dispatch' || r === 'leader' || r === 'installer'
    );
    existingVerificationDesk.label = existingVerificationDesk.label?.trim() || 'Verification Queue';
    existingVerificationDesk.icon = existingVerificationDesk.icon?.trim() || 'ListChecks';
    existingVerificationDesk.roles =
      cleanedVerificationRoles.length > 0 ? cleanedVerificationRoles : ['super_admin', 'dispatch'];
  }

  for (const def of DEFAULT_STANDALONE_MENUS) {
    if (!seen.has(def.id)) {
      seen.add(def.id);
      cleaned.push({ ...def });
    }
  }

  return cleaned.sort((a, b) => (a.order || 99) - (b.order || 99));
}

export function sanitizeSubmenuItems(
  items?: NavSubmenuItem[],
  validCategoryIds?: Set<string>,
  options?: { upgradeLegacyDefaults?: boolean }
): NavSubmenuItem[] {
  if (!Array.isArray(items)) return [];
  const upgradeLegacyDefaults = Boolean(options?.upgradeLegacyDefaults);
  const seen = new Set<string>();

  const cleaned = items
    .filter(item => {
      if (!item || !item.id) return false;
      const id = String(item.id).trim().toLowerCase();
      const label = String(item.label || '').trim().toLowerCase();
      if (!id || seen.has(id)) return false;
      if (id === 'verification_desk') return false;
      if (REMOVED_SUBMENU_IDS.has(id) || REMOVED_SUBMENU_LABELS.has(label)) {
        return false;
      }
      seen.add(id);
      return true;
    })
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

      const resolvedCategory =
        canonicalDefault && (hasLegacyOrMissingCategory || (upgradeLegacyDefaults && !rawCatId.startsWith('cat_')))
          ? canonicalDefault.categoryId
          : rawCatId || canonicalDefault?.categoryId || 'system';

      const resolvedOrder =
        canonicalDefault && (hasLegacyOrMissingCategory || upgradeLegacyDefaults)
          ? canonicalDefault.order
          : item.order;

      let resolvedLabel = item.label?.trim() || canonicalDefault?.label || item.id;
      if (canonicalDefault && upgradeLegacyDefaults && isLegacyDefaultLabel(item.id, resolvedLabel)) {
        resolvedLabel = canonicalDefault.label;
      }
      // Server roundtrip sanitizer forces installer_mgmt label to "Management Installer"; restore v4 label unless custom
      if (item.id === 'installer_mgmt' && resolvedLabel.toLowerCase() === 'management installer') {
        resolvedLabel = 'Installer Management';
      }

      const resolvedIcon =
        canonicalDefault && upgradeLegacyDefaults
          ? canonicalDefault.icon
          : item.icon?.trim() || canonicalDefault?.icon || 'FileText';

      // Enforce immutable RBAC role locks on critical items
      if (item.id === 'setup') {
        return {
          ...item,
          label: resolvedLabel,
          icon: resolvedIcon,
          categoryId: resolvedCategory,
          order: resolvedOrder,
          roles: ['super_admin', 'dispatch']
        };
      }
      if (item.id === 'quota_settings') {
        return {
          ...item,
          label: resolvedLabel,
          icon: resolvedIcon,
          categoryId: resolvedCategory,
          order: resolvedOrder,
          roles: ['super_admin', 'leader']
        };
      }
      if (item.id === 'login_logs' || item.id === 'staff_attendance') {
        return {
          ...item,
          label: resolvedLabel,
          icon: resolvedIcon,
          categoryId: resolvedCategory,
          order: resolvedOrder,
          roles: ['super_admin']
        };
      }
      if (item.id === 'wo_assignment' || item.id === 'reassign_wo') {
        return {
          ...item,
          label: resolvedLabel,
          icon: resolvedIcon,
          categoryId: resolvedCategory,
          order: resolvedOrder,
          roles: ['leader']
        };
      }
      if (item.id === 'sound_settings') {
        return {
          ...item,
          label: resolvedLabel,
          icon: resolvedIcon,
          categoryId: resolvedCategory,
          order: resolvedOrder,
          roles: safeRoles.filter(r => r !== 'leader' && r !== 'installer')
        };
      }
      if (item.id === 'installer_mgmt') {
        return {
          ...item,
          label: resolvedLabel,
          icon: resolvedIcon,
          categoryId: resolvedCategory,
          order: resolvedOrder,
          roles: ['super_admin', 'leader']
        };
      }
      if (item.id === 'sla_monitoring' || item.id === 'staff_leave_schedule') {
        return {
          ...item,
          label: resolvedLabel,
          icon: resolvedIcon,
          categoryId: resolvedCategory,
          order: resolvedOrder,
          roles: ['super_admin', 'dispatch', 'leader']
        };
      }

      return {
        ...item,
        label: resolvedLabel,
        icon: resolvedIcon,
        categoryId: resolvedCategory,
        order: resolvedOrder,
        roles: safeRoles.length > 0 ? safeRoles : canonicalDefault?.roles || ['super_admin']
      };
    });

  // Ensure every canonical default submenu item exists (preserves new items when upgrading old DB configs)
  for (const def of DEFAULT_SUBMENU_ITEMS) {
    if (!seen.has(def.id)) {
      seen.add(def.id);
      cleaned.push({ ...def });
    }
  }

  return cleaned.sort((a, b) => (a.order || 99) - (b.order || 99));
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

  const incomingVersion =
    typeof rawDoc.navigationVersion === 'number' && Number.isFinite(rawDoc.navigationVersion)
      ? rawDoc.navigationVersion
      : 0;
  const isLegacyPreV4 = incomingVersion < DEFAULT_NAVIGATION_DOC.navigationVersion;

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

  // Extract verification_desk if it was previously saved as a submenu item so we preserve its visibility/roles
  let legacySubVerification: NavSubmenuItem | undefined;
  const remainingRawSubmenus: NavSubmenuItem[] = [];
  for (const sub of rawSubmenus) {
    if (!sub || !sub.id) continue;
    if (String(sub.id).trim().toLowerCase() === 'verification_desk') {
      if (!legacySubVerification) {
        legacySubVerification = sub;
      }
      continue;
    }
    remainingRawSubmenus.push(sub);
  }

  // Move any legacy standalone items that belong in workspace submenu categories
  const existingSubIds = new Set(remainingRawSubmenus.map(s => String(s?.id || '').trim()));
  const filteredStandaloneInput: StandaloneMenuItem[] = [];

  for (const menu of rawStandalone) {
    if (!menu || !menu.id) continue;
    const id = String(menu.id).trim();
    if (isRemovedScheduleMenu(id, menu.label) || id === 'management_data_portal') {
      continue;
    }
    const defaultSub = DEFAULT_SUBMENU_BY_ID.get(id);
    if (defaultSub) {
      if (!existingSubIds.has(id)) {
        existingSubIds.add(id);
        remainingRawSubmenus.push({
          ...defaultSub,
          label:
            isLegacyPreV4 && isLegacyDefaultLabel(id, menu.label)
              ? defaultSub.label
              : menu.label || defaultSub.label,
          icon: isLegacyPreV4 ? defaultSub.icon : menu.icon || defaultSub.icon,
          visible: menu.visible !== undefined ? menu.visible : defaultSub.visible,
          roles: Array.isArray(menu.roles) && menu.roles.length > 0 ? menu.roles : defaultSub.roles
        });
      }
      continue;
    }
    filteredStandaloneInput.push(menu);
  }

  if (legacySubVerification && !filteredStandaloneInput.some(m => m.id === 'verification_desk')) {
    const defVer = DEFAULT_STANDALONE_BY_ID.get('verification_desk')!;
    const rawVerLabel = legacySubVerification.label?.trim();
    filteredStandaloneInput.push({
      id: 'verification_desk',
      label:
        isLegacyPreV4 && isLegacyDefaultLabel('verification_desk', rawVerLabel)
          ? defVer.label
          : rawVerLabel || defVer.label,
      icon: isLegacyPreV4 ? defVer.icon : legacySubVerification.icon?.trim() || defVer.icon,
      order: defVer.order,
      visible: legacySubVerification.visible !== undefined ? legacySubVerification.visible : true,
      roles:
        Array.isArray(legacySubVerification.roles) && legacySubVerification.roles.length > 0
          ? legacySubVerification.roles
          : ['super_admin', 'dispatch']
    });
  }

  const standaloneMenus = sanitizeStandaloneMenus(
    filteredStandaloneInput.length > 0 ? filteredStandaloneInput : DEFAULT_STANDALONE_MENUS,
    { upgradeLegacyDefaults: isLegacyPreV4 }
  );
  const validCategoryIds = new Set(categories.map(c => c.id));
  const submenuItems = sanitizeSubmenuItems(remainingRawSubmenus, validCategoryIds, {
    upgradeLegacyDefaults: isLegacyPreV4
  });

  return {
    categories,
    standaloneMenus,
    submenuItems,
    accordionSettings: rawDoc.accordionSettings || { allowMultipleOpenGroups: true },
    navigationVersion: Math.max(DEFAULT_NAVIGATION_DOC.navigationVersion, incomingVersion),
    updatedAt: rawDoc.updatedAt || new Date().toISOString(),
    updatedBy: rawDoc.updatedBy || 'System'
  };
}
