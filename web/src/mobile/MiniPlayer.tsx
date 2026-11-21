// The mini-player (docs/ui.md §8.1): one line while any player the client sees is playing or
// paused: art, title, play/pause, and a switcher when several play. It opens that player's
// detail.
import { IconButton, imageUrl, isActive, playerValue, usePlayerOutputs, whereItPlays, type EntityOut } from "@shelter/sdk";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@shelter/sdk/ui/dropdown-menu";
import { CaretUpDown, MusicNotes, Pause, Play } from "@phosphor-icons/react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useHub } from "../core/hub";
import { useDetail } from "../host/Detail";

/** The players that are playing or paused, in the hub's order. */
function usePlaying(): string[] {
  return useHub(
    useShallow((s) => s.order.filter((id) => s.entities[id]?.type === "media_player" && isActive(playerValue(s.entities[id])))),
  );
}

export function MiniPlayer() {
  const playing = usePlaying();
  const [chosen, setChosen] = useState<string | null>(null);
  const id = playing.find((p) => p === chosen) ?? playing[0];
  const player = useHub((s) => (id ? s.entities[id] : undefined));
  if (!player) return null;
  return <Line player={player} playing={playing} onChoose={setChosen} />;
}

function Line({ player, playing, onChoose }: { player: EntityOut; playing: string[]; onChoose(id: string): void }) {
  const t = useHub((s) => s.t);
  const entities = useHub((s) => s.entities);
  const call = useHub((s) => s.call);
  const open = useDetail((s) => s.open);
  const { active: output } = usePlayerOutputs(player.id);
  const v = playerValue(player)!;
  const item = v.item;
  const title = item?.title ?? v.title ?? player.name;
  const art = item ? imageUrl(item.source, item.image, 96) : null;
  const paused = v.state === "paused";
  const toggle = () =>
    void call(
      "media.control",
      { player: player.id, command: "toggle" },
      { entityId: player.id, patch: { state: paused ? "playing" : "paused" } },
    ).catch(() => undefined);
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-t bg-sidebar px-2" data-mini-player={player.id}>
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 text-left hover:bg-accent"
        aria-label={t("player.mini", { title })}
        onClick={() => open(player.id)}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
          {art ? <img src={art} alt="" className="h-full w-full object-cover" /> : <MusicNotes className="h-4 w-4" aria-hidden />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{title}</span>
          <span className="truncate text-xs text-muted-foreground">{whereItPlays(player, output)}</span>
        </span>
      </button>
      {playing.length > 1 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton icon={CaretUpDown} label={t("player.switch")} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup value={player.id} onValueChange={onChoose}>
              {playing.map((id) => (
                <DropdownMenuRadioItem key={id} value={id}>
                  {playerValue(entities[id])?.item?.title ?? playerValue(entities[id])?.title ?? entities[id]?.name ?? id} · {entities[id]?.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <IconButton icon={paused ? Play : Pause} label={paused ? t("player.play") : t("player.pause")} onClick={toggle} />
    </div>
  );
}
