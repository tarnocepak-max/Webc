import {
  LightThemeAccentId,
  normalizeLightThemeAccent
} from '../../../constants/lightThemePalettes';

export type SpaceSceneMode = 'hero' | 'mini' | 'micro';

export interface SpaceThemeState {
  isDark: boolean;
  accent: LightThemeAccentId;
}

export interface SpaceEngineSettings {
  speed: number;
  intensity: number;
  reducedMotion: boolean;
}

export interface RocketState {
  x: number;
  y: number;
  scale: number;
  angle: number;
  alpha: number;
  p: number;
  full: number;
  roll: number;
}

export const SPACE_FLIGHT_DURATION = 3.8; // Phase 1 + 2 duration (seconds)
export const SPACE_HEADING = 0.66; // ~38 deg from vertical

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const isBrowser = () => typeof window !== 'undefined' && typeof document !== 'undefined';

function prefersReducedMotion(): boolean {
  if (!isBrowser() || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const spaceSettings: SpaceEngineSettings = {
  speed: prefersReducedMotion() ? 0.5 : 1,
  intensity: prefersReducedMotion() ? 0.45 : 1,
  reducedMotion: prefersReducedMotion()
};

export function setSpaceSpeed(speed: number): void {
  const safe = clamp(Number.isFinite(speed) ? speed : 1, 0.25, 2.5);
  spaceSettings.speed = safe;
  if (isBrowser()) {
    document.documentElement.style.setProperty('--mj-spd', String(safe));
  }
}

export function setSpaceIntensity(intensity: number): void {
  spaceSettings.intensity = clamp(Number.isFinite(intensity) ? intensity : 1, 0.2, 1.8);
}

/**
 * Reads the active MoraJaws Light / Dark mode and Light accent directly from `<html>`.
 */
export function getDocumentSpaceTheme(): SpaceThemeState {
  if (!isBrowser()) {
    return { isDark: true, accent: 'indigo' };
  }
  const root = document.documentElement;
  const isDark =
    root.classList.contains('dark') ||
    root.dataset.mjThemeMode === 'dark';
  const accent = normalizeLightThemeAccent(root.dataset.mjAccent);
  return { isDark, accent };
}

/**
 * Subscribes to live theme mode / accent mutations on `<html>` (and system color-scheme changes).
 */
export function subscribeSpaceTheme(onChange: (theme: SpaceThemeState) => void): () => void {
  if (!isBrowser()) return () => {};
  let prev = getDocumentSpaceTheme();
  const notifyIfChanged = () => {
    const next = getDocumentSpaceTheme();
    if (next.isDark !== prev.isDark || next.accent !== prev.accent) {
      prev = next;
      onChange(next);
    }
  };

  const observer = new MutationObserver(notifyIfChanged);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-mj-theme-mode', 'data-mj-accent']
  });

  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  media?.addEventListener?.('change', notifyIfChanged);

  return () => {
    observer.disconnect();
    media?.removeEventListener?.('change', notifyIfChanged);
  };
}

export interface SpacePaletteSpec {
  isDark: boolean;
  composite: GlobalCompositeOperation;
  bgStops: [string, string, string];
  nebulae: Array<{ x: number; y: number; rFactor: number; rgb: string; alpha: number }>;
  waves: Array<{ flipX: boolean; flipY: boolean; rgb: string; glowAlpha: number; strokeAlpha: number }>;
  glowRgb: {
    white: string;
    cyan: string;
    blue: string;
    violet: string;
    lilac: string;
    magenta: string;
    amber: string;
    coreWhite: string;
  };
  sparkColors: [string, string];
  orbitColors: [string, string, string];
  orbitTrackAlpha: number;
  orbitCometAlphaMul: number;
  shootingHeadRgb: string;
  shootingMidRgb: string;
  shootingTailRgb: string;
  rocketAuraAlpha: number;
  flame: {
    outer: Array<[number, string]>;
    mid: Array<[number, string]>;
    core: Array<[number, string]>;
  };
}

const LIGHT_BG_VARIANTS: Record<LightThemeAccentId, [string, string, string]> = {
  indigo: ['#FDF7FF', '#F3EAFF', '#E8DBFF'],
  blue: ['#F0F6FF', '#E3EEFF', '#EDE8FF'],
  emerald: ['#F1FBF7', '#E3F4FB', '#EDE9FE'],
  slate: ['#F3F5FA', '#E9E6F8', '#E2ECFA'],
  violet: ['#F7F1FF', '#EAE0FF', '#E3ECFF']
};

