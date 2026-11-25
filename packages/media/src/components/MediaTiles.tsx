// Media items as tiles of artwork and title: a horizontal shelf (`MediaRow`) or a grid that
// fills its rows (`MediaGrid`), with skeletons in place of what loads. A tile reports its
// item; the page decides what opening it means.
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import {
  Button,
  cn,
  FOCUS_RING,
  IconButton,
  ScrollArea,
  ScrollBar,
  useMediaQuery,
} from "@shelter/sdk";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useMediaT } from "../messages";
import type { MediaItem } from "../types.gen";
import {
  ART_WIDTH,
  MediaArt,
  shapeOf,
  type ArtShape,
  type ArtSize,
} from "./MediaArt";
import { ListFoot, type Paging } from "./paging";
import { TileSkeleton } from "./skeletons";

interface TilesProps {
  items: readonly MediaItem[];
  onSelect(item: MediaItem): void;
  /** One shape for every tile; by default the first item's kind chooses it. */
  shape?: ArtShape;
  size?: ArtSize;
  /** What each tile draws over its artwork (`MediaArt`'s `overlay`). */
  overlay?(item: MediaItem): ReactNode;
}

export function MediaTile({
  item,
  shape = shapeOf(item.kind),
  size = "md",
  fill,
  onSelect,
  overlay,
}: {
  item: MediaItem;
  shape?: ArtShape;
  size?: ArtSize;
  /** Take the cell's width, as in a grid, in place of the size's. */
  fill?: boolean;
  onSelect(item: MediaItem): void;
  overlay?(item: MediaItem): ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={cn(
        "flex min-w-0 shrink-0 flex-col gap-1.5 rounded-lg text-left",
        fill ? "w-full" : ART_WIDTH[shape][size],
        FOCUS_RING,
      )}
    >
      <MediaArt
        item={item}
        shape={shape}
        size={size}
        fill={fill}
        overlay={overlay?.(item)}
      />
      <span className="flex w-full min-w-0 flex-col">
        <span className="truncate text-sm font-medium">{item.title}</span>
        {item.subtitle ? (
          <span className="truncate text-xs text-muted-foreground">
            {item.subtitle}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function tileShape(
  items: readonly MediaItem[],
  shape: ArtShape | undefined,
): ArtShape {
  return shape ?? shapeOf(items[0]?.kind ?? "track");
}

// A fine pointer scrolls a shelf with buttons; a finger swipes it.
const SHELF_BUTTONS = "(min-width: 768px) and (pointer: fine)";

/** A titled shelf that scrolls sideways (docs/ui.md §5); `onMore` ("See all") browses the
 * rest. From `md`, with a fine pointer, back and forward buttons scroll it by its width while
 * it holds more than it shows. */
export function MediaRow({
  title,
  onMore,
  items,
  onSelect,
  shape,
  size = "md",
  overlay,
}: TilesProps & { title?: ReactNode; onMore?(): void }) {
  const t = useMediaT();
  const each = tileShape(items, shape);
  const buttons = useMediaQuery(SHELF_BUTTONS);
  const shelf = useRef<HTMLDivElement | null>(null);
  const ends = useShelfEnds(shelf, items.length);
  const scrolls = buttons && !(ends.start && ends.end);
  const scroll = (by: 1 | -1) => {
    const view = viewportOf(shelf.current);
    view?.scrollBy({
      left: by * view.clientWidth,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  };
  return (
    <section className="flex min-w-0 flex-col gap-2" data-media-row>
      {title || onMore || scrolls ? (
        <div className="flex min-w-0 items-center justify-between gap-2">
          {title ? (
            <h2 className="truncate text-base font-medium">{title}</h2>
          ) : (
            <span />
          )}
          <div className="flex shrink-0 items-center gap-0.5">
            {onMore ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground"
                onClick={onMore}
              >
                {t("media.seeAll")}
              </Button>
            ) : null}
            {scrolls ? (
              <>
                <IconButton
                  icon={CaretLeftIcon}
                  label={t("media.scrollBack")}
                  size="sm"
                  disabled={ends.start}
                  onClick={() => scroll(-1)}
                />
                <IconButton
                  icon={CaretRightIcon}
                  label={t("media.scrollOn")}
                  size="sm"
                  disabled={ends.end}
                  onClick={() => scroll(1)}
                />
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      <ScrollArea ref={shelf} className="min-w-0">
        {/* Room for the focus ring and the scrollbar under the tiles. */}
        <div className="flex gap-3 p-1 pb-4">
          {items.map((item) => (
            <MediaTile
              key={item.id}
              item={item}
              shape={each}
              size={size}
              onSelect={onSelect}
              overlay={overlay}
            />
          ))}
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </section>
  );
}

function viewportOf(root: HTMLElement | null): HTMLElement | null {
  return (
    root?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]") ??
    null
  );
}

/** Whether the shelf is at its start and at its end, as it scrolls and resizes. */
function useShelfEnds(
  shelf: RefObject<HTMLElement | null>,
  count: number,
): { start: boolean; end: boolean } {
  const [ends, setEnds] = useState({ start: true, end: true });
  useLayoutEffect(() => {
    const view = viewportOf(shelf.current);
    if (!view) return;
    const measure = () => {
      const start = view.scrollLeft <= 1;
      const end = view.scrollLeft + view.clientWidth >= view.scrollWidth - 1;
      setEnds((e) => (e.start === start && e.end === end ? e : { start, end }));
    };
    measure();
    view.addEventListener("scroll", measure, { passive: true });
    const watch = new ResizeObserver(measure);
    watch.observe(view);
    return () => {
      view.removeEventListener("scroll", measure);
      watch.disconnect();
    };
  }, [shelf, count]);
  return ends;
}

const GRID: Record<ArtShape, Record<ArtSize, string>> = {
  poster: {
    xs: "grid-fill-16",
    sm: "grid-fill-16",
    md: "grid-fill-24 md:grid-fill-32",
    lg: "grid-fill-32 md:grid-fill-40",
  },
  // Three columns on a phone; wider cells from md.
  square: {
    xs: "grid-fill-16",
    sm: "grid-fill-16",
    md: "grid-fill-24 md:grid-fill-28",
    lg: "grid-fill-28 md:grid-fill-40",
  },
  wide: {
    xs: "grid-fill-36",
    sm: "grid-fill-36",
    md: "grid-fill-40 md:grid-fill-64",
    lg: "grid-fill-64 md:grid-fill-80",
  },
};

/** `more` is asked as the end comes within a screen, and by "Load more"; while `loading`,
 * skeletons fill the last row and one more (three rows while the grid is empty). */
export type MediaGridProps = TilesProps & Paging;

/** Tiles in as many columns as fit at the tile's width, each art filling its cell. */
export function MediaGrid({
  items,
  onSelect,
  shape,
  size = "md",
  overlay,
  more,
  loading = false,
  total,
}: MediaGridProps) {
  const each = tileShape(items, shape);
  const grid = useRef<HTMLDivElement | null>(null);
  const columns = useColumns(grid);
  const room = items.length % columns;
  const skeletons = !loading
    ? 0
    : items.length === 0
      ? columns * 3
      : (room ? columns - room : 0) + columns;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        ref={grid}
        aria-busy={loading}
        className={cn("grid min-w-0 gap-x-3 gap-y-4", GRID[each][size])}
      >
        {items.map((item) => (
          <MediaTile
            key={item.id}
            item={item}
            shape={each}
            size={size}
            fill
            onSelect={onSelect}
            overlay={overlay}
          />
        ))}
        {Array.from({ length: skeletons }, (_, i) => (
          <TileSkeleton key={i} shape={each} size={size} fill />
        ))}
      </div>
      <ListFoot
        shown={items.length}
        total={total}
        more={more}
        loading={loading}
      />
    </div>
  );
}

/** The grid's columns, as the browser laid them out. */
function useColumns(grid: RefObject<HTMLElement | null>): number {
  const [columns, setColumns] = useState(1);
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const measure = () =>
      setColumns(
        Math.max(
          1,
          getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean)
            .length,
        ),
      );
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [grid]);
  return columns;
}
