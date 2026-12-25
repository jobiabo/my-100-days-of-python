import { assertValidFileKey, type FileStorage, type StoredFileInfo } from './types';

export const DEFAULT_DIRECTORY_NAME = 'pdl-files';

function isNotFound(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

/**
 * Origin Private File System adapter: a private, browser-managed file area that is
 * not visible to other sites and not user-browsable. Preferred where supported.
 */
export class OpfsFileStorage implements FileStorage {
  readonly kind = 'opfs' as const;
  private directory: Promise<FileSystemDirectoryHandle> | null = null;

  constructor(
    private readonly getRoot: () => Promise<FileSystemDirectoryHandle> = () => navigator.storage.getDirectory(),
    /** One directory per identity, so two accounts on one browser profile never share files. */
    private readonly directoryName: string = DEFAULT_DIRECTORY_NAME,
  ) {}

  private dir(): Promise<FileSystemDirectoryHandle> {
    this.directory ??= this.getRoot().then((root) => root.getDirectoryHandle(this.directoryName, { create: true }));
    return this.directory;
  }

  async put(key: string, data: Blob | ArrayBuffer): Promise<StoredFileInfo> {
    assertValidFileKey(key);
    const dir = await this.dir();
    const handle = await dir.getFileHandle(key, { create: true });
    // createWritable() writes to a temporary swap file and only replaces the real file on close(),
    // so a crash mid-write leaves the previous version intact.
    const writable = await handle.createWritable();
    try {
      await writable.write(data);
      await writable.close();
    } catch (error) {
      try {
        await writable.abort();
      } catch {
        // The stream may already be closed/errored; the original error is what matters.
      }
      throw error;
    }
    const size = data instanceof Blob ? data.size : data.byteLength;
    return { key, size };
  }

  async openWriter(key: string, offset: number): Promise<FileSystemWritableFileStream> {
    assertValidFileKey(key);
    const dir = await this.dir();
    const handle = await dir.getFileHandle(key, { create: true });
    if (offset && (await handle.getFile()).size !== offset) throw new Error('Paused download is unavailable. Restart the transfer.');
    const writer = await handle.createWritable({ keepExistingData: offset > 0 });
    try {
      if (offset) await writer.seek(offset);
      return writer;
    } catch (e) {
      await writer.abort().catch(() => undefined);
      throw e;
    }
  }

  async get(key: string): Promise<Blob | null> {
    assertValidFileKey(key);
    const dir = await this.dir();
    try {
      return await (await dir.getFileHandle(key)).getFile();
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async has(key: string): Promise<boolean> {
    return (await this.get(key)) !== null;
  }

  async delete(key: string): Promise<void> {
    assertValidFileKey(key);
    const dir = await this.dir();
    try {
      await dir.removeEntry(key);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }
}
