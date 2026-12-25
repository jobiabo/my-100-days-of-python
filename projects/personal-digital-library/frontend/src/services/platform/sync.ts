import type { Services } from '../../app/services';
import type { DocumentRecord } from '../../types/document';
import { promisifyRequest, runTransaction } from '../local-db/idb';
import { STORES } from '../local-db/schema';
import type { OutboxOperation } from '../local-db/outbox';
import type { Entity } from '../../types/entities';
import type { CachedBook } from './local';
import { newId } from '../local-db/ids';
import { jsonRequest, platformRequest, type Book } from './client';
const ALLOWED = new Set(['reading_state', 'reading_session', 'bookmark', 'note', 'highlight']);

export async function pendingOperations(services: Services) {
  const db = await services.database();
  return runTransaction(db, [STORES.documents, STORES.syncOutbox], 'readonly', async (tx) => {
    const docs = await promisifyRequest<DocumentRecord[]>(
      tx.objectStore(STORES.documents).getAll(),
    );
    const ids = new Set(docs.filter((d) => d.source === 'platform').map((d) => d.id));
    const rows = await promisifyRequest<OutboxOperation[]>(
      tx.objectStore(STORES.syncOutbox).getAll(),
    );
    return rows.flatMap((op) => {
      if (
        op.status === 'done' ||
        !ALLOWED.has(op.entityType) ||
        !op.payload ||
        typeof op.payload !== 'object'
      )
        return [];
      const payload = op.payload as { documentId?: string };
      const bookId = payload.documentId ?? (op.entityType === 'reading_state' ? op.entityId : null);
      return bookId && ids.has(bookId) ? [{ ...op, bookId }] : [];
    });
  });
}

async function syncDevice(services: Services): Promise<string> {
  return runTransaction(await services.database(), STORES.meta, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.meta);
    const current = await promisifyRequest<{ key: string; value: string } | undefined>(
      store.get('platform-sync-device'),
    );
    if (current) return current.value;
    const value = newId();
    await promisifyRequest(store.put({ key: 'platform-sync-device', value }));
    return value;
  });
}

export async function flushReading(services: Services) {
  const rows = await pendingOperations(services);
  if (!rows.length) return 0;
  // Small batches bound request size; acknowledge by exact operation id, never by a timestamp.
  const batch = rows.slice(0, 10);
  const deviceId = await syncDevice(services);
  const response = await platformRequest<{ acknowledged: string[] }>(
    '/me/sync',
    jsonRequest('POST', { operations: batch.map((op) => ({ ...op, deviceId })) }),
    services,
  );
  const acknowledged = new Set(response.acknowledged);
  await runTransaction(await services.database(), STORES.syncOutbox, 'readwrite', async (tx) => {
    for (const row of batch)
      if (acknowledged.has(row.operationId) && row.seq !== undefined)
        await promisifyRequest(tx.objectStore(STORES.syncOutbox).delete(row.seq));
  });
  return rows.length - batch.filter((r) => acknowledged.has(r.operationId)).length;
}

const ENTITY_STORES: Record<string, string> = {
  reading_state: STORES.readingState,
  reading_session: STORES.sessions,
  bookmark: STORES.bookmarks,
  highlight: STORES.highlights,
  note: STORES.notes,
};
interface RemoteOperation {
  sequence: string;
  operationId: string;
  deviceId: string;
  bookId: string;
  entityId: string;
  entityType: string;
  operation: 'upsert' | 'delete';
  baseVersion: number | null;
  payload: Entity & { documentId?: string };
  book: Book;
}
interface RemoteBatch {
  operations: RemoteOperation[];
  cursor: string;
  more: boolean;
}
type Cursor = { key: string; value: string };

