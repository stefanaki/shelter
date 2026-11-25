// Marks on the browser's history entries (docs/ui.md §8.1). Each entry names the plugin page
// it shows and how deep in that page it is, and has a key for the main column's scroll
// position. The marks live in `history.state`, so a reload keeps them: Back in a page goes
// back through history while the entry before is the same page, else to the place's parent
// in place of this entry (a link from outside, a new tab).
import { parseRoute } from "./router";

export interface Mark {
  key: string;
  /** The plugin page the entry shows; null for any other view. */
  page: string | null;
  /** How many entries of the same page come right before this one. */
  depth: number;
}

export interface HistoryMarks {
  /** The current entry's mark. */
  current(): Mark;
  subscribe(listener: () => void): () => void;
  /** Mark the current entry and each new one, until the returned function is called. */
  start(): () => void;
  /** Back within the page, else `fallback` (a hash) in place of this entry. */
  back(fallback: string): void;
  /** `hash` in place of this entry, at its depth and scroll position. */
  replace(hash: string): void;
}

const FIELD = "shelter";

function markOf(state: unknown): Mark | null {
  if (typeof state !== "object" || state === null || !(FIELD in state))
    return null;
  const mark = (state as Record<string, unknown>)[FIELD];
  if (typeof mark !== "object" || mark === null) return null;
  const { key, page, depth } = mark as Record<string, unknown>;
  if (
    typeof key !== "string" ||
    typeof depth !== "number" ||
    !(typeof page === "string" || page === null)
  )
    return null;
  return { key, page, depth };
}

function pageOf(hash: string): string | null {
  const route = parseRoute(hash);
  return route.name === "page" ? route.id : null;
}

// Not `crypto.randomUUID`: a hub on the LAN is not a secure origin.
const newKey = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function historyMarks(win: Window = window): HistoryMarks {
  const listeners = new Set<() => void>();
  let mark: Mark = markOf(win.history.state) ?? {
    key: newKey(),
    page: pageOf(win.location.hash),
    depth: 0,
  };
  // A Back that left for the entry before: a second one waits for it to arrive.
  let leaving = false;

  const write = (next: Mark, url?: string) => {
    const state: unknown = win.history.state;
    const kept = typeof state === "object" && state !== null ? state : {};
    win.history.replaceState({ ...kept, [FIELD]: next }, "", url);
  };
  const become = (next: Mark) => {
    leaving = false;
    if (next.key === mark.key) return;
    mark = next;
    for (const listener of listeners) listener();
  };
  // A new entry has no mark yet: it follows the one the shell was on. Only `hashchange`, the
  // router's event: on `popstate` the route is still the old one, so the key and the view
  // would change apart.
  const arrived = () => {
    const found = markOf(win.history.state);
    if (found) return become(found);
    const page = pageOf(win.location.hash);
    const next = {
      key: newKey(),
      page,
      depth: page !== null && mark.page === page ? mark.depth + 1 : 0,
    };
    write(next);
    become(next);
  };

  /** `hash` in place of this entry, under `next`. */
  const put = (hash: string, next: Mark) => {
    const oldURL = win.location.href;
    write(next, hash);
    become(markOf(win.history.state)!);
    // `replaceState` fires no event, and the router follows the hash through this one.
    win.dispatchEvent(
      new HashChangeEvent("hashchange", { oldURL, newURL: win.location.href }),
    );
  };

  return {
    current: () => mark,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (!markOf(win.history.state)) write(mark);
      // Every traversal fires `popstate`, also one that lands on the same hash.
      const landed = () => {
        leaving = false;
      };
      win.addEventListener("hashchange", arrived);
      win.addEventListener("popstate", landed);
      return () => {
        win.removeEventListener("hashchange", arrived);
        win.removeEventListener("popstate", landed);
      };
    },
    back(fallback) {
      if (leaving) return;
      if (mark.depth > 0) {
        leaving = true;
        return win.history.back();
      }
      put(fallback, { key: newKey(), page: pageOf(fallback), depth: 0 });
    },
    replace(hash) {
      // Another view of the same place keeps the entry's key, so its scroll position.
      const page = pageOf(hash);
      put(hash, page === mark.page ? mark : { key: newKey(), page, depth: 0 });
    },
  };
}
