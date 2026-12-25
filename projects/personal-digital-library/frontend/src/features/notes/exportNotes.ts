import type { DocumentRecord } from '../../types/document';
import type { Bookmark, Highlight, Note } from '../../types/entities';

export type ExportFormat = 'md' | 'txt';

export interface ExportInput {
  documents: readonly DocumentRecord[];
  notes: readonly Note[];
  highlights: readonly Highlight[];
  bookmarks: readonly Bookmark[];
}

const where = (page: number | null): string => (page === null ? '' : `page ${page}`);

/** Builds a Markdown or plain-text export of all notes, highlights and bookmarks (FR-16). Originals are untouched. */
export function buildNotesExport(input: ExportInput, format: ExportFormat, generatedAt = new Date()): string {
  const md = format === 'md';
  const lines: string[] = [];
  const h1 = (t: string) => lines.push(md ? `# ${t}` : t.toUpperCase(), '');
  const h2 = (t: string) => lines.push(md ? `## ${t}` : t, md ? '' : '-'.repeat(Math.min(t.length, 60)), ...(md ? [] : ['']));
  const h3 = (t: string) => lines.push(md ? `### ${t}` : `${t}:`, '');
  const quote = (t: string) => t.split(/\r?\n/).forEach((l) => lines.push(md ? `> ${l}` : `  "${l}"`));

  h1('PDL notes export');
  lines.push(`Generated ${generatedAt.toISOString()}`, '');

  const ordered = [...input.documents].sort((a, b) => a.title.localeCompare(b.title));
  let any = false;

  const standalone = input.notes.filter((n) => n.documentId === null);
  if (standalone.length) {
    any = true;
    h2('General notes');
    for (const n of standalone) {
      h3(n.title || 'Untitled note');
      lines.push(n.body, '');
    }
  }

  for (const doc of ordered) {
    const notes = input.notes.filter((n) => n.documentId === doc.id);
    const highlights = input.highlights.filter((h) => h.documentId === doc.id).sort((a, b) => a.page - b.page);
    const bookmarks = input.bookmarks.filter((b) => b.documentId === doc.id);
    if (!notes.length && !highlights.length && !bookmarks.length) continue;
    any = true;
    h2(doc.author ? `${doc.title} — ${doc.author}` : doc.title);

    if (highlights.length) {
      h3('Highlights');
      for (const h of highlights) {
        lines.push(`(${where(h.page)}, ${h.color})`);
        quote(h.selectedText);
        if (h.note) lines.push('', `Note: ${h.note}`);
        lines.push('');
      }
    }
    if (notes.length) {
      h3('Notes');
      for (const n of notes) {
        lines.push(`${md ? '**' : ''}${n.title || 'Untitled note'}${md ? '**' : ''}${n.page !== null ? ` (${where(n.page)})` : ''}`, n.body, '');
      }
    }
    if (bookmarks.length) {
      h3('Bookmarks');
      for (const b of bookmarks) lines.push(`${md ? '- ' : '* '}${b.label}${b.page !== null ? ` (${where(b.page)})` : ''}`);
      lines.push('');
    }
  }
  if (!any) lines.push('Nothing to export yet.', '');
  return lines.join('\n');
}
