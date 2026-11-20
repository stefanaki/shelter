// The rows Settings lists things in: a title, a muted line under it, actions on the right.
import type { ReactNode } from "react";

export function List({ label, children }: { label?: string; children?: ReactNode }) {
  return (
    <ul aria-label={label} className="flex min-w-0 flex-col divide-y rounded-lg border">
      {children}
    </ul>
  );
}

export function ListRow({ title, meta, actions, children }: { title: ReactNode; meta?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 p-3">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-sm font-medium">{title}</span>
          {meta ? <span className="text-xs text-muted-foreground">{meta}</span> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </li>
  );
}

/** What a list says when it has nothing in it. */
export function Nothing({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
