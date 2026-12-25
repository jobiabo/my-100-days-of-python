import { DocumentThumbnail } from './DocumentThumbnail';
import type { DocumentRecord } from '../../types/document';
import { FORMAT_LABEL, formatDate } from './format';
import { useLibrary } from './LibraryContext';

interface Props {
  document: DocumentRecord;
  selected: boolean;
  onSelect: (id: string) => void;
}

export function DocumentCard({ document: doc, selected, onSelect }: Props) {
  const state = useLibrary().states.get(doc.id);
  return (
    <article className={`doc-card glass-card ${selected ? 'is-selected' : ''}`.trim()}>
      <button type="button" className="doc-card__button" aria-pressed={selected} onClick={() => onSelect(doc.id)}>
        <DocumentThumbnail document={doc} />
        <span className="doc-card__title">{doc.title}</span>
        <span className="doc-card__meta">{doc.author ?? 'Unknown author'}</span>
        {state?.progress != null && state.progress > 0 && <span className="doc-card__progress muted">{Math.round(state.progress * 100)}% read</span>}
        <span className="doc-card__foot">
          <span className="badge">{FORMAT_LABEL[doc.format]}</span>
          {state?.favorite && <span className="badge">★ Favourite</span>}
          <span className="muted">{formatDate(doc.importedAt)}</span>
        </span>
      </button>
    </article>
  );
}
