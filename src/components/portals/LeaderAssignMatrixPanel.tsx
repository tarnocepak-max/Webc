import React, { useState } from 'react';
import {
  MapPin,
  MessageSquare,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  Printer,
  UserCheck,
  Zap,
  Info,
  Phone,
  GitBranch,
  AlertTriangle,
  Loader2,
  Calendar,
  Search,
  RotateCcw
} from 'lucide-react';
import { Ticket } from '../../types/index.ts';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { PaginationBar } from '../common/PaginationBar';
import { ColumnConfig } from './LeaderColumnSettingsModal';
import {
  HeaderCategoryDropdown,
  HeaderSearchPopover,
  TableResetFilterButton
} from '../common/InteractiveTableHeader';
import { TableSelectionToolbar } from '../common/TableSelectionToolbar';
import {
  SearchableInstallerSelect,
  type SearchableInstallerOption
} from '../common/SearchableInstallerSelect';
import {
  formatSlotBadgeLabel,
  normalizeSlotIndex,
  TechnicianCapacitySummary
} from '../../services/leaderQuotaService';
import { openCustomerAddressInGoogleMaps } from '../../services/mapsService';
import { getTicketWorkStatus, formatJakartaTimeOnly } from '../../services/workSessionService';
import { isTicketAssignedName } from '../../services/assignmentClientHelpers';
import {
  formatAppointmentDateShortDisplay,
  getTicketAppointmentDate,
  isTodayInJakarta,
  parseAppointmentDate
} from '../../services/appointmentDateParser';
import { getNeonBadgeToneClasses, resolveUnifiedStatusVisual } from '../common/Badge';

interface LeaderAssignMatrixPanelProps {
  // Data
  totalScopedCount: number;
  slotTicketsSource?: Ticket[];
  filteredTickets: Ticket[];
  paginatedTickets: Ticket[];
  unassignedCount: number;
  assignedCount: number;
  inProgressCount: number;
  completedCount: number;
  pendingCount: number;
  problemCount: number;
  clusterOptions: string[];
  categoryOptions?: { name: string; count: number }[];
  technicians: TechnicianCapacitySummary[];

  // Filters & view state
  searchQuery: string;
  onSearchChange: (q: string) => void;
  slotFilter: string;
  onSlotFilterChange: (slot: string) => void;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  categoryFilter?: string;
  onCategoryFilterChange?: (cat: string) => void;
  clusterFilter: string;
  onClusterFilterChange: (cluster: string) => void;
  installerFilter: string;
  onInstallerFilterChange: (inst: string) => void;
  extraFilterCount?: number;
  onResetFilters: () => void;

  // Date range search (Assign WO)
  todayWIB?: string;
  draftDateFrom?: string;
  draftDateTo?: string;
  onDraftDateFromChange?: (val: string) => void;
  onDraftDateToChange?: (val: string) => void;
  appliedDateFrom?: string;
  appliedDateTo?: string;
  isDateRangeSearching?: boolean;
  dateRangeError?: string | null;
  onSearchByDateRange?: () => void;
  onResetDateRange?: () => void;

  // Bulk selection & actions
  selectedTicketIds: string[];
  onToggleSelectTicket: (id: string) => void;
  onSelectAllUnassigned: (checked: boolean) => void;
  onClearSelection: () => void;
  bulkQuickInstaller: string;
  onBulkQuickInstallerChange: (name: string, installerId?: string) => void;
  onExecuteBulkQuickAssign: () => void;

  // Per-card actions
  isLeaderRole: boolean;
  isSubmittingAssign?: boolean;
  isLoadingInstallers?: boolean;
  enforceStrictQuotaLimit?: boolean;
  onInlineAssign: (ticket: Ticket, installerName: string, installerId?: string) => void;
  onOpenReassignModal: (ticket: Ticket) => void;
  onOpenWhatsAppModal: (ticket: Ticket) => void;
  onSelectTicket: (ticket: Ticket) => void;

  // Table view props
  visibleColumns: ColumnConfig[];
  renderHeaderCell: (col: ColumnConfig) => React.ReactNode;
  renderBodyCell: (
    col: ColumnConfig,
    t: Ticket,
    isSelected: boolean,
    isExpanded: boolean,
    label: string,
    progressPercent: number
  ) => React.ReactNode;
  expandedRowIds: Record<string, boolean>;
  classifyTicketOperational: (t: Ticket) => {
    category: 'unassigned' | 'waiting' | 'in_progress' | 'completed' | 'pending' | 'problem';
    label: string;
    progressPercent: number;
    color: string;
  };
  onExportCopy: () => void;
  onExportCSV: () => void;
  onExportExcel: () => void;
  onPrint: () => void;

