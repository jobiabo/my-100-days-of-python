import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useServices } from '../../app/ServicesContext';
import { useToast } from '../../components/Toast';
import type { PreparedImport } from '../../services/importer/importer';
import { coverKeyForDocument, fileKeyForDocument, fileKeyForRecord } from '../../services/file-storage/types';
import { collectionLinkId } from '../../services/local-db/stores';
import type { DocumentPatch, DocumentRecord } from '../../types/document';
import type { Collection, CollectionDocument, ReadingState } from '../../types/entities';

export type DocumentDialog = { kind: 'edit'; id: string } | { kind: 'delete'; id: string } | { kind: 'collections'; id: string } | null;

export interface DuplicatePrompt {
  prepared: PreparedImport;
  resolve(choice: 'import' | 'skip'): void;
}

interface LibraryContextValue {
  documents: DocumentRecord[];
  states: ReadonlyMap<string, ReadingState>;
  collections: Collection[];
  links: CollectionDocument[];
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  reload(): Promise<void>;

  query: string;
  setQuery(query: string): void;

  selectedId: string | null;
  selectedDocument: DocumentRecord | undefined;
  detailsOpen: boolean;
  select(id: string | null): void;
  closeDetails(): void;

  dialog: DocumentDialog;
  openDialog(dialog: Exclude<DocumentDialog, null>): void;
  closeDialog(): void;

  updateDocument(id: string, patch: DocumentPatch, expectedVersion?: number): Promise<DocumentRecord>;
  deleteDocument(id: string): Promise<void>;

  /** Opens the system file picker and imports the chosen files (FR-01). */
  pickAndImport(): void;
  importFiles(files: File[]): Promise<void>;
  importing: { done: number; total: number } | null;
  duplicatePrompt: DuplicatePrompt | null;

  toggleFavourite(id: string): Promise<void>;
  createCollection(name: string): Promise<Collection>;
  renameCollection(id: string, name: string): Promise<void>;
  deleteCollection(id: string): Promise<void>;
  setDocumentCollections(documentId: string, collectionIds: string[]): Promise<void>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);
const CHANNEL_NAME = 'pdl-library';
export const IMPORT_ACCEPT = '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

