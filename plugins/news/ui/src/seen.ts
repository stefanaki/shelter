// What this device has read, and what of each group it has shown: per-device conveniences, in
// localStorage. Without storage (a private window) nothing is dimmed and nothing is new.
import { stateOf, type Entity } from "@shelter/sdk";
import { useEffect, useState } from "react";
import type { Article, FeedState } from "./types.gen";

const KEY = "shelter.news";
const CHANGED = "shelter-news-seen";
const MAX_READ = 500; // links; older ones fall off

export interface Seen {
  /** Links opened on this device, newest first. */
  read: string[];
  /** Entity id -> the newest `first_seen` (hub time) this device has shown of the group. */
  shown: Record<string, number>;
}

/** What a list marks: the links opened on this device, and the links that are new. */
export interface Marks {
  read: ReadonlySet<string>;
  fresh: ReadonlySet<string>;
}

const NONE: Seen = Object.freeze({ read: [], shown: {} });

function load(): Seen {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
      read?: unknown;
      shown?: unknown;
    } | null;
    const read = Array.isArray(stored?.read)
      ? stored.read.filter((l): l is string => typeof l === "string")
      : [];
    const shown =
      typeof stored?.shown === "object" && stored.shown ? stored.shown : {};
    const times = Object.entries(shown).filter(
      (e): e is [string, number] =>
        typeof e[1] === "number" && Number.isFinite(e[1]),
    );
    return { read, shown: Object.fromEntries(times) };
  } catch {
    return NONE;
  }
}

function save(change: (seen: Seen) => Seen): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(change(load())));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function markRead(link: string): void {
  save((s) =>
    s.read.includes(link)
      ? s
      : { ...s, read: [link, ...s.read].slice(0, MAX_READ) },
  );
}

const timeOf = (a: Article) => a.first_seen ?? a.published ?? 0;

/** The device's record, kept current as it changes here or in another tab. */
export function useSeen(): Seen {
  const [seen, setSeen] = useState(load);
  useEffect(() => {
    const sync = () => setSeen(load());
    window.addEventListener(CHANGED, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGED, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return seen;
}

/** The record as it was when the view opened, so its dots stay until the person leaves.
 * Showing `groups` records the newest item of each, also of items that arrive meanwhile. */
export function useShowing(groups: Entity[]): Record<string, number> {
  const [before] = useState(() => load().shown);
  const newest = groups.flatMap((g) => {
    const items = stateOf<FeedState>(g)?.items ?? [];
    return items.length
      ? [[g.id, Math.max(...items.map(timeOf))] as const]
      : [];
  });
  const key = JSON.stringify(newest);
  useEffect(() => {
    const shown = JSON.parse(key) as [string, number][];
    if (!shown.length) return;
    save((s) => ({
      ...s,
      shown: {
        ...s.shown,
        ...Object.fromEntries(
          shown.map(([id, t]) => [id, Math.max(t, s.shown[id] ?? 0)]),
        ),
      },
    }));
  }, [key]);
  return before;
}

/** What `groups`' rows mark: the links read on this device, and the unread items newer than
 * the newest this device had shown of their group (`before`). A group never shown here has
 * nothing new. */
export function marksOf(
  groups: Entity[],
  before: Record<string, number>,
  seen: Seen,
): Marks {
  const read = new Set(seen.read);
  const fresh = new Set<string>();
  for (const g of groups) {
    const shown = before[g.id];
    if (shown === undefined) continue;
    for (const a of stateOf<FeedState>(g)?.items ?? [])
      if (timeOf(a) > shown && !read.has(a.link)) fresh.add(a.link);
  }
  return { read, fresh };
}
