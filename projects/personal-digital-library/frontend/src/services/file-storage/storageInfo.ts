import { sha256Hex } from '../crypto/hash';
import { newId } from '../local-db/ids';
import type { FileStorage } from './types';

export interface StorageEstimate {
  /** Bytes used by this origin (all storage types). null if the browser can't tell. */
  usage: number | null;
  quota: number | null;
  /** Whether the browser promised not to evict our data under storage pressure. */
  persisted: boolean | null;
}

export async function getStorageEstimate(): Promise<StorageEstimate> {
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  const estimate = storage?.estimate ? await storage.estimate() : undefined;
  return {
    usage: estimate?.usage ?? null,
    quota: estimate?.quota ?? null,
    persisted: storage?.persisted ? await storage.persisted() : null,
  };
}

/** Asks the browser to protect our data from automatic eviction. Returns the resulting state. */
export async function requestPersistentStorage(): Promise<boolean> {
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!storage?.persist) return false;
  return storage.persist();
}

export interface SelfTestResult {
  ok: boolean;
  backend: string;
  bytes: number;
  detail: string;
}

/** Writes random bytes, reads them back, compares, then cleans up. Lets the owner verify a browser. */
export async function runStorageSelfTest(files: FileStorage, byteLength = 64 * 1024): Promise<SelfTestResult> {
  const key = `selftest-${newId()}`;
  const bytes = new Uint8Array(byteLength);
  // getRandomValues is limited to 65,536 bytes per call.
  for (let offset = 0; offset < byteLength; offset += 65536) {
    crypto.getRandomValues(bytes.subarray(offset, Math.min(offset + 65536, byteLength)));
  }
  try {
    await files.put(key, bytes.buffer);
    const read = await files.get(key);
    if (!read) return { ok: false, backend: files.kind, bytes: byteLength, detail: 'File was not found after writing.' };
    if (read.size !== byteLength) {
      return { ok: false, backend: files.kind, bytes: byteLength, detail: `Size mismatch: wrote ${byteLength}, read ${read.size}.` };
    }
    let detail = 'Wrote, read back and verified the bytes.';
    try {
      const [a, b] = await Promise.all([sha256Hex(bytes), sha256Hex(read)]);
      if (a !== b) return { ok: false, backend: files.kind, bytes: byteLength, detail: 'SHA-256 mismatch after read-back.' };
      detail = 'Wrote, read back and verified the SHA-256 of the bytes.';
    } catch {
      detail = 'Wrote and read back the bytes (SHA-256 unavailable on this origin, compared size only).';
    }
    return { ok: true, backend: files.kind, bytes: byteLength, detail };
  } finally {
    await files.delete(key);
  }
}
