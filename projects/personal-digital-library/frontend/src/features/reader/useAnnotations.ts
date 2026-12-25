import { useCallback, useEffect, useState } from 'react';
import { useServices } from '../../app/ServicesContext';
import { useToast } from '../../components/Toast';
import type { Bookmark, Highlight, HighlightColor, HighlightRect, Note } from '../../types/entities';

export const LIMITS = { label: 200, noteTitle: 200, noteBody: 20_000, highlightNote: 5_000 } as const;

const byPage = <T extends { page: number | null; createdAt: string }>(a: T, b: T) =>
  (a.page ?? 0) - (b.page ?? 0) || a.createdAt.localeCompare(b.createdAt);

/** Bookmarks, highlights and notes of one document, with persisted mutators (FR-10/11/12). */
export function useAnnotations(documentId: string) {
  const { stores } = useServices();
  const toast = useToast();
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);

  const load = useCallback(
    () =>
      Promise.all([
        stores.bookmarks.byIndex('by_document', documentId),
        stores.highlights.byIndex('by_document', documentId),
        stores.notes.byIndex('by_document', documentId),
      ]),
    [stores, documentId],
  );

  useEffect(() => {
    let cancelled = false;
    load().then(
      ([b, h, n]) => {
        if (cancelled) return;
        setBookmarks(b.sort(byPage));
        setHighlights(h.sort(byPage));
        setNotes(n.sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)));
      },
      (e: unknown) => console.error('Could not load annotations:', e),
    );
    return () => {
      cancelled = true;
    };
  }, [load]);

  const refresh = useCallback(async () => {
    const [b, h, n] = await load();
    setBookmarks(b.sort(byPage));
    setHighlights(h.sort(byPage));
    setNotes(n.sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)));
  }, [load]);

  /** Runs a write, refreshes, and reports failure without losing the user's place. Returns success. */
  const run = useCallback(
    async (work: () => Promise<unknown>): Promise<boolean> => {
      try {
        await work();
        await refresh();
        return true;
      } catch (e) {
        console.error('Annotation save failed:', e);
        toast.error(e instanceof Error && e.name === 'AnnotationValidation' ? e.message : 'Could not save. Nothing was changed.');
        return false;
      }
    },
    [refresh, toast],
  );

  const invalid = (message: string): never => {
    const e = new Error(message);
    e.name = 'AnnotationValidation';
    throw e;
  };

  return {
    bookmarks,
    highlights,
    notes,

    addBookmark: (label: string, page: number | null, position: number | null) =>
      run(() => {
        const clean = label.trim();
        if (!clean || clean.length > LIMITS.label) invalid(`Bookmark names must be 1–${LIMITS.label} characters.`);
        return stores.bookmarks.create({ documentId, label: clean, page, position });
      }),
    renameBookmark: (id: string, label: string) =>
      run(() => {
        const clean = label.trim();
        if (!clean || clean.length > LIMITS.label) invalid(`Bookmark names must be 1–${LIMITS.label} characters.`);
        return stores.bookmarks.update(id, { label: clean });
      }),
    removeBookmark: (id: string) => run(() => stores.bookmarks.remove(id)),

    addHighlight: (page: number, selectedText: string, rects: HighlightRect[], color: HighlightColor) =>
      run(() => {
        if (!selectedText.trim() || rects.length === 0) invalid('Select some text first.');
        if (selectedText.length > 15000 || rects.length > 600) invalid('Highlight a shorter selection to keep it safe to synchronise.');
        return stores.highlights.create({ documentId, page, selectedText, rects, color, note: null });
      }),
    updateHighlight: (id: string, patch: { note?: string | null; color?: HighlightColor }) =>
      run(() => {
        if (patch.note && patch.note.length > LIMITS.highlightNote) invalid(`Notes can be at most ${LIMITS.highlightNote} characters.`);
        return stores.highlights.update(id, { ...patch, ...(patch.note !== undefined ? { note: patch.note?.trim() || null } : {}) });
      }),
    removeHighlight: (id: string) =>
      run(async () => {
        // Notes linked to the highlight lose the link but are never deleted silently.
        for (const n of notes.filter((x) => x.highlightId === id)) await stores.notes.update(n.id, { highlightId: null });
        await stores.highlights.remove(id);
      }),

    addNote: (title: string, body: string, page: number | null, highlightId: string | null = null) =>
      run(() => {
        if (!title.trim() && !body.trim()) invalid('Write a title or some text for the note.');
        if (title.length > LIMITS.noteTitle || body.length > LIMITS.noteBody) invalid('This note is too long.');
        return stores.notes.create({ documentId, highlightId, page, title: title.trim(), body });
      }),
    updateNote: (id: string, title: string, body: string) =>
      run(() => {
        if (!title.trim() && !body.trim()) invalid('A note cannot be completely empty. Delete it instead.');
        if (title.length > LIMITS.noteTitle || body.length > LIMITS.noteBody) invalid('This note is too long.');
        return stores.notes.update(id, { title: title.trim(), body });
      }),
    removeNote: (id: string) => run(() => stores.notes.remove(id)),
  };
}
