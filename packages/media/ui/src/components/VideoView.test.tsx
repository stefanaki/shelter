import { entity, fakeHost } from "@shelter/sdk/testing";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeMse } from "../live-doubles";
import { forgetStreamMethod, snapshotUrl } from "../stream";
import { mediaClient } from "../testing";
import { START_TIMEOUT_MS, STILL_EVERY_MS, VideoView } from "./VideoView";

const desk = (value: Record<string, unknown> = {}) =>
  entity(
    "webcam.camera",
    ["webcam.camera", "media.stream_source"],
    { streaming: false, viewers: 0, audio: true, ...value },
    { name: "Desk" },
  );

/** A peer connection that negotiates at once; its media "arrives" when the test fires
 * `playing` on the <video>. */
class FakePeer {
  static made: FakePeer[] = [];
  iceGatheringState = "complete";
  connectionState = "new";
  localDescription: { sdp: string } | null = null;
  remote: { type: string; sdp: string } | null = null;
  transceivers: [string, unknown][] = [];
  closed = false;
  ontrack: ((e: unknown) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  constructor() {
    FakePeer.made.push(this);
  }
  addTransceiver(kind: string, init: unknown) {
    this.transceivers.push([kind, init]);
  }
  async createOffer() {
    return { type: "offer", sdp: "v=0 offer" };
  }
  async setLocalDescription(d: { sdp: string }) {
    this.localDescription = d;
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remote = d;
  }
  addEventListener() {}
  close() {
    this.closed = true;
  }
}

// The picture's own <img>, not the poster frame shown while it starts.
const PICTURE_IMG = "img:not([data-poster])";

const fetchMock = vi.fn();

beforeEach(() => {
  forgetStreamMethod();
  FakePeer.made = [];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("RTCPeerConnection", FakePeer);
  vi.stubGlobal(
    "MediaStream",
    class {
      addTrack() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

/** The hub's answers to WebRTC offers: an SDP, or a refusal with `refused`. */
function offers(refused?: string) {
  const asked: [string, string, object][] = [];
  const answer = (target: string, op: string, args: object) => {
    asked.push([target, op, args]);
    if (refused !== undefined) throw new Error(refused);
    return { sdp: "v=0 answer" };
  };
  return { asked, answer };
}

test("WebRTC first: one offer through the media connection's operation, then live and muted", async () => {
  const webrtc = offers();
  fakeHost([desk()], { answer: webrtc.answer });
  const { container } = render(<VideoView entity={desk()} />, {
    wrapper: mediaClient(),
  });
  await waitFor(() => expect(webrtc.asked).toHaveLength(1));
  expect(webrtc.asked[0]).toEqual([
    "media",
    "media.webrtc",
    { source: "webcam.camera", offer: "v=0 offer" },
  ]);
  expect(fetchMock).not.toHaveBeenCalled();
  const peer = FakePeer.made[0]!;
  expect(peer.transceivers.map(([k]) => k)).toEqual(["video", "audio"]);
  await waitFor(() =>
    expect(peer.remote).toEqual({ type: "answer", sdp: "v=0 answer" }),
  );
  const video = container.querySelector("video")!;
  expect(video.muted).toBe(true); // browsers block sound that starts by itself
  act(() => void video.dispatchEvent(new Event("playing")));
  await screen.findByText("Live");
  // Sound is the player's: the picture has no button of its own.
  expect(screen.queryByLabelText("Turn the sound on")).toBeNull();
});

test("when WebRTC is refused it falls back to MJPEG, and remembers that", async () => {
  const webrtc = offers("no WebRTC in fake mode");
  fakeHost([desk()], { answer: webrtc.answer });
  const first = render(<VideoView entity={desk()} />, {
    wrapper: mediaClient(),
  });
  // jsdom has no MediaSource, so MSE is skipped.
  const img = await waitFor(() => {
    const i = first.container.querySelector(PICTURE_IMG);
    expect(i).toBeTruthy();
    return i!;
  });
  expect(img.getAttribute("src")).toBe("/c/media/live/webcam.camera/mjpeg?_=0");
  expect(FakePeer.made[0]!.closed).toBe(true);
  fireEvent.load(img);
  await screen.findByText("Live");
  first.unmount();

  webrtc.asked.length = 0;
  const second = render(<VideoView entity={desk()} />, {
    wrapper: mediaClient(),
  });
  await waitFor(() =>
    expect(second.container.querySelector(PICTURE_IMG)).toBeTruthy(),
  );
  expect(webrtc.asked).toEqual([]); // straight to what worked
});

test("a failure says so, and trying again starts over", async () => {
  const webrtc = offers("nope");
  fakeHost([desk()], { answer: webrtc.answer });
  const { container } = render(<VideoView entity={desk()} />, {
    wrapper: mediaClient(),
  });
  const img = await waitFor(() => {
    const i = container.querySelector(PICTURE_IMG);
    expect(i).toBeTruthy();
    return i!;
  });
  fireEvent.error(img);
  await screen.findByText("nope");
  webrtc.asked.length = 0;
  fireEvent.click(screen.getByText("Try again"));
  await waitFor(() => expect(webrtc.asked).toHaveLength(1)); // WebRTC again, the network may have changed
});

test("a picture slow to start shows a photo from the stream, then says so and tries again", async () => {
  vi.useFakeTimers();
  try {
    const webrtc: object[] = [];
    // The hub never answers: the picture stays on "Starting…".
    fakeHost([desk()], {
      answer: (_target, _op, args) => {
        webrtc.push(args);
        return new Promise(() => undefined);
      },
    });
    const { container } = render(<VideoView entity={desk()} />, {
      wrapper: mediaClient(),
    });
    expect(screen.getByText("Starting…")).toBeTruthy();
    const poster = container.querySelector("img[data-poster]")!;
    expect(poster.getAttribute("src")).toMatch(
      /^\/c\/media\/live\/webcam\.camera\/snapshot\.jpg\?_=\d+$/,
    );
    await act(async () => void vi.advanceTimersByTime(START_TIMEOUT_MS));
    expect(screen.queryByText("Starting…")).toBeNull();
    expect(container.querySelector("img[data-poster]")).toBeNull();
    expect(screen.getByText("The picture isn't coming through.")).toBeTruthy();
    const asked = webrtc.length;
    await act(async () => void fireEvent.click(screen.getByText("Try again")));
    expect(screen.getByText("Starting…")).toBeTruthy();
    expect(container.querySelector("img[data-poster]")).toBeTruthy();
    await act(async () => void vi.advanceTimersByTime(0));
    expect(webrtc.length).toBeGreaterThan(asked);
  } finally {
    vi.useRealTimers();
  }
});

test("a picture that started late is on time again at its next start", async () => {
  vi.useFakeTimers();
  const flush = () =>
    act(async () => void (await vi.advanceTimersByTimeAsync(0)));
  const visible = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", {
      value: state,
      configurable: true,
    });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  };
  try {
    fakeHost([desk()], { answer: offers("no WebRTC").answer });
    const { container } = render(<VideoView entity={desk()} />, {
      wrapper: mediaClient(),
    });
    await flush();
    await act(async () => void vi.advanceTimersByTime(START_TIMEOUT_MS));
    expect(screen.getByText("The picture isn't coming through.")).toBeTruthy();
    // The MJPEG picture comes after all: live.
    fireEvent.load(container.querySelector(PICTURE_IMG)!);
    expect(screen.getByText("Live")).toBeTruthy();
    // Off and on again: a new start, with its own clock.
    visible("hidden");
    await flush();
    visible("visible");
    await flush();
    expect(screen.getByText("Starting…")).toBeTruthy();
    expect(screen.queryByText("The picture isn't coming through.")).toBeNull();
  } finally {
    visible("visible");
    vi.useRealTimers();
  }
});

test("a hidden page stops the stream", async () => {
  fakeHost([desk()], { answer: offers().answer });
  render(<VideoView entity={desk()} />, { wrapper: mediaClient() });
  await waitFor(() => expect(FakePeer.made[0]?.remote).toBeTruthy());
  Object.defineProperty(document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(FakePeer.made[0]!.closed).toBe(true));
  Object.defineProperty(document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
});

test("an MSE picture that breaks off says why with the source's error", async () => {
  // The hub's GET body cannot carry a close reason: the media plugin writes it to the source.
  const mse = fakeMse();
  const broken = desk({ error: "exec: EOF" });
  fakeHost([broken]);
  const { container } = render(<VideoView entity={broken} />, {
    wrapper: mediaClient(),
  });
  await waitFor(() => expect(mse.asked).toHaveLength(1));
  act(() => void mse.mediaSource().dispatchEvent(new Event("sourceopen")));
  await waitFor(() =>
    expect(mse.mediaSource().addSourceBuffer).toHaveBeenCalled(),
  );
  act(
    () =>
      void container
        .querySelector("video")!
        .dispatchEvent(new Event("playing")),
  );
  await screen.findByText("Live");

  act(() => mse.breakOff());

  await screen.findByText("exec: EOF");
});

test("snapshots come from the stream's own route", () => {
  expect(snapshotUrl("media", "webcam.camera")).toMatch(
    /^\/c\/media\/live\/webcam\.camera\/snapshot\.jpg\?_=\d+$/,
  );
});

test("the frame takes the picture's shape", async () => {
  fakeHost([desk({ size: "1280x960" })], { answer: offers("no").answer });
  const { container } = render(
    <VideoView entity={desk({ size: "1280x960" })} />,
    { wrapper: mediaClient() },
  );
  const frame = container.querySelector<HTMLElement>("[data-video]")!;
  expect(frame.style.aspectRatio).toBe("1 / 0.75"); // 4:3 from the stream's size
  expect(frame.parentElement!.style.maxWidth).toBe("100vh"); // no taller than three quarters of the screen
  const img = await waitFor(() => {
    const i = container.querySelector(PICTURE_IMG);
    expect(i).toBeTruthy();
    return i!;
  });
  Object.defineProperty(img, "naturalWidth", { value: 1600 });
  Object.defineProperty(img, "naturalHeight", { value: 900 });
  fireEvent.load(img);
  await waitFor(() => expect(frame.style.aspectRatio).toBe("1 / 0.5625")); // then the picture's own
});

test("a still is a photo from the stream, renewed while on screen", () => {
  vi.useFakeTimers();
  try {
    const host = fakeHost([desk()]);
    const { container } = render(<VideoView entity={desk()} still />, {
      wrapper: mediaClient(),
    });
    const img = () => container.querySelector(PICTURE_IMG)!;
    const first = img().getAttribute("src")!;
    expect(first).toMatch(
      /^\/c\/media\/live\/webcam\.camera\/snapshot\.jpg\?_=\d+$/,
    );
    expect(host.calls).toEqual([]); // no stream
    expect(screen.queryByText("Live")).toBeNull();
    act(() => void vi.advanceTimersByTime(STILL_EVERY_MS));
    expect(img().getAttribute("src")).not.toBe(first);
  } finally {
    vi.useRealTimers();
  }
});

test("a still that fails says why, until the next one arrives", () => {
  fakeHost([desk({ error: "no camera at /dev/video0" })]);
  const { container } = render(
    <VideoView entity={desk({ error: "no camera at /dev/video0" })} still />,
    { wrapper: mediaClient() },
  );
  const img = container.querySelector(PICTURE_IMG)!;
  fireEvent.error(img);
  expect(screen.getByText("no camera at /dev/video0")).toBeTruthy();
  fireEvent.click(screen.getByText("Try again"));
  fireEvent.load(container.querySelector(PICTURE_IMG)!);
  expect(screen.queryByText("no camera at /dev/video0")).toBeNull();
});

test("filling a card, the frame takes the parent's height rather than the picture's shape", () => {
  fakeHost([desk()]);
  const { container } = render(<VideoView entity={desk()} still fill />, {
    wrapper: mediaClient(),
  });
  expect(
    container.querySelector<HTMLElement>("[data-video]")!.style.aspectRatio,
  ).toBe("");
});

const tv = (id: string, name: string) =>
  entity(
    id,
    "media.player",
    { state: "off", features: { streams: true } },
    { name },
  );
const phone = mediaClient({ ownPlayer: "screen.phone" });

test("a click plays the camera on this device's player", async () => {
  const host = fakeHost([desk(), tv("screen.phone", "Phone")]);
  render(<VideoView entity={desk()} />, { wrapper: phone });

  fireEvent.click(await screen.findByRole("button", { name: "Watch Desk" }));

  const played = host.calls.filter((c) => c.op !== "media.webrtc"); // the picture's offer waits
  expect(played.map((c) => [c.target, c.op, c.args])).toEqual([
    ["screen.phone", "media.player.play", { item: "webcam.camera" }],
  ]);
  for (const gone of ["Full screen", "Play on…", "Turn the sound on"])
    expect(screen.queryByLabelText(gone)).toBeNull();
});

test("a still plays the camera on this device's player too", () => {
  const host = fakeHost([desk()]);
  render(<VideoView entity={desk()} still />, { wrapper: phone });

  fireEvent.click(screen.getByRole("button", { name: "Watch Desk" }));

  expect(host.calls.map((c) => c.op)).toEqual(["media.player.play"]);
});

test("a client that is no player shows the picture only", async () => {
  const webrtc = offers("no");
  fakeHost([desk()], { answer: webrtc.answer });
  render(<VideoView entity={desk()} />, { wrapper: mediaClient() });
  await waitFor(() => expect(webrtc.asked).toHaveLength(1));

  expect(screen.queryByRole("button", { name: "Watch Desk" })).toBeNull();
});
