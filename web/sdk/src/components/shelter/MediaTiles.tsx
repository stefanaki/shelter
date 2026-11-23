// Media items as tiles of artwork and title: a horizontal shelf (`MediaRow`) or a wrapping
// grid (`MediaGrid`). A tile reports its item; the page decides what opening it means.
import { CaretRightIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { MediaItem } from "../../api.gen";
import { cn } from "../../lib/utils";
import { useMediaT } from "../../media/messages";
import { Button } from "../ui/button";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import { FOCUS_RING } from "./focus";
import { IconButton } from "./IconButton";
import { ART_WIDTH, MediaArt, shapeOf, type ArtShape, type ArtSize } from "./MediaArt";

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
  onSelect,
  overlay,
}: {
  item: MediaItem;
  shape?: ArtShape;
  size?: ArtSize;
  onSelect(item: MediaItem): void;
  overlay?(item: MediaItem): ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={cn("flex shrink-0 flex-col gap-1.5 rounded-lg text-left", ART_WIDTH[shape][size], FOCUS_RING)}
    >
      <MediaArt item={item} shape={shape} size={size} overlay={overlay?.(item)} />
      <span className="flex w-full min-w-0 flex-col">
        <span className="truncate text-sm font-medium">{item.title}</span>
        {item.subtitle ? <span className="truncate text-xs text-muted-foreground">{item.subtitle}</span> : null}
      </span>
    </button>
  );
}

function tileShape(items: readonly MediaItem[], shape: ArtShape | undefined): ArtShape {
  return shape ?? shapeOf(items[0]?.kind ?? "track");
}

/** A titled shelf that scrolls sideways (docs/ui.md §5); `onMore` browses the rest. */
export function MediaRow({ title, onMore, items, onSelect, shape, size = "md", overlay }: TilesProps & { title?: ReactNode; onMore?(): void }) {
  const t = useMediaT();
  const each = tileShape(items, shape);
  return (
    <section className="flex min-w-0 flex-col gap-2" data-media-row>
      {title || onMore ? (
        <div className="flex min-w-0 items-center justify-between gap-2">
          {title ? <h2 className="truncate text-base font-medium">{title}</h2> : <span />}
          {onMore ? <IconButton icon={CaretRightIcon} label={t("media.more")} size="sm" onClick={onMore} /> : null}
        </div>
      ) : null}
      <ScrollArea className="min-w-0">
        {/* Room for the focus ring and the scrollbar under the tiles. */}
        <div className="flex gap-3 p-1 pb-4">
          {items.map((item) => (
            <MediaTile key={item.id} item={item} shape={each} size={size} onSelect={onSelect} overlay={overlay} />
          ))}
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </section>
  );
}

/** Tiles that wrap onto lines; `onMore` loads the next page. */
export function MediaGrid({ items, onSelect, shape, size = "md", overlay, onMore }: TilesProps & { onMore?(): void }) {
  const t = useMediaT();
  const each = tileShape(items, shape);
  return (
    <div className="flex min-w-0 flex-col items-start gap-4">
      <div className="flex min-w-0 flex-wrap gap-4">
        {items.map((item) => (
          <MediaTile key={item.id} item={item} shape={each} size={size} onSelect={onSelect} overlay={overlay} />
        ))}
      </div>
      {onMore ? (
        <Button variant="outline" size="sm" onClick={onMore}>
          {t("media.more")}
        </Button>
      ) : null}
    </div>
  );
}
