// The TV as a media player ("screen"): the hub's screen plugin sends requests on the `screen`
// channel, the player plays the stream in a <video>, and this client answers each request and
// reports where playback is (architecture §6.3).
//
// The request logic lives here, away from React, so it can be tested with a fake video;
// Player.tsx owns the <video> element and calls `attach`, `started`, `failed`, `ended`.
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ChannelMsg, Hello, ProfileName, Reply, Report, Stream } from "./api.gen";
import type { HubMessage } from "./connection";

export const SCREEN_CHANNEL = "screen";
/** Under the hub's own 45 s, so the viewer sees why and the hub gets our answer. */
export const PLAY_TIMEOUT_MS = 40_000;

export type ScreenRequest = { id: number } & (
  | { command: "play"; stream: Stream }
  | { command: "pause" | "resume" | "stop" }
  | { command: "seek"; position: number }
  | { command: "volume"; level?: number | null; muted?: boolean | null }
  | { command: "select_track"; kind: "audio" | "subtitle"; track: string | null }
);

type Out<T> = { type: "channel"; channel: typeof SCREEN_CHANNEL } & T;

// No `kind`: the hub takes a hello without it as a TV's.
export type ScreenOut = Out<Required<Pick<Hello, "profile">>> | Out<Report> | Out<{ reply: number } & Reply>;

export interface Playing {
  /** Changes for every play request, so the player remounts with a fresh <video>. */
  key: number;
  playId: number | null; // the play request to answer once the video starts
  stream: Stream;
  audio: string | null;
  subtitle: string | null;
}

export interface ScreenState {
  /** The media player entity this client is, once the hub accepted it. */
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
  audioTracks?: { length: number; [index: number]: { enabled: boolean } | undefined };
  querySelectorAll(selector: "track"): ArrayLike<{
    dataset: DOMStringMap;
    track: { mode: TextTrackMode };
  }>;
}

export class ScreenClient {
  readonly state: StoreApi<ScreenState> = createStore<ScreenState>()(() => ({ player: null, playing: null }));
  private video: VideoLike | null = null;
  private playKey = 0;
  private playTimer: ReturnType<typeof setTimeout> | undefined;
  // The hub takes a channel's first message as its hello: nothing else may go first.
  private open = false;

  constructor(
    private readonly profile: ProfileName,
    private readonly send: (msg: ScreenOut) => void,
  ) {}

  /** Every message from the hub: its `hello` opens the channel on each new socket. */
  hubMessage(msg: HubMessage): void {
    if (msg.type === "hello") {
      this.open = true;
      this.send({ type: "channel", channel: SCREEN_CHANNEL, profile: this.profile });
    } else if (msg.type === "channel" && msg.channel === SCREEN_CHANNEL) {
      this.handle(msg);
    }
  }

  private handle(msg: ChannelMsg): void {
    if (typeof msg.id === "number" && typeof msg.command === "string") {
      this.request(msg as ChannelMsg & ScreenRequest);
    } else if ("player" in msg) {
      this.state.setState({ player: typeof msg.player === "string" ? msg.player : null });
    }
  }

  /** The socket dropped: whatever plays keeps playing, but the hub forgot it and its
   * pending request. A reply on the next socket would answer the wrong request. */
  disconnected(): void {
    this.open = false;
    this.update({ playId: null });
    this.state.setState({ player: null });
  }

  // -- from the hub -----------------------------------------------------------------

  private request(req: ScreenRequest): void {
    if (req.command === "play") {
      if (typeof req.stream?.url !== "string") return this.reply(req.id, "no stream");
      this.answerPlay("replaced by another stream");
      const s = req.stream;
      this.state.setState({
        playing: {
          key: ++this.playKey,
          playId: req.id,
          stream: s,
          audio: s.audio_track ?? null,
          subtitle: s.subtitle ?? null,
        },
      });
      this.playTimer = setTimeout(() => this.failed("the video didn't start in time"), PLAY_TIMEOUT_MS);
      return; // answered by started() / failed()
    }
    if (req.command === "stop") {
      if (this.state.getState().playing) this.finish();
      return this.reply(req.id, null);
    }
    const v = this.video;
    const playing = this.state.getState().playing;
    if (!v || !playing) return this.reply(req.id, "nothing is playing");
    switch (req.command) {
      case "pause":
        v.pause();
        break;
      case "resume":
        void v.play().catch(() => undefined);
        break;
      case "seek":
        if (!Number.isFinite(req.position)) return this.reply(req.id, "no position");
        v.currentTime = req.position;
        break;
      case "volume":
        if (req.level != null) v.volume = req.level / 100;
        if (req.muted != null) v.muted = req.muted;
        break;
      case "select_track":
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
        return this.reply(req.id, `unknown command ${String((req as { command: unknown }).command)}`);
    }
    this.reply(req.id, null);
  }

  private update(change: Partial<Playing>): void {
    const playing = this.state.getState().playing;
    if (playing) this.state.setState({ playing: { ...playing, ...change } });
  }

  private reply(id: number, error: string | null): void {
    if (this.open) this.send({ type: "channel", channel: SCREEN_CHANNEL, reply: id, error });
  }

  private answerPlay(error: string | null): void {
    clearTimeout(this.playTimer);
    const id = this.state.getState().playing?.playId;
    if (id == null) return;
    this.update({ playId: null });
    this.reply(id, error);
  }

  private reportState(report: Report): void {
    if (this.open) this.send({ type: "channel", channel: SCREEN_CHANNEL, ...report });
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
    this.reportState({
      state: v.paused ? "paused" : "playing",
      position: live ? null : finite(v.currentTime),
      duration: live ? null : (finite(v.duration) ?? playing.stream.duration ?? null),
      audio_track: playing.audio,
      subtitle: playing.subtitle,
      error: null,
    });
  }

  buffering(): void {
    const v = this.video;
    const playing = this.state.getState().playing;
    if (!v || !playing) return;
    const position = playing.stream.kind === "live" ? null : finite(v.currentTime);
    this.reportState({ state: "buffering", position, duration: null, error: null });
  }

  private finish(error?: string): void {
    // The reply comes first: a refused play must not reach the source as a stop.
    this.answerPlay(error ?? "stopped");
    this.video?.pause();
    this.state.setState({ playing: null });
    this.reportState({ state: "idle", position: null, duration: null, error: error ?? null });
  }
}

function finite(n: number): number | null {
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Show one subtitle track (by id), or none. <track> elements carry `data-id`. */
export function setSubtitle(v: VideoLike, id: string | null): void {
  const tracks = v.querySelectorAll("track");
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (t) t.track.mode = id != null && t.dataset.id === id ? "showing" : "disabled";
  }
}

/** Enable one audio track. The video's tracks are in the order the stream lists them. */
export function setAudio(v: VideoLike, stream: Stream, id: string | null): void {
  const list = v.audioTracks;
  const index = (stream.audio_tracks ?? []).findIndex((t) => t.id === id);
  if (!list || index < 0 || index >= list.length) return;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t) t.enabled = i === index;
  }
}
