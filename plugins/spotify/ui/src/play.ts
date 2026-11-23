// What the page does with an item on the chosen player: play it, play it shuffled, queue it,
// save it. The shell shows failures.
import { hostState, playerValue, useAction, useEntity, type MediaItem } from "@shelter/sdk";
import { createContext, useContext } from "react";
import { useT } from "./i18n";

export interface Playback {
  play(item: MediaItem): void;
  shufflePlay(item: MediaItem): void;
  queue(item: MediaItem): void;
  save(item: MediaItem, saved: boolean): Promise<unknown>;
}

const quiet = (p: Promise<unknown>) => void p.catch(() => undefined);

export function usePlayback(source: string, player: string | null): Playback {
  const t = useT();
  const call = useAction();
  const entity = useEntity(player ?? "");
  const withPlayer = (run: (player: string) => Promise<unknown>) => {
    if (player) quiet(run(player));
    else hostState().notify(t("item.noPlayer"));
  };
  const play = (player: string, item: MediaItem) => call("media.play", { player, item: item.id });
  const shuffle = (player: string) =>
    call("media.shuffle", { player, on: true }, { entityId: player, patch: { shuffle: true } });
  return {
    play: (item) => withPlayer((p) => play(p, item)),
    shufflePlay: (item) =>
      withPlayer(async (p) => {
        // An idle player has no shuffle to set yet (its state shows none): it gets it once
        // playing, so there the album starts on its first track.
        if (playerValue(entity)?.shuffle != null) {
          await shuffle(p);
          await play(p, item);
        } else {
          await play(p, item);
          await shuffle(p);
        }
      }),
    queue: (item) =>
      withPlayer(async (p) => {
        await call("spotify.add_to_queue", { player: p, item: item.id });
        hostState().notify(t("item.queued", { title: item.title }));
      }),
    save: (item, saved) => call("spotify.save", { source, item: item.id, saved }),
  };
}

/** The track a player plays, as the id it has in `items` (where it sits in an album or a
 * playlist, so its id names the context too). */
export function currentIn(items: readonly MediaItem[], playing: MediaItem | null | undefined): string | null {
  if (!playing) return null;
  const track = trackOf(playing.id);
  return items.find((i) => trackOf(i.id) === track)?.id ?? null;
}

// A track inside a context ends its id ("<source>:<context>|spotify:track:<id>").
const trackOf = (id: string) => /spotify:track:[0-9A-Za-z]+$/.exec(id)?.[0] ?? id;

/** Where a tile leads on the page: a folder to its items, anything else to its detail. */
export function pathOf(item: MediaItem): string[] {
  return item.kind === "folder" ? morePlace(item.id) : ["item", item.id];
}

/** The source the page shows, for the parts it does not pass it to (the search's hits). */
export const SourceContext = createContext("");

export function useSource(): string {
  return useContext(SourceContext);
}

/** The library's folders, each a chip of the Library section. */
export const FOLDERS = ["playlists", "albums", "liked"] as const;
export type Folder = (typeof FOLDERS)[number];

/** A folder's name from its node ("<source>:folder:playlists"). */
export const folderOf = (node: string) => /:folder:([a-z]+)$/.exec(node)?.[1] ?? null;

/** Where "See all" goes: a folder of the library to its chip, anything else browsed. */
export function morePlace(node: string): string[] {
  const folder = FOLDERS.find((f) => f === folderOf(node));
  return folder ? ["library", folder] : ["browse", node];
}
