// What the media parts read from players and libraries (architecture §6).
import { isLive, stateOf, type Entity } from "@shelter/sdk";
import type { LibraryState, PlayerState } from "./types.gen";

export const PLAYER = "media.player";

export const isPlayer = (e: Entity) => e.types.includes(PLAYER);

/** Players that can play this library's items: its own connection's (one Spotify account's
 * players play that account's items), or any player that plays streams when the library
 * streams. Unavailable ones are left out; "off" ones (a TV that can be woken) stay. */
export function playersFor(
  library: Entity,
  entities: readonly Entity[],
): Entity[] {
  const streams = stateOf<LibraryState>(library)?.features?.streams ?? false;
  return entities.filter(
    (e) =>
      isPlayer(e) &&
      isLive(e) &&
      (e.connection === library.connection ||
        (streams && (playerValue(e)?.features?.streams ?? false))),
  );
}

/** The players that play any stream: the screens. "Off" ones (a TV that can be woken) stay. */
export function screensOf(entities: readonly Entity[]): Entity[] {
  return entities.filter(
    (e) =>
      isPlayer(e) && isLive(e) && (playerValue(e)?.features?.streams ?? false),
  );
}

export const playerValue = (e: Entity | undefined): PlayerState | null =>
  e && isPlayer(e) ? stateOf<PlayerState>(e) : null;

/** Playing, paused or loading an item, or showing a stream source (`stream_source`). */
export const isActive = (v: PlayerState | null) =>
  !!v &&
  (v.state === "playing" || v.state === "paused" || v.state === "buffering") &&
  (!!v.item || !!v.stream_source);

/** Where playback is now: the last report, advanced while playing. */
export function livePosition(v: PlayerState, now = Date.now()): number {
  const pos = v.position ?? 0;
  const at = v.position_at;
  const moved = v.state === "playing" && at ? Math.max(0, now / 1000 - at) : 0;
  const end = v.duration ?? Infinity;
  return Math.min(pos + moved, end);
}

export function clock(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(seconds ?? 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
