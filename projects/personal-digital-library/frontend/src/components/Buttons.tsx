import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: IconName;
  loading?: boolean;
  block?: boolean;
  children: ReactNode;
}

/**
 * `unavailable` buttons use aria-disabled (still focusable and explainable) rather than
 * `disabled`, so a keyboard/screen-reader user can discover *why* an action isn't available yet.
 */
export function Button({
  variant = 'secondary',
  icon,
  loading = false,
  block = false,
  className,
  disabled,
  children,
  onClick,
  type = 'button',
  ...rest
}: ButtonProps) {
  const inactive = disabled || loading;
  return (
    <button
      type={type}
      className={`btn btn--${variant} ${block ? 'btn--block' : ''} ${className ?? ''}`.trim()}
      aria-busy={loading || undefined}
      aria-disabled={inactive || undefined}
      onClick={inactive ? (e) => e.preventDefault() : onClick}
      {...rest}
    >
      {loading ? <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export const PrimaryButton = (props: Omit<ButtonProps, 'variant'>) => <Button variant="primary" {...props} />;

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Required: icon-only controls must have an accessible name (UI spec §10). */
  label: string;
}

export function IconButton({ icon, label, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button type={type} className={`icon-btn ${className ?? ''}`.trim()} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}
