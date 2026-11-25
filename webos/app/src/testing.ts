// Test doubles at the TV app's edges: the hub's socket, its `live/` route as `fetch`, MSE and
// the <video>.
import type { FileStream, LiveStream } from "@shelter/media/types";
import type { ConnectionOut, HelloMessage, SyncMessage } from "./api.gen";
import { Hub } from "./hub";
import type { VideoLike } from "./screen";

/** The hub's end of a WebSocket. It answers pings a moment later, as the hub does, unless
 * it went `silent`, as a socket that died in a sleep does. */
export class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  silent = false;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  send(data: string) {
    this.sent.push(data);
    const msg = JSON.parse(data) as { type: string; channel?: string };
    if (msg.type === "channel" && msg.channel === "ping" && !this.silent)
      setTimeout(() => this.receive(msg), 0);
  }
  close(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  /** What the client sent, parsed. */
  messages(): Record<string, unknown>[] {
    return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>);
  }
}

/** The last item; `Array.prototype.at` is past the TV's ES2021. */
export const last = <T>(items: readonly T[]): T | undefined =>
  items[items.length - 1];

export function fakeSockets() {
  const sockets: FakeSocket[] = [];
  const makeSocket = () => {
    const s = new FakeSocket();
    sockets.push(s);
    return s as unknown as WebSocket;
  };
  return { sockets, makeSocket };
}

/** A hub whose socket is a double: the first one, or the newest. */
export function fakeHub() {
  const { sockets, makeSocket } = fakeSockets();
  const hub = new Hub({
    profile: "webos22",
    url: "ws://hub/api/ws",
    makeSocket,
  });
  return { hub, sockets, socket: () => sockets[sockets.length - 1]! };
}

export const HELLO: HelloMessage = {
  type: "hello",
  client: {
    id: "c1",
    name: "LG TV",
    role: "guest",
    created_at: 0,
    last_seen_at: null,
  },
  version: "3",
  locale: "en",
};

export function connectionOut(
  id: string,
  plugin: string,
  status: ConnectionOut["status"] = "running",
): ConnectionOut {
  return {
    id,
    plugin,
    name: id,
    status,
    health: { level: "ok", problem: null },
    ui: null,
  };
}

/** A hub with one media connection, `media`, and a camera of the webcam plugin. */
export const SYNC: SyncMessage = {
  type: "sync",
  connections: [
    connectionOut("media", "media"),
    connectionOut("webcam", "webcam"),
  ],
  entities: [
    {
      id: "webcam.desk",
      connection: "webcam",
      name: "Desk",
      types: ["media.stream_source"],
      guests: true,
    },
  ],
};

/** The `screen` channel of the media connection `media`. */
export const CHANNEL = "media.screen";

export const STREAM: FileStream = {
  kind: "url",
  url: "/c/media/stream/jellyfin.library/Videos/1/stream",
  mime: "video/mp4",
  start: 600,
  duration: 5400,
  audio_tracks: [
    { id: "1", label: "AAC" },
    { id: "2", label: "AC3" },
  ],
  audio_track: "1",
  subtitles: [
    {
      id: "3",
      label: "English",
      url: "/c/media/stream/jellyfin.library/Videos/1/3.vtt",
    },
  ],
  subtitle: "3",
  transcoded: false,
  session: null,
  item: {
    id: "jellyfin.library:x",
    source: "jellyfin.library",
    kind: "movie",
    title: "The 400 Blows",
    subtitle: "1959",
  },
};

export const LIVE: LiveStream = {
  kind: "live",
  stream_source: "webcam.desk",
  title: "Desk",
};

/** A request from the media connection on its screen channel, as the socket delivers it. */
export function request(
  id: number,
  command: string,
  body: Record<string, unknown> = {},
) {
  return { type: "channel", channel: CHANNEL, id, command, ...body } as const;
}

