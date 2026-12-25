import { loadPdfjs, pdfDocumentOptions } from '../pdf/pdfjs';
import { MAX_INDEXED_CHARS } from '../local-db/textStore';

export interface PdfInfo {
  pageCount: number;
  title: string | null;
  author: string | null;
  /** Text of each page (index 0 = page 1). May be shorter than pageCount if the cap was hit. */
  pages: string[];
}

export class PdfUnreadableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfUnreadableError';
  }
}

const clean = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export async function extractPdf(blob: Blob): Promise<PdfInfo> {
  const pdfjs = await loadPdfjs();
  const bytes = new Uint8Array(await blob.arrayBuffer()); // PDF.js takes ownership of this copy
  const task = pdfjs.getDocument(pdfDocumentOptions(bytes));
  let pdf;
  try {
    pdf = await task.promise;
  } catch (e) {
    await task.destroy().catch(() => undefined);
    const name = (e as { name?: string } | null)?.name;
    if (name === 'PasswordException') throw new PdfUnreadableError('This PDF is password-protected. Remove the password and try again.');
    throw new PdfUnreadableError('This PDF is damaged or could not be read.');
  }
  try {
    let title: string | null = null;
    let author: string | null = null;
    try {
      const meta = await pdf.getMetadata();
      const info = meta.info as Record<string, unknown>;
      title = clean(info['Title']);
      author = clean(info['Author']);
    } catch {
      // Metadata is optional.
    }
    const pages: string[] = [];
    let budget = MAX_INDEXED_CHARS;
    for (let n = 1; n <= pdf.numPages && budget > 0; n++) {
      try {
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        let text = '';
        for (const item of content.items) {
          if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ');
        }
        text = text.replace(/[ \t]+/g, ' ').trim();
        pages.push(text);
        budget -= text.length;
        page.cleanup();
      } catch {
        pages.push(''); // one bad page must not fail the import
      }
    }
    return { pageCount: pdf.numPages, title, author, pages };
  } finally {
    await task.destroy();
  }
}
