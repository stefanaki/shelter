import { media, type BrowseOrder, type MediaItem } from "@shelter/media";
import { hostState, usePageRoute, type Crumb } from "@shelter/sdk";
import { createContext, useContext } from "react";
import { useT } from "./i18n";

type MediaSort = NonNullable<BrowseOrder["sort"]>;

export type LibraryOrder = Required<BrowseOrder> & { sort: MediaSort };

export const LIBRARY_PAGE = "library";

export const SORTS: readonly MediaSort[] = [
  "title",
  "added",
  "released",
  "rating",
];
const REVERSE = "reverse";
const UNWATCHED = "unwatched";

export const SourceContext = createContext("");
/** The player the page's picker chose, which every Play plays on. */
export const PlayerContext = createContext<string | null>(null);

export const isLibrary = (id: string) => id.includes(":view:");

export function placeOf(item: MediaItem): string[] {
  return nodePlace(item.id);
}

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

export function orderOf(parts: readonly string[]): LibraryOrder {
  return {
    sort: SORTS.find((s) => parts.includes(s)) ?? "title",
    reverse: parts.includes(REVERSE),
    unwatched: parts.includes(UNWATCHED),
  };
}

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

/** Plays an item on the chosen player, from where it was left unless `resume` is false.
 * With no player chosen, it says to choose one: a click never goes unanswered (U23). */
export function usePlay(): (item: MediaItem, resume?: boolean) => void {
  const t = useT();
  const player = useContext(PlayerContext);
  return (item, resume = true) => {
    if (!player) {
      hostState().notify(t("jf.noPlayer"));
      return;
    }
    void media
      .call(player, "media.player.play", { item: item.id, resume })
      .catch(() => undefined);
  };
}
