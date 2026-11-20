// The TV's idle screen (the `idle` slot): a big clock at the top left, and two areas for
// plugins beside it (`side`, top right) and below it (`foot`). A plugin may also tint the
// sky behind everything (the forecast does, by the weather).
import type { ReactNode } from "react";

export function IdleArea({ area, children }: { area: "side" | "foot"; children: ReactNode }) {
  return <div className={`idle-area idle-${area}`}>{children}</div>;
}

export type Sky = "night" | "clear" | "grey" | "storm";

export function IdleSky({ sky }: { sky: Sky }) {
  return <div className={`idle-sky ${sky}`} aria-hidden />;
}
