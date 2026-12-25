import type { Migration } from './idb';

export const DB_NAME = 'pdl';

/** Object-store names. Never scatter these string literals through the code. */
export const STORES = {
  documents: 'documents',
  syncOutbox: 'sync_outbox',
  fileBlobs: 'file_blobs',
  meta: 'meta',
  readingState: 'reading_state',
  collections: 'collections',
  collectionDocuments: 'collection_documents',
  bookmarks: 'bookmarks',
  highlights: 'highlights',
  notes: 'notes',
  sessions: 'reading_sessions',
  documentText: 'document_text',
  platformBooks: 'platform_books',
} as const;

/**
 * Versioned, additive migrations. Each later milestone appends a migration that adds its own
 * stores (collections, favourites, bookmarks, notes, highlights, sessions, goals, search index,
 * sync_state, sync_conflicts). Existing stores are never dropped or rewritten without approval.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up(db) {
      const documents = db.createObjectStore(STORES.documents, { keyPath: 'id' });
      documents.createIndex('by_importedAt', 'importedAt');
      documents.createIndex('by_updatedAt', 'updatedAt');
      documents.createIndex('by_contentHash', 'contentHash');

      // Durable sync outbox (ADR-001 rules 3/4). Written in the same transaction as the change.
      // `seq` is assigned by the database and strictly increases, so operations replay in the
      // exact order they were made. `operationId` stays unique for server-side idempotency.
      const outbox = db.createObjectStore(STORES.syncOutbox, { keyPath: 'seq', autoIncrement: true });
      outbox.createIndex('by_operationId', 'operationId', { unique: true });
      outbox.createIndex('by_status', 'status');
      outbox.createIndex('by_createdAt', 'createdAt');
      outbox.createIndex('by_entity', ['entityType', 'entityId']);

      // Local document bytes when OPFS is unavailable (fallback adapter).
      db.createObjectStore(STORES.fileBlobs, { keyPath: 'key' });

      db.createObjectStore(STORES.meta, { keyPath: 'key' });
    },
  },
  {
    // v2 (MVP): everything the reader, library organisation and search need. Additive only.
    version: 2,
    up(db) {
      // One row per document (id === documentId): favourite flag, last-opened time, position.
      db.createObjectStore(STORES.readingState, { keyPath: 'id' });

      db.createObjectStore(STORES.collections, { keyPath: 'id' });

      // id is deterministic (`${collectionId}:${documentId}`) so adding twice cannot duplicate.
      const links = db.createObjectStore(STORES.collectionDocuments, { keyPath: 'id' });
      links.createIndex('by_collection', 'collectionId');
      links.createIndex('by_document', 'documentId');

      for (const name of [STORES.bookmarks, STORES.highlights, STORES.notes]) {
        const store = db.createObjectStore(name, { keyPath: 'id' });
        store.createIndex('by_document', 'documentId');
        store.createIndex('by_updatedAt', 'updatedAt');
      }

      const sessions = db.createObjectStore(STORES.sessions, { keyPath: 'id' });
      sessions.createIndex('by_document', 'documentId');
      sessions.createIndex('by_startedAt', 'startedAt');

      // Extracted text for offline full-text search. Derived data: never synchronised.
      db.createObjectStore(STORES.documentText, { keyPath: 'documentId' });
    },
  },
  { version: 3, up(db) { db.createObjectStore(STORES.platformBooks, { keyPath: 'id' }); } },
];
