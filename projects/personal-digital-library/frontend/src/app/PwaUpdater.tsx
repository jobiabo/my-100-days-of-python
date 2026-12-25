import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '../components/Buttons';

/**
 * Registers the service worker and, when a new app version is ready, asks before applying it —
 * an update never reloads the page unexpectedly while you are reading or editing.
 */
export function PwaUpdater() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error) {
      console.error('Service worker registration failed:', error);
    },
  });

  if (!offlineReady && !needRefresh) return null;

  const close = () => {
    setOfflineReady(false);
    setNeedRefresh(false);
  };

  return (
    <div className="pwa-banner glass glass--blur" role="status">
      <p>{needRefresh ? 'A new version of PDL is ready.' : 'PDL is ready to work offline.'}</p>
      <div className="pwa-banner__actions">
        {needRefresh && (
          <Button variant="primary" onClick={() => void updateServiceWorker(true)}>
            Reload to update
          </Button>
        )}
        <Button onClick={close}>{needRefresh ? 'Later' : 'OK'}</Button>
      </div>
    </div>
  );
}
