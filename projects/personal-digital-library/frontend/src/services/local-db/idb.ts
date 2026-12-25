/**
 * Thin promise helpers over the raw IndexedDB API.
 *
 * IMPORTANT (transaction auto-commit): an IndexedDB transaction commits as soon as control
 * returns to the event loop with no request pending. Inside a transaction you may therefore
 * only `await` IndexedDB requests — never fetch(), setTimeout(), crypto.subtle, etc.
 * Do that work BEFORE opening the transaction.
 */

export function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

/** Resolves when the transaction has durably committed; rejects if it aborts. */
export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export interface Migration {
  /** Database version this migration produces. Must be sequential: 1, 2, 3 … */
  version: number;
  /** Additive changes only unless a destructive migration has been explicitly approved. */
  up(db: IDBDatabase, tx: IDBTransaction): void;
}

export function openDatabase(
  name: string,
  migrations: readonly Migration[],
  factory: IDBFactory = indexedDB,
): Promise<IDBDatabase> {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  sorted.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(`Migrations must be sequential; got v${m.version} at position ${i + 1}`);
    }
  });
  const targetVersion = sorted.length;

  return new Promise((resolve, reject) => {
    const request = factory.open(name, targetVersion);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction;
      if (!tx) return;
      for (const migration of sorted) {
        if (migration.version > event.oldVersion) migration.up(db, tx);
      }
    };
    request.onblocked = () =>
      reject(new Error('Database upgrade blocked by another open tab. Close other PDL tabs and retry.'));
    request.onerror = () => reject(request.error ?? new Error('Could not open database'));
    request.onsuccess = () => {
      const db = request.result;
      // If another tab needs to upgrade, step aside instead of blocking it.
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

/**
 * Runs `work` inside one transaction. If `work` throws, the whole transaction is aborted so
 * nothing is partially written; otherwise it resolves only after the data is durably committed.
 */
export async function runTransaction<T>(
  db: IDBDatabase,
  stores: string | string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(stores, mode);
  const done = transactionDone(tx);
  done.catch(() => undefined); // the outcome is observed below; avoid an unhandled rejection
  let result: T;
  try {
    result = await work(tx);
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // Already aborted/finished by the failing request; nothing more to undo.
    }
    await done.catch(() => undefined);
    throw error;
  }
  await done;
  return result;
}
