// Data sources (charts, tables): fetched from `GET /api/data/{id}` and refetched every
// `refresh` seconds while on screen and the page is visible. The hub keeps no history,
// so each fetch asks the plugin's backend (e.g. Prometheus).
import { useEffect, useState } from "react";
import type { DataOut } from "./api.gen";
import { ApiFailure, http } from "./http";

export interface SourceState<T> {
  data: T | null; // the last good result, kept while a refetch fails
  error: string | null;
  loading: boolean; // no result yet
}

export function sourceUrl(source: string, params: Record<string, unknown>): string {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined) query.set(k, String(v));
  }
  const qs = query.toString();
  return `/api/data/${encodeURIComponent(source)}${qs ? `?${qs}` : ""}`;
}

export function useSource<K extends DataOut["kind"]>(
  source: string,
  params: Record<string, unknown>,
  refreshSeconds: number,
  kind: K,
): SourceState<Extract<DataOut, { kind: K }>> {
  type T = Extract<DataOut, { kind: K }>;
  const url = sourceUrl(source, params);
  const [state, setState] = useState<SourceState<T>>({ data: null, error: null, loading: true });

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ data: null, error: null, loading: true });

    const load = async () => {
      clearTimeout(timer);
      if (document.visibilityState === "hidden") return; // resumes on visibilitychange
      try {
        const data = await http.get<DataOut>(url);
        if (!alive) return;
        if (data.kind !== kind) throw new Error(`expected ${kind} data, got ${data.kind}`);
        setState({ data: data as T, error: null, loading: false });
      } catch (err) {
        if (!alive) return;
        const message = err instanceof ApiFailure || err instanceof Error ? err.message : String(err);
        setState((s) => ({ data: s.data, error: message, loading: false }));
      }
      if (alive) timer = setTimeout(() => void load(), Math.max(refreshSeconds, 5) * 1000);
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
  }, [url, refreshSeconds, kind]);

  return state;
}
