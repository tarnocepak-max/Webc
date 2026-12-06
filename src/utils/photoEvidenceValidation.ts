import type { SpeedTestMetadata, TechnicalPhotoSlot, TechnicalPhotoSlotKey } from '../types/index.ts';
import { PHOTO_SLOT_CONFIG } from '../constants/photoEvidenceConfig.ts';

export const MANDATORY_PHOTO_SLOT_KEYS = PHOTO_SLOT_CONFIG.filter(s => s.required).map(
  s => s.key
) as readonly TechnicalPhotoSlotKey[];

export const OPTIONAL_PHOTO_SLOT_KEYS = PHOTO_SLOT_CONFIG.filter(s => !s.required).map(
  s => s.key
) as readonly TechnicalPhotoSlotKey[];

export const ALL_PHOTO_SLOT_KEYS = PHOTO_SLOT_CONFIG.map(
  s => s.key
) as readonly TechnicalPhotoSlotKey[];

export interface MandatoryPhotoSlotDescriptor {
  slotKey: TechnicalPhotoSlotKey;
  order: number;
  label: string;
  title: string;
}

export const MANDATORY_PHOTO_SLOT_DESCRIPTORS: readonly MandatoryPhotoSlotDescriptor[] =
  PHOTO_SLOT_CONFIG.filter(s => s.required).map((s, idx) => ({
    slotKey: s.key,
    order: s.mandatoryOrder ?? idx + 1,
    label: s.mandatoryLabel ?? `Bukti Foto Fisik No. ${idx + 1}`,
    title: s.title
  }));

const ALLOWED_SLOT_KEY_SET = new Set<string>(ALL_PHOTO_SLOT_KEYS);
const MANDATORY_SLOT_KEY_SET = new Set<string>(MANDATORY_PHOTO_SLOT_KEYS);

export const REQUIRED_MANDATORY_PHOTO_COUNT = MANDATORY_PHOTO_SLOT_KEYS.length;
export const TOTAL_PHOTO_SLOT_COUNT = ALL_PHOTO_SLOT_KEYS.length;

export interface SlotUploadStateInput {
  status?: 'uploading' | 'failed' | string;
}

export interface PhotoEvidenceEvaluation {
  mandatoryCount: number;
  requiredMandatoryCount: number;
  optionalCount: number;
  verifiedTotalCount: number;
  totalSlotCount: number;
  isMandatoryComplete: boolean;
  mandatorySlots: TechnicalPhotoSlot[];
  optionalSlots: TechnicalPhotoSlot[];
  verifiedSlots: TechnicalPhotoSlot[];
  missingMandatorySlots: MandatoryPhotoSlotDescriptor[];
  missingMandatorySummary: string;
  verifiedByKey: Partial<Record<TechnicalPhotoSlotKey, boolean>>;
  uploadingCount: number;
  uploadingSlotKeys: TechnicalPhotoSlotKey[];
  failedCount: number;
  failedSlotKeys: TechnicalPhotoSlotKey[];
  pendingOfflineCount: number;
  pendingOfflineSlotKeys: TechnicalPhotoSlotKey[];
  unpersistedPreviewCount: number;
  unpersistedPreviewSlotKeys: TechnicalPhotoSlotKey[];
}

export type PhotoEvidenceFailureReason =
  | 'NONE'
  | 'UPLOAD_IN_PROGRESS'
  | 'MANDATORY_MISSING'
  | 'UPLOAD_FAILED'
  | 'UNSUCCESS_MIN_NOT_MET';

/**
 * Validates that a photo URL points to an actual persisted storage endpoint or HTTP(S) object URL,
 * never a local data URI, blob URI, or empty placeholder.
 */
export function isPersistedStoragePhotoUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const url = rawUrl.trim();
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.startsWith('data:') || lower.startsWith('blob:') || lower.startsWith('javascript:')) {
    return false;
  }
  return (
    url.startsWith('/api/storage/') ||
    url.includes('/api/storage/public/') ||
    url.startsWith('/uploads/') ||
    lower.startsWith('https://') ||
    lower.startsWith('http://')
  );
}

