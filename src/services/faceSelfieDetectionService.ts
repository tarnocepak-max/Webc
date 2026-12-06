// ==============================================================================
// MORAJAWS LOCAL BROWSER AI FACE SELFIE DETECTION SERVICE
// - Runs locally in browser via @mediapipe/tasks-vision (BlazeFace WASM)
// - Detection ONLY: NO facial recognition, NO biometric templates, NO video upload
// - Pure state-machine evaluator ensures unit-testable capture rules:
//   * exactly 1 face
//   * centered and properly sized face box
//   * adequate frame luminance
//   * ~1 second (1000ms) continuous stability -> auto-capture (no countdown/button)
// ==============================================================================

export interface NormalizedFaceBox {
  originX: number; // pixel or normalized coordinate
  originY: number;
  width: number;
  height: number;
  confidence?: number;
}

export type FaceSelfieValidationStatus =
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'LOW_LIGHT'
  | 'OFF_CENTER'
  | 'TOO_SMALL'
  | 'TOO_CLOSE'
  | 'MOVING'
  | 'STABILIZING'
  | 'READY_TO_CAPTURE';

export interface FaceStabilityState {
  stableSinceMs: number | null;
  anchorCenterX: number | null;
  anchorCenterY: number | null;
  anchorSizeRatio: number | null;
}

export interface EvaluateFaceFrameInput {
  detections: NormalizedFaceBox[];
  averageLuminance: number; // 0..255
  frameWidth: number;
  frameHeight: number;
  stabilityState: FaceStabilityState;
  nowMs: number;
  requiredStableMs?: number;
  minLuminance?: number;
}

export interface EvaluateFaceFrameResult {
  status: FaceSelfieValidationStatus;
  readyToAutoCapture: boolean;
  progress01: number;
  feedbackMessage: string;
  isWarning: boolean;
  nextStabilityState: FaceStabilityState;
}

export const INITIAL_FACE_STABILITY_STATE: FaceStabilityState = {
  stableSinceMs: null,
  anchorCenterX: null,
  anchorCenterY: null,
  anchorSizeRatio: null
};

export const DEFAULT_REQUIRED_STABLE_MS = 1000;
export const DEFAULT_MIN_LUMINANCE = 48;

export function resetFaceStabilityState(): FaceStabilityState {
  return {
    stableSinceMs: null,
    anchorCenterX: null,
    anchorCenterY: null,
    anchorSizeRatio: null
  };
}

/**
 * Pure deterministic face-frame condition evaluator.
 * Rejects 0 faces, >1 faces, poor lighting, poorly framed faces, and motion;
 * triggers automatic capture after `requiredStableMs` (~1000ms) of continuous stability.
 */
