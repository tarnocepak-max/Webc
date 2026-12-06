export type NavColorCategoryKey =
  | 'dashboard'
  | 'tickets'
  | 'contact'
  | 'overdue'
  | 'wo_ops'
  | 'contractor'
  | 'reports'
  | 'database'
  | 'admin';

export interface NavCategoryPalette {
  key: NavColorCategoryKey;
  gradId: string;
  activeGradId: string;
  // Idle SVG linearGradient stops (readable on both Light and Dark glass)
  strokeFrom: string;
  strokeTo: string;
  // Brighter SVG linearGradient stops (when needed on dark/active)
  activeStrokeFrom: string;
  activeStrokeTo: string;
  // Soft duotone glass icon chip background
  chipClass: string;
  // Bright active gradient icon chip
  activeChipClass: string;
  // Active row soft tinted glass + subtle glow
  activeRowClass: string;
  // Hover subtle tint & elevation
  hoverRowClass: string;
  // Accordion trigger open/active indicator dot + accent
  accordionAccentDotClass: string;
  accordionActiveTriggerClass: string;
  // Soft ambient glow shadow (inline boxShadow for exact color)
  activeGlowShadow: string;
  activeChipShadow: string;
}

export const NAV_CATEGORY_PALETTES: Record<NavColorCategoryKey, NavCategoryPalette> = {
  // 1. Dashboard Monitoring: Violet / Electric Blue
  dashboard: {
    key: 'dashboard',
    gradId: 'mj-nav-grad-dashboard',
    activeGradId: 'mj-nav-grad-dashboard-active',
    strokeFrom: '#7C3AED',
    strokeTo: '#2563EB',
    activeStrokeFrom: '#A78BFA',
    activeStrokeTo: '#38BDF8',
    chipClass:
      'bg-gradient-to-br from-[#EDE9FE] via-[#F5F3FF] to-[#DBEAFE] border border-[#C4B5FD]/70 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#7C3AED] via-[#6D28D9] to-[#2563EB] border border-white/35 dark:from-[#8B5CF6] dark:to-[#38BDF8]',
    activeRowClass:
      'bg-gradient-to-r from-[#EDE9FE]/90 via-[#F3E8FF]/75 to-[#DBEAFE]/75 border border-[#8B5CF6]/35 text-[#261442] dark:from-[#7C3AED]/28 dark:via-[#5B21B6]/22 dark:to-[#2563EB]/25 dark:border-[#A78BFA]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#F3E8FF]/65 hover:border-[#C4B5FD]/60 dark:hover:bg-[#7C3AED]/15 dark:hover:border-[#8B5CF6]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#7C3AED] to-[#2563EB]',
    accordionActiveTriggerClass:
      'bg-[#EDE9FE]/70 border-[#C4B5FD]/80 text-[#5B21B6] dark:bg-[#5B21B6]/35 dark:border-[#8B5CF6]/40 dark:text-[#DDD6FE]',
    activeGlowShadow: '0 4px 14px -4px rgba(99, 102, 241, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(79, 70, 229, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 2. Ticket MyRepublic: Blue / Cyan
  tickets: {
    key: 'tickets',
    gradId: 'mj-nav-grad-tickets',
    activeGradId: 'mj-nav-grad-tickets-active',
    strokeFrom: '#2563EB',
    strokeTo: '#06B6D4',
    activeStrokeFrom: '#60A5FA',
    activeStrokeTo: '#22D3EE',
    chipClass:
      'bg-gradient-to-br from-[#DBEAFE] via-[#EFF6FF] to-[#CFFAFE] border border-[#93C5FD]/75 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#2563EB] via-[#0284C7] to-[#06B6D4] border border-white/35 dark:from-[#3B82F6] dark:to-[#22D3EE]',
    activeRowClass:
      'bg-gradient-to-r from-[#DBEAFE]/90 via-[#E0F2FE]/75 to-[#CFFAFE]/75 border border-[#38BDF8]/45 text-[#1E293B] dark:from-[#2563EB]/28 dark:to-[#06B6D4]/24 dark:border-[#38BDF8]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#E0F2FE]/65 hover:border-[#93C5FD]/60 dark:hover:bg-[#0284C7]/18 dark:hover:border-[#38BDF8]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#2563EB] to-[#06B6D4]',
    accordionActiveTriggerClass:
      'bg-[#DBEAFE]/70 border-[#93C5FD]/80 text-[#1D4ED8] dark:bg-[#1D4ED8]/30 dark:border-[#38BDF8]/40 dark:text-[#BAE6FD]',
    activeGlowShadow: '0 4px 14px -4px rgba(14, 165, 233, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(6, 182, 212, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 3. Contact Centre: Purple / Pink
  contact: {
    key: 'contact',
    gradId: 'mj-nav-grad-contact',
    activeGradId: 'mj-nav-grad-contact-active',
    strokeFrom: '#8B5CF6',
    strokeTo: '#EC4899',
    activeStrokeFrom: '#C084FC',
    activeStrokeTo: '#F472B6',
    chipClass:
      'bg-gradient-to-br from-[#F3E8FF] via-[#FDF4FF] to-[#FCE7F3] border border-[#F0ABFC]/70 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#8B5CF6] via-[#C026D3] to-[#EC4899] border border-white/35 dark:from-[#A855F7] dark:to-[#F472B6]',
    activeRowClass:
      'bg-gradient-to-r from-[#F3E8FF]/90 via-[#FAE8FF]/75 to-[#FCE7F3]/75 border border-[#E879F9]/45 text-[#261442] dark:from-[#9333EA]/28 dark:to-[#EC4899]/24 dark:border-[#F472B6]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#FAE8FF]/65 hover:border-[#F0ABFC]/60 dark:hover:bg-[#9333EA]/18 dark:hover:border-[#EC4899]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]',
    accordionActiveTriggerClass:
      'bg-[#FAE8FF]/75 border-[#F0ABFC]/80 text-[#86198F] dark:bg-[#7E22CE]/30 dark:border-[#EC4899]/40 dark:text-[#F5D0FE]',
    activeGlowShadow: '0 4px 14px -4px rgba(217, 70, 239, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(236, 72, 153, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 4. Overdue WO: Red / Orange
  overdue: {
    key: 'overdue',
    gradId: 'mj-nav-grad-overdue',
    activeGradId: 'mj-nav-grad-overdue-active',
    strokeFrom: '#E11D48',
    strokeTo: '#F97316',
    activeStrokeFrom: '#FB7185',
    activeStrokeTo: '#FB923C',
    chipClass:
      'bg-gradient-to-br from-[#FFE4E6] via-[#FFF1F2] to-[#FFEDD5] border border-[#FDA4AF]/75 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#E11D48] via-[#EA580C] to-[#F97316] border border-white/35 dark:from-[#F43F5E] dark:to-[#FB923C]',
    activeRowClass:
      'bg-gradient-to-r from-[#FFE4E6]/90 via-[#FFF1F2]/75 to-[#FFEDD5]/80 border border-[#FB7185]/45 text-[#4C0519] dark:from-[#E11D48]/28 dark:to-[#F97316]/24 dark:border-[#FB7185]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#FFE4E6]/65 hover:border-[#FDA4AF]/65 dark:hover:bg-[#E11D48]/18 dark:hover:border-[#FB7185]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#E11D48] to-[#F97316]',
    accordionActiveTriggerClass:
      'bg-[#FFE4E6]/75 border-[#FDA4AF]/80 text-[#BE123C] dark:bg-[#BE123C]/30 dark:border-[#FB7185]/40 dark:text-[#FECDD3]',
    activeGlowShadow: '0 4px 14px -4px rgba(244, 63, 94, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(249, 115, 22, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 5. Work Order Operations: Purple / Blue
  wo_ops: {
    key: 'wo_ops',
    gradId: 'mj-nav-grad-wo-ops',
    activeGradId: 'mj-nav-grad-wo-ops-active',
    strokeFrom: '#7C3AED',
    strokeTo: '#3B82F6',
    activeStrokeFrom: '#A78BFA',
    activeStrokeTo: '#60A5FA',
    chipClass:
      'bg-gradient-to-br from-[#EDE9FE] via-[#F5F3FF] to-[#DBEAFE] border border-[#A5B4FC]/70 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#7C3AED] via-[#4F46E5] to-[#3B82F6] border border-white/35 dark:from-[#8B5CF6] dark:to-[#60A5FA]',
    activeRowClass:
      'bg-gradient-to-r from-[#EDE9FE]/88 via-[#EEF2FF]/75 to-[#DBEAFE]/75 border border-[#818CF8]/45 text-[#261442] dark:from-[#7C3AED]/28 dark:to-[#3B82F6]/24 dark:border-[#818CF8]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#EEF2FF]/70 hover:border-[#A5B4FC]/60 dark:hover:bg-[#6D28D9]/18 dark:hover:border-[#818CF8]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#7C3AED] to-[#3B82F6]',
    accordionActiveTriggerClass:
      'bg-[#EEF2FF]/80 border-[#A5B4FC]/85 text-[#4338CA] dark:bg-[#4F46E5]/28 dark:border-[#818CF8]/40 dark:text-[#C7D2FE]',
    activeGlowShadow: '0 4px 14px -4px rgba(99, 102, 241, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(79, 70, 229, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 6. Contractor & Field Operations: Emerald / Teal
  contractor: {
    key: 'contractor',
    gradId: 'mj-nav-grad-contractor',
    activeGradId: 'mj-nav-grad-contractor-active',
    strokeFrom: '#059669',
    strokeTo: '#0D9488',
    activeStrokeFrom: '#34D399',
    activeStrokeTo: '#2DD4BF',
    chipClass:
      'bg-gradient-to-br from-[#D1FAE5] via-[#ECFDF5] to-[#CCFBF1] border border-[#6EE7B7]/75 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#059669] via-[#10B981] to-[#0D9488] border border-white/35 dark:from-[#10B981] dark:to-[#2DD4BF]',
    activeRowClass:
      'bg-gradient-to-r from-[#D1FAE5]/88 via-[#ECFDF5]/75 to-[#CCFBF1]/78 border border-[#34D399]/45 text-[#064E3B] dark:from-[#059669]/28 dark:to-[#0D9488]/24 dark:border-[#34D399]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#ECFDF5]/75 hover:border-[#6EE7B7]/65 dark:hover:bg-[#059669]/18 dark:hover:border-[#34D399]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#059669] to-[#14B8A6]',
    accordionActiveTriggerClass:
      'bg-[#D1FAE5]/75 border-[#6EE7B7]/85 text-[#047857] dark:bg-[#047857]/30 dark:border-[#34D399]/40 dark:text-[#A7F3D0]',
    activeGlowShadow: '0 4px 14px -4px rgba(16, 185, 129, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(13, 148, 136, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 7. Reports & Analytics: Blue / Indigo
  reports: {
    key: 'reports',
    gradId: 'mj-nav-grad-reports',
    activeGradId: 'mj-nav-grad-reports-active',
    strokeFrom: '#2563EB',
    strokeTo: '#4F46E5',
    activeStrokeFrom: '#60A5FA',
    activeStrokeTo: '#818CF8',
    chipClass:
      'bg-gradient-to-br from-[#DBEAFE] via-[#EFF6FF] to-[#E0E7FF] border border-[#93C5FD]/75 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#2563EB] via-[#3B82F6] to-[#4F46E5] border border-white/35 dark:from-[#3B82F6] dark:to-[#818CF8]',
    activeRowClass:
      'bg-gradient-to-r from-[#DBEAFE]/88 via-[#EFF6FF]/75 to-[#E0E7FF]/78 border border-[#60A5FA]/45 text-[#1E3A8A] dark:from-[#2563EB]/28 dark:to-[#4F46E5]/24 dark:border-[#818CF8]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#E0E7FF]/70 hover:border-[#93C5FD]/65 dark:hover:bg-[#2563EB]/18 dark:hover:border-[#818CF8]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5]',
    accordionActiveTriggerClass:
      'bg-[#E0E7FF]/78 border-[#93C5FD]/85 text-[#1D4ED8] dark:bg-[#1D4ED8]/30 dark:border-[#818CF8]/40 dark:text-[#C7D2FE]',
    activeGlowShadow: '0 4px 14px -4px rgba(59, 130, 246, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(79, 70, 229, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 8. Database & Data Integrity: Violet / Lavender
  database: {
    key: 'database',
    gradId: 'mj-nav-grad-database',
    activeGradId: 'mj-nav-grad-database-active',
    strokeFrom: '#7135B5',
    strokeTo: '#A380FE',
    activeStrokeFrom: '#C084FC',
    activeStrokeTo: '#DDD6FE',
    chipClass:
      'bg-gradient-to-br from-[#F0EAFE] via-[#F8F5FF] to-[#E9D5FF] border border-[#D8B4FE]/75 dark:bg-none dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-gradient-to-br from-[#7135B5] via-[#8B5CF6] to-[#A380FE] border border-white/35 dark:from-[#9333EA] dark:to-[#C084FC]',
    activeRowClass:
      'bg-gradient-to-r from-[#F0EAFE]/95 via-[#F5EFFF]/80 to-[#E9D5FF]/75 border border-[#A380FE]/45 text-[#261442] dark:from-[#7135B5]/32 dark:to-[#A380FE]/24 dark:border-[#C084FC]/45 dark:text-white',
    hoverRowClass:
      'hover:bg-[#F0EAFE]/75 hover:border-[#D8B4FE]/65 dark:hover:bg-[#7135B5]/20 dark:hover:border-[#C084FC]/30',
    accordionAccentDotClass: 'bg-gradient-to-r from-[#7135B5] to-[#A380FE]',
    accordionActiveTriggerClass:
      'bg-[#F0EAFE]/82 border-[#D8B4FE]/85 text-[#7135B5] dark:bg-[#581C87]/35 dark:border-[#C084FC]/40 dark:text-[#E9D5FF]',
    activeGlowShadow: '0 4px 14px -4px rgba(163, 128, 254, 0.36), inset 0 1px 0 rgba(255,255,255,0.75)',
    activeChipShadow: '0 4px 12px -2px rgba(113, 53, 181, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
  },

  // 9. System Administration: Clean Solid Theme — Minimal Premium Enterprise
  admin: {
    key: 'admin',
    gradId: 'mj-nav-grad-admin',
    activeGradId: 'mj-nav-grad-admin-active',
    strokeFrom: '#7135B5',
    strokeTo: '#7135B5',
    activeStrokeFrom: '#A78BFA',
    activeStrokeTo: '#C4B5FD',
    chipClass:
      'bg-[var(--theme-sb-soft)] border border-[var(--theme-sb-border)] dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]',
    activeChipClass:
      'bg-[var(--theme-sb-soft)] border border-[var(--theme-primary-border)] dark:bg-[#58149C] dark:border-[#A380FE]/55',
    activeRowClass:
      'bg-[var(--theme-sb-soft-end)] border border-[var(--theme-sb-border)] text-[var(--theme-sb-text-primary)] dark:bg-[#35105E]/85 dark:border-[#7135B5]/60 dark:text-white',
    hoverRowClass:
      'hover:bg-[var(--theme-sb-bg-tint)] hover:border-[var(--theme-sb-border)] dark:hover:bg-[#35105E]/45 dark:hover:border-[#58289C]/45',
    accordionAccentDotClass: 'bg-[var(--theme-sb-primary)] dark:bg-[#A380FE]',
    accordionActiveTriggerClass:
      'bg-[var(--theme-sb-soft-end)] border-[var(--theme-sb-border)] text-[var(--theme-sb-text-primary)] dark:bg-[#35105E]/70 dark:border-[#7135B5]/55 dark:text-white',
    activeGlowShadow: '0 1px 3px rgba(var(--theme-sb-deep-rgb), 0.06)',
    activeChipShadow: 'none'
  }
};

const ITEM_TO_PALETTE_KEY: Record<string, NavColorCategoryKey> = {
  // Dashboard Monitoring
  dashboard: 'dashboard',
  installer_portal: 'dashboard',
  installer_dashboard: 'dashboard',

  // Ticket MyRepublic
  tickets: 'tickets',
  wo_management: 'tickets',
  installer_tasks: 'tickets',

  // Contact Centre
  contact_centre: 'contact',
  installer_chat: 'contact',
  installer_whatsapp: 'contact',

  // Overdue WO
  overdue_wo: 'overdue',

  // Work Order Operations
  work_order_ops: 'wo_ops',
  verification_desk: 'wo_ops',
  import: 'wo_ops',
  import_excel: 'wo_ops',
  form_sameday: 'wo_ops',
  report_data_wo: 'wo_ops',

  // Contractor & Field Operations
  contractor_field_ops: 'contractor',
  leader_portal: 'contractor',
  wo_assignment: 'contractor',
  reassign_wo: 'contractor',
  progress_dashboard: 'contractor',
  contractor_recap: 'contractor',
  rekap_laporan: 'contractor',
  location_basecamp: 'contractor',
  contractors: 'contractor',
  monitoring_maps: 'contractor',
  sla_monitoring: 'contractor',
  quota_settings: 'contractor',
  installer_mgmt: 'contractor',
  report_installer: 'contractor',

  // Reports & Analytics
  reports_analytics: 'reports',
  history_progress: 'reports',

  // Database & Data Integrity
  database_integrity: 'database',
  database_management: 'database',
  data_deletion: 'database',
  database_sync: 'database',
  offline_sync: 'database',
  sheets_sync: 'database',

  // System Administration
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
  categoryId?: string
): NavCategoryPalette {
  const direct = ITEM_TO_PALETTE_KEY[itemId];
  if (direct) return NAV_CATEGORY_PALETTES[direct];

  if (categoryId) {
    const byCat = ITEM_TO_PALETTE_KEY[categoryId];
    if (byCat) return NAV_CATEGORY_PALETTES[byCat];
  }

  return NAV_CATEGORY_PALETTES.wo_ops;
}