export function fakeVideo() {
  const tracks = [
    { dataset: { id: "3" }, track: { mode: "disabled" as TextTrackMode } },
  ];
  const audio = [{ enabled: true }, { enabled: false }];
  const v: VideoLike & { plays: number } = {
    currentTime: 0,
    duration: 5400,
    paused: true,
    volume: 1,
    muted: false,
    plays: 0,
    play() {
      this.paused = false;
      this.plays++;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
    audioTracks: Object.assign(audio, { length: 2 }),
    querySelectorAll: () => tracks,
  };
  return { v, tracks, audio };
}

const MSE_TYPE = 'video/mp4; codecs="avc1.640029"';

/** A SourceBuffer that takes one segment at a time; `done` ends the append in progress. */
export class FakeSourceBuffer extends EventTarget {
  mode = "sequence";
  updating = false;
  appended: Uint8Array[] = [];
  removed: [number, number][] = [];
  ranges: [number, number][] = [];
  get buffered() {
    const r = this.ranges;
    return {
      length: r.length,
      start: (i: number) => r[i]![0],
      end: (i: number) => r[i]![1],
    };
  }
  appendBuffer(data: Uint8Array) {
    this.appended.push(data);
    this.updating = true;
  }
  remove(start: number, end: number) {
    this.removed.push([start, end]);
  }
  done(ranges: [number, number][] = this.ranges) {
    this.ranges = ranges;
    this.updating = false;
    this.dispatchEvent(new Event("updateend"));
  }
}

/** The page's MediaSource. It plays the codecs in `supported`, and opens at once. */
export class FakeMediaSource extends EventTarget {
  static made: FakeMediaSource[] = [];
  static supported = ["avc1.640029", "mp4a.40.2"];
  static isTypeSupported(type: string) {
    return FakeMediaSource.supported.some((c) => type.includes(c));
  }
  buffers: FakeSourceBuffer[] = [];
  constructor() {
    super();
    FakeMediaSource.made.push(this);
    setTimeout(() => this.dispatchEvent(new Event("sourceopen")), 0);
  }
  addSourceBuffer(type: string) {
    if (!FakeMediaSource.supported.some((c) => type.includes(c)))
      throw new Error("NotSupportedError");
    const b = new FakeSourceBuffer();
    this.buffers.push(b);
    return b;
  }
}

/** One GET of the `mse` route: its URL, whether the TV aborted it, and the body's writer. */
export interface LiveRequest {
  url: string;
  aborted: boolean;
  body: ReadableStreamDefaultController<Uint8Array> | null;
}

/** The MSE doubles in place of the page's, through `vi.stubGlobal`. The route answers each
 * GET with `answer`: a status and the hub's reason, or a body of `type` the test writes. */
export function fakeMse(stub: (name: string, value: unknown) => void) {
  FakeMediaSource.made = [];
  FakeMediaSource.supported = ["avc1.640029", "mp4a.40.2"];
  const requests: LiveRequest[] = [];
  let answer: { status: number; detail: string } | { type: string } = {
    type: MSE_TYPE,
  };
  stub("MediaSource", FakeMediaSource);
  stub("fetch", (url: string, init: RequestInit) => {
    const request: LiveRequest = { url, aborted: false, body: null };
    requests.push(request);
    init.signal?.addEventListener("abort", () => {
      request.aborted = true;
      request.body?.error(new DOMException("aborted", "AbortError"));
    });
    if ("status" in answer)
      return Promise.resolve(
        Response.json({ detail: answer.detail }, { status: answer.status }),
      );
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => void (request.body = controller),
    });
    return Promise.resolve(
      new Response(body, { headers: { "content-type": answer.type } }),
    );
  });
  let n = 0;
  URL.createObjectURL = () => `blob:live/${++n}`;
  URL.revokeObjectURL = () => undefined;
  const latest = () => last(requests)!;
  return {
    requests,
    source: () => last(FakeMediaSource.made)!,
    request: latest,
    answer: (next: typeof answer) => (answer = next),
    send: (bytes: Uint8Array) => latest().body!.enqueue(bytes),
    /** The body breaks off, as when go2rtc fails mid-stream. */
    breakOff: () => latest().body!.error(new TypeError("network error")),
  };
}

/** Lets the fetch, the media source's opening and the body's reads run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
}