const errorText = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { documents: repo, files, stores, importer } = useServices();
  const toast = useToast();
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [states, setStates] = useState<ReadonlyMap<string, ReadingState>>(new Map());
  const [collections, setCollections] = useState<Collection[]>([]);
  const [links, setLinks] = useState<CollectionDocument[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dialog, setDialog] = useState<DocumentDialog>(null);
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const [duplicatePrompt, setDuplicatePrompt] = useState<DuplicatePrompt | null>(null);
  const importingRef = useRef(false);

  const loadAll = useCallback(async () => {
    const [docs, stateRows, cols, linkRows] = await Promise.all([
      repo.list(),
      stores.readingState.all(),
      stores.collections.all(),
      stores.collectionDocuments.all(),
    ]);
    // Browsers can evict a file independently of metadata. Do not show a false offline badge.
    const verified = await Promise.all(docs.map(async doc =>
      doc.source === 'platform' && doc.localAvailability === 'available' && !await files.has(fileKeyForRecord(doc))
        ? { ...doc, localAvailability: 'missing' as const } : doc));
    return { docs: verified, stateRows, cols, linkRows };
  }, [repo, stores, files]);

  const reload = useCallback(async () => {
    try {
      const { docs, stateRows, cols, linkRows } = await loadAll();
      setDocuments(docs);
      setStates(new Map(stateRows.map((s) => [s.documentId, s])));
      setCollections(cols.sort((a, b) => a.name.localeCompare(b.name)));
      setLinks(linkRows);
      setError(null);
      setStatus('ready');
    } catch (e) {
      console.error('Failed to load library:', e);
      setError(errorText(e, 'Could not read your library.'));
      setStatus('error');
    }
  }, [loadAll]);

  // Initial load. State is only set in the promise callbacks (after the read completes).
  useEffect(() => {
    let cancelled = false;
    loadAll().then(
      ({ docs, stateRows, cols, linkRows }) => {
        if (cancelled) return;
        setDocuments(docs);
        setStates(new Map(stateRows.map((s) => [s.documentId, s])));
        setCollections(cols.sort((a, b) => a.name.localeCompare(b.name)));
        setLinks(linkRows);
        setError(null);
        setStatus('ready');
      },
      (e: unknown) => {
        console.error('Failed to load library:', e);
        if (cancelled) return;
        setError(errorText(e, 'Could not read your library.'));
        setStatus('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  // Keep other open tabs in step: when one tab changes the library, the others reload.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = () => void reload();
    return () => channel.close();
  }, [reload]);

  const notifyOtherTabs = useCallback(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage('changed');
    channel.close();
  }, []);

  const afterChange = useCallback(async () => {
    await reload();
    notifyOtherTabs();
  }, [reload, notifyOtherTabs]);

  const updateDocument = useCallback(
    async (id: string, patch: DocumentPatch, expectedVersion?: number) => {
      const updated = await repo.update(id, patch, expectedVersion === undefined ? {} : { expectedVersion });
      await afterChange();
      return updated;
    },
    [repo, afterChange],
  );

  const deleteDocument = useCallback(
    async (id: string) => {
      const target = await repo.getById(id);
      if (target?.source === 'platform') throw new Error('Manage platform downloads from the book details page.');
      // Metadata first: if later steps fail we keep harmless orphans, whereas the reverse order
      // could leave a visible record pointing at a missing file.
      await repo.delete(id);
      await stores.purgeDocument(id).catch((e: unknown) => console.warn('Could not fully clean up document data:', e));
      await files.delete(fileKeyForDocument(id));
      await files.delete(coverKeyForDocument(id)).catch(() => undefined);
      setSelectedId((current) => (current === id ? null : current));
      setDetailsOpen(false);
      await afterChange();
    },
    [repo, files, stores, afterChange],
  );

  const askDuplicate = useCallback(
    (prepared: PreparedImport) =>
      new Promise<'import' | 'skip'>((resolve) => {
        setDuplicatePrompt({
          prepared,
          resolve: (choice) => {
            setDuplicatePrompt(null);
            resolve(choice);
          },
        });
      }),
    [],
  );

  const importFiles = useCallback(
    async (list: File[]) => {
      if (list.length === 0 || importingRef.current) return;
      importingRef.current = true;
      let done = 0;
      let imported = 0;
      let skipped = 0;
      const failures: string[] = [];
      const scanned: string[] = [];
      setImporting({ done, total: list.length });
      for (const file of list) {
        try {
          const prepared = await importer.prepare(file);
          if (prepared.duplicates.length > 0 && (await askDuplicate(prepared)) === 'skip') {
            skipped++;
          } else {
            await importer.commit(prepared);
            imported++;
            if (prepared.scanned) scanned.push(prepared.title);
          }
        } catch (e) {
          console.error('Import failed:', file.name, e);
          failures.push(`“${file.name}”: ${errorText(e, 'could not be imported.')}`);
        }
        done++;
        setImporting({ done, total: list.length });
      }
      importingRef.current = false;
      setImporting(null);
      await afterChange();
      if (imported > 0) toast.success(imported === 1 ? 'Document imported.' : `${imported} documents imported.`);
      if (skipped > 0) toast.info(`${skipped} duplicate${skipped === 1 ? '' : 's'} skipped.`);
      if (scanned.length > 0) {
        toast.info(`“${scanned[0]}”${scanned.length > 1 ? ` and ${scanned.length - 1} more` : ''} looks scanned: it has no selectable text, so it can be read but not searched or highlighted.`);
      }
      failures.slice(0, 3).forEach((f) => toast.error(f));
      if (failures.length > 3) toast.error(`${failures.length - 3} more files failed to import.`);
    },
    [importer, askDuplicate, afterChange, toast],
  );

  const pickAndImport = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = IMPORT_ACCEPT;
    input.onchange = () => void importFiles(Array.from(input.files ?? []));
    input.click();
  }, [importFiles]);

  const toggleFavourite = useCallback(
    async (id: string) => {
      const existing = await stores.readingState.get(id);
      await stores.readingState.upsert(id, {
        documentId: id,
        favorite: !(existing?.favorite ?? false),
        lastOpenedAt: existing?.lastOpenedAt ?? null,
        page: existing?.page ?? null,
        position: existing?.position ?? null,
        progress: existing?.progress ?? null,
      });
      await afterChange();
    },
    [stores, afterChange],
  );

  const createCollection = useCallback(
    async (name: string) => {
      const clean = name.trim();
      if (clean === '' || clean.length > 120) throw new Error('Collection names must be 1–120 characters.');
      const created = await stores.collections.create({ name: clean, description: null });
      await afterChange();
      return created;
    },
    [stores, afterChange],
  );

  const renameCollection = useCallback(
    async (id: string, name: string) => {
      const clean = name.trim();
      if (clean === '' || clean.length > 120) throw new Error('Collection names must be 1–120 characters.');
      await stores.collections.update(id, { name: clean });
      await afterChange();
    },
    [stores, afterChange],
  );

  const deleteCollection = useCallback(
    async (id: string) => {
      for (const link of await stores.collectionDocuments.byIndex('by_collection', id)) await stores.collectionDocuments.remove(link.id);
      await stores.collections.remove(id);
      await afterChange();
    },
    [stores, afterChange],
  );

  const setDocumentCollections = useCallback(
    async (documentId: string, collectionIds: string[]) => {
      const wanted = new Set(collectionIds);
      const current = await stores.collectionDocuments.byIndex('by_document', documentId);
      for (const link of current) if (!wanted.has(link.collectionId)) await stores.collectionDocuments.remove(link.id);
      const have = new Set(current.map((l) => l.collectionId));
      for (const collectionId of wanted) {
        if (have.has(collectionId)) continue;
        await stores.collectionDocuments.upsert(collectionLinkId(collectionId, documentId), {
          collectionId,
          documentId,
          addedAt: new Date().toISOString(),
        });
      }
      await afterChange();
    },
    [stores, afterChange],
  );

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    setDetailsOpen(id !== null);
  }, []);
  const closeDetails = useCallback(() => setDetailsOpen(false), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  const value = useMemo<LibraryContextValue>(
    () => ({
      documents,
      states,
      collections,
      links,
      status,
      error,
      reload,
      query,
      setQuery,
      selectedId,
      selectedDocument: documents.find((d) => d.id === selectedId),
      detailsOpen,
      select,
      closeDetails,
      dialog,
      openDialog: setDialog,
      closeDialog,
      updateDocument,
      deleteDocument,
      pickAndImport,
      importFiles,
      importing,
      duplicatePrompt,
      toggleFavourite,
      createCollection,
      renameCollection,
      deleteCollection,
      setDocumentCollections,
    }),
    [documents, states, collections, links, status, error, reload, query, selectedId, detailsOpen, select, closeDetails, dialog, closeDialog, updateDocument, deleteDocument, pickAndImport, importFiles, importing, duplicatePrompt, toggleFavourite, createCollection, renameCollection, deleteCollection, setDocumentCollections],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used inside <LibraryProvider>');
  return ctx;
}