/**
 * Authoritative single-source check determining whether a photo slot represents
 * a successfully uploaded and server-persisted evidence photo.
 */
export function isVerifiedPersistedPhotoSlot(
  slot: unknown,
  runtimeUploadState?: SlotUploadStateInput | null
): slot is TechnicalPhotoSlot {
  if (!slot || typeof slot !== 'object') return false;
  const s = slot as Partial<TechnicalPhotoSlot> & Record<string, any>;
  const slotKey = typeof s.slotKey === 'string' ? s.slotKey.trim() : '';
  if (!slotKey || !ALLOWED_SLOT_KEY_SET.has(slotKey)) return false;

  if (
    runtimeUploadState?.status === 'uploading' ||
    runtimeUploadState?.status === 'failed' ||
    runtimeUploadState?.status === 'pending_offline'
  ) {
    return false;
  }

  if (
    s.uploadStatus === 'uploading' ||
    s.uploadStatus === 'failed' ||
    s.uploadStatus === 'pending_offline'
  ) {
    return false;
  }

  if (!isPersistedStoragePhotoUrl(s.url)) {
    return false;
  }

  const hasStoragePath = typeof s.storagePath === 'string' && s.storagePath.trim().length > 0;
  const hasUploadedAt = typeof s.uploadedAt === 'string' && s.uploadedAt.trim().length > 0;
  return hasStoragePath || hasUploadedAt;
}

function resolveSlotStateBucket(
  slot: Partial<TechnicalPhotoSlot> | null | undefined,
  runtimeState?: SlotUploadStateInput | null
): 'verified' | 'uploading' | 'failed' | 'pending_offline' | 'unpersisted_preview' | 'empty' {
  const rt = runtimeState?.status;
  if (rt === 'uploading') return 'uploading';
  if (rt === 'failed') return 'failed';
  if (rt === 'pending_offline') return 'pending_offline';

  if (!slot) return 'empty';
  const uploadStatus = slot.uploadStatus;
  if (uploadStatus === 'uploading') return 'uploading';
  if (uploadStatus === 'failed') return 'failed';
  if (uploadStatus === 'pending_offline') return 'pending_offline';

  if (isVerifiedPersistedPhotoSlot(slot, runtimeState)) {
    return 'verified';
  }
  if (typeof slot.url === 'string' && slot.url.trim().length > 0) {
    return 'unpersisted_preview';
  }
  return 'empty';
}

/**
 * Normalizes either a photoSlots array or a Record<PhotoSlotKey, TechnicalPhotoSlot | null>
 * into a deduplicated map keyed by canonical slotKey, then evaluates mandatory and optional
 * completion strictly using server-persisted evidence rules driven by PHOTO_SLOT_CONFIG.
 */
