import React, { useEffect, useRef, useState } from 'react';
import {
  clampAnimationDuration,
  formatAnimatedNumber,
  interpolateCount,
  normalizeNumericValue,
  shouldSkipCountAnimation
} from '../../utils/animatedCountHelper';

export interface AnimatedCountProps {
  value: number | string | null | undefined;
  previousValue?: number | string | null;
  duration?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  padStart?: number;
  locale?: string;
  formatter?: (value: number) => string;
  isLoading?: boolean;
  loadingPlaceholder?: React.ReactNode;
  className?: string;
  title?: string;
  ariaLabel?: string;
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export const AnimatedCount: React.FC<AnimatedCountProps> = ({
  value,
  previousValue,
  duration = 750,
  decimals = 0,
  prefix = '',
  suffix = '',
  padStart,
  locale = 'id-ID',
  formatter,
  isLoading = false,
  loadingPlaceholder = '—',
  className = '',
  title,
  ariaLabel
}) => {
  const targetNum = normalizeNumericValue(value);
  const explicitPrevNum = normalizeNumericValue(previousValue);
  const effectiveDuration = clampAnimationDuration(duration);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    getPrefersReducedMotion()
  );

  // Track the exact current rendered numeric value and last committed target
  // so mid-flight updates animate smoothly from current position without resetting to 0.
  const currentRenderedRef = useRef<number | null>(
    isLoading || targetNum === null
      ? null
      : explicitPrevNum !== null
      ? explicitPrevNum
      : 0
  );
  const lastCommittedTargetRef = useRef<number | null>(null);
  const hasAnimatedInitialRef = useRef<boolean>(false);
  const rafIdRef = useRef<number | null>(null);

  const [displayNumber, setDisplayNumber] = useState<number | null>(() => {
    if (isLoading || targetNum === null) return null;
    if (prefersReducedMotion || effectiveDuration === 0) return targetNum;
    return explicitPrevNum !== null ? explicitPrevNum : 0;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    setPrefersReducedMotion(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (isLoading || targetNum === null) {
      return;
    }

    // If the target value did not change after initial animation, never re-animate.
    if (hasAnimatedInitialRef.current && lastCommittedTargetRef.current === targetNum) {
      currentRenderedRef.current = targetNum;
      setDisplayNumber(targetNum);
      return;
    }

    const startValue = !hasAnimatedInitialRef.current
      ? explicitPrevNum !== null
        ? explicitPrevNum
        : 0
      : currentRenderedRef.current !== null
      ? currentRenderedRef.current
      : explicitPrevNum !== null
      ? explicitPrevNum
      : 0;

    if (
      shouldSkipCountAnimation({
        from: startValue,
        to: targetNum,
        prefersReducedMotion,
        isLoading,
        durationMs: effectiveDuration
      })
    ) {
      hasAnimatedInitialRef.current = true;
      lastCommittedTargetRef.current = targetNum;
      currentRenderedRef.current = targetNum;
      setDisplayNumber(targetNum);
      return;
    }

    hasAnimatedInitialRef.current = true;
    lastCommittedTargetRef.current = targetNum;

    if (typeof requestAnimationFrame !== 'function') {
      currentRenderedRef.current = targetNum;
      setDisplayNumber(targetNum);
      return;
    }

    let startTimestamp: number | null = null;

    const step = (timestamp: number) => {
      if (startTimestamp === null) {
        startTimestamp = timestamp;
      }
      const elapsed = timestamp - startTimestamp;
      const progress = Math.min(1, elapsed / effectiveDuration);
      const nextVal = interpolateCount(startValue, targetNum, progress, decimals);

      currentRenderedRef.current = nextVal;
      setDisplayNumber(nextVal);

      if (progress < 1) {
        rafIdRef.current = requestAnimationFrame(step);
      } else {
        rafIdRef.current = null;
        currentRenderedRef.current = targetNum;
        setDisplayNumber(targetNum);
      }
    };

    rafIdRef.current = requestAnimationFrame(step);

    return () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [targetNum, explicitPrevNum, isLoading, prefersReducedMotion, effectiveDuration, decimals]);

  if ((isLoading && !hasAnimatedInitialRef.current) || targetNum === null || displayNumber === null) {
    return (
      <span
        className={`tabular-nums inline-block ${className}`.trim()}
        aria-busy={isLoading ? 'true' : undefined}
        aria-label={ariaLabel}
        title={title}
      >
        {loadingPlaceholder}
      </span>
    );
  }

  const formattedText = formatAnimatedNumber(displayNumber, {
    decimals,
    prefix,
    suffix,
    padStart,
    locale,
    formatter
  });

  return (
    <span
      className={`tabular-nums ${className}`.trim()}
      title={title}
      aria-label={ariaLabel}
      data-target-value={targetNum}
    >
      {formattedText}
    </span>
  );
};

export default AnimatedCount;
