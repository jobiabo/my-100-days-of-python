import { describe, expect, it } from 'vitest';
import { freshDatabase } from '../../../test/helpers';
import { openDatabase } from '../idb';
import { MIGRATIONS, STORES } from '../schema';

describe('schema migrations', () => {
  it('creates every store and index', async () => {
    const { provider } = freshDatabase();
    const db = await provider();
    expect(db.version).toBe(MIGRATIONS.length);
    expect([...db.objectStoreNames].sort()).toEqual(Object.values(STORES).sort());
    const docs = db.transaction(STORES.documents).objectStore(STORES.documents);
    expect([...docs.indexNames].sort()).toEqual(['by_contentHash', 'by_importedAt', 'by_updatedAt']);
  });

  it('upgrades an existing v1 database additively without losing data', async () => {
    const { factory, name } = freshDatabase('upgrade-test');
    const v1 = await openDatabase(name, MIGRATIONS.slice(0, 1), factory);
    await new Promise<void>((resolve, reject) => {
      const tx = v1.transaction(STORES.documents, 'readwrite');
      tx.objectStore(STORES.documents).add({ id: 'keep-me', title: 'Existing' });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    v1.close();

    const v2 = await openDatabase(name, MIGRATIONS, factory);
    expect(v2.version).toBe(MIGRATIONS.length);
    expect(v2.objectStoreNames.contains(STORES.collections)).toBe(true);
    expect(v2.objectStoreNames.contains(STORES.notes)).toBe(true);
    const row = await new Promise((resolve, reject) => {
      const r = v2.transaction(STORES.documents).objectStore(STORES.documents).get('keep-me');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    expect(row).toEqual({ id: 'keep-me', title: 'Existing' });
  });

  it('rejects non-sequential migrations', () => {
    const { factory } = freshDatabase();
    expect(() => openDatabase('x', [{ version: 2, up() {} }], factory)).toThrow(/sequential/);
  });
});
