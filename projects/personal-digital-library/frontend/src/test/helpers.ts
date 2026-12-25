import { IDBFactory } from 'fake-indexeddb';
import { createDatabaseProvider } from '../services/local-db/database';

/** A brand-new, isolated in-memory IndexedDB per test. */
export function freshDatabase(name = 'pdl-test') {
  const factory = new IDBFactory();
  return { factory, provider: createDatabaseProvider(name, factory), name };
}
