import type { DocumentText } from '../../types/entities';
import type { DatabaseProvider } from './database';
import { promisifyRequest, runTransaction } from './idb';
import { STORES } from './schema';

/** Maximum characters indexed per document (keeps storage and search fast). */
export const MAX_INDEXED_CHARS = 4_000_000;

/** Offline search index: extracted text per document. Derived data — safe to rebuild or drop. */
export class TextStore {
  constructor(private readonly getDb: DatabaseProvider) {}

  async put(documentId: string, pages: string[]): Promise<void> {
    let budget = MAX_INDEXED_CHARS;
    let truncated = false;
    const kept: string[] = [];
    for (const page of pages) {
      if (budget <= 0) {
        truncated = true;
        break;
      }
      if (page.length > budget) {
        kept.push(page.slice(0, budget));
        truncated = true;
        budget = 0;
      } else {
        kept.push(page);
        budget -= page.length;
      }
    }
    const row: DocumentText = { documentId, pages: kept, truncated };
    const db = await this.getDb();
    await runTransaction(db, STORES.documentText, 'readwrite', (tx) =>
      promisifyRequest(tx.objectStore(STORES.documentText).put(row)),
    );
  }

  async get(documentId: string): Promise<DocumentText | undefined> {
    const db = await this.getDb();
    return runTransaction(db, STORES.documentText, 'readonly', (tx) =>
      promisifyRequest<DocumentText | undefined>(tx.objectStore(STORES.documentText).get(documentId)),
    );
  }

  async all(): Promise<DocumentText[]> {
    const db = await this.getDb();
    return runTransaction(db, STORES.documentText, 'readonly', (tx) =>
      promisifyRequest<DocumentText[]>(tx.objectStore(STORES.documentText).getAll()),
    );
  }

  async delete(documentId: string): Promise<void> {
    const db = await this.getDb();
    await runTransaction(db, STORES.documentText, 'readwrite', (tx) =>
      promisifyRequest(tx.objectStore(STORES.documentText).delete(documentId)),
    );
  }
}
