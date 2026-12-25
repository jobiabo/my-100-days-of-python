import { beforeEach, describe, expect, it } from 'vitest';
import { freshDatabase } from '../../../test/helpers';
import { createDatabaseProvider } from '../database';
import { IndexedDbDocumentRepository } from '../documentRepository';
import { NotFoundError, ValidationError, VersionConflictError } from '../errors';
import { promisifyRequest } from '../idb';
import type { OutboxOperation } from '../outbox';
import { STORES } from '../schema';

const HASH = 'a'.repeat(64);

function setup() {
  const { factory, provider, name } = freshDatabase();
  let tick = 0;
  let idCounter = 0;
  const repo = new IndexedDbDocumentRepository(provider, {
    now: () => new Date(Date.UTC(2026, 10, 16, 10, 0, tick++)).toISOString(),
    newId: () => `00000000-0000-4000-8000-${String(++idCounter).padStart(12, '0')}`,
  });
  const outbox = async (): Promise<OutboxOperation[]> => {
    const db = await provider();
    return promisifyRequest<OutboxOperation[]>(db.transaction(STORES.syncOutbox).objectStore(STORES.syncOutbox).getAll());
  };
  return { repo, provider, factory, name, outbox };
}

describe('DocumentRepository — create / read', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('creates a record with sync fields and defaults', async () => {
    const doc = await ctx.repo.create({ title: '  The Go Programming Language ', format: 'pdf', author: 'Donovan' });
    expect(doc).toMatchObject({
      title: 'The Go Programming Language',
      author: 'Donovan',
      format: 'pdf',
      version: 1,
      deletedAt: null,
      fileSize: 0,
      contentHash: null,
      localAvailability: 'missing',
    });
    expect(doc.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(doc.createdAt).toBe(doc.updatedAt);
  });

  it('getById returns the record and list returns newest import first', async () => {
    const a = await ctx.repo.create({ title: 'A', format: 'txt' });
    const b = await ctx.repo.create({ title: 'B', format: 'docx' });
    expect(await ctx.repo.getById(a.id)).toEqual(a);
    expect((await ctx.repo.list()).map((d) => d.title)).toEqual(['B', 'A']);
    expect(await ctx.repo.getById('missing')).toBeUndefined();
    expect(b.importedAt > a.importedAt).toBe(true);
  });

  it('persists across closing and reopening the database', async () => {
    const doc = await ctx.repo.create({ title: 'Survives restart', format: 'pdf' });
    ctx.provider.close();
    const reopened = new IndexedDbDocumentRepository(createDatabaseProvider(ctx.name, ctx.factory));
    expect((await reopened.list()).map((d) => d.id)).toEqual([doc.id]);
  });
});

describe('DocumentRepository — validation', () => {
  const { repo } = setup();

  it.each([
    [{ title: '   ', format: 'pdf' }, 'title'],
    [{ title: 'x'.repeat(501), format: 'pdf' }, 'title'],
    [{ title: 'ok', format: 'exe' }, 'format'],
    [{ title: 'ok', format: 'pdf', fileSize: -1 }, 'fileSize'],
    [{ title: 'ok', format: 'pdf', fileSize: 1.5 }, 'fileSize'],
    [{ title: 'ok', format: 'pdf', contentHash: 'XYZ' }, 'contentHash'],
    [{ title: 'ok', format: 'pdf', pageCount: -3 }, 'pageCount'],
  ])('rejects invalid input %#', async (input, field) => {
    const error = await repo.create(input as never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).field).toBe(field);
  });

  it('writes nothing when validation fails', async () => {
    const ctx = setup();
    await ctx.repo.create({ title: '', format: 'pdf' }).catch(() => undefined);
    expect(await ctx.repo.list()).toEqual([]);
    expect(await ctx.outbox()).toEqual([]);
  });

  it('normalises blank optional text to null', async () => {
    const doc = await setup().repo.create({ title: 'T', format: 'txt', author: '   ', description: '' });
    expect(doc.author).toBeNull();
    expect(doc.description).toBeNull();
  });
});

