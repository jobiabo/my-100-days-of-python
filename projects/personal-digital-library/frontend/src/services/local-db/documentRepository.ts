import type { DocumentPatch, DocumentRecord, NewDocumentInput } from '../../types/document';
import type { DatabaseProvider } from './database';
import { NotFoundError, VersionConflictError } from './errors';
import { promisifyRequest, runTransaction } from './idb';
import { newId, nowIso } from './ids';
import { appendOutbox } from './outbox';
import { STORES } from './schema';
import { applyPatch, normaliseDocumentFields, type DocumentFields } from './validation';

export interface UpdateOptions {
  /** If set and the stored version differs, nothing is written and VersionConflictError is thrown. */
  expectedVersion?: number;
}

/**
 * The only way the UI touches document metadata. Components never call IndexedDB directly,
 * so the storage engine can change without touching the UI.
 */
export interface DocumentRepository {
  create(input: NewDocumentInput): Promise<DocumentRecord>;
  getById(id: string): Promise<DocumentRecord | undefined>;
  /** Live (non-deleted) documents, newest import first. */
  list(): Promise<DocumentRecord[]>;
  update(id: string, patch: DocumentPatch, options?: UpdateOptions): Promise<DocumentRecord>;
  /** Soft-delete: leaves a tombstone so the deletion can be synchronised (FR-24). Idempotent. */
  delete(id: string): Promise<void>;
  findByContentHash(hash: string): Promise<DocumentRecord[]>;
}

export interface RepositoryDeps {
  newId?: () => string;
  now?: () => string;
}

const EDITABLE_KEYS: (keyof DocumentFields)[] = [
  'source', 'platformBookId', 'platformVersion',
  'title',
  'format',
  'author',
  'fileName',
  'fileSize',
  'contentHash',
  'pageCount',
  'description',
  'localAvailability',
];

function editableFields(record: DocumentRecord): DocumentFields {
  const out = {} as Record<string, unknown>;
  for (const key of EDITABLE_KEYS) out[key] = record[key];
  return out as unknown as DocumentFields;
}

export class IndexedDbDocumentRepository implements DocumentRepository {
  private readonly makeId: () => string;
  private readonly now: () => string;

  constructor(
    private readonly getDb: DatabaseProvider,
    deps: RepositoryDeps = {},
  ) {
    this.makeId = deps.newId ?? newId;
    this.now = deps.now ?? nowIso;
  }

  async create(input: NewDocumentInput): Promise<DocumentRecord> {
    const fields = normaliseDocumentFields(input); // validate BEFORE opening a transaction
    const timestamp = this.now();
    const record: DocumentRecord = {
      ...fields,
      id: input.id ?? this.makeId(),
      importedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
      version: 1,
      deletedAt: null,
    };
    const db = await this.getDb();
    await runTransaction(db, [STORES.documents, STORES.syncOutbox], 'readwrite', async (tx) => {
      await promisifyRequest(tx.objectStore(STORES.documents).add(record));
      await appendOutbox(tx, {
        entityType: 'document',
        entityId: record.id,
        operation: 'upsert',
        baseVersion: null,
        payload: record,
      });
    });
    return record;
  }

  async getById(id: string): Promise<DocumentRecord | undefined> {
    const db = await this.getDb();
    const record = await runTransaction(db, STORES.documents, 'readonly', (tx) =>
      promisifyRequest<DocumentRecord | undefined>(tx.objectStore(STORES.documents).get(id)),
    );
    return record && record.deletedAt === null ? record : undefined;
  }

  async list(): Promise<DocumentRecord[]> {
    const db = await this.getDb();
    const all = await runTransaction(db, STORES.documents, 'readonly', (tx) =>
      promisifyRequest<DocumentRecord[]>(tx.objectStore(STORES.documents).getAll()),
    );
    return all
      .filter((d) => d.deletedAt === null)
      .sort((a, b) => (a.importedAt === b.importedAt ? a.id.localeCompare(b.id) : b.importedAt.localeCompare(a.importedAt)));
  }

  async update(id: string, patch: DocumentPatch, options: UpdateOptions = {}): Promise<DocumentRecord> {
    const db = await this.getDb();
    return runTransaction(db, [STORES.documents, STORES.syncOutbox], 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.documents);
      const existing = await promisifyRequest<DocumentRecord | undefined>(store.get(id));
      if (!existing || existing.deletedAt !== null) throw new NotFoundError(`Document ${id} not found.`);
      if (options.expectedVersion !== undefined && options.expectedVersion !== existing.version) {
        throw new VersionConflictError(options.expectedVersion, existing.version);
      }
      const fields = applyPatch(editableFields(existing), patch);
      const next: DocumentRecord = {
        ...existing,
        ...fields,
        updatedAt: this.now(),
        version: existing.version + 1,
      };
      await promisifyRequest(store.put(next));
      await appendOutbox(tx, {
        entityType: 'document',
        entityId: id,
        operation: 'upsert',
        baseVersion: existing.version,
        payload: next,
      });
      return next;
    });
  }

  async delete(id: string): Promise<void> {
    const db = await this.getDb();
    await runTransaction(db, [STORES.documents, STORES.syncOutbox], 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.documents);
      const existing = await promisifyRequest<DocumentRecord | undefined>(store.get(id));
      if (!existing) throw new NotFoundError(`Document ${id} not found.`);
      if (existing.deletedAt !== null) return; // already a tombstone: idempotent
      const timestamp = this.now();
      const tombstone: DocumentRecord = {
        ...existing,
        deletedAt: timestamp,
        updatedAt: timestamp,
        version: existing.version + 1,
      };
      await promisifyRequest(store.put(tombstone));
      await appendOutbox(tx, {
        entityType: 'document',
        entityId: id,
        operation: 'delete',
        baseVersion: existing.version,
        payload: { id, deletedAt: timestamp },
      });
    });
  }

  async findByContentHash(hash: string): Promise<DocumentRecord[]> {
    const db = await this.getDb();
    const matches = await runTransaction(db, STORES.documents, 'readonly', (tx) =>
      promisifyRequest<DocumentRecord[]>(tx.objectStore(STORES.documents).index('by_contentHash').getAll(hash)),
    );
    return matches.filter((d) => d.deletedAt === null);
  }
}
