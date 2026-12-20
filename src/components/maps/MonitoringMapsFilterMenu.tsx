import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, Check, Filter, Layers, MapPin, RotateCcw, Shield, Users, X } from 'lucide-react';
import { InstallerLocationStatus, InstallerOnlineStatus } from '../../types/index.ts';
import { WoMapStatusBucket } from '../../services/woLifecycleService.ts';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import {
  ActiveFilterSummaryItem,
  MonitoringMapsFilterValues,
  buildActiveFilterSummary,
  countActiveMonitoringFilters,
  createDefaultMonitoringFilters
} from './monitoringMapsHelpers.ts';

/**
 * Custom Monitoring Maps Kebab Filter icon:
 * Three horizontal lines with progressive lengths (short -> medium -> long)
 * and consistent stroke weight. Deliberately NOT a hamburger, funnel, or sidebar glyph.
 */
export const KebabFilterIcon: React.FC<{ className?: string }> = ({ className = 'w-[18px] h-[18px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <line x1="3" y1="6" x2="10" y2="6" />
    <line x1="3" y1="12" x2="16" y2="12" />
    <line x1="3" y1="18" x2="21" y2="18" />
  </svg>
);

export interface MonitoringMapsFilterOptions {
  vendors: string[];
  areas: string[];
  leaders: string[];
  techs: string[];
}

export interface MonitoringMapsFilterMenuProps {
  appliedFilters: MonitoringMapsFilterValues;
  onApply: (next: MonitoringMapsFilterValues) => void;
  onReset: () => void;
  onRemoveSummaryItem: (id: string) => void;
  filterOptions: MonitoringMapsFilterOptions;
  statusMeta: Record<WoMapStatusBucket, { label: string; color: string }>;
  isLeaderMode: boolean;
  isCompactUI: boolean;
  todayWIB: string;
  formatDateDisplay: (iso: string) => string;
  disabled?: boolean;
  /** When true, omits inline active filter chips so parent toolbar can render them in a dedicated full-width row. */
  hideInlineSummary?: boolean;
  /** When true, renders an icon-only floating tactile trigger (44x44px) for placement inside the map area. */
  iconOnly?: boolean;
}

export interface MonitoringMapsActiveFilterBarProps {
  appliedFilters: MonitoringMapsFilterValues;
  onRemoveSummaryItem: (id: string) => void;
  onResetAll: () => void;
  statusMeta: Record<WoMapStatusBucket, { label: string; color: string }>;
  isLeaderMode: boolean;
  todayWIB: string;
  formatDateDisplay: (iso: string) => string;
}

export const MonitoringMapsActiveFilterBar: React.FC<MonitoringMapsActiveFilterBarProps> = ({
  appliedFilters,
  onRemoveSummaryItem,
  onResetAll,
  statusMeta,
  isLeaderMode,
  todayWIB,
  formatDateDisplay
}) => {
  const statusLabels = Object.fromEntries(
    Object.entries(statusMeta).map(([key, val]) => [key, val.label])
  ) as Record<WoMapStatusBucket, string>;

  const activeSummary: ActiveFilterSummaryItem[] = buildActiveFilterSummary(appliedFilters, {
    isLeaderMode,
    todayWIB,
    statusLabels,
    formatDate: formatDateDisplay
  });

  if (activeSummary.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Ringkasan filter aktif"
      className="flex flex-wrap items-center gap-2 text-xs max-w-full min-w-0 pt-2 border-t border-[#A380FE]/20 dark:border-[#7135B5]/35"
    >
      <span className="text-xs font-semibold text-[#5B457A] dark:text-[#CABDE8] shrink-0">
        Filter aktif:
      </span>
      {activeSummary.map(item => (
        <button
          key={item.id}
          type="button"
          onClick={() => onRemoveSummaryItem(item.id)}
          aria-label={`Hapus filter ${item.label}: ${item.value}`}
          className="min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg bg-[#F5EEFF] dark:bg-[#22123F] border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[#3D2464] dark:text-[#DAB9FF] text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#58149C] dark:hover:border-[#DAB9FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] cursor-pointer max-w-[240px] transition-colors"
        >
          <span className="truncate">
            <span className="opacity-75">{item.label}:</span> {item.value}
          </span>
          <X className="w-3.5 h-3.5 shrink-0 opacity-85" aria-hidden="true" />
        </button>
      ))}
      <button
        type="button"
        onClick={onResetAll}
        className="min-h-[44px] min-w-[44px] px-3 rounded-lg inline-flex items-center justify-center text-xs font-bold text-[#7135B5] dark:text-[#DAB9FF] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] cursor-pointer whitespace-nowrap"
      >
        Reset Semua
      </button>
    </div>
  );
};

const GPS_STATUS_OPTIONS: Array<{ value: 'ALL' | InstallerLocationStatus; label: string }> = [
  { value: 'ALL', label: 'Semua Status GPS' },
  { value: 'Location Fresh', label: 'Online · Lokasi Live (Fresh)' },
  { value: 'Location Stale', label: 'Lokasi Lama (Stale)' },
  { value: 'GPS Disabled', label: 'GPS Nonaktif' },
  { value: 'Permission Denied', label: 'Izin GPS Ditolak' },
  { value: 'No Signal', label: 'Tidak Ada Sinyal' },
  { value: 'Waiting for GPS', label: 'Menunggu Koordinat' }
];

const ONLINE_STATUS_OPTIONS: Array<{ value: 'ALL' | InstallerOnlineStatus; label: string }> = [
  { value: 'ALL', label: 'Semua' },
  { value: 'Online', label: 'Online' },
  { value: 'Offline', label: 'Offline' }
];

interface PopoverPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

const POPOVER_MARGIN = 16;
const POPOVER_OFFSET = 8;
const POPOVER_PREFERRED_WIDTH = 480;

export const MonitoringMapsFilterMenu: React.FC<MonitoringMapsFilterMenuProps> = ({
  appliedFilters,
  onApply,
  onReset,
  onRemoveSummaryItem,
  filterOptions,
  statusMeta,
  isLeaderMode,
  isCompactUI,
  todayWIB,
  formatDateDisplay,
  disabled = false,
  hideInlineSummary = false,
  iconOnly = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState<MonitoringMapsFilterValues>(appliedFilters);
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const baseFieldId = useId();

  // Keep draft synchronized when panel opens or external state resets
  useEffect(() => {
    if (isOpen) {
      setDraft(appliedFilters);
    }
  }, [isOpen, appliedFilters]);

  // Compute viewport-clamped floating position for desktop popover so it is never clipped
  const updatePopoverPosition = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current || isCompactUI) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(POPOVER_PREFERRED_WIDTH, Math.max(300, vw - POPOVER_MARGIN * 2));

    // Align right edge with trigger right edge, then clamp within viewport horizontally
    let left = rect.right - width;
    if (left < POPOVER_MARGIN) {
      left = Math.max(POPOVER_MARGIN, rect.left);
    }
    if (left + width > vw - POPOVER_MARGIN) {
      left = Math.max(POPOVER_MARGIN, vw - width - POPOVER_MARGIN);
    }

    const spaceBelow = vh - rect.bottom - POPOVER_OFFSET - POPOVER_MARGIN;
    const spaceAbove = rect.top - POPOVER_OFFSET - POPOVER_MARGIN;
    const preferredMaxH = Math.min(Math.round(vh * 0.78), 680);

    let top: number;
    let maxHeight: number;
    if (spaceBelow >= 320 || spaceBelow >= spaceAbove) {
      top = Math.max(POPOVER_MARGIN, rect.bottom + POPOVER_OFFSET);
      maxHeight = Math.max(240, Math.min(preferredMaxH, spaceBelow));
    } else {
      maxHeight = Math.max(240, Math.min(preferredMaxH, spaceAbove));
      top = Math.max(POPOVER_MARGIN, rect.top - POPOVER_OFFSET - maxHeight);
    }

    setPopoverPos({ top, left, width, maxHeight });
  }, [isCompactUI]);

  useLayoutEffect(() => {
    if (!isOpen || isCompactUI) {
      setPopoverPos(null);
      return;
    }
    updatePopoverPosition();
  }, [isOpen, isCompactUI, updatePopoverPosition]);

  useEffect(() => {
    if (!isOpen || isCompactUI) return;
    const onResizeOrScroll = () => updatePopoverPosition();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [isOpen, isCompactUI, updatePopoverPosition]);

  // Close desktop popover on outside pointer click
  useEffect(() => {
    if (!isOpen || isCompactUI) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current && triggerRef.current.contains(target)) return;
      if (panelRef.current && panelRef.current.contains(target)) return;
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen, isCompactUI]);

  useDialogA11y({
    isOpen,
    containerRef: panelRef,
    onClose: () => setIsOpen(false),
    trapFocus: isCompactUI,
    restoreFocus: true
  });

  const activeCount = countActiveMonitoringFilters(appliedFilters, { isLeaderMode, todayWIB });
  const draftCount = countActiveMonitoringFilters(draft, { isLeaderMode, todayWIB });

  const handleApply = () => {
    onApply(draft);
    setIsOpen(false);
  };

  const handleResetAll = () => {
    const defaults = createDefaultMonitoringFilters(todayWIB);
    setDraft(defaults);
    onReset();
    setIsOpen(false);
  };

  const handleToggleLayer = (
    key: 'showTechniciansLayer' | 'showWoLayer' | 'showOpticalLayer' | 'showGeofenceLayer'
  ) => {
    setDraft(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const selectClassName =
    'w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] sm:text-sm font-medium text-[#160D29] dark:text-[#F5EEFF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#58149C] dark:focus-visible:ring-[#DAB9FF] transition-colors';

  const labelClassName =
    'block text-xs font-semibold text-[#3D2464] dark:text-[#DAB9FF] mb-1.5';

  const sectionHeadingClassName =
    'flex items-center gap-2 text-[14px] font-bold text-[#7135B5] dark:text-[#DAB9FF] border-b border-[#A380FE]/25 dark:border-[#7135B5]/40 pb-2';

  const panelBody = (
    <div className="space-y-5">
      {/* A. ORGANISASI */}
      <section aria-label="Filter Organisasi" className="space-y-3">
        <div className={sectionHeadingClassName}>
          <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Organisasi</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {!isLeaderMode ? (
            <>
              <div>
                <label htmlFor={`${baseFieldId}-vendor`} className={labelClassName}>
                  Vendor / Contractor
                </label>
                <select
                  id={`${baseFieldId}-vendor`}
                  value={draft.vendorFilter}
                  onChange={e => setDraft(prev => ({ ...prev, vendorFilter: e.target.value }))}
                  className={selectClassName}
                >
                  <option value="ALL">Semua Vendor ({filterOptions.vendors.length})</option>
                  {draft.vendorFilter !== 'ALL' && !filterOptions.vendors.includes(draft.vendorFilter) && (
                    <option value={draft.vendorFilter}>{draft.vendorFilter} (0 hasil)</option>
                  )}
                  {filterOptions.vendors.map(v => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={`${baseFieldId}-area`} className={labelClassName}>
                  Area
                </label>
                <select
                  id={`${baseFieldId}-area`}
                  value={draft.areaFilter}
                  onChange={e => setDraft(prev => ({ ...prev, areaFilter: e.target.value }))}
                  className={selectClassName}
                >
                  <option value="ALL">Semua Area ({filterOptions.areas.length})</option>
                  {draft.areaFilter !== 'ALL' && !filterOptions.areas.includes(draft.areaFilter) && (
                    <option value={draft.areaFilter}>{draft.areaFilter} (0 hasil)</option>
                  )}
                  {filterOptions.areas.map(a => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={`${baseFieldId}-leader`} className={labelClassName}>
                  Leader
                </label>
                <select
                  id={`${baseFieldId}-leader`}
                  value={draft.leaderFilter}
                  onChange={e => setDraft(prev => ({ ...prev, leaderFilter: e.target.value }))}
                  className={selectClassName}
                >
                  <option value="ALL">Semua Leader ({filterOptions.leaders.length})</option>
                  {draft.leaderFilter !== 'ALL' && !filterOptions.leaders.includes(draft.leaderFilter) && (
                    <option value={draft.leaderFilter}>{draft.leaderFilter} (0 hasil)</option>
                  )}
                  {filterOptions.leaders.map(l => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="sm:col-span-2 flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#F5EEFF] dark:bg-[#22123F] border border-[#A380FE]/35 text-xs font-semibold text-[#3D2464] dark:text-[#DAB9FF]">
              <Shield className="w-4 h-4 shrink-0 text-[#7135B5] dark:text-[#A380FE]" aria-hidden="true" />
              <span>Scope Vendor, Area, dan Leader dikunci sesuai kewenangan akun Anda.</span>
            </div>
          )}

          <div>
            <label htmlFor={`${baseFieldId}-tech`} className={labelClassName}>
              Installer / Teknisi
            </label>
            <select
              id={`${baseFieldId}-tech`}
              value={draft.techFilter}
              onChange={e => setDraft(prev => ({ ...prev, techFilter: e.target.value }))}
              className={selectClassName}
            >
              <option value="ALL">Semua Teknisi ({filterOptions.techs.length})</option>
              {draft.techFilter !== 'ALL' && !filterOptions.techs.includes(draft.techFilter) && (
                <option value={draft.techFilter}>{draft.techFilter} (0 hasil)</option>
              )}
              {filterOptions.techs.map(t => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* B. OPERASIONAL */}
      <section aria-label="Filter Operasional" className="space-y-3">
        <div className={sectionHeadingClassName}>
          <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Operasional</span>
        </div>

        <div className="space-y-3">
          <div>
            <span id={`${baseFieldId}-online-label`} className={labelClassName}>
              Status Teknisi
            </span>
            <div
              role="group"
              aria-labelledby={`${baseFieldId}-online-label`}
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#A380FE]/30 dark:border-[#7135B5]/45"
            >
              {ONLINE_STATUS_OPTIONS.map(opt => {
                const active = draft.techOnlineFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft(prev => ({ ...prev, techOnlineFilter: opt.value }))}
                    className={`min-h-[44px] px-3 rounded-lg text-[13px] font-bold transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] ${
                      active
                        ? 'bg-[#7135B5] text-[#F5EEFF] shadow-[0_2px_0_#35105E,inset_0_1px_0_rgba(218,185,255,0.45)]'
                        : 'text-[#3D2464] dark:text-[#DAB9FF]/85 hover:bg-[#A380FE]/15'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${baseFieldId}-gps-status`} className={labelClassName}>
                Status GPS
              </label>
              <select
                id={`${baseFieldId}-gps-status`}
                value={draft.gpsStatusFilter}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    gpsStatusFilter: e.target.value as 'ALL' | InstallerLocationStatus
                  }))
                }
                className={selectClassName}
              >
                {GPS_STATUS_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${baseFieldId}-wo-status`} className={labelClassName}>
                Status WO
              </label>
              <select
                id={`${baseFieldId}-wo-status`}
                value={draft.statusFilter}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    statusFilter: e.target.value as 'ALL' | WoMapStatusBucket
                  }))
                }
                className={selectClassName}
              >
                <option value="ALL">Semua Status WO</option>
                {Object.entries(statusMeta).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={`${baseFieldId}-checkin`} className={labelClassName}>
              Status Aktivitas Check-In Foto Rumah
            </label>
            <select
              id={`${baseFieldId}-checkin`}
              value={draft.checkInFilter}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  checkInFilter: e.target.value as 'ALL' | 'VERIFIED' | 'MISSING'
                }))
              }
              className={selectClassName}
            >
              <option value="ALL">Semua Aktivitas</option>
              <option value="VERIFIED">Sudah Check-in Foto Rumah</option>
              <option value="MISSING">Belum Check-in Foto Rumah</option>
            </select>
          </div>
        </div>
      </section>

      {/* C. WAKTU */}
      <section aria-label="Filter Waktu" className="space-y-3">
        <div className={sectionHeadingClassName}>
          <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Waktu</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 min-w-0">
            <label htmlFor={`${baseFieldId}-date`} className={labelClassName}>
              Tanggal Appointment
            </label>
            <input
              id={`${baseFieldId}-date`}
              type="date"
              value={draft.dateFilter}
              disabled={draft.showAllDates}
              onChange={e =>
                setDraft(prev => ({ ...prev, dateFilter: e.target.value, showAllDates: false }))
              }
              className={`${selectClassName} disabled:opacity-50 disabled:cursor-not-allowed`}
            />
          </div>

          <button
            type="button"
            aria-pressed={draft.showAllDates}
            onClick={() => setDraft(prev => ({ ...prev, showAllDates: !prev.showAllDates }))}
            className={`min-h-[44px] px-4 rounded-xl border text-[13px] font-bold whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] transition-[background-color,border-color,color] duration-150 ${
              draft.showAllDates
                ? 'bg-[#7135B5] border-[#58149C] dark:border-[#DAB9FF]/60 text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                : 'bg-[#F5EEFF] dark:bg-[#160D29] border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[#3D2464] dark:text-[#DAB9FF] hover:border-[#58149C] dark:hover:border-[#A380FE]'
            }`}
          >
            {draft.showAllDates ? 'Semua Tanggal: Aktif' : 'Semua Tanggal'}
          </button>
        </div>
      </section>

      {/* D. PETA */}
      <section aria-label="Filter Layer Peta" className="space-y-3">
        <div className={sectionHeadingClassName}>
          <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Peta</span>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
          {(
            [
              { key: 'showTechniciansLayer', label: 'Layer Teknisi' },
              { key: 'showWoLayer', label: 'Layer WO' },
              { key: 'showOpticalLayer', label: 'Layer FAT' },
              { key: 'showGeofenceLayer', label: 'Geofence 50m' }
            ] as const
          ).map(item => {
            const active = draft[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => handleToggleLayer(item.key)}
                className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-bold flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] transition-[background-color,border-color,color] duration-150 ${
                  active
                    ? 'bg-[#7135B5]/15 dark:bg-[#7135B5]/35 border-[#7135B5] dark:border-[#A380FE] text-[#3D2464] dark:text-[#F5EEFF]'
                    : 'bg-[#F5EEFF]/60 dark:bg-[#160D29]/70 border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[#5B457A] dark:text-[#CABDE8]/90'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-[#7135B5] border-[#DAB9FF]/70 text-[#F5EEFF]'
                      : 'border-[#7135B5]/70 dark:border-[#A380FE]/70 bg-transparent'
                  }`}
                >
                  {active && <Check className="w-3 h-3" />}
                </span>
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Gaya peta dasar"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#A380FE]/30 dark:border-[#7135B5]/45"
        >
          {(['street', 'satellite'] as const).map(styleKey => {
            const active = draft.mapStyle === styleKey;
            return (
              <button
                key={styleKey}
                type="button"
                aria-pressed={active}
                onClick={() => setDraft(prev => ({ ...prev, mapStyle: styleKey }))}
                className={`min-h-[44px] px-3 rounded-lg text-[13px] font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] transition-[background-color,color] duration-150 ${
                  active
                    ? 'bg-[#7135B5] text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                    : 'text-[#3D2464] dark:text-[#DAB9FF]/85 hover:bg-[#A380FE]/15'
                }`}
              >
                {styleKey === 'street' ? 'Peta Jalan' : 'Citra Satelit'}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );

  const panelFooter = (
    <div className="grid grid-cols-2 gap-3 pt-4 border-t border-[#A380FE]/25 dark:border-[#7135B5]/40">
      <button
        type="button"
        onClick={handleResetAll}
        className="min-h-[44px] px-4 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#7135B5]/70 dark:border-[#A380FE]/70 text-[13px] sm:text-sm font-bold text-[#3D2464] dark:text-[#DAB9FF] hover:bg-[#EFE2FF] dark:hover:bg-[#261942] active:translate-y-[1px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] inline-flex items-center justify-center gap-2 cursor-pointer transition-[background-color,transform] duration-150"
      >
        <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">Reset Filter</span>
      </button>

      <button
        type="button"
        onClick={handleApply}
        className="min-h-[44px] px-4 rounded-xl bg-gradient-to-b from-[#8A4FD0] via-[#7135B5] to-[#582294] border border-[#DAB9FF]/45 text-[13px] sm:text-sm font-extrabold text-[#F5EEFF] shadow-[inset_0_1px_0_rgba(245,238,255,0.45),0_3px_0_#35105E,0_8px_20px_rgba(113,53,181,0.42)] hover:brightness-110 active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(245,238,255,0.25),0_1px_0_#35105E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] inline-flex items-center justify-center gap-2 cursor-pointer transition-[filter,transform,box-shadow] duration-150"
      >
        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">
          Terapkan{draftCount > 0 ? ` (${draftCount})` : ''}
        </span>
      </button>
    </div>
  );

  const canPortal = typeof document !== 'undefined';

  const desktopPopover =
    isOpen && !isCompactUI && popoverPos && canPortal
      ? createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-modal="false"
            aria-label="Panel Filter Monitoring Maps"
            style={{
              position: 'fixed',
              top: popoverPos.top,
              left: popoverPos.left,
              width: popoverPos.width,
              maxHeight: popoverPos.maxHeight
            }}
            className="z-[900] rounded-2xl bg-[#F5EEFF]/98 dark:bg-[#160D29]/98 backdrop-blur-xl border border-[#A380FE]/50 dark:border-[#7135B5]/75 shadow-[0_24px_56px_rgba(22,13,41,0.58),inset_0_1px_0_rgba(218,185,255,0.28)] p-4 flex flex-col"
          >
            <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-[#A380FE]/25 dark:border-[#7135B5]/40 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#7135B5] border border-[#DAB9FF]/45 text-[#F5EEFF] flex items-center justify-center shrink-0">
                  <Filter className="w-[18px] h-[18px]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-[15px] text-[#160D29] dark:text-[#F5EEFF] leading-tight">
                    Filter Monitoring Maps
                  </h2>
                  <p className="text-xs text-[#5B457A] dark:text-[#DAB9FF]/80 truncate mt-0.5">
                    {draftCount > 0 ? `${draftCount} kriteria dipilih` : 'Menampilkan semua data sesuai scope'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup panel filter"
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-[#7135B5]/70 dark:border-[#A380FE]/70 bg-[#F5EEFF] dark:bg-[#22123F] text-[#3D2464] dark:text-[#DAB9FF] hover:bg-[#7135B5] hover:text-[#F5EEFF] flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] shrink-0 transition-colors"
              >
                <X className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto pr-1 flex-1 min-h-0">{panelBody}</div>
            <div className="mt-4 shrink-0">{panelFooter}</div>
          </div>,
          document.body
        )
      : null;

  const mobileSheet =
    isOpen && isCompactUI && canPortal
      ? createPortal(
          <div className="fixed inset-0 z-[920] flex flex-col justify-end" role="presentation">
            <div
              className="absolute inset-0 bg-[#160D29]/72 backdrop-blur-xs"
              onClick={() => setIsOpen(false)}
              aria-hidden="true"
            />
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-modal="true"
              aria-label="Panel Filter Monitoring Maps"
              className="relative z-10 w-full max-h-[82dvh] rounded-t-3xl bg-[#F5EEFF] dark:bg-[#160D29] border-t border-[#A380FE]/55 shadow-[0_-18px_44px_rgba(22,13,41,0.68)] px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col overflow-x-hidden"
            >
              <div className="w-12 h-1.5 rounded-full bg-[#A380FE]/45 mx-auto mb-3 shrink-0" aria-hidden="true" />
              <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-[#A380FE]/25 dark:border-[#7135B5]/40 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#7135B5] border border-[#DAB9FF]/45 text-[#F5EEFF] flex items-center justify-center shrink-0">
                    <Filter className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display font-bold text-[15px] text-[#160D29] dark:text-[#F5EEFF] leading-tight">
                      Filter Monitoring Maps
                    </h2>
                    <p className="text-xs text-[#5B457A] dark:text-[#DAB9FF]/80 truncate mt-0.5">
                      {draftCount > 0 ? `${draftCount} kriteria dipilih` : 'Tekan Terapkan untuk memuat perubahan'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Tutup panel filter"
                  className="min-w-[44px] min-h-[44px] rounded-xl border border-[#7135B5]/70 dark:border-[#A380FE]/70 bg-[#F5EEFF] dark:bg-[#22123F] text-[#3D2464] dark:text-[#DAB9FF] hover:bg-[#7135B5] hover:text-[#F5EEFF] flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] shrink-0 transition-colors"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              <div className="overflow-y-auto flex-1 min-h-0 pr-0.5 pb-2">{panelBody}</div>
              <div className="mt-4 shrink-0 pb-1">{panelFooter}</div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={wrapperRef}
      className={
        iconOnly
          ? 'relative inline-flex items-center shrink-0'
          : 'inline-flex flex-wrap items-center gap-2 shrink-0 max-w-full min-w-0'
      }
    >
      {/* Primary MoraJaws Dark Purple Gloss Kebab Filter Button */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={activeCount > 0 ? `Filter peta, ${activeCount} filter aktif` : 'Filter peta'}
        title={activeCount > 0 ? `Filter peta (${activeCount} aktif)` : 'Filter peta'}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen(prev => !prev)}
        className={
          iconOnly
            ? `relative w-11 h-11 min-w-[44px] min-h-[44px] p-0 rounded-xl border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center shrink-0 cursor-pointer transition-[background,border-color,color,transform,box-shadow] duration-150 ${
                isOpen
                  ? 'bg-[#7135B5] bg-gradient-to-b from-[#884BD0]/95 via-[#7135B5] to-[#511E8A]/95 backdrop-blur-md border-[#DAB9FF]/80 text-[#F5EEFF] ring-2 ring-[#A380FE]/60 dark:ring-[#DAB9FF]/65 shadow-[inset_0_1px_0_rgba(218,185,255,0.52),0_3px_0_#2D1052,0_6px_18px_rgba(22,13,41,0.4)] hover:from-[#9559DC] hover:to-[#5C249C] hover:border-[#DAB9FF] active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(218,185,255,0.28),0_1px_0_#2D1052,0_4px_10px_rgba(22,13,41,0.28)]'
                  : 'bg-white/90 dark:bg-[#22123F]/90 backdrop-blur-md border-[#7135B5]/55 dark:border-[#A380FE]/60 text-[#7135B5] dark:text-[#DAB9FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2.5px_0_rgba(113,53,181,0.28),0_4px_12px_rgba(22,13,41,0.18)] dark:shadow-[inset_0_1px_0_rgba(218,185,255,0.14),0_2.5px_0_#160D29,0_6px_14px_rgba(11,5,24,0.38)] hover:bg-[#F5EEFF]/95 dark:hover:bg-[#2D1A52]/95 hover:border-[#7135B5] dark:hover:border-[#DAB9FF] hover:text-[#58149C] dark:hover:text-white active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_1px_0_rgba(113,53,181,0.28),0_2px_8px_rgba(22,13,41,0.16)] dark:active:shadow-[inset_0_1px_0_rgba(218,185,255,0.12),0_1px_0_#160D29,0_3px_8px_rgba(11,5,24,0.32)]'
              }`
            : 'min-h-[44px] px-4 rounded-xl bg-gradient-to-b from-[#884BD0] via-[#7135B5] to-[#511E8A] border border-[#A380FE]/70 text-[#F5EEFF] text-[13px] sm:text-sm font-bold tracking-[0.01em] shadow-[inset_0_1px_0_rgba(218,185,255,0.52),0_3px_0_#2D1052,0_8px_22px_rgba(113,53,181,0.38)] hover:from-[#9559DC] hover:to-[#5C249C] hover:border-[#DAB9FF] active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(218,185,255,0.28),0_1px_0_#2D1052,0_4px_12px_rgba(113,53,181,0.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-[background,border-color,transform,box-shadow] duration-150'
        }
      >
        <Filter className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
        {!iconOnly && <span>Filter</span>}
        {activeCount > 0 && (
          <span
            aria-hidden="true"
            className={
              iconOnly
                ? 'absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-[#160D29]/95 border border-[#DAB9FF]/80 text-[#DAB9FF] font-mono text-[10px] font-bold inline-flex items-center justify-center tabular-nums shadow-md pointer-events-none'
                : 'min-w-[22px] h-[22px] px-1.5 rounded-md bg-[#160D29]/90 border border-[#DAB9FF]/60 text-[#DAB9FF] font-mono text-[11px] font-bold inline-flex items-center justify-center tabular-nums'
            }
          >
            {activeCount}
          </span>
        )}
      </button>

      {!hideInlineSummary && (
        <MonitoringMapsActiveFilterBar
          appliedFilters={appliedFilters}
          onRemoveSummaryItem={onRemoveSummaryItem}
          onResetAll={handleResetAll}
          statusMeta={statusMeta}
          isLeaderMode={isLeaderMode}
          todayWIB={todayWIB}
          formatDateDisplay={formatDateDisplay}
        />
      )}

      {desktopPopover}
      {mobileSheet}
    </div>
  );
};

