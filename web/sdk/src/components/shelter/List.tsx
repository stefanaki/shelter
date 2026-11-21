// Rows in a bordered list (connections, devices, scenes, steps): a title, muted lines under it,
// actions on the right and anything else below.
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { FOCUS_RING, useTvFocus } from "./focus";

export function List({ label, children }: { label?: string; children?: ReactNode }) {
  return (
    <ul aria-label={label} className="flex min-w-0 flex-col divide-y rounded-lg border">
      {children}
    </ul>
  );
}

export interface ListRowProps {
  title: ReactNode;
  /** Muted lines under the title; each child of its own goes on its own line. */
  meta?: ReactNode;
  /** The title and meta open this. */
  href?: string;
  /** norigin's key for the link, to move the TV's focus there. */
  focusKey?: string;
  /** The title wraps instead of being cut to one line. */
  wrap?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}

export function ListRow({ title, meta, href, focusKey, wrap, actions, children }: ListRowProps) {
  const text = (
    <>
      <span className={cn("text-sm font-medium", wrap ? "break-words" : "truncate")}>{title}</span>
      {meta ? <span className="flex min-w-0 flex-col gap-0.5 break-words text-xs text-muted-foreground">{meta}</span> : null}
    </>
  );
  return (
    <li className="flex min-w-0 flex-col gap-2 p-3">
      <div className="flex min-w-0 items-center justify-between gap-3">
        {href ? (
          <RowLink href={href} focusKey={focusKey}>
            {text}
          </RowLink>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-1">{text}</div>
        )}
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </li>
  );
}

/** The title and meta as a link, reachable with the TV remote. */
function RowLink({ href, focusKey, children }: { href: string; focusKey?: string; children: ReactNode }) {
  const focus = useTvFocus<HTMLAnchorElement>({ focusKey });
  return (
    <a
      ref={focus.ref}
      {...focus.focusProps}
      href={href}
      className={cn("-m-1 flex min-w-0 flex-1 flex-col gap-1 rounded-md p-1 hover:bg-accent/50", FOCUS_RING)}
    >
      {children}
    </a>
  );
}
