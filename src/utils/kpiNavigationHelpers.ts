import type { UserRole, WOKpiFilterKey } from '../types/index.ts';
import { canAccessVerificationDesk, type Permission } from '../services/authService.ts';

export type KpiNavigationMode = 'same_page' | 'cross_menu' | 'aggregate_readonly';

export type KpiDrilldownTargetMenu =
  | 'tickets'
  | 'progress_dashboard'
  | 'wo_assignment'
  | 'verification_desk'
  | 'installer_tasks';

export const VERIFICATION_DESK_KPI_KEYS: ReadonlySet<WOKpiFilterKey> = new Set<WOKpiFilterKey>([
  'butuh_approval',
  'revision_rejected'
]);

/**
 * Resolves the canonical MODE B cross-menu navigation target for a KPI drilldown.
 * Preserves role RBAC boundaries and ensures Dispatch approval/revision KPIs route
 * directly to the Verification Desk when permitted.
 */
export function resolveCrossMenuKpiTarget(params: {
  role?: UserRole | string | null;
  filterKey: WOKpiFilterKey;
  hasPermission?: (permission: Permission) => boolean;
}): KpiDrilldownTargetMenu {
  const role = String(params.role || '').trim().toLowerCase();
  const { filterKey, hasPermission } = params;

  if (role === 'leader') {
    return filterKey === 'unassigned' ? 'wo_assignment' : 'progress_dashboard';
  }

  if (role === 'installer') {
    return 'installer_tasks';
  }

  if (
    role === 'dispatch' &&
    VERIFICATION_DESK_KPI_KEYS.has(filterKey) &&
    canAccessVerificationDesk(role, hasPermission)
  ) {
    return 'verification_desk';
  }

  return 'tickets';
}

/**
 * Pure check for whether a MODE A floating scroll-to-table button should be shown.
 * Floating buttons must only appear when enabled on a same-page KPI+table view,
 * while the target table is not yet visible, data is not loading, and no overlay hides bottom nav.
 */
export function shouldShowFloatingScrollToTable(params: {
  enabled: boolean;
  isTargetVisible: boolean;
  isLoading?: boolean;
  isOverlayHidden?: boolean;
}): boolean {
  return Boolean(
    params.enabled &&
      !params.isTargetVisible &&
      !params.isLoading &&
      !params.isOverlayHidden
  );
}

/**
 * Pure viewport visibility check used as fallback when IntersectionObserver is unavailable
 * and for deterministic unit testing.
 */
export function isTargetElementVisibleInViewport(
  rect: { top: number; bottom: number; height: number },
  viewportHeight: number,
  topMarginPx = 64,
  bottomMarginPx = 140
): boolean {
  if (viewportHeight <= 0 || rect.height <= 0) return false;
  const effectiveBottom = Math.max(topMarginPx + 40, viewportHeight - bottomMarginPx);
  // Target is considered visible when its header/top region has entered the usable viewport
  // or when the target spans across the usable viewport window.
  return rect.top < effectiveBottom && rect.bottom > topMarginPx + 60;
}

/**
 * Checks whether a KPI drilldown key is supported by Dispatch Verification Desk queue filters.
 */
export function mapKpiDrilldownToVerificationQueueFilter(
  filterKey?: WOKpiFilterKey | null
): 'all' | 'revision' | null {
  if (filterKey === 'butuh_approval') return 'all';
  if (filterKey === 'revision_rejected') return 'revision';
  return null;
}

/**
 * Canonical menu-to-KPI navigation mode registry used for documentation consistency and tests.
 */
export const MENU_KPI_NAVIGATION_MODES: Readonly<Record<string, KpiNavigationMode>> = {
  dashboard: 'cross_menu',
  installer_dashboard: 'cross_menu',
  progress_dashboard: 'same_page',
  wo_assignment: 'same_page',
  overdue_wo: 'same_page',
  verification_desk: 'same_page',
  contractor_recap: 'aggregate_readonly',
  sla_monitoring: 'aggregate_readonly'
};
