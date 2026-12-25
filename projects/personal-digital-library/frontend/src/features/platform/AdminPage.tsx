import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { useServices } from '../../app/ServicesContext';
import { GlassCard } from '../../components/Glass';
import { PDLLogo } from '../../components/PDLLogo';
import { useAuth } from '../auth/AuthContext';
import {
  jsonRequest,
  platformRequest,
  type AdminUser,
  type Book,
  type Category,
  type Overview,
  type Point,
  type Result,
} from '../../services/platform/client';
import './platform.css';

function message(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong.';
}
function useRemote<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, revalidate] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    platformRequest<T>(path, { signal: controller.signal }).then(
      (v) => {
        if (!controller.signal.aborted) {
          setData(v);
          setError('');
          setLoading(false);
        }
      },
      (e) => {
        if (!controller.signal.aborted) {
          setError(message(e));
          setData(null);
          setLoading(false);
        }
      },
    );
    return () => controller.abort();
  }, [path, revision]);
  const reload = () => {
    setLoading(true);
    revalidate((r) => r + 1);
  };
  return { data, error, loading, reload };
}
function Remote({
  loading,
  error,
  reload,
  children,
}: {
  loading: boolean;
  error: string;
  reload: () => void;
  children: ReactNode;
}) {
  if (loading) return <p role="status">Loading…</p>;
  if (error)
    return (
      <div role="alert" className="platform-error">
        {error}{' '}
        <button className="btn btn--secondary" onClick={reload}>
          Retry
        </button>
      </div>
    );
  return <>{children}</>;
}
const date = (value: string | null) => (value ? new Date(value).toLocaleString() : '—');
const empty = (text: string) => <p className="platform-empty">{text}</p>;
function Chart({ title, points }: { title: string; points: Point[] }) {
  const max = Math.max(1, ...points.map((p) => p.value));
  return (
    <GlassCard className="platform-card">
      <h2>{title}</h2>
      {!points.length ? (
        empty('No activity recorded in this period.')
      ) : (
        <div className="admin-chart">
          {points.map((p, i) => (
            <div className="admin-chart-row" key={p.label + i}>
              <span title={p.label}>{p.label}</span>
              <div className="admin-track">
                <div style={{ width: `${(p.value / max) * 100}%` }} />
              </div>
              <strong>{p.value.toLocaleString()}</strong>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}
function OverviewPage() {
  const remote = useRemote<Overview>('/admin/overview');
  const labels: Record<string, string> = {
    users: 'Registered users',
    online: 'Online now · 5 min',
    today: 'Signups today',
    week: 'Signups this week',
    month: 'Signups this month',
    published: 'Published books',
    readingActivity: 'Reading sessions',
  };
  const d = remote.data;
  return (
    <>
      <div className="platform-heading">
        <div>
          <h1>Overview</h1>
          <p className="muted">Live platform activity · dates in UTC</p>
        </div>
        <button className="btn btn--secondary" onClick={remote.reload}>
          Refresh
        </button>
      </div>
      <Remote {...remote}>
        {d && (
          <>
            <div className="admin-metrics">
              {Object.entries(labels).map(([key, label]) => (
                <GlassCard className="admin-metric" key={key}>
                  <span className="muted">{label}</span>
                  <strong>{d.totals[key]?.toLocaleString() ?? '—'}</strong>
                </GlassCard>
              ))}
            </div>
            <div className="admin-chart-grid">
              <Chart title="Registrations · last 30 days" points={d.registrations} />
              <Chart title="Daily active users · last 30 days" points={d.activeUsers} />
              <Chart title="Book engagement · unique readers" points={d.engagement} />
            </div>
            <div className="admin-chart-grid">
              <GlassCard className="platform-card">
                <h2>Recent users</h2>
                {d.recentUsers.length ? (
                  <ul className="admin-list">
                    {d.recentUsers.map((u) => (
                      <li key={u.id}>
                        <div>
                          <strong>{u.fullName}</strong>
                          <small>{u.email}</small>
                        </div>
                        <small>{date(u.createdAt)}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  empty('No registrations yet.')
                )}
              </GlassCard>
              <GlassCard className="platform-card">
                <h2>Recent books</h2>
                {d.recentBooks.length ? (
                  <ul className="admin-list">
                    {d.recentBooks.map((b) => (
                      <li key={b.id}>
                        <div>
                          <strong>{b.title}</strong>
                          <small>{b.author}</small>
                        </div>
                        <span className="badge">{b.status}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  empty('No books added yet.')
                )}
              </GlassCard>
            </div>
          </>
        )}
      </Remote>
    </>
  );
}
function Pager({ data, change }: { data: Result<unknown>; change: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(data.total / data.size));
  return (
    <div className="platform-pager">
      <span>
        {data.total} results · Page {data.page} of {pages}
      </span>
      <button
        className="btn btn--secondary"
        disabled={data.page <= 1}
        onClick={() => change(data.page - 1)}
      >
        Previous
      </button>
      <button
        className="btn btn--secondary"
        disabled={data.page >= pages}
        onClick={() => change(data.page + 1)}
      >
        Next
      </button>
    </div>
  );
}
function UsersPage() {
  const services = useServices();
  const [q, setQ] = useState(''),
    [status, setStatus] = useState(''),
    [role, setRole] = useState(''),
    [page, setPage] = useState(1);
  const [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  const remote = useRemote<Result<AdminUser>>(
    '/admin/users?' + new URLSearchParams({ q, status, role, page: String(page) }),
  );
  async function change(u: AdminUser) {
    const next = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    if (
      !window.confirm(
        next === 'SUSPENDED'
          ? `Suspend ${u.fullName}? Active sessions will be revoked.`
          : `Restore ${u.fullName}?`,
      )
    )
      return;
    setBusy(u.id);
    setError('');
    try {
      await platformRequest(
        '/admin/users/' + u.id + '/status',
        jsonRequest('PATCH', { status: next }),
        services,
      );
      remote.reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <>
      <div className="platform-heading">
        <div>
          <h1>Users</h1>
          <p className="muted">Manage accounts and access.</p>
        </div>
      </div>
      <GlassCard className="platform-card">
        <div className="platform-filters">
          <label>
            Search
            <input
              className="input"
              value={q}
              placeholder="Name or email"
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Status
            <select
              className="select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option>ACTIVE</option>
              <option>SUSPENDED</option>
            </select>
          </label>
          <label>
            Role
            <select
              className="select"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All roles</option>
              <option>USER</option>
              <option>ADMIN</option>
            </select>
          </label>
        </div>
        {error && (
          <p role="alert" className="platform-error">
            {error}
          </p>
        )}
        <Remote {...remote}>
          {remote.data && (
            <>
              {!remote.data.items.length ? (
                empty('No users match your filters.')
              ) : (
                <div className="admin-table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Name / email</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th>Registered</th>
                        <th>Last login</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {remote.data.items.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <strong>{u.fullName}</strong>
                            <small>{u.email}</small>
                          </td>
                          <td>{u.role}</td>
                          <td>
                            <span className={`badge status-${u.status.toLowerCase()}`}>
                              {u.status}
                            </span>
                          </td>
                          <td>{date(u.createdAt)}</td>
                          <td>{date(u.lastLoginAt)}</td>
                          <td>
                            <button
                              className="btn btn--secondary"
                              disabled={!!busy || u.id === services.identity}
                              onClick={() => void change(u)}
                            >
                              {u.status === 'ACTIVE' ? 'Suspend' : 'Restore'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Pager data={remote.data} change={setPage} />
            </>
          )}
        </Remote>
      </GlassCard>
    </>
  );
}
function BookForm({
  book,
  categories,
  close,
  saved,
}: {
  book: Book | null;
  categories: Category[];
  close: () => void;
  saved: () => void;
}) {
  const services = useServices();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [rights, setRights] = useState(book?.rightsBasis ?? '');
  const [confirm, setConfirm] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [replacingCover, setReplacingCover] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const form = new FormData(e.currentTarget);
    for (const name of ['pdf', 'cover']) {
      const f = form.get(name);
      if (f instanceof File && !f.size) form.delete(name);
    }
    form.set('featured', form.has('featured') ? 'true' : 'false');
    form.set('rightsConfirmed', confirm ? 'true' : 'false');
    const pdf = form.get('pdf'),
      cover = form.get('cover');
    if (pdf instanceof File && pdf.size > 200 * 1024 * 1024) {
      setError('PDF exceeds 200 MB.');
      return;
    }
    if (cover instanceof File && cover.size > 5 * 1024 * 1024) {
      setError('Cover exceeds 5 MB.');
      return;
    }
    setBusy(true);
    try {
      await platformRequest(
        book ? '/admin/books/' + book.id : '/admin/books',
        { method: book ? 'PATCH' : 'POST', body: form },
        services,
      );
      saved();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <GlassCard className="platform-card">
      <div className="platform-heading">
        <h2>{book ? 'Edit book' : 'Add book'}</h2>
        <button className="btn btn--secondary" onClick={close} disabled={busy}>
          Close
        </button>
      </div>
      {!categories.length ? (
        <p>
          Create a category before uploading books.{' '}
          <Link to="/admin/categories">Manage categories</Link>
        </p>
      ) : (
        <form className="platform-form" onSubmit={submit}>
          <div className="platform-form-grid">
            <label>
              Title
              <input
                required
                maxLength={500}
                className="input"
                name="title"
                defaultValue={book?.title}
              />
            </label>
            <label>
              Author
              <input
                required
                maxLength={300}
                className="input"
                name="author"
                defaultValue={book?.author}
              />
            </label>
            <label>
              Category
              <select
                required
                className="select"
                name="categoryId"
                defaultValue={book?.categoryId ?? ''}
              >
                <option value="" disabled>
                  Select category
                </option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Language
              <input
                required
                maxLength={40}
                name="language"
                className="input"
                defaultValue={book?.language ?? 'English'}
              />
            </label>
          </div>
          <label>
            Description
            <textarea
              name="description"
              maxLength={5000}
              className="input"
              rows={4}
              defaultValue={book?.description}
            />
          </label>
          <div className="platform-form-grid">
            <label>
              {book ? 'Replace PDF (optional)' : 'PDF file · max 200 MB'}
              <input
                type="file"
                name="pdf"
                required={!book}
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  setReplacing(!!e.target.files?.length);
                  setConfirm(false);
                }}
              />
            </label>
            <label>
              {book ? 'Replace cover (optional)' : 'Cover image · max 5 MB'}
              <input
                type="file"
                name="cover"
                required={!book}
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  setReplacingCover(!!e.target.files?.length);
                  setConfirm(false);
                }}
              />
            </label>
          </div>
          <label className="platform-check">
            <input type="checkbox" name="featured" defaultChecked={book?.featured} />
            Feature this book on the home page
          </label>
          <fieldset>
            <legend>Publishing rights</legend>
            <label>
              Rights basis or licence
              <textarea
                className="input"
                name="rightsBasis"
                maxLength={2000}
                value={rights}
                onChange={(e) => {
                  setRights(e.target.value);
                  setConfirm(false);
                }}
                placeholder="Licence, permission or public-domain basis"
              />
            </label>
            <label className="platform-check">
              <input
                type="checkbox"
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
              />
              I have verified sufficient rights to distribute and permit offline downloads of this
              PDF and cover.
            </label>
            {book?.rightsConfirmed &&
              !replacing &&
              !replacingCover &&
              book.rightsBasis === rights && (
                <p className="muted">
                  Previously confirmed. Changing the rights basis, PDF or cover requires a new
                  declaration.
                </p>
              )}
            {(replacing || replacingCover) && (
              <p className="muted">
                Replacing a PDF creates a new version. Replacing either asset returns the book to
                draft until republished.
              </p>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="platform-error">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Uploading and validating…' : book ? 'Save changes' : 'Create draft'}
          </button>
        </form>
      )}
    </GlassCard>
  );
}
function BooksPage() {
  const services = useServices();
  const [q, setQ] = useState(''),
    [status, setStatus] = useState(''),
    [category, setCategory] = useState(''),
    [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Book | null | undefined>(undefined);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const remote = useRemote<Result<Book>>(
    '/admin/books?' + new URLSearchParams({ q, status, category, page: String(page) }),
  );
  const cats = useRemote<{ items: Category[] }>('/categories');
  async function change(b: Book, next: Book['status']) {
    if (
      (next === 'TAKEDOWN' || next === 'WITHDRAWN') &&
      !window.confirm(
        next === 'TAKEDOWN'
          ? 'Permanently take this book down? New downloads will be denied; existing offline copies cannot be remotely erased.'
          : 'Withdraw this book from discovery and new downloads?',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      await platformRequest(
        '/admin/books/' + b.id + '/status',
        jsonRequest('POST', { status: next }),
        services,
      );
      remote.reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="platform-heading">
        <div>
          <h1>Book catalogue</h1>
          <p className="muted">Manage metadata, files, publishing and featured titles.</p>
        </div>
        <button className="btn btn--primary" onClick={() => setEditing(null)}>
          Add book
        </button>
      </div>
      {editing !== undefined && (
        <BookForm
          key={editing?.id ?? 'new'}
          book={editing}
          categories={cats.data?.items ?? []}
          close={() => setEditing(undefined)}
          saved={() => {
            setEditing(undefined);
            remote.reload();
          }}
        />
      )}
      <GlassCard className="platform-card">
        <div className="platform-filters">
          <label>
            Search
            <input
              className="input"
              placeholder="Title or author"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Status
            <select
              className="select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {['DRAFT', 'PUBLISHED', 'WITHDRAWN', 'TAKEDOWN'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Category
            <select
              className="select"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All categories</option>
              {cats.data?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && (
          <p role="alert" className="platform-error">
            {error}
          </p>
        )}
        <Remote {...remote}>
          {remote.data && (
            <>
              {remote.data.items.length ? (
                <div className="admin-table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Book</th>
                        <th>Category</th>
                        <th>Status</th>
                        <th>Version</th>
                        <th>Rights</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {remote.data.items.map((b) => (
                        <tr key={b.id}>
                          <td>
                            <div className="admin-book-cell">
                              <img src={b.coverUrl} alt="" />
                              <div>
                                <strong>{b.title}</strong>
                                <small>{b.author}</small>
                                {b.featured && <small>Featured</small>}
                              </div>
                            </div>
                          </td>
                          <td>{b.category}</td>
                          <td>
                            <span className="badge">{b.status}</span>
                          </td>
                          <td>{b.fileVersion}</td>
                          <td>{b.rightsConfirmed ? 'Confirmed' : 'Required'}</td>
                          <td>
                            <div className="platform-actions">
                              {b.status !== 'TAKEDOWN' && (
                                <>
                                  <button
                                    className="btn btn--secondary"
                                    onClick={() => setEditing(b)}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    className="btn btn--secondary"
                                    disabled={
                                      busy || (!b.rightsConfirmed && b.status !== 'PUBLISHED')
                                    }
                                    onClick={() =>
                                      void change(
                                        b,
                                        b.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED',
                                      )
                                    }
                                  >
                                    {b.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                                  </button>
                                  {b.status !== 'WITHDRAWN' && (
                                    <button
                                      className="btn btn--secondary"
                                      disabled={busy}
                                      onClick={() => void change(b, 'WITHDRAWN')}
                                    >
                                      Withdraw
                                    </button>
                                  )}
                                  <button
                                    className="btn btn--danger"
                                    disabled={busy}
                                    onClick={() => void change(b, 'TAKEDOWN')}
                                  >
                                    Takedown
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                empty('No books match your filters.')
              )}
              <Pager data={remote.data} change={setPage} />
            </>
          )}
        </Remote>
      </GlassCard>
    </>
  );
}
function CategoriesPage() {
  const services = useServices(),
    remote = useRemote<{ items: Category[] }>('/categories');
  const [name, setName] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState<Category | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await platformRequest(
        editing ? '/admin/categories/' + editing.id : '/admin/categories',
        jsonRequest(editing ? 'PATCH' : 'POST', { name }),
        services,
      );
      setEditing(null);
      setName('');
      remote.reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove(c: Category) {
    if (!window.confirm(`Remove category "${c.name}"?`)) return;
    setBusy(true);
    try {
      await platformRequest('/admin/categories/' + c.id, jsonRequest('DELETE'), services);
      remote.reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>Categories</h1>
      <GlassCard className="platform-card">
        <form className="platform-filters" onSubmit={save}>
          <label>
            {editing ? 'Rename category' : 'New category'}
            <input
              required
              maxLength={100}
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {editing ? 'Save name' : 'Add category'}
          </button>
          {editing && (
            <button
              className="btn btn--secondary"
              type="button"
              onClick={() => {
                setEditing(null);
                setName('');
              }}
            >
              Cancel
            </button>
          )}
        </form>
        {error && (
          <p role="alert" className="platform-error">
            {error}
          </p>
        )}
        <Remote {...remote}>
          {remote.data?.items.length ? (
            <ul className="admin-list">
              {remote.data.items.map((c) => (
                <li key={c.id}>
                  <strong>{c.name}</strong>
                  <div className="platform-actions">
                    <button
                      className="btn btn--secondary"
                      onClick={() => {
                        setEditing(c);
                        setName(c.name);
                      }}
                    >
                      Rename
                    </button>
                    <button
                      className="btn btn--danger"
                      disabled={busy}
                      onClick={() => void remove(c)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            empty('Create your first category.')
          )}
        </Remote>
      </GlassCard>
    </>
  );
}
interface AuditRow {
  id: string;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  createdAt: string;
  details: Record<string, unknown>;
}
function AuditPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const remote = useRemote<Result<AuditRow>>(
    '/admin/audit?' + new URLSearchParams({ page: String(page), action }),
  );
  return (
    <>
      <div className="platform-heading">
        <div>
          <h1>Audit log</h1>
          <p className="muted">Append-only administrative activity, including server commands.</p>
        </div>
        <button className="btn btn--secondary" onClick={remote.reload}>
          Refresh
        </button>
      </div>
      <GlassCard className="platform-card">
        <div className="platform-filters">
          <label>
            Filter by exact action
            <input
              className="input"
              placeholder="e.g. book.created"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>
        <Remote {...remote}>
          {remote.data && (
            <>
              {remote.data.items.length ? (
                <div className="admin-table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Action</th>
                        <th>Actor ID</th>
                        <th>Target</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {remote.data.items.map((row) => (
                        <tr key={row.id}>
                          <td>{date(row.createdAt)}</td>
                          <td>
                            <strong>{row.action}</strong>
                          </td>
                          <td>{row.actorId ?? 'Server command'}</td>
                          <td>
                            {row.targetType ?? '—'}
                            <small>{row.targetId}</small>
                          </td>
                          <td>
                            {Object.entries(row.details).map(([k, v]) => (
                              <small key={k}>
                                {k}: {String(v)}
                              </small>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                empty('No audit entries match.')
              )}
              <Pager data={remote.data} change={setPage} />
            </>
          )}
        </Remote>
      </GlassCard>
    </>
  );
}
export function AdminPage() {
  const { auth, identity } = useServices();
  const session = useAuth();
  const [permission, setPermission] = useState<'checking' | 'denied' | 'allowed'>('checking');
  const verify = useCallback(
    () =>
      auth.getSession().then(
        (s) =>
          setPermission(
            s.authenticated && s.user.role === 'ADMIN' && s.user.id === identity
              ? 'allowed'
              : 'denied',
          ),
        () => setPermission('denied'),
      ),
    [auth, identity],
  );
  useEffect(() => {
    void verify();
  }, [verify]);
  if (permission === 'checking')
    return (
      <main className="page">
        <p>Checking administrator access…</p>
      </main>
    );
  if (
    permission !== 'allowed' ||
    session.offline ||
    session.status !== 'signedIn' ||
    session.user?.role !== 'ADMIN'
  )
    return (
      <main className="page">
        <h1>Page not found</h1>
        <Link to="/">Return home</Link>
      </main>
    );
  return (
    <div className="admin-layout">
      <aside className="admin-sidebar glass glass-panel">
        <Link to="/" className="admin-brand">
          <PDLLogo />
          <span>
            <strong>PDL</strong>
            <small>Administration</small>
          </span>
        </Link>
        <nav aria-label="Administration">
          {(
            [
              ['/admin', 'Overview'],
              ['/admin/users', 'Users'],
              ['/admin/books', 'Books'],
              ['/admin/categories', 'Categories'],
              ['/admin/audit', 'Audit log'],
            ] as const
          ).map(([path, label]) => (
            <NavLink end={path === '/admin'} className="nav-link" to={path} key={path}>
              {label}
            </NavLink>
          ))}
        </nav>
        <Link className="btn btn--secondary" to="/">
          Back to library
        </Link>
      </aside>
      <main className="admin-main" id="main">
        <Routes>
          <Route index element={<OverviewPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="books" element={<BooksPage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="audit" element={<AuditPage />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </div>
  );
}
