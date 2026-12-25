import { Link, useNavigate } from 'react-router-dom';
import { Button, PrimaryButton } from '../../components/Buttons';
import { DocumentThumbnail } from './DocumentThumbnail';
import { ProgressBar } from '../../components/ProgressBar';
import { EmptyState } from '../../components/States';
import { FORMAT_LABEL, formatBytes, formatDateTime } from './format';
import { useLibrary } from './LibraryContext';

/** Right-hand panel (UI spec §4.3). Missing metadata is shown gracefully, never as "undefined". */
export function DocumentDetails() {
  const { selectedDocument: doc, states, collections, links, openDialog, toggleFavourite } = useLibrary();
  const navigate = useNavigate();

  if (!doc) {
    return (
      <EmptyState icon="file" title="No document selected" compact>
        Select a document to see its details here.
      </EmptyState>
    );
  }

  const state = states.get(doc.id);
  const canRead = doc.localAvailability === 'available';
  const myCollections = collections.filter((c) => links.some((l) => l.documentId === doc.id && l.collectionId === c.id));

  return (
    <div className="details">
      <div className="details__cover">
        <DocumentThumbnail document={doc} />
      </div>
      <div>
        <h2 className="details__title">{doc.title}</h2>
        <p className="muted">{doc.author ?? 'Unknown author'}</p>
      </div>

      <ProgressBar value={state?.progress ?? null} />

      <dl className="details__meta">
        <div>
          <dt>Type</dt>
          <dd>{FORMAT_LABEL[doc.format]}</dd>
        </div>
        <div>
          <dt>Pages</dt>
          <dd>{doc.pageCount ?? '—'}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{doc.fileSize > 0 ? formatBytes(doc.fileSize) : '—'}</dd>
        </div>
        <div>
          <dt>Added</dt>
          <dd>{formatDateTime(doc.importedAt)}</dd>
        </div>
        {state?.lastOpenedAt && (
          <div>
            <dt>Last opened</dt>
            <dd>{formatDateTime(state.lastOpenedAt)}</dd>
          </div>
        )}
        <div>
          <dt>On this device</dt>
          <dd>{canRead ? 'File stored' : 'Record only (no file)'}</dd>
        </div>
        {myCollections.length > 0 && (
          <div>
            <dt>Collections</dt>
            <dd>{myCollections.map((c) => c.name).join(', ')}</dd>
          </div>
        )}
      </dl>

      {doc.description && <p className="details__description">{doc.description}</p>}

      <div className="details__actions">
        <PrimaryButton icon="book" disabled={!canRead} onClick={() => navigate(`/read/${doc.id}`)}>
          {state?.lastOpenedAt ? 'Continue reading' : 'Read now'}
        </PrimaryButton>
        <div className="details__row">
          <Button icon="heart" aria-pressed={state?.favorite ?? false} onClick={() => void toggleFavourite(doc.id)}>
            {state?.favorite ? 'Unfavourite' : 'Favourite'}
          </Button>
          <Button icon="folder" onClick={() => openDialog({ kind: 'collections', id: doc.id })}>
            Collections
          </Button>
        </div>
        {doc.source === 'platform' ? <Link className="btn btn--secondary" to={'/books/' + doc.id}>Manage book &amp; download</Link> : <div className="details__row">
          <Button icon="edit" onClick={() => openDialog({ kind: 'edit', id: doc.id })}>
            Edit details
          </Button>
          <Button icon="trash" onClick={() => openDialog({ kind: 'delete', id: doc.id })}>
            Delete
          </Button>
        </div>}
        {!canRead && <p className="muted details__note">This record has no stored file, so it cannot be opened.</p>}
      </div>
    </div>
  );
}
