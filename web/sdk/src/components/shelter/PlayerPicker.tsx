// Where an item or a camera plays: the players that can play it and that this client may use
// (the hub sends a client only those).
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { EntityOut } from "../../api.gen";
import { useHost } from "../../host";
import { playersFor, screensOf } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { Choices } from "./Choices";

/** The players for a source's items, and the one chosen: the first, until `onSelect`. */
export function usePlayerPick(source: string): PlayerPickerProps {
  const players = useHost(
    useShallow((s) => {
      const from = s.entities[source];
      return from ? playersFor(from, s.order.flatMap((id) => s.entities[id] ?? [])) : [];
    }),
  );
  return usePick(players);
}

/** The screens, where a camera's live picture can play, and the one chosen. */
export function useScreenPick(): PlayerPickerProps {
  const screens = useHost(useShallow((s) => screensOf(s.order.flatMap((id) => s.entities[id] ?? []))));
  return usePick(screens);
}

function usePick(players: readonly EntityOut[]): PlayerPickerProps {
  const [picked, onSelect] = useState<string | null>(null);
  const player = players.find((p) => p.id === picked)?.id ?? players[0]?.id ?? null;
  return { players, player, onSelect };
}

export interface PlayerPickerProps {
  players: readonly EntityOut[];
  player: string | null;
  onSelect(id: string): void;
}

/** Spread `usePlayerPick(source)` or `useScreenPick()` into it. */
export function PlayerPicker({ players, player, onSelect }: PlayerPickerProps) {
  const t = useMediaT();
  if (players.length === 0) return <p className="text-sm text-muted-foreground">{t("media.noPlayer")}</p>;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{t("media.playOn")}</span>
      <Choices label={t("media.playOn")} choices={players.map((p) => ({ id: p.id, label: p.name }))} selected={player} onSelect={onSelect} />
    </div>
  );
}
