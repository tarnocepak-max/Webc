export type NavColorCategoryKey =
  | 'dashboard'
  | 'tickets'
  | 'verification'
  | 'contact'
  | 'overdue'
  | 'data_intake'
  | 'team_staff'
  | 'contractors_quota'
  | 'reports'
  | 'data_sync'
  | 'users_access'
  | 'comms_automation'
  | 'system'
  | 'monitoring'
  // Backward-compatible legacy palette keys
  | 'wo_ops'
  | 'contractor'
  | 'installer_mgmt'
  | 'monitoring_maps'
  | 'database'
  | 'admin';

export interface NavCategoryPalette {
  key: NavColorCategoryKey;
  gradId: string;
  activeGradId: string;
  strokeFrom: string;
  strokeTo: string;
  activeStrokeFrom: string;
  activeStrokeTo: string;
  chipClass: string;
  activeChipClass: string;
  activeRowClass: string;
  hoverRowClass: string;
  accordionAccentDotClass: string;
  accordionActiveTriggerClass: string;
  activeGlowShadow: string;
  activeChipShadow: string;
}

const DATA_INTAKE_PALETTE: NavCategoryPalette = {
  key: 'data_intake',
  gradId: 'mj-nav-grad-data-intake',
  activeGradId: 'mj-nav-grad-data-intake-active',
  strokeFrom: '#2563EB',
  strokeTo: '#1D4ED8',
  activeStrokeFrom: '#60A5FA',
  activeStrokeTo: '#93C5FD',
  chipClass:
    'bg-gradient-to-br from-[#DBEAFE] via-[#EFF6FF] to-[#E0E7FF] border border-[#93C5FD]/80 dark:from-[#162452]/90 dark:via-[#141F46]/90 dark:to-[#1E2E68]/80 dark:border-[#60A5FA]/28 dark:group-hover:border-[#93C5FD]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#2563EB] via-[#3B82F6] to-[#1D4ED8] border border-white/35 dark:from-[#3B82F6] dark:to-[#60A5FA]',
  activeRowClass:
    'bg-gradient-to-r from-[#DBEAFE]/92 via-[#EFF6FF]/78 to-[#E0E7FF]/80 border border-[#60A5FA]/45 text-[#1E3A8A] dark:from-[#2563EB]/28 dark:to-[#1D4ED8]/26 dark:border-[#60A5FA]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#DBEAFE]/65 hover:border-[#93C5FD]/65 dark:hover:bg-[#2563EB]/18 dark:hover:border-[#60A5FA]/35',
  accordionAccentDotClass: 'bg-[#2563EB]',
  accordionActiveTriggerClass:
    'bg-[#DBEAFE]/75 border-[#93C5FD]/85 text-[#1D4ED8] dark:bg-[#1D4ED8]/30 dark:border-[#60A5FA]/40 dark:text-[#BFDBFE]',
  activeGlowShadow: '0 4px 14px -4px rgba(37, 99, 235, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(37, 99, 235, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const TEAM_STAFF_PALETTE: NavCategoryPalette = {
  key: 'team_staff',
  gradId: 'mj-nav-grad-team-staff',
  activeGradId: 'mj-nav-grad-team-staff-active',
  strokeFrom: '#059669',
  strokeTo: '#0D9488',
  activeStrokeFrom: '#34D399',
  activeStrokeTo: '#2DD4BF',
  chipClass:
    'bg-gradient-to-br from-[#D1FAE5] via-[#ECFDF5] to-[#CCFBF1] border border-[#6EE7B7]/80 dark:from-[#0C332D]/90 dark:via-[#0B2A26]/90 dark:to-[#11423B]/80 dark:border-[#34D399]/28 dark:group-hover:border-[#6EE7B7]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#059669] via-[#10B981] to-[#0D9488] border border-white/35 dark:from-[#10B981] dark:to-[#2DD4BF]',
  activeRowClass:
    'bg-gradient-to-r from-[#D1FAE5]/90 via-[#ECFDF5]/78 to-[#CCFBF1]/80 border border-[#34D399]/45 text-[#064E3B] dark:from-[#059669]/28 dark:to-[#0D9488]/26 dark:border-[#34D399]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#ECFDF5]/75 hover:border-[#6EE7B7]/65 dark:hover:bg-[#059669]/18 dark:hover:border-[#34D399]/35',
  accordionAccentDotClass: 'bg-[#059669]',
  accordionActiveTriggerClass:
    'bg-[#D1FAE5]/75 border-[#6EE7B7]/85 text-[#047857] dark:bg-[#047857]/30 dark:border-[#34D399]/40 dark:text-[#A7F3D0]',
  activeGlowShadow: '0 4px 14px -4px rgba(5, 150, 105, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(5, 150, 105, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const CONTRACTORS_QUOTA_PALETTE: NavCategoryPalette = {
  key: 'contractors_quota',
  gradId: 'mj-nav-grad-contractors-quota',
  activeGradId: 'mj-nav-grad-contractors-quota-active',
  strokeFrom: '#EA580C',
  strokeTo: '#F97316',
  activeStrokeFrom: '#FB923C',
  activeStrokeTo: '#FDBA74',
  chipClass:
    'bg-gradient-to-br from-[#FFEDD5] via-[#FFF7ED] to-[#FED7AA] border border-[#FDBA74]/80 dark:from-[#3B1B0E]/90 dark:via-[#2E150B]/90 dark:to-[#4A2210]/80 dark:border-[#FB923C]/28 dark:group-hover:border-[#FDBA74]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#EA580C] via-[#F97316] to-[#C2410C] border border-white/35 dark:from-[#F97316] dark:to-[#FB923C]',
  activeRowClass:
    'bg-gradient-to-r from-[#FFEDD5]/92 via-[#FFF7ED]/80 to-[#FED7AA]/75 border border-[#FB923C]/45 text-[#7C2D12] dark:from-[#EA580C]/28 dark:to-[#F97316]/24 dark:border-[#FB923C]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#FFF7ED]/75 hover:border-[#FDBA74]/65 dark:hover:bg-[#EA580C]/18 dark:hover:border-[#FB923C]/35',
  accordionAccentDotClass: 'bg-[#EA580C]',
  accordionActiveTriggerClass:
    'bg-[#FFEDD5]/78 border-[#FDBA74]/85 text-[#C2410C] dark:bg-[#C2410C]/30 dark:border-[#FB923C]/40 dark:text-[#FED7AA]',
  activeGlowShadow: '0 4px 14px -4px rgba(234, 88, 12, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(234, 88, 12, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const REPORTS_PALETTE: NavCategoryPalette = {
  key: 'reports',
  gradId: 'mj-nav-grad-reports',
  activeGradId: 'mj-nav-grad-reports-active',
  strokeFrom: '#D97706',
  strokeTo: '#F59E0B',
  activeStrokeFrom: '#FBBF24',
  activeStrokeTo: '#FDE68A',
  chipClass:
    'bg-gradient-to-br from-[#FEF3C7] via-[#FFFBEB] to-[#FFEDD5] border border-[#FCD34D]/80 dark:from-[#3A220F]/90 dark:via-[#2E1A0B]/90 dark:to-[#472512]/80 dark:border-[#FBBF24]/28 dark:group-hover:border-[#FDE68A]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#D97706] via-[#F59E0B] to-[#B45309] border border-white/35 dark:from-[#F59E0B] dark:to-[#FBBF24]',
  activeRowClass:
    'bg-gradient-to-r from-[#FEF3C7]/92 via-[#FFFBEB]/80 to-[#FFEDD5]/80 border border-[#FBBF24]/45 text-[#78350F] dark:from-[#D97706]/28 dark:to-[#F59E0B]/24 dark:border-[#FBBF24]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#FFFBEB]/75 hover:border-[#FCD34D]/65 dark:hover:bg-[#D97706]/18 dark:hover:border-[#FBBF24]/35',
  accordionAccentDotClass: 'bg-[#D97706]',
  accordionActiveTriggerClass:
    'bg-[#FEF3C7]/78 border-[#FCD34D]/85 text-[#B45309] dark:bg-[#B45309]/30 dark:border-[#FBBF24]/40 dark:text-[#FDE68A]',
  activeGlowShadow: '0 4px 14px -4px rgba(217, 119, 6, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(217, 119, 6, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const DATA_SYNC_PALETTE: NavCategoryPalette = {
  key: 'data_sync',
  gradId: 'mj-nav-grad-data-sync',
  activeGradId: 'mj-nav-grad-data-sync-active',
  strokeFrom: '#0891B2',
  strokeTo: '#0E7490',
  activeStrokeFrom: '#22D3EE',
  activeStrokeTo: '#67E8F9',
  chipClass:
    'bg-gradient-to-br from-[#CFFAFE] via-[#ECFEFF] to-[#CCFBF1] border border-[#67E8F9]/80 dark:from-[#0C2F3E]/90 dark:via-[#0A2735]/90 dark:to-[#0E3C3C]/80 dark:border-[#22D3EE]/30 dark:group-hover:border-[#67E8F9]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#0891B2] via-[#06B6D4] to-[#0E7490] border border-white/35 dark:from-[#06B6D4] dark:to-[#22D3EE]',
  activeRowClass:
    'bg-gradient-to-r from-[#CFFAFE]/90 via-[#ECFEFF]/78 to-[#CCFBF1]/80 border border-[#22D3EE]/45 text-[#164E63] dark:from-[#0891B2]/28 dark:to-[#06B6D4]/24 dark:border-[#22D3EE]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#ECFEFF]/75 hover:border-[#67E8F9]/65 dark:hover:bg-[#0891B2]/18 dark:hover:border-[#22D3EE]/35',
  accordionAccentDotClass: 'bg-[#0891B2]',
  accordionActiveTriggerClass:
    'bg-[#CFFAFE]/75 border-[#67E8F9]/85 text-[#0E7490] dark:bg-[#0E7490]/30 dark:border-[#22D3EE]/40 dark:text-[#A5F3FC]',
  activeGlowShadow: '0 4px 14px -4px rgba(8, 145, 178, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(8, 145, 178, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const USERS_ACCESS_PALETTE: NavCategoryPalette = {
  key: 'users_access',
  gradId: 'mj-nav-grad-users-access',
  activeGradId: 'mj-nav-grad-users-access-active',
  strokeFrom: '#4F46E5',
  strokeTo: '#6366F1',
  activeStrokeFrom: '#818CF8',
  activeStrokeTo: '#A5B4FC',
  chipClass:
    'bg-gradient-to-br from-[#E0E7FF] via-[#EEF2FF] to-[#EDE9FE] border border-[#A5B4FC]/80 dark:from-[#1B184B]/90 dark:via-[#16143E]/90 dark:to-[#272066]/80 dark:border-[#818CF8]/28 dark:group-hover:border-[#A5B4FC]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#4F46E5] via-[#6366F1] to-[#4338CA] border border-white/35 dark:from-[#6366F1] dark:to-[#818CF8]',
  activeRowClass:
    'bg-gradient-to-r from-[#E0E7FF]/92 via-[#EEF2FF]/80 to-[#EDE9FE]/80 border border-[#818CF8]/45 text-[#312E81] dark:from-[#4F46E5]/28 dark:to-[#6366F1]/24 dark:border-[#818CF8]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#EEF2FF]/75 hover:border-[#A5B4FC]/65 dark:hover:bg-[#4F46E5]/18 dark:hover:border-[#818CF8]/35',
  accordionAccentDotClass: 'bg-[#4F46E5]',
  accordionActiveTriggerClass:
    'bg-[#E0E7FF]/78 border-[#A5B4FC]/85 text-[#4338CA] dark:bg-[#4338CA]/30 dark:border-[#818CF8]/40 dark:text-[#C7D2FE]',
  activeGlowShadow: '0 4px 14px -4px rgba(79, 70, 229, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(79, 70, 229, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const COMMS_AUTOMATION_PALETTE: NavCategoryPalette = {
  key: 'comms_automation',
  gradId: 'mj-nav-grad-comms-automation',
  activeGradId: 'mj-nav-grad-comms-automation-active',
  strokeFrom: '#C026D3',
  strokeTo: '#D946EF',
  activeStrokeFrom: '#E879F9',
  activeStrokeTo: '#F0ABFC',
  chipClass:
    'bg-gradient-to-br from-[#FAE8FF] via-[#FDF4FF] to-[#F5D0FE] border border-[#E879F9]/70 dark:from-[#361447]/90 dark:via-[#2A1038]/90 dark:to-[#47185C]/80 dark:border-[#E879F9]/28 dark:group-hover:border-[#F0ABFC]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#C026D3] via-[#D946EF] to-[#A21CAF] border border-white/35 dark:from-[#D946EF] dark:to-[#E879F9]',
  activeRowClass:
    'bg-gradient-to-r from-[#FAE8FF]/92 via-[#FDF4FF]/80 to-[#F5D0FE]/78 border border-[#E879F9]/45 text-[#701A75] dark:from-[#C026D3]/28 dark:to-[#D946EF]/24 dark:border-[#E879F9]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#FDF4FF]/75 hover:border-[#F0ABFC]/65 dark:hover:bg-[#C026D3]/18 dark:hover:border-[#E879F9]/35',
  accordionAccentDotClass: 'bg-[#C026D3]',
  accordionActiveTriggerClass:
    'bg-[#FAE8FF]/78 border-[#F0ABFC]/85 text-[#A21CAF] dark:bg-[#A21CAF]/30 dark:border-[#E879F9]/40 dark:text-[#F5D0FE]',
  activeGlowShadow: '0 4px 14px -4px rgba(192, 38, 211, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(192, 38, 211, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const SYSTEM_PALETTE: NavCategoryPalette = {
  key: 'system',
  gradId: 'mj-nav-grad-system',
  activeGradId: 'mj-nav-grad-system-active',
  strokeFrom: '#475569',
  strokeTo: '#64748B',
  activeStrokeFrom: '#CBD5E1',
  activeStrokeTo: '#E2E8F0',
  chipClass:
    'bg-gradient-to-br from-[#F1F5F9] via-[#F8FAFC] to-[#E2E8F0] border border-[#CBD5E1]/85 dark:from-[#211A36]/90 dark:via-[#1B152C]/90 dark:to-[#2B2244]/80 dark:border-[#94A3B8]/28 dark:group-hover:border-[#CBD5E1]/48',
  activeChipClass:
    'bg-gradient-to-br from-[#475569] via-[#64748B] to-[#334155] border border-white/35 dark:from-[#64748B] dark:to-[#94A3B8]',
  activeRowClass:
    'bg-gradient-to-r from-[#F1F5F9]/95 via-[#F8FAFC]/85 to-[#E2E8F0]/80 border border-[#94A3B8]/50 text-[#1E293B] dark:from-[#475569]/34 dark:to-[#64748B]/28 dark:border-[#94A3B8]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#F1F5F9]/80 hover:border-[#CBD5E1]/75 dark:hover:bg-[#475569]/22 dark:hover:border-[#94A3B8]/35',
  accordionAccentDotClass: 'bg-[#475569]',
  accordionActiveTriggerClass:
    'bg-[#F1F5F9]/88 border-[#CBD5E1]/90 text-[#334155] dark:bg-[#334155]/48 dark:border-[#94A3B8]/40 dark:text-[#E2E8F0]',
  activeGlowShadow: '0 4px 14px -4px rgba(71, 85, 105, 0.28), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(71, 85, 105, 0.40), inset 0 1px 0 rgba(255,255,255,0.45)'
};

