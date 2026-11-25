// Test doubles of the browser for a live picture that comes over MSE: no WebRTC, a
// MediaSource, and the media connection's `mse` route as `fetch`.
import { vi } from "vitest";

export const MSE_TYPE = 'video/mp4; codecs="avc1.640029"';

export class FakeMediaSource extends EventTarget {
  static isTypeSupported = (type: string) => type.includes("avc1.640029");
  addSourceBuffer = vi.fn(() =>
    Object.assign(new EventTarget(), {
      updating: false,
      mode: "",
      buffered: { length: 0 },
      appendBuffer: vi.fn(),
    }),
  );
}

/** The route answers `refusal` (a status and the hub's reason) or a body the test writes. */
export function fakeMse(refusal?: { status: number; detail: string }) {
  const asked: string[] = [];
  const reads: { aborted: boolean }[] = [];
  let body!: ReadableStreamDefaultController<Uint8Array>;
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubGlobal("MediaSource", FakeMediaSource);
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      asked.push(url);
      const read = { aborted: false };
      reads.push(read);
      init.signal?.addEventListener("abort", () => (read.aborted = true));
      if (refusal) {
        const reason = JSON.stringify({ detail: refusal.detail });
        return Promise.resolve(
          new Response(reason, {
            status: refusal.status,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      const stream = new ReadableStream<Uint8Array>({
        start: (controller) => void (body = controller),
      });
      return Promise.resolve(
        new Response(stream, { headers: { "content-type": MSE_TYPE } }),
      );
    }),
  );
  URL.createObjectURL = vi.fn(() => "blob:mse");
  URL.revokeObjectURL = vi.fn();
  return {
    /** The URLs fetched. */
    asked,
    /** Each request, and whether the player aborted it. */
    reads,
    /** The MediaSource the player made. */
    mediaSource: () =>
      vi.mocked(URL.createObjectURL).mock
        .calls[0]![0] as unknown as FakeMediaSource,
    send: (bytes: Uint8Array) => body.enqueue(bytes),
    /** The body breaks off, as when the hub's go2rtc fails mid-stream. */
    breakOff: () => body.error(new TypeError("network error")),
  };
}
