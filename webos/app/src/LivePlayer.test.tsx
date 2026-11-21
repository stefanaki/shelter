// A camera's live picture on the TV: the app against a hub whose sockets are doubles, and
// MSE doubles for the picture.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { fakeHub, fakeMse, HELLO, LIVE, request, type FakeSocket } from "./testing";

let hub: ReturnType<typeof fakeHub>["hub"];
let socket: () => FakeSocket;
let mse: ReturnType<typeof fakeMse>;

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  mse = fakeMse(vi.stubGlobal);
  ({ hub, socket } = fakeHub());
  hub.start();
  socket().open();
  socket().receive(HELLO);
  socket().receive({ type: "channel", channel: "screen", player: "screen.tv" });
});

afterEach(() => {
  cleanup();
  hub.screen.ended();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const key = (keyCode: number) => fireEvent.keyDown(window, { keyCode });
const screenMessages = () => socket().messages().filter((m) => m.channel === "screen");

/** Plays LIVE and returns its <video>, with what jsdom lacks set by hand. */
function watching(container: HTMLElement) {
  act(() => socket().receive(request(1, "play", { stream: LIVE })));
  const video = container.querySelector("video")!;
  const media = { paused: false, currentTime: 12 };
  Object.defineProperty(video, "paused", { configurable: true, get: () => media.paused });
  Object.defineProperty(video, "currentTime", {
    configurable: true,
    get: () => media.currentTime,
    set: (t: number) => (media.currentTime = t),
  });
  Object.defineProperty(video, "duration", { configurable: true, get: () => Infinity });
  act(() => {
    video.dispatchEvent(new Event("playing"));
  });
  return { video, media };
}

test("a live picture plays over the hub's mse socket, named and marked live", () => {
  const { container } = render(<App hub={hub} />);

  const { video } = watching(container);

  expect(mse.socket().url).toBe(`ws://${location.host}/api/video/webcam.desk/mse`);
  expect(video.getAttribute("src")).toBe("blob:live/1");
  expect(container.querySelector(".osd-title")?.textContent).toBe("DeskLive");
  expect(container.querySelector(".osd-time")).toBeNull(); // no position, no length
  expect(container.textContent).not.toContain("seek");
  expect(screenMessages()).toContainEqual({ type: "channel", channel: "screen", reply: 1, error: null });
  expect(screenMessages().slice(-1)).toEqual([
    {
      type: "channel",
      channel: "screen",
      state: "playing",
      position: null,
      duration: null,
      audio_track: null,
      subtitle: null,
      error: null,
    },
  ]);
});

test("left and right do nothing on a live picture; Back stops it", () => {
  const { container } = render(<App hub={hub} />);
  const { media } = watching(container);

  key(39);
  key(37);
  expect(media.currentTime).toBe(12);

  key(461);
  expect(container.querySelector("[data-player]")).toBeNull();
  expect(mse.socket().closed).toBe(true);
  expect(screenMessages().slice(-1)).toEqual([
    { type: "channel", channel: "screen", state: "idle", position: null, duration: null, error: null },
  ]);
});

test("a camera the hub refuses fails the play with the hub's reason", () => {
  const { container } = render(<App hub={hub} />);
  act(() => socket().receive(request(2, "play", { stream: LIVE })));

  act(() => mse.socket().drop(4404, "no video 'webcam.desk'"));

  expect(container.querySelector("[data-player]")).toBeNull();
  expect(screenMessages().slice(-2)).toEqual([
    { type: "channel", channel: "screen", reply: 2, error: "no video 'webcam.desk'" },
    { type: "channel", channel: "screen", state: "idle", position: null, duration: null, error: "no video 'webcam.desk'" },
  ]);
});

test("paused, the socket closes; resumed, the picture starts again at the live edge", () => {
  const { container } = render(<App hub={hub} />);
  const { video, media } = watching(container);
  const first = mse.socket();

  media.paused = true;
  act(() => {
    video.dispatchEvent(new Event("pause"));
  });
  expect(first.closed).toBe(true);
  expect(container.textContent).toContain("Paused");

  media.paused = false;
  act(() => {
    video.dispatchEvent(new Event("play"));
  });
  expect(mse.sockets()).toHaveLength(2);
  expect(mse.socket().closed).toBe(false);
  expect(video.getAttribute("src")).toBe("blob:live/2");
});
