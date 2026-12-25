interface ProgressBarProps {
  /** 0–1, or null when there is no progress information yet. */
  value: number | null;
  label?: string;
}

export function ProgressBar({ value, label = 'Reading progress' }: ProgressBarProps) {
  if (value === null) {
    return <p className="progress muted">Not started</p>;
  }
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="progress">
      <div
        className="progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className="progress__fill" style={{ width: `${pct}%` }} />
      </div>
      <span>{pct}%</span>
    </div>
  );
}
