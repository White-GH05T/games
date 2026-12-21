import type { ReactNode } from 'react';

/** Full-screen layout for menu screens: title block plus a content column. */
export function MenuShell({
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  title: string;
  /** Use a wider content column, e.g. for the home page's two-column layout. */
  wide?: boolean;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="menu-backdrop flex h-full flex-col overflow-y-auto">
      <main
        className={`mx-auto flex w-full ${wide ? 'max-w-5xl' : 'max-w-3xl'} flex-1 flex-col justify-center px-4 py-10 sm:px-8`}
      >
        <header className="mb-8">
          <h1 className="font-display text-4xl tracking-wide text-ink sm:text-5xl">{title}</h1>
          {subtitle ? <p className="mt-2 text-ink-muted">{subtitle}</p> : null}
        </header>
        {children}
      </main>
      {footer ? <footer className="px-4 py-4 sm:px-8">{footer}</footer> : null}
    </div>
  );
}
