// An operation that reads, called over the hub's socket while the component is mounted and
// the page is visible, and again every `refresh` seconds when given. The hub keeps no
// history, so each call asks the plugin's backend (e.g. Prometheus).
import { useEffect, useState } from "react";
import { hostState } from "./host";

export interface QueryState<T> {
  /** The last good result, kept while a later call fails. */
  data: T | null;
  error: string | null;
  /** No result yet. */
  loading: boolean;
}

export interface QueryOptions {
  /** Seconds between calls; at least 5. Without it, the query is called once. */
  refresh?: number;
}

const MIN_REFRESH_S = 5;

/** No call while `target` is unset. New `args` call again; equal ones do not. */
export function useQuery(
  target: string | null | undefined,
  op: string,
  args: object,
  options: QueryOptions = {},
): QueryState<unknown> {
  const { refresh } = options;
  // One string, so a new but equal `args` object does not start over.
  const key = JSON.stringify([target ?? null, op, args]);
  const [state, setState] = useState<QueryState<unknown>>({
    data: null,
    error: null,
    loading: true,
  });

  useEffect(() => {
    const [target, op, args] = JSON.parse(key) as [
      string | null,
      string,
      object,
    ];
    setState({ data: null, error: null, loading: true });
    if (!target) return;
    let alive = true;
    let started = false;
    let latest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      clearTimeout(timer);
      if (document.visibilityState === "hidden") return; // resumes on visibilitychange
      started = true;
      // A load started later (the tab showing again) wins over this one.
      const mine = ++latest;
      const current = () => alive && mine === latest;
      try {
        const data = await hostState().query(target, op, args);
        if (!current()) return;
        setState({ data, error: null, loading: false });
      } catch (err) {
        if (!current()) return;
        const message = err instanceof Error ? err.message : String(err);
        setState((s) => ({ data: s.data, error: message, loading: false }));
      }
      if (current() && refresh !== undefined) {
        timer = setTimeout(
          () => void load(),
          Math.max(refresh, MIN_REFRESH_S) * 1000,
        );
      }
    };
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        (refresh !== undefined || !started)
      )
        void load();
    };

    void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, refresh]);

  return state;
}
