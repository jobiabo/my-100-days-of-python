import { describe, expect, it } from 'vitest';
import type { DocumentRecord } from '../../../types/document';
import type { Bookmark, Highlight, Note } from '../../../types/entities';
import { buildNotesExport } from '../exportNotes';

const doc = { id: '1', title: 'The Book', author: 'A. Writer' } as DocumentRecord;
const input = {
  documents: [doc],
  notes: [{ documentId: '1', title: 'Idea', body: 'Body text', page: 2 }, { documentId: null, title: 'General', body: 'g', page: null }] as Note[],
  highlights: [{ documentId: '1', page: 1, color: 'yellow', selectedText: 'line one\nline two', note: 'why' }] as Highlight[],
  bookmarks: [{ documentId: '1', label: 'Start', page: 5 }] as Bookmark[],
};

describe('notes export', () => {
  it('builds Markdown grouped by document with quotes, notes and bookmarks', () => {
    const md = buildNotesExport(input, 'md', new Date('2026-11-19T00:00:00Z'));
    expect(md).toContain('# PDL notes export');
    expect(md).toContain('## General notes');
    expect(md).toContain('## The Book — A. Writer');
    expect(md).toContain('> line one');
    expect(md).toContain('> line two');
    expect(md).toContain('Note: why');
    expect(md).toContain('- Start (page 5)');
  });

  it('builds plain text without Markdown syntax', () => {
    const txt = buildNotesExport(input, 'txt');
    expect(txt).not.toContain('##');
    expect(txt).toContain('The Book — A. Writer');
    expect(txt).toContain('"line one');
  });

  it('says so when there is nothing to export', () => {
    expect(buildNotesExport({ documents: [], notes: [], highlights: [], bookmarks: [] }, 'md')).toContain('Nothing to export yet.');
  });
});
