import type { SyncQueueItem } from '../services/offlineDb';
import type { User, UserRole } from '../types/index.ts';

export const AUTH_BROADCAST_CHANNEL_NAME = 'morajaws_auth_channel';

export type AuthBroadcastMessage = {
  type: 'logout' | 'login' | 'session_rotated';
  userId?: string | null;
  sessionId?: string | null;
  ts: number;
};

/**
 * Tracks a monotonic session epoch on the client so delayed HTTP responses,
 * SSE messages, background sync timers, or KPI fetches from an old login/logout
 * transition can never mutate state belonging to a newer session.
 */
export class SessionEpochTracker {
  private epoch = 0;
  private userId: string | null = null;
  private sessionId: string | null = null;

  public getEpoch(): number {
    return this.epoch;
  }

  public getUserId(): string | null {
    return this.userId;
  }

  public getSessionId(): string | null {
    return this.sessionId;
  }

  public beginTransition(next?: { userId?: string | null; sessionId?: string | null }): number {
    this.epoch += 1;
    this.userId = next?.userId ? String(next.userId).trim() : null;
    this.sessionId = next?.sessionId ? String(next.sessionId).trim() : null;
    return this.epoch;
  }

  public updateIdentity(next: { userId?: string | null; sessionId?: string | null }): void {
    this.userId = next.userId ? String(next.userId).trim() : null;
    this.sessionId = next.sessionId ? String(next.sessionId).trim() : null;
  }

  public isCurrent(
    capturedEpoch: number,
    expectedUserId?: string | null,
    expectedSessionId?: string | null
  ): boolean {
    if (capturedEpoch !== this.epoch) return false;
    if (expectedUserId && this.userId && String(expectedUserId).trim() !== this.userId) {
      return false;
    }
    if (expectedSessionId && this.sessionId && String(expectedSessionId).trim() !== this.sessionId) {
      return false;
    }
    return true;
  }
}

export interface BootstrapIdentityValidationInput {
  payload: any;
  requestEpoch: number;
  activeEpoch: number;
  expectedUserId?: string | null;
  expectedSessionId?: string | null;
}

export interface BootstrapIdentityValidationResult {
  accepted: boolean;
  reason?:
    | 'stale_epoch'
    | 'unauthenticated_payload'
    | 'missing_user_id'
    | 'user_id_mismatch'
    | 'session_id_mismatch'
    | 'invalid_role';
  user?: User;
  sessionId?: string | null;
}

const VALID_ROLES = new Set<UserRole>(['super_admin', 'dispatch', 'leader', 'installer']);

/**
 * Validates `/api/bootstrap` payloads before any React/cache state is hydrated.
 * Prevents stale session responses or cross-user responses from overwriting currentUser.
 */
export function validateBootstrapIdentityPayload(
  input: BootstrapIdentityValidationInput
): BootstrapIdentityValidationResult {
  const { payload, requestEpoch, activeEpoch, expectedUserId, expectedSessionId } = input;

  if (requestEpoch !== activeEpoch) {
    return { accepted: false, reason: 'stale_epoch' };
  }

  if (!payload || typeof payload !== 'object') {
    return { accepted: false, reason: 'unauthenticated_payload' };
  }

  const cleanExpectedUid = String(expectedUserId || '').trim();
  const cleanExpectedSid = String(expectedSessionId || '').trim();
  const payloadSessionId = payload.sessionId ? String(payload.sessionId).trim() : null;

  if (payload.isAuthenticated === false) {
    return { accepted: false, reason: 'unauthenticated_payload', sessionId: payloadSessionId };
  }

  if (!payload.isAuthenticated || !payload.currentUser || typeof payload.currentUser !== 'object') {
    if (cleanExpectedUid) {
      return { accepted: false, reason: 'user_id_mismatch', sessionId: payloadSessionId };
    }
    return { accepted: false, reason: 'unauthenticated_payload', sessionId: payloadSessionId };
  }

  const payloadUid = String(payload.currentUser.id || '').trim();
  if (!payloadUid) {
    return { accepted: false, reason: 'missing_user_id', sessionId: payloadSessionId };
  }

  const normRole = String(payload.currentUser.role || '').trim().toLowerCase() as UserRole;
  if (!VALID_ROLES.has(normRole)) {
    return { accepted: false, reason: 'invalid_role', sessionId: payloadSessionId };
  }

  if (cleanExpectedUid && payloadUid !== cleanExpectedUid) {
    return { accepted: false, reason: 'user_id_mismatch', sessionId: payloadSessionId };
  }

  if (cleanExpectedSid && payloadSessionId && payloadSessionId !== cleanExpectedSid) {
    return { accepted: false, reason: 'session_id_mismatch', sessionId: payloadSessionId };
  }

  return {
    accepted: true,
    user: {
      ...payload.currentUser,
      id: payloadUid,
      role: normRole
    } as User,
    sessionId: payloadSessionId
  };
}

/**
 * Separates IndexedDB offline queue items owned by the currently authenticated user
 * from items belonging to any previous or unknown account so queued mutations are
 * never dispatched under another staff member's session credentials.
 */
export function filterOwnedOfflineQueueItems<T extends Pick<SyncQueueItem, 'user'>>(
  items: T[],
  activeUserId: string | null | undefined
): { owned: T[]; foreign: T[] } {
  const cleanActiveUid = String(activeUserId || '').trim();
  const list = Array.isArray(items) ? items : [];
  if (!cleanActiveUid) {
    return { owned: [], foreign: [...list] };
  }

  const owned: T[] = [];
  const foreign: T[] = [];
  for (const item of list) {
    const ownerId = String(item?.user?.id || '').trim();
    if (ownerId && ownerId === cleanActiveUid) {
      owned.push(item);
    } else {
      foreign.push(item);
    }
  }
  return { owned, foreign };
}

export function broadcastAuthTransition(message: Omit<AuthBroadcastMessage, 'ts'>): void {
  if (typeof window === 'undefined') return;
  const payload: AuthBroadcastMessage = {
    ...message,
    ts: Date.now()
  };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel unavailability in constrained webviews
  }
}
