import type { DocumentRecord } from '../../types/document';
import { sha256Hex } from '../../services/crypto/hash';
import type { FileStorage } from '../../services/file-storage/types';
import { fileKeyForRecord } from '../../services/file-storage/types';
import type { DatabaseProvider } from '../../services/local-db/database';
import { promisifyRequest, runTransaction } from '../../services/local-db/idb';
import { STORES } from '../../services/local-db/schema';
import { normaliseDocumentFields } from '../../services/local-db/validation';
import { createZip, readZip } from '../../services/zip/zip';

export const BACKUP_FORMAT = 'pdl-backup';
export const BACKUP_VERSION = 1;
const MANIFEST = 'pdl-backup.json';

/** Record stores included in a backup, in dependency order (documents before things that point at them). */
const RECORD_STORES = [
  STORES.documents,
  STORES.collections,
  STORES.collectionDocuments,
  STORES.readingState,
  STORES.bookmarks,
  STORES.highlights,
  STORES.notes,
  STORES.sessions,
] as const;
const TEXT_STORE = STORES.documentText;

interface Manifest {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  records: Record<string, Record<string, unknown>[]>;
  documentText: Record<string, unknown>[];
}

interface Deps {
  database: DatabaseProvider;
  files: FileStorage;
}

type Row = Record<string, unknown>;

async function readAll(db: IDBDatabase, name: string): Promise<Row[]> {
  return runTransaction(db, name, 'readonly', (tx) => promisifyRequest<Row[]>(tx.objectStore(name).getAll()));
}

