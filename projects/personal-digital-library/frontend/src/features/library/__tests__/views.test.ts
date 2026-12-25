import { describe, expect, it } from 'vitest';
import type { DocumentRecord } from '../../../types/document';
import type { CollectionDocument, ReadingState } from '../../../types/entities';
import { continueReading, documentsInCollection, favouriteDocuments, recentlyOpened } from '../views';

const d = (id: string) => ({ id, title: id }) as DocumentRecord;
const docs = [d('a'), d('b'), d('c'), d('d')];
const st = (id: string, p: Partial<ReadingState>) => [id, { documentId: id, favorite: false, lastOpenedAt: null, progress: null, ...p } as ReadingState] as const;
const states = new Map([
  st('a', { lastOpenedAt: '2026-11-10T00:00:00Z', progress: 0.3 }),
  st('b', { lastOpenedAt: '2026-11-12T00:00:00Z', progress: 1, favorite: true }),
  st('c', { lastOpenedAt: '2026-11-11T00:00:00Z', progress: 0.5 }),
]);

describe('library views', () => {
  it('continue reading: opened, unfinished, most recent first', () => {
    expect(continueReading(docs, states).map((x) => x.id)).toEqual(['c', 'a']);
  });
  it('recently opened includes finished documents', () => {
    expect(recentlyOpened(docs, states).map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('favourites and collection membership', () => {
    expect(favouriteDocuments(docs, states).map((x) => x.id)).toEqual(['b']);
    const links = [{ collectionId: 'k', documentId: 'a' }, { collectionId: 'k', documentId: 'd' }, { collectionId: 'z', documentId: 'b' }] as CollectionDocument[];
    expect(documentsInCollection(docs, links, 'k').map((x) => x.id)).toEqual(['a', 'd']);
  });
});