export function evaluatePhotoEvidenceCompleteness(
  slotsInput:
    | ReadonlyArray<TechnicalPhotoSlot | null | undefined>
    | Partial<Record<string, TechnicalPhotoSlot | null | undefined>>
    | null
    | undefined,
  runtimeUploadState?: Partial<Record<string, SlotUploadStateInput | undefined>> | null
): PhotoEvidenceEvaluation {
  const rawByKey = new Map<TechnicalPhotoSlotKey, TechnicalPhotoSlot>();
  const verifiedMap = new Map<TechnicalPhotoSlotKey, TechnicalPhotoSlot>();

  const considerSlot = (candidate: unknown, fallbackKey?: string) => {
    if (!candidate || typeof candidate !== 'object') return;
    const raw = candidate as TechnicalPhotoSlot & Record<string, any>;
    const key = (
      typeof raw.slotKey === 'string' && raw.slotKey.trim()
        ? raw.slotKey.trim()
        : fallbackKey || ''
    ) as TechnicalPhotoSlotKey;
    if (!key || !ALLOWED_SLOT_KEY_SET.has(key)) return;
    const normalizedSlot: TechnicalPhotoSlot = raw.slotKey === key ? raw : { ...raw, slotKey: key };

    // Track latest raw slot per key for uploading/failed/preview inspection
    const prevRaw = rawByKey.get(key);
    if (!prevRaw) {
      rawByKey.set(key, normalizedSlot);
    } else {
      const prevTs = prevRaw.uploadedAt
        ? Date.parse(prevRaw.uploadedAt)
        : prevRaw.capturedAtIso
        ? Date.parse(prevRaw.capturedAtIso)
        : 0;
      const nextTs = normalizedSlot.uploadedAt
        ? Date.parse(normalizedSlot.uploadedAt)
        : normalizedSlot.capturedAtIso
        ? Date.parse(normalizedSlot.capturedAtIso)
        : 0;
      if (Number.isFinite(nextTs) && (!Number.isFinite(prevTs) || nextTs >= prevTs)) {
        rawByKey.set(key, normalizedSlot);
      } else if (!prevRaw.uploadedAt && !normalizedSlot.uploadedAt) {
        rawByKey.set(key, normalizedSlot);
      }
    }

    const runtimeState = runtimeUploadState ? runtimeUploadState[key] : undefined;
    if (!isVerifiedPersistedPhotoSlot(normalizedSlot, runtimeState)) {
      return;
    }
    const existing = verifiedMap.get(key);
    if (!existing) {
      verifiedMap.set(key, normalizedSlot);
      return;
    }
    // Prefer newer uploadedAt timestamp if duplicates exist
    const existingTs = existing.uploadedAt ? Date.parse(existing.uploadedAt) : 0;
    const nextTs = normalizedSlot.uploadedAt ? Date.parse(normalizedSlot.uploadedAt) : 0;
    if (Number.isFinite(nextTs) && (!Number.isFinite(existingTs) || nextTs >= existingTs)) {
      verifiedMap.set(key, normalizedSlot);
    }
  };

  if (Array.isArray(slotsInput)) {
    for (const item of slotsInput) {
      considerSlot(item);
    }
  } else if (slotsInput && typeof slotsInput === 'object') {
    for (const [k, v] of Object.entries(slotsInput)) {
      considerSlot(v, k);
    }
  }

  const uploadingSlotKeys: TechnicalPhotoSlotKey[] = [];
  const failedSlotKeys: TechnicalPhotoSlotKey[] = [];
  const pendingOfflineSlotKeys: TechnicalPhotoSlotKey[] = [];
  const unpersistedPreviewSlotKeys: TechnicalPhotoSlotKey[] = [];

  for (const key of ALL_PHOTO_SLOT_KEYS) {
    const slot = verifiedMap.get(key) || rawByKey.get(key);
    const runtimeState = runtimeUploadState ? runtimeUploadState[key] : undefined;
    const bucket = resolveSlotStateBucket(slot, runtimeState);
    if (bucket === 'uploading') uploadingSlotKeys.push(key);
    else if (bucket === 'failed') failedSlotKeys.push(key);
    else if (bucket === 'pending_offline') pendingOfflineSlotKeys.push(key);
    else if (bucket === 'unpersisted_preview') unpersistedPreviewSlotKeys.push(key);
  }

  const mandatorySlots: TechnicalPhotoSlot[] = [];
  const missingMandatorySlots: MandatoryPhotoSlotDescriptor[] = [];
  const verifiedByKey: Partial<Record<TechnicalPhotoSlotKey, boolean>> = {};

  for (const desc of MANDATORY_PHOTO_SLOT_DESCRIPTORS) {
    const slot = verifiedMap.get(desc.slotKey);
    if (slot) {
      mandatorySlots.push(slot);
      verifiedByKey[desc.slotKey] = true;
    } else {
      missingMandatorySlots.push(desc);
      verifiedByKey[desc.slotKey] = false;
    }
  }

  const optionalSlots: TechnicalPhotoSlot[] = [];
  for (const optKey of OPTIONAL_PHOTO_SLOT_KEYS) {
    const slot = verifiedMap.get(optKey);
    if (slot) {
      optionalSlots.push(slot);
      verifiedByKey[optKey] = true;
    } else {
      verifiedByKey[optKey] = false;
    }
  }

  const verifiedSlots = [...mandatorySlots, ...optionalSlots];
  const missingMandatorySummary = missingMandatorySlots
    .map(m => `${m.label} (${m.title})`)
    .join(', ');

  return {
    mandatoryCount: mandatorySlots.length,
    requiredMandatoryCount: REQUIRED_MANDATORY_PHOTO_COUNT,
    optionalCount: optionalSlots.length,
    verifiedTotalCount: verifiedSlots.length,
    totalSlotCount: TOTAL_PHOTO_SLOT_COUNT,
    isMandatoryComplete: mandatorySlots.length === MANDATORY_PHOTO_SLOT_KEYS.length,
    mandatorySlots,
    optionalSlots,
    verifiedSlots,
    missingMandatorySlots,
    missingMandatorySummary,
    verifiedByKey,
    uploadingCount: uploadingSlotKeys.length,
    uploadingSlotKeys,
    failedCount: failedSlotKeys.length,
    failedSlotKeys,
    pendingOfflineCount: pendingOfflineSlotKeys.length,
    pendingOfflineSlotKeys,
    unpersistedPreviewCount: unpersistedPreviewSlotKeys.length,
    unpersistedPreviewSlotKeys
  };
}

