// Which audio outputs a media player's sound goes through (each output lists them in its
// state's `players`), and which one is in use.
import { isLive, stateOf, useHost, type Entity } from "@shelter/sdk";
import { useShallow } from "zustand/react/shallow";
import type { AudioOutputState } from "./types.gen";

const AUDIO_OUTPUT = "media.audio_output";

export function outputsOf(
  entities: Record<string, Entity>,
  order: readonly string[],
  playerId: string,
): Entity[] {
  return order.flatMap((id) => {
    const e = entities[id];
    if (!e?.types.includes(AUDIO_OUTPUT)) return [];
    return (stateOf<AudioOutputState>(e)?.players ?? []).includes(playerId)
      ? [e]
      : [];
  });
}

export function isInUse(e: Entity): boolean {
  return isLive(e) && (stateOf<AudioOutputState>(e)?.active ?? false);
}

/** The outputs of a player, and the one its sound goes to now. */
export function usePlayerOutputs(playerId: string): {
  outputs: Entity[];
  active: Entity | null;
} {
  const outputs = useHost(
    useShallow((s) => outputsOf(s.entities, s.order, playerId)),
  );
  return { outputs, active: outputs.find(isInUse) ?? null };
}

/** "PC ▸ Speakers", or just the player's name. */
export function whereItPlays(player: Entity, output: Entity | null): string {
  return output ? `${player.name} ▸ ${output.name}` : player.name;
}
