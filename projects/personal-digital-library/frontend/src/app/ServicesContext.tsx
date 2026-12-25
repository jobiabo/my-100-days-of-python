import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ErrorState, LoadingState } from '../components/States';
import { getActiveUserId, runPendingWipe } from '../services/identity';
import { createServices, type Services } from './services';

const ServicesContext = createContext<Services | null>(null);

/** Opens local storage once at start-up; shows loading/error states instead of a blank page. */
export function ServicesProvider({ children, services }: { children: ReactNode; services?: Services }) {
  const [state, setState] = useState<
    { status: 'loading' } | { status: 'ready'; services: Services } | { status: 'error'; message: string }
  >(() => (services ? { status: 'ready', services } : { status: 'loading' }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (services) return;
    let cancelled = false;
    // Finish any "sign out and remove local data" request first, then open this device's active library.
    runPendingWipe()
      .catch((e: unknown) => console.warn('Could not remove local data:', e))
      .then(() => createServices(getActiveUserId()))
      .then(
      (s) => !cancelled && setState({ status: 'ready', services: s }),
      (error: unknown) => {
        console.error('PDL storage failed to start:', error);
        if (!cancelled) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'Local storage could not be opened.',
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [services, attempt]);

  if (state.status === 'loading') {
    return (
      <div style={{ padding: '4rem 1rem' }}>
        <LoadingState label="Opening your library…" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div style={{ padding: '4rem 1rem', maxWidth: 560, margin: '0 auto' }}>
        <ErrorState
          title="Your library could not be opened"
          message={`${state.message} Private browsing modes and some storage-restricted settings block local storage.`}
          onRetry={() => {
            setState({ status: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }
  return <ServicesContext.Provider value={state.services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const ctx = useContext(ServicesContext);
  if (!ctx) throw new Error('useServices must be used inside <ServicesProvider>');
  return ctx;
}