export const MIN_COMPLETED_PHOTO_EVIDENCE = REQUIRED_MANDATORY_PHOTO_COUNT;
export const MIN_UNSUCCESS_PHOTO_EVIDENCE = Math.max(4, REQUIRED_MANDATORY_PHOTO_COUNT);

export function isMandatoryPhotoSlotKey(slotKey: unknown): boolean {
  return typeof slotKey === 'string' && MANDATORY_SLOT_KEY_SET.has(slotKey.trim());
}

export function isUnsuccessCanonicalStatus(rawStatus: unknown): boolean {
  const s = String(rawStatus || '').trim().toUpperCase();
  if (!s) return false;
  return (
    s === 'PENDING' ||
    s === 'RESCHEDULE' ||
    s === 'CANCEL' ||
    s.includes('PENDING') ||
    s.includes('RESCHEDULE') ||
    s.includes('RESCH') ||
    s.includes('CANCEL') ||
    s.includes('BATAL') ||
    s.includes('TERTUNDA') ||
    s.includes('KENDALA') ||
    s.includes('FAILED')
  );
}

export function buildPhotoEvidenceIncompleteErrorMessage(evaluation: PhotoEvidenceEvaluation): string {
  if (evaluation.isMandatoryComplete) {
    return '';
  }
  const missingFallback = MANDATORY_PHOTO_SLOT_DESCRIPTORS.map(d => `#${d.order}`).join(', ');
  const missingText = evaluation.missingMandatorySummary || `Foto Wajib ${missingFallback}`;
  const extraHint =
    evaluation.optionalCount > 0
      ? ' Catatan: foto tambahan pada slot opsional tidak dapat menggantikan slot foto wajib.'
      : '';
  return `Check-Out ditolak: Wajib mengunggah ${evaluation.requiredMandatoryCount} foto bukti wajib (${missingText} belum terunggah & terverifikasi di server; saat ini Wajib ${evaluation.mandatoryCount}/${evaluation.requiredMandatoryCount}, Total ${evaluation.verifiedTotalCount}/${evaluation.totalSlotCount}).${extraHint}`;
}

