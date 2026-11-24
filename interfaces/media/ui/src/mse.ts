// Watching a live picture over MSE: fMP4 through the hub's own WebSocket (and so its HTTPS),
// for networks where WebRTC can't get through. The hub relays go2rtc's protocol: we send
// the codecs we can play, it answers with the MIME type it chose, then sends segments.
import { playing } from "./webrtc";

const CODECS = ["avc1.640029", "avc1.64002A", "avc1.640033", "avc1.4D401F", "avc1.42E01E",
  "mp4a.40.2", "opus"];
const KEEP_SECONDS = 10; // buffered video kept behind the playhead
const LATE_SECONDS = 1.5; // further behind live than this: jump ahead

type MediaSourceClass = typeof MediaSource;

function mediaSourceClass(): MediaSourceClass | null {
  const w = window as unknown as { ManagedMediaSource?: MediaSourceClass; MediaSource?: MediaSourceClass };
  return w.ManagedMediaSource ?? w.MediaSource ?? null; // ManagedMediaSource: iPhone Safari
}

export function mseSupported(): boolean {
  return mediaSourceClass() !== null && typeof WebSocket !== "undefined";
}

/** Plays the live picture at `url` (a path on the hub) in `video`, as `playWebRtc`. */
export async function playMse(
  url: string,
  video: HTMLVideoElement,
  signal: AbortSignal,
  onLost: () => void,
): Promise<() => void> {
  const MS = mediaSourceClass();
  if (!MS) throw new Error("no MSE here");
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${scheme}//${location.host}${url}`);
  ws.binaryType = "arraybuffer";
  const ms = new MS();
  const objectUrl = URL.createObjectURL(ms);
  let stopped = false;
  const stop = () => {
    stopped = true;
    ws.close();
    video.removeAttribute("src");
    video.load?.();
    URL.revokeObjectURL(objectUrl);
  };
  try {
    (video as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
    video.src = objectUrl;
    await Promise.all([event(ms, "sourceopen", signal), event(ws, "open", signal)]);
    const codecs = CODECS.filter((c) => MS.isTypeSupported(`video/mp4; codecs="${c}"`));
    ws.send(JSON.stringify({ type: "mse", value: codecs.join(",") }));

    let buffer: SourceBuffer | null = null;
    const queue: ArrayBuffer[] = [];
    const pump = () => {
      if (!buffer || buffer.updating) return;
      const next = queue.shift();
      if (next) {
        buffer.appendBuffer(next);
        return;
      }
      const ranges = buffer.buffered;
      if (ranges.length) {
        const end = ranges.end(ranges.length - 1);
        if (end - video.currentTime > LATE_SECONDS) video.currentTime = end - 0.3;
        const start = ranges.start(0);
        if (video.currentTime - start > KEEP_SECONDS * 2) buffer.remove(start, video.currentTime - KEEP_SECONDS);
      }
    };
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (typeof e.data === "string") {
        const msg = JSON.parse(e.data) as { type?: string; value?: string };
        if (msg.type === "mse" && msg.value && !buffer) {
          buffer = ms.addSourceBuffer(msg.value);
          buffer.mode = "segments";
          buffer.addEventListener("updateend", pump);
        }
        return;
      }
      queue.push(e.data);
      pump();
    };
    ws.onclose = () => {
      if (!stopped) onLost();
    };
    await playing(video, signal);
    return stop;
  } catch (err) {
    stop();
    throw err;
  }
}

function event(target: EventTarget, name: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    target.addEventListener(name, () => resolve(), { once: true });
    target.addEventListener("error", () => reject(new Error(`${name} failed`)), { once: true });
    target.addEventListener("close", () => reject(new Error("closed")), { once: true });
    signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
}
