import { describe, expect, it } from 'vitest';
import { freshDatabase } from '../../../test/helpers';
import type { Note } from '../../../types/entities';
import { NotFoundError } from '../errors';
import { promisifyRequest } from '../idb';
import type { OutboxOperation } from '../outbox';
import { STORES } from '../schema';
import { collectionLinkId, createStores } from '../stores';

function setup() {
  const { provider } = freshDatabase();
  let tick = 0;
  let n = 0;
  const stores = createStores(provider, {
    now: () => new Date(Date.UTC(2026, 10, 18, 9, 0, tick++)).toISOString(),
    newId: () => `id-${++n}`,
  });
  const outbox = async (): Promise<OutboxOperation[]> => {
    const db = await provider();
    return promisifyRequest<OutboxOperation[]>(db.transaction(STORES.syncOutbox).objectStore(STORES.syncOutbox).getAll());
  };
  return { stores, provider, outbox };
}

const noteFields = { documentId: 'd1', highlightId: null, page: 3, title: 'T', body: 'B' };

describe('EntityStore', () => {
  it('creates, reads, updates and bumps the version', async () => {
    const { stores } = setup();
    const note = await stores.notes.create(noteFields);
    expect(note).toMatchObject({ id: 'id-1', version: 1, deletedAt: null, title: 'T' });
    const updated = await stores.notes.update(note.id, { body: 'Changed' });
    expect(updated).toMatchObject({ version: 2, body: 'Changed' });
    expect(await stores.notes.get(note.id)).toEqual(updated);
  });

  it('queries by document index and ignores tombstones', async () => {
    const { stores } = setup();
    const a = await stores.notes.create(noteFields);
    await stores.notes.create({ ...noteFields, documentId: 'd2' });
    expect((await stores.notes.byIndex('by_document', 'd1')).map((n) => n.id)).toEqual([a.id]);
    await stores.notes.remove(a.id);
    expect(await stores.notes.byIndex('by_document', 'd1')).toEqual([]);
    expect(await stores.notes.get(a.id)).toBeUndefined();
    await stores.notes.remove(a.id); // idempotent
  });

  it('update of a missing record throws NotFoundError and writes nothing', async () => {
    const { stores, outbox } = setup();
    await expect(stores.notes.update('nope', { body: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    expect(await outbox()).toEqual([]);
  });

  it('records outbox operations for synced entities but not for reading state or sessions', async () => {
    const { stores, outbox } = setup();
    const note = await stores.notes.create(noteFields);
    await stores.notes.remove(note.id);
    await stores.readingState.upsert('d1', { documentId: 'd1', favorite: true, lastOpenedAt: null, page: 2, position: null, progress: 0.1 });
    const ops = await outbox();
    expect(ops.map((o) => [o.entityType, o.operation])).toEqual([
      ['note', 'upsert'],
      ['note', 'delete'],
    ]);
  });

  it('upsert with an existing id revives a tombstone (re-adding a collection link works)', async () => {
    const { stores } = setup();
    const id = collectionLinkId('c1', 'd1');
    await stores.collectionDocuments.upsert(id, { collectionId: 'c1', documentId: 'd1', addedAt: 'x' });
    await stores.collectionDocuments.remove(id);
    expect(await stores.collectionDocuments.byIndex('by_collection', 'c1')).toEqual([]);
    const revived = await stores.collectionDocuments.upsert(id, { collectionId: 'c1', documentId: 'd1', addedAt: 'y' });
    expect(revived).toMatchObject({ deletedAt: null, version: 3 });
    expect(await stores.collectionDocuments.byIndex('by_collection', 'c1')).toHaveLength(1);
  });

  it('purgeDocument removes everything attached to a document', async () => {
    const { stores } = setup();
    await stores.notes.create(noteFields);
    await stores.bookmarks.create({ documentId: 'd1', label: 'b', page: 1, position: null });
    await stores.highlights.create({ documentId: 'd1', page: 1, selectedText: 'x', rects: [], color: 'yellow', note: null });
    await stores.readingState.upsert('d1', { documentId: 'd1', favorite: false, lastOpenedAt: null, page: 1, position: null, progress: 0 });
    await stores.text.put('d1', ['hello']);
    const keep = await stores.notes.create({ ...noteFields, documentId: 'd2' });

    await stores.purgeDocument('d1');

    expect(await stores.notes.byIndex('by_document', 'd1')).toEqual([]);
    expect(await stores.bookmarks.all()).toEqual([]);
    expect(await stores.highlights.all()).toEqual([]);
    expect(await stores.readingState.get('d1')).toBeUndefined();
    expect(await stores.text.get('d1')).toBeUndefined();
    expect((await stores.notes.all()).map((n: Note) => n.id)).toEqual([keep.id]);
  });
});

describe('TextStore and settings', () => {
  it('stores text pages and caps the indexed size', async () => {
    const { stores } = setup();
    await stores.text.put('d1', ['one', 'two']);
    expect(await stores.text.get('d1')).toEqual({ documentId: 'd1', pages: ['one', 'two'], truncated: false });
    await stores.text.put('big', ['x'.repeat(3_000_000), 'y'.repeat(3_000_000)]);
    const big = await stores.text.get('big');
    expect(big?.truncated).toBe(true);
    expect(big?.pages.join('').length).toBe(4_000_000);
  });

  it('persists and sanitises the reading goal', async () => {
    const { stores } = setup();
    expect(await stores.settings.getGoal()).toEqual({ dailyMinutes: 20, weeklyMinutes: 120 });
    expect(await stores.settings.setGoal({ dailyMinutes: 45.6, weeklyMinutes: -5 })).toEqual({ dailyMinutes: 46, weeklyMinutes: 0 });
    expect(await stores.settings.getGoal()).toEqual({ dailyMinutes: 46, weeklyMinutes: 0 });
  });
});
