import type { ReadingGoal, ReadingSession, ReadingState } from '../../types/entities';

export const COMPLETED_THRESHOLD = 0.98;

export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Monday 00:00 local time of the week containing `d`. */
export function startOfWeek(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() - ((out.getDay() + 6) % 7));
  return out;
}

export interface DayTotal {
  date: string;
  label: string;
  seconds: number;
}

export interface ReadingSummary {
  totalSeconds: number;
  sessionCount: number;
  pagesRead: number;
  todaySeconds: number;
  weekSeconds: number;
  last7Days: DayTotal[];
  completed: number;
  inProgress: number;
  dailyGoalRatio: number | null;
  weeklyGoalRatio: number | null;
}

export function summariseReading(
  sessions: readonly ReadingSession[],
  states: readonly ReadingState[],
  goal: ReadingGoal,
  now: Date = new Date(),
): ReadingSummary {
  const perDay = new Map<string, number>();
  let totalSeconds = 0;
  let pagesRead = 0;
  for (const s of sessions) {
    totalSeconds += s.durationSeconds;
    const key = dayKey(new Date(s.startedAt));
    perDay.set(key, (perDay.get(key) ?? 0) + s.durationSeconds);
    if (s.startPage !== null && s.maxPage !== null && s.maxPage >= s.startPage) pagesRead += s.maxPage - s.startPage + 1;
  }

  const last7Days: DayTotal[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    last7Days.push({
      date: dayKey(d),
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      seconds: perDay.get(dayKey(d)) ?? 0,
    });
  }

  const weekStart = startOfWeek(now).getTime();
  let weekSeconds = 0;
  for (const s of sessions) if (new Date(s.startedAt).getTime() >= weekStart) weekSeconds += s.durationSeconds;
  const todaySeconds = perDay.get(dayKey(now)) ?? 0;

  let completed = 0;
  let inProgress = 0;
  for (const st of states) {
    if (st.progress === null) continue;
    if (st.progress >= COMPLETED_THRESHOLD) completed++;
    else if (st.progress > 0) inProgress++;
  }

  return {
    totalSeconds,
    sessionCount: sessions.length,
    pagesRead,
    todaySeconds,
    weekSeconds,
    last7Days,
    completed,
    inProgress,
    dailyGoalRatio: goal.dailyMinutes > 0 ? todaySeconds / 60 / goal.dailyMinutes : null,
    weeklyGoalRatio: goal.weeklyMinutes > 0 ? weekSeconds / 60 / goal.weeklyMinutes : null,
  };
}

export function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 1) return seconds > 0 ? '<1 min' : '0 min';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}
