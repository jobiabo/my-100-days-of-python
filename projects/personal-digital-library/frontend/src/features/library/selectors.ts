import type { DocumentFormat, DocumentRecord } from '../../types/document';

export type SortKey = 'added-desc' | 'title-asc' | 'format-asc';
export type FormatFilter = 'all' | DocumentFormat;

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'added-desc', label: 'Date added (newest)' },
  { value: 'title-asc', label: 'Title (A–Z)' },
  { value: 'format-asc', label: 'File type' },
];

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Every whitespace-separated word of the query must appear in the title, author, file name or format. */
export function matchesQuery(doc: DocumentRecord, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [doc.title, doc.author, doc.fileName, doc.format].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => haystack.includes(w));
}

export function filterAndSort(
  documents: readonly DocumentRecord[],
  options: { query?: string; format?: FormatFilter; sort?: SortKey },
): DocumentRecord[] {
  const { query = '', format = 'all', sort = 'added-desc' } = options;
  const result = documents.filter((d) => (format === 'all' || d.format === format) && matchesQuery(d, query));
  switch (sort) {
    case 'title-asc':
      return result.sort((a, b) => collator.compare(a.title, b.title));
    case 'format-asc':
      return result.sort((a, b) => a.format.localeCompare(b.format) || collator.compare(a.title, b.title));
    case 'added-desc':
    default:
      return result.sort((a, b) => b.importedAt.localeCompare(a.importedAt) || a.id.localeCompare(b.id));
  }
}

export const recentlyAdded = (documents: readonly DocumentRecord[], limit: number): DocumentRecord[] =>
  filterAndSort(documents, { sort: 'added-desc' }).slice(0, limit);
