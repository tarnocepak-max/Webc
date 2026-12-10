import { UserRole } from '../types/index.ts';

export type CommandHubThemeKey = 'superadmin' | 'dispatch' | 'leader' | 'installer';

export type CommandHubTone =
  | 'violet'
  | 'blue'
  | 'sky'
  | 'teal'
  | 'emerald'
  | 'amber'
  | 'orange'
  | 'rose'
  | 'pink'
  | 'indigo'
  | 'cyan';

export type CommandHubLegacyTone = 'default' | 'accent' | 'warning' | 'danger' | 'success';

export type CommandHubToneInput = CommandHubTone | CommandHubLegacyTone;

export const COMMAND_HUB_TONES: readonly CommandHubTone[] = [
  'indigo',
  'amber',
  'sky',
  'teal',
  'orange',
  'rose',
  'emerald',
  'pink',
  'violet',
  'blue',
  'cyan'
] as const;

export type CommandHubFunctionKey =
  | 'overview'
  | 'verification'
  | 'queue'
  | 'assign'
  | 'reassign'
  | 'overdue'
  | 'healthy'
  | 'chat'
  | 'import'
  | 'maps'
  | 'recap';

/**
 * Single source of truth: warna per fungsi untuk tab, quick action, dan summary metric.
 */
export const COMMAND_HUB_FUNCTION_TONES: Record<CommandHubFunctionKey, CommandHubTone> = {
  overview: 'indigo',
  verification: 'amber',
  queue: 'sky',
  assign: 'teal',
  reassign: 'orange',
  overdue: 'rose',
  healthy: 'emerald',
  chat: 'pink',
  import: 'violet',
  maps: 'blue',
  recap: 'cyan'
};

export interface CommandHubToneStyle {
  tone: CommandHubTone;
  rgb: string;
  actionCardClass: string;
  actionIconBoxClass: string;
  badgeSolidClass: string;
  metricCardClass: string;
  metricTopBarClass: string;
  metricValueClass: string;
  tabActiveClass: string;
  tabIdleIconClass: string;
  syncChipClass: string;
  syncDotClass: string;
}

