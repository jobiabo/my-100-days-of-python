import { describe, expect, it } from 'vitest';
import type { DocumentRecord } from '../../../types/document';
import { filterAndSort, matchesQuery, recentlyAdded } from '../selectors';

function doc(partial: Partial<DocumentRecord> & { id: string; title: string }): DocumentRecord {
  return {
    author: null,
    format: 'pdf',
    fileName: null,
    fileSize: 0,
    contentHash: null,
    pageCount: null,
    description: null,
    localAvailability: 'missing',
    importedAt: '2026-11-16T10:00:00.000Z',
    createdAt: '2026-11-16T10:00:00.000Z',
    updatedAt: '2026-11-16T10:00:00.000Z',
    version: 1,
    deletedAt: null,
    ...partial,
  };
}

const docs = [
  doc({ id: '1', title: 'Go Programming', author: 'Alan Donovan', format: 'pdf', importedAt: '2026-11-01T00:00:00.000Z' }),
  doc({ id: '2', title: 'Clean Architecture', author: 'Robert Martin', format: 'docx', fileName: 'clean_arch.docx', importedAt: '2026-11-03T00:00:00.000Z' }),
  doc({ id: '3', title: 'Notes 10', format: 'txt', importedAt: '2026-11-02T00:00:00.000Z' }),
  doc({ id: '4', title: 'Notes 2', format: 'txt', importedAt: '2026-11-04T00:00:00.000Z' }),
];

describe('matchesQuery', () => {
  it('matches title, author, file name and format, case-insensitively', () => {
    expect(matchesQuery(docs[0]!, 'go prog')).toBe(true);
    expect(matchesQuery(docs[0]!, 'DONOVAN')).toBe(true);
    expect(matchesQuery(docs[1]!, 'clean_arch')).toBe(true);
    expect(matchesQuery(docs[2]!, 'txt')).toBe(true);
  });
  it('requires every word to match', () => {
    expect(matchesQuery(docs[0]!, 'go martin')).toBe(false);
  });
  it('treats a blank query as match-all', () => {
    expect(matchesQuery(docs[0]!, '   ')).toBe(true);
  });
});

describe('filterAndSort', () => {
  it('sorts by newest import by default', () => {
    expect(filterAndSort(docs, {}).map((d) => d.id)).toEqual(['4', '2', '3', '1']);
  });
  it('sorts titles naturally (2 before 10)', () => {
    expect(filterAndSort(docs, { sort: 'title-asc' }).map((d) => d.title)).toEqual([
      'Clean Architecture',
      'Go Programming',
      'Notes 2',
      'Notes 10',
    ]);
  });
  it('sorts by file type then title', () => {
    expect(filterAndSort(docs, { sort: 'format-asc' }).map((d) => d.id)).toEqual(['2', '1', '4', '3']);
  });
  it('filters by format and query together', () => {
    expect(filterAndSort(docs, { format: 'txt', query: '2' }).map((d) => d.id)).toEqual(['4']);
  });
  it('does not mutate its input', () => {
    const copy = [...docs];
    filterAndSort(docs, { sort: 'title-asc' });
    expect(docs).toEqual(copy);
  });
  it('recentlyAdded limits and orders', () => {
    expect(recentlyAdded(docs, 2).map((d) => d.id)).toEqual(['4', '2']);
  });
});
