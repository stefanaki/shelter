// Fullscreen video on the TV, for streams the hub sends this screen (core/screen.ts).
//
// Remote: OK (or ▶‖) pause/play · ◀ ▶ seek 10 s (hold to repeat) · ▲ ▼ audio & subtitles ·
// Back stop. Track changes go through the hub (media.select_track), which either tells us to
// switch locally or sends a new stream (a transcode's audio, burned-in subtitles).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clock } from "@shelter/sdk";
import type { MediaTrack } from "@shelter/sdk/v1";
import { screen, useHub } from "../core/hub";
import { setAudio, setSubtitle, useScreen, type Playing } from "../core/screen";
import { KEY } from "../core/webos";

const SEEK_STEP = 10;
const REPORT_MS = 10_000;
const OSD_MS = 4000;

/** Shown above everything while this screen plays something. */
export function ScreenPlayer() {
  const playing = useScreen((s) => s.playing);
  if (!playing) return null;
  return <Player key={playing.key} playing={playing} />;
}

interface Choice {
  kind: "audio" | "subtitle";
  track: string | null;
  label: string;
}

function Player({ playing }: { playing: Playing }) {
  const t = useHub((s) => s.t);
  const call = useHub((s) => s.call);
  const player = useScreen((s) => s.player);
  const video = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState({ at: playing.stream.start ?? 0, of: playing.stream.duration ?? 0 });
  const [osd, setOsd] = useState(true);
  const [panel, setPanel] = useState<number | null>(null); // highlighted choice, when open
  const osdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { stream } = playing;
  const item = stream.item;

  const choices = useMemo<Choice[]>(() => {
    const audio = (stream.audio_tracks ?? []).map((a: MediaTrack) => ({
      kind: "audio" as const,
      track: a.id,
      label: a.label,
    }));
    const subs = (stream.subtitles ?? []).map((s) => ({
      kind: "subtitle" as const,
      track: s.id,
      label: s.label,
    }));
    return [
      ...(audio.length > 1 ? audio : []),
      { kind: "subtitle", track: null, label: t("player.off") },
      ...subs,
    ];
  }, [stream, t]);

  const showOsd = useCallback(() => {
    setOsd(true);
    clearTimeout(osdTimer.current);
    osdTimer.current = setTimeout(() => setOsd(false), OSD_MS);
  }, []);

  // The <video>: start position, tracks, events -> reports to the hub.
  useEffect(() => {
    const v = video.current;
    if (!v || !screen) return;
    const client = screen;
    client.attach(v);
    let first = true;
    const onMeta = () => {
      const start = stream.start ?? 0;
      if (start > 0 && Math.abs(v.currentTime - start) > 1) v.currentTime = start;
      setSubtitle(v, playing.subtitle);
      setAudio(v, stream, playing.audio);
    };
    const onPlaying = () => {
      setPaused(false);
      if (first) {
        first = false;
        setStarted(true);
        client.started();
      } else client.report();
    };
    const onPause = () => {
      setPaused(true);
      client.report();
    };
    const onTime = () => setTime({ at: v.currentTime, of: Number.isFinite(v.duration) ? v.duration : (stream.duration ?? 0) });
    const onError = () => client.failed(v.error?.message || `media error ${v.error?.code ?? "?"}`);
    const onEnded = () => client.ended();
    const onSeeked = () => client.report();
    const onWaiting = () => client.buffering();
    v.addEventListener("loadedmetadata", onMeta);
    v.addEventListener("playing", onPlaying);
    v.addEventListener("pause", onPause);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("error", onError);
    v.addEventListener("ended", onEnded);
    v.addEventListener("seeked", onSeeked);
    v.addEventListener("waiting", onWaiting);
    const reporter = setInterval(() => {
      if (!v.paused) client.report();
    }, REPORT_MS);
    void v.play().catch(() => undefined); // autoplay; errors arrive as "error" events
    return () => {
      clearInterval(reporter);
      v.removeEventListener("loadedmetadata", onMeta);
      v.removeEventListener("playing", onPlaying);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("error", onError);
      v.removeEventListener("ended", onEnded);
      v.removeEventListener("seeked", onSeeked);
      v.removeEventListener("waiting", onWaiting);
      client.attach(null);
      v.pause();
      v.removeAttribute("src");
      v.load(); // release the decoder
    };
    // The stream is fixed for this mount (a new stream remounts the player).
  }, []);

  useEffect(() => {
    showOsd();
    return () => clearTimeout(osdTimer.current);
  }, [showOsd]);

  const choose = useCallback(
    (c: Choice) => {
      setPanel(null);
      if (!player) return;
      void call("media.select_track", { player, kind: c.kind, track: c.track }).catch(() => undefined);
    },
    [call, player],
  );

  // Remote keys. Capture phase on window: the shell's handlers check for a player and step
  // aside, so nothing behind the video reacts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = video.current;
      if (!v) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const k = e.keyCode;
      if (panel !== null) {
        if (k === KEY.UP) setPanel(Math.max(0, panel - 1));
        else if (k === KEY.DOWN) setPanel(Math.min(choices.length - 1, panel + 1));
        else if (k === KEY.ENTER) {
          const c = choices[panel];
          if (c) choose(c);
        } else if (k === KEY.BACK || k === KEY.ESCAPE || k === KEY.LEFT) setPanel(null);
        return;
      }
      showOsd();
      switch (k) {
        case KEY.ENTER:
        case KEY.SPACE:
        case KEY.PLAY_PAUSE:
          if (v.paused) void v.play().catch(() => undefined);
          else v.pause();
          break;
        case KEY.PLAY:
          void v.play().catch(() => undefined);
          break;
        case KEY.PAUSE:
          v.pause();
          break;
        case KEY.LEFT:
        case KEY.REWIND:
          v.currentTime = Math.max(0, v.currentTime - SEEK_STEP);
          break;
        case KEY.RIGHT:
        case KEY.FAST_FORWARD:
          v.currentTime = Math.min(v.duration || Infinity, v.currentTime + SEEK_STEP);
          break;
        case KEY.UP:
        case KEY.DOWN: {
          if (!choices.length) break;
          const current = choices.findIndex((c) =>
            c.kind === "subtitle" ? c.track === playing.subtitle : false,
          );
          setPanel(current >= 0 ? current : 0);
          break;
        }
        case KEY.BACK:
        case KEY.ESCAPE:
        case KEY.STOP:
          screen?.ended();
          break;
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [panel, choices, choose, showOsd, playing.subtitle]);

  const subtitles = (stream.subtitles ?? []).filter((s) => s.url);
  const progress = time.of > 0 ? Math.min(1, time.at / time.of) : 0;
  return (
    <div className={`player ${osd || paused || panel !== null ? "with-osd" : ""}`}>
      <video ref={video} className="player-video" src={stream.url} crossOrigin="anonymous" autoPlay playsInline>
        {subtitles.map((s) => (
          <track key={s.id} data-id={s.id} kind="subtitles" src={s.url ?? undefined} label={s.label} srcLang={s.language ?? undefined} />
        ))}
      </video>
      {!started && <div className="player-loading">{t("player.loading")}</div>}
      <div className="player-osd">
        <div className="player-title">
          <span>{item?.title ?? ""}</span>
          {item?.subtitle && <span className="muted">{item.subtitle}</span>}
          {paused && <span className="player-paused">{t("player.paused")}</span>}
        </div>
        <div className="player-bar">
          <span>{clock(time.at)}</span>
          <div className="player-track">
            <div className="player-fill" style={{ width: `${(progress * 100).toFixed(2)}%` }} />
          </div>
          <span>{clock(time.of)}</span>
        </div>
        <div className="player-hint muted">{t("player.hint")}</div>
      </div>
      {panel !== null && (
        <div className="player-panel">
          {choices.map((c, i) => {
            const header =
              i === 0 || choices[i - 1]?.kind !== c.kind ? (
                <div className="player-panel-head">{t(c.kind === "audio" ? "player.audio" : "player.subtitles")}</div>
              ) : null;
            const selected = c.kind === "audio" ? c.track === playing.audio : c.track === playing.subtitle;
            return (
              <div key={`${c.kind}:${c.track ?? "off"}`}>
                {header}
                <div className={`player-choice ${i === panel ? "focused" : ""} ${selected ? "selected" : ""}`}>{c.label}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
