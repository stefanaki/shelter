import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { playLive, type LiveVideo } from "./live";
import { fakeMse, LIVE } from "./testing";

let mse: ReturnType<typeof fakeMse>;
let video: LiveVideo;
let lost: string[];

beforeEach(() => {
  mse = fakeMse(vi.stubGlobal);
  video = { src: "", currentTime: 0, paused: false };
  lost = [];
});

afterEach(() => vi.unstubAllGlobals());

/** Both ends open and the hub picked H.264: the source buffer that takes segments. */
function started() {
  const live = playLive(LIVE.url, video, (e) => lost.push(e));
  mse.source().open();
  mse.socket().open();
  mse.socket().receive(JSON.stringify({ type: "mse", value: 'video/mp4; codecs="avc1.640029"' }));
  return { live, buffer: mse.source().buffers[0]! };
}

test("it opens the hub's mse socket and offers the codecs it can play", () => {
  playLive(LIVE.url, video, (e) => lost.push(e));
  expect(mse.socket().url).toBe(`ws://${location.host}/api/video/webcam.desk/mse`);
  expect(video.src).toBe("blob:live/1");
  mse.socket().open();
  expect(mse.socket().sent).toEqual([]); // not before the media source opens too
  mse.source().open();
  expect(mse.socket().sent.map((m) => JSON.parse(m) as unknown)).toEqual([{ type: "mse", value: "avc1.640029,mp4a.40.2" }]);
});

test("segments are appended one at a time, in order", () => {
  const { buffer } = started();
  const [a, b] = [new ArrayBuffer(1), new ArrayBuffer(2)];
  mse.socket().receive(a);
  mse.socket().receive(b);
  expect(buffer.appended).toEqual([a]);
  buffer.done([[0, 1]]);
  expect(buffer.appended).toEqual([a, b]);
  expect(buffer.mode).toBe("segments");
});

test("it keeps to the live edge and drops what lies far behind", () => {
  const { buffer } = started();
  mse.socket().receive(new ArrayBuffer(1));
  video.currentTime = 25;
  buffer.done([[0, 30]]);
  expect(video.currentTime).toBeCloseTo(29.7); // 5 s late: jump ahead
  expect(buffer.removed).toEqual([[0, video.currentTime - 10]]);
});

test("paused, the picture stays where it is", () => {
  const { buffer } = started();
  mse.socket().receive(new ArrayBuffer(1));
  video.paused = true;
  video.currentTime = 5;
  buffer.done([[0, 8]]);
  expect(video.currentTime).toBe(5);
});

test("a refusal from the hub is lost with its reason, once", () => {
  playLive(LIVE.url, video, (e) => lost.push(e));
  mse.socket().drop(4404, "no video 'webcam.desk'");
  mse.socket().drop(1006);
  expect(lost).toEqual(["no video 'webcam.desk'"]);
  expect(mse.socket().closed).toBe(true);
});

test("an error from the engine is lost with its words; a frame that isn't JSON is ignored", () => {
  playLive(LIVE.url, video, (e) => lost.push(e));
  mse.socket().receive("not json");
  expect(lost).toEqual([]);
  mse.socket().receive(JSON.stringify({ type: "error", value: "streams: no camera at /dev/video9" }));
  expect(lost).toEqual(["streams: no camera at /dev/video9"]);
  expect(mse.socket().closed).toBe(true);
});

test("a codec this TV can't play is lost", () => {
  playLive(LIVE.url, video, (e) => lost.push(e));
  mse.source().open();
  mse.socket().open();
  mse.socket().receive(JSON.stringify({ type: "mse", value: 'video/mp4; codecs="hvc1.1.6.L153.B0"' }));
  expect(lost).toEqual(['this TV can\'t play video/mp4; codecs="hvc1.1.6.L153.B0"']);
});

test("stopping closes the socket, and its close is not a loss", () => {
  const { live } = started();
  live.stop();
  mse.socket().drop(1000);
  expect(mse.socket().closed).toBe(true);
  expect(lost).toEqual([]);
});

test("without MSE it is lost at once", () => {
  vi.stubGlobal("MediaSource", undefined);
  playLive(LIVE.url, video, (e) => lost.push(e));
  expect(lost).toEqual(["this TV can't play a live picture (no MSE)"]);
  expect(mse.sockets()).toEqual([]);
});
