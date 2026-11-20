// This client as a media player ("screen"), when it's the TV renderer: the hub sends
// `screen_command`s, we play the stream in a <video> and report back (hub: shelter/screen.py).
//
// The command logic lives here, away from React, so it can be tested with a fake video;
// tv/Player.tsx owns the <video> element and calls `attach`, `started`, `failed`, `ended`.
import { create } from "zustand";
import type { Stream } from "@shelter/sdk";
import type { ScreenCommandMsg, ScreenMsg, ScreenReport } from "@shelter/sdk/v1";

export type ScreenProfile = "webos22" | "browser";

/** What the client sends on the socket (a subset of ClientMessage). */
export type ScreenOut =
  | { type: "screen_hello"; profile: ScreenProfile }
  | { type: "screen_state"; state: ScreenReport }
  | { type: "screen_done"; id: number; ok: boolean; error?: string | null };

export interface Playing {
  /** Changes for every play command, so the player remounts with a fresh <video>. */
  key: number;
  cmdId: number | null; // the play command to answer once the video starts
  stream: Stream;
  audio: string | null;
  subtitle: string | null;
}

export interface ScreenState {
  /** The media player entity this client is, once the hub accepted it. */
  player: string | null;
  playing: Playing | null;
}

export const useScreen = create<ScreenState>()(() => ({ player: null, playing: null }));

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

let playKey = 0;

export class ScreenClient {
  private video: VideoLike | null = null;

  constructor(private readonly send: (msg: ScreenOut) => void) {}

  hello(profile: ScreenProfile): void {
    this.send({ type: "screen_hello", profile });
  }

  handle(msg: ScreenMsg | ScreenCommandMsg): void {
    if (msg.type === "screen") useScreen.setState({ player: msg.player });
    else if (msg.type === "screen_command") this.command(msg);
  }

  /** The socket dropped: whatever plays keeps playing, but the hub forgot it. */
  disconnected(): void {
    useScreen.setState({ player: null });
  }

  // -- from the hub -----------------------------------------------------------------

  private command(cmd: ScreenCommandMsg): void {
    if (cmd.command === "play") {
      if (!cmd.stream) return this.ack(cmd.id, false, "no stream");
      const s = cmd.stream;
      useScreen.setState({
        playing: {
          key: ++playKey,
          cmdId: cmd.id,
          stream: s,
          audio: s.audio_track ?? null,
          subtitle: s.subtitle ?? null,
        },
      });
      return; // answered by started() / failed()
    }
    if (cmd.command === "stop") {
      this.finish();
      return this.ack(cmd.id, true);
    }
    const v = this.video;
    const playing = useScreen.getState().playing;
    if (!v || !playing) return this.ack(cmd.id, false, "nothing is playing");
    switch (cmd.command) {
      case "pause":
        v.pause();
        break;
      case "resume":
        void v.play().catch(() => undefined);
        break;
      case "seek":
        if (cmd.position != null) v.currentTime = cmd.position;
        break;
      case "volume":
        if (cmd.level != null) v.volume = cmd.level / 100;
        if (cmd.muted != null) v.muted = cmd.muted;
        break;
      case "select_track":
        if (cmd.kind === "audio") {
          setAudio(v, playing.stream, cmd.track);
          this.update({ audio: cmd.track });
        } else {
          setSubtitle(v, cmd.track);
          this.update({ subtitle: cmd.track });
        }
        this.report();
        break;
    }
    this.ack(cmd.id, true);
  }

  private update(change: Partial<Playing>): void {
    const playing = useScreen.getState().playing;
    if (playing) useScreen.setState({ playing: { ...playing, ...change } });
  }

  private ack(id: number, ok: boolean, error?: string): void {
    this.send({ type: "screen_done", id, ok, error: error ?? null });
  }

  // -- from the player --------------------------------------------------------------

  attach(video: VideoLike | null): void {
    this.video = video;
  }

  /** The video plays: answer the play command (once). */
  started(): void {
    const playing = useScreen.getState().playing;
    if (playing?.cmdId != null) {
      this.ack(playing.cmdId, true);
      this.update({ cmdId: null });
    }
    this.report();
  }

  failed(error: string): void {
    const playing = useScreen.getState().playing;
    if (playing?.cmdId != null) this.ack(playing.cmdId, false, error);
    this.finish(error);
  }

  /** It ended, or the viewer stopped it (Back). */
  ended(): void {
    this.finish();
  }

  /** Tell the hub where playback is. */
  report(): void {
    const v = this.video;
    const playing = useScreen.getState().playing;
    if (!v || !playing) return;
    const state = v.paused ? "paused" : "playing";
    this.send({
      type: "screen_state",
      state: {
        state,
        position: finite(v.currentTime),
        duration: finite(v.duration) ?? playing.stream.duration ?? null,
        audio_track: playing.audio,
        subtitle: playing.subtitle,
        error: null,
      },
    });
  }

  buffering(): void {
    const v = this.video;
    if (!v || !useScreen.getState().playing) return;
    this.send({
      type: "screen_state",
      state: { state: "buffering", position: finite(v.currentTime), duration: null, error: null },
    });
  }

  private finish(error?: string): void {
    this.video?.pause();
    useScreen.setState({ playing: null });
    this.send({
      type: "screen_state",
      state: { state: "idle", position: null, duration: null, error: error ?? null },
    });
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
