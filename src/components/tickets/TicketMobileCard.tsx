import React, { useState } from 'react';
import { Ticket } from '../../types/index.ts';
import { useUIConfig } from '../../context/UIConfigContext';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import { normalizeAndroidCardSettings } from '../../utils/uiLayoutHelpers';
import {
  StatusAgentBadge,
  StatusInstallerBadge,
  StatusWhatsAppBadge,
  StatusApprovalBadge
} from '../common/Badge';
import { isTicketClosed } from '../../services/woLifecycleService';
import { openCustomerAddressInGoogleMaps } from '../../services/mapsService';
import { WorkOrderAddressBlock } from '../portals/WorkOrderAddressBlock';
import { formatWorkOrderAddress } from '../../utils/addressFormatter';
import {
  MessageSquare,
  MessageCircle,
  Eye,
  Phone,
  Clock,
  Wrench,
  CheckSquare,
  Square,
  Calendar,
  Copy,
  Check,
  ExternalLink,
  Building2,
  ChevronDown,
  FileText
} from 'lucide-react';

interface TicketMobileCardProps {
  ticket: Ticket;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onSelectTicket: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp: (ticket: Ticket) => void;
}

export const TicketMobileCard: React.FC<TicketMobileCardProps> = ({
  ticket,
  isSelected,
  onToggleSelect,
  onSelectTicket,
  onOpenWhatsApp
}) => {
  const { config } = useUIConfig();
  const { getTicketUnreadCount } = useApp();
  const { toast } = useToast();
  const [copiedWo, setCopiedWo] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const androidConfig = normalizeAndroidCardSettings(config.device?.android);

  const ticketClosed = isTicketClosed(ticket);
  const unread = getTicketUnreadCount(ticket.id);
  const isComfortableTouch = androidConfig.touchTargetSize !== 'standard';
  const showQuickBar =
    androidConfig.showQuickCall || androidConfig.showQuickWhatsApp || unread >= 0;
  const densityPadding =
    androidConfig.cardDensity === 'spacious'
      ? 'p-4 gap-3'
      : androidConfig.cardDensity === 'compact'
      ? 'p-3 gap-2'
      : 'p-3.5 gap-2.5';

  const isRevision = ticket.approvalStatus === 'REJECTED' || ticket.approvalStatus === 'REVISI';
  const isButuhApproval = ticket.approvalStatus === 'BUTUH APPROVAL';
  const isLiveProgress =
    !ticketClosed &&
    ['En Route', 'On Site', 'In Progress', 'PROGRESS'].includes(String(ticket.statusWOInstaller));

  const approvedOutcomeUpper = String(
    ticket.dispatchApprovalStatus || ticket.statusWOAgent || ticket.reportStatusLabel || ''
  ).toUpperCase();

  const accentBarClass = isRevision
    ? 'bg-[#E11D48]'
    : isButuhApproval
    ? 'bg-[#D97706]'
    : isLiveProgress
    ? 'bg-gradient-to-r from-[var(--theme-primary)] to-[var(--theme-secondary)] dark:from-[#7135B5] dark:to-[#58149C]'
    : ticketClosed || ticket.approvalStatus === 'APPROVED'
    ? approvedOutcomeUpper.includes('RESCHEDULE')
      ? 'bg-[#2563EB]'
      : approvedOutcomeUpper.includes('PENDING')
      ? 'bg-[#D97706]'
      : approvedOutcomeUpper.includes('CANCEL')
      ? 'bg-[#E11D48]'
      : 'bg-[#059669]'
    : 'bg-[var(--theme-border)] dark:bg-[#4B386B]';

  const handleCopyWo = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(ticket.woNumber);
      setCopiedWo(true);
      toast.info(`Nomor WO ${ticket.woNumber} disalin.`);
      setTimeout(() => setCopiedWo(false), 1500);
    } catch {
      toast.error('Gagal menyalin Nomor WO.');
    }
  };

  const contractorName = ticket.contactorName || ticket.contractorName || '';
  const phoneStr = ticket.customerPhone || (ticket as any).phoneNumber || '';
  const formattedAddress = formatWorkOrderAddress(ticket);

  return (
    <article
      className={`card-3d-lavender relative overflow-hidden rounded-2xl flex flex-col transition-all duration-150 ${
        isSelected
          ? 'ring-2 ring-[var(--theme-primary)] dark:ring-[#D8B4FE] border-[var(--theme-primary)] bg-[var(--theme-primary-soft)]/80 dark:bg-[#2E1459]/90'
          : ''
      } ${densityPadding}`}
    >
      {/* Top Semantic Accent Bar */}
      <div className={`absolute top-0 inset-x-0 h-1 ${accentBarClass}`} />

      {/* Header Row: Checkbox + Copyable WO Pill + Category & Slot Time */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onToggleSelect(ticket.id)}
            className="w-10 h-10 -ml-1.5 flex items-center justify-center rounded-lg text-[var(--theme-text-muted)] dark:text-[#C5B3DF] hover:text-[var(--theme-primary-deep)] dark:hover:text-[#DAB9FF] cursor-pointer shrink-0"
            aria-label={`Pilih ${ticket.woNumber}`}
          >
            {isSelected ? (
              <CheckSquare className="w-4.5 h-4.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
            ) : (
              <Square className="w-4.5 h-4.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleCopyWo}
            title="Salin Nomor WO"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#160D29] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-border)] dark:border-[#4B386B] font-mono text-[11px] font-bold tracking-tight hover:bg-[var(--theme-primary-soft)] dark:hover:bg-[#241145] cursor-pointer tabular-nums shadow-[0_1.5px_0_var(--theme-border)] dark:shadow-none"
          >
            <span>{ticket.woNumber}</span>
            {copiedWo ? (
              <Check className="w-3 h-3 text-[#218A63] dark:text-emerald-600" />
            ) : (
              <Copy className="w-3 h-3 text-[var(--theme-text-muted)] dark:text-[#C5B3DF]" />
            )}
          </button>

          {ticket.ticketCategory && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase truncate max-w-[115px] ${
                isRevision
                  ? 'bg-[#FCE9EB] text-[#9B2C37] dark:bg-rose-950/70 dark:text-rose-200'
                  : 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#2E1459] dark:text-[#D8B4FE]'
              }`}
            >
              {ticket.ticketCategory}
            </span>
          )}
        </div>

        {/* Right Slot Time / Schedule Badge + Explicit Expand/Collapse Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          {ticket.slotTime && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-[#DAB9FF] border border-[var(--theme-border)] dark:border-[#4B386B] font-mono text-[10.5px] font-bold tabular-nums shrink-0">
              <Clock className="w-3 h-3 shrink-0 text-[#2E7D8B] dark:text-[#DAB9FF]" />
              <span>{ticket.slotTime}</span>
            </span>
          )}
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setIsExpanded(prev => !prev);
            }}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? `Collapse detail ${ticket.woNumber}` : `Expand detail ${ticket.woNumber}`}
            title={isExpanded ? 'Sembunyikan detail baris' : 'Tampilkan detail baris'}
            className={`inline-flex items-center gap-1 px-2 min-h-[32px] rounded-lg border text-[10.5px] font-bold transition-all cursor-pointer ${
              isExpanded
                ? 'bg-[var(--theme-primary)] dark:bg-[#7135B5] text-white border-[var(--theme-primary-deep)] dark:border-[#9333EA]'
                : 'bg-[var(--theme-surface-soft)] dark:bg-[#160D29] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border-[var(--theme-border)] dark:border-[#4B386B] hover:text-[var(--theme-primary-deep)] dark:hover:text-[#DAB9FF]'
            }`}
          >
            <span>{isExpanded ? 'Tutup' : 'Detail'}</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* Customer Name Title */}
      <button
        type="button"
        onClick={() => onSelectTicket(ticket, 'overview')}
        className="text-left group cursor-pointer"
      >
        <h3 className="font-display font-bold text-[15.5px] text-[var(--theme-text-primary)] dark:text-white leading-snug group-hover:text-[var(--theme-primary-deep)] dark:group-hover:text-[#DAB9FF] transition-colors whitespace-normal break-words">
          {ticket.customerName}
        </h3>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
          <span className="font-mono font-semibold tabular-nums">
            ID: {ticket.idCustomer || '-'}
          </span>
          {ticket.appointmentDate && (
            <>
              <span aria-hidden="true">•</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Calendar className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                {ticket.appointmentDate}
              </span>
            </>
          )}
        </div>
      </button>

      {/* Location Tonal Card */}
      {(formattedAddress.hasAddress || ticket.fatCode) && (
        <div
          onClick={e => {
            e.stopPropagation();
            openCustomerAddressInGoogleMaps(ticket);
          }}
          className="mj-tactile-well rounded-xl p-2.5 flex items-start justify-between gap-2 cursor-pointer hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#241145] transition-colors"
          title="Ketuk untuk buka Google Maps"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <WorkOrderAddressBlock
              ticket={ticket}
              variant="card"
              fallbackText="Alamat belum tercatat"
            />
            {ticket.fatCode && (
              <div className="pl-5 font-mono text-[10.5px] font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                FAT {ticket.fatCode}
                {ticket.fatPort ? ` #${ticket.fatPort}` : ''}
              </div>
            )}
          </div>
          <span className="btn-3d-lilac inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[10px] font-bold shrink-0">
            <span>Maps</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </span>
        </div>
      )}

      {/* Technician & Vendor Assignment Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
              ticket.installerName
                ? 'bg-gradient-to-b from-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#7135B5] dark:to-[#58149C] text-white shadow-[0_2px_0_#3E3588] dark:shadow-[0_2px_0_#35105E]'
                : 'bg-[var(--theme-surface-soft)] dark:bg-[#160D29] text-[var(--theme-text-muted)] dark:text-[#C5B3DF] border border-[var(--theme-border)] dark:border-[#4B386B]'
            }`}
          >
            {ticket.installerName ? <Wrench className="w-3.5 h-3.5" /> : <Building2 className="w-3.5 h-3.5" />}
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-[10px] font-medium text-[var(--theme-text-muted)] dark:text-[#C5B3DF] leading-none">
              {ticket.installerName ? 'Teknisi Bertugas' : 'Mitra / Penugasan'}
            </span>
            <span className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate mt-0.5">
              {ticket.installerName || contractorName || 'Belum Ditugaskan'}
            </span>
          </div>
        </div>

        {/* Live / Operational Status Chip */}
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <StatusInstallerBadge status={ticket.statusWOInstaller} />
        </div>
      </div>

      {/* Metadata Badges Strip */}
      <div
        className={`flex flex-wrap items-center gap-1.5 ${
          androidConfig.highContrastBadges ? 'saturate-110' : 'opacity-90'
        }`}
      >
        {ticket.approvalStatus && ticket.approvalStatus !== 'NONE' && (
          <StatusApprovalBadge
            status={ticket.approvalStatus}
            dispatchApprovalStatus={ticket.dispatchApprovalStatus}
            woAgentStatus={ticket.statusWOAgent}
            reportStatus={ticket.reportStatusLabel}
          />
        )}
        <StatusWhatsAppBadge status={ticket.statusWhatsApp} />
        <StatusAgentBadge status={ticket.statusWOAgent} />
        {ticketClosed && String(ticket.ticketResult || '').trim().toLowerCase() === 'closed' && ticket.statusWOAgent !== 'Closed' && (
          <span className="px-2 py-0.5 rounded bg-[var(--theme-text-primary)] dark:bg-[#E8DDFF] text-white dark:text-[#1F1638] text-[10px] font-bold">
            Ticket: Closed
          </span>
        )}
        {ticket.area && (
          <span className="px-2 py-0.5 rounded bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] border border-[var(--theme-border)] dark:border-[#4B386B] text-[10px] font-semibold">
            {ticket.area}
          </span>
        )}
      </div>

      {/* Expandable Inline Detail Drawer (Mobile Card) */}
      {isExpanded && (
        <div className="animate-in fade-in slide-in-from-top-1 duration-200 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4B386B] p-3 space-y-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--theme-border)] dark:border-[#35105E]">
            <span className="inline-flex items-center gap-1.5 font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] uppercase tracking-wider text-[10px]">
              <FileText className="w-3.5 h-3.5" />
              <span>Ringkasan Detail Work Order</span>
            </span>
            <span className="font-mono text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
              {ticket.appointmentType || ticket.ticketCategory || 'FTTH'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Kontraktor / Mitra</span>
              <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white break-words">
                {contractorName || '-'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Leader / Korlap</span>
              <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white break-words">
                {ticket.leaderName || ticket.corlapName || '-'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Cluster / OLT / FAT</span>
              <span className="font-mono text-[var(--theme-text-primary)] dark:text-white break-words">
                {[ticket.clusterName, ticket.oltCode, ticket.fatCode || ticket.fat].filter(Boolean).join(' · ') || '-'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] block">Redaman / Dropcore</span>
              <span className="font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white">
                {ticket.rosetRedamanDbm ?? ticket.technicalReport?.opticalPowerRx ?? '-'}{' '}
                {ticket.dropcoreLength ?? ticket.dropcoreLengthMeter
                  ? `• ${ticket.dropcoreLength ?? ticket.dropcoreLengthMeter}m`
                  : ''}
              </span>
            </div>
          </div>

          {(ticket.ontSerialNumber || ticket.technicalReport?.deviceSerialNumber) && (
            <div className="text-[10.5px] font-mono text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
              ONT SN: {ticket.ontSerialNumber || ticket.technicalReport?.deviceSerialNumber}
            </div>
          )}

          {(ticket.remarksAgent || ticket.approvalNotes || ticket.progressReports?.[0]?.remarksReport || ticket.technicalReport?.technicalDescription) && (
            <div className="p-2 rounded-lg bg-white dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]">
              {ticket.progressReports?.[0]?.remarksReport ||
                ticket.technicalReport?.technicalDescription ||
                ticket.approvalNotes ||
                ticket.remarksAgent}
            </div>
          )}
        </div>
      )}

      {/* Compact Phone / WhatsApp & LiveChat Bar */}
      {showQuickBar && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E]">
          <div className="flex items-center gap-1.5 min-w-0">
            {phoneStr ? (
              <>
                {androidConfig.showQuickCall && (
                  <a
                    href={`tel:${phoneStr}`}
                    onClick={e => e.stopPropagation()}
                    className="btn-3d-ceramic inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-lg text-[11px] font-mono font-semibold truncate"
                    title={`Telepon ${phoneStr}`}
                  >
                    <Phone className="w-3 h-3 text-[#218A63] dark:text-emerald-600 shrink-0" />
                    <span className="truncate">{phoneStr}</span>
                  </a>
                )}
                {androidConfig.showQuickWhatsApp && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onOpenWhatsApp(ticket);
                    }}
                    className="btn-3d-emerald inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-lg text-[11px] font-bold cursor-pointer shrink-0"
                    title="Buka WhatsApp Pelanggan"
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>WA</span>
                  </button>
                )}
                {!androidConfig.showQuickCall && !androidConfig.showQuickWhatsApp && (
                  <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] truncate">
                    {phoneStr}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF] italic">Tanpa nomor kontak</span>
            )}
          </div>

          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onSelectTicket(ticket, 'chat');
            }}
            className={`inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
              unread > 0
                ? 'bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-950/70 dark:border-rose-800 dark:text-rose-200'
                : 'btn-3d-lilac'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Chat</span>
            {unread > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[9.5px] font-bold tabular-nums">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Thumb-Zone Bottom CTA Row (Lihat Detail) */}
      {androidConfig.showQuickDetail && (
        <div className="grid grid-cols-1 gap-2 pt-1">
          <button
            type="button"
            onClick={() => onSelectTicket(ticket, 'overview')}
            className={`btn-3d-lilac flex items-center justify-center gap-1.5 px-3 rounded-xl font-bold cursor-pointer ${
              isComfortableTouch ? 'min-h-[44px] text-xs' : 'min-h-[40px] text-[11px]'
            }`}
          >
            <Eye className="w-4 h-4 shrink-0" />
            <span>Lihat Detail</span>
          </button>
        </div>
      )}
    </article>
  );
};
