import type { DatabaseProvider } from '../local-db/database';
import { IdbFileStorage } from './idbFileStorage';
import { OpfsFileStorage } from './opfsFileStorage';
import type { FileStorage } from './types';

export interface FileStorageSelection {
  storage: FileStorage;
  /** Why OPFS was not used; null when OPFS is active. Shown in Settings → Storage. */
  fallbackReason: string | null;
}

export interface CreateFileStorageOptions {
  database: DatabaseProvider;
  /** Overridable for tests. Defaults to the browser's OPFS root. */
  getOpfsRoot?: () => Promise<FileSystemDirectoryHandle>;
  /**
   * Diagnostic override: skip OPFS and use the IndexedDB fallback, so the fallback path can be
   * exercised in a real browser. Never set in normal use.
   */
  forceIndexedDb?: boolean;
  /** OPFS directory for this identity (defaults to the guest directory). */
  directoryName?: string;
}

/**
 * Chooses OPFS if it works *in practice*. Feature detection alone is not enough: some
 * browsers expose OPFS but lack createWritable(), so we do a real write/read/delete probe.
 */
export async function createFileStorage(options: CreateFileStorageOptions): Promise<FileStorageSelection> {
  const fallback = (reason: string): FileStorageSelection => ({
    storage: new IdbFileStorage(options.database),
    fallbackReason: reason,
  });

  if (options.forceIndexedDb) return fallback('Forced by the ?pdl-storage=indexeddb diagnostic parameter.');

  const getRoot =
    options.getOpfsRoot ??
    (typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'
      ? () => navigator.storage.getDirectory()
      : null);
  if (!getRoot) return fallback('OPFS is not supported by this browser.');

  const opfs = new OpfsFileStorage(getRoot, options.directoryName);
  const probeKey = `probe-${Math.random().toString(36).slice(2, 10)}`;
  const probeBytes = new Uint8Array([1, 2, 3, 4]);
  try {
    await opfs.put(probeKey, probeBytes.buffer);
    const read = await opfs.get(probeKey);
    const ok = read !== null && read.size === probeBytes.byteLength;
    await opfs.delete(probeKey);
    if (!ok) return fallback('OPFS read-back check failed.');
    return { storage: opfs, fallbackReason: null };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return fallback(`OPFS write probe failed (${detail}).`);
  }
}
