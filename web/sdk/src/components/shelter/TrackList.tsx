// Tracks or episodes as a table: number, title, length and the page's own row actions (add
// to queue, save). Pressing a row's title plays it; the one playing is marked.
import { Waveform } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { MediaItem } from "../../api.gen";
import { cn } from "../../lib/utils";
import { clock } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { FOCUS_RING, useTvFocus } from "./focus";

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
    <Table className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="w-10 text-right">#</TableHead>
          <TableHead>{t("media.title")}</TableHead>
          <TableHead className="w-16 text-right">{t("media.length")}</TableHead>
          {actions ? (
            <TableHead className="w-24">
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
  const focus = useTvFocus<HTMLButtonElement>({ disabled: item.playable === false });
  return (
    <TableRow aria-current={playing || undefined}>
      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
        {playing ? (
          <span role="img" aria-label={t("media.playing")} className="flex justify-end text-primary">
            <Waveform className="h-4 w-4" aria-hidden />
          </span>
        ) : (
          n
        )}
      </TableCell>
      <TableCell>
        <button
          ref={focus.ref}
          {...focus.focusProps}
          type="button"
          disabled={item.playable === false}
          onClick={() => onPlay(item)}
          className={cn("flex w-full min-w-0 flex-col rounded-md text-left disabled:opacity-50", FOCUS_RING)}
        >
          <span className={cn("w-full truncate", playing && "text-primary")}>{item.title}</span>
          {item.subtitle ? <span className="w-full truncate text-xs text-muted-foreground">{item.subtitle}</span> : null}
        </button>
      </TableCell>
      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
        {item.duration ? clock(item.duration) : ""}
      </TableCell>
      {actions ? (
        <TableCell>
          <div className="flex justify-end gap-1">{actions(item)}</div>
        </TableCell>
      ) : null}
    </TableRow>
  );
}
