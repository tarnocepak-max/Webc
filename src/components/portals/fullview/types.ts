import { TechnicalPhotoSlot, TechnicalPhotoSlotKey } from '../../../types/index.ts';
import {
  PHOTO_SLOT_CONFIG,
  type PhotoSlotConfigItem,
  type PhotoSlotFieldKey,
  type PhotoSlotIconKey
} from '../../../constants/photoEvidenceConfig';
import { CapturedPhotoPayload } from '../../camera/GeoTagCameraModal';

export type PhotoSlotKey = TechnicalPhotoSlotKey;

export type PhotoSlotDefinition = PhotoSlotConfigItem;
export type { PhotoSlotFieldKey, PhotoSlotIconKey };

export interface SlotUploadMeta {
  status: 'uploading' | 'failed';
  error?: string;
  pendingPayload?: CapturedPhotoPayload;
}

/**
 * Ordered SOP Bukti Foto Fisik + configurable Capture SpeedTest slot,
 * derived dynamically from PHOTO_SLOT_CONFIG.
 */
export const PHOTO_SLOT_DEFINITIONS: PhotoSlotDefinition[] = (() => {
  let mandatoryCounter = 0;
  return PHOTO_SLOT_CONFIG.map(item => {
    if (item.required) {
      mandatoryCounter += 1;
      return {
        ...item,
        mandatoryOrder: item.mandatoryOrder ?? mandatoryCounter,
        mandatoryLabel: item.mandatoryLabel ?? `Bukti Foto Fisik No. ${mandatoryCounter}`
      };
    }
    return {
      ...item,
      mandatoryOrder: undefined,
      mandatoryLabel: undefined
    };
  });
})();

export type PhotoSlotsRecord = Record<PhotoSlotKey, TechnicalPhotoSlot | null>;

export function createEmptyPhotoSlotsMap(): PhotoSlotsRecord {
  const record = {} as PhotoSlotsRecord;
  for (const def of PHOTO_SLOT_DEFINITIONS) {
    record[def.slotKey] = null;
  }
  return record;
}
