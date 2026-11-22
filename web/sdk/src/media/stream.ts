// A `video` entity's stream (architecture §5.7). It tries WebRTC (under half a second
// behind), then MSE through the hub, then MJPEG, and remembers for the rest of the session
// which one worked. It runs only while its picture is on screen and the page is visible, so
// the camera is on only while someone watches.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { EntityOut, Stream } from "../api.gen";
import { mseSupported, playMse } from "./mse";
import { playWebRtc, streamUrl } from "./webrtc";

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
export function snapshotUrl(entityId: string): string {
  return `${streamUrl(entityId, "snapshot.jpg")}?_=${Date.now()}`;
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

/** A `video` entity's live picture as a `Stream`, for `StreamPlayer`. */
export function liveStream(entity: EntityOut): Stream {
  return { kind: "live", url: streamUrl(entity.id, "mse"), video: entity.id, title: entity.name };
}

/** Plays `entity` while `active`. Draw `videoRef` as a <video>, or `mjpeg` as an <img>. */
export function useStream(entity: EntityOut, active: boolean): StreamState {
  return useLive(entity.id, active);
}

/** Plays the `video` entity `id` while `active`: `StreamPlayer`'s live engine. */
export function useLive(id: string, active: boolean): StreamState {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [method, setMethod] = useState<StreamMethod | null>(null);
  const [status, setStatus] = useState<StreamStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) {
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
          stop = await play(id, video, tryOne.signal, lost);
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
  }, [id, active, attempt]);

  const retry = useCallback(() => {
    preferred = null; // the network may have changed: try the best way again
    setAttempt((n) => n + 1);
  }, []);

  const mjpeg =
    active && method === "mjpeg" && status !== "failed"
      ? {
          src: `${streamUrl(id, "mjpeg")}?_=${attempt}`,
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
