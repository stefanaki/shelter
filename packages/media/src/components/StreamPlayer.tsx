// Plays any `PlayerStream` into one <video>: a library's file and a stream source's live
// picture alike. The file engine (file.ts) loads the file or its HLS transcode; the live
// engine (stream.ts) tries WebRTC, then MSE, then MJPEG while `active`. Callers see one
// `Playback` and one handle, whichever engine plays.
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { useMediaConnection } from "../client";
import { playFile, setAudio, setSubtitle } from "../file";
import {
  useLive,
  type PlayerStream,
  type StreamMethod,
  type StreamStatus,
} from "../stream";
import type { FileStream, LiveStream } from "../types.gen";

export type PlaybackState =
  "idle" | "starting" | "buffering" | "playing" | "paused" | "ended" | "failed";

export interface Playback {
  state: PlaybackState;
  /** Seconds into a file; null for a live picture. */
  position: number | null;
  duration: number | null;
  error: string | null;
  /** The browser would not start it without a tap: it waits, paused, for `play()`. */
  blocked: boolean;
  /** How a live picture comes; null for a file. */
  method: StreamMethod | null;
}

export const IDLE: Playback = {
  state: "idle",
  position: null,
  duration: null,
  error: null,
  blocked: false,
  method: null,
};

export interface StreamPlayerHandle {
  /** Null while a live picture comes as MJPEG (an <img>). */
  readonly video: HTMLVideoElement | null;
  play(): void;
  pause(): void;
  /** A file only. */
  seek(seconds: number): void;
  /** Starts again after a failure. */
  retry(): void;
}

export interface StreamPlayerProps {
  /** A new stream needs a new `key`: the player loads its stream once. */
  stream: PlayerStream;
  /** A live picture plays only while this holds: on screen, the page visible. */
  active?: boolean;
  /** A live picture starts muted, since browsers block sound that starts by itself. */
  muted?: boolean;
  className?: string;
  onPlayback?(playback: Playback): void;
  /** The picture's height over its width, once known. */
  onShape?(ratio: number): void;
  ref?: Ref<StreamPlayerHandle>;
}

export function StreamPlayer({ stream, ...props }: StreamPlayerProps) {
  return stream.kind === "live" ? (
    <LivePicture stream={stream} {...props} />
  ) : (
    <FilePicture stream={stream} {...props} />
  );
}

/** The latest value of a prop, for effects that must not restart when it changes. */
function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

function shapeOf(width: number, height: number): number | null {
  return width > 0 && height > 0 ? height / width : null;
}

function finite(n: number): number | null {
  return Number.isFinite(n) && n >= 0 ? n : null;
}

type PictureProps<S extends PlayerStream> = Omit<
  StreamPlayerProps,
  "stream"
> & { stream: S };

function FilePicture({
  stream,
  muted = false,
  className,
  onPlayback,
  onShape,
  ref,
}: PictureProps<FileStream>) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const report = useLatest(onPlayback);
  const shaped = useLatest(onShape);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const abort = new AbortController();
    let now: Playback = {
      ...IDLE,
      state: "starting",
      position: stream.start ?? 0,
      duration: stream.duration ?? null,
    };
    const emit = (change: Partial<Playback>) => {
      now = { ...now, ...change };
      report.current?.(now);
    };
    const fail = (error: string) => emit({ state: "failed", error });
    const where = () =>
      emit({
        position: finite(v.currentTime),
        duration: finite(v.duration) ?? stream.duration ?? null,
      });
    const shape = () => {
      const ratio = shapeOf(v.videoWidth, v.videoHeight);
      if (ratio) shaped.current?.(ratio);
    };
    const listeners: [string, () => void][] = [
      [
        "loadedmetadata",
        () => {
          setSubtitle(v, stream.subtitle ?? null);
          setAudio(v, stream, stream.audio_track ?? null);
          shape();
          where();
        },
      ],
      ["resize", shape],
      ["playing", () => emit({ state: "playing", blocked: false })],
      ["pause", () => !v.ended && emit({ state: "paused" })],
      ["waiting", () => emit({ state: "buffering" })],
      ["timeupdate", where],
      ["seeked", where],
      ["ended", () => emit({ state: "ended" })],
      [
        "error",
        () => fail(v.error?.message || `media error ${v.error?.code ?? "?"}`),
      ],
    ];
    for (const [name, on] of listeners) v.addEventListener(name, on);
    emit({});
    playFile(v, stream, fail, abort.signal).then(
      () => {
        if (abort.signal.aborted) return;
        v.play().catch((err: unknown) => {
          if (
            !abort.signal.aborted &&
            err instanceof DOMException &&
            err.name === "NotAllowedError"
          ) {
            emit({ state: "paused", blocked: true });
          }
        });
      },
      (err: unknown) => {
        if (!abort.signal.aborted)
          fail(err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      // Undoes the load at once: the next run may load into this <video> straight away.
      abort.abort();
      for (const [name, on] of listeners) v.removeEventListener(name, on);
    };
  }, [stream, attempt, report, shaped]);

  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted]);

  useImperativeHandle(
    ref,
    () => ({
      get video() {
        return video.current;
      },
      play: () => void video.current?.play().catch(() => undefined),
      pause: () => video.current?.pause(),
      seek: (seconds: number) => {
        if (video.current) video.current.currentTime = seconds;
      },
      retry: () => setAttempt((n) => n + 1),
    }),
    [],
  );

  const subtitles = (stream.subtitles ?? []).filter((s) => s.url);
  return (
    <video ref={video} className={className} playsInline>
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
  );
}

const LIVE_STATE: Record<StreamStatus, PlaybackState> = {
  idle: "idle",
  starting: "starting",
  live: "playing",
  failed: "failed",
};

function LivePicture({
  stream,
  active = true,
  muted = true,
  className,
  onPlayback,
  onShape,
  ref,
}: PictureProps<LiveStream>) {
  const s = useLive(useMediaConnection(), stream.stream_source, active);
  const report = useLatest(onPlayback);
  const measure = (width: number, height: number) => {
    const ratio = shapeOf(width, height);
    if (ratio) onShape?.(ratio);
  };

  useEffect(() => {
    report.current?.({
      ...IDLE,
      state: LIVE_STATE[s.status],
      error: s.error,
      method: s.method,
    });
  }, [s.status, s.error, s.method, report]);

  useEffect(() => {
    if (s.videoRef.current) s.videoRef.current.muted = muted;
  }, [muted, s.videoRef, s.status]);

  const { retry, videoRef } = s;
  useImperativeHandle(
    ref,
    () => ({
      get video() {
        return videoRef.current;
      },
      play: () => void videoRef.current?.play().catch(() => undefined),
      pause: () => videoRef.current?.pause(),
      seek: () => undefined,
      retry,
    }),
    [retry, videoRef],
  );

  return (
    <>
      {active && s.method && s.method !== "mjpeg" && (
        <video
          ref={videoRef}
          className={className}
          muted={muted}
          autoPlay
          playsInline
          disablePictureInPicture
          onLoadedMetadata={(e) =>
            measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)
          }
          onResize={(e) =>
            measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)
          }
        />
      )}
      {s.mjpeg && (
        <img
          key={s.mjpeg.src}
          src={s.mjpeg.src}
          alt=""
          className={className}
          onLoad={(e) => {
            measure(
              e.currentTarget.naturalWidth,
              e.currentTarget.naturalHeight,
            );
            s.mjpeg?.onLoad();
          }}
          onError={s.mjpeg.onError}
        />
      )}
    </>
  );
}
