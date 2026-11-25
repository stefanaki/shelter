import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connection } from "../core/testing";
import {
  mediaConnection,
  PLAY_TIMEOUT_MS,
  ScreenClient,
  type ScreenOut,
} from "./screen";
import {
  fakeVideo,
  HELLO,
  LIVE,
  MEDIA,
  request as req,
  SCREEN_CHANNEL,
  STREAM,
} from "./testing";

const SCREEN = { type: "channel", channel: SCREEN_CHANNEL } as const;
const OPEN = { ...SCREEN, profile: "browser", kind: "web" };

describe("ScreenClient", () => {
  let sent: ScreenOut[];
  let client: ScreenClient;
  beforeEach(() => {
    sent = [];
    client = new ScreenClient((m) => sent.push(m));
    client.hubMessage(HELLO);
    client.setConnection(MEDIA);
    sent = [];
  });
  afterEach(() => {
    client.ended(); // drop a pending play's timer
    vi.useRealTimers();
  });
  const state = () => client.state.getState();
  const replies = () => sent.filter((m) => "reply" in m);
  const states = () => sent.flatMap((m) => ("state" in m ? [m.state] : []));

  it("says it is a web client at each hub hello, and learns its player", () => {
    client.hubMessage(HELLO);
    expect(sent).toEqual([OPEN]);
    client.hubMessage({ ...SCREEN, player: "media.phone" });
    expect(state().player).toBe("media.phone");
    client.hubMessage({
      type: "channel",
      channel: "pairing",
      player: "media.other",
    });
    expect(state().player).toBe("media.phone");
    client.disconnected();
    expect(state().player).toBeNull();
  });

  it("opens the channel once a media connection runs, and again on another", () => {
    const fresh = new ScreenClient((m) => sent.push(m));
    sent = [];
    fresh.hubMessage(HELLO);
    expect(sent).toEqual([]);
    fresh.setConnection(MEDIA);
    expect(sent).toEqual([OPEN]);
    fresh.hubMessage({ ...SCREEN, player: "media.phone" });
    fresh.setConnection(null);
    expect(fresh.state.getState().player).toBeNull();
    fresh.setConnection("media_2");
    expect(sent.at(-1)).toEqual({
      type: "channel",
      channel: "media_2.screen",
      profile: "browser",
      kind: "web",
    });
  });

  it("opens the channel again when the same media connection starts again", () => {
    client.setConnection(null);
    expect(sent).toEqual([]);
    client.setConnection(MEDIA);
    expect(sent).toEqual([OPEN]);
  });

  it("ends what plays, with no report, when the media connection stops or changes", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    const { v } = fakeVideo();
    client.attach(v);
    v.paused = false;
    client.started();
    sent = [];
    client.setConnection(null);
    expect(state().playing).toBeNull();
    expect(v.paused).toBe(true);
    expect(sent).toEqual([]);

    client.setConnection(MEDIA);
    client.hubMessage(req(2, "play", { stream: STREAM }));
    sent = [];
    client.setConnection("media_2");
    expect(state().playing).toBeNull();
    expect(sent).toEqual([
      {
        type: "channel",
        channel: "media_2.screen",
        profile: "browser",
        kind: "web",
      },
    ]);
  });

  it("keeps playing through a socket drop", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    const { v } = fakeVideo();
    client.attach(v);
    v.paused = false;
    client.started();
    client.disconnected();
    expect(state().playing?.stream).toEqual(STREAM);
    expect(v.paused).toBe(false);
  });

  it("finds the media connection that runs", () => {
    expect(
      mediaConnection([
        connection("media", { status: "starting" }),
        connection("media_2"),
        connection("tapo"),
      ]),
    ).toBe("media_2");
    expect(mediaConnection([connection("tapo")])).toBeNull();
  });

  it("sends nothing on a new socket before its hello", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.started();
    client.disconnected();
    sent = [];
    client.report();
    client.buffering();
    expect(sent).toEqual([]); // the hub would take it for the channel's hello
  });

  it("answers a play once the video plays, and reports where it is", () => {
    client.hubMessage(req(7, "play", { stream: STREAM }));
    expect(replies()).toEqual([]);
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
    client.started();
    expect(replies()).toHaveLength(1);
  });

  it("answers a play the browser holds for a tap as done, and paused", () => {
    client.hubMessage(req(7, "play", { stream: STREAM }));
    const { v } = fakeVideo(); // paused: play() was refused
    client.attach(v);
    client.started();
    expect(replies()).toEqual([{ ...SCREEN, reply: 7, error: null }]);
    expect(states()).toEqual(["paused"]);
  });

  it("answers a refused play before it reports idle", () => {
    client.hubMessage(req(8, "play", { stream: STREAM }));
    client.failed("MEDIA_ERR_SRC_NOT_SUPPORTED");
    expect(sent).toEqual([
      { ...SCREEN, reply: 8, error: "MEDIA_ERR_SRC_NOT_SUPPORTED" },
      {
        ...SCREEN,
        state: "idle",
        position: null,
        duration: null,
        error: "MEDIA_ERR_SRC_NOT_SUPPORTED",
      },
    ]);
  });

  it("refuses a play with no stream it can play", () => {
    client.hubMessage(req(4, "play", { stream: { kind: "live" } }));
    expect(replies()).toEqual([{ ...SCREEN, reply: 4, error: "no stream" }]);
    expect(state().playing).toBeNull();
  });

  it("gives up on a video that doesn't start before the hub does", () => {
    vi.useFakeTimers();
    client.hubMessage(req(9, "play", { stream: STREAM }));
    vi.advanceTimersByTime(PLAY_TIMEOUT_MS);
    expect(replies()).toEqual([
      { ...SCREEN, reply: 9, error: "the video didn't start in time" },
    ]);
    expect(states()).toEqual(["idle"]);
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
    expect([v.volume, v.muted]).toEqual([0.4, true]);
    client.hubMessage(req(6, "select_track", { kind: "subtitle", track: "3" }));
    expect(tracks[0]?.track.mode).toBe("showing");
    client.hubMessage(req(7, "select_track", { kind: "audio", track: "2" }));
    expect(audio.map((a) => a.enabled)).toEqual([false, true]);
    expect(replies()).toEqual(
      [2, 3, 4, 5, 6, 7].map((id) => ({ ...SCREEN, reply: id, error: null })),
    );
  });

  it("stops, failing a play that hasn't started", () => {
    client.hubMessage(req(2, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.hubMessage(req(3, "stop"));
    expect(state().playing).toBeNull();
    expect(replies()).toEqual([
      { ...SCREEN, reply: 2, error: "stopped" },
      { ...SCREEN, reply: 3, error: null },
    ]);
  });

  it("a new play replaces what plays and fails the play it replaced", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    const first = state().playing?.key;
    client.hubMessage(
      req(2, "play", { stream: { ...STREAM, url: "/other.m3u8" } }),
    );
    expect(state().playing?.key).not.toBe(first);
    expect(replies()).toEqual([
      { ...SCREEN, reply: 1, error: "replaced by another stream" },
    ]);
  });

  it("never answers a request of a socket that dropped", () => {
    client.hubMessage(req(1, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.disconnected();
    client.hubMessage(HELLO);
    sent = [];
    client.started();
    expect(replies()).toEqual([]);
    expect(states()).toEqual(["paused"]);
  });

  it("a camera that comes as MJPEG, with no <video>, plays", () => {
    client.hubMessage(req(5, "play", { stream: LIVE }));
    client.attach(null);
    client.started();
    expect(replies()).toEqual([{ ...SCREEN, reply: 5, error: null }]);
    expect(sent.at(-1)).toMatchObject({
      state: "playing",
      position: null,
      duration: null,
    });
  });
});
