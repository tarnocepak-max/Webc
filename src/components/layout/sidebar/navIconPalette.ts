export type NavColorCategoryKey =
  | 'dashboard'
  | 'tickets'
  | 'contact'
  | 'overdue'
  | 'wo_ops'
  | 'contractor'
  | 'installer_mgmt'
  | 'monitoring_maps'
  | 'reports'
  | 'database'
  | 'admin';

export interface NavCategoryPalette {
  key: NavColorCategoryKey;
  gradId: string;
  activeGradId: string;
  // Light mode SVG linearGradient stops
  strokeFrom: string;
  strokeTo: string;
  // Night mode / illuminated SVG linearGradient stops
  activeStrokeFrom: string;
  activeStrokeTo: string;
  // Soft tinted/gradient icon chip background (Light & Night Mode)
  chipClass: string;
  // Bright active gradient icon chip
  activeChipClass: string;
  // Active row soft tinted glass + highlight
  activeRowClass: string;
  // Hover subtle tint & elevation
  hoverRowClass: string;
  // Accordion trigger open/active indicator dot + accent
  accordionAccentDotClass: string;
  accordionActiveTriggerClass: string;
  // Soft ambient glow shadow
  activeGlowShadow: string;
  activeChipShadow: string;
}

export const NAV_CATEGORY_PALETTES: Record<NavColorCategoryKey, NavCategoryPalette> = {
  // 1. Dashboard: Violet / Purple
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

  // 2. Contractor & Field Operations: Emerald / Teal
  contractor: {
    key: 'contractor',
    gradId: 'mj-nav-grad-contractor',
    activeGradId: 'mj-nav-grad-contractor-active',
    strokeFrom: '#059669',
    strokeTo: '#0D9488',
    activeStrokeFrom: '#34D399',
    activeStrokeTo: '#2DD4BF',
    chipClass:
      'bg-gradient-to-br from-[#D1FAE5] via-[#ECFDF5] to-[#CCFBF1] border border-[#6EE7B7]/80 dark:from-[#0C332D]/90 dark:via-[#0B2A26]/90 dark:to-[#11423B]/80 dark:border-[#2DD4BF]/28 dark:group-hover:border-[#5EEAD4]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#059669] via-[#10B981] to-[#0D9488] border border-white/35 dark:from-[#10B981] dark:to-[#2DD4BF]',
    activeRowClass:
      'bg-gradient-to-r from-[#D1FAE5]/90 via-[#ECFDF5]/78 to-[#CCFBF1]/80 border border-[#34D399]/45 text-[#064E3B] dark:from-[#059669]/28 dark:to-[#0D9488]/26 dark:border-[#34D399]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#ECFDF5]/75 hover:border-[#6EE7B7]/65 dark:hover:bg-[#059669]/18 dark:hover:border-[#34D399]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#059669] to-[#14B8A6]',
    accordionActiveTriggerClass:
      'bg-[#D1FAE5]/75 border-[#6EE7B7]/85 text-[#047857] dark:bg-[#047857]/30 dark:border-[#34D399]/40 dark:text-[#A7F3D0]',
    activeGlowShadow: '0 4px 14px -4px rgba(16, 185, 129, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(13, 148, 136, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 3a. Ticket & WO: Blue / Indigo
  tickets: {
    key: 'tickets',
    gradId: 'mj-nav-grad-tickets',
    activeGradId: 'mj-nav-grad-tickets-active',
    strokeFrom: '#2563EB',
    strokeTo: '#4F46E5',
    activeStrokeFrom: '#60A5FA',
    activeStrokeTo: '#818CF8',
    chipClass:
      'bg-gradient-to-br from-[#DBEAFE] via-[#EFF6FF] to-[#E0E7FF] border border-[#93C5FD]/80 dark:from-[#162452]/90 dark:via-[#141F46]/90 dark:to-[#1E2E68]/80 dark:border-[#60A5FA]/28 dark:group-hover:border-[#93C5FD]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#2563EB] via-[#3B82F6] to-[#4F46E5] border border-white/35 dark:from-[#3B82F6] dark:to-[#818CF8]',
    activeRowClass:
      'bg-gradient-to-r from-[#DBEAFE]/92 via-[#EFF6FF]/78 to-[#E0E7FF]/80 border border-[#60A5FA]/45 text-[#1E3A8A] dark:from-[#2563EB]/28 dark:to-[#4F46E5]/26 dark:border-[#60A5FA]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#E0E7FF]/70 hover:border-[#93C5FD]/65 dark:hover:bg-[#2563EB]/18 dark:hover:border-[#60A5FA]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5]',
    accordionActiveTriggerClass:
      'bg-[#DBEAFE]/75 border-[#93C5FD]/85 text-[#1D4ED8] dark:bg-[#1D4ED8]/30 dark:border-[#60A5FA]/40 dark:text-[#BFDBFE]',
    activeGlowShadow: '0 4px 14px -4px rgba(59, 130, 246, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(79, 70, 229, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 3b. Work Order Operations: Blue / Indigo
  wo_ops: {
    key: 'wo_ops',
    gradId: 'mj-nav-grad-wo-ops',
    activeGradId: 'mj-nav-grad-wo-ops-active',
    strokeFrom: '#2563EB',
    strokeTo: '#4338CA',
    activeStrokeFrom: '#60A5FA',
    activeStrokeTo: '#A5B4FC',
    chipClass:
      'bg-gradient-to-br from-[#DBEAFE] via-[#EEF2FF] to-[#E0E7FF] border border-[#A5B4FC]/75 dark:from-[#172152]/90 dark:via-[#141C44]/90 dark:to-[#222B6B]/80 dark:border-[#818CF8]/28 dark:group-hover:border-[#A5B4FC]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#2563EB] via-[#4F46E5] to-[#4338CA] border border-white/35 dark:from-[#3B82F6] dark:to-[#818CF8]',
    activeRowClass:
      'bg-gradient-to-r from-[#DBEAFE]/90 via-[#EEF2FF]/78 to-[#E0E7FF]/78 border border-[#818CF8]/45 text-[#1E3A8A] dark:from-[#2563EB]/28 dark:to-[#4F46E5]/26 dark:border-[#818CF8]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#EEF2FF]/75 hover:border-[#A5B4FC]/65 dark:hover:bg-[#4F46E5]/18 dark:hover:border-[#818CF8]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5]',
    accordionActiveTriggerClass:
      'bg-[#EEF2FF]/80 border-[#A5B4FC]/85 text-[#4338CA] dark:bg-[#4F46E5]/30 dark:border-[#818CF8]/40 dark:text-[#C7D2FE]',
    activeGlowShadow: '0 4px 14px -4px rgba(79, 70, 229, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(79, 70, 229, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 3c. Contact Centre: Indigo / Violet
  contact: {
    key: 'contact',
    gradId: 'mj-nav-grad-contact',
    activeGradId: 'mj-nav-grad-contact-active',
    strokeFrom: '#6366F1',
    strokeTo: '#8B5CF6',
    activeStrokeFrom: '#818CF8',
    activeStrokeTo: '#C084FC',
    chipClass:
      'bg-gradient-to-br from-[#E0E7FF] via-[#F5F3FF] to-[#EDE9FE] border border-[#A5B4FC]/75 dark:from-[#211B54]/90 dark:via-[#1B1646]/90 dark:to-[#2D206E]/80 dark:border-[#A78BFA]/28 dark:group-hover:border-[#C4B5FD]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#4F46E5] via-[#7C3AED] to-[#9333EA] border border-white/35 dark:from-[#6366F1] dark:to-[#A855F7]',
    activeRowClass:
      'bg-gradient-to-r from-[#E0E7FF]/90 via-[#EDE9FE]/78 to-[#F3E8FF]/78 border border-[#8B5CF6]/45 text-[#261442] dark:from-[#4F46E5]/28 dark:to-[#9333EA]/25 dark:border-[#A78BFA]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#EDE9FE]/70 hover:border-[#C4B5FD]/65 dark:hover:bg-[#7C3AED]/18 dark:hover:border-[#A78BFA]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#6366F1] to-[#8B5CF6]',
    accordionActiveTriggerClass:
      'bg-[#EDE9FE]/78 border-[#C4B5FD]/85 text-[#5B21B6] dark:bg-[#5B21B6]/32 dark:border-[#A78BFA]/40 dark:text-[#DDD6FE]',
    activeGlowShadow: '0 4px 14px -4px rgba(124, 58, 237, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(124, 58, 237, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 3d. Overdue WO: Rose / Orange alert accent
  overdue: {
    key: 'overdue',
    gradId: 'mj-nav-grad-overdue',
    activeGradId: 'mj-nav-grad-overdue-active',
    strokeFrom: '#E11D48',
    strokeTo: '#F97316',
    activeStrokeFrom: '#FB7185',
    activeStrokeTo: '#FB923C',
    chipClass:
      'bg-gradient-to-br from-[#FFE4E6] via-[#FFF1F2] to-[#FFEDD5] border border-[#FDA4AF]/75 dark:from-[#3D1426]/90 dark:via-[#31101F]/90 dark:to-[#4A1C16]/80 dark:border-[#FB7185]/30 dark:group-hover:border-[#FDA4AF]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#E11D48] via-[#EA580C] to-[#F97316] border border-white/35 dark:from-[#F43F5E] dark:to-[#FB923C]',
    activeRowClass:
      'bg-gradient-to-r from-[#FFE4E6]/90 via-[#FFF1F2]/75 to-[#FFEDD5]/80 border border-[#FB7185]/45 text-[#4C0519] dark:from-[#E11D48]/28 dark:to-[#F97316]/24 dark:border-[#FB7185]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#FFE4E6]/65 hover:border-[#FDA4AF]/65 dark:hover:bg-[#E11D48]/18 dark:hover:border-[#FB7185]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#E11D48] to-[#F97316]',
    accordionActiveTriggerClass:
      'bg-[#FFE4E6]/75 border-[#FDA4AF]/80 text-[#BE123C] dark:bg-[#BE123C]/30 dark:border-[#FB7185]/40 dark:text-[#FECDD3]',
    activeGlowShadow: '0 4px 14px -4px rgba(244, 63, 94, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(249, 115, 22, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 4. Installer Management: Cyan / Teal
  installer_mgmt: {
    key: 'installer_mgmt',
    gradId: 'mj-nav-grad-installer',
    activeGradId: 'mj-nav-grad-installer-active',
    strokeFrom: '#0891B2',
    strokeTo: '#0D9488',
    activeStrokeFrom: '#22D3EE',
    activeStrokeTo: '#2DD4BF',
    chipClass:
      'bg-gradient-to-br from-[#CFFAFE] via-[#ECFEFF] to-[#CCFBF1] border border-[#67E8F9]/80 dark:from-[#0C2F3E]/90 dark:via-[#0A2735]/90 dark:to-[#0E3C3C]/80 dark:border-[#22D3EE]/30 dark:group-hover:border-[#67E8F9]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#0891B2] via-[#06B6D4] to-[#0D9488] border border-white/35 dark:from-[#06B6D4] dark:to-[#14B8A6]',
    activeRowClass:
      'bg-gradient-to-r from-[#CFFAFE]/90 via-[#ECFEFF]/78 to-[#CCFBF1]/80 border border-[#22D3EE]/45 text-[#164E63] dark:from-[#0891B2]/28 dark:to-[#0D9488]/26 dark:border-[#22D3EE]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#ECFEFF]/75 hover:border-[#67E8F9]/65 dark:hover:bg-[#0891B2]/18 dark:hover:border-[#22D3EE]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#0891B2] to-[#14B8A6]',
    accordionActiveTriggerClass:
      'bg-[#CFFAFE]/75 border-[#67E8F9]/85 text-[#0E7490] dark:bg-[#0E7490]/30 dark:border-[#22D3EE]/40 dark:text-[#A5F3FC]',
    activeGlowShadow: '0 4px 14px -4px rgba(6, 182, 212, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(8, 145, 178, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 5. Monitoring & Maps: Green
  monitoring_maps: {
    key: 'monitoring_maps',
    gradId: 'mj-nav-grad-maps',
    activeGradId: 'mj-nav-grad-maps-active',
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
    accordionAccentDotClass: 'bg-gradient-to-r from-[#16A34A] to-[#22C55E]',
    accordionActiveTriggerClass:
      'bg-[#DCFCE7]/75 border-[#86EFAC]/85 text-[#15803D] dark:bg-[#15803D]/30 dark:border-[#4ADE80]/40 dark:text-[#BBF7D0]',
    activeGlowShadow: '0 4px 14px -4px rgba(34, 197, 94, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(22, 163, 74, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 6. Report & Analytics: Amber / Orange
  reports: {
    key: 'reports',
    gradId: 'mj-nav-grad-reports',
    activeGradId: 'mj-nav-grad-reports-active',
    strokeFrom: '#D97706',
    strokeTo: '#EA580C',
    activeStrokeFrom: '#FBBF24',
    activeStrokeTo: '#FB923C',
    chipClass:
      'bg-gradient-to-br from-[#FEF3C7] via-[#FFFBEB] to-[#FFEDD5] border border-[#FCD34D]/80 dark:from-[#3A220F]/90 dark:via-[#2E1A0B]/90 dark:to-[#472512]/80 dark:border-[#FBBF24]/28 dark:group-hover:border-[#FDE68A]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#D97706] via-[#F59E0B] to-[#EA580C] border border-white/35 dark:from-[#F59E0B] dark:to-[#FB923C]',
    activeRowClass:
      'bg-gradient-to-r from-[#FEF3C7]/92 via-[#FFFBEB]/80 to-[#FFEDD5]/80 border border-[#FBBF24]/45 text-[#78350F] dark:from-[#D97706]/28 dark:to-[#EA580C]/26 dark:border-[#FBBF24]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#FFFBEB]/75 hover:border-[#FCD34D]/65 dark:hover:bg-[#D97706]/18 dark:hover:border-[#FBBF24]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#D97706] to-[#EA580C]',
    accordionActiveTriggerClass:
      'bg-[#FEF3C7]/78 border-[#FCD34D]/85 text-[#B45309] dark:bg-[#B45309]/30 dark:border-[#FBBF24]/40 dark:text-[#FDE68A]',
    activeGlowShadow: '0 4px 14px -4px rgba(245, 158, 11, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(217, 119, 6, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 7a. Settings & Database Integrity: Plum / Lavender
  database: {
    key: 'database',
    gradId: 'mj-nav-grad-database',
    activeGradId: 'mj-nav-grad-database-active',
    strokeFrom: '#58149C',
    strokeTo: '#7135B5',
    activeStrokeFrom: '#DAB9FF',
    activeStrokeTo: '#A380FE',
    chipClass:
      'bg-gradient-to-br from-[#F3EAFF] via-[#FDF7FF] to-[#E9D5FF] border border-[#C4B5FD]/85 dark:from-[#261442]/90 dark:via-[#1E1238]/90 dark:to-[#35105E]/80 dark:border-[#A380FE]/30 dark:group-hover:border-[#DAB9FF]/50',
    activeChipClass:
      'bg-gradient-to-br from-[#58149C] via-[#7135B5] to-[#8B5CF6] border border-white/35 dark:from-[#7135B5] dark:to-[#A380FE]',
    activeRowClass:
      'bg-gradient-to-r from-[#F3EAFF]/95 via-[#FDF7FF]/85 to-[#E9D5FF]/80 border border-[#A380FE]/55 text-[#261442] dark:from-[#58149C]/34 dark:to-[#7135B5]/28 dark:border-[#A380FE]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#F3EAFF]/75 hover:border-[#C4B5FD]/75 dark:hover:bg-[#58149C]/22 dark:hover:border-[#A380FE]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#58149C] to-[#A380FE]',
    accordionActiveTriggerClass:
      'bg-[#F3EAFF]/85 border-[#C4B5FD]/90 text-[#58149C] dark:bg-[#35105E]/50 dark:border-[#A380FE]/45 dark:text-[#E9D5FF]',
    activeGlowShadow: '0 4px 14px -4px rgba(113, 53, 181, 0.32), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(113, 53, 181, 0.42), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 7b. Settings & Configuration (System Admin): Amethyst / Lilac
  admin: {
    key: 'admin',
    gradId: 'mj-nav-grad-admin',
    activeGradId: 'mj-nav-grad-admin-active',
    strokeFrom: '#4B386B',
    strokeTo: '#7135B5',
    activeStrokeFrom: '#E9D5FF',
    activeStrokeTo: '#DAB9FF',
    chipClass:
      'bg-gradient-to-br from-[#F5EEFF] via-[#FDF7FF] to-[#EDE9FE] border border-[#D8CCF3]/85 dark:from-[#22123F]/90 dark:via-[#1B1033]/90 dark:to-[#35105E]/80 dark:border-[#A380FE]/28 dark:group-hover:border-[#DAB9FF]/48',
    activeChipClass:
      'bg-gradient-to-br from-[#4B386B] via-[#7135B5] to-[#7C3AED] border border-white/35 dark:from-[#58149C] dark:to-[#A380FE]',
    activeRowClass:
      'bg-gradient-to-r from-[#F5EEFF]/95 via-[#FDF7FF]/85 to-[#EDE9FE]/80 border border-[#A380FE]/50 text-[#261442] dark:from-[#4B386B]/34 dark:to-[#7135B5]/28 dark:border-[#A380FE]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#F5EEFF]/75 hover:border-[#D8CCF3]/75 dark:hover:bg-[#4B386B]/22 dark:hover:border-[#A380FE]/35',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#58149C] to-[#A380FE]',
    accordionActiveTriggerClass:
      'bg-[#F5EEFF]/85 border-[#D8CCF3]/90 text-[#4B386B] dark:bg-[#35105E]/48 dark:border-[#A380FE]/40 dark:text-[#E9D5FF]',
    activeGlowShadow: '0 4px 14px -4px rgba(113, 53, 181, 0.28), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(113, 53, 181, 0.40), inset 0 1px 0 rgba(255,255,255,0.45)'
  }
};

const ITEM_TO_PALETTE_KEY: Record<string, NavColorCategoryKey> = {
  // 1. Dashboard (Violet / Purple)
  dashboard: 'dashboard',
  installer_portal: 'dashboard',
  installer_dashboard: 'dashboard',

  // 2. Contractor & Field Operations (Emerald / Teal)
  contractor_field_ops: 'contractor',
  leader_portal: 'contractor',
  wo_assignment: 'contractor',
  reassign_wo: 'contractor',
  progress_dashboard: 'contractor',
  location_basecamp: 'contractor',
  contractors: 'contractor',
  sla_monitoring: 'contractor',
  quota_settings: 'contractor',
  staff_leave_schedule: 'contractor',

  // 3. Ticket & WO (Blue / Indigo + Alert/Contact)
  tickets: 'tickets',
  wo_management: 'tickets',
  installer_tasks: 'tickets',
  work_order_ops: 'wo_ops',
  verification_desk: 'wo_ops',
  import: 'wo_ops',
  import_excel: 'wo_ops',
  form_sameday: 'wo_ops',
  report_data_wo: 'wo_ops',
  contact_centre: 'contact',
  installer_chat: 'contact',
  installer_whatsapp: 'contact',
  overdue_wo: 'overdue',

  // 4. Installer Management (Cyan / Teal)
  installer_mgmt: 'installer_mgmt',
  report_installer: 'installer_mgmt',

  // 5. Monitoring & Maps (Green)
  monitoring_maps: 'monitoring_maps',

  // 6. Report & Analytics (Amber / Orange)
  reports_analytics: 'reports',
  history_progress: 'reports',
  contractor_recap: 'reports',
  rekap_laporan: 'reports',

  // 7. Settings & Configuration (Slate / Lavender)
  database_integrity: 'database',
  database_management: 'database',
  data_deletion: 'database',
  data_sync: 'database',
  database_sync: 'database',
  offline_sync: 'database',
  sheets_sync: 'database',
  system_admin: 'admin',
  users: 'admin',
  management_role: 'admin',
  droplist_management: 'admin',
  setting_droplist: 'admin',
  settings: 'admin',
  setup: 'admin',
  nav_config: 'admin',
  ui_builder: 'admin',
  audit_logs: 'admin',
  login_logs: 'admin',
  staff_attendance: 'admin',
  system_health: 'admin',
  templates: 'admin',
  workflows: 'admin',
  sound_settings: 'admin',
  email_notifications: 'admin'
};

export function resolveNavCategoryPalette(
  itemId: string,
  categoryId?: string,
  explicitColorKey?: NavColorCategoryKey
): NavCategoryPalette {
  const direct = ITEM_TO_PALETTE_KEY[itemId];
  if (direct) return NAV_CATEGORY_PALETTES[direct];

  if (categoryId) {
    const byCat = ITEM_TO_PALETTE_KEY[categoryId];
    if (byCat) return NAV_CATEGORY_PALETTES[byCat];
  }

  if (explicitColorKey && NAV_CATEGORY_PALETTES[explicitColorKey]) {
    return NAV_CATEGORY_PALETTES[explicitColorKey];
  }

  return NAV_CATEGORY_PALETTES.wo_ops;
}
