import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useServices } from '../app/ServicesContext';
import { Button, IconButton } from '../components/Buttons';
import { GlassCard } from '../components/Glass';
import { EmptyState, LoadingState } from '../components/States';
import { useToast } from '../components/Toast';
import { useLibrary } from '../features/library/LibraryContext';
import { buildNotesExport, type ExportFormat } from '../features/notes/exportNotes';
import { downloadBlob } from '../services/download';
import type { Bookmark, Highlight, Note } from '../types/entities';

type Tab = 'notes' | 'highlights' | 'bookmarks';
interface Data {
  notes: Note[];
  highlights: Highlight[];
  bookmarks: Bookmark[];
}

export function NotesPage() {
  const { stores } = useServices();
  const { documents } = useLibrary();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('notes');
  const [docFilter, setDocFilter] = useState('all');
  const [color, setColor] = useState('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const load = useCallback(async (): Promise<Data> => {
    const [notes, highlights, bookmarks] = await Promise.all([stores.notes.all(), stores.highlights.all(), stores.bookmarks.all()]);
    return { notes: notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), highlights, bookmarks };
  }, [stores]);

  useEffect(() => {
    let cancelled = false;
    load().then(
      (d) => !cancelled && setData(d),
      (e: unknown) => console.error('Could not load notes:', e),
    );
    return () => {
      cancelled = true;
    };
  }, [load]);

  if (!data) return <LoadingState label="Loading your notes…" />;

  const live = new Set(documents.map((d) => d.id));
  const titleOf = (id: string | null) => (id === null ? 'General' : (documents.find((d) => d.id === id)?.title ?? 'Deleted document'));
  const show = (documentId: string | null) => (documentId === null ? docFilter === 'all' : live.has(documentId) && (docFilter === 'all' || docFilter === documentId));
  const notes = data.notes.filter((n) => show(n.documentId));
  const highlights = data.highlights.filter((h) => show(h.documentId) && (color === 'all' || h.color === color));
  const bookmarks = data.bookmarks.filter((b) => show(b.documentId));

  async function reload() {
    setData(await load());
  }

  async function addGeneral() {
    try {
      if (!title.trim() && !body.trim()) return;
      await stores.notes.create({ documentId: null, highlightId: null, page: null, title: title.trim(), body });
      setTitle('');
      setBody('');
      await reload();
    } catch (e) {
      console.error(e);
      toast.error('Could not save the note.');
    }
  }

  async function remove(kind: Tab, id: string) {
    try {
      await (kind === 'notes' ? stores.notes : kind === 'highlights' ? stores.highlights : stores.bookmarks).remove(id);
      await reload();
    } catch (e) {
      console.error(e);
      toast.error('Could not delete. Nothing was changed.');
    }
  }

  function exportAs(format: ExportFormat) {
    const text = buildNotesExport(
      { documents, notes: data!.notes.filter((n) => n.documentId === null || live.has(n.documentId)), highlights: data!.highlights, bookmarks: data!.bookmarks },
      format,
    );
    downloadBlob(new Blob([text], { type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' }), `pdl-notes.${format}`);
    toast.success('Notes exported. Your original documents were not changed.');
  }

  const link = (documentId: string, page: number | null) => (page !== null ? `/read/${documentId}?page=${page}` : `/read/${documentId}`);

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1>Notes, highlights &amp; bookmarks</h1>
          <p className="muted">Everything you have saved while reading.</p>
        </div>
        <div className="toolbar__group">
          <Button icon="download" onClick={() => exportAs('md')}>Export Markdown</Button>
          <Button icon="download" onClick={() => exportAs('txt')}>Export TXT</Button>
        </div>
      </header>

      <div className="toolbar">
        <div className="toolbar__group" role="group" aria-label="Show">
          {(['notes', 'highlights', 'bookmarks'] as const).map((t) => (
            <button key={t} type="button" className="chip" aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t[0]!.toUpperCase() + t.slice(1)} ({t === 'notes' ? notes.length : t === 'highlights' ? highlights.length : bookmarks.length})
            </button>
          ))}
        </div>
        <div className="toolbar__group">
          <label className="sr-only" htmlFor="doc-filter">Filter by document</label>
          <select id="doc-filter" className="select toolbar__select" value={docFilter} onChange={(e) => setDocFilter(e.target.value)}>
            <option value="all">All documents</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>{d.title}</option>
            ))}
          </select>
          {tab === 'highlights' && (
            <>
              <label className="sr-only" htmlFor="color-filter">Filter by colour</label>
              <select id="color-filter" className="select" value={color} onChange={(e) => setColor(e.target.value)}>
                <option value="all">All colours</option>
                {['yellow', 'green', 'blue', 'pink'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </>
          )}
        </div>
      </div>

      {tab === 'notes' && (
        <>
          <GlassCard className="settings-card">
            <form className="annot-form" onSubmit={(e) => { e.preventDefault(); void addGeneral(); }}>
              <label className="field__label" htmlFor="general-title">New general note (not linked to a document)</label>
              <input id="general-title" className="input" placeholder="Title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
              <label className="sr-only" htmlFor="general-body">Note text</label>
              <textarea id="general-body" className="textarea" placeholder="Write your note…" value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} />
              <Button type="submit" variant="primary" disabled={!title.trim() && !body.trim()}>Add note</Button>
            </form>
          </GlassCard>
          {notes.length === 0 ? (
            <EmptyState icon="notes" title="No notes yet" compact>Open a document and use the annotations panel to add notes.</EmptyState>
          ) : (
            <ul className="result-list">
              {notes.map((n) => (
                <li key={n.id}>
                  <GlassCard className="result">
                    <h3 className="result__title">{n.title || 'Untitled note'}</h3>
                    <p className="muted">{titleOf(n.documentId)}{n.page !== null ? ` · page ${n.page}` : ''}</p>
                    {n.body && <p className="annot__body">{n.body}</p>}
                    <div className="annot__colors">
                      {n.documentId && <Link to={link(n.documentId, n.page)}>Open</Link>}
                      <IconButton icon="trash" label={`Delete note ${n.title || 'Untitled note'}`} onClick={() => void remove('notes', n.id)} />
                    </div>
                  </GlassCard>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {tab === 'highlights' &&
        (highlights.length === 0 ? (
          <EmptyState icon="notes" title="No highlights yet" compact>Select text in a PDF while reading and pick a colour.</EmptyState>
        ) : (
          <ul className="result-list">
            {highlights.map((h) => (
              <li key={h.id}>
                <GlassCard className="result">
                  <p className={`annot__quote annot__quote--${h.color}`}>{h.selectedText}</p>
                  <p className="muted">{titleOf(h.documentId)} · page {h.page} · {h.color}</p>
                  {h.note && <p className="annot__body">{h.note}</p>}
                  <div className="annot__colors">
                    <Link to={link(h.documentId, h.page)}>Open at this passage</Link>
                    <IconButton icon="trash" label="Delete highlight" onClick={() => void remove('highlights', h.id)} />
                  </div>
                </GlassCard>
              </li>
            ))}
          </ul>
        ))}

      {tab === 'bookmarks' &&
        (bookmarks.length === 0 ? (
          <EmptyState icon="bookmark" title="No bookmarks yet" compact>Use the bookmark button in the reader.</EmptyState>
        ) : (
          <ul className="result-list">
            {bookmarks.map((b) => (
              <li key={b.id}>
                <GlassCard className="result">
                  <h3 className="result__title">{b.label}</h3>
                  <p className="muted">{titleOf(b.documentId)}{b.page !== null ? ` · page ${b.page}` : ''}</p>
                  <div className="annot__colors">
                    <Link to={link(b.documentId, b.page)}>Open</Link>
                    <IconButton icon="trash" label={`Delete bookmark ${b.label}`} onClick={() => void remove('bookmarks', b.id)} />
                  </div>
                </GlassCard>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
