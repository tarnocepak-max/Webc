import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CalendarRange,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  History,
  Info,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  UserCheck,
  UserX,
  Users,
  Wifi,
  WifiOff
} from 'lucide-react';
import {
  fetchAttendanceSelfieObjectUrl,
  fetchInstallerAttendanceHistory,
  fetchInstallerAttendanceMonitoring
} from '../../services/staffAttendanceService.ts';
import { buildGoogleMapsCoordinateUrl, isValidCoordinatePair } from '../../services/mapsService.ts';
import type {
  InstallerAttendanceHistoryResponse,
  InstallerAttendanceMonitoringResponse,
  InstallerAttendanceRecordItem
} from '../../types/attendance.ts';
import { ResponsiveDataTable, type ResponsiveColumn } from '../common/ResponsiveDataTable';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { GeoLocationMiniMap } from '../maps/GeoLocationMiniMap';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';

interface InstallerAttendanceTabProps {
  todayWIB: string;
  isLeader: boolean;
  isSuperAdmin: boolean;
  leaderContractorName: string;
  leaderAreaName: string;
  externalSyncNonce?: number;
}

function addDaysWib(dateWib: string, deltaDays: number): string {
  const match = String(dateWib || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateWib;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatWibDateLabel(dateWib?: string | null): string {
  if (!dateWib) return '-';
  const match = String(dateWib).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return String(dateWib);
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0));
  return dt
    .toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
    .replace(/\./g, '');
}

function formatWibTimeOnly(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    d
      .toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      })
      .replace(/\./g, ':') + ' WIB'
  );
}

