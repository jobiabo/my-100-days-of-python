import { loadPdfjs, pdfDocumentOptions } from '../pdf/pdfjs';
import { coverKeyForDocument, fileKeyForRecord, type FileStorage } from '../file-storage/types';
import type { DocumentRecord } from '../../types/document';

const COVER_WIDTH = 360; // px; enough for the 180 px details cover on a 2x screen

/** Renders page 1 of a PDF to a JPEG. */
export async function renderPdfCover(pdf: Blob): Promise<Blob> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument(pdfDocumentOptions(new Uint8Array(await pdf.arrayBuffer())));
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: COVER_WIDTH / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    canvas.width = 0;
    if (!blob) throw new Error('Could not encode the cover image.');
    return blob;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

export interface CoverService {
  /** Returns the stored cover, generating it first if needed. Null when the document has no cover. */
  load(doc: DocumentRecord): Promise<Blob | null>;
}

/**
 * Covers are derived data: generated from page 1 on first display (so documents imported before
 * covers existed, and restored backups, get them too), stored next to the file, and generated one
 * at a time so a big library never freezes the UI. A failure is remembered for the session.
 */
export function createCoverService(files: FileStorage): CoverService {
  const failed = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();

  return {
    async load(doc) {
      if (doc.format !== 'pdf' || doc.localAvailability !== 'available') return null;
      const key = coverKeyForDocument(doc.id);
      const existing = await files.get(key);
      if (existing) return existing;
      if (failed.has(doc.id)) return null;

      const job = queue.then(async () => {
        const again = await files.get(key); // another caller may have finished it meanwhile
        if (again) return again;
        const source = await files.get(fileKeyForRecord(doc));
        if (!source) return null;
        try {
          const cover = await renderPdfCover(source);
          await files.put(key, cover);
          return cover;
        } catch (e) {
          console.warn('Could not create a cover for', doc.id, e);
          failed.add(doc.id);
          return null;
        }
      });
      queue = job.catch(() => undefined);
      return job;
    },
  };
}
