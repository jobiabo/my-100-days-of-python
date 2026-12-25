import { readZip, ZipError } from '../zip/zip';

export interface DocxContent {
  title: string | null;
  author: string | null;
  paragraphs: string[];
}

const MAX_XML_BYTES = 80 * 1024 * 1024; // refuse absurd (zip-bomb) document.xml

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    switch (e) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      default: {
        const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        try {
          return String.fromCodePoint(code);
        } catch {
          return '';
        }
      }
    }
  });
}

function tag(xml: string, name: string): string | null {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
  const value = m?.[1] ? decodeEntities(m[1]).trim() : '';
  return value === '' ? null : value;
}

/** Pure function so it can be unit-tested without a ZIP. */
export function paragraphsFromDocumentXml(xml: string): string[] {
  const out: string[] = [];
  const paragraphRe = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g;
  for (const p of xml.match(paragraphRe) ?? []) {
    let text = '';
    for (const m of p.matchAll(tokenRe)) {
      if (m[1] !== undefined) text += decodeEntities(m[1]);
      else text += m[0].startsWith('<w:tab') ? '\t' : '\n';
    }
    out.push(text.trimEnd());
  }
  // Collapse runs of blank paragraphs and trim blank edges.
  const collapsed: string[] = [];
  for (const line of out) {
    if (line === '' && (collapsed.length === 0 || collapsed[collapsed.length - 1] === '')) continue;
    collapsed.push(line);
  }
  while (collapsed.length && collapsed[collapsed.length - 1] === '') collapsed.pop();
  return collapsed;
}

export async function extractDocx(blob: Blob): Promise<DocxContent> {
  let entries;
  try {
    entries = await readZip(blob);
  } catch (e) {
    if (e instanceof ZipError) throw new Error('This DOCX file is damaged or is not a Word document.', { cause: e });
    throw e;
  }
  const doc = entries.find((e) => e.name === 'word/document.xml');
  if (!doc) throw new Error('This file is not a valid Word document (word/document.xml is missing).');
  if (doc.size > MAX_XML_BYTES) throw new Error('This DOCX is too large to read safely.');
  const decoder = new TextDecoder('utf-8');
  const paragraphs = paragraphsFromDocumentXml(decoder.decode(await doc.read()));

  let title: string | null = null;
  let author: string | null = null;
  const core = entries.find((e) => e.name === 'docProps/core.xml');
  if (core && core.size < 1_000_000) {
    const xml = decoder.decode(await core.read());
    title = tag(xml, 'dc:title');
    author = tag(xml, 'dc:creator');
  }
  return { title, author, paragraphs };
}
