import { useState } from 'react';
import { Button, IconButton } from '../components/Buttons';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { DocumentCollection } from '../features/library/DocumentCollection';
import { useLibrary } from '../features/library/LibraryContext';
import { filterAndSort, SORT_OPTIONS, type FormatFilter, type SortKey } from '../features/library/selectors';
import { FORMAT_LABEL } from '../features/library/format';
import { ContentResults } from '../features/search/ContentResults';
import { useContentSearch } from '../features/search/useContentSearch';
import { DOCUMENT_FORMATS } from '../types/document';

const FILTERS: { value: FormatFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  ...DOCUMENT_FORMATS.map((f) => ({ value: f, label: FORMAT_LABEL[f] })),
];

export function LibraryPage() {
  const { documents: allDocuments, status, error, reload, query, setQuery, pickAndImport } = useLibrary();
  const documents = allDocuments.filter(d => d.source !== 'platform');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState<SortKey>('added-desc');
  const [format, setFormat] = useState<FormatFilter>('all');
  const contentResults = useContentSearch(query, documents);

  const visible = filterAndSort(documents, { query, format, sort });
  const filtered = query.trim() !== '' || format !== 'all';
  const hasContentMatches = contentResults.some((r) => documents.some((d) => d.id === r.documentId));

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1>All documents</h1>
          <p className="muted" aria-live="polite">
            {status === 'ready' ? `${visible.length} of ${documents.length} shown` : ' '}
          </p>
        </div>
      </header>

      <div className="toolbar">
        <div className="toolbar__group" role="group" aria-label="Filter by file type">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" className="chip" aria-pressed={format === f.value} onClick={() => setFormat(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="toolbar__group">
          <label className="sr-only" htmlFor="sort">
            Sort by
          </label>
          <select id="sort" className="select toolbar__select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <IconButton icon="grid" label="Grid view" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')} />
          <IconButton icon="list" label="List view" aria-pressed={layout === 'list'} onClick={() => setLayout('list')} />
        </div>
      </div>

      {status === 'loading' && <LoadingState label="Loading your library…" />}
      {status === 'error' && <ErrorState message={error ?? 'Could not read your library.'} onRetry={() => void reload()} />}
      {status === 'ready' && documents.length === 0 && (
        <EmptyState
          icon="file"
          title="Your library is empty"
          actions={
            <Button variant="primary" icon="upload" onClick={pickAndImport}>
              Import documents
            </Button>
          }
        >
          Import PDF, DOCX or TXT files from this device. Everything stays on your device.
        </EmptyState>
      )}
      {status === 'ready' && documents.length > 0 && visible.length === 0 && filtered && !hasContentMatches && (
        <EmptyState
          icon="search"
          title="No matching documents"
          actions={
            <Button
              onClick={() => {
                setQuery('');
                setFormat('all');
              }}
            >
              Clear search and filters
            </Button>
          }
        >
          Search covers title, author, file name and the text inside your documents.
        </EmptyState>
      )}
      {status === 'ready' && visible.length > 0 && <DocumentCollection documents={visible} layout={layout} label="Documents" />}
      {status === 'ready' && <ContentResults results={contentResults} documents={documents} />}
    </div>
  );
}
