// The TV's Back key: the newest handler that wants it gets it (a sheet, then a folder), and
// only then the shell (page -> home -> idle).
import { useEffect, useRef } from "react";

type Handler = () => boolean; // true: handled
const handlers: { current: Handler }[] = [];

/** While mounted, `onBack` sees Back first; return false to pass it on. */
export function useBackHandler(onBack: Handler): void {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    const entry = { current: () => ref.current() };
    handlers.push(entry);
    return () => {
      const i = handlers.indexOf(entry);
      if (i >= 0) handlers.splice(i, 1);
    };
  }, []);
}

/** The shell calls this on Back; true if a page took it. */
export function handleBack(): boolean {
  for (let i = handlers.length - 1; i >= 0; i--) {
    if (handlers[i]?.current()) return true;
  }
  return false;
}