export const COMMAND_HUB_TONE_STYLES: Record<CommandHubTone, CommandHubToneStyle> = {
  indigo: {
    tone: 'indigo',
    rgb: '99 102 241',
    actionCardClass:
      'border-indigo-500/40 dark:border-indigo-400/40 bg-gradient-to-br from-indigo-500/[0.16] via-indigo-500/[0.08] to-white/75 dark:from-indigo-500/[0.22] dark:via-indigo-500/[0.10] dark:to-[#1E1238]/80 hover:border-indigo-500/65 dark:hover:border-indigo-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-indigo-600 text-white shadow-[0_6px_14px_-5px_rgba(79,70,229,0.75)]',
    badgeSolidClass: 'bg-indigo-600 text-white',
    metricCardClass:
      'border-indigo-500/35 dark:border-indigo-400/40 bg-gradient-to-b from-indigo-500/[0.15] to-white/85 dark:from-indigo-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-indigo-600 dark:bg-indigo-400',
    metricValueClass: 'text-indigo-700 dark:text-indigo-300',
    tabActiveClass:
      'bg-indigo-500/[0.14] dark:bg-indigo-500/[0.22] border-indigo-500/45 dark:border-indigo-400/50 text-indigo-800 dark:text-indigo-200 shadow-[0_8px_20px_-8px_rgba(99,102,241,0.65),inset_0_-2.5px_0_#4f46e5] dark:shadow-[0_8px_20px_-8px_rgba(99,102,241,0.75),inset_0_-2.5px_0_#818cf8]',
    tabIdleIconClass: 'text-indigo-700 dark:text-indigo-300',
    syncChipClass:
      'border-indigo-500/40 bg-indigo-500/[0.12] dark:bg-indigo-500/[0.18] text-indigo-800 dark:text-indigo-200',
    syncDotClass: 'bg-indigo-600 dark:bg-indigo-400'
  },
  amber: {
    tone: 'amber',
    rgb: '245 158 11',
    actionCardClass:
      'border-amber-500/45 dark:border-amber-400/40 bg-gradient-to-br from-amber-500/[0.17] via-amber-500/[0.08] to-white/75 dark:from-amber-500/[0.22] dark:via-amber-500/[0.10] dark:to-[#1E1238]/80 hover:border-amber-600/65 dark:hover:border-amber-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-amber-700 text-white shadow-[0_6px_14px_-5px_rgba(180,83,9,0.72)]',
    badgeSolidClass: 'bg-amber-700 text-white',
    metricCardClass:
      'border-amber-500/40 dark:border-amber-400/40 bg-gradient-to-b from-amber-500/[0.15] to-white/85 dark:from-amber-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-amber-600 dark:bg-amber-400',
    metricValueClass: 'text-amber-800 dark:text-amber-300',
    tabActiveClass:
      'bg-amber-500/[0.15] dark:bg-amber-500/[0.22] border-amber-500/50 dark:border-amber-400/50 text-amber-800 dark:text-amber-200 shadow-[0_8px_20px_-8px_rgba(245,158,11,0.65),inset_0_-2.5px_0_#b45309] dark:shadow-[0_8px_20px_-8px_rgba(245,158,11,0.75),inset_0_-2.5px_0_#fbbf24]',
    tabIdleIconClass: 'text-amber-800 dark:text-amber-300',
    syncChipClass:
      'border-amber-500/45 bg-amber-500/[0.13] dark:bg-amber-500/[0.18] text-amber-800 dark:text-amber-200',
    syncDotClass: 'bg-amber-600 dark:bg-amber-400'
  },
  sky: {
    tone: 'sky',
    rgb: '14 165 233',
    actionCardClass:
      'border-sky-500/40 dark:border-sky-400/40 bg-gradient-to-br from-sky-500/[0.16] via-sky-500/[0.08] to-white/75 dark:from-sky-500/[0.22] dark:via-sky-500/[0.10] dark:to-[#1E1238]/80 hover:border-sky-600/65 dark:hover:border-sky-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-sky-700 text-white shadow-[0_6px_14px_-5px_rgba(3,105,161,0.75)]',
    badgeSolidClass: 'bg-sky-700 text-white',
    metricCardClass:
      'border-sky-500/35 dark:border-sky-400/40 bg-gradient-to-b from-sky-500/[0.15] to-white/85 dark:from-sky-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-sky-600 dark:bg-sky-400',
    metricValueClass: 'text-sky-800 dark:text-sky-300',
    tabActiveClass:
      'bg-sky-500/[0.14] dark:bg-sky-500/[0.22] border-sky-500/45 dark:border-sky-400/50 text-sky-800 dark:text-sky-200 shadow-[0_8px_20px_-8px_rgba(14,165,233,0.65),inset_0_-2.5px_0_#0369a1] dark:shadow-[0_8px_20px_-8px_rgba(14,165,233,0.75),inset_0_-2.5px_0_#38bdf8]',
    tabIdleIconClass: 'text-sky-800 dark:text-sky-300',
    syncChipClass:
      'border-sky-500/40 bg-sky-500/[0.12] dark:bg-sky-500/[0.18] text-sky-800 dark:text-sky-200',
    syncDotClass: 'bg-sky-600 dark:bg-sky-400'
  },
  teal: {
    tone: 'teal',
    rgb: '20 184 166',
    actionCardClass:
      'border-teal-500/40 dark:border-teal-400/40 bg-gradient-to-br from-teal-500/[0.16] via-teal-500/[0.08] to-white/75 dark:from-teal-500/[0.22] dark:via-teal-500/[0.10] dark:to-[#1E1238]/80 hover:border-teal-600/65 dark:hover:border-teal-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-teal-700 text-white shadow-[0_6px_14px_-5px_rgba(15,118,110,0.75)]',
    badgeSolidClass: 'bg-teal-700 text-white',
    metricCardClass:
      'border-teal-500/35 dark:border-teal-400/40 bg-gradient-to-b from-teal-500/[0.15] to-white/85 dark:from-teal-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-teal-600 dark:bg-teal-400',
    metricValueClass: 'text-teal-800 dark:text-teal-300',
    tabActiveClass:
      'bg-teal-500/[0.14] dark:bg-teal-500/[0.22] border-teal-500/45 dark:border-teal-400/50 text-teal-800 dark:text-teal-200 shadow-[0_8px_20px_-8px_rgba(20,184,166,0.65),inset_0_-2.5px_0_#0f766e] dark:shadow-[0_8px_20px_-8px_rgba(20,184,166,0.75),inset_0_-2.5px_0_#2dd4bf]',
    tabIdleIconClass: 'text-teal-800 dark:text-teal-300',
    syncChipClass:
      'border-teal-500/40 bg-teal-500/[0.12] dark:bg-teal-500/[0.18] text-teal-800 dark:text-teal-200',
    syncDotClass: 'bg-teal-600 dark:bg-teal-400'
  },
  orange: {
    tone: 'orange',
    rgb: '249 115 22',
    actionCardClass:
      'border-orange-500/40 dark:border-orange-400/40 bg-gradient-to-br from-orange-500/[0.16] via-orange-500/[0.08] to-white/75 dark:from-orange-500/[0.22] dark:via-orange-500/[0.10] dark:to-[#1E1238]/80 hover:border-orange-600/65 dark:hover:border-orange-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-orange-700 text-white shadow-[0_6px_14px_-5px_rgba(194,65,12,0.75)]',
    badgeSolidClass: 'bg-orange-700 text-white',
    metricCardClass:
      'border-orange-500/35 dark:border-orange-400/40 bg-gradient-to-b from-orange-500/[0.15] to-white/85 dark:from-orange-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-orange-600 dark:bg-orange-400',
    metricValueClass: 'text-orange-800 dark:text-orange-300',
    tabActiveClass:
      'bg-orange-500/[0.14] dark:bg-orange-500/[0.22] border-orange-500/45 dark:border-orange-400/50 text-orange-800 dark:text-orange-200 shadow-[0_8px_20px_-8px_rgba(249,115,22,0.65),inset_0_-2.5px_0_#c2410c] dark:shadow-[0_8px_20px_-8px_rgba(249,115,22,0.75),inset_0_-2.5px_0_#fb923c]',
    tabIdleIconClass: 'text-orange-800 dark:text-orange-300',
    syncChipClass:
      'border-orange-500/40 bg-orange-500/[0.12] dark:bg-orange-500/[0.18] text-orange-800 dark:text-orange-200',
    syncDotClass: 'bg-orange-600 dark:bg-orange-400'
  },
  rose: {
    tone: 'rose',
    rgb: '244 63 94',
    actionCardClass:
      'border-rose-500/40 dark:border-rose-400/40 bg-gradient-to-br from-rose-500/[0.16] via-rose-500/[0.08] to-white/75 dark:from-rose-500/[0.22] dark:via-rose-500/[0.10] dark:to-[#1E1238]/80 hover:border-rose-600/65 dark:hover:border-rose-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-rose-600 text-white shadow-[0_6px_14px_-5px_rgba(225,29,72,0.75)]',
    badgeSolidClass: 'bg-rose-600 text-white',
    metricCardClass:
      'border-rose-500/35 dark:border-rose-400/40 bg-gradient-to-b from-rose-500/[0.15] to-white/85 dark:from-rose-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-rose-600 dark:bg-rose-400',
    metricValueClass: 'text-rose-700 dark:text-rose-300',
    tabActiveClass:
      'bg-rose-500/[0.14] dark:bg-rose-500/[0.22] border-rose-500/45 dark:border-rose-400/50 text-rose-800 dark:text-rose-200 shadow-[0_8px_20px_-8px_rgba(244,63,94,0.65),inset_0_-2.5px_0_#e11d48] dark:shadow-[0_8px_20px_-8px_rgba(244,63,94,0.75),inset_0_-2.5px_0_#fb7185]',
    tabIdleIconClass: 'text-rose-700 dark:text-rose-300',
    syncChipClass:
      'border-rose-500/40 bg-rose-500/[0.12] dark:bg-rose-500/[0.18] text-rose-800 dark:text-rose-200',
    syncDotClass: 'bg-rose-600 dark:bg-rose-400'
  },
  emerald: {
    tone: 'emerald',
    rgb: '16 185 129',
    actionCardClass:
      'border-emerald-500/40 dark:border-emerald-400/40 bg-gradient-to-br from-emerald-500/[0.16] via-emerald-500/[0.08] to-white/75 dark:from-emerald-500/[0.22] dark:via-emerald-500/[0.10] dark:to-[#1E1238]/80 hover:border-emerald-600/65 dark:hover:border-emerald-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-emerald-700 text-white shadow-[0_6px_14px_-5px_rgba(4,120,87,0.75)]',
    badgeSolidClass: 'bg-emerald-700 text-white',
    metricCardClass:
      'border-emerald-500/35 dark:border-emerald-400/40 bg-gradient-to-b from-emerald-500/[0.15] to-white/85 dark:from-emerald-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-emerald-600 dark:bg-emerald-400',
    metricValueClass: 'text-emerald-800 dark:text-emerald-300',
    tabActiveClass:
      'bg-emerald-500/[0.14] dark:bg-emerald-500/[0.22] border-emerald-500/45 dark:border-emerald-400/50 text-emerald-800 dark:text-emerald-200 shadow-[0_8px_20px_-8px_rgba(16,185,129,0.65),inset_0_-2.5px_0_#047857] dark:shadow-[0_8px_20px_-8px_rgba(16,185,129,0.75),inset_0_-2.5px_0_#34d399]',
    tabIdleIconClass: 'text-emerald-800 dark:text-emerald-300',
    syncChipClass:
      'border-emerald-500/40 bg-emerald-500/[0.12] dark:bg-emerald-500/[0.18] text-emerald-800 dark:text-emerald-200',
    syncDotClass: 'bg-emerald-600 dark:bg-emerald-400'
  },
  pink: {
    tone: 'pink',
    rgb: '236 72 153',
    actionCardClass:
      'border-pink-500/40 dark:border-pink-400/40 bg-gradient-to-br from-pink-500/[0.16] via-pink-500/[0.08] to-white/75 dark:from-pink-500/[0.22] dark:via-pink-500/[0.10] dark:to-[#1E1238]/80 hover:border-pink-600/65 dark:hover:border-pink-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-pink-600 text-white shadow-[0_6px_14px_-5px_rgba(219,39,119,0.75)]',
    badgeSolidClass: 'bg-pink-600 text-white',
    metricCardClass:
      'border-pink-500/35 dark:border-pink-400/40 bg-gradient-to-b from-pink-500/[0.15] to-white/85 dark:from-pink-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-pink-600 dark:bg-pink-400',
    metricValueClass: 'text-pink-700 dark:text-pink-300',
    tabActiveClass:
      'bg-pink-500/[0.14] dark:bg-pink-500/[0.22] border-pink-500/45 dark:border-pink-400/50 text-pink-800 dark:text-pink-200 shadow-[0_8px_20px_-8px_rgba(236,72,153,0.65),inset_0_-2.5px_0_#db2777] dark:shadow-[0_8px_20px_-8px_rgba(236,72,153,0.75),inset_0_-2.5px_0_#f472b6]',
    tabIdleIconClass: 'text-pink-700 dark:text-pink-300',
    syncChipClass:
      'border-pink-500/40 bg-pink-500/[0.12] dark:bg-pink-500/[0.18] text-pink-800 dark:text-pink-200',
    syncDotClass: 'bg-pink-600 dark:bg-pink-400'
  },
  violet: {
    tone: 'violet',
    rgb: '139 92 246',
    actionCardClass:
      'border-violet-500/40 dark:border-violet-400/40 bg-gradient-to-br from-violet-500/[0.16] via-violet-500/[0.08] to-white/75 dark:from-violet-500/[0.22] dark:via-violet-500/[0.10] dark:to-[#1E1238]/80 hover:border-violet-600/65 dark:hover:border-violet-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-violet-600 text-white shadow-[0_6px_14px_-5px_rgba(124,58,237,0.75)]',
    badgeSolidClass: 'bg-violet-600 text-white',
    metricCardClass:
      'border-violet-500/35 dark:border-violet-400/40 bg-gradient-to-b from-violet-500/[0.15] to-white/85 dark:from-violet-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-violet-600 dark:bg-violet-400',
    metricValueClass: 'text-violet-700 dark:text-violet-300',
    tabActiveClass:
      'bg-violet-500/[0.14] dark:bg-violet-500/[0.22] border-violet-500/45 dark:border-violet-400/50 text-violet-800 dark:text-violet-200 shadow-[0_8px_20px_-8px_rgba(139,92,246,0.65),inset_0_-2.5px_0_#7c3aed] dark:shadow-[0_8px_20px_-8px_rgba(139,92,246,0.75),inset_0_-2.5px_0_#a78bfa]',
    tabIdleIconClass: 'text-violet-700 dark:text-violet-300',
    syncChipClass:
      'border-violet-500/40 bg-violet-500/[0.12] dark:bg-violet-500/[0.18] text-violet-800 dark:text-violet-200',
    syncDotClass: 'bg-violet-600 dark:bg-violet-400'
  },
  blue: {
    tone: 'blue',
    rgb: '59 130 246',
    actionCardClass:
      'border-blue-500/40 dark:border-blue-400/40 bg-gradient-to-br from-blue-500/[0.16] via-blue-500/[0.08] to-white/75 dark:from-blue-500/[0.22] dark:via-blue-500/[0.10] dark:to-[#1E1238]/80 hover:border-blue-600/65 dark:hover:border-blue-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-blue-600 text-white shadow-[0_6px_14px_-5px_rgba(37,99,235,0.75)]',
    badgeSolidClass: 'bg-blue-600 text-white',
    metricCardClass:
      'border-blue-500/35 dark:border-blue-400/40 bg-gradient-to-b from-blue-500/[0.15] to-white/85 dark:from-blue-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-blue-600 dark:bg-blue-400',
    metricValueClass: 'text-blue-700 dark:text-blue-300',
    tabActiveClass:
      'bg-blue-500/[0.14] dark:bg-blue-500/[0.22] border-blue-500/45 dark:border-blue-400/50 text-blue-800 dark:text-blue-200 shadow-[0_8px_20px_-8px_rgba(59,130,246,0.65),inset_0_-2.5px_0_#2563eb] dark:shadow-[0_8px_20px_-8px_rgba(59,130,246,0.75),inset_0_-2.5px_0_#60a5fa]',
    tabIdleIconClass: 'text-blue-700 dark:text-blue-300',
    syncChipClass:
      'border-blue-500/40 bg-blue-500/[0.12] dark:bg-blue-500/[0.18] text-blue-800 dark:text-blue-200',
    syncDotClass: 'bg-blue-600 dark:bg-blue-400'
  },
  cyan: {
    tone: 'cyan',
    rgb: '6 182 212',
    actionCardClass:
      'border-cyan-500/40 dark:border-cyan-400/40 bg-gradient-to-br from-cyan-500/[0.16] via-cyan-500/[0.08] to-white/75 dark:from-cyan-500/[0.22] dark:via-cyan-500/[0.10] dark:to-[#1E1238]/80 hover:border-cyan-600/65 dark:hover:border-cyan-300/65 text-[var(--theme-text-primary)] dark:text-[#F5F3FF]',
    actionIconBoxClass:
      'bg-cyan-700 text-white shadow-[0_6px_14px_-5px_rgba(14,116,144,0.75)]',
    badgeSolidClass: 'bg-cyan-700 text-white',
    metricCardClass:
      'border-cyan-500/35 dark:border-cyan-400/40 bg-gradient-to-b from-cyan-500/[0.15] to-white/85 dark:from-cyan-500/[0.18] dark:to-[#160D29]/78',
    metricTopBarClass: 'bg-cyan-600 dark:bg-cyan-400',
    metricValueClass: 'text-cyan-800 dark:text-cyan-300',
    tabActiveClass:
      'bg-cyan-500/[0.14] dark:bg-cyan-500/[0.22] border-cyan-500/45 dark:border-cyan-400/50 text-cyan-800 dark:text-cyan-200 shadow-[0_8px_20px_-8px_rgba(6,182,212,0.65),inset_0_-2.5px_0_#0e7490] dark:shadow-[0_8px_20px_-8px_rgba(6,182,212,0.75),inset_0_-2.5px_0_#22d3ee]',
    tabIdleIconClass: 'text-cyan-800 dark:text-cyan-300',
    syncChipClass:
      'border-cyan-500/40 bg-cyan-500/[0.12] dark:bg-cyan-500/[0.18] text-cyan-800 dark:text-cyan-200',
    syncDotClass: 'bg-cyan-600 dark:bg-cyan-400'
  }
};

