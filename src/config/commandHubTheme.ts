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

/** Canonical MoraJaws Purple + Lilac RGB triplets aligned with --mj-brand-primary / --mj-brand-accent */
export const COMMAND_HUB_BRAND_RGB = {
  primary: '113 53 181',
  lilac: '163 128 254'
} as const;

/**
 * Single source of truth: warna per fungsi untuk tab, quick action, dan summary metric.
 * Identitas utama memakai Purple + Lilac (violet); warna semantik hanya dipakai untuk
 * sukses/sehat (emerald), peringatan/butuh review (amber), dan error/kritis (rose).
 */
export const COMMAND_HUB_FUNCTION_TONES: Record<CommandHubFunctionKey, CommandHubTone> = {
  overview: 'violet',
  verification: 'amber',
  queue: 'violet',
  assign: 'violet',
  reassign: 'violet',
  overdue: 'rose',
  healthy: 'emerald',
  chat: 'violet',
  import: 'violet',
  maps: 'violet',
  recap: 'violet'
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

function createBrandToneStyle(tone: CommandHubTone): CommandHubToneStyle {
  return {
    tone,
    rgb: COMMAND_HUB_BRAND_RGB.primary,
    actionCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] hover:bg-[var(--mj-surface-hover)] hover:border-[var(--mj-border-accent)] text-[var(--mj-text-primary)]',
    actionIconBoxClass:
      'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)]',
    badgeSolidClass: 'bg-[var(--mj-brand-primary-strong)] text-white',
    metricCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] hover:border-[var(--mj-border-accent)]',
    metricTopBarClass: 'bg-[var(--mj-brand-primary)] dark:bg-[var(--mj-brand-accent)]',
    metricValueClass: 'text-[var(--mj-text-primary)]',
    tabActiveClass:
      'bg-[var(--mj-surface-card)] border-[var(--mj-brand-tint-border)] text-[var(--mj-brand-tint-text)] shadow-[0_1px_2px_rgba(22,13,41,0.08)] dark:shadow-[0_1px_3px_rgba(8,4,18,0.45)]',
    tabIdleIconClass: 'text-[var(--mj-brand-tint-text)]',
    syncChipClass:
      'border-[var(--mj-brand-tint-border)] bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)]',
    syncDotClass: 'bg-[var(--mj-brand-primary)] dark:bg-[var(--mj-brand-accent)]'
  };
}

function createSuccessToneStyle(tone: CommandHubTone): CommandHubToneStyle {
  return {
    tone,
    rgb: '22 163 106',
    actionCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] hover:bg-[var(--mj-status-success-surface)] hover:border-[var(--mj-status-success-border)] text-[var(--mj-text-primary)]',
    actionIconBoxClass:
      'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border border-[var(--mj-status-success-border)]',
    badgeSolidClass: 'bg-[#0F6B46] text-white',
    metricCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-status-success-surface)] hover:border-[var(--mj-status-success-border)]',
    metricTopBarClass: 'bg-[var(--mj-status-success)]',
    metricValueClass: 'text-[var(--mj-status-success-text)]',
    tabActiveClass:
      'bg-[var(--mj-surface-card)] border-[var(--mj-status-success-border)] text-[var(--mj-status-success-text)] shadow-[0_1px_2px_rgba(22,13,41,0.08)] dark:shadow-[0_1px_3px_rgba(8,4,18,0.45)]',
    tabIdleIconClass: 'text-[var(--mj-status-success-text)]',
    syncChipClass:
      'border-[var(--mj-status-success-border)] bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)]',
    syncDotClass: 'bg-[var(--mj-status-success-dot)]'
  };
}

function createWarningToneStyle(tone: CommandHubTone): CommandHubToneStyle {
  return {
    tone,
    rgb: '217 119 6',
    actionCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] hover:bg-[var(--mj-status-warning-surface)] hover:border-[var(--mj-status-warning-border)] text-[var(--mj-text-primary)]',
    actionIconBoxClass:
      'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border border-[var(--mj-status-warning-border)]',
    badgeSolidClass: 'bg-[#8F4F04] text-white',
    metricCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-status-warning-surface)] hover:border-[var(--mj-status-warning-border)]',
    metricTopBarClass: 'bg-[var(--mj-status-warning)]',
    metricValueClass: 'text-[var(--mj-status-warning-text)]',
    tabActiveClass:
      'bg-[var(--mj-surface-card)] border-[var(--mj-status-warning-border)] text-[var(--mj-status-warning-text)] shadow-[0_1px_2px_rgba(22,13,41,0.08)] dark:shadow-[0_1px_3px_rgba(8,4,18,0.45)]',
    tabIdleIconClass: 'text-[var(--mj-status-warning-text)]',
    syncChipClass:
      'border-[var(--mj-status-warning-border)] bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)]',
    syncDotClass: 'bg-[var(--mj-status-warning-dot)]'
  };
}

