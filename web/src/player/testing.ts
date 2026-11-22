// What the player's tests share: the hub's hello, a film's stream and the requests.
import type { HelloMsg, Stream } from "@shelter/sdk";
import type { VideoLike } from "./screen";

export const HELLO: HelloMsg = {
  type: "hello",
  client: { id: "c1", name: "Phone", role: "owner", created_at: 0, last_seen_at: null },
  version: "2",
  locale: "en",
};

export const STREAM: Stream = {
  url: "/api/media/jellyfin.library/stream/Videos/f1/stream?static=true",
  mime: "video/mp4",
  start: 600,
  duration: 5400,
  audio_tracks: [
    { id: "1", label: "AAC" },
    { id: "2", label: "AC3" },
  ],
  audio_track: "1",
  subtitles: [{ id: "3", label: "English", url: "/api/media/jellyfin.library/stream/Videos/f1/3.vtt" }],
  subtitle: "3",
  item: { id: "jellyfin.library:item:f1", source: "jellyfin.library", kind: "movie", title: "The 400 Blows", subtitle: "1959" },
};

export const LIVE: Stream = { kind: "live", url: "/api/video/webcam.desk/mse", video: "webcam.desk", title: "Desk" };

/** A request from the hub on the screen channel, as the socket delivers it. */
export function request(id: number, command: string, body: Record<string, unknown> = {}) {
  return { type: "channel", channel: "screen", id, command, ...body } as const;
}

export function fakeVideo() {
  const tracks = [{ dataset: { id: "3" } as DOMStringMap, track: { mode: "disabled" as TextTrackMode } }];
  const audio = [{ enabled: true }, { enabled: false }];
  const v: VideoLike = {
    currentTime: 0,
    duration: 5400,
    paused: true,
    volume: 1,
    muted: false,
    play() {
      this.paused = false;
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
