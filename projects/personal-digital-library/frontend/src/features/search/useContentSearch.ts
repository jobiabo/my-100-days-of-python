import { useEffect, useRef, useState } from 'react';
import { useServices } from '../../app/ServicesContext';
import type { DocumentText } from '../../types/entities';
import { searchLibraryText, type ContentResult } from './textSearch';

/** Debounced offline full-text search over locally extracted text (FR-13). */
export function useContentSearch(query: string, indexVersion: unknown): ContentResult[] {
  const { stores } = useServices();
  const [results, setResults] = useState<ContentResult[]>([]);
  const cache = useRef<{ version: unknown; texts: DocumentText[] } | null>(null);
  const trimmed = query.trim();
  const active = trimmed.length >= 2;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          if (!cache.current || cache.current.version !== indexVersion) {
            cache.current = { version: indexVersion, texts: await stores.text.all() };
          }
          if (!cancelled) setResults(searchLibraryText(cache.current.texts, trimmed));
        } catch (e) {
          console.error('Content search failed:', e);
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, trimmed, indexVersion, stores]);

  return active ? results : [];
}
