// Watching a live picture over MSE: fMP4 in the body of a GET of the hub's own `mse` route
// (and so its HTTPS), for networks where WebRTC can't get through. The codecs we can play go
// in the query; go2rtc chooses from them, and its MIME type is the body's `content-type`.
// A GET body cannot say why it broke off: the reason is the source's `error`, which the
// picture shows from the source's state.
import { liveUrl } from "./routes";
import { playing } from "./webrtc";

const CODECS = [
  "avc1.640029",
  "avc1.64002A",
  "avc1.640033",
  "avc1.4D401F",
  "avc1.42E01E",
  "mp4a.40.2",
  "opus",
];
const KEEP_SECONDS = 10; // buffered video kept behind the playhead
const LATE_SECONDS = 1.5; // further behind live than this: jump ahead

type MediaSourceClass = typeof MediaSource;

function mediaSourceClass(): MediaSourceClass | null {
  const w = window as unknown as {
    ManagedMediaSource?: MediaSourceClass;
    MediaSource?: MediaSourceClass;
  };
  return w.ManagedMediaSource ?? w.MediaSource ?? null; // ManagedMediaSource: iPhone Safari
}

export function mseSupported(): boolean {
  return mediaSourceClass() !== null;
}

/** Plays stream source `source` of the media connection `connection` in `video`, as
 * `playWebRtc`. */
export async function playMse(
  connection: string,
  source: string,
  video: HTMLVideoElement,
  signal: AbortSignal,
  onLost: () => void,
): Promise<() => void> {
  const MS = mediaSourceClass();
  if (!MS) throw new Error("no MSE here");
  const codecs = CODECS.filter((c) =>
    MS.isTypeSupported(`video/mp4; codecs="${c}"`),
  );
  // Aborting the request frees its connection: over HTTP/1.1 a browser has six per host.
  const request = new AbortController();
  const ms = new MS();
  const objectUrl = URL.createObjectURL(ms);
  let stopped = false;
  const stop = () => {
    stopped = true;
    request.abort();
    video.removeAttribute("src");
    video.load?.();
    URL.revokeObjectURL(objectUrl);
  };
  const onAbort = () => request.abort();
  signal.addEventListener("abort", onAbort);
  try {
    (
      video as HTMLVideoElement & { disableRemotePlayback?: boolean }
    ).disableRemotePlayback = true;
    video.src = objectUrl;
    const url = liveUrl(connection, source, "mse", {
      codecs: codecs.join(","),
    });
    const [response] = await Promise.all([
      fetch(url, {
        credentials: "same-origin",
        cache: "no-store",
        signal: request.signal,
      }),
      event(ms, "sourceopen", signal),
    ]);
    if (!response.ok || !response.body)
      throw new Error(await refusal(response));
    const buffer = ms.addSourceBuffer(
      response.headers.get("content-type") ?? "",
    );
    buffer.mode = "segments";
    const queue: Uint8Array<ArrayBuffer>[] = [];
    const pump = () => {
      if (buffer.updating) return;
      const next = queue.shift();
      if (next) {
        buffer.appendBuffer(next);
        return;
      }
      const ranges = buffer.buffered;
      if (ranges.length) {
        const end = ranges.end(ranges.length - 1);
        if (end - video.currentTime > LATE_SECONDS)
          video.currentTime = end - 0.3;
        const start = ranges.start(0);
        if (video.currentTime - start > KEEP_SECONDS * 2)
          buffer.remove(start, video.currentTime - KEEP_SECONDS);
      }
    };
    buffer.addEventListener("updateend", pump);
    const reader = response.body.getReader();
    void (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          // Copied: its type allows a shared buffer, which `appendBuffer` refuses.
          queue.push(new Uint8Array(value));
          pump();
        }
      } catch {
        // Stopped, or the hub broke it off: either way it has ended.
      }
      if (!stopped) onLost();
    })();
    await playing(video, signal);
    return stop;
  } catch (err) {
    stop();
    throw err;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

/** The hub's reason for refusing, from its error body. */
async function refusal(response: Response): Promise<string> {
  const data: unknown = await response.json().catch(() => null);
  if (data && typeof data === "object") {
    const d = data as { error?: { message?: string }; detail?: unknown };
    if (d.error?.message) return d.error.message;
    if (typeof d.detail === "string") return d.detail;
  }
  return `HTTP ${response.status}`;
}

function event(
  target: EventTarget,
  name: string,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    target.addEventListener(name, () => resolve(), { once: true });
    target.addEventListener(
      "error",
      () => reject(new Error(`${name} failed`)),
      { once: true },
    );
    signal.addEventListener("abort", () =>
      reject(new DOMException("aborted", "AbortError")),
    );
  });
}