export function getSpacePalette(theme: SpaceThemeState): SpacePaletteSpec {
  if (theme.isDark) {
    return {
      isDark: true,
      composite: 'lighter',
      bgStops: ['#09031C', '#1B0A47', '#10062F'],
      nebulae: [
        { x: 0.92, y: 0.06, rFactor: 0.48, rgb: '147,51,234', alpha: 0.34 },
        { x: 0.05, y: 0.95, rFactor: 0.5, rgb: '113,53,181', alpha: 0.32 },
        { x: 0.5, y: 0.42, rFactor: 0.36, rgb: '91,33,182', alpha: 0.25 },
        { x: 0.08, y: 0.08, rFactor: 0.28, rgb: '163,128,254', alpha: 0.16 }
      ],
      waves: [
        { flipX: false, flipY: true, rgb: '163,128,254', glowAlpha: 0.12, strokeAlpha: 0.2 },
        { flipX: true, flipY: false, rgb: '168,85,247', glowAlpha: 0.12, strokeAlpha: 0.2 }
      ],
      glowRgb: {
        white: '255,255,255',
        cyan: '163,128,254',
        blue: '139,92,246',
        violet: '168,85,247',
        lilac: '218,185,255',
        magenta: '192,132,252',
        amber: '251,146,120',
        coreWhite: '255,255,255'
      },
      sparkColors: ['163,128,254', '218,185,255'],
      orbitColors: ['168,85,247', '163,128,254', '218,185,255'],
      orbitTrackAlpha: 0.2,
      orbitCometAlphaMul: 1,
      shootingHeadRgb: '255,255,255',
      shootingMidRgb: '218,185,255',
      shootingTailRgb: '163,128,254',
      rocketAuraAlpha: 0.32,
      flame: {
        outer: [
          [0, 'rgba(192,132,252,.95)'],
          [0.45, 'rgba(163,128,254,.62)'],
          [1, 'rgba(113,53,181,0)']
        ],
        mid: [
          [0, 'rgba(233,213,255,1)'],
          [0.5, 'rgba(168,85,247,.72)'],
          [1, 'rgba(113,53,181,0)']
        ],
        core: [
          [0, 'rgba(255,255,255,1)'],
          [0.6, 'rgba(245,238,255,.85)'],
          [1, 'rgba(218,185,255,0)']
        ]
      }
    };
  }

  // Soft Lilac -> Lavender -> Deep Amethyst atmospheric space palette
  // Uses crisp jewel pigments + source-over compositing so stars, dust, bokeh,
  // 3 orbits, and the MoraJaws rocket stay high-contrast without washing out.
  const bgStops = LIGHT_BG_VARIANTS[theme.accent] || LIGHT_BG_VARIANTS.indigo;
  return {
    isDark: false,
    composite: 'source-over',
    bgStops,
    nebulae: [
      { x: 0.92, y: 0.06, rFactor: 0.48, rgb: '139,92,246', alpha: 0.16 },
      { x: 0.05, y: 0.95, rFactor: 0.5, rgb: '113,53,181', alpha: 0.14 },
      { x: 0.5, y: 0.42, rFactor: 0.36, rgb: '124,58,237', alpha: 0.11 },
      { x: 0.08, y: 0.08, rFactor: 0.28, rgb: '163,128,254', alpha: 0.12 }
    ],
    waves: [
      { flipX: false, flipY: true, rgb: '139,92,246', glowAlpha: 0.08, strokeAlpha: 0.24 },
      { flipX: true, flipY: false, rgb: '113,53,181', glowAlpha: 0.08, strokeAlpha: 0.24 }
    ],
    glowRgb: {
      white: '109,40,217', // rich amethyst star sparkle on pale lavender
      cyan: '163,128,254',
      blue: '113,53,181',
      violet: '124,58,237',
      lilac: '147,51,234',
      magenta: '192,132,252',
      amber: '234,88,12',
      coreWhite: '255,255,255'
    },
    sparkColors: ['163,128,254', '113,53,181'],
    orbitColors: ['124,58,237', '163,128,254', '88,20,156'],
    orbitTrackAlpha: 0.26,
    orbitCometAlphaMul: 0.92,
    shootingHeadRgb: '88,20,156',
    shootingMidRgb: '163,128,254',
    shootingTailRgb: '113,53,181',
    rocketAuraAlpha: 0.22,
    flame: {
      outer: [
        [0, 'rgba(139,92,246,.92)'],
        [0.45, 'rgba(163,128,254,.62)'],
        [1, 'rgba(113,53,181,0)']
      ],
      mid: [
        [0, 'rgba(218,185,255,.96)'],
        [0.5, 'rgba(124,58,237,.68)'],
        [1, 'rgba(88,20,156,0)']
      ],
      core: [
        [0, 'rgba(255,255,255,1)'],
        [0.6, 'rgba(243,234,255,.9)'],
        [1, 'rgba(192,132,252,0)']
      ]
    }
  };
}

export function resolvePhaseLabel(heroTime: number, state: 'idle' | 'loading' | 'finishing' | 'done'): string {
  if (state === 'done') return 'Selesai';
  if (heroTime < SPACE_FLIGHT_DURATION * 0.45) return 'Fase 1 · Meluncur dari jauh';
  if (heroTime < SPACE_FLIGHT_DURATION) return 'Fase 2 · Menuju orbit tengah';
  return 'Fase 3 · Terbang di antariksa';
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

type GlowSet = {
  white: HTMLCanvasElement;
  cyan: HTMLCanvasElement;
  blue: HTMLCanvasElement;
  violet: HTMLCanvasElement;
  lilac: HTMLCanvasElement;
  magenta: HTMLCanvasElement;
  amber: HTMLCanvasElement;
  coreWhite: HTMLCanvasElement;
};

function createGlowSprite(rgb: string, hard = 0.12): HTMLCanvasElement {
  const c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  if (!g) return c;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, `rgba(${rgb},1)`);
  r.addColorStop(hard, `rgba(${rgb},.75)`);
  r.addColorStop(0.45, `rgba(${rgb},.18)`);
  r.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return c;
}

const glowCache = new Map<'dark' | 'light', GlowSet>();

function getGlowSprites(isDark: boolean): GlowSet {
  const key = isDark ? 'dark' : 'light';
  const existing = glowCache.get(key);
  if (existing) return existing;

  const palette = getSpacePalette({ isDark, accent: 'indigo' }).glowRgb;
  const set: GlowSet = {
    white: createGlowSprite(palette.white, 0.18),
    cyan: createGlowSprite(palette.cyan),
    blue: createGlowSprite(palette.blue),
    violet: createGlowSprite(palette.violet),
    lilac: createGlowSprite(palette.lilac),
    magenta: createGlowSprite(palette.magenta),
    amber: createGlowSprite(palette.amber),
    coreWhite: createGlowSprite(palette.coreWhite, 0.2)
  };
  glowCache.set(key, set);
  return set;
}

function drawGlowDot(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
  alpha: number
) {
  if (alpha <= 0.005) return;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
}

interface RocketSprite {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

const rocketCache = new Map<'dark' | 'light', RocketSprite>();

/**
 * 3x supersampled vector rocket sprite (center at (0,0), nose up, ~200 units tall).
 * Light variant adds a crisp violet rim contour so the pearl hull stands out cleanly on pale lavender.
 */
function getRocketSprite(isDark: boolean): RocketSprite {
  const key = isDark ? 'dark' : 'light';
  const existing = rocketCache.get(key);
  if (existing) return existing;

  const S = 3;
  const W = 200;
  const H = 240;
  const c = makeCanvas(W * S, H * S);
  const g = c.getContext('2d');
  if (!g) return { canvas: c, w: W, h: H };

  g.setTransform(S, 0, 0, S, (W * S) / 2, (H * S) / 2);

  const grad = (x0: number, y0: number, x1: number, y1: number, stops: Array<[number, string]>) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    return gr;
  };

