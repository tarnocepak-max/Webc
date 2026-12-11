import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type SidebarThemeId = 'indigo' | 'blue' | 'emerald' | 'slate' | 'violet' | 'dark';

export interface ContrastAuditPairResult {
  theme: SidebarThemeId;
  pairId: string;
  label: string;
  category: 'text' | 'ui_icon';
  threshold: number;
  foreground: string;
  background: string;
  ratio: number;
  passed: boolean;
}

export interface SidebarContrastAuditReport {
  themes: SidebarThemeId[];
  results: ContrastAuditPairResult[];
  failures: ContrastAuditPairResult[];
  beforeFailures: ContrastAuditPairResult[];
  beforeResults: ContrastAuditPairResult[];
  passed: boolean;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const LIGHT_THEMES: Array<Exclude<SidebarThemeId, 'dark'>> = ['indigo', 'blue', 'emerald', 'slate', 'violet'];
const ALL_THEMES: SidebarThemeId[] = [...LIGHT_THEMES, 'dark'];

export function parseColor(input: string): RgbColor {
  const value = input.trim();
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1
      };
    }
  }
  const rgbaMatch = value.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgbaMatch) {
    return {
      r: Number(rgbaMatch[1]),
      g: Number(rgbaMatch[2]),
      b: Number(rgbaMatch[3]),
      a: rgbaMatch[4] === undefined ? 1 : Number(rgbaMatch[4])
    };
  }
  throw new Error(`Unsupported color format in sidebarContrastAudit: "${input}"`);
}

export function blendOver(fg: RgbColor, bg: RgbColor): RgbColor {
  const alpha = Math.max(0, Math.min(1, fg.a));
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1
  };
}

function relativeLuminance(rgb: RgbColor): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function computeContrastRatio(
  foreground: string,
  background: string,
  compositeBackdrop?: string
): number {
  const rawBgRgb = parseColor(background);
  const bgRgb =
    rawBgRgb.a < 1 && compositeBackdrop
      ? blendOver(rawBgRgb, parseColor(compositeBackdrop))
      : rawBgRgb;
  const rawFgRgb = parseColor(foreground);
  const fgRgb = rawFgRgb.a < 1 ? blendOver(rawFgRgb, bgRgb) : rawFgRgb;
  const l1 = relativeLuminance(fgRgb);
  const l2 = relativeLuminance(bgRgb);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

function extractCssBlock(css: string, selectorRegex: RegExp): string {
  const globalFlags = selectorRegex.flags.includes('g') ? selectorRegex.flags : `${selectorRegex.flags}g`;
  const globalRegex = new RegExp(selectorRegex.source, globalFlags);
  const blocks: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = globalRegex.exec(css)) !== null) {
    const openBraceIndex = css.indexOf('{', match.index);
    if (openBraceIndex === -1) continue;
    let depth = 0;
    let closed = false;
    for (let i = openBraceIndex; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') {
        depth--;
        if (depth === 0) {
          blocks.push(css.slice(openBraceIndex + 1, i));
          closed = true;
          break;
        }
      }
    }
    if (!closed) {
      throw new Error(`Unclosed CSS block for ${selectorRegex}`);
    }
  }

  if (blocks.length === 0) {
    throw new Error(`Could not locate CSS block matching ${selectorRegex}`);
  }
  return blocks.join('\n');
}

