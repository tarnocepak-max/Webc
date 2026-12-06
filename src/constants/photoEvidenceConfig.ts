import type { TechnicalPhotoSlotKey } from '../types/index.ts';

export type PhotoSlotIconKey =
  | 'home'
  | 'git_branch'
  | 'activity'
  | 'cable'
  | 'router'
  | 'qr_code'
  | 'gauge';

export type PhotoSlotFieldKey = 'download' | 'upload' | 'ping';

export interface PhotoSlotConfigItem {
  key: TechnicalPhotoSlotKey;
  slotKey: TechnicalPhotoSlotKey;
  slotNumber: string;
  codeLabel: string;
  title: string;
  required: boolean;
  icon: PhotoSlotIconKey;
  allowGallery?: boolean;
  fields?: readonly PhotoSlotFieldKey[];
  defaultTag: string;
  verifiedTag: string;
  validLabel: string;
  emptyHint: string;
  mandatoryOrder?: number;
  mandatoryLabel?: string;
  badgeMode?: 'sop' | 'requirement';
}

/**
 * Single source of truth for ordered Bukti Foto Fisik slots.
 * - Slots 01..07 preserve exact existing SOP order, numbering, and mandatory rules.
 * - Slot 08 ("Capture SpeedTest") defaults to required: false (Opsional),
 *   with allowGallery: true and numeric metadata fields ["download", "upload", "ping"].
 */
export const PHOTO_SLOT_CONFIG: readonly PhotoSlotConfigItem[] = [
  {
    key: 'customer_house',
    slotKey: 'customer_house',
    slotNumber: '01',
    codeLabel: 'LOKASI RUMAH',
    title: 'Foto Lokasi Rumah',
    required: true,
    icon: 'home',
    allowGallery: false,
    defaultTag: 'Lokasi Rumah',
    verifiedTag: 'LOKASI RUMAH',
    validLabel: 'Berhasil Diunggah',
    emptyHint: 'Ambil foto tampak depan rumah pelanggan (GPS Check-In)',
    mandatoryOrder: 1,
    mandatoryLabel: 'Bukti Foto Fisik No. 1',
    badgeMode: 'sop'
  },
  {
    key: 'fat_pole',
    slotKey: 'fat_pole',
    slotNumber: '02',
    codeLabel: 'LOKASI FAT',
    title: 'Foto Lokasi FAT',
    required: true,
    icon: 'git_branch',
    allowGallery: false,
    defaultTag: 'Tiang FAT',
    verifiedTag: 'GPS OK',
    validLabel: 'Berhasil Diunggah',
    emptyHint: 'Foto tiang & kotak label FAT yang digunakan',
    mandatoryOrder: 2,
    mandatoryLabel: 'Bukti Foto Fisik No. 2',
    badgeMode: 'sop'
  },
  {
    key: 'fat_attenuation',
    slotKey: 'fat_attenuation',
    slotNumber: '03',
    codeLabel: 'REDAMAN FAT',
    title: 'Foto Redaman FAT',
    required: true,
    icon: 'activity',
    allowGallery: false,
    defaultTag: 'Redaman FAT',
    verifiedTag: 'LOKASI FAT',
    validLabel: 'Berhasil Diunggah',
    emptyHint: 'Foto hasil ukur OPM di titik FAT (Set Lokasi FAT)',
    mandatoryOrder: 3,
    mandatoryLabel: 'Bukti Foto Fisik No. 3',
    badgeMode: 'sop'
  },
  {
    key: 'fat_port',
    slotKey: 'fat_port',
    slotNumber: '04',
    codeLabel: 'PORT FAT',
    title: 'Foto Port FAT',
    required: false,
    icon: 'cable',
    allowGallery: false,
    defaultTag: 'Port FAT',
    verifiedTag: 'GPS OK',
    validLabel: 'Terkunci',
    emptyHint: 'Foto adaptor SC-UPC & nomor port aktif di dalam box FAT',
    badgeMode: 'sop'
  },
  {
    key: 'customer_install',
    slotKey: 'customer_install',
    slotNumber: '05',
    codeLabel: 'INSTALASI',
    title: 'Foto Instalasi Pelanggan',
    required: false,
    icon: 'router',
    allowGallery: false,
    defaultTag: 'Routing Rapi SOP',
    verifiedTag: 'GPS OK',
    validLabel: 'Rapi & Tertutup',
    emptyHint: 'Foto jalur kabel dropcore, roset & lampu ONT menyala',
    badgeMode: 'sop'
  },
  {
    key: 'barcode_sn',
    slotKey: 'barcode_sn',
    slotNumber: '06',
    codeLabel: 'SN & MAC ONT',
    title: 'Foto SN & MAC ONT',
    required: false,
    icon: 'qr_code',
    allowGallery: false,
    defaultTag: 'SN ONT',
    verifiedTag: 'GPS OK',
    validLabel: 'Terbaca Tajam',
    emptyHint: 'Pindai stiker barcode SN & MAC Address ONT via kamera barcode',
    badgeMode: 'sop'
  },
  {
    key: 'opm',
    slotKey: 'opm',
    slotNumber: '07',
    codeLabel: 'REDAMAN OPM',
    title: 'Foto Redaman OPM',
    required: false,
    icon: 'gauge',
    allowGallery: false,
    defaultTag: 'OPM',
    verifiedTag: 'GPS OK',
    validLabel: 'SOP Valid',
    emptyHint: 'Foto hasil ukur redaman OPM di sisi roset pelanggan',
    badgeMode: 'sop'
  },
  {
    key: 'speedtest',
    slotKey: 'speedtest',
    slotNumber: '08',
    codeLabel: 'SPEEDTEST',
    title: 'Capture SpeedTest',
    required: false,
    icon: 'gauge',
    allowGallery: true,
    fields: ['download', 'upload', 'ping'],
    defaultTag: 'SpeedTest',
    verifiedTag: 'GPS OK',
    validLabel: 'Berhasil Diunggah',
    emptyHint: 'Screenshot hasil speedtest (download, upload, ping)',
    badgeMode: 'requirement'
  }
];