  // Side fins
  for (const s of [-1, 1]) {
    g.save();
    g.scale(s, 1);
    g.beginPath();
    g.moveTo(26, 22);
    g.bezierCurveTo(52, 34, 66, 60, 63, 94);
    g.quadraticCurveTo(48, 76, 24, 70);
    g.closePath();
    g.fillStyle = grad(24, 22, 64, 92, [
      [0, s < 0 ? '#C084FC' : '#8B5CF6'],
      [0.55, '#5B21B6'],
      [1, '#1E1B6B']
    ]);
    g.fill();
    g.strokeStyle = isDark ? 'rgba(216,180,254,.75)' : 'rgba(91,33,182,.85)';
    g.lineWidth = 1.25;
    g.stroke();
    g.restore();
  }

  // Nozzle
  g.beginPath();
  g.moveTo(-17, 72);
  g.lineTo(17, 72);
  g.lineTo(23, 90);
  g.quadraticCurveTo(0, 96, -23, 90);
  g.closePath();
  g.fillStyle = grad(-23, 0, 23, 0, [
    [0, '#4C3A8C'],
    [0.35, '#8E86C9'],
    [0.6, '#332567'],
    [1, '#150C38']
  ]);
  g.fill();

  // Main pearl hull
  const body = new Path2D();
  body.moveTo(0, -102);
  body.bezierCurveTo(28, -82, 40, -44, 38, -4);
  body.bezierCurveTo(37, 32, 32, 56, 23, 76);
  body.quadraticCurveTo(0, 81, -23, 76);
  body.bezierCurveTo(-32, 56, -37, 32, -38, -4);
  body.bezierCurveTo(-40, -44, -28, -82, 0, -102);
  body.closePath();
  g.fillStyle = grad(-40, 0, 40, 0, [
    [0, isDark ? '#BFB6EA' : '#ACA1DF'],
    [0.18, '#F4F1FF'],
    [0.36, '#FFFFFF'],
    [0.62, '#E3DEFA'],
    [0.84, '#A398D6'],
    [1, '#6D5FB0']
  ]);
  g.fill(body);

  g.save();
  g.clip(body);
  // Purple nose cone
  g.beginPath();
  g.moveTo(-45, -110);
  g.lineTo(45, -110);
  g.lineTo(45, -60);
  g.quadraticCurveTo(0, -47, -45, -60);
  g.closePath();
  g.fillStyle = grad(-36, -100, 36, -55, [
    [0, '#C084FC'],
    [0.35, '#8B3CF0'],
    [0.75, '#4C1D95'],
    [1, '#1E1558']
  ]);
  g.fill();

  g.beginPath();
  g.moveTo(-45, -57);
  g.quadraticCurveTo(0, -44, 45, -57);
  g.strokeStyle = isDark ? '#DAB9FF' : '#7135B5';
  g.lineWidth = 2.4;
  g.stroke();

  // Lower belt
  g.beginPath();
  g.moveTo(-45, 54);
  g.quadraticCurveTo(0, 65, 45, 54);
  g.lineTo(45, 90);
  g.lineTo(-45, 90);
  g.closePath();
  g.fillStyle = grad(-36, 0, 36, 0, [
    [0, '#7C3AED'],
    [0.4, '#5B21B6'],
    [1, '#17104A']
  ]);
  g.fill();

  // Neon edge reflections
  g.fillStyle = grad(20, 0, 40, 0, [
    [0, 'rgba(163,128,254,0)'],
    [1, 'rgba(163,128,254,.65)']
  ]);
  g.fillRect(18, -105, 26, 190);
  g.fillStyle = grad(-40, 0, -24, 0, [
    [0, 'rgba(218,185,255,.6)'],
    [1, 'rgba(218,185,255,0)']
  ]);
  g.fillRect(-42, -105, 20, 190);
  g.restore();

  if (!isDark) {
    g.strokeStyle = 'rgba(91,33,182,.55)';
    g.lineWidth = 1.6;
    g.stroke(body);
  }

  // Gloss highlight
  g.beginPath();
  g.moveTo(-14, -84);
  g.bezierCurveTo(-30, -56, -30, -10, -24, 38);
  g.strokeStyle = 'rgba(255,255,255,.85)';
  g.lineWidth = 4.5;
  g.lineCap = 'round';
  g.stroke();

  // Emblem ring
  g.beginPath();
  g.arc(0, -8, 23, 0, TAU);
  g.fillStyle = grad(-23, -31, 23, 15, [
    [0, '#DAB9FF'],
    [0.5, '#A380FE'],
    [1, '#7135B5']
  ]);
  g.fill();
  g.beginPath();
  g.arc(0, -8, 18, 0, TAU);
  g.fillStyle = grad(0, -26, 0, 10, [
    [0, '#2B156B'],
    [1, '#100836']
  ]);
  g.fill();

  // Center fin
  g.beginPath();
  g.moveTo(0, 34);
  g.bezierCurveTo(8, 50, 7, 72, 3.5, 88);
  g.lineTo(-3.5, 88);
  g.bezierCurveTo(-7, 72, -8, 50, 0, 34);
  g.fillStyle = grad(-7, 0, 7, 0, [
    [0, '#A855F7'],
    [0.5, '#6D28D9'],
    [1, '#1E1558']
  ]);
  g.fill();

  const sprite = { canvas: c, w: W, h: H };
  rocketCache.set(key, sprite);
  return sprite;
}

/**
 * Pure rocket Bezier path + damped-weaving trajectory calculator (exported for unit tests).
 */
