import React, { useEffect, useId, useRef, useState } from 'react';
import { Calendar, Check, Layers, MapPin, RotateCcw, Shield, Users, X } from 'lucide-react';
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
export const KebabFilterIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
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
}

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
  disabled = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState<MonitoringMapsFilterValues>(appliedFilters);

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

  // Close desktop popover on outside pointer click
  useEffect(() => {
    if (!isOpen || isCompactUI) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (wrapperRef.current && wrapperRef.current.contains(target)) return;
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

  const statusLabels = Object.fromEntries(
    Object.entries(statusMeta).map(([key, val]) => [key, val.label])
  ) as Record<WoMapStatusBucket, string>;

  const activeCount = countActiveMonitoringFilters(appliedFilters, { isLeaderMode, todayWIB });
  const draftCount = countActiveMonitoringFilters(draft, { isLeaderMode, todayWIB });
  const activeSummary: ActiveFilterSummaryItem[] = buildActiveFilterSummary(appliedFilters, {
    isLeaderMode,
    todayWIB,
    statusLabels,
    formatDate: formatDateDisplay
  });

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
    'w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#A380FE]/35 dark:border-[#7135B5]/55 text-xs font-semibold text-[#160D29] dark:text-[#F5EEFF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DAB9FF] transition-colors';

  const labelClassName =
    'block text-[11px] font-bold text-[#3D2464] dark:text-[#DAB9FF] mb-1';

  const panelBody = (
    <div className="space-y-4">
      {/* A. ORGANISASI */}
      <section aria-label="Filter Organisasi" className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#7135B5] dark:text-[#A380FE] border-b border-[#A380FE]/20 dark:border-[#7135B5]/35 pb-1.5">
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>Organisasi</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
            <div className="sm:col-span-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F5EEFF] dark:bg-[#22123F] border border-[#A380FE]/30 text-[11px] font-semibold text-[#3D2464] dark:text-[#DAB9FF]">
              <Shield className="w-3.5 h-3.5 shrink-0 text-[#7135B5] dark:text-[#A380FE]" />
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
      <section aria-label="Filter Operasional" className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#7135B5] dark:text-[#A380FE] border-b border-[#A380FE]/20 dark:border-[#7135B5]/35 pb-1.5">
          <MapPin className="w-3.5 h-3.5 shrink-0" />
          <span>Operasional</span>
        </div>

        <div className="space-y-2.5">
          <div>
            <span id={`${baseFieldId}-online-label`} className={labelClassName}>
              Status Teknisi
            </span>
            <div
              role="group"
              aria-labelledby={`${baseFieldId}-online-label`}
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#A380FE]/25 dark:border-[#7135B5]/40"
            >
              {ONLINE_STATUS_OPTIONS.map(opt => {
                const active = draft.techOnlineFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft(prev => ({ ...prev, techOnlineFilter: opt.value }))}
                    className={`min-h-[44px] sm:min-h-[34px] px-2 rounded-lg text-xs font-bold transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] ${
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
      <section aria-label="Filter Waktu" className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#7135B5] dark:text-[#A380FE] border-b border-[#A380FE]/20 dark:border-[#7135B5]/35 pb-1.5">
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span>Waktu</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-2">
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
              className={`${selectClassName} disabled:opacity-50`}
            />
          </div>

          <button
            type="button"
            aria-pressed={draft.showAllDates}
            onClick={() => setDraft(prev => ({ ...prev, showAllDates: !prev.showAllDates }))}
            className={`min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] transition-[background-color,border-color,color] duration-150 ${
              draft.showAllDates
                ? 'bg-[#7135B5] border-[#DAB9FF]/60 text-[#F5EEFF] shadow-[0_2px_0_#35105E]'
                : 'bg-[#F5EEFF] dark:bg-[#160D29] border-[#A380FE]/35 dark:border-[#7135B5]/55 text-[#3D2464] dark:text-[#DAB9FF] hover:border-[#A380FE]'
            }`}
          >
            {draft.showAllDates ? 'Semua Tanggal: Aktif' : 'Semua Tanggal'}
          </button>
        </div>
      </section>

      {/* D. PETA */}
      <section aria-label="Filter Layer Peta" className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#7135B5] dark:text-[#A380FE] border-b border-[#A380FE]/20 dark:border-[#7135B5]/35 pb-1.5">
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>Peta</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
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
                className={`min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] transition-[background-color,border-color,color] duration-150 ${
                  active
                    ? 'bg-[#7135B5]/15 dark:bg-[#7135B5]/35 border-[#7135B5] dark:border-[#A380FE] text-[#3D2464] dark:text-[#F5EEFF]'
                    : 'bg-[#F5EEFF]/60 dark:bg-[#160D29]/70 border-[#A380FE]/25 dark:border-[#3D2464] text-[#5B457A] dark:text-[#CABDE8]/75'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-[#7135B5] border-[#DAB9FF]/70 text-[#F5EEFF]'
                      : 'border-[#A380FE]/40 bg-transparent'
                  }`}
                >
                  {active && <Check className="w-3 h-3" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#A380FE]/25 dark:border-[#7135B5]/40">
          {(['street', 'satellite'] as const).map(styleKey => {
            const active = draft.mapStyle === styleKey;
            return (
              <button
                key={styleKey}
                type="button"
                aria-pressed={active}
                onClick={() => setDraft(prev => ({ ...prev, mapStyle: styleKey }))}
                className={`min-h-[44px] sm:min-h-[34px] px-2 rounded-lg text-xs font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] transition-[background-color,color] duration-150 ${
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
    <div className="flex items-center gap-2.5 pt-3 border-t border-[#A380FE]/25 dark:border-[#7135B5]/40">
      <button
        type="button"
        onClick={handleResetAll}
        className="min-h-[44px] px-4 rounded-xl bg-[#F5EEFF] dark:bg-[#160D29] border border-[#A380FE]/45 dark:border-[#7135B5]/65 text-xs font-bold text-[#3D2464] dark:text-[#DAB9FF] hover:bg-[#EFE2FF] dark:hover:bg-[#261942] active:translate-y-[1px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-[background-color,transform] duration-150"
      >
        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
        <span className="whitespace-nowrap">Reset Filter</span>
      </button>

      <button
        type="button"
        onClick={handleApply}
        className="flex-1 min-h-[44px] px-4 rounded-xl bg-gradient-to-b from-[#8A4FD0] via-[#7135B5] to-[#582294] border border-[#DAB9FF]/45 text-xs font-extrabold text-[#F5EEFF] shadow-[inset_0_1px_0_rgba(245,238,255,0.45),0_3px_0_#35105E,0_8px_20px_rgba(113,53,181,0.42)] hover:brightness-110 active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(245,238,255,0.25),0_1px_0_#35105E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-[filter,transform,box-shadow] duration-150"
      >
        <Check className="w-4 h-4 shrink-0" />
        <span className="whitespace-nowrap">
          Terapkan{draftCount > 0 ? ` (${draftCount})` : ''}
        </span>
      </button>
    </div>
  );

  return (
    <div ref={wrapperRef} className="relative inline-flex flex-wrap items-center gap-2 max-w-full min-w-0">
      {/* Primary MoraJaws Dark Purple Gloss Kebab Filter Button */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={activeCount > 0 ? `Filter peta, ${activeCount} filter aktif` : 'Filter peta'}
        aria-expanded={isOpen}
        aria-controls={panelId}
        aria-pressed={isOpen}
        onClick={() => setIsOpen(prev => !prev)}
        className="min-h-[44px] sm:min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-gradient-to-b from-[#884BD0] via-[#7135B5] to-[#511E8A] border border-[#A380FE]/70 text-[#F5EEFF] text-xs font-extrabold tracking-wide shadow-[inset_0_1px_0_rgba(218,185,255,0.52),0_3px_0_#2D1052,0_8px_22px_rgba(113,53,181,0.38)] hover:from-[#9559DC] hover:to-[#5C249C] hover:border-[#DAB9FF] active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(218,185,255,0.28),0_1px_0_#2D1052,0_4px_12px_rgba(113,53,181,0.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-[background,border-color,transform,box-shadow] duration-150"
      >
        <KebabFilterIcon className="w-4 h-4 text-[#F5EEFF] shrink-0" />
        <span>Filter</span>
        {activeCount > 0 && (
          <span
            aria-hidden="true"
            className="min-w-[20px] h-5 px-1.5 rounded-md bg-[#160D29]/90 border border-[#DAB9FF]/60 text-[#DAB9FF] font-mono text-[10.5px] font-extrabold inline-flex items-center justify-center tabular-nums"
          >
            {activeCount}
          </span>
        )}
      </button>

      {/* Active Filter Summary */}
      {activeSummary.length > 0 && (
        <div
          role="region"
          aria-label="Ringkasan filter aktif"
          className="flex flex-wrap items-center gap-1.5 text-[11px] max-w-full min-w-0"
        >
          {activeSummary.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => onRemoveSummaryItem(item.id)}
              title={`Hapus filter ${item.label}: ${item.value}`}
              className="min-h-[44px] sm:min-h-[30px] px-2.5 sm:px-2 rounded-lg bg-[#F5EEFF] dark:bg-[#22123F] border border-[#A380FE]/40 dark:border-[#7135B5]/60 text-[#3D2464] dark:text-[#DAB9FF] font-semibold inline-flex items-center gap-1 hover:border-[#DAB9FF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#DAB9FF] cursor-pointer max-w-[220px]"
            >
              <span className="truncate">
                <span className="opacity-75">{item.label}:</span> {item.value}
              </span>
              <X className="w-3 h-3 shrink-0 opacity-80" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={handleResetAll}
            className="min-h-[44px] sm:min-h-[30px] px-2.5 sm:px-2 text-[11px] font-bold text-[#7135B5] dark:text-[#DAB9FF] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#DAB9FF] cursor-pointer whitespace-nowrap"
          >
            Reset Semua
          </button>
        </div>
      )}

      {/* Desktop Floating Popover */}
      {isOpen && !isCompactUI && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-label="Panel Filter Monitoring Maps"
          className="absolute right-0 top-[calc(100%+10px)] z-[850] w-[470px] max-w-[calc(100vw-2rem)] rounded-2xl bg-[#F5EEFF]/96 dark:bg-[#160D29]/96 backdrop-blur-xl border border-[#A380FE]/45 dark:border-[#7135B5]/70 shadow-[0_24px_56px_rgba(22,13,41,0.52),inset_0_1px_0_rgba(218,185,255,0.28)] p-4 flex flex-col max-h-[min(78vh,680px)]"
        >
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#A380FE]/25 dark:border-[#7135B5]/40">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#7135B5] border border-[#DAB9FF]/45 text-[#F5EEFF] flex items-center justify-center shrink-0">
                <KebabFilterIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display font-extrabold text-sm text-[#160D29] dark:text-[#F5EEFF] leading-tight">
                  Filter Monitoring Maps
                </h2>
                <p className="text-[11px] text-[#5B457A] dark:text-[#DAB9FF]/75 truncate">
                  {draftCount > 0 ? `${draftCount} kriteria dipilih` : 'Menampilkan semua data sesuai scope'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Tutup panel filter"
              className="w-9 h-9 rounded-xl border border-[#A380FE]/30 dark:border-[#7135B5]/55 bg-[#F5EEFF] dark:bg-[#22123F] text-[#3D2464] dark:text-[#DAB9FF] hover:bg-[#7135B5] hover:text-white flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="overflow-y-auto pr-1 flex-1 min-h-0">{panelBody}</div>
          <div className="mt-3 shrink-0">{panelFooter}</div>
        </div>
      )}

      {/* Mobile Bottom Sheet */}
      {isOpen && isCompactUI && (
        <div className="fixed inset-0 z-[920] flex flex-col justify-end" role="presentation">
          <div
            className="absolute inset-0 bg-[#160D29]/70 backdrop-blur-xs"
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-modal="true"
            aria-label="Panel Filter Monitoring Maps"
            className="relative z-10 w-full max-h-[82dvh] rounded-t-3xl bg-[#F5EEFF] dark:bg-[#160D29] border-t border-[#A380FE]/55 shadow-[0_-18px_44px_rgba(22,13,41,0.65)] px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col overflow-x-hidden"
          >
            <div className="w-12 h-1.5 rounded-full bg-[#A380FE]/45 mx-auto mb-3 shrink-0" aria-hidden="true" />
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#A380FE]/25 dark:border-[#7135B5]/40 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#7135B5] border border-[#DAB9FF]/45 text-[#F5EEFF] flex items-center justify-center shrink-0">
                  <KebabFilterIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display font-extrabold text-sm text-[#160D29] dark:text-[#F5EEFF] leading-tight">
                    Filter Monitoring Maps
                  </h2>
                  <p className="text-[11px] text-[#5B457A] dark:text-[#DAB9FF]/80 truncate">
                    {draftCount > 0 ? `${draftCount} kriteria dipilih` : 'Tekan Terapkan untuk memuat perubahan'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup panel filter"
                className="min-w-[44px] min-h-[44px] rounded-xl border border-[#A380FE]/40 dark:border-[#7135B5]/65 bg-[#F5EEFF] dark:bg-[#22123F] text-[#3D2464] dark:text-[#DAB9FF] hover:bg-[#7135B5] hover:text-white flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DAB9FF] shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 min-h-0 pr-0.5 pb-2">{panelBody}</div>
            <div className="mt-3 shrink-0 pb-2">{panelFooter}</div>
          </div>
        </div>
      )}
    </div>
  );
};
