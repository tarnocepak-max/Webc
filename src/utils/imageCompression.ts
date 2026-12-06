export const ALLOWED_GALLERY_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp'
]);

export const MAX_RAW_GALLERY_BYTES = 20 * 1024 * 1024; // 20 MB raw before client resize/compression
export const MAX_COMPRESSED_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB matching server STORAGE_VALIDATION_RULES.IMAGE_REPORT
export const DEFAULT_MAX_PHOTO_EDGE = 1600;
export const DEFAULT_JPEG_QUALITY = 0.85;

export interface CompressedImageResult {
  fileData: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
}

function resolveImageMimeFromFile(file: File): string {
  const mime = String(file.type || '').trim().toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_GALLERY_MIME_TYPES.has(mime)) return mime;

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return mime;
}

function replaceExtensionWithJpg(originalName: string, fallbackBase: string): string {
  const clean = String(originalName || '').trim();
  if (!clean) return `${fallbackBase}.jpg`;
  const dotIdx = clean.lastIndexOf('.');
  const base = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  return `${base.replace(/[^a-zA-Z0-9._-]/g, '_')}.jpg`;
}

function loadImageElementFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File gambar tidak dapat dibaca atau rusak.'));
    };
    img.src = objectUrl;
  });
}

function estimateBase64Bytes(dataUrl: string): number {
  const body = dataUrl.split(',')[1] || '';
  return Math.round((body.length * 3) / 4);
}

/**
 * Validates (image/jpeg, image/png, image/webp) and compresses an image file client-side
 * using the exact same maxEdge (1600px) & JPEG quality (0.85) settings as live camera slots.
 */
export async function compressGalleryImageFile(
  file: File,
  options?: {
    maxEdge?: number;
    quality?: number;
    fallbackFileName?: string;
  }
): Promise<CompressedImageResult> {
  const resolvedMime = resolveImageMimeFromFile(file);
  if (!ALLOWED_GALLERY_MIME_TYPES.has(resolvedMime)) {
    throw new Error('Format file tidak didukung. Gunakan gambar JPEG, PNG, atau WebP.');
  }

  if (file.size <= 0) {
    throw new Error('File gambar kosong.');
  }

  if (file.size > MAX_RAW_GALLERY_BYTES) {
    throw new Error('Ukuran file terlalu besar (maksimal 20 MB sebelum kompresi).');
  }

  const maxEdge = options?.maxEdge ?? DEFAULT_MAX_PHOTO_EDGE;
  const initialQuality = options?.quality ?? DEFAULT_JPEG_QUALITY;

  const img = await loadImageElementFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Dimensi gambar tidak valid.');
  }

  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH, 1));
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser gagal memproses kanvas kompresi gambar.');
  }

  // White background avoids transparent PNG turning black in JPEG
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, 0, 0, outW, outH);

  let dataUrl = canvas.toDataURL('image/jpeg', initialQuality);
  let byteSize = estimateBase64Bytes(dataUrl);

  if (byteSize > MAX_COMPRESSED_IMAGE_BYTES) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.7);
    byteSize = estimateBase64Bytes(dataUrl);
  }
  if (byteSize > MAX_COMPRESSED_IMAGE_BYTES) {
    throw new Error('Ukuran gambar setelah kompresi masih melebihi batas maksimum 5 MB.');
  }

  return {
    fileData: dataUrl,
    fileName: replaceExtensionWithJpg(file.name, options?.fallbackFileName || `gallery_${Date.now()}`),
    fileSizeBytes: byteSize,
    mimeType: 'image/jpeg',
    width: outW,
    height: outH
  };
}
