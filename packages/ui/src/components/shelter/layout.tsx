// Layout for plugin UIs (docs/ui.md §6, U5): arrangement through props bound to the spacing
// scale. `className` adds a plugin's own classes, merged last so that they win.
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

type Gap = 0 | 1 | 1.5 | 2 | 3 | 4 | 6;
type Align = "start" | "center" | "end" | "stretch" | "baseline";
type Justify = "start" | "center" | "end" | "between";

const GAP: Record<Gap, string> = {
  0: "gap-0",
  1: "gap-1",
  1.5: "gap-1.5",
  2: "gap-2",
  3: "gap-3",
  4: "gap-4",
  6: "gap-6",
};
const ALIGN: Record<Align, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
  baseline: "items-baseline",
};
const JUSTIFY: Record<Justify, string> = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  between: "justify-between",
};
type Columns = 1 | 2 | 3 | 4 | 5 | 6;
const COLUMNS: Record<Columns, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
  6: "grid-cols-6",
};
const MD_COLUMNS: Record<Columns, string> = {
  1: "md:grid-cols-1",
  2: "md:grid-cols-2",
  3: "md:grid-cols-3",
  4: "md:grid-cols-4",
  5: "md:grid-cols-5",
  6: "md:grid-cols-6",
};

interface FlexProps {
  gap?: Gap;
  align?: Align;
  justify?: Justify;
  /** Let the children wrap onto more lines (Inline only). */
  wrap?: boolean;
  /** Take the remaining space of the parent. */
  grow?: boolean;
  className?: string;
  children?: ReactNode;
}

interface StackProps extends FlexProps {
  /** `form` keeps a form's fields to a readable width on wide screens. */
  width?: "full" | "form";
}

/** Children one under the other. */
export function Stack({
  gap = 2,
  align = "stretch",
  justify = "start",
  grow,
  width = "full",
  className,
  children,
}: StackProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col",
        GAP[gap],
        ALIGN[align],
        JUSTIFY[justify],
        grow && "flex-1",
        width === "form" && "w-full max-w-3xl",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Children side by side. */
export function Inline({
  gap = 2,
  align = "center",
  justify = "start",
  wrap,
  grow,
  className,
  children,
}: FlexProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-row",
        GAP[gap],
        ALIGN[align],
        JUSTIFY[justify],
        wrap && "flex-wrap",
        grow && "flex-1",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Children in 1 to 6 equal columns; `narrow` columns below `md`, if fewer fit there. */
export function Grid({
  columns = 2,
  narrow,
  gap = 2,
  className,
  children,
}: {
  columns?: Columns;
  narrow?: Columns;
  gap?: Gap;
  className?: string;
  children?: ReactNode;
}) {
  const layout = narrow
    ? [COLUMNS[narrow], MD_COLUMNS[columns]]
    : [COLUMNS[columns]];
  return (
    <div className={cn("grid min-w-0", ...layout, GAP[gap], className)}>
      {children}
    </div>
  );
}

type TextRole = "title" | "body" | "muted" | "meta" | "value" | "hero" | "mono";

const ROLE: Record<TextRole, string> = {
  title: "text-lg font-semibold leading-tight",
  body: "text-sm",
  muted: "text-sm text-muted-foreground",
  meta: "text-xs text-muted-foreground",
  value: "text-base font-medium tabular-nums",
  hero: "text-3xl font-semibold tabular-nums leading-none",
  mono: "font-mono text-sm tabular-nums",
};

/** Text by role (docs/ui.md §4, type). `truncate` keeps it to one line. */
export function Text({
  role = "body",
  truncate,
  as: Tag = "p",
  className,
  children,
}: {
  role?: TextRole;
  truncate?: boolean;
  as?: "p" | "span" | "h2" | "h3" | "div";
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Tag
      className={cn("min-w-0", ROLE[role], truncate && "truncate", className)}
    >
      {children}
    </Tag>
  );
}