function createDangerToneStyle(tone: CommandHubTone): CommandHubToneStyle {
  return {
    tone,
    rgb: '186 26 26',
    actionCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-surface-subtle)] hover:bg-[var(--mj-status-danger-surface)] hover:border-[var(--mj-status-danger-border)] text-[var(--mj-text-primary)]',
    actionIconBoxClass:
      'bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)] border border-[var(--mj-status-danger-border)]',
    badgeSolidClass: 'bg-[#93131A] text-white',
    metricCardClass:
      'border-[var(--mj-border-subtle)] bg-[var(--mj-status-danger-surface)] hover:border-[var(--mj-status-danger-border)]',
    metricTopBarClass: 'bg-[var(--mj-status-danger)]',
    metricValueClass: 'text-[var(--mj-status-danger-text)]',
    tabActiveClass:
      'bg-[var(--mj-surface-card)] border-[var(--mj-status-danger-border)] text-[var(--mj-status-danger-text)] shadow-[0_1px_2px_rgba(22,13,41,0.08)] dark:shadow-[0_1px_3px_rgba(8,4,18,0.45)]',
    tabIdleIconClass: 'text-[var(--mj-status-danger-text)]',
    syncChipClass:
      'border-[var(--mj-status-danger-border)] bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)]',
    syncDotClass: 'bg-[var(--mj-status-danger-dot)]'
  };
}

/**
 * Seluruh 11 kunci tone dipertahankan untuk kompatibilitas backward,
 * namun hanya warna semantik (emerald, amber/orange, rose) yang keluar
 * dari identitas Purple + Lilac.
 */
export const COMMAND_HUB_TONE_STYLES: Record<CommandHubTone, CommandHubToneStyle> = {
  violet: createBrandToneStyle('violet'),
  indigo: createBrandToneStyle('indigo'),
  pink: createBrandToneStyle('pink'),
  blue: createBrandToneStyle('blue'),
  sky: createBrandToneStyle('sky'),
  teal: createBrandToneStyle('teal'),
  cyan: createBrandToneStyle('cyan'),
  emerald: createSuccessToneStyle('emerald'),
  amber: createWarningToneStyle('amber'),
  orange: createWarningToneStyle('orange'),
  rose: createDangerToneStyle('rose')
};

