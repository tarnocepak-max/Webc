import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  History,
  RefreshCw,
  UserCheck,
  Building2,
  MapPin,
  Clock,
  AlertCircle,
  ExternalLink
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ProgressReportHistoryItem } from '../../types';
import { supabaseDb } from '../../services/supabaseDb';
import { extractProgressReportHistoryClient, scopeTicketsForRoleClient } from '../../services/woLifecycleService';
import { StatusBadge } from '../common/Badge';
import { formatJakartaTimestamp } from '../../services/workSessionService';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { HeaderSearchPopover, HeaderCategoryDropdown } from '../common/InteractiveTableHeader';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';
import { HistoryReportTimeline } from './HistoryReportTimeline';
import {
  buildTimelineEntriesFromTicket,
  mapHistoryItemsToTimelineEntries
} from '../../utils/historyReportTimelineHelpers';

interface HistoryProgressReportViewProps {
  ticketId?: string;
  onSelectTicket?: (ticketId: string) => void;
  compact?: boolean;
}

export const HistoryProgressReportView: React.FC<HistoryProgressReportViewProps> = ({
  ticketId,
  onSelectTicket,
  compact = false
}) => {
  const { tickets, currentUser, contractorsList, areasList, toast } = useApp();

  const [serverItems, setServerItems] = useState<ProgressReportHistoryItem[] | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [woSearch, setWoSearch] = useState('');
  const [installerSearch, setInstallerSearch] = useState('');
  const [remarksSearch, setRemarksSearch] = useState('');
  const [approverSearch, setApproverSearch] = useState('');
  const [reportStatusFilter, setReportStatusFilter] = useState('ALL');
  const [approvalFilter, setApprovalFilter] = useState('ALL');
  const [vendorFilter, setVendorFilter] = useState('ALL');
  const [areaFilter, setAreaFilter] = useState('ALL');
  const [exactDate, setExactDate] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortState, setSortState] = useState<SortState>({ column: 'submittedAt', direction: 'desc' });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(20);
  const [expandedRemarksIds, setExpandedRemarksIds] = useState<Record<string, boolean>>({});

  const toggleRemarksExpand = (rowId: string) => {
    setExpandedRemarksIds(prev => ({ ...prev, [rowId]: !prev[rowId] }));
  };

  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await supabaseDb.fetchProgressReportHistory({
        ticketId: ticketId || undefined
      });
      if (res.success && Array.isArray(res.data)) {
        setServerItems(res.data);
      } else if (res.error) {
        setErrorMsg(res.error.message || 'Gagal memuat History Progress Report');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menghubungi server History Progress Report');
    } finally {
      setIsLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, tickets.length]);

  const targetTicket = useMemo(
    () => (ticketId ? tickets.find(t => t.id === ticketId) || null : null),
    [tickets, ticketId]
  );

  const clientFallbackItems = useMemo(() => {
    const scoped = scopeTicketsForRoleClient(tickets, currentUser);
    const filtered = ticketId ? scoped.filter(t => t.id === ticketId) : scoped;
    return extractProgressReportHistoryClient(filtered);
  }, [tickets, currentUser, ticketId]);

  // Merge authoritative backend list with client fallback so instant updates never lag
  const allItems: ProgressReportHistoryItem[] = useMemo(() => {
    if (serverItems && serverItems.length > 0) {
      const byId = new Map<string, ProgressReportHistoryItem>();
      serverItems.forEach(item => byId.set(item.id, item));
      clientFallbackItems.forEach(item => {
        const existing = byId.get(item.id);
        if (!existing) {
          byId.set(item.id, item);
        } else if (ticketId) {
          byId.set(item.id, {
            ...existing,
            ...item,
            dispatchApprover: item.dispatchApprover || existing.dispatchApprover,
            approvalTimestamp: item.approvalTimestamp || existing.approvalTimestamp,
            approvalNotes: item.approvalNotes || existing.approvalNotes,
            revisionReason: item.revisionReason || existing.revisionReason,
            dispatchApprovalStatus: item.dispatchApprovalStatus || existing.dispatchApprovalStatus
          });
        }
      });
      return Array.from(byId.values()).sort(
        (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
      );
    }
    return clientFallbackItems;
  }, [serverItems, clientFallbackItems, ticketId]);

  const compactTimelineEntries = useMemo(() => {
    if (!compact) return [];
    if (targetTicket) {
      return buildTimelineEntriesFromTicket(targetTicket, serverItems);
    }
    return mapHistoryItemsToTimelineEntries(allItems);
  }, [compact, targetTicket, serverItems, allItems]);

  const filteredItems = useMemo(() => {
    return allItems.filter(item => {
      if (reportStatusFilter !== 'ALL' && item.reportStatus.toUpperCase() !== reportStatusFilter) {
        return false;
      }
      if (approvalFilter !== 'ALL') {
        if (approvalFilter === 'WAITING APPROVAL' && item.approvalStatus !== 'WAITING APPROVAL') return false;
        if (approvalFilter === 'VERIFIED' && item.approvalStatus !== 'VERIFIED' && item.actionType !== 'VERIFIED') return false;
        if (approvalFilter === 'APPROVED' && item.approvalStatus !== 'APPROVED') return false;
        if (approvalFilter === 'REVISION' && item.approvalStatus !== 'REVISION / REJECTED') return false;
      }
      if (vendorFilter !== 'ALL' && item.vendorName.toLowerCase() !== vendorFilter.toLowerCase()) {
        return false;
      }
      if (areaFilter !== 'ALL' && item.area.toLowerCase() !== areaFilter.toLowerCase()) {
        return false;
      }
      if (exactDate && item.appointmentDate !== exactDate) return false;
      if (dateFrom && (!item.appointmentDate || item.appointmentDate < dateFrom)) return false;
      if (dateTo && (!item.appointmentDate || item.appointmentDate > dateTo)) return false;
      if (woSearch.trim()) {
        const q = woSearch.trim().toLowerCase();
        if (!String(item.woNumber || '').toLowerCase().includes(q)) return false;
      }
      if (installerSearch.trim()) {
        const q = installerSearch.trim().toLowerCase();
        const hay = `${item.installerName || ''} ${item.customerName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (remarksSearch.trim()) {
        const q = remarksSearch.trim().toLowerCase();
        const hay = `${item.reasonReport || ''} ${item.remarks || ''} ${item.verificationNotes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (approverSearch.trim()) {
        const q = approverSearch.trim().toLowerCase();
        const hay = `${item.dispatchApprover || ''} ${item.actorUsername || ''} ${item.actorRole || ''} ${item.revisionReason || ''} ${item.approvalNotes || ''} ${item.verificationNotes || ''} ${item.actionType || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allItems,
    reportStatusFilter,
    approvalFilter,
    vendorFilter,
    areaFilter,
    exactDate,
    dateFrom,
    dateTo,
    woSearch,
    installerSearch,
    remarksSearch,
    approverSearch
  ]);

  const handleSort = (colKey: string) => {
    setSortState(prev => {
      const nextDir = getNextSortDirection(prev.column, prev.direction, colKey);
      return { column: nextDir ? colKey : null, direction: nextDir };
    });
    setCurrentPage(1);
  };

  const sortedItems = useMemo(() => {
    return sortDataArray(filteredItems, sortState, (item, col) => {
      switch (col) {
        case 'woVersion':
          return item.woNumber || '';
        case 'appointment':
          return item.appointmentDate || '';
        case 'submittedAt':
          return item.submittedAt || '';
        case 'reportStatus':
          return item.reportStatus || '';
        case 'approvalStatus':
          return item.approvalStatus || '';
        default:
          return (item as any)[col];
      }
    });
  }, [filteredItems, sortState]);

  const handleExportCsv = () => {
    if (filteredItems.length === 0) {
      toast.warning('Tidak ada data History Progress Report untuk diekspor.');
      return;
    }
    const headers = [
      'WO Number',
      'Versi',
      'Action Type',
      'Transisi Status',
      'Appointment Date',
      'Slot Time',
      'Customer',
      'Installer',
      'Vendor',
      'Area',
      'Report Status',
      'Reason Report',
      'Remarks Laporan',
      'Waktu Laporan',
      'Approval Status',
      'Actor Name',
      'Actor Username',
      'Actor Role',
      'Waktu Verifikasi / Approval',
      'Remarks Verifikasi / Approval / Revisi',
      'Status Akhir WO Agent',
      'Dispatch Approval Outcome',
      'Ticket Result'
    ];
    const escapeCsv = (val: unknown) => {
      const str = String(val ?? '').replace(/"/g, '""');
      return `"${str}"`;
    };
    const rows = filteredItems.map(r => [
      r.woNumber,
      `v${r.versionNumber}`,
      r.actionType || (r.approvalStatus === 'VERIFIED' ? 'VERIFIED' : r.approvalStatus === 'APPROVED' ? 'APPROVED' : r.revisionReason ? 'REVISION_REQUESTED' : 'REPORT_SUBMITTED'),
      r.previousStatus && r.newStatus ? `${r.previousStatus} -> ${r.newStatus}` : '-',
      r.appointmentDate,
      r.slotTime || '-',
      r.customerName,
      r.installerName,
      r.vendorName,
      r.area,
      r.reportStatus,
      r.reasonReport,
      r.remarks,
      r.submittedAt ? formatJakartaTimestamp(r.submittedAt) : '-',
      r.approvalStatus,
      r.dispatchApprover || '-',
      r.actorUsername || '-',
      r.actorRole || '-',
      r.approvalTimestamp ? formatJakartaTimestamp(r.approvalTimestamp) : '-',
      r.revisionReason || r.verificationNotes || r.approvalNotes || 'Tidak ada remarks (histori lama)',
      r.finalWoStatus,
      r.dispatchApprovalStatus || '-',
      r.ticketResult || (r.approvalStatus === 'APPROVED' ? 'Closed' : 'Open')
    ]);

    const csv = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map(row => row.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `morajaws-history-progress-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`${filteredItems.length} baris History Progress Report berhasil diekspor ke CSV.`);
  };

  const resetFilters = () => {
    setWoSearch('');
    setInstallerSearch('');
    setRemarksSearch('');
    setApproverSearch('');
    setReportStatusFilter('ALL');
    setApprovalFilter('ALL');
    setVendorFilter('ALL');
    setAreaFilter('ALL');
    setExactDate('');
    setDateFrom('');
    setDateTo('');
    setCurrentPage(1);
  };

  const activeFilterCount =
    (woSearch.trim() ? 1 : 0) +
    (installerSearch.trim() ? 1 : 0) +
    (remarksSearch.trim() ? 1 : 0) +
    (approverSearch.trim() ? 1 : 0) +
    (reportStatusFilter !== 'ALL' ? 1 : 0) +
    (approvalFilter !== 'ALL' ? 1 : 0) +
    (vendorFilter !== 'ALL' ? 1 : 0) +
    (areaFilter !== 'ALL' ? 1 : 0) +
    (exactDate || dateFrom || dateTo ? 1 : 0);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    woSearch,
    installerSearch,
    remarksSearch,
    approverSearch,
    reportStatusFilter,
    approvalFilter,
    vendorFilter,
    areaFilter,
    exactDate,
    dateFrom,
    dateTo
  ]);

  const totalPages = useMemo(() => {
    if (pageSize === 'ALL') return 1;
    return Math.max(1, Math.ceil(sortedItems.length / pageSize));
  }, [sortedItems.length, pageSize]);

  const paginatedItems = useMemo(() => {
    if (pageSize === 'ALL') return sortedItems;
    const start = (currentPage - 1) * pageSize;
    return sortedItems.slice(start, start + pageSize);
  }, [sortedItems, currentPage, pageSize]);

  const historyColumns = useMemo<ResponsiveColumn<ProgressReportHistoryItem>[]>(
    () => [
      {
        key: 'woVersion',
        label: 'WO & Versi',
        sortable: true,
        priority: 'hidden_mobile',
        tdClassName: 'whitespace-nowrap',
        headerControl: !ticketId
          ? {
              kind: 'search',
              value: woSearch,
              onChange: setWoSearch,
              placeholder: 'Cari WO Number...'
            }
          : undefined,
        render: item => (
          <>
            {onSelectTicket ? (
              <button
                type="button"
                onClick={() => onSelectTicket(item.ticketId)}
                className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] hover:underline tabular-nums block cursor-pointer"
              >
                {item.woNumber}
              </button>
            ) : (
              <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white tabular-nums block">
                {item.woNumber}
              </span>
            )}
            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#2E1654] border border-[var(--theme-primary-border)] dark:border-[#5B289B]/40 text-[10px] font-mono font-semibold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
              v{item.versionNumber}
            </span>
          </>
        )
      },
      {
        key: 'appointment',
        label: 'Appointment',
        sortable: true,
        priority: 'primary',
        tdClassName: 'whitespace-nowrap tabular-nums',
        headerControl: !ticketId
          ? {
              kind: 'date',
              exactDate,
              dateFrom,
              dateTo,
              onChangeDates: ({ exactDate: ed, dateFrom: df, dateTo: dt }) => {
                setExactDate(ed);
                setDateFrom(df);
                setDateTo(dt);
              }
            }
          : undefined,
        render: item => (
          <>
            <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white">
              {item.appointmentDate || '-'}
            </div>
            <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">{item.slotTime || '-'}</div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] mt-0.5 max-w-[140px] truncate">
              {item.customerName}
            </div>
          </>
        ),
        renderMobile: item => (
          <span>
            {item.appointmentDate || '-'} · {item.slotTime || '-'}
          </span>
        )
      },
      {
        key: 'installerVendorArea',
        label: 'Installer / Vendor / Area',
        priority: 'primary',
        widthClass: 'min-w-[175px]',
        headerControl: !ticketId
          ? {
              kind: 'custom',
              render: () => (
                <div className="inline-flex flex-wrap items-center gap-1">
                  <HeaderSearchPopover
                    label="Tim"
                    value={installerSearch}
                    onChange={setInstallerSearch}
                    placeholder="Cari teknisi / pelanggan..."
                  />
                  <HeaderCategoryDropdown
                    label="Mitra"
                    value={vendorFilter}
                    defaultValue="ALL"
                    allLabel="Semua Vendor"
                    options={[
                      { value: 'ALL', label: 'Semua Vendor' },
                      ...contractorsList.map(v => ({ value: v, label: v }))
                    ]}
                    onChange={setVendorFilter}
                  />
                  <HeaderCategoryDropdown
                    label="Area"
                    value={areaFilter}
                    defaultValue="ALL"
                    allLabel="Semua Area"
                    options={[
                      { value: 'ALL', label: 'Semua Area' },
                      ...areasList.map(a => ({ value: a, label: a }))
                    ]}
                    onChange={setAreaFilter}
                  />
                </div>
              )
            }
          : undefined,
        render: item => (
          <>
            <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] shrink-0" />
              <span>{item.installerName}</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] flex items-center gap-1 mt-0.5">
              <Building2 className="w-3 h-3 text-[var(--theme-text-muted)] dark:text-[#A493C2] shrink-0" />
              <span>{item.vendorName}</span>
            </div>
            <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A493C2] flex items-center gap-1">
              <MapPin className="w-3 h-3 text-[var(--theme-text-muted)] dark:text-[#A493C2] shrink-0" />
              <span>{item.area}</span>
            </div>
          </>
        ),
        renderMobile: item => (
          <span>
            {item.installerName} ({item.vendorName} · {item.area})
          </span>
        )
      },
      {
        key: 'reportStatus',
        label: 'Report Status',
        sortable: true,
        priority: 'hidden_mobile',
        tdClassName: 'whitespace-nowrap',
        headerControl: !ticketId
          ? {
              kind: 'select',
              value: reportStatusFilter,
              defaultValue: 'ALL',
              allLabel: 'Semua Report Status',
              options: [
                { value: 'ALL', label: 'Semua Report Status' },
                { value: 'PENDING', label: 'PENDING' },
                { value: 'COMPLETE', label: 'COMPLETE' },
                { value: 'RESCHEDULE', label: 'RESCHEDULE' },
                { value: 'CANCEL', label: 'CANCEL' }
              ],
              onChange: setReportStatusFilter
            }
          : undefined,
        render: item => <StatusBadge status={item.reportStatus} variant="report" size="xs" />
      },
      {
        key: 'reasonRemarks',
        label: 'Reason · Remarks',
        priority: 'secondary',
        widthClass: 'min-w-[210px] max-w-[280px]',
        headerControl: !ticketId
          ? {
              kind: 'search',
              value: remarksSearch,
              onChange: setRemarksSearch,
              placeholder: 'Cari reason atau remarks...'
            }
          : undefined,
        render: item => (
          <div className="space-y-0.5">
            {item.reasonReport && (
              <div className="font-semibold text-[var(--theme-text-primary)] dark:text-white">{item.reasonReport}</div>
            )}
            <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A493C2] break-words">
              {item.remarks || '-'}
            </div>
          </div>
        )
      },
      {
        key: 'submittedAt',
        label: 'Waktu Laporan',
        sortable: true,
        priority: 'secondary',
        tdClassName: 'whitespace-nowrap tabular-nums text-[11px] text-[var(--theme-text-secondary)] dark:text-[#C5B3DF]',
        render: item => (
          <div className="flex items-center gap-1">
            <Clock className="w-3 h-3 text-[var(--theme-text-muted)] dark:text-[#A493C2] shrink-0" />
            <span>{item.submittedAt ? formatJakartaTimestamp(item.submittedAt) : '-'}</span>
          </div>
        )
      },
      {
        key: 'approvalStatus',
        label: 'Aksi & Approval',
        sortable: true,
        priority: 'hidden_mobile',
        tdClassName: 'whitespace-nowrap',
        headerControl: !ticketId
          ? {
              kind: 'select',
              value: approvalFilter,
              defaultValue: 'ALL',
              allLabel: 'Semua Approval Status',
              options: [
                { value: 'ALL', label: 'Semua Approval Status' },
                { value: 'WAITING APPROVAL', label: 'WAITING APPROVAL' },
                { value: 'VERIFIED', label: 'VERIFIED' },
                { value: 'APPROVED', label: 'APPROVED' },
                { value: 'REVISION', label: 'REVISION / REJECTED' }
              ],
              onChange: setApprovalFilter
            }
          : undefined,
        render: item => (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge status={item.approvalStatus} variant="approval" size="xs" />
            {item.actionType && (
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-extrabold uppercase tracking-wide border ${
                  item.actionType === 'VERIFIED'
                    ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-700/60'
                    : item.actionType === 'REVISION_REQUESTED'
                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700/60'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700/60'
                }`}
              >
                {item.actionType}
              </span>
            )}
            {item.previousStatus && item.newStatus && (
              <span className="font-mono text-[9.5px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                {item.previousStatus} → {item.newStatus}
              </span>
            )}
          </div>
        )
      },
      {
        key: 'approverNotes',
        label: 'Actor & Mandatory Remarks',
        priority: 'secondary',
        widthClass: 'min-w-[220px] max-w-[340px]',
        headerControl: !ticketId
          ? {
              kind: 'search',
              value: approverSearch,
              onChange: setApproverSearch,
              placeholder: 'Cari actor / remarks...'
            }
          : undefined,
        render: item => {
          const dispatchRemark = (item.revisionReason || item.verificationNotes || item.approvalNotes || '').trim();
          const hasDecided =
            Boolean(item.dispatchApprover) ||
            item.approvalStatus === 'VERIFIED' ||
            item.approvalStatus === 'APPROVED' ||
            item.approvalStatus === 'REVISION / REJECTED';
          const isLong = dispatchRemark.length > 140;
          const isExpanded = Boolean(expandedRemarksIds[item.id]);
          const shownRemark =
            isLong && !isExpanded ? `${dispatchRemark.slice(0, 140)}...` : dispatchRemark;

          if (!hasDecided) {
            return (
              <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                Menunggu review Dispatch
              </span>
            );
          }

          return (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">
                  {item.dispatchApprover || 'Dispatch'}
                </span>
                {item.actorUsername && (
                  <span className="font-mono text-[10px] text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                    @{item.actorUsername}
                  </span>
                )}
                {item.actorRole && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#2E1654] text-[9.5px] font-bold uppercase text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                    {item.actorRole}
                  </span>
                )}
              </div>
              {item.approvalTimestamp && (
                <div className="text-[10px] font-mono tabular-nums text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                  {formatJakartaTimestamp(item.approvalTimestamp)}
                </div>
              )}
              {dispatchRemark ? (
                <div
                  className={`text-[11px] rounded-lg px-2 py-1.5 mt-1 border whitespace-pre-wrap break-words ${
                    item.revisionReason
                      ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/50 text-rose-800 dark:text-rose-200'
                      : item.actionType === 'VERIFIED' || item.approvalStatus === 'VERIFIED'
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/50 text-sky-900 dark:text-sky-200'
                      : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  <div>{shownRemark}</div>
                  {isLong && (
                    <button
                      type="button"
                      onClick={() => toggleRemarksExpand(item.id)}
                      className="mt-1 text-[10px] font-bold underline cursor-pointer"
                    >
                      {isExpanded ? 'Tutup' : 'Lihat selengkapnya'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-[11px] italic text-[var(--theme-text-muted)] dark:text-[#A493C2]">
                  Tidak ada remarks (histori lama)
                </div>
              )}
            </div>
          );
        }
      },
      {
        key: 'finalWoStatus',
        label: 'Status Akhir WO',
        priority: 'hidden_mobile',
        tdClassName: 'whitespace-nowrap',
        render: item => (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge status={item.finalWoStatus} variant="wo_agent" size="xs" />
            {(item.ticketResult === 'Closed' || item.approvalStatus === 'APPROVED') && (
              <span className="px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#241145] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] border border-[var(--theme-primary-border)] dark:border-[#5B289B]/40 text-[9.5px] font-bold uppercase tracking-wide">
                {item.dispatchApprovalStatus || 'Ticket: Closed'}
              </span>
            )}
          </div>
        )
      }
    ],
    [
      onSelectTicket,
      ticketId,
      woSearch,
      exactDate,
      dateFrom,
      dateTo,
      installerSearch,
      vendorFilter,
      areaFilter,
      contractorsList,
      areasList,
      reportStatusFilter,
      remarksSearch,
      approvalFilter,
      approverSearch,
      expandedRemarksIds
    ]
  );

  return (
    <div className="space-y-4">
      {!compact && (
        <div className="rounded-2xl bg-gradient-to-br from-[var(--theme-primary-softer)] via-[var(--theme-surface-soft)] to-[var(--theme-secondary-soft)] dark:from-[#160D29] dark:via-[#27104A] dark:to-[#1A0D36] text-[var(--theme-text-primary)] dark:text-white p-4 sm:p-5 border border-[var(--theme-border)] dark:border-[#4B2680]/60 shadow-sm dark:shadow-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[var(--theme-primary-soft)] dark:bg-[#6b103b] text-[var(--theme-primary-deep)] dark:text-white border border-[var(--theme-primary-border)] dark:border-[#9E245E]">
              <History className="w-3.5 h-3.5" />
              <span>Append-Only Audit Trail</span>
            </div>
            <h2 className="text-base sm:text-lg font-display font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
              History Progress Report & Dispatch Approval
            </h2>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#E8DDFF]/85">
              Menyimpan seluruh versi laporan teknisi (PENDING, COMPLETE, RESCHEDULE, CANCEL), alasan revisi, dan jejak approval Dispatch secara permanen.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadHistory}
              disabled={isLoading}
              className="btn-3d-lilac inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-[#FFF7ED] dark:bg-amber-950/40 border border-[#FDBA74] dark:border-amber-700/60 px-3.5 py-2.5 text-xs text-[#C2410C] dark:text-amber-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Backend history query fallback aktif: {errorMsg}</span>
        </div>
      )}

      {compact ? (
        <HistoryReportTimeline
          entries={compactTimelineEntries}
          contextKey={ticketId || 'wo-detail-history'}
        />
      ) : (
        <ResponsiveDataTable
          data={paginatedItems}
          columns={historyColumns}
          getRowKey={item => item.id}
          sortKey={sortState.column}
          sortDirection={sortState.direction}
          onSort={handleSort}
          activeFilterCount={activeFilterCount}
          onResetFilters={activeFilterCount > 0 ? resetFilters : undefined}
          emptyState={{
            icon: <FileSpreadsheet className="w-6 h-6" />,
            title: 'Belum ada riwayat Progress Report yang cocok',
            description:
              'Riwayat akan otomatis tercatat setiap kali teknisi mengirim Report Status Pembaruan dan saat Dispatch menyetujui atau meminta revisi.'
          }}
          mobileTitle={item => (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                {item.woNumber}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#2E1654] text-[10px] font-mono text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">
                v{item.versionNumber}
              </span>
            </div>
          )}
          mobileSubtitle={item => item.customerName || '-'}
          mobileStatus={item => (
            <>
              <StatusBadge status={item.reportStatus} variant="report" size="xs" />
              <StatusBadge status={item.approvalStatus} variant="approval" size="xs" />
              <StatusBadge status={item.finalWoStatus} variant="wo_agent" size="xs" />
              {(item.ticketResult === 'Closed' || item.approvalStatus === 'APPROVED') && (
                <span className="px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#241145] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE] border border-[var(--theme-primary-border)] dark:border-transparent text-[9.5px] font-bold uppercase">
                  Closed
                </span>
              )}
            </>
          )}
          getRowActions={
            onSelectTicket
              ? item => [
                  {
                    id: 'open-wo',
                    label: 'Buka Work Order',
                    icon: <ExternalLink className="w-4 h-4" />,
                    onClick: () => onSelectTicket(item.ticketId)
                  }
                ]
              : undefined
          }
          pagination={
            filteredItems.length > 0
              ? {
                  currentPage,
                  totalPages,
                  totalItems: filteredItems.length,
                  pageSize,
                  pageSizeOptions: [10, 20, 50, 100, 'ALL'],
                  onPageChange: setCurrentPage,
                  onPageSizeChange: val => {
                    setPageSize(val);
                    setCurrentPage(1);
                  },
                  itemLabel: 'riwayat laporan'
                }
              : undefined
          }
        />
      )}
    </div>
  );
};
