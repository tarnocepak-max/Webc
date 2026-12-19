import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ticket, GeotagStatus, TechnicalPhotoSlotKey, DispatchApprovalWoAgentStatus } from '../../types/index.ts';
import { useApp } from '../../context/AppContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { useVisualViewportModal } from '../../hooks/useVisualViewportModal';
import { useModalLayer } from '../../hooks/useModalLayer';
import { WoVerificationRemarksModal } from './WoVerificationRemarksModal';
import { StatusAgentBadge, StatusApprovalBadge } from '../common/Badge';
import {
  ApprovalCategoryIcon,
  ApprovalStatusSelect,
  getApprovalStatusConfig
} from '../common/ApprovalStatusSelect';
import {
  SearchableInstallerSelect,
  type SearchableInstallerOption
} from '../common/SearchableInstallerSelect';
import { TicketLiveChat } from '../chat/TicketLiveChat';
import { TechnicalReportForm } from './TechnicalReportForm';
import { HistoryProgressReportView } from '../reports/HistoryProgressReportView';
import {
  isTicketAssigned,
  isTicketCheckedIn,
  getTicketCanonicalReportStatus,
  getTicketCanonicalApprovalStatus,
  isTicketClosed as isLifecycleClosed,
  DISPATCH_APPROVAL_OPTIONS,
  getDispatchApprovalOutcomeLabel,
  getRecommendedDispatchWoAgentStatus,
  getTicketDispatchWoAgentOutcome
} from '../../services/woLifecycleService';
import { getSafePreviewUrl } from '../../services/storageCompatibility';
import { formatAppointmentDateDisplay } from '../../services/appointmentDateParser';
import { formatJakartaTimeOnly } from '../../services/workSessionService';
import {
  buildGoogleMapsCoordinateUrl,
  buildGoogleMapsSearchUrl,
  formatCoordinates,
  isValidCoordinatePair
} from '../../services/mapsService';
import { isContractorScopeMatchClient, isTicketInLeaderScope } from '../../services/assignmentClientHelpers';
import {
  extractFullViewWhitelistSections,
  isEmptyImportValue
} from '../../services/importWhitelistCore';
import { GeoLocationMiniMap } from '../maps/GeoLocationMiniMap';
import { WorkOrderLocationsCard } from '../maps/WorkOrderLocationsCard';
import { QuickCopyWoPanel } from './QuickCopyWoPanel';
import { LeaveOverrideConfirmModal } from './LeaveOverrideConfirmModal';
import {
  canCloseLeaveOverrideModal,
  executeLeaveOverrideSubmission,
  extractInstallerLeaveConflict,
  type LeaveOverrideModalState,
  type LeaveOverrideRetryResult
} from '../../utils/staffLeaveHelpers';
import {
  X,
  MessageSquare,
  RotateCcw,
  Phone,
  MapPin,
  Clock,
  Calendar,
  Building2,
  Wrench,
  User,
  ShieldCheck,
  CheckCircle2,
  FileText,
  AlertCircle,
  ThumbsDown,
  Copy,
  Zap,
  Lock,
  Gauge,
  Network,
  Camera,
  ZoomIn,
  Save,
  Navigation,
  ArrowRight,
  Printer,
  History,
  ImageOff,
  Satellite,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  AlertTriangle
} from 'lucide-react';

interface TicketDetailModalProps {
  ticket: Ticket | null;
  isOpen: boolean;
  onClose: () => void;
  onApprovedAndClosed?: () => void;
  onOpenWhatsApp: (ticket: Ticket) => void;
  defaultTab?: 'overview' | 'report' | 'chat' | 'history';
}

interface EvidencePhotoItem {
  id: string;
  url: string;
  title: string;
  subtitle: string;
  slotKey?: TechnicalPhotoSlotKey;
  latitude?: number;
  longitude?: number;
  gpsAccuracyMeters?: number;
  capturedAtIso?: string;
  geotagStatus?: GeotagStatus;
  captureMethod?: 'camera' | 'gallery';
}

