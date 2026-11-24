import { entity } from "@shelter/sdk/testing";
import { act, render, waitFor } from "@testing-library/react";
import { createRef, StrictMode } from "react";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";
import { HLS_MIME } from "../file";
import { forgetStreamMethod, liveStream, type FileStream, type PlayerStream } from "../stream";
import { mediaClient } from "../testing";
import { StreamPlayer, type Playback, type StreamPlayerHandle } from "./StreamPlayer";

/** hls.js as far as the file engine uses it. */
const hls = vi.hoisted(() => {
  class FakeHls {
    static made: FakeHls[] = [];
    static supported = true;
    static isSupported = () => FakeHls.supported;
    static Events = { ERROR: "hlsError" };
    source: string | null = null;
    media: HTMLMediaElement | null = null;
    destroyed = false;
    handlers: Record<string, (event: string, data: { fatal: boolean; details: string }) => void> = {};
    constructor(readonly config: { startPosition: number }) {
      FakeHls.made.push(this);
    }
    loadSource(url: string) {
      this.source = url;
    }
    attachMedia(media: HTMLMediaElement) {
      this.media = media;
    }
    on(event: string, handler: (event: string, data: { fatal: boolean; details: string }) => void) {
      this.handlers[event] = handler;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { FakeHls };
});
vi.mock("hls.js", () => ({ default: hls.FakeHls }));

const film = (over: Partial<FileStream> = {}): FileStream => ({
  kind: "url",
  url: "/c/media/stream/jellyfin.library/Videos/f1/stream?static=true",
  mime: "video/mp4",
  start: 600,
  duration: 5400,
  audio_tracks: [{ id: "1", label: "English" }],
  audio_track: "1",
  subtitles: [
    { id: "2", label: "French", url: "/c/media/stream/jellyfin.library/Videos/f1/Subtitles/2/0/PlayerStream.vtt" },
    { id: "3", label: "Burned", url: null },
  ],
  subtitle: "2",
  ...over,
});

// jsdom's <track> has no TextTrack: give each one a mode, as a browser does.
const textTracks = new WeakMap<HTMLTrackElement, { mode: TextTrackMode }>();
Object.defineProperty(HTMLTrackElement.prototype, "track", {
  configurable: true,
  get(this: HTMLTrackElement) {
    let found = textTracks.get(this);
    if (!found) textTracks.set(this, (found = { mode: "disabled" }));
    return found;
  },
});

let play: MockInstance<() => Promise<void>>;
let canPlay: MockInstance<(type: string) => CanPlayTypeResult>;

beforeEach(() => {
  // jsdom has no media playback.
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  canPlay = vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
  hls.FakeHls.made = [];
  hls.FakeHls.supported = true;
  forgetStreamMethod();
});

afterEach(() => vi.restoreAllMocks());

function mount(stream: PlayerStream) {
  const seen: Playback[] = [];
  const handle = createRef<StreamPlayerHandle>();
  const view = render(<StreamPlayer ref={handle} stream={stream} onPlayback={(p) => seen.push(p)} />, { wrapper: mediaClient() });
  const video = view.container.querySelector("video") as HTMLVideoElement;
  return { ...view, video, handle, seen, last: () => seen[seen.length - 1]! };
}

function fire(video: HTMLVideoElement, name: string) {
  act(() => void video.dispatchEvent(new Event(name)));
}

test("a file plays from the hub, at its start, with its subtitle shown", async () => {
  const { video, last } = mount(film());

  await waitFor(() => expect(play).toHaveBeenCalled());
  expect(video.getAttribute("src")).toBe(film().url);
  const tracks = video.querySelectorAll("track");
  expect([...tracks].map((t) => t.dataset.id)).toEqual(["2"]); // a burned-in one has no track
  fire(video, "loadedmetadata");
  expect(video.currentTime).toBe(600);
  expect(tracks[0]!.track.mode).toBe("showing");
  fire(video, "playing");
  expect(last()).toMatchObject({ state: "playing", blocked: false, method: null });
  fire(video, "pause");
  expect(last().state).toBe("paused");
});

test("under StrictMode the second run's load stays: the first one's is undone at once", async () => {
  const { container } = render(
    <StrictMode>
      <StreamPlayer stream={film()} />
    </StrictMode>,
  );

  await waitFor(() => expect(play).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0)); // every late promise has run
  expect(container.querySelector("video")!.getAttribute("src")).toBe(film().url);
});

test("a stream replaced before hls.js loads leaves the new one alone", async () => {
  const hlsFilm = film({ mime: HLS_MIME, url: "/c/media/stream/x/videos/f1/master.m3u8" });
  const { rerender, container } = render(<StreamPlayer stream={hlsFilm} />);
  rerender(<StreamPlayer stream={film()} />);

  await waitFor(() => expect(play).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  expect(hls.FakeHls.made).toEqual([]);
  expect(container.querySelector("video")!.getAttribute("src")).toBe(film().url);
});

test("an HLS transcode plays natively where the browser can", async () => {
  canPlay.mockImplementation((type) => (type === HLS_MIME ? "maybe" : ""));
  const stream = film({ mime: HLS_MIME, url: "/c/media/stream/x/videos/f1/master.m3u8?a=1" });

  const { video } = mount(stream);

  await waitFor(() => expect(play).toHaveBeenCalled());
  expect(video.getAttribute("src")).toBe(stream.url);
  expect(hls.FakeHls.made).toEqual([]);
});

test("elsewhere an HLS transcode plays through hls.js, from its start", async () => {
  const stream = film({ mime: HLS_MIME, url: "/c/media/stream/x/videos/f1/master.m3u8?a=1" });

  const { video, unmount } = mount(stream);

  await waitFor(() => expect(hls.FakeHls.made).toHaveLength(1));
  const player = hls.FakeHls.made[0]!;
  expect(player.source).toBe(stream.url);
  expect(player.media).toBe(video);
  expect(player.config.startPosition).toBe(600);
  unmount();
  expect(player.destroyed).toBe(true);
});

test("a fatal hls.js error fails the playback", async () => {
  const { last } = mount(film({ mime: HLS_MIME }));
  await waitFor(() => expect(hls.FakeHls.made).toHaveLength(1));

  act(() => hls.FakeHls.made[0]!.handlers.hlsError!("hlsError", { fatal: true, details: "manifestLoadError" }));

  expect(last()).toMatchObject({ state: "failed", error: "manifestLoadError" });
});

test("a browser without HLS or MSE says so", async () => {
  hls.FakeHls.supported = false;

  const { last } = mount(film({ mime: HLS_MIME }));

  await waitFor(() => expect(last().state).toBe("failed"));
  expect(last().error).toBe("This browser can't play this video.");
});

test("a start the browser blocks for want of a tap waits, paused, for play()", async () => {
  play.mockRejectedValueOnce(new DOMException("needs a tap", "NotAllowedError"));
  const { video, handle, last } = mount(film());

  await waitFor(() => expect(last()).toMatchObject({ state: "paused", blocked: true }));

  handle.current!.play();
  fire(video, "playing");
  expect(last()).toMatchObject({ state: "playing", blocked: false });
});

test("the handle seeks a file and reports where it is", async () => {
  const { video, handle, last } = mount(film());
  await waitFor(() => expect(play).toHaveBeenCalled());

  handle.current!.seek(1200);
  fire(video, "seeked");

  expect(video.currentTime).toBe(1200);
  expect(last().position).toBe(1200);
  expect(last().duration).toBe(5400);
});

test("a camera plays through the live engine and says how it comes", async () => {
  // No WebRTC and no MSE here: the picture comes as MJPEG.
  vi.stubGlobal("RTCPeerConnection", undefined);
  const desk = entity("webcam.camera", "media.stream_source", { streaming: false }, { name: "Desk" });

  const { container, seen } = mount(liveStream(desk));

  const img = await waitFor(() => {
    const found = container.querySelector("img");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(img.getAttribute("src")).toMatch(/^\/c\/media\/live\/webcam\.camera\/mjpeg/);
  act(() => void img.dispatchEvent(new Event("load")));
  await waitFor(() => expect(seen.at(-1)).toMatchObject({ state: "playing", method: "mjpeg", position: null }));
  vi.unstubAllGlobals();
});

/** The hub's `mse` socket. */
class FakeSocket extends EventTarget {
  static made: FakeSocket[] = [];
  sent: string[] = [];
  binaryType = "blob";
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    super();
    FakeSocket.made.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.dispatchEvent(new Event("close"));
    this.onclose?.();
  }
}

class FakeMediaSource extends EventTarget {
  static isTypeSupported = (type: string) => type.includes("avc1.640029");
  addSourceBuffer = vi.fn(() => Object.assign(new EventTarget(), { updating: false, buffered: { length: 0 }, appendBuffer: vi.fn() }));
}

function withMse() {
  FakeSocket.made = [];
  vi.stubGlobal("RTCPeerConnection", undefined); // no WebRTC: MSE is next
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("MediaSource", FakeMediaSource);
  URL.createObjectURL = vi.fn(() => "blob:mse");
  URL.revokeObjectURL = vi.fn();
}

const deskCamera = () => liveStream(entity("webcam.camera", "media.stream_source", { streaming: false }, { name: "Desk" }));

test("without WebRTC a camera comes over the hub's MSE socket", async () => {
  withMse();
  const { seen } = mount(deskCamera());

  await waitFor(() => expect(FakeSocket.made).toHaveLength(1));
  const socket = FakeSocket.made[0]!;
  expect(socket.url).toMatch(/\/c\/media\/live\/webcam\.camera\/mse$/);
  const source = await waitFor(() => {
    const found = document.querySelector("video");
    expect(found?.getAttribute("src")).toBe("blob:mse");
    return found!;
  });
  // The media source opens and the socket too: the client names what it can play.
  const ms = vi.mocked(URL.createObjectURL).mock.calls[0]![0] as unknown as FakeMediaSource;
  act(() => {
    ms.dispatchEvent(new Event("sourceopen"));
    socket.dispatchEvent(new Event("open"));
  });
  await waitFor(() => expect(socket.sent).toEqual([JSON.stringify({ type: "mse", value: "avc1.640029" })]));
  fire(source, "playing");

  await waitFor(() => expect(seen.at(-1)).toMatchObject({ state: "playing", method: "mse" }));
  vi.unstubAllGlobals();
});

test("an MSE socket the hub refuses falls back to MJPEG", async () => {
  withMse();
  const { container, seen } = mount(deskCamera());
  await waitFor(() => expect(FakeSocket.made).toHaveLength(1));

  act(() => FakeSocket.made[0]!.close());

  const img = await waitFor(() => {
    const found = container.querySelector("img");
    expect(found).not.toBeNull();
    return found!;
  });
  act(() => void img.dispatchEvent(new Event("load")));
  await waitFor(() => expect(seen.at(-1)).toMatchObject({ state: "playing", method: "mjpeg" }));
  vi.unstubAllGlobals();
});
