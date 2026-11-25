// The player's ties to the hub and to the device: its reports on the `screen` channel, the
// bars that hide, the keys, and the lock screen's controls (Media Session).
import { imageUrl, useMediaConnection, type Playback } from "@shelter/media";
import { useEffect, useRef, useState } from "react";
import { screenClient } from "../core/hub";
import type { Playing } from "./screen";

const SKIP_S = 10;
const BAR_MS = 3000;

/** Turns the video's playback into the screen channel's answers and reports. */
export function useReports() {
  const started = useRef(false);
  const last = useRef<Playback["state"]>("idle");
  return (p: Playback) => {
    const was = last.current;
    last.current = p.state;
    if (!started.current && (p.state === "playing" || p.blocked)) {
      started.current = true;
      screenClient.started(); // answers the play: playing, or paused for a tap
      return;
    }
    if (p.state === was) return;
    if (p.state === "buffering") screenClient.buffering();
    else if (p.state === "playing" || p.state === "paused")
      screenClient.report();
    else if (p.state === "ended") screenClient.ended();
    else if (p.state === "failed")
      screenClient.failed(p.error ?? "the video can't play");
  };
}

/** The bars show while the pointer moves, and stay while nothing plays. */
export function useBar(playing: boolean) {
  const [moved, setMoved] = useState(0);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
    if (!playing) return;
    const timer = setTimeout(() => setHidden(true), BAR_MS);
    return () => clearTimeout(timer);
  }, [playing, moved]);
  return { shown: !hidden, show: () => setMoved((n) => n + 1) };
}

export function useKeys({
  toggle,
  skip,
  close,
}: {
  toggle(): void;
  skip(by: number): void;
  close(): void;
}) {
  const latest = useRef({ toggle, skip, close });
  latest.current = { toggle, skip, close };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A field, an open menu or popover ("Play on…") and the seek slider keep their own keys.
      const own =
        "input, textarea, select, [role=menu], [role=slider], [role=dialog]:not([data-web-player])";
      if (e.target instanceof Element && e.target.closest(own)) return;
      const keys = latest.current;
      if (e.key === " ") keys.toggle();
      else if (e.key === "ArrowLeft") keys.skip(-SKIP_S);
      else if (e.key === "ArrowRight") keys.skip(SKIP_S);
      else if (e.key === "Escape" && !document.fullscreenElement) keys.close();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

interface SessionActions {
  play(): void;
  pause(): void;
  toggle(): void;
  skip(by: number): void;
  close(): void;
}

/** The lock screen's and the headset's controls, and what plays, for the system. */
export function useMediaSession(playing: Playing, actions: SessionActions) {
  const latest = useRef(actions);
  latest.current = actions;
  const connection = useMediaConnection();
  useEffect(() => {
    const session =
      typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (!session || typeof MediaMetadata === "undefined") return;
    const stream = playing.stream;
    const item = stream.kind === "url" ? stream.item : null;
    const art =
      item && connection
        ? imageUrl(connection, item.source, item.image, 512)
        : null;
    session.metadata = new MediaMetadata({
      title: item?.title ?? (stream.kind === "live" ? stream.title : ""),
      artist: item?.subtitle ?? "",
      artwork: art ? [{ src: art, sizes: "512x512" }] : [],
    });
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => latest.current.play()],
      ["pause", () => latest.current.pause()],
      ["seekbackward", () => latest.current.skip(-SKIP_S)],
      ["seekforward", () => latest.current.skip(SKIP_S)],
      ["stop", () => latest.current.close()],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // A browser without this action.
      }
    }
    return () => {
      session.metadata = null;
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null);
        } catch {
          // As above.
        }
      }
    };
  }, [playing, connection]);
}
