// Places in the library's page (its `PageRoute.path`, docs/ui.md §10.2): [] is Home;
// ["library", id, sort?, "reverse"?, "unwatched"?] a library; ["search", text, kind?] a
// search's results; ["item", id, season?] an item's detail; ["browse", id] a folder or a shelf.
import type { BrowseOrder, MediaItem } from "@shelter/media";
import { usePageRoute, type Crumb } from "@shelter/sdk";
import { createContext, useContext } from "react";

type MediaSort = NonNullable<BrowseOrder["sort"]>;

/** How a library place lists it: `useMediaBrowse`'s order, each part set. */
export type LibraryOrder = Required<BrowseOrder> & { sort: MediaSort };

/** The page's id, as `vite.config.ts` lists it. */
export const LIBRARY_PAGE = "library";

export const SORTS: readonly MediaSort[] = [
  "title",
  "added",
  "released",
  "rating",
];
const REVERSE = "reverse";
const UNWATCHED = "unwatched";

/** The source the page shows, for the parts it does not pass it to (the search's hits). */
export const SourceContext = createContext("");

export const isLibrary = (id: string) => id.includes(":view:");

/** Where opening an item goes: a library, an item's detail, or a folder browsed. */
export function placeOf(item: MediaItem): string[] {
  return nodePlace(item.id);
}

/** Where a shelf's "See all" goes: a library newest first, else the shelf browsed. */
export function morePlace(node: string): string[] {
  return isLibrary(node)
    ? libraryPlace(node, { sort: "added" })
    : ["browse", node];
}

function nodePlace(id: string): string[] {
  if (isLibrary(id)) return ["library", id];
  return id.includes(":item:") ? ["item", id] : ["browse", id];
}

export function libraryPlace(
  id: string,
  { sort = "title", reverse, unwatched }: Partial<LibraryOrder>,
): string[] {
  return [
    "library",
    id,
    ...(sort === "title" ? [] : [sort]),
    ...(reverse ? [REVERSE] : []),
    ...(unwatched ? [UNWATCHED] : []),
  ];
}

/** A library place's order, from the parts after its id. */
export function orderOf(parts: readonly string[]): LibraryOrder {
  return {
    sort: SORTS.find((s) => parts.includes(s)) ?? "title",
    reverse: parts.includes(REVERSE),
    unwatched: parts.includes(UNWATCHED),
  };
}

/** The way to an item: its parents (library, series, season), then the item. */
export function crumbsOf(
  parents: readonly MediaItem[],
  item: MediaItem,
): Crumb[] {
  return [
    ...parents.map((p) => ({ label: p.title, path: placeOf(p) })),
    { label: item.title, path: ["item", item.id] },
  ];
}

export function useOpen(): (item: MediaItem) => void {
  const route = usePageRoute();
  return (item) => route.navigate(placeOf(item));
}

export function useSource(): string {
  return useContext(SourceContext);
}
