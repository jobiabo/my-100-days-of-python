import type { DocumentFormat } from '../types/document';
import { Icon } from './Icon';

interface FileThumbnailProps {
  format: DocumentFormat;
  size?: 'sm' | 'md';
}

/**
 * Placeholder for documents without a cover. The format is spelled out as text, so the file type
 * is never communicated by colour alone (UI spec §10). Real covers/thumbnails arrive with the reader.
 */
export function FileThumbnail({ format, size = 'md' }: FileThumbnailProps) {
  return (
    <div className={`thumb thumb--${format} ${size === 'sm' ? 'thumb--sm' : ''}`.trim()} aria-hidden="true">
      <Icon name="file" />
      <span className="thumb__label">{format.toUpperCase()}</span>
    </div>
  );
}
