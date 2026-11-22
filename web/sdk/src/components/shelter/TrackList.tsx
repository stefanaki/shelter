// Tracks or episodes as a table: number, title, length and the page's own row actions (add
// to queue, save). Pressing a row's title plays it; the one playing is marked.
import { WaveformIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { MediaItem } from "../../api.gen";
import { cn } from "../../lib/utils";
import { clock } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { FOCUS_RING } from "./focus";

// The number, the length and the actions take the width their content needs; the title takes
// the rest. `max-w-0` keeps its truncated text from widening the table.
const FIT = "w-px whitespace-nowrap";
const TITLE = "w-full max-w-0";

export interface TrackListProps {
  items: readonly MediaItem[];
  onPlay(item: MediaItem): void;
  /** The id of the item playing now. */
  current?: string | null;
  /** IconButtons for one row. */
  actions?(item: MediaItem): ReactNode;
}

export function TrackList({ items, onPlay, current, actions }: TrackListProps) {
  const t = useMediaT();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className={cn(FIT, "text-right")}>#</TableHead>
          <TableHead className={TITLE}>{t("media.title")}</TableHead>
          <TableHead className={cn(FIT, "text-right")}>{t("media.length")}</TableHead>
          {actions ? (
            <TableHead className={FIT}>
              <span className="sr-only">{t("media.actions")}</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, i) => (
          <Row key={item.id} item={item} n={i + 1} playing={item.id === current} onPlay={onPlay} actions={actions} />
        ))}
      </TableBody>
    </Table>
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
      <TableCell className={cn(FIT, "text-right font-mono tabular-nums text-muted-foreground")}>
        {playing ? (
          <span role="img" aria-label={t("media.playing")} className="flex justify-end text-primary">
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
          className={cn("flex w-full min-w-0 flex-col rounded-md text-left disabled:opacity-50", FOCUS_RING)}
        >
          <span className={cn("w-full truncate", playing && "text-primary")}>{item.title}</span>
          {item.subtitle ? <span className="w-full truncate text-xs text-muted-foreground">{item.subtitle}</span> : null}
        </button>
      </TableCell>
      <TableCell className={cn(FIT, "text-right font-mono tabular-nums text-muted-foreground")}>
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
