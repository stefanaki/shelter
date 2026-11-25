// The foot of a list that loads a page at a time (docs/ui.md §6): the count ("120 of 1,432"),
// and "Load more" for the keyboard and the TV. The next page also loads by itself as the
// list's end comes within one screen of the view.
import { Button, formatNumber, useLocale } from "@shelter/sdk";
import { useEffect, useRef, type RefObject } from "react";
import { useMediaT } from "../messages";

export interface Paging {
  /** The next page, while there is one. */
  more?: (() => void) | null;
  /** A page is on its way. */
  loading?: boolean;
  /** The whole list's length for the count; null when the source does not know it. Left
   * out, no count. */
  total?: number | null;
}

export function ListFoot({
  shown,
  total,
  more,
  loading = false,
}: Paging & { shown: number }) {
  const t = useMediaT();
  const locale = useLocale();
  const end = useRef<HTMLDivElement | null>(null);
  useLoadNearEnd(end, more, loading, shown);
  const count =
    total === undefined || shown === 0
      ? null
      : total === null
        ? formatNumber(shown, locale)
        : t("media.count", {
            shown: formatNumber(shown, locale),
            total: formatNumber(total, locale),
          });
  if (count === null && !more) return null;
  return (
    <div className="flex flex-col items-center gap-2">
      {count ? (
        <span className="font-mono text-sm tabular-nums text-muted-foreground">
          {count}
        </span>
      ) : null}
      {more ? (
        <Button variant="outline" size="sm" disabled={loading} onClick={more}>
          {t("media.loadMore")}
        </Button>
      ) : null}
      <div ref={end} aria-hidden />
    </div>
  );
}

/** Calls `more` once `end` comes within one screen of its scroll region's view. */
function useLoadNearEnd(
  end: RefObject<HTMLElement | null>,
  more: (() => void) | null | undefined,
  loading: boolean,
  count: number,
): void {
  useEffect(() => {
    const el = end.current;
    if (!el || !more || loading || typeof IntersectionObserver === "undefined")
      return;
    // A new watch each time the list grows: its first report says whether the end is still near.
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        watch.disconnect();
        more();
      },
      { root: scrollRegionOf(el), rootMargin: "0px 0px 100% 0px" },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [end, more, loading, count]);
}

/** The nearest ancestor that scrolls vertically; none: the page's viewport. */
function scrollRegionOf(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const overflow = getComputedStyle(at).overflowY;
    if (overflow === "auto" || overflow === "scroll") return at;
  }
  return null;
}
