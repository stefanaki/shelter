// Layout for plugin UIs (docs/ui.md §6, U5): arrangement through props bound to the spacing
// scale, so a plugin never writes a class.
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export type Gap = 0 | 1 | 1.5 | 2 | 3 | 4 | 6;
export type Align = "start" | "center" | "end" | "stretch" | "baseline";
export type Justify = "start" | "center" | "end" | "between";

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
const COLUMNS = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" } as const;

export interface FlexProps {
  gap?: Gap;
  align?: Align;
  justify?: Justify;
  /** Let the children wrap onto more lines (Inline only). */
  wrap?: boolean;
  /** Take the remaining space of the parent. */
  grow?: boolean;
  children?: ReactNode;
}

/** Children one under the other. */
export function Stack({ gap = 2, align = "stretch", justify = "start", grow, children }: FlexProps) {
  return (
    <div className={cn("flex min-w-0 flex-col", GAP[gap], ALIGN[align], JUSTIFY[justify], grow && "flex-1")}>
      {children}
    </div>
  );
}

/** Children side by side. */
export function Inline({ gap = 2, align = "center", justify = "start", wrap, grow, children }: FlexProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-row",
        GAP[gap],
        ALIGN[align],
        JUSTIFY[justify],
        wrap && "flex-wrap",
        grow && "flex-1",
      )}
    >
      {children}
    </div>
  );
}

/** Children in 1 to 4 equal columns. */
export function Grid({ columns = 2, gap = 2, children }: { columns?: 1 | 2 | 3 | 4; gap?: Gap; children?: ReactNode }) {
  return <div className={cn("grid min-w-0", COLUMNS[columns], GAP[gap])}>{children}</div>;
}

export type TextRole = "title" | "body" | "muted" | "meta" | "value" | "hero" | "mono";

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
  children,
}: {
  role?: TextRole;
  truncate?: boolean;
  as?: "p" | "span" | "h2" | "h3" | "div";
  children?: ReactNode;
}) {
  return <Tag className={cn("min-w-0", ROLE[role], truncate && "truncate")}>{children}</Tag>;
}
