import { describe, expect, it } from 'vitest';
import { fold, searchDocumentText, searchLibraryText } from '../textSearch';

describe('text search', () => {
  it('folds case and accents without changing string length', () => {
    expect(fold('Café Résumé ÄÖ')).toBe('cafe resume ao');
    expect(fold('İstanbul').length).toBe('İstanbul'.length);
  });

  it('finds pages containing every word and builds a snippet around the match', () => {
    const doc = { documentId: 'd', pages: ['nothing here', 'Learn Go concurrency with goroutines'], truncated: false };
    const r = searchDocumentText(doc, 'CONCURRENCY go');
    expect(r?.pageHits).toBe(1);
    expect(r?.matches[0]).toMatchObject({ page: 2, match: 'concurrency' });
    expect(searchDocumentText(doc, 'rust')).toBeNull();
    expect(searchDocumentText(doc, '   ')).toBeNull();
  });

  it('matches accent-insensitively and ranks documents by matching pages', () => {
    const results = searchLibraryText(
      [
        { documentId: 'few', pages: ['un café'], truncated: false },
        { documentId: 'many', pages: ['cafe', 'CAFÉ', 'x'], truncated: false },
      ],
      'cafe',
    );
    expect(results.map((r) => r.documentId)).toEqual(['many', 'few']);
  });
});
