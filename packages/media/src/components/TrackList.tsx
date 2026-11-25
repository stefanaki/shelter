// Tracks or episodes as a table: number, title, length and the page's own row actions (add
// to queue, save). Pressing a row's title plays it; the one playing is marked. A long list
// loads a page at a time, with skeleton rows while one is on its way.
import { WaveformIcon } from "@phosphor-icons/react";
import { cn, FOCUS_RING, Skeleton } from "@shelter/sdk";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@shelter/sdk/ui/table";
import type { ReactNode } from "react";
import { clock } from "../media";
import { useMediaT } from "../messages";
import type { MediaItem } from "../types.gen";
import { ListFoot, type Paging } from "./paging";

// The number, the length and the actions take the width their content needs; the title takes
// the rest. `max-w-0` keeps its truncated text from widening the table.
const FIT = "w-px whitespace-nowrap";
const TITLE = "w-full max-w-0";

// Rows of skeletons while a list is empty and loads, and under it while a next page does.
const FIRST_ROWS = 8;
const MORE_ROWS = 2;

export interface TrackListProps extends Paging {
  items: readonly MediaItem[];
  onPlay(item: MediaItem): void;
  /** The id of the item playing now. */
  current?: string | null;
  /** IconButtons for one row. */
  actions?(item: MediaItem): ReactNode;
}

export function TrackList({
  items,
  onPlay,
  current,
  actions,
  more,
  loading = false,
  total,
}: TrackListProps) {
  const t = useMediaT();
  const skeletons = !loading ? 0 : items.length === 0 ? FIRST_ROWS : MORE_ROWS;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Table aria-busy={loading}>
        <TableHeader>
          <TableRow>
            <TableHead className={cn(FIT, "text-right")}>#</TableHead>
            <TableHead className={TITLE}>{t("media.title")}</TableHead>
            <TableHead className={cn(FIT, "text-right")}>
              {t("media.length")}
            </TableHead>
            {actions ? (
              <TableHead className={FIT}>
                <span className="sr-only">{t("media.actions")}</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item, i) => (
            <Row
              key={item.id}
              item={item}
              n={i + 1}
              playing={item.id === current}
              onPlay={onPlay}
              actions={actions}
            />
          ))}
          {Array.from({ length: skeletons }, (_, i) => (
            <SkeletonRow key={i} actions={!!actions} />
          ))}
        </TableBody>
      </Table>
      <ListFoot
        shown={items.length}
        total={total}
        more={more}
        loading={loading}
      />
    </div>
  );
}

function SkeletonRow({ actions }: { actions: boolean }) {
  return (
    <TableRow aria-hidden data-skeleton>
      <TableCell className={FIT}>
        <Skeleton className="ml-auto h-4 w-4" />
      </TableCell>
      <TableCell className={TITLE}>
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      </TableCell>
      <TableCell className={FIT}>
        <Skeleton className="h-4 w-9" />
      </TableCell>
      {actions ? <TableCell className={FIT} /> : null}
    </TableRow>
  );
}

function Row({
  item,
  n,
  playing,
  onPlay,
  actions,
}: {
  item: MediaItem;
  n: number;
  playing: boolean;
  onPlay(item: MediaItem): void;
  actions: TrackListProps["actions"];
}) {
  const t = useMediaT();
  return (
    <TableRow aria-current={playing || undefined}>
      <TableCell
        className={cn(
          FIT,
          "text-right font-mono tabular-nums text-muted-foreground",
        )}
      >
        {playing ? (
          <span
            role="img"
            aria-label={t("media.playing")}
            className="flex justify-end text-primary"
          >
            <WaveformIcon className="h-4 w-4" aria-hidden />
          </span>
        ) : (
          n
        )}
      </TableCell>
      <TableCell className={TITLE}>
        <button
          type="button"
          disabled={item.playable === false}
          onClick={() => onPlay(item)}
          className={cn(
            "flex w-full min-w-0 flex-col rounded-md text-left disabled:opacity-50",
            FOCUS_RING,
          )}
        >
          <span className={cn("w-full truncate", playing && "text-primary")}>
            {item.title}
          </span>
          {item.subtitle ? (
            <span className="w-full truncate text-xs text-muted-foreground">
              {item.subtitle}
            </span>
          ) : null}
        </button>
      </TableCell>
      <TableCell
        className={cn(
          FIT,
          "text-right font-mono tabular-nums text-muted-foreground",
        )}
      >
        {item.duration ? clock(item.duration) : ""}
      </TableCell>
      {actions ? (
        <TableCell className={FIT}>
          <div className="flex justify-end gap-1">{actions(item)}</div>
        </TableCell>
      ) : null}
    </TableRow>
  );
}
