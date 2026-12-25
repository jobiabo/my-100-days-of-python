import { describe, expect, it } from 'vitest';
import { freshDatabase } from '../../../test/helpers';
import { sha256Hex } from '../../../services/crypto/hash';
import { IdbFileStorage } from '../../../services/file-storage/idbFileStorage';
import { fileKeyForDocument } from '../../../services/file-storage/types';
import { IndexedDbDocumentRepository } from '../../../services/local-db/documentRepository';
import { createStores } from '../../../services/local-db/stores';
import { createZip } from '../../../services/zip/zip';
import { BackupError, createBackup, restoreBackup } from '../backup';

function library() {
  const { provider } = freshDatabase();
  return {
    provider,
    files: new IdbFileStorage(provider),
    documents: new IndexedDbDocumentRepository(provider),
    stores: createStores(provider),
    deps: { database: provider, files: new IdbFileStorage(provider) },
  };
}

async function addBook(lib: ReturnType<typeof library>, title: string, bytes: number[]) {
  const data = new Uint8Array(bytes);
  const hash = await sha256Hex(data);
  const doc = await lib.documents.create({ title, format: 'txt', fileSize: data.length, contentHash: hash, localAvailability: 'available' });
  await lib.files.put(fileKeyForDocument(doc.id), new Blob([data]));
  await lib.stores.text.put(doc.id, [title]);
  return doc;
}

describe('backup and restore', () => {
  it('round-trips documents, files, annotations and search text into a fresh library', async () => {
    const a = library();
    const book = await addBook(a, 'Go Book', [1, 2, 3, 4]);
    const collection = await a.stores.collections.create({ name: 'Go', description: null });
    await a.stores.collectionDocuments.upsert(`${collection.id}:${book.id}`, { collectionId: collection.id, documentId: book.id, addedAt: 'x' });
    await a.stores.notes.create({ documentId: book.id, highlightId: null, page: null, title: 'N', body: 'body' });
    await a.stores.highlights.create({ documentId: book.id, page: 1, selectedText: 'q', rects: [{ x: 0, y: 0, w: 1, h: 1 }], color: 'green', note: null });
    await a.stores.bookmarks.create({ documentId: book.id, label: 'bm', page: 2, position: null });

    const { blob, documents, missingFiles } = await createBackup(a.deps);
    expect(documents).toBe(1);
    expect(missingFiles).toBe(0);

    const b = library();
    const summary = await restoreBackup(blob, b.deps);
    expect(summary.added['documents']).toBe(1);
    expect(summary.filesRestored).toBe(1);
    expect(summary.skippedInvalid).toBe(0);

    expect((await b.documents.list()).map((d) => d.title)).toEqual(['Go Book']);
    expect(new Uint8Array(await (await b.files.get(fileKeyForDocument(book.id)))!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(await b.stores.notes.all()).toHaveLength(1);
    expect(await b.stores.highlights.all()).toHaveLength(1);
    expect(await b.stores.bookmarks.all()).toHaveLength(1);
    expect(await b.stores.collectionDocuments.all()).toHaveLength(1);
    expect((await b.stores.text.get(book.id))?.pages).toEqual(['Go Book']);
  });

  it('never overwrites what is already on the device (restoring twice is harmless)', async () => {
    const a = library();
    const book = await addBook(a, 'Original', [9]);
    const { blob } = await createBackup(a.deps);
    await a.documents.update(book.id, { title: 'Edited after backup' });

    const summary = await restoreBackup(blob, a.deps);
    expect(summary.skippedExisting).toBeGreaterThan(0);
    expect((await a.documents.list()).map((d) => d.title)).toEqual(['Edited after backup']);
  });

  it('revives a document that was deleted locally after the backup', async () => {
    const a = library();
    const book = await addBook(a, 'Deleted later', [5, 6]);
    const { blob } = await createBackup(a.deps);
    await a.documents.delete(book.id);
    await a.files.delete(fileKeyForDocument(book.id));
    expect(await a.documents.list()).toEqual([]);

    await restoreBackup(blob, a.deps);
    expect((await a.documents.list()).map((d) => d.title)).toEqual(['Deleted later']);
    expect(await a.files.get(fileKeyForDocument(book.id))).not.toBeNull();
  });

  it('rejects files that are not backups, and skips documents whose file is corrupt', async () => {
    const a = library();
    await expect(restoreBackup(new Blob(['hello']), a.deps)).rejects.toBeInstanceOf(BackupError);
    const notBackup = await createZip([{ name: 'x.txt', data: new Uint8Array([1]) }]);
    await expect(restoreBackup(notBackup, a.deps)).rejects.toBeInstanceOf(BackupError);

    const src = library();
    const book = await addBook(src, 'Tampered', [1, 2, 3]);
    const { blob } = await createBackup(src.deps);
    // Rebuild the archive with different bytes for the same document file.
    const { readZip } = await import('../../../services/zip/zip');
    const entries = await readZip(blob);
    const rebuilt = await createZip(
      await Promise.all(
        entries.map(async (e) => ({ name: e.name, data: e.name === `files/${fileKeyForDocument(book.id)}` ? new Uint8Array([9, 9, 9]) : await e.read() })),
      ),
    );
    const dest = library();
    const summary = await restoreBackup(rebuilt, dest.deps);
    expect(summary.skippedInvalid).toBeGreaterThan(0);
    expect(await dest.documents.list()).toEqual([]);
  });
});
