import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BadgeCheck,
  Cable,
  Camera,
  ExternalLink,
  Eye,
  Gauge,
  GitBranch,
  Home,
  ImagePlus,
  LocateFixed,
  MapPin,
  QrCode,
  RefreshCw,
  RotateCcw,
  Router,
  Trash2,
  AlertTriangle
} from 'lucide-react';
import { SpeedTestMetadata, TechnicalPhotoSlot, Ticket } from '../../../types/index.ts';
import { getSafePreviewUrl } from '../../../services/storageCompatibility';
import {
  buildGoogleMapsCoordinateUrl,
  formatCoordinates,
  isValidCoordinatePair
} from '../../../services/mapsService';
import { GeoLocationMiniMap } from '../../maps/GeoLocationMiniMap';
import {
  PHOTO_SLOT_DEFINITIONS,
  PhotoSlotDefinition,
  PhotoSlotKey,
  PhotoSlotsRecord,
  SlotUploadMeta
} from './types';
import {
  MIN_UNSUCCESS_PHOTO_EVIDENCE,
  evaluatePhotoEvidenceCompleteness,
  isVerifiedPersistedPhotoSlot,
  validateSpeedTestMetadata
} from '../../../utils/photoEvidenceValidation';

interface PhotoEvidenceMatrixSectionProps {
  sectionRef?: React.RefObject<HTMLElement | null>;
  activeTicket: Ticket;
  photoSlots: PhotoSlotsRecord;
  uploadedCount: number;
  slotUploadState: Partial<Record<PhotoSlotKey, SlotUploadMeta>>;
  expandedMapSlot: PhotoSlotKey | null;
  onToggleMapSlot: (slotKey: PhotoSlotKey | null) => void;
  ticketClosed: boolean;
  opmDbm: string;
  fatPort: string;
  ontSerialNumber: string;
  onOpenCamera: (slotDef: PhotoSlotDefinition) => void;
  onPickFromGallery?: (slotDef: PhotoSlotDefinition, file: File) => void;
  onChangeSpeedTest?: (
    slotDef: PhotoSlotDefinition,
    speedtest: SpeedTestMetadata | undefined
  ) => void;
  onRetryUpload: (slotDef: PhotoSlotDefinition) => void;
  onViewPhoto: (url: string, slotDef: PhotoSlotDefinition) => void;
  onDeletePhoto?: (slotDef: PhotoSlotDefinition) => void;
  deletingSlotKey?: PhotoSlotKey | null;
  verifiedUploadedCount?: number;
}

interface SpeedTestDraftStrings {
  download: string;
  upload: string;
  ping: string;
}

function speedTestToDraftStrings(st?: SpeedTestMetadata | null): SpeedTestDraftStrings {
  return {
    download:
      typeof st?.downloadMbps === 'number' && Number.isFinite(st.downloadMbps)
        ? String(st.downloadMbps)
        : '',
    upload:
      typeof st?.uploadMbps === 'number' && Number.isFinite(st.uploadMbps)
        ? String(st.uploadMbps)
        : '',
    ping:
      typeof st?.pingMs === 'number' && Number.isFinite(st.pingMs) ? String(st.pingMs) : ''
  };
}

function getEmptySlotIcon(slotDef: PhotoSlotDefinition) {
  switch (slotDef.icon) {
    case 'home':
      return <Home className="w-5 h-5" />;
    case 'git_branch':
      return <GitBranch className="w-5 h-5" />;
    case 'activity':
      return <Activity className="w-5 h-5" />;
    case 'cable':
      return <Cable className="w-5 h-5" />;
    case 'router':
      return <Router className="w-5 h-5" />;
    case 'qr_code':
      return <QrCode className="w-5 h-5" />;
    case 'gauge':
    default:
      return <Gauge className="w-5 h-5" />;
  }
}

function resolveRequirementBadgeLabel(slotDef: PhotoSlotDefinition): string {
  if (slotDef.badgeMode === 'requirement') {
    return slotDef.required ? 'Wajib' : 'Opsional';
  }
  if (slotDef.mandatoryLabel) {
    return `Wajib #${slotDef.mandatoryOrder}`;
  }
  return `${slotDef.slotNumber}. ${slotDef.codeLabel}`;
}

