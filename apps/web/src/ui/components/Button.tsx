import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** Small label shown to the right, e.g. "Phase 9" for not-yet-implemented features. */
  badge?: ReactNode;
}

const variants: Record<Variant, string> = {
  primary:
    'bg-ember text-night font-semibold hover:bg-ember-strong disabled:bg-ember/40 disabled:text-night/70',
  secondary:
    'border border-edge-strong bg-surface/70 text-ink hover:border-ember/60 hover:bg-surface disabled:text-ink-faint disabled:hover:border-edge-strong',
  ghost: 'text-ink-muted hover:text-ink hover:bg-white/5 disabled:text-ink-faint',
};

export function Button({
  variant = 'secondary',
  badge,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-between gap-3 rounded-lg px-4 py-2.5 text-sm transition-colors disabled:cursor-not-allowed ${variants[variant]} ${className}`}
      {...rest}
    >
      <span className="inline-flex items-center gap-2">{children}</span>
      {badge ? (
        <span className="rounded-full border border-edge px-2 py-0.5 text-[10px] font-medium tracking-wide text-ink-faint uppercase">
          {badge}
        </span>
      ) : null}
    </button>
  );
}
