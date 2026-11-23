// A query asked of the hub once per set of arguments: a media source's home shelves, an
// item's detail, a browsed or searched list. `reload` asks again (after marking an item
// watched) and keeps the old answer until the new one comes.
import { useCallback, useEffect, useState } from "react";
import type { MediaDetail, MediaItem, MediaPage, MediaSection, MediaSort } from "../api.gen";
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

/** Items of `media.browse` or `media.search`, a page at a time; `more` asks for the next
 * page while there is one; `reload` asks again for the page that failed (Retry), or else
 * from the first page, and keeps the items shown until the answer comes. */
export interface MediaList {
  items: MediaItem[];
  title: string | null;
  /** The items in the whole list, from the first page; null when the source does not know. */
  total: number | null;
  error: string | null;
  loading: boolean;
  more: (() => void) | null;
  reload(): void;
}

interface Pages {
  key: string;
  items: MediaItem[];
  title: string | null;
  total: number | null;
  next: string | null;
  error: string | null;
  loading: boolean;
}

type Args = Record<string, string | boolean | readonly string[]>;

function useMediaPages(op: string, args: Args | null): MediaList {
  const key = args ? JSON.stringify(args) : null;
  const [pages, setPages] = useState<Pages | null>(null);
  const [cursor, setCursor] = useState<{ key: string; at: string } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (key === null) return;
    // Another list's cursor: start this one from its first page.
    if (cursor && cursor.key !== key) {
      setCursor(null);
      return;
    }
    const at = cursor?.at ?? null;
    let alive = true;
    setPages((p) => (p?.key === key ? { ...p, loading: true, error: null } : { key, items: [], title: null, total: null, next: null, error: null, loading: true }));
    const ask = async () => {
      try {
        const page = (await hostState().query(op, { ...(JSON.parse(key) as Args), ...(at ? { cursor: at } : {}) })) as MediaPage;
        if (!alive) return;
        setPages((p) => {
          const later = at !== null && p?.key === key;
          return {
            key,
            items: later ? [...p.items, ...page.items] : page.items,
            // A later page may leave the title out.
            title: page.title ?? (later ? p.title : null),
            total: later ? p.total : (page.total ?? null),
            next: page.next ?? null,
            error: null,
            loading: false,
          };
        });
      } catch (err) {
        if (alive) setPages((p) => (p?.key === key ? { ...p, error: err instanceof Error ? err.message : String(err), loading: false } : p));
      }
    };
    void ask();
    return () => {
      alive = false;
    };
  }, [op, key, cursor, round]);

  const shown = pages?.key === key ? pages : null;
  const next = shown && !shown.loading ? shown.next : null;
  const more = useCallback(() => {
    if (key !== null && next) setCursor({ key, at: next });
  }, [key, next]);
  const failed = shown?.error != null;
  const reload = useCallback(() => {
    if (!failed) setCursor(null);
    setRound((r) => r + 1);
  }, [failed]);
  return {
    items: shown?.items ?? [],
    title: shown?.title ?? null,
    total: shown?.total ?? null,
    error: shown?.error ?? null,
    loading: key !== null && (shown?.loading ?? true),
    more: next ? more : null,
    reload,
  };
}

/** How `media.browse` lists a library or a folder; a source refuses any of them where it cannot. */
export interface BrowseOrder {
  sort?: MediaSort;
  /** The sort's own order the other way (Z to A, oldest first); with no sort, the source's own order. */
  reverse?: boolean;
  /** Only what was not watched. */
  unwatched?: boolean;
}

/** `media.browse` of a node (a library, a shelf, a series); no node, the source's top. */
export function useMediaBrowse(source: string, node: string | null, order: BrowseOrder = {}): MediaList {
  const args: Args = node ? { source, node } : { source };
  if (order.sort) args.sort = order.sort;
  if (order.reverse) args.reverse = true;
  if (order.unwatched) args.unwatched = true;
  return useMediaPages("media.browse", args);
}

/** `media.search`, of `kinds` only if given; no query, no call. */
export function useMediaSearch(source: string, query: string | null, kinds?: readonly MediaItem["kind"][]): MediaList {
  const args: Args | null = query ? { source, query } : null;
  if (args && kinds) args.kinds = kinds;
  return useMediaPages("media.search", args);
}
