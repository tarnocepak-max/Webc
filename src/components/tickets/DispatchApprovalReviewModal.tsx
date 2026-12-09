import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  History,
  ImageOff,
  MapPin,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Wrench,
  X,
  ZoomIn
} from 'lucide-react';
import { Ticket } from '../../types/index.ts';
import { useApp } from '../../context/AppContext';
import { useModalLayer } from '../../hooks/useModalLayer';
import { useVisualViewportModal } from '../../hooks/useVisualViewportModal';
import { computeHotdeskModalViewportStyle } from '../../utils/uiLayoutHelpers';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { formatIndonesianWODate } from '../../services/woDateFilterEngine';
import { formatJakartaTimestamp, formatJakartaTimeOnly } from '../../services/workSessionService';
import { getSafePreviewUrl } from '../../services/storageCompatibility';
import { formatCoordinates, isValidCoordinatePair } from '../../services/mapsService';
import {
  evaluateTicketMyRepublicStatus,
  getDispatchApprovalHistoryList,
  getReopenHistoryList
} from '../../services/ticketMyRepublicHelpers';
import { StatusApprovalBadge, getNeonBadgeToneClasses } from '../common/Badge';

interface DispatchApprovalReviewModalProps {
  ticket: Ticket | null;
  onClose: () => void;
}

interface EvidencePhotoItem {
  url: string;
  title: string;
  subtitle: string;
  latitude?: number;
  longitude?: number;
  gpsAccuracyMeters?: number;
}

function cleanText(value: unknown): string {
  if (value === undefined || value === null) return '';
  const str = String(value).trim();
  if (!str || str === '-' || str === 'null' || str === 'undefined') return '';
  return str;
}

