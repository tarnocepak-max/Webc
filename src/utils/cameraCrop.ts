export interface ObjectCoverCropInput {
  videoWidth: number;
  videoHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  digitalZoomScale?: number;
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Computes the exact source rectangle visible inside an `object-cover` video element
 * (including any CSS digital zoom transform scale centered in the viewport).
 */
export function computeObjectCoverCropRect(input: ObjectCoverCropInput): CropRect {
  const videoWidth = Math.max(1, Number(input.videoWidth) || 1);
  const videoHeight = Math.max(1, Number(input.videoHeight) || 1);
  const viewportWidth = Math.max(1, Number(input.viewportWidth) || videoWidth);
  const viewportHeight = Math.max(1, Number(input.viewportHeight) || videoHeight);
  const zoom =
    typeof input.digitalZoomScale === 'number' &&
    Number.isFinite(input.digitalZoomScale) &&
    input.digitalZoomScale > 1
      ? input.digitalZoomScale
      : 1;

  const videoRatio = videoWidth / videoHeight;
  const viewRatio = viewportWidth / viewportHeight;

  let baseW = videoWidth;
  let baseH = videoHeight;

  if (videoRatio > viewRatio) {
    // Video is wider than viewport: object-cover fits height & crops left/right
    baseH = videoHeight;
    baseW = videoHeight * viewRatio;
  } else if (videoRatio < viewRatio) {
    // Video is taller than viewport: object-cover fits width & crops top/bottom
    baseW = videoWidth;
    baseH = videoWidth / viewRatio;
  }

  const sw = Math.max(1, Math.min(videoWidth, baseW / zoom));
  const sh = Math.max(1, Math.min(videoHeight, baseH / zoom));
  const sx = Math.max(0, (videoWidth - sw) / 2);
  const sy = Math.max(0, (videoHeight - sh) / 2);

  return { sx, sy, sw, sh };
}

/**
 * Captures the live `<video>` frame with 1:1 WYSIWYG parity to CSS `object-cover`,
 * digital zoom, and optional horizontal mirror (for front-facing cameras).
 */
export function drawVideoWysiwygFrame(options: {
  video: HTMLVideoElement;
  viewportEl?: HTMLElement | null;
  digitalZoomScale?: number;
  mirrorHorizontal?: boolean;
  maxEdge?: number;
}): { canvas: HTMLCanvasElement; width: number; height: number } | null {
  const {
    video,
    viewportEl,
    digitalZoomScale = 1,
    mirrorHorizontal = false,
    maxEdge = 1600
  } = options;

  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) return null;

  const rect = viewportEl?.getBoundingClientRect();
  const vpW = rect && rect.width > 0 ? rect.width : video.clientWidth || srcW;
  const vpH = rect && rect.height > 0 ? rect.height : video.clientHeight || srcH;

  const crop = computeObjectCoverCropRect({
    videoWidth: srcW,
    videoHeight: srcH,
    viewportWidth: vpW,
    viewportHeight: vpH,
    digitalZoomScale
  });

  const scale = Math.min(1, maxEdge / Math.max(crop.sw, crop.sh, 1));
  const outW = Math.max(240, Math.round(crop.sw * scale));
  const outH = Math.max(240, Math.round(crop.sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (mirrorHorizontal) {
    ctx.save();
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);
    ctx.restore();
  } else {
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);
  }

  return { canvas, width: outW, height: outH };
}

/**
 * Converts a base64 JPEG data URL returned by the live camera canvas into a `File`
 * suitable for direct multipart upload without touching `<input type="file">`.
 */
export function dataUrlToJpegFile(dataUrl: string, fileName: string): File {
  const parts = String(dataUrl || '').split(',');
  const header = parts[0] || 'data:image/jpeg;base64';
  const base64 = parts[1] || '';
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch?.[1] || 'image/jpeg';

  let bytes: Uint8Array<ArrayBuffer>;
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const buffer = new ArrayBuffer(binary.length);
    bytes = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else {
    const nodeBuf = Buffer.from(base64, 'base64');
    const buffer = new ArrayBuffer(nodeBuf.byteLength);
    bytes = new Uint8Array(buffer);
    bytes.set(nodeBuf);
  }

  const safeName = fileName.trim() || `camera_${Date.now()}.jpg`;
  return new File([bytes], safeName, { type: mimeType });
}

