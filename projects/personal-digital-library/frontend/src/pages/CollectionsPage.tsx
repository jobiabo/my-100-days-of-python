import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, PrimaryButton } from '../components/Buttons';
import { Dialog } from '../components/Dialog';
import { GlassCard } from '../components/Glass';
import { EmptyState } from '../components/States';
import { useToast } from '../components/Toast';
import { DocumentCollection } from '../features/library/DocumentCollection';
import { useLibrary } from '../features/library/LibraryContext';
import { documentsInCollection } from '../features/library/views';

function NameForm({ initial, submitLabel, onSubmit, onCancel }: { initial: string; submitLabel: string; onSubmit: (name: string) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <div className="field">
        <label className="field__label" htmlFor="collection-name">
          Name
        </label>
        <input id="collection-name" className="input" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="dialog__actions">
        <Button onClick={onCancel}>Cancel</Button>
        <PrimaryButton type="submit" loading={busy}>
          {submitLabel}
        </PrimaryButton>
      </div>
    </form>
  );
}

export function CollectionsPage() {
  const { collectionId } = useParams();
  const { collections, documents, links, createCollection, renameCollection, deleteCollection } = useLibrary();
  const toast = useToast();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'create' | 'rename' | 'delete' | null>(null);

  const current = collectionId ? collections.find((c) => c.id === collectionId) : undefined;

  if (collectionId && !current) {
    return (
      <div className="page">
        <EmptyState icon="folder" title="Collection not found" actions={<Button onClick={() => navigate('/collections')}>All collections</Button>}>
          It may have been deleted.
        </EmptyState>
      </div>
    );
  }

  if (current) {
    const docs = documentsInCollection(documents, links, current.id);
    return (
      <div className="page">
        <header className="page__header">
          <div>
            <p>
              <Link to="/collections">← All collections</Link>
            </p>
            <h1>{current.name}</h1>
            <p className="muted">{docs.length} document{docs.length === 1 ? '' : 's'}</p>
          </div>
          <div className="toolbar__group">
            <Button icon="edit" onClick={() => setDialog('rename')}>
              Rename
            </Button>
            <Button icon="trash" onClick={() => setDialog('delete')}>
              Delete
            </Button>
          </div>
        </header>
        {docs.length === 0 ? (
          <EmptyState icon="folder" title="This collection is empty" compact>
            Select a document in your library and choose “Collections” to add it here.
          </EmptyState>
        ) : (
          <DocumentCollection documents={docs} layout="grid" label={`Documents in ${current.name}`} />
        )}
        <Dialog open={dialog === 'rename'} onClose={() => setDialog(null)} title="Rename collection">
          <NameForm
            initial={current.name}
            submitLabel="Save"
            onCancel={() => setDialog(null)}
            onSubmit={async (name) => {
              await renameCollection(current.id, name);
              setDialog(null);
            }}
          />
        </Dialog>
        <Dialog open={dialog === 'delete'} onClose={() => setDialog(null)} title="Delete collection?">
          <p>
            Delete <strong>{current.name}</strong>? The documents inside are kept; only the collection is removed.
          </p>
          <div className="dialog__actions">
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button
              variant="danger"
              icon="trash"
              onClick={() => {
                void deleteCollection(current.id).then(
                  () => {
                    toast.success('Collection deleted.');
                    navigate('/collections');
                  },
                  () => toast.error('Could not delete the collection.'),
                );
              }}
            >
              Delete
            </Button>
          </div>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1>Collections</h1>
          <p className="muted">Group documents into shelves. A document can be in several collections.</p>
        </div>
        <Button icon="plus" onClick={() => setDialog('create')}>
          New collection
        </Button>
      </header>
      {collections.length === 0 ? (
        <EmptyState icon="folder" title="No collections yet" compact>
          Create one, for example “Go Programming” or “Research”.
        </EmptyState>
      ) : (
        <ul className="result-list">
          {collections.map((c) => {
            const count = links.filter((l) => l.collectionId === c.id).length;
            return (
              <li key={c.id}>
                <GlassCard className="result">
                  <h3 className="result__title">
                    <Link to={`/collections/${c.id}`}>{c.name}</Link>
                  </h3>
                  <p className="muted">{count} document{count === 1 ? '' : 's'}</p>
                </GlassCard>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={dialog === 'create'} onClose={() => setDialog(null)} title="New collection">
        <NameForm
          initial=""
          submitLabel="Create"
          onCancel={() => setDialog(null)}
          onSubmit={async (name) => {
            await createCollection(name);
            toast.success('Collection created.');
            setDialog(null);
          }}
        />
      </Dialog>
    </div>
  );
}
