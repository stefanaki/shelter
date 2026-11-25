// Rows in a bordered list (connections, devices, scenes, steps): a title, muted lines under it,
// actions on the right and anything else below.
import { CaretRightIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { FOCUS_RING } from "./focus";

export function List({
  label,
  children,
}: {
  label?: string;
  children?: ReactNode;
}) {
  return (
    <ul
      aria-label={label}
      className="flex min-w-0 flex-col divide-y rounded-lg border"
    >
      {children}
    </ul>
  );
}

interface ListRowProps {
  title: ReactNode;
  /** Muted lines under the title; each child of its own goes on its own line. */
  meta?: ReactNode;
  /** The title and meta open this. */
  href?: string;
  /** The title and meta open this, with a chevron after them: a form's nested screen. */
  onOpen?(): void;
  /** The ids of the lines that describe what `onOpen` opens (a form field's help or error). */
  describedBy?: string;
  /** The title wraps instead of being cut to one line. */
  wrap?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}

export function ListRow({
  title,
  meta,
  href,
  onOpen,
  describedBy,
  wrap,
  actions,
  children,
}: ListRowProps) {
  const text = (
    <>
      <span
        className={cn(
          "text-sm font-medium",
          wrap ? "wrap-break-word" : "truncate",
        )}
      >
        {title}
      </span>
      {meta ? (
        <span className="flex min-w-0 flex-col gap-0.5 wrap-break-word text-xs text-muted-foreground">
          {meta}
        </span>
      ) : null}
    </>
  );
  return (
    <li className="flex min-w-0 flex-col gap-2 p-3">
      <div className="flex min-w-0 items-center justify-between gap-3">
        {href ? (
          <a
            href={href}
            className={cn(
              "-m-1 flex min-w-0 flex-1 flex-col gap-1 rounded-md p-1 hover:bg-accent/50",
              FOCUS_RING,
            )}
          >
            {text}
          </a>
        ) : onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            aria-describedby={describedBy}
            className={cn(
              "-m-1 flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 text-left hover:bg-accent/50",
              FOCUS_RING,
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">{text}</span>
            <CaretRightIcon
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-1">{text}</div>
        )}
        {actions ? (
          <div className="flex shrink-0 items-center gap-1">{actions}</div>
        ) : null}
      </div>
      {children}
    </li>
  );
}
