import { openDatabase } from './idb';
import { DB_NAME, MIGRATIONS } from './schema';

export type DatabaseProvider = (() => Promise<IDBDatabase>) & { close(): void };

/**
 * Returns a provider that opens the database once and reuses the connection.
 * If the connection was closed (e.g. a version change requested by another tab) it reopens.
 */
export function createDatabaseProvider(
  name: string = DB_NAME,
  factory: IDBFactory = indexedDB,
): DatabaseProvider {
  let opening: Promise<IDBDatabase> | null = null;
  let current: IDBDatabase | null = null;
  let closedByVersionChange = false;

  const provider = (async () => {
    if (closedByVersionChange) {
      current = null;
      opening = null;
      closedByVersionChange = false;
    }
    opening ??= openDatabase(name, MIGRATIONS, factory).then((db) => {
      current = db;
      db.addEventListener('versionchange', () => {
        closedByVersionChange = true;
      });
      db.addEventListener('close', () => {
        closedByVersionChange = true;
      });
      return db;
    });
    try {
      return await opening;
    } catch (error) {
      opening = null; // allow a later retry
      throw error;
    }
  }) as DatabaseProvider;

  provider.close = () => {
    current?.close();
    current = null;
    opening = null;
  };
  return provider;
}
