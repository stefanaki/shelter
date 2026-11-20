// What's playing, on any media_player (the hub's media contract): a card plugins use for
// their players, and the full controls the shell's mini-player opens.
import { Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Square } from "lucide-react";
import type { ReactNode } from "react";
import type { EntityOut } from "../api.gen";
import type { MediaPlayer } from "../api.gen";
import { usePlayerOutputs, whereItPlays } from "./audio";
import { useHost } from "../host";
import { isLive, useAction } from "../hooks";
import { useMediaT } from "./messages";
import { clock, imageUrl, isActive, livePosition, playerValue } from "./media";
import { useNow } from "../time";
import { Chips, Pressable, Slider } from "../ui/controls";
import { CardShell } from "../ui/CardShell";

const SKIP = 10;

function useControls(entity: EntityOut) {
  const call = useAction();
  const run = (action: string, args: Record<string, unknown>, patch?: Partial<MediaPlayer>) =>
    void call(action, { player: entity.id, ...args }, patch ? { entityId: entity.id, patch } : undefined).catch(
      () => undefined,
    );
  return {
    toggle: (v: MediaPlayer) =>
      run("media.control", { command: "toggle" }, { state: v.state === "paused" ? "playing" : "paused" }),
    stop: () => run("media.control", { command: "stop" }),
    skip: (forward: boolean) => run("media.control", { command: forward ? "next" : "previous" }),
    seek: (position: number) => run("media.seek", { position: Math.max(0, position) }),
    volume: (level: number) => run("media.volume", { level }, { volume: level }),
    track: (kind: "audio" | "subtitle", track: string | null) =>
      run("media.select_track", { kind, track }, kind === "audio" ? { audio_track: track } : { subtitle: track }),
  };
}

function useStatus(entity: EntityOut, v: MediaPlayer | null): string {
  const t = useMediaT();
  if (!isLive(entity)) return t("entity.unavailable");
  if (!v || v.state === "off") return t("media.off");
  if (!isActive(v)) return t("media.idle");
  return v.state === "paused" ? t("player.paused") : v.state === "buffering" ? t("player.loading") : t("media.playing");
}

/** The card for a media player. A plugin's UI may add its own controls (`extra`), e.g.
 * Spotify's shuffle and repeat. */
export function MediaPlayerCard({ entity, extra }: { entity: EntityOut; extra?: ReactNode }) {
  const t = useMediaT();
  const v = playerValue(entity);
  const c = useControls(entity);
  const status = useStatus(entity, v);
  const active = v && isActive(v);
  const item = v?.item;
  const { active: output } = usePlayerOutputs(entity.id);
  return (
    <CardShell
      entity={entity}
      title={whereItPlays(entity, output)}
      className={active ? "media-player on" : "media-player"}
      subtitle={active && item ? `${item.title} · ${status}` : status}
      action={
        active && v ? (
          <Pressable className="button icon" label={v.state === "paused" ? t("media.resumeShort") : t("media.pause")} onPress={() => c.toggle(v)}>
            {v.state === "paused" ? <Play size="1.25em" aria-hidden /> : <Pause size="1.25em" aria-hidden />}
          </Pressable>
        ) : undefined
      }
    >
      {active && v ? <Progress v={v} /> : null}
      {extra}
    </CardShell>
  );
}

function Progress({ v }: { v: MediaPlayer }) {
  const now = useNow(1000);
  const pos = livePosition(v, now.getTime());
  const of = v.duration ?? 0;
  return (
    <div className="np-progress">
      <span>{clock(pos)}</span>
      <span className="np-track">
        <span style={{ width: of ? `${((pos / of) * 100).toFixed(2)}%` : "0%" }} />
      </span>
      <span>{clock(of)}</span>
    </div>
  );
}

/** A player's full controls, until the SDK's own player view (slice 28d): the shell shows
 * them in its detail dialog. `onStop` runs after Stop (the dialog closes). */
