import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelMsg, HelloMsg, Stream } from "@shelter/sdk";
import { PLAY_TIMEOUT_MS, ScreenClient, useScreen, type ScreenOut, type VideoLike } from "./screen";

const STREAM: Stream = {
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
  item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "Film" },
};

/** A request from the hub on the screen channel, as the socket delivers it. */
function req(id: number, command: string, body: Record<string, unknown> = {}): ChannelMsg {
  return { type: "channel", channel: "screen", id, command, ...body };
}

function fakeVideo() {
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

const SCREEN = { type: "channel", channel: "screen" } as const;
const HELLO: HelloMsg = {
  type: "hello",
  client: { id: "c1", name: "TV", role: "guest", created_at: 0, last_seen_at: null },
  version: "2",
  locale: "en",
};

describe("ScreenClient", () => {
  let sent: ScreenOut[];
  let client: ScreenClient;
  beforeEach(() => {
    sent = [];
    client = new ScreenClient("browser", (m) => sent.push(m));
    useScreen.setState({ player: null, playing: null });
    client.hubMessage(HELLO);
    sent = [];
  });
  afterEach(() => {
    client.ended(); // drop a pending play's timer
    vi.useRealTimers();
  });
  const replies = () => sent.filter((m) => "reply" in m);
  const states = () => sent.flatMap((m) => ("state" in m ? [m.state] : []));

  it("says hello on the channel at each hub hello and learns its player", () => {
    client.hubMessage(HELLO);
    expect(sent).toEqual([{ ...SCREEN, profile: "browser" }]);
    client.hubMessage({ ...SCREEN, player: "screen.tv" });
    expect(useScreen.getState().player).toBe("screen.tv");
    client.hubMessage({ ...SCREEN, player: null });
    expect(useScreen.getState().player).toBeNull();
    client.hubMessage({ ...SCREEN, player: "screen.tv" });
    client.hubMessage({ type: "channel", channel: "pairing", player: "screen.other" });
    expect(useScreen.getState().player).toBe("screen.tv");
    client.disconnected();
    expect(useScreen.getState().player).toBeNull();
  });

  it("sends nothing on a new socket before its hello", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    const { v } = fakeVideo();
    client.attach(v);
    client.started();
    client.disconnected();
    sent = [];
    client.report(); // the video goes on while the socket reconnects
    client.buffering();
    expect(sent).toEqual([]); // the hub would take it for the channel's hello
    client.hubMessage(HELLO);
    client.report();
    expect(sent.map((m) => ("profile" in m ? "hello" : "state" in m ? m.state : m))).toEqual(["hello", "paused"]);
  });

  it("answers a play request once the video plays", () => {
    client.hubMessage(req(7, "play", { stream: STREAM }));
    const playing = useScreen.getState().playing;
    expect(playing?.playId).toBe(7);
    expect(playing?.subtitle).toBe("3");
    expect(replies()).toEqual([]); // not yet
    const { v } = fakeVideo();
    client.attach(v);
    v.paused = false;
    v.currentTime = 600;
    client.started();
    expect(replies()).toEqual([{ ...SCREEN, reply: 7, error: null }]);
    expect(sent.at(-1)).toEqual({
      ...SCREEN,
      state: "playing",
      position: 600,
      duration: 5400,
      audio_track: "1",
      subtitle: "3",
      error: null,
    });
    client.started(); // a second "playing" event doesn't answer again
    expect(replies()).toHaveLength(1);
  });

  it("answers a refused play before it reports idle", () => {
    client.hubMessage(req(8, "play", { stream: STREAM }));
    client.failed("MEDIA_ERR_SRC_NOT_SUPPORTED");
    expect(sent).toEqual([
      { ...SCREEN, reply: 8, error: "MEDIA_ERR_SRC_NOT_SUPPORTED" },
      { ...SCREEN, state: "idle", position: null, duration: null, error: "MEDIA_ERR_SRC_NOT_SUPPORTED" },
    ]);
    expect(useScreen.getState().playing).toBeNull();
  });

  it("gives up on a video that doesn't start before the hub does", () => {
    vi.useFakeTimers();
    client.hubMessage(req(9, "play", { stream: STREAM }));
    vi.advanceTimersByTime(PLAY_TIMEOUT_MS - 1);
    expect(replies()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(replies()).toEqual([{ ...SCREEN, reply: 9, error: "the video didn't start in time" }]);
    expect(states()).toEqual(["idle"]);
  });

  it("a video that started is not timed out", () => {
    vi.useFakeTimers();
    client.hubMessage(req(1, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.started();
    vi.advanceTimersByTime(PLAY_TIMEOUT_MS * 2);
    expect(replies()).toEqual([{ ...SCREEN, reply: 1, error: null }]);
    expect(useScreen.getState().playing).not.toBeNull();
  });

  it("controls the video", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    const { v, tracks, audio } = fakeVideo();
    client.attach(v);
    client.hubMessage(req(2, "resume"));
    expect(v.paused).toBe(false);
    client.hubMessage(req(3, "pause"));
    expect(v.paused).toBe(true);
    client.hubMessage(req(4, "seek", { position: 1200 }));
    expect(v.currentTime).toBe(1200);
    client.hubMessage(req(5, "volume", { level: 40, muted: true }));
    expect(v.volume).toBeCloseTo(0.4);
    expect(v.muted).toBe(true);
    client.hubMessage(req(6, "select_track", { kind: "subtitle", track: "3" }));
    expect(tracks[0]?.track.mode).toBe("showing");
    client.hubMessage(req(9, "select_track", { kind: "subtitle", track: null }));
    expect(tracks[0]?.track.mode).toBe("disabled");
    expect(useScreen.getState().playing?.subtitle).toBeNull();
    client.hubMessage(req(10, "select_track", { kind: "audio", track: "2" }));
    expect(audio.map((a) => a.enabled)).toEqual([false, true]);
    expect(sent.at(-2)).toMatchObject({ state: "paused", audio_track: "2", subtitle: null });
    expect(replies()).toEqual([2, 3, 4, 5, 6, 9, 10].map((id) => ({ ...SCREEN, reply: id, error: null })));
  });

  it("refuses controls with nothing playing, and unknown commands", () => {
    client.hubMessage(req(1, "pause"));
    client.hubMessage(req(2, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.hubMessage(req(3, "rewind"));
    expect(replies()).toEqual([
      { ...SCREEN, reply: 1, error: "nothing is playing" },
      { ...SCREEN, reply: 3, error: "unknown command rewind" },
    ]);
  });

  it("stops, failing a play that hasn't started", () => {
    client.hubMessage(req(2, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.hubMessage(req(3, "stop"));
    expect(useScreen.getState().playing).toBeNull();
    expect(states()).toEqual(["idle"]);
    expect(replies()).toEqual([
      { ...SCREEN, reply: 2, error: "stopped" },
      { ...SCREEN, reply: 3, error: null },
    ]);
  });

  it("a new play replaces what plays and fails the play it replaced", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    const first = useScreen.getState().playing?.key;
    client.hubMessage(req(2, "play", { stream: { ...STREAM, url: "http://jf/other.m3u8" } }));
    const second = useScreen.getState().playing;
    expect(second?.key).not.toBe(first);
    expect(second?.stream.url).toBe("http://jf/other.m3u8");
    expect(second?.playId).toBe(2);
    expect(replies()).toEqual([{ ...SCREEN, reply: 1, error: "replaced by another stream" }]);
  });

  it("never answers a request of a socket that dropped", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.disconnected();
    client.hubMessage(HELLO);
    sent = [];
    client.started();
    expect(replies()).toEqual([]);
    expect(states()).toEqual(["paused"]); // the video goes on; the new socket hears of it
  });

  it("a video still loading when the socket dropped still times out", () => {
    vi.useFakeTimers();
    client.hubMessage(req(1, "play", { stream: STREAM }));
    client.disconnected();
    client.hubMessage(HELLO);
    sent = [];
    vi.advanceTimersByTime(PLAY_TIMEOUT_MS);
    expect(useScreen.getState().playing).toBeNull();
    expect(sent).toEqual([
      { ...SCREEN, state: "idle", position: null, duration: null, error: "the video didn't start in time" },
    ]);
  });

  it("refuses a request without what it needs", () => {
    client.hubMessage(req(1, "play", { stream: null }));
    client.hubMessage(req(2, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.hubMessage(req(3, "seek", {}));
    expect(replies()).toEqual([
      { ...SCREEN, reply: 1, error: "no stream" },
      { ...SCREEN, reply: 3, error: "no position" },
    ]);
  });

  it("ignores other messages on the channel", () => {
    client.hubMessage({ ...SCREEN, something: 1 });
    client.hubMessage({ ...SCREEN, id: 4 });
    expect(sent).toEqual([]);
    expect(useScreen.getState()).toEqual({ player: null, playing: null });
  });
});
