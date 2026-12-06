export interface FormatAnimatedNumberOptions {
  decimals?: number;
  prefix?: string;
  suffix?: string;
  padStart?: number;
  locale?: string;
  formatter?: (value: number) => string;
}

/**
 * Safely converts unknown KPI input into a finite number, or null if missing/invalid.
 */
export function normalizeNumericValue(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const cleaned = String(value).trim().replace(/,/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Bounds animation duration into the recommended 600-900ms range unless explicitly zero.
 */
export function clampAnimationDuration(durationMs?: number): number {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) return 750;
  if (durationMs <= 0) return 0;
  return Math.min(900, Math.max(600, Math.round(durationMs)));
}

/**
 * Smooth ease-out cubic curve: starts responsive and settles gently.
 */
export function easeOutCubic(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Interpolates between two numeric values with optional decimal rounding.
 */
export function interpolateCount(from: number, to: number, rawProgress: number, decimals = 0): number {
  const eased = easeOutCubic(rawProgress);
  const raw = from + (to - from) * eased;
  const factor = Math.pow(10, Math.max(0, decimals));
  const rounded = Math.round(raw * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Determines whether the count animation should be bypassed and snap immediately.
 */
export function shouldSkipCountAnimation(params: {
  from: number | null;
  to: number | null;
  prefersReducedMotion: boolean;
  isLoading?: boolean;
  durationMs: number;
}): boolean {
  if (params.isLoading) return true;
  if (params.to === null) return true;
  if (params.prefersReducedMotion) return true;
  if (params.durationMs <= 0) return true;
  if (params.from !== null && params.from === params.to) return true;
  return false;
}

/**
 * Formats an animated number consistently with locale grouping, decimals,
 * optional zero-padding, prefix, suffix, or custom formatter.
 */
export function formatAnimatedNumber(
  value: number,
  options: FormatAnimatedNumberOptions = {}
): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const decimals = Math.max(0, options.decimals ?? 0);
  const prefix = options.prefix ?? '';
  const suffix = options.suffix ?? '';

  if (typeof options.formatter === 'function') {
    return `${prefix}${options.formatter(safeVal)}${suffix}`;
  }

  const factor = Math.pow(10, decimals);
  const rounded = Math.round(safeVal * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;

  if (options.padStart && options.padStart > 0 && decimals === 0 && normalized >= 0 && normalized < 1000) {
    const padded = String(Math.round(normalized)).padStart(options.padStart, '0');
    return `${prefix}${padded}${suffix}`;
  }

  const locale = options.locale || 'id-ID';
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(normalized);

  return `${prefix}${formatted}${suffix}`;
}