/** Creates a ZIP containing every live record plus every stored document file (FR-17). */
export async function createBackup({ database, files }: Deps, now = new Date()): Promise<{ blob: Blob; documents: number; missingFiles: number }> {
  const db = await database();
  const records: Manifest['records'] = {};
  for (const name of RECORD_STORES) records[name] = (await readAll(db, name)).filter((r) => r['deletedAt'] === null || r['deletedAt'] === undefined);
  const documentText = await readAll(db, TEXT_STORE);

  const docs = records[STORES.documents] as unknown as DocumentRecord[];
  records[STORES.documents] = docs.map(d => d.source === 'platform' ? { ...d, localAvailability: 'missing' } : d) as unknown as Row[];
  const liveIds = new Set(docs.map((d) => d.id));
  const manifest: Manifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    records,
    documentText: documentText.filter((t) => liveIds.has(t['documentId'] as string)),
  };

  const entries = [{ name: MANIFEST, data: new TextEncoder().encode(JSON.stringify(manifest)) }];
  let missingFiles = 0;
  for (const doc of docs) {
    if (doc.localAvailability !== 'available' || doc.source === 'platform') continue;
    const key = fileKeyForRecord(doc);
    const blob = await files.get(key);
    if (!blob) {
      missingFiles++;
      continue;
    }
    entries.push({ name: `files/${key}`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  return { blob: await createZip(entries), documents: docs.length, missingFiles };
}

export interface RestoreSummary {
  added: Record<string, number>;
  skippedExisting: number;
  skippedInvalid: number;
  filesRestored: number;
  warnings: string[];
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasBase = (r: Row): boolean =>
  typeof r['id'] === 'string' && r['id'] !== '' && typeof r['version'] === 'number' && typeof r['createdAt'] === 'string' && typeof r['updatedAt'] === 'string';

/**
 * Merges a backup into the library. Nothing already on this device is overwritten or lost:
 * records whose id exists are skipped; only records deleted locally (tombstones) are revived.
 */
export async function restoreBackup(blob: Blob, { database, files }: Deps): Promise<RestoreSummary> {
  let manifest: Manifest;
  let entries;
  try {
    entries = await readZip(blob);
  } catch {
    throw new BackupError('This is not a valid PDL backup file.');
  }
  const manifestEntry = entries.find((e) => e.name === MANIFEST);
  if (!manifestEntry || manifestEntry.size > 500 * 1024 * 1024) throw new BackupError('This is not a PDL backup (manifest missing).');
  try {
    manifest = JSON.parse(new TextDecoder().decode(await manifestEntry.read())) as Manifest;
  } catch {
    throw new BackupError('The backup index is damaged.');
  }
  if (manifest.format !== BACKUP_FORMAT || typeof manifest.version !== 'number' || !isRow(manifest.records)) {
    throw new BackupError('This is not a PDL backup.');
  }
  if (manifest.version > BACKUP_VERSION) throw new BackupError('This backup was made by a newer version of PDL. Update the app first.');

  const db = await database();
  const summary: RestoreSummary = { added: {}, skippedExisting: 0, skippedInvalid: 0, filesRestored: 0, warnings: [] };

  // What is already on this device (live ids block; tombstones are revived).
  const existing = new Map<string, Map<string, Row>>();
  for (const name of RECORD_STORES) existing.set(name, new Map((await readAll(db, name)).map((r) => [r['id'] as string, r])));
  const isLive = (store: string, id: string) => {
    const r = existing.get(store)?.get(id);
    return !!r && r['deletedAt'] === null;
  };

  const toWrite: { store: string; row: Row }[] = [];
  const bump = (store: string, row: Row): Row => {
    const old = existing.get(store)?.get(row['id'] as string);
    return old ? { ...row, version: Math.max(Number(old['version']), Number(row['version'])) + 1, deletedAt: null } : { ...row, deletedAt: null };
  };

  // 1. Documents (+ their files).
  const docIds = new Set<string>();
  for (const [id] of existing.get(STORES.documents)!) if (isLive(STORES.documents, id)) docIds.add(id);
  const fileEntries = new Map(entries.map((e) => [e.name, e]));

  for (const raw of manifest.records[STORES.documents] ?? []) {
    if (!isRow(raw) || !hasBase(raw)) {
      summary.skippedInvalid++;
      continue;
    }
    const id = raw['id'] as string;
    if (isLive(STORES.documents, id)) {
      summary.skippedExisting++;
      continue;
    }
    try {
      normaliseDocumentFields(raw as never);
    } catch {
      summary.skippedInvalid++;
      continue;
    }
    let row = raw;
    if (raw['source'] === 'platform') row = { ...raw, localAvailability: 'missing' };
    else if (raw['localAvailability'] === 'available') {
      const entry = fileEntries.get(`files/${fileKeyForRecord(raw as unknown as DocumentRecord)}`);
      let restored = false;
      if (entry) {
        const bytes = await entry.read();
        const hash = await sha256Hex(bytes);
        if (typeof raw['contentHash'] === 'string' && raw['contentHash'] !== hash) {
          summary.warnings.push(`"${String(raw['title'])}" was skipped: its file in the backup is corrupt.`);
          summary.skippedInvalid++;
          continue;
        }
        await files.put(fileKeyForRecord(raw as unknown as DocumentRecord), new Blob([bytes as BlobPart]));
        summary.filesRestored++;
        restored = true;
      }
      if (!restored) {
        row = { ...raw, localAvailability: 'missing' };
        summary.warnings.push(`"${String(raw['title'])}" was restored without its file (not in the backup).`);
      }
    }
    docIds.add(id);
    toWrite.push({ store: STORES.documents, row: bump(STORES.documents, row) });
  }

  // 2. Everything else, only when the things it points at exist.
  const collectionIds = new Set<string>();
  for (const [id] of existing.get(STORES.collections)!) if (isLive(STORES.collections, id)) collectionIds.add(id);

  for (const store of RECORD_STORES) {
    if (store === STORES.documents) continue;
    for (const raw of manifest.records[store] ?? []) {
      if (!isRow(raw) || !hasBase(raw)) {
        summary.skippedInvalid++;
        continue;
      }
      const id = raw['id'] as string;
      if (isLive(store, id)) {
        summary.skippedExisting++;
        continue;
      }
      const docOk = store === STORES.collections || (typeof raw['documentId'] === 'string' && docIds.has(raw['documentId']));
      const linkOk = store !== STORES.collectionDocuments || (typeof raw['collectionId'] === 'string' && (collectionIds.has(raw['collectionId']) || toWrite.some((w) => w.store === STORES.collections && w.row['id'] === raw['collectionId'])));
      const nullableDocOk = store !== STORES.notes || raw['documentId'] === null || docOk;
      if (!(store === STORES.notes ? nullableDocOk : docOk) || !linkOk) {
        summary.skippedInvalid++;
        continue;
      }
      toWrite.push({ store, row: bump(store, raw) });
    }
    if (store === STORES.collections) {
      // Make new collection ids known to the link check above.
      for (const w of toWrite) if (w.store === STORES.collections) collectionIds.add(w.row['id'] as string);
    }
  }

  const texts = (manifest.documentText ?? []).filter(
    (t): t is Row => isRow(t) && typeof t['documentId'] === 'string' && Array.isArray(t['pages']) && toWrite.some((w) => w.store === STORES.documents && w.row['id'] === t['documentId']),
  );

  // 3. One transaction for all records: either everything is restored or nothing.
  const names = [...new Set([...toWrite.map((w) => w.store), ...(texts.length ? [TEXT_STORE] : [])])];
  if (names.length) {
    await runTransaction(db, names, 'readwrite', async (tx) => {
      for (const w of toWrite) await promisifyRequest(tx.objectStore(w.store).put(w.row));
      for (const t of texts) await promisifyRequest(tx.objectStore(TEXT_STORE).put(t));
    });
  }
  for (const w of toWrite) summary.added[w.store] = (summary.added[w.store] ?? 0) + 1;
  return summary;
}
