import { cn } from "@shelter/sdk";
import type { ReactNode, Ref } from "react";
import type { StreamMethod } from "../stream";

/** The tallest a picture that takes its own shape may be, in vh. */
const MAX_HEIGHT_VH = 75;

/** A <video> or <img> filling the frame, letterboxed. */
export const PICTURE = "absolute inset-0 h-full w-full object-contain";

export function Frame({
  ref,
  kind,
  ratio,
  fill,
  method,
  className,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  kind: "live" | "still";
  ratio: number | null;
  fill?: boolean;
  method?: StreamMethod | null;
  className?: string;
  children?: ReactNode;
}) {
  const shape = ratio ?? 9 / 16;
  const frame = (
    <div
      ref={ref}
      data-video={kind}
      data-method={method ?? undefined}
      className={cn(
        "relative w-full min-w-0 overflow-hidden rounded-lg bg-background",
        fill && "min-h-24 flex-1",
        className,
      )}
      style={fill ? undefined : { aspectRatio: `1 / ${shape}` }}
    >
      {children}
    </div>
  );
  if (fill) return frame;
  // At most MAX_HEIGHT_VH tall: a wide page would push it past the screen.
  return (
    <div
      className="mx-auto w-full min-w-0"
      style={{ maxWidth: `${(MAX_HEIGHT_VH / shape).toFixed(3)}vh` }}
    >
      {frame}
    </div>
  );
}

/** Words over the picture: on a solid ground, or `veiled` over a poster frame. */
export function Note({
  veiled,
  children,
}: {
  veiled?: boolean;
  children: ReactNode;
}) {
  return (
    // Clicks pass through to the picture's button, except on the note's own content.
    <div
      className={cn(
        "pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground *:pointer-events-auto",
        veiled ? "bg-background/60" : "bg-background",
      )}
    >
      {children}
    </div>
  );
}
