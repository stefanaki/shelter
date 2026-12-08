import { Slot } from "radix-ui";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { DetailRouteContext } from "../../host";
import { FOCUS_RING } from "../../lib/utils";

const LIT_MS = 2000;
const LESS_MOTION = "(prefers-reduced-motion: reduce)";

export function Place({
  active,
  children,
}: {
  /** The detail opened at this place. */
  active: boolean;
  /** One element that takes a ref, a class and `tabIndex`: a field, or a group of fields
   * with its label (`role="group"`, `aria-labelledby`), which the focus reads out. It has
   * 0.5rem around it free for the light. */
  children: ReactElement;
}) {
  const route = useContext(DetailRouteContext);
  const place = useRef<HTMLElement>(null);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    const element = place.current;
    if (!active) {
      setLit(false);
      return;
    }
    if (element === null || !route.arrive()) return;
    const still = window.matchMedia(LESS_MOTION).matches;
    element.focus({ preventScroll: true });
    element.scrollIntoView({
      block: "start",
      behavior: still ? "auto" : "smooth",
    });
    setLit(true);
  }, [active, route]);
  // Apart from the effect above, which runs its work once (`arrive`): run again, as React's
  // StrictMode does, this one sets its timer again.
  useEffect(() => {
    if (!lit) return;
    const timer = setTimeout(() => setLit(false), LIT_MS);
    return () => clearTimeout(timer);
  }, [lit]);
  return (
    <Slot.Root
      ref={place}
      data-place
      tabIndex={active ? -1 : undefined}
      data-lit={lit || undefined}
      // The light is a ring around the child, offset in its own colour, so nothing moves.
      className={`scroll-mt-4 rounded-sm transition-[background-color,box-shadow] duration-700 motion-reduce:transition-none data-lit:bg-accent data-lit:ring-2 data-lit:ring-ring data-lit:ring-offset-8 data-lit:ring-offset-accent ${FOCUS_RING}`}
    >
      {children}
    </Slot.Root>
  );
}
