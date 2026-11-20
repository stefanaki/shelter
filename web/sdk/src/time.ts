// The current time, for clocks and "5 minutes ago".
import { useEffect, useState } from "react";

/** The current time, updated every `everyMs` on the boundary. */
export function useNow(everyMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(
        () => {
          setNow(new Date());
          schedule();
        },
        everyMs - (Date.now() % everyMs) + 5,
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, [everyMs]);
  return now;
}
