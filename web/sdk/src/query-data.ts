/* Written by hand from v2's `core/…/pages.py` until slice 25 brings these models to core and
   `make typegen` writes them into wire.gen.ts. */

/**
 * One string, or one per locale.
 */
export type LocalText =
  | string
  | {
      [k: string]: string | undefined;
    };
/**
 * Values over time: an `@query` operation's result for a chart.
 */
export interface SeriesData {
  kind: "series";
  series: Series[];
  times: number[];
  unit: string | null;
}
/**
 * One named line of a chart.
 */
export interface Series {
  name: string;
  values: (number | null)[];
}
/**
 * Rows keyed by column: an `@query` operation's result for a table.
 */
export interface TableData {
  columns: TableColumn[];
  kind: "table";
  rows: {
    [k: string]: string | number | null | undefined;
  }[];
}
/**
 * A table's column: the rows' `key`, its heading and its alignment.
 */
export interface TableColumn {
  align: "start" | "end";
  key: string;
  label: LocalText;
}
