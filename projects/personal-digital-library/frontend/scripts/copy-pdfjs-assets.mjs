// Copies PDF.js fonts and CMaps into public/pdfjs so PDFs render correctly OFFLINE
// (no CDN requests). Runs automatically after `npm install`. Safe to skip: PDFs that embed
// their fonts work without it; only PDFs using standard/CJK fonts need these files.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'node_modules', 'pdfjs-dist');
const target = join(root, 'public', 'pdfjs');

if (!existsSync(source)) {
  console.warn('[pdl] pdfjs-dist is not installed yet; skipping asset copy.');
} else {
  for (const dir of ['cmaps', 'standard_fonts']) {
    const from = join(source, dir);
    if (!existsSync(from)) continue;
    mkdirSync(join(target, dir), { recursive: true });
    cpSync(from, join(target, dir), { recursive: true });
  }
  console.log('[pdl] Copied PDF.js fonts and CMaps to public/pdfjs');
}
