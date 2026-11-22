// "Play on…": what plays here goes to another player, and the player here closes. A camera
// goes with `screen.watch`; an item with `media.play`, resuming where the stop here left it.
import { IconButton, PlayerPicker, playersFor, screensOf, useAction, useOwnPlayer, type EntityOut, type Stream } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shelter/sdk/ui/popover";
import { PlayIcon, ScreencastIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { screenClient, useHub } from "../core/hub";

export function PlayOn({ stream }: { stream: Stream }) {
  const t = useHub((s) => s.t);
  const call = useAction();
  const players = useElsewhere(stream);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (players.length === 0) return null;
  const player = players.find((p) => p.id === picked)?.id ?? players[0]!.id;
  const send = () => {
    setOpen(false);
    screenClient.ended(); // first, so the source hears where it stopped
    const play =
      stream.kind === "live"
        ? call("screen.watch", { player, video: stream.video })
        : call("media.play", { player, item: stream.item?.id, resume: true });
    void play.catch(() => undefined);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton icon={ScreencastIcon} label={t("player.playOn")} variant="ghost" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex flex-col gap-3">
        <PlayerPicker players={players} player={player} onSelect={setPicked} />
        <Button onClick={send}>
          <PlayIcon aria-hidden />
          {t("player.play")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** The players other than this device that can play `stream`: the screens for a camera,
 * the players of the item's source for an item. */
function useElsewhere(stream: Stream): EntityOut[] {
  const own = useOwnPlayer();
  const source = stream.item?.source ?? null;
  return useHub(
    useShallow((s) => {
      const all = s.order.flatMap((id) => s.entities[id] ?? []);
      const from = source ? s.entities[source] : undefined;
      const can = stream.kind === "live" ? screensOf(all) : from ? playersFor(from, all) : [];
      return can.filter((p) => p.id !== own);
    }),
  );
}
