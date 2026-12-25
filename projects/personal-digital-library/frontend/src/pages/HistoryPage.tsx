import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useServices } from '../app/ServicesContext';
import { Button } from '../components/Buttons';
import { GlassCard } from '../components/Glass';
import { ProgressBar } from '../components/ProgressBar';
import { EmptyState, LoadingState } from '../components/States';
import { useToast } from '../components/Toast';
import { useLibrary } from '../features/library/LibraryContext';
import { formatDateTime } from '../features/library/format';
import { formatDuration } from '../features/stats/stats';
import { useReadingSummary } from '../features/stats/useReadingSummary';
import { useRecentSessions } from '../features/stats/useRecentSessions';

export function HistoryPage() {
  const { stores } = useServices();
  const { documents } = useLibrary();
  const toast = useToast();
  const [goalVersion, setGoalVersion] = useState(0);
  const data = useReadingSummary(stores, `${documents.length}:${goalVersion}`);
  const sessions = useRecentSessions(stores, documents.length);
  const [daily, setDaily] = useState<string | null>(null);
  const [weekly, setWeekly] = useState<string | null>(null);

  if (!data) return <LoadingState label="Loading your reading history…" />;
  const { summary, goal } = data;
  const max = Math.max(60, ...summary.last7Days.map((d) => d.seconds));
  const titleOf = (id: string) => documents.find((d) => d.id === id)?.title ?? 'Deleted document';

  async function saveGoal() {
    try {
      await stores.settings.setGoal({
        dailyMinutes: Number(daily ?? goal.dailyMinutes),
        weeklyMinutes: Number(weekly ?? goal.weeklyMinutes),
      });
      setDaily(null);
      setWeekly(null);
      setGoalVersion((v) => v + 1);
      toast.success('Reading goals saved.');
    } catch (e) {
      console.error(e);
      toast.error('Could not save your goals.');
    }
  }

  return (
    <div className="page">
      <header className="page__header">
        <h1>Reading history &amp; statistics</h1>
      </header>

      <div className="stat-grid" role="list" aria-label="Reading statistics">
        <GlassCard className="stat" role="listitem"><span className="muted">Total time read</span><strong>{formatDuration(summary.totalSeconds)}</strong></GlassCard>
        <GlassCard className="stat" role="listitem"><span className="muted">Reading sessions</span><strong>{summary.sessionCount}</strong></GlassCard>
        <GlassCard className="stat" role="listitem"><span className="muted">Pages covered</span><strong>{summary.pagesRead}</strong></GlassCard>
        <GlassCard className="stat" role="listitem"><span className="muted">In progress</span><strong>{summary.inProgress}</strong></GlassCard>
        <GlassCard className="stat" role="listitem"><span className="muted">Completed</span><strong>{summary.completed}</strong></GlassCard>
      </div>

      <section className="section" aria-labelledby="goals-heading">
        <h2 id="goals-heading">Reading goals</h2>
        <GlassCard className="settings-card">
          {summary.dailyGoalRatio !== null && (
            <>
              <p>Today: {formatDuration(summary.todaySeconds)} of {goal.dailyMinutes} min</p>
              <ProgressBar value={Math.min(1, summary.dailyGoalRatio)} label="Daily goal" />
            </>
          )}
          {summary.weeklyGoalRatio !== null && (
            <>
              <p>This week: {formatDuration(summary.weekSeconds)} of {goal.weeklyMinutes} min</p>
              <ProgressBar value={Math.min(1, summary.weeklyGoalRatio)} label="Weekly goal" />
            </>
          )}
          <div className="inline-form">
            <div className="field">
              <label className="field__label" htmlFor="goal-daily">Daily target (minutes, 0 = off)</label>
              <input id="goal-daily" className="input" type="number" min={0} max={1440} value={daily ?? goal.dailyMinutes} onChange={(e) => setDaily(e.target.value)} />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="goal-weekly">Weekly target (minutes, 0 = off)</label>
              <input id="goal-weekly" className="input" type="number" min={0} max={10080} value={weekly ?? goal.weeklyMinutes} onChange={(e) => setWeekly(e.target.value)} />
            </div>
            <Button onClick={() => void saveGoal()}>Save goals</Button>
          </div>
        </GlassCard>
      </section>

      <section className="section" aria-labelledby="week-heading">
        <h2 id="week-heading">Last 7 days</h2>
        <GlassCard className="settings-card">
          <div className="bars" role="img" aria-label={`Minutes read per day: ${summary.last7Days.map((d) => `${d.label} ${Math.round(d.seconds / 60)}`).join(', ')}`}>
            {summary.last7Days.map((d) => (
              <div key={d.date} className="bars__col">
                <span>{Math.round(d.seconds / 60)}m</span>
                <div className="bars__bar" style={{ height: `${(d.seconds / max) * 100}%` }} />
                <span className="muted">{d.label}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      </section>

      <section className="section" aria-labelledby="sessions-heading">
        <h2 id="sessions-heading">Recent sessions</h2>
        {sessions.length === 0 ? (
          <EmptyState icon="history" title="No reading sessions yet" compact>
            Sessions are recorded when you read a document for at least a few seconds.
          </EmptyState>
        ) : (
          <ul className="result-list">
            {sessions.map((s) => (
              <li key={s.id}>
                <GlassCard className="result">
                  <h3 className="result__title"><Link to={`/read/${s.documentId}`}>{titleOf(s.documentId)}</Link></h3>
                  <p className="muted">
                    {formatDateTime(s.startedAt)} · {formatDuration(s.durationSeconds)}
                    {s.startPage !== null && s.maxPage !== null ? ` · pages ${s.startPage}–${s.maxPage}` : ''}
                  </p>
                </GlassCard>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
