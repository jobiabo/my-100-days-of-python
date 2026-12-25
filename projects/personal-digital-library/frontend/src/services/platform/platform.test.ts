// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { freshDatabase } from '../../test/helpers';
import { IdbFileStorage } from '../file-storage/idbFileStorage';
import { assembleServices } from '../../app/services';
import { sha256Hex } from '../crypto/hash';
import { fileKeyForRecord } from '../file-storage/types';
import { BookDownload, type DownloadSnapshot } from './download';
import { cacheBooks, cachedBooks, installDownload, removeDownload } from './local';
import { flushReading, pendingOperations, pullReading } from './sync';
import type { Book } from './client';

const USER = 'c5000000-0000-4000-8000-000000000001';
const BOOK = 'c5000000-0000-4000-8000-000000000002';
const bytes = new TextEncoder().encode('%PDF-1.7 test fixture bytes');
const user = {
  id: USER,
  fullName: 'Test user',
  email: 'test@example.com',
  avatarUrl: null,
  role: 'USER' as const,
  status: 'ACTIVE' as const,
};
function setup() {
  const { provider } = freshDatabase();
  return assembleServices({
    database: provider,
    files: new IdbFileStorage(provider),
    fileStorageFallbackReason: null,
    identity: USER,
    api: { checkHealth: async () => ({ status: 'ok', service: 'pdl', version: '1', time: '' }) },
    auth: {
      getSession: async () => ({
        authenticated: true,
        googleEnabled: true,
        csrfToken: 'csrf',
        user,
      }),
      logout: async () => undefined,
      googleStartUrl: () => '',
    },
  });
}
async function book(version = 1): Promise<Book> {
  return {
    id: BOOK,
    title: 'Test fixture',
    author: 'Test',
    description: '',
    language: 'English',
    categoryId: 'cat',
    category: 'Science',
    status: 'PUBLISHED',
    featured: false,
    rightsBasis: 'Test fixture',
    coverUrl: '/cover',
    contentHash: await sha256Hex(bytes),
    fileSize: bytes.length,
    fileVersion: version,
    pageCount: 1,
    publishedAt: null,
    readers: 0,
  };
}
function response(b: Book, body: BodyInit, options: ResponseInit = {}) {
  return new Response(body, {
    ...options,
    headers: {
      'X-PDL-SHA256': b.contentHash,
      'X-PDL-Version': String(b.fileVersion),
      ...(options.headers ?? {}),
    },
  });
}
afterEach(() => vi.unstubAllGlobals());