describe('DocumentRepository — update', () => {
  it('updates fields, bumps version and updatedAt, keeps createdAt', async () => {
    const { repo } = setup();
    const created = await repo.create({ title: 'Old', format: 'pdf' });
    const updated = await repo.update(created.id, { title: 'New', author: 'Me' });
    expect(updated).toMatchObject({ title: 'New', author: 'Me', version: 2, createdAt: created.createdAt });
    expect(updated.updatedAt > created.updatedAt).toBe(true);
    expect(await repo.getById(created.id)).toEqual(updated);
  });

  it('rejects an invalid patch and leaves the record unchanged', async () => {
    const { repo, outbox } = setup();
    const created = await repo.create({ title: 'Keep', format: 'pdf' });
    await expect(repo.update(created.id, { title: '' })).rejects.toBeInstanceOf(ValidationError);
    expect(await repo.getById(created.id)).toEqual(created);
    expect(await outbox()).toHaveLength(1); // only the original create
  });

  it('detects a stale expectedVersion (e.g. edited in another tab) and writes nothing', async () => {
    const { repo } = setup();
    const created = await repo.create({ title: 'Shared', format: 'pdf' });
    await repo.update(created.id, { title: 'Edited in tab A' }, { expectedVersion: 1 });
    await expect(repo.update(created.id, { title: 'Edited in tab B' }, { expectedVersion: 1 })).rejects.toBeInstanceOf(
      VersionConflictError,
    );
    expect((await repo.getById(created.id))?.title).toBe('Edited in tab A');
  });

  it('throws NotFoundError for unknown or deleted records', async () => {
    const { repo } = setup();
    await expect(repo.update('nope', { title: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    const doc = await repo.create({ title: 'Gone', format: 'pdf' });
    await repo.delete(doc.id);
    await expect(repo.update(doc.id, { title: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('DocumentRepository — delete (tombstones)', () => {
  it('hides the record but keeps a tombstone with a bumped version', async () => {
    const ctx = setup();
    const doc = await ctx.repo.create({ title: 'Delete me', format: 'txt' });
    await ctx.repo.delete(doc.id);
    expect(await ctx.repo.getById(doc.id)).toBeUndefined();
    expect(await ctx.repo.list()).toEqual([]);

    const db = await ctx.provider();
    const raw = await promisifyRequest<{ deletedAt: string | null; version: number }>(
      db.transaction(STORES.documents).objectStore(STORES.documents).get(doc.id),
    );
    expect(raw.deletedAt).not.toBeNull();
    expect(raw.version).toBe(2);
  });

  it('is idempotent and does not queue a second delete operation', async () => {
    const ctx = setup();
    const doc = await ctx.repo.create({ title: 'Once', format: 'txt' });
    await ctx.repo.delete(doc.id);
    await ctx.repo.delete(doc.id);
    expect((await ctx.outbox()).filter((o) => o.operation === 'delete')).toHaveLength(1);
  });

  it('throws NotFoundError for a record that never existed', async () => {
    await expect(setup().repo.delete('nope')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('DocumentRepository — sync outbox (ADR-001 rules 3 & 4)', () => {
  it('records every mutation in the outbox, in the same transaction, with unique operation IDs', async () => {
    const ctx = setup();
    const doc = await ctx.repo.create({ title: 'v1', format: 'pdf' });
    await ctx.repo.update(doc.id, { title: 'v2' });
    await ctx.repo.delete(doc.id);

    const ops = await ctx.outbox(); // returned in seq order
    expect(ops.map((o) => [o.operation, o.baseVersion])).toEqual([
      ['upsert', null],
      ['upsert', 1],
      ['delete', 2],
    ]);
    expect(new Set(ops.map((o) => o.operationId)).size).toBe(3);
    expect(ops.map((o) => o.seq)).toEqual([1, 2, 3]);
    expect(ops.every((o) => o.status === 'pending' && o.retryCount === 0 && o.entityId === doc.id)).toBe(true);
  });

  it('rolls back the data change if the outbox write fails (no half-saved state)', async () => {
    const ctx = setup();
    // Force the outbox insert to fail by pre-inserting an op with the next generated operationId.
    const db = await ctx.provider();
    const crypto_ = globalThis.crypto;
    const original = crypto_.randomUUID.bind(crypto_);
    const forcedId = '11111111-1111-4111-8111-111111111111';
    await promisifyRequest(
      db.transaction(STORES.syncOutbox, 'readwrite').objectStore(STORES.syncOutbox).add({ operationId: forcedId }),
    );
    crypto_.randomUUID = (() => forcedId) as typeof crypto_.randomUUID;
    try {
      // Repository uses its injected newId for the record, the outbox uses the global newId().
      await expect(ctx.repo.create({ title: 'Should not persist', format: 'pdf' })).rejects.toBeDefined();
    } finally {
      crypto_.randomUUID = original;
    }
    expect(await ctx.repo.list()).toEqual([]);
  });
});

describe('DocumentRepository — findByContentHash', () => {
  it('finds live duplicates and ignores deleted ones', async () => {
    const { repo } = setup();
    const a = await repo.create({ title: 'A', format: 'pdf', contentHash: HASH, fileSize: 10, localAvailability: 'available' });
    const b = await repo.create({ title: 'B', format: 'pdf', contentHash: HASH, fileSize: 10 });
    await repo.create({ title: 'C', format: 'pdf', contentHash: 'b'.repeat(64) });
    expect((await repo.findByContentHash(HASH)).map((d) => d.id).sort()).toEqual([a.id, b.id].sort());
    await repo.delete(a.id);
    expect((await repo.findByContentHash(HASH)).map((d) => d.id)).toEqual([b.id]);
  });
});
