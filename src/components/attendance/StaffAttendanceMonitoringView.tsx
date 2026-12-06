import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  MapPin,
  RefreshCw,
  Search,
  UserCheck,
  UserX,
  Users,
  Wifi,
  WifiOff
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type {
  StaffAttendanceAdminResponse,
  StaffMonitoringEntry,
  StaffMonitoringSummary
} from '../../types/attendance.ts';
import {
  fetchAdminStaffAttendance,
  fetchAttendanceSelfieObjectUrl
} from '../../services/staffAttendanceService.ts';
import { buildGoogleMapsCoordinateUrl, isValidCoordinatePair } from '../../services/mapsService.ts';
import { ResponsiveDataTable, type ResponsiveColumn } from '../common/ResponsiveDataTable';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { RoleBadge } from '../common/Badge';
import { GeoLocationMiniMap } from '../maps/GeoLocationMiniMap';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';

function formatWibDateTime(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const datePart = d
    .toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
    .replace(/\./g, '');
  const timePart = d
    .toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    .replace(/\./g, ':');
  return `${datePart} ${timePart} WIB`;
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

const ProtectedSelfieImage: React.FC<{
  selfiePath?: string | null;
  alt: string;
  className?: string;
}> = ({ selfiePath, alt, className = '' }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selfiePath) {
      setObjectUrl(null);
      setError(null);
      return;
    }

    const controller = new AbortController();
    let activeObjectUrl: string | null = null;
    setLoading(true);
    setError(null);

    fetchAttendanceSelfieObjectUrl(selfiePath, controller.signal)
      .then(url => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(url);
          return;
        }
        activeObjectUrl = url;
        setObjectUrl(url);
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        setError(err?.message || 'Gagal memuat foto');
        setObjectUrl(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [selfiePath]);

  if (!selfiePath) {
    return (
      <div className={`flex items-center justify-center bg-slate-900/40 text-xs text-slate-400 ${className}`}>
        Belum ada foto
      </div>
    );
  }

  if (loading) {
    return (
      <div className={`flex items-center justify-center bg-[#180E30] ${className}`}>
        <div className="w-5 h-5 border-2 border-violet-400/30 border-t-violet-300 rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !objectUrl) {
    return (
      <div className={`flex flex-col items-center justify-center gap-1 p-2 bg-rose-950/30 text-[11px] text-rose-300 text-center ${className}`}>
        <Camera className="w-4 h-4 opacity-70" />
        <span>{error || 'Selfie tidak tersedia'}</span>
      </div>
    );
  }

  return <img src={objectUrl} alt={alt} className={className} />;
};

export const StaffAttendanceMonitoringView: React.FC = () => {
  const { todayWIB } = useApp();

  const [selectedDate, setSelectedDate] = useState<string>(() => todayWIB);
  const [data, setData] = useState<StaffAttendanceAdminResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [attendanceFilter, setAttendanceFilter] = useState<'ALL' | 'checked_in' | 'not_checked_in'>('ALL');
  const [presenceFilter, setPresenceFilter] = useState<'ALL' | 'online' | 'offline'>('ALL');
  const [sortState, setSortState] = useState<SortState>({ column: null, direction: null });
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(25);

  const [inspectedStaff, setInspectedStaff] = useState<StaffMonitoringEntry | null>(null);

  const loadMonitoringData = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (opts?.silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setLoadError(null);
      try {
        const res = await fetchAdminStaffAttendance(selectedDate);
        setData(res);
      } catch (err: any) {
        setLoadError(err?.message || 'Gagal memuat monitoring absensi & kehadiran staf.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [selectedDate]
  );

  useEffect(() => {
    void loadMonitoringData();
  }, [loadMonitoringData]);

  // Lightweight refresh every 60s when inspecting today's live view
  useEffect(() => {
    if (selectedDate !== todayWIB) return;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void loadMonitoringData({ silent: true });
      }
    }, 60_000);
    return () => clearInterval(id);
  }, [selectedDate, todayWIB, loadMonitoringData]);

  const summary: StaffMonitoringSummary = data?.summary || {
    totalStaff: 0,
    checkedIn: 0,
    notCheckedIn: 0,
    online: 0,
    offline: 0
  };

  const filteredRows = useMemo(() => {
    const list = data?.staff || [];
    const q = searchQuery.toLowerCase().trim();
    return list.filter(item => {
      if (roleFilter !== 'ALL' && item.role !== roleFilter) return false;
      if (attendanceFilter === 'checked_in' && !item.hasCheckedIn) return false;
      if (attendanceFilter === 'not_checked_in' && item.hasCheckedIn) return false;
      if (presenceFilter === 'online' && !item.isOnline) return false;
      if (presenceFilter === 'offline' && item.isOnline) return false;

      if (q) {
        const hay = `${item.name} ${item.username} ${item.role} ${item.contractor} ${item.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data?.staff, roleFilter, attendanceFilter, presenceFilter, searchQuery]);

  const sortedRows = useMemo(() => {
    if (!sortState.column || !sortState.direction) return filteredRows;
    return sortDataArray(filteredRows, sortState, (row, col) => (row as any)[col]);
  }, [filteredRows, sortState]);

  const totalPages = useMemo(() => {
    if (pageSize === 'ALL') return 1;
    return Math.max(1, Math.ceil(sortedRows.length / pageSize));
  }, [sortedRows.length, pageSize]);

  const paginatedRows = useMemo(() => {
    if (pageSize === 'ALL') return sortedRows;
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, currentPage, pageSize, totalPages]);

  const handleSort = (colKey: string) => {
    setSortState(prev => {
      const nextDir = getNextSortDirection(prev.column, prev.direction, colKey);
      return { column: nextDir ? colKey : null, direction: nextDir };
    });
    setCurrentPage(1);
  };

  const activeFilterCount =
    (roleFilter !== 'ALL' ? 1 : 0) +
    (attendanceFilter !== 'ALL' ? 1 : 0) +
    (presenceFilter !== 'ALL' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const resetFilters = () => {
    setRoleFilter('ALL');
    setAttendanceFilter('ALL');
    setPresenceFilter('ALL');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const columns: ResponsiveColumn<StaffMonitoringEntry>[] = useMemo(
    () => [
      {
        key: 'name',
        label: 'Nama Staf',
        sortable: true,
        priority: 'primary',
        headerControl: {
          kind: 'search',
          value: searchQuery,
          onChange: v => {
            setSearchQuery(v);
            setCurrentPage(1);
          },
          placeholder: 'Cari nama / area...'
        },
        render: row => (
          <div className="min-w-0">
            <p className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
              {row.name}
            </p>
            <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] truncate">
              @{row.username || '-'}
              {row.contractor ? ` · ${row.contractor}` : ''}
              {row.area ? ` (${row.area})` : ''}
            </p>
          </div>
        )
      },
      {
        key: 'role',
        label: 'Role',
        sortable: true,
        priority: 'secondary',
        headerControl: {
          kind: 'select',
          value: roleFilter,
          defaultValue: 'ALL',
          allLabel: 'Semua Role',
          options: [
            { value: 'ALL', label: 'Semua Role' },
            { value: 'super_admin', label: 'Super Admin' },
            { value: 'dispatch', label: 'Dispatch' },
            { value: 'leader', label: 'Leader / Korlap' },
            { value: 'installer', label: 'Installer' }
          ],
          onChange: v => {
            setRoleFilter(v);
            setCurrentPage(1);
          }
        },
        render: row => <RoleBadge role={row.role as any} size="xs" />
      },
      {
        key: 'attendanceStatus',
        label: 'Absensi Harian',
        sortable: true,
        priority: 'primary',
        headerControl: {
          kind: 'select',
          value: attendanceFilter,
          defaultValue: 'ALL',
          allLabel: 'Semua Absensi',
          options: [
            { value: 'ALL', label: 'Semua Absensi' },
            { value: 'checked_in', label: 'Checked In' },
            { value: 'not_checked_in', label: 'Not Checked In' }
          ],
          onChange: v => {
            setAttendanceFilter(v as any);
            setCurrentPage(1);
          }
        },
        render: row => (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${
              row.hasCheckedIn
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/55 dark:text-emerald-300 dark:border-emerald-700/60'
                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700/60'
            }`}
          >
            {row.hasCheckedIn ? (
              <CheckCircle2 className="w-3 h-3 shrink-0" />
            ) : (
              <UserX className="w-3 h-3 shrink-0" />
            )}
            <span>{row.attendanceStatus}</span>
          </span>
        )
      },
      {
        key: 'checkInAt',
        label: 'Jam Check-In (WIB)',
        sortable: true,
        priority: 'secondary',
        numeric: true,
        tdClassName: 'font-mono text-xs tabular-nums whitespace-nowrap text-[var(--theme-text-secondary)] dark:text-[#DFD4F7]',
        render: row => (row.checkInAt ? formatWibTimeOnly(row.checkInAt) : '-')
      },
      {
        key: 'selfiePath',
        label: 'Bukti Selfie',
        priority: 'secondary',
        render: row =>
          row.selfiePath ? (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setInspectedStaff(row);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#2F1957] border border-[var(--theme-primary-border)] dark:border-[#6A3AB8]/60 text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Lihat Foto</span>
            </button>
          ) : (
            <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#9D8CC0]">-</span>
          )
      },
      {
        key: 'gps',
        label: 'Lokasi GPS Check-In',
        priority: 'secondary',
        render: row => {
          const valid = isValidCoordinatePair(row.latitude, row.longitude);
          if (!valid) {
            return <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#9D8CC0]">-</span>;
          }
          const mapsUrl = buildGoogleMapsCoordinateUrl(row.latitude!, row.longitude!);
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-mono text-[11px] tabular-nums text-[var(--theme-text-primary)] dark:text-[#E8DDFF]">
                {Number(row.latitude).toFixed(5)}, {Number(row.longitude).toFixed(5)}
              </span>
              {row.gpsAccuracy !== null && (
                <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] dark:text-[#B9A4DE]">
                  (±{Math.round(row.gpsAccuracy)}m)
                </span>
              )}
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => e.stopPropagation()}
                  className="p-1 rounded-md hover:bg-[var(--theme-primary-soft)] dark:hover:bg-[#3A1E6D] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]"
                  title="Buka di Google Maps"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          );
        }
      },
      {
        key: 'onlineStatus',
        label: 'Kehadiran Online',
        sortable: true,
        priority: 'primary',
        headerControl: {
          kind: 'select',
          value: presenceFilter,
          defaultValue: 'ALL',
          allLabel: 'Semua Status',
          options: [
            { value: 'ALL', label: 'Semua Status' },
            { value: 'online', label: 'Online' },
            { value: 'offline', label: 'Offline' }
          ],
          onChange: v => {
            setPresenceFilter(v as any);
            setCurrentPage(1);
          }
        },
        render: row => (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${
              row.isOnline
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/55 dark:text-emerald-300 dark:border-emerald-700/60'
                : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                row.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
              }`}
            />
            <span>{row.onlineStatus}</span>
          </span>
        )
      },
      {
        key: 'lastActiveAt',
        label: 'Terakhir Aktif',
        sortable: true,
        priority: 'hidden_mobile',
        numeric: true,
        tdClassName: 'font-mono text-[11px] tabular-nums whitespace-nowrap text-[var(--theme-text-secondary)] dark:text-[#CEC0E8]',
        render: row => (row.lastActiveAt ? formatWibDateTime(row.lastActiveAt) : 'Belum tercatat')
      }
    ],
    [searchQuery, roleFilter, attendanceFilter, presenceFilter]
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] dark:from-[#5B289B] dark:to-[#35105E] border border-[var(--theme-primary-border)] dark:border-transparent text-[var(--theme-primary-deep)] dark:text-[#E8DDFF] flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:border-transparent dark:bg-[#5B289B] dark:text-white">
                SUPERADMIN MONITORING
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--theme-secondary-soft)] text-[#2E7D8B] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#E8DDFF] dark:border-[#5B289B]">
                Zona Waktu Asia/Jakarta (WIB)
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-tight">
              Absensi Harian &amp; Status Kehadiran Staf
            </h2>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CEC0E8] mt-0.5">
              Pantau check-in harian (selfie + GPS), riwayat absensi per tanggal WIB, dan status aktif Online/Offline seluruh staf.
            </p>
          </div>
        </div>

        {/* Date Filter & Refresh */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/90 dark:bg-[#1E103B] border border-[var(--theme-border)] dark:border-[#5A309F] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white">
            <Calendar className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]" />
            <input
              type="date"
              value={selectedDate}
              max={todayWIB}
              onChange={e => {
                if (e.target.value) {
                  setSelectedDate(e.target.value);
                  setCurrentPage(1);
                }
              }}
              aria-label="Filter tanggal absensi WIB"
              className="bg-transparent outline-none font-mono text-xs cursor-pointer"
            />
          </label>
          {selectedDate !== todayWIB && (
            <button
              type="button"
              onClick={() => {
                setSelectedDate(todayWIB);
                setCurrentPage(1);
              }}
              className="btn-3d-lilac px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              Hari Ini
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadMonitoringData({ silent: true })}
            disabled={isLoading || isRefreshing}
            className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* 5 Overview KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="card-3d-lavender rounded-2xl p-3.5 flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--theme-text-secondary)] dark:text-[#C5B3DF]">
              Total Staff
            </p>
            <p className="text-2xl font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white tabular-nums mt-0.5">
              {summary.totalStaff}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-violet-100 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
            <Users className="w-4.5 h-4.5" />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setAttendanceFilter(prev => (prev === 'checked_in' ? 'ALL' : 'checked_in'));
            setCurrentPage(1);
          }}
          className={`card-3d-lavender rounded-2xl p-3.5 flex items-center justify-between gap-2 text-left cursor-pointer transition ${
            attendanceFilter === 'checked_in' ? 'ring-2 ring-emerald-400' : ''
          }`}
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
              Checked In
            </p>
            <p className="text-2xl font-display font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
              {summary.checkedIn}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4.5 h-4.5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setAttendanceFilter(prev => (prev === 'not_checked_in' ? 'ALL' : 'not_checked_in'));
            setCurrentPage(1);
          }}
          className={`card-3d-lavender rounded-2xl p-3.5 flex items-center justify-between gap-2 text-left cursor-pointer transition ${
            attendanceFilter === 'not_checked_in' ? 'ring-2 ring-amber-400' : ''
          }`}
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
              Not Checked In
            </p>
            <p className="text-2xl font-display font-extrabold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
              {summary.notCheckedIn}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <UserX className="w-4.5 h-4.5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setPresenceFilter(prev => (prev === 'online' ? 'ALL' : 'online'));
            setCurrentPage(1);
          }}
          className={`card-3d-lavender rounded-2xl p-3.5 flex items-center justify-between gap-2 text-left cursor-pointer transition ${
            presenceFilter === 'online' ? 'ring-2 ring-cyan-400' : ''
          }`}
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 dark:text-cyan-300">
              Online
            </p>
            <p className="text-2xl font-display font-extrabold text-cyan-700 dark:text-cyan-300 tabular-nums mt-0.5">
              {summary.online}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-cyan-100 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
            <Wifi className="w-4.5 h-4.5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setPresenceFilter(prev => (prev === 'offline' ? 'ALL' : 'offline'));
            setCurrentPage(1);
          }}
          className={`card-3d-lavender rounded-2xl p-3.5 flex items-center justify-between gap-2 text-left cursor-pointer transition col-span-2 sm:col-span-1 ${
            presenceFilter === 'offline' ? 'ring-2 ring-slate-400' : ''
          }`}
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Offline
            </p>
            <p className="text-2xl font-display font-extrabold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5">
              {summary.offline}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-200/80 dark:bg-slate-700/60 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
            <WifiOff className="w-4.5 h-4.5" />
          </div>
        </button>
      </div>

      {/* Quick Mobile/Desktop Filter Strip */}
      <div className="card-3d-lavender rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[var(--theme-text-muted)] dark:text-[#B9A4DE] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari nama staf, username, kontraktor, atau area..."
            className="w-full pl-8 pr-3 py-2 rounded-xl text-xs bg-white/90 dark:bg-[#190D33] border border-[var(--theme-border)] dark:border-[#4B2985] text-[var(--theme-text-primary)] dark:text-white outline-none focus:border-[var(--theme-primary)]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={e => {
              setRoleFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter role staf"
            className="px-2.5 py-2 rounded-xl text-xs font-semibold bg-white/90 dark:bg-[#190D33] border border-[var(--theme-border)] dark:border-[#4B2985] text-[var(--theme-text-primary)] dark:text-white outline-none"
          >
            <option value="ALL">Semua Role</option>
            <option value="super_admin">Super Admin</option>
            <option value="dispatch">Dispatch</option>
            <option value="leader">Leader / Korlap</option>
            <option value="installer">Installer</option>
          </select>
          <select
            value={attendanceFilter}
            onChange={e => {
              setAttendanceFilter(e.target.value as any);
              setCurrentPage(1);
            }}
            aria-label="Filter status absensi"
            className="px-2.5 py-2 rounded-xl text-xs font-semibold bg-white/90 dark:bg-[#190D33] border border-[var(--theme-border)] dark:border-[#4B2985] text-[var(--theme-text-primary)] dark:text-white outline-none"
          >
            <option value="ALL">Semua Absensi</option>
            <option value="checked_in">Checked In</option>
            <option value="not_checked_in">Not Checked In</option>
          </select>
          <select
            value={presenceFilter}
            onChange={e => {
              setPresenceFilter(e.target.value as any);
              setCurrentPage(1);
            }}
            aria-label="Filter status online"
            className="px-2.5 py-2 rounded-xl text-xs font-semibold bg-white/90 dark:bg-[#190D33] border border-[var(--theme-border)] dark:border-[#4B2985] text-[var(--theme-text-primary)] dark:text-white outline-none"
          >
            <option value="ALL">Online &amp; Offline</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
          </select>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/45 border border-rose-200 dark:border-rose-500/40 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-200">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadMonitoringData()}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Responsive Table / Mobile Cards */}
      <ResponsiveDataTable
        data={paginatedRows}
        columns={columns}
        getRowKey={row => row.userId}
        isLoading={isLoading}
        sortKey={sortState.column}
        sortDirection={sortState.direction}
        onSort={handleSort}
        activeFilterCount={activeFilterCount}
        onResetFilters={resetFilters}
        mobileTitle={row => row.name}
        mobileSubtitle={row => `${row.role.replace('_', ' ')}${row.area ? ` · ${row.area}` : ''}`}
        mobileStatus={row => (
          <div className="flex items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                row.hasCheckedIn
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60'
                  : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/60'
              }`}
            >
              {row.attendanceStatus}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                row.isOnline
                  ? 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-700/60'
                  : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              {row.onlineStatus}
            </span>
          </div>
        )}
        onRowClick={row => {
          if (row.hasCheckedIn || row.lastActiveAt) {
            setInspectedStaff(row);
          }
        }}
        emptyState={{
          title: 'Tidak ada data staf sesuai filter',
          description: `Belum ada catatan absensi atau staf yang cocok untuk tanggal ${selectedDate} WIB.`
        }}
        pagination={{
          currentPage,
          totalPages,
          totalItems: sortedRows.length,
          pageSize,
          onPageChange: setCurrentPage,
          onPageSizeChange: next => {
            setPageSize(next);
            setCurrentPage(1);
          }
        }}
      />

      {/* Detail Inspector Modal: Private Selfie Evidence + GPS Map */}
      <ResponsiveModal
        isOpen={Boolean(inspectedStaff)}
        onClose={() => setInspectedStaff(null)}
        title={inspectedStaff?.name || 'Detail Absensi Staf'}
        subtitle={
          inspectedStaff
            ? `@${inspectedStaff.username} · ${inspectedStaff.attendanceDate} WIB`
            : undefined
        }
        icon={<UserCheck className="w-4 h-4" />}
        size="lg"
        variant="dark_purple"
      >
        {inspectedStaff && (
          <div className="space-y-4">
            {/* Status summary chips */}
            <div className="flex flex-wrap items-center gap-2">
              <RoleBadge role={inspectedStaff.role as any} size="sm" />
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                  inspectedStaff.hasCheckedIn
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                }`}
              >
                {inspectedStaff.attendanceStatus}
              </span>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                  inspectedStaff.isOnline
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-500/15 text-slate-300 border-slate-500/40'
                }`}
              >
                {inspectedStaff.onlineStatus}
              </span>
              {inspectedStaff.contractor && (
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-white/10 text-white/90 border border-white/15">
                  {inspectedStaff.contractor}
                </span>
              )}
              {inspectedStaff.area && (
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-white/10 text-white/90 border border-white/15">
                  {inspectedStaff.area}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Selfie Preview */}
              <div className="card-3d-lavender rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                  <span className="flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                    Bukti Selfie Check-In
                  </span>
                  <span className="font-mono text-[11px] opacity-80">
                    {formatWibTimeOnly(inspectedStaff.checkInAt)}
                  </span>
                </div>
                <div className="aspect-[3/4] w-full max-w-[260px] mx-auto rounded-xl overflow-hidden bg-[#0E071E] border border-[var(--theme-border)] dark:border-[#4B2985]">
                  <ProtectedSelfieImage
                    selfiePath={inspectedStaff.selfiePath}
                    alt={`Selfie absensi ${inspectedStaff.name}`}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              {/* GPS Location Mini Map + Metadata */}
              <div className="space-y-3">
                <div className="card-3d-lavender rounded-2xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    <span className="flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
                      Lokasi Check-In
                    </span>
                    {inspectedStaff.gpsAccuracy !== null && (
                      <span className="font-mono text-[11px] opacity-80">
                        Akurasi ±{Math.round(inspectedStaff.gpsAccuracy)}m
                      </span>
                    )}
                  </div>
                  <GeoLocationMiniMap
                    latitude={inspectedStaff.latitude}
                    longitude={inspectedStaff.longitude}
                    accuracyMeters={inspectedStaff.gpsAccuracy}
                    label={inspectedStaff.name}
                    heightClass="h-52"
                  />
                </div>

                <div className="card-3d-lavender rounded-2xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      Waktu Check-In
                    </span>
                    <span className="font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white">
                      {formatWibDateTime(inspectedStaff.checkInAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] flex items-center gap-1.5">
                      <Wifi className="w-3.5 h-3.5" />
                      Terakhir Aktif
                    </span>
                    <span className="font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white">
                      {formatWibDateTime(inspectedStaff.lastActiveAt)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </ResponsiveModal>
    </div>
  );
};