describe('platform downloads and reading sync', () => {
  it('verifies bytes, survives a reconstructed repository and keeps save status separate', async () => {
    const services = setup(),
      b = await book(),
      states: DownloadSnapshot[] = [];
    const transfer = new BookDownload(
      services,
      b,
      (s) => states.push(s),
      async () => response(b, bytes),
    );
    await transfer.start();
    expect(states.at(-1)?.status).toBe('complete');
    const doc = (await services.documents.getById(BOOK))!;
    expect(doc).toMatchObject({
      source: 'platform',
      platformVersion: 1,
      localAvailability: 'available',
    });
    expect(await (await services.files.get(fileKeyForRecord(doc)))?.text()).toContain('%PDF-1.7');
    expect((await cachedBooks(services))[0]?.saved).toBe(false);
    await cacheBooks(services, [b], true);
    const reopened = assembleServices({ ...services });
    expect((await reopened.documents.getById(BOOK))?.localAvailability).toBe('available');
    expect((await cachedBooks(reopened))[0]?.saved).toBe(true);
  });
  it('rejects corrupt replacement without damaging the previous offline version', async () => {
    const services = setup(),
      original = await book(1),
      updated = await book(2);
    await installDownload(services, original, new Blob([bytes]));
    const states: DownloadSnapshot[] = [];
    const transfer = new BookDownload(
      services,
      updated,
      (s) => states.push(s),
      async () => response(updated, new Uint8Array(bytes.length)),
    );
    await transfer.start();
    expect(states.at(-1)?.status).toBe('failed');
    const doc = (await services.documents.getById(BOOK))!;
    expect(doc.platformVersion).toBe(1);
    expect(await services.files.has(fileKeyForRecord(doc))).toBe(true);
  });
  it('pauses, sends a Range/If-Range request and verifies the resumed PDF', async () => {
    const services = setup(),
      b = await book(),
      states: DownloadSnapshot[] = [];
    let requests = 0;
    let paused = false;
    const request = async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests++;
      if (requests === 1) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes.slice(0, 5));
            init?.signal?.addEventListener(
              'abort',
              () => controller.error(new DOMException('Paused', 'AbortError')),
              { once: true },
            );
          },
        });
        return response(b, stream);
      }
      expect(new Headers(init?.headers).get('Range')).toBe('bytes=5-');
      expect(new Headers(init?.headers).get('If-Range')).toBe(`"${b.contentHash}"`);
      return response(b, bytes.slice(5), {
        status: 206,
        headers: { 'Content-Range': `bytes 5-${bytes.length - 1}/${bytes.length}` },
      });
    };
    const transfer = new BookDownload(
      services,
      b,
      (s) => {
        states.push(s);
        if (s.status === 'downloading' && s.received === 5 && !paused) {
          paused = true;
          transfer.pause();
        }
      },
      request,
    );
    await transfer.start();
    expect(states.at(-1)?.status).toBe('paused');
    expect(await services.documents.getById(BOOK)).toBeUndefined();
    await transfer.start();
    expect(states.at(-1)?.status).toBe('complete');
    expect(requests).toBe(2);
  });
  it('removes only downloaded bytes, keeps annotations, and never sends personal document edits', async () => {
    const services = setup(),
      b = await book();
    await installDownload(services, b, new Blob([bytes]));
    await cacheBooks(services, [b], true);
    const personal = await services.documents.create({ title: 'Private', format: 'txt' });
    await services.stores.notes.create({
      documentId: personal.id,
      title: 'Private note',
      body: 'do not send',
      highlightId: null,
      page: null,
    });
    const note = await services.stores.notes.create({
      documentId: BOOK,
      title: 'Book note',
      body: 'Reading note',
      highlightId: null,
      page: 1,
    });
    await services.stores.readingState.upsert(BOOK, {
      documentId: BOOK,
      favorite: false,
      lastOpenedAt: new Date().toISOString(),
      page: 1,
      progress: 0.5,
      position: null,
    });
    await removeDownload(services, BOOK);
    expect((await services.documents.getById(BOOK))?.localAvailability).toBe('missing');
    expect(await services.stores.notes.get(note.id)).toBeDefined();
    expect((await cachedBooks(services))[0]?.saved).toBe(true);
    await services.stores.notes.remove(note.id);
    const pending = await pendingOperations(services);
    expect(pending.map((o) => o.entityType)).toEqual(['note', 'reading_state', 'note']);
    const failed = vi.fn(async () => new Response('offline', { status: 503 }));
    vi.stubGlobal('fetch', failed);
    await expect(flushReading(services)).rejects.toThrow();
    expect(await pendingOperations(services)).toHaveLength(3);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        expect(JSON.stringify(body)).not.toContain('do not send');
        expect(body.operations.every((o: { bookId: string }) => o.bookId === BOOK)).toBe(true);
        return Response.json({
          acknowledged: body.operations.map((o: { operationId: string }) => o.operationId),
        });
      }),
    );
    expect(await flushReading(services)).toBe(0);
    expect(await pendingOperations(services)).toHaveLength(0);
  });
  it('pulls remote annotations and preserves both conflicting note revisions without duplicate replay', async () => {
    const services = setup(),
      b = await book();
    await installDownload(services, b, new Blob([bytes]));
    const note = await services.stores.notes.create({
      documentId: BOOK,
      title: 'Local revision',
      body: 'Keep me',
      page: 1,
      highlightId: null,
    });
    const id = 'c5000000-0000-4000-8000-000000000003';
    const payload = { ...note, title: 'Remote revision', body: 'Keep this too' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          cursor: '1',
          more: false,
          operations: [
            {
              sequence: '1',
              operationId: id,
              deviceId: 'c5000000-0000-4000-8000-000000000004',
              bookId: BOOK,
              entityId: note.id,
              entityType: 'note',
              operation: 'upsert',
              baseVersion: null,
              payload,
              book: b,
            },
          ],
        }),
      ),
    );
    await pullReading(services);
    await pullReading(services);
    expect((await services.stores.notes.all()).map((n) => n.body).sort()).toEqual([
      'Keep me',
      'Keep this too',
    ]);
  });
});
