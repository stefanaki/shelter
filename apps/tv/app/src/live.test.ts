import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { playLive, type LiveVideo } from "./live";
import { fakeMse, settle } from "./testing";

let mse: ReturnType<typeof fakeMse>;
let video: LiveVideo;
let lost: (string | null)[];

beforeEach(() => {
  mse = fakeMse(vi.stubGlobal);
  video = { src: "", currentTime: 0, paused: false };
  lost = [];
});

afterEach(() => vi.unstubAllGlobals());

const watch = () =>
  playLive("media", "webcam.desk", video, (e) => lost.push(e));

/** The route answered and the media source opened: the source buffer that takes segments. */
async function started() {
  const live = watch();
  await settle();
  return { live, buffer: mse.source().buffers[0]! };
}

test("it asks the media connection's mse route for the codecs it can play", async () => {
  watch();
  expect(video.src).toBe("blob:live/1");
  await settle();
  expect(mse.request().url).toBe(
    "/c/media/live/webcam.desk/mse?codecs=avc1.640029%2Cmp4a.40.2",
  );
});

test("the source buffer takes the body's content-type, and its chunks one at a time, in order", async () => {
  const { buffer } = await started();
  expect(buffer.mode).toBe("segments");
  mse.send(new Uint8Array([1]));
  mse.send(new Uint8Array([2, 3]));
  await settle();
  expect(buffer.appended).toEqual([new Uint8Array([1])]);
  buffer.done([[0, 1]]);
  expect(buffer.appended).toEqual([
    new Uint8Array([1]),
    new Uint8Array([2, 3]),
  ]);
});

test("it keeps to the live edge and drops what lies far behind", async () => {
  const { buffer } = await started();
  mse.send(new Uint8Array([1]));
  await settle();
  video.currentTime = 25;
  buffer.done([[0, 30]]);
  expect(video.currentTime).toBeCloseTo(29.7); // 5 s late: jump ahead
  expect(buffer.removed).toEqual([[0, video.currentTime - 10]]);
});

test("paused, the picture stays where it is", async () => {
  const { buffer } = await started();
  mse.send(new Uint8Array([1]));
  await settle();
  video.paused = true;
  video.currentTime = 5;
  buffer.done([[0, 8]]);
  expect(video.currentTime).toBe(5);
});

test("a refusal is lost with the hub's reason, once", async () => {
  mse.answer({ status: 404, detail: "no stream source 'webcam.desk'" });
  watch();
  await settle();
  expect(lost).toEqual(["no stream source 'webcam.desk'"]);
});

test("a body that breaks off is lost with no reason, since it gives none", async () => {
  await started();
  mse.breakOff();
  await settle();
  expect(lost).toEqual([null]);
});

test("a body that ends is lost with no reason too", async () => {
  await started();
  mse.request().body!.close();
  await settle();
  expect(lost).toEqual([null]);
});

test("sound with no picture plays as a picture does", async () => {
  mse.answer({ type: 'video/mp4; codecs="mp4a.40.2"' });
  const { buffer } = await started();
  mse.send(new Uint8Array([1]));
  await settle();
  expect(buffer.appended).toEqual([new Uint8Array([1])]);
  expect(lost).toEqual([]);
});

test("a type this TV can't play is lost", async () => {
  mse.answer({ type: 'video/mp4; codecs="hvc1.1.6.L153.B0"' });
  watch();
  await settle();
  expect(lost).toEqual([
    'this TV can\'t play video/mp4; codecs="hvc1.1.6.L153.B0"',
  ]);
  expect(mse.request().aborted).toBe(true);
});

test("stopping aborts the request, and its end is not a loss", async () => {
  const { live } = await started();
  live.stop();
  await settle();
  expect(mse.request().aborted).toBe(true);
  expect(lost).toEqual([]);
});

test("without MSE it is lost at once", () => {
  vi.stubGlobal("MediaSource", undefined);
  watch();
  expect(lost).toEqual(["this TV can't play a live picture (no MSE)"]);
  expect(mse.requests).toEqual([]);
});
