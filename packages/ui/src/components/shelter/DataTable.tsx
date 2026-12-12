import {
  CaretDownIcon,
  CaretUpDownIcon,
  CaretUpIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { formatNumber, text, useLocale } from "../../i18n";
import { cn, FOCUS_RING } from "../../lib/utils";
import type { QueryState } from "../../query";
import type { TableColumn, TableData } from "../../wire.gen";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import { QueryCard } from "./QueryCard";

interface DataTableProps {
  title: string;
  /** `useQuery`'s state for an operation that returns `TableData`. */
  query: QueryState<unknown>;
  /** Shown when there are no rows. */
  empty?: string;
}

export function DataTable({ title, query, empty }: DataTableProps) {
  return (
    <QueryCard
      title={title}
      query={query}
      kind="table"
      empty={empty}
      isEmpty={(d) => d.rows.length === 0}
    >
      {(data) => (
        // Radix sizes the viewport to the root, so the cap goes on the viewport.
        <ScrollArea className="*:data-radix-scroll-area-viewport:max-h-96">
          <Rows data={data} />
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      )}
    </QueryCard>
  );
}

/** Text longer than this wraps, in a column at least 16rem wide; the rest keep to one line. */
const LONG_TEXT = 40;

function Rows({ data }: { data: TableData }) {
  const locale = useLocale();
  const end = (c: TableColumn) => c.align === "end" && "text-right";
  const long = new Set(
    data.columns
      .filter((c) =>
        data.rows.some((r) => String(r[c.key] ?? "").length > LONG_TEXT),
      )
      .map((c) => c.key),
  );
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {data.columns.map((c) => (
            <DataHead key={c.key} align={c.align === "end" ? "end" : "start"}>
              {text(c.label, locale)}
            </DataHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.rows.map((row, i) => (
          <TableRow key={i}>
            {data.columns.map((c) => {
              const v = row[c.key];
              return (
                <TableCell
                  key={c.key}
                  className={cn(
                    end(c),
                    long.has(c.key) && "min-w-64 whitespace-normal",
                    typeof v === "number" && "tabular-nums",
                  )}
                >
                  {typeof v === "number" ? formatNumber(v, locale) : (v ?? "")}
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

type Sort = "ascending" | "descending" | "none";

const SORT_GLYPH = {
  ascending: CaretUpIcon,
  descending: CaretDownIcon,
  none: CaretUpDownIcon,
} as const;

/** A column's heading, in the one look of every table: small, muted, in sentence case. With
 * `onSort` it is a button that sorts by the column, and `sort` says how it is sorted now. */
export function DataHead({
  children,
  align = "start",
  sort,
  onSort,
  className,
}: {
  children?: ReactNode;
  align?: "start" | "center" | "end";
  sort?: Sort;
  onSort?(): void;
  /** Places and sizes the cell (its width, a stuck header's ground). */
  className?: string;
}) {
  const Glyph = SORT_GLYPH[sort ?? "none"];
  return (
    <TableHead
      aria-sort={sort === undefined || sort === "none" ? undefined : sort}
      className={cn(
        "h-10 text-xs font-medium whitespace-nowrap text-muted-foreground",
        align === "center" && "text-center",
        align === "end" && "text-right",
        className,
      )}
    >
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          className={cn(
            "-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:text-foreground",
            sort !== undefined && sort !== "none" && "text-foreground",
            FOCUS_RING,
          )}
        >
          {children}
          <Glyph
            aria-hidden
            className={cn(
              "size-3.5",
              (sort === undefined || sort === "none") && "opacity-50",
            )}
          />
        </button>
      ) : (
        children
      )}
    </TableHead>
  );
}
