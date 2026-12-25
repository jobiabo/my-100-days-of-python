import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useServices } from '../../app/ServicesContext';
import { Button, IconButton } from '../../components/Buttons';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { fileKeyForRecord } from '../../services/file-storage/types';
import { HIGHLIGHT_COLORS, type HighlightColor, type ReadingState } from '../../types/entities';
import type { DocumentRecord } from '../../types/document';
import { useLibrary } from '../library/LibraryContext';
import { AnnotationPanel } from './AnnotationPanel';
import { PdfViewer, type FitMode, type PendingSelection } from './PdfViewer';
import { TextViewer } from './TextViewer';
import { useAnnotations } from './useAnnotations';
import { useReadingTracker } from './useReadingTracker';
import './reader.css';

type BlobState = { status: 'loading' } | { status: 'ready'; blob: Blob } | { status: 'missing' } | { status: 'error'; message: string };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Full-screen reader route: /read/:id[?page=N]. Works entirely offline from locally stored bytes. */
export function ReaderPage() {
  const { id = '' } = useParams();
  const { documents, status } = useLibrary();
  const doc = documents.find((d) => d.id === id);

  if (status === 'loading') return <LoadingState label="Opening…" />;
  if (!doc) {
    return (
      <div className="page">
        <EmptyState icon="file" title="Document not found" actions={<Link to="/library">Back to library</Link>}>
          It may have been deleted.
        </EmptyState>
      </div>
    );
  }
  return <Reader key={doc.id} doc={doc} />;
}

