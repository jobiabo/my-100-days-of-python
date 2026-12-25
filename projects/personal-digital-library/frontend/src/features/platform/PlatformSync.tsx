import { useEffect } from 'react';
import { useServices } from '../../app/ServicesContext';
import { useLibrary } from '../library/LibraryContext';
import { useAuth } from '../auth/AuthContext';
import { flushReading, pendingOperations, pullReading } from '../../services/platform/sync';
import { jsonRequest, platformRequest } from '../../services/platform/client';

export interface SyncReport {
  pending: number;
  error: string | null;
  syncing: boolean;
}
export const SYNC_EVENT = 'pdl-platform-sync';
function report(value: SyncReport) {
  window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: value }));
}

export function PlatformSync() {
  const services = useServices(),
    auth = useAuth(),
    { reload } = useLibrary();
  useEffect(() => {
    if (!services.identity) return;
    let stopped = false,
      running = false,
      lastHeartbeat = 0,
      lastPull = 0;
    async function tick() {
      if (stopped || running) return;
      running = true;
      let pending = 0;
      try {
        pending = (await pendingOperations(services)).length;
        if (stopped) return;
        report({ pending, error: null, syncing: false });
        if (auth.status !== 'signedIn' || auth.offline || !navigator.onLine) return;
        if (document.visibilityState === 'visible' && Date.now() - lastHeartbeat >= 120000) {
          await platformRequest('/presence', jsonRequest('POST', {}), services);
          lastHeartbeat = Date.now();
        }
        if (pending) {
          report({ pending, error: null, syncing: true });
          for (let i = 0; i < 10 && pending && !stopped; i++)
            pending = await flushReading(services);
          report({ pending, error: null, syncing: false });
        }
        // Avoid changing annotations while an open reader is editing; upload still runs.
        if (
          document.visibilityState === 'visible' &&
          Date.now() - lastPull >= 60000 &&
          !window.location.pathname.startsWith('/read/')
        ) {
          for (let i = 0; i < 5 && !stopped; i++) {
            if (!(await pullReading(services))) break;
          }
          lastPull = Date.now();
          await reload();
        }
      } catch (e) {
        if (!stopped)
          report({
            pending,
            error: e instanceof Error ? e.message : 'Sync paused. Changes remain on this device.',
            syncing: false,
          });
      } finally {
        running = false;
      }
    }
    void tick();
    const timer = setInterval(() => void tick(), 15000);
    const onOnline = () => {
      lastPull = 0;
      void tick();
    };
    window.addEventListener('online', onOnline);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [services, auth.status, auth.offline, reload]);
  return null;
}
