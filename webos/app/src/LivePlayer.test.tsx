// A camera's live picture on the TV: the app against a hub whose socket is a double, and MSE
// and the media connection's `live/` route as doubles.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { LOST, LOST_WAIT_MS, PAUSED_IDLE_MS } from "./Player";
import {
  CHANNEL,
  fakeHub,
  fakeMse,
  HELLO,
  LIVE,
  request,
  settle,
  SYNC,
  type FakeSocket,
} from "./testing";

let hub: ReturnType<typeof fakeHub>["hub"];
let socket: () => FakeSocket;
let mse: ReturnType<typeof fakeMse>;

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
    () => undefined,
  );
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(
    () => undefined,
  );
  mse = fakeMse(vi.stubGlobal);
  ({ hub, socket } = fakeHub());
  hub.start();
  socket().open();
  socket().receive(HELLO);
  socket().receive(SYNC);
  socket().receive({ type: "channel", channel: CHANNEL, player: "media.tv" });
});

afterEach(() => {
  cleanup();
  hub.screen.ended();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const key = (keyCode: number) => fireEvent.keyDown(window, { keyCode });
const screenMessages = () =>
  socket()
    .messages()
    .filter((m) => m.channel === CHANNEL);

/** Plays LIVE and returns its <video>, with what jsdom lacks set by hand. */
function watching(container: HTMLElement) {
  act(() => socket().receive(request(1, "play", { stream: LIVE })));
  const video = container.querySelector("video")!;
  const media = { paused: false, currentTime: 12 };
  Object.defineProperty(video, "paused", {
    configurable: true,
    get: () => media.paused,
  });
  Object.defineProperty(video, "currentTime", {
    configurable: true,
    get: () => media.currentTime,
    set: (t: number) => (media.currentTime = t),
  });
  Object.defineProperty(video, "duration", {
    configurable: true,
    get: () => Infinity,
  });
  act(() => {
    video.dispatchEvent(new Event("playing"));
  });
  return { video, media };
}

test("a live picture plays through the media connection's mse route, named and marked live", async () => {
  const { container } = render(<App hub={hub} />);

  const { video } = watching(container);
  await act(settle);

  expect(mse.request().url).toBe(
    "/c/media/live/webcam.desk/mse?codecs=avc1.640029%2Cmp4a.40.2",
  );
  expect(video.getAttribute("src")).toBe("blob:live/1");
  expect(container.querySelector(".osd-title")?.textContent).toBe("DeskLive");
  expect(container.querySelector(".osd-time")).toBeNull(); // no position, no length
  expect(container.textContent).not.toContain("seek");
  expect(screenMessages()).toContainEqual({
    type: "channel",
    channel: CHANNEL,
    reply: 1,
    error: null,
  });
  expect(screenMessages().slice(-1)).toEqual([
    {
      type: "channel",
      channel: CHANNEL,
      state: "playing",
      position: null,
      duration: null,
      audio_track: null,
      subtitle: null,
      error: null,
    },
  ]);
});

test("left and right do nothing on a live picture; Back stops it", async () => {
  const { container } = render(<App hub={hub} />);
  const { media } = watching(container);
  await act(settle);

  key(39);
  key(37);
  expect(media.currentTime).toBe(12);

  key(461);
  expect(container.querySelector("[data-player]")).toBeNull();
  expect(mse.request().aborted).toBe(true);
  expect(screenMessages().slice(-1)).toEqual([
    {
      type: "channel",
      channel: CHANNEL,
      state: "idle",
      position: null,
      duration: null,
      error: null,
    },
  ]);
});

test("a camera the hub refuses fails the play with the hub's reason", async () => {
  mse.answer({ status: 404, detail: "no stream source 'webcam.desk'" });
  const { container } = render(<App hub={hub} />);
  act(() => socket().receive(request(2, "play", { stream: LIVE })));

  await act(settle);

  expect(container.querySelector("[data-player]")).toBeNull();
  expect(screenMessages().slice(-2)).toEqual([
    {
      type: "channel",
      channel: CHANNEL,
      reply: 2,
      error: "no stream source 'webcam.desk'",
    },
    {
      type: "channel",
      channel: CHANNEL,
      state: "idle",
      position: null,
      duration: null,
      error: "no stream source 'webcam.desk'",
    },
  ]);
});

test("a picture that breaks off ends with the stream source's error from its state", async () => {
  const { container } = render(<App hub={hub} />);
  watching(container);
  await act(settle);
  socket().receive({
    type: "state",
    id: "webcam.desk",
    value: { error: "the camera is unplugged" },
    status: "live",
    at: 1,
  });

  mse.breakOff();
  await act(settle);

  expect(container.querySelector("[data-player]")).toBeNull();
  expect(screenMessages().slice(-1)).toEqual([
    {
      type: "channel",
      channel: CHANNEL,
      state: "idle",
      position: null,
      duration: null,
      error: "the camera is unplugged",
    },
  ]);
});

test("a picture that breaks off waits a moment for its source's state to say why", async () => {
  const { container } = render(<App hub={hub} />);
  watching(container);
  await act(settle);
  vi.useFakeTimers();

  mse.breakOff();
  await act(() => vi.advanceTimersByTimeAsync(LOST_WAIT_MS / 2));
  expect(container.querySelector("[data-player]")).toBeTruthy();
  act(() =>
    socket().receive({
      type: "state",
      id: "webcam.desk",
      value: { error: "the camera is unplugged" },
      status: "live",
      at: 1,
    }),
  );

  expect(container.querySelector("[data-player]")).toBeNull();
  expect(screenMessages().slice(-1)).toEqual([
    {
      type: "channel",
      channel: CHANNEL,
      state: "idle",
      position: null,
      duration: null,
      error: "the camera is unplugged",
    },
  ]);
});

test("a picture that breaks off while its source has no error says it broke off", async () => {
  const { container } = render(<App hub={hub} />);
  watching(container);
  await act(settle);
  vi.useFakeTimers();

  mse.breakOff();
  await act(() => vi.advanceTimersByTimeAsync(LOST_WAIT_MS - 1));
  expect(container.querySelector("[data-player]")).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(1));

  expect(container.querySelector("[data-player]")).toBeNull();
  expect(screenMessages().slice(-1)).toEqual([
    {
      type: "channel",
      channel: CHANNEL,
      state: "idle",
      position: null,
      duration: null,
      error: LOST,
    },
  ]);
});

test("a picture stopped while it waits for its source's state reports nothing more", async () => {
  const { container } = render(<App hub={hub} />);
  watching(container);
  await act(settle);
  vi.useFakeTimers();
  mse.breakOff();
  await act(() => vi.advanceTimersByTimeAsync(0));

  key(461);
  const sent = screenMessages().length;
  await act(() => vi.advanceTimersByTimeAsync(LOST_WAIT_MS));

  expect(screenMessages()).toHaveLength(sent);
});

test("buffering reports no position either", () => {
  const { container } = render(<App hub={hub} />);
  const { video } = watching(container);

  act(() => {
    video.dispatchEvent(new Event("waiting"));
  });

  expect(screenMessages().slice(-1)).toEqual([
    {
      type: "channel",
      channel: CHANNEL,
      state: "buffering",
      position: null,
      duration: null,
      error: null,
    },
  ]);
});

test("paused for a minute, the idle screen names the camera", () => {
  vi.useFakeTimers();
  const { container } = render(<App hub={hub} />);
  const { video, media } = watching(container);
  media.paused = true;
  act(() => {
    video.dispatchEvent(new Event("pause"));
  });

  act(() => vi.advanceTimersByTime(PAUSED_IDLE_MS));

  expect(
    container.querySelector("[data-idle] [data-paused]")?.textContent,
  ).toBe("PausedDesk");
});

test("paused, the request is aborted; resumed, the picture starts again at the live edge", async () => {
  const { container } = render(<App hub={hub} />);
  const { video, media } = watching(container);
  await act(settle);
  const first = mse.request();
  const play = vi.mocked(HTMLMediaElement.prototype.play);

  media.paused = true;
  act(() => {
    video.dispatchEvent(new Event("pause"));
  });
  expect(first.aborted).toBe(true);
  expect(container.textContent).toContain("Paused");

  play.mockClear();
  media.paused = false;
  act(() => {
    video.dispatchEvent(new Event("play"));
  });
  await act(settle);
  expect(mse.requests).toHaveLength(2);
  expect(mse.request().aborted).toBe(false);
  expect(video.getAttribute("src")).toBe("blob:live/2");
  expect(play).toHaveBeenCalledTimes(1); // the new source reset the video
});