/** Pull is idempotent. The cursor and records commit atomically, including conflict copies. */
export async function pullReading(services: Services): Promise<boolean> {
  const db = await services.database();
  const device = await syncDevice(services);
  const cursor = await runTransaction(db, STORES.meta, 'readonly', (tx) =>
    promisifyRequest<Cursor | undefined>(tx.objectStore(STORES.meta).get('platform-sync-cursor')),
  );
  const batch = await platformRequest<RemoteBatch>(
    '/me/sync?after=' + encodeURIComponent(cursor?.value ?? '0'),
    {},
    services,
  );
  if (!batch.operations.length) return false;
  const stores = [
    STORES.meta,
    STORES.documents,
    STORES.platformBooks,
    ...Object.values(ENTITY_STORES),
  ];
  await runTransaction(db, stores, 'readwrite', async (tx) => {
    const meta = tx.objectStore(STORES.meta);
    const current = await promisifyRequest<Cursor | undefined>(meta.get('platform-sync-cursor'));
    // Another tab may have applied a newer batch while this request was running.
    if (BigInt(current?.value ?? '0') >= BigInt(batch.cursor)) return;
    for (const op of batch.operations) {
      if (BigInt(op.sequence) <= BigInt(current?.value ?? '0') || op.deviceId === device) continue;
      const name = ENTITY_STORES[op.entityType];
      if (!name) throw new Error('Unsupported reading record received.');
      const docs = tx.objectStore(STORES.documents);
      const existingDoc = await promisifyRequest<DocumentRecord | undefined>(docs.get(op.bookId));
      if (existingDoc && existingDoc.source !== 'platform')
        throw new Error('A catalogue book conflicts with a personal document ID.');
      if (!existingDoc) {
        const b = op.book,
          timestamp = new Date().toISOString();
        await promisifyRequest(
          docs.put({
            id: b.id,
            source: 'platform',
            platformBookId: b.id,
            platformVersion: b.fileVersion,
            title: b.title,
            author: b.author,
            description: b.description,
            format: 'pdf',
            fileName: 'book.pdf',
            fileSize: b.fileSize,
            contentHash: b.contentHash,
            pageCount: b.pageCount,
            localAvailability: 'missing',
            importedAt: timestamp,
            createdAt: timestamp,
            updatedAt: timestamp,
            deletedAt: null,
            version: 1,
          } satisfies DocumentRecord),
        );
      }
      const cache = tx.objectStore(STORES.platformBooks);
      const oldBook = await promisifyRequest<CachedBook | undefined>(cache.get(op.bookId));
      await promisifyRequest(
        cache.put({ id: op.bookId, book: op.book, saved: oldBook?.saved ?? false }),
      );
      const store = tx.objectStore(name);
      const local = await promisifyRequest<Entity | undefined>(store.get(op.entityId));
      const preserve = op.entityType === 'note' || op.entityType === 'highlight';
      const concurrent = local && local.version !== op.baseVersion;
      if (op.operation === 'delete') {
        // A concurrent annotation edit wins over deletion; the received delete stays in the server journal.
        if (local && !local.deletedAt && !(preserve && concurrent)) {
          const timestamp = op.payload.deletedAt ?? new Date().toISOString();
          if (timestamp >= local.updatedAt || !concurrent)
            await promisifyRequest(
              store.put({
                ...local,
                deletedAt: timestamp,
                updatedAt: timestamp,
                version: local.version + 1,
              }),
            );
        }
        continue;
      }
      if (!local || !concurrent) {
        await promisifyRequest(store.put(op.payload));
        continue;
      }
      if (JSON.stringify(local) === JSON.stringify(op.payload)) continue;
      if (preserve) {
        // Store both revisions. The operation UUID is stable, so retries cannot create duplicates.
        if (!(await promisifyRequest(store.get(op.operationId))))
          await promisifyRequest(store.put({ ...op.payload, id: op.operationId }));
      } else if (op.payload.updatedAt >= local.updatedAt) {
        await promisifyRequest(store.put(op.payload));
      }
    }
    await promisifyRequest(meta.put({ key: 'platform-sync-cursor', value: batch.cursor }));
  });
  return batch.more;
}