export function computeFlightTrajectory(
  qInput: number,
  w: number,
  h: number,
  mode: SpaceSceneMode
): { x: number; y: number; cx: number; cy: number; full: number } {
  const hero = mode === 'hero';
  const cx = w / 2;
  const cy = hero ? (h < 520 ? h * 0.27 : h * 0.33) : h / 2;
  const full = hero
    ? Math.min(h * (h < 520 ? 0.34 : 0.36), w * 0.66, 420) / 200
    : mode === 'mini'
    ? Math.min(h * 0.6, w * 0.5) / 200
    : (h * 0.6) / 200;

  const d = Math.min(w, h) * 0.36;
  const P: Array<[number, number]> = [
    [cx - w * 0.4, cy + h * 0.36],
    [cx - w * 0.36, cy + h * 0.02],
    [cx - Math.sin(SPACE_HEADING) * d, cy + Math.cos(SPACE_HEADING) * d],
    [cx, cy]
  ];
  const amp = Math.min(w, h) * 0.06;

  const q = clamp(qInput);
  const e = lerp(q * q * (3 - 2 * q), 1 - Math.pow(1 - q, 2.4), 0.55);
  const u = 1 - e;
  const b = [u * u * u, 3 * u * u * e, 3 * u * e * e, e * e * e];
  const bx = b[0] * P[0][0] + b[1] * P[1][0] + b[2] * P[2][0] + b[3] * P[3][0];
  const by = b[0] * P[0][1] + b[1] * P[1][1] + b[2] * P[2][1] + b[3] * P[3][1];
  let tx =
    3 * u * u * (P[1][0] - P[0][0]) +
    6 * u * e * (P[2][0] - P[1][0]) +
    3 * e * e * (P[3][0] - P[2][0]);
  let ty =
    3 * u * u * (P[1][1] - P[0][1]) +
    6 * u * e * (P[2][1] - P[1][1]) +
    3 * e * e * (P[3][1] - P[2][1]);
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl;
  ty /= tl;
  const env = Math.sin(Math.min(q * 3.5, 1) * (Math.PI / 2)) * Math.pow(1 - q, 1.25);
  const off = Math.sin(q * Math.PI * 2.3 + 0.5) * amp * env;

  return {
    x: bx - ty * off,
    y: by + tx * off,
    cx,
    cy,
    full
  };
}

interface Star {
  x: number;
  y: number;
  s: number;
  p: number;
  f: number;
  cKey: 'white' | 'cyan' | 'lilac';
}

interface ParallaxLayer {
  n: number;
  speed: number;
  size: [number, number];
  a: number;
  stars: Star[];
}

interface DustParticle {
  x: number;
  y: number;
  s: number;
  v: number;
  p: number;
  cKey: 'violet' | 'blue' | 'lilac' | 'magenta';
}

interface BokehOrb {
  x: number;
  y: number;
  s: number;
  v: number;
  p: number;
  cKey: 'violet' | 'blue' | 'cyan';
}

interface SparkLine {
  x: number;
  y: number;
  v: number;
  len: number;
  colorIdx: 0 | 1;
  a: number;
}

interface ExhaustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  s: number;
  a: number;
}

interface ShootingStar {
  x: number;
  y: number;
  v: number;
  a: number;
  life: number;
  max: number;
  len: number;
}

export class SpaceScene {
  readonly cv: HTMLCanvasElement;
  readonly mode: SpaceSceneMode;
  private readonly ctx: CanvasRenderingContext2D | null;
  private resizeObserver: ResizeObserver | null = null;
  private themeUnsub: (() => void) | null = null;

  active = false;
  w = 0;
  h = 0;
  dpr = 1;
  t = 0;
  dt = 0.016;
  boost = -1;
  pos: RocketState | null = null;