const MONITORING_PALETTE: NavCategoryPalette = {
  key: 'monitoring',
  gradId: 'mj-nav-grad-monitoring',
  activeGradId: 'mj-nav-grad-monitoring-active',
  strokeFrom: '#16A34A',
  strokeTo: '#15803D',
  activeStrokeFrom: '#4ADE80',
  activeStrokeTo: '#22C55E',
  chipClass:
    'bg-gradient-to-br from-[#DCFCE7] via-[#F0FDF4] to-[#D1FAE5] border border-[#86EFAC]/80 dark:from-[#0F3320]/90 dark:via-[#0C291A]/90 dark:to-[#134229]/80 dark:border-[#4ADE80]/28 dark:group-hover:border-[#86EFAC]/50',
  activeChipClass:
    'bg-gradient-to-br from-[#16A34A] via-[#22C55E] to-[#15803D] border border-white/35 dark:from-[#22C55E] dark:to-[#10B981]',
  activeRowClass:
    'bg-gradient-to-r from-[#DCFCE7]/90 via-[#F0FDF4]/78 to-[#D1FAE5]/80 border border-[#4ADE80]/45 text-[#14532D] dark:from-[#16A34A]/28 dark:to-[#059669]/26 dark:border-[#4ADE80]/45 dark:text-white',
  hoverRowClass:
    'hover:bg-[#F0FDF4]/75 hover:border-[#86EFAC]/65 dark:hover:bg-[#16A34A]/18 dark:hover:border-[#4ADE80]/35',
  accordionAccentDotClass: 'bg-[#16A34A]',
  accordionActiveTriggerClass:
    'bg-[#DCFCE7]/75 border-[#86EFAC]/85 text-[#15803D] dark:bg-[#15803D]/30 dark:border-[#4ADE80]/40 dark:text-[#BBF7D0]',
  activeGlowShadow: '0 4px 14px -4px rgba(22, 163, 74, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
  activeChipShadow: '0 4px 12px -2px rgba(22, 163, 74, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
};

