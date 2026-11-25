// A stream source's live picture (architecture §7.2), through the media connection's `live/`
// routes. It tries WebRTC (under half a second behind), then MSE, then MJPEG, and remembers
// for the rest of the session which one worked. It runs only while its picture is on screen
// and the page is visible, so the camera is on only while someone watches.
import type { Entity } from "@shelter/sdk";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { mseSupported, playMse } from "./mse";
import { liveUrl } from "./routes";
import type { MediaItem, MediaTrack } from "./types.gen";
import { playWebRtc } from "./webrtc";

export interface SubtitleTrack extends MediaTrack {
  /** WebVTT to load; null when burned in. */
  url?: string | null;
}

/** A file a player loads as it is (a `UrlStream`), its URLs ready to load: the media
 * connection's `stream/` routes. */
export interface FileStream {
  kind: "url";
  url: string;
  /** e.g. video/mp4 */
  mime?: string | null;
  /** What is playing, for display. */
  item?: MediaItem | null;
  start?: number;
  duration?: number | null;
  audio_tracks?: MediaTrack[];
  audio_track?: string | null;
  subtitles?: SubtitleTrack[];
  subtitle?: string | null;
  /** Encoded for this player: another audio track needs a reload. */
  transcoded?: boolean;
  /** The library's playback session, opaque. */
  session?: string | null;
}

/** A stream source's live picture. */
export interface LiveStream {
  kind: "live";
  stream_source: string;
  /** The source's name. */
  title: string;
}

/** What `StreamPlayer` plays, and what the media connection tells a screen to play: the
 * models of `shelter_media_plugin.screen.messages`, which change with these types. */
export type PlayerStream = FileStream | LiveStream;

/** What a stream source's state may say of its picture: a camera writes its `StreamStatus`
 * there. */
export interface PictureStatus {
  /** e.g. 1280x720 */
  size?: string | null;
  /** Why it does not work, in plain words. */
  error?: string | null;
}

export type StreamMethod = "webrtc" | "mse" | "mjpeg";
export type StreamStatus = "idle" | "starting" | "live" | "failed";

const TIMEOUT_MS: Record<Exclude<StreamMethod, "mjpeg">, number> = { webrtc: 5000, mse: 8000 };
const ORDER: StreamMethod[] = ["webrtc", "mse", "mjpeg"];

// What worked last, for the rest of the session (a network that blocks WebRTC for one
// stream blocks it for all).
let preferred: StreamMethod | null = null;

/** Tests: forget what worked. */
export function forgetStreamMethod(): void {
  preferred = null;
}

/** A photo from the stream, as a URL for an <img> or a download (new each call). */
export function snapshotUrl(connection: string, source: string): string {
  return `${liveUrl(connection, source, "snapshot.jpg")}?_=${Date.now()}`;
}

export interface StreamState {
  method: StreamMethod | null;
  status: StreamStatus;
  error: string | null;
  /** For WebRTC and MSE. */
  videoRef: RefObject<HTMLVideoElement | null>;
  /** For MJPEG: the <img>'s source, and what to call when it loads or fails. */
  mjpeg: { src: string; onLoad(): void; onError(): void } | null;
  retry(): void;
}

/** A stream source's live picture, for `StreamPlayer`. */
export function liveStream(source: Entity): LiveStream {
  return { kind: "live", stream_source: source.id, title: source.name };
}

/** Plays stream source `source` through the media connection `connection` while both are
 * set and `active`: `StreamPlayer`'s live engine. Draw `videoRef` as a <video>, or `mjpeg` as
 * an <img>. */
export function useLive(connection: string | null, source: string, active: boolean): StreamState {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [method, setMethod] = useState<StreamMethod | null>(null);
  const [status, setStatus] = useState<StreamStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active || connection === null) {
      setStatus("idle");
      setMethod(null);
      return;
    }
    const abort = new AbortController();
    let stop: (() => void) | null = null;
    const lost = () => {
      if (abort.signal.aborted) return;
      setStatus("failed");
      setError(null);
    };
    setStatus("starting");
    setError(null);
    const start = preferred ? ORDER.slice(ORDER.indexOf(preferred)) : ORDER;
    void (async () => {
      let lastError: string | null = null;
      for (const m of start) {
        if (abort.signal.aborted) return;
        if (m === "mse" && !mseSupported()) continue;
        if (m === "mjpeg") {
          setError(lastError); // shown if the <img> fails too
          setMethod("mjpeg"); // the <img> decides: onLoad / onError
          return;
        }
        setMethod(m);
        const video = await waitFor(() => videoRef.current, abort.signal);
        if (!video) return;
        const tryOne = new AbortController();
        const onAbort = () => tryOne.abort();
        abort.signal.addEventListener("abort", onAbort);
        const timer = setTimeout(() => tryOne.abort(), TIMEOUT_MS[m]);
        try {
          const play = m === "webrtc" ? playWebRtc : playMse;
          stop = await play(liveUrl(connection, source, m), video, tryOne.signal, lost);
          if (abort.signal.aborted) {
            stop();
            return;
          }
          preferred = m;
          setStatus("live");
          return;
        } catch (err) {
          lastError = err instanceof Error && err.name !== "AbortError" ? err.message : lastError;
        } finally {
          clearTimeout(timer);
          abort.signal.removeEventListener("abort", onAbort);
        }
      }
      if (!abort.signal.aborted) {
        setStatus("failed");
        setError(lastError);
      }
    })();
    return () => {
      abort.abort();
      stop?.();
    };
  }, [connection, source, active, attempt]);

  const retry = useCallback(() => {
    preferred = null; // the network may have changed: try the best way again
    setAttempt((n) => n + 1);
  }, []);

  const mjpeg =
    active && connection !== null && method === "mjpeg" && status !== "failed"
      ? {
          src: `${liveUrl(connection, source, "mjpeg")}?_=${attempt}`,
          onLoad: () => {
            preferred = "mjpeg";
            setStatus("live");
          },
          onError: () => setStatus("failed"),
        }
      : null;
  return { method, status, error, videoRef, mjpeg, retry };
}

/** Resolves with `get()` once it isn't null (a ref filled by the next render). */
async function waitFor<T>(get: () => T | null, signal: AbortSignal): Promise<T | null> {
  for (let i = 0; i < 50 && !signal.aborted; i++) {
    const v = get();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  return get();
}

/** True while `ref`'s element is on screen and the page is visible. */
export function useOnScreen(ref: RefObject<Element | null>): boolean {
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState !== "hidden");
  useEffect(() => {
    const on = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) setInView(e.isIntersecting);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return inView && pageVisible;
}

/** "1280x960" -> height / width. */
export function ratioOf(size: string | null | undefined): number | null {
  const m = /^(\d+)x(\d+)$/.exec(size ?? "");
  return m ? Number(m[2]) / Number(m[1]) : null;
}
