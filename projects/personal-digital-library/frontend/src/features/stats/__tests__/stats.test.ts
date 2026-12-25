import { describe, expect, it } from 'vitest';
import type { ReadingSession, ReadingState } from '../../../types/entities';
import { formatDuration, startOfWeek, summariseReading } from '../stats';

const NOW = new Date(2026, 10, 19, 12, 0); // Thursday
const session = (d: Date, seconds: number, p: [number, number] = [1, 3]): ReadingSession => ({
  id: String(Math.random()),
  documentId: 'd',
  startedAt: d.toISOString(),
  endedAt: d.toISOString(),
  startPage: p[0],
  endPage: p[1],
  maxPage: p[1],
  durationSeconds: seconds,
  createdAt: '',
  updatedAt: '',
  version: 1,
  deletedAt: null,
});
const state = (progress: number | null) => ({ progress }) as ReadingState;

describe('reading statistics', () => {
  it('totals time, today, this week (Mon–Sun) and goal ratios', () => {
    const s = summariseReading(
      [session(NOW, 600), session(new Date(2026, 10, 16, 9), 1200), session(new Date(2026, 10, 10, 9), 60)],
      [state(1), state(0.4), state(null), state(0)],
      { dailyMinutes: 20, weeklyMinutes: 60 },
      NOW,
    );
    expect(s).toMatchObject({ totalSeconds: 1860, todaySeconds: 600, weekSeconds: 1800, sessionCount: 3, pagesRead: 9, completed: 1, inProgress: 1 });
    expect(s.dailyGoalRatio).toBeCloseTo(0.5);
    expect(s.weeklyGoalRatio).toBeCloseTo(0.5);
    expect(s.last7Days).toHaveLength(7);
    expect(s.last7Days[6]!.seconds).toBe(600);
  });

  it('turns goals off with 0 and handles an empty history', () => {
    const s = summariseReading([], [], { dailyMinutes: 0, weeklyMinutes: 0 }, NOW);
    expect(s.dailyGoalRatio).toBeNull();
    expect(s.totalSeconds).toBe(0);
  });

  it('starts the week on Monday and formats durations', () => {
    expect(startOfWeek(NOW).getDate()).toBe(16);
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(20)).toBe('<1 min');
    expect(formatDuration(45 * 60)).toBe('45 min');
    expect(formatDuration(135 * 60)).toBe('2 h 15 min');
  });
});
