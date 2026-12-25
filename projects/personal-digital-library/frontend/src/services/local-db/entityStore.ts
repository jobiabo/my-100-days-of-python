import type { DatabaseProvider } from './database';
import { NotFoundError } from './errors';
import { promisifyRequest, runTransaction } from './idb';
import { newId, nowIso } from './ids';
import { appendOutbox, type OutboxEntityType } from './outbox';
import { STORES } from './schema';
import type { Entity } from '../../types/entities';

export type EntityFields<T extends Entity> = Omit<T, keyof Entity>;

export interface EntityStoreOptions {
  /**
   * Record every change in the sync outbox. Turned off for high-frequency data (reading position,
   * sessions) so the outbox does not balloon before synchronisation exists (Milestone 9 will
   * scan these stores instead).
   */
  outbox?: boolean;
  platformOnly?: boolean;
  newId?: () => string;
  now?: () => string;
}

/**
 * Generic transactional store for user entities. Every write is one IndexedDB transaction,
 * bumps `version`, and deletion leaves a tombstone (FR-24). The UI never touches IndexedDB directly.
 */
export class EntityStore<T extends Entity> {
  private readonly makeId: () => string;
  private readonly now: () => string;
  private readonly useOutbox: boolean;
  private readonly platformOnly: boolean;

  constructor(
    private readonly getDb: DatabaseProvider,
    private readonly storeName: string,
    private readonly entityType: OutboxEntityType,
    options: EntityStoreOptions = {},
  ) {
    this.makeId = options.newId ?? newId;
    this.now = options.now ?? nowIso;
    this.useOutbox = options.outbox ?? true;
    this.platformOnly = options.platformOnly ?? false;
  }

  private stores(): string[] {
    return this.useOutbox ? [this.storeName, STORES.syncOutbox, ...(this.platformOnly ? [STORES.documents] : [])] : [this.storeName];
  }

  private async shouldQueue(tx: IDBTransaction, row: T): Promise<boolean> {
    if (!this.useOutbox) return false;
    if (!this.platformOnly) return true;
    const docId = (row as unknown as {documentId?: string}).documentId;
    if (!docId) return false;
    const doc = await promisifyRequest<{source?: string} | undefined>(tx.objectStore(STORES.documents).get(docId));
    return doc?.source === 'platform';
  }

  /** Creates (or revives a tombstoned) record with an explicit id. */
  async upsert(id: string, fields: EntityFields<T>): Promise<T> {
    const db = await this.getDb();
    return runTransaction(db, this.stores(), 'readwrite', async (tx) => {
      const store = tx.objectStore(this.storeName);
      const existing = await promisifyRequest<T | undefined>(store.get(id));
      const timestamp = this.now();
      const next = (
        existing
          ? { ...existing, ...fields, deletedAt: null, updatedAt: timestamp, version: existing.version + 1 }
          : { ...fields, id, createdAt: timestamp, updatedAt: timestamp, version: 1, deletedAt: null }
      ) as unknown as T;
      await promisifyRequest(store.put(next));
      if (await this.shouldQueue(tx, next)) {
        await appendOutbox(tx, {
          entityType: this.entityType,
          entityId: id,
          operation: 'upsert',
          baseVersion: existing ? existing.version : null,
          payload: next,
        });
      }
      return next;
    });
  }

  create(fields: EntityFields<T>): Promise<T> {
    return this.upsert(this.makeId(), fields);
  }

  async get(id: string): Promise<T | undefined> {
    const db = await this.getDb();
    const row = await runTransaction(db, this.storeName, 'readonly', (tx) =>
      promisifyRequest<T | undefined>(tx.objectStore(this.storeName).get(id)),
    );
    return row && row.deletedAt === null ? row : undefined;
  }

  /** All live records. */
  async all(): Promise<T[]> {
    const db = await this.getDb();
    const rows = await runTransaction(db, this.storeName, 'readonly', (tx) =>
      promisifyRequest<T[]>(tx.objectStore(this.storeName).getAll()),
    );
    return rows.filter((r) => r.deletedAt === null);
  }

  async byIndex(indexName: string, key: IDBValidKey): Promise<T[]> {
    const db = await this.getDb();
    const rows = await runTransaction(db, this.storeName, 'readonly', (tx) =>
      promisifyRequest<T[]>(tx.objectStore(this.storeName).index(indexName).getAll(key)),
    );
    return rows.filter((r) => r.deletedAt === null);
  }

  async update(id: string, patch: Partial<EntityFields<T>>): Promise<T> {
    const db = await this.getDb();
    return runTransaction(db, this.stores(), 'readwrite', async (tx) => {
      const store = tx.objectStore(this.storeName);
      const existing = await promisifyRequest<T | undefined>(store.get(id));
      if (!existing || existing.deletedAt !== null) throw new NotFoundError(`${this.entityType} ${id} not found.`);
      const next = { ...existing, ...patch, updatedAt: this.now(), version: existing.version + 1 } as T;
      await promisifyRequest(store.put(next));
      if (await this.shouldQueue(tx, next)) {
        await appendOutbox(tx, {
          entityType: this.entityType,
          entityId: id,
          operation: 'upsert',
          baseVersion: existing.version,
          payload: next,
        });
      }
      return next;
    });
  }

  /** Soft-delete. Deleting something already gone is not an error. */
  async remove(id: string): Promise<void> {
    const db = await this.getDb();
    await runTransaction(db, this.stores(), 'readwrite', async (tx) => {
      const store = tx.objectStore(this.storeName);
      const existing = await promisifyRequest<T | undefined>(store.get(id));
      if (!existing || existing.deletedAt !== null) return;
      const timestamp = this.now();
      await promisifyRequest(store.put({ ...existing, deletedAt: timestamp, updatedAt: timestamp, version: existing.version + 1 }));
      if (await this.shouldQueue(tx, existing)) {
        await appendOutbox(tx, {
          entityType: this.entityType,
          entityId: id,
          operation: 'delete',
          baseVersion: existing.version,
          payload: { id, deletedAt: timestamp, ...('documentId' in existing ? { documentId: existing.documentId } : {}) },
        });
      }
    });
  }
}
