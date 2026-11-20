// The part of the page the person can see. An on-screen keyboard shrinks it but not the
// layout viewport, so a panel sized by it stays above the keyboard. CSS `dvh` would do the
// same, but the shared stylesheet must parse on Chromium 87 (docs/ui.md §3).
import { useEffect, useState } from "react";

export interface VisibleArea {
  top: number;
  height: number;
}

function read(): VisibleArea | null {
  const vv = window.visualViewport;
  return vv ? { top: vv.offsetTop, height: vv.height } : null;
}

/** The visible area while `enabled`, following the keyboard; null without the API. */
export function useVisibleArea(enabled: boolean): VisibleArea | null {
  const [area, setArea] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!enabled || !vv) return;
    const update = () => setArea(read());
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [enabled]);
  return enabled ? area : null;
}
