import { mediaClient } from "@shelter/media/testing";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";
import { screenClient, useConnectionForTests, useHub } from "../core/hub";
import { connection, synced, thing } from "../core/testing";
import { useDetail } from "../host/Detail";
import { WebPlayer } from "./Player";
import { HELLO, LIVE, MEDIA, request, SCREEN_CHANNEL, STREAM } from "./testing";

const OWN = "media.phone";

let sent: Record<string, unknown>[];
let calls: [string, string, object][];
let play: MockInstance<() => Promise<void>>;

function renderPlayer() {
  return render(<WebPlayer />, { wrapper: mediaClient({ ownPlayer: OWN }) });
}

beforeEach(() => {
  sent = [];
  calls = [];
  useConnectionForTests({
    send: (message: object) => {
      sent.push(message as Record<string, unknown>);
      return true;
    },
    call: (target: string, op: string, args: object) => {
      calls.push([target, op, args]);
      return Promise.resolve(null);
    },
  });
  // jsdom has no media playback.
  play = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
    () => undefined,
  );
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(
    () => undefined,
  );
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
  act(() => {
    screenClient.hubMessage(HELLO);
    screenClient.setConnection(MEDIA);
    screenClient.hubMessage({
      type: "channel",
      channel: SCREEN_CHANNEL,
      player: OWN,
    });
  });
  sent = [];
});

afterEach(() => {
  act(() => {
    screenClient.ended();
    screenClient.setConnection(null);
  });
  useConnectionForTests(null);
  vi.restoreAllMocks();
});

const replies = () => sent.filter((m) => "reply" in m);
const states = () => sent.flatMap((m) => ("state" in m ? [m.state] : []));

function playFilm() {
  renderPlayer();
  act(() => screenClient.hubMessage(request(1, "play", { stream: STREAM })));
  const video = document.querySelector<HTMLVideoElement>(
    "[data-web-player] video",
  )!;
  return video;
}

test("nothing shows until the hub sends something to play", () => {
  renderPlayer();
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

  expect(replies()).toEqual([
    { type: "channel", channel: SCREEN_CHANNEL, reply: 1, error: null },
  ]);
  expect(states()).toEqual(["playing"]);
});

test("a start the browser blocks waits for a tap, and the hub hears it is paused", async () => {
  play.mockRejectedValueOnce(
    new DOMException("needs a tap", "NotAllowedError"),
  );
  playFilm();

  const button = await screen.findByRole("button", { name: "Play" });
  expect(replies()).toEqual([
    { type: "channel", channel: SCREEN_CHANNEL, reply: 1, error: null },
  ]);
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

  expect(replies()).toEqual([
    {
      type: "channel",
      channel: SCREEN_CHANNEL,
      reply: 1,
      error: "media error ?",
    },
  ]);
  expect(states().at(-1)).toBe("idle");
});

test("a camera plays live, with no position", async () => {
  vi.stubGlobal("RTCPeerConnection", undefined);
  renderPlayer();
  act(() => screenClient.hubMessage(request(2, "play", { stream: LIVE })));

  const img = await waitFor(() => {
    const found = document.querySelector<HTMLImageElement>(
      "[data-web-player] img",
    );
    expect(found).not.toBeNull();
    return found!;
  });
  expect(img.getAttribute("src")).toMatch(
    /^\/c\/media\/live\/webcam\.desk\/mjpeg/,
  );
  expect(screen.getByRole("dialog", { name: "Desk" })).toBeTruthy();
  // Muted, so no browser holds it for a tap; the person turns the sound on.
  fireEvent.click(screen.getByRole("button", { name: "Turn the sound on" }));
  expect(
    screen.getByRole("button", { name: "Turn the sound off" }),
  ).toBeTruthy();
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

const SCREEN_TYPES = ["media.screen", "media.player"];
const SCREEN_STATE = {
  state: "idle",
  features: { streams: true, seek: true, stop: true },
};

function home() {
  const things = [
    thing(
      "jellyfin.library",
      { features: { streams: true } },
      { name: "Jellyfin", types: ["jellyfin.library", "media.library"] },
    ),
    thing(OWN, SCREEN_STATE, { name: "Phone", types: SCREEN_TYPES }),
    thing("media.tv", SCREEN_STATE, {
      name: "Living room",
      types: SCREEN_TYPES,
    }),
  ];
  act(() => {
    for (const message of synced(things, [
      connection("jellyfin"),
      connection(MEDIA),
    ]))
      useHub.getState().handle(message);
  });
}

test("Play on… sends a camera to another screen, and closes here", async () => {
  vi.stubGlobal("RTCPeerConnection", undefined);
  home();
  renderPlayer();
  act(() => screenClient.hubMessage(request(2, "play", { stream: LIVE })));

  fireEvent.click(screen.getByRole("button", { name: "Play on…" }));
  expect(
    screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label")),
  ).toEqual(["Living room"]); // not this device
  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  expect(calls).toEqual([
    ["media.tv", "media.player.play", { item: "webcam.desk", resume: true }],
  ]);
  expect(screen.queryByRole("dialog", { name: "Desk" })).toBeNull();
  vi.unstubAllGlobals();
});

test("Play on… stops the film here and plays it there", async () => {
  home();
  playFilm();
  await waitFor(() => expect(play).toHaveBeenCalled());

  fireEvent.click(screen.getByRole("button", { name: "Play on…" }));
  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  expect(states().at(-1)).toBe("idle");
  expect(calls).toEqual([
    [
      "media.tv",
      "media.player.play",
      { item: "jellyfin.library:item:f1", resume: true },
    ],
  ]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("opening the player closes a detail, which would sit over it", () => {
  act(() => useDetail.getState().open("webcam.desk"));
  renderPlayer();

  act(() => screenClient.hubMessage(request(1, "play", { stream: STREAM })));

  expect(useDetail.getState().entity).toBeNull();
});

test("keys in the Play on… popover are the popover's: Esc closes it, not the player", async () => {
  home();
  playFilm();
  await waitFor(() => expect(play).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Play on…" }));
  const radio = screen.getByRole("radio", { name: "Living room" });

  fireEvent.keyDown(radio, { key: "Escape" });
  fireEvent.keyDown(radio, { key: " " });

  expect(screen.getByRole("dialog", { name: "The 400 Blows" })).toBeTruthy();
  expect(vi.mocked(HTMLMediaElement.prototype.pause)).not.toHaveBeenCalled();
});
