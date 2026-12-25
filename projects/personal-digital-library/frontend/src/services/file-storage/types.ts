export type FileStorageKind = 'opfs' | 'indexeddb';

export interface StoredFileInfo {
  key: string;
  size: number;
}

/**
 * Where the bytes of imported documents live on this device.
 * Application code depends on this interface only, never on OPFS or IndexedDB directly,
 * so the backend can be swapped (e.g. a future native desktop build) without UI changes.
 */
export interface FileStorage {
  readonly kind: FileStorageKind;
  /** Writes (or replaces) a file. Resolves only after the data is durably stored. */
  put(key: string, data: Blob | ArrayBuffer): Promise<StoredFileInfo>;
  /** Optional streaming staging API for large downloads. Offset is the existing byte length. */
  openWriter?(key: string, offset: number): Promise<FileSystemWritableFileStream>;
  /** Returns null if the key does not exist. */
  get(key: string): Promise<Blob | null>;
  has(key: string): Promise<boolean>;
  /** Deleting a missing key is not an error. */
  delete(key: string): Promise<void>;
}

/** Keys are used as OPFS file names, so they are restricted to a safe alphabet (no path traversal). */
export const FILE_KEY_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function assertValidFileKey(key: string): void {
  if (!FILE_KEY_RE.test(key)) {
    throw new Error('Invalid file key: use only letters, digits, "-" and "_" (max 128 characters).');
  }
}

export const fileKeyForDocument = (documentId: string): string => `doc-${documentId}`;

/** Cover images are derived data, stored beside the document file and regenerated on demand. */
export const coverKeyForDocument = (documentId: string): string => `cover-${documentId}`;

/** Immutable versions let a replacement be verified before the existing download is replaced. */
export const fileKeyForRecord = (doc: {id: string; source?: 'platform'; platformVersion?: number}): string =>
  doc.source === 'platform' ? `doc-${doc.id}-v${doc.platformVersion}` : fileKeyForDocument(doc.id);
