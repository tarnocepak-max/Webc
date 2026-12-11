import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { useUIConfig } from '../../context/UIConfigContext';
import { useToast } from '../../context/ToastContext';
import { useAnimation } from '../../context/AnimationContext';
import {
  Sliders,
  SlidersHorizontal,
  Users,
  Shield,
  List,
  MessageSquare,
  Volume2,
  LayoutTemplate,
  Database,
  GitBranch,
  Activity,
  Server,
  FileSpreadsheet,
  Lock,
  ShieldCheck,
  FolderTree,
  Building2,
  ShieldAlert,
  Clock,
  RefreshCw,
  ChevronRight,
  Mail,
  Palette,
  MapPin,
  Satellite
} from 'lucide-react';

// Sub-components
import { SystemSettings, SystemSettingsSection } from '../settings/SystemSettings';
import { UserManagementView } from '../users/UserManagementView';
import { ManagementRoleView } from '../users/ManagementRoleView';
import { DroplistManagementView } from '../settings/DroplistManagementView';
import { TemplateBuilder } from '../whatsapp/TemplateBuilder';
import { SoundSettingsView } from '../settings/SoundSettingsView';
import { UIConfigurationBuilder } from '../uiBuilder/UIConfigurationBuilder';
import { DatabaseManagementView } from '../database/DatabaseManagementView';
import { DatabaseSyncMonitoringView } from '../database/DatabaseSyncMonitoringView';
import { GoogleSheetsSyncView } from '../sheets/GoogleSheetsSyncView';
import { WorkflowManager } from '../workflows/WorkflowManager';
import { SystemHealthView } from '../settings/SystemHealthView';
import { AuditLogViewer } from '../audit/AuditLogViewer';
import { LoginLogView } from '../audit/LoginLogView';
import { NavigationConfigView } from './NavigationConfigView';
import { EmailNotificationCenterView } from '../settings/EmailNotificationCenterView';
import { OfflineSyncCenterView } from '../offline/OfflineSyncCenterView';
import { AppSettingNavDropdown, AppSettingNavItem } from './AppSettingNavDropdown';
import { buildAppSettingCategories } from '../../utils/uiLayoutHelpers';
import { RealtimeSyncIndicator } from '../common/RealtimeSyncIndicator';

export type SetupTabKey =
  | 'app_config'
  | 'master_data'
  | 'general'
  | 'nav_config'
  | 'ui_builder'
  | 'interface_behavior'
  | 'branding'
  | 'ops_telemetry'
  | 'db_monitoring'
  | 'offline_sync'
  | 'sheets_sync'
  | 'workflows'
  | 'whatsapp'
  | 'sound'
  | 'email_notifications'
  | 'health_logs'
  | 'health_audit'
  | 'health_login'
  | 'contractors'
  | 'coverage'
  | 'header_mapping'
  | 'droplists'
  | 'users'
  | 'roles'
  | 'database';

interface SetupCategoryDef {
  id: string;
  code: string;
  title: string;
  tabKeys: SetupTabKey[];
}

const SETUP_CATEGORIES: SetupCategoryDef[] = [
  {
    id: 'cat_general',
    code: '01 — GENERAL & APPLICATION',
    title: 'General & Application',
    tabKeys: ['app_config']
  },
  {
    id: 'cat_navigation_ui',
    code: '02 — NAVIGATION & INTERFACE',
    title: 'Navigation & Interface',
    tabKeys: ['nav_config', 'ui_builder', 'interface_behavior']
  },
  {
    id: 'cat_branding_theme',
    code: '03 — BRANDING & THEME',
    title: 'Branding & Theme',
    tabKeys: ['branding']
  },
  {
    id: 'cat_ops_telemetry',
    code: '04 — OPERATIONAL CORE & TELEMETRY',
    title: 'Operational Core & Telemetry',
    tabKeys: [
      'ops_telemetry',
      'db_monitoring',
      'offline_sync',
      'sheets_sync',
      'workflows',
      'whatsapp',
      'sound',
      'email_notifications',
      'health_logs',
      'health_audit',
      'health_login'
    ]
  },
  {
    id: 'cat_master_system',
    code: '05 — MASTER DATA & SYSTEM MANAGEMENT',
    title: 'Master Data & System Management',
    tabKeys: [
      'contractors',
      'coverage',
      'header_mapping',
      'droplists',
      'users',
      'roles',
      'database'
    ]
  }
];

