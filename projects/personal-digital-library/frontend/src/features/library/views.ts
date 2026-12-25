import type { DocumentRecord } from '../../types/document';
import type { CollectionDocument, ReadingState } from '../../types/entities';
import { COMPLETED_THRESHOLD } from '../stats/stats';

type States = ReadonlyMap<string, ReadingState>;

const byOpenedDesc = (states: States) => (a: DocumentRecord, b: DocumentRecord) =>
  (states.get(b.id)?.lastOpenedAt ?? '').localeCompare(states.get(a.id)?.lastOpenedAt ?? '');

/** Opened before and not finished (FR-04 "Continue Reading"). */
export function continueReading(documents: readonly DocumentRecord[], states: States, limit = 6): DocumentRecord[] {
  return documents
    .filter((d) => {
      const s = states.get(d.id);
      return !!s?.lastOpenedAt && (s.progress ?? 0) < COMPLETED_THRESHOLD;
    })
    .sort(byOpenedDesc(states))
    .slice(0, limit);
}

export function recentlyOpened(documents: readonly DocumentRecord[], states: States, limit = 6): DocumentRecord[] {
  return documents.filter((d) => !!states.get(d.id)?.lastOpenedAt).sort(byOpenedDesc(states)).slice(0, limit);
}

export function favouriteDocuments(documents: readonly DocumentRecord[], states: States): DocumentRecord[] {
  return documents.filter((d) => states.get(d.id)?.favorite === true);
}

export function documentsInCollection(
  documents: readonly DocumentRecord[],
  links: readonly CollectionDocument[],
  collectionId: string,
): DocumentRecord[] {
  const ids = new Set(links.filter((l) => l.collectionId === collectionId).map((l) => l.documentId));
  return documents.filter((d) => ids.has(d.id));
}
