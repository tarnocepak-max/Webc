import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { useUIConfig } from '../../context/UIConfigContext';
import { Ticket } from '../../types/index.ts';
import {
  ChevronDown,
  RefreshCw,
  LogOut,
  Calendar,
  Zap,
  PanelLeft,
  Monitor,
  Smartphone,
  Search,
  X,
  Loader2,
  BadgeCheck,
  KeyRound,
  User as UserIcon
} from 'lucide-react';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import { MoraRocketMark } from '../common/branding/MoraRocketMark';
import { NotificationBell } from '../notification/NotificationBell';
import { useAnimation } from '../../context/AnimationContext';
import { useToast } from '../../context/ToastContext';
import { useMoraJawsSound } from '../../context/SoundContext';
import { formatIndonesianWODate } from '../../services/woDateFilterEngine';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { getAuthHeaders } from '../../services/authService';
import { isSyncIndicatorAllowedOnTab } from '../../services/globalRealtimeSyncService';
import { canAccessOfflineSyncCenter } from '../../services/offlineSyncEngineHelpers';
import { CompactSyncIndicator } from '../offline/CompactSyncIndicator';
import { RoleBadge } from '../common/Badge';

interface HeaderProps {
  activeTab: string;
  onNavigate: (tab: string) => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
}

const TAB_TITLES: Record<string, string> = {
  dashboard: 'Dashboard Monitoring',
  verification_desk: 'Verifikasi',
  monitoring_maps: 'Monitoring Maps',
  tickets: 'Tiket WO',
  wo_management: 'Tiket WO',
  overdue_wo: 'Overdue WO',
  form_sameday: 'Form Sameday Express',
  report_data_wo: 'Report WO',
  history_progress: 'Riwayat Progress WO',
  import: 'Import WO',
  import_excel: 'Import WO',
  contact_centre: 'LiveChat',
  live_chat: 'LiveChat',
  users: 'Management User',
  leader_portal: 'Assign WO',
  wo_assignment: 'Assign WO',
  reassign_wo: 'Reassign WO',
  progress_dashboard: 'Dashboard Progress WO',
  installer_mgmt: 'Management Installer',
  quota_settings: 'Pengaturan Kuota',
  contractor_recap: 'Rekap Total WO',
  rekap_laporan: 'Rekap Total WO',
  report_installer: 'Rekap Total WO',
  location_basecamp: 'Basecamp',
  contractors: 'Basecamp',
  sla_monitoring: 'Monitoring SLA Kontraktor & Vendor',
  setup: 'Pusat pengaturan',
  settings: 'Pengaturan Umum',
  nav_config: 'Konfigurasi Menu',
  ui_builder: 'UI Configuration Builder',
  workflows: 'Workflow Automation',
  sound_settings: 'Notifikasi & Audio',
  email_notifications: 'Email Notification',
  management_role: 'Role & Permission',
  droplist_management: 'Kategori Report',
  setting_droplist: 'Kategori Report',
  setting_droplist_status: 'Kategori Report',
  setting_droplist_reason: 'Kategori Report',
  setting_droplist_rootcause: 'Kategori Report',
  templates: 'Template WhatsApp',
  audit_logs: 'Audit Trail Log',
  login_logs: 'Riwayat Sesi Login',
  system_health: 'Kesehatan Sistem',
  database_management: 'Database Application',
  data_deletion: 'Penghapusan Data',
  data_sync: 'Sinkronisasi Data',
  database_sync: 'Monitoring Sinkronisasi',
  sheets_sync: 'Google Sheets Sync',
  offline_sync: 'Offline Sync Engine',
  management_data_portal: 'Audit Kualitas Data & Backup',
  installer_dashboard: 'Dashboard Teknisi',
  installer_portal: 'Tugas Saya',
  installer_tasks: 'Tugas Saya',
  installer_whatsapp: 'WhatsApp Pelanggan',
  installer_chat: 'Live Chat Center',
  my_profile: 'Profil Saya',
  staff_leave_schedule: 'Jadwal',
  staff_attendance: 'Absensi & Monitoring Staf'
};

