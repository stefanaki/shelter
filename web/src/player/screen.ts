// This client as a media player (architecture §7.2): the media connection sends requests on
// its `screen` channel, the player (Player.tsx) plays each stream, and this client answers
// each request and reports where playback is. Its hello's `kind: "web"` makes the media
// connection give this client a player of its own.
//
// The request logic lives here, away from React, so it can be tested with a fake video;
// Player.tsx owns the <video> and calls `attach`, `started`, `failed`, `ended`.
import { setAudio, setSubtitle, type PlayerStream, type TrackedVideo } from "@shelter/media";
import type { ChannelMessage, ConnectionOut, HubMessage } from "@shelter/sdk";
import { createStore, type StoreApi } from "zustand/vanilla";

const MEDIA_PLUGIN = "media";
const SCREEN = "screen";
/** Under the media connection's own 45 s, so the person sees why and the hub gets our answer. */
export const PLAY_TIMEOUT_MS = 40_000;

/** The media connection whose routes and screen this client uses: the first one running. */
export function mediaConnection(connections: readonly ConnectionOut[]): string | null {
  return connections.find((c) => c.plugin === MEDIA_PLUGIN && c.status === "running")?.id ?? null;
}

export function screenChannel(connection: string): string {
  return `${connection}.${SCREEN}`;
}

// The `screen` channel's messages, as `shelter_media_plugin.screen.messages` defines them.
export type ScreenRequest = { id: number } & (
  | { command: "play"; stream: PlayerStream }
  | { command: "pause" | "resume" | "stop" }
  | { command: "seek"; position: number }
  | { command: "volume"; level?: number | null; muted?: boolean | null }
  | { command: "select_track"; kind: "audio" | "subtitle"; track: string | null }
);

export interface ScreenHello {
  profile: "browser";
  kind: "web";
}

export interface ScreenReport {
  state: "idle" | "buffering" | "playing" | "paused";
  position: number | null;
  duration: number | null;
  audio_track?: string | null;
  subtitle?: string | null;
  error: string | null;
}

export interface ScreenReply {
  reply: number;
  error: string | null;
}

type Out<T> = { type: "channel"; channel: string } & T;

export type ScreenOut = Out<ScreenHello> | Out<ScreenReport> | Out<ScreenReply>;

export interface Playing {
  /** Changes for every play request, so the player mounts a fresh <video>. */
  key: number;
  /** The play request to answer once the video starts. */
  playId: number | null;
  stream: PlayerStream;
  audio: string | null;
  subtitle: string | null;
}

export interface ScreenState {
  /** The media player entity this client is, once the media connection made it one. */
  player: string | null;
  playing: Playing | null;
}

/** The parts of HTMLVideoElement we use (tests pass a fake). */
export interface VideoLike extends TrackedVideo {
  currentTime: number;
  duration: number;
  paused: boolean;
  volume: number;
  muted: boolean;
  play(): Promise<void>;
  pause(): void;
}

export class ScreenClient {
  readonly state: StoreApi<ScreenState> = createStore<ScreenState>()(() => ({ player: null, playing: null }));
  private video: VideoLike | null = null;
  private playKey = 0;
  private playTimer: ReturnType<typeof setTimeout> | undefined;
  private connection: string | null = null;
  private online = false;
  // The hub takes a channel's first message as its hello: nothing else may go first.
  private open = false;

  constructor(private readonly send: (message: ScreenOut) => void) {}

  /** Every message from the hub: its `hello` starts a new socket, which has no channel open. */
  hubMessage(message: HubMessage): void {
    if (message.type === "hello") {
      this.online = true;
      this.forget();
      this.hello();
    } else if (message.type === "channel" && this.connection !== null && message.channel === screenChannel(this.connection)) {
      this.handle(message);
    }
  }

  /** The running media connection, or null. Another one, or one started again, has its
   * channel opened anew. What played ends with no report: its routes and its player are
   * the stopped connection's. */
  setConnection(connection: string | null): void {
    if (connection === this.connection) return;
    this.connection = connection;
    this.forget();
    clearTimeout(this.playTimer);
    this.video?.pause();
    this.state.setState({ playing: null });
    this.hello();
  }

  /** The socket dropped: whatever plays keeps playing, but the hub forgot it and its
   * pending request. A reply on the next socket would answer the wrong request. */
  disconnected(): void {
    this.online = false;
    this.forget();
  }

  private forget(): void {
    this.open = false;
    this.update({ playId: null });
    this.state.setState({ player: null });
  }

  private hello(): void {
    if (!this.online || this.connection === null) return;
    this.open = true;
    this.post({ profile: "browser", kind: "web" });
  }

  private post(body: ScreenHello | ScreenReport | ScreenReply): void {
    if (this.open && this.connection !== null) this.send({ type: "channel", channel: screenChannel(this.connection), ...body });
  }

