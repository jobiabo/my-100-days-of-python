import { useState } from 'react';
import { Button, IconButton } from '../../components/Buttons';
import { HIGHLIGHT_COLORS, type Bookmark, type Highlight, type Note } from '../../types/entities';
import { LIMITS } from './useAnnotations';
import type { useAnnotations } from './useAnnotations';

type Annotations = ReturnType<typeof useAnnotations>;
type Tab = 'bookmarks' | 'highlights' | 'notes';

interface Props {
  isPdf: boolean;
  api: Annotations;
  page: number | null;
  onGoTo(target: { page: number | null; position: number | null }): void;
}

const where = (page: number | null, position: number | null) =>
  page !== null ? `Page ${page}` : position !== null ? `${Math.round(position * 100)}%` : '';

function BookmarkRow({ bookmark, api, onGoTo }: { bookmark: Bookmark; api: Annotations; onGoTo: Props['onGoTo'] }) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(bookmark.label);
  return (
    <li className="annot">
      {editing ? (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void api.renameBookmark(bookmark.id, label).then((ok) => ok && setEditing(false));
          }}
        >
          <label className="sr-only" htmlFor={`bm-${bookmark.id}`}>
            Bookmark name
          </label>
          <input id={`bm-${bookmark.id}`} className="input" value={label} maxLength={LIMITS.label} autoFocus onChange={(e) => setLabel(e.target.value)} />
          <Button type="submit">Save</Button>
        </form>
      ) : (
        <>
          <button type="button" className="annot__main" onClick={() => onGoTo({ page: bookmark.page, position: bookmark.position })}>
            <strong>{bookmark.label}</strong>
            <span className="muted">{where(bookmark.page, bookmark.position)}</span>
          </button>
          <IconButton icon="edit" label={`Rename bookmark ${bookmark.label}`} onClick={() => setEditing(true)} />
          <IconButton icon="trash" label={`Delete bookmark ${bookmark.label}`} onClick={() => void api.removeBookmark(bookmark.id)} />
        </>
      )}
    </li>
  );
}

function HighlightRow({ highlight, api, onGoTo }: { highlight: Highlight; api: Annotations; onGoTo: Props['onGoTo'] }) {
  const [note, setNote] = useState(highlight.note ?? '');
  return (
    <li className="annot annot--stack">
      <button type="button" className={`annot__quote annot__quote--${highlight.color}`} onClick={() => onGoTo({ page: highlight.page, position: null })}>
        <span>{highlight.selectedText}</span>
        <span className="muted">Page {highlight.page}</span>
      </button>
      <div className="annot__colors" role="group" aria-label="Highlight colour">
        {HIGHLIGHT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`swatch swatch--${c}`}
            aria-label={c}
            aria-pressed={highlight.color === c}
            onClick={() => void api.updateHighlight(highlight.id, { color: c })}
          />
        ))}
        <IconButton icon="trash" label="Delete highlight" onClick={() => void api.removeHighlight(highlight.id)} />
      </div>
      <label className="sr-only" htmlFor={`hn-${highlight.id}`}>
        Note on this highlight
      </label>
      <textarea
        id={`hn-${highlight.id}`}
        className="textarea"
        placeholder="Add a note…"
        value={note}
        maxLength={LIMITS.highlightNote}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => {
          if (note.trim() !== (highlight.note ?? '')) void api.updateHighlight(highlight.id, { note });
        }}
      />
    </li>
  );
}

function NoteRow({ note, api, onGoTo }: { note: Note; api: Annotations; onGoTo: Props['onGoTo'] }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  if (editing) {
    return (
      <li className="annot annot--stack">
        <label className="sr-only" htmlFor={`nt-${note.id}`}>
          Note title
        </label>
        <input id={`nt-${note.id}`} className="input" value={title} maxLength={LIMITS.noteTitle} onChange={(e) => setTitle(e.target.value)} />
        <label className="sr-only" htmlFor={`nb-${note.id}`}>
          Note text
        </label>
        <textarea id={`nb-${note.id}`} className="textarea" value={body} maxLength={LIMITS.noteBody} onChange={(e) => setBody(e.target.value)} />
        <div className="details__row">
          <Button onClick={() => setEditing(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => void api.updateNote(note.id, title, body).then((ok) => ok && setEditing(false))}>
            Save
          </Button>
        </div>
      </li>
    );
  }
  return (
    <li className="annot annot--stack">
      <div className="annot__head">
        <strong>{note.title || 'Untitled note'}</strong>
        <span className="muted">{note.page !== null ? `Page ${note.page}` : ''}</span>
        <IconButton icon="edit" label="Edit note" onClick={() => setEditing(true)} />
        <IconButton icon="trash" label="Delete note" onClick={() => void api.removeNote(note.id)} />
      </div>
      {note.body && <p className="annot__body">{note.body}</p>}
      {note.page !== null && (
        <button type="button" className="link-button" onClick={() => onGoTo({ page: note.page, position: null })}>
          Go to page {note.page}
        </button>
      )}
    </li>
  );
}

export function AnnotationPanel({ isPdf, api, page, onGoTo }: Props) {
  const [tab, setTab] = useState<Tab>('bookmarks');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'bookmarks', label: 'Bookmarks', count: api.bookmarks.length },
    ...(isPdf ? [{ id: 'highlights' as const, label: 'Highlights', count: api.highlights.length }] : []),
    { id: 'notes', label: 'Notes', count: api.notes.length },
  ];

  return (
    <div className="annot-panel">
      <div role="tablist" aria-label="Annotations" className="toolbar__group">
        {tabs.map((t) => (
          <button key={t.id} role="tab" type="button" className="chip" aria-selected={tab === t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      {tab === 'bookmarks' &&
        (api.bookmarks.length === 0 ? (
          <p className="muted">No bookmarks yet. Use the bookmark button in the toolbar.</p>
        ) : (
          <ul className="annot-list">
            {api.bookmarks.map((b) => (
              <BookmarkRow key={b.id} bookmark={b} api={api} onGoTo={onGoTo} />
            ))}
          </ul>
        ))}

      {tab === 'highlights' &&
        (api.highlights.length === 0 ? (
          <p className="muted">Select text on the page, then choose a colour in the bar that appears.</p>
        ) : (
          <ul className="annot-list">
            {api.highlights.map((h) => (
              <HighlightRow key={h.id} highlight={h} api={api} onGoTo={onGoTo} />
            ))}
          </ul>
        ))}

      {tab === 'notes' && (
        <>
          <form
            className="annot-form"
            onSubmit={(e) => {
              e.preventDefault();
              void api.addNote(title, body, isPdf ? page : null).then((ok) => {
                if (ok) {
                  setTitle('');
                  setBody('');
                }
              });
            }}
          >
            <label className="field__label" htmlFor="new-note-title">
              New note {isPdf && page !== null ? `(page ${page})` : ''}
            </label>
            <input id="new-note-title" className="input" placeholder="Title" value={title} maxLength={LIMITS.noteTitle} onChange={(e) => setTitle(e.target.value)} />
            <label className="sr-only" htmlFor="new-note-body">
              Note text
            </label>
            <textarea id="new-note-body" className="textarea" placeholder="Write your note…" value={body} maxLength={LIMITS.noteBody} onChange={(e) => setBody(e.target.value)} />
            <Button type="submit" variant="primary" disabled={!title.trim() && !body.trim()}>
              Add note
            </Button>
          </form>
          {api.notes.length > 0 && (
            <ul className="annot-list">
              {api.notes.map((n) => (
                <NoteRow key={n.id} note={n} api={api} onGoTo={onGoTo} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
