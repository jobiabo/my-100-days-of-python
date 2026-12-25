import { useEffect, useRef } from 'react';
import { useServices } from '../../app/ServicesContext';

export interface TrackerPosition {
  page: number | null;
  position: number | null;
  progress: number | null;
}

const SESSION_MIN_SECONDS = 5;
const FLUSH_EVERY_SECONDS = 15;

/**
 * Persists reading position/progress (FR-06) and reading sessions (FR-07) for one open document.
 * Writes are serialised so they can never overwrite each other out of order; the final write
 * happens on close, on tab hide, and every few seconds in between so a crash loses little.
 */
export function useReadingTracker(documentId: string, current: TrackerPosition, ready: boolean) {
  const { stores } = useServices();
  const latest = useRef<TrackerPosition>(current);
  const dirty = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const session = useRef<{ id: string | null; startedAt: string; seconds: number; startPage: number | null; maxPage: number | null } | null>(null);

  // Record the latest position whenever the reader reports a change.
  useEffect(() => {
    latest.current = current;
    dirty.current = true;
    if (session.current && current.page !== null) {
      session.current.maxPage = Math.max(session.current.maxPage ?? current.page, current.page);
    }
  }, [current.page, current.position, current.progress]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return;
    const startedAt = new Date().toISOString();
    session.current = { id: null, startedAt, seconds: 0, startPage: latest.current.page, maxPage: latest.current.page };

    const enqueue = (work: () => Promise<unknown>) => {
      chain.current = chain.current.then(work).catch((e: unknown) => console.error('Could not save reading progress:', e));
    };

    const saveState = (markOpened: boolean) =>
      enqueue(async () => {
        const existing = await stores.readingState.get(documentId);
        const pos = latest.current;
        await stores.readingState.upsert(documentId, {
          documentId,
          favorite: existing?.favorite ?? false,
          lastOpenedAt: markOpened ? new Date().toISOString() : (existing?.lastOpenedAt ?? new Date().toISOString()),
          page: pos.page ?? existing?.page ?? null,
          position: pos.position ?? existing?.position ?? null,
          progress: pos.progress ?? existing?.progress ?? null,
        });
        dirty.current = false;
      });

    const saveSession = () => {
      const s = session.current;
      if (!s || s.seconds < SESSION_MIN_SECONDS) return;
      const snapshot = { ...s };
      const page = latest.current.page;
      enqueue(async () => {
        const fields = {
          documentId,
          startedAt: snapshot.startedAt,
          endedAt: new Date().toISOString(),
          startPage: snapshot.startPage,
          endPage: page,
          maxPage: snapshot.maxPage,
          durationSeconds: snapshot.seconds,
        };
        if (s.id === null) {
          const created = await stores.sessions.create(fields);
          s.id = created.id;
        } else {
          await stores.sessions.update(s.id, fields);
        }
      });
    };

    saveState(true); // marks "last opened" immediately
    const tick = setInterval(() => {
      if (document.visibilityState !== 'visible' || !session.current) return;
      session.current.seconds += 1;
      if (session.current.seconds % FLUSH_EVERY_SECONDS === 0) {
        if (dirty.current) saveState(false);
        saveSession();
      }
    }, 1000);
    const debounce = setInterval(() => {
      if (dirty.current) saveState(false);
    }, 1500);
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        saveState(false);
        saveSession();
      }
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);

    return () => {
      clearInterval(tick);
      clearInterval(debounce);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
      saveState(false);
      saveSession();
      session.current = null;
    };
  }, [documentId, ready, stores]);
}