function parseOptionalDraftNumber(raw: string): number | '' | typeof NaN {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return '';
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export const PhotoEvidenceMatrixSection: React.FC<PhotoEvidenceMatrixSectionProps> = ({
  sectionRef,
  activeTicket,
  photoSlots,
  uploadedCount: _uploadedCount,
  slotUploadState,
  expandedMapSlot,
  onToggleMapSlot,
  ticketClosed,
  opmDbm,
  fatPort,
  ontSerialNumber,
  onOpenCamera,
  onPickFromGallery,
  onChangeSpeedTest,
  onRetryUpload,
  onViewPhoto,
  onDeletePhoto,
  deletingSlotKey = null,
  verifiedUploadedCount: _verifiedUploadedCount
}) => {
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const galleryInputsRef = useRef<Partial<Record<PhotoSlotKey, HTMLInputElement | null>>>({});

  const [speedTestDrafts, setSpeedTestDrafts] = useState<
    Partial<Record<PhotoSlotKey, SpeedTestDraftStrings>>
  >(() => {
    const initial: Partial<Record<PhotoSlotKey, SpeedTestDraftStrings>> = {};
    for (const def of PHOTO_SLOT_DEFINITIONS) {
      if (def.fields?.length) {
        initial[def.slotKey] = speedTestToDraftStrings(photoSlots[def.slotKey]?.speedtest);
      }
    }
    return initial;
  });

  const [speedTestFieldErrors, setSpeedTestFieldErrors] = useState<
    Partial<Record<PhotoSlotKey, string>>
  >({});

  // Hydrate draft strings when server-side speedtest metadata changes without interrupting active decimal typing
  useEffect(() => {
    setSpeedTestDrafts(prev => {
      let changed = false;
      const next = { ...prev };
      for (const def of PHOTO_SLOT_DEFINITIONS) {
        if (!def.fields?.length) continue;
        const serverSt = photoSlots[def.slotKey]?.speedtest;
        const currentDraft = prev[def.slotKey] || { download: '', upload: '', ping: '' };
        const parsedCurrentDl = parseOptionalDraftNumber(currentDraft.download);
        const parsedCurrentUl = parseOptionalDraftNumber(currentDraft.upload);
        const parsedCurrentPing = parseOptionalDraftNumber(currentDraft.ping);

        const serverDl = serverSt?.downloadMbps ?? '';
        const serverUl = serverSt?.uploadMbps ?? '';
        const serverPing = serverSt?.pingMs ?? '';

        const differs =
          parsedCurrentDl !== serverDl ||
          parsedCurrentUl !== serverUl ||
          parsedCurrentPing !== serverPing;

        if (differs) {
          next[def.slotKey] = speedTestToDraftStrings(serverSt);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [photoSlots]);

  const totalSlots = PHOTO_SLOT_DEFINITIONS.length;
  const evaluation = evaluatePhotoEvidenceCompleteness(photoSlots, slotUploadState);
  const mandatoryCount = evaluation.mandatoryCount;
  const requiredMandatoryCount = evaluation.requiredMandatoryCount;
  const verifiedCount = evaluation.verifiedTotalCount;
  const mandatoryReady = evaluation.isMandatoryComplete;
  const progressPct = totalSlots > 0 ? Math.round((verifiedCount / totalSlots) * 1000) / 10 : 0;

  const resolveOverlayBadge = (slotDef: PhotoSlotDefinition, slotData: TechnicalPhotoSlot) => {
    const hasCoords = isValidCoordinatePair(slotData.latitude, slotData.longitude);
    const accLabel =
      typeof slotData.gpsAccuracyMeters === 'number'
        ? `±${Math.round(slotData.gpsAccuracyMeters)}m GPS`
        : 'GPS OK';

    if (slotDef.slotKey === 'customer_house') {
      return hasCoords ? accLabel : slotData.badgeText || 'Lokasi Rumah';
    }
    if (slotDef.slotKey === 'fat_pole') {
      return activeTicket.fatCode || activeTicket.fdtCode || slotData.badgeText || 'Tiang FAT';
    }
    if (slotDef.slotKey === 'fat_attenuation') {
      if (activeTicket.fatRedamanDbm) {
        const clean = String(activeTicket.fatRedamanDbm).replace(/dbm/gi, '').trim();
        return `${clean} dBm`;
      }
      return hasCoords ? accLabel : slotData.badgeText || 'Redaman FAT';
    }
    if (slotDef.slotKey === 'fat_port') {
      const cleanPort = (fatPort || activeTicket.fatPort || '').replace(/^#/, '').trim();
      return cleanPort ? `Port #${cleanPort}` : slotData.badgeText || 'Port FAT';
    }
    if (slotDef.slotKey === 'customer_install') {
      return slotData.badgeText || 'Instalasi Rapi';
    }
    if (slotDef.slotKey === 'barcode_sn') {
      return ontSerialNumber.trim()
        ? `SN ${ontSerialNumber.trim().slice(0, 14)}`
        : slotData.badgeText || 'SN & MAC';
    }
    if (slotDef.slotKey === 'opm') {
      return opmDbm.trim() ? `${opmDbm.trim()} dBm` : slotData.badgeText || 'OPM Roset';
    }
    if (slotDef.slotKey === 'speedtest') {
      return hasCoords ? accLabel : slotData.badgeText || slotDef.defaultTag;
    }
    return slotData.badgeText || slotDef.defaultTag;
  };

  const handleSpeedTestInputChange = (
    slotDef: PhotoSlotDefinition,
    field: 'download' | 'upload' | 'ping',
    rawValue: string
  ) => {
    const current = speedTestDrafts[slotDef.slotKey] || { download: '', upload: '', ping: '' };
    const updatedDraft: SpeedTestDraftStrings = {
      ...current,
      [field]: rawValue
    };
    setSpeedTestDrafts(prev => ({
      ...prev,
      [slotDef.slotKey]: updatedDraft
    }));

    const candidate: Record<string, unknown> = {};
    if (updatedDraft.download.trim() !== '') candidate.downloadMbps = updatedDraft.download;
    if (updatedDraft.upload.trim() !== '') candidate.uploadMbps = updatedDraft.upload;
    if (updatedDraft.ping.trim() !== '') candidate.pingMs = updatedDraft.ping;

    const validation = validateSpeedTestMetadata(
      Object.keys(candidate).length > 0 ? candidate : undefined,
      { required: slotDef.required }
    );

    if (!validation.valid) {
      setSpeedTestFieldErrors(prev => ({
        ...prev,
        [slotDef.slotKey]: validation.error || 'Nilai SpeedTest tidak valid.'
      }));
      return;
    }

    setSpeedTestFieldErrors(prev => {
      if (!prev[slotDef.slotKey]) return prev;
      const copy = { ...prev };
      delete copy[slotDef.slotKey];
      return copy;
    });
    onChangeSpeedTest?.(slotDef, validation.sanitized);
  };

  return (
    <div ref={sectionRef as React.RefObject<HTMLDivElement | null>} className="space-y-3">
      {/* Progress Summary Bar */}
      <div className="bg-[var(--theme-surface-soft)] dark:bg-[#1E1238] rounded-xl p-3 border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">
            Bukti Foto Fisik Pekerjaan ({requiredMandatoryCount} Wajib Completed · Min.{' '}
            {MIN_UNSUCCESS_PHOTO_EVIDENCE} Valid Unsuccess)
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border ${
                mandatoryReady
                  ? 'bg-[#E4F5EC] dark:bg-emerald-950/60 text-[#218A63] dark:text-emerald-300 border-[#B7E4CC] dark:border-emerald-700/60'
                  : 'bg-[#FCE9EB] dark:bg-[#480123]/75 text-[#9B2C37] dark:text-[#FFDAD6] border-[#F3C5CA] dark:border-[#BA1A1A]/60'
              }`}
            >
              Wajib: {mandatoryCount} / {requiredMandatoryCount}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-border)] dark:border-[#58149C]/70">
              Foto Valid: {verifiedCount} / {totalSlots} ({progressPct.toFixed(0)}%)
            </span>
            {evaluation.uploadingCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border bg-[var(--theme-primary-soft)] dark:bg-[#35105E]/70 text-[var(--theme-primary-deep)] dark:text-[#EEDBFF] border-[var(--theme-border)] dark:border-[#7135B5]/70">
                Upload: {evaluation.uploadingCount}
              </span>
            )}
            {evaluation.failedCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border bg-[#FCE9EB] dark:bg-[#480123]/75 text-[#9B2C37] dark:text-[#FFDAD6] border-[#F3C5CA] dark:border-[#BA1A1A]/60">
                Gagal: {evaluation.failedCount}
              </span>
            )}
          </div>
        </div>

        <div className="w-full h-2 rounded-full bg-[var(--theme-bg-secondary)] dark:bg-[#110824] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[var(--theme-secondary)] to-[var(--theme-primary)] dark:from-[#A380FE] dark:to-[#7135B5] transition-all duration-300"
            style={{ width: `${Math.max(verifiedCount > 0 ? 5 : 0, Math.min(100, progressPct))}%` }}
          />
        </div>

        <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-snug">
          {mandatoryReady ? (
            <span className="font-semibold text-[#218A63] dark:text-emerald-300">
              Syarat {requiredMandatoryCount}/{requiredMandatoryCount} foto wajib terpenuhi (Foto Valid:{' '}
              {verifiedCount}/{totalSlots}).
            </span>
          ) : (
            <span className="font-semibold text-[#9B2C37] dark:text-[#FFDAD6]">
              Kurang {Math.max(0, requiredMandatoryCount - mandatoryCount)} foto wajib:{' '}
              {evaluation.missingMandatorySummary}.
            </span>
          )}{' '}
          <span className="font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
            Unsuccess (Pending/Reschedule/Cancel) membutuhkan minimal {MIN_UNSUCCESS_PHOTO_EVIDENCE} foto
            valid termasuk {requiredMandatoryCount} foto wajib.
          </span>
        </p>
      </div>

      {/* Ordered Evidence Slots (2-col mobile / 3-col desktop) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {PHOTO_SLOT_DEFINITIONS.map(slotDef => {
          const slotData = photoSlots[slotDef.slotKey];
          const uploadMeta = slotUploadState[slotDef.slotKey];
          const isDeleting = deletingSlotKey === slotDef.slotKey;
          const isBusy = uploadMeta?.status === 'uploading' || isDeleting;
          const isFailed = uploadMeta?.status === 'failed' || slotData?.uploadStatus === 'failed';
          const isPendingOffline =
            String(uploadMeta?.status || '') === 'pending_offline' ||
            slotData?.uploadStatus === 'pending_offline';
          const isSlotVerified = Boolean(slotData && isVerifiedPersistedPhotoSlot(slotData, uploadMeta));
          const hasValidCoords = Boolean(
            slotData && isValidCoordinatePair(slotData.latitude, slotData.longitude)
          );
          const isMapExpanded = expandedMapSlot === slotDef.slotKey;
          const safeUrl = slotData?.url ? getSafePreviewUrl(slotData.url) : '';
          const imageBroken = Boolean(safeUrl && brokenImages[slotDef.slotKey]);
          const requirementBadgeLabel = resolveRequirementBadgeLabel(slotDef);
          const hasSpeedTestFields = Boolean(
            slotDef.fields &&
              slotDef.fields.includes('download') &&
              slotDef.fields.includes('upload') &&
              slotDef.fields.includes('ping')
          );
          const draftStrings = speedTestDrafts[slotDef.slotKey] || {
            download: '',
            upload: '',
            ping: ''
          };
          const speedTestError = speedTestFieldErrors[slotDef.slotKey];

          const hiddenGalleryInput = slotDef.allowGallery ? (
            <input
              ref={el => {
                galleryInputsRef.current[slotDef.slotKey] = el;
              }}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              data-testid={`gallery-file-input-${slotDef.slotKey}`}
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file && onPickFromGallery) {
                  onPickFromGallery(slotDef, file);
                }
              }}
            />
          ) : null;

          if (slotData?.url) {
            const overlayBadgeText = resolveOverlayBadge(slotDef, slotData);
            const statusSummary = isDeleting
              ? { cls: 'text-[#9B2C37] dark:text-[#FFDAD6]', text: 'Menghapus...', icon: 'busy' as const }
              : uploadMeta?.status === 'uploading' || slotData.uploadStatus === 'uploading'
              ? { cls: 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]', text: 'Mengunggah...', icon: 'busy' as const }
              : isFailed
              ? { cls: 'text-[#9B2C37] dark:text-[#FFDAD6]', text: 'Upload Gagal', icon: 'error' as const }
              : isPendingOffline
              ? { cls: 'text-[#9D661F] dark:text-amber-300', text: 'Menunggu Koneksi', icon: 'warn' as const }
              : !isSlotVerified
              ? { cls: 'text-[#9D661F] dark:text-amber-300', text: 'Belum Tersimpan di Server', icon: 'warn' as const }
              : hasValidCoords && slotData.geotagStatus === 'weak'
              ? { cls: 'text-[#9D661F] dark:text-amber-300', text: 'Berhasil Diunggah (Weak GPS)', icon: 'warn' as const }
              : { cls: 'text-[#218A63] dark:text-emerald-300', text: 'Berhasil Diunggah', icon: 'ok' as const };

            return (
              <div
                key={slotDef.slotKey}
                data-testid={`photo-slot-card-${slotDef.slotKey}`}
                className={`bg-white/95 dark:bg-[#1E1238] rounded-xl overflow-hidden flex flex-col border transition-colors shadow-xs ${
                  isFailed
                    ? 'border-[#F3C5CA] dark:border-[#BA1A1A]/70'
                    : 'border-[var(--theme-border)] dark:border-[#35105E]'
                }`}
              >
                {hiddenGalleryInput}
                {/* 4:3 Photo Thumbnail */}
                <div className="relative w-full aspect-[4/3] bg-[var(--theme-surface-soft)] dark:bg-[#160D29] overflow-hidden">
                  {safeUrl && !imageBroken ? (
                    <img
                      src={safeUrl}
                      alt={slotDef.title}
                      onClick={() => onViewPhoto(slotData.url, slotDef)}
                      onError={() =>
                        setBrokenImages(prev => ({ ...prev, [slotDef.slotKey]: true }))
                      }
                      className="w-full h-full object-cover cursor-pointer hover:scale-[1.02] transition-transform duration-200"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenCamera(slotDef)}
                      disabled={ticketClosed || isBusy}
                      className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 text-[var(--theme-text-muted)] dark:text-[#A79BC0] hover:text-[var(--theme-primary-deep)] dark:hover:text-[#DAB9FF] cursor-pointer"
                    >
                      {slotDef.slotKey === 'barcode_sn' ? (
                        <QrCode className="w-6 h-6" />
                      ) : (
                        <Camera className="w-6 h-6" />
                      )}
                      <span className="font-mono text-[10px]">
                        {slotDef.slotKey === 'barcode_sn'
                          ? 'Pratinjau tidak tersedia · Scan Ulang'
                          : 'Pratinjau tidak tersedia · Foto Ulang'}
                      </span>
                    </button>
                  )}

                  {/* Slot Order / Requirement Badge Top Left (wrap up to 2 lines, no ellipsis) */}
                  <span
                    className={`absolute top-2 left-2 max-w-[calc(100%-1rem)] px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold tracking-wide border shadow-2xs leading-tight whitespace-normal break-words ${
                      slotDef.badgeMode === 'requirement' && !slotDef.required
                        ? 'bg-white/95 dark:bg-[#160D29]/90 text-[var(--theme-primary)] dark:text-[#EEDBFF] border-[var(--theme-border)] dark:border-[#58149C]/70'
                        : 'bg-white/95 dark:bg-[#160D29]/90 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-border)] dark:border-[#58149C]/70'
                    }`}
                  >
                    {requirementBadgeLabel}
                  </span>

                  {/* Telemetry Tag Bottom Left */}
                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
                    <span className="px-1.5 py-0.5 rounded bg-white/95 dark:bg-[#160D29]/90 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] border border-[var(--theme-border)] dark:border-[#58149C]/70 font-mono text-[9.5px] font-semibold max-w-full inline-flex items-center gap-1 shadow-2xs leading-tight whitespace-normal break-words">
                      {(slotDef.slotKey === 'customer_house' || slotDef.slotKey === 'speedtest') && (
                        <LocateFixed className="w-3 h-3 text-[#2E7D8B] dark:text-[#38BDF8] shrink-0" />
                      )}
                      <span>{overlayBadgeText}</span>
                    </span>
                  </div>
                </div>

                {/* Metadata + SpeedTest Inputs + Actions */}
                <div className="p-2.5 flex flex-col justify-between flex-1 gap-2">
                  <div className="min-w-0 space-y-1">
                    <h4 className="text-[11.5px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF] font-bold leading-tight whitespace-normal break-words">
                      {slotDef.mandatoryLabel && slotDef.badgeMode !== 'requirement'
                        ? `${slotDef.mandatoryLabel} · ${slotDef.title}`
                        : slotDef.title}
                    </h4>
                    <div className="flex items-start justify-between gap-1 flex-wrap">
                      <span
                        className={`text-[10px] font-semibold flex items-center gap-1 leading-tight whitespace-normal break-words ${statusSummary.cls}`}
                      >
                        {statusSummary.icon === 'ok' && <BadgeCheck className="w-3.5 h-3.5 shrink-0" />}
                        {statusSummary.icon === 'warn' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        {statusSummary.icon === 'error' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        {statusSummary.icon === 'busy' && <RefreshCw className="w-3 h-3 animate-spin shrink-0" />}
                        <span>{statusSummary.text}</span>
                      </span>

                      {hasValidCoords && (
                        <button
                          type="button"
                          onClick={() => onToggleMapSlot(isMapExpanded ? null : slotDef.slotKey)}
                          className="text-[10px] font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                          title={isMapExpanded ? 'Tutup Mini Map' : 'Lihat Titik GPS'}
                        >
                          <MapPin className="w-3 h-3" />
                          <span>{isMapExpanded ? 'Tutup' : 'Peta'}</span>
                        </button>
                      )}
                    </div>

                    {/* Optional SpeedTest Result Numeric Inputs */}
                    {hasSpeedTestFields && (
                      <div
                        className="pt-1.5 space-y-1.5"
                        data-testid={`speedtest-inputs-${slotDef.slotKey}`}
                      >
                        <div className="grid grid-cols-3 gap-1">
                          <div>
                            <label
                              htmlFor={`st-dl-${slotDef.slotKey}`}
                              className="block font-mono text-[9px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-tight mb-0.5"
                            >
                              Download (Mbps)
                            </label>
                            <input
                              id={`st-dl-${slotDef.slotKey}`}
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0.01"
                              disabled={ticketClosed}
                              value={draftStrings.download}
                              onChange={e =>
                                handleSpeedTestInputChange(slotDef, 'download', e.target.value)
                              }
                              placeholder="0"
                              className="w-full min-w-0 px-1.5 py-1 rounded-md bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] text-[11px] font-mono font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] placeholder:text-[#7D7484] dark:placeholder:text-[#A79BC0]/70 focus:outline-none focus:ring-1 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A380FE] tabular-nums disabled:opacity-60"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`st-ul-${slotDef.slotKey}`}
                              className="block font-mono text-[9px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-tight mb-0.5"
                            >
                              Upload (Mbps)
                            </label>
                            <input
                              id={`st-ul-${slotDef.slotKey}`}
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0.01"
                              disabled={ticketClosed}
                              value={draftStrings.upload}
                              onChange={e =>
                                handleSpeedTestInputChange(slotDef, 'upload', e.target.value)
                              }
                              placeholder="0"
                              className="w-full min-w-0 px-1.5 py-1 rounded-md bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] text-[11px] font-mono font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] placeholder:text-[#7D7484] dark:placeholder:text-[#A79BC0]/70 focus:outline-none focus:ring-1 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A380FE] tabular-nums disabled:opacity-60"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`st-ping-${slotDef.slotKey}`}
                              className="block font-mono text-[9px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-tight mb-0.5"
                            >
                              Ping (ms)
                            </label>
                            <input
                              id={`st-ping-${slotDef.slotKey}`}
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0.01"
                              disabled={ticketClosed}
                              value={draftStrings.ping}
                              onChange={e =>
                                handleSpeedTestInputChange(slotDef, 'ping', e.target.value)
                              }
                              placeholder="0"
                              className="w-full min-w-0 px-1.5 py-1 rounded-md bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] text-[11px] font-mono font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] placeholder:text-[#7D7484] dark:placeholder:text-[#A79BC0]/70 focus:outline-none focus:ring-1 focus:ring-[var(--theme-primary)] dark:focus:ring-[#A380FE] tabular-nums disabled:opacity-60"
                            />
                          </div>
                        </div>
                        {speedTestError && (
                          <p className="text-[9.5px] text-[#9B2C37] dark:text-[#FFDAD6] font-semibold leading-tight">
                            {speedTestError}
                          </p>
                        )}
                      </div>
                    )}

                    {isFailed && uploadMeta?.error && (
                      <p className="text-[10px] text-[#9B2C37] dark:text-[#FFDAD6] leading-tight whitespace-normal break-words pt-0.5">
                        {uploadMeta.error}
                      </p>
                    )}

                    {isMapExpanded && hasValidCoords && (
                      <div className="pt-1.5 space-y-1">
                        <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono text-[var(--theme-text-primary)] dark:text-[#F5EEFF] bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] px-2 py-1 rounded">
                          <span className="break-all">
                            {formatCoordinates(slotData.latitude!, slotData.longitude!)}
                          </span>
                          <a
                            href={buildGoogleMapsCoordinateUrl(slotData.latitude!, slotData.longitude!)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-bold hover:underline shrink-0"
                          >
                            <span>Maps</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                        <GeoLocationMiniMap
                          latitude={slotData.latitude}
                          longitude={slotData.longitude}
                          accuracyMeters={slotData.gpsAccuracyMeters}
                          geotagStatus={slotData.geotagStatus}
                          label={slotDef.title}
                          markerVariant={
                            slotDef.slotKey === 'customer_house'
                              ? 'house'
                              : slotDef.slotKey === 'fat_attenuation'
                              ? 'fat'
                              : 'photo'
                          }
                          heightClass="h-28"
                          compact
                        />
                      </div>
                    )}
                  </div>

                  {/* Card Footer Buttons */}
                  <div className="flex items-center gap-1.5">
                    {isFailed && uploadMeta?.pendingPayload ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRetryUpload(slotDef)}
                        className={`mj-btn-installer-danger mj-btn-compact flex-1 py-1.5 px-2 text-[11px] gap-1 cursor-pointer ${
                          isBusy ? 'mj-btn-loading' : ''
                        }`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Retry</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onViewPhoto(slotData.url, slotDef)}
                        className="mj-btn-installer-neutral mj-btn-compact flex-1 py-1.5 px-2 text-[11px] gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                        <span>Lihat</span>
                      </button>
                    )}

                    {!ticketClosed && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onOpenCamera(slotDef)}
                          aria-label={
                            slotDef.slotKey === 'barcode_sn'
                              ? `Scan Ulang Barcode ${slotDef.title}`
                              : `Ganti Foto ${slotDef.title}`
                          }
                          title={
                            slotDef.slotKey === 'barcode_sn'
                              ? `Scan Ulang Barcode ${slotDef.title}`
                              : `Ganti / Foto Ulang ${slotDef.title}`
                          }
                          className={`mj-btn-icon-3d-installer w-9 h-9 cursor-pointer shrink-0 ${
                            isBusy ? 'mj-btn-loading' : ''
                          }`}
                        >
                          {slotDef.slotKey === 'barcode_sn' ? (
                            <QrCode className={`w-3.5 h-3.5 ${isBusy ? 'animate-pulse' : ''}`} />
                          ) : (
                            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          )}
                        </button>
                        {onDeletePhoto && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onDeletePhoto(slotDef)}
                            aria-label={`Hapus ${slotDef.title}`}
                            title={`Hapus Foto ${slotDef.title}`}
                          className="w-9 h-9 rounded-lg border border-[#F3C5CA] dark:border-[#BA1A1A]/60 bg-[#FCE9EB] dark:bg-[#480123]/75 text-[#9B2C37] dark:text-[#FFDAD6] hover:bg-rose-100 dark:hover:bg-[#6A0A35]/85 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        }

        // EMPTY SLOT STATE CARD
        return (
          <div
            key={slotDef.slotKey}
            data-testid={`photo-slot-card-${slotDef.slotKey}`}
            className="bg-white/95 dark:bg-[#1E1238] rounded-xl p-2.5 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] shadow-xs"
          >
            {hiddenGalleryInput}
            <div className="flex items-start justify-between gap-1 flex-wrap">
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold tracking-wide leading-tight whitespace-normal break-words ${
                  slotDef.badgeMode === 'requirement' && !slotDef.required
                    ? 'bg-[var(--theme-secondary-soft)] dark:bg-[#241345] text-[var(--theme-primary)] dark:text-[#EEDBFF] border border-[var(--theme-border)] dark:border-[#58149C]/60'
                    : 'bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
                }`}
              >
                {requirementBadgeLabel}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#FCE9EB] dark:bg-[#480123]/75 text-[#9B2C37] dark:text-[#FFDAD6] border border-[#F3C5CA] dark:border-[#BA1A1A]/60 font-mono text-[9.5px] font-bold leading-tight whitespace-normal break-words">
                Belum Diunggah
              </span>
            </div>

            <div className="my-2 py-2.5 px-2 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] flex flex-col items-center justify-center text-center min-h-[96px]">
              <div className="w-9 h-9 rounded-full bg-[var(--theme-secondary-soft)] dark:bg-[#2A194B] text-[var(--theme-primary)] dark:text-[#DAB9FF] flex items-center justify-center mb-1.5 shrink-0">
                {getEmptySlotIcon(slotDef)}
              </div>
              <div className="text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-[#F5EEFF] leading-tight mb-0.5 whitespace-normal break-words">
                {slotDef.mandatoryLabel && slotDef.badgeMode !== 'requirement'
                  ? `${slotDef.mandatoryLabel} · ${slotDef.title}`
                  : slotDef.title}
              </div>
              <p className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-tight whitespace-normal break-words">
                {isBusy ? 'Mengunggah foto...' : slotDef.emptyHint}
              </p>
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                disabled={ticketClosed || isBusy}
                onClick={() => onOpenCamera(slotDef)}
                className={`mj-btn-installer-primary mj-btn-compact w-full py-2 px-2.5 text-[11px] gap-1.5 cursor-pointer ${
                  isBusy ? 'mj-btn-loading' : ''
                }`}
              >
                {slotDef.slotKey === 'barcode_sn' ? (
                  <>
                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                    <span>{ticketClosed ? 'Terkunci' : 'Scan Barcode'}</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    <span>{ticketClosed ? 'Terkunci' : 'Ambil Foto'}</span>
                  </>
                )}
              </button>

              {slotDef.allowGallery && onPickFromGallery && !ticketClosed && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => galleryInputsRef.current[slotDef.slotKey]?.click()}
                  data-testid={`slot-gallery-btn-${slotDef.slotKey}`}
                  className="mj-btn-installer-neutral mj-btn-compact w-full py-1.5 px-2 text-[10.5px] gap-1 cursor-pointer border border-[var(--theme-border)] dark:border-[#4B386B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]"
                >
                  <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                  <span>Pilih dari Galeri</span>
                </button>
              )}
            </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

