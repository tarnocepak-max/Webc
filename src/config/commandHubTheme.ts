import { UserRole } from '../types/index.ts';

export type CommandHubThemeKey = 'superadmin' | 'dispatch' | 'leader' | 'installer';

export interface RoleCommandHubPalette {
  key: CommandHubThemeKey;
  commandTitle: string;
  roleBadgeLabel: string;
  colors: {
    deep: string;
    primary: string;
    accent: string;
    soft: string;
  };
  /** Outer neon-tinted card container: adaptive Light & Dark mode, isolated from status semantics */
  containerClass: string;
  /** Subtle radial/linear top ambient glow accent inside container */
  topAccentGradientStyle: string;
  /** Crisp icon emblem container */
  iconBoxClass: string;
  /** Role badge pill */
  roleTagClass: string;
  /** Tactile 3D primary CTA button */
  primaryCtaClass: string;
  /** Subtle secondary quick-action button */
  quickActionClass: string;
  /** Highlight accent for metric value or interactive hover */
  metricAccentTextClass: string;
  /** Subtle metric summary tile border/hover */
  summaryTileClass: string;
}

export const commandHubTheme: Record<CommandHubThemeKey, RoleCommandHubPalette> = {
  superadmin: {
    key: 'superadmin',
    commandTitle: 'MORAJAWS CENTRAL COMMAND',
    roleBadgeLabel: 'SUPERADMIN',
    colors: {
      deep: '#4C1D95',
      primary: '#7C3AED',
      accent: '#A78BFA',
      soft: '#C4B5FD'
    },
    containerClass:
      'bg-white/95 dark:bg-[#150C28]/92 border border-[#C4B5FD]/85 dark:border-[#7C3AED]/45 shadow-[0_0_0_1px_rgba(124,58,237,0.08),0_12px_30px_-14px_rgba(76,29,149,0.22)] dark:shadow-[0_0_0_1px_rgba(167,139,250,0.16),0_14px_34px_-12px_rgba(124,58,237,0.34)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgba(124, 58, 237, 0.10) 0%, rgba(167, 139, 250, 0.05) 45%, rgba(196, 181, 253, 0.02) 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-[#7C3AED] to-[#4C1D95] text-white border border-[#C4B5FD]/70 shadow-[0_6px_16px_-4px_rgba(124,58,237,0.45),inset_0_1px_0_rgba(255,255,255,0.45)]',
    roleTagClass:
      'bg-[#F5F3FF] text-[#4C1D95] border border-[#C4B5FD] dark:bg-[#4C1D95]/40 dark:text-[#C4B5FD] dark:border-[#7C3AED]/55',
    primaryCtaClass:
      'bg-gradient-to-b from-[#7C3AED] to-[#5B21B6] hover:from-[#8B5CF6] hover:to-[#6D28D9] text-white border border-[#A78BFA]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_0_#3B0764,0_6px_14px_-4px_rgba(124,58,237,0.45)] active:translate-y-[2px] active:shadow-[0_1px_0_#3B0764]',
    quickActionClass:
      'bg-[#F8F7FF] hover:bg-[#EFEBFF] text-[#3B1775] border border-[#DDD6FE] hover:border-[#A78BFA] dark:bg-[#221341]/90 dark:hover:bg-[#2D1A54] dark:text-[#EDE9FE] dark:border-[#7C3AED]/40 dark:hover:border-[#A78BFA]/70 shadow-[0_2px_0_rgba(167,139,250,0.28)] dark:shadow-[0_2px_0_rgba(17,8,34,0.8)] active:translate-y-[1px]',
    metricAccentTextClass: 'text-[#6D28D9] dark:text-[#C4B5FD]',
    summaryTileClass:
      'bg-[#FAF9FF]/95 dark:bg-[#1B1033]/85 border border-[#E4DDFF] dark:border-[#7C3AED]/30 hover:border-[#A78BFA] dark:hover:border-[#A78BFA]/60'
  },

  dispatch: {
    key: 'dispatch',
    commandTitle: 'DISPATCH COMMAND CENTER',
    roleBadgeLabel: 'DISPATCH OPS',
    colors: {
      deep: '#1D4ED8',
      primary: '#2563EB',
      accent: '#6366F1',
      soft: '#60A5FA'
    },
    containerClass:
      'bg-white/95 dark:bg-[#0E152B]/92 border border-[#93C5FD]/85 dark:border-[#3B82F6]/45 shadow-[0_0_0_1px_rgba(37,99,235,0.08),0_12px_30px_-14px_rgba(29,78,216,0.22)] dark:shadow-[0_0_0_1px_rgba(96,165,250,0.16),0_14px_34px_-12px_rgba(37,99,235,0.34)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgba(37, 99, 235, 0.10) 0%, rgba(99, 102, 241, 0.06) 45%, rgba(96, 165, 250, 0.02) 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-[#2563EB] via-[#4F46E5] to-[#1D4ED8] text-white border border-[#93C5FD]/70 shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45),inset_0_1px_0_rgba(255,255,255,0.45)]',
    roleTagClass:
      'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] dark:bg-[#1E3A8A]/45 dark:text-[#93C5FD] dark:border-[#3B82F6]/55',
    primaryCtaClass:
      'bg-gradient-to-b from-[#2563EB] to-[#1D4ED8] hover:from-[#3B82F6] hover:to-[#2563EB] text-white border border-[#60A5FA]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_0_#1E3A8A,0_6px_14px_-4px_rgba(37,99,235,0.45)] active:translate-y-[2px] active:shadow-[0_1px_0_#1E3A8A]',
    quickActionClass:
      'bg-[#F4F8FF] hover:bg-[#E8F1FF] text-[#1E3A8A] border border-[#CFE0FC] hover:border-[#60A5FA] dark:bg-[#152042]/90 dark:hover:bg-[#1D2C59] dark:text-[#DBEAFE] dark:border-[#3B82F6]/35 dark:hover:border-[#60A5FA]/70 shadow-[0_2px_0_rgba(96,165,250,0.28)] dark:shadow-[0_2px_0_rgba(9,14,30,0.85)] active:translate-y-[1px]',
    metricAccentTextClass: 'text-[#1D4ED8] dark:text-[#60A5FA]',
    summaryTileClass:
      'bg-[#F7FAFF]/95 dark:bg-[#131C38]/85 border border-[#DCE8FD] dark:border-[#3B82F6]/30 hover:border-[#60A5FA] dark:hover:border-[#60A5FA]/60'
  },

  leader: {
    key: 'leader',
    commandTitle: 'LEADER COMMAND HUB',
    roleBadgeLabel: 'LEADER / KORLAP',
    colors: {
      deep: '#047857',
      primary: '#059669',
      accent: '#10B981',
      soft: '#2DD4BF'
    },
    containerClass:
      'bg-white/95 dark:bg-[#0A1F1B]/92 border border-[#6EE7B7]/85 dark:border-[#10B981]/45 shadow-[0_0_0_1px_rgba(5,150,105,0.08),0_12px_30px_-14px_rgba(4,120,87,0.22)] dark:shadow-[0_0_0_1px_rgba(45,212,191,0.16),0_14px_34px_-12px_rgba(16,185,129,0.30)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgba(5, 150, 105, 0.10) 0%, rgba(16, 185, 129, 0.06) 45%, rgba(45, 212, 191, 0.02) 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-[#10B981] to-[#047857] text-white border border-[#6EE7B7]/70 shadow-[0_6px_16px_-4px_rgba(5,150,105,0.42),inset_0_1px_0_rgba(255,255,255,0.45)]',
    roleTagClass:
      'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] dark:bg-[#064E3B]/55 dark:text-[#5EEAD4] dark:border-[#10B981]/50',
    primaryCtaClass:
      'bg-gradient-to-b from-[#10B981] to-[#047857] hover:from-[#34D399] hover:to-[#059669] text-white border border-[#6EE7B7]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_0_#064E3B,0_6px_14px_-4px_rgba(5,150,105,0.42)] active:translate-y-[2px] active:shadow-[0_1px_0_#064E3B]',
    quickActionClass:
      'bg-[#F2FDF9] hover:bg-[#E4F9F1] text-[#065F46] border border-[#C6F6E5] hover:border-[#2DD4BF] dark:bg-[#0F2C26]/90 dark:hover:bg-[#153B33] dark:text-[#D1FAE5] dark:border-[#10B981]/35 dark:hover:border-[#2DD4BF]/70 shadow-[0_2px_0_rgba(16,185,129,0.24)] dark:shadow-[0_2px_0_rgba(4,20,16,0.85)] active:translate-y-[1px]',
    metricAccentTextClass: 'text-[#047857] dark:text-[#2DD4BF]',
    summaryTileClass:
      'bg-[#F5FEFB]/95 dark:bg-[#0E2620]/85 border border-[#D1FAE5] dark:border-[#10B981]/30 hover:border-[#2DD4BF] dark:hover:border-[#2DD4BF]/60'
  },

  installer: {
    key: 'installer',
    commandTitle: 'FIELD OPERATIONS HUB',
    roleBadgeLabel: 'TEKNISI LAPANGAN',
    colors: {
      deep: '#B45309',
      primary: '#D97706',
      accent: '#F59E0B',
      soft: '#FBBF24'
    },
    containerClass:
      'bg-white/95 dark:bg-[#211509]/92 border border-[#FCD34D]/85 dark:border-[#F59E0B]/45 shadow-[0_0_0_1px_rgba(217,119,6,0.08),0_12px_30px_-14px_rgba(180,83,9,0.22)] dark:shadow-[0_0_0_1px_rgba(251,191,36,0.16),0_14px_34px_-12px_rgba(245,158,11,0.30)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgba(217, 119, 6, 0.11) 0%, rgba(245, 158, 11, 0.06) 45%, rgba(251, 191, 36, 0.02) 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-[#F59E0B] to-[#B45309] text-white border border-[#FDE68A]/75 shadow-[0_6px_16px_-4px_rgba(217,119,6,0.42),inset_0_1px_0_rgba(255,255,255,0.45)]',
    roleTagClass:
      'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] dark:bg-[#78350F]/45 dark:text-[#FCD34D] dark:border-[#F59E0B]/50',
    primaryCtaClass:
      'bg-gradient-to-b from-[#F59E0B] to-[#B45309] hover:from-[#FBBF24] hover:to-[#D97706] text-white border border-[#FDE68A]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_0_#78350F,0_6px_14px_-4px_rgba(217,119,6,0.42)] active:translate-y-[2px] active:shadow-[0_1px_0_#78350F]',
    quickActionClass:
      'bg-[#FFFDF5] hover:bg-[#FEF6DB] text-[#92400E] border border-[#FDE68A] hover:border-[#F59E0B] dark:bg-[#2E1E0C]/90 dark:hover:bg-[#3B2610] dark:text-[#FEF3C7] dark:border-[#F59E0B]/35 dark:hover:border-[#FBBF24]/70 shadow-[0_2px_0_rgba(245,158,11,0.24)] dark:shadow-[0_2px_0_rgba(20,12,4,0.85)] active:translate-y-[1px]',
    metricAccentTextClass: 'text-[#B45309] dark:text-[#FBBF24]',
    summaryTileClass:
      'bg-[#FFFDF7]/95 dark:bg-[#281A0B]/85 border border-[#FDE68A]/80 dark:border-[#F59E0B]/30 hover:border-[#FBBF24] dark:hover:border-[#FBBF24]/60'
  }
};

export function resolveCommandHubTheme(role?: UserRole | string): RoleCommandHubPalette {
  switch (role) {
    case 'super_admin':
      return commandHubTheme.superadmin;
    case 'dispatch':
      return commandHubTheme.dispatch;
    case 'leader':
      return commandHubTheme.leader;
    case 'installer':
    default:
      return commandHubTheme.installer;
  }
}