  private theme: SpaceThemeState = getDocumentSpaceTheme();
  private palette: SpacePaletteSpec = getSpacePalette(this.theme);
  private bg: HTMLCanvasElement | null = null;
  private fx: ExhaustParticle[] = [];
  private shooting: ShootingStar[] = [];
  private layers: ParallaxLayer[] = [];
  private dust: DustParticle[] = [];
  private dustN = 0;
  private bokeh: BokehOrb[] = [];
  private bokehN = 0;
  private sparks: SparkLine[] = [];
  private sparkN = 0;
  private nextShoot = 1.2;
  private emit = 0;
  private ang: number | null = null;
  private angV = 0;
  private bank = 0;
  private dx = -Math.sin(SPACE_HEADING);
  private dy = Math.cos(SPACE_HEADING);
  private warp = 1;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, mode: SpaceSceneMode) {
    this.cv = canvas;
    this.mode = mode;
    this.ctx = canvas.getContext('2d');
    this.reset();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }

    this.themeUnsub = subscribeSpaceTheme(nextTheme => {
      this.setTheme(nextTheme);
    });
  }

  setTheme(nextTheme: SpaceThemeState): void {
    if (this.disposed) return;
    if (this.theme.isDark === nextTheme.isDark && this.theme.accent === nextTheme.accent) return;
    this.theme = nextTheme;
    this.palette = getSpacePalette(nextTheme);
    if (this.w > 0 && this.h > 0 && this.mode !== 'micro') {
      this.paintBackground();
    }
  }

  reset(): void {
    this.t = this.mode === 'hero' ? 0 : SPACE_FLIGHT_DURATION + rand(0, 10);
    this.fx = [];
    this.shooting = [];
    this.nextShoot = this.t + 1.2;
    this.emit = 0;
    this.boost = -1;
    this.pos = null;
    this.ang = null;
    this.angV = 0;
    this.bank = 0;
  }

  resize(): void {
    if (this.disposed) return;
    const w = this.cv.clientWidth;
    const h = this.cv.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      this.mode === 'hero' ? 1.75 : 2
    );
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
    this.fx.length = 0;
    this.seed();
    if (this.mode !== 'micro') {
      this.paintBackground();
    }
  }

  private seed(): void {
    const area = this.w * this.h;
    const micro = this.mode === 'micro';
    const make = <T>(n: number, f: () => T): T[] =>
      Array.from({ length: Math.ceil(n * 1.8) }, f);

    const base = micro ? 8 : clamp(area / 4200, 50, 340);
    const layerSpecs: Array<{ n: number; speed: number; size: [number, number]; a: number }> = [
      { n: base, speed: 7, size: [0.8, 1.8], a: 0.65 },
      { n: base * 0.45, speed: 22, size: [1.4, 3], a: 0.85 },
      { n: base * 0.14, speed: 60, size: [3, 6.5], a: 1 }
    ];

    this.layers = layerSpecs.map(L => ({
      ...L,
      stars: make(L.n, () => ({
        x: rand(0, this.w),
        y: rand(0, this.h),
        s: rand(L.size[0], L.size[1]),
        p: rand(0, TAU),
        f: rand(0.7, 2.6),
        cKey: Math.random() < 0.68 ? 'white' : Math.random() < 0.5 ? 'cyan' : 'lilac'
      }))
    }));

    const dustKeys: Array<DustParticle['cKey']> = ['violet', 'blue', 'lilac', 'magenta'];
    this.dustN = micro ? 0 : clamp(area / 16000, 14, 80);
    this.dust = make(this.dustN, () => ({
      x: rand(0, this.w),
      y: rand(0, this.h),
      s: rand(4, 13),
      v: rand(12, 40),
      p: rand(0, TAU),
      cKey: dustKeys[(Math.random() * 4) | 0]
    }));

    const bokehKeys: Array<BokehOrb['cKey']> = ['violet', 'blue', 'cyan'];
    this.bokehN = micro ? 0 : clamp(area / 90000, 5, 16);
    this.bokeh = make(this.bokehN, () => ({
      x: rand(0, this.w),
      y: rand(0, this.h),
      s: rand(24, 90) * (this.mode === 'mini' ? 0.5 : 1),
      v: rand(30, 85),
      p: rand(0, TAU),
      cKey: bokehKeys[(Math.random() * 3) | 0]
    }));

    this.sparkN = micro ? 3 : clamp(area / 40000, 7, 32);
    this.sparks = make(this.sparkN, () => ({
      x: rand(0, this.w),
      y: rand(0, this.h),
      v: rand(160, 430),
      len: rand(6, 26),
      colorIdx: Math.random() < 0.5 ? 0 : 1,
      a: rand(0.25, 0.75)
    }));
  }

  private paintBackground(): void {
    const pad = 40;
    const w = this.w + pad * 2;
    const h = this.h + pad * 2;
    const s = 0.5;
    const c = makeCanvas(w * s, h * s);
    this.bg = c;
    const g = c.getContext('2d');
    if (!g) return;

    const pal = this.palette;
    g.scale(s, s);
    const lin = g.createLinearGradient(0, h, w, 0);
    lin.addColorStop(0, pal.bgStops[0]);
    lin.addColorStop(0.55, pal.bgStops[1]);
    lin.addColorStop(1, pal.bgStops[2]);
    g.fillStyle = lin;
    g.fillRect(0, 0, w, h);

    const m = Math.max(w, h);
    g.globalCompositeOperation = pal.composite;
    for (const n of pal.nebulae) {
      const r = m * n.rFactor;
      const nx = w * n.x;
      const ny = h * n.y;
      const gr = g.createRadialGradient(nx, ny, 0, nx, ny, r);
      gr.addColorStop(0, `rgba(${n.rgb},${n.alpha})`);
      gr.addColorStop(0.5, `rgba(${n.rgb},${n.alpha * 0.3})`);
      gr.addColorStop(1, `rgba(${n.rgb},0)`);
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
    }

    for (const wv of pal.waves) {
      g.save();
      g.translate(wv.flipX ? w : 0, wv.flipY ? h : 0);
      g.scale(wv.flipX ? -1 : 1, wv.flipY ? -1 : 1);
      for (let i = 0; i < 16; i++) {
        const k = i / 15;
        const r = Math.min(w, h) * (0.22 + k * 0.38);
        g.beginPath();
        g.moveTo(0, r);
        g.bezierCurveTo(
          r * (0.35 + k * 0.2),
          r * (0.95 - k * 0.35),
          r * (0.45 - k * 0.1),
          r * (0.2 + k * 0.35),
          r * 1.35,
          0
        );
        g.strokeStyle = `rgba(${wv.rgb},${wv.glowAlpha * (1 - k) + 0.02})`;
        g.lineWidth = 14;
        g.stroke();
        g.strokeStyle = `rgba(${wv.rgb},${wv.strokeAlpha * (1 - k) + 0.03})`;
        g.lineWidth = 1.2;
        g.stroke();
      }
      g.restore();
    }
  }

  rocketState(t: number): RocketState {
    const { w, h, mode } = this;
    const hero = mode === 'hero';
    const p = hero ? clamp(t / SPACE_FLIGHT_DURATION) : 1;

    const q0 = hero ? t / SPACE_FLIGHT_DURATION : 1;
    const dq = 0.012;
    const mainPt = computeFlightTrajectory(q0, w, h, mode);
    let x = mainPt.x;
    let y = mainPt.y;
    const full = mainPt.full;

    const ptA = computeFlightTrajectory(q0 - dq, w, h, mode);
    const ptB = computeFlightTrajectory(q0 + dq, w, h, mode);
    const vel = Math.atan2(ptB.x - ptA.x, -(ptB.y - ptA.y));
    const settle = clamp((p - 0.7) / 0.3);
    const sm = settle * settle * (3 - 2 * settle);
    let diff = SPACE_HEADING - vel;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const target = hero && p < 1 ? vel + diff * sm : SPACE_HEADING;

    if (this.ang === null) {
      this.ang = target;
      this.angV = 0;
      this.bank = 0;
    }
    const dts = Math.min(this.dt || 0.016, 0.05);
    let err = target - this.ang;
    err = Math.atan2(Math.sin(err), Math.cos(err));
    const k = 14;
    const c = 2 * Math.sqrt(k) * 0.95;
    this.angV += (err * k - this.angV * c) * dts;
    this.ang += this.angV * dts;
    let angle = this.ang;

    this.bank += (clamp(this.angV * 0.22, -0.32, 0.32) - this.bank) * (1 - Math.exp(-dts * 6));
    const bankAmt = Math.abs(this.bank);

    // Multi-sine organic micro-float
    const f = hero ? clamp((t - SPACE_FLIGHT_DURATION * 0.75) / 1.4) : 1;
    const fa = full * 7 * f;
    x += (Math.sin(t * 1.13) + 0.5 * Math.sin(t * 2.31 + 1)) * fa * 0.8;
    y += (Math.sin(t * 1.57 + 2) + 0.4 * Math.sin(t * 3.07)) * fa;
    angle += (Math.sin(t * 0.83) * 0.035 + Math.sin(t * 1.91) * 0.015) * f;

    let scale = full * lerp(0.07, 1, Math.pow(p, 1.7));
    const alpha = hero ? clamp(t / 0.9) : 1;

    // Warp launch exit when loading finishes
    if (this.boost >= 0) {
      const q = this.boost * this.boost;
      const dist = q * Math.hypot(w, h) * 1.5;
      x += Math.sin(SPACE_HEADING) * dist;
      y -= Math.cos(SPACE_HEADING) * dist;
      scale *= 1 - clamp(this.boost) * 0.45;
    }

    return {
      x,
      y,
      scale,
      angle,
      alpha,
      p,
      full,
      roll: 1 - bankAmt * 0.9 + Math.sin(t * 1.3) * 0.015 * f
    };
  }

  update(dt: number): void {
    if (this.disposed) return;
    this.t += dt;
    this.dt = dt;
    if (this.boost >= 0) this.boost += dt * 1.15;
    if (!this.w) {
      this.resize();
      if (!this.w) return;
    }

    const { w, h, t } = this;
    const R = (this.pos = this.rocketState(t));
    const micro = this.mode === 'micro';
    const warp = 1 + (this.boost >= 0 ? clamp(this.boost) * 6 : 0) + (1 - R.p) * 1.2;
    const dx = (this.dx = -Math.sin(SPACE_HEADING));
    const dy = (this.dy = Math.cos(SPACE_HEADING));
    this.warp = warp;

    const wrap = (o: { x: number; y: number }, pad: number) => {
      if (o.x < -pad) {
        o.x = w + pad;
        o.y = rand(-pad, h);
      }
      if (o.y > h + pad) {
        o.y = -pad;
        o.x = rand(0, w + pad);
      }
    };
    const move = (o: { x: number; y: number }, v: number, pad: number) => {
      o.x += dx * v * dt * warp;
      o.y += dy * v * dt * warp;
      wrap(o, pad);
    };

    const k = micro ? 0.35 : 1;
    for (const L of this.layers) {
      for (const s of L.stars) move(s, L.speed * k, 8);
    }
    for (const o of this.dust) move(o, o.v, 16);
    for (const o of this.bokeh) move(o, o.v, 100);
    for (const o of this.sparks) move(o, o.v * k, 40);

    // World-space plasma exhaust trail
    const rate = (micro ? 38 : this.mode === 'mini' ? 90 : 180) * spaceSettings.intensity;
    this.emit += rate * dt;
    const bx = -Math.sin(R.angle);
    const by = Math.cos(R.angle);
    const sc = R.scale;

    while (this.emit >= 1) {
      this.emit--;
      if (this.fx.length > 520) break;
      const lat = rand(-1, 1);
      const v = rand(130, 330) * sc;
      const spread = Math.random() < 0.12 ? 90 : 30;
      this.fx.push({
        x: R.x + bx * 92 * sc - by * lat * 13 * sc,
        y: R.y + by * 92 * sc + bx * lat * 13 * sc,
        vx: bx * v - by * rand(-spread, spread) * sc,
        vy: by * v + bx * rand(-spread, spread) * sc,
        life: 0,
        max: rand(0.35, 1.15),
        s: rand(9, 28) * sc,
        a: R.alpha
      });
    }

    for (let i = this.fx.length - 1; i >= 0; i--) {
      const q = this.fx[i];
      q.life += dt;
      if (q.life >= q.max) {
        this.fx[i] = this.fx[this.fx.length - 1];
        this.fx.pop();
        continue;
      }
      q.x += q.vx * dt;
      q.y += q.vy * dt;
    }

    if (!micro && t >= this.nextShoot) {
      this.shooting.push({
        x: rand(w * 0.25, w * 1.1),
        y: rand(-20, h * 0.4),
        v: rand(520, 900),
        a: rand(2.2, 2.6),
        life: 0,
        max: rand(0.7, 1.2),
        len: rand(80, 190)
      });
      this.nextShoot = t + rand(1.4, 4.2) / Math.max(0.35, spaceSettings.intensity);
    }

    if (this.shooting.length > 0) {
      this.shooting = this.shooting.filter(s => {
        s.life += dt;
        s.x += Math.cos(s.a) * s.v * dt;
        s.y += Math.sin(s.a) * s.v * dt;
        return s.life < s.max;
      });
    }
  }

  private drawOrbits(R: RocketState, front: boolean, glows: GlowSet): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = this.t;
    const micro = this.mode === 'micro';
    const on =
      this.mode === 'hero'
        ? clamp((t - SPACE_FLIGHT_DURATION * 0.55) / 1.5) *
          (this.boost >= 0 ? clamp(1 - this.boost * 2) : 1)
        : 1;
    if (on <= 0) return;

    const pal = this.palette;
    const rings = [
      { rx: 118, ry: 34, rot: -0.38, sp: 1.9, ph: 0, col: pal.orbitColors[0], head: glows.lilac, y: 14 },
      { rx: 138, ry: 44, rot: 0.52, sp: -1.35, ph: 2.1, col: pal.orbitColors[1], head: glows.cyan, y: -4 },
      { rx: 96, ry: 24, rot: -0.06, sp: 2.6, ph: 4, col: pal.orbitColors[2], head: glows.blue, y: 48 }
    ];

    const s = R.scale;
    ctx.save();
    ctx.translate(R.x, R.y);
    ctx.lineCap = 'butt';

    for (const [i, o] of rings.entries()) {
      if (micro && i === 2) continue;
      const rx = o.rx * s * (0.6 + 0.4 * on);
      const ry = o.ry * s * (0.6 + 0.4 * on);
      const cos = Math.cos(o.rot);
      const sin = Math.sin(o.rot);
      const pt = (a: number): [number, number] => {
        const px = Math.cos(a) * rx;
        const py = Math.sin(a) * ry;
        return [px * cos - py * sin, px * sin + py * cos + o.y * s];
      };

      // Faint orbital ellipse track
      ctx.globalAlpha = on * R.alpha;
      ctx.beginPath();
      ctx.ellipse(0, o.y * s, rx, ry, o.rot, front ? 0 : Math.PI, front ? Math.PI : TAU);
      ctx.strokeStyle = `rgba(${o.col},${pal.orbitTrackAlpha})`;
      ctx.lineWidth = Math.max(0.6, 1.1 * s);
      ctx.stroke();

      // Rotating comet tails
      for (let c = 0; c < 2; c++) {
        const headA = t * o.sp + o.ph + c * Math.PI;
        const dir = Math.sign(o.sp);
        const N = micro ? 12 : 30;
        const span = 2.1;
        let prev = pt(headA - dir * span);

        for (let j = 1; j <= N; j++) {
          const k = j / N;
          const a = headA - dir * span * (1 - k);
          const cur = pt(a);
          if ((Math.sin(a - (dir * span) / N / 2) >= 0) === front) {
            ctx.beginPath();
            ctx.moveTo(prev[0], prev[1]);
            ctx.lineTo(cur[0], cur[1]);
            ctx.strokeStyle = `rgba(${o.col},${k * k * 0.2 * pal.orbitCometAlphaMul})`;
            ctx.lineWidth = (3 + 12 * k) * s;
            ctx.stroke();
            ctx.strokeStyle = `rgba(${o.col},${k * k * pal.orbitCometAlphaMul})`;
            ctx.lineWidth = Math.max(0.7, (0.5 + 3 * k) * s);
            ctx.stroke();
          }
          prev = cur;
        }

        if ((Math.sin(headA) >= 0) === front) {
          const [hx, hy] = pt(headA);
          drawGlowDot(ctx, o.head, hx, hy, 30 * s, on * R.alpha);
          drawGlowDot(ctx, glows.coreWhite, hx, hy, 12 * s, on * R.alpha);
          ctx.globalAlpha = on * R.alpha;
        }
      }
    }

    ctx.restore();
  }

  private drawFlame(R: RocketState, glows: GlowSet): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = this.t;
    const pal = this.palette;
    const pulse =
      1 +
      Math.sin(t * 23) * 0.07 +
      Math.sin(t * 37) * 0.05 +
      Math.sin(t * 7) * 0.08 +
      (this.boost >= 0 ? clamp(this.boost) * 0.9 : 0);

    ctx.save();
    ctx.translate(R.x, R.y);
    ctx.rotate(R.angle);
    ctx.scale(R.scale, R.scale);

    drawGlowDot(ctx, glows.violet, 0, 112, 150 * pulse, 0.75 * R.alpha);
    drawGlowDot(ctx, glows.magenta, 0, 158 * pulse, 90, 0.5 * R.alpha);

    const cone = (len: number, wid: number, stops: Array<[number, string]>, wob: number) => {
      const g = ctx.createLinearGradient(0, 86, 0, 86 + len);
      for (const [o, c] of stops) g.addColorStop(o, c);
      const sway = Math.sin(t * 19 + wob) * wid * 0.22;
      ctx.beginPath();
      ctx.moveTo(-wid, 88);
      ctx.bezierCurveTo(
        -wid * 1.35,
        88 + len * 0.35,
        -wid * 0.25 + sway,
        88 + len * 0.65,
        sway,
        86 + len
      );
      ctx.bezierCurveTo(
        wid * 0.25 + sway,
        88 + len * 0.65,
        wid * 1.35,
        88 + len * 0.35,
        wid,
        88
      );
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.globalAlpha = R.alpha;
      ctx.fill();
    };

    cone(118 * pulse, 21, pal.flame.outer, 0);
    cone(78 * pulse, 14, pal.flame.mid, 2);
    cone(42 * pulse, 8, pal.flame.core, 4);
    drawGlowDot(ctx, glows.coreWhite, 0, 92, 46 * pulse, 0.9 * R.alpha);
    ctx.restore();
  }

  draw(): void {
    const R = this.pos;
    const ctx = this.ctx;
    if (!R || !ctx || this.disposed) return;

    const { w, h, t, dpr } = this;
    const I = spaceSettings.intensity;
    const micro = this.mode === 'micro';
    const pal = this.palette;
    const glows = getGlowSprites(pal.isDark);
    const rocket = getRocketSprite(pal.isDark);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (micro || !this.bg) {
      ctx.clearRect(0, 0, w, h);
    } else {
      ctx.drawImage(
        this.bg,
        -40 + Math.sin(t * 0.23) * 22,
        -40 + Math.cos(t * 0.19) * 18,
        w + 80,
        h + 80
      );
    }

    ctx.globalCompositeOperation = pal.composite;
    const count = (arrLen: number, n: number) => Math.min(arrLen, Math.round(n * I));

    // Parallax stars
    for (const L of this.layers) {
      for (let i = 0, n = count(L.stars.length, L.n); i < n; i++) {
        const s = L.stars[i];
        const sprite = glows[s.cKey];
        drawGlowDot(
          ctx,
          sprite,
          s.x,
          s.y,
          s.s * (micro ? 1.5 : 2.2),
          L.a * (0.62 + 0.38 * Math.sin(t * s.f + s.p))
        );
      }
    }

    // Cosmic dust
    for (let i = 0, n = count(this.dust.length, this.dustN); i < n; i++) {
      const o = this.dust[i];
      const tw = Math.max(0, Math.sin(t * 1.8 + o.p));
      drawGlowDot(ctx, glows[o.cKey], o.x, o.y, o.s, 0.18 + 0.6 * tw * tw * tw);
    }

    // Soft bokeh
    for (let i = 0, n = count(this.bokeh.length, this.bokehN); i < n; i++) {
      const o = this.bokeh[i];
      drawGlowDot(ctx, glows[o.cKey], o.x, o.y, o.s, 0.1 + 0.06 * Math.sin(t + o.p));
    }

    // Streaking sparks
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    for (let i = 0, n = count(this.sparks.length, this.sparkN); i < n; i++) {
      const o = this.sparks[i];
      const len = o.len * this.warp * (micro ? 0.3 : 1);
      const rgb = pal.sparkColors[o.colorIdx];
      ctx.strokeStyle = `rgba(${rgb},${o.a * 0.55})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(o.x, o.y);
      ctx.lineTo(o.x - this.dx * len, o.y - this.dy * len);
      ctx.stroke();
    }

    // Shooting stars
    for (const s of this.shooting) {
      const a = Math.sin((Math.PI * s.life) / s.max);
      const tx = s.x - Math.cos(s.a) * s.len;
      const ty = s.y - Math.sin(s.a) * s.len;
      const g = ctx.createLinearGradient(s.x, s.y, tx, ty);
      g.addColorStop(0, `rgba(${pal.shootingHeadRgb},${a})`);
      g.addColorStop(0.3, `rgba(${pal.shootingMidRgb},${a * 0.5})`);
      g.addColorStop(1, `rgba(${pal.shootingTailRgb},0)`);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      drawGlowDot(ctx, glows.white, s.x, s.y, 12, a);
    }

    // Rocket glow aura
    drawGlowDot(ctx, glows.violet, R.x, R.y, 460 * R.scale, pal.rocketAuraAlpha * R.alpha);

    // Exhaust plasma particles: white/core -> cyan -> violet -> magenta -> amber
    for (const q of this.fx) {
      const k = q.life / q.max;
      const sp =
        k < 0.1
          ? glows.coreWhite
          : k < 0.26
          ? glows.cyan
          : k < 0.55
          ? glows.violet
          : k < 0.82
          ? glows.magenta
          : glows.amber;
      drawGlowDot(ctx, sp, q.x, q.y, q.s * (0.6 + k * 1.5), (1 - k) * 0.72 * q.a);
    }

    // Back orbit arcs + flames
    this.drawOrbits(R, false, glows);
    this.drawFlame(R, glows);

    // Rocket hull + dynamic counter-tilting "M" emblem
    ctx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.globalAlpha = R.alpha;
    ctx.translate(R.x, R.y);
    ctx.rotate(R.angle);
    ctx.scale(R.scale * R.roll, R.scale);
    ctx.drawImage(rocket.canvas, -rocket.w / 2, -rocket.h / 2, rocket.w, rocket.h);

    ctx.translate(0, -8);
    ctx.rotate(-R.angle * 0.85);
    ctx.beginPath();
    ctx.moveTo(-9.5, 8);
    ctx.lineTo(-9.5, -8);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(9.5, -8);
    ctx.lineTo(9.5, 8);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Front orbit arcs
    ctx.globalCompositeOperation = pal.composite;
    this.drawOrbits(R, true, glows);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  dispose(): void {
    this.disposed = true;
    this.active = false;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.themeUnsub?.();
    this.themeUnsub = null;
    this.fx = [];
    this.shooting = [];
    this.bg = null;
  }
}

export type LoopTickSubscriber = (dt: number, rawDt: number) => void;

/**
 * Single shared requestAnimationFrame loop across all active SpaceScenes and UI controllers.
 * Automatically pauses when the browser tab is hidden and cancels rAF when nothing is active.
 */
class SpaceLoopController {
  private scenes = new Set<SpaceScene>();
  private subscribers = new Set<LoopTickSubscriber>();
  private rafId: number | null = null;
  private lastTime = 0;
  private heroCoversOverlay = false;

  constructor() {
    if (isBrowser()) {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      if (typeof window.matchMedia === 'function') {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        mq.addEventListener?.('change', e => {
          spaceSettings.reducedMotion = e.matches;
          spaceSettings.speed = e.matches ? 0.5 : 1;
          spaceSettings.intensity = e.matches ? 0.45 : 1;
        });
      }
    }
  }

  private handleVisibilityChange = () => {
    if (!isBrowser()) return;
    if (document.visibilityState === 'hidden') {
      this.stopRaf();
    } else if (this.hasWork()) {
      this.ensureRunning();
    }
  };

  setHeroCoversOverlay(covers: boolean): void {
    this.heroCoversOverlay = covers;
  }

  registerScene(scene: SpaceScene): () => void {
    this.scenes.add(scene);
    this.ensureRunning();
    return () => {
      this.scenes.delete(scene);
      if (!this.hasWork()) this.stopRaf();
    };
  }

  subscribeTick(fn: LoopTickSubscriber): () => void {
    this.subscribers.add(fn);
    this.ensureRunning();
    return () => {
      this.subscribers.delete(fn);
      if (!this.hasWork()) this.stopRaf();
    };
  }

  wake(): void {
    this.ensureRunning();
  }

  private hasWork(): boolean {
    if (this.subscribers.size > 0) return true;
    for (const s of this.scenes) {
      if (s.active) return true;
    }
    return false;
  }

  private ensureRunning(): void {
    if (!isBrowser() || this.rafId !== null || !this.hasWork()) return;
    if (document.visibilityState === 'hidden') return;
    this.lastTime = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private stopRaf(): void {
    if (this.rafId !== null && isBrowser()) {
      window.cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }

  private tick = (now: number) => {
    this.rafId = null;
    if (!this.hasWork() || (isBrowser() && document.visibilityState === 'hidden')) {
      return;
    }

    const rawDt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const dt = rawDt * spaceSettings.speed;

    let heroOpenAndOpaque = false;
    for (const s of this.scenes) {
      if (s.mode === 'hero' && s.active && s.t > 0.5) {
        heroOpenAndOpaque = true;
        break;
      }
    }

    for (const s of this.scenes) {
      if (!s.active) continue;
      if (s.mode === 'mini' && heroOpenAndOpaque && this.heroCoversOverlay) continue;
      s.update(dt);
      s.draw();
    }

    for (const fn of this.subscribers) {
      fn(dt, rawDt);
    }

    if (this.hasWork()) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };
}

export const spaceLoop = new SpaceLoopController();
