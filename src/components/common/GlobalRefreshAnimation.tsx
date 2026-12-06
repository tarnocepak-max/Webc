import React, { useEffect, useRef, useState } from 'react';
import { MoraRocketMark } from './branding/MoraRocketMark';
import {
  RocketScene3DInstance,
  createRocketScene3D
} from './animations/RocketScene3D';
import { spaceLoop } from './animations/SpaceScene';

export type RefreshDisplayMode = 'overlay' | 'banner';

export interface GlobalRefreshAnimationProps {
  isVisible: boolean;
  mode?: RefreshDisplayMode;
  isDone?: boolean;
  message?: string;
  subMessage?: string;
  steps?: string[];
  onDismiss?: () => void;
}

const DEFAULT_REFRESH_STEPS = [
  'Menghubungkan ke server',
  'Mengambil data terbaru',
  'Menggabungkan perubahan',
  'Memperbarui tampilan'
];

export const GlobalRefreshAnimation: React.FC<GlobalRefreshAnimationProps> = ({
  isVisible,
  mode = 'overlay',
  isDone = false,
  message = 'Refreshing data...',
  subMessage,
  steps,
  onDismiss
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<RocketScene3DInstance | null>(null);
  const [useFallback, setUseFallback] = useState(false);
  const [liveSubText, setLiveSubText] = useState<string>(
    subMessage || DEFAULT_REFRESH_STEPS[0]
  );

  const stateRef = useRef<{
    on: boolean;
    done: boolean;
    t: number;
    hideSceneTimer: number | null;
    steps: string[];
  }>({
    on: false,
    done: false,
    t: 0,
    hideSceneTimer: null,
    steps: DEFAULT_REFRESH_STEPS
  });

  stateRef.current.steps =
    steps && steps.length > 0
      ? steps
      : subMessage
      ? [subMessage, ...DEFAULT_REFRESH_STEPS.slice(1)]
      : DEFAULT_REFRESH_STEPS;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;

    void createRocketScene3D(canvas, 'mini', {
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
      if (st.on) {
        scene.reset();
        scene.calm = st.done ? 1 : 0;
        scene.resize();
        scene.active = true;
        spaceLoop.wake();
      }
    });

    const unsubTick = spaceLoop.subscribeTick(dt => {
      const st = stateRef.current;
      if (!st.on || st.done) return;
      st.t += dt;
      const list = st.steps;
      const idx = Math.floor(st.t / 1.8) % list.length;
      const dots = '.'.repeat(1 + (Math.floor(st.t * 2.5) % 3));
      const cleanBase = list[idx].replace(/\.+$/, '');
      const next = `${cleanBase}${dots}`;
      setLiveSubText(prev => (prev === next ? prev : next));
    });

    return () => {
      cancelled = true;
      if (stateRef.current.hideSceneTimer !== null) {
        window.clearTimeout(stateRef.current.hideSceneTimer);
      }
      unsubTick();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const st = stateRef.current;
    const scene = sceneRef.current;

    if (st.hideSceneTimer !== null) {
      window.clearTimeout(st.hideSceneTimer);
      st.hideSceneTimer = null;
    }

    if (isVisible) {
      const wasOff = !st.on;
      if (wasOff) {
        st.t = 0;
      }
      st.on = true;
      st.done = isDone;
      if (scene) {
        if (wasOff) {
          scene.reset();
        }
        scene.calm = isDone ? 1 : 0;
        scene.resize();
        scene.active = true;
      }
      spaceLoop.wake();
      if (isDone) {
        setLiveSubText('Semua perubahan sudah sinkron');
      } else {
        setLiveSubText(st.steps[0]);
      }
    } else {
      st.on = false;
      st.done = false;
      if (scene) {
        scene.calm = 0;
      }
      st.hideSceneTimer = window.setTimeout(() => {
        if (sceneRef.current && !stateRef.current.on) {
          sceneRef.current.active = false;
        }
      }, 500);
    }
  }, [isVisible, isDone, mode]);

  const titleText = isDone ? 'Data diperbarui' : message;
  const isBanner = mode === 'banner';

  return (
    <div
      className={`mj-global-refresh ${isBanner ? 'banner' : ''} ${
        isVisible ? 'show' : ''
      } ${isDone ? 'done' : ''}`}
      role="status"
      aria-live="polite"
      aria-hidden={!isVisible}
      data-testid="global-refresh-animation"
      data-refresh-mode={mode}
      data-fallback={useFallback ? 'true' : 'false'}
    >
      <div className="mj-r-card">
        <div className="mj-r-cv">
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            style={useFallback ? { display: 'none' } : undefined}
          />
          {useFallback && (
            <div
              className="mj-fb mj-fb-mini"
              data-testid="global-refresh-fallback"
              aria-hidden="true"
            >
              <MoraRocketMark
                size={isBanner ? 34 : 84}
                orientation="upright"
                withTrail={!isBanner}
                showEngineFlame={true}
                engineState={isDone ? 'idle' : 'descending'}
                ariaLabel=""
              />
            </div>
          )}
        </div>
        <div className="mj-r-body">
          <div className="mj-r-title">{titleText}</div>
          <div className="mj-r-sub">{liveSubText}</div>
          <div className="mj-indet" />
          {!isBanner && onDismiss && !isDone && (
            <button
              type="button"
              className="mj-load-chip"
              onClick={onDismiss}
            >
              Sembunyikan
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