  // Pagination
  rowsPerPage: number;
  onRowsPerPageChange: (rows: number) => void;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

function getCustomerInitials(name?: string): string {
  const parts = String(name || 'PL').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function getInstallerBadgeInfo(ticket: Ticket): { label: string; cls: string; dot?: string } {
  const raw = !isTicketAssignedName(ticket.installerName) ? 'Unassigned' : ticket.statusWOInstaller || 'Assigned';
  const resolved = resolveUnifiedStatusVisual(raw, 'wo_installer');
  return {
    label: resolved.label,
    cls: resolved.style,
    dot: resolved.dot
  };
}

function getWhatsAppBadgeInfo(ticket: Ticket): { label: string; cls: string } {
  const raw = String(ticket.statusWhatsApp || '').toLowerCase();
  if (raw.includes('confirm')) {
    return {
      label: 'WA: CONFIRMED',
      cls: getNeonBadgeToneClasses('emerald_neon').container
    };
  }
  if (raw.includes('open') || raw.includes('read') || raw.includes('sent')) {
    return {
      label: 'WA: OPENED',
      cls: getNeonBadgeToneClasses('amber_neon').container
    };
  }
  if (raw.includes('unreachable') || raw.includes('fail') || raw.includes('cancel')) {
    return {
      label: 'WA: UNREACHABLE',
      cls: getNeonBadgeToneClasses('crimson_neon').container
    };
  }
  if (raw.includes('reschedule')) {
    return {
      label: 'WA: RESCHEDULE',
      cls: getNeonBadgeToneClasses('blue_neon').container
    };
  }
  return {
    label: 'WA: READY',
    cls: getNeonBadgeToneClasses('blue_neon').container
  };
}

export const LeaderAssignMatrixPanel: React.FC<LeaderAssignMatrixPanelProps> = ({
  totalScopedCount: _totalScopedCount,
  slotTicketsSource,
  filteredTickets,
  paginatedTickets,
  unassignedCount,
  assignedCount: _assignedCount,
  inProgressCount: _inProgressCount,
  completedCount: _completedCount,
  pendingCount: _pendingCount,
  problemCount: _problemCount,
  clusterOptions,
  categoryOptions = [],
  technicians,
  searchQuery,
  onSearchChange,
  slotFilter,
  onSlotFilterChange,
  statusFilter,
  onStatusFilterChange,
  categoryFilter = 'ALL',
  onCategoryFilterChange,
  clusterFilter,
  onClusterFilterChange,
  installerFilter,
  onInstallerFilterChange,
  extraFilterCount = 0,
  onResetFilters,
  todayWIB,
  draftDateFrom = '',
  draftDateTo = '',
  onDraftDateFromChange,
  onDraftDateToChange,
  appliedDateFrom = '',
  appliedDateTo = '',
  isDateRangeSearching = false,
  dateRangeError = null,
  onSearchByDateRange,
  onResetDateRange,
  selectedTicketIds,
  onToggleSelectTicket,
  onSelectAllUnassigned,
  onClearSelection,
  bulkQuickInstaller,
  onBulkQuickInstallerChange,
  onExecuteBulkQuickAssign,
  isLeaderRole,
  isSubmittingAssign = false,
  isLoadingInstallers = false,
  enforceStrictQuotaLimit = false,
  onInlineAssign,
  onOpenReassignModal: _onOpenReassignModal,
  onOpenWhatsAppModal,
  onSelectTicket,
  visibleColumns,
  renderHeaderCell,
  renderBodyCell,
  expandedRowIds,
  classifyTicketOperational,
  onExportCopy,
  onExportCSV,
  onExportExcel,
  onPrint,
  rowsPerPage,
  onRowsPerPageChange,
  currentPage,
  totalPages,
  onPageChange
}) => {
  const [pendingInlineChoice, setPendingInlineChoice] = useState<Record<string, string>>({});
  const { isCompactUI } = useResponsiveViewport();

  const unassignedTicketsOnPage = paginatedTickets.filter(t => !isTicketAssignedName(t.installerName));
  const allUnassignedChecked =
    unassignedTicketsOnPage.length > 0 &&
    unassignedTicketsOnPage.every(t => selectedTicketIds.includes(t.id));

  const techLookupMap = new Map<string, TechnicianCapacitySummary>();
  technicians.forEach(tech => {
    techLookupMap.set(tech.installer.name.toLowerCase().trim(), tech);
  });

  const effectiveViewMode: 'cards' | 'table' = isCompactUI ? 'cards' : 'table';

  const activeFilterCount =
    (searchQuery.trim() ? 1 : 0) +
    (slotFilter !== 'ALL' ? 1 : 0) +
    (statusFilter !== 'all' && statusFilter !== 'unassigned' ? 1 : 0) +
    (categoryFilter !== 'ALL' ? 1 : 0) +
    (clusterFilter !== 'ALL' ? 1 : 0) +
    (installerFilter !== 'ALL' ? 1 : 0) +
    extraFilterCount;
  const hasActiveFilters = activeFilterCount > 0;

  const slotSource = slotTicketsSource || filteredTickets;
  const slotTabItems = [
    { id: 'ALL', label: 'Semua Slot', count: slotSource.length },
    {
      id: '1',
      label: 'Slot 1 (09-11)',
      count: slotSource.filter(t => normalizeSlotIndex(t.slotTime) === 1).length
    },
    {
      id: '2',
      label: 'Slot 2 (11-13)',
      count: slotSource.filter(t => normalizeSlotIndex(t.slotTime) === 2).length
    },
    {
      id: '3',
      label: 'Slot 3 (13-15)',
      count: slotSource.filter(t => normalizeSlotIndex(t.slotTime) === 3).length
    },
    {
      id: '4',
      label: 'Slot 4 (15-17)',
      count: slotSource.filter(t => normalizeSlotIndex(t.slotTime) === 4).length
    }
  ];

  return (
    <div className="space-y-3.5">
      {/* CATEGORY FILTER CHIPS */}
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
        <button
          type="button"
          onClick={() => {
            onStatusFilterChange('all');
            if (onCategoryFilterChange) onCategoryFilterChange('ALL');
          }}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer ${
            (statusFilter === 'all' || statusFilter === 'unassigned') && categoryFilter === 'ALL'
              ? 'mj-btn-leader-secondary mj-btn-xs'
              : 'mj-btn-leader-neutral mj-btn-xs'
          }`}
        >
          <span>Semua Unassigned</span>
          <span
            className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums ${
              (statusFilter === 'all' || statusFilter === 'unassigned') && categoryFilter === 'ALL'
                ? 'bg-white/20 text-white'
                : 'bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
            }`}
          >
            {unassignedCount}
          </span>
        </button>

        {categoryOptions.map(cat => {
          const isCatActive = categoryFilter === cat.name;
          return (
            <button
              key={cat.name}
              type="button"
              onClick={() => {
                if (onCategoryFilterChange) {
                  onCategoryFilterChange(isCatActive ? 'ALL' : cat.name);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                isCatActive
                  ? 'mj-btn-leader-secondary mj-btn-xs'
                  : 'mj-btn-leader-neutral mj-btn-xs'
              }`}
            >
              <span>{cat.name}</span>
              <span className="font-mono text-[10.5px] tabular-nums opacity-85">{cat.count}</span>
            </button>
          );
        })}
      </div>

      {/* FILTER & CONTROLS BAR */}
      <div className="mj-enterprise-card rounded-2xl p-3.5 space-y-3">
        {/* SLOT GROUPING QUICK TABS */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 border-b border-[var(--theme-border)] dark:border-[#35105E]">
          {slotTabItems.map(tab => {
            const isSlotActive = slotFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSlotFilterChange(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  isSlotActive
                    ? 'tactile-chip-active'
                    : 'tactile-chip text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]'
                }`}
              >
                <Clock className="w-3 h-3 opacity-85" />
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums ${
                    isSlotActive
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* FILTER TANGGAL WO (DATE RANGE SEARCH) */}
        <div className="rounded-xl bg-[var(--theme-bg-secondary)]/70 dark:bg-[#160D29]/90 border border-[var(--theme-border)] dark:border-[#35105E] p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
              <Calendar className="w-3.5 h-3.5" />
              <span>FILTER TANGGAL WO</span>
            </span>
            {(appliedDateFrom || appliedDateTo) && (
              <span
                data-testid="assign-wo-active-date-range-badge"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70 tabular-nums"
              >
                Rentang Aktif: {appliedDateFrom ? formatAppointmentDateShortDisplay(appliedDateFrom) : 'Awal'} - {appliedDateTo ? formatAppointmentDateShortDisplay(appliedDateTo) : 'Akhir'}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="grid grid-cols-1 min-[420px]:grid-cols-[1fr_auto_1fr] items-center gap-1.5 flex-1 min-w-0">
              <input
                type="date"
                aria-label="Tanggal Mulai"
                data-testid="assign-wo-date-from"
                value={draftDateFrom}
                onChange={e => onDraftDateFromChange?.(e.target.value)}
                className="tactile-debossed-input w-full min-w-0 px-2.5 py-1.5 min-h-[36px] rounded-xl text-xs font-mono text-[var(--theme-text-primary)] dark:text-white"
              />
              <span className="hidden min-[420px]:inline text-xs font-bold text-[var(--theme-text-muted)] dark:text-[#A79BC0]">-</span>
              <input
                type="date"
                aria-label="Tanggal Akhir"
                data-testid="assign-wo-date-to"
                value={draftDateTo}
                onChange={e => onDraftDateToChange?.(e.target.value)}
                className="tactile-debossed-input w-full min-w-0 px-2.5 py-1.5 min-h-[36px] rounded-xl text-xs font-mono text-[var(--theme-text-primary)] dark:text-white"
              />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="assign-wo-date-search-btn"
                disabled={isDateRangeSearching}
                onClick={() => onSearchByDateRange?.()}
                className="mj-btn-leader-primary mj-btn-compact flex-1 sm:flex-initial px-3.5 py-1.5 min-h-[36px] text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isDateRangeSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>{isDateRangeSearching ? 'Mencari...' : 'Cari WO'}</span>
              </button>

              <button
                type="button"
                data-testid="assign-wo-date-reset-btn"
                disabled={isDateRangeSearching || (!draftDateFrom && !draftDateTo && !appliedDateFrom && !appliedDateTo)}
                onClick={() => onResetDateRange?.()}
                className="mj-btn-leader-neutral mj-btn-compact flex-1 sm:flex-initial px-3 py-1.5 min-h-[36px] text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {dateRangeError && (
            <div
              role="alert"
              data-testid="assign-wo-date-error"
              className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{dateRangeError}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            {isCompactUI && (
              <>
                <HeaderSearchPopover
                  label="Cari WO"
                  value={searchQuery}
                  onChange={onSearchChange}
                  placeholder="Cari WO / ID / Alamat / ODP..."
                />
                <HeaderCategoryDropdown
                  label="Cluster"
                  value={clusterFilter}
                  defaultValue="ALL"
                  allLabel="Semua Cluster"
                  options={[
                    { value: 'ALL', label: 'Semua Cluster' },
                    ...clusterOptions.map(c => ({ value: c, label: c }))
                  ]}
                  onChange={onClusterFilterChange}
                />
              </>
            )}

            {installerFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#261942] border border-[var(--theme-border)] dark:border-[#4B386B] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-semibold">
                <span>Filter Teknisi: {installerFilter}</span>
                <button
                  type="button"
                  onClick={() => onInstallerFilterChange('ALL')}
                  className="hover:text-[#9B2C37] dark:hover:text-[#ba1a1a] font-bold cursor-pointer"
                >
                  ×
                </button>
              </span>
            )}

            <TableResetFilterButton
              activeCount={activeFilterCount}
              onReset={onResetFilters}
              label="Reset Search/Filter"
              testId="leader-assign-reset-filters"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {effectiveViewMode === 'table' && (
              <>
                <button
                  type="button"
                  onClick={onExportCopy}
                  className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={onExportCSV}
                  className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={onExportExcel}
                  className="mj-btn-leader-success mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3 h-3" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={onPrint}
                  className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3 h-3" />
                  <span>Print</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* ACTIVE PAGE QUICK SELECT ROW (Cards view or quick check) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#3E246F] text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none font-semibold text-[var(--theme-text-primary)] dark:text-white">
            <input
              type="checkbox"
              checked={allUnassignedChecked}
              disabled={unassignedTicketsOnPage.length === 0}
              onChange={e => onSelectAllUnassigned(e.target.checked)}
              className="w-4 h-4 accent-[var(--theme-primary)] dark:accent-[#58149c] rounded border-[var(--theme-border)] cursor-pointer"
            />
            <span>
              Pilih Semua Unassigned Halaman Ini ({unassignedTicketsOnPage.length} WO)
            </span>
          </label>
          {!isLeaderRole && (
            <span className="px-2.5 py-1 rounded-lg bg-[var(--theme-bg-secondary)] dark:bg-[#261942] border border-[var(--theme-border)] dark:border-[#4B386B] text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
              Mode Lihat Saja (Assignment khusus Leader)
            </span>
          )}
        </div>
      </div>

      {/* CONTEXTUAL BULK SELECTION TOOLBAR (Rendered ONLY when >= 1 WO selected) */}
      <TableSelectionToolbar
        selectedCount={selectedTicketIds.length}
        label="WO terpilih"
        onClearSelection={onClearSelection}
      >
        {isLeaderRole && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <SearchableInstallerSelect
              value={bulkQuickInstaller}
              onChange={(val, opt) => onBulkQuickInstallerChange(val, opt?.id)}
              options={technicians.map<SearchableInstallerOption>(tech => ({
                id: tech.installer.id,
                name: tech.installer.name,
                username: tech.installer.username,
                assignedCount: tech.assignedCount,
                maxLimit: tech.maxLimit,
                isFull: tech.isFull,
                area: tech.installer.area
              }))}
              placeholder="Tugaskan Terpilih Ke..."
              searchPlaceholder="Cari nama atau username..."
              isLoading={isLoadingInstallers}
              disableFullOptions={enforceStrictQuotaLimit}
              compact
              allowEmptyOption
              emptyOptionLabel="Tugaskan Terpilih Ke..."
              ariaLabel="Pilih teknisi untuk penugasan massal"
              className="w-full sm:w-auto sm:min-w-[220px]"
              testId="leader-bulk-quick-installer-select"
            />

            <button
              type="button"
              data-testid="leader-bulk-quick-assign-btn"
              aria-busy={isSubmittingAssign}
              disabled={isSubmittingAssign || !isLeaderRole}
              onClick={onExecuteBulkQuickAssign}
              className={`mj-btn-leader-primary mj-btn-compact px-3.5 py-1.5 text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed ${
                isSubmittingAssign ? 'mj-btn-loading' : ''
              }`}
            >
              {isSubmittingAssign ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserCheck className="w-3.5 h-3.5" />
              )}
              <span>{isSubmittingAssign ? 'Menyimpan...' : 'Tugaskan'}</span>
            </button>
          </div>
        )}
      </TableSelectionToolbar>

      {/* BODY: LOADING, EMPTY STATE, STITCH CARDS, OR CLASSIC TABLE */}
      {isDateRangeSearching && filteredTickets.length === 0 ? (
        <div className="mj-enterprise-card rounded-2xl p-10 text-center space-y-3" data-testid="assign-wo-loading-state">
          <div className="w-11 h-11 rounded-2xl bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] flex items-center justify-center mx-auto">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
          <div>
            <h4 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white">
              Memuat Work Order sesuai rentang tanggal...
            </h4>
            <p className="text-xs text-[var(--theme-text-muted)] dark:text-[#A79BC0] mt-1">
              Sedang mengambil data dari database sesuai hak akses Anda.
            </p>
          </div>
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="mj-enterprise-card rounded-2xl p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] flex items-center justify-center mx-auto">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-bold text-sm text-[var(--theme-text-primary)] dark:text-white">
              Tidak ada Work Order yang cocok dengan filter aktif
            </h4>
            <p className="text-xs text-[var(--theme-text-muted)] dark:text-[#A79BC0] mt-1">
              Coba ubah rentang Tanggal WO, Slot Waktu, Status, Kategori, atau kata kunci pencarian Anda.
            </p>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="mj-btn-leader-primary px-4 py-2 text-xs cursor-pointer"
            >
              Tampilkan Semua WO Hari Ini
            </button>
          )}
        </div>
      ) : effectiveViewMode === 'cards' ? (
        /* STITCH WO DISPATCH CARDS */
        <div className={`grid gap-3.5 ${isCompactUI ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'}`}>
          {paginatedTickets.map(t => {
            const isSelected = selectedTicketIds.includes(t.id);
            const isUnassigned = !isTicketAssignedName(t.installerName);
            const instBadge = getInstallerBadgeInfo(t);
            const waBadge = getWhatsAppBadgeInfo(t);
            const slotIdx = normalizeSlotIndex(t.slotTime);
            const slotBadgeLabel = formatSlotBadgeLabel(t.slotTime);

            const sortedInlineCandidates = [...technicians].sort((a, b) => {
              if (a.isFull !== b.isFull) return a.isFull ? 1 : -1;
              const aSlotFree = slotIdx
                ? a.slots.find(s => s.slotIndex === slotIdx)?.state === 'free'
                : !a.isFull;
              const bSlotFree = slotIdx
                ? b.slots.find(s => s.slotIndex === slotIdx)?.state === 'free'
                : !b.isFull;
              if (aSlotFree !== bSlotFree) return aSlotFree ? -1 : 1;
              return a.assignedCount - b.assignedCount;
            });

            const recommendedCandidate = sortedInlineCandidates.find(c => !c.isFull) || sortedInlineCandidates[0];
            const chosenInstallerName = pendingInlineChoice[t.id] || recommendedCandidate?.installer.name || '';
            const chosenTechObj = chosenInstallerName
              ? techLookupMap.get(chosenInstallerName.toLowerCase().trim())
              : recommendedCandidate;
            const chosenFirstName = chosenInstallerName ? chosenInstallerName.split(' ')[0] : '';

            const realOpm =
              t.technicalReport?.opticalPowerDbm ??
              t.technicalReport?.opticalPowerRx ??
              t.fatRedamanDbm;

            const isUrgentOrIncident =
              String(t.ticketCategory || '').toLowerCase().includes('gangguan') ||
              String(t.ticketCategory || '').toLowerCase().includes('repair') ||
              String(t.ticketCategory || '').toLowerCase().includes('los') ||
              String(t.statusWOInstaller || '').toLowerCase().includes('pending');

            return (
              <div
                key={t.id}
                className={`rounded-2xl p-4 transition-all flex flex-col justify-between gap-3 shadow-[0_3px_12px_rgba(var(--theme-text-rgb),0.05)] ${
                  isSelected
                    ? 'border-[1.5px] border-[var(--theme-primary)] dark:border-[#58149c] ring-2 ring-[#B7ACEB]/70 dark:ring-[#dab9ff]/70 bg-[var(--theme-bg)] dark:bg-[#27184A]'
                    : isUnassigned
                    ? 'border border-[var(--theme-border)] dark:border-[#4b386b] bg-white dark:bg-[#1E1238] hover:border-[var(--theme-primary)] dark:hover:border-[#a380fe]'
                    : 'border border-[var(--theme-border)] dark:border-[#3E246F] bg-white dark:bg-[#1E1238] hover:border-[#B7ACEB] dark:hover:border-[#d0bcff]'
                }`}
              >
                {/* Row 1: Checkbox + #WO + Category Pill + Slot/Status */}
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelectTicket(t.id)}
                        aria-label={`Pilih ${t.woNumber}`}
                        className="w-4 h-4 accent-[var(--theme-primary)] dark:accent-[#58149c] rounded border-[var(--theme-border)] dark:border-[#cec3d4] cursor-pointer shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => onSelectTicket(t)}
                        className="font-mono font-extrabold text-[13.5px] text-[var(--theme-text-primary)] dark:text-white hover:text-[var(--theme-primary-deep)] dark:hover:text-[#dab9ff] hover:underline tabular-nums cursor-pointer"
                      >
                        {t.woNumber}
                      </button>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isUrgentOrIncident
                            ? 'bg-[#FCE9EB] dark:bg-rose-950/70 text-[#9B2C37] dark:text-rose-300'
                            : 'bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff]'
                        }`}
                      >
                        {t.ticketCategory || 'FTTH'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border transition-all duration-200 backdrop-blur-sm ${instBadge.cls}`}
                      >
                        {instBadge.dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${instBadge.dot}`} />}
                        <span>{instBadge.label}</span>
                      </span>
                    </div>
                  </div>

                  {/* Primary Cluster Priority Strip (first info after checkbox/WO on mobile) */}
                  <div className="flex flex-wrap items-center gap-1.5 pl-6">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] border border-[var(--theme-primary-border)] dark:border-[#5B35B1] text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#E9D5FF] leading-snug">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>Cluster: {t.clusterName || t.area || '-'}</span>
                    </span>
                  </div>

                  {/* Secondary meta line: Tanggal WO (+ HARI INI), Slot Time & WA status */}
                  {(() => {
                    const cardWoDate = getTicketAppointmentDate(t) || parseAppointmentDate(t.date).date;
                    const isCardToday = Boolean(cardWoDate && isTodayInJakarta(cardWoDate, todayWIB));
                    return (
                      <div className="flex flex-wrap items-center gap-1.5 pl-6 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold tabular-nums">
                          <Calendar className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                          <span>{cardWoDate ? formatAppointmentDateShortDisplay(cardWoDate) : '-'}</span>
                          {isCardToday && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-emerald-700/70 leading-none">
                              HARI INI
                            </span>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] font-semibold tabular-nums">
                          <Clock className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                          {slotBadgeLabel}
                        </span>
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-all duration-200 backdrop-blur-sm ${waBadge.cls}`}>
                          {waBadge.label}
                        </span>
                      </div>
                    );
                  })()}
                </div>

                {/* Optional Real OTDR/OPM Telemetry Bar (Only shown if real OPM exists in DB) */}
                {realOpm !== undefined && realOpm !== null && String(realOpm).trim() !== '' && (
                  <div className="rounded-xl bg-gradient-to-br from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:bg-none dark:bg-[#120924] text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#35105E] p-3 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] font-mono">
                      <span className="flex items-center gap-1.5 font-bold text-[#9D661F] dark:text-amber-300 uppercase">
                        <span className="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400" />
                        OPM TELEMETRY TERCATAT
                      </span>
                      <span className="font-extrabold text-[#9D661F] dark:text-amber-300 tabular-nums">
                        {String(realOpm).includes('dBm') ? realOpm : `${realOpm} dBm`}
                      </span>
                    </div>
                    {(t.remarksWOInstaller || t.technicalReport?.technicalDescription) && (
                      <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#e8ddff] line-clamp-2">
                        {t.remarksWOInstaller || t.technicalReport?.technicalDescription}
                      </p>
                    )}
                  </div>
                )}

                {Array.isArray(t.kendalaReports) && t.kendalaReports.length > 0 && (
                  <div className="rounded-xl bg-[#FFFDF7] dark:bg-amber-950/30 border border-[#F2CF95] dark:border-amber-800/50 p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="inline-flex items-center gap-1 font-bold text-[#9D661F] dark:text-amber-300 uppercase">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Kendala Lapangan ({t.kendalaReports.length})</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--theme-text-muted)] dark:text-amber-200/80">
                        {t.kendalaReports[0]?.createdAt ? `${formatJakartaTimeOnly(t.kendalaReports[0].createdAt)} WIB` : ''}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--theme-text-primary)] dark:text-amber-100 line-clamp-2">
                      {t.kendalaReports[0]?.description}
                    </p>
                  </div>
                )}

                {/* Customer & Network Info Card */}
                <div className="bg-[var(--theme-bg)] dark:bg-[#160D29] rounded-xl p-3 border border-[var(--theme-border)] dark:border-[#35105E] space-y-2">
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2E1B59] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] font-extrabold text-xs flex items-center justify-center shrink-0">
                        {getCustomerInitials(t.customerName)}
                      </div>
                      <div className="min-w-0">
                        <div
                          className="font-bold text-[13.5px] text-[var(--theme-text-primary)] dark:text-white truncate"
                          style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                        >
                          {t.customerName}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#CEC0E8] truncate tabular-nums">
                          ID: {t.idCustomer || t.customerId || '-'} · {t.customerPhone || '-'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenWhatsAppModal(t)}
                      title="Hubungi / Kirim Notifikasi WhatsApp"
                      className="mj-btn-icon-3d-leader w-9 h-9 shrink-0 cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCustomerAddressInGoogleMaps(t)}
                    className="w-full flex items-start gap-1.5 text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--theme-primary-deep)] dark:hover:text-[#dab9ff] text-left group cursor-pointer"
                    title="Buka alamat pelanggan di Google Maps"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff] shrink-0 mt-0.5" />
                    <span className="line-clamp-2 group-hover:underline">
                      {[t.streetName, t.clusterName, t.area].filter(Boolean).join(', ') || 'Alamat belum tercatat'}
                    </span>
                  </button>

                  {/* ODP / FAT Network Strip */}
                  {(t.fdtCode || t.fatCode || t.remarksAgent) && (
                    <div className="pt-1.5 border-t border-[var(--theme-border)] dark:border-[#35105E] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 font-mono font-bold text-[var(--theme-text-primary)] dark:text-[#e8ddff]">
                        <GitBranch className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                        {t.fatCode || t.fdtCode || 'ODP/FAT -'}
                      </span>
                      {t.fdtCode && t.fatCode && (
                        <span className="font-mono text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                          OLT/FDT: {t.fdtCode}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Bottom Action Area */}
                {isUnassigned ? (
                  isLeaderRole ? (
                    <div className="space-y-2">
                      {/* Stitch Recommended Technician Selector Box */}
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#4b386b]">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <div className="w-7 h-7 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#dab9ff] flex items-center justify-center shrink-0">
                            <UserCheck className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold text-[var(--theme-primary-deep)] dark:text-[#dab9ff] uppercase">
                                {pendingInlineChoice[t.id] ? 'Teknisi Dipilih' : 'Rekomendasi Slot'}
                              </span>
                              {chosenTechObj && (
                                <span className="text-[10px] font-mono font-bold text-[#218A63] dark:text-emerald-400 tabular-nums">
                                  ({chosenTechObj.assignedCount}/{chosenTechObj.maxLimit})
                                </span>
                              )}
                            </div>
                            <div className="relative flex items-center">
                              <SearchableInstallerSelect
                                value={chosenInstallerName}
                                onChange={val =>
                                  setPendingInlineChoice(prev => ({
                                    ...prev,
                                    [t.id]: val
                                  }))
                                }
                                options={sortedInlineCandidates.map<SearchableInstallerOption>(tech => ({
                                  id: tech.installer.id,
                                  name: tech.installer.name,
                                  username: tech.installer.username,
                                  assignedCount: tech.assignedCount,
                                  maxLimit: tech.maxLimit,
                                  isFull: tech.isFull,
                                  area: tech.installer.area
                                }))}
                                placeholder="Belum ada teknisi aktif"
                                searchPlaceholder="Cari nama / username..."
                                isLoading={isLoadingInstallers}
                                compact
                                ariaLabel={`Pilih teknisi untuk ${t.woNumber}`}
                                className="w-full mt-0.5"
                                triggerClassName="w-full bg-transparent px-0 py-0.5 font-bold text-xs text-[var(--theme-text-primary)] dark:text-white border-0 min-h-[26px]"
                                testId={`inline-assign-select-${t.woNumber || t.id}`}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Primary Action + Secondary Detail & WA */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!chosenInstallerName || isSubmittingAssign}
                          onClick={() => {
                            if (!chosenInstallerName || isSubmittingAssign) return;
                            onInlineAssign(t, chosenInstallerName, chosenTechObj?.installer.id);
                            setPendingInlineChoice(prev => {
                              const next = { ...prev };
                              delete next[t.id];
                              return next;
                            });
                          }}
                          className="mj-btn-leader-primary min-w-0 flex-1 py-2.5 px-3 min-h-[40px] text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Zap className="w-3.5 h-3.5 shrink-0" />
                          <span className="leading-tight break-normal text-center">
                            {isSubmittingAssign
                              ? 'Menyimpan...'
                              : chosenFirstName
                              ? `Assign Cepat ke ${chosenFirstName}`
                              : 'Assign Teknisi'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectTicket(t)}
                          className="mj-btn-leader-neutral mj-btn-compact px-3 py-2 text-xs flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Info className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#dab9ff]" />
                          <span>Detail</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenWhatsAppModal(t)}
                          title="Kirim / pratinjau pesan WhatsApp"
                          className="mj-btn-icon-3d-wa w-10 h-10 shrink-0 cursor-pointer"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-semibold text-[#9D661F] dark:text-amber-300">
                        Menunggu penugasan Korlap
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectTicket(t)}
                        className="mj-btn-leader-neutral mj-btn-compact px-3 py-2 text-xs cursor-pointer"
                      >
                        Detail
                      </button>
                    </div>
                  )
                ) : (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
                      Sudah memiliki penugasan teknisi (kelola di Reassign WO)
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectTicket(t)}
                      className="mj-btn-leader-neutral mj-btn-compact px-3 py-2 text-xs cursor-pointer"
                    >
                      Detail
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* CLASSIC TABLE VIEW (PRESERVED WITH COLUMN CUSTOMIZER & EXPANDABLE ROWS) */
        <div className="bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] shadow-[0_2px_8px_rgba(var(--theme-text-rgb),0.04)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse mj-zebra-table">
              <thead className="bg-[var(--theme-bg-secondary)] dark:bg-[#35105E] text-[var(--theme-text-secondary)] dark:text-white text-[11px] font-bold uppercase sticky top-0 z-10 border-b border-[var(--theme-border)] dark:border-[#431599] [&_button]:text-[var(--theme-text-primary)] dark:[&_button]:text-white [&_button:hover]:text-[var(--theme-primary-deep)] dark:[&_button:hover]:text-[#E9D5FF] [&_svg]:text-[var(--theme-primary-deep)]/90 dark:[&_svg]:text-white/90">
                <tr>{visibleColumns.map(col => renderHeaderCell(col))}</tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#2E1859]">
                {paginatedTickets.map(t => {
                  const { label, progressPercent } = classifyTicketOperational(t);
                  const isSelected = selectedTicketIds.includes(t.id);
                  const isExpanded = Boolean(expandedRowIds[t.id]);
                  return (
                    <React.Fragment key={t.id}>
                      <tr
                        className={`transition-colors hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#261942] ${
                          isSelected ? 'bg-[var(--theme-primary-soft)] dark:bg-[#2C1A4E]' : ''
                        }`}
                      >
                        {visibleColumns.map(col =>
                          renderBodyCell(col, t, isSelected, isExpanded, label, progressPercent)
                        )}
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[var(--theme-bg)] dark:bg-[#160D29]">
                          <td colSpan={visibleColumns.length} className="p-4">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                              <div className="space-y-1.5">
                                <span className="font-bold text-[var(--theme-text-primary)] dark:text-white block">
                                  Detail Lokasi &amp; Alamat Pelanggan
                                </span>
                                <div className="text-[var(--theme-text-secondary)] dark:text-[#CBD5E1]">
                                  <strong>Alamat Lengkap:</strong> {t.streetName || '-'}
                                </div>
                                <div className="text-[var(--theme-text-secondary)] dark:text-[#CBD5E1]">
                                  <strong>Patokan:</strong> {t.streetAlternatif || 'Tidak ada'}
                                </div>
                                <div className="text-[var(--theme-text-secondary)] dark:text-[#CBD5E1]">
                                  <strong>Area &amp; Cluster:</strong> {t.area} · {t.clusterName || '-'}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openCustomerAddressInGoogleMaps(t)}
                                  className="mj-btn-leader-neutral mj-btn-compact inline-flex items-center gap-1.5 px-3 py-1.5 mt-1 text-xs text-[var(--theme-primary-deep)] dark:text-[#dab9ff] rounded-lg cursor-pointer"
                                >
                                  <MapPin className="w-3.5 h-3.5" />
                                  <span>Buka di Google Maps</span>
                                </button>
                              </div>

                              <div className="space-y-1 font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CBD5E1]">
                                <span className="font-bold text-[var(--theme-text-primary)] dark:text-white block font-sans text-xs">
                                  Data Jaringan &amp; Perangkat
                                </span>
                                <div>OLT / FDT Code: <strong>{t.fdtCode || '-'}</strong></div>
                                <div>FAT Code: <strong>{t.fatCode || '-'}</strong></div>
                                <div>Kategori: <strong>{t.ticketCategory}</strong></div>
                                <div>ONT: <strong>{t.ontBrand || '-'} / {t.ontModel || '-'}</strong></div>
                              </div>

                              <div className="space-y-1.5">
                                <span className="font-bold text-[var(--theme-text-primary)] dark:text-white block text-xs">
                                  Catatan &amp; Status Kerja (WIB)
                                </span>
                                <div className="p-2.5 rounded-lg bg-white dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#3E246F] text-[var(--theme-text-secondary)] dark:text-[#CBD5E1] text-[11px] space-y-1">
                                  <div>{t.remarksWOInstaller || t.remarksAgent || 'Belum ada catatan.'}</div>
                                  <div className="pt-1 border-t border-[var(--theme-border)] dark:border-[#3E246F] flex flex-wrap gap-3 font-mono text-[10.5px]">
                                    <span>Status: <strong>{getTicketWorkStatus(t).status}</strong></span>
                                    <span>Check-in: <strong>{t.checkInAt ? formatJakartaTimeOnly(t.checkInAt) : '-'}</strong></span>
                                    <span>Check-out: <strong>{t.checkOutAt ? formatJakartaTimeOnly(t.checkOutAt) : '-'}</strong></span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PAGINATION FOOTER */}
      <div className="bg-white dark:bg-[#1E1238] rounded-2xl border border-[var(--theme-border)] dark:border-[#3E246F] overflow-hidden shadow-[0_2px_6px_rgba(var(--theme-text-rgb),0.03)]">
        <PaginationBar
          currentPage={currentPage}
          totalPages={rowsPerPage === -1 ? 1 : totalPages}
          totalItems={filteredTickets.length}
          pageSize={rowsPerPage === -1 ? 'ALL' : rowsPerPage}
          pageSizeOptions={[6, 10, 25, 50, 'ALL']}
          onPageChange={onPageChange}
          onPageSizeChange={size => onRowsPerPageChange(size === 'ALL' ? -1 : size)}
          itemLabel="Work Order"
          className="border-t-0"
        />
      </div>
    </div>
  );
};