interface SetupHubViewProps {
  initialTab?: SetupTabKey;
  initialDbSubTab?: 'management' | 'monitoring' | 'sheets' | 'offline_sync';
  onNavigateTab?: (tab: string) => void;
}

function resolveNormalizedTab(
  initialTab: SetupTabKey,
  initialDbSubTab?: 'management' | 'monitoring' | 'sheets' | 'offline_sync'
): SetupTabKey {
  if (initialTab === 'master_data' || initialTab === 'general') {
    return 'app_config';
  }
  if (initialTab === 'database') {
    if (initialDbSubTab === 'monitoring') return 'db_monitoring';
    if (initialDbSubTab === 'sheets') return 'sheets_sync';
    if (initialDbSubTab === 'offline_sync') return 'offline_sync';
    return 'database';
  }
  return initialTab;
}

export const SetupHubView: React.FC<SetupHubViewProps> = ({
  initialTab = 'app_config',
  initialDbSubTab = 'management',
  onNavigateTab
}) => {
  const {
    currentUser,
    users,
    contractors,
    coverageAreas,
    headerMappings,
    rootCauseCategories,
    databaseStatus,
    globalSyncStatus,
    lastSyncTime,
    refreshDatabaseData,
    hasPermission
  } = useApp();
  const {
    config,
    lastCloudSyncTime,
    standaloneMenus,
    submenuItems
  } = useUIConfig();
  const { toast } = useToast();
  const { triggerRefresh } = useAnimation();

  const normalizedInitialTab = resolveNormalizedTab(initialTab, initialDbSubTab);
  const [activeTab, setActiveTab] = useState<SetupTabKey>(normalizedInitialTab);
  const [isRefreshingCloud, setIsRefreshingCloud] = useState(false);

  useEffect(() => {
    setActiveTab(resolveNormalizedTab(initialTab, initialDbSubTab));
  }, [initialTab, initialDbSubTab]);

  const userRole = currentUser?.role || 'installer';

  // Check role-based tab access (App Flow: allow Superadmin and Dispatch)
  const isSuperadmin = userRole === 'super_admin';
  const isDispatch = userRole === 'dispatch';
  const canAccessSetupHub = isSuperadmin || isDispatch;
  const canViewUiBuilder = isSuperadmin || (isDispatch && hasPermission('ui_configuration'));
  const canViewSystemHealth = isSuperadmin || (isDispatch && hasPermission('system_health'));
  const canViewAuditLogs = isSuperadmin || (isDispatch && hasPermission('view_audit_logs'));
  const canManageUsers = isSuperadmin || (isDispatch && hasPermission('manage_users'));
  const canManageWhatsAppTemplates =
    isSuperadmin || (isDispatch && hasPermission('manage_whatsapp_templates'));
  const canAccessDatabase =
    isSuperadmin ||
    (isDispatch && (hasPermission('delete_wo_data') || hasPermission('database_management')));

  const totalNavMenusCount = useMemo(() => {
    return (standaloneMenus?.length || 0) + (submenuItems?.length || 0);
  }, [standaloneMenus, submenuItems]);

  const accessibleTabs = useMemo(() => {
    const tabs: AppSettingNavItem<SetupTabKey>[] = [];

    if (!canAccessSetupHub) {
      return tabs;
    }

    // 01. General & Application (Superadmin)
    if (isSuperadmin) {
      tabs.push({
        key: 'app_config',
        label: 'Konfigurasi Umum & Sesi',
        shortLabel: 'Konfigurasi Umum',
        description: 'Identitas white-label, tanggal operasional WIB & sesi staf',
        icon: Sliders
      });
    }

    // 02. Navigation & Interface (Superadmin, plus UI Builder if dynamically granted)
    if (isSuperadmin) {
      tabs.push({
        key: 'nav_config',
        label: 'Menu Navigasi',
        shortLabel: 'Navigasi',
        description: 'Struktur menu sidebar, ikon & visibilitas per role',
        icon: FolderTree,
        badge: totalNavMenusCount > 0 ? String(totalNavMenusCount) : undefined
      });
    }
    if (canViewUiBuilder) {
      tabs.push({
        key: 'ui_builder',
        label: 'Kolom & Tampilan UI',
        shortLabel: 'Tampilan UI',
        description: 'Konfigurasi kolom tabel WO, tampilan kartu & detail tiket',
        icon: LayoutTemplate,
        badge: `${config.ticketsTable.columns.length}`
      });
    }
    if (isSuperadmin) {
      tabs.push({
        key: 'interface_behavior',
        label: 'Preferensi Tampilan & Tabel',
        shortLabel: 'Preferensi UI',
        description: 'Kepadatan baris tabel WO, field kosong & perilaku sidebar mobile',
        icon: SlidersHorizontal
      });
    }

    // 03. Branding & Theme (Superadmin)
    if (isSuperadmin) {
      tabs.push({
        key: 'branding',
        label: 'Branding & Tema',
        shortLabel: 'Branding & Tema',
        description: 'Mode Light/Dark & palet aksen Light Mode dengan live preview',
        icon: Palette
      });
    }

    // 04. Operational Core & Telemetry
    if (isSuperadmin) {
      tabs.push({
        key: 'ops_telemetry',
        label: 'Operasional Core & Live GPS',
        shortLabel: 'Telemetri & GPS',
        description: 'Node cluster health /api/health, SSE heartbeat & GPS Installer',
        icon: Satellite
      });
      tabs.push({
        key: 'db_monitoring',
        label: 'Monitoring Realtime Sync',
        shortLabel: 'Realtime Sync',
        description: 'Pemantauan koneksi database, latensi & aliran sinkronisasi',
        icon: Server
      });
      tabs.push({
        key: 'offline_sync',
        label: 'Offline Sync Engine',
        shortLabel: 'Offline Sync',
        description: 'Antrean sinkronisasi offline, rekonsiliasi & pemulihan',
        icon: RefreshCw
      });
      tabs.push({
        key: 'sheets_sync',
        label: 'Google Sheets Live Sync',
        shortLabel: 'Sheets Sync',
        description: 'Integrasi spreadsheet, jadwal sinkronisasi & log ekspor',
        icon: FileSpreadsheet
      });
    }

    if (isSuperadmin || isDispatch) {
      tabs.push({
        key: 'workflows',
        label: 'Workflows & Otomasi',
        shortLabel: 'Workflows',
        description: 'Aturan distribusi WO, eskalasi & otomasi status operasional',
        icon: GitBranch
      });
      tabs.push({
        key: 'sound',
        label: 'Notifikasi & Audio',
        shortLabel: 'Notifikasi & Audio',
        description: 'Preferensi suara notifikasi, volume & alert operasional',
        icon: Volume2
      });
    }

    if (canManageWhatsAppTemplates) {
      tabs.push({
        key: 'whatsapp',
        label: 'Template WhatsApp',
        shortLabel: 'WhatsApp',
        description: 'Template pesan dinamis Leader, Installer & konfirmasi pelanggan',
        icon: MessageSquare
      });
    }

    if (isSuperadmin) {
      tabs.push({
        key: 'email_notifications',
        label: 'Email Notification',
        shortLabel: 'Email Alert',
        description: 'Pusat pengiriman email otomatis, penerima & log dispatch',
        icon: Mail
      });
    }
    if (canViewSystemHealth) {
      tabs.push({
        key: 'health_logs',
        label: 'Status Kesehatan Sistem',
        shortLabel: 'Kesehatan Sistem',
        description: 'Diagnostik runtime server, memori & ketersediaan layanan',
        icon: Activity
      });
    }
    if (canViewAuditLogs) {
      tabs.push({
        key: 'health_audit',
        label: 'Audit Trail Log',
        shortLabel: 'Audit Log',
        description: 'Jejak audit perubahan konfigurasi & aktivitas Work Order',
        icon: Shield
      });
    }
    if (isSuperadmin) {
      tabs.push({
        key: 'health_login',
        label: 'Riwayat Sesi & Login',
        shortLabel: 'Login Log',
        description: 'Log autentikasi pengguna, perangkat & aktivitas sesi',
        icon: Lock
      });
    }

    // 05. Master Data & System Management
    if (isSuperadmin) {
      tabs.push({
        key: 'contractors',
        label: 'Master Kontraktor',
        shortLabel: 'Kontraktor',
        description: 'Daftar vendor kontraktor resmi, kode & kontak operasional',
        icon: Building2,
        badge: contractors.length > 0 ? String(contractors.length) : undefined
      });
      tabs.push({
        key: 'coverage',
        label: 'Coverage Area & Cluster',
        shortLabel: 'Coverage Area',
        description: 'Pengaturan wilayah cakupan kerja & daftar cluster FTTH',
        icon: MapPin,
        badge: coverageAreas.length > 0 ? String(coverageAreas.length) : undefined
      });
      tabs.push({
        key: 'header_mapping',
        label: 'Alias Header Impor',
        shortLabel: 'Alias Header',
        description: 'Kamus alias kolom untuk auto-mapping impor Excel/CSV/WebCC',
        icon: FileSpreadsheet,
        badge: headerMappings.length > 0 ? String(headerMappings.length) : undefined
      });
    }

    if (isSuperadmin || isDispatch) {
      tabs.push({
        key: 'droplists',
        label: 'Kategori Report',
        shortLabel: 'Kategori',
        description: 'Taksonomi status laporan, alasan kendala & root cause WO',
        icon: List,
        badge: rootCauseCategories.length > 0 ? String(rootCauseCategories.length) : undefined
      });
    }

    if (canManageUsers) {
      tabs.push({
        key: 'users',
        label: 'Pengguna & Akun',
        shortLabel: 'Pengguna',
        description: 'Kelola akun Superadmin, Dispatch, Leader & Installer',
        icon: Users,
        badge: users.length > 0 ? String(users.length) : undefined
      });
    }
    if (isSuperadmin) {
      tabs.push({
        key: 'roles',
        label: 'Role & Permission',
        shortLabel: 'RBAC',
        description: 'Matriks izin granular RBAC & pengawasan scope per role',
        icon: Shield,
        badge: '4'
      });
    }
    if (canAccessDatabase) {
      tabs.push({
        key: 'database',
        label: 'Database & Backup',
        shortLabel: 'Database & Backup',
        description: 'Manajemen database, snapshot backup & pembersihan data WO',
        icon: Database
      });
    }

    return tabs;
  }, [
    canAccessSetupHub,
    isSuperadmin,
    isDispatch,
    canViewUiBuilder,
    canViewSystemHealth,
    canViewAuditLogs,
    canManageUsers,
    canManageWhatsAppTemplates,
    canAccessDatabase,
    totalNavMenusCount,
    config.ticketsTable.columns.length,
    contractors.length,
    coverageAreas.length,
    headerMappings.length,
    users.length,
    rootCauseCategories.length
  ]);

  if (!canAccessSetupHub) {
    return (
      <div className="card-3d-lavender rounded-2xl p-6 sm:p-8 border border-rose-200 dark:border-rose-900/70 text-center max-w-lg mx-auto space-y-4 my-8">
        <div className="w-12 h-12 bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 rounded-2xl flex items-center justify-center mx-auto shadow-xs">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white text-base">
          Akses Ditolak: APP SETTING
        </h3>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-relaxed">
          Halaman App Setting MoraJaws dilindungi dan tidak dapat diakses oleh peran <strong>{userRole}</strong>.
        </p>
      </div>
    );
  }

  // Ensure active tab is allowed, otherwise fallback to first accessible
  const currentTab = accessibleTabs.some(t => t.key === activeTab) ? activeTab : (accessibleTabs[0]?.key || 'sound');
  const activeTabMeta = accessibleTabs.find(t => t.key === currentTab) || accessibleTabs[0];

  // Build grouped categories strictly filtered by accessibleTabs (empty categories omitted)
  const visibleCategories = useMemo(() => {
    return buildAppSettingCategories(accessibleTabs, SETUP_CATEGORIES);
  }, [accessibleTabs]);

  const activeCategoryMeta = useMemo(() => {
    return visibleCategories.find(c => c.items.some(i => i.key === currentTab)) || visibleCategories[0];
  }, [visibleCategories, currentTab]);

  // Global numbered index lookup following grouped display order
  const tabNumberMap = useMemo(() => {
    const map = new Map<SetupTabKey, string>();
    let idx = 0;
    visibleCategories.forEach(cat => {
      cat.items.forEach(item => {
        idx += 1;
        map.set(item.key, String(idx).padStart(2, '0'));
      });
    });
    return map;
  }, [visibleCategories]);

  const formattedLastModified = lastCloudSyncTime
    ? `${new Date(lastCloudSyncTime).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit'
      })} WIB`
    : 'Belum disinkronkan';

  const handleManualCloudRefresh = async () => {
    setIsRefreshingCloud(true);
    try {
      await triggerRefresh(
        async () => {
          await refreshDatabaseData();
        },
        'Refreshing System Configuration...',
        'Menyegarkan status konfigurasi & database dari server',
        { mode: 'banner' }
      );
      toast.success('Status konfigurasi & database berhasil disegarkan.');
    } finally {
      setIsRefreshingCloud(false);
    }
  };

  const handleOpenSystemSettingsSection = (section: SystemSettingsSection) => {
    if (section === 'general_identity') setActiveTab('app_config');
    else if (section === 'interface_behavior') setActiveTab('interface_behavior');
    else if (section === 'branding') setActiveTab('branding');
    else if (section === 'ops_telemetry') setActiveTab('ops_telemetry');
    else if (section === 'contractors') setActiveTab('contractors');
    else if (section === 'coverage') setActiveTab('coverage');
    else if (section === 'header_mapping') setActiveTab('header_mapping');
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* MOBILE CLUSTER STATUS STRIP */}
      <div className="lg:hidden flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#3B1D78] shadow-xs text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                databaseStatus === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {databaseStatus === 'connected' ? 'Database Terhubung' : 'Mode Lokal'}
          </span>
          <span className="text-[var(--theme-border-strong)] dark:text-[#4B386B]">·</span>
          <span className="font-mono font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] truncate">
            {isRefreshingCloud ? 'Syncing...' : globalSyncStatus.label}
          </span>
        </div>

        <button
          type="button"
          onClick={handleManualCloudRefresh}
          disabled={isRefreshingCloud}
          className="mj-btn-superadmin-lilac px-2.5 py-1 rounded-lg text-[10.5px] font-bold gap-1 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isRefreshingCloud ? 'animate-spin' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      {/* ZONE A: COMPACT APP SETTING HERO HEADER */}
      <div className="card-3d-lavender rounded-2xl px-4 sm:px-6 py-4 sm:py-5 text-[var(--theme-text-primary)] dark:text-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:border-transparent dark:bg-gradient-to-b dark:from-[#6b103b] dark:to-[#480123] dark:text-white dark:shadow-[0_2px_0_#260112] whitespace-nowrap">
                {currentUser?.role?.replace('_', ' ')} · {accessibleTabs.length} MODUL
              </span>
              <RealtimeSyncIndicator
                state={isRefreshingCloud ? 'syncing' : globalSyncStatus.state}
                lastUpdatedAt={lastSyncTime}
                showTime
                variant="pill"
                title={globalSyncStatus.detailLabel}
                labels={{
                  polling: globalSyncStatus.label,
                  reconnecting: globalSyncStatus.label
                }}
              />

              {activeCategoryMeta && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] bg-[var(--theme-primary-soft)] dark:bg-[#2A164F] px-2.5 py-0.5 rounded-md border border-[var(--theme-primary-border)] dark:border-[#4A258D]">
                  <span>{activeCategoryMeta.code}</span>
                  <ChevronRight className="w-3 h-3" />
                  <span>{activeTabMeta?.label}</span>
                </span>
              )}
            </div>

            <h1 className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
              APP SETTING
            </h1>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
              <span className="inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                <span>Status Database: </span>
                <strong className="font-mono text-[var(--theme-text-primary)] dark:text-white">
                  {databaseStatus === 'connected' ? 'Terhubung' : 'Mode Lokal'}
                </strong>
              </span>
              <span className="text-[var(--theme-border-strong)] dark:text-[#4B386B]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--theme-text-muted)] dark:text-[#CABDE8]" />
                <span>
                  Last Modified: <span className="font-mono tabular-nums">{formattedLastModified}</span> oleh{' '}
                  <strong className="text-[var(--theme-text-primary)] dark:text-white">
                    {currentUser?.name || 'Super Admin'}
                  </strong>
                </span>
              </span>
            </div>
          </div>

          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 bg-[var(--theme-bg)] dark:bg-[#160D29] px-3.5 py-2 rounded-xl border border-[var(--theme-border)] dark:border-[#3B1D78] text-xs shadow-[inset_0_1px_2px_rgba(var(--theme-text-rgb),0.04)]">
              <ShieldCheck className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
              <span className="text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">Hak Akses:</span>
              <span className="font-extrabold font-mono uppercase text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                {currentUser?.role?.replace('_', ' ')}
              </span>
            </div>

            <button
              type="button"
              onClick={handleManualCloudRefresh}
              disabled={isRefreshingCloud}
              className="mj-btn-superadmin-lilac px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
              title="Segarkan seluruh data App Setting dari server"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingCloud ? 'animate-spin' : ''}`} />
              <span>Sync Cloud</span>
            </button>

            {isSuperadmin && currentTab !== 'roles' && (
              <button
                type="button"
                onClick={() => setActiveTab('roles')}
                className="mj-btn-superadmin-primary px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Hak Akses</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ZONE B: SINGLE 3D LIGHT NEON GLASSMORPHISM NAVIGATION DROPDOWN */}
      <AppSettingNavDropdown<SetupTabKey>
        categories={visibleCategories}
        activeKey={currentTab}
        onSelect={key => setActiveTab(key)}
        tabNumberMap={tabNumberMap}
        totalModules={accessibleTabs.length}
      />

      {/* ZONE C: FULL-WIDTH CONTENT WORKSPACE */}
      <div className="w-full min-w-0 transition-all">
        {/* 01. General & Application */}
        {currentTab === 'app_config' && isSuperadmin && (
          <SystemSettings
            controlledSection="general_identity"
            embeddedInSetupHub
            onOpenSection={handleOpenSystemSettingsSection}
          />
        )}

        {/* 02. Navigation & Interface */}
        {currentTab === 'nav_config' && isSuperadmin && <NavigationConfigView />}

        {currentTab === 'ui_builder' && canViewUiBuilder && (
          <UIConfigurationBuilder
            onNavigateToTickets={onNavigateTab ? () => onNavigateTab('tickets') : undefined}
          />
        )}

        {currentTab === 'interface_behavior' && isSuperadmin && (
          <SystemSettings
            controlledSection="interface_behavior"
            embeddedInSetupHub
            onOpenSection={handleOpenSystemSettingsSection}
          />
        )}

        {/* 03. Branding & Theme */}
        {currentTab === 'branding' && isSuperadmin && (
          <SystemSettings
            controlledSection="branding"
            embeddedInSetupHub
            onOpenSection={handleOpenSystemSettingsSection}
          />
        )}

        {/* 04. Operational Core & Telemetry */}
        {currentTab === 'ops_telemetry' && isSuperadmin && (
          <SystemSettings
            controlledSection="ops_telemetry"
            embeddedInSetupHub
            onOpenSection={handleOpenSystemSettingsSection}
          />
        )}

        {currentTab === 'db_monitoring' && isSuperadmin && <DatabaseSyncMonitoringView />}
        {currentTab === 'offline_sync' && isSuperadmin && <OfflineSyncCenterView />}
        {currentTab === 'sheets_sync' && isSuperadmin && <GoogleSheetsSyncView />}

        {currentTab === 'workflows' && (isSuperadmin || isDispatch) && <WorkflowManager />}
        {currentTab === 'whatsapp' && canManageWhatsAppTemplates && <TemplateBuilder />}
        {currentTab === 'sound' && (isSuperadmin || isDispatch) && (
          <SoundSettingsView
            onNavigateTab={onNavigateTab}
            onOpenEmailNotifications={isSuperadmin ? () => setActiveTab('email_notifications') : undefined}
          />
        )}
        {currentTab === 'email_notifications' && isSuperadmin && <EmailNotificationCenterView />}
        {currentTab === 'health_logs' && canViewSystemHealth && <SystemHealthView />}
        {currentTab === 'health_audit' && canViewAuditLogs && <AuditLogViewer />}
        {currentTab === 'health_login' && isSuperadmin && <LoginLogView />}

        {/* 05. Master Data & System Management */}
        {currentTab === 'contractors' && isSuperadmin && (
          <SystemSettings
            controlledSection="contractors"
            embeddedInSetupHub
            onOpenSection={handleOpenSystemSettingsSection}
          />
        )}
        {currentTab === 'coverage' && isSuperadmin && (
          <SystemSettings
            controlledSection="coverage"
            embeddedInSetupHub
            onOpenSection={handleOpenSystemSettingsSection}
          />
        )}
        {currentTab === 'header_mapping' && isSuperadmin && (
          <SystemSettings
            controlledSection="header_mapping"
            embeddedInSetupHub
            onOpenSection={handleOpenSystemSettingsSection}
          />
        )}
        {currentTab === 'droplists' && (isSuperadmin || isDispatch) && <DroplistManagementView />}
        {currentTab === 'users' && canManageUsers && (
          <UserManagementView onOpenRolesTab={() => setActiveTab('roles')} />
        )}
        {currentTab === 'roles' && isSuperadmin && (
          <ManagementRoleView onJumpSetupTab={tab => setActiveTab(tab as SetupTabKey)} />
        )}
        {currentTab === 'database' && canAccessDatabase && <DatabaseManagementView />}
      </div>
    </div>
  );
};
