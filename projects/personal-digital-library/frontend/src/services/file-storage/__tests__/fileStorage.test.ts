import { describe, expect, it } from 'vitest';
import { freshDatabase } from '../../../test/helpers';
import { createFileStorage } from '../createFileStorage';
import { IdbFileStorage } from '../idbFileStorage';
import { OpfsFileStorage } from '../opfsFileStorage';
import { runStorageSelfTest } from '../storageInfo';
import { assertValidFileKey, fileKeyForDocument, type FileStorage } from '../types';

// ── A minimal in-memory fake of the OPFS handle API (jsdom/node have no OPFS) ───────────────
class FakeFileHandle {
  constructor(public data: Uint8Array | null = null) {}
  async createWritable() {
    const commit = (bytes: Uint8Array) => {
      this.data = bytes;
    };
    let pending: Uint8Array[] = [];
    return {
      async write(chunk: Blob | ArrayBuffer) {
        pending.push(new Uint8Array(chunk instanceof Blob ? await chunk.arrayBuffer() : chunk));
      },
      async close() {
        commit(new Uint8Array(pending.flatMap((p) => [...p])));
      },
      async abort() {
        pending = [];
      },
    };
  }
  async getFile() {
    return new Blob([(this.data ?? new Uint8Array()) as Uint8Array<ArrayBuffer>]);
  }
}
class FakeDirectoryHandle {
  files = new Map<string, FakeFileHandle>();
  dirs = new Map<string, FakeDirectoryHandle>();
  async getDirectoryHandle(name: string) {
    if (!this.dirs.has(name)) this.dirs.set(name, new FakeDirectoryHandle());
    return this.dirs.get(name)!;
  }
  async getFileHandle(name: string, opts?: { create?: boolean }) {
    let f = this.files.get(name);
    if (!f) {
      if (!opts?.create) throw new DOMException('not found', 'NotFoundError');
      f = new FakeFileHandle();
      this.files.set(name, f);
    }
    return f;
  }
  async removeEntry(name: string) {
    if (!this.files.delete(name)) throw new DOMException('not found', 'NotFoundError');
  }
}
const fakeRoot = () => new FakeDirectoryHandle() as unknown as FileSystemDirectoryHandle;

function contractTests(name: string, make: () => FileStorage) {
  describe(`${name} — FileStorage contract`, () => {
    it('stores and retrieves exact bytes', async () => {
      const s = make();
      const bytes = new Uint8Array([0, 1, 2, 250, 251, 255]);
      expect(await s.put('doc-1', bytes.buffer)).toEqual({ key: 'doc-1', size: 6 });
      const got = await s.get('doc-1');
      expect(new Uint8Array(await got!.arrayBuffer())).toEqual(bytes);
      expect(await s.has('doc-1')).toBe(true);
    });

    it('accepts Blobs and replaces existing content', async () => {
      const s = make();
      await s.put('k', new Blob(['first']));
      await s.put('k', new Blob(['second!']));
      expect(await (await s.get('k'))!.text()).toBe('second!');
    });

    it('returns null / false for missing keys and tolerates deleting them', async () => {
      const s = make();
      expect(await s.get('nope')).toBeNull();
      expect(await s.has('nope')).toBe(false);
      await expect(s.delete('nope')).resolves.toBeUndefined();
    });

    it('deletes files', async () => {
      const s = make();
      await s.put('gone', new Blob(['x']));
      await s.delete('gone');
      expect(await s.has('gone')).toBe(false);
    });

    it('rejects unsafe keys (path traversal)', async () => {
      const s = make();
      for (const bad of ['../evil', 'a/b', 'a\\b', '', 'x'.repeat(129), 'dots.not.allowed']) {
        await expect(s.put(bad, new Blob(['x']))).rejects.toThrow(/Invalid file key/);
      }
    });

    it('passes the built-in self-test', async () => {
      const result = await runStorageSelfTest(make());
      expect(result.ok).toBe(true);
    });
  });
}

contractTests('IdbFileStorage', () => new IdbFileStorage(freshDatabase().provider));
contractTests('OpfsFileStorage (fake handles)', () => new OpfsFileStorage(async () => fakeRoot()));

describe('createFileStorage', () => {
  it('uses OPFS when the probe succeeds', async () => {
    const { provider } = freshDatabase();
    const sel = await createFileStorage({ database: provider, getOpfsRoot: async () => fakeRoot() });
    expect(sel.storage.kind).toBe('opfs');
    expect(sel.fallbackReason).toBeNull();
  });

  it('falls back to IndexedDB, with a reason, when OPFS writes fail', async () => {
    const { provider } = freshDatabase();
    const broken = async () =>
      ({
        getDirectoryHandle: async () => ({
          getFileHandle: async () => {
            throw new DOMException('createWritable is not supported', 'NotSupportedError');
          },
        }),
      }) as unknown as FileSystemDirectoryHandle;
    const sel = await createFileStorage({ database: provider, getOpfsRoot: broken });
    expect(sel.storage.kind).toBe('indexeddb');
    expect(sel.fallbackReason).toMatch(/probe failed/);
  });

  it('uses the IndexedDB fallback when forced, even if OPFS works', async () => {
    const { provider } = freshDatabase();
    const sel = await createFileStorage({ database: provider, getOpfsRoot: async () => fakeRoot(), forceIndexedDb: true });
    expect(sel.storage.kind).toBe('indexeddb');
    expect(sel.fallbackReason).toMatch(/Forced/);
  });

  it('falls back when OPFS is not supported at all', async () => {
    const { provider } = freshDatabase();
    const sel = await createFileStorage({ database: provider });
    expect(sel.storage.kind).toBe('indexeddb');
    expect(sel.fallbackReason).toMatch(/not supported/);
  });
});

describe('file keys', () => {
  it('derives a valid key from a document UUID', () => {
    const key = fileKeyForDocument('3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b');
    expect(() => assertValidFileKey(key)).not.toThrow();
  });
});
