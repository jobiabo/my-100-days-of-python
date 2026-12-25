import { DocumentThumbnail } from './DocumentThumbnail';
import type { DocumentRecord } from '../../types/document';
import { FORMAT_LABEL, formatBytes, formatDate } from './format';

interface Props {
  document: DocumentRecord;
  selected: boolean;
  onSelect: (id: string) => void;
}

export function DocumentListItem({ document: doc, selected, onSelect }: Props) {
  return (
    <li className={`doc-row glass-card ${selected ? 'is-selected' : ''}`.trim()}>
      <button type="button" className="doc-row__button" aria-pressed={selected} onClick={() => onSelect(doc.id)}>
        <DocumentThumbnail document={doc} size="sm" />
        <span className="doc-row__main">
          <span className="doc-card__title">{doc.title}</span>
          <span className="doc-card__meta">{doc.author ?? 'Unknown author'}</span>
        </span>
        <span className="badge">{FORMAT_LABEL[doc.format]}</span>
        <span className="doc-row__extra muted">{formatBytes(doc.fileSize)}</span>
        <span className="doc-row__extra muted">{formatDate(doc.importedAt)}</span>
      </button>
    </li>
  );
}
