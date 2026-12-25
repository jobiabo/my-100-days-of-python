import { useEffect, useState } from 'react';
import type { Stores } from '../../services/local-db/stores';
import type { ReadingSession } from '../../types/entities';

export function useRecentSessions(stores: Stores, refreshKey: unknown, limit = 20): ReadingSession[] {
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  useEffect(() => {
    let cancelled = false;
    stores.sessions.all().then(
      (all) => !cancelled && setSessions(all.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit)),
      (e: unknown) => console.error('Could not load sessions:', e),
    );
    return () => {
      cancelled = true;
    };
  }, [stores, refreshKey, limit]);
  return sessions;
}
