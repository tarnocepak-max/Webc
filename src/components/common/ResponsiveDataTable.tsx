import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, CheckSquare, Square } from 'lucide-react';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { ActionDropdownMenu, DropdownActionItem } from './ActionDropdownMenu';
import { EmptyState, EmptyStateProps } from './EmptyState';
import { LoadingSkeleton } from './LoadingSkeleton';
import { PaginationBar, PaginationBarProps } from './PaginationBar';
import {
  CategoryOptionItem,
  HeaderCategoryDropdown,
  HeaderDateSortFilterPopover,
  HeaderSearchPopover,
  HeaderSortButton,
  TableResetFilterButton
} from './InteractiveTableHeader';

export type ResponsiveColumnHeaderControl =
  | {
      kind: 'search';
      value: string;
      onChange: (val: string) => void;
      placeholder?: string;
      testId?: string;
    }
  | {
      kind: 'select';
      value: string;
      defaultValue?: string;
      allLabel?: string;
      options: CategoryOptionItem[];
      onChange: (val: string) => void;
      testId?: string;
    }
  | {
      kind: 'date';
      exactDate: string;
      dateFrom: string;
      dateTo: string;
      onChangeDates: (next: { exactDate: string; dateFrom: string; dateTo: string }) => void;
      supportsExactDate?: boolean;
      testId?: string;
    }
  | {
      kind: 'custom';
      render: () => React.ReactNode;
    };

export interface ResponsiveColumn<T> {
  key: string;
  label: string;
  /** Renders cell in Desktop/Tablet table */
  render: (row: T, index: number) => React.ReactNode;
  /** Optional mobile card rendering override (falls back to `render`) */
  renderMobile?: (row: T, index: number) => React.ReactNode;
  /** Primary fields appear on top of mobile priority card; secondary move into expandable detail */
  priority?: 'primary' | 'secondary' | 'hidden_mobile';
  align?: 'left' | 'center' | 'right';
  sortable?: boolean;
  /** Embedded header search / category dropdown / date popover */
  headerControl?: ResponsiveColumnHeaderControl;
  thClassName?: string;
  tdClassName?: string;
  /** Applied cleanly inside desktop table without breaking mobile */
  widthClass?: string;
  numeric?: boolean;
}

export interface ResponsiveDataTableProps<T> {
  data: T[];
  columns: ResponsiveColumn<T>[];
  getRowKey: (row: T, index: number) => string;
  /** Loading state */
  isLoading?: boolean;
  /** Empty state configuration */
  emptyState?: Omit<EmptyStateProps, 'compact'>;
  /** Sorting */
  sortKey?: string | null;
  sortDirection?: 'asc' | 'desc' | null;
  onSort?: (key: string) => void;
  /** Selection */
  selectable?: boolean;
  selectedKeys?: Set<string>;
  onToggleSelect?: (key: string) => void;
  onToggleSelectAll?: () => void;
  /** Contextual selection toolbar shown when >= 1 rows selected */
  selectionToolbar?: React.ReactNode;
  /** Compact reset filter control */
  activeFilterCount?: number;
  onResetFilters?: () => void;
  resetLabel?: string;
  /** Optional extra top-right inline action slot (e.g. Export button) */
  headerActions?: React.ReactNode;
  /** Mobile Priority Card configuration */
  mobileTitle: (row: T) => React.ReactNode;
  mobileSubtitle?: (row: T) => React.ReactNode;
  mobileStatus?: (row: T) => React.ReactNode;
  /** Row interaction & actions */
  onRowClick?: (row: T) => void;
  getRowActions?: (row: T) => DropdownActionItem[];
  getRowActionLabel?: (row: T) => string;
  allowDestructiveRowActions?: boolean;
  renderDesktopActions?: (row: T) => React.ReactNode;
  desktopActionHeader?: string;
  /** Keep desktop action column pinned on the right edge (default true for backward compatibility) */
  stickyActions?: boolean;
  /** Optional class override for desktop action column header/cells (e.g. min-w-[160px]) */
  actionThClassName?: string;
  actionTdClassName?: string;
  /** Show subtle right-edge gradient hint when horizontal scroll remains */
  showHorizontalScrollFade?: boolean;
  /** Desktop sticky header & max-height scroll container */
  stickyHeader?: boolean;
  maxTableHeightClass?: string;
  /** Pagination bar below table/cards */
  pagination?: PaginationBarProps;
  /** Row className override */
  getRowClassName?: (row: T, index: number) => string;
  /** Force cards or table regardless of breakpoint */
  layoutMode?: 'auto' | 'table' | 'cards';
  className?: string;
}

