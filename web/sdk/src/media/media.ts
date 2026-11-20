// Media helpers shared by the browser and now-playing (ARCHITECTURE §8.1, layer 3).
import type { EntityOut, MediaItem, MediaPage, MediaPlayer } from "../api.gen";
import { isLive } from "../hooks";
import { hostState } from "../host";

/** Artwork through the hub's image proxy (sources may be plain-HTTP LAN servers). */
export function imageUrl(source: string, ref: string | null | undefined, width: number): string | null {
  if (!ref) return null;
  const path = ref.split("/").map(encodeURIComponent).join("/");
  return `/api/media/${encodeURIComponent(source)}/image/${path}?w=${width}`;
}

/** Players that can play this source's items: its own connection's (one Spotify account's
 * players play that account's items), or any stream player when
 * the source can be streamed. Unavailable ones are left out; "off" ones (a TV that can be
 * woken) stay. */
export function playersFor(source: EntityOut, entities: EntityOut[]): EntityOut[] {
  const streams = source.capabilities.includes("stream");
  return entities.filter(
    (e) =>
      e.type === "media_player" &&
      isLive(e) &&
      (e.connection === source.connection || (streams && e.capabilities.includes("stream"))),
  );
}

export const playerValue = (e: EntityOut | undefined): MediaPlayer | null =>
  e?.type === "media_player" && e.state?.value ? (e.state.value as unknown as MediaPlayer) : null;

export const isActive = (v: MediaPlayer | null) =>
  !!v && (v.state === "playing" || v.state === "paused" || v.state === "buffering") && !!v.item;

/** Where playback is now: the last report, advanced while playing. */
export function livePosition(v: MediaPlayer, now = Date.now()): number {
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

/** How far into an item: 0..1, or null if not started. */
export function progressOf(item: MediaItem): number | null {
  if (!item.resume || !item.duration) return null;
  return Math.min(1, item.resume / item.duration);
}

export async function browse(source: string, node: string | null, cursor: string | null): Promise<MediaPage> {
  const args: Record<string, unknown> = { source };
  if (node) args.node = node;
  if (cursor) args.cursor = cursor;
  return (await hostState().call("media.browse", args)) as MediaPage;
}

export async function search(source: string, query: string, cursor: string | null): Promise<MediaPage> {
  const args: Record<string, unknown> = { source, query };
  if (cursor) args.cursor = cursor;
  return (await hostState().call("media.search", args)) as MediaPage;
}
