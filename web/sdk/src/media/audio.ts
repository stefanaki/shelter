// Which audio outputs a media player's sound goes through (the pipewire plugin lists the
// players in each output's `players` option), and which one is in use.
import { useShallow } from "zustand/react/shallow";
import type { EntityOut } from "../api.gen";
import { isLive } from "../hooks";
import { useHost } from "../host";
import type { AudioOutputValue } from "../v1";

export function outputsOf(entities: Record<string, EntityOut>, order: string[], playerId: string): EntityOut[] {
  return order
    .map((id) => entities[id])
    .filter((e): e is EntityOut => !!e && e.type === "audio_output" && (e.options.players ?? []).includes(playerId));
}

export function isInUse(e: EntityOut): boolean {
  return isLive(e) && Boolean((e.state?.value as unknown as AudioOutputValue | null)?.active);
}

/** The outputs of a player, and the one its sound goes to now. */
export function usePlayerOutputs(playerId: string): { outputs: EntityOut[]; active: EntityOut | null } {
  const outputs = useHost(useShallow((s) => outputsOf(s.entities, s.order, playerId)));
  return { outputs, active: outputs.find(isInUse) ?? null };
}

/** "PC ▸ Speakers", or just the player's name. */
export function whereItPlays(player: EntityOut, output: EntityOut | null): string {
  return output ? `${player.name} ▸ ${output.name}` : player.name;
}
