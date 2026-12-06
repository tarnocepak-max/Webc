import { useEffect, useRef } from 'react';
import { sendPresenceHeartbeat } from '../services/staffAttendanceService.ts';

const HEARTBEAT_INTERVAL_MS = 60_000;

/**
 * Lightweight, throttled staff presence heartbeat independent of GPS tracking and daily attendance.
 * Only transmits when authenticated, password-change gate is passed, and page is visible.
 */
export function useStaffPresenceHeartbeat(options: {
  enabled: boolean;
  userId?: string | null;
}): void {
  const { enabled, userId } = options;
  const lastSentAtRef = useRef<number>(0);

  useEffect(() => {
    if (!enabled || !userId) {
      lastSentAtRef.current = 0;
      return;
    }

    let cancelled = false;

    const triggerHeartbeat = (source: string, force = false) => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const now = Date.now();
      if (!force && now - lastSentAtRef.current < 15_000) {
        return;
      }
      lastSentAtRef.current = now;
      void sendPresenceHeartbeat('online', source);
    };

    triggerHeartbeat('portal_active', true);

    const intervalId = setInterval(() => {
      triggerHeartbeat('interval_60s');
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        triggerHeartbeat('visibility_visible');
      }
    };

    const onOnline = () => {
      triggerHeartbeat('network_online', true);
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
    }

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
      }
    };
  }, [enabled, userId]);
}
