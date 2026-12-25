import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useServices } from '../../app/ServicesContext';
import { GlassCard } from '../../components/Glass';
import { Icon } from '../../components/Icon';
import { useAuth } from '../auth/AuthContext';
import { useLibrary } from '../library/LibraryContext';
import { formatBytes } from '../library/format';
import {
  jsonRequest,
  platformRequest,
  type Book,
  type Category,
  type Result,
} from '../../services/platform/client';
import {
  cacheBooks,
  cachedBooks,
  replaceSavedBooks,
  removeDownload,
  type CachedBook,
} from '../../services/platform/local';
import { BookDownload, type DownloadSnapshot } from '../../services/platform/download';
import './platform.css';

function err(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong.';
}
function Cover({ book }: { book: Book }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <div className="catalogue-placeholder" aria-label="Book cover unavailable">
      <Icon name="book" />
    </div>
  ) : (
    <img src={book.coverUrl} alt="" loading="lazy" onError={() => setFailed(true)} />
  );
}
function BooksGrid({ books }: { books: Book[] }) {
  const { documents } = useLibrary();
  return (
    <div className="catalogue-grid">
      {books.map((b) => (
        <Link className="catalogue-card glass-card" to={'/books/' + b.id} key={b.id}>
          <Cover book={b} />
          <strong>{b.title}</strong>
          <small>{b.author}</small>
          <small>{b.category}</small>
          {documents.some(
            (d) => d.id === b.id && d.source === 'platform' && d.localAvailability === 'available',
          ) && <span className="badge">Available offline</span>}
        </Link>
      ))}
    </div>
  );
}
function useCatalogue(query: string) {
  const services = useServices();
  const [data, setData] = useState<Result<Book> | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    platformRequest<Result<Book>>('/books?' + query, { signal: controller.signal }).then(
      async (result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setError('');
        await cacheBooks(services, result.items).catch(() => undefined);
      },
      (e) => {
        if (!controller.signal.aborted) {
          setError(err(e));
          setData(null);
        }
      },
    );
    return () => controller.abort();
  }, [query, services]);
  return { data, error };
}
function useCategories() {
  const [data, setData] = useState<Category[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    platformRequest<{ items: Category[] }>('/categories', { signal: controller.signal }).then(
      (r) => {
        if (!controller.signal.aborted) setData(r.items);
      },
      (e) => {
        if (!controller.signal.aborted) setError(err(e));
      },
    );
    return () => controller.abort();
  }, []);
  return { data, error };
}
function Shelf({ title, section, empty }: { title: string; section: string; empty: string }) {
  const { data, error } = useCatalogue(new URLSearchParams({ section, size: '6' }).toString());
  return (
    <section className="section">
      <div className="platform-heading">
        <h2>{title}</h2>
        <Link to={'/discover?section=' + section}>View all →</Link>
      </div>
      {error ? (
        <p className="muted">Catalogue unavailable. Your downloaded books remain available.</p>
      ) : !data ? (
        <p role="status">Loading…</p>
      ) : data.items.length ? (
        <BooksGrid books={data.items} />
      ) : (
        <p className="platform-empty">{empty}</p>
      )}
    </section>
  );
}
export function DiscoveryShelves() {
  const { data, error } = useCategories();
  return (
    <>
      <Shelf title="Featured" section="featured" empty="No featured books yet." />
      <Shelf
        title="Trending"
        section="trending"
        empty="Trending books will appear as readers engage."
      />
      <Shelf title="Recently added to PDL" section="recent" empty="No published books yet." />
      <section className="section">
        <div className="platform-heading">
          <h2>Browse categories</h2>
          <Link to="/discover">Browse all →</Link>
        </div>
        {error ? (
          <p className="muted">Categories are unavailable offline.</p>
        ) : data.length ? (
          <div className="platform-actions">
            {data.map((c) => (
              <Link className="btn btn--secondary" key={c.id} to={'/discover?category=' + c.id}>
                {c.name}
              </Link>
            ))}
          </div>
        ) : (
          <p className="platform-empty">No categories yet.</p>
        )}
      </section>
    </>
  );
}
export function DiscoverPage() {
  const [params, setParams] = useSearchParams();
  const cats = useCategories();
  const q = params.get('q') ?? '',
    category = params.get('category') ?? '',
    section = params.get('section') ?? '',
    page = Number(params.get('page') ?? 1);
  const { data, error } = useCatalogue(
    new URLSearchParams({ q, category, section, page: String(page), size: '20' }).toString(),
  );
  function update(name: string, value: string) {
    setParams((old) => {
      const n = new URLSearchParams(old);
      if (value) n.set(name, value);
      else n.delete(name);
      if (name !== 'page') n.delete('page');
      return n;
    });
  }
  return (
    <div className="page">
      <div className="platform-heading">
        <div>
          <h1>Discover books</h1>
          <p className="muted">Explore the PDL catalogue.</p>
        </div>
        <Link to="/my-library" className="btn btn--secondary">
          My Library
        </Link>
      </div>
      <GlassCard className="platform-card">
        <div className="platform-filters">
          <label>
            Search catalogue
            <input
              className="input"
              value={q}
              placeholder="Title or author"
              onChange={(e) => update('q', e.target.value)}
            />
          </label>
          <label>
            Category
            <select
              className="select"
              value={category}
              onChange={(e) => update('category', e.target.value)}
            >
              <option value="">All categories</option>
              {cats.data.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Collection
            <select
              className="select"
              value={section}
              onChange={(e) => update('section', e.target.value)}
            >
              <option value="">All books</option>
              <option value="featured">Featured</option>
              <option value="trending">Trending</option>
              <option value="recent">Recently added</option>
            </select>
          </label>
        </div>
        {error ? (
          <p role="alert" className="platform-error">
            {error}
          </p>
        ) : !data ? (
          <p role="status">Loading catalogue…</p>
        ) : data.items.length ? (
          <>
            <BooksGrid books={data.items} />
            <div className="platform-pager">
              <span>
                {data.total} books · Page {data.page}
              </span>
              <button
                className="btn btn--secondary"
                disabled={data.page <= 1}
                onClick={() => update('page', String(page - 1))}
              >
                Previous
              </button>
              <button
                className="btn btn--secondary"
                disabled={data.page * data.size >= data.total}
                onClick={() => update('page', String(page + 1))}
              >
                Next
              </button>
            </div>
          </>
        ) : (
          <p className="platform-empty">No books match your filters.</p>
        )}
      </GlassCard>
    </div>
  );
}
export function BookPage() {
  const { id = '' } = useParams();
  return <BookDetails key={id} id={id} />;
}
function BookDetails({ id }: { id: string }) {
  const services = useServices(),
    auth = useAuth(),
    library = useLibrary();
  const [book, setBook] = useState<Book | null>(null),
    [saved, setSaved] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [available, setAvailable] = useState(false);
  const [transfer, setTransfer] = useState<DownloadSnapshot | null>(null),
    [busy, setBusy] = useState(false);
  const download = useRef<BookDownload | null>(null);
  const doc = library.documents.find((d) => d.id === id && d.source === 'platform');
  const downloaded = doc?.localAvailability === 'available';
  const canUse = auth.status === 'signedIn' && !auth.offline && !!services.identity;
  const update = downloaded && book && doc.platformVersion !== book.fileVersion;
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const local = (await cachedBooks(services)).find((b) => b.id === id);
      if (local && !signal?.aborted) {
        setBook(local.book);
        setSaved(local.saved);
      }
      try {
        const b = await platformRequest<Book>('/books/' + id, { signal });
        if (signal?.aborted) return;
        setBook(b);
        setAvailable(true);
        setError('');
        await cacheBooks(services, [b]);
      } catch (e) {
        if (!signal?.aborted) {
          setAvailable(false);
          setError(
            local
              ? 'Catalogue details are unavailable. You can still read downloaded copies.'
              : err(e),
          );
        }
      }
      if (canUse) {
        try {
          const result = await platformRequest<{ items: Book[] }>(
            '/me/library',
            { signal },
            services,
          );
          if (signal?.aborted) return;
          setSaved(result.items.some((b) => b.id === id));
          await replaceSavedBooks(services, result.items);
        } catch {
          /* preserve cached saved status */
        }
      }
    },
    [services, id, canUse],
  );
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => refresh(controller.signal));
    return () => {
      controller.abort();
      download.current?.cancel();
    };
  }, [refresh]);
  async function toggle() {
    if (!book) return;
    setBusy(true);
    setNotice('');
    try {
      await platformRequest('/me/library/' + id, jsonRequest(saved ? 'DELETE' : 'PUT'), services);
      await cacheBooks(services, [book], !saved);
      setSaved(!saved);
    } catch (e) {
      setNotice(err(e));
    } finally {
      setBusy(false);
    }
  }
  function start() {
    if (!book) return;
    if (!download.current || transfer?.status !== 'paused') {
      download.current = new BookDownload(services, book, (state) => {
        setTransfer(state);
        if (state.status === 'complete') {
          void library.reload();
          setNotice('Download verified and saved on this device.');
        }
      });
    }
    void download.current.start();
  }
  async function remove() {
    if (
      !window.confirm(
        'Remove this offline copy? Your progress, notes, highlights and bookmarks will be kept.',
      )
    )
      return;
    setBusy(true);
    setNotice('');
    try {
      await removeDownload(services, id);
      await library.reload();
      setTransfer(null);
      setNotice('Offline copy removed. Reading records were kept.');
    } catch (e) {
      setNotice(err(e));
    } finally {
      setBusy(false);
    }
  }
  const running = transfer?.status === 'downloading' || transfer?.status === 'verifying';
  if (!book && !doc)
    return (
      <div className="page">
        <Link to="/discover">← Discover</Link>
        {error ? <p role="alert">{error}</p> : <p role="status">Loading book…</p>}
      </div>
    );
  return (
    <div className="page">
      <Link to="/discover">← Discover</Link>
      <GlassCard className="platform-card">
        <div className="catalogue-details">
          {book ? (
            <Cover key={book.coverUrl} book={book} />
          ) : (
            <div className="catalogue-placeholder">
              <Icon name="book" />
            </div>
          )}
          <div>
            <h1>{book?.title ?? doc?.title}</h1>
            <p className="muted">{book?.author ?? doc?.author}</p>
            {book && (
              <p>
                {book.category} · {book.language} · {book.pageCount} pages
              </p>
            )}
            <div className="platform-actions">
              <span className="badge">
                {saved ? 'Saved to My Library' : 'Not saved to My Library'}
              </span>
              <span className="badge">{downloaded ? 'Available offline' : 'Not downloaded'}</span>
              {update && <span className="badge status-suspended">Update available</span>}
            </div>
            <p className="muted">PDF · {formatBytes(book?.fileSize ?? doc?.fileSize ?? 0)}</p>
            <div className="platform-actions">
              {downloaded && (
                <Link className="btn btn--primary" to={'/read/' + id}>
                  Read now
                </Link>
              )}
              {canUse && book && (
                <button
                  className="btn btn--secondary"
                  onClick={() => void toggle()}
                  disabled={busy || (!saved && !available)}
                >
                  {saved ? 'Remove from My Library' : 'Save to My Library'}
                </button>
              )}
              {!canUse && !services.identity && (
                <Link
                  className="btn btn--primary"
                  to={'/login?return_to=' + encodeURIComponent('/books/' + id)}
                >
                  Sign in to save or download
                </Link>
              )}
            </div>
          </div>
        </div>
        {error && (
          <p className="muted" role="status">
            {error}
          </p>
        )}
        {book?.description && (
          <>
            <h2>About this book</h2>
            <p>{book.description}</p>
          </>
        )}
        {book?.rightsBasis && (
          <div>
            <h2>Rights and licence</h2>
            <p>{book.rightsBasis}</p>
          </div>
        )}
        <div className="download-progress">
          <h2>Offline copy</h2>
          <div className="platform-actions">
            {canUse &&
              available &&
              book &&
              !running &&
              (!downloaded || update || transfer?.status === 'paused') && (
                <button className="btn btn--primary" disabled={busy} onClick={start}>
                  {transfer?.status === 'paused'
                    ? 'Resume download'
                    : update
                      ? 'Download update'
                      : 'Download for offline'}
                </button>
              )}
            {transfer?.status === 'downloading' && (
              <button className="btn btn--secondary" onClick={() => download.current?.pause()}>
                Pause
              </button>
            )}
            {(transfer?.status === 'downloading' || transfer?.status === 'paused') && (
              <button className="btn btn--secondary" onClick={() => download.current?.cancel()}>
                Cancel
              </button>
            )}
            {downloaded && !running && transfer?.status !== 'paused' && (
              <button className="btn btn--secondary" disabled={busy} onClick={() => void remove()}>
                Remove download
              </button>
            )}
          </div>
          {transfer && (
            <>
              <progress
                value={transfer.received}
                max={Math.max(1, transfer.total)}
                aria-label="Book download progress"
              />
              <p aria-live="polite">
                {transfer.status === 'verifying'
                  ? 'Checking SHA-256 integrity and saving…'
                  : transfer.status === 'failed'
                    ? transfer.error
                    : transfer.status === 'complete'
                      ? 'Download complete'
                      : transfer.status === 'paused'
                        ? 'Paused'
                        : transfer.status === 'cancelled'
                          ? 'Cancelled'
                          : `${formatBytes(transfer.received)} / ${formatBytes(transfer.total)}`}
              </p>
            </>
          )}
          {notice && <p role="status">{notice}</p>}
          {!canUse && services.identity && !downloaded && (
            <p className="muted">Sign in and connect to download a book.</p>
          )}
        </div>
      </GlassCard>
    </div>
  );
}
export function MyLibraryPage() {
  const services = useServices(),
    auth = useAuth();
  const [rows, setRows] = useState<CachedBook[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    cachedBooks(services).then((r) => {
      if (!cancelled) setRows(r.filter((b) => b.saved));
    });
    if (auth.status === 'signedIn' && !auth.offline && services.identity)
      platformRequest<{ items: Book[] }>('/me/library', {}, services).then(
        async (r) => {
          if (cancelled) return;
          await replaceSavedBooks(services, r.items);
          if (!cancelled) {
            setRows(r.items.map((b) => ({ id: b.id, book: b, saved: true })));
            setError('');
          }
        },
        (e) => {
          if (!cancelled) setError(err(e));
        },
      );
    return () => {
      cancelled = true;
    };
  }, [services, auth.status, auth.offline]);
  return (
    <div className="page">
      <div className="platform-heading">
        <div>
          <h1>My Library</h1>
          <p className="muted">Catalogue books saved to your account; downloading is separate.</p>
        </div>
        <Link to="/discover" className="btn btn--primary">
          Discover books
        </Link>
      </div>
      {!services.identity ? (
        <p className="platform-empty">
          {' '}
          <Link to="/login?return_to=%2Fmy-library">Sign in</Link> to save books to your account.
        </p>
      ) : (
        <>
          {error && (
            <p role="status" className="muted">
              {error} Showing saved books from this device.
            </p>
          )}
          {rows.length ? (
            <BooksGrid books={rows.map((r) => r.book)} />
          ) : (
            <p className="platform-empty">No saved books yet.</p>
          )}
        </>
      )}
    </div>
  );
}
export function OfflineDownloadsPage() {
  const services = useServices(),
    { documents, reload } = useLibrary(),
    auth = useAuth();
  const [cache, setCache] = useState<CachedBook[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState('');
  const docs = documents.filter(
    (d) => d.source === 'platform' && d.localAvailability === 'available',
  );
  const ids = docs.map((d) => d.id).join(',');
  useEffect(() => {
    let stopped = false;
    cachedBooks(services).then((r) => {
      if (!stopped) setCache(r);
    });
    if (auth.status === 'signedIn' && !auth.offline && ids) {
      Promise.allSettled(ids.split(',').map((id) => platformRequest<Book>('/books/' + id)))
        .then(async (results) => {
          if (stopped) return;
          await cacheBooks(
            services,
            results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
          );
          if (!stopped) setCache(await cachedBooks(services));
        })
        .catch(() => undefined);
    }
    return () => {
      stopped = true;
    };
  }, [services, auth.status, auth.offline, ids]);
  async function remove(id: string) {
    if (!window.confirm('Remove this download and keep all reading records?')) return;
    setBusy(id);
    try {
      await removeDownload(services, id);
      await reload();
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="page">
      <div className="platform-heading">
        <div>
          <h1>Offline downloads</h1>
          <p className="muted">
            Books stored on this device. {docs.length} downloaded ·{' '}
            {formatBytes(docs.reduce((n, d) => n + d.fileSize, 0))}
          </p>
        </div>
        <Link to="/discover" className="btn btn--secondary">
          Discover books
        </Link>
      </div>
      {error && (
        <p className="platform-error" role="alert">
          {error}
        </p>
      )}
      {docs.length ? (
        <GlassCard className="platform-card">
          <ul className="admin-list">
            {docs.map((d) => {
              const row = cache.find((b) => b.id === d.id);
              return (
                <li key={d.id}>
                  <div>
                    <Link to={'/books/' + d.id}>
                      <strong>{d.title}</strong>
                    </Link>
                    <small>
                      {d.author} · {formatBytes(d.fileSize)}
                    </small>
                    <span className="badge">Available offline</span>
                    {row?.saved && <span className="badge">Saved to My Library</span>}
                    {row && row.book.fileVersion !== d.platformVersion && (
                      <Link className="badge" to={'/books/' + d.id}>
                        Update available
                      </Link>
                    )}
                  </div>
                  <div className="platform-actions">
                    <Link className="btn btn--primary" to={'/read/' + d.id}>
                      Read
                    </Link>
                    <button
                      className="btn btn--secondary"
                      disabled={busy === d.id}
                      onClick={() => void remove(d.id)}
                    >
                      Remove download
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </GlassCard>
      ) : (
        <p className="platform-empty">
          No offline downloads yet. Download a catalogue book to read without internet.
        </p>
      )}
    </div>
  );
}
