export interface SyncLoadingToastPolicyInput {
  initialSyncDone: boolean;
  userInitiated: boolean;
  hasActiveSession?: boolean;
}

/**
 * Determines whether background/central data sync should display the floating Sync Loading Toast.
 * - Initial sync after opening the app or logging in: true (once per active session).
 * - Explicit user-initiated refresh / reconnect / retry: true.
 * - Background 10s polling, window focus/visibility, SSE auto-reconnect, and silent retries: false.
 */
export function shouldShowSyncLoadingToast(input: SyncLoadingToastPolicyInput): boolean {
  if (input.userInitiated) {
    return true;
  }
  if (input.hasActiveSession === false) {
    return false;
  }
  return !input.initialSyncDone;
}
