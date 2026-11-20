// A live picture: any `video` entity (a camera, a screen), wherever it shows
// (architecture §5.7). It tries WebRTC (under half a second behind), then MSE through
// the hub, then MJPEG, and remembers for the rest of the session which one worked. It
// starts muted (browsers block sound that starts by itself) and runs only while it's on
// screen and the page is visible, so the camera is on only while someone watches.
import { useFocusable } from "../components/shelter/focus";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { EntityOut, Video } from "../api.gen";
import { useBackHandler } from "../back";
import { stateOf, useSurface } from "../hooks";
import { defineMessages } from "../i18n";
import { cx, Pressable, reveal } from "../ui/controls";
import { Maximize, Minimize, Volume2, VolumeX } from "lucide-react";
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

/** Plays `entity` while `active`. Draw `videoRef` as a <video>, or `mjpeg` as an <img>. */
export function useStream(entity: EntityOut, active: boolean): StreamState {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [method, setMethod] = useState<StreamMethod | null>(null);
  const [status, setStatus] = useState<StreamStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const id = entity.id;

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
function ratioOf(size: string | null | undefined): number | null {
  const m = /^(\d+)x(\d+)$/.exec(size ?? "");
  return m ? Number(m[2]) / Number(m[1]) : null;
}

const useT = defineMessages({
  en: {
    "video.live": "Live",
    "video.starting": "Starting…",
    "video.failed": "The picture isn't coming through.",
    "video.retry": "Try again",
    "video.unmute": "Turn the sound on",
    "video.mute": "Turn the sound off",
    "video.fullscreen": "Full screen",
    "video.exitFullscreen": "Leave full screen",
  },
  el: {
    "video.live": "Ζωντανά",
    "video.starting": "Ξεκινά…",
    "video.failed": "Η εικόνα δεν έρχεται.",
    "video.retry": "Ξανά",
    "video.unmute": "Άνοιγμα ήχου",
    "video.mute": "Κλείσιμο ήχου",
    "video.fullscreen": "Πλήρης οθόνη",
    "video.exitFullscreen": "Έξοδος από πλήρη οθόνη",
  },
});

export interface VideoViewProps {
  entity: EntityOut;
  className?: string;
}

/** The live picture of a `video` entity, with its LIVE badge, sound and full-screen
 * buttons, and notes. Full screen is the browser's own on phones and computers (the
 * system player on an iPhone, which can't make anything else full screen), and fills the
 * app on the TV. On the TV it's focusable: OK opens full screen, and there turns the sound
 * on and off; Back leaves full screen. */
export function VideoView({ entity, className }: VideoViewProps) {
  const t = useT();
  const v = stateOf<Video>(entity);
  const box = useRef<HTMLDivElement | null>(null);
  const active = useOnScreen(box);
  const s = useStream(entity, active);
  const [muted, setMuted] = useState(true);
  const hasAudio = Boolean(v?.audio) && s.method !== "mjpeg";
  const toggleSound = () => {
    if (hasAudio) setMuted((m) => !m);
  };
  const tv = useSurface() === "tv";
  const [full, setFull] = useState(false);
  const enterFull = () => {
    const el = box.current;
    if (!tv && el && typeof el.requestFullscreen === "function" && document.fullscreenEnabled !== false) {
      el.requestFullscreen().then(() => setFull(true), () => setFull(true));
      return;
    }
    const video = s.videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!tv && video?.webkitEnterFullscreen && s.method !== "mjpeg") {
      video.webkitEnterFullscreen(); // iPhone: its own player, sound button included
      return;
    }
    setFull(true); // the TV, or nothing better: fill the app
  };
  const leaveFull = () => {
    if (document.fullscreenElement && document.fullscreenElement === box.current) void document.exitFullscreen?.();
    setFull(false);
  };
  useEffect(() => {
    const sync = () => {
      if (!document.fullscreenElement && !tv) setFull(false); // left with Esc or a gesture
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [tv]);
  useBackHandler(() => {
    if (!full) return false;
    leaveFull();
    return true;
  });
  const { ref, focused } = useFocusable<object, HTMLDivElement>({
    onEnterPress: () => (full ? toggleSound() : enterFull()),
    onFocus: reveal,
  });
  const setRefs = (el: HTMLDivElement | null) => {
    box.current = el;
    (ref as { current: HTMLDivElement | null }).current = el;
  };
  useEffect(() => {
    if (s.videoRef.current) s.videoRef.current.muted = muted;
  }, [muted, s.videoRef, s.status]);

  // The frame takes the picture's shape: the stream's size until the picture says.
  const [shape, setShape] = useState<number | null>(null);
  const ratio = shape ?? ratioOf(v?.size) ?? 9 / 16;
  const measure = (w: number, h: number) => {
    if (w > 0 && h > 0) setShape(h / w);
  };
  const note = s.status === "failed" ? (s.error ?? v?.error ?? t("video.failed")) : null;
  return (
    <div
      ref={setRefs}
      className={cx("video-view", focused && "focused", full && "full", className)}
      style={full ? undefined : { paddingTop: `${(ratio * 100).toFixed(3)}%` }}
      data-method={s.method ?? undefined}
    >
      {active && s.method && s.method !== "mjpeg" && (
        <video
          ref={s.videoRef}
          muted={muted}
          autoPlay
          playsInline
          disablePictureInPicture
          onLoadedMetadata={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          onResize={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
        />
      )}
      {s.mjpeg && (
        <img
          key={s.mjpeg.src}
          src={s.mjpeg.src}
          alt=""
          onLoad={(e) => {
            measure(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
            s.mjpeg?.onLoad();
          }}
          onError={s.mjpeg.onError}
        />
      )}
      {s.status === "live" && <span className="video-live">{t("video.live")}</span>}
      {s.status === "live" && hasAudio && (
        <Pressable
          className="button icon video-sound"
          label={muted ? t("video.unmute") : t("video.mute")}
          onPress={toggleSound}
        >
          {muted ? <VolumeX size="1.25em" aria-hidden /> : <Volume2 size="1.25em" aria-hidden />}
        </Pressable>
      )}
      {s.status === "live" && (
        <Pressable
          className="button icon video-full"
          label={full ? t("video.exitFullscreen") : t("video.fullscreen")}
          onPress={full ? leaveFull : enterFull}
        >
          {full ? <Minimize size="1.25em" aria-hidden /> : <Maximize size="1.25em" aria-hidden />}
        </Pressable>
      )}
      {s.status === "starting" && <div className="video-note">{t("video.starting")}</div>}
      {note !== null && (
        <div className="video-note">
          <span>{note}</span>
          <Pressable className="button" onPress={s.retry}>
            {t("video.retry")}
          </Pressable>
        </div>
      )}
    </div>
  );
}
