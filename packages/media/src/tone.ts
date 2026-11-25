// A player's tone (docs/ui.md U19) for its card's frame.
import type { Entity, Tone } from "@shelter/sdk";
import { playerValue } from "./media";

// A player's tone does not depend on what it plays, so every playing card looks alike.
const PLAYING: Tone["rgb"] = [167, 139, 250];
/** A paused player's level: its wash fades, its colour stays. */
const PAUSED = 0.4;

/** One fixed tone while a media player plays or loads, at PAUSED while it is paused, so its
 * card keeps its colour; null while it is idle or off, or not a player. */
export function playerTone(entity: Entity): Tone | null {
  const state = playerValue(entity)?.state;
  if (state === "playing" || state === "buffering") return { rgb: PLAYING };
  return state === "paused" ? { rgb: PLAYING, level: PAUSED } : null;
}
