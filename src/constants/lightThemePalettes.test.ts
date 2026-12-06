import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LIGHT_THEME_ACCENT,
  LIGHT_THEME_ACCENT_IDS,
  LIGHT_THEME_PALETTES,
  LIGHT_THEME_PALETTE_LIST,
  applyLightThemeToDocument,
  normalizeLightThemeAccent,
  resolveEffectiveDarkMode
} from './lightThemePalettes.ts';

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function createMockRootElement() {
  const classes = new Set<string>();
  const attributes = new Map<string, string>();
  return {
    dataset: {} as Record<string, string>,
    style: { colorScheme: '' },
    classList: {
      add(cls: string) {
        classes.add(cls);
      },
      remove(cls: string) {
        classes.delete(cls);
      },
      contains(cls: string) {
        return classes.has(cls);
      }
    },
    setAttribute(name: string, val: string) {
      attributes.set(name, String(val));
    },
    removeAttribute(name: string) {
      attributes.delete(name);
    },
    getAttribute(name: string) {
      return attributes.get(name) ?? null;
    }
  };
}

test('LIGHT_THEME_PALETTES defines all 5 required Light Mode palettes with valid hex swatches', () => {
  assert.deepEqual([...LIGHT_THEME_ACCENT_IDS], ['indigo', 'blue', 'emerald', 'slate', 'violet']);
  assert.equal(LIGHT_THEME_PALETTE_LIST.length, 5);
  assert.equal(DEFAULT_LIGHT_THEME_ACCENT, 'indigo');

  const distinctPrimaries = new Set<string>();
  for (const id of LIGHT_THEME_ACCENT_IDS) {
    const def = LIGHT_THEME_PALETTES[id];
    assert.ok(def, `Missing palette definition for ${id}`);
    assert.equal(def.id, id);
    assert.ok(def.label.length > 0);
    assert.ok(def.shortLabel.length > 0);
    assert.ok(def.description.length > 0);
    distinctPrimaries.add(def.swatches.primary.toUpperCase());

    for (const [key, val] of Object.entries(def.swatches)) {
      assert.match(val, HEX_COLOR_RE, `Invalid hex swatch for ${id}.${key}: ${val}`);
    }
  }
  assert.equal(distinctPrimaries.size, 5, 'Each Light Mode theme should have a distinct primary color');
});

test('normalizeLightThemeAccent normalizes casing/whitespace and falls back to indigo', () => {
  assert.equal(normalizeLightThemeAccent('indigo'), 'indigo');
  assert.equal(normalizeLightThemeAccent('  BLUE '), 'blue');
  assert.equal(normalizeLightThemeAccent('Emerald'), 'emerald');
  assert.equal(normalizeLightThemeAccent('slate'), 'slate');
  assert.equal(normalizeLightThemeAccent('VIOLET'), 'violet');
  assert.equal(normalizeLightThemeAccent('unknown-theme'), 'indigo');
  assert.equal(normalizeLightThemeAccent(null), 'indigo');
  assert.equal(normalizeLightThemeAccent(undefined), 'indigo');
});

test('resolveEffectiveDarkMode handles light, dark, and system modes accurately', () => {
  assert.equal(resolveEffectiveDarkMode('light', true), false);
  assert.equal(resolveEffectiveDarkMode('light', false), false);
  assert.equal(resolveEffectiveDarkMode('dark', false), true);
  assert.equal(resolveEffectiveDarkMode('dark', true), true);
  assert.equal(resolveEffectiveDarkMode('system', true), true);
  assert.equal(resolveEffectiveDarkMode('system', false), false);
});

test('applyLightThemeToDocument isolates data-mj-accent strictly to Light Mode and protects Night Mode', () => {
  const mockRoot = createMockRootElement();

  // Light Mode -> Blue
  const lightRes = applyLightThemeToDocument('light', 'blue', mockRoot as unknown as HTMLElement);
  assert.deepEqual(lightRes, { isDark: false, accent: 'blue' });
  assert.equal(mockRoot.classList.contains('dark'), false);
  assert.equal(mockRoot.getAttribute('data-mj-accent'), 'blue');
  assert.equal(mockRoot.dataset.mjThemeMode, 'light');
  assert.equal(mockRoot.style.colorScheme, 'light');

  // Switch preview live -> Emerald
  const emeraldRes = applyLightThemeToDocument('light', 'emerald', mockRoot as unknown as HTMLElement);
  assert.deepEqual(emeraldRes, { isDark: false, accent: 'emerald' });
  assert.equal(mockRoot.getAttribute('data-mj-accent'), 'emerald');

  // Switch to Dark Mode -> removes data-mj-accent and sets .dark
  const darkRes = applyLightThemeToDocument('dark', 'emerald', mockRoot as unknown as HTMLElement);
  assert.deepEqual(darkRes, { isDark: true, accent: 'emerald' });
  assert.equal(mockRoot.classList.contains('dark'), true);
  assert.equal(mockRoot.getAttribute('data-mj-accent'), null);
  assert.equal(mockRoot.dataset.mjThemeMode, 'dark');
  assert.equal(mockRoot.style.colorScheme, 'dark');

  // Return to Light Mode -> restores accent
  const backToLight = applyLightThemeToDocument('system', 'violet', mockRoot as unknown as HTMLElement, false);
  assert.deepEqual(backToLight, { isDark: false, accent: 'violet' });
  assert.equal(mockRoot.classList.contains('dark'), false);
  assert.equal(mockRoot.getAttribute('data-mj-accent'), 'violet');
});

test('src/index.css scopes all 5 data-mj-accent themes under html:not(.dark) and keeps Night Mode protected', () => {
  const cssPath = path.resolve(process.cwd(), 'src/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  for (const id of LIGHT_THEME_ACCENT_IDS) {
    const selector = `html:not(.dark)[data-mj-accent="${id}"]`;
    assert.ok(css.includes(selector), `Expected scoped selector ${selector} in src/index.css`);
  }

  assert.equal(
    /html\.dark[^\n]*data-mj-accent/.test(css),
    false,
    'Night Mode selector html.dark must never be coupled to data-mj-accent'
  );
  assert.ok(css.includes('html.dark .glass-panel'), 'Protected Night Mode .glass-panel rule must remain intact');
});

test('index.html pre-mount script and SystemSettings live preview wiring exist', () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('dispatch_system_ui_config_v4'));
  assert.ok(indexHtml.includes('data-mj-accent'));

  const settingsTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/settings/SystemSettings.tsx'),
    'utf8'
  );
  assert.ok(settingsTsx.includes('mj-brand-accent-select'));
  assert.ok(settingsTsx.includes('setPreviewPrimaryColor'));
  assert.ok(settingsTsx.includes('LIGHT_THEME_PALETTE_LIST'));
});
