export interface SyncLoadingToastPolicyInput {
  initialSyncDone: boolean;
  userInitiated: boolean;
  hasActiveSession?: boolean;
  silent?: boolean;
}

/**
 * Determines whether background/central data sync should display the floating Sync Loading Toast.
 * - Explicit silent syncs (`silent: true`): always false (no floating popup or progress bar).
 * - Initial sync after opening the app or logging in: true (once per active session, unless silent).
 * - Explicit user-initiated refresh / reconnect / retry: true (unless silent).
 * - Background 10s polling, window focus/visibility, SSE auto-reconnect, and silent retries: false.
 */
export function shouldShowSyncLoadingToast(input: SyncLoadingToastPolicyInput): boolean {
  if (input.silent) {
    return false;
  }
  if (input.userInitiated) {
    return true;
  }
  if (input.hasActiveSession === false) {
    return false;
  }
  return !input.initialSyncDone;
}
