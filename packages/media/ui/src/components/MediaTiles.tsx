import { CaretLeftIcon, CaretRightIcon, PlayIcon } from "@phosphor-icons/react";
import {
  Button,
  cn,
  FOCUS_RING,
  IconButton,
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
  ASPECT,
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
  /** Plays a playable item from its tile: a button over the art on hover and focus. */
  onPlay?(item: MediaItem): void;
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
  onPlay,
  overlay,
}: {
  item: MediaItem;
  shape?: ArtShape;
  size?: ArtSize;
  /** Take the cell's width, as in a grid, in place of the size's. */
  fill?: boolean;
  onSelect(item: MediaItem): void;
  onPlay?(item: MediaItem): void;
  overlay?(item: MediaItem): ReactNode;
}) {
  const t = useMediaT();
  return (
    <div
      className={cn(
        "group/tile relative flex min-w-0 shrink-0 flex-col",
        fill ? "w-full" : ART_WIDTH[shape][size],
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(item)}
        className={cn(
          "flex w-full min-w-0 flex-col gap-1.5 rounded-lg text-left",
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
          {/* Two lines, so the films of a series ("Harry Potter and the …") differ. */}
          <span className="line-clamp-2 text-sm font-medium wrap-break-word">
            {item.title}
          </span>
          {item.subtitle ? (
            <span className="truncate text-xs text-muted-foreground">
              {item.subtitle}
            </span>
          ) : null}
        </span>
      </button>
      {onPlay && item.playable ? (
        // Over the art, the art's shape: the tile is as wide as its art.
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0",
            ASPECT[shape],
          )}
        >
          <IconButton
            icon={PlayIcon}
            label={t("media.playItem", { title: item.title })}
            variant="secondary"
            className="pointer-events-auto absolute right-2 bottom-2 rounded-full opacity-0 transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 pointer-coarse:hidden"
            onClick={() => onPlay(item)}
          />
        </div>
      ) : null}
    </div>
  );
}

function tileShape(
  items: readonly MediaItem[],
  shape: ArtShape | undefined,
): ArtShape {
  return shape ?? shapeOf(items[0]?.kind ?? "track");
}

// A mouse or pen pages a shelf with buttons; a finger swipes it.
const SHELF_BUTTONS = "(pointer: fine)";

/** A titled row that scrolls sideways, with no scrollbar to cover its titles; `onMore`
 * ("See all") browses the rest. With a fine pointer, back and forward buttons scroll it by
 * its width while it holds more than it shows. An end with more past it fades out. `bleed`
 * takes it to the main column's edges, past the page's padding (U25): a media page's
 * shelves. */
export function MediaShelf({
  title,
  onMore,
  count,
  bleed = false,
  label,
  children,
}: {
  title?: ReactNode;
  onMore?(): void;
  /** What it holds, so its ends are measured again when that changes. */
  count: number;
  bleed?: boolean;
  /** Names a shelf whose children take no focus, and lets the keyboard reach it to scroll
   * it with the arrow keys. */
  label?: string;
  children: ReactNode;
}) {
  const t = useMediaT();
  const buttons = useMediaQuery(SHELF_BUTTONS);
  const shelf = useRef<HTMLDivElement | null>(null);
  const ends = useShelfEnds(shelf, count);
  const scrolls = buttons && !(ends.start && ends.end);
  const scroll = (by: 1 | -1) => {
    shelf.current?.scrollBy({
      left: by * shelf.current.clientWidth,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  };
  return (
    <section className="flex min-w-0 flex-col gap-2">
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
      {/* Room for the focus ring around the tiles. */}
      <div
        ref={shelf}
        data-media-shelf
        role={label ? "region" : undefined}
        aria-label={label}
        tabIndex={label ? 0 : undefined}
        className={cn(
          // Inset: the shelf's fading ends mask anything drawn outside it.
          "rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          "flex min-w-0 gap-3 overflow-x-auto overflow-y-hidden overscroll-x-contain p-1 scrollbar-none",
          // Mirrors `Page`'s padding (`p-4 md:p-6`): out to the column's edges, the first
          // tile still lined up with the page's text.
          bleed && "-mx-4 scroll-px-4 px-4 md:-mx-6 md:scroll-px-6 md:px-6",
          !ends.start && "mask-l-from-95%",
          !ends.end && "mask-r-from-95%",
        )}
      >
        {children}
      </div>
    </section>
  );
}

/** A titled shelf of tiles (`MediaShelf`). */
export function MediaRow({
  title,
  onMore,
  items,
  onSelect,
  onPlay,
  shape,
  size = "md",
  overlay,
  bleed,
}: TilesProps & { title?: ReactNode; onMore?(): void; bleed?: boolean }) {
  const each = tileShape(items, shape);
  return (
    <MediaShelf
      title={title}
      onMore={onMore}
      count={items.length}
      bleed={bleed}
    >
      {items.map((item) => (
        <MediaTile
          key={item.id}
          item={item}
          shape={each}
          size={size}
          onSelect={onSelect}
          onPlay={onPlay}
          overlay={overlay}
        />
      ))}
    </MediaShelf>
  );
}

/** Whether the shelf is at its start and at its end, as it scrolls and resizes. */
function useShelfEnds(
  shelf: RefObject<HTMLElement | null>,
  count: number,
): { start: boolean; end: boolean } {
  const [ends, setEnds] = useState({ start: true, end: true });
  useLayoutEffect(() => {
    const view = shelf.current;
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
  onPlay,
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
            onPlay={onPlay}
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
