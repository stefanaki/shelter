import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";
import type { Connection } from "../core/connection";
import { screenClient, useConnectionForTests } from "../core/hub";
import { WebPlayer } from "./Player";
import { HELLO, LIVE, request, STREAM } from "./testing";

let sent: Record<string, unknown>[];
let play: MockInstance<() => Promise<void>>;

beforeEach(() => {
  sent = [];
  useConnectionForTests({ send: (msg: Record<string, unknown>) => void sent.push(msg) } as unknown as Connection);
  // jsdom has no media playback.
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
  act(() => {
    screenClient.hubMessage(HELLO);
    screenClient.hubMessage({ type: "channel", channel: "screen", player: "screen.phone" });
  });
  sent = [];
});

afterEach(() => {
  act(() => screenClient.ended());
  useConnectionForTests(null);
  vi.restoreAllMocks();
});

const replies = () => sent.filter((m) => "reply" in m);
const states = () => sent.flatMap((m) => ("state" in m ? [m.state] : []));

function playFilm() {
  render(<WebPlayer />);
  act(() => screenClient.hubMessage(request(1, "play", { stream: STREAM })));
  const video = document.querySelector<HTMLVideoElement>("[data-web-player] video")!;
  return video;
}

test("nothing shows until the hub sends something to play", () => {
  render(<WebPlayer />);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a play from the hub fills the screen and is answered once the video plays", async () => {
  const video = playFilm();

  expect(screen.getByRole("dialog", { name: "The 400 Blows" })).toBeTruthy();
  await waitFor(() => expect(play).toHaveBeenCalled());
  expect(video.getAttribute("src")).toBe(STREAM.url);
  expect(replies()).toEqual([]);
  Object.defineProperty(video, "paused", { configurable: true, value: false });
  act(() => void video.dispatchEvent(new Event("playing")));

  expect(replies()).toEqual([{ type: "channel", channel: "screen", reply: 1, error: null }]);
  expect(states()).toEqual(["playing"]);
});

test("a start the browser blocks waits for a tap, and the hub hears it is paused", async () => {
  play.mockRejectedValueOnce(new DOMException("needs a tap", "NotAllowedError"));
  playFilm();

  const button = await screen.findByRole("button", { name: "Play" });
  expect(replies()).toEqual([{ type: "channel", channel: "screen", reply: 1, error: null }]);
  expect(states()).toEqual(["paused"]);

  fireEvent.click(button);
  expect(play).toHaveBeenCalledTimes(2);
});

test("closing stops it: the player goes and the hub hears idle", async () => {
  playFilm();
  await waitFor(() => expect(play).toHaveBeenCalled());

  fireEvent.click(screen.getByRole("button", { name: "Close the player" }));

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(states().at(-1)).toBe("idle");
});

test("space pauses, the arrows seek ten seconds and Esc closes", async () => {
  const video = playFilm();
  await waitFor(() => expect(play).toHaveBeenCalled());
  Object.defineProperty(video, "paused", { configurable: true, value: false });
  const pause = vi.mocked(HTMLMediaElement.prototype.pause);
  pause.mockClear();
  video.currentTime = 600;

  fireEvent.keyDown(window, { key: " " });
  expect(pause).toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(video.currentTime).toBe(610);
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  expect(video.currentTime).toBe(590);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a video that can't play says why, and the hub hears the failure", async () => {
  const video = playFilm();
  await waitFor(() => expect(play).toHaveBeenCalled());

  act(() => void video.dispatchEvent(new Event("error")));

  expect(replies()).toEqual([{ type: "channel", channel: "screen", reply: 1, error: "media error ?" }]);
  expect(states().at(-1)).toBe("idle");
});

test("a camera plays live, with no position", async () => {
  vi.stubGlobal("RTCPeerConnection", undefined);
  render(<WebPlayer />);
  act(() => screenClient.hubMessage(request(2, "play", { stream: LIVE })));

  const img = await waitFor(() => {
    const found = document.querySelector<HTMLImageElement>("[data-web-player] img");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(img.getAttribute("src")).toMatch(/^\/api\/video\/webcam\.desk\/mjpeg/);
  expect(screen.getByRole("dialog", { name: "Desk" })).toBeTruthy();
  // Muted, so no browser holds it for a tap; the person turns the sound on.
  fireEvent.click(screen.getByRole("button", { name: "Turn the sound on" }));
  expect(screen.getByRole("button", { name: "Turn the sound off" })).toBeTruthy();
  vi.unstubAllGlobals();
});

test("full screen takes the whole page, so the tracks menu and tooltips show in it", async () => {
  const requestFullscreen = vi.fn(() => Promise.resolve());
  document.documentElement.requestFullscreen = requestFullscreen;
  playFilm();
  await waitFor(() => expect(play).toHaveBeenCalled());

  fireEvent.click(screen.getByRole("button", { name: "Full screen" }));

  expect(requestFullscreen).toHaveBeenCalledOnce();
  expect(requestFullscreen.mock.contexts[0]).toBe(document.documentElement);
});
