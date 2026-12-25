import { createApiClient, resolveApiBaseUrl, type ApiClient } from '../services/api/client';
import { createAuthClient, type AuthClient } from '../services/auth/authClient';
import { databaseNameFor, fileDirectoryFor } from '../services/identity';
import { createFileStorage } from '../services/file-storage/createFileStorage';
import type { FileStorage } from '../services/file-storage/types';
import { createDatabaseProvider, type DatabaseProvider } from '../services/local-db/database';
import { createCoverService, type CoverService } from '../services/covers/covers';
import { createImporter, type Importer } from '../services/importer/importer';
import { IndexedDbDocumentRepository, type DocumentRepository } from '../services/local-db/documentRepository';
import { createStores, type Stores } from '../services/local-db/stores';

/** Everything the UI needs from the outside world, created once at start-up. */
export interface Services {
  documents: DocumentRepository;
  stores: Stores;
  importer: Importer;
  covers: CoverService;
  files: FileStorage;
  /** Why the OPFS adapter isn't active (null when it is). */
  fileStorageFallbackReason: string | null;
  api: ApiClient;
  auth: AuthClient;
  database: DatabaseProvider;
  /** Whose library this is: a server-issued account id, or null for guest mode. */
  identity: string | null;
}

/** @param identity account id whose library to open, or null for guest mode */
export async function createServices(identity: string | null = null): Promise<Services> {
  if (typeof indexedDB === 'undefined') {
    throw new Error('This browser does not provide IndexedDB, so PDL cannot store your library.');
  }
  const database = createDatabaseProvider(databaseNameFor(identity));
  await database(); // fail fast (and visibly) if storage cannot be opened
  const { storage, fallbackReason } = await createFileStorage({
    database,
    // Diagnostic only: open the app with ?pdl-storage=indexeddb to test the fallback adapter.
    forceIndexedDb: new URLSearchParams(window.location.search).get('pdl-storage') === 'indexeddb',
    directoryName: fileDirectoryFor(identity),
  });
  const apiBase = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
  return assembleServices({
    database,
    files: storage,
    fileStorageFallbackReason: fallbackReason,
    api: createApiClient(apiBase),
    auth: createAuthClient(apiBase),
    identity,
  });
}

/** Wires the repositories together. Tests call this with an in-memory database. */
export function assembleServices(parts: {
  database: DatabaseProvider;
  files: FileStorage;
  fileStorageFallbackReason: string | null;
  api: ApiClient;
  auth: AuthClient;
  identity?: string | null;
}): Services {
  const documents = new IndexedDbDocumentRepository(parts.database);
  const stores = createStores(parts.database);
  return {
    ...parts,
    identity: parts.identity ?? null,
    documents,
    stores,
    importer: createImporter({ documents, files: parts.files, texts: stores.text }),
    covers: createCoverService(parts.files),
  };
}
