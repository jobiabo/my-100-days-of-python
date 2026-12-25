import { useState, type FormEvent } from 'react';
import { Button, PrimaryButton } from '../../components/Buttons';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { DOCUMENT_FORMATS, type DocumentFormat, type DocumentRecord } from '../../types/document';
import { NotFoundError, ValidationError, VersionConflictError } from '../../services/local-db/errors';
import { LIMITS } from '../../services/local-db/validation';
import { FORMAT_LABEL } from './format';
import { useLibrary } from './LibraryContext';

function describeError(error: unknown): { field?: string; message: string } {
  if (error instanceof ValidationError) return { field: error.field, message: error.message };
  if (error instanceof VersionConflictError) {
    return { message: 'This document was changed in another tab. Close this dialog and reopen it to see the latest version.' };
  }
  if (error instanceof NotFoundError) return { message: 'This document no longer exists.' };
  console.error('Unexpected document error:', error);
  return { message: 'Could not save. Your library was not changed. Please try again.' };
}

function DocumentForm({ existing, onDone }: { existing: DocumentRecord; onDone: () => void }) {
  const { updateDocument } = useLibrary();
  const toast = useToast();
  const [title, setTitle] = useState(existing.title);
  const [author, setAuthor] = useState(existing.author ?? '');
  const [format, setFormat] = useState<DocumentFormat>(existing.format);
  const [description, setDescription] = useState(existing.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const input = { title, author, format, description };
      await updateDocument(existing.id, input, existing.version);
      toast.success('Document details saved.');
      onDone();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  const titleError = error?.field === 'title' ? error.message : null;
  const otherError = error && error.field !== 'title' ? error.message : null;

  return (
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <div className="field">
        <label className="field__label" htmlFor="doc-title">
          Title
        </label>
        <input
          id="doc-title"
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={LIMITS.title}
          required
          autoFocus
          aria-invalid={titleError ? true : undefined}
          aria-describedby={titleError ? 'doc-title-error' : undefined}
        />
        {titleError && (
          <p id="doc-title-error" className="field__error" role="alert">
            {titleError}
          </p>
        )}
      </div>
      <div className="field">
        <label className="field__label" htmlFor="doc-author">
          Author <span className="muted">(optional)</span>
        </label>
        <input id="doc-author" className="input" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={LIMITS.author} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor="doc-format">
          File type
        </label>
        <select id="doc-format" className="select" value={format} disabled={existing.localAvailability === 'available'} onChange={(e) => setFormat(e.target.value as DocumentFormat)}>
          {DOCUMENT_FORMATS.map((f) => (
            <option key={f} value={f}>
              {FORMAT_LABEL[f]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label" htmlFor="doc-description">
          Description <span className="muted">(optional)</span>
        </label>
        <textarea id="doc-description" className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={LIMITS.description} />
      </div>
      {otherError && (
        <p className="field__error" role="alert">
          {otherError}
        </p>
      )}
      <div className="dialog__actions">
        <Button onClick={onDone}>Cancel</Button>
        <PrimaryButton type="submit" loading={saving}>
          Save changes
        </PrimaryButton>
      </div>
    </form>
  );
}

function DeleteConfirm({ doc, onDone }: { doc: DocumentRecord; onDone: () => void }) {
  const { deleteDocument } = useLibrary();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await deleteDocument(doc.id);
      toast.success(`“${doc.title}” was deleted.`);
      onDone();
    } catch (e) {
      toast.error(describeError(e).message);
      setBusy(false);
    }
  }

  return (
    <>
      <p>
        Delete <strong>{doc.title}</strong> from your library? This removes the document, its stored file, notes, highlights and bookmarks from this device. This cannot be undone (keep a backup if unsure).
      </p>
      <div className="dialog__actions">
        <Button onClick={onDone}>Cancel</Button>
        <Button variant="danger" icon="trash" loading={busy} onClick={confirm}>
          Delete
        </Button>
      </div>
    </>
  );
}

function CollectionsPicker({ doc, onDone }: { doc: DocumentRecord; onDone: () => void }) {
  const { collections, links, setDocumentCollections, createCollection } = useLibrary();
  const toast = useToast();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(links.filter((l) => l.documentId === doc.id).map((l) => l.collectionId)));
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function addNew() {
    setError(null);
    try {
      const created = await createCollection(newName);
      setChosen((current) => new Set(current).add(created.id));
      setNewName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the collection.');
    }
  }

  async function save() {
    setBusy(true);
    try {
      await setDocumentCollections(doc.id, [...chosen]);
      toast.success('Collections updated.');
      onDone();
    } catch (e) {
      console.error(e);
      setError('Could not save. Nothing was changed.');
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
      {collections.length === 0 ? (
        <p className="muted">You have no collections yet. Create one below.</p>
      ) : (
        <fieldset className="check-list">
          <legend className="sr-only">Collections for {doc.title}</legend>
          {collections.map((c) => (
            <label key={c.id} className="check-list__item">
              <input type="checkbox" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} />
              <span>{c.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="field">
        <label className="field__label" htmlFor="new-collection">
          New collection
        </label>
        <div className="inline-form">
          <input id="new-collection" className="input" value={newName} maxLength={120} onChange={(e) => setNewName(e.target.value)} />
          <Button onClick={() => void addNew()} disabled={newName.trim() === ''}>
            Create
          </Button>
        </div>
      </div>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog__actions">
        <Button onClick={onDone}>Cancel</Button>
        <PrimaryButton loading={busy} onClick={() => void save()}>
          Save
        </PrimaryButton>
      </div>
    </div>
  );
}

function DuplicateDialog() {
  const { duplicatePrompt } = useLibrary();
  const p = duplicatePrompt;
  return (
    <Dialog open={!!p} onClose={() => p?.resolve('skip')} title="This file is already in your library">
      {p && (
        <>
          <p>
            <strong>{p.prepared.file.name}</strong> has exactly the same content as{' '}
            <strong>{p.prepared.duplicates[0]?.title ?? 'an existing document'}</strong>
            {p.prepared.duplicates.length > 1 ? ` and ${p.prepared.duplicates.length - 1} more` : ''}. Import it again anyway?
          </p>
          <div className="dialog__actions">
            <Button onClick={() => p.resolve('skip')}>Skip this file</Button>
            <PrimaryButton onClick={() => p.resolve('import')}>Import anyway</PrimaryButton>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** Renders whichever document dialog the library state asks for. Mounted once in the app shell. */
export function DocumentDialogs() {
  const { dialog, closeDialog, documents } = useLibrary();
  const target = dialog ? documents.find((d) => d.id === dialog.id) : undefined;

  return (
    <>
      <Dialog open={dialog?.kind === 'edit' && !!target} onClose={closeDialog} title="Edit details">
        {target && <DocumentForm existing={target} onDone={closeDialog} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'delete' && !!target} onClose={closeDialog} title="Delete document?">
        {target && <DeleteConfirm doc={target} onDone={closeDialog} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'collections' && !!target} onClose={closeDialog} title="Add to collections">
        {target && <CollectionsPicker doc={target} onDone={closeDialog} />}
      </Dialog>
      <DuplicateDialog />
    </>
  );
}
