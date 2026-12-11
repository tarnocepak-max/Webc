import { normalizeRoleIdentifier } from '../constants/roleNavigationLayout';
import { isRemovedScheduleMenu } from './navigationDocSanitizer';

export const ACTIVE_TAB_STORAGE_PREFIX = 'morajaws_active_tab_';

export const INSTALLER_ALLOWED_LANDING_TABS: readonly string[] = [
  'installer_dashboard',
  'installer_portal',
  'installer_tasks',
  'installer_whatsapp',
  'whatsapp',
  'installer_chat',
  'live_chat',
  'contact_centre',
  'my_profile'
];

export type PostLoginLandingTab = 'dashboard' | 'installer_dashboard';

/**
 * Fase 1A post-login landing page per role:
 * - super_admin, dispatch, leader -> 'dashboard' (renders Dashboard Leader for leader)
 * - installer -> 'installer_dashboard'
 */
export function resolvePostLoginLandingTab(role?: string | null): PostLoginLandingTab {
  const normRole = normalizeRoleIdentifier(role);
  return normRole === 'installer' ? 'installer_dashboard' : 'dashboard';
}

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem?(key: string): string | null;
  setItem?(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LocationLike {
  pathname?: string;
  search?: string;
  hash?: string;
}

export interface HistoryLike {
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

/**
 * Clears all `morajaws_active_tab_*` keys in localStorage and strips any stale URL hash at login
 * so every fresh login lands cleanly on the role's 1A home screen instead of inheriting a
 * prior session's tab or cross-role hash.
 */
export function clearLoginNavigationState(options?: {
  storage?: StorageLike | null;
  locationObj?: LocationLike | null;
  historyObj?: HistoryLike | null;
}): string[] {
  const removedKeys: string[] = [];
  const storage =
    options?.storage !== undefined
      ? options.storage
      : typeof window !== 'undefined' && window.localStorage
      ? window.localStorage
      : null;

  if (storage) {
    try {
      const keysToDelete: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && key.startsWith(ACTIVE_TAB_STORAGE_PREFIX)) {
          keysToDelete.push(key);
        }
      }
      for (const key of keysToDelete) {
        storage.removeItem(key);
        removedKeys.push(key);
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const locationObj =
    options?.locationObj !== undefined
      ? options.locationObj
      : typeof window !== 'undefined'
      ? window.location
      : null;
  const historyObj =
    options?.historyObj !== undefined
      ? options.historyObj
      : typeof window !== 'undefined'
      ? window.history
      : null;

  if (locationObj && historyObj && locationObj.hash) {
    try {
      const cleanUrl = `${locationObj.pathname || '/'}${locationObj.search || ''}`;
      historyObj.replaceState(null, '', cleanUrl);
    } catch {
      // Ignore history API errors
    }
  }

  return removedKeys;
}

/**
 * Resolves the initial tab when mounting the app:
 * - While already logged in (e.g., page refresh), preserves URL hash > saved morajaws_active_tab_*.
 * - Otherwise falls back to the 1A post-login landing tab.
 */
export function resolveSessionTabOnMount(options: {
  isLoggedIn: boolean;
  role?: string | null;
  hash?: string | null;
  savedTab?: string | null;
  installerAllowedTabs?: readonly string[];
}): string {
  if (!options.isLoggedIn) return 'dashboard';

  const normRole = normalizeRoleIdentifier(options.role);
  const cleanHash = String(options.hash || '').replace(/^#/, '').trim();
  const cleanSaved = String(options.savedTab || '').trim();
  const allowedInstallerTabs = options.installerAllowedTabs || INSTALLER_ALLOWED_LANDING_TABS;

  if (normRole === 'installer') {
    if (cleanHash && allowedInstallerTabs.includes(cleanHash)) return cleanHash;
    if (cleanSaved && allowedInstallerTabs.includes(cleanSaved)) return cleanSaved;
    return 'installer_dashboard';
  }

  if (cleanHash && !isRemovedScheduleMenu(cleanHash)) return cleanHash;
  if (cleanSaved && !isRemovedScheduleMenu(cleanSaved)) return cleanSaved;
  return resolvePostLoginLandingTab(normRole);
}
