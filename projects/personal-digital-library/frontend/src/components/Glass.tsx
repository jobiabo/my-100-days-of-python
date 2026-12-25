import type { ElementType, HTMLAttributes, ReactNode } from 'react';

interface GlassProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  children?: ReactNode;
}

/** Standard card surface: translucent, no backdrop blur (cheap enough to repeat many times). */
export function GlassCard({ as: Tag = 'div', className, ...rest }: GlassProps) {
  return <Tag className={`glass-card ${className ?? ''}`.trim()} {...rest} />;
}

/** Large container surface with real backdrop blur. Use sparingly (sidebar, details, header). */
export function GlassPanel({ as: Tag = 'div', className, ...rest }: GlassProps) {
  return <Tag className={`glass glass--blur glass-panel ${className ?? ''}`.trim()} {...rest} />;
}
