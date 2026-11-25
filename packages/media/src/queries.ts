// Queries of the hub asked once per set of arguments (a library's home shelves, an item's
// detail, a player's queue), and a library's browsed or searched list, a page at a time.
// `reload` asks again (after marking an item watched) and keeps the old answer until the new
// one comes.
import { hostState } from "@shelter/sdk";
import { useCallback, useContext, useEffect, useState } from "react";
import { ListCacheContext, type CachedList, type ListCache } from "./cache";
import { media } from "./operations";
import type {
  MediaDetail,
  MediaItem,
  MediaLibraryBrowseArgs,
  MediaLibrarySearchArgs,
  MediaOperations,
  MediaSection,
} from "./types.gen";

export interface MediaQuery<T> {
  data: T | null;
  error: string | null;
  /** No answer yet. */
  loading: boolean;
  reload(): void;
}

type MediaOp = keyof MediaOperations & string;

/** The answer of `target`'s media query `op`, typed by `MediaOperations`; no `args`, no call. */
export function useHubQuery<Op extends MediaOp>(
  target: string,
  op: Op,
  args: MediaOperations[Op]["args"] | null,
): MediaQuery<MediaOperations[Op]["result"]>;
/** A plugin's own query (a queue), whose result `T` the operation declares. A media
 * operation takes the typed form above. */
export function useHubQuery<T, Op extends string = string>(
  target: string,
  op: Op extends MediaOp ? never : Op,
  args: object | null,
): MediaQuery<T>;
export function useHubQuery<T>(
  target: string,
  op: string,
  args: object | null,
): MediaQuery<T> {
  // One string, so a new but equal `args` object does not ask again.
  const key = args ? JSON.stringify([target, args]) : null;
  const [state, setState] = useState<{
    key: string | null;
    data: T | null;
    error: string | null;
    loading: boolean;
  }>({
    key,
    data: null,
    error: null,
    loading: key !== null,
  });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((r) => r + 1), []);

  useEffect(() => {
    if (key === null) return;
    let alive = true;
    const [to, sent] = JSON.parse(key) as [string, object];
    // The socket carries JSON; the operation declares what it returns.
    void hostState()
      .query(to, op, sent)
      .then(
        (data) => {
          if (alive)
            setState({ key, data: data as T, error: null, loading: false });
        },
        (err: unknown) => {
          const error = err instanceof Error ? err.message : String(err);
          if (alive)
            setState((s) => ({
              key,
              data: s.key === key ? s.data : null,
              error,
              loading: false,
            }));
        },
      );
    return () => {
      alive = false;
    };
  }, [op, key, round]);

  // An answer for another library or item is not shown, not even for one render.
  if (state.key !== key)
    return { data: null, error: null, loading: key !== null, reload };
  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    reload,
  };
}

/** `media.library.home`: the library's shelves (Continue watching, Recently played, …). */
export function useMediaHome(library: string): MediaQuery<MediaSection[]> {
  const args: MediaOperations["media.library.home"]["args"] = {};
  return useHubQuery(library, "media.library.home", args);
}

/** `media.library.detail` of one item; no item, no call. */
export function useMediaDetail(
  library: string,
  item: string | null,
): MediaQuery<MediaDetail> {
  const args: MediaOperations["media.library.detail"]["args"] | null = item
    ? { item }
    : null;
  return useHubQuery(library, "media.library.detail", args);
}

/** Items of `media.library.browse` or `media.library.search`, a page at a time; `more` asks
 * for the next page while there is one and none failed; `reload` asks again for the page that failed
 * (Retry), or else from the first page, and keeps the items shown until the answer comes.
 * Inside a page, a list it loaded in the last minutes shows at once from the page's cache,
 * with no call; `reload` drops it from there. */
export interface MediaList {
  items: MediaItem[];
  title: string | null;
  /** The items in the whole list, from the first page; null when the library does not know. */
  total: number | null;
  error: string | null;
  loading: boolean;
  more: (() => void) | null;
  reload(): void;
}

interface Pages extends CachedList {
  key: string;
  error: string | null;
  loading: boolean;
  /** Its last page came from the hub and is not in the page's cache yet. */
  fresh: boolean;
}

type PagedOp = "media.library.browse" | "media.library.search";
type PagedArgs = MediaLibraryBrowseArgs | MediaLibrarySearchArgs;