export function buildUnsuccessPhotoEvidenceIncompleteErrorMessage(
  evaluation: PhotoEvidenceEvaluation
): string {
  if (evaluation.isMandatoryComplete && evaluation.verifiedTotalCount >= MIN_UNSUCCESS_PHOTO_EVIDENCE) {
    return '';
  }
  const baseMessage = `Laporan Unsuccess membutuhkan minimal ${MIN_UNSUCCESS_PHOTO_EVIDENCE} foto evidence, termasuk seluruh foto wajib.`;
  if (!evaluation.isMandatoryComplete) {
    const missingFallback = MANDATORY_PHOTO_SLOT_DESCRIPTORS.map(d => `#${d.order}`).join(', ');
    const missingText = evaluation.missingMandatorySummary || `Foto Wajib ${missingFallback}`;
    return `${baseMessage} Kurang foto wajib: ${missingText} (Wajib ${evaluation.mandatoryCount}/${evaluation.requiredMandatoryCount}, Foto Valid: ${evaluation.verifiedTotalCount}/${evaluation.totalSlotCount}).`;
  }
  const previewOrOfflineNote =
    evaluation.pendingOfflineCount + evaluation.unpersistedPreviewCount > 0
      ? ` ${evaluation.pendingOfflineCount + evaluation.unpersistedPreviewCount} foto pratinjau/offline belum terunggah ke server.`
      : '';
  const neededOptional = Math.max(1, MIN_UNSUCCESS_PHOTO_EVIDENCE - evaluation.mandatoryCount);
  return `${baseMessage} Foto wajib sudah ${evaluation.mandatoryCount}/${evaluation.requiredMandatoryCount}, lengkapi minimal ${neededOptional} foto tambahan pada slot opsional hingga minimal ${MIN_UNSUCCESS_PHOTO_EVIDENCE} foto valid terunggah (Foto Valid: ${evaluation.verifiedTotalCount}/${evaluation.totalSlotCount}).${previewOrOfflineNote}`;
}

export interface ReportPhotoEvidenceRequirementResult {
  isReady: boolean;
  isUnsuccess: boolean;
  requiredTotalCount: number;
  evaluation: PhotoEvidenceEvaluation;
  failureReason: PhotoEvidenceFailureReason;
  errorTitle: string;
  errorMessage: string;
}