function parseCustomProperties(block: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const propRegex = /(--sb-[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = propRegex.exec(block)) !== null) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

export function loadSidebarThemeTokensFromCss(cssPath: string): Record<SidebarThemeId, Record<string, string>> {
  const css = fs.readFileSync(cssPath, 'utf8');
  const lightBaseBlock = extractCssBlock(css, /html:not\(\.dark\)\s*\{/);
  const lightBaseVars = parseCustomProperties(lightBaseBlock);

  const tokens = {} as Record<SidebarThemeId, Record<string, string>>;
  for (const accent of LIGHT_THEMES) {
    const accentBlock = extractCssBlock(css, new RegExp(`html:not\\(\\.dark\\)\\[data-mj-accent="${accent}"\\]\\s*\\{`));
    tokens[accent] = {
      ...lightBaseVars,
      ...parseCustomProperties(accentBlock)
    };
  }

  const darkBlock = extractCssBlock(css, /html\.dark\s*\{/);
  tokens.dark = parseCustomProperties(darkBlock);
  return tokens;
}

// Pre-Fase-2B token baseline derived directly from lightThemePalettes.ts + pre-edit Sidebar/StandaloneMenuItem
const BEFORE_THEME_TOKENS: Record<SidebarThemeId, Record<string, string>> = {
  indigo: {
    '--sb-ring': '#7135B5',
    '--sb-panel-bg': '#FDFBFF',
    '--sb-panel-tint': '#F7F3FE',
    '--sb-soft': '#F0EAFE',
    '--sb-soft-bg': '#F0EAFE',
    '--sb-soft-end': '#EAE1FE',
    '--sb-primary': '#7135B5',
    '--sb-text-primary': '#261442',
    '--sb-text-secondary': '#81758F',
    '--sb-label': '#81758F',
    '--sb-active-text': '#261442',
    '--sb-placeholder': '#81758F',
    '--sb-search-bg': '#FFFFFF',
    '--sb-icon-normal': '#7135B5',
    '--sb-icon-active': '#FFFFFF',
    '--sb-badge-neutral-bg': '#F0EAFE',
    '--sb-badge-neutral-text': '#7135B5',
    '--sb-badge-neutral-active-bg': '#7135B5',
    '--sb-badge-neutral-active-text': '#FFFFFF',
    '--sb-badge-warning-bg': '#FFF2D9',
    '--sb-badge-warning-text': '#B45309',
    '--sb-badge-warning-solid-bg': '#C88735',
    '--sb-badge-warning-solid-text': '#FFFFFF',
    '--sb-badge-danger-bg': '#D45B66',
    '--sb-badge-danger-text': '#FFFFFF',
    '--sb-badge-success-bg': '#E4F5EC',
    '--sb-badge-success-text': '#15803D',
    '--sb-badge-success-solid-bg': '#218A63',
    '--sb-badge-success-solid-text': '#FFFFFF',
    '--sb-tooltip-bg': '#FFFFFF',
    '--sb-tooltip-text': '#261442'
  },
  blue: {
    '--sb-ring': '#1D63D8',
    '--sb-panel-bg': '#F9FCFF',
    '--sb-panel-tint': '#EFF6FE',
    '--sb-soft': '#E4EFFD',
    '--sb-soft-bg': '#E4EFFD',
    '--sb-soft-end': '#D8E8FC',
    '--sb-primary': '#1D63D8',
    '--sb-text-primary': '#162C46',
    '--sb-text-secondary': '#5B7391',
    '--sb-label': '#5B7391',
    '--sb-active-text': '#162C46',
    '--sb-placeholder': '#5B7391',
    '--sb-search-bg': '#FFFFFF',
    '--sb-icon-normal': '#1D63D8',
    '--sb-icon-active': '#FFFFFF',
    '--sb-badge-neutral-bg': '#E4EFFD',
    '--sb-badge-neutral-text': '#1D63D8',
    '--sb-badge-neutral-active-bg': '#1D63D8',
    '--sb-badge-neutral-active-text': '#FFFFFF',
    '--sb-badge-warning-bg': '#FFF2D9',
    '--sb-badge-warning-text': '#B45309',
    '--sb-badge-warning-solid-bg': '#C88735',
    '--sb-badge-warning-solid-text': '#FFFFFF',
    '--sb-badge-danger-bg': '#D45B66',
    '--sb-badge-danger-text': '#FFFFFF',
    '--sb-badge-success-bg': '#E4F5EC',
    '--sb-badge-success-text': '#15803D',
    '--sb-badge-success-solid-bg': '#218A63',
    '--sb-badge-success-solid-text': '#FFFFFF',
    '--sb-tooltip-bg': '#FFFFFF',
    '--sb-tooltip-text': '#162C46'
  },
  emerald: {
    '--sb-ring': '#0F8B61',
    '--sb-panel-bg': '#F8FDFB',
    '--sb-panel-tint': '#ECF9F3',
    '--sb-soft': '#E2F6ED',
    '--sb-soft-bg': '#E2F6ED',
    '--sb-soft-end': '#D5F1E5',
    '--sb-primary': '#0F8B61',
    '--sb-text-primary': '#15342B',
    '--sb-text-secondary': '#4F7065',
    '--sb-label': '#4F7065',
    '--sb-active-text': '#15342B',
    '--sb-placeholder': '#4F7065',
    '--sb-search-bg': '#FFFFFF',
    '--sb-icon-normal': '#0F8B61',
    '--sb-icon-active': '#FFFFFF',
    '--sb-badge-neutral-bg': '#E2F6ED',
    '--sb-badge-neutral-text': '#0F8B61',
    '--sb-badge-neutral-active-bg': '#0F8B61',
    '--sb-badge-neutral-active-text': '#FFFFFF',
    '--sb-badge-warning-bg': '#FFF2D9',
    '--sb-badge-warning-text': '#B45309',
    '--sb-badge-warning-solid-bg': '#C88735',
    '--sb-badge-warning-solid-text': '#FFFFFF',
    '--sb-badge-danger-bg': '#D45B66',
    '--sb-badge-danger-text': '#FFFFFF',
    '--sb-badge-success-bg': '#E4F5EC',
    '--sb-badge-success-text': '#15803D',
    '--sb-badge-success-solid-bg': '#218A63',
    '--sb-badge-success-solid-text': '#FFFFFF',
    '--sb-tooltip-bg': '#FFFFFF',
    '--sb-tooltip-text': '#15342B'
  },
  slate: {
    '--sb-ring': '#475970',
    '--sb-panel-bg': '#FAFBFC',
    '--sb-panel-tint': '#F1F4F8',
    '--sb-soft': '#E8EDF4',
    '--sb-soft-bg': '#E8EDF4',
    '--sb-soft-end': '#DCE3ED',
    '--sb-primary': '#475970',
    '--sb-text-primary': '#1A2330',
    '--sb-text-secondary': '#536175',
    '--sb-label': '#536175',
    '--sb-active-text': '#1A2330',
    '--sb-placeholder': '#536175',
    '--sb-search-bg': '#FFFFFF',
    '--sb-icon-normal': '#475970',
    '--sb-icon-active': '#FFFFFF',
    '--sb-badge-neutral-bg': '#E8EDF4',
    '--sb-badge-neutral-text': '#475970',
    '--sb-badge-neutral-active-bg': '#475970',
    '--sb-badge-neutral-active-text': '#FFFFFF',
    '--sb-badge-warning-bg': '#FFF2D9',
    '--sb-badge-warning-text': '#B45309',
    '--sb-badge-warning-solid-bg': '#C88735',
    '--sb-badge-warning-solid-text': '#FFFFFF',
    '--sb-badge-danger-bg': '#D45B66',
    '--sb-badge-danger-text': '#FFFFFF',
    '--sb-badge-success-bg': '#E4F5EC',
    '--sb-badge-success-text': '#15803D',
    '--sb-badge-success-solid-bg': '#218A63',
    '--sb-badge-success-solid-text': '#FFFFFF',
    '--sb-tooltip-bg': '#FFFFFF',
    '--sb-tooltip-text': '#1A2330'
  },
  violet: {
    '--sb-ring': '#7C3AED',
    '--sb-panel-bg': '#FCFAFF',
    '--sb-panel-tint': '#F4EEFE',
    '--sb-soft': '#EFE7FF',
    '--sb-soft-bg': '#EFE7FF',
    '--sb-soft-end': '#E6DAFE',
    '--sb-primary': '#7C3AED',
    '--sb-text-primary': '#271A45',
    '--sb-text-secondary': '#6B598E',
    '--sb-label': '#6B598E',
    '--sb-active-text': '#271A45',
    '--sb-placeholder': '#6B598E',
    '--sb-search-bg': '#FFFFFF',
    '--sb-icon-normal': '#7C3AED',
    '--sb-icon-active': '#FFFFFF',
    '--sb-badge-neutral-bg': '#EFE7FF',
    '--sb-badge-neutral-text': '#7C3AED',
    '--sb-badge-neutral-active-bg': '#7C3AED',
    '--sb-badge-neutral-active-text': '#FFFFFF',
    '--sb-badge-warning-bg': '#FFF2D9',
    '--sb-badge-warning-text': '#B45309',
    '--sb-badge-warning-solid-bg': '#C88735',
    '--sb-badge-warning-solid-text': '#FFFFFF',
    '--sb-badge-danger-bg': '#D45B66',
    '--sb-badge-danger-text': '#FFFFFF',
    '--sb-badge-success-bg': '#E4F5EC',
    '--sb-badge-success-text': '#15803D',
    '--sb-badge-success-solid-bg': '#218A63',
    '--sb-badge-success-solid-text': '#FFFFFF',
    '--sb-tooltip-bg': '#FFFFFF',
    '--sb-tooltip-text': '#271A45'
  },
  dark: {
    '--sb-ring': '#C4B5FD',
    '--sb-panel-bg': '#312154',
    '--sb-panel-tint': '#22123F',
    '--sb-soft': '#35105E',
    '--sb-soft-bg': '#35105E',
    '--sb-soft-end': '#2D1754',
    '--sb-primary': '#B99AFF',
    '--sb-text-primary': '#CEC0E8',
    '--sb-text-secondary': '#8B8495',
    '--sb-label': '#8B8495',
    '--sb-active-text': '#FFFFFF',
    '--sb-placeholder': '#8B8495',
    '--sb-search-bg': '#22123F',
    '--sb-icon-normal': '#B99AFF',
    '--sb-icon-active': '#FFFFFF',
    '--sb-badge-neutral-bg': '#35105E',
    '--sb-badge-neutral-text': '#D8B4FE',
    '--sb-badge-neutral-active-bg': '#6D28D9',
    '--sb-badge-neutral-active-text': '#FFFFFF',
    '--sb-badge-warning-bg': '#543540',
    '--sb-badge-warning-text': '#FDE68A',
    '--sb-badge-warning-solid-bg': '#D97706',
    '--sb-badge-warning-solid-text': '#FFFFFF',
    '--sb-badge-danger-bg': '#DC4C5A',
    '--sb-badge-danger-text': '#FFFFFF',
    '--sb-badge-success-bg': '#204053',
    '--sb-badge-success-text': '#A7F3D0',
    '--sb-badge-success-solid-bg': '#16A36A',
    '--sb-badge-success-solid-text': '#FFFFFF',
    '--sb-tooltip-bg': '#1A1034',
    '--sb-tooltip-text': '#FFFFFF'
  }
};

function evaluateThemePairs(
  theme: SidebarThemeId,
  vars: Record<string, string>,
  options: { isBaseline?: boolean } = {}
): ContrastAuditPairResult[] {
  const specs: Array<{
    pairId: string;
    label: string;
    category: 'text' | 'ui_icon';
    threshold: number;
    fgKey: string;
    bgKey: string;
    compositeBgKey?: string;
    optionalInBaseline?: boolean;
  }> = [
    {
      pairId: 'text_primary_on_panel',
      label: 'Teks utama vs bg panel',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-primary',
      bgKey: '--sb-panel-bg'
    },
    {
      pairId: 'text_primary_on_soft',
      label: 'Teks utama vs bg soft',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-primary',
      bgKey: '--sb-soft-bg'
    },
    {
      pairId: 'text_secondary_on_panel',
      label: 'Teks sekunder vs bg panel',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-secondary',
      bgKey: '--sb-panel-bg'
    },
    {
      pairId: 'text_secondary_on_soft',
      label: 'Teks sekunder vs bg soft',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-secondary',
      bgKey: '--sb-soft-bg'
    },
    {
      pairId: 'label_on_panel',
      label: 'Label section vs bg panel',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-label',
      bgKey: '--sb-panel-bg'
    },
    {
      pairId: 'label_on_soft',
      label: 'Label accordion vs bg soft',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-label',
      bgKey: '--sb-soft-bg'
    },
    {
      pairId: 'active_text_on_soft',
      label: 'Teks aktif vs bg aktif (soft)',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-active-text',
      bgKey: '--sb-soft-bg'
    },
    {
      pairId: 'active_text_on_soft_end',
      label: 'Teks aktif vs bg aktif (soft-end)',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-active-text',
      bgKey: '--sb-soft-end'
    },
    {
      pairId: 'primary_on_soft_end',
      label: 'Aksen teks aktif vs bg soft-end',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-primary',
      bgKey: '--sb-soft-end'
    },
    {
      pairId: 'placeholder_on_search',
      label: 'Placeholder search vs input bg',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-placeholder',
      bgKey: '--sb-search-bg'
    },
    {
      pairId: 'tooltip_text_on_bg',
      label: 'Teks tooltip vs latar tooltip',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-tooltip-text',
      bgKey: '--sb-tooltip-bg'
    },
    {
      pairId: 'role_card_text_on_bg',
      label: 'Kartu peran judul vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-primary',
      bgKey: '--sb-role-card-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'role_card_subtext_on_bg',
      label: 'Kartu peran subjudul vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-secondary',
      bgKey: '--sb-role-card-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'popover_text_on_bg',
      label: 'Popover menu teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-popover-text',
      bgKey: '--sb-popover-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'popover_item_on_hover',
      label: 'Popover menu teks vs hover',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-popover-text',
      bgKey: '--sb-popover-item-hover',
      optionalInBaseline: true
    },
    {
      pairId: 'popover_icon_on_bg',
      label: 'Popover menu ikon vs latar',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-primary',
      bgKey: '--sb-popover-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'logout_text_on_bg',
      label: 'Tombol Keluar teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-logout-text',
      bgKey: '--sb-logout-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'logout_hover_text_on_bg',
      label: 'Tombol Keluar hover teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-logout-hover-text',
      bgKey: '--sb-logout-hover-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'icon_normal_on_panel',
      label: 'Ikon normal (--sb-text-secondary vs --sb-panel-bg)',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-text-secondary',
      bgKey: '--sb-panel-bg'
    },
    {
      pairId: 'icon_normal_on_soft',
      label: 'Ikon normal (--sb-text-secondary vs --sb-soft)',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-text-secondary',
      bgKey: '--sb-soft'
    },
    {
      pairId: 'icon_active_on_soft',
      label: 'Ikon aktif (--sb-primary vs --sb-soft)',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-primary',
      bgKey: '--sb-soft'
    },
    {
      pairId: 'badge_neutral_idle',
      label: 'Badge netral teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-badge-neutral-text',
      bgKey: '--sb-badge-neutral-bg'
    },
    {
      pairId: 'badge_neutral_active',
      label: 'Badge netral aktif teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-badge-neutral-active-text',
      bgKey: '--sb-badge-neutral-active-bg'
    },
    {
      pairId: 'badge_warning_idle',
      label: 'Badge peringatan teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-badge-warning-text',
      bgKey: '--sb-badge-warning-bg'
    },
    {
      pairId: 'badge_warning_solid',
      label: 'Badge peringatan mini teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-badge-warning-solid-text',
      bgKey: '--sb-badge-warning-solid-bg'
    },
    {
      pairId: 'badge_danger',
      label: 'Badge bahaya teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-badge-danger-text',
      bgKey: '--sb-badge-danger-bg'
    },
    {
      pairId: 'focus_ring_on_panel',
      label: 'Ring fokus vs panel',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-ring',
      bgKey: '--sb-panel-bg'
    },
    {
      pairId: 'focus_ring_on_soft',
      label: 'Ring fokus vs bg soft',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-ring',
      bgKey: '--sb-soft-bg'
    },
    {
      pairId: 'mini_control_icon_on_bg',
      label: 'Ikon kontrol collapse/expand vs bg kontrol',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-primary',
      bgKey: '--sb-control-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'drawer_close_icon_on_bg',
      label: 'Ikon tutup drawer vs bg kontrol',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-control-muted-text',
      bgKey: '--sb-control-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'control_hover_text_on_hover_bg',
      label: 'Ikon kontrol hover vs hover bg kontrol',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-control-hover-text',
      bgKey: '--sb-control-hover-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'search_icon_on_bg',
      label: 'Ikon pencarian vs permukaan search',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-search-icon',
      bgKey: '--sb-search-surface',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'search_input_text_on_bg',
      label: 'Teks input pencarian vs permukaan search',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-search-text',
      bgKey: '--sb-search-surface',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'search_focus_text_on_bg',
      label: 'Teks input pencarian vs bg search fokus',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-search-text',
      bgKey: '--sb-search-focus-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'search_clear_hover_on_soft',
      label: 'Tombol clear search hover vs soft',
      category: 'ui_icon',
      threshold: 3.0,
      fgKey: '--sb-search-clear-hover-text',
      bgKey: '--sb-soft',
      optionalInBaseline: true
    },
    {
      pairId: 'kbd_text_on_bg',
      label: 'Hint shortcut keyboard vs bg kbd',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-kbd-text',
      bgKey: '--sb-kbd-bg',
      compositeBgKey: '--sb-search-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'label_accent_on_panel',
      label: 'Label subbagian aksen vs bg panel',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-label-accent',
      bgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'search_count_on_panel',
      label: 'Teks jumlah hasil search vs bg panel',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-search-count-text',
      bgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'search_group_on_panel',
      label: 'Header grup hasil search vs bg panel',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-search-group-text',
      bgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'search_error_on_panel',
      label: 'Pesan error search WO vs bg panel',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-badge-warning-text',
      bgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'wo_title_on_card',
      label: 'ID Work Order search vs kartu WO',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-wo-title',
      bgKey: '--sb-wo-card-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'wo_customer_on_card',
      label: 'Nama pelanggan WO vs kartu WO',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-primary',
      bgKey: '--sb-wo-card-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'wo_meta_on_card',
      label: 'Meta ID/kontraktor WO vs kartu WO',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-secondary',
      bgKey: '--sb-wo-card-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'wo_status_on_card',
      label: 'Status WO vs kartu WO',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-wo-status-text',
      bgKey: '--sb-wo-card-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'wo_card_hover_title',
      label: 'ID Work Order search vs hover kartu WO',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-wo-title',
      bgKey: '--sb-wo-card-hover-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'badge_neutral_solid',
      label: 'Badge netral mini teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-badge-neutral-solid-text',
      bgKey: '--sb-badge-neutral-solid-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'tooltip_badge',
      label: 'Badge tooltip teks vs latar',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-tooltip-badge-text',
      bgKey: '--sb-tooltip-badge-bg',
      optionalInBaseline: true
    },
    {
      pairId: 'drawer_text_on_bg',
      label: 'Teks utama vs permukaan drawer',
      category: 'text',
      threshold: 4.5,
      fgKey: '--sb-text-primary',
      bgKey: '--sb-drawer-bg',
      compositeBgKey: '--sb-panel-bg',
      optionalInBaseline: true
    }
  ];

  const results: ContrastAuditPairResult[] = [];
  for (const spec of specs) {
    const foreground = vars[spec.fgKey];
    const background = vars[spec.bgKey];
    if (!foreground || !background) {
      if (options.isBaseline && spec.optionalInBaseline) {
        continue;
      }
      throw new Error(`Missing token ${spec.fgKey} or ${spec.bgKey} for theme "${theme}"`);
    }
    const compositeBackdrop = spec.compositeBgKey
      ? vars[spec.compositeBgKey] || vars['--sb-panel-bg']
      : vars['--sb-panel-bg'];
    const ratio = computeContrastRatio(foreground, background, compositeBackdrop);
    results.push({
      theme,
      pairId: spec.pairId,
      label: spec.label,
      category: spec.category,
      threshold: spec.threshold,
      foreground,
      background,
      ratio,
      passed: ratio >= spec.threshold
    });
  }
  return results;
}

export function runSidebarContrastAudit(cssPath?: string): SidebarContrastAuditReport {
  const resolvedCssPath = cssPath || path.resolve(process.cwd(), 'src/index.css');
  const currentTokens = loadSidebarThemeTokensFromCss(resolvedCssPath);

  const results: ContrastAuditPairResult[] = [];
  const beforeResults: ContrastAuditPairResult[] = [];

  for (const theme of ALL_THEMES) {
    results.push(...evaluateThemePairs(theme, currentTokens[theme]));
    beforeResults.push(...evaluateThemePairs(theme, BEFORE_THEME_TOKENS[theme], { isBaseline: true }));
  }

  const failures = results.filter(r => !r.passed);

  return {
    themes: ALL_THEMES,
    results,
    failures,
    beforeFailures: beforeResults.filter(r => !r.passed),
    beforeResults,
    passed: failures.length === 0
  };
}

function printCliReport(report: SidebarContrastAuditReport): void {
  const beforeMap = new Map<string, ContrastAuditPairResult>();
  for (const item of report.beforeResults) {
    beforeMap.set(`${item.theme}:${item.pairId}`, item);
  }

  console.log('=== MORAJAWS SIDEBAR WCAG AA CONTRAST AUDIT ===');
  console.log(`Themes audited: ${report.themes.join(', ')}`);
  console.log(`Pre-fix failing pairs: ${report.beforeFailures.length}`);
  console.log(`Post-fix failing pairs: ${report.failures.length}`);
  console.log('');
  console.log('| Tema | Pasangan | Kategori | Ambang | Sebelum | Sesudah | Status |');
  console.log('|---|---|---|---:|---:|---:|---|');
  for (const after of report.results) {
    const before = beforeMap.get(`${after.theme}:${after.pairId}`);
    const beforeStr = before ? `${before.ratio.toFixed(2)}:1` : '-';
    const afterStr = `${after.ratio.toFixed(2)}:1`;
    const status = after.passed ? 'PASS' : 'FAIL';
    console.log(
      `| ${after.theme} | ${after.label} | ${after.category} | ${after.threshold.toFixed(1)}:1 | ${beforeStr} | ${afterStr} | ${status} |`
    );
  }

  if (!report.passed) {
    console.error('\nContrast audit FAILED:');
    for (const f of report.failures) {
      console.error(JSON.stringify(f));
    }
  }
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const report = runSidebarContrastAudit();
  printCliReport(report);
  if (!report.passed) {
    process.exit(1);
  }
}
