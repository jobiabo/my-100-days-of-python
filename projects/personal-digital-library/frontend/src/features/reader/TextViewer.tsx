import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { extractDocx } from '../../services/importer/docx';
import type { DocumentFormat } from '../../types/document';

interface Props {
  blob: Blob;
  format: Exclude<DocumentFormat, 'pdf'>;
  fontScale: number;
  initialPosition: number | null;
  /** Change `nonce` to scroll to `ratio` (used by bookmarks and notes). */
  jumpTo: { ratio: number; nonce: number } | null;
  onPosition(ratio: number): void;
  onError(message: string): void;
}

/** Reads TXT and DOCX as plain, safely escaped paragraphs (DOCX layout is not preserved in v1). */
export function TextViewer({ blob, format, fontScale, initialPosition, jumpTo, onPosition, onError }: Props) {
  const [lines, setLines] = useState<string[] | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const cb = useRef({ onPosition, onError });
  useEffect(() => {
    cb.current = { onPosition, onError };
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const text = format === 'docx' ? (await extractDocx(blob)).paragraphs.join('\n') : await blob.text();
      if (!cancelled) setLines(text.split(/\r?\n/));
    })().catch((e: unknown) => {
      console.error('Text load failed:', e);
      if (!cancelled) cb.current.onError(e instanceof Error ? e.message : 'This document could not be read.');
    });
    return () => {
      cancelled = true;
    };
  }, [blob, format]);

  // Restore the last reading position once, after the text is on screen.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!lines || !el || restored.current) return;
    restored.current = true;
    if (initialPosition && initialPosition > 0) el.scrollTop = initialPosition * (el.scrollHeight - el.clientHeight);
  }, [lines, initialPosition]);

  useEffect(() => {
    const el = scroller.current;
    if (el && jumpTo) el.scrollTop = jumpTo.ratio * (el.scrollHeight - el.clientHeight);
  }, [jumpTo]);

  function handleScroll() {
    const el = scroller.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    cb.current.onPosition(max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 1);
  }

  return (
    <div className="text-stage" ref={scroller} onScroll={handleScroll} tabIndex={0} aria-label="Document text">
      <article className="text-page" style={{ fontSize: `${fontScale}rem` }}>
        {lines === null ? (
          <p className="muted">Loading…</p>
        ) : (
          lines.map((line, i) => (line === '' ? <br key={i} /> : <p key={i}>{line}</p>))
        )}
      </article>
    </div>
  );
}
