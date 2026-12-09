export type LightThemeAccentId = 'indigo' | 'blue' | 'emerald' | 'slate' | 'violet';

export interface LightThemePaletteDefinition {
  id: LightThemeAccentId;
  label: string;
  shortLabel: string;
  description: string;
  swatches: {
    canvas: string;
    surface: string;
    primary: string;
    primaryHover: string;
    primaryDeep: string;
    primarySoft: string;
    primarySofter: string;
    secondary: string;
    secondarySoft: string;
    border: string;
    borderStrong: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    sidebarPrimary: string;
    sidebarDeep: string;
    sidebarSoft: string;
    sidebarBorder: string;
    sidebarBg: string;
  };
}

export const LIGHT_THEME_ACCENT_IDS: readonly LightThemeAccentId[] = [
  'indigo',
  'blue',
  'emerald',
  'slate',
  'violet'
] as const;

export const DEFAULT_LIGHT_THEME_ACCENT: LightThemeAccentId = 'indigo';

export const LIGHT_THEME_PALETTES: Record<LightThemeAccentId, LightThemePaletteDefinition> = {
  indigo: {
    id: 'indigo',
    label: 'MoraJaws Purple & Lilac (Default)',
    shortLabel: 'Purple Lilac',
    description: 'Identitas utama Dark Purple Gloss & Lilac lembut dengan permukaan pearl glass.',
    swatches: {
      canvas: '#FDF7FF',
      surface: '#FFFFFF',
      primary: '#7135B5',
      primaryHover: '#8246C7',
      primaryDeep: '#35105E',
      primarySoft: '#EEDBFF',
      primarySofter: '#F8F1FF',
      secondary: '#A380FE',
      secondarySoft: '#F3EAFF',
      border: '#E8DDFF',
      borderStrong: '#D4C2F8',
      textPrimary: '#1F1638',
      textSecondary: '#4B4452',
      textMuted: '#7D7484',
      sidebarPrimary: '#7135B5',
      sidebarDeep: '#261442',
      sidebarSoft: '#F0EAFE',
      sidebarBorder: '#E8DDF7',
      sidebarBg: '#FDFBFF'
    }
  },
  blue: {
    id: 'blue',
    label: 'Deep Ocean Blue',
    shortLabel: 'Ocean Blue',
    description: 'Biru laut presisi dengan aksen sky glass dan kontras navy bersih.',
    swatches: {
      canvas: '#F2F7FC',
      surface: '#FFFFFF',
      primary: '#1D63D8',
      primaryHover: '#2B72E8',
      primaryDeep: '#164AA6',
      primarySoft: '#E2EEFF',
      primarySofter: '#EFF6FF',
      secondary: '#0EA5E9',
      secondarySoft: '#DCF2FE',
      border: '#D3E3F5',
      borderStrong: '#BDD4EE',
      textPrimary: '#162C46',
      textSecondary: '#435B78',
      textMuted: '#7890AB',
      sidebarPrimary: '#1D63D8',
      sidebarDeep: '#153363',
      sidebarSoft: '#E4EFFD',
      sidebarBorder: '#CFE0F7',
      sidebarBg: '#F9FCFF'
    }
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Field Operations',
    shortLabel: 'Emerald Ops',
    description: 'Hijau emerald operasional dengan sentuhan mint dan slate hutan.',
    swatches: {
      canvas: '#F2FAF6',
      surface: '#FFFFFF',
      primary: '#0F8B61',
      primaryHover: '#15A070',
      primaryDeep: '#0B6B4A',
      primarySoft: '#DFF6EC',
      primarySofter: '#ECFBF4',
      secondary: '#14B8A6',
      secondarySoft: '#DDF7F3',
      border: '#CEE8DC',
      borderStrong: '#B6DAC9',
      textPrimary: '#15342B',
      textSecondary: '#3E6156',
      textMuted: '#709186',
      sidebarPrimary: '#0F8B61',
      sidebarDeep: '#0E3B2C',
      sidebarSoft: '#E2F6ED',
      sidebarBorder: '#CAE7D9',
      sidebarBg: '#F8FDFB'
    }
  },
  slate: {
    id: 'slate',
    label: 'Monochrome Slate Enterprise',
    shortLabel: 'Slate Enterprise',
    description: 'Abu-abu graphite netral dengan keterbacaan tabel enterprise tinggi.',
    swatches: {
      canvas: '#F4F6F9',
      surface: '#FFFFFF',
      primary: '#3D4E63',
      primaryHover: '#4B5E75',
      primaryDeep: '#293748',
      primarySoft: '#E6ECF3',
      primarySofter: '#F1F5F9',
      secondary: '#64748B',
      secondarySoft: '#E2E8F0',
      border: '#D4DCE6',
      borderStrong: '#BCC7D6',
      textPrimary: '#1A2330',
      textSecondary: '#4B586B',
      textMuted: '#7C889B',
      sidebarPrimary: '#3D4E63',
      sidebarDeep: '#1F2937',
      sidebarSoft: '#E8EDF4',
      sidebarBorder: '#D5DCE6',
      sidebarBg: '#FAFBFC'
    }
  },
  violet: {
    id: 'violet',
    label: 'Electric Violet',
    shortLabel: 'Electric Violet',
    description: 'Violet elektrik cerah dengan nuansa amethyst & lavender mutiara.',
    swatches: {
      canvas: '#F7F4FE',
      surface: '#FFFFFF',
      primary: '#7C3AED',
      primaryHover: '#8B5CF6',
      primaryDeep: '#5B21B6',
      primarySoft: '#EFE7FF',
      primarySofter: '#F6F1FF',
      secondary: '#C084FC',
      secondarySoft: '#F3E8FF',
      border: '#DFD3F6',
      borderStrong: '#CCBBEB',
      textPrimary: '#271A45',
      textSecondary: '#584878',
      textMuted: '#8A7BA8',
      sidebarPrimary: '#7C3AED',
      sidebarDeep: '#2E1659',
      sidebarSoft: '#EFE7FF',
      sidebarBorder: '#DFD3F6',
      sidebarBg: '#FCFAFF'
    }
  }
};

