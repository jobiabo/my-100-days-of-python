import { useEffect, useState } from 'react';
import { SYNC_EVENT, type SyncReport } from '../platform/PlatformSync';
import { Icon, type IconName } from '../../components/Icon';
import { useServices } from '../../app/ServicesContext';
import { useServerStatus, type ServerStatus } from './useServerStatus';

const VIEW: Record<ServerStatus, { icon: IconName; label: string; detail: string }> = {
  offline: { icon: 'cloud-off', label: 'Offline', detail: 'No connection. Your library works fully from this device.' },
  checking: { icon: 'cloud', label: 'Checking…', detail: 'Checking whether the server is reachable.' },
  online: { icon: 'cloud', label: 'Online', detail: 'Server reachable. Platform reading changes sync automatically when signed in.' },
  unreachable: { icon: 'alert', label: 'Server unreachable', detail: 'The device is online but the PDL server did not respond. Your library still works locally.' },
};

/** Shows connectivity as icon + text (never colour alone). */
export function SyncStatus() {
  const { api } = useServices();
  const { status, recheck } = useServerStatus(api);
  const [sync, setSync] = useState<SyncReport | null>(null);
  useEffect(() => { const listener = (event: Event) => setSync((event as CustomEvent<SyncReport>).detail); window.addEventListener(SYNC_EVENT, listener); return () => window.removeEventListener(SYNC_EVENT, listener); }, []);
  const view = VIEW[status];
  return (
    <div className={`sync-status sync-status--${status}`} role="status" title={sync?.error ?? view.detail}>
      <Icon name={view.icon} />
      <span>{sync?.syncing ? "Syncing…" : sync?.error ? "Sync paused" : sync?.pending ? `${sync.pending} changes pending` : view.label}</span>
      <span className="sr-only">. {view.detail}</span>
      {status === 'unreachable' && (
        <button type="button" className="sync-status__retry" onClick={recheck}>
          Retry
        </button>
      )}
    </div>
  );
}