export function evaluateFaceFrameConditions(
  input: EvaluateFaceFrameInput
): EvaluateFaceFrameResult {
  const requiredStableMs = input.requiredStableMs ?? DEFAULT_REQUIRED_STABLE_MS;
  const minLuminance = input.minLuminance ?? DEFAULT_MIN_LUMINANCE;
  const frameW = Math.max(1, input.frameWidth);
  const frameH = Math.max(1, input.frameHeight);
  const detections = Array.isArray(input.detections) ? input.detections : [];

  if (detections.length === 0) {
    return {
      status: 'NO_FACE',
      readyToAutoCapture: false,
      progress01: 0,
      feedbackMessage: 'Wajah belum terdeteksi. Arahkan kamera ke wajah Anda.',
      isWarning: false,
      nextStabilityState: resetFaceStabilityState()
    };
  }

  if (detections.length > 1) {
    return {
      status: 'MULTIPLE_FACES',
      readyToAutoCapture: false,
      progress01: 0,
      feedbackMessage: 'Terdeteksi lebih dari 1 wajah. Pastikan hanya wajah Anda di kamera.',
      isWarning: true,
      nextStabilityState: resetFaceStabilityState()
    };
  }

  if (!Number.isFinite(input.averageLuminance) || input.averageLuminance < minLuminance) {
    return {
      status: 'LOW_LIGHT',
      readyToAutoCapture: false,
      progress01: 0,
      feedbackMessage: 'Pencahayaan terlalu gelap. Cari tempat dengan cahaya lebih terang.',
      isWarning: true,
      nextStabilityState: resetFaceStabilityState()
    };
  }

  const box = detections[0];
  const centerXNorm = (box.originX + box.width / 2) / frameW;
  const centerYNorm = (box.originY + box.height / 2) / frameH;
  const widthRatio = box.width / frameW;
  const heightRatio = box.height / frameH;
  const sizeRatio = Math.max(widthRatio, heightRatio);

  if (sizeRatio < 0.2) {
    return {
      status: 'TOO_SMALL',
      readyToAutoCapture: false,
      progress01: 0,
      feedbackMessage: 'Dekatkan wajah ke kamera agar terlihat lebih jelas.',
      isWarning: true,
      nextStabilityState: resetFaceStabilityState()
    };
  }

  if (sizeRatio > 0.88) {
    return {
      status: 'TOO_CLOSE',
      readyToAutoCapture: false,
      progress01: 0,
      feedbackMessage: 'Posisi wajah terlalu dekat. Mundurkan sedikit kamera.',
      isWarning: true,
      nextStabilityState: resetFaceStabilityState()
    };
  }

  // Keep face inside comfortable center region & away from clipped frame edges
  const leftNorm = box.originX / frameW;
  const rightNorm = (box.originX + box.width) / frameW;
  const topNorm = box.originY / frameH;
  const bottomNorm = (box.originY + box.height) / frameH;

  const isOffCenter =
    centerXNorm < 0.28 ||
    centerXNorm > 0.72 ||
    centerYNorm < 0.24 ||
    centerYNorm > 0.76 ||
    leftNorm < 0.02 ||
    rightNorm > 0.98 ||
    topNorm < 0.02 ||
    bottomNorm > 0.98;

  if (isOffCenter) {
    return {
      status: 'OFF_CENTER',
      readyToAutoCapture: false,
      progress01: 0,
      feedbackMessage: 'Posisikan wajah Anda tepat di tengah bingkai oval.',
      isWarning: true,
      nextStabilityState: resetFaceStabilityState()
    };
  }

  const prev = input.stabilityState || INITIAL_FACE_STABILITY_STATE;
  if (
    prev.stableSinceMs === null ||
    prev.anchorCenterX === null ||
    prev.anchorCenterY === null ||
    prev.anchorSizeRatio === null
  ) {
    return {
      status: 'STABILIZING',
      readyToAutoCapture: false,
      progress01: 0.08,
      feedbackMessage: 'Wajah terdeteksi. Tahan posisi sejenak...',
      isWarning: false,
      nextStabilityState: {
        stableSinceMs: input.nowMs,
        anchorCenterX: centerXNorm,
        anchorCenterY: centerYNorm,
        anchorSizeRatio: sizeRatio
      }
    };
  }

  const deltaX = Math.abs(centerXNorm - prev.anchorCenterX);
  const deltaY = Math.abs(centerYNorm - prev.anchorCenterY);
  const deltaSize = Math.abs(sizeRatio - prev.anchorSizeRatio);

  if (deltaX > 0.055 || deltaY > 0.055 || deltaSize > 0.075) {
    return {
      status: 'MOVING',
      readyToAutoCapture: false,
      progress01: 0,
      feedbackMessage: 'Gerakan terdeteksi. Tahan posisi wajah agar stabil...',
      isWarning: true,
      nextStabilityState: {
        stableSinceMs: input.nowMs,
        anchorCenterX: centerXNorm,
        anchorCenterY: centerYNorm,
        anchorSizeRatio: sizeRatio
      }
    };
  }

  const elapsedMs = Math.max(0, input.nowMs - prev.stableSinceMs);
  const progress01 = Math.min(1, elapsedMs / Math.max(1, requiredStableMs));

  if (elapsedMs >= requiredStableMs) {
    return {
      status: 'READY_TO_CAPTURE',
      readyToAutoCapture: true,
      progress01: 1,
      feedbackMessage: 'Wajah stabil terverifikasi. Mengambil foto otomatis...',
      isWarning: false,
      nextStabilityState: {
        stableSinceMs: prev.stableSinceMs,
        anchorCenterX: prev.anchorCenterX,
        anchorCenterY: prev.anchorCenterY,
        anchorSizeRatio: prev.anchorSizeRatio
      }
    };
  }

  return {
    status: 'STABILIZING',
    readyToAutoCapture: false,
    progress01,
    feedbackMessage: 'Wajah terverifikasi. Tahan posisi sebentar...',
    isWarning: false,
    nextStabilityState: {
      stableSinceMs: prev.stableSinceMs,
      anchorCenterX: prev.anchorCenterX * 0.8 + centerXNorm * 0.2,
      anchorCenterY: prev.anchorCenterY * 0.8 + centerYNorm * 0.2,
      anchorSizeRatio: prev.anchorSizeRatio * 0.8 + sizeRatio * 0.2
    }
  };
}

