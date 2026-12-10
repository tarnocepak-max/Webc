import React, { useState, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { useUIConfig } from '../../context/UIConfigContext';
import { Contractor, GpsTrackingConfig } from '../../types/index.ts';
import {
  Settings,
  Plus,
  Check,
  Save,
  MapPin,
  AlertCircle,
  Palette,
  Clock,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Info,
  ShieldAlert,
  Loader2,
  Satellite,
  RotateCcw
} from 'lucide-react';
import { getJakartaDateString } from '../../services/appointmentDateParser';
import { getGlobalConfig, saveGlobalConfig } from '../../services/globalConfigService';
import { DEFAULT_FRONTEND_GPS_CONFIG } from '../../services/installerGpsTrackingService';
import { DroplistManagementView } from './DroplistManagementView';
import { SoundSettingsView } from './SoundSettingsView';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';
import {
  LIGHT_THEME_PALETTE_LIST,
  LightThemeAccentId,
  normalizeLightThemeAccent,
  resolveEffectiveDarkMode
} from '../../constants/lightThemePalettes';

export type SystemSettingsSection =
  | 'core_config'
  | 'general_identity'
  | 'interface_behavior'
  | 'ops_telemetry'
  | 'contractors'
  | 'coverage'
  | 'header_mapping'
  | 'branding'
  | 'system_session'
  | 'report_dropdowns'
  | 'sound_settings';

interface SystemSettingsProps {
  defaultTab?: SystemSettingsSection;
  controlledSection?: SystemSettingsSection;
  embeddedInSetupHub?: boolean;
  onOpenSection?: (section: SystemSettingsSection) => void;
}

function getAppSyncStatusTextClass(syncStatus?: string | null): string {
  const normalized = String(syncStatus ?? '').trim().toUpperCase();
  if (normalized === 'SAVED') {
    return 'text-emerald-700 dark:text-emerald-300';
  }
  if (normalized === 'ERROR') {
    return 'text-rose-700 dark:text-rose-300';
  }
  if (normalized === 'OFFLINE') {
    return 'text-amber-700 dark:text-amber-300';
  }
  if (normalized === 'LOADING' || normalized === 'SYNCING') {
    return 'text-sky-700 dark:text-sky-300';
  }
  return 'text-slate-600 dark:text-slate-300';
}

interface HealthTelemetry {
  status?: string;
  backend?: { active?: boolean; runtime?: string; port?: number };
  database?: { active?: boolean; primaryTarget?: string; status?: string };
  server?: { name?: string; status?: string; environment?: string; uptimeSeconds?: number; timestamp?: string };
  supabase?: { status?: string; latencyMs?: number | null; message?: string };
  databaseStats?: { totalTickets?: number | null; totalUsers?: number | null; totalContractors?: number | null; totalAuditLogs?: number | null };
}

export const SystemSettings: React.FC<SystemSettingsProps> = ({
  defaultTab = 'core_config',
  controlledSection,
  embeddedInSetupHub = false,
  onOpenSection
}) => {
  const {
    headerMappings,
    updateHeaderMapping,
    contractors,
    addContractor,
    coverageAreas,
    addCoverageArea,
    currentUser,
    operationalDate,
    setOperationalDate,
    setIsSessionModalOpen,
    databaseStatus,
    syncStatus,
    tickets,
    users,
    refreshDatabaseData
  } = useApp();

  const {
    config,
    previewPrimaryColor,
    setPreviewPrimaryColor,
    setGlobalTheme,
    setShowEmptyFields,
    updateAndroidSettings
  } = useUIConfig();

  const initialTab: SystemSettingsSection =
    embeddedInSetupHub && (defaultTab === 'report_dropdowns' || defaultTab === 'sound_settings')
      ? 'general_identity'
      : defaultTab;

  const [activeTab, setActiveTab] = useState<SystemSettingsSection>(initialTab);
  const effectiveTab: SystemSettingsSection =
    embeddedInSetupHub && controlledSection ? controlledSection : activeTab;
  const isSuperAdmin = currentUser.role === 'super_admin';
  const [operationalDateInput, setOperationalDateInput] = useState(operationalDate);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Live cluster telemetry from /api/health
  const [healthData, setHealthData] = useState<HealthTelemetry | null>(null);
  const [isLoadingTelemetry, setIsLoadingTelemetry] = useState(false);

  const fetchHealthTelemetry = useCallback(async () => {
    setIsLoadingTelemetry(true);
    try {
      const res = await fetch('/api/health', { credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        setHealthData(json);
      }
    } catch {
      // keep previous snapshot silently if offline
    } finally {
      setIsLoadingTelemetry(false);
    }
  }, []);

  useEffect(() => {
    fetchHealthTelemetry();
  }, [fetchHealthTelemetry]);

  useEffect(() => {
    setOperationalDateInput(operationalDate);
  }, [operationalDate]);

  // Contractor Form State
  const [showAddContractor, setShowAddContractor] = useState(false);
  const [newCName, setNewCName] = useState('');
  const [newCCode, setNewCCode] = useState('');
  const [newCAreas, setNewCAreas] = useState('');
  const [newCPhone, setNewCPhone] = useState('');
  const [newCEmail, setNewCEmail] = useState('');

  // Coverage Area Form State
  const [showAddArea, setShowAddArea] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaClusters, setNewAreaClusters] = useState('');

  // Header Mapping Edit
  const [editingField, setEditingField] = useState<string | null>(null);
  const [aliasInput, setAliasInput] = useState('');

  // Embedded table header filter/sort state (contractors + header_mapping)
  const [contractorSearch, setContractorSearch] = useState('');
  const [contractorStatusFilter, setContractorStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');
  const [contractorSort, setContractorSort] = useState<SortState>({ column: null, direction: null });
  const [mappingSearch, setMappingSearch] = useState('');
  const [mappingCategoryFilter, setMappingCategoryFilter] = useState('ALL');
  const [mappingRequiredFilter, setMappingRequiredFilter] = useState<'ALL' | 'required' | 'optional'>('ALL');
  const [mappingSort, setMappingSort] = useState<SortState>({ column: null, direction: null });

  // Branding state (synchronized with confirmed cloud config unless user is actively previewing/editing)
  const savedPrimaryColor = normalizeLightThemeAccent(config.global.primaryColor);
  const [appNameInput, setAppNameInput] = useState(config.global.appName || 'MoraJaws');
  const [isBrandingNameDirty, setIsBrandingNameDirty] = useState(false);
  const [appPrimaryColor, setAppPrimaryColor] = useState<LightThemeAccentId>(savedPrimaryColor);

  useEffect(() => {
    if (!isBrandingNameDirty) {
      setAppNameInput(config.global.appName || 'MoraJaws');
    }
  }, [config.global.appName, isBrandingNameDirty]);

  useEffect(() => {
    if (previewPrimaryColor === null) {
      setAppPrimaryColor(savedPrimaryColor);
    }
  }, [savedPrimaryColor, previewPrimaryColor]);

  // Clear unsaved ephemeral preview when leaving App Setting
  useEffect(() => {
    return () => {
      setPreviewPrimaryColor(null);
    };
  }, []);

  const handleSelectAccentPreview = (nextValue: string) => {
    const normalized = normalizeLightThemeAccent(nextValue);
    setAppPrimaryColor(normalized);
    if (normalized === savedPrimaryColor) {
      setPreviewPrimaryColor(null);
    } else {
      setPreviewPrimaryColor(normalized);
    }
  };

  const handleCancelBrandingPreview = () => {
    setPreviewPrimaryColor(null);
    setAppPrimaryColor(savedPrimaryColor);
    setAppNameInput(config.global.appName || 'MoraJaws');
    setIsBrandingNameDirty(false);
  };

  // GPS Tracking Config state (Superadmin configurable)
  const [gpsConfig, setGpsConfig] = useState<GpsTrackingConfig>(() => ({ ...DEFAULT_FRONTEND_GPS_CONFIG }));
  const [gpsConfigVersion, setGpsConfigVersion] = useState<number | undefined>(undefined);
  const [isLoadingGpsConfig, setIsLoadingGpsConfig] = useState(false);

  const loadGpsTrackingConfig = useCallback(async () => {
    setIsLoadingGpsConfig(true);
    try {
      const res = await getGlobalConfig<Partial<GpsTrackingConfig>>('gps_tracking_config');
      if (res.value) {
        setGpsConfig({
          ...DEFAULT_FRONTEND_GPS_CONFIG,
          ...res.value
        });
      } else {
        setGpsConfig({ ...DEFAULT_FRONTEND_GPS_CONFIG });
      }
      setGpsConfigVersion(res.version);
    } catch {
      // Keep default values silently
    } finally {
      setIsLoadingGpsConfig(false);
    }
  }, []);

  useEffect(() => {
    if (effectiveTab === 'system_session' || effectiveTab === 'ops_telemetry') {
      void loadGpsTrackingConfig();
    }
  }, [effectiveTab, loadGpsTrackingConfig]);

  if (currentUser.role !== 'super_admin') {
    return (
      <div className="card-3d-lavender rounded-2xl p-8 text-center max-w-lg mx-auto space-y-4 my-8">
        <div className="w-12 h-12 bg-rose-100 dark:bg-rose-950/80 text-[#BA1A1A] dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white text-base">
          Akses Ditolak: Otoritas App Setting Dibatasi
        </h3>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-relaxed">
          Parameter kontraktor, cakupan area, dan pemetaan kolom dalam App Setting MoraJaws hanya dapat diakses oleh <strong>Superadmin</strong>.
        </p>
        <div className="p-3 mj-tactile-well text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-medium">
          Akun Anda: <span className="font-bold capitalize text-[var(--theme-text-primary)] dark:text-white">{currentUser.name} ({currentUser.role})</span>.
        </div>
      </div>
    );
  }

  const triggerNotice = (msg: string) => {
    setErrorNotice(null);
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const triggerError = (msg: string) => {
    setNotice(null);
    setErrorNotice(msg);
  };

  // Handlers
  const handleCreateContractor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      triggerError('Akses ditolak: hanya Super Admin yang dapat menambah master kontraktor.');
      return;
    }
    if (!newCName.trim() || !newCCode.trim()) {
      triggerError('Nama dan kode kontraktor wajib diisi.');
      return;
    }

    const areas = newCAreas.split(',').map(s => s.trim()).filter(Boolean);
    setIsSaving(true);
    try {
      const res = await addContractor({
        name: newCName.trim(),
        code: newCCode.trim().toUpperCase(),
        coverageAreas: areas,
        phone: newCPhone.trim(),
        email: newCEmail.trim(),
        active: true
      });
      if (!res.success) {
        triggerError(res.error || 'Gagal menyimpan kontraktor ke database.');
        return;
      }
      const createdName = newCName.trim();
      setNewCName('');
      setNewCCode('');
      setNewCAreas('');
      setNewCPhone('');
      setNewCEmail('');
      setShowAddContractor(false);
      triggerNotice(`Kontraktor "${createdName}" berhasil disimpan ke database.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      triggerError('Akses ditolak: hanya Super Admin yang dapat menambah coverage area.');
      return;
    }
    if (!newAreaName.trim()) {
      triggerError('Nama coverage area wajib diisi.');
      return;
    }

    const clusters = newAreaClusters.split(',').map(s => s.trim()).filter(Boolean);
    setIsSaving(true);
    try {
      const res = await addCoverageArea({
        name: newAreaName.trim(),
        clusters,
        active: true
      });
      if (!res.success) {
        triggerError(res.error || 'Gagal menyimpan coverage area ke database.');
        return;
      }
      const createdArea = newAreaName.trim();
      setNewAreaName('');
      setNewAreaClusters('');
      setShowAddArea(false);
      triggerNotice(`Coverage Area "${createdArea}" berhasil disimpan ke database.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAliases = async (field: string) => {
    if (!isSuperAdmin) {
      triggerError('Akses ditolak: hanya Super Admin yang dapat mengubah kamus alias header.');
      return;
    }
    const splitted = aliasInput
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(s => s.length > 0);

    setIsSaving(true);
    try {
      const res = await updateHeaderMapping(field, splitted);
      if (!res.success) {
        triggerError(res.error || 'Gagal memperbarui alias header ke database.');
        return;
      }
      setEditingField(null);
      triggerNotice(`Alias untuk ${field} berhasil disimpan ke database.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      triggerError('Akses ditolak: hanya Super Admin yang dapat mengubah branding global.');
      return;
    }
    setIsSaving(true);
    try {
      const preservedAppName = embeddedInSetupHub
        ? (config.global.appName || 'MoraJaws')
        : (appNameInput.trim() || 'MoraJaws');
      const res = await setGlobalTheme({
        appName: preservedAppName,
        primaryColor: appPrimaryColor
      });
      if (!res.success) {
        triggerError(res.error || 'Gagal menyimpan branding ke database.');
        return;
      }
      setIsBrandingNameDirty(false);
      setPreviewPrimaryColor(null);
      triggerNotice('Pengaturan tema & aksen branding global berhasil disimpan ke database.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner (Hidden when embedded cleanly in App Setting MoraJaws) */}
      {!embeddedInSetupHub && (
        <div className="card-3d-lavender rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:border-transparent dark:from-[#35105E] dark:to-[#7135B5] dark:text-white flex items-center justify-center shrink-0 shadow-xs dark:shadow-[0_4px_12px_rgba(88,20,156,0.28)]">
              <Settings className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:border-transparent dark:bg-gradient-to-r dark:from-[#6b103b] dark:to-[#480123] dark:text-white shadow-xs">
                  MASTER DATA • SUPERADMIN
                </span>
                <span className="text-[11px] font-bold text-[var(--theme-text-muted)] dark:text-[#D8B4FE]/75">
                  MORAJAWS OPS COMMAND
                </span>
              </div>
              <h3 className="font-display text-base sm:text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                Parameter Sistem &amp; Master Data Operasional
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Kelola master vendor kontraktor, cakupan coverage area, kamus alias header impor, dan identitas operasional.
              </p>
            </div>
          </div>
        </div>
      )}

      {!isSuperAdmin && (
        <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-lg text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Mode Hanya-Baca: Anda melihat konfigurasi global dalam mode read-only. Hanya <strong>Super Admin</strong> yang dapat mengubah dan menyimpan parameter global ke database.</span>
        </div>
      )}

      {errorNotice && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 rounded text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorNotice}</span>
        </div>
      )}

      {notice && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded text-xs flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Standalone switcher (when mounted outside SetupHubView; zero horizontal tabs) */}
      {!embeddedInSetupHub && (
        <div className="card-3d-lavender rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
            Kategori Pengaturan Sistem
          </span>
          <select
            aria-label="Pilih Kategori Pengaturan Sistem"
            value={activeTab}
            onChange={e => setActiveTab(e.target.value as SystemSettingsSection)}
            className="px-3 py-2 rounded-xl tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] font-bold text-[var(--theme-text-primary)] dark:text-white focus:outline-none"
          >
            <option value="core_config">Operasional Core &amp; Telemetri</option>
            <option value="contractors">Master Kontraktor ({contractors.length})</option>
            <option value="coverage">Coverage Area &amp; Cluster ({coverageAreas.length})</option>
            <option value="header_mapping">Alias Header Impor ({headerMappings.length})</option>
            <option value="branding">Branding &amp; Tema</option>
            <option value="system_session">Sesi Staf &amp; WIB</option>
            <option value="report_dropdowns">Kategori Report</option>
            <option value="sound_settings">Sound &amp; Notifikasi</option>
          </select>
        </div>
      )}

      {/* SECTION: GENERAL & APPLICATION (Identitas, Tanggal WIB & Sesi Staf) */}
      {effectiveTab === 'general_identity' && (
        <div className="space-y-5">
          <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/50 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] flex items-center justify-center shrink-0 shadow-[0_2px_0_var(--theme-border)] dark:shadow-none">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-extrabold text-base text-[var(--theme-text-primary)] dark:text-white">
                    Konfigurasi Umum &amp; Identitas Aplikasi
                  </h3>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    Pengaturan nama aplikasi white-label, timezone operasional WIB, dan tanggal acuan kalender kerja.
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[var(--theme-primary-soft)] dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] self-start sm:self-auto shrink-0">
                Scope: Global System
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Nama Aplikasi / White Label
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={!isSuperAdmin || isSaving}
                    value={appNameInput}
                    onChange={e => {
                      setIsBrandingNameDirty(true);
                      setAppNameInput(e.target.value);
                    }}
                    placeholder="MoraJaws"
                    className="flex-1 px-3 py-2 rounded-xl tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white focus:outline-none disabled:opacity-60"
                  />
                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={async () => {
                        setIsSaving(true);
                        try {
                          const res = await setGlobalTheme({
                            appName: appNameInput.trim() || 'MoraJaws'
                          });
                          if (!res.success) {
                            triggerError(res.error || 'Gagal memperbarui nama aplikasi.');
                          } else {
                            setIsBrandingNameDirty(false);
                            triggerNotice(`Nama aplikasi "${appNameInput.trim() || 'MoraJaws'}" disimpan ke PostgreSQL.`);
                          }
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      className="mj-btn-superadmin-primary px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                    >
                      Simpan
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]/75">
                  Tampil pada header, sidebar, dan portal login staf.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Timezone Operasional FTTH
                </label>
                <div className="flex items-center justify-between px-3 py-2 rounded-xl tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]">
                  <span>Asia/Jakarta (WIB) — Terkunci SOP</span>
                  <Lock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#A78BFA] shrink-0" />
                </div>
                <p className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]/75">
                  Seluruh pencatatan SLA, appointment, dan rollover 00:00 berpatokan pada WIB.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                  Tanggal Acuan Operasional (todayWIB)
                </div>
                <div className="text-base sm:text-lg font-extrabold font-mono text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
                  {operationalDate} <span className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">(WIB)</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  disabled={!isSuperAdmin || isSaving}
                  value={operationalDateInput}
                  onChange={e => setOperationalDateInput(e.target.value)}
                  className="px-3 py-1.5 tactile-debossed-input bg-white dark:bg-[#160D29] rounded-xl text-xs font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!isSuperAdmin || isSaving}
                  onClick={async () => {
                    if (!isSuperAdmin) return;
                    setIsSaving(true);
                    try {
                      const res = await setOperationalDate(operationalDateInput);
                      if (!res.success) {
                        triggerError(res.error || 'Gagal menyimpan tanggal operasional.');
                      } else {
                        triggerNotice(`Tanggal operasional global diperbarui ke ${operationalDateInput} (WIB).`);
                      }
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="mj-btn-superadmin-primary px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Terapkan'}
                </button>
                <button
                  type="button"
                  disabled={!isSuperAdmin || isSaving}
                  onClick={async () => {
                    if (!isSuperAdmin) return;
                    const realDate = getJakartaDateString(0);
                    setIsSaving(true);
                    try {
                      const res = await setOperationalDate(realDate);
                      if (!res.success) {
                        triggerError(res.error || 'Gagal mereset tanggal operasional.');
                      } else {
                        setOperationalDateInput(realDate);
                        triggerNotice(`Tanggal operasional direset ke aktual WIB: ${realDate}.`);
                      }
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="mj-btn-superadmin-lilac px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Reset Hari Ini (Aktual WIB)
                </button>
              </div>
            </div>
          </div>

          <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/40 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h4 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Manajemen Sesi Staf (Dispatch, Leader, Installer) &amp; Idle Timeout
                </h4>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                  Pantau sesi staf yang aktif, revokasi akses perangkat yang mencurigakan, dan atur batas waktu inaktivitas (idle timeout) serta batas sesi bersamaan.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 mj-tactile-well border border-[var(--theme-border)] dark:border-[#35105E] rounded-xl">
              <div className="space-y-1.5 text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>Autentikasi role server-side tanpa token rahasia di client</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--theme-primary)] dark:bg-[#A855F7]" />
                  <span>Sesi otomatis kedaluwarsa setelah idle timeout tercapai</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsSessionModalOpen(true)}
                className="btn-3d-primary px-5 py-2.5 font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>Buka Panel Manajemen Sesi Staf</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: NAVIGATION & INTERFACE — PREFERENSI TAMPILAN & TABEL */}
      {effectiveTab === 'interface_behavior' && (
        <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--theme-border)] dark:border-[#35105E]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/50 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-extrabold text-base text-[var(--theme-text-primary)] dark:text-white">
                  Preferensi Tampilan Tabel &amp; Perilaku Antarmuka
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Atur kepadatan baris tabel Work Order, visibilitas field kosong pada WO Fullview, serta perilaku sidebar pada perangkat Android.
                </p>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2.5 max-w-xl">
            <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
              Kepadatan Tabel Work Order
            </div>
            <div className="mj-seg-track p-1 rounded-xl flex items-center gap-1">
              {(['compact', 'comfortable', 'spacious'] as const).map(dens => {
                const isActive = config.global.density === dens;
                return (
                  <button
                    key={dens}
                    type="button"
                    disabled={!isSuperAdmin || isSaving}
                    onClick={async () => {
                      const res = await setGlobalTheme({ density: dens });
                      if (res.success) triggerNotice(`Kepadatan tabel diubah ke "${dens}".`);
                    }}
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold capitalize transition-all cursor-pointer disabled:opacity-60 ${
                      isActive
                        ? 'btn-3d-primary text-white'
                        : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:bg-white/80 dark:hover:bg-[#261942]'
                    }`}
                  >
                    {dens}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E] rounded-2xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)]/80 dark:bg-[#160D29]/75">
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                  Tampilkan Field Kosong di Detail Tiket (WO Fullview)
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Menampilkan seluruh atribut canonical 17 section walaupun nilainya belum terisi.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.ticketDetail.showEmptyFields}
                disabled={!isSuperAdmin}
                onClick={async () => {
                  const nextVal = !config.ticketDetail.showEmptyFields;
                  const res = await setShowEmptyFields(nextVal);
                  if (res.success) triggerNotice(`Tampilkan field kosong: ${nextVal ? 'Aktif' : 'Disembunyikan'}.`);
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-all cursor-pointer disabled:opacity-50 ${
                  config.ticketDetail.showEmptyFields ? 'mj-switch-track-on' : 'mj-switch-track-off'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full mj-switch-thumb transition-transform ${
                    config.ticketDetail.showEmptyFields ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                  Auto-Close Sidebar pada Perangkat Mobile / Android
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Menutup panel navigasi secara otomatis setelah berpindah halaman di layar kecil.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.device?.android?.autoCloseSidebarOnNavigate !== false}
                disabled={!isSuperAdmin}
                onClick={async () => {
                  const currentVal = config.device?.android?.autoCloseSidebarOnNavigate !== false;
                  const res = await updateAndroidSettings({ autoCloseSidebarOnNavigate: !currentVal });
                  if (res.success) triggerNotice(`Auto-close sidebar mobile: ${!currentVal ? 'Aktif' : 'Nonaktif'}.`);
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-all cursor-pointer disabled:opacity-50 ${
                  config.device?.android?.autoCloseSidebarOnNavigate !== false ? 'mj-switch-track-on' : 'mj-switch-track-off'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full mj-switch-thumb transition-transform ${
                    config.device?.android?.autoCloseSidebarOnNavigate !== false ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: OPERATIONAL CORE & TELEMETRY (Cluster Health + Live GPS Installer) */}
      {effectiveTab === 'ops_telemetry' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 8 Columns: Konfigurasi Live GPS Tracking Installer */}
          <div className="xl:col-span-8 card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--theme-secondary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/40 text-[#2E7D8B] dark:text-[#D8B4FE] flex items-center justify-center shrink-0">
                  <Satellite className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <h4 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Konfigurasi Live GPS Tracking Installer (Otomatis Pasca-Login)
                  </h4>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                    Atur interval sinkronisasi posisi GPS, ambang pergerakan (Haversine), timeout heartbeat Online/Offline, ambang status Location Stale, dan retensi riwayat koordinat.
                  </p>
                </div>
              </div>
              {isLoadingGpsConfig && (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--theme-primary)] dark:text-[#7135B5] shrink-0" />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer">
                <div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Aktifkan Live GPS Tracking</div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Global switch pelacakan GPS Installer</div>
                </div>
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin || isSaving}
                  checked={gpsConfig.enabled}
                  onChange={e => setGpsConfig(prev => ({ ...prev, enabled: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--theme-primary)] dark:accent-[#58149C]"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer">
                <div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Otomatis Aktif Saat Login Installer</div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Mulai watchPosition segera setelah login sukses</div>
                </div>
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin || isSaving}
                  checked={gpsConfig.autoStartOnLogin}
                  onChange={e => setGpsConfig(prev => ({ ...prev, autoStartOnLogin: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--theme-primary)] dark:accent-[#58149C]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Interval Sinkronisasi GPS (detik)
                </label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.syncIntervalSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, syncIntervalSeconds: Number(e.target.value) || 20 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Jarak Minimal Perubahan (meter)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.minDistanceMeters}
                  onChange={e => setGpsConfig(prev => ({ ...prev, minDistanceMeters: Number(e.target.value) || 0 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Interval Heartbeat Sesi (detik)
                </label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.heartbeatIntervalSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, heartbeatIntervalSeconds: Number(e.target.value) || 20 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Timeout Offline Heartbeat (detik)
                </label>
                <input
                  type="number"
                  min={15}
                  max={600}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.heartbeatTimeoutSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, heartbeatTimeoutSeconds: Number(e.target.value) || 60 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Ambang Location Stale (detik)
                </label>
                <input
                  type="number"
                  min={15}
                  max={900}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.locationStaleThresholdSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, locationStaleThresholdSeconds: Number(e.target.value) || 90 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Retensi Riwayat Koordinat (hari)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.historyRetentionDays}
                  onChange={e => setGpsConfig(prev => ({ ...prev, historyRetentionDays: Number(e.target.value) || 30 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
              <button
                type="button"
                disabled={!isSuperAdmin || isSaving}
                onClick={() => setGpsConfig({ ...DEFAULT_FRONTEND_GPS_CONFIG })}
                className="btn-3d-lilac px-3.5 py-2 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>

              <button
                type="button"
                disabled={!isSuperAdmin || isSaving}
                onClick={async () => {
                  if (!isSuperAdmin) {
                    triggerError('Akses ditolak: hanya Super Admin yang dapat menyimpan konfigurasi Live GPS.');
                    return;
                  }
                  setIsSaving(true);
                  try {
                    const res = await saveGlobalConfig('gps_tracking_config', gpsConfig, {
                      expectedVersion: gpsConfigVersion,
                      module: 'gps_tracking',
                      description: 'Installer Automatic Live GPS Tracking Configuration'
                    });
                    setGpsConfig(res.value);
                    setGpsConfigVersion(res.version);
                    triggerNotice('Konfigurasi Live GPS Tracking Installer berhasil disimpan & disiarkan real-time.');
                  } catch (err: any) {
                    triggerError(err?.message || 'Gagal menyimpan konfigurasi Live GPS Tracking.');
                    if (err?.code === 'VERSION_CONFLICT') {
                      await loadGpsTrackingConfig();
                    }
                  } finally {
                    setIsSaving(false);
                  }
                }}
                className="mj-btn-superadmin-primary px-5 py-2.5 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Menyimpan...' : 'Simpan Konfigurasi Live GPS'}</span>
              </button>
            </div>
          </div>

          {/* Right 4 Columns: Live Node Telemetri Cluster & Health */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-gradient-to-br from-[var(--theme-primary-soft)] via-[var(--theme-bg)] to-[var(--theme-secondary-soft)] text-[var(--theme-text-primary)] border-[var(--theme-primary-border)] shadow-[0_4px_14px_rgba(var(--theme-text-rgb),0.06)] dark:bg-none dark:bg-[#160D29] dark:text-white rounded-2xl border dark:border-[#35105E] p-5 dark:shadow-[0_4px_0_#0d061b] space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/50 flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                    <Server className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-display font-bold text-sm leading-tight">Node Telemetri Cluster &amp; Health</h4>
                    <span className="text-[10.5px] text-[var(--theme-primary-deep)] dark:text-[#A78BFA]">Live dari /api/health</span>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-extrabold uppercase ${
                    healthData?.database?.active || databaseStatus === 'connected'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-[#16A36A]/20 dark:text-emerald-300 dark:border-[#16A36A]/40'
                      : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-[#E59A27]/20 dark:text-amber-300 dark:border-[#E59A27]/40'
                  }`}
                >
                  {healthData?.database?.active || databaseStatus === 'connected' ? 'NORMAL' : 'LOKAL'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Database</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white truncate mt-0.5">
                    {healthData?.database?.primaryTarget || 'Supabase PG'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Backend</div>
                  <div className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] truncate mt-0.5">
                    {healthData?.backend?.runtime || 'Node Express'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Latency</div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                    {typeof healthData?.supabase?.latencyMs === 'number'
                      ? `${healthData.supabase.latencyMs} ms`
                      : databaseStatus === 'connected'
                      ? 'Aktif'
                      : '-'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Uptime</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
                    {typeof healthData?.server?.uptimeSeconds === 'number'
                      ? `${Math.floor(healthData.server.uptimeSeconds / 60)}m ${healthData.server.uptimeSeconds % 60}s`
                      : '-'}
                  </div>
                </div>
                <div className="col-span-2 p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between gap-2">
                  <span className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Sinkronisasi Status</span>
                  <span className={`font-mono font-bold ${getAppSyncStatusTextClass(syncStatus)}`}>{syncStatus || '-'}</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                  Populasi Entitas Terverifikasi
                </div>
                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div className="p-1.5 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29]/80 border border-[var(--theme-border)] dark:border-[#35105E]/80">
                    <div className="font-mono font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      {healthData?.databaseStats?.totalTickets ?? tickets.length}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]/75">Work Order</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29]/80 border border-[var(--theme-border)] dark:border-[#35105E]/80">
                    <div className="font-mono font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      {healthData?.databaseStats?.totalUsers ?? users.length}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]/75">Akun Staf</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29]/80 border border-[var(--theme-border)] dark:border-[#35105E]/80">
                    <div className="font-mono font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      {healthData?.databaseStats?.totalContractors ?? contractors.length}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]/75">Kontraktor</div>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/90 dark:bg-[#100820] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">SSE Heartbeat Stream</span>
                  <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                    {typeof healthData?.supabase?.latencyMs === 'number'
                      ? `${healthData.supabase.latencyMs}ms RTT`
                      : databaseStatus === 'connected'
                      ? 'Stream Ready'
                      : 'Standby'}
                  </span>
                </div>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 240 42"
                  className="w-full h-9 overflow-visible"
                  fill="none"
                >
                  <defs>
                    <linearGradient id="mjPulseGradTelemetry" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="var(--theme-primary)" />
                      <stop offset="50%" stopColor="var(--theme-secondary)" />
                      <stop offset="100%" stopColor="#10B981" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 24 L26 24 L36 14 L46 30 L56 18 L66 24 L94 24 L104 9 L114 34 L124 17 L134 24 L164 24 L174 13 L184 29 L194 21 L204 24 L240 24"
                    stroke="url(#mjPulseGradTelemetry)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              <button
                type="button"
                disabled={isLoadingTelemetry}
                onClick={async () => {
                  await Promise.all([fetchHealthTelemetry(), refreshDatabaseData()]);
                  triggerNotice('Telemetri cluster dan data cloud berhasil disegarkan.');
                }}
                className={`mj-btn-superadmin-primary w-full py-2.5 px-3 rounded-xl text-xs font-bold gap-2 cursor-pointer ${
                  isLoadingTelemetry ? 'mj-btn-loading' : ''
                }`}
              >
                {isLoadingTelemetry ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Refresh Telemetri &amp; Re-Sync Cloud</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 0: CORE OPERATIONAL CONFIG & LIVE CLUSTER TELEMETRY */}
      {effectiveTab === 'core_config' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 8 Columns: Master Data & Konfigurasi Operasional Core */}
          <div className="xl:col-span-8 card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/50 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] flex items-center justify-center shrink-0 shadow-[0_2px_0_var(--theme-border)] dark:shadow-none">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-extrabold text-base text-[var(--theme-text-primary)] dark:text-white">
                    Master Data &amp; Konfigurasi Operasional Core
                  </h3>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    Pengaturan identitas white-label, tanggal operasional WIB, dan perilaku antarmuka global.
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[var(--theme-primary-soft)] dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] self-start sm:self-auto shrink-0">
                Scope: Global System
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Nama Aplikasi / White Label
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={!isSuperAdmin || isSaving}
                    value={appNameInput}
                    onChange={e => setAppNameInput(e.target.value)}
                    placeholder="MoraJaws"
                    className="flex-1 px-3 py-2 rounded-xl tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white focus:outline-none disabled:opacity-60"
                  />
                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={async () => {
                        setIsSaving(true);
                        try {
                          const res = await setGlobalTheme({
                            appName: appNameInput.trim() || 'MoraJaws'
                          });
                          if (!res.success) {
                            triggerError(res.error || 'Gagal memperbarui nama aplikasi.');
                          } else {
                            triggerNotice(`Nama aplikasi "${appNameInput.trim() || 'MoraJaws'}" disimpan ke PostgreSQL.`);
                          }
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      className="mj-btn-superadmin-primary px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                    >
                      Simpan
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]/75">
                  Tampil pada header, sidebar, dan portal login staf.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                  Timezone Operasional FTTH
                </label>
                <div className="flex items-center justify-between px-3 py-2 rounded-xl tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-bold text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]">
                  <span>Asia/Jakarta (WIB) — Terkunci SOP</span>
                  <Lock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#A78BFA] shrink-0" />
                </div>
                <p className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]/75">
                  Seluruh pencatatan SLA, appointment, dan rollover 00:00 berpatokan pada WIB.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                  Tanggal Acuan Operasional (todayWIB)
                </div>
                <div className="text-base sm:text-lg font-extrabold font-mono text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
                  {operationalDate} <span className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">(WIB)</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  disabled={!isSuperAdmin || isSaving}
                  value={operationalDateInput}
                  onChange={e => setOperationalDateInput(e.target.value)}
                  className="px-3 py-1.5 tactile-debossed-input bg-white dark:bg-[#160D29] rounded-xl text-xs font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!isSuperAdmin || isSaving}
                  onClick={async () => {
                    if (!isSuperAdmin) return;
                    setIsSaving(true);
                    try {
                      const res = await setOperationalDate(operationalDateInput);
                      if (!res.success) {
                        triggerError(res.error || 'Gagal menyimpan tanggal operasional.');
                      } else {
                        triggerNotice(`Tanggal operasional diperbarui ke ${operationalDateInput} (WIB).`);
                      }
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="mj-btn-superadmin-primary px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Terapkan
                </button>
                <button
                  type="button"
                  disabled={!isSuperAdmin || isSaving}
                  onClick={async () => {
                    if (!isSuperAdmin) return;
                    const realDate = getJakartaDateString(0);
                    setIsSaving(true);
                    try {
                      const res = await setOperationalDate(realDate);
                      if (!res.success) {
                        triggerError(res.error || 'Gagal mereset tanggal operasional.');
                      } else {
                        setOperationalDateInput(realDate);
                        triggerNotice(`Tanggal operasional direset ke aktual WIB: ${realDate}.`);
                      }
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="mj-btn-superadmin-lilac px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Aktual WIB
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Preferensi Tampilan &amp; Guardrails Global
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="p-3.5 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2.5">
                  <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    Mode Tema Antarmuka
                  </div>
                  <div className="mj-seg-track p-1 rounded-xl flex items-center gap-1">
                    {(['light', 'dark', 'system'] as const).map(mode => {
                      const isActive = config.global.themeMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          disabled={!isSuperAdmin || isSaving}
                          onClick={async () => {
                            const res = await setGlobalTheme({ themeMode: mode });
                            if (res.success) triggerNotice(`Tema antarmuka diubah ke "${mode}".`);
                          }}
                          className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold capitalize transition-all cursor-pointer disabled:opacity-60 ${
                            isActive
                              ? 'btn-3d-primary text-white'
                              : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:bg-white/80 dark:hover:bg-[#261942]'
                          }`}
                        >
                          {mode}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2.5">
                  <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    Kepadatan Tabel Work Order
                  </div>
                  <div className="mj-seg-track p-1 rounded-xl flex items-center gap-1">
                    {(['compact', 'comfortable', 'spacious'] as const).map(dens => {
                      const isActive = config.global.density === dens;
                      return (
                        <button
                          key={dens}
                          type="button"
                          disabled={!isSuperAdmin || isSaving}
                          onClick={async () => {
                            const res = await setGlobalTheme({ density: dens });
                            if (res.success) triggerNotice(`Kepadatan tabel diubah ke "${dens}".`);
                          }}
                          className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold capitalize transition-all cursor-pointer disabled:opacity-60 ${
                            isActive
                              ? 'btn-3d-primary text-white'
                              : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:bg-white/80 dark:hover:bg-[#261942]'
                          }`}
                        >
                          {dens}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E] rounded-2xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)]/80 dark:bg-[#160D29]/75">
                <div className="p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                      Tampilkan Field Kosong di Detail Tiket (WO Fullview)
                    </div>
                    <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                      Menampilkan seluruh atribut canonical 17 section walaupun nilainya belum terisi.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.ticketDetail.showEmptyFields}
                    disabled={!isSuperAdmin}
                    onClick={async () => {
                      const nextVal = !config.ticketDetail.showEmptyFields;
                      const res = await setShowEmptyFields(nextVal);
                      if (res.success) triggerNotice(`Tampilkan field kosong: ${nextVal ? 'Aktif' : 'Disembunyikan'}.`);
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-all cursor-pointer disabled:opacity-50 ${
                      config.ticketDetail.showEmptyFields ? 'mj-switch-track-on' : 'mj-switch-track-off'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full mj-switch-thumb transition-transform ${
                        config.ticketDetail.showEmptyFields ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                      Auto-Close Sidebar pada Perangkat Mobile / Android
                    </div>
                    <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                      Menutup panel navigasi secara otomatis setelah berpindah halaman di layar kecil.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.device?.android?.autoCloseSidebarOnNavigate !== false}
                    disabled={!isSuperAdmin}
                    onClick={async () => {
                      const currentVal = config.device?.android?.autoCloseSidebarOnNavigate !== false;
                      const res = await updateAndroidSettings({ autoCloseSidebarOnNavigate: !currentVal });
                      if (res.success) triggerNotice(`Auto-close sidebar mobile: ${!currentVal ? 'Aktif' : 'Nonaktif'}.`);
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-all cursor-pointer disabled:opacity-50 ${
                      config.device?.android?.autoCloseSidebarOnNavigate !== false ? 'mj-switch-track-on' : 'mj-switch-track-off'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full mj-switch-thumb transition-transform ${
                        config.device?.android?.autoCloseSidebarOnNavigate !== false ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right 4 Columns: Live Node Telemetri Cluster & Health + Master Control Notice */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-gradient-to-br from-[var(--theme-primary-soft)] via-[var(--theme-bg)] to-[var(--theme-secondary-soft)] text-[var(--theme-text-primary)] border-[var(--theme-primary-border)] shadow-[0_4px_14px_rgba(var(--theme-text-rgb),0.06)] dark:bg-none dark:bg-[#160D29] dark:text-white rounded-2xl border dark:border-[#35105E] p-5 dark:shadow-[0_4px_0_#0d061b] space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/50 flex items-center justify-center text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                    <Server className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-display font-bold text-sm leading-tight">Node Telemetri Cluster &amp; Health</h4>
                    <span className="text-[10.5px] text-[var(--theme-primary-deep)] dark:text-[#A78BFA]">Live dari /api/health</span>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-extrabold uppercase ${
                    healthData?.database?.active || databaseStatus === 'connected'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-[#16A36A]/20 dark:text-emerald-300 dark:border-[#16A36A]/40'
                      : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-[#E59A27]/20 dark:text-amber-300 dark:border-[#E59A27]/40'
                  }`}
                >
                  {healthData?.database?.active || databaseStatus === 'connected' ? 'NORMAL' : 'LOKAL'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Database</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white truncate mt-0.5">
                    {healthData?.database?.primaryTarget || 'Supabase PG'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Backend</div>
                  <div className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] truncate mt-0.5">
                    {healthData?.backend?.runtime || 'Node Express'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Latency</div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                    {typeof healthData?.supabase?.latencyMs === 'number'
                      ? `${healthData.supabase.latencyMs} ms`
                      : databaseStatus === 'connected'
                      ? 'Aktif'
                      : '-'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Uptime</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
                    {typeof healthData?.server?.uptimeSeconds === 'number'
                      ? `${Math.floor(healthData.server.uptimeSeconds / 60)}m ${healthData.server.uptimeSeconds % 60}s`
                      : '-'}
                  </div>
                </div>
                <div className="col-span-2 p-2.5 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between gap-2">
                  <span className="text-[9.5px] text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">Sinkronisasi Status</span>
                  <span className={`font-mono font-bold ${getAppSyncStatusTextClass(syncStatus)}`}>{syncStatus || '-'}</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/80 dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                  Populasi Entitas Terverifikasi
                </div>
                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div className="p-1.5 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29]/80 border border-[var(--theme-border)] dark:border-[#35105E]/80">
                    <div className="font-mono font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      {healthData?.databaseStats?.totalTickets ?? tickets.length}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]/75">Work Order</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29]/80 border border-[var(--theme-border)] dark:border-[#35105E]/80">
                    <div className="font-mono font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      {healthData?.databaseStats?.totalUsers ?? users.length}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]/75">Akun Staf</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29]/80 border border-[var(--theme-border)] dark:border-[#35105E]/80">
                    <div className="font-mono font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white tabular-nums">
                      {healthData?.databaseStats?.totalContractors ?? contractors.length}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]/75">Kontraktor</div>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/90 dark:bg-[#100820] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase font-bold">SSE Heartbeat Stream</span>
                  <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                    {typeof healthData?.supabase?.latencyMs === 'number'
                      ? `${healthData.supabase.latencyMs}ms RTT`
                      : databaseStatus === 'connected'
                      ? 'Stream Ready'
                      : 'Standby'}
                  </span>
                </div>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 240 42"
                  className="w-full h-9 overflow-visible"
                  fill="none"
                >
                  <defs>
                    <linearGradient id="mjPulseGrad" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="var(--theme-primary)" />
                      <stop offset="50%" stopColor="var(--theme-secondary)" />
                      <stop offset="100%" stopColor="#10B981" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 24 L26 24 L36 14 L46 30 L56 18 L66 24 L94 24 L104 9 L114 34 L124 17 L134 24 L164 24 L174 13 L184 29 L194 21 L204 24 L240 24"
                    stroke="url(#mjPulseGrad)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              <button
                type="button"
                disabled={isLoadingTelemetry}
                onClick={async () => {
                  await Promise.all([fetchHealthTelemetry(), refreshDatabaseData()]);
                  triggerNotice('Telemetri cluster dan data cloud berhasil disegarkan.');
                }}
                className={`mj-btn-superadmin-primary w-full py-2.5 px-3 rounded-xl text-xs font-bold gap-2 cursor-pointer ${
                  isLoadingTelemetry ? 'mj-btn-loading' : ''
                }`}
              >
                {isLoadingTelemetry ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Refresh Telemetri &amp; Re-Sync Cloud</span>
              </button>
            </div>

            <div className="card-3d-lavender rounded-2xl p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    Master Control Notice
                  </div>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-relaxed">
                    Perubahan konfigurasi global disebarkan ke seluruh sesi Dispatch, Leader, dan Installer melalui jalur SSE PostgreSQL secara real-time.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsSessionModalOpen(true)}
                className="mj-btn-superadmin-lilac w-full py-2 px-3 rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Kelola Sesi Staf Aktif</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: MASTER CONTRACTORS */}
      {effectiveTab === 'contractors' && (
        <div className="card-3d-lavender rounded-2xl p-5 space-y-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white text-sm">
                Daftar Vendor Kontraktor Resmi
              </h4>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Pendaftaran akun Leader wajib memilih kontraktor dari daftar master ini.
              </p>
            </div>

            <button
              type="button"
              disabled={!isSuperAdmin || isSaving}
              onClick={() => setShowAddContractor(!showAddContractor)}
              className="mj-btn-superadmin-primary px-3.5 py-2 rounded-xl font-bold gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Kontraktor Baru</span>
            </button>
          </div>

          {showAddContractor && isSuperAdmin && (
            <form onSubmit={handleCreateContractor} className="p-4 mj-tactile-well border border-[var(--theme-primary-border)] dark:border-[#35105E] rounded-xl space-y-3">
              <h5 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white text-xs">Form Kontraktor Baru</h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">Nama Kontraktor *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: PT Fiber Optik Mandiri"
                    value={newCName}
                    onChange={e => setNewCName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl tactile-debossed-input bg-white dark:bg-[#1E1238] text-[var(--theme-text-primary)] dark:text-white text-xs focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">Kode Singkatan *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: FOM"
                    value={newCCode}
                    onChange={e => setNewCCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl tactile-debossed-input bg-white dark:bg-[#1E1238] text-[var(--theme-text-primary)] dark:text-white text-xs font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">Coverage Area (Pisahkan Koma)</label>
                  <input
                    type="text"
                    placeholder="Contoh: Jakarta Selatan, Depok"
                    value={newCAreas}
                    onChange={e => setNewCAreas(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl tactile-debossed-input bg-white dark:bg-[#1E1238] text-[var(--theme-text-primary)] dark:text-white text-xs focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">No. Kontak / Hotline</label>
                  <input
                    type="text"
                    placeholder="0812xxxxxxxx"
                    value={newCPhone}
                    onChange={e => setNewCPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl tactile-debossed-input bg-white dark:bg-[#1E1238] text-[var(--theme-text-primary)] dark:text-white text-xs font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">Email Operasional</label>
                  <input
                    type="email"
                    placeholder="ops@fibermandiri.co.id"
                    value={newCEmail}
                    onChange={e => setNewCEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl tactile-debossed-input bg-white dark:bg-[#1E1238] text-[var(--theme-text-primary)] dark:text-white text-xs focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddContractor(false)}
                  className="btn-3d-lilac px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Simpan Kontraktor
                </button>
              </div>
            </form>
          )}

          {(() => {
            const cq = contractorSearch.trim().toLowerCase();
            const filteredContractors = contractors.filter(c => {
              if (contractorStatusFilter === 'active' && !c.active) return false;
              if (contractorStatusFilter === 'inactive' && c.active) return false;
              if (cq) {
                return (
                  String(c.name || '').toLowerCase().includes(cq) ||
                  String(c.code || '').toLowerCase().includes(cq) ||
                  String(c.leaderName || '').toLowerCase().includes(cq) ||
                  c.coverageAreas.some(a => a.toLowerCase().includes(cq))
                );
              }
              return true;
            });
            const sortedContractors = sortDataArray(filteredContractors, contractorSort, (c, col) => {
              switch (col) {
                case 'name':
                  return c.name || null;
                case 'code':
                  return c.code || null;
                case 'leaderName':
                  return c.leaderName || null;
                case 'status':
                  return c.active ? 'Aktif' : 'Nonaktif';
                default:
                  return null;
              }
            });
            const contractorFilterCount =
              (contractorSearch.trim() ? 1 : 0) + (contractorStatusFilter !== 'ALL' ? 1 : 0);
            return (
              <ResponsiveDataTable<Contractor>
                data={sortedContractors}
                getRowKey={(c, cIdx) => `settings-contractor-row-${c.id || c.name}-${cIdx}`}
                sortKey={contractorSort.column}
                sortDirection={contractorSort.direction}
                onSort={col =>
                  setContractorSort(prev => ({
                    column: prev.column === col && getNextSortDirection(prev.direction) === null ? null : col,
                    direction: prev.column === col ? getNextSortDirection(prev.direction) : 'asc'
                  }))
                }
                activeFilterCount={contractorFilterCount}
                onResetFilters={() => {
                  setContractorSearch('');
                  setContractorStatusFilter('ALL');
                  setContractorSort({ column: null, direction: null });
                }}
                emptyState={{
                  title: 'Belum ada vendor kontraktor',
                  description: 'Tambahkan vendor kontraktor baru atau reset filter untuk melihat daftar kontraktor.'
                }}
                mobileTitle={c => <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">{c.name}</span>}
                mobileSubtitle={c => (
                  <span className="font-mono text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                    Kode: {c.code} · Leader: {c.leaderName || 'Belum ada leader'}
                  </span>
                )}
                mobileStatus={c => (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ECFDF5] text-[#15803D] dark:bg-emerald-950/60 dark:text-emerald-300">
                    {c.active ? 'Aktif' : 'Nonaktif'}
                  </span>
                )}
                columns={[
                  {
                    key: 'name',
                    label: 'Nama Vendor',
                    priority: 'hidden_mobile',
                    sortable: true,
                    headerControl: {
                      kind: 'search',
                      value: contractorSearch,
                      onChange: setContractorSearch,
                      placeholder: 'Cari nama, kode, leader, area...'
                    },
                    render: c => <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">{c.name}</span>
                  },
                  {
                    key: 'code',
                    label: 'Kode',
                    priority: 'hidden_mobile',
                    sortable: true,
                    render: c => (
                      <span className="font-mono text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-bold">{c.code}</span>
                    )
                  },
                  {
                    key: 'leaderName',
                    label: 'Leader / Korlap',
                    priority: 'primary',
                    sortable: true,
                    render: c =>
                      c.leaderName ? (
                        <span className="font-medium text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">{c.leaderName}</span>
                      ) : (
                        <span className="text-[var(--theme-text-muted)] italic">Belum ada leader</span>
                      )
                  },
                  {
                    key: 'coverageAreas',
                    label: 'Coverage Area',
                    priority: 'primary',
                    render: c => (
                      <div className="flex flex-wrap gap-1">
                        {c.coverageAreas.map(a => (
                          <span
                            key={a}
                            className="px-2 py-0.5 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[10px] font-semibold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] border border-[var(--theme-primary-border)] dark:border-transparent"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )
                  },
                  {
                    key: 'contact',
                    label: 'Kontak',
                    priority: 'secondary',
                    render: c => (
                      <div className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        <div>{c.phone || '-'}</div>
                        <div className="text-[11px] text-[var(--theme-text-muted)]">{c.email || ''}</div>
                      </div>
                    )
                  },
                  {
                    key: 'status',
                    label: 'Status',
                    priority: 'hidden_mobile',
                    sortable: true,
                    headerControl: {
                      kind: 'select',
                      value: contractorStatusFilter,
                      allLabel: 'Semua Status',
                      options: [
                        { value: 'active', label: 'Aktif' },
                        { value: 'inactive', label: 'Nonaktif' }
                      ],
                      onChange: val => setContractorStatusFilter(val as 'ALL' | 'active' | 'inactive')
                    },
                    render: c => (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ECFDF5] text-[#15803D] dark:bg-emerald-950/60 dark:text-emerald-300">
                        {c.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    )
                  }
                ] satisfies ResponsiveColumn<Contractor>[]}
              />
            );
          })()}
        </div>
      )}

      {activeTab === 'coverage' && (
        <div className="card-3d-lavender rounded-2xl p-5 space-y-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white text-sm">
                Wilayah Cakupan &amp; Cluster Layanan
              </h4>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                Data master area untuk alokasi otomatis penugasan kontraktor dan pemetaan beban kerja.
              </p>
            </div>

            <button
              type="button"
              disabled={!isSuperAdmin || isSaving}
              onClick={() => setShowAddArea(!showAddArea)}
              className="mj-btn-superadmin-primary px-3.5 py-2 rounded-xl font-bold gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Coverage Area Baru</span>
            </button>
          </div>

          {showAddArea && isSuperAdmin && (
            <form onSubmit={handleCreateArea} className="p-4 mj-tactile-well border border-[var(--theme-primary-border)] dark:border-[#35105E] rounded-xl space-y-3">
              <h5 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white text-xs">Form Area Baru</h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">Nama Area / Kota *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Bogor Kota"
                    value={newAreaName}
                    onChange={e => setNewAreaName(e.target.value)}
                    className="w-full px-3 py-2 tactile-debossed-input rounded-xl bg-white dark:bg-[#1E1238] text-xs focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">Daftar Cluster (Pisahkan Koma)</label>
                  <input
                    type="text"
                    placeholder="Contoh: Baranangsiang Indah, Pajajaran Hills, Cimahpar Permai"
                    value={newAreaClusters}
                    onChange={e => setNewAreaClusters(e.target.value)}
                    className="w-full px-3 py-2 tactile-debossed-input rounded-xl bg-white dark:bg-[#1E1238] text-xs focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddArea(false)}
                  className="btn-3d-lilac px-3.5 py-2 rounded-xl font-bold text-xs cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn-3d-primary px-4 py-2 rounded-xl font-bold text-xs cursor-pointer"
                >
                  Simpan Area
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {coverageAreas.map(area => (
              <div
                key={area.id}
                className="p-4 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] bg-[var(--theme-bg)] dark:bg-[#160D29] space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white text-sm flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#2E7D8B] dark:text-[#D8B4FE]" />
                    <span>{area.name}</span>
                  </span>
                  <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-[var(--theme-secondary-soft)] text-[#2E7D8B] border border-[var(--theme-primary-border)] dark:border-transparent dark:bg-[#35105E] dark:text-[#D8B4FE] tabular-nums">
                    {area.clusters.length} Cluster
                  </span>
                </div>

                <div className="pt-1">
                  <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8] uppercase font-semibold block mb-1">Cluster Terdaftar:</span>
                  <div className="flex flex-wrap gap-1">
                    {area.clusters.map(cluster => (
                      <span key={cluster} className="px-2 py-0.5 rounded-lg bg-white dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        {cluster}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'header_mapping' && (
        <div className="bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#35105E] p-5 shadow-[0_2px_10px_rgba(var(--theme-text-rgb),0.04)] space-y-4 text-xs">
          <h4 className="font-bold text-[var(--theme-text-primary)] dark:text-white text-sm">
            Kamus Alias Header Terdaftar ({headerMappings.length} Fields)
          </h4>

          {(() => {
            const mq = mappingSearch.trim().toLowerCase();
            const categoryOpts = Array.from(new Set(headerMappings.map(m => m.category).filter(Boolean)))
              .sort((a, b) => a.localeCompare(b))
              .map(cat => ({ value: cat, label: cat.toUpperCase() }));
            const filteredMappings = headerMappings.filter(m => {
              if (mappingCategoryFilter !== 'ALL' && m.category !== mappingCategoryFilter) return false;
              if (mappingRequiredFilter === 'required' && !m.required) return false;
              if (mappingRequiredFilter === 'optional' && m.required) return false;
              if (mq) {
                return (
                  String(m.standardField || '').toLowerCase().includes(mq) ||
                  String(m.label || '').toLowerCase().includes(mq) ||
                  m.aliases.some(a => a.toLowerCase().includes(mq))
                );
              }
              return true;
            });
            const sortedMappings = sortDataArray(filteredMappings, mappingSort, (m, col) => {
              switch (col) {
                case 'standardField':
                  return m.standardField || null;
                case 'label':
                  return m.label || null;
                case 'category':
                  return m.category || null;
                case 'required':
                  return m.required ? 1 : 0;
                default:
                  return null;
              }
            });
            const mappingFilterCount =
              (mappingSearch.trim() ? 1 : 0) +
              (mappingCategoryFilter !== 'ALL' ? 1 : 0) +
              (mappingRequiredFilter !== 'ALL' ? 1 : 0);
            return (
          <ResponsiveDataTable
            data={sortedMappings}
            getRowKey={m => m.standardField}
            sortKey={mappingSort.column}
            sortDirection={mappingSort.direction}
            onSort={col =>
              setMappingSort(prev => ({
                column: prev.column === col && getNextSortDirection(prev.direction) === null ? null : col,
                direction: prev.column === col ? getNextSortDirection(prev.direction) : 'asc'
              }))
            }
            activeFilterCount={mappingFilterCount}
            onResetFilters={() => {
              setMappingSearch('');
              setMappingCategoryFilter('ALL');
              setMappingRequiredFilter('ALL');
              setMappingSort({ column: null, direction: null });
            }}
            mobileTitle={m => (
              <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">{m.standardField}</span>
            )}
            mobileSubtitle={m => `${m.label} · ${m.category}`}
            mobileStatus={m =>
              m.required ? (
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-[#DC4C5A] text-[10px] font-bold">
                  Wajib
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[var(--theme-text-muted)] text-[10px] font-semibold">
                  Opsional
                </span>
              )
            }
            columns={[
              {
                key: 'standardField',
                label: 'Standard Field',
                priority: 'hidden_mobile',
                sortable: true,
                headerControl: {
                  kind: 'search',
                  value: mappingSearch,
                  onChange: setMappingSearch,
                  placeholder: 'Cari field, label, atau alias...'
                },
                render: mapping => (
                  <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] whitespace-nowrap">
                    {mapping.standardField}
                  </span>
                )
              },
              {
                key: 'label',
                label: 'Label',
                priority: 'hidden_mobile',
                sortable: true,
                render: mapping => (
                  <span className="font-medium whitespace-nowrap text-[var(--theme-text-primary)] dark:text-white">
                    {mapping.label}
                  </span>
                )
              },
              {
                key: 'category',
                label: 'Kategori',
                priority: 'secondary',
                sortable: true,
                headerControl: {
                  kind: 'select',
                  value: mappingCategoryFilter,
                  allLabel: 'Semua Kategori',
                  options: categoryOpts,
                  onChange: setMappingCategoryFilter
                },
                render: mapping => (
                  <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] uppercase whitespace-nowrap">
                    {mapping.category}
                  </span>
                )
              },
              {
                key: 'required',
                label: 'Wajib',
                priority: 'hidden_mobile',
                sortable: true,
                headerControl: {
                  kind: 'select',
                  value: mappingRequiredFilter,
                  allLabel: 'Semua',
                  options: [
                    { value: 'required', label: 'Wajib' },
                    { value: 'optional', label: 'Opsional' }
                  ],
                  onChange: val => setMappingRequiredFilter(val as 'ALL' | 'required' | 'optional')
                },
                render: mapping =>
                  mapping.required ? (
                    <span className="text-[#DC4C5A] font-bold">Yes</span>
                  ) : (
                    <span className="text-[var(--theme-text-muted)]">Optional</span>
                  )
              },
              {
                key: 'aliases',
                label: 'Daftar Alias (Dipisahkan Koma)',
                priority: 'primary',
                render: mapping => {
                  const isEditing = editingField === mapping.standardField;
                  return isEditing ? (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        value={aliasInput}
                        onChange={e => setAliasInput(e.target.value)}
                        onClick={e => e.stopPropagation()}
                        className="w-full p-1.5 min-h-[36px] border border-[var(--theme-primary-border)] dark:border-[#35105E] rounded-lg bg-white dark:bg-[#160D29] text-xs"
                      />
                      {isSuperAdmin && (
                        <div className="flex items-center gap-1.5 sm:hidden">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleSaveAliases(mapping.standardField)}
                            className="px-3 py-1.5 bg-[#16A36A] text-white rounded-lg text-xs font-bold cursor-pointer"
                          >
                            {isSaving ? '...' : 'Simpan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingField(null)}
                            className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] break-words">
                      {mapping.aliases.join(', ')}
                    </span>
                  );
                }
              }
            ]}
            desktopActionHeader="Action"
            getRowActions={mapping => {
              if (!isSuperAdmin) return [];
              const isEditing = editingField === mapping.standardField;
              return isEditing
                ? [
                    {
                      id: 'save',
                      label: isSaving ? 'Menyimpan...' : 'Simpan Alias',
                      icon: <Check className="w-3.5 h-3.5" />,
                      onClick: () => handleSaveAliases(mapping.standardField)
                    },
                    {
                      id: 'cancel',
                      label: 'Batal Edit',
                      onClick: () => setEditingField(null)
                    }
                  ]
                : [
                    {
                      id: 'edit',
                      label: 'Edit Alias',
                      onClick: () => {
                        setEditingField(mapping.standardField);
                        setAliasInput(mapping.aliases.join(', '));
                      }
                    }
                  ];
            }}
            renderDesktopActions={mapping => {
              const isEditing = editingField === mapping.standardField;
              return isEditing && isSuperAdmin ? (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSaveAliases(mapping.standardField)}
                  className="px-2.5 py-1 bg-[#16A36A] disabled:opacity-50 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  {isSaving ? '...' : 'Simpan'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isSuperAdmin || isSaving}
                  onClick={() => {
                    setEditingField(mapping.standardField);
                    setAliasInput(mapping.aliases.join(', '));
                  }}
                  className="px-2.5 py-1 bg-[var(--theme-bg)] dark:bg-[#160D29] hover:bg-[var(--theme-primary-soft)] disabled:opacity-40 disabled:cursor-not-allowed text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] rounded-lg border border-[var(--theme-border)] dark:border-[#35105E] text-xs font-semibold cursor-pointer"
                >
                  Edit
                </button>
              );
            }}
          />
            );
          })()}
        </div>
      )}

      {effectiveTab === 'branding' && (() => {
        const isDarkActive = resolveEffectiveDarkMode(config.global.themeMode);
        const hasPreviewChange =
          previewPrimaryColor !== null && previewPrimaryColor !== savedPrimaryColor;
        const hasUnsavedBrandingChanges = embeddedInSetupHub
          ? hasPreviewChange
          : hasPreviewChange || (appNameInput.trim() || 'MoraJaws') !== (config.global.appName || 'MoraJaws');

        return (
          <form onSubmit={handleSaveBranding} className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-5 text-xs w-full">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:border-transparent dark:from-[#7135B5] dark:to-[#58149C] dark:text-white flex items-center justify-center font-bold shadow-xs dark:shadow-[0_2px_0_#35105E]">
                  <Palette className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white text-sm">
                    Branding &amp; Tema Aplikasi ({config.global.appName || 'MoraJaws'})
                  </h4>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    Atur mode Light/Dark dan aksen warna Light Mode dengan pratinjau langsung sebelum disimpan.
                  </p>
                </div>
              </div>
              {embeddedInSetupHub && onOpenSection && (
                <button
                  type="button"
                  onClick={() => onOpenSection('general_identity')}
                  className="btn-3d-lilac px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Ubah Nama di General
                </button>
              )}
            </div>

            {isDarkActive && (
              <div className="p-3 rounded-xl bg-white/5 border border-white/15 text-[11px] text-[#E2D9F3] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-[#A78BFA] shrink-0" />
                  <span>
                    Night Mode sedang aktif. Perubahan Aksen Warna tetap dipratinjau &amp; disimpan untuk <strong>Light Mode</strong> tanpa mengubah tampilan Night Mode.
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-4">
              {/* Theme Mode Switcher (Light / Dark / System) */}
              <div className="p-3.5 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    Mode Tema Antarmuka
                  </div>
                  <span className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                    Aktif: {config.global.themeMode}
                  </span>
                </div>
                <div className="mj-seg-track p-1 rounded-xl flex items-center gap-1">
                  {(['light', 'dark', 'system'] as const).map(mode => {
                    const isActive = config.global.themeMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        disabled={!isSuperAdmin || isSaving}
                        onClick={async () => {
                          const res = await setGlobalTheme({ themeMode: mode });
                          if (res.success) triggerNotice(`Tema antarmuka diubah ke "${mode}".`);
                        }}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold capitalize transition-all cursor-pointer disabled:opacity-60 ${
                          isActive
                            ? 'btn-3d-primary text-white'
                            : 'text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:bg-white/80 dark:hover:bg-[#261942]'
                        }`}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
              </div>

              {!embeddedInSetupHub && (
                <div>
                  <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                    Nama Aplikasi
                  </label>
                  <input
                    type="text"
                    disabled={!isSuperAdmin || isSaving}
                    value={appNameInput}
                    onChange={e => {
                      setIsBrandingNameDirty(true);
                      setAppNameInput(e.target.value);
                    }}
                    placeholder="MoraJaws"
                    className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold text-[var(--theme-text-primary)] dark:text-white text-sm disabled:opacity-60 focus:outline-none"
                  />
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="mj-brand-accent-select"
                    className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold"
                  >
                    Aksen Warna Utama (Brand Color)
                  </label>
                  {hasPreviewChange && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#D8B4FE] dark:border-[#7135B5]/50">
                      Live Preview Aktif (Belum Disimpan)
                    </span>
                  )}
                </div>

                <select
                  id="mj-brand-accent-select"
                  disabled={!isSuperAdmin || isSaving}
                  value={appPrimaryColor}
                  onChange={e => handleSelectAccentPreview(e.target.value)}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white rounded-xl font-medium disabled:opacity-60 focus:outline-none"
                >
                  {LIGHT_THEME_PALETTE_LIST.map(palette => (
                    <option key={palette.id} value={palette.id}>
                      {palette.label}
                    </option>
                  ))}
                </select>

                {/* Compact Visual Swatch Selector synchronized 1:1 with Dropdown */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                  {LIGHT_THEME_PALETTE_LIST.map(palette => {
                    const isSelected = appPrimaryColor === palette.id;
                    const isSaved = savedPrimaryColor === palette.id;
                    return (
                      <button
                        key={palette.id}
                        type="button"
                        disabled={!isSuperAdmin || isSaving}
                        onClick={() => handleSelectAccentPreview(palette.id)}
                        className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
                          isSelected
                            ? 'bg-[var(--theme-primary-softer)] border-[var(--theme-primary)] ring-2 ring-[var(--theme-primary)]/20 dark:bg-[#2B154D] dark:border-[#A380FE]'
                            : 'bg-[var(--theme-surface)] border-[var(--theme-border)] hover:border-[var(--theme-primary-border)] dark:bg-[#160D29]/80 dark:border-[#35105E]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-4 h-4 rounded-full border border-white shadow-xs shrink-0"
                              style={{ backgroundColor: palette.swatches.primary }}
                            />
                            <span
                              className="w-3 h-3 rounded-full border border-white/80 shrink-0"
                              style={{ backgroundColor: palette.swatches.secondary }}
                            />
                            <span
                              className="w-3 h-3 rounded-full border border-black/10 shrink-0"
                              style={{ backgroundColor: palette.swatches.canvas }}
                            />
                          </div>
                          {isSelected ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                              <Check className="w-3 h-3" />
                              {isSaved ? 'Aktif' : 'Preview'}
                            </span>
                          ) : isSaved ? (
                            <span className="text-[10px] font-semibold text-[var(--theme-text-muted)] dark:text-[#CEC0E8]/70">
                              Tersimpan
                            </span>
                          ) : null}
                        </div>
                        <div className="font-bold text-[11px] text-[var(--theme-text-primary)] dark:text-white leading-tight">
                          {palette.shortLabel}
                        </div>
                        <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]/80 leading-snug mt-0.5 line-clamp-2">
                          {palette.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
              <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]/80">
                {hasUnsavedBrandingChanges
                  ? 'Perubahan sedang dipratinjau secara lokal. Klik Simpan untuk menyimpan permanen.'
                  : 'Selaras dengan konfigurasi database.'}
              </div>
              <div className="flex items-center gap-2 ml-auto">
                {hasUnsavedBrandingChanges && (
                  <button
                    type="button"
                    disabled={!isSuperAdmin || isSaving}
                    onClick={handleCancelBrandingPreview}
                    className="btn-3d-secondary px-3.5 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Batal Preview</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!isSuperAdmin || isSaving}
                  className="mj-btn-superadmin-primary px-5 py-2.5 rounded-xl font-bold gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan Konfigurasi Branding'}</span>
                </button>
              </div>
            </div>
          </form>
        );
      })()}

      {effectiveTab === 'system_session' && (
        <div className="space-y-5">
          <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/40 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h4 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Tanggal &amp; Zona Waktu Operasional (Asia/Jakarta — WIB)
                </h4>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                  Filter jadwal Appointment Date (Hari Ini, Kemarin, Besok) dihitung presisi berdasarkan zona waktu Indonesia Barat tanpa pergeseran UTC. Sistem otomatis berjalan dinamis sesuai kalender nyata.
                </p>
              </div>
            </div>

            <div className="p-4 bg-[var(--theme-bg)] dark:bg-[#22123F] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] font-bold">
                  Tanggal Operasional Aktif Sistem
                </div>
                <div className="text-xl font-extrabold text-[var(--theme-text-primary)] dark:text-white font-mono tabular-nums mt-0.5">
                  {operationalDate} <span className="text-xs font-semibold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">(WIB)</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  disabled={!isSuperAdmin || isSaving}
                  value={operationalDateInput}
                  onChange={e => setOperationalDateInput(e.target.value)}
                  className="px-3 py-2 tactile-debossed-input bg-white dark:bg-[#160D29] rounded-xl text-xs font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!isSuperAdmin || isSaving}
                  onClick={async () => {
                    if (!isSuperAdmin) return;
                    setIsSaving(true);
                    try {
                      const res = await setOperationalDate(operationalDateInput);
                      if (!res.success) {
                        triggerError(res.error || 'Gagal menyimpan tanggal operasional ke database.');
                        return;
                      }
                      triggerNotice(`Tanggal operasional global diperbarui ke ${operationalDateInput} (WIB)`);
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="btn-3d-primary px-4 py-2 text-xs font-bold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Terapkan'}
                </button>
                <button
                  type="button"
                  disabled={!isSuperAdmin || isSaving}
                  onClick={async () => {
                    if (!isSuperAdmin) return;
                    const realDate = getJakartaDateString(0);
                    setIsSaving(true);
                    try {
                      const res = await setOperationalDate(realDate);
                      if (!res.success) {
                        triggerError(res.error || 'Gagal mereset tanggal operasional ke database.');
                        return;
                      }
                      setOperationalDateInput(realDate);
                      triggerNotice(`Tanggal operasional di-reset ke tanggal hari ini (WIB): ${realDate}`);
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="btn-3d-lilac px-3.5 py-2 text-xs font-bold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Reset Hari Ini (Aktual WIB)
                </button>
              </div>
            </div>
          </div>

          <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/40 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h4 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Manajemen Sesi Staf (Dispatch, Leader, Installer) &amp; Idle Timeout
                </h4>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                  Pantau sesi staf yang aktif, revokasi akses perangkat yang mencurigakan, dan atur batas waktu inaktivitas (idle timeout) serta batas sesi bersamaan.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 mj-tactile-well border border-[var(--theme-border)] dark:border-[#35105E] rounded-xl">
              <div className="space-y-1.5 text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>Autentikasi role server-side tanpa token rahasia di client</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--theme-primary)] dark:bg-[#A855F7]" />
                  <span>Sesi otomatis kedaluwarsa setelah idle timeout tercapai</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsSessionModalOpen(true)}
                className="btn-3d-primary px-5 py-2.5 font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>Buka Panel Manajemen Sesi Staf</span>
              </button>
            </div>
          </div>

          <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--theme-secondary-soft)] dark:bg-[#35105E] border border-[var(--theme-primary-border)] dark:border-[#7135B5]/40 text-[#2E7D8B] dark:text-[#D8B4FE] flex items-center justify-center shrink-0">
                  <Satellite className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <h4 className="font-display text-sm font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Konfigurasi Live GPS Tracking Installer (Otomatis Pasca-Login)
                  </h4>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                    Atur interval sinkronisasi posisi GPS, ambang pergerakan (Haversine), timeout heartbeat Online/Offline, ambang status Location Stale, dan retensi riwayat koordinat.
                  </p>
                </div>
              </div>
              {isLoadingGpsConfig && (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--theme-primary)] dark:text-[#7135B5] shrink-0" />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer">
                <div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Aktifkan Live GPS Tracking</div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Global switch pelacakan GPS Installer</div>
                </div>
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin || isSaving}
                  checked={gpsConfig.enabled}
                  onChange={e => setGpsConfig(prev => ({ ...prev, enabled: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--theme-primary)] dark:accent-[#58149C]"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#22123F] border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer">
                <div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Otomatis Aktif Saat Login Installer</div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Mulai watchPosition segera setelah login sukses</div>
                </div>
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin || isSaving}
                  checked={gpsConfig.autoStartOnLogin}
                  onChange={e => setGpsConfig(prev => ({ ...prev, autoStartOnLogin: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--theme-primary)] dark:accent-[#58149C]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Interval Sinkronisasi GPS (detik)
                </label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.syncIntervalSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, syncIntervalSeconds: Number(e.target.value) || 20 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Jarak Minimal Perubahan (meter)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.minDistanceMeters}
                  onChange={e => setGpsConfig(prev => ({ ...prev, minDistanceMeters: Number(e.target.value) || 0 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Interval Heartbeat Sesi (detik)
                </label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.heartbeatIntervalSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, heartbeatIntervalSeconds: Number(e.target.value) || 20 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Timeout Offline Heartbeat (detik)
                </label>
                <input
                  type="number"
                  min={15}
                  max={600}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.heartbeatTimeoutSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, heartbeatTimeoutSeconds: Number(e.target.value) || 60 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Ambang Location Stale (detik)
                </label>
                <input
                  type="number"
                  min={15}
                  max={900}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.locationStaleThresholdSeconds}
                  onChange={e => setGpsConfig(prev => ({ ...prev, locationStaleThresholdSeconds: Number(e.target.value) || 90 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold mb-1">
                  Retensi Riwayat Koordinat (hari)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  disabled={!isSuperAdmin || isSaving}
                  value={gpsConfig.historyRetentionDays}
                  onChange={e => setGpsConfig(prev => ({ ...prev, historyRetentionDays: Number(e.target.value) || 30 }))}
                  className="w-full px-3 py-2 tactile-debossed-input bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl font-bold font-mono text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
              <button
                type="button"
                disabled={!isSuperAdmin || isSaving}
                onClick={() => setGpsConfig({ ...DEFAULT_FRONTEND_GPS_CONFIG })}
                className="btn-3d-lilac px-3.5 py-2 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>

              <button
                type="button"
                disabled={!isSuperAdmin || isSaving}
                onClick={async () => {
                  if (!isSuperAdmin) {
                    triggerError('Akses ditolak: hanya Super Admin yang dapat menyimpan konfigurasi Live GPS.');
                    return;
                  }
                  setIsSaving(true);
                  try {
                    const res = await saveGlobalConfig('gps_tracking_config', gpsConfig, {
                      expectedVersion: gpsConfigVersion,
                      module: 'gps_tracking',
                      description: 'Installer Automatic Live GPS Tracking Configuration'
                    });
                    setGpsConfig(res.value);
                    setGpsConfigVersion(res.version);
                    triggerNotice('Konfigurasi Live GPS Tracking Installer berhasil disimpan & disiarkan real-time.');
                  } catch (err: any) {
                    triggerError(err?.message || 'Gagal menyimpan konfigurasi Live GPS Tracking.');
                    if (err?.code === 'VERSION_CONFLICT') {
                      await loadGpsTrackingConfig();
                    }
                  } finally {
                    setIsSaving(false);
                  }
                }}
                className="mj-btn-superadmin-primary px-5 py-2.5 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Menyimpan...' : 'Simpan Konfigurasi Live GPS'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB: DROPLIST MANAGEMENT (CONSOLIDATED) */}
      {effectiveTab === 'report_dropdowns' && (
        <DroplistManagementView />
      )}

      {/* TAB: SOUND & AUDIO NOTIFICATIONS */}
      {effectiveTab === 'sound_settings' && (
        <SoundSettingsView />
      )}
    </div>
  );
};
