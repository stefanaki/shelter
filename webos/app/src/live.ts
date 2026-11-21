// A camera's live picture over MSE: go2rtc's fMP4 through the hub's `mse` socket, the
// stream's `url` (architecture §5.7). The hub relays go2rtc's protocol: we send the codecs we
// can play, it answers with the MIME type it chose, then sends segments.

// H.264 and AAC, as webOS decodes them; go2rtc picks from what MSE says it can play.
export const CODECS = ["avc1.640029", "avc1.64002A", "avc1.640033", "avc1.4D401F", "avc1.42E01E", "mp4a.40.2"];
const KEEP_SECONDS = 10; // buffered video kept behind the playhead
const LATE_SECONDS = 1.5; // further behind live than this: jump ahead

/** The parts of a <video> the picture needs (tests pass a plain object). */
export interface LiveVideo {
  src: string;
  currentTime: number;
  paused: boolean;
}

export interface Live {
  /** Close the socket. The last picture stays on the video. */
  stop(): void;
}

/** Play the live stream at `path` (on this page's hub) in `video`. `onLost` hears why it
 * stopped by itself: no MSE, a codec it can't play, the hub refusing or closing the socket. */
export function playLive(path: string, video: LiveVideo, onLost: (error: string) => void): Live {
  const MS = typeof MediaSource === "undefined" ? null : MediaSource;
  if (!MS) {
    onLost("this TV can't play a live picture (no MSE)");
    return { stop: () => undefined };
  }
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${scheme}//${location.host}${path}`);
  ws.binaryType = "arraybuffer";
  const ms = new MS();
  const objectUrl = URL.createObjectURL(ms);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    ws.close();
    URL.revokeObjectURL(objectUrl);
  };
  const lost = (error: string) => {
    if (stopped) return;
    stop();
    onLost(error);
  };

  let waiting = 2; // the media source and the socket open in either order
  const ready = () => {
    if (--waiting > 0) return;
    const codecs = CODECS.filter((c) => MS.isTypeSupported(`video/mp4; codecs="${c}"`));
    ws.send(JSON.stringify({ type: "mse", value: codecs.join(",") }));
  };
  ms.addEventListener("sourceopen", ready, { once: true });
  ws.onopen = ready;

  let buffer: SourceBuffer | null = null;
  const queue: ArrayBuffer[] = [];
  const pump = () => {
    if (!buffer || buffer.updating || stopped) return;
    const next = queue.shift();
    if (next) {
      try {
        buffer.appendBuffer(next);
      } catch (err) {
        lost(`the picture broke off: ${String(err)}`);
      }
      return;
    }
    const ranges = buffer.buffered;
    if (!ranges.length) return;
    const end = ranges.end(ranges.length - 1);
    if (!video.paused && end - video.currentTime > LATE_SECONDS) video.currentTime = end - 0.3;
    const start = ranges.start(0);
    if (video.currentTime - start > KEEP_SECONDS * 2) buffer.remove(start, video.currentTime - KEEP_SECONDS);
  };
  ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
    if (typeof e.data !== "string") {
      queue.push(e.data);
      pump();
      return;
    }
    let msg: { type?: string; value?: string };
    try {
      msg = JSON.parse(e.data) as typeof msg;
    } catch {
      return; // not go2rtc's protocol: nothing to act on
    }
    if (msg.type === "error") lost(msg.value || "the stream failed");
    if (msg.type !== "mse" || !msg.value || buffer) return;
    try {
      buffer = ms.addSourceBuffer(msg.value);
    } catch {
      lost(`this TV can't play ${msg.value}`);
      return;
    }
    buffer.mode = "segments";
    buffer.addEventListener("updateend", pump);
  };
  // The hub refuses with 4000 + an HTTP status and says why (4404: no such camera).
  ws.onclose = (e: CloseEvent) => lost(e.reason || `the live picture closed (${e.code})`);

  video.src = objectUrl;
  return { stop };
}
