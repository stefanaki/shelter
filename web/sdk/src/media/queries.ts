// A query asked of the hub once per set of arguments: a media source's home shelves, an
// item's detail, a search. `reload` asks again (after marking an item watched) and keeps the
// old answer until the new one comes.
import { useCallback, useEffect, useState } from "react";
import type { MediaDetail, MediaSection } from "../api.gen";
import { hostState } from "../host";
import type { SourceState } from "../source";

export type MediaQuery<T> = SourceState<T> & { reload(): void };

/** The answer of query `op`; no `args`, no call. */
export function useHubQuery<T>(op: string, args: Record<string, unknown> | null): MediaQuery<T> {
  // One string, so a new but equal `args` object does not ask again.
  const key = args ? JSON.stringify(args) : null;
  const [state, setState] = useState<SourceState<T> & { key: string | null }>({ key, data: null, error: null, loading: key !== null });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((r) => r + 1), []);

  useEffect(() => {
    if (key === null) return;
    let alive = true;
    const ask = async () => {
      try {
        const data = (await hostState().query(op, JSON.parse(key) as Record<string, unknown>)) as T;
        if (alive) setState({ key, data, error: null, loading: false });
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        if (alive) setState((s) => ({ key, data: s.key === key ? s.data : null, error, loading: false }));
      }
    };
    void ask();
    return () => {
      alive = false;
    };
  }, [op, key, round]);

  // An answer for another source or item is not shown, not even for one render.
  if (state.key !== key) return { data: null, error: null, loading: key !== null, reload };
  return { data: state.data, error: state.error, loading: state.loading, reload };
}

/** `media.home`: the source's shelves (Continue watching, Recently played, …). */
export function useMediaHome(source: string): MediaQuery<MediaSection[]> {
  return useHubQuery("media.home", { source });
}

/** `media.detail` of one item; no item, no call. */
export function useMediaDetail(source: string, item: string | null): MediaQuery<MediaDetail> {
  return useHubQuery("media.detail", item ? { source, item } : null);
}
