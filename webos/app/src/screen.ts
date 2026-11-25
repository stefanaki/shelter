// The TV as a media player (architecture §7.2): the media connection sends requests on its
// `screen` channel, the player plays each stream in a <video>, and this client answers each
// request and reports where playback is. Its hello has no `kind`, so the media connection
// takes it as a TV's.
//
// The request logic lives here, away from React, so it can be tested with a fake video;
// Player.tsx owns the <video> element and calls `attach`, `started`, `failed`, `ended`.
import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  FileStream,
  ProfileName,
  ScreenAssignment,
  ScreenHello,
  ScreenPlay,
  ScreenReply,
  ScreenReport,
  ScreenRequest,
} from "@shelter/media/types";
import type { ChannelMessage } from "./api.gen";
import type { HubMessage } from "./connection";

const SCREEN = "screen";
/** Under the media connection's own 45 s, so the viewer sees why and the hub gets our answer. */
export const PLAY_TIMEOUT_MS = 40_000;

function screenChannel(connection: string): string {
  return `${connection}.${SCREEN}`;
}

export type PlayerStream = ScreenPlay["stream"];

type Body =
  | Required<Pick<ScreenHello, "profile">>
  | ScreenReport
  | ({ reply: number } & ScreenReply);

export type ScreenOut = { type: "channel"; channel: string } & Body;

export interface Playing {
  /** Changes for every play request, so the player remounts with a fresh <video>. */
  key: number;
  /** The media connection whose routes the stream's URLs name. */
  connection: string;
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
export interface VideoLike {
  currentTime: number;
  duration: number;
  paused: boolean;
  volume: number;
  muted: boolean;
  play(): Promise<void>;
  pause(): void;
  audioTracks?: {
    length: number;
    [index: number]: { enabled: boolean } | undefined;
  };
  querySelectorAll(selector: "track"): ArrayLike<{
    dataset: DOMStringMap;
    track: { mode: TextTrackMode };
  }>;
}

export class ScreenClient {
  readonly state: StoreApi<ScreenState> = createStore<ScreenState>()(() => ({
    player: null,
    playing: null,
  }));
  private video: VideoLike | null = null;
  private playKey = 0;
  private playTimer: ReturnType<typeof setTimeout> | undefined;
  private connection: string | null = null;
  private online = false;
  // The hub takes a channel's first message as its hello: nothing else may go first.
  private open = false;

  constructor(
    private readonly profile: ProfileName,
    private readonly send: (msg: ScreenOut) => void,
  ) {}