/**
 * Computes average perceptual luminance (0..255) across the center 60% of a canvas frame.
 */
export function computeCanvasCenterLuminance(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): number {
  if (width < 4 || height < 4) return 0;
  const cropX = Math.floor(width * 0.2);
  const cropY = Math.floor(height * 0.2);
  const cropW = Math.max(4, Math.floor(width * 0.6));
  const cropH = Math.max(4, Math.floor(height * 0.6));
  const imageData = ctx.getImageData(cropX, cropY, cropW, cropH);
  const data = imageData.data;

  let totalLum = 0;
  let samples = 0;
  // Sample every 4th pixel for low CPU overhead
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    totalLum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    samples += 1;
  }
  return samples > 0 ? totalLum / samples : 0;
}

export interface LocalFaceDetectorHandle {
  detectVideoFrame: (video: HTMLVideoElement, timestampMs: number) => NormalizedFaceBox[];
  close: () => void;
}

/**
 * Initializes local MediaPipe BlazeFace detector using bundled WASM & model files under `/public/mediapipe/`.
 */
export async function createLocalFaceDetector(): Promise<LocalFaceDetectorHandle> {
  const visionModule = await import('@mediapipe/tasks-vision');
  const { FilesetResolver, FaceDetector } = visionModule;

  const wasmFileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  let detector: Awaited<ReturnType<typeof FaceDetector.createFromOptions>>;

  try {
    detector = await FaceDetector.createFromOptions(wasmFileset, {
      baseOptions: {
        modelAssetPath: '/mediapipe/models/blaze_face_short_range.tflite',
        delegate: 'GPU'
      },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.6,
      minSuppressionThreshold: 0.3
    });
  } catch {
    detector = await FaceDetector.createFromOptions(wasmFileset, {
      baseOptions: {
        modelAssetPath: '/mediapipe/models/blaze_face_short_range.tflite',
        delegate: 'CPU'
      },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.6,
      minSuppressionThreshold: 0.3
    });
  }

  return {
    detectVideoFrame(video: HTMLVideoElement, timestampMs: number): NormalizedFaceBox[] {
      const res = detector.detectForVideo(video, timestampMs);
      const list = Array.isArray(res?.detections) ? res.detections : [];
      return list
        .map(d => {
          const b = d?.boundingBox;
          if (!b) return null;
          return {
            originX: Number(b.originX || 0),
            originY: Number(b.originY || 0),
            width: Number(b.width || 0),
            height: Number(b.height || 0),
            confidence: d.categories?.[0]?.score
          } as NormalizedFaceBox;
        })
        .filter((x): x is NormalizedFaceBox => Boolean(x && x.width > 0 && x.height > 0));
    },
    close() {
      try {
        detector.close();
      } catch {}
    }
  };
}
