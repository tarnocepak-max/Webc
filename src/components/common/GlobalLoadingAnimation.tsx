import React, { useEffect, useRef, useState } from 'react';
import { MoraRocketMark } from './branding/MoraRocketMark';
import {
  RocketScene3DInstance,
  createRocketScene3D
} from './animations/RocketScene3D';
import {
  clamp,
  lerp,
  spaceLoop,
  spaceSettings
} from './animations/SpaceScene';

export interface GlobalLoadingAnimationProps {
  isOpen?: boolean;
  fullScreen?: boolean;
  title?: string;
  subtitle?: string;
  progressPercent?: number;
  statusMessage?: string;
  isFinishing?: boolean;
  onFinishComplete?: () => void;
  onDismiss?: () => void;
  className?: string;
}

const HERO_DURATION_SEC = 6.5;

export interface HeroProgressInput {
  elapsed: number;
  progress: number;
  phaseState: 'idle' | 'loading' | 'finishing' | 'done';
  finishing: boolean;
  externalProgress?: number;
  dt: number;
}

export interface HeroProgressResult {
  elapsed: number;
  progress: number;
  phaseState: 'idle' | 'loading' | 'finishing' | 'done';
  completedNow: boolean;
}

export function stepHeroProgress(input: HeroProgressInput): HeroProgressResult {
  if (input.phaseState === 'done' || input.phaseState === 'idle') {
    return {
      elapsed: input.elapsed,
      progress: input.progress,
      phaseState: input.phaseState,
      completedNow: false
    };
  }

  const dt = Math.max(0, input.dt);
  const elapsed = input.elapsed + dt;
  let progress = input.progress;
  let phaseState: 'idle' | 'loading' | 'finishing' | 'done' = input.phaseState;
  let completedNow = false;
  const extPct = input.externalProgress;

  if (phaseState === 'loading') {
    if (typeof extPct === 'number' && Number.isFinite(extPct)) {
      const target = clamp(extPct, 0, 100);
      progress = Math.max(progress, lerp(progress, target, 1 - Math.exp(-dt * 9)));
    } else {
      // Organic curve matching reference: brisk arrival, gentle cruise up to 92% awaiting completion
      const k = clamp(elapsed / HERO_DURATION_SEC);
      const curve = k + Math.sin(k * Math.PI * 4) * 0.025;
      const target = Math.min(curve * 100, 92);
      progress = Math.max(progress, lerp(progress, target, 1 - Math.exp(-dt * 7)));
    }

    if (input.finishing || (typeof extPct === 'number' && extPct >= 100)) {
      phaseState = 'finishing';
    }
  }

  if (phaseState === 'finishing') {
    progress = Math.min(100, progress + dt * Math.max(55, (100 - progress) * 4.5));
    if (progress >= 100) {
      phaseState = 'done';
      completedNow = true;
    }
  }

  return { elapsed, progress, phaseState, completedNow };
}