export function evaluateReportPhotoEvidenceRequirement(
  slotsInput:
    | ReadonlyArray<TechnicalPhotoSlot | null | undefined>
    | Partial<Record<string, TechnicalPhotoSlot | null | undefined>>
    | null
    | undefined,
  reportStatus: unknown,
  runtimeUploadState?: Partial<Record<string, SlotUploadStateInput | undefined>> | null
): ReportPhotoEvidenceRequirementResult {
  const evaluation = evaluatePhotoEvidenceCompleteness(slotsInput, runtimeUploadState);
  const isUnsuccess = isUnsuccessCanonicalStatus(reportStatus);
  const requiredTotalCount = isUnsuccess
    ? MIN_UNSUCCESS_PHOTO_EVIDENCE
    : MIN_COMPLETED_PHOTO_EVIDENCE;

  // C. Foto Masih Upload (tunggu seluruh upload selesai sebelum validasi final/submit)
  if (evaluation.uploadingCount > 0) {
    return {
      isReady: false,
      isUnsuccess,
      requiredTotalCount,
      evaluation,
      failureReason: 'UPLOAD_IN_PROGRESS',
      errorTitle: 'Foto Masih Upload',
      errorMessage: `Masih ada ${evaluation.uploadingCount} foto yang sedang diunggah ke server (Foto Wajib: ${evaluation.mandatoryCount}/${evaluation.requiredMandatoryCount}, Foto Valid: ${evaluation.verifiedTotalCount}/${evaluation.totalSlotCount}). Tunggu hingga proses upload selesai sebelum menyimpan laporan.`
    };
  }

  // A. Foto Wajib Belum Lengkap
  if (!evaluation.isMandatoryComplete) {
    return {
      isReady: false,
      isUnsuccess,
      requiredTotalCount,
      evaluation,
      failureReason: 'MANDATORY_MISSING',
      errorTitle: 'Foto Wajib Belum Lengkap',
      errorMessage: isUnsuccess
        ? buildUnsuccessPhotoEvidenceIncompleteErrorMessage(evaluation)
        : buildPhotoEvidenceIncompleteErrorMessage(evaluation)
    };
  }

  // D. Upload Gagal (ada foto gagal upload yang perlu retry/dibersihkan)
  if (evaluation.failedCount > 0) {
    return {
      isReady: false,
      isUnsuccess,
      requiredTotalCount,
      evaluation,
      failureReason: 'UPLOAD_FAILED',
      errorTitle: 'Upload Foto Gagal',
      errorMessage: `Terdapat ${evaluation.failedCount} foto yang gagal diunggah dan belum tersimpan di server (Foto Wajib: ${evaluation.mandatoryCount}/${evaluation.requiredMandatoryCount}, Foto Valid: ${evaluation.verifiedTotalCount}/${evaluation.totalSlotCount}). Tekan Retry untuk mengunggah ulang atau hapus draft foto gagal.`
    };
  }

  // B. Foto Evidence Minimum Belum Terpenuhi (mandatory lengkap, tetapi Unsuccess total valid < MIN_UNSUCCESS_PHOTO_EVIDENCE)
  if (isUnsuccess && evaluation.verifiedTotalCount < MIN_UNSUCCESS_PHOTO_EVIDENCE) {
    return {
      isReady: false,
      isUnsuccess,
      requiredTotalCount,
      evaluation,
      failureReason: 'UNSUCCESS_MIN_NOT_MET',
      errorTitle: 'Foto Evidence Minimum Belum Terpenuhi',
      errorMessage: buildUnsuccessPhotoEvidenceIncompleteErrorMessage(evaluation)
    };
  }

  return {
    isReady: true,
    isUnsuccess,
    requiredTotalCount,
    evaluation,
    failureReason: 'NONE',
    errorTitle: '',
    errorMessage: ''
  };
}

export interface SpeedTestValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: SpeedTestMetadata;
}

/**
 * Validates SpeedTest numeric metadata (Download Mbps, Upload Mbps, Ping ms).
 * - Positive finite numbers (> 0), decimals allowed.
 * - Empty values are allowed when the SpeedTest slot is configured as optional.
 */
export function validateSpeedTestMetadata(
  raw: unknown,
  options?: { required?: boolean }
): SpeedTestValidationResult {
  const isRequired = Boolean(options?.required);
  if (raw === undefined || raw === null || raw === '') {
    return isRequired
      ? { valid: false, error: 'Nilai Download, Upload, dan Ping SpeedTest wajib diisi.' }
      : { valid: true };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Format metadata SpeedTest tidak valid.' };
  }
  const obj = raw as Record<string, unknown>;
  const fields: Array<{ key: keyof SpeedTestMetadata; label: string }> = [
    { key: 'downloadMbps', label: 'Download (Mbps)' },
    { key: 'uploadMbps', label: 'Upload (Mbps)' },
    { key: 'pingMs', label: 'Ping (ms)' }
  ];

  const sanitized: SpeedTestMetadata = {};
  for (const { key, label } of fields) {
    const val = obj[key];
    if (val === undefined || val === null || val === '') {
      if (isRequired) {
        return { valid: false, error: `${label} pada Capture SpeedTest wajib diisi.` };
      }
      continue;
    }
    const normalizedStr = typeof val === 'string' ? val.replace(',', '.').trim() : val;
    const num = typeof normalizedStr === 'number' ? normalizedStr : Number(normalizedStr);
    if (!Number.isFinite(num) || num <= 0) {
      return {
        valid: false,
        error: `${label} harus berupa angka positif lebih dari 0.`
      };
    }
    sanitized[key] = Math.round(num * 100) / 100;
  }

  return {
    valid: true,
    sanitized: Object.keys(sanitized).length > 0 ? sanitized : undefined
  };
}
