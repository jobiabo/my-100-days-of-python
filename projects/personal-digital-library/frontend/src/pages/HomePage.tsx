import { DiscoveryShelves } from '../features/platform/Catalogue';
import { Link } from 'react-router-dom';
import { Button } from '../components/Buttons';
import { GlassCard } from '../components/Glass';
import { ProgressBar } from '../components/ProgressBar';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useServices } from '../app/ServicesContext';
import { DocumentCollection } from '../features/library/DocumentCollection';
import { useLibrary } from '../features/library/LibraryContext';
import { recentlyAdded } from '../features/library/selectors';
import { continueReading, recentlyOpened } from '../features/library/views';
import { useReadingSummary } from '../features/stats/useReadingSummary';
import { formatDuration } from '../features/stats/stats';

export function HomePage() {
  const { documents, states, status, error, reload, pickAndImport } = useLibrary();
  const { stores } = useServices();
  const summary = useReadingSummary(stores, documents.length);
  const recent = recentlyAdded(documents.filter(d => d.source !== 'platform'), 6);
  const resume = continueReading(documents, states, 6);
  const opened = recentlyOpened(documents, states, 6);

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1>Your digital library</h1>
          <p className="muted">Discover books, resume reading and manage your personal documents.</p>
        </div>
      </header>

      {summary && summary.summary.dailyGoalRatio !== null && (
        <GlassCard className="settings-card" aria-label="Reading goal">
          <h2>Today’s reading goal</h2>
          <ProgressBar value={Math.min(1, summary.summary.dailyGoalRatio)} label="Daily reading goal" />
          <p className="muted">
            {formatDuration(summary.summary.todaySeconds)} of {summary.goal.dailyMinutes} min today · <Link to="/history">See history &amp; statistics</Link>
          </p>
        </GlassCard>
      )}

      {status === 'loading' && <LoadingState label="Loading your library…" />}
      {status === 'error' && <ErrorState message={error ?? 'Could not read your library.'} onRetry={() => void reload()} />}

      <section aria-labelledby="continue-heading" className="section">
        <h2 id="continue-heading">Continue reading</h2>
        {status === 'ready' && resume.length === 0 ? (
          <EmptyState icon="book" title="Nothing to continue yet" compact>
            Documents you start reading will appear here so you can resume from your last position.
          </EmptyState>
        ) : (
          status === 'ready' && <DocumentCollection documents={resume} layout="grid" label="Continue reading" />
        )}
      </section>

      <div className="platform-actions"><Link className="btn btn--primary" to="/discover">Discover books</Link><Link className="btn btn--secondary" to="/my-library">My Library</Link><Link className="btn btn--secondary" to="/offline-downloads">Offline downloads</Link></div>
      <DiscoveryShelves />
      <section aria-labelledby="recent-heading" className="section">
        <h2 id="recent-heading">Recently imported personal documents</h2>
        {status === 'ready' && recent.length === 0 && (
          <EmptyState
            icon="file"
            title="Your library is empty"
            compact
            actions={
              <Button variant="primary" icon="upload" onClick={pickAndImport}>
                Import your first document
              </Button>
            }
          >
            Import PDF, DOCX or TXT files from this device (for example from your WhatsApp Downloads folder).
          </EmptyState>
        )}
        {status === 'ready' && recent.length > 0 && <DocumentCollection documents={recent} layout="grid" label="Recently added documents" />}
      </section>

      {opened.length > 0 && (
        <section aria-labelledby="opened-heading" className="section">
          <h2 id="opened-heading">Recently opened</h2>
          <DocumentCollection documents={opened} layout="grid" label="Recently opened documents" />
        </section>
      )}

      {status === 'ready' && documents.length > recent.length && (
        <p>
          <Link to="/library">View all {documents.length} documents →</Link>
        </p>
      )}
    </div>
  );
}
