// A query's `TableData` in a titled card. Off the TV the table scrolls inside its own area,
// both ways, so a long or wide table never moves the page. On the TV the page scrolls,
// since the remote cannot reach a scroll area, so a table there must fit its width.
import type { TableColumn, TableData } from "../../api.gen";
import { useSurface } from "../../hooks";
import { formatNumber, text, useLocale } from "../../i18n";
import type { SourceState } from "../../source";
import { cn } from "../../lib/utils";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { QueryCard } from "./QueryCard";

export interface DataTableProps {
  title: string;
  /** `useDataSource` with `kind: "table"`, or fixed data. */
  source: SourceState<TableData>;
  /** Shown when there are no rows. */
  empty?: string;
}

export function DataTable({ title, source, empty }: DataTableProps) {
  const tv = useSurface() === "tv";
  return (
    <QueryCard title={title} source={source} empty={empty} isEmpty={(d) => d.rows.length === 0}>
      {(data) =>
        tv ? (
          <Rows data={data} />
        ) : (
          // Radix sizes the viewport to the root, so the cap goes on the viewport.
          <ScrollArea className="[&>[data-radix-scroll-area-viewport]]:max-h-96">
            <Rows data={data} />
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        )
      }
    </QueryCard>
  );
}

/** Text longer than this wraps, in a column at least 16rem wide; the rest keep to one line. */
const LONG_TEXT = 40;

function Rows({ data }: { data: TableData }) {
  const locale = useLocale();
  const end = (c: TableColumn) => c.align === "end" && "text-right";
  const long = new Set(
    data.columns.filter((c) => data.rows.some((r) => String(r[c.key] ?? "").length > LONG_TEXT)).map((c) => c.key),
  );
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {data.columns.map((c) => (
            <TableHead key={c.key} className={cn("whitespace-nowrap", end(c))}>
              {text(c.label, locale)}
            </TableHead>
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
                  className={cn(end(c), long.has(c.key) ? "min-w-64" : "whitespace-nowrap", typeof v === "number" && "tabular-nums")}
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