export function ResponsiveDataTable<T>({
  data,
  columns,
  getRowKey,
  isLoading = false,
  emptyState,
  sortKey,
  sortDirection,
  onSort,
  selectable = false,
  selectedKeys,
  onToggleSelect,
  onToggleSelectAll,
  selectionToolbar,
  activeFilterCount = 0,
  onResetFilters,
  resetLabel = 'Reset Search/Filter',
  headerActions,
  mobileTitle,
  mobileSubtitle,
  mobileStatus,
  onRowClick,
  getRowActions,
  getRowActionLabel,
  allowDestructiveRowActions = false,
  renderDesktopActions,
  desktopActionHeader = 'ACTION',
  stickyActions = true,
  actionThClassName = '',
  actionTdClassName = '',
  showHorizontalScrollFade = false,
  stickyHeader = true,
  maxTableHeightClass = 'max-h-[600px]',
  pagination,
  getRowClassName,
  layoutMode = 'auto',
  className = ''
}: ResponsiveDataTableProps<T>) {
  const { isCompactUI } = useResponsiveViewport();
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [hasMoreRightScroll, setHasMoreRightScroll] = useState(false);

  const useCardLayout = layoutMode === 'cards' || (layoutMode === 'auto' && isCompactUI);

  useEffect(() => {
    if (useCardLayout || !showHorizontalScrollFade) {
      setHasMoreRightScroll(false);
      return;
    }
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateScrollFade = () => {
      const remaining = el.scrollWidth - el.clientWidth - el.scrollLeft;
      setHasMoreRightScroll(remaining > 4);
    };

    updateScrollFade();
    el.addEventListener('scroll', updateScrollFade, { passive: true });
    window.addEventListener('resize', updateScrollFade);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollFade);
      observer.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', updateScrollFade);
      window.removeEventListener('resize', updateScrollFade);
      observer?.disconnect();
    };
  }, [useCardLayout, showHorizontalScrollFade, data.length, columns.length]);

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const renderColumnHeader = (col: ResponsiveColumn<T>) => {
    const isSorted = sortKey === col.key && Boolean(sortDirection);
    const activeDir = isSorted && sortDirection ? sortDirection : null;
    const cycleSort = col.sortable && onSort ? () => onSort(col.key) : undefined;
    const ctrl = col.headerControl;

    if (ctrl) {
      if (ctrl.kind === 'search') {
        return (
          <HeaderSearchPopover
            label={col.label}
            value={ctrl.value}
            onChange={ctrl.onChange}
            placeholder={ctrl.placeholder}
            testId={ctrl.testId}
            sortActive={isSorted}
            sortDir={activeDir}
            onCycleSort={cycleSort}
          />
        );
      }
      if (ctrl.kind === 'select') {
        return (
          <HeaderCategoryDropdown
            label={col.label}
            value={ctrl.value}
            defaultValue={ctrl.defaultValue}
            allLabel={ctrl.allLabel}
            options={ctrl.options}
            onChange={ctrl.onChange}
            testId={ctrl.testId}
            sortActive={isSorted}
            sortDir={activeDir}
            onCycleSort={cycleSort}
          />
        );
      }
      if (ctrl.kind === 'date') {
        return (
          <HeaderDateSortFilterPopover
            label={col.label}
            sortActive={isSorted}
            sortDir={activeDir}
            onCycleSort={cycleSort || (() => {})}
            exactDate={ctrl.exactDate}
            dateFrom={ctrl.dateFrom}
            dateTo={ctrl.dateTo}
            onChangeDates={ctrl.onChangeDates}
            supportsExactDate={ctrl.supportsExactDate}
            testId={ctrl.testId}
          />
        );
      }
      if (ctrl.kind === 'custom') {
        return ctrl.render();
      }
    }

    if (cycleSort) {
      return (
        <HeaderSortButton
          label={col.label}
          sortActive={isSorted}
          sortDir={activeDir}
          onCycleSort={cycleSort}
        />
      );
    }

    return <span>{col.label}</span>;
  };

  if (isLoading) {
    return <LoadingSkeleton variant={useCardLayout ? 'cards' : 'table'} rows={5} className={className} />;
  }

  const interactiveCols = columns.filter(c => Boolean(c.headerControl) || (c.sortable && Boolean(onSort)));
  const primaryColumns = columns.filter(c => c.priority === 'primary');
  const secondaryColumns = columns.filter(c => c.priority !== 'primary' && c.priority !== 'hidden_mobile');
  const hasActionsColumn = Boolean(renderDesktopActions || getRowActions);
  const allSelected =
    selectable && selectedKeys && data.length > 0 && data.every((row, idx) => selectedKeys.has(getRowKey(row, idx)));

  const hasTopBar = Boolean(selectionToolbar || (onResetFilters && activeFilterCount > 0) || headerActions);

  return (
    <div className={`space-y-2.5 ${className}`}>
      {hasTopBar && (
        <div className="space-y-2">
          {((onResetFilters && activeFilterCount > 0) || headerActions) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {onResetFilters && (
                  <TableResetFilterButton
                    activeCount={activeFilterCount}
                    onReset={onResetFilters}
                    label={resetLabel}
                  />
                )}
              </div>
              {headerActions && <div className="flex flex-wrap items-center gap-2">{headerActions}</div>}
            </div>
          )}
          {selectionToolbar}
        </div>
      )}

      <div className="bg-white/88 dark:bg-[#160D29] backdrop-blur-xl border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl shadow-[0_12px_28px_-10px_rgba(var(--theme-text-rgb),0.08)] dark:shadow-[0_12px_28px_-10px_rgba(8,3,20,0.6)] overflow-hidden">
        {useCardLayout ? (
          /* MOBILE PRIORITY CARDS WITH HEADER FILTER/SORT STRIP & EXPANDABLE DETAILS */
          <div className="p-3 space-y-2.5 bg-[var(--theme-bg)]/80 dark:bg-[#110824]">
            {interactiveCols.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {interactiveCols.map(col => (
                  <div
                    key={col.key}
                    className="shrink-0 inline-flex items-center px-2 py-1 rounded-xl bg-white/95 dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] text-[10.5px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CABDE8]"
                  >
                    {renderColumnHeader(col)}
                  </div>
                ))}
              </div>
            )}

            {selectable && onToggleSelectAll && data.length > 0 && (
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] text-xs">
                <button
                  type="button"
                  onClick={onToggleSelectAll}
                  className="inline-flex items-center gap-2 font-bold text-[var(--theme-primary)] dark:text-[#DAB9FF] min-h-[40px] px-1 cursor-pointer"
                >
                  {allSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 opacity-70" />}
                  <span>{allSelected ? 'Batalkan Pilih Semua' : 'Pilih Semua Halaman Ini'}</span>
                </button>
                <span className="font-mono text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#A79BC0] tabular-nums">
                  {selectedKeys?.size || 0} dipilih
                </span>
              </div>
            )}

            {data.length === 0 ? (
              <EmptyState
                compact
                title={emptyState?.title || 'Belum ada data ditemukan'}
                description={emptyState?.description || 'Ubah filter pada header atau reset pencarian untuk melihat data.'}
                actionLabel={emptyState?.actionLabel || (onResetFilters && activeFilterCount > 0 ? resetLabel : undefined)}
                onAction={emptyState?.onAction || (onResetFilters && activeFilterCount > 0 ? onResetFilters : undefined)}
                secondaryAction={emptyState?.secondaryAction}
                icon={emptyState?.icon}
              />
            ) : (
              data.map((row, index) => {
                const key = getRowKey(row, index);
                const isSelected = Boolean(selectedKeys?.has(key));
                const isExpanded = Boolean(expandedKeys[key]);
                const actions = getRowActions ? getRowActions(row) : [];

                return (
                  <article
                    key={key}
                    onClick={() => onRowClick?.(row)}
                    className={`bg-white/95 dark:bg-[#1E1238] rounded-xl border p-3.5 transition-all space-y-3 ${
                      isSelected
                        ? 'border-[var(--theme-primary)] dark:border-[#A380FE] ring-2 ring-[var(--theme-primary)]/20 dark:ring-[#A380FE]/30 dark:bg-[#2A1752]'
                        : 'border-[var(--theme-border)] dark:border-[#35105E]'
                    } ${onRowClick ? 'cursor-pointer active:scale-[0.995]' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {selectable && onToggleSelect && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              onToggleSelect(key);
                            }}
                            aria-label="Pilih item"
                            className="min-w-[44px] min-h-[44px] -ml-1.5 -mt-1.5 flex items-center justify-center text-[var(--theme-primary)] dark:text-[#DAB9FF] cursor-pointer shrink-0"
                          >
                            {isSelected ? <CheckSquare className="w-4.5 h-4.5" /> : <Square className="w-4.5 h-4.5 opacity-60" />}
                          </button>
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-bold text-xs sm:text-sm text-[var(--theme-text-primary)] dark:text-white leading-snug break-words">
                            {mobileTitle(row)}
                          </div>
                          {mobileSubtitle && (
                            <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-snug break-words">
                              {mobileSubtitle(row)}
                            </div>
                          )}
                          {mobileStatus && <div className="pt-0.5 flex flex-wrap gap-1.5">{mobileStatus(row)}</div>}
                        </div>
                      </div>

                      {actions.length > 0 && (
                        <ActionDropdownMenu
                          actions={actions}
                          size="md"
                          triggerLabel={getRowActionLabel ? getRowActionLabel(row) : 'Menu Aksi'}
                          allowDestructive={allowDestructiveRowActions}
                        />
                      )}
                    </div>

                    {primaryColumns.length > 0 && (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#35105E] text-xs">
                        {primaryColumns.map(col => (
                          <div key={col.key} className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                              {col.label}
                            </div>
                            <div className={`mt-0.5 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] font-medium break-words ${col.numeric ? 'font-mono tabular-nums' : ''}`}>
                              {col.renderMobile ? col.renderMobile(row, index) : col.render(row, index)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {secondaryColumns.length > 0 && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            toggleExpand(key);
                          }}
                          aria-expanded={isExpanded}
                          className="w-full min-h-[42px] px-3 py-1.5 rounded-lg bg-[var(--theme-surface-soft)] dark:bg-[#241345] hover:bg-[var(--theme-primary-softer)] dark:hover:bg-[#311A5E] border border-[var(--theme-border)] dark:border-[#4B386B] flex items-center justify-between text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] cursor-pointer transition-colors"
                        >
                          <span>{isExpanded ? 'Tutup Detail Tambahan' : `Lihat ${secondaryColumns.length} Detail Lainnya`}</span>
                          {isExpanded ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                        </button>

                        {isExpanded && (
                          <div className="mt-2.5 pt-2.5 border-t border-dashed border-[var(--theme-border)] dark:border-[#35105E] grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
                            {secondaryColumns.map(col => (
                              <div key={col.key} className="min-w-0">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                                  {col.label}
                                </div>
                                <div className={`mt-0.5 text-[var(--theme-text-primary)] dark:text-[#F5EEFF] break-words ${col.numeric ? 'font-mono tabular-nums' : ''}`}>
                                  {col.renderMobile ? col.renderMobile(row, index) : col.render(row, index)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        ) : (
          /* DESKTOP & TABLET STICKY-HEADER INTERACTIVE TABLE */
          <div className="relative">
            <div
              ref={scrollContainerRef}
              className={`overflow-x-auto [-webkit-overflow-scrolling:touch] ${maxTableHeightClass}`}
            >
              <table className="w-full text-left border-collapse text-xs mj-zebra-table">
                <thead
                  className={`${
                    stickyHeader ? 'sticky top-0 z-10' : ''
                  } bg-[var(--theme-bg-secondary)] dark:bg-[#22123F] text-[11px] font-bold text-[var(--theme-text-secondary)] dark:text-[#CABDE8] uppercase tracking-wide border-b border-[var(--theme-border)] dark:border-[#35105E]`}
                >
                  <tr>
                    {selectable && (
                      <th className="py-2.5 px-3 w-10 text-center">
                        <button
                          type="button"
                          onClick={onToggleSelectAll}
                          aria-label="Pilih semua baris"
                          className="text-[var(--theme-primary)] dark:text-[#DAB9FF] cursor-pointer inline-flex items-center justify-center"
                        >
                          {allSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 opacity-70" />}
                        </button>
                      </th>
                    )}
                    {columns.map(col => {
                      const alignClass =
                        col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left';

                      return (
                        <th
                          key={col.key}
                          className={`py-2.5 px-3 whitespace-nowrap ${alignClass} ${col.widthClass || ''} ${col.thClassName || ''}`}
                        >
                          {renderColumnHeader(col)}
                        </th>
                      );
                    })}
                    {hasActionsColumn && (
                      <th
                        className={`py-2.5 px-3 text-right whitespace-nowrap ${
                          stickyActions
                            ? 'sticky right-0 z-20 bg-[var(--theme-bg-secondary)] dark:bg-[#22123F] shadow-[-4px_0_6px_-2px_rgba(var(--theme-text-rgb),0.05)] dark:shadow-[-4px_0_6px_-2px_rgba(8,3,20,0.45)]'
                            : ''
                        } ${actionThClassName}`}
                      >
                        {desktopActionHeader}
                      </th>
                    )}
                  </tr>
                </thead>
              <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#2D1754]">
                {data.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length + (selectable ? 1 : 0) + (hasActionsColumn ? 1 : 0)}
                      className="p-6"
                    >
                      <EmptyState
                        compact
                        title={emptyState?.title || 'Belum ada data ditemukan'}
                        description={emptyState?.description || 'Ubah filter pada header kolom atau reset pencarian.'}
                        actionLabel={
                          emptyState?.actionLabel || (onResetFilters && activeFilterCount > 0 ? resetLabel : undefined)
                        }
                        onAction={
                          emptyState?.onAction || (onResetFilters && activeFilterCount > 0 ? onResetFilters : undefined)
                        }
                        secondaryAction={emptyState?.secondaryAction}
                        icon={emptyState?.icon}
                      />
                    </td>
                  </tr>
                ) : (
                  data.map((row, index) => {
                    const key = getRowKey(row, index);
                    const isSelected = Boolean(selectedKeys?.has(key));
                    const actions = getRowActions ? getRowActions(row) : [];

                    return (
                      <tr
                        key={key}
                        onClick={() => onRowClick?.(row)}
                        className={`transition-colors hover:bg-[var(--theme-primary-softer)]/65 dark:hover:bg-[#261442]/85 ${
                          isSelected
                            ? 'bg-[var(--theme-primary-soft)]/70 dark:bg-[#35105E]/50'
                            : 'bg-white odd:bg-white even:bg-[var(--theme-surface-soft)] dark:bg-[#160D29] dark:odd:bg-[#160D29] dark:even:bg-[#1B1033]'
                        } ${onRowClick ? 'cursor-pointer' : ''} ${getRowClassName ? getRowClassName(row, index) : ''}`}
                      >
                        {selectable && (
                          <td
                            className="py-2.5 px-3 text-center"
                            onClick={e => {
                              e.stopPropagation();
                              onToggleSelect?.(key);
                            }}
                          >
                            <button
                              type="button"
                              aria-label="Pilih baris"
                              className="text-[var(--theme-primary)] dark:text-[#DAB9FF] cursor-pointer inline-flex items-center justify-center"
                            >
                              {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 opacity-60" />}
                            </button>
                          </td>
                        )}
                        {columns.map(col => {
                          const alignClass =
                            col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left';
                          return (
                            <td
                              key={col.key}
                              className={`py-2.5 px-3 ${alignClass} ${col.numeric ? 'font-mono tabular-nums' : ''} ${
                                col.tdClassName || ''
                              }`}
                            >
                              {col.render(row, index)}
                            </td>
                          );
                        })}
                        {hasActionsColumn && (
                          <td
                            className={`py-2.5 px-3 text-right whitespace-nowrap ${
                              stickyActions
                                ? 'sticky right-0 z-10 bg-inherit shadow-[-4px_0_6px_-2px_rgba(var(--theme-text-rgb),0.04)] dark:shadow-[-4px_0_6px_-2px_rgba(8,3,20,0.4)]'
                                : ''
                            } ${actionTdClassName}`}
                            onClick={e => e.stopPropagation()}
                          >
                            {renderDesktopActions ? (
                              renderDesktopActions(row)
                            ) : (
                              <ActionDropdownMenu
                                actions={actions}
                                size="sm"
                                triggerLabel={getRowActionLabel ? getRowActionLabel(row) : 'Menu Aksi'}
                                allowDestructive={allowDestructiveRowActions}
                              />
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
              </table>
            </div>
            {showHorizontalScrollFade && hasMoreRightScroll && (
              <div
                aria-hidden="true"
                data-testid="table-scroll-fade-right"
                className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white/95 via-white/50 to-transparent dark:from-[#160D29]/95 dark:via-[#160D29]/50 dark:to-transparent z-20"
              />
            )}
          </div>
        )}

        {pagination && <PaginationBar {...pagination} />}
      </div>
    </div>
  );
}
