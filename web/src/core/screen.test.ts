import { beforeEach, describe, expect, it } from "vitest";
import type { Stream } from "@shelter/sdk";
import type { ScreenCommandMsg } from "@shelter/sdk/v1";
import { ScreenClient, useScreen, type ScreenOut, type VideoLike } from "./screen";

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

function cmd(id: number, command: ScreenCommandMsg["command"], extra: Partial<ScreenCommandMsg> = {}): ScreenCommandMsg {
  return { type: "screen_command", id, command, stream: null, position: null, level: null, muted: null, kind: null, track: null, ...extra };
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

describe("ScreenClient", () => {
  let sent: ScreenOut[];
  let client: ScreenClient;
  beforeEach(() => {
    sent = [];
    client = new ScreenClient((m) => sent.push(m));
    useScreen.setState({ player: null, playing: null });
  });
  const done = () => sent.filter((m) => m.type === "screen_done");
  const states = () => sent.flatMap((m) => (m.type === "screen_state" ? [m.state.state] : []));

  it("says hello and learns its player", () => {
    client.hello("webos22");
    expect(sent).toEqual([{ type: "screen_hello", profile: "webos22" }]);
    client.handle({ type: "screen", player: "screen.tv" });
    expect(useScreen.getState().player).toBe("screen.tv");
    client.disconnected();
    expect(useScreen.getState().player).toBeNull();
  });

  it("answers a play command once the video plays", () => {
    client.handle(cmd(7, "play", { stream: STREAM }));
    const playing = useScreen.getState().playing;
    expect(playing?.cmdId).toBe(7);
    expect(playing?.subtitle).toBe("3");
    expect(done()).toEqual([]); // not yet
    const { v } = fakeVideo();
    client.attach(v);
    v.paused = false;
    v.currentTime = 600;
    client.started();
    expect(done()).toEqual([{ type: "screen_done", id: 7, ok: true, error: null }]);
    expect(sent.at(-1)).toMatchObject({ type: "screen_state", state: { state: "playing", position: 600, subtitle: "3" } });
    client.started(); // a second "playing" event doesn't answer again
    expect(done()).toHaveLength(1);
  });

  it("reports a failure to play and goes idle", () => {
    client.handle(cmd(8, "play", { stream: STREAM }));
    client.failed("MEDIA_ERR_SRC_NOT_SUPPORTED");
    expect(done()).toEqual([{ type: "screen_done", id: 8, ok: false, error: "MEDIA_ERR_SRC_NOT_SUPPORTED" }]);
    expect(states()).toEqual(["idle"]);
    expect(useScreen.getState().playing).toBeNull();
  });

  it("controls the video", () => {
    client.handle(cmd(1, "play", { stream: STREAM }));
    const { v, tracks, audio } = fakeVideo();
    client.attach(v);
    client.handle(cmd(2, "resume"));
    expect(v.paused).toBe(false);
    client.handle(cmd(3, "pause"));
    expect(v.paused).toBe(true);
    client.handle(cmd(4, "seek", { position: 1200 }));
    expect(v.currentTime).toBe(1200);
    client.handle(cmd(5, "volume", { level: 40, muted: true }));
    expect(v.volume).toBeCloseTo(0.4);
    expect(v.muted).toBe(true);
    client.handle(cmd(6, "select_track", { kind: "subtitle", track: "3" }));
    expect(tracks[0]?.track.mode).toBe("showing");
    client.handle(cmd(9, "select_track", { kind: "subtitle", track: null }));
    expect(tracks[0]?.track.mode).toBe("disabled");
    expect(useScreen.getState().playing?.subtitle).toBeNull();
    client.handle(cmd(10, "select_track", { kind: "audio", track: "2" }));
    expect(audio.map((a) => a.enabled)).toEqual([false, true]);
    expect(done().every((d) => d.type === "screen_done" && d.ok)).toBe(true);
  });

  it("refuses controls with nothing playing, and stops", () => {
    client.handle(cmd(1, "pause"));
    expect(done()).toEqual([{ type: "screen_done", id: 1, ok: false, error: "nothing is playing" }]);
    client.handle(cmd(2, "play", { stream: STREAM }));
    client.attach(fakeVideo().v);
    client.handle(cmd(3, "stop"));
    expect(useScreen.getState().playing).toBeNull();
    expect(states()).toEqual(["idle"]);
    expect(done().at(-1)).toEqual({ type: "screen_done", id: 3, ok: true, error: null });
  });

  it("a new play command replaces what plays", () => {
    client.handle(cmd(1, "play", { stream: STREAM }));
    const first = useScreen.getState().playing?.key;
    client.handle(cmd(2, "play", { stream: { ...STREAM, url: "http://jf/other.m3u8" } }));
    const second = useScreen.getState().playing;
    expect(second?.key).not.toBe(first);
    expect(second?.stream.url).toBe("http://jf/other.m3u8");
  });
});
