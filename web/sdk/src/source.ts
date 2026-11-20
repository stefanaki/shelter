// Data for charts and tables: a page's `@query`, called over the hub's socket and again every
// `refresh` seconds while on screen and the page is visible. The hub keeps no history, so
// each call asks the plugin's backend (e.g. Prometheus).
import { useEffect, useState } from "react";
import type { SeriesData, TableData } from "./api.gen";
import { hostState } from "./host";

export type QueryData = SeriesData | TableData;

export interface SourceState<T> {
  data: T | null; // the last good result, kept while a later call fails
  error: string | null;
  loading: boolean; // no result yet
}

export interface DataSource<K extends QueryData["kind"]> {
  /** The page's connection (`PageOut.connection`): its plugin may run several. Unset
   * (with `query`) while the page has not arrived: no call until it has. */
  connection: string | undefined;
  /** The query's operation id, one of the page's `queries`. */
  query: string | undefined;
  args?: Record<string, unknown>;
  /** Seconds between calls; at least 5. */
  refresh: number;
  kind: K;
}

const MIN_REFRESH_S = 5;

export function useSource<K extends QueryData["kind"]>(
  source: DataSource<K>,
): SourceState<Extract<QueryData, { kind: K }>> {
  type T = Extract<QueryData, { kind: K }>;
  const { refresh, kind } = source;
  // One string, so a new but equal `args` object does not start over.
  const key = JSON.stringify([source.query, source.connection, source.args ?? {}]);
  const [state, setState] = useState<SourceState<T>>({ data: null, error: null, loading: true });

  useEffect(() => {
    const [op, connection, args] = JSON.parse(key) as [
      string | null,
      string | null,
      Record<string, unknown>,
    ];
    setState({ data: null, error: null, loading: true });
    if (!op || !connection) return;
    let alive = true;
    let latest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      clearTimeout(timer);
      if (document.visibilityState === "hidden") return; // resumes on visibilitychange
      // A load started later (the tab showing again) wins over this one.
      const mine = ++latest;
      const current = () => alive && mine === latest;
      try {
        const data: unknown = await hostState().query(op, { ...args, connection });
        if (!current()) return;
        const got =
          data === null ? "null" : typeof data === "object" && "kind" in data ? String(data.kind) : typeof data;
        if (got !== kind) throw new Error(`expected ${kind} data, got ${got}`);
        setState({ data: data as T, error: null, loading: false });
      } catch (err) {
        if (!current()) return;
        const message = err instanceof Error ? err.message : String(err);
        setState((s) => ({ data: s.data, error: message, loading: false }));
      }
      if (current()) timer = setTimeout(() => void load(), Math.max(refresh, MIN_REFRESH_S) * 1000);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };

    void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, refresh, kind]);

  return state;
}
