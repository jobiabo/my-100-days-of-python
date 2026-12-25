import { useEffect, useState } from 'react';
import { useServices } from '../../app/ServicesContext';
import { FileThumbnail } from '../../components/FileThumbnail';
import type { DocumentRecord } from '../../types/document';

interface Props {
  document: DocumentRecord;
  size?: 'sm' | 'md';
}

/** The document's cover (page 1 of a PDF) when available, otherwise the format placeholder. */
export function DocumentThumbnail({ document: doc, size = 'md' }: Props) {
  const { covers } = useServices();
  const [cover, setCover] = useState<{ id: string; url: string } | null>(null);
  const eligible = doc.format === 'pdf' && doc.localAvailability === 'available';

  useEffect(() => {
    if (!eligible) return;
    let cancelled = false;
    let url: string | null = null;
    covers.load(doc).then(
      (blob) => {
        if (cancelled || !blob) return;
        url = URL.createObjectURL(blob);
        setCover({ id: doc.id, url });
      },
      (e: unknown) => console.warn('Cover unavailable:', e),
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // Re-run only when the document identity or its file changes, not on every metadata edit.
  }, [covers, doc.id, doc.contentHash, eligible]); // eslint-disable-line react-hooks/exhaustive-deps

  if (eligible && cover?.id === doc.id) {
    return (
      <div className={`thumb thumb--cover ${size === 'sm' ? 'thumb--sm' : ''}`.trim()}>
        <img src={cover.url} alt="" loading="lazy" draggable={false} />
      </div>
    );
  }
  return <FileThumbnail format={doc.format} size={size} />;
}