export interface RoleCommandHubPalette {
  key: CommandHubThemeKey;
  commandTitle: string;
  roleBadgeLabel: string;
  /** Primary & lilac RGB channel triplets aligned with canonical brand tokens */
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

const SHARED_BRAND_COLORS = {
  deep: '#35105E',
  primary: '#7135B5',
  accent: '#A380FE',
  soft: '#DAB9FF'
} as const;

const SHARED_CONTAINER_CLASS =
  'bg-[var(--mj-surface-card)] border border-[var(--mj-border-default)] shadow-[var(--mj-shadow-card),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[var(--mj-shadow-card),inset_0_1px_0_rgba(218,185,255,0.14)]';

const SHARED_TOP_ACCENT_GRADIENT =
  'linear-gradient(180deg, rgb(163 128 254 / 0.07) 0%, transparent 100%)';

const SHARED_ROLE_TAG_CLASS =
  'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)]';

const SHARED_ROLE_TAG_TEXT_CLASS = 'text-[var(--mj-brand-tint-text)]';

const SHARED_PRIMARY_CTA_CLASS =
  'bg-gradient-to-b from-[var(--mj-brand-primary)] to-[var(--mj-brand-primary-strong)] hover:brightness-105 text-white border border-white/15 shadow-[0_1px_2px_rgba(22,13,41,0.18),inset_0_1px_0_rgba(255,255,255,0.22)] active:scale-[0.99]';

export const commandHubTheme: Record<CommandHubThemeKey, RoleCommandHubPalette> = {
  superadmin: {
    key: 'superadmin',
    commandTitle: 'MORAJAWS CENTRAL COMMAND',
    roleBadgeLabel: 'SUPER ADMIN',
    a1: COMMAND_HUB_BRAND_RGB.primary,
    a2: COMMAND_HUB_BRAND_RGB.lilac,
    accentTone: 'violet',
    colors: { ...SHARED_BRAND_COLORS },
    containerClass: SHARED_CONTAINER_CLASS,
    topAccentGradientStyle: SHARED_TOP_ACCENT_GRADIENT,
    iconBoxClass:
      'bg-gradient-to-b from-[var(--mj-brand-primary)] to-[var(--mj-brand-primary-strong)] text-white border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]',
    roleTagClass: SHARED_ROLE_TAG_CLASS,
    roleTagTextClass: SHARED_ROLE_TAG_TEXT_CLASS,
    primaryCtaClass: SHARED_PRIMARY_CTA_CLASS,
    quickActionClass: COMMAND_HUB_TONE_STYLES.violet.actionCardClass
  },

  dispatch: {
    key: 'dispatch',
    commandTitle: 'DISPATCH COMMAND CENTER',
    roleBadgeLabel: 'DISPATCH',
    a1: COMMAND_HUB_BRAND_RGB.primary,
    a2: COMMAND_HUB_BRAND_RGB.lilac,
    accentTone: 'violet',
    colors: { ...SHARED_BRAND_COLORS },
    containerClass: SHARED_CONTAINER_CLASS,
    topAccentGradientStyle: SHARED_TOP_ACCENT_GRADIENT,
    iconBoxClass:
      'bg-[var(--mj-brand-primary)] text-white border border-[var(--mj-brand-lilac)]/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]',
    roleTagClass: SHARED_ROLE_TAG_CLASS,
    roleTagTextClass: SHARED_ROLE_TAG_TEXT_CLASS,
    primaryCtaClass: SHARED_PRIMARY_CTA_CLASS,
    quickActionClass: COMMAND_HUB_TONE_STYLES.violet.actionCardClass
  },

  leader: {
    key: 'leader',
    commandTitle: 'LEADER COMMAND HUB',
    roleBadgeLabel: 'LEADER',
    a1: COMMAND_HUB_BRAND_RGB.primary,
    a2: COMMAND_HUB_BRAND_RGB.lilac,
    accentTone: 'violet',
    colors: { ...SHARED_BRAND_COLORS },
    containerClass: SHARED_CONTAINER_CLASS,
    topAccentGradientStyle: SHARED_TOP_ACCENT_GRADIENT,
    iconBoxClass:
      'bg-[var(--mj-brand-dark)] dark:bg-[#3A1E6D] text-[var(--mj-brand-soft)] border border-[var(--mj-brand-lilac)]/30 shadow-[inset_0_1px_0_rgba(218,185,255,0.24)]',
    roleTagClass: SHARED_ROLE_TAG_CLASS,
    roleTagTextClass: SHARED_ROLE_TAG_TEXT_CLASS,
    primaryCtaClass: SHARED_PRIMARY_CTA_CLASS,
    quickActionClass: COMMAND_HUB_TONE_STYLES.violet.actionCardClass
  },

  installer: {
    key: 'installer',
    commandTitle: 'STATUS JARINGAN LAPANGAN',
    roleBadgeLabel: 'INSTALLER',
    a1: COMMAND_HUB_BRAND_RGB.primary,
    a2: COMMAND_HUB_BRAND_RGB.lilac,
    accentTone: 'violet',
    colors: { ...SHARED_BRAND_COLORS },
    containerClass: SHARED_CONTAINER_CLASS,
    topAccentGradientStyle: SHARED_TOP_ACCENT_GRADIENT,
    iconBoxClass:
      'bg-[var(--mj-brand-tint-bg)] text-[var(--mj-brand-tint-text)] border border-[var(--mj-brand-tint-border)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_0_rgba(218,185,255,0.16)]',
    roleTagClass: SHARED_ROLE_TAG_CLASS,
    roleTagTextClass: SHARED_ROLE_TAG_TEXT_CLASS,
    primaryCtaClass: SHARED_PRIMARY_CTA_CLASS,
    quickActionClass: COMMAND_HUB_TONE_STYLES.violet.actionCardClass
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
 * keyword role umum seperti prefix "dispatch_" pada ID.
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
 * 1. Prop tone eksplisit dipertahankan untuk kompatibilitas API.
 * 2. Prop lama (default, accent, warning, danger, success) dipetakan deterministik.
 * 3. Fallback ke tabel warna fungsi (Purple + Lilac default, semantik hanya untuk status).
 */
export function resolveCommandHubTone(options: ResolveCommandHubToneOptions): CommandHubTone {
  const { tone, functionKey, label, id, role } = options;

  if (tone) {
    if (isCommandHubTone(tone)) {
      return tone;
    }
    switch (tone) {
      case 'default':
        return 'violet';
      case 'accent':
        return resolveCommandHubTheme(role).accentTone;
      case 'warning':
        return 'amber';
      case 'danger':
        return 'rose';
      case 'success':
        return 'emerald';
      default:
        return 'violet';
    }
  }

  if (functionKey) {
    return COMMAND_HUB_FUNCTION_TONES[functionKey];
  }

  return resolveFunctionTone(label, id);
}

/**
 * Menyelesaikan tone untuk setiap item dalam grup (quickActions atau summaryMetrics)
 * secara konsisten mengikuti identitas Purple + Lilac + semantik status (tanpa rotasi pelangi).
 */
export function assignDistinctCommandHubTones<
  T extends { id?: string; label?: string; tone?: CommandHubToneInput; functionKey?: CommandHubFunctionKey }
>(items: readonly T[], role?: UserRole | string): CommandHubTone[] {
  return items.map(item =>
    resolveCommandHubTone({
      tone: item.tone,
      functionKey: item.functionKey,
      label: item.label,
      id: item.id,
      role
    })
  );
}

export function resolveCommandHubToneStyle(tone: CommandHubTone): CommandHubToneStyle {
  return COMMAND_HUB_TONE_STYLES[tone] || COMMAND_HUB_TONE_STYLES.violet;
}
