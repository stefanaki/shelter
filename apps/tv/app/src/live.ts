// A stream source's live picture over MSE (architecture §7.2): fMP4 in the body of a GET of
// the media connection's `live/<source>/mse` route. The codecs we can play go in the query;
// go2rtc chooses from them, and its MIME type is the body's `content-type`. Chromium 87 reads
// a fetch body as a stream.
import { refusal } from "./http";

// H.264 and AAC, as webOS decodes them.
const CODECS = [
  "avc1.640029",
  "avc1.64002A",
  "avc1.640033",
  "avc1.4D401F",
  "avc1.42E01E",
  "mp4a.40.2",
];
const KEEP_SECONDS = 10; // buffered video kept behind the playhead
const LATE_SECONDS = 1.5; // further behind live than this: jump ahead

/** The parts of a <video> the picture needs (tests pass a plain object). */
export interface LiveVideo {
  src: string;
  currentTime: number;
  paused: boolean;
}

export interface Live {
  /** Abort the request. The last picture stays on the video. */
  stop(): void;
}

/** The `live/<source>/mse` route of media connection `connection`, asking for `codecs`. */
function mseUrl(
  connection: string,
  source: string,
  codecs: readonly string[],
): string {
  const query = new URLSearchParams({ codecs: codecs.join(",") }).toString();
  return `/c/${encodeURIComponent(connection)}/live/${encodeURIComponent(source)}/mse?${query}`;
}

/** Play stream source `source` of media connection `connection` in `video`. `onLost` hears
 * that it stopped by itself: with a reason (no MSE, a codec it can't play, the hub's
 * refusal), or with null when the body broke off, which gives none. */
export function playLive(
  connection: string,
  source: string,
  video: LiveVideo,
  onLost: (error: string | null) => void,
): Live {
  const MS = typeof MediaSource === "undefined" ? null : MediaSource;
  if (!MS) {
    onLost("this TV can't play a live picture (no MSE)");
    return { stop: () => undefined };
  }
  const codecs = CODECS.filter((c) =>
    MS.isTypeSupported(`video/mp4; codecs="${c}"`),
  );
  // Aborting the request frees its connection: over HTTP/1.1 a browser has six per host.
  const request = new AbortController();
  const ms = new MS();
  const objectUrl = URL.createObjectURL(ms);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    request.abort();
    URL.revokeObjectURL(objectUrl);
  };
  const lost = (error: string | null) => {
    if (stopped) return;
    stop();
    onLost(error);
  };

  const play = async () => {
    let response: Response;
    try {
      [response] = await Promise.all([
        fetch(mseUrl(connection, source, codecs), {
          credentials: "same-origin",
          cache: "no-store",
          signal: request.signal,
        }),
        opened(ms),
      ]);
    } catch (err) {
      return lost(
        `can't reach the live picture: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!response.ok || !response.body) return lost(await refusal(response));
    const type = response.headers.get("content-type") ?? "";
    let buffer: SourceBuffer;
    try {
      buffer = ms.addSourceBuffer(type);
    } catch {
      return lost(`this TV can't play ${type}`);
    }
    buffer.mode = "segments";
    const queue: Uint8Array<ArrayBuffer>[] = [];
    const pump = () => {
      if (buffer.updating || stopped) return;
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
      if (!video.paused && end - video.currentTime > LATE_SECONDS)
        video.currentTime = end - 0.3;
      const start = ranges.start(0);
      if (video.currentTime - start > KEEP_SECONDS * 2)
        buffer.remove(start, video.currentTime - KEEP_SECONDS);
    };
    buffer.addEventListener("updateend", pump);
    const reader = response.body.getReader();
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
    lost(null);
  };

  video.src = objectUrl;
  void play();
  return { stop };
}

function opened(ms: MediaSource): Promise<void> {
  return new Promise((resolve) =>
    ms.addEventListener("sourceopen", () => resolve(), { once: true }),
  );
}
