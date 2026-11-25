// The full-screen player, for a stream the hub sends this screen (screen.ts).
//
// Remote: OK (or play/pause) pauses and resumes; left and right seek 10 s; Back stops. Audio
// and subtitles are the phone's to choose: the hub sends them as `select_track`. Paused for a
// minute, the idle screen covers the picture; the next key uncovers it.
//
// A `live` stream (a camera) plays over MSE (live.ts): it has no position, so left and right
// do nothing. Paused, its request is aborted; resumed, it starts again at the live edge. A
// body that breaks off gives no reason, so the stream source's `error` from its state is the
// reason the play fails with; that state may come a moment after the break.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "./api.gen";
import type { Translate } from "./i18n";
import { Idle } from "./Idle";
import { playLive, type Live } from "./live";
import type { Hub } from "./hub";
import { setAudio, setSubtitle, type Playing } from "./screen";
import { clock } from "./time";
import { KEY } from "./webos";

const SEEK_STEP = 10;
const REPORT_MS = 10_000;
const OSD_MS = 4000;
export const PAUSED_IDLE_MS = 60_000;
export const LOST = "the live picture broke off";
/** How long a broken-off picture waits for its source's state to say why. */
export const LOST_WAIT_MS = 1000;

function errorOf(state: { [k: string]: unknown } | null): string | null {
  const error = state?.error;
  return typeof error === "string" && error ? error : null;
}

/** Calls `failed` with why the live picture of `source` broke off: its source's `error`, from
 * its state now or within LOST_WAIT_MS, else LOST. The returned function cancels the wait. */
function whenLost(
  hub: Hub,
  source: string,
  failed: (error: string) => void,
): () => void {
  const now = errorOf(hub.stateOf(source));
  if (now !== null) {
    failed(now);
    return () => undefined;
  }
  const stop = () => {
    clearTimeout(timer);
    unwatch();
  };
  const finish = (error: string) => {
    stop();
    failed(error);
  };
  const timer = setTimeout(() => finish(LOST), LOST_WAIT_MS);
  const unwatch = hub.watchState(source, (state) => {
    const error = errorOf(state);
    if (error !== null) finish(error);
  });
  return stop;
}

