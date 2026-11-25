// Watching a live picture over WebRTC (architecture §7.2): receive-only video and sound.
// Non-trickle: the offer goes to the hub once ICE gathering is done, so it's one call of the
// media connection's `media.webrtc`; the hub hands it to go2rtc and returns the answer. The
// media then flows straight from go2rtc's WebRTC port, encrypted.
import { operations } from "@shelter/sdk";

const GATHER_MS = 2000; // on a LAN or tailnet, host candidates are there at once

// The media plugin's operation. The plugin has no UI package, so typegen writes no map of it;
// plugins/media/tests/test_live.py pins its shape to this one until slice 34c.
interface LiveOperations {
  "media.webrtc": { args: { source: string; offer: string }; result: { sdp: string } };
}
const live = operations<LiveOperations>();

/** Plays stream source `source` of the media connection `connection` in `video`. Resolves
 * once the picture plays, with a function that stops it; rejects if it can't. `onLost` is
 * called if the connection drops later. */
export async function playWebRtc(
  connection: string,
  source: string,
  video: HTMLVideoElement,
  signal: AbortSignal,
  onLost: () => void,
): Promise<() => void> {
  if (typeof RTCPeerConnection === "undefined") throw new Error("no WebRTC here");
  const pc = new RTCPeerConnection();
  const stream = new MediaStream();
  let stopped = false;
  const stop = () => {
    stopped = true;
    pc.close();
    if (video.srcObject === stream) video.srcObject = null;
  };
  try {
    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });
    pc.ontrack = (e) => stream.addTrack(e.track);
    pc.onconnectionstatechange = () => {
      if (!stopped && (pc.connectionState === "failed" || pc.connectionState === "closed")) onLost();
    };
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc, signal);
    const offer = pc.localDescription?.sdp ?? "";
    const answer = await untilAborted(live.query(connection, "media.webrtc", { source, offer }), signal);
    await pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
    video.srcObject = stream;
    await playing(video, signal);
    return stop;
  } catch (err) {
    stop();
    throw err;
  }
}

function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException("aborted", "AbortError"));
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort);
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function gathered(pc: RTCPeerConnection, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (pc.iceGatheringState === "complete") return resolve();
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, GATHER_MS);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") done();
    });
    signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
}

/** Resolves when `video` shows moving pictures. */
export function playing(video: HTMLVideoElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = () => {
      video.removeEventListener("playing", ok);
      resolve();
    };
    video.addEventListener("playing", ok);
    signal.addEventListener("abort", () => {
      video.removeEventListener("playing", ok);
      reject(new DOMException("aborted", "AbortError"));
    });
    try {
      // Muted, so browsers let it start by itself.
      const started = video.play() as Promise<void> | undefined;
      started?.catch(() => undefined);
    } catch {
      // jsdom and old engines: the `playing` event still decides.
    }
  });
}
