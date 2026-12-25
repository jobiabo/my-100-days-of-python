import { useCallback, useEffect, useState } from 'react';
import type { ApiClient } from '../../services/api/client';

/**
 * Connectivity to the PDL server. This is NOT synchronisation state — sync arrives in Milestone 9.
 * It only reports whether the device is online and whether /api/health answers.
 */
export type ServerStatus = 'offline' | 'checking' | 'online' | 'unreachable';

export function useServerStatus(api: ApiClient, intervalMs = 60_000) {
  const [status, setStatus] = useState<ServerStatus>(() => (navigator.onLine ? 'checking' : 'offline'));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function check() {
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }
      try {
        await api.checkHealth(controller.signal);
        if (!controller.signal.aborted) setStatus('online');
      } catch (error) {
        if (controller.signal.aborted) return;
        console.warn('PDL server health check failed:', error);
        setStatus('unreachable');
      }
    }

    const onOnline = () => {
      setStatus('checking');
      void check();
    };
    const onOffline = () => setStatus('offline');

    void check();
    const timer = setInterval(() => void check(), intervalMs);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [api, intervalMs, attempt]);

  const recheck = useCallback(() => {
    setStatus('checking');
    setAttempt((n) => n + 1);
  }, []);

  return { status, recheck };
}
