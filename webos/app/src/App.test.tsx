// The app against a hub whose socket is a double: what the screen shows, what the remote
// does, and what goes back to the hub.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App, HINT_MS } from "./App";
import { PAUSED_IDLE_MS } from "./Player";
import {
  CHANNEL,
  fakeHub,
  HELLO,
  request,
  STREAM,
  SYNC,
  type FakeSocket,
} from "./testing";

let hub: ReturnType<typeof fakeHub>["hub"];
let socket: () => FakeSocket;
let play: ReturnType<typeof vi.spyOn>;
let pause: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // jsdom has no media playback.
  play = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockResolvedValue(undefined);
  pause = vi
    .spyOn(HTMLMediaElement.prototype, "pause")
    .mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(
    () => undefined,
  );
  ({ hub, socket } = fakeHub());
  hub.start();
  socket().open();
  socket().receive(HELLO);
  socket().receive(SYNC);
  socket().receive({ type: "channel", channel: CHANNEL, player: "media.tv" });
});

afterEach(() => {
  cleanup(); // unmount while play and pause are still stubbed
  hub.screen.ended(); // drop a pending play's timer
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const key = (keyCode: number) => fireEvent.keyDown(window, { keyCode });
const screenMessages = () =>
  socket()
    .messages()
    .filter((m) => m.channel === CHANNEL);

/** Plays STREAM and returns its <video>, with what jsdom lacks set by hand. */
function playing(container: HTMLElement) {
  act(() => socket().receive(request(1, "play", { stream: STREAM })));
  const video = container.querySelector("video")!;
  const media = { paused: false, currentTime: 600 };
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
    get: () => 5400,
  });
  act(() => {
    video.dispatchEvent(new Event("playing"));
  });
  return { video, media };
}

test("the screen says hello with its profile on the channel", () => {
  expect(screenMessages()).toEqual([
    { type: "channel", channel: CHANNEL, profile: "webos22" },
  ]);
});

test("a stream plays full screen with its title and subtitles, and is answered once it plays", () => {
  const { container } = render(<App hub={hub} />);
  expect(container.querySelector("[data-idle]")).toBeTruthy();

  const { video } = playing(container);

  expect(container.querySelector("[data-idle]")).toBeNull();
  expect(video.getAttribute("src")).toBe(
    "/c/media/stream/jellyfin.library/Videos/1/stream",
  );
  expect(video.getAttribute("crossorigin")).toBe("anonymous"); // or WebVTT never loads
  expect(container.querySelector("track")?.getAttribute("src")).toBe(
    "/c/media/stream/jellyfin.library/Videos/1/3.vtt",
  );
  expect(container.textContent).toContain("The 400 Blows");
  expect(screenMessages()).toContainEqual({
    type: "channel",
    channel: CHANNEL,
    reply: 1,
    error: null,
  });
});

test("OK pauses and resumes; left and right seek 10 s", () => {
  const { container } = render(<App hub={hub} />);
  const { media } = playing(container);
  play.mockClear();

  key(13);
  expect(pause).toHaveBeenCalledTimes(1);
  media.paused = true;
  key(13);
  expect(play).toHaveBeenCalledTimes(1);

  key(39);
  expect(media.currentTime).toBe(610);
  key(37);
  key(37);
  expect(media.currentTime).toBe(590);
});

test("Back stops: the hub hears idle, the idle screen returns, and the app stays open", () => {
  const { container } = render(<App hub={hub} />);
  playing(container);

  expect(key(461)).toBe(false); // the default would close the app

  expect(container.querySelector("[data-player]")).toBeNull();
  expect(container.querySelector("[data-idle]")).toBeTruthy();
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

test("Back on a play still loading fails it", () => {
  const { container } = render(<App hub={hub} />);
  act(() => socket().receive(request(4, "play", { stream: STREAM })));
  expect(container.textContent).toContain("Loading…");

  key(461);

  expect(screenMessages().slice(-2)).toEqual([
    { type: "channel", channel: CHANNEL, reply: 4, error: "stopped" },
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

test("paused for a minute, the idle screen covers the picture; a key only uncovers it", () => {
  vi.useFakeTimers();
  const { container } = render(<App hub={hub} />);
  const { video, media } = playing(container);
  media.paused = true;
  act(() => {
    video.dispatchEvent(new Event("pause"));
  });

  act(() => vi.advanceTimersByTime(PAUSED_IDLE_MS - 1));
  expect(container.querySelector("[data-idle]")).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  const paused = container.querySelector("[data-idle] [data-paused]");
  expect(paused?.textContent).toContain("Paused");
  expect(paused?.textContent).toContain("The 400 Blows");

  play.mockClear();
  key(13);
  expect(container.querySelector("[data-idle]")).toBeNull();
  expect(play).not.toHaveBeenCalled();
});

test("with nothing playing, a key says to use the phone, for a few seconds", () => {
  vi.useFakeTimers();
  const { container } = render(<App hub={hub} />);
  expect(container.querySelector("[data-hint]")).toBeNull();

  key(40);

  expect(container.querySelector("[data-hint]")?.textContent).toBe(
    "Use the Shelter app on your phone",
  );
  act(() => vi.advanceTimersByTime(HINT_MS));
  expect(container.querySelector("[data-hint]")).toBeNull();
});

test("Back on the idle screen stays in the app", () => {
  render(<App hub={hub} />);
  expect(key(461)).toBe(false);
});

test("the screen speaks the hub's language", () => {
  const { container } = render(<App hub={hub} />);
  act(() => socket().receive({ ...HELLO, locale: "el" }));

  key(40);

  expect(container.querySelector("[data-hint]")?.textContent).toBe(
    "Χρησιμοποιήστε την εφαρμογή Shelter στο κινητό σας",
  );
});

test("a lost connection shows while the app reconnects", () => {
  const { container } = render(<App hub={hub} />);

  act(() => socket().close());

  expect(container.querySelector(".banner")?.textContent).toBe(
    "Hub offline, retrying…",
  );
});

test("a TV unpaired while it plays stops, so the film does not start again after pairing", () => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  try {
    const { container } = render(<App hub={hub} />);
    playing(container);

    act(() => socket().close(4401));

    expect(container.querySelector("[data-player]")).toBeNull();
    expect(hub.screen.state.getState().playing).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("an unpaired TV shows its pairing code, and connects again once approved", async () => {
  const fetch = vi.fn((url: string) =>
    Promise.resolve(
      Response.json(
        url === "/api/pair"
          ? {
              request_id: "r1",
              secret: "s",
              code: "482913",
              expires_at: Date.now() / 1000 + 600,
              approve_url: null,
            }
          : { status: "approved" },
      ),
    ),
  );
  vi.stubGlobal("fetch", fetch);
  try {
    localStorage.clear();
    const view = render(<App hub={hub} />);
    act(() => socket().close(4401));

    expect(await view.findByText("482 913")).toBeTruthy();
    await vi.waitFor(() => expect(socket().readyState).toBe(0)); // a new socket, connecting
    expect(fetch).toHaveBeenCalledWith(
      "/api/pair/check",
      expect.objectContaining({ method: "POST" }),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
