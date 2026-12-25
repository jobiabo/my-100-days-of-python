import 'pdfjs-dist/web/pdf_viewer.css';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import { loadPdfjs, pdfDocumentOptions } from '../../services/pdf/pdfjs';
import type { Highlight, HighlightRect } from '../../types/entities';

export type FitMode = 'width' | 'page' | 'custom';

export interface PendingSelection {
  page: number;
  text: string;
  rects: HighlightRect[];
}

interface Props {
  blob: Blob;
  page: number;
  fit: FitMode;
  zoom: number;
  highlights: Highlight[];
  onLoaded(pageCount: number): void;
  onScale(scale: number): void;
  onSelection(selection: PendingSelection | null): void;
  onError(message: string): void;
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 5;

/** Renders one PDF page (canvas + selectable text layer) with persistent highlight overlays. */
export function PdfViewer({ blob, page, fit, zoom, highlights, onLoaded, onScale, onSelection, onError }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  // Latest callbacks without re-running effects.
  const cb = useRef({ onLoaded, onScale, onSelection, onError });
  useEffect(() => {
    cb.current = { onLoaded, onScale, onSelection, onError };
  });

  // Load the document.
  useEffect(() => {
    let cancelled = false;
    let task: { destroy(): Promise<void> } | null = null;
    (async () => {
      const pdfjs = await loadPdfjs();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const loading = pdfjs.getDocument(pdfDocumentOptions(bytes));
      task = loading;
      const loaded = await loading.promise;
      if (cancelled) return;
      setPdf(loaded);
      cb.current.onLoaded(loaded.numPages);
    })().catch((e: unknown) => {
      console.error('PDF load failed:', e);
      if (!cancelled) cb.current.onError('This PDF could not be opened. The stored file may be damaged — try re-importing it from a backup.');
    });
    return () => {
      cancelled = true;
      void task?.destroy(); // frees the worker-side document
    };
  }, [blob]);

  // Track the available area (for fit-to-width / fit-to-page).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Render the current page.
  useEffect(() => {
    if (!pdf || size.width === 0) return;
    let cancelled = false;
    let renderTask: { cancel(): void; promise: Promise<unknown> } | null = null;
    let textLayer: { cancel(): void; render(): Promise<unknown> } | null = null;

    (async () => {
      const pdfjs = await loadPdfjs();
      const pageNumber = Math.min(Math.max(1, page), pdf.numPages);
      const p = await pdf.getPage(pageNumber);
      if (cancelled) return;
      const base = p.getViewport({ scale: 1 });
      const pad = 32;
      let scale = zoom;
      if (fit === 'width') scale = (size.width - pad) / base.width;
      else if (fit === 'page') scale = Math.min((size.width - pad) / base.width, (size.height - pad) / base.height);
      scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
      cb.current.onScale(scale);

      const viewport = p.getViewport({ scale });
      const canvas = canvasRef.current;
      const wrapper = pageRef.current;
      const textDiv = textRef.current;
      if (!canvas || !wrapper || !textDiv) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      wrapper.style.width = `${Math.floor(viewport.width)}px`;
      wrapper.style.height = `${Math.floor(viewport.height)}px`;
      wrapper.style.setProperty('--scale-factor', String(scale));

      const task = p.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      renderTask = task;
      await task.promise;
      if (cancelled) return;

      textDiv.replaceChildren();
      textLayer = new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: textDiv, viewport });
      await textLayer.render();
    })().catch((e: unknown) => {
      if ((e as { name?: string } | null)?.name === 'RenderingCancelledException') return;
      console.error('PDF render failed:', e);
      if (!cancelled) cb.current.onError('This page could not be displayed.');
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [pdf, page, fit, zoom, size.width, size.height]);

  // Report text selections inside the text layer so the toolbar can offer "Highlight".
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const capture = () => {
      const textDiv = textRef.current;
      const sel = window.getSelection();
      if (!textDiv || !sel || sel.isCollapsed || sel.rangeCount === 0) return cb.current.onSelection(null);
      const range = sel.getRangeAt(0);
      if (!textDiv.contains(range.commonAncestorContainer)) return cb.current.onSelection(null);
      const box = textDiv.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return cb.current.onSelection(null);
      const rects: HighlightRect[] = Array.from(range.getClientRects())
        .filter((r) => r.width > 1 && r.height > 1 && r.height < box.height * 0.5)
        .map((r) => ({ x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height }));
      const text = sel.toString().replace(/\s+/g, ' ').trim().slice(0, 2000);
      cb.current.onSelection(rects.length > 0 && text ? { page, text, rects } : null);
    };
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(capture, 150);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onChange);
    };
  }, [page]);

  return (
    <div className="pdf-stage" ref={stageRef}>
      <div className="pdf-page" ref={pageRef}>
        <canvas ref={canvasRef} aria-label={`Page ${page}`} role="img" />
        <div className="pdf-highlights" aria-hidden="true">
          {highlights
            .filter((h) => h.page === page)
            .flatMap((h) =>
              h.rects.map((r, i) => (
                <span
                  key={`${h.id}-${i}`}
                  className={`pdf-highlight pdf-highlight--${h.color}`}
                  style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                />
              )),
            )}
        </div>
        <div className="textLayer" ref={textRef} />
      </div>
    </div>
  );
}
