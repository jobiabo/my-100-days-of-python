import { useEffect } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../components/Buttons';
import { Drawer } from '../components/Dialog';
import { SearchBar } from '../components/SearchBar';
import { DocumentDetails } from '../features/library/DocumentDetails';
import { DocumentDialogs } from '../features/library/DocumentDialogs';
import { useLibrary } from '../features/library/LibraryContext';
import { AccountMenu } from '../features/auth/AccountMenu';
import { AttachLibraryOffer } from '../features/auth/AttachLibraryOffer';
import { useAuth } from '../features/auth/AuthContext';
import { SyncStatus } from '../features/sync/SyncStatus';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { Sidebar } from './Sidebar';

export function AppShell() {
  const { query, setQuery, detailsOpen, closeDetails, pickAndImport, importing } = useLibrary();
  const { status } = useAuth();
  const wide = useMediaQuery('(min-width: 1200px)');
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // Searching from any screen takes you to the library results.
  function onSearch(value: string) {
    setQuery(value);
    if (value && pathname !== '/library') navigate('/library');
  }

  // Close the mobile/tablet details drawer when moving to another screen.
  useEffect(() => {
    closeDetails();
  }, [pathname, closeDetails]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Sidebar />

      <div className="app-main">
        <header className="topbar">
          <SearchBar value={query} onChange={onSearch} />
          <SyncStatus />
          <AccountMenu />
          <Button variant="primary" icon="upload" loading={importing !== null} onClick={pickAndImport}>
            {importing ? `Importing ${importing.done + 1} of ${importing.total}…` : 'Import Document'}
          </Button>
        </header>
        {status === 'sessionEnded' && (
          <p className="session-banner" role="status">
            Your session has ended. You can keep reading and organising offline. <Link to="/login">Sign in again</Link> to use platform features.
          </p>
        )}
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      {wide ? (
        <aside className="app-details glass glass--blur glass-panel" aria-label="Selected document">
          <DocumentDetails />
        </aside>
      ) : (
        <Drawer open={detailsOpen} onClose={closeDetails} title="Document details">
          <DocumentDetails />
        </Drawer>
      )}

      <DocumentDialogs />
      <AttachLibraryOffer />
    </div>
  );
}
