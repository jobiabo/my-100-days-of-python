import { useEffect, useState } from 'react';
import type { Stores } from '../../services/local-db/stores';
import type { ReadingGoal } from '../../types/entities';
import { summariseReading, type ReadingSummary } from './stats';

/** Loads sessions, progress and the goal and summarises them. Re-runs when `refreshKey` changes. */
export function useReadingSummary(stores: Stores, refreshKey: unknown = 0) {
  const [data, setData] = useState<{ summary: ReadingSummary; goal: ReadingGoal } | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([stores.sessions.all(), stores.readingState.all(), stores.settings.getGoal()]).then(
      ([sessions, states, goal]) => {
        if (!cancelled) setData({ summary: summariseReading(sessions, states, goal), goal });
      },
      (e: unknown) => console.error('Could not load reading statistics:', e),
    );
    return () => {
      cancelled = true;
    };
  }, [stores, refreshKey]);
  return data;
}