export const NAV_CATEGORY_PALETTES: Record<NavColorCategoryKey, NavCategoryPalette> = {
  // Standalone: Dashboard (#7C3AED violet)
  dashboard: {
    key: 'dashboard',
    gradId: 'mj-nav-grad-dashboard',
    activeGradId: 'mj-nav-grad-dashboard-active',
    strokeFrom: '#7C3AED',
    strokeTo: '#9333EA',
    activeStrokeFrom: '#C4B5FD',
    activeStrokeTo: '#E9D5FF',
    chipClass:
      'bg-gradient-to-br from-[#EDE9FE] via-[#F5F3FF] to-[#E9D5FF] border border-[#C4B5FD]/80 dark:from-[#2D1657]/90 dark:via-[#251148]/90 dark:to-[#3A1B6E]/80 dark:border-[#A78BFA]/30 dark:group-hover:border-[#C4B5FD]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#7C3AED] via-[#6D28D9] to-[#9333EA] border border-white/35 dark:from-[#8B5CF6] dark:to-[#A855F7]',
    activeRowClass:
      'bg-gradient-to-r from-[#EDE9FE]/92 via-[#F3E8FF]/80 to-[#E9D5FF]/78 border border-[#8B5CF6]/40 text-[#261442] dark:from-[#7C3AED]/30 dark:via-[#5B21B6]/24 dark:to-[#9333EA]/26 dark:border-[#A78BFA]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#F3E8FF]/70 hover:border-[#C4B5FD]/65 dark:hover:bg-[#7C3AED]/18 dark:hover:border-[#A78BFA]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#7C3AED] to-[#9333EA]',
    accordionActiveTriggerClass:
      'bg-[#EDE9FE]/75 border-[#C4B5FD]/85 text-[#5B21B6] dark:bg-[#5B21B6]/35 dark:border-[#A78BFA]/40 dark:text-[#DDD6FE]',
    activeGlowShadow: '0 4px 14px -4px rgba(124, 58, 237, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(124, 58, 237, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // Standalone: MyRepublic Tickets (blue #2563EB)
  tickets: {
    ...DATA_INTAKE_PALETTE,
    key: 'tickets',
    gradId: 'mj-nav-grad-tickets',
    activeGradId: 'mj-nav-grad-tickets-active'
  },

  // Standalone: Verification Queue (light blue #0EA5E9)
  verification: {
    key: 'verification',
    gradId: 'mj-nav-grad-verification',
    activeGradId: 'mj-nav-grad-verification-active',
    strokeFrom: '#0284C7',
    strokeTo: '#38BDF8',
    activeStrokeFrom: '#38BDF8',
    activeStrokeTo: '#BAE6FD',
    chipClass:
      'bg-gradient-to-br from-[#E0F2FE] via-[#F0F9FF] to-[#BAE6FD] border border-[#7DD3FC]/80 dark:from-[#0D2E47]/90 dark:via-[#0A253A]/90 dark:to-[#123D5E]/80 dark:border-[#38BDF8]/28 dark:group-hover:border-[#7DD3FC]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#0284C7] via-[#0EA5E9] to-[#38BDF8] border border-white/35 dark:from-[#0EA5E9] dark:to-[#38BDF8]',
    activeRowClass:
      'bg-gradient-to-r from-[#E0F2FE]/92 via-[#F0F9FF]/80 to-[#BAE6FD]/78 border border-[#38BDF8]/45 text-[#0C4A6E] dark:from-[#0284C7]/28 dark:to-[#0EA5E9]/26 dark:border-[#38BDF8]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#E0F2FE]/70 hover:border-[#7DD3FC]/65 dark:hover:bg-[#0284C7]/18 dark:hover:border-[#38BDF8]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#0284C7] to-[#38BDF8]',
    accordionActiveTriggerClass:
      'bg-[#E0F2FE]/78 border-[#7DD3FC]/85 text-[#0369A1] dark:bg-[#0369A1]/30 dark:border-[#38BDF8]/40 dark:text-[#BAE6FD]',
    activeGlowShadow: '0 4px 14px -4px rgba(14, 165, 233, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(14, 165, 233, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // Standalone: Contact Centre (indigo #4F46E5)
  contact: {
    ...USERS_ACCESS_PALETTE,
    key: 'contact',
    gradId: 'mj-nav-grad-contact',
    activeGradId: 'mj-nav-grad-contact-active'
  },

  // Standalone: Overdue WO (red/rose #E11D48)
  overdue: {
    key: 'overdue',
    gradId: 'mj-nav-grad-overdue',
    activeGradId: 'mj-nav-grad-overdue-active',
    strokeFrom: '#E11D48',
    strokeTo: '#F43F5E',
    activeStrokeFrom: '#FB7185',
    activeStrokeTo: '#FDA4AF',
    chipClass:
      'bg-gradient-to-br from-[#FFE4E6] via-[#FFF1F2] to-[#FECDD3] border border-[#FDA4AF]/75 dark:from-[#3D1426]/90 dark:via-[#31101F]/90 dark:to-[#4A182B]/80 dark:border-[#FB7185]/30 dark:group-hover:border-[#FDA4AF]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#E11D48] via-[#F43F5E] to-[#BE123C] border border-white/35 dark:from-[#F43F5E] dark:to-[#FB7185]',
    activeRowClass:
      'bg-gradient-to-r from-[#FFE4E6]/90 via-[#FFF1F2]/75 to-[#FECDD3]/80 border border-[#FB7185]/45 text-[#4C0519] dark:from-[#E11D48]/28 dark:to-[#F43F5E]/24 dark:border-[#FB7185]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#FFE4E6]/65 hover:border-[#FDA4AF]/65 dark:hover:bg-[#E11D48]/18 dark:hover:border-[#FB7185]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#E11D48] to-[#F43F5E]',
    accordionActiveTriggerClass:
      'bg-[#FFE4E6]/75 border-[#FDA4AF]/80 text-[#BE123C] dark:bg-[#BE123C]/30 dark:border-[#FB7185]/40 dark:text-[#FECDD3]',
    activeGlowShadow: '0 4px 14px -4px rgba(225, 29, 72, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(225, 29, 72, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // Role Workspace Accordion Groups (Exact Step 4 Hex Palettes)
  data_intake: DATA_INTAKE_PALETTE,
  team_staff: TEAM_STAFF_PALETTE,
  contractors_quota: CONTRACTORS_QUOTA_PALETTE,
  reports: REPORTS_PALETTE,
  data_sync: DATA_SYNC_PALETTE,
  users_access: USERS_ACCESS_PALETTE,
  comms_automation: COMMS_AUTOMATION_PALETTE,
  system: SYSTEM_PALETTE,
  monitoring: MONITORING_PALETTE,

  // Backward-compatible legacy palette aliases
  wo_ops: { ...DATA_INTAKE_PALETTE, key: 'wo_ops', gradId: 'mj-nav-grad-wo-ops', activeGradId: 'mj-nav-grad-wo-ops-active' },
  contractor: { ...TEAM_STAFF_PALETTE, key: 'contractor', gradId: 'mj-nav-grad-contractor', activeGradId: 'mj-nav-grad-contractor-active' },
  installer_mgmt: { ...TEAM_STAFF_PALETTE, key: 'installer_mgmt', gradId: 'mj-nav-grad-installer', activeGradId: 'mj-nav-grad-installer-active' },
  monitoring_maps: { ...MONITORING_PALETTE, key: 'monitoring_maps', gradId: 'mj-nav-grad-maps', activeGradId: 'mj-nav-grad-maps-active' },
  database: { ...DATA_SYNC_PALETTE, key: 'database', gradId: 'mj-nav-grad-database', activeGradId: 'mj-nav-grad-database-active' },
  admin: { ...SYSTEM_PALETTE, key: 'admin', gradId: 'mj-nav-grad-admin', activeGradId: 'mj-nav-grad-admin-active' }
};

const CATEGORY_TO_PALETTE_KEY: Record<string, NavColorCategoryKey> = {
  // V4 Canonical Super Admin Categories
  data_intake: 'data_intake',
  team_staff: 'team_staff',
  contractors_quota: 'contractors_quota',
  reports: 'reports',
  data_sync: 'data_sync',
  users_access: 'users_access',
  comms_automation: 'comms_automation',
  system: 'system',

  // Role-specific Dispatch / Leader Groups
  monitoring: 'monitoring',
  reports_staff: 'reports',
  settings: 'system',

  // Legacy Category IDs (preserved for backward compatibility)
  work_order_ops: 'wo_ops',
  contractor_field_ops: 'contractor',
  reports_analytics: 'reports',
  database_integrity: 'database',
  system_admin: 'admin'
};

const ITEM_TO_PALETTE_KEY: Record<string, NavColorCategoryKey> = {
  // Standalone Main Items
  dashboard: 'dashboard',
  installer_portal: 'dashboard',
  installer_dashboard: 'dashboard',
  tickets: 'tickets',
  wo_management: 'tickets',
  installer_tasks: 'tickets',
  verification_desk: 'verification',
  contact_centre: 'contact',
  installer_chat: 'contact',
  installer_whatsapp: 'contact',
  overdue_wo: 'overdue',

  // Data Intake (#2563EB)
  import: 'data_intake',
  import_excel: 'data_intake',
  sheets_sync: 'data_intake',
  form_sameday: 'data_intake',

  // Team & Staff (#059669)
  leader_portal: 'team_staff',
  wo_assignment: 'team_staff',
  reassign_wo: 'team_staff',
  installer_mgmt: 'team_staff',
  staff_leave_schedule: 'team_staff',
  staff_attendance: 'team_staff',

  // Monitoring (#16A34A)
  monitoring_maps: 'monitoring',

  // Contractors & Quota (#EA580C)
  location_basecamp: 'contractors_quota',
  contractors: 'contractors_quota',
  sla_monitoring: 'contractors_quota',
  quota_settings: 'contractors_quota',

  // Reports (#D97706)
  progress_dashboard: 'reports',
  report_data_wo: 'reports',
  contractor_recap: 'reports',
  rekap_laporan: 'reports',
  report_installer: 'reports',
  history_progress: 'reports',

  // Data & Sync (#0891B2)
  database_management: 'data_sync',
  data_deletion: 'data_sync',
  database_sync: 'data_sync',
  offline_sync: 'data_sync',

  // Users & Access (#4F46E5)
  users: 'users_access',
  management_role: 'users_access',
  login_logs: 'users_access',

  // Comms & Automation (#C026D3)
  templates: 'comms_automation',
  workflows: 'comms_automation',
  sound_settings: 'comms_automation',
  email_notifications: 'comms_automation',

  // System / Settings (#475569)
  setup: 'system',
  settings: 'system',
  droplist_management: 'system',
  setting_droplist: 'system',
  nav_config: 'system',
  ui_builder: 'system',
  system_health: 'system',
  audit_logs: 'system'
};

export function resolveNavCategoryPalette(
  itemId: string,
  categoryId?: string,
  explicitColorKey?: NavColorCategoryKey
): NavCategoryPalette {
  if (explicitColorKey && NAV_CATEGORY_PALETTES[explicitColorKey]) {
    return NAV_CATEGORY_PALETTES[explicitColorKey];
  }

  // Backward-compatible legacy overrides for specific items inside contractor_field_ops
  if (categoryId === 'contractor_field_ops') {
    if (itemId === 'installer_mgmt') return NAV_CATEGORY_PALETTES.installer_mgmt;
    if (itemId === 'monitoring_maps') return NAV_CATEGORY_PALETTES.monitoring_maps;
    if (itemId === 'contractor_recap') return NAV_CATEGORY_PALETTES.reports;
  }

  if (categoryId) {
    const byCat = CATEGORY_TO_PALETTE_KEY[categoryId] || ITEM_TO_PALETTE_KEY[categoryId];
    if (byCat && NAV_CATEGORY_PALETTES[byCat]) {
      return NAV_CATEGORY_PALETTES[byCat];
    }
  }

  const direct = ITEM_TO_PALETTE_KEY[itemId] || CATEGORY_TO_PALETTE_KEY[itemId];
  if (direct && NAV_CATEGORY_PALETTES[direct]) {
    return NAV_CATEGORY_PALETTES[direct];
  }

  return NAV_CATEGORY_PALETTES.data_intake;
}