  /** Every message from the hub: its `hello` starts a new socket, which has no channel open. */
  hubMessage(msg: HubMessage): void {
    if (msg.type === "hello") {
      this.online = true;
      this.forget();
      this.hello();
    } else if (
      msg.type === "channel" &&
      this.connection !== null &&
      msg.channel === screenChannel(this.connection)
    ) {
      this.handle(msg);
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
    this.post({ profile: this.profile });
  }

  private post(body: Body): void {
    if (this.open && this.connection !== null)
      this.send({
        type: "channel",
        channel: screenChannel(this.connection),
        ...body,
      });
  }

  private handle(msg: ChannelMessage): void {
    if (typeof msg.id === "number" && typeof msg.command === "string") {
      this.request(msg.id, msg as ChannelMessage & ScreenRequest);
    } else if ("player" in msg) {
      const { player } = msg as ChannelMessage & ScreenAssignment;
      this.state.setState({
        player: typeof player === "string" ? player : null,
      });
    }
  }

  // -- from the hub -----------------------------------------------------------------

  private request(id: number, req: ScreenRequest): void {
    if (req.command === "play") {
      const connection = this.connection;
      if (connection === null || !playable(req.stream))
        return this.reply(id, "no stream");
      this.answerPlay("replaced by another stream");
      const stream = req.stream;
      const audio = stream.kind === "url" ? (stream.audio_track ?? null) : null;
      const subtitle = stream.kind === "url" ? (stream.subtitle ?? null) : null;
      this.state.setState({
        playing: {
          key: ++this.playKey,
          connection,
          playId: id,
          stream,
          audio,
          subtitle,
        },
      });
      this.playTimer = setTimeout(
        () => this.failed("the video didn't start in time"),
        PLAY_TIMEOUT_MS,
      );
      return; // answered by started() or failed()
    }
    if (req.command === "stop") {
      if (this.state.getState().playing) this.finish();
      return this.reply(id, null);
    }
    const v = this.video;
    const playing = this.state.getState().playing;
    if (!v || !playing) return this.reply(id, "nothing is playing");
    switch (req.command) {
      case "pause":
        v.pause();
        break;
      case "resume":
        void v.play().catch(() => undefined);
        break;
      case "seek":
        if (!Number.isFinite(req.position))
          return this.reply(id, "no position");
        v.currentTime = req.position;
        break;
      case "volume":
        if (req.level != null) v.volume = req.level / 100;
        if (req.muted != null) v.muted = req.muted;
        break;
      case "select_track":
        if (playing.stream.kind !== "url")
          return this.reply(id, "a live picture has no tracks");
        if (req.kind === "audio") {
          setAudio(v, playing.stream, req.track);
          this.update({ audio: req.track });
        } else {
          setSubtitle(v, req.track);
          this.update({ subtitle: req.track });
        }
        this.report();
        break;
      default:
        return this.reply(
          id,
          `unknown command ${String((req as { command: unknown }).command)}`,
        );
    }
    this.reply(id, null);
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

  /** The video plays: answer the play request (once). */
  started(): void {
    this.answerPlay(null);
    this.report();
  }

  /** The video can't play: the play request (if still open) fails, then the screen idles. */
  failed(error: string): void {
    this.finish(error);
  }

  /** It ended, or the viewer stopped it (Back). */
  ended(): void {
    this.finish();
  }

  report(): void {
    const v = this.video;
    const playing = this.state.getState().playing;
    if (!v || !playing) return;
    const live = playing.stream.kind === "live"; // no position: the picture is always now
    const known =
      playing.stream.kind === "url" ? (playing.stream.duration ?? null) : null;
    this.post({
      state: v.paused ? "paused" : "playing",
      position: live ? null : finite(v.currentTime),
      duration: live ? null : (finite(v.duration) ?? known),
      audio_track: playing.audio,
      subtitle: playing.subtitle,
      error: null,
    });
  }

  buffering(): void {
    const v = this.video;
    const playing = this.state.getState().playing;
    if (!v || !playing) return;
    const position =
      playing.stream.kind === "live" ? null : finite(v.currentTime);
    this.post({ state: "buffering", position, duration: null, error: null });
  }

  private finish(error?: string): void {
    // The reply comes first: a refused play must not reach the source as a stop.
    this.answerPlay(error ?? "stopped");
    this.video?.pause();
    this.state.setState({ playing: null });
    this.post({
      state: "idle",
      position: null,
      duration: null,
      error: error ?? null,
    });
  }
}

function playable(stream: PlayerStream | undefined): boolean {
  if (stream?.kind === "url") return typeof stream.url === "string";
  return stream?.kind === "live" && typeof stream.stream_source === "string";
}

function finite(n: number): number | null {
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Show one subtitle track (by id), or none. <track> elements carry `data-id`. */
export function setSubtitle(v: VideoLike, id: string | null): void {
  const tracks = v.querySelectorAll("track");
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (t)
      t.track.mode = id != null && t.dataset.id === id ? "showing" : "disabled";
  }
}

/** Enable one audio track. The video's tracks are in the order the stream lists them. */
export function setAudio(
  v: VideoLike,
  stream: FileStream,
  id: string | null,
): void {
  const list = v.audioTracks;
  const index = (stream.audio_tracks ?? []).findIndex((t) => t.id === id);
  if (!list || index < 0 || index >= list.length) return;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t) t.enabled = i === index;
  }
}
