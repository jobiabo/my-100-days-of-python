import type {
  Bookmark,
  Collection,
  CollectionDocument,
  Highlight,
  Note,
  ReadingSession,
  ReadingState,
} from '../../types/entities';
import type { DatabaseProvider } from './database';
import { EntityStore, type EntityStoreOptions } from './entityStore';
import { SettingsStore } from './settingsStore';
import { STORES } from './schema';
import { TextStore } from './textStore';

export interface Stores {
  readingState: EntityStore<ReadingState>;
  collections: EntityStore<Collection>;
  collectionDocuments: EntityStore<CollectionDocument>;
  bookmarks: EntityStore<Bookmark>;
  highlights: EntityStore<Highlight>;
  notes: EntityStore<Note>;
  sessions: EntityStore<ReadingSession>;
  text: TextStore;
  settings: SettingsStore;
  /** Removes everything attached to a document (annotations, progress, search text, collection links). */
  purgeDocument(documentId: string): Promise<void>;
}

export const collectionLinkId = (collectionId: string, documentId: string): string => `${collectionId}:${documentId}`;

export function createStores(db: DatabaseProvider, options: Pick<EntityStoreOptions, 'newId' | 'now'> = {}): Stores {
  const readingState = new EntityStore<ReadingState>(db, STORES.readingState, 'reading_state', { ...options, platformOnly: true });
  const collections = new EntityStore<Collection>(db, STORES.collections, 'collection', options);
  const collectionDocuments = new EntityStore<CollectionDocument>(db, STORES.collectionDocuments, 'collection_document', options);
  const bookmarks = new EntityStore<Bookmark>(db, STORES.bookmarks, 'bookmark', options);
  const highlights = new EntityStore<Highlight>(db, STORES.highlights, 'highlight', options);
  const notes = new EntityStore<Note>(db, STORES.notes, 'note', options);
  const sessions = new EntityStore<ReadingSession>(db, STORES.sessions, 'reading_session', { ...options, platformOnly: true });
  const text = new TextStore(db);
  const settings = new SettingsStore(db);

  async function purgeDocument(documentId: string): Promise<void> {
    const byDoc = [bookmarks, highlights, notes, sessions, collectionDocuments] as const;
    for (const store of byDoc) {
      const rows = await store.byIndex('by_document', documentId);
      for (const row of rows) await store.remove(row.id);
    }
    await readingState.remove(documentId);
    await text.delete(documentId);
  }

  return { readingState, collections, collectionDocuments, bookmarks, highlights, notes, sessions, text, settings, purgeDocument };
}