function cached(
  cache: ListCache | null,
  op: PagedOp,
  key: string | null,
  read: "get" | "peek" = "get",
): Pages | null {
  const hit = key === null ? null : cache?.[read](`${op} ${key}`);
  return hit && key !== null
    ? { key, ...hit, error: null, loading: false, fresh: false }
    : null;
}

function useMediaPages(
  library: string,
  op: PagedOp,
  args: PagedArgs | null,
): MediaList {
  const key = args ? JSON.stringify([library, args]) : null;
  const cache = useContext(ListCacheContext);
  const [pages, setPages] = useState<Pages | null>(() =>
    cached(cache, op, key),
  );
  const [cursor, setCursor] = useState<{ key: string; at: string } | null>(
    null,
  );
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (key === null) return;
    // Another list's cursor: start this one from its first page.
    if (cursor && cursor.key !== key) {
      setCursor(null);
      return;
    }
    const at = cursor?.at ?? null;
    const hit = at === null ? cached(cache, op, key) : null;
    if (hit) {
      setPages((p) => (p?.key === key ? p : hit));
      return;
    }
    let alive = true;
    setPages((p) =>
      p?.key === key
        ? { ...p, loading: true, error: null, fresh: false }
        : {
            key,
            items: [],
            title: null,
            total: null,
            next: null,
            error: null,
            loading: true,
            fresh: false,
          },
    );
    const ask = async () => {
      try {
        const [target, sent] = JSON.parse(key) as [string, PagedArgs];
        const page = await media.query(
          target,
          op,
          at ? { ...sent, cursor: at } : sent,
        );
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
            fresh: true,
          };
        });
      } catch (err) {
        if (alive)
          setPages((p) =>
            p?.key === key
              ? {
                  ...p,
                  error: err instanceof Error ? err.message : String(err),
                  loading: false,
                  fresh: false,
                }
              : p,
          );
      }
    };
    void ask();
    return () => {
      alive = false;
    };
  }, [cache, op, key, cursor, round]);

  useEffect(() => {
    if (cache && pages?.fresh)
      cache.set(`${op} ${pages.key}`, {
        items: pages.items,
        title: pages.title,
        total: pages.total,
        next: pages.next,
      });
  }, [cache, op, pages]);

  // Another list that the page loaded before shows at once.
  const shown = pages?.key === key ? pages : cached(cache, op, key, "peek");
  // After a failed page, `reload` asks for it again: a list paged as it scrolls would ask in a loop.
  const next =
    shown && !shown.loading && shown.error === null ? shown.next : null;
  const more = useCallback(() => {
    if (key !== null && next) setCursor({ key, at: next });
  }, [key, next]);
  const failed = shown?.error != null;
  const reload = useCallback(() => {
    if (key !== null) cache?.drop(`${op} ${key}`);
    if (!failed) setCursor(null);
    setRound((r) => r + 1);
  }, [cache, op, key, failed]);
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

/** How `media.library.browse` lists a library or a folder; a library refuses any of them
 * where it cannot. */
export interface BrowseOrder {
  sort?: MediaLibraryBrowseArgs["sort"];
  /** The sort's own order the other way (Z to A, oldest first); with no sort, the library's
   * own order. */
  reverse?: boolean;
  /** Only what was not watched. */
  unwatched?: boolean;
}

/** `media.library.browse` of a node (a library's view, a shelf, a series); no node, the
 * library's top. */
export function useMediaBrowse(
  library: string,
  node: string | null,
  order: BrowseOrder = {},
): MediaList {
  const args: MediaLibraryBrowseArgs = node ? { node } : {};
  if (order.sort) args.sort = order.sort;
  if (order.reverse) args.reverse = true;
  if (order.unwatched) args.unwatched = true;
  return useMediaPages(library, "media.library.browse", args);
}

/** `media.library.search`, of `kinds` only if given; no query, no call. */
export function useMediaSearch(
  library: string,
  query: string | null,
  kinds?: readonly MediaItem["kind"][],
): MediaList {
  const args: MediaLibrarySearchArgs | null = query ? { query } : null;
  if (args && kinds) args.kinds = [...kinds];
  return useMediaPages(library, "media.library.search", args);
}
