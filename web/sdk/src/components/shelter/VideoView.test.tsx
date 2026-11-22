import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forgetStreamMethod, snapshotUrl } from "../../media/stream";
import { entity, fakeHost } from "../../testing";
import { STILL_EVERY_MS, VideoView } from "./VideoView";

const desk = (value: Record<string, unknown> = {}) =>
  entity("webcam.camera", "video", { streaming: false, viewers: 0, audio: true, ...value }, { name: "Desk" });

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

const fetchMock = vi.fn();

beforeEach(() => {
  forgetStreamMethod();
  FakePeer.made = [];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("RTCPeerConnection", FakePeer);
  vi.stubGlobal("MediaStream", class { addTrack() {} });
});

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

test("WebRTC first: one offer through the hub, then live and muted", async () => {
  fetchMock.mockImplementation(() => answer({ sdp: "v=0 answer" }));
  fakeHost([desk()]);
  const { container } = render(<VideoView entity={desk()} />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("/api/video/webcam.camera/webrtc");
  expect(JSON.parse(String(init.body))).toEqual({ sdp: "v=0 offer" });
  const peer = FakePeer.made[0]!;
  expect(peer.transceivers.map(([k]) => k)).toEqual(["video", "audio"]);
  await waitFor(() => expect(peer.remote).toEqual({ type: "answer", sdp: "v=0 answer" }));
  const video = container.querySelector("video")!;
  expect(video.muted).toBe(true); // browsers block sound that starts by itself
  act(() => void video.dispatchEvent(new Event("playing")));
  await screen.findByText("Live");
  fireEvent.click(screen.getByLabelText("Turn the sound on"));
  expect(video.muted).toBe(false);
});

test("when WebRTC is refused it falls back to MJPEG, and remembers that", async () => {
  fetchMock.mockImplementation(() => answer({ error: { code: "x", message: "no WebRTC in fake mode" } }, 503));
  fakeHost([desk()]);
  const first = render(<VideoView entity={desk()} />);
  // jsdom has no MediaSource, so MSE is skipped.
  const img = await waitFor(() => {
    const i = first.container.querySelector("img");
    expect(i).toBeTruthy();
    return i!;
  });
  expect(img.getAttribute("src")).toBe("/api/video/webcam.camera/mjpeg?_=0");
  expect(FakePeer.made[0]!.closed).toBe(true);
  fireEvent.load(img);
  await screen.findByText("Live");
  first.unmount();

  fetchMock.mockClear();
  const second = render(<VideoView entity={desk()} />);
  await waitFor(() => expect(second.container.querySelector("img")).toBeTruthy());
  expect(fetchMock).not.toHaveBeenCalled(); // straight to what worked
});

test("a failure says so, and trying again starts over", async () => {
  fetchMock.mockImplementation(() => answer({ error: { code: "x", message: "nope" } }, 503));
  fakeHost([desk()]);
  const { container } = render(<VideoView entity={desk()} />);
  const img = await waitFor(() => {
    const i = container.querySelector("img");
    expect(i).toBeTruthy();
    return i!;
  });
  fireEvent.error(img);
  await screen.findByText("nope");
  fetchMock.mockClear();
  fireEvent.click(screen.getByText("Try again"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled()); // WebRTC again, the network may have changed
});

test("a hidden page stops the stream", async () => {
  fetchMock.mockImplementation(() => answer({ sdp: "v=0 answer" }));
  fakeHost([desk()]);
  render(<VideoView entity={desk()} />);
  await waitFor(() => expect(FakePeer.made[0]?.remote).toBeTruthy());
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(FakePeer.made[0]!.closed).toBe(true));
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

test("snapshots come from the stream's own route", () => {
  expect(snapshotUrl("webcam.camera")).toMatch(/^\/api\/video\/webcam\.camera\/snapshot\.jpg\?_=\d+$/);
});

test("the frame takes the picture's shape", async () => {
  fetchMock.mockImplementation(() => answer({ error: { code: "x", message: "no" } }, 503));
  fakeHost([desk({ size: "1280x960" })]);
  const { container } = render(<VideoView entity={desk({ size: "1280x960" })} />);
  const frame = container.querySelector<HTMLElement>("[data-video]")!;
  expect(frame.style.aspectRatio).toBe("1 / 0.75"); // 4:3 from the stream's size
  expect(frame.parentElement!.style.maxWidth).toBe("100vh"); // no taller than three quarters of the screen
  const img = await waitFor(() => {
    const i = container.querySelector("img");
    expect(i).toBeTruthy();
    return i!;
  });
  Object.defineProperty(img, "naturalWidth", { value: 1600 });
  Object.defineProperty(img, "naturalHeight", { value: 900 });
  fireEvent.load(img);
  await waitFor(() => expect(frame.style.aspectRatio).toBe("1 / 0.5625")); // then the picture's own
});

test("full screen: the browser's own, and leaving it", async () => {
  fetchMock.mockImplementation(() => answer({ sdp: "v=0 answer" }));
  fakeHost([desk()]);
  const { container } = render(<VideoView entity={desk()} />);
  const frame = container.querySelector<HTMLElement>("[data-video]")!;
  const request = vi.fn(() => Promise.resolve());
  frame.requestFullscreen = request;
  const video = await waitFor(() => {
    const v = container.querySelector("video");
    expect(v).toBeTruthy();
    return v!;
  });
  await waitFor(() => expect(FakePeer.made.at(-1)?.remote).toBeTruthy());
  act(() => void video.dispatchEvent(new Event("playing")));
  fireEvent.click(await screen.findByLabelText("Full screen"));
  expect(request).toHaveBeenCalled();
  await waitFor(() => expect(frame.dataset.full).toBe("true"));
  expect(frame.style.aspectRatio).toBe(""); // fills the screen, not a 16:9 box
  act(() => void document.dispatchEvent(new Event("fullscreenchange"))); // Esc, or a gesture
  await waitFor(() => expect(frame.dataset.full).toBeUndefined());
});

test("full screen without the browser's: a copy over the app, and leaving it", async () => {
  fetchMock.mockImplementation(() => answer({ sdp: "v=0 answer" }));
  fakeHost([desk()]);
  const { container } = render(<VideoView entity={desk()} />);
  const frame = container.querySelector<HTMLElement>("[data-video]")!;
  Object.defineProperty(frame, "requestFullscreen", { value: undefined });
  const video = await waitFor(() => {
    const v = container.querySelector("video");
    expect(v).toBeTruthy();
    return v!;
  });
  await waitFor(() => expect(FakePeer.made.at(-1)?.remote).toBeTruthy());
  act(() => void video.dispatchEvent(new Event("playing")));
  fireEvent.click(await screen.findByLabelText("Full screen"));

  // A copy on the body, outside any dialog; the one in place stops its stream.
  const over = await waitFor(() => {
    const f = document.body.querySelector<HTMLElement>(':scope > [data-video="live"][data-full]');
    expect(f).toBeTruthy();
    return f!;
  });
  await waitFor(() => expect(FakePeer.made[0]!.closed).toBe(true));
  expect(container.querySelector("video")).toBeNull();
  const copy = await waitFor(() => {
    const v = over.querySelector("video");
    expect(v).toBeTruthy();
    return v!;
  });
  await waitFor(() => expect(FakePeer.made.length).toBeGreaterThan(1));
  await waitFor(() => expect(FakePeer.made.at(-1)?.remote).toBeTruthy());
  act(() => void copy.dispatchEvent(new Event("playing")));

  fireEvent.click(await screen.findByLabelText("Leave full screen"));
  expect(document.body.querySelector("[data-full]")).toBeNull();
  await waitFor(() => expect(container.querySelector("video")).toBeTruthy()); // playing in place again
});

test("a still is a photo from the stream, renewed while on screen", () => {
  vi.useFakeTimers();
  try {
    fakeHost([desk()]);
    const { container } = render(<VideoView entity={desk()} still />);
    const img = () => container.querySelector("img")!;
    const first = img().getAttribute("src")!;
    expect(first).toMatch(/^\/api\/video\/webcam\.camera\/snapshot\.jpg\?_=\d+$/);
    expect(fetchMock).not.toHaveBeenCalled(); // no stream
    expect(screen.queryByText("Live")).toBeNull();
    act(() => void vi.advanceTimersByTime(STILL_EVERY_MS));
    expect(img().getAttribute("src")).not.toBe(first);
  } finally {
    vi.useRealTimers();
  }
});

test("a still that fails says why, until the next one arrives", () => {
  fakeHost([desk({ error: "no camera at /dev/video0" })]);
  const { container } = render(<VideoView entity={desk({ error: "no camera at /dev/video0" })} still />);
  const img = container.querySelector("img")!;
  fireEvent.error(img);
  expect(screen.getByText("no camera at /dev/video0")).toBeTruthy();
  fireEvent.click(screen.getByText("Try again"));
  fireEvent.load(container.querySelector("img")!);
  expect(screen.queryByText("no camera at /dev/video0")).toBeNull();
});

test("filling a card, the frame takes the parent's height rather than the picture's shape", () => {
  fakeHost([desk()]);
  const { container } = render(<VideoView entity={desk()} still fill />);
  expect(container.querySelector<HTMLElement>("[data-video]")!.style.aspectRatio).toBe("");
});

const tv = (id: string, name: string) => entity(id, "media_player", { state: "off" }, { name, capabilities: ["play", "stream"] });

test("Play on… shows only while the home has a screen", async () => {
  fetchMock.mockImplementation(() => answer({ error: { code: "x", message: "no" } }, 503));
  const speakers = entity("spotify.pc", "media_player", { state: "idle" }, { capabilities: ["play"] });
  const host = fakeHost([desk(), speakers]);
  render(<VideoView entity={desk()} />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(screen.queryByLabelText("Play on…")).toBeNull();

  const living = tv("screen.tv", "Living room");
  act(() => host.store.setState((s) => ({ entities: { ...s.entities, [living.id]: living }, order: [...s.order, living.id] })));
  await screen.findByLabelText("Play on…");

  const gone = { ...living, state: { value: {}, status: "offline" as const, at: 0 } };
  act(() => host.store.setState((s) => ({ entities: { ...s.entities, [gone.id]: gone } })));
  await waitFor(() => expect(screen.queryByLabelText("Play on…")).toBeNull());
});

test("Play on… shows the camera on the screen picked", async () => {
  fetchMock.mockImplementation(() => answer({ error: { code: "x", message: "no" } }, 503));
  const host = fakeHost([desk(), tv("screen.tv", "Living room"), tv("screen.room", "Bedroom")]);
  render(<VideoView entity={desk()} />);

  fireEvent.click(await screen.findByLabelText("Play on…"));
  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Living room", "Bedroom"]);
  fireEvent.click(screen.getByRole("radio", { name: "Bedroom" }));
  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  expect(host.calls.map((c) => [c.action, c.args])).toEqual([["screen.watch", { player: "screen.room", video: "webcam.camera" }]]);
  await waitFor(() => expect(screen.queryByRole("radio")).toBeNull());
});

test("Play on… leaves this device out: the picture already plays here", async () => {
  fetchMock.mockImplementation(() => answer({ error: { code: "x", message: "no" } }, 503));
  const phone = tv("screen.phone", "Phone");
  const host = fakeHost([desk(), phone], { ownPlayer: phone.id });
  render(<VideoView entity={desk()} />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(screen.queryByLabelText("Play on…")).toBeNull();

  const living = tv("screen.tv", "Living room");
  act(() => host.store.setState((s) => ({ entities: { ...s.entities, [living.id]: living }, order: [...s.order, living.id] })));
  fireEvent.click(await screen.findByLabelText("Play on…"));

  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Living room"]);
});