const ProtectedAdminSelfiePreview: React.FC<{
  selfiePath?: string | null;
  alt: string;
}> = ({ selfiePath, alt }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!selfiePath) {
      setObjectUrl(null);
      return;
    }
    const controller = new AbortController();
    let createdUrl: string | null = null;
    setLoading(true);
    fetchAttendanceSelfieObjectUrl(selfiePath, controller.signal)
      .then(url => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setObjectUrl(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setObjectUrl(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [selfiePath]);

  if (!selfiePath) return null;
  if (loading) {
    return (
      <div className="w-20 h-20 rounded-xl bg-[#180E30] flex items-center justify-center shrink-0">
        <div className="w-4 h-4 border-2 border-violet-400/30 border-t-violet-300 rounded-full animate-spin" />
      </div>
    );
  }
  if (!objectUrl) return null;
  return (
    <img
      src={objectUrl}
      alt={alt}
      className="w-20 h-20 rounded-xl object-cover border border-white/15 shrink-0"
    />
  );
};

export const InstallerAttendanceTab: React.FC<InstallerAttendanceTabProps> = ({
  todayWIB,
  isLeader,
  isSuperAdmin,
  leaderContractorName,
  leaderAreaName,
  externalSyncNonce = 0
}) => {
  // Filters
  const [dateFrom, setDateFrom] = useState<string>(() => todayWIB);
  const [dateTo, setDateTo] = useState<string>(() => todayWIB);
  const [installerIdFilter, setInstallerIdFilter] = useState<string>('ALL');
  const [contractorFilter, setContractorFilter] = useState<string>('ALL');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  // Data state
  const [data, setData] = useState<InstallerAttendanceMonitoringResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Table sorting & pagination
  const [sortState, setSortState] = useState<SortState>({ column: null, direction: null });
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);

  // Read-only History Modal state
  const [historyTarget, setHistoryTarget] = useState<{
    userId: string;
    name: string;
    username: string;
    contractor: string;
    area: string;
  } | null>(null);
  const [historyFrom, setHistoryFrom] = useState<string>(() => addDaysWib(todayWIB, -6));
  const [historyTo, setHistoryTo] = useState<string>(() => todayWIB);
  const [historyData, setHistoryData] = useState<InstallerAttendanceHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [selectedHistoryRow, setSelectedHistoryRow] = useState<InstallerAttendanceRecordItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadMonitoring = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (opts?.silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setLoadError(null);
      try {
        const res = await fetchInstallerAttendanceMonitoring({
          dateFrom,
          dateTo,
          installerId: installerIdFilter,
          contractor: isLeader ? undefined : contractorFilter,
          area: areaFilter,
          status: statusFilter,
          search: debouncedSearch
        });
        setData(res);
      } catch (err: any) {
        setLoadError(err?.message || 'Gagal memuat data absensi Installer.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [dateFrom, dateTo, installerIdFilter, isLeader, contractorFilter, areaFilter, statusFilter, debouncedSearch]
  );

  useEffect(() => {
    void loadMonitoring();
  }, [loadMonitoring, externalSyncNonce]);

  const loadInstallerHistory = useCallback(
    async (userId: string, fromDate: string, toDate: string) => {
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const res = await fetchInstallerAttendanceHistory(userId, {
          dateFrom: fromDate,
          dateTo: toDate
        });
        setHistoryData(res);
        const firstGpsRow =
          res.records.find(r => isValidCoordinatePair(r.latitude, r.longitude)) ||
          res.records[0] ||
          null;
        setSelectedHistoryRow(firstGpsRow);
      } catch (err: any) {
        setHistoryError(err?.message || 'Gagal memuat riwayat absensi Installer.');
        setHistoryData(null);
      } finally {
        setHistoryLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!historyTarget) return;
    void loadInstallerHistory(historyTarget.userId, historyFrom, historyTo);
  }, [historyTarget, historyFrom, historyTo, loadInstallerHistory]);

  const openHistoryModal = (row: InstallerAttendanceRecordItem) => {
    setHistoryTarget({
      userId: row.userId,
      name: row.name,
      username: row.username,
      contractor: row.contractor,
      area: row.area
    });
    const defaultFrom = dateFrom < addDaysWib(todayWIB, -6) ? dateFrom : addDaysWib(todayWIB, -6);
    setHistoryFrom(defaultFrom);
    setHistoryTo(todayWIB);
    setSelectedHistoryRow(null);
  };

  const handleResetFilters = () => {
    setDateFrom(todayWIB);
    setDateTo(todayWIB);
    setInstallerIdFilter('ALL');
    setContractorFilter('ALL');
    setAreaFilter('ALL');
    setStatusFilter('ALL');
    setSearchInput('');
    setDebouncedSearch('');
    setCurrentPage(1);
  };

  const handleSingleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setDateFrom(nextDate);
    setDateTo(nextDate);
    setCurrentPage(1);
  };

  const records = useMemo(() => data?.records || [], [data]);
  const summary = data?.summary || {
    totalInstaller: 0,
    totalRecords: 0,
    hadir: 0,
    belumCheckIn: 0,
    selesai: 0,
    izinSakit: null,
    checkInRatePercent: 0
  };
  const capabilities = data?.capabilities;
  const scopedRoster = data?.scopedRoster || [];
  const contractorOptions = data?.filterOptions?.contractors || [];
  const areaOptions = data?.filterOptions?.areas || [];

  const sortedRecords = useMemo(() => {
    return sortDataArray(records, sortState, (item: InstallerAttendanceRecordItem, col: string) => {
      if (col === 'name') return item.name;
      if (col === 'scope') return `${item.contractor} ${item.area}`.trim();
      if (col === 'attendanceDate') return item.attendanceDate;
      if (col === 'checkInAt') return item.checkInAt || '';
      if (col === 'attendanceStatus') return item.hasCheckedIn ? 1 : 0;
      return (item as any)[col];
    });
  }, [records, sortState]);

  useEffect(() => {
    setCurrentPage(1);
  }, [dateFrom, dateTo, installerIdFilter, contractorFilter, areaFilter, statusFilter, debouncedSearch]);

  const effectivePageSize = pageSize === -1 ? Math.max(1, sortedRecords.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(sortedRecords.length / effectivePageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedRecords = useMemo(() => {
    if (pageSize === -1) return sortedRecords;
    const start = (safeCurrentPage - 1) * pageSize;
    return sortedRecords.slice(start, start + pageSize);
  }, [sortedRecords, safeCurrentPage, pageSize]);

  const handleSort = (colKey: string) => {
    setSortState(prev => {
      const nextDir = getNextSortDirection(prev.column, prev.direction, colKey);
      return { column: nextDir ? colKey : null, direction: nextDir };
    });
  };

  const isMultiDay = dateFrom !== dateTo;

  const columns: ResponsiveColumn<InstallerAttendanceRecordItem>[] = [
    {
      key: 'name',
      label: 'Installer',
      priority: 'primary',
      sortable: true,
      render: r => (
        <button
          type="button"
          onClick={() => openHistoryModal(r)}
          className="text-left group/inst flex items-center gap-2.5 min-w-0 cursor-pointer"
        >
          <div
            className={`w-9 h-9 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 border transition-colors ${
              r.hasCheckedIn
                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-700 dark:text-emerald-300'
                : 'bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] border-[var(--theme-primary-border)] dark:border-[#5B35B1]/50 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
            }`}
          >
            {r.name
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map(p => p[0]?.toUpperCase() || '')
              .join('') || 'IN'}
          </div>
          <div className="min-w-0">
            <div className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white group-hover/inst:text-[var(--theme-primary)] dark:group-hover/inst:text-[#D8B4FE] transition-colors truncate">
              {r.name}
            </div>
            <div className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#A79BC0] truncate">
              @{r.username} • ID: {r.userCode}
            </div>
          </div>
        </button>
      )
    },
    {
      key: 'scope',
      label: 'Vendor & Area',
      priority: 'secondary',
      sortable: true,
      render: r => (
        <div className="min-w-0">
          <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
            {r.contractor || '-'}
          </div>
          <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF] truncate">
            {r.area || '-'}
          </div>
        </div>
      )
    },
    {
      key: 'attendanceDate',
      label: 'Tanggal',
      priority: 'secondary',
      sortable: true,
      render: r => (
        <span className="text-xs font-mono font-semibold tabular-nums text-[var(--theme-text-primary)] dark:text-[#F5EEFF] whitespace-nowrap">
          {formatWibDateLabel(r.attendanceDate)}
        </span>
      )
    },
    {
      key: 'checkInAt',
      label: 'Check-in / Check-out',
      priority: 'primary',
      sortable: true,
      render: r => (
        <div className="space-y-0.5 text-[11px] tabular-nums">
          <div className="flex items-center gap-1.5 font-mono font-bold text-[var(--theme-text-primary)] dark:text-white">
            <Clock className="w-3 h-3 text-emerald-500 shrink-0" />
            <span>In: {formatWibTimeOnly(r.checkInAt)}</span>
          </div>
          <div className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-[#9D8EC0]">
            Out: - <span className="opacity-75">(Belum terintegrasi)</span>
          </div>
        </div>
      )
    },
    {
      key: 'attendanceStatus',
      label: 'Status Kehadiran',
      priority: 'primary',
      sortable: true,
      render: r => (
        <div className="flex flex-col items-start gap-1">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-extrabold tracking-wide whitespace-nowrap ${
              r.hasCheckedIn
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/50'
                : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/50'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                r.hasCheckedIn ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {r.attendanceStatus}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--theme-text-muted)] dark:text-[#B9A5D8]">
            {r.isOnline ? (
              <Wifi className="w-3 h-3 text-sky-600 dark:text-sky-400" />
            ) : (
              <WifiOff className="w-3 h-3 opacity-60" />
            )}
            <span>{r.onlineStatus}</span>
          </span>
        </div>
      )
    },
    {
      key: 'location',
      label: 'Durasi & Lokasi Check-in',
      priority: 'hidden_mobile',
      render: r => {
        const hasGps = isValidCoordinatePair(r.latitude, r.longitude);
        const mapsUrl = hasGps ? buildGoogleMapsCoordinateUrl(r.latitude!, r.longitude!) : null;
        return (
          <div className="space-y-1 text-[11px]">
            <div className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
              Durasi: <span className="font-mono">-</span>
            </div>
            {hasGps && mapsUrl ? (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] hover:underline"
              >
                <MapPin className="w-3 h-3 shrink-0" />
                <span>
                  {r.latitude!.toFixed(5)}, {r.longitude!.toFixed(5)}
                </span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            ) : (
              <span className="text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#8E7FB0]">
                Lokasi GPS belum tersedia
              </span>
            )}
          </div>
        );
      }
    },
    {
      key: 'notes',
      label: 'Keterangan',
      priority: 'hidden_mobile',
      render: r => (
        <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-snug">
          {r.notes || '-'}
        </span>
      )
    }
  ];

  return (
    <div className="space-y-4">
      {/* Honest Integration & Schema Transparency Banner */}
      <div className="p-3.5 rounded-2xl bg-[var(--theme-primary-softer)] dark:bg-[#1D1038]/90 border border-[var(--theme-primary-border)] dark:border-[#6A35C7]/45 flex items-start gap-2.5 text-xs">
        <Info className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#A380FE] shrink-0 mt-0.5" />
        <div className="space-y-0.5 text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] leading-relaxed">
          <div className="font-bold text-[var(--theme-primary-deep)] dark:text-[#E8DDFF]">
            Monitoring Absensi Berbasis Data Aktual ({formatWibDateLabel(dateFrom)}
            {isMultiDay ? ` – ${formatWibDateLabel(dateTo)}` : ''})
          </div>
          <p className="text-[11px]">
            {capabilities?.integrationNote ||
              'Data check-in harian dan koordinat GPS bersumber langsung dari tabel staff_attendance (WIB). Check-out harian, durasi kerja shift, aturan Terlambat, serta pengajuan Izin/Sakit/Alpha belum terintegrasi di database sehingga ditampilkan apa adanya tanpa estimasi.'}
          </p>
        </div>
      </div>

      {loadError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadMonitoring()}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold text-[11px] cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Summary Cards strictly reflecting active filtered query */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Total Installer
          </span>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-extrabold tabular-nums text-[var(--theme-text-primary)] dark:text-white">
              {summary.totalInstaller}
            </span>
            <Users className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
          </div>
          {isMultiDay && (
            <div className="mt-1 text-[10px] font-mono tabular-nums text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
              {summary.totalRecords} baris hari-teknisi
            </div>
          )}
        </div>

        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Hadir
          </span>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
              {summary.hadir}
            </span>
            <UserCheck className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-1 text-[10px] font-mono tabular-nums text-emerald-700/80 dark:text-emerald-300/80">
            Tingkat hadir: {summary.checkInRatePercent}%
          </div>
        </div>

        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Belum Check-in
          </span>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
              {summary.belumCheckIn}
            </span>
            <UserX className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-1 text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
            Tanpa catatan check-in
          </div>
        </div>

        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Selesai
          </span>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-extrabold tabular-nums text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
              {summary.selesai}
            </span>
            <CheckCircle2 className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#A380FE] opacity-80" />
          </div>
          <div className="mt-1 text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
            Check-out belum terintegrasi
          </div>
        </div>

        <div className="card-3d-lavender rounded-2xl p-4 col-span-2 md:col-span-1">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Izin / Sakit
          </span>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-xl font-extrabold tabular-nums text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
              N/A
            </span>
            <Lock className="w-3.5 h-3.5 text-[var(--theme-text-muted)] opacity-70" />
          </div>
          <div className="mt-1 text-[10px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
            Modul izin/sakit belum tersedia
          </div>
        </div>
      </div>

      {/* Filter Toolbar & Data Table */}
      <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-4">
        {/* Quick Date Presets & Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-[var(--theme-border)]/70 dark:border-[#35105E]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mr-1 inline-flex items-center gap-1">
              <CalendarRange className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
              Periode:
            </span>
            {[
              { label: 'Hari Ini', from: todayWIB, to: todayWIB },
              { label: '7 Hari', from: addDaysWib(todayWIB, -6), to: todayWIB },
              { label: '30 Hari', from: addDaysWib(todayWIB, -29), to: todayWIB }
            ].map(preset => {
              const active = dateFrom === preset.from && dateTo === preset.to;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setDateFrom(preset.from);
                    setDateTo(preset.to);
                  }}
                  className={`px-3 py-1.5 min-h-[34px] rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                    active
                      ? 'btn-3d-primary text-white'
                      : 'bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:border-[var(--theme-primary)]/50'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="btn-3d-ceramic px-3 py-1.5 min-h-[36px] rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filter</span>
            </button>
            <button
              type="button"
              onClick={() => void loadMonitoring({ silent: true })}
              disabled={isRefreshing || isLoading}
              className="btn-3d-lilac px-3 py-1.5 min-h-[36px] rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>

        {/* Simultaneous Filters Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          {/* Search by Name / Username */}
          <div className="lg:col-span-3 relative">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1">
              Cari Nama / Username
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--theme-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder="Nama atau @username..."
                className="tactile-debossed-input w-full pl-9 pr-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs text-[var(--theme-text-primary)] dark:text-white"
              />
            </div>
          </div>

          {/* Single Date / Range Start */}
          <div className="lg:col-span-2">
            <label
              htmlFor="inst-att-date-from"
              className="block text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1"
            >
              Tanggal / Dari
            </label>
            <input
              id="inst-att-date-from"
              type="date"
              value={dateFrom}
              max={dateTo}
              onChange={e => {
                const v = e.target.value;
                if (!v) return;
                if (!isMultiDay) {
                  handleSingleDateChange(v);
                } else {
                  setDateFrom(v > dateTo ? dateTo : v);
                }
              }}
              className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-mono text-[var(--theme-text-primary)] dark:text-white"
            />
          </div>

          {/* Range End */}
          <div className="lg:col-span-2">
            <label
              htmlFor="inst-att-date-to"
              className="block text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1"
            >
              Sampai Tanggal
            </label>
            <input
              id="inst-att-date-to"
              type="date"
              value={dateTo}
              min={dateFrom}
              max={todayWIB}
              onChange={e => {
                const v = e.target.value;
                if (!v) return;
                setDateTo(v < dateFrom ? dateFrom : v);
              }}
              className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-mono text-[var(--theme-text-primary)] dark:text-white"
            />
          </div>

          {/* Filter Installer */}
          <div className="lg:col-span-2">
            <label
              htmlFor="inst-att-installer"
              className="block text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1"
            >
              Installer
            </label>
            <select
              id="inst-att-installer"
              value={installerIdFilter}
              onChange={e => setInstallerIdFilter(e.target.value)}
              className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white"
            >
              <option value="ALL">Semua Installer ({scopedRoster.length})</option>
              {scopedRoster.map(r => (
                <option key={r.userId} value={r.userId}>
                  {r.name} (@{r.username})
                </option>
              ))}
            </select>
          </div>

          {/* Filter Status */}
          <div className="lg:col-span-3">
            <label
              htmlFor="inst-att-status"
              className="block text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1"
            >
              Status Kehadiran
            </label>
            <select
              id="inst-att-status"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white"
            >
              <option value="ALL">Semua Status Aktual</option>
              <option value="HADIR">Hadir (Sudah Check-in)</option>
              <option value="BELUM CHECK-IN">Belum Check-in</option>
            </select>
          </div>

          {/* Vendor / Contractor Filter (Locked for Leader, Dynamic Dropdown for Superadmin) */}
          <div className="lg:col-span-6">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1">
              Vendor / Contractor
            </label>
            {isLeader ? (
              <div className="min-h-[40px] px-3 py-2 rounded-xl bg-white/60 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A380FE] shrink-0" />
                  <span className="truncate">{leaderContractorName || 'Vendor belum ditetapkan'}</span>
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-violet-500/15 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0">
                  Scope Terkunci
                </span>
              </div>
            ) : (
              <select
                aria-label="Filter Vendor / Contractor"
                value={contractorFilter}
                onChange={e => setContractorFilter(e.target.value)}
                className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white"
              >
                <option value="ALL">Semua Vendor / Contractor</option>
                {contractorOptions.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Area Filter */}
          <div className="lg:col-span-6">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1">
              Area Operasional
            </label>
            {isLeader && areaOptions.length <= 1 ? (
              <div className="min-h-[40px] px-3 py-2 rounded-xl bg-white/60 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] text-xs font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <MapPin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">{leaderAreaName || areaOptions[0] || 'Semua Area Vendor'}</span>
                </span>
                {leaderAreaName && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                    Area Scope
                  </span>
                )}
              </div>
            ) : (
              <select
                aria-label="Filter Area"
                value={areaFilter}
                onChange={e => setAreaFilter(e.target.value)}
                className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white"
              >
                <option value="ALL">Semua Area ({areaOptions.length})</option>
                {areaOptions.map(a => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <ResponsiveDataTable<InstallerAttendanceRecordItem>
          data={paginatedRecords}
          getRowKey={r => r.id}
          sortKey={sortState.column}
          sortDirection={sortState.direction}
          onSort={handleSort}
          isLoading={isLoading && records.length === 0}
          emptyState={{
            icon: <Calendar className="w-8 h-8 text-[var(--theme-text-muted)]" />,
            title: 'Tidak ada catatan absensi Installer ditemukan',
            description:
              'Sesuaikan filter tanggal, status kehadiran, atau kata kunci pencarian. Hanya Installer dalam cakupan hak akses Anda yang ditampilkan.'
          }}
          pagination={{
            currentPage: safeCurrentPage,
            totalPages,
            totalItems: sortedRecords.length,
            pageSize: pageSize === -1 ? 'ALL' : pageSize,
            onPageChange: setCurrentPage,
            onPageSizeChange: next => {
              setPageSize(next === 'ALL' ? -1 : next);
              setCurrentPage(1);
            },
            pageSizeOptions: [10, 15, 25, 50, 'ALL'],
            itemLabel: 'catatan absensi'
          }}
          mobileTitle={r => r.name}
          mobileSubtitle={r =>
            `@${r.username} • ${formatWibDateLabel(r.attendanceDate)} • ${r.attendanceStatus}`
          }
          columns={columns}
          getRowActions={r => [
            {
              id: 'view_attendance_history',
              label: 'Lihat Riwayat Absensi',
              icon: <History className="w-3.5 h-3.5" />,
              onClick: () => openHistoryModal(r)
            }
          ]}
        />
      </div>

      {/* READ-ONLY DETAIL RIWAYAT ABSENSI MODAL */}
      <ResponsiveModal
        isOpen={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Riwayat Absensi • ${historyTarget?.name || ''}`}
        subtitle={
          historyTarget
            ? `@${historyTarget.username} • ${historyTarget.contractor || '-'} (${historyTarget.area || '-'})`
            : undefined
        }
        size="xl"
        footer={
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full">
            <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Mode Pemantauan Read-Only — catatan absensi tidak dapat diubah atau dimanipulasi.</span>
            </span>
            <button
              type="button"
              onClick={() => setHistoryTarget(null)}
              className="btn-3d-primary w-full sm:w-auto px-5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
            >
              Tutup
            </button>
          </div>
        }
      >
        {historyTarget && (
          <div className="space-y-4 text-xs">
            {/* History Date Range Controls */}
            <div className="mj-tactile-well p-3 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] flex flex-col lg:flex-row lg:items-end justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: '7 Hari Terakhir', days: 6 },
                  { label: '14 Hari', days: 13 },
                  { label: '30 Hari', days: 29 }
                ].map(p => {
                  const targetFrom = addDaysWib(todayWIB, -p.days);
                  const active = historyFrom === targetFrom && historyTo === todayWIB;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setHistoryFrom(targetFrom);
                        setHistoryTo(todayWIB);
                      }}
                      className={`px-3 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold cursor-pointer ${
                        active
                          ? 'bg-[#58149C] text-white'
                          : 'bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1">
                    Dari Tanggal
                  </label>
                  <input
                    type="date"
                    value={historyFrom}
                    max={historyTo}
                    onChange={e => {
                      if (e.target.value) setHistoryFrom(e.target.value > historyTo ? historyTo : e.target.value);
                    }}
                    className="tactile-debossed-input w-full px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[var(--theme-text-muted)] dark:text-[#C5B3DF] mb-1">
                    Sampai Tanggal
                  </label>
                  <input
                    type="date"
                    value={historyTo}
                    min={historyFrom}
                    max={todayWIB}
                    onChange={e => {
                      if (e.target.value) setHistoryTo(e.target.value < historyFrom ? historyFrom : e.target.value);
                    }}
                    className="tactile-debossed-input w-full px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white font-mono text-[11px]"
                  />
                </div>
              </div>
            </div>

            {historyError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{historyError}</span>
              </div>
            )}

            {/* Installer Summary Strip */}
            {historyData && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                  <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
                    Rentang Hari
                  </div>
                  <div className="font-display text-lg font-extrabold tabular-nums text-[var(--theme-text-primary)] dark:text-white">
                    {historyData.summary.totalDays} hari
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                  <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                    Hadir (Check-in)
                  </div>
                  <div className="font-display text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {historyData.summary.hadirDays}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25">
                  <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                    Belum Check-in
                  </div>
                  <div className="font-display text-lg font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                    {historyData.summary.belumCheckInDays}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                  <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
                    Check-out / Selesai
                  </div>
                  <div className="font-display text-sm font-bold text-[var(--theme-text-muted)] dark:text-[#A79BC0] mt-1">
                    Belum terintegrasi
                  </div>
                </div>
              </div>
            )}

            {/* Selected Day GPS & Selfie Panel */}
            {selectedHistoryRow && isValidCoordinatePair(selectedHistoryRow.latitude, selectedHistoryRow.longitude) && (
              <div className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#140B29] border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#A380FE]" />
                    Lokasi Check-in • {formatWibDateLabel(selectedHistoryRow.attendanceDate)} (
                    {formatWibTimeOnly(selectedHistoryRow.checkInAt)})
                  </span>
                  {selectedHistoryRow.gpsAccuracy !== null && (
                    <span className="text-[10.5px] font-mono text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
                      Akurasi ±{selectedHistoryRow.gpsAccuracy} m
                    </span>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row gap-3 items-start">
                  <div className="flex-1 w-full">
                    <GeoLocationMiniMap
                      latitude={selectedHistoryRow.latitude}
                      longitude={selectedHistoryRow.longitude}
                      accuracyMeters={selectedHistoryRow.gpsAccuracy}
                      label={`Check-in ${selectedHistoryRow.name}`}
                      heightClass="h-36"
                      compact
                    />
                  </div>
                  {isSuperAdmin &&
                    historyData?.capabilities?.selfieViewSupported &&
                    selectedHistoryRow.selfiePath && (
                      <ProtectedAdminSelfiePreview
                        selfiePath={selectedHistoryRow.selfiePath}
                        alt={`Selfie ${selectedHistoryRow.name}`}
                      />
                    )}
                </div>
              </div>
            )}

            {/* Chronological History List */}
            {historyLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-[var(--theme-text-muted)] dark:text-[#B9A5D8]">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Memuat riwayat absensi...</span>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] divide-y divide-[var(--theme-border)]/60 dark:divide-[#35105E]">
                {(historyData?.records || []).map(rec => {
                  const hasGps = isValidCoordinatePair(rec.latitude, rec.longitude);
                  const isSelected = selectedHistoryRow?.id === rec.id;
                  return (
                    <div
                      key={rec.id}
                      onClick={() => {
                        if (hasGps) setSelectedHistoryRow(rec);
                      }}
                      className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                        hasGps ? 'cursor-pointer hover:bg-violet-500/5 dark:hover:bg-[#5B289B]/20' : ''
                      } ${isSelected ? 'bg-[var(--theme-primary)]/10 dark:bg-[#5B289B]/30' : ''}`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white">
                            {formatWibDateLabel(rec.attendanceDate)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              rec.hasCheckedIn
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {rec.attendanceStatus}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#B9A5D8]">
                          {rec.notes}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
                        <span className="text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">
                          In: {formatWibTimeOnly(rec.checkInAt)}
                        </span>
                        <span className="text-[var(--theme-text-muted)] dark:text-[#9D8EC0]">
                          Out: -
                        </span>
                        {hasGps && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setSelectedHistoryRow(rec);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#3A1772] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-sans font-bold text-[10.5px] cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Peta GPS</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {(historyData?.records || []).length === 0 && !historyLoading && (
                  <div className="p-6 text-center text-[var(--theme-text-muted)]">
                    Tidak ada riwayat absensi pada rentang tanggal ini.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </ResponsiveModal>
    </div>
  );
};