export const Header: React.FC<HeaderProps> = ({ activeTab, onNavigate, onSelectTicket }) => {
  const {
    currentUser,
    todayWIB,
    logout,
    contractorsList,
    areasList,
    syncStatus,
    refreshDatabaseData,
    setIsChangePasswordModalOpen,
    tickets,
    scopedTickets,
    staffAccessMode
  } = useApp();
  const { config, setSidebarState, displayMode, canSwitchDisplayMode, setDisplayMode, isMobileView } = useUIConfig();
  const {
    isOnline,
    activePendingCount,
    failedCount,
    retryFailed,
    syncNow
  } = useOfflineSync();
  const { triggerRefresh } = useAnimation();
  const { toast } = useToast();
  const { playSyncSound } = useMoraJawsSound();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [quickResults, setQuickResults] = useState<Ticket[]>([]);
  const [isQuickSearching, setIsQuickSearching] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const quickSearchRef = useRef<HTMLDivElement>(null);
  const quickSearchInputRef = useRef<HTMLInputElement>(null);

  const isLeaveRestricted =
    (currentUser.role === 'dispatch' || currentUser.role === 'installer') &&
    staffAccessMode === 'LEAVE_RESTRICTED';
  const canCrossDateSearch =
    !isLeaveRestricted && (currentUser.role === 'super_admin' || currentUser.role === 'dispatch');

  useEffect(() => {
    const q = quickSearch.trim();
    if (!q || currentUser.role === 'installer' || isLeaveRestricted) {
      setQuickResults([]);
      setIsQuickSearching(false);
      return;
    }

    const qLower = q.toLowerCase();
    const pool = canCrossDateSearch ? tickets : scopedTickets;
    const localSearch = () =>
      (pool || [])
        .filter(
          t =>
            !t.isDeleted &&
            (t.woNumber?.toLowerCase().includes(qLower) ||
              t.idCustomer?.toLowerCase().includes(qLower) ||
              t.customerName?.toLowerCase().includes(qLower) ||
              t.customerPhone?.toLowerCase().includes(qLower) ||
              t.installerName?.toLowerCase().includes(qLower))
        )
        .slice(0, 8);

    if (!canCrossDateSearch || !isOnline) {
      setQuickResults(localSearch());
      setIsQuickSearching(false);
      return;
    }

    let cancelled = false;
    setIsQuickSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/tickets/search?q=${encodeURIComponent(q)}`, {
          credentials: 'include',
          headers: getAuthHeaders()
        });
        if (!res.ok) throw new Error('Search failed');
        const json = await res.json();
        if (!cancelled) {
          setQuickResults(Array.isArray(json.tickets) ? json.tickets.slice(0, 8) : localSearch());
        }
      } catch {
        if (!cancelled) {
          setQuickResults(localSearch());
        }
      } finally {
        if (!cancelled) setIsQuickSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [quickSearch, canCrossDateSearch, isOnline, tickets, scopedTickets, currentUser.role, isLeaveRestricted]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (quickSearchRef.current && !quickSearchRef.current.contains(e.target as Node)) {
        setQuickSearchOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickSearchOpen(false);
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        const isTypingField =
          tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable);
        if (!isTypingField && quickSearchInputRef.current) {
          e.preventDefault();
          quickSearchInputRef.current.focus();
          setQuickSearchOpen(true);
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleGlobalRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      playSyncSound();
      await triggerRefresh(
        async () => {
          await refreshDatabaseData();
        },
        'Refreshing data...',
        'Menyelaraskan data Work Order, Statistik, Jadwal, dan Konfigurasi',
        { mode: 'overlay' }
      );
      toast.success('Sinkronisasi dan Refresh Berhasil');
    } catch (err) {
      console.error('Refresh error:', err);
      toast.error('Gagal memperbarui data dari server');
    } finally {
      setIsRefreshing(false);
    }
  };

  const isCentralOpsRole =
    currentUser.role === 'super_admin' || currentUser.role === 'dispatch';
  const activeContractor = isCentralOpsRole
    ? ''
    : currentUser.contractor || (contractorsList?.[0] || '');
  const activeArea = isCentralOpsRole
    ? ''
    : currentUser.area || (areasList?.[0] || '');
  const activePageTitle =
    activeTab === 'dashboard' && currentUser.role === 'leader'
      ? 'Dashboard Leader'
      : TAB_TITLES[activeTab] || 'Operasi Work Order';
  const formattedToday = formatIndonesianWODate(todayWIB);

  const getInitials = (name?: string) => {
    if (!name) return 'MJ';
    return name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(s => s[0].toUpperCase())
      .join('');
  };

  if (currentUser.role === 'installer') {
    const subtitleText = [
      'TECH',
      activeArea || activeContractor || formattedToday
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <div className="sticky top-2.5 sm:top-3 z-40 w-full px-3 sm:px-5 pt-safe pointer-events-none">
        <header
          data-testid="floating-topbar"
          className="pointer-events-auto max-w-lg md:max-w-3xl lg:max-w-6xl mx-auto h-14 sm:h-[60px] px-3 sm:px-4 rounded-full mj-glass-capsule flex items-center justify-between gap-2 transition-all"
        >
          {/* Left: 3D Crystal Hub + Field Dispatch */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate(isLeaveRestricted ? 'my_profile' : 'installer_dashboard')}
              title={isLeaveRestricted ? 'Profil & Cuti Saya' : 'Kembali ke Dashboard Field Dispatch'}
              aria-label={isLeaveRestricted ? 'Profil & Cuti Saya' : 'Kembali ke Dashboard Field Dispatch'}
              className="relative w-9 h-9 rounded-full bg-gradient-to-br from-[var(--theme-secondary)] via-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#7135B5] dark:via-[#58149C] dark:to-[#261442] p-0.5 shrink-0 shadow-[0_4px_12px_rgba(var(--theme-primary-rgb),0.28),inset_0_1px_1px_rgba(255,255,255,0.65)] dark:shadow-[0_4px_12px_rgba(88,20,156,0.35),inset_0_1px_1px_rgba(218,185,255,0.28)] active:scale-95 transition-transform cursor-pointer overflow-hidden"
            >
              <span className="relative w-full h-full rounded-full bg-[var(--theme-primary)]/95 dark:bg-[#160D29] flex items-center justify-center border border-white/40 dark:border-[#A380FE]/35">
                <svg aria-hidden="true" viewBox="0 0 36 36" className="absolute inset-0 w-full h-full pointer-events-none">
                  <path d="M 3 27 Q 11 23 18 18" stroke="#DAB9FF" strokeWidth="1.2" strokeOpacity="0.65" strokeLinecap="round" fill="none" />
                </svg>
                <MoraRocketMark size={20} orientation="angled" withTrail={true} showEngineFlame={true} engineState="idle" />
              </span>
            </button>

            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => onNavigate(isLeaveRestricted ? 'my_profile' : 'installer_dashboard')}
                  className="font-display font-extrabold text-[14px] sm:text-[16px] tracking-tight text-[var(--theme-text-primary)] dark:text-white leading-none truncate cursor-pointer text-left"
                >
                  {isLeaveRestricted
                    ? 'Profil & Cuti Saya'
                    : activeTab === 'installer_dashboard'
                    ? 'Field Dispatch'
                    : activePageTitle}
                </button>
              </div>
              <span className="text-[10px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-1 mt-0.5 truncate uppercase tracking-wide">
                <BadgeCheck className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#C77BE9] shrink-0" />
                <span className="truncate">{subtitleText}</span>
              </span>
            </div>
          </div>

          {/* Right: Quick Sync, Notifications, & Circular User Avatar */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleGlobalRefresh}
              disabled={isRefreshing}
              aria-label="Sinkronisasi data cloud"
              title="Sinkronisasi cloud sekarang"
              className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full mj-floating-nav-pill-idle cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>

            <NotificationBell
              onNavigate={onNavigate}
              onSelectTicket={onSelectTicket}
              onOpenMenu={() => setUserMenuOpen(false)}
              buttonClassName="relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full mj-floating-nav-pill-idle cursor-pointer active:scale-95"
            />

            {/* User Account Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen(!userMenuOpen)}
                aria-label="Profil & Pengaturan Akun"
                className="w-9 h-9 rounded-full bg-gradient-to-tr from-[var(--theme-secondary)] via-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#8b5cf6] dark:to-[#58149c] p-0.5 text-white font-display font-bold text-xs flex items-center justify-center shadow-[0_3px_10px_rgba(var(--theme-primary-rgb),0.28)] dark:shadow-[0_3px_10px_rgba(88,20,156,0.35)] hover:opacity-95 active:scale-95 transition-all cursor-pointer relative ml-0.5"
              >
                <span className="w-full h-full rounded-full bg-[var(--theme-primary-deep)] dark:bg-[#1b1238] flex items-center justify-center border border-white/40 dark:border-white/30">
                  {getInitials(currentUser.name)}
                </span>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--theme-bg)] dark:border-[#160D29] ${
                    isOnline ? 'bg-[#218A63] dark:bg-emerald-500' : 'bg-[#C88735] dark:bg-amber-500'
                  }`}
                />
              </button>

              {userMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
                  <div className="absolute right-0 mt-3 w-72 max-w-[calc(100vw-1.5rem)] bg-white/95 dark:bg-[#1E1238]/95 backdrop-blur-2xl rounded-2xl shadow-2xl border border-[var(--theme-border)] dark:border-[#4B386B] py-2 z-50 text-xs">
                    <div className="px-4 py-2.5 border-b border-[var(--theme-border)] dark:border-white/10 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">{currentUser.name}</span>
                        <RoleBadge role={currentUser.role} size="xs" />
                      </div>
                      <div className="font-mono text-[11px] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">@{currentUser.username}</div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] pt-1 space-y-0.5">
                        <div>
                          Tanggal Ops: <span className="font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white">{formattedToday}</span>
                        </div>
                        {activeContractor && (
                          <div className="truncate">
                            Vendor: <span className="font-medium text-[var(--theme-text-primary)] dark:text-white">{activeContractor}</span>
                          </div>
                        )}
                        {activeArea && (
                          <div className="truncate">
                            Wilayah: <span className="font-medium text-[var(--theme-text-primary)] dark:text-white">{activeArea}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-2 flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          handleGlobalRefresh();
                        }}
                        className="w-full text-left py-2.5 px-3 rounded-xl text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#35105E] flex items-center justify-between cursor-pointer"
                      >
                        <span>Sync Cloud Sekarang</span>
                        <RefreshCw className={`w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-current ${isRefreshing ? 'animate-spin' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onNavigate('my_profile');
                        }}
                        className="w-full text-left py-2.5 px-3 rounded-xl text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#35105E] flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <UserIcon className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                          <span>Profil Saya & Cuti</span>
                        </span>
                        <span>&rarr;</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setIsChangePasswordModalOpen(true);
                        }}
                        className="w-full text-left py-2.5 px-3 rounded-xl text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#35105E] flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <KeyRound className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                          <span>Ganti Password</span>
                        </span>
                        <span>&rarr;</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          logout();
                        }}
                        className="w-full text-center py-2.5 px-3 bg-[#FCE9EB] dark:bg-[#ba1a1a]/10 hover:bg-[#D45B66]/20 dark:hover:bg-[#ba1a1a]/20 text-[#D45B66] dark:text-rose-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer mt-1"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Keluar / Logout dari Sistem</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className="sticky top-2.5 sm:top-3 z-40 w-full px-2 sm:px-4 lg:px-5 pt-safe pointer-events-none">
      <header
        data-testid="floating-topbar"
        className={`pointer-events-auto w-full mx-auto h-14 sm:h-[60px] rounded-full mj-glass-capsule flex items-center justify-between gap-1.5 sm:gap-3 transition-all ${
          isMobileView ? 'px-2 sm:px-4' : 'px-3 sm:px-5'
        }`}
      >
        {/* Zone 1: Toggle + Breadcrumbs + Engine & Telemetry Strip */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              const current = config.global.sidebarState || 'expanded';
              setSidebarState(current === 'closed' ? 'expanded' : 'closed');
            }}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full mj-floating-nav-pill-idle flex items-center justify-center cursor-pointer shrink-0"
            title="Buka / Tutup Sidebar"
            aria-label="Buka / Tutup Sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          {/* Left Rocket Symbol + Thin Fiber Trail (No Brand Text in Top Bar) */}
          <button
            type="button"
            onClick={() =>
              onNavigate(
                isLeaveRestricted
                  ? 'my_profile'
                  : currentUser.role === 'installer'
                  ? 'installer_dashboard'
                  : 'dashboard'
              )
            }
            aria-label={isLeaveRestricted ? 'Profil & Cuti Saya' : 'Beranda Operasional'}
            title={isLeaveRestricted ? 'Profil & Cuti Saya' : 'Beranda Operasional'}
            className="relative hidden min-[380px]:flex w-8 h-8 rounded-full bg-[#261442]/90 dark:bg-[#160D29] border border-[#A380FE]/45 dark:border-[#A380FE]/40 items-center justify-center shadow-[0_2px_8px_rgba(88,20,156,0.28)] shrink-0 overflow-hidden cursor-pointer active:scale-95 transition-transform"
          >
            <svg aria-hidden="true" viewBox="0 0 32 32" className="absolute inset-0 w-full h-full pointer-events-none">
              <path
                d="M 2 25 C 8 22, 12 19, 17 15"
                stroke="#DAB9FF"
                strokeWidth="1.2"
                strokeOpacity="0.6"
                strokeLinecap="round"
                fill="none"
              />
            </svg>
            <MoraRocketMark size={20} orientation="angled" withTrail={true} showEngineFlame={true} engineState="idle" />
          </button>

          {/* Compact page title in Mobile Mode; Page Title + Role/Telemetry Capsule in Desktop Mode */}
          {isMobileView ? (
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-display font-extrabold text-[12.5px] sm:text-[14px] text-[var(--theme-text-primary)] dark:text-white tracking-tight leading-tight truncate min-w-0">
                    {activePageTitle}
                  </span>
                  <span className="hidden min-[360px]:inline-flex shrink-0">
                    <RoleBadge
                      role={currentUser.role}
                      size="xs"
                      label={
                        currentUser.role === 'super_admin'
                          ? 'ADMIN'
                          : currentUser.role === 'dispatch'
                          ? 'DISPATCH'
                          : currentUser.role === 'leader'
                          ? 'LEADER'
                          : 'OPS'
                      }
                    />
                  </span>
                </div>
                {currentUser.role === 'leader' && (activeArea || activeContractor) && (
                  <div className="flex items-center gap-1 mt-0.5 min-w-0">
                    <span className="text-[10px] font-semibold text-[var(--theme-primary)] dark:text-[#CEC0E8] truncate">
                      {activeArea || activeContractor}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <span className="text-xs sm:text-sm font-bold text-[var(--theme-primary-deep)] dark:text-[#E9D5FF] truncate max-w-[230px]">
                {activePageTitle}
              </span>

              {/* Role & Operational Date Capsule */}
              <div className="hidden lg:flex items-center gap-2 px-3 py-1 bg-[var(--theme-bg-secondary)]/95 dark:bg-white/[0.06] border border-[var(--theme-border)] dark:border-white/[0.14] rounded-full text-[var(--theme-text-primary)] dark:text-[#E9D5FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-none shrink-0">
                <span className="text-[11px] font-bold tracking-wide uppercase whitespace-nowrap">
                  {currentUser.role === 'dispatch'
                    ? 'Dispatch Ops'
                    : currentUser.role === 'super_admin'
                    ? 'Superadmin'
                    : currentUser.role === 'leader'
                    ? 'Leader Console'
                    : 'Ops Console'}
                </span>
                <span className="hidden 2xl:inline text-[var(--theme-border-strong)] dark:text-white/25">•</span>
                <Calendar className="hidden 2xl:inline w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A7A1F0] shrink-0" />
                <span className="hidden 2xl:inline text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] tracking-tight whitespace-nowrap tabular-nums">
                  {activeArea ? `${activeArea} · ${formattedToday}` : formattedToday}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Zone 2: Quick Cross-Date Search with 3D Inset Floating Pill (hidden during LEAVE_RESTRICTED) */}
        {!isMobileView && !isLeaveRestricted && (
          <div ref={quickSearchRef} className="hidden lg:block flex-1 max-w-xs xl:max-w-sm mx-2 relative">
            <div className="relative flex items-center w-full">
              <Search className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A380FE] absolute left-3.5 pointer-events-none" />
              <input
                ref={quickSearchInputRef}
                type="text"
                value={quickSearch}
                onFocus={() => setQuickSearchOpen(true)}
                onChange={e => {
                  setQuickSearch(e.target.value);
                  setQuickSearchOpen(true);
                }}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    setQuickSearch('');
                    setQuickSearchOpen(false);
                  }
                }}
                placeholder={
                  canCrossDateSearch
                    ? 'Lookup Ticket, OLT, Splitter ID...'
                    : 'Cari Work Order hari ini...'
                }
                aria-label="Quick Cross-Date Search"
                className="w-full pl-9 pr-14 py-1.5 mj-search-inset-well rounded-full text-xs text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] dark:placeholder:text-[#9D8EC0] focus:outline-none focus:border-[var(--theme-primary)] dark:focus:border-[#A380FE] focus:ring-2 focus:ring-[rgba(var(--theme-primary-rgb),0.25)] dark:focus:ring-[#A380FE]/30 transition-all"
              />
              {quickSearch ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuickSearch('');
                    setQuickResults([]);
                  }}
                  className="absolute right-2.5 p-0.5 text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:hover:text-white cursor-pointer"
                  aria-label="Bersihkan pencarian cepat"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <div className="absolute right-2 px-2 py-0.5 rounded-full bg-white/95 dark:bg-[#22123F] font-mono text-[10px] font-bold text-[var(--theme-primary)] dark:text-[#DAB9FF] pointer-events-none border border-[var(--theme-border)] dark:border-[#4B386B]">
                  /
                </div>
              )}
            </div>

            {quickSearchOpen && quickSearch.trim().length > 0 && (
              <div className="absolute left-0 right-0 mt-2.5 bg-white/95 dark:bg-[#1E1238]/95 backdrop-blur-2xl border border-[var(--theme-border)] dark:border-[#4B386B] rounded-2xl shadow-2xl z-50 overflow-hidden text-xs">
                <div className="px-3 py-2 bg-[var(--theme-surface-soft)] dark:bg-[#22123F] border-b border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#A78BFA] uppercase">
                  <span>{canCrossDateSearch ? 'Hasil Pencarian Lintas Tanggal' : 'Hasil Work Order'}</span>
                  {isQuickSearching ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[var(--theme-primary)]" />
                  ) : (
                    <span className="font-mono tabular-nums">{quickResults.length} WO</span>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--theme-border)] dark:divide-[#35105E]">
                  {!isQuickSearching && quickResults.length === 0 ? (
                    <div className="p-4 text-center text-[var(--theme-text-muted)]">
                      Tidak ditemukan WO untuk &ldquo;{quickSearch}&rdquo;
                    </div>
                  ) : (
                    quickResults.map(t => (
                      <button
                        key={`hdr-search-${t.id}`}
                        type="button"
                        onClick={() => {
                          setQuickSearchOpen(false);
                          setQuickSearch('');
                          if (onSelectTicket) onSelectTicket(t, 'overview');
                          else onNavigate('tickets');
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#35105E]/60 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                              {t.woNumber}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--theme-text-muted)]">
                              {getTicketAppointmentDate(t) || '-'}
                            </span>
                          </div>
                          <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white truncate">
                            {t.customerName} · {t.idCustomer || '-'}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] text-[10px] font-bold shrink-0">
                          {t.statusWOInstaller || t.statusWOAgent || 'OPEN'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Zone 2 & 3: Display Mode Switch + Connectivity + Cloud Live + Quick Actions + Notifications + User Profile */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Display Mode Switch: Available for ALL non-Teknisi roles (hidden strictly for installer) */}
          {canSwitchDisplayMode && (
            <div
              role="group"
              aria-label="Display Mode Switch"
              data-testid="display-mode-switch"
              className="inline-flex items-center p-0.5 sm:p-1 rounded-full bg-[var(--theme-bg-secondary)]/95 dark:bg-black/30 border border-[var(--theme-border)] dark:border-white/15 shadow-[inset_0_1px_2px_rgba(var(--theme-text-rgb),0.06)] shrink-0 gap-0.5"
            >
              <button
                type="button"
                onClick={() => setDisplayMode('desktop')}
                aria-label="Desktop Mode"
                aria-pressed={displayMode === 'desktop'}
                data-testid="display-mode-desktop"
                title="Desktop Mode — Tampilan tabel lengkap, grid desktop, dan sidebar penuh"
                className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1 min-h-[26px] sm:min-h-[28px] rounded-full text-[11px] leading-none font-semibold tracking-tight transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
                  displayMode === 'desktop'
                    ? 'mj-floating-nav-pill-active text-white'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-white/75 dark:text-[#CEC0E8] dark:hover:text-white dark:hover:bg-white/10'
                }`}
              >
                <Monitor className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('mobile')}
                aria-label="Mobile Mode"
                aria-pressed={displayMode === 'mobile'}
                data-testid="display-mode-mobile"
                title="Mobile Mode — Tampilan kartu compact dan drawer navigation"
                className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1 min-h-[26px] sm:min-h-[28px] rounded-full text-[11px] leading-none font-semibold tracking-tight transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
                  displayMode === 'mobile'
                    ? 'mj-floating-nav-pill-active text-white'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-white/75 dark:text-[#CEC0E8] dark:hover:text-white dark:hover:bg-white/10'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Mobile</span>
              </button>
            </div>
          )}

          {/* Exclusive Dispatch Sameday Express Quick Action on 2xl */}
          {!isMobileView && !isLeaveRestricted && currentUser.role === 'dispatch' && activeTab !== 'form_sameday' && (
            <button
              type="button"
              onClick={() => onNavigate('form_sameday')}
              className="hidden 2xl:flex mj-tactile-cta-pill items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              title="Buat Work Order Sameday Express (Khusus Dispatch)"
            >
              <Zap className="w-3.5 h-3.5 text-[var(--theme-secondary-soft)] dark:text-[#eedbff]" />
              <span>Form Sameday Express</span>
            </button>
          )}

          {/* Unified Responsive Cloud Refresh / Sync Button (icon-only on mobile, icon + label on desktop) */}
          <button
            type="button"
            onClick={handleGlobalRefresh}
            disabled={isRefreshing}
            data-testid="header-sync-cloud-btn"
            aria-label="Sinkronisasi data cloud"
            title="Sinkronisasi ulang data cloud"
            className={`mj-floating-nav-pill-idle inline-flex items-center justify-center gap-1.5 rounded-full text-[11px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-50 shrink-0 ${
              isMobileView
                ? 'w-9 h-9 min-w-[36px] min-h-[36px] sm:w-10 sm:h-10 p-0'
                : 'w-9 h-9 min-w-[36px] min-h-[36px] md:w-auto md:h-auto md:min-w-0 md:min-h-[36px] md:px-3 md:py-1.5'
            }`}
          >
            <RefreshCw className={`w-4 h-4 md:w-3.5 md:h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE] ${isRefreshing ? 'animate-spin' : ''}`} />
            <span className={isMobileView ? 'hidden' : 'hidden md:inline'}>Sync Cloud</span>
          </button>

          {/* Floating Notification Bell Popover + Full Drawer */}
          <NotificationBell
            onNavigate={onNavigate}
            onSelectTicket={onSelectTicket}
            onOpenMenu={() => setUserMenuOpen(false)}
          />

          {/* User Account Dropdown */}
          <div className="relative pl-0.5">
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen(!userMenuOpen);
              }}
              className="flex items-center gap-2 px-0.5 sm:px-1.5 py-1 rounded-full hover:bg-white/75 dark:hover:bg-white/10 transition-colors cursor-pointer group"
            >
              <div className="relative w-8 h-8 rounded-full bg-gradient-to-tr from-[var(--theme-secondary)] via-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#A380FE] dark:to-[#58149C] p-0.5 shadow-md shadow-[rgba(var(--theme-primary-rgb),0.25)] dark:shadow-purple-900/35 shrink-0">
                <div className="w-full h-full rounded-full bg-[var(--theme-primary-deep)] dark:bg-[#1b1238] text-white font-display font-bold text-xs flex items-center justify-center border border-white/40 dark:border-white/30">
                  {getInitials(currentUser.name)}
                </div>
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#218A63] dark:bg-[#16A36A] ring-2 ring-white dark:ring-[#160D29]" />
              </div>
              <div className="hidden lg:flex flex-col text-left min-w-0 max-w-[140px]">
                <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white group-hover:text-[var(--theme-primary-deep)] dark:group-hover:text-[#C77BE9] transition-colors leading-tight truncate">
                  {currentUser.name}
                </span>
                <span className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] capitalize leading-tight truncate">
                  {currentUser.role.replace('_', ' ')}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--theme-text-muted)] dark:text-[#A78BFA] hidden lg:block shrink-0" />
            </button>

            {userMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
                <div className="absolute right-0 mt-3 w-72 max-w-[calc(100vw-1.5rem)] bg-white/95 dark:bg-[#1E1238]/95 backdrop-blur-2xl rounded-2xl shadow-2xl border border-[var(--theme-border)] dark:border-[#4B386B] py-2 z-50 text-xs">
                  <div className="px-4 py-2.5 border-b border-[var(--theme-border)] dark:border-white/10 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">{currentUser.name}</span>
                      <RoleBadge role={currentUser.role} size="xs" />
                    </div>
                    <div className="font-mono text-[11px] text-[var(--theme-primary)] dark:text-[#D8B4FE]">@{currentUser.username}</div>
                    <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] pt-1 space-y-0.5">
                      {activeContractor && (
                        <div className="truncate">
                          Vendor: <span className="font-medium text-[var(--theme-text-primary)] dark:text-white">{activeContractor}</span>
                        </div>
                      )}
                      {activeArea && (
                        <div className="truncate">
                          Wilayah: <span className="font-medium text-[var(--theme-text-primary)] dark:text-white">{activeArea}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-2 flex flex-col gap-1">
                    {currentUser.role === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onNavigate('users');
                        }}
                        className="w-full text-left py-2 px-3 rounded-lg text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#35105E] flex items-center justify-between cursor-pointer"
                      >
                        <span>Manajemen Akun & Pengguna</span>
                        <span>&rarr;</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onNavigate('my_profile');
                      }}
                      className="w-full text-left py-2 px-3 rounded-lg text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#35105E] flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <UserIcon className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                        <span>Profil Saya & Cuti</span>
                      </span>
                      <span>&rarr;</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setIsChangePasswordModalOpen(true);
                      }}
                      className="w-full text-left py-2 px-3 rounded-lg text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#35105E] flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <KeyRound className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                        <span>Ganti Password</span>
                      </span>
                      <span>&rarr;</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        logout();
                      }}
                      className="w-full text-center py-2 px-3 bg-[#FCE9EB] dark:bg-[#DC4C5A]/10 hover:bg-[#D45B66]/20 dark:hover:bg-[#DC4C5A]/20 text-[#D45B66] dark:text-rose-300 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer mt-1"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Keluar / Logout dari Sistem</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Compact Background Sync Indicator — Centralized strictly to allowed Database/Setup menus */}
          {!isLeaveRestricted &&
            isSyncIndicatorAllowedOnTab(activeTab) &&
            activeTab !== 'offline_sync' &&
            (failedCount > 0 || activePendingCount > 0 || !isOnline) && (
              <CompactSyncIndicator
                compact
                testId="header-compact-sync-indicator"
                onClick={() => {
                  if (canAccessOfflineSyncCenter(currentUser.role)) {
                    onNavigate('offline_sync');
                  } else if (failedCount > 0) {
                    void retryFailed();
                  } else if (activePendingCount > 0 && isOnline) {
                    void syncNow('manual');
                  }
                }}
              />
            )}
        </div>
      </header>
    </div>
  );
};
