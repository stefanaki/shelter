import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Stream } from "@shelter/sdk";
import { useHub, useScreenClientForTests } from "../core/hub";
import { ScreenClient, useScreen, type ScreenOut } from "../core/screen";
import { thing } from "../core/testing";
import { TvShell } from "./App";

const STREAM: Stream = {
  url: "http://jf/film.mkv",
  start: 0,
  duration: 5400,
  audio_tracks: [
    { id: "1", label: "AAC" },
    { id: "2", label: "AC3" },
  ],
  subtitles: [{ id: "3", label: "English", url: "http://jf/3.vtt" }],
  subtitle: "3",
  item: { id: "jellyfin.library:item:x", source: "jellyfin.library", kind: "movie", title: "The 400 Blows", subtitle: "1959" },
};

let sent: ScreenOut[] = [];

beforeEach(() => {
  // jsdom has no media playback.
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  sent = [];
  const client = new ScreenClient((m) => sent.push(m));
  useScreenClientForTests(client);
  useHub.getState().setLocale("en");
  useHub.getState().handle({ type: "snapshot", entities: [thing("tapo.bulb", { on: false })], pages: [], plugins: {}, connections: [] });
  useScreen.setState({ player: "screen.tv", playing: null });
  client.handle({
    type: "screen_command", id: 1, command: "play", stream: STREAM,
    position: null, level: null, muted: null, kind: null, track: null,
  });
});

afterEach(() => {
  cleanup(); // unmount while play/pause are still stubbed
  vi.restoreAllMocks();
  useScreenClientForTests(null);
  useScreen.setState({ player: null, playing: null });
});

const key = (keyCode: number) => fireEvent.keyDown(window, { keyCode });

test("a stream plays fullscreen over the shell, with its title and subtitles", () => {
  const { container } = render(<TvShell />);
  const video = container.querySelector("video.player-video");
  expect(video?.getAttribute("src")).toBe("http://jf/film.mkv");
  expect(video?.getAttribute("crossorigin")).toBe("anonymous"); // or WebVTT never loads (spike 1)
  expect(container.querySelector("track")?.getAttribute("src")).toBe("http://jf/3.vtt");
  expect(container.textContent).toContain("The 400 Blows");

  act(() => {
    video?.dispatchEvent(new Event("playing"));
  });
  expect(sent).toContainEqual({ type: "screen_done", id: 1, ok: true, error: null });
});

test("the remote drives the player, not the shell; Back stops", () => {
  const { container } = render(<TvShell />);
  key(40); // ▼ opens audio & subtitles, it doesn't wake the controls behind
  expect(container.querySelector(".player-panel")).toBeTruthy();
  expect(container.querySelector(".tv-control")).toBeNull();
  expect([...container.querySelectorAll(".player-choice")].map((c) => c.textContent)).toEqual([
    "AAC",
    "AC3",
    "Off",
    "English",
  ]);
  key(461); // Back closes the panel first
  expect(container.querySelector(".player-panel")).toBeNull();
  key(461); // then stops
  expect(container.querySelector(".player")).toBeNull();
  expect(sent.at(-1)).toMatchObject({ type: "screen_state", state: { state: "idle" } });
});
