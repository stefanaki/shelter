// Fullscreen video on the TV, for streams the hub sends this screen (core/screen.ts).
//
// Remote: OK (or play/pause) pauses and plays; left and right seek 10 s (hold to repeat); up
// and down choose audio and subtitles; Back stops. Track changes go through the hub
// (media.select_track), which either tells us to switch locally or sends a new stream (a
// transcode's audio, burned-in subtitles).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clock, Progress, type MediaTrack } from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
import { Badge } from "@shelter/sdk/ui/badge";
import { Kbd } from "@shelter/sdk/ui/kbd";
import { ArrowElbowDownLeft, ArrowUUpLeft, CaretLeft, CaretRight, CaretUpDown, Check } from "@phosphor-icons/react";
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
  const shown = osd || paused || panel !== null;
  return (
    <div className="fixed inset-0 z-40 bg-background" data-player data-osd={shown || undefined}>
      <video ref={video} className="h-full w-full object-contain" src={stream.url} crossOrigin="anonymous" autoPlay playsInline>
        {subtitles.map((s) => (
          <track key={s.id} data-id={s.id} kind="subtitles" src={s.url ?? undefined} label={s.label} srcLang={s.language ?? undefined} />
        ))}
      </video>
      {!started && (
        <div className="absolute inset-0 flex items-center justify-center text-xl text-muted-foreground">
          <span className="animate-pulse">{t("player.loading")}</span>
        </div>
      )}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 flex flex-col gap-4 bg-gradient-to-t from-background via-background/80 to-transparent px-12 pb-10 pt-24 opacity-0",
          shown && "opacity-100",
        )}
      >
        <div className="flex min-w-0 items-baseline gap-4">
          <span className="truncate text-2xl font-semibold">{item?.title ?? ""}</span>
          {item?.subtitle && <span className="truncate text-lg text-muted-foreground">{item.subtitle}</span>}
          {paused && <Badge variant="secondary">{t("player.paused")}</Badge>}
        </div>
        <div className="flex items-center gap-4 font-mono text-sm tabular-nums">
          <span>{clock(time.at)}</span>
          <Progress value={progress * 100} className="h-1.5 flex-1" />
          <span>{clock(time.of)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-6 text-sm text-muted-foreground">
          <Hint keys={[<ArrowElbowDownLeft key="ok" />]} label={t("player.hintPause")} />
          <Hint keys={[<CaretLeft key="l" />, <CaretRight key="r" />]} label={t("player.hintSeek")} />
          <Hint keys={[<CaretUpDown key="ud" />]} label={t("player.hintTracks")} />
          <Hint keys={[<ArrowUUpLeft key="back" />]} label={t("player.hintStop")} />
        </div>
      </div>
      {panel !== null && (
        <div data-panel className="absolute right-12 top-1/2 flex w-96 -translate-y-1/2 flex-col gap-1 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg">
          {choices.map((c, i) => {
            const header =
              i === 0 || choices[i - 1]?.kind !== c.kind ? (
                <div className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t(c.kind === "audio" ? "player.audio" : "player.subtitles")}
                </div>
              ) : null;
            const selected = c.kind === "audio" ? c.track === playing.audio : c.track === playing.subtitle;
            return (
              <div key={`${c.kind}:${c.track ?? "off"}`}>
                {header}
                <div
                  data-choice
                  data-focused={i === panel || undefined}
                  aria-selected={selected}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-3 py-2 text-base",
                    i === panel && "bg-accent text-accent-foreground ring-2 ring-ring",
                  )}
                >
                  <Check className={cn("h-4 w-4", !selected && "invisible")} aria-hidden />
                  {c.label}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A remote key and what it does, in the player's hint line. */
function Hint({ keys, label }: { keys: React.ReactNode[]; label: string }) {
  return (
    <span className="flex items-center gap-2">
      {keys.map((k, i) => (
        <Kbd key={i} className="h-6 min-w-6 px-1.5 [&_svg]:h-4 [&_svg]:w-4">
          {k}
        </Kbd>
      ))}
      {label}
    </span>
  );
}
