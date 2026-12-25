interface PDLLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

/** Temporary monogram (UI spec §3.1). Decorative: the app name is always rendered as text nearby. */
export function PDLLogo({ size = 'md' }: PDLLogoProps) {
  return (
    <span className={`pdl-logo ${size === 'md' ? '' : `pdl-logo--${size}`}`.trim()} aria-hidden="true">
      PDL
    </span>
  );
}
