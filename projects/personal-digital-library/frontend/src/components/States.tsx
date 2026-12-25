import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

interface EmptyStateProps {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  badge?: string;
}

export function EmptyState({ icon = 'book', title, children, actions, compact, badge }: EmptyStateProps) {
  return (
    <div className={`state ${compact ? 'state--compact' : ''}`.trim()}>
      <span className="state__icon">
        <Icon name={icon} />
      </span>
      {badge && <span className="badge badge--planned">{badge}</span>}
      <h3 className="state__title">{title}</h3>
      {children && <p className="state__text">{children}</p>}
      {actions && <div className="state__actions">{actions}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="state state--compact" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <p className="state__text">{label}</p>
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorState({ title = 'Something went wrong', message, onRetry, retryLabel = 'Try again' }: ErrorStateProps) {
  return (
    <div className="state state--error" role="alert">
      <span className="state__icon">
        <Icon name="alert" />
      </span>
      <h3 className="state__title">{title}</h3>
      <p className="state__text">{message}</p>
      {onRetry && (
        <div className="state__actions">
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            <Icon name="refresh" />
            {retryLabel}
          </button>
        </div>
      )}
    </div>
  );
}
