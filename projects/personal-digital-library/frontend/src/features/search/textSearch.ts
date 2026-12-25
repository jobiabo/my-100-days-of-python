import type { DocumentText } from '../../types/entities';

/** 1:1 (UTF-16 unit) case- and accent-folding so match offsets stay valid in the original text. */
export function fold(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const base = ch.normalize('NFD')[0] ?? ch;
    out += base.toLowerCase()[0] ?? base;
  }
  return out;
}

export interface ContentMatch {
  documentId: string;
  page: number; // 1-based
  before: string;
  match: string;
  after: string;
}

export interface ContentResult {
  documentId: string;
  pageHits: number;
  matches: ContentMatch[];
}

const CONTEXT = 60;

export function searchDocumentText(doc: DocumentText, query: string, maxMatches = 3): ContentResult | null {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const matches: ContentMatch[] = [];
  let pageHits = 0;
  doc.pages.forEach((text, i) => {
    if (!text) return;
    const folded = fold(text);
    if (!tokens.every((t) => folded.includes(t))) return;
    pageHits++;
    if (matches.length >= maxMatches) return;
    const at = folded.indexOf(tokens[0]!);
    const end = at + tokens[0]!.length;
    matches.push({
      documentId: doc.documentId,
      page: i + 1,
      before: (at - CONTEXT > 0 ? '…' : '') + text.slice(Math.max(0, at - CONTEXT), at).replace(/\s+/g, ' '),
      match: text.slice(at, end),
      after: text.slice(end, end + CONTEXT).replace(/\s+/g, ' ') + (end + CONTEXT < text.length ? '…' : ''),
    });
  });
  return pageHits > 0 ? { documentId: doc.documentId, pageHits, matches } : null;
}

export function searchLibraryText(texts: readonly DocumentText[], query: string, limit = 50): ContentResult[] {
  const results: ContentResult[] = [];
  for (const t of texts) {
    const r = searchDocumentText(t, query);
    if (r) results.push(r);
  }
  return results.sort((a, b) => b.pageHits - a.pageHits).slice(0, limit);
}
