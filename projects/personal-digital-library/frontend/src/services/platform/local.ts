import type { Services } from '../../app/services';
import { runTransaction, promisifyRequest } from '../local-db/idb';
import { STORES } from '../local-db/schema';
import { fileKeyForRecord, coverKeyForDocument } from '../file-storage/types';
import type { Book } from './client';

export interface CachedBook {
  id: string;
  book: Book;
  saved: boolean;
}
export async function cacheBooks(services: Services, books: Book[], saved?: boolean) {
  const db = await services.database();
  await runTransaction(db, STORES.platformBooks, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.platformBooks);
    for (const book of books) {
      const old = await promisifyRequest<CachedBook | undefined>(store.get(book.id));
      await promisifyRequest(store.put({ id: book.id, book, saved: saved ?? old?.saved ?? false }));
    }
  });
}
export async function cachedBooks(services: Services): Promise<CachedBook[]> {
  return runTransaction(await services.database(), STORES.platformBooks, 'readonly', (tx) =>
    promisifyRequest<CachedBook[]>(tx.objectStore(STORES.platformBooks).getAll()),
  );
}
export async function replaceSavedBooks(services: Services, books: Book[]) {
  const db = await services.database();
  await runTransaction(db, STORES.platformBooks, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.platformBooks);
    const existing = await promisifyRequest<CachedBook[]>(store.getAll());
    const ids = new Set(books.map((b) => b.id));
    for (const row of existing)
      if (row.saved && !ids.has(row.id))
        await promisifyRequest(store.put({ ...row, saved: false }));
    for (const book of books) await promisifyRequest(store.put({ id: book.id, book, saved: true }));
  });
}
export async function installDownload(services: Services, book: Book, blob: Blob) {
  const old = await services.documents.getById(book.id);
  if (old?.platformVersion && old.platformVersion > book.fileVersion)
    throw new Error('A newer version is already installed.');
  if (old && old.source !== 'platform')
    throw new Error('A personal file has the same identifier. Download stopped.');
  const fields = {
    source: 'platform' as const,
    platformBookId: book.id,
    platformVersion: book.fileVersion,
    title: book.title,
    author: book.author,
    description: book.description,
    format: 'pdf' as const,
    fileName: 'book.pdf',
    fileSize: book.fileSize,
    pageCount: book.pageCount,
    contentHash: book.contentHash,
    localAvailability: 'available' as const,
  };
  const key = fileKeyForRecord({ id: book.id, ...fields });
  // Commit a version-specific file first. Until metadata commits, the prior version is untouched.
  await services.files.put(key, blob);
  try {
    if (old) await services.documents.update(book.id, fields, { expectedVersion: old.version });
    else await services.documents.create({ id: book.id, ...fields });
  } catch (error) {
    const current = await services.documents.getById(book.id).catch(() => undefined);
    if (!current || fileKeyForRecord(current) !== key)
      await services.files.delete(key).catch(() => undefined);
    throw error;
  }
  if (old && fileKeyForRecord(old) !== key)
    await services.files.delete(fileKeyForRecord(old)).catch(() => undefined);
  await services.files.delete(coverKeyForDocument(book.id)).catch(() => undefined);
  await cacheBooks(services, [book]).catch((error) =>
    console.warn('Book saved, but discovery cache could not be updated.', error),
  );
}
export async function removeDownload(services: Services, id: string) {
  const doc = await services.documents.getById(id);
  if (!doc || doc.source !== 'platform') return;
  await services.documents.update(
    id,
    { localAvailability: 'missing' },
    { expectedVersion: doc.version },
  );
  await services.files.delete(fileKeyForRecord(doc));
  // Retain annotations, reading progress and metadata, even if not saved.
}
