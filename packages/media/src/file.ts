// A library's file stream, through the media connection (architecture §7.2): the file
// itself, or an HLS transcode. HLS plays natively where the browser can (Safari, an iPhone),
// else through hls.js, which loads only then.
import type { FileStream } from "./types.gen";

export const HLS_MIME = "application/vnd.apple.mpegurl";

/** The parts of a <video> the track helpers use (tests pass a fake). */
export interface TrackedVideo {
  audioTracks?: {
    length: number;
    [index: number]: { enabled: boolean } | undefined;
  };
  querySelectorAll(
    selector: "track",
  ): ArrayLike<{ dataset: DOMStringMap; track: { mode: TextTrackMode } }>;
}

/** Loads `stream` into `video`. What it sets up is undone the moment `signal` aborts, so a
 * load that resolves late never touches the next one. A fatal error after the start comes
 * through `onError`. */
export async function playFile(
  video: HTMLVideoElement,
  stream: FileStream,
  onError: (message: string) => void,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;
  const start = stream.start ?? 0;
  if (stream.mime !== HLS_MIME || video.canPlayType(HLS_MIME) !== "") {
    const seekToStart = () => {
      if (start > 0 && Math.abs(video.currentTime - start) > 1)
        video.currentTime = start;
    };
    video.addEventListener("loadedmetadata", seekToStart, { once: true });
    video.src = stream.url;
    signal.addEventListener("abort", () => {
      video.removeEventListener("loadedmetadata", seekToStart);
      release(video);
    });
    return;
  }
  const { default: Hls } = await import("hls.js");
  if (signal.aborted) return;
  if (!Hls.isSupported())
    throw new Error("This browser can't play this video.");
  const hls = new Hls({ startPosition: start });
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (data.fatal) onError(data.error?.message || data.details);
  });
  hls.loadSource(stream.url);
  hls.attachMedia(video);
  signal.addEventListener("abort", () => {
    hls.destroy();
    release(video);
  });
}

/** Frees the decoder at once, not when the element is collected. */
function release(video: HTMLVideoElement): void {
  video.pause();
  video.removeAttribute("src");
  video.load();
}

/** Shows one subtitle track (by id), or none. Each <track> carries `data-id`. */
export function setSubtitle(video: TrackedVideo, id: string | null): void {
  const tracks = video.querySelectorAll("track");
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (t)
      t.track.mode = id != null && t.dataset.id === id ? "showing" : "disabled";
  }
}

/** Enables one audio track. The video lists its tracks in the stream's order. */
export function setAudio(
  video: TrackedVideo,
  stream: FileStream,
  id: string | null,
): void {
  const list = video.audioTracks;
  const index = (stream.audio_tracks ?? []).findIndex((t) => t.id === id);
  if (!list || index < 0 || index >= list.length) return;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t) t.enabled = i === index;
  }
}
