// A press that repeats while held, as a remote's key does (volume, arrows).
import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type PointerEvent,
} from "react";

export const REPEAT_DELAY_MS = 400;
export const REPEAT_EVERY_MS = 150;

type Press = (event: MouseEvent<HTMLButtonElement>) => void;
type Handlers = Partial<
  Pick<
    ButtonHTMLAttributes<HTMLButtonElement>,
    | "onPointerDown"
    | "onPointerUp"
    | "onPointerCancel"
    | "onLostPointerCapture"
    | "onContextMenu"
    | "onClick"
  >
>;

/** Handlers for a button: a tap presses once, on its click. Held past REPEAT_DELAY_MS, it
 * presses then and every REPEAT_EVERY_MS until released, and the click that follows is
 * swallowed. A touch that turns into a scroll presses nothing. A repeated press gets the
 * pointerdown event, whose `currentTarget` is null by then. Disabled, it returns no
 * handlers. */
export function useRepeat(
  onPress: Press | undefined,
  enabled: boolean,
): Handlers {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const repeated = useRef(false);
  const latest = useRef(onPress);
  latest.current = onPress;
  const stop = () => clearTimeout(timer.current);
  const cancel = () => {
    stop();
    repeated.current = false;
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (!enabled) cancel();
  }, [enabled]);
  if (!enabled) return {};
  return {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      cancel();
      const tick = () => {
        repeated.current = true;
        latest.current?.(e);
        timer.current = setTimeout(tick, REPEAT_EVERY_MS);
      };
      timer.current = setTimeout(tick, REPEAT_DELAY_MS);
    },
    onPointerUp: stop,
    onPointerCancel: cancel,
    onLostPointerCapture: stop,
    // A long press on Android opens the context menu.
    onContextMenu: (e: MouseEvent<HTMLButtonElement>) => e.preventDefault(),
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (repeated.current) repeated.current = false;
      else latest.current?.(e);
    },
  };
}