export const LIGHT_THEME_PALETTE_LIST: LightThemePaletteDefinition[] =
  LIGHT_THEME_ACCENT_IDS.map((id) => LIGHT_THEME_PALETTES[id]);

export function normalizeLightThemeAccent(value?: unknown): LightThemeAccentId {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase() as LightThemeAccentId;
    if (LIGHT_THEME_ACCENT_IDS.includes(normalized)) {
      return normalized;
    }
  }
  return DEFAULT_LIGHT_THEME_ACCENT;
}

export function resolveEffectiveDarkMode(
  themeMode?: 'light' | 'dark' | 'system' | string | null,
  prefersDarkOverride?: boolean
): boolean {
  if (themeMode === 'dark') return true;
  if (themeMode === 'system') {
    if (typeof prefersDarkOverride === 'boolean') return prefersDarkOverride;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }
  return false;
}

export function applyLightThemeToDocument(
  themeMode: 'light' | 'dark' | 'system' | string | null | undefined,
  accentInput: unknown,
  root?: HTMLElement | null,
  prefersDarkOverride?: boolean
): { isDark: boolean; accent: LightThemeAccentId } {
  const accent = normalizeLightThemeAccent(accentInput);
  const isDark = resolveEffectiveDarkMode(themeMode, prefersDarkOverride);
  const target =
    root ?? (typeof document !== 'undefined' ? document.documentElement : null);

  if (target) {
    target.dataset.mjThemeMode = isDark ? 'dark' : 'light';
    if (isDark) {
      target.classList.add('dark');
      target.removeAttribute('data-mj-accent');
      target.style.colorScheme = 'dark';
    } else {
      target.classList.remove('dark');
      target.setAttribute('data-mj-accent', accent);
      target.style.colorScheme = 'light';
    }
  }

  return { isDark, accent };
}
