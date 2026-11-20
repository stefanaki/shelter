// A page's container, its title row and its titled sections (docs/ui.md §5: widths come
// from the frame).
import type { ReactNode } from "react";

/** The page container: the main column's width and padding. */
export function Page({ children }: { children?: ReactNode }) {
  return <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4 p-4 md:p-6">{children}</div>;
}

/** The page's title and its actions (IconButtons). */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="truncate text-xl font-semibold">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** A titled part of a page or a detail view. */
export function Section({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      {title || actions ? (
        <div className="flex min-w-0 items-center justify-between gap-2">
          {title ? <h2 className="truncate text-base font-medium">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}