export const TicketDetailModal: React.FC<TicketDetailModalProps> = ({
  ticket,
  isOpen,
  onClose,
  onApprovedAndClosed,
  onOpenWhatsApp,
  defaultTab = 'overview'
}) => {
  const {
    currentUser,
    users,
    isDataLoading,
    updateTicket,
    assignTicketPersonnel,
    reopenTicket,
    approveProgressReport,
    rejectProgressReport,
    getTicketUnreadCount,
    setTicketChatCategory,
    getMessagesForTicket,
    ticketActivities,
    loadTicketDetailOnDemand,
    markTicketEditing,
    toast
  } = useApp();
  const { isCompactUI } = useResponsiveViewport();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const vv = useVisualViewportModal(isOpen, dialogRef);
  const modalLayerZ = useModalLayer(isOpen, { tier: 'modal' });

  // Dispatcher verification & decision state
  const [selectedWoAgentStatus, setSelectedWoAgentStatus] = useState<DispatchApprovalWoAgentStatus>('Done');
  const [decisionNotes, setDecisionNotes] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isAssigningInstaller, setIsAssigningInstaller] = useState(false);
  const leaveOverrideInFlightRef = useRef(false);
  const [leaveConflictModal, setLeaveConflictModal] = useState<LeaveOverrideModalState | null>(null);
  const [confirmRemarksAction, setConfirmRemarksAction] = useState<'APPROVED' | 'REVISION_REQUESTED' | null>(null);
  const [confirmRemarksError, setConfirmRemarksError] = useState<string | null>(null);

  const scopedInstallers = useMemo(() => {
    const activeInstallers = (users || []).filter(
      u =>
        String(u.role || '').trim().toLowerCase() === 'installer' &&
        u.active !== false &&
        !u.isDeleted &&
        !u.isArchived
    );
    if (currentUser.role !== 'leader') return activeInstallers;
    if (!currentUser.contractorId && !currentUser.contractor) return activeInstallers;
    return activeInstallers.filter(u =>
      isContractorScopeMatchClient(
        currentUser.contractorId,
        currentUser.contractor,
        u.contractorId,
        u.contractor
      )
    );
  }, [users, currentUser.role, currentUser.contractorId, currentUser.contractor]);

  // Reopen ticket banner state
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [isReopening, setIsReopening] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);

  // Technical report editor & chat visibility
  const [showReportEditor, setShowReportEditor] = useState(defaultTab === 'report');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInitialCategory, setChatInitialCategory] = useState<string | undefined>(undefined);

  // Evidence lightbox & error fallback
  const [zoomPhoto, setZoomPhoto] = useState<EvidencePhotoItem | null>(null);
  const lightboxLayerZ = useModalLayer(Boolean(isOpen && zoomPhoto), { tier: 'nested' });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isHistoryOpen, setIsHistoryOpen] = useState(defaultTab === 'history');

  const chatSectionRef = useRef<HTMLDivElement>(null);
  const historySectionRef = useRef<HTMLDivElement>(null);

  const unreadChatCount = ticket ? getTicketUnreadCount(ticket.id) : 0;

  useEffect(() => {
    if (!isOpen || !ticket) return;
    setShowReopenModal(false);
    setDecisionError(null);
    setSelectedWoAgentStatus(getRecommendedDispatchWoAgentStatus(ticket));
    setDecisionNotes(ticket.approvalNotes || ticket.remarksAgent || '');
    setShowReportEditor(defaultTab === 'report');
    setIsHistoryOpen(defaultTab === 'history');
    setChatInitialCategory(undefined);
    setZoomPhoto(null);
    setFailedImages({});

    // Respect unread preservation invariant:
    // If ticket has unread chat messages and user didn't explicitly open 'chat' tab, keep LiveChat folded until clicked.
    const initialUnread = getTicketUnreadCount(ticket.id);
    const openImmediately = defaultTab === 'chat' || initialUnread === 0;
    setIsChatOpen(openImmediately);

    // Single-WO on-demand hydration without refetching the entire WO database
    void loadTicketDetailOnDemand(ticket.id);

    if (defaultTab === 'chat') {
      const timer = setTimeout(() => {
        chatSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 180);
      return () => clearTimeout(timer);
    }

    if (defaultTab === 'history') {
      const timer = setTimeout(() => {
        historySectionRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [isOpen, defaultTab, ticket?.id]);

  // Active-edit protection: prevent SSE / delta sync from clobbering active edits inside this modal
  const hasUnsavedDecisionNotes = Boolean(
    isOpen &&
      ticket &&
      decisionNotes.trim() !== (ticket.approvalNotes || ticket.remarksAgent || '').trim()
  );
  const isEditingModalActive = Boolean(
    isOpen &&
      ticket?.id &&
      (showReportEditor ||
        showReopenModal ||
        isApproving ||
        isRejecting ||
        isSavingNote ||
        hasUnsavedDecisionNotes)
  );

  useEffect(() => {
    if (!ticket?.id) return;
    if (isEditingModalActive) {
      markTicketEditing(ticket.id, true);
    } else {
      markTicketEditing(ticket.id, false);
    }
    return () => {
      markTicketEditing(ticket.id, false);
    };
  }, [ticket?.id, isEditingModalActive, markTicketEditing]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomPhoto) {
          setZoomPhoto(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, zoomPhoto, onClose]);

  const ticketMessages = useMemo(() => {
    if (!ticket) return [];
    return getMessagesForTicket(ticket.id);
  }, [ticket, getMessagesForTicket]);

  const relatedActivities = useMemo(() => {
    if (!ticket) return [];
    return (ticketActivities || [])
      .filter(a => a.ticketId === ticket.id || a.woNumber === ticket.woNumber)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [ticket, ticketActivities]);

  // Deduplicated real photo evidence from 6-slot geotag photoSlots, technicalReport, signature, and LiveChat image attachments
  const evidencePhotos = useMemo<EvidencePhotoItem[]>(() => {
    if (!ticket) return [];
    const seenUrls = new Set<string>();
    const items: EvidencePhotoItem[] = [];

    const pushPhoto = (
      url: string | undefined | null,
      title: string,
      subtitle: string,
      idPrefix: string,
      geo?: Partial<EvidencePhotoItem>
    ) => {
      if (!url || typeof url !== 'string' || !url.trim()) return;
      const safe = getSafePreviewUrl(url.trim());
      if (!safe || seenUrls.has(safe)) return;
      seenUrls.add(safe);
      items.push({
        id: `${idPrefix}-${items.length + 1}`,
        url: safe,
        title,
        subtitle,
        ...geo
      });
    };

    const tr = ticket.technicalReport;
    if (tr) {
      if (Array.isArray(tr.photoSlots)) {
        tr.photoSlots.forEach((slot, idx) => {
          if (!slot || !slot.url) return;
          const timeLabel = slot.capturedAtIso
            ? `${formatJakartaTimeOnly(slot.capturedAtIso)} WIB`
            : slot.capturedAt || '';
          const st = slot.speedtest;
          const speedLabel = st
            ? [
                typeof st.downloadMbps === 'number' ? `DL ${st.downloadMbps} Mbps` : '',
                typeof st.uploadMbps === 'number' ? `UL ${st.uploadMbps} Mbps` : '',
                typeof st.pingMs === 'number' ? `Ping ${st.pingMs} ms` : ''
              ]
                .filter(Boolean)
                .join(' / ')
            : '';
          const sub = [slot.badgeText, speedLabel, timeLabel].filter(Boolean).join(' · ') || 'Bukti SOP';
          pushPhoto(slot.url, slot.title || `Bukti SOP #${idx + 1}`, sub, `tr-slot-${slot.slotKey || idx}`, {
            slotKey: slot.slotKey,
            latitude: slot.latitude,
            longitude: slot.longitude,
            gpsAccuracyMeters: slot.gpsAccuracyMeters,
            capturedAtIso: slot.capturedAtIso,
            geotagStatus: slot.geotagStatus,
            captureMethod: slot.captureMethod
          });
        });
      }
      pushPhoto(tr.photoBeforeUrl, 'Foto Kondisi Awal', 'Technical Report (Before)', 'tr-before');
      pushPhoto(tr.photoAfterUrl, 'Foto Hasil & OPM', tr.opticalPowerRx || tr.opticalPowerDbm || 'Technical Report (After)', 'tr-after');
      if (Array.isArray(tr.photos)) {
        tr.photos.forEach((p, idx) => {
          pushPhoto(p, `Lampiran Teknis #${idx + 1}`, tr.deviceSerialNumber || 'Technical Report', `tr-photo-${idx}`);
        });
      }
    }

    pushPhoto(ticket.customerSignatureUrl, 'Tanda Tangan Pelanggan', 'Konfirmasi Instalasi', 'cust-sig');

    ticketMessages.forEach(msg => {
      if (!Array.isArray(msg.attachments)) return;
      msg.attachments.forEach((att, idx) => {
        if (!att.url) return;
        const mime = String(att.mimeType || '').toLowerCase();
        const isImg = mime.startsWith('image/') || att.url.startsWith('data:image/') || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(att.url);
        if (!isImg) return;
        pushPhoto(
          att.url,
          att.fileName || `Bukti LiveChat #${idx + 1}`,
          `${msg.senderName} · ${msg.category && msg.category.toUpperCase() !== 'UNCLASSIFIED' ? msg.category : 'LiveChat'}`,
          `chat-${att.id || idx}`
        );
      });
    });

    if (Array.isArray(ticket.kendalaReports)) {
      ticket.kendalaReports.forEach((kr, idx) => {
        if (!kr?.photoUrl) return;
        const timeStr = kr.createdAt ? `${formatJakartaTimeOnly(kr.createdAt)} WIB` : '';
        const sub = [kr.installerName, kr.reasonLabel || 'KENDALA', timeStr].filter(Boolean).join(' · ');
        pushPhoto(
          kr.photoUrl,
          `Foto Kendala Lapangan #${idx + 1}`,
          sub,
          `kendala-${kr.id || idx}`
        );
      });
    }

    return items;
  }, [ticket, ticketMessages, currentUser.role]);

  if (!isOpen || !ticket) return null;

  const hasValue = (val: unknown): boolean => !isEmptyImportValue(val);

  const scrollToChat = () => {
    setIsChatOpen(true);
    setTimeout(() => {
      chatSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 80);
  };

  const handleCopyWO = async () => {
    try {
      await navigator.clipboard.writeText(ticket.woNumber);
      toast.success(`WO Number ${ticket.woNumber} disalin ke clipboard.`);
    } catch {
      toast.info(`WO Number: ${ticket.woNumber}`);
    }
  };

  const handleConfirmReopen = async () => {
    if (isReopening) return;
    const trimmed = reopenReason.trim();
    if (trimmed.length < 10) {
      setReopenError('Alasan Re-open wajib diisi minimal 10 karakter.');
      return;
    }
    setReopenError(null);
    setIsReopening(true);
    const res = await reopenTicket(ticket.id, trimmed);
    setIsReopening(false);
    if (res.success) {
      setShowReopenModal(false);
      setReopenReason('');
    } else if (res.error) {
      setReopenError(res.error);
    }
  };

  const handleOpenApproveConfirm = () => {
    if (isApproving || isRejecting || ticket.approvalStatus !== 'BUTUH APPROVAL') return;
    setDecisionError(null);
    setConfirmRemarksError(null);
    setConfirmRemarksAction('APPROVED');
  };

  const handleOpenRejectConfirm = () => {
    if (isApproving || isRejecting || ticket.approvalStatus !== 'BUTUH APPROVAL') return;
    setDecisionError(null);
    setConfirmRemarksError(null);
    setConfirmRemarksAction('REVISION_REQUESTED');
  };

  const handleConfirmRemarksModal = async (trimmedRemarks: string) => {
    if (!confirmRemarksAction || isApproving || isRejecting) return;
    setConfirmRemarksError(null);
    setDecisionError(null);

    if (confirmRemarksAction === 'APPROVED') {
      setIsApproving(true);
      const result = await approveProgressReport(ticket.id, trimmedRemarks, {
        woAgentStatus: selectedWoAgentStatus,
        remarksAgent: trimmedRemarks
      });
      setIsApproving(false);
      if (result && result.success) {
        setConfirmRemarksAction(null);
        setDecisionNotes('');
        onClose();
        onApprovedAndClosed?.();
      } else if (result?.error) {
        setConfirmRemarksError(result.error);
        setDecisionError(result.error);
        toast.error(result.error, 'Gagal Dispatch Approval');
      }
      return;
    }

    setIsRejecting(true);
    const res = await rejectProgressReport(ticket.id, trimmedRemarks);
    setIsRejecting(false);
    if (res && res.success) {
      setConfirmRemarksAction(null);
      setDecisionNotes('');
    } else if (res?.error) {
      setConfirmRemarksError(res.error);
      setDecisionError(res.error);
    }
  };

  const handleSaveInternalNote = async () => {
    if (isSavingNote) return;
    setIsSavingNote(true);
    const res = updateTicket(ticket.id, { remarksAgent: decisionNotes.trim() }, 'Simpan catatan pemeriksaan dispatcher');
    setIsSavingNote(false);
    if (res && !res.success && res.error) {
      setDecisionError(res.error);
      toast.error(res.error, 'Gagal Menyimpan Catatan');
    } else {
      toast.success('Catatan pemeriksaan dispatcher berhasil disimpan.');
    }
  };

  const canManageApproval = currentUser.role === 'dispatch' || currentUser.role === 'super_admin';
  const isTicketClosed = isLifecycleClosed(ticket);
  const approvedOutcome = getTicketDispatchWoAgentOutcome(ticket);
  const dispatchApprovalLabel =
    ticket.dispatchApprovalStatus ||
    (approvedOutcome ? getDispatchApprovalOutcomeLabel(approvedOutcome) : undefined);
  const selectedApprovalOption =
    DISPATCH_APPROVAL_OPTIONS.find(opt => opt.woAgentStatus === selectedWoAgentStatus) ||
    DISPATCH_APPROVAL_OPTIONS[0];
  const selectedApprovalConfig = getApprovalStatusConfig(selectedWoAgentStatus);

  // Lifecycle steps (preserved 7-step MoraJaws contract)
  const lifecycleSteps = [
    { label: '1. Import', done: Boolean(ticket.createdAt), detail: ticket.appointmentDate || '-' },
    { label: '2. Distribusi', done: Boolean(ticket.leaderName), detail: ticket.leaderName || 'Unmapped' },
    { label: '3. Assign', done: isTicketAssigned(ticket), detail: ticket.installerName || 'Belum Assign' },
    { label: '4. Check-in', done: isTicketCheckedIn(ticket), detail: ticket.checkInAt ? 'Kamera+GPS' : 'Belum' },
    {
      label: '5. Report',
      done: getTicketCanonicalReportStatus(ticket) !== 'NONE',
      detail: getTicketCanonicalReportStatus(ticket) !== 'NONE' ? getTicketCanonicalReportStatus(ticket) : 'Belum'
    },
    {
      label: '6. Approval',
      done: getTicketCanonicalApprovalStatus(ticket) === 'APPROVED',
      detail: getTicketCanonicalApprovalStatus(ticket) !== 'NONE' ? getTicketCanonicalApprovalStatus(ticket) : '-'
    },
    { label: '7. Closed', done: isLifecycleClosed(ticket), detail: isLifecycleClosed(ticket) ? 'CLOSED' : 'Open' }
  ];
  const completedStepsCount = lifecycleSteps.filter(s => s.done).length;

  // Derived Telemetry Values (strictly from real fields)
  const latestProgress = ticket.progressReports?.[0];
  const rawOpmValue =
    ticket.technicalReport?.opticalPowerRx ||
    ticket.technicalReport?.opticalPowerDbm ||
    (hasValue(ticket.rosetRedamanDbm) ? `${ticket.rosetRedamanDbm}` : '');
  const numericOpm = rawOpmValue ? parseFloat(String(rawOpmValue).replace(/[^\d.-]/g, '')) : NaN;
  const isOpmValid = !Number.isNaN(numericOpm) && numericOpm <= -8 && numericOpm >= -25;

  const serialOnt =
    ticket.technicalReport?.deviceSerialNumber ||
    ticket.ontSerialNumber ||
    ticket.routerSerialNumber ||
    '';

  const dropcoreMeter = ticket.dropcoreLengthMeter ?? ticket.dropcoreLength;
  const fatLabel = ticket.fatCode || ticket.fat;

  const tier1Label =
    latestProgress?.reportStatusLabel ||
    latestProgress?.reportStatus ||
    ticket.reportStatusLabel ||
    ticket.technicalReport?.workResult ||
    ticket.statusWOInstaller ||
    '-';
  const tier2Label =
    latestProgress?.reasonReportLabel ||
    latestProgress?.reasonReport ||
    ticket.reasonReportLabel ||
    '-';

  const topGradientBar =
    ticket.approvalStatus === 'BUTUH APPROVAL'
      ? 'from-[#C88735] via-[var(--theme-primary)] to-[#218A63] dark:from-[#E59A27] dark:via-[#7135B5] dark:to-[#16A36A]'
      : ticket.approvalStatus === 'APPROVED'
      ? 'from-[#218A63] via-[var(--theme-secondary)] to-[#2E7D8B] dark:from-[#10B981] dark:via-[#16A36A] dark:to-[#059669]'
      : ticket.approvalStatus === 'REJECTED' || ticket.approvalStatus === 'REVISI'
      ? 'from-[#D45B66] via-[#C88735] to-[#9B2C37] dark:from-[#EF4444] dark:via-[#DC2626] dark:to-[#B91C1C]'
      : 'from-[var(--theme-primary)] via-[var(--theme-secondary)] to-[var(--theme-primary-deep)] dark:from-[#7135B5] dark:via-[#A78BFA] dark:to-[#35105E]';

  const mapsQuery =
    hasValue(ticket.latitude) && hasValue(ticket.longitude)
      ? `${ticket.latitude},${ticket.longitude}`
      : buildGoogleMapsSearchUrl(ticket).address || '';

  const whitelistSections = extractFullViewWhitelistSections(ticket, {
    formatDate: formatAppointmentDateDisplay
  });

  // Operational field telemetry (strictly excluding any of the 22 whitelist fields to guarantee zero duplicates)
  const fieldTelemetryFields: { label: string; value: unknown; mono?: boolean }[] = [
    { label: 'Port FAT', value: ticket.fatPort, mono: true },
    { label: 'Redaman FAT', value: hasValue(ticket.fatRedamanDbm) ? `${ticket.fatRedamanDbm} dBm` : '', mono: true },
    { label: 'Dropcore', value: hasValue(dropcoreMeter) ? `${dropcoreMeter} Meter` : '', mono: true },
    { label: 'Brand ONT', value: hasValue(ticket.ontBrand) ? `${ticket.ontBrand} ${ticket.ontModel || ''}`.trim() : '' },
    { label: 'SN ONT', value: ticket.ontSerialNumber, mono: true },
    { label: 'MAC ONT', value: ticket.ontMacAddress, mono: true },
    { label: 'Router', value: hasValue(ticket.routerBrand) ? `${ticket.routerBrand} ${ticket.routerModel || ''}`.trim() : ticket.router },
    { label: 'SN Router', value: ticket.routerSerialNumber, mono: true },
    { label: 'STB 1 SN', value: ticket.stb1Sn || ticket.stbSerialNumber, mono: true },
    { label: 'Status OLT', value: ticket.oltRegistrationStatus }
  ].filter(f => hasValue(f.value));

  const modalContent = (
    <div
      style={{
        zIndex: modalLayerZ,
        ...(vv.keyboardInset > 0 ? { paddingBottom: `${vv.keyboardInset}px` } : {})
      }}
      className={`fixed inset-0 flex items-start sm:items-center justify-center bg-[var(--theme-text-primary)]/45 dark:bg-[#160D29]/65 backdrop-blur-sm transition-opacity ${
        isCompactUI ? 'p-0' : 'p-2 sm:p-4 lg:p-6'
      }`}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-ticket-title"
        onClick={e => e.stopPropagation()}
        style={
          vv.viewportHeight
            ? {
                maxHeight: isCompactUI
                  ? `${vv.viewportHeight}px`
                  : `${Math.max(360, vv.viewportHeight - (vv.isKeyboardOpen ? 12 : 32))}px`
              }
            : undefined
        }
        className={`relative w-full bg-white/95 dark:bg-[#1E1238] shadow-2xl border border-[var(--theme-border)] dark:border-[#35105E] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
          isCompactUI ? 'h-dvh rounded-none max-w-full' : 'max-w-7xl max-h-[94dvh] rounded-2xl'
        }`}
      >
        {/* TOP WORK DURATION & SESSION STRIP */}
        <div className="w-full bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] px-4 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-b border-[var(--theme-border)] dark:border-[#35105E] shrink-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
              Durasi Kerja: {ticket.workDurationFormatted || (ticket.checkInAt ? 'Sedang Dikerjakan' : 'Belum Check-in')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--theme-text-muted)] dark:text-[#A78BFA]">
            <Lock className="w-3 h-3" />
            <span className="truncate max-w-[260px]">
              Sesi: {currentUser.name} ({currentUser.role})
            </span>
          </div>
        </div>

        {/* MODAL HEADER */}
        <div
          className={`bg-white/95 dark:bg-[#1E1238] border-b border-[var(--theme-border)] dark:border-[#35105E] flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0 ${
            isCompactUI ? 'px-3.5 py-3' : 'px-5 py-3.5'
          }`}
        >
          {/* Left: Title + Category + Cust ID */}
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 bg-[var(--theme-surface-soft)] dark:bg-[#160D29] px-2.5 py-1 rounded-lg border border-[var(--theme-border)] dark:border-[#4B386B] shadow-inner">
              <span
                id="modal-ticket-title"
                className="font-mono font-extrabold text-[15px] sm:text-[17px] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tracking-tight tabular-nums"
              >
                {ticket.woNumber}
              </span>
              <button
                type="button"
                onClick={handleCopyWO}
                className="btn-3d-icon w-6 h-6 rounded-md cursor-pointer"
                title="Salin Work Order Number"
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>

            {hasValue(ticket.ticketCategory) && (
              <span className="px-2.5 py-1 rounded-full bg-[var(--theme-primary-deep)] dark:bg-[#35105E] text-white text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 shadow-xs">
                <Zap className="w-3 h-3 text-[var(--theme-secondary-soft)] dark:text-[#DAB9FF]" />
                <span>{ticket.ticketCategory}</span>
              </span>
            )}

            {ticket.isArchived && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--theme-bg-secondary)] dark:bg-slate-700 text-[var(--theme-text-secondary)] dark:text-slate-200 text-[10px] font-bold uppercase">
                Archived
              </span>
            )}
          </div>

          {/* Right: 3D Tactile Header Action Utilities */}
          <div className="flex flex-wrap items-center justify-end gap-2 w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={scrollToChat}
              className="btn-3d-ceramic h-8 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer lg:hidden"
              title="Buka & gulir ke LiveChat"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#7135B5]" />
              <span>Chat</span>
              {unreadChatCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-[#D45B66] dark:bg-[#DC4C5A] text-white">
                  {unreadChatCount > 99 ? '99+' : unreadChatCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenWhatsApp(ticket)}
              className="btn-3d-success h-8 px-3 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              title="Kirim / Update Status WhatsApp Pelanggan"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>

            {isTicketClosed && canManageApproval && (
              <button
                type="button"
                onClick={() => setShowReopenModal(v => !v)}
                className="btn-3d-warning h-8 px-3 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reopen</span>
              </button>
            )}
          </div>
        </div>

        {/* Reopen Ticket Inline Banner */}
        {showReopenModal && (
          <div className="p-4 bg-[#FFF2D9] dark:bg-amber-950/70 border-b border-[#F2CF95] dark:border-amber-800 text-xs space-y-2.5 shrink-0">
            <div className="font-bold text-[#9D661F] dark:text-amber-200 flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4 text-[#C88735] dark:text-amber-600" />
              <span>Buka Kembali Tiket (Reopen Work Order)</span>
            </div>
            <div className="flex flex-col sm:flex-row items-center gap-2">
              <input
                type="text"
                placeholder="Alasan reopen min. 10 karakter (contoh: keluhan ulang pelanggan, redaman drop kembali)..."
                value={reopenReason}
                onChange={e => {
                  setReopenReason(e.target.value);
                  if (reopenError) setReopenError(null);
                }}
                disabled={isReopening}
                className="w-full sm:flex-1 px-3 py-2 border border-[#F2CF95] dark:border-amber-800 rounded-lg bg-white dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white text-xs disabled:opacity-60"
              />
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setShowReopenModal(false);
                    setReopenError(null);
                  }}
                  disabled={isReopening}
                  className="btn-3d-ceramic px-3 py-2 rounded-lg font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmReopen}
                  disabled={isReopening || reopenReason.trim().length < 10}
                  className="btn-3d-warning px-4 py-2 rounded-lg font-bold text-xs disabled:opacity-40 cursor-pointer"
                >
                  {isReopening ? 'Memproses...' : 'Buka Kembali'}
                </button>
              </div>
            </div>
            {reopenError && (
              <div className="text-[11px] font-semibold text-[#9B2C37] dark:text-rose-300">
                {reopenError}
              </div>
            )}
          </div>
        )}

        {/* SCROLLABLE INTERACTIVE BODY STAGE */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[var(--theme-bg)] dark:bg-[#140827] p-3.5 sm:p-5 space-y-5 text-xs">
          {(ticket.rescheduledToWoNumber || ticket.rescheduledToWoId || ticket.rescheduledFromWoNumber || ticket.rescheduledFromWoId) && (
            <section
              data-testid="wo-reschedule-lineage-banner"
              className="rounded-xl p-3.5 border border-[var(--theme-primary-border)] dark:border-[#4B386B] bg-[var(--theme-primary-soft)]/70 dark:bg-[#22123F] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-[var(--theme-primary)] dark:bg-[#58149C] text-white text-[10px] font-bold uppercase tracking-wider">
                    {ticket.rescheduledToWoNumber || ticket.rescheduledToWoId
                      ? 'Histori Reschedule (WO Lama)'
                      : 'WO Baru Hasil Reschedule'}
                  </span>
                  {ticket.rescheduledToWoNumber && (
                    <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">
                      Digantikan oleh WO Baru:{' '}
                      <strong className="font-mono text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{ticket.rescheduledToWoNumber}</strong>
                    </span>
                  )}
                  {ticket.rescheduledFromWoNumber && (
                    <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">
                      Dari WO Lama:{' '}
                      <strong className="font-mono text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{ticket.rescheduledFromWoNumber}</strong>
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  {ticket.rescheduledBy && <span>Oleh: <strong className="text-[var(--theme-text-primary)] dark:text-white">{ticket.rescheduledBy}</strong></span>}
                  {ticket.rescheduledAt && (
                    <span>· {new Date(ticket.rescheduledAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB</span>
                  )}
                  {ticket.rescheduleReason && <span>· Alasan: &ldquo;{ticket.rescheduleReason}&rdquo;</span>}
                </div>
              </div>
            </section>
          )}

          {/* QUICK COPY INFORMATION PANEL (4 Core WO Fields) */}
          <QuickCopyWoPanel ticket={ticket} variant="modal" />

          {/* ============================================================== */}
          {/* ZONE 1: DISPATCH APPROVAL & VERIFIKASI HUB                     */}
          {/* ============================================================== */}
          <section className="bg-white/95 dark:bg-[#1E1238] rounded-xl shadow-md p-4 sm:p-5 relative overflow-hidden border border-[var(--theme-border)] dark:border-[#35105E] space-y-4">
            <div className={`absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r ${topGradientBar}`} />

            {/* Banner Header & Lifecycle Pill */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
              <div className="flex items-start sm:items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    ticket.approvalStatus === 'APPROVED'
                      ? 'bg-[#E4F5EC] dark:bg-[#16A36A]/15 text-[#218A63] dark:text-[#16A36A]'
                      : ticket.approvalStatus === 'REJECTED' || ticket.approvalStatus === 'REVISI'
                      ? 'bg-[#FCE9EB] dark:bg-[#DC4C5A]/15 text-[#9B2C37] dark:text-[#DC4C5A]'
                      : 'bg-[#FFF2D9] dark:bg-[#E59A27]/15 text-[#9D661F] dark:text-[#D97706]'
                  }`}
                >
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-[15px] sm:text-[16px] text-[var(--theme-text-primary)] dark:text-white">
                      Verifikasi Hasil Pengerjaan Teknisi Lapangan
                    </h3>
                    <StatusApprovalBadge
                      status={ticket.approvalStatus}
                      dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                      woAgentStatus={ticket.statusWOAgent}
                      reportStatus={ticket.reportStatusLabel}
                    />
                  </div>
                  <div className="text-[12px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                    <span>
                      Teknisi: <strong className="text-[var(--theme-text-primary)] dark:text-white">{ticket.installerName || 'Belum Ditugaskan'}</strong>
                      {ticket.contactorName ? ` (${ticket.contactorName})` : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Mulai:{' '}
                      <strong className="text-[var(--theme-text-primary)] dark:text-white font-mono">
                        {ticket.workStartedAt
                          ? new Date(ticket.workStartedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                          : ticket.checkInAt
                          ? new Date(ticket.checkInAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                          : '-'}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Durasi:{' '}
                      <strong className="text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-mono font-bold">
                        {ticket.workDurationFormatted || (ticket.checkInAt ? 'Aktif' : '-')}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 px-3.5 py-2 bg-[var(--theme-primary-soft)] dark:bg-[#261942] rounded-xl border border-[var(--theme-border)] dark:border-[#4B386B] self-start lg:self-auto shrink-0">
                <Gauge className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                <div className="flex flex-col text-right">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#A78BFA]">
                    Lifecycle Progress
                  </span>
                  <span className="font-mono text-[12px] font-bold text-[#218A63] dark:text-[#16A36A] tabular-nums">
                    {completedStepsCount}/7 TAHAP SELESAI
                  </span>
                </div>
              </div>
            </div>

            {/* 4 Precision Telemetry Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {/* 1. Redaman OPM */}
              <div className="bg-[var(--theme-surface-soft)] dark:bg-[#160D29] rounded-xl p-3.5 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] hover:shadow-sm transition-all">
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)]">Redaman OPM ONT</span>
                  {rawOpmValue ? (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isOpmValid
                          ? 'bg-[#E4F5EC] dark:bg-[#16A36A]/15 text-[#218A63] dark:text-[#16A36A]'
                          : 'bg-[#FFF2D9] dark:bg-[#E59A27]/15 text-[#9D661F] dark:text-[#D97706]'
                      }`}
                    >
                      {isOpmValid ? 'PASS (-8 s/d -25)' : 'PERLU CEK'}
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono text-[var(--theme-text-muted)]">Belum Diisi</span>
                  )}
                </div>
                <div className="flex items-baseline gap-1">
                  <span
                    className={`font-mono text-[22px] font-bold tracking-tight tabular-nums ${
                      rawOpmValue ? (isOpmValid ? 'text-[#218A63] dark:text-[#16A36A]' : 'text-[#9D661F] dark:text-[#D97706]') : 'text-[var(--theme-text-muted)]'
                    }`}
                  >
                    {rawOpmValue ? String(rawOpmValue).replace(/\s*dBm/i, '') : '-'}
                  </span>
                  {rawOpmValue && <span className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">dBm</span>}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-1 truncate">
                  {hasValue(ticket.technicalReport?.opticalPowerRx) ? 'Data Technical Report OPM' : 'Menunggu input teknisi'}
                </div>
              </div>

              {/* 2. SN ONT / Modem */}
              <div className="bg-[var(--theme-surface-soft)] dark:bg-[#160D29] rounded-xl p-3.5 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] hover:shadow-sm transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)]">SN ONT / Modem</span>
                  {serialOnt && <CheckCircle2 className="w-4 h-4 text-[#218A63] dark:text-[#16A36A]" />}
                </div>
                <div className="font-mono text-[16px] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-bold tracking-wide truncate tabular-nums">
                  {serialOnt || '-'}
                </div>
                <div className="text-[11px] text-[#218A63] dark:text-[#16A36A] font-medium mt-1 truncate">
                  {hasValue(ticket.oltRegistrationStatus)
                    ? ticket.oltRegistrationStatus
                    : hasValue(ticket.oltCode)
                    ? `OLT: ${ticket.oltCode}`
                    : 'Serial perangkat ONT'}
                </div>
              </div>

              {/* 3. Dropcore & FAT */}
              <div className="bg-[var(--theme-surface-soft)] dark:bg-[#160D29] rounded-xl p-3.5 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] hover:shadow-sm transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)]">Dropcore & FAT</span>
                  <span className="font-mono text-[10.5px] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-bold">
                    {hasValue(ticket.fatPort) ? `Port ${ticket.fatPort}` : 'FAT Port -'}
                  </span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="font-mono text-[22px] text-[var(--theme-text-primary)] dark:text-white font-bold tabular-nums">
                    {hasValue(dropcoreMeter) ? dropcoreMeter : '-'}
                  </span>
                  {hasValue(dropcoreMeter) && <span className="text-xs font-semibold text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">Meter</span>}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-1 truncate">
                  {fatLabel ? `${fatLabel}${hasValue(ticket.fatRedamanDbm) ? ` (${ticket.fatRedamanDbm} dBm)` : ''}` : 'Kode FAT belum tercatat'}
                </div>
              </div>

              {/* 4. Laporan Lapangan (2-Tingkat: Status & Reason) */}
              <div className="bg-[var(--theme-surface-soft)] dark:bg-[#160D29] rounded-xl p-3.5 flex flex-col justify-between border border-[var(--theme-border)] dark:border-[#35105E] hover:shadow-sm transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)]">Laporan Lapangan</span>
                  <Network className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                </div>
                <div className="text-xs font-bold text-[#218A63] dark:text-[#16A36A] truncate">
                  L1: {tier1Label}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-1 leading-snug">
                  <div className="truncate">L2: {tier2Label}</div>
                </div>
              </div>
            </div>

            {/* Bukti Dokumentasi Fisik (Real Photos) */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                  <h4 className="font-bold text-[14px] text-[var(--theme-text-primary)] dark:text-white">
                    Bukti Dokumentasi Fisik & Lampiran Lapangan
                  </h4>
                </div>
                <span
                  className={`text-[10.5px] font-bold uppercase ${
                    evidencePhotos.length > 0 ? 'text-[#218A63] dark:text-[#16A36A]' : 'text-[var(--theme-text-muted)]'
                  }`}
                >
                  {evidencePhotos.length > 0
                    ? `${evidencePhotos.length} Foto Terunggah`
                    : 'Belum Ada Foto Bukti'}
                </span>
              </div>

              {evidencePhotos.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {evidencePhotos.map(photo => {
                    const hasGps = isValidCoordinatePair(photo.latitude, photo.longitude);
                    return (
                      <div
                        key={photo.id}
                        onClick={() => setZoomPhoto(photo)}
                        className="group relative rounded-xl overflow-hidden bg-[var(--theme-surface-soft)] dark:bg-[#160D29] shadow-xs hover:shadow-md transition-all border border-[var(--theme-border)] dark:border-[#35105E] cursor-pointer flex flex-col"
                      >
                        <div className="w-full h-32 overflow-hidden relative bg-[var(--theme-bg-secondary)] dark:bg-[#261942]">
                          {!failedImages[photo.id] ? (
                            <img
                              src={photo.url}
                              alt={photo.title}
                              referrerPolicy="no-referrer"
                              onError={() => setFailedImages(prev => ({ ...prev, [photo.id]: true }))}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-[var(--theme-text-muted)] p-2 text-center">
                              <ImageOff className="w-5 h-5 mb-1" />
                              <span className="text-[10px] truncate w-full">{photo.title}</span>
                            </div>
                          )}

                          {hasGps && (
                            <span
                              className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded font-mono text-[9px] font-bold flex items-center gap-1 shadow-xs ${
                                photo.geotagStatus === 'weak'
                                  ? 'bg-[#C88735]/95 dark:bg-amber-600/95 text-white'
                                  : 'bg-[#218A63]/95 dark:bg-[#16A36A]/95 text-white'
                              }`}
                            >
                              <Satellite className="w-2.5 h-2.5" />
                              <span>
                                {photo.geotagStatus === 'weak' ? 'Weak GPS' : 'GPS Valid'}
                                {typeof photo.gpsAccuracyMeters === 'number'
                                  ? ` ±${Math.round(photo.gpsAccuracyMeters)}m`
                                  : ''}
                              </span>
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setZoomPhoto(photo);
                            }}
                            className="btn-3d-icon absolute top-2 right-2 w-7 h-7 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            title="Zoom Foto & Peta GPS"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="p-2.5 bg-white dark:bg-[#1E1238] space-y-1 flex-1 flex flex-col justify-between">
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                                {photo.title}
                              </div>
                              <div className="font-mono text-[10px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                                {photo.subtitle}
                              </div>
                            </div>
                            <span className="tactile-chip text-[10px] px-1.5 py-0.5 rounded text-[var(--theme-primary-deep)] dark:text-[#35105E] font-bold shrink-0">
                              Zoom
                            </span>
                          </div>

                          {hasGps && (
                            <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[var(--theme-border)]/80 dark:border-[#35105E] text-[9.5px] font-mono text-[#218A63] dark:text-emerald-300">
                              <span className="truncate">
                                {formatCoordinates(photo.latitude!, photo.longitude!)}
                              </span>
                              <a
                                href={buildGoogleMapsCoordinateUrl(photo.latitude!, photo.longitude!)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="font-bold underline shrink-0 inline-flex items-center gap-0.5"
                              >
                                <span>Maps</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-xl border border-dashed border-[var(--theme-border-strong)] dark:border-[#4B386B] bg-[var(--theme-surface-soft)] dark:bg-[#160D29] text-center text-[var(--theme-text-muted)] text-xs">
                  Belum ada foto bukti lapangan.
                </div>
              )}
            </div>

            {/* Approved / Rejected Historical Banners */}
            {ticket.approvalStatus === 'APPROVED' && (
              <div className="p-3.5 rounded-xl bg-[#E4F5EC] dark:bg-emerald-950/40 border border-[#B7E4CC] dark:border-emerald-800 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs text-[#218A63] dark:text-emerald-200">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#218A63] dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div>
                      <strong>{dispatchApprovalLabel || `Approved - ${approvedOutcome || 'Done'}`}</strong> oleh{' '}
                      <strong>{ticket.approvedBy || 'Dispatch'}</strong>
                      {ticket.approvedAt && ` pada ${new Date(ticket.approvedAt).toLocaleString('id-ID')}`}.
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold">Status WO Agent:</span>
                      <StatusAgentBadge status={approvedOutcome || ticket.statusWOAgent} />
                      <span className="px-2 py-0.5 rounded-full bg-[var(--theme-text-primary)] dark:bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wide">
                        Ticket Result: Closed
                      </span>
                    </div>
                    {ticket.approvalNotes && <div className="italic">Catatan Verifikasi: "{ticket.approvalNotes}"</div>}
                  </div>
                </div>
              </div>
            )}

            {ticket.approvalStatus === 'REJECTED' && (
              <div className="p-3.5 rounded-xl bg-[#FCE9EB] dark:bg-rose-950/40 border border-[#F3C5CA] dark:border-rose-800 flex items-start gap-2.5 text-xs text-[#9B2C37] dark:text-rose-200">
                <AlertCircle className="w-4 h-4 text-[#D45B66] dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  Laporan <strong>DITOLAK / PERLU REVISI</strong> oleh <strong>{ticket.rejectedBy || 'Dispatch'}</strong>
                  {ticket.rejectedAt && ` pada ${new Date(ticket.rejectedAt).toLocaleString('id-ID')}`}.
                  {ticket.rejectionReason && <div className="mt-1 font-semibold">Alasan: "{ticket.rejectionReason}"</div>}
                </div>
              </div>
            )}

            {/* Integrated Dispatch Approval & Verification Control Block */}
            {canManageApproval && ticket.approvalStatus === 'BUTUH APPROVAL' && (
              <div className="bg-[var(--theme-primary-soft)]/70 dark:bg-[#261942] rounded-xl p-4 border border-[var(--theme-border)] dark:border-[#4B386B] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--theme-border)] dark:border-[#4B386B]">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                    <span className="font-bold text-[13.5px] text-[var(--theme-text-primary)] dark:text-white">
                      Dispatch Approval &amp; Penentuan Status WO Agent
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      {selectedApprovalOption.dispatchApprovalLabel}
                    </span>
                    <span className="text-[var(--theme-text-muted)]">&rarr;</span>
                    <StatusAgentBadge status={selectedWoAgentStatus} />
                    <span className="text-[var(--theme-text-muted)]">&rarr;</span>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--theme-text-primary)] dark:bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wide">
                      Ticket: Closed
                    </span>
                  </div>
                </div>

                {/* Ringkasan Laporan Installer & Agent sebagai dasar verifikasi Dispatch */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-lg bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#218A63] dark:text-emerald-300">
                      Laporan Pengerjaan Installer
                    </div>
                    <div className="text-[11.5px] font-semibold text-[var(--theme-text-primary)] dark:text-white">
                      {tier1Label} {tier2Label !== '-' ? `· ${tier2Label}` : ''}
                    </div>
                    <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] line-clamp-2">
                      {latestProgress?.remarksReport || ticket.remarksWOInstaller || 'Tidak ada catatan tambahan dari teknisi.'}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      Laporan / Catatan Agent &amp; Status Saat Ini
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusAgentBadge status={ticket.statusWOAgent} />
                      <span className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        Installer: <strong className="text-[var(--theme-text-primary)] dark:text-white">{ticket.statusWOInstaller}</strong>
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] line-clamp-2">
                      {ticket.remarksAgent || ticket.remarks || 'Belum ada catatan agent sebelumnya.'}
                    </p>
                  </div>
                </div>

                {decisionError && (
                  <div className="p-2.5 rounded-lg bg-[#FCE9EB] dark:bg-rose-950 text-[#9B2C37] dark:text-rose-200 border border-[#F3C5CA] dark:border-rose-800 font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{decisionError}</span>
                  </div>
                )}

                {/* Dropdown Hierarki Status WO Agent */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                  <div className="lg:col-span-4 space-y-1.5">
                    <label
                      htmlFor="dispatch-wo-agent-status"
                      className="text-[12.5px] font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-1"
                    >
                      <span>Approval Status</span>
                      <span className="text-[#D45B66]">*</span>
                    </label>
                    <ApprovalStatusSelect
                      id="dispatch-wo-agent-status"
                      value={selectedWoAgentStatus}
                      resetKey={ticket.id}
                      onChange={setSelectedWoAgentStatus}
                      disabled={isApproving || isRejecting}
                      ariaLabel="Approval Status"
                      testId="ticket-detail-approval-status"
                    />
                    <p className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-snug">
                      {selectedApprovalOption.description}
                    </p>
                  </div>

                  <div className="lg:col-span-8 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="dispatcher-review-note" className="text-[12.5px] font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-1">
                        <span>Catatan Verifikasi Dispatch</span>
                        <span className="text-[11px] font-normal text-[var(--theme-text-muted)]">(Wajib min. 3 karakter jika minta revisi)</span>
                      </label>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10.5px] font-bold uppercase text-[var(--theme-text-muted)]">Template Cepat:</span>
                        <button
                          type="button"
                          onClick={() => setDecisionNotes('Redaman optik sesuai standar, foto bukti lengkap dan sesuai SOP. Disetujui Done.')}
                          className="tactile-chip px-2 py-0.5 rounded text-[var(--theme-primary-deep)] dark:text-[#35105E] text-[10.5px] font-bold cursor-pointer"
                        >
                          Acc Redaman Normal
                        </button>
                        <button
                          type="button"
                          onClick={() => setDecisionNotes('Foto barcode ONT atau bukti lapangan belum jelas, harap unggah ulang.')}
                          className="tactile-chip px-2 py-0.5 rounded text-[var(--theme-primary-deep)] dark:text-[#35105E] text-[10.5px] font-bold cursor-pointer"
                        >
                          Kirim Ulang Foto
                        </button>
                        <button
                          type="button"
                          onClick={() => setDecisionNotes('SOP pemasangan lengkap, koordinat check-in valid, koneksi aktif.')}
                          className="tactile-chip px-2 py-0.5 rounded text-[var(--theme-primary-deep)] dark:text-[#35105E] text-[10.5px] font-bold cursor-pointer"
                        >
                          SOP Lengkap
                        </button>
                      </div>
                    </div>

                    <textarea
                      id="dispatcher-review-note"
                      rows={2}
                      value={decisionNotes}
                      onChange={e => {
                        setDecisionNotes(e.target.value);
                        if (decisionError) setDecisionError(null);
                      }}
                      placeholder="Tuliskan catatan verifikasi hasil teknisi / tindak lanjut WO di sini..."
                      className="w-full p-2.5 bg-white dark:bg-[#160D29] rounded-lg text-xs text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] border border-[var(--theme-border)] dark:border-[#4B386B] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)] dark:focus:ring-[#7135B5] shadow-sm"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleOpenRejectConfirm}
                    disabled={isRejecting || isApproving}
                    className="btn-3d-danger flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                    <span>{isRejecting ? 'Memproses...' : 'Tolak / Minta Revisi'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveInternalNote}
                    disabled={isSavingNote || isApproving || isRejecting}
                    className="btn-3d-ceramic flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                    <span>{isSavingNote ? 'Menyimpan...' : 'Simpan Catatan'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenApproveConfirm}
                    disabled={isApproving || isRejecting}
                    className={`${selectedApprovalConfig.ctaButtonClass} flex-1 sm:flex-initial px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer`}
                  >
                    <ApprovalCategoryIcon
                      iconType={selectedApprovalConfig.iconType}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                    <span>
                      {isApproving
                        ? 'Menyimpan Approval...'
                        : selectedApprovalConfig.ctaText}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ============================================================== */}
          {/* ZONE 2: 2-COLUMN MAIN ARCHITECTURE                             */}
          {/* ============================================================== */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT COLUMN (7/12): Customer, Schedule, Technical Specs & Audit Trail */}
            <div className="lg:col-span-7 space-y-5">
              {/* Card 1: Data Work Order Terstruktur (4 Seksi Whitelist, Zero Duplicates, Zero Empty Fields) */}
              {whitelistSections.length > 0 && (
                <div className="bg-white dark:bg-[#1E1238] rounded-xl shadow-sm p-4 sm:p-5 space-y-4 border border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                      <h4 className="font-bold text-[15px] text-[var(--theme-text-primary)] dark:text-white">
                        Informasi Work Order
                      </h4>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasValue(ticket.customerPhone) && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenWhatsApp(ticket)}
                            className="btn-3d-success px-2.5 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </button>
                          <a
                            href={`tel:${ticket.customerPhone}`}
                            className="btn-3d-ceramic px-2.5 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1"
                          >
                            <Phone className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                            <span>Telepon</span>
                          </a>
                        </>
                      )}
                      {mapsQuery && (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-3d-ceramic px-2.5 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1"
                        >
                          <Navigation className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                          <span>Buka Maps</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="space-y-4">
                    {whitelistSections.map(section => {
                      const SectionIcon =
                        section.key === 'pelanggan'
                          ? User
                          : section.key === 'lokasi'
                          ? MapPin
                          : section.key === 'jaringan'
                          ? Network
                          : Calendar;
                      return (
                        <div
                          key={section.key}
                          className="p-3.5 bg-[var(--theme-surface-soft)] dark:bg-[#160D29] rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E4ECF4] dark:border-[#35105E]">
                            <div className="flex items-center gap-1.5">
                              <SectionIcon className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                              <h5 className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-primary)] dark:text-white">
                                {section.title}
                              </h5>
                            </div>
                            <span className="font-mono text-[10px] text-[var(--theme-text-muted)] tabular-nums">
                              {section.fields.length} field
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {section.fields.map(item => {
                              const isLongAddress =
                                item.canonicalKey === 'streetName' || item.canonicalKey === 'streetAlternatif';
                              return (
                                <div
                                  key={item.canonicalKey}
                                  className={`p-2.5 rounded-lg bg-white dark:bg-[#1E1238] border border-[#E4ECF4] dark:border-[#35105E] ${
                                    isLongAddress ? 'sm:col-span-2 lg:col-span-3' : ''
                                  }`}
                                >
                                  <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--theme-text-muted)] leading-snug break-normal">
                                    {item.label}
                                  </div>
                                  <div
                                    className={`text-[12.5px] font-bold text-[var(--theme-text-primary)] dark:text-white mt-0.5 break-words ${
                                      item.mono ? 'font-mono tabular-nums' : ''
                                    }`}
                                  >
                                    {item.value}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {hasValue(ticket.latitude) && hasValue(ticket.longitude) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] tabular-nums">
                      <MapPin className="w-3.5 h-3.5 text-[#D45B66]" />
                      <span>LAT Import: {ticket.latitude}</span>
                      <span>·</span>
                      <span>LONG Import: {ticket.longitude}</span>
                    </div>
                  )}

                  {/* Isolated Geo-Tagged Field Locations: Lokasi Rumah & Lokasi FAT */}
                  <WorkOrderLocationsCard ticket={ticket} />
                </div>
              )}

              {/* Card 2: Penugasan Operasional (Korlap -> Teknisi) & Riwayat Assignment */}
              <div className="bg-white dark:bg-[#1E1238] rounded-xl shadow-sm p-4 sm:p-5 space-y-4 border border-[var(--theme-border)] dark:border-[#35105E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                    <h4 className="font-bold text-[15px] text-[var(--theme-text-primary)] dark:text-white">
                      Distribusi & Penugasan Lapangan
                    </h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {hasValue(ticket.distributionStatus) && (
                      <span className="text-[10.5px] font-bold uppercase bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-border)] dark:border-transparent px-2 py-0.5 rounded">
                        {String(ticket.distributionStatus).replace(/_/g, ' ')}
                      </span>
                    )}
                    {hasValue(ticket.dateUpload) && (
                      <span className="font-mono text-[10.5px] text-[var(--theme-text-muted)] flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3 text-[#C88735]" />
                        <span>Upload: {ticket.dateUpload}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Hierarchy Assignment Flow (Korlap -> Teknisi) */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between p-3 bg-[var(--theme-primary-soft)]/65 dark:bg-[#160D29] rounded-xl gap-3 border border-[var(--theme-border)] dark:border-[#4B386B]">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[var(--theme-primary-deep)] dark:bg-[#35105E] text-white flex items-center justify-center font-bold text-xs shrink-0">
                      {(ticket.leaderName || 'KL').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Koordinator Lapangan (Korlap)</div>
                      <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                        {hasValue(ticket.leaderName)
                          ? `${ticket.leaderName}${hasValue(ticket.leaderContact) ? ` (${ticket.leaderContact})` : ''}`
                          : <em className="text-[var(--theme-text-muted)] font-normal">Menunggu pemetaan Leader</em>}
                      </div>
                    </div>
                  </div>

                  <ArrowRight className="w-4 h-4 text-[var(--theme-text-muted)] self-center rotate-90 sm:rotate-0 shrink-0" />

                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#2E7D8B] dark:bg-[#7135B5] text-white flex items-center justify-center font-bold text-xs shrink-0">
                      {(ticket.installerName || 'TK').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Teknisi Eksekutor</div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                          {hasValue(ticket.installerName)
                            ? ticket.installerName
                            : <em className="text-[#C88735] font-normal">Belum Ditugaskan</em>}
                        </span>
                        {((currentUser.role === 'leader' && isTicketInLeaderScope(ticket, currentUser)) ||
                          currentUser.role === 'super_admin') &&
                          !isLifecycleClosed(ticket) && (
                          <div className="min-w-[180px] max-w-full">
                            <SearchableInstallerSelect
                              value={
                                ticket.installerId ||
                                scopedInstallers.find(
                                  i =>
                                    i.name.toLowerCase().trim() ===
                                    String(ticket.installerName || '').toLowerCase().trim()
                                )?.id ||
                                ''
                              }
                              valueKey="id"
                              disabled={isAssigningInstaller || Boolean(ticket.isDeleted || ticket.isArchived)}
                              isLoading={isDataLoading || isAssigningInstaller}
                              compact
                              allowEmptyOption
                              emptyOptionLabel={isAssigningInstaller ? 'Menyimpan...' : '-- Assign Teknisi --'}
                              placeholder={isAssigningInstaller ? 'Menyimpan...' : '-- Assign Teknisi --'}
                              searchPlaceholder="Cari nama / username..."
                              ariaLabel="Tugaskan Teknisi"
                              title="Tugaskan Teknisi"
                              options={scopedInstallers.map<SearchableInstallerOption>(inst => ({
                                id: inst.id,
                                name: inst.name,
                                username: inst.username,
                                area: inst.area
                              }))}
                              onChange={async nextInstallerId => {
                                if (!nextInstallerId || isAssigningInstaller) return;
                                const targetInst = scopedInstallers.find(i => i.id === nextInstallerId);
                                if (!targetInst || !targetInst.id) {
                                  toast.error('Akun teknisi aktif tidak ditemukan di database.', 'Teknisi Tidak Valid');
                                  return;
                                }
                                if (
                                  targetInst.id === ticket.installerId &&
                                  targetInst.name === ticket.installerName
                                ) {
                                  return;
                                }
                                const runInlineAssign = async (overrideOpts?: {
                                  leaveOverride?: boolean;
                                  leaveOverrideReason?: string;
                                }): Promise<LeaveOverrideRetryResult> => {
                                  setIsAssigningInstaller(true);
                                  try {
                                    const res = await assignTicketPersonnel(
                                      ticket.id,
                                      currentUser.name,
                                      targetInst.name,
                                      targetInst.id,
                                      undefined,
                                      overrideOpts
                                    );
                                    if (res.success) {
                                      return { success: true };
                                    }
                                    const leaveConflict = extractInstallerLeaveConflict(res, {
                                      installerId: targetInst.id,
                                      installerName: targetInst.name,
                                      scheduleDate: ticket.appointmentDate || '',
                                      workOrderId: ticket.id,
                                      woNumber: ticket.woNumber
                                    });
                                    if (leaveConflict.isConflict && !overrideOpts?.leaveOverride) {
                                      setLeaveConflictModal({
                                        isOpen: true,
                                        conflict: leaveConflict.conflict,
                                        errorMessage: leaveConflict.errorMessage,
                                        isSubmitting: false,
                                        retryAction: async overrideReason => {
                                          return await runInlineAssign({
                                            leaveOverride: true,
                                            leaveOverrideReason: overrideReason
                                          });
                                        }
                                      });
                                    }
                                    return {
                                      success: false,
                                      error:
                                        res.error ||
                                        (leaveConflict.isConflict ? leaveConflict.errorMessage : undefined) ||
                                        'Gagal menugaskan teknisi ke Work Order ini.'
                                    };
                                  } catch (err: any) {
                                    return {
                                      success: false,
                                      error: err?.message || 'Gagal menugaskan teknisi ke Work Order ini.'
                                    };
                                  } finally {
                                    setIsAssigningInstaller(false);
                                  }
                                };
                                await runInlineAssign();
                              }}
                              triggerClassName="px-2.5 py-1 min-h-[28px] text-[11px] bg-white dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#A78BFA] rounded-lg font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]"
                              testId="ticket-detail-installer-select"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Assignment / Reassignment History */}
                {ticket.assignmentHistory && ticket.assignmentHistory.length > 0 && (
                  <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E] space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-bold text-[11px]">
                      <History className="w-3.5 h-3.5 text-[#C88735]" />
                      <span>Riwayat Penugasan & Reassign ({ticket.assignmentHistory.length})</span>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {ticket.assignmentHistory.map((h, i) => (
                        <div key={h.id || i} className="p-2 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] space-y-0.5">
                          <div className="flex items-center justify-between font-semibold gap-2">
                            <span>
                              {h.previousInstaller || h.previousInstallerName || 'Unassigned'} &rarr;{' '}
                              <span className="text-[#218A63] dark:text-[#16A36A]">{h.assignedInstaller || h.newInstallerName}</span>
                            </span>
                            <span className="font-mono text-[var(--theme-text-muted)] text-[10px] tabular-nums">
                              {new Date(h.timestamp).toLocaleString('id-ID')}
                            </span>
                          </div>
                          {h.reason && <div className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] italic">"{h.reason}"</div>}
                          {h.performedBy && (
                            <div className="text-[var(--theme-text-muted)] text-[10px]">
                              Oleh: {h.performedBy} {h.performedByRole ? `(${h.performedByRole})` : ''}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Card 3: Telemetri Lapangan & Technical Report Form */}
              <div className="bg-white dark:bg-[#1E1238] rounded-xl shadow-sm p-4 sm:p-5 space-y-4 border border-[var(--theme-border)] dark:border-[#35105E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF]" />
                    <h4 className="font-bold text-[15px] text-[var(--theme-text-primary)] dark:text-white">
                      Telemetri Lapangan & Laporan Teknis
                    </h4>
                  </div>
                  {fieldTelemetryFields.length > 0 && (
                    <span className="font-mono text-[10.5px] text-[var(--theme-text-muted)]">Data perangkat lapangan</span>
                  )}
                </div>

                {fieldTelemetryFields.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {fieldTelemetryFields.map(item => (
                      <div
                        key={item.label}
                        className="min-w-0 p-2.5 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]"
                      >
                        <span className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)] block leading-snug break-normal">
                          {item.label}
                        </span>
                        <span
                          className={`text-[12px] font-bold text-[var(--theme-text-primary)] dark:text-white block break-words leading-snug mt-0.5 ${
                            item.mono ? 'font-mono tabular-nums' : ''
                          }`}
                          title={String(item.value)}
                        >
                          {String(item.value)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Remarks Grid */}
                {(hasValue(ticket.remarksAgent) || hasValue(ticket.remarksWOInstaller) || hasValue(ticket.remarks)) && (
                  <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {hasValue(ticket.remarksAgent) && (
                      <div className="p-3 rounded-lg bg-[var(--theme-primary-soft)]/60 dark:bg-[#261942] border border-[var(--theme-border)] dark:border-[#4B386B]">
                        <span className="font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] block mb-1">Catatan Dispatch:</span>
                        <p className="text-[var(--theme-text-primary)] dark:text-slate-200">{ticket.remarksAgent}</p>
                      </div>
                    )}
                    {hasValue(ticket.remarksWOInstaller) && (
                      <div className="p-3 rounded-lg bg-[#E4F5EC]/70 dark:bg-emerald-950/30 border border-[#B7E4CC] dark:border-emerald-800">
                        <span className="font-bold text-[#218A63] dark:text-emerald-300 block mb-1">Catatan Teknisi Lapangan:</span>
                        <p className="text-[var(--theme-text-primary)] dark:text-slate-200">{ticket.remarksWOInstaller}</p>
                      </div>
                    )}
                    {hasValue(ticket.remarks) && !ticket.remarksAgent && (
                      <div className="p-3 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                        <span className="font-bold text-[var(--theme-text-primary)] dark:text-white block mb-1">Catatan Umum:</span>
                        <p className="text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">{ticket.remarks}</p>
                      </div>
                    )}
                  </div>
                )}

                {/* Technical Report Section & Toggle */}
                <div className="pt-3 border-t border-[var(--theme-border)] dark:border-[#35105E] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-[#218A63]" />
                      <span className="font-bold text-[13px] text-[var(--theme-text-primary)] dark:text-white">
                        Laporan Teknis Lapangan (Technical Report)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowReportEditor(v => !v)}
                      className="btn-3d-ceramic px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
                    >
                      {showReportEditor
                        ? 'Sembunyikan Form Laporan'
                        : ticket.technicalReport
                        ? 'Lihat / Ubah Laporan Teknis'
                        : '+ Input Laporan Teknis'}
                    </button>
                  </div>

                  {ticket.technicalReport && !showReportEditor && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="p-2.5 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                        <div className="text-[10px] text-[var(--theme-text-muted)] uppercase font-bold">Hasil Pekerjaan</div>
                        <div className="font-bold text-[#218A63] dark:text-[#16A36A] mt-0.5">{ticket.technicalReport.workResult}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                        <div className="text-[10px] text-[var(--theme-text-muted)] uppercase font-bold">Deskripsi Teknis</div>
                        <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white mt-0.5 truncate" title={ticket.technicalReport.technicalDescription || '-'}>
                          {ticket.technicalReport.technicalDescription || '-'}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E]">
                        <div className="text-[10px] text-[var(--theme-text-muted)] uppercase font-bold">Material Terpakai</div>
                        <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white mt-0.5 truncate">
                          {ticket.technicalReport.usedMaterials || '-'}
                        </div>
                      </div>
                    </div>
                  )}

                  {showReportEditor && (
                    <TechnicalReportForm
                      ticket={ticket}
                      onRequestProgressCheckIn={() => {
                        setChatInitialCategory('PROGRESS');
                        setTicketChatCategory(ticket.id, 'PROGRESS');
                        scrollToChat();
                      }}
                    />
                  )}
                </div>

                {/* Laporan Kendala Lapangan (Installer KENDALA Submissions) */}
                {Array.isArray(ticket.kendalaReports) && ticket.kendalaReports.length > 0 && (
                  <div className="pt-3 border-t border-[var(--theme-border)] dark:border-[#35105E] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-[#C88735] dark:text-amber-400" />
                        <span className="font-bold text-[13px] text-[var(--theme-text-primary)] dark:text-white">
                          Laporan Kendala Lapangan
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[#FFF2D9] dark:bg-amber-950/60 border border-[#F2CF95] dark:border-amber-800/60 text-[10px] font-bold text-[#9D661F] dark:text-amber-300 tabular-nums">
                        {ticket.kendalaReports.length} Laporan
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {ticket.kendalaReports.map((kr, idx) => {
                        const safePhoto = kr.photoUrl ? getSafePreviewUrl(kr.photoUrl) : '';
                        const timeLabel = kr.createdAt
                          ? `${new Date(kr.createdAt).toLocaleString('id-ID')} · ${formatJakartaTimeOnly(kr.createdAt)} WIB`
                          : '-';
                        return (
                          <div
                            key={kr.id || `kr-${idx}`}
                            className="p-3 rounded-xl bg-[#FFFDF7] dark:bg-[#160D29] border border-[#F2CF95] dark:border-amber-800/50 flex flex-col sm:flex-row items-start gap-3"
                          >
                            {safePhoto && (
                              <button
                                type="button"
                                onClick={() =>
                                  setZoomPhoto({
                                    id: `kendala-detail-${kr.id || idx}`,
                                    url: safePhoto,
                                    title: `Foto Kendala Lapangan #${idx + 1}`,
                                    subtitle: [kr.installerName, kr.reasonLabel || 'KENDALA', kr.createdAt ? `${formatJakartaTimeOnly(kr.createdAt)} WIB` : '']
                                      .filter(Boolean)
                                      .join(' · ')
                                  })
                                }
                                className="relative w-full sm:w-28 h-24 rounded-lg overflow-hidden border border-[#F2CF95] dark:border-amber-800/60 bg-[var(--theme-bg-secondary)] dark:bg-[#261942] shrink-0 group cursor-pointer"
                                title="Perbesar foto"
                              >
                                <img
                                  src={safePhoto}
                                  alt={`Bukti kendala ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                />
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-[var(--theme-text-primary)]/85 text-white font-mono text-[9px] flex items-center gap-1">
                                  <ZoomIn className="w-2.5 h-2.5" />
                                  Zoom
                                </span>
                              </button>
                            )}

                            <div className="flex-1 min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded bg-[#FFF2D9] dark:bg-amber-950/70 border border-[#F2CF95] dark:border-amber-700/60 text-[10px] font-bold text-[#9D661F] dark:text-amber-300">
                                    {kr.reasonLabel || 'KENDALA LAPANGAN'}
                                  </span>
                                  <span className="px-2 py-0.5 rounded bg-[var(--theme-bg-secondary)] dark:bg-[#261942] text-[10px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#DAB9FF]">
                                    {kr.status || 'Pending Technical'}
                                  </span>
                                </div>
                                <span className="font-mono text-[10px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF] tabular-nums">
                                  {timeLabel}
                                </span>
                              </div>

                              <p className="text-xs text-[var(--theme-text-primary)] dark:text-white leading-relaxed whitespace-pre-wrap">
                                {kr.description}
                              </p>

                              <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                                Pelapor: <strong className="text-[var(--theme-text-primary)] dark:text-white">{kr.installerName}</strong>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN (5/12): STICKY REAL-TIME LIVECHAT */}
            <div ref={chatSectionRef} className="lg:col-span-5 lg:sticky lg:top-0">
              {isChatOpen ? (
                <div className="rounded-xl shadow-md overflow-hidden border border-[var(--theme-border)] dark:border-[#35105E] bg-white dark:bg-[#1E1238]">
                  <TicketLiveChat
                    ticket={ticket}
                    initialCategory={chatInitialCategory}
                    heightClass={isCompactUI ? 'h-[480px]' : 'h-[640px] lg:h-[740px]'}
                    onCollapse={() => setIsChatOpen(false)}
                  />
                </div>
              ) : (
                <div className="rounded-xl border-2 border-dashed border-[var(--theme-border-strong)] dark:border-[#4B386B] bg-white dark:bg-[#1E1238] p-6 space-y-4 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#160D29] text-[var(--theme-primary-deep)] dark:text-[#A78BFA] border border-[var(--theme-border)] dark:border-transparent flex items-center justify-center shrink-0">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                        <span>Ticket LiveChat</span>
                        {unreadChatCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#D45B66] text-white">
                            {unreadChatCount > 99 ? '99+' : unreadChatCount} Belum Dibaca
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                        Thread WO {ticket.woNumber} · {ticketMessages.length} Pesan Tersimpan
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-relaxed">
                    Panel LiveChat dilipat sementara agar status <strong>unread</strong> tidak terhapus otomatis saat membuka detail WO. Klik tombol di bawah untuk membuka percakapan real-time.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsChatOpen(true)}
                    className="btn-3d-primary w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>
                      {unreadChatCount > 0
                        ? `Buka LiveChat (${unreadChatCount} Pesan Baru)`
                        : 'Buka Panel LiveChat'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Collapsible Panel: Riwayat Transaksi, Progress Reports & Log Perubahan Tiket */}
          <div
            ref={historySectionRef}
            className="bg-white dark:bg-[#1E1238] rounded-xl shadow-sm border border-[var(--theme-border)] dark:border-[#35105E] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setIsHistoryOpen(prev => !prev)}
              aria-expanded={isHistoryOpen}
              className="w-full px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-left hover:bg-[var(--theme-primary-softer)]/60 dark:hover:bg-[#261942] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <History className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                <h4 className="font-bold text-[15px] text-[var(--theme-text-primary)] dark:text-white leading-snug break-normal">
                  Riwayat Transaksi &amp; Log Perubahan Tiket
                </h4>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-[11px] font-bold text-[var(--theme-text-muted)] tabular-nums">
                  {relatedActivities.length} Aktivitas · {ticket.progressReports?.length || 0} Versi Report
                </span>
                {isHistoryOpen ? (
                  <ChevronUp className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                )}
              </div>
            </button>

            {isHistoryOpen && (
              <div className="px-4 sm:px-5 pb-4 sm:pb-5 pt-3 space-y-4 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                {relatedActivities.length > 0 ? (
                  <div className="relative pl-6 space-y-3.5 before:absolute before:left-2 before:top-1.5 before:bottom-1.5 before:w-0.5 before:bg-[var(--theme-border)] dark:before:bg-[#35105E] max-h-64 overflow-y-auto pr-1">
                    {relatedActivities.map((act, idx) => (
                      <div key={act.id || idx} className="relative">
                        <span
                          className={`absolute -left-6 top-1 w-3.5 h-3.5 rounded-full ring-4 ring-white dark:ring-[#1E1238] ${
                            idx === 0 ? 'bg-[var(--theme-primary)] dark:bg-[#7135B5]' : 'bg-[#3E81C6] dark:bg-[#3977C9]'
                          }`}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                            {new Date(act.timestamp).toLocaleString('id-ID')}
                          </span>
                          <span className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">
                            {act.performedBy} ({act.userRole})
                          </span>
                        </div>
                        <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white mt-0.5">{act.action}</div>
                        <div className="text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">{act.description}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
                    Belum ada riwayat perubahan tiket tercatat.
                  </p>
                )}

                <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] mb-2">
                    History Progress Report &amp; Approval Versions
                  </div>
                  <HistoryProgressReportView ticketId={ticket.id} compact />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* MODAL FOOTER */}
        <div className="bg-white dark:bg-[#1E1238] px-4 sm:px-5 py-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] flex flex-col sm:flex-row items-center justify-end gap-3 border-t border-[var(--theme-border)] dark:border-[#35105E] shrink-0">
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="btn-3d-ceramic flex-1 sm:flex-initial px-4 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-bold cursor-pointer"
            >
              Tutup Modal
            </button>
            {canManageApproval ? (
              <button
                type="button"
                onClick={() => {
                  if (ticket.approvalStatus === 'BUTUH APPROVAL') {
                    handleOpenApproveConfirm();
                  }
                }}
                disabled={isApproving || isRejecting || isTicketClosed || ticket.approvalStatus !== 'BUTUH APPROVAL'}
                title={
                  isTicketClosed
                    ? `${dispatchApprovalLabel || 'Approved'} (Ticket Closed)`
                    : ticket.approvalStatus === 'BUTUH APPROVAL'
                    ? `Simpan Dispatch Approval (${selectedWoAgentStatus}) dan selesaikan tiket`
                    : 'Menunggu laporan teknisi masuk antrean BUTUH APPROVAL'
                }
                className={`${
                  ticket.approvalStatus === 'BUTUH APPROVAL'
                    ? selectedApprovalConfig.ctaButtonClass
                    : 'btn-3d-success'
                } flex-1 sm:flex-initial px-4 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50`}
              >
                {ticket.approvalStatus === 'BUTUH APPROVAL' ? (
                  <ApprovalCategoryIcon
                    iconType={selectedApprovalConfig.iconType}
                    className="w-3.5 h-3.5 shrink-0"
                  />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {isApproving
                    ? 'Memproses...'
                    : isTicketClosed
                    ? `${dispatchApprovalLabel || `Approved - ${approvedOutcome || 'Done'}`} · Closed`
                    : ticket.approvalStatus === 'BUTUH APPROVAL'
                    ? selectedApprovalConfig.ctaText
                    : 'Menunggu Laporan Teknisi'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-3d-primary flex-1 sm:flex-initial px-4 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Berita Acara (BA)</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Evidence Photo Lightbox + GeoTag Interactive Mini Map */}
      {zoomPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          style={{ zIndex: lightboxLayerZ }}
          className="fixed inset-0 bg-black/90 flex items-center justify-center p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            className="relative w-full max-w-3xl max-h-[92dvh] min-h-0 flex flex-col gap-3 bg-[#160D29] border border-[#A78BFA]/30 rounded-2xl p-3.5 sm:p-4 overflow-y-auto overscroll-contain"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 text-white shrink-0">
              <div className="min-w-0">
                <div className="font-bold text-sm truncate">{zoomPhoto.title}</div>
                <div className="text-[11px] text-[#DAB9FF] font-mono truncate">
                  {zoomPhoto.subtitle}
                  {typeof zoomPhoto.gpsAccuracyMeters === 'number'
                    ? ` · Akurasi ±${Math.round(zoomPhoto.gpsAccuracyMeters)}m`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                aria-label="Tutup lightbox foto"
                className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center bg-black/60 text-white rounded-full border border-white/20 hover:bg-[#DC4C5A] transition-colors cursor-pointer shadow-lg shrink-0"
                title="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex justify-center bg-black/40 rounded-xl overflow-hidden shrink-0">
              <img
                src={zoomPhoto.url}
                alt={zoomPhoto.title}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[52dvh] object-contain"
              />
            </div>

            {isValidCoordinatePair(zoomPhoto.latitude, zoomPhoto.longitude) && (
              <div className="rounded-xl bg-[#1E1238] border border-white/10 p-2.5 shrink-0">
                <GeoLocationMiniMap
                  latitude={zoomPhoto.latitude}
                  longitude={zoomPhoto.longitude}
                  accuracyMeters={zoomPhoto.gpsAccuracyMeters}
                  geotagStatus={zoomPhoto.geotagStatus}
                  label={zoomPhoto.title}
                  markerVariant={
                    zoomPhoto.slotKey === 'customer_house'
                      ? 'house'
                      : zoomPhoto.slotKey === 'fat_attenuation'
                      ? 'fat'
                      : 'photo'
                  }
                  heightClass="h-44"
                />
              </div>
            )}
          </div>
        </div>
      )}

      <WoVerificationRemarksModal
        isOpen={Boolean(confirmRemarksAction)}
        onClose={() => {
          if (!isApproving && !isRejecting) {
            setConfirmRemarksAction(null);
            setConfirmRemarksError(null);
          }
        }}
        actionType={confirmRemarksAction || 'APPROVED'}
        actionLabel={
          confirmRemarksAction === 'REVISION_REQUESTED'
            ? 'Tolak / Minta Revisi Laporan WO'
            : `Approve (${selectedWoAgentStatus}) & Close Ticket`
        }
        woNumbers={[ticket.woNumber || ticket.id]}
        actorName={currentUser.name}
        actorUsername={currentUser.username}
        actorRole={currentUser.role}
        initialRemarks={decisionNotes.trim()}
        woAgentStatusOptions={
          confirmRemarksAction === 'APPROVED'
            ? {
                selected: selectedWoAgentStatus,
                options: DISPATCH_APPROVAL_OPTIONS.map(opt => ({
                  value: opt.woAgentStatus,
                  label: `${opt.dispatchApprovalLabel} (WO: ${opt.woAgentStatus})`
                })),
                onChange: setSelectedWoAgentStatus
              }
            : undefined
        }
        isSubmitting={isApproving || isRejecting}
        serverError={confirmRemarksError}
        onConfirm={handleConfirmRemarksModal}
      />

      <LeaveOverrideConfirmModal
        isOpen={Boolean(leaveConflictModal?.isOpen)}
        conflict={leaveConflictModal?.conflict || null}
        errorMessage={leaveConflictModal?.errorMessage || ''}
        userRole={currentUser.role}
        submitting={Boolean(leaveConflictModal?.isSubmitting)}
        onClose={() => {
          if (canCloseLeaveOverrideModal(leaveConflictModal, leaveOverrideInFlightRef.current)) {
            setLeaveConflictModal(null);
          }
        }}
        onConfirmOverride={async overrideReason => {
          await executeLeaveOverrideSubmission({
            getState: () => leaveConflictModal,
            setState: setLeaveConflictModal,
            inFlightRef: leaveOverrideInFlightRef,
            overrideReason
          });
        }}
      />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
