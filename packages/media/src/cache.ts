// The lists a page loaded (docs/ui.md §8.1): the pages of each `media.library.browse` and
// `media.library.search` list, so a list the person comes back to shows at once at the length
// it had.
import { createContext } from "react";
import type { MediaItem } from "./types.gen";

/** A list as far as it was loaded. */
export interface CachedList {
  items: MediaItem[];
  title: string | null;
  total: number | null;
  /** The cursor of the page after the last one loaded; null at the list's end. */
  next: string | null;
}

export const LIST_CACHE_SIZE = 20;
export const LIST_CACHE_MS = 5 * 60 * 1000;

/** The last `size` lists used, each for `ms` after it was loaded. */
export class ListCache {
  private readonly lists = new Map<string, { list: CachedList; at: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly size = LIST_CACHE_SIZE,
    private readonly ms = LIST_CACHE_MS,
  ) {}

  get(key: string): CachedList | null {
    const hit = this.lists.get(key);
    if (!hit) return null;
    this.lists.delete(key);
    if (this.now() - hit.at > this.ms) return null;
    this.lists.set(key, hit);
    return hit.list;
  }

  /** As `get`, but leaves the order and the expired lists as they are: for a render. */
  peek(key: string): CachedList | null {
    const hit = this.lists.get(key);
    return hit && this.now() - hit.at <= this.ms ? hit.list : null;
  }

  set(key: string, list: CachedList): void {
    this.lists.delete(key);
    this.lists.set(key, { list, at: this.now() });
    for (const old of this.lists.keys()) {
      if (this.lists.size <= this.size) break;
      this.lists.delete(old);
    }
  }

  drop(key: string): void {
    this.lists.delete(key);
  }
}

/** The page's list cache, which the shell gives each page; none outside a page. */
export const ListCacheContext = createContext<ListCache | null>(null);
