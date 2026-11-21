// Test doubles at the TV app's edges: the hub's socket and the <video>.
import type { HelloMsg, Stream } from "./api.gen";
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
    if (msg.type === "channel" && msg.channel === "ping" && !this.silent) setTimeout(() => this.receive(msg), 0);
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
export const last = <T>(items: readonly T[]): T | undefined => items[items.length - 1];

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
  const hub = new Hub({ profile: "webos22", url: "ws://hub/api/ws", makeSocket });
  return { hub, sockets, socket: () => sockets[sockets.length - 1]! };
}

export const HELLO: HelloMsg = {
  type: "hello",
  client: { id: "c1", name: "LG TV", role: "guest", created_at: 0, last_seen_at: null },
  version: "2",
  locale: "en",
};

export const STREAM: Stream = {
  url: "http://jf/film.mkv",
  start: 600,
  duration: 5400,
  audio_tracks: [
    { id: "1", label: "AAC" },
    { id: "2", label: "AC3" },
  ],
  audio_track: "1",
  subtitles: [{ id: "3", label: "English", url: "http://jf/3.vtt" }],
  subtitle: "3",
  item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "The 400 Blows", subtitle: "1959" },
};

/** A request from the hub on the screen channel, as the socket delivers it. */
export function request(id: number, command: string, body: Record<string, unknown> = {}) {
  return { type: "channel", channel: "screen", id, command, ...body } as const;
}

export function fakeVideo() {
  const tracks = [{ dataset: { id: "3" }, track: { mode: "disabled" as TextTrackMode } }];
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

export const LIVE: Stream = { kind: "live", url: "/api/video/webcam.desk/mse", video: "webcam.desk", title: "Desk" };

/** A SourceBuffer that takes one segment at a time; `done` ends the append in progress. */
export class FakeSourceBuffer extends EventTarget {
  mode = "sequence";
  updating = false;
  appended: ArrayBuffer[] = [];
  removed: [number, number][] = [];
  ranges: [number, number][] = [];
  get buffered() {
    const r = this.ranges;
    return { length: r.length, start: (i: number) => r[i]![0], end: (i: number) => r[i]![1] };
  }
  appendBuffer(data: ArrayBuffer) {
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

/** The page's MediaSource. It plays the codecs in `supported`. */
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
  }
  addSourceBuffer(type: string) {
    if (!FakeMediaSource.supported.some((c) => type.includes(c))) throw new Error("NotSupportedError");
    const b = new FakeSourceBuffer();
    this.buffers.push(b);
    return b;
  }
  open() {
    this.dispatchEvent(new Event("sourceopen"));
  }
}

/** The hub's end of the `mse` socket. */
export class FakeLiveSocket {
  static OPEN = 1; // the hub connection reads it from the global, which this replaces
  static made: FakeLiveSocket[] = [];
  binaryType = "blob";
  closed = false;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string | ArrayBuffer }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  constructor(readonly url: string) {
    FakeLiveSocket.made.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.();
  }
  /** The hub picked a type, or sent a segment. */
  receive(data: string | ArrayBuffer) {
    this.onmessage?.({ data });
  }
  /** The hub closed it, as it does to refuse (4404, 4503) or when the stream ends. */
  drop(code: number, reason = "") {
    this.onclose?.({ code, reason });
  }
}

/** The MSE doubles in place of the page's, through `vi.stubGlobal`. */
export function fakeMse(stub: (name: string, value: unknown) => void) {
  FakeMediaSource.made = [];
  FakeMediaSource.supported = ["avc1.640029", "mp4a.40.2"];
  FakeLiveSocket.made = [];
  stub("MediaSource", FakeMediaSource);
  stub("WebSocket", FakeLiveSocket);
  let n = 0;
  URL.createObjectURL = () => `blob:live/${++n}`;
  URL.revokeObjectURL = () => undefined;
  return {
    source: () => last(FakeMediaSource.made)!,
    socket: () => last(FakeLiveSocket.made)!,
    sockets: () => FakeLiveSocket.made,
  };
}
