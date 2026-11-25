// This client as a screen (the hub's `webPlayer` option): its player entity on the media
// connection, the `media.screen` channel that names it and, with `film`, plays a film here at
// once, and `media.player.play` of a camera on it, which the channel plays live.
import type {
  ChannelMessage,
  HubMessage,
  JsonValue,
} from "../../../packages/ui/src/wire.gen";
import { fixture, type Fixture } from "./fixture";
import { FILM_ITEM, LIB } from "./jellyfin";
import { SPOTIFY_FIXTURES } from "./spotify";

type Json = Record<string, JsonValue>;

export const SCREEN_CHANNEL = "media.screen";
const OWN_PLAYER = "media.owner_phone";

const AUDIO = [
  { id: "1", label: "French AAC" },
  { id: "2", label: "English AAC" },
];

/** A file under the media connection's stream route for the library (`JELLYFIN_STREAM`). */
const FILM_STREAM: Json = {
  kind: "url",
  url: `/c/media/stream/${LIB}/Videos/f1/stream?static=true`,
  mime: "video/webm",
  start: 0,
  duration: 5940,
  item: FILM_ITEM,
  audio_tracks: AUDIO,
  audio_track: "1",
  subtitles: [{ id: "3", label: "English", url: null }],
  subtitle: null,
};

const OWN: Fixture = fixture(
  OWN_PLAYER,
  "Owner phone",
  ["media.screen", "media.player"],
  {
    state: "paused",
    item: FILM_ITEM,
    position: 1520,
    duration: 5940,
    audio_tracks: AUDIO,
    audio_track: "1",
    subtitles: [{ id: "3", label: "English" }],
    subtitle: null,
    volume: 100,
    muted: false,
    features: { streams: true, seek: true, stop: true },
  },
);

/** Spotify's desk speakers, which the mini-player shows, and this client's player. */
export function webPlayerFixtures(spotify: boolean): Fixture[] {
  const desk = SPOTIFY_FIXTURES.filter((f) => f.entity.id === "spotify.pc");
  return [...(spotify ? [] : desk), OWN];
}

/** The media connection's side of its screen channel and of this client's player. */
export class FakeScreen {
  constructor(
    private readonly send: (message: HubMessage) => void,
    private readonly film: boolean,
    private readonly names: (id: string) => string,
  ) {}

  /** The channel's first message is this client's hello as a web client. */
  channel(message: ChannelMessage): void {
    if (message.kind !== "web") return;
    this.send({ type: "channel", channel: SCREEN_CHANNEL, player: OWN_PLAYER });
    if (this.film)
      this.send({
        type: "channel",
        channel: SCREEN_CHANNEL,
        id: 1,
        command: "play",
        stream: FILM_STREAM,
      });
  }

  /** As the media connection does: the camera plays on this client's player, then the call
   * answers. Undefined: not this player's call. */
  call(target: string, op: string, args: Json): JsonValue | undefined {
    if (target !== OWN_PLAYER || op !== "media.player.play") return undefined;
    const source = String(args.item);
    const stream = {
      kind: "live",
      stream_source: source,
      title: this.names(source),
    };
    this.send({
      type: "channel",
      channel: SCREEN_CHANNEL,
      id: 2,
      command: "play",
      stream,
    });
    return null;
  }
}
