import type { DatabaseProvider } from '../local-db/database';
import { promisifyRequest, runTransaction } from '../local-db/idb';
import { STORES } from '../local-db/schema';
import { assertValidFileKey, type FileStorage, type StoredFileInfo } from './types';

interface BlobRow {
  key: string;
  data: ArrayBuffer;
  size: number;
  storedAt: string;
}

/**
 * Fallback adapter used when OPFS is unavailable or fails its start-up probe.
 * Stores raw ArrayBuffers (not Blob objects) because Blob persistence in IndexedDB has been
 * unreliable in some browsers.
 */
export class IdbFileStorage implements FileStorage {
  readonly kind = 'indexeddb' as const;
  constructor(private readonly getDb: DatabaseProvider) {}

  async put(key: string, data: Blob | ArrayBuffer): Promise<StoredFileInfo> {
    assertValidFileKey(key);
    const buffer = data instanceof Blob ? await data.arrayBuffer() : data; // before the transaction
    const row: BlobRow = { key, data: buffer, size: buffer.byteLength, storedAt: new Date().toISOString() };
    const db = await this.getDb();
    await runTransaction(db, STORES.fileBlobs, 'readwrite', (tx) =>
      promisifyRequest(tx.objectStore(STORES.fileBlobs).put(row)),
    );
    return { key, size: row.size };
  }

  async get(key: string): Promise<Blob | null> {
    assertValidFileKey(key);
    const db = await this.getDb();
    const row = await runTransaction(db, STORES.fileBlobs, 'readonly', (tx) =>
      promisifyRequest<BlobRow | undefined>(tx.objectStore(STORES.fileBlobs).get(key)),
    );
    return row ? new Blob([row.data]) : null;
  }

  async has(key: string): Promise<boolean> {
    assertValidFileKey(key);
    const db = await this.getDb();
    const count = await runTransaction(db, STORES.fileBlobs, 'readonly', (tx) =>
      promisifyRequest(tx.objectStore(STORES.fileBlobs).count(key)),
    );
    return count > 0;
  }

  async delete(key: string): Promise<void> {
    assertValidFileKey(key);
    const db = await this.getDb();
    await runTransaction(db, STORES.fileBlobs, 'readwrite', (tx) =>
      promisifyRequest(tx.objectStore(STORES.fileBlobs).delete(key)),
    );
  }
}