export const GlobalLoadingAnimation: React.FC<GlobalLoadingAnimationProps> = ({
  isOpen = true,
  fullScreen = true,
  title: _title = 'MoraJaws',
  subtitle: _subtitle = 'Synchronizing Session',
  progressPercent,
  statusMessage,
  isFinishing = false,
  onFinishComplete,
  onDismiss,
  className = ''
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pillBarRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const headRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<RocketScene3DInstance | null>(null);

  const [useFallback, setUseFallback] = useState(false);

  const stateRef = useRef<{
    open: boolean;
    finishing: boolean;
    phaseState: 'idle' | 'loading' | 'finishing' | 'done';
    progress: number;
    elapsed: number;
    barW: number;
    boostTimer: number | null;
    closeTimer: number | null;
    hideSceneTimer: number | null;
  }>({
    open: false,
    finishing: false,
    phaseState: 'idle',
    progress: 0,
    elapsed: 0,
    barW: 292,
    boostTimer: null,
    closeTimer: null,
    hideSceneTimer: null
  });

  const externalProgressRef = useRef<number | undefined>(progressPercent);
  externalProgressRef.current = progressPercent;

  const onFinishCompleteRef = useRef(onFinishComplete);
  onFinishCompleteRef.current = onFinishComplete;

  const clearTimers = () => {
    const st = stateRef.current;
    if (st.boostTimer !== null) window.clearTimeout(st.boostTimer);
    if (st.closeTimer !== null) window.clearTimeout(st.closeTimer);
    if (st.hideSceneTimer !== null) window.clearTimeout(st.hideSceneTimer);
    st.boostTimer = null;
    st.closeTimer = null;
    st.hideSceneTimer = null;
  };

  const syncBarDom = () => {
    const st = stateRef.current;
    const p = clamp(st.progress, 0, 100);
    const pct = Math.floor(p);

    if (fillRef.current) {
      fillRef.current.style.clipPath = `inset(0 ${100 - p}% 0 0 round 99px)`;
    }
    if (headRef.current) {
      headRef.current.style.transform = `translateX(${(st.barW * p) / 100}px)`;
      headRef.current.style.opacity = p > 0.5 && p < 100 ? '1' : '0';
    }
    if (barRef.current) {
      barRef.current.setAttribute('aria-valuenow', String(pct));
    }
  };

  // Lazy-load Three.js RocketScene3D + ResizeObserver for pillBar + shared rAF tick subscription
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;

    void createRocketScene3D(canvas, 'hero', {
      onFallback: () => {
        if (!cancelled) {
          setUseFallback(true);
        }
      }
    }).then(scene => {
      if (!scene) {
        if (!cancelled) setUseFallback(true);
        return;
      }
      if (cancelled) {
        scene.dispose();
        return;
      }
      sceneRef.current = scene;
      setUseFallback(false);
      const st = stateRef.current;
      if (st.open) {
        scene.reset();
        scene.t = st.elapsed;
        scene.boost = st.phaseState === 'done' ? 1 : 0;
        scene.resize();
        scene.active = true;
        spaceLoop.wake();
      }
    });

    let barRo: ResizeObserver | null = null;
    if (pillBarRef.current && typeof ResizeObserver !== 'undefined') {
      const updateBarW = () => {
        if (pillBarRef.current) {
          stateRef.current.barW = Math.max(0, pillBarRef.current.clientWidth - 8);
        }
      };
      updateBarW();
      barRo = new ResizeObserver(updateBarW);
      barRo.observe(pillBarRef.current);
    }

    const unsubTick = spaceLoop.subscribeTick(dt => {
      const st = stateRef.current;
      if (!st.open || st.phaseState === 'done') return;

      const next = stepHeroProgress({
        elapsed: st.elapsed,
        progress: st.progress,
        phaseState: st.phaseState,
        finishing: st.finishing,
        externalProgress: externalProgressRef.current,
        dt
      });

      st.elapsed = next.elapsed;
      st.progress = next.progress;
      st.phaseState = next.phaseState;

      if (next.completedNow) {
        if (sceneRef.current) {
          sceneRef.current.boost = 1;
        }
        const spd = Math.max(0.5, spaceSettings.speed);
        st.boostTimer = window.setTimeout(() => {
          st.closeTimer = window.setTimeout(() => {
            onFinishCompleteRef.current?.();
          }, Math.round(520 / spd));
        }, Math.round(380 / spd));
      }

      syncBarDom();
    });

    return () => {
      cancelled = true;
      barRo?.disconnect();
      unsubTick();
      sceneRef.current?.dispose();
      sceneRef.current = null;
      clearTimers();
      if (typeof document !== 'undefined') {
        document.body.classList.remove('mj-g-open');
      }
      spaceLoop.setHeroCoversOverlay(false);
    };
  }, []);

  // React to open / finishing transitions
  useEffect(() => {
    const st = stateRef.current;
    const scene = sceneRef.current;

    if (isOpen) {
      if (!st.open) {
        clearTimers();
        st.open = true;
        st.finishing = isFinishing;
        st.phaseState = isFinishing ? 'finishing' : 'loading';
        st.progress = 0;
        st.elapsed = 0;
        if (scene) {
          scene.reset();
          scene.resize();
          scene.active = true;
        }
        spaceLoop.setHeroCoversOverlay(true);
        spaceLoop.wake();
        if (typeof document !== 'undefined') {
          document.body.classList.add('mj-g-open');
        }
        syncBarDom();
      } else {
        st.finishing = isFinishing;
        if (isFinishing && st.phaseState === 'loading') {
          st.phaseState = 'finishing';
        }
      }
    } else if (st.open) {
      st.open = false;
      st.finishing = false;
      st.phaseState = 'idle';
      clearTimers();
      spaceLoop.setHeroCoversOverlay(false);
      if (typeof document !== 'undefined') {
        document.body.classList.remove('mj-g-open');
      }
      st.hideSceneTimer = window.setTimeout(() => {
        if (sceneRef.current && !stateRef.current.open) {
          sceneRef.current.active = false;
        }
      }, 650);
    }
  }, [isOpen, isFinishing]);

  return (
    <div
      className={`mj-global-loader ${isOpen ? 'show' : ''} ${
        fullScreen ? '' : 'rounded-2xl !position-relative !w-full !h-[420px]'
      } ${className}`}
      role="dialog"
      aria-modal={fullScreen ? 'true' : undefined}
      aria-hidden={!isOpen}
      aria-busy={isOpen}
      aria-label={statusMessage ? `Memuat MoraJaws: ${statusMessage}` : 'Memuat MoraJaws'}
      data-testid="global-loading-animation"
      data-fallback={useFallback ? 'true' : 'false'}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={useFallback ? { display: 'none' } : undefined}
      />

      {useFallback && (
        <div className="mj-fb" data-testid="global-loading-fallback" aria-hidden="true">
          <MoraRocketMark
            size={120}
            orientation="upright"
            withTrail={true}
            showEngineFlame={true}
            engineState="descending"
            ariaLabel=""
          />
        </div>
      )}

      {onDismiss && isOpen && (
        <div className="mj-g-tools">
          <button
            type="button"
            className="mj-load-chip"
            onClick={onDismiss}
            aria-label="Tutup tampilan pemuatan"
          >
            ✕
          </button>
        </div>
      )}

      <div className="mj-g-ui">
        <div className="mj-g-title" aria-hidden="true">
          <span className="mj-g-title-mora">Mora</span>
          <span className="mj-g-title-jaws bg-clip-text text-transparent">Jaws</span>
        </div>
        {statusMessage && (
          <span className="sr-only" aria-live="polite">
            {statusMessage}
          </span>
        )}
        <div
          ref={barRef}
          className="mj-g-bar-wrap"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={0}
          aria-label="Progres pemuatan"
        >
          <div ref={pillBarRef} className="mj-pill-bar">
            <div className="mj-pill-track">
              <div ref={fillRef} className="mj-pill-grad" />
            </div>
            <div ref={headRef} className="mj-pill-head" />
          </div>
        </div>
      </div>
    </div>
  );
};