export function Player({
  hub,
  playing,
  t,
  locale,
}: {
  hub: Hub;
  playing: Playing;
  t: Translate;
  locale: Locale;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [started, setStarted] = useState(false);
  const { stream } = playing;
  const file = stream.kind === "url" ? stream : null;
  const [time, setTime] = useState({
    at: file?.start ?? 0,
    of: file?.duration ?? 0,
  });
  const [osd, setOsd] = useState(true);
  const [asleep, setAsleep] = useState(false);
  // Counts the keys that woke the player, so the paused timer starts again.
  const [woken, setWoken] = useState(0);
  const osdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const asleepRef = useRef(asleep);
  asleepRef.current = asleep;
  const client = hub.screen;
  const item = file?.item ?? null;
  const title =
    stream.kind === "url" ? (stream.item?.title ?? "") : stream.title;
  const isLive = file === null;

  const showOsd = useCallback(() => {
    setOsd(true);
    clearTimeout(osdTimer.current);
    osdTimer.current = setTimeout(() => setOsd(false), OSD_MS);
  }, []);

  // The <video>: start position, tracks, events -> reports to the hub.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    client.attach(v);
    let first = true;
    let live: Live | null = null;
    let cancelLost: () => void = () => undefined;
    const connect = () => {
      if (stream.kind !== "live") return;
      const source = stream.stream_source;
      live = playLive(playing.connection, source, v, (error) => {
        if (error !== null) client.failed(error);
        else
          cancelLost = whenLost(hub, source, (reason) => client.failed(reason));
      });
    };
    connect();
    const onMeta = () => {
      if (!file) return;
      if (file.start > 0 && Math.abs(v.currentTime - file.start) > 1)
        v.currentTime = file.start;
      setSubtitle(v, playing.subtitle);
      setAudio(v, file, playing.audio);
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
      live?.stop();
      live = null;
    };
    const onPlay = () => {
      if (!isLive || live) return;
      connect();
      // The new source resets the video: play it again, at the live edge.
      void v.play().catch(() => undefined);
    };
    const onTime = () => {
      if (!isLive)
        setTime({
          at: v.currentTime,
          of: Number.isFinite(v.duration) ? v.duration : (file?.duration ?? 0),
        });
    };
    const onError = () =>
      client.failed(v.error?.message || `media error ${v.error?.code ?? "?"}`);
    const onEnded = () => client.ended();
    const onSeeked = () => client.report();
    const onWaiting = () => client.buffering();
    v.addEventListener("loadedmetadata", onMeta);
    v.addEventListener("playing", onPlaying);
    v.addEventListener("pause", onPause);
    v.addEventListener("play", onPlay);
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
      cancelLost();
      clearInterval(reporter);
      v.removeEventListener("loadedmetadata", onMeta);
      v.removeEventListener("playing", onPlaying);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("error", onError);
      v.removeEventListener("ended", onEnded);
      v.removeEventListener("seeked", onSeeked);
      v.removeEventListener("waiting", onWaiting);
      client.attach(null);
      live?.stop();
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

  // A still picture for hours would burn in, and webOS's screensaver is blocked.
  useEffect(() => {
    setAsleep(false);
    if (!paused) return;
    const timer = setTimeout(() => setAsleep(true), PAUSED_IDLE_MS);
    return () => clearTimeout(timer);
  }, [paused, woken]);

  // Capture phase on window: nothing behind the player reacts to the remote.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = video.current;
      if (!v) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (asleepRef.current) {
        setWoken((n) => n + 1);
        return;
      }
      showOsd();
      switch (e.keyCode) {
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
          if (!isLive) v.currentTime = Math.max(0, v.currentTime - SEEK_STEP);
          break;
        case KEY.RIGHT:
        case KEY.FAST_FORWARD:
          if (!isLive)
            v.currentTime = Math.min(
              v.duration || Infinity,
              v.currentTime + SEEK_STEP,
            );
          break;
        case KEY.BACK:
        case KEY.ESCAPE:
        case KEY.STOP:
          client.ended();
          break;
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [client, showOsd, isLive]);

  const subtitles = (file?.subtitles ?? []).filter((s) => s.url);
  const progress = time.of > 0 ? Math.min(1, time.at / time.of) : 0;
  const shown = osd || paused;
  return (
    <div className="player" data-player>
      <video
        ref={video}
        className="video"
        src={file?.url}
        crossOrigin="anonymous"
        autoPlay
        playsInline
      >
        {subtitles.map((s) => (
          <track
            key={s.id}
            data-id={s.id}
            kind="subtitles"
            src={s.url ?? undefined}
            label={s.label}
            srcLang={s.language ?? undefined}
          />
        ))}
      </video>
      {!started && (
        <div className="loading">
          <span className="pulse">{t("player.loading")}</span>
        </div>
      )}
      <div className="osd" data-osd={shown || undefined}>
        <div className="osd-title">
          <span className="title">{title}</span>
          {item?.subtitle && <span className="muted">{item.subtitle}</span>}
          {isLive && !paused && (
            <span className="badge live">{t("player.live")}</span>
          )}
          {paused && <span className="badge">{t("player.paused")}</span>}
        </div>
        {!isLive && (
          <div className="osd-time">
            <span>{clock(time.at)}</span>
            <div className="bar">
              <div
                className="bar-fill"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
            <span>{clock(time.of)}</span>
          </div>
        )}
        <div className="osd-hints">
          <Hint keys={[t("key.ok")]} label={t("player.hintPause")} />
          {!isLive && <Hint keys={["◀", "▶"]} label={t("player.hintSeek")} />}
          <Hint keys={[t("key.back")]} label={t("player.hintStop")} />
        </div>
      </div>
      {asleep && (
        <Idle
          t={t}
          locale={locale}
          paused={item ?? (title ? { title } : null)}
        />
      )}
    </div>
  );
}

/** A remote key and what it does, in the player's hint line. */
function Hint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="hint">
      {keys.map((k) => (
        <kbd key={k}>{k}</kbd>
      ))}
      {label}
    </span>
  );
}
