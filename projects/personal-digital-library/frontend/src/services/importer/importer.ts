import type { DocumentRecord, DocumentFormat } from '../../types/document';
import type { FileStorage } from '../file-storage/types';
import { fileKeyForDocument } from '../file-storage/types';
import { sha256Hex } from '../crypto/hash';
import type { DocumentRepository } from '../local-db/documentRepository';
import { newId } from '../local-db/ids';
import type { TextStore } from '../local-db/textStore';
import { extractDocx } from './docx';
import { extractPdf } from './pdfText';

/** Open decision P-?: maximum size is a constant for now; make it a setting later. */
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

export interface PreparedImport {
  file: File;
  format: DocumentFormat;
  hash: string;
  title: string;
  author: string | null;
  pageCount: number | null;
  /** Extracted text per page, for the offline search index. */
  pages: string[];
  /** PDF with (almost) no selectable text — likely a scan (OCR is out of scope for v1). */
  scanned: boolean;
  /** Live documents with identical content (FR-03). */
  duplicates: DocumentRecord[];
}

export interface Importer {
  prepare(file: File): Promise<PreparedImport>;
  commit(prepared: PreparedImport): Promise<DocumentRecord>;
}

const EXTENSIONS: Record<string, DocumentFormat> = { pdf: 'pdf', docx: 'docx', txt: 'txt' };

export function formatFromFileName(name: string): DocumentFormat | null {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  return EXTENSIONS[ext] ?? null;
}

/** Checks the real file signature, not just the extension (Blueprint §11). */
export async function verifySignature(file: Blob, format: DocumentFormat): Promise<void> {
  const head = new Uint8Array(await file.slice(0, 8192).arrayBuffer());
  if (format === 'pdf') {
    const text = new TextDecoder('latin1').decode(head.subarray(0, 1024));
    if (!text.includes('%PDF-')) throw new ImportError('This file is not a real PDF (its contents do not match its extension).');
  } else if (format === 'docx') {
    if (!(head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4)) {
      throw new ImportError('This file is not a real DOCX document (its contents do not match its extension).');
    }
  } else if (head.includes(0)) {
    throw new ImportError('This file does not look like plain text (it contains binary data).');
  }
}

export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return base === '' ? 'Untitled document' : base.slice(0, 500);
}

function pickTitle(metaTitle: string | null, fileName: string): string {
  const t = metaTitle?.trim();
  if (t && t.length <= 500 && !/^(untitled|microsoft word|document\d*)\b/i.test(t)) return t;
  return titleFromFileName(fileName);
}

export interface ImporterDeps {
  documents: DocumentRepository;
  files: FileStorage;
  texts: Pick<TextStore, 'put'>;
}

export function createImporter({ documents, files, texts }: ImporterDeps): Importer {
  return {
    async prepare(file) {
      const format = formatFromFileName(file.name);
      if (!format) throw new ImportError('Only PDF, DOCX and TXT files can be imported.');
      if (file.size === 0) throw new ImportError('This file is empty.');
      if (file.size > MAX_IMPORT_BYTES) {
        throw new ImportError(`This file is larger than the ${Math.round(MAX_IMPORT_BYTES / 1024 / 1024)} MB import limit.`);
      }
      await verifySignature(file, format);
      const hash = await sha256Hex(file);

      let metaTitle: string | null = null;
      let author: string | null = null;
      let pageCount: number | null = null;
      let pages: string[];
      let scanned = false;

      if (format === 'pdf') {
        const info = await extractPdf(file);
        metaTitle = info.title;
        author = info.author;
        pageCount = info.pageCount;
        pages = info.pages;
        scanned = info.pages.join('').trim().length < info.pageCount * 10;
      } else if (format === 'docx') {
        const doc = await extractDocx(file);
        metaTitle = doc.title;
        author = doc.author;
        pages = [doc.paragraphs.join('\n')];
      } else {
        let text: string;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        } catch {
          throw new ImportError('This text file is not valid UTF-8, so it cannot be read reliably.');
        }
        pages = [text];
      }

      return {
        file,
        format,
        hash,
        title: pickTitle(metaTitle, file.name),
        author: author ? author.slice(0, 300) : null,
        pageCount,
        pages,
        scanned,
        duplicates: await documents.findByContentHash(hash),
      };
    },

    async commit(p) {
      const id = newId();
      const key = fileKeyForDocument(id);
      // File bytes first: a record must never point at a file that was not stored.
      await files.put(key, p.file);
      try {
        const doc = await documents.create({
          id,
          title: p.title,
          format: p.format,
          author: p.author,
          fileName: p.file.name.slice(0, 255),
          fileSize: p.file.size,
          contentHash: p.hash,
          pageCount: p.pageCount,
          localAvailability: 'available',
        });
        try {
          await texts.put(doc.id, p.pages);
        } catch (e) {
          console.warn('Search index could not be written for', doc.id, e); // non-fatal
        }
        return doc;
      } catch (e) {
        await files.delete(key).catch(() => undefined);
        throw e;
      }
    },
  };
}
