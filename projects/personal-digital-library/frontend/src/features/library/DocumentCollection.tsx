import type { DocumentRecord } from '../../types/document';
import { DocumentCard } from './DocumentCard';
import { DocumentListItem } from './DocumentListItem';
import { useLibrary } from './LibraryContext';

interface Props {
  documents: DocumentRecord[];
  layout: 'grid' | 'list';
  label: string;
}

/** Renders documents as a grid or list and wires selection to the details panel. */
export function DocumentCollection({ documents, layout, label }: Props) {
  const { selectedId, select } = useLibrary();
  if (layout === 'list') {
    return (
      <ul className="doc-list" aria-label={label}>
        {documents.map((d) => (
          <DocumentListItem key={d.id} document={d} selected={d.id === selectedId} onSelect={select} />
        ))}
      </ul>
    );
  }
  return (
    <div className="doc-grid" role="list" aria-label={label}>
      {documents.map((d) => (
        <div role="listitem" key={d.id}>
          <DocumentCard document={d} selected={d.id === selectedId} onSelect={select} />
        </div>
      ))}
    </div>
  );
}