export function NowPlayingControls({ entity, onStop }: { entity: EntityOut; onStop?(): void }) {
  const t = useMediaT();
  const live = useHost((s) => s.entities[entity.id]) ?? entity;
  const v = playerValue(live);
  const c = useControls(live);
  const call = useAction();
  const { outputs, active: output } = usePlayerOutputs(entity.id);
  const now = useNow(1000);
  if (!v || !isActive(v)) {
    return null;
  }
  const item = v.item!;
  const pos = livePosition(v, now.getTime());
  const art = imageUrl(item.source, item.image, 480);
  const audio = v.audio_tracks ?? [];
  const subs = v.subtitles ?? [];
  const OFF = "__off";
  return (
    <div className="flex flex-col gap-3" data-now-playing={entity.id}>
      <div className="contents">
        {art && <img className="np-art" src={art} alt="" />}
        <h2>{item.title}</h2>
        <p className="muted">{[item.subtitle, t("media.on", { player: whereItPlays(live, output) })].filter(Boolean).join(" · ")}</p>
        {v.duration ? (
          <Slider
            label={t("media.position")}
            className="np-seek"
            value={Math.round(pos)}
            min={0}
            max={Math.round(v.duration)}
            step={1}
            format={clock}
            onCommit={(p) => c.seek(p)}
          />
        ) : null}
        <div className="np-buttons">
          {live.capabilities.includes("next_previous") && (
            <Pressable className="button icon" label={t("media.previous")} onPress={() => c.skip(false)}>
              <SkipBack size="1.25em" aria-hidden />
            </Pressable>
          )}
          <Pressable className="button icon" label={t("media.back10")} onPress={() => c.seek(pos - SKIP)}>
            <RotateCcw size="1.25em" aria-hidden />
          </Pressable>
          <Pressable className="button icon np-big" label={v.state === "paused" ? t("media.resumeShort") : t("media.pause")} onPress={() => c.toggle(v)}>
            {v.state === "paused" ? <Play size="1.25em" aria-hidden /> : <Pause size="1.25em" aria-hidden />}
          </Pressable>
          <Pressable className="button icon" label={t("media.forward10")} onPress={() => c.seek(pos + SKIP)}>
            <RotateCw size="1.25em" aria-hidden />
          </Pressable>
          {live.capabilities.includes("next_previous") && (
            <Pressable className="button icon" label={t("media.next")} onPress={() => c.skip(true)}>
              <SkipForward size="1.25em" aria-hidden />
            </Pressable>
          )}
          <Pressable className="button icon" label={t("media.stop")} onPress={() => { c.stop(); onStop?.(); }}>
            <Square size="1.25em" aria-hidden />
          </Pressable>
        </div>
        {live.capabilities.includes("volume") && v.volume != null && (
          <Slider label={t("media.volume")} value={v.volume} min={0} max={100} step={1} onCommit={c.volume} />
        )}
        {outputs.length > 1 && (
          <>
            <h3 className="np-head">{t("audio.output")}</h3>
            <Chips
              label={t("audio.output")}
              choices={outputs.map((o) => ({ id: o.id, label: o.name }))}
              selected={output?.id ?? null}
              onSelect={(id) => void call("audio.set_output", { output: id }).catch(() => undefined)}
            />
          </>
        )}
        {audio.length > 1 && (
          <>
            <h3 className="np-head">{t("player.audio")}</h3>
            <Chips
              label={t("player.audio")}
              choices={audio.map((a) => ({ id: a.id, label: a.label }))}
              selected={v.audio_track ?? null}
              onSelect={(id) => c.track("audio", id)}
            />
          </>
        )}
        {subs.length > 0 && (
          <>
            <h3 className="np-head">{t("player.subtitles")}</h3>
            <Chips
              label={t("player.subtitles")}
              choices={[{ id: OFF, label: t("player.off") }, ...subs.map((s) => ({ id: s.id, label: s.label }))]}
              selected={v.subtitle ?? OFF}
              onSelect={(id) => c.track("subtitle", id === OFF ? null : id)}
            />
          </>
        )}
      </div>
    </div>
  );
}