export const DispatchApprovalReviewModal: React.FC<DispatchApprovalReviewModalProps> = ({
  ticket,
  onClose
}) => {
  const { currentUser, getMessagesForTicket } = useApp();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const isOpen = Boolean(ticket);
  const layerZ = useModalLayer(isOpen, { tier: 'modal' });
  const viewport = useVisualViewportModal(isOpen, dialogRef);
  const viewportStyle = computeHotdeskModalViewportStyle(viewport);

  const [zoomPhoto, setZoomPhoto] = useState<EvidencePhotoItem | null>(null);
  const lightboxLayerZ = useModalLayer(Boolean(zoomPhoto), { tier: 'nested' });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setZoomPhoto(null);
    setFailedImages({});
  }, [ticket?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (zoomPhoto) {
        setZoomPhoto(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, zoomPhoto, onClose]);

  const evaluation = useMemo(
    () => (ticket ? evaluateTicketMyRepublicStatus(ticket, currentUser.role) : null),
    [ticket, currentUser.role]
  );

  const approvalHistory = useMemo(
    () => (ticket ? getDispatchApprovalHistoryList(ticket) : []),
    [ticket]
  );

  const reopenHistory = useMemo(
    () => (ticket ? getReopenHistoryList(ticket) : []),
    [ticket]
  );

  const timelineEvents = useMemo(() => {
    type TimelineItem =
      | {
          kind: 'approval';
          id: string;
          timestamp: string;
          actor: string;
          statusLabel: string;
          notes: string;
          woAgentStatus?: string;
        }
      | {
          kind: 'reopen';
          id: string;
          timestamp: string;
          actor: string;
          actorRole?: string;
          reason: string;
          previousStatus?: string;
        };

    const items: TimelineItem[] = [];
    for (const a of approvalHistory) {
      items.push({
        kind: 'approval',
        id: `app_${a.id}`,
        timestamp: a.timestamp,
        actor: a.approvedBy || 'Dispatch',
        statusLabel: a.dispatchApprovalStatus || a.approvalStatus || 'APPROVED',
        notes: a.approvalNotes || '',
        woAgentStatus: a.woAgentStatus
      });
    }
    for (const r of reopenHistory) {
      items.push({
        kind: 'reopen',
        id: `reopen_${r.id}`,
        timestamp: r.timestamp,
        actor: r.performedBy || 'Dispatch',
        actorRole: r.performedByRole,
        reason: r.reason,
        previousStatus: r.previousDispatchApprovalStatus
      });
    }

    return items.sort(
      (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
    );
  }, [approvalHistory, reopenHistory]);

  const evidencePhotos = useMemo(() => {
    if (!ticket) return [];
    const list: EvidencePhotoItem[] = [];
    const seen = new Set<string>();

    const pushPhoto = (
      rawUrl: unknown,
      title: string,
      subtitle: string,
      meta?: { latitude?: number; longitude?: number; gpsAccuracyMeters?: number }
    ) => {
      const safe = getSafePreviewUrl(typeof rawUrl === 'string' ? rawUrl : undefined);
      if (!safe || seen.has(safe)) return;
      seen.add(safe);
      list.push({
        url: safe,
        title,
        subtitle,
        latitude: meta?.latitude,
        longitude: meta?.longitude,
        gpsAccuracyMeters: meta?.gpsAccuracyMeters
      });
    };

    const slots = Array.isArray(ticket.technicalReport?.photoSlots)
      ? ticket.technicalReport!.photoSlots
      : [];
    slots.forEach((slot, idx) => {
      pushPhoto(
        slot.url,
        slot.title || `Foto SOP #${idx + 1}`,
        slot.capturedAtIso ? formatJakartaTimeOnly(slot.capturedAtIso) : slot.badgeText || 'Evidence Teknisi',
        {
          latitude: slot.latitude,
          longitude: slot.longitude,
          gpsAccuracyMeters: slot.gpsAccuracyMeters
        }
      );
    });

    pushPhoto(
      ticket.houseLocation?.photoUrl,
      'Foto Rumah Pelanggan',
      ticket.houseLocation?.capturedAt ? formatJakartaTimestamp(ticket.houseLocation.capturedAt) : 'Geotag Check-in',
      {
        latitude: ticket.houseLocation?.latitude,
        longitude: ticket.houseLocation?.longitude,
        gpsAccuracyMeters: ticket.houseLocation?.accuracyMeters
      }
    );

    pushPhoto(ticket.technicalReport?.photoBeforeUrl, 'Foto Before / Progres', 'Dokumentasi Sebelum / Awal');
    pushPhoto(ticket.technicalReport?.photoAfterUrl, 'Foto After / Hasil Akhir', 'Dokumentasi Hasil Instalasi');

    if (Array.isArray(ticket.technicalReport?.photos)) {
      ticket.technicalReport!.photos.forEach((url, idx) => {
        pushPhoto(url, `Foto Lapangan #${idx + 1}`, 'Laporan Teknis Installer');
      });
    }

    pushPhoto(ticket.technicalReport?.customerSignatureUrl, 'Tanda Tangan / BAST Pelanggan', 'Konfirmasi Pelanggan');

    if (Array.isArray(ticket.kendalaReports)) {
      ticket.kendalaReports.forEach((kr, idx) => {
        pushPhoto(
          kr.photoUrl,
          `Foto Kendala (${kr.reasonLabel || `#${idx + 1}`})`,
          kr.createdAt ? formatJakartaTimestamp(kr.createdAt) : 'Laporan Kendala'
        );
      });
    }

    const chatMsgs = getMessagesForTicket(ticket.id);
    chatMsgs.forEach(msg => {
      (msg.attachments || []).forEach((att, idx) => {
        const safe = getSafePreviewUrl(att.url);
        if (!safe) return;
        const mime = String(att.mimeType || '').toLowerCase();
        const isImg =
          mime.startsWith('image/') ||
          safe.startsWith('data:image/') ||
          /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(safe);
        if (!isImg) return;
        pushPhoto(
          safe,
          att.fileName || `Lampiran LiveChat #${idx + 1}`,
          `${msg.senderName} • ${formatJakartaTimeOnly(msg.timestamp)}`
        );
      });
    });

    return list;
  }, [ticket, getMessagesForTicket]);

  if (!ticket || !evaluation) return null;

  const latestApproval = evaluation.latestApproval;
  const appointmentDate = getTicketAppointmentDate(ticket);
  const contractor = cleanText(ticket.contactorName || ticket.contractorName) || '-';
  const area = cleanText(ticket.area || ticket.city || ticket.clusterName) || '-';
  const leader = cleanText(ticket.leaderName) || '-';
  const installer = cleanText(ticket.installerName) || '-';

  const latestReport = ticket.progressReports?.[0];
  const workResult =
    cleanText(
      ticket.reportStatusLabel ||
        latestReport?.reportStatusLabel ||
        latestReport?.reportStatus ||
        ticket.technicalReport?.workResult ||
        ticket.statusWOInstaller
    ) || '-';
  const reasonReport =
    cleanText(
      ticket.reasonReportLabel ||
        latestReport?.reasonReportLabel ||
        latestReport?.reasonReport ||
        ticket.technicalReport?.rootCauseCategory
    ) || '-';
  const installerNotes =
    cleanText(
      ticket.remarksWOInstaller ||
        ticket.technicalReport?.additionalNotes ||
        ticket.technicalReport?.technicalDescription ||
        latestReport?.remarksReport ||
        ticket.remarks
    ) || 'Tidak ada catatan tambahan dari Installer.';

  const opmDbm = cleanText(
    ticket.rosetRedamanDbm ??
      ticket.technicalReport?.opticalPowerRx ??
      ticket.technicalReport?.opticalPowerDbm
  );
  const fatLabel = cleanText(ticket.fatCode || ticket.fat);
  const ontSerial = cleanText(
    ticket.technicalReport?.deviceSerialNumber || ticket.ontSerialNumber || ticket.routerSerialNumber
  );
  const dropcoreLength = cleanText(ticket.dropcoreLength ?? ticket.dropcoreLengthMeter);

  return createPortal(
    <>
      <div
        className="fixed inset-0 flex items-center justify-center p-3 sm:p-5 bg-[#160D29]/55 dark:bg-black/75 backdrop-blur-md animate-fadeIn"
        style={{
          zIndex: layerZ,
          paddingTop: viewportStyle.backdropPaddingTop,
          paddingBottom: viewportStyle.backdropPaddingBottom
        }}
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dispatch-review-modal-title"
      >
        <div
          ref={dialogRef}
          onClick={e => e.stopPropagation()}
          style={{
            height: viewportStyle.dialogHeight,
            maxHeight: viewportStyle.dialogMaxHeight || 'calc(100dvh - 2rem)'
          }}
          className="w-full max-w-4xl rounded-[24px] overflow-hidden flex flex-col bg-[var(--theme-surface)]/95 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#3B1D78] shadow-[0_24px_60px_-15px_rgba(var(--theme-text-rgb),0.28)] dark:shadow-2xl"
        >
          {/* 1. Header */}
          <div className="shrink-0 px-5 sm:px-6 py-4 bg-gradient-to-r from-[#F6F1FE] via-[var(--theme-surface)] to-[var(--theme-primary-soft)] dark:from-[#160D29] dark:via-[#1E1238] dark:to-[#241349] border-b border-[var(--theme-primary-border)] dark:border-[#35105E] flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[var(--theme-primary-soft)] text-[var(--theme-primary)] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#7135B5]/50">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Read-Only Review
                </span>
                <span className="font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-[var(--theme-text-primary)] text-white dark:bg-[#35105E] dark:text-[#EEDBFF]">
                  {ticket.woNumber}
                </span>
                {evaluation.isCurrentlyReopened ? (
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border transition-all duration-200 backdrop-blur-sm ${getNeonBadgeToneClasses('amber_neon').container}`}>
                    <RotateCcw className="w-3 h-3" />
                    Re-opened (Active)
                  </span>
                ) : (
                  <StatusApprovalBadge
                    status={ticket.approvalStatus || 'APPROVED'}
                    dispatchApprovalStatus={latestApproval?.dispatchApprovalStatus || ticket.dispatchApprovalStatus}
                    woAgentStatus={latestApproval?.woAgentStatus || ticket.statusWOAgent}
                    reportStatus={ticket.reportStatusLabel}
                  />
                )}
              </div>

              <h2
                id="dispatch-review-modal-title"
                className="font-display text-base sm:text-xl font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight leading-snug break-normal [overflow-wrap:anywhere]"
              >
                Dispatch Approval Review — {ticket.customerName}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Dispatch Approval Review"
              className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center bg-white/80 hover:bg-[var(--theme-primary-soft)] text-[var(--theme-text-secondary)] border border-[var(--theme-primary-border)] dark:bg-[#22123F] dark:hover:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#3B1D78] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
            {/* 2. WO Information */}
            <section className="rounded-2xl bg-white/85 dark:bg-[#160D29]/80 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-4 space-y-3 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--theme-primary)] dark:text-[#DAB9FF]">
                <FileText className="w-4 h-4" />
                <span>WO Information</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">WO Number</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5 break-all">
                    {ticket.woNumber}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Customer &amp; ID</div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5 truncate" title={ticket.customerName}>
                    {ticket.customerName}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                    ID: {ticket.idCustomer || '-'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    <span>Appointment Date</span>
                  </div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                    {appointmentDate ? formatIndonesianWODate(appointmentDate) : '-'}
                  </div>
                  {cleanText(ticket.slotTime) && (
                    <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                      {ticket.slotTime}
                    </div>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Contractor &amp; Area</div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5 truncate" title={contractor}>
                    {contractor}
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5 truncate" title={area}>
                    Area: {area}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2 rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] shrink-0">Alamat Pelanggan</span>
                  <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white sm:text-right break-words">
                    {cleanText(ticket.streetName || ticket.address || ticket.streetAlternatif) || '-'}
                  </span>
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] px-3 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Leader / Korlap</span>
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white text-right">{leader}</span>
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] px-3 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Installer Bertugas</span>
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white text-right">{installer}</span>
                </div>
              </div>
            </section>

            {/* 3. Dispatch Approval Result */}
            <section className="rounded-2xl bg-gradient-to-br from-[var(--theme-primary-soft)]/85 via-white/95 to-[#E8F8F2]/80 dark:from-[#22123F] dark:via-[#1B1033] dark:to-[#132A28]/60 border border-[#DFD0FA] dark:border-[#4B2C8A] p-4 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                  <CheckCircle2 className="w-4 h-4 text-[#16A36A] dark:text-emerald-400" />
                  <span>Dispatch Approval Result</span>
                </div>
                {latestApproval && (
                  <StatusApprovalBadge
                    status={latestApproval.approvalStatus || ticket.approvalStatus || 'APPROVED'}
                    dispatchApprovalStatus={latestApproval.dispatchApprovalStatus || ticket.dispatchApprovalStatus}
                    woAgentStatus={latestApproval.woAgentStatus || ticket.statusWOAgent}
                    reportStatus={ticket.reportStatusLabel}
                  />
                )}
              </div>

              {latestApproval ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-xl bg-white/85 dark:bg-[#160D29]/80 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-3">
                    <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                      Status Approval Dispatch
                    </div>
                    <div className="font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                      {latestApproval.dispatchApprovalStatus || latestApproval.approvalStatus}
                    </div>
                    {latestApproval.woAgentStatus && (
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                        Status WO Agent: {latestApproval.woAgentStatus}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-white/85 dark:bg-[#160D29]/80 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-3">
                    <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Dispatch Approver</span>
                    </div>
                    <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                      {latestApproval.approvedBy || 'Dispatch'}
                    </div>
                    {latestApproval.approvedById && (
                      <div className="font-mono text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A78BFA] mt-0.5 truncate">
                        ID: {latestApproval.approvedById}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-white/85 dark:bg-[#160D29]/80 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-3">
                    <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Waktu Approval</span>
                    </div>
                    <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5 tabular-nums">
                      {formatJakartaTimestamp(latestApproval.timestamp)}
                    </div>
                  </div>

                  <div className="sm:col-span-3 rounded-xl bg-white/85 dark:bg-[#160D29]/80 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-3">
                    <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                      Catatan Approval Dispatch
                    </div>
                    <p className="text-xs text-[var(--theme-text-primary)] dark:text-[#F5EEFF] mt-1 whitespace-pre-wrap leading-relaxed">
                      {cleanText(latestApproval.approvalNotes) || 'Tidak ada catatan approval tambahan.'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-white/80 dark:bg-[#160D29]/80 border border-dashed border-[var(--theme-primary-border)] dark:border-[#4B386B] p-4 text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[var(--theme-primary)] shrink-0" />
                  <span>Data approval Dispatch historis tidak ditemukan pada record ticket ini.</span>
                </div>
              )}
            </section>

            {/* 4. Installer Evidence & Work Result */}
            <section className="rounded-2xl bg-white/85 dark:bg-[#160D29]/80 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-4 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--theme-primary)] dark:text-[#DAB9FF]">
                  <Wrench className="w-4 h-4" />
                  <span>Installer Evidence &amp; Work Result</span>
                </div>
                <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] tabular-nums">
                  {evidencePhotos.length} Foto Evidence
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Hasil Pekerjaan</div>
                  <div className="font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5">{workResult}</div>
                  {reasonReport !== '-' && (
                    <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                      Alasan/Kategori: {reasonReport}
                    </div>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">Redaman OPM</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                    {opmDbm ? `${opmDbm} dBm` : '-'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">FAT / Dropcore</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5">
                    {fatLabel || '-'}
                  </div>
                  {dropcoreLength && (
                    <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
                      Dropcore: {dropcoreLength} m
                    </div>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                  <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">SN ONT / Router</div>
                  <div className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5 break-all">
                    {ontSerial || '-'}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-[var(--theme-primary-softer)] dark:border-[#35105E] p-3">
                <div className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
                  Catatan Pekerjaan Installer
                </div>
                <p className="text-xs text-[var(--theme-text-primary)] dark:text-[#F5EEFF] mt-1 whitespace-pre-wrap leading-relaxed">
                  {installerNotes}
                </p>
              </div>

              {evidencePhotos.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-1">
                  {evidencePhotos.map((item, idx) => {
                    const isFailed = Boolean(failedImages[item.url]);
                    return (
                      <button
                        key={`${item.url}-${idx}`}
                        type="button"
                        onClick={() => !isFailed && setZoomPhoto(item)}
                        disabled={isFailed}
                        className="group text-left rounded-xl overflow-hidden border border-[var(--theme-primary-border)] dark:border-[#35105E] bg-[var(--theme-surface)] dark:bg-[#1E1238] hover:border-[var(--theme-primary)] dark:hover:border-[#A380FE] transition-all cursor-pointer disabled:cursor-default"
                      >
                        <div className="relative aspect-[4/3] bg-[var(--theme-primary-softer)] dark:bg-[#120924] flex items-center justify-center overflow-hidden">
                          {isFailed ? (
                            <div className="flex flex-col items-center gap-1 text-[#8A7BA0] dark:text-[#A78BFA] p-2 text-center">
                              <ImageOff className="w-5 h-5" />
                              <span className="text-[10px]">Gagal memuat</span>
                            </div>
                          ) : (
                            <>
                              <img
                                src={item.url}
                                alt={item.title}
                                onError={() => setFailedImages(prev => ({ ...prev, [item.url]: true }))}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                              />
                              <span className="absolute right-2 bottom-2 w-7 h-7 rounded-lg bg-[#160D29]/75 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <ZoomIn className="w-3.5 h-3.5" />
                              </span>
                            </>
                          )}
                        </div>
                        <div className="p-2 space-y-0.5">
                          <div className="text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                            {item.title}
                          </div>
                          <div className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8] truncate">
                            {item.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-dashed border-[var(--theme-primary-border)] dark:border-[#4B386B] p-4 text-xs text-[var(--theme-text-muted)] dark:text-[#CEC0E8] flex items-center gap-2">
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>Tidak ada foto evidence yang terlampir pada WO ini.</span>
                </div>
              )}
            </section>

            {/* 5. Approval & Re-open History */}
            <section className="rounded-2xl bg-white/85 dark:bg-[#160D29]/80 border border-[var(--theme-primary-border)] dark:border-[#35105E] p-4 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--theme-primary)] dark:text-[#DAB9FF]">
                  <History className="w-4 h-4" />
                  <span>Approval &amp; Re-open History</span>
                </div>
                <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A78BFA] tabular-nums">
                  {approvalHistory.length} Approval • {reopenHistory.length} Re-open
                </span>
              </div>

              {timelineEvents.length > 0 ? (
                <div className="space-y-2.5">
                  {timelineEvents.map(ev =>
                    ev.kind === 'approval' ? (
                      <div
                        key={ev.id}
                        className="rounded-xl bg-[#F4FBF7] dark:bg-emerald-950/25 border border-[#BFE8D2] dark:border-emerald-800/60 p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-bold text-[#146C43] dark:text-emerald-300">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>Dispatch Approval — {ev.statusLabel}</span>
                          </div>
                          <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                            {formatJakartaTimestamp(ev.timestamp)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">
                          Approver: <strong>{ev.actor}</strong>
                          {ev.woAgentStatus ? ` • Status WO: ${ev.woAgentStatus}` : ''}
                        </div>
                        {cleanText(ev.notes) && (
                          <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] italic">
                            Catatan: “{ev.notes}”
                          </div>
                        )}
                      </div>
                    ) : (
                      <div
                        key={ev.id}
                        className="rounded-xl bg-[#FFF8EB] dark:bg-amber-950/30 border border-[#F5D69B] dark:border-amber-800/60 p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-bold text-[#9D661F] dark:text-amber-300">
                            <RotateCcw className="w-4 h-4 shrink-0" />
                            <span>Ticket Re-opened</span>
                          </div>
                          <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                            {formatJakartaTimestamp(ev.timestamp)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">
                          Dilakukan oleh: <strong>{ev.actor}</strong>
                          {ev.actorRole ? ` (${ev.actorRole})` : ''}
                          {ev.previousStatus ? ` • Dari: ${ev.previousStatus}` : ''}
                        </div>
                        <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#FDE68A] bg-white/70 dark:bg-black/20 rounded-lg px-2.5 py-1.5 border border-[#F5D69B]/60 dark:border-amber-800/40">
                          Alasan: {ev.reason}
                        </div>
                      </div>
                    )
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--theme-surface)] dark:bg-[#1E1238] border border-dashed border-[var(--theme-primary-border)] dark:border-[#4B386B] p-4 text-xs text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                  Belum ada riwayat approval atau re-open tercatat.
                </div>
              )}
            </section>
          </div>

          {/* Read-Only Footer: Strictly Close button ONLY */}
          <div className="shrink-0 px-5 sm:px-6 py-3.5 bg-[#F6F1FE] dark:bg-[#160D29] border-t border-[var(--theme-primary-border)] dark:border-[#35105E] flex items-center justify-between gap-3">
            <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
              Tampilan peninjauan hanya-baca (Read-Only).
            </span>
            <button
              type="button"
              onClick={onClose}
              className="btn-3d-primary px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>

      {/* Nested Photo Lightbox */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn"
          style={{ zIndex: lightboxLayerZ }}
          onClick={() => setZoomPhoto(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="max-w-4xl w-full rounded-2xl overflow-hidden bg-[#160D29] border border-[#4B2C8A] shadow-2xl flex flex-col max-h-[90dvh]"
          >
            <div className="px-4 py-3 bg-[#1E1238] border-b border-[#35105E] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">{zoomPhoto.title}</div>
                <div className="text-[11px] text-[#DAB9FF] flex flex-wrap items-center gap-2">
                  <span>{zoomPhoto.subtitle}</span>
                  {isValidCoordinatePair(zoomPhoto.latitude, zoomPhoto.longitude) && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <MapPin className="w-3 h-3" />
                      {formatCoordinates(zoomPhoto.latitude!, zoomPhoto.longitude!)}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                aria-label="Tutup pratinjau foto"
                className="w-8 h-8 rounded-lg bg-[#35105E] hover:bg-[var(--theme-primary-deep)] text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 flex items-center justify-center bg-black/40">
              <img
                src={zoomPhoto.url}
                alt={zoomPhoto.title}
                className="max-w-full max-h-[75dvh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
};
