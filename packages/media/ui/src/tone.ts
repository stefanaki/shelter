import { stateOf, type ColourTone, type Entity } from "@shelter/sdk";
import { playerValue } from "./media";
import type { AudioOutputState } from "./types.gen";

// A player's tone does not depend on what it plays, so every playing card looks alike.
const PLAYING: ColourTone["rgb"] = [167, 139, 250];
/** A paused player's level: its wash fades, its colour stays. */
const PAUSED = 0.4;
// Bluetooth's own blue: a headset that is there, but the sound goes elsewhere.
const BLUETOOTH: ColourTone["rgb"] = [59, 130, 246];
const BLUETOOTH_LEVEL = 0.4;
const AUDIO_OUTPUT = "media.audio_output";

/** One fixed tone while a media player plays or loads, at PAUSED while it is paused, so its
 * card keeps its colour; null while it is idle or off, or not a player. */
export function playerTone(entity: Entity): ColourTone | null {
  const state = playerValue(entity)?.state;
  if (state === "playing" || state === "buffering") return { rgb: PLAYING };
  return state === "paused" ? { rgb: PLAYING, level: PAUSED } : null;
}

/** An audio output the sound goes to: the playing colour, full while a player sends it
 * sound, at PAUSED while it is only the chosen one. A Bluetooth output that is connected but
 * not chosen: a faint Bluetooth blue. Null otherwise, or for what is not an output. */
export function outputTone(entity: Entity): ColourTone | null {
  if (!entity.types.includes(AUDIO_OUTPUT)) return null;
  const v = stateOf<AudioOutputState>(entity);
  if (!v) return null;
  if (v.active)
    return (v.players ?? []).length > 0
      ? { rgb: PLAYING }
      : { rgb: PLAYING, level: PAUSED };
  if (v.connected && v.connection === "bluetooth")
    return { rgb: BLUETOOTH, level: BLUETOOTH_LEVEL };
  return null;
}
