import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Filter,
  MapPin,
  MessageCircle,
  MessageSquare,
  Navigation,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Zap
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAnimation } from '../../context/AnimationContext';
import { Ticket, WOKpiFilterKey, WOKpiSummary } from '../../types/index.ts';
import {
  computeClientKpiSummary,
  getTicketCanonicalApprovalStatus,
  isTicketAssigned,
  isTicketCheckedIn,
  isKpiSummaryMatchedCanonical,
  isTicketClosed,
  matchesContractorAndAreaFilterCanonical,
  resolveKpiFreshnessStatus
} from '../../services/woLifecycleService';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import { openCustomerAddressInGoogleMaps } from '../../services/mapsService';
import { StatusApprovalBadge, StatusInstallerBadge, StatusWhatsAppBadge } from '../common/Badge';
import { AnimatedCount } from '../common/AnimatedCount';

interface StitchDispatchWorkspaceProps {
  onNavigate: (tab: string) => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
  onDrillDown: (filterKey: WOKpiFilterKey, filters?: { contractor?: string; area?: string }) => void;
}

const FEED_LIMIT = 8;

function getInitials(name?: string): string {
  if (!name) return 'LD';
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const StitchDispatchWorkspace: React.FC<StitchDispatchWorkspaceProps> = ({
  onNavigate,
  onSelectTicket,
  onOpenWhatsApp,
  onDrillDown
}) => {
  const {
    currentUser,
    scopedTickets,
    kpiSummary,
    kpiError,
    isKpiLoading,
    isDataLoading,
    overdueSummary,
    users,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    activeKpiDrilldown,
    refreshDatabaseData,
    refreshKpiSummary,
    toast
  } = useApp();

  const showLoadingPlaceholder = !kpiSummary && (isKpiLoading || (isDataLoading && scopedTickets.length === 0));
  const { triggerRefresh } = useAnimation();

  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedSlot, setSelectedSlot] = useState<string>('ALL');
  const [showAllFeed, setShowAllFeed] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const baseTodayTickets = useMemo(() => {
    return (scopedTickets || []).filter(t => {
      if (!t || t.isDeleted || t.isArchived) return false;
      if (getTicketAppointmentDate(t) !== todayWIB) return false;
      if (!matchesContractorAndAreaFilterCanonical(t, kpiContractorFilter, kpiAreaFilter)) {
        return false;
      }
      return true;
    });
  }, [scopedTickets, todayWIB, kpiContractorFilter, kpiAreaFilter]);

  const isBackendSummaryMatched = useMemo(
    () =>
      Boolean(
        kpiSummary &&
          isKpiSummaryMatchedCanonical(kpiSummary, {
            dateWIB: todayWIB,
            scopeRole: currentUser.role,
            scopeUserId: currentUser.id,
            scopeContractorId: currentUser.contractorId,
            scopeContractor: currentUser.contractor,
            scopeArea: currentUser.area,
            contractorFilter: kpiContractorFilter,
            areaFilter: kpiAreaFilter
          })
      ),
    [kpiSummary, todayWIB, currentUser, kpiContractorFilter, kpiAreaFilter]
  );

  const freshnessStatus = useMemo(
    () =>
      resolveKpiFreshnessStatus({
        kpiSummary,
        kpiError,
        isMatchedFilter: isBackendSummaryMatched,
        hasLocalTickets: (scopedTickets || []).length > 0,
        isRefreshing: Boolean(isKpiLoading)
      }),
    [kpiSummary, kpiError, isBackendSummaryMatched, scopedTickets, isKpiLoading]
  );

  const isKpiHardError = freshnessStatus === 'ERROR';
  const activeFilterKey = !isKpiHardError ? activeKpiDrilldown?.filterKey : undefined;

  const effectiveSummary: WOKpiSummary = useMemo(() => {
    if (isBackendSummaryMatched && kpiSummary) {
      return kpiSummary;
    }
    return computeClientKpiSummary(scopedTickets, currentUser, {
      dateWIB: todayWIB,
      contractorFilter: kpiContractorFilter,
      areaFilter: kpiAreaFilter
    });
  }, [isBackendSummaryMatched, kpiSummary, scopedTickets, currentUser, todayWIB, kpiContractorFilter, kpiAreaFilter]);

  const c = effectiveSummary.counts;

  // Dynamic Issue / Ticket Category Pills from live today tickets
  const categoryStats = useMemo(() => {
    const counts = new Map<string, number>();
    baseTodayTickets.forEach(t => {
      const cat = String(t.ticketCategory || t.remarksAgent || 'General FTTH').trim();
      if (cat) counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
  }, [baseTodayTickets]);

  // Dynamic Slot Time Pills from live today tickets
  const slotOptions = useMemo(() => {
    const set = new Set<string>();
    baseTodayTickets.forEach(t => {
      const s = String(t.slotTime || '').trim();
      if (s) set.add(s);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b)).slice(0, 5);
  }, [baseTodayTickets]);

  // Filtered & Prioritized Triage Feed
  const triageFeed = useMemo(() => {
    const rank = (t: Ticket): number => {
      const app = getTicketCanonicalApprovalStatus(t);
      if (app === 'BUTUH APPROVAL') return 0;
      if (!isTicketAssigned(t)) return 1;
      if (!isTicketCheckedIn(t) && !isTicketClosed(t)) return 2;
      if (isTicketCheckedIn(t) && !isTicketClosed(t)) return 3;
      return 4;
    };

    return baseTodayTickets
      .filter(t => {
        if (selectedCategory !== 'ALL') {
          const cat = String(t.ticketCategory || t.remarksAgent || 'General FTTH').trim();
          if (cat !== selectedCategory) return false;
        }
        if (selectedSlot !== 'ALL') {
          if (String(t.slotTime || '').trim() !== selectedSlot) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => {
        const diff = rank(a) - rank(b);
        if (diff !== 0) return diff;
        return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
      });
  }, [baseTodayTickets, selectedCategory, selectedSlot]);

  const visibleFeed = showAllFeed ? triageFeed : triageFeed.slice(0, FEED_LIMIT);

  // Average QA Approval Wait Minutes
  const avgApprovalWaitMin = useMemo(() => {
    const nowMs = Date.now();
    const waits = baseTodayTickets
      .filter(t => getTicketCanonicalApprovalStatus(t) === 'BUTUH APPROVAL')
      .map(t => {
        const ts = t.progressReports?.[0]?.timestamp || t.technicalReport?.submittedAt || t.updatedAt;
        const parsed = ts ? new Date(ts).getTime() : NaN;
        if (Number.isNaN(parsed)) return null;
        return Math.max(0, Math.round((nowMs - parsed) / 60000));
      })
      .filter((v): v is number => v !== null);
    if (waits.length === 0) return null;
    return Math.round(waits.reduce((sum, n) => sum + n, 0) / waits.length);
  }, [baseTodayTickets]);

  // WhatsApp outreach queue count
  const waQueueCount = useMemo(() => {
    return baseTodayTickets.filter(
      t => !isTicketClosed(t) && (!t.statusWhatsApp || t.statusWhatsApp === 'not_prepared' || t.statusWhatsApp === 'ready')
    ).length;
  }, [baseTodayTickets]);

  // Active techs logged on today's tickets or user roster
  const activeTechCount = useMemo(() => {
    const fromTickets = new Set(
      baseTodayTickets
        .map(t => String(t.installerName || '').trim().toLowerCase())
        .filter(Boolean)
    );
    if (fromTickets.size > 0) return fromTickets.size;
    return (users || []).filter(u => u.role === 'installer' && u.active !== false).length;
  }, [baseTodayTickets, users]);

  const primaryVendor = effectiveSummary.byVendor[0];
  const activeLeaders = useMemo(() => {
    return effectiveSummary.byLeader.slice(0, 4);
  }, [effectiveSummary.byLeader]);

  const mappedCount = Math.max(0, c.totalToday - c.unmappedDistribution);
  const scopeZoneLabel =
    kpiAreaFilter !== 'ALL'
      ? kpiAreaFilter.toUpperCase()
      : kpiContractorFilter !== 'ALL'
      ? kpiContractorFilter.toUpperCase()
      : currentUser.area
      ? currentUser.area.toUpperCase()
      : 'SEMUA AREA AKTIF';

  // Highlight lifecycle stage dynamically based on largest pending queue (disabled when ERROR)
  const highlightStage = isKpiHardError ? 0 : c.butuhApproval > 0 && c.butuhApproval >= c.unassigned ? 6 : 3;

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await triggerRefresh(
        async () => {
          await Promise.all([refreshDatabaseData(), refreshKpiSummary()]);
        },
        'Refreshing Dispatch Queue...',
        `Memperbarui antrean triage Dispatch (${todayWIB})`,
        { mode: 'banner' }
      );
      toast.success(`Antrean triage Dispatch (${todayWIB}) diperbarui.`);
    } catch {
      toast.error('Gagal memperbarui data antrean Dispatch.');
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 1. 4 Priority Action Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 items-stretch">
        {/* Card 1: Urgent Overdue WO */}
        <div className="rounded-[14px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] p-3.5 sm:p-4 flex flex-col justify-between space-y-2.5">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-[var(--mj-stitch-danger-fg)] mj-label-sm uppercase tracking-wider min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="leading-tight">CRITICAL BREACH RISK</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[var(--mj-stitch-danger-bg)] text-[var(--mj-stitch-danger-fg)] mj-label-sm tabular-nums shrink-0 whitespace-nowrap">
                <AnimatedCount value={overdueSummary.totalOverdue} suffix=" Tiket" isLoading={showLoadingPlaceholder} />
              </span>
            </div>
            <h2 className="mj-headline-md text-[var(--mj-text-primary)]">
              Urgent Overdue WO
            </h2>
            <p className="mj-body-sm text-[var(--mj-text-secondary)] leading-relaxed">
              Tiket melewati Appointment Date hari ini dan belum selesai dieksekusi di lapangan. Perlu tindak lanjut ke Leader.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('overdue_wo')}
            className="btn-3d-amber w-full py-2 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Triage Overdue</span>
          </button>
        </div>

        {/* Card 2: Verification Desk */}
        <div className="rounded-[14px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] p-3.5 sm:p-4 flex flex-col justify-between space-y-2.5">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-[var(--mj-stitch-assigned-fg)] mj-label-sm uppercase tracking-wider min-w-0">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="leading-tight">PHOTO QC STREAM</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[var(--mj-stitch-assigned-bg)] text-[var(--mj-stitch-assigned-fg)] mj-label-sm tabular-nums shrink-0 whitespace-nowrap">
                <AnimatedCount value={isKpiHardError ? null : c.butuhApproval} suffix=" Queue" isLoading={showLoadingPlaceholder} />
              </span>
            </div>
            <h2 className="mj-headline-md text-[var(--mj-text-primary)]">
              Verification Desk
            </h2>
            <p className="mj-body-sm text-[var(--mj-text-secondary)] leading-relaxed">
              Antrean validasi foto redaman optical power meter (OPM) &amp; geotag rumah.{' '}
              <span className="font-bold text-[var(--mj-text-primary)] tabular-nums">
                Rerata tunggu: {avgApprovalWaitMin !== null ? `${avgApprovalWaitMin}m` : 'Real-time'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('verification_desk')}
            className="btn-3d-emerald w-full py-2 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Buka Antrean QA</span>
          </button>
        </div>

        {/* Card 3: Sameday Quick Entry */}
        <div className="rounded-[14px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] p-3.5 sm:p-4 flex flex-col justify-between space-y-2.5">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-[var(--mj-text-secondary)] mj-label-sm uppercase tracking-wider min-w-0">
                <Zap className="w-3.5 h-3.5 text-[var(--mj-stitch-warn-fg)] shrink-0" />
                <span className="leading-tight">SINGLE TICKET INPUT</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[var(--mj-stitch-info-bg)] text-[var(--mj-stitch-info-fg)] mj-label-sm shrink-0 whitespace-nowrap">
                Express WIB
              </span>
            </div>
            <h2 className="mj-headline-md text-[var(--mj-text-primary)]">
              Sameday Quick Entry
            </h2>
            <p className="mj-body-sm text-[var(--mj-text-secondary)] leading-relaxed">
              Entri manual single-ticket insiden darurat pelanggan prioritas untuk slot hari ini ({todayWIB}).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('form_sameday')}
            className="btn-3d-lilac w-full py-2 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>+ Input Sameday WO</span>
          </button>
        </div>

        {/* Card 4: WhatsApp Dispatch */}
        <div className="rounded-[14px] bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] border-b-2 shadow-[var(--mj-kpi-shadow-default)] p-3.5 sm:p-4 flex flex-col justify-between space-y-2.5">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-[var(--mj-text-secondary)] mj-label-sm uppercase tracking-wider min-w-0">
                <MessageCircle className="w-3.5 h-3.5 text-[var(--mj-stitch-ok-fg)] shrink-0" />
                <span className="leading-tight">OUTREACH CENTER</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[var(--mj-stitch-ok-bg)] text-[var(--mj-stitch-ok-fg)] mj-label-sm tabular-nums shrink-0 whitespace-nowrap">
                <AnimatedCount value={waQueueCount} suffix=" Ready" isLoading={showLoadingPlaceholder} />
              </span>
            </div>
            <h2 className="mj-headline-md text-[var(--mj-text-primary)]">
              WhatsApp Dispatch
            </h2>
            <p className="mj-body-sm text-[var(--mj-text-secondary)] leading-relaxed">
              Kirim notifikasi estimasi kedatangan teknisi &amp; koordinasi lapangan langsung ke nomor pelanggan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('contact_centre')}
            className="btn-3d-darkpurple w-full py-2 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Buka WhatsApp Center</span>
          </button>
        </div>
      </div>

      {/* 3. Main Split: 8-Col Live Triage Feed + 4-Col Vendor/Leader Workload Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left 8 Cols: Live Triage Queue */}
        <div className="xl:col-span-8 space-y-3">
          {/* Dynamic Filter Bar */}
          <div className="card-3d-lavender rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#cabde8] mr-1 inline-flex items-center gap-1">
                <Filter className="w-3 h-3" />
                <span>FILTER ISSUE:</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                  selectedCategory === 'ALL'
                    ? 'bg-[var(--theme-primary)] dark:bg-[#240c45] text-white'
                    : 'bg-[var(--theme-primary-soft)] dark:bg-[#2a194b] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] hover:bg-[var(--theme-border)]'
                }`}
              >
                All Active (<AnimatedCount value={baseTodayTickets.length} isLoading={showLoadingPlaceholder} />)
              </button>
              {categoryStats.map(([cat, count]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(prev => (prev === cat ? 'ALL' : cat))}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer max-w-full min-w-0 text-left leading-snug ${
                    selectedCategory === cat
                      ? 'bg-[var(--theme-primary)] dark:bg-[#58149c] text-white'
                      : 'bg-[var(--theme-surface-soft)] dark:bg-[#160d29] text-[var(--theme-text-secondary)] dark:text-[#cabde8] border border-[var(--theme-border)] dark:border-[#3b1d78] hover:border-[var(--theme-secondary)]'
                  }`}
                  title={cat}
                >
                  {cat} (<AnimatedCount value={count} isLoading={showLoadingPlaceholder} />)
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {slotOptions.length > 0 && (
                <>
                  <span className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)] dark:text-[#cabde8]">SLOT:</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSlot('ALL')}
                    className={`px-2 py-1 rounded-md text-[10.5px] font-bold cursor-pointer ${
                      selectedSlot === 'ALL'
                        ? 'bg-[var(--theme-primary)] dark:bg-[#58149c] text-white'
                        : 'bg-[var(--theme-surface-soft)] dark:bg-[#160d29] text-[var(--theme-text-secondary)] dark:text-[#cabde8]'
                    }`}
                  >
                    Semua
                  </button>
                  {slotOptions.map(slot => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setSelectedSlot(prev => (prev === slot ? 'ALL' : slot))}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-mono font-bold cursor-pointer ${
                        selectedSlot === slot
                          ? 'bg-[var(--theme-primary)] dark:bg-[#58149c] text-white'
                          : 'bg-[var(--theme-surface-soft)] dark:bg-[#160d29] text-[var(--theme-text-secondary)] dark:text-[#cabde8]'
                      }`}
                    >
                      {slot.replace(/\s*WIB/i, '')}
                    </button>
                  ))}
                </>
              )}
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                aria-label="Muat ulang antrean Dispatch"
                className="btn-3d-icon w-7 h-7 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Triage Cards List */}
          {visibleFeed.length === 0 ? (
            <div className="card-3d-lavender rounded-2xl p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-[#218A63] dark:text-emerald-500 mx-auto" />
              <div className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                Tidak ada Work Order yang cocok dengan filter
              </div>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                Ubah filter kategori atau slot waktu untuk menampilkan seluruh antrean aktif hari ini.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleFeed.map(ticket => {
                const assigned = isTicketAssigned(ticket);
                const checkedIn = isTicketCheckedIn(ticket);
                const closed = isTicketClosed(ticket);
                const approval = getTicketCanonicalApprovalStatus(ticket);
                const fullAddress =
                  ticket.streetName || ticket.address || ticket.clusterName || ticket.area || '-';
                const fatFdt = [ticket.fatCode || ticket.fat, ticket.fdtCode].filter(Boolean).join(' · ');
                const contractor = ticket.contactorName || ticket.contractorName || '-';

                return (
                  <div
                    key={ticket.id}
                    className="card-3d-lavender rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-[var(--theme-secondary)] transition-all"
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          approval === 'BUTUH APPROVAL'
                            ? 'bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
                            : !assigned
                            ? 'bg-[#FCE9EB] dark:bg-rose-950/60 text-[#9B2C37] dark:text-rose-300'
                            : checkedIn
                            ? 'bg-[var(--mj-stitch-info-bg)] text-[var(--mj-stitch-info-fg)]'
                            : 'bg-[var(--mj-stitch-warn-bg)] text-[var(--mj-stitch-warn-fg)]'
                        }`}
                      >
                        {!assigned ? (
                          <AlertTriangle className="w-5 h-5" />
                        ) : checkedIn ? (
                          <Navigation className="w-5 h-5" />
                        ) : (
                          <Clock className="w-5 h-5" />
                        )}
                      </div>

                      <div className="min-w-0 space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectTicket ? onSelectTicket(ticket, 'overview') : onNavigate('tickets')
                            }
                            className="font-mono text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white hover:text-[var(--theme-primary-deep)] dark:hover:text-[#dab9ff] hover:underline cursor-pointer"
                          >
                            {ticket.woNumber}
                          </button>
                          {ticket.ticketCategory && (
                            <span className="px-2 py-0.5 rounded bg-[#FCE9EB] dark:bg-rose-950/50 text-[#9B2C37] dark:text-rose-300 text-[10px] font-extrabold uppercase">
                              {ticket.ticketCategory}
                            </span>
                          )}
                          <StatusInstallerBadge status={ticket.statusWOInstaller} />
                          {ticket.approvalStatus && ticket.approvalStatus !== 'NONE' && (
                            <StatusApprovalBadge
                              status={ticket.approvalStatus}
                              dispatchApprovalStatus={ticket.dispatchApprovalStatus}
                              woAgentStatus={ticket.statusWOAgent}
                              reportStatus={ticket.reportStatusLabel}
                            />
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Clock className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                            <span>Slot: {ticket.slotTime || '-'}</span>
                          </span>
                          <span className="inline-flex items-start gap-1 min-w-0 max-w-full">
                            <MapPin className="w-3.5 h-3.5 text-[#D45B66] dark:text-rose-500 shrink-0 mt-0.5" />
                            <span className="min-w-0 break-words leading-snug">
                              {fullAddress}
                              {fatFdt ? ` (${fatFdt})` : ''}
                            </span>
                          </span>
                        </div>

                        <div className="text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white">
                          Pelanggan: {ticket.customerName} ·{' '}
                          <span className="font-mono text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                            {ticket.idCustomer}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--theme-text-muted)] dark:text-[#cabde8]">
                          <span>Routing: {contractor}</span>
                          <span>•</span>
                          {assigned ? (
                            <span className="font-semibold text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                              Teknisi: {ticket.installerName}{' '}
                              {ticket.leaderName ? `(Lead: ${ticket.leaderName})` : ''}
                            </span>
                          ) : (
                            <span className="font-bold text-[#9B2C37] dark:text-rose-300">
                              Leader Belum Meneruskan ke Teknisi
                            </span>
                          )}
                          <span>•</span>
                          <StatusWhatsAppBadge status={ticket.statusWhatsApp} />
                        </div>
                      </div>
                    </div>

                    {/* Right 3D Action Pair */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 self-end lg:self-center">
                      {!assigned ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectTicket ? onSelectTicket(ticket, 'chat') : onNavigate('tickets')
                            }
                            className="btn-3d-amber px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Eskalasi Leader</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenWhatsApp ? onOpenWhatsApp(ticket) : onNavigate('contact_centre')
                            }
                            className="btn-3d-emerald px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Hubungi WA</span>
                          </button>
                        </>
                      ) : approval === 'BUTUH APPROVAL' ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectTicket ? onSelectTicket(ticket, 'report') : onNavigate('verification_desk')
                            }
                            className="btn-3d-emerald px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Review QA</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectTicket ? onSelectTicket(ticket, 'overview') : onNavigate('tickets')
                            }
                            className="btn-3d-lilac px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail WO</span>
                          </button>
                        </>
                      ) : checkedIn && !closed ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openCustomerAddressInGoogleMaps(ticket)}
                            className="btn-3d-lilac px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>Cek Maps Lokasi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenWhatsApp ? onOpenWhatsApp(ticket) : onNavigate('contact_centre')
                            }
                            className="btn-3d-emerald px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                            <span>WA Pelanggan</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectTicket ? onSelectTicket(ticket, 'chat') : onNavigate('tickets')
                            }
                            className="btn-3d-amber px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Reminder Teknisi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectTicket ? onSelectTicket(ticket, 'overview') : onNavigate('tickets')
                            }
                            className="btn-3d-lilac px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail WO</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {triageFeed.length > FEED_LIMIT && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-[var(--theme-text-muted)] dark:text-[#cabde8] tabular-nums">
                    Menampilkan {visibleFeed.length} dari {triageFeed.length} tiket triage
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAllFeed(prev => !prev)}
                      className="btn-3d-lilac px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {showAllFeed ? 'Ringkas (8 Teratas)' : `Tampilkan Semua (${triageFeed.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('tickets')}
                      className="btn-3d-primary px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Buka Work Orders</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right 4 Cols: Vendor Workload & Field Leaders Sidebar */}
        <div className="xl:col-span-4 card-3d-lavender rounded-2xl p-3.5 sm:p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
              <h2 className="font-display text-sm sm:text-[15px] font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                Vendor Workload
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] text-[10px] font-bold uppercase">
              READ-ONLY
            </span>
          </div>

          <div className="p-3 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105e] space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-display text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                  {isKpiHardError
                    ? 'Data Vendor KPI Tidak Tersedia'
                    : primaryVendor
                    ? primaryVendor.contractorName
                    : 'Semua Mitra Kontraktor'}
                </div>
                <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#cabde8]">
                  {isKpiHardError ? 'KPI Live Error' : `${effectiveSummary.byVendor.length} Mitra Aktif`} · Area {scopeZoneLabel}
                </div>
              </div>
              <span className="w-2 h-2 rounded-full bg-[var(--theme-primary)] dark:bg-[#58149c] mt-1.5 shrink-0" />
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-center pt-0.5">
              <button
                type="button"
                aria-current={activeFilterKey === 'total_today' ? 'location' : undefined}
                data-selected={activeFilterKey === 'total_today' ? 'true' : undefined}
                onClick={() => onDrillDown('total_today', !isKpiHardError && primaryVendor ? { contractor: primaryVendor.contractorName } : undefined)}
                className={`p-1.5 sm:p-2 rounded-lg transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'total_today'
                    ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] shadow-[var(--mj-kpi-shadow-selected)]'
                    : 'bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] hover:border-[var(--mj-border-hover)]'
                }`}
              >
                <div className="font-display text-base sm:text-lg font-extrabold text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : primaryVendor ? primaryVendor.total : c.totalToday} isLoading={showLoadingPlaceholder} />
                </div>
                <div className="text-[10px] font-semibold text-[var(--mj-text-secondary)]">Active WO</div>
              </button>
              <button
                type="button"
                aria-current={activeFilterKey === 'assigned' ? 'location' : undefined}
                data-selected={activeFilterKey === 'assigned' ? 'true' : undefined}
                onClick={() => onDrillDown('assigned', !isKpiHardError && primaryVendor ? { contractor: primaryVendor.contractorName } : undefined)}
                className={`p-1.5 sm:p-2 rounded-lg transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'assigned'
                    ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] shadow-[var(--mj-kpi-shadow-selected)]'
                    : 'bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] hover:border-[var(--mj-border-hover)]'
                }`}
              >
                <div className="font-display text-base sm:text-lg font-extrabold text-[var(--mj-brand-text)] tabular-nums">
                  <AnimatedCount value={isKpiHardError ? null : effectiveSummary.byLeader.length} isLoading={showLoadingPlaceholder} />
                </div>
                <div className="text-[10px] font-semibold text-[var(--mj-text-secondary)]">Leaders Duty</div>
              </button>
              <button
                type="button"
                aria-current={activeFilterKey === 'checked_in_progress' ? 'location' : undefined}
                data-selected={activeFilterKey === 'checked_in_progress' ? 'true' : undefined}
                onClick={() => onDrillDown('checked_in_progress', !isKpiHardError && primaryVendor ? { contractor: primaryVendor.contractorName } : undefined)}
                className={`p-1.5 sm:p-2 rounded-lg transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  activeFilterKey === 'checked_in_progress'
                    ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] shadow-[var(--mj-kpi-shadow-selected)]'
                    : 'bg-[var(--mj-surface-card)] border border-[var(--mj-border-card)] hover:border-[var(--mj-border-hover)]'
                }`}
              >
                <div className="font-display text-base sm:text-lg font-extrabold text-[var(--mj-text-primary)] tabular-nums">
                  <AnimatedCount value={activeTechCount} isLoading={showLoadingPlaceholder} />
                </div>
                <div className="text-[10px] font-semibold text-[var(--mj-text-secondary)]">Techs Active</div>
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#cabde8]">
              FIELD LEADERS ON DUTY
            </div>
            {isKpiHardError ? (
              <div className="p-3 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] text-xs text-[var(--theme-text-muted)]">
                Ringkasan beban leader tidak ditampilkan saat status KPI ERROR.
              </div>
            ) : activeLeaders.length === 0 ? (
              <div className="p-3 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] text-xs text-[var(--theme-text-muted)]">
                Belum ada leader yang terpetakan pada WO hari ini.
              </div>
            ) : (
              <div className="space-y-2">
                {activeLeaders.map(ld => (
                  <button
                    key={ld.leaderName}
                    type="button"
                    onClick={() => onDrillDown('assigned', { contractor: ld.contractorName })}
                    className="w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#35105e] hover:border-[var(--theme-secondary)] transition-colors text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-extrabold text-[11px] flex items-center justify-center shrink-0">
                        {getInitials(ld.leaderName)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                          {ld.leaderName}
                        </div>
                        <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#cabde8] truncate">
                          {ld.contractorName || 'Vendor Roster'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-xs font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                        <AnimatedCount value={ld.total} suffix=" Tiket" isLoading={showLoadingPlaceholder} />
                      </div>
                      <div className="text-[10px] font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
                        <AnimatedCount value={ld.assigned} suffix=" Assigned" isLoading={showLoadingPlaceholder} />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('monitoring_maps')}
            className="btn-3d-primary dark:bg-none dark:bg-gradient-to-br dark:from-[#240c45] dark:to-[#3f186d] w-full p-3.5 rounded-xl text-white flex items-center justify-between gap-3 hover:brightness-105 transition-all cursor-pointer dark:shadow-[0_3px_0_#120624]"
          >
            <div className="flex items-center gap-2.5 text-left min-w-0">
              <div className="w-9 h-9 rounded-lg bg-white/15 dark:bg-white/10 flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4 text-white dark:text-[#DAB9FF]" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/80 dark:text-[#DAB9FF]">
                  SECTOR COVERAGE
                </div>
                <div className="text-xs font-extrabold text-white truncate">
                  Buka GIS Monitoring Maps (<AnimatedCount value={isKpiHardError ? null : c.checkedInProgress} suffix=" On-Site" isLoading={showLoadingPlaceholder} />)
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-white dark:text-[#DAB9FF] shrink-0" />
          </button>
        </div>
      </div>

      {/* 4. Bottom 7-Stage MoraJaws End-to-End Operational Lifecycle Bar */}
      <div className="card-3d-lavender rounded-2xl p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#cabde8]">
            MORAJAWS END-TO-END OPERATIONAL LIFECYCLE
          </span>
          <span className="text-[10.5px] font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff]">
            Strict Dispatch Verification Scope
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2">
          {[
            {
              step: 1,
              tag: '01. Import / Sameday',
              title: 'Auto Intake',
              subValue: c.totalToday,
              subSuffix: ' System Queue',
              filter: 'total_today' as WOKpiFilterKey
            },
            {
              step: 2,
              tag: '02. Auto Router',
              title: 'Vendor Allocation',
              subValue: mappedCount,
              subSuffix: ' Mapped',
              filter: 'unmapped_distribution' as WOKpiFilterKey
            },
            {
              step: 3,
              tag: '03. Leader Action',
              title: 'Teknisi Assignment',
              subValue: c.unassigned,
              subSuffix: ' Pending Dispatch',
              filter: 'unassigned' as WOKpiFilterKey
            },
            {
              step: 4,
              tag: '04. En-Route & Geo',
              title: 'Tech Check-in',
              subValue: c.checkedInProgress,
              subSuffix: ' On-Site',
              filter: 'checked_in_progress' as WOKpiFilterKey
            },
            {
              step: 5,
              tag: '05. Fiber Splice/Repair',
              title: 'Physical Action',
              subValue: c.reportComplete,
              subSuffix: ' Complete Report',
              filter: 'report_complete' as WOKpiFilterKey
            },
            {
              step: 6,
              tag: '06. Dispatch QA',
              title: 'Photo & OTP Review',
              subValue: c.butuhApproval,
              subSuffix: ' Pending Queue',
              filter: 'butuh_approval' as WOKpiFilterKey
            },
            {
              step: 7,
              tag: '07. Terminal State',
              title: 'Closed & Synced',
              subValue: c.closed,
              subSuffix: ' Closed',
              filter: 'closed' as WOKpiFilterKey
            }
          ].map(stage => {
            const isSelected = activeFilterKey === stage.filter;
            const isHighlighted = stage.step === highlightStage;
            return (
              <button
                key={stage.step}
                type="button"
                aria-current={isSelected ? 'location' : undefined}
                data-selected={isSelected ? 'true' : undefined}
                onClick={() => onDrillDown(stage.filter)}
                className={`min-w-0 p-2.5 rounded-xl text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--mj-primary-interactive)] focus-visible:outline-offset-2 ${
                  isSelected
                    ? 'bg-[var(--mj-surface-selected)] border-2 border-[var(--mj-border-hover)] shadow-[var(--mj-kpi-shadow-selected)]'
                    : isHighlighted
                    ? 'bg-[var(--mj-brand-tint-bg)] border border-[var(--mj-brand-tint-border)] shadow-[var(--mj-kpi-shadow-default)] hover:border-[var(--mj-border-hover)]'
                    : 'bg-[var(--mj-surface-soft)] border border-[var(--mj-border-card)] hover:border-[var(--mj-border-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div
                    className={`text-[10px] font-bold leading-snug break-normal ${
                      isSelected
                        ? 'text-[var(--mj-on-surface-selected)]'
                        : isHighlighted
                        ? 'text-[var(--mj-brand-tint-text)]'
                        : 'text-[var(--mj-text-secondary)]'
                    }`}
                  >
                    {stage.tag}
                  </div>
                  {isSelected && (
                    <span aria-hidden="true" className="material-symbols-outlined mj-ms-filled text-[13px] text-[var(--mj-primary-interactive)] shrink-0">
                      check_circle
                    </span>
                  )}
                </div>
                <div className={`font-display text-xs font-extrabold mt-0.5 leading-snug break-normal ${isSelected ? 'text-[var(--mj-on-surface-selected)]' : 'text-[var(--mj-text-primary)]'}`}>
                  {stage.title}
                </div>
                <div
                  className={`text-[10.5px] font-bold mt-1 leading-snug tabular-nums ${
                    isHighlighted ? 'text-[var(--mj-stitch-danger-fg)]' : 'text-[var(--mj-text-secondary)]'
                  }`}
                >
                  <AnimatedCount value={isKpiHardError ? null : stage.subValue} suffix={stage.subSuffix} isLoading={showLoadingPlaceholder} />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
