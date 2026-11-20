// What's playing, on any media_player (the hub's media contract): a card plugins use for
// their players, and on the phone a bar at the bottom that opens into full controls.
import { useState, type ReactNode } from "react";
import type { EntityOut } from "../api.gen";
import type { MediaPlayerValue } from "../v1";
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
  const run = (action: string, args: Record<string, unknown>, patch?: Partial<MediaPlayerValue>) =>
    void call(action, { player: entity.id, ...args }, patch ? { entityId: entity.id, patch } : undefined).catch(
      () => undefined,
    );
  return {
    toggle: (v: MediaPlayerValue) =>
      run("media.control", { command: "toggle" }, { state: v.state === "paused" ? "playing" : "paused" }),
    stop: () => run("media.control", { command: "stop" }),
    skip: (forward: boolean) => run("media.control", { command: forward ? "next" : "previous" }),
    seek: (position: number) => run("media.seek", { position: Math.max(0, position) }),
    volume: (level: number) => run("media.volume", { level }, { volume: level }),
    track: (kind: "audio" | "subtitle", track: string | null) =>
      run("media.select_track", { kind, track }, kind === "audio" ? { audio_track: track } : { subtitle: track }),
  };
}

function useStatus(entity: EntityOut, v: MediaPlayerValue | null): string {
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
            {v.state === "paused" ? "▶" : "❚❚"}
          </Pressable>
        ) : undefined
      }
    >
      {active && v ? <Progress v={v} /> : null}
      {extra}
    </CardShell>
  );
}

function Progress({ v }: { v: MediaPlayerValue }) {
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

/** Phone: a bar for whatever plays (the first active player), opening into full controls. */
export function NowPlayingBar() {
  const t = useMediaT();
  const active = useHost((s) =>
    Object.values(s.entities).find((e) => e.type === "media_player" && isActive(playerValue(e))),
  );
  const [expanded, setExpanded] = useState(false);
  if (!active) return null;
  const v = playerValue(active)!;
  const item = v.item!;
  const art = imageUrl(item.source, item.image, 160);
  return (
    <>
      <div className="np-bar" onClick={() => setExpanded(true)} role="button" aria-label={t("media.nowPlaying")}>
        {art && <img src={art} alt="" />}
        <div className="np-bar-text">
          <strong>{item.title}</strong>
          <BarWhere player={active} />
        </div>
        <BarToggle entity={active} v={v} />
      </div>
      {expanded && <NowPlayingSheet entity={active} onClose={() => setExpanded(false)} />}
    </>
  );
}

function BarWhere({ player }: { player: EntityOut }) {
  const t = useMediaT();
  const { active } = usePlayerOutputs(player.id);
  return <span className="muted">{t("media.on", { player: whereItPlays(player, active) })}</span>;
}

function BarToggle({ entity, v }: { entity: EntityOut; v: MediaPlayerValue }) {
  const t = useMediaT();
  const c = useControls(entity);
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <Pressable className="button icon" label={v.state === "paused" ? t("media.resumeShort") : t("media.pause")} onPress={() => c.toggle(v)}>
        {v.state === "paused" ? "▶" : "❚❚"}
      </Pressable>
    </span>
  );
}

function NowPlayingSheet({ entity, onClose }: { entity: EntityOut; onClose(): void }) {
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
    <div className="media-sheet-backdrop" onClick={onClose}>
      <div className="media-sheet np-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={item.title}>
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
              ⏮
            </Pressable>
          )}
          <Pressable className="button icon" label={t("media.back10")} onPress={() => c.seek(pos - SKIP)}>
            −{SKIP}
          </Pressable>
          <Pressable className="button icon np-big" label={v.state === "paused" ? t("media.resumeShort") : t("media.pause")} onPress={() => c.toggle(v)}>
            {v.state === "paused" ? "▶" : "❚❚"}
          </Pressable>
          <Pressable className="button icon" label={t("media.forward10")} onPress={() => c.seek(pos + SKIP)}>
            +{SKIP}
          </Pressable>
          {live.capabilities.includes("next_previous") && (
            <Pressable className="button icon" label={t("media.next")} onPress={() => c.skip(true)}>
              ⏭
            </Pressable>
          )}
          <Pressable className="button icon" label={t("media.stop")} onPress={() => { c.stop(); onClose(); }}>
            ■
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
        <Pressable className="button" onPress={onClose}>
          {t("media.close")}
        </Pressable>
      </div>
    </div>
  );
}
