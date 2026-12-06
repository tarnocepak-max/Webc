import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampAnimationDuration,
  easeOutCubic,
  formatAnimatedNumber,
  interpolateCount,
  normalizeNumericValue,
  shouldSkipCountAnimation
} from './animatedCountHelper';

test('normalizeNumericValue handles numbers, numeric strings, null, undefined, NaN', () => {
  assert.equal(normalizeNumericValue(42), 42);
  assert.equal(normalizeNumericValue(0), 0);
  assert.equal(normalizeNumericValue(-15.5), -15.5);
  assert.equal(normalizeNumericValue(' 1,234.5 '), 1234.5);
  assert.equal(normalizeNumericValue(''), null);
  assert.equal(normalizeNumericValue(null), null);
  assert.equal(normalizeNumericValue(undefined), null);
  assert.equal(normalizeNumericValue(Number.NaN), null);
  assert.equal(normalizeNumericValue(Number.POSITIVE_INFINITY), null);
  assert.equal(normalizeNumericValue('abc'), null);
});

test('clampAnimationDuration keeps default in 600-900ms range and supports 0', () => {
  assert.equal(clampAnimationDuration(undefined), 750);
  assert.equal(clampAnimationDuration(0), 0);
  assert.equal(clampAnimationDuration(300), 600);
  assert.equal(clampAnimationDuration(800), 800);
  assert.equal(clampAnimationDuration(1500), 900);
});

test('easeOutCubic & interpolateCount animate upward and downward cleanly', () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.ok(easeOutCubic(0.5) > 0.5); // ease-out rises faster at start

  assert.equal(interpolateCount(0, 100, 0, 0), 0);
  assert.equal(interpolateCount(0, 100, 1, 0), 100);
  assert.equal(interpolateCount(100, 40, 1, 0), 40);
  const midDown = interpolateCount(100, 40, 0.5, 0);
  assert.ok(midDown < 100 && midDown >= 40);

  const dec = interpolateCount(0, 96.4, 1, 1);
  assert.equal(dec, 96.4);
});

test('shouldSkipCountAnimation respects reduced motion, loading, unchanged value, and null target', () => {
  assert.equal(
    shouldSkipCountAnimation({ from: 0, to: 10, prefersReducedMotion: true, isLoading: false, durationMs: 750 }),
    true
  );
  assert.equal(
    shouldSkipCountAnimation({ from: 0, to: 10, prefersReducedMotion: false, isLoading: true, durationMs: 750 }),
    true
  );
  assert.equal(
    shouldSkipCountAnimation({ from: 10, to: 10, prefersReducedMotion: false, isLoading: false, durationMs: 750 }),
    true
  );
  assert.equal(
    shouldSkipCountAnimation({ from: 0, to: null, prefersReducedMotion: false, isLoading: false, durationMs: 750 }),
    true
  );
  assert.equal(
    shouldSkipCountAnimation({ from: 10, to: 15, prefersReducedMotion: false, isLoading: false, durationMs: 750 }),
    false
  );
});

test('formatAnimatedNumber formats id-ID grouping, decimals, padStart, prefix, suffix, and custom formatter', () => {
  assert.equal(formatAnimatedNumber(1250), '1.250');
  assert.equal(formatAnimatedNumber(94.6, { decimals: 1, suffix: '%' }), '94,6%');
  assert.equal(formatAnimatedNumber(4, { padStart: 2 }), '04');
  assert.equal(formatAnimatedNumber(12, { padStart: 2 }), '12');
  assert.equal(formatAnimatedNumber(50, { prefix: '+', suffix: ' WO' }), '+50 WO');
  assert.equal(
    formatAnimatedNumber(12.5, { formatter: v => `${v.toFixed(1)}m` }),
    '12.5m'
  );
});
