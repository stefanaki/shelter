// The full-screen player of this client's own media player (architecture §7.2, docs/ui.md
// §8.6): what the media connection sends on its `screen` channel plays here, through
// `@shelter/media`'s StreamPlayer. Its bar holds the player's own controls (SeekBar,
// PlayerControls, tracks), which act through the hub as on any player. The keys, the play button a blocked start
// needs and the lock screen act on the <video> at once; its reports tell the hub.
import {
  IDLE_PLAYBACK,
  PlayerControls,
  SeekBar,
  StreamPlayer,
  type Playback,
  type StreamPlayerHandle,
} from "@shelter/media";
import { IconButton, Spinner } from "@shelter/sdk";
import {
  ArrowsInIcon,
  ArrowsOutIcon,
  PlayIcon,
  SpeakerHighIcon,
  SpeakerXIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { screenClient, useHub } from "../core/hub";
import { useDetail } from "../host/Detail";
import { useBar, useKeys, useMediaSession, useReports } from "./hooks";
import { PlayOn } from "./PlayOn";
import type { Playing } from "./screen";
import { Tracks } from "./Tracks";

const REPORT_MS = 10_000;

export function WebPlayer() {
  const playing = useStore(screenClient.state, (s) => s.playing);
  // A new play request mounts a fresh <video>.
  return playing ? <Overlay key={playing.key} playing={playing} /> : null;
}

function Overlay({ playing }: { playing: Playing }) {
  const t = useHub((s) => s.t);
  const own = useStore(screenClient.state, (s) => s.player);
  const entity = useHub((s) => (own ? s.entities[own] : undefined));
  const player = useRef<StreamPlayerHandle | null>(null);
  const [playback, setPlayback] = useState<Playback>(IDLE_PLAYBACK);
  const [full, setFull] = useState(false);
  // A camera starts muted: browsers let a muted picture start without a tap.
  const [muted, setMuted] = useState(playing.stream.kind === "live");
  const bar = useBar(playback.state === "playing");
  const stream = playing.stream;
  const item = stream.kind === "url" ? stream.item : null;
  const title = stream.kind === "url" ? (item?.title ?? "") : stream.title;

  const reports = useReports();
  const onPlayback = (p: Playback) => {
    setPlayback(p);
    screenClient.attach(player.current?.video ?? null);
    reports(p);
  };
  useEffect(() => () => screenClient.attach(null), []);
  // A modal detail (a camera's, a film's) would sit over the player and take its clicks.
  useEffect(() => useDetail.getState().close(), []);

  // Progress for the source between the events, as the TV does.
  useEffect(() => {
    const timer = setInterval(() => {
      if (player.current?.video && !player.current.video.paused)
        screenClient.report();
    }, REPORT_MS);
    return () => clearInterval(timer);
  }, []);

  const close = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    screenClient.ended();
  };
  const toggle = () => {
    const video = player.current?.video;
    if (video?.paused) player.current?.play();
    else player.current?.pause();
  };
  const skip = (by: number) => {
    const video = player.current?.video;
    if (video && stream.kind !== "live")
      player.current?.seek(Math.max(0, video.currentTime + by));
  };
  useKeys({ toggle, skip, close });
  useMediaSession(playing, {
    toggle,
    skip,
    close,
    play: () => player.current?.play(),
    pause: () => player.current?.pause(),
  });

  useEffect(() => {
    const sync = () =>
      setFull(document.fullscreenElement === document.documentElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const enterFull = () => {
    // The whole page, which the player covers: menus and tooltips portal to the body, and
    // the browser shows nothing outside the full-screen element.
    const el = document.documentElement;
    if (
      typeof el.requestFullscreen === "function" &&
      document.fullscreenEnabled !== false
    ) {
      void el.requestFullscreen().catch(() => undefined);
      return;
    }
    const video = player.current?.video as
      (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    video?.webkitEnterFullscreen?.(); // an iPhone: its own player
  };

  const waiting =
    playback.state === "starting" || playback.state === "buffering";
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-web-player
      className="fixed inset-0 z-50 flex flex-col bg-background text-foreground"
      onPointerMove={bar.show}
      onPointerDown={bar.show}
    >
      <StreamPlayer
        ref={player}
        stream={stream}
        muted={muted}
        className="absolute inset-0 size-full object-contain"
        onPlayback={onPlayback}
      />
      {waiting && !playback.blocked && (
        <Spinner className="absolute inset-0 m-auto size-12" />
      )}
      {playback.blocked && (
        <button
          type="button"
          aria-label={t("player.play")}
          className="absolute inset-0 m-auto flex size-20 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-popover"
          onClick={() => player.current?.play()}
        >
          <PlayIcon weight="fill" className="size-9" aria-hidden />
        </button>
      )}
      {playback.state === "failed" && (
        <p
          role="alert"
          className="absolute inset-x-4 top-1/2 text-center text-sm"
        >
          {t("player.failed", { error: playback.error ?? "" })}
        </p>
      )}
      <div
        className={`relative flex items-start gap-3 bg-linear-to-b from-background/80 to-transparent p-4 transition-opacity ${bar.shown ? "opacity-100" : "opacity-0"}`}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-lg font-semibold">{title}</h2>
          {item?.subtitle && (
            <p className="truncate text-sm text-muted-foreground">
              {item.subtitle}
            </p>
          )}
        </div>
        {stream.kind === "live" && (
          <IconButton
            icon={muted ? SpeakerXIcon : SpeakerHighIcon}
            label={muted ? t("player.unmute") : t("player.mute")}
            variant="ghost"
            onClick={() => setMuted((m) => !m)}
          />
        )}
        <PlayOn stream={stream} />
        <IconButton
          icon={full ? ArrowsInIcon : ArrowsOutIcon}
          label={full ? t("player.exitFullscreen") : t("player.fullscreen")}
          variant="ghost"
          onClick={full ? () => void document.exitFullscreen?.() : enterFull}
        />
        <IconButton
          icon={XIcon}
          label={t("player.close")}
          variant="ghost"
          onClick={close}
        />
      </div>
      <div className="flex-1" />
      {entity && (
        <div
          className={`relative flex flex-col gap-2 bg-linear-to-t from-background/80 to-transparent p-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-opacity ${bar.shown ? "opacity-100" : "opacity-0"}`}
          data-player-bar
        >
          {stream.kind !== "live" && <SeekBar entity={entity} />}
          <div className="flex items-center justify-center gap-2">
            <PlayerControls entity={entity} compact />
            <Tracks entity={entity} />
          </div>
        </div>
      )}
    </div>
  );
}