  private handle(message: ChannelMessage): void {
    if (typeof message.id === "number" && typeof message.command === "string") {
      this.request(message as ChannelMessage & ScreenRequest);
    } else if ("player" in message) {
      this.state.setState({ player: typeof message.player === "string" ? message.player : null });
    }
  }

  // -- from the hub -----------------------------------------------------------------

  private request(request: ScreenRequest): void {
    if (request.command === "play") {
      if (!playable(request.stream)) return this.reply(request.id, "no stream");
      this.answerPlay("replaced by another stream");
      const stream = request.stream;
      const audio = stream.kind === "url" ? (stream.audio_track ?? null) : null;
      const subtitle = stream.kind === "url" ? (stream.subtitle ?? null) : null;
      this.state.setState({ playing: { key: ++this.playKey, playId: request.id, stream, audio, subtitle } });
      this.playTimer = setTimeout(() => this.failed("the video didn't start in time"), PLAY_TIMEOUT_MS);
      return; // answered by started() or failed()
    }
    if (request.command === "stop") {
      if (this.state.getState().playing) this.finish();
      return this.reply(request.id, null);
    }
    const video = this.video;
    const playing = this.state.getState().playing;
    if (!video || !playing) return this.reply(request.id, "nothing is playing");
    switch (request.command) {
      case "pause":
        video.pause();
        break;
      case "resume":
        void video.play().catch(() => undefined);
        break;
      case "seek":
        if (!Number.isFinite(request.position)) return this.reply(request.id, "no position");
        video.currentTime = request.position;
        break;
      case "volume":
        if (request.level != null) video.volume = request.level / 100;
        if (request.muted != null) video.muted = request.muted;
        break;
      case "select_track":
        if (playing.stream.kind !== "url") return this.reply(request.id, "a live picture has no tracks");
        if (request.kind === "audio") {
          setAudio(video, playing.stream, request.track);
          this.update({ audio: request.track });
        } else {
          setSubtitle(video, request.track);
          this.update({ subtitle: request.track });
        }
        this.report();
        break;
      default:
        return this.reply(request.id, `unknown command ${String((request as { command: unknown }).command)}`);
    }
    this.reply(request.id, null);
  }

  private update(change: Partial<Playing>): void {
    const playing = this.state.getState().playing;
    if (playing) this.state.setState({ playing: { ...playing, ...change } });
  }

  private reply(id: number, error: string | null): void {
    this.post({ reply: id, error });
  }

  private answerPlay(error: string | null): void {
    clearTimeout(this.playTimer);
    const id = this.state.getState().playing?.playId;
    if (id == null) return;
    this.update({ playId: null });
    this.reply(id, error);
  }

  // -- from the player --------------------------------------------------------------

  attach(video: VideoLike | null): void {
    this.video = video;
  }

  /** The video plays, or waits paused for a tap the browser asks for: answer the play
   * request (once) and say which. */
  started(): void {
    this.answerPlay(null);
    this.report();
  }

  /** The video can't play: the play request (if still open) fails, then the screen idles. */
  failed(error: string): void {
    this.finish(error);
  }

  /** It ended, or the person closed the player. */
  ended(): void {
    this.finish();
  }

  report(): void {
    const video = this.video;
    const playing = this.state.getState().playing;
    // A live picture has no position: it is always now. One that comes as MJPEG is an <img>,
    // which plays while it shows.
    const live = playing?.stream.kind === "live";
    if (!playing || (!video && !live)) return;
    const known = playing.stream.kind === "url" ? (playing.stream.duration ?? null) : null;
    this.post({
      state: video?.paused ? "paused" : "playing",
      position: live || !video ? null : finite(video.currentTime),
      duration: live || !video ? null : (finite(video.duration) ?? known),
      audio_track: playing.audio,
      subtitle: playing.subtitle,
      error: null,
    });
  }

  buffering(): void {
    const video = this.video;
    const playing = this.state.getState().playing;
    if (!video || !playing) return;
    const position = playing.stream.kind === "live" ? null : finite(video.currentTime);
    this.post({ state: "buffering", position, duration: null, error: null });
  }

  private finish(error?: string): void {
    // The reply comes first: a refused play must not reach the source as a stop.
    this.answerPlay(error ?? "stopped");
    this.video?.pause();
    this.state.setState({ playing: null });
    this.post({ state: "idle", position: null, duration: null, error: error ?? null });
  }
}

function playable(stream: PlayerStream | undefined): boolean {
  if (stream?.kind === "url") return typeof stream.url === "string";
  return stream?.kind === "live" && typeof stream.stream_source === "string";
}

function finite(n: number): number | null {
  return Number.isFinite(n) && n >= 0 ? n : null;
}
