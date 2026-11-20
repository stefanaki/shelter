// Media helpers shared by the browser and now-playing (ARCHITECTURE §8.1, layer 3).
import { useEffect, useState } from "react";
import type { EntityOut } from "../api.gen";
import { isLive } from "../hooks";
import { http } from "../http";
import { hostState } from "../host";
import type { MediaInfoOut, MediaItem, MediaPage, MediaPlayerValue } from "../v1";

/** Artwork through the hub's image proxy (sources may be plain-HTTP LAN servers). */
export function imageUrl(source: string, ref: string | null | undefined, width: number): string | null {
  if (!ref) return null;
  const path = ref.split("/").map(encodeURIComponent).join("/");
  return `/api/media/images/${encodeURIComponent(source)}/${path}?w=${width}`;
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

export const playerValue = (e: EntityOut | undefined): MediaPlayerValue | null =>
  e?.type === "media_player" && e.state?.value ? (e.state.value as unknown as MediaPlayerValue) : null;

export const isActive = (v: MediaPlayerValue | null) =>
  !!v && (v.state === "playing" || v.state === "paused" || v.state === "buffering") && !!v.item;

/** Where playback is now: the last report, advanced while playing. */
export function livePosition(v: MediaPlayerValue, now = Date.now()): number {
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

let defaults: Promise<MediaInfoOut> | null = null;

/** The hub's default player per source (config.toml [media]), fetched once. */
export function useDefaultPlayers(): Record<string, string> {
  const [value, setValue] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    defaults ??= http.get<MediaInfoOut>("/api/media").catch((err: unknown) => {
      defaults = null;
      throw err;
    });
    defaults
      .then((d) => {
        if (!live) return;
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(d.default_players)) if (v) out[k] = v;
        setValue(out);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return value;
}

/** The player to preselect: the configured default if it can play, else the first. */
export function pickPlayer(candidates: EntityOut[], preferred: string | undefined): string | null {
  if (preferred && candidates.some((p) => p.id === preferred)) return preferred;
  return candidates[0]?.id ?? null;
}