export interface RoleCommandHubPalette {
  key: CommandHubThemeKey;
  commandTitle: string;
  roleBadgeLabel: string;
  /** Primary & secondary RGB channel triplets for CommandHubBackground & CTA gradient */
  a1: string;
  a2: string;
  accentTone: CommandHubTone;
  colors: {
    deep: string;
    primary: string;
    accent: string;
    soft: string;
  };
  containerClass: string;
  topAccentGradientStyle: string;
  iconBoxClass: string;
  roleTagClass: string;
  roleTagTextClass: string;
  primaryCtaClass: string;
  quickActionClass: string;
}

export const commandHubTheme: Record<CommandHubThemeKey, RoleCommandHubPalette> = {
  superadmin: {
    key: 'superadmin',
    commandTitle: 'MORAJAWS CENTRAL COMMAND',
    roleBadgeLabel: 'SUPER ADMIN',
    a1: '139 92 246',
    a2: '236 72 153',
    accentTone: 'violet',
    colors: {
      deep: '#4C1D95',
      primary: '#7C3AED',
      accent: '#EC4899',
      soft: '#C4B5FD'
    },
    containerClass:
      'bg-[var(--theme-surface)]/92 dark:bg-[#160D29]/92 border border-[var(--theme-border)] dark:border-[#4B386B]/70 shadow-[0_24px_60px_-24px_rgba(70,30,150,0.30)] dark:shadow-[0_30px_70px_-24px_rgba(0,0,0,0.75)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgb(139 92 246 / 0.14) 0%, rgb(236 72 153 / 0.08) 52%, transparent 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-violet-500 to-pink-500 text-white shadow-[0_8px_22px_-6px_rgba(139,92,246,0.7)]',
    roleTagClass:
      'bg-violet-500/10 text-violet-800 border border-violet-500/35 dark:bg-violet-500/20 dark:text-violet-200 dark:border-violet-400/45',
    roleTagTextClass: 'text-violet-700 dark:text-violet-300',
    primaryCtaClass:
      'bg-gradient-to-r from-violet-600 to-pink-600 hover:from-violet-500 hover:to-pink-500 text-white shadow-[0_14px_30px_-10px_rgba(139,92,246,0.72)] active:scale-[0.99]',
    quickActionClass: COMMAND_HUB_TONE_STYLES.violet.actionCardClass
  },

  dispatch: {
    key: 'dispatch',
    commandTitle: 'DISPATCH COMMAND CENTER',
    roleBadgeLabel: 'DISPATCH',
    a1: '59 130 246',
    a2: '139 92 246',
    accentTone: 'blue',
    colors: {
      deep: '#1D4ED8',
      primary: '#3B82F6',
      accent: '#8B5CF6',
      soft: '#93C5FD'
    },
    containerClass:
      'bg-[var(--theme-surface)]/92 dark:bg-[#160D29]/92 border border-[var(--theme-border)] dark:border-[#4B386B]/70 shadow-[0_24px_60px_-24px_rgba(37,99,235,0.28)] dark:shadow-[0_30px_70px_-24px_rgba(0,0,0,0.75)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgb(59 130 246 / 0.14) 0%, rgb(139 92 246 / 0.08) 52%, transparent 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-blue-500 to-violet-600 text-white shadow-[0_8px_22px_-6px_rgba(59,130,246,0.7)]',
    roleTagClass:
      'bg-blue-500/10 text-blue-800 border border-blue-500/35 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-400/45',
    roleTagTextClass: 'text-blue-700 dark:text-blue-300',
    primaryCtaClass:
      'bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white shadow-[0_14px_30px_-10px_rgba(59,130,246,0.72)] active:scale-[0.99]',
    quickActionClass: COMMAND_HUB_TONE_STYLES.blue.actionCardClass
  },

  leader: {
    key: 'leader',
    commandTitle: 'LEADER COMMAND HUB',
    roleBadgeLabel: 'LEADER',
    a1: '16 185 129',
    a2: '6 182 212',
    accentTone: 'emerald',
    colors: {
      deep: '#047857',
      primary: '#10B981',
      accent: '#06B6D4',
      soft: '#6EE7B7'
    },
    containerClass:
      'bg-[var(--theme-surface)]/92 dark:bg-[#160D29]/92 border border-[var(--theme-border)] dark:border-[#4B386B]/70 shadow-[0_24px_60px_-24px_rgba(5,150,105,0.26)] dark:shadow-[0_30px_70px_-24px_rgba(0,0,0,0.75)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgb(16 185 129 / 0.14) 0%, rgb(6 182 212 / 0.08) 52%, transparent 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-emerald-500 to-cyan-600 text-white shadow-[0_8px_22px_-6px_rgba(16,185,129,0.7)]',
    roleTagClass:
      'bg-emerald-500/10 text-emerald-800 border border-emerald-500/35 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/45',
    roleTagTextClass: 'text-emerald-800 dark:text-emerald-300',
    primaryCtaClass:
      'bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white shadow-[0_14px_30px_-10px_rgba(16,185,129,0.72)] active:scale-[0.99]',
    quickActionClass: COMMAND_HUB_TONE_STYLES.emerald.actionCardClass
  },

  installer: {
    key: 'installer',
    commandTitle: 'STATUS JARINGAN LAPANGAN',
    roleBadgeLabel: 'INSTALLER',
    a1: '6 182 212',
    a2: '99 102 241',
    accentTone: 'cyan',
    colors: {
      deep: '#0E7490',
      primary: '#06B6D4',
      accent: '#6366F1',
      soft: '#67E8F9'
    },
    containerClass:
      'bg-[var(--theme-surface)]/92 dark:bg-[#160D29]/92 border border-[var(--theme-border)] dark:border-[#4B386B]/70 shadow-[0_24px_60px_-24px_rgba(6,182,212,0.28)] dark:shadow-[0_30px_70px_-24px_rgba(0,0,0,0.75)]',
    topAccentGradientStyle:
      'linear-gradient(125deg, rgb(6 182 212 / 0.14) 0%, rgb(99 102 241 / 0.08) 52%, transparent 100%)',
    iconBoxClass:
      'bg-gradient-to-br from-cyan-500 to-indigo-600 text-white shadow-[0_8px_22px_-6px_rgba(6,182,212,0.7)]',
    roleTagClass:
      'bg-cyan-500/10 text-cyan-800 border border-cyan-500/35 dark:bg-cyan-500/20 dark:text-cyan-200 dark:border-cyan-400/45',
    roleTagTextClass: 'text-cyan-800 dark:text-cyan-300',
    primaryCtaClass:
      'bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white shadow-[0_14px_30px_-10px_rgba(6,182,212,0.72)] active:scale-[0.99]',
    quickActionClass: COMMAND_HUB_TONE_STYLES.cyan.actionCardClass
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

export function isCommandHubTone(value?: string | null): value is CommandHubTone {
  return Boolean(value && value in COMMAND_HUB_TONE_STYLES);
}

function matchSpecificFunctionTone(text: string): CommandHubTone | null {
  if (!text) return null;

  if (text.includes('reassign')) return COMMAND_HUB_FUNCTION_TONES.reassign;
  if (
    text.includes('verifikasi') ||
    text.includes('verification') ||
    text.includes('qc') ||
    text.includes('approval')
  ) {
    return COMMAND_HUB_FUNCTION_TONES.verification;
  }
  if (text.includes('overdue') || text.includes('urgent') || text.includes('kritis') || text.includes('sla lewat')) {
    return COMMAND_HUB_FUNCTION_TONES.overdue;
  }
  if (text.includes('maps') || text.includes('monitoring') || text.includes('peta')) {
    return COMMAND_HUB_FUNCTION_TONES.maps;
  }
  if (text.includes('rekap') || text.includes('recap') || text.includes('target') || text.includes('opm')) {
    return COMMAND_HUB_FUNCTION_TONES.recap;
  }
  if (text.includes('chat') || text.includes('livechat') || text.includes('pesan')) {
    return COMMAND_HUB_FUNCTION_TONES.chat;
  }
  if (
    text.includes('import') ||
    text.includes('input') ||
    text.includes('sameday') ||
    text.includes('tugas') ||
    text.includes('task')
  ) {
    return COMMAND_HUB_FUNCTION_TONES.import;
  }
  if (
    text.includes('selesai') ||
    text.includes('sehat') ||
    text.includes('health') ||
    text.includes('sync') ||
    text.includes('refresh') ||
    text.includes('on-site') ||
    text.includes('done')
  ) {
    return COMMAND_HUB_FUNCTION_TONES.healthy;
  }
  if (/(?:^|[^a-z])assign/.test(text) || text.includes('disposisi')) {
    return COMMAND_HUB_FUNCTION_TONES.assign;
  }
  if (
    text.includes('antrean') ||
    text.includes('queue') ||
    text.includes('ticket') ||
    text.includes('tiket')
  ) {
    return COMMAND_HUB_FUNCTION_TONES.queue;
  }
  if (text.includes('ringkasan') || text.includes('overview') || text.includes('summary')) {
    return COMMAND_HUB_FUNCTION_TONES.overview;
  }

  return null;
}

/**
 * Fallback warna berdasarkan tabel fungsi (satu sumber kebenaran).
 * Prioritaskan keyword fungsi spesifik dari label sebelum idHint, serta pisahkan
 * keyword role umum seperti prefix "dispatch_" pada ID agar tidak menimpa fungsi queue/ticket.
 */
export function resolveFunctionTone(
  fnOrLabel?: CommandHubFunctionKey | string,
  idHint?: string
): CommandHubTone {
  if (fnOrLabel && fnOrLabel in COMMAND_HUB_FUNCTION_TONES) {
    return COMMAND_HUB_FUNCTION_TONES[fnOrLabel as CommandHubFunctionKey];
  }

  const label = String(fnOrLabel || '').trim().toLowerCase();
  const id = String(idHint || '').trim().toLowerCase();
  if (!label && !id) return COMMAND_HUB_FUNCTION_TONES.overview;

  const labelSpecific = matchSpecificFunctionTone(label);
  if (labelSpecific) return labelSpecific;

  const idSpecific = matchSpecificFunctionTone(id);
  if (idSpecific) return idSpecific;

  const idWithoutRolePrefix = id.replace(/^dispatch[_-]+/, '');
  if (label.includes('dispatch') || idWithoutRolePrefix.includes('dispatch')) {
    return COMMAND_HUB_FUNCTION_TONES.assign;
  }

  return COMMAND_HUB_FUNCTION_TONES.overview;
}

export interface ResolveCommandHubToneOptions {
  tone?: CommandHubToneInput;
  functionKey?: CommandHubFunctionKey;
  label?: string;
  id?: string;
  role?: UserRole | string;
}

/**
 * Resolusi warna tunggal untuk aksi, metrik, dan tab Command Hub:
 * 1. Prop tone eksplisit (11 warna kanonis) selalu menang.
 * 2. Prop lama (default, accent, warning, danger, success) dipetakan deterministik.
 * 3. Fallback ke tabel warna fungsi berdasarkan functionKey / label / id.
 */
export function resolveCommandHubTone(options: ResolveCommandHubToneOptions): CommandHubTone {
  const { tone, functionKey, label, id, role } = options;

  if (tone) {
    if (isCommandHubTone(tone)) {
      return tone;
    }
    switch (tone) {
      case 'default':
        return 'indigo';
      case 'accent':
        return resolveCommandHubTheme(role).accentTone;
      case 'warning':
        return 'amber';
      case 'danger':
        return 'rose';
      case 'success':
        return 'emerald';
      default:
        return 'indigo';
    }
  }

  if (functionKey) {
    return COMMAND_HUB_FUNCTION_TONES[functionKey];
  }

  return resolveFunctionTone(label, id);
}

/**
 * Menetapkan warna berbeda untuk setiap item dalam satu grup (quickActions atau summaryMetrics).
 * Jika item memakai tone eksplisit kanonis, nilainya dipertahankan.
 * Jika item tanpa tone eksplisit bertabrakan warna dengan saudara sebelumnya (mis. Import WO & Sameday Input),
 * dipilih tone fungsi alternatif / tone berikutnya yang belum terpakai.
 */
export function assignDistinctCommandHubTones<
  T extends { id?: string; label?: string; tone?: CommandHubToneInput; functionKey?: CommandHubFunctionKey }
>(items: readonly T[], role?: UserRole | string): CommandHubTone[] {
  const used = new Set<CommandHubTone>();
  const resolved: CommandHubTone[] = [];

  // Pass 1: reserve canonical explicit tones first
  const initial = items.map(item =>
    resolveCommandHubTone({
      tone: item.tone,
      functionKey: item.functionKey,
      label: item.label,
      id: item.id,
      role
    })
  );

  items.forEach((item, idx) => {
    if (item.tone && isCommandHubTone(item.tone)) {
      used.add(initial[idx]);
    }
  });

  // Pass 2: assign non-colliding tones to items without canonical explicit tone
  const fallbackRotation: readonly CommandHubTone[] = [
    'orange',
    'blue',
    'teal',
    'emerald',
    'violet',
    'cyan',
    'sky',
    'amber',
    'pink',
    'rose',
    'indigo'
  ];

  items.forEach((item, idx) => {
    const candidate = initial[idx];
    if (item.tone && isCommandHubTone(item.tone)) {
      resolved.push(candidate);
      return;
    }

    if (!used.has(candidate)) {
      used.add(candidate);
      resolved.push(candidate);
      return;
    }

    // Special contextual secondary: e.g. Sameday Input after Import WO -> orange
    const hay = `${String(item.label || '')} ${String(item.id || '')}`.toLowerCase();
    if (hay.includes('sameday') && !used.has('orange')) {
      used.add('orange');
      resolved.push('orange');
      return;
    }

    const nextUnused = fallbackRotation.find(t => !used.has(t)) || candidate;
    used.add(nextUnused);
    resolved.push(nextUnused);
  });

  return resolved;
}

export function resolveCommandHubToneStyle(tone: CommandHubTone): CommandHubToneStyle {
  return COMMAND_HUB_TONE_STYLES[tone] || COMMAND_HUB_TONE_STYLES.indigo;
}