function Reader({ doc }: { doc: DocumentRecord }) {
  const documentId = doc.id;
  const { files, stores } = useServices();
  const [params] = useSearchParams();
  const isPdf = doc.format === 'pdf';
  const fileKey = fileKeyForRecord(doc);

  const [blobState, setBlobState] = useState<BlobState>({ status: 'loading' });
  const [saved, setSaved] = useState<ReadingState | undefined | null>(null); // null = still loading
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    files.get(fileKey).then(
      (blob) => !cancelled && setBlobState(blob ? { status: 'ready', blob } : { status: 'missing' }),
      (e: unknown) => !cancelled && setBlobState({ status: 'error', message: e instanceof Error ? e.message : 'The file could not be read.' }),
    );
    return () => {
      cancelled = true;
    };
  }, [files, fileKey, attempt]);

  useEffect(() => {
    let cancelled = false;
    stores.readingState.get(documentId).then(
      (s) => !cancelled && setSaved(s),
      () => !cancelled && setSaved(undefined),
    );
    return () => {
      cancelled = true;
    };
  }, [stores, documentId]);

  const api = useAnnotations(documentId);

  // Reader state.
  const wantedPage = Number(params.get('page'));
  const [page, setPage] = useState<number | null>(null); // resolved once saved state is known
  const [pageCount, setPageCount] = useState<number | null>(doc.pageCount);
  const [fit, setFit] = useState<FitMode>('width');
  const [zoom, setZoom] = useState(1);
  const [scale, setScale] = useState(1);
  const [fontScale, setFontScale] = useState(1.05);
  const [position, setPosition] = useState<number | null>(null);
  const [jump, setJump] = useState<{ ratio: number; nonce: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [selection, setSelection] = useState<PendingSelection | null>(null);
  const [viewerError, setViewerError] = useState<string | null>(null);

  const resolvedPage = page ?? (Number.isInteger(wantedPage) && wantedPage >= 1 ? wantedPage : (saved?.page ?? 1));
  const total = pageCount ?? doc.pageCount;
  const currentPage = isPdf ? clamp(resolvedPage, 1, total ?? resolvedPage) : null;

  const goToPage = useCallback(
    (n: number) => {
      setSelection(null);
      setPage(clamp(Math.round(n) || 1, 1, total ?? 1_000_000));
    },
    [total],
  );

  const progress = useMemo(() => {
    if (isPdf) return currentPage !== null && total ? clamp(currentPage / total, 0, 1) : null;
    return position;
  }, [isPdf, currentPage, total, position]);

  const ready = blobState.status === 'ready' && saved !== null;
  useReadingTracker(documentId, { page: currentPage, position: isPdf ? null : position, progress }, ready);

  // Keyboard: arrows turn pages in PDFs (unless typing).
  useEffect(() => {
    if (!isPdf) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') goToPage((currentPage ?? 1) + 1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') goToPage((currentPage ?? 1) - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPdf, currentPage, goToPage]);

  function zoomBy(factor: number) {
    if (isPdf) {
      setFit('custom');
      setZoom(clamp(scale * factor, 0.25, 5));
    } else {
      setFontScale((f) => clamp(f * factor, 0.7, 2));
    }
  }

  function go(target: { page: number | null; position: number | null }) {
    if (isPdf && target.page !== null) goToPage(target.page);
    else if (!isPdf && target.position !== null) setJump({ ratio: target.position, nonce: Date.now() });
  }

  async function addBookmark() {
    const label = isPdf ? `Page ${currentPage}` : `Position ${Math.round((position ?? 0) * 100)}%`;
    if (await api.addBookmark(label, currentPage, isPdf ? null : (position ?? 0))) setPanelOpen(true);
  }

  async function highlight(color: HighlightColor) {
    if (!selection) return;
    if (await api.addHighlight(selection.page, selection.text, selection.rects, color)) {
      window.getSelection()?.removeAllRanges();
      setSelection(null);
    }
  }

  const alreadyBookmarked = api.bookmarks.some((b) => (isPdf ? b.page === currentPage : false));

  return (
    <div className="reader">
      <header className="reader__bar glass">
        <Link to="/library" className="btn btn--secondary reader__back">
          ← Library
        </Link>
        <h1 className="reader__title" title={doc.title}>
          {doc.title}
        </h1>

        {isPdf ? (
          <div className="reader__group" role="group" aria-label="Page navigation">
            <IconButton icon="chevron-left" label="Previous page" disabled={(currentPage ?? 1) <= 1} onClick={() => goToPage((currentPage ?? 1) - 1)} />
            <label className="sr-only" htmlFor="page-input">
              Page number
            </label>
            <input
              id="page-input"
              className="input reader__page-input"
              inputMode="numeric"
              key={currentPage}
              defaultValue={currentPage ?? 1}
              onKeyDown={(e) => {
                if (e.key === 'Enter') goToPage(Number((e.target as HTMLInputElement).value));
              }}
              onBlur={(e) => goToPage(Number(e.target.value))}
            />
            <span aria-label="Total pages">/ {total ?? '…'}</span>
            <IconButton icon="chevron-right" label="Next page" disabled={total !== null && (currentPage ?? 1) >= total} onClick={() => goToPage((currentPage ?? 1) + 1)} />
          </div>
        ) : (
          <p className="muted reader__group">{position === null ? '' : `${Math.round(position * 100)}% read`}</p>
        )}

        <div className="reader__group" role="group" aria-label="Zoom">
          <IconButton
            icon="minus"
            label="Zoom out"
            onClick={() => zoomBy(1 / 1.2)}
          />
          {isPdf && <span aria-live="polite">{Math.round(scale * 100)}%</span>}
          <IconButton
            icon="plus"
            label="Zoom in"
            onClick={() => zoomBy(1.2)}
          />
          {isPdf && (
            <>
              <label className="sr-only" htmlFor="fit">
                Fit mode
              </label>
              <select id="fit" className="select" value={fit} onChange={(e) => setFit(e.target.value as FitMode)}>
                <option value="width">Fit width</option>
                <option value="page">Fit page</option>
                <option value="custom">Custom</option>
              </select>
            </>
          )}
        </div>

        <div className="reader__group">
          <IconButton icon="bookmark" label={alreadyBookmarked ? 'Add another bookmark here' : 'Add bookmark'} aria-pressed={alreadyBookmarked} onClick={() => void addBookmark()} />
          <IconButton icon="panel" label="Bookmarks, highlights and notes" aria-pressed={panelOpen} onClick={() => setPanelOpen((o) => !o)} />
        </div>
      </header>

      {selection && isPdf && (
        <div className="reader__selection glass" role="toolbar" aria-label="Highlight selected text">
          <span className="muted">Highlight:</span>
          {HIGHLIGHT_COLORS.map((c) => (
            <button key={c} type="button" className={`swatch swatch--${c}`} aria-label={`Highlight ${c}`} onMouseDown={(e) => e.preventDefault()} onClick={() => void highlight(c)} />
          ))}
        </div>
      )}

      <div className="reader__body">
        <div className="reader__stage">
          {(blobState.status === 'loading' || saved === null) && <LoadingState label="Opening document…" />}
          {blobState.status === 'missing' && (
            <EmptyState icon="alert" title="The file is not on this device">
              This record has no stored file. Restore it from a backup or import the file again.
            </EmptyState>
          )}
          {blobState.status === 'error' && <ErrorState message={blobState.message} onRetry={() => setAttempt((n) => n + 1)} />}
          {viewerError && <ErrorState title="Could not open this document" message={viewerError} />}
          {ready && blobState.status === 'ready' && !viewerError &&
            (isPdf ? (
              <PdfViewer
                blob={blobState.blob}
                page={currentPage ?? 1}
                fit={fit}
                zoom={zoom}
                highlights={api.highlights}
                onLoaded={setPageCount}
                onScale={setScale}
                onSelection={setSelection}
                onError={setViewerError}
              />
            ) : (
              <TextViewer
                blob={blobState.blob}
                format={doc.format as 'txt' | 'docx'}
                fontScale={fontScale}
                initialPosition={saved?.position ?? null}
                jumpTo={jump}
                onPosition={setPosition}
                onError={setViewerError}
              />
            ))}
        </div>
        {panelOpen && (
          <aside className="reader__panel glass" aria-label="Annotations">
            <div className="reader__panel-head">
              <h2>Annotations</h2>
              <IconButton icon="x" label="Close panel" onClick={() => setPanelOpen(false)} />
            </div>
            <AnnotationPanel isPdf={isPdf} api={api} page={currentPage} onGoTo={go} />
            <Button onClick={() => setPanelOpen(false)}>Close</Button>
          </aside>
        )}
      </div>
    </div>
  );
}
