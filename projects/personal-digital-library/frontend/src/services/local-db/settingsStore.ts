import type { ReadingGoal } from '../../types/entities';
import type { DatabaseProvider } from './database';
import { promisifyRequest, runTransaction } from './idb';
import { STORES } from './schema';

export const DEFAULT_GOAL: ReadingGoal = { dailyMinutes: 20, weeklyMinutes: 120 };
const GOAL_KEY = 'reading-goal';

interface MetaRow<T> {
  key: string;
  value: T;
}

export function sanitiseGoal(input: unknown): ReadingGoal {
  const g = (input ?? {}) as Partial<ReadingGoal>;
  const clamp = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(24 * 60 * 7, Math.max(0, Math.round(v))) : fallback;
  return { dailyMinutes: clamp(g.dailyMinutes, DEFAULT_GOAL.dailyMinutes), weeklyMinutes: clamp(g.weeklyMinutes, DEFAULT_GOAL.weeklyMinutes) };
}

/** Small key/value settings kept in the `meta` store. Not synchronised in the MVP. */
export class SettingsStore {
  constructor(private readonly getDb: DatabaseProvider) {}

  async getGoal(): Promise<ReadingGoal> {
    const db = await this.getDb();
    const row = await runTransaction(db, STORES.meta, 'readonly', (tx) =>
      promisifyRequest<MetaRow<ReadingGoal> | undefined>(tx.objectStore(STORES.meta).get(GOAL_KEY)),
    );
    return sanitiseGoal(row?.value);
  }

  async setGoal(goal: ReadingGoal): Promise<ReadingGoal> {
    const clean = sanitiseGoal(goal);
    const db = await this.getDb();
    await runTransaction(db, STORES.meta, 'readwrite', (tx) =>
      promisifyRequest(tx.objectStore(STORES.meta).put({ key: GOAL_KEY, value: clean })),
    );
    return clean;
  }
}
